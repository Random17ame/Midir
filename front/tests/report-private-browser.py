"""Optional offline Chromium verification for display-masked split reports."""
from pathlib import Path
import sys, os
from playwright.sync_api import sync_playwright
base=Path(sys.argv[1])
private_id='90071992547409933'
secret='Example Damage Player'
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox'])
    for embedded in (False, True):
        page=browser.new_page(viewport={'width':390,'height':844},is_mobile=True,has_touch=True,device_scale_factor=2)
        page.set_default_timeout(5000)
        errors=[];page.on('pageerror',lambda error:errors.append(str(error)))
        html=(base/'private-split.html').read_text()
        if embedded:
            page.set_content('<meta name="viewport" content="width=device-width, initial-scale=1"><iframe sandbox="allow-scripts" style="width:100%;height:790px;border:0"></iframe>')
            page.locator("iframe").evaluate("(el,html)=>el.srcdoc=html",html)
            f=page.frame_locator('iframe')
        else:
            page.set_content(html);f=page
        f.locator(".dot").first.wait_for()
        panel=f.locator(f'.player-panel[data-player-id="{private_id}"]')
        assert panel.count()==1
        assert 'Alchemic Sharpshooter' in panel.locator('summary').inner_text()
        assert secret not in f.locator('body').inner_text()
        assert 'Example Saint A' in f.locator('body').inner_text()
        assert 'Example Saint B' not in f.locator('body').inner_text()
        assert secret in f.locator('#data').text_content()
        # Find the private actor's marker via the player order in the JSON.
        import json
        data=json.loads(f.locator('#data').text_content())
        idx=next(i for i,p in enumerate(data['views'][0]['players']) if p['id']==private_id)
        f.locator('.filter-disclosure').evaluate('(el)=>el.open=true')
        for i in range(2):
            if i!=idx:f.locator(f'#toggles input[data-i="{i}"]').tap()
        dot=f.locator('.dot').first;dot.scroll_into_view_if_needed();b=dot.bounding_box();page.touchscreen.tap(b['x']+b['width']/2,b['y']+b['height']/2)
        tip=f.locator('#tip');assert tip.is_visible();assert 'Alchemic Sharpshooter' in tip.inner_text() and secret not in tip.inner_text()
        # Exercise the click handlers directly in the narrow sandbox frame;
        # touch targeting of a scatter dot was tested above.
        panel.evaluate('(el)=>el.open=true')
        panel.locator('.skill-select').first.evaluate('(el)=>el.click()')
        assert 'Alchemic Sharpshooter' in f.locator('#skill-highlight-label').inner_text()
        assert secret not in f.locator('body').inner_text()
        panel.locator('.player-hide').evaluate('(el)=>el.click()');assert secret not in f.locator('body').inner_text()
        f.locator(f'[data-restore="{private_id}"]').evaluate('(el)=>el.click()')
        for i in range(f.locator('#view-select option').count()):
            f.locator('#view-select').select_option(index=i)
            assert secret not in f.locator('body').inner_text()
            if f.locator('#target-scope').is_visible():
                for j in range(f.locator('#target-scope option').count()):
                    f.locator('#target-scope').select_option(index=j)
                    assert secret not in f.locator('body').inner_text()
        assert not errors,errors
        print('Private split report labels, touch tooltip, skill highlights, hide/restore and encounter scopes passed', 'sandbox iframe' if embedded else 'standalone')
        page.close()
    page=browser.new_page();page.set_content((base/'private-all.html').read_text())
    assert all(name not in page.locator('body').inner_text() for name in [secret,'Example Saint A','Example Saint B'])
    print('Private all report masking passed')
    browser.close()
