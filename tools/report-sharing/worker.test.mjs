import assert from 'node:assert/strict';
import {handle} from './worker.mjs';
import {deflateRawSync} from 'node:zlib';
const storage=new Map();const env={UPLOAD_KEY:'a'.repeat(64),MAX_REPORTS:'2',REPORTS:{async put(key,bytes,opts){storage.set(key,{key,size:bytes.length,bytes:bytes.slice(),customMetadata:opts.customMetadata});},async head(key){return storage.get(key)||null;},async get(key,opts){const o=storage.get(key);const r=opts?.range;return o?{...o,body:new Response(r?o.bytes.slice(r.offset,r.offset+r.length):o.bytes).body}:null;},async delete(key){storage.delete(key);},async list(){return {objects:[...storage.values()],truncated:false};}}};
const origin='https://midir.example.workers.dev',auth='Bearer '+env.UPLOAD_KEY;
const req=(p,init)=>handle(new Request(origin+p,init),env);
const report='<!doctype html><html><body>Original report é<script>document.body.dataset.test="ok"</script></body></html>';
const headers={'Authorization':auth,'Content-Type':'text/html; charset=utf-8','Content-Length':String(new TextEncoder().encode(report).length),'X-Report-Days':'7','X-Report-Title':encodeURIComponent('Bri <clear>'),'X-Report-Description':encodeURIComponent('✅ G1 · Player A'),'X-Report-Filename':encodeURIComponent('12 14 26 Bri Leith.html')};
assert.equal((await req('/api/reports')).status,401);
assert.equal((await req('/api/status',{headers:{Authorization:auth}})).status,200);
const uploaded=await req('/api/reports',{method:'POST',headers,body:report});assert.equal(uploaded.status,201);const data=await uploaded.json();assert.match(data.id,/^[a-f0-9]{48}$/);
const landing=await req('/r/'+data.id);const page=await landing.text();assert.match(page,/Bri &lt;clear&gt;/);assert.match(page,/Download Report/);assert.match(page,new RegExp('/download/'+data.id));assert.match(page,/sandbox="allow-scripts allow-downloads"/);assert(!page.includes(env.UPLOAD_KEY));assert(!page.includes(report));
const view=await req('/view/'+data.id);assert.equal(await view.text(),report);assert.match(view.headers.get('content-security-policy'),/connect-src 'none'/);
const download=await req('/download/'+data.id);assert.match(download.headers.get('content-disposition'),/filename\*=UTF-8''12%2014%2026%20Bri%20Leith.html/);assert.equal(await download.text(),report);assert.equal((await req('/download/'+data.id,{method:'HEAD'})).status,200);
assert.equal((await req('/api/reports',{headers:{Authorization:auth}})).status,200);
storage.get('reports/'+data.id).customMetadata.expires='1';for(const route of ['r','view','download'])assert.equal((await req('/'+route+'/'+data.id)).status,404);
storage.get('reports/'+data.id).customMetadata.expires=String(Date.now()+10000);assert.equal((await req('/api/reports/'+data.id,{method:'DELETE',headers:{Authorization:auth}})).status,200);for(const route of ['r','view','download'])assert.equal((await req('/'+route+'/'+data.id)).status,404);
assert.equal((await req('/api/reports',{method:'POST',headers:{...headers,'X-Report-Days':'365'},body:report})).status,400);
assert.equal((await req('/api/reports',{method:'POST',headers:{...headers,'Content-Length':String(48*1024*1024+1)},body:report})).status,413);
console.log('Worker: authentication, escaped preview, isolated view, exact original download, filename, expiry, revocation, size passed.');


