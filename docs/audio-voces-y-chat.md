# Audio, voces y chat de voz

Tres sistemas distintos: los efectos de sonido (sintetizados), las voces narradas (síntesis del propio navegador) y el chat de voz (WebRTC entre celulares). Los tres se controlan desde el mismo panel, "Sonido y voces" (botón 🔊 de la barra).

## Efectos de sonido: `Snd` (`public/js/core.js`)

- Sin archivos: todo se sintetiza con WebAudio. Primitivas `Snd.tone()` y `Snd.noise()`; presets como `chip()`, `click()`, `card()`, `tick()`, `whoosh()`, `win()`, `bigwin()`, `lose()` y `bell()`.
- `Snd.vib(patron)` vibra con `navigator.vibrate` solo si el sonido está activo y el volumen de efectos es mayor que 0.
- El `AudioContext` se crea en el primer `pointerdown` de la página (`Snd.init()`), porque los navegadores exigen un gesto del usuario.

**Volúmenes.** Hay cuatro, cada uno de 0 a 1: `Snd.vol.master`, `sfx`, `voice` y `chat`. Se guardan en `localStorage` con la clave `vol` (JSON). El interruptor general es `on`, guardado en `localStorage.snd` (`'0'` = silencio total).

**Curva.** Todos pasan por `curve(v) = v * v`, porque el oído es logarítmico: el 50 % del slider suena como "la mitad".

- Efectos: `master.gain = curve(master)` si `on`, y `out.gain = curve(sfx)`. Los efectos entran por el nodo `out`.
- `Snd.effective = curve(master)` si `on`, si no 0. Lo usan las voces y el chat, que no pasan por WebAudio.
- Las voces aplican la curva dos veces: `Voice.level = Snd.effective * voice²`. El chat hace lo mismo con `chat`.

**Panel** (`openAudio()` en `public/js/audio.js`). Cuatro sliders de 0 a 100 en pasos de 5, uno por volumen. `audioSet()` aplica el cambio mientras se mueve el slider. Al soltarlo, `audioTest()` prueba lo que corresponde: el slider de voces dice "¡Truco!", el de general y efectos suena un `card()`, y el de chat no suena nada. Hay botones para "Probar voz" y para silenciar todo (`toggleSnd()`).

## Voces narradas: `Voice` (`public/js/audio.js`)

Las voces usan `speechSynthesis` del navegador o del celular. No requieren internet ni archivos.

**Elección de voz** (`Voice.score()`, `Voice.pick()`). Solo voces en español. Puntaje: la **calidad pesa más que el acento**.
- Calidad: +60 si el nombre dice `neural`, `natural`, `premium`, `enhanced`, `wavenet`, `studio`, `online`, `network`, `siri`, `hd` o `alta calidad`; −40 si dice `compact`, `embedded`, `x-low`, `low`, `espeak` o `festival` (las robóticas).
- Voces de red (no `localService`, p. ej. las de Google): +25 si hay internet; −100 sin internet o si ya fallaron en esta sesión (`Voice.bad`).
- Acento: `es-AR` +30, latino (`es-US`, `es-419`, `es-MX`…) +22, `es-ES` +15, otros `es` +8.

**Respaldo.** Si una voz de red falla (`onerror`) o no arranca en 2,5 s, se descarta, la frase se reintenta con la mejor voz local y no se vuelve a usar la de red en esa sesión.

**Elegir a mano** (panel 🔊 → Voz): lista las voces en español del celular ordenadas por puntaje, con "Automática" arriba (`localStorage.voicepick` = `voiceURI`; vacío = automática). También hay un deslizador de **velocidad** (70–140 %, `localStorage.voicerate`, por defecto 105 %). Si la mejor voz disponible es de baja calidad, el panel muestra cómo instalar voces mejores en Android (Texto a voz → Servicios de voz de Google → Instalar datos de voz → Español). Cada jugador oye con la voz de su propio celular.

