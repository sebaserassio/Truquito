// Reglas de "Dibuja y adivina": sala, permisos, tiempos, puntajes, palabra oculta, trazos, apuestas (pozo) y fin de partida.
// Se prueba el módulo en el mismo proceso (con los tiempos acortados) y una partida completa contra `node server.js`.
process.env.DR_PICK_MS = '600';    // 15 s en producción
process.env.DR_TURN_MS = '1500';   // 75 s
process.env.DR_REVEAL_MS = '200';  // 6 s
const test = require('node:test');
const assert = require('node:assert/strict');
const { beforeEach } = test;
const { inProcessDb, rigRandom, startServer, until, sleep } = require('./helpers');

const db = inProcessDb('dr-unit');
const D = require('../drawing')(db);
const rnd = rigRandom();
const PICK_MS = 600, TURN_MS = 1500, REVEAL_MS = 200;
const WORDS = D.WORDS;

const todos = [];
let nUser = 0;
function user(saldo = 1000) {
  const u = db.login('Dr' + String(nUser++).padStart(3, '0'), '1234').user;
  db.credit(u, saldo - u.balance, 'test');
  todos.push(u);
  return u;
}
const act = (u, a, x = {}) => D.act(u.token, { a, ...x });
const V = (u) => D.view(u.token);
const stroke = (u, x = {}) => D.stroke(u.token, x);
const chat = (u) => V(u).chat;

// Cierra lo que haya quedado: el host cancela, se baja la apuesta y todos salen.
function limpiar() {
  const host = todos.find((u) => V(u).joined && V(u).host);
  if (host) { act(host, 'reset'); act(host, 'bet', { amount: 0 }); act(host, 'rounds', { n: 2 }); }
  for (const u of todos) act(u, 'leave');
}
beforeEach(limpiar);
test.after(() => { limpiar(); rnd.restore(); });

// Sala de n jugadores; el primero es host. Devuelve los usuarios.
function sala(n, { bet = 0, rounds = 2, saldo = 1000 } = {}) {
  const us = Array.from({ length: n }, () => user(saldo));
  for (const u of us) assert.equal(act(u, 'join'), null);
  assert.equal(act(us[0], 'bet', { amount: bet }), null);
  assert.equal(act(us[0], 'rounds', { n: rounds }), null);
  return us;
}
// Empieza la partida con las opciones de palabra [WORDS[i], WORDS[0], WORDS[1]] del primer turno (azar controlado).
function empezar(us, palabra = 'bombilla') {
  const i = WORDS.indexOf(palabra);
  assert.ok(i >= 0, 'palabra de la lista: ' + palabra);
  rnd.queue.length = 0;
  rnd.queue.push(i, 0, 0);
  assert.equal(act(us[0], 'start'), null);
  assert.equal(V(us[0]).phase, 'choosing');
  assert.equal(V(us[0]).drawer, 0);
}
const dibujante = (us) => us[V(us[0]).drawer];
function elegir(us, palabra = 'bombilla') {
  const d = dibujante(us);
  assert.ok(V(d).options.includes(palabra), 'opciones: ' + V(d).options);
  assert.equal(act(d, 'choose', { word: palabra }), null);
  assert.equal(V(d).phase, 'drawing');
}

// ---------------------------------------------------------------- sala y permisos
test('dibujo: el primero que entra es host; solo el host elige apuesta y rondas, empieza y cancela', () => {
  const [a, b, c] = [user(), user(), user()];
  for (const u of [a, b, c]) act(u, 'join');
  assert.equal(V(a).host, true);
  assert.equal(V(b).host, false);
  for (const [accion, extra] of [['bet', { amount: 10 }], ['rounds', { n: 3 }], ['start', {}]]) assert.equal(act(b, accion, extra), 'Solo el host en el lobby', accion);
  assert.equal(act(b, 'reset'), 'Solo el host');
  assert.equal(act(user(), 'start'), 'Solo el host en el lobby', 'quien ni está en la sala no empieza');
});

test('dibujo: las rondas son 1, 2 o 3 (cualquier otro valor deja 2) y la apuesta es un entero de 0 a 100.000', () => {
  const [a] = sala(2);
  for (const n of [1, 3, 2]) { act(a, 'rounds', { n }); assert.equal(V(a).rounds, n); }
  for (const n of [0, 4, 'x', -1, 99]) { act(a, 'rounds', { n }); assert.equal(V(a).rounds, 2, 'n=' + n); }
  for (const amount of [-1, 100001, 'abc', NaN, 1e9]) assert.equal(act(a, 'bet', { amount }), 'Apuesta inválida', String(amount));
  assert.equal(act(a, 'bet', { amount: 100000 }), null);
  assert.equal(V(a).bet, 100000);
  assert.equal(act(a, 'bet', { amount: 0 }), null);
});

