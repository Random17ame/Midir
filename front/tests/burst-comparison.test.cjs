// Midir 46.a: self-contained, manually requested Arcana burst comparisons.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const talents = require('../../cmd/dilmeterapi/static_data/talents.json');
const arcana = Object.values(talents.arcanas);
const sharp = arcana.find(a => a.arcana_name === 'Alchemic Sharpshooter');
const guardian = arcana.find(a => a.arcana_name === 'Sacred Guardian');
assert(sharp && guardian);
const sharpId = sharp.related_skill_ids[0], guardianId = guardian.related_skill_ids[0];
const arcanaTools = {
  getSkillArcana(id) { const a = arcana.find(a => a.related_skill_ids.includes(Number(id))); return a && { name: a.arcana_name, color: a.color, icon: a.icon }; },
  listArcanaIdentities() { return arcana.map(a => ({ name: a.arcana_name, color: a.color, icon: a.icon })); }
};
const moduleCache = {};
const downloadedNames = [];
const filenameDate = new Date(2026,11,9,12);
class ExportDate extends Date { constructor(...args) { super(...(args.length ? args : [filenameDate.getTime()])); } }

function load(name) {
  if (moduleCache[name]) return moduleCache[name];
  const source = fs.readFileSync(path.resolve(__dirname, '../src/utils/' + name + '.ts'), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022
  }, reportDiagnostics: true });
  assert(!compiled.diagnostics?.some(d => d.category === ts.DiagnosticCategory.Error));
  const m = { exports: {} };
  vm.runInNewContext(compiled.outputText, {
    module: m, exports: m.exports,
    Date: ExportDate, Blob, URL: { createObjectURL: () => 'blob:test', revokeObjectURL: () => {} },
    document: { body: { append() {} }, createElement() { return { click() { downloadedNames.push(this.download); }, remove() {} }; } },
    setTimeout: () => 0,

    ...(process.env.MIDIR_ATLAS_TEST_URL ? {
      fetch: (url, options) => fetch(process.env.MIDIR_ATLAS_TEST_URL.replace(/\/$/,'') + url, options),
      AbortController, setTimeout, clearTimeout,
      // FileReader is supplied by browsers; Node's Blob is the same byte
      // source. This adapter exercises the production fetch/size/MIME checks.
      FileReader: class { readAsDataURL(blob) { blob.arrayBuffer().then(buffer=>{this.result='data:'+blob.type+';base64,'+Buffer.from(buffer).toString('base64');this.onload?.();},error=>this.onerror?.(error)); } }
    } : {}),
    require(dep) {
      if (dep === './arcanaEncounter') return arcanaTools;
      if (dep === './phantasmEncounter') return { findPhantasmRuns: () => [] };
      if (dep === './targetGrouping') return { getGroupMemberTargetIds: () => [] };
      if (dep === './petLabels') return { PET_DAMAGE_SKILL_ID: 9999, PET_DAMAGE_SKILL_LABEL: 'Pets' };
      if (dep === './burstLeaderboard') return load('burstLeaderboard');
      if (dep.startsWith('./')) return load(dep.slice(2));
      throw new Error('Unexpected source import: ' + dep);
    }
  }, { filename: name + '.js' });
  return moduleCache[name] = m.exports;
}
const burst = load('burstLeaderboard');
const exporter = load('burstComparisonExport');
const t = 1790000000000;
const hit = (ms, dmg, id, crit=false, targetId='boss') => ({ atMs: t+ms, damage: dmg, skillId: id, targetId, critical: crit });
const use = (ms,id) => ({ atMs:t+ms,skillId:id });
const one = { id: '123', name: 'SamplePlayerOne', damageEvents: [
  hit(100,1000,sharpId),hit(5000,500,0),hit(12000,100,sharpId,true),hit(35000,700,guardianId)
], skillActivations: [use(100,sharpId),use(110,0),use(200,sharpId),use(12050,0),use(35000,guardianId)] };
const two = { id: '567', name: 'SamplePlayerTwo', damageEvents: [hit(100,2200,sharpId),hit(14000,80,sharpId)], skillActivations:[use(100,sharpId)] };
const tsBase=t/1000;
const boss=(race,start,end)=>({name:'Boss',raceId:race,startTime:tsBase+start/1000,endTime:tsBase+end/1000,hpHistory:[{time:0,maxHp:100,currentHp:100}]});
one.damageEvents[3].targetId='boss2';
one.overallStats={conditions:{1124:{intervals:[{start:tsBase,end:tsBase+5,attackerId:'567',metaData:'SBT:8:123;'},{start:tsBase+35,end:tsBase+40,attackerId:'567',metaData:'SBT:8:456;'},{start:0,end:0,attackerId:0,metaData:''}]}}};
const summary={recordingId:'recording-00000000000000000000000000000001',startTime:tsBase,players:{'123':one,'567':two},targets:{boss:boss(7602,0,15000),boss2:boss(7603,34000,40000)}};
const all = burst.computeSessionBursts(summary,'mix.ndjson','Mixed content',[30000]);
assert.equal(all.length,3);
const rec1 = all.find(r => r.playerKey === 'sampleplayerone' && r.arcanaName === 'Alchemic Sharpshooter');
const rec2 = all.find(r => r.playerKey === 'sampleplayertwo' && r.arcanaName === 'Alchemic Sharpshooter');
assert(rec1 && rec2);
const p1 = exporter.prepareBurstComparison(rec1, summary, { [sharpId]:'Ignis Plume',[guardianId]:'Divine Retribution' }, 2);
const p2 = exporter.prepareBurstComparison(rec2, summary, { [sharpId]:'Ignis Plume' }, 1);
assert.equal(p1.damage,1600);
assert.equal(p1.sessionStartMs,t, 'comparison should preserve original session start, independent of burst time');
assert.equal(rec1.sessionStartMs,t, 'new indexes record the saved session start date');
assert.equal(rec1.playerId,'123');
const correctedName = { ...summary, players: { ...summary.players, '123': { ...one, name: 'Corrected Display Name' } } };
assert.equal(exporter.prepareBurstComparison(rec1,correctedName,{},2).damage,rec1.damage,'source player ID survives name correction');
// Indexing and export must use the identical winning hit slice, including
// linked boss forms, repeated attempts and dense/equal-timestamp damage hits.
const linkedSummary={startTime:tsBase,players:{'123':{id:'123',name:'SamplePlayerOne',damageEvents:[
  hit(1000,1300,sharpId,false,'first'),hit(1000,800,0,false,'first'),
  hit(8000,1200,0,false,'first'),hit(16500,700,0,false,'second'),
  hit(17500,1200,0,false,'second'),hit(20000,1000000,0,false,'add'),
  hit(62000,2700,sharpId,false,'third'),hit(63500,300,0,false,'third')
],skillActivations:[use(18000,sharpId),use(65000,sharpId)]}},targets:{
  first:boss(7600,0,10000),second:boss(7601,15000,25000),
  third:boss(7603,60000,68000), add:boss(7616,0,27000)
}};
const linkedRecords=burst.computeSessionBursts(linkedSummary,'linked.ndjson','Multi-encounter',[30000]);
assert.equal(linkedRecords.length,1);
const linkedResult=exporter.prepareBurstComparison(linkedRecords[0],linkedSummary,{},1);
assert.equal(linkedResult.damage,linkedRecords[0].damage);
assert.equal(linkedResult.hits,linkedRecords[0].hits);
assert.equal(linkedResult.events.filter(e=>e.kind==='hit').reduce((sum,e)=>sum+(e.damage||0),0),linkedRecords[0].damage);
const winning=burst.bestPlayerBurstWindow(linkedSummary.players['123'],linkedSummary,sharp.arcana_name);
assert.equal(winning.damage,linkedResult.damage);
assert.equal(winning.damageHits.length,linkedResult.hits);
// Regression over heavy recorded hit streams (one scan, no re-bucketing).
const dense=Array.from({length:2000},(_,i)=>hit((i*53)%120000,100+i%9, i%11===0?sharpId:0));
const denseSummary={startTime:tsBase,players:{'123':{id:'123',name:'SamplePlayerOne',damageEvents:dense}},targets:{boss:boss(7602,0,125000)}};
const denseRecord=burst.computeSessionBursts(denseSummary,'dense.ndjson','Dense')[0];
assert(denseRecord);
const denseResult=exporter.prepareBurstComparison(denseRecord,denseSummary,{},1);
assert.equal(denseResult.damage,denseRecord.damage);
assert.equal(denseResult.hits,denseRecord.hits);
assert.equal(p1.hits,3);
assert.equal(p1.events.filter(e => e.kind === 'hit').length,3);
assert.equal(p1.events.filter(e => e.kind === 'use').length,4);
assert.equal(p1.skills.find(s => s.id === sharpId).damage,1100);
assert.equal(p1.skills.find(s => s.id === sharpId).observedUses,2);
assert.equal(p1.events.some(e => e.skillId === guardianId),false,'never include later Arcana switch in the comparison window');
assert.equal(p2.damage,2280);
assert.equal(p2.hits,2);
assert.equal(p2.rank,1);
assert.equal(p1.rank,2);
assert.throws(() => exporter.prepareBurstComparison({ ...rec1, damage:999999 },summary,{},1), /no longer matches/);
const restored=burst.computeSessionBursts(summary,rec1.sessionId,rec1.sessionName)
  .find(r=>r.playerId===rec1.playerId && r.arcanaName===rec1.arcanaName);
assert(restored,'targeted refresh recovers the original indexed player');
assert.equal(exporter.prepareBurstComparison(restored,summary,{},1).damage,restored.damage,
  'a refreshed record must be immediately exportable from the same saved summary');
