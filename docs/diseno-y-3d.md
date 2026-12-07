# Diseño, fichas, baraja y 3D

Guía de los estilos y de los recursos visuales: los tokens de diseño, cómo se reparten los CSS por juego, las fichas, la baraja española, three.js y la accesibilidad de movimiento. Las reglas de calidad visual y responsive están en [CLAUDE.md](../CLAUDE.md).

## Tokens de diseño (`public/css/app.css`, `:root`)

Todo color, radio, sombra y tiempo de movimiento sale de estas variables. Cambiar una acá cambia toda la app.

| Grupo | Variables | Valores |
|---|---|---|
| Paño, oro y madera | `--felt`, `--felt2`, `--felt3` | `#0b3d2e`, `#06261c`, `#0f5a42` |
| | `--gold`, `--gold2`, `--gold3`, `--ink` | `#f0cf6b`, `#b8902c`, `#fff3c2`, `#14110b` |
| | `--wood`, `--wood2`, `--wood3`, `--cream` | `#3b2410`, `#5a3a1a`, `#a8743a`, `#fffdf6` |
| Estado | `--red`, `--green`, `--bad` | `#c4162a`, `#5ed17d`, `#ff8a8a` |
| Vidrio y filetes | `--glass`, `--glass2`, `--line`, `--line2` | `#0008`, `#0006`, dorado con alfa 33 %, 55 % |
| Tipografía | `--serif`, `--sans` | Playfair Display; Inter (con respaldos del sistema) |
| Radios | `--r-sm`, `--r`, `--r-lg` | 10 px, 14 px, 20 px |
| Sombras | `--sh1`, `--sh2`, `--sh3`, `--glow` | sombras en capas (contacto y ambiente); brillo dorado |
| Movimiento | `--ease`, `--spring`, `--t1`, `--t2`, `--t3` | micro 150 ms, 250 ms, eventos 400 ms |
| Capas | `--z-dock`, `--z-modal`, `--z-toast` | 5, 80, 90 |

**Movimiento reducido (global).** `app.css` (cerca de la línea 469) tiene un `@media (prefers-reduced-motion: reduce)` que reduce todas las animaciones y transiciones a 0,01 ms y oculta `#ambient` (los palos flotantes del login y del inicio).

## CSS por juego

- Cada juego tiene su archivo en `public/css/games/<k>.css`. Su color en el inicio va en `.tile.<k>`.
- `GET /games.css` concatena todos los archivos de `public/css/games/` **en orden alfabético**, y `public/index.html` lo carga después de `app.css`. Por eso las reglas de un juego pisan a las de `app.css` si tienen la misma especificidad.
- Orden resultante: `_chips.css`, `_deck-es.css`, `blackjack.css`, `chinchon.css`, `dibuja.css`, `poker.css`, `roulette.css`, `truco.css`, `uno.css`, `vida.css`. El guion bajo ordena antes que las minúsculas, por eso los dos archivos compartidos (`_`) van primero.
- Prefijos de clase por juego, para no chocar: `.bj*` (Blackjack), `.ch*` (Chinchón), `.pk*` y `.ps*` (Póker), `.u*` y `.ucard`/`.ufly` (Uno), `.vd*` (La Vida), `.tr*` (Truco), `.lens`/`.rc`/`.lc` (Ruleta), `.dr*` (Dibuja).
- Los tiles de los juegos de la raíz (`truco`, `bj`, `rl`, `dr`; el del Truco quedó en `app.css` aunque ya es plugin) están en `app.css`. `dibuja.css` y `roulette.css` repiten `.tile.dr` y `.tile.rl`, así que el que carga último gana.
- `CLAUDE.md`: no editar `app.css` salvo arreglos compartidos. Lo específico de un juego va en su archivo.

## Fichas (`public/css/games/_chips.css`)

Fichas de casino en CSS puro, sin imágenes. Las comparten Póker, Blackjack y Ruleta. El comentario del principio del archivo documenta cada clase, así que ese comentario es la referencia. Resumen:

