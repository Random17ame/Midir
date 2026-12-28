/* Lossless packed icon sheets. An icon becomes an independent native-size PNG before rendering.
   No CSS sprite positioning, canvas clipping, resampling, or network requests. */
(function(g){
 'use strict';
 const data=g.MIDIR_ICON_ATLAS_DATA;
 if(!data||data.version!==1||!g.pako)throw Error('Icon atlas dependencies missing');
 const pixels=new Map(),urls=new Map(),entries=data.entries;
 const bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
 function b64(a){let s='';for(let i=0;i<a.length;i+=8192)s+=String.fromCharCode.apply(null,a.subarray(i,i+8192));return btoa(s)}
 function page(i){if(!pixels.has(i)){const p=data.pages[i],a=g.pako.inflate(bytes(p.rgbaZlib));if(a.length!==p.width*p.height*4)throw Error('Invalid icon atlas page '+i);pixels.set(i,a)}return pixels.get(i)}
 function rectangle(key){const e=entries[key];if(!e)return null;const [i,x,y,w,h]=e,p=data.pages[i],a=page(i),out=new Uint8Array(w*h*4);if(x<data.gutter||y<data.gutter||x+w+data.gutter>p.width||y+h+data.gutter>p.height)throw Error('Invalid icon rectangle: '+key);for(let row=0;row<h;row++){const start=((y+row)*p.width+x)*4;out.set(a.subarray(start,start+w*4),row*w*4)}return {width:w,height:h,rgba:out}}
 const crcTable=Uint32Array.from({length:256},(_,i)=>{let c=i;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0});
 function crc(a){let c=0xffffffff;for(const b of a)c=crcTable[(c^b)&255]^(c>>>8);return (c^0xffffffff)>>>0}
 function chunk(type,payload){const a=new Uint8Array(payload.length+12),d=new DataView(a.buffer);d.setUint32(0,payload.length);a.set([...type].map(c=>c.charCodeAt(0)),4);a.set(payload,8);d.setUint32(8+payload.length,crc(a.subarray(4,8+payload.length)));return a}
 function png({width:w,height:h,rgba}){const header=new Uint8Array(13),dv=new DataView(header.buffer);dv.setUint32(0,w);dv.setUint32(4,h);header.set([8,6,0,0,0],8);const scan=new Uint8Array((w*4+1)*h);for(let y=0;y<h;y++)scan.set(rgba.subarray(y*w*4,(y+1)*w*4),y*(w*4+1)+1);const chunks=[Uint8Array.of(137,80,78,71,13,10,26,10),chunk('IHDR',header),chunk('IDAT',g.pako.deflate(scan,{level:1})),chunk('IEND',new Uint8Array(0))],out=new Uint8Array(chunks.reduce((n,c)=>n+c.length,0));let offset=0;for(const c of chunks){out.set(c,offset);offset+=c.length}return out}
 function url(key){if(typeof key!=='string'||!Object.prototype.hasOwnProperty.call(entries,key))return key;if(!urls.has(key))urls.set(key,'data:image/png;base64,'+b64(png(rectangle(key))));return urls.get(key)}
 g.MIDIR_ICON_URL=url;
 // Read-only inspection surface for pixel and dimension regression checks.
 g.MIDIR_ICON_ATLAS=Object.freeze({keys:()=>Object.keys(entries),dimensions:key=>{const e=entries[key];return e?{width:e[3],height:e[4]}:null},rectangle,url});
})(window);
