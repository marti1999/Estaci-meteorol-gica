import { isNum, addDays, windPoint } from './meteo.js';
import { article, num, deg, clock, clockMs, dayShort, dayFull, weekday, capital, plural } from './format.js';
import * as I from './insights.js';
import { dayChart, tempHistory, rainHistory, bucket, spark, el, hideTip } from './charts.js';
import { drawScene } from './scene.js';
import { mergeLive } from './readings.js';
import { fetchForecast } from './forecast.js';
import { icon, weatherIcon } from './icons.js';
import * as In from './indoor.js';

const $ = (id) => document.getElementById(id);
const REFRESH = 5 * 60 * 1000;
const SERIES = [
  { key: 'temp', name: 'Temperatura', unit: '°C' }, { key: 'hum', name: 'Humitat', unit: '%' }, { key: 'wind', name: 'Vent', unit: 'km/h', zero: true, min: 5 },
  { key: 'press', name: 'Pressió', unit: 'hPa' }, { key: 'rain', name: 'Pluja', unit: 'mm', zero: true }, { key: 'solar', name: 'Sol', unit: 'W/m²', zero: true, min: 100 },
];
const RANGES = [[30, '30 dies'], [90, '90 dies'], [365, '1 any'], [Infinity, 'Tot']];
let data, ctx, series = SERIES[0], range = 30;

/** Crea un element amb text segur. */
function h(tag, cls, ...kids) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  n.append(...kids.filter((k) => k !== null && k !== undefined));
  return n;
}
const ico = (name) => { const t = document.createElement('template'); t.innerHTML = icon(name); return t.content.firstChild; };

function hero() {
  const { cur, sum, st } = ctx;
  $('place').textContent = st.place;
  $('demo').hidden = !data.demo;
  $('updated').textContent = isNum(cur.epoch) ? `${ctx.stale ? 'Última lectura' : 'Actualitzat'} ${ctx.ageMin > 1440 ? article('el', dayShort(new Date(cur.epoch * 1000).toISOString().slice(0, 10))) : `a les ${clockMs(cur.epoch * 1000, st.tz)}`}` : 'Sense lectures';
  $('temp').replaceChildren(num(cur.temp), h('sup', '', '°'));
  $('headline').textContent = I.headline(ctx);
  const bits = [];
  if (isNum(cur.feels) && Math.abs(cur.feels - cur.temp) >= 1) bits.push(`Sensació de ${deg(cur.feels)}`);
  if (isNum(sum.tmin)) bits.push(`Avui: mínima ${deg(sum.tmin)}, màxima ${deg(sum.tmax)}`);
  $('range').textContent = bits.join('. ');
  document.title = isNum(cur.temp) ? `${deg(cur.temp)} a ${st.place}` : `El temps a ${st.place}`;
}

function insights() {
  const all = I.insights(ctx).slice(0, 7);
  $('insights').replaceChildren(...(all.length ? all.map((x, i) => h('article', `ins ${x.tone}${i ? '' : ' top'}`, ico(x.icon), h('h3', '', x.title), h('p', '', x.text)))
    : [h('p', 'empty', 'Tot tranquil: ara mateix no hi ha res destacable.')]));
}

function activities() {
  const a = I.activities(ctx);
  $('moment').hidden = !a.length;
  $('activities').replaceChildren(...a.map((x) => h('li', '', ico(x.icon), h('strong', '', x.name), h('em', '', ['Ara no', 'Regular', 'Sí, endavant'][x.level]), h('span', '', x.why))));
}

