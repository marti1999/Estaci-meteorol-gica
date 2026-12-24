// Línia de seccions del mòbil i parallax de la capçalera, que a l'ordinador és més suau (styles.css).
const $ = (id) => document.getElementById(id);

/** Engega el menú i torna una funció per actualitzar-lo quan canvien els noms o les seccions visibles. */
export function setupMenu() {
  const nav = $('nav'), menu = $('menu'), hero = $('hero'), main = document.querySelector('main');
  const small = matchMedia('(max-width:700px)'), calm = matchMedia('(prefers-reduced-motion:reduce)');
  const links = [...menu.querySelectorAll('a')].map((a) => [a, $(a.hash.slice(1))]);
  let current = null, queued = false;

  /** Marca la secció actual i la centra a la línia. */
  function mark(next) {
    current?.removeAttribute('aria-current');
    current = next;
    current?.setAttribute('aria-current', 'true');
    let left = 0;
    if (current) {
      const a = current.getBoundingClientRect(), m = menu.getBoundingClientRect();
      left = menu.scrollLeft + a.left - m.left - (m.width - a.width) / 2;
    }
    menu.scrollTo({ left, behavior: calm.matches ? 'auto' : 'smooth' });
  }

  function update() {
    queued = false;
    const s = Math.max(0, scrollY);
    // Quan la capçalera ja no es veu, les animacions s'aturen.
    hero.classList.toggle('gone', s > hero.offsetHeight);
    hero.style.setProperty('--s', Math.min(s, hero.offsetHeight));
    let next = null;
    if (small.matches) {
      const bar = nav.offsetHeight;
      nav.classList.toggle('stuck', main.getBoundingClientRect().top <= bar + 1);
      for (const [a, sec] of links) if (!a.hidden && !sec.hidden && sec.getBoundingClientRect().top <= bar + 120) next = a;
    }
    if (next !== current) mark(next);
  }
  const queue = () => { if (!queued) { queued = true; requestAnimationFrame(update); } };

  addEventListener('scroll', queue, { passive: true });
  small.addEventListener('change', queue);
  update();
  return queue;
}
