// Converteix les dades en conclusions. Funcions pures: s'executen igual al navegador i als tests.
import {
  isNum, localParts, addDays, daysBetween, sunPosition, sunTimes,
  absHumidity, soundSpeed, boilingPoint, windName, windForce, summarize, nearest, moonPhase, moonName,
} from './meteo.js';
import { onDay, onWeekday, until, num, deg, clock, dayMonth, dayFull, ofMonth, plural, capital, duration } from './format.js';
import { LOW_SUN, expectedSun, slotOf } from './shade.js';
import { T, lang } from './i18n.js';

const WET = 1; // mm: a partir d'aquí un dia compta com a dia de pluja
const STALE_MIN = 90;
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;

export function buildContext(data, nowMs) {
  const { station: st } = data;
  const { date, minute } = localParts(nowMs, st.tz);
  const today = data.points.filter((p) => p.d === date);
  const yesterday = data.points.filter((p) => p.d === addDays(date, -1));
  const cur = data.current ?? {};
  const ageMin = isNum(cur.epoch) ? (nowMs - cur.epoch * 1000) / 6e4 : Infinity;
  const daily = data.daily.filter((d) => d.d < date);
  const sun = sunPosition(nowMs, st.lat, st.lon);
  // Cel estimat amb el sensor de sol. Amb el sol baix o a les hores que el sensor té ombra, poc sol no vol dir núvols: no es diu res.
  const at = isNum(cur.epoch) ? cur.epoch * 1000 : nowMs, high = sunPosition(at, st.lat, st.lon).altitude;
  const part = high > LOW_SUN && isNum(cur.solar) ? cur.solar / expectedSun(high) : null;
  const lit = !data.lit || data.lit.includes(slotOf(at));
  const ratio = isNum(part) && (lit || part > 0.85) ? part : null;
  return {
    st, now: nowMs, date, minute, today, yesterday, cur, daily, ageMin, stale: ageMin > STALE_MIN,
    sum: summarize(today), ySum: summarize(yesterday), sun, skyRatio: ratio, lit: data.lit, dim: isNum(part) && !lit && part < 0.6,
    times: sunTimes(date, st.lat, st.lon), normals: data.normals, forecast: data.forecast,
  };
}

const normalFor = (c, date) => {
  if (!c.normals?.days) return null;
  return c.normals.days[date.slice(5)] ?? null;
};

export function pressureTrend(c) {
  // Tendència de 3 h, fent servir ahir si cal passar la mitjanit.
  if (!isNum(c.cur.press) || c.stale) return null;
  const at = c.minute - 180;
  const past = at >= 0 ? nearest(c.today, at, 25) : nearest(c.yesterday, at + 1440, 25);
  return isNum(past?.press) ? c.cur.press - past.press : null;
}

export function dryStreak(c) {
  if ((c.sum.rain ?? 0) >= WET) return 0;
  let n = 0;
  let expected = addDays(c.date, -1);
  for (let i = c.daily.length - 1; i >= 0; i--) {
    const d = c.daily[i];
    if (d.d !== expected || !isNum(d.rain)) return { days: n, open: true };
    if (d.rain >= WET) return { days: n, open: false, last: d };
    n++; expected = addDays(expected, -1);
  }
  return { days: n, open: true };
}

const nextHours = (c, hours) => (c.forecast?.hourly ?? []).filter((h) => {
  const off = daysBetween(c.date, h.d) * 1440 + h.m - c.minute;
  return off > -60 && off <= hours * 60;
});
export const nextRain = (c, hours = 24) => nextHours(c, hours).find((h) => h.rain >= 0.2 && h.prob >= 50) ?? null;

