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
| Ritmo | Truco y Uno tienen Rápido / **Normal (por defecto, ×2)** / Animado (×3,2), elegido por el host. En el Truco, Rápido es ×0,65 (el bot responde en ~1,5 s; el dueño pidió que "rápido sea rápido de verdad"); en el Uno, Rápido es ×1 (~1,3 s). El dueño aclaró que lo que quería con "tiempos" era mejorar la animación durante la espera: queda para más adelante. | "Es muy rápido y aburrido": hay que dar tiempo para disfrutar. Los demás juegos ya tenían esperas propias. |
| Uno | Las reglas de la casa (apilar +2, apilar +4, cruzar, +4 libre) son opciones del host y **por defecto están apagadas (reglas oficiales)**. | El dueño pidió poder configurarlas "sin arruinar" la partida; el comportamiento anterior no cambia si nadie las activa. |
| Ruleta | **Americana, 38 casilleros (0 y 00)**, con canasta 0-00-1-2-3. | Pedido explícito del dueño ("la que tiene 0 y 00 y permite coronar"). Se sabe que sube la ventaja de la casa; el dinero es ficticio. Coronar se puede en cualquier ruleta, no depende del doble cero. |
| Coronar | Apostar tocando directamente **cada posición alrededor de un número**: centro (pleno), bordes (caballo, 2 números), esquinas (cuadro, 4), borde exterior (calle 3, línea 6). Una lupa muestra las 12 posiciones. El botón "Corona" que las pone todas de un toque es un **extra opcional**. | Lo explicó con una imagen de la mesa con fichas en todas las posiciones (unidades = cantidad de números que cubre cada apuesta: 1, 2, 4, 3, 6). |
| Chat de voz | WebRTC en malla, gratis, sala única, tope 6, solo por https/localhost. Usa STUN público de Google (única excepción a "sin servicios externos"; apagable con `VOICE_STUN=""`). Sin TURN. | El dueño lo pidió "si es liviano, gratis y no requiere mucho"; es P2P, así que el celular servidor solo hace de cartero de señales. |
| Calidad de la voz | Se usa la voz del celular con un puntaje de calidad (neuronal/de red > normal > robótica), respaldo local si la de red falla, selector de voz y velocidad en el panel 🔊. | Es personal, privado y sin presupuesto: todo gratis. Las voces neuronales abiertas (Piper, Kokoro) no se pueden bajar desde el entorno (Hugging Face bloqueado), pesan mucho en el navegador y, con nombres/montos dinámicos, dejarían dos voces mezcladas. Si algún día se quiere más calidad: pregrabar los cantos fijos con una voz neuronal y abrir `huggingface.co` con permiso del dueño. |
| Voz neuronal (cantos) | Se pregrabaron con Piper (gratis) las 122 frases fijas en dos voces (Daniela AR por defecto, Claude MX) y se reproducen como clips; lo dinámico sigue con la voz del celular. Elegible en el panel 🔊. | El dueño pidió "si es gratuito y queda mejor, sí". Se habilitó `huggingface.co` en un entorno propio (`truquito`) con su autorización para bajar los modelos. No se pudo escuchar el resultado desde el entorno de desarrollo: por eso se dejan las dos voces y la del celular a elección. |
| Gráficos | Selector Automática / Alta / Liviana / Sin 3D en el panel 🔊; en Automática baja solo a liviana si el 3D va lento. | El dueño todavía no probó el 3D en el S20 FE; así puede ajustarlo sin pedirnos un cambio. |
| 3D | three.js copiado en `public/vendor` (MIT) para rueda de ruleta y tablero/dados de La Vida; el resto con CSS 3D. Con respaldo 2D si no hay WebGL. | "Celulares viejos no hay, todo en navegador; si no es un consumo grande, dale a lo mejor." El servidor no dibuja nada: solo sirve archivos. |
| Permisos del dueño | Autorizó librerías externas y crear/borrar/cambiar ramas. | Aun así, en el entorno de la nube el proxy solo deja llegar a npm y GitHub (Kenney, Poly Haven, OpenGameArt, jsDelivr y Google Fonts están bloqueados) y rechaza borrar ramas y cambiar la rama por defecto. Si hace falta otro host, se pide abrirlo con permiso explícito. |

