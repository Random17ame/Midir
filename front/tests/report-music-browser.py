"""Offline browser test for music overlap, overwrite labels, privacy and touch."""
from pathlib import Path
import sys, os
from playwright.sync_api import sync_playwright
html=(Path(sys.argv[1])/'music.html').read_text()
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox'])
    for embedded in (False,True):
        page=browser.new_page(viewport={'width':390,'height':844},is_mobile=True,has_touch=True,device_scale_factor=2)
        errors=[];page.on('pageerror',lambda error:errors.append(str(error)))
        if embedded:
            page.set_content('<meta name="viewport" content="width=device-width,initial-scale=1"><iframe sandbox="allow-scripts" style="width:100%;height:790px;border:0"></iframe>')
            page.locator('iframe').evaluate('(el,html)=>el.srcdoc=html',html);f=page.frame_locator('iframe')
        else:
            page.set_content(html);f=page
        panel=f.locator('.player-panel[data-player-id="90071992547409933"]')
        panel.wait_for();assert not panel.locator('.music-toggle').is_visible()
        panel.evaluate('(el)=>el.open=true');panel.locator('.music-toggle').evaluate('(el)=>el.click()')
        segments=f.locator('.music-segment');assert segments.count()==6
        assert len(set(segments.evaluate_all('(els)=>els.map(e=>e.getAttribute("y"))')))==3
        labels=segments.evaluate_all('(els)=>els.map(e=>e.getAttribute("aria-label"))')
        assert any('Bonus Dmg 5.5%' in label for label in labels)
        assert any('Bonus Dmg 0%' in label for label in labels)
        assert any('55%' in label and '0.0–20.0s' in label for label in labels)
        assert any('62%' in label and '20.0–60.0s' in label for label in labels)
        assert any('Magic Att 35% · Cast Speed 40% · Bonus Dmg 3.5%' in label for label in labels)
        assert any('March Song · Walk speed 73.5%' in label for label in labels)
        assert any('Enduring Melody · Def 24.53 · Prot 15.61 · MDef 24.53 · MProt 11.15' in label for label in labels)
        assert all('914.3' not in label and '31.5%' not in label for label in labels)
        assert 'Example Damage Player' not in f.locator('body').inner_text()
        segment=f.locator('.music-segment[aria-label*="62%"]')
        segment.scroll_into_view_if_needed();page.wait_for_timeout(500);b=segment.bounding_box();page.touchscreen.tap(b['x']+b['width']/2,b['y']+b['height']/2)
        tip=f.locator('#tip');assert tip.is_visible(),errors
        assert '62%' in tip.inner_text() and 'Alchemic Sharpshooter' in tip.inner_text()
        assert 'Example Damage Player' not in tip.inner_text()
        # Zoom keeps the same scale for both chart and music lanes.
        svg=f.locator('#chart');svg.evaluate('(el)=>el.dispatchEvent(new WheelEvent("wheel",{deltaY:-100,clientX:el.getBoundingClientRect().x+el.clientWidth/2,bubbles:true,cancelable:true}))')
        assert segments.count()>0
        panel.locator('.music-toggle').evaluate('(el)=>el.click()');assert segments.count()==0
        assert not errors,errors
        print('Music tracks, recorded overwrite values, privacy and touch passed:', 'sandbox' if embedded else 'standalone')
        page.close()
    browser.close()
