// Paisatge de la capçalera. Quin cel toca ho decideix sky.js; aquí només es dibuixa.
// Cada part és un element a part perquè les animacions (a styles.css) només moguin o esvaeixin
// coses ja pintades: ho fa la targeta gràfica, sense JavaScript ni tornar a dibuixar.
import { el } from './charts.js';
import { moonPhase } from './meteo.js';
import { skyState } from './sky.js';

// Colors de dalt i de baix del cel: serè, tapat i de tempesta.
const SKIES = {
  night: [['#0a1730', '#243d63'], ['#121b2a', '#333f50'], ['#0b111c', '#26303f']],
  twilight: [['#1f3566', '#c9705a'], ['#2a3347', '#80696f'], ['#1b2231', '#544d5c']],
  low: [['#1d558f', '#e0a56b'], ['#3b4f64', '#a8998c'], ['#25313f', '#6f6b69']],
  day: [['#12589c', '#6fb1dc'], ['#3a5268', '#8397a6'], ['#25323f', '#5b6a78']],
};
const CLOUD = { night: '#5d6e87', twilight: '#c3a3ab', low: '#f0ddcb', day: '#e8eff5' };
const FOG = { night: '#76869a', twilight: '#c2adb1', low: '#d3c4b6', day: '#c9d3da' };
const LAND = {
  bright: ['#3f749c', '#2b6470', '#1c4d4a', '#123a3a'], dull: ['#47687e', '#2c5561', '#1e4547', '#133436'],
  storm: ['#34495a', '#243f49', '#1a3538', '#10282b'], dark: ['#1c3252', '#12304a', '#0d2636', '#091c28'],
};
const WINDY = 12; // km/h a partir dels quals es dibuixen ràfegues
const GUST = [
  'M4 56C60 44 110 62 152 54 196 44 192 6 164 8 136 10 142 56 194 54 236 52 270 44 316 52',
  'M40 72C90 62 130 80 180 71S262 64 296 70', 'M80 88C116 80 150 94 186 87S228 84 244 87',
];

/** Rajola de gotes que es repeteix; la llavor canvia la posició de les gotes. */
function dropTile(size, count, length, width, seed) {
  let d = '';
  for (let i = 1; i <= count; i++) d += `M${((i * 0.618034 + seed) % 1 * size).toFixed(1)} ${((i * 0.754878 + seed) % 1 * (size - length)).toFixed(1)}v${length}`;
  return `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><path d="${d}" stroke="#dcebf7" stroke-width="${width}" stroke-linecap="round"/></svg>`)}")`;
}

/** Rajola de flocs, igual que la de gotes. */
function flakeTile(size, count, radius, seed) {
  let d = '';
  for (let i = 1; i <= count; i++) d += `M${((i * 0.618034 + seed) % 1 * (size - 8) + 4).toFixed(1)} ${((i * 0.754878 + seed) % 1 * (size - 8) + 4).toFixed(1)}h0`;
  return `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><path d="${d}" stroke="#fff" stroke-width="${radius * 2}" stroke-linecap="round"/></svg>`)}")`;
}

