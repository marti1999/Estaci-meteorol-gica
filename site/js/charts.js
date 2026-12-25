import { isNum, windPoint, smooth } from './meteo.js';
import { num, clock } from './format.js';
import { T } from './i18n.js';

const NS = 'http://www.w3.org/2000/svg';
export function el(name, attrs = {}, text) {
  const n = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (text !== undefined) n.textContent = text;
  return n;
}
const tip = () => document.getElementById('tip');
export function showTip(text, x, y, wide = false) {
  const t = tip();
  t.classList.toggle('wide', wide);
  t.textContent = text; t.hidden = false;
  const r = t.getBoundingClientRect();
  t.style.left = `${Math.max(8, Math.min(innerWidth - r.width - 8, x - r.width / 2))}px`;
  // Les explicacions, si no caben a sobre, van a sota.
  t.style.top = `${wide && y - r.height - 14 < 8 ? y + 40 : Math.max(8, y - r.height - 14)}px`;
}
export const hideTip = () => { tip().hidden = true; };

export function niceTicks(lo, hi, count = 4) {
  const raw = (hi - lo) / count || 1;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((s) => s * mag).find((s) => s >= raw * 0.999);
  const a = Math.floor(lo / step + 1e-9), b = Math.ceil(hi / step - 1e-9);
  return Array.from({ length: b - a + 1 }, (_, i) => +((a + i) * step).toFixed(6));
}

