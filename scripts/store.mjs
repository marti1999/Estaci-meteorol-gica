// Lectures originals, un CSV per dia a data/raw. Serveixen per refer els càlculs sense tornar-les a demanar.
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';

import { toCsv, fromCsv } from '../site/js/readings.js';

export async function listDays(dir) {
  await mkdir(dir, { recursive: true });
  return (await readdir(dir)).filter((f) => /^\d{4}-\d\d-\d\d\.csv$/.test(f)).map((f) => f.slice(0, 10)).sort();
}
export const saveDay = (dir, d, points) => writeFile(new URL(`${d}.csv`, dir), toCsv(points));
export const loadDay = async (dir, d) => fromCsv(d, await readFile(new URL(`${d}.csv`, dir), 'utf8'));
