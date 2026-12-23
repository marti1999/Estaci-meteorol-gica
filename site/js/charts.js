import { isNum } from './meteo.js';
import { num, clock, dayShort, dayFull } from './format.js';

const NS = 'http://www.w3.org/2000/svg';
export function el(name, attrs = {}, text) {
  const n = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (text !== undefined) n.textContent = text;
  return n;
}
const tip = () => document.getElementById('tip');
function showTip(text, x, y) {
  const t = tip();
  t.textContent = text; t.hidden = false;
  const r = t.getBoundingClientRect();
  t.style.left = `${Math.max(8, Math.min(innerWidth - r.width - 8, x - r.width / 2))}px`;
  t.style.top = `${Math.max(8, y - r.height - 14)}px`;
}
export const hideTip = () => { tip().hidden = true; };

export function niceTicks(lo, hi, count = 4) {
  const raw = (hi - lo) / count || 1;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((s) => s * mag).find((s) => s >= raw * 0.999);
  const a = Math.floor(lo / step + 1e-9), b = Math.ceil(hi / step - 1e-9);
  return Array.from({ length: b - a + 1 }, (_, i) => +((a + i) * step).toFixed(6));
}

const path = (pts, x, y, gap) => {
  let out = '', prev = null;
  for (const p of pts) {
    if (!isNum(p[1])) { prev = null; continue; }
    out += `${prev === null || p[0] - prev > gap ? 'M' : 'L'}${x(p[0]).toFixed(1)} ${y(p[1]).toFixed(1)}`;
    prev = p[0];
  }
  return out;
};

/** Navegació amb punter i teclat, compartida per tots els gràfics. */
function interact(svg, count, xOf, describe, mark) {
  let i = count - 1;
  const go = (n) => {
    i = Math.max(0, Math.min(count - 1, n));
    const r = svg.getBoundingClientRect();
    mark(i);
    showTip(describe(i), r.left + xOf(i), r.top + 30);
  };
  const leave = () => { hideTip(); mark(null); };
  const move = (e) => {
    const px = e.clientX - svg.getBoundingClientRect().left;
    let best = 0;
    for (let k = 1; k < count; k++) if (Math.abs(xOf(k) - px) < Math.abs(xOf(best) - px)) best = k;
    go(best);
  };
  svg.onpointermove = move; svg.onpointerdown = move; svg.onpointerleave = leave; svg.onpointercancel = leave;
  svg.onfocus = () => { if (svg.matches(':focus-visible')) go(i); };
  svg.onblur = leave;
  svg.onkeydown = (e) => {
    const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (d) { e.preventDefault(); go(i + d); } else if (e.key === 'Escape') leave();
  };
}
function clear(svg) {
  svg.replaceChildren();
  svg.onpointermove = svg.onpointerdown = svg.onfocus = svg.onkeydown = null;
}
function axis(svg, ticks, y, W, left, dig) {
  for (const t of ticks) {
    svg.append(el('line', { x1: left, x2: W, y1: y(t), y2: y(t), class: 'grid' }),
      el('text', { x: left - 8, y: y(t) + 4, 'text-anchor': 'end' }, num(t, dig)));
  }
}

