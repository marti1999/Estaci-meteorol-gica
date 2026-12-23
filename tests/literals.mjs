// Troba els textos d'un fitxer de JavaScript, també els que són dins d'una altra plantilla.
/** Llista de { start, end, quote, tagged, key }, amb la clau tal com la busca T. */
export function literals(src) {
  const out = [];
  let i = 0;
  const cook = (s) => s.replace(/\\(.)/g, (_, c) => (c === 'n' ? '\n' : c));
  const code = (end) => {
    let last = '';
    while (i < src.length) {
      const c = src[i], two = src.slice(i, i + 2);
      if (two === '//') { i = src.indexOf('\n', i); if (i < 0) i = src.length; continue; }
      if (two === '/*') { i = src.indexOf('*/', i) + 2; continue; }
      if (c === '/' && /[(,=:[!&|?{};>]|^$/.test(last)) { // expressió regular
        for (let set = false, k = i + 1; ; k++) {
          if (src[k] === '\\') k++; else if (src[k] === '[') set = true; else if (src[k] === ']') set = false;
          else if (src[k] === '/' && !set) { i = k + 1; break; }
        }
        last = '/'; continue;
      }
      if (c === "'" || c === '"') {
        const start = i++;
        while (src[i] !== c) i += src[i] === '\\' ? 2 : 1;
        i++;
        out.push({ start, end: i, quote: c, tagged: false, key: cook(src.slice(start + 1, i - 1)) });
        last = c; continue;
      }
      if (c === '`') { template(/(^|[^\w$.])T$/.test(src.slice(0, i))); last = c; continue; }
      if (c === '{') { i++; code('}'); last = '}'; continue; }
      if (c === '}' && end) { i++; return; }
      if (!/\s/.test(c)) last = c;
      i++;
    }
  };
  const template = (tagged) => {
    const start = i++, item = { start, quote: '`', tagged };
    out.push(item);
    let key = '', n = 0;
    while (src[i] !== '`') {
      if (src[i] === '\\') { key += src.slice(i, i + 2); i += 2; } else if (src.startsWith('${', i)) { key += `{${n++}}`; i += 2; code('}'); } else key += src[i++];
    }
    i++;
    item.end = i; item.key = cook(key);
  };
  code('');
  return out;
}
