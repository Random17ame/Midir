#!/usr/bin/env python3
"""Compare actual browser <img> rendering against the retained original PNGs.
Run against the TestAtlasBrowserServer fixture (see docs/ICON-ATLAS.md).
Requires Playwright, Chromium and Pillow. No external network.
"""
import argparse, base64, io, json, os
from urllib.request import urlopen
from urllib.parse import quote
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from PIL import Image, ImageChops
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]

def main():
    ap = argparse.ArgumentParser(__doc__)
    ap.add_argument('server', help='URL written by TestAtlasBrowserServer')
    ap.add_argument('--sizes', nargs='+', default=['native','14px','16px','20px','23.5px','24px','28px','32px','35px'])
    args=ap.parse_args()
    aliases=json.loads((ROOT/'internal/iconatlas/atlas/aliases.json').read_text())
    paths=sorted(aliases)
    # Fetch the exact HTTP response bytes before opening Chromium. This also
    # supports restricted environments that block browser localhost navigation.
    def get(item):
        mode,path=item
        with urlopen(args.server.rstrip('/')+'/'+mode+'/'+quote(path),timeout=15) as response:
            assert response.headers.get_content_type()=='image/png',path
            return mode,path,'data:image/png;base64,'+base64.b64encode(response.read()).decode('ascii')
    with ThreadPoolExecutor(max_workers=8) as pool:
        urls={(m,p):u for m,p,u in pool.map(get,((m,p) for m in ('baseline','packed') for p in paths))}
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox'])
        for dpr in (1,1.25):
            page=browser.new_page(viewport={'width':1440,'height':1100},device_scale_factor=dpr)
            page.set_content("<!doctype html><html><body></body></html>")
            for start in range(0,len(paths),240):
                group=paths[start:start+240]
                for size in args.sizes:
                    for mode in ('baseline','packed'):
                        dims=page.evaluate('''async ({sources,size})=>{
                          document.body.style.cssText='margin:0;background:#182435';
                          document.body.replaceChildren();
                          const grid=document.createElement('div');grid.id='grid';grid.style.cssText='display:grid;grid-template-columns:repeat(20,68px);grid-auto-rows:68px;gap:0;width:max-content;background:linear-gradient(90deg,#182435 50%,#e4e4e4 50%)';document.body.append(grid);
                          const images=sources.map((src,i)=>{const slot=document.createElement('div');slot.style.cssText='display:flex;align-items:center;justify-content:center';grid.append(slot);const img=document.createElement('img');if(size!=='native')img.style.cssText=`width:${size};height:${size};object-fit:contain`;img.src=src;slot.append(img);return img;});
                          await Promise.all(images.map(img=>img.decode()));return images.map(img=>[img.naturalWidth,img.naturalHeight]);
                        }''',{'sources':[urls[mode,path] for path in group],'size':size})
                        shot=Image.open(io.BytesIO(page.locator('#grid').screenshot())).convert('RGB')
                        if mode=='baseline': baseline=shot; expected=dims
                        else:
                            assert dims==expected,(start,size,'dimensions')
                            assert not ImageChops.difference(baseline,shot).getbbox(),(start,size,dpr,'render pixels')
            page.close()
            print(f'PASS {len(paths)} paths, {','.join(args.sizes)}, DPR {dpr}, dark/light backgrounds',flush=True)
        browser.close()

if __name__=='__main__':main()
