// Small UI helpers: escaping, formatting, sortable table, SVG charts. No dependencies.
export const esc = (s) => String(s ?? '').replace(/[\u2013\u2014]/g, '-').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const GAP = '<span class="gap" title="Not provided by the API or not public. Left empty on purpose.">GAP</span>';
export const EX = '<span class="tag ex" title="Logic or score defined in the playbook. Not published by OpenRouter.">EXAMPLE</span>';
export const fmtInt = (n) => (n == null ? GAP : n.toLocaleString('en-US'));
export const fmtPct = (n, d = 1) => (n == null ? GAP : n.toFixed(d) + '%');
export const fmtUsd = (n, d = 3) => (n == null ? GAP : '$' + n.toFixed(d));
export const fmtDate = (sec) => new Date(sec * 1000).toLocaleDateString('en-US', { timeZone: 'America/Los_Angeles', year: 'numeric', month: 'short', day: 'numeric' });
export const fmtTok = (n) => (n == null ? GAP : n >= 1e12 ? (n / 1e12).toFixed(n >= 1e13 ? 1 : 2) + 'T' : n >= 1e9 ? (n / 1e9).toFixed(n >= 1e11 ? 0 : 1) + 'B' : n >= 1e6 ? (n / 1e6).toFixed(0) + 'M' : String(n));
export const fmtChg = (c) => (c == null ? GAP : (c >= 0 ? '+' : '') + (c * 100).toFixed(1) + '%');
export const fmtTime = (ms) => new Date(ms).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' PST';

// Sortable, filterable table. Header buttons sort (aria-sort on th). If onRow is given, the first cell becomes a button that opens detail.
let tid = 0;
export function mountTable(el, { cols, rows, sortKey, dir = 'desc', onRow, search = true, limit = 100, placeholder = 'Filter rows', caption }) {
  const st = { sortKey, dir, q: '', all: false, rows };
  const id = 'tbl' + ++tid;
  const heading = caption || (el.closest('section') && el.closest('section').querySelector('h3') ? el.closest('section').querySelector('h3').textContent : (document.querySelector('#view .lead h2') || {}).textContent || 'Data table');
  el.innerHTML = '';
  const bar = document.createElement('div'); bar.className = 'tbar';
  if (search) bar.innerHTML = `<label class="flt" for="${id}-q"><span>Filter</span><input id="${id}-q" type="search" placeholder="${esc(placeholder)}" autocomplete="off"></label>`;
  const count = document.createElement('span'); count.className = 'muted tcount'; count.setAttribute('role', 'status'); count.setAttribute('aria-live', 'polite');
  bar.append(count);
  const wrap = document.createElement('div'); wrap.className = 'twrap'; wrap.tabIndex = 0; wrap.setAttribute('role', 'region'); wrap.setAttribute('aria-label', heading.trim() + ' (scrolls sideways)');
  const table = document.createElement('table'); wrap.append(table);
  const more = document.createElement('button'); more.type = 'button'; more.className = 'btn ghost more';
  el.append(bar, wrap, more);
  const input = bar.querySelector('input');
  const text = (r) => cols.map((c) => String(c.get(r) ?? '')).join(' ').toLowerCase();
  function draw(focusKey) {
    const col = cols.find((c) => c.key === st.sortKey) || cols[0];
    let rs = st.rows.filter((r) => !st.q || text(r).includes(st.q));
    const sgn = st.dir === 'asc' ? 1 : -1;
    rs = rs.slice().sort((a, b) => {
      const x = col.get(a), y = col.get(b);
      if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1;
      return (typeof x === 'string' ? x.localeCompare(y) : x - y) * sgn;
    });
    const shown = st.all ? rs : rs.slice(0, limit);
    const cap = `<caption class="sr">${esc(heading.trim())}. Sorted by ${esc(col.label)}, ${st.dir === 'asc' ? 'ascending' : 'descending'}. ${onRow ? 'Use the button in the first column to open detail.' : ''}</caption>`;
    table.innerHTML = cap + '<thead><tr>' + cols.map((c) => { const on = c.key === st.sortKey; return `<th scope="col" class="${c.num ? 'num' : ''} ${on ? 'sorted ' + st.dir : ''}" aria-sort="${on ? (st.dir === 'asc' ? 'ascending' : 'descending') : 'none'}"><button type="button" class="sort" data-k="${c.key}" ${c.title ? `title="${esc(c.title)}"` : ''}>${esc(c.label)}<span class="arr" aria-hidden="true"></span></button></th>`; }).join('') + '</tr></thead><tbody>' +
      shown.map((r, i) => `<tr data-i="${i}" class="${onRow ? 'click' : ''}">` + cols.map((c, j) => {
        const inner = c.fmt ? c.fmt(r) : esc(c.get(r));
        if (j === 0) return `<th scope="row" class="${c.num ? 'num' : ''}">${onRow && !/<a\s/.test(inner) ? `<button type="button" class="rowbtn" data-i="${i}">${inner}<span class="sr">, open detail</span></button>` : inner}</th>`;
        return `<td class="${c.num ? 'num' : ''}">${inner}</td>`;
      }).join('') + '</tr>').join('') + '</tbody>';
    count.textContent = `${rs.length.toLocaleString()} row${rs.length === 1 ? '' : 's'}${rs.length > shown.length ? `, showing ${shown.length}` : ''}`;
    more.hidden = rs.length <= shown.length;
    more.textContent = `Show all ${rs.length.toLocaleString()} rows`;
    table._shown = shown;
    if (focusKey) { const b = table.querySelector(`button.sort[data-k="${focusKey}"]`); if (b) b.focus(); }
  }
  table.addEventListener('click', (e) => {
    const sb = e.target.closest('button.sort');
    if (sb) { const k = sb.dataset.k; if (st.sortKey === k) st.dir = st.dir === 'asc' ? 'desc' : 'asc'; else { st.sortKey = k; st.dir = cols.find((c) => c.key === k).num ? 'desc' : 'asc'; } draw(k); return; }
    if (!onRow || e.target.closest('a')) return;
    const tr = e.target.closest('tbody tr'); if (tr) onRow(table._shown[+tr.dataset.i]);
  });
  if (input) input.addEventListener('input', () => { st.q = input.value.trim().toLowerCase(); draw(); });
  more.addEventListener('click', () => { st.all = true; draw(); });
  draw();
  return { update(r) { st.rows = r; draw(); } };
}

