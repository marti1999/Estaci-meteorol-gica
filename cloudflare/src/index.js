// Dades en directe de l'estació. Guarda la clau de Weather Underground i limita les peticions.
// Una sola instància (Durable Object) respon a tothom: per molta gent que entri a la web,
// Weather Underground rep com a màxim una consulta cada 5 minuts.
import { DurableObject } from 'cloudflare:workers';

const FRESH = 4.5 * 60 * 1000;
const RETRY = 60 * 1000;
const DAILY_CAP = 700; // de les 1.500 peticions diàries gratuïtes

export class Station extends DurableObject {
  #busy = null;

  async read() {
    const s = (await this.ctx.storage.get('state')) ?? {};
    const now = Date.now();
    if (s.body && now - s.at < FRESH) return s.body;
    if (now - (s.triedAt ?? 0) < RETRY) return s.body ?? null;
    this.#busy ??= this.#refresh(s, now).finally(() => { this.#busy = null; });
    return this.#busy;
  }

  async #refresh(s, now) {
    const day = new Date(now).toISOString().slice(0, 10);
    const next = { ...s, triedAt: now, day, used: s.day === day ? s.used : 0 };
    if (next.used + 3 > DAILY_CAP) return s.body ?? null;
    const local = new Intl.DateTimeFormat('en-CA', { timeZone: this.env.TZ_NAME, year: 'numeric', month: '2-digit', day: '2-digit' });
    const yesterday = local.format(now - 864e5).replaceAll('-', '');
    const get = async (path, params = '') => {
      next.used++;
      const base = this.env.UPSTREAM ?? 'https://api.weather.com/v2/pws';
      const res = await fetch(`${base}/${path}?stationId=${this.env.STATION_ID}&format=json&units=m&numericPrecision=decimal${params}&apiKey=${this.env.WU_API_KEY}`);
      if (res.status === 204) return '{"observations":[]}';
      if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
      return (await res.text()) || '{"observations":[]}';
    };
    try {
      const [current, today] = await Promise.all([get('observations/current'), get('observations/all/1day')]);
      // Ahir ja no canvia: es demana un cop al dia, passats uns minuts de la mitjanit.
      let past = next.yesterday;
      if (past?.d !== yesterday || !past.final) {
        const final = local.format(now - 20 * 6e4) === local.format(now);
        past = { d: yesterday, final, text: await get('history/all', `&date=${yesterday}`) };
        next.yesterday = past;
      }
      next.body = `{"at":${now},"current":${unwrap(current)},"today":${unwrap(today)},"yesterday":${unwrap(past.text)}}`;
      next.at = now;
    } catch (e) {
      console.warn(e.message);
    }
    await this.ctx.storage.put('state', next);
    return next.body ?? null;
  }
}

/** {"observations":[…]} → […], sense gastar temps interpretant el JSON. */
function unwrap(text) {
  const a = text.indexOf('['), b = text.lastIndexOf(']');
  return a >= 0 && b > a ? text.slice(a, b + 1) : '[]';
}

export default {
  async fetch(request, env) {
    const headers = { 'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN, Vary: 'Origin', 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=60' };
    if (request.method !== 'GET') return new Response('{"error":"només GET"}', { status: 405, headers });
    if (!env.WU_API_KEY) return new Response('{"error":"falta el secret WU_API_KEY"}', { status: 500, headers });
    const body = await env.STATION.get(env.STATION.idFromName('station')).read();
    if (!body) return new Response('{"error":"Weather Underground no respon"}', { status: 503, headers: { ...headers, 'Cache-Control': 'no-store' } });
    return new Response(body, { headers });
  },
};
