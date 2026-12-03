# Truquito

App de juegos de casino y cartas para jugar entre amigos, cada uno desde su celular. Dinero **100% ficticio**.
Un celular hace de servidor (Termux); los demás entran por wifi o por un túnel (`run.sh`).

## Reglas del proyecto (decisiones del dueño, no se re-discuten)
- **Sin dependencias, sin build, sin base de datos.** Solo Node (módulos nativos) en el server y JS/CSS/HTML plano en el cliente. Nada de `npm install` en el proyecto, bundlers ni frameworks. Todo debe correr offline en Termux.
- **Librerías gratuitas: permitidas si mejoran la calidad, pero copiadas dentro del repo** (`public/vendor`, `public/img`), nunca por CDN, para que funcione sin internet. Hoy: fuentes Playfair Display e Inter (OFL), canvas-confetti (ISC), cartas de poker SVG (CC0). Toda pieza de terceros se registra en `public/vendor/LICENSES.md`. Para traerlas se usa `npm pack`/`npm i` en un directorio temporal y se copian solo los archivos necesarios.
- **Gratis y en el celular.** Los datos viven en `data.json` junto al server. No proponer hosting pago, ni DB, ni servicios externos.
- **Seguridad mínima a propósito.** Usuario + PIN en texto plano, token fijo por usuario. No endurecer ni agregar hashing/rate limits salvo que se pida. Lo único que importa: nadie puede tocar saldo ajeno ni usar el panel admin sin serlo, y el saldo nunca queda negativo.
- **Calidad visual alta es requisito**, no un extra: diseño profesional tipo casino, 3D (perspectiva CSS/canvas), animaciones, sonido, vibración. Los amigos tienen que disfrutar jugando juntos. Sin pantallas "de prueba".
- **Cada juego admite la mayor cantidad de personas que sus reglas permitan** (hoy: ruleta sin tope, dibujo 12, uno 10, blackjack 8, truco 6 y chinchón 4 por las reglas del juego; La Vida 8, póker 10). Subir un tope exige actualizar server, tests, manual y verificar la pantalla llena.
- **Responsive real, vertical y horizontal.** Toda pantalla debe verse bien y sin desbordes en celular parado (360×640 a 430×932), acostado (667×375 a 932×430) y tablet. Se verifica con capturas en esos tamaños antes de dar algo por terminado.
- **Las reglas se validan en el código, no solo se escriben.** Toda regla que figure en el manual debe estar forzada por el servidor y cubierta por un test (`test/`). Si se cambia una regla: se cambia el server, el test y `public/js/manual.js` juntos.
- **UI en español rioplatense.** Mensajes cortos. Mobile-first (390px de ancho), a una mano.
- **Server autoritativo.** El cliente solo muestra y envía intenciones. Las cartas ocultas nunca viajan al cliente que no las ve (`view(id)` filtra por jugador).

