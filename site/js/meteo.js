// Càlculs meteorològics i astronòmics. Funcions pures, sense DOM.
import { T } from './i18n.js';

const RAD = Math.PI / 180;

export const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/** Data (AAAA-MM-DD) i minut del dia en una zona horària. */
export function localParts(ms, tz) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]),
  );
  return { date: `${p.year}-${p.month}-${p.day}`, minute: +p.hour * 60 + +p.minute };
}

export function addDays(date, n) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export const daysBetween = (a, b) =>
  Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 864e5);

/** Posició del sol (graus), algorisme simplificat de la NOAA. */
export function sunPosition(ms, lat, lon) {
  const century = (ms / 864e5 + 2440587.5 - 2451545) / 36525;
  const L = (280.46646 + 36000.76983 * century) % 360;
  const M = 357.52911 + 35999.05029 * century;
  const C = 1.914602 * Math.sin(M * RAD) + 0.019993 * Math.sin(2 * M * RAD);
  const lambda = L + C - 0.00569;
  const eps = 23.439 - 0.013 * century;
  const decl = Math.asin(Math.sin(eps * RAD) * Math.sin(lambda * RAD));
  const y = Math.tan((eps / 2) * RAD) ** 2;
  const e = 0.016708634;
  const eqTime = (4 / RAD) * (y * Math.sin(2 * L * RAD) - 2 * e * Math.sin(M * RAD)
    + 4 * e * y * Math.sin(M * RAD) * Math.cos(2 * L * RAD)
    - 0.5 * y * y * Math.sin(4 * L * RAD) - 1.25 * e * e * Math.sin(2 * M * RAD));
  const utcMin = (ms % 864e5) / 6e4;
  const hourAngle = ((utcMin + eqTime + 4 * lon) / 4 - 180);
  const altitude = Math.asin(Math.sin(lat * RAD) * Math.sin(decl)
    + Math.cos(lat * RAD) * Math.cos(decl) * Math.cos(hourAngle * RAD)) / RAD;
  return { altitude, decl: decl / RAD, eqTime };
}

/** Sortida i posta del sol (ms) per a una data local. */
export function sunTimes(date, lat, lon) {
  const noonGuess = Date.parse(`${date}T12:00:00Z`) - lon * 4 * 6e4;
  const { decl, eqTime } = sunPosition(noonGuess, lat, lon);
  const cosH = (Math.cos(90.833 * RAD) - Math.sin(lat * RAD) * Math.sin(decl * RAD))
    / (Math.cos(lat * RAD) * Math.cos(decl * RAD));
  const half = (Math.acos(Math.max(-1, Math.min(1, cosH))) / RAD) * 4 * 6e4;
  const noon = Date.parse(`${date}T00:00:00Z`) + (720 - 4 * lon - eqTime) * 6e4;
  return { sunrise: noon - half, sunset: noon + half, length: (2 * half) / 6e4 };
}

/** Fase lunar: 0 = nova, 0,5 = plena. */
export function moonPhase(ms) {
  const days = (ms - Date.UTC(2000, 0, 6, 18, 14)) / 864e5;
  return (((days / 29.530588853) % 1) + 1) % 1;
}
export function moonName(p) {
  return [T`lluna nova`, T`lluna creixent`, T`quart creixent`, T`gibosa creixent`,
    T`lluna plena`, T`gibosa minvant`, T`quart minvant`, T`lluna minvant`][Math.round(p * 8) % 8];
}

/** Radiació esperada amb cel serè (W/m²), model de Haurwitz. */
export function clearSky(altitude) {
  if (altitude <= 0) return 0;
  const c = Math.sin(altitude * RAD);
  return 1098 * c * Math.exp(-0.059 / c);
}

const satVapour = (t) => 6.112 * Math.exp((17.62 * t) / (243.12 + t));
export const absHumidity = (t, h) => (216.7 * satVapour(t) * (h / 100)) / (273.15 + t); // g/m³
/** Punt de rosada (°C) a partir de la temperatura i la humitat relativa. */
export function dewPoint(t, h) {
  if (!isNum(t) || !isNum(h) || h <= 0) return null;
  const g = Math.log(h / 100) + (17.62 * t) / (243.12 + t);
  return (243.12 * g) / (17.62 - g);
}
export const soundSpeed = (t) => 331.3 * Math.sqrt(1 + t / 273.15) * 3.6; // km/h
/** Punt d'ebullició de l'aigua amb la pressió reduïda al nivell del mar. */
export function boilingPoint(seaLevelHpa, elevation) {
  const p = seaLevelHpa * (1 - (0.0065 * elevation) / 288.15) ** 5.255;
  return 1 / (1 / 373.15 - (8.314 * Math.log(p / 1013.25)) / 40660) - 273.15;
}

