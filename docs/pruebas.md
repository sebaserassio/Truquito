# Pruebas

Las pruebas usan `node:test` y `node:assert`, sin dependencias. Validan las reglas de cada juego contra el server real (o contra el módulo, cuando alcanza), además de pagos, escrow, permisos, privacidad de la view, voz y apagado automático.

## Cómo correrlas

- **Todo:** `npm test`, que es `node --test test/` (`package.json`).
- **Con Node 22** (v22.23.5 al redactar esto): `node --test test/` toma la carpeta como un único archivo. Eso corre solo `test/index.js`, que lanza `node --test` sobre cada `test/*.test.js` con la salida heredada. Por eso el resumen de nivel superior dice `tests 1`, y el detalle aparece como TAP anidado (líneas `# ok`). No es un fallo. Según el comentario de `index.js`, en Node 20 el runner recorre la carpeta solo y el índice no hace nada; eso no lo verifiqué acá.
- **Sin el índice:** `node --test test/*.test.js` corre los mismos archivos directamente. Al redactar esto: 406 casos (391 `test()` de primer nivel más subtests), 0 fallos, unos 56 s en esta máquina.
- **Un archivo:** `node --test test/voice-rules.test.js` (7 tests, menos de 1 s).

Los tests no tocan `data.json` ni `data-vida.json`. Cada servidor de prueba usa un puerto libre en `127.0.0.1`, un archivo de datos temporal (`tmpFile`) y `BOT_SPEED=0.02`. `inProcessDb` fija `DATA_FILE` temporal antes de cargar `db.js`. Los tests de La Vida fijan `VIDA_FILE` temporal.

## Qué cubre cada archivo

| Archivo | Tests | Cubre |
|---|---|---|
| `accounts.test.js` | 14 | Login (nombre de 2 a 12, PIN de 3 a 12, único sin distinguir mayúsculas), primer usuario admin, `/me` sin PIN ni token, ranking top 10, panel admin (solo admin; sumar, restar, fijar saldo, cambiar PIN, dar o quitar admin). |
| `truco-pies-punta.test.js` | 44 | Envido solo para los pies (4 y 6 jugadores: quién canta, quién responde, `resp` en la view, bots), modo punta y hacha (configuración y permisos, arranque `any`/`both`, `hasta`, alternancia, parejas, duelos en secuencia, acumulador sin tocar el marcador, `sum`/`diff`, no se gana a mitad de ronda, view de los que miran, voces, partida completa con bots en 2v2 y 3v3) y mano cortada (2, 4 y 6 jugadores, parda, baza 3, empate entre equipos, puntos del truco, duelos, bots, sin información oculta). En el mismo proceso, con `internals` de `games/truco.js`. |
| `truco-rules.test.js` | 48 | Jerarquía de cartas, tantos de envido (las 9880 manos contra una cuenta independiente), quién gana cada mano según las bazas, parda. Importa `games/truco.js` directamente (reglas puras e `internals`) y prueba el lobby, permisos y escrow por HTTP en `/g/truco/act`. |
| `blackjack-rules.test.js` | 48 | Pagos 1:1 y 3:2 (con redondeo hacia abajo), blackjack contra 21 de tres cartas, blackjack de la banca, reglas de la banca. |
| `roulette-rules.test.js` | 36 | Las 149 apuestas internas válidas de la mesa americana, geometría de 0 y 00, pagos, ventaja de la casa, corona, apuestas externas, orden de la rueda. |
| `drawing-rules.test.js` | 33 | Host, rondas de 1 a 3, de 2 a 12 jugadores, apuesta de 0 a 100, elección de palabra y tiempos, privacidad de la palabra. |
| `uno-rules.test.js` | 43 | Mazo de 108 cartas, jugada legal, +4 solo sin cartas del color, puntos, reparto, privacidad de la view (sin manos ajenas ni orden del mazo), turnos. |
| `chinchon-rules.test.js` | 53 | Escaleras (1-7, 10-12; el 7 va seguido del 10), tercias y cuartetas, una carta en una sola combinación, puntos, distribución óptima, chinchón. |
| `poker-rules.test.js` | 45 | Evaluador de manos (categorías, rueda A-2-3-4-5, kickers, empates), contra fuerza bruta en 6000 manos al azar. |
| `vida-rules.test.js` | 58 | Tablero de 40 casilleros, mazos de 16 + 16, sueldo, alquileres, construcciones, voz (`say` con `n` creciente, mismas frases para todos, sin `$`). |
| `idle-shutdown.test.js` | 6 | Apagado por `IDLE_MIN`; el sondeo pasivo no lo mantiene prendido; los `POST` sí; `IDLE_MIN=0`; `/server-info`; `POST /admin/shutdown` (solo admin). |
| `voice-rules.test.js` | 7 | Entrar y salir del chat, señales solo al destinatario, tope de personas, baja por inactividad, configuración de ICE, rutas `/voice/*`. |
| `helpers.js` | (no es test) | `startServer` (puerto libre, datos temporales), `inProcessDb`, `rigRandom` (fija valores del azar), `shuffleSeq`, `until`, `sleep`. |
| `index.js` | (no es test) | Lanza los `*.test.js` con `node --test` (ver arriba). |

