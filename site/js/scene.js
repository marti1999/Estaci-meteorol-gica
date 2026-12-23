// Paisatge de la capçalera: el cel segueix l'hora, el sol, el vent i la pluja reals.
// Cada part és un element a part perquè les animacions (a styles.css) només moguin o esvaeixin
// coses ja pintades: ho fa la targeta gràfica, sense JavaScript ni tornar a dibuixar.
import { el } from './charts.js';
import { moonPhase } from './meteo.js';

const SKIES = {
  night: ['#0a1730', '#243d63'], twilight: ['#1f3566', '#c9705a'], low: ['#1d558f', '#e0a56b'],
  day: ['#12589c', '#6fb1dc'], grey: ['#3a5268', '#8397a6'],
};
export function skyName(alt, ratio, raining) {
  if (alt < -7) return 'night';
  if (alt < 1) return 'twilight';
  if (raining || (ratio !== null && ratio < 0.3)) return 'grey';
  return alt < 10 ? 'low' : 'day';
}


/** Per provar un cel sense esperar que passi: ?cel=pluja, ?cel=nuvols, ?cel=sol o ?cel=nit. */
export function previewSky(c, name) {
  const at = (f) => c.times.sunrise + (c.times.sunset - c.times.sunrise) * f;
  const day = { stale: false, now: at(0.6), sun: { ...c.sun, altitude: 30 }, skyRatio: 1, cur: { ...c.cur, rate: 0, wind: 8 } };
  const o = {
    pluja: { ...day, skyRatio: 0.2, cur: { ...c.cur, rate: 6, wind: 18 } },
    nuvols: { ...day, skyRatio: 0.6 },
    sol: day,
    nit: { ...day, now: at(1.4), sun: { ...c.sun, altitude: -40 }, skyRatio: null },
  }[name];
  return o ? { ...c, ...o } : c;
}

/** Rajola de gotes que es repeteix; la llavor canvia la posició de les gotes. */
function dropTile(size, count, length, width, seed) {
  let d = '';
  for (let i = 1; i <= count; i++) d += `M${((i * 0.618034 + seed) % 1 * size).toFixed(1)} ${((i * 0.754878 + seed) % 1 * (size - length)).toFixed(1)}v${length}`;
  return `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><path d="${d}" stroke="#dcebf7" stroke-width="${width}" stroke-linecap="round"/></svg>`)}")`;
}

