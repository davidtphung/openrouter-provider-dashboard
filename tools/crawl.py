#!/usr/bin/env python3
"""Server-side crawler for OpenRouter public data. Stdlib only, so it runs on a stock GitHub Actions runner.

Pulls (no API key, no login):
  /api/v1/models, /api/v1/providers, /api/v1/models/{id}/endpoints
  /rankings (HTML): the page ships its data as dehydrated query state: weekly model tokens with week over week change,
                   per-model performance (request count, p50 latency and throughput, provider count), top apps
                   (day, week, month) and task spend by category
  /rankings.md: top 10 weekly tokens, kept as a cross-check
Writes:
  data/latest-usage.json            newest snapshot
  data/history/<UTC stamp>.json     dated copy
  data/history/index.json           list of snapshots, newest last
Nothing is estimated. A dataset that fails to parse is recorded in parse_errors and left empty.
"""
import json, re, sys, time, os, datetime, urllib.request, concurrent.futures as cf

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
API = 'https://openrouter.ai/api/v1'
UA = {'User-Agent': 'provider-acceleration-dashboard-crawler/1.0 (+https://github.com/davidtphung/openrouter-provider-dashboard)'}

def get(url, tries=3, timeout=40):
    last = None
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers=UA)
            return urllib.request.urlopen(req, timeout=timeout).read().decode('utf-8')
        except Exception as e:
            last = e; time.sleep(1.5 * (i + 1))
    raise last

def get_json(url): return json.loads(get(url))

def parse_rankings(html, errors):
    parts = [json.loads(m.group(1)) for m in re.finditer(r'self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)', html)]
    txt = ''.join(parts); dec = json.JSONDecoder(); found = {}
    for m in re.finditer(r'\{"dehydratedAt":\d+,"state":\{"data":', txt):
        try: data, end = dec.raw_decode(txt, m.end())
        except Exception as e: errors.append('rankings decode: %s' % e); continue
        qk = re.search(r'"queryKey":(\[.*?\]),"queryHash"', txt[end:end + 800])
        if qk: found[qk.group(1)] = data
    out = {}
    wk = next((v for k, v in found.items() if '"models"' in k and '"week"' in k), None)
    if wk:
        out['models_week'] = [{'date': r['date'], 'permaslug': r['model_permaslug'], 'variant': r.get('variant'),
                               'tokens': r['total_prompt_tokens'] + r['total_completion_tokens'], 'prompt': r['total_prompt_tokens'],
                               'completion': r['total_completion_tokens'], 'requests': r.get('count'), 'tool_calls': r.get('total_tool_calls'),
                               'wow_change': r.get('change')} for r in wk]
    else: errors.append('rankings: models week query not found')
    perf = found.get('["rankings","performance"]')
    if perf:
        out['performance'] = [{k: p.get(k) for k in ('slug', 'name', 'author', 'request_count', 'p50_latency', 'p50_throughput', 'best_latency_provider',
                                                      'best_latency_price', 'best_throughput_provider', 'best_throughput_price', 'provider_count')} for p in perf]
    else: errors.append('rankings: performance query not found')
    apps = found.get('["rankings","apps"]')
    if apps:
        out['apps'] = {w: [{'slug': a['app'].get('slug'), 'title': a['app'].get('title'), 'categories': a['app'].get('categories'),
                            'tokens': int(a['total_tokens']), 'requests': a.get('total_requests'), 'rank': a.get('rank')} for a in apps.get(w, [])]
                       for w in ('day', 'week', 'month')}
    else: errors.append('rankings: apps query not found')
    ts = found.get('["rankings","taskSpend"]')
    if ts:
        out['task_spend'] = {'window_days': ts['spend'].get('windowDays'),
                             'macro_spend': ts['spend'].get('macroCategories'), 'macro_tokens': ts['tokens'].get('macroCategories'),
                             'tasks': [{'tag': t['tag'], 'macro': t['macroCategory'], 'spend_share': t.get('spendShareOfTotal'),
                                        'top_models': (t.get('models') or [])[:5]} for t in ts['spend'].get('tasks', [])]}
    else: errors.append('rankings: taskSpend query not found')
    return out

