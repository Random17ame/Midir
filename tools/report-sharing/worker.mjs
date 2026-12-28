// A dedicated, private R2 bucket; no public R2 URL or public list endpoint.
const MAX = 48 * 1024 * 1024;
const ID = /^[a-f0-9]{48}$/;
const BASE = {'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow, noarchive'};
const json = (data,status=200) => new Response(JSON.stringify(data),{status,headers:{...BASE,'Content-Type':'application/json; charset=utf-8'}});
const html = (body,status=200,headers={}) => new Response(body,{status,headers:{...BASE,'Content-Type':'text/html; charset=utf-8',...headers}});
const esc = s => String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const decode = (r,k,n) => {try{return decodeURIComponent(r.headers.get(k)||'').replace(/[\x00-\x1f\x7f]/g,' ').trim().slice(0,n);}catch{return '';}};
async function authorized(r,env){
 if(typeof env.UPLOAD_KEY!=='string'||env.UPLOAD_KEY.length<32)return false;
 const candidate=r.headers.get('Authorization')||'';if(candidate.length>512)return false;
 const enc=new TextEncoder();const [a,b]=await Promise.all([crypto.subtle.digest('SHA-256',enc.encode(candidate)),crypto.subtle.digest('SHA-256',enc.encode('Bearer '+env.UPLOAD_KEY))]);
 let diff=0;const aa=new Uint8Array(a),bb=new Uint8Array(b);for(let i=0;i<aa.length;i++)diff|=aa[i]^bb[i];return diff===0;
}
function alive(o,now=Date.now()){return !!o&&Number(o.customMetadata?.expires)>now;}
function info(o,origin){const id=o.key.slice(8),m=o.customMetadata||{};return {id,url:origin+'/r/'+id,title:m.title||'Midir Report',expires:Number(m.expires),...(m.kind==='bundle'?{reportCount:Number(m.reportCount)}:{})};}
async function scan(env,origin,cleanup=false){
 let cursor,rows=[];do{const page=await env.REPORTS.list({prefix:'reports/',limit:100,include:['customMetadata'],...(cursor?{cursor}:{})});
 for(const o of page.objects){if(alive(o)){if(!cleanup)rows.push(info(o,origin));}else if(cleanup)await env.REPORTS.delete(o.key);}
 cursor=page.truncated?page.cursor:undefined;}while(cursor);return rows;
}
const REPORT_CSP="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none'; sandbox allow-scripts allow-downloads; frame-ancestors 'self'";
const LANDING_CSP="default-src 'none'; style-src 'unsafe-inline'; frame-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
// Strict reader for Midir's own classic ZIP format (no ZIP64, encryption,
// descriptors, nested paths, or extra entries). Only the selected HTML is
// inflated for display; the original bundle remains byte-identical.
const MAX_REPORTS_PER_BUNDLE=500, MAX_MANIFEST=1024*1024;
const decoder=new TextDecoder('utf-8',{fatal:true});
const dv=b=>new DataView(b.buffer,b.byteOffset,b.byteLength);
function requireZip(ok){if(!ok)throw new Error('Invalid Midir session ZIP.');}
function zipTail(tail,size){
 requireZip(tail.length===22);
 const v=dv(tail),count=v.getUint16(10,true),length=v.getUint32(12,true),offset=v.getUint32(16,true);
 requireZip(v.getUint32(0,true)===0x06054b50&&v.getUint32(4,true)===0&&v.getUint16(8,true)===count&&v.getUint16(20,true)===0&&count>=2&&count<=MAX_REPORTS_PER_BUNDLE+1&&length<=256*1024&&offset+length+22===size);
 return {count,length,offset};
}
function zipDirectory(bytes,tail){
 const rows=[],names=new Set(),v=dv(bytes);let at=0,next=0;
 for(let i=0;i<tail.count;i++){
  requireZip(at+46<=bytes.length&&v.getUint32(at,true)===0x02014b50);
  const flags=v.getUint16(at+8,true),method=v.getUint16(at+10,true),crc=v.getUint32(at+16,true),compressed=v.getUint32(at+20,true),size=v.getUint32(at+24,true),nl=v.getUint16(at+28,true),offset=v.getUint32(at+42,true);
  requireZip(flags===0x800&&(method===0||method===8)&&compressed>0&&size>0&&size<=MAX&&(!method?compressed===size:true)&&nl>0&&nl<=512&&v.getUint16(at+30,true)===0&&v.getUint16(at+32,true)===0&&v.getUint16(at+34,true)===0&&at+46+nl<=bytes.length&&offset===next&&offset+30+nl+compressed<=tail.offset);
  const name=decoder.decode(bytes.subarray(at+46,at+46+nl)),key=name.normalize('NFC').toLowerCase();
  requireZip(!/[\\/:\x00-\x1f\x7f]/.test(name)&&!names.has(key)&&(i===0?name==='manifest.json':/\.html$/i.test(name))&&(i!==0||size<=MAX_MANIFEST));
  names.add(key);rows.push({name,method,crc,compressed,size,offset,nl,data:offset+30+nl});next=offset+30+nl+compressed;at+=46+nl;
 }
 requireZip(at===bytes.length&&next===tail.offset);
 return rows;
}
function verifyLocal(bytes,row){
 const v=dv(bytes);
 requireZip(bytes.length===30+row.nl&&v.getUint32(0,true)===0x04034b50&&v.getUint16(6,true)===0x800&&v.getUint16(8,true)===row.method&&v.getUint32(14,true)===row.crc&&v.getUint32(18,true)===row.compressed&&v.getUint32(22,true)===row.size&&v.getUint16(26,true)===row.nl&&v.getUint16(28,true)===0&&decoder.decode(bytes.subarray(30))===row.name);
}
async function inflate(bytes,row){
 requireZip(bytes.length===row.compressed);
 if(row.method===0)return bytes;
 const reader=new Response(bytes).body.pipeThrough(new DecompressionStream('deflate-raw')).getReader();
 const out=new Uint8Array(row.size);let at=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;if(at+value.length>out.length){await reader.cancel();requireZip(false);}out.set(value,at);at+=value.length;}}finally{reader.releaseLock();}
 requireZip(at===out.length);return out;
}
async function validateBundle(bytes){
 requireZip(bytes.length>=22);
 const tail=zipTail(bytes.subarray(bytes.length-22),bytes.length),rows=zipDirectory(bytes.subarray(tail.offset,tail.offset+tail.length),tail);
 for(const row of rows)verifyLocal(bytes.subarray(row.offset,row.data),row);
 const m=rows[0],manifest=JSON.parse(decoder.decode(await inflate(bytes.subarray(m.data,m.data+m.compressed),m)));
 requireZip(manifest.format==='midir-session-bundle'&&manifest.schemaVersion===1&&manifest.sessionCount===rows.length-1&&Array.isArray(manifest.sessions)&&manifest.sessions.length===rows.length-1&&manifest.sessions.every((s,i)=>s.path===rows[i+1].name&&s.payloadFormat==='html-report'));
 return rows.length-1;
}
async function range(env,key,offset,length){
 const o=await env.REPORTS.get(key,{range:{offset,length}});requireZip(alive(o));
 const bytes=new Uint8Array(await new Response(o.body).arrayBuffer());requireZip(bytes.length===length);return bytes;
}
async function bundleRows(env,key,object){
 const tail=zipTail(await range(env,key,object.size-22,22),object.size);
 const rows=zipDirectory(await range(env,key,tail.offset,tail.length),tail).slice(1);
 requireZip(rows.length===Number(object.customMetadata.reportCount));return rows;
}
const attachment=(name,fallback)=>"attachment; filename=\""+fallback+"\"; filename*=UTF-8''"+encodeURIComponent(name).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16));
const isHtml=bytes=>/^<!doctype html>/i.test(new TextDecoder().decode(bytes.subarray(0,128)).trimStart());
async function bundleRoute(r,env,u,m,key,object){
 const mode=m[1],id=m[2],meta=object.customMetadata;
 if(mode==='download'&&!u.searchParams.has('report')){
  const archive=r.method==='HEAD'?null:await env.REPORTS.get(key);
  if(r.method!=='HEAD'&&!alive(archive))return html('Report not found.',404);
  return new Response(archive?.body||null,{headers:{...BASE,'Content-Type':'application/zip','Content-Disposition':attachment(meta.filename||'Midir Reports.zip','Midir Reports.zip')}});
 }
 const rows=await bundleRows(env,key,object),param=u.searchParams.get('report')??'0',index=/^(0|[1-9]\d*)$/.test(param)?Number(param):-1,row=rows[index];
 if(!row)return html('Report not found.',404,{'Content-Security-Policy':LANDING_CSP});
 if(mode==='view'||mode==='download'){
  const headers={'Content-Security-Policy':REPORT_CSP,...(mode==='download'?{'Content-Disposition':attachment(row.name,'Midir Report.html')}:{})};
  if(r.method==='HEAD')return html(null,200,headers);
  verifyLocal(await range(env,key,row.offset,30+row.nl),row);
  const bytes=await inflate(await range(env,key,row.data,row.compressed),row);
  if(!isHtml(bytes))return html('Invalid HTML report.',422,{'Content-Security-Policy':LANDING_CSP});
  return html(bytes,200,headers);
 }
 const title=esc(meta.title||'Midir Combat Reports'),desc=esc(meta.description||'Open the interactive reports in your browser.'),expiry=esc(new Date(Number(meta.expires)).toISOString().slice(0,10));
 const links=rows.map((e,i)=>'<a '+(i===index?'aria-current="page" ':'')+'href="/r/'+id+'?report='+i+'">'+esc(e.name)+'</a>').join('');
 const page=`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow,noarchive"><meta property="og:type" content="website"><meta property="og:site_name" content="Midir Combat Reports"><meta property="og:title" content="${title}"><meta property="og:description" content="${desc}"><title>${title} | Midir</title><style>html,body{height:100%;margin:0;background:#171e29;color:#e5edf7;font:14px system-ui}body{display:flex;flex-direction:column}header{padding:10px 16px;border-bottom:1px solid #37465a;display:flex;flex-wrap:wrap;gap:12px;align-items:center}header strong{color:#a6bce9}small{color:#b9c6db}a{color:#c8dcff;text-decoration:none;border:1px solid #63758d;padding:5px 10px;border-radius:5px}nav{padding:8px 16px;display:flex;gap:8px;overflow:auto;flex:none}nav a{white-space:nowrap}nav a[aria-current]{background:#385e88;border-color:#a8c7ed}iframe{border:0;width:100%;flex:1;min-height:0}</style></head><body><header><strong>MIDIR · ${title}</strong><small>${rows.length} reports · expires ${expiry} UTC</small><a href="/download/${id}?report=${index}" download>Download HTML</a><a href="/download/${id}" download>Download All (ZIP)</a></header><nav aria-label="Select report">${links}</nav><iframe title="Interactive combat report ${index+1} of ${rows.length}" sandbox="allow-scripts allow-downloads" referrerpolicy="no-referrer" src="/view/${id}?report=${index}"></iframe></body></html>`;
 return html(r.method==='HEAD'?null:page,200,{'Content-Security-Policy':LANDING_CSP});
}

