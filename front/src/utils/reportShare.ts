import { shallowRef } from 'vue';
import type { ShareSummary } from './discordSummary';
export type ReportShareConfig={configured:boolean;url:string;lan:boolean;canManage:boolean};
export type SharedReport={id:string;url:string;title:string;expires:number;filename?:string};
export type LinkArtifact={filename:string;html:string;summary:ShareSummary};
export const pendingReportLink=shallowRef<LinkArtifact|null>(null);
async function request<T>(path:string,init:RequestInit={}):Promise<T>{
 const headers=new Headers(init.headers);headers.set('X-Midir-Share','1');
 const r=await fetch('/api/share-links/'+path,{...init,headers,cache:'no-store',redirect:'error'});
 const data=await r.json();if(!r.ok)throw new Error(typeof data.error==='string'?data.error:'Share Links request failed.');return data as T;
}
export const getShareConfig=()=>request<ReportShareConfig>('config');
export const saveShareConfig=(url:string,key:string,lan:boolean)=>request('config',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url,key,lan})});
export const disconnectShare=()=>request('config',{method:'DELETE'});
export const testShare=()=>request<{service:string;version:number}>('test');
export async function listSharedReports():Promise<SharedReport[]> {const config=await getShareConfig();const rows=await request<SharedReport[]>('reports');if(!Array.isArray(rows)||rows.some(r=>!r||typeof r.title!=='string'||(r.filename!==undefined&&typeof r.filename!=='string')||!Number.isFinite(r.expires)||!(/^[a-f0-9]{48}$/).test(r.id)||r.url!==config.url+'/r/'+r.id))throw new Error('Unexpected share service response.');return rows;}
// Cloudflare owns lifetime; never turn a local cache into an active-link authority.
export function activeSharedReports(rows:readonly SharedReport[],now=Date.now(),query=''):SharedReport[]{
 const q=query.trim().toLowerCase();return rows.filter(r=>r.expires>now&&(!q||[r.filename,r.title,r.url].some(v=>v?.toLowerCase().includes(q)))).sort((a,b)=>b.expires-a.expires||a.title.localeCompare(b.title)||a.id.localeCompare(b.id));
}
export function downloadLocalReport(filename:string,blob:Blob){const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=filename;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);}
export async function downloadShareSetup(){const r=await fetch('/api/share-links/setup',{headers:{'X-Midir-Share':'1'},cache:'no-store',redirect:'error'});if(!r.ok||r.headers.get('Content-Type')!=='application/zip')throw new Error('Unable to download setup package.');downloadLocalReport('Midir-Report-Sharing.zip',await r.blob());}
export async function getShareWorkerCode(){const r=await fetch('/api/share-links/worker-code',{headers:{'X-Midir-Share':'1'},cache:'no-store',redirect:'error'});if(!r.ok||!r.headers.get('Content-Type')?.startsWith('text/plain'))throw new Error('Unable to load Worker code. Download the setup package instead.');return r.text();}
export const revokeSharedReport=(id:string)=>request('reports?id='+encodeURIComponent(id),{method:'DELETE'});
export function openReportLink(filename:string,html:string,summary:ShareSummary){if(pendingReportLink.value)throw new Error('Finish the current share first.');pendingReportLink.value={filename,html,summary};}
export async function publishReport(a:LinkArtifact,days:number):Promise<SharedReport>{
 const config=await getShareConfig();if(!config.configured||(!config.canManage&&!config.lan))throw new Error('Enable Share Links in Settings first.');
 const r=await request<SharedReport>('reports',{method:'POST',headers:{'Content-Type':'text/html; charset=utf-8','X-Report-Days':String(days),'X-Report-Title':encodeURIComponent(a.summary.title.slice(0,120)),'X-Report-Description':encodeURIComponent(a.summary.description.slice(0,350)),'X-Report-Filename':encodeURIComponent(a.filename)},body:new Blob([a.html],{type:'text/html;charset=utf-8'})});
 if(!/^[a-f0-9]{48}$/.test(r.id)||r.url!==config.url+'/r/'+r.id||!Number.isFinite(r.expires))throw new Error('Unexpected share link response. Check the service before retrying.');return r;
}
