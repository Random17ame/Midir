import type { Session } from '@/types';
import { matchGroupSchedule, type SessionNamePreferences } from './sessionNameFormat';
import { ABYSS_BARRIER, ABYSS_BOSS, ABYSS_GLAS, ABYSS_CANDIDATE_RACES } from './abyssEncounter';
import { CROM_IRUSAN, CROM_GLAS_VARIANTS, CROM_MERCH, CROM_MINOR_RACES, CROM_DISCIPLE_RACES } from './cromRaceIds';
import { ALBY_RACES } from './albyShineseeker';
import { PHANTASM_CONFIRMED_QUEENS, PHANTASM_MINOR_RACES, PHANTASM_BOSS_ADDS } from './phantasmEncounter';
import { GLENN_MINOR_RACE_IDS } from './glennMinorEnemies';
import { fahmesStageOf } from './fahmesRuin';

export const SESSION_ORGANIZATION_KEY = 'midir-session-organization-v1';
export const ROOT_FOLDER = '';
export const SESSION_FOLDER_COLLAPSED_KEY = 'midir-session-folders-collapsed-v1';
export interface FolderScope { folderId:string; all:boolean; recursive:boolean }
export const folderScope = (folderId='',all=false,recursive=false):FolderScope => ({folderId,all,recursive});
export interface SessionFolder { id:string; name:string; parentId:string }
export interface SessionOrganization { version:1; folders:SessionFolder[]; memberships:Record<string,string> }
export const emptyOrganization = ():SessionOrganization => ({version:1,folders:[],memberships:{}});
export const isPastSession = (s:Session) => !!s.id && s.id !== 'live' && s.id !== 'live-session.ndjson';
const fileKey = (s:Session) => 'file:'+s.id;
// Prefer recording identity, which survives the app's physical rename.
const sessionKey = (s:Session) => s.summary?.recordingId ? 'recording:'+s.summary.recordingId : fileKey(s);
const exists = (o:SessionOrganization,id:string) => id === ROOT_FOLDER || o.folders.some(f=>f.id===id);
export function folderPath(o:SessionOrganization,id:string):SessionFolder[] {
  const path:SessionFolder[] = [], seen = new Set<string>();
  while(id && !seen.has(id)){
    const f=o.folders.find(f=>f.id===id);
    if(!f)break;
    seen.add(id);path.unshift(f);id=f.parentId;
  }
  return path;
}
export const folderLabel = (o:SessionOrganization,id:string) => ['Sessions',...folderPath(o,id).map(f=>f.name)].join(' / ');
export const childFolders = (o:SessionOrganization,id:string) => o.folders.filter(f=>f.parentId===id).sort((a,b)=>a.name.localeCompare(b.name));
export function withinFolder(o:SessionOrganization,id:string,ancestor:string):boolean {
  return ancestor===ROOT_FOLDER || id===ancestor || folderPath(o,id).some(f=>f.id===ancestor);
}
export function sessionFolder(o:SessionOrganization,s:Session):string {
  const id=o.memberships[sessionKey(s)] ?? o.memberships[fileKey(s)] ?? ROOT_FOLDER;
  return exists(o,id)?id:ROOT_FOLDER;
}
export function decodeOrganization(raw:string|null):SessionOrganization {
  if(!raw)return emptyOrganization();
  const parsed=JSON.parse(raw);
  if(parsed?.version!==1||!Array.isArray(parsed.folders)||!parsed.memberships||typeof parsed.memberships!=='object'||Array.isArray(parsed.memberships))throw new Error('Invalid saved folder data.');
  const o:SessionOrganization=emptyOrganization();
  for(const f of parsed.folders){
    if(typeof f?.id!=='string'||!f.id||typeof f.name!=='string'||!f.name.trim()||typeof f.parentId!=='string'||o.folders.some(x=>x.id===f.id))throw new Error('Invalid saved folder.');
    o.folders.push({id:f.id,name:f.name,parentId:f.parentId});
  }
  for(const f of o.folders)if(!exists(o,f.parentId)||folderPath(o,f.parentId).some(p=>p.id===f.id))throw new Error('Invalid folder hierarchy.');
  for(const [key,value] of Object.entries(parsed.memberships)){
    if(!/^(file:|recording:).+/.test(key)||typeof value!=='string'||!exists(o,value))throw new Error('Invalid folder membership.');
    if(value)o.memberships[key]=value;
  }
  return o;
}
const copy = (o:SessionOrganization):SessionOrganization => ({version:1,folders:o.folders.map(f=>({...f})),memberships:{...o.memberships}});
function validName(o:SessionOrganization,parentId:string,name:string,except=''){
  const trimmed=name.trim();
  if(!trimmed||trimmed.length>80)throw new Error('Enter a folder name (1–80 characters).');
  if(!exists(o,parentId))throw new Error('Destination folder no longer exists.');
  if(childFolders(o,parentId).some(f=>f.id!==except&&f.name.toLocaleLowerCase()===trimmed.toLocaleLowerCase()))throw new Error('A folder with that name already exists here.');
  return trimmed;
}
export function createFolder(o:SessionOrganization,id:string,parentId:string,name:string){
  if(!id||exists(o,id))throw new Error('Duplicate folder identifier.');
  const next=copy(o);next.folders.push({id,parentId,name:validName(o,parentId,name)});return next;
}
export function editFolder(o:SessionOrganization,id:string,name:string,parentId:string){
  const f=o.folders.find(f=>f.id===id);
  if(!f)throw new Error('Folder no longer exists.');
  if(withinFolder(o,parentId,id))throw new Error('A folder cannot be moved into itself or a descendant.');
  const next=copy(o),n=next.folders.find(f=>f.id===id)!;
  n.name=validName(o,parentId,name,id);n.parentId=parentId;return next;
}
// Removing an organizing folder never deletes recordings or subfolders.
// Promote direct children/members to its parent; refuse conflicting names.
export function removeFolder(o:SessionOrganization,id:string){
  const f=o.folders.find(f=>f.id===id);
  if(!f)throw new Error('Folder no longer exists.');
  for(const child of childFolders(o,id))validName(o,f.parentId,child.name,id);
  const next=copy(o);next.folders=next.folders.filter(x=>x.id!==id);
  for(const child of next.folders)if(child.parentId===id)child.parentId=f.parentId;
  for(const [key,folder] of Object.entries(next.memberships))if(folder===id){
    if(f.parentId)next.memberships[key]=f.parentId;else delete next.memberships[key];
  }
  return next;
}
export function moveSessions(o:SessionOrganization,sessions:readonly Session[],folderId:string){
  if(!exists(o,folderId))throw new Error('Destination folder no longer exists.');
  const next=copy(o);
  for(const s of sessions.filter(isPastSession)){
    delete next.memberships[fileKey(s)];delete next.memberships[sessionKey(s)];
    if(folderId)next.memberships[sessionKey(s)]=folderId;
  }
  return next;
}
export function renameMembership(o:SessionOrganization,before:Session,after:Session){
  const folder=sessionFolder(o,before);
  if(!folder)return o;
  return moveSessions(moveSessions(o,[before],ROOT_FOLDER),[after],folder);
}

