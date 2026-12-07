#!/usr/bin/env python3
"""RAISE THE FLOOR. 1000x field zine Vol. 01 (inference) + cinematic one-sheet poster.
One source of truth: builds page HTML for print PDFs and the web reader. Art is generated from real OpenRouter endpoint data."""
import base64, csv, json, math, os, sys
from collections import defaultdict
import segno

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = '/home/claude/dash/openrouter_endpoints_2026-12-03.csv'
SITE = 'https://github.com/davidtphung/openrouter-provider-dashboard'

INK, INK2, PAPER, AMBER, MUTE, RED, LINE = '#0B0C0E', '#15171B', '#F1EDE4', '#FFB000', '#8E939C', '#FF5A4E', '#2A2D33'

rows = list(csv.DictReader(open(DATA)))
for r in rows:
    num = lambda v: float(v) if v not in ('', None) else None
    r['inp'], r['out'] = num(r['input_usd_per_m']), num(r['output_usd_per_m'])
    r['u30'], r['u1d'], r['st'] = num(r['uptime_30m_pct']), num(r['uptime_1d_pct']), num(r['status'])
    r['blend'] = (3 * r['inp'] + r['out']) / 4
    r['ew'] = (r['st'] is not None and r['st'] < 0) or (r['u30'] is not None and r['u30'] < 95) or (r['u1d'] is not None and r['u1d'] < 95)
PROVIDERS = sorted({r['provider'] for r in rows})
MODELS = ['meta-llama/llama-3.3-70b-instruct', 'openai/gpt-oss-120b', 'deepseek/deepseek-chat-v3-0324']
MODEL_NAME = {'meta-llama/llama-3.3-70b-instruct': 'LLAMA 3.3 70B', 'openai/gpt-oss-120b': 'GPT-OSS-120B', 'deepseek/deepseek-chat-v3-0324': 'DEEPSEEK V3 0324'}
N_EP, N_EW, N_NOTOOL = len(rows), sum(r['ew'] for r in rows), sum(r['full_tool_choice'] == 'no' for r in rows)
DS_PROV = len({r['provider'] for r in rows if r['model'] == MODELS[2]})
assert (N_EP, N_EW, N_NOTOOL, DS_PROV) == (36, 4, 9, 2), (N_EP, N_EW, N_NOTOOL, DS_PROV)

def font_face(embed):
    faces = [('Anton', 'Anton.ttf', 400, 'truetype'), ('Inter', 'Inter-Regular.otf', 400, 'opentype'),
             ('Inter', 'Inter-SemiBold.otf', 600, 'opentype'), ('Mono', 'DejaVuSansMono.ttf', 400, 'truetype')]
    out = []
    for fam, f, w, fmt in faces:
        p = os.path.join(HERE, 'fonts_web' if embed else 'fonts', f)
        src = (f"data:font/{'ttf' if fmt == 'truetype' else 'otf'};base64," + base64.b64encode(open(p, 'rb').read()).decode()) if embed else 'file://' + p
        out.append(f"@font-face{{font-family:'{fam}';src:url({src}) format('{fmt}');font-weight:{w}}}")
    return '\n'.join(out)

CSS = f"""
:root{{--ink:{INK};--ink2:{INK2};--paper:{PAPER};--amber:{AMBER};--mute:{MUTE};--red:{RED};--line:{LINE}}}
*{{box-sizing:border-box;margin:0;padding:0}}
.pg{{width:5.5in;height:8.5in;position:relative;overflow:hidden;background:var(--ink);color:var(--paper);font-family:'Inter',sans-serif;font-size:8.6pt;line-height:1.45}}
.pg.light{{background:var(--paper);color:var(--ink)}}
.strip{{position:absolute;left:24pt;right:24pt;font:6.6pt/1 'Mono',monospace;letter-spacing:.14em;text-transform:uppercase;display:flex;justify-content:space-between;color:var(--mute)}}
.strip.top{{top:20pt}} .strip.bot{{bottom:18pt}}
.strip i{{font-style:normal;color:var(--amber)}}
.hed{{font-family:'Anton',sans-serif;text-transform:uppercase;line-height:.9;letter-spacing:.005em;font-weight:400}}
.a{{color:var(--amber)}}
.kick{{font:6.8pt/1.3 'Mono',monospace;letter-spacing:.16em;text-transform:uppercase;color:var(--amber)}}
.body p{{margin:0 0 7pt}} .body b{{font-weight:600}}
.mute{{color:var(--mute)}}
.tile{{font-family:'Mono',monospace;border-left:1.2pt solid var(--amber);border-right:1.2pt solid var(--amber);padding:5pt 8pt;}}
.tile .n{{font-family:'Anton',sans-serif;font-size:26pt;line-height:1;color:var(--paper);letter-spacing:.01em}}
.light .tile .n{{color:var(--ink)}}
.tile .l{{font-size:6.2pt;letter-spacing:.06em;text-transform:uppercase;color:var(--mute);margin-top:3pt;line-height:1.35}}
.abs{{position:absolute}}
.rule{{height:.8pt;background:var(--line)}}
.light .rule{{background:#CFC9BC}}
.pn{{position:absolute;bottom:18pt;font:6.6pt 'Mono',monospace;color:var(--mute)}}
"""

