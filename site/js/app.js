import { isNum, addDays, dewPoint, windPoint, windName, daysBetween } from './meteo.js';
import { onDay, since, num, deg, clock, clockMs, dayShort, dayFull, dayLong, weekday, capital, plural } from './format.js';
import { T, lang } from './i18n.js';
import * as I from './insights.js';
import * as P from './period.js';
import { dayChart, indoorChart, pairHistory, sampleChart, bandChart, spanChart, rangeHistory, columnHistory, roseHistory, spark, el, showTip, hideTip } from './charts.js';
import { drawScene } from './scene.js';
import { previewSky } from './sky.js';
import { mergeLive, fromCsv } from './readings.js';
import { PRESSURE } from './calibrate.js';
import { fetchForecast } from './forecast.js';
import { icon, weatherIcon } from './icons.js';
import * as In from './indoor.js';
import * as V from './ventilate.js';
import { setupMenu } from './menu.js';

const $ = (id) => document.getElementById(id);
const REFRESH = 5 * 60 * 1000;
const SERIES = [
  { key: 'temp', name: T`Temperatura`, unit: '°C' }, { key: 'hum', name: T`Humitat`, unit: '%' }, { key: 'wind', name: T`Vent`, unit: 'km/h', zero: true, min: 5, smooth: 60 },
  { key: 'press', name: T`Pressió`, unit: 'hPa' }, { key: 'rain', name: T`Pluja`, unit: 'mm', zero: true }, { key: 'solar', name: T`Sol`, unit: 'W/m²', zero: true, min: 100 },
  { key: 'uv', name: T`Índex UV`, unit: 'UV', zero: true, min: 3 }, { key: 'dew', name: T`Punt de rosada`, unit: '°C' },
];
// Les de dins surten al mateix gràfic comparat, quan hi ha dades de la placa.
const IN_SERIES = [{ id: 'in-temp', key: 'temp', name: T`Temperatura a dins`, unit: '°C', indoor: true }, { id: 'in-hum', key: 'hum', name: T`Humitat a dins`, unit: '%', indoor: true }];
const ALL_SERIES = [...SERIES, ...IN_SERIES];
const RANGES = [[30, T`30 dies`], [90, T`90 dies`], [365, T`1 any`], [Infinity, T`Tot`]];
let data, ctx, series = SERIES[0], range = 30;
let period = null, per = null; // dates triades i el seu resum; sense dates, la pàgina és en directe
let zoom = []; // agrupacions obertes a l'historial, de la més gran a la més petita

/** Crea un element amb text segur. */
function h(tag, cls, ...kids) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  n.append(...kids.filter((k) => k !== null && k !== undefined));
  return n;
}
const ico = (name) => { const t = document.createElement('template'); t.innerHTML = icon(name); return t.content.firstChild; };

function hero() {
  if (per) { periodHero(); return; }
  $('temp').setAttribute('aria-label', T`Temperatura actual`);
  const { cur, sum, st } = ctx;
  $('place').textContent = st.place;
  $('demo').hidden = !data.demo;
  $('updated').textContent = isNum(cur.epoch) ? `${ctx.stale ? T`Última lectura` : T`Actualitzat`} ${ctx.ageMin > 1440 ? onDay(dayShort(new Date(cur.epoch * 1000).toISOString().slice(0, 10))) : T`a les ${clockMs(cur.epoch * 1000, st.tz)}`}` : T`Sense lectures`;
  $('temp').replaceChildren(num(cur.temp), h('sup', '', '°'));
  $('headline').textContent = I.headline(ctx);
  const bits = [];
  if (isNum(cur.feels) && Math.abs(cur.feels - cur.temp) >= 1) bits.push(T`Sensació de ${deg(cur.feels)}`);
  if (isNum(sum.tmin)) bits.push(T`Avui: mínima ${deg(sum.tmin)}, màxima ${deg(sum.tmax)}`);
  $('range').textContent = bits.join('. ');
  document.title = isNum(cur.temp) ? T`${deg(cur.temp)} a ${st.place}` : T`El temps a ${st.place}`;
}

function insights() {
  const all = (per ? P.periodInsights(per) : I.insights(ctx)).slice(0, 7);
  $('insights').replaceChildren(...(all.length ? all.map((x, i) => h('article', `ins ${x.tone}${i ? '' : ' top'}`, ico(x.icon), h('h3', '', x.title), h('p', '', x.text)))
    : [h('p', 'empty', per ? T`No hi ha lectures d’aquestes dates.` : T`Tot tranquil: ara mateix no hi ha res destacable.`)]));
}

function compass(dir) {
  const s = el('svg', { class: 'compass', viewBox: '0 0 52 52', role: 'img', 'aria-label': T`Vent del ${windPoint(dir)}` });
  s.append(el('circle', { cx: 26, cy: 26, r: 22, fill: 'none', stroke: 'var(--line)', 'stroke-width': 3 }), el('path', { d: 'M26 36 20 12 26 16 32 12Z', fill: 'var(--today)', transform: `rotate(${dir} 26 26)` }));
  return s;
}
/** Tria la mesura de la comparació i hi porta la pàgina. */
function showSeries(key) {
  const i = ALL_SERIES.findIndex((s) => (s.id ?? s.key) === key), pill = $('series').children[i];
  pill.click();
  pill.focus({ preventScroll: true });
  $('grafic').scrollIntoView();
}
/** Nom de la targeta com a botó: tota la targeta obre el gràfic de la seva mesura. */
function opener(label, key) {
  const b = h('button', 'obre', label, ico('next'));
  b.type = 'button'; b.title = T`Mostra’n el gràfic`;
  b.onclick = () => showSeries(key);
  return b;
}
const CHART_OF = { solar: 'uv' }; // la targeta de l'índex UV té el sol a la miniatura
/** Targetes d'una mesura. Amb `opens`, porten al gràfic comparat; si és un text, és el prefix de la sèrie ('in-' per a dins). */
const metric = (points, gap, opens) => (label, value, unit, verdict, key, zero, extra) => h('div', opens ? 'met link' : 'met', h('div', 'lab', opens ? opener(label, typeof opens === 'string' ? opens + key : CHART_OF[key] ?? key) : h('span', '', label), extra), h('p', 'val', value, h('small', '', unit)), h('p', 'ver', verdict), spark(points, key, zero, gap));
function metrics() {
  if (per) { periodMetrics(); return; }
  const { cur, today } = ctx, v = I.verdicts(ctx);
  const card = metric(today, undefined, true);
  $('metrics').replaceChildren(
    card(T`Temperatura`, num(cur.temp), '°C', isNum(today.at(-1)?.temp) && isNum(ctx.sum.tmin) ? T`Avui: mínima ${deg(ctx.sum.tmin)}, màxima ${deg(ctx.sum.tmax)}` : '', 'temp'),
    card(T`Humitat`, num(cur.hum, 0), '%', v.hum, 'hum'),
    card(T`Vent`, num(cur.wind), 'km/h', v.wind, 'wind', true, isNum(cur.dir) && cur.wind >= 2 ? compass(cur.dir) : null),
    card(T`Pluja d’avui`, num(cur.rain), 'mm', v.rain, 'rain', true),
    card(T`Pressió`, num(cur.press, 0), 'hPa', v.press, 'press'),
    card(T`Índex UV`, num(cur.uv, 0), '', isNum(cur.solar) ? T`${v.uv}. Sol: ${num(cur.solar, 0)} W/m²` : v.uv, 'solar', true),
  );
}

function pills(box, items, current, pick) {
  box.replaceChildren(...items.map(([value, label]) => {
    const b = h('button', '', label);
    b.type = 'button'; b.setAttribute('aria-pressed', value === current);
    b.onclick = () => { for (const o of box.children) o.setAttribute('aria-pressed', o === b); hideTip(); pick(value); };
    return b;
  }));
}
// El vent canvia a cada lectura: sense mitjana, les dues línies són només dents de serra.
const dayUnit = (s) => (s.key === 'rain' ? T`mm acumulats` : s.smooth ? T`${s.unit}, mitjana de ${s.smooth} minuts` : s.unit);
function day() {
  if (series.indoor && !inCtx) { $('series').firstChild.click(); return; }
  $('grafic').classList.toggle('indoor', !!series.indoor);
  if (series.indoor) { indoorDay(); return; }
  if (per) { periodChart(); return; }
  $('dayTitle').textContent = T`Avui comparat amb ahir`; $('keyA').textContent = T`Avui`; $('keyB').textContent = T`Ahir`; $('keyBox').hidden = false;
  $('unit').textContent = dayUnit(series); $('dotKey').hidden = !series.smooth; dayChart($('dayChart'), ctx.today, ctx.yesterday, series);
}