## Variables de entorno para acelerar

Son las que están en el código. Los valores por defecto están entre paréntesis.

Un detalle: en la mayoría de los casos el código usa `+X || default`, así que un `0` vuelve al default. Excepciones: `IDLE_MIN` (`0` apaga el apagado automático), `POKER_SAY_BACKLOG` (`0` = decir todo) y las de La Vida (`num()` acepta 0).

| Variable | Dónde | Qué controla |
|---|---|---|
| `PORT` | `server.js` (3000) | Puerto del server. |
| `DATA_FILE` | `db.js` (`data.json`) | Archivo de usuarios y saldos. |
| `START_BALANCE` | `db.js` (1000) | Saldo inicial de cuenta nueva. |
| `IDLE_MIN` | `server.js` (30) | Minutos sin actividad hasta apagarse. `0` lo desactiva. |
| `BOT_SPEED` | `server.js` (1) | Multiplica las demoras de bots y reparto (truco y La Vida). |
| `BJ_TURN_MS` (30000), `BJ_NEXT_MS` (15000) | `blackjack.js` | Tiempo por jugada; pausa hasta la ronda automática. |
| `RL_BET_MS` (20000), `RL_SPIN_MS` (7500), `RL_RESULT_MS` (7000) | `roulette.js` | Ventana de apuestas, animación del giro y resultado. |
| `DR_TURN_MS` (75000), `DR_PICK_MS` (15000), `DR_REVEAL_MS` (6000) | `drawing.js` | Turno de dibujo, elección de palabra y revelado. |
| `CHINCHON_TURN_MS` (45000), `CHINCHON_BOT_MS` (1300), `CHINCHON_REVEAL_MS` (14000) | `games/chinchon.js` | Turno, pausa de bots y revelado. |
| `POKER_ACT_MS` (30000), `POKER_NEXT_MS` (5000), `POKER_RUN_MS` (1500), `POKER_BOT_MS` (1000), `POKER_IDLE_MS` (600000), `POKER_SAY_BACKLOG` (800) | `games/poker.js` | Acción, pausa entre manos, calles all-in, "pensar" de bots, devolución de fichas a los desconectados, atraso tolerado de la voz. |
| `UNO_TURN_MS` (30000), `UNO_BOT_MS` (1100) | `games/uno.js` | Turno y demora de bots. Se leen al usarse, así que los tests las cambian en caliente. |
| `VIDA_TURN_MS` (60000), `VIDA_STEP_MS` (150), `VIDA_ROLL_MS` (9 × step), `VIDA_CARD_MS` (22 × step), `VIDA_BOT_MS` (7 × step × BOT_SPEED), `VIDA_SAY_BASE_MS`, `VIDA_SAY_CHAR_MS` | `games/vida.js` | Turno humano, pasos del peón, dados, cartas, bots y voz. |
| `VIDA_FILE` | `games/vida.js` (`data-vida.json`) | Archivo donde se guarda la partida de La Vida. |
| `VOICE_MAX` (6), `VOICE_STALE_MS` (12000), `VOICE_STUN` | `voice.js` | Tope del chat, tiempo sin sondear para darse de baja, servidores STUN (`""` los apaga). |

