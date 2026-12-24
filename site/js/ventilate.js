// Quan ventilar: compara l'aire de dins amb el de fora, ara i a les pròximes 24 hores. Funcions pures, sense DOM.
// Es calcula al navegador amb les dades privades de dins: el resultat no s'ha de publicar enlloc.
import { isNum, absHumidity, daysBetween } from './meteo.js';
import { num, deg, clock } from './format.js';
import { T } from './i18n.js';

const HOURS = 24;
const WARM_DAY = 26, HOT_IN = 26, MIN_COOL_IN = 22.5; // quan té sentit parlar de refrescar la casa
const COOLER = 2; // graus de diferència perquè obrir refresqui de debò
const MUGGY = 19.5; // punt de rosada a partir del qual l'aire és xafogós
const FADE_MIN = 360; // la diferència entre l'estació i la previsió es va esvaint en 6 hores

const satVapour = (t) => 6.112 * Math.exp((17.62 * t) / (243.12 + t));
export const dewPoint = (t, h) => { const g = Math.log(Math.max(1, h) / 100) + (17.62 * t) / (243.12 + t); return (243.12 * g) / (17.62 - g); };
const humAt = (t, dew) => Math.min(100, (100 * satVapour(dew)) / satVapour(t));
/** Energia de l'aire (kJ/kg), amb la de la humitat. Si a fora n'hi ha menys, obrir guanya l'aire condicionat. */
export function enthalpy(t, h) {
  const e = satVapour(t) * (h / 100), w = (0.622 * e) / (1000 - e);
  return 1.006 * t + w * (2501 + 1.86 * t);
}
const clamp = (v, lim) => Math.max(-lim, Math.min(lim, v));

/** L'hora actual, mesurada, i les següents segons la previsió, ajustada amb el que marca l'estació. */
export function outsideHours(out) {
  const { cur } = out;
  const dewNow = isNum(cur.dew) ? cur.dew : dewPoint(cur.temp, cur.hum);
  const fc = (out.forecast?.hourly ?? []).filter((h) => isNum(h.temp))
    .map((h) => ({ ...h, off: daysBetween(out.date, h.d) * 1440 + h.m - out.minute, dew: isNum(h.hum) ? dewPoint(h.temp, h.hum) : null }));
  const before = fc.filter((h) => h.off <= 0).at(-1), after = fc.find((h) => h.off > 0);
  const gap = (k, now) => {
    if (!before || !after || !isNum(before[k]) || !isNum(after[k])) return 0;
    return clamp(now - before[k] - ((after[k] - before[k]) * -before.off) / (after.off - before.off), 4);
  };
  const dT = gap('temp', cur.temp), dD = gap('dew', dewNow);
  const hours = [{ d: out.date, m: Math.floor(out.minute / 60) * 60, now: true, temp: cur.temp, dew: dewNow, rain: (cur.rate ?? 0) > 0, gust: cur.gust ?? 0 }];
  for (const h of fc) {
    if (h.off <= 0 || hours.length >= HOURS) continue;
    const k = Math.max(0, 1 - h.off / FADE_MIN), temp = h.temp + dT * k;
    hours.push({ d: h.d, m: h.m, temp, dew: Math.min(temp, isNum(h.dew) ? h.dew + dD * k : dewNow), wet: h.rain >= 0.2 && h.prob >= 50, gust: h.gust ?? 0 });
  }
  return hours.map((h) => ({ ...h, hum: humAt(h.temp, h.dew) }));
}

/** Refrescar la casa: 2 = obrir, 1 = depèn, 0 = tancat. */
function rateCool(h, inside) {
  const d = inside.temp - h.temp;
  if (d < 0.5) return [0, 'hot'];
  if (d < COOLER) return [1, 'same'];
  if (enthalpy(h.temp, h.hum) <= enthalpy(inside.temp, inside.hum)) return [2, 'cool'];
  return h.dew > MUGGY ? [0, 'muggy'] : [1, 'damp'];
}
/** Renovar l'aire perdent poca calor i sense entrar humitat. */
function rateRenew(h, inside, lo, hi, warm) {
  const d = inside.temp - h.temp;
  if (warm && d < -1) return [0, 'hot'];
  const gain = absHumidity(h.temp, h.hum) - absHumidity(inside.temp, inside.hum);
  if (inside.hum > 60 && gain > -0.5) return [0, 'wetter'];
  if (d > 8 && hi - lo >= 4 && h.temp <= lo + 0.3 * (hi - lo)) return [0, 'cold'];
  if (gain > 0.5) return [1, 'wetter'];
  if (inside.hum < 35) return [1, 'dry'];
  const day = h.m >= 480 && h.m < 1320;
  if (d < 5 || (day && h.temp >= lo + 0.65 * (hi - lo))) return [2, 'mild'];
  return [1, 'later'];
}

