"""Builds data/sample-snapshot.json from the raw pulls in ../../data (pull_endpoints.py output).
Run from the dashboard folder:  python3 tools/make_sample.py [rankings.md]
Keeps only fields the dashboard reads. No values are filled in: nulls stay null."""
import json, sys, re, datetime, os
raw = os.path.join(os.path.dirname(__file__), '..', '..', 'data')
M = json.load(open(os.path.join(raw, 'models.json')))['data']
E = json.load(open(os.path.join(raw, 'endpoints.json')))
P = json.load(open(os.path.join(raw, 'providers.json')))['data']
def f(x):
    try: return float(x)
    except Exception: return None
models = [{'id': m['id'], 'slug': m.get('canonical_slug'), 'name': m['name'], 'created': m['created'], 'ow': bool(m.get('is_open_weight')),
           'ctx': m.get('context_length'), 'mod': (m.get('architecture') or {}).get('modality'),
           'p': f((m.get('pricing') or {}).get('prompt')), 'c': f((m.get('pricing') or {}).get('completion'))} for m in M]
eps = {}
for mid, d in E['data'].items():
    if d is None: eps[mid] = None; continue
    out = []
    for e in d['endpoints']:
        pr = e.get('pricing') or {}
        sp = e.get('supported_parameters') or []
        out.append({'prov': e['provider_name'], 'tag': e.get('tag'), 'p': f(pr.get('prompt')), 'c': f(pr.get('completion')),
                    'cr': f(pr.get('input_cache_read')), 'disc': f(pr.get('discount')), 'u1d': e.get('uptime_last_1d'),
                    'u30': e.get('uptime_last_30m'), 'u5': e.get('uptime_last_5m'), 'lat': e.get('latency_last_30m'),
                    'thr': e.get('throughput_last_30m'), 'q': e.get('quantization'), 'impl': bool(e.get('supports_implicit_caching')),
                    'tools': 'tools' in sp, 'ctx': e.get('context_length'), 'st': e.get('status')})
    eps[mid] = out
provs = [{'name': p['name'], 'slug': p['slug'], 'hq': p.get('headquarters'), 'dc': p.get('datacenters') or []} for p in P]
rank = None
if len(sys.argv) > 1:
    rows = []
    for ln in open(sys.argv[1]):
        m = re.match(r'\d+\. \[(.+?)\]\(https://openrouter.ai/([^)]+?)\) . ([\d.]+)T tokens/week', ln.replace('\\(', '(').replace('\\)', ')'))
        if m: rows.append({'id': m.group(2), 'name': m.group(1), 'tokens_T': float(m.group(3))})
    rank = {'source': 'https://openrouter.ai/rankings.md', 'note': 'top 10 weekly tokens, frozen, not CORS readable', 'rows': rows}
pulled = E['pulled_at']  # '2026-12-03 17:28 PST'
snap = {'pulled_at_label': pulled + ' (America/Los_Angeles)', 'pulled_at_iso': '2026-12-04T01:28:00Z',
        'models': models, 'endpoints': eps, 'providers': provs, 'rankings': rank}
json.dump(snap, open(os.path.join(os.path.dirname(__file__), '..', 'data', 'sample-snapshot.json'), 'w'), separators=(',', ':'))
print(len(models), sum(1 for v in eps.values() if v), len(provs), rank and len(rank['rows']))