**Clips pregrabados con voz neuronal** (`public/audio/voz/<voz>/<slug>.mp3`, índice `public/audio/voz/index.json`). Para las **frases fijas** (cantos del Truco, `¡Salto!`/`¡UNO!` del Uno, `No va más` y `Sale el N, color` de la ruleta, `Flop/Turn/River`, tiradas de dados de La Vida: 116 frases en `tools/voz/frases.js`) hay audios generados una sola vez con Piper (gratis, offline) en dos voces: **Daniela** (Argentina, por defecto) y **Claude** (México). `Voice.say` busca la frase (en minúsculas, ya limpia) en el índice; si hay clip lo reproduce (`Voice.playClip`, mismo volumen "Voces", misma cola: nunca se pisan) y si no, o si el clip falla, la dice la voz del celular. Las frases con **nombres o montos** ("Ana se retira", "Gana Beto 360") siguen con la voz del celular. Se elige en el panel 🔊 → "Voz de los cantos" (`localStorage.voiceclip` = `ar` | `mx` | `off`). El cliente baja los clips de la voz elegida en segundo plano (`Voice.warm`, ~1 MB, queda en el caché; no lo hace con "ahorro de datos"). Licencias: ver `public/vendor/LICENSES.md` (los de `ar` son CC BY-SA 4.0).
- **Agregar una frase fija nueva:** sumarla en `tools/voz/frases.js`, `node tools/voz/frases.js > tools/voz/frases.json`, y regenerar con `tools/voz/generar.py` (requiere `pip install piper-tts`, ffmpeg y los modelos `es_AR-daniela-high` y `es_MX-claude-high` de `huggingface.co/rhasspy/piper-voices`; instrucciones en el encabezado del script). `test/voz-clips.test.js` falla si `frases.json` quedó desactualizado o falta un clip.
- La clave del índice es el texto que dice el server tal cual lo limpia `Voice.say` (minúsculas, `+2` → "más 2"); si cambia esa limpieza hay que cambiarla también en `tools/voz/frases.js`.

**Por qué no hay voz neuronal para todo:** los nombres y montos son dinámicos (no se pueden pregrabar) y correr un modelo neuronal dentro del navegador pesa decenas de MB y mucha CPU para un celular. Por eso la voz neuronal se usa solo para las frases fijas, pregrabada, y lo demás queda con la voz del celular (gratis, liviana, sin internet). Quedan mezcladas dos voces solo en los juegos con nombres (Póker, Blackjack, Chinchón, Vida, Dibuja); el Truco, la ruleta y los cantos del Uno salen completos con la voz grabada. Ver [decisiones](decisiones.md).

**Qué dice** (`Voice.say(texto, asiento, importante)`):

- Si `level <= 0.001`, no dice nada.
- Limpia el texto: deja letras, números y `¡!¿?+.,-`. Reemplaza `+N` por "más N".
- Velocidad según el panel (105 % por defecto). Tono `0.9 + (asiento % 6) × 0.04`, así cada asiento suena apenas distinto sin deformar la voz. Volumen `min(1, level)`.

**Cola.**

- Una voz a la vez. Al terminar (`onend` u `onerror`) espera 120 ms y sigue con la próxima.
- `MAXQ = 4`: si se acumulan más frases, se descartan las más viejas que no sean importantes.
- `STALE_MS = 5000`: una frase no importante que esperó más de 5 s se saltea, porque ya no sirve.
- Las frases importantes (`h: 1`, por ejemplo un resultado) no se descartan por viejas.
- Si el navegador no avisa que terminó, un watchdog da la frase por dicha a los `2500 + caracteres × 140` ms.
- `Voice.stop()` vacía la cola y cancela lo que está sonando. Se llama en `go()`, al cambiar de pantalla.

**Alimentar la voz desde una pantalla** (`Voice.feed(clave, lista)`). La `lista` es el campo `say` de la view. `feed` guarda en `seen[clave]` el último `n` leído, y dice solo las frases con `n` mayor. La primera vez no relee el historial: solo toma nota. Si el `n` máximo baja (la lista se reinició), también solo anota. `Voice.reset(clave)` borra esa memoria; cada pantalla lo llama al entrar.