function forecast() {
  const f = (ctx.forecast?.daily ?? []).filter((d) => d.d >= ctx.date && isNum(d.tmin) && isNum(d.tmax));
  if (!f.length) { $('forecast').replaceChildren(h('li', 'empty', T`Ara mateix no hi ha previsió disponible.`)); return; }
  const lo = Math.min(...f.map((d) => d.tmin)), span = Math.max(...f.map((d) => d.tmax)) - lo || 1;
  $('forecast').replaceChildren(...f.map((d) => {
    const [ic, name] = weatherIcon(d.code);
    const bar = h('i', ''); bar.style.left = `${((d.tmin - lo) / span) * 100}%`; bar.style.right = `${(1 - (d.tmax - lo) / span) * 100}%`;
    const g = ico(ic); g.removeAttribute('aria-hidden'); g.setAttribute('role', 'img'); g.setAttribute('aria-label', name);
    return h('li', '', h('span', 'd', d.d === ctx.date ? T`Avui` : d.d === addDays(ctx.date, 1) ? T`Demà` : capital(weekday(d.d))), g,
      h('span', 'r', d.rain >= 0.1 || d.prob >= 20 ? `${num(d.rain)} mm, ${num(d.prob, 0)}%` : ''), h('span', 'lo', deg(d.tmin, 0)), h('span', 'bar', bar), h('span', 'hi', deg(d.tmax, 0)));
  }));
}

// ---------- Dates triades ----------
const dayCache = new Map();
/** Lectures corregides d'un dia. Avui i ahir ja són a la pàgina; la resta es descarrega quan cal. */
async function loadPoints(d) {
  if (d === ctx.date) return ctx.today;
  if (d === addDays(ctx.date, -1) && ctx.yesterday.length) return ctx.yesterday;
  if (!ctx.daily.some((r) => r.d === d)) return [];
  if (!dayCache.has(d)) {
    const job = fetch(`data/days/${d}.csv`, { signal: AbortSignal.timeout(20000) }).then(async (r) => { if (!r.ok) throw new Error(`${d}: HTTP ${r.status}`); return fromCsv(d, await r.text()); });
    dayCache.set(d, job);
    job.catch(() => dayCache.delete(d)); // es tornarà a provar el proper cop
  }
  return dayCache.get(d);
}

function periodHero() {
  $('place').textContent = ctx.st.place;
  $('demo').hidden = !data.demo;
  $('updated').textContent = per.single ? T`Dia seleccionat` : T`Dates seleccionades`;
  $('temp').setAttribute('aria-label', T`Temperatura mitjana`);
  $('temp').replaceChildren(num(per.sum.tavg), h('sup', '', '°'));
  $('headline').textContent = P.periodHeadline(per);
  $('range').textContent = P.periodRange(per);
  document.title = T`${capital(P.periodName(per))} a ${ctx.st.place}`;
}

function periodMetrics() {
  const { sum, single, points: pts, rows, n } = per;
  const src = single ? pts : rows.map((r) => ({ ...r, temp: r.tavg, m: (daysBetween(per.from, r.d) / (n - 1)) * 1440 }));
  const card = metric(src, single ? 45 : (1440 / (n - 1)) * 1.5, true);
  const span = (k, unit, digits = 0) => {
    const v = src.map((p) => p[k]).filter(isNum);
    return v.length ? single ? T`Entre ${num(Math.min(...v), digits)} i ${num(Math.max(...v), digits)}${unit}` : T`Mitjanes diàries, entre ${num(Math.min(...v), digits)} i ${num(Math.max(...v), digits)}${unit}` : T`Sense lectures`;
  };
  const wet = per.wet.length;
  $('metrics').replaceChildren(
    card(T`Temperatura mitjana`, num(sum.tavg), '°C', isNum(sum.tmin) ? T`Entre ${deg(sum.tmin)} i ${deg(sum.tmax)}` : T`Sense lectures`, 'temp'),
    card(T`Humitat mitjana`, num(sum.hum, 0), '%', span('hum', ' %'), 'hum'),
    card(T`Vent mitjà`, num(sum.wind), 'km/h', isNum(sum.gust) ? T`Ratxa màxima: ${num(sum.gust, 0)} km/h` : T`Sense lectures`, 'wind', true),
    card(T`Pluja`, num(sum.rain), 'mm', !isNum(sum.rain) ? T`Sense lectures` : single ? (sum.rain > 0 ? T`Va ploure` : T`No va ploure`) : wet ? T`Va ploure ${plural(wet, T`dia`, T`dies`)}` : T`Cap dia de pluja`, 'rain', true),
    card(T`Pressió mitjana`, num(sum.press, 0), 'hPa', span('press', ' hPa'), 'press'),
    card(T`Índex UV màxim`, num(sum.uv, 0), '', isNum(sum.solar) ? T`Sol màxim: ${num(sum.solar, 0)} W/m²` : T`Sense lectures`, 'solar', true),
  );
}