/** Hores seguides amb el mateix nivell que la de la posició `i`. */
function runAt(hours, i) {
  let a = i, b = i;
  while (a > 0 && hours[a - 1].level === hours[i].level) a--;
  while (b < hours.length - 1 && hours[b + 1].level === hours[i].level) b++;
  const part = hours.slice(a, b + 1), t = part.map((h) => h.temp);
  return { now: a === 0, all: part.length === hours.length, open: b === hours.length - 1, from: hours[a], end: (hours[b].m + 60) % 1440, level: hours[i].level, lo: Math.min(...t), hi: Math.max(...t) };
}

export function ventilation(c) {
  const { cur, out } = c;
  if (!cur || c.stale || out.stale || !isNum(cur.temp) || !isNum(cur.hum) || !isNum(out.cur.temp) || !isNum(out.cur.hum)) return null;
  const hours = outsideHours(out), t = hours.map((h) => h.temp);
  const lo = Math.min(...t), hi = Math.max(...t);
  const warm = Math.max(hi, out.sum?.tmax ?? -99) >= WARM_DAY;
  const cool = cur.temp >= HOT_IN || (warm && cur.temp >= MIN_COOL_IN);
  for (const h of hours) {
    [h.level, h.why] = cool ? rateCool(h, cur) : rateRenew(h, cur, lo, hi, warm);
    if (h.rain) [h.level, h.why] = [0, 'rain'];
    else if (h.level === 2 && (h.wet || h.gust > 50)) [h.level, h.why] = [1, h.wet ? 'wet' : 'windy'];
  }
  // El millor moment: per refrescar, el primer que n'hi hagi; per renovar l'aire, el que perd menys calor.
  const good = hours.map((h, i) => i).filter((i) => hours[i].level === 2);
  const bestAt = !good.length ? -1 : cool ? good[0] : good.reduce((a, i) => (Math.abs(cur.temp - hours[i].temp) < Math.abs(cur.temp - hours[a].temp) - 0.1 ? i : a));
  const bad = hours.map((h, i) => i).filter((i) => hours[i].level === 0);
  // Si n'hi ha uns quants de semblants, el primer: avui a la tarda interessa més que demà.
  const side = cool || warm ? 1 : -1, extreme = Math.max(...bad.map((i) => side * hours[i].temp));
  const worstAt = bad.find((i) => side * hours[i].temp >= extreme - 1.5) ?? -1;
  const next = hours.findIndex((h, i) => i > 0 && h.level === 2);
  return {
    cool, warm, hours, inside: cur, level: hours[0].level, why: hours[0].why,
    best: bestAt < 0 ? null : runAt(hours, bestAt), worst: worstAt < 0 ? null : { ...runAt(hours, worstAt), why: hours[worstAt].why },
    next: next < 0 ? null : hours[next], complete: hours.length >= 12, run: runAt(hours, 0), date: out.date,
  };
}

const minutes = (d) => (d >= 15 ? 5 : d >= 8 ? 10 : 15);
const at = (h, date) => (h.d === date ? T`cap a les ${clock(h.m)}` : T`demà cap a les ${clock(h.m)}`);

