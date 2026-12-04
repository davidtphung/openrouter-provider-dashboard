// Provider Scout: a browser agent that pulls live OpenRouter data, runs the playbook's plays and writes this week's call list.
// Tools it uses: OpenRouter public API (live, CORS open), the crawler's usage snapshot (demand weights), and optionally an LLM
// through OpenRouter with a key the visitor pastes in. The key lives only in this page's memory: never stored, never sent anywhere else.
import { loadSample, loadLive, loadUsage } from './data.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtInt = (n) => (n == null ? 'n/a' : Math.round(n).toLocaleString('en-US'));
const S = { ds: null, usage: null, calls: [], providers: [], running: false };

function log(msg, kind = '') {
  const li = document.createElement('li'); li.className = kind;
  li.innerHTML = `<span class="t">${new Date().toLocaleTimeString('en-US', { hour12: false })}</span> ${msg}`;
  $('#trace').appendChild(li); li.scrollIntoView({ block: 'nearest' });
}

async function run(mode) {
  if (S.running) return; S.running = true; $('#trace').innerHTML = ''; $('#out').innerHTML = ''; $('#go').disabled = true;
  try {
    log('Goal: find the providers to call this week and the play for each, from the Provider Acceleration playbook.');
    log('Tool <code>usage_snapshot</code>: reading the crawler\'s demand data (request counts per model)...');
    S.usage = await loadUsage().catch(() => null);
    const perf = (S.usage && S.usage.usage && S.usage.usage.performance) || [];
    log(perf.length ? `Got request counts for ${perf.length} models, crawled ${esc(S.usage.fetched_at)}.` : 'No usage snapshot reachable. Demand weights fall back to provider count.', perf.length ? 'ok' : 'warn');
    if (mode === 'live') {
      log('Tool <code>openrouter_api</code>: GET /models, /providers, then /models/{id}/endpoints for every model...');
      try {
        S.ds = await loadLive((d, t) => { $('#prog').style.width = (d / t) * 100 + '%'; $('#progl').textContent = `endpoints ${d}/${t}`; });
        log(`Live pull done: ${S.ds.models.length} models, ${S.ds.stats.requests} requests, ${S.ds.stats.failed} failed, ${(S.ds.stats.ms / 1000).toFixed(1)}s.`, 'ok');
      } catch (e) {
        log(`Live pull failed (${esc(e.message)}). Falling back to the frozen sample set.`, 'warn');
        S.ds = await loadSample();
      }
    } else {
      S.ds = await loadSample(); log(`Using the frozen sample set: ${esc(S.ds.label)}.`, 'warn');
    }
    analyse(perf);
    render();
    $('#ask').disabled = false;
  } catch (e) { log('Stopped: ' + esc(e.message || e), 'bad'); }
  S.running = false; $('#go').disabled = false;
}

