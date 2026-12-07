# Decisiones, contexto y pendientes

Bitácora para quien retome el proyecto (persona o agente) sin haber estado en las conversaciones. Complementa a [CLAUDE.md](../CLAUDE.md): allí están las reglas vigentes; acá, **por qué** son así y qué falta. Última actualización: 2026-12-07.

## Quién es el dueño y cómo se usa
- **Proyecto personal y privado, para jugar con amigos, sin un centavo de presupuesto:** todo lo que se agregue tiene que ser gratis (librerías con licencia libre copiadas al repo, nada de servicios pagos ni cuentas de terceros). Cuando hay una opción mejor y gratis, se prefiere a la primera; no se le pide al dueño probar para después corregir.
- El servidor corre en un **Samsung S20 FE con Termux** (el widget "Truquito" levanta `run.sh`). El dueño también juega desde ese mismo celular, así que el navegador del host dibuja el 3D. Los amigos entran por wifi o por el link del túnel de Cloudflare.
- Prefiere mensajes cortos y directos en español, y que le digan lo que debe saber, no lo que quiere escuchar. Programa en PowerBuilder, Node, Java, React y SQL.
- Pidió "calidad": diseños bonitos, 3D cuando se pueda, buena animación y tiempos, "todo prolijo", y que se **verifique** (capturas, partidas reales, tiempos) antes de dar algo por terminado.

## Decisiones tomadas (2026-12-07)
| Tema | Decisión | Por qué |
|---|---|---|
| Ramas | `main` es la rama estable; cada sesión trabaja en `claude/…` y se fusiona a `main`. Se borran las ramas `ccr-*`. | Había 3 ramas `ccr-*` con distinto contenido y la rama por defecto era la más vieja. |
| Volúmenes | Cuatro volúmenes separados (general, efectos, voces, chat) y "silenciar todo". | Pedido: efectos por un lado, voz por otro, más el general. |
| Voces | Todos los juegos narran lo importante con frases cortas (≤ 45 caracteres), con la voz del celular. Nunca se dice antes de verse, nunca lleva info oculta. | Pedido: que cuenten qué pasa ("X tira los dados", "Sacó 6", "Paga 50 a Ana por Palermo") sin textos largos, a tiempo y sin pisarse. |
| Ritmo | Truco y Uno tienen Rápido (el de antes) / **Normal (por defecto, ×2)** / Animado (×3,2), elegido por el host. | "Es muy rápido y aburrido": hay que dar tiempo para disfrutar. Los demás juegos ya tenían esperas propias. |
| Uno | Las reglas de la casa (apilar +2, apilar +4, cruzar, +4 libre) son opciones del host y **por defecto están apagadas (reglas oficiales)**. | El dueño pidió poder configurarlas "sin arruinar" la partida; el comportamiento anterior no cambia si nadie las activa. |
| Ruleta | **Americana, 38 casilleros (0 y 00)**, con canasta 0-00-1-2-3. | Pedido explícito del dueño ("la que tiene 0 y 00 y permite coronar"). Se sabe que sube la ventaja de la casa; el dinero es ficticio. Coronar se puede en cualquier ruleta, no depende del doble cero. |
| Coronar | Apostar tocando directamente **cada posición alrededor de un número**: centro (pleno), bordes (caballo, 2 números), esquinas (cuadro, 4), borde exterior (calle 3, línea 6). Una lupa muestra las 12 posiciones. El botón "Corona" que las pone todas de un toque es un **extra opcional**. | Lo explicó con una imagen de la mesa con fichas en todas las posiciones (unidades = cantidad de números que cubre cada apuesta: 1, 2, 4, 3, 6). |
| Chat de voz | WebRTC en malla, gratis, sala única, tope 6, solo por https/localhost. Usa STUN público de Google (única excepción a "sin servicios externos"; apagable con `VOICE_STUN=""`). Sin TURN. | El dueño lo pidió "si es liviano, gratis y no requiere mucho"; es P2P, así que el celular servidor solo hace de cartero de señales. |
| Calidad de la voz | Se usa la voz del celular con un puntaje de calidad (neuronal/de red > normal > robótica), respaldo local si la de red falla, selector de voz y velocidad en el panel 🔊. | Es personal, privado y sin presupuesto: todo gratis. Las voces neuronales abiertas (Piper, Kokoro) no se pueden bajar desde el entorno (Hugging Face bloqueado), pesan mucho en el navegador y, con nombres/montos dinámicos, dejarían dos voces mezcladas. Si algún día se quiere más calidad: pregrabar los cantos fijos con una voz neuronal y abrir `huggingface.co` con permiso del dueño. |
| 3D | three.js copiado en `public/vendor` (MIT) para rueda de ruleta y tablero/dados de La Vida; el resto con CSS 3D. Con respaldo 2D si no hay WebGL. | "Celulares viejos no hay, todo en navegador; si no es un consumo grande, dale a lo mejor." El servidor no dibuja nada: solo sirve archivos. |
| Permisos del dueño | Autorizó librerías externas y crear/borrar/cambiar ramas. | Aun así, en el entorno de la nube el proxy solo deja llegar a npm y GitHub (Kenney, Poly Haven, OpenGameArt, jsDelivr y Google Fonts están bloqueados) y rechaza borrar ramas y cambiar la rama por defecto. Si hace falta otro host, se pide abrirlo con permiso explícito. |