export function drawScene(box, c) {
  const W = box.clientWidth || 1200, H = box.clientHeight || 560, small = W < 700;
  const base = small ? 62 : 0; // al mòbil, el terra puja per deixar lloc a la línia de seccions
  const raining = !c.stale && c.cur.rate > 0;
  const wind = c.stale || !(c.cur.wind > 0) ? 0 : c.cur.wind;
  const name = skyName(c.sun.altitude, c.skyRatio, raining);
  const [top, low] = SKIES[name];
  const dark = name === 'night' || name === 'twilight';
  box.replaceChildren();
  // La línia de seccions, quan es queda a dalt, manté el color del cel.
  document.documentElement.style.setProperty('--cel', top);
  box.style.background = `linear-gradient(${top} 25%, ${low} 92%)`;

  // Una capa per profunditat: al mòbil es mouen a velocitats diferents en desplaçar la pàgina.
  const layer = (cls) => { const n = document.createElement('div'); n.className = `lay ${cls}`; box.append(n); return n; };
  /** Dibuix petit, col·locat amb el centre a (x, y). */
  const sprite = (parent, cls, x, y, w, h, ...kids) => {
    const n = el('svg', { class: cls, width: w, height: h, viewBox: `${-w / 2} ${-h / 2} ${w} ${h}` });
    n.style.left = `${x - w / 2}px`; n.style.top = `${y - h / 2}px`;
    n.append(...kids); parent.append(n);
    return n;
  };
  // La pàgina es repinta cada pocs minuts: el retard negatiu fa que l'animació continuï on era.
  const timing = (n, seconds, offset = 0) => { n.style.animationDuration = `${seconds}s`; n.style.animationDelay = `${-(performance.now() / 1000 + offset)}s`; };

  // El sol recorre l'arc de la sortida (esquerra) a la posta (dreta).
  const f = (c.now - c.times.sunrise) / (c.times.sunset - c.times.sunrise);
  const right = small ? W * 0.78 : W * 0.4;
  const horizon = H - base - 105;
  const sky = layer('astre');
  if (f > -0.03 && f < 1.03) {
    const cx = right + (W * 0.94 - right) * f;
    const cy = horizon - Math.sin(Math.PI * Math.max(0, Math.min(1, f))) * H * (small ? 0.58 : 0.52);
    if (name !== 'grey') {
      const r = small ? 30 : 46, d = r * 4;
      const halo = sprite(sky, 'halo', cx, cy, d, d, el('circle', { r: r * 1.9, fill: '#ffe39a', opacity: 0.18 }), el('circle', { r: r * 1.4, fill: '#ffe39a', opacity: 0.25 }));
      timing(halo, 7);
      sprite(sky, '', cx, cy, d, d, el('circle', { r, fill: '#ffd35c' }));
    }
  } else {
    const stars = el('svg', { width: W, height: H });
    for (let i = 0; i < 46; i++) {
      const x = (i * 0.618034 % 1) * W, y = (i * 0.414214 % 1) * H * 0.62, opacity = 0.35 + (i % 4) * 0.12;
      if (i % 5) stars.append(el('circle', { cx: x, cy: y, r: 0.9, fill: '#fff', opacity }));
      else timing(sprite(sky, 'estrella', x, y, 6, 6, el('circle', { r: 1.7, fill: '#fff' })), 3 + i % 4, i);
    }
    sky.prepend(stars);
    if (!raining) { const n = document.createElement('i'); n.className = 'fugac'; sky.append(n); timing(n, 24); }
    const p = moonPhase(c.now), r = small ? 25 : 38, cx = 0, cy = 0;
    // Part il·luminada: mig cercle i un terminador el·líptic.
    const k = Math.cos(2 * Math.PI * p), wax = p < 0.5;
    sprite(sky, '', W * 0.83, H * (small ? 0.3 : 0.27), r * 2 + 4, r * 2 + 4, el('circle', { r, fill: '#ffffff', opacity: 0.1 }), el('path', { d: `M${cx} ${cy - r}A${r} ${r} 0 0 ${wax ? 1 : 0} ${cx} ${cy + r}A${Math.abs(k) * r} ${r} 0 0 ${(k > 0) === wax ? 0 : 1} ${cx} ${cy - r}Z`, fill: '#f3eccf' }));
  }

  const cloudy = raining || (c.skyRatio !== null && c.skyRatio < 0.75);
  if (cloudy) {
    // Es gronxen a la dreta i no travessen el cel, perquè no tapin mai la temperatura.
    const spots = small ? [[0.74, 0.14, 1.1, 0.75], [0.99, 0.38, 1, 0.6], [0.36, 0.11, 0.7, 0.45]] : [[0.7, 0.34, 1.3, 0.75], [0.93, 0.5, 1, 0.6], [0.5, 0.6, 0.8, 0.45]];
    for (const [i, [x, y, s, opacity]] of spots.entries()) {
      const u = (small ? 42 : 74) * s;
      const n = sprite(layer(i % 2 ? 'nuvol lent' : 'nuvol'), 'coto', W * x, H * y, u * 3.4, u * 2.4,
        el('path', { d: `M${-u * 1.5} ${u * 0.5}a${u * 0.5} ${u * 0.5} 0 0 1 ${u * 0.4} ${-u * 0.75}a${u * 0.8} ${u * 0.8} 0 0 1 ${u * 1.5} ${-u * 0.15}a${u * 0.55} ${u * 0.55} 0 0 1 ${u * 0.8} ${u * 0.9}Z`, fill: '#e8eff5', opacity }));
      timing(n, Math.max(9, 24 - wind * 0.5) + i * 5, i * 11);
    }
  }

  // Montseny al fons, turons i plana del Vallès al davant.
  const X = (v) => (v * W).toFixed(1), Y = (v) => (H - base - v).toFixed(1);
  const far = dark ? '#1c3252' : '#3f749c', mid = dark ? '#12304a' : '#2b6470', near = dark ? '#0d2636' : '#1c4d4a', field = dark ? '#091c28' : '#123a3a';
  const land = (cls, up, path) => {
    const height = up + base;
    const n = el('svg', { width: W, height, viewBox: `0 ${H - height} ${W} ${height}` });
    n.style.top = `${H - height}px`; n.append(path);
    const l = layer(cls); l.append(n);
    return l;
  };
  land('lluny', 185, el('path', { d: `M0 ${H}V${Y(92)}C${X(0.12)} ${Y(100)} ${X(0.22)} ${Y(112)} ${X(0.34)} ${Y(104)}S${X(0.5)} ${Y(128)} ${X(0.58)} ${Y(152)}C${X(0.62)} ${Y(166)} ${X(0.64)} ${Y(178)} ${X(0.675)} ${Y(180)}C${X(0.7)} ${Y(172)} ${X(0.72)} ${Y(158)} ${X(0.755)} ${Y(164)}C${X(0.785)} ${Y(172)} ${X(0.8)} ${Y(160)} ${X(0.85)} ${Y(136)}S${X(0.95)} ${Y(112)} ${W} ${Y(116)}V${H}Z`, fill: far }));
  land('mig', 120, el('path', { d: `M0 ${H}V${Y(104)}C${X(0.1)} ${Y(116)} ${X(0.2)} ${Y(82)} ${X(0.34)} ${Y(76)}S${X(0.62)} ${Y(104)} ${X(0.78)} ${Y(86)}S${X(0.94)} ${Y(84)} ${W} ${Y(94)}V${H}Z`, fill: mid }));
  land('prop', 72, el('path', { d: `M0 ${H}V${Y(54)}C${X(0.18)} ${Y(66)} ${X(0.34)} ${Y(36)} ${X(0.54)} ${Y(48)}S${X(0.86)} ${Y(70)} ${W} ${Y(48)}V${H}Z`, fill: near }));
  const front = land('camp', 32, el('path', { d: `M0 ${H}V${Y(18)}C${X(0.3)} ${Y(30)} ${X(0.6)} ${Y(10)} ${W} ${Y(26)}V${H}Z`, fill: field }));

  // L'estació. Les cassoletes giren segons el vent que fa.
  const sx = W * (small ? 0.86 : 0.8), sy = H - base - 34, u = small ? 0.85 : 1.1;
  const white = { fill: '#f4f7f9', stroke: '#f4f7f9', 'stroke-width': 3, 'stroke-linecap': 'round' };
  const mast = el('g', { ...white, transform: `scale(${u})` });
  mast.append(el('path', { d: 'M0 10V-74M-26 -52H24', fill: 'none' }), el('path', { d: 'M-34 -66h16l-3 14h-10Z', stroke: 'none' }), el('path', { d: 'M15 -52h18M15 -46h18M15 -40h18M15 -34h18', 'stroke-width': 4 }));
  sprite(front, '', sx, sy, 100 * u, 200 * u, mast);
  // Dos braços en angle recte: quan un es veu de cantó, l'altre es veu sencer.
  const turn = Math.max(0.5, 5 / Math.sqrt(wind || 1));
  for (const phase of wind ? [0, 0.25] : [0]) {
    const cups = el('g', { ...white, transform: `scale(${u})` });
    cups.append(el('path', { d: 'M-15 0H15', fill: 'none' }), el('circle', { cx: -17, r: 4, stroke: 'none' }), el('circle', { cx: 17, r: 4, stroke: 'none' }), el('circle', { r: 3, stroke: 'none' }));
    const vane = sprite(front, wind ? 'gira' : '', sx, sy - 75 * u, 48 * u, 14 * u, cups);
    if (wind) timing(vane, turn, turn * phase);
  }

  if (raining) {
    const heavy = Math.min(1, c.cur.rate / 12);
    const slope = document.createElement('div');
    slope.className = 'pluja'; slope.style.transform = `skewX(${-Math.min(20, 4 + wind * 0.5)}deg)`;
    for (const [cls, size, count, length, width] of [['fons', 200, 9 + heavy * 12, 11, 1], ['davant', 300, 7 + heavy * 13, 22, 1.7]]) {
      const n = document.createElement('i');
      n.className = cls; n.style.backgroundImage = dropTile(size, Math.round(count), length, width, size / 700);
      slope.append(n);
    }
    box.append(slope);
  }
}
