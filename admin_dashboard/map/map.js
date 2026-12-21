// TrailSafe system map viewer. Made by app/docs/tools/export-map-for-console.js from app/docs/system-map.html: edit the map there, not here.
// It holds no map data. The owner console (signed in) fetches the data from owner-api and hands it over as window.parent.__systemMap.
{
let D = null
try { D = window.parent !== window ? window.parent.__systemMap : null } catch { D = null }   // another site framing this page cannot reach it
if (!D) { document.body.innerHTML = '<p style="padding:24px">Open the system map from the owner console.</p>' } else {
const { COLUMNS, BOXES, LINKS, ISSUES, REVIEWS, NEXT_REVIEW, HISTORY } = D;

// ===================== DRAWING =====================
const TYPES = { opens: '#c9d3b8', data: '#f2a33a', events: '#5fc48a', affects: '#e08a63' };
const TYPE_LABEL = { opens: 'opens (screen to screen)', data: 'data (reads or writes)', events: 'events (wakes or notifies)', affects: 'affects (changes state)' };
const byId = Object.fromEntries(BOXES.map((b) => [b.id, b]));
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const openIssues = (id) => ISSUES.filter((i) => i.status === 'Open' && i.boxes.includes(id));
const W = 212, H = 52, CW = 290, GAP = 14, TOP = 60;

// positions: stack boxes in each column
const colCount = {};
for (const b of BOXES) { const n = colCount[b.col] = (colCount[b.col] ?? 0); b.x = b.col * CW + 20; b.y = TOP + n * (H + GAP); colCount[b.col]++ }

const svg = d3.select('#svg');
const root = svg.append('g');
const zoom = d3.zoom().scaleExtent([0.2, 3]).on('zoom', (e) => root.attr('transform', e.transform));
svg.call(zoom).on('dblclick.zoom', null);

root.selectAll('text.col').data(COLUMNS).join('text').attr('class', 'col').attr('x', (_, i) => i * CW + 20).attr('y', 34).text((d) => d);

const shown = { opens: true, data: true, events: true, affects: true };
const linkG = root.append('g');
const pathOf = (l) => {
  const a = byId[l.s], b = byId[l.t];
  const fwd = b.x >= a.x;
  const x1 = fwd ? a.x + W : a.x, y1 = a.y + H / 2, x2 = fwd ? b.x : b.x + W, y2 = b.y + H / 2;
  const same = a.col === b.col;
  const dx = same ? 60 : Math.max(40, Math.abs(x2 - x1) / 2);
  if (same) return `M${a.x + W},${y1} C${a.x + W + dx},${y1} ${b.x + W + dx},${y2} ${b.x + W},${y2}`;
  return `M${x1},${y1} C${x1 + (fwd ? dx : -dx)},${y1} ${x2 - (fwd ? dx : -dx)},${y2} ${x2},${y2}`;
};
const links = linkG.selectAll('path').data(LINKS).join('path').attr('class', 'link').attr('d', pathOf).attr('stroke', (l) => TYPES[l.type])
  .attr('marker-end', (l) => `url(#arrow-${l.type})`);
links.append('title').text((l) => `${byId[l.s].name} → ${byId[l.t].name}: ${l.label} (${l.ref})`);

const defs = svg.append('defs');
for (const [k, c] of Object.entries(TYPES)) defs.append('marker').attr('id', `arrow-${k}`).attr('viewBox', '0 0 10 10').attr('refX', 9).attr('refY', 5)
  .attr('markerWidth', 6).attr('markerHeight', 6).attr('orient', 'auto-start-reverse').append('path').attr('d', 'M0,0 L10,5 L0,10 z').attr('fill', c);

const boxes = root.append('g').selectAll('g').data(BOXES).join('g').attr('class', 'box').attr('transform', (b) => `translate(${b.x},${b.y})`)
  .attr('tabindex', 0).attr('role', 'button').attr('aria-label', (b) => b.name).style('cursor', 'pointer');
boxes.append('rect').attr('width', W).attr('height', H).attr('rx', 8);
boxes.append('text').attr('x', 10).attr('y', 21).text((b) => b.name.length > 30 ? b.name.slice(0, 29) + '…' : b.name);
boxes.append('text').attr('class', 'k').attr('x', 10).attr('y', 39).text((b) => b.kind.length > 36 ? b.kind.slice(0, 35) + '…' : b.kind);
boxes.filter((b) => openIssues(b.id).length).append('circle').attr('class', 'flag').attr('cx', W - 10).attr('cy', 10).attr('r', 6)
  .append('title').text((b) => `${openIssues(b.id).length} open issue(s)`);

let selected = null;
function applyVisibility() {
  links.style('display', (l) => shown[l.type] ? null : 'none');
}
function highlight(id) {
  selected = id;
  if (!id) { boxes.classed('dim', false).classed('sel', false); links.classed('dim', false).classed('hl', false); return }
  const near = new Set([id]);
  for (const l of LINKS) if (shown[l.type] && (l.s === id || l.t === id)) { near.add(l.s); near.add(l.t) }
  boxes.classed('dim', (b) => !near.has(b.id)).classed('sel', (b) => b.id === id);
  links.classed('hl', (l) => l.s === id || l.t === id).classed('dim', (l) => !(l.s === id || l.t === id));
}
const fileLink = (f) => `<code>${esc(f)}</code>`;
function panel(id) {
  const b = byId[id], side = document.getElementById('side');
  if (!b) { side.classList.remove('open'); side.innerHTML = ''; return }
  const outs = LINKS.filter((l) => l.s === id), ins = LINKS.filter((l) => l.t === id);
  const li = (l, other) => `<li><a data-go="${esc(other)}">${esc(byId[other].name)}</a> · <span style="color:${TYPES[l.type]}">${esc(l.type)}</span> · ${esc(l.label)}<br>${fileLink(l.ref)}</li>`;
  const iss = ISSUES.filter((i) => i.boxes.includes(id));
  const h = HISTORY[id];
  side.innerHTML = `<button class="close" id="x" aria-label="Close">×</button><h2>${esc(b.name)}</h2><div class="sub">${esc(COLUMNS[b.col])} · ${esc(b.kind)}</div>
    <p>${esc(b.summary)}</p>
    <h3>Files</h3><ul>${b.files.map((f) => `<li>${fileLink(f)}</li>`).join('')}</ul>
    <h3>Connections out</h3><ul>${outs.map((l) => li(l, l.t)).join('') || '<li>None</li>'}</ul>
    <h3>Connections in</h3><ul>${ins.map((l) => li(l, l.s)).join('') || '<li>None</li>'}</ul>
    <h3>Data read</h3><p>${esc(b.reads.join(', ') || 'None')}</p><h3>Data written</h3><p>${esc(b.writes.join(', ') || 'None')}</p>
    <h3>Security notes</h3><p>${esc(b.security || 'None noted.')}</p>
    <h3>Known issues</h3><ul>${iss.map((i) => `<li><span class="pill ${esc(i.sev)}">${esc(i.id)}</span> <span class="${esc(i.status)}">${esc(i.status)}</span> ${esc(i.title)}</li>`).join('') || '<li>None</li>'}</ul>
    <h3>Git history</h3>${h ? `<p>Added ${esc(h.added)} · last changed ${esc(h.last)}</p><ul>${h.recent.map((c) => `<li><code>${esc(c.h)}</code> ${esc(c.d)} ${esc(c.s)}</li>`).join('')}</ul>` : '<p>Run docs/tools/update-map-history.js to fill this in.</p>'}`;
  side.classList.add('open');
  side.querySelector('#x').onclick = () => select(null);
  side.querySelectorAll('[data-go]').forEach((a) => a.onclick = () => select(a.dataset.go));
}
function select(id) { highlight(id); panel(id) }
boxes.on('click', (e, b) => { e.stopPropagation(); select(b.id) }).on('keydown', (e, b) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(b.id) } });
svg.on('click', () => select(null));
addEventListener('keydown', (e) => { if (e.key === 'Escape') { select(null); q.value = ''; search() } });

