# Temperatura interior

La placa (M5Stack NanoC6 amb el sensor ENV III) mesura cada minut i envia les lectures cada 5 a un servei gratuït de Cloudflare, que les desa en una base de dades D1. La web les llegeix d'allà, amb contrasenya. L'exterior no hi passa: continua a GitHub.

| Carpeta | Què hi ha |
| --- | --- |
| `worker/` | El servei de Cloudflare. Crea les taules tot sol |
| `placa/` | El programa de la placa, per a PlatformIO |

## 1. Cloudflare

Obre <https://deploy.workers.cloudflare.com/?url=https://github.com/marti1999/Estaci-meteorol-gica/tree/main/interior/worker> i omple les dues claus:

- `DEVICE_KEY`: la de la placa, de 20 caràcters o més. Només permet afegir lectures.
- `VIEW_PASSWORD`: la que demanarà la web, de 10 caràcters o més.

No les posis en cap fitxer del repositori, que és públic. Després, posa l'adreça que et doni (`https://….workers.dev`, sense barra al final) a `indoorUrl`, dins de `config.json`. Fins que no hi és, la web no ensenya res de l'interior.

## 2. Placa

1. Copia `placa/src/secrets.example.h` amb el nom `secrets.h` i omple'l. Git l'ignora.
2. Connecta la placa per USB i, dins de `placa/`, executa `pio run -t upload`. Si no la troba, desendolla-la, mantén premut el botó mentre la tornes a connectar i repeteix-ho.
3. `pio device monitor` mostra què fa.

Llum blava: apagada, tot bé; parpelleig lent, no pot enviar; ràpid, el sensor no respon.

Sense internet, la placa guarda fins a 7 dies de lectures, cadascuna amb la seva hora, i les envia quan torna. Si s'engega sense internet, no sap l'hora fins que hi ha connexió: mentrestant les guarda a la memòria (unes 16 hores), i es perden si es desendolla.

## Bo de saber

- Límit gratuït de D1: 100.000 files escrites al dia, i en fem servir unes 1.700. Si es passés, el servei s'aturaria fins l'endemà, sense cobrar res.
- Per ensenyar l'interior a tothom, canvia `PUBLIC_READ` a `si` a `worker/wrangler.jsonc`.
- Si canvies `VIEW_PASSWORD`, tots els dispositius l'hauran de tornar a escriure.
- Per veure la secció amb dades simulades: <https://marti1999.github.io/Estaci-meteorol-gica/?interior=exemple#interior>.

## Provar-ho en local

```sh
cd interior/worker
cp .dev.vars.example .dev.vars   # omple les claus i afegeix-hi ALLOWED_ORIGIN=http://localhost:8080
npm install && npm run dev       # http://localhost:8787
```
