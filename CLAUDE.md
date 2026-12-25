# Guia per continuar el projecte

Tot el que cal saber per mantenir aquesta web sense haver-la vist mai. El [README](README.md) explica què fa i com es posa en marxa; [interior/README.md](interior/README.md), la part de dins de casa. Aquí hi ha com encaixa tot, què no es veu al codi i per què és així.

## En un minut

- Web estàtica de l'estació ILLIDE13 (VEVOR YT60234), a Lliçà de Vall, Vallès Oriental. Dades des del 9-7-2025.
- Web: <https://marti1999.github.io/Estaci-meteorol-gica/>. Es publica sola amb cada canvi a `main`.
- HTML, CSS i JavaScript sense dependències ni compilació. Node 20 o superior per als scripts.
- Textos, comentaris i commits en català. La web surt en català, castellà i anglès (vegeu «Idiomes»).
- `npm test` abans de cada canvi. `npm run demo && npm run serve` per veure-la amb dades d'exemple, sense clau.

```
Estació → Weather Underground → GitHub Actions → GitHub Pages → navegador
                                 ↑ Open-Meteo (previsió i clima)
Placa de dins → Cloudflare (Worker + D1) ─────────────────────→ navegador
```

El navegador no demana mai res a Weather Underground: les visites no gasten peticions. La previsió sí que la pot tornar a demanar a Open-Meteo si la publicada té més d'una hora.

## Regles que no s'han de trencar

1. **Tot gratis**, sense cap servei que pugui acabar cobrant. I sense cap ordinador encès a casa.
2. **Màxim 1.500 peticions al dia a Weather Underground**, i 30 per minut. No facis proves contra l'API real si no cal: a `data/raw/` hi ha tots els originals.
3. **El repositori és públic.** Cap clau, contrasenya ni dada personal en fitxers, commits o registres. Les coordenades de `config.json` són arrodonides expressament.
4. **`data/raw/` són originals.** Les correccions es calculen a part, i aquests fitxers només els escriu `scripts/update.mjs`.
5. No facis servir els resums diaris de Weather Underground: porten els errors a dins. Els nostres surten de les lectures, un cop corregides.

## El cicle de cada 11 minuts

GitHub té un horari propi (`schedule`), però aquí no s'ha executat mai. Per això hi ha dues tasques que es criden l'una a l'altra:

1. `update.yml` («Actualitza la web») baixa dades, desa el que calgui, publica la web i llança `rellotge.yml`, encara que alguna cosa hagi fallat.
2. `rellotge.yml` («Rellotge») fa servir l'entorn de GitHub **`espera`**, que té un *Wait timer* de 10 minuts. GitHub el reté aquest temps sense ocupar cap màquina. Després torna a llançar `update.yml`.

Un «Rellotge» en estat *Waiting* és el normal. Si l'entorn no té temporitzador, el rellotge ho detecta i s'atura, per no fer un bucle sense pausa.

**Si la web no s'actualitza:** mira Actions. Si no hi ha cap «Rellotge» esperant, engega la cadena amb **Actions → Actualitza la web → Run workflow** o amb qualsevol canvi a `main`. Si «Actualitza la web» falla, el registre diu per què; una clau caducada surt com «Weather Underground rebutja la clau».

## Què es fa cada 11 minuts, cada dia i cada setmana

No hi ha tres rellotges. `scripts/update.mjs` s'executa sempre igual i mira què hi falta:

| Quan | Què | Peticions |
| --- | --- | --- |
| Cada execució | Lectura actual i totes les d'avui. Van a la web, no al repositori | 2 |
| La primera després de les 00:20 | Si no existeix el fitxer d'ahir, el baixa i el desa a `data/raw/` | 1 |
| La primera després de les 3:00, si fa 7 dies o més de l'última revisió | Torna a baixar els últims 30 dies (`scripts/refresh.mjs`) | 30 |

La revisió setmanal existeix perquè Weather Underground de vegades corregeix lectures fins a 30 dies enrere. Si un dia ha canviat, es queda la versió nova, i l'anterior és a l'historial de Git. No s'accepta una versió buida ni una que hagi perdut més d'un 10 % de les lectures d'alguna mesura. Si una petició falla, continua a l'execució següent, durant dos dies com a màxim. `data/refresh.json` diu quan va començar l'última (`started`), què queda (`todo`), quins dies han canviat (`changed`) i quins s'han rebutjat (`kept`). Per forçar-ne una, esborra aquest fitxer.

L'historial i la revisió s'aturen si ja han gastat 800 peticions en 24 hores (`data/usage.json`).

## On són les dades