def strips(top_l, top_r, bot_l, bot_r):
    return (f'<div class="strip top"><span>{top_l}</span><span>{top_r}</span></div>'
            f'<div class="strip bot"><span>{bot_l}</span><span>{bot_r}</span></div>')

# ---------- generative art ----------
def routing_star(w, h, seed_r=0.38, label=True, stroke=0.6, dense=1.0):
    """Many models, many providers: one router at center, every real provider from the snapshot on rings."""
    cx, cy = w / 2, h / 2
    s = [f'<svg viewBox="0 0 {w} {h}" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">']
    prov_ew = defaultdict(bool)
    for r in rows: prov_ew[r['provider']] |= r['ew']
    n = len(PROVIDERS)
    pts = []
    for i, p in enumerate(PROVIDERS):
        ring = [0.30, 0.40, 0.47][i % 3] * min(w, h)
        a = -math.pi / 2 + i * (2 * math.pi / n) + (i % 3) * 0.07
        pts.append((p, cx + ring * math.cos(a), cy + ring * math.sin(a), prov_ew[p], a))
    # faint orbit rings
    for k in [0.30, 0.40, 0.47]:
        s.append(f'<circle cx="{cx}" cy="{cy}" r="{k*min(w,h):.1f}" fill="none" stroke="{LINE}" stroke-width="{stroke*0.8}"/>')
    # many-to-many: a few peer lines between neighbors to suggest the mesh
    for i in range(int(n * dense)):
        p1, p2 = pts[i % n], pts[(i * 7 + 3) % n]
        s.append(f'<line x1="{p1[1]:.1f}" y1="{p1[2]:.1f}" x2="{p2[1]:.1f}" y2="{p2[2]:.1f}" stroke="{LINE}" stroke-width="{stroke*0.6}"/>')
    for p, x, y, ew, a in pts:
        col = RED if ew else AMBER
        s.append(f'<line x1="{cx}" y1="{cy}" x2="{x:.1f}" y2="{y:.1f}" stroke="{col}" stroke-opacity="{0.9 if ew else 0.55}" stroke-width="{stroke}"/>')
        s.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{stroke*3.2:.1f}" fill="{col}"/>')
        if label:
            lx, ly = x + math.cos(a) * stroke * 9, y + math.sin(a) * stroke * 9
            anchor = 'start' if math.cos(a) > 0.2 else ('end' if math.cos(a) < -0.2 else 'middle')
            s.append(f'<text x="{lx:.1f}" y="{ly + stroke*2:.1f}" text-anchor="{anchor}" font-family="Mono" font-size="{stroke*7:.1f}" fill="{MUTE}">{p.upper()}</text>')
    s.append(f'<circle cx="{cx}" cy="{cy}" r="{stroke*9:.1f}" fill="{PAPER}"/><circle cx="{cx}" cy="{cy}" r="{stroke*16:.1f}" fill="none" stroke="{PAPER}" stroke-width="{stroke*0.8}"/>')
    s.append('</svg>')
    return ''.join(s)

