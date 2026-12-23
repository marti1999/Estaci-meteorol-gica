// Dates triades: intervals de calendari, agrupacions i conclusions d'un dia o d'un període passat. Funcions pures, sense DOM.
import { isNum, addDays, daysBetween, summarize, sunPosition, sunTimes, clearSky, moonPhase, moonName } from './meteo.js';
import { onDay, num, deg, clock, dayMonth, dayShort, dayFull, dayLong, monthTick, monthYear, plural, capital, duration } from './format.js';
import { T } from './i18n.js';
import { feeling } from './insights.js';
import { toDays, windRose } from './readings.js';

const WET = 1; // mm: a partir d'aquí un dia compta com a dia de pluja
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const total = (a) => (a.length ? a.reduce((x, y) => x + y, 0) : null);
const col = (rows, k) => rows.map((r) => r[k]).filter(isNum);
const top = (rows, k, dir = 1) => rows.filter((r) => isNum(r[k])).reduce((a, b) => (!a || dir * (b[k] - a[k]) > 0 ? b : a), null);

// ---------- Calendari ----------
export const monday = (d) => addDays(d, -((new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7));
export const monthStart = (d) => `${d.slice(0, 7)}-01`;
export const monthEnd = (d) => addDays(monthStart(addDays(monthStart(d), 31)), -1);
export const length = (p) => daysBetween(p.from, p.to) + 1;
const isMonth = (p) => p.from === monthStart(p.from) && p.to === monthEnd(p.from);

export function periodName(p) {
  if (p.from === p.to) return dayLong(p.from);
  if (isMonth(p)) return monthYear(p.from);
  return `${p.from.slice(0, 4) === p.to.slice(0, 4) ? dayMonth(p.from) : dayFull(p.from)} – ${dayFull(p.to)}`;
}
/** El període anterior o el següent: un mes sencer es mou per mesos, i la resta, tants dies com dura. */
export function shift(p, dir) {
  if (isMonth(p)) {
    const from = dir < 0 ? monthStart(addDays(p.from, -1)) : addDays(p.to, 1);
    return { from, to: monthEnd(from) };
  }
  const n = length(p) * dir;
  return { from: addDays(p.from, n), to: addDays(p.to, n) };
}
/** Ordena les dates i les retalla al que hi ha mesurat. Torna null si no en queda res. */
export function clamp(p, first, last) {
  const ok = (d) => typeof d === 'string' && /^\d{4}-\d\d-\d\d$/.test(d) && !Number.isNaN(Date.parse(d)) && addDays(d, 0) === d;
  if (!ok(p.from) || !ok(p.to)) return null;
  let [from, to] = [p.from, p.to].sort();
  if (to < first || from > last) return null;
  if (from < first) from = first;
  if (to > last) to = last;
  return { from, to };
}
export function presets(first, today) {
  const y = addDays(today, -1), w = monday(today), m = monthStart(today), pm = addDays(m, -1);
  const lastYear = `${+today.slice(0, 4) - 1}${today.slice(4)}`;
  return [
    [T`Ahir`, { from: y, to: y }],
    [T`Aquesta setmana`, { from: w, to: today }],
    [T`Setmana passada`, { from: addDays(w, -7), to: addDays(w, -1) }],
    [T`Aquest mes`, { from: m, to: today }],
    [T`Mes passat`, { from: monthStart(pm), to: pm }],
    [T`Avui fa un any`, { from: lastYear, to: lastYear }],
  ].filter(([, p]) => p.from !== today).map(([name, p]) => [name, clamp(p, first, today)]).filter(([, p]) => p);
}

// ---------- Agrupacions ----------
export const CHILD = { month: 'day', week: 'day', day: 'hour' };
export const unitName = (unit) => ({ month: T`un mes`, week: T`una setmana, de dilluns a diumenge`, day: T`un dia`, hour: T`una hora` })[unit];
/** Interval de les barres segons quants dies són i quantes barres hi caben. */
export const unitFor = (days, maxBars) => (days <= 1 ? 'hour' : days <= Math.min(maxBars, 100) ? 'day' : days <= 400 ? 'week' : 'month');

/** Una barra per dia, setmana de calendari o mes, amb els dies sense lectures com a barres buides. */
export function group(rows, normals, unit, from, to) {
  const by = new Map(rows.map((r) => [r.d, r]));
  const out = [];
  for (let a = from; a <= to;) {
    const full = unit === 'day' ? a : unit === 'week' ? addDays(monday(a), 6) : monthEnd(a);
    const b = full < to ? full : to;
    const g = [], n = [];
    for (let d = a; d <= b; d = addDays(d, 1)) {
      if (by.has(d)) g.push(by.get(d));
      const q = normals?.days?.[d.slice(5)];
      if (q) n.push(q);
    }
    const whole = unit === 'month' && a === monthStart(a);
    out.push({
      unit, from: a, to: b, count: g.length,
      name: unit === 'day' ? capital(dayLong(a)) : whole ? capital(monthYear(a)) : a === b ? dayFull(a) : `${dayShort(a)} – ${dayFull(b)}`,
      tick: unit === 'month' ? monthTick(a) : dayShort(a),
      tmax: top(g, 'tmax')?.tmax ?? null, tmin: top(g, 'tmin', -1)?.tmin ?? null, amax: mean(col(g, 'tmax')), amin: mean(col(g, 'tmin')),
      rain: total(col(g, 'rain')), ...others(g), nmax: mean(n.map((q) => q.tmax)), nmin: mean(n.map((q) => q.tmin)),
    });
    a = addDays(b, 1);
  }
  return out;
}

/** Energia solar d'una hora, comptant també el tram que comença a l'hora anterior. */
const hourly = (points, h) => {
  let wh = null;
  points.forEach((p, i) => {
    const dt = i ? (p.m - points[i - 1].m) / 60 : 0;
    if (Math.floor(p.m / 60) === h && isNum(p.solar)) wh = (wh ?? 0) + (dt > 0 && dt <= 0.5 ? p.solar * dt : 0);
  });
  return wh === null ? null : wh / 1000;
};

/** Les 24 hores d'un dia. La pluja arriba acumulada: cada hora és la diferència amb l'anterior. */
export function hours(d, points) {
  let before = 0;
  return Array.from({ length: 24 }, (_, h) => {
    const prev = points.filter((p) => Math.floor(p.m / 60) === h - 1).slice(-1);
    const g = points.filter((p) => Math.floor(p.m / 60) === h);
    const s = summarize(g);
    const rain = isNum(s.rain) ? Math.max(0, Math.round((s.rain - before) * 100) / 100) : null;
    if (isNum(s.rain)) before = Math.max(before, s.rain);
    return { unit: 'hour', from: d, to: d, count: g.length, h, name: T`De ${h} a ${h + 1} h`, tick: T`${h} h`, tmax: s.tmax, tmin: s.tmin, rain, hum: s.havg, hmin: s.hmin, hmax: s.hmax, dew: s.davg, dmin: s.dmin, dmax: s.dmax, press: s.pavg, pmin: s.pmin, pmax: s.pmax,
      wind: s.wind, gust: s.gust, solar: s.solarMax, uv: s.uv, kwh: hourly(points, h), feel: s.favg, fmin: s.fmin, fmax: s.fmax, rate: s.rate, rose: windRose([...prev, ...g]), nmax: null, nmin: null };
  });
}

// ---------- Resum del període ----------
// Magnituds de cada barra, a més de temperatura i pluja: mitjana, mínima o màxima dels dies.
const MEANS = ['hum', 'dew', 'press', 'wind', 'feel'], LOWS = ['hmin', 'dmin', 'pmin', 'fmin'], HIGHS = ['hmax', 'dmax', 'pmax', 'fmax', 'rate', 'gust', 'solar', 'uv'];
function others(g) {
  const roses = g.map((r) => r.rose).filter(Boolean);
  return Object.fromEntries([
    ...MEANS.map((k) => [k, mean(col(g, k))]), ...LOWS.map((k) => [k, top(g, k, -1)?.[k] ?? null]), ...HIGHS.map((k) => [k, top(g, k)?.[k] ?? null]),
    ['kwh', total(col(g, 'kwh'))],
    ['rose', roses.length ? roses[0].map((_, i) => roses.reduce((s, r) => s + r[i], 0)) : null],
  ]);
}
/** Direcció d'on ha vingut més vent (0 = nord, 1 = nord-est…) i quina part del total representa. */
export function mainWind(rose) {
  if (!rose) return null;
  const i = rose.indexOf(Math.max(...rose));
  return { i, share: rose[i] / rose.reduce((a, b) => a + b, 0) };
}

export const allDays = (c) => [...c.daily, ...toDays(c.today)];

export function buildPeriod(c, p, points = [], prevPoints = []) {
  const single = p.from === p.to, all = allDays(c);
  const pick = (q) => all.filter((r) => r.d >= q.from && r.d <= q.to);
  const rows = pick(p), before = shift(p, -1), prev = pick(before);
  const s = single && points.length ? summarize(points) : null;
  const avg = (k) => mean(col(rows, k));
  const sum = {
    tavg: avg('tavg'), tmax: top(rows, 'tmax')?.tmax ?? null, tmin: top(rows, 'tmin', -1)?.tmin ?? null,
    hum: avg('hum'), dew: avg('dew'), wind: avg('wind'), press: avg('press'), gust: top(rows, 'gust')?.gust ?? null, rain: total(col(rows, 'rain')),
    uv: top(rows, 'uv')?.uv ?? null, solar: top(rows, 'solar')?.solar ?? null, kwh: total(col(rows, 'kwh')), run: total(col(rows, 'run')),
  };
  // El dia d'avui encara no té la màxima ni la mínima definitives: no es compara amb el normal.
  const full = rows.filter((r) => r.d < c.date && isNum(r.tmax) && isNum(r.tmin) && c.normals?.days?.[r.d.slice(5)]);
  const norm = full.length ? { tmax: mean(full.map((r) => c.normals.days[r.d.slice(5)].tmax)), tmin: mean(full.map((r) => c.normals.days[r.d.slice(5)].tmin)) } : null;
  const anomaly = norm ? mean(full.map((r) => (r.tmax + r.tmin) / 2)) - (norm.tmax + norm.tmin) / 2 : null;
  return { c, ...p, n: length(p), single, rows, prev, before, all, points, prevPoints, s, sum, norm, anomaly, wet: rows.filter((r) => r.rain >= WET) };
}

const off = (a) => (Math.abs(a) < 0.5 ? T`dins la normalitat` : `${deg(Math.abs(a))} ${a > 0 ? T`per sobre del normal` : T`per sota del normal`}`);
export function periodHeadline(q) {
  if (!isNum(q.sum.tavg)) return q.single ? T`Aquest dia l’estació no va enviar dades.` : T`En aquestes dates l’estació no va enviar dades.`;
  const base = q.single ? capital(T`Dia ${feeling(q.sum.tavg)}`) : T`Temperatura mitjana`;
  return `${base}${isNum(q.anomaly) ? `, ${off(q.anomaly)}` : ''}.`;
}
export function periodRange(q) {
  if (!isNum(q.sum.tavg)) return '';
  const r = q.sum.rain;
  return T`${q.single ? T`És la mitjana del dia. ` : ''}Mínima ${deg(q.sum.tmin)}, màxima ${deg(q.sum.tmax)}.${isNum(r) ? (r > 0 ? T` Pluja: ${num(r)} mm.` : T` Sense pluja.`) : ''}`;
}

/** Context per pintar el paisatge: migdia passat, amb el sol i la pluja que hi va haver. */
export function sceneContext(q) {
  const { st } = q.c;
  const mid = addDays(q.from, Math.floor((q.n - 1) / 2));
  const times = sunTimes(mid, st.lat, st.lon);
  const part = (f) => times.sunrise + (times.sunset - times.sunrise) * f;
  const now = part(0.6); // prou amunt i a la dreta perquè el sol no tapi el text
  let clear = 0;
  for (let t = times.sunrise; t < times.sunset; t += 9e5) clear += clearSky(sunPosition(t, st.lat, st.lon).altitude) / 4000;
  const n = col(q.rows, 'kwh').length;
  return { now, times, stale: false, sun: sunPosition(part(0.6), st.lat, st.lon), skyRatio: n && clear ? q.sum.kwh / n / clear : null, cur: { rate: q.rows.length && q.wet.length > q.rows.length / 2 ? 1 : 0 } };
}

/** Posició d'un dia entre tots els mesurats. Només es diu si és de les cinc primeres. */
function rank(q, k, dir, name) {
  const v = q.rows[0]?.[k], days = q.all.filter((r) => isNum(r[k]));
  if (!isNum(v) || days.length < 60) return null;
  const pos = days.filter((r) => dir * (r[k] - v) > 0).length + 1;
  return pos <= 5 ? T`El ${['', '', T`2n `, T`3r `, T`4t `, T`5è `][pos]}${name} de l’estació` : null;
}
const on = (d) => onDay(dayMonth(d));
const at = (m) => (isNum(m) ? T` a les ${clock(m)}` : '');

/** Conclusions d'un període ja passat, ordenades per importància. */
export function periodInsights(q) {
  const out = [];
  const add = (prio, tone, icon, title, text) => out.push({ prio, tone, icon, title, text });
  const { sum, rows, single, s, c } = q;
  if (!rows.length) return out;

  if (isNum(q.anomaly)) {
    const a = q.anomaly, n = q.norm;
    add(Math.abs(a) >= 2 ? 80 : 45, 'info', 'thermo', Math.abs(a) < 0.5 ? T`Temperatura dins la normalitat` : T`${deg(Math.abs(a))} ${a > 0 ? T`més càlid` : T`més fred`} del normal`,
      T`${single ? T`Va anar de ${deg(sum.tmin)} a ${deg(sum.tmax)}.` : T`La mitjana va ser de ${deg(sum.tavg)}.`} En aquestes dates el més habitual és anar de ${deg(n.tmin, 0)} a ${deg(n.tmax, 0)}.`);
  }
  if (single) {
    const hot = rank(q, 'tmax', 1, T`dia més calorós`), cold = rank(q, 'tmin', -1, T`dia més fred`);
    if (hot) add(90, 'warn', 'trophy', hot, T`Es va arribar a ${deg(sum.tmax)}${at(s?.tmaxAt)}.`);
    if (cold) add(90, 'warn', 'trophy', cold, T`Es va baixar fins a ${deg(sum.tmin)}${at(s?.tminAt)}.`);
    const wet = sum.rain >= WET ? rank(q, 'rain', 1, T`dia més plujós`) : null;
    if (sum.rain > 0) {
      const wetPts = q.points.filter((p, i) => p.rain > (q.points[i - 1]?.rain ?? 0));
      add(wet ? 88 : 70, 'info', wet ? 'trophy' : 'rain', wet ?? T`Van caure ${num(sum.rain)} mm`, `${wet ? T`Van caure ${num(sum.rain)} mm. ` : ''}${!q.points.length ? '' : wetPts.length > 1 ? T`La pluja va caure entre les ${clock(wetPts[0].m)} i les ${clock(wetPts.at(-1).m)}.` : T`Va ser un ruixat curt.`}`.trim());
    }
    if (isNum(sum.tmax) && sum.tmax - sum.tmin >= 14) add(55, 'info', 'thermo', T`${deg(sum.tmax - sum.tmin)} de diferència en un sol dia`, s ? T`De ${deg(s.tmin)} a les ${clock(s.tminAt)} fins a ${deg(s.tmax)} a les ${clock(s.tmaxAt)}.` : T`De ${deg(sum.tmin)} a ${deg(sum.tmax)}.`);
  } else {
    const hot = top(rows, 'tmax'), cold = top(rows, 'tmin', -1);
    if (hot) add(66, 'info', 'sun', T`El dia més calorós, ${on(hot.d)}`, T`La màxima va ser de ${deg(hot.tmax)}.`);
    if (cold) add(65, 'info', 'thermo', T`El dia més fred, ${on(cold.d)}`, T`La mínima va ser de ${deg(cold.tmin)}.`);
    const w = top(rows, 'rain');
    if (sum.rain > 0) add(70, 'info', 'rain', T`${num(sum.rain)} mm de pluja`, T`${q.wet.length ? T`Va ploure ${plural(q.wet.length, T`dia`, T`dies`)}. ` : ''}El més plujós va ser ${on(w.d)}, amb ${num(w.rain)} mm.`);
    else if (sum.rain === 0) add(60, 'info', 'drop', T`Ni una gota de pluja`, T`L’estació no va recollir aigua en ${plural(rows.length, T`dia`, T`dies`)}.`);
    const warm = rows.filter((r) => r.tmin >= 20).length, hot30 = rows.filter((r) => r.tmax >= 30).length;
    if (hot30) add(58, 'warn', 'sun', T`${plural(hot30, T`dia`, T`dies`)} de 30° o més`, warm ? T`${warm === 1 ? T`Una nit no va` : T`${num(warm, 0)} nits no van`} baixar de 20°.` : T`Cap nit es va quedar per sobre de 20°.`);
  }
  const ice = rows.filter((r) => r.tmin <= 0).length;
  if (ice) add(75, 'alert', 'snow', single ? T`Va glaçar` : T`${plural(ice, T`dia`, T`dies`)} amb glaçada`, single ? T`La mínima va ser de ${deg(sum.tmin)}${at(s?.tminAt)}.` : T`La temperatura va baixar a zero o menys. La més baixa va ser de ${deg(sum.tmin)}.`);
  if (sum.gust >= 40) {
    const g = top(rows, 'gust'), when = single ? at(q.points.find((p) => p.gust === g.gust)?.m) : ` ${on(g.d)}`;
    add(72, sum.gust >= 50 ? 'alert' : 'warn', 'wind', T`Ratxa de ${num(sum.gust, 0)} km/h`, T`La més forta va arribar${when}.`);
  }

  const compare = (list, title, name) => {
    const t = mean(col(list, 'tavg')), r = total(col(list, 'rain'));
    if (list.length < q.n * 0.8 || !isNum(t) || !isNum(sum.tavg)) return;
    const d = sum.tavg - t;
    add(Math.abs(d) >= 2 ? 62 : 40, 'info', 'chart', Math.abs(d) < 0.5 ? T`Gairebé igual que ${title}` : T`${deg(Math.abs(d))} ${d > 0 ? T`més càlid` : T`més fred`} que ${title}`,
      T`La mitjana ${name} va ser de ${deg(t)}${isNum(r) && isNum(sum.rain) && (r > 0 || sum.rain > 0) ? T`. Hi van caure ${num(r)} mm, i ${single ? T`aquest dia` : T`en aquestes dates`}, ${num(sum.rain)}` : ''}.`);
  };
  compare(q.prev, single ? T`el dia anterior` : isMonth(q) ? T`el mes anterior` : T`el període anterior`, single ? T`del dia abans` : T`d’abans`);
  const back = (d) => addDays(`${+d.slice(0, 4) - 1}${d.slice(4) === '-02-29' ? '-02-28' : d.slice(4)}`, 0);
  if (q.n <= 366) compare(q.all.filter((r) => r.d >= back(q.from) && r.d <= back(q.to)), T`un any abans`, T`d’un any abans`);

  const lost = q.n - rows.length;
  if (lost) add(30, 'info', 'alert', T`${lost === 1 ? T`Falta 1 dia` : T`Falten ${num(lost, 0)} dies`} de dades`, T`L’estació no va enviar lectures aquests dies, i no compten per als resums.`);
  else if (q.to === c.date) add(30, 'info', 'chart', T`El dia d’avui encara no s’ha acabat`, T`Les xifres d’avui poden canviar fins a mitjanit.`);
  return out.sort((a, b) => b.prio - a.prio);
}

/** Extrems d'un sol dia, amb l'hora. */
export function dayExtremes(q) {
  const P = q.points;
  if (!q.single || !P.length) return null;
  const items = [];
  const add = (label, k, dir, fmt, min = -Infinity) => { const p = top(P, k, dir); if (p && p[k] > min) items.push({ label, value: fmt(p[k]), date: T`A les ${clock(p.m)}` }); };
  add(T`Temperatura màxima`, P.some((p) => isNum(p.thi)) ? 'thi' : 'temp', 1, deg);
  add(T`Temperatura mínima`, P.some((p) => isNum(p.tlo)) ? 'tlo' : 'temp', -1, deg);
  add(T`Ratxa més forta`, 'gust', 1, (v) => `${num(v, 0)} km/h`, 0);
  add(T`Humitat màxima`, 'hum', 1, (v) => `${num(v, 0)} %`);
  add(T`Humitat mínima`, 'hum', -1, (v) => `${num(v, 0)} %`);
  add(T`Sol més intens`, 'solar', 1, (v) => `${num(v, 0)} W/m²`, 0);
  return items;
}

export function periodCuriosities(q) {
  const out = [];
  const add = (value, unit, text) => out.push({ value, unit, text });
  const { sum, single, c } = q, { st } = c;
  const when = single ? T`aquell dia` : T`aquells dies`;
  if (sum.rain >= 1) add(num(sum.rain * 100, 0), T`litres`, T`Aigua que va caure ${when} sobre una teulada de 100 m². Omple unes ${num((sum.rain * 100) / 150, 0)} banyeres.`);
  if (sum.kwh >= 0.05) add(num(sum.kwh), 'kWh/m²', T`Energia del sol rebuda ${when}. Un metre quadrat de placa solar en trauria per carregar el mòbil unes ${num((sum.kwh * 200) / 15, 0)} vegades.`);
  if (sum.run >= 1) add(num(sum.run, 0), 'km', T`Distància que va recórrer ${when} l’aire que passava per l’estació.`);
  const a = sunTimes(q.from, st.lat, st.lon).length, b = sunTimes(q.to, st.lat, st.lon).length;
  if (single) {
    add(duration(a), '', T`De claror, de la sortida a la posta del sol.`);
    const m = moonPhase(Date.parse(`${q.from}T21:00:00Z`));
    add(capital(moonName(m)), '', T`Aquella nit tenia il·luminat un ${num((1 - Math.cos(2 * Math.PI * m)) * 50, 0)}% de la cara que veiem.`);
  } else if (Math.abs(b - a) >= 1 && q.n <= 200) add(num(Math.abs(b - a), 0), T`minuts`, T`De claror que es van ${b > a ? T`guanyar` : T`perdre`} entre el primer dia i l’últim.`);
  return out;
}

/** Valors per dia de les dates triades i de les anteriors, per dibuixar-los sobre el mateix eix. */
export function dailySeries(rows, from, key) {
  let acc = 0;
  return rows.map((r) => {
    const v = r[key === 'temp' ? 'tavg' : key];
    if (key === 'rain' && isNum(v)) acc += v;
    return [daysBetween(from, r.d), key === 'rain' ? acc : v ?? null];
  });
}
