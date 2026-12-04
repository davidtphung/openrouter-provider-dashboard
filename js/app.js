import { loadSample, loadLive, loadUsage, loadHistory, loadSnapshot } from './data.js';
import { growthView } from './growth.js';
import { compute, assignTiers, DEFAULT_CFG, median, mean } from './analytics.js';
import { esc, GAP, EX, fmtInt, fmtPct, fmtUsd, fmtDate, fmtTime, mountTable, columns, hbars, scatter, fmtTok, resetCharts } from './ui.js';

const $ = (s) => document.querySelector(s);
const S = { tab: 'overview', sample: null, live: null, mode: 'sample', a: null, ds: null, cfg: { ...DEFAULT_CFG }, usage: null, hist: [], baseline: null, liveState: 'idle', wantLive: false, liveMsg: '', progress: [0, 0], launchDays: 30, gap: { ow: true, max: 1, text: true } };
const TABS = [['overview', 'Overview'], ['growth', 'Growth and overlooked'], ['scorecard', 'Provider scorecard'], ['gaps', 'Supply gaps'], ['launches', 'Launch tracker'], ['tiers', 'Tier assignment'], ['risk', 'Risk flags']];
const OR = 'https://openrouter.ai/';

function setDataset(ds) { S.ds = ds; S.mode = ds.mode; S.a = compute(ds, S.cfg, S.usage); }

async function boot() {
  const qp = new URLSearchParams(location.search);
  try { S.sample = await loadSample(); } catch (e) { $('#view').innerHTML = `<p class="banner">Could not load the sample snapshot: ${esc(e.message)}</p>`; return; }
  S.usage = await loadUsage().catch(() => null);
  setDataset(S.sample); S.tab = (location.hash || '#overview').slice(1); if (!TABS.some((t) => t[0] === S.tab)) S.tab = 'overview';
  chrome(); render();
  loadBaseline();
  if (qp.get('mode') !== 'sample') { S.wantLive = true; startLive(); }
}

async function loadBaseline() {
  try {
    S.hist = await loadHistory();
    const latest = S.usage && S.usage.fetched_at;
    const older = S.hist.filter((h) => h.fetched_at !== latest);
    if (older.length) S.baseline = await loadSnapshot(older[0].file);
    window.__history = S.hist.length;
    if (S.tab === 'growth') render();
  } catch (e) { /* history is optional */ }
}

async function startLive() {
  if (S.liveState === 'loading') return;
  S.liveState = 'loading'; S.liveMsg = ''; S.progress = [0, 0]; chrome();
  try {
    const ds = await loadLive((d, t) => { S.progress = [d, t]; if (d % 8 === 0 || d === t) progressUi(); }, S.sample.rankings);
    S.live = ds; S.liveState = 'ready';
    if (S.wantLive) setDataset(ds);
    window.__liveReady = true;
  } catch (e) { S.liveState = 'failed'; S.liveMsg = e.message || String(e); setDataset(S.sample); window.__liveFailed = S.liveMsg; }
  chrome(); render();
}

function progressUi() { const el = $('#prog'); if (el) { const [d, t] = S.progress; const pct = t ? Math.round((d / t) * 100) : 0; el.style.width = pct + '%'; el.parentNode.setAttribute('aria-valuenow', pct); const l = $('#proglabel'); if (l) l.textContent = `Fetching endpoints ${d} of ${t}`; } }

