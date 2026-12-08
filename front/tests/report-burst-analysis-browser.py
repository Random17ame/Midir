"""Midir 55.e offline regression. Pass midir55-preview.html from burst-comparison.test.cjs."""
from pathlib import Path
import os, sys
from playwright.sync_api import sync_playwright
html=Path(sys.argv[1]).read_text()
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox'])
    for embedded in (False,True):
        page=browser.new_page(viewport={'width':390,'height':844},is_mobile=True,has_touch=True,device_scale_factor=2)
        errors=[];page.on('pageerror',lambda error:errors.append(str(error)))
        if embedded:
            page.set_content('<meta name="viewport" content="width=device-width,initial-scale=1"><iframe sandbox="allow-scripts" style="width:100%;height:790px;border:0"></iframe>')
            page.locator('iframe').evaluate('(el,html)=>el.srcdoc=html',html);f=page.frame_locator('iframe')
        else:page.set_content(html);f=page
        previews=f.locator('#previews .preview');previews.first.wait_for();assert previews.count()==5,errors
        assert not f.locator('#analysis').is_visible();assert not f.locator('#overlay-view').is_visible()
        assert len(set(previews.evaluate_all('(els)=>els.map(e=>Math.round(e.getBoundingClientRect().top))')))==1
        previews.nth(0).tap();previews.nth(2).tap()
        assert f.locator('#players .card:visible').count()==2
        assert f.locator('#overlay-chart .excluded-mark').count()==8
        assert set(f.locator('#overlay-chart .excluded-owner').evaluate_all('(els)=>els.map(e=>e.getAttribute("fill"))'))=={'#edac5f','#b487ef'}
        assert f.locator('#overlay-chart .excluded-slash').count()==8
        mark=f.locator('#overlay-chart .excluded-mark').first;mark.scroll_into_view_if_needed();page.wait_for_timeout(150);box=mark.bounding_box();page.touchscreen.tap(box['x']+box['width']/2,box['y']+box['height']/2)
        assert f.locator('#overlay-tip').is_visible(),errors
        assert 'Excluded damage' in f.locator('#overlay-tip').inner_text()
        assert 'Player A' in f.locator('#overlay-tip').inner_text()
        f.locator('#overlay-mode').tap();root=f.locator('#analysis-body');assert root.is_visible()
        select=root.locator('select');assert select.locator('option').count()==1;assert 'Player A vs Player C' in select.inner_text()
        assert root.locator('.skill-key').count()==1;assert 'Redoubled Offensive' not in root.inner_text()
        assert 'Significant difference in' not in root.inner_text()
        panel=root.locator('.context-panel');assert panel.is_visible();assert panel.locator('.context-icon').count()>0;assert panel.locator('.context-label-text').first.is_hidden();panel.locator('.context-toggle').tap();assert panel.locator('.context-label-text').first.is_visible();assert panel.locator('.context-toggle').get_attribute('aria-expanded')=='true'
        enemy=panel.locator('tr[data-effect="Enemy · Fateweaver"]');assert enemy.count()==1;assert enemy.locator('img[alt="Fateweaver"]').count()==1;assert enemy.locator('td').nth(1).inner_text()=='✓';assert enemy.locator('td').nth(2).inner_text()=='—'
        assert panel.locator('tr[data-effect^="Enemy · Aspect of"]').count()==0
        assert panel.locator('tr[data-effect="Player · Fateweaver"]').count()==0;assert panel.locator('tr[data-effect^="Player · Aspect of"]').count()==4
        assert panel.locator('tr[data-effect*="Aspect of Focus"]').count()==0
        pall=root.locator('tr').filter(has_text='Pall of Ruination');assert pall.count()==1;assert '11.0s' in pall.inner_text() and '13.0s' in pall.inner_text(),pall.inner_text()
        purrling=root.locator('tr').filter(has_text="Purrling");assert purrling.count()==1;assert purrling.inner_text().count('✓')==2
        march=root.locator('tr').filter(has_text='March Song');assert march.count()==1;assert '—' in march.inner_text() and '73.5%' in march.inner_text()
        enduring=root.locator('tr').filter(has_text='Enduring Melody');assert enduring.count()==1;assert '24.5/15.6' in enduring.inner_text() and '24.5/11.2' in enduring.inner_text() and '20.0/?' in enduring.inner_text() and '%' not in enduring.inner_text()
        bfo=root.locator('tr').filter(has_text='BFO');assert bfo.count()==1;assert panel.locator('tr[data-effect^="Vivace " ]').count()==3;assert '55.0%' in bfo.inner_text() and '63.0%' in bfo.inner_text() and '5.5%' in bfo.inner_text() and '0.0%' in bfo.inner_text()
        assert root.locator('tr').filter(has_text='Pet Amp').inner_text().count('11.5s')==1
        assert '✓' in root.locator('tr').filter(has_text='KartRider Balloon').inner_text()
        assert root.locator('tr').filter(has_text='Death Mark').count()==0
        assert root.locator('tr').filter(has_text='Time Shift').count()==0
        assert root.locator('tr').filter(has_text='Max Damage Increase').count()==0
        assert root.locator('summary').filter(has_text='Other recorded conditions').count()==0
        previews.nth(1).tap();assert select.locator('option').count()==3
        select.select_option(label='Player C vs Player B');assert 'Player B' in root.locator('.comparison-score').inner_text();assert panel.locator('tr[data-effect="Vivace"]').count()==1;assert '3.5%' in panel.locator('tr[data-effect="Vivace"]').inner_text();assert '0.0%' in panel.locator('tr[data-effect="Vivace"]').inner_text()
        previews.nth(3).tap();select.select_option(label='Player B vs Player D');assert panel.locator('tr[data-effect="Pet debuffs"]').count()==1;assert panel.locator('tr[data-effect="Pet debuffs"]').inner_text().count('✓')==2;assert panel.locator('tr[data-effect="Brio"]').count()==1
        for scope in ('Enemy','Player'):
            group=panel.locator('tr[data-effect="'+scope+' · Fateweaver"]');assert group.count()==1;assert group.inner_text().count('✓')==2;assert panel.locator('tr[data-effect^="'+scope+' · Aspect of"]').count()==0
        previews.nth(4).tap();select.select_option(label='Player B vs Player E')
        for scope in ('Enemy','Player'):
            assert panel.locator('tr[data-effect="'+scope+' · Fateweaver"]').count()==0;assert panel.locator('tr[data-effect^="'+scope+' · Aspect of"]').count()==4;assert '11.5s' in panel.locator('tr[data-effect="'+scope+' · Aspect of Reversal"]').inner_text()
        previews.nth(4).tap();previews.nth(3).tap();
        f.locator('#side-mode').tap();assert f.locator('#overlay-chart .excluded-mark').count()==12
        assert f.locator('#players .card:visible').count()==3
        # Independent filters and hit selections remain usable on the full cards.
        row=f.locator('#players .card:visible').first.locator('.skill-row').first
        row.locator('.skill-filter').tap();assert f.locator('#clear-skill').is_visible();assert f.locator('#overlay-chart .selected-skill').count()>0
        row.locator('.skill-highest').tap();row.locator('.hit-options button').first.tap();assert f.locator('#clear-hit').is_visible();assert f.locator('#clear-skill').is_visible()
        f.locator('#clear-hit').tap();assert f.locator('#clear-skill').is_visible();assert not f.locator('#clear-hit').is_visible()
        f.locator('#select-none').tap();assert not f.locator('#overlay-view').is_visible();assert f.locator('#players .card:visible').count()==0
        # Reverse the same pair, retaining canonical player colors and all side values.
        previews.nth(0).tap();previews.nth(2).tap();f.locator('#overlay-mode').tap()
        def snapshot():
            return root.evaluate("""el=>({headers:[...el.querySelectorAll('.skill-table th')].map(e=>[e.textContent,e.style.color]),skills:[...el.querySelectorAll('.skill-table tr')].slice(1).map(r=>[...r.cells].map(e=>[e.textContent,e.style.color,e.title])),context:[...el.querySelectorAll('.context-table tr[data-effect]')].map(r=>[r.dataset.effect,r.cells[1].textContent,r.cells[2].textContent]),score:[...el.querySelectorAll('.comparison-score>div')].map(e=>e.textContent),gap:[...el.querySelectorAll('.comparison-score .damage-lead')].map(e=>[e.textContent,e.style.color,e.title])})""")
        forward=snapshot();assert forward['headers'][1][0]=='Player A' and forward['headers'][2][0]=='Player C'
        segment=root.locator('.segment-match').first;assert segment.is_visible();assert segment.locator('.segment-cell').count()==20
        forward_segments=segment.locator('.segment-line').all_text_contents();assert forward_segments[0].startswith('Player A') and forward_segments[1].startswith('Player C')
        forward_bins=segment.locator('.segment-cell').all_text_contents()
        assert segment.locator('.segment-scroll').evaluate('(e)=>e.scrollWidth>=e.clientWidth')
        assert root.locator('.segment-section details').count()==0
        peak=root.locator('.segment-section button').filter(has_text='Highest damage');peak.tap();assert 'Highest damage' in root.locator('.segment-match').inner_text();assert root.locator('.segment-cell').count()==20
        root.locator('.segment-section button').filter(has_text='Aligned · closest').tap();assert root.locator('.segment-match').first.locator('.segment-line').all_text_contents()==forward_segments
        assert root.locator('.skill-key-entry').count()>0;assert root.locator('.skill-key-entry .skill-icon').count()>0
        assert root.locator('.skill-table .skill-full:visible').count()==0
        findings=root.locator('.pattern-block').filter(has_text='Sequence findings');assert findings.locator('.finding-evidence svg').count()>=2
        assert findings.locator('.finding-index').inner_text().startswith('1 / ')
        if findings.get_by_role('button',name='Next ›').is_enabled():
            findings.get_by_role('button',name='Next ›').tap();assert findings.locator('.finding-index').inner_text().startswith('2 / ')
        findings.get_by_role('button',name='View all').tap();assert findings.locator('.finding-choice').count()>0
        findings.locator('.finding-choice').first.tap();assert findings.locator('.finding-choice').first.get_attribute('aria-pressed')=='true';assert findings.locator('.finding-evidence svg').count()>=2
        findings.get_by_role('button',name='Individual').tap();assert findings.locator('.finding-focus').is_visible()

        for row in forward['skills']:
            assert not row[3][0].startswith('-') and not row[3][0].startswith('+')
        assert any(row[3][1]==forward['headers'][1][1] for row in forward['skills'])
        assert any(row[3][1]==forward['headers'][2][1] for row in forward['skills'])
        f.locator('#select-none').tap();previews.nth(2).tap();previews.nth(0).tap()
        assert 'Player C vs Player A' in root.locator('select').inner_text()
        reverse=snapshot();assert reverse['headers'][1:3]==forward['headers'][1:3][::-1]
        assert reverse['skills']==[[r[0],r[2],r[1],r[3]] for r in forward['skills']]
        assert reverse['context']==[[r[0],r[2],r[1]] for r in forward['context']]
        assert reverse['score']==[forward['score'][1],forward['score'][0],forward['score'][2]]
        assert reverse['gap']==forward['gap']
        assert root.locator('.segment-match').first.locator('.segment-line').all_text_contents()==forward_segments[::-1]
        assert root.locator('.segment-match').first.locator('.segment-cell').all_text_contents()==forward_bins[10:]+forward_bins[:10]
        f.locator('#side-mode').tap();assert f.locator('#players .card:visible .name').all_text_contents()==['Player C','Player A']
        assert f.locator('#overlay-legend .overlay-player').all_text_contents()==['Player C ×','Player A ×']
        previews.nth(2).tap();previews.nth(2).tap();f.locator('#overlay-mode').tap();assert 'Player A vs Player C' in root.locator('select').inner_text()
        assert snapshot()==forward
        # Select-all appends remaining players in original order; previews never move.
        f.locator('#select-none').tap();previews.nth(3).tap();f.locator('#select-all').tap()
        assert root.locator('select option').all_text_contents()[:4]==['Player D vs Player A','Player D vs Player B','Player D vs Player C','Player D vs Player E']
        assert previews.locator('.name').all_text_contents()==['Player A','Player B','Player C','Player D','Player E']
        assert not errors,errors
        print('Midir 55.e mobile selection, passive ownership and tooltip, compact pair analysis, durations, alias merge, highlight isolation:', 'sandbox' if embedded else 'standalone')
        page.close()
    page=browser.new_page(viewport={'width':1440,'height':900});page.set_content(html)
    assert page.locator('#previews .preview').count()==5
    page.screenshot(path='/tmp/midir55a-start.png')
    page.locator('#select-all').click();page.screenshot(path='/tmp/midir55a-charts.png')
    page.locator('#overlay-mode').click();page.screenshot(path='/tmp/midir55a-compare.png',full_page=True)
    assert page.locator('#analysis-body select option').count()==10
    assert page.locator('.skill-table .skill-full:visible').count()>0
    assert page.locator('.skill-table .skill-short:visible').count()==0
    page.locator('.segment-section').scroll_into_view_if_needed();page.screenshot(path='/tmp/midir56b-desktop.png')
    sparse=Path(sys.argv[1]).with_name('midir56b-sparse.html').read_text();page.set_content(sparse);page.locator('#select-all').click();page.locator('#overlay-mode').click()
    assert page.locator('.segment-section button').all_text_contents()==['Highest damage'];assert page.locator('.segment-cell').count()==20;assert 'Aligned' not in page.locator('.segment-section').inner_text()
    browser.close()
