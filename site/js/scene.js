// Paisatge de la capçalera: el cel segueix l'hora, el sol i la pluja reals.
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

export function drawScene(svg, c) {
  const W = svg.clientWidth || 1200, H = svg.clientHeight || 560;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const raining = !c.stale && c.cur.rate > 0;
  const name = skyName(c.sun.altitude, c.skyRatio, raining);
  const [top, low] = SKIES[name];
  const dark = name === 'night' || name === 'twilight';
  svg.replaceChildren();
  const defs = el('defs');
  const g = el('linearGradient', { id: 'sky', x1: 0, y1: 0, x2: 0, y2: 1 });
  g.append(el('stop', { offset: 0.25, 'stop-color': top }), el('stop', { offset: 0.92, 'stop-color': low }));
  defs.append(g);
  svg.append(defs, el('rect', { width: W, height: H, fill: 'url(#sky)' }));

  // El sol recorre l'arc de la sortida (esquerra) a la posta (dreta).
  const f = (c.now - c.times.sunrise) / (c.times.sunset - c.times.sunrise);
  const right = W < 700 ? W * 0.44 : W * 0.4;
  const horizon = H - 105;
  if (f > -0.03 && f < 1.03) {
    const cx = right + (W * 0.94 - right) * f;
    const cy = horizon - Math.sin(Math.PI * Math.max(0, Math.min(1, f))) * (W < 700 ? H * 0.3 : H * 0.52);
    if (name !== 'grey') {
      const r = W < 700 ? 30 : 46;
      svg.append(el('circle', { cx, cy, r: r * 1.9, fill: '#ffe39a', opacity: 0.18 }), el('circle', { cx, cy, r: r * 1.4, fill: '#ffe39a', opacity: 0.25 }), el('circle', { cx, cy, r, fill: '#ffd35c' }));
    }
  } else {
    for (let i = 0; i < 46; i++) svg.append(el('circle', { cx: (i * 0.618034 % 1) * W, cy: (i * 0.414214 % 1) * H * 0.62, r: i % 5 ? 0.9 : 1.6, fill: '#fff', opacity: 0.35 + (i % 4) * 0.12 }));
    const p = moonPhase(c.now), r = W < 700 ? 25 : 38, cx = W * 0.83, cy = H * (W < 700 ? 0.3 : 0.27);
    // Part il·luminada: mig cercle i un terminador el·líptic.
    const k = Math.cos(2 * Math.PI * p), wax = p < 0.5;
    svg.append(el('circle', { cx, cy, r, fill: '#ffffff', opacity: 0.1 }));
    svg.append(el('path', { d: `M${cx} ${cy - r}A${r} ${r} 0 0 ${wax ? 1 : 0} ${cx} ${cy + r}A${Math.abs(k) * r} ${r} 0 0 ${(k > 0) === wax ? 0 : 1} ${cx} ${cy - r}Z`, fill: '#f3eccf' }));
  }

  const cloudy = raining || (c.skyRatio !== null && c.skyRatio < 0.75);
  if (cloudy) {
    for (const [x, y, s, o] of [[0.7, 0.34, 1.3, 0.75], [0.93, 0.5, 1, 0.6], [0.5, 0.6, 0.8, 0.45]]) {
      const u = (W < 700 ? 42 : 74) * s, X = W * x, Y = H * y;
      svg.append(el('path', { d: `M${X - u * 1.5} ${Y}a${u * 0.5} ${u * 0.5} 0 0 1 ${u * 0.4} ${-u * 0.75}a${u * 0.8} ${u * 0.8} 0 0 1 ${u * 1.5} ${-u * 0.15}a${u * 0.55} ${u * 0.55} 0 0 1 ${u * 0.8} ${u * 0.9}Z`, fill: '#e8eff5', opacity: o }));
    }
  }
  if (raining) for (let i = 0; i < 60; i++) { const x = (i * 0.618034 % 1) * W, y = H * 0.2 + (i * 0.414214 % 1) * H * 0.6; svg.append(el('path', { d: `M${x} ${y}l-5 18`, stroke: '#dcebf7', 'stroke-width': 1.6, opacity: 0.55 })); }

  // Montseny al fons, turons i plana del Vallès al davant.
  const X = (v) => (v * W).toFixed(1), Y = (v) => (H - v).toFixed(1);
  const far = dark ? '#1c3252' : '#3f749c', mid = dark ? '#12304a' : '#2b6470', near = dark ? '#0d2636' : '#1c4d4a', field = dark ? '#091c28' : '#123a3a';
  svg.append(el('path', { d: `M0 ${H}V${Y(92)}C${X(0.12)} ${Y(100)} ${X(0.22)} ${Y(112)} ${X(0.34)} ${Y(104)}S${X(0.5)} ${Y(128)} ${X(0.58)} ${Y(152)}C${X(0.62)} ${Y(166)} ${X(0.64)} ${Y(178)} ${X(0.675)} ${Y(180)}C${X(0.7)} ${Y(172)} ${X(0.72)} ${Y(158)} ${X(0.755)} ${Y(164)}C${X(0.785)} ${Y(172)} ${X(0.8)} ${Y(160)} ${X(0.85)} ${Y(136)}S${X(0.95)} ${Y(112)} ${W} ${Y(116)}V${H}Z`, fill: far }));
  svg.append(el('path', { d: `M0 ${H}V${Y(104)}C${X(0.1)} ${Y(116)} ${X(0.2)} ${Y(82)} ${X(0.34)} ${Y(76)}S${X(0.62)} ${Y(104)} ${X(0.78)} ${Y(86)}S${X(0.94)} ${Y(84)} ${W} ${Y(94)}V${H}Z`, fill: mid }));
  svg.append(el('path', { d: `M0 ${H}V${Y(54)}C${X(0.18)} ${Y(66)} ${X(0.34)} ${Y(36)} ${X(0.54)} ${Y(48)}S${X(0.86)} ${Y(70)} ${W} ${Y(48)}V${H}Z`, fill: near }));
  svg.append(el('path', { d: `M0 ${H}V${Y(18)}C${X(0.3)} ${Y(30)} ${X(0.6)} ${Y(10)} ${W} ${Y(26)}V${H}Z`, fill: field }));

  // L'estació, amb els tres pals de cassoletes.
  const sx = W * (W < 700 ? 0.86 : 0.8), sy = H - 34, u = W < 700 ? 0.85 : 1.1;
  const m = el('g', { transform: `translate(${sx} ${sy}) scale(${u})`, fill: '#f4f7f9', stroke: '#f4f7f9', 'stroke-width': 3, 'stroke-linecap': 'round' });
  m.append(el('path', { d: 'M0 10V-74M-26 -52H24M0 -74H-16M0 -74L9 -80M0 -74L12 -68', fill: 'none' }), el('circle', { cx: -18, cy: -74, r: 4, stroke: 'none' }), el('circle', { cx: 10, cy: -81, r: 4, stroke: 'none' }), el('circle', { cx: 13, cy: -67, r: 4, stroke: 'none' }),
    el('path', { d: 'M-34 -66h16l-3 14h-10Z', stroke: 'none' }), el('path', { d: 'M15 -52h18M15 -46h18M15 -40h18M15 -34h18', 'stroke-width': 4 }));
  svg.append(m);
}
