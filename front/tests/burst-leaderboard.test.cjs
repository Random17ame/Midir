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
    module: mod, exports: mod.exports, setTimeout,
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
assert.equal(BURST_INDEX_VERSION, 6);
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
const get=(summary,id,name)=>computeSessionBursts(summary,id,name);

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
assert.doesNotMatch(ui,/onMounted\s*\(/);
assert.match(ui,/const newSessions = available\.filter\(/);
assert.match(ui,/s\.id !== 'live-session\.ndjson'/);
assert.match(ui,/if \(scanning\.value\) return;/);
assert.match(fs.readFileSync(path.resolve(__dirname,'../src/App.vue'),'utf8'),
  /defineAsyncComponent\(\(\) => import\("@\/components\/PersonalBestsView\.vue"\)\)/);
console.log('Midir 46.b: encounter-wide Arcana evidence, exact boss-only hits, linked forms, 30s windows, username ranking, index migration and manual update passed.');

// Historical boards re-rank all per-session winners, never filter the all-time winners.
const dateTools = load('burstDateRange');
const { resolveBurstDateRange, inBurstDateRange, buildBurstRangeIndex, buildBurstRangeCsv } = dateTools;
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
  assert(buildBurstRangeCsv(mixed,'Mixed',range).includes('"Sacred Guardian"'));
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
  const csv=buildBurstRangeCsv([{...ranked[0],playerName:'=1+1',sessionName:'Test, "quote"'}],arc,range);
  assert(csv.includes('"\'=1+1"'));assert(csv.includes('"Test, ""quote"""'));assert(csv.includes('2026-11-20'));
  assert.equal(JSON.stringify(all),original);
  assert.match(ui, /@click="searchDateRange"/);assert.match(ui, /@click="returnToAllTime"/);
  assert.match(ui, /rankBurstRecords\(displayedLedger.value/);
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
  const expected={};const spans=tsTools.timeShiftEvidence(p);
  for(const h of hits){const category=spans.some(([lo,hi])=>h.atMs<hi&&h.atMs+30000>lo)?TS:BASE;
    const damage=hits.filter(x=>x.atMs>=h.atMs&&x.atMs<h.atMs+30000).reduce((sum,x)=>sum+x.damage,0);
    if(!expected[category]||damage>expected[category].damage)expected[category]={damage,startMs:h.atMs};
  }
  const actual=categories(p);assert.equal(actual.length,Object.keys(expected).length);
  for(const r of actual){assert.equal(r.damage,expected[r.timeShiftCategory].damage);assert.equal(r.startMs,expected[r.timeShiftCategory].startMs);}
}
console.log('Midir 54: Time Shift overlap and exact boundaries, dual winners, player isolation, condition fallback, cache v6, 120 independent scoring comparisons passed.');