export function feeling(t) {
  if (t < 0) return T`glaçat`; if (t < 6) return T`molt fred`; if (t < 12) return T`fred`;
  if (t < 17) return T`fresc`; if (t < 23) return T`agradable`; if (t < 28) return T`càlid`;
  if (t < 33) return T`calorós`; return T`molt calorós`;
}
/** Com `feeling`, en femení: «tarda freda». */
function feelingFem(t) {
  if (t < 0) return T`glaçada`; if (t < 6) return T`molt freda`; if (t < 12) return T`freda`;
  if (t < 17) return T`fresca`; if (t < 23) return T`agradable`; if (t < 28) return T`càlida`;
  if (t < 33) return T`calorosa`; return T`molt calorosa`;
}
const partOfDay = (m) => (m < 360 ? T`matinada` : m < 780 ? T`matí` : m < 1200 ? (lang === 'en' && m >= 1080 ? 'evening' : T`tarda`) : T`nit`);

export function headline(c) {
  if (c.stale || !isNum(c.cur.temp)) return T`L’estació fa estona que no envia dades.`;
  const f = isNum(c.cur.feels) ? c.cur.feels : c.cur.temp;
  const he = lang === 'ca' && c.minute >= 360 && c.minute < 780; // «el matí», però «la mañana»
  const base = capital(T`${partOfDay(c.minute)} ${he ? feeling(f) : feelingFem(f)}`);
  if (c.cur.rate > 0) return T`${base} i amb pluja.`;
  const y = nearest(c.yesterday, c.minute);
  if (isNum(y?.temp)) {
    const d = c.cur.temp - y.temp;
    if (Math.abs(d) >= 1) return T`${base}, ${deg(Math.abs(d))} ${d > 0 ? T`més càlid` : T`més fred`} que ahir a aquesta hora.`;
    return T`${base}, gairebé igual que ahir a aquesta hora.`;
  }
  return `${base}.`;
}