function chrome() {
  const live = S.mode === 'live';
  const stamp = live ? fmtTime(S.ds.fetchedMs) : S.sample.label.replace(' (America/Los_Angeles)', '').replace(' PST', '') + ' PST';
  const loading = S.liveState === 'loading';
  const st = S.ds.stats;
  $('#modebar').innerHTML = `
    <div class="tile src ${live ? 'is-live' : 'is-sample'}"><span class="tl">Source</span>
      <span class="tv"><span class="dot-live" aria-hidden="true"></span><span id="modepill" data-mode="${S.mode}">${live ? 'LIVE DATA' : 'SAMPLE SET'}</span></span>
      <span class="ts">${live ? 'OpenRouter API, in your browser' : 'frozen snapshot, labeled'}</span></div>
    <div class="tile"><span class="tl">${live ? 'Fetched' : 'Snapshot'}</span><span class="tv sm" id="stamp">${esc(stamp)}</span><span class="ts">${live ? `${st.requests} calls, ${st.failed} failed` : 'Dec 3, 2026 pull'}</span></div>
    <div class="tile"><span class="tl">Usage crawled</span><span class="tv sm">${S.usage ? esc(fmtTime(Date.parse(S.usage.fetched_at))) : 'GAP'}</span><span class="ts">rankings page, server side</span></div>
    <div class="controls">
      <div class="seg" role="group" aria-label="Data source">
        <button type="button" data-mode="live" aria-pressed="${live}">Live</button>
        <button type="button" data-mode="sample" aria-pressed="${!live}">Sample</button>
      </div>
      <button type="button" class="btn" id="refresh" ${loading ? 'disabled aria-disabled="true"' : ''}>${loading ? 'Fetching' : 'Refresh live'}</button>
    </div>`;
  const nav = $('#nav');
  nav.innerHTML = TABS.map(([k, l]) => `<button type="button" role="tab" id="tab-${k}" data-tab="${k}" aria-selected="${S.tab === k}" aria-controls="view" tabindex="${S.tab === k ? 0 : -1}">${l}</button>`).join('');
  nav.setAttribute('aria-orientation', matchMedia('(min-width: 960px)').matches ? 'vertical' : 'horizontal');
  const b = $('#banner');
  if (loading) b.innerHTML = `<div class="banner"><span id="proglabel">Fetching endpoints ${S.progress[0]} of ${S.progress[1] || '...'}</span> from openrouter.ai. The SAMPLE SET is shown until it finishes.<div class="progress" role="progressbar" aria-label="Live fetch progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><div id="prog"></div></div></div>`;
  else if (S.liveState === 'failed') b.innerHTML = `<div class="banner warn">Live fetch failed (${esc(S.liveMsg)}). Showing the frozen SAMPLE SET, ${esc(S.sample.label)}. <button type="button" class="btn ghost" id="retry">Retry live</button></div>`;
  else if (live && S.ds.stats.failed) b.innerHTML = `<div class="banner warn">Live data is partial: ${S.ds.stats.failed} of ${S.ds.models.length} per-model endpoint requests failed. Those models count as unknown, not zero.</div>`;
  else b.innerHTML = '';
  $('#side-time').textContent = live ? 'Live ' + stamp : 'Sample ' + stamp;
  footer();
}

function footer() {
  const ds = S.ds, st = ds.stats;
  $('#sources').innerHTML = `
    <li><a href="${OR}api/v1/models">${OR}api/v1/models</a> (models, created, open-weight flag, list price)</li>
    <li><a href="${OR}docs/api-reference/list-endpoints-for-a-model">${OR}api/v1/models/{author}/{slug}/endpoints</a> (provider, price, uptime, caching, tools, TTFT and throughput)</li>
    <li><a href="${OR}api/v1/providers">${OR}api/v1/providers</a> (HQ and datacenter regions)</li>
    <li><a href="${OR}rankings">${OR}rankings</a> and <a href="${OR}rankings.md">rankings.md</a>: read server side by the crawler (the page has no CORS header, so the browser cannot read it directly)</li>
    <li><a href="${OR}blog/announcements/how-we-rebuilt-provider-routing/">How we rebuilt provider routing</a> and <a href="${OR}docs/guides/providers/integration.md">Provider Integration</a> (uptime bands, routing inputs)</li>
    <li><a href="https://github.com/davidtphung/openrouter-provider-dashboard/actions">GitHub Actions crawler</a>: every 6 hours it saves the rankings page data (weekly tokens, week over week change, request counts, p50 speed, top apps, task spend) to data/latest-usage.json and data/history/. Usage last crawled: <b>${S.usage ? fmtTime(Date.parse(S.usage.fetched_at)) : 'not available'}</b></li>
    <li>Playbook: OpenRouter_Provider_Playbook (David T Phung, draft of Dec 3, 2026), sections 5 and 6 define the dashboards and EXAMPLE tiers</li>`;
  $('#foot-meta').innerHTML = `Active mode: <b>${ds.mode === 'live' ? 'LIVE' : 'SAMPLE'}</b>. Data timestamp: <b>${ds.mode === 'live' ? fmtTime(ds.fetchedMs) : esc(S.sample.label)}</b>. ` +
    (ds.mode === 'live' ? `Live pull: ${st.requests} requests, ${st.failed} failed, ${(st.ms / 1000).toFixed(1)}s. ` : '') + `Sample snapshot: ${esc(S.sample.label)}. Times shown in Los Angeles time.`;
}

// ---------- views ----------
const kpi = (label, val, sub, tone = '') => `<div class="kpi ${tone}"><div class="kl">${label}</div><div class="kv">${val}</div>${sub ? `<div class="ks">${sub}</div>` : ''}</div>`;
const modelLink = (m) => `<a href="${OR}${esc(m.id)}" target="_blank" rel="noopener">${esc(m.name)}</a><span class="sub">${esc(m.id)}</span>`;
const tierChip = (p) => `<span class="chip t-${p.tier.split('-')[0].toLowerCase()}">${p.tier}</span>${p.watch ? ' <span class="chip watch" title="Mean 1d uptime below the floor. Playbook demotion rule (EXAMPLE).">Watch</span>' : ''}`;

