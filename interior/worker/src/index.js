// Rep les lectures de la placa, les desa a D1 i les dona a la web.
//   POST /v1/readings  (clau de la placa)   {"sensor":"interior","readings":[[epoch, temp, hum], …]}
//   POST /v1/login     {"password":"…"}     → {"token":"…"}
//   GET  /v1/readings?sensor=interior&since=epoch   (token)
//   GET  /v1/readings?sensor=interior&day=AAAA-MM-DD   → només les lectures d'aquell dia (token)
// Les taules es creen soles: no cal executar cap migració.

const SCHEMA = [
  // Una fila per sensor i instant. L'exterior hi podrà anar més endavant amb un altre nom de sensor.
  `CREATE TABLE IF NOT EXISTS readings (sensor TEXT NOT NULL, t INTEGER NOT NULL, temp REAL, hum REAL, PRIMARY KEY (sensor, t)) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS daily (sensor TEXT NOT NULL, d TEXT NOT NULL, n INTEGER, tmin REAL, tmax REAL, tavg REAL, hmin REAL, hmax REAL, havg REAL, PRIMARY KEY (sensor, d)) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS login_fails (who TEXT NOT NULL, hour INTEGER NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (who, hour)) WITHOUT ROWID`,
];
const SENSOR = /^[a-z0-9-]{1,32}$/;
const FIRST = Date.UTC(2026, 0, 1) / 1000; // abans d'això, el rellotge de la placa no anava a l'hora
const MAX_BATCH = 500;
const MAX_BODY = 32 * 1024;
const MAX_FAILS = 10; // per adreça i hora
const MAX_FAILS_ALL = 300; // entre tothom: així un atac no gasta el límit gratuït d'escriptures
const TOKEN_DAYS = 180;

let ready; // les taules només es comproven un cop per instància
const prepareDb = (db) => (ready ??= db.batch(SCHEMA.map((s) => db.prepare(s))).catch((e) => { ready = undefined; throw e; }));

