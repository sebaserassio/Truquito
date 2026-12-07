# Arquitectura

Truquito es un proceso Node sin dependencias que corre en un celular (Termux). Los demás entran desde el navegador, o desde la PWA instalada, por wifi o por un túnel. El server es la única fuente de verdad: el cliente muestra el estado y manda intenciones. Las reglas del proyecto están en [CLAUDE.md](../CLAUDE.md).

## Diagrama

```
 Celular que aloja (Termux)                         Celulares de los amigos
+-----------------------------------------+        +----------------------------+
| node server.js  (PORT, default 3000)    |  HTTP  | navegador / PWA            |
|                                         |<-------| index.html + js/ + css/    |
|  server.js   login, admin, estáticos,   |  SSE   |                            |
|              rutas y plugins            |------->| EventSource (una pantalla) |
|  blackjack.js roulette.js drawing.js    |        |                            |
|  games/*.js  plugins  /g/<k>/...        |  POST  | api() -> acciones          |
|  voice.js    señales WebRTC (no audio)  |<-------|                            |
|  db.js       data.json (+ .bak)         |        +----------------------------+
+-----------------------------------------+               ^
        ^                                                 | audio del chat de voz:
        | run.sh: túnel (cloudflared / ssh)               | directo entre celulares
        +------------ https://... ------------------------+ (WebRTC, no pasa por el server)
```

## Mapa de archivos

### Raíz
- `server.js`: HTTP, SSE, login y admin, estáticos, y el ruteo de los plugins `/g/<k>/…` (no tiene lógica de ningún juego). Escucha solo si se ejecuta directo (`require.main`); los tests lo importan.
- `db.js`: usuarios, saldo y libro de movimientos en `data.json` (o `DATA_FILE`). Única puerta para mover plata: `credit()`.
- `blackjack.js`, `roulette.js`, `drawing.js`: módulos de juego de la raíz. No son plugins: tienen sus propias rutas (`/bj/*`, `/rl/*`, `/dr/*`).
- `voice.js`: señalización del chat de voz. Sala única; no transporta audio.
- `sayfeed.js`: feed de frases `{n, s, t, h?}` que cada juego expone como `say` en su view.
- `games/`: plugins del server: `chinchon.js`, `poker.js`, `uno.js`, `vida.js`.
- `run.sh` y `stop.sh`: arrancan servidor y túnel en segundo plano, y apagan por PID. `instalar.sh`: preparación en Termux (`--boot` opcional).
- `README.md`: guía de uso. `CLAUDE.md`: reglas y decisiones del dueño. `package.json`: sin dependencias; scripts `start` y `test`.
- Runtime, ignorado por git (`.gitignore`): `data.json*`, `data-*.json` (por ejemplo `data-vida.json`), `*.log`, `.server.pid`, `.tunnel.pid`, `.tunnel.url`.

### `test/`
- `*.test.js`: once archivos con `node:test`. `helpers.js`: arranca servidores de prueba. `index.js`: ver [pruebas](pruebas.md). `support/speech-stub.js`: simulador de `speechSynthesis` para Playwright, no es un test.