function fit() {
  const el = document.getElementById('svg'), w = el.clientWidth || 1000, hgt = el.clientHeight || 600;
  const bb = root.node().getBBox();
  const k = Math.min(w / (bb.width + 40), hgt / (bb.height + 40), 1.4);
  svg.transition().duration(300).call(zoom.transform, d3.zoomIdentity.translate((w - bb.width * k) / 2 - bb.x * k, (hgt - bb.height * k) / 2 - bb.y * k).scale(k));
}
document.getElementById('fit').onclick = fit;

const q = document.getElementById('q');
function search() {
  const t = q.value.trim().toLowerCase();
  boxes.classed('hit', (b) => !!t && (b.name + ' ' + b.kind + ' ' + b.summary + ' ' + b.files.join(' ')).toLowerCase().includes(t));
}
q.addEventListener('input', search);

// legend with toggles
const lg = document.getElementById('legend');
lg.innerHTML = Object.keys(TYPES).map((k) => `<label><input type="checkbox" data-t="${k}" checked> <i style="background:${TYPES[k]}"></i> ${esc(TYPE_LABEL[k])}</label>`).join('') +
  '<label><span class="dot"></span> box has open issues</label>';
lg.querySelectorAll('input').forEach((c) => c.onchange = () => { shown[c.dataset.t] = c.checked; applyVisibility(); if (selected) highlight(selected) });

