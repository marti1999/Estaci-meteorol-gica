const P = {
  alert: 'M12 4 2.8 19.5h18.4ZM12 10v4.5M12 17.2v.1',
  rain: 'M7 15.5a4 4 0 0 1-.3-8A5.5 5.5 0 0 1 17 8.6a3.5 3.5 0 0 1 .3 6.9ZM8.5 18.5l-1 2.5M12.5 18.5l-1 2.5M16.5 18.5l-1 2.5',
  storm: 'M7 15a4 4 0 0 1-.3-8A5.5 5.5 0 0 1 17 8.1a3.5 3.5 0 0 1 .3 6.9M12.5 12l-2.5 4.5h4L11.5 21',
  drop: 'M12 3.5s6 6.4 6 10.7a6 6 0 0 1-12 0C6 9.900 12 3.500 12 3.500Z',
  snow: 'M12 3v18M4.200 7.500l15.600 9M19.800 7.500l-15.600 9M9.500 4.500 12 6.500l2.500-2M9.500 19.500l2.500-2 2.500 2',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM12 2.500v2M12 19.500v2M2.500 12h2M19.500 12h2M5.300 5.300l1.400 1.400M17.300 17.300l1.400 1.400M18.700 5.300l-1.400 1.400M6.700 17.300l-1.400 1.400',
  part: 'M9 6a4 4 0 0 0-3.500 6M9 2.500v1.300M3.200 4.900l1 .9M1.800 10.500h1.400M14.800 4.900l-1 .9M9 19a3.500 3.500 0 0 1 0-7 4.700 4.700 0 0 1 9 1 3 3 0 0 1 0 6Z',
  cloud: 'M7 18.500a4.300 4.300 0 0 1-.3-8.600A5.800 5.800 0 0 1 17.500 11a3.800 3.800 0 0 1 0 7.500Z',
  fog: 'M4 8h13M7 12h13M4 16h11M9 20h9',
  wind: 'M3 9h11a2.700 2.700 0 1 0-2.700-2.700M3 13h15.500a2.700 2.700 0 1 1-2.700 2.700M3 17h7',
  gauge: 'M4.500 18a9 9 0 1 1 15 0ZM12 14l4-5',
  thermo: 'M10 13.500V5.500a2 2 0 1 1 4 0v8a4.200 4.200 0 1 1-4 0ZM12 10v7',
  chart: 'M4 4v16h16M8 15l3.500-4 3 2.500L20 7',
  trophy: 'M8 4h8v5a4 4 0 0 1-8 0ZM8 5.500H4.500c0 3 1.500 4.500 3.700 4.500M16 5.500h3.500c0 3-1.500 4.500-3.700 4.500M12 13v4M8.500 20h7M12 17v3',
  shirt: 'M8.500 4 3.500 7l2 4 2-1v10h9V10l2 1 2-4-5-3a3.500 3.500 0 0 1-7 0Z',
  window: 'M5 3.500h14v17H5ZM12 3.500v17M5 12h14',
  run: 'M14.500 4.500v.1M6 20l3.500-4.500-1-4 4-3 3 3.500H19M8.500 11.500 5.500 13M10 12l3.500 3-1 5.500',
  can: 'M7 9.500h9V20H7ZM16 12l5-4M20 6.500l2.500 3M7 12H5a2 2 0 0 0 0 5h2M9 9.500a3 3 0 0 1 5 0',
};
/** Icones fixes: no contenen mai dades externes. */
export const icon = (name) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="${P[name] ?? P.cloud}"/></svg>`;
export function weatherIcon(code) {
  if (code <= 1) return ['sun', 'Serè']; if (code === 2) return ['part', 'Alguns núvols']; if (code === 3) return ['cloud', 'Ennuvolat'];
  if (code <= 48) return ['fog', 'Boira']; if (code <= 67) return ['rain', 'Pluja']; if (code <= 77) return ['snow', 'Neu'];
  if (code <= 82) return ['rain', 'Ruixats']; if (code <= 86) return ['snow', 'Neu']; return ['storm', 'Tempesta'];
}