// Text alternative for a chart: a collapsible data table with the same numbers.
export const dataTable = (title, head, rows) => `<details class="dt"><summary>Show data for ${esc(title)}</summary><div class="twrap" tabindex="0" role="region" aria-label="${esc(title)} data"><table><caption class="sr">${esc(title)}</caption><thead><tr>${head.map((h, i) => `<th scope="col" class="${i ? 'num' : ''}">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c, i) => (i ? `<td class="num">${esc(c)}</td>` : `<th scope="row">${esc(c)}</th>`)).join('')}</tr>`).join('')}</tbody></table></div></details>`;

// ---------- charts (inline SVG, redrawn at the container's real pixel width so text stays readable on phones) ----------
const registry = [];
export function resetCharts() { registry.length = 0; }
let lastW = window.innerWidth;
window.addEventListener('resize', () => { if (window.innerWidth === lastW) return; lastW = window.innerWidth; registry.forEach((r) => r.el.isConnected && r.draw()); });
const track = (el, draw) => { draw(); registry.push({ el, draw }); };
const axisText = (x, y, t, a = 'middle') => `<text x="${x}" y="${y}" text-anchor="${a}" class="ax">${esc(t)}</text>`;
const wOf = (el) => Math.max(260, Math.floor(el.clientWidth || 640));