### `public/`
- `index.html`: shell. Carga, en este orden: `confetti`, `qrcode`, `shared-roulette`, `core`, `manual`, `audio`, `chat`, `invite`, `blackjack`, `roulette`, `drawing`, `/games.js` y `boot`.
- `css/app.css`: tema (tokens en `:root`), layout y tiles. `css/fonts.css`: `@font-face` de Playfair Display e Inter. `css/games/`: estilos por juego.
- `js/core.js`: estado global, `api()`, `openStream()`, `render()`, `Snd`, `need3d()`, login, inicio, admin y `registerGame()`.
- `js/boot.js`: arranque y polling de respaldo.
- `js/audio.js` (objeto `Voice` y panel de sonido), `js/chat.js` (chat de voz WebRTC), `js/manual.js` (manual con buscador), `js/invite.js` (QR y WhatsApp).
- `js/blackjack.js`, `js/roulette.js`, `js/drawing.js`: pantallas de los juegos que todavía no usan el molde de plugin.
- `js/shared-roulette.js`: reglas de apuestas de la ruleta. El server la carga con `require` y el cliente la expone como `window.RL`.
- `js/games/`: clientes de los plugins (`chinchon.js`, `poker.js`, `uno.js`, `vida.js`), `vida3d.js` (tablero three.js de La Vida) y `_deck-es.js` (baraja española compartida).
- `vendor/`: fuentes, confetti, qrcode y three.js, con `LICENSES.md`. `img/cards/`: cartas SVG. `audio/`: clips de voz (mp3); el server los sirve como `audio/mpeg` con `max-age` de 7 días, igual que `vendor/` e `img/`.
- `sw.js`, `manifest.webmanifest`, `offline.html`, `icon.svg`, `icon-*.png`, `apple-touch-icon.png`: PWA.

## Tiempo real

Cada pantalla de juego usa un stream SSE y, como respaldo, un sondeo.

- **SSE.** `openStream(nombre, url, onmsg)` (`core.js`) crea un `EventSource`. Antes cierra todos los streams abiertos (`closeStreams()`), así que hay un solo stream a la vez. Al conectarse, el server manda la view del jugador, y después cada `broadcast()` manda otra. Cada 15 s el server envía `: ping` a todos los clientes SSE.
- **Respaldo.** `boot.js` ejecuta cada 1 s `POLLS[screen]()`. En el inicio refresca cada 3 s, para saldo y ranking. Cada pantalla registra su poll: `POLLS.bj`, `POLLS.rl`, `POLLS.dr`, o `poll:` dentro de `registerGame`. La Vida solo sondea si pasaron más de 2,5 s sin mensaje SSE.
- **Acciones.** `api(path, body)` hace un `POST` con `{id, ...body}`. Un 401 cierra sesión; otro error muestra un toast. El server responde `{ok: true}` o un error, y el estado nuevo llega por `broadcast()` (SSE o sondeo).

| Juego | SSE | Estado (sondeo) | Acción |
|---|---|---|---|
| Blackjack | `/bj/events` | `/bj/state` | `/bj/act` |
| Ruleta | `/rl/events` | `/rl/state` | `/rl/act` |
| Dibuja | `/dr/events` | `/dr/state?since&ver` | `/dr/act`, `/dr/stroke` |
| Plugins (Truco, Uno, Chinchón, Póker, La Vida) | `/g/<k>/events` | `/g/<k>/state` | `/g/<k>/act`, `/g/<k>/post/<tipo>` (sin uso hoy). En el Truco, unirse es la acción `join` de `act`. |
| Chat de voz | | `/voice/poll` | `/voice/act` (sin SSE) |

## Cómo se carga un plugin de juego

Un plugin es `games/<k>.js` (server) más `public/js/games/<k>.js` (cliente), y opcionalmente `public/css/games/<k>.css`. El nombre `<k>` tiene que ser igual en los tres.

1. **Server.** Al arrancar, `server.js` lee `games/*.js` en orden alfabético y hace `require(archivo)(db)`. Si un plugin falla, imprime `No pude cargar el juego …` y los demás siguen funcionando.
2. **Rutas.** `/g/<k>/events`, `/g/<k>/state`, `/g/<k>/act` y `/g/<k>/post/<tipo>`. El `<k>` acepta `[a-z0-9_-]+`. `/me` informa en qué juego está el usuario preguntando a `has(id)` de cada plugin.
3. **Cliente.** `GET /games.js` devuelve un loader que inserta un `<script>` por cada `public/js/games/*.js`, en orden alfabético y de a uno. Si un script no carga (`onerror`), sigue con el siguiente. Al final llama `render()`.
4. **Estilos.** `GET /games.css` concatena `public/css/games/*.css` en orden alfabético, con un comentario `/* archivo */` antes de cada uno. Como `_` ordena antes que las minúsculas, `_chips.css` y `_deck-es.css` van primero.
5. **Registro.** Cada cliente llama `registerGame({k, cls, ic, t, d, go, manual, screen, poll})`. Eso agrega la tile al inicio y registra `SCREENS[k]`, `POLLS[k]` y `MANUAL[k]`. El `go` (por ejemplo `enterUno()`) es la función que abre la pantalla.