## Arquitectura
```
server.js          HTTP + SSE + truco (aún embebido) + rutas de login/admin/static
db.js              usuarios, saldo y libro de movimientos en data.json (escritura atómica, .bak al arrancar)
blackjack.js       mesa única contra la banca
roulette.js        ruleta europea, mesa única
public/
  index.html       shell
  css/app.css      tema casino (variables, fichas, cartas, ruleta, truco)
  css/fonts.css    @font-face de las fuentes locales
  js/core.js       estado global, api(), navegación, Snd (WebAudio), fichas, celebrate(), login, inicio, admin
  js/manual.js     manual de reglas con buscador (panel encima de cualquier pantalla, botón 📖)
  js/boot.js       arranque + polling de respaldo (POLLS[pantalla])
  js/truco.js · blackjack.js · roulette.js · drawing.js   una pantalla por juego (registran SCREENS[nombre])
  js/shared-roulette.js   reglas de apuestas/pagos, usado por server (require) y cliente (window.RL)
  vendor/ img/     fuentes, confeti y cartas (terceros, ver LICENSES.md)
drawing.js         dibuja y adivina, sala única
test/              tests de reglas con node:test (`npm test`), sin dependencias
```
- **Tiempo real:** cada juego expone `/<juego>/events` (SSE), `/<juego>/state` (polling de respaldo, necesario para túneles) y `/<juego>/act` (POST). Truco usa `/events`, `/state`, `/act`.
- **Layout responsive:** cada pantalla de juego se arma con `.split > .sa + .sb`. En vertical son `display:contents` (una columna, el orden lo dan `.o1…o6`); en horizontal (`orientation:landscape` y ≥600px de ancho) son dos columnas (`.sa` escenario, `.sb` controles con scroll propio). La ruleta usa dos posiciones por casillero (`--pc/--pr` vertical, `--lc/--lr` mesa horizontal clásica). Pantallas bajas (≤540px de alto) se compactan en `app.css`.
- **Cada juego nuevo es un PLUGIN** (no se toca server.js ni core.js). Archivos de un juego `<k>` (ej. `uno`):
  - `games/<k>.js` (server): `module.exports = (db) => ({ act(id,m), view(id), broadcast(), addClient(id,res), has(id), ping(), [state(query,id)], [post(kind,id,body)] })`. `act` devuelve `null` o un texto de error en español. `view(id)` arma el JSON de ese jugador SIN datos ocultos de otros. `broadcast()` manda `data: <json de view>` por SSE a cada cliente; `addClient` registra el `res` SSE y manda el estado inicial; `has(id)` dice si el usuario está sentado. Rutas automáticas: `/g/<k>/events` (SSE), `/g/<k>/state`, `/g/<k>/act` (POST), `/g/<k>/post/<tipo>` (opcional, alta frecuencia). Estado en memoria, plata solo con `db.credit` y escrow. Los tiempos se leen de variables de entorno con default (para poder testear rápido).
  - `public/js/games/<k>.js` (cliente, se carga solo vía `/games.js`): define `enter<K>()` (usa `openStream('<k>','/g/<k>/events?id='+id, onMsg)`), y llama `registerGame({ k, cls, ic, t, d, go:'enter<K>()', manual:{ic,t,s:[...]}, screen:(app)=>..., poll:async()=>... })`. Usar `hdr(balance)`, `.split > .sa + .sb` (responsive), `.dock`, `.felt`, `.chips`, `celebrate()`, `Snd.*`, `api()`, `toast()`. Prefijar todas las globales con el nombre del juego para no chocar.
  - `public/css/games/<k>.css` (se carga solo vía `/games.css`): estilos del juego + color del tile (`.tile.<k>{background:…}`). No editar `app.css` salvo arreglos compartidos.
  - `test/<k>-rules.test.js` (`node:test`): cada regla del manual validada contra el server real.
  - Sección en `manual` (dentro de `registerGame`): Objetivo, Cómo se juega, Puntaje/pagos, Tiempos, Se puede, No se puede (mismo formato que `public/js/manual.js`).
  Los 4 primeros juegos (truco, blackjack, ruleta, dibuja) aún no usan este molde; no migrarlos sin pedido.
- Las pantallas de juego con canvas/animación **no deben recrear el DOM en cada mensaje**: construir el esqueleto una vez y actualizar partes (ver ruleta).

## Instalación en el celular, PWA e invitaciones
- Pensado para correr en un celular con **Termux**. `instalar.sh` (una vez) instala nodejs/curl/cloudflared y crea el atajo de un toque (Termux:Widget, `~/.shortcuts`). **Regla del dueño: el server no puede consumir nada cuando no se juega**: no arranca solo (Termux:Boot solo con `--boot` explícito), se apaga solo tras `IDLE_MIN` (30) minutos sin actividad (cuenta POST y abrir la página, NO el sondeo pasivo) liberando túnel y wake-lock, y el admin puede apagarlo (`POST /admin/shutdown`). No agregar timers, sondeos ni procesos que mantengan el celu despierto fuera de la partida. `run.sh` levanta servidor + túnel en segundo plano (PID en `.server.pid`/`.tunnel.pid`), escribe `tunnel.log` y abre el navegador; `stop.sh` apaga por PID (`force` busca por nombre, no usarlo en entornos compartidos).
- La app es una **PWA** instalable (`manifest.webmanifest`, `sw.js`, íconos). El service worker solo cachea `/vendor`, `/img` y los íconos; nunca la API, SSE ni el código de la app.
- **Invitar amigos** (`public/js/invite.js`, botón en el inicio): QR (qrcode-generator, copiado en `vendor/`) y link por WhatsApp (`wa.me`), copiar y compartir nativo. `GET /server-info` devuelve IPs de la wifi y el link del túnel (leído de `tunnel.log`).
- Los plugins de juego se cargan cada uno como `<script>` propio desde `/games.js`: un juego roto no tumba a los demás; un plugin que falla al requerirse en el server se saltea con un aviso.

## Cuentas y saldo
- Login: `POST /login {name,pin}`; si no existe se crea con 1000 🪙 (`START_BALANCE`). **El primer usuario registrado es admin.** Nombre único sin distinguir mayúsculas (2–12 chars), PIN 3–12.
- **Todo movimiento de plata pasa por `db.credit(user, delta, motivo)`**: rechaza si deja saldo negativo y deja asiento en el libro (últimos 2000). Nunca tocar `user.balance` directo.
- Apuestas = **escrow**: se descuenta al apostar, se paga al resolver, se devuelve si la ronda se cancela.
- Panel admin (solo admin): sumar/restar/fijar saldo, cambiar PIN, dar/quitar admin, descargar backup (`/admin/backup`), ver libro.
- Los bots son "la casa": no tienen saldo.