## Frases desde el server

Formato de cada frase: `{ n, s, t, h? }`.

- `n`: número creciente dentro del juego.
- `s`: asiento o índice del jugador que la dice.
- `t`: texto.
- `h: 1`: importante (resultado de una mano, una ronda o una partida).

Hay dos fábricas de frases:

| Fábrica | Máximo | Quién la usa |
|---|---|---|
| `sayfeed.js`: `sayFeed(max = 8)` → `{say(asiento, t, hi), list()}` | 8 por defecto | `blackjack.js`, `drawing.js`, `roulette.js` (raíz); `chinchon`, `poker`, `vida` (plugins) |
| `say(asiento, t)` con un arreglo propio (`room.say` en `server.js`, `T.say` en `uno.js`) | 6 | Truco (`server.js`), Uno (`games/uno.js`) |

Las frases van dentro de la view como `say`. Son públicas: nunca llevan mano ajena, palabra oculta ni carta tapada (ver el encabezado de `sayfeed.js`).

Algunos juegos atrasan la voz para que coincida con la animación. El server resuelve todo de golpe, así que el cliente dramatiza: en Blackjack (`public/js/blackjack.js`) la voz se dice cuando la carta se ve. En Dibuja la palabra solo se dice al terminar el turno, y en la Ruleta el número recién se dice al resolver el giro.

## Agregar voz a un juego nuevo (plugin)

1. **Server** (`games/<k>.js`). Crear el feed y decir cosas en los eventos públicos:

   ```js
   const feed = require('../sayfeed')();          // o: const sayFeed = require('../sayfeed'); sayFeed()
   feed.say(seat, 'Sacó doble seis', true);        // hi = true para resultados
   ```

2. **View.** Incluir `say: feed.list()` en `view(id)`.
3. **Cliente** (`public/js/games/<k>.js`). En `enter<K>()` llamar `Voice.reset('<k>')`. En cada mensaje del stream que traiga `say`, llamar `Voice.feed('<k>', d.say)`.
4. **Reglas de contenido** (CLAUDE.md). Frases de hasta 45 caracteres y 8 palabras, en español rioplatense y públicas. Una frase no se dice antes de que se vea lo que cuenta (resultado de los dados, la carta, el número de la ruleta). Voice limpia los símbolos (el `$` se pierde), así que no conviene depender de ellos.
5. **Tests.** Copiar el patrón de `test/vida-rules.test.js`: que la view traiga `say` con `n` creciente, que dos jugadores reciban exactamente las mismas frases, que no haya datos ocultos ni `$`, y que ninguna frase pase de cierto largo con nombres largos.

## Chat de voz

Es un chat global, de una sola sala para todos los juegos. El audio viaja directo entre celulares (WebRTC). El server solo hace de cartero de señales.

### Server (`voice.js`)

- Identifica a cada persona por su nombre de usuario. El token nunca sale del server.
- `MAX = VOICE_MAX` (6 por defecto). Si la sala está llena, `join` responde `El chat de voz está lleno (máx N)`.
- `STALE_MS = VOICE_STALE_MS` (12000 por defecto). Quien no sondea en ese tiempo se da de baja: celular bloqueado o sin red.
- `signal {to, data}` deja la señal en el buzón del destinatario: máximo 200 mensajes, y hasta 20 000 caracteres por señal. Si el destinatario ya no está, la señal se pierde sin error.
- `poll(id)` devuelve `{in, me, peers, msgs, max, ice}` y vacía el buzón. Solo quien está adentro recibe `ice`.
- Rutas: `GET /voice/poll?id=` y `POST /voice/act` con `join`, `leave` o `signal`.

**Servidores ICE.** Por defecto, `VOICE_STUN` vale `stun:stun.l.google.com:19302,stun:stun1.l.google.com:19302`. `VOICE_STUN=""` lo apaga, y `VOICE_STUN="stun:a,stun:b"` usa otros. **No hay TURN configurado** en el repo.

### Cliente (`public/js/chat.js`, objeto `Chat`)

