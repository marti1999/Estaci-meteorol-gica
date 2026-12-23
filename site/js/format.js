import { isNum } from './meteo.js';

export const num = (v, digits = 1) => (isNum(v)
  ? (Math.abs(v) < 0.5 * 10 ** -digits ? 0 : v).toLocaleString('ca-ES', { minimumFractionDigits: 0, maximumFractionDigits: digits }).replace('-', '−')
  : '–');
export const deg = (v, digits = 1) => `${num(v, digits)}°`;
export const clock = (minute) => (isNum(minute)
  ? `${Math.floor(minute / 60)}:${String(Math.round(minute % 60)).padStart(2, '0')}` : '–');
export const clockMs = (ms, tz) => new Intl.DateTimeFormat('ca-ES', { timeZone: tz, hour: 'numeric', minute: '2-digit', hourCycle: 'h23' }).format(ms);

const fmt = (date, opts) => new Intl.DateTimeFormat('ca-ES', { timeZone: 'UTC', ...opts }).format(new Date(`${date}T12:00:00Z`));
export const dayMonth = (date) => fmt(date, { day: 'numeric', month: 'long' });
export const dayShort = (date) => fmt(date, { day: 'numeric', month: 'short' });
export const dayFull = (date) => fmt(date, { day: 'numeric', month: 'long', year: 'numeric' });
/** Article davant d'una data: «el 14 de maig», però «l’1 de maig». */
export const article = (prep, text) => (/^(1|11)\s/.test(text) ? `${{ el: '', del: 'de ', al: 'a ' }[prep]}l’${text}` : `${prep} ${text}`);
/** «dimecres, 12 d’agost de 2026». */
export const dayLong = (date) => fmt(date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
export const monthYear = (date) => fmt(date, { month: 'long', year: 'numeric' });
export const monthTick = (date) => `${fmt(date, { month: 'short' })} ${date.slice(2, 4)}`;
export const weekday = (date) => fmt(date, { weekday: 'long' });
export const month = (date) => fmt(date, { month: 'long' });
/** «de gener», «d'abril». */
export const ofMonth = (date) => { const m = month(date); return /^[aeiou]/.test(m) ? `d’${m}` : `de ${m}`; };
export const plural = (n, one, many) => `${num(n, 0)} ${n === 1 ? one : many}`;
export const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);
export const duration = (min) => { const t = Math.round(min); return `${Math.floor(t / 60)} h ${String(t % 60).padStart(2, '0')} min`; };