/** Conclusions ordenades per importància. */
export function insights(c) {
  const out = [];
  const add = (prio, tone, icon, title, text) => out.push({ prio, tone, icon, title, text });
  const { cur, sum, daily } = c;

  if (c.stale) {
    const h = c.ageMin / 60;
    add(100, 'alert', 'alert', T`L’estació no respon`,
      Number.isFinite(h) ? T`L’última lectura és de fa ${h < 48 ? plural(Math.round(h), T`hora`, T`hores`) : plural(Math.round(h / 24), T`dia`, T`dies`)}. Comprova la connexió Wi‑Fi o les piles.` : T`No hi ha cap lectura recent. Comprova la connexió Wi‑Fi o les piles.`);
  }

  // Pluja
  const nr = nextRain(c);
  if (!c.stale && cur.rate > 0) {
    add(95, 'warn', 'rain', T`Ara plou`, T`Cau a un ritme de ${num(cur.rate)} mm/h i avui ja s’han recollit ${num(cur.rain)} mm.`);
  } else if (nr) {
    const total = nextHours(c, 24).reduce((s, h) => s + (h.rain || 0), 0);
    add(90, 'warn', 'rain', T`Pot ploure ${nr.d === c.date ? T`avui` : T`demà`} cap a les ${num(nr.m / 60, 0)} h`,
      T`La previsió hi dona un ${num(nr.prob, 0)}% de probabilitat, amb uns ${num(total)} mm en les pròximes 24 hores.`);
  }
  const dry = dryStreak(c);
  if (dry && dry.days >= 5) {
    const wetAhead = (c.forecast?.daily ?? []).find((d) => d.d >= c.date && d.rain >= WET && d.prob >= 50);
    add(dry.days >= 15 ? 72 : 48, dry.days >= 15 ? 'warn' : 'info', 'drop',
      T`${dry.open ? T`Almenys ` : ''}${plural(dry.days, T`dia`, T`dies`)} sense ploure`,
      `${dry.last ? T`L’última pluja de debò va ser ${onDay(dayMonth(dry.last.d))}, amb ${num(dry.last.rain)} mm. ` : ''}${wetAhead ? T`La pròxima podria arribar ${wetAhead.d === c.date ? T`avui` : onWeekday(wetAhead.d)}.` : c.forecast?.daily?.length ? T`No se n’espera de significativa aquesta setmana.` : ''}`.trim());
  }

  // Glaçada i calor
  const tonight = (c.forecast?.daily ?? []).find((d) => d.d === (c.minute < 540 ? c.date : addDays(c.date, 1)));
  if (isNum(tonight?.tmin) && tonight.tmin <= 2) {
    add(tonight.tmin <= 0 ? 88 : 76, tonight.tmin <= 0 ? 'alert' : 'warn', 'snow', tonight.tmin <= 0 ? T`Risc de glaçada` : T`Possible gebre`,
      T`La mínima prevista ${c.minute < 540 ? T`d’avui` : T`de demà`} és de ${deg(tonight.tmin)}. A prop de terra pot baixar uns graus més: protegeix les plantes sensibles.`);
  }
  if (!c.stale && cur.feels >= 32) {
    add(89, 'alert', 'sun', T`Calor forta`, T`La sensació és de ${deg(cur.feels)}. Beu aigua sovint i evita l’exercici intens fins que refresqui.`);
  }

  // Vent
  if (sum.gust >= 50) add(85, 'alert', 'wind', T`Ratxes fortes avui`, T`L’estació ha mesurat ${num(sum.gust, 0)} km/h. Recull el que pugui volar del balcó o el jardí.`);

  // Pressió
  const pt = pressureTrend(c);
  if (isNum(pt) && Math.abs(pt) >= 1.5) {
    const strong = Math.abs(pt) >= 3.5;
    add(strong ? 82 : 58, pt < 0 && strong ? 'warn' : 'info', 'gauge',
      pt < 0 ? (strong ? T`La pressió cau de pressa` : T`La pressió va baixant`) : (strong ? T`La pressió puja de pressa` : T`La pressió va pujant`),
      T`${pt < 0 ? T`Ha baixat` : T`Ha pujat`} ${num(Math.abs(pt))} hPa en tres hores. ${pt < 0 ? (strong ? T`Sol anunciar vent o un canvi de temps.` : T`Pot ser senyal que el temps s’embruta.`) : (strong ? T`Sol portar vent, i després temps més estable.` : T`El temps tendeix a estabilitzar-se.`)}`);
  } else if (isNum(pt) && Math.abs(pt) < 1 && cur.press >= 1025) {
    add(44, 'good', 'gauge', T`Anticicló instal·lat`, T`Amb ${num(cur.press, 0)} hPa i gairebé sense canvis en tres hores, el més probable és que el temps segueixi estable.`);
  }

  // Boira o rosada
  if (!c.stale && isNum(cur.dew) && cur.temp - cur.dew < 2 && (cur.wind ?? 0) < 6 && !(cur.rate > 0)) {
    add(66, 'warn', 'fog', T`Aire gairebé saturat`, T`Només hi ha ${deg(cur.temp - cur.dew)} de marge fins al punt de rosada i no fa vent: condicions de boira o rosada.`);
  }

  // Comparació amb el clima
  const yday = daily.at(-1);
  if (yday && yday.d === addDays(c.date, -1) && isNum(yday.tmax) && isNum(yday.tmin)) {
    const n = normalFor(c, yday.d);
    if (n) {
      const a = (yday.tmax + yday.tmin) / 2 - (n.tmax + n.tmin) / 2;
      if (Math.abs(a) >= 2) add(Math.abs(a) >= 5 ? 74 : 60, 'info', 'thermo', T`Ahir, ${deg(Math.abs(a))} ${a > 0 ? T`més càlid` : T`més fred`} del normal`,
        T`Va anar de ${deg(yday.tmin)} a ${deg(yday.tmax)}. En aquestes dates el més habitual és anar de ${deg(n.tmin, 0)} a ${deg(n.tmax, 0)}.`);
    }
  }
  const last30 = daily.filter((d) => d.d >= addDays(c.date, -30) && isNum(d.tmax) && isNum(d.tmin));
  if (last30.length >= 25 && normalFor(c, c.date)) {
    const a = mean(last30.map((d) => (d.tmax + d.tmin) / 2 - (normalFor(c, d.d).tmax + normalFor(c, d.d).tmin) / 2));
    add(Math.abs(a) >= 1.5 ? 56 : 30, 'info', 'chart', Math.abs(a) < 0.5 ? T`Un mes dins la normalitat` : T`Últims 30 dies: ${deg(Math.abs(a))} ${a > 0 ? T`per sobre` : T`per sota`}`,
      Math.abs(a) < 0.5 ? T`La temperatura mitjana dels últims 30 dies és gairebé la que toca.` : T`La mitjana ha estat ${a > 0 ? T`més alta` : T`més baixa`} que la climàtica de 1991–2020.`);
  }

  // Tendència de la setmana
  const f = (c.forecast?.daily ?? []).filter((d) => d.d > c.date && isNum(d.tmax));
  if (f.length >= 4 && isNum(sum.tmax)) {
    const first = c.forecast.daily.find((d) => d.d === c.date);
    const ref = isNum(first?.tmax) ? first.tmax : sum.tmax;
    const ext = f.reduce((a, b) => (Math.abs(b.tmax - ref) > Math.abs(a.tmax - ref) ? b : a));
    const ch = ext.tmax - ref;
    if (Math.abs(ch) >= 4) add(64, 'info', 'thermo', ch > 0 ? T`Ve una pujada de temperatura` : T`Ve una baixada de temperatura`,
      T`${capital(onWeekday(ext.d))} la màxima seria de ${deg(ext.tmax, 0)}, uns ${num(Math.abs(ch), 0)} ${ch > 0 ? T`graus més que avui` : T`graus menys que avui`}.`);
  }

  // Rècords del dia
  if (daily.length >= 30) {
    const m = c.date.slice(5, 7);
    const same = daily.filter((d) => d.d.slice(5, 7) === m && isNum(d.tmax) && isNum(d.tmin));
    if (same.length >= 10) {
      const hi = Math.max(...same.map((d) => d.tmax)), lo = Math.min(...same.map((d) => d.tmin));
      if (sum.tmax > hi) add(86, 'info', 'trophy', T`Rècord de calor ${ofMonth(c.date)}`, T`Els ${deg(sum.tmax)} d’avui superen els ${deg(hi)} que hi havia fins ara a l’estació en aquest mes.`);
      if (sum.tmin < lo) add(86, 'info', 'trophy', T`Rècord de fred ${ofMonth(c.date)}`, T`Els ${deg(sum.tmin)} d’avui queden per sota dels ${deg(lo)} que hi havia fins ara a l’estació en aquest mes.`);
    }
  }

  // Sol
  if (isNum(c.skyRatio)) {
    if (c.skyRatio > 0.75) add(34, 'good', 'sun', T`Cel força net`, T`El sensor rep un ${num(Math.min(100, c.skyRatio * 100), 0)}% del sol que tocaria amb el cel ben serè.`);
    else if (c.skyRatio < 0.3) add(34, 'info', 'cloud', T`Poc sol ara mateix`, T`Només arriba un ${num(c.skyRatio * 100, 0)}% del sol d’un cel serè: hi ha núvols gruixuts.`);
  }
  if (!c.stale && cur.uv >= 6) add(78, 'warn', 'sun', T`Índex UV ${num(cur.uv, 0)}: posa’t crema`, T`La pell es pot cremar en menys de mitja hora. Millor buscar ombra.`);

  if (isNum(sum.tmax) && c.minute > 1020 && sum.tmax - sum.tmin >= 14) {
    add(50, 'info', 'thermo', T`${deg(sum.tmax - sum.tmin)} de diferència en un sol dia`, T`De ${deg(sum.tmin)} a les ${clock(sum.tminAt)} fins a ${deg(sum.tmax)} a les ${clock(sum.tmaxAt)}. Vesteix-te per capes.`);
  }
  return out.sort((a, b) => b.prio - a.prio);
}

