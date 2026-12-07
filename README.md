# Truquito

Mini casino y juegos de cartas para amigos, cada uno desde su celular. Dinero **100% ficticio**. Un celular hace de servidor (Termux), los demás entran por wifi o por un link de internet. Sin dependencias, sin base de datos, sin build.

**Juegos:** Truco · Blackjack · Ruleta americana · Dibuja y adivina · Chinchón · Póker Texas Hold'em · Uno · La Vida (tablero). Todos con bots, voces que narran la partida, 3D y chat de voz opcional.

## Índice
| Documento | Qué encontrás |
|---|---|
| [README](README.md) (este) | Instalación en el celular, invitar amigos, cuentas, resumen de juegos |
| [docs/juegos.md](docs/juegos.md) | Reglas y opciones configurables de cada juego |
| [docs/arquitectura.md](docs/arquitectura.md) | Carpetas, tiempo real, plugins de juego, cuentas y saldo |
| [docs/audio-voces-y-chat.md](docs/audio-voces-y-chat.md) | Volúmenes (general / efectos / voces), voces narradas, chat de voz |
| [docs/diseno-y-3d.md](docs/diseno-y-3d.md) | Tokens de diseño, fichas, baraja, three.js y reglas de rendimiento |
| [docs/pruebas.md](docs/pruebas.md) | Cómo correr los tests y verificar la interfaz |
| [docs/qa-tactil.md](docs/qa-tactil.md) | Protocolo de QA de posiciones y toques (celular táctil) y trampas conocidas |
| [docs/decisiones.md](docs/decisiones.md) | Qué se decidió y por qué, qué falta verificar y qué le toca al dueño |
| [CLAUDE.md](CLAUDE.md) | Reglas del proyecto y decisiones del dueño (para quien programe, humano o IA) |
| [public/vendor/LICENSES.md](public/vendor/LICENSES.md) | Licencias de lo copiado de terceros |

## Dejarlo listo en el celular (una sola vez)
En **Termux** (de F-Droid):

    pkg install git
    git clone -b main https://github.com/sebaserassio/Truquito
    cd Truquito && bash instalar.sh

`instalar.sh` instala lo necesario y crea el acceso directo. Después, **sin escribir comandos**:
1. Instalá **Termux:Widget** (F-Droid) y poné el widget "Truquito" en el escritorio: **un toque** levanta el servidor, el link de internet y abre el navegador.
2. Android → Batería → Termux → "Sin restricciones" (para que no lo apague mientras jugamos).
3. En Chrome abrí `http://localhost:3000` → menú ⋮ → **Instalar app**: queda el ícono de Truquito a pantalla completa.

**No consume nada cuando no jugamos:** el servidor NO arranca solo; se prende con el toque y se **apaga solo a los 30 minutos sin actividad** (`IDLE_MIN=N` lo cambia, `0` lo desactiva), soltando el túnel y el bloqueo de batería. También podés terminar ya desde ⚙️ Panel admin → *Terminar la juntada*, o con `bash stop.sh`. Si abrís el ícono con el servidor apagado, aparece un aviso en vez de un error. (Arranque automático al prender el celu: solo si lo pedís, con `bash instalar.sh --boot`.)

Comandos por si querés hacerlo a mano: `bash run.sh` (arranca todo y abre el navegador), `bash stop.sh` (apaga). `TRUQUITO_NO_OPEN=1 bash run.sh` no abre el navegador.

## Actualizar a la última versión (celular que ya lo tiene instalado)
El widget corre lo que haya en la carpeta del proyecto, así que alcanza con actualizar esa carpeta (los saldos están en `data.json`, que Git ignora y no se toca). En Termux:

    cd ~/truquito && git fetch origin && git checkout -B main origin/main && git log --oneline -1

La carpeta se llama como la clonaste (en Termux las mayúsculas cuentan: `truquito` no es `Truquito`). Si no estás seguro, `ls ~` la muestra y `cat ~/.shortcuts/Truquito.sh` dice cuál usa el widget (la línea `cd <carpeta> && bash run.sh`). Pegá el comando entero, de una sola vez.

Si antes lo habías clonado con `-b ccr-…`, ese `checkout -B main` te pasa a `main`; desde ahí las próximas actualizaciones son solo `git pull`. **No hace falta volver a correr `instalar.sh`** (el widget y los scripts no cambiaron). Después apagá el servidor si estaba prendido y tocá el widget; en el navegador recargá la página (o cerrá y abrí la app instalada). Si `git` se queja de cambios locales, `git stash` y repetí.

