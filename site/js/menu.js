// Menú del mòbil i parallax de la capçalera. A l'ordinador no canvia res.
const $ = (id) => document.getElementById(id);

/** Engega el menú i torna una funció per actualitzar-lo quan canvien els noms o les seccions visibles. */
export function setupMenu() {
  const nav = $('nav'), menu = $('menu'), button = $('menuBtn'), hero = $('hero'), main = document.querySelector('main');
  const small = matchMedia('(max-width:700px)');
  const links = [...menu.querySelectorAll('a')].map((a) => [a, $(a.hash.slice(1))]);
  let stuck = false, open = false, openAt = 0, queued = false;

  function setOpen(on) {
    open = on;
    openAt = scrollY;
    nav.classList.toggle('open', on);
    button.setAttribute('aria-expanded', on);
    menu.inert = stuck && !on;
  }

  function update() {
    queued = false;
    const s = Math.max(0, scrollY);
    // Quan la capçalera ja no es veu, les animacions s'aturen.
    hero.classList.toggle('gone', s > hero.offsetHeight);
    if (small.matches) hero.style.setProperty('--s', Math.min(s, hero.offsetHeight));
    // Només queda la barra: les seccions ja han passat per sobre de la pantalla.
    const bar = nav.offsetHeight - menu.offsetHeight;
    const now = small.matches && main.getBoundingClientRect().top <= bar + 1;
    if (now !== stuck) { stuck = now; nav.classList.toggle('stuck', stuck); setOpen(false); }
    // Si es continua baixant o pujant, el menú obert ja no fa falta.
    else if (open && Math.abs(scrollY - openAt) > 60) setOpen(false);
    if (!stuck) return;
    let current = null;
    for (const [a, sec] of links) if (!a.hidden && !sec.hidden && sec.getBoundingClientRect().top <= bar + 90) current = a;
    for (const [a] of links) if (a === current) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current');
    $('menuNow').textContent = current?.textContent ?? 'Seccions';
    button.setAttribute('aria-label', `Seccions. Ara: ${$('menuNow').textContent}`);
  }
  const queue = () => { if (!queued) { queued = true; requestAnimationFrame(update); } };

  button.onclick = () => setOpen(!open);
  menu.addEventListener('click', (e) => { if (open && e.target.closest('a')) setOpen(false); });
  $('pickOpen').addEventListener('click', () => { if (open) setOpen(false); });
  document.addEventListener('click', (e) => { if (open && !nav.contains(e.target)) setOpen(false); });
  document.addEventListener('keydown', (e) => { if (open && e.key === 'Escape') { setOpen(false); button.focus({ preventScroll: true }); } });
  addEventListener('scroll', queue, { passive: true });
  small.addEventListener('change', queue);
  new ResizeObserver(() => { nav.style.setProperty('--menu', `${small.matches ? menu.offsetHeight : 0}px`); queue(); }).observe(menu);
  update();
  return queue;
}
