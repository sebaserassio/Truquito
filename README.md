# Truquito

Mini casino y juegos para amigos, cada uno desde su celular: Truco argentino, Blackjack, Ruleta europea y Dibuja y adivina, con cuentas y saldo ficticio. Sin dependencias, sin base de datos, funciona sin internet.

## Host (Android + Termux, de F-Droid)
    pkg install nodejs git
    git clone -b ccr-a3ef7b03-2sq6pq https://github.com/sebaserassio/truquito
    cd truquito && node server.js

## Jugar en la misma wifi / hotspot
Los demás abren `http://<ip-del-host>:3000`. El host usa `http://localhost:3000`.

## Jugar por internet (fuera de la LAN)
En otra sesión de Termux, con el server corriendo:

    pkg install cloudflared
    cloudflared tunnel --url http://localhost:3000

Imprime una URL `https://xxxx.trycloudflare.com`: pasala a tus amigos. Gratis, sin cuenta.

Alternativa: `pkg install openssh` y `ssh -R 80:localhost:3000 nokey@localhost.run`.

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
- **Blackjack**: mesa única contra la banca, hasta 6. Blackjack paga 3:2, la banca se planta en 17, se puede doblar. Sin split ni seguro. 30 s por jugada.
- **Ruleta europea**: mesa compartida, todas las apuestas (pleno, caballo, calle, cuadro, línea, docenas, columnas, chances simples). Rueda animada con bola y sonido. Giro sorteado por el server.
- **Dibuja y adivina**: 2 a 8 jugadores, uno dibuja y el resto adivina. Puntos por rapidez, pistas que se revelan, pozo opcional.

## Pantallas
Se adapta a celular parado y acostado (en horizontal usa dos columnas y la mesa de ruleta clásica), tablets y escritorio.

## Tests
`npm test` (usa `node --test`, sin instalar nada) valida las reglas de cada juego, los pagos, el escrow y los permisos.

## Recursos de terceros
Fuentes, confeti y cartas están copiados en el repo (ver `public/vendor/LICENSES.md`); no se necesita internet.
