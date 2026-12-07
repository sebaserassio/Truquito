# QA de posiciones y toques (protocolo)

Cómo verificar que **cada objeto está en su lugar y que al tocar pasa lo que uno quiere donde toca**. Nació de un bug real: el dueño probó en su celular y las fichas de la ruleta salían corridas media ficha; los agentes que habían rediseñado el juego dijeron haber verificado, pero miraban capturas a ojo y probaban con mouse. Este protocolo es obligatorio antes de dar por terminado cualquier cambio visual o de interacción.

## El dispositivo de referencia
Samsung S20 FE: **412×915 px CSS**, táctil, Chrome. Tamaños a cubrir siempre: **412×915**, **360×640**, **915×412** (acostado), **667×375** y **932×430** (acostado chico), **820×1180** (tablet).

## Cómo probar
- Playwright global (`NODE_PATH=$(npm root -g) node script.js`, `chromium.launch()` sin opciones). Contexto táctil real: `browser.newContext({ viewport:{width:412,height:915}, deviceScaleFactor:2, isMobile:true, hasTouch:true })` y tocar con `page.touchscreen.tap(x, y)` (no `click` con mouse). Para arrastres, CDP `Input.dispatchTouchEvent`.
- Server aparte con datos descartables: `PORT=3170 DATA_FILE=/tmp/x.json VIDA_FILE=/tmp/v.json IDLE_MIN=0 node server.js`. Cuidado con las mesas **compartidas** (ruleta, póker, blackjack): una ronda de otra corrida puede dejar las apuestas cerradas y la prueba falla sin ser un bug.
- Jugar partidas completas reales con bots a velocidad normal, y estados raros: mano llena, mesa llena, fichas apiladas, nombre de 12 letras, saldo de 7 cifras, `prefers-reduced-motion` (`reducedMotion:'reduce'`), WebGL deshabilitado (`page.addInitScript(() => { HTMLCanvasElement.prototype.getContext = () => null; })`) para los juegos con 3D.
- Mirar las capturas (no alcanza con los números) y medir por código.

## Chequeos que hay que correr en cada pantalla/estado
1. **Desborde:** `scrollWidth <= innerWidth` y nada importante inalcanzable.
2. **Toque que llega:** para cada control interactivo, `document.elementFromPoint(centro)` debe ser él o un hijo (no lo tapa un dock, un overlay u otra carta). Tamaño cómodo ≥ 32 px (44 ideal).
3. **Contenido tapado por barras fijas:** hacer scroll hasta el final y verificar que lo último se ve por encima del dock.
4. **Texto cortado o solapado:** `scrollWidth > clientWidth` no intencional, números debajo de fichas/cartas.
5. **Posición vs. lugar lógico:** comparar el rect de cada ficha, carta, peón, asiento o marcador contra el punto lógico (≤ 3 px) en vertical y en horizontal. **Buscar dobles desplazamientos** (`translate` + `transform`, `left/top` + `margin`).
6. **Toque → efecto correcto:** la carta tocada es la que se juega; la ficha queda donde se tocó; la selección no salta al re-renderizar; toques rápidos y repetidos; el layout cambia justo mientras se toca (llegó un mensaje del server).
7. **Animaciones:** terminan en la posición final (sin elementos a medio camino ni duplicados) y con movimiento reducido el estado final igual es correcto.
8. **Consola** sin errores. Los avisos `GPU stall due to ReadPixels` son del driver headless, no del repo.

Scripts de ejemplo en `test/support/`: `ui-ruleta-fichas.js` (ficha vs. anclaje vs. dedo), `ui-carga-limpia.js` (errores y desborde en todas las pantallas), `speech-stub.js` (voz). Ver [pruebas](pruebas.md).

## Trampas que ya nos mordieron (revisar siempre)
- **Reglas viejas de `app.css` que chocan con el CSS nuevo de un juego.** `app.css` se carga primero y el css del juego después, pero la especificidad igual puede dar victoria al viejo. Casos reales: `.mks .chip{transform:translate(-50%,-50%)}` sumado al `translate:-50% -50%` de la ruleta (fichas corridas); `.coin` (animación que daba vuelta la ficha del Truco); `.hist` (flex apelmazaba el historial); `.dock .btns button{padding…}` (botones de póker de 25 px); `.dock` en fila encogiendo los 12 colores de Dibuja. **Solución:** clases con prefijo del juego (`.tr-coin`, `.pk…`), y al renombrar o rediseñar, buscar en `app.css` las reglas que tocan las mismas clases.
- **`click` vs. toque.** Chrome "ajusta" el `click` de un toque hasta ~9 px hacia un elemento cercano: con cartas solapadas cae en la vecina. Resolver el objetivo con las coordenadas de `pointerdown/pointerup` y actuar en el `click` (Uno). Un toque con algo de movimiento (hasta ~14 px) tiene que seguir contando como toque (Truco, Chinchón).
- **El `click` sintetizado tras un `pointerup`** cae sobre lo que se acaba de abrir: si un `pointerup` abre un modal, ignorar toques unos 450 ms o el modal se cierra solo (La Vida, lupa de la ruleta con "mantener apretado").
- **Re-render con el modal abierto** pierde toques y scroll: no redibujar si el HTML no cambió.
- **Elementos `display:none` como destino de una animación** vuelan a (0,0) (fichas del Blackjack). Calcular el destino de un elemento visible.
- **`em` del propio texto como `max-width`** deja nombres en un carácter (Uno). Usar unidades del contenedor.
- **Mesas compartidas** (ruleta, póker, blackjack): las pruebas automáticas se pisan entre sí si usan el mismo server a la vez.

## Ver también
[pruebas](pruebas.md) · [diseno-y-3d](diseno-y-3d.md) · [decisiones](decisiones.md) · [CLAUDE.md](../CLAUDE.md)