// tabs and lists
const nOpen = (pre) => ISSUES.filter((i) => i.status === 'Open' && pre.some((p) => i.id.startsWith(p))).length;
document.getElementById('c-bugs').textContent = nOpen(['BUG', 'REL']);
document.getElementById('c-sec').textContent = nOpen(['SEC']);
const boxLinks = (ids) => ids.map((id) => `<a data-box="${esc(id)}">${esc(byId[id]?.name ?? id)}</a>`).join(', ');
const issueRows = (list) => `<table class="stack"><thead><tr><th>ID</th><th>Severity</th><th>Status</th><th>Issue</th><th>Where</th><th>Found by</th><th>Boxes</th></tr></thead><tbody>${list.map((i) =>
  `<tr><td>${esc(i.id)}</td><td><span class="pill ${esc(i.sev)}">${esc(i.sev)}</span></td><td class="${esc(i.status)}">${esc(i.status)}</td><td><b>${esc(i.title)}</b><br>${esc(i.detail)}</td><td><code>${esc(i.where)}</code></td><td>${esc(i.found)}</td><td>${boxLinks(i.boxes)}</td></tr>`).join('')}</tbody></table>`;
document.getElementById('bugs').innerHTML = `<h2>Bugs and known issues</h2><p>Only problems that can be pointed to in code or on the live server. Nothing here was reproduced on a phone; "Reading" means found by reading the code. Same IDs as SYSTEM_MAP.md section 12.</p>${issueRows(ISSUES.filter((i) => !i.id.startsWith('SEC')))}`;
document.getElementById('sec').innerHTML = `<h2>Security</h2><p>Next review: <b>${esc(NEXT_REVIEW)}</b>.</p>${issueRows(ISSUES.filter((i) => i.id.startsWith('SEC')))}
  <h2 style="margin-top:24px">Security review log</h2><table class="stack"><thead><tr><th>Date</th><th>By</th><th>Scope</th><th>Result</th></tr></thead><tbody>${REVIEWS.map((r) => `<tr><td>${esc(r.date)}</td><td>${esc(r.by)}</td><td>${esc(r.scope)}</td><td>${esc(r.result)}</td></tr>`).join('')}</tbody></table>`;
function tab(name) {
  for (const [t, v] of [['map', 'mapview'], ['bugs', 'bugs'], ['sec', 'sec']]) {
    document.getElementById('t-' + t).setAttribute('aria-selected', String(t === name));
    const el = document.getElementById(v);
    if (v === 'mapview') el.style.display = t === name ? 'flex' : 'none'; else el.classList.toggle('on', t === name);
  }
  if (name === 'map') fit();
}
document.getElementById('t-map').onclick = () => tab('map');
document.getElementById('t-bugs').onclick = () => tab('bugs');
document.getElementById('t-sec').onclick = () => tab('sec');
document.querySelectorAll('[data-box]').forEach((a) => a.onclick = () => { tab('map'); select(a.dataset.box) });
addEventListener('claude:export', (e) => e.detail?.setRows?.('#bugs table', ISSUES.map((i) => ({ ID: i.id, Severity: i.sev, Status: i.status, Issue: i.title, Detail: i.detail, Where: i.where }))));

applyVisibility();
requestAnimationFrame(fit);
window.__map = { BOXES, LINKS, ISSUES, ok: true };

}
}