export function dayChart(svg, today, yesterday, s) {
  clear(svg);
  const W = svg.clientWidth, H = svg.clientHeight;
  const [nameA, nameB] = s.names ?? ['Avui', 'Ahir'];
  const pull = (a) => a.map((p) => [p.m, p[s.key]]);
  const A = pull(today), B = pull(yesterday);
  const all = [...A, ...B].map((p) => p[1]).filter(isNum);
  if (!all.length || !W) { svg.append(el('text', { x: 0, y: 30 }, 'Encara no hi ha dades per a aquest gràfic.')); return; }
  const lo = s.zero ? 0 : Math.min(...all), hi = Math.max(...all, s.zero ? s.min ?? 1 : lo + 1);
  const ticks = niceTicks(lo, hi);
  const L = 44, T = 24, b = 26;
  const x = (m) => L + (m / 1440) * (W - L - 12);
  const y = (v) => T + (1 - (v - ticks[0]) / (ticks.at(-1) - ticks[0])) * (H - T - b);
  axis(svg, ticks, y, W, L, 1);
  for (const h of [0, 6, 12, 18, 24]) svg.append(el('text', { x: x(h * 60), y: H - 6, 'text-anchor': h === 24 ? 'end' : 'middle' }, `${h} h`));
  svg.append(el('path', { d: path(B, x, y, 45), fill: 'none', stroke: 'var(--yday)', 'stroke-width': 2, 'stroke-linejoin': 'round' }));
  svg.append(el('path', { d: path(A, x, y, 45), fill: 'none', stroke: 'var(--today)', 'stroke-width': 2.5, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
  const last = A.filter((p) => isNum(p[1])).at(-1);
  if (last) {
    const flip = x(last[0]) > W - 90;
    svg.append(el('circle', { cx: x(last[0]), cy: y(last[1]), r: 5, fill: 'var(--today)', stroke: 'var(--bg)', 'stroke-width': 2 }));
    const label = el('text', { x: x(last[0]) + (flip ? -10 : 10), y: y(last[1]) - 10, 'text-anchor': flip ? 'end' : 'start', style: 'fill:var(--ink);font-weight:600;font-size:15px;paint-order:stroke;stroke:var(--bg);stroke-width:4px' }, `${num(last[1])} ${s.unit}`);
    svg.append(label);
  }
  svg.setAttribute('aria-label', `${s.names ? `${s.name}: ${nameA.toLowerCase()} i ${nameB.toLowerCase()}, avui` : `${s.name} d’avui i d’ahir`}.${last ? ` Últim valor: ${num(last[1])} ${s.unit}.` : ''} Fes servir les fletxes per recórrer-lo.`);
  const hair = el('line', { y1: T, y2: H - b, stroke: 'var(--soft)', visibility: 'hidden' });
  svg.append(hair);
  const slots = Array.from({ length: 97 }, (_, i) => i * 15);
  const near = (a, m) => a.reduce((p, q) => (isNum(q[1]) && Math.abs(q[0] - m) <= 10 && (!p || Math.abs(q[0] - m) < Math.abs(p[0] - m)) ? q : p), null);
  interact(svg, slots.length, (i) => x(slots[i]), (i) => {
    const a = near(A, slots[i]), c = near(B, slots[i]);
    return `${clock(slots[i])}\n${nameA}: ${a ? `${num(a[1])} ${s.unit}` : '–'}\n${nameB}: ${c ? `${num(c[1])} ${s.unit}` : '–'}`;
  }, (i) => {
    if (i === null) hair.setAttribute('visibility', 'hidden');
    else { hair.setAttribute('visibility', 'visible'); hair.setAttribute('x1', x(slots[i])); hair.setAttribute('x2', x(slots[i])); }
  });
}

/** Agrupa per setmanes quan hi ha massa dies per a l'amplada. */
export function bucket(days, normals, maxBars) {
  const size = days.length <= maxBars ? 1 : days.length / 7 <= maxBars ? 7 : 30;
  const out = [];
  for (let i = 0; i < days.length; i += size) {
    const g = days.slice(i, i + size);
    const v = (k) => g.map((d) => d[k]).filter(isNum);
    const mean = (a) => (a.length ? a.reduce((p, q) => p + q, 0) / a.length : null);
    const n = g.map((d) => normals?.days?.[d.d.slice(5)]).filter(Boolean);
    out.push({
      from: g[0].d, to: g.at(-1).d, size: g.length, tmax: v('tmax').length ? Math.max(...v('tmax')) : null, tmin: v('tmin').length ? Math.min(...v('tmin')) : null,
      rain: v('rain').length ? v('rain').reduce((p, q) => p + q, 0) : null, nmax: mean(n.map((q) => q.tmax)), nmin: mean(n.map((q) => q.tmin)),
    });
  }
  return out;
}
const spanName = (b) => (b.size === 1 ? dayFull(b.from) : `${dayShort(b.from)} – ${dayFull(b.to)}`);
function xLabels(svg, bars, x, H, W) {
  const n = Math.min(W < 500 ? 3 : 6, bars.length);
  for (let k = 0; k < n; k++) {
    const i = n === 1 ? 0 : Math.round((k * (bars.length - 1)) / (n - 1));
    svg.append(el('text', { x: x(i), y: H - 6, 'text-anchor': k === 0 && n > 1 ? 'start' : k === n - 1 && n > 1 ? 'end' : 'middle' }, dayShort(bars[i].from)));
  }
}

export function tempHistory(svg, bars) {
  clear(svg);
  const W = svg.clientWidth, H = svg.clientHeight, L = 44, T = 12, b = 26;
  const vals = bars.flatMap((d) => [d.tmax, d.tmin, d.nmax, d.nmin]).filter(isNum);
  if (!vals.length || !W) return;
  const ticks = niceTicks(Math.min(...vals), Math.max(...vals));
  const slot = (W - L - 6) / bars.length;
  const x = (i) => L + slot * (i + 0.5);
  const y = (v) => T + (1 - (v - ticks[0]) / (ticks.at(-1) - ticks[0])) * (H - T - b);
  axis(svg, ticks, y, W, L, 1);
  const n = bars.map((d, i) => [i, d]).filter(([, d]) => isNum(d.nmax));
  if (n.length > 1) {
    const top = n.map(([i, d]) => `${x(i)} ${y(d.nmax)}`), bot = n.map(([i, d]) => `${x(i)} ${y(d.nmin)}`).reverse();
    svg.append(el('path', { d: `M${top.join('L')}L${bot.join('L')}Z`, fill: 'var(--yday)', opacity: 0.3 }));
  }
  const w = Math.max(1.5, Math.min(10, slot - 2));
  const nodes = bars.map((d, i) => {
    if (!isNum(d.tmax) || !isNum(d.tmin)) return null;
    const r = el('rect', { x: x(i) - w / 2, y: y(d.tmax), width: w, height: Math.max(2, y(d.tmin) - y(d.tmax)), rx: Math.min(4, w / 2), fill: 'var(--today)' });
    svg.append(r); return r;
  });
  xLabels(svg, bars, x, H, W);
  svg.setAttribute('aria-label', 'Temperatures mínima i màxima del període. Hi ha una taula més avall.');
  interact(svg, bars.length, x, (i) => {
    const d = bars[i];
    return `${spanName(d)}\nMàx. ${num(d.tmax)}°, mín. ${num(d.tmin)}°${isNum(d.nmax) ? `\nNormal: ${num(d.nmin, 0)}° a ${num(d.nmax, 0)}°` : ''}`;
  }, (k) => nodes.forEach((r, i) => r?.setAttribute('opacity', k === null || k === i ? 1 : 0.45)));
}

export function rainHistory(svg, bars) {
  clear(svg);
  const W = svg.clientWidth, H = svg.clientHeight, L = 44, T = 20, b = 26;
  const vals = bars.map((d) => d.rain).filter(isNum);
  if (!vals.length || !W) return;
  const max = Math.max(...vals);
  const ticks = niceTicks(0, Math.max(5, max), 3);
  const slot = (W - L - 6) / bars.length;
  const x = (i) => L + slot * (i + 0.5);
  const y = (v) => T + (1 - v / ticks.at(-1)) * (H - T - b);
  axis(svg, ticks, y, W, L, 1);
  const w = Math.max(1.5, Math.min(18, slot - 2));
  const nodes = bars.map((d, i) => {
    if (!(d.rain > 0)) return null;
    const h = Math.max(1.5, y(0) - y(d.rain)), r = Math.min(4, w / 2, h);
    const p = el('path', { d: `M${x(i) - w / 2} ${y(0)}v${-(h - r)}q0 ${-r} ${r} ${-r}h${w - 2 * r}q${r} 0 ${r} ${r}v${h - r}Z`, fill: 'var(--rain)' });
    svg.append(p); return p;
  });
  if (max > 0) {
    const i = bars.findIndex((d) => d.rain === max);
    svg.append(el('text', { x: Math.max(L + 24, Math.min(W - 28, x(i))), y: y(max) - 6, 'text-anchor': 'middle', style: 'fill:var(--ink);font-weight:600' }, `${num(max)}`));
  }
  xLabels(svg, bars, x, H, W);
  svg.setAttribute('aria-label', 'Pluja acumulada del període. Hi ha una taula més avall.');
  interact(svg, bars.length, x, (i) => `${spanName(bars[i])}\n${num(bars[i].rain)} mm`, (k) => nodes.forEach((r, i) => r?.setAttribute('opacity', k === null || k === i ? 1 : 0.45)));
}

export function spark(points, key, zero) {
  const v = points.map((p) => [p.m, p[key]]).filter((p) => isNum(p[1]));
  const svg = el('svg', { class: 'spark', viewBox: '0 0 200 40', preserveAspectRatio: 'none', 'aria-hidden': 'true' });
  if (v.length < 2) return svg;
  const lo = zero ? 0 : Math.min(...v.map((p) => p[1])), hi = Math.max(...v.map((p) => p[1]), lo + (zero ? 1 : 0.5));
  svg.append(el('path', { d: path(v, (m) => (m / 1440) * 200, (q) => 37 - ((q - lo) / (hi - lo)) * 34, 45), fill: 'none', stroke: 'var(--rain)', 'stroke-width': 2, 'vector-effect': 'non-scaling-stroke', 'stroke-linejoin': 'round' }));
  return svg;
}
