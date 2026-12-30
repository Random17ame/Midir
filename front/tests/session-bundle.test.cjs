// Exercise the production report, recognition, Companion and ZIP code together.
// Optional MIDIR_BUNDLE_FIXTURES writes the same test archives for importer QA.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {createHash, webcrypto} = require('node:crypto');
const ts = require('typescript');
const {inflateRawSync} = require('node:zlib');
const root = path.resolve(__dirname, '..');
const talents = require('../../cmd/dilmeterapi/static_data/talents.json');
const cache = new Map();
function load(name, sourceRoot=root, useCrypto=true, compression=CompressionStream) {
  const key=sourceRoot+":"+name+":"+useCrypto+":"+(compression?compression.name:"none");
  if (cache.has(key)) return cache.get(key).exports;
  const m = {exports:{}}; cache.set(key,m);
  const filename = path.join(sourceRoot,'src/utils',name+'.ts');
  const transpiled = ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true},reportDiagnostics:true});
  assert(!transpiled.diagnostics?.some(d=>d.category===ts.DiagnosticCategory.Error));
  vm.runInNewContext(transpiled.outputText,{module:m,exports:m.exports,TextEncoder,Blob,Response,CompressionStream:compression,crypto:useCrypto?webcrypto:undefined,require(dep){
    if (dep.endsWith('/talents.json?raw')) return JSON.stringify(talents);
    if (dep==='@/util') return {getClassColor:(_name,color)=>color||'hsl(0, 0%, 50%)'};
    if (dep.startsWith('./')) return load(dep.slice(2),sourceRoot,useCrypto,compression);
    throw new Error('Unexpected dependency: '+dep);
  }},{filename});
  return m.exports;
}
const {buildPortableReportPayload,buildPortableReportHTML} = load('portableReport');
const {prepareBundleReport,makeSessionBundle} = load('sessionBundle');
const {makeReportZip} = load('batchZip');
const sha = bytes=>createHash('sha256').update(bytes).digest('hex');
const extract = html=>html.match(/<script type="application\/json" id="data">([\s\S]*?)<\/script>/)[1];
const id = n=>'recording-'+n.toString(16).padStart(32,'0');
const start=1795471200;
const playerId='90071992547409931', targetId='90071992547409939';
const sharp=Object.values(talents.arcanas).find(a=>a.arcana_name==='Alchemic Sharpshooter');
const guardian=Object.values(talents.arcanas).find(a=>a.arcana_name==='Sacred Guardian');
const saint=Object.values(talents.arcanas).find(a=>a.arcana_name==='Harmonic Saint');
const skills=[sharp.related_skill_ids[0],guardian.related_skill_ids[0],saint.related_skill_ids[0]];
const names={[skills[0]]:'Fixture Sharpshooter skill',[skills[1]]:'Fixture Guardian skill',[skills[2]]:'Fixture Saint skill'};
function summary(recordingId, n=12, arcanaIndex=0, historical=false) {
  const skillId=skills[arcanaIndex], duration=90;
  const hitList=Array.from({length:n},(_,i)=>({atMs:start*1000+1000+i*10,skillId,targetId,damage:100+i%17,critical:i%3===0,delayed:i%7===0}));
  const total=hitList.reduce((s,h)=>s+h.damage,0), critCount=hitList.filter(h=>h.critical).length;
  const stats={totalDamage:total,count:n,critCount,maxDamage:Math.max(...hitList.map(h=>h.damage)),totalDamageCrit:hitList.filter(h=>h.critical).reduce((s,h)=>s+h.damage,0),totalDamageNonCrit:hitList.filter(h=>!h.critical).reduce((s,h)=>s+h.damage,0)};
  const buckets=new Map();
  for(const h of hitList){const t=Math.floor((h.atMs-start*1000)/1000);let b=buckets.get(t);if(!b)buckets.set(t,b={timestamp:t,totalDmg:0,skills:[{skillId,damage:0,hitCount:0,critCount:0,maxDamage:0}]});const sk=b.skills[0];b.totalDmg+=h.damage;sk.damage+=h.damage;sk.hitCount++;sk.critCount+=Number(h.critical);sk.maxDamage=Math.max(sk.maxDamage,h.damage);}
  const skillUses=[...buckets.values()].map(b=>({...b,...(!historical?{targets:[{targetId,...b.skills[0]}]}:{})}));
  return {recordingId,startTime:start,endTime:start+duration,encounterDuration:duration,totalDamage:total,damageTaken:{},
    healingIncomplete:arcanaIndex===1,targets:{[targetId]:{name:'Bronntanas',raceId:7602,startTime:start,endTime:start+duration,seenAppear:true,seenDead:true,hpHistory:[{time:0,maxHp:total,currentHp:total},{time:90,maxHp:total,currentHp:0}]}},
    players:{[playerId]:{id:playerId,name:arcanaIndex?'Étoile 별':'例示玩家 Ω',overallStats:{totalDamage:total,skills:{[skillId]:stats},conditions:{}},damageByTarget:{[targetId]:{totalDamage:total,skills:{[skillId]:stats}}},overallHealing:{totalDamage:0,skills:{}},healingByTarget:{},skillUses,damageEvents:historical?[]:hitList,
      skillActivations:historical?[]:[{atMs:start*1000-500,skillId,targetId},{atMs:start*1000+1250,skillId,targetId}],skillObservations:historical?[]:[{atMs:start*1000+1260,opcode:0x7926,skillId,actorVerified:true,fields:['test'],fieldTypes:[2]}],deaths:[],revives:[start+3]}}};
}
// Legacy ID fixture uses the documented original-event-line hash. These are
// synthetic NDJSON test events, not a captured gameplay recording.
const legacyEvents=[JSON.stringify({EventId:3,At:start,Id:playerId,TargetId:targetId,SkillId:skills[0],Damage:100})+'\n',JSON.stringify({EventId:3,At:start+90,Id:playerId,TargetId:targetId,SkillId:skills[0],Damage:100})+'\n'].join('');
const legacyId='legacy-sha256-'+sha(legacyEvents);
// Gate 1 menu scopes must be distinct, including the selected-target export.
{
 const {getGroupMemberTargetIds}=load('targetGrouping');
 const {GATE1_ALL_PREFIX}=load('gate1Encounter');
 const {bossIdsForDpsComparison}=load('bossDpsDisplay');
 const fixture=summary(id(71)); const player=fixture.players[playerId]; const skill=skills[0];
 const mob=(race,from,to)=>({name:'Fixture enemy',raceId:race,startTime:start+from,endTime:start+to,hpHistory:[{time:0,maxHp:100,currentHp:100},{time:to-from,maxHp:100,currentHp:0}]});
 fixture.targets={first:mob(7600,0,20),giant:mob(7610,12,18),second:mob(7601,22,50),misc:mob(123,30,40),unpaired:mob(7601,35,40),nextGate:mob(7602,51,65),nextAttempt:mob(7600,70,80),laterAdd:mob(123,71,75)};
 const totals={first:100,giant:40,second:200,misc:60,unpaired:500,nextGate:600,nextAttempt:700,laterAdd:800};
 player.damageByTarget=Object.fromEntries(Object.entries(totals).map(([key,damage])=>[key,{totalDamage:damage,skills:{[skill]:{totalDamage:damage,count:1,critCount:0,maxDamage:damage}}}]));
 player.damageEvents=Object.entries(totals).map(([targetId,damage])=>({targetId,skillId:skill,atMs:(fixture.targets[targetId].startTime+1)*1000,damage,critical:false}));
 player.skillUses=player.damageEvents.map(h=>({timestamp:h.atMs/1000-start,totalDmg:h.damage,skills:[{skillId:skill,damage:h.damage,hitCount:1,critCount:0,maxDamage:h.damage}],targets:[{targetId:h.targetId,skillId:skill,damage:h.damage,hitCount:1,critCount:0,maxDamage:h.damage}]}));
 const all=GATE1_ALL_PREFIX+'first';
 assert.deepEqual(Array.from(getGroupMemberTargetIds(all,fixture)),['first','giant','second','misc']);
 assert.deepEqual(Array.from(getGroupMemberTargetIds('group_first',fixture)),['first','second']);
 assert.deepEqual(Array.from(getGroupMemberTargetIds('second',fixture)),['second']);
 assert.deepEqual(Array.from(bossIdsForDpsComparison(fixture,all)),['first','second']);
 const payload=JSON.parse(buildPortableReportPayload(fixture,'Fixture Gate 1','all',names,all));
 assert.equal(payload.views[0].id,'first:window');assert.equal(payload.views[0].players[0].damage,400);assert.equal(payload.views[1].players[0].damage,300);
 assert.deepEqual(payload.selectedTargetIds,['first','giant','second','misc']);
 assert.equal(payload.views[0].players[0].hits.reduce((sum,h)=>sum+h.y,0),400);
 fixture.targets.second.endTime=start+90;
 assert(!Array.from(getGroupMemberTargetIds(all,fixture)).includes('laterAdd'),'stale end cannot swallow next gate');
 const ui=fs.readFileSync(path.join(root,'src/components/DamageMeterView.vue'),'utf8');
 assert(ui.includes('selectGroupAll(expandedGroup.gate1AllScope || expandedGroup)')&&ui.includes('Gate 1 (all targets)'));
 assert(ui.includes('item.gate1AllScope?.id === selectedTargetId.value'));
 console.log('Gate 1: distinct all/boss/form scopes, attempt bounds, menu wiring, boss DPS and exact scoped report totals passed');
}
const A=summary(id(1)),B=summary(id(2),14,1),C=summary(legacyId,2,0,true), title='Bri Gate 2 — 例示';
const entry=(s,storageId='session-123.ndjson',name=title,scope='all')=>prepareBundleReport(s,name,storageId,scope,names);
const a=entry(A), b=entry(B), c=entry(C,'2026-01-01_20-00-00_Historical.ndjson','Historical summary');
const fixed='2026-12-01T00:00:00.000Z';
const fixtureDir=process.env.MIDIR_BUNDLE_FIXTURES;
if(fixtureDir) fs.mkdirSync(fixtureDir,{recursive:true});
// Independent ZIP directory reader; validates central/local path, size, method,
// UTF-8 flag, and exact bytes. External Python zipfile also verifies CRC in QA.
function readZip(bytes){
  const end=bytes.length-22;assert.equal(bytes.readUInt32LE(end),0x06054b50);
  const count=bytes.readUInt16LE(end+10),dir=bytes.readUInt32LE(end+16);
  assert.equal(bytes.readUInt32LE(end+12),end-dir);
  let at=dir; const files=new Map();
  for(let i=0;i<count;i++){
    assert.equal(bytes.readUInt32LE(at),0x02014b50);
    assert.equal(bytes.readUInt16LE(at+8),0x800);const method=bytes.readUInt16LE(at+10);assert([0,8].includes(method));
    const size=bytes.readUInt32LE(at+24),compressedSize=bytes.readUInt32LE(at+20),n=bytes.readUInt16LE(at+28),offset=bytes.readUInt32LE(at+42);
    const name=bytes.subarray(at+46,at+46+n).toString('utf8');assert(!files.has(name));
    assert.equal(bytes.readUInt32LE(offset),0x04034b50);assert.equal(bytes.readUInt16LE(offset+6),0x800);
    assert.equal(bytes.readUInt16LE(offset+8),method);assert.equal(bytes.readUInt32LE(offset+18),compressedSize);assert.equal(bytes.readUInt32LE(offset+22),size);assert.equal(bytes.readUInt32LE(offset+14),bytes.readUInt32LE(at+16));
    const nl=bytes.readUInt16LE(offset+26);assert.equal(bytes.subarray(offset+30,offset+30+nl).toString('utf8'),name);
    const dataStart=offset+30+nl+bytes.readUInt16LE(offset+28);assert(dataStart+compressedSize<=dir);
    const stored=bytes.subarray(dataStart,dataStart+compressedSize);const data=method===8?inflateRawSync(stored):stored;assert.equal(data.length,size);files.set(name,data);at+=46+n+bytes.readUInt16LE(at+30)+bytes.readUInt16LE(at+32);
  }
  assert.equal(at,end);return files;
}
async function bundle(items,filename,createdAt=fixed){
  const result=await makeSessionBundle(items,createdAt), bytes=Buffer.from(await result.blob.arrayBuffer());
  const files=readZip(bytes),manifest=JSON.parse(files.get('manifest.json'));
  assert.equal(manifest.format,'midir-session-bundle');assert.equal(manifest.schemaVersion,1);assert.equal(manifest.exporterVersion,'64.q');
  assert.equal(manifest.createdAt,createdAt);assert.equal(manifest.sessionCount,items.length);assert.equal(files.size,items.length+1);
  assert.equal(manifest.sessions.length,items.length);
  const seen=new Set();
  for(const [i,e] of manifest.sessions.entries()){
    assert(!seen.has(e.path.normalize('NFC').toLowerCase()));seen.add(e.path.normalize('NFC').toLowerCase());
    assert(!e.path.includes('\\'));assert(files.has(e.path));
    const file=files.get(e.path),payload=extract(file.toString());
    assert.equal(e.payloadFormat,'html-report');
    assert.equal(e.payloadSha256,sha(payload));assert.equal(e.fileSha256,sha(file));assert.equal(payload,items[i].payload);
    const p=JSON.parse(payload);assert.equal(e.id,p.exportMetadata.id);assert.equal(e.id,items[i].metadata.id);assert.equal(e.startAt,p.exportMetadata.startAt);assert.equal(e.endAt,p.exportMetadata.endAt);
    assert.deepEqual(e.scope,p.exportMetadata.scope);assert.equal(e.healingIncomplete,p.exportMetadata.healingIncomplete);
    assert.equal(e.dataSchemaVersion,p.companion.version);assert.equal(e.dataSchemas.skillUse,p.skillUseSchemaVersion);assert.equal(e.dataSchemas.skillObservation,p.skillObservationSchemaVersion);assert.equal(e.dataSchemas.damageHit,p.damageHitSchemaVersion);assert.equal(e.dataSchemas.encounter,p.encounterSchemaVersion);assert.equal(e.dataSchemas.timeShift,p.timeShiftSchemaVersion);assert.equal(e.dataSchemas.damageTaken,p.damageTakenSchemaVersion);assert.equal(e.dataSchemas.ownedEntities,p.companion.ownedEntitiesSchemaVersion);assert.equal(e.dataSchemas.playerHealth,p.companion.playerHealthSchemaVersion);
  }
  if(fixtureDir&&filename)fs.writeFileSync(path.join(fixtureDir,filename),bytes);
  return {manifest,files,size:bytes.length,bytes};
}
async function main(){
  // Identical names and start times must not collapse distinct IDs; Unicode
  // names, 64-bit entity IDs, raw observation/activation and hit streams persist.
  const p=JSON.parse(a.payload);assert.equal(p.companion.format,'midir-companion');assert.equal(p.companion.version,1);
  assert.equal(p.companion.players[0].entityId,playerId);assert.equal(p.companion.players[0].arcana,sharp.arcana_name);
  assert.equal(JSON.parse(b.payload).companion.players[0].arcana,guardian.arcana_name);
  assert.equal(p.damageHitEvents.length,12);assert.equal(p.skillUseEvents.length,2);assert.equal(p.skillObservations.length,1);assert.equal(p.skillUseEvents[0].relativeMs,-500);assert.equal(p.encounters.length,1);
  assert.equal(JSON.parse(c.payload).damageHitEvents.length,0);assert.equal(JSON.parse(c.payload).skillUseEvents.length,0);
  assert.equal(JSON.parse(c.payload).skillObservations.length,0);
  assert.equal(JSON.parse(extract(buildPortableReportHTML(A,title,'all',names))).exportMetadata.id,id(1));
  assert.equal(extract(buildPortableReportHTML(A,title,'all',names)),a.payload);
  assert.equal(buildPortableReportPayload(A,title,'all',names),a.payload);
  assert.equal(entry(A,'renamed.ndjson','Renamed recording').metadata.id,a.metadata.id);
  assert.notEqual(entry(A,'renamed.ndjson','Renamed recording').payload,a.payload);
  assert.notEqual(a.metadata.id,b.metadata.id);
  // Mixed historical/new observations retain their distinct wire opcodes,
  // but map to the same skill identity without increasing explicit uses/hits.
  const supportOnly=summary(id(84));
  Object.assign(supportOnly.players[playerId],{overallStats:{totalDamage:0,skills:{}},damageByTarget:{},skillUses:[],damageEvents:[],skillActivations:[],skillObservations:[{opcode:0x7936,actionType:2,skillId:59001,atMs:start*1000,actorVerified:true}]});
  const supportPayload=JSON.parse(buildPortableReportPayload(supportOnly,'Support','all',names));
  assert.deepEqual(supportPayload.companion.players[0].arcanaEvidence.names,['Harmonic Saint']);
  assert.equal(supportPayload.skillUseEvents.length,0);
  const mixed=summary(id(82));
  const observations=mixed.players[playerId].skillObservations;
  observations[0].actionType=2;
  observations.push({...observations[0],opcode:0x7936,atMs:start*1000+1270,fields:[],fieldTypes:[]});
  observations.push({opcode:0x9093,subtype:419,atMs:start*1000+1280,fields:['419',String(skills[0])],fieldTypes:[3,3]});
  const mixedEntry=entry(mixed), mixedPayload=JSON.parse(mixedEntry.payload);
  assert.deepEqual(mixedPayload.skillObservations.map(o=>o.opcode),[0x7926,0x7936,0x9093]);
  assert.deepEqual(mixedPayload.skillObservations.map(o=>o.candidateSkillId),[skills[0],skills[0],skills[0]]);
  assert.deepEqual(mixedPayload.skillObservations.map(o=>o.actorVerified),[true,true,false]);
  assert.equal(mixedPayload.skillObservations[1].skillName,names[skills[0]]);
  assert.equal(mixedPayload.skillObservations[1].actionType,2);
  assert.equal(mixedPayload.skillObservations[1].relativeMs,1270);
  assert.equal(mixedPayload.skillUseEvents.length,2);
  assert.equal(mixedPayload.damageHitEvents.length,12);
  assert.equal(mixedPayload.skillObservationSchemaVersion,1);
  await bundle([mixedEntry],'combat-formats.zip');
  // Optional cross-language fixture from TestCombatCompatibilityLiveAndSaved.
  const passivePath=fixtureDir && path.join(fixtureDir,'passive-summary.json');
  if(passivePath && fs.existsSync(passivePath)){
    const recording=JSON.parse(fs.readFileSync(passivePath,'utf8'));
    const passiveReport=entry(recording);
    const html=buildPortableReportHTML(recording,title,'all',names);
    assert.equal(extract(html),passiveReport.payload);
    const hits=JSON.parse(extract(html)).damageHitEvents;
    assert.equal(hits.length,13);
    const passiveSkills=[58100,58104,58102,58101,58009];
    const passiveHits=hits.filter(h=>h.delayed);
    assert.equal(passiveHits.length,10);
    passiveHits.forEach((hit,index)=>{
      assert.deepEqual([hit.playerId,hit.targetId,hit.skillId,hit.damage,hit.atMs,hit.critical],
        ['101','202',passiveSkills[Math.floor(index/2)],50+index,1790000000123+(5+index)*1000,false]);
    });
    await bundle([passiveReport],'passive-effects.zip');
    console.log('All five passive skills verified from Go session reconstruction through HTML and ZIP exports.');
  }
  const single=await bundle([a],'single.zip');
  const multi=await bundle([a,b,c],'standard.zip');
  const store=Buffer.from(await (await makeReportZip([...multi.files].map(([name,html])=>({name,html:html.toString()})),false)).arrayBuffer());
  assert(multi.size<store.length);
  assert.deepEqual(readZip(store),multi.files);
  assert.equal(single.files.get(single.manifest.sessions[0].path).toString(),buildPortableReportHTML(A,title,'all',names));
  const fallback=load('sessionBundle',root,true,null);
  const fallbackZip=await fallback.makeSessionBundle([a,b,c],fixed);
  assert.deepEqual(readZip(Buffer.from(await fallbackZip.blob.arrayBuffer())),multi.files);
  if(fixtureDir)fs.writeFileSync(path.join(fixtureDir,'store.zip'),store);
  // Explicit unsupported raw DEFLATE constructor and non-beneficial compression fall back to STORE.
  class Unsupported {constructor(){throw new TypeError('unsupported');}}
  const fallbackWriter=load('batchZip',root,true,Unsupported);
  const small=Buffer.from(await (await fallbackWriter.makeReportZip([{name:'tiny.html',html:'x'}])).arrayBuffer());
  assert.equal(small.readUInt16LE(8),0);
  const tiny=Buffer.from(await (await makeReportZip([{name:'tiny.html',html:'x'}])).arrayBuffer());assert.equal(tiny.readUInt16LE(8),0);
  assert.equal(multi.bytes.readUInt16LE(8),8);
  assert.equal(single.manifest.sessions[0].payloadSha256,multi.manifest.sessions[0].payloadSha256);
  const overlapA=await bundle([a,b],'overlap-a.zip');
  const overlapB=await bundle([b,c],'overlap-b.zip','2026-12-02T00:00:00.000Z');
  assert.equal(overlapA.manifest.sessions[1].id,overlapB.manifest.sessions[0].id);
  assert.equal(overlapA.manifest.sessions[1].payloadSha256,overlapB.manifest.sessions[0].payloadSha256);
  assert.equal(new Set([...overlapA.manifest.sessions,...overlapB.manifest.sessions].map(e=>e.id)).size,3);
  const partial=entry(A,'session-123.ndjson',title,playerId);
  const filtered=await bundle([partial],'one-player.zip');
  assert.equal(filtered.manifest.sessions[0].id,id(1));assert.equal(filtered.manifest.sessions[0].scope.playerId,playerId);
  assert.notEqual(filtered.manifest.sessions[0].payloadSha256,single.manifest.sessions[0].payloadSha256);
  const targetPayload=JSON.parse(extract(buildPortableReportHTML(A,title,'all',names,targetId)));
  assert.equal(targetPayload.exportMetadata.id,id(1));assert.equal(targetPayload.exportMetadata.scope.targetId,targetId);
  const revised=structuredClone(A);revised.players[playerId].damageEvents[0].critical=!revised.players[playerId].damageEvents[0].critical;
  const revision=await bundle([entry(revised)]);assert.equal(revision.manifest.sessions[0].id,id(1));assert.notEqual(revision.manifest.sessions[0].payloadSha256,single.manifest.sessions[0].payloadSha256);
  // Real exporter condition payload with two Saints, overlapping recipients,
  // longer-than-default durations, unrelated conditions and a missing interval.
  const pall=summary(id(4),12,2);
  const secondId='90071992547409932',otherId='90071992547409933';
  pall.players[secondId]={...structuredClone(pall.players[playerId]),id:secondId,name:'Example Saint B'};
  pall.players[otherId]={...structuredClone(A.players[playerId]),id:otherId,name:'Example Damage Player'};
  pall.players[playerId].name='Example Saint A';
  const interval=(a,b)=>({start:start+a,end:start+b,attackerId:0,metaData:''});
  pall.targets[targetId].conditions={803:{id:803,intervals:[interval(0,14),interval(30,43),interval(50,50)]},804:{id:804,intervals:[interval(16,29)]}};
  pall.targets['add']={name:'Example Add',raceId:0,startTime:start+5,endTime:start+90,conditions:{803:{id:803,intervals:[interval(10,18),interval(60,75),interval(85,100)]}}};
  const pallHtml=buildPortableReportHTML(pall,'Pall fixture','all',names),pallPayload=JSON.parse(extract(pallHtml));
  assert.equal(pallPayload.views[0].players.filter(p=>p.arcana==='Harmonic Saint').length,2);
  assert.equal(pallPayload.companion.targets.find(t=>t.entityId===targetId).conditions[0].conditionId,803);
  assert.equal(pallPayload.companion.targets.find(t=>t.entityId===targetId).conditions[0].end,14);
  assert.equal(extract(pallHtml),entry(pall,'session-123.ndjson','Pall fixture').payload);
  if(fixtureDir){fs.writeFileSync(path.join(fixtureDir,'pall.html'),pallHtml);fs.writeFileSync(path.join(fixtureDir,'pall-no-evidence.html'),buildPortableReportHTML({...pall,targets:Object.fromEntries(Object.entries(pall.targets).map(([id,t])=>[id,{...t,conditions:{}}]))},'No condition evidence','all',names));}
  // Split and privacy are independent: evidence stays original, view labels
  // are masked by ID and batch selections match names across recordings.
  const {resolveReportSelection}=load('reportPlayers');
  const selection=resolveReportSelection(pall,true,['Example Saint A','Example Damage Player'],true,false,['Example Damage Player']);
  assert.deepEqual(Array.from(selection.scope),[playerId,otherId]);
  assert.deepEqual(Array.from(selection.privateIds),[otherId]);
  const privateReport=prepareBundleReport(pall,'Example Damage Player run','Example Damage Player.ndjson',selection.scope,names,selection.privateIds);
  const pd=JSON.parse(privateReport.payload),unmasked=JSON.parse(buildPortableReportPayload(pall,'Example Damage Player run',selection.scope,names));
  assert.equal(pd.companion.players.length,2);
  assert.deepEqual(pd.companion,unmasked.companion);
  assert.deepEqual(pd.damageHitEvents,unmasked.damageHitEvents);
  assert.deepEqual(pd.skillUseEvents,unmasked.skillUseEvents);
  assert.deepEqual(pd.skillObservations,unmasked.skillObservations);
  assert.deepEqual(pd.reportDisplay.privatePlayerIds,[otherId]);
  assert.deepEqual(pd.exportMetadata.scope.playerIds,[playerId,otherId]);
  assert.equal(pd.exportMetadata.scope.playerId,null);
  assert.equal(pd.companion.session.scope,'selected');
  assert.deepEqual(pd.companion.session.playerIds,[playerId,otherId]);
  assert(pd.companion.players.some(p=>p.name==='Example Damage Player'));
  assert(pd.views.every(v=>v.players.every(p=>p.id!==secondId)));
  assert(!privateReport.name.includes('Example Damage Player'));
  const remapped=structuredClone(pall);remapped.recordingId=id(5);
  remapped.players['90071992547409999']={...remapped.players[otherId],id:'90071992547409999'};delete remapped.players[otherId];
  const remap=resolveReportSelection(remapped,true,['Example Saint A','Example Damage Player'],true,false,['Example Damage Player']);
  assert.deepEqual(Array.from(remap.privateIds),['90071992547409999']);
  const privateBundle=await bundle([privateReport,prepareBundleReport(remapped,'Private test','other.ndjson',remap.scope,names,remap.privateIds)],'private-split.zip');
  assert.equal(privateBundle.manifest.sessionCount,2);
  const privateHTML=buildPortableReportHTML(pall,'Example Damage Player run',selection.scope,names,'',selection.privateIds);
  assert.equal(privateBundle.files.get(privateBundle.manifest.sessions[0].path).toString(),privateHTML);
  assert.deepEqual(Array.from(resolveReportSelection(pall,false,[],true,true,[]).privateIds),[playerId,secondId,otherId]);
  assert.throws(()=>resolveReportSelection(pall,true,['Absent Player'],true,true,[]),/No selected players/);
  if(fixtureDir){fs.writeFileSync(path.join(fixtureDir,'private-split.html'),privateHTML);fs.writeFileSync(path.join(fixtureDir,'private-all.html'),buildPortableReportHTML(pall,'Example Damage Player run','all',names,'',[playerId,secondId,otherId]));}
  // Music overlays reuse unchanged Companion conditions, including three simultaneous songs and replacement values.
  const music=structuredClone(pall), musicPlayer=music.players[otherId];
  const song=(a,b,metaData)=>({...interval(a,b),metaData});
  musicPlayer.overallStats.conditions={680:{intervals:[song(0,20,'MCMBAMAX:f:55;MCMBBD:f:5.5;'),song(20,60,'MCMBAMAX:f:62;MCMBBD:f:0;'),song(65,90,'MCMBAMAX:f:58;')]},192:{intervals:[song(10,40,'LSMA:f:35;MFCP:f:40;MCMLSSBBD:f:3.5;')]},193:{intervals:[song(5,45,'SPDPC:f:1.735;SPDPET:f:1.315;')]},681:{intervals:[song(60,80,'MCMPD:f:24.53;MCMPP:f:15.61;MCMPMD:f:24.53;MCMPMP:f:11.15;MCMPSR:f:914.30;MCMPMR:f:914.30;')]}};
  const musicHtml=buildPortableReportHTML(music,'Music fixture',selection.scope,names,'',selection.privateIds),mp=JSON.parse(extract(musicHtml));
  const mc=mp.companion.players.find(p=>p.entityId===otherId).conditions;
  assert.equal(mc.length,6);assert.deepEqual(mc.filter(c=>c.conditionId===680).map(c=>[c.start,c.end,c.metadata]),[[0,20,'MCMBAMAX:f:55;MCMBBD:f:5.5;'],[20,60,'MCMBAMAX:f:62;MCMBBD:f:0;'],[65,90,'MCMBAMAX:f:58;']]);
  assert.equal(mp.companion.players.find(p=>p.entityId===playerId).conditions.length,0);
  assert.equal(mp.companion.version,1);
  const musicBundle=await bundle([prepareBundleReport(music,'Music fixture','music.ndjson',selection.scope,names,selection.privateIds)],'music.zip');
  assert.equal(musicBundle.files.get(musicBundle.manifest.sessions[0].path).toString(),musicHtml);
  if(fixtureDir)fs.writeFileSync(path.join(fixtureDir,'music.html'),musicHtml);
  console.log('Split/private export evidence parity, multi-player scope, batch name remapping, stable identity and ZIP integrity passed.');
  // TS evidence is additive and scoped to the selected player(s), with no
  // loss of the original explicit skill-use and condition intervals.
  const tsFixture=structuredClone(pall);tsFixture.recordingId=id(8);
  tsFixture.players[otherId].skillActivations.push({atMs:start*1000+1234,skillId:58005});
  tsFixture.players[otherId].overallStats.conditions[487]={id:487,intervals:[interval(1,22)]};
  tsFixture.players[secondId].overallStats.conditions[487]={id:487,intervals:[interval(40,70)]};
  const tsReport=prepareBundleReport(tsFixture,'Time Shift fixture','ts-fixture.ndjson',selection.scope,names,selection.privateIds);
  const tsPayload=JSON.parse(tsReport.payload);
  assert.equal(tsPayload.timeShiftSchemaVersion,1);
  assert.deepEqual(tsPayload.timeShift.map(p=>p.playerId),[playerId,otherId]);
  const tsEvidence=tsPayload.timeShift.find(p=>p.playerId===otherId);
  assert.deepEqual(tsEvidence.usesAtMs,[start*1000+1234]);
  assert.deepEqual(tsEvidence.conditionIntervals,[[start*1000+1000,start*1000+22000]]);
  assert.deepEqual(tsEvidence.classificationIntervals,[[start*1000+1234,start*1000+41234]]);
  assert(tsPayload.skillUseEvents.some(u=>u.playerId===otherId&&u.skillId===58005));
  assert(tsPayload.companion.players.find(p=>p.entityId===otherId).conditions.some(c=>c.conditionId===487&&c.start===1&&c.end===22));
  const tsBundle=await bundle([tsReport],'time-shift.zip');
  const tsHtml=buildPortableReportHTML(tsFixture,'Time Shift fixture',selection.scope,names,'',selection.privateIds);
  assert.equal(tsBundle.files.get(tsBundle.manifest.sessions[0].path).toString(),tsHtml);
  if(fixtureDir){
    fs.writeFileSync(path.join(fixtureDir,'time-shift.html'),tsHtml);
    // Unmasked condition-only and use-only players; condition outside a short
    // selected encounter must not show its control in that encounter.
    const extra=structuredClone(tsFixture);extra.players[playerId].skillActivations.push({atMs:start*1000+12000,skillId:58005});
    fs.writeFileSync(path.join(fixtureDir,'time-shift-all.html'),buildPortableReportHTML(extra,'Time Shift fixture','all',names,'',[otherId]));
    const short=structuredClone(extra);short.targets[targetId].startTime=start+5;short.targets[targetId].endTime=start+15;short.targets[targetId].hpHistory=[{time:5,maxHp:100,currentHp:100},{time:15,maxHp:100,currentHp:0}];
    fs.writeFileSync(path.join(fixtureDir,'time-shift-short.html'),buildPortableReportHTML(short,'Time Shift fixture','all',names,'',[otherId]));
  }
  console.log('Time Shift export evidence, player scope, private display, individual/bulk identity and manifest stream verified.');
  // Condition 1124 stays in the existing Companion v1 interval stream, even
  // when it is not a viewer overlay or a comparison allowlisted condition.
  const tuan=structuredClone(pall);tuan.recordingId=id(9);
  const tuanInterval={...interval(32,72),attackerId:secondId,metaData:'SBT:8:123456789;'};
  tuan.players[otherId].overallStats.conditions[1124]={id:1124,intervals:[tuanInterval]};
  tuan.players[secondId].overallStats.conditions[1124]={id:1124,intervals:[interval(5,25)]};
  const tuanExpected=[{conditionId:1124,start:32,end:72,attackerId:secondId,metadata:'SBT:8:123456789;',evidence:'saved-condition-interval'}];
  const tuanEntry=prepareBundleReport(tuan,'Tuan fixture','tuan.ndjson',selection.scope,names,selection.privateIds);
  const tuanPayload=JSON.parse(tuanEntry.payload);
  assert.deepEqual(tuanPayload.companion.players.find(p=>p.entityId===otherId).conditions,tuanExpected);
  assert(!tuanPayload.companion.players.some(p=>p.entityId===secondId));
  for(const [scope,target,privateIds] of [['all','',[]],[selection.scope,'',selection.privateIds],[otherId,targetId,[otherId]]]){
    const data=JSON.parse(extract(buildPortableReportHTML(tuan,'Tuan fixture',scope,names,target,privateIds)));
    assert.deepEqual(data.companion.players.find(p=>p.entityId===otherId).conditions,tuanExpected);
  }
  const tuanBundle=await bundle([tuanEntry],'song-of-tuan.zip');
  assert.equal(tuanBundle.files.get(tuanBundle.manifest.sessions[0].path).toString(),buildPortableReportHTML(tuan,'Tuan fixture',selection.scope,names,'',selection.privateIds));
  console.log('Song of Tuan ordinary, split/private, target-scoped and bulk evidence preserved.');
  // Two identical pet names and adjacent 64-bit IDs must not merge; a
  // nondamaging despawned pet can be a condition source, including split exports.
  const pets=structuredClone(A);pets.recordingId=id(93);pets.ownedEntitiesAvailable=true;
  const p1='90071992547409931', p2='90071992547409932', p3='90071992547409933';
  const sourceOwner=playerId, otherOwner='90071992547409940';
  const rows=[
    {entityId:p1,name:'Same pet',raceId:830051,raceName:'Fixture Purrling',ownerId:sourceOwner,ownerName:'Fixture One',entityType:2,firstObservedAt:start-5,lastObservedAt:start+2},
    {entityId:p2,name:'Same pet',raceId:830051,raceName:'Fixture Purrling',ownerId:otherOwner,ownerName:'Fixture Two',entityType:2,firstObservedAt:start+1,lastObservedAt:start+1},
    {entityId:p3,name:'Unknown race',raceId:830052,secondaryOwnerId:otherOwner,secondaryOwnerName:'Fixture Two',entityType:2,firstObservedAt:start,lastObservedAt:start,ownershipAmbiguous:true},
    {entityId:p3,name:'Unknown race',raceId:830052,ownerId:sourceOwner,entityType:2,firstObservedAt:start+50,lastObservedAt:start+50,ownershipAmbiguous:true}
  ];
  // Use distinct IDs from the selected player and target.
  pets.ownedEntities=rows.map((r,i)=>({...r,entityId:'9007199254741993'+(i===3?3:i+1)}));
  const [petHit,petDebuff,ambiguous]=pets.ownedEntities.map(r=>r.entityId);
  pets.players[playerId].damageEvents[0]={...pets.players[playerId].damageEvents[0],skillId:9999,petRaceId:830051,petName:'Fixture Purrling',petEntityId:petHit,petOwnerId:sourceOwner,petEntityName:'Same pet'};
  pets.targets[targetId].conditions={123456:{id:123456,intervals:[
    {start:start+5,end:start+25,attackerId:Number(petDebuff),attackerEntityId:petDebuff,metaData:'recorded source'},
    {start:start+27,end:start+28,attackerId:Number(ambiguous),metaData:'legacy rounded'},
    {start:start+30,end:start+35,attackerId:ambiguous,metaData:'ambiguous owner'}
  ]}};
  for(const [scope,target,privateIds] of [['all','',[]],[playerId,targetId,[playerId]]]){
    const report=JSON.parse(extract(buildPortableReportHTML(pets,'Pet fixture',scope,names,target,privateIds)));
    const context=report.companion;
    assert.equal(context.ownedEntitiesSchemaVersion,1);assert.equal(context.ownedEntityEvidence,'recorded');
    assert.equal(context.ownedEntities.length,4);
    assert.equal(context.ownedEntities.find(r=>r.entityId===petHit).firstObservedAt,-5);
    assert.equal(context.ownedEntities.find(r=>r.entityId===petDebuff).ownerId,otherOwner);
    assert.equal(context.ownedEntities.filter(r=>r.entityId===ambiguous).length,2);
    assert(context.ownedEntities.filter(r=>r.entityId===ambiguous).every(r=>r.ownershipAmbiguous));
    assert.deepEqual(context.targets.find(t=>t.entityId===targetId).conditions.map(c=>c.attackerId),[petDebuff,null,ambiguous]);
    const hit=report.damageHitEvents.find(h=>h.petEntityId===petHit);
    assert.equal(hit.petOwnerId,sourceOwner);assert.equal(hit.petEntityName,'Same pet');assert.equal(hit.petRaceId,830051);
    assert(!report.damageHitEvents.some(h=>h.petEntityId===petDebuff),'non-damaging pet identity must not require a hit');
  }
  const petEntry=prepareBundleReport(pets,'Pet fixture','pets.ndjson','all',names);
  await bundle([petEntry],'owned-entities.zip');
  const unavailable=JSON.parse(buildPortableReportPayload(A,'Older summary','all',names));
  assert.equal(unavailable.companion.ownedEntityEvidence,'unavailable');assert.deepEqual(unavailable.companion.ownedEntities,[]);
  // Optional real Go replay fixture verifies the exact original string survives
  // JSON number conversion, including the no-damage source and manifest.
  if(fixtureDir && fs.existsSync(path.join(fixtureDir,'owned-entity-summary.json'))){
    const replay=JSON.parse(fs.readFileSync(path.join(fixtureDir,'owned-entity-summary.json'),'utf8'));
    const data=JSON.parse(buildPortableReportPayload(replay,'Replay','all',names));
    const hit=data.damageHitEvents.find(h=>h.petEntityId==='90071992547409931');
    assert.equal(hit.playerId,'741001');assert.equal(hit.petOwnerId,'741001');
    const noHit=data.companion.ownedEntities.find(r=>r.entityId==='90071992547409932');
    assert.equal(noHit.ownerId,'741002');
    assert.equal(data.companion.targets.find(t=>t.entityId==='741003').conditions.find(c=>c.conditionId===123456).attackerId,noHit.entityId);
    await bundle([prepareBundleReport(replay,'Replay','replay.ndjson','all',names)],'owned-entities-replay.zip');
  }
  console.log('Owned entity identity: exact instance joins, non-damaging and conflicting ownership, scope and ZIP parity passed.');
  // Player HP and shield are independent of hits, including negative HP,
  // max HP changes, unchanged damage, missing state and scoped/ZIP exports.
  const health=structuredClone(A);health.recordingId=id(94);
  health.players[playerId].healthHistory={
    hp:[
      {at:start-1,currentHp:900,maxHp:1000,source:'appearance'},
      {at:start+1,atMs:(start+1)*1000+125,currentHp:700,maxHp:1000,source:'stat-update'},
      {at:start+1,atMs:(start+1)*1000+450,currentHp:-12,maxHp:1200,source:'stat-update'},
      {at:start+2,currentHp:0,maxHp:1200,source:'stat-update'},
      {at:start+3,currentHp:null,maxHp:null,source:'disappear'},
      {at:start+5,currentHp:1200,maxHp:1200,source:'appearance'}
    ],
    overshield:[
      {at:start,active:true,capacity:1500,damageReduction:.55,attackerId:'90071992547409933',source:'combat-baseline'},
      {at:start+1,atMs:(start+1)*1000+250,active:true,capacity:100,damageReduction:.55,source:'condition-enable'},
      {at:start+1,atMs:(start+1)*1000+500,active:false,capacity:0,damageReduction:0,source:'condition-disable'},
      {at:start+3,active:null,capacity:null,damageReduction:null,source:'disappear'},
      {at:start+5,active:true,capacity:null,damageReduction:.4,source:'appearance'}
    ]
  };
  for(const [scope,target,privateIds] of [['all','',[]],[playerId,targetId,[playerId]]]){
    const data=JSON.parse(extract(buildPortableReportHTML(health,'Health fixture',scope,names,target,privateIds)));
    assert.equal(data.companion.playerHealthSchemaVersion,1);
    const actual=data.companion.players.find(p=>p.entityId===playerId).health;
    assert.equal(actual.hpEvidence,'recorded');assert.equal(actual.overshieldEvidence,'recorded');
    assert.deepEqual(actual.hp.map(p=>p.currentHp),[900,700,-12,0,null,1200]);
    assert.deepEqual(actual.hp.map(p=>p.maxHp),[1000,1000,1200,1200,null,1200]);
    assert.deepEqual(actual.hp.map(p=>p.time),[-1,1.125,1.45,2,3,5]);
    assert.equal(actual.hp[1].timePrecision,'millisecond');assert.equal(actual.hp[0].timePrecision,'second');
    assert.deepEqual(actual.overshield.map(p=>p.capacity),[1500,100,0,null,null]);
    assert.equal(actual.overshield[0].attackerId,'90071992547409933');
    assert.equal(actual.overshield[1].damageReduction,.55);
    assert.equal(actual.overshield[4].active,true);
    assert.equal(actual.hp[2].maxHp,1200,'shield capacity must never inflate max HP');
    assert.equal(data.damageHitEvents.length,A.players[playerId].damageEvents.length);
  }
  const healthEntry=prepareBundleReport(health,'Health fixture','health.ndjson','all',names);
  await bundle([healthEntry],'player-health.zip');
  const absent=unavailable.companion.players.find(p=>p.entityId===playerId).health;
  assert.equal(absent.hpEvidence,'unavailable');assert.equal(absent.overshieldEvidence,'unavailable');
  assert.deepEqual(absent.hp,[]);assert.deepEqual(absent.overshield,[]);
  if(fixtureDir && fs.existsSync(path.join(fixtureDir,'player-health-summary.json'))){
    const replay=JSON.parse(fs.readFileSync(path.join(fixtureDir,'player-health-summary.json'),'utf8'));
    const report=JSON.parse(buildPortableReportPayload(replay,'Replay HP','all',names));
    const one=report.companion.players.find(p=>p.entityId==='741101').health;
    const two=report.companion.players.find(p=>p.entityId==='741102').health;
    assert.deepEqual(one.hp.map(p=>p.currentHp),[900,700,-12,0,null,1200]);
    assert.deepEqual(one.overshield.map(p=>p.capacity),[1500,100,0,null,0]);
    assert.equal(two.hp[0].currentHp,400);
    await bundle([prepareBundleReport(replay,'Replay HP','health-replay.ndjson','all',names)],'player-health-replay.zip');
  }
  console.log('Player health: absolute HP, max HP, separate shield updates, explicit gaps, precise timing, scope and ZIP passed.');
  const oldHtml=buildPortableReportHTML({...C,recordingId:undefined},'Historical summary','all',names);
  if(process.env.MIDIR_BASELINE_FRONT){
    const baseline=load('portableReport',process.env.MIDIR_BASELINE_FRONT);
    const alignTS=(p,prior)=>{if(!prior.timeShiftSchemaVersion){delete p.timeShift;delete p.timeShiftSchemaVersion;}if(!prior.companion.ownedEntitiesSchemaVersion){delete p.companion.ownedEntitiesSchemaVersion;delete p.companion.ownedEntityEvidence;delete p.companion.ownedEntities;}if(!prior.companion.playerHealthSchemaVersion){delete p.companion.playerHealthSchemaVersion;for(const player of p.companion.players)delete player.health;}return p;};
    const oldPrior=JSON.parse(extract(baseline.buildPortableReportHTML({...C,recordingId:undefined},'Historical summary','all',names)));
    assert.deepEqual(alignTS(JSON.parse(extract(oldHtml)),oldPrior),oldPrior);
    for(const s of [A,B,C,pall,tsFixture,music,tuan]){
      const before=baseline.buildPortableReportHTML(s,title,'all',names);
      const after=buildPortableReportHTML(s,title,'all',names);
      const payload=JSON.parse(extract(after)),prior=JSON.parse(extract(before));
      if(prior.exportMetadata)prior.exportMetadata.exporterVersion=payload.exportMetadata.exporterVersion;else delete payload.exportMetadata;
      assert.deepEqual(alignTS(payload,prior),prior,'preserve every baseline payload field except additive evidence and exporter version');
    }
    console.log('Baseline combat payload and identity fields match (viewer intentionally updated)');
  }
  const oldData=JSON.parse(extract(oldHtml));assert(!oldData.exportMetadata);assert.equal(oldData.companion.version,1);
  const oldZip=Buffer.from(await (await makeReportZip([{name:'historical.html',html:oldHtml}],false)).arrayBuffer());
  assert.equal(readZip(oldZip).size,1);assert(!readZip(oldZip).has('manifest.json'));
  if(fixtureDir){fs.writeFileSync(path.join(fixtureDir,'legacy.zip'),oldZip);fs.writeFileSync(path.join(fixtureDir,'individual.html'),buildPortableReportHTML(A,title,'all',names));fs.writeFileSync(path.join(fixtureDir,'legacy-id-input.ndjson'),legacyEvents);}
  const malicious=structuredClone(A);malicious.players[playerId].name='Example </script> 玩家';
  const safe=entry(malicious,'safe.ndjson','<script>test</script>');assert(!safe.payload.includes('<'));assert.equal(JSON.parse(safe.payload).companion.players[0].name,'Example </script> 玩家');
  assert.throws(()=>entry({...A,recordingId:undefined}),/no reliable export identity/);
  assert.throws(()=>entry({...A,liveCompact:true}),/Load the saved session/);
  await assert.rejects(makeReportZip([{name:'../escape.html',html:'x'}]),/Invalid ZIP/);
  await assert.rejects(makeReportZip([{name:'A.html',html:'a'},{name:'a.html',html:'b'}]),/Duplicate ZIP/);
  await assert.rejects(makeSessionBundle([]),/No reports/);
  const longName=entry(A,'a'.repeat(240)+'.ndjson','🌍'.repeat(100));
  const unicode=await bundle([longName,longName]);
  assert(unicode.manifest.sessions.every(e=>Buffer.byteLength(e.path)<255));
  const noCrypto=load('sessionBundle',root,false);
  const noHash=await noCrypto.makeSessionBundle([a],fixed);
  const noHashManifest=JSON.parse(readZip(Buffer.from(await noHash.blob.arrayBuffer())).get('manifest.json'));
  assert(!Object.hasOwn(noHashManifest.sessions[0],'payloadSha256')&&!Object.hasOwn(noHashManifest.sessions[0],'fileSha256'));
  const ui=fs.readFileSync(path.join(root,'src/components/SessionPanel.vue'),'utf8');
  assert(!ui.includes("batchDialog.mode")&&!ui.includes("Bundle format"));
  assert(ui.includes('await getSessionSummary(id)')&&ui.includes('await makeSessionBundle(reports)'));
  assert(ui.includes('if(!reports.length)throw new Error')&&ui.includes('skipped.push'));

  const dense=entry(summary(id(3),6000), 'dense.ndjson','Large evidence fixture');
  assert.equal(JSON.parse(dense.payload).damageHitEvents.length,6000);
  const largeItems=[dense,...Array.from({length:127},(_,i)=>entry(summary(id(100+i),12,i%2),`session-${i}.ndjson`,title))];
  const large=await bundle(largeItems,'large.zip');assert.equal(large.manifest.sessionCount,128);
  const largeStore=await makeReportZip([...large.files].map(([name,html])=>({name,html:html.toString()})),false);assert(large.size<largeStore.size);
  console.log(`Bundle regression passed: ${multi.size} DEFLATE bytes / ${store.length} STORE bytes (${(100*(1-multi.size/store.length)).toFixed(1)}% smaller); ${large.size} compressed / ${largeStore.size} STORE bytes for 128 sessions, 6000-hit entry; identities, hashes, scope, Unicode, historical and standalone parity verified.`);
}
main().catch(e=>{console.error(e);process.exitCode=1;});
