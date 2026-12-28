"""Browser layout regression for the actual selector CSS and registry assets.

Uses a static DOM equivalent of the Vue selector; does not mount the app.
Run: python tests/arcana-selector-browser.py (Playwright + Chromium required).
"""
import base64
import html
import json
import os
from pathlib import Path
import re
import shutil
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
source = (ROOT / 'front/src/components/PersonalBestsView.vue').read_text()
css = re.search(r'<style scoped>(.*?)</style>', source, re.S).group(1)
assets = ROOT / 'cmd/dilmeterapi/static_data'
registry = json.loads((assets / 'talents.json').read_text())['arcanas']
entries = sorted(registry.values(), key=lambda a: a['arcana_name'])
assert len(entries) == 10
entries.append({'arcana_name': 'Mixed', 'icon': '', 'color': '#a8bdd6'})
svg = re.search(r'<svg v-else class="records-arcana-icon".*?</svg>', source, re.S).group().replace(' v-else', '')
buttons = []
for i, a in enumerate(entries):
    name = a['arcana_name']
    short = 'Mix' if name == 'Mixed' else ''.join(w[0] for w in name.split(' '))
    if a['icon']:
        img = (assets / a['icon'].lstrip('/')).read_bytes()
        icon = f'<img class="records-arcana-icon" width="24" height="24" alt="" src="data:image/png;base64,{base64.b64encode(img).decode()}">'
    else:
        icon = svg
    buttons.append(f'<button type="button" class="records-arcana-button" aria-pressed="{str(i == 0).lower()}" aria-label="{html.escape(name)}" title="{html.escape(name)}" style="--arcana-accent:{a["color"]}">{icon}<span class="records-arcana-name" aria-hidden="true">{html.escape(name)}</span><span class="records-arcana-short" aria-hidden="true">{short}</span></button>')
fixture = f'''<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>*{{box-sizing:border-box}}body{{margin:0;background:#101722;color:#edf4ff;font:16px Arial,sans-serif}}button{{font-family:inherit}}{css}</style><div class="records-arcana-container"><div class="records-arcana-list" role="group" aria-label="Leaderboard category">{''.join(buttons)}</div></div>'''
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or shutil.which('chromium'), args=['--no-sandbox'])
    page = browser.new_page(viewport={'width': 1440, 'height': 500})
    page.set_content(fixture)
    for width in (1192, 1100, 1099, 900, 650, 649, 480, 320, 288, 220):
        page.locator('.records-arcana-container').evaluate('(e,w)=>e.style.width=w+"px"', width)
        result = page.locator('.records-arcana-list').evaluate('''row => {const b=[...row.children];const r=row.getBoundingClientRect();return {count:b.length, tops:b.map(x=>x.getBoundingClientRect().top), inside:b.every(x=>{const c=x.getBoundingClientRect();return c.left>=r.left-.5&&c.right<=r.right+.5&&x.scrollWidth<=x.clientWidth+1}), scroll:row.scrollWidth, names:b.filter(x=>getComputedStyle(x.querySelector('.records-arcana-name')).display!=='none').length, short:b.filter(x=>getComputedStyle(x.querySelector('.records-arcana-short')).display!=='none').length, icons:b.every(x=>{const i=x.querySelector('.records-arcana-icon');return i.getBoundingClientRect().width>0&&(!(i instanceof HTMLImageElement)||i.complete&&i.naturalWidth>0)})}}''')
        assert result['count'] == 11 and max(result['tops']) - min(result['tops']) < 1, (width, result)
        assert result['inside'] and result['scroll'] <= width + 1 and result['icons'], (width, result)
        assert result['names'] == (11 if width >= 1100 else 0), (width, result)
        assert result['short'] == (11 if 650 <= width < 1100 else 0), (width, result)
        for a in entries:
            assert page.get_by_role('button', name=a['arcana_name'], exact=True).count() == 1
        print(f'{width}px: eleven buttons, one row, no overflow, accessible names')
    # Narrow touch viewport, independent of the desktop-width fixture above.
    mobile = browser.new_page(viewport={'width': 320, 'height': 500}, has_touch=True, is_mobile=True)
    mobile.set_content(fixture)
    mobile.get_by_role('button', name='Mixed', exact=True).tap()
    assert mobile.locator('.records-arcana-list').evaluate('e => e.scrollWidth <= e.clientWidth')
    browser.close()