test('dibujo: de 2 a 12 jugadores (no se empieza con menos de 2 ni se entra el 13º)', () => {
  const a = user();
  act(a, 'join');
  assert.equal(act(a, 'start'), 'Se necesitan al menos 2 jugadores');
  const otros = Array.from({ length: 11 }, () => user());
  for (const u of otros) assert.equal(act(u, 'join'), null);
  assert.equal(V(a).players.length, 12);
  assert.equal(act(user(), 'join'), 'Sala llena (máx 12)');
  assert.equal(act(otros[0], 'join'), null, 'volver a entrar es inofensivo');
  assert.equal(V(a).players.length, 12);
  assert.equal(act(a, 'start'), null, 'con 12 se puede empezar');
});

test('dibujo: si el host se va del lobby el siguiente jugador pasa a ser host', () => {
  const [a, b, c] = sala(3);
  assert.equal(act(a, 'leave'), null);
  assert.equal(V(b).host, true);
  assert.equal(V(c).host, false);
  assert.equal(V(a).joined, false);
});

test('dibujo: sin sesión válida o sin entrar a la sala no se puede hacer nada', () => {
  assert.equal(D.act('token-falso', { a: 'join' }), 'Sesión inválida');
  const u = user();
  assert.equal(act(u, 'guess', { text: 'hola' }), 'No estás en la sala');
  assert.equal(act(u, 'choose', { word: 'mate' }), 'No estás en la sala');
  assert.equal(stroke(u, { p: [[1, 1]] }), 'No estás dibujando');
  assert.equal(D.has(u.token), false);
  act(u, 'join');
  assert.equal(D.has(u.token), true);
});

test('dibujo: con la partida empezada no se entra, no se sale ni se cambia la apuesta (solo el host cancela)', () => {
  const us = sala(3);
  empezar(us);
  const nuevo = user();
  assert.equal(act(nuevo, 'join'), 'Partida en curso');
  assert.equal(V(nuevo).joined, false);
  for (const u of us) assert.equal(act(u, 'leave'), 'Partida en curso');
  assert.equal(act(us[0], 'bet', { amount: 5 }), 'Solo el host en el lobby');
  assert.equal(act(us[0], 'start'), 'Solo el host en el lobby');
  assert.equal(act(us[1], 'reset'), 'Solo el host');
  assert.equal(V(us[0]).players.length, 3);
  assert.equal(act(us[0], 'reset'), null);
  assert.equal(V(us[0]).phase, 'lobby');
  assert.equal(act(nuevo, 'join'), null, 'cancelada la partida se vuelve a poder entrar');
});

// ---------------------------------------------------------------- elección y palabra oculta
test('dibujo: el que dibuja ve 3 palabras y elige una; los demás no ven las opciones ni la palabra', () => {
  const us = sala(3);
  empezar(us);
  const d = dibujante(us), otros = us.filter((u) => u !== d);
  assert.equal(V(d).options.length, 3);
  assert.equal(new Set(V(d).options).size, 3);
  for (const o of otros) { assert.equal(V(o).options, null); assert.equal(V(o).word, null); }
  const json = JSON.stringify(V(otros[0]));
  for (const w of V(d).options) assert.ok(!json.includes(w), 'la vista de otro jugador no contiene "' + w + '"');
  assert.equal(act(otros[0], 'choose', { word: 'bombilla' }), 'No podés elegir ahora');
  assert.equal(act(d, 'choose', { word: 'palabra-inventada' }), 'Palabra inválida');
  assert.equal(act(d, 'choose', { word: 'bombilla' }), null);
  assert.equal(act(d, 'choose', { word: 'mate' }), 'No podés elegir ahora', 'ya eligió');
});

test('dibujo: si el que dibuja no elige a tiempo se toma la primera palabra', async () => {
  const us = sala(2);
  empezar(us);
  const d = dibujante(us);
  const primera = V(d).options[0];
  await until(() => V(d).phase === 'drawing', 'pasa a dibujar', PICK_MS + 1500);
  assert.equal(V(d).word, primera);
});

test('dibujo: durante el dibujo los que adivinan ven guiones (uno por letra, respetando espacios) y nunca la palabra', () => {
  const us = sala(3);
  empezar(us, 'dulce de leche');
  elegir(us, 'dulce de leche');
  const d = dibujante(us), g = us.find((u) => u !== d);
  assert.equal(V(d).word, 'dulce de leche');
  assert.equal(V(d).mask, null, 'el que dibuja ve la palabra, no la máscara');
  assert.equal(V(g).word, null);
  assert.equal(V(g).mask, '_____ __ _____');
  assert.ok(!JSON.stringify(V(g)).includes('dulce de leche'));
  assert.equal(V(g).options, null);
  assert.equal(V(g).isDrawer, false);
  assert.equal(V(d).isDrawer, true);
  const poll = D.poll(g.token, 0, 0);
  assert.ok(!JSON.stringify(poll).includes('dulce'), 'tampoco por el polling de respaldo');
  assert.equal(D.poll(new Date().toString(), 0, 0).word, null, 'ni un espectador');
});

