// Descarrega les dades i escriu site/data/weather.json. S'executa a GitHub Actions.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { createClient, toCurrent, toPoint, toDaily } from './wu.mjs';
import { fetchForecast, fetchNormals } from './openmeteo.mjs';
import { demoData } from './demo.mjs';
import { addDays, localParts } from '../site/js/meteo.js';

const root = new URL('../', import.meta.url);
const compact = (d) => d.replaceAll('-', '');
const readJson = async (path, fallback) => {
  try { return JSON.parse(await readFile(new URL(path, root), 'utf8')); } catch (e) { if (e.code === 'ENOENT') return fallback; throw e; }
};

export function mergeDaily(existing, incoming, today) {
  const map = new Map(existing.map((d) => [d.d, d]));
  for (const d of incoming) if (d.d < today && (d.tmax !== null || d.rain !== null)) map.set(d.d, d);
  return [...map.values()].sort((a, b) => (a.d < b.d ? -1 : 1));
}

/** Recupera tot l'historial, de 31 en 31 dies, fins a trobar un any sense dades. */
export async function backfill(get, today, maxChunks = 180) {
  let end = addDays(today, -1), empty = 0;
  let found = [];
  for (let i = 0; i < maxChunks && empty < 12; i++) {
    const start = addDays(end, -30);
    const obs = await get('history/daily', { startDate: compact(start), endDate: compact(end) });
    if (obs.length) { found = found.concat(obs.map(toDaily)); empty = 0; } else empty++;
    end = addDays(start, -1);
  }
  return found;
}

async function main() {
  const config = await readJson('config.json');
  const now = Date.now();
  const { date: today } = localParts(now, config.tz);
  const station = { id: config.stationId, place: config.place, lat: config.lat, lon: config.lon, elevation: config.elevation, tz: config.tz };
  const key = process.env.WU_API_KEY;
  let out;

  if (process.argv.includes('--demo') || !key) {
    console.log('Sense WU_API_KEY: es generen dades d’exemple.');
    out = demoData(config, now);
  } else {
    const get = createClient({ key, stationId: config.stationId });
    const current = toCurrent((await get('observations/current'))[0]);
    const yesterday = addDays(today, -1);
    const points = [...await get('history/all', { date: compact(yesterday) }), ...await get('observations/all/1day')]
      .map(toPoint).filter((p) => p.d === today || p.d === yesterday);
    const unique = [...new Map(points.map((p) => [`${p.d} ${p.m}`, p])).values()].sort((a, b) => (a.d === b.d ? a.m - b.m : a.d < b.d ? -1 : 1));

    const archive = await readJson('data/daily.json', null);
    // Si l'última lectura guardada és vella (web aturada una temporada), torna a demanar-ho tot.
    const recent = archive?.length && archive.at(-1).d >= addDays(today, -25);
    const incoming = recent
      ? (await get('history/daily', { startDate: compact(addDays(today, -28)), endDate: compact(yesterday) })).map(toDaily)
      : await backfill(get, today);
    const daily = mergeDaily(archive ?? [], incoming, today);
    await mkdir(new URL('data/', root), { recursive: true });
    if (daily.length) await writeFile(new URL('data/daily.json', root), `[\n${daily.map((d) => JSON.stringify(d)).join(',\n')}\n]\n`);

    let normals = await readJson('data/normals.json', null);
    if (!normals) {
      try {
        normals = await fetchNormals(config);
        await writeFile(new URL('data/normals.json', root), `${JSON.stringify(normals)}\n`);
      } catch (e) { console.warn(`Sense clima de referència: ${e.message}`); }
    }
    let forecast = null;
    try { forecast = await fetchForecast(config); } catch (e) { console.warn(`Sense previsió: ${e.message}`); }

    out = { demo: false, generatedAt: now, current, points: unique, daily, normals, forecast };
  }
  await mkdir(new URL('site/data/', root), { recursive: true });
  await writeFile(new URL('site/data/weather.json', root), JSON.stringify({ station, ...out }));
  console.log(`Fet: ${out.points.length} punts, ${out.daily.length} dies d’historial.`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
