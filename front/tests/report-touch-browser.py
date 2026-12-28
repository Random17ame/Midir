from pathlib import Path
import argparse
import os
from playwright.sync_api import sync_playwright
parser=argparse.ArgumentParser(description="Optional offline report touch/Pall browser regression (requires Python Playwright and Chromium)")
parser.add_argument('fixture_dir',type=Path)
parser.add_argument('burst_html',type=Path)
args=parser.parse_args()
base=args.fixture_dir
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox'])
    for embedded in [False,True]:
        page=browser.new_page(viewport={'width':390,'height':844},is_mobile=True,has_touch=True,device_scale_factor=2)
        errors=[];page.on('pageerror',lambda err:errors.append(str(err)))
        html=(base/'pall.html').read_text()
        if embedded:
            page.set_content('<meta name="viewport" content="width=device-width, initial-scale=1"><iframe sandbox="allow-scripts" style="width:100%;height:790px;border:0"></iframe>')
            page.locator('iframe').evaluate('(el,html)=>el.srcdoc=html',html)
            f=page.frame_locator('iframe')
        else:
            page.set_content(html);f=page
        f.locator('.dot').first.wait_for()
        assert f.locator('.pall-toggle:not(.music-toggle)').count()==2
        assert not f.locator('.pall-toggle:not(.music-toggle)').first.is_visible()
        f.locator('.player-panel').filter(has=f.locator('.pall-toggle:not(.music-toggle)')).first.locator('summary').tap()
        f.locator('.pall-toggle:not(.music-toggle)').filter(visible=True).tap()
        page.wait_for_timeout(500)
        assert f.locator('.pall-band').count()==4, (f.locator('.pall-band').count(), f.locator('#pall-legend').inner_text(),errors)
        assert '51.0s total' in f.locator('#pall-legend').inner_text()
        assert f.locator('.pall-toggle:not(.music-toggle)[aria-pressed="true"]').count()==2
        dot=f.locator('.dot').last
        dot.scroll_into_view_if_needed(); b=dot.bounding_box();page.touchscreen.tap(b['x']+b['width']/2,b['y']+b['height']/2)
        page.wait_for_timeout(250)
        tip=f.locator('#tip'); assert tip.is_visible(), 'tap tooltip not visible'
        assert 'damage' in tip.inner_text() and 'Example' in tip.inner_text(),tip.inner_text()
        assert f.locator('.touch-selected').count()==1
        f.locator('#chart').dispatch_event('pointerleave',{'pointerType':'touch'})
        assert tip.is_visible()
        f.locator('#chart').dispatch_event('pointerleave',{'pointerType':'mouse'})
        assert tip.is_visible()
        f.locator('#chart-heading').tap();assert not tip.is_visible()
        f.locator('#view-select').select_option(index=1)
        assert f.locator('.pall-band').count()==0
        f.locator('.player-panel').filter(has=f.locator('.pall-toggle:not(.music-toggle)')).first.locator('summary').tap()
        f.locator('.pall-toggle:not(.music-toggle)').filter(visible=True).tap();page.wait_for_timeout(350)
        assert f.locator('.pall-band').count()==2, f.locator('#pall-legend').inner_text()
        assert '27.0s total' in f.locator('#pall-legend').inner_text()
        f.locator('#target-scope').select_option(label='All targets');assert f.locator('.pall-band').count()==0
        assert not errors,errors
        print('Touch tooltip and Pall scope tests passed', 'sandbox iframe' if embedded else 'standalone')
        page.close()
    page=browser.new_page(viewport={'width':390,'height':844},is_mobile=True,has_touch=True,device_scale_factor=2)
    page.set_content((base/'pall-no-evidence.html').read_text());assert page.locator('.pall-toggle:not(.music-toggle):disabled').count()==2;assert page.locator('.pall-band').count()==0
    page.set_content(args.burst_html.read_text())
    page.locator('#select-all').tap()
    for overlay in [False,True]:
        mark=page.locator('#overlay-chart circle.mark' if overlay else '#players .card svg circle.mark').first
        mark.scroll_into_view_if_needed();b=mark.bounding_box();page.touchscreen.tap(b['x']+b['width']/2,b['y']+b['height']/2);page.wait_for_timeout(350)
        tip=page.locator('#overlay-tip' if overlay else '#players .tip:not([hidden])').first
        assert tip.is_visible(), ('burst tip hidden',page.locator('.tip').evaluate_all('(els)=>els.map(e=>[e.id,e.hidden,e.textContent])'),page.locator('circle.chosen-hit').count(),b)
        assert 'Damage' in tip.inner_text(),tip.inner_text()
        assert page.locator('circle.chosen-hit:visible').count()>0
        print('Burst touch tooltip passed', 'overlay' if overlay else 'side')
    browser.close()