/** Què convé fer ara mateix. */
export function ventNow(v) {
  const { hours: [h], inside, next, date } = v, d = inside.temp - h.temp, gap = num(Math.abs(d));
  const wait = next ? T`El pròxim moment bo serà ${at(next, date)}.` : '';
  if (v.why === 'rain') return { icon: 'rain', title: T`Espera que pari de ploure`, text: wait || T`Entraria aigua.` };
  if (v.why === 'windy') return { icon: 'wind', title: T`Obre poc: fa molt vent`, text: wait || T`Un corrent fort pot tancar portes de cop.` };
  if (v.cool) {
    if (v.why === 'cool') {
      const until = v.run.open ? T`Aprofita-ho per refrescar parets i mobles.` : T`Torna a tancar cap a les ${clock(v.run.end)}.`;
      return { icon: 'window', title: v.warm ? T`Apaga l’aire condicionat i obre les finestres` : T`Obre les finestres i refresca la casa`, text: T`A fora hi ha ${gap}° menys que a dins. ${until}` };
    }
    if (v.why === 'damp') return { icon: 'drop', title: T`Obre només si no tens l’aire condicionat engegat`, text: `${T`A fora hi ha ${gap}° menys, però entraria humitat i l’aire condicionat l’hauria de treure després.`} ${wait}`.trim() };
    if (v.why === 'muggy') return { icon: 'drop', title: T`Val més no obrir: a fora fa xafogor`, text: wait || T`A fora hi ha ${gap}° menys, però l’aire és massa humit.` };
    const none = v.complete ? T`Les pròximes 24 hores no refrescarà prou: surt més a compte l’aire condicionat.` : '';
    if (v.why === 'same') return { icon: 'thermo', title: T`Obrir ara gairebé no refrescaria`, text: `${T`A dins i a fora hi ha gairebé la mateixa temperatura.`} ${wait || none}`.trim() };
    return { icon: 'sun', title: h.m >= 420 && h.m < 1260 ? T`Tanca finestres i persianes` : T`Val més no obrir`, text: `${d < -0.5 ? T`A fora hi ha ${gap}° més que a dins.` : T`A fora no s’hi està més fresc.`} ${wait || none}`.trim() };
  }
  const less = Math.round((1 - absHumidity(h.temp, h.hum) / absHumidity(inside.temp, inside.hum)) * 100);
  const time = d < 3 ? T`Pots deixar obert tanta estona com vulguis.` : T`Amb ${minutes(d)} minuts n’hi ha prou.`;
  if (v.level === 2) return { icon: 'window', title: T`Ara és bon moment per ventilar`, text: `${time} ${less >= 10 ? T`L’aire de fora porta un ${less} % menys d’aigua: també en traurà humitat.` : T`Renovaràs l’aire perdent poca calor.`}` };
  if (v.why === 'hot') return { icon: 'sun', title: T`Ara no obris: entraria calor`, text: wait || T`A fora hi ha ${gap}° més que a dins.` };
  if (v.why === 'wetter') return { icon: 'drop', title: v.level ? T`Ventila poca estona: entrarà humitat` : T`Ara ventilar no trauria humitat`, text: wait || T`L’aire de fora porta tanta aigua com el de dins, o més.` };
  if (v.why === 'cold') return { icon: 'thermo', title: T`Millor espera: ara és quan es perd més calor`, text: `${T`A fora hi ha ${gap}° menys que a dins.`} ${wait}`.trim() };
  if (v.why === 'dry') return { icon: 'drop', title: T`Ventila poca estona: l’aire de casa ja és sec`, text: T`Amb 5 minuts n’hi ha prou per renovar-lo sense assecar-lo gaire més.` };
  return { icon: 'window', title: next ? T`Pots ventilar, però hi haurà un moment millor` : T`Pots ventilar una estona curta`, text: `${time} ${wait}`.trim() };
}

function when(run, date) {
  if (run.all) return T`Les pròximes 24 hores`;
  if (run.now) return T`Ara, fins a les ${clock(run.end)}`;
  const day = run.from.d === date ? T`Avui` : T`Demà`;
  return run.open ? T`${day}, a partir de les ${clock(run.from.m)}` : T`${day}, de les ${clock(run.from.m)} a les ${clock(run.end)}`;
}
/** Millor i pitjor moment de les pròximes 24 hores. */
export function ventMoments(v) {
  if (!v.complete) return [];
  const { best, worst, inside, cool, date } = v, list = [];
  if (best) {
    list.push({ kind: 'best', name: T`El millor moment`, when: when(best, date),
      text: cool ? T`A fora baixarà fins a ${deg(best.lo, 0)}, i a dins ara hi ha ${deg(inside.temp, 0)}.` : inside.temp - best.hi < 2 ? T`A fora s’arribarà a ${deg(best.hi, 0)}: gairebé no es perd calor.` : T`A fora s’arribarà a ${deg(best.hi, 0)}. És quan es perd menys calor.` });
  } else {
    list.push({ kind: 'best', name: T`El millor moment`, when: T`Cap de prou bo en 24 hores`,
      text: cool ? T`Si vols renovar l’aire, obre 10 minuts a l’hora més fresca.` : T`Si vols renovar l’aire, obre pocs minuts.` });
  }
  if (worst) {
    const loss = best && inside.temp - best.hi >= 2 ? (inside.temp - worst.lo) / (inside.temp - best.hi) : 0;
    const more = Math.round((loss - 1) * 20) * 5;
    list.push({ kind: 'worst', name: T`El pitjor moment`, when: when(worst, date),
      text: worst.why === 'hot' ? T`A fora s’arribarà a ${deg(worst.hi, 0)}.` : worst.why === 'cold' ? (loss >= 2 ? T`A fora baixarà fins a ${deg(worst.lo, 0)}: es perd més del doble de calor.` : more >= 15 ? T`A fora baixarà fins a ${deg(worst.lo, 0)}: es perd un ${more} % més de calor.` : T`A fora baixarà fins a ${deg(worst.lo, 0)}.`)
        : worst.why === 'rain' ? T`Està plovent.` : T`L’aire de fora serà massa humit.` });
  }
  return list;
}
/** Text d'una hora del gràfic. */
export const ventHour = (h) => T`${clock(h.m)}: ${deg(h.temp, 0)} a fora\n${[T`Val més no obrir`, T`Es pot obrir`, T`Bon moment per obrir`][h.level]}`;