- **Ficha suelta.** `<button class="chip v100 sel">100</button>`. `.sel` la marca como elegida (sube y se dibuja en dorado). `.chip.mini` mide 32 px.
- **Denominaciones.** La clase `vN` solo cambia el color: `v1`, `v5`, `v10`, `v25`, `v50`, `v100`, `v500`, `v1000`, `v5000`, `v10000`, `v25000`, `v100000`.
- **Tamaño y color.** `--d` es el diámetro (por defecto 50 px). `--c` es el cuerpo, `--c2` las muescas del borde, `--tc` el texto y `--amb` la sombra de contacto.
- **Ficha plana.** `.chip.flat` es un disco aplastado (56 % de alto), sin texto. Sirve para apilar sobre el paño.
- **Pila.** `.stack` con hasta 12 fichas hijas. `--n` es la cantidad y `--sd` el tamaño (34 px por defecto). `.stack.drop` hace que la última ficha caiga con rebote. Una fila de pilas va en `.stacks`.
- **Ficha volando.** `.chip.fly` se anima con CSS. Usa `--dx`, `--dy`, `--dur`, `--delay` y `--arc` (28 px por defecto). Se queda en el destino hasta que el JS la quita (`animationend`).

Helpers en `public/js/core.js`: `CHIPS = [10, 50, 100, 500, 1000]`, `chipLbl(v)` (1000 se muestra como "1K"), `chipBtn(v, sel, fn)` y `miniChip(monto)`.

## Baraja española (`public/js/games/_deck-es.js` y `_deck-es.css`)

Baraja de 40 cartas dibujada en SVG por código, sin archivos. La usan Truco (`public/js/games/truco.js`) y Chinchón (`public/js/games/chinchon.js`). Expone `window.DeckES`:

- `card(c, cls, attrs)`: carta boca arriba. `c` es `{n, s, id}`.
- `back(cls)`: reverso.
- `flip(c, cls)`: carta de dos caras, para girarla en 3D. Clase `.up` = boca arriba.
- `sym(palo)`: ícono del palo, como `<svg>` con `<use href="#es-<palo>">`. Los símbolos están definidos en un SVG oculto (`#es-defs`).
- `ensure()`: inserta una sola vez ese SVG de símbolos en el `body`. Truco lo llama al armar la mesa (`trBuild`).
- `SUITS`, `INK`, `EMOJI` y `label` son datos auxiliares.

El tamaño lo da `--cw` (ancho de la carta). El alto es 1,5 veces el ancho. CSS: `.ec` (carta), `.ec-back`, `.ecf` (contenedor de dos caras con `preserve-3d`), `.ecf-f` y `.ecf-b` (caras).

## three.js (`/vendor/three.min.js`)

- **Versión y licencia.** three.js r187, MIT. `three.min.js` pesa unos 740 KiB (757 790 bytes). Es un bundle propio generado una sola vez fuera del repo con esbuild; el procedimiento está en `public/vendor/LICENSES.md`.
- **Carga.** Solo cuando una pantalla la pide, con `need3d()` (`public/js/core.js`):
  - Si el navegador no tiene WebGL (`webgl2` o `webgl`), resuelve `false`.
  - Si `window.THREE` ya existe, resuelve `true`.
  - Si no, agrega un `<script src="/vendor/three.min.js">`. La promesa se guarda en `_3d`, así que se carga una sola vez. Si la carga falla, `_3d` vuelve a `null` y se puede reintentar.
- **Quién lo usa.** Cada juego decide: `await need3d()` da 3D, y si da `false`, la versión de respaldo.
  - **La Vida**: `public/js/games/vida3d.js` (módulo `VG`: tablero, peones, casas y hoteles, dados y cartas). `vida.js` elige el modo con `vd.gl`. Con `localStorage.vdcss = '1'` fuerza el tablero CSS.
  - **Ruleta**: `public/js/roulette.js`. `rlWheelInit()` intenta `rl3Build()` (rueda three.js en un canvas `#wheel3`) y, si no, `rl2Build()` (rueda 2D).

**Reglas de rendimiento** (lo que hace el código):

