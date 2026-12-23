import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { planRefresh, acceptable, runRefresh, SPAN } from '../scripts/refresh.mjs';
import { saveDay, loadDay, listDays } from '../scripts/store.mjs';

const pts = (d, temp = 10, n = 100) => Array.from({ length: n }, (_, i) => ({ d, m: i * 5, temp, thi: temp, tlo: temp, hum: 60, dew: 3, wind: 1, gust: 2, dir: 90, press: 1015, rain: 0, rate: 0, solar: 0, uv: 0 }));
const state = (...todo) => ({ started: '2026-12-23', todo, changed: [], kept: [] });
async function inDir(f) {
  const path = await mkdtemp(`${tmpdir()}/estacio-`);
  try { await f(pathToFileURL(`${path}/`)); } finally { await rm(path, { recursive: true }); }
}

test('la revisió toca cada set dies, a partir de les tres', () => {
  const first = planRefresh(null, '2026-12-23', 600);
  assert.equal(first.todo.length, SPAN); assert.equal(first.todo[0], '2026-12-22'); assert.equal(first.todo.at(-1), '2026-11-23');
  assert.equal(planRefresh(null, '2026-12-23', 60), null);
  const done = state();
  assert.equal(planRefresh(done, '2026-12-29', 600), done);
  assert.equal(planRefresh(done, '2026-12-30', 100), done);
  assert.equal(planRefresh(done, '2026-12-30', 180).started, '2026-12-30');
});
test('una revisió a mitges continua, però no per sempre', () => {
  const half = state('2026-12-01');
  assert.equal(planRefresh(half, '2026-12-24', 5), half);
  assert.deepEqual(planRefresh(half, '2026-12-25', 5).todo, []);
});
test('no s’accepta una versió pitjor', () => {
  const old = pts('2026-12-01');
  assert.equal(acceptable(old, []), false);
  assert.equal(acceptable(old, old.slice(0, 80)), false);
  assert.equal(acceptable(old, old.map((p) => ({ ...p, hum: null }))), false, 'ha perdut una mesura sencera');
  assert.equal(acceptable(old, old.slice(0, 97)), true, 'treure algunes lectures dolentes és normal');
  assert.equal(acceptable([], old), true);
});
test('la revisió desa els canvis, conserva els dies bons i continua després d’un error', () => inDir(async (dir) => {
  const days = ['2026-12-05', '2026-12-04', '2026-12-03', '2026-12-02', '2026-12-01'];
  for (const d of days.slice(0, 4)) await saveDay(dir, d, pts(d));
  let down = true;
  const calls = [];
  const get = async (d) => {
    calls.push(d);
    if (d === '2026-12-02' && down) throw new Error('HTTP 500');
    return { '2026-12-05': pts(d), '2026-12-04': pts(d, 12), '2026-12-03': [], '2026-12-02': pts(d, 9), '2026-12-01': pts(d) }[d];
  };
  const s = state(...days);
  assert.deepEqual(await runRefresh(s, dir, get, 2), ['2026-12-04']); // pressupost de dues peticions
  assert.deepEqual(calls, days.slice(0, 2));
  assert.deepEqual(await runRefresh(s, dir, get, 50), []);
  assert.deepEqual(s.todo, ['2026-12-01', '2026-12-02']); assert.deepEqual(s.kept, ['2026-12-03']);
  down = false;
  await runRefresh(s, dir, get, 50);
  assert.deepEqual(s.todo, []); assert.deepEqual(s.changed, ['2026-12-04', '2026-12-01', '2026-12-02']);
  assert.equal((await loadDay(dir, '2026-12-04'))[0].temp, 12); assert.equal((await loadDay(dir, '2026-12-03')).length, 100);
  assert.equal((await listDays(dir)).length, 5);
}));