function analyse(perf) {
  const ds = S.ds;
  const demand = new Map(perf.map((p) => [p.slug, p.request_count || 0]));
  const models = ds.models.map((m) => ({ ...m, eps: ds.endpoints[m.id] || [], req: m.id.includes(':') ? null : (demand.get(m.slug) ?? null), author: m.id.split('/')[0] }));
  const live = models.filter((m) => m.eps.length);
  log(`Thinking: ${live.length} models have at least one live endpoint. Scoring four plays: Model Gap, Early Warning, Quality Clearance, Cache Uplift.`);

  // Which providers already serve each author's models (affinity for recruiting a second host)
  const authorProv = {};
  live.forEach((m) => m.eps.forEach((e) => { (authorProv[m.author] ||= new Set()).add(e.prov); }));
  const w = (m) => (m.req != null ? m.req : 0);
  const calls = [];

  live.forEach((m) => {
    const provs = new Set(m.eps.map((e) => e.prov));
    // Model Gap: open-weight, 2 or fewer hosts
    if (m.ow && provs.size <= 2 && !m.id.includes(':')) {
      const cands = [...(authorProv[m.author] || [])].filter((p) => !provs.has(p)).slice(0, 3);
      calls.push({ pri: 1, play: 'Model Gap', model: m, prov: cands.length ? cands.join(', ') : 'Open recruit', signal: `${provs.size} provider${provs.size > 1 ? 's' : ''} on an open-weight model`,
        why: cands.length ? `These hosts already serve other ${m.author} models, so adding this one is a small lift.` : 'No host serves other models from this author yet: open recruiting.', w: w(m) * 1.2 + 1 });
    }
    const toolPeers = m.eps.filter((e) => e.tools).length;
    const cachePeers = m.eps.filter((e) => e.cr != null).length;
    m.eps.forEach((e) => {
      const bits = [];
      if (e.st != null && e.st < 0) bits.push('status ' + e.st);
      if (e.u30 != null && e.u30 < 95) bits.push('30-min uptime ' + e.u30.toFixed(1) + '%');
      if (e.u1d != null && e.u1d < 95) bits.push('1-day uptime ' + e.u1d.toFixed(1) + '%');
      if (bits.length) calls.push({ pri: 1, play: 'Early Warning', model: m, prov: e.prov + (e.tag ? ` (${e.tag})` : ''), signal: bits.join(', '),
        why: 'Failed tries cost price and wait, so the router moves share away until it recovers. Send the error and 429 timeline.', w: w(m) + 1 });
      if (!e.tools && toolPeers >= 2) calls.push({ pri: 2, play: 'Quality Clearance', model: m, prov: e.prov + (e.tag ? ` (${e.tag})` : ''), signal: `no tool calling; ${toolPeers} of ${m.eps.length} peers support it`,
        why: 'Agent traffic needs tools. Peers on the same model already pass, so this is a fixable gap.', w: w(m) * 0.6 + 0.5 });
      if (e.cr == null && cachePeers >= Math.ceil(m.eps.length / 2) && m.eps.length >= 3) calls.push({ pri: 3, play: 'Cache Uplift', model: m, prov: e.prov + (e.tag ? ` (${e.tag})` : ''), signal: `no cache-read price; ${cachePeers} of ${m.eps.length} peers offer one`,
        why: 'Routing scores effective price, so caching lowers its real cost without cutting list price.', w: w(m) * 0.3 + 0.2 });
    });
  });
  calls.sort((a, b) => a.pri - b.pri || b.w - a.w);
  S.calls = calls;
  const byProv = {};
  calls.filter((c) => c.play !== 'Model Gap').forEach((c) => { const p = c.prov.split(' (')[0]; (byProv[p] ||= { name: p, n: 0, plays: new Set(), w: 0 }); byProv[p].n++; byProv[p].plays.add(c.play); byProv[p].w += c.w; });
  S.providers = Object.values(byProv).sort((a, b) => b.w - a.w);
  const count = (p) => calls.filter((c) => c.play === p).length;
  log(`Found ${count('Early Warning')} Early Warning, ${count('Model Gap')} Model Gap, ${count('Quality Clearance')} Quality Clearance and ${count('Cache Uplift')} Cache Uplift flags. Ranking by the model's request count.`, 'ok');
  if (calls[0]) log(`Top call: <b>${esc(calls[0].play)}</b> on ${esc(calls[0].model.name)} (${esc(calls[0].prov)}).`, 'ok');
}