def price_strip(w, h, light=False):
    """Every endpoint in the Dec 3 snapshot: blended price on a log axis, one row per model. Red = Early Warning."""
    ml, mr, top = 4, 8, 14
    band = (h - top - 22) / 3
    lo, hi = math.log10(0.05), math.log10(0.9)
    X = lambda v: ml + (math.log10(v) - lo) / (hi - lo) * (w - ml - mr)
    fg, grid = (INK, '#CFC9BC') if light else (PAPER, LINE)
    s = [f'<svg viewBox="0 0 {w} {h}" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">']
    for t in [0.05, 0.1, 0.2, 0.4, 0.8]:
        s.append(f'<line x1="{X(t):.1f}" x2="{X(t):.1f}" y1="{top}" y2="{h-20}" stroke="{grid}" stroke-width=".5"/>')
        s.append(f'<text x="{X(t):.1f}" y="{h-8}" text-anchor="middle" font-family="Mono" font-size="6" fill="{MUTE}">${t}</text>')
    for i, m in enumerate(MODELS):
        y0 = top + i * band
        s.append(f'<text x="{ml}" y="{y0+7}" font-family="Mono" font-size="6.2" letter-spacing=".8" fill="{fg}">{MODEL_NAME[m]}</text>')
        pts = sorted([r for r in rows if r['model'] == m], key=lambda r: r['blend'])
        placed = []
        for r in pts:
            x = X(r['blend']); near = sum(1 for q in placed if abs(q - x) < 4); placed.append(x)
            off = 0 if near == 0 else (1 if near % 2 else -1) * math.ceil(near / 2) * 3.6
            s.append(f'<circle cx="{x:.1f}" cy="{y0 + band*0.58 + off:.1f}" r="2.2" fill="{RED if r["ew"] else AMBER}" fill-opacity=".92"/>')
    s.append('</svg>')
    return ''.join(s)

def util_bars(w, h, light=False):
    data = [('50%', 1), ('70%', 2.3), ('80%', 4), ('90%', 9)]
    s = [f'<svg viewBox="0 0 {w} {h}" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">']
    bw = (w - 30) / 4
    fg = INK if light else PAPER
    for i, (u, m) in enumerate(data):
        bh = m / 9 * (h - 46)
        x = 10 + i * bw + 6
        col = RED if m == 9 else AMBER
        s.append(f'<rect x="{x:.1f}" y="{h-24-bh:.1f}" width="{bw-14:.1f}" height="{bh:.1f}" fill="{col}"/>')
        s.append(f'<text x="{x+(bw-14)/2:.1f}" y="{h-28-bh:.1f}" text-anchor="middle" font-family="Anton" font-size="15" fill="{fg}">{m}x</text>')
        s.append(f'<text x="{x+(bw-14)/2:.1f}" y="{h-10}" text-anchor="middle" font-family="Mono" font-size="7" fill="{MUTE}">{u} BUSY</text>')
    s.append('</svg>')
    return ''.join(s)

def qr_svg(url, scale=3, dark=PAPER, light=None):
    q = segno.make(url, error='m')
    import io
    b = io.BytesIO(); q.save(b, kind='svg', scale=scale, dark=dark, light=light, border=0, xmldecl=False, svgns=True)
    return b.getvalue().decode()

# ---------- pages ----------
def p1():
    return f'''<section class="pg" id="p1">{strips('1000x <i>/</i> field zine', 'vol. 01 <i>/</i> inference', 'david t phung', 'dec 2026')}
<div class="abs" style="left:-40pt;right:-40pt;top:36pt;height:300pt;opacity:.95">{routing_star(600, 330, stroke=0.9)}</div>
<p class="abs mute" style="left:24pt;right:24pt;top:336pt;font:5.8pt/1.35 'Mono',monospace;letter-spacing:.05em">EVERY PROVIDER IN A DEC 3 SNAPSHOT OF OPENROUTER'S PUBLIC API, ONE ROUTER IN THE MIDDLE. RED: AN UPTIME PROBLEM THAT DAY.</p>
<div class="abs" style="left:24pt;right:24pt;top:372pt">
<p class="kick">Notes on inference, routing, and the providers who keep the answers coming</p>
<h1 class="hed" style="font-size:88pt;margin-top:10pt">Raise the<br><span class="a">F</span>loor.</h1>
</div>
</section>'''

