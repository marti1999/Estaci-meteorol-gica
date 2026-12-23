// Client de l'API de Weather Underground i conversió al format de la web.
const BASE = 'https://api.weather.com/v2/pws';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const n = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const day = (o) => o.obsTimeLocal.slice(0, 10);

export function createClient({ key, stationId, fetchImpl = fetch, pause = 2100 }) {
  let last = 0;
  const get = async (path, params = {}) => {
    get.count++;
    // Màxim 30 crides per minut.
    const wait = last + pause - Date.now();
    if (wait > 0) await sleep(wait);
    last = Date.now();
    const q = new URLSearchParams({ stationId, format: 'json', units: 'm', numericPrecision: 'decimal', ...params, apiKey: key });
    let res;
    try {
      res = await fetchImpl(`${BASE}/${path}?${q}`, { signal: AbortSignal.timeout(20000) });
    } catch (e) {
      throw new Error(`Weather Underground ${path}: ${e.name}`); // sense l'URL, que porta la clau
    }
    if (res.status === 204) return [];
    if (res.status === 401 || res.status === 403) throw new Error('Weather Underground rebutja la clau. Revisa el secret WU_API_KEY.');
    if (!res.ok) throw new Error(`Weather Underground ${path}: HTTP ${res.status}`);
    const text = await res.text();
    return text ? (JSON.parse(text).observations ?? []) : [];
  };
  get.count = 0;
  return get;
}

export function toCurrent(o) {
  if (!o) return null;
  const m = o.metric ?? {};
  const temp = n(m.temp);
  const feels = temp === null ? null : temp >= 21 ? n(m.heatIndex) ?? temp : n(m.windChill) ?? temp;
  return {
    epoch: o.epoch, temp, feels, hum: n(o.humidity), dew: n(m.dewpt), wind: n(m.windSpeed), gust: n(m.windGust),
    dir: n(o.winddir), press: n(m.pressure), rain: n(m.precipTotal), rate: n(m.precipRate), solar: n(o.solarRadiation), uv: n(o.uv),
  };
}

export function toPoint(o) {
  const m = o.metric ?? {};
  const [h, min] = o.obsTimeLocal.slice(11, 16).split(':').map(Number);
  return {
    d: day(o), m: h * 60 + min, temp: n(m.tempAvg), thi: n(m.tempHigh), tlo: n(m.tempLow), hum: n(o.humidityAvg), dew: n(m.dewptAvg), wind: n(m.windspeedAvg),
    gust: n(m.windgustHigh), dir: n(o.winddirAvg), press: n(m.pressureMax), rain: n(m.precipTotal), rate: n(m.precipRate), solar: n(o.solarRadiationHigh), uv: n(o.uvHigh),
  };
}

/** Punts ordenats i sense repetits d'una resposta. */
export function toPoints(observations) {
  const map = new Map(observations.filter((o) => o?.obsTimeLocal).map(toPoint).map((p) => [`${p.d} ${String(p.m).padStart(4, '0')}`, p]));
  return [...map.keys()].sort().map((k) => map.get(k));
}
