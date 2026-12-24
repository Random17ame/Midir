// Regression: contextual Crom difficulty identification and exact export scopes.
// Optional MIDIR_ABYSS_SESSION / MIDIR_NORMAL_SESSION point to private recordings;
// the distributed fixture contains no personal data or captured packets.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const talents = require('../../cmd/dilmeterapi/static_data/talents.json');
const races = require('../../cmd/dilmeterapi/static_data/races.json');
const cache = new Map();
function load(name) {
  if (cache.has(name)) return cache.get(name).exports;
  const filename=path.join(__dirname,'../src/utils',name+'.ts');
  const mod={exports:{}}; cache.set(name,mod);
  const code=ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true},reportDiagnostics:true});
  assert(!code.diagnostics?.some(d=>d.category===ts.DiagnosticCategory.Error));
  vm.runInNewContext(code.outputText,{module:mod,exports:mod.exports,require(id){
    if(id.endsWith('/talents.json?raw')) return JSON.stringify(talents);
    if(id==='@/util') return {getClassColor:(_name,color)=>color||'#445566'};
    assert(id.startsWith('./'),id);return load(id.slice(2));
  }},{filename});
  return mod.exports;
}
const {findHighTierRuns}=load('highTierMinorGrouping');
const {findDungeonRunFolders,findCromMinorRuns}=load('dungeonRunFolders');
const {findCromAttempts,findCromMechanics,CROM_MINOR_GROUP_ID}=load('cromEncounter');
const {findReportEncounters}=load('reportEncounters');
const {getReportNaming}=load('reportExportNaming');
const {getGroupMemberTargetIds}=load('targetGrouping');
const {buildPortableReportPayload}=load('portableReport');
const abyss=s=>findHighTierRuns(s.targets).filter(r=>r.encounter==='abyss');
const base=1797950000;
function target(raceId,start,end=start+2) {
  return {name:races[raceId]?.name||'Unknown',raceId,startTime:base+start,endTime:base+end,
    hpHistory:[{time:0,maxHp:100,currentHp:100},{time:end-start,maxHp:100,currentHp:0}]};
}
function fixture(targets) {
  const damageByTarget=Object.fromEntries(Object.keys(targets).map(id=>[id,{
    totalDamage:targets[id].raceId===193814?0:100,skills:{42:{totalDamage:100,count:1,maxDamage:100,critCount:0}}
  }]));
  for (const [id,row] of Object.entries(damageByTarget)) if(!row.totalDamage) row.skills={};
  return {startTime:base,encounterDuration:3000,totalDamage:Object.values(damageByTarget).reduce((n,t)=>n+t.totalDamage,0),
    targets,players:{'100':{id:'100',name:'Test player',damageByTarget,overallStats:{totalDamage:0,skills:{}}}}};
}
const sample=fixture({
  opening:target(193806,0),mob:target(193800,10),second:target(193807,30),barrier:target(193814,40),
  late:target(193808,50),elf:target(9002,35),
  opening2:target(193816,1100),mob2:target(193805,1120),barrier2:target(193814,1140),late2:target(193804,1150)
});
const runs=abyss(sample);
assert.equal(runs.length,2);
assert.deepEqual(Array.from(runs,r=>r.minorIds.length),[5,4]);
assert(runs.every(r=>!r.bossId && r.entityIds.every(id=>id!=='elf')));
assert.equal(findDungeonRunFolders(sample.targets).length,0);
assert.equal(getGroupMemberTargetIds(CROM_MINOR_GROUP_ID,sample).length,0);
assert.deepEqual(Array.from(getReportNaming(sample).encounters),['Crom Bas Abyss']);
for(const r of runs) {
  assert.deepEqual(Array.from(getGroupMemberTargetIds(r.runGroupId,sample)),Array.from(r.entityIds));
  assert.deepEqual(Array.from(getGroupMemberTargetIds(r.minorGroupId,sample)),Array.from(r.minorIds));
  assert.equal(findReportEncounters(sample,r.runGroupId).length,0);
  for (const groupId of [r.runGroupId,r.minorGroupId]) {
    const payload=JSON.parse(buildPortableReportPayload(sample,'Fixture','all',{},groupId));
    assert.equal(payload.views.length,1);
    assert.equal(payload.encounters.length,0);
    assert.equal(payload.companion.encounters.length,0);
    assert.equal(payload.views[0].boss,null);
    assert.deepEqual(payload.selectedTargetIds,Array.from(r.entityIds));
    assert.deepEqual(payload.views[0].targetEntityIds,Array.from(r.entityIds));
    assert.equal(payload.views[0].players[0].damage,(r.entityIds.length-1)*100);
  }
}
const barrierReport=JSON.parse(buildPortableReportPayload(sample,'Fixture','all',{},'barrier'));
assert.deepEqual(barrierReport.selectedTargetIds,['barrier']);
assert.equal(barrierReport.views[0].boss,null);
assert.equal(barrierReport.encounters.length,0);
const full=JSON.parse(buildPortableReportPayload(sample,'Fixture','all',{}));
assert.equal(full.views.length,3);
assert.equal(full.encounters.length,0);
const unanchored=fixture({shared:target(193806,1),shared2:target(193816,2),mob:target(193800,3)});
assert.equal(abyss(unanchored).length,0);
assert.deepEqual(Array.from(getGroupMemberTargetIds(CROM_MINOR_GROUP_ID,unanchored)).sort(),['shared','shared2']);
for (const glas of [193358,193359]) {
  // Basic and normal boss evidence take priority over nearby shared candidates.
  const normal=fixture({prep:target(193350,0),shared:target(193806,5),
    irusan:target(193364,10,30),glas:target(glas,40,100),disciple:target(193816,45),
    abyssOpening:target(193802,205),abyssDisciple:target(193808,215),barrier:target(193814,230)});
  const a=findCromAttempts(normal.targets)[0];
  assert.deepEqual(Array.from(a.entityIds),['irusan','glas']);
  assert.deepEqual(Array.from(findCromMechanics(normal.targets,a).discipleIds),['disciple']);
  assert.deepEqual(Array.from(abyss(normal)[0].entityIds),['abyssOpening','abyssDisciple','barrier']);
  const normalFolder=findDungeonRunFolders(normal.targets)[0];
  assert.deepEqual(Array.from(getGroupMemberTargetIds(normalFolder.id,normal)).sort(),['disciple','glas','irusan','prep','shared']);
  assert.deepEqual(Array.from(getReportNaming(normal).encounters).sort(),['Crom Bas','Crom Bas Abyss']);
}
const close=fixture({early:target(193800,1),barrier:target(193814,40),restart:target(193808,120),barrier2:target(193814,160),folamh:target(193810,195,250)});
assert.deepEqual(Array.from(abyss(close),r=>Array.from(r.entityIds)),[['early','barrier'],['restart','barrier2','folamh']]);
assert.equal(abyss(close)[1].bossId,'folamh');
const boss=fixture({mob:target(193800,1),folamh:target(193810,30,50)});
assert.equal(abyss(boss)[0].bossId,'folamh');
assert.deepEqual(Array.from(getGroupMemberTargetIds('group_folamh',boss)),['folamh']);
assert.equal(findReportEncounters(boss).length,1);
assert.equal(findHighTierRuns(fixture({shard:target(7616,10),midir:target(7615,25)}).targets)[0].encounter,'gate4');