## Ronda de QA táctil (2026-12-07, después de que el dueño probó en el S20 FE)
Reportó: la ruleta con fichas mal puestas y el selector de ritmo que "no se nota". Se corrigió, y como los rediseños no se habían verificado con toque real, se hizo una pasada de QA por juego (protocolo en [qa-tactil.md](qa-tactil.md)). Lo que se encontró y arregló:
- **Ritmo:** funcionaba pero la diferencia era mínima (Normal ×1,7 ≈ +0,6 s sobre Rápido). Ahora ×1 / ×2 / ×3,2 y el selector muestra cuánto tardan los bots.
- **Ruleta:** fichas corridas (regla vieja de `app.css`); el centro del 0/00 apostaba caballo; calle/línea/canasta apostaban la docena; la lupa abierta con "mantener apretado" ponía una apuesta fantasma al soltar y saltaba 10 px al tocar; círculos que se pisaban en la lupa; rueda 2D cortada. Verificado: 161 posiciones de ficha, 161/161 toques y 363 posiciones de la lupa correctos en 6 tamaños.
- **Truco/Chinchón:** ficha central "espejada" (`.coin` de `app.css`), historial ilegible, las cartas tapaban los botones de canto al repartir, tap con 9–14 px de movimiento no jugaba, nombres y mesa de 6 en 360×640, botones de <32 px.
- **Uno:** nombres de oponentes invisibles (`max-width` en `em`), el `click` ajustado por Chrome jugaba la carta vecina (ahora se resuelve con las coordenadas del dedo), solapes con 7–10 jugadores en horizontal.
- **Blackjack:** las fichas ganadoras volaban a la esquina (0,0) (destino `display:none`); cartas chicas con 8 jugadores: ahora tu mano se ve grande en el dock; z-order de chapas y totales.
- **Póker:** scroll horizontal en 412 px, botones de acción de 25 px (regla de `app.css`), apuesta tapada, fichas ganadoras corridas 3–7 px, etiqueta detrás del dock en 360×640.
- **La Vida:** tocar un casillero del 3D no abría la ficha en táctil (el `click` sintetizado cerraba el modal; ahora 160/160 correctos) y la ventana abierta se redibujaba 18 veces en 12 s.
- **Dibuja:** 12 colores de 21 px en horizontal (el dock en fila los encogía).
- **Inicio/header:** nombre de 12 letras + saldo de 7 cifras se cortaba sin puntos suspensivos; panel 📲 en horizontal.

## Truco migrado al molde de plugin (2026-12-07)
- El Truco ya no vive en `server.js`: es `games/truco.js` (server) + `public/js/games/truco.js` (cliente, `registerGame` con `k:'truco'`, manual incluido) + `public/css/games/truco.css`. Rutas `/g/truco/events|state|act`; unirse es la acción `join` de `act`. Las rutas viejas `/events`, `/state`, `/act`, `/join` ya no existen. Comportamiento (reglas, bots, ritmo, voces, escrow) idéntico; los errores de `join` ahora salen como 400 con texto (antes 401/403).
- Efecto visible: el tile del Truco ya no es el primero del inicio ni la primera pestaña del manual (los plugins se cargan por orden alfabético de archivo, después de Blackjack, Ruleta y Dibuja).
- `/audio/` (clips de voz mp3) se sirve con caché de 7 días y el service worker lo cachea como `/vendor` e `/img`.
- Cosmético resuelto: con 6 jugadores en 360×640 la mano del Truco ahora entra sin scroll (el escenario toma el alto que sobra en vertical bajo).

## Ronda de cierre de cosméticos y cambios del dueño (2026-12-07, tarde)
Con las respuestas del dueño se hizo: **Truco migrado a módulo** (`games/truco.js`, rutas `/g/truco/*`, cliente en `public/js/games/truco.js`), **selector de gráficos** (`Gfx`), **voz neuronal pregrabada**, orden fijo de juegos (`GAME_ORDER` en `core.js`: Truco primero) y los cosméticos abiertos:
- **Ruleta acostada chica (667×375):** la mesa ocupa todo el ancho (casillero de 46×39 px) y los bordes/esquinas se tocan directo (161/161 posiciones en 6 tamaños). Calle y línea sobre las docenas: zona de 10 px.
- **Header en horizontal bajo:** botones de 40×36 px (antes 36×28) sin mover el contenido de los juegos; a ≤380 px las píldoras se compactan y "Maximiliano1" ya no se corta.
- **Uno:** chapas sin solape con 8–9 oponentes en horizontal; el segundo toque sobre la carta levantada se resuelve con la inversa de su transform (0 errores en ~1000 puntos por tamaño); el lobby entra sin scroll en 412×915.
- **Blackjack 8 jugadores:** el centro del semicírculo sube hacia la banca; cartas de 25,8 px (360×640) y 30,3 px (932×430).
- **La Vida:** marco de madera y rótulos del respaldo CSS corregidos; insignias de 8 peones en rejilla. Truco 6 jugadores en 360×640 entra sin scroll.

