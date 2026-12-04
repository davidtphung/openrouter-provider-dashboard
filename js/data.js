// Data layer: LIVE from OpenRouter public API (CORS is open: access-control-allow-origin: *) or frozen SAMPLE snapshot.
// Both paths normalize to the same compact shape (see tools/make_sample.py). Nulls stay null. Nothing is filled in.
const API = 'https://openrouter.ai/api/v1';
const num = (x) => { const v = parseFloat(x); return Number.isFinite(v) ? v : null; };

export async function loadSample() {
  const r = await fetch('data/sample-snapshot.json', { cache: 'no-cache' });
  if (!r.ok) throw new Error('sample snapshot HTTP ' + r.status);
  const s = await r.json();
  return {
    mode: 'sample', label: s.pulled_at_label, refMs: Date.parse(s.pulled_at_iso),
    models: s.models, endpoints: s.endpoints, providers: s.providers, rankings: s.rankings,
    stats: { requests: 0, failed: 0, ms: 0 },
  };
}

async function getJson(url, tries = 2) {
  let lastErr;
  for (let i = 0; i < tries; i++) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 25000);
    try {
      const r = await fetch(url, { signal: ctl.signal });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.json();
    } catch (e) { lastErr = e; await new Promise((res) => setTimeout(res, 400 * (i + 1))); }
    finally { clearTimeout(t); }
  }
  throw lastErr;
}

export async function loadLive(onProgress, sampleRankings) {
  const t0 = performance.now();
  let requests = 0, failed = 0;
  const [mj, pj] = await Promise.all([getJson(API + '/models'), getJson(API + '/providers')]);
  requests += 2;
  const models = mj.data.map((m) => ({
    id: m.id, slug: m.canonical_slug, name: m.name, created: m.created, ow: !!m.is_open_weight, ctx: m.context_length,
    mod: m.architecture && m.architecture.modality, p: num(m.pricing && m.pricing.prompt), c: num(m.pricing && m.pricing.completion),
  }));
  const providers = pj.data.map((p) => ({ name: p.name, slug: p.slug, hq: p.headquarters, dc: p.datacenters || [] }));
  const endpoints = {};
  let done = 0, idx = 0;
  const total = models.length;
  async function worker() {
    while (idx < total) {
      const m = models[idx++];
      try {
        const j = await getJson(API + '/models/' + m.id + '/endpoints');
        requests++;
        endpoints[m.id] = (j.data.endpoints || []).map((e) => {
          const pr = e.pricing || {}; const sp = e.supported_parameters || [];
          return {
            prov: e.provider_name, tag: e.tag, p: num(pr.prompt), c: num(pr.completion), cr: num(pr.input_cache_read), disc: num(pr.discount),
            u1d: e.uptime_last_1d ?? null, u30: e.uptime_last_30m ?? null, u5: e.uptime_last_5m ?? null,
            lat: e.latency_last_30m ?? null, thr: e.throughput_last_30m ?? null, q: e.quantization, impl: !!e.supports_implicit_caching,
            tools: sp.includes('tools'), ctx: e.context_length, st: e.status,
          };
        });
      } catch (e) { failed++; requests++; endpoints[m.id] = null; }
      done++; onProgress && onProgress(done, total);
    }
  }
  await Promise.all(Array.from({ length: 10 }, worker));
  if (failed > total * 0.25) throw new Error(failed + ' of ' + total + ' endpoint requests failed');
  const now = Date.now();
  return {
    mode: 'live', label: null, refMs: now, fetchedMs: now, models, endpoints, providers,
    rankings: sampleRankings, // rankings.md has no CORS header, so the top-10 list stays frozen even in live mode
    stats: { requests, failed, ms: Math.round(performance.now() - t0) },
  };
}

// Crawled usage data (GitHub Actions, server side). Raw GitHub first because it updates minutes after a crawl and has CORS open.
const RAW = 'https://raw.githubusercontent.com/davidtphung/openrouter-provider-dashboard/main/';
async function firstOk(path) {
  for (const base of [RAW, '']) {
    try { const r = await fetch(base + path, { cache: 'no-cache' }); if (r.ok) { const j = await r.json(); j._src = base ? 'github raw' : 'same origin'; return j; } } catch (e) { /* try next */ }
  }
  return null;
}
export const loadUsage = () => firstOk('data/latest-usage.json');
export async function loadHistory() {
  const idx = await firstOk('data/history/index.json');
  return idx ? idx.snapshots || [] : [];
}
export async function loadSnapshot(file) { return firstOk('data/history/' + file); }