export const CONTENT_CHOICES=[
  {value:'bri',title:'Bri Leith (Gates 1–3)'},{value:'gate4',title:'Bri Leith — Gate 4'},
  {value:'crom',title:'Crom Bas (Normal / Basic)'},{value:'abyss',title:'Crom Bas Abyss'},
  {value:'glenn',title:'Glenn Bearna (other / unverified)'},{value:'glenn-vhm',title:'Glenn VHM — Primeval Winter'},
  {value:'phantasm',title:'Rabbie Phantasm'},{value:'shineseeker',title:'Alby Shineseeker'},
  {value:'fahmes',title:'Fahmes Ruin'},{value:'other',title:'Other / unrecognized'},{value:'unknown',title:'No summary'}
] as const;
export type SessionContent=typeof CONTENT_CHOICES[number]['value'];
/** Catalog summaries have race IDs but no engagement clocks. Only classify
 * definite families, not clears, room/attempt boundaries or guessed difficulty.
 * Shared Crom Disciples use the existing normal/basic fallback when no Abyss anchor is present; other ambiguous races do not identify a family. */
export function sessionContent(s:Session):SessionContent[]{
  if(!s.summary||!Array.isArray(s.summary.enemies))return ['unknown'];
  const races=new Set(s.summary.enemies.map(e=>Number(e.raceId)));
  const any=(predicate:(r:number)=>boolean)=>[...races].some(predicate);
  const result:SessionContent[]=[];
  if(any(r=>r>=7600&&r<=7614))result.push('bri');
  if(any(r=>[7615,7616,7617,7618,7619,7620,7622].includes(r)))result.push('gate4');
  const abyss=any(r=>[ABYSS_BARRIER,ABYSS_BOSS,ABYSS_GLAS].includes(r));
  if(abyss)result.push('abyss');
  if(any(r=>r===CROM_IRUSAN||CROM_GLAS_VARIANTS.has(r)||r===CROM_MERCH||
     (CROM_MINOR_RACES.has(r)&&r!==191684)||(CROM_DISCIPLE_RACES.has(r)&&(!ABYSS_CANDIDATE_RACES.has(r)||!abyss))))result.push('crom');
  const primeval=any(r=>[7585,7586,7587].includes(r));
  if(primeval)result.push('glenn-vhm');
  if(any(r=>[7517,7518,7519,7554,7560,7561].includes(r))||
     (!primeval&&any(r=>(GLENN_MINOR_RACE_IDS.has(r)&&r<126000)||[7575,7576,7577,7546,7547,7548,7549].includes(r))))result.push('glenn');
  if(any(r=>PHANTASM_CONFIRMED_QUEENS.has(r)||PHANTASM_BOSS_ADDS.has(r)|| (PHANTASM_MINOR_RACES.has(r)&&r>=195013)))result.push('phantasm');
  if(any(r=>ALBY_RACES.has(r)))result.push('shineseeker');
  // 126001–126017 are also in Glenn's observed minor list. Do not use
  // those shared IDs alone as independent evidence of a Fahmes session.
  if(any(r=>fahmesStageOf(r)!==null&&!GLENN_MINOR_RACE_IDS.has(r)))result.push('fahmes');
  return result.length?result:['other'];
}
export const partyCount = (s:Session):number|null => s.summary && Array.isArray(s.summary.players) && s.summary.players.length ? s.summary.players.length : null;
export interface SessionFilters { content:SessionContent[]; party:string[]; schedule:string[] }
export const emptySessionFilters=():SessionFilters=>({content:[],party:[],schedule:[]});
export const filterCount=(f:SessionFilters)=>f.content.length+f.party.length+f.schedule.length;
export function matchesSession(s:Session,query:string,filters:SessionFilters,prefs:SessionNamePreferences){
  if(!isPastSession(s))return false;
  const q=query.trim().toLocaleLowerCase();
  if(q&&![s.name,...(s.summary?.players||[]).flatMap(p=>[p.name,p.arcanaName]),...(s.summary?.enemies||[]).map(e=>e.name)].some(v=>String(v||'').toLocaleLowerCase().includes(q)))return false;
  if(filters.content.length&&!sessionContent(s).some(c=>filters.content.includes(c)))return false;
  const count=partyCount(s);
  if(filters.party.length&&!filters.party.includes(count===null?'unknown':String(count)))return false;
  if(filters.schedule.length){
    const valid=Number.isFinite(s.startTime)&&s.startTime>0&&Number.isFinite(+new Date(s.startTime*1000));
    const match=valid?matchGroupSchedule(prefs,new Date(s.startTime*1000)):undefined;
    const category=!valid?'unknown':match?String(match.index):'unscheduled';
    if(!filters.schedule.includes(category)&&!(match&&filters.schedule.includes('scheduled')))return false;
  }
  return true;
}
/** Folder visibility is explicit; searching/filtering never implicitly unhides archives. */
export function folderScopedSessions(sessions:readonly Session[],o:SessionOrganization,scope:FolderScope){
  return sessions.filter(s=>isPastSession(s)&&(scope.all||
    (scope.recursive?withinFolder(o,sessionFolder(o,s),scope.folderId):sessionFolder(o,s)===scope.folderId)));
}
export function browseSessions(sessions:readonly Session[],o:SessionOrganization,folderId:string,all:boolean,query:string,filters:SessionFilters,prefs:SessionNamePreferences,recursive=false){
  return folderScopedSessions(sessions,o,folderScope(folderId,all,recursive)).filter(s=>matchesSession(s,query,filters,prefs));
}
export function updateSessionSelection(selected:readonly string[],ids:readonly string[],include:boolean):string[]{
  const result=new Set(selected);
  for(const id of ids)if(include)result.add(id);else result.delete(id);
  return [...result];
}
export function moveDraggedSession(o:SessionOrganization,sessions:readonly Session[],sessionId:string,folderId:string){
  const row=sessions.find(s=>s.id===sessionId&&isPastSession(s));
  if(!row)throw new Error('The dragged recording is no longer available.');
  if(!exists(o,folderId))throw new Error('Destination folder no longer exists.');
  return sessionFolder(o,row)===folderId?o:moveSessions(o,[row],folderId);
}
