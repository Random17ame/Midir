// Metadata-only folder and filter regressions. No raw player captures.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');
const cache=new Map();
function load(name){
 if(cache.has(name))return cache.get(name).exports;
 const filename=path.join(__dirname,'../src/utils',name+'.ts'),mod={exports:{}};cache.set(name,mod);
 const js=ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},reportDiagnostics:true});
 assert(!js.diagnostics.some(d=>d.category===ts.DiagnosticCategory.Error));
 vm.runInNewContext(js.outputText,{module:mod,exports:mod.exports,require(id){assert(id.startsWith('./'),id);return load(id.slice(2));}},{filename});return mod.exports;
}
const u=load('sessionOrganization'),{normalizeSessionNamePreferences,newGroupSchedule}=load('sessionNameFormat');
const array=x=>Array.from(x);
const row=(id,races,count=4,start=new Date(2026,11,24,19).getTime()/1000,identity='rec-'+id)=>({
 id:id+'.ndjson',name:'Session '+id,startTime:start,summary:{recordingId:identity,enemies:races.map(raceId=>({raceId,name:'Enemy '+raceId})),
 players:Array.from({length:count},(_,i)=>({name:'Player '+i,arcanaName:i===0?'Harmonic Saint':'Elemental Knight'}))}});
const a=row('Abyss',[193806,193816,193814,193809,193810],4),b=row('Normal',[193806,193364,193359],2),c=row('Bri',[7600,7603],1),
 d=row('G4',[7615,7617],4),g=row('Glenn',[7517,7500],3),v=row('Primeval',[7575,7585,7587,7500],4),
 p=row('Phantasm',[191681,191684],4),sh=row('Shine',[195000,195011],1),f=row('Fahmes',[124001],1),
 m=row('Mixed',[193814,193359,7602],4),h={id:'old.ndjson',name:'Legacy',startTime:0};
