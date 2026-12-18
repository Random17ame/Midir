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
function info(o,origin){const id=o.key.slice(8),m=o.customMetadata||{};return {id,url:origin+'/r/'+id,title:m.title||'Midir Report',expires:Number(m.expires)};}
async function scan(env,origin,cleanup=false){
 let cursor,rows=[];do{const page=await env.REPORTS.list({prefix:'reports/',limit:100,include:['customMetadata'],...(cursor?{cursor}:{})});
 for(const o of page.objects){if(alive(o)){if(!cleanup)rows.push(info(o,origin));}else if(cleanup)await env.REPORTS.delete(o.key);}
 cursor=page.truncated?page.cursor:undefined;}while(cursor);return rows;
}
const REPORT_CSP="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none'; sandbox allow-scripts allow-downloads; frame-ancestors 'self'";
const LANDING_CSP="default-src 'none'; style-src 'unsafe-inline'; frame-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
export async function handle(r,env){
 const u=new URL(r.url),path=u.pathname;
 if(path.startsWith('/api/')){
  if(!await authorized(r,env))return json({error:'Invalid upload key.'},401);
  if(path==='/api/status'&&r.method==='GET')return json({service:'midir-report-sharing',version:1,maxBytes:MAX});
  if(path==='/api/reports'&&r.method==='GET')return json(await scan(env,u.origin));
  if(path==='/api/reports'&&r.method==='POST'){
   const size=Number(r.headers.get('Content-Length'));if(!Number.isSafeInteger(size)||size<=0||size>MAX)return json({error:'Report must be between 1 byte and 48 MiB.'},413);
   const days=Number(r.headers.get('X-Report-Days'));if(![1,7,30].includes(days))return json({error:'Invalid expiration.'},400);
   if(r.headers.get('Content-Type')!=='text/html; charset=utf-8')return json({error:'Expected HTML report.'},415);
   const filename=decode(r,'X-Report-Filename',180).replace(/[<>:"/\\|?*]/g,'_').replace(/^[. ]+|[. ]+$/g,'');
   if(!/\.html$/i.test(filename))return json({error:'Expected an HTML filename.'},400);
   const title=decode(r,'X-Report-Title',120)||'Midir Combat Report', description=decode(r,'X-Report-Description',350);
   const cap=Math.min(500,Math.max(1,Number(env.MAX_REPORTS)||100));
   if((await scan(env,u.origin)).length>=cap)return json({error:'Active report limit reached. Revoke older links first.'},409);
   // A bounded body avoids trusting a forged length; cancel immediately on excess.
   const reader=r.body?.getReader();if(!reader)return json({error:'Missing report.'},400);
   const bytes=new Uint8Array(size);let at=0;
   try{while(true){const {done,value}=await reader.read();if(done)break;if(at+value.length>size){await reader.cancel();return json({error:'Invalid report length.'},400);}bytes.set(value,at);at+=value.length;}}finally{reader.releaseLock();}
   if(at!==size||!/^<!doctype html>/i.test(new TextDecoder().decode(bytes.subarray(0,128)).trimStart()))return json({error:'Invalid HTML report.'},400);
   const id=Array.from(crypto.getRandomValues(new Uint8Array(24)),b=>b.toString(16).padStart(2,'0')).join('');
   const expires=Date.now()+days*86400000;
   await env.REPORTS.put('reports/'+id,bytes,{customMetadata:{title,description,filename,expires:String(expires)}});
   return json({id,url:u.origin+'/r/'+id,title,expires},201);
  }
  const m=path.match(/^\/api\/reports\/([a-f0-9]{48})$/);if(m&&r.method==='DELETE'){await env.REPORTS.delete('reports/'+m[1]);return json({revoked:true});}
  return json({error:'Not found.'},404);
 }
 const m=path.match(/^\/(r|view|download)\/([a-f0-9]{48})$/);
 if(!m||!ID.test(m[2])||!['GET','HEAD'].includes(r.method))return html('Report not found.',404);
 const key='reports/'+m[2];const object=m[1]!=='r'&&r.method==='GET'?await env.REPORTS.get(key):await env.REPORTS.head(key);
 if(!alive(object)){if(object?.body)await object.body.cancel();return html('This Midir report has expired or been revoked.',404,{'Content-Security-Policy':LANDING_CSP});}
 if(m[1]==='download'){const name=object.customMetadata.filename||'Midir Report.html';return html(r.method==='HEAD'?null:object.body,200,{'Content-Security-Policy':REPORT_CSP,'Content-Disposition':"attachment; filename=\"Midir Report.html\"; filename*=UTF-8''"+encodeURIComponent(name).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16))});}
 if(m[1]==='view')return html(r.method==='HEAD'?null:object.body,200,{'Content-Security-Policy':REPORT_CSP});
 const title=esc(object.customMetadata.title||'Midir Combat Report'),desc=esc(object.customMetadata.description||'Open the interactive report in your browser.');
 const expiry=esc(new Date(Number(object.customMetadata.expires)).toISOString().slice(0,10));
 const page=`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow,noarchive"><meta property="og:type" content="website"><meta property="og:site_name" content="Midir Combat Reports"><meta property="og:title" content="${title}"><meta property="og:description" content="${desc}"><meta name="theme-color" content="#7a91cb"><title>${title} | Midir</title><style>html,body{height:100%;margin:0;background:#171e29;color:#e5edf7;font:14px system-ui}body{display:flex;flex-direction:column}header{padding:10px 16px;border-bottom:1px solid #37465a;display:flex;flex-wrap:wrap;gap:12px;align-items:center}header strong{color:#a6bce9}small{color:#b9c6db}a{margin-left:auto;color:#c8dcff;text-decoration:none;border:1px solid #63758d;padding:5px 10px;border-radius:5px}iframe{border:0;width:100%;flex:1;min-height:0}</style></head><body><header><strong>MIDIR · ${title}</strong><small>Shared report · expires ${expiry} UTC</small><a href="/download/${m[2]}" download>Download Report</a></header><iframe title="Interactive combat report" sandbox="allow-scripts allow-downloads" referrerpolicy="no-referrer" src="/view/${m[2]}"></iframe></body></html>`;
 return html(r.method==='HEAD'?null:page,200,{'Content-Security-Policy':LANDING_CSP});
}
export default {async fetch(r,env){try{return await handle(r,env);}catch{return json({error:'Report service unavailable.'},503);}},async scheduled(_event,env,ctx){ctx.waitUntil(scan(env,'',true));}};
