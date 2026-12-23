import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import * as P from '../site/js/period.js';
import * as I from '../site/js/insights.js';
import { addDays, feelsLike } from '../site/js/meteo.js';
import { fromCsv, toDays } from '../site/js/readings.js';
import { publishDays } from '../scripts/update.mjs';
import { demoData } from '../scripts/demo.mjs';

const cfg = { lat: 41.59, lon: 2.22, tz: 'Europe/Madrid', elevation: 180 };
const NOW = Date.parse('2026-12-23T09:00:00Z');
const ctx = I.buildContext({ station: cfg, ...demoData(cfg, NOW) }, NOW);
const rows = (from, n) => Array.from({ length: n }, (_, i) => ({ d: addDays(from, i), tmax: 20, tmin: 10, tavg: 15, rain: 1 }));

test('les setmanes van de dilluns a diumenge', () => {
  assert.equal(P.monday('2026-12-23'), '2026-12-21'); assert.equal(P.monday('2026-12-21'), '2026-12-21'); assert.equal(P.monday('2026-12-27'), '2026-12-21');
  const b = P.group(rows('2025-12-22', 366), null, 'week', '2025-12-22', '2026-12-22');
  assert.equal(b.length, 53); assert.equal(b.reduce((s, x) => s + x.rain, 0), 366);
  for (const x of b) assert.equal(P.monday(x.from), x.from);
  assert.equal(b[0].to, '2025-12-28'); assert.equal(b.at(-1).to, '2026-12-22');
});
test('els mesos són de calendari i els dies sense lectures queden buits', () => {
  const b = P.group(rows('2025-07-09', 100), null, 'month', '2025-07-09', '2025-10-16');
  assert.deepEqual(b.map((x) => [x.from, x.to]), [['2025-07-09', '2025-07-31'], ['2025-08-01', '2025-08-31'], ['2025-09-01', '2025-09-30'], ['2025-10-01', '2025-10-16']]);
  const d = P.group(rows('2025-07-09', 2), null, 'day', '2025-07-09', '2025-07-12');
  assert.deepEqual(d.map((x) => x.count), [1, 1, 0, 0]); assert.equal(d[3].tmax, null);
});
test('la pluja de cada hora suma la del dia', () => {
  const pts = Array.from({ length: 288 }, (_, i) => ({ d: '2026-07-10', m: i * 5, temp: 20, rain: i < 100 ? 0 : i < 130 ? (i - 99) * 0.5 : 15 }));
  const h = P.hours('2026-07-10', pts);
  assert.equal(h.length, 24); assert.equal(h.reduce((s, x) => s + x.rain, 0), 15); assert.equal(h[7].rain, 0);
  assert.equal(P.hours('2026-07-10', pts.slice(0, 12))[5].tmax, null);
});
test('vent: direcció dominant per hores i per setmanes', () => {
  const pts = Array.from({ length: 288 }, (_, i) => ({ d: '2026-07-10', m: i * 5, temp: 20, hum: 50 + (i % 12), wind: i < 144 ? 2 : 10, dir: i < 144 ? 350 : 225 }));
  const h = P.hours('2026-07-10', pts), [day] = toDays(pts);
  assert.equal(P.mainWind(h[0].rose).i, 0); assert.equal(P.mainWind(h[20].rose).i, 5); assert.equal(P.mainWind(day.rose).i, 5);
  assert.ok(Math.abs(h.reduce((s, x) => s + x.rose.reduce((a, b) => a + b, 0), 0) - day.run) < 1.5);
  assert.deepEqual([day.hmin, day.hmax], [50, 61]); assert.equal(P.mainWind(null), null);
  const [w] = P.group([day, { ...day, d: '2026-07-11', hmax: 99, rose: null }], null, 'week', '2026-07-06', '2026-07-12');
  assert.equal(w.hmax, 99); assert.equal(P.mainWind(w.rose).i, 5);
});
test('valors derivats: sensació i energia solar', () => {
  assert.ok(Math.abs(feelsLike(0, 50, 30) - -6.5) < 0.2); assert.ok(Math.abs(feelsLike(32, 70, 0) - 40.4) < 0.7);
  assert.equal(feelsLike(18, 60, 10), 18); assert.equal(feelsLike(null, 1, 1), null);
  const pts = Array.from({ length: 288 }, (_, i) => ({ d: '2026-07-10', m: i * 5, temp: 20, solar: i > 100 && i < 200 ? 600 : 0 }));
  assert.ok(Math.abs(P.hours('2026-07-10', pts).reduce((s, x) => s + x.kwh, 0) - toDays(pts)[0].kwh) < 0.01);
});
test('moure i retallar períodes', () => {
  assert.deepEqual(P.shift({ from: '2026-03-01', to: '2026-03-31' }, -1), { from: '2026-02-01', to: '2026-02-28' });
  assert.deepEqual(P.shift({ from: '2026-12-01', to: '2026-12-31' }, 1), { from: '2027-01-01', to: '2027-01-31' });
  assert.deepEqual(P.shift({ from: '2026-12-14', to: '2026-12-20' }, -1), { from: '2026-12-07', to: '2026-12-13' });
  assert.deepEqual(P.clamp({ from: '2026-12-30', to: '2020-01-01' }, '2025-07-09', '2026-12-23'), { from: '2025-07-09', to: '2026-12-23' });
  for (const bad of ['', 'x', '2026-02-31', '2030-01-01', null]) assert.equal(P.clamp({ from: bad, to: bad }, '2025-07-09', '2026-12-23'), null);
});
test('qualsevol període produeix text vàlid', () => {
  const all = P.allDays(ctx);
  for (const n of [1, 2, 7, 31, 200]) for (let i = 0; i + n <= all.length; i += 13) {
    const q = P.buildPeriod(ctx, { from: all[i].d, to: all[i + n - 1].d }, n === 1 ? ctx.yesterday : [], []);
    assert.doesNotMatch(JSON.stringify([P.periodHeadline(q), P.periodRange(q), P.periodInsights(q), P.dayExtremes(q) ?? '', P.periodCuriosities(q), P.periodName(q)]), /NaN|undefined|null|Infinity/);
    assert.ok(Number.isFinite(P.sceneContext(q).sun.altitude));
  }
  const none = P.buildPeriod(ctx, { from: '2020-01-01', to: '2020-01-01' });
  assert.match(P.periodHeadline(none), /no va enviar dades/); assert.deepEqual(P.periodInsights(none), []);
});
test('es publica un fitxer per dia complet, sense el d’avui', async () => {
  const dir = pathToFileURL(`${await mkdtemp(`${tmpdir()}/dies-`)}/days/`);
  await publishDays([...ctx.yesterday, ...ctx.today], ctx.date, dir);
  assert.deepEqual(await readdir(dir), ['2026-12-22.csv']);
  const back = fromCsv('2026-12-22', await readFile(new URL('2026-12-22.csv', dir), 'utf8'));
  assert.equal(back.length, ctx.yesterday.length); assert.equal(back[9].temp, ctx.yesterday[9].temp);
});