const DAILY_UNIT = { temp: T`°C, mitjana de cada dia`, hum: T`%, mitjana de cada dia`, wind: T`km/h, mitjana de cada dia`, press: T`hPa, mitjana de cada dia`, rain: T`mm acumulats`, solar: T`W/m², màxim de cada dia`, uv: T`UV, màxim de cada dia`, dew: T`°C, mitjana de cada dia` };
// En períodes curts, la mitjana de cada dia amaga el que passa: es dibuixen unes quantes lectures al dia.
// Les hores són les que més s'assemblen a la mínima, la màxima i la mitjana dels dies ja mesurats.
const hoursFor = (n) => (n <= 10 ? [1, 7, 13, 19] : null);
// Amb més dies, unes hores fixes fan dents de serra: es dibuixa la franja entre la mínima i la màxima de cada dia.
const RANGE_KEYS = { temp: ['tmin', 'tmax'], hum: ['hmin', 'hmax'], press: ['pmin', 'pmax'], dew: ['dmin', 'dmax'] };
/** [mín, màx] de cada un dels `n` dies des de `from`; null als dies sense dades. */
function dayRanges(rows, from, n, [lo, hi]) {
  const by = new Map(rows.map((r) => [r.d, r]));
  return Array.from({ length: n }, (_, i) => { const r = by.get(addDays(from, i)); return r && isNum(r[lo]) && isNum(r[hi]) ? [r[lo], r[hi]] : null; });
}
const dayTicks = (svg, from, n) => { const k = Math.min(svg.parentElement.clientWidth < 500 ? 3 : 6, n); return [...new Set(Array.from({ length: k }, (_, i) => Math.round((i * (n - 1)) / (k - 1))))].map((i) => [i, dayShort(addDays(from, i))]); };
const rangeText = (d, unit) => (d ? T`${num(d[0])} a ${num(d[1])} ${unit}` : '–');
/** Comparació de dos períodes llargs, amb la mínima i la màxima de cada dia. */
function rangeCompare(rows, prevRows) {
  const p = per, s = series, svg = $('dayChart'), keys = RANGE_KEYS[s.key];
  const a = dayRanges(rows, p.from, p.n, keys), b = dayRanges(prevRows, p.before.from, p.n, keys);
  const names = [T`Aquestes dates`, T`Període anterior`];
  $('unit').textContent = T`${s.unit}, mínima i màxima de cada dia`; $('dotKey').hidden = true;
  $('keyBox').hidden = !b.some(Boolean);
  bandChart(svg, {
    n: p.n, ticks: dayTicks(svg, p.from, p.n), bands: [{ color: 'var(--yday)', days: b }, { color: 'var(--today)', days: a }],
    tip: (i) => `${names[0]}, ${dayShort(addDays(p.from, i))}: ${rangeText(a[i], s.unit)}\n${names[1]}, ${dayShort(addDays(p.before.from, i))}: ${rangeText(b[i], s.unit)}`,
    about: T`${s.name}: ${names[0].toLowerCase()} i ${names[1].toLowerCase()}. Fes servir les fletxes per recórrer-lo.`,
  });
}
const SAMPLED = ['temp', 'hum', 'wind', 'press', 'dew']; // la pluja i el sol s'entenen millor per dies
const hourList = (hours) => T`${hours.slice(0, -1).join(', ')} i ${hours.at(-1)}`;
/** Les lectures de cada dia a les hores triades: la mitjana de mitja hora abans i mitja després. */
async function samples(from, n, hours, loadDay) {
  const days = await Promise.all(Array.from({ length: n }, (_, i) => loadDay(addDays(from, i)).catch((e) => { console.warn(e); return []; })));
  return days.flatMap((pts, i) => hours.map((hr) => {
    const near = pts.filter((q) => Math.abs(q.m - hr * 60) <= 30);
    const mean = (k) => { const v = near.map((q) => q[k]).filter(isNum); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
    return { m: i * 1440 + hr * 60, ...Object.fromEntries(SAMPLED.map((k) => [k, mean(k)])) };
  }));
}
/** Eix i textos comuns dels gràfics amb unes quantes lectures al dia. */
function sampleAxis(svg, from, n, hours) {
  const k = Math.min(svg.parentElement.clientWidth < 500 ? 3 : 6, n);
  return {
    max: n * 1440, gap: (1440 / hours.length) * 1.6, slots: Array.from({ length: n }, (_, i) => hours.map((hr) => i * 1440 + hr * 60)).flat(),
    ticks: [...new Set(Array.from({ length: k }, (_, i) => Math.round((i * (n - 1)) / (k - 1))))].map((i) => [i * 1440 + 720, dayShort(addDays(from, i))]),
    title: (m) => `${capital(dayLong(addDays(from, Math.floor(m / 1440))))}, ${clock(m % 1440)}`,
  };
}
/** Comparació de dos períodes curts, per a una mesura de fora o de dins. */
async function sampledCompare(hours, loadDay) {
  const p = per, s = series, svg = $('dayChart');
  const [a, b] = await Promise.all([samples(p.from, p.n, hours, loadDay), samples(p.before.from, p.n, hours, loadDay)]);
  if (per !== p || series !== s) return; // mentrestant s'ha triat una altra cosa
  const pairs = (rows) => rows.map((r) => [r.m, r[s.key]]);
  $('unit').textContent = T`${s.unit}, a les ${hourList(hours)} h`; $('dotKey').hidden = true;
  $('keyBox').hidden = !b.some((r) => isNum(r[s.key]));
  sampleChart(svg, pairs(a), pairs(b), { s, names: [T`Aquestes dates`, T`Període anterior`], ...sampleAxis(svg, p.from, p.n, hours) });
}

function periodChart() {
  const { single, before, from, n } = per;
  const has = single ? per.prevPoints.length : per.prev.length;
  const names = single ? [dayShort(from), dayShort(before.from)] : [T`Aquestes dates`, T`Període anterior`];
  $('dayTitle').textContent = single ? T`Comparat amb el dia anterior` : T`Comparat amb el període anterior`;
  $('keyA').textContent = names[0]; $('keyB').textContent = single ? names[1] : P.periodName(before);
  $('keyBox').hidden = !has;
  if (single) {
    $('unit').textContent = dayUnit(series); $('dotKey').hidden = !series.smooth;
    dayChart($('dayChart'), per.points, per.prevPoints, series, names);
  } else if (hoursFor(n) && SAMPLED.includes(series.key)) {
    sampledCompare(hoursFor(n), loadPoints);
  } else if (!hoursFor(n) && RANGE_KEYS[series.key]) {
    rangeCompare(per.rows, per.prev);
  } else {
    $('unit').textContent = DAILY_UNIT[series.key]; $('dotKey').hidden = true;
    const B = P.dailySeries(per.prev, before.from, series.key).filter(([i]) => i < n);
    spanChart($('dayChart'), P.dailySeries(per.rows, from, series.key), B, n, series, names, (i) => dayShort(addDays(from, i)), (i) => capital(dayLong(addDays(from, i))));
  }
}

/** El mateix gràfic comparat amb les lectures de dins. */
async function indoorDay() {
  const p = per, s = series, svg = $('dayChart');
  const single = !p || p.single;
  const names = !p ? [T`Avui`, T`Ahir`] : p.single ? [dayShort(p.from), dayShort(p.before.from)] : [T`Aquestes dates`, T`Període anterior`];
  let a, b;
  const hours = !single && hoursFor(p.n);
  if (!p) [a, b] = [inCtx.today, inCtx.yesterday];
  else if (p.single) {
    [a, b] = await Promise.all([p.from, p.before.from].map((d) => indoorPoints(d).catch((e) => { console.warn(e); return []; })));
    if (per !== p || series !== s) return; // mentrestant s'ha triat una altra cosa
  }
  $('dayTitle').textContent = !p ? T`Avui comparat amb ahir` : p.single ? T`Comparat amb el dia anterior` : T`Comparat amb el període anterior`;
  $('keyA').textContent = names[0]; $('keyB').textContent = !p || p.single ? names[1] : P.periodName(p.before);
  $('keyBox').hidden = !b?.length; $('dotKey').hidden = true;
  if (hours) { sampledCompare(hours, async (d) => withDew(await indoorPoints(d))); return; }
  if (!single) { rangeCompare(In.indoorDays(inCtx.daily, p.from, p.to).rows, In.indoorDays(inCtx.daily, p.before.from, p.before.to).rows); return; }
  $('unit').textContent = s.unit;
  dayChart(svg, a, b, s, names);
}

/** Títols, seccions i barra que canvien entre el directe i les dates triades. */
function modeUi() {
  const on = !!per;
  document.documentElement.classList.toggle('dated', on);
  $('picked').hidden = !on;
  $('previsio').hidden = $('navFc').hidden = $('ranges').hidden = on;
  $('insTitle').textContent = on ? T`Què va passar` : T`Què has de saber`;
  $('metTitle').textContent = !on ? T`Ara mateix` : per.single ? T`Dia seleccionat` : T`Dates seleccionades`;
  $('navNow').textContent = on ? T`Dades` : T`Ara`;
  $('navDay').textContent = on ? T`Comparació` : T`Avui i ahir`;
  syncMenu();
  if (!on) return;
  $('pickName').textContent = capital(P.periodName(per));
  $('pickName').setAttribute('aria-label', T`${P.periodName(per)}. Canvia les dates`);
  $('pickPrev').disabled = !P.clamp(P.shift(per, -1), firstDay(), ctx.date);
  $('pickNext').disabled = !P.clamp(P.shift(per, 1), firstDay(), ctx.date);
}
const firstDay = () => ctx.daily[0]?.d ?? ctx.date;

function setPeriod(p, save = true) {
  hideTip();
  period = p && P.clamp(p, firstDay(), ctx.date);
  // Només avui és el mateix que el directe.
  if (period?.from === ctx.date) period = null;
  zoom = [];
  if (save) {
    const u = new URL(location.href);
    u.searchParams.delete('des'); u.searchParams.delete('fins');
    if (period) { u.searchParams.set('des', period.from); u.searchParams.set('fins', period.to); }
    window.history.replaceState(null, '', u);
  }
  return paint();
}

function openPicker() {
  const { from, to } = period ?? { from: '', to: '' };
  for (const n of ['pickFrom', 'pickTo']) { $(n).min = firstDay(); $(n).max = ctx.date; }
  $('pickFrom').value = from; $('pickTo').value = to === from ? '' : to;
  $('pickError').textContent = '';
  $('pickPresets').replaceChildren(...P.presets(firstDay(), ctx.date).map(([name, p]) => {
    const b = h('button', '', name);
    b.type = 'button'; b.setAttribute('aria-pressed', period?.from === p.from && period?.to === p.to);
    b.onclick = () => { $('pick').close(); setPeriod(p); };
    return b;
  }));
  $('pick').showModal();
}

// ---------- Historial ----------
/** Dates i interval de les barres que toca dibuixar. */
function historyView() {
  const max = Math.max(30, Math.floor($('tempHist').clientWidth / 7));
  const z = zoom.at(-1);
  if (z) return { from: z.from, to: z.to, unit: P.CHILD[z.unit], name: z.name };
  if (period) return { ...period, unit: P.unitFor(P.length(period), max), name: capital(P.periodName(period)) };
  const to = addDays(ctx.date, -1), name = RANGES.find(([v]) => v === range)[1];
  if (range === Infinity) return { from: firstDay(), to, unit: 'month', name };
  let from = addDays(ctx.date, -range);
  const unit = range === 365 ? 'week' : P.unitFor(range, max);
  if (unit === 'week') from = P.monday(from); // la primera setmana també surt sencera
  return { from: from < firstDay() ? firstDay() : from, to, unit, name };
}

function crumbs(view) {
  const box = $('crumbs');
  box.classList.toggle('open', zoom.length > 0);
  if (!zoom.length) {
    box.replaceChildren(h('span', '', view.unit === 'hour' ? T`Cada barra és una hora.` : T`Fes clic en una barra per veure-la per ${view.unit === 'day' ? T`hores` : T`dies`}.`));
    return;
  }
  const root = period ? capital(P.periodName(period)) : RANGES.find(([v]) => v === range)[1];
  const kids = [root, ...zoom.map((z) => z.name)].flatMap((name, i, all) => {
    if (i === all.length - 1) return [h('strong', '', name)];
    const b = h('button', '', name);
    b.type = 'button';
    b.onclick = () => { zoom = zoom.slice(0, i); hideTip(); history(); (box.querySelector('button') ?? $('tempHist')).focus({ preventScroll: true }); };
    return [b, ico('next')];
  });
  if (view.from !== ctx.date) {
    const all = h('button', 'whole', T`Mostra aquestes dates a tota la pàgina`);
    all.type = 'button';
    all.onclick = () => { setPeriod({ from: view.from, to: view.to }); scrollTo({ top: 0 }); };
    kids.push(all);
  }
  box.replaceChildren(...kids);
}

// Les altres mesures: una fila plegada per cada una, amb el gràfic a dins. `line` és el valor de la miniatura.
const windText = (rose) => { const w = P.mainWind(rose); return w ? T`${capital(windName(w.i * 45))} (${windPoint(w.i * 45)}), ${num(w.share * 100, 0)} % del vent` : T`Sense vent`; };
const maxOf = (bars, k) => { const v = bars.map((b) => b[k]).filter(isNum); return v.length ? Math.max(...v) : null; };
const allRoses = (bars) => bars.map((b) => b.rose).filter(Boolean).reduce((a, q) => (a ? a.map((v, i) => v + q[i]) : q), null);
const fromTo = (bars, lo, hi, unit) => { const a = bars.map((b) => b[lo]).filter(isNum), b = maxOf(bars, hi); return a.length ? T`De ${num(Math.min(...a), 0)} a ${num(b, 0)}${unit}` : T`Sense lectures`; };
const top = (bars, k, unit) => { const v = maxOf(bars, k); return isNum(v) ? T`Màxim: ${num(v, 0)}${unit}` : T`Sense lectures`; };
const MORE = [
  { name: T`Humitat i punt de rosada`, info: 'hum', color: 'var(--rain)', line: (b) => b.hum, sum: (l) => T`${fromTo(l, 'hmin', 'hmax', ' %')}. Rosada: ${fromTo(l, 'dmin', 'dmax', '°').toLowerCase()}`,
    keys: [['box', T`Humitat, de mínima a màxima, %`], ['', T`Punt de rosada mitjà, °C (eix dret)`, 'var(--good)']], draw: rangeHistory, lo: 'hmin', hi: 'hmax', avg: 'hum', unit: ' %', dig: 0, max: 100,
    second: { key: 'dew', line: true, color: 'var(--good)' }, more: (d) => (isNum(d.dew) ? T`\nPunt de rosada: ${deg(d.dew)}` : '') },
  { name: T`Vent i ratxes, km/h`, info: 'wind', color: 'var(--air)', zero: true, line: (b) => b.gust, sum: (l) => (isNum(maxOf(l, 'gust')) ? T`Ratxa màxima: ${num(maxOf(l, 'gust'), 0)} km/h` : T`Sense lectures`), keys: [['box', T`Vent mitjà (eix esquerre)`], ['point', T`Ratxa màxima (eix dret)`, 'var(--today)']], draw: columnHistory, key: 'wind', second: { key: 'gust', min: 5, color: 'var(--today)' }, min: 1, text: (d) => T`Vent mitjà: ${num(d.wind)} km/h\nRatxa: ${num(d.gust)} km/h` },
  { name: T`Direcció del vent`, info: 'dir', color: 'var(--air)', line: (b) => P.mainWind(b.rose)?.i ?? null, sum: (l) => windText(allRoses(l)), keys: [['box', T`Com més intens, més vent d’aquella direcció`]], draw: roseHistory, text: (d) => windText(d.rose) },
  { name: T`Pressió, hPa`, info: 'press', color: 'var(--press)', line: (b) => b.press, sum: (l) => fromTo(l, 'pmin', 'pmax', ' hPa'), keys: [['box', T`De mínima a màxima`]], draw: rangeHistory, lo: 'pmin', hi: 'pmax', avg: 'press', unit: ' hPa' },
  { name: T`Radiació solar i índex UV`, info: 'solar', color: 'var(--ray)', zero: true, line: (b) => b.solar, sum: (l) => `${top(l, 'solar', ' W/m²')}${isNum(maxOf(l, 'uv')) ? `. UV: ${num(maxOf(l, 'uv'), 0)}` : ''}`, keys: [['box', T`Radiació màxima, W/m²`], ['point', T`Índex UV màxim (eix dret)`, 'var(--press)']], draw: columnHistory, key: 'solar', min: 100, dig: 0,
    second: { key: 'uv', when: (d) => d.uv > 0, min: 3, color: 'var(--press)' }, text: (d) => T`Radiació: ${num(d.solar, 0)} W/m²\nÍndex UV: ${num(d.uv, 0)}` },
  { name: T`Energia solar, kWh/m²`, info: 'kwh', color: 'var(--ray)', zero: true, line: (b) => b.kwh, sum: (l) => { const v = l.map((b) => b.kwh).filter(isNum); return v.length ? T`Total: ${num(v.reduce((a, b) => a + b, 0))} kWh/m²` : T`Sense lectures`; }, keys: [['box', T`Total rebut`]], draw: columnHistory, key: 'kwh', min: 0.5, text: (d) => T`Total: ${num(d.kwh, 2)} kWh/m²` },
];
/** Fila de «Més dades» amb la temperatura de fora i de dins. Les dades de dins arriben a part. */
const HOME = { name: T`Temperatura a fora i a dins`, color: 'var(--today)', line: (b) => b.inT,
  sum: (l) => { const both = l.filter((b) => isNum(b.inT) && isNum(b.outT)); const mean = (k) => both.reduce((a, b) => a + b[k], 0) / both.length;
    return both.length ? T`Mitjana: a fora ${deg(mean('outT'))}, a dins ${deg(mean('inT'))}` : T`Sense lectures de dins`; },
  keys: [['', T`A dins`, 'var(--today)'], ['', T`A fora`, 'var(--yday)']], draw: pairHistory };
let homeRun = 0;
async function homeHistory() {
  const run = ++homeRun, at = shown;
  HOME.box.hidden = !indoor || !at;
  if (HOME.box.hidden) return;
  const mean = (a) => { const v = a.filter(isNum); return v.length ? v.reduce((x, y) => x + y, 0) / v.length : null; };
  let bars;
  if (at.bars[0]?.unit === 'hour') {
    let inside = [], outside = [];
    try { [inside, outside] = await Promise.all([indoorPoints(at.bars[0].from), loadPoints(at.bars[0].from)]); } catch (e) { console.warn(e); }
    if (run !== homeRun) return;
    const hour = (pts, hr) => mean(pts.filter((p) => Math.floor(p.m / 60) === hr).map((p) => p.temp));
    bars = at.bars.map((b) => ({ ...b, inT: hour(inside, b.h), outT: hour(outside, b.h) }));
  } else {
    const days = P.allDays(ctx);
    const of = (rows, b) => mean(rows.filter((r) => r.d >= b.from && r.d <= b.to).map((r) => r.tavg));
    bars = at.bars.map((b) => ({ ...b, inT: of(indoor.daily, b), outT: of(days, b) }));
  }
  HOME.data = { bars, pick: at.pick };
  HOME.refresh();
}
const INFO = {
  temp: T`Cada barra va de la temperatura mínima a la màxima.\n\nLa sensació tèrmica és la temperatura que nota el cos: el vent la fa baixar quan fa fred, i la humitat la fa pujar quan fa calor. Només es dibuixa quan surt de la barra.\n\nLa franja grisa és el que és habitual en aquestes dates.`,
  rain: T`1 mm de pluja és 1 litre d’aigua per metre quadrat.\n\nLa intensitat és el ritme amb què queia en el moment més fort. Fins a 2 mm/h la pluja és feble, i a partir de 15, forta.`,
  hum: T`La humitat diu com de ple de vapor està l’aire: al 100 % ja no n’hi cap més.\n\nEl punt de rosada és la temperatura a què aquest vapor es tornaria aigua. Serveix per saber si fa xafogor: per sota de 10° l’aire és sec, i per sobre de 16° ja es nota carregat.`,
  wind: T`El vent mitjà és la velocitat de tota l’estona, també quan no en feia. La ratxa és el cop de vent més fort, que dura pocs segons.\n\nCada un té la seva escala: un punt i una barra a la mateixa alçada no volen dir la mateixa velocitat.`,
  dir: T`És la direcció d’on ve el vent, no cap on va. Cada columna reparteix el vent d’aquella estona entre les vuit direccions.`,
  press: T`És el pes de l’aire que tenim a sobre, ajustat al nivell del mar. Alta i estable sol voler dir bon temps. Si baixa de pressa, sol venir vent o pluja.`,
  solar: T`La radiació és la força amb què arriba el sol. Un migdia serè d’estiu volta els 1.000 W/m².\n\nL’índex UV diu com de fàcilment es crema la pell. A partir de 3 convé protegir-se.\n\nAmb el sensor a l’ombra surten valors més baixos que a ple sol.`,
  kwh: T`És tota l’energia del sol que ha arribat a cada metre quadrat. Serveix per fer-se una idea del que rebria una placa solar. Les estones que el sensor és a l’ombra en compta menys.`,
};
/** Botó amb l'explicació d'una mesura: s'obre passant-hi el ratolí, tocant-lo o amb el teclat. */
function infoButton(key, name) {
  const b = h('button', 'why', ico('info'));
  b.type = 'button'; b.setAttribute('aria-label', `${name}: ${INFO[key].replaceAll('\n\n', ' ')}`);
  const open = () => { const q = b.getBoundingClientRect(); showTip(INFO[key], q.left + q.width / 2, q.top + 8, true); };
  b.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') open(); });
  b.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') hideTip(); });
  b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); open(); }; // dins d'una fila, no la plega ni la desplega
  b.onfocus = () => { if (b.matches(':focus-visible')) open(); };
  b.onblur = hideTip;
  b.onkeydown = (e) => { if (e.key === 'Escape') hideTip(); };
  return b;
}
for (const n of document.querySelectorAll('[data-info]')) n.append(infoButton(n.dataset.info, n.textContent));
document.addEventListener('pointerdown', (e) => { if (!e.target.closest('.why, .chart, .hours')) hideTip(); });
let shown = null; // les barres que es veuen ara a l'historial
for (const o of [HOME, ...MORE]) {
  const svg = el('svg', { class: 'chart', tabindex: 0, role: 'img' });
  const sum = h('span', 'sum'), key = h('p', 'legend', ...o.keys.map(([mark, text, color]) => { const c = h('i', `k ${mark}`); c.style.background = color ?? o.color; return h('span', '', c, text); }));
  const title = h('b', '', o.name);
  if (o.info) title.append(infoButton(o.info, o.name));
  const box = h('details', '', h('summary', '', ico('next'), title, sum, h('span', 'mini')), key, svg);
  o.box = box;
  const data = () => (o === HOME ? o.data : shown);
  o.paint = () => { if (box.open && data()) o.draw(svg, data().bars, o, data().pick); };
  o.refresh = () => {
    const shown = data(), n = shown.bars.length, step = 1440 / Math.max(1, n - 1);
    sum.textContent = o.sum(shown.bars);
    const s = spark(shown.bars.map((b, i) => ({ m: i * step, v: o.line(b) })), 'v', o.zero, step * 1.5);
    s.firstChild?.setAttribute('stroke', o.color);
    box.querySelector('summary').lastChild.replaceWith(s);
    o.paint();
  };
  box.addEventListener('toggle', () => { hideTip(); o.paint(); });
  if (o === HOME) box.hidden = true;
  $('histMore').append(box);
}
const moreCharts = () => { for (const o of MORE) o.refresh(); };