- **Un canvas por pantalla.** La Vida crea un único `canvas.vdgl` en `init()`. `dispose()` libera geometrías, materiales y texturas, y llama a `forceContextLoss()`.
- **Render a demanda.** `want()` pide un frame solo si no hay uno pendiente y la pestaña está visible. En reposo no se renderiza nada. En la ruleta, `rlKick()` marca `rl.dirty`, y `rlLoop` vuelve a pedir frames solo si hay animación, `dirty` o un giro en curso. Si no, queda en reposo.
- **Presupuesto.** El tablero es una sola textura de canvas de 2048² sobre geometría única. Casas y hoteles son `InstancedMesh`. El comentario de `vida3d.js` habla de unos 30 draw calls en total.
- **Resolución.** `setPixelRatio(min(devicePixelRatio, 2))`. El antialias queda activo solo si `devicePixelRatio < 1.75`.
- **Iluminación y sombras.** Entorno con `RoomEnvironment` (PMREM). Sombras `PCFShadowMap` con un mapa de 1024.
- **Respaldo.** Si falla WebGL o la escena, `vida3d.js` llama a `dispose()` y devuelve `false`, y se dibuja el tablero CSS.
- **Carga de scripts.** `/games.js` carga todos los plugins siempre, así que ningún código de plugin puede usar `THREE` al cargarse la página. Solo puede usarlo dentro de funciones que corren después de `need3d()` (CLAUDE.md).
- **Movimiento reducido en 3D.** Con `prefers-reduced-motion`, `vida3d.js` (`R.reduced`) coloca las piezas sin animar.

## 3D real frente a CSS 3D

**3D real (WebGL, three.js):**

- **La Vida.** Tablero, peones, dados y cartas. Respaldo: tablero CSS con `perspective`.
- **Ruleta.** Rueda. Respaldo: rueda 2D en canvas. `roulette.css` no tiene transforms 3D propios.

**CSS 3D (`perspective`, `rotateX`/`rotateY`, `preserve-3d`), sin three.js:**

- **Truco.** `.tr-room` con `perspective: 1000px`. Las cartas usan `perspective(900px) rotateX(…)` desde JS (`games/truco.js`), y el sobre del envido se anima con `trEnv` (`truco.css`).
- **Blackjack.** Mesa inclinada `.bjin` (`perspective(1500px) rotateX(8deg)`). Las cartas `.bjc` se voltean con `rotateY(180deg)` al pasar `.down`.
- **Póker.** Mesa con `perspective(var(--per)) rotateX(var(--tilt))`. Cartas `.pkc` con `preserve-3d` y la animación `pkflip`.
- **Uno.** Mesa con `perspective(900px) rotateX(58deg)`. Las cartas que vuelan tienen la cara trasera con `rotateY(180deg)`.
- **Chinchón.** Filas de cartas con `perspective(520px) rotateX(16deg)`, y la animación `chRow`.
- **Dibuja.** La animación `ltpop` usa `perspective(220px) rotateX(…)`.
- **Baraja española.** `.ecf` gira 180° con `rotateY`.
- **Inicio.** Los tiles (`.tile.tilt`) se inclinan con `perspective(800px) rotateX(var(--rx)) rotateY(var(--ry))`. La moneda del saldo usa la animación `coin` con `rotateY`.

## Accesibilidad y movimiento reducido

- **`prefers-reduced-motion`.** Está en `app.css` (global), `_chips.css` (`.chip.fly` y `.stack.drop`), `blackjack.css` (anillo de turno y sello de blackjack), `poker.css`, `roulette.css` y `uno.css`. En JS: `reduceMotion()` (`core.js`), `trRM()` (`truco.js`), `chRM()` (Chinchón), `pkMotion()` (Póker), `vdReduced()` (`vida.js`), `R.reduced` (`vida3d.js`) y `BJ.reduced` (Blackjack).
- **Avisos.** El toast tiene `role="status"` y `aria-live="polite"` (`core.js`).
- **Etiquetas.** El canvas de la ruleta tiene `aria-label="Rueda de la ruleta"`.
- **Decoración oculta.** El fondo animado (`#ambient`), los palos del logo y los íconos de palo de la baraja tienen `aria-hidden="true"`.
- **Daltonismo.** Los peones de La Vida se distinguen por color, por número (la insignia lleva el número) y por forma (geometría según `col % 4`).
- **Vibración.** `Snd.vib()` vibra solo si el sonido y los efectos están activos.
- **Limitación a revisar.** `public/index.html` tiene `maximum-scale=1, user-scalable=no`, que impide hacer zoom con los dedos. No es una decisión documentada en CLAUDE.md.

## Ver también

- [Arquitectura](arquitectura.md): cómo se cargan los CSS y los scripts de cada juego (`/games.js` y `/games.css`).
- [Audio, voces y chat de voz](audio-voces-y-chat.md): el panel de sonido y el botón de micrófono.
- [Pruebas](pruebas.md): cómo verificar la UI en vertical y horizontal con Playwright.
- [CLAUDE.md](../CLAUDE.md): reglas de calidad visual, responsive y accesibilidad del proyecto.