| Lloc | Contingut | Al repositori? |
| --- | --- | --- |
| `data/raw/AAAA-MM-DD.csv` | Lectures originals de cada dia acabat. `m` són els minuts des de mitjanit, hora local | Sí |
| `data/corrections.json` | Lectures corregides, recalculades a cada execució | Sí |
| `data/index.json`, `usage.json`, `refresh.json` | Dies que existeixen, peticions gastades i revisió setmanal | Sí |
| `data/normals.json` | Clima de 1991 a 2020. Es calcula un sol cop | Sí |
| `site/data/` | El que llegeix la web: `weather.json` i `days/*.csv`, ja corregit | No, es genera |
| Base de dades D1 de Cloudflare | Lectures de dins de casa | No, i no n'hi ha còpia |

## Lectures errònies

`site/js/clean.js` descarta valors impossibles i salts que tornen de cop al nivell d'abans, per exemple 34 → 50 → 34 °C, ratxes de 300 km/h, pluja sense humitat o sensors encallats. Els substitueix per un valor entre els veïns. Un canvi que es manté, com una tempesta que refresca, es considera real. Si canvies les regles, passa els tests i compara `data/corrections.json` abans i després.

Martí ha confirmat que la pluja del 6-12-2025 (57 mm) i del 14-12-2025 (32 mm) no era real. Han de continuar sortint com a errors.

## Pressió: consola mal ajustada fins al 24-12-2026

La consola calcula la pressió relativa sumant una diferència fixa a l'absoluta, i aquesta diferència ha canviat tres vegades. Martí la va deixar bé el 24-12-2026. `site/js/calibrate.js` ajusta les lectures d'abans, en memòria, perquè surtin com si la consola hagués tingut sempre l'ajust d'ara:

| Fins a (hora local) | Se suma |
| --- | --- |
| 9-7-2025, 19:50 (dues lectures) | +1,9 hPa |
| 24-8-2025, 13:32 | +6,0 hPa |
| 21-12-2025, 14:37 | +3,7 hPa |
| 24-12-2026, a partir de les 11:40 aprox. | −8,1 hPa |

- Surt de comparar totes les lectures amb la pressió al nivell del mar d'ICON-EU i IFS (Open-Meteo). Marge: uns 0,4 hPa.
- `data/raw/` continua amb els valors originals, també després de la revisió setmanal. `calibrate` s'aplica un sol cop, abans de `clean.js`.
- A l'estiu queden fins a 1 hPa per sobre dels models, perquè la consola no té en compte la temperatura de l'aire. És normal i passarà igual amb les lectures noves.
- **Si es torna a tocar la pressió relativa a la consola**, cal afegir una línia a `PRESSURE` i revisar els valors de les altres.

## Sol i ombra

Al lloc on és ara, el sensor queda a l'ombra a les tardes, i poc sol no vol dir núvols. `site/js/shade.js` ho separa:

- Una franja de 15 minuts només compta si en els últims 20 dies n'hi ha hagut com a mínim 3 amb el sol que tocaria amb el cel serè, també a les franges del costat. `update.mjs` publica les bones a `weather.json` (`lit`, en hora UTC). A la resta, els núvols surten de la previsió, tret que el sensor rebi molt de sol.
- S'aprèn sol: si l'estació canvia de lloc, no cal tocar res. Una hora que passa a tenir sol es reconeix al cap de 3 dies serens; una que passa a tenir ombra pot tardar fins a unes 3 setmanes.
- El sensor marca menys del que diu el model amb el sol baix, encara que no hi hagi ombra. `RESPONSE` ho corregeix; ve de les lectures de 2025 i 2026. Si es canvia el sensor, cal revisar-la.
- Cada dia acabat porta `sky`: la part del sol esperat que va arribar a les franges bones. És el que fa servir el paisatge de «Tria dates». No facis servir `kwh` per saber si va fer sol, perquè inclou les hores d'ombra.

## Quan ventilar

`site/js/ventilate.js` compara l'aire de dins amb el de fora, ara i a les pròximes 24 hores. Surt a «A casa». Es calcula al navegador.

- **Dia fresc:** es tracta de renovar l'aire perdent poca calor. Guanyen les hores més càlides entre les 8 i les 22 h, i perden les més fredes. Es compara l'aigua que porta l'aire (g/m³), no el percentatge d'humitat.
- **Dia de calor** (26° o més a fora, o a dins): es tracta de refrescar. Cal que a fora hi hagi 2° menys i que l'aire tingui menys energia (entalpia) que el de dins. Si és més fresc però més humit, amb l'aire condicionat engegat no surt a compte obrir.
- Les hores que venen surten de la previsió, corregida amb la diferència que hi ha ara amb l'estació, que s'esvaeix en 6 hores.
- No se sap si l'aire condicionat està engegat. Els llindars s'han provat amb els estius reals de fora i un interior suposat: cal revisar-los l'estiu del 2027, amb lectures de dins.