let historyRun = 0;
async function history() {
  const run = ++historyRun, view = historyView(), { from, to, unit } = view;
  crumbs(view);
  const rows = (period || zoom.length ? P.allDays(ctx) : ctx.daily).filter((d) => d.d >= from && d.d <= to);
  let bars, points = [];
  if (unit === 'hour') {
    try { points = await loadPoints(from); } catch (e) {
      console.warn(e);
      if (run !== historyRun) return;
      $('histSummary').textContent = T`Ara mateix no es poden carregar les lectures d’aquest dia. Torna-ho a provar d’aquí a una estona.`;
    }
    if (run !== historyRun) return; // mentrestant s'ha triat una altra cosa
    bars = P.hours(from, points);
  } else bars = P.group(rows, ctx.normals, unit, from, to);
  const pick = P.CHILD[unit] ? (i) => {
    if (!bars[i].count) return;
    zoom = [...zoom, bars[i]]; hideTip(); history();
  } : null;
  $('normKey').hidden = !ctx.normals || unit === 'hour';
  rangeHistory($('tempHist'), bars, { lo: 'tmin', hi: 'tmax', band: true, wick: { lo: 'fmin', hi: 'fmax' }, onWick: (any) => { $('wickKey').hidden = !any; $('wickNone').hidden = any || !bars.some((b) => isNum(b.fmax)); }, unit: '°', color: 'var(--today)', name: T`Temperatura mínima i màxima` }, pick);
  columnHistory($('rainHist'), bars, { key: 'rain', min: 5, color: 'var(--rain)', name: T`Pluja i intensitat`, second: { key: 'rate', when: (d) => d.rain > 0 && d.rate > 0, min: 2, color: 'var(--today)' }, text: (d) => `${num(d.rain)} mm${d.rain > 0 && d.rate > 0 ? T`\nIntensitat màxima: ${num(d.rate)} mm/h` : ''}` }, pick);
  shown = { bars, pick }; moreCharts(); homeHistory();

  const rest = (d) => [`${num(d.hum, 0)} %`, deg(d.dew), `${num(d.wind)} km/h`, `${num(d.gust, 0)} km/h`, d.rose ? windPoint(P.mainWind(d.rose).i * 45) : '–', `${num(d.press, 0)} hPa`, `${num(d.solar, 0)} W/m²`, num(d.uv, 0)];
  const cell = (...c) => h('tr', '', ...c.map((x) => h('td', '', x)));
  $('histCol').textContent = unit === 'hour' ? T`Hora` : T`Dia`;
  if (unit === 'hour') {
    const r = rows[0];
    if (points.length) $('histSummary').textContent = T`Mínima de ${deg(r?.tmin)} i màxima de ${deg(r?.tmax)}. ${r?.rain > 0 ? T`Van caure ${num(r.rain)} mm.` : T`Sense pluja.`}${zoom.length ? T` Cada barra és una hora.` : ''}`;
    else if (!r) $('histSummary').textContent = T`L’estació no va enviar lectures aquest dia.`;
    $('histRows').replaceChildren(...bars.filter((b) => b.count).map((b) => cell(b.name, deg(b.tmin), deg(b.tmax), `${num(b.rain)} mm`, ...rest(b))));
    return;
  }
  const wet = rows.filter((d) => d.rain >= 1), total = rows.reduce((s, d) => s + (d.rain ?? 0), 0);
  const t = rows.map((d) => d.tavg).filter(isNum);
  $('histSummary').textContent = rows.length ? T`${plural(rows.length, T`dia`, T`dies`)} amb una temperatura mitjana de ${t.length ? deg(t.reduce((a, b) => a + b, 0) / t.length) : '–'}. ${wet.length ? T`Ha plogut ${plural(wet.length, T`dia`, T`dies`)}, amb ${num(total)} mm en total` : total > 0 ? T`Pluja: només ${num(total)} mm` : T`No ha plogut`}. Cada barra és ${P.unitName(unit)}.` : period || zoom.length ? T`No hi ha lectures d’aquestes dates.` : T`L’historial apareixerà quan l’estació tingui dies complets.`;
  $('histRows').replaceChildren(...[...rows].reverse().map((d) => cell(`${dayShort(d.d)} ${d.d.slice(0, 4)}`, deg(d.tmin), deg(d.tmax), `${num(d.rain)} mm`, ...rest(d))));
}

