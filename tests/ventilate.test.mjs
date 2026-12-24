import test from 'node:test';
import assert from 'node:assert/strict';
import * as V from '../site/js/ventilate.js';

/** Context mínim: `temps` i `dews` són les 48 hores de previsió des de mitjanit. */
function scene({ hour, inside, dew, temps, now = {}, rain = () => 0, stale = false }) {
  const hourly = Array.from({ length: 48 }, (_, i) => {
    const t = temps(i % 24), e = (x) => 6.112 * Math.exp((17.62 * x) / (243.12 + x));
    return { d: i < 24 ? '2026-07-10' : '2026-07-11', m: (i % 24) * 60, temp: t, hum: (100 * e(Math.min(dew, t))) / e(t), rain: rain(i), prob: rain(i) ? 90 : 0, gust: 10 };
  });
  const h = hourly[hour];
  const cur = { temp: h.temp, hum: h.hum, dew: Math.min(dew, h.temp), rate: 0, gust: 5, ...now };
  const out = { date: '2026-07-10', minute: hour * 60, cur, stale: false, sum: { tmax: Math.max(...hourly.slice(0, 24).map((x) => x.temp)) }, forecast: { hourly } };
  return V.ventilation({ cur: { temp: inside[0], hum: inside[1] }, stale, out });
}
const day = (lo, hi) => (h) => lo + (hi - lo) * (0.5 - 0.5 * Math.cos(((h - 4) / 24) * 2 * Math.PI));

test('hivern: el millor moment és el migdia i el pitjor, la matinada', () => {
  const v = scene({ hour: 7, inside: [21, 55], dew: 2, temps: day(3, 15) });
  assert.equal(v.cool, false); assert.equal(v.level, 0); assert.equal(v.why, 'cold');
  const [best, worst] = V.ventMoments(v);
  const from = +best.when.match(/de les (\d+):/)[1];
  assert.ok(from >= 11 && from <= 15, best.when);
  assert.match(worst.text, /baixarà fins a 3°.*calor/);
  const noon = scene({ hour: 15, inside: [21, 55], dew: 2, temps: day(3, 15) });
  assert.equal(noon.level, 2); assert.match(V.ventNow(noon).title, /bon moment/); assert.match(V.ventNow(noon).text, /menys d’aigua/);
});
test('estiu: de dia es tanca i quan refresca es canvia l’aire condicionat per les finestres', () => {
  const s = { inside: [25, 55], dew: 13, temps: day(17, 32) };
  const noon = scene({ hour: 14, ...s });
  assert.equal(noon.why, 'hot'); assert.match(V.ventNow(noon).title, /Tanca/); assert.match(V.ventNow(noon).text, /pròxim moment bo/);
  const night = scene({ hour: 23, ...s });
  assert.equal(night.level, 2); assert.match(V.ventNow(night).title, /Apaga l’aire condicionat/); assert.match(V.ventNow(night).text, /Torna a tancar cap a les \d+:00/);
  assert.match(V.ventMoments(night)[1].text, /32°/);
});
test('estiu xafogós: la humitat decideix si surt a compte apagar l’aire condicionat', () => {
  const night = { hour: 2, dew: 18, temps: day(21, 31) };
  assert.equal(scene({ ...night, inside: [25, 50] }).why, 'damp', 'casa seca per l’aire condicionat');
  assert.equal(scene({ ...night, inside: [27, 70] }).level, 2, 'casa ja tan humida com fora: obrir només hi guanya');
  assert.equal(scene({ ...night, dew: 20.5, inside: [25, 50] }).why, 'muggy');
});
test('nit tropical: es diu que no hi ha cap bon moment', () => {
  const v = scene({ hour: 14, inside: [26, 50], dew: 21, temps: day(25, 34) });
  assert.equal(v.best, null); assert.match(V.ventNow(v).text, /surt més a compte l’aire condicionat/); assert.match(V.ventMoments(v)[0].when, /Cap/);
});
test('pluja, humitat de fora i casa seca', () => {
  const s = { hour: 13, inside: [21, 50], dew: 6, temps: day(8, 15) };
  assert.equal(scene({ ...s, now: { rate: 3 } }).why, 'rain');
  assert.ok(scene({ ...s, rain: (i) => (i === 14 ? 2 : 0) }).hours[1].level <= 1);
  assert.equal(scene({ ...s, inside: [20, 72], dew: 16, temps: () => 18 }).why, 'wetter');
  assert.equal(scene({ ...s, inside: [21, 28], dew: 0 }).why, 'dry');
});
test('la mesura de l’estació corregeix la previsió de les hores properes', () => {
  const v = scene({ hour: 12, inside: [21, 50], dew: 2, temps: () => 10, now: { temp: 13, dew: 2 } });
  assert.equal(v.hours[0].temp, 13); assert.ok(v.hours[1].temp > 12 && v.hours[1].temp < 13); assert.equal(v.hours[8].temp, 10);
});
test('sense dades fresques no es dona cap consell, i sense previsió només el d’ara', () => {
  assert.equal(scene({ hour: 12, inside: [21, 50], dew: 2, temps: () => 10, stale: true }), null);
  const v = V.ventilation({ cur: { temp: 23, hum: 54 }, stale: false, out: { date: '2026-12-24', minute: 780, cur: { temp: 15, hum: 64 }, sum: {}, stale: false } });
  assert.ok(V.ventNow(v).title); assert.deepEqual(V.ventMoments(v), []);
});
