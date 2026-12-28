'use strict';
// Test-fixture helper only. The production backend uses Go. Prefer a loose
// file, including regenerated assets; otherwise reconstruct the exact alias.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'../..');
const images=path.join(root,'cmd/dilmeterapi/static_data/images');
const pack=path.join(root,'internal/iconatlas/atlas');
const aliases=JSON.parse(fs.readFileSync(path.join(pack,'aliases.json'),'utf8'));
let atlas;
function readIcon(relative){
  const original=path.join(images,relative);
  if(fs.existsSync(original))return fs.readFileSync(original);
  const alias=aliases[relative];if(!alias)return null;
  if(!atlas){const cx={window:{},atob,btoa,Uint8Array,Uint32Array,DataView,Map};vm.createContext(cx);for(const name of ['icon-atlas-zlib.js','icon-atlas-data.js','icon-atlas.js'])vm.runInContext(fs.readFileSync(path.join(name==='icon-atlas-data.js'?pack:__dirname,name),'utf8'),cx);atlas=cx.window.MIDIR_ICON_ATLAS;}
  return Buffer.from(atlas.url(alias.key).split(',')[1],'base64');
}
function iconNames(category){const dir=path.join(images,category);return [...new Set([...Object.keys(aliases).filter(n=>n.startsWith(category+'/')).map(n=>n.slice(category.length+1)),...(fs.existsSync(dir)?fs.readdirSync(dir):[])])];}
module.exports={readIcon,iconNames};
