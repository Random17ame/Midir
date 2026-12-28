const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');
const cache=new Map();
function load(name){
  if(cache.has(name))return cache.get(name);
  const file=path.join(__dirname,'../src/utils',name+'.ts');
  const js=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},reportDiagnostics:true});
  assert(!js.diagnostics.some(d=>d.category===ts.DiagnosticCategory.Error));
  const mod={exports:{}};vm.runInNewContext(js.outputText,{module:mod,exports:mod.exports,require(id){assert(id.startsWith('./'));return load(id.slice(2));}},{filename:file});cache.set(name,mod.exports);return mod.exports;
}
const {selectBatchSessions,batchScheduleChoices,buildBatchSessionChoices,batchChoiceMatchesSearch,batchChoiceDateDivider}=load('batchSessionSelection');
const {normalizeSessionNamePreferences,newGroupSchedule,matchGroupSchedule}=load('sessionNameFormat');
const originalTZ=process.env.TZ;
for(const zone of ['America/New_York','Europe/Berlin','UTC']){
 process.env.TZ=zone;
 const group={...newGroupSchedule(),label:'Group A',days:[0,3],start:'19:00',end:'02:00'};
 const overlap={...newGroupSchedule(),label:'Group B',days:[1],start:'00:00',end:'04:00'};
 const prefs=normalizeSessionNamePreferences({schedules:[group,overlap,{...group,enabled:false},{...group,label:''}]});
 const row=(id,y,m,d,h=0,min=0,sec=0)=>({id:id+'.ndjson',startTime:+new Date(y,m-1,d,h,min,sec)/1000,name:'Manually renamed'});
 const rows=[row('before',2026,12,6,18,59,59),row('start',2026,12,6,19),row('night',2026,12,6,23),row('overnight',2026,12,7,1,59,59),row('end',2026,12,7,2),row('other',2026,12,7,3),row('wed',2026,12,9,19),row('thu',2026,12,10,1),row('next',2026,12,13,19)];
 rows.push({...rows[1]}, {...rows[1],id:'live-session.ndjson'}, {...rows[1],id:'live'}, {...rows[1],id:'pending'}, {id:'bad.ndjson',startTime:NaN},{id:'missing.ndjson',startTime:0});
 const filter={kind:'dates',from:'2026-12-06',through:'2026-12-06',group:'',occurrence:''};
 const result=f=>selectBatchSessions(rows,prefs,{...filter,...f});
 const ids=f=>Array.from(result(f).ids);
 assert.deepEqual(ids({}),['before.ndjson','start.ndjson','night.ndjson']);
 assert.deepEqual(ids({from:'',through:'2026-12-06'}),ids({}));
 assert.deepEqual(ids({from:'2026-12-13',through:''}),['next.ndjson']);
 assert.deepEqual(ids({kind:'scheduled'}),['start.ndjson','night.ndjson','overnight.ndjson']);
 assert.deepEqual(ids({kind:'scheduled',from:'2026-12-07',through:'2026-12-07'}),['end.ndjson','other.ndjson']);
 assert.deepEqual(ids({kind:'scheduled',from:'',through:'',group:'0'}),['start.ndjson','night.ndjson','overnight.ndjson','wed.ndjson','thu.ndjson','next.ndjson']);
 // The manual picker groups actual local days, not scheduled start days.
 const choices=Array.from(buildBatchSessionChoices([rows[1],rows[3],rows[2],rows[4],{id:'missing.ndjson',name:'Unknown',startTime:0},rows[0],{...rows[0],id:'live'}]));
 assert.deepEqual(choices.map(c=>c.value),['end.ndjson','overnight.ndjson','night.ndjson','start.ndjson','before.ndjson','missing.ndjson']);
 assert.equal(choices[0].dayKey,choices[1].dayKey);
 assert.notEqual(choices[1].dayKey,choices[2].dayKey);
 assert.equal(choices[2].dayKey,choices[4].dayKey);
 assert.equal(choices[5].dayLabel,'Unknown date');
 assert.deepEqual(choices.map((c,i)=>batchChoiceDateDivider(choices,choices,c.value,i)),[choices[0].dayLabel,'',choices[2].dayLabel,'','',choices[5].dayLabel]);
 const visible=choices.filter(c=>['overnight.ndjson','start.ndjson','before.ndjson'].includes(c.value));
 assert.deepEqual(visible.map((c,i)=>batchChoiceDateDivider(choices,visible,c.value,i)),[visible[0].dayLabel,visible[1].dayLabel,'']);
 assert.equal(batchChoiceDateDivider(choices,visible,choices[2].value,2),choices[2].dayLabel); // pristine menu
 assert.equal(batchChoiceMatchesSearch('Manually Renamed','RENAMED'),9);
 assert.equal(batchChoiceMatchesSearch('Manually Renamed','not found'),-1);
 const all=result({kind:'scheduled',from:'',through:''});
 assert.equal(all.occurrences.length,4);assert.equal(all.occurrences[0].count,1);
 const sunday=all.occurrences.find(o=>o.startMs===+new Date(2026,11,6,19));
 assert.equal(sunday.count,3);
 assert.deepEqual(ids({kind:'scheduled',from:'',through:'',occurrence:sunday.value}),['start.ndjson','night.ndjson','overnight.ndjson']);
 assert.deepEqual(ids({kind:'scheduled',from:'',through:'',group:'1',occurrence:sunday.value}),[]);
 assert.equal(batchScheduleChoices(prefs).length,3);
 assert.equal(matchGroupSchedule(prefs,new Date(2026,11,7,1)).index,0);
 assert.throws(()=>result({from:'2026-12-07',through:'2026-12-06'}),/start date/);
 assert.throws(()=>result({from:'2026-02-30'}),/valid date/);
 assert.throws(()=>result({from:'',through:''}),/at least one/);
 // Calendar boundaries must follow local DST rather than fixed 24h.
 const {resolveLocalDateRange}=load('localDateRange');
 for(const day of ['2026-03-08','2026-11-01','2026-03-29','2026-10-25']){
   const [y,m,d]=day.split('-').map(Number),r=resolveLocalDateRange(day,day);
   assert.equal(r.startMs,+new Date(y,m-1,d));assert.equal(r.endExclusiveMs,+new Date(y,m-1,d+1));
 }
 const equal=normalizeSessionNamePreferences({schedules:[{...group,days:[0],start:'19:00',end:'19:00'}]});
 assert.deepEqual(Array.from(selectBatchSessions(rows,equal,{...filter,kind:'scheduled'}).ids),['start.ndjson','night.ndjson','overnight.ndjson','end.ndjson','other.ndjson']);
}
if(originalTZ===undefined)delete process.env.TZ;else process.env.TZ=originalTZ;
console.log('Batch date/scheduler selection: inclusive/open bounds, DST, overnight, priority, occurrences, disabled/invalid schedules, missing timestamps and live exclusion passed.');
// Exercise actual dialog operations with deterministic refs and catalog replies.
// This does not mount Vue or Vuetify.
const source=fs.readFileSync(path.join(__dirname,'../src/components/SessionPanel.vue'),'utf8');
const block=source.slice(source.indexOf('    const batchInventory = ref<Session[]>'),source.indexOf("    type DialogKind = 'single' | 'batch';"));
const compiled=ts.transpileModule(block+'\nexport {batchFolderScope,batchScopedInventory,batchFilter,batchInventory,batchLoading,batchInventoryCurrent,batchMatch,refreshBatchInventory,applyBatchSelection,openBatchExport};',{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},reportDiagnostics:true});
assert(!compiled.diagnostics.some(d=>d.category===ts.DiagnosticCategory.Error));
const org=load('sessionOrganization');
const mod={exports:{}}, row=(id,day)=>({id:id+'.ndjson',name:id,startTime:+new Date(2026,11,day,20)/1000});
const rows=[row('first',6),row('second',7)],sessions={value:rows},organization={value:org.emptyOrganization()},batchDialog={ids:[],visible:false,running:false,progress:''},pending=[];
vm.runInNewContext(compiled.outputText,{module:mod,exports:mod.exports,ref:value=>({value}),reactive:value=>value,computed:fn=>({get value(){return fn()}}),watch:()=>{},sessionNamePreferences:{value:normalizeSessionNamePreferences()},batchDialog,sessions,organization,currentFolder:{value:''},allFolders:{value:false},includeSubfolders:{value:false},folderScope:org.folderScope,folderScopedSessions:org.folderScopedSessions,freshOptions:()=>({split:false,privacy:false}),getSessionCatalog:()=>new Promise(resolve=>pending.push(resolve)),...load('batchSessionSelection')},{filename:'SessionPanel.batch.js'});
(async()=>{
 const v=mod.exports;v.openBatchExport();v.batchFilter.from='2026-12-06';v.batchFilter.through='2026-12-06';v.applyBatchSelection();assert.equal(batchDialog.ids.length,0);
 pending.shift()({sessions:rows,state:'current'});await new Promise(resolve=>setImmediate(resolve));assert(v.batchInventoryCurrent.value);assert.equal(v.batchScopedInventory.value.length,2);v.applyBatchSelection();assert.deepEqual(Array.from(batchDialog.ids),['first.ndjson']);
 v.batchFilter.from=v.batchFilter.through='2026-12-07';v.applyBatchSelection();assert.deepEqual(Array.from(batchDialog.ids),['second.ndjson']);
 const refresh=v.refreshBatchInventory();pending.shift()({sessions:[],state:'stale'});await refresh;assert(!v.batchInventoryCurrent.value);v.batchFilter.from=v.batchFilter.through='2026-12-06';v.applyBatchSelection();assert.deepEqual(Array.from(batchDialog.ids),['second.ndjson']);
 const a=v.refreshBatchInventory(),b=v.refreshBatchInventory(),old=pending.shift(),newer=pending.shift();newer({sessions:[rows[0]],state:'current'});await b;old({sessions:rows,state:'current'});await a;assert.equal(v.batchInventory.value.length,1);assert.equal(batchDialog.ids.length,0);v.applyBatchSelection();assert.deepEqual(Array.from(batchDialog.ids),['first.ndjson']);
 batchDialog.running=true;v.batchFilter.from=v.batchFilter.through='2026-12-07';v.applyBatchSelection();assert.deepEqual(Array.from(batchDialog.ids),['first.ndjson']);
 batchDialog.running=false;v.batchInventory.value=rows;
 organization.value=org.moveSessions(org.createFolder(organization.value,'archive','','Archive'),[rows[1]],'archive');
 v.batchFolderScope.value=org.folderScope();v.batchFilter.from='2026-12-06';v.batchFilter.through='2026-12-07';
 assert.deepEqual(Array.from(v.batchMatch.value.ids),['first.ndjson']);v.applyBatchSelection();
 v.batchFolderScope.value=org.folderScope('archive');assert.deepEqual(Array.from(v.batchMatch.value.ids),['second.ndjson']);
 assert.deepEqual(Array.from(batchDialog.ids),['first.ndjson'],'navigation does not replace selection');v.applyBatchSelection();assert.deepEqual(Array.from(batchDialog.ids),['second.ndjson']);
 v.batchFolderScope.value=org.folderScope('',true);assert.deepEqual(Array.from(v.batchMatch.value.ids),['first.ndjson','second.ndjson']);
 console.log('Batch dialog operations: matching selection replacement, stale catalog guard, out-of-order refresh, running export and folder scope passed.');
})().catch(e=>{console.error(e);process.exitCode=1});