## Juegos y reglas
**Truco** (1v1, 2v2, 3v3, a 15 o 30, sin flor, con bots, equipos con nombre): truco/retruco/vale cuatro, envido/real/falta (con subidas), mazo, reiniciar mano. Apuesta fijada por el host en el lobby: cada humano la pone al empezar; **cada humano del equipo ganador cobra 2×** (contra bots se gana/pierde 1×). Si el host termina la partida a medias, se devuelven las apuestas.

**Blackjack** (mesa única, hasta 8; si se agota el mazo se abre uno nuevo): banca se planta en 17 (también 17 blando), blackjack paga 3:2, se puede doblar con 2 cartas, sin split ni seguro, la banca mira blackjack con 10/As. Mazo nuevo por ronda. 30 s por jugada (si no, se planta); la ronda siguiente arranca sola a los 15 s. No se puede levantar quien está jugando una ronda.

**Ruleta europea** (37 números, mesa única): ventana de apuestas de 20 s que arranca con la primera ficha; el server sortea con `crypto.randomInt(37)` al cerrar; giro 7,5 s; resultado 7 s. Pagos (incluyen lo apostado): pleno 36, caballo 18, calle/trío con 0 12, cuadro/primeros cuatro 9, línea 6, docena/columna 3, rojo/negro/par/impar/1-18/19-36 2. El 0 pierde todas las externas. Apuestas internas combinadas se validan por geometría de la mesa en `shared-roulette.js` (única fuente de verdad). Acciones: apostar, deshacer, limpiar, repetir, doblar.

**Dibuja y adivina** (2–12 jugadores, sala única): rondas 1–3 (cada uno dibuja una vez por ronda). Por turno: el dibujante elige 1 de 3 palabras en 15 s (si no elige, la primera), dibuja 75 s; el resto adivina escribiendo. El server es el único que conoce la palabra: a los que adivinan solo les llega la máscara de guiones (se revela una letra al 40% y 70% del tiempo). Acierto = 100 + hasta 150 por tiempo restante (+25 al primero); el dibujante suma 40 + hasta 30 por acierto. Compara sin mayúsculas/acentos/espacios de más; "¡Casi!" (privado) si falta/sobra una letra en palabras de ≥5. El turno cierra cuando todos aciertan o se acaba el tiempo. Trazos: el dibujante manda fragmentos (`/dr/stroke`) que el server acota y retransmite por SSE (`stroke`/`sync`/`clear`); polling de respaldo con `since`+`ver`. Apuesta opcional: pozo para el de más puntos (empate se reparte). No se entra ni se sale con la partida en curso; el host cancela y se devuelven las apuestas.

**Uno** (plugin `uno`, 2–10 jugadores, humanos + bots): baraja oficial de 108 cartas, 7 por jugador; la primera del descarte siempre es un número y empieza uno al azar. Se juega color/número/símbolo o comodín. Robar una carta: si es jugable se puede jugar o pasar, si no se pasa solo. Salto saltea; Reversa cambia el sentido (con 2 jugadores = Salto); +2 roba 2 y pierde el turno (no se acumula); Comodín elige color; **Comodín +4 solo si no tenés cartas del color vigente** (roba 4 y pierde el turno; no hay desafío). **UNO:** con ≤2 cartas se puede cantar; si quedás con 1 sin haber cantado, cualquiera te puede cazar (espera mínima de 600 ms, vence cuando el siguiente actúa o se agota su tiempo) y robás 2. Gana quien vacía la mano (aunque sea con carta de acción, cuyo efecto no se aplica); no hay puntaje acumulado. Apuesta: pozo = apuesta × total de jugadores (los bots ponen la casa); gana el humano que vacía la mano, si gana un bot se queda la casa; cancelar devuelve. 30 s por turno (`UNO_TURN_MS`): al vencer roba una carta y pierde el turno; a la 3ª seguida lo reemplaza un bot. Tests con mazo armado (`opts.deckFn`).

