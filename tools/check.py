import sys, json
from playwright.sync_api import sync_playwright
url = sys.argv[1]; out = sys.argv[2] if len(sys.argv) > 2 else None
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); pg = b.new_page(viewport={'width': 1440, 'height': 1000})
    reqs = []; errs = []
    pg.on('request', lambda r: reqs.append(r.url) if 'openrouter.ai/api' in r.url else None)
    pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(url); pg.wait_for_selector('#modepill')
    print('initial pill', pg.inner_text('#modepill'))
    try:
        pg.wait_for_function('window.__liveReady || window.__liveFailed', timeout=120000)
    except Exception as e: print('timeout', e)
    print('live ready', pg.evaluate('window.__liveReady'), 'failed', pg.evaluate('window.__liveFailed'))
    pg.wait_for_timeout(500)
    print('pill', pg.inner_text('#modepill'), '|', pg.inner_text('#stamp'))
    print('api requests', len(reqs), reqs[:3])
    print('kpis', pg.inner_text('.kpis')[:400].replace('\n', ' | '))
    if out:
        pg.screenshot(path=out + '-overview-live.png', full_page=True)
        for tab in ['scorecard', 'gaps', 'launches', 'tiers', 'risk']:
            pg.click(f'[data-tab={tab}]'); pg.wait_for_timeout(300)
            print(tab, pg.inner_text('.tcount'), 'rows')
            pg.screenshot(path=f'{out}-{tab}-live.png')
        pg.click('[data-mode=sample]'); pg.click('[data-tab=overview]'); pg.wait_for_timeout(300)
        print('after toggle', pg.inner_text('#modepill'), pg.inner_text('#stamp'))
        pg.screenshot(path=out + '-overview-sample.png', full_page=True)
    print('errors', errs[:5])
    txt = pg.content()
    print('dashes', txt.count('\u2014') + txt.count('\u2013'))
    b.close()
