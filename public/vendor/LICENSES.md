# Recursos de terceros (copiados en el repo para funcionar sin internet)

| Recurso | Licencia | Origen |
|---|---|---|
| Playfair Display (fuente) | SIL Open Font License 1.1 | @fontsource/playfair-display |
| Inter (fuente) | SIL Open Font License 1.1 | @fontsource/inter |
| canvas-confetti 1.9.4 | ISC | https://github.com/catdad/canvas-confetti |
| qrcode-generator 2.0.4 | MIT | https://github.com/kazuhikoarase/qrcode-generator |
| three.js r187 (`/vendor/three.min.js`, 3D en WebGL) | MIT (`three.LICENSE.txt`) | https://github.com/mrdoob/three.js (npm `three@0.187.0`) |
| Voz **Daniela** (es_AR, Piper `es_AR-daniela-high`) → clips de `/audio/voz/ar` | CC BY-SA 4.0 (dataset OpenSLR 61, *Crowdsourced high-quality Argentinian Spanish speech data set*) | https://www.openslr.org/61/ · modelo: https://huggingface.co/rhasspy/piper-voices (finetune de larcanio) |
| Voz **Claude** (es_MX, Piper `es_MX-claude-high`) → clips de `/audio/voz/mx` | Apache-2.0 | https://huggingface.co/spaces/HirCoir/Piper-TTS-Spanish · https://huggingface.co/rhasspy/piper-voices |
| Cartas de poker en SVG (`/img/cards`) | CC0 1.0 (dominio público) | @letele/playing-cards |

El reverso de las cartas (`/img/cards/back.svg`) y los palos de la baraja española del truco son dibujos propios.

`three.min.js` se generó una sola vez fuera del proyecto (no hay build): `npm i esbuild` en un directorio temporal y un `entry.js` que re-exporta `three` más `RoundedBoxGeometry`, `RoomEnvironment` y `mergeGeometries` de `examples/jsm`, compilado con
`esbuild entry.js --bundle --minify --format=iife --global-name=THREE --target=es2019 --legal-comments=none`. Se carga solo cuando una pantalla lo pide (`need3d()` en `core.js`); 740 KB (190 KB comprimido) y queda en caché del navegador.

**Clips de voz (`public/audio/voz`).** Son audios sintetizados con Piper (https://github.com/OHF-Voice/piper1-gpl, solo como herramienta de generación: no se distribuye) a partir de los modelos de arriba, para las frases fijas de `tools/voz/frases.js`. Los de `ar` se distribuyen bajo **CC BY-SA 4.0** (atribución al dataset OpenSLR 61 y a las voces de `rhasspy/piper-voices`; si se reutilizan, mantener esa licencia) y los de `mx` bajo **Apache-2.0**. Cómo regenerarlos: ver `tools/voz/generar.py` y `docs/audio-voces-y-chat.md`.