def p2():
    return f'''<section class="pg light" id="p2">{strips('01 <i>/</i> the bet', 'many models', 'raise the floor', '02')}
<div class="abs" style="left:24pt;right:24pt;top:52pt">
<h2 class="hed" style="font-size:54pt">The future<br>has many<br>m<span class="a">o</span>dels.</h2>
<div class="body" style="margin-top:18pt;font-size:9.4pt;max-width:300pt">
<p>Nobody serious thinks one model wins everything. Developers already mix a coding model, a cheap fast model and a frontier model in the same product, and each of those runs on several clouds at once.</p>
<p>OpenRouter's mission sits on that bet: help developers find and optimize their AI usage in a future of many models and many providers. One API, one bill, and a router that knows which host answers best right now.</p>
<p><b>Model labs push the ceiling. Somebody has to raise the floor.</b> That somebody is the provider network, and this zine is about how to grow it.</p>
</div></div>
<div class="abs" style="left:24pt;right:24pt;bottom:48pt;display:grid;grid-template-columns:1fr 1fr 1fr;gap:10pt">
<div class="tile"><div class="n">405</div><div class="l">models with a live endpoint, Dec 3 sample</div></div>
<div class="tile"><div class="n">24M+</div><div class="l">requests in the new router's test</div></div>
<div class="tile"><div class="n">&minus;46%</div><div class="l">requests that hit a 429 rate limit</div></div>
</div></section>'''

def p3():
    return f'''<section class="pg" id="p3">{strips('02 <i>/</i> the math', 'routing cost', 'raise the floor', '03')}
<div class="abs" style="left:24pt;right:24pt;top:52pt">
<h2 class="hed" style="font-size:58pt">A failed<br>answer costs<br>t<span class="a">w</span>ice.</h2>
<div style="margin-top:22pt;border-top:.8pt solid var(--line);border-bottom:.8pt solid var(--line);padding:14pt 0">
<p class="kick" style="color:var(--mute)">Routing cost of one usable answer</p>
<p class="hed" style="font-size:30pt;margin-top:6pt;line-height:1.05">(Price + Wait)<br><span class="a">&divide;</span> Success rate</p>
</div>
<div class="body" style="margin-top:16pt;font-size:9.4pt;max-width:310pt">
<p>The old router mostly picked the cheapest provider, and providers raced each other to the bottom. The new one prices the whole experience: what you pay, how long you wait, and whether the answer arrives at all.</p>
<p>A request that fails still burns its price and its wait. So a provider that succeeds 80 percent of the time carries a 25 percent penalty on everything else it does. Cheap stops being enough. Reliable starts paying.</p>
</div></div>
<div class="abs" style="left:24pt;right:24pt;bottom:46pt;display:grid;grid-template-columns:1fr 1fr 1fr;gap:10pt">
<div class="tile"><div class="n">&minus;16.9%</div><div class="l">median time to first token</div></div>
<div class="tile"><div class="n">&minus;34%</div><div class="l">requests needing a retry</div></div>
<div class="tile"><div class="n">1.25</div><div class="l">cost at 80% success, 0.40 price, 0.60 wait</div></div>
</div>
<p class="abs mute" style="right:24pt;bottom:30pt;font:5.8pt 'Mono',monospace;letter-spacing:.04em">SOURCE: OPENROUTER BLOG, "HOW WE REBUILT PROVIDER ROUTING"</p>
</section>'''

def p4():
    rowsx = [('Landed cost', 'Effective price, at the real cache and token mix'), ('Fill rate', 'Requests served with no 429 or error'),
             ('Lead time', 'Time to the first token'), ('Line speed', 'Tokens per second, start to finish'),
             ('Peak staffing', 'Headroom at the hours that matter'), ('Freight broker', 'The router, matching each load to the best carrier')]
    items = ''.join(f'<div style="display:grid;grid-template-columns:86pt 1fr;gap:8pt;padding:7pt 0;border-top:.8pt solid var(--line)"><span class="kick" style="font-size:6.6pt;color:var(--amber)">{a}</span><span style="font-size:8.8pt">{b}</span></div>' for a, b in rowsx)
    return f'''<section class="pg" id="p4">{strips('03 <i>/</i> supply chain', 'part one', 'raise the floor', '04')}
<div class="abs" style="left:24pt;right:24pt;top:52pt">
<h2 class="hed" style="font-size:52pt">Inference<br>is a supply<br>c<span class="a">h</span>ain.</h2>
<div class="body" style="margin-top:16pt;font-size:9.4pt;max-width:310pt"><p>Providers already run their business in logistics terms, so talk to them that way. Every router signal has an old name on a warehouse floor.</p></div>
<div style="margin-top:8pt">{items}</div>
</div></section>'''