test('dibujo: se revela una letra de pista al 40% y otra al 70% del tiempo', async () => {
  const us = sala(2);
  empezar(us, 'bombilla');
  elegir(us, 'bombilla');
  const g = us.find((u) => u !== dibujante(us));
  const reveladas = () => [...V(g).mask].filter((c) => c !== '_' && c !== ' ').length;
  assert.equal(reveladas(), 0);
  await sleep(TURN_MS * 0.4 + 120);
  assert.equal(reveladas(), 1, 'a los ~40%');
  await sleep(TURN_MS * 0.3);
  assert.equal(reveladas(), 2, 'a los ~70%');
  assert.match('bombilla', new RegExp('^' + V(g).mask.replace(/_/g, '.') + '$'), 'las letras reveladas están en su lugar');
  await until(() => V(g).phase === 'reveal', 'fin del turno', TURN_MS);
  assert.equal(V(g).word, 'bombilla', 'al terminar el turno se muestra la palabra');
});

// ---------------------------------------------------------------- adivinar
test('dibujo: no importan mayúsculas, acentos ni espacios de más al adivinar', () => {
  const us = sala(4);
  empezar(us, 'araña');
  elegir(us, 'araña');
  const g = us.filter((u) => u !== dibujante(us));
  for (const [u, texto] of [[g[0], '  ARAÑA '], [g[1], 'arana'], [g[2], 'Árañá']]) {
    act(u, 'guess', { text: texto });
    assert.equal(V(u).players.find((p, i) => i === V(u).you).guessed, true, texto);
  }
});