function records() {
  const ext = per && P.dayExtremes(per);
  $('recTitle').textContent = !per ? T`Rècords de l’estació` : per.single ? T`Extrems del dia` : T`Rècords d’aquestes dates`;
  if (per?.single) {
    $('records').hidden = !ext;
    $('recSince').textContent = '';
    if (ext) $('recs').replaceChildren(...ext.map((x) => h('div', '', h('dt', '', x.label), h('dd', '', h('b', '', x.value), x.date))));
    return;
  }
  const r = I.records(per ? { daily: per.rows } : ctx);
  $('records').hidden = !r;
  if (!r) return;
  $('recSince').textContent = T`Entre ${plural(r.count, T`dia mesurat`, T`dies mesurats`)}, ${since(r.since)}.`;
  $('recs').replaceChildren(...r.items.map((x) => h('div', '', h('dt', '', x.label), h('dd', '', h('b', '', x.value), x.date))));
}
const KINDS = { temp: [T`Temperatura`, '°C', T`de temperatura`], hum: [T`Humitat`, '%', T`d’humitat`], press: [T`Pressió`, 'hPa', T`de pressió`], wind: [T`Vent`, 'km/h', T`de vent`], gust: [T`Ratxa`, 'km/h', T`de ratxa`], rain: [T`Pluja`, 'mm', T`de pluja`], solar: [T`Sol`, 'W/m²', T`de sol`], uv: [T`Índex UV`, '', T`d’UV`] };
/** Per a cada lectura corregida: veure aquell dia aquí, o l'original a Weather Underground. */
function fixLinks(d) {
  const date = dayFull(d), box = h('span', 'fixlinks');
  // Avui ja és el que es veu en directe, i el dia triat ja és a la pàgina.
  if (d !== ctx.date && !(per?.single && per.from === d)) {
    const b = h('button', '', T`Veure el dia`);
    b.type = 'button'; b.setAttribute('aria-label', T`Veure el dia ${date} a tota la pàgina`);
    b.onclick = async () => { await setPeriod({ from: d, to: d }); scrollTo({ top: 0 }); $('pickName').focus({ preventScroll: true }); };
    box.append(b);
  }
  const a = h('a', '', 'Weather Underground');
  a.href = `https://www.wunderground.com/dashboard/pws/${encodeURIComponent(ctx.st.id)}/graph/${d}/${d}/daily`;
  a.target = '_blank'; a.rel = 'noopener'; a.setAttribute('aria-label', T`Original del ${date} a Weather Underground, en una pestanya nova`);
  box.append(a);
  return box;
}
function corrections() {
  const list = (data.corrections ?? []).filter((e) => KINDS[e.k] && (!per || (e.d >= per.from && e.d <= per.to)));
  const pending = per ? 0 : data.pending ?? 0;
  const press = !data.demo && (per?.from ?? data.daily[0]?.d) <= PRESSURE.at(-1).d;
  $('fixPress').hidden = !press;
  $('corregides').hidden = !list.length && !pending && !press;
  const by = {};
  for (const e of list) by[e.k] = (by[e.k] ?? 0) + 1;
  const parts = Object.entries(by).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${num(n, 0)} ${KINDS[k][2]}`);
  $('fixSummary').textContent = `${list.length ? T`${per ? T`En aquestes dates, l’estació va enviar` : T`L’estació ha enviat`} ${plural(list.length, T`valor impossible`, T`valors impossibles`)}: ${parts.join(', ')}. S’han substituït per un valor entre la lectura d’abans i la de després, i no compten per als rècords.` : T`De moment no s’ha trobat cap valor impossible.`}${pending ? T` Encara ${pending === 1 ? T`falta 1 dia` : T`falten ${num(pending, 0)} dies`} de l’historial per descarregar i revisar.` : ''}`;
  $('corregides').querySelector('details').hidden = !list.length;
  $('fixRows').replaceChildren(...list.slice(0, 300).flatMap((e) => {
    const [name, unit] = KINDS[e.k];
    const val = (v) => (isNum(v) ? `${num(v)} ${unit}`.trim() : T`Descartat`);
    const links = h('td', '', fixLinks(e.d));
    links.colSpan = 4;
    return [h('tr', 'fix', h('td', '', `${e.d.slice(2).split('-').reverse().join('/')} ${clock(e.m)}${e.to > e.m ? `–${clock(e.to)}` : ''}`), h('td', '', name), h('td', '', val(e.raw)), h('td', '', val(e.fix))), h('tr', '', links)];
  }));
  const recent = list.filter((e) => e.d >= addDays(ctx.date, -1)).length;
  $('fixToday').hidden = !recent || !!per;
  $('fixToday').textContent = T`Entre ahir i avui s’${recent === 1 ? T`ha corregit 1 lectura errònia` : T`han corregit ${recent} lectures errònies`}.`;
}
function curios() {
  const list = per ? P.periodCuriosities(per) : I.curiosities(ctx);
  $('curiositats').hidden = !list.length;
  $('curios').replaceChildren(...list.map((x) => h('div', '', h('b', '', x.value, x.unit ? h('small', '', x.unit) : null), h('p', '', x.text))));
}

/** Secció «Com està muntat»: el text és a index.html i aquí només hi van les xifres. */
function howItWorks() {
  const days = ctx.daily.length, fixes = (data.corrections ?? []).length;
  if (days) $('howDays').textContent = `${plural(days, T`dia complet`, T`dies complets`)} ${since(dayFull(ctx.daily[0].d))}.`;
  $('howFix').textContent = fixes ? T`De moment n’ha corregit ${num(fixes, 0)}.` : '';
}

const TOKEN = 'interior-token';
const inSample = new URLSearchParams(location.search).get('interior') === 'exemple';
let indoor = null, inCtx = null, vent = null;
// Amb el navegador en mode privat estricte, localStorage pot fallar: llavors la contrasenya es demana cada cop.
const token = {
  value: null,
  get() { try { return localStorage.getItem(TOKEN) ?? this.value; } catch { return this.value; } },
  set(v) { this.value = v; try { if (v) localStorage.setItem(TOKEN, v); else localStorage.removeItem(TOKEN); } catch { /* queda a la memòria */ } },
};

const withDew = (pts) => pts.map((p) => ({ ...p, dew: dewPoint(p.temp, p.hum) }));
/** La llegenda del gràfic porta els valors d'ara o, amb dates triades, les mitjanes. */
const inKey = (a, b, c, d) => [['kTempIn', a], ['kDewIn', b], ['kTempOut', c], ['kDewOut', d]].forEach(([id, v]) => { $(id).textContent = deg(v); });
function inChart() {
  $('inGraph').hidden = false;
  $('inGraphTitle').textContent = T`Avui, a dins i a fora`;
  indoorChart($('inChart'), withDew(inCtx.today), ctx.today);
  const now = dewPoint(inCtx.cur.temp, inCtx.cur.hum), out = ctx.cur.dew;
  inKey(inCtx.cur.temp, now, ctx.cur.temp, out);
}
const inDays = new Map();
/** Lectures de dins d'un dia. Avui i ahir ja hi són; la resta es demana al servei quan cal. */
async function indoorPoints(d) {
  if (d === ctx.date) return inCtx.today;
  if (d === addDays(ctx.date, -1) && inCtx.yesterday.length) return inCtx.yesterday;
  if (inSample || !data.indoorUrl || !indoor.daily.some((r) => r.d === d)) return [];
  if (!inDays.has(d)) {
    const saved = token.get();
    const job = fetch(`${data.indoorUrl}/v1/readings?sensor=interior&day=${d}`, { headers: saved ? { Authorization: `Bearer ${saved}` } : {}, signal: AbortSignal.timeout(20000) })
      .then(async (r) => { if (!r.ok) throw new Error(`Interior ${d}: HTTP ${r.status}`); return In.toSeries((await r.json()).points, data.station.tz).filter((p) => p.d === d); });
    inDays.set(d, job);
    job.catch(() => inDays.delete(d));
  }
  return inDays.get(d);
}

/** El gràfic de dins i fora de les dates triades: un dia sencer, o la mitjana de cada dia. */
async function periodInChart() {
  const p = per, { rows } = In.indoorDays(inCtx.daily, p.from, p.to);
  const mean = (a) => { const v = a.filter(isNum); return v.length ? v.reduce((x, y) => x + y, 0) / v.length : null; };
  let inside = [], outside = p.points, options, heading;
  if (!rows.length) { $('inGraph').hidden = true; return; }
  const inRows = rows.map((r) => ({ d: r.d, temp: r.tavg, dew: dewPoint(r.tavg, r.havg) }));
  if (p.single) {
    try { inside = withDew(await indoorPoints(p.from)); } catch (e) { console.warn(e); }
    if (per !== p) return; // mentrestant s'ha triat una altra cosa
    options = { about: T`Temperatura i punt de rosada, a dins i a fora. Fes servir les fletxes per recórrer-lo.` };
  } else if (hoursFor(p.n)) {
    const hours = hoursFor(p.n);
    const [a, b] = await Promise.all([samples(p.from, p.n, hours, async (d) => withDew(await indoorPoints(d))), samples(p.from, p.n, hours, loadPoints)]);
    if (per !== p) return;
    inside = a.some((q) => isNum(q.temp)) ? a : []; outside = b;
    options = { ...sampleAxis($('inChart'), p.from, p.n, hours), tol: 0, about: T`Temperatura i punt de rosada, a dins i a fora. Fes servir les fletxes per recórrer-lo.` };
    heading = T`A dins i a fora, a les ${hourList(hours)} h`;
  } else {
    const from = p.from, n = p.n, svg = $('inChart');
    const inDays = dayRanges(rows, from, n, RANGE_KEYS.temp), outDays = dayRanges(p.rows, from, n, RANGE_KEYS.temp);
    const line = (list) => { const by = new Map(list.map((r) => [r.d, r.dew])); return Array.from({ length: n }, (_, i) => by.get(addDays(from, i)) ?? null); };
    const inDew = line(inRows), outDew = line(p.rows);
    $('inGraph').hidden = false;
    $('inGraphTitle').textContent = T`A dins i a fora, mínima i màxima de cada dia`;
    inKey(mean(inRows.map((q) => q.temp)), mean(inRows.map((q) => q.dew)), p.sum.tavg, p.sum.dew);
    const day = (d, dew) => `${rangeText(d, '°C')}, ${T`Punt de rosada`.toLowerCase()} ${deg(dew)}`;
    bandChart(svg, {
      n, ticks: dayTicks(svg, from, n), bands: [{ color: 'var(--yday)', days: outDays }, { color: 'var(--today)', days: inDays }],
      lines: [{ color: 'var(--yday)', values: outDew }, { color: 'var(--today)', values: inDew }],
      tip: (i) => `${capital(dayLong(addDays(from, i)))}\n${T`A dins`}: ${day(inDays[i], inDew[i])}\n${T`A fora`}: ${day(outDays[i], outDew[i])}`,
      about: T`Temperatura i punt de rosada, a dins i a fora. Fes servir les fletxes per recórrer-lo.`,
    });
    return;
  }
  $('inGraph').hidden = !inside.length;
  if (!inside.length) return;
  $('inGraphTitle').textContent = heading ?? T`A dins i a fora`;
  inKey(mean(inside.map((q) => q.temp)), mean(inside.map((q) => q.dew)), p.sum.tavg, p.sum.dew);
  indoorChart($('inChart'), inside, outside, options);
}
function inShow(state, note) {
  $('interior').hidden = $('navIndoor').hidden = false;
  $('inForm').hidden = state !== 'locked';
  $('inBody').hidden = state !== 'open';
  $('inNote').textContent = note;
}
/** Què farà l'aire de fora amb la humitat de casa, comparant els punts de rosada. */
function dryness() {
  const now = dewPoint(inCtx.cur?.temp, inCtx.cur?.hum), out = ctx.cur.dew;
  if (inCtx.stale || ctx.stale || !isNum(now) || !isNum(out)) return '';
  return now - out >= 1 ? T`Ara l’aire de fora és més sec: ventilar traurà humitat de casa.`
    : out - now >= 1 ? T`Ara l’aire de fora és més humit: ventilar ficarà humitat a casa.`
      : T`Ara a dins i a fora l’aire té la mateixa humitat, més o menys.`;
}
/** Quan ventilar: què convé ara, les pròximes 24 hores i el millor i el pitjor moment. */
function ventilate() {
  vent = per || !inCtx ? null : V.ventilation(inCtx);
  $('vent').hidden = !vent;
  if (!vent) return;
  const t = V.ventNow(vent), list = V.ventMoments(vent);
  $('ventNow').className = `ins${vent.level === 2 ? ' good' : ''}`;
  const dry = dryness();
  $('ventNow').replaceChildren(ico(t.icon), h('h4', '', t.title), h('p', '', t.text), ...(dry ? [h('p', '', dry)] : []));
  $('ventPlan').hidden = !list.length;
  $('ventHours').setAttribute('aria-label', list.map((m) => `${m.name}: ${m.when}.`).join(' '));
  $('ventHours').replaceChildren(...vent.hours.map((o, i) => {
    const n = h('div', `l${o.level}`, h('i', ''), h('small', '', i % 3 ? '' : `${o.m / 60} h`), h('small', 't', i % 3 ? '' : deg(o.temp, 0)));
    const show = () => { const q = n.getBoundingClientRect(); showTip(V.ventHour(o), q.left + q.width / 2, q.top); };
    n.onpointerenter = n.onclick = show;
    n.onpointerleave = (e) => { if (e.pointerType === 'mouse') hideTip(); };
    return n;
  }));
}
/** La temperatura de dins, en petit a la capçalera. Només en directe i si és recent. */
function indoorPeek() {
  const cur = !per && inCtx && !inCtx.stale && isNum(inCtx.cur?.temp) ? inCtx.cur : null;
  $('heroIn').hidden = !cur;
  $('heroInTemp').textContent = cur ? deg(cur.temp) : '';
}
function renderIndoor() {
  for (const [i] of IN_SERIES.entries()) $('series').children[SERIES.length + i].hidden = !indoor;
  if (!indoor) { inCtx = null; indoorPeek(); ventilate(); if (series.indoor) day(); return; }
  inCtx = In.indoorContext(indoor, ctx, inSample ? ctx.now : Date.now());
  indoorPeek();
  $('interior').classList.toggle('stale', inCtx.stale);
  ventilate();
  homeHistory();
  if (series.indoor) day();
  if (per) { periodIndoor(); return; }
  const { cur, diff } = inCtx;
  inShow(cur ? 'open' : 'empty', In.indoorNote(inCtx));
  if (!cur) return;
  const t = In.indoorTip(inCtx);
  $('inTip').replaceChildren(...(t ? [ico(t.icon), h('h3', '', t.title), h('p', '', t.text)] : []));
  const card = metric(inCtx.today, undefined, 'in-');
  $('inMetrics').replaceChildren(
    card(T`Temperatura`, num(cur.temp), '°C', `${In.tempVerdict(cur.temp)}${isNum(diff) && Math.abs(diff) >= 0.5 ? `. ${num(Math.abs(diff))}° ${diff > 0 ? T`més que a fora` : T`menys que a fora`}` : ''}`, 'temp'),
    card(T`Humitat`, num(cur.hum, 0), '%', In.humVerdict(cur.hum), 'hum'),
  );
  inChart();
}

/** De dins només es guarda el resum de cada dia: és el que es pot veure en dates passades. */
function periodIndoor() {
  const { rows, days } = In.indoorDays(inCtx.daily, per.from, per.to);
  inShow(days ? 'open' : 'empty', days ? '' : T`No hi ha lectures de dins d’aquestes dates.`);
  $('inTip').replaceChildren();
  if (!days) return;
  const pts = rows.map((r) => ({ temp: r.tavg, hum: r.havg, m: (daysBetween(per.from, r.d) / Math.max(1, per.n - 1)) * 1440 }));
  const card = metric(pts, (1440 / Math.max(1, per.n - 1)) * 1.5, 'in-');
  const r = In.indoorSummary(rows);
  $('inMetrics').replaceChildren(
    card(T`Temperatura mitjana`, num(r.tavg), '°C', T`Entre ${deg(r.tmin)} i ${deg(r.tmax)}`, 'temp'),
    card(T`Humitat mitjana`, num(r.havg, 0), '%', T`Entre ${num(r.hmin, 0)} i ${num(r.hmax, 0)} %`, 'hum'),
  );
  periodInChart();
}

async function loadIndoor() {
  if (inSample) { $('inDemo').hidden = false; indoor = In.sampleIndoor(ctx, ctx.now); renderIndoor(); return; }
  if (!data.indoorUrl) return;
  const since = indoor?.points.at(-1)?.[0] ?? 0;
  try {
    const saved = token.get();
    const res = await fetch(`${data.indoorUrl}/v1/readings?sensor=interior&since=${since}`, { headers: saved ? { Authorization: `Bearer ${saved}` } : {}, signal: AbortSignal.timeout(20000) });
    if (res.status === 401) { token.set(null); indoor = null; renderIndoor(); inShow('locked', T`Aquesta part és privada.`); return; }
    if (!res.ok) throw new Error(`Interior: HTTP ${res.status}`);
    indoor = In.mergeIndoor(indoor, await res.json(), data.station.tz);
    renderIndoor();
  } catch (e) {
    console.warn(e);
    if (!indoor) inShow('error', T`Ara mateix no es poden carregar les dades de dins. Es tornarà a provar d’aquí a uns minuts.`);
  }
}
$('inForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const button = $('inForm').querySelector('button');
  button.disabled = true;
  try {
    const res = await fetch(`${data.indoorUrl}/v1/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: $('inPass').value }), signal: AbortSignal.timeout(20000) });
    if (res.ok) { token.set((await res.json()).token); $('inPass').value = ''; await loadIndoor(); }
    else $('inNote').textContent = res.status === 401 ? T`La contrasenya no és correcta.` : res.status === 429 ? T`Massa intents. Torna-ho a provar d’aquí a una hora.` : T`Ara mateix no es pot entrar. Torna-ho a provar més tard.`;
  } catch { $('inNote').textContent = T`No hi ha connexió. Torna-ho a provar.`; }
  button.disabled = false;
});

