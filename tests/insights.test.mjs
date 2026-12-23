import test from 'node:test';
import assert from 'node:assert/strict';
import { sunTimes, summarize, boilingPoint, windName, localParts, addDays } from '../site/js/meteo.js';
import * as I from '../site/js/insights.js';
import { niceTicks, bucket } from '../site/js/charts.js';
import { demoData } from '../scripts/demo.mjs';
import { createClient, toCurrent, toPoint, toDaily } from '../scripts/wu.mjs';
import { mergeDaily, backfill } from '../scripts/update.mjs';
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
test('conversió de l’API de Weather Underground', () => {
  const metric = { temp: 6.7, windChill: 5, heatIndex: 6.7, dewpt: 0.8, windSpeed: 0.5, windGust: 0.6, pressure: 1033.9, precipRate: 0, precipTotal: 0 };
  const c = toCurrent({ epoch: 1, humidity: 66, winddir: 55, solarRadiation: 43.2, uv: 0, metric });
  assert.equal(c.temp, 6.7); assert.equal(c.feels, 5); assert.equal(c.press, 1033.9);
  const p = toPoint({ obsTimeLocal: '2026-12-23 09:55:04', humidityAvg: 66, metric: { tempAvg: 6.7 } });
  assert.deepEqual([p.d, p.m, p.temp, p.rain], ['2026-12-23', 595, 6.7, null]);
  assert.equal(toDaily({ obsTimeLocal: '2026-12-22 23:59:00', metric: { tempHigh: 12 } }).tmax, 12);
});
test('la clau no surt mai als errors', async () => {
  for (const fetchImpl of [async () => { throw new TypeError('boom SECRET'); }, async () => ({ status: 401 }), async () => ({ status: 500, ok: false })]) {
    await assert.rejects(createClient({ key: 'SECRET', stationId: 'X', fetchImpl, pause: 0 })('a'), (e) => !e.message.includes('SECRET'));
  }
  assert.deepEqual(await createClient({ key: 'k', stationId: 'X', pause: 0, fetchImpl: async () => ({ status: 204 }) })('a'), []);
});
test('historial: recuperació i fusió', async () => {
  const calls = [];
  const got = await backfill(async (_, q) => { calls.push(q); return calls.length <= 2 ? [{ obsTimeLocal: `${q.endDate.slice(0, 4)}-${q.endDate.slice(4, 6)}-${q.endDate.slice(6)} 23:59:00`, metric: { tempHigh: 1 } }] : []; }, '2026-12-23');
  assert.equal(got.length, 2); assert.equal(calls.length, 14);
  assert.deepEqual(calls[0], { startDate: '20261122', endDate: '20261222' }); assert.equal(calls[1].endDate, '20261121');
  const m = mergeDaily([{ d: '2026-12-21', tmax: 1, rain: 0 }], [{ d: '2026-12-21', tmax: 2, rain: 0 }, { d: '2026-12-23', tmax: 9, rain: 0 }], '2026-12-23');
  assert.deepEqual(m, [{ d: '2026-12-21', tmax: 2, rain: 0 }]);
});
test('normals i eixos', () => {
  const rows = []; for (let d = '2011-01-01'; d <= '2014-12-31'; d = addDays(d, 1)) rows.push({ d, tmax: 20, tmin: 10 });
  const n = computeNormals(rows); assert.equal(Object.keys(n.days).length, 366); assert.deepEqual(n.days['02-29'], { tmax: 20, tmin: 10 });
  const t = niceTicks(-3.2, 14.9); assert.ok(t[0] <= -3.2 && t.at(-1) >= 14.9);
  const days = Array.from({ length: 365 }, (_, i) => ({ d: addDays('2026-01-01', i), tmax: i, tmin: 0, rain: 1 }));
  assert.equal(bucket(days, null, 60).reduce((s, b) => s + b.rain, 0), 365);
});