**Chinchón** (plugin `chinchon`, baraja española de 40, 2–4 jugadores con bots opcionales, 7 cartas): orden de escaleras 1–7,10,11,12 (el 7 sigue al 10, sin 8 ni 9); tercias/cuartetas del mismo número y escaleras de 3+ del mismo palo; una carta en una sola combinación; chinchón = escalera de las 7. Turno: robar del mazo o del descarte y descartar (no se puede descartar ni cerrar con la carta recién tomada del descarte). **Cerrar** (quedando con 7 cartas tras robar y descartar): válido si lo suelto suma ≤5 (el server busca la mejor distribución, `bestMelds`); con todo combinado vale −10; chinchón gana la partida. Figuras 10/11/12 valen 10, el resto su número. Cada rival suma sus sueltas; se juega hasta 100 (quien pasa queda eliminado; gana el último; si caen todos juntos, el de menos puntos). **Pegar** (automático y óptimo): al cerrar, cada rival pega cartas sueltas a las combinaciones del que cerró (escalera: mismo palo contigua a un extremo, con el salto 7→10 y sin vuelta 12→1, encadenable; tercia: la 4ª carta del número; la cuarteta no admite más) y lo pegado no suma; el server elige por rival el subconjunto que minimiza sus puntos. Con chinchón no hay pegado. Apuesta: pozo = apuesta × jugadores totales, bots = la casa, cancelar devuelve. 45 s por turno (`CHINCHON_TURN_MS`): el server roba y suelta la mejor carta, nunca cierra por el jugador.

**La Vida** (plugin `vida`, 2–8 jugadores con bots, tablero de 40 casilleros con tema argentino propio — no copiar marcas): dinero de juego aparte del saldo (arranque $1.000/$1.500/$2.500), 2 dados (dobles repiten, 3 dobles = preso), sueldo $200 en la Salida, comprar al caer (si se rechaza queda libre, **sin subasta**), alquiler doble con el barrio completo, transportes $25/50/100/200, servicios 4×/10× dados, construir parejo hasta 4 casas + 1 edificio (solo barrio completo y sin hipotecas), vender a la mitad, hipotecar/deshipotecar (+10%), cárcel (pagar $50, carta, o dobles en 3 intentos), cartas de Suerte/Imprevisto (16 c/u), deudas (liquidar o quiebra; bienes al acreedor), **intercambios** propiedades+plata (una oferta pendiente por jugador, se revalida al aceptar), límite opcional de rondas (gana el de más patrimonio). Apuesta: pozo = apuesta × jugadores, bots = la casa. 60 s por turno (`VIDA_TURN_MS`), a la 3ª seguida lo reemplaza un bot. Estado persistido en `data-vida.json` (`VIDA_FILE`), se restaura al arrancar con timers y escrow. Peones con color + número + forma (daltonismo).

**Póker Texas Hold'em** (plugin `poker`, mesa única, 2–10 jugadores con bots): no-limit. El saldo es el stack: **buy-in** de 20 a 100 ciegas grandes descontado con `db.credit` (escrow), al levantarse vuelve; recompra fuera de la mano. Ciegas elegibles 5/10, 10/20, 25/50, 50/100. Botón rotativo; cabeza a cabeza: el botón es ciega chica y actúa primero preflop. Acciones: retirar, pasar, igualar, apostar, subir, all-in; apuesta mínima = ciega grande, subida mínima = última subida; un all-in corto no reabre las apuestas a quien ya actuó; el sobrante no igualado se devuelve. **Botes laterales** múltiples (solo ganan los elegibles), empate en partes iguales con la ficha impar al primero a la izquierda del botón. Mejor mano de 5 entre 7 (incluye la rueda A-2-3-4-5). 30 s por acción (`POKER_ACT_MS`): pasa si puede, si no se retira; 2 vencimientos seguidos = sentado afuera. Bots (con fichas de la casa, `crypto` para el mazo, IA por equidad Monte Carlo) pasan por el mismo validador. La view nunca trae cartas ajenas. Sin "dead blinds" para los sentados afuera.

## Pendiente (en este orden de prioridad)
1. Migrar el truco al molde de módulos (`truco.js` en el server). Evaluar una rueda de ruleta 3D con three.js (copiado en `vendor/`) si el rendimiento en celulares lo permite.

## Cómo probar
- Levantar con datos descartables: `PORT=3111 DATA_FILE=/tmp/x.json BOT_SPEED=0.02 node server.js`.
- Variables útiles: `START_BALANCE`, `BOT_SPEED` (acelera bots), `RL_BET_MS` / `RL_SPIN_MS` / `RL_RESULT_MS` (ruleta).
- `npm test` corre `node --test test/` (reglas de cada juego, pagos, escrow, permisos). Debe pasar siempre antes de commitear.
- Verificar la UI con Playwright en vertical y horizontal (ver tamaños arriba), sin errores de consola, mirando las capturas. No dar algo por andando sin correrlo.

## Convenciones
- Commits en español, en la rama de trabajo asignada. No crear PR salvo pedido.
- `data.json*` está en `.gitignore`: nunca commitearlo.
- No agregar documentación, abstracciones ni código "por las dudas". Si algo se agrega, tiene que usarse.