test('dibujo: los intentos incorrectos los ven todos en el chat; los aciertos no muestran la respuesta', () => {
  const us = sala(3);
  empezar(us);
  elegir(us, 'bombilla');
  const d = dibujante(us), [g1, g2] = us.filter((u) => u !== d);
  act(g1, 'guess', { text: 'termo' });
  for (const u of us) assert.ok(chat(u).some((c) => c.k === 'guess' && c.t === 'termo'), 'todos ven el intento');
  act(g1, 'guess', { text: 'bombilla' });
  for (const u of us) {
    const txt = JSON.stringify(chat(u));
    assert.ok(!chat(u).some((c) => c.k === 'guess' && /bombilla/i.test(c.t)), 'la respuesta correcta no se publica');
    assert.ok(!/bombilla/i.test(txt.replace(/La palabra era[^"]*/g, '')), 'ni en otro lado del chat');
  }
  assert.ok(chat(g2).some((c) => c.k === 'sys' && /adivinó/.test(c.t)));
});

test('dibujo: "¡Casi!" solo en palabras de 5+ letras con una letra de diferencia, y solo lo ve quien lo intentó', () => {
  const us = sala(3);
  empezar(us);
  elegir(us, 'bombilla');
  const d = dibujante(us), [g1, g2] = us.filter((u) => u !== d);
  act(g1, 'guess', { text: 'bombila' });
  assert.ok(chat(g1).some((c) => c.k === 'close' && c.t.includes('Casi')));
  assert.ok(!chat(g2).some((c) => c.k === 'close'), 'los demás no lo ven');
  assert.ok(!chat(d).some((c) => c.k === 'close'));
  act(g2, 'guess', { text: 'bomb' });
  assert.ok(!chat(g2).some((c) => c.k === 'close'), 'con dos o más letras de diferencia no hay "casi"');
  assert.equal(V(g1).players[V(g1).you].guessed, false);
});

test('dibujo: en palabras de menos de 5 letras no hay "casi"', () => {
  const us = sala(2);
  empezar(us, 'mate');
  elegir(us, 'mate');
  const g = us.find((u) => u !== dibujante(us));
  act(g, 'guess', { text: 'mata' });
  assert.ok(!chat(g).some((c) => c.k === 'close'));
});

test('dibujo: el que dibuja no puede adivinar su propio dibujo; no se adivina dos veces ni fuera del turno de dibujo', () => {
  const us = sala(3);
  empezar(us);
  const d = dibujante(us), [g1, g2] = us.filter((u) => u !== d);
  act(g1, 'guess', { text: 'bombilla' });
  assert.equal(V(g1).players[V(g1).you].guessed, false, 'todavía se está eligiendo la palabra');
  elegir(us, 'bombilla');
  act(d, 'guess', { text: 'bombilla' });
  assert.equal(V(d).players[V(d).you].guessed, false);
  assert.equal(V(d).players[V(d).you].gain, 0);
  act(g1, 'guess', { text: 'bombilla' });
  const puntos = V(g1).players[V(g1).you].gain;
  assert.ok(puntos > 0);
  const total = V(g1).players.reduce((s, p) => s + p.gain, 0);
  act(g1, 'guess', { text: 'bombilla' });
  act(g1, 'guess', { text: 'otra cosa' });
  assert.equal(V(g1).players[V(g1).you].gain, puntos, 'no suma de nuevo');
  assert.equal(V(g1).players.reduce((s, p) => s + p.gain, 0), total);
  assert.ok(!chat(g2).some((c) => c.k === 'guess' && c.t === 'otra cosa'), 'luego de acertar no se escribe');
});

// ---------------------------------------------------------------- puntajes
test('dibujo: puntos: adivinar 100 + hasta 150 según el tiempo, +25 al primero; el que dibuja 40 + hasta 30 por cada acierto', async () => {
  const us = sala(3);
  empezar(us);
  elegir(us, 'bombilla');
  const d = dibujante(us), [g1, g2] = us.filter((u) => u !== d);
  const dur = V(d).durMs;
  assert.equal(dur, TURN_MS);
  // primer acierto, casi sin demora
  const h1 = V(g1).left; act(g1, 'guess', { text: 'bombilla' }); const l1 = V(g1).left;
  const ganG1 = V(g1).players[V(g1).you].gain;
  const entre = (x, lo, hi) => assert.ok(x >= lo && x <= hi, `${x} no está entre ${lo} y ${hi}`);
  entre(ganG1, 100 + Math.round((150 * l1) / dur) + 25, 100 + Math.round((150 * h1) / dur) + 25);
  assert.ok(ganG1 <= 275 && ganG1 > 250, 'con el reloj casi lleno: ~275');
  const dibujo1 = V(d).players[V(d).you].gain;
  entre(dibujo1, 40 + Math.round((30 * l1) / dur), 40 + Math.round((30 * h1) / dur));
  assert.equal(V(d).phase, 'drawing', 'falta uno que adivine');
  // segundo acierto, con la mitad del tiempo ya gastado
  await sleep(TURN_MS * 0.5);
  const h2 = V(g2).left; act(g2, 'guess', { text: 'bombilla' }); const l2 = V(g2).left;
  const ganG2 = V(g2).players[V(g2).you].gain;
  entre(ganG2, 100 + Math.round((150 * l2) / dur), 100 + Math.round((150 * h2) / dur));
  assert.ok(ganG2 < 100 + 150 * 0.6 && ganG2 > 100 + 150 * 0.3, 'a mitad de tiempo: ~175 sin bono de primero: ' + ganG2);
  const dibujo2 = V(d).players[V(d).you].gain - dibujo1;
  entre(dibujo2, 40 + Math.round((30 * l2) / dur), 40 + Math.round((30 * h2) / dur));
  assert.ok(dibujo2 < dibujo1, 'cuanto antes se acierta, más suma el que dibuja');
  // puntaje total en la tabla
  const v = V(g1);
  assert.equal(v.players[v.drawer].score, dibujo1 + dibujo2);
  assert.equal(v.players[v.you].score, ganG1);
  // terminaron todos: el turno se cierra en el acto y se muestra la palabra y los puntos
  assert.equal(v.phase, 'reveal');
  assert.equal(v.word, 'bombilla');
  assert.equal(v.recap.word, 'bombilla');
  assert.equal(v.recap.nobody, false);
  assert.deepEqual(v.recap.gains.map((g) => g.pts).sort((x, y) => x - y), [dibujo1 + dibujo2, ganG1, ganG2].sort((x, y) => x - y));
});

test('dibujo: si nadie adivina, nadie suma en ese turno y se muestra la palabra al acabarse el tiempo', async () => {
  const us = sala(3);
  empezar(us);
  elegir(us, 'bombilla');
  const t0 = Date.now();
  act(us.find((u) => u !== dibujante(us)), 'guess', { text: 'cualquier cosa' });
  await until(() => V(us[0]).phase === 'reveal', 'se acaba el tiempo', TURN_MS + 1500);
  assert.ok(Date.now() - t0 >= TURN_MS - 50, 'el turno dura DR_TURN_MS');
  const v = V(us[0]);
  assert.equal(v.recap.nobody, true);
  assert.deepEqual(v.recap.gains, []);
  assert.deepEqual(v.players.map((p) => p.score), [0, 0, 0]);
  assert.equal(v.word, 'bombilla');
  assert.ok(chat(us[1]).some((c) => /Nadie adivinó/.test(c.t)));
});

// ---------------------------------------------------------------- trazos
test('dibujo: solo el que dibuja puede dibujar, y solo mientras dibuja', () => {
  const us = sala(3);
  empezar(us);
  const d = dibujante(us), g = us.find((u) => u !== d);
  const punto = { sid: 1, c: '#ff0000', w: 6, p: [[10, 10], [20, 20]] };
  assert.equal(stroke(d, punto), 'No estás dibujando', 'todavía está eligiendo');
  elegir(us, 'bombilla');
  assert.equal(stroke(g, punto), 'No estás dibujando');
  assert.equal(stroke(user(), punto), 'No estás dibujando', 'un desconocido tampoco');
  assert.equal(stroke(d, punto), null);
  assert.equal(V(g).n, 1);
});

test('dibujo: los trazos se recuperan al volver a entrar (polling con since/ver), con deshacer y borrar todo', () => {
  const us = sala(2);
  empezar(us);
  elegir(us, 'bombilla');
  const d = dibujante(us), g = us.find((u) => u !== d);
  stroke(d, { sid: 1, c: '#00ff00', w: 3, p: [[1, 1], [2, 2]] });
  stroke(d, { sid: 2, c: '#0000ff', w: 8, p: [[5, 5]] });
  let ver = V(g).ver;
  let p = D.poll(g.token, 0, ver);
  assert.equal(p.chunks.length, 2);
  assert.equal(p.reset, false);
  assert.equal(D.poll(g.token, 1, ver).chunks.length, 1, 'solo los nuevos desde "since"');
  assert.equal(D.poll(g.token, 0, ver - 1).reset, true, 'si cambió la versión se pide todo de nuevo');
  assert.equal(D.poll(g.token, 0, ver - 1).chunks.length, 2);
  stroke(d, { op: 'undo' });
  assert.equal(D.poll(g.token, 0, V(g).ver).chunks.length, 1, 'deshacer quita el último trazo');
  assert.notEqual(V(g).ver, ver);
  stroke(d, { op: 'clear' });
  assert.equal(V(g).n, 0);
  assert.equal(stroke(g, { op: 'clear' }), 'No estás dibujando', 'los que adivinan no borran');
});

test('dibujo: los trazos se sanean (color válido, grosor 1 a 40, coordenadas dentro de la pizarra, 80 puntos como máximo)', () => {
  const us = sala(2);
  empezar(us);
  elegir(us, 'bombilla');
  const d = dibujante(us), g = us.find((u) => u !== d);
  stroke(d, { sid: 1, c: 'rojo; alert(1)', w: 9999, p: [[-50, 5000], ['x', 3]] });
  stroke(d, { sid: 2, c: '#AABBCC', w: -4, p: Array.from({ length: 200 }, (_, i) => [i, i]) });
  stroke(d, { sid: 3, c: '#123456', w: 4, p: [] });
  stroke(d, { sid: 4, c: '#123456', w: 4 });
  const { chunks } = D.poll(g.token, 0, V(g).ver);
  assert.equal(chunks.length, 2, 'los trazos vacíos se descartan');
  assert.equal(chunks[0].c, '#000000');
  assert.equal(chunks[0].w, 40);
  assert.deepEqual(chunks[0].p, [[0, 750], [0, 3]]);
  assert.equal(chunks[1].c, '#AABBCC');
  assert.equal(chunks[1].w, 1);
  assert.equal(chunks[1].p.length, 80);
});

test('dibujo: datos mal formados (texto que no es string, puntos que no son pares) no rompen nada', () => {
  const us = sala(2);
  empezar(us);
  elegir(us, 'bombilla');
  const d = dibujante(us), g = us.find((u) => u !== d);
  for (const text of [123, {}, null, undefined, ['otra'], true]) assert.doesNotThrow(() => act(g, 'guess', { text }), String(text));
  assert.ok(chat(g).some((c) => c.k === 'guess' && c.t === '123'));
  assert.doesNotThrow(() => stroke(d, { sid: 1, p: [null, 5, 'x', [3, 4]] }));
  assert.deepEqual(D.poll(g.token, 0, V(g).ver).chunks.map((c) => c.p), [[[3, 4]]]);
  assert.equal(stroke(d, { sid: 2, p: [null] }), null);
  assert.equal(V(g).n, 1, 'un trazo sin puntos válidos se descarta');
});

test('dibujo: terminado el turno ya no se puede dibujar', async () => {
  const us = sala(2);
  empezar(us);
  elegir(us, 'bombilla');
  const d = dibujante(us), g = us.find((u) => u !== d);
  act(g, 'guess', { text: 'bombilla' });
  assert.equal(V(d).phase, 'reveal');
  assert.equal(stroke(d, { sid: 1, p: [[1, 1]] }), 'No estás dibujando');
});

// ---------------------------------------------------------------- apuestas y fin de partida
test('dibujo: con apuesta se descuenta al empezar y se devuelve si el host cancela; no empieza si alguien no tiene saldo', () => {
  const [a, b, c] = sala(3, { bet: 200 });
  db.credit(c, 150 - c.balance, 'test');
  const err = act(a, 'start');
  assert.match(err, /no tiene saldo para la apuesta \(200/);
  assert.ok(err.includes(c.name));
  assert.equal(a.balance, 1000);
  assert.equal(V(a).phase, 'lobby');
  db.credit(c, 1000 - c.balance, 'test');
  assert.equal(act(a, 'start'), null);
  for (const u of [a, b, c]) assert.equal(u.balance, 800, 'escrow');
  assert.equal(act(a, 'reset'), null);
  for (const u of [a, b, c]) assert.equal(u.balance, 1000, 'devuelto');
  assert.equal(act(a, 'reset'), null);
  for (const u of [a, b, c]) assert.equal(u.balance, 1000, 'cancelar de nuevo no devuelve de más');
});

test('dibujo: ronda por jugador: todos dibujan una vez por ronda, en orden, y el pozo va para el de más puntos (el dinero se conserva)', async () => {
  const us = sala(3, { bet: 100, rounds: 2 });
  const suma = us.reduce((s, u) => s + u.balance, 0);
  empezar(us);
  assert.equal(V(us[0]).total, 6);
  const orden = [];
  for (let turno = 1; turno <= 6; turno++) {
    await until(() => V(us[0]).phase === 'choosing' && V(us[0]).turn === turno, 'turno ' + turno, 2000);
    const d = dibujante(us);
    orden.push(us.indexOf(d));
    const palabra = V(d).options[1];
    assert.equal(act(d, 'choose', { word: palabra }), null);
    for (const g of us) if (g !== d) act(g, 'guess', { text: palabra }); // todos aciertan: el turno se cierra en el acto
    assert.equal(V(d).phase, 'reveal');
  }
  assert.deepEqual(orden, [0, 1, 2, 0, 1, 2], 'cada ronda dibuja cada jugador una vez, en el orden de la sala');
  await until(() => V(us[0]).phase === 'over', 'fin', 2000);
  const v = V(us[0]);
  const ranking = v.final.ranking;
  assert.deepEqual(ranking.map((r) => r.score), [...ranking.map((r) => r.score)].sort((x, y) => y - x), 'ranking ordenado');
  assert.equal(v.final.winners.length, 1);
  assert.equal(v.final.winners[0], ranking[0].name);
  assert.equal(v.final.payout, 300, 'el pozo completo (3 × 100)');
  const ganador = us.find((u) => u.name === v.final.winners[0]);
  for (const u of us) assert.equal(u.balance, u === ganador ? 1000 + 200 : 900, u.name);
  assert.equal(us.reduce((s, u) => s + u.balance, 0), suma, 'el dinero se conserva');
  // terminada la partida cualquiera puede salir; no se devuelve nada de nuevo si el host reinicia
  assert.equal(act(us[2], 'leave'), null);
  assert.equal(act(us[0], 'reset'), null);
  assert.equal(us[0].balance + us[1].balance + us[2].balance, suma);
});

test('dibujo: si empatan en el primer puesto el pozo se reparte en partes iguales y no se pierde ninguna ficha', async () => {
  const us = sala(3, { bet: 33, rounds: 1 });
  const suma = us.reduce((s, u) => s + u.balance, 0);
  empezar(us);
  for (let turno = 1; turno <= 3; turno++) {
    await until(() => V(us[0]).phase === 'choosing' && V(us[0]).turn === turno, 'turno ' + turno, 2000);
    act(dibujante(us), 'choose', { word: V(dibujante(us)).options[0] });
    await until(() => V(us[0]).phase === 'reveal', 'nadie adivina', TURN_MS + 1500);
  }
  await until(() => V(us[0]).phase === 'over', 'fin', 2000);
  const f = V(us[0]).final;
  assert.equal(f.winners.length, 3, '0-0-0: empate entre los tres');
  assert.equal(f.payout, 33);
  for (const u of us) assert.equal(u.balance, 1000, 'cada uno recupera lo que puso');
  assert.equal(us.reduce((s, u) => s + u.balance, 0), suma);
});

test('dibujo: sin apuesta no se mueve saldo', async () => {
  const us = sala(2, { bet: 0, rounds: 1 });
  empezar(us);
  for (const u of us) assert.equal(u.balance, 1000);
  act(us[0], 'reset');
  for (const u of us) assert.equal(u.balance, 1000);
});

// ---------------------------------------------------------------- voces (frases para el cliente)
// Frases { n, s, t, h? } en la view: la palabra SOLO se dice cuando el turno terminó (nunca antes, ni al que dibuja ni a los demás).
const marca = (u) => (V(u).say.at(-1) || { n: 0 }).n;
const dicho = (u, desde) => V(u).say.filter((x) => x.n > desde).map((x) => x.t);

test('dibujo voz: "Dibuja X" al empezar cada turno y la palabra nunca se dice antes de que termine', () => {
  const us = sala(3);
  const m = marca(us[0]);
  empezar(us, 'bombilla');
  assert.deepEqual(dicho(us[0], m), [`Dibuja ${us[0].name}`]);
  const nuevas = (u) => JSON.stringify(V(u).say.filter((x) => x.n > m));
  for (const u of us) assert.ok(!nuevas(u).includes('bombilla'), 'ni siquiera las opciones se dicen');
  const opciones = V(us[0]).options;
  for (const u of us) for (const o of opciones) assert.ok(!dicho(u, m).join(' ').includes(o), 'la opción ' + o + ' no se dice');
  elegir(us, 'bombilla');
  for (const u of us) assert.ok(!nuevas(u).includes('bombilla'), 'dibujando: la palabra no está en las frases de ' + u.name);
  assert.deepEqual(dicho(us[0], m), [`Dibuja ${us[0].name}`], 'elegir palabra no agrega frases');
});

test('dibujo voz: "¡X acertó!" sin la palabra; cuando acertaron todos el turno cierra con la palabra (importante)', () => {
  const us = sala(3);
  empezar(us, 'bombilla');
  elegir(us, 'bombilla');
  const d = dibujante(us), [g1, g2] = us.filter((u) => u !== d);
  const m = marca(d);
  act(g1, 'guess', { text: 'bombilla' });
  assert.deepEqual(dicho(g2, m), [`¡${g1.name} acertó!`]);
  assert.ok(!V(g2).say.at(-1).h, 'un acierto no es importante');
  act(g2, 'guess', { text: 'bombilla' });
  assert.deepEqual(dicho(d, m), [`¡${g1.name} acertó!`, `¡${g2.name} acertó!`, 'Todos acertaron, era bombilla']);
  assert.equal(V(d).say.at(-1).h, 1);
  assert.equal(V(d).phase, 'reveal');
});

test('dibujo voz: un intento fallido no dice nada; si se acaba el tiempo: "Se acabó el tiempo, era X"', async () => {
  const us = sala(3);
  empezar(us, 'bombilla');
  elegir(us, 'bombilla');
  const d = dibujante(us), g = us.find((u) => u !== d);
  const m = marca(d);
  act(g, 'guess', { text: 'bombillo' });
  assert.deepEqual(dicho(d, m), [], 'fallar no suma frases (y no se filtra la palabra)');
  await until(() => V(d).phase === 'reveal', 'fin del turno', TURN_MS + 1500);
  assert.deepEqual(dicho(d, m), ['Se acabó el tiempo, era bombilla']);
  assert.equal(V(d).say.at(-1).h, 1);
  assert.equal(V(d).word, 'bombilla', 'a esta altura la palabra ya es pública (fase de revelado)');
});

test('dibujo voz: si acierta uno y se acaba el tiempo igual dice "Se acabó el tiempo"; la palabra con espacios', async () => {
  const us = sala(3);
  empezar(us, 'dulce de leche');
  elegir(us, 'dulce de leche');
  const d = dibujante(us), g = us.find((u) => u !== d);
  const m = marca(d);
  act(g, 'guess', { text: 'dulce de leche' });
  await until(() => V(d).phase === 'reveal', 'fin del turno', TURN_MS + 1500);
  assert.deepEqual(dicho(d, m), [`¡${g.name} acertó!`, 'Se acabó el tiempo, era dulce de leche']);
});

test('dibujo voz: turno a turno ("Dibuja X") y al final "Ganó X"; con empate se nombran o se cuentan', async () => {
  const us = sala(3, { rounds: 1 });
  const m = marca(us[0]), oidas = [];
  const recoger = () => { for (const x of V(us[0]).say) if (x.n > m && !oidas.some((o) => o.n === x.n)) oidas.push(x); };
  empezar(us);
  for (let turno = 1; turno <= 3; turno++) {
    await until(() => V(us[0]).phase === 'choosing' && V(us[0]).turn === turno, 'turno ' + turno, 2000);
    recoger();
    const d = dibujante(us), palabra = V(d).options[1];
    assert.ok(!oidas.slice(-1)[0].t.includes(palabra), 'la palabra elegida no estaba dicha');
    act(d, 'choose', { word: palabra });
    // acierta solo el que NO es el siguiente en ganar: así hay un ganador único (el 2º jugador)
    if (d !== us[1]) act(us[1], 'guess', { text: palabra });
    await until(() => V(us[0]).phase === 'reveal', 'fin', TURN_MS + 1500);
    recoger();
  }
  await until(() => V(us[0]).phase === 'over', 'fin', 2000);
  recoger();
  const f = V(us[0]).final;
  assert.equal(f.winners.length, 1);
  const hablado = oidas;
  const ult = hablado.at(-1);
  assert.equal(ult.t, `Ganó ${f.winners[0]}`);
  assert.equal(ult.h, 1);
  assert.deepEqual(hablado.filter((x) => /^Dibuja /.test(x.t)).map((x) => x.t), us.map((u) => `Dibuja ${u.name}`));
  limpiar();
  // empate entre 2 y entre 3
  for (const [n, esperado] of [[3, 'Empate entre 3 jugadores'], [2, null]]) {
    const ps = sala(n, { rounds: 1 });
    empezar(ps);
    for (let turno = 1; turno <= n; turno++) {
      await until(() => V(ps[0]).phase === 'choosing' && V(ps[0]).turn === turno, 'turno ' + turno, 2000);
      act(dibujante(ps), 'choose', { word: V(dibujante(ps)).options[0] });
      await until(() => V(ps[0]).phase === 'reveal', 'nadie adivina', TURN_MS + 1500);
    }
    await until(() => V(ps[0]).phase === 'over', 'fin', 2000);
    const u = V(ps[0]).say.at(-1);
    assert.equal(u.t, esperado || `Empate entre ${ps[0].name} y ${ps[1].name}`);
    assert.equal(u.h, 1);
    limpiar();
  }
});

test('dibujo voz: todas las frases son cortas y la numeración es creciente', () => {
  const us = sala(2, { rounds: 1 });
  empezar(us);
  const v = V(us[0]);
  assert.ok(v.say.length > 0);
  for (const x of v.say) { assert.ok(x.t.length <= 45 && x.t.split(' ').length <= 8, x.t); assert.ok(Number.isInteger(x.s) && x.s >= 0); }
  assert.deepEqual(v.say.map((x) => x.n), v.say.map((_, i) => v.say[0].n + i));
  // la view por polling (state) trae las mismas frases
  assert.deepEqual(D.poll(us[1].token, 0, 0).say, V(us[1]).say);
});

// ================================================================ integración HTTP
test('dibujo (HTTP): sala de 12, permisos, palabra oculta por la red, trazos y pozo', async (t) => {
  const srv = await startServer('dr', { DR_PICK_MS: '5000', DR_TURN_MS: '5000', DR_REVEAL_MS: '300', START_BALANCE: '1000' });
  t.after(() => srv.stop());
  const ids = [];
  for (let i = 0; i < 13; i++) ids.push(await srv.login('Dib' + i));
  const dr = (i, a, x = {}) => srv.post('/dr/act', { id: ids[i], a, ...x });
  const vista = async (i) => (await srv.get(`/dr/state?id=${ids[i]}&since=0&ver=0`)).j;
  for (let i = 0; i < 12; i++) assert.equal((await dr(i, 'join')).s, 200);
  assert.equal((await dr(12, 'join')).j.error, 'Sala llena (máx 12)');
  assert.equal((await srv.get('/me?id=' + ids[0])).j.in, 'dr');
  assert.equal((await dr(1, 'start')).j.error, 'Solo el host en el lobby');
  assert.equal((await dr(0, 'bet', { amount: 100001 })).j.error, 'Apuesta inválida');
  for (let i = 2; i < 12; i++) await dr(i, 'leave');
  await dr(0, 'bet', { amount: 100 });
  await dr(0, 'rounds', { n: 1 });
  assert.equal((await dr(0, 'start')).s, 200);
  assert.equal(await srv.balance(ids[0]), 900);
  assert.equal(await srv.balance(ids[1]), 900);
  assert.equal((await dr(8, 'join')).j.error, 'Partida en curso');
  assert.equal((await dr(1, 'leave')).j.error, 'Partida en curso');
  const v0 = await vista(0), v1 = await vista(1);
  assert.equal(v0.phase, 'choosing');
  assert.equal(v0.options.length, 3);
  assert.equal(v1.options, null);
  const palabra = v0.options[0];
  assert.equal((await dr(1, 'choose', { word: palabra })).j.error, 'No podés elegir ahora');
  assert.equal((await srv.post('/dr/stroke', { id: ids[1], sid: 1, p: [[1, 1]] })).j.error, 'No estás dibujando');
  assert.equal((await dr(0, 'choose', { word: palabra })).s, 200);
  assert.equal((await srv.post('/dr/stroke', { id: ids[0], sid: 1, c: '#112233', w: 5, p: [[10, 10], [30, 30]] })).s, 200);
  assert.equal((await srv.post('/dr/stroke', { id: ids[1], sid: 2, p: [[1, 1]] })).j.error, 'No estás dibujando');
  const g = await vista(1);
  assert.equal(g.word, null);
  assert.ok(!JSON.stringify(g).includes(`"${palabra}"`), 'la palabra no viaja al que adivina');
  assert.equal(g.mask.length, palabra.length);
  assert.equal(g.chunks.length, 1);
  assert.equal(g.chunks[0].c, '#112233');
  const pos = await srv.get(`/dr/state?id=${ids[1]}&since=1&ver=${g.ver}`);
  assert.equal(pos.j.chunks.length, 0, 'sin trazos nuevos');
  assert.equal((await dr(1, 'guess', { text: palabra })).s, 200);
  assert.equal((await vista(1)).phase, 'reveal', 'adivinó el único que podía: se cierra el turno');
  // segundo turno: dibuja el otro; nadie suma para el que acierta antes... termina la partida
  await until(async () => (await vista(1)).phase === 'choosing', 'turno 2', 3000);
  const o2 = (await vista(1)).options;
  assert.equal((await dr(1, 'choose', { word: o2[0] })).s, 200);
  assert.equal((await dr(0, 'guess', { text: o2[0] })).s, 200);
  await until(async () => (await vista(0)).phase === 'over', 'fin', 3000);
  const fin = (await vista(0)).final;
  const total = (await srv.balance(ids[0])) + (await srv.balance(ids[1]));
  assert.equal(total, 2000, 'el pozo se repartió completo');
  assert.equal(fin.winners.length >= 1, true);
  assert.equal(fin.payout * fin.winners.length <= 200, true);
  assert.equal((await dr(0, 'reset')).s, 200);
  assert.equal((await srv.balance(ids[0])) + (await srv.balance(ids[1])), 2000);
});
