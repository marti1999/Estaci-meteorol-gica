import test from 'node:test';
import assert from 'node:assert/strict';
import { sunTimes, summarize, boilingPoint, windName, localParts, addDays, smooth } from '../site/js/meteo.js';
import * as I from '../site/js/insights.js';
import { niceTicks, alignedTicks } from '../site/js/charts.js';
import { demoData } from '../scripts/demo.mjs';
import { createClient } from '../scripts/wu.mjs';
import { discover, allowance } from '../scripts/update.mjs';
import { cleanPoints } from '../site/js/clean.js';
import { toCurrent, toPoint, toPoints, toDays, mergeLive, toCsv, fromCsv } from '../site/js/readings.js';
import { computeNormals } from '../scripts/openmeteo.mjs';

const cfg = { lat: 41.59, lon: 2.22, tz: 'Europe/Madrid', elevation: 180 };
const NOW = Date.parse('2026-12-23T09:00:00Z');
const make = (f = () => {}, now = NOW) => { const d = { station: cfg, ...demoData(cfg, now) }; f(d); return I.buildContext(d, now); };
const hm = (ms) => { const { minute } = localParts(ms, cfg.tz); return minute; };

test('sortida i posta del sol a Lliçà de Vall', () => {
  const w = sunTimes('2026-12-21', cfg.lat, cfg.lon), s = sunTimes('2026-06-21', cfg.lat, cfg.lon);
  assert.ok(Math.abs(hm(w.sunrise) - (8 * 60 + 14)) <= 4, `sortida ${hm(w.sunrise)}`);
  assert.ok(Math.abs(hm(w.sunset) - (17 * 60 + 25)) <= 4, `posta ${hm(w.sunset)}`);
  assert.ok(s.length > 15 * 60 && s.length < 15.4 * 60);
});
test('física bàsica', () => {
  assert.ok(Math.abs(boilingPoint(1013.25, 0) - 100) < 0.05);
  assert.equal(windName(359), 'tramuntana'); assert.equal(windName(225), 'garbí');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(summarize([]).tmax, null);
});
test('totes les hores de l’any produeixen text vàlid', () => {
  for (let i = 0; i < 366 * 3; i++) {
    const c = make(() => {}, NOW + i * 8.3 * 36e5);
    const s = JSON.stringify([I.headline(c), I.insights(c), I.activities(c), I.records(c), I.curiosities(c), I.verdicts(c)]);
    assert.doesNotMatch(s, /NaN|undefined|null|Infinity/, s);
  }
});
test('sensors que falten no trenquen res', () => {
  const c = make((d) => { for (const p of [...d.points, ...d.daily, d.current]) for (const k of Object.keys(p)) if (!['d', 'm', 'epoch', 'temp'].includes(k)) p[k] = null; d.forecast = null; d.normals = null; });
  assert.doesNotMatch(JSON.stringify([I.insights(c), I.curiosities(c), I.headline(c), I.records(c)]), /NaN|undefined|Infinity/);
});
test('estació apagada', () => {
  for (const f of [(d) => { d.current = null; d.points = []; }, (d) => { d.current.epoch -= 5 * 3600; }]) {
    const c = make(f);
    assert.equal(I.insights(c)[0].title, 'L’estació no respon'); assert.equal(I.activities(c).length, 0);
  }
});
test('pluja, ratxa seca i glaçada', () => {
  const rain = make((d) => { d.current.rate = 4; d.current.rain = 6; });
  assert.equal(I.insights(rain)[0].title, 'Ara plou'); assert.equal(I.activities(rain)[0].level, 0);
  assert.equal(I.dryStreak(make()).days, 8);
  const gap = make((d) => { d.daily = d.daily.filter((x) => x.d !== '2026-12-20'); });
  assert.deepEqual(I.dryStreak(gap), { days: 2, open: true });
  const frost = make((d) => { d.forecast.daily[1].tmin = -2; });
  assert.ok(I.insights(frost).some((x) => x.title === 'Risc de glaçada'));
});
test('mirar les estrelles', () => {
  const sky = (cloud, now, f = () => {}) => I.stargazing(make((d) => { d.forecast.hourly.forEach((h) => { h.cloud = typeof cloud === 'function' ? cloud(h) : cloud; }); f(d); }, Date.parse(now)));
  const NEW = '2026-12-09T12:00:00Z', FULL = '2026-12-23T19:00:00Z';
  assert.equal(sky(5, NEW).level, 2); assert.equal(sky(5, NEW).label, 'Aquesta nit, sí');
  assert.match(sky(5, FULL).why, /lluna/); assert.equal(sky(95, NEW).level, 0);
  assert.match(sky((h) => (h.m === 22 * 60 ? 10 : 90), NEW).why, /cap a les 22 h/);
  assert.equal(sky(5, '2026-12-09T02:00:00Z').label, 'Sí');
  assert.equal(sky(null, NEW).level, 2, 'sense núvols per hores, val el codi del dia');
  assert.equal(sky(5, NEW, (d) => { d.forecast.hourly.forEach((h) => { h.rain = 1; h.prob = 80; }); }).level, 0);
  assert.equal(sky(5, NEW, (d) => { d.forecast = null; }), null);
});
test('conversió de l’API de Weather Underground', () => {
  const metric = { temp: 6.7, windChill: 5, heatIndex: 6.7, dewpt: 0.8, windSpeed: 0.5, windGust: 0.6, pressure: 1033.9, precipRate: 0, precipTotal: 0 };
  const c = toCurrent({ epoch: 1, humidity: 66, winddir: 55, solarRadiation: 43.2, uv: 0, metric });
  assert.equal(c.temp, 6.7); assert.equal(c.feels, 5); assert.equal(c.press, 1033.9);
  const p = toPoint({ obsTimeLocal: '2026-12-23 09:55:04', humidityAvg: 66, metric: { tempAvg: 6.7 } });
  assert.deepEqual([p.d, p.m, p.temp, p.rain], ['2026-12-23', 595, 6.7, null]);
  assert.deepEqual(toPoints([{ obsTimeLocal: '2026-12-22 10:05:00' }, { obsTimeLocal: '2026-12-22 09:55:00' }]).map((q) => q.m), [595, 605]);
});
test('la clau no surt mai als errors', async () => {
  for (const fetchImpl of [async () => { throw new TypeError('boom SECRET'); }, async () => ({ status: 401 }), async () => ({ status: 500, ok: false })]) {
    await assert.rejects(createClient({ key: 'SECRET', stationId: 'X', fetchImpl, pause: 0 })('a'), (e) => !e.message.includes('SECRET'));
  }
  assert.deepEqual(await createClient({ key: 'k', stationId: 'X', pause: 0, fetchImpl: async () => ({ status: 204 }) })('a'), []);
});
test('historial: descoberta i pressupost de peticions', async () => {
  const calls = [];
  const got = await discover(async (_, q) => { calls.push(q); return calls.length <= 2 ? [{ obsTimeLocal: `${q.endDate.slice(0, 4)}-${q.endDate.slice(4, 6)}-${q.endDate.slice(6)} 23:59:00` }] : []; }, '2026-12-23');
  assert.deepEqual(got, ['2026-11-21', '2026-12-22']); assert.equal(calls.length, 14);
  assert.equal(allowance([], NOW), 150);
  assert.equal(allowance([{ t: NOW - 36e5, n: 740 }], NOW), 60);
  assert.equal(allowance([{ t: NOW - 36e5, n: 1100 }], NOW), 0);
  assert.equal(allowance([{ t: NOW - 25 * 36e5, n: 1100 }], NOW), 150);
});
const series = (over = {}, n = 60) => Array.from({ length: n }, (_, i) => ({ d: '2026-07-10', m: i * 5, temp: 34, thi: 34.2, tlo: 33.8, hum: 50, dew: 22, wind: 4, gust: 8, dir: 90, press: 1015, rain: 0, rate: 0, solar: 500, uv: 5, ...(over[i] ?? {}) }));
test('lectures errònies: es corregeixen', () => {
  let r = cleanPoints(series({ 20: { temp: 50, thi: 50, tlo: 50 } }));
  assert.deepEqual(r.log, [{ d: '2026-07-10', m: 100, to: 100, n: 1, k: 'temp', raw: 50, fix: 34 }]);
  assert.equal(toDays(r.points)[0].tmax, 34.2);
  r = cleanPoints(series({ 20: { temp: 37, thi: 50 } })); assert.equal(toDays(r.points)[0].tmax, 34.2); // només la màxima de l'interval
  r = cleanPoints(series({ 20: { temp: 45, thi: 45 }, 21: { temp: 45.5, thi: 46 } })); assert.equal(r.log[0].n, 2);
  r = cleanPoints(series({ 59: { temp: 50, thi: 50, tlo: 50 } })); assert.equal(r.points.at(-1).temp, 34);
  r = cleanPoints(series({ 30: { gust: 300 }, 40: { gust: 95 } })); assert.equal(toDays(r.points)[0].gust, 8); assert.equal(r.log.length, 2);
  r = cleanPoints(series({ 30: { rain: 80 } })); assert.equal(toDays(r.points)[0].rain, 0);
  const stuck = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [i + 30, { rain: 120, hum: 80 }]));
  assert.equal(toDays(cleanPoints(series(stuck)).points)[0].rain, 0);
});
test('pluja aïllada amb aire sec: error de transmissió', () => {
  const r = cleanPoints(series(Object.fromEntries(Array.from({ length: 30 }, (_, i) => [i + 30, { rain: 2.79 }]))));
  assert.equal(toDays(r.points)[0].rain, 0); assert.equal(r.log[0].k, 'rain');
});
test('paquet corrupte de nit: pluja, sol i UV alhora', () => {
  const bad = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [i, { hum: 91, solar: i === 40 ? 257.7 : 0, uv: i === 40 ? 6552 : 0, rain: i >= 40 ? 11.43 : 0 }]));
  const r = cleanPoints(series(bad)); const d = toDays(r.points)[0];
  assert.deepEqual([d.rain, d.solar, d.uv], [0, 0, 0]); assert.deepEqual(r.log.map((e) => e.k).sort(), ['rain', 'solar', 'uv']);
});
test('el ritme de pluja fals no es veu a la lectura actual', () => {
  const r = cleanPoints(series(Object.fromEntries(Array.from({ length: 5 }, (_, i) => [i + 55, { rain: 57.4, rate: 346.7 }]))));
  assert.ok(r.points.every((p) => !(p.rate > 0) && p.rain === 0));
});
test('sensor encallat en el mateix valor', () => {
  const stuck = Object.fromEntries(Array.from({ length: 7 }, (_, i) => [i + 20, { wind: 0, gust: 102.2, hum: i === 0 ? 33 : i === 6 ? 10 : 1 }]));
  const r = cleanPoints(series(stuck)); const d = toDays(r.points)[0];
  assert.equal(d.gust, 8); assert.ok(r.points.every((p) => p.hum === 50)); assert.equal(r.log.length, 2);
});
test('aiguat intens amb pluja abans i després: és real', () => {
  const inc = [2, 6, 15, 14, 5, 1]; let t = 0;
  const r = cleanPoints(series(Object.fromEntries(Array.from({ length: 40 }, (_, i) => { t += inc[i] ?? 0; return [i + 20, { hum: 93, rain: t }]; }))));
  assert.equal(toDays(r.points)[0].rain, 43); assert.deepEqual(r.log, []);
});
test('lectures extremes però reals: no es toquen', () => {
  // Tempesta: baixen 9° de cop, vent fort i 25 mm en mitja hora.
  const storm = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [i + 30, { temp: 25, thi: 25.2, tlo: 24.8, hum: 90, gust: [30, 72, 55, 40, 28][i] ?? 15, rain: Math.min(25, (i + 1) * 4) }]));
  const r = cleanPoints(series(storm));
  assert.deepEqual(r.log, []); const d = toDays(r.points)[0];
  assert.equal(d.gust, 72); assert.equal(d.rain, 25); assert.equal(d.tmin, 24.8);
  // El comptador es reinicia a mig dia: la pluja se segueix sumant.
  const reset = Object.fromEntries(Array.from({ length: 50 }, (_, i) => [i + 10, { hum: 90, rain: i < 25 ? 5 : i < 30 ? 0 : 2 }]));
  assert.equal(toDays(cleanPoints(series(reset)).points)[0].rain, 7);
});
test('CSV d’anada i tornada', () => { const s = series({ 3: { gust: null } }, 5); assert.deepEqual(fromCsv('2026-07-10', toCsv(s)), s); });
test('normals i eixos', () => {
  const rows = []; for (let d = '2011-01-01'; d <= '2014-12-31'; d = addDays(d, 1)) rows.push({ d, tmax: 20, tmin: 10 });
  const n = computeNormals(rows); assert.equal(Object.keys(n.days).length, 366); assert.deepEqual(n.days['02-29'], { tmax: 20, tmin: 10 });
  for (const [lo, hi, n] of [[0, 43.2, 4], [-7, 26, 5], [12.1, 12.2, 5], [0, 3, 7], [5, 5, 4]]) { const a = alignedTicks(lo, hi, n); assert.equal(a.length, n); assert.ok(a[0] <= lo && a.at(-1) >= hi, `${a}`); }
  const t = niceTicks(-3.2, 14.9); assert.ok(t[0] <= -3.2 && t.at(-1) >= 14.9);
});

