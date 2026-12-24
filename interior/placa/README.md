# Com funciona la placa

Una M5Stack NanoC6 amb el sensor ENV III mesura la temperatura i la humitat de dins de casa, i les envia per wifi a Cloudflare. D'allà les llegeix la web. Només necessita un carregador USB: cap ordinador i cap manteniment.

Per instal·lar-la o canviar-li el wifi o la clau, vegeu la [guia d'instal·lació](../README.md).

## Què fa

| Què | Com |
| --- | --- |
| Mesura | Cada minut. Fa 3 lectures seguides i es queda la del mig, per descartar valors estranys |
| Envia | Cada 5 minuts, normalment 5 lectures de cop |
| Sense wifi | Continua mesurant i en guarda entre 6 i 7 dies |
| Quan torna el wifi | Ho envia tot, i cada lectura conserva la seva hora |

## Què vol dir la llum blava

| Llum | Significat | Què cal fer |
| --- | --- | --- |
| Apagada | Tot va bé | Res |
| Parpelleig lent: 1 segon encesa, 1 apagada | No hi ha wifi | Mirar el router o acostar-hi la placa |
| Dos flaixos i una pausa | Hi ha wifi, però fa més de 15 minuts que Cloudflare no accepta cap lectura | Mirar si hi ha internet. Si n'hi ha, mirar què diu la placa per USB |
| Parpelleig ràpid: 5 canvis per segon | El sensor no respon | Mirar el cable entre la placa i el sensor |

- Quan tot va bé està apagada perquè no molesti de nit.
- En engegar-se, és normal que parpellegi uns segons, mentre es connecta. Si al cap d'un minut encara no ha pogut enviar res, també fa els dos flaixos.
- Si hi ha més d'un problema, ensenya el més greu: primer el sensor, després el wifi i després Cloudflare.

**Com està programada:** el programa fa una volta unes 20 vegades per segon. A cada volta mira si hi ha algun problema i, segons el rellotge intern, dona corrent o no al pin 7, on hi ha la llum.

## Què passa si...

- **Falla internet o Cloudflare:** guarda les lectures i ho torna a provar cada 5 minuts.
- **S'omple la memòria:** esborra les 24 hores més antigues per fer lloc a les noves. Per això guarda entre 6 i 7 dies.
- **Passa una hora sense poder enviar res:** desa el que té i es reinicia, per si s'havia encallat el wifi.
- **Se'n va la llum:** mentre està apagada no mesura. De les lectures anteriors, se'n poden perdre uns 5 minuts.
- **Torna la llum però no internet:** és el cas més feble. No té rellotge amb pila i demana l'hora per internet. Fins que no la sap, guarda unes 16 hores de lectures, i les perd si es torna a apagar.
- **Falla el sensor:** se salta aquella mesura. No s'inventa cap valor.
- **S'encalla el programa:** si passa 90 segons sense respondre, es reinicia sola.

**Per què es poden perdre 5 minuts:** les lectures van primer a la RAM, que és ràpida però s'esborra sense corrent. Només passen a la memòria flash, que es conserva, quan un enviament falla. No s'hi desen sempre perquè la flash es desgasta escrivint-hi.

## On posar-la

- Lluny del sol, dels radiadors i dels corrents d'aire.
- El sensor, separat de la placa tant com permeti el cable, perquè la placa s'escalfa una mica.
- On arribi bé el wifi de 2,4 GHz. No veu els de 5 GHz.

Per canviar-la de lloc, només cal desendollar-la i tornar-la a endollar. Al cap d'un parell de minuts, la llum ha d'estar apagada.

## El botó i les altres peces

El botó ara no fa res. La placa també té una llum de colors (RGB) i un emissor d'infrarojos, com el d'un comandament, que tampoc no es fan servir.

**Compte:** si el botó està premut mentre s'endolla, la placa entra en mode de gravació i no engega el programa. No s'espatlla res: cal desendollar-la i tornar-la a endollar sense tocar-lo.

Idees per al botó, si algun dia ve de gust:
- Una premuda: mesurar i enviar a l'instant, i ensenyar el resultat amb la llum de colors.
- Mantenir-lo premut 3 segons: apagar o activar els avisos de llum.
- Marcar un moment al gràfic, com «he obert la finestra». Caldria canviar també el servei i la web.

## Veure què diu, per USB

1. Connecta la placa a l'ordinador.
2. A Windows, fes doble clic a `veure-placa.bat`. A qualsevol sistema: `python eina.py`. Cal Python i `pip install pyserial`.
3. Cada minut hi surt una mesura, i cada 5, el resultat de l'enviament.

| Resultat de l'enviament | Significat |
| --- | --- |
| `200, correcte` | Cloudflare ho ha rebut |
| `401` | La clau de la placa no coincideix amb la de Cloudflare |
| Un número negatiu | No s'hi ha pogut connectar |

A la finestra es poden escriure ordres i prémer Retorn:

| Ordre | Què fa |
| --- | --- |
| `ESTAT` | Diu com va tot: wifi, hora, lectures pendents, últim enviament i llum |
| `TALLA` | Talla el wifi, per provar què passa |
| `FALLA` | Fa com si Cloudflare rebutgés les lectures |
| `TORNA` | Acaba qualsevol de les dues proves |

El port USB només el pot fer servir un programa alhora: cal tancar la finestra abans de gravar res a la placa. Tancar-la pot reiniciar la placa, però no és cap problema.

## Dades i privacitat

- L'enviament va xifrat i amb una clau. A la web, les dades de dins les pot veure tothom.
- Cloudflare guarda totes les lectures, minut a minut, sense esborrar-ne cap. Si una arriba dues vegades, només en guarda una.
- El sensor també pot mesurar la pressió, però no s'envia.
- El wifi i la clau són a la memòria de la placa sense xifrar. Abans de regalar-la o llençar-la, cal esborrar-la amb `pio run -t erase`.

## Què s'ha provat

El 24-12-2026, amb la placa real: uns quants enviaments seguits, 11 minuts sense wifi, un reinici sense wifi i 25 minuts d'enviaments rebutjats a propòsit, amb els dos flaixos de la llum. Es van recuperar totes les lectures desades. Els 6-7 dies i les 16 hores surten dels càlculs del programa, no d'una prova. Tampoc no s'ha comparat encara la temperatura amb un altre termòmetre.