assert.equal(exporter.BurstRecordMismatchError.name, 'BurstRecordMismatchError');
assert.throws(()=>exporter.buildBurstComparisonHTML(sharp.arcana_name,[p1,{...p1,rank:1}]),/only appear once/);
assert.throws(()=>exporter.buildBurstComparisonHTML(sharp.arcana_name,[p1,{...p2,arcanaName:guardian.arcana_name}]),/share the selected Arcana/);
const html=exporter.buildBurstComparisonHTML(sharp.arcana_name,[p2,p1]);
assert(html.startsWith('<!doctype html>'));
assert.match(html, /class="grid" id="players"/);
assert.match(html, /id="overlay-mode"/, 'allow users to overlap all 30-second burst windows');
assert.match(html, /id="side-mode"/, 'preserve side-by-side view');
assert.match(html, /id="overlay-chart"/, 'overlaid comparison needs a shared scatter');
assert.match(html, /id="clear-skill"/, 'skill selection is independently clearable');
assert.match(html, /id="clear-hit"/, 'individual hits are independently clearable');
assert.match(html, /chosen-hit/, 'single hit highlight remains on top of skill highlights');
assert.match(html, /recordedDate/, 'report shows the original saved-session date');
assert.match(html, /Observed skill use/);
assert.match(html, /pointerdown/);
assert.match(html, /touch-action:none/);
assert.match(html, /Reset zoom/);
assert(!html.includes('https://'),'self-contained HTML cannot require remote resources');
const data=html.match(/<script id="burst-data" type="application\/json">(.*?)<\/script>/s);
assert(data);
const embedded=JSON.parse(data[1]);
assert.equal(embedded.players.length,2);
assert.deepEqual(embedded.players[0].songOfTuan.intervals,[]);
assert.deepEqual(embedded.players[1].songOfTuan,{schemaVersion:1,conditionId:1124,scope:'recording-player',timeUnit:'seconds',timeOrigin:'unix',evidence:'saved-condition-intervals',recordingId:summary.recordingId,playerId:'123',intervals:[{start:tsBase,end:tsBase+5,attackerId:'567',metadata:'SBT:8:123;'},{start:tsBase+35,end:tsBase+40,attackerId:'567',metadata:'SBT:8:456;'}]});
assert.deepEqual(JSON.parse(exporter.buildBurstComparisonHTML('Mixed',[p1,p2]).match(/<script id="burst-data" type="application\/json">(.*?)<\/script>/s)[1]).players[0].songOfTuan,embedded.players[1].songOfTuan);
assert.equal(embedded.players[0].sessionStartMs,t);
assert.equal(embedded.players[1].sessionStartMs,t);
assert.equal(embedded.players[0].events.filter(e => e.kind === 'hit').length,2);
assert.equal(embedded.players[1].events.filter(e => e.kind === 'hit').length,3);
const scripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)];
assert(scripts.length >= 2);
new vm.Script(scripts.at(-1)[1], { filename: 'comparison-report.js' });
const evil=exporter.buildBurstComparisonHTML(sharp.arcana_name,[{...p1,name:'<script>alert(1)</script>',sessionName:'<img src=x onerror=alert(1)>'}]);
assert(!evil.includes('<script>alert(1)</script>'),'embedded JSON must escape raw HTML');
const ui=fs.readFileSync(path.resolve(__dirname,'../src/components/PersonalBestsView.vue'),'utf8');
assert.match(ui, /@click="exportComparison\(\)"/);
assert.match(ui, /@click="exportComparison\(true\)"/);
assert.match(ui, /formatSessionDate\(record\)/, 'leaderboard shows the saved session date');
assert.match(ui, /record.recordingStartMs/, 'SQL recording metadata resolves dates without rescanning sessions');
assert.match(ui, /:model-value="isCompared\(record.playerKey\)"/);
assert.match(ui, /MAX_COMPARISON_PLAYERS = 8/);
assert.match(ui, /const summaries = new Map/);
assert.match(ui, /const uniqueIds = \[\.\.\.new Set\(records.map/);
assert.match(ui, /error instanceof BurstRecordMismatchError/);
assert.match(ui, /const updatedRecords = computeSessionBursts\(summary/);
assert.match(ui, /staleRecord = record/);
assert.match(ui, /Repeating Export will not fix it/);
assert.match(ui, /onMounted\(\(\) => \{ void poll\(\); \}\)/,'opening requests status/rankings only');
assert.match(ui, /verifyDatabaseExportSources\(client, evidenceSnapshot, records/);
fs.writeFileSync(path.resolve(__dirname, '../../../midir-burst-comparison-preview.html'),html);
console.log('Midir 46.a burst comparison: matching, deduped selection, explicit uses, skill-by-skill evidence, stale-cache checks, safe self-contained report, and no background fetch passed.');
const rangeHtml=exporter.buildBurstComparisonHTML(sharp.arcana_name,[p1],{from:'2026-11-01',through:'2026-11-24',timeZone:'America/New_York'});
const rangeData=JSON.parse(rangeHtml.match(/<script id="burst-data" type="application\/json">(.*?)<\/script>/s)[1]);
assert.equal(rangeData.dateRange.from,'2026-11-01');assert.equal(rangeData.dateRange.through,'2026-11-24');assert.equal(rangeData.dateRange.timeZone,'America/New_York');
assert.equal(JSON.stringify(rangeData.players[0]),JSON.stringify(p1));
assert.equal(embedded.dateRange,undefined,'all-time comparison payload unchanged');
new vm.Script([...rangeHtml.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].at(-1)[1]);

// Midir 53: exclusion must precede window selection; preserve raw passive hits.
const ro=58009, [skillA,skillB,skillC]=sharp.related_skill_ids;
assert.equal(require('../../cmd/dilmeterapi/static_data/skills.json')[ro].name,'Redoubled Offensive');
const music=(value,extra={})=>({680:{intervals:[{start:tsBase,end:tsBase+31,metaData:`MCMBAMAX:f:${value}`}]},...extra});
function comparisonFixture(name,id,count,value,damage=1000){
  const damageEvents=Array.from({length:count},(_,i)=>hit(100+i*2000,damage,skillA));
  damageEvents.push(hit(700,damage/10,skillB),hit(1100,damage/10,skillC),hit(400,90000000,ro),hit(30100,99000000,ro),hit(61000,300,skillA),hit(62000,900000000,ro),hit(500,1000000,ro,false,'add'));
  const skillActivations=Array.from({length:count},(_,i)=>use(100+i*2000,skillA));
  skillActivations.push(use(700,skillB),use(1100,skillC),use(900,ro));
  return {id,name,damageEvents,skillActivations,overallStats:{conditions:music(value)}};
}
const first=comparisonFixture('Sample Player Alpha','1',8,55), second=comparisonFixture('Sample Player Beta','2',4,55), third=comparisonFixture('Sample Player Gamma','3',4,70,1600);
first.overallStats.conditions[680].intervals=[{start:tsBase,end:tsBase+15,metaData:'MCMBAMAX:f:50'},{start:tsBase+15,end:tsBase+31,metaData:'MCMBAMAX:f:60'}];
const comparisonSummary={startTime:tsBase,players:{1:first,2:second,3:third},targets:{boss:boss(7602,0,70000),add:boss(7616,0,70000)}};
const records=burst.computeSessionBursts(comparisonSummary,'test.ndjson','Sample encounter',[30000]);
assert.equal(records.length,3);
const r1=records.find(r=>r.playerId==='1');assert.equal(r1.startMs,t+100,'passive-only later window must not win');assert.equal(r1.damage,8200);assert.equal(r1.hits,10);
const names=Object.fromEntries([skillA,skillB,skillC].map(id=>[id,require('../../cmd/dilmeterapi/static_data/skills.json')[id].name]));
const analyzed=records.sort((a,b)=>b.damage-a.damage).map((r,i)=>exporter.prepareBurstComparison(r,comparisonSummary,names,i+1));
const alpha=analyzed.find(p=>p.name===first.name),beta=analyzed.find(p=>p.name===second.name),gamma=analyzed.find(p=>p.name===third.name);
assert.equal(alpha.events.filter(e=>e.excluded&&e.kind==='hit').length,1,'only passive boss hit inside winning half-open window');
assert.equal(alpha.events.find(e=>e.excluded&&e.kind==='hit').damage,90000000);
assert.equal(alpha.events.filter(e=>e.kind==='hit'&&!e.excluded).reduce((sum,e)=>sum+e.damage,0),alpha.damage);
assert.equal(alpha.skills.filter(s=>!s.excluded).reduce((sum,s)=>sum+s.damage,0),alpha.damage);
assert.equal(alpha.skills.at(-1).id,ro);
assert.equal(alpha.context.music[0].coveredMs,30000);assert(Math.abs(alpha.context.music[0].metrics[0].average-55.0333333333)<0.001);
assert.equal(alpha.context.music[0].metrics[0].min,50);assert.equal(alpha.context.music[0].metrics[0].max,60);
assert.equal(burst.loadBurstIndex(JSON.stringify({version:3,sessions:{old:{signature:'old',records}}})).sessions.old,undefined);
assert.deepEqual(Array.from(burst.computeSessionBursts({...comparisonSummary,players:{1:{...first,damageEvents:[hit(100,9999999,ro)],skillActivations:[use(100,skillA)]}}},'only.ndjson','Passive only')),[]);
const analysis=load('burstAnalysis');
const pair=analysis.compareBurstPair(alpha,beta);assert(pair.notes.some(s=>s.includes('4 more')&&s.includes(names[skillA])));assert(!pair.skills.some(s=>s.id===ro));
// Midir 53.a: rotation first, obvious strength differences still reported.
const buffPair=analysis.compareBurstPair(alpha,gamma);assert.equal(buffPair.focus,'rotation');assert.equal(buffPair.secondaryFocus,'conditions','60% per-hit difference merits secondary feedback');
const equalBuffAlpha={...alpha,context:{...alpha.context,music:beta.context.music}};
const rotationPair=analysis.compareBurstPair(equalBuffAlpha,beta);assert.equal(rotationPair.focus,'rotation');assert(rotationPair.notes.some(s=>s.includes('4 more')));
const gearPair=analysis.compareBurstPair({...gamma,context:{...gamma.context,music:beta.context.music}},beta);assert.equal(gearPair.focus,'gear');assert(gearPair.notes.some(s=>s.includes('Likely gear/build difference')));
const conditionPair=analysis.compareBurstPair(gamma,beta);assert.equal(conditionPair.focus,'conditions');assert(conditionPair.notes.some(s=>s.includes('Significant difference in Battlefield Overture')));assert(conditionPair.conditions.some(c=>c.name==='Battlefield Overture'&&c.measure==='Max attack %'&&c.a===70&&c.b===55&&c.significant));
assert.notEqual(analysis.compareBurstPair({...gamma,context:{...gamma.context,music:[]}},beta).focus,'gear');
assert.notEqual(analysis.compareBurstPair({...gamma,context:{...gamma.context,music:beta.context.music,targets:[{raceId:7603,name:'Other boss',hits:4}]}},beta).focus,'gear');
const stronger={...gamma,damage:gamma.damage*2,skills:gamma.skills.map(s=>s.excluded?s:{...s,damage:s.damage*2}),events:gamma.events.map(e=>e.kind==='hit'&&!e.excluded?{...e,damage:e.damage*2}:e)};
const combined=analysis.compareBurstPair(alpha,stronger);assert.equal(combined.focus,'rotation');assert.equal(combined.secondaryFocus,'conditions');assert(combined.rotationNoteCount>0);assert(combined.notes.slice(0,combined.rotationNoteCount).some(s=>s.includes('4 more')));assert(combined.notes.slice(combined.rotationNoteCount).some(s=>s.includes('220% more')));assert(combined.conditions.some(c=>c.significant));
const combinedGear=analysis.compareBurstPair(equalBuffAlpha,{...stronger,context:{...stronger.context,music:beta.context.music}});assert.equal(combinedGear.focus,'rotation');assert.equal(combinedGear.secondaryFocus,'gear');assert(combinedGear.notes.slice(combinedGear.rotationNoteCount).some(s=>s.includes('Likely gear/build difference')));
const noContext=analysis.compareBurstPair({...alpha,context:undefined},{...stronger,context:undefined});assert.equal(noContext.secondaryFocus,'damage');
const changedBossConditions={...beta,context:{...beta.context,groupedConditions:[{key:'pall',activeMs:18000}],targetConditions:[{id:803,name:'Pall of Ruination',percent:60}],playerConditions:[{id:388,name:'Example buff',percent:40},{id:123,name:'Cosmetic',percent:100}]}};
const comparedConditions=analysis.compareBurstPair(gamma,changedBossConditions);assert(comparedConditions.conditions.some(c=>c.name==='Pall of Ruination'&&c.significant&&c.delta===-18));assert(!comparedConditions.conditions.some(c=>c.name==='Example buff'));assert(!comparedConditions.conditions.some(c=>c.name==='Cosmetic'));
const smallContext={...beta.context,music:beta.context.music.map(song=>({...song,metrics:song.metrics.map(m=>({...m,average:m.average+2}))}))};
const littleBuff=analysis.compareBurstPair({...gamma,context:smallContext},beta);assert.equal(littleBuff.focus,'gear');assert(!littleBuff.conditions.some(c=>c.significant));
// 4 vs 3, ordinary frequency variation, should not dominate the commentary.
const three={...beta,skills:beta.skills.map(s=>s.id===skillA?{...s,hits:3,damage:3000}:s),events:beta.events.filter(e=>!(e.kind==='hit'&&e.skillId===skillA&&e.t===6000))};
assert(!analysis.compareBurstPair(beta,three).notes.some(s=>s.includes('1 more')));
// No arbitrary five-finding cap: all materially different skills appear.
const multiple={...alpha,skills:Array.from({length:7},(_,i)=>({id:90000+i,name:'Example skill '+i,damage:1000,hits:4,observedUses:4,largest:250})),events:[]};
const fewer={...beta,skills:multiple.skills.map(s=>({...s,damage:500,hits:2,observedUses:2})),events:[]};
assert.equal(analysis.compareBurstPair(multiple,fewer).notes.filter(s=>s.includes('landed 2 more')).length,7);
const trends=analysis.sharedSequences(analyzed);assert(trends.some(x=>x.skills.join(',')===[skillA,skillB,skillC].join(',')&&x.players.length===3));
assert.equal(analysis.sharedSequences([{...alpha,events:[{kind:'use',t:100,skillId:skillA},{kind:'use',t:100,skillId:skillB},{kind:'use',t:1100,skillId:skillC}]},beta]).length,0,'activation-only markers cannot establish damage order');
const ambiguous={...first,overallStats:{conditions:{680:{intervals:[{start:tsBase,end:tsBase+31,metaData:'MCMBAMAX:f:50'},{start:tsBase+5,end:tsBase+10,metaData:'MCMBAMAX:f:60'}]}}}};
const ambiguousContext=analysis.burstContext(ambiguous,comparisonSummary,burst.bestPlayerBurstWindow(first,comparisonSummary,sharp.arcana_name).damageHits,t+100);
assert.equal(ambiguousContext.music[0].metrics[0].coveredMs,25000);assert.equal(ambiguousContext.music[0].metrics[0].average,50);
const analyzedHtml=exporter.buildBurstComparisonHTML(sharp.arcana_name,analyzed);
assert.match(analyzedHtml,/Rotation &amp; damage comparison/);assert.match(analyzedHtml,/unscored/);
const analysisPayload=JSON.parse(analyzedHtml.match(/<script id="burst-data" type="application\/json">(.*?)<\/script>/s)[1]);
assert.equal(analysisPayload.analysis.pairs.length,3);assert.equal(analysisPayload.players[0].damage,8200);
new vm.Script([...analyzedHtml.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].at(-1)[1]);
fs.writeFileSync(path.resolve(__dirname,'../../../midir-burst-analysis-preview.html'),analyzedHtml);
console.log('Midir 53: pre-window passive exclusion, chart evidence, scope/boundaries, v3 invalidation, use counts, music replacement, ambiguous intervals, shared sequences and cautious pairwise inference passed.');
assert.equal(analysisPayload.scoringVersion,7);
const triple=trends.find(x=>x.skills.join(',')===[skillA,skillB,skillC].join(','));
assert.deepEqual(Array.from(triple.medianGapsMs),[600,400]);assert.equal(triple.counts.length,3);
assert.equal(analysis.compareBurstPair(alpha,{...beta,context:{...beta.context,music:alpha.context.music}}).focus,'rotation','variable music strengths do not suppress useful rotation feedback');
// Moderate strength gaps: a shared 20–29% increase must be consistent across
// multiple material skills, while a 30% individual gap is independently useful.
function strengthPlayer(base, counts, strengths){
  const skills=counts.map((count,i)=>({id:[skillA,skillB,skillC][i],name:names[[skillA,skillB,skillC][i]],damage:count*strengths[i],hits:count,observedUses:count,largest:strengths[i]}));
  const events=skills.flatMap(s=>Array.from({length:s.hits},(_,i)=>[{kind:'hit',t:100+i*1000,skillId:s.id,damage:strengths[[skillA,skillB,skillC].indexOf(s.id)],critical:false},{kind:'use',t:100+i*1000,skillId:s.id}]).flat());
  return {...base,skills,events,damage:skills.reduce((n,s)=>n+s.damage,0),hits:skills.reduce((n,s)=>n+s.hits,0)};
}
const baselineStrength=strengthPlayer(beta,[4,4,4],[1000,1000,1000]);
const compareStrength=(strengths,context=gamma.context)=>analysis.compareBurstPair(strengthPlayer({...alpha,context},[8,4,4],strengths),baselineStrength);
const broad=compareStrength([1250,1200,1000]);
assert.equal(broad.focus,'rotation');assert.equal(broad.secondaryFocus,'conditions');assert.equal(broad.notes.slice(broad.rotationNoteCount).filter(n=>n.includes('damage per hit')).length,2);
const broadGear=compareStrength([1200,1250,1250],beta.context);assert.equal(broadGear.secondaryFocus,'gear');assert.equal(broadGear.notes.slice(broadGear.rotationNoteCount).filter(n=>n.includes('damage per hit')).length,3);
assert.equal(compareStrength([1250,1000,1000]).secondaryFocus,undefined,'isolated 25% outlier is not broad strength evidence');
assert.equal(compareStrength([1300,1000,1000]).secondaryFocus,'conditions','isolated 30% difference still merits feedback');
assert.equal(compareStrength([1190,1190,1190]).secondaryFocus,undefined,'minor consistent differences stay rotation-first');
assert.equal(compareStrength([1250,800,1000]).secondaryFocus,undefined,'opposite directions are not a consistent increase');
const reversed=analysis.compareBurstPair(baselineStrength,strengthPlayer({...alpha,context:gamma.context},[8,4,4],[1250,1200,1000]));assert.equal(reversed.secondaryFocus,'conditions','direction independent');
const combinedHtml=exporter.buildBurstComparisonHTML(sharp.arcana_name,[alpha,stronger,beta]);
fs.writeFileSync(path.resolve(__dirname,'../../../midir-burst-analysis-combined-preview.html'),combinedHtml);
console.log('Midir 53.a: rotation priority, small-difference suppression, unlimited findings, obvious hit-strength exceptions and side-by-side condition comparison passed.');
// Rank is not a proxy for rotation quality. The lower-scoring player's larger
// use counts and exclusive material skill must remain visible even with a huge
// gear gap. Compare own-burst skill share rather than the leader's total.
const gearedLeader=strengthPlayer({...beta,rank:1,context:beta.context},[4,4,0],[10000,10000,1000]);
const frequentChallenger=strengthPlayer({...alpha,rank:7,context:beta.context},[8,4,1],[1000,1000,2000]);
assert(gearedLeader.damage>frequentChallenger.damage);
const rankNeutral=analysis.compareBurstPair(gearedLeader,frequentChallenger);
assert.equal(rankNeutral.focus,'rotation');assert.equal(rankNeutral.secondaryFocus,'gear');
assert(rankNeutral.notes.slice(0,rankNeutral.rotationNoteCount).some(n=>n.includes(`${frequentChallenger.name} landed 4 more ${names[skillA]} hits`)&&n.includes('Skill totals: 8,000 vs 40,000 damage.')));
assert(rankNeutral.notes.slice(0,rankNeutral.rotationNoteCount).some(n=>n.includes(`${frequentChallenger.name} landed 1 more ${names[skillC]} hit`)),'lower scorer exclusive skill is material to their own burst');
assert.equal(JSON.stringify(rankNeutral),JSON.stringify(analysis.compareBurstPair({...gearedLeader,rank:7},{...frequentChallenger,rank:1})),'rank labels cannot change pair findings');
const reversedRanks=analysis.compareBurstPair(frequentChallenger,gearedLeader);assert.equal(reversedRanks.focus,'rotation');assert.equal(reversedRanks.secondaryFocus,'gear');assert(reversedRanks.notes.some(n=>n.includes(`${frequentChallenger.name} landed 4 more ${names[skillA]} hits`)));
const quietTop=Array.from({length:3},(_,i)=>({...alpha,name:`Example top ${i+1}`,rank:i+1,events:[]}));
const lowSequencePlayers=[{...alpha,rank:4},{...beta,rank:5}];
const lowTrend=analysis.sharedSequences([...quietTop,...lowSequencePlayers]);
assert(lowTrend.some(x=>x.skills.join(',')===[skillA,skillB,skillC].join(',')&&x.players.includes(alpha.name)&&x.players.includes(beta.name)),'shared patterns must include lower-ranked players');
assert.equal(JSON.stringify(lowTrend),JSON.stringify(analysis.sharedSequences([...quietTop,...lowSequencePlayers].map(p=>({...p,rank:6-p.rank})))),'shared patterns independent of rank labels');
const neutralHtml=exporter.buildBurstComparisonHTML(sharp.arcana_name,[gearedLeader,frequentChallenger]);assert.match(neutralHtml,/selected players only/);
console.log('Rank-neutral pair findings, own-burst skill materiality, and lower-ranked shared sequences passed.');

// Similar rotation with substantial hit strength gap: encourage without equating rank with execution.
const similarStrong=strengthPlayer({...alpha,context:beta.context},[4,4,4],[1600,1600,1600]);
const similarPair=analysis.compareBurstPair(similarStrong,baselineStrength);
assert.equal(similarPair.focus,'gear');assert(similarPair.takeaway.includes(baselineStrength.name));assert(similarPair.takeaway.includes('similar damaging skill mix and hit frequency'));
assert.equal(analysis.compareBurstPair(baselineStrength,similarStrong).takeaway,similarPair.takeaway);
const noUses={...baselineStrength,skills:baselineStrength.skills.map(s=>({...s,observedUses:0})),events:baselineStrength.events.filter(e=>e.kind!=='use')};
assert.equal(analysis.compareBurstPair(similarStrong,noUses).takeaway,similarPair.takeaway,'activation markers do not influence hit-pattern analysis');
assert(rankNeutral.takeaway.includes('both directions'));
const encouragementHtml=exporter.buildBurstComparisonHTML(sharp.arcana_name,[similarStrong,baselineStrength]);
assert.match(encouragementHtml,/had a similar damaging skill mix and hit frequency/);
fs.writeFileSync(path.resolve(__dirname,'../../../midir-burst-analysis-similar-preview.html'),encouragementHtml);
console.log('Constructive rank-neutral takeaways and missing-activation safeguards passed.');

// Midir 54: hit-only, rank-neutral descriptive comparison. Activation counts
// and order may differ without changing any of these analytical results.
const sameHitsDifferentUses={...baselineStrength,skills:baselineStrength.skills.map(s=>({...s,observedUses:999})),events:baselineStrength.events.filter(e=>e.kind==='hit').concat([{kind:'use',t:0,skillId:0},{kind:'use',t:1,skillId:skillC},{kind:'use',t:2,skillId:skillA}])};
assert.equal(JSON.stringify(analysis.compareBurstPair(similarStrong,baselineStrength)),JSON.stringify(analysis.compareBurstPair(similarStrong,sameHitsDifferentUses)));
// Identical hit counts, completely reversed first-hit order. A single material
// reversal is reportable even without repeated triple observations.
const orderFixture=(p,order)=>({...p,events:p.skills.flatMap(s=>Array.from({length:s.hits},(_,i)=>({kind:'hit',t:100+order.indexOf(s.id)*1000+i*10,skillId:s.id,damage:s.damage/s.hits,critical:false}))) });
const ordered=orderFixture(similarStrong,[skillA,skillB,skillC]),reverse=orderFixture(baselineStrength,[skillC,skillB,skillA]);
const orderPair=analysis.compareBurstPair(ordered,reverse);
assert.equal(orderPair.focus,'rotation');assert.equal(orderPair.secondaryFocus,'gear');
assert(orderPair.notes[0].includes('Different first-hit order'));assert(orderPair.notes[0].includes([skillA,skillB,skillC].map(id=>names[id]).join(' → ')));assert(orderPair.notes[0].includes([skillC,skillB,skillA].map(id=>names[id]).join(' → ')));
assert(!orderPair.takeaway.includes('similar damaging skill mix'));
const tied={...ordered,events:ordered.events.map(e=>({...e,t:e.skillId===skillC?2100:100}))};
assert(analysis.compareBurstPair(tied,reverse).notes.some(s=>s.includes(' + ')&&s.includes('Different first-hit order')));
const zeroConditions={...baselineStrength,context:{...baselineStrength.context,music:[],playerConditions:[],targetConditions:[]}};
const irrelevantOnly={...similarStrong,context:{...zeroConditions.context,playerConditions:[{id:123,name:'Cosmetic',percent:100}]}};
assert.equal(analysis.compareBurstPair(irrelevantOnly,zeroConditions).focus,'gear','same boss and no material condition difference may suggest gear');
assert.equal(analysis.compareBurstPair(irrelevantOnly,zeroConditions).conditions.length,0);
const pallOnly={...similarStrong,context:{...zeroConditions.context,groupedConditions:[{key:'pall',activeMs:30000}],targetConditions:[{id:803,name:'Pall of Ruination',percent:100}]}};
const absentComparison=analysis.compareBurstPair(pallOnly,zeroConditions);
assert.equal(absentComparison.focus,'conditions');assert(absentComparison.conditions.some(c=>c.name==='Pall of Ruination'&&c.a===30&&c.b===0&&c.significant));
const shortWindow={...baselineStrength,context:{...baselineStrength.context,observedMs:15000}};
assert(analysis.compareBurstPair(alpha,shortWindow).notes.some(n=>n.includes('landed 4 more')),'raw best-window hit differences are not normalized to encounter length');
// All-pair cached result must equal isolated comparisons, including rank neutrality.
const everyone=[ordered,reverse,alpha,stronger,zeroConditions];const preparedAll=analysis.buildBurstAnalysis(everyone);
assert.equal(preparedAll.pairs.length,10);
for(const {a,b,...pairResult} of preparedAll.pairs)assert.equal(JSON.stringify(pairResult),JSON.stringify(analysis.compareBurstPair(everyone[a],everyone[b])));
assert.equal(JSON.stringify(preparedAll.trends),JSON.stringify(analysis.sharedSequences(everyone)));
// Export exactly the selected category. Pre-window use is retained as separate
// context even though it is intentionally not an in-window activation marker.
const tsPlayer={...one,damageEvents:[hit(95000,1000,sharpId),hit(100000,2000,sharpId),hit(110000,100,sharpId)],skillActivations:[use(60000,58005)],overallStats:{conditions:{1124:one.overallStats.conditions[1124],487:{intervals:[{start:tsBase+60,end:tsBase+80,metaData:''}]}}}};
const tsSummary={startTime:tsBase,players:{'123':tsPlayer},targets:{boss:boss(7602,0,150000)}};
const tsRecords=burst.computeSessionBursts(tsSummary,'ts.ndjson','Time Shift fixture',[30000]);
const tsRecord=tsRecords.find(r=>r.timeShiftCategory==='with-time-shift'),baseRecord=tsRecords.find(r=>r.timeShiftCategory==='without-time-shift');
assert(tsRecord&&baseRecord);assert.equal(tsRecord.damage,3100);assert.equal(baseRecord.damage,2100);
const tsReport=exporter.prepareBurstComparison(tsRecord,tsSummary,names,1),baseReport=exporter.prepareBurstComparison(baseRecord,tsSummary,names,1);
assert.equal(tsReport.startMs,t+95000);assert.equal(tsReport.events.filter(e=>e.kind==='use').length,0);
assert.equal(JSON.stringify(tsReport.timeShift.usesAtMs),JSON.stringify([t+60000]));
assert.equal(JSON.stringify(tsReport.timeShift.classificationIntervals),JSON.stringify([[t+60000,t+100000]]));
assert.equal(baseReport.timeShift.classificationIntervals.length,0);
const tsHtml=exporter.buildBurstComparisonHTML(sharp.arcana_name,[tsReport]);
const tsPayload=JSON.parse(tsHtml.match(/<script id="burst-data" type="application\/json">(.*?)<\/script>/s)[1]);
assert.equal(tsPayload.players[0].songOfTuan.intervals.length,2);assert.deepEqual(tsPayload.players[0].songOfTuan.intervals,JSON.parse(JSON.stringify(baseReport.songOfTuan.intervals)));
assert.equal(tsPayload.timeShiftLabel,'TS Burstboard');assert.equal(tsPayload.timeShiftSchemaVersion,1);assert.equal(tsPayload.scoringVersion,7);
assert.throws(()=>exporter.buildBurstComparisonHTML(sharp.arcana_name,[tsReport,{...baseReport,name:'Another Player'}]),/share the Time Shift category/);
assert.throws(()=>exporter.prepareBurstComparison({...tsRecord,timeShiftCategory:'without-time-shift'},tsSummary,names,1),/no longer matches/);
fs.writeFileSync(path.resolve(__dirname,'../../../midir-ts-burstboard-preview.html'),tsHtml);
console.log('Midir 54: hit-only findings, first-hit reversals/ties, zero condition coverage, irrelevant condition filtering, cached pair parity and TS comparison evidence passed.');

// Midir 55: all four passives excluded before choosing either winning window.
const passiveIds=[58009,58100,58101,58104],registry=require('../../cmd/dilmeterapi/static_data/skills.json');
for(const id of passiveIds){
  assert(burst.isExcludedBurstSkill(id));
  const source={...tsPlayer,damageEvents:[hit(100,100,sharpId),hit(500,999999,id),hit(31000,200,sharpId),hit(31500,150,id),hit(101000,300,sharpId),hit(101500,100,id)],skillActivations:[use(0,58005),use(31000,58005)],overallStats:{conditions:{}}};
  const sum={...tsSummary,players:{'123':source}};
  const results=burst.computeSessionBursts(sum,'v6.ndjson','Example',[30000]);
  for(const rec of results){const report=exporter.prepareBurstComparison(rec,sum,names,1);assert(report.events.some(e=>e.skillId===id&&e.excluded));assert.equal(report.skills.find(s=>s.id===id).name,registry[id].name);assert(!analysis.prepareBurstAnalysis(report).skills.has(id));assert.equal(report.events.filter(e=>e.kind==='hit'&&!e.excluded).reduce((v,e)=>v+e.damage,0),rec.damage);}
  assert.equal(results.find(r=>r.timeShiftCategory==='with-time-shift').damage,200);
  assert.equal(results.find(r=>r.timeShiftCategory==='without-time-shift').damage,300);
  assert.equal(burst.computeSessionBursts({...sum,players:{'123':{...source,damageEvents:[hit(100,100,id)],skillActivations:[use(100,sharpId)]}}},'only.ndjson','Example').length,0);
}
// Context duration is NOT hit exposure. Alias intervals overlap and must union;
// Pall can be recorded between all hits, with zero hit exposure. Adds excluded.
const iv=(lo,hi)=>({start:tsBase+lo,end:tsBase+hi,metaData:''});
const contextNames={803:'Pall of Ruination',912:"Purrling's Furious Charge",913:"Purrling's Furious Charge",487:'Time Shift'};
const durationPlayer={...one,damageEvents:[hit(500,100,sharpId),hit(18000,100,sharpId),hit(20000,100,sharpId)],skillActivations:[],overallStats:{conditions:{487:{intervals:[iv(0,2),iv(1,3)]}}}};
const durationSummary={startTime:tsBase,players:{'123':durationPlayer},targets:{boss:{...boss(7602,0,40000),conditions:{803:{intervals:[iv(2,5),iv(4,8),iv(29,34)]},912:{intervals:[iv(0,7)]},913:{intervals:[iv(5,10)]}}},add:{...boss(7616,0,40000),conditions:{803:{intervals:[iv(0,40)]}}}}};
const durWindow=burst.bestPlayerBurstWindow(durationPlayer,durationSummary,sharp.arcana_name,'with-time-shift');
assert(durWindow);
const ctx=analysis.burstContext(durationPlayer,durationSummary,durWindow.damageHits,durWindow.startMs,contextNames);
const pall=ctx.targetConditions.find(c=>c.id===803);assert.equal(pall.activeMs,7500);assert.equal(pall.percent,0);
assert.equal(ctx.targetConditions.filter(c=>[912,913].includes(c.id)).length,1);assert.equal(ctx.targetConditions.find(c=>c.id===912).activeMs,9500);
assert.equal(ctx.playerConditions.find(c=>c.id===487).activeMs,2500);
const durationPair=analysis.compareBurstPair({...alpha,context:ctx},{...beta,context:{...ctx,groupedConditions:[],targetConditions:[],playerConditions:[]}});
assert(durationPair.conditions.some(c=>c.name==='Pall of Ruination'&&c.measure==='Boss active time (s)'&&c.a===7.5&&c.b===0));
// A neutral, realistic-sized preview fixture with a five-player selection row.
const previewNames=['Player A','Player B','Player C','Player D','Player E'];
const sgIds=[59087,59084,59080,59082,59083,59085];
const previewPlayers=previewNames.map((name,i)=>{
  const id=String(i+1),events=Array.from({length:35+i*3},(_,j)=>hit(500+j*650,(j%5+1)*(250000-i*25000),sgIds[(j+i)%sgIds.length],j%3===0));
  events.push(...passiveIds.map((sk,j)=>hit(2700+j*4400+i*300,1700000+j*200000+i*100000,sk)));
  const player={id,name,damageEvents:events,skillActivations:[use(0,58005)],overallStats:{conditions:{487:{intervals:[iv(0,10+i*2)]},680:{intervals:[{...iv(0,32),metaData:`MCMBAMAX:f:${55+i*4};MCMBBD:f:${i===0?5.5:i===2?0:6};`}]},388:{intervals:[iv(0,30-i)]},193:{intervals:i===2?[{...iv(0,32),metaData:'SPDPC:f:1.735;SPDPET:f:1.315;'}]:i===1?[iv(0,32)]:[]},681:{intervals:i===2?[{...iv(0,32),metaData:'MCMPD:f:24.53;MCMPP:f:15.61;MCMPMD:f:24.53;MCMPMP:f:11.15;MCMPSR:f:914.30;'}]:i===0?[{...iv(0,32),metaData:'MCMPD:f:20;MCMPP:f:12;MCMPMD:f:20;'}]:[]},192:{intervals:i===2?[{...iv(0,32),metaData:'LSMA:f:35;MFCP:f:40;MCMLSSBBD:f:3.5;'}]:i===1?[{...iv(0,32),metaData:'LSMA:f:42;MFCP:f:45;MCMLSSBBD:f:0;'}]:[]},437:{intervals:i===0?[iv(0,15)]:[]},1016:{intervals:i===0?[iv(0,12)]:[]},1045:{intervals:i===0?[iv(10,20)]:[]},511:{intervals:[iv(0,32)]},512:{intervals:i===0?[]:[iv(0,32)]},513:{intervals:[iv(0,32)]},514:{intervals:[iv(0,32)]},515:{intervals:i===4?[iv(0,12)]:[iv(0,32)]}}}};
  const summ={startTime:tsBase,players:{[id]:player},targets:{boss:{...boss(7602,0,40000),conditions:{803:{intervals:[iv(3,9+i),iv(20,25)]},426:{intervals:[iv(0,20+i)]},[i%2?912:913]:{intervals:[iv(0,32)]},129:{intervals:i===0?[iv(10,20)]:[]},392:{intervals:i===0?[iv(0,8)]:i%2?[iv(0,32)]:[]},504:{intervals:i===0?[iv(5,15)]:[]},716:{intervals:i===0?[iv(0,8)]:[]},721:{intervals:i===0?[iv(4,12)]:[]},594:{intervals:i===0?[iv(0,18)]:i%2?[iv(0,32)]:[]},598:{intervals:i===0?[iv(16,32)]:[]},351:{intervals:[iv(0,10)]},182:{intervals:i===0?[iv(8,20)]:[]},1092:{intervals:i===2?[iv(8,20)]:[]},1093:{intervals:[iv(0,32)]},1094:{intervals:i===0||i%2?[iv(0,32)]:[]},511:{intervals:i===2?[]:[iv(0,32)]},512:{intervals:i===2?[]:[iv(0,32)]},513:{intervals:i===2?[]:[iv(0,32)]},514:{intervals:[iv(0,32)]},515:{intervals:i===2?[]:i===4?[iv(0,12)]:[iv(0,32)]}}}}};
  const rec=burst.computeSessionBursts(summ,`sample-${i}.ndjson`,'Example boss encounter')[0];
  return exporter.prepareBurstComparison(rec,summ,Object.fromEntries(sgIds.map(k=>[k,registry[k].name])),i+1,{...contextNames,426:'Death Mark',388:'Max Damage Increase'});
});
// 55.a: interval union within and across scopes, only selected effects,
// recorded song magnitude rather than duration, and no invented strength.
const contextPair=analysis.compareBurstPair(previewPlayers[0],previewPlayers[2]);
const condition=(name,measure)=>contextPair.conditions.find(c=>c.name===name&&(!measure||c.measure===measure));
assert.equal(condition('Purrling').a,30);assert.equal(condition('Purrling').b,30);
assert.equal(condition('Pet Lightning').a,14.5);assert.equal(condition('Pet Lightning').b,0);
assert.equal(condition('Pet Amp').a,11.5);assert.equal(condition('Pet Amp').b,0);
assert.equal(condition('KartRider Balloon').a,30);assert.equal(condition('KartRider Balloon').b,0);
assert.equal(condition('Physical Debuff').a,19.5);assert.equal(condition('Physical Debuff').b,9.5);
assert.equal(condition('Magic Debuff').a,9.5);assert.equal(condition('Magic Debuff').b,19.5);
assert.equal(condition('Damage Amp').a,19.5);assert.equal(condition('Damage Amp').b,0);
assert.equal(condition('Physical / Alchemic / Magic Increase').a,19.5);
assert.equal(condition('Brio · Protection').a,30);assert.equal(condition('Brio · Magic Protection').b,0);
assert.equal(condition('Enemy · Aspect of Fortification').a,30);assert.equal(condition('Enemy · Aspect of Fortification').b,0);assert.equal(condition('Player · Aspect of Might').a,30);
assert.equal(condition('Player · Aspect of Fortification').a,0);assert.equal(condition('Player · Aspect of Fortification').b,30);
assert(!contextPair.conditions.some(c=>c.name.includes('Aspect of Focus')));
assert(previewPlayers[0].context.groupedConditions.some(c=>c.key==='player-aspect-514'&&c.activeMs===30000));
assert(previewPlayers[0].context.targetConditions.some(c=>c.id===514));
assert(previewPlayers[4].context.groupedConditions.some(c=>c.key==='enemy-aspect-515'&&c.activeMs===11500));
assert.equal(condition('Battlefield Overture','Max attack %').a,55);assert.equal(condition('Battlefield Overture','Max attack %').b,63);
assert.equal(condition('Vivace','Magic attack %').b,35);assert.equal(condition('Vivace','Casting speed %').b,40);
assert.equal(condition('March Song').aPresent,false);assert.equal(condition('March Song').bPresent,true);assert(Math.abs(condition('March Song').b-73.5)<1e-9);
assert.equal(condition('March Song').measure,'Walk speed %');
const unknownMarch=analysis.compareBurstPair(previewPlayers[1],previewPlayers[2]).conditions.find(c=>c.name==='March Song');assert.equal(unknownMarch.aPresent,true);assert.equal(unknownMarch.a,null);
assert.equal(condition('Enduring Melody','Defense').b,24.53);assert.equal(condition('Enduring Melody','Protection').b,15.61);assert.equal(condition('Enduring Melody','Magic Protection').a,null);
assert.equal(contextPair.conditions.filter(c=>c.name==='Enduring Melody').length,4);
assert.equal(previewPlayers[2].context.music.find(c=>c.id===193).metrics.length,1);assert.equal(previewPlayers[2].context.music.find(c=>c.id===681).metrics.length,4);
assert.equal(condition('Battlefield Overture','Bonus damage %').a,5.5);assert.equal(condition('Battlefield Overture','Bonus damage %').b,0);assert.equal(condition('Vivace','Bonus damage %').b,3.5);
const readMusic=load('musicStrength');
for(const [id,key] of [[680,'MCMBBD'],[192,'MCMLSSBBD']]){const fields=readMusic.SONGS.find(s=>s.id===id).metrics;assert.equal(readMusic.readMusicMetrics(key+':f:0;',fields)[0].value,0);assert.equal(readMusic.readMusicMetrics('MCMBGA:b:true;',fields).length,0);assert.equal(readMusic.readMusicMetrics(key+':f:7.7;',fields)[0].value,7.7);}
const marchFields=readMusic.SONGS.find(s=>s.id===193).metrics;
assert(Math.abs(readMusic.readMusicMetrics('SPDPC:f:1.6188;SPDPET:f:1.27846;',marchFields)[0].value-61.88)<1e-9);
assert.equal(readMusic.readMusicMetrics('SPDPC:f:NaN;SPDPET:f:1.3;',marchFields).length,0);
assert.equal(readMusic.readMusicMetrics('SPDPC:f:1;',marchFields)[0].value,0);
// Bonus strength follows the same known-coverage rules as other song metrics.
const bonusPlayer={...first,overallStats:{conditions:{680:{intervals:[{...iv(0,10),metaData:'MCMBAMAX:f:77;MCMBBD:f:7.7;'},{...iv(10,20),metaData:'MCMBAMAX:f:92;MCMBBD:f:0;'},{...iv(20,32),metaData:'MCMBAMAX:f:90;'}]}}}};
const bonusContext=analysis.burstContext(bonusPlayer,comparisonSummary,burst.bestPlayerBurstWindow(first,comparisonSummary,sharp.arcana_name).damageHits,t+100);
const bonusMetric=bonusContext.music.find(c=>c.id===680).metrics.find(m=>m.key==='MCMBBD');assert.equal(bonusMetric.coveredMs,19900);assert(Math.abs(bonusMetric.average-7.7*9900/19900)<1e-9);
// A changing March Song is weighted by known, unambiguous coverage only.
const marchPlayer={...first,overallStats:{conditions:{193:{intervals:[
  {...iv(0,10),metaData:'SPDPC:f:1.6;'}, {...iv(10,20),metaData:'SPDPC:f:1.7;'},
  {...iv(20,25),metaData:'SPDPC:f:1.8;'}, {...iv(20,25),metaData:'SPDPC:f:1.9;'},
  {...iv(25,32),metaData:'SPDPET:f:1.3;'}
]}}}};
const marchContext=analysis.burstContext(marchPlayer,comparisonSummary,burst.bestPlayerBurstWindow(first,comparisonSummary,sharp.arcana_name).damageHits,t+100);
const marchMetric=marchContext.music.find(c=>c.id===193).metrics[0];
assert.equal(marchMetric.coveredMs,19900);assert(Math.abs(marchMetric.average-(60*9900+70*10000)/19900)<1e-9);

assert(!contextPair.conditions.some(c=>['Death Mark','Time Shift','Max Damage Increase','Rage Impact'].includes(c.name)||c.measure==='Active time (s)'));
assert(previewPlayers[0].context.targetConditions.some(c=>c.id===426),'unrendered raw evidence is retained');
const {readIcon,iconNames}=require('../../tools/icon-atlas/read-icon.cjs');
const assetNames=new Map(iconNames('skills').map(f=>[f.toLowerCase(),f]));
const fixtureIcons=Object.fromEntries(sgIds.flatMap(id=>{const name=assetNames.get(registry[id]?.iconUrl?.toLowerCase());const image=name&&readIcon('skills/'+name);return image?[[id,'data:image/png;base64,'+image.toString('base64')]]:[];}));
assert(Object.keys(fixtureIcons).length>=4);
const preview=exporter.buildBurstComparisonHTML('Sacred Guardian',previewPlayers,undefined,fixtureIcons);
fs.writeFileSync(path.resolve(__dirname,'../../../midir55-preview.html'),preview);
console.log('Midir 55/55.a: passive exclusions, clipped duration, grouped interval unions, requested effects only, music strength/absence/unknown and five-player fixture passed.');

// Aligned 10s segments: offset search, ordered evidence, raw hit totals and
// half-open boundaries. Repeated hits within a second don't become casts.
const segmentTools=load('burstSegments');
const segmentHit=(t,skillId,damage=100,extra={})=>({kind:'hit',t,skillId,damage,...extra});
const seqIds=[59087,59084,59080,59082,59083,59085];
const seqTimes=[0,1700,3100,4700,6300,9500];
const sa=seqTimes.map((t,i)=>segmentHit(t,seqIds[i]));
const sb=seqTimes.map((t,i)=>segmentHit(t+12500,seqIds[i],900));
const aa=segmentTools.prepareSegments(sa),bb=segmentTools.prepareSegments(sb);
const matches=segmentTools.matchSegments(aa,bb);assert.equal(matches.length,1);
assert.equal(matches[0].a.startMs,0);assert.equal(matches[0].b.startMs,12500);
assert.equal(matches[0].matched,6);assert.equal(matches[0].a.damage,600);assert.equal(matches[0].b.damage,5400);
assert.equal(matches[0].a.endMs-matches[0].a.startMs,10000);assert.equal(matches[0].b.endMs-matches[0].b.startMs,10000);
const withNoise=sa.concat([segmentHit(0,seqIds[0],400),segmentHit(9999,58009,1e9),segmentHit(200,58100,1e9),segmentHit(400,58101,1e9),segmentHit(600,58104,1e9),segmentHit(500,seqIds[1],1e9,{excluded:true}),{kind:'use',t:200,skillId:seqIds[2]},segmentHit(10000,seqIds[0]),segmentHit(30000,seqIds[0]),segmentHit(-1,seqIds[0])]);
const noisy=segmentTools.prepareSegments(withNoise).windows[0];assert.equal(noisy.damage,1000);assert.equal(noisy.hits,7);assert.equal(noisy.observations,6);assert.equal(noisy.bins[0].skills[0].hits,2);
assert.equal(segmentTools.matchSegments(segmentTools.prepareSegments(withNoise),bb)[0].matched,6);
const backwards=segmentTools.prepareSegments(seqTimes.map((t,i)=>segmentHit(t,seqIds[seqIds.length-i-1])));
assert(!segmentTools.matchSegments(aa,backwards).some(m=>m.matched===6),'reversed skill order is not a perfect match');
assert.equal(segmentTools.matchSegments(segmentTools.prepareSegments(sa.slice(0,2)),bb).length,0);
const simultaneous=segmentTools.prepareSegments([segmentHit(100,59087),segmentHit(100,59084),segmentHit(100,59087)]);assert.equal(simultaneous.windows[0].observations,2);assert.equal(simultaneous.windows[0].hits,3);
const longer=sa.concat(sa.map(e=>({...e,t:e.t+10000})),sa.map(e=>({...e,t:e.t+20000})));
const threeMatches=segmentTools.matchSegments(segmentTools.prepareSegments(longer),segmentTools.prepareSegments(longer));assert.equal(threeMatches.length,3);
for(const side of ['a','b']){const windows=threeMatches.map(m=>m[side]).sort((a,b)=>a.startMs-b.startMs);assert(windows.every((m,i)=>!i||windows[i-1].endMs<=m.startMs));}
const fixturePair=analysis.buildBurstAnalysis(previewPlayers).pairs[0];assert(fixturePair.segments.length>0);
console.log('Aligned 10s matches: shifted windows, order, repeated hits, exclusions, sparse evidence, exact boundaries and nonoverlap passed.');

// Midir 56: Mixed uses actual winning Arcana and descriptive cross-skill matches.
const mixedIndex=burst.newBurstIndex();mixedIndex.sessions[rec1.sessionId]={signature:'test',records:all};
const mixedRank=burst.rankBurstRecords(mixedIndex,'Mixed');assert.equal(mixedRank.length,2);
for(const [i,r] of mixedRank.entries())assert.equal(exporter.prepareBurstComparison(r,summary,{},i+1).arcanaName,r.arcanaName);
const mixPlayer=(base,name,arcanaName,skills)=>{
  const events=skills.flatMap(s=>s.times.map(t=>segmentHit(t,s.id,s.each)));
  return {...base,name,arcanaName,damage:events.reduce((a,e)=>a+e.damage,0),hits:events.length,events,
    skills:skills.map(s=>({id:s.id,name:s.name,damage:s.each*s.times.length,hits:s.times.length,observedUses:0,largest:s.each}))};
};
const mixedA=mixPlayer(previewPlayers[0],'Player A',sharp.arcana_name,[{id:21002,name:'Magnum Shot',times:[0,4000,8000,12000],each:2000000},{id:sharpId,name:'Ignis Plume',times:[20000],each:3000000}]);
const mixedB=mixPlayer(previewPlayers[2],'Player B','Dark Diviner',[{id:30102,name:'Thunder',times:[1000,5000,9000,13000],each:1000000},{id:59040,name:'Shadow Flare',times:[25000],each:3100000}]);
const mixedC=mixPlayer(previewPlayers[3],'Player C',guardian.arcana_name,[{id:guardianId,name:'Pledge of Penance',times:[10000],each:800000}]);
for(const id of [58009,58100,58101,58104])mixedA.events.push(segmentHit(1000,id,1e9));
mixedA.events.push({kind:'use',t:2000,skillId:21002},segmentHit(30000,21002,1e9),segmentHit(100,21002,1e9,{excluded:true}));
const mixedAnalysis=analysis.buildBurstAnalysis([mixedA,mixedB,mixedC],true);const mixedPair=mixedAnalysis.pairs[0];
assert.equal(mixedPair.mixedMatches.length,2);assert.equal(mixedPair.mixedMatches[0].a.name,'Magnum Shot');assert.equal(mixedPair.mixedMatches[0].b.name,'Thunder');assert.equal(mixedPair.mixedMatches[0].a.hits,4);assert.equal(mixedPair.mixedMatches[0].a.damage,8000000);assert(mixedPair.mixedMatches[0].timing&&!mixedPair.mixedMatches[0].damage);
assert.equal(mixedPair.mixedMatches[1].a.name,'Ignis Plume');assert.equal(mixedPair.mixedMatches[1].b.name,'Shadow Flare');assert(mixedPair.mixedMatches[1].damage&&!mixedPair.mixedMatches[1].timing);
assert.equal(mixedAnalysis.pairs[1].mixedMatches.length,0);assert.equal(mixedPair.skills.length,0);assert.equal(mixedPair.notes.length,0);assert.equal(mixedPair.segments,undefined);assert.equal(mixedAnalysis.trends.length,0);
assert.throws(()=>exporter.buildBurstComparisonHTML('Mixed',[mixedA,{...mixedB,timeShiftCategory:'without-time-shift'}]),/share the Time Shift category/);
const previewMixedA={...mixedA,events:mixedA.events.filter(e=>e.kind==='hit'&&e.t<30000&&!e.excluded&&!burst.isExcludedBurstSkill(e.skillId))};
const mixedHtml=exporter.buildBurstComparisonHTML('Mixed',[previewMixedA,mixedB,mixedC].map((p,i)=>({...p,rank:i+1})));
const payload=JSON.parse(mixedHtml.match(/<script id="burst-data" type="application\/json">(.*?)<\/script>/s)[1]);
assert.equal(payload.comparisonMode,'mixed');assert.equal(payload.players[1].arcanaName,'Dark Diviner');assert.equal(payload.scoringVersion,7);
fs.writeFileSync(path.resolve(__dirname,'../../../midir56-mixed-preview.html'),mixedHtml);
console.log('Midir 56 Mixed: actual Arcana, exact winner, material cross-skill hits, timing and damage similarity, sparse/no match, exclusions, mode and TS separation passed.');

// 56.b: exact peak vs brute force, no-alignment fallback, evidence parity.
const peakFixture=[segmentHit(123,59087,100),segmentHit(10122,59084,200),segmentHit(10123,59083,1),segmentHit(25000,59087,50),segmentHit(600,58009,1e9)];
const exactPeak=segmentTools.prepareSegments(peakFixture).peak;assert.equal(exactPeak.startMs,123);assert.equal(exactPeak.damage,300);assert.equal(exactPeak.endMs,10123);assert.equal(exactPeak.hits,2);
let seed=42;const rand=()=>((seed=Math.imul(seed,1664525)+1013904223|0)>>>0)/4294967296;
for(let i=0;i<100;i++){const hits=Array.from({length:50},()=>segmentHit(Math.floor(rand()*30000),59087,1+Math.floor(rand()*1000)));const starts=[0,20000,...hits.map(e=>Math.min(e.t,20000))];const best=Math.max(...starts.map(t=>hits.filter(e=>e.t>=t&&e.t<t+10000).reduce((sum,e)=>sum+e.damage,0)));assert.equal(segmentTools.prepareSegments(hits).peak.damage,best);}
const noAlign=analysis.compareBurstPair({...previewPlayers[0],events:[segmentHit(123,59087,100)]},{...previewPlayers[1],events:[segmentHit(20000,59084,500)]});assert.equal(noAlign.segments.length,0);assert.equal(noAlign.peak.a.damage,100);assert.equal(noAlign.peak.b.damage,500);
const preparedEvidence=analysis.prepareBurstAnalysis(previewPlayers[0]);for(const [key,gaps] of preparedEvidence.transitions){assert.equal(preparedEvidence.occurrences.get(key).length,gaps.length);}for(const [key,gaps] of preparedEvidence.sequences){assert.equal(preparedEvidence.occurrences.get(key).length,gaps.length);}
for(const pair of analysis.buildBurstAnalysis(previewPlayers).pairs){for(const f of pair.patternFindings||[]){assert(pair.notes[f.noteIndex]);assert(f.skills.length>=2);}}
const sparsePlayers=[{...previewPlayers[0],events:[segmentHit(123,59087,100)],damage:100,hits:1,skills:[{id:59087,name:registry[59087].name,damage:100,hits:1,observedUses:0,largest:100}]},{...previewPlayers[1],events:[segmentHit(20000,59084,500)],damage:500,hits:1,skills:[{id:59084,name:registry[59084].name,damage:500,hits:1,observedUses:0,largest:500}]}];
fs.writeFileSync(path.resolve(__dirname,'../../../midir56b-sparse.html'),exporter.buildBurstComparisonHTML('Sacred Guardian',sparsePlayers,undefined,fixtureIcons));
console.log('56.b exact peak, 100 brute-force windows, sparse fallback, occurrence evidence parity and icon fixture passed.');

// 57: build the three pages from independently verified winning recordings.
const make57=(id,name,skill,events,useAt=[],recordingId='recording-00000000000000000000000000000057')=>({recordingId,startTime:tsBase,players:{[id]:{id,name,damageEvents:events.map(([at,dmg])=>hit(at,dmg,skill)),skillActivations:useAt.map(at=>use(at,58005)),overallStats:{conditions:{680:{intervals:[{...iv(0,65),metaData:'MCMBAMAX:f:77;MCMBBD:f:7.7;'}]},1124:{intervals:[{...iv(70,75),attackerId:'99',metaData:'SBT:8:456;'}]}}}}},targets:{boss:{...boss(7602,0,90000),conditions:{803:{intervals:[iv(0,70)]}}}}});
const sessions57={
 'sprint.ndjson':make57('a','Player A',sharpId,[[1000,3000000],[1500,3000000]],[],'recording-00000000000000000000000000000051'),
 'sustain.ndjson':make57('a','Player A',guardianId,Array.from({length:12},(_,i)=>[1000+i*5000,1600000]),[],'recording-00000000000000000000000000000052'),
 'other.ndjson':make57('b','Player B',sharpId,Array.from({length:12},(_,i)=>[1000+i*5000,1200000])),
 'short.ndjson':make57('c','Player C',sharpId,[[1000,2000000]],[11000]),
};
const index57=burst.newBurstIndex();for(const [id,sum] of Object.entries(sessions57))index57.sessions[id]={signature:id,records:burst.computeSessionBursts(sum,id,id.replace('.ndjson',''))};
const pages57=arc=>Object.fromEntries([10,30,60].map(seconds=>[seconds,burst.rankBurstRecords(index57,arc,'without-time-shift',seconds*1000).map((r,i)=>exporter.prepareBurstComparison(r,sessions57[r.sessionId],Object.fromEntries([sharpId,guardianId].map(id=>[id,registry[id].name])),i+1,contextNames))]));
const mixed57=pages57('Mixed'),sharp57=pages57(sharp.arcana_name);
assert.equal(mixed57[10].find(p=>p.name==='Player A').arcanaName,sharp.arcana_name);assert.equal(mixed57[30].find(p=>p.name==='Player A').arcanaName,guardian.arcana_name);assert.equal(mixed57[60].find(p=>p.name==='Player A').arcanaName,guardian.arcana_name);
assert.equal(mixed57[10].length,3);assert.equal(mixed57[30].length,2);assert.equal(mixed57[60].length,2);
for(const [seconds,players] of Object.entries(mixed57))for(const p of players){assert.equal(p.windowSeconds,Number(seconds));assert(p.events.every(e=>e.t>=0&&e.t<Number(seconds)*1000));assert.equal(p.context.music[0].coveredMs,Number(seconds)*1000);assert.equal(p.context.groupedConditions.find(g=>g.key==='pall')?.activeMs??p.context.targetConditions.find(c=>c.id===803).activeMs,Number(seconds)*1000);assert.equal(p.songOfTuan.intervals[0].start,tsBase+70);}
assert(mixed57[60].some(p=>p.events.some(e=>e.t>=30000)));assert(analysis.prepareBurstAnalysis(sharp57[60][0]).segments.windows.some(w=>w.startMs>=40000));
assert.equal(analysis.compareBurstPair(sharp57[10][0],sharp57[10][1]).peak.a.endMs,10000);
assert.throws(()=>exporter.buildBurstComparisonHTML(sharp.arcana_name,mixed57[30],undefined,{},mixed57),/share the selected Arcana/);
assert.throws(()=>exporter.buildBurstComparisonHTML('Mixed',mixed57[30],undefined,{}, {...mixed57,60:mixed57[10]}),/duration mismatch/);
for(const [arc,pages,filename] of [['Mixed',mixed57,'midir57-mixed.html'],[sharp.arcana_name,sharp57,'midir57-arcana.html']]){
  const html=exporter.buildBurstComparisonHTML(arc,pages[30],undefined,fixtureIcons,pages);
  const payload=JSON.parse(html.match(/<script id="burst-data" type="application\/json">(.*?)<\/script>/s)[1]);
  assert.equal(payload.durationSchemaVersion,1);assert.equal(payload.windowSeconds,30);assert.equal(payload.durationWindows[10].windowSeconds,10);assert.equal(payload.durationWindows[60].windowSeconds,60);assert.equal(payload.roster.length,3);
  assert.equal(payload.durationWindows[60].players[0].damage,pages[60][0].damage);
  new vm.Script([...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].at(-1)[1]);
  fs.writeFileSync(path.resolve(__dirname,'../../../'+filename),html);
}
console.log('57 multi-duration export: independent recordings and Arcana, missing duration, full duration context, Tuan history, payload validation and 60s analysis passed.');

// Stage 4: use actual scored synthetic recordings for the self-comparison.
// Each duration is ranked independently; rank slots are not character IDs.
const personalIndex=burst.newBurstIndex(),personalSessions={};
for(let i=0;i<5;i++){
 const id=`personal-${i}.ndjson`;
 const sum=make57('a','Player A',sharpId,Array.from({length:12},(_,j)=>[1000+j*5000,1000000+(i===0&&j<2?4000000:i*300000)]),[],`recording-${String(100+i).padStart(32,'0')}`);
 // Distinct original recording date; relative combat fixture timestamps remain consistent.
 sum.startTime=tsBase-i*86400;
 personalSessions[id]=sum;
 personalIndex.sessions[id]={signature:id,records:burst.computeSessionBursts(sum,id,`Example run ${i+1}`)};
}
const personalMeta={playerKey:'player a',playerName:'Player A'};
const personalPages=Object.fromEntries([10,30,60].map(seconds=>[seconds,Object.values(personalIndex.sessions).flatMap(e=>e.records).filter(r=>r.timeShiftCategory==='without-time-shift'&&burst.burstDuration(r)===seconds*1000).sort((a,b)=>b.damage-a.damage||a.startMs-b.startMs).slice(0,seconds===60?3:5).map((r,i)=>exporter.prepareBurstComparison(r,personalSessions[r.sessionId],{[sharpId]:registry[sharpId].name},i+1,contextNames))]));
assert.equal(personalPages[10].length,5);assert.equal(personalPages[30].length,5);assert.equal(personalPages[60].length,3);assert.notEqual(personalPages[10][0].sessionId,personalPages[60][0].sessionId);
const personalHtml=exporter.buildBurstComparisonHTML(sharp.arcana_name,personalPages[30],undefined,fixtureIcons,personalPages,personalMeta);
const personalData=JSON.parse(personalHtml.match(/<script id="burst-data" type="application\/json">(.*?)<\/script>/s)[1]);
assert.equal(personalData.personalComparison.playerName,'Player A');assert.equal(personalData.personalComparison.schemaVersion,1);assert.equal(personalData.roster.length,5);
for(const [seconds,page] of [[30,personalData],[10,personalData.durationWindows[10]],[60,personalData.durationWindows[60]]]){
 assert.equal(page.players.length,personalPages[seconds].length);assert.equal(page.analysis.pairs.length,page.players.length*(page.players.length-1)/2);
 for(const [i,p] of page.players.entries()){assert.equal(p.name,'Player A');assert.equal(p.displayName,'#'+(i+1));assert.equal(p.selectionKey,'rank:'+(i+1));assert.equal(p.comparisonId,`personal-${seconds}-${i+1}`);assert.equal(p.songOfTuan.intervals[0].start,tsBase+70);assert.equal(p.sessionId,personalPages[seconds][i].sessionId);assert.equal(p.damage,personalPages[seconds][i].damage);}
}
assert.throws(()=>exporter.buildBurstComparisonHTML(sharp.arcana_name,personalPages[30],undefined,{},personalPages),/only appear once/);
assert.throws(()=>exporter.buildBurstComparisonHTML(sharp.arcana_name,personalPages[30],undefined,{}, {...personalPages,10:[personalPages[10][0],{...personalPages[10][0],rank:2}]},personalMeta),/distinct recordings/);
assert.throws(()=>exporter.buildBurstComparisonHTML(sharp.arcana_name,personalPages[30],undefined,{}, {...personalPages,10:[{...personalPages[10][0],name:'Player B'}]},personalMeta),/one character/);
fs.writeFileSync(path.resolve(__dirname,'../../../midir58-personal.html'),personalHtml);
new vm.Script([...personalHtml.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].at(-1)[1]);
console.log('58 personal report: five independent rank slots, original names and evidence, missing slots, normal duplicate rejection, distinct sources and syntax passed.');

// Optional end-to-end HTTP fixture for the icon atlas. The test server routes
// /images/ through production NewHandler and retains loose fallbacks. Each
// output uses the real export loader, not manually constructed data URLs.
if(process.env.MIDIR_ATLAS_TEST_URL) (async()=>{
 const rawSkills=require('../../cmd/dilmeterapi/static_data/skills.json');
 const overrides=require('../../cmd/dilmeterapi/static_data/overrides.json');
 const iconRegistry=Object.fromEntries(Object.entries(rawSkills).map(([id,s])=>[id,{iconUrl:s.iconUrl?'/images/skills/'+s.iconUrl:undefined}]));
 for(const [id,s] of Object.entries(overrides.skills||{}))if(s.iconUrl)iconRegistry[id]={iconUrl:s.iconUrl.startsWith('/')?s.iconUrl:'/images/'+s.iconUrl};
 const expectedPaths=new Map();
 for(const p of previewPlayers)for(const s of p.skills){const u=iconRegistry[s.id]?.iconUrl;if(u&&/^\/images\/[A-Za-z0-9_./%-]+\.(?:png|jpe?g|webp|gif)$/i.test(u))expectedPaths.set(s.id,u);}
 const icons=await exporter.loadBurstSkillIcons(previewPlayers,iconRegistry);
 assert(expectedPaths.size>=8);assert.equal(Object.keys(icons).length,expectedPaths.size,'all expected local fixture icons embedded');
 for(const [id,u] of expectedPaths){
  assert(icons[id]?.startsWith('data:image/png;base64,'));
  const resp=await fetch(process.env.MIDIR_ATLAS_TEST_URL.replace(/\/$/,'')+u);
  assert(resp.ok);assert.equal(icons[id],'data:image/png;base64,'+Buffer.from(await resp.arrayBuffer()).toString('base64'));
 }
 const html=exporter.buildBurstComparisonHTML('Sacred Guardian',previewPlayers,undefined,icons);
 const baseline=exporter.buildBurstComparisonHTML('Sacred Guardian',previewPlayers,undefined,{});
 const readData=h=>JSON.parse(h.match(/<script id="burst-data" type="application\/json">(.*?)<\/script>/s)[1]);
 assert.deepEqual(readData(html),readData(baseline),'atlas icons do not alter combat evidence');
 assert.deepEqual(JSON.parse(html.match(/<script id="skill-icons" type="application\/json">(.*?)<\/script>/s)[1]),JSON.parse(JSON.stringify(icons)));
 const output=process.env.MIDIR_ATLAS_TEST_REPORT||path.resolve(__dirname,'../../../midir60-atlas-export.html');
 fs.writeFileSync(output,html);console.log('Atlas export HTTP fixture: '+expectedPaths.size+' native icons embedded, unchanged evidence.');
})().catch(e=>{console.error(e);process.exitCode=1;});

// Verify actual HTML download names (not just the shared formatter).
exporter.downloadBurstComparisonHTML(sharp.arcana_name,[p1,p2],{from:'2026-01-01',through:'2026-01-31',timeZone:'UTC'});
assert.equal(downloadedNames.at(-1),'AS 2 Leader 12 9 26.html');
exporter.downloadBurstComparisonHTML(sharp.arcana_name,personalPages[30],undefined,{},personalPages,personalMeta,1);
assert.equal(downloadedNames.at(-1),'AS 1 Leader 12 9 26.html');
exporter.downloadBurstComparisonHTML(sharp.arcana_name,[{...p1,timeShiftCategory:'with-time-shift'}]);
assert.equal(downloadedNames.at(-1),'AS 1 TSBurst 12 9 26.html');
exporter.downloadBurstComparisonHTML(sharp.arcana_name,[],undefined,{}, {10:[{...p1,windowSeconds:10}],30:[],60:[{...p2,windowSeconds:60}]},undefined,2);
assert.equal(downloadedNames.at(-1),'AS 2 Leader 12 9 26.html');
console.log('Leaderboard HTML downloads: historical scope, personal history count, TS and missing primary duration names passed.');
