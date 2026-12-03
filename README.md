# Truquito

Truco argentino 1v1, 2v2 y 3v3 + Blackjack, con cuentas y saldo ficticio. Sin dependencias, sin base de datos.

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

## Incluye
Truco/Retruco/Vale cuatro, Envido/Real/Falta (con subidas), Mazo, a 15 o 30,
equipos con nombre, cambiar de equipo, reiniciar mano. Sin flor.

## Cuentas y saldo
- Se entra con usuario + PIN. Si el usuario no existe, se crea con 1000 🪙 (`START_BALANCE=2000 node server.js` para cambiarlo).
- **El primer usuario que se registra es admin.** Desde "Panel admin" suma/resta/fija saldo, cambia PINs, nombra admins y baja un backup.
- Todo se guarda en `data.json` (junto al server). Se genera solo; al arrancar deja una copia en `data.json.bak`.
  **Hacé backup desde el panel de vez en cuando**: si borrás la carpeta en Termux se pierden los saldos.
  Para restaurar, copiá el backup como `data.json` antes de arrancar.
- Cada movimiento queda en un libro de cuentas (últimos 2000), visible en el panel.

## Juegos
- **Truco**: el host puede fijar una apuesta por jugador. Se descuenta al empezar y cada humano del equipo ganador cobra el doble.
  Contra bots se gana/pierde 1x (los bots son "la casa"). Si el host termina la partida a medias, se devuelven las apuestas.
- **Blackjack**: mesa única contra la banca, hasta 6 jugadores. Blackjack paga 3:2, la banca se planta en 17, se puede doblar.
  Sin split ni seguro. 30 s por jugada (si no, se planta solo).