function render() {
  const top = S.calls.slice(0, 30);
  const pill = (p) => `<span class="chip p${p}">P${p}</span>`;
  $('#out').innerHTML = `
    <div class="kpis">
      ${['Early Warning', 'Model Gap', 'Quality Clearance', 'Cache Uplift'].map((p) => `<div class="kpi${p === 'Early Warning' ? ' hot' : ''}"><div class="kv">${S.calls.filter((c) => c.play === p).length}</div><div class="kl">${p}</div></div>`).join('')}
    </div>
    <section class="card"><h3>This week's call list <span class="count">${top.length} of ${S.calls.length}</span></h3>
      <p class="cap">Ranked by priority, then by the model's request count from OpenRouter's public rankings data (crawler snapshot). Variants such as :free and :tee carry no demand weight. ${S.ds.mode === 'live' ? 'Live data, fetched just now.' : 'Frozen sample set.'} Plays and thresholds are EXAMPLE logic from the playbook.</p>
      <div class="twrap"><table><thead><tr><th>Priority</th><th>Play</th><th>Model</th><th>Who to call</th><th>Signal</th><th class="num">Requests</th><th>Why</th></tr></thead><tbody>
      ${top.map((c) => `<tr><td>${pill(c.pri)}</td><td>${esc(c.play)}</td><td><a href="https://openrouter.ai/${esc(c.model.id)}" target="_blank" rel="noopener">${esc(c.model.name)}</a><span class="sub">${esc(c.model.id)}</span></td><td>${esc(c.prov)}</td><td>${esc(c.signal)}</td><td class="num">${fmtInt(c.model.req)}</td><td class="muted">${esc(c.why)}</td></tr>`).join('')}
      </tbody></table></div></section>
    <section class="card" style="margin-top:12px"><h3>Providers with the most open flags</h3><p class="cap">Who would get a scorecard review first.</p>
      <div class="twrap"><table><thead><tr><th>Provider</th><th class="num">Flags</th><th>Plays</th></tr></thead><tbody>
      ${S.providers.slice(0, 12).map((p) => `<tr><td>${esc(p.name)}</td><td class="num">${p.n}</td><td>${esc([...p.plays].join(', '))}</td></tr>`).join('')}
      </tbody></table></div></section>`;
}

async function ask() {
  const key = $('#key').value.trim(); const q = $('#q').value.trim(); const model = $('#model').value.trim() || 'openai/gpt-oss-120b';
  if (!S.calls.length) { $('#answer').textContent = 'Run the agent first so it has data to reason over.'; return; }
  if (!key) { $('#answer').textContent = 'Paste your own OpenRouter API key to ask questions. It stays in this tab only.'; return; }
  const brief = S.calls.slice(0, 40).map((c) => ({ priority: c.pri, play: c.play, model: c.model.id, provider: c.prov, signal: c.signal, request_count: c.model.req }));
  $('#answer').textContent = 'Thinking...'; log(`Tool <code>llm</code>: asking ${esc(model)} via OpenRouter with the top ${brief.length} flags as context.`);
  try {
    const r = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', 'X-Title': 'Provider Scout (David T Phung prototype)' },
      body: JSON.stringify({ model, messages: [
        { role: 'system', content: 'You are Provider Scout, a scaled partnerships analyst for an LLM routing marketplace. The router scores providers on Routing Cost: (effective price + cost of waiting) / success rate, with penalties for 429s, provider errors and malformed tool calls. Plays: Early Warning, Reliability Recovery, Capacity Unlock, Latency Sprint, Cache Uplift, Quality Clearance, Model Gap, Launch Day. Never recommend discounting as the fix. Answer only from the data given; say when data is missing. Be concise and concrete.' },
        { role: 'user', content: 'Flags from live data (JSON):\n' + JSON.stringify(brief) + '\n\nQuestion: ' + q },
      ] }),
    });
    const j = await r.json();
    if (!r.ok) throw new Error((j.error && j.error.message) || 'HTTP ' + r.status);
    $('#answer').textContent = (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '(empty answer)';
    log('Answer received.', 'ok');
  } catch (e) { $('#answer').textContent = 'The model call failed: ' + e.message; log('LLM call failed: ' + esc(e.message), 'bad'); }
}

$('#go').addEventListener('click', () => run(document.querySelector('input[name=mode]:checked').value));
$('#ask').addEventListener('click', ask);
const startMode = new URLSearchParams(location.search).get('mode') === 'sample' ? 'sample' : 'live';
document.querySelector(`input[name=mode][value=${startMode}]`).checked = true;
run(startMode);