function compass(dir) {
  const s = el('svg', { class: 'compass', viewBox: '0 0 52 52', role: 'img', 'aria-label': `Vent del ${windPoint(dir)}` });
  s.append(el('circle', { cx: 26, cy: 26, r: 22, fill: 'none', stroke: 'var(--line)', 'stroke-width': 3 }), el('path', { d: 'M26 36 20 12 26 16 32 12Z', fill: 'var(--today)', transform: `rotate(${dir} 26 26)` }));
  return s;
}
function metrics() {
  const { cur, today } = ctx, v = I.verdicts(ctx);
  const card = (label, value, unit, verdict, key, zero, extra) => h('div', 'met', h('div', 'lab', h('span', '', label), extra), h('p', 'val', value, h('small', '', unit)), h('p', 'ver', verdict), spark(today, key, zero));
  $('metrics').replaceChildren(
    card('Humitat', num(cur.hum, 0), '%', v.hum, 'hum'),
    card('Vent', num(cur.wind), 'km/h', v.wind, 'wind', true, isNum(cur.dir) && cur.wind >= 2 ? compass(cur.dir) : null),
    card('Pluja d’avui', num(cur.rain), 'mm', v.rain, 'rain', true),
    card('Pressió', num(cur.press, 0), 'hPa', v.press, 'press'),
    card('Índex UV', num(cur.uv, 0), '', isNum(cur.solar) ? `${v.uv}. Sol: ${num(cur.solar, 0)} W/m²` : v.uv, 'solar', true),
    card('Punt de rosada', num(cur.dew), '°C', v.dew, 'dew'),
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
function day() { $('unit').textContent = series.key === 'rain' ? 'mm acumulats' : series.unit; dayChart($('dayChart'), ctx.today, ctx.yesterday, series); }

function forecast() {
  const f = (ctx.forecast?.daily ?? []).filter((d) => d.d >= ctx.date && isNum(d.tmin) && isNum(d.tmax));
  if (!f.length) { $('forecast').replaceChildren(h('li', 'empty', 'Ara mateix no hi ha previsió disponible.')); return; }
  const lo = Math.min(...f.map((d) => d.tmin)), span = Math.max(...f.map((d) => d.tmax)) - lo || 1;
  $('forecast').replaceChildren(...f.map((d) => {
    const [ic, name] = weatherIcon(d.code);
    const bar = h('i', ''); bar.style.left = `${((d.tmin - lo) / span) * 100}%`; bar.style.right = `${(1 - (d.tmax - lo) / span) * 100}%`;
    const g = ico(ic); g.removeAttribute('aria-hidden'); g.setAttribute('role', 'img'); g.setAttribute('aria-label', name);
    return h('li', '', h('span', 'd', d.d === ctx.date ? 'Avui' : d.d === addDays(ctx.date, 1) ? 'Demà' : capital(weekday(d.d))), g,
      h('span', 'r', d.rain >= 0.1 || d.prob >= 20 ? `${num(d.rain)} mm, ${num(d.prob, 0)}%` : ''), h('span', 'lo', deg(d.tmin, 0)), h('span', 'bar', bar), h('span', 'hi', deg(d.tmax, 0)));
  }));
}

function history() {
  const days = ctx.daily.filter((d) => range === Infinity || d.d >= addDays(ctx.date, -range));
  const bars = bucket(days, ctx.normals, Math.max(30, Math.floor($('tempHist').clientWidth / 7)));
  $('normKey').hidden = !ctx.normals;
  tempHistory($('tempHist'), bars); rainHistory($('rainHist'), bars);
  const wet = days.filter((d) => d.rain >= 1), total = days.reduce((s, d) => s + (d.rain ?? 0), 0);
  const t = days.map((d) => d.tavg).filter(isNum);
  $('histSummary').textContent = days.length ? `${plural(days.length, 'dia', 'dies')} amb una temperatura mitjana de ${t.length ? deg(t.reduce((a, b) => a + b, 0) / t.length) : '–'}. Ha plogut ${plural(wet.length, 'dia', 'dies')}, amb ${num(total)} mm en total.${bars.length < days.length ? ` Cada barra resumeix ${bars[0].size} dies.` : ''}` : 'L’historial apareixerà quan l’estació tingui dies complets.';
  $('histRows').replaceChildren(...[...days].reverse().map((d) => h('tr', '', h('td', '', `${dayShort(d.d)} ${d.d.slice(0, 4)}`), h('td', '', deg(d.tmin)), h('td', '', deg(d.tmax)), h('td', '', `${num(d.rain)} mm`), h('td', '', `${num(d.gust, 0)} km/h`))));
}

function records() {
  const r = I.records(ctx);
  $('records').hidden = !r;
  if (!r) return;
  $('recSince').textContent = `Entre ${plural(r.count, 'dia mesurat', 'dies mesurats')}, des ${article('del', r.since)}.`;
  $('recs').replaceChildren(...r.items.map((x) => h('div', '', h('dt', '', x.label), h('dd', '', h('b', '', x.value), x.date))));
}
const KINDS = { temp: ['Temperatura', '°C', 'de temperatura'], hum: ['Humitat', '%', 'd’humitat'], press: ['Pressió', 'hPa', 'de pressió'], wind: ['Vent', 'km/h', 'de vent'], gust: ['Ratxa', 'km/h', 'de ratxa'], rain: ['Pluja', 'mm', 'de pluja'], solar: ['Sol', 'W/m²', 'de sol'], uv: ['Índex UV', '', 'd’UV'] };
function corrections() {
  const list = (data.corrections ?? []).filter((e) => KINDS[e.k]);
  const pending = data.pending ?? 0;
  $('corregides').hidden = !list.length && !pending;
  const by = {};
  for (const e of list) by[e.k] = (by[e.k] ?? 0) + 1;
  const parts = Object.entries(by).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${num(n, 0)} ${KINDS[k][2]}`);
  $('fixSummary').textContent = `${list.length ? `L’estació ha enviat ${plural(list.length, 'valor impossible', 'valors impossibles')}: ${parts.join(', ')}. S’han substituït per un valor entre la lectura d’abans i la de després, i no compten per als rècords.` : 'De moment no s’ha trobat cap valor impossible.'}${pending ? ` Encara ${pending === 1 ? 'falta 1 dia' : `falten ${num(pending, 0)} dies`} de l’historial per descarregar i revisar.` : ''}`;
  $('corregides').querySelector('details').hidden = !list.length;
  $('fixRows').replaceChildren(...list.slice(0, 300).map((e) => {
    const [name, unit] = KINDS[e.k];
    const val = (v) => (isNum(v) ? `${num(v)} ${unit}`.trim() : 'Descartat');
    return h('tr', '', h('td', '', `${e.d.split('-').reverse().join('/')} ${clock(e.m)}${e.to > e.m ? `–${clock(e.to)}` : ''}`), h('td', '', name), h('td', '', val(e.raw)), h('td', '', val(e.fix)));
  }));
  const recent = list.filter((e) => e.d >= addDays(ctx.date, -1)).length;
  $('fixToday').hidden = !recent;
  $('fixToday').textContent = `Entre ahir i avui s’${recent === 1 ? 'ha corregit 1 lectura errònia' : `han corregit ${recent} lectures errònies`}.`;
}
const curios = () => $('curios').replaceChildren(...I.curiosities(ctx).map((x) => h('div', '', h('b', '', x.value, x.unit ? h('small', '', x.unit) : null), h('p', '', x.text))));

/** Secció «Com està muntat»: el text és a index.html i aquí només hi van les xifres. */
function howItWorks() {
  const days = ctx.daily.length, fixes = (data.corrections ?? []).length;
  if (days) $('howDays').textContent = `${plural(days, 'dia complet', 'dies complets')} des ${article('del', dayFull(ctx.daily[0].d))}.`;
  $('howFix').textContent = fixes ? `De moment n’ha corregit ${num(fixes, 0)}.` : '';
}

const IN_SERIES = [{ ...SERIES[0], names: ['A dins', 'A fora'] }, { ...SERIES[1], names: ['A dins', 'A fora'] }];
const TOKEN = 'interior-token';
const inSample = new URLSearchParams(location.search).get('interior') === 'exemple';
let indoor = null, inCtx = null, inSeries = IN_SERIES[0];
// Amb el navegador en mode privat estricte, localStorage pot fallar: llavors la contrasenya es demana cada cop.
const token = {
  value: null,
  get() { try { return localStorage.getItem(TOKEN) ?? this.value; } catch { return this.value; } },
  set(v) { this.value = v; try { if (v) localStorage.setItem(TOKEN, v); else localStorage.removeItem(TOKEN); } catch { /* queda a la memòria */ } },
};

function inChart() { $('inUnit').textContent = inSeries.unit; dayChart($('inChart'), inCtx.today, ctx.today, inSeries); }
function inShow(state, note) {
  $('interior').hidden = $('navIndoor').hidden = false;
  $('inForm').hidden = state !== 'locked';
  $('inBody').hidden = state !== 'open';
  $('inNote').textContent = note;
}
function renderIndoor() {
  if (!indoor) return;
  inCtx = In.indoorContext(indoor, ctx, inSample ? ctx.now : Date.now());
  const { cur, diff } = inCtx;
  inShow(cur ? 'open' : 'empty', In.indoorNote(inCtx));
  if (!cur) return;
  const t = In.indoorTip(inCtx);
  $('inTip').replaceChildren(...(t ? [ico(t.icon), h('h3', '', t.title), h('p', '', t.text)] : []));
  const card = (label, value, unit, verdict, key) => h('div', 'met', h('div', 'lab', h('span', '', label)), h('p', 'val', value, h('small', '', unit)), h('p', 'ver', verdict), spark(inCtx.today, key));
  $('inMetrics').replaceChildren(
    card('Temperatura', num(cur.temp), '°C', `${In.tempVerdict(cur.temp)}${isNum(diff) && Math.abs(diff) >= 0.5 ? `. ${num(Math.abs(diff))}° ${diff > 0 ? 'més' : 'menys'} que a fora` : ''}`, 'temp'),
    card('Humitat', num(cur.hum, 0), '%', In.humVerdict(cur.hum), 'hum'),
  );
  inChart();
}

async function loadIndoor() {
  if (inSample) { $('inDemo').hidden = false; indoor = In.sampleIndoor(ctx, ctx.now); renderIndoor(); return; }
  if (!data.indoorUrl) return;
  const since = indoor?.points.at(-1)?.[0] ?? 0;
  try {
    const saved = token.get();
    const res = await fetch(`${data.indoorUrl}/v1/readings?sensor=interior&since=${since}`, { headers: saved ? { Authorization: `Bearer ${saved}` } : {}, signal: AbortSignal.timeout(20000) });
    if (res.status === 401) { token.set(null); indoor = null; inShow('locked', 'Aquesta part és privada.'); return; }
    if (!res.ok) throw new Error(`Interior: HTTP ${res.status}`);
    indoor = In.mergeIndoor(indoor, await res.json(), data.station.tz);
    renderIndoor();
  } catch (e) {
    console.warn(e);
    if (!indoor) inShow('error', 'Ara mateix no es poden carregar les dades de dins. Es tornarà a provar d’aquí a uns minuts.');
  }
}
$('inForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const button = $('inForm').querySelector('button');
  button.disabled = true;
  try {
    const res = await fetch(`${data.indoorUrl}/v1/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: $('inPass').value }), signal: AbortSignal.timeout(20000) });
    if (res.ok) { token.set((await res.json()).token); $('inPass').value = ''; await loadIndoor(); }
    else $('inNote').textContent = res.status === 401 ? 'La contrasenya no és correcta.' : res.status === 429 ? 'Massa intents. Torna-ho a provar d’aquí a una hora.' : 'Ara mateix no es pot entrar. Torna-ho a provar més tard.';
  } catch { $('inNote').textContent = 'No hi ha connexió. Torna-ho a provar.'; }
  button.disabled = false;
});

