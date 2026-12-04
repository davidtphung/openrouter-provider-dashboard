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

// Sortable table. cols: {key,label,get(row)->sortable value,fmt(row)->html,num,title}. Returns {el,update(rows)}.
export function mountTable(el, { cols, rows, sortKey, dir = 'desc', onRow, search = true, limit = 100, placeholder = 'Filter rows' }) {
  const st = { sortKey, dir, q: '', all: false, rows };
  el.innerHTML = '';
  const bar = document.createElement('div'); bar.className = 'tbar';
  const input = document.createElement('input'); input.type = 'search'; input.placeholder = placeholder; input.setAttribute('aria-label', placeholder);
  const count = document.createElement('span'); count.className = 'muted tcount';
  if (search) bar.append(input); bar.append(count);
  const wrap = document.createElement('div'); wrap.className = 'twrap';
  const table = document.createElement('table'); wrap.append(table);
  const more = document.createElement('button'); more.className = 'btn ghost'; more.textContent = 'Show all rows';
  el.append(bar, wrap, more);
  const text = (r) => cols.map((c) => String(c.get(r) ?? '')).join(' ').toLowerCase();
  function draw() {
    const col = cols.find((c) => c.key === st.sortKey) || cols[0];
    let rs = st.rows.filter((r) => !st.q || text(r).includes(st.q));
    const sgn = st.dir === 'asc' ? 1 : -1;
    rs = rs.slice().sort((a, b) => {
      const x = col.get(a), y = col.get(b);
      if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1;
      return (typeof x === 'string' ? x.localeCompare(y) : x - y) * sgn;
    });
    const shown = st.all ? rs : rs.slice(0, limit);
    table.innerHTML = '<thead><tr>' + cols.map((c) => `<th data-k="${c.key}" class="${c.num ? 'num' : ''} ${c.key === st.sortKey ? 'sorted ' + st.dir : ''}" title="${esc(c.title || '')}" tabindex="0" role="columnheader" aria-sort="${c.key === st.sortKey ? (st.dir === 'asc' ? 'ascending' : 'descending') : 'none'}">${esc(c.label)}</th>`).join('') + '</tr></thead><tbody>' +
      shown.map((r, i) => `<tr data-i="${i}" class="${onRow ? 'click' : ''}">` + cols.map((c) => `<td class="${c.num ? 'num' : ''}">${c.fmt ? c.fmt(r) : esc(c.get(r))}</td>`).join('') + '</tr>').join('') + '</tbody>';
    count.textContent = `${rs.length.toLocaleString()} row${rs.length === 1 ? '' : 's'}`;
    more.style.display = rs.length > shown.length ? '' : 'none';
    more.textContent = `Show all ${rs.length.toLocaleString()} rows`;
    table._shown = shown;
  }
  table.addEventListener('click', (e) => {
    const th = e.target.closest('th[data-k]');
    if (th) { const k = th.dataset.k; if (st.sortKey === k) st.dir = st.dir === 'asc' ? 'desc' : 'asc'; else { st.sortKey = k; st.dir = cols.find((c) => c.key === k).num ? 'desc' : 'asc'; } draw(); return; }
    const tr = e.target.closest('tbody tr'); if (tr && onRow && !e.target.closest('a')) onRow(table._shown[+tr.dataset.i]);
  });
  table.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('th[data-k]')) e.target.click(); });
  input.addEventListener('input', () => { st.q = input.value.trim().toLowerCase(); draw(); });
  more.addEventListener('click', () => { st.all = true; draw(); });
  draw();
  return { update(r) { st.rows = r; draw(); } };
}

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
    let s = `<svg width="${W}" height="${h}" viewBox="0 0 ${W} ${h}" role="img" aria-label="${esc(yTitle)}">`;
    for (let k = 0; k <= 4; k++) { const v = (max * k) / 4, y = pad.t + ih - (v / max) * ih; s += `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y}" y2="${y}" class="grid"/>` + axisText(pad.l - 6, y + 3, Math.round(v), 'end'); }
    items.forEach((it, i) => {
      const x = pad.l + i * bw + bw * 0.16, w = bw * 0.68; const ha = (it.a / max) * ih, hb = ((it.b || 0) / max) * ih;
      s += `<rect x="${x}" y="${pad.t + ih - ha}" width="${w}" height="${ha}" class="bar-a"><title>${esc(it.label)}: ${it.a}${stacked ? ' ' + legend[0] : ''}</title></rect>`;
      if (stacked) s += `<rect x="${x}" y="${pad.t + ih - ha - hb}" width="${w}" height="${hb}" class="bar-b"><title>${esc(it.label)}: ${it.b} ${legend[1]}</title></rect>`;
      const tot = it.a + (it.b || 0);
      s += axisText(x + w / 2, pad.t + ih - ha - hb - 4, tot) + axisText(x + w / 2, h - 18, it.label);
    });
    s += '</svg>';
    if (stacked) s += `<div class="legend"><span class="dot a"></span>${esc(legend[0])}<span class="dot b"></span>${esc(legend[1])}</div>`;
    el.innerHTML = s;
  });
}

export function hbars(el, items, { fmt = (v) => v, max } = {}) {
  const m = max || Math.max(1, ...items.map((i) => i.v));
  el.innerHTML = '<div class="hb">' + items.map((i) => `<div class="hb-row"><span class="hb-l" title="${esc(i.label)}">${esc(i.label)}</span><span class="hb-t"><span class="hb-f" style="width:${(Math.max(0, i.v) / m) * 100}%"></span></span><span class="hb-v">${fmt(i.v)}</span></div>`).join('') + '</div>';
}

// scatter: pts {x(ms), y, ow, label}
export function scatter(el, pts, { x0, x1, h = 260, yTitle = 'Provider count' } = {}) {
  track(el, () => {
    const W = wOf(el); const pad = { l: 34, r: 12, t: 12, b: 34 }; const iw = W - pad.l - pad.r, ih = h - pad.t - pad.b;
    const ymax = Math.max(4, ...pts.map((p) => p.y)); const sx = (v) => pad.l + ((v - x0) / (x1 - x0)) * iw, sy = (v) => pad.t + ih - (v / ymax) * ih;
    const nt = W < 420 ? 2 : 4;
    let s = `<svg width="${W}" height="${h}" viewBox="0 0 ${W} ${h}" role="img" aria-label="${esc(yTitle)} by launch date">`;
    for (let k = 0; k <= 4; k++) { const v = Math.round((ymax * k) / 4); s += `<line x1="${pad.l}" x2="${W - pad.r}" y1="${sy(v)}" y2="${sy(v)}" class="grid"/>` + axisText(pad.l - 6, sy(v) + 3, v, 'end'); }
    for (let k = 0; k <= nt; k++) { const t = x0 + ((x1 - x0) * k) / nt; s += axisText(Math.min(W - 18, Math.max(pad.l + 12, sx(t))), h - 14, new Date(t).toLocaleDateString('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric' })); }
    for (const p of pts) s += `<circle cx="${sx(p.x)}" cy="${sy(p.y)}" r="4.5" class="${p.ow ? 'pt-a' : 'pt-b'}"><title>${esc(p.label)}: ${p.y} providers${p.ow ? ' (open-weight)' : ''}</title></circle>`;
    s += '</svg><div class="legend"><span class="dot a"></span>Open-weight<span class="dot hollow"></span>Not flagged open-weight</div>';
    el.innerHTML = s;
  });
}
