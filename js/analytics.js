// Analytics. Anything not published by OpenRouter is EXAMPLE logic (labeled in the UI). Null stays null (GAP).
export const median = (a) => {
  const b = a.filter((x) => x != null && !Number.isNaN(x)).sort((x, y) => x - y);
  if (!b.length) return null; const m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2;
};
export const mean = (a) => { const b = a.filter((x) => x != null); return b.length ? b.reduce((s, x) => s + x, 0) / b.length : null; };
// blended $/M tokens at a 3:1 input:output ratio. My blend, not OpenRouter's.
export const blend = (p, c) => (p == null || c == null ? null : ((3 * p + c) / 4) * 1e6);

export const DEFAULT_CFG = { launchMax: 3, scaleMin: 25, gradMin: 60, gradUptime: 98, uptimeFloor: 95 };

export function compute(ds, cfg = DEFAULT_CFG, usage = null) {
  // join crawled rankings data (weekly tokens, week over week change, request counts, p50 speed) to models by canonical slug
  const slugIdx = new Map();
  for (const m of ds.models) { if (!m.slug) continue; const e = slugIdx.get(m.slug) || {}; if (m.id.endsWith(':free')) e.free = m.id; else if (!m.id.includes(':')) e.base = m.id; else e.other = e.other || m.id; slugIdx.set(m.slug, e); }
  const resolve = (slug, variant) => { const e = slugIdx.get(slug); if (!e) return null; return variant === 'free' ? e.free || null : e.base || e.other || e.free || null; };
  const U = (usage && usage.usage) || {};
  const wkById = new Map(), perfById = new Map(), unmatchedWeek = [];
  for (const r of U.models_week || []) { const id = resolve(r.permaslug, r.variant); if (id) wkById.set(id, r); else unmatchedWeek.push(r); }
  for (const r of U.performance || []) { const id = resolve(r.slug, 'standard'); if (id && !perfById.has(id)) perfById.set(id, r); }
  const rankById = new Map();
  const provMeta = new Map(ds.providers.map((p) => [p.name, p]));
  const models = [], provMap = new Map(), flags = [], allEps = [];

  for (const m of ds.models) {
    const eps = ds.endpoints[m.id];
    const row = {
      id: m.id, name: m.name, author: m.id.split('/')[0], created: m.created, ow: m.ow, mod: m.mod, ctx: m.ctx,
      ageDays: Math.max(0, (ds.refMs / 1000 - m.created) / 86400), blend: blend(m.p, m.c),
      unknown: eps == null, n: eps ? eps.length : null, eps: [], rank: null, wk: wkById.get(m.id) || null, perf: perfById.get(m.id) || null,
    };
    row.tokens = row.wk ? row.wk.tokens : null; row.wow = row.wk ? row.wk.wow_change : null; row.req = row.perf ? row.perf.request_count : null;
    if (eps) {
      const priced = eps.map((e) => blend(e.p, e.c)).filter((b) => b != null && b > 0);
      row.medBlend = priced.length >= 3 ? median(priced) : null;
      row.minBlend = priced.length ? Math.min(...priced) : null; row.maxBlend = priced.length ? Math.max(...priced) : null;
      row.spread = priced.length >= 3 ? row.maxBlend / row.minBlend : null;
      row.medP = median(eps.map((e) => e.p).filter((x) => x > 0)); row.medC = median(eps.map((e) => e.c).filter((x) => x > 0));
      row.medUp = median(eps.map((e) => e.u1d));
      row.cacheShare = eps.length ? eps.filter((e) => e.cr != null).length / eps.length : 0;
      row.provs = [...new Set(eps.map((e) => e.prov))].sort();
      for (const e of eps) {
        const b = blend(e.p, e.c);
        const x = { ...e, model: row, blend: b, ratio: row.medBlend && b > 0 ? b / row.medBlend : null, flags: [] };
        row.eps.push(x); allEps.push(x);
        // risk flags. Uptime bands 95 / 80 are CONFIRMED in OpenRouter's provider integration doc. The others are EXAMPLE heuristics.
        if (x.u1d != null && x.u1d < 80) x.flags.push({ key: 'fallback', sev: 3, label: 'Uptime 1d under 80% (fallback band)', detail: x.u1d.toFixed(1) + '% 1d' });
        else if (x.u1d != null && x.u1d < 95) x.flags.push({ key: 'degraded', sev: 2, label: 'Uptime 1d 80 to 94% (degraded band)', detail: x.u1d.toFixed(1) + '% 1d' });
        if (x.u30 != null && x.u30 < 95 && !(x.u1d != null && x.u1d < 95)) x.flags.push({ key: 'dip', sev: 2, label: 'Recent dip: 30m uptime under 95%', detail: x.u30.toFixed(1) + '% 30m vs ' + (x.u1d == null ? 'n/a' : x.u1d.toFixed(1)) + '% 1d' });
        if (x.st != null && x.st !== 0) x.flags.push({ key: 'status', sev: 2, label: 'Endpoint status code not 0 (meaning not documented in the API: GAP)', detail: 'status ' + x.st });
        if (eps.length >= 5 && row.medP && row.medC && x.p != null && x.c != null && x.p > 0 && x.p <= 0.5 * row.medP && x.c > row.medC)
          x.flags.push({ key: 'cocktail', sev: 1, label: 'Price cocktail (EXAMPLE rule): input at or under half the median, output above median', detail: 'in $' + (x.p * 1e6).toFixed(3) + '/M vs ' + (row.medP * 1e6).toFixed(3) + ', out $' + (x.c * 1e6).toFixed(3) + '/M vs ' + (row.medC * 1e6).toFixed(3) });
        if (eps.length >= 3 && row.cacheShare >= 0.5 && x.cr == null) x.flags.push({ key: 'nocache', sev: 1, label: 'No cache read price while most peers publish one', detail: Math.round(row.cacheShare * 100) + '% of peers do' });
      }
    }
    models.push(row);
  }
  for (const m of models) if (m.eps.length === 1 && m.ow) m.eps[0].sole = true;

  for (const x of allEps) {
    let p = provMap.get(x.prov);
    if (!p) { const meta = provMeta.get(x.prov) || {}; p = { name: x.prov, hq: meta.hq || null, dc: meta.dc || [], eps: [], models: new Set() }; provMap.set(x.prov, p); }
    p.eps.push(x); p.models.add(x.model.id);
    for (const f of x.flags) flags.push({ prov: x.prov, model: x.model, ep: x, ...f });
  }
  const providers = [...provMap.values()].map((p) => {
    const ow = new Set(p.eps.filter((e) => e.model.ow).map((e) => e.model.id));
    const up = p.eps.map((e) => e.u1d).filter((u) => u != null);
    const lat = p.eps.map((e) => e.lat).filter((u) => u != null); const thr = p.eps.map((e) => e.thr).filter((u) => u != null);
    const out = {
      name: p.name, hq: p.hq, dc: p.dc, endpoints: p.eps.length, models: p.models.size, owModels: ow.size,
      sole: p.eps.filter((e) => e.sole).length, priceIdx: median(p.eps.map((e) => e.ratio)),
      priceN: p.eps.filter((e) => e.ratio != null).length, upMean: mean(up), upMin: up.length ? Math.min(...up) : null,
      cachePct: p.eps.filter((e) => e.cr != null).length / p.eps.length, implPct: p.eps.filter((e) => e.impl).length / p.eps.length,
      toolsPct: p.eps.filter((e) => e.tools).length / p.eps.length,
      ttft: lat.length ? median(lat) : null, thr: thr.length ? median(thr) : null,
      flagsHigh: p.eps.reduce((s, e) => s + e.flags.filter((f) => f.sev === 3).length, 0),
      flagsMed: p.eps.reduce((s, e) => s + e.flags.filter((f) => f.sev === 2).length, 0),
      flagsInfo: p.eps.reduce((s, e) => s + e.flags.filter((f) => f.sev === 1).length, 0),
      epList: p.eps,
    };
    return out;
  });
  assignTiers(providers, cfg);
  // speed leaders from the rankings performance table (model level p50 speed is public there, endpoint level is null in the API)
  for (const p of providers) { p.fastLat = 0; p.fastThr = 0; }
  const pm = new Map(providers.map((p) => [p.name, p]));
  for (const r of U.performance || []) { const a = pm.get(r.best_latency_provider); if (a) a.fastLat++; const b = pm.get(r.best_throughput_provider); if (b) b.fastThr++; }
  return { models, providers, flags, allEps, rankById, usage: usage, unmatchedWeek, perfById, wkById };
}

// EXAMPLE tier logic. OpenRouter does not publish tiers. Revenue and paid tokens (the real graduation inputs) are GAP,
// so this uses public footprint and health only, mirroring the entry and graduation criteria in the playbook section 6.
export function assignTiers(providers, cfg) {
  for (const p of providers) {
    p.watch = p.upMean != null && p.upMean < cfg.uptimeFloor;
    if (p.endpoints >= cfg.gradMin && p.upMean != null && p.upMean >= cfg.gradUptime && p.flagsHigh === 0 && !p.watch) p.tier = 'Graduate-eligible';
    else if (p.endpoints >= cfg.scaleMin) p.tier = 'Scale';
    else if (p.endpoints > cfg.launchMax) p.tier = 'Grow';
    else p.tier = 'Launch';
  }
}
