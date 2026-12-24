import test from 'node:test';
import assert from 'node:assert/strict';
import { learnSun, daySky, expectedSun, slotOf } from '../site/js/shade.js';
import { sunPosition, addDays } from '../site/js/meteo.js';
import { buildContext, verdicts } from '../site/js/insights.js';
import { skyState } from '../site/js/sky.js';

const st = { lat: 41.59, lon: 2.22, tz: 'Europe/Madrid' };
const TODAY = '2026-12-24'; // a l'hivern, l'hora local és UTC + 1
const day = (d, part) => Array.from({ length: 288 }, (_, i) => {
  const m = i * 5, alt = sunPosition(Date.parse(`${d}T00:00:00Z`) + (m - 60) * 6e4, st.lat, st.lon).altitude;
  return { d, m, solar: alt > 0 ? expectedSun(alt) * part(m, d) : 0 };
});
const span = (from, n, part) => Array.from({ length: n }, (_, i) => day(addDays(from, i), part)).flat();
const slot = (h) => slotOf(Date.parse(`${TODAY}T00:00:00Z`) + (h - 1) * 36e5);
const shadeAt = (h) => (m) => (m < h * 60 ? 1 : 0.42);

test('les hores que el sensor té ombra no compten, i un dia serè continua sent serè', () => {
  const { lit, sky } = learnSun(span('2026-12-01', 23, shadeAt(13.75)), TODAY, st);
  assert.ok(lit.includes(slot(11)) && !lit.includes(slot(13.5)) && !lit.includes(slot(14.5)));
  assert.ok(sky.get('2026-12-10') > 0.95);
  assert.ok(daySky(day('2026-12-24', () => 0.2), lit, st) < 0.25, 'un dia tapat es continua veient tapat');
});
test('uns quants dies ennuvolats no fan perdre les hores bones, i si l’estació canvia de lloc s’adapta', () => {
  const cloudy = (m, d) => (d.slice(8) % 4 === 0 ? 1 : 0.2) * shadeAt(13.75)(m);
  assert.ok(learnSun(span('2026-12-01', 23, cloudy), TODAY, st).lit.includes(slot(11)));
  const moved = [...span('2026-12-01', 20, shadeAt(13.75)), ...span('2026-12-21', 3, () => 1)];
  assert.ok(learnSun(moved, TODAY, st).lit.includes(slot(14.5)));
});
test('amb ombra mana la previsió; amb sol, el sensor', () => {
  const { lit } = learnSun(span('2026-12-01', 23, shadeAt(13.75)), TODAY, st);
  const at = (h, part, cloud) => {
    const now = Date.parse(`${TODAY}T00:00:00Z`) + (h - 1) * 36e5, alt = sunPosition(now, st.lat, st.lon).altitude;
    return buildContext({ station: st, points: [], daily: [], lit, current: { epoch: now / 1000, solar: expectedSun(alt) * part, uv: 0 }, forecast: { hourly: [{ d: TODAY, m: h * 60, cloud, code: 0 }] } }, now);
  };
  assert.deepEqual([at(14, 0.42, 0), at(14, 0.42, 100), at(11, 0.2, 0), at(11, 1, 100), at(14, 1, 100)].map((c) => skyState(c).cover), [0, 2, 2, 0, 0]);
  assert.match(verdicts(at(14, 0.42, 0)).uv, /ombra/);
  assert.doesNotMatch(verdicts(at(14, 0.42, 100)).uv, /ombra/);
  assert.doesNotMatch(verdicts(at(11, 0.2, 0)).uv, /ombra/);
});