const cel = new URLSearchParams(location.search).get('cel');
function draw() { drawScene($('scene'), previewSky(per ? P.sceneContext(per) : ctx, cel)); day(); history(); homeHistory(); if (!per && inCtx?.cur && indoor) inChart(); }
let paintRun = 0;
/** Pinta tota la pàgina, en directe o amb les dates triades. */
async function paint() {
  const run = ++paintRun, p = period;
  let next = null;
  if (p) {
    let points = [], prev = [];
    if (p.from === p.to) {
      document.documentElement.classList.add('busy');
      const got = await Promise.allSettled([loadPoints(p.from), loadPoints(addDays(p.from, -1))]);
      if (run !== paintRun) return;
      [points, prev] = got.map((g) => { if (g.status === 'rejected') console.warn(g.reason); return g.value ?? []; });
    }
    next = P.buildPeriod(ctx, p, points, prev);
  }
  document.documentElement.classList.remove('busy');
  per = next;
  modeUi(); hero(); insights(); metrics(); forecast(); records(); corrections(); curios(); howItWorks(); draw(); renderIndoor();
}
let fromUrl = true;
function render() {
  ctx = I.buildContext(data, data.demo ? data.generatedAt : Date.now());
  if (fromUrl) {
    fromUrl = false;
    const q = new URLSearchParams(location.search);
    if (q.has('des')) return setPeriod({ from: q.get('des'), to: q.get('fins') ?? q.get('des') }, false);
  }
  return paint();
}