function overview() {
  const a = S.a, ms = a.models.filter((m) => m.n > 0);
  const ow = ms.filter((m) => m.ow); const single = ow.filter((m) => m.n === 1);
  const totalEps = a.allEps.length; const up = a.allEps.map((e) => e.u1d).filter((u) => u != null);
  const below95 = up.filter((u) => u < 95).length;
  const nullPerf = a.allEps.filter((e) => e.lat == null && e.thr == null).length;
  const unknown = a.models.filter((m) => m.unknown).length;
  $('#view').innerHTML = `
    <div class="kpis">
      ${kpi('Models listed', fmtInt(a.models.length), `${fmtInt(ms.length)} with at least 1 live endpoint, ${a.models.length - ms.length - unknown} aliases or none${unknown ? `, ${unknown} unknown` : ''}`)}
      ${kpi('Providers with live endpoints', fmtInt(a.providers.length), `${fmtInt(totalEps)} endpoints. ${S.ds.providers.length} providers in the providers API`)}
      ${kpi('Single-provider open-weight models', `${single.length} <small>of ${ow.length}</small>`, 'The cheapest growth: add a model you can already serve', 'hot')}
      ${kpi('Endpoints under 95% uptime (1d)', fmtInt(below95), `of ${up.length} with a reading. Bands: 95%+ normal, 80 to 94 degraded, under 80 fallback only`)}
      ${kpi('TTFT and throughput readings', `${totalEps - nullPerf} <small>of ${totalEps}</small>`, nullPerf === totalEps ? 'Endpoint API returned null for all: GAP. Model level p50 speed is on the Growth tab' : 'Endpoints where the API returned latency or throughput')}
    </div>
    <div class="grid2">
      <section class="card"><h3>Providers per model</h3><p class="cap">Models with at least one live endpoint, split by open-weight flag. The 1-provider bar is the supply gap.</p><div id="c-dist"></div></section>
      <section class="card"><h3>Single-provider open-weight models, by author</h3><p class="cap">Where one lab's open models have no second host. Top 12 authors.</p><div id="c-single"></div></section>
      <section class="card wide"><h3>Recent launches: provider count by launch date</h3>
        <p class="cap">One dot per model created in the last 90 days, from the <code>created</code> field. Higher means more providers serving it now. Time to Nth endpoint needs endpoint timestamps: ${GAP}</p><div id="c-launch"></div></section>
      <section class="card"><h3>Most endpoints by provider</h3><p class="cap">Top 15 by live endpoint count.</p><div id="c-prov"></div></section>
      <section class="card"><h3>Uptime bands, all endpoints with a 1d reading</h3><p class="cap">Bands are from OpenRouter's provider integration doc.</p><div id="c-up"></div></section>
    </div>`;
  const bins = [['1', (n) => n === 1], ['2', (n) => n === 2], ['3 to 5', (n) => n >= 3 && n <= 5], ['6 to 10', (n) => n >= 6 && n <= 10], ['11 to 25', (n) => n >= 11 && n <= 25], ['26+', (n) => n > 25]];
  columns($('#c-dist'), bins.map(([l, f]) => ({ label: l, a: ms.filter((m) => f(m.n) && m.ow).length, b: ms.filter((m) => f(m.n) && !m.ow).length })), { yTitle: 'Models by provider count' });
  const by = {}; single.forEach((m) => { by[m.author] = (by[m.author] || 0) + 1; });
  hbars($('#c-single'), Object.entries(by).sort((x, y) => y[1] - x[1]).slice(0, 12).map(([k, v]) => ({ label: k, v })));
  const L = a.models.filter((m) => m.ageDays <= 90 && m.n != null);
  scatter($('#c-launch'), L.map((m) => ({ x: m.created * 1000, y: m.n, ow: m.ow, label: m.name })), { x0: S.ds.refMs - 90 * 864e5, x1: S.ds.refMs, w: 1280, h: 280 });
  hbars($('#c-prov'), a.providers.slice().sort((x, y) => y.endpoints - x.endpoints).slice(0, 15).map((p) => ({ label: p.name, v: p.endpoints })));
  const bands = [['99%+', (u) => u >= 99], ['95 to 99%', (u) => u >= 95 && u < 99], ['80 to 94%', (u) => u >= 80 && u < 95], ['under 80%', (u) => u < 80]];
  columns($('#c-up'), bands.map(([l, f]) => ({ label: l, a: up.filter(f).length })), { yTitle: 'Endpoints by 1d uptime band' });
}