/** Cel de nit: la que ve, fins a la una, o la que queda si ja és de matinada. Sense previsió no se'n diu res. */
export function stargazing(c) {
  const at = (ms) => localParts(ms, c.st.tz).minute;
  const dawn = at(c.times.sunrise) - 75, dusk = at(c.times.sunset) + 75; // cel ja prou fosc
  const late = c.minute < dawn;
  const from = late ? c.minute : Math.max(c.minute, dusk), to = late ? dawn : 25 * 60;
  const code = c.forecast?.daily?.find((d) => d.d === c.date)?.code;
  const byCode = isNum(code) ? (code <= 1 ? 15 : code === 2 ? 45 : 90) : null; // si falten els núvols per hores
  const hours = (c.forecast?.hourly ?? []).map((h) => ({ ...h, t: daysBetween(c.date, h.d) * 1440 + h.m, cloud: h.cloud ?? byCode }))
    .filter((h) => h.t > from - 60 && h.t <= to && isNum(h.cloud));
  if (!hours.length) return null;
  const no = late ? T`Ara no` : T`Aquesta nit, no`, so = late ? T`Regular` : T`Aquesta nit, regular`, yes = late ? T`Sí` : T`Aquesta nit, sí`;
  if ((late || c.minute >= dusk) && c.cur.rate > 0) return { level: 0, label: no, why: T`Està plovent.` };
  if (hours.some((h) => h.rain >= 0.2 && h.prob >= 50)) return { level: 0, label: no, why: T`S’espera pluja.` };
  const cloud = mean(hours.map((h) => h.cloud));
  const best = hours.reduce((a, h) => (h.cloud < a.cloud ? h : a));
  if (cloud > 35) {
    if (best.cloud <= 25) return { level: 1, label: so, why: T`Hi haurà núvols i clarianes. El millor moment, cap a les ${best.m / 60} h.` };
    return cloud > 65 ? { level: 0, label: no, why: T`Els núvols taparan el cel.` } : { level: 1, label: so, why: T`Els núvols en taparan una part.` };
  }
  // Prop de la plena la lluna és alta al vespre; quan ja minva, surt més tard i molesta de matinada.
  const p = moonPhase(c.now);
  if (late ? p > 0.42 && p < 0.72 : p > 0.3 && p < 0.62) return { level: 1, label: so, why: T`Cel serè, però la claror de la lluna amaga les estrelles més febles.` };
  return { level: 2, label: yes, why: late ? T`Cel serè i poca lluna.` : T`Cel serè i poca lluna, a partir de les ${clock(dusk)}.` };
}