async function load() {
  try {
    const res = window.__DATA__ ? null : await fetch('data/weather.json', { cache: 'no-cache' });
    if (res && !res.ok) throw new Error(`HTTP ${res.status}`);
    data = window.__DATA__ ?? await res.json();
  } catch (e) {
    console.error(e);
    // Amb dades ja carregades, la pàgina les manté i ho torna a provar més tard.
    if (!data) { $('updated').textContent = T`Sense connexió`; $('headline').textContent = T`No s’han pogut carregar les dades. Torna-ho a provar d’aquí a uns minuts.`; }
  }
  if (!data) return;
  await render();
  await Promise.all([data.demo ? null : refresh(), loadIndoor()]);
}

const FORECAST_AGE = 60 * 60 * 1000;
let forecastAt = 0, forecastNow = null;
/** Completa el fitxer publicat amb dades del moment. Si falla, es queda el que ja es veia. */
async function refresh() {
  const jobs = [];
  if (data.liveUrl) {
    jobs.push(fetch(data.liveUrl, { signal: AbortSignal.timeout(20000) })
      .then((r) => { if (!r.ok) throw new Error(`Dades en directe: HTTP ${r.status}`); return r.json(); })
      .then((live) => { data = mergeLive(data, live, Date.now()); }));
  }
  if (Date.now() - Math.max(data.generatedAt, forecastAt) > FORECAST_AGE) {
    jobs.push(fetchForecast(data.station, 1).then((f) => { forecastNow = f; forecastAt = Date.now(); }));
  }
  const done = await Promise.allSettled(jobs);
  for (const d of done) if (d.status === 'rejected') console.warn(d.reason);
  if (forecastAt > data.generatedAt) data.forecast = forecastNow;
  if (jobs.length) await render();
}