function draw() { drawScene($('scene'), ctx); day(); history(); if (inCtx?.cur && indoor) inChart(); }
function render() {
  ctx = I.buildContext(data, data.demo ? data.generatedAt : Date.now());
  hero(); insights(); activities(); metrics(); forecast(); records(); corrections(); curios(); howItWorks(); draw(); renderIndoor();
}

async function load() {
  try {
    const res = window.__DATA__ ? null : await fetch('data/weather.json', { cache: 'no-cache' });
    if (res && !res.ok) throw new Error(`HTTP ${res.status}`);
    data = window.__DATA__ ?? await res.json();
  } catch (e) {
    console.error(e);
    // Amb dades ja carregades, la pàgina les manté i ho torna a provar més tard.
    if (!data) { $('updated').textContent = 'Sense connexió'; $('headline').textContent = 'No s’han pogut carregar les dades. Torna-ho a provar d’aquí a uns minuts.'; }
  }
  if (!data) return;
  render();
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
  if (jobs.length) render();
}

for (const n of document.querySelectorAll('[data-icon]')) n.append(ico(n.dataset.icon));
pills($('series'), SERIES.map((s) => [s, s.name]), series, (s) => { series = s; if (ctx) day(); });
pills($('inSeries'), IN_SERIES.map((s) => [s, s.name]), inSeries, (s) => { inSeries = s; if (inCtx) inChart(); });
pills($('ranges'), RANGES, range, (r) => { range = r; if (ctx) history(); });
let width = innerWidth, timer;
addEventListener('resize', () => { if (innerWidth === width) return; width = innerWidth; clearTimeout(timer); timer = setTimeout(() => ctx && draw(), 120); });
addEventListener('scroll', hideTip, { passive: true });
document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
setInterval(() => { if (!document.hidden) load(); }, REFRESH);
load();
