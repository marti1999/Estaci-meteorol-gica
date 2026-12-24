// Descarrega les dades i escriu site/data/weather.json. S'executa a GitHub Actions.
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { createClient } from './wu.mjs';
import { fetchNormals } from './openmeteo.mjs';
import { demoData } from './demo.mjs';
import { listDays, saveDay, loadDay } from './store.mjs';
import { planRefresh, runRefresh } from './refresh.mjs';
import { addDays, localParts } from '../site/js/meteo.js';
import { toCurrent, toPoints, assemble } from '../site/js/readings.js';
import { calibrate } from '../site/js/calibrate.js';
import { learnSun } from '../site/js/shade.js';
import { fetchForecast } from '../site/js/forecast.js';

const root = new URL('../', import.meta.url);
const RAW = new URL('data/raw/', root);
// Weather Underground permet 1.500 peticions al dia i 30 per minut. El dia a dia en gasta entre 300 i 450;
// la recuperació de l'historial i la revisió setmanal s'aturen en arribar a 800 en les últimes 24 hores.
const HISTORY_BUDGET = 800;
const PER_RUN = 150;

const compact = (d) => d.replaceAll('-', '');
const readJson = async (path, fallback) => {
  try { return JSON.parse(await readFile(new URL(path, root), 'utf8')); } catch (e) { if (e.code === 'ENOENT') return fallback; throw e; }
};
const writeJson = (path, v) => writeFile(new URL(path, root), `${JSON.stringify(v)}\n`);

/** Busca quins dies tenen dades, de 31 en 31, fins a trobar un any buit. */
export async function discover(get, today, maxChunks = 180) {
  let end = addDays(today, -1), empty = 0;
  const days = [];
  for (let i = 0; i < maxChunks && empty < 12; i++) {
    const start = addDays(end, -30);
    const obs = await get('history/daily', { startDate: compact(start), endDate: compact(end) });
    if (obs.length) { days.push(...obs.map((o) => o.obsTimeLocal.slice(0, 10))); empty = 0; } else empty++;
    end = addDays(start, -1);
  }
  return [...new Set(days)].filter((d) => d < today).sort();
}

/** Peticions que encara es poden dedicar a l'historial. */
export function allowance(usage, now) {
  const used = usage.filter((u) => now - u.t < 864e5).reduce((s, u) => s + u.n, 0);
  return Math.max(0, Math.min(PER_RUN, HISTORY_BUDGET - used));
}

/** Publica les lectures corregides de cada dia complet. La web només descarrega els dies que es miren. */
export async function publishDays(points, today, dir = new URL('site/data/days/', root)) {
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  const by = new Map();
  for (const p of points) if (p.d < today) by.set(p.d, [...(by.get(p.d) ?? []), p]);
  for (const [d, list] of by) await saveDay(dir, d, list);
}

async function main() {
  const config = await readJson('config.json');
  const now = Date.now();
  const { date: today, minute } = localParts(now, config.tz);
  const yesterday = addDays(today, -1);
  const station = { id: config.stationId, place: config.place, lat: config.lat, lon: config.lon, elevation: config.elevation, tz: config.tz };
  const key = process.env.WU_API_KEY;
  let out;

  if (process.argv.includes('--demo') || !key) {
    console.log('Sense WU_API_KEY: es generen dades d’exemple.');
    out = demoData(config, now);
  } else {
    const get = createClient({ key, stationId: config.stationId });
    const current = toCurrent((await get('observations/current'))[0]);
    const todayPts = toPoints(await get('observations/all/1day')).filter((p) => p.d === today);
    const fetchDay = async (d) => toPoints(await get('history/all', { date: compact(d) })).filter((p) => p.d === d);

    const have = new Set(await listDays(RAW));
    const index = await readJson('data/index.json', { days: null, empty: [] });
    const usage = (await readJson('data/usage.json', [])).filter((u) => now - u.t < 864e5);
    let left = allowance(usage, now);
    const before = get.count;
    if (!index.days && left >= 30) index.days = await discover(get, today);

    // Primer els dies més recents: són els que més es miren.
    const last = [...have].sort().at(-1);
    const wanted = new Set(index.days ?? []);
    for (let d = yesterday; last && d > last; d = addDays(d, -1)) wanted.add(d);
    wanted.add(yesterday);
    const missing = [...wanted].filter((d) => !have.has(d) && !index.empty.includes(d)).sort().reverse();
    left -= get.count - before;
    let extra = [];
    let pending = 0;
    for (const d of missing) {
      if (left <= 0) { pending++; continue; }
      left--;
      let pts;
      try { pts = await fetchDay(d); } catch (e) { console.warn(`${d}: ${e.message}`); pending++; if (/clau|429/.test(e.message)) left = 0; continue; }
      // Just passada la mitjanit, el dia d'ahir encara es pot estar completant.
      if (d === yesterday && minute < 20) { extra = pts; continue; }
      if (pts.length) { await saveDay(RAW, d, pts); have.add(d); } else index.empty.push(d);
    }
    // Un cop per setmana, i només si no queda historial per baixar.
    const saved = JSON.stringify(await readJson('data/refresh.json', null));
    const review = pending ? null : planRefresh(JSON.parse(saved), today, minute);
    if (review?.todo.length) {
      const changed = await runRefresh(review, RAW, fetchDay, left);
      for (const d of changed) have.add(d);
      index.empty = index.empty.filter((d) => !have.has(d));
      console.log(`Revisió setmanal: ${changed.length} dies actualitzats, ${review.todo.length} per mirar.`);
    }
    if (review && JSON.stringify(review) !== saved) await writeJson('data/refresh.json', review);

    const spent = get.count - before;
    if (spent) await writeJson('data/usage.json', [...usage, { t: now, n: get.count }]);
    await writeJson('data/index.json', index);

    const all = [];
    for (const d of [...have].sort()) if (d < today) all.push(...await loadDay(RAW, d));
    all.push(...extra, ...todayPts);
    const { current: cur, all: clean, points: recent, daily, corrections: log } = assemble(calibrate(all), current, today, config.tz);

    await publishDays(clean, today);
    const { lit, sky } = learnSun(clean, today, station);
    for (const d of daily) d.sky = sky.get(d.d) ?? null;

    let normals = await readJson('data/normals.json', null);
    if (!normals) {
      try { normals = await fetchNormals(config); await writeJson('data/normals.json', normals); } catch (e) { console.warn(`Sense clima de referència: ${e.message}`); }
    }
    let forecast = null;
    try { forecast = await fetchForecast(config); } catch (e) { console.warn(`Sense previsió: ${e.message}`); }

    out = { demo: false, generatedAt: now, current: cur, points: recent, daily, lit, normals, forecast, corrections: log, pending };
    await writeJson('data/corrections.json', log.filter((e) => e.d < today));
    const by = {};
    for (const e of log) by[e.k] = (by[e.k] ?? 0) + 1;
    console.log(`${get.count} peticions, ${pending} dies pendents. Incidències corregides: ${JSON.stringify(by)}`);
  }
  await mkdir(new URL('site/data/', root), { recursive: true });
  await writeFile(new URL('site/data/weather.json', root), JSON.stringify({ station, liveUrl: config.liveUrl || null, indoorUrl: config.indoorUrl || null, ...out }));
  console.log(`Fet: ${out.points.length} punts, ${out.daily.length} dies d’historial.`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
