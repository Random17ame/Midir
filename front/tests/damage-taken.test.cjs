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
const {buildPortableReportPayload,renderPortableReportHTML}=load('portableReport');
const origin=1797950000, receiver='90071992547409931', boss='90071992547409933', add='90071992547409934';
const player={id:receiver,name:"Hero's name",overallStats:{totalDamage:0,skills:{}},damageByTarget:{}};
const other={...player,id:'2',name:'Other'};
const event=(attackerId,offset,damage,manaDamage,precision='millisecond')=>({attackerId,attackerName:'Enemy',skillId:42,atMs:origin*1000+offset,timestampPrecision:precision,damage,manaDamage,critical:true,delayed:false});
const summary={startTime:origin,encounterDuration:60,totalDamage:0,targets:{},players:{[receiver]:player,'2':other},damageTakenEventsAvailable:true,damageTaken:{[receiver]:{events:[event(boss,1200,100,20),event(add,2200,0,25),event(boss,4000,30,0,'second'),event(boss,5999,10,0),event(boss,6100,1,0)]},'2':{events:[event(boss,2000,80,0)]}}};
const payload=JSON.parse(buildPortableReportPayload(summary,'Incoming',receiver,{42:'Test Skill'}));
assert.equal(payload.damageTakenSchemaVersion,1);
assert.equal(payload.damageTakenEvidence,'recorded');
assert.equal(payload.damageTakenPlayers.length,1);
assert.equal(payload.damageTakenEvents.length,5);
assert.equal(payload.damageTakenEvents[0].playerId,receiver);
assert.equal(payload.damageTakenEvents[0].attackerId,boss);
assert.equal(payload.damageTakenEvents[0].relativeMs,1200);
assert.equal(payload.damageTakenEvents[0].damage,100);
assert.equal(payload.damageTakenEvents[0].manaDamage,20);
assert.equal(payload.damageTakenEvents[2].timestampPrecision,'second');
const html=renderPortableReportHTML(JSON.stringify(payload));
assert(html.includes('id="damage-taken-tab"')&&html.includes('id="taken-chart"')&&html.includes('id="taken-detail-page"'));
const script=html.match(/<script>\s*([\s\S]+?)<\/script>/)[1];
new vm.Script(script);
const filter=vm.runInNewContext('('+script.slice(script.indexOf('function filterTakenEvents'),script.indexOf('  let takenHits='))+')');
const hitIds=rows=>Array.from(rows,h=>h.relativeMs);
assert.deepEqual(hitIds(filter(payload.damageTakenEvents,{id:'session'},[])),[1200,2200,4000,5999,6100]);
assert.deepEqual(hitIds(filter(payload.damageTakenEvents,{id:'e:boss',start:1,duration:4,boss:{entityIds:[boss]}},[])),[1200,4000,5999,6100]);
assert.deepEqual(hitIds(filter(payload.damageTakenEvents,{id:'e:window',start:1,duration:4},[])),[1200,2200,4000,5999]);
assert.deepEqual(hitIds(filter(payload.damageTakenEvents,{id:'run',start:1,duration:4,targetEntityIds:[add]},[])),[2200]);
const old=JSON.parse(buildPortableReportPayload({...summary,damageTakenEventsAvailable:undefined},'Old',receiver,{}));
assert.equal(old.damageTakenEvidence,'unavailable');assert.equal(old.damageTakenEvents.length,0);
console.log('Incoming evidence: receiver scope, exact source IDs, HP/mana, precision, encounter filters and report syntax passed.');

