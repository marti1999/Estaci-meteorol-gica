import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stamp } from '../scripts/stamp.mjs';

test('en publicar, tots els scripts i estils porten la mateixa versió', () => {
  const dir = mkdtempSync(join(tmpdir(), 'web-'));
  try {
    cpSync(new URL('../site', import.meta.url), dir, { recursive: true, filter: (f) => !f.endsWith('/data') });
    const v = stamp(dir);
    const page = readFileSync(join(dir, 'index.html'), 'utf8');
    assert.ok(page.includes(`href="styles.css?v=${v}"`) && page.includes(`src="js/app.js?v=${v}"`));
    for (const f of readdirSync(join(dir, 'js'))) {
      const text = readFileSync(join(dir, 'js', f), 'utf8');
      for (const [, url] of text.matchAll(/(?:from|import)\s*\(?\s*['"](\.[^'"]+)['"]/g)) assert.ok(url.endsWith(`.js?v=${v}`), `${f}: ${url}`);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