def p5():
    return f'''<section class="pg light" id="p5">{strips('03 <i>/</i> supply chain', 'part two', 'raise the floor', '05')}
<div class="abs" style="left:24pt;right:24pt;top:52pt">
<p class="kick" style="color:#9A6A00">The utilization trap</p>
<h2 class="hed" style="font-size:44pt;margin-top:6pt">Ninety percent<br>busy is a <span class="a">9</span>x<br>longer line.</h2>
<div style="height:190pt;margin-top:14pt">{util_bars(330, 190, light=True)}</div>
<p class="mute" style="font:6.2pt 'Mono',monospace;letter-spacing:.04em;margin-top:2pt">QUEUE WAIT VS. SERVICE TIME IN A SIMPLE QUEUEING MODEL: BUSY / (1 &minus; BUSY)</p>
<div class="body" style="margin-top:12pt;font-size:9.2pt;max-width:320pt">
<p>Finance pushes GPUs toward full, because cost per token falls as the cards stay busy. But waiting time climbs faster than utilization, and the router now prices every second of it.</p>
<p><b>The fix is headroom at the hours that matter, not more hardware everywhere.</b> OpenRouter sees demand by model and by hour. That makes its demand data the provider's capacity plan, and the cheapest gift a partnerships team can give.</p>
</div></div></section>'''

def p6():
    col = lambda verb, a, line, items: f'''<div style="border-top:2pt solid {a};padding-top:10pt">
<h3 class="hed" style="font-size:20pt">{verb}</h3><p style="font-size:8pt;line-height:1.35;margin:5pt 0 6pt;color:var(--paper);min-height:44pt">{line}</p>
{''.join(f'<p class="mute" style="font-size:7.4pt;line-height:1.35;padding:5pt 0;border-top:.6pt solid var(--line)">{i}</p>' for i in items)}</div>'''
    return f'''<section class="pg" id="p6">{strips('04 <i>/</i> the job', 'three verbs', 'raise the floor', '06')}
<div class="abs" style="left:24pt;right:24pt;top:52pt">
<h2 class="hed" style="font-size:56pt">Foster.<br>Wat<span class="a">c</span>h.<br>Evangelize.</h2>
<div class="body" style="margin-top:12pt;font-size:9.2pt;max-width:320pt"><p>Growing a network of hundreds of providers is one job with three verbs. Each one has plays, and each play has a test for when it worked.</p></div>
<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:10pt;margin-top:16pt">
{col('Foster', AMBER, 'Grow providers from first launch to a dedicated partner.', ['Launch checklist and quality tests before day 0', 'Tiers that graduate on health, not just volume', 'Recruit hosts for popular models with only one or two'])}
{col('Watch', AMBER, 'See trouble before the traffic leaves.', ['A weekly scorecard every provider can read', 'Early Warning when rank or uptime slips', 'Hourly 429 maps sent with the demand curve'])}
{col('Evangelize', AMBER, 'Tell the story of getting better, not cheaper.', ['Spotlights for providers who hold the bar 30 days', 'No incentive ever paid for a price cut alone', 'Day-0 launch stories that bring developers in'])}
</div></div>
<div class="abs" style="left:24pt;right:24pt;bottom:44pt;border-top:.8pt solid var(--line);padding-top:12pt">
<p class="kick" style="color:var(--mute)">The test for the whole job</p>
<p class="hed" style="font-size:22pt;margin-top:6pt;line-height:1">More healthy providers, on more models,<br>every <span class="a">m</span>onth.</p></div></section>'''

