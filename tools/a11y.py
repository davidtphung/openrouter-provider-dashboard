"""Accessibility check: axe-core (WCAG 2.0/2.1/2.2 A and AA rules) on every tab, light and dark, at 1440, 390, 360 px
and at 200% zoom (720 CSS px), plus overflow, tap targets and a keyboard pass over the tablist.
Usage: python3 tools/a11y.py URL /path/to/axe.min.js [shot_dir]"""
import sys, json
from playwright.sync_api import sync_playwright
url, axe = sys.argv[1], open(sys.argv[2]).read(); shots = sys.argv[3] if len(sys.argv) > 3 else None
TABS = ['overview', 'growth', 'scorecard', 'gaps', 'launches', 'tiers', 'risk']
RUN = "async()=>{const r=await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}});return r.violations.map(v=>({id:v.id,impact:v.impact,n:v.nodes.length,t:v.nodes.slice(0,2).map(x=>x.target.join(' ')+' :: '+(x.failureSummary||'').slice(0,160))}))}"
SMALL = "[...document.querySelectorAll('button,a.btn,select,input:not([type=checkbox]),[role=tab],summary')].filter(e=>e.offsetParent&&!e.closest('.twrap tbody')&&!e.classList.contains('skip')).filter(e=>{const r=e.getBoundingClientRect();return r.height<43.5||r.width<24}).map(e=>e.outerHTML.slice(0,80))"
total = {}
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    for name, vp, mob, theme in [('desktop', (1440, 900), False, 'light'), ('desktop-dark', (1440, 900), False, 'dark'), ('mobile', (390, 844), True, 'light'),
                                 ('w360', (360, 740), True, 'dark'), ('zoom200', (720, 450), False, 'light')]:
        ctx = b.new_context(viewport={'width': vp[0], 'height': vp[1]}, is_mobile=mob, has_touch=mob, reduced_motion='reduce')
        ctx.add_init_script(f"try{{localStorage.setItem('orpa-theme','{theme}')}}catch(e){{}}")
        pg = ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.goto(url); pg.wait_for_selector('#modepill'); pg.wait_for_function('window.__liveReady||window.__liveFailed', timeout=120000); pg.wait_for_timeout(500)
        pg.add_script_tag(content=axe)
        for t in TABS:
            pg.click(f'#tab-{t}'); pg.wait_for_timeout(350)
            v = pg.evaluate(RUN)
            ov = pg.evaluate('document.documentElement.scrollWidth-window.innerWidth')
            sm = pg.evaluate(SMALL)
            for x in v: total.setdefault(x['id'], []).append(f"{name}/{t}: {x['n']} {x['t'][:1]}")
            print(f'{name:12} {t:10} axe={len(v)} overflow={ov} small={len(sm)} {sm[:2] if sm else ""}')
        # keyboard: focus active tab, arrow through, check selection follows and focus is visible
        pg.focus('#tab-overview'); pg.keyboard.press('ArrowDown' if vp[0] >= 960 else 'ArrowRight'); pg.wait_for_timeout(250)
        k = pg.evaluate("({sel:document.querySelector('[role=tab][aria-selected=true]').id,focus:document.activeElement.id,outline:getComputedStyle(document.activeElement).outlineStyle})")
        # drill-down via keyboard
        pg.click('#tab-scorecard'); pg.wait_for_timeout(250); pg.focus('.rowbtn'); pg.keyboard.press('Enter'); pg.wait_for_timeout(300)
        d = pg.evaluate("({open:!document.getElementById('drawer').hidden,focus:document.activeElement.id})")
        pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
        r = pg.evaluate("({closed:document.getElementById('drawer').hidden,back:document.activeElement.className})")
        print(f'{name:12} keyboard tabs {k} drawer {d} after-esc {r} errors {errs[:2]}')
        if shots and name in ('desktop', 'mobile', 'zoom200', 'desktop-dark'):
            for t in ['overview', 'growth', 'scorecard']:
                pg.click(f'#tab-{t}'); pg.wait_for_timeout(350); pg.evaluate('window.scrollTo(0,0)')
                pg.screenshot(path=f'{shots}/redesign-{name}-{t}.png', full_page=False)
        ctx.close()
    b.close()
print('VIOLATIONS', json.dumps({k: v[:3] for k, v in total.items()}, indent=1) if total else 'none')
