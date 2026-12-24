// Ajust de la pressió mentre la consola de l'estació no la tenia ben calibrada. Els originals de data/raw no es toquen mai.
//
// La pressió relativa de la consola és l'absoluta més una diferència fixa, que algú va canviar tres vegades.
// `add` és el que cal sumar a cada lectura perquè surti com amb l'ajust bo, el del 24-12-2026.
// Calculat amb la pressió al nivell del mar dels models ICON-EU i IFS (Open-Meteo) de tot el període.
import { isNum } from './meteo.js';

// `d` i `m`: primera lectura (dia i minut, hora local) que ja no porta aquest ajust.
export const PRESSURE = [
  { d: '2025-07-09', m: 1190, add: 1.9 },
  { d: '2025-08-24', m: 812, add: 6 },
  { d: '2025-12-21', m: 877, add: 3.7 },
  { d: '2026-12-24', m: 707, add: -8.1 },
];

/** Rep lectures originals i en torna còpies amb la pressió ajustada. No s'ha d'aplicar dues vegades. */
export function calibrate(points) {
  return points.map((p) => {
    const s = isNum(p.press) && PRESSURE.find((x) => p.d < x.d || (p.d === x.d && p.m < x.m));
    return s ? { ...p, press: Math.round((p.press + s.add) * 100) / 100 } : p;
  });
}
