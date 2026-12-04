// Growth and overlooked tab. Real numbers come from the crawled rankings data (GitHub Actions). Derived columns and scores are labeled.
import { esc, GAP, EX, fmtInt, fmtPct, fmtTok, fmtChg, fmtDate, fmtTime, mountTable, resetCharts, hbars } from './ui.js';
import { median } from './analytics.js';

const OR = 'https://openrouter.ai/';
const kpi = (label, val, sub, tone = '') => `<div class="kpi ${tone}"><div class="kl">${label}</div><div class="kv">${val}</div>${sub ? `<div class="ks">${sub}</div>` : ''}</div>`;
const mlink = (id, name) => (id ? `<a href="${OR}${esc(id)}" target="_blank" rel="noopener">${esc(name)}</a><span class="sub">${esc(id)}</span>` : `${esc(name)}<span class="sub">not in the models API</span>`);
const nameOf = (slug) => slug.split('/').slice(1).join('/').replace(/-\d{8}$/, '');
const modOut = (mod) => ((mod || '').split('->')[1] || 'unknown').trim();

export function growthView(S, openModel) {
  const a = S.a, u = S.usage, view = document.getElementById('view');
  resetCharts();
  if (!u) { view.innerHTML = `<div class="lead"><h2>Growth and overlooked</h2><p>No crawled usage file could be loaded (data/latest-usage.json). Usage, growth and demand columns are ${GAP} until the crawler has run once.</p></div>`; return; }
  const U = u.usage || {};
  const week = (U.models_week || []).map((r) => {
    const id = a.wkById ? [...a.wkById.entries()].find(([, v]) => v === r) : null;
    const m = id ? a.models.find((x) => x.id === id[0]) : null;
    const prior = r.wow_change != null && r.wow_change > -1 ? r.tokens / (1 + r.wow_change) : null;
    return { ...r, id: m ? m.id : null, m, name: m ? m.name : nameOf(r.permaslug), author: r.permaslug.split('/')[0], prior, added: prior != null ? r.tokens - prior : null };
  });
  // snapshot-to-snapshot (history) baseline
  const hist = S.hist || [], base = S.baseline;
  const nSnap = hist.length;
  const baseMap = new Map(); if (base) for (const r of (base.usage.models_week || [])) baseMap.set(r.permaslug + '|' + r.variant, r.tokens);
  const spanH = base ? (Date.parse(u.fetched_at) - Date.parse(base.fetched_at)) / 36e5 : null;
  week.forEach((w) => { const b = baseMap.get(w.permaslug + '|' + w.variant); w.snapChg = b ? w.tokens / b - 1 : null; });

  const totalTok = week.reduce((s, w) => s + w.tokens, 0);
  const growers = week.filter((w) => w.wow_change != null && w.wow_change > 0).sort((x, y) => y.wow_change - x.wow_change);
  const perfRows = [...(a.perfById || new Map()).entries()].map(([id, p]) => ({ id, p, m: a.models.find((x) => x.id === id) })).filter((r) => r.m);
  const medReq = median(perfRows.map((r) => r.p.request_count));

  const authors = {};
  week.forEach((w) => { const o = authors[w.author] || (authors[w.author] = { author: w.author, tokens: 0, prior: 0, n: 0, priorN: 0 }); o.tokens += w.tokens; o.n++; if (w.prior != null) { o.prior += w.prior; o.priorN++; } else o.prior += w.tokens; });
  const authorRows = Object.values(authors).map((o) => ({ ...o, chg: o.prior ? o.tokens / o.prior - 1 : null, added: o.tokens - o.prior }));

  view.innerHTML = `
  <div class="lead"><h2>Growth and overlooked</h2>
  <p>Where usage is growing and where demand has too few providers. Token and request numbers are published by OpenRouter on the rankings page and crawled server side. Nothing here is estimated. Anything I derived or scored is labeled.</p></div>
  <div class="kpis">
    ${kpi('Usage data crawled', `<span class="sm">${esc(fmtTime(Date.parse(u.fetched_at)))}</span>`, `by GitHub Actions, read via ${esc(u._src || 'file')}. Rankings as of ${esc((u.usage_as_of || '').slice(0, 10))}`)}
    ${kpi('Snapshots in history', fmtInt(nSnap), nSnap < 2 ? 'Snapshot-to-snapshot growth stays ' + GAP + ' until there are 2 or more' : `Comparing latest with the oldest (${spanH.toFixed(1)} hours apart)`, nSnap < 2 ? '' : 'hot')}
    ${kpi('Top 20 models, weekly tokens', fmtTok(totalTok), `${growers.length} of ${week.length} grew week over week (published change)`)}
    ${kpi('Overlooked candidates (EXAMPLE rule)', fmtInt(perfRows.filter((r) => r.p.request_count >= medReq && r.p.provider_count <= 3).length), 'Above median requests and 3 or fewer providers')}
  </div>
  ${(u.parse_errors || []).length ? `<div class="banner warn">The crawler recorded parse problems: ${esc(u.parse_errors.join('; '))}. Affected tables show ${GAP}.</div>` : ''}

  <h3 class="sec">A. Growing usage</h3>
  <section class="card"><h3>Top 20 models by weekly tokens, with the week over week change OpenRouter publishes</h3>
    <p class="cap">Prior week is derived: tokens divided by (1 + published change). The snapshot column compares the latest crawl with the oldest one kept. ${nSnap < 2 ? 'Only ' + nSnap + ' snapshot exists so far, so it is ' + GAP + ' for now.' : ''}</p><div id="t-wk"></div></section>
  <div class="grid2">
    <section class="card"><h3>Authors in the top 20, tokens added vs prior week</h3><p class="cap">Sum over each author's top 20 models only. Derived from the published change.</p><div id="c-auth"></div><div id="t-auth"></div></section>
    <section class="card"><h3>Task categories by share of 30 day spend</h3><p class="cap">Published by OpenRouter. Growth by category needs two snapshots a week or more apart: ${GAP} until history builds.</p><div id="t-cat"></div></section>
  </div>
  <section class="card"><h3>Top apps this week</h3><p class="cap">Pace is derived by me: the app's weekly tokens per day against its 30 day tokens per day, for apps in both top 20 lists. Above 0% means this week ran faster than its month.</p><div id="t-app"></div></section>

  <h3 class="sec">B. Overlooked</h3>
  <section class="card"><h3>Demand per provider ${EX}</h3>
    <p class="cap">From OpenRouter's rankings performance table (${perfRows.length} models). Request count window is not stated by OpenRouter: ${GAP}. Requests per provider is my division. The flag marks models at or above the median request count with 3 or fewer providers. Speed columns are OpenRouter's p50 values.</p><div id="t-over"></div></section>
  <div class="grid2">
    <section class="card"><h3>Recent open-weight launches still at 1 provider</h3><p class="cap">Created in the last 60 days. Demand shows only where the performance table covers the model.</p><div id="t-new"></div></section>
    <section class="card"><h3>Thin supply by output modality</h3><p class="cap">From the models API. Demand by modality is not published per model: ${GAP}.</p><div id="t-mod"></div></section>
  </div>`;

  // A1
  mountTable(document.getElementById('t-wk'), { rows: week, sortKey: 'tok', limit: 20, search: false, cols: [
    { key: 'name', label: 'Model', get: (w) => w.name, fmt: (w) => mlink(w.id, w.name) },
    { key: 'auth', label: 'Author', get: (w) => w.author, fmt: (w) => esc(w.author) },
    { key: 'tok', label: 'Weekly tokens', num: true, get: (w) => w.tokens, fmt: (w) => fmtTok(w.tokens) },
    { key: 'wow', label: 'Week over week (published)', num: true, get: (w) => w.wow_change, fmt: (w) => `<span class="${w.wow_change > 0.25 ? 'acc b' : ''}">${fmtChg(w.wow_change)}</span>` },
    { key: 'prior', label: 'Prior week (derived)', num: true, get: (w) => w.prior, fmt: (w) => fmtTok(w.prior == null ? null : Math.round(w.prior)) },
    { key: 'snap', label: base ? `Change since ${esc(fmtDate(Date.parse(base.fetched_at) / 1000))} snapshot` : 'Snapshot change', num: true, get: (w) => w.snapChg, fmt: (w) => fmtChg(w.snapChg) },
    { key: 'np', label: 'Providers now', num: true, get: (w) => (w.m ? w.m.n : null), fmt: (w) => (w.m ? fmtInt(w.m.n) : GAP) },
    { key: 'ow', label: 'Open-weight', get: (w) => (w.m ? (w.m.ow ? 'yes' : 'no') : null), fmt: (w) => (w.m ? (w.m.ow ? 'yes' : 'no') : GAP) },
  ] });
  // A2
  hbars(document.getElementById('c-auth'), authorRows.filter((r) => r.added > 0).sort((x, y) => y.added - x.added).slice(0, 8).map((r) => ({ label: r.author, v: r.added })), { fmt: fmtTok });
  mountTable(document.getElementById('t-auth'), { rows: authorRows, sortKey: 'added', limit: 20, search: false, cols: [
    { key: 'a', label: 'Author', get: (r) => r.author, fmt: (r) => esc(r.author) },
    { key: 't', label: 'Tokens', num: true, get: (r) => r.tokens, fmt: (r) => fmtTok(r.tokens) },
    { key: 'c', label: 'Change', num: true, get: (r) => r.chg, fmt: (r) => fmtChg(r.chg) },
    { key: 'added', label: 'Added', num: true, get: (r) => r.added, fmt: (r) => fmtTok(Math.round(r.added)) },
  ] });
  // A3 categories
  const ts = U.task_spend, tokShare = new Map(((ts && ts.macro_tokens) || []).map((c) => [c.key, c.spendShare]));
  const cats = ((ts && ts.macro_spend) || []).map((c) => ({ key: c.key, label: c.label, spend: c.spendShare, tokens: tokShare.get(c.key) ?? null, leader: topTask(ts, c.key) }));
  mountTable(document.getElementById('t-cat'), { rows: cats, sortKey: 'spend', search: false, cols: [
    { key: 'l', label: 'Category', get: (c) => c.label, fmt: (c) => esc(c.label) },
    { key: 's', label: 'Spend share', num: true, get: (c) => c.spend, fmt: (c) => fmtPct(c.spend * 100) },
    { key: 't', label: 'Token share', num: true, get: (c) => c.tokens, fmt: (c) => (c.tokens == null ? GAP : fmtPct(c.tokens * 100)) },
    { key: 'g', label: 'Growth', num: true, get: () => null, fmt: () => GAP },
    { key: 'ld', label: 'Top task and leading model', get: (c) => c.leader, fmt: (c) => esc(c.leader) },
  ] });
  // A4 apps
  const month = new Map(((U.apps && U.apps.month) || []).map((x) => [x.slug || x.title, x]));
  const apps = ((U.apps && U.apps.week) || []).map((x) => { const mo = month.get(x.slug || x.title); return { ...x, pace: mo && mo.tokens ? (x.tokens / 7) / (mo.tokens / 30) - 1 : null }; });
  mountTable(document.getElementById('t-app'), { rows: apps, sortKey: 'tokens', limit: 12, search: false, cols: [
    { key: 'ti', label: 'App', get: (x) => x.title, fmt: (x) => esc(x.title) },
    { key: 'cat', label: 'Category', get: (x) => (x.categories || []).join(', '), fmt: (x) => esc((x.categories || []).join(', ') || 'none') },
    { key: 'tokens', label: 'Weekly tokens', num: true, get: (x) => x.tokens, fmt: (x) => fmtTok(x.tokens) },
    { key: 'req', label: 'Weekly requests', num: true, get: (x) => x.requests, fmt: (x) => fmtTok(x.requests) },
    { key: 'pace', label: 'Pace vs 30 day (derived)', num: true, get: (x) => x.pace, fmt: (x) => fmtChg(x.pace) },
  ] });
  // B1 overlooked
  const over = perfRows.map(({ id, p, m }) => ({ id, m, p, req: p.request_count, provR: p.provider_count, per: p.provider_count ? p.request_count / p.provider_count : null, flag: p.request_count >= medReq && p.provider_count <= 3 }));
  mountTable(document.getElementById('t-over'), { rows: over, sortKey: 'per', limit: 40, placeholder: 'Filter models or providers', cols: [
    { key: 'n', label: 'Model', get: (r) => r.m.name, fmt: (r) => mlink(r.id, r.m.name) },
    { key: 'f', label: 'Overlooked (EXAMPLE)', get: (r) => (r.flag ? 1 : 0), num: true, fmt: (r) => (r.flag ? '<span class="chip sev3">Yes</span>' : '') },
    { key: 'req', label: 'Requests', num: true, get: (r) => r.req, fmt: (r) => fmtTok(r.req) },
    { key: 'pr', label: 'Providers (rankings)', num: true, get: (r) => r.provR, fmt: (r) => fmtInt(r.provR) },
    { key: 'pn', label: 'Endpoints now', num: true, get: (r) => r.m.n, fmt: (r) => fmtInt(r.m.n) },
    { key: 'per', label: 'Requests per provider', num: true, get: (r) => r.per, fmt: (r) => fmtTok(r.per == null ? null : Math.round(r.per)) },
    { key: 'lat', label: 'p50 TTFT ms', num: true, get: (r) => r.p.p50_latency, fmt: (r) => (r.p.p50_latency == null ? GAP : Math.round(r.p.p50_latency)) },
    { key: 'thr', label: 'p50 tok/s', num: true, get: (r) => r.p.p50_throughput, fmt: (r) => (r.p.p50_throughput == null ? GAP : Math.round(r.p.p50_throughput)) },
    { key: 'bl', label: 'Fastest TTFT', get: (r) => r.p.best_latency_provider || '', fmt: (r) => esc(r.p.best_latency_provider || '') },
    { key: 'bt', label: 'Fastest throughput', get: (r) => r.p.best_throughput_provider || '', fmt: (r) => esc(r.p.best_throughput_provider || '') },
    { key: 'ow', label: 'Open-weight', get: (r) => (r.m.ow ? 'yes' : 'no'), fmt: (r) => (r.m.ow ? 'yes' : 'no') },
  ] });
  // B2 new open at 1
  const fresh = a.models.filter((m) => m.ow && m.n === 1 && m.ageDays <= 60).map((m) => ({ m, req: m.req, host: m.provs[0] }));
  mountTable(document.getElementById('t-new'), { rows: fresh, sortKey: 'age', dir: 'asc', limit: 15, search: false, cols: [
    { key: 'n', label: 'Model', get: (r) => r.m.name, fmt: (r) => mlink(r.m.id, r.m.name) },
    { key: 'age', label: 'Age (days)', num: true, get: (r) => r.m.ageDays, fmt: (r) => Math.round(r.m.ageDays) },
    { key: 'h', label: 'Only host', get: (r) => r.host, fmt: (r) => esc(r.host) },
    { key: 'rq', label: 'Requests', num: true, get: (r) => r.req, fmt: (r) => (r.req == null ? GAP : fmtTok(r.req)) },
  ] });
  // B3 modality
  const mods = {};
  a.models.filter((m) => m.n >= 1).forEach((m) => { const k = modOut(m.mod); const o = mods[k] || (mods[k] = { k, ns: [], single: 0, ow1: 0 }); o.ns.push(m.n); if (m.n === 1) o.single++; if (m.n === 1 && m.ow) o.ow1++; });
  mountTable(document.getElementById('t-mod'), { rows: Object.values(mods).map((o) => ({ k: o.k, models: o.ns.length, single: o.single, ow1: o.ow1, share: o.single / o.ns.length, med: median(o.ns) })), sortKey: 'share', search: false, cols: [
    { key: 'k', label: 'Output', get: (r) => r.k, fmt: (r) => esc(r.k) },
    { key: 'm', label: 'Models', num: true, get: (r) => r.models, fmt: (r) => r.models },
    { key: 'sh', label: 'Single provider', num: true, get: (r) => r.share, fmt: (r) => `${r.single} (${(r.share * 100).toFixed(0)}%)` },
    { key: 'ow1', label: 'Open at 1', num: true, get: (r) => r.ow1, fmt: (r) => r.ow1 },
    { key: 'md', label: 'Median providers', num: true, get: (r) => r.med, fmt: (r) => r.med },
  ] });
}

function topTask(ts, macro) {
  const t = (ts.tasks || []).filter((x) => x.macro === macro).sort((x, y) => y.spend_share - x.spend_share)[0];
  if (!t) return 'none';
  const m = (t.top_models || [])[0];
  return t.tag + (m ? ': ' + nameOf(m.model) + ' ' + (m.share * 100).toFixed(0) + '%' : '');
}
