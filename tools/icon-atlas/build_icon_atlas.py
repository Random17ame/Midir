#!/usr/bin/env python3
r"""Build deterministic lossless RGBA atlases from the original icon directory.
Usage: python tools/build_icon_atlas.py /path/to/old/Companion\ Files/assets/icons
       [output Companion Files/icon-atlas-data.js]
Requires Pillow. No scaling, alpha blending, trimming, or quantization.
"""
from pathlib import Path
from collections import defaultdict
from PIL import Image
import base64, hashlib, json, sys, zlib, math

GUTTER = 4
MAX_SIDE = 1024

def build(source):
    groups=defaultdict(list)
    for p in sorted(source.rglob('*.png')):
        with Image.open(p) as im:
            if getattr(im,'n_frames',1)!=1: raise ValueError(f'Animated icon: {p}')
            if im.info.get('icc_profile'): raise ValueError(f'Color-profile-bearing icon: {p}')
            rgba=im.convert('RGBA')
            groups[(p.parent.name,rgba.width,rgba.height)].append((p,rgba))
    pages=[]; entries={}; hashes={}
    for (category,w,h),items in sorted(groups.items()):
        stride_x=w+2*GUTTER; stride_y=h+2*GUTTER
        cols=MAX_SIDE//stride_x; rows=MAX_SIDE//stride_y
        assert cols and rows
        for off in range(0,len(items),cols*rows):
            chunk=items[off:off+cols*rows]; aw=min(cols,len(chunk))*stride_x; ah=math.ceil(len(chunk)/cols)*stride_y
            atlas=Image.new('RGBA',(aw,ah))
            idx=len(pages)
            for i,(p,img) in enumerate(chunk):
                x=(i%cols)*stride_x+GUTTER;y=(i//cols)*stride_y+GUTTER
                atlas.paste(img,(x,y)) # no mask: retain every original RGBA byte
                key='assets/icons/'+p.relative_to(source).as_posix()
                entries[key]=[idx,x,y,w,h]
                hashes[key]=hashlib.sha256(img.tobytes()).hexdigest()
            pages.append({'category':category,'width':aw,'height':ah,'rgbaZlib':base64.b64encode(zlib.compress(atlas.tobytes(),9)).decode('ascii')})
    return {'version':1,'gutter':GUTTER,'pages':pages,'entries':entries,'rgbaSHA256':hashes}

def unpack(data_file,dest):
    data=json.loads(data_file.read_text(encoding='utf-8').split('window.MIDIR_ICON_ATLAS_DATA=',1)[1].rstrip(';\n'))
    pages=[Image.frombytes('RGBA',(p['width'],p['height']),zlib.decompress(base64.b64decode(p['rgbaZlib']))) for p in data['pages']]
    for key,(i,x,y,w,h) in data['entries'].items():
        img=pages[i].crop((x,y,x+w,y+h))
        assert hashlib.sha256(img.tobytes()).hexdigest()==data['rgbaSHA256'][key],key
        out=dest/Path(key).relative_to('assets/icons');out.parent.mkdir(parents=True,exist_ok=True);img.save(out)
    print(f"Restored {len(data['entries'])} lossless logical icons to {dest}")

if __name__=='__main__':
    if sys.argv[1]=='--unpack':
        unpack(Path(sys.argv[2]),Path(sys.argv[3]));sys.exit(0)
    source=Path(sys.argv[1]); assert source.is_dir(),source
    dest=Path(sys.argv[2]) if len(sys.argv)>2 else Path(__file__).resolve().parents[1]/'Companion Files/icon-atlas-data.js'
    result=build(source);assert result['entries']
    dest.write_text('/* Generated lossless icon atlases; tools/build_icon_atlas.py. Logical paths are IDs, not files. */\nwindow.MIDIR_ICON_ATLAS_DATA='+json.dumps(result,separators=(',',':'))+';\n',encoding='utf-8')
    print(f"Packed {len(result['entries'])} icons in {len(result['pages'])} pages, {dest.stat().st_size:,} bytes")
