// Posa la versió a les adreces del CSS i del JavaScript (app.js?v=1a2b3c4d) just abans de publicar.
// GitHub Pages deixa que el navegador guardi cada fitxer 10 minuts. Sense versió, després d'un canvi
// es podien barrejar una pàgina nova i un script vell, i la web es quedava a «Carregant…».
// Reescriu la carpeta que rep: només s'ha de fer servir a la publicació, no a la còpia de treball.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export function stamp(dir) {
  const scripts = readdirSync(join(dir, 'js')).filter((f) => f.endsWith('.js')).sort().map((f) => join(dir, 'js', f));
  const page = join(dir, 'index.html');
  const hash = createHash('sha256');
  for (const f of [page, join(dir, 'styles.css'), ...scripts]) hash.update(readFileSync(f));
  const v = hash.digest('hex').slice(0, 8);
  const edit = (file, pattern, least) => {
    let n = 0;
    const text = readFileSync(file, 'utf8').replace(pattern, (all, before, quote) => { n++; return `${before}?v=${v}${quote}`; });
    if (n < least) throw new Error(`${file}: no s'hi ha trobat cap adreça per posar-hi la versió`);
    writeFileSync(file, text);
  };
  edit(page, /((?:href|src)="(?:styles\.css|js\/[\w-]+\.js))(")/g, 2);
  for (const f of scripts) edit(f, /((?:from |import\()'\.\/[\w-]+\.js)(')/g, 0);
  return v;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) console.log(`Versió ${stamp(process.argv[2])}`);
