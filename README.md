# Truquito

Truco argentino 1v1, 2v2 y 3v3. Sin dependencias.

## Host (Android + Termux, de F-Droid)
    pkg install nodejs git
    git clone -b ccr-3f06e81f-74h1qc https://github.com/sebaserassio/truquito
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