function scorecard() {
  $('#view').innerHTML = `<div class="lead"><h2>Provider scorecard</h2><p>One row per provider with a live endpoint. Price index is the provider's median ratio of blended list price (3:1 input to output) to the model's peer median, on models with 3+ priced endpoints ${EX}. 1.00 means at the peer median. This is list price, not OpenRouter's Routing Cost: effective price, cache hit rate, error rate and tool-call quality are GAP from public data. Click a row for the endpoint detail.</p></div><div id="t"></div>`;
  const cols = [
    { key: 'name', label: 'Provider', get: (p) => p.name, fmt: (p) => `<b>${esc(p.name)}</b>` },
    { key: 'tier', label: 'Tier (EXAMPLE)', get: (p) => p.tier, fmt: tierChip, title: 'EXAMPLE logic from the playbook' },
    { key: 'ep', label: 'Endpoints', num: true, get: (p) => p.endpoints, fmt: (p) => fmtInt(p.endpoints) },
    { key: 'mo', label: 'Models', num: true, get: (p) => p.models, fmt: (p) => fmtInt(p.models) },
    { key: 'ow', label: 'Open-weight', num: true, get: (p) => p.owModels, fmt: (p) => fmtInt(p.owModels) },
    { key: 'so', label: 'Sole supplier', num: true, get: (p) => p.sole, fmt: (p) => (p.sole ? `<b class="acc">${p.sole}</b>` : '0'), title: 'Open-weight models where this provider is the only endpoint' },
    { key: 'pi', label: 'Price index (EXAMPLE)', num: true, get: (p) => p.priceIdx, fmt: (p) => (p.priceIdx == null ? GAP : p.priceIdx.toFixed(2) + `<span class="sub">${p.priceN} models</span>`), title: 'Median of provider blended price / model peer median blended price' },
    { key: 'um', label: 'Uptime 1d mean', num: true, get: (p) => p.upMean, fmt: (p) => fmtPct(p.upMean) },
    { key: 'un', label: 'Uptime 1d min', num: true, get: (p) => p.upMin, fmt: (p) => fmtPct(p.upMin) },
    { key: 'cp', label: 'Cache price listed', num: true, get: (p) => p.cachePct, fmt: (p) => fmtPct(p.cachePct * 100, 0) },
    { key: 'ic', label: 'Implicit caching', num: true, get: (p) => p.implPct, fmt: (p) => fmtPct(p.implPct * 100, 0) },
    { key: 'tl', label: 'Tools support', num: true, get: (p) => p.toolsPct, fmt: (p) => fmtPct(p.toolsPct * 100, 0) },
    { key: 'tt', label: 'TTFT ms', num: true, get: (p) => p.ttft, fmt: (p) => (p.ttft == null ? GAP : Math.round(p.ttft)), title: 'Endpoint level value from the API. Null for every endpoint.' },
    { key: 'th', label: 'Tokens/s', num: true, get: (p) => p.thr, fmt: (p) => (p.thr == null ? GAP : Math.round(p.thr)) },
    { key: 'fl1', label: 'Fastest TTFT on', num: true, get: (p) => p.fastLat, fmt: (p) => (S.usage ? p.fastLat : GAP), title: 'Models where OpenRouter names this provider the lowest p50 TTFT (rankings performance table)' },
    { key: 'fl2', label: 'Fastest tok/s on', num: true, get: (p) => p.fastThr, fmt: (p) => (S.usage ? p.fastThr : GAP), title: 'Models where OpenRouter names this provider the highest p50 throughput' },
    { key: 'fl', label: 'Flags H / M / L', num: true, get: (p) => p.flagsHigh * 10000 + p.flagsMed * 100 + p.flagsInfo, fmt: (p) => `<span class="${p.flagsHigh ? 'acc b' : ''}">${p.flagsHigh}</span> / ${p.flagsMed} / ${p.flagsInfo}` },
  ];
  mountTable($('#t'), { cols, rows: S.a.providers, sortKey: 'ep', onRow: openProvider, placeholder: 'Filter providers' });
}

let drawerReturn = null;
function closeDrawer(restore) {
  const d = $('#drawer'); if (d.hidden) return;
  d.hidden = true; $('#scrim').hidden = true; document.body.classList.remove('locked');
  if (restore && drawerReturn && drawerReturn.isConnected) drawerReturn.focus();
}
function openProvider(p) {
  if (!p) return;
  drawerReturn = document.activeElement;
  const d = $('#drawer');
  d.innerHTML = `<div class="dhead"><div><p class="eyebrow">Provider detail</p><h2 id="dtitle" tabindex="-1">${esc(p.name)}</h2><div class="muted">${tierChip(p)} &nbsp; HQ ${esc(p.hq || 'GAP')} | datacenters ${esc(p.dc.join(', ') || 'GAP')}</div></div><button type="button" class="btn ghost" id="dclose">Close<span class="sr"> provider detail</span></button></div>
  <p class="cap">Each row compares this provider's endpoint with its peers on the same model. Price ratio uses blended list price against the peer median ${EX}. TTFT and throughput are ${GAP} when the API returns null.</p><div id="dt"></div>`;
  d.hidden = false; $('#scrim').hidden = false; document.body.classList.add('locked');
  requestAnimationFrame(() => $('#dtitle').focus());
  const cols = [
    { key: 'm', label: 'Model', get: (e) => e.model.name, fmt: (e) => modelLink(e.model) },
    { key: 'n', label: 'Peers', num: true, get: (e) => e.model.n, fmt: (e) => e.model.n },
    { key: 'r', label: 'Price ratio', num: true, get: (e) => e.ratio, fmt: (e) => (e.ratio == null ? GAP : e.ratio.toFixed(2)) },
    { key: 'b', label: 'Blended $/M', num: true, get: (e) => e.blend, fmt: (e) => fmtUsd(e.blend) },
    { key: 'u', label: 'Uptime 1d', num: true, get: (e) => e.u1d, fmt: (e) => fmtPct(e.u1d) },
    { key: 'pu', label: 'Peer median uptime', num: true, get: (e) => e.model.medUp, fmt: (e) => fmtPct(e.model.medUp) },
    { key: 'cr', label: 'Cache $/M', num: true, get: (e) => e.cr, fmt: (e) => (e.cr == null ? 'none' : fmtUsd(e.cr * 1e6, 3)) },
    { key: 'l', label: 'TTFT ms', num: true, get: (e) => e.lat, fmt: (e) => (e.lat == null ? GAP : Math.round(e.lat)) },
    { key: 'f', label: 'Flags', get: (e) => e.flags.length, num: true, fmt: (e) => (e.flags.length ? e.flags.map((f) => `<span class="chip sev${f.sev}" title="${esc(f.label)}">${esc(f.key)}</span>`).join(' ') : '') },
  ];
  mountTable($('#dt'), { cols, rows: p.epList, sortKey: 'f', limit: 60, placeholder: 'Filter models' });
}