const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
/** Compara sense revelar, pel temps que triga, quants caràcters encerten. */
async function same(a, b) {
  const [x, y] = await Promise.all([a, b].map((s) => crypto.subtle.digest('SHA-256', enc.encode(s))));
  const p = new Uint8Array(x), q = new Uint8Array(y);
  let diff = 0;
  for (let i = 0; i < p.length; i++) diff |= p[i] ^ q[i];
  return diff === 0;
}
async function sign(env, text) {
  // Canviar la contrasenya invalida tots els tokens que ja s'havien donat.
  const key = await crypto.subtle.importKey('raw', enc.encode(`${env.DEVICE_KEY}\n${env.VIEW_PASSWORD}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(text)));
}
const bearer = (request) => (request.headers.get('Authorization') ?? '').replace(/^Bearer /, '');
async function validToken(env, token, now) {
  const [exp, sig] = token.split('.');
  return /^\d+$/.test(exp) && !!sig && +exp > now && same(sig, await sign(env, exp));
}

const partsFmt = new Map();
/** Data local i diferència amb UTC, en segons. */
function local(t, tz) {
  if (!partsFmt.has(tz)) partsFmt.set(tz, new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }));
  const p = Object.fromEntries(partsFmt.get(tz).formatToParts(t * 1000).map((x) => [x.type, x.value]));
  const d = `${p.year}-${p.month}-${p.day}`;
  return { d, offset: Date.parse(`${d}T${p.hour}:${p.minute}:${p.second}Z`) / 1000 - t };
}
/** Primer segon d'un dia local. També val els dies de canvi d'hora. */
export function dayStart(d, tz) {
  const utc = Date.parse(`${d}T00:00:00Z`) / 1000;
  const first = utc - local(utc, tz).offset;
  return utc - local(first, tz).offset;
}
const nextDay = (d) => new Date(Date.parse(`${d}T12:00:00Z`) + 864e5).toISOString().slice(0, 10);

const between = (v, lo, hi) => typeof v === 'number' && v >= lo && v <= hi;
/** Es queda les lectures possibles; les altres es descarten perquè la placa no les torni a enviar. */
export function validReadings(list, now) {
  const ok = [];
  for (const r of list) {
    if (!Array.isArray(r) || !Number.isInteger(r[0]) || r[0] < FIRST || r[0] > now + 600) continue;
    const temp = between(r[1], -30, 70) ? r[1] : null, hum = between(r[2], 0, 100) ? r[2] : null;
    if (temp !== null || hum !== null) ok.push([r[0], temp, hum]);
  }
  return ok;
}

async function save(request, env, now, reply) {
  if (!(await same(bearer(request), env.DEVICE_KEY))) return reply({ error: 'clau incorrecta' }, 401);
  const text = await request.text();
  if (text.length > MAX_BODY) return reply({ error: 'massa dades' }, 413);
  let body;
  try { body = JSON.parse(text); } catch { return reply({ error: 'JSON incorrecte' }, 400); }
  if (!SENSOR.test(body?.sensor ?? '') || !Array.isArray(body.readings) || body.readings.length > MAX_BATCH) return reply({ error: 'format incorrecte' }, 400);
  const good = validReadings(body.readings, now);
  if (good.length) {
    await prepareDb(env.DB);
    const days = [...new Set(good.map((r) => local(r[0], env.TZ_NAME).d))];
    await env.DB.batch([
      // Si la placa repeteix un enviament perquè no li ha arribat la resposta, no es duplica res.
      env.DB.prepare(`INSERT INTO readings (sensor, t, temp, hum) SELECT ?1, value->>0, value->>1, value->>2 FROM json_each(?2) WHERE true ON CONFLICT DO NOTHING`).bind(body.sensor, JSON.stringify(good)),
      ...days.slice(0, 40).map((d) => env.DB.prepare(`INSERT OR REPLACE INTO daily SELECT ?1, ?2, count(*), min(temp), max(temp), avg(temp), min(hum), max(hum), avg(hum) FROM readings WHERE sensor = ?1 AND t >= ?3 AND t < ?4`)
        .bind(body.sensor, d, dayStart(d, env.TZ_NAME), dayStart(nextDay(d), env.TZ_NAME))),
    ]);
  }
  return reply({ saved: good.length, discarded: body.readings.length - good.length });
}

async function login(request, env, now, reply) {
  let password;
  try { password = JSON.parse((await request.text()).slice(0, 1000)).password; } catch { /* queda sense definir */ }
  if (typeof password !== 'string') return reply({ error: 'format incorrecte' }, 400);
  await prepareDb(env.DB);
  const ip = request.headers.get('CF-Connecting-IP') ?? 'local';
  const who = ip.includes(':') ? ip.split(':').slice(0, 4).join(':') : ip; // una casa té tot un bloc IPv6
  const hour = Math.floor(now / 3600);
  const fails = await env.DB.prepare('SELECT coalesce(sum(n), 0) AS all_n, coalesce(sum(CASE WHEN who = ?1 THEN n END), 0) AS mine FROM login_fails WHERE hour = ?2').bind(who, hour).first();
  if (fails.mine >= MAX_FAILS || fails.all_n >= MAX_FAILS_ALL) return reply({ error: 'massa intents' }, 429);
  if (!(await same(password, env.VIEW_PASSWORD))) {
    await env.DB.batch([
      env.DB.prepare('INSERT INTO login_fails VALUES (?1, ?2, 1) ON CONFLICT DO UPDATE SET n = n + 1').bind(who, hour),
      env.DB.prepare('DELETE FROM login_fails WHERE hour < ?1').bind(hour - 24),
    ]);
    return reply({ error: 'contrasenya incorrecta' }, 401);
  }
  const exp = String(now + TOKEN_DAYS * 86400);
  return reply({ token: `${exp}.${await sign(env, exp)}` });
}

async function read(url, request, env, now, reply) {
  if (env.PUBLIC_READ !== 'si' && !(await validToken(env, bearer(request), now))) return reply({ error: 'cal la contrasenya' }, 401);
  const sensor = url.searchParams.get('sensor') ?? 'interior';
  if (!SENSOR.test(sensor)) return reply({ error: 'sensor incorrecte' }, 400);
  await prepareDb(env.DB);
  // Un dia concret, per quan a la web es trien dates passades.
  const day = url.searchParams.get('day');
  if (day !== null) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day))) return reply({ error: 'dia incorrecte' }, 400);
    const { results } = await env.DB.prepare('SELECT t, temp, hum FROM readings WHERE sensor = ?1 AND t >= ?2 AND t < ?3 ORDER BY t').bind(sensor, dayStart(day, env.TZ_NAME), dayStart(nextDay(day), env.TZ_NAME)).all();
    return reply({ points: results.map((p) => [p.t, p.temp, p.hum]) });
  }
  const today = local(now, env.TZ_NAME).d;
  const yesterday = local(dayStart(today, env.TZ_NAME) - 3600, env.TZ_NAME).d;
  // La web només demana el que li falta: així no es rellegeixen dos dies cada 5 minuts.
  const since = Math.max(dayStart(yesterday, env.TZ_NAME) - 1, Number(url.searchParams.get('since')) || 0);
  const [points, daily, last] = await env.DB.batch([
    env.DB.prepare('SELECT t, temp, hum FROM readings WHERE sensor = ?1 AND t > ?2 ORDER BY t').bind(sensor, since),
    env.DB.prepare('SELECT d, tmin, tmax, tavg, hmin, hmax, havg FROM daily WHERE sensor = ?1 ORDER BY d DESC LIMIT 400').bind(sensor),
    env.DB.prepare('SELECT t, temp, hum FROM readings WHERE sensor = ?1 ORDER BY t DESC LIMIT 1').bind(sensor),
  ]);
  return reply({ now, latest: last.results[0] ?? null, points: points.results.map((p) => [p.t, p.temp, p.hum]), daily: daily.results.reverse() });
}

export default {
  async fetch(request, env) {
    const headers = {
      'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN, Vary: 'Origin', 'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
    };
    const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers });
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: { ...headers, 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Max-Age': '86400' } });
    }
    // Sense claus prou llargues val més no funcionar que quedar obert.
    if ((env.DEVICE_KEY ?? '').length < 20 || (env.VIEW_PASSWORD ?? '').length < 10) return reply({ error: 'DEVICE_KEY ha de tenir 20 caràcters o més, i VIEW_PASSWORD, 10 o més' }, 500);
    const url = new URL(request.url), now = Math.floor(Date.now() / 1000);
    try {
      if (url.pathname === '/v1/readings' && request.method === 'POST') return await save(request, env, now, reply);
      if (url.pathname === '/v1/readings' && request.method === 'GET') return await read(url, request, env, now, reply);
      if (url.pathname === '/v1/login' && request.method === 'POST') return await login(request, env, now, reply);
      return reply({ error: 'no existeix' }, 404);
    } catch (e) {
      console.error(e);
      return reply({ error: 'la base de dades no respon' }, 503);
    }
  },
};
