// Quan es pot refiar del sensor de sol per saber si hi ha núvols. Una casa o un arbre que el tapi sempre a la mateixa hora
// sembla un cel ennuvolat. Les hores bones s'aprenen de les últimes setmanes: si l'estació canvia de lloc, s'adapta sola.
import { isNum, sunPosition, clearSky, localParts, daysBetween } from './meteo.js';

export const LOW_SUN = 15; // graus: més avall, qualsevol ombra enganya massa
const SLOT = 15; // minuts, en hora UTC perquè el canvi d'hora no hi faci res
const SPAN = 10; // dies a banda i banda per als dies passats; per a avui, el doble cap enrere
const CLEAR_DAYS = 3; // dies amb sol en una mateixa hora que calen per saber que no hi ha ombra
const LIT = 0.8; // part del sol d'un dia serè a partir de la qual es considera que tocava al sensor

// Part del model de cel serè que mesura de veritat aquest sensor segons l'alçada del sol, treta dels dies serens de 2025 i 2026.
const RESPONSE = [[10, 0.5], [15, 0.6], [20, 0.68], [25, 0.75], [30, 0.81], [35, 0.86], [40, 0.9], [50, 0.95], [60, 1]];
/** Radiació (W/m²) que el sensor marca amb el cel serè i sense ombres. */
export function expectedSun(altitude) {
  const i = RESPONSE.findIndex(([a]) => a >= altitude);
  if (i === 0) return clearSky(altitude) * RESPONSE[0][1];
  if (i < 0) return clearSky(altitude);
  const [a, x] = RESPONSE[i - 1], [b, y] = RESPONSE[i];
  return clearSky(altitude) * (x + ((y - x) * (altitude - a)) / (b - a));
}

export const slotOf = (ms) => Math.floor((ms % 864e5) / 6e4 / SLOT);

/** Lectures d'un dia amb el sol prou alt: franja, radiació i la que tocaria amb el cel serè. */
function sunny(points, st) {
  if (!points.length) return [];
  const start = Date.parse(`${points[0].d}T00:00:00Z`);
  const offset = localParts(start + 432e5, st.tz).minute - 720;
  return points.filter((p) => isNum(p.solar)).map((p) => {
    const ms = start + (p.m - offset) * 6e4;
    return { slot: slotOf(ms), solar: p.solar, clear: expectedSun(sunPosition(ms, st.lat, st.lon).altitude), alt: sunPosition(ms, st.lat, st.lon).altitude };
  }).filter((r) => r.alt > LOW_SUN);
}

/** Part del sol esperat a cada franja d'un dia (mediana de les lectures). */
function bySlot(readings) {
  const out = new Map();
  for (const r of readings) out.set(r.slot, [...(out.get(r.slot) ?? []), r.solar / r.clear]);
  for (const [k, v] of out) out.set(k, v.sort((a, b) => a - b)[Math.floor(v.length / 2)]);
  return out;
}

/** Franges en què el sol ha tocat el sensor uns quants dies. Les del costat d'una ombra tampoc valen, perquè l'ombra es mou. */
function litSlots(days) {
  const seen = new Map();
  for (const day of days) for (const [k, v] of day) seen.set(k, (seen.get(k) ?? 0) + (v >= LIT ? 1 : 0));
  const ok = (k) => !seen.has(k) || seen.get(k) >= CLEAR_DAYS;
  return [...seen.keys()].filter((k) => ok(k) && ok(k - 1) && ok(k + 1)).sort((a, b) => a - b);
}

/** Part del sol d'un cel serè que va arribar en un dia, comptant només les franges bones. Null si n'hi ha menys de dues hores. */
export function daySky(points, lit, st) {
  const good = sunny(points, st).filter((r) => !lit || lit.includes(r.slot));
  if (new Set(good.map((r) => r.slot)).size < 120 / SLOT) return null;
  return +(good.reduce((s, r) => s + r.solar, 0) / good.reduce((s, r) => s + r.clear, 0)).toFixed(2);
}

/** De totes les lectures: les franges bones per a avui (`lit`) i el cel de cada dia acabat (`sky`). */
export function learnSun(points, today, st) {
  const by = new Map();
  for (const p of points) { if (!by.has(p.d)) by.set(p.d, []); by.get(p.d).push(p); }
  const days = [...by].filter(([d]) => d < today).map(([d, list]) => ({ d, list, slots: bySlot(sunny(list, st)) }));
  const near = (d, before, after) => litSlots(days.filter((x) => { const n = daysBetween(d, x.d); return n >= -before && n <= after; }).map((x) => x.slots));
  return { lit: near(today, 2 * SPAN, 0), sky: new Map(days.map((x) => [x.d, daySky(x.list, near(x.d, SPAN, SPAN), st)])) };
}
