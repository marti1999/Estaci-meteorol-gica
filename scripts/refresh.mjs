// Revisió setmanal: torna a baixar els últims 30 dies, perquè Weather Underground de vegades els corregeix més tard.
import { listDays, saveDay, loadDay } from './store.mjs';
import { addDays, daysBetween, isNum } from '../site/js/meteo.js';
import { toCsv } from '../site/js/readings.js';

export const EVERY = 7; // dies entre revisions
export const SPAN = 30; // dies complets que es revisen
const START = 180; // minut del dia: abans de les 3 h, ahir encara es podria estar completant
const GIVE_UP = 2; // dies que es prova d'acabar una revisió abans de deixar-la fins a la següent
const KEEP = 0.9; // part de les lectures que ha de conservar la versió nova

/** Dies que toca revisar ara. `state` és data/refresh.json, i pot venir d'una revisió a mitges. */
export function planRefresh(state, today, minute) {
  const age = state?.started ? daysBetween(state.started, today) : Infinity;
  if (age >= EVERY && minute >= START) {
    return { started: today, todo: Array.from({ length: SPAN }, (_, i) => addDays(today, -1 - i)), changed: [], kept: [] };
  }
  if (state?.todo.length && age >= GIVE_UP) return { ...state, todo: [] };
  return state;
}

/** Diu si la versió nova d'un dia pot substituir la desada: no pot ser buida ni perdre gaires lectures de cap mesura. */
export function acceptable(old, fresh) {
  if (!fresh.length) return false;
  const count = (list, k) => list.filter((p) => isNum(p[k])).length;
  const keys = new Set(old.flatMap(Object.keys));
  return [...keys].every((k) => count(fresh, k) >= count(old, k) * KEEP);
}

/**
 * Revisa els dies pendents, com a màxim `left` peticions. Si una petició falla, s'atura i ho continua l'execució següent.
 * Modifica `state` i torna els dies que han canviat.
 */
export async function runRefresh(state, dir, fetchDay, left) {
  const have = new Set(await listDays(dir)), changed = [];
  while (state.todo.length && left-- > 0) {
    const d = state.todo[0];
    let fresh;
    try { fresh = await fetchDay(d); } catch (e) {
      console.warn(`Revisió de ${d}: ${e.message}`);
      state.todo.push(state.todo.shift()); // si és culpa d'aquest dia, que no bloquegi els altres
      break;
    }
    state.todo.shift();
    const old = have.has(d) ? await loadDay(dir, d) : [];
    if (toCsv(fresh) === toCsv(old)) continue;
    if (!acceptable(old, fresh)) { state.kept.push(d); continue; }
    await saveDay(dir, d, fresh);
    changed.push(d);
  }
  state.changed.push(...changed);
  return changed;
}