/** Consells pràctics: què convé fer ara. */
export function activities(c) {
  if (c.stale || !isNum(c.cur.temp) || !isNum(c.cur.hum)) return [];
  const { cur } = c;
  const wind = cur.wind ?? 0;
  const raining = cur.rate > 0;
  const soon = nextRain(c, 5);
  const list = [];
  const add = (icon, name, level, why) => list.push({ icon, name, level, why });
  const rainAt = soon ? T`Pot ploure cap a les ${num(soon.m / 60, 0)} h.` : '';

  const f = cur.feels ?? cur.temp;
  if (raining) add('run', T`Fer esport a fora`, 0, T`Està plovent.`);
  else if (f > 30) add('run', T`Fer esport a fora`, 0, T`Massa calor: millor a primera hora.`);
  else if (f < 0 || wind > 40) add('run', T`Fer esport a fora`, 0, f < 0 ? T`Sensació sota zero.` : T`Fa massa vent.`);
  else if (soon) add('run', T`Fer esport a fora`, 1, rainAt);
  else if (f >= 7 && f <= 22) add('run', T`Fer esport a fora`, 2, T`Sensació de ${deg(f, 0)}, ideal per moure’s.`);
  else add('run', T`Fer esport a fora`, 1, f < 7 ? T`Fa fred: escalfa bé i abriga’t.` : T`Fa calor: porta aigua.`);

  // Dins d'una casa a 21° i 50% el punt de rosada és d'uns 10°: per sota, ventilar asseca.
  const dew = cur.dew ?? 10;
  if (raining && wind > 15) add('window', T`Ventilar la casa`, 0, T`Entraria aigua.`);
  else if (cur.temp > 28) add('window', T`Ventilar la casa`, 0, T`Fora fa massa calor: espera al vespre.`);
  else if (dew < 9) add('window', T`Ventilar la casa`, 2, cur.temp < 12 ? T`L’aire de fora és sec. Amb 10 minuts n’hi ha prou.` : T`L’aire de fora assecarà l’ambient.`);
  else if (dew < 15) add('window', T`Ventilar la casa`, 1, T`Renovarà l’aire, però no en traurà humitat.`);
  else add('window', T`Ventilar la casa`, 0, T`L’aire de fora és molt humit.`);

  const week = c.daily.filter((d) => d.d >= addDays(c.date, -7));
  const fell = week.reduce((s, d) => s + (d.rain ?? 0), 0) + (cur.rain ?? 0);
  const ahead = (c.forecast?.daily ?? []).filter((d) => d.d >= c.date && d.d <= addDays(c.date, 2)).reduce((s, d) => s + (d.prob >= 50 ? d.rain : 0), 0);
  const tAvg = week.filter((d) => isNum(d.tavg)).map((d) => d.tavg);
  if (ahead >= 4) add('can', T`Regar el jardí`, 0, T`S’esperen ${num(ahead, 0)} mm en tres dies: estalvia l’aigua.`);
  else if (fell >= 10) add('can', T`Regar el jardí`, 0, T`Han caigut ${num(fell, 0)} mm en una setmana: la terra ja en té.`);
  else if (cur.temp < 3) add('can', T`Regar el jardí`, 0, T`Fa massa fred: l’aigua es podria glaçar.`);
  else if (tAvg.length && mean(tAvg) < 11) add('can', T`Regar el jardí`, 1, T`Amb fred les plantes beuen poc: només si la terra és seca.`);
  else add('can', T`Regar el jardí`, 2, T`Ha plogut poc i no s’espera aigua. Millor a primera hora o al vespre.`);

  const sky = stargazing(c);
  if (sky) list.push({ icon: 'star', name: T`Mirar les estrelles`, ...sky });
  return list;
}