## Molde de plugin (server)

Cada `games/<k>.js` exporta `function (db) { … }` y devuelve un objeto con estos métodos. Los cuatro plugins actuales (chinchon, poker, uno, vida) siguen este molde.

| Método | Qué hace |
|---|---|
| `act(id, m)` | Procesa una intención. Devuelve `null` o un texto de error en español. Si hay error, el router responde 400 con `{error}`. Siempre llama después a `broadcast()`. |
| `view(id)` | JSON de lo que ve ese jugador. Sin datos ocultos de los demás. |
| `broadcast()` | Manda `data: <view>` a cada cliente SSE conectado. |
| `addClient(id, res)` | Registra el `res` SSE, manda la view inicial y limpia al cerrarse la conexión. |
| `has(id)` | Si el usuario está sentado en este juego. |
| `ping()` | Manda `: ping` a los SSE. Lo llama el `setInterval` del server cada 15 s. |
| `state(query, id)` | Opcional. Respuesta de `/g/<k>/state`. Si no existe, se usa `view(id)`. Solo La Vida lo define. |
| `post(kind, id, body)` | Opcional. Para acciones de alta frecuencia en `/g/<k>/post/<tipo>`. Ningún plugin lo define hoy. |

Esquema mínimo, simplificado de `games/uno.js`:

```js
module.exports = function (db) {
  const clients = new Map(); // id -> Set(res)
  const view = (id) => ({ /* solo lo que ese id puede ver */ });
  const send = (res, data) => res.write(`data: ${JSON.stringify(data)}\n\n`);
  const broadcast = () => { for (const [id, set] of clients) for (const res of set) send(res, view(id)); };
  function addClient(id, res) {
    if (!clients.has(id)) clients.set(id, new Set());
    clients.get(id).add(res);
    send(res, view(id));
    res.on('close', () => { clients.get(id)?.delete(res); broadcast(); });
  }
  function act(id, m) { /* validar; devolver null o un texto de error */ return null; }
  const ping = () => { for (const set of clients.values()) for (const r of set) r.write(': ping\n\n'); };
  return { act, view, broadcast, addClient, ping, has: (id) => false };
};
```

Los tiempos se leen de variables de entorno con un valor por defecto, para poder testear rápido (por ejemplo `num('VIDA_TURN_MS', 60000)` o `process.env.UNO_TURN_MS || 30000`). Ver la lista completa en [pruebas](pruebas.md).

## Cuentas, saldo y escrow (`db.js`)

- **Login.** `POST /login {name, pin}`. Si el usuario no existe, se crea con `START_BALANCE` (default 1000). El primer usuario registrado es admin. El nombre es único sin distinguir mayúsculas (2 a 12 caracteres) y el PIN va de 3 a 12. El token es un hex aleatorio de 12 bytes por usuario.
- **Movimientos.** `credit(user, delta, motivo)` devuelve `false` si el saldo quedaría negativo. Si no, actualiza el saldo y agrega un asiento al libro (se guardan los últimos 2000). Nadie debe tocar `user.balance` directamente.
- **Persistencia.** `save()` difiere la escritura 200 ms. `saveNow()` escribe `data.json.tmp` y lo renombra sobre `data.json`, así que la escritura es atómica. Al arrancar copia `data.json` a `data.json.bak`; si `data.json` no se puede leer, usa el `.bak`. También guarda al salir (`exit`, `SIGINT`, `SIGTERM`).
- **Escrow.** Al empezar una partida se descuenta la apuesta con `credit(-apuesta)`. Al resolver se paga, y si la ronda se cancela se devuelve. Ejemplo en `games/truco.js`: el descuento del truco con el motivo `Truco: apuesta`.
- **Bots.** Son "la casa": no tienen saldo.
- **Admin.** Las rutas `/admin/*` exigen que el `id` pertenezca a un admin. `POST /admin/act` tiene las acciones `add`, `set` (ambas pasan por `credit`), `admin` y `pin`. Además: `GET /admin/users` (usuarios y libro), `GET /admin/backup` (descarga `data.json`) y `POST /admin/shutdown`.