- `join()` pide el micrófono con `echoCancellation`, `noiseSuppression` y `autoGainControl`. Después llama a `join` en el server. Si el server rechaza la entrada, libera el micrófono.
- `loop()` sondea cada 1 s mientras haya pares sin conectar, y cada 3 s cuando todos están conectados.
- **Malla completa.** Hay un `RTCPeerConnection` por par. El que inicia es el de nombre menor, según `d.me < n` en `poll()`: quien inicia manda la oferta y el otro responde. Así nunca hay dos ofertas cruzadas. La comparación es la de strings de JavaScript, es decir por código Unicode, no por orden de diccionario (mayúsculas y acentos se ordenan distinto).
- **Señales.** `offer`, `answer` e `ice`. Los candidatos ICE se juntan durante 250 ms y se mandan de a varios. Cada señal lleva `g` (id de la conexión), para descartar las viejas.
- **Audio.** Bitrate máximo de 24 kbps por par.
- **Reintentos.** Si el que inicia no se conecta en 10 s, cierra la conexión y reintenta en el próximo sondeo. Lo mismo pasa si su conexión queda en `failed`. El que no inicia espera la oferta y no reintenta por su cuenta.
- **Volumen.** `applyVol()` deja `audio.volume = Snd.effective * curve(vol.chat)` en cada par.
- **Micrófono.** `toggleMic()` silencia o activa las pistas. El botón 🎙️ de la barra muestra el estado.
- Al cerrar la página (`pagehide`) manda `leave` con `keepalive`.

**Requisito de contexto seguro.** El navegador solo da el micrófono con `https` o `localhost`. Entonces hay que entrar por el link de internet (el túnel) o desde el celular que aloja el server. Por la IP de la wifi (`http://192.168…`) el micrófono no anda, y `Chat.why()` lo explica en pantalla.

### Límites conocidos

- **Sin TURN.** Solo se usa STUN, así que entre redes con NAT restrictivo (algunos NAT simétricos y redes móviles) la conexión puede no formarse. El panel muestra ese par en estado `fail`, y no hay audio con esa persona.
- **Malla completa.** Cada celular abre una conexión con cada otro. Con 6 personas son 5 conexiones por celular. Por eso el tope es 6 (`VOICE_MAX`).
- **El server sigue en el camino de las señales.** El audio no pasa por el server, pero la señalización y los sondeos (1 a 3 s) sí le pegan al celular que aloja.
- **Una sola sala.** No hay chat por mesa: quien está en el chat de voz oye a todos, jueguen a lo que jueguen.

Tests: `test/voice-rules.test.js` (7 tests): entrar y salir, señales al destinatario, tope de personas, baja por inactividad, configuración de ICE y las rutas HTTP.

## Gráficos (`Gfx` en `public/js/audio.js`)
Selector en el panel 🔊: **Automática** (por defecto), **Alta**, **Liviana** o **Sin 3D (2D)**; `localStorage.gfx`. Lo usan los juegos con 3D real (ruleta y La Vida): `Gfx.use3d` (false = no cargar three.js y usar la versión 2D/CSS), `Gfx.low` (true = `setPixelRatio(1)`, sin sombras, texturas más chicas, menos segmentos, tope de 30 fps), `Gfx.report(msPorCuadro)` (en Automática, si el promedio de 40 cuadros seguidos pasa de 38 ms se pasa a liviana, se avisa con un toast y se recuerda en `localStorage.gfxauto`) y `Gfx.onChange(fn)` (el juego reconstruye lo suyo al cambiar el modo sin perder el estado de la partida).

## Ver también

- [Arquitectura](arquitectura.md): cómo llegan los eventos y las frases a la pantalla, y el molde de plugin.
- [Pruebas](pruebas.md): `VOICE_MAX`, `VOICE_STALE_MS` y el simulador de voz para Playwright.
- [Diseño y 3D](diseno-y-3d.md)
- [CLAUDE.md](../CLAUDE.md): reglas del proyecto (decisiones del dueño).
