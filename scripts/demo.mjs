// Dades d'exemple, simulades. La web les marca sempre com a exemple.
import { addDays, localParts, sunPosition, clearSky } from '../site/js/meteo.js';

function rng(seed) {
  let a = seed;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const r1 = (v) => Math.round(v * 10) / 10;
const doy = (d) => (Date.parse(`${d}T12:00:00Z`) - Date.UTC(+d.slice(0, 4), 0, 1)) / 864e5;
const seasonal = (d) => -Math.cos(((doy(d) - 20) / 365.25) * 2 * Math.PI);
const normal = (d) => ({ tmax: r1(21 + 9 * seasonal(d)), tmin: r1(10 + 8.5 * seasonal(d)) });

export function demoData(config, nowMs) {
  const rand = rng(1913);
  const { date, minute } = localParts(nowMs, config.tz);
  const daily = [];
  let an = 0;
  for (let i = 430; i >= 1; i--) {
    const d = addDays(date, -i), n = normal(d);
    an = an * 0.75 + (rand() - 0.47) * 4;
    const dry = i < 9;
    const wet = i === 9 || (!dry && rand() < 0.17);
    const tmax = r1(n.tmax + an + (wet ? -2 : 0.6)), tmin = r1(n.tmin + an * 0.8 + (wet ? 1.5 : -0.4) - rand());
    const hum = Math.round(wet ? 82 : 62 + rand() * 12), press = r1(1017 + an * 1.4 + (wet ? -8 : 3)), gust = r1(12 + rand() ** 3 * 48);
    daily.push({
      d, tmax, tmin, tavg: r1((tmax + tmin) / 2 - 0.3), hum, hmin: hum - 22, hmax: Math.min(99, hum + 20), fmin: tmin, fmax: tmax, feel: r1((tmax + tmin) / 2), rate: wet ? r1(rand() * 30) : 0, dew: r1(tmin + 1), dmin: r1(tmin - 1), dmax: r1(tmin + 4), pmin: r1(press - 2), pmax: r1(press + 2), wind: r1(2 + rand() * 5),
      rose: Array.from({ length: 8 }, (_, k) => r1((k === 5 ? 30 : 8) * rand())), kwh: r1(4 + 3 * seasonal(d)), run: Math.round(50 + rand() * 60),
      gust, press, rain: wet ? r1(1.2 + rand() ** 2.4 * 42) : 0,
      solar: Math.round(500 + 280 * seasonal(d)), uv: Math.round(5 + 4 * seasonal(d)),
    });
  }
  const make = (d, last, tmin, tmax, pBase) => {
    const out = [];
    const midnight = nowMs - (minute * 6e4) - (d === date ? 0 : 864e5);
    let wind = 2;
    for (let m = 0; m <= last; m += 5) {
      const h = m / 60;
      const alt = sunPosition(midnight + m * 6e4, config.lat, config.lon).altitude;
      const shape = h < 7.5 ? 0.18 - 0.024 * h : h < 14.8 ? 0.5 - 0.5 * Math.cos(((h - 7.5) / 7.3) * Math.PI) : 0.15 + 0.85 * Math.exp(-(h - 14.8) / 3.1);
      const temp = tmin + (tmax - tmin) * shape + (rand() - 0.5) * 0.25;
      wind = Math.max(0, wind * 0.85 + (rand() - 0.42) * (alt > 5 ? 2.2 : 0.9));
      const hum = Math.max(25, Math.min(97, 92 - (temp - tmin) * 4.1 + rand() * 2));
      const g = Math.log(hum / 100) + (17.62 * temp) / (243.12 + temp);
      out.push({
        d, m, temp: r1(temp), hum: Math.round(hum), dew: r1((243.12 * g) / (17.62 - g)), wind: r1(wind), gust: r1(wind * 1.6), dir: Math.round((alt > 5 ? 190 : 40) + rand() * 50),
        press: r1(pBase + 0.9 * Math.cos((h / 6) * Math.PI) + h * 0.06), rain: 0, solar: Math.round(clearSky(alt) * (0.82 + rand() * 0.1)), uv: alt > 12 ? Math.round(clearSky(alt) / 115) : 0,
      });
    }
    return out;
  };
  const y = daily.at(-1);
  const n = normal(date);
  const points = [...make(addDays(date, -1), 1435, y.tmin, y.tmax, 1029), ...make(date, minute, n.tmin - 1.2, n.tmax + 1.5, 1030.5)];
  const lastP = points.at(-1);
  const codes = [1, 2, 3, 61, 3, 1, 0], rains = [0, 0, 0.2, 7.4, 0.4, 0, 0];
  const fc = codes.map((code, i) => { const d = addDays(date, i), k = normal(d); return { d, code, tmax: r1(k.tmax + [1.5, 2, 0, -3, -5, -3, -1][i]), tmin: r1(k.tmin + [-1.2, 0, 2, 2, -1, -3, -2.5][i]), rain: rains[i], prob: [0, 5, 25, 80, 30, 5, 0][i], gust: [18, 20, 26, 44, 38, 25, 18][i] }; });
  const days = {};
  for (let i = 0; i < 366; i++) { const d = addDays('2024-01-01', i); days[d.slice(5)] = normal(d); }
  const { d: _d, m: _m, ...cur } = lastP;
  return {
    demo: true, generatedAt: nowMs, current: { ...cur, epoch: Math.floor(nowMs / 1000) - 120, feels: r1(lastP.temp - 0.3), rate: 0 },
    points, daily, normals: { source: 'exemple', days },
    forecast: { daily: fc, hourly: fc.slice(0, 3).flatMap((f) => Array.from({ length: 24 }, (_, h) => ({ d: f.d, m: h * 60, temp: r1(f.tmin + (f.tmax - f.tmin) * (0.5 - 0.5 * Math.cos(((h - 4 + 24) % 24) / 24 * 2 * Math.PI))), hum: 60, gust: f.gust, rain: 0, prob: f.prob, cloud: f.code <= 1 ? 10 : f.code === 2 ? 45 : 90, code: f.code }))) },
  };
}