def p7():
    calls = [('gpt-oss-120b', 'Google Vertex (global)', '1-day uptime 3.8%, status &minus;5'), ('gpt-oss-120b', 'SambaNova', '1-day uptime 72.6%'),
             ('gpt-oss-120b', 'SiliconFlow', '30-minute uptime 76.7%'), ('DeepSeek V3 0324', 'GMICloud', '1-day uptime 89.8%')]
    lst = ''.join(f'<div style="display:grid;grid-template-columns:8pt 1fr;gap:6pt;padding:4.5pt 0;border-top:.6pt solid #CFC9BC;font-size:8.2pt"><span style="width:6pt;height:6pt;border-radius:3pt;background:var(--red);margin-top:3pt"></span><span><b>{p}</b> on {m}: {s}</span></div>' for m, p, s in calls)
    return f'''<section class="pg light" id="p7">{strips('05 <i>/</i> field notes', 'dec 3, 2026', 'raise the floor', '07')}
<div class="abs" style="left:24pt;right:24pt;top:52pt">
<h2 class="hed" style="font-size:46pt">The plays<br>already have<br>tar<span class="a">g</span>ets.</h2>
<div style="height:170pt;margin-top:10pt">{price_strip(330, 170, light=True)}</div>
<p class="mute" style="font:6.2pt/1.4 'Mono',monospace;letter-spacing:.04em">EVERY ENDPOINT FOR THREE OPEN MODELS. BLENDED PRICE PER 1M TOKENS, 3 INPUT : 1 OUTPUT, LOG SCALE. RED = UPTIME UNDER 95% OR A NEGATIVE STATUS.</p>
<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8pt;margin-top:12pt">
<div class="tile"><div class="n">{N_EP}</div><div class="l">endpoints sampled</div></div>
<div class="tile"><div class="n" style="color:var(--red)">{N_EW}</div><div class="l">on Early Warning</div></div>
<div class="tile"><div class="n">{N_NOTOOL}</div><div class="l">no full tool calls</div></div>
<div class="tile"><div class="n">{DS_PROV}</div><div class="l">hosts on DeepSeek V3 0324</div></div>
</div>
<p class="kick" style="color:#9A6A00;margin-top:12pt">Who gets a call first</p>
<div style="margin-top:4pt">{lst}</div>
</div>
<p class="abs mute" style="left:24pt;bottom:30pt;font:5.8pt 'Mono',monospace;letter-spacing:.04em">SOURCE: OPENROUTER PUBLIC API, /MODELS/&#123;ID&#125;/ENDPOINTS, PULLED DEC 3, 2026</p>
</section>'''

def p8():
    return f'''<section class="pg" id="p8">{strips('1000x <i>/</i> field zine', 'vol. 01', 'raise the floor', '08')}
<div class="abs" style="left:-60pt;right:-60pt;top:-30pt;height:300pt;opacity:.35">{routing_star(600, 340, label=False, stroke=0.9, dense=2)}</div>
<div class="abs" style="left:24pt;right:24pt;top:250pt">
<h2 class="hed" style="font-size:44pt">Model labs push<br>the ceiling.<br>We raise the <span class="a">f</span>loor.</h2>
</div>
<div class="abs" style="left:24pt;right:24pt;bottom:48pt;display:grid;grid-template-columns:92pt 1fr;gap:14pt;align-items:end">
<div><div style="width:86pt;height:86pt;background:var(--paper);padding:6pt">{qr_svg(SITE, scale=3, dark=INK, light=PAPER).replace('<svg ', '<svg width="100%" height="100%" ', 1)}</div>
<p class="kick" style="margin-top:6pt;font-size:6pt">Scan: live agent,<br>dashboard, playbook</p></div>
<div style="font-size:8pt;line-height:1.5">
<p><b>Written and designed by David T Phung.</b> Architect by training, operator by practice. Built as a sample program for OpenRouter's Scaled Partner Development Manager, Provider Acceleration role.</p>
<p class="mute" style="margin-top:6pt">davidtphung@nlt143.energy &middot; github.com/davidtphung/openrouter-provider-dashboard</p>
<p class="mute" style="margin-top:6pt;font:5.8pt/1.4 'Mono',monospace;letter-spacing:.04em">INDEPENDENT WORK. NOT AFFILIATED WITH OR ENDORSED BY OPENROUTER. NUMBERS FROM OPENROUTER'S PUBLIC BLOG AND API, DEC 2026.</p>
</div></div></section>'''

PAGES = [p1, p2, p3, p4, p5, p6, p7, p8]

