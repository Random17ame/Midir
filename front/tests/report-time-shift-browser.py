"""Offline standalone and embedded report regression for per-player Time Shift."""
from pathlib import Path
import json, re, sys, os
from playwright.sync_api import sync_playwright
fixtures=Path(sys.argv[1])
A,B,C='90071992547409931','90071992547409932','90071992547409933'

def load(page, name, embedded):
    html=(fixtures/name).read_text()
    if embedded:
        page.set_content('<meta name="viewport" content="width=device-width,initial-scale=1"><iframe sandbox="allow-scripts" style="width:100%;height:790px;border:0"></iframe>')
        page.locator('iframe').evaluate('(el,html)=>el.srcdoc=html',html)
        frame=page.frame_locator('iframe')
    else:
        page.set_content(html);frame=page
    frame.locator('.player-panel').first.wait_for()
    return frame,json.loads(re.search(r'<script type="application/json" id="data">(.*?)</script>',html,re.S)[1])

def panel(f,id):return f.locator(f'.player-panel[data-player-id="{id}"]')
def toggle(f,id):return panel(f,id).locator('.ts-toggle')
def band(f,id):return f.locator(f'.ts-band[data-ts-player="{id}"]')
def use(f,id):return f.locator(f'.ts-use[data-ts-player="{id}"]')
def reveal(f,id):
    panel(f,id).evaluate('(el)=>el.open=true')
    toggle(f,id).evaluate('(el)=>el.click()')

with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox'])
    for embedded in (False,True):
        page=browser.new_page(viewport={'width':390,'height':844},is_mobile=True,has_touch=True,device_scale_factor=2)
        errors=[];page.on('pageerror',lambda error:errors.append(str(error)))
        f,d=load(page,'time-shift.html',embedded)
        assert toggle(f,A).count()==0 and toggle(f,C).count()==1
        assert not toggle(f,C).is_visible() and band(f,C).count()==0
        panel(f,C).evaluate('(el)=>el.open=true')
        assert toggle(f,C).is_visible() and not toggle(f,C).is_checked()
        toggle(f,C).tap();assert toggle(f,C).is_checked()
        assert band(f,C).count()==1 and use(f,C).count()==1
        assert float(band(f,C).get_attribute('data-start'))==1.234
        assert float(band(f,C).get_attribute('data-end'))==22
        color=next(p['color'] for p in d['views'][0]['players'] if p['id']==C)
        assert band(f,C).get_attribute('fill')==color and band(f,C).get_attribute('stroke')==color
        assert 'Example Damage Player' not in f.locator('body').inner_text()
        assert 'Alchemic Sharpshooter' in f.locator('#ts-legend').inner_text()
        assert band(f,C).evaluate('(el)=>getComputedStyle(el).pointerEvents')=='none'
        f.locator('#chart').evaluate('(el)=>el.dispatchEvent(new WheelEvent("wheel",{deltaY:-100,clientX:el.getBoundingClientRect().x+el.clientWidth/2,bubbles:true,cancelable:true}))')
        assert band(f,C).count()==1
        toggle(f,C).evaluate('(el)=>el.click()');assert band(f,C).count()==0 and not f.locator('#ts-legend').is_visible()
        f,d=load(page,'time-shift-all.html',embedded)
        for id in (A,B,C):reveal(f,id)
        assert use(f,A).count()==1 and band(f,A).count()==0 # use only: no invented status duration
        assert band(f,B).count()==1 and use(f,B).count()==0 # historical condition only
        assert float(band(f,B).get_attribute('data-start'))==40 and float(band(f,B).get_attribute('data-end'))==70
        assert band(f,C).count()==1 and f.locator('#ts-legend span').count()==3
        f.locator('#toggles input[data-i="0"]').evaluate('(el)=>el.click()')
        assert use(f,A).count()==0 and band(f,B).count()==1
        f.locator('#toggles input[data-i="0"]').evaluate('(el)=>el.click()');assert use(f,A).count()==1
        panel(f,C).locator('.player-hide').evaluate('(el)=>el.click()');assert band(f,C).count()==0
        f,d=load(page,'time-shift-short.html',embedded)
        reveal(f,B);assert band(f,B).count()==1
        f.locator('#view-select').select_option('90071992547409939')
        assert toggle(f,B).count()==0 and band(f,B).count()==0
        assert toggle(f,C).count()==1 and not toggle(f,C).is_checked()
        reveal(f,C);assert float(band(f,C).get_attribute('data-start'))==0 and float(band(f,C).get_attribute('data-end'))==10 and use(f,C).count()==0
        f.locator('#view-select').select_option('session');assert toggle(f,B).count()==1 and not toggle(f,B).is_checked()
        assert not errors,errors
        print('Time Shift visibility, color, boundaries, use-only and condition-only evidence, privacy, mobile and chart filters passed:', 'sandbox' if embedded else 'standalone')
        page.close()
    browser.close()
