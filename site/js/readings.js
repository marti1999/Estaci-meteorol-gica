// De les respostes de Weather Underground a les dades de la web. Ho fan servir GitHub Actions i el navegador.
import { isNum, summarize, localParts, addDays } from './meteo.js';
import { cleanPoints } from './clean.js';
import { calibrate } from './calibrate.js';

const n = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const day = (o) => o.obsTimeLocal.slice(0, 10);

export function toCurrent(o) {
  if (!o) return null;
  const m = o.metric ?? {};
  const temp = n(m.temp);
  const feels = temp === null ? null : temp >= 21 ? n(m.heatIndex) ?? temp : n(m.windChill) ?? temp;
  return {
    epoch: o.epoch, temp, feels, hum: n(o.humidity), dew: n(m.dewpt), wind: n(m.windSpeed), gust: n(m.windGust),
    dir: n(o.winddir), press: n(m.pressure), rain: n(m.precipTotal), rate: n(m.precipRate), solar: n(o.solarRadiation), uv: n(o.uv),
  };
}

export function toPoint(o) {
  const m = o.metric ?? {};
  const [h, min] = o.obsTimeLocal.slice(11, 16).split(':').map(Number);
  return {
    d: day(o), m: h * 60 + min, temp: n(m.tempAvg), thi: n(m.tempHigh), tlo: n(m.tempLow), hum: n(o.humidityAvg), dew: n(m.dewptAvg), wind: n(m.windspeedAvg),
    gust: n(m.windgustHigh), dir: n(o.winddirAvg), press: n(m.pressureMax), rain: n(m.precipTotal), rate: n(m.precipRate), solar: n(o.solarRadiationHigh), uv: n(o.uvHigh),
  };
}

/** Punts ordenats i sense repetits d'una resposta. */
export function toPoints(observations) {
  const map = new Map(observations.filter((o) => o?.obsTimeLocal).map(toPoint).map((p) => [`${p.d} ${String(p.m).padStart(4, '0')}`, p]));
  return [...map.keys()].sort().map((k) => map.get(k));
}

/** Quilòmetres de vent que han arribat de cada una de les 8 direccions, començant pel nord. Null si no n'ha fet. */
export function windRose(points) {
  const km = Array(8).fill(0);
  for (let i = 1; i < points.length; i++) {
    const { wind, dir, m } = points[i], h = (m - points[i - 1].m) / 60;
    if (h > 0 && h <= 0.5 && isNum(wind) && isNum(dir)) km[Math.round((((dir % 360) + 360) % 360) / 45) % 8] += wind * h;
  }
  const out = km.map((v) => Math.round(v * 10) / 10);
  return out.some((v) => v > 0) ? out : null;
}

export function toDays(points) {
  const by = Map.groupBy ? Map.groupBy(points, (p) => p.d) : points.reduce((m, p) => m.set(p.d, [...(m.get(p.d) ?? []), p]), new Map());
  const r = (v, n = 1) => (isNum(v) ? +v.toFixed(n) : null);
  return [...by].map(([d, pts]) => {
    const s = summarize(pts);
    return {
      d, tmax: r(s.tmax), tmin: r(s.tmin), tavg: r(s.tavg), wind: r(s.wind), gust: r(s.gust), press: r(s.pavg), pmin: r(s.pmin), pmax: r(s.pmax), rain: r(s.rain), solar: r(s.solarMax, 0), uv: r(s.uv, 0),
      hum: r(s.havg, 0), hmin: r(s.hmin, 0), hmax: r(s.hmax, 0), dew: r(s.davg), dmin: r(s.dmin), dmax: r(s.dmax), fmin: r(s.fmin), fmax: r(s.fmax), feel: r(s.favg), rate: r(s.rate), kwh: r(s.solarKwh, 2), run: r(s.windRun, 0), rose: windRose(pts),
    };
  }).filter((d) => d.tmax !== null || d.rain !== null);
}

export const COLS = ['m', 'temp', 'thi', 'tlo', 'hum', 'dew', 'wind', 'gust', 'dir', 'press', 'rain', 'rate', 'solar', 'uv'];
export const toCsv = (points) => `${COLS.join(',')}\n${points.map((p) => COLS.map((c) => p[c] ?? '').join(',')).join('\n')}\n`;
export function fromCsv(d, text) {
  const [head, ...rows] = text.trim().split('\n').map((l) => l.split(','));
  return rows.map((r) => ({ d, ...Object.fromEntries(head.map((c, i) => [c, r[i] === '' || r[i] === undefined ? null : Number(r[i])])) }));
}

/** Corregeix les lectures (`points`, ja calibrades; `current`, original) i en treu els punts, els resums diaris i la lectura actual. */
export function assemble(points, current, today, tz) {
  const all = [...points];
  // La lectura instantània passa el mateix filtre que la resta.
  const live = current && isNum(current.epoch);
  if (live) {
    const at = localParts(current.epoch * 1000, tz);
    all.push(...calibrate([{ ...current, d: at.date, m: at.minute, thi: current.temp, tlo: current.temp }]));
  }
  const { points: clean, log } = cleanPoints(all);
  let cur = null;
  if (live) {
    const { d, m, thi, tlo, ...c } = clean.pop();
    // Si la temperatura s'ha corregit, la sensació original ja no val.
    cur = { ...c, feels: c.temp === current.temp ? current.feels : c.temp };
  }
  return { current: cur, all: clean, points: clean.filter((p) => p.d >= addDays(today, -1)), daily: toDays(clean).filter((d) => d.d < today), corrections: log };
}

/** Posa les lectures del moment sobre les que havia publicat GitHub. */
export function mergeLive(data, live, nowMs) {
  const { tz } = data.station;
  const today = localParts(nowMs, tz).date, yesterday = addDays(today, -1);
  // Les de data.points ja estan calibrades: només s'ajusten les que arriben ara.
  const only = (list, d) => calibrate(toPoints(list ?? []).filter((p) => p.d === d));
  const y = only(live.yesterday, yesterday);
  const points = [...(y.length ? y : data.points.filter((p) => p.d === yesterday)), ...only(live.today, today)];
  const current = toCurrent(live.current?.[0]);
  if (!points.length && !current) return data;
  const a = assemble(points, current, today, tz);
  return {
    ...data, points: a.points, current: a.current ?? data.current, liveAt: nowMs,
    daily: [...data.daily.filter((d) => d.d < yesterday || !a.daily.length), ...a.daily.filter((d) => d.d === yesterday).map((d) => ({ ...d, sky: data.daily.find((x) => x.d === d.d)?.sky ?? null }))],
    corrections: [...a.corrections, ...(data.corrections ?? []).filter((e) => e.d < yesterday || (e.d === yesterday && !y.length))],
  };
}