/** Marques per a un segon eix, amb tants passos com el primer perquè comparteixin les línies. */
export function alignedTicks(lo, hi, n) {
  for (let mag = 10 ** Math.floor(Math.log10((hi - lo) / (n - 1) || 1)); ; mag *= 10) {
    for (const s of [1, 2, 2.5, 5]) {
      const a = Math.floor(lo / (s * mag) + 1e-9);
      if ((a + n - 1) * s * mag >= hi - 1e-9) return Array.from({ length: n }, (_, i) => +((a + i) * s * mag).toFixed(6));
    }
  }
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
// `pick`, si n'hi ha, és què passa en clicar un element o prémer Retorn.
function interact(svg, count, xOf, describe, mark, pick) {
  let i = count - 1;
  const go = (n) => {
    i = Math.max(0, Math.min(count - 1, n));
    const r = svg.getBoundingClientRect();
    mark(i);
    showTip(describe(i), r.left + xOf(i), r.top + 30);
  };
  const leave = () => { hideTip(); mark(null); };
  const at = (e) => {
    const px = e.clientX - svg.getBoundingClientRect().left;
    let best = 0;
    for (let k = 1; k < count; k++) if (Math.abs(xOf(k) - px) < Math.abs(xOf(best) - px)) best = k;
    return best;
  };
  const move = (e) => go(at(e));
  svg.classList.toggle('zoom', !!pick);
  svg.onclick = pick ? (e) => pick(at(e)) : null;
  svg.onpointermove = move; svg.onpointerdown = move; svg.onpointerleave = leave; svg.onpointercancel = leave;
  svg.onfocus = () => { if (svg.matches(':focus-visible')) go(i); };
  svg.onblur = leave;
  svg.onkeydown = (e) => {
    const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (d) { e.preventDefault(); go(i + d); } else if (pick && e.key === 'Enter') { e.preventDefault(); pick(i); } else if (e.key === 'Escape') leave();
  };
}
function clear(svg) {
  svg.replaceChildren();
  svg.classList.remove('zoom');
  svg.onclick = svg.onpointermove = svg.onpointerdown = svg.onfocus = svg.onkeydown = null;
}
function axis(svg, ticks, y, W, left, dig) {
  for (const t of ticks) {
    svg.append(el('line', { x1: left, x2: W, y1: y(t), y2: y(t), class: 'grid' }),
      el('text', { x: left - 8, y: y(t) + 4, 'text-anchor': 'end' }, num(t, dig)));
  }
}

/** Dues línies sobre el mateix eix: A és la que es mira i B, la de comparació. Cada punt és [x, valor].
    Si les línies són mitjanes, `dotsA` i `dotsB` són les lectures reals: es dibuixen com a punts les que queden per sobre. */
function lineChart(svg, { A, B, dotsA = [], dotsB = [], s, names, max, ticks: xt, slots, tol, gap, title, about }) {
  clear(svg);
  const W = svg.clientWidth, H = svg.clientHeight;
  const all = [...A, ...B, ...dotsA, ...dotsB].map((p) => p[1]).filter(isNum);
  if (!all.length || !W) { svg.setAttribute('aria-label', T`Gràfic sense dades`); svg.append(el('text', { x: 0, y: 30 }, T`No hi ha dades per a aquest gràfic.`)); return; }
  const lo = s.zero ? 0 : Math.min(...all), hi = Math.max(...all, s.zero ? s.min ?? 1 : lo + 1);
  const ticks = niceTicks(lo, hi);
  const L = 44, above = 24, b = 26;
  const x = (m) => L + (m / max) * (W - L - 12);
  const y = (v) => above + (1 - (v - ticks[0]) / (ticks.at(-1) - ticks[0])) * (H - above - b);
  axis(svg, ticks, y, W, L, 1);
  for (const [at, text] of xt) svg.append(el('text', { x: x(at), y: H - 6, 'text-anchor': at === max ? 'end' : 'middle' }, text));
  const dots = (raw, line, color, r, opacity) => {
    const mean = new Map(line);
    const d = raw.filter(([m, v]) => isNum(v) && v > mean.get(m)).map(([m, v]) => `M${x(m).toFixed(1)} ${y(v).toFixed(1)}h0`).join('');
    if (d) svg.append(el('path', { d, stroke: color, 'stroke-width': r * 2, 'stroke-linecap': 'round', opacity }));
  };
  dots(dotsB, B, 'var(--yday)', 1.5, 0.45);
  dots(dotsA, A, 'var(--today)', 1.8, 0.6);
  svg.append(el('path', { d: path(B, x, y, gap), fill: 'none', stroke: 'var(--yday)', 'stroke-width': 2, 'stroke-linejoin': 'round' }));
  svg.append(el('path', { d: path(A, x, y, gap), fill: 'none', stroke: 'var(--today)', 'stroke-width': 2.5, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
  const last = A.filter((p) => isNum(p[1])).at(-1);
  if (last) {
    const flip = x(last[0]) > W - 90;
    svg.append(el('circle', { cx: x(last[0]), cy: y(last[1]), r: 5, fill: 'var(--today)', stroke: 'var(--bg)', 'stroke-width': 2 }));
    const label = el('text', { x: x(last[0]) + (flip ? -10 : 10), y: y(last[1]) - 10, 'text-anchor': flip ? 'end' : 'start', style: 'fill:var(--ink);font-weight:600;font-size:15px;paint-order:stroke;stroke:var(--bg);stroke-width:4px' }, `${num(last[1])} ${s.unit}`);
    svg.append(label);
  }
  svg.setAttribute('aria-label', T`${s.name}: ${about}.${last ? T` Últim valor: ${num(last[1])} ${s.unit}.` : ''} Fes servir les fletxes per recórrer-lo.`);
  const hair = el('line', { y1: above, y2: H - b, stroke: 'var(--soft)', visibility: 'hidden' });
  svg.append(hair);
  const near = (a, m) => a.reduce((p, q) => (isNum(q[1]) && Math.abs(q[0] - m) <= tol && (!p || Math.abs(q[0] - m) < Math.abs(p[0] - m)) ? q : p), null);
  // La lectura més alta del voltant, perquè els punts també es puguin llegir.
  const peak = (raw, m) => { const v = raw.filter((p) => isNum(p[1]) && Math.abs(p[0] - m) <= 7.5).map((p) => p[1]); return v.length ? T`, màxim ${num(Math.max(...v))}` : ''; };
  interact(svg, slots.length, (i) => x(slots[i]), (i) => {
    const a = near(A, slots[i]), c = near(B, slots[i]);
    return `${title(slots[i])}\n${names[0]}: ${a ? `${num(a[1])} ${s.unit}${peak(dotsA, slots[i])}` : '–'}\n${names[1]}: ${c ? `${num(c[1])} ${s.unit}${peak(dotsB, slots[i])}` : '–'}`;
  }, (i) => {
    if (i === null) hair.setAttribute('visibility', 'hidden');
    else { hair.setAttribute('visibility', 'visible'); hair.setAttribute('x1', x(slots[i])); hair.setAttribute('x2', x(slots[i])); }
  });
}

/** Un dia sencer, hora per hora, comparat amb un altre. */
export function dayChart(svg, today, yesterday, s, names = s.names ?? [T`Avui`, T`Ahir`]) {
  const raw = (a) => a.map((p) => [p.m, p[s.key]]);
  const pull = (a) => (s.smooth ? smooth(raw(a), s.smooth) : raw(a));
  lineChart(svg, {
    A: pull(today), B: pull(yesterday), ...(s.smooth && { dotsA: raw(today), dotsB: raw(yesterday) }), s, names, max: 1440, ticks: [0, 6, 12, 18, 24].map((h) => [h * 60, T`${h} h`]), slots: Array.from({ length: 97 }, (_, i) => i * 15),
    tol: 10, gap: 45, title: clock, about: T`${names[0].toLowerCase()} i ${names[1].toLowerCase()}`,
  });
}

/** Un valor per dia, comparat amb un altre període igual de llarg. `tick` i `title` posen nom al dia número i. */
export function spanChart(svg, A, B, n, s, names, tick, title) {
  const k = Math.min(svg.clientWidth < 500 ? 3 : 6, n);
  const at = [...new Set(Array.from({ length: k }, (_, i) => Math.round((i * (n - 1)) / (k - 1))))];
  lineChart(svg, { A, B, s, names, max: n - 1, ticks: at.map((i) => [i, tick(i)]), slots: Array.from({ length: n }, (_, i) => i), tol: 0, gap: 1, title, about: T`${names[0].toLowerCase()} i ${names[1].toLowerCase()}` });
}

const hint = (b, pick) => (pick && b.count ? T`\nClica per veure-ho per ${b.unit === 'day' ? T`hores` : T`dies`}` : '');
const empty = (svg) => { svg.setAttribute('aria-label', T`Gràfic sense dades`); svg.append(el('text', { x: 0, y: 30 }, T`No hi ha lectures d’aquestes dates.`)); };
function xLabels(svg, bars, x, H, W) {
  if (bars[0].unit === 'hour') {
    for (const i of [0, 6, 12, 18, 23]) svg.append(el('text', { x: x(i), y: H - 6, 'text-anchor': 'middle' }, bars[i].tick));
    return;
  }
  const n = Math.min(W < 500 ? 3 : 6, bars.length);
  for (let k = 0; k < n; k++) {
    const i = n === 1 ? 0 : Math.round((k * (bars.length - 1)) / (n - 1));
    svg.append(el('text', { x: x(i), y: H - 6, 'text-anchor': k === 0 && n > 1 ? 'start' : k === n - 1 && n > 1 ? 'end' : 'middle' }, bars[i].tick));
  }
}

/** Escala, eixos i amplada de barra comuns a tots els gràfics de l'historial. */
const RIGHT = 36; // lloc per al segon eix; el tenen tots, perquè les dates quedin alineades
function frame(svg, bars, ticks, above, max) {
  const W = svg.clientWidth, H = svg.clientHeight, L = 44, b = 26;
  const slot = (W - L - RIGHT) / bars.length;
  const x = (i) => L + slot * (i + 0.5);
  const y = (v) => above + (1 - (v - ticks[0]) / (ticks.at(-1) - ticks[0])) * (H - above - b);
  axis(svg, ticks, y, W - RIGHT + 6, L, ticks[1] - ticks[0] < 0.5 ? 2 : 1);
  xLabels(svg, bars, x, H, W);
  return { W, H, L, slot, x, y, w: Math.max(1.5, Math.min(max, slot > 14 ? slot * (max > 30 ? 0.7 : 0.6) : slot - 2)) };
}
/** Segona mesura, sobre un eix a la dreta: `line` la uneix amb una línia i, si no, són punts solts. */
function second(svg, bars, f, ticks, o) {
  const show = (d) => isNum(d[o.key]) && (!o.when || o.when(d));
  const v = bars.filter(show).map((d) => d[o.key]);
  if (!v.length) return;
  const marks = alignedTicks(o.min === undefined ? Math.min(...v) : 0, Math.max(...v, o.min ?? -Infinity), ticks.length);
  const y = (q) => f.y(ticks[0] + ((q - marks[0]) / (marks.at(-1) - marks[0])) * (ticks.at(-1) - ticks[0]));
  for (const t of marks) svg.append(el('text', { x: f.W - RIGHT + 12, y: y(t) + 4, style: `fill:${o.color}` }, num(t, marks[1] - marks[0] < 0.5 ? 2 : 1)));
  if (o.line) svg.append(el('path', { d: path(bars.map((d, i) => [i, show(d) ? d[o.key] : null]), f.x, y, 1), fill: 'none', stroke: 'var(--bg)', 'stroke-width': 5, 'stroke-linejoin': 'round' }), el('path', { d: path(bars.map((d, i) => [i, show(d) ? d[o.key] : null]), f.x, y, 1), fill: 'none', stroke: o.color, 'stroke-width': 2.5, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
  if (!o.line || bars.length <= 31) bars.forEach((d, i) => { if (show(d)) svg.append(el('circle', { cx: f.x(i), cy: y(d[o.key]), r: f.slot < 8 ? 3 : 4.5, fill: o.color, stroke: 'var(--bg)', 'stroke-width': 1.5 })); });
}
const dim = (nodes) => (k) => nodes.forEach((r, i) => r?.setAttribute('opacity', k === null || k === i ? 1 : 0.45));
const about = (svg, name) => svg.setAttribute('aria-label', T`${name}. Fes servir les fletxes per recórrer-lo.`);

/** De la mínima a la màxima de cada barra. `lo`, `hi` i `avg` són els camps; `band` hi posa el clima de referència. */
export function rangeHistory(svg, bars, o, pick) {
  clear(svg);
  const has = (d) => isNum(d[o.hi]) && isNum(d[o.lo]);
  // Bigotis: fins on arriba una altra mesura quan surt de la barra (la sensació tèrmica).
  const over = (d) => (o.wick && has(d) && d[o.wick.hi] - d[o.hi] >= 0.5 ? d[o.wick.hi] : null), under = (d) => (o.wick && has(d) && isNum(d[o.wick.lo]) && d[o.lo] - d[o.wick.lo] >= 0.5 ? d[o.wick.lo] : null);
  o.onWick?.(bars.some((d) => isNum(over(d)) || isNum(under(d))));
  const vals = bars.flatMap((d) => [d[o.hi], d[o.lo], over(d), under(d), ...(o.band ? [d.nmax, d.nmin] : [])]).filter(isNum);
  if (!bars.some(has) || !svg.clientWidth) { empty(svg); return; }
  const ticks = niceTicks(Math.min(...vals), Math.max(...vals)).filter((t) => t <= (o.max ?? Infinity));
  const f = frame(svg, bars, ticks, 12, 26), { x, y, w } = f;
  const n = o.band ? bars.map((d, i) => [i, d]).filter(([, d]) => isNum(d.nmax)) : [];
  if (n.length > 1) {
    const top = n.map(([i, d]) => `${x(i)} ${y(d.nmax)}`), bot = n.map(([i, d]) => `${x(i)} ${y(d.nmin)}`).reverse();
    svg.append(el('path', { d: `M${top.join('L')}L${bot.join('L')}Z`, fill: 'var(--yday)', opacity: 0.3 }));
  }
  const nodes = bars.map((d, i) => {
    if (!has(d)) return null;
    const r = el('rect', { x: x(i) - w / 2, y: y(d[o.hi]), width: w, height: Math.max(2, y(d[o.lo]) - y(d[o.hi])), rx: Math.min(4, w / 2), fill: o.color });
    const g = el('g');
    g.append(r);
    const cap = Math.min(5, w / 2);
    for (const [a, b] of [[d[o.hi], over(d)], [d[o.lo], under(d)]]) if (isNum(b)) g.append(el('path', { d: `M${x(i)} ${y(a)}V${y(b)}M${x(i) - cap} ${y(b)}h${cap * 2}`, stroke: 'var(--ink)', 'stroke-width': f.slot < 8 ? 1.2 : 2, 'stroke-linecap': 'round' }));
    svg.append(g); return g;
  });
  if (o.second) second(svg, bars, f, ticks, o.second);
  about(svg, o.name);
  const v = (q) => `${num(q, o.dig ?? 1)}${o.unit}`;
  interact(svg, bars.length, x, (i) => {
    const d = bars[i];
    if (!has(d)) return T`${d.name}\nSense lectures`;
    return T`${d.name}\nMàx. ${v(d[o.hi])}, mín. ${v(d[o.lo])}${o.avg && isNum(d[o.avg]) ? T`\nMitjana: ${v(d[o.avg])}` : ''}${o.wick && isNum(d[o.wick.hi]) ? T`\nSensació: ${isNum(over(d)) || isNum(under(d)) ? T`de ${v(d[o.wick.lo])} a ${v(d[o.wick.hi])}` : T`igual que la temperatura`}` : ''}${o.more?.(d) ?? ''}${o.band && isNum(d.nmax) ? T`\nNormal: ${num(d.nmin, 0)}° a ${num(d.nmax, 0)}°` : ''}${o.band && d.count > 1 && isNum(d.amax) ? T`\nMitjana dels dies: ${num(d.amin, 0)}° a ${num(d.amax, 0)}°` : ''}${hint(d, pick)}`;
  }, dim(nodes), pick);
}

/** Columnes des de zero. `second` hi afegeix una altra mesura amb l'eix a la dreta. */
export function columnHistory(svg, bars, o, pick) {
  clear(svg);
  const front = bars.map((d) => d[o.key]).filter(isNum);
  if (!front.length || !svg.clientWidth) { empty(svg); return; }
  const max = Math.max(...front, 0);
  const ticks = niceTicks(0, Math.max(o.min, ...front), 3);
  const f = frame(svg, bars, ticks, 20, 34), { W, L, x, y, w } = f;
  const column = (i, v) => {
    const h = Math.max(1.5, y(0) - y(v)), r = Math.min(4, w / 2, h);
    return el('path', { d: `M${x(i) - w / 2} ${y(0)}v${-(h - r)}q0 ${-r} ${r} ${-r}h${w - 2 * r}q${r} 0 ${r} ${r}v${h - r}Z`, fill: o.color });
  };
  const nodes = bars.map((d, i) => {
    if (!(d[o.key] > 0)) return null;
    const c = column(i, d[o.key]);
    svg.append(c); return c;
  });
  if (o.second) second(svg, bars, f, ticks, o.second);
  if (max > 0 && !o.second) {
    const i = bars.findIndex((d) => d[o.key] === max);
    svg.append(el('text', { x: Math.max(L + 24, Math.min(W - 28, x(i))), y: y(max) - 6, 'text-anchor': 'middle', style: 'fill:var(--ink);font-weight:600' }, num(max, o.dig ?? 1)));
  }
  about(svg, o.name);
  interact(svg, bars.length, x, (i) => {
    const d = bars[i];
    return isNum(d[o.key]) ? `${d.name}\n${o.text(d)}${hint(d, pick)}` : T`${d.name}\nSense lectures`;
  }, dim(nodes), pick);
}

/** Una columna per barra i una fila per direcció: com més intens, més vent ha vingut d'allà. */
export function roseHistory(svg, bars, o, pick) {
  clear(svg);
  const W = svg.clientWidth, H = svg.clientHeight, L = 44, above = 6, b = 26;
  if (!bars.some((d) => d.rose) || !W) { empty(svg); return; }
  const slot = (W - L - RIGHT) / bars.length, row = (H - above - b) / 8;
  const x = (i) => L + slot * (i + 0.5);
  for (let r = 0; r < 8; r++) svg.append(el('text', { x: L - 8, y: above + row * (r + 0.5) + 4, 'text-anchor': 'end' }, windPoint(r * 45)), el('line', { x1: L, x2: W - RIGHT + 6, y1: above + row * (r + 1), y2: above + row * (r + 1), class: 'grid' }));
  const w = Math.max(1.5, slot > 6 ? slot - 2 : slot - 0.5);
  const nodes = bars.map((d, i) => {
    if (!d.rose) return null;
    const g = el('g'), top = Math.max(...d.rose);
    d.rose.forEach((v, r) => { if (v > 0) g.append(el('rect', { x: x(i) - w / 2, y: above + row * r + 1, width: w, height: row - 2, rx: Math.min(3, w / 2), fill: o.color, 'fill-opacity': Math.max(0.06, (v / top) ** 1.5).toFixed(2) })); });
    svg.append(g); return g;
  });
  xLabels(svg, bars, x, H, W);
  about(svg, o.name);
  interact(svg, bars.length, x, (i) => (bars[i].rose ? `${bars[i].name}\n${o.text(bars[i])}${hint(bars[i], pick)}` : `${bars[i].name}\n${bars[i].count ? T`Sense vent` : T`Sense lectures`}`), dim(nodes), pick);
}

export function spark(points, key, zero, gap = 45) {
  const v = points.map((p) => [p.m, p[key]]).filter((p) => isNum(p[1]));
  const svg = el('svg', { class: 'spark', viewBox: '0 0 200 40', preserveAspectRatio: 'none', 'aria-hidden': 'true' });
  if (v.length < 2) return svg;
  const lo = zero ? 0 : Math.min(...v.map((p) => p[1])), hi = Math.max(...v.map((p) => p[1]), lo + (zero ? 1 : 0.5));
  svg.append(el('path', { d: path(v, (m) => (m / 1440) * 200, (q) => 37 - ((q - lo) / (hi - lo)) * 34, gap), fill: 'none', stroke: 'var(--rain)', 'stroke-width': 2, 'vector-effect': 'non-scaling-stroke', 'stroke-linejoin': 'round' }));
  return svg;
}

/** A dins i a fora en un sol eix de graus: la temperatura amb línia contínua i el punt de rosada puntejat. */
export function indoorChart(svg, inside, outside, o = {}) {
  const { max = 1440, ticks: marks = [0, 6, 12, 18, 24].map((h) => [h * 60, T`${h} h`]), slots = Array.from({ length: 97 }, (_, i) => i * 15), tol = 10, gap = 45, title = clock, about: label = T`Temperatura i punt de rosada d’avui, a dins i a fora. Fes servir les fletxes per recórrer-lo.` } = o;
  clear(svg);
  const sides = [{ pts: outside, color: 'var(--yday)' }, { pts: inside, color: 'var(--today)' }];
  const kinds = [{ key: 'dew', attrs: { 'stroke-width': 3, 'stroke-dasharray': '0.1 6' } }, { key: 'temp', attrs: { 'stroke-width': 2.8 } }];
  const values = sides.flatMap((o) => o.pts.flatMap((p) => [p.temp, p.dew])).filter(isNum);
  const W = svg.clientWidth, H = svg.clientHeight;
  if (!W || !values.length) { svg.setAttribute('aria-label', T`Gràfic sense dades`); svg.append(el('text', { x: 0, y: 30 }, T`No hi ha dades per a aquest gràfic.`)); return; }
  const L = 34, R = 12, above = 10, b = 26;
  const ticks = niceTicks(Math.min(...values), Math.max(...values, Math.min(...values) + 1));
  const x = (m) => L + (m / max) * (W - L - R);
  const y = (v) => above + (1 - (v - ticks[0]) / (ticks.at(-1) - ticks[0])) * (H - above - b);
  axis(svg, ticks, y, W, L, 1);
  for (const [at, text] of marks) svg.append(el('text', { x: x(at), y: H - 6, 'text-anchor': at === max ? 'end' : 'middle' }, text));
  for (const k of kinds) for (const o of sides) svg.append(el('path', { d: path(o.pts.map((p) => [p.m, p[k.key]]), x, y, gap), fill: 'none', stroke: o.color, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', ...k.attrs }));
  svg.setAttribute('aria-label', label);
  const hair = el('line', { y1: above, y2: H - b, stroke: 'var(--soft)', visibility: 'hidden' });
  svg.append(hair);
  const near = (pts, m, key) => pts.reduce((p, q) => (isNum(q[key]) && Math.abs(q.m - m) <= tol && (!p || Math.abs(q.m - m) < Math.abs(p.m - m)) ? q : p), null);
  const read = (pts, m, key) => { const p = near(pts, m, key); return p ? `${num(p[key])}°` : '–'; };
  const row = (name, m, key) => `${name}: ${T`A dins`.toLowerCase()} ${read(inside, m, key)}, ${T`A fora`.toLowerCase()} ${read(outside, m, key)}`;
  interact(svg, slots.length, (i) => x(slots[i]), (i) => `${title(slots[i])}\n${row(T`Temperatura`, slots[i], 'temp')}\n${row(T`Punt de rosada`, slots[i], 'dew')}`, (i) => {
    if (i === null) hair.setAttribute('visibility', 'hidden');
    else { hair.setAttribute('visibility', 'visible'); hair.setAttribute('x1', x(slots[i])); hair.setAttribute('x2', x(slots[i])); }
  });
}

/** Unes quantes lectures de cada dia, comparades amb un altre període. Cada punt és [minuts des del primer dia, valor]. */
export function sampleChart(svg, A, B, { s, names, max, ticks, slots, gap, title }) {
  lineChart(svg, { A, B, s, names, max, ticks, slots, tol: 0, gap, title, about: T`${names[0].toLowerCase()} i ${names[1].toLowerCase()}` });
}

/** La mínima i la màxima de cada dia com una franja per sèrie, i línies puntejades opcionals.
    `bands`: [{color, days: [[mín, màx] o null]}]; `lines`: [{color, values}]; `tip(i)` és el text del dia i. */
export function bandChart(svg, { n, bands, lines = [], ticks: marks, tip: describe, about: label }) {
  clear(svg);
  const values = [...bands.flatMap((o) => o.days.flatMap((d) => d ?? [])), ...lines.flatMap((o) => o.values)].filter(isNum);
  const W = svg.clientWidth, H = svg.clientHeight;
  if (!W || !values.length) { empty(svg); return; }
  const L = 44, R = 12, above = 10, b = 26;
  const ticks = niceTicks(Math.min(...values), Math.max(...values, Math.min(...values) + 1));
  const x = (i) => L + ((i + 0.5) / n) * (W - L - R);
  const y = (v) => above + (1 - (v - ticks[0]) / (ticks.at(-1) - ticks[0])) * (H - above - b);
  axis(svg, ticks, y, W, L, 1);
  for (const [i, text] of marks) svg.append(el('text', { x: x(i), y: H - 6, 'text-anchor': i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle' }, text));
  for (const o of bands) {
    let run = [];
    const close = () => {
      if (run.length === 1) { // un dia sol no fa franja: una ratlla de la mínima a la màxima
        const [i, [lo, hi]] = run[0];
        svg.append(el('path', { d: `M${x(i)} ${y(hi)}V${y(lo)}`, stroke: o.color, 'stroke-width': 4, 'stroke-linecap': 'round' }));
      } else if (run.length) {
        const edge = (k) => run.map(([i, d]) => `${x(i).toFixed(1)} ${y(d[k]).toFixed(1)}`);
        svg.append(el('path', { d: `M${edge(1).join('L')}L${edge(0).reverse().join('L')}Z`, fill: o.color, opacity: 0.18 }),
          ...[0, 1].map((k) => el('path', { d: `M${edge(k).join('L')}`, fill: 'none', stroke: o.color, 'stroke-width': 2, 'stroke-linejoin': 'round' })));
      }
      run = [];
    };
    o.days.forEach((d, i) => { if (d && d.every(isNum)) run.push([i, d]); else close(); });
    close();
  }
  for (const o of lines) svg.append(el('path', { d: path(o.values.map((v, i) => [i, v]), x, y, 1), fill: 'none', stroke: o.color, 'stroke-width': 3, 'stroke-dasharray': '0.1 6', 'stroke-linecap': 'round' }));
  svg.setAttribute('aria-label', label);
  const hair = el('line', { y1: above, y2: H - b, stroke: 'var(--soft)', visibility: 'hidden' });
  svg.append(hair);
  interact(svg, n, x, describe, (i) => {
    if (i === null) hair.setAttribute('visibility', 'hidden');
    else { hair.setAttribute('visibility', 'visible'); hair.setAttribute('x1', x(i)); hair.setAttribute('x2', x(i)); }
  });
}

/** Temperatura mitjana de cada barra de l'historial, a dins (`inT`) i a fora (`outT`). */
export function pairHistory(svg, bars, o, pick) {
  clear(svg);
  const vals = bars.flatMap((d) => [d.inT, d.outT]).filter(isNum);
  if (!vals.length || !svg.clientWidth) { empty(svg); return; }
  const ticks = niceTicks(Math.min(...vals), Math.max(...vals, Math.min(...vals) + 1));
  const { x, y, slot } = frame(svg, bars, ticks, 12, 26);
  for (const [key, color] of [['outT', 'var(--yday)'], ['inT', 'var(--today)']]) {
    svg.append(el('path', { d: path(bars.map((d, i) => [i, d[key]]), x, y, 1), fill: 'none', stroke: color, 'stroke-width': 2.5, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
    // Amb poques barres, o amb un sol dia de dades, els punts fan que es vegi.
    bars.forEach((d, i) => { if (isNum(d[key]) && (bars.length <= 31 || (!isNum(bars[i - 1]?.[key]) && !isNum(bars[i + 1]?.[key])))) svg.append(el('circle', { cx: x(i), cy: y(d[key]), r: slot < 8 ? 2.5 : 4, fill: color })); });
  }
  about(svg, o.name);
  const v = (q) => (isNum(q) ? `${num(q)}°` : '–');
  const hair = el('line', { y1: 12, y2: svg.clientHeight - 26, stroke: 'var(--soft)', visibility: 'hidden' });
  svg.append(hair);
  interact(svg, bars.length, x, (i) => `${bars[i].name}\n${T`A dins`}: ${v(bars[i].inT)}\n${T`A fora`}: ${v(bars[i].outT)}${hint(bars[i], pick)}`, (i) => {
    if (i === null) hair.setAttribute('visibility', 'hidden');
    else { hair.setAttribute('visibility', 'visible'); hair.setAttribute('x1', x(i)); hair.setAttribute('x2', x(i)); }
  }, pick);
}
