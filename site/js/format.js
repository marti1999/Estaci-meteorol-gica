import { isNum } from './meteo.js';
import { lang, locale } from './i18n.js';

export const num = (v, digits = 1) => (isNum(v)
  ? (Math.abs(v) < 0.5 * 10 ** -digits ? 0 : v).toLocaleString(locale, { minimumFractionDigits: 0, maximumFractionDigits: digits }).replace('-', '−')
  : '–');
export const deg = (v, digits = 1) => `${num(v, digits)}°`;
export const clock = (minute) => (isNum(minute)
  ? `${Math.floor(minute / 60)}:${String(Math.round(minute % 60)).padStart(2, '0')}` : '–');
export const clockMs = (ms, tz) => new Intl.DateTimeFormat(locale, { timeZone: tz, hour: 'numeric', minute: '2-digit', hourCycle: 'h23' }).format(ms);

const fmt = (date, opts) => new Intl.DateTimeFormat(locale, { timeZone: 'UTC', ...opts }).format(new Date(`${date}T12:00:00Z`));
export const dayMonth = (date) => fmt(date, { day: 'numeric', month: 'long' });
export const dayShort = (date) => fmt(date, { day: 'numeric', month: 'short' });
export const dayFull = (date) => fmt(date, { day: 'numeric', month: 'long', year: 'numeric' });
const elided = (text) => /^(1|11)\s/.test(text);
/** Una data dins d'una frase: «el 14 de maig», però «l’1 de maig». */
export const onDay = (text) => ({ ca: elided(text) ? `l’${text}` : `el ${text}`, es: `el ${text}`, en: `on ${text}` })[lang];
export const since = (text) => ({ ca: elided(text) ? `des de l’${text}` : `des del ${text}`, es: `desde el ${text}`, en: `since ${text}` })[lang];
export const until = (text) => ({ ca: elided(text) ? `fins a l’${text}` : `fins al ${text}`, es: `hasta el ${text}`, en: `until ${text}` })[lang];
/** «dimecres, 12 d’agost de 2026». */
export const dayLong = (date) => fmt(date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
export const monthYear = (date) => fmt(date, { month: 'long', year: 'numeric' });
export const monthTick = (date) => `${fmt(date, { month: 'short' })} ${date.slice(2, 4)}`;
export const weekday = (date) => fmt(date, { weekday: 'long' });
export const month = (date) => fmt(date, { month: 'long' });
/** «dimarts», «el martes», «on Tuesday». */
export const onWeekday = (date) => ({ ca: '', es: 'el ', en: 'on ' })[lang] + weekday(date);
/** «de gener», «d'abril». En anglès, el mes tot sol. */
export const ofMonth = (date) => { const m = month(date); return lang === 'en' ? m : lang === 'ca' && /^[aeiou]/.test(m) ? `d’${m}` : `de ${m}`; };
export const plural = (n, one, many) => `${num(n, 0)} ${n === 1 ? one : many}`;
export const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);
export const duration = (min) => { const t = Math.round(min); return `${Math.floor(t / 60)} h ${String(t % 60).padStart(2, '0')} min`; };