const rows=[a,b,c,d,g,v,p,sh,f,m,h,{id:'live',name:'Live',startTime:1}];
for(const [s,expected] of [[a,['abyss']],[b,['crom']],[c,['bri']],[d,['gate4']],[g,['glenn']],[v,['glenn-vhm']],[p,['phantasm']],[sh,['shineseeker']],[f,['fahmes']],[m,['bri','abyss','crom']],[h,['unknown']],[row('ambiguous',[191684,126001]),['other']],[row('shared-disciple',[193806]),['crom']],[row('room-only',[193814,193800]),['abyss']],[row('basic',[193358,193806]),['crom']]]){
 assert.deepEqual(array(u.sessionContent(s)),expected,s.name);
}
let o=u.emptyOrganization();
o=u.createFolder(o,'raid','','Raids');o=u.createFolder(o,'crom','raid','Crom');o=u.createFolder(o,'misc','','Misc');
assert.throws(()=>u.createFolder(o,'dupe','raid','cROM'),/already exists/);
assert.throws(()=>u.editFolder(o,'raid','Raids','crom'),/descendant/);
o=u.moveSessions(o,[a,b],'crom');o=u.moveSessions(o,[d],'raid');o=u.moveSessions(o,[h],'misc');
o=u.decodeOrganization(JSON.stringify(o));assert.equal(u.sessionFolder(o,a),'crom');
assert.equal(u.folderLabel(o,'crom'),'Sessions / Raids / Crom');assert.equal(u.sessionFolder(o,c),'');
assert.deepEqual(array(u.folderPath(o,'crom')).map(f=>f.id),['raid','crom']);
const renamed={...a,id:'renamed.ndjson',name:'Renamed'};
assert.equal(u.sessionFolder(o,renamed),'crom','stable recording ID survives rename');
const legacyRenamed={...h,id:'old-renamed.ndjson'};
o=u.renameMembership(o,h,legacyRenamed);assert.equal(u.sessionFolder(o,legacyRenamed),'misc');assert.equal(u.sessionFolder(o,h),'');
const prefs=normalizeSessionNamePreferences({schedules:[{...newGroupSchedule(),label:'Thursday Party',days:[4],start:'18:00',end:'04:00'}]});
const ids=s=>array(s).map(x=>x.id);const filters=u.emptySessionFilters();
assert.deepEqual(ids(u.browseSessions(rows,o,'raid',false,'',filters,prefs)),[d.id]);
assert.deepEqual(ids(u.browseSessions(rows,o,'raid',false,'Harmonic Saint',filters,prefs)),[d.id]);
assert.deepEqual(ids(u.browseSessions(rows,o,'raid',false,'Harmonic Saint',filters,prefs,true)),[a.id,b.id,d.id]);
assert.deepEqual(ids(u.browseSessions(rows,o,'',true,'',filters,prefs)),rows.filter(x=>x.id!=='live').map(x=>x.id));
assert.deepEqual(ids(u.browseSessions(rows,o,'',false,'',filters,prefs)),[c.id,g.id,v.id,p.id,sh.id,f.id,m.id,h.id]);
assert.deepEqual(ids(u.browseSessions(rows,o,'',false,'',{content:['abyss','crom'],party:['4'],schedule:['0']},prefs)),[m.id]);
assert.deepEqual(ids(u.browseSessions(rows,o,'',false,'',{content:['abyss','crom'],party:['4'],schedule:['0']},prefs,true)),[a.id,m.id]);
assert.deepEqual(ids(u.browseSessions(rows,o,'raid',false,'',{content:['abyss','crom'],party:['2'],schedule:[]},prefs)),[]);
assert.deepEqual(ids(u.browseSessions(rows,o,'raid',false,'',{content:['abyss','crom'],party:['2'],schedule:[]},prefs,true)),[b.id]);
assert(!u.matchesSession(a,'absent',{content:['abyss'],party:[],schedule:[]},prefs));
const overnight=row('overnight',[7602],4,new Date(2026,11,25,1).getTime()/1000);
const end=row('end',[7602],4,new Date(2026,11,25,4).getTime()/1000);
assert(u.matchesSession(overnight,'',{content:[],party:[],schedule:['0']},prefs));
assert(u.matchesSession(overnight,'',{content:[],party:[],schedule:['scheduled']},prefs));
assert(!u.matchesSession(end,'',{content:[],party:[],schedule:['0']},prefs));
assert(u.matchesSession(end,'',{content:[],party:[],schedule:['unscheduled']},prefs));
assert(u.matchesSession(h,'',{content:['unknown'],party:['unknown'],schedule:['unknown']},prefs));
o=u.editFolder(o,'crom','Crom runs','misc');assert.equal(u.folderLabel(o,'crom'),'Sessions / Misc / Crom runs');
o=u.removeFolder(o,'misc');assert.equal(u.folderLabel(o,'crom'),'Sessions / Crom runs');assert.equal(u.sessionFolder(o,a),'crom');assert.equal(u.sessionFolder(o,legacyRenamed),'');
o=u.removeFolder(o,'crom');assert.equal(u.sessionFolder(o,a),'');assert.equal(u.sessionFolder(o,b),'');
assert.throws(()=>u.decodeOrganization('{"version":2}'),/Invalid/);
assert.throws(()=>u.decodeOrganization(JSON.stringify({version:1,folders:[{id:'a',name:'A',parentId:'b'},{id:'b',name:'B',parentId:'a'}],memberships:{}})),/hierarchy/);
const conflict=u.createFolder(u.createFolder(u.createFolder(u.emptyOrganization(),'p','','Parent'),'x','p','Same'),'y','','Same');
assert.throws(()=>u.removeFolder(conflict,'p'),/already exists/);
console.log('Session organization: nested folders, move, rename identity, non-destructive removal, hierarchy guards, multi-content/party/schedule AND/OR, overnight, explicit recursive search and unknown metadata passed.');

// Execute actual drawer setup organization block with deterministic storage and
// refs, ensuring the UI persists mutations before changing visible state.
const source=fs.readFileSync(path.join(__dirname,'../src/components/SessionPanel.vue'),'utf8');
const block=source.slice(source.indexOf('    const organizationError='),source.indexOf('    const freshOptions'));
const code=ts.transpileModule(block+'\nexport {organization,organizationBlocked,organizationError,currentFolder,allFolders,filteredSessions,sessionFilters,folderDialog,openNewFolder,saveFolder,openEditFolder,openMoveSessions,moveDialog,confirmMoveSessions,openRemoveFolder,removeFolderDialog,confirmRemoveFolder,navigateFolder,showAllSessions,goParent,includeSubfolders,foldersCollapsed,toggleFolders,dragSessionId,dragHover,startSessionDrag,endSessionDrag,dragOverFolder,dropOnFolder};',{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},reportDiagnostics:true}).outputText;
function setupStorage(data=null,fail=false,collapsed=null){
 const mod={exports:{}},storage={value:data,fail,collapsed};
 vm.runInNewContext(code,{module:mod,exports:mod.exports,ref:value=>({value}),reactive:value=>value,computed:fn=>({get value(){return fn()}}),watch:()=>{},localStorage:{getItem:k=>k===u.SESSION_ORGANIZATION_KEY?storage.value:storage.collapsed,setItem:(k,value)=>{if(storage.fail)throw Error('quota');if(k===u.SESSION_ORGANIZATION_KEY)storage.value=value;else storage.collapsed=value;}},sessions:{value:rows},searchQuery:{value:''},sessionNamePreferences:{value:prefs},uuidv4:()=> 'new-id',batchScheduleChoices:()=>[],...u});
 return {v:mod.exports,storage};
}
let {v:ui,storage}=setupStorage();ui.openNewFolder();ui.folderDialog.name='Raid';ui.saveFolder();
assert.equal(ui.currentFolder.value,'new-id');assert.equal(u.decodeOrganization(storage.value).folders.length,1);
ui.openMoveSessions(a);ui.moveDialog.folderId='new-id';ui.confirmMoveSessions();assert.equal(u.sessionFolder(ui.organization.value,a),'new-id');
ui.goParent();assert.equal(ui.currentFolder.value,'');assert(!ids(ui.filteredSessions.value).includes(a.id));
ui.showAllSessions();assert(ids(ui.filteredSessions.value).includes(a.id));
const reloaded=setupStorage(storage.value);assert.equal(u.sessionFolder(reloaded.v.organization.value,a),'new-id');
storage.fail=true;ui.openMoveSessions(a);ui.moveDialog.folderId='';ui.confirmMoveSessions();assert.match(ui.moveDialog.error,/Unable to save/);assert.equal(u.sessionFolder(ui.organization.value,a),'new-id');
assert.equal(setupStorage('corrupt').v.organizationBlocked.value,true);
assert(source.includes('aria-label="Filter sessions"')&&source.includes('title="Move to folder"')&&source.includes('aria-label="Parent folder"'));
console.log('Session drawer persistence, navigation, filter controls, reload, quota failure and corrupt-data protection passed.');