## Server autoritativo y no filtrar información oculta

El cliente solo envía intenciones. El server valida cada una en `act` y arma una view distinta para cada jugador. Ejemplos:

- **Truco** (`games/truco.js`, `view`): `hand` es la mano del asiento propio. Las manos de los demás no viajan.
- **Uno** (`games/uno.js`, `view`): `hand` es solo la propia. De los demás viaja `n` (cuántas cartas tienen).
- **Dibuja** (`drawing.js`): la palabra solo va al dibujante, o en las fases `reveal` y `over`. Los demás reciben `mask` con guiones, y las letras reveladas.

Lo mismo vale para las frases de voz (`say`): son públicas y nunca llevan información oculta.

Los tests que lo cubren: `uno-rules.test.js` ("la view nunca trae manos ajenas ni el orden del mazo"), `drawing-rules.test.js` ("el que dibuja ve 3 palabras…; los demás no ven las opciones ni la palabra") y `accounts.test.js` (`/me` no filtra PIN ni token).

## Apagado automático (`IDLE_MIN`)

- `IDLE_MIN` vale 30 por defecto. `0` lo desactiva.
- `lastActivity` se renueva con cada `POST` y con `GET /` (abrir la página). No cuentan los sondeos (`/me`, `/state`, `/voice/poll`).
- Un `setInterval` revisa cada `min(30 s, IDLE_MIN·60 s / 4)`. Si pasó `IDLE_MIN` sin actividad, llama a `shutdown()`.
- `shutdown(motivo)` mata el túnel (usa `.tunnel.pid`), ejecuta `termux-wake-unlock` si existe y sale a los 150 ms. `db.js` guarda los datos al salir.
- También se puede apagar con `POST /admin/shutdown` (solo admin) o con `stop.sh`.
- `GET /server-info` devuelve `idleMin` e `idleLeftMin`, que usa el botón de invitar.
- El server no arranca solo. Solo arranca al boot del celular si se instaló con `instalar.sh --boot`.

## PWA y service worker

- `manifest.webmanifest`: `start_url: "/"`, `display: standalone`, íconos de 192, 512 y maskable 512.
- `sw.js` (caché `truquito-v2`) guarda en caché solo `/vendor/*`, `/img/*`, `/audio/*` e `icon*.png`. Las navegaciones van a la red, y si el server está apagado muestran `offline.html`.
- HTML, JS, CSS, la API y los SSE nunca pasan por la caché. Los archivos de la app se sirven con `no-cache`.
- `boot.js` registra el service worker en `/sw.js`.

## Notas de desfase

- La ruleta del código es americana (0, 00 y 1 a 36, 38 casilleros; `public/js/shared-roulette.js` lo indica en su encabezado). Si algún texto del repo todavía dice "europea" o 37 casilleros, está desactualizado. Esta doc sigue al código.
- Blackjack, ruleta y dibuja usan rutas propias (`/bj`, `/rl`, `/dr`), no el molde de plugin (CLAUDE.md lo dice igual). El truco ya es plugin (`games/truco.js`).

## Ver también

- [Audio, voces y chat de voz](audio-voces-y-chat.md)
- [Pruebas](pruebas.md)
- [Diseño y 3D](diseno-y-3d.md)
- [CLAUDE.md](../CLAUDE.md) (reglas del proyecto) y [README.md](../README.md) (guía de uso)
