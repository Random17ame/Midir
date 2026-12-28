#!/usr/bin/env python3
"""Verify an exported comparison's actual embedded icons with networking disabled."""
import argparse, base64, hashlib, io, json, os, re
from pathlib import Path
from PIL import Image
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[2]

def main():
    ap=argparse.ArgumentParser(__doc__);ap.add_argument('report',type=Path);ap.add_argument('--baseline-images',type=Path,default=os.environ.get('MIDIR_ATLAS_BASELINE_IMAGES'),help='Original image directory from Midir-60-AtlasValidation or Midir-59-Stage2');args=ap.parse_args();html=args.report.read_text(encoding='utf-8')
    data=json.loads(re.search(r'<script id="skill-icons" type="application/json">(.*?)</script>',html,re.S)[1]);assert len(data)>=8
    static=ROOT/'cmd/dilmeterapi/static_data'; registry=json.loads((static/'skills.json').read_text(encoding='utf-8')); overrides=json.loads((static/'overrides.json').read_text(encoding='utf-8'))['skills']
    for skill_id,uri in data.items():
        name=overrides.get(skill_id,{}).get('iconUrl') or 'skills/'+registry[skill_id]['iconUrl'];name=name.removeprefix('/images/')
        raw=base64.b64decode(uri.split(',',1)[1]);a=Image.open((args.baseline_images or static/'images')/name).convert('RGBA');b=Image.open(io.BytesIO(raw)).convert('RGBA');assert a.size==b.size and a.tobytes()==b.tobytes(),name
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox'])
        for sandbox in (False,True):
            context=browser.new_context(viewport={'width':390 if sandbox else 1440,'height':900},offline=True,has_touch=sandbox,is_mobile=sandbox)
            page=context.new_page();errors=[];network=[];page.on('pageerror',lambda e:errors.append(str(e)));page.on('request',lambda r:network.append(r.url) if r.url.startswith(('http:','https:')) else None)
            if sandbox:
                page.set_content('<iframe sandbox="allow-scripts" style="width:100%;height:850px;border:0"></iframe>');page.locator('iframe').evaluate('(f,h)=>f.srcdoc=h',html);f=page.frame_locator('iframe')
            else:page.set_content(html);f=page
            cards=f.locator('#previews .preview');cards.first.wait_for();cards.nth(0).click();cards.nth(2).click();f.locator('#overlay-mode').click();f.locator('.skill-key').wait_for()
            # Verify all rendered images decode, including both skill/context icons.
            imgs=f.locator('img');assert imgs.count()>0
            assert imgs.evaluate_all('async es=>{await Promise.all(es.map(e=>e.decode()));return es.every(e=>e.naturalWidth>0&&e.naturalHeight>0&&e.src.startsWith("data:image/"))}')
            assert not errors,errors;assert not network,network
            print('PASS '+('sandboxed mobile' if sandbox else 'standalone desktop')+' export, actual embedded native PNGs, no HTTP requests',flush=True)
            context.close()
        browser.close()
if __name__=='__main__':main()