export function records(c) {
  const days = c.daily;
  if (!days.length) return null;
  const by = (k, dir) => {
    const v = days.filter((d) => isNum(d[k]));
    return v.length ? v.reduce((a, b) => (dir * (b[k] - a[k]) > 0 ? b : a)) : null;
  };
  const out = [];
  const add = (d, label, value) => d && out.push({ label, value, date: dayFull(d.d) });
  const hot = by('tmax', 1), cold = by('tmin', -1), wet = by('rain', 1), gust = by('gust', 1);
  add(hot, T`Dia més calorós`, hot && deg(hot.tmax));
  add(cold, T`Dia més fred`, cold && deg(cold.tmin));
  if (wet?.rain > 0) add(wet, T`Dia més plujós`, `${num(wet.rain)} mm`);
  add(gust, T`Ratxa més forta`, gust && `${num(gust.gust, 0)} km/h`);
  const swing = days.filter((d) => isNum(d.tmax) && isNum(d.tmin));
  if (swing.length) {
    const s = swing.reduce((a, b) => (b.tmax - b.tmin > a.tmax - a.tmin ? b : a));
    add(s, T`Més contrast en un dia`, deg(s.tmax - s.tmin));
  }
  let best = 0, run = 0, end = null, prev = null;
  for (const d of days) {
    const ok = isNum(d.rain) && d.rain < WET;
    run = ok ? (prev && daysBetween(prev, d.d) === 1 ? run + 1 : 1) : 0;
    if (run > best) { best = run; end = d.d; }
    prev = d.d;
  }
  if (best > 1) out.push({ label: T`Ratxa seca més llarga`, value: plural(best, T`dia`, T`dies`), date: until(dayFull(end)) });
  return { since: dayFull(days[0].d), count: days.length, items: out };
}