function gaps() {
  const g = S.gap; const medReq = median(S.a.models.filter((m) => m.req != null).map((m) => m.req));
  $('#view').innerHTML = `<div class="lead"><h2>Supply gaps</h2><p>Models with few providers. Demand comes from the crawled rankings page: weekly tokens for the top 20 models and request counts for about 190 models. Models outside those lists show ${GAP}, and priority falls back to recency ${EX}. Candidate hosts are providers that already serve another open-weight model from the same author ${EX}.</p></div>
  <div class="filters"><label><input type="checkbox" id="g-ow" ${g.ow ? 'checked' : ''}> Open-weight only</label>
  <label><input type="checkbox" id="g-text" ${g.text ? 'checked' : ''}> Text output only</label>
  <label>Max providers <select id="g-max">${[1, 2, 3].map((n) => `<option ${g.max === n ? 'selected' : ''}>${n}</option>`).join('')}</select></label></div><div id="t"></div>`;
  const hostsBy = new Map();
  for (const p of S.a.providers) for (const e of p.epList) if (e.model.ow) { const k = e.model.author; if (!hostsBy.has(k)) hostsBy.set(k, new Map()); const m = hostsBy.get(k); m.set(p.name, (m.get(p.name) || 0) + 1); }
  const rows = S.a.models.filter((m) => m.n != null && m.n >= 1 && m.n <= g.max && (!g.ow || m.ow) && (!g.text || /->text$/.test(m.mod || ''))).map((m) => {
    const hosts = [...(hostsBy.get(m.author) || new Map()).entries()].filter(([k]) => !m.provs.includes(k)).sort((x, y) => y[1] - x[1]).slice(0, 3).map(([k]) => k);
    const pri = (m.req != null && m.req >= medReq) || m.tokens ? 3 : m.ageDays <= 30 ? 3 : m.ageDays <= 90 ? 2 : 1;
    return { ...m, hosts, pri };
  });
  const cols = [
    { key: 'name', label: 'Model', get: (m) => m.name, fmt: (m) => modelLink(m) },
    { key: 'pri', label: 'Priority (EXAMPLE)', num: true, get: (m) => m.pri, fmt: (m) => ['', 'Low', 'Medium', 'High'][m.pri] },
    { key: 'req', label: 'Requests (rankings)', num: true, get: (m) => m.req, fmt: (m) => (m.req == null ? GAP : fmtTok(m.req)), title: 'Request count from the rankings performance table. Only covered models have it.' },
    { key: 'tok', label: 'Weekly tokens', num: true, get: (m) => m.tokens, fmt: (m) => (m.tokens == null ? GAP : fmtTok(m.tokens)), title: 'Top 20 models only' },
    { key: 'age', label: 'Age (days)', num: true, get: (m) => m.ageDays, fmt: (m) => Math.round(m.ageDays) },
    { key: 'cr', label: 'Created', num: true, get: (m) => m.created, fmt: (m) => fmtDate(m.created) },
    { key: 'n', label: 'Providers', num: true, get: (m) => m.n, fmt: (m) => m.n },
    { key: 'cur', label: 'Current host', get: (m) => m.provs.join(', '), fmt: (m) => esc(m.provs.join(', ')) },
    { key: 'hosts', label: 'Candidate hosts (EXAMPLE)', get: (m) => m.hosts.join(', '), fmt: (m) => (m.hosts.length ? esc(m.hosts.join(', ')) : '<span class="muted">none found</span>') },
    { key: 'ow', label: 'Open-weight', get: (m) => (m.ow ? 'yes' : 'no'), fmt: (m) => (m.ow ? 'yes' : 'no') },
    { key: 'ctx', label: 'Context', num: true, get: (m) => m.ctx, fmt: (m) => fmtInt(m.ctx) },
    { key: 'bl', label: 'List $/M (3:1)', num: true, get: (m) => m.blend, fmt: (m) => fmtUsd(m.blend) },
  ];
  mountTable($('#t'), { cols, rows, sortKey: 'pri', placeholder: 'Filter models or hosts' });
  $('#g-ow').onchange = (e) => { g.ow = e.target.checked; gaps(); };
  $('#g-text').onchange = (e) => { g.text = e.target.checked; gaps(); };
  $('#g-max').onchange = (e) => { g.max = +e.target.value; gaps(); };
}

