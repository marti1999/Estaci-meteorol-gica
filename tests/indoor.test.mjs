import test from 'node:test';
import assert from 'node:assert/strict';
import * as In from '../site/js/indoor.js';
import { buildContext } from '../site/js/insights.js';
import { demoData } from '../scripts/demo.mjs';
import { validReadings, dayStart } from '../interior/worker/src/index.js';

const cfg = { lat: 41.59, lon: 2.22, tz: 'Europe/Madrid', elevation: 180 };
const NOW = Date.parse('2026-12-23T09:00:00Z');
const out = (cur = {}) => { const d = { station: cfg, ...demoData(cfg, NOW) }; Object.assign(d.current, cur); return buildContext(d, NOW); };
const ctx = (temp, hum, cur) => In.indoorContext({ latest: { t: NOW / 1000 - 60, temp, hum }, points: [], daily: [] }, out(cur), NOW);

test('els avisos de dins no parlen de ventilar: d’això se n’encarrega ventilate.js', () => {
  assert.match(In.indoorTip(ctx(20, 72, { temp: 20, hum: 90 })).text, /deshumidificador/);
  assert.equal(In.indoorTip(ctx(20, 72, { temp: 6, hum: 70 })), null);
  assert.match(In.indoorTip(ctx(21, 25, { temp: 10 })).title, /molt sec/);
  assert.equal(In.indoorTip(ctx(21, 48, { temp: 10 })), null);
});
test('sense dades fresques no es dona cap consell', () => {
  const c = In.indoorContext({ latest: { t: NOW / 1000 - 7200, temp: 27, hum: 50 }, points: [], daily: [] }, out(), NOW);
  assert.equal(In.indoorTip(c), null); assert.match(In.indoorNote(c), /2 hores/);
  const e = In.indoorContext({ latest: null, points: [], daily: [] }, out(), NOW);
  assert.equal(In.indoorTip(e), null); assert.match(In.indoorNote(e), /encara no/);
});
test('els punts nous s’afegeixen sense repetir i els antics es treuen', () => {
  const t = NOW / 1000;
  const m = In.mergeIndoor({ points: [[t - 4 * 86400, 1, 1], [t - 60, 20, 50]] }, { now: t, points: [[t - 60, 20, 50], [t, 21, 50]] }, cfg.tz);
  assert.deepEqual(m.points.map((p) => p[0]), [t - 60, t]);
  assert.equal(In.toSeries([[t, 20, 50], [t + 60, 22, null]], cfg.tz)[0].temp, 21);
});
test('el servei descarta lectures impossibles', () => {
  const now = NOW / 1000;
  assert.deepEqual(validReadings([[now, 20, 50], [5, 20, 50], [now + 9999, 20, 50], [now, 999, 50], [now, 999, 999], 'x', null], now), [[now, 20, 50], [now, null, 50]]);
});
test('el dia local comença a l’hora correcta, també quan canvia l’hora', () => {
  const iso = (d) => new Date(dayStart(d, cfg.tz) * 1000).toISOString();
  assert.equal(iso('2026-12-23'), '2026-12-22T23:00:00.000Z'); assert.equal(iso('2026-07-01'), '2026-06-30T22:00:00.000Z');
  assert.equal(iso('2026-10-25'), '2026-10-24T22:00:00.000Z'); assert.equal(iso('2026-10-26'), '2026-10-25T23:00:00.000Z');
  assert.equal(iso('2026-03-29'), '2026-03-28T23:00:00.000Z'); assert.equal(iso('2026-03-30'), '2026-03-29T22:00:00.000Z');
});
