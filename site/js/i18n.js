// Idiomes. El text original és el català, escrit al codi mateix; es.js i en.js en tenen les traduccions.
// L'idioma el tria l'script del principi d'index.html, abans de pintar res.
// T`Avui: mínima ${a}, màxima ${b}` busca la clau «Avui: mínima {0}, màxima {1}». Si no hi és, surt en català.
const LOCALES = { ca: 'ca-ES', es: 'es-ES', en: 'en-GB' };
const LOAD = { ca: () => ({ default: {} }), es: () => import('./es.js'), en: () => import('./en.js') };
const page = globalThis.document;

export let lang = 'ca', locale = LOCALES.ca;
let words = {};
/** Claus que no s'han trobat: els tests comproven que no n'hi hagi cap. */
export const missing = new Set();

export async function setLang(next) {
  words = (await LOAD[next]()).default;
  lang = next; locale = LOCALES[next];
}

const find = (key) => {
  if (lang === 'ca') return key;
  if (words[key] === undefined) missing.add(key);
  return words[key] ?? key;
};

export function T(parts, ...values) {
  const text = find(parts.reduce((a, s, i) => `${a}{${i - 1}}${s}`)).replace(/\{(\d+)\}/g, (_, i) => values[i]);
  return text.replace(/\bl[ea]s (?=1(:| h\b))/g, 'la '); // «a la 1:05», no «a les 1:05»
}

/** Tradueix els textos fixos d'index.html. */
export function translatePage(root) {
  const swap = (s) => { const key = s.replace(/\s+/g, ' ').trim(); return /\p{L}/u.test(key) ? s.replace(s.trim(), () => find(key)) : s; };
  const walk = root.createTreeWalker(root.documentElement, 4 /* text */);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) if (!n.parentElement.closest('script, style, noscript, [translate=no]')) n.data = swap(n.data);
  for (const n of root.querySelectorAll('[aria-label]')) n.setAttribute('aria-label', swap(n.getAttribute('aria-label')));
  const about = root.querySelector('meta[name=description]');
  about.content = swap(about.content);
}

if (page) {
  try {
    if (page.documentElement.lang !== 'ca') { await setLang(page.documentElement.lang); translatePage(page); }
  } catch (e) { console.error(e); page.documentElement.lang = 'ca'; } // sense el diccionari, la web surt en català
  page.documentElement.classList.remove('traduint');
}