const sector = (deg) => Math.round((((deg % 360) + 360) % 360) / 45) % 8;
export const windName = (deg) => [T`tramuntana`, T`gregal`, T`llevant`, T`xaloc`, T`migjorn`, T`garbí`, T`ponent`, T`mestral`][sector(deg)];
export const windPoint = (deg) => [T`N`, T`NE`, T`E`, T`SE`, T`S`, T`SO`, T`O`, T`NO`][sector(deg)];
export function windForce(kmh) {
  const steps = [[2, T`calma`], [12, T`brisa molt fluixa`], [20, T`brisa suau`], [29, T`vent moderat`],
    [39, T`vent viu`], [50, T`vent fort`], [62, T`vent molt fort`], [Infinity, T`temporal`]];
  return steps.find(([max]) => kmh < max)[1];
}

/** Mitjana mòbil centrada: cada punt [minut, valor] passa a ser la mitjana dels que té a menys de mitja finestra. */
export function smooth(points, minutes) {
  const ok = points.filter((p) => isNum(p[1]));
  let from = 0, to = 0, sum = 0;
  return ok.map(([m]) => {
    while (to < ok.length && ok[to][0] <= m + minutes / 2) sum += ok[to++][1];
    while (ok[from][0] < m - minutes / 2) sum -= ok[from++][1];
    return [m, Math.max(0, sum / (to - from))];
  });
}

/** Sensació tèrmica: fred del vent per sota de 10° i xafogor per sobre de 27°. Fórmules del servei meteorològic dels EUA. */
export function feelsLike(t, hum, wind) {
  if (!isNum(t)) return null;
  if (t <= 10 && wind > 4.8) { const v = wind ** 0.16; return Math.min(t, 13.12 + 0.6215 * t - 11.37 * v + 0.3965 * t * v); }
  if (t >= 27 && hum >= 40) {
    const f = t * 1.8 + 32, h = hum;
    const x = -42.379 + 2.04901523 * f + 10.14333127 * h - 0.22475541 * f * h - 6.83783e-3 * f * f - 5.481717e-2 * h * h + 1.22874e-3 * f * f * h + 8.5282e-4 * f * h * h - 1.99e-6 * f * f * h * h;
    return Math.max(t, (x - 32) / 1.8);
  }
  return t;
}

/** Resum d'un dia a partir dels seus punts. */
export function summarize(points) {
  const col = (k) => points.map((p) => p[k]).filter(isNum);
  const max = (k) => { const a = col(k); return a.length ? Math.max(...a) : null; };
  const min = (k) => { const a = col(k); return a.length ? Math.min(...a) : null; };
  const avg = (k) => { const a = col(k); return a.length ? a.reduce((x, y) => x + y, 0) / a.length : null; };
  const at = (k, v) => points.find((p) => p[k] === v)?.m ?? null;
  // Cada punt resumeix 5 minuts: la màxima i la mínima de l'interval manen sobre la mitjana.
  const hiKey = col('thi').length ? 'thi' : 'temp', loKey = col('tlo').length ? 'tlo' : 'temp';
  const tmax = max(hiKey), tmin = min(loKey);
  const feel = points.map((p) => feelsLike(p.temp, p.hum, p.wind)).filter(isNum);
  // Energia solar: integra W/m² només entre punts seguits (forats de més de 30 min no compten).
  let wh = 0, windRun = 0;
  for (let i = 1; i < points.length; i++) {
    const h = (points[i].m - points[i - 1].m) / 60;
    if (h <= 0 || h > 0.5) continue;
    if (isNum(points[i].solar)) wh += points[i].solar * h;
    if (isNum(points[i].wind)) windRun += points[i].wind * h;
  }
  return {
    tmax, tmin, tavg: avg('temp'), tmaxAt: at(hiKey, tmax), tminAt: at(loKey, tmin),
    hmax: max('hum'), hmin: min('hum'), havg: avg('hum'), dmax: max('dew'), dmin: min('dew'), davg: avg('dew'), wind: avg('wind'), gust: max('gust'),
    pmax: max('press'), pmin: min('press'), pavg: avg('press'), rain: max('rain'), solarMax: max('solar'), uv: max('uv'),
    fmin: feel.length ? Math.min(...feel) : null, fmax: feel.length ? Math.max(...feel) : null, favg: feel.length ? feel.reduce((a, b) => a + b, 0) / feel.length : null, rate: max('rate'),
    solarKwh: col('solar').length ? wh / 1000 : null, windRun,
  };
}

/** Punt més proper a un minut del dia, si és prou a prop. */
export function nearest(points, minute, tolerance = 20) {
  let best = null;
  for (const p of points) {
    if (Math.abs(p.m - minute) <= tolerance && (!best || Math.abs(p.m - minute) < Math.abs(best.m - minute))) best = p;
  }
  return best;
}
