"""Multi-duration offline report regression. Pass Mixed and individual Arcana fixtures from burst-comparison.test.cjs."""
from pathlib import Path
import os, sys
from playwright.sync_api import sync_playwright

with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox'])
    for filename,mixed in [(sys.argv[1],True),(sys.argv[2],False)]:
        html=Path(filename).read_text()
        for sandbox in [False,True]:
            page=browser.new_page(viewport={'width':390,'height':844},is_mobile=True,has_touch=True)
            errors=[];requests=[]
            page.on('pageerror',lambda e:errors.append(str(e)))
            page.on('request',lambda r:requests.append(r.url))
            if sandbox:
                page.set_content('<meta name="viewport" content="width=device-width,initial-scale=1"><iframe sandbox="allow-scripts" style="width:100%;height:790px;border:0"></iframe>')
                page.locator('iframe').evaluate('(el,html)=>el.srcdoc=html',html);f=page.frame_locator('iframe')
            else:
                page.set_content(html);f=page
            tabs=f.locator('#duration-tabs button');previews=f.locator('#previews .preview')
            assert tabs.all_text_contents()==['10s','30s','60s']
            assert tabs.nth(1).get_attribute('aria-pressed')=='true'
            assert previews.count()==2
            assert 'Player C' in f.locator('#missing-duration').inner_text()
            assert '30s Burst Comparison' in f.locator('#heading').inner_text()
            a=previews.filter(has_text='Player A');b=previews.filter(has_text='Player B')
            colors={name:previews.filter(has_text=name).evaluate("el=>el.style.getPropertyValue('--player-color')") for name in ('Player A','Player B')}
            b.tap();a.tap()
            assert f.locator('#overlay-legend .overlay-player').all_text_contents()==['Player B ×','Player A ×']
            f.locator('#overlay-mode').tap();assert f.locator('#analysis-body select').inner_text()=='Player B vs Player A'
            for i,seconds in [(0,10),(2,60),(1,30),(2,60),(0,10)]:
                tabs.nth(i).tap()
                assert tabs.nth(i).get_attribute('aria-pressed')=='true'
                assert str(seconds)+'s Burst Comparison' in f.locator('#heading').inner_text()
                assert f.locator('#overlay-mode').get_attribute('aria-pressed')=='true'
                assert f.locator('#analysis-body select').inner_text()=='Player B vs Player A'
                assert previews.count()==(3 if seconds==10 else 2)
                assert f.locator('#missing-duration').is_hidden()==(seconds==10)
                for name in ('Player A','Player B'):
                    button=previews.filter(has_text=name)
                    assert button.get_attribute('aria-pressed')=='true'
                    assert button.evaluate("el=>el.style.getPropertyValue('--player-color')")==colors[name]
                if mixed:
                    assert ('Alchemic Sharpshooter' if seconds==10 else 'Sacred Guardian') in previews.filter(has_text='Player A').inner_text()
                    assert f.locator('.segment-section').count()==0
                else:
                    assert 'Sacred Guardian' not in previews.filter(has_text='Player A').inner_text()
                    assert f.locator('.segment-section').is_visible()
                assert f.locator('.context-legend').inner_text().startswith('✓ full '+str(seconds)+'s')
                f.locator('#side-mode').tap()
                assert f.locator('#zoom-label').inner_text()=='0–'+str(seconds)+'s'
                assert f.locator('#overlay-heading').inner_text()=='Overlaid '+str(seconds)+'-second windows'
                assert f.locator('#players .card:visible').count()==2
                assert str(seconds)+'s DPS' in f.locator('#players .card:visible').first.inner_text()
                if seconds==60:
                    assert f.locator('#overlay-chart .mark').evaluate_all("els=>els.some(e=>e._burstEvent.t>=30000)")
                    f.locator('#overlay-chart').evaluate("el=>el.dispatchEvent(new WheelEvent('wheel',{deltaY:-100,clientX:el.getBoundingClientRect().left+30,bubbles:true,cancelable:true}))")
                    assert f.locator('#zoom-label').inner_text()!='0–60s'
                    f.locator('#reset').tap();assert f.locator('#zoom-label').inner_text()=='0.0–60.0s'
                f.locator('#overlay-mode').tap()
            # Player C can be selected at 10s, and reappears selected when returning to 10s.
            previews.filter(has_text='Player C').tap()
            assert f.locator('#analysis-body select option').count()==3
            tabs.nth(2).tap();assert f.locator('#analysis-body select option').count()==1
            tabs.nth(0).tap();assert previews.filter(has_text='Player C').get_attribute('aria-pressed')=='true'
            assert f.locator('#analysis-body select option').count()==3
            f.locator('#select-none').tap();tabs.nth(1).tap();assert f.locator('#analysis-body select').count()==0
            assert not errors,errors
            assert not any(url.startswith(('http:','https:')) for url in requests),requests
            page.close()
            print('Multi-duration browser: '+('Mixed' if mixed else 'individual Arcana')+' / '+('sandbox' if sandbox else 'standalone')+' passed')
    page=browser.new_page(viewport={'width':1440,'height':900});page.set_content(Path(sys.argv[1]).read_text());page.locator('#select-all').click();page.screenshot(path='/tmp/midir57-charts.png');page.locator('#duration-tabs button').nth(2).click();page.locator('#overlay-mode').click();page.screenshot(path='/tmp/midir57-compare.png',full_page=True);browser.close()
