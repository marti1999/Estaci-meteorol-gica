// Quin cel fa: l'hora posa el cel de base i el temps s'hi afegeix a part, de manera que tot es pot combinar.
// Primer mana l'estació; la previsió d'Open-Meteo només omple el que ella no pot saber.
import { isNum } from './meteo.js';

const BASES = { nit: 'night', crepuscle: 'twilight', baix: 'low', dia: 'day', sol: 'day' };
export const baseSky = (alt) => (alt < -7 ? 'night' : alt < 1 ? 'twilight' : alt < 10 ? 'low' : 'day');
const isFog = (code) => code === 45 || code === 48;
const isSnow = (code) => (code >= 71 && code <= 77) || code === 85 || code === 86;

/** { base, cover: 0 serè, 1 núvols, 2 tapat, rain (mm/h), storm, fog, snow, wind (km/h) } */
export function skyState(c) {
  if (c.sky) return c.sky;
  const cur = c.stale ? {} : c.cur;
  // Previsió de l'hora més propera i de les del costat, per si la tempesta s'avança o es retarda.
  const hours = (c.forecast?.hourly ?? []).filter((h) => h.d === c.date && Math.abs(h.m - c.minute) <= 90);
  const near = hours.reduce((a, b) => (!a || Math.abs(b.m - c.minute) < Math.abs(a.m - c.minute) ? b : a), null);
  const ratio = c.stale ? null : c.skyRatio;
  const rain = cur.rate > 0 ? cur.rate : 0;
  const snow = isSnow(near?.code) && isNum(cur.temp) && cur.temp <= 2;
  // La boira prevista només es dona per bona si l'aire és ben humit i el sol no pica.
  const fog = isFog(near?.code) && cur.hum >= 92 && !(ratio > 0.6);
  let cover = 0;
  if (isNum(ratio)) cover = ratio < 0.3 ? 2 : ratio < 0.75 ? 1 : 0;
  else if (isNum(near?.cloud)) cover = near.cloud > 75 ? 2 : near.cloud > 35 ? 1 : 0;
  if (rain || snow || fog) cover = 2;
  return { base: baseSky(c.sun.altitude), cover, rain: snow ? 0 : rain, storm: rain > 0 && hours.some((h) => h.code >= 95), fog, snow, wind: cur.wind > 0 ? cur.wind : 0 };
}

/** Per provar un cel sense esperar que passi: ?cel=nit+pluja+vent. Hora: dia, baix, crepuscle o nit.
    Temps: nuvols, tapat, pluja, tempesta, boira, neu i vent. */
export function previewSky(c, text) {
  const words = (text ?? '').split(/[\s+,]+/).filter(Boolean), has = (w) => words.includes(w);
  if (!words.length) return c;
  const base = BASES[words.find((w) => BASES[w])] ?? 'day';
  const [part, altitude] = { day: [0.6, 30], low: [0.9, 5], twilight: [1.02, -3], night: [1.4, -40] }[base];
  const storm = has('tempesta'), rain = storm ? 14 : has('pluja') ? 5 : 0;
  const cover = rain || has('tapat') || has('boira') || has('neu') ? 2 : has('nuvols') ? 1 : 0;
  return {
    ...c, now: c.times.sunrise + (c.times.sunset - c.times.sunrise) * part, sun: { ...c.sun, altitude },
    sky: { base, cover, rain, storm, fog: has('boira'), snow: has('neu'), wind: has('vent') ? 32 : 6 },
  };
}
