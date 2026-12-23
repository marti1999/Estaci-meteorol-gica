// Client de l'API de Weather Underground.
const BASE = 'https://api.weather.com/v2/pws';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
