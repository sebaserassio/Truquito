# Recursos de terceros (copiados en el repo para funcionar sin internet)

| Recurso | Licencia | Origen |
|---|---|---|
| Playfair Display (fuente) | SIL Open Font License 1.1 | @fontsource/playfair-display |
| Inter (fuente) | SIL Open Font License 1.1 | @fontsource/inter |
| canvas-confetti 1.9.4 | ISC | https://github.com/catdad/canvas-confetti |
| qrcode-generator 2.0.4 | MIT | https://github.com/kazuhikoarase/qrcode-generator |
| three.js r187 (`/vendor/three.min.js`, 3D en WebGL) | MIT (`three.LICENSE.txt`) | https://github.com/mrdoob/three.js (npm `three@0.187.0`) |
| Cartas de poker en SVG (`/img/cards`) | CC0 1.0 (dominio público) | @letele/playing-cards |

El reverso de las cartas (`/img/cards/back.svg`) y los palos de la baraja española del truco son dibujos propios.

`three.min.js` se generó una sola vez fuera del proyecto (no hay build): `npm i esbuild` en un directorio temporal y un `entry.js` que re-exporta `three` más `RoundedBoxGeometry`, `RoomEnvironment` y `mergeGeometries` de `examples/jsm`, compilado con
`esbuild entry.js --bundle --minify --format=iife --global-name=THREE --target=es2019 --legal-comments=none`. Se carga solo cuando una pantalla lo pide (`need3d()` en `core.js`); 740 KB (190 KB comprimido) y queda en caché del navegador.
