import test from 'node:test';
import assert from 'node:assert/strict';
import { skyState, previewSky } from '../site/js/sky.js';

const at = (o = {}) => skyState({
  date: '2026-12-24', minute: 1300, stale: false, sun: { altitude: -40 }, skyRatio: null, ...o,
  cur: { temp: 8, hum: 70, rate: 0, wind: 2, ...o.cur }, forecast: { hourly: [1260, 1320, 1380].map((m) => ({ d: '2026-12-24', m, cloud: 0, code: 0, ...o.hour })) },
});

test('la previsió omple els núvols quan el sensor de sol no en pot dir res', () => {
  assert.equal(at().cover, 0);
  assert.equal(at({ hour: { cloud: 50 } }).cover, 1);
  assert.equal(at({ hour: { cloud: 100 } }).cover, 2);
  assert.equal(at({ hour: { cloud: 100 }, sun: { altitude: 30 }, skyRatio: 0.95 }).cover, 0); // de dia mana el sensor
  assert.equal(skyState({ sun: { altitude: 30 }, skyRatio: null, cur: {} }).cover, 0); // sense previsió
});
test('la previsió no inventa pluja, tempesta ni boira que l’estació no confirma', () => {
  assert.deepEqual([at({ hour: { code: 95 } }).storm, at({ hour: { code: 95 } }).rain], [false, 0]);
  assert.equal(at({ hour: { code: 95 }, cur: { rate: 4 } }).storm, true);
  assert.equal(at({ hour: { code: 61 }, cur: { rate: 4 } }).storm, false);
  assert.equal(at({ hour: { code: 45 } }).fog, false);
  assert.equal(at({ hour: { code: 45 }, cur: { hum: 97 } }).fog, true);
  assert.equal(at({ hour: { code: 73 } }).snow, false);
  assert.equal(at({ hour: { code: 73 }, cur: { temp: 0.5 } }).snow, true);
});
test('tots els temps es poden combinar amb tots els cels de base', () => {
  for (const [alt, base] of [[-20, 'night'], [-3, 'twilight'], [5, 'low'], [30, 'day']]) {
    const s = at({ sun: { altitude: alt }, hour: { code: 95 }, cur: { rate: 3, wind: 30 } });
    assert.deepEqual([s.base, s.cover, s.storm, s.wind], [base, 2, true, 30]);
  }
  const c = { times: { sunrise: 0, sunset: 100 }, sun: {} };
  assert.deepEqual(previewSky(c, 'nit pluja vent').sky, { base: 'night', cover: 2, rain: 5, storm: false, fog: false, snow: false, wind: 32 });
  assert.equal(previewSky(c, null), c);
});