function launches() {
  const days = S.launchDays; const a = S.a;
  const L = a.models.filter((m) => m.ageDays <= days && m.n != null);
  $('#view').innerHTML = `<div class="lead"><h2>New-model launch tracker</h2><p>Every model created in the window, with how many providers serve it now. A true time-to-first-third-party-endpoint needs endpoint-added timestamps: ${GAP}. What is public is the cross-section: how provider count grows with model age.</p></div>
  <div class="filters"><label>Window <select id="l-days">${[14, 30, 60, 90].map((n) => `<option value="${n}" ${days === n ? 'selected' : ''}>last ${n} days</option>`).join('')}</select></label></div>
  <div class="grid2"><section class="card"><h3>Provider count by launch date</h3><div id="c-l"></div></section>
  <section class="card"><h3>Median providers by model age, open-weight</h3><p class="cap">All open-weight models with at least 1 endpoint, bucketed by days since creation. Shows how fast supply fills in.</p><div id="c-age"></div></section></div><div id="t"></div>`;
  scatter($('#c-l'), L.map((m) => ({ x: m.created * 1000, y: m.n, ow: m.ow, label: m.name })), { x0: S.ds.refMs - days * 864e5, x1: S.ds.refMs });
  const bk = [['0 to 3d', 0, 3], ['4 to 7d', 3, 7], ['8 to 14d', 7, 14], ['15 to 30d', 14, 30], ['31 to 60d', 30, 60], ['61 to 90d', 60, 90], ['91 to 180d', 90, 180]];
  const owm = a.models.filter((m) => m.ow && m.n >= 1);
  columns($('#c-age'), bk.map(([l, lo, hi]) => { const xs = owm.filter((m) => m.ageDays > lo - (lo === 0 ? 1 : 0) && m.ageDays <= hi).map((m) => m.n); return { label: l + (xs.length ? '' : ' (0)'), a: Math.round((median(xs) || 0) * 10) / 10 }; }), { yTitle: 'Median providers' });
  const rows = L.map((m) => ({ ...m, ow1: m.ow && m.n === 1 }));
  const cols = [
    { key: 'name', label: 'Model', get: (m) => m.name, fmt: modelLink },
    { key: 'cr', label: 'Created', num: true, get: (m) => m.created, fmt: (m) => fmtDate(m.created) },
    { key: 'age', label: 'Age (days)', num: true, get: (m) => m.ageDays, fmt: (m) => m.ageDays.toFixed(1) },
    { key: 'ow', label: 'Open-weight', get: (m) => (m.ow ? 'yes' : 'no'), fmt: (m) => (m.ow ? 'yes' : 'no') },
    { key: 'n', label: 'Providers now', num: true, get: (m) => m.n, fmt: (m) => (m.ow1 ? `<b class="acc">${m.n}</b>` : m.n) },
    { key: 'p', label: 'Who', get: (m) => m.provs.join(', '), fmt: (m) => `<span class="clip" title="${esc(m.provs.join(', '))}">${esc(m.provs.join(', ') || 'none')}</span>` },
    { key: 'tok', label: 'Weekly tokens', num: true, get: (m) => m.tokens, fmt: (m) => (m.tokens == null ? GAP : fmtTok(m.tokens)) },
    { key: 'sp', label: 'Price spread max/min', num: true, get: (m) => m.spread, fmt: (m) => (m.spread == null ? GAP : m.spread.toFixed(1) + 'x') },
  ];
  mountTable($('#t'), { cols, rows, sortKey: 'cr', placeholder: 'Filter launches' });
  $('#l-days').onchange = (e) => { S.launchDays = +e.target.value; launches(); };
}

