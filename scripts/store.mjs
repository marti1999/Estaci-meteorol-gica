// Lectures originals, un CSV per dia a data/raw. Serveixen per refer els càlculs sense tornar-les a demanar.
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';

export const COLS = ['m', 'temp', 'thi', 'tlo', 'hum', 'dew', 'wind', 'gust', 'dir', 'press', 'rain', 'rate', 'solar', 'uv'];
export const toCsv = (points) => `${COLS.join(',')}\n${points.map((p) => COLS.map((c) => p[c] ?? '').join(',')).join('\n')}\n`;
export function fromCsv(d, text) {
  const [head, ...rows] = text.trim().split('\n').map((l) => l.split(','));
  return rows.map((r) => ({ d, ...Object.fromEntries(head.map((c, i) => [c, r[i] === '' || r[i] === undefined ? null : Number(r[i])])) }));
}
export async function listDays(dir) {
  await mkdir(dir, { recursive: true });
  return (await readdir(dir)).filter((f) => /^\d{4}-\d\d-\d\d\.csv$/.test(f)).map((f) => f.slice(0, 10)).sort();
}
export const saveDay = (dir, d, points) => writeFile(new URL(`${d}.csv`, dir), toCsv(points));
export const loadDay = async (dir, d) => fromCsv(d, await readFile(new URL(`${d}.csv`, dir), 'utf8'));
