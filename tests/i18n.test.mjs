import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync, readdirSync } from 'node:fs';
import { literals } from './literals.mjs';
import { T, setLang, missing } from '../site/js/i18n.js';
import * as I from '../site/js/insights.js';
import * as P from '../site/js/period.js';
import * as In from '../site/js/indoor.js';
import * as V from '../site/js/ventilate.js';
import { onDay, since, until, num } from '../site/js/format.js';
import { addDays } from '../site/js/meteo.js';
import { demoData } from '../scripts/demo.mjs';
import es from '../site/js/es.js';
import en from '../site/js/en.js';

const site = new URL('../site/', import.meta.url);
const read = (f) => readFileSync(new URL(f, site), 'utf8');
const html = read('index.html');
const cfg = { lat: 41.59, lon: 2.22, tz: 'Europe/Madrid', elevation: 180, place: 'Lliçà de Vall' };
const NOW = Date.parse('2026-12-23T09:00:00Z');
// Noms propis: iguals en tots els idiomes.
const NAMES = ['Lliçà de Vall', 'UV', 'VEVOR YT60234', 'Weather Underground', 'GitHub Actions', 'GitHub Pages', 'M5Stack ENV III', 'M5Stack NanoC6', 'Cloudflare', 'Open-Meteo', 'ILLIDE13', '(CC BY 4.0).'];

/** Tots els textos que la web ha de poder traduir. */
function keys() {
  const out = new Set(readdirSync(new URL('js/', site)).filter((f) => f.endsWith('.js') && !['es.js', 'en.js', 'i18n.js'].includes(f))
    .flatMap((f) => literals(read(`js/${f}`)).filter((l) => l.tagged).map((l) => l.key)));
  const body = html.replace(/<(script|style|noscript)[\s\S]*?<\/\1>|<(\w+)[^>]* translate="no"[\s\S]*?<\/\2>|<!DOCTYPE[^>]*>/g, '');
  const attrs = [...html.matchAll(/aria-label="([^"]+)"|name="description" content="([^"]+)"/g)].map((m) => m[1] ?? m[2]);
  for (const t of [...attrs, ...body.split(/<[^>]*>/)]) { const k = t.replace(/\s+/g, ' ').trim(); if (/\p{L}/u.test(k) && !NAMES.includes(k)) out.add(k); }
  return out;
}

test('tots els textos tenen traducció, i no en sobra cap', () => {
  const all = keys(), slots = (s) => (s.match(/\{\d+\}/g) ?? []).sort().join();
  assert.ok(all.size > 600, `${all.size} textos`);
  for (const [name, words] of [['es', es], ['en', en]]) {
    assert.deepEqual([...all].filter((k) => !(k in words)), [], `falten a ${name}.js`);
    assert.deepEqual(Object.keys(words).filter((k) => !all.has(k)), [], `sobren a ${name}.js`);
    for (const [k, v] of Object.entries(words)) assert.equal(slots(v), slots(k), `${name}: ${k}`);
  }
});

test('cap text en català s’escapa de la traducció', () => {
  // Una frase amb accents o apòstrof tipogràfic que no passa per T sortiria sempre en català.
  for (const f of ['app', 'charts', 'icons', 'indoor', 'insights', 'meteo', 'period', 'ventilate']) {
    const loose = literals(read(`js/${f}.js`)).filter((l) => !l.tagged && /[àèéíòóúïüç’]/i.test(l.key)).map((l) => l.key);
    assert.deepEqual(loose, [], f);
    // T és la funció de traduir: una variable amb el mateix nom la taparia.
    assert.doesNotMatch(read(`js/${f}.js`), /(?:const|let|,)\s+T\s*(?:=[^=]|,|\))/, f);
  }
});

