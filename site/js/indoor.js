// L'interior de casa: lectures de la placa i conclusions. Funcions pures, sense DOM.
import { isNum, localParts, addDays, absHumidity } from './meteo.js';
import { num, deg, clock } from './format.js';
import { T } from './i18n.js';

const STALE_MIN = 20; // la placa envia cada 5 minuts
const STEP = 5;

/** Afegeix al que ja hi havia el que acaba d'arribar, i només guarda ahir i avui. */
export function mergeIndoor(prev, next, tz) {
  const floor = addDays(localParts(next.now * 1000, tz).date, -1);
  const points = [...new Map([...(prev?.points ?? []), ...next.points].map((p) => [p[0], p])).values()]
    .filter((p) => localParts(p[0] * 1000, tz).date >= floor).sort((a, b) => a[0] - b[0]);
  return { ...next, points };
}

/** Mitjana de cada 5 minuts, amb el mateix format que els punts de l'exterior. */
export function toSeries(points, tz) {
  const by = new Map();
  for (const [t, temp, hum] of points) {
    const { date, minute } = localParts(t * 1000, tz);
    const m = Math.floor(minute / STEP) * STEP, k = `${date} ${m}`;
    if (!by.has(k)) by.set(k, { d: date, m, temp: [], hum: [] });
    const b = by.get(k);
    if (isNum(temp)) b.temp.push(temp);
    if (isNum(hum)) b.hum.push(hum);
  }
  const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  return [...by.values()].map((b) => ({ ...b, temp: mean(b.temp), hum: mean(b.hum) }));
}

export function indoorContext(raw, out, nowMs) {
  const series = toSeries(raw.points, out.st.tz);
  const today = series.filter((p) => p.d === out.date);
  const cur = raw.latest;
  const ageMin = cur ? (nowMs - cur.t * 1000) / 6e4 : Infinity;
  return {
    cur, today, yesterday: series.filter((p) => p.d === addDays(out.date, -1)), daily: raw.daily, ageMin, stale: ageMin > STALE_MIN,
    day: raw.daily.find((d) => d.d === out.date) ?? null, out,
    diff: cur && isNum(cur.temp) && isNum(out.cur.temp) && !out.stale ? cur.temp - out.cur.temp : null,
  };
}

export const tempVerdict = (t) => (!isNum(t) ? T`Sense dades` : t < 17 ? T`Fa fred` : t < 19 ? T`Fresca` : t <= 24 ? T`Confortable` : t <= 27 ? T`Calorosa` : T`Fa massa calor`);
export const humVerdict = (h) => (!isNum(h) ? T`Sense dades` : h < 30 ? T`Aire massa sec` : h < 40 ? T`Una mica seca` : h <= 60 ? T`Nivell ideal` : h <= 70 ? T`Una mica alta` : T`Massa humitat`);

/** Un sol consell: el que més convé ara mateix. */
export function indoorTip(c) {
  const { cur, diff, out } = c;
  if (!cur || c.stale) return null;
  const raining = (out.cur.rate ?? 0) > 0;
  const d = isNum(diff) ? num(Math.abs(diff)) : null;
  if (isNum(diff) && cur.temp >= 25 && diff >= 2) {
    return raining ? { icon: 'rain', title: T`A fora s’hi està ${d}° més fresc, però plou`, text: T`Quan pari, obre les finestres i la casa es refrescarà.` }
      : { icon: 'window', title: T`Obre les finestres: a fora s’hi està ${d}° més fresc`, text: T`És la manera més ràpida de refrescar la casa.` };
  }
  if (isNum(diff) && cur.temp >= 24 && diff <= -2) return { icon: 'sun', title: T`Tanca finestres i persianes`, text: T`A fora fa ${d}° més. Si obres, entrarà la calor.` };
  if (isNum(cur.hum) && cur.hum > 60) {
    const dryer = !out.stale && isNum(cur.temp) && isNum(out.cur.temp) && isNum(out.cur.hum) && absHumidity(out.cur.temp, out.cur.hum) < absHumidity(cur.temp, cur.hum) - 1;
    return dryer ? { icon: 'window', title: T`Ventila 10 minuts per treure humitat`, text: T`A dins hi ha un ${num(cur.hum, 0)} % d’humitat, i l’aire de fora en porta menys.` }
      : { icon: 'drop', title: T`Humitat alta a dins`, text: T`Ventilar ara no ajudaria, perquè l’aire de fora també és humit. Un deshumidificador sí.` };
  }
  if (isNum(cur.hum) && cur.hum < 30) return { icon: 'drop', title: T`L’aire de casa és molt sec`, text: T`La calefacció l’asseca. Un humidificador o roba estesa a dins ajuden.` };
  if (isNum(cur.temp) && cur.temp < 17) return { icon: 'shirt', title: T`La casa s’ha refredat`, text: T`A dins hi ha ${deg(cur.temp)}, per sota del que és confortable.` };
  return { icon: 'thermo', title: T`A casa s’hi està bé`, text: isNum(diff) && Math.abs(diff) >= 1 ? T`A dins hi ha ${d}° ${diff > 0 ? T`més que a fora` : T`menys que a fora`}.` : T`No cal fer res.` };
}

export function indoorNote(c) {
  if (!c.cur) return T`La placa encara no ha enviat cap lectura.`;
  if (c.stale) return T`La placa no envia dades des de fa ${c.ageMin < 120 ? T`${num(c.ageMin, 0)} minuts` : c.ageMin < 2880 ? T`${num(c.ageMin / 60, 0)} hores` : T`${num(c.ageMin / 1440, 0)} dies`}. Comprova que estigui endollada i tingui wifi.`;
  const at = localParts(c.cur.t * 1000, c.out.st.tz).minute;
  return T`Última lectura a les ${clock(at)}.${isNum(c.day?.tmin) ? T` Avui: mínima ${deg(c.day.tmin)}, màxima ${deg(c.day.tmax)}.` : ''}`;
}

export function indoorDays(daily, from, to) {
  const rows = daily.filter((r) => r.d >= from && r.d <= to && (isNum(r.tavg) || isNum(r.havg)));
  return { rows, days: rows.length };
}
export function indoorSummary(rows) {
  const col = (k) => rows.map((r) => r[k]).filter(isNum);
  const of = (k, f) => { const a = col(k); return a.length ? f(a) : null; };
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length, max = (a) => Math.max(...a), min = (a) => Math.min(...a);
  return { tavg: of('tavg', mean), tmin: of('tmin', min), tmax: of('tmax', max), havg: of('havg', mean), hmin: of('hmin', min), hmax: of('hmax', max) };
}

/** Dades simulades per veure la secció sense la placa (?interior=exemple). */
export function sampleIndoor(out, nowMs) {
  const now = Math.floor(nowMs / 1000);
  const points = [];
  for (let t = now - (now % 60) - (out.minute + 1440) * 60; t <= now; t += 60) {
    const h = localParts(t * 1000, out.st.tz).minute / 60;
    points.push([t, 20 + 1.2 * Math.sin(((h - 12) / 24) * 2 * Math.PI) + 0.15 * Math.sin(t / 700), 48 + 4 * Math.sin(h / 3)]);
  }
  const last = points.at(-1), temps = points.filter((p) => localParts(p[0] * 1000, out.st.tz).date === out.date).map((p) => p[1]);
  return { now, latest: { t: last[0], temp: last[1], hum: last[2] }, points, daily: [{ d: out.date, tmin: Math.min(...temps), tmax: Math.max(...temps) }] };
}
