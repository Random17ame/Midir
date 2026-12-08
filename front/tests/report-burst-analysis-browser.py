"""Offline browser regression for Midir 53's analysis and passive display.
Run burst-comparison.test.cjs first, then pass its generated analysis HTML path.
"""
from pathlib import Path
import os, sys
from playwright.sync_api import sync_playwright
html = Path(sys.argv[1]).read_text()
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'), args=['--no-sandbox'])
    for embedded in (False, True):
        page = browser.new_page(viewport={'width':390,'height':844}, is_mobile=True, has_touch=True, device_scale_factor=2)
        errors=[]
        page.on('pageerror', lambda error:errors.append(str(error)))
        if embedded:
            page.set_content('<meta name="viewport" content="width=device-width,initial-scale=1"><iframe sandbox="allow-scripts" style="width:100%;height:790px;border:0"></iframe>')
            page.locator('iframe').evaluate('(el,html)=>el.srcdoc=html',html)
            f=page.frame_locator('iframe')
        else:
            page.set_content(html)
            f=page
        root=f.locator('#analysis-body');root.wait_for()
        select=root.locator('select');assert select.locator('option').count()==3
        assert 'Ignis Plume → Aqua Volley → Ventus Howl' in root.inner_text()
        assert 'Rotation differences' in root.inner_text()
        assert 'Buff & debuff differences' in root.inner_text()
        assert '220% more' in root.inner_text()
        assert root.inner_text().index('Rotation differences') < root.inner_text().index('Buff & debuff differences')
        assert root.locator('.condition-difference').count()>=1
        assert 'Redoubled Offensive' not in root.inner_text()
        select.select_option('1'); assert '4 more' in root.inner_text()
        cards=f.locator('#players .card');assert cards.count()==3
        first=cards.first
        assert '8,200' in first.locator('.stats').inner_text()
        assert '90,000,000' not in first.locator('.stats').inner_text()
        passive=first.locator('.skill-row.unscored');assert passive.count()==1
        assert '90,000,000' in passive.inner_text()
        assert passive.locator('.skill-num').first.evaluate('(e)=>getComputedStyle(e).color')=='rgb(173, 155, 200)'
        marks=first.locator('circle[fill="#ad9bc8"]');assert marks.count()==1
        mark=marks.first;mark.scroll_into_view_if_needed();page.wait_for_timeout(300)
        box=mark.bounding_box();page.touchscreen.tap(box['x']+box['width']/2,box['y']+box['height']/2)
        assert first.locator('.tip').is_visible(),errors
        assert 'Redoubled Offensive' in first.locator('.tip').inner_text()
        f.locator('#overlay-mode').evaluate('(e)=>e.click()')
        assert f.locator('#overlay-chart circle[fill="#ad9bc8"]').count()==3
        f.locator('#side-mode').evaluate('(e)=>e.click()')
        assert first.locator('circle[fill="#ad9bc8"]').count()==1
        assert not errors,errors
        print('Comparison pair selector, music and rotation context, scored totals, unscored scatter and mobile tooltip passed:', 'sandbox' if embedded else 'standalone')
        page.close()
    browser.close()
