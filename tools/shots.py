import sys, json
from playwright.sync_api import sync_playwright
url = sys.argv[1]; outdir = sys.argv[2]; prefix = sys.argv[3] if len(sys.argv) > 3 else ''
tabs = ['overview', 'growth', 'scorecard', 'gaps', 'launches', 'tiers', 'risk']
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    for name, vp, mobile in [('mobile', {'width': 390, 'height': 844}, True), ('desktop', {'width': 1440, 'height': 900}, False)]:
        ctx = b.new_context(viewport=vp, device_scale_factor=2 if mobile else 1, is_mobile=mobile, has_touch=mobile)
        pg = ctx.new_page(); errs = []; reqs = []
        pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
        pg.on('request', lambda r: reqs.append(r.url) if 'openrouter.ai/api' in r.url else None)
        pg.goto(url); pg.wait_for_selector('#modepill')
        pg.wait_for_function('window.__liveReady || window.__liveFailed', timeout=120000)
        pg.wait_for_timeout(600)
        print(name, 'pill', pg.inner_text('#modepill'), 'api reqs', len(reqs), 'live failed', pg.evaluate('window.__liveFailed'))
        for t in tabs:
            pg.evaluate(f"location.hash='#{t}'"); pg.click(f'[data-tab={t}]'); pg.wait_for_timeout(400)
            ov = pg.evaluate('({sw:document.documentElement.scrollWidth,iw:window.innerWidth})')
            small = pg.evaluate("[...document.querySelectorAll('.btn,.seg button,.nav a,select,input:not([type=checkbox]),.pchip')].filter(e=>e.offsetParent&&e.getBoundingClientRect().height<43).length")
            print(' ', t, 'overflow' if ov['sw'] > ov['iw'] else 'no-overflow', ov, 'small targets', small)
            pg.screenshot(path=f'{outdir}/{prefix}{name}-{t}.png', full_page=(t in ('overview', 'growth')))
        print(' errors', errs[:4])
        ctx.close()
    b.close()