// Collapse is persisted separately, so it cannot change folder memberships.
storage.fail=false;const beforeCollapse=storage.value;ui.toggleFolders();assert(ui.foldersCollapsed.value);assert.equal(storage.value,beforeCollapse);assert.equal(setupStorage(storage.value,false,storage.collapsed).v.foldersCollapsed.value,true);
// Real drawer handlers accept only the active internal saved session, and
// commit the same stable identity membership as the explicit Move dialog.
const dragEvent=()=>({preventDefault(){this.prevented=true},stopPropagation(){},dataTransfer:{setData(k,v){this.type=k;this.data=v}}});
ui.navigateFolder('');const drag=dragEvent();ui.startSessionDrag(drag,c);assert.equal(ui.dragSessionId.value,c.id);assert.equal(drag.dataTransfer.data,'move');
ui.dragOverFolder(drag,'new-id');assert.equal(ui.dragHover.value,'new-id');
ui.dropOnFolder(drag,'new-id');assert.equal(u.sessionFolder(ui.organization.value,c),'new-id');assert(!ui.dragSessionId.value);assert(!ids(ui.filteredSessions.value).includes(c.id));
ui.navigateFolder('new-id');assert(ids(ui.filteredSessions.value).includes(c.id));ui.startSessionDrag(dragEvent(),c);ui.dropOnFolder(dragEvent(),'');assert.equal(u.sessionFolder(ui.organization.value,c),'');
ui.startSessionDrag(dragEvent(),c);storage.fail=true;ui.dropOnFolder(dragEvent(),'new-id');assert.match(ui.organizationError.value,/Unable to save/);assert.equal(u.sessionFolder(ui.organization.value,c),'');storage.fail=false;
ui.startSessionDrag(dragEvent(),{id:'live',name:'Live',startTime:1});assert(!ui.dragSessionId.value);
assert.throws(()=>u.moveDraggedSession(ui.organization.value,rows,'absent',''),/no longer available/);assert.throws(()=>u.moveDraggedSession(ui.organization.value,rows,c.id,'absent'),/no longer exists/);
const scoped=u.folderScopedSessions(rows,ui.organization.value,u.folderScope('new-id'));assert.deepEqual(ids(scoped),[a.id]);
assert(!ids(u.folderScopedSessions(rows,ui.organization.value,u.folderScope())).includes(a.id));
let picked=u.updateSessionSelection([], [c.id],true);picked=u.updateSessionSelection(picked,[a.id],true);
assert.deepEqual(array(picked),[c.id,a.id]);picked=u.updateSessionSelection(picked,[c.id],false);assert.deepEqual(array(picked),[a.id]);
const picker=fs.readFileSync(path.join(__dirname,'../src/components/SessionSelectionBrowser.vue'),'utf8');
assert(source.includes('v-model="batchDialog.ids" v-model:scope="batchFolderScope"')&&source.includes('v-model="batchDelete.ids" v-model:scope="deleteFolderScope"'));
assert(picker.includes('Review selected')&&picker.includes('folderScopedSessions(props.sessions,props.organization,props.scope)')&&picker.includes('updateSessionSelection'));
console.log('Folder collapse persistence, exact drag/drop, failed move safety, scope and cross-folder selection passed.');