## Què no és al codi

Si es perdés o es passés a un altre compte, caldria refer això a mà:

**GitHub (Settings)**
- Repositori públic. Pages i el *Wait timer* només són gratuïts així.
- Pages → Source: **GitHub Actions**.
- Environments → `espera` → Wait timer de **10 minuts**.
- Secrets and variables → Actions → `WU_API_KEY`, de <https://www.wunderground.com/member/api-keys> amb el compte de l'estació.

**Cloudflare**
- Worker `estaci-meteorol-gica`, connectat a aquest repositori. **Root directory: `interior/worker`**, sense *build command*, i `npx wrangler deploy` com a *deploy command*. Es torna a desplegar amb cada canvi a `main`; el resultat surt als *checks* del commit.
- Secrets del Worker: `DEVICE_KEY` (la placa) i `VIEW_PASSWORD` (la web; ara no es demana, però el servei no funciona si no hi és).
- Base de dades D1 `estacio`. Es crea sola, i les taules també.

**Placa** (M5Stack NanoC6 amb sensor ENV III): el wifi i la mateixa `DEVICE_KEY` es desen a la seva memòria amb `python interior/placa/eina.py configura`, amb la placa connectada per USB. El programa no porta cap secret. A la memòria no hi van xifrats: cal esborrar-la abans de regalar la placa. Com funciona, la llum i què passa si falla alguna cosa: [interior/placa/README.md](interior/placa/README.md), que cal mantenir al dia si canvia el programa.

Els valors dels secrets no es poden tornar a llegir ni a GitHub ni a Cloudflare. Si es perden, se'n posen de nous.

Si canvia l'adreça de la web, cal actualitzar `ALLOWED_ORIGIN` a `interior/worker/wrangler.jsonc`. Si canvia la del Worker, `indoorUrl` a `config.json`.

## Decisions i per què

- **L'exterior a GitHub, l'interior a Cloudflare.** Amb GitHub n'hi ha prou per a un retard d'uns 10 minuts. La placa necessita un lloc on enviar dades, i el de Cloudflare és gratuït. L'exterior s'hi podria passar algun dia.
- **`cloudflare/` és un pla B sense desplegar.** Donaria dades exteriors gairebé al moment. Només es faria servir si GitHub deixés d'anar bé. Mentre `liveUrl` sigui buit, no fa res.
- **L'interior és públic**, sense contrasenya, per decisió de Martí (24-12-2026). Les dades de dins poden revelar si hi ha algú a casa: per tornar-la a demanar, posa `PUBLIC_READ` a `no` a `interior/worker/wrangler.jsonc`. La web ja ho detecta sola.
- **API oficial i no *web scraping***, que seria més fràgil.
- **Disseny:** consistent i discret. Res de franges de color que trenquin la pàgina, i el que és secundari, més avall o plegat. Ha de funcionar en mòbil i ordinador, en clar i fosc.
- **Contingut:** conclusions ja fetes i curiositats, no només xifres. Els consells no han de ser massa bàsics.
- **«Com està muntat»** (`#muntatge`, a `site/index.html`) és per explicar-ho a amics. S'ha d'actualitzar si canvia l'arquitectura, però sense noms de secrets ni l'adreça del Worker.

## Idiomes

La web tria l'idioma sola: primer `?idioma=es` a l'adreça, després el que s'hagi triat a mà (a dalt a la dreta, desat al navegador) i després la llista d'idiomes del dispositiu. Si no hi ha ni català, ni castellà, ni anglès, surt en anglès. Ho fa l'script del principi de `site/index.html`.

- El text original és el català, escrit al codi. Tot text que es veu ha d'anar amb T: ``T`Avui: mínima ${deg(a)}` ``. Els d'`index.html` es tradueixen sols.
- Les traduccions són a `site/js/es.js` i `site/js/en.js`, amb el text català com a clau i `{0}`, `{1}`… al lloc dels valors. L'ordre dels valors pot canviar.
- **Si canvies o afegeixes un text en català, posa'l també als dos fitxers.** `npm test` falla i diu quins falten o sobren.
- No posis T en constants de fora de les funcions a `meteo.js`, `insights.js`, `period.js` ni `indoor.js`: els tests canvien d'idioma sense tornar a carregar els fitxers.
- Dates, articles i números: `site/js/format.js`. Les dades i la tasca de GitHub no depenen de l'idioma.

