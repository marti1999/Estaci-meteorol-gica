# El temps a Lliçà de Vall

Web de l'estació [ILLIDE13](https://www.wunderground.com/dashboard/pws/ILLIDE13). És gratuïta, funciona a GitHub Pages i no necessita cap ordinador encès.

Per modificar-la, o per entendre com encaixa tot i què s'ha de configurar fora del codi, comença per [CLAUDE.md](CLAUDE.md).

## Com funciona

1. Cada 12 minuts, més o menys, GitHub Actions executa `scripts/update.mjs`, que demana les lectures a l'API de Weather Underground i la previsió a Open-Meteo.
2. Publica la web amb un únic fitxer de dades, `site/data/weather.json`. Les lectures ja corregides de cada dia van a part, a `site/data/days/`, i el navegador només descarrega els dies que es miren hora per hora. Cap d'aquests fitxers es desa al repositori.
3. Cada dia complet es guarda, tal com ha arribat, a `data/raw/AAAA-MM-DD.csv`. El primer cop recupera tot l'historial, per tandes: s'atura a 800 peticions cada 24 hores, perquè amb les actualitzacions normals (entre 300 i 450) no s'arribi mai al límit gratuït de 1.500.
4. Un cop per setmana torna a baixar els últims 30 dies, per si Weather Underground n'ha corregit algun, i es queda la versió nova si no és pitjor.
5. `site/js/clean.js` busca lectures impossibles, com un salt de 34° a 50° que torna a 34° o una ratxa de 300 km/h, i les substitueix per un valor entre la d'abans i la de després. Els rècords i els resums es calculen després de corregir. La llista de canvis és a `data/corrections.json` i a la web. El clima de referència (1991–2020) es calcula una sola vegada.

El ritme el marca `.github/workflows/rellotge.yml`, perquè l'horari propi de GitHub (`schedule`) sovint falla. Cada actualització posa en marxa el rellotge, que espera 10 minuts i en llança una altra. Si la cadena s'aturés, qualsevol canvi al repositori o **Actions → Actualitza la web → Run workflow** la torna a engegar.

## Mirar dates concretes

**Tria dates** canvia tota la pàgina a un dia o a un període, i l'adreça ho recorda (`?des=2026-08-12&fins=2026-08-25`). A l'historial, clicar una barra l'obre en intervals més petits: mes → dies → hores, o setmana → dies → hores. Les setmanes van de dilluns a diumenge. A «Més dades» hi ha la resta de mesures, plegades, i també les que es calculen, com la direcció dominant del vent i l'energia solar.

## Posada en marxa

1. A **Settings → General → Danger Zone**, fes el repositori **públic** (Pages només és gratis per a repositoris públics).
2. A **Settings → Pages → Source**, tria **GitHub Actions**.
3. A **Settings → Environments → espera** (crea'l si no hi és), activa **Wait timer** amb 10 minuts i desa-ho.
4. Aconsegueix la clau a <https://www.wunderground.com/member/api-keys> i desa-la a **Settings → Secrets and variables → Actions → New repository secret**, amb el nom `WU_API_KEY`. No la posis mai en cap fitxer.

La web queda a `https://marti1999.github.io/Estaci-meteorol-gica/`. Fins que Pages no està activat, la tasca no fa res. Sense la clau es publica amb dades d'exemple, marcades com a tals. Després d'afegir-la, ves a **Actions → Actualitza la web → Run workflow**.

## Provar-la en local

```sh
npm run demo    # genera dades d'exemple
npm run serve   # http://localhost:8080
npm test
```

No hi ha dependències ni pas de compilació. Cal Node 20 o superior.

## On és cada cosa

| Fitxer | Què fa |
| --- | --- |
| `config.json` | Identificador, lloc i coordenades arrodonides |
| `site/js/insights.js` | Conclusions, consells, rècords i curiositats |
| `site/js/period.js` | Dates triades: setmanes, mesos, hores i conclusions d'un període passat |
| `site/js/i18n.js`, `es.js`, `en.js` | Idiomes: el català és l'original i els altres dos fitxers en són les traduccions |
| `site/js/meteo.js` | Càlculs de sol, lluna, vent i humitat |
| `site/js/charts.js`, `scene.js` | Gràfics i paisatge animat de la capçalera. Quin cel toca ho decideix `sky.js`. Per provar-ne un: `?cel=nit+pluja+vent` |
| `site/js/menu.js` | Menú del mòbil i parallax |
| `scripts/update.mjs` | Descàrrega de dades; `refresh.mjs` és la revisió setmanal i `demo.mjs`, les dades d'exemple |
| `site/js/clean.js` | Correcció de lectures errònies |
| `site/js/calibrate.js` | Ajust de la pressió d'abans del 24-12-2026, quan la consola estava mal ajustada |
| `data/raw/` | Lectures originals, un fitxer per dia |
| `interior/` | Temperatura de dins de casa |

Dades de previsió i clima: [Open-Meteo](https://open-meteo.com/), CC BY 4.0.

## Dades en directe (opcional)

GitHub no garanteix l'horari de les tasques. La carpeta `cloudflare/` és un petit servei gratuït que, quan algú obre la web, demana les lectures del moment a Weather Underground com a màxim cada 5 minuts i 700 vegades al dia. Guarda la clau com a secret.

1. Obre <https://deploy.workers.cloudflare.com/?url=https://github.com/marti1999/Estaci-meteorol-gica/tree/main/cloudflare>, entra amb un compte gratuït de Cloudflare i enganxa la clau a `WU_API_KEY`.
2. Posa l'adreça que et doni (`https://….workers.dev`) a `liveUrl`, dins de `config.json`.

Si el servei no respon, la web mostra les últimes dades publicades per GitHub.

## Temperatura interior

La carpeta `interior/` té el servei de Cloudflare i el programa de la placa que mesura dins de casa. Els passos són a [interior/README.md](interior/README.md).
