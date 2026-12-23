// Previsió i clima de referència (Open-Meteo, CC BY 4.0).
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function getJson(url, tries = 3) {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(60000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (e) {
      if (i >= tries) throw new Error(`Open-Meteo: ${e.cause?.code ?? e.message}`);
      await sleep(5000 * i);
    }
  }
}

export function shapeForecast(j) {
  const D = j.daily, H = j.hourly;
  return {
    daily: D.time.map((d, i) => ({
      d, tmax: D.temperature_2m_max[i], tmin: D.temperature_2m_min[i], rain: D.precipitation_sum[i] ?? 0,
      prob: D.precipitation_probability_max[i] ?? 0, code: D.weather_code[i], gust: D.wind_gusts_10m_max[i],
    })),
    hourly: H.time.map((t, i) => ({ d: t.slice(0, 10), m: +t.slice(11, 13) * 60, temp: H.temperature_2m[i], rain: H.precipitation[i] ?? 0, prob: H.precipitation_probability[i] ?? 0 })),
  };
}

export async function fetchForecast({ lat, lon, elevation, tz }) {
  const q = new URLSearchParams({
    latitude: lat, longitude: lon, elevation, timezone: tz, forecast_days: 7,
    daily: 'temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,weather_code,wind_gusts_10m_max',
    hourly: 'temperature_2m,precipitation,precipitation_probability',
  });
  return shapeForecast(await getJson(`https://api.open-meteo.com/v1/forecast?${q}`));
}

/** Mitjana per a cada dia de l'any, suavitzada amb una finestra de ±7 dies. */
export function computeNormals(rows) {
  const keys = [];
  for (let t = Date.UTC(2000, 0, 1); t < Date.UTC(2001, 0, 1); t += 864e5) keys.push(new Date(t).toISOString().slice(5, 10));
  const acc = Object.fromEntries(keys.map((k) => [k, { max: 0, min: 0, n: 0 }]));
  for (const r of rows) {
    if (r.tmax === null || r.tmin === null) continue;
    const a = acc[r.d.slice(5)];
    a.max += r.tmax; a.min += r.tmin; a.n++;
  }
  const days = {};
  keys.forEach((k, i) => {
    let max = 0, min = 0, c = 0;
    for (let o = -7; o <= 7; o++) { const a = acc[keys[(i + o + 366) % 366]]; max += a.max; min += a.min; c += a.n; }
    if (c) days[k] = { tmax: +(max / c).toFixed(1), tmin: +(min / c).toFixed(1) };
  });
  return { source: 'ERA5 1991–2020 (Open-Meteo)', days };
}

export async function fetchNormals({ lat, lon, elevation, tz }) {
  const rows = [];
  // Tres dècades amb pausa, per no passar el límit per minut del servei gratuït.
  for (const [i, y] of [1991, 2001, 2011].entries()) {
    if (i) await sleep(61000);
    const q = new URLSearchParams({
      latitude: lat, longitude: lon, elevation, timezone: tz, start_date: `${y}-01-01`, end_date: `${y + 9}-12-31`,
      daily: 'temperature_2m_max,temperature_2m_min', models: 'era5_seamless',
    });
    const { daily: D } = await getJson(`https://archive-api.open-meteo.com/v1/archive?${q}`);
    D.time.forEach((d, j) => rows.push({ d, tmax: D.temperature_2m_max[j], tmin: D.temperature_2m_min[j] }));
  }
  return computeNormals(rows);
}
