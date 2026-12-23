// Detecta i corregeix lectures impossibles. Els originals de data/raw no es toquen mai.
//
// Un salt real (una tempesta que refresca) es queda al valor nou. Un error salta i torna de cop
// al nivell d'abans. Per això només es descarta el que fa el salt d'anada i el de tornada.
import { isNum } from '../site/js/meteo.js';

const RULES = {
  // min/max: límits físics per a la zona. jump: salt sospitós entre dues lectures seguides.
  temp: { min: -20, max: 47, jump: 4 },
  hum: { min: 1, max: 100, jump: 25 },
  press: { min: 940, max: 1060, jump: 4 },
  wind: { min: 0, max: 100, burst: 30 },
  gust: { min: 0, max: 130, burst: 45 },
  solar: { min: 0, max: 1500, flash: 30 },
  uv: { min: 0, max: 16 },
};
const RUN = 9; // lectures seguides, com a màxim, que pot durar un error de salt
const GAP = 20; // minuts: més separades, dues lectures no es comparen
const FILL = 60; // minuts: forat màxim que s'omple interpolant
const RAIN_5MIN = 12, RAIN_MAX = 25; // mm en 5 minuts: el primer només és creïble si plou també abans o després
const LONE_RAIN = 1.5, LONE_HUM = 65; // un ruixat d'una sola lectura, amb l'aire sec, tampoc

const time = (p) => Date.parse(`${p.d}T00:00:00Z`) / 6e4 + p.m;

/** Índexs amb valors dolents d'una magnitud contínua. */
export function findBad(values, times, rule) {
  const bad = new Set();
  values.forEach((v, i) => { if (isNum(v) && (v < rule.min || v > rule.max)) bad.add(i); });
  const ok = values.map((v, i) => (isNum(v) && !bad.has(i) ? i : -1)).filter((i) => i >= 0);

  if (rule.jump) {
    for (let a = 1; a < ok.length; a++) {
      const prev = values[ok[a - 1]];
      if (times[ok[a]] - times[ok[a - 1]] > GAP) continue;
      const step = values[ok[a]] - prev;
      if (Math.abs(step) <= rule.jump) continue;
      let end = -1;
      for (let b = a + 1; b < ok.length && b - a <= RUN; b++) {
        if (times[ok[b]] - times[ok[b - 1]] > GAP) break;
        const back = values[ok[b]] - values[ok[b - 1]];
        if (Math.sign(back) === -Math.sign(step) && Math.abs(back) > rule.jump && Math.abs(values[ok[b]] - prev) <= Math.max(rule.jump, Math.abs(step) / 3)) { end = b; break; }
      }
      // Última lectura disponible: encara no se sap si tornarà, i només es descarta un salt enorme.
      if (end < 0 && a >= ok.length - 2 && Math.abs(step) > rule.jump * 2) end = ok.length;
      if (end > 0) {
        for (let k = a; k < end; k++) bad.add(ok[k]);
        // La lectura d'abans pot ser una mitjana que ja barreja valors bons i dolents.
        const pre = a > 1 && times[ok[a - 1]] - times[ok[a - 2]] <= GAP ? prev - values[ok[a - 2]] : 0;
        if (Math.sign(pre) === Math.sign(step) && Math.abs(pre) > rule.jump / 2) bad.add(ok[a - 1]);
        a = end;
      }
    }
  }
  if (rule.flash) {
    // Claror enmig de la nit: una sola lectura, amb zeros a banda i banda.
    ok.forEach((i, a) => {
      const l = values[ok[a - 1]], r = values[ok[a + 1]];
      if (values[i] >= rule.flash && l <= 1 && r <= 1) bad.add(i);
    });
  }
  if (rule.burst) {
    // El vent sí que fa pics: només és un error si al voltant pràcticament no en fa.
    // Es mira el bloc sencer, perquè el sensor es pot quedar encallat en el mateix valor.
    for (let a = 0; a < ok.length; a++) {
      if (values[ok[a]] < rule.burst) continue;
      let e = a;
      while (e + 1 < ok.length && values[ok[e + 1]] >= rule.burst && times[ok[e + 1]] - times[ok[e]] <= GAP) e++;
      let around = 0, n = 0;
      for (let b = a - 1; b >= 0 && times[ok[a]] - times[ok[b]] <= 30; b--) { around = Math.max(around, values[ok[b]]); n++; }
      for (let b = e + 1; b < ok.length && times[ok[b]] - times[ok[e]] <= 30; b++) { around = Math.max(around, values[ok[b]]); n++; }
      const low = Math.min(...ok.slice(a, e + 1).map((i) => values[i]));
      if (n >= 2 && low > 4 * Math.max(around, 8)) for (let k = a; k <= e; k++) bad.add(ok[k]);
      a = e;
    }
  }
  return bad;
}