function tiers() {
  const c = S.cfg, ps = S.a.providers;
  $('#view').innerHTML = `<div class="lead"><h2>Tier assignment ${EX}</h2><p>OpenRouter does not publish partner tiers. This applies the playbook's four tiers (section 6) using public footprint and health only. The real graduation inputs, revenue and paid tokens, are ${GAP}, so "Graduate-eligible" means eligible on public signals, pending revenue review. Change the thresholds to see how the roster moves.</p></div>
  <div class="filters thr">
    <label>Launch up to <input type="number" id="k-launchMax" value="${c.launchMax}" min="1" max="20"> endpoints</label>
    <label>Scale at <input type="number" id="k-scaleMin" value="${c.scaleMin}" min="5" max="200"> endpoints</label>
    <label>Graduate-eligible at <input type="number" id="k-gradMin" value="${c.gradMin}" min="10" max="400"> endpoints</label>
    <label>and mean 1d uptime <input type="number" id="k-gradUptime" value="${c.gradUptime}" min="80" max="100" step="0.5">%</label>
    <label>Watch below <input type="number" id="k-uptimeFloor" value="${c.uptimeFloor}" min="80" max="100" step="0.5">% mean uptime</label>
    <button class="btn ghost" id="k-reset">Reset</button></div>
  <div class="tiers">${['Launch', 'Grow', 'Scale', 'Graduate-eligible'].map((t) => { const xs = ps.filter((p) => p.tier === t).sort((a, b) => b.endpoints - a.endpoints); return `<section class="card"><h3>${t} <span class="count">${xs.length}</span></h3><p class="cap">${tierRule(t)}</p><div class="chips">${xs.map((p) => `<button class="pchip ${p.watch ? 'w' : ''}" data-p="${esc(p.name)}">${esc(p.name)} <span>${p.endpoints}</span></button>`).join('') || '<span class="muted">none</span>'}</div></section>`; }).join('')}</div>
  <div id="t"></div>`;
  const cols = [
    { key: 'name', label: 'Provider', get: (p) => p.name, fmt: (p) => `<b>${esc(p.name)}</b>` },
    { key: 'tier', label: 'Tier (EXAMPLE)', get: (p) => p.tier, fmt: tierChip },
    { key: 'ep', label: 'Endpoints', num: true, get: (p) => p.endpoints, fmt: (p) => p.endpoints },
    { key: 'um', label: 'Uptime 1d mean', num: true, get: (p) => p.upMean, fmt: (p) => fmtPct(p.upMean) },
    { key: 'fh', label: 'High flags', num: true, get: (p) => p.flagsHigh, fmt: (p) => p.flagsHigh },
    { key: 'rev', label: 'Revenue and paid tokens', get: () => null, fmt: () => GAP, title: 'Internal data' },
    { key: 'next', label: 'Next step (EXAMPLE)', get: (p) => nextStep(p), fmt: (p) => esc(nextStep(p)) },
  ];
  mountTable($('#t'), { cols, rows: ps, sortKey: 'ep', onRow: openProvider, placeholder: 'Filter providers' });
  const bind = (k) => { $('#k-' + k).onchange = (e) => { S.cfg[k] = +e.target.value; assignTiers(S.a.providers, S.cfg); tiers(); }; };
  ['launchMax', 'scaleMin', 'gradMin', 'gradUptime', 'uptimeFloor'].forEach(bind);
  $('#k-reset').onclick = () => { S.cfg = { ...DEFAULT_CFG }; assignTiers(S.a.providers, S.cfg); tiers(); };
}
const tierRule = (t) => ({
  Launch: `At most ${S.cfg.launchMax} live endpoints. Gets onboarding checklist and first scorecard.`,
  Grow: `More than ${S.cfg.launchMax} endpoints. Monthly scorecard and supply gap list.`,
  Scale: `${S.cfg.scaleMin}+ endpoints. Weekly scorecard, launch slots, incentive pool eligibility.`,
  'Graduate-eligible': `${S.cfg.gradMin}+ endpoints, mean uptime ${S.cfg.gradUptime}%+, no fallback-band flags. Hand off to a dedicated PDM after revenue review.`,
}[t]);
const nextStep = (p) => p.watch ? 'Send scorecard with uptime by endpoint, agree a fix date' : p.tier === 'Graduate-eligible' ? 'Review revenue and paid tokens for handoff' : p.tier === 'Scale' ? (p.flagsHigh ? 'Fix fallback-band endpoints first' : 'Weekly scorecard, offer launch slot') : p.tier === 'Grow' ? (p.sole ? 'Coach on second models from supply gap list' : 'Monthly scorecard and gap list') : 'Run onboarding checklist, confirm 14 days at 95%+ uptime';

function risk() {
  const f = S.a.flags; const sevs = { 3: 'High', 2: 'Medium', 1: 'Low' };
  const counts = {}; f.forEach((x) => { counts[x.key] = (counts[x.key] || 0) + 1; });
  const label = { fallback: 'Fallback band (<80%)', degraded: 'Degraded band (80 to 94%)', dip: 'Recent 30m dip', status: 'Status code not 0', cocktail: 'Price cocktail (EXAMPLE)', nocache: 'No cache price' };
  $('#view').innerHTML = `<div class="lead"><h2>Risk flags</h2><p>Uptime bands (95% and 80%) are published by OpenRouter. Status, price cocktail and cache-gap flags are EXAMPLE heuristics from the playbook. Error rate, 429 rate, breaker trips and Auto Exacto status are internal: ${GAP}. Flags describe endpoints, not blame: a provider with one bad endpoint is a coaching conversation, not a verdict.</p></div>
  <div class="kpis">${Object.keys(label).map((k) => kpi(label[k], fmtInt(counts[k] || 0), '', k === 'fallback' && counts[k] ? 'hot' : '')).join('')}</div><div id="t"></div>`;
  const cols = [
    { key: 'prov', label: 'Provider', get: (x) => x.prov, fmt: (x) => `<b>${esc(x.prov)}</b>` },
    { key: 'sev', label: 'Severity', num: true, get: (x) => x.sev, fmt: (x) => `<span class="chip sev${x.sev}">${sevs[x.sev]}</span>` },
    { key: 'model', label: 'Model', get: (x) => x.model.name, fmt: (x) => modelLink(x.model) },
    { key: 'label', label: 'Flag', get: (x) => x.key, fmt: (x) => esc(label[x.key]) },
    { key: 'detail', label: 'Detail', get: (x) => x.detail, fmt: (x) => esc(x.detail) },
    { key: 'peers', label: 'Peers on model', num: true, get: (x) => x.model.n, fmt: (x) => x.model.n },
    { key: 'pu', label: 'Peer median uptime 1d', num: true, get: (x) => x.model.medUp, fmt: (x) => fmtPct(x.model.medUp) },
  ];
  mountTable($('#t'), { cols, rows: f, sortKey: 'sev', limit: 100, onRow: (x) => openProvider(S.a.providers.find((p) => p.name === x.prov)), placeholder: 'Filter flags' });
}

