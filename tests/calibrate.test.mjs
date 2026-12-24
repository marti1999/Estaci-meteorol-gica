import test from 'node:test';
import assert from 'node:assert/strict';
import { calibrate, PRESSURE } from '../site/js/calibrate.js';
import { assemble, mergeLive } from '../site/js/readings.js';
import { listDays, loadDay } from '../scripts/store.mjs';

const RAW = new URL('../data/raw/', import.meta.url), TZ = 'Europe/Madrid';
const last = PRESSURE.at(-1);
const local = (d, m) => `${d} ${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}:00`;

test('la pressió s’ajusta segons el període i no canvia l’original', () => {
  const p = { d: '2026-10-01', m: 600, press: 1028.1, temp: 20 };
  assert.deepEqual(calibrate([p]), [{ ...p, press: 1020 }]);
  assert.equal(p.press, 1028.1);
  const after = { d: last.d, m: last.m, press: 1030.82 }, empty = { d: '2026-01-01', m: 0, press: null };
  assert.deepEqual(calibrate([after, empty]), [after, empty]);
});

test('als canvis d’ajust de la consola no hi queda cap esglaó', async () => {
  const days = new Set(await listDays(RAW));
  for (const { d, m } of PRESSURE) {
    if (!days.has(d)) continue;
    const pts = calibrate(await loadDay(RAW, d)), i = pts.findIndex((p) => p.m >= m);
    assert.ok(Math.abs(pts[i].press - pts[i - 1].press) < 0.7, `${d}: ${pts[i - 1].press} → ${pts[i].press}`);
  }
});

test('la lectura actual també s’ajusta, i les ja publicades no s’ajusten dues vegades', () => {
  const at = (iso) => Date.parse(iso) / 1000;
  const cur = (epoch) => assemble([], { epoch, temp: 10, press: 1038.1 }, last.d, TZ).current.press;
  assert.equal(cur(at('2026-12-24T09:00:00Z')), 1030);
  assert.equal(cur(at('2026-12-24T14:00:00Z')), 1038.1);

  const now = Date.parse('2026-12-24T09:00:00Z');
  const data = { station: { tz: TZ }, points: [{ d: '2026-12-23', m: 600, temp: 9, press: 1029 }], daily: [], corrections: [] };
  const live = { today: [{ obsTimeLocal: local('2026-12-24', 540), metric: { tempAvg: 9, pressureMax: 1038.1 } }] };
  assert.deepEqual(mergeLive(data, live, now).points.map((p) => p.press), [1029, 1030]);
});
