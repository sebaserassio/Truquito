# Truquito (LAN)

Truco argentino para 2 o 4 jugadores. Sin dependencias, sin internet.

## Host (celular con Android)
1. Instalá **Termux** (F-Droid).
2. `pkg install nodejs git`
3. `git clone https://github.com/sebaserassio/truquito && cd truquito`
   (rama: `git checkout ccr-3f06e81f-74h1qc`)
4. `node server.js` → muestra las URLs.

## Jugadores
Misma wifi (o hotspot del host) → abrir `http://<ip-del-host>:3000` en el navegador.
El host también juega abriendo `http://localhost:3000`.

Si Termux no muestra la IP: Ajustes > Wi‑Fi > tu red, o `ifconfig`.

## Incluye
Truco/Retruco/Vale cuatro, Envido/Real/Falta (con subidas), Mazo, a 15 o 30. Sin flor.
