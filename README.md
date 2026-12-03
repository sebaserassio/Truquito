# Truquito

Mini casino y juegos para amigos, cada uno desde su celular: Truco argentino, Blackjack, Ruleta europea y Dibuja y adivina, con cuentas y saldo ficticio. Sin dependencias, sin base de datos, funciona sin internet.

## Dejarlo listo en el celular (una sola vez)
En **Termux** (de F-Droid):

    pkg install git
    git clone -b ccr-a3ef7b03-2sq6pq https://github.com/sebaserassio/truquito
    cd truquito && bash instalar.sh

`instalar.sh` instala lo necesario y crea el acceso directo. Después, **sin escribir comandos**:
1. Instalá **Termux:Widget** (F-Droid) y poné el widget "Truquito" en el escritorio: **un toque** levanta el servidor, el link de internet y abre el navegador.
2. Android → Batería → Termux → "Sin restricciones" (para que no lo apague mientras jugamos).
3. En Chrome abrí `http://localhost:3000` → menú ⋮ → **Instalar app**: queda el ícono de Truquito a pantalla completa.

**No consume nada cuando no jugamos:** el servidor NO arranca solo; se prende con el toque y se **apaga solo a los 30 minutos sin actividad** (`IDLE_MIN=N` lo cambia, `0` lo desactiva), soltando el túnel y el bloqueo de batería. También podés terminar ya desde ⚙️ Panel admin → *Terminar la juntada*, o con `bash stop.sh`. Si abrís el ícono con el servidor apagado, aparece un aviso en vez de un error. (Arranque automático al prender el celu: solo si lo pedís, con `bash instalar.sh --boot`.)

Comandos por si querés hacerlo a mano: `bash run.sh` (arranca todo y abre el navegador), `bash stop.sh` (apaga). `TRUQUITO_NO_OPEN=1 bash run.sh` no abre el navegador.

## Invitar a los amigos
Botón **📲 Invitar amigos** en el inicio: muestra el **QR** y el link, y los manda por **WhatsApp** con un toque.
- **Internet** (cualquier lugar): lo da el túnel gratuito de Cloudflare (`cloudflared`, lo instala `instalar.sh`). El link cambia cada vez que se reinicia, pero el botón siempre muestra el actual.
- **Misma wifi / hotspot**: `http://<ip-del-celu>:3000`, también aparece en el botón.

## Cuentas y saldo
- Se entra con usuario + PIN. Si el usuario no existe, se crea con 1000 🪙 (`START_BALANCE=2000 node server.js` para cambiarlo).
- **El primer usuario que se registra es admin.** Desde "Panel admin" suma/resta/fija saldo, cambia PINs, nombra admins y baja un backup.
- Todo se guarda en `data.json` (junto al server). Se genera solo; al arrancar deja una copia en `data.json.bak`.
  **Hacé backup desde el panel de vez en cuando**: si borrás la carpeta en Termux se pierden los saldos.
  Para restaurar, copiá el backup como `data.json` antes de arrancar.
- Cada movimiento queda en un libro de cuentas (últimos 2000), visible en el panel.

## Juegos
Cada juego tiene su **manual con buscador** (botón 📖 arriba, también en plena partida) con qué se puede y qué no.
- **Truco** (1v1, 2v2, 3v3, bots, a 15 o 30): truco/retruco/vale cuatro, envido/real/falta, mazo. Sin flor. El host puede fijar una apuesta por jugador: cada humano del equipo ganador cobra el doble (contra bots, 1x). Si el host termina a medias, se devuelve.
- **Blackjack**: mesa única contra la banca, hasta 8. Blackjack paga 3:2, la banca se planta en 17, se puede doblar. Sin split ni seguro. 30 s por jugada.
- **Ruleta europea**: mesa compartida, todas las apuestas (pleno, caballo, calle, cuadro, línea, docenas, columnas, chances simples). Rueda animada con bola y sonido. Giro sorteado por el server.
- **Dibuja y adivina**: 2 a 12 jugadores, uno dibuja y el resto adivina. Puntos por rapidez, pistas que se revelan, pozo opcional.
- **Uno**: 2 a 10 jugadores (con bots). Reglas oficiales: +4 solo sin cartas del color, cantar UNO o te cazan, robar y jugar o pasar.
- **Chinchón**: baraja española, 2 a 4 jugadores (con bots). Escaleras, tercias, cerrar con 5 o menos, hasta 100 puntos.
- **Póker Texas Hold'em**: mesa única de 2 a 10 jugadores (con bots). Fichas = tu saldo (buy-in), ciegas a elección, botes laterales, all-in, showdown. Bots con simulación de equidad.
- **La Vida**: juego de tablero con dados, 2 a 8 jugadores (con bots). Comprar y vender propiedades, alquileres, construir, hipotecar, intercambios, cárcel y quiebra. Tema argentino propio. La partida se guarda en disco.

## Pantallas
Se adapta a celular parado y acostado (en horizontal usa dos columnas y la mesa de ruleta clásica), tablets y escritorio.

## Tests
`npm test` (usa `node --test`, sin instalar nada) valida las reglas de cada juego, los pagos, el escrow y los permisos.

## Recursos de terceros
Fuentes, confeti y cartas están copiados en el repo (ver `public/vendor/LICENSES.md`); no se necesita internet.