function render() {
  resetCharts();
  document.querySelectorAll('#nav [role=tab]').forEach((a) => { const on = a.dataset.tab === S.tab; a.setAttribute('aria-selected', on); a.tabIndex = on ? 0 : -1; });
  $('#view').setAttribute('aria-labelledby', 'tab-' + S.tab);
  const cur = document.getElementById('tab-' + S.tab); if (cur && cur.scrollIntoView && !matchMedia('(min-width: 960px)').matches) cur.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  closeDrawer(false);
  const label = (TABS.find((t) => t[0] === S.tab) || TABS[0])[1];
  document.title = label + ' | Provider Acceleration dashboard';
  ({ overview, growth: () => growthView(S), scorecard, gaps, launches, tiers, risk }[S.tab] || overview)();
  const lead = document.querySelector('#view .lead'); if (lead && !lead.querySelector('.eyebrow')) lead.insertAdjacentHTML('afterbegin', `<p class="eyebrow">${S.mode === 'live' ? 'Live' : 'Sample'} · ${esc(label)}</p>`);
  window.__rendered = S.tab + ':' + S.mode;
}

document.addEventListener('click', (e) => {
  const t = e.target;
  const tab = t.closest('[data-tab]'); if (tab) { e.preventDefault(); selectTab(tab.dataset.tab, false); return; }
  const m = t.closest('.seg button'); if (m) {
    const mode = m.dataset.mode;
    if (mode === 'sample') { S.wantLive = false; setDataset(S.sample); chrome(); render(); }
    else if (S.live) { S.wantLive = true; setDataset(S.live); chrome(); render(); }
    else { S.wantLive = true; startLive(); }
    return;
  }
  if (t.id === 'refresh' || t.id === 'retry') { S.live = null; S.wantLive = true; startLive(); return; }
  if (t.id === 'dclose' || t.id === 'scrim') { closeDrawer(true); return; }
  const pc = t.closest('.pchip'); if (pc) openProvider(S.a.providers.find((p) => p.name === pc.dataset.p));
});
function selectTab(k, focusTab) {
  S.tab = k; history.replaceState(null, '', '#' + k); render();
  const el = document.getElementById('tab-' + k); if (focusTab && el) el.focus();
}
document.getElementById('nav').addEventListener('keydown', (e) => {
  const tabs = [...document.querySelectorAll('#nav [role=tab]')]; const i = tabs.indexOf(document.activeElement); if (i < 0) return;
  let j = null;
  if (e.key === 'ArrowDown' || e.key === 'ArrowRight') j = (i + 1) % tabs.length;
  else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') j = (i - 1 + tabs.length) % tabs.length;
  else if (e.key === 'Home') j = 0; else if (e.key === 'End') j = tabs.length - 1;
  if (j != null) { e.preventDefault(); selectTab(tabs[j].dataset.tab, true); }
});
matchMedia('(min-width: 960px)').addEventListener('change', (m) => $('#nav').setAttribute('aria-orientation', m.matches ? 'vertical' : 'horizontal'));
document.addEventListener('keydown', (e) => {
  const d = $('#drawer'); if (d.hidden) return;
  if (e.key === 'Escape') { closeDrawer(true); return; }
  if (e.key === 'Tab') { // keep focus inside the open dialog
    const f = [...d.querySelectorAll('button, a[href], input, select, [tabindex="0"]')].filter((x) => x.offsetParent);
    if (!f.length) return; const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
});
document.getElementById('theme').addEventListener('click', () => {
  const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = t; try { localStorage.setItem('orpa-theme', t); } catch (e) { /* private mode */ }
  syncTheme(); render();
});
function syncTheme() { const dark = document.documentElement.dataset.theme === 'dark'; const b = $('#theme'); b.setAttribute('aria-pressed', dark); b.querySelector('span').textContent = dark ? 'Dark theme on' : 'Dark theme off'; }
syncTheme();
boot();