## Invitar a los amigos
Botón **📲 Invitar amigos** en el inicio: muestra el **QR** y el link, y los manda por **WhatsApp** con un toque.
- **Internet** (cualquier lugar): lo da el túnel gratuito de Cloudflare (`cloudflared`, lo instala `instalar.sh`). El link cambia cada vez que se reinicia, pero el botón siempre muestra el actual.
- **Misma wifi / hotspot**: `http://<ip-del-celu>:3000`, también aparece en el botón.

## Cuentas y saldo
- Se entra con usuario + PIN. Si el usuario no existe, se crea con 1000 🪙 (`START_BALANCE=2000 node server.js` para cambiarlo).
- **El primer usuario que se registra es admin.** Desde "Panel admin" suma/resta/fija saldo, cambia PINs, nombra admins y baja un backup.
- Todo se guarda en `data.json` (junto al server). Se genera solo; al arrancar deja una copia en `data.json.bak`. **Hacé backup desde el panel de vez en cuando**: si borrás la carpeta en Termux se pierden los saldos. Para restaurar, copiá el backup como `data.json` antes de arrancar.
- Cada movimiento queda en un libro de cuentas (últimos 2000), visible en el panel.

## Sonido, voces y chat de voz
El botón **🔊** abre el panel de sonido con cuatro volúmenes que se guardan por usuario: **General**, **Efectos**, **Voces** (la narración de la partida) y **Chat de voz**, más "silenciar todo". Los juegos dicen en voz alta lo importante ("¡Truco!", "Sacó 7", "Sale el 17, negro"…) con la voz en español del propio celular (no usa internet).

El botón **🎙️** abre un chat de voz entre los jugadores (hasta 6, el audio va directo entre celulares). El micrófono solo lo permite el navegador por **https** (el link de internet) o en el celular que aloja; con `http://<ip>` en la wifi queda bloqueado. Detalles y límites en [docs/audio-voces-y-chat.md](docs/audio-voces-y-chat.md).

## Juegos
Cada juego tiene su **manual con buscador** (botón 📖 arriba, también en plena partida). Resumen; el detalle está en [docs/juegos.md](docs/juegos.md).
- **Truco** (1v1, 2v2, 3v3, bots, a 15 o 30): truco/retruco/vale cuatro, envido/real/falta, mazo. Sin flor. Ritmo Rápido/Normal/Animado. Apuesta opcional.
- **Blackjack**: mesa única contra la banca, hasta 8. Blackjack paga 3:2, la banca se planta en 17, se puede doblar.
- **Ruleta americana** (0 y 00): mesa compartida; se apuesta tocando directamente el centro, los bordes y las esquinas de cada número (con lupa para tocar con precisión), canasta y "Corona" de un toque. Rueda 3D con bola.
- **Dibuja y adivina**: 2 a 12 jugadores, uno dibuja y el resto adivina. Puntos por rapidez, pistas que se revelan, pozo opcional.
- **Uno**: 2 a 10 jugadores (con bots). Reglas oficiales por defecto; el host puede activar apilar +2, apilar +4, cruzar +2/+4 y +4 libre.
- **Chinchón**: baraja española, 2 a 4 jugadores (con bots). Escaleras, tercias, cerrar con 5 o menos, hasta 100 puntos.
- **Póker Texas Hold'em**: mesa única de 2 a 10 jugadores (con bots). Fichas = tu saldo (buy-in), ciegas a elección, botes laterales, all-in, showdown.
- **La Vida**: tablero 3D con dados, 2 a 8 jugadores (con bots). Comprar y vender propiedades, alquileres, construir, hipotecar, intercambios, cárcel y quiebra. La partida se guarda en disco.

## Pantallas
Se adapta a celular parado y acostado (en horizontal usa dos columnas), tablets y escritorio. El 3D usa WebGL (three.js, copiado en el repo); si el navegador no tiene WebGL, cada juego muestra su versión 2D.

## Tests
`npm test` (o `node --test test/*.test.js` para ver el resumen real; sin instalar nada) valida las reglas de cada juego, los pagos, el escrow, los permisos y las frases de voz. Ver [docs/pruebas.md](docs/pruebas.md).

## Recursos de terceros
Fuentes, confeti, QR, cartas de póker y three.js están copiados en el repo (ver `public/vendor/LICENSES.md`); no se necesita internet para jugar (el chat de voz por internet usa un servidor STUN público, ver docs).