test('dades en directe sobre un fitxer antic', () => {
  const obs = (d, m, temp, extra = {}) => ({ obsTimeLocal: `${d} ${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}:00`, humidityAvg: 60, metric: { tempAvg: temp, tempHigh: temp, tempLow: temp, precipTotal: 0, ...extra } });
  const run = (d, t, to) => Array.from({ length: to / 5 }, (_, i) => obs(d, i * 5, i === 30 ? t + 20 : t));
  const old = { station: cfg, generatedAt: NOW - 9 * 36e5, points: series(), current: { temp: 1 }, daily: [{ d: '2026-12-21', tmax: 9 }], corrections: [{ d: '2026-12-21', k: 'temp', m: 1, to: 1 }] };
  const live = { yesterday: run('2026-12-22', 12, 1440), today: run('2026-12-23', 8, 600), current: [{ epoch: NOW / 1000, humidity: 60, metric: { temp: 8.4, windChill: 8.4 } }] };
  const r = mergeLive(old, live, NOW);
  assert.equal(r.current.temp, 8.4); assert.deepEqual(r.daily.map((d) => [d.d, d.tmax]), [['2026-12-21', 9], ['2026-12-22', 12]]);
  assert.equal(r.corrections.length, 3); assert.equal(Math.max(...r.points.map((p) => p.temp)), 12);
  assert.equal(mergeLive(r, live, NOW).corrections.length, 3); // repetir-ho no duplica res
  assert.equal(mergeLive(old, {}, NOW), old);
});

test('la mitjana mòbil fa servir el temps, no el nombre de lectures', () => {
  assert.deepEqual(smooth([[0, 0], [10, 6], [20, 3], [300, 8], [310, null]], 30), [[0, 3], [10, 3], [20, 4.5], [300, 8]]);
  assert.deepEqual(smooth([], 30), []);
});
