// Midir 46.b: saved-session-only, encounter-scoped Arcana, boss-only 30s bursts.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const talents = require('../../cmd/dilmeterapi/static_data/talents.json');
const arcs = Object.values(talents.arcanas);
const sharp = arcs.find(a => a.arcana_name === 'Alchemic Sharpshooter');
const guardian = arcs.find(a => a.arcana_name === 'Sacred Guardian');
assert(sharp && guardian);
assert.equal(arcs.length, 10);
const sharpId = sharp.related_skill_ids[0], guardianId = guardian.related_skill_ids[0];
const arcanaTools = {
  getSkillArcana(id) {
    const a = arcs.find(a => a.related_skill_ids.includes(Number(id)));
    return a && { name: a.arcana_name, icon: a.icon, color: a.color };
  },
};
const cache = {};
function load(name) {
  if (cache[name]) return cache[name];
  const source = fs.readFileSync(path.resolve(__dirname, '../src/utils/', name + '.ts'), 'utf8');
  const output = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022
  }, reportDiagnostics: true });
  assert(!output.diagnostics?.some(d => d.category === ts.DiagnosticCategory.Error));
  const mod = { exports: {} };
  vm.runInNewContext(output.outputText, {
    module: mod, exports: mod.exports, setTimeout, URLSearchParams, fetch,
    require(dep) {
      if (dep === './arcanaEncounter') return arcanaTools;
      if (dep === './phantasmEncounter') return { findPhantasmRuns: () => [] };
      if (dep === './targetGrouping') return { getGroupMemberTargetIds: () => [] };
      if (dep.startsWith('./')) return load(dep.slice(2));
      throw new Error('Unexpected dependency ' + dep);
    }
  }, { filename: name + '.js' });
  return cache[name] = mod.exports;
}
const {
  BURST_WINDOW_MS, BURST_INDEX_VERSION, newBurstIndex, computeSessionBursts,
  rankBurstRecords, burstSessionSignature, loadBurstIndex, retainAvailableBurstSessions,
  assignedHits
} = load('burstLeaderboard');
assert.equal(BURST_WINDOW_MS, 30000);
assert.equal(BURST_INDEX_VERSION, 7);
const base = 1790000000000;
const sec = base / 1000;
const hit = (ms, damage, skillId = 1, targetId = 'boss') =>
  ({ atMs: base + ms, damage, skillId, targetId });
const use = (ms, skillId, targetId) => ({ atMs: base + ms, skillId, ...(targetId ? {targetId} : {}) });
const target = (raceId, startMs, endMs) => ({name: 'Boss',raceId,
  startTime:sec + startMs/1000,endTime:sec + endMs/1000,
  hpHistory:[{time:0, currentHp:100, maxHp:100}]});
const boss = target(7602,0,31000), secondBoss=target(7603,100180,101000);
function makeSummary(players, targets = {boss}) {
  return { startTime: sec, endTime: sec + 200, players, targets };
}
const get=(summary,id,name)=>computeSessionBursts(summary,id,name,[30000]);

// The earlier 100 damage has no Arcana skill. A later skill in the SAME boss
// encounter identifies it retrospectively; adds, off-target and unrecognized
// enemies never inflate the boss-only total.
const recording1=makeSummary({a:{name:'SamplePlayerOne',damageEvents:[
  hit(0,100), hit(10000,500,sharpId), hit(29000,200), hit(30000,1000),
  hit(11000,90000,sharpId,'add'), hit(12000,80000,sharpId,'unrecognized')
] }}, {boss,add:target(7616,0,31000),unrecognized:target(999999,0,31000)});
const a=get(recording1,'s1.ndjson','First');
assert.deepEqual(JSON.parse(JSON.stringify(get({...recording1,healingIncomplete:true},'s1.ndjson','First'))),JSON.parse(JSON.stringify(a)));
assert.throws(()=>get({...recording1,liveCompact:true},'s1.ndjson','First'),/Load the saved session/);
assert.equal(a.length,1);
assert.equal(a[0].damage,1700,'30-second window includes only exact boss targets');
assert.equal(a[0].playerId,'a','indexed records retain source entity ID');
assert.equal(a[0].hits,3);
assert.equal(a[0].arcanaName,'Alchemic Sharpshooter');
assert.equal(assignedHits(recording1.players.a,recording1).find(x=>x.atMs===base).arcana,'Alchemic Sharpshooter');

// Historical shared-skill hits qualify when a *later explicit skill-use*
// identifies the player's Arcana within the same recognized boss encounter.
const lateActivation=makeSummary({a:{name:'Late Arcana',damageEvents:[
  hit(1000,410,0),hit(8000,590,1)
],skillActivations:[use(18000,sharpId)]}});
assert.equal(get(lateActivation,'use.ndjson','Later use')[0].damage,1000);

// Exact recipient IDs are mandatory. An older, unattributed event cannot be
// claimed as boss damage even when its skill clearly belongs to an Arcana.
const unattributed=makeSummary({a:{name:'No Target',damageEvents:[
  {atMs:base+1000,damage:999999,skillId:sharpId},
  hit(4000,300,sharpId)
]}});
assert.equal(get(unattributed,'missing-target.ndjson','Missing target')[0].damage,300);

// A session can have a different Arcana on a different boss; per-target
// attribution must never borrow that evidence into the earlier encounter.
const mixed=makeSummary({c:{name:' sampleplayerone ',damageEvents:[
  hit(100000,900,sharpId,'first'),hit(100100,100,0,'first'),
  hit(100200,3000,guardianId,'second'),hit(100300,200,0,'second')
]}},{first:target(7602,99900,100150),second:secondBoss});
const c=get(mixed,'s3.ndjson','Third');
assert.equal(c.length,2);
assert.equal(c.find(r=>r.arcanaName==='Alchemic Sharpshooter').damage,1000);
assert.equal(c.find(r=>r.arcanaName==='Sacred Guardian').damage,3200);

