import { shallowRef } from 'vue';
import { makeReportZip } from './batchZip';
import type { ShareSummary } from './discordSummary';
export type DiscordDestination = { id:string; name:string };
export type ShareArtifact = { filename:string; blob:Blob; summary:ShareSummary };
export const pendingDiscordShare = shallowRef<ShareArtifact|null>(null);
export function localDiscordAvailable():boolean {return typeof location!=='undefined' && ['127.0.0.1','localhost','[::1]'].includes(location.hostname);}
async function request<T>(path:string,init:RequestInit={}):Promise<T> {
 const headers=new Headers(init.headers);headers.set('X-Midir-Discord','1');
 const response=await fetch('/api/discord/'+path,{...init,headers,cache:'no-store',redirect:'error'});
 const data=await response.json();if(!response.ok)throw new Error(typeof data.error==='string'?data.error:'Discord request failed.');return data as T;
}
export const listDiscordDestinations=()=>request<DiscordDestination[]>('destinations');
export const addDiscordDestination=(name:string,url:string)=>request<DiscordDestination[]>('destinations',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name,url})});
export const removeDiscordDestination=(id:string)=>request<DiscordDestination[]>('destinations?id='+encodeURIComponent(id),{method:'DELETE'});
export const testDiscordDestination=(id:string)=>request<{sent:boolean}>('test?id='+encodeURIComponent(id),{method:'POST'});
export function sendDiscordArtifact(id:string,artifact:ShareArtifact,includeSummary:boolean,message:string,onProgress:(text:string)=>void):Promise<void> {
 return new Promise((resolve,reject)=>{
  const form=new FormData();form.append('file',artifact.blob,artifact.filename);form.append('title',includeSummary?artifact.summary.title:'');form.append('description',includeSummary?artifact.summary.description:'');form.append('message',message);
  const xhr=new XMLHttpRequest();xhr.open('POST','/api/discord/send?id='+encodeURIComponent(id));xhr.setRequestHeader('X-Midir-Discord','1');xhr.timeout=150000;
  xhr.upload.onprogress=e=>{if(e.lengthComputable)onProgress(`Preparing upload · ${Math.round(e.loaded/e.total*100)}%`);};xhr.upload.onload=()=>onProgress('Sending to Discord; awaiting confirmation…');
  xhr.onload=()=>{if(xhr.status>=200&&xhr.status<300){try{if(JSON.parse(xhr.responseText).sent===true){resolve();return;}}catch{/* invalid response */}}let error='Discord did not confirm delivery. Check the channel before retrying.';try{error=JSON.parse(xhr.responseText).error||error;}catch{/* safe fallback */}reject(new Error(error));};
  xhr.onerror=xhr.ontimeout=()=>reject(new Error('Connection interrupted. Check the channel before retrying; delivery may be uncertain.'));xhr.send(form);
 });
}
export function downloadShareArtifact(a:ShareArtifact){const url=URL.createObjectURL(a.blob);const link=document.createElement('a');link.href=url;link.download=a.filename;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);}
export function openDiscordShare(artifact:ShareArtifact){if(pendingDiscordShare.value)throw new Error('Finish the existing Discord export first.');pendingDiscordShare.value=artifact;}
export async function shareReportFile(filename:string,content:string,summary:ShareSummary){const blob=await makeReportZip([{name:filename,html:content}]);openDiscordShare({filename:filename.replace(/\.[^.]+$/,'.zip'),blob,summary});}