test('conclusions, consells i curiositats en els tres idiomes', async () => {
  const shift = (day, m) => NOW + day * 864e5 + m * 6e4;
  const seen = {};
  for (const l of ['ca', 'es', 'en']) {
    await setLang(l);
    missing.clear();
    let text = '';
    for (let i = 0; i < 366; i += 3) {
      const now = shift(i, (i * 137) % 1440), d = { station: cfg, ...demoData(cfg, now) };
      if (i % 9 === 0) d.current.rate = 3;
      const c = I.buildContext(d, now), from = addDays(c.date, -1 - (i % 40)), q = P.buildPeriod(c, { from: i % 2 ? from : addDays(from, -20), to: from }, i % 40 ? [] : c.yesterday);
      const inside = In.indoorContext({ latest: { t: now / 1000 - (i % 5 ? 60 : 7200), temp: 14 + (i % 16), hum: 25 + (i % 50) }, points: [], daily: [{ d: c.date, tmin: 18, tmax: 21 }] }, c, now);
      text += JSON.stringify([I.headline(c), I.insights(c), I.activities(c), I.records(c), I.curiosities(c), I.verdicts(c), P.periodName(q), P.periodHeadline(q), P.periodRange(q), P.periodInsights(q), P.periodCuriosities(q), P.dayExtremes(q), In.indoorTip(inside), In.indoorNote(inside)]);
      const vent = V.ventilation(inside);
      if (vent) text += JSON.stringify([V.ventNow(vent), V.ventMoments(vent), vent.hours.map(V.ventHour)]);
    }
    assert.deepEqual([...missing], [], l);
    assert.doesNotMatch(text, /NaN|undefined|Infinity|\{\d\}/);
    seen[l] = text;
  }
  await setLang('ca');
  for (const l of ['es', 'en']) assert.doesNotMatch(seen[l], /\b(amb|avui|ahir|pluja|els|dies|més|són|d’\w+)\b/, l);
  assert.doesNotMatch(seen.en, /\b(que|con|hoy|ayer|lluvia|los|días|para)\b/);
});

test('dates, hores i números de cada idioma', async () => {
  const at = async (l) => { await setLang(l); return [onDay('11 X'), since('9 X'), until('1 X'), num(3.25), T`a les ${'1:05'}`, T`a les ${'11:05'}`]; };
  assert.deepEqual(await at('es'), ['el 11 X', 'desde el 9 X', 'hasta el 1 X', '3,3', 'a la 1:05', 'a las 11:05']);
  assert.deepEqual(await at('en'), ['on 11 X', 'since 9 X', 'until 1 X', '3.3', 'at 1:05', 'at 11:05']);
  assert.deepEqual(await at('ca'), ['l’11 X', 'des del 9 X', 'fins a l’1 X', '3,3', 'a la 1:05', 'a les 11:05']);
});

test('l’idioma surt de l’enllaç, de la tria o del dispositiu, i si no n’hi ha cap, anglès', () => {
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  const pick = (languages, { saved = null, search = '' } = {}) => {
    const page = { lang: 'ca', classList: { add() {}, remove() {} } }, link = {};
    vm.runInNewContext(script, { document: { documentElement: page, querySelector: () => link }, localStorage: { getItem: () => { if (saved === 'error') throw new Error('bloquejat'); return saved; } }, location: { search }, navigator: Array.isArray(languages) ? { languages, language: languages[0] } : { language: languages }, URLSearchParams, setTimeout() {} });
    return page.lang;
  };
  assert.equal(pick(['ca-ES', 'es']), 'ca'); assert.equal(pick(['es-MX']), 'es'); assert.equal(pick(['en-US']), 'en');
  assert.equal(pick(['fr-FR', 'es-ES']), 'es', 'el segon idioma del dispositiu també compta');
  assert.equal(pick(['fr-FR', 'de']), 'en'); assert.equal(pick([]), 'en'); assert.equal(pick(undefined), 'en'); assert.equal(pick('es-ES'), 'es');
  assert.equal(pick(['ca'], { saved: 'en' }), 'en'); assert.equal(pick(['ca'], { saved: 'xx' }), 'ca'); assert.equal(pick(['es'], { saved: 'error' }), 'es');
  assert.equal(pick(['ca'], { saved: 'en', search: '?idioma=es' }), 'es');
});