// Linked forms are eligible boss targets together; a 30s window can include
// both, without adding any incidental enemy damage.
const forms=makeSummary({d:{name:'Forms',damageEvents:[
  hit(3000,200,0,'form1'),hit(8000,500,sharpId,'form1'),
  hit(17000,700,0,'form2'),hit(19000,100000,sharpId,'add')
]}},{form1:target(7600,0,11000),form2:target(7601,15000,22000),
  add:target(7616,0,24000)});
assert.equal(get(forms,'forms.ndjson','Forms')[0].damage,1400);

// No recorded boss entity, or an encounter without Arcana evidence, is not
// eligible for the rankings even if the player's total damage is large.
assert.equal(get(makeSummary({a:{name:'No Boss',damageEvents:[hit(0,100000,sharpId,'add')]}},
  {add:target(7616,0,31000)}),'none','No boss').length,0);
assert.equal(get(makeSummary({a:{name:'No Evidence',damageEvents:[hit(0,5000)]}}),'unknown','Unknown').length,0);
const conflict=makeSummary({a:{name:'Conflicted',damageEvents:[hit(0,1000,sharpId),hit(5000,1500,guardianId)]}});
assert.equal(get(conflict,'conflict','Conflict').length,0,'conflicting Arcana evidence within one boss cannot be guessed');

// Same normalized player name gets just one leaderboard position per Arcana.
const recording2=makeSummary({b:{name:'SAMPLEPLAYERONE',damageEvents:[
  hit(60000,2200,sharpId),hit(65000,100)
]},other:{name:'Teammate',damageEvents:[hit(70000,1900,sharpId)]}},
  {boss:target(7602,59000,71000)});
const b=get(recording2,'s2.ndjson','Second');
assert.equal(b.length,2);
const index=newBurstIndex();
index.sessions['s1.ndjson']={signature:'a',records:a};
index.sessions['s2.ndjson']={signature:'b',records:b};
index.sessions['s3.ndjson']={signature:'c',records:c};
const sharpRank=rankBurstRecords(index,'Alchemic Sharpshooter');
assert.equal(sharpRank.length,2);
assert.equal(sharpRank[0].damage,2300);
assert.equal(sharpRank[0].playerName,'SAMPLEPLAYERONE');
assert.equal(sharpRank[1].playerName,'Teammate');
assert.equal(rankBurstRecords(index,'Sacred Guardian')[0].playerKey,'sampleplayerone');
assert.equal(rankBurstRecords(loadBurstIndex(JSON.stringify(index)),'Alchemic Sharpshooter').length,2);
assert.equal(loadBurstIndex('{bad').version,index.version);
assert.equal(loadBurstIndex(JSON.stringify({...index,version:1})).sessions['s1.ndjson'],undefined,
  'v46.a all-target cache must be invalidated when moving to boss-only records');
const sessionInfo={id:'s1.ndjson',startTime:100,endTime:120};
assert.equal(burstSessionSignature(sessionInfo),burstSessionSignature({...sessionInfo}));
assert.equal(burstSessionSignature({...sessionInfo,fileSize:100,modifiedMs:200}),burstSessionSignature({...sessionInfo,fileSize:100,modifiedMs:200,name:'Renamed'}));
assert.notEqual(burstSessionSignature({...sessionInfo,fileSize:100,modifiedMs:200}),burstSessionSignature({...sessionInfo,fileSize:101,modifiedMs:200}),'file size change must invalidate cache');
assert.notEqual(burstSessionSignature({...sessionInfo,fileSize:100,modifiedMs:200}),burstSessionSignature({...sessionInfo,fileSize:100,modifiedMs:201}),'file timestamp change must invalidate cache');
assert.notEqual(burstSessionSignature(sessionInfo),burstSessionSignature({...sessionInfo,endTime:150}));
assert.equal(retainAvailableBurstSessions(index,new Set(['s1.ndjson','s3.ndjson'])),1);
assert.equal(rankBurstRecords(index,'Alchemic Sharpshooter').length,1);

// Opening the UI never starts a saved-session scan or live capture work.
const ui=fs.readFileSync(path.resolve(__dirname,'../src/components/PersonalBestsView.vue'),'utf8');
assert.match(ui, /@click="scanNewSessions">Update Leaderboards/);
assert.match(ui, /v-progress-linear v-if="scanning"[^>]*:model-value="progressPercent"/);
assert.match(ui, /Processing \$\{completed\} \/ \$\{toProcess\}/);
assert.match(ui,/onMounted\(\(\) => \{ void poll\(\); \}\)/);
assert.match(ui,/const result = await client.rankings\(scope\)/);
assert.match(ui,/if \(primaryUpdateReason.value\) return;/);
assert.doesNotMatch(ui,/localStorage\.setItem|persistIndex/);
assert.match(fs.readFileSync(path.resolve(__dirname,'../src/App.vue'),'utf8'),
  /defineAsyncComponent\(\(\) => import\("@\/components\/PersonalBestsView\.vue"\)\)/);
console.log('Midir 46.b: encounter-wide Arcana evidence, exact boss-only hits, linked forms, 30s windows, username ranking, index migration and manual update passed.');