def poster():
    W, H = 24, 36  # inches, one-sheet
    star = routing_star(1200, 1200, stroke=1.6, dense=2.2)
    return f'''<section class="poster" style="width:{W}in;height:{H}in;position:relative;overflow:hidden;background:{INK};color:{PAPER};font-family:Inter,sans-serif">
<div style="position:absolute;inset:0;background:radial-gradient(ellipse at 50% 38%, #2a2210 0%, {INK} 55%)"></div>
<div style="position:absolute;left:1.2in;right:1.2in;top:1in;display:flex;justify-content:space-between;font:22pt 'Mono',monospace;letter-spacing:.3em;color:{MUTE}"><span>DAVID T PHUNG PRESENTS</span><span>A 1000x PICTURE</span></div>
<div style="position:absolute;left:-2in;right:-2in;top:2.4in;height:17in;opacity:.98">{star}</div>
<p style="position:absolute;left:1.2in;right:1.2in;top:19.4in;text-align:center;font:26pt/1.3 'Mono',monospace;letter-spacing:.25em;color:{AMBER}">EVERY ANSWER HAS A PRICE. SOMEBODY HAS TO KEEP IT HONEST.</p>
<h1 class="hed" style="position:absolute;left:.8in;right:.8in;top:20.5in;text-align:center;line-height:.9"><span style="font-size:300pt;display:block">RAISE THE</span><span style="font-size:430pt;display:block"><span class="a">F</span>LOOR.</span></h1>
<div style="position:absolute;left:1.6in;right:1.6in;bottom:2.9in;text-align:center;font:600 17pt/1.55 'Inter';letter-spacing:.12em;color:{MUTE};text-transform:uppercase">
<p>A Provider Acceleration picture &middot; Starring <span style="color:{PAPER}">Many Models</span> and <span style="color:{PAPER}">Many Providers</span></p>
<p>With Routing Cost, The 429, and The Utilization Trap &middot; Score by The Weekly Scorecard</p>
<p>Plays by Foster, Watch &amp; Evangelize &middot; Based on real OpenRouter data, December 3, 2026</p>
<p style="margin-top:.25in;font:22pt 'Mono',monospace;letter-spacing:.3em;color:{PAPER}">THE FUTURE HAS MANY MODELS. NOW SHOWING ON EVERY ONE OF THEM.</p></div>
<div style="position:absolute;left:1.2in;bottom:1in;display:flex;gap:.4in;align-items:center">
<div style="border:3pt solid {PAPER};padding:.12in .2in;font:700 30pt/1 'Mono',monospace;color:{PAPER}">P1</div>
<p style="font:15pt/1.35 'Mono',monospace;color:{MUTE};max-width:9in">PRIORITY ONE. CONTAINS STRONG OPINIONS ABOUT RELIABILITY, PRICE CUTS, AND THE COST OF WAITING.</p></div>
<div style="position:absolute;right:1.2in;bottom:1in;display:flex;gap:.3in;align-items:center">
<p style="font:13pt/1.4 'Mono',monospace;color:{MUTE};text-align:right;max-width:7in">INDEPENDENT WORK BY DAVID T PHUNG.<br>NOT AFFILIATED WITH OR ENDORSED BY OPENROUTER.</p>
<div style="width:1.5in;height:1.5in;background:{PAPER};padding:.1in">{qr_svg(SITE, scale=4, dark=INK, light=PAPER).replace('<svg ', '<svg width="100%" height="100%" ', 1)}</div></div>
</section>'''

def doc(body, page_css, embed=False, extra=''):
    return f'<!doctype html><html lang="en"><head><meta charset="utf-8"><title>RAISE THE FLOOR. A 1000x field zine</title><style>{font_face(embed)}\n{CSS}\n{page_css}\n{extra}</style></head><body>{body}</body></html>'

if __name__ == '__main__':
    out = os.path.join(HERE, 'out'); os.makedirs(out, exist_ok=True)
    pages = [f() for f in PAGES]
    open(os.path.join(out, 'pages.html'), 'w').write(doc(''.join(pages), '@page{size:5.5in 8.5in;margin:0}body{background:#333}.pg{page-break-after:always}'))
    open(os.path.join(out, 'poster.html'), 'w').write(doc(poster(), '@page{size:24in 36in;margin:0}'))
    json.dump([p.split('id="')[1].split('"')[0] for p in pages], open(os.path.join(out, 'pages.json'), 'w'))
    print('ok', len(pages), 'pages')

