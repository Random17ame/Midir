// Exercise the existing encounter classifiers, not mocked display labels.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const cache = new Map();
function load(name) {
  if (cache.has(name)) return cache.get(name);
  const filename = path.join(__dirname, '../src/utils', name + '.ts');
  const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},reportDiagnostics:true});
  assert(!compiled.diagnostics?.some(d=>d.category===ts.DiagnosticCategory.Error));
  const mod={exports:{}};
  vm.runInNewContext(compiled.outputText,{module:mod,exports:mod.exports,require(id){
    assert(id.startsWith('./'), 'Unexpected dependency: '+id); return load(id.slice(2));
  }},{filename});
  cache.set(name,mod.exports); return mod.exports;
}
const {getReportNaming,reportDownloadName,batchReportDownloadName}=load('reportExportNaming');
const nov23=new Date(2026,10,23,12).getTime()/1000;
const nov24=new Date(2026,10,24,12).getTime()/1000;
function recording(startTime,races) {
  return {startTime,encounterDuration:600,totalDamage:0,players:{},damageTaken:{},targets:Object.fromEntries(races.map((raceId,i)=>['t'+i,{
    raceId,name:'Target',startTime:startTime+i*30,endTime:startTime+i*30+20,hpHistory:[{time:0,currentHp:100,maxHp:100}]
  }]))};
}
const a=getReportNaming(recording(nov23,[7600,7601,7602,7603]));
const b=getReportNaming(recording(nov24,[7602]));
const c=getReportNaming(recording(nov24,[7603]));
const d=getReportNaming(recording(nov23+100,[7600]));
assert.deepEqual(Array.from(a.encounters),['Bri Leith']);
assert.equal(reportDownloadName([b,c,d,a],'zip'),'11 23 26 Bri Leith.zip');
assert.equal(reportDownloadName([a],'html'),'11 23 26 Bri Leith.html');
assert.equal(reportDownloadName([c,b],'zip'),'11 24 26 Bri Leith.zip');
const mixed=recording(nov23,[7602,193810]);
assert.equal(reportDownloadName([getReportNaming(mixed)],'html'),'11 23 26 Mixed Encounters.html');
assert.equal(reportDownloadName([getReportNaming(mixed,'t1')],'html'),'11 23 26 Crom Bas Abyss.html');
assert.equal(reportDownloadName([getReportNaming(mixed,'t0')],'html'),'11 23 26 Bri Leith.html');
assert.equal(reportDownloadName([getReportNaming(recording(nov23,[121001]))],'html'),'11 23 26 Fahmes Ruin.html');
assert.equal(reportDownloadName([getReportNaming(recording(nov23,[195000,195001]))],'html'),'11 23 26 Alby Shineseeker.html');
const unknown=getReportNaming(recording(nov23,[999999]));
assert.equal(reportDownloadName([unknown],'html'),'11 23 26 Combat Report.html');
assert.equal(reportDownloadName([unknown,b],'zip'),'11 23 26 Mixed Encounters.zip');
assert.equal(reportDownloadName([getReportNaming({targets:{}},'',nov24)],'zip'),'11 24 26 Combat Reports.zip');
assert.equal(reportDownloadName([getReportNaming({targets:{}})],'zip'),'Combat Reports.zip');
assert.equal(reportDownloadName([getReportNaming(recording(nov23,[7602,999999]),'t1')],'html'),'11 23 26 Combat Report.html');
const panel=fs.readFileSync(path.join(__dirname,'../src/components/SessionPanel.vue'),'utf8');
assert(panel.includes("batchReportDownloadName(reports.map(r=>({id:r.sourceId,naming:r.naming})),scheduledNaming)"),'ZIP name uses successful report metadata only');
assert(panel.includes("getReportNaming(summary,'',session.startTime)"),'use the loaded recording and fallback date');
const portable=fs.readFileSync(path.join(__dirname,'../src/utils/portableReport.ts'),'utf8');
assert(portable.includes("reportDownloadName([getReportNaming(summary,targetId,fallbackStart)],'html')"));
console.log('Report filename dates, recognized families, selected targets, mixed and missing evidence passed');

// Use actual scheduler matching, not labels in session filenames.
const {normalizeSessionNamePreferences,newGroupSchedule}=load('sessionNameFormat');
const {captureBatchNaming}=load('batchSessionSelection');
const group={...newGroupSchedule(),label:'Sunday Group',days:[0,3],start:'19:00',end:'02:00'};
const prefs=normalizeSessionNamePreferences({schedules:[group,{...group,label:'Monday Group',days:[1],start:'02:00',end:'04:00'}]});
const filter={kind:'scheduled',from:'2026-12-02',through:'2026-12-07',group:'',occurrence:''};
const r=(id,day,hour,family='Bri Leith')=>({id:id+'.ndjson',naming:{startTime:+new Date(2026,11,day,hour)/1000,encounters:[family]}});
const wed=r('wed',2,20),sun=r('sun',6,20),overnight=r('overnight',7,1),mon=r('mon',7,3),outside=r('outside',8,10);
const context=captureBatchNaming(prefs,filter);
assert.equal(batchReportDownloadName([overnight],context),'12 06 26 Bri Leith Sunday Group.zip');
assert.equal(batchReportDownloadName([sun,overnight],context),'12 06 26 Bri Leith Sunday Group.zip');
assert.equal(batchReportDownloadName([overnight,wed],context),'12 02 26 - 12 06 26 Bri Leith Sunday Group.zip');
assert.equal(batchReportDownloadName([mon,sun],context),'12 06 26 - 12 07 26 Bri Leith Sunday Group + Monday Group.zip');
assert.equal(batchReportDownloadName([sun,outside],context),'12 06 26 Bri Leith.zip');
assert.equal(batchReportDownloadName([mon],captureBatchNaming(prefs,{...filter,group:'0'})),'12 07 26 Bri Leith.zip');
assert.equal(batchReportDownloadName([wed],captureBatchNaming(prefs,{...filter,occurrence:`0:${+new Date(2026,11,6,19)}`})),'12 02 26 Bri Leith.zip');
assert.equal(batchReportDownloadName([overnight],captureBatchNaming(prefs,{...filter,kind:'dates'})),'12 07 26 Bri Leith.zip');
assert.equal(batchReportDownloadName([sun,r('mixed',7,1,'Crom Bas')],context),'12 06 26 Mixed Encounters Sunday Group.zip');
assert.equal(batchReportDownloadName([sun],captureBatchNaming(normalizeSessionNamePreferences({schedules:[{...group,label:'Group / A: *?'}]}),filter)),'12 06 26 Bri Leith Group A.zip');
assert.equal(batchReportDownloadName([sun],captureBatchNaming(normalizeSessionNamePreferences({schedules:[{...group,label:'x'.repeat(100)}]}),filter)),'12 06 26 Bri Leith Scheduled Runs.zip');
// The applied context stays independent of subsequent filter and scheduler edits.
filter.from='2026-12-07';prefs.schedules[0].label='Changed';prefs.schedules[0].days.length=0;
assert.equal(batchReportDownloadName([overnight],context),'12 06 26 Bri Leith Sunday Group.zip');
console.log('Scheduled ZIP naming: actual successful recordings, overnight anchors, date spans, multiple groups, safe labels, out-of-scope fallback and snapshot passed');