## Abans de tocar la web

- Cada secció ha de tenir sentit en directe i amb «Tria dates», o amagar-se (`per` a `site/js/app.js`).
- `site/js/readings.js`, `clean.js`, `meteo.js` i `forecast.js` s'executen a GitHub i també al navegador.
- La tasca fa commits a `main`: fes `git pull --rebase` abans de pujar res.
- En publicar, `scripts/stamp.mjs` posa una versió a les adreces del CSS i del JavaScript, perquè el navegador no barregi fitxers nous amb d'altres de desats. Els scripts de `site/js/` s'han d'importar amb `from './nom.js'` o `import('./nom.js')`.
- El fons de la capçalera és el temps real. Les animacions han de ser només CSS amb `transform` i `opacity`, sense vídeo ni bucles de JavaScript, i s'aturen quan no es veuen. L'única excepció són les ràfegues de vent (`stroke-dashoffset`, a partir de 12 km/h), triades per Martí: tres línies juntes que fan un rínxol, i no ratlles rectes i ràpides. El cel de base surt de l'hora i el temps s'hi afegeix a part, de manera que tot es pot combinar (`site/js/sky.js`). Prova-ho amb `?cel=` i una hora (`dia`, `baix`, `crepuscle`, `nit`) més els temps que vulguis (`nuvols`, `tapat`, `pluja`, `tempesta`, `boira`, `neu`, `vent`): `?cel=nit+pluja+vent`.
- Al cel, l'estació mana sobre la previsió: la pluja només surt si la mesura, la tempesta si a més la previsió en dona, i la boira si l'aire és molt humit. Els núvols surten del sensor de sol i, quan el sol és baix, és de nit o el sensor té ombra, de la previsió (vegeu «Sol i ombra»).
- La capçalera té parallax a tot arreu, més suau a l'ordinador (velocitats `--v` a `site/styles.css`). Amb «reduir moviment» activat al sistema (a Windows, «Efectes d'animació» desactivat) no es mou res, i és expressament.
- Al mòbil, en entrar mana el paisatge i les seccions són una sola línia (una graella amb totes no va agradar: ocupava mitja pantalla). En baixar, la mateixa línia es queda a dalt i es desplaça sola fins a la secció actual (`site/js/menu.js`). La línia no té desplegables. Una secció nova només necessita l'enllaç a `#menu`.
- A primera vista, poc (Martí, 25-12-2026). «Ara mateix», «A casa» i «Rècords» són `.mini`: només els valors fins que es toquen o es prem «Més detalls». Pròxims dies, Lectures corregides, Dades curioses i Com està muntat són `.fold`, plegades. A l'historial, temperatura i pluja es poden plegar (`.sub`), obertes d'entrada. El bloc «És bon moment per…» es va treure.
- A «A casa», dins i fora van en un sol gràfic en °C (Martí, 25-12-2026): temperatura en línia contínua, punt de rosada puntejat, i una llegenda en graella amb els valors d’ara. La humitat en % no es dibuixa: barrejar % i graus en un gràfic era un caos. Amb «Tria dates» surt el mateix gràfic (un dia sencer, demanat amb `?day=` al Worker, o la mitjana de cada dia).
- «Ara mateix» comença per la temperatura de fora i no porta punt de rosada; «Quan ventilar» desplegat només porta el gràfic, sense millor i pitjor moment (Martí, 25-12-2026), i la frase de si l'aire de fora assecarà o humitejarà la casa. El botó «i» del títol explica humitat absoluta, relativa i punt de rosada amb un exemple. A l'historial, «Més dades» té «Temperatura a fora i a dins». Les targetes d'«A casa», desplegades, porten a «Avui comparat amb ahir», que té «Temperatura a dins» i «Humitat a dins».
- Amb «Tria dates», fins a 10 dies la comparació i el gràfic d'«A casa» dibuixen lectures a la 1, 7, 13 i 19 h; amb més dies, la franja entre la mínima i la màxima de cada dia (`bandChart`), amb el punt de rosada mitjà puntejat a «A casa» (Martí, 26-12-2026: vol veure màxims i mínims, i dues lectures al dia feien dents de serra). Vent, pluja, sol i UV, per dies.
- Prova la secció interior sense placa amb `?interior=exemple#interior`.

## Pendent (24-12-2026)

- La placa envia lectures des del 24-12-2026. Falta comparar-ne la temperatura amb un altre termòmetre.
- Idea per més endavant: fer servir la mateixa placa amb Home Assistant.
