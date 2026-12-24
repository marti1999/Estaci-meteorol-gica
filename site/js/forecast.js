// Previsió d'Open-Meteo (CC BY 4.0).
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function getJson(url, tries = 3) {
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
    hourly: H.time.map((t, i) => ({ d: t.slice(0, 10), m: +t.slice(11, 13) * 60, temp: H.temperature_2m[i], rain: H.precipitation[i] ?? 0, prob: H.precipitation_probability[i] ?? 0, cloud: H.cloud_cover?.[i] ?? null, code: H.weather_code?.[i] ?? null, hum: H.relative_humidity_2m?.[i] ?? null, gust: H.wind_gusts_10m?.[i] ?? null })),
  };
}

export async function fetchForecast({ lat, lon, elevation, tz }, tries) {
  const q = new URLSearchParams({
    latitude: lat, longitude: lon, elevation, timezone: tz, forecast_days: 7,
    daily: 'temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,weather_code,wind_gusts_10m_max',
    hourly: 'temperature_2m,precipitation,precipitation_probability,cloud_cover,weather_code,relative_humidity_2m,wind_gusts_10m',
  });
  return shapeForecast(await getJson(`https://api.open-meteo.com/v1/forecast?${q}`, tries));
}
