// Test the actual PersonalBestsView script setup against a deterministic API
// fixture. This is not a mounted Vue/Vuetify/browser test or actual Go server.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const ts=require('typescript');
const source=fs.readFileSync(path.join(__dirname,'../src/components/PersonalBestsView.vue'),'utf8');
const code=source.split('<script setup lang="ts">')[1].split('</script>')[0];
const apiNames='scanNewSessions,rebuildIndex,searchDateRange,returnToAllTime,refreshStatus,refreshRankings,cancelOperation,recoverDatabase,updateReason,primaryUpdateReason,recoveryReason,recordsByDuration,ranked,sortDuration,changeSortDuration,selectedIndex,timeShiftCategory,activeRange,rangeToken,rangeFailures,fromDate,throughDate,snapshot,errorMessage,statusMessage,databaseStatus,scanning,exportComparison,toggleCompared,exporting,formatNumber';
const compiled=ts.transpileModule(code+'\nexport {'+apiNames+'};',{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},reportDiagnostics:true});
assert(!compiled.diagnostics.some(d=>d.category===ts.DiagnosticCategory.Error));
const paletteModule={exports:{}};
vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname,'../src/utils/leaderboardTextColor.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{module:paletteModule,exports:paletteModule.exports});
const {leaderboardTextColor}=paletteModule.exports;
const registry=require('../../cmd/dilmeterapi/static_data/talents.json');
// Independent WCAG relative luminance check against normal and conservative hover backgrounds.
const luminance=hex=>[.2126,.7152,.0722].reduce((sum,w,i)=>{const v=parseInt(hex.slice(1+2*i,3+2*i),16)/255;return sum+w*(v<=.04045?v/12.92:((v+.055)/1.055)**2.4)},0);
const contrast=(fg,bg)=>(luminance(fg)+.05)/(luminance(bg)+.05);
for(const a of Object.values(registry.arcanas)){
 const result=leaderboardTextColor(a.color);
 assert.match(result,/^#[0-9a-f]{6}$/);
 for(const bg of ['#181f2a','#303a48'])assert(contrast(result,bg)>=4.5,a.arcana_name);
 if(contrast(a.color,'#303a48')>=4.5)assert.equal(result,a.color.toLowerCase());
}
for(const custom of ['#000','#1234','#00000000','#ffffff','#ff0000','#0000ff','#808080','invalid'])assert(contrast(leaderboardTextColor(custom),'#303a48')>=4.5,custom);
assert.equal(leaderboardTextColor('#fff'),'#ffffff');
assert.equal(leaderboardTextColor('#e5d036'),'#e5d036');
assert.match(source,/color: scoreColors.get\(recordFor\(record.playerKey, duration\)\?\.arcanaName/);
assert.match(source,/'--arcana-accent': arcana.color/);
const arcana=['Alchemic Sharpshooter','Dark Diviner'];
const turn=()=>new Promise(resolve=>setImmediate(resolve));
function setup({legacy='legacy-v7',blocked='',revision=0,broken=false,exportFixture=false}={}){
 let mounted,unmounted;const watchers=[];const calls=[];let raw=legacy,removed=0;let failure='',pending=null,rangeRevision=4;let gates=blocked;let rev=revision;let unavailable=broken;let updateImpl;let delayedRank;let downloaded=null;
 const state={calls,get downloaded(){return downloaded},get raw(){return raw},get removed(){return removed},block:v=>gates=v,setFailure:v=>failure=v,setUpdate:v=>updateImpl=v,setDelayedRank:v=>delayedRank=v,setUnavailable:v=>unavailable=v,setRaw:v=>raw=v};
 const status=()=>({storageAvailable:!unavailable,recoveryAvailable:unavailable,schemaVersion:1,scoringVersion:7,revision:rev,indexedRecordings:rev?1:0,updateAllowed:!unavailable&&!gates,reason:gates||(unavailable?'Recover storage.':''),liveSessionReason:gates});
 const snapshot=scope=>({scope:scope.range?'historical-workspace':'persisted-index',revision:scope.range?rangeRevision:rev,windows:{10:[],30:rev?[{playerKey:'player a',playerName:'Player A',sessionId:'session-a.ndjson',sessionName:'Example',startMs:100000,endMs:130000,damage:100,hits:1,arcanaName:scope.arcana,timeShiftCategory:scope.category,recordingStartMs:100000,signature:'fixture'}]:[],60:[]}});
 class Client{async status(){calls.push(['status']);return status()}async rankings(scope){calls.push(['rankings',scope]);if(delayedRank)return delayedRank(scope);if(failure==='rankings')throw Error('Ranking failure');return snapshot(scope)}async catalog(r,token){calls.push(['catalog',r,token]);return{revision:r,entries:[]}}async closeRange(token){calls.push(['closeRange',token]);}async recover(){calls.push(['recover']);unavailable=false;rev=0;return{storageAvailable:true,reindexRequired:true}}}
 const ref=v=>({value:v});
 const module={exports:{}};
 const deps={
 vue:{ref,shallowRef:ref,computed:f=>({get value(){return f()}}),watch:(source,cb)=>watchers.push({source,cb}),onMounted:cb=>mounted=cb,onUnmounted:cb=>unmounted=cb},
 '@/utils/leaderboardTextColor':{leaderboardTextColor},
 '@/utils/arcanaEncounter':{listArcanaIdentities:()=>arcana.map(name=>({name,icon:'',color:'#fff'}))},
 '@/apicall':{getSessions:async()=>{calls.push(['sessions']);return[]},getSessionSummary:async id=>{calls.push(['summary',id]);return{recordingId:'legacy-'+id}}},
 '@/store':{skillNameMap:ref({}),condNameMap:ref({})},
 '@/utils/reportShare':{openReportLink:()=>{}},'@/utils/discordShare':{shareReportFile:async()=>{}},
 '@/utils/discordSummary':{boardShareSummary:()=>({title:'Board',description:'Player A'})},
 '@/utils/burstComparisonExport':{prepareBurstComparison:(r,summary,names,rank)=>({name:r.playerName,rank,windowSeconds:(r.endMs-r.startMs)/1000,sessionId:r.sessionId,songOfTuan:{recordingId:summary.recordingId}}),loadBurstSkillIcons:async()=>({}),downloadBurstComparisonHTML:(...args)=>{downloaded=args;calls.push(['download']);}},
 '@/utils/burstLeaderboard':{BURST_INDEX_KEY:'index',BURST_INDEX_VERSION:7,BURST_DURATIONS:[10000,30000,60000],MIXED_BURST_BOARD:'Mixed',burstDuration:r=>r.endMs-r.startMs},
 '@/utils/burstDateRange':{resolveBurstDateRange:(from,through)=>({from,through,startMs:1,endExclusiveMs:Infinity,timeZone:'UTC'})},
 '@/utils/burstDatabaseClient':{BurstDatabaseClient:Client,databaseUpdateReason:s=>s?.updateAllowed?'':s?.reason||'Not ready',runDatabaseUpdate:async(c,o)=>{calls.push(['operation',o.mode,o.rescanRange,o.rawBrowserIndex]);if(updateImpl)return updateImpl(c,o);if(failure==='operation')throw Error('Operation failed');if(o.cancelled())throw Error('Cancelled');o.progress(1,1,'Example');if(o.mode==='range')return{revision:rangeRevision,complete:true,range:'range-token'};rev++;if(o.mode==='import')o.migrationVerified(o.rawBrowserIndex);return{revision:rev,complete:true}},verifyDatabaseExportSources:async(c,s,records,list,historical)=>{calls.push(['verify',s.revision,records.length,historical?.token]);if(failure==='verify')throw Error('Saved recordings changed.');},personalComparisonHistory:async(c,scope,s,key,resolve)=>{calls.push(['personalHistory',scope,key,s.revision]);if(failure==='history')throw Error('Revision changed.');const first=s.windows[30][0];const second={...first,sessionId:'session-b.ndjson',damage:80};await resolve(first);await resolve(second);return{...s,windows:{10:[],30:[first,second],60:[]}}}}
 };
 vm.runInNewContext(compiled.outputText,{module,exports:module.exports,require:id=>{if(!deps[id])throw Error(id);return deps[id]},localStorage:{getItem:()=>raw,removeItem:()=>{removed++;raw=null},setItem:()=>{throw Error('No browser persistence writes')}},window:{confirm:()=>true},setTimeout:(cb,delay)=>{if(exportFixture&&delay===0)setImmediate(cb);return 0},clearTimeout:()=>{},console,Error},{filename:'PersonalBestsView.script.js'});
 return Object.assign(state,{view:module.exports,mount:()=>mounted(),unmount:()=>unmounted(),notify:()=>watchers.forEach(w=>w.cb()),status,snapshot});
}
(async()=>{
 const f=setup({blocked:'Save or clear the current live session.'}); const v=f.view;
 assert.equal(v.formatNumber(12345678.49),(12345678).toLocaleString());assert.equal(v.formatNumber(12345678.5),(12345679).toLocaleString());
 f.mount();await turn();assert.deepEqual(f.calls.map(c=>c[0]),['status','rankings']);assert.match(v.primaryUpdateReason.value,/Save or clear/);
 await v.scanNewSessions();await v.rebuildIndex();assert(!f.calls.some(c=>c[0]==='operation'));
 f.block('');await v.refreshStatus();await v.scanNewSessions();assert.equal(f.removed,1);assert.equal(f.raw,null);assert.equal(v.ranked.value.length,1);assert(f.calls.some(c=>c[0]==='operation'&&c[1]==='import'));
 v.changeSortDuration(60000);assert.equal(v.sortDuration.value,60000);assert.equal(v.ranked.value.length,1);
 v.fromDate.value='2026-10-01';await v.searchDateRange();assert.equal(v.rangeToken.value,'range-token');assert.equal(v.snapshot.value.scope,'historical-workspace');assert.match(v.primaryUpdateReason.value,/Return to All-time/);
 v.returnToAllTime();await turn();assert.equal(v.snapshot.value.scope,'persisted-index');assert(f.calls.some(c=>c[0]==='closeRange'&&c[1]==='range-token'));
 f.setFailure('operation');await v.searchDateRange();assert.equal(v.activeRange.value,null);assert.equal(v.rangeFailures.value,0);assert.equal(v.snapshot.value.scope,'persisted-index');
 f.setFailure('');f.setUpdate(async(c,o)=>{await turn();assert(o.cancelled());throw Error('Cancelled')});const running=v.scanNewSessions();v.cancelOperation();await running;assert.match(v.errorMessage.value,/Cancelled/);assert.equal(v.scanning.value,false);
 f.unmount();
 const m=setup();await m.view.refreshStatus();m.setUpdate(async(c,o)=>{m.setRaw('changed by another tab');o.migrationVerified(o.rawBrowserIndex);return{complete:true,revision:1}});await m.view.scanNewSessions();assert.equal(m.removed,0);assert.equal(m.raw,'changed by another tab');m.unmount();
 const r=setup({legacy:null,broken:true,blocked:'Combat active'});await r.view.refreshStatus();assert.match(r.view.recoveryReason.value,/Combat active/);await r.view.recoverDatabase();assert(!r.calls.some(c=>c[0]==='recover'));r.block('');await r.view.refreshStatus();await r.view.recoverDatabase();assert(r.calls.some(c=>c[0]==='recover'));assert.equal(r.view.databaseStatus.value.storageAvailable,true);r.unmount();
 const race=setup({revision:1});const pending=[];race.setDelayedRank(scope=>new Promise(resolve=>pending.push(()=>resolve(race.snapshot(scope)))));const first=race.view.refreshRankings();race.view.selectedIndex.value=1;const second=race.view.refreshRankings();pending[1]();await second;pending[0]();await first;assert.equal(race.view.ranked.value[0].arcanaName,'Dark Diviner');race.unmount();
 const personal=setup({revision:1,exportFixture:true,blocked:'Combat active'});await personal.view.refreshStatus();
 await personal.view.exportComparison();assert.equal(personal.downloaded[5].playerName,'Player A');assert.equal(personal.downloaded[6],1,'export counts selected characters, not personal history rows');assert.equal(personal.downloaded[4][30].length,2);assert.equal(personal.downloaded[4][30][1].rank,2);assert.equal(personal.downloaded[4][30][1].name,'Player A');assert.equal(personal.downloaded[4][30][1].recordingId,'legacy-session-b.ndjson');assert.equal(personal.calls.filter(c=>c[0]==='personalHistory').length,1);assert(!personal.calls.some(c=>c[0]==='operation'));
 personal.setFailure('verify');const downloaded=personal.downloaded;await personal.view.exportComparison();assert.equal(personal.downloaded,downloaded);assert.match(personal.view.errorMessage.value,/Saved recordings changed/);
 personal.setFailure('history');await personal.view.exportComparison();assert.equal(personal.downloaded,downloaded);assert.match(personal.view.errorMessage.value,/Revision changed/);assert.equal(personal.view.exporting.value,false);personal.unmount();
 console.log('SQLite Vue export script: single-character history routing, rank labels, read-only combat export, original name/recording IDs, stale revision and signature refusal passed.');
 console.log('SQLite Vue script contract: read-only opening, combat restrictions, verified migration cleanup, sort, isolated range, cancellation, recovery, stale scope and unmount passed.');
})().catch(error=>{console.error(error);process.exitCode=1});