## Pendiente del dueño (no lo puede hacer un agente desde la nube)
1. En GitHub → Settings → Branches: poner `main` como rama por defecto y borrar `ccr-3f06e81f-74h1qc`, `ccr-3269e22e-axnw6c` y `ccr-a3ef7b03-2sq6pq`. Todo su contenido ya está en `main`.
2. En el celular: pasar la copia local a `main` (ver "Actualizar en el celular" en el [README](../README.md)).

## Sin verificar en un dispositivo real
Todo se probó con Chromium de pruebas (WebGL por software, sin GPU real). Falta:
- fps, calor y batería del 3D (ruleta y La Vida) en el S20 FE;
- el chat de voz entre celulares reales por internet (sin TURN puede no conectar con algunas redes móviles);
- la lupa y el toque directo de la ruleta con un dedo (se probó con mouse);
- Blackjack con 8 jugadores en celular: las cartas quedan chicas (24–33 px) y lo que se lee es el total.

## Cómo se trabajó (para repetirlo)
- Cambios grandes: se repartieron en **agentes en paralelo, uno por juego**, con archivos asignados (cada uno su `public/css/games/<juego>.css`, su cliente y su server) y puertos de prueba propios, y un solo agente dueño de los archivos compartidos (`core.js`, `app.css`, `manual.js`). Después, revisión cruzada: carga limpia de cada pantalla sin errores de consola, capturas, y toda la suite.
- Cada juego se verificó con **partidas reales con bots a velocidad real**, capturas en 7 tamaños y, para la voz, el simulador `test/support/speech-stub.js` (sin descartes, sin superposición, latencia < 2,5 s).
- Trampas conocidas: (1) `/games.js` carga **todos** los plugins en cada página, así que ningún plugin puede usar `THREE` al cargarse (un error así rompe la consola de toda la app); (2) levantar el server de prueba sin `VIDA_FILE` ensucia el repo con `data-vida.json`; (3) un test de persistencia de La Vida fallaba al azar porque no volvía a tirar los dados cuando el humano caía donde no había decisión (corregido); (4) `npm test` muestra "tests 1" porque es el resumen del índice, pero ejecuta toda la suite (ver [pruebas](pruebas.md)).

## Ver también
[README](../README.md) · [juegos](juegos.md) · [arquitectura](arquitectura.md) · [audio, voces y chat](audio-voces-y-chat.md) · [diseño y 3D](diseno-y-3d.md) · [pruebas](pruebas.md)