// Historical boards re-rank all per-session winners, never filter the all-time winners.
const dateTools = load('burstDateRange');
const { resolveBurstDateRange, inBurstDateRange, buildBurstRangeIndex, buildBurstRangeCsv, rangeSongOfTuanEvidence } = dateTools;
const exportDate = new Date(2026, 11, 9, 0, 1);
assert.equal(dateTools.burstExportFilename('Alchemic Sharpshooter',5,'without-time-shift','html',exportDate),'AS 5 Leader 12 9 26.html');
assert.equal(dateTools.burstExportFilename('Dark Diviner',1,'with-time-shift','html',exportDate),'DD 1 TSBurst 12 9 26.html');
assert.equal(dateTools.burstExportFilename('Mixed',7,'with-time-shift','csv',exportDate),'Mix 7 TSBurst 12 9 26.csv');
assert.equal(dateTools.burstExportFilename('Sacred Guardian',2,'without-time-shift','html',new Date(2005,0,2)),'SG 2 Leader 1 2 05.html');
const day = (y,m,d,h=12) => new Date(y,m-1,d,h).getTime()/1000;
const old = { id:'old.ndjson', name:'Old patch', startTime:day(2026,11,20), fileSize:100, modifiedMs:100 };
const newer = { id:'new.ndjson', name:'New patch', startTime:day(2026,11,26), fileSize:100, modifiedMs:100 };
const missing = { id:'not-indexed.ndjson', name:'Unindexed', startTime:day(2026,11,21), fileSize:100, modifiedMs:100 };
const changed = { id:'changed.ndjson', name:'Changed', startTime:day(2026,11,22), fileSize:200, modifiedMs:200 };
const arc = 'Alchemic Sharpshooter';
const mk = (s, playerName, damage, arcanaName=arc) => ({playerName,playerKey:playerName.toLowerCase(),arcanaName,timeShiftCategory:'without-time-shift',damage,hits:1,startMs:s.startTime*1000,endMs:s.startTime*1000+30000,sessionId:s.id,sessionName:s.name,sessionStartMs:s.startTime*1000});
const all = newBurstIndex();
all.sessions[old.id] = {signature:burstSessionSignature(old),records:[mk(old,'Player One',500),mk(old,'Player Two',600),mk(old,'Player One',800,'Sacred Guardian'),{...mk(old,'Player One',750),timeShiftCategory:'with-time-shift'}]};
all.sessions[newer.id] = {signature:burstSessionSignature(newer),records:[mk(newer,'Player One',5000),mk(newer,'Player Two',4000),{...mk(newer,'Player One',9000),timeShiftCategory:'with-time-shift'}]};
all.sessions[changed.id] = {signature:burstSessionSignature({...changed,fileSize:100}),records:[mk(changed,'Player Three',999999)]};
all.sessions['deleted.ndjson'] = {signature:'old',records:[mk({...old,id:'deleted.ndjson'},'Deleted',99999)]};
const original = JSON.stringify(all);
const range = resolveBurstDateRange('2026-11-20','2026-11-22');
assert(inBurstDateRange(day(2026,11,20,0),range));
assert(inBurstDateRange(day(2026,11,22,23),range));
assert(!inBurstDateRange(day(2026,11,23,0),range));
assert(!inBurstDateRange(0,range));
assert(inBurstDateRange(old.startTime,resolveBurstDateRange('','2026-11-20')));
assert(inBurstDateRange(newer.startTime,resolveBurstDateRange('2026-11-26','')));
assert.throws(()=>resolveBurstDateRange('2026-11-23','2026-11-22'),/start date/);
assert.throws(()=>resolveBurstDateRange('2026-02-30',''),/valid date/);
assert.throws(()=>resolveBurstDateRange('',''),/at least/);
const dst = resolveBurstDateRange('2026-03-08','2026-03-08');
assert.equal(dst.endExclusiveMs,day(2026,3,9,0)*1000);
const fall = resolveBurstDateRange('2026-11-01','2026-11-01');
assert.equal(fall.endExclusiveMs,day(2026,11,2,0)*1000);
async function testRanges() {
  const calls=[];
  const sessions=[old,newer,missing,changed,{...old,id:'live-session.ndjson'}, {...old,id:'unknown.ndjson',startTime:0}];
  const loadSummary=async id=>{calls.push(id);return recording1};
  const result=await buildBurstRangeIndex(sessions,range,all,null,loadSummary);
  assert.equal(result.total,3);assert.equal(result.reused,1);assert.equal(result.failures,0);
  assert.deepEqual(calls,[missing.id,changed.id]);
  const ranked=rankBurstRecords(result.index,arc);
  assert.equal(ranked.find(r=>r.playerName==='Player One').damage,500);
  assert.equal(ranked.find(r=>r.playerName==='Player Two').damage,600);
  assert(!ranked.some(r=>r.playerName==='Player Three'||r.playerName==='Deleted'));
  assert.equal(rankBurstRecords(result.index,'Sacred Guardian')[0].damage,800);
  const mixed=rankBurstRecords(result.index,'Mixed');
  assert.equal(mixed.find(r=>r.playerName==='Player One').damage,800);
  assert.equal(mixed.find(r=>r.playerName==='Player One').arcanaName,'Sacred Guardian');
  assert.equal(mixed.filter(r=>r.playerName==='Player One').length,1);
  assert.equal(rankBurstRecords(result.index,'Mixed','with-time-shift')[0].damage,750);
  assert.equal(rankBurstRecords(all,'Mixed','with-time-shift')[0].damage,9000);
  const placeholderEvidence = r => load('songOfTuanEvidence').songOfTuanEvidence({id:r.playerId || r.playerKey}, {}, r.playerKey);
  assert(buildBurstRangeCsv(mixed,'Mixed',range,mixed.map(placeholderEvidence)).includes('"Sacred Guardian"'));
  assert.equal(rankBurstRecords(loadBurstIndex(JSON.stringify(result.index)),'Mixed')[0].damage,mixed[0].damage);
  assert.doesNotMatch(ui,/<v-slide-group/);
  assert.match(ui,/records-arcana-button/);
  assert.match(ui,/grid-auto-flow:column/);
  assert.match(ui,/grid-auto-columns:minmax\(0,1fr\)/);
  assert.match(ui,/@container arcana-selector/);
  assert.match(ui,/:aria-label="arcana.name"/);
  assert.doesNotMatch(ui,/\.records-arcana-list[^{}]*\{[^}]*grid-template-columns/);
  assert.equal(rankBurstRecords(result.index,arc,'with-time-shift')[0].damage,750);
  assert.equal(rankBurstRecords(all,arc,'with-time-shift')[0].damage,9000);
  assert.equal(JSON.stringify(all),original,'primary index stays untouched');
  assert.equal(rankBurstRecords(all,arc).find(r=>r.playerName==='Player One').damage,5000);
  const staleV3={...all,version:4};const migrated=await buildBurstRangeIndex([old],range,staleV3,staleV3,loadSummary);
  assert.equal(migrated.reused,0,'temporary searches cannot reuse pre-Time Shift cache');
  const repeat=await buildBurstRangeIndex(sessions,range,all,result.index,()=>{throw Error('must reuse cache')});
  assert.equal(repeat.reused,3);assert.equal(repeat.failures,0);
  const after=await buildBurstRangeIndex(sessions,resolveBurstDateRange('2026-11-26',''),all,result.index,loadSummary);
  assert.equal(rankBurstRecords(after.index,arc)[0].damage,5000);
  const failed=await buildBurstRangeIndex(sessions,range,all,null,async()=>{throw Error('unreadable')});
  assert.equal(failed.failures,2);assert.equal(failed.index.sessions[changed.id],undefined);
  const empty=await buildBurstRangeIndex(sessions,resolveBurstDateRange('2027-01-01',''),all,null,loadSummary);
  assert.equal(empty.total,0);assert.equal(rankBurstRecords(empty.index,arc).length,0);
  const cancelled=await buildBurstRangeIndex(sessions,range,all,null,loadSummary,()=>{},()=>true);
  assert(cancelled.cancelled);
  const csv=buildBurstRangeCsv([{...ranked[0],playerName:'=1+1',sessionName:'Test, "quote"'}],arc,range,[placeholderEvidence(ranked[0])]);
  assert(csv.includes('"\'=1+1"'));assert(csv.includes('"Test, ""quote"""'));assert(csv.includes('2026-11-20'));
  // Real ranking evidence: full player history including an interval after the winning burst.
  const tuanSummary=structuredClone(recording1);
  tuanSummary.recordingId='recording-00000000000000000000000000000001';
  tuanSummary.players.a.overallStats={conditions:{1124:{intervals:[{start:sec+1,end:sec+20,attackerId:'999',metaData:'SBT:8:123;'},{start:sec+100,end:sec+140,attackerId:'999',metaData:'SBT:8:456;'}]}}};
  const tuanRecord=computeSessionBursts(tuanSummary,'fixture.ndjson','Fixture')[0];
  const evidence=rangeSongOfTuanEvidence(tuanRecord,tuanSummary);
  assert.equal(evidence.playerId,'a');assert.equal(evidence.recordingId,tuanSummary.recordingId);assert.equal(evidence.intervals.length,2);assert.equal(evidence.intervals[1].start,sec+100);
  assert.throws(()=>rangeSongOfTuanEvidence({...tuanRecord,damage:0},tuanSummary),/no longer matches/);
  assert.throws(()=>buildBurstRangeCsv([tuanRecord],arc,range,[]),/Missing Song of Tuan/);
  const tuanCsv=buildBurstRangeCsv([tuanRecord],arc,range,[evidence]);
  assert(tuanCsv.includes('Song of Tuan Evidence (JSON)'));assert(tuanCsv.includes(JSON.stringify(evidence).replace(/"/g,'""')));
  assert.equal(JSON.stringify(all),original);
  assert.match(ui, /@click="searchDateRange"/);assert.match(ui, /@click="returnToAllTime"/);
  assert.match(ui, /snapshot.value\?\.windows/);
  assert.match(ui, /performOperation\('range',range\)/);
  const rangeSearch=ui.slice(ui.indexOf('async function searchDateRange()'),ui.indexOf('async function scanNewSessions()'));
  assert.doesNotMatch(rangeSearch,/persistIndex\(|localStorage\.setItem/);
  assert.match(ui,/if \(exportRange\) \{[\s\S]*?rangeRejectedIds\.add/);
  console.log('Midir 50 historical range: per-session reranking, independent Arcana, boundaries/DST, open ranges, cache reuse, changed/missing/deleted sessions, failures, cancellation, CSV and primary isolation passed.');
}
testRanges().catch(error=>{console.error(error);process.exitCode=1;});

// Midir 54: Time Shift reserves a full 40 seconds after an explicit use.
// Candidate classification is based on the entire 30-second window, not the
// number of buffed hits, not its start alone, and not the shortened boss fight.
const tsTools=load('timeShiftEvidence');
assert.equal(require('../../cmd/dilmeterapi/static_data/conditions.json')[487].name,'Time Shift');
assert.equal(require('../../cmd/dilmeterapi/static_data/skills.json')[58005].name,'Time Shift');
assert.equal(tsTools.TIME_SHIFT_WINDOW_MS,40000);
const plain=x=>JSON.parse(JSON.stringify(x));
const withTS=(hitTimes,uses=[60000],conditions={})=>({name:'Example Player',id:'test',damageEvents:hitTimes.map(([ms,damage])=>hit(ms,damage,sharpId)),skillActivations:uses.map(ms=>use(ms,58005)),overallStats:{conditions}});
const tsSummary=(p, end=200000)=>makeSummary({test:p},{boss:target(7602,0,end)});
const categories=(p,end)=>get(tsSummary(p,end),'ts.ndjson','Example recording');
const board=(records,category)=>records.find(r=>r.timeShiftCategory===category);
const BASE='without-time-shift',TS='with-time-shift';
const boundaryPlayer=withTS([[10000,10],[30000,200],[95000,1000],[100000,2000],[110000,100],[150000,50]]);
const dual=categories(boundaryPlayer);
assert.equal(dual.length,2,'one player can retain two independent winners in the same session');
assert.equal(board(dual,TS).startMs,base+95000,'last 5 seconds of Time Shift still classify the full 30s burst as TS');
assert.equal(board(dual,TS).damage,3100);
assert.equal(board(dual,BASE).startMs,base+100000,'exact 40s end is outside the half-open exclusion span');
assert.equal(board(dual,BASE).damage,2100);
assert.equal(categories(withTS([[30000,500]])).map(r=>r.timeShiftCategory).join(),BASE,'candidate ends exactly when TS begins');
assert.equal(categories(withTS([[30001,500]])).map(r=>r.timeShiftCategory).join(),TS,'even a one-ms overlap at the end of a window qualifies');
assert.equal(categories(withTS([[99999,500]])).map(r=>r.timeShiftCategory).join(),TS);
assert.equal(categories(withTS([[100000,500]])).map(r=>r.timeShiftCategory).join(),BASE);
assert.equal(categories(withTS([[30001,500]]),31000)[0].timeShiftCategory,TS,'short encounter still classifies the full nominal window');
assert.equal(categories(withTS([[100,500]],[0]))[0].timeShiftCategory,TS,'a use before the first recorded hit qualifies');
const historicalTS=withTS([[95000,500],[100000,100]],[],{487:{intervals:[{start:sec+60,end:sec+100,metaData:''}]}});
assert.equal(board(categories(historicalTS),TS).startMs,base+95000);
assert.equal(board(categories(historicalTS),BASE).startMs,base+100000);
const staleCondition=withTS([[100000,500]],[60000],{487:{intervals:[{start:sec+60,end:sec+150}]}});
assert.deepEqual(plain(tsTools.timeShiftEvidence(staleCondition)),[[base+60000,base+100000]],'unclosed matching condition cannot extend the explicit use');
assert.equal(categories(staleCondition)[0].timeShiftCategory,BASE);
assert.deepEqual(plain(tsTools.timeShiftEvidence(withTS([], [60000,60000,80000,150000]))),[[base+60000,base+120000],[base+150000,base+190000]]);
assert.equal(categories(withTS([[95000,500]],[]))[0].timeShiftCategory,BASE,'no recorded TS evidence stays on the base board');
const twoBoardIndex=newBurstIndex();twoBoardIndex.sessions['ts.ndjson']={signature:'test',records:dual};
assert.equal(rankBurstRecords(twoBoardIndex,arc,TS)[0].damage,3100);
assert.equal(rankBurstRecords(twoBoardIndex,arc,BASE)[0].damage,2100);
assert.equal(rankBurstRecords(loadBurstIndex(JSON.stringify(twoBoardIndex)),arc,TS)[0].damage,3100);
assert.equal(Object.keys(loadBurstIndex(JSON.stringify({...twoBoardIndex,version:5})).sessions).length,0);
assert.match(ui,/>Leaderboard<\/v-btn>/);assert.match(ui,/>TS Burstboard<\/v-btn>/);
// A second player's unassisted record must never inherit another player's TS.
const other=withTS([[95000,300]],[]);other.id='other';other.name='Another Example Player';
const mixedTS=get({...tsSummary(boundaryPlayer),players:{test:boundaryPlayer,other}},'multi-ts.ndjson','Mixed');
assert.equal(mixedTS.filter(r=>r.playerId==='other').length,1);
assert.equal(mixedTS.find(r=>r.playerId==='other').timeShiftCategory,BASE);
// Compare optimized scoring with an independent brute-force sweep of every
// eligible hit-anchored candidate, including duplicate timestamps and passive hits.
let seed=421;
const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
for(let n=0;n<120;n++){
  const p=withTS(Array.from({length:35},()=>[Math.floor(random()*160)*1000,1+Math.floor(random()*1000)]),[Math.floor(random()*140000),Math.floor(random()*140000)]);
  for(let j=0;j<p.damageEvents.length;j++)if(random()<0.2)p.damageEvents[j].skillId=[58009,58100,58101,58104][j%4];
  const hits=p.damageEvents.filter(h=>![58009,58100,58101,58104].includes(h.skillId)).sort((a,b)=>a.atMs-b.atMs);
  const spans=tsTools.timeShiftEvidence(p), actual=computeSessionBursts(tsSummary(p),'ts.ndjson','Example');
  for(const duration of [10000,30000,60000]){
    const expected={};
    for(const h of hits){const category=spans.some(([lo,hi])=>h.atMs<hi&&h.atMs+duration>lo)?TS:BASE;
      const included=hits.filter(x=>x.atMs>=h.atMs&&x.atMs<h.atMs+duration),damage=included.reduce((sum,x)=>sum+x.damage,0);
      if(!expected[category]||damage>expected[category].damage)expected[category]={damage,startMs:h.atMs,hits:included.length};
    }
    const records=actual.filter(r=>r.endMs-r.startMs===duration);assert.equal(records.length,Object.keys(expected).length);
    for(const r of records){assert.equal(r.damage,expected[r.timeShiftCategory].damage);assert.equal(r.startMs,expected[r.timeShiftCategory].startMs);assert.equal(r.hits,expected[r.timeShiftCategory].hits);}
  }
}
console.log('Midir 54: Time Shift overlap and exact boundaries, dual winners, player isolation, condition fallback, cache v7, 360 independent duration scoring comparisons passed.');

// Midir 57: different independent winners per duration, only Mixed crosses Arcana.
const sprint=makeSummary({a:{name:'Example Player',damageEvents:[hit(1000,1000,sharpId)]}},{boss:target(7602,0,90000)});
const sustained=makeSummary({a:{name:'Example Player',damageEvents:Array.from({length:6},(_,i)=>hit(1000+i*10000,550,guardianId))}},{boss:target(7602,0,90000)});
const mult=newBurstIndex();mult.sessions['a.ndjson']={signature:'a',records:computeSessionBursts(sprint,'a.ndjson','Example short')};mult.sessions['b.ndjson']={signature:'b',records:computeSessionBursts(sustained,'b.ndjson','Example long')};
for(const [d,arcana,damage] of [[10000,'Alchemic Sharpshooter',1000],[30000,'Sacred Guardian',1650],[60000,'Sacred Guardian',3300]]){
  const [r]=rankBurstRecords(mult,'Mixed',BASE,d);assert.equal(r.arcanaName,arcana);assert.equal(r.damage,damage);assert.equal(r.endMs-r.startMs,d);
  const [as]=rankBurstRecords(mult,'Alchemic Sharpshooter',BASE,d);assert.equal(as.arcanaName,'Alchemic Sharpshooter');assert.equal(as.damage,1000);
  const [sg]=rankBurstRecords(mult,'Sacred Guardian',BASE,d);assert.equal(sg.arcanaName,'Sacred Guardian');assert.equal(sg.damage,550*d/10000);
}
assert.equal(rankBurstRecords(mult,'Mixed')[0].damage,1650);
assert.equal(Object.keys(loadBurstIndex(JSON.stringify({...mult,version:6})).sessions).length,0);
const boundaries=computeSessionBursts(tsSummary(withTS([[1000,123]],[11000])), 'boundary.ndjson','Example');
assert.equal(boundaries.find(r=>r.endMs-r.startMs===10000).timeShiftCategory,BASE);
assert.equal(boundaries.find(r=>r.endMs-r.startMs===30000).timeShiftCategory,TS);
assert.equal(boundaries.find(r=>r.endMs-r.startMs===60000).timeShiftCategory,TS);
assert.match(ui,/BURST_DURATIONS.flatMap/);assert.match(ui,/changeSortDuration/);
console.log('Midir 57 independent duration winners, Mixed-only Arcana switching, nominal TS classification and v6 invalidation passed.');

// Historical duration rankings re-read independently, with a distinct winning
// source for each duration and no mutation of the current all-time ledger.
(async()=>{
  const listings=[{...old,id:'a.ndjson'},{...newer,id:'b.ndjson'}];
  const previous=JSON.stringify(mult);
  const loaded=await buildBurstRangeIndex(listings,resolveBurstDateRange('2026-11-20','2026-11-26'),newBurstIndex(),null,async id=>id==='a.ndjson'?sprint:sustained);
  assert.equal(loaded.failures,0);assert.equal(loaded.total,2);
  const records=[10000,30000,60000].flatMap(d=>rankBurstRecords(loaded.index,'Mixed',BASE,d));
  assert.equal(records[0].arcanaName,'Alchemic Sharpshooter');assert.equal(records[1].arcanaName,'Sacred Guardian');assert.equal(records[2].arcanaName,'Sacred Guardian');
  const history=records.map(r=>rangeSongOfTuanEvidence(r,r.sessionId==='a.ndjson'?sprint:sustained));
  const csv=buildBurstRangeCsv(records,'Mixed',range,history);
  assert(csv.includes('"Window Seconds","Damage","DPS"'));assert(csv.includes('"1","Example Player","Alchemic Sharpshooter","10","1000","100"'));assert(csv.includes('"1","Example Player","Sacred Guardian","60","3300","55"'));
  assert.equal(JSON.stringify(mult),previous);
  const onlySprint=await buildBurstRangeIndex(listings,resolveBurstDateRange('2026-11-20','2026-11-20'),loaded.index,null,async()=>{throw Error('reuse expected');});
  assert.equal(onlySprint.reused,1);for(const d of [10000,30000,60000])assert.equal(rankBurstRecords(onlySprint.index,'Mixed',BASE,d)[0].arcanaName,'Alchemic Sharpshooter');
  console.log('57 historical all-duration reranking, cache reuse/isolation and explicit duration CSV passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});

// Staged SQLite import: preserve tie order, never silently drop a malformed
// winner, reuse an explicit empty recording, recompute stale/missing entries.
{
  const {planBurstDatabaseImport}=load('burstDatabaseMigration');
  const known=new Set(arcs.map(x=>x.arcana_name));
  const make=(id)=>({sessionId:id,signature:JSON.stringify([id,sec,null,100,200])});
  const A=make('a.ndjson'),B=make('b.ndjson'),C=make('c.ndjson'),D=make('d.ndjson'),E=make('e.ndjson');
  const valid={...a[0],sessionId:A.sessionId};
  const raw=JSON.stringify({version:7,sessions:{
    [A.sessionId]:{signature:A.signature,records:[valid]},
    [B.sessionId]:{signature:B.signature,records:[]},
    [C.sessionId]:{signature:C.signature,records:[{...valid,sessionId:C.sessionId,hits:0}]},
    [D.sessionId]:{signature:'stale',records:[]},
    'deleted.ndjson':{signature:'old',records:[]}
  }});
  const plan=planBurstDatabaseImport(raw,[E,D,C,B,A],known);
  assert.equal(plan.map(x=>x.source.sessionId).join(','),'a.ndjson,b.ndjson,c.ndjson,d.ndjson,e.ndjson');
  assert.equal(plan[0].records.length,1); assert.equal(plan[1].records.length,0);
  assert(plan.slice(2).every(x=>x.records===undefined));
  assert(planBurstDatabaseImport(raw.replace('"version":7','"version":6'),[A],known)[0].records===undefined);
  assert(planBurstDatabaseImport(JSON.stringify({version:7,sessions:{[A.sessionId]:{signature:A.signature,records:[valid,valid]}}}),[A],known)[0].records===undefined);
  assert.throws(()=>planBurstDatabaseImport(raw,[A,A],known),/Duplicate/);
  console.log('SQLite migration planning: order, empty, invalid, duplicate, stale and version checks passed');
}

// Stage 3A: exercise the actual TS client and scorer against a deterministic
// HTTP contract fixture. The Go handler has separate httptest coverage.
(async()=>{
 const {BurstDatabaseClient,runDatabaseUpdate,verifyDatabaseExportSources,databaseUpdateReason}=load('burstDatabaseClient');
 const arcana=new Set(arcs.map(x=>x.arcana_name));
 const listing={id:'client-a.ndjson',name:'Synthetic session',startTime:sec,fileSize:100,modifiedMs:200};
 const source={sessionId:listing.id,sessionName:listing.name,signature:burstSessionSignature(listing),recordingStartMs:base};
 const expected=computeSessionBursts(recording1,listing.id,listing.name);
 const raw=JSON.stringify({version:7,sessions:{[listing.id]:{signature:source.signature,records:expected}}});
 let revision=0, committed=newBurstIndex(), staging, mode, block='', busy=false, cancelled=0, loaded=0, reused=0, verifyCalls=0, mismatch=false, finishIncomplete=false, cleared=0, historyScope='persisted-index';
 const calls=[];
 const request=async(url,options)=>{
   const u=new URL(url,'http://localhost'),p=u.pathname.replace('/api/leaderboards',''),q=u.searchParams,body=options.body?JSON.parse(options.body):null;
   calls.push([options.method,p,body]); assert.equal(options.cache,'no-store');assert.equal(options.credentials,'same-origin');
   const response=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
   if(p==='/status')return response({storageAvailable:true,recoveryAvailable:false,schemaVersion:1,scoringVersion:7,revision,indexedRecordings:Object.keys(committed.sessions).length,updateAllowed:!busy&&!block,reason:block||(busy?'Busy':''),liveSessionReason:block});
   if(p==='/updates'){
     assert.equal(body.revision,revision);assert.equal(body.scoringVersion,7);mode=body.mode;busy=true;staging=newBurstIndex();
     if(mode==='range')assert(Number.isFinite(body.fromMs)&&!Object.hasOwn(body,'throughExclusiveMs'));
     return response({operation:'token',revision:mode==='update'?revision:0,recordings:[source],reusable:mode==='range'&&!body.rescanRange?{[listing.id]:true}:{},mode},201);
   }
   if(p==='/updates/token/recordings/'+listing.id){
     assert.equal(body.signature,source.signature);assert.equal(body.scoringVersion,7);
     if(body.reuse){reused++;assert(!Object.hasOwn(body,'records'));staging.sessions[listing.id]=committed.sessions[listing.id];}
     else{assert(Array.isArray(body.records));staging.sessions[listing.id]={signature:source.signature,records:body.records};}
     return response({revision:body.revision+1,remaining:0,completed:1});
   }
   if(p==='/updates/token/finish'){
     busy=false;if(finishIncomplete)return response({complete:false,remaining:1,revision});
     if(mode==='range')return response({complete:true,remaining:0,revision:body.revision,range:'range-token'});
     committed=staging;revision++;return response({complete:true,remaining:0,revision});
   }
   if(p==='/updates/token'&&options.method==='DELETE'){cancelled++;busy=false;return response({revision});}
   if(p==='/catalog'){
     const idx=q.has('range')?staging:committed,rev=q.has('range')?1:revision;
     if(Number(q.get('revision'))!==rev)return response({code:'revision_conflict',message:'Leaderboard changed; refresh and resume.'},409);
     return response({revision:rev,entries:Object.entries(idx.sessions).map(([sessionId,e])=>({sessionId,signature:e.signature}))});
   }
   if(p==='/rankings'){
     verifyCalls++;
     const windows={};for(const d of [10,30,60])windows[d]=rankBurstRecords(committed,q.get('arcana'),q.get('category'),d*1000).map(r=>({...r,signature:source.signature,recordingStartMs:base,...(mismatch?{damage:r.damage+1}:{})}));
     return response({revision,windows,scope:'persisted-index'});
   }
   if(p==='/history'){assert.equal(q.get('playerKey'),'sampleplayerone');assert.equal(q.get('durationMs'),'30000');assert.equal(q.get('revision'),String(revision));return response({revision,results:[],nextOffset:null,scope:historyScope});}
   throw Error('Unexpected request '+p);
 };
 const client=new BurstDatabaseClient(request);
 const opts={mode:'import',rawBrowserIndex:raw,arcana,load:async()=>{loaded++;return recording1},migrationVerified:value=>{assert.equal(value,raw);cleared++;}};
 block='Save or clear the current live session.';
 assert.equal(databaseUpdateReason(await client.status()),block);
 await assert.rejects(()=>runDatabaseUpdate(client,opts),/Save or clear/);assert.equal(calls.filter(c=>c[1]==='/updates').length,0);
 block='';await runDatabaseUpdate(client,opts);assert.equal(loaded,0);assert.equal(cleared,1);assert.equal(verifyCalls,22);
 const scope={arcana:'Mixed',category:'without-time-shift'};
 const snap=await client.rankings(scope),records=Object.values(snap.windows).flat();
 assert(records.length>0);await verifyDatabaseExportSources(client,snap,records,async()=>[listing]);
 await assert.rejects(()=>verifyDatabaseExportSources(client,snap,records,async()=>[{...listing,fileSize:101}]),/Saved recordings changed/);
 await client.history(scope,'sampleplayerone',30000,50,0,revision);
 const dates={from:'2026-09-01',through:'',timeZone:'UTC',startMs:1,endExclusiveMs:Infinity};
 let result=await runDatabaseUpdate(client,{...opts,mode:'range',range:dates});assert.equal(result.range,'range-token');assert.equal(loaded,0);assert.equal(reused,1);
 result=await runDatabaseUpdate(client,{...opts,mode:'range',range:dates,rescanRange:true});assert.equal(loaded,1);assert.equal(reused,1);
 await assert.rejects(()=>runDatabaseUpdate(client,{...opts,mode:'rebuild',load:async()=>{block='Combat started';return recording1}}),/Combat started/);assert.equal(cancelled,1);block='';
 await assert.rejects(()=>runDatabaseUpdate(client,{...opts,mode:'update',cancelled:()=>busy}),/cancelled/);assert.equal(cancelled,2);
 finishIncomplete=true;await assert.rejects(()=>runDatabaseUpdate(client,{...opts,mode:'rebuild'}),/Saved recordings changed/);finishIncomplete=false;
 // An acknowledged publication is not enough to delete the browser snapshot.
 mismatch=true;await assert.rejects(()=>runDatabaseUpdate(client,opts),/Migration ranking verification failed/);assert.equal(cleared,1);
 mismatch=false;await assert.rejects(()=>client.catalog(revision-1),e=>e.code==='revision_conflict');
 await runDatabaseUpdate(client,{...opts,mode:'update',rescanRecordings:[listing.id]});
 assert(calls.some(c=>c[1]==='/updates'&&c[2]?.rescanRecordings?.[0]===listing.id));
 console.log('SQLite client: explicit operation, migration parity before cleanup, live gate, cancellation, range reuse/rescan, source freshness and history contract passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});

// Stage 4: personal history must be revision-bound, read-only and independent
// per duration. Page through known duplicate copies instead of emitting them.
(async()=>{
 const {personalComparisonHistory}=load('burstDatabaseClient');
 const scope={arcana:'Mixed',category:'without-time-shift'};
 const row=(duration,i,arcana='Alchemic Sharpshooter',identity='rec-'+i)=>({playerKey:'player a',playerName:'Player A',playerId:'123',sessionId:`s-${duration}-${i}.ndjson`,sessionName:'Example',signature:'sig-'+i,recordingId:identity,recordingStartMs:base,startMs:base+i,endMs:base+i+duration,damage:10000-i,hits:1,arcanaName:arcana,timeShiftCategory:scope.category});
 const ten=Array.from({length:56},(_,i)=>row(10000,i,'Alchemic Sharpshooter',i<51?'copied':`rec-${i}`));
 const thirty=[row(30000,0,'Dark Diviner'),row(30000,1,'Alchemic Sharpshooter')];
 const sixty=[row(60000,0,'Dark Diviner')];
 const all={10:ten,30:thirty,60:sixty},snap={revision:12,scope:'persisted-index',windows:{10:[ten[0]],30:[thirty[0]],60:[sixty[0]]}};
 let calls=[];
 const client={history:async(s,key,d,limit,offset,rev)=>{calls.push([s,key,d,limit,offset,rev]);assert.equal(key,'player a');assert.equal(rev,12);const rows=all[d/1000],results=rows.slice(offset,offset+limit);return{revision:rev,scope:s.range?'historical-workspace':'persisted-index',results,nextOffset:offset+limit<rows.length?offset+limit:null}}};
 const history=await personalComparisonHistory(client,scope,snap,'player a');
 assert.equal(history.windows[10].length,5);assert.equal(history.windows[10][1].recordingId,'rec-51');assert.equal(history.windows[30].length,2);assert.equal(history.windows[60].length,1);assert.equal(history.windows[30][0].arcanaName,'Dark Diviner');assert(calls.some(c=>c[4]===50));
 const historic=await personalComparisonHistory(client,{...scope,range:'range-token'},{...snap,scope:'historical-workspace'},'player a');assert.equal(historic.windows[10].length,5);assert.equal(calls.at(-1)[0].range,'range-token');
 await assert.rejects(()=>personalComparisonHistory(client,{...scope,arcana:'Alchemic Sharpshooter'},snap,'player a'),/Invalid personal history record/);
 await assert.rejects(()=>personalComparisonHistory({history:async()=>({revision:13,scope:snap.scope,results:[],nextOffset:null})},scope,snap,'player a'),/Invalid personal history snapshot/);
 await assert.rejects(()=>personalComparisonHistory({history:async()=>({revision:12,scope:snap.scope,results:[],nextOffset:0})},scope,snap,'player a'),/continuation/);
 await assert.rejects(()=>personalComparisonHistory({history:async()=>({revision:12,scope:snap.scope,results:[ten[1]],nextOffset:null})},scope,snap,'player a'),/displayed winner/);
 const absent=await personalComparisonHistory(client,scope,{...snap,windows:{10:[ten[0]],30:[],60:[]}},'player a');assert.equal(absent.windows[30].length,0);assert.equal(absent.windows[60].length,0);
 // Missing header identities can be resolved by replay (legacy copies),
 // even when one copy has a known persisted ID and another does not.
 const legacyRows=[row(10000,0,'Alchemic Sharpshooter','known'),...Array.from({length:5},(_,i)=>row(10000,i+1,'Alchemic Sharpshooter',''))];
 const legacySnap={...snap,windows:{10:[legacyRows[0]],30:[],60:[]}};
 const resolved=await personalComparisonHistory({history:async()=>({revision:12,scope:snap.scope,results:legacyRows,nextOffset:null})},scope,legacySnap,'player a',async r=>r===legacyRows[1]?'known':'legacy-'+r.sessionId);
 assert.equal(resolved.windows[10].length,5);assert(!resolved.windows[10].includes(legacyRows[1]));

 console.log('58 personal history: top five, known-copy deduplication across pages, independent durations, Mixed, historical scope, missing records, revision and winner guards passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