## Reglas nuevas del Truco: pies del envido, punta y hacha y mano cortada (2026-12-07)
- **Envido solo para los "pies"** (pedido textual del dueño): con 4 o 6 jugadores solo cantan envido los dos últimos en jugar la mano (3º y 4º con 4; 5º y 6º con 6). Interpretación aplicada: se canta en el turno propio y antes de cerrar la 1ª baza, solo siendo pie; **responde únicamente el pie del equipo rival** (por eso el cartel dice "responde X"); cuando te cantan truco solo un pie puede cantar envido antes de contestar. Truco/retruco/vale cuatro no cambian. Con 2 jugadores nada cambia.
- **Mano cortada:** si la baza en juego ya es imposible de ganar para el rival según lo que se vio en la mesa (nunca según manos ocultas) y eso decide la mano, termina ahí y los demás no tiran. Casos raros resueltos: el primer 1 de espadas de la mano no corta (no decide la mano); un empate de poder entre equipos distintos no corta; la baza cerrada se registra con las cartas jugadas hasta ahí. Sin frase de voz nueva.
- **Punta y hacha:** modo opcional (apagado por defecto) para 2v2 y 3v3, **configurable** porque el dueño no recuerda el detalle exacto y varía por región. Fuentes consultadas: https://www.lacapital.com.ar/informacion-general/como-jugar-al-truco-las-reglas-del-juego-cartas-mas-popular-la-argentina-n2626548.html y https://turismo.buenosaires.gob.ar/en/article/get-tricks-%E2%80%9Ctruco%E2%80%9D (se juega 1 contra 1 "a partir de los 5 puntos hasta los 25, una mano sí y una no"; también pica-pica). Respuestas del dueño: un duelo por pareja, cada duelo una mano completa, los puntos "se pueden sumar o solo la diferencia" (opción `score`). Elegibles: desde 5/6/10, cuándo (algún equipo / los dos), hasta (múltiplos de 5 menores al objetivo), sum/diff. Decisiones mías: los duelos de una ronda van en secuencia; los puntos van a un acumulador y se aplican al final (no se gana a mitad de ronda; si pasan los dos del objetivo gana el de más puntos); el mano de la mesa rota después de cada ronda de duelos igual que después de una mano normal; en un duelo los dos duelistas son "pies" (1 contra 1).
- Frases de voz nuevas (clips por generar): "Punta y hacha", "Duelo 1 de 2", "Duelo 2 de 2", "Duelo 1 de 3", "Duelo 2 de 3", "Duelo 3 de 3".
- Pendiente conocido (no es de esta tarea): en horizontal ancho y alto (1180×820) el Truco ya se pasaba ~40 px de alto con la mano levantada, con o sin punta y hacha.

## Abierto (cosmético; ningún bug de toque conocido)
- **Blackjack con 8 jugadores en 360×640:** las cartas de la mesa miden ~27 px (no llegó a 30: el límite son los asientos de los costados; habría que rediseñar la disposición). El total y tu mano grande en el dock se leen bien.
- **Póker en horizontal bajo (667×375):** 13–16 px de overflow vertical (ya estaba antes).
- **Uno:** el lobby en 360×640 todavía necesita scroll; en horizontal bajo la verificación del segundo toque es solo geométrica (la prueba con toque real fue inestable ahí).
- **La Vida:** con 8 peones apilados en la vista lejana las insignias 3D miden 6–8 px (no se pisan, pero son chicas); en 360×640 dos tarjetas de jugador quedan bajo el dock (se alcanzan con scroll).
- **Voces:** no se pudo escuchar el resultado de los clips desde el entorno de desarrollo (sin salida de audio): falta la opinión del dueño sobre Daniela y Claude. Las frases con nombres o montos siguen con la voz del celular (mezcla de voces en Póker, Blackjack, Chinchón, Vida y Dibuja).
- **3D en el S20 FE:** sin probar todavía; el selector Gráficos (Automática/Alta/Liviana/Sin 3D) está para ajustarlo. Medido por software: liviana renderiza 4–12× más rápido que alta.
- Un HTTP 400 en consola visto una sola vez en tablet con movimiento reducido, no reproducido.

## Cómo actualizar el celular del dueño (Termux)
Su copia está en `~/truquito` (minúscula; el widget `~/.shortcuts/Truquito.sh` hace `cd ~/truquito && bash run.sh`) y ya está en la rama `main`. Para traer cambios: `cd ~/truquito && git pull`, apagar el servidor (widget "Truquito-apagar" o `bash stop.sh`), tocar el widget y recargar la app. No hace falta correr `instalar.sh` salvo que cambie ese script. Los saldos viven en `data.json` (Git lo ignora).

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