export async function handle(r,env){
 const u=new URL(r.url),path=u.pathname;
 if(path.startsWith('/api/')){
  if(!await authorized(r,env))return json({error:'Invalid upload key.'},401);
  if(path==='/api/status'&&r.method==='GET')return json({service:'midir-report-sharing',version:2,maxBytes:MAX,maxBundleReports:MAX_REPORTS_PER_BUNDLE});
  if(path==='/api/reports'&&r.method==='GET')return json(await scan(env,u.origin));
  if(path==='/api/reports'&&r.method==='POST'){
   const size=Number(r.headers.get('Content-Length'));if(!Number.isSafeInteger(size)||size<=0||size>MAX)return json({error:'Report must be between 1 byte and 48 MiB.'},413);
   const days=Number(r.headers.get('X-Report-Days'));if(![1,7,30].includes(days))return json({error:'Invalid expiration.'},400);
   const bundle=r.headers.get('Content-Type')==='application/zip';
   if(!bundle&&r.headers.get('Content-Type')!=='text/html; charset=utf-8')return json({error:'Expected HTML report or Midir session ZIP.'},415);
   const filename=decode(r,'X-Report-Filename',180).replace(/[<>:"/\\|?*]/g,'_').replace(/^[. ]+|[. ]+$/g,'');
   if(!(bundle?/\.zip$/i:/\.html$/i).test(filename))return json({error:'Filename must match report type.'},400);
   const title=decode(r,'X-Report-Title',120)||'Midir Combat Report', description=decode(r,'X-Report-Description',350);
   const cap=Math.min(500,Math.max(1,Number(env.MAX_REPORTS)||100));
   if((await scan(env,u.origin)).length>=cap)return json({error:'Active report limit reached. Revoke older links first.'},409);
   // A bounded body avoids trusting a forged length; cancel immediately on excess.
   const reader=r.body?.getReader();if(!reader)return json({error:'Missing report.'},400);
   const bytes=new Uint8Array(size);let at=0;
   try{while(true){const {done,value}=await reader.read();if(done)break;if(at+value.length>size){await reader.cancel();return json({error:'Invalid report length.'},400);}bytes.set(value,at);at+=value.length;}}finally{reader.releaseLock();}
   if(at!==size)return json({error:'Invalid report length.'},400);
   let reportCount;
   if(bundle){try{reportCount=await validateBundle(bytes);}catch{return json({error:'Invalid or unsupported Midir session ZIP (maximum 500 reports and 48 MiB per HTML).'},400);}}
   else if(!isHtml(bytes))return json({error:'Invalid HTML report.'},400);
   const id=Array.from(crypto.getRandomValues(new Uint8Array(24)),b=>b.toString(16).padStart(2,'0')).join('');
   const expires=Date.now()+days*86400000;
   await env.REPORTS.put('reports/'+id,bytes,{customMetadata:{title,description,filename,expires:String(expires),...(bundle?{kind:'bundle',reportCount:String(reportCount)}:{})}});
   return json({id,url:u.origin+'/r/'+id,title,expires,...(bundle?{reportCount}:{})},201);
  }
  const m=path.match(/^\/api\/reports\/([a-f0-9]{48})$/);if(m&&r.method==='DELETE'){await env.REPORTS.delete('reports/'+m[1]);return json({revoked:true});}
  return json({error:'Not found.'},404);
 }
 const m=path.match(/^\/(r|view|download)\/([a-f0-9]{48})$/);
 if(!m||!ID.test(m[2])||!['GET','HEAD'].includes(r.method))return html('Report not found.',404);
 const key='reports/'+m[2];let object=await env.REPORTS.head(key);
 if(!alive(object)){if(object?.body)await object.body.cancel();return html('This Midir report has expired or been revoked.',404,{'Content-Security-Policy':LANDING_CSP});}
 if(object.customMetadata?.kind==='bundle')return bundleRoute(r,env,u,m,key,object);
 if(m[1]!=='r'&&r.method==='GET'){object=await env.REPORTS.get(key);if(!alive(object))return html('Report not found.',404);}
 if(m[1]==='download'){const name=object.customMetadata.filename||'Midir Report.html';return html(r.method==='HEAD'?null:object.body,200,{'Content-Security-Policy':REPORT_CSP,'Content-Disposition':"attachment; filename=\"Midir Report.html\"; filename*=UTF-8''"+encodeURIComponent(name).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16))});}
 if(m[1]==='view')return html(r.method==='HEAD'?null:object.body,200,{'Content-Security-Policy':REPORT_CSP});
 const title=esc(object.customMetadata.title||'Midir Combat Report'),desc=esc(object.customMetadata.description||'Open the interactive report in your browser.');
 const expiry=esc(new Date(Number(object.customMetadata.expires)).toISOString().slice(0,10));
 const page=`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow,noarchive"><meta property="og:type" content="website"><meta property="og:site_name" content="Midir Combat Reports"><meta property="og:title" content="${title}"><meta property="og:description" content="${desc}"><meta name="theme-color" content="#7a91cb"><title>${title} | Midir</title><style>html,body{height:100%;margin:0;background:#171e29;color:#e5edf7;font:14px system-ui}body{display:flex;flex-direction:column}header{padding:10px 16px;border-bottom:1px solid #37465a;display:flex;flex-wrap:wrap;gap:12px;align-items:center}header strong{color:#a6bce9}small{color:#b9c6db}a{margin-left:auto;color:#c8dcff;text-decoration:none;border:1px solid #63758d;padding:5px 10px;border-radius:5px}iframe{border:0;width:100%;flex:1;min-height:0}</style></head><body><header><strong>MIDIR · ${title}</strong><small>Shared report · expires ${expiry} UTC</small><a href="/download/${m[2]}" download>Download Report</a></header><iframe title="Interactive combat report" sandbox="allow-scripts allow-downloads" referrerpolicy="no-referrer" src="/view/${m[2]}"></iframe></body></html>`;
 return html(r.method==='HEAD'?null:page,200,{'Content-Security-Policy':LANDING_CSP});
}
export default {async fetch(r,env){try{return await handle(r,env);}catch{return json({error:'Report service unavailable.'},503);}},async scheduled(_event,env,ctx){ctx.waitUntil(scan(env,'',true));}};
