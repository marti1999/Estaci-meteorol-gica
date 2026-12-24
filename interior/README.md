# Temperatura interior

La placa (M5Stack NanoC6 amb el sensor ENV III) mesura cada minut i envia les lectures cada 5 a un servei gratuït de Cloudflare, que les desa en una base de dades D1. La web les llegeix d'allà, amb contrasenya. L'exterior no hi passa: continua a GitHub.

| Carpeta | Què hi ha |
| --- | --- |
| `worker/` | El servei de Cloudflare. Crea les taules tot sol |
| `placa/` | El programa de la placa, per a PlatformIO |

## 1. Cloudflare

El servei ja està desplegat. Cloudflare està connectat a aquest repositori i el torna a desplegar amb cada canvi a `main`. Si mai cal refer-ho:

1. A Cloudflare, crea un Worker important aquest repositori, amb **Root directory** `interior/worker`, sense *build command* i amb `npx wrangler deploy` com a *deploy command*. La base de dades es crea sola. El nom del Worker ha de ser el de `wrangler.jsonc`.
2. Un cop desplegat, a **Settings → Variables and Secrets** del Worker (no a la secció Builds), afegeix dos secrets:
   - `DEVICE_KEY`: la clau de la placa, de 20 caràcters o més. Només permet afegir lectures.
   - `VIEW_PASSWORD`: la que demana la web, de 10 caràcters o més.
3. Posa l'adreça del Worker (`https://….workers.dev`, sense barra al final) a `indoorUrl`, dins de `config.json`. Si és buida, la web no ensenya res de l'interior.

No posis les claus en cap fitxer del repositori, que és públic.

## 2. Placa

El programa no porta cap secret: el wifi i la clau es desen a la memòria de la placa mateixa.

1. Connecta la placa per USB i, dins de `placa/`, executa `pio run -t upload`. Si no la troba, desendolla-la, mantén premut el botó mentre la tornes a connectar i repeteix-ho.
2. Executa `python eina.py configura` (cal `pip install pyserial`) i escriu el nom i la contrasenya del wifi, que ha de ser de 2,4 GHz, i la `DEVICE_KEY`.
3. La mateixa finestra ensenya què fa la placa. Per tornar-ho a mirar un altre dia, `python eina.py` o, a Windows, doble clic a `veure-placa.bat`. Cal tancar-la abans de gravar res a la placa.

Mentre és oberta, s'hi pot escriure `ESTAT` (com va tot), `TALLA` (talla el wifi, per provar què passa sense internet), `FALLA` (com si el servei rebutgés les lectures) i `TORNA`.

Per canviar de wifi o de clau, repeteix el pas 2. Gravar una versió nova amb `pio run -t upload` conserva la configuració; gravar-hi `firmware.factory.bin` a la posició 0x0 l'esborra.

Llum blava: apagada, tot bé; parpelleig lent, no hi ha wifi; dos flaixos i una pausa, hi ha wifi però fa més de 15 minuts que Cloudflare no accepta cap lectura; ràpid, el sensor no respon.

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