// Reconstruct the per-target engagement clocks from the actual recorded source
// events (same nonnegative player-hit criterion as saved FightSummary targets).
// Compare race counts against the saved session header; this is a grouping
// regression, not a replacement for Go's invincibility/damage reconstruction.
function recording(file) {
  const rows=fs.readFileSync(file,'utf8').trim().split(/\r?\n/).map(JSON.parse);
  const header=rows.find(r=>r.EventId===9999).summary;
  const appearances=new Map(rows.filter(r=>r.EventId===1).map(r=>[r.Id,r]));
  const players=new Set(header.players.map(p=>p.id));
  const targets={};
  for(const row of rows) {
    if(row.EventId!==3 || row.Damage<0)continue;
    const actor=appearances.get(row.Id);
    if(!players.has(row.Id) && !players.has(actor?.OwnerId))continue;
    const entity=appearances.get(row.TargetId);
    const raceId=entity?.RaceId||0;
    const target=targets[row.TargetId]||={name:races[raceId]?.name||'Unknown',raceId,startTime:row.At,endTime:row.At,hpHistory:[]};
    target.endTime=row.At;
  }
  const counts=xs=>Object.entries(xs.reduce((o,t)=>(o[t.raceId]=(o[t.raceId]||0)+1,o),{})).sort();
  assert.deepEqual(counts(Object.values(targets)),counts(header.enemies),'Recorded target races match saved summary');
  return {targets,players:{},startTime:header.startTime,encounterDuration:header.duration};
}
if(process.env.MIDIR_ABYSS_SESSION) {
  const summary=recording(process.env.MIDIR_ABYSS_SESSION);
  const actual=abyss(summary);
  assert.equal(actual.length,2);
  const ids=actual.flatMap(r=>r.entityIds);
  assert.equal(new Set(ids).size,ids.length);
  assert.equal(ids.length,1227);
  assert(actual.every(r=>r.entityIds.filter(id=>summary.targets[id].raceId===193814).length===1));
  assert.equal(findDungeonRunFolders(summary.targets).length,0);
  assert.deepEqual(Array.from(getReportNaming(summary).encounters),['Crom Bas Abyss']);
  assert.equal(findReportEncounters(summary).length,0);
  assert.equal(Object.keys(summary.targets).length-ids.length,1);
  console.log('Recorded Abyss:',actual.map(r=>r.entityIds.length).join(' + '),'targets; two barrier-only runs, unrelated Elf excluded.');
}
if(process.env.MIDIR_NORMAL_SESSION) {
  const summary=recording(process.env.MIDIR_NORMAL_SESSION);
  assert.equal(abyss(summary).length,0);
  assert.equal(findCromAttempts(summary.targets).length,1);
  assert.deepEqual(Array.from(getReportNaming(summary).encounters),['Crom Bas']);
  const folders=findDungeonRunFolders(summary.targets);
  assert.equal(folders.length,1);
  const ids=getGroupMemberTargetIds(folders[0].id,summary);
  assert.equal(new Set(ids).size,Object.keys(summary.targets).length);
  console.log('Recorded normal Crom:',ids.length,'targets; one normal run, no Abyss.');
}
console.log('Abyss barrier/boss anchors, normal/basic precedence, run membership and selected export scopes passed.');