// vertical columns; items {label, a, b?}. a = accent (open-weight), b = grey (other). If no b, single series.
export function columns(el, items, { h = 230, legend = ['Open-weight', 'Other'], yTitle = '' } = {}) {
  track(el, () => {
    const W = wOf(el); const pad = { l: 34, r: 6, t: 14, b: 36 }; const iw = W - pad.l - pad.r, ih = h - pad.t - pad.b;
    const stacked = items.some((i) => i.b != null);
    const max = Math.max(1, ...items.map((i) => i.a + (i.b || 0)));
    const bw = iw / items.length;
    let s = `<svg width="${W}" height="${h}" viewBox="0 0 ${W} ${h}" role="img" aria-label="${esc(yTitle)}. ${esc(items.map((i) => i.label + ': ' + (i.a + (i.b || 0))).join(', '))}. Data table below.">`;
    for (let k = 0; k <= 4; k++) { const v = (max * k) / 4, y = pad.t + ih - (v / max) * ih; s += `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y}" y2="${y}" class="grid"/>` + axisText(pad.l - 6, y + 3, Math.round(v), 'end'); }
    items.forEach((it, i) => {
      const x = pad.l + i * bw + bw * 0.16, w = bw * 0.68; const ha = (it.a / max) * ih, hb = ((it.b || 0) / max) * ih;
      s += `<rect x="${x}" y="${pad.t + ih - ha}" width="${w}" height="${ha}" class="bar-a"><title>${esc(it.label)}: ${it.a}${stacked ? ' ' + legend[0] : ''}</title></rect>`;
      if (stacked) s += `<rect x="${x}" y="${pad.t + ih - ha - hb}" width="${w}" height="${hb}" class="bar-b"><title>${esc(it.label)}: ${it.b} ${legend[1]}</title></rect>`;
      const tot = it.a + (it.b || 0);
      s += axisText(x + w / 2, pad.t + ih - ha - hb - 4, tot) + axisText(x + w / 2, h - 18, it.label);
    });
    s += '</svg>';
    if (stacked) s += `<div class="legend" aria-hidden="true"><span class="dot a"></span>${esc(legend[0])}<span class="dot b"></span>${esc(legend[1])}</div>`;
    s += dataTable(yTitle || 'chart', stacked ? ['Bucket', legend[0], legend[1], 'Total'] : ['Bucket', 'Count'], items.map((i) => (stacked ? [i.label, i.a, i.b, i.a + i.b] : [i.label, i.a])));
    el.innerHTML = s;
  });
}

export function hbars(el, items, { fmt = (v) => v, max } = {}) {
  const m = max || Math.max(1, ...items.map((i) => i.v));
  el.innerHTML = '<div class="hb" role="list">' + items.map((i) => `<div class="hb-row" role="listitem" aria-label="${esc(i.label)}: ${esc(String(fmt(i.v)).replace(/<[^>]+>/g, ''))}"><span class="hb-l" aria-hidden="true" title="${esc(i.label)}">${esc(i.label)}</span><span class="hb-t" aria-hidden="true"><span class="hb-f" style="width:${(Math.max(0, i.v) / m) * 100}%"></span></span><span class="hb-v" aria-hidden="true">${fmt(i.v)}</span></div>`).join('') + '</div>';
}

// scatter: pts {x(ms), y, ow, label}
export function scatter(el, pts, { x0, x1, h = 260, yTitle = 'Provider count' } = {}) {
  track(el, () => {
    const W = wOf(el); const pad = { l: 34, r: 12, t: 12, b: 34 }; const iw = W - pad.l - pad.r, ih = h - pad.t - pad.b;
    const ymax = Math.max(4, ...pts.map((p) => p.y)); const sx = (v) => pad.l + ((v - x0) / (x1 - x0)) * iw, sy = (v) => pad.t + ih - (v / ymax) * ih;
    const nt = W < 420 ? 2 : 4;
    let s = `<svg width="${W}" height="${h}" viewBox="0 0 ${W} ${h}" role="img" aria-label="${esc(yTitle)} by launch date for ${pts.length} models, ${pts.filter((p) => p.ow).length} open-weight. Highest: ${esc(pts.slice().sort((a, b) => b.y - a.y).slice(0, 3).map((p) => p.label + ' ' + p.y).join(', '))}. Data table below.">`;
    for (let k = 0; k <= 4; k++) { const v = Math.round((ymax * k) / 4); s += `<line x1="${pad.l}" x2="${W - pad.r}" y1="${sy(v)}" y2="${sy(v)}" class="grid"/>` + axisText(pad.l - 6, sy(v) + 3, v, 'end'); }
    for (let k = 0; k <= nt; k++) { const t = x0 + ((x1 - x0) * k) / nt; s += axisText(Math.min(W - 18, Math.max(pad.l + 12, sx(t))), h - 14, new Date(t).toLocaleDateString('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric' })); }
    for (const p of pts) s += `<circle cx="${sx(p.x)}" cy="${sy(p.y)}" r="4.5" class="${p.ow ? 'pt-a' : 'pt-b'}"><title>${esc(p.label)}: ${p.y} providers${p.ow ? ' (open-weight)' : ''}</title></circle>`;
    s += '</svg><div class="legend" aria-hidden="true"><span class="dot a"></span>Open-weight<span class="dot hollow"></span>Not flagged open-weight</div>';
    s += dataTable(yTitle + ' by launch date', ['Model', 'Created', 'Providers', 'Open-weight'], pts.slice().sort((a, b) => b.x - a.x).map((p) => [p.label, new Date(p.x).toLocaleDateString('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric', year: 'numeric' }), p.y, p.ow ? 'yes' : 'no']));
    el.innerHTML = s;
  });
}