// The in-app display must use exact aggregate keys, even when JSON's numeric
// attackerId values collide and attacker names/skills are identical.
const {scopedDamageTaken}=load('damageTakenScope');
const bron='90071992547409932', midir='90071992547409933', vertrag='90071992547409934';
assert.equal(Number(bron),Number(midir));
const detail=(id,name,hp,mana,hits)=>({attackerId:Number(id),attackerName:name,skillId:42,totalDamage:hp+mana,totalManaDamage:mana,hitCount:hits,minDamage:10,maxDamage:100});
const bronRow=detail(bron,'Same Name',100,25,2),midirRow=detail(midir,'Same Name',500,5,9),vertragRow=detail(vertrag,'Vertrag',900,10,10);
const appSummary={...summary,damageTaken:{
  [receiver]:{playerId:receiver,playerName:'Hero',totalDamage:1540,totalManaDamage:40,breakdown:{
    [bron+'-42']:bronRow,[midir+'-42']:midirRow,[vertrag+'-42']:vertragRow
  }},
  '2':{playerId:'2',playerName:'Other',totalDamage:50,totalManaDamage:0,breakdown:{[midir+'-42']:detail(midir,'Same Name',50,0,1)}}
}};
const sourceSnapshot=JSON.stringify(appSummary);
const bronOnly=scopedDamageTaken(appSummary,bron);
assert.equal(bronOnly.length,1);
assert.equal(bronOnly[0].totalDamage,125);
assert.equal(bronOnly[0].totalManaDamage,25);
assert.equal(bronOnly[0].totalDamage-bronOnly[0].totalManaDamage,100);
assert.deepEqual(Object.keys(bronOnly[0].breakdown),[bron+'-42']);
assert.equal(bronOnly[0].breakdown[bron+'-42'].hitCount,2);
assert.equal(scopedDamageTaken(appSummary,midir).length,2);
assert.equal(scopedDamageTaken(appSummary,vertrag)[0].totalDamage,910);
assert.equal(scopedDamageTaken(appSummary,'group_unknown').length,0);
assert.equal(scopedDamageTaken(appSummary,'').find(p=>p.playerId===receiver).totalDamage,1540);
assert.equal(JSON.stringify(appSummary),sourceSnapshot,'must not mutate full-session data');
const groupSummary={...appSummary,targets:{
  [bron]:{raceId:7600,name:'Vertrag',startTime:origin+1,endTime:origin+5,hpHistory:[{time:0,maxHp:100,currentHp:100},{time:4,maxHp:100,currentHp:50}]},
  [midir]:{raceId:7601,name:'Vertrag',startTime:origin+5,endTime:origin+9,hpHistory:[{time:0,maxHp:100,currentHp:100},{time:4,maxHp:100,currentHp:0}]}
}};
const {findGate1Attempts}=load('gate1Encounter');
const attempts=findGate1Attempts(groupSummary.targets);
assert.equal(attempts[0].entityIds.length,2);
const {GATE1_ALL_PREFIX}=load('gate1Encounter');
const grouped=scopedDamageTaken(groupSummary,GATE1_ALL_PREFIX+attempts[0].firstEntityId);
assert.equal(grouped.find(p=>p.playerId===receiver).totalDamage,630);
assert.equal(grouped.find(p=>p.playerId===receiver).totalManaDamage,30);
assert.equal(grouped.length,2);
assert.deepEqual(hitIds(filter(payload.damageTakenEvents,{id:'e:boss',start:1,duration:4,boss:{entityIds:[boss,add]}},[add])),[2200]);
assert.deepEqual(hitIds(filter(payload.damageTakenEvents,{id:'e:boss',start:1,duration:4,boss:{entityIds:[boss]}},[add])),[]);
assert.deepEqual(hitIds(filter(payload.damageTakenEvents,{id:'session'},[boss])),[1200,4000,5999,6100]);
assert.deepEqual(hitIds(filter(payload.damageTakenEvents,{id:'e:boss',start:1,duration:4,boss:null},[])),[]);
const ui=fs.readFileSync(path.join(__dirname,'../src/components/DamageTakenBySource.vue'),'utf8');
assert(ui.includes('scopedDamageTaken(fightSummary, selectedTargetId.value)'));
assert(ui.includes('Object.entries(playerData.breakdown)'));
console.log('In-app and HTML incoming scoping: exact IDs, same names, group selection, totals and explicit target intersection passed.');

// Generate a target-selected export through the actual encounter builder:
const target=(name,raceId)=>({name,raceId,startTime:origin+1,endTime:origin+4,hpHistory:[{time:0,currentHp:100,maxHp:100},{time:3,currentHp:0,maxHp:100}]});
const three={...summary,targets:{[bron]:target('Bronntanas',7602),[midir]:target('Midir the Beloved',7603),[vertrag]:target('Vertrag',7600)},damageTaken:{[receiver]:{events:[event(bron,1200,100,20),event(midir,2200,900,0),event(vertrag,2400,600,0),event(bron,6100,30,0)]}}};
const bronExport=JSON.parse(buildPortableReportPayload(three,'Bron',receiver,{42:'Test Skill'},bron));
assert.deepEqual(bronExport.selectedTargetIds,[bron]);
assert.equal(bronExport.damageTakenEvents.length,4,'full raw stream remains intact for Companion');
assert.deepEqual(hitIds(filter(bronExport.damageTakenEvents,bronExport.views[0],bronExport.selectedTargetIds)),[1200,6100]);
const fullExport=JSON.parse(buildPortableReportPayload(three,'Full',receiver,{42:'Test Skill'}));
const bronView=fullExport.views.find(v=>v.id===bron+':boss');
assert(bronView);
assert.deepEqual(hitIds(filter(fullExport.damageTakenEvents,bronView,[])),[1200,6100]);
const bronWindow=fullExport.views.find(v=>v.id===bron+':window');
assert.deepEqual(hitIds(filter(fullExport.damageTakenEvents,bronWindow,[])),[1200,2200,2400]);
console.log('Three-boss actual export: selected Bron, exact boss and all-source time window passed.');