export function drawScene(box, c) {
  const W = box.clientWidth || 1200, H = box.clientHeight || 560, small = W < 700;
  const base = small ? 62 : 0; // al mòbil, el terra puja per deixar lloc a la línia de seccions
  const { base: name, cover, rain, storm, fog, snow, wind } = skyState(c);
  const [top, low] = SKIES[name][storm ? 2 : cover === 2 ? 1 : 0];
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

  const piece = (parent, cls) => { const n = document.createElement('i'); n.className = cls; parent.append(n); return n; };

  // El llamp il·lumina el cel per darrere de tot, fluix i cada 9 segons, perquè no molesti la vista.
  if (storm) {
    const sky = layer('astre'), size = small ? 0.8 : 1.2;
    timing(piece(sky, 'llampec'), 9);
    const bolt = sprite(sky, 'llamp', W * (small ? 0.84 : 0.62), H * (small ? 0.47 : 0.5), 90 * size, 200 * size, el('path', { d: 'M8 -96 -20 -20 2 -24 -26 40 0 34 -18 96', transform: `scale(${size})`, fill: 'none', stroke: '#fff6d8', 'stroke-width': 3.5, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
    timing(bolt, 9);
  }

  // El sol recorre l'arc de la sortida (esquerra) a la posta (dreta).
  const f = (c.now - c.times.sunrise) / (c.times.sunset - c.times.sunrise);
  const right = small ? W * 0.78 : W * 0.4;
  const horizon = H - base - 105;
  const sky = layer('astre');
  if (f > -0.03 && f < 1.03) {
    const cx = right + (W * 0.94 - right) * f;
    const cy = horizon - Math.sin(Math.PI * Math.max(0, Math.min(1, f))) * H * (small ? 0.58 : 0.52);
    if (cover < 2) {
      const r = small ? 30 : 46, d = r * 4;
      const halo = sprite(sky, 'halo', cx, cy, d, d, el('circle', { r: r * 1.9, fill: '#ffe39a', opacity: 0.18 }), el('circle', { r: r * 1.4, fill: '#ffe39a', opacity: 0.25 }));
      timing(halo, 7);
      sprite(sky, '', cx, cy, d, d, el('circle', { r, fill: '#ffd35c' }));
    }
  } else if (cover < 2) {
    const stars = el('svg', { width: W, height: H });
    for (let i = 0; i < 46; i++) {
      const x = (i * 0.618034 % 1) * W, y = (i * 0.414214 % 1) * H * 0.62, opacity = 0.35 + (i % 4) * 0.12;
      if (i % 5) stars.append(el('circle', { cx: x, cy: y, r: 0.9, fill: '#fff', opacity }));
      else timing(sprite(sky, 'estrella', x, y, 6, 6, el('circle', { r: 1.7, fill: '#fff' })), 3 + i % 4, i);
    }
    sky.prepend(stars);
    if (!cover) timing(piece(sky, 'fugac'), 24);
    const p = moonPhase(c.now), r = small ? 25 : 38, cx = 0, cy = 0;
    // Part il·luminada: mig cercle i un terminador el·líptic.
    const k = Math.cos(2 * Math.PI * p), wax = p < 0.5;
    sprite(sky, '', W * 0.83, H * (small ? 0.3 : 0.27), r * 2 + 4, r * 2 + 4, el('circle', { r, fill: '#ffffff', opacity: 0.1 }), el('path', { d: `M${cx} ${cy - r}A${r} ${r} 0 0 ${wax ? 1 : 0} ${cx} ${cy + r}A${Math.abs(k) * r} ${r} 0 0 ${(k > 0) === wax ? 0 : 1} ${cx} ${cy - r}Z`, fill: '#f3eccf' }));
  }

  if (cover) {
    // Es gronxen a la dreta i no travessen el cel, perquè no tapin mai la temperatura.
    const spots = small ? [[0.74, 0.14, 1.1, 0.75], [0.99, 0.38, 1, 0.6], [0.36, 0.11, 0.7, 0.45]] : [[0.7, 0.34, 1.3, 0.75], [0.93, 0.5, 1, 0.6], [0.5, 0.6, 0.8, 0.45]];
    if (fog) spots.splice(0); // dins la boira només es veuen, tènues, els núvols de dalt
    if (cover === 2) spots.unshift(...(small ? [[0.95, 0.05, 1.3, 0.4], [0.62, 0.03, 1, 0.35], [0.9, 0.27, 0.9, 0.4]] : [[0.84, 0.16, 1.5, 0.45], [0.55, 0.16, 1.1, 0.4], [0.33, 0.1, 0.9, 0.3]]));
    for (const [i, [x, y, s, opacity]] of spots.entries()) {
      const u = (small ? 42 : 74) * s;
      const n = sprite(layer(i % 2 ? 'nuvol lent' : 'nuvol'), 'coto', W * x, H * y, u * 3.4, u * 2.4,
        el('path', { d: `M${-u * 1.5} ${u * 0.5}a${u * 0.5} ${u * 0.5} 0 0 1 ${u * 0.4} ${-u * 0.75}a${u * 0.8} ${u * 0.8} 0 0 1 ${u * 1.5} ${-u * 0.15}a${u * 0.55} ${u * 0.55} 0 0 1 ${u * 0.8} ${u * 0.9}Z`, fill: storm ? '#77869a' : CLOUD[name], opacity }));
      timing(n, Math.max(9, 24 - wind * 0.5) + i * 5, i * 11);
    }
  }

  // Montseny al fons, turons i plana del Vallès al davant.
  const X = (v) => (v * W).toFixed(1), Y = (v) => (H - base - v).toFixed(1);
  const [far, mid, near, field] = LAND[dark ? 'dark' : storm ? 'storm' : cover === 2 ? 'dull' : 'bright'];
  const land = (cls, up, path) => {
    const height = up + base;
    const n = el('svg', { width: W, height, viewBox: `0 ${H - height} ${W} ${height}` });
    n.style.top = `${H - height}px`; n.append(path);
    const l = layer(cls); l.append(n);
    return l;
  };
  // La boira es posa entre les muntanyes: com més lluny, menys es veuen.
  const mist = (cls, height, opacity, seconds) => {
    if (!fog) return;
    const l = layer(cls);
    for (const [k, dim] of [[0, 1], [1, 0.7]]) {
      const n = piece(l, k ? 'boira tornada' : 'boira');
      n.style.height = `${height}px`; n.style.top = `${H - base - height * (k ? 0.8 : 0.95)}px`; n.style.opacity = opacity * dim;
      n.style.backgroundImage = `radial-gradient(closest-side,${FOG[name]},${FOG[name]}00)`;
      timing(n, seconds * (k ? 1.4 : 1), k * 9);
    }
  };
  land('lluny', 185, el('path', { d: `M0 ${H}V${Y(92)}C${X(0.12)} ${Y(100)} ${X(0.22)} ${Y(112)} ${X(0.34)} ${Y(104)}S${X(0.5)} ${Y(128)} ${X(0.58)} ${Y(152)}C${X(0.62)} ${Y(166)} ${X(0.64)} ${Y(178)} ${X(0.675)} ${Y(180)}C${X(0.7)} ${Y(172)} ${X(0.72)} ${Y(158)} ${X(0.755)} ${Y(164)}C${X(0.785)} ${Y(172)} ${X(0.8)} ${Y(160)} ${X(0.85)} ${Y(136)}S${X(0.95)} ${Y(112)} ${W} ${Y(116)}V${H}Z`, fill: far }));
  mist('lluny', 270, 0.9, 38);
  land('mig', 120, el('path', { d: `M0 ${H}V${Y(104)}C${X(0.1)} ${Y(116)} ${X(0.2)} ${Y(82)} ${X(0.34)} ${Y(76)}S${X(0.62)} ${Y(104)} ${X(0.78)} ${Y(86)}S${X(0.94)} ${Y(84)} ${W} ${Y(94)}V${H}Z`, fill: mid }));
  mist('mig', 190, 0.75, 30);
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

  mist('prop', 120, 0.5, 24);

  // Pluja i neu: rajoles que baixen, inclinades pel vent.
  const fall = (cls, lean, tiles) => {
    const slope = document.createElement('div');
    slope.className = cls; slope.style.transform = `skewX(${-lean}deg)`;
    for (const [part, image] of tiles) piece(slope, part).style.backgroundImage = image;
    box.append(slope);
  };
  if (rain) {
    const heavy = Math.min(1, rain / 12);
    fall('pluja', Math.min(24, 4 + wind * 0.5), [['fons', 200, 9 + heavy * 12, 11, 1], ['davant', 300, 7 + heavy * 13, 22, 1.7]].map(([part, size, count, length, width]) => [part, dropTile(size, Math.round(count), length, width, size / 700)]));
  }
  if (snow) fall('pluja neu', Math.min(35, wind), [['fons', flakeTile(200, 22, 1.4, 0.3)], ['davant', flakeTile(300, 20, 2.5, 0.6)]]);

  // Ràfegues: tres línies juntes que es dibuixen soles, fan un rínxol i s'esborren per darrere.
  if (wind >= WINDY) {
    const l = layer('nuvol'), T = 3 + 96 / wind; // segons: uns 11 amb vent fluix i 5 amb vent molt fort
    for (const [i, [x, y]] of (small ? [[0.42, 0.42], [0.05, 0.55], [0.5, 0.2]] : [[0.5, 0.42], [0.3, 0.6], [0.7, 0.22], [0.08, 0.66]]).entries()) {
      const w = (small ? 210 : 320) * (1 - i * 0.1), pace = T * (1 + i * 0.12), delay = performance.now() / 1000 + pace * i * 0.31;
      const g = el('svg', { class: 'rafega', width: w, height: w * 0.32, viewBox: '0 0 320 102' });
      const fade = el('linearGradient', { id: `rafega${i}`, gradientUnits: 'userSpaceOnUse', x1: 0, x2: 320, y1: 0, y2: 0 });
      for (const [offset, opacity] of [[0, 0], [0.4, 0.8], [0.75, 0.7], [1, 0]]) fade.append(el('stop', { offset, 'stop-color': '#fff', 'stop-opacity': opacity }));
      g.append(fade);
      for (const [k, d] of GUST.entries()) {
        const line = el('path', { d, pathLength: 1, stroke: `url(#rafega${i})`, opacity: 1 - k * 0.18 });
        line.style.animationDuration = `${pace}s`; line.style.animationDelay = `${k * pace * 0.07 - delay}s`;
        g.append(line);
      }
      g.style.left = `${W * x}px`; g.style.top = `${H * y}px`;
      g.style.animationDuration = `${pace}s`; g.style.animationDelay = `${-delay}s`;
      l.append(g);
    }
  }
}