/** Dades curioses. */
export function curiosities(c) {
  const out = [];
  const add = (value, unit, text) => out.push({ value, unit, text });
  const { cur, sum, st } = c;
  const prevLen = sunTimes(addDays(c.date, -1), st.lat, st.lon).length;
  const diff = Math.round((c.times.length - prevLen) * 60);
  const month30 = c.daily.filter((d) => d.d.slice(0, 7) === c.date.slice(0, 7)).reduce((s, d) => s + (d.rain ?? 0), 0) + (sum.rain ?? 0);

  if (month30 >= 1) add(num(month30 * 100, 0), T`litres`, T`Aigua que ha caigut aquest mes sobre una teulada de 100 m². Omple unes ${num((month30 * 100) / 150, 0)} banyeres.`);
  if (sum.solarKwh >= 0.05) add(num(sum.solarKwh, 1), 'kWh/m²', T`Energia del sol rebuda avui. Un metre quadrat de placa solar en trauria per carregar el mòbil unes ${num((sum.solarKwh * 200) / 15, 0)} vegades.`);
  if (sum.windRun >= 1) add(num(sum.windRun, 0), 'km', T`Distància que ha recorregut avui l’aire que passa per l’estació.`);
  if (isNum(cur.press)) add(num(boilingPoint(cur.press, st.elevation)), '°C', T`Temperatura a què bull ara l’aigua a casa, segons la pressió i l’altitud.`);
  if (isNum(cur.temp)) add(num(soundSpeed(cur.temp), 0), 'km/h', T`Velocitat del so amb la temperatura d’ara. Si veus un llamp, compta 3 segons per quilòmetre.`);
  if (isNum(cur.temp) && isNum(cur.hum)) add(num(absHumidity(cur.temp, cur.hum) * 75 / 1000, 2), T`litres`, T`Aigua en forma de vapor que hi hauria en una sala de 30 m² plena de l’aire de fora.`);
  add(duration(c.times.length), '', T`De claror avui, ${Math.abs(diff) < 2 ? T`pràcticament com ahir` : T`${num(Math.abs(diff), 0)} segons ${diff > 0 ? T`més` : T`menys`} que ahir`}.`);
  add(capital(moonName(moonPhase(c.now))), '', T`Té il·luminat un ${num((1 - Math.cos(2 * Math.PI * moonPhase(c.now))) * 50, 0)}% de la cara que veiem.`);
  return out;
}

/** El sensor té poc sol en una hora que li sol tocar l'ombra, i la previsió no hi veu núvols. */
function inShade(c) {
  if (!c.dim || c.stale) return false;
  const near = (c.forecast?.hourly ?? []).find((h) => h.d === c.date && Math.abs(h.m - c.minute) <= 30);
  return isNum(near?.cloud) && near.cloud <= 35;
}

/** Etiqueta curta per a cada mesura. */
export function verdicts(c) {
  const { cur } = c;
  const pt = pressureTrend(c);
  const pick = (v, steps) => (isNum(v) ? steps.find(([max]) => v < max)[1] : T`Sense lectura`);
  return {
    hum: pick(cur.hum, [[30, T`Aire molt sec`], [45, T`Aire sec`], [70, T`Confortable`], [85, T`Aire humit`], [Infinity, T`Molt humit`]]),
    wind: isNum(cur.wind) ? capital(windForce(cur.wind)) + (cur.wind >= 2 && isNum(cur.dir) ? `, ${windName(cur.dir)}` : '') : T`Sense lectura`,
    rain: !isNum(cur.rain) ? T`Sense lectura` : cur.rate > 0 ? T`Plou a ${num(cur.rate)} mm/h` : cur.rain > 0 ? T`Avui ha plogut` : T`Avui no ha plogut`,
    press: pt === null ? pick(cur.press, [[1009, T`Baixa`], [1018, T`Normal`], [Infinity, T`Alta`]]) : Math.abs(pt) < 1 ? T`Estable` : pt > 0 ? T`Puja ${num(pt)} hPa en 3 h` : T`Baixa ${num(-pt)} hPa en 3 h`,
    uv: inShade(c) ? T`Sensor a l’ombra` : pick(cur.uv, [[3, T`Baix, sense risc`], [6, T`Moderat`], [8, T`Alt`], [11, T`Molt alt`], [Infinity, T`Extrem`]]),
    dew: pick(cur.dew, [[0, T`Ambient molt sec`], [10, T`Ambient sec`], [16, T`Agradable`], [20, T`Una mica xafogós`], [Infinity, T`Xafogor`]]),
  };
}