def parse_rankings_md(md):
    rows = []
    for ln in md.replace('\\(', '(').replace('\\)', ')').splitlines():
        m = re.match(r'\d+\. \[(.+?)\]\(https://openrouter.ai/([^)]+?)\) \S+ ([\d.]+)([TB]) tokens/week', ln)
        if m: rows.append({'id': m.group(2), 'name': m.group(1), 'tokens': int(float(m.group(3)) * (1e12 if m.group(4) == 'T' else 1e9))})
    return rows

def main():
    errors = []; t0 = time.time()
    now = datetime.datetime.now(datetime.timezone.utc)
    models = get_json(API + '/models')['data']
    providers = get_json(API + '/providers')['data']
    by_model = {}; prov_eps = {}
    def one(m):
        try: return m['id'], get_json(API + '/models/%s/endpoints' % m['id'])['data']['endpoints']
        except Exception as e: return m['id'], None
    with cf.ThreadPoolExecutor(8) as ex:
        for mid, eps in ex.map(one, models):
            if eps is None: by_model[mid] = None; continue
            by_model[mid] = len(eps)
            for e in eps: prov_eps[e['provider_name']] = prov_eps.get(e['provider_name'], 0) + 1
    failed = sum(1 for v in by_model.values() if v is None)
    if failed: errors.append('%d endpoint requests failed' % failed)
    usage = {}
    try: usage = parse_rankings(get('https://openrouter.ai/rankings'), errors)
    except Exception as e: errors.append('rankings fetch: %s' % e)
    try: usage['rankings_md_top10'] = parse_rankings_md(get('https://openrouter.ai/rankings.md'))
    except Exception as e: errors.append('rankings.md: %s' % e)
    usage_date = (usage.get('models_week') or [{}])[0].get('date')
    snap = {
        'schema': 1, 'fetched_at': now.strftime('%Y-%m-%dT%H:%M:%SZ'), 'usage_as_of': usage_date,
        'sources': ['https://openrouter.ai/api/v1/models', 'https://openrouter.ai/api/v1/providers', 'https://openrouter.ai/api/v1/models/{id}/endpoints',
                    'https://openrouter.ai/rankings', 'https://openrouter.ai/rankings.md'],
        'supply': {'models': len(models), 'providers_listed': len(providers), 'providers_live': len(prov_eps),
                   'endpoints': sum(v for v in by_model.values() if v), 'endpoints_per_model': by_model,
                   'endpoints_per_provider': prov_eps},
        'usage': usage, 'parse_errors': errors, 'crawl_seconds': round(time.time() - t0, 1),
    }
    data = os.path.join(ROOT, 'data'); hist = os.path.join(data, 'history'); os.makedirs(hist, exist_ok=True)
    stamp = now.strftime('%Y-%m-%dT%H%MZ')
    for path in (os.path.join(data, 'latest-usage.json'), os.path.join(hist, stamp + '.json')):
        json.dump(snap, open(path, 'w'), separators=(',', ':'))
    # index + prune: keep everything under 48h, then one per UTC day for 60 days
    files = sorted(f for f in os.listdir(hist) if re.match(r'\d{4}-\d\d-\d\dT\d{4}Z\.json$', f))
    keep, seen = [], set()
    for f in reversed(files):
        ts = datetime.datetime.strptime(f[:-5], '%Y-%m-%dT%H%MZ').replace(tzinfo=datetime.timezone.utc)
        age = (now - ts).total_seconds() / 3600; day = f[:10]
        if age <= 48 or (age <= 24 * 60 and day not in seen): keep.append(f)
        seen.add(day)
    for f in set(files) - set(keep): os.remove(os.path.join(hist, f))
    idx = []
    for f in sorted(keep):
        try: d = json.load(open(os.path.join(hist, f))); idx.append({'file': f, 'fetched_at': d['fetched_at'], 'usage_as_of': d.get('usage_as_of')})
        except Exception: pass
    json.dump({'snapshots': idx}, open(os.path.join(hist, 'index.json'), 'w'), indent=1)
    print('snapshot', stamp, 'models', len(models), 'perf rows', len(usage.get('performance', [])), 'week rows', len(usage.get('models_week', [])),
          'apps', {k: len(v) for k, v in usage.get('apps', {}).items()}, 'errors', errors, 'snapshots kept', len(idx))
    if not usage.get('models_week') and not usage.get('performance'):
        print('rankings data missing', file=sys.stderr); sys.exit(1)

if __name__ == '__main__': main()