/** Valor entre la lectura bona anterior i la següent. */
function interpolate(values, times, bad, i) {
  let a = i - 1, b = i + 1;
  while (a >= 0 && (bad.has(a) || !isNum(values[a]))) a--;
  while (b < values.length && (bad.has(b) || !isNum(values[b]))) b++;
  const hasA = a >= 0 && times[i] - times[a] <= FILL, hasB = b < values.length && times[b] - times[i] <= FILL;
  if (hasA && hasB) return Math.round((values[a] + ((values[b] - values[a]) * (times[i] - times[a])) / (times[b] - times[a])) * 10) / 10;
  if (hasA) return values[a];
  if (hasB) return values[b];
  return null;
}

/** L'acumulat de pluja d'un dia: només pot pujar, i a un ritme creïble. */
// Un paquet de ràdio corrupte sol espatllar diversos sensors alhora: `suspect` són els punts amb algun altre error.
export function cleanRain(day, suspect = new Set()) {
  const src = day.filter((p) => isNum(p.rain));
  const fixed = new Map(), bad = new Set();
  const v = src.map((p) => p.rain);
  v.forEach((x, i) => { if (x < 0) bad.add(i); });
  // Pics que després tornen enrere.
  for (let i = 1; i < v.length; i++) {
    if (bad.has(i) || v[i] <= v[i - 1]) continue;
    for (let j = i + 1; j < v.length && j - i <= RUN; j++) {
      if (v[j] < v[i] - 0.05 && v[j] >= v[i - 1] - 0.05) { for (let k = i; k < j; k++) if (v[k] > v[j] + 0.05) bad.add(k); break; }
    }
  }
  let total = 0, prev = null;
  src.forEach((p, i) => {
    if (bad.has(i)) { fixed.set(p, total); return; }
    if (prev === null) {
      // El primer valor del dia pot ser l'acumulat d'ahir que encara no s'ha reiniciat.
      total = p.m <= 20 && v.slice(i + 1, i + 7).some((x) => x < p.rain - 0.05) ? 0 : p.rain;
      if (total > RAIN_5MIN * Math.max(1, p.m / 5)) { total = 0; bad.add(i); }
    } else {
      const inc = p.rain - prev.rain;
      const slots = Math.max(1, (p.m - prev.m) / 5);
      const lone = !src.some((q, j) => j > 0 && j !== i && Math.abs(q.m - p.m) <= 30 && v[j] > v[j - 1]);
      const real = src.some((q, j) => j > 0 && Math.abs(q.m - p.m) <= 30 && v[j] - v[j - 1] > 0 && v[j] - v[j - 1] <= RAIN_5MIN);
      const absurd = inc > (real ? RAIN_MAX : RAIN_5MIN) * slots || (lone && inc >= LONE_RAIN && isNum(p.hum) && p.hum < LONE_HUM) || (lone && inc > 0 && suspect.has(i));
      if (absurd) bad.add(i);
      else if (inc > 0) total += inc; // si baixa, el comptador s'ha reiniciat i se segueix sumant
    }
    prev = p;
    fixed.set(p, Math.round(total * 100) / 100);
  });
  return { fixed, bad: new Set([...bad].map((i) => src[i])) };
}

