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
const summary={startTime:tsBase,players:{'123':one,'567':two},targets:{boss:boss(7602,0,15000),boss2:boss(7603,34000,40000)}};
const all = burst.computeSessionBursts(summary,'mix.ndjson','Mixed content');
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
const linkedRecords=burst.computeSessionBursts(linkedSummary,'linked.ndjson','Multi-encounter');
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
assert.match(ui, /@click="exportComparison"/);
assert.match(ui, /formatSessionDate\(record\)/, 'leaderboard shows the saved session date');
assert.match(ui, /signature = ledger.value.sessions\[record.sessionId\]/, 'legacy caches should resolve dates without rescanning sessions');
assert.match(ui, /:model-value="isCompared\(record.playerKey\)"/);
assert.match(ui, /MAX_COMPARISON_PLAYERS = 8/);
assert.match(ui, /const summaries = new Map/);
assert.match(ui, /const uniqueIds = \[\.\.\.new Set\(records.map/);
assert.match(ui, /error instanceof BurstRecordMismatchError/);
assert.match(ui, /const updatedRecords = computeSessionBursts\(summary/);
assert.match(ui, /staleRecord = record/);
assert.match(ui, /Repeating Export will not fix it/);
assert.doesNotMatch(ui, /onMounted\s*\(/,'must not start scanning on page open');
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
const records=burst.computeSessionBursts(comparisonSummary,'test.ndjson','Sample encounter');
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
const changedBossConditions={...beta,context:{...beta.context,targetConditions:[{id:803,name:'Pall of Ruination',percent:60}],playerConditions:[{id:388,name:'Example buff',percent:40},{id:123,name:'Cosmetic',percent:100}]}};
const comparedConditions=analysis.compareBurstPair(gamma,changedBossConditions);assert(comparedConditions.conditions.some(c=>c.name==='Pall of Ruination'&&c.significant&&c.delta===-60));assert(comparedConditions.conditions.some(c=>c.name==='Example buff'&&c.significant));assert(!comparedConditions.conditions.some(c=>c.name==='Cosmetic'));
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
assert.equal(analysisPayload.scoringVersion,5);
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
const neutralHtml=exporter.buildBurstComparisonHTML(sharp.arcana_name,[gearedLeader,frequentChallenger]);assert.match(neutralHtml,/among all selected players/);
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
const pallOnly={...similarStrong,context:{...zeroConditions.context,targetConditions:[{id:803,name:'Pall of Ruination',percent:100}]}};
const absentComparison=analysis.compareBurstPair(pallOnly,zeroConditions);
assert.equal(absentComparison.focus,'conditions');assert(absentComparison.conditions.some(c=>c.name==='Pall of Ruination'&&c.a===100&&c.b===0&&c.significant));
const shortWindow={...baselineStrength,context:{...baselineStrength.context,observedMs:15000}};
assert(analysis.compareBurstPair(alpha,shortWindow).notes.some(n=>n.includes('landed 4 more')),'raw best-window hit differences are not normalized to encounter length');
// All-pair cached result must equal isolated comparisons, including rank neutrality.
const everyone=[ordered,reverse,alpha,stronger,zeroConditions];const preparedAll=analysis.buildBurstAnalysis(everyone);
assert.equal(preparedAll.pairs.length,10);
for(const {a,b,...pairResult} of preparedAll.pairs)assert.equal(JSON.stringify(pairResult),JSON.stringify(analysis.compareBurstPair(everyone[a],everyone[b])));
assert.equal(JSON.stringify(preparedAll.trends),JSON.stringify(analysis.sharedSequences(everyone)));
// Export exactly the selected category. Pre-window use is retained as separate
// context even though it is intentionally not an in-window activation marker.
const tsPlayer={...one,damageEvents:[hit(95000,1000,sharpId),hit(100000,2000,sharpId),hit(110000,100,sharpId)],skillActivations:[use(60000,58005)],overallStats:{conditions:{487:{intervals:[{start:tsBase+60,end:tsBase+80,metaData:''}]}}}};
const tsSummary={startTime:tsBase,players:{'123':tsPlayer},targets:{boss:boss(7602,0,150000)}};
const tsRecords=burst.computeSessionBursts(tsSummary,'ts.ndjson','Time Shift fixture');
const tsRecord=tsRecords.find(r=>r.timeShiftCategory==='with-time-shift'),baseRecord=tsRecords.find(r=>r.timeShiftCategory==='without-time-shift');
assert(tsRecord&&baseRecord);assert.equal(tsRecord.damage,3100);assert.equal(baseRecord.damage,2100);
const tsReport=exporter.prepareBurstComparison(tsRecord,tsSummary,names,1),baseReport=exporter.prepareBurstComparison(baseRecord,tsSummary,names,1);
assert.equal(tsReport.startMs,t+95000);assert.equal(tsReport.events.filter(e=>e.kind==='use').length,0);
assert.equal(JSON.stringify(tsReport.timeShift.usesAtMs),JSON.stringify([t+60000]));
assert.equal(JSON.stringify(tsReport.timeShift.classificationIntervals),JSON.stringify([[t+60000,t+100000]]));
assert.equal(baseReport.timeShift.classificationIntervals.length,0);
const tsHtml=exporter.buildBurstComparisonHTML(sharp.arcana_name,[tsReport]);
const tsPayload=JSON.parse(tsHtml.match(/<script id="burst-data" type="application\/json">(.*?)<\/script>/s)[1]);
assert.equal(tsPayload.timeShiftLabel,'TS Burstboard');assert.equal(tsPayload.timeShiftSchemaVersion,1);assert.equal(tsPayload.scoringVersion,5);
assert.throws(()=>exporter.buildBurstComparisonHTML(sharp.arcana_name,[tsReport,{...baseReport,name:'Another Player'}]),/share the Time Shift category/);
assert.throws(()=>exporter.prepareBurstComparison({...tsRecord,timeShiftCategory:'without-time-shift'},tsSummary,names,1),/no longer matches/);
fs.writeFileSync(path.resolve(__dirname,'../../../midir-ts-burstboard-preview.html'),tsHtml);
console.log('Midir 54: hit-only findings, first-hit reversals/ties, zero condition coverage, irrelevant condition filtering, cached pair parity and TS comparison evidence passed.');