// Classic ZIP matching the generated session-bundle layout, both STORE and
// raw DEFLATE, including a manifest and non-ASCII filename.
function makeZip(reports){
 const manifest=JSON.stringify({format:'midir-session-bundle',schemaVersion:1,sessionCount:reports.length,sessions:reports.map(([path])=>({path,payloadFormat:'html-report'}))});
 const local=[],central=[];let offset=0;
 const files=[['manifest.json',manifest,0],...reports];
 for(const [name,text,method] of files){
  const n=Buffer.from(name),data=Buffer.from(text),stored=method===8?deflateRawSync(data):data;
  const h=Buffer.alloc(30+n.length),c=Buffer.alloc(46+n.length);
  h.writeUInt32LE(0x04034b50);h.writeUInt16LE(20,4);h.writeUInt16LE(0x800,6);h.writeUInt16LE(method,8);h.writeUInt32LE(stored.length,18);h.writeUInt32LE(data.length,22);h.writeUInt16LE(n.length,26);n.copy(h,30);
  c.writeUInt32LE(0x02014b50);c.writeUInt16LE(20,4);c.writeUInt16LE(20,6);c.writeUInt16LE(0x800,8);c.writeUInt16LE(method,10);c.writeUInt32LE(stored.length,20);c.writeUInt32LE(data.length,24);c.writeUInt16LE(n.length,28);c.writeUInt32LE(offset,42);n.copy(c,46);
  local.push(h,stored);central.push(c);offset+=h.length+stored.length;
 }
 const d=Buffer.concat(central),e=Buffer.alloc(22);e.writeUInt32LE(0x06054b50);e.writeUInt16LE(files.length,8);e.writeUInt16LE(files.length,10);e.writeUInt32LE(d.length,12);e.writeUInt32LE(offset,16);
 return Buffer.concat([...local,d,e]);
}
const reports=[['Crom Abyss <A>.html',report,0],['Bronntanas é.html','<!doctype html><html><body>Second report '+('x'.repeat(2000))+'</body></html>',8]];
const zip=makeZip(reports),bundleHeaders={...headers,'Content-Type':'application/zip','Content-Length':String(zip.length),'X-Report-Filename':encodeURIComponent('Batch reports.zip')};
assert.equal((await (await req('/api/status',{headers:{Authorization:auth}})).json()).version,2);
assert.equal((await req('/api/reports',{method:'POST',headers:bundleHeaders,body:zip})).status,201);
const bundle=(await (await req('/api/reports',{headers:{Authorization:auth}})).json()).find(r=>r.reportCount===2);assert(bundle);
const bpage=await (await req('/r/'+bundle.id)).text();
assert.match(bpage,/Crom Abyss &lt;A&gt;.html/);assert.match(bpage,/Bronntanas é.html/);assert.match(bpage,/Download All \(ZIP\)/);assert.match(bpage,/sandbox="allow-scripts allow-downloads"/);assert(!bpage.includes(report));assert(!bpage.includes(env.UPLOAD_KEY));
const selected=await (await req('/r/'+bundle.id+'?report=1')).text();assert(selected.includes('/view/'+bundle.id+'?report=1'));assert(selected.includes('aria-current="page" href="/r/'+bundle.id+'?report=1"'));
for(let i=0;i<2;i++){
 const v=await req('/view/'+bundle.id+'?report='+i);assert.equal(await v.text(),reports[i][1]);assert.match(v.headers.get('content-security-policy'),/connect-src 'none/);
 const d=await req('/download/'+bundle.id+'?report='+i);assert.equal(await d.text(),reports[i][1]);assert.match(d.headers.get('content-disposition'),/attachment/);
}
const archive=await req('/download/'+bundle.id);assert.equal(archive.headers.get('content-type'),'application/zip');assert.deepEqual(Buffer.from(await archive.arrayBuffer()),zip);
assert.equal((await req('/view/'+bundle.id+'?report=99')).status,404);
const invalid=zip.slice();invalid[0]=0;
assert.equal((await req('/api/reports',{method:'POST',headers:bundleHeaders,body:invalid})).status,400);
assert.equal(storage.size,1,'invalid upload does not publish a partial bundle');
storage.get('reports/'+bundle.id).customMetadata.expires='1';
for(const route of ['r','view','download'])assert.equal((await req('/'+route+'/'+bundle.id+'?report=1')).status,404);
storage.get('reports/'+bundle.id).customMetadata.expires=String(Date.now()+10000);
assert.equal((await req('/api/reports/'+bundle.id,{method:'DELETE',headers:{Authorization:auth}})).status,200);
for(const route of ['r','view','download'])assert.equal((await req('/'+route+'/'+bundle.id)).status,404);
console.log('Batch links: atomic ZIP, UTF-8/report navigation, stored and compressed exact HTML, original ZIP, invalid archive rejection, shared expiry and revocation passed.');
