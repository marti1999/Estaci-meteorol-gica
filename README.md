# El temps a Lliçà de Vall

Web de l'estació [ILLIDE13](https://www.wunderground.com/dashboard/pws/ILLIDE13). És gratuïta, funciona a GitHub Pages i no necessita cap ordinador encès.

## Com funciona

1. Cada 15 minuts, GitHub Actions executa `scripts/update.mjs`, que demana les lectures a l'API de Weather Underground i la previsió a Open-Meteo.
2. Publica la web amb un únic fitxer de dades, `site/data/weather.json`. Qui visita la web només llegeix aquest fitxer.
3. Els dies complets es guarden a `data/daily.json`. El primer cop recupera tot l'historial que tingui Weather Underground. El clima de referència (1991–2020) es calcula una sola vegada.

GitHub pot endarrerir les tasques programades quan va carregat, així que alguna actualització pot trigar més de 15 minuts.

## Posada en marxa

1. Crea un repositori **públic** a GitHub, buit (Pages és gratis per a repositoris públics).
2. A **Settings → Pages → Source**, tria **GitHub Actions**.
3. Aconsegueix la clau a <https://www.wunderground.com/member/api-keys> i desa-la a **Settings → Secrets and variables → Actions → New repository secret**, amb el nom `WU_API_KEY`. No la posis mai en cap fitxer.
4. Puja el codi:

   ```sh
   git remote add origin https://github.com/USUARI/REPOSITORI.git
   git push -u origin main
   ```

La web queda a `https://USUARI.github.io/REPOSITORI/`. Sense la clau es publica amb dades d'exemple, marcades com a tals. Després d'afegir-la, ves a **Actions → Actualitza la web → Run workflow**.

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
| `site/js/meteo.js` | Càlculs de sol, lluna, vent i humitat |
| `site/js/charts.js`, `scene.js` | Gràfics i paisatge de la capçalera |
| `scripts/` | Descàrrega de dades i dades d'exemple |

Dades de previsió i clima: [Open-Meteo](https://open-meteo.com/), CC BY 4.0.