## Levantar un server de prueba con datos descartables

```bash
DIR=$(mktemp -d)
PORT=3111 DATA_FILE="$DIR/data.json" VIDA_FILE="$DIR/vida.json" BOT_SPEED=0.02 IDLE_MIN=0 node server.js
```

- **`DATA_FILE` y `VIDA_FILE` son obligatorios para no tocar datos reales.** Sin ellos, el server usa `data.json` del repo (los saldos del celular) y `data-vida.json` (la partida en curso).
- El server escucha en `0.0.0.0`: cualquiera de la misma wifi puede entrar. Usá un puerto distinto del 3000 del celular que aloja.
- El primer usuario que se registra es admin.
- `IDLE_MIN=0` evita que se apague a los 30 minutos mientras probás.
- Para apagarlo: `Ctrl+C` (guarda los datos antes de salir) o `POST /admin/shutdown` desde el panel admin.
- Al terminar: `rm -rf "$DIR"`.

## Verificar la UI con Playwright

Regla del proyecto (CLAUDE.md): verificar en vertical y en horizontal, sin errores de consola, mirando las capturas. Tamaños:

- Celular parado: 360×640 a 430×932.
- Celular acostado: 667×375 a 932×430.

Playwright **no es dependencia del repo** (no está en `package.json`). Se instala y se usa fuera del repo, en un directorio temporal, y no se guardan scripts de UI en el proyecto. El repo no documenta el comando de instalación.

Chequeos sugeridos (no son tests del repo):

- Escuchar `console` y `pageerror`: no debe haber errores.
- Capturas en cada tamaño, vertical y horizontal, de cada pantalla que se toque.
- Sin desbordes: comparar `document.documentElement.scrollWidth` con `clientWidth`.
- Recorrer el flujo completo: login, entrar a la mesa, una acción.

### Simulador de voz: `test/support/speech-stub.js`

Simula `speechSynthesis` para medir la voz sin hablar de verdad. Una sola voz (`Fake es-AR`), y cada frase dura `(250 + 70 × caracteres) / rate` ms. Si se llama a `speak()` mientras ya está hablando, la frase se cuenta en `queuedWhileSpeaking`, que debería dar 0 porque `Voice` ya encola por su cuenta. No es un test: lo usa quien verifica las voces a mano.

Uso con Playwright:

```js
await page.addInitScript({ path: '<raiz-del-repo>/test/support/speech-stub.js' }); // ANTES de goto
await page.goto(url);
await page.evaluate(() => window.__speechHook()); // envuelve Voice.say (global de audio.js)
// ... jugar ...
const r = await page.evaluate(() => window.__speechReport());
```

`__speechReport()` devuelve `enqueued`, `spoken`, `dropped`, `queuedWhileSpeaking`, `cut`, `maxLatencyMs`, `avgLatencyMs`, `maxLatencyImportantMs`, `maxPhraseChars` y `phrases`. La latencia es el tiempo entre que la frase entra a la cola de `Voice` y que empieza a sonar.

Criterio de CLAUDE.md para una partida normal: `queuedWhileSpeaking` = 0, ningún descarte (`dropped`) y latencia de las frases importantes (`maxLatencyImportantMs`) menor a 2,5 s.

## QA de interfaz con toque real
Para cambios visuales o de interacción, el protocolo obligatorio está en [qa-tactil.md](qa-tactil.md) (celular de referencia 412×915 táctil, chequeos numéricos de posiciones y toques, trampas conocidas). Scripts de apoyo en `test/support/`: `speech-stub.js`, `ui-ruleta-fichas.js`, `ui-carga-limpia.js`.

## Ver también

- [Arquitectura](arquitectura.md): cómo llega el estado al cliente, y el molde de plugin que los tests validan.
- [Audio, voces y chat de voz](audio-voces-y-chat.md): `MAXQ`, `STALE_MS` y el funcionamiento de `Voice`.
- [Diseño y 3D](diseno-y-3d.md)
- [CLAUDE.md](../CLAUDE.md): reglas del proyecto, incluida la de que `npm test` debe pasar antes de commitear.