const dewPoint = (t, h) => {
  const g = Math.log(h / 100) + (17.62 * t) / (243.12 + t);
  return Math.round(((243.12 * g) / (17.62 - g)) * 10) / 10;
};

/** Rep els punts ordenats i torna còpies corregides més la llista d'incidències. */
export function cleanPoints(points) {
  const out = points.map((p) => ({ ...p }));
  const times = points.map(time);
  const log = [], suspects = new Set();
  for (const [key, rule] of Object.entries(RULES)) {
    // La temperatura porta també la màxima i la mínima de cada interval.
    const cols = key === 'temp' ? ['temp', 'thi', 'tlo'] : [key];
    const bad = new Set();
    for (const c of cols) for (const i of findBad(points.map((p) => p[c]), times, rule)) bad.add(i);
    if (!bad.size) continue;
    for (const c of cols) {
      const v = points.map((p) => p[c]);
      for (const i of bad) if (isNum(v[i])) out[i][c] = interpolate(v, times, bad, i);
    }
    for (const i of bad) {
      suspects.add(i);
      const raws = cols.map((c) => points[i][c]).filter(isNum);
      const ref = out[i][key] ?? 0;
      const raw = raws.reduce((x, y) => (Math.abs(y - ref) > Math.abs(x - ref) ? y : x));
      log.push({ d: points[i].d, m: points[i].m, k: key, raw, fix: out[i][key] ?? null });
      if (key === 'temp' || key === 'hum') out[i].dew = isNum(out[i].temp) && isNum(out[i].hum) ? dewPoint(out[i].temp, out[i].hum) : null;
    }
  }
  for (let a = 0; a < out.length;) {
    let b = a;
    while (b < out.length && out[b].d === out[a].d) b++;
    // Humitat ja corregida, pluja original.
    const day = out.slice(a, b);
    const { fixed, bad } = cleanRain(day, new Set(day.filter((p) => isNum(p.rain)).flatMap((p, j) => (suspects.has(out.indexOf(p, a)) ? [j] : []))));
    for (const p of day) {
      if (!fixed.has(p)) continue;
      if (bad.has(p)) { log.push({ d: p.d, m: p.m, k: 'rain', raw: p.rain, fix: fixed.get(p) }); p.rate = null; }
      // El ritme de pluja (mm/h) s'arrossega uns minuts després del salt fals.
      else if ([...bad].some((q) => p.m > q.m && p.m - q.m <= 20)) p.rate = null;
    }
    for (const [p, v] of fixed) p.rain = v;
    a = b;
  }
  for (const p of out) if (p.rate > 300) p.rate = null;
  return { points: out, log: groupLog(log) };
}

/** Ajunta lectures dolentes seguides en una sola incidència. */
export function groupLog(log) {
  const out = [];
  for (const e of [...log].sort((x, y) => (x.k + x.d < y.k + y.d ? -1 : x.k + x.d > y.k + y.d ? 1 : x.m - y.m))) {
    const g = out.at(-1);
    if (g && g.k === e.k && g.d === e.d && e.m - g.to <= 15) {
      g.to = e.m; g.n++;
      if (Math.abs(e.raw - (e.fix ?? 0)) > Math.abs(g.raw - (g.fix ?? 0))) { g.raw = e.raw; g.fix = e.fix; }
    } else out.push({ d: e.d, m: e.m, to: e.m, n: 1, k: e.k, raw: e.raw, fix: e.fix });
  }
  return out.sort((x, y) => (x.d + String(x.m).padStart(4, '0') < y.d + String(y.m).padStart(4, '0') ? 1 : -1));
}
