'use strict';
// Exhaustive check of the actual runtime encoder against frozen original RGBA hashes.
const fs=require('fs'),path=require('path'),vm=require('vm'),crypto=require('crypto'),zlib=require('zlib'),assert=require('assert');
const base=__dirname,atlas=path.resolve(__dirname,'../../internal/iconatlas/atlas/icon-atlas-data.js');
const cx={window:{},atob,btoa,Uint8Array,Uint32Array,DataView,Map,console};vm.createContext(cx);
for(const f of ['icon-atlas-zlib.js','icon-atlas-data.js','icon-atlas.js'])vm.runInContext(fs.readFileSync(f==='icon-atlas-data.js'?atlas:path.join(base,f),'utf8'),cx);
const d=cx.window.MIDIR_ICON_ATLAS_DATA,api=cx.window.MIDIR_ICON_ATLAS;
const occupied=d.pages.map(p=>new Uint8Array(p.width*p.height));
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
assert.equal(api.keys().length,1085);assert.equal(d.pages.length,6);
for(const key of api.keys()){
 const [i,x,y,w,h]=d.entries[key],p=d.pages[i],a=occupied[i],r=api.rectangle(key),url=api.url(key);assert.equal(r.width,w);assert.equal(r.height,h);assert.equal(sha(r.rgba),d.rgbaSHA256[key]);
 for(let row=y-d.gutter;row<y+h+d.gutter;row++)for(let col=x-d.gutter;col<x+w+d.gutter;col++){assert(row>=0&&row<p.height&&col>=0&&col<p.width);const index=row*p.width+col;assert.equal(a[index],0,`Overlap: ${key}`);a[index]=(row>=y&&row<y+h&&col>=x&&col<x+w)?1:2;}
 const b=Buffer.from(url.split(',')[1],'base64');assert.equal(b.readUInt32BE(16),w);assert.equal(b.readUInt32BE(20),h);assert.equal(b[24],8);assert.equal(b[25],6);let parts=[];for(let off=8;off<b.length;){const size=b.readUInt32BE(off),type=b.toString('ascii',off+4,off+8);if(type==='IDAT')parts.push(b.subarray(off+8,off+8+size));off+=size+12;}
 const scan=zlib.inflateSync(Buffer.concat(parts)),raw=Buffer.alloc(w*h*4);for(let row=0;row<h;row++){assert.equal(scan[row*(w*4+1)],0);scan.copy(raw,row*w*4,row*(w*4+1)+1,(row+1)*(w*4+1));}assert.equal(sha(raw),d.rgbaSHA256[key]);assert.equal(api.url(key),url);
}
for(let i=0;i<d.pages.length;i++){const p=d.pages[i],raw=zlib.inflateSync(Buffer.from(p.rgbaZlib,'base64'));for(let j=0;j<occupied[i].length;j++){if(occupied[i][j]!==1)assert.equal(raw.readUInt32BE(j*4),0,'Nontransparent gutter or unused pixel');}}
assert.equal(api.url('assets/herbs/base.png'),'assets/herbs/base.png');
console.log('PASS all 1085 native-size PNGs, exact source RGBA hashes, six padded sheets, disjoint cells, transparent gutters, and passthrough for unknown paths');
