"""Offline mixed comparison browser regression; pass generated mixed fixture."""
from pathlib import Path
import os,sys
from playwright.sync_api import sync_playwright
html=Path(sys.argv[1]).read_text()
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox'])
    for embedded in (False,True):
        page=browser.new_page(viewport={'width':390,'height':844},is_mobile=True,has_touch=True)
        errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
        if embedded:
            page.set_content('<meta name="viewport" content="width=device-width,initial-scale=1"><iframe sandbox="allow-scripts" style="width:100%;height:790px;border:0"></iframe>')
            page.locator('iframe').evaluate('(el,html)=>el.srcdoc=html',html);f=page.frame_locator('iframe')
        else:page.set_content(html);f=page
        previews=f.locator('#previews .preview');previews.first.wait_for();assert previews.count()==3,errors
        assert 'Alchemic Sharpshooter' in previews.nth(0).inner_text();assert 'Dark Diviner' in previews.nth(1).inner_text()
        previews.nth(0).tap();previews.nth(1).tap();assert f.locator('#overlay-view').is_visible();f.locator('#overlay-mode').tap()
        assert f.locator('#analysis .card-header .name').inner_text()=='Damage pattern comparison'
        table=f.locator('.mixed-table');assert table.is_visible();assert table.locator('th').all_text_contents()==['Player A','Player B','Δ damage']
        assert 'Magnum Shot' in table.inner_text() and 'Thunder' in table.inner_text()
        assert 'Ignis Plume' in table.inner_text() and 'Shadow Flare' in table.inner_text()
        assert 'Similar hit frequency & timing' in table.inner_text() and 'Similar total damage' in table.inner_text()
        assert f.locator('.segment-match').count()==0 and 'Shared damage sequences' not in f.locator('#analysis-body').inner_text()
        assert f.locator('.context-panel').is_visible()
        forward=table.locator('tr').nth(2).locator('td').all_text_contents();assert forward[0].startswith('Magnum Shot')
        f.locator('#select-none').tap();previews.nth(1).tap();previews.nth(0).tap()
        assert table.locator('th').all_text_contents()==['Player B','Player A','Δ damage']
        reverse=table.locator('tr').nth(2).locator('td').all_text_contents();assert reverse==[forward[1],forward[0],forward[2]]
        f.locator('#select-none').tap();previews.nth(0).tap();previews.nth(2).tap()
        assert f.locator('.mixed-table').count()==0;assert 'No sufficiently similar' in f.locator('#analysis-body').inner_text()
        assert not errors,errors
        print('Mixed mobile comparison passed:', 'sandbox' if embedded else 'standalone')
        page.close()
    page=browser.new_page(viewport={'width':1440,'height':900});page.set_content(html);page.locator('#previews .preview').nth(0).click();page.locator('#previews .preview').nth(1).click();page.locator('#overlay-mode').click();page.screenshot(path='/tmp/midir56/mixed-desktop.png',full_page=True);browser.close()