for (const n of document.querySelectorAll('[data-icon]')) n.append(ico(n.dataset.icon));
pills($('series'), ALL_SERIES.map((s) => [s, s.name]), series, (s) => { series = s; if (ctx) day(); });
for (const [i] of IN_SERIES.entries()) $('series').children[SERIES.length + i].hidden = true;
pills($('ranges'), RANGES, range, (r) => { range = r; zoom = []; if (ctx) history(); });
$('pickOpen').onclick = $('pickName').onclick = () => { if (ctx) openPicker(); };
$('pickPrev').onclick = () => setPeriod(P.shift(period, -1));
$('pickNext').onclick = () => setPeriod(P.shift(period, 1));
$('pickLive').onclick = () => { setPeriod(null); $('pickOpen').focus({ preventScroll: true }); };
$('pickCancel').onclick = () => $('pick').close();
$('pick').addEventListener('click', (e) => { if (e.target === $('pick')) $('pick').close(); });
$('pickForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const from = $('pickFrom').value, p = { from, to: $('pickTo').value || from };
  if (!P.clamp(p, firstDay(), ctx.date)) { $('pickError').textContent = T`Hi ha dades ${since(dayFull(firstDay()))} fins avui.`; return; }
  $('pick').close();
  setPeriod(p);
});
// Menú d'idiomes. En triar-ne un, es desa i la pàgina es torna a carregar traduïda.
const langItems = [...$('langList').children];
const langMenu = (open) => { $('langList').hidden = !open; $('langOpen').setAttribute('aria-expanded', open); };
function useLang(next) {
  const u = new URL(location.href);
  u.searchParams.delete('idioma');
  try { localStorage.setItem('idioma', next); } catch { u.searchParams.set('idioma', next); }
  window.history.replaceState(null, '', u);
  location.reload();
}
$('langNow').textContent = lang.toUpperCase();
for (const b of langItems) {
  if (b.value === lang) { b.setAttribute('aria-current', 'true'); $('langOpen').setAttribute('aria-label', `${$('langOpen').getAttribute('aria-label')}: ${b.textContent}`); }
  b.onclick = () => { if (b.value === lang) { langMenu(false); $('langOpen').focus({ preventScroll: true }); } else useLang(b.value); };
}
$('langOpen').onclick = () => langMenu($('langList').hidden);
$('lang').addEventListener('keydown', (e) => {
  const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
  if (e.key === 'Escape' && !$('langList').hidden) { langMenu(false); $('langOpen').focus({ preventScroll: true }); }
  if (!step) return;
  e.preventDefault();
  const at = langItems.indexOf(document.activeElement);
  langMenu(true);
  langItems[at < 0 ? langItems.findIndex((b) => b.value === lang) : (at + step + langItems.length) % langItems.length].focus({ preventScroll: true });
});
$('lang').addEventListener('focusout', (e) => { if (e.relatedTarget && !$('lang').contains(e.relatedTarget)) langMenu(false); });
document.addEventListener('pointerdown', (e) => { if (!$('lang').contains(e.target)) langMenu(false); });
// Si el menú falla, les dades s'han de veure igualment.
let syncMenu = () => {};
try { syncMenu = setupMenu(); } catch (e) { console.error(e); }
// Seccions plegades. Els gràfics no es poden mesurar mentre no es veuen: es dibuixen en obrir-les.
function openFold(section) { const box = section?.querySelector(':scope > details'); if (box) box.open = true; }
for (const box of document.querySelectorAll('.fold > details')) {
  box.addEventListener('toggle', () => { hideTip(); syncMenu(); });
}
document.addEventListener('click', (e) => { const a = e.target.closest('a[href^="#"]'); if (a) openFold($(a.hash.slice(1))); });
if (location.hash) openFold($(location.hash.slice(1)));
for (const box of document.querySelectorAll('details.sub')) box.addEventListener('toggle', () => { hideTip(); if (box.open && ctx) history(); });
// Seccions resumides: «Més detalls», o tocar els valors, ho ensenya tot.
for (const b of document.querySelectorAll('[data-open]')) {
  const section = $(b.dataset.open);
  b.onclick = () => { hideTip(); b.setAttribute('aria-expanded', section.classList.toggle('open')); syncMenu(); };
  // En captura, perquè el primer toc en una targeta la desplegui en lloc d'anar al gràfic.
  section.addEventListener('click', (e) => {
    if (section.classList.contains('open') || !e.target.closest('.metrics, .vent, #recs') || e.target.closest('.why, .airinfo')) return;
    e.preventDefault(); e.stopPropagation(); b.click();
  }, true);
}
$('airBtn').onclick = () => { $('airInfo').hidden = !$('airInfo').hidden; $('airBtn').setAttribute('aria-expanded', !$('airInfo').hidden); };
$('insMore').onclick = () => $('insMore').setAttribute('aria-expanded', $('insights').classList.toggle('all'));
let width = innerWidth, timer;
addEventListener('resize', () => { if (innerWidth === width) return; width = innerWidth; clearTimeout(timer); timer = setTimeout(() => ctx && draw(), 120); });
addEventListener('scroll', hideTip, { passive: true });
document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
setInterval(() => { if (!document.hidden) load(); }, REFRESH);
load();
