// Execute the actual catalog refresh block with deterministic refs and timers.
// This checks response ordering, not a mounted Vue/Vuetify browser.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');
const src=fs.readFileSync(path.join(__dirname,'../src/components/SessionPanel.vue'),'utf8');
const block=src.slice(src.indexOf('    const catalogLoading = ref(false);'),src.indexOf('    const selectSession ='));
const js=ts.transpileModule(block+'\nexport {fetchSessions,catalogMessage,catalogLoading}; export function dispose(){catalogDisposed=true;++catalogRequest;clearTimeout(catalogRetry)}',{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},reportDiagnostics:true});
assert(!js.diagnostics.some(d=>d.category===ts.DiagnosticCategory.Error));
const moduleObj={exports:{}},sessions={value:[]},pending=[],timers=new Map();let tick=0;
vm.runInNewContext(js.outputText,{module:moduleObj,exports:moduleObj.exports,ref:value=>({value}),sessions,getSessionCatalog:()=>new Promise((resolve,reject)=>pending.push({resolve,reject})),setTimeout:fn=>{const id=++tick;timers.set(id,fn);return id},clearTimeout:id=>timers.delete(id),console:{error(){}}});
const view=moduleObj.exports, row=id=>({id,name:id,startTime:1});
(async()=>{
 let p=view.fetchSessions();pending.shift().resolve({sessions:[row('old')],state:'stale',message:'paused'});await p;assert.equal(sessions.value[0].id,'old');assert.equal(timers.size,1);assert.equal(view.catalogMessage.value,'paused');
 p=view.fetchSessions();sessions.value=[row('new'),...sessions.value];pending.shift().resolve({sessions:[row('old')],state:'current'});await p;assert.equal(sessions.value[0].id,'new');
 const a=view.fetchSessions(),b=view.fetchSessions();const first=pending.shift(),second=pending.shift();second.resolve({sessions:[row('fresh')],state:'current'});await b;first.resolve({sessions:[row('old')],state:'stale'});await a;assert.equal(sessions.value[0].id,'fresh');assert.equal(timers.size,0);
 p=view.fetchSessions();pending.shift().resolve({sessions:[row('old')],state:'stale'});await p;assert.equal(sessions.value[0].id,'fresh');assert.equal(timers.size,1);
 p=view.fetchSessions();pending.shift().reject(new Error('unavailable'));await p;assert.match(view.catalogMessage.value,/retry/);assert.equal(sessions.value[0].id,'fresh');
 p=view.fetchSessions();view.dispose();pending.shift().resolve({sessions:[],state:'current'});await p;assert.equal(sessions.value[0].id,'fresh');assert.equal(timers.size,0);
 console.log('Session catalog drawer: stale snapshot, newer save, out-of-order responses, retry and unmount passed.');
})().catch(e=>{console.error(e);process.exitCode=1});
