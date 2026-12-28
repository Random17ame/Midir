const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');
const root=path.join(__dirname,'../src'),code=ts.transpileModule(fs.readFileSync(path.join(root,'utils/reportShare.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const mod={exports:{}},url='https://midir.example.workers.dev',id='a'.repeat(48);
let version=1,requests=[];
vm.runInNewContext(code,{module:mod,exports:mod.exports,require:n=>{assert.equal(n,'vue');return {shallowRef:value=>({value})}},Headers,Blob,Response,Date,fetch:async(p,init)=>{
 requests.push({p,init});const data=p.endsWith('/config')?{configured:true,canManage:true,lan:false,url}:p.endsWith('/test')?{service:'midir-report-sharing',version,maxBytes:48*1024*1024,maxBundleReports:500}:{id,url:url+'/r/'+id,title:'Batch',expires:Date.now()+10000,...(init.headers.get('Content-Type')==='application/zip'?{reportCount:2}:{})};return Response.json(data);
}});
(async()=>{
 const api=mod.exports,zip=new Blob([new Uint8Array([80,75,3,4])],{type:'application/zip'});
 api.openBatchReportLink('Batch.zip',zip,{title:'Batch',description:'Two sessions'},2);
 assert.equal(api.pendingReportLink.value.blob,zip);
 await assert.rejects(api.publishReport(api.pendingReportLink.value,7),/Update your existing/);
 assert.equal(requests.filter(r=>r.init.method==='POST').length,0);
 version=2;const result=await api.publishReport(api.pendingReportLink.value,7);assert.equal(result.reportCount,2);
 const req=requests.at(-1);assert.equal(req.init.headers.get('Content-Type'),'application/zip');assert.equal(req.init.body,zip);assert.equal(req.init.headers.get('X-Report-Filename'),'Batch.zip');
 api.pendingReportLink.value=null;version=1;api.openReportLink('Single.html','<!doctype html>',{title:'Single',description:''});
 const before=requests.length;await api.publishReport(api.pendingReportLink.value,7);
 assert.equal(requests.length-before,2,'single link works without Worker upgrade');
 assert.equal(requests.at(-1).init.headers.get('Content-Type'),'text/html; charset=utf-8');
 assert.equal(await requests.at(-1).init.body.text(),'<!doctype html>');
 const panel=fs.readFileSync(path.join(root,'components/SessionPanel.vue'),'utf8');
 assert.match(panel,/batchDialog.privacy" title="Public report links are unavailable for Private exports" @click="saveBatchExport\(false,true\)"/);
 assert.match(panel,/if\(link&&privacy\)throw/);assert.match(panel,/if\(link\)openBatchReportLink\(filename,blob,/);
 console.log('Batch share: v1 preflight guard, v2 exact ZIP upload, single HTML compatibility, Private restriction passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