def reader():
    pages = [f() for f in PAGES]
    views = [[0], [1, 2], [3, 4], [5, 6], [7]]
    labels = ['Cover', '2–3', '4–5', '6–7', 'Back', 'Poster']
    spreads = ''.join(f'<div class="view" data-i="{i}"><div class="spread">{"".join(pages[k] for k in v)}</div></div>' for i, v in enumerate(views))
    spreads += f'<div class="view" data-i="5"><div class="spread poster-wrap">{poster()}</div></div>'
    nav = ''.join(f'<button data-go="{i}">{l}</button>' for i, l in enumerate(labels))
    extra = """
html,body{margin:0;height:100%;background:#050506;color:#F1EDE4;font-family:Inter,sans-serif}
.bar{position:fixed;left:0;right:0;top:0;height:52px;display:flex;align-items:center;gap:10px;padding:0 16px;background:#0B0C0E;border-bottom:1px solid #2A2D33;z-index:5;font:12px 'Mono',monospace;letter-spacing:.08em}
.bar .t{color:#FFB000;margin-right:auto;white-space:nowrap}
.bar button,.bar a{background:none;border:1px solid #2A2D33;color:#C9CCD2;padding:6px 10px;border-radius:6px;font:inherit;cursor:pointer;text-decoration:none;white-space:nowrap}
.bar button.on{background:#FFB000;color:#0B0C0E;border-color:#FFB000}
.stage{position:fixed;inset:52px 0 0 0;display:flex;align-items:center;justify-content:center;overflow:hidden}
.view{display:none}.view.on{display:block}
.spread{display:flex;box-shadow:0 30px 80px rgba(0,0,0,.6);transform-origin:center center}
.spread .pg+.pg{box-shadow:inset 10px 0 18px -12px rgba(0,0,0,.5)}
.arrow{position:fixed;top:50%;transform:translateY(-50%);z-index:6;background:rgba(11,12,14,.7);border:1px solid #2A2D33;color:#F1EDE4;width:44px;height:64px;border-radius:8px;font-size:22px;cursor:pointer}
.arrow.l{left:12px}.arrow.r{right:12px}
.hint{position:fixed;bottom:10px;left:0;right:0;text-align:center;font:11px 'Mono',monospace;color:#8E939C;letter-spacing:.1em}
@media (max-width:700px){.bar .dl{display:none}.bar{overflow-x:auto}}
"""
    js = """<script>
const views=[...document.querySelectorAll('.view')],btns=[...document.querySelectorAll('[data-go]')];let cur=0;
function fit(){const v=views[cur],s=v.querySelector('.spread');s.style.transform='none';const r=s.getBoundingClientRect(),st=document.querySelector('.stage').getBoundingClientRect();const k=Math.min((st.width-110)/r.width,(st.height-50)/r.height);s.style.transform='scale('+k+')';}
function go(i){cur=(i+views.length)%views.length;views.forEach((v,j)=>v.classList.toggle('on',j===cur));btns.forEach((b,j)=>b.classList.toggle('on',j===cur));fit();history.replaceState(null,'','#'+cur);}
btns.forEach(b=>b.onclick=()=>go(+b.dataset.go));document.querySelector('.l').onclick=()=>go(cur-1);document.querySelector('.r').onclick=()=>go(cur+1);
addEventListener('keydown',e=>{if(e.key==='ArrowRight')go(cur+1);if(e.key==='ArrowLeft')go(cur-1);});addEventListener('resize',fit);
let x0=null;addEventListener('touchstart',e=>x0=e.touches[0].clientX);addEventListener('touchend',e=>{if(x0==null)return;const dx=e.changedTouches[0].clientX-x0;if(Math.abs(dx)>40)go(cur+(dx<0?1:-1));x0=null;});
go(parseInt(location.hash.slice(1))||0);
</script>"""
    body = f'''<div class="bar"><span class="t">RAISE THE FLOOR. &middot; 1000x FIELD ZINE VOL. 01</span>{nav}
<a class="dl" href="RAISE_THE_FLOOR_zine_saddle_stitch_letter.pdf">Print (letter)</a><a class="dl" href="RAISE_THE_FLOOR_zine_saddle_stitch_press.pdf">Print (press)</a><a class="dl" href="RAISE_THE_FLOOR_poster_24x36.pdf">Poster PDF</a></div>
<button class="arrow l" aria-label="Previous">&#8249;</button><button class="arrow r" aria-label="Next">&#8250;</button>
<div class="stage">{spreads}</div><p class="hint">ARROW KEYS OR SWIPE TO TURN PAGES</p>{js}'''
    return doc(body, '', embed=True, extra=extra)

if __name__ == '__main__' and 'reader' in sys.argv:
    os.makedirs(os.path.join(HERE, 'web'), exist_ok=True)
    open(os.path.join(HERE, 'web', 'index.html'), 'w').write(reader())
    print('reader ok')
