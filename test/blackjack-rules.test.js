// Reglas del blackjack: pagos, banca, doblar, turnos, límites de apuesta, escrow, tiempos y mesa.
// Se prueba el módulo en el mismo proceso con el mazo "arreglado" (crypto.randomInt reemplazado) para que cada
// regla se compruebe con cartas conocidas, más una simulación con azar real y un chequeo por HTTP.
process.env.BJ_TURN_MS = '400'; // 30 s en producción: se acorta solo para poder probar el auto-plantarse
process.env.BJ_NEXT_MS = '300'; // 15 s en producción
const test = require('node:test');
const { beforeEach } = test;
const assert = require('node:assert/strict');
const { inProcessDb, rigRandom, shuffleSeq, startServer, until, sleep } = require('./helpers');

const db = inProcessDb('bj-unit');
const bj = require('../blackjack')(db);
const rnd = rigRandom();

const SUITS = ['♠', '♥', '♦', '♣'];
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const startDeck = () => SUITS.flatMap((s) => RANKS.map((r) => ({ r, s })));
// Fija el próximo mazo: `orden` son los rangos en el orden en que se roban (banca, banca, jugador 1 x2, jugador 2 x2, ..., pedidas).
function rig(orden) {
  const pool = startDeck(), elegidas = [];
  for (const r of orden) elegidas.push(pool.splice(pool.findIndex((c) => c.r === r), 1)[0]);
  const objetivo = [...pool, ...elegidas.reverse()]; // la carta que se roba primero es la última del mazo
  rnd.queue.length = 0;
  rnd.queue.push(...shuffleSeq(startDeck(), objetivo, (c) => c.r + c.s));
}

const usuarios = [];
function user(name, saldo = 1000) {
  const u = db.login(name, '1234').user;
  db.credit(u, saldo - u.balance, 'test');
  if (!usuarios.includes(u)) usuarios.push(u);
  return u;
}
const act = (u, a, x = {}) => bj.act(u.token, { a, ...x });
const V = (u) => bj.view(u.token);
const mia = (u) => V(u).seats[V(u).me];
// Deja la mesa vacía y en fase de apuestas (cada test termina sus rondas; esto cierra lo que haya quedado).
function limpiar() {
  if (usuarios.length) { act(usuarios[0], 'join'); act(usuarios[0], 'next'); } // si quedó una ronda terminada, la cierra
  for (const u of usuarios) { act(u, 'next'); act(u, 'bet', { amount: 0 }); act(u, 'leave'); }
}
// Sienta a los jugadores, apuestan, se reparte con el mazo `orden`.
function repartir(orden, apuestas) {
  for (const [u, monto] of apuestas) { act(u, 'join'); assert.equal(act(u, 'bet', { amount: monto }), null); }
  rig(orden);
  assert.equal(act(apuestas[0][0], 'deal'), null);
}

beforeEach(limpiar);
test.after(() => { limpiar(); rnd.restore(); });

// ---------------------------------------------------------------- pagos
test('blackjack: ganar paga 1 a 1 (te devuelven la apuesta más otro tanto igual)', () => {
  const a = user('BjGana');
  repartir(['K', '8', '10', '9'], [[a, 100]]); // banca 18, jugador 19
  assert.equal(a.balance, 900, 'la apuesta se descuenta al apostar');
  act(a, 'stand');
  const s = mia(a);
  assert.equal(V(a).phase, 'done');
  assert.equal(s.result, 'win');
  assert.equal(s.payout, 200);
  assert.equal(a.balance, 1100);
});

test('blackjack: perder o pasarse pierde la apuesta; empate la devuelve', () => {
  const a = user('BjPierde');
  repartir(['K', '9', '10', '7'], [[a, 100]]); // banca 19, jugador 17
  act(a, 'stand');
  assert.equal(mia(a).result, 'lose');
  assert.equal(a.balance, 900);
  act(a, 'next');
  act(a, 'bet', { amount: 100 }); rig(['K', '8', '10', '8']); act(a, 'deal'); act(a, 'stand'); // 18 y 18
  assert.equal(mia(a).result, 'push');
  assert.equal(mia(a).payout, 100);
  assert.equal(a.balance, 900);
});

test('blackjack: blackjack (as + 10/figura con 2 cartas) paga 3 a 2: apostás 100, cobrás 250 en total', () => {
  const a = user('BjBlack');
  repartir(['10', '9', 'A', 'K'], [[a, 100]]);
  const s = mia(a);
  assert.equal(V(a).phase, 'done', 'con blackjack no hay nada que decidir');
  assert.equal(s.result, 'blackjack');
  assert.equal(s.payout, 250);
  assert.equal(a.balance, 1150);
});

test('blackjack: el pago 3 a 2 se redondea hacia abajo con apuestas impares (15 → 37)', () => {
  const a = user('BjImpar');
  repartir(['10', '9', 'K', 'A'], [[a, 15]]);
  assert.equal(mia(a).payout, 37);
  assert.equal(a.balance, 1000 - 15 + 37);
});

test('blackjack: un 21 con 3 cartas no es blackjack: paga solo 1 a 1', () => {
  const a = user('BjTres');
  repartir(['10', '7', '5', '6', 'K'], [[a, 100]]); // 5+6 y pide K = 21 (se planta solo)
  act(a, 'hit');
  assert.equal(mia(a).score, 21);
  assert.equal(mia(a).result, 'win');
  assert.equal(mia(a).payout, 200);
});

test('blackjack: blackjack tuyo y de la banca es empate; la banca con blackjack le gana al resto', () => {
  const a = user('BjAmbos'), b = user('BjTres21');
  repartir(['A', 'K', 'A', 'K', '7', '7'], [[a, 100], [b, 100]]);
  assert.equal(V(a).phase, 'done', 'la banca mira blackjack y termina la ronda en el acto');
  assert.equal(mia(a).result, 'push');
  assert.equal(mia(a).payout, 100);
  assert.equal(mia(b).result, 'lose', '7+7 no llega a jugar: la banca ya tenía blackjack');
  assert.equal(a.balance, 1000);
  assert.equal(b.balance, 900);
});

test('blackjack: tu blackjack le gana a un 21 de la banca con 3 cartas, y un 21 de 3 cartas empata con otro 21 de 3 cartas', () => {
  const a = user('BjNatural'), b = user('BjPlanta');
  repartir(['5', '6', 'A', 'K', '10', '8', '10'], [[a, 100], [b, 100]]); // banca 5+6 +10 = 21 (3 cartas)
  act(b, 'stand');
  assert.equal(V(a).dealer.score, 21);
  assert.equal(V(a).dealer.cards.length, 3);
  assert.equal(mia(a).result, 'blackjack');
  assert.equal(mia(a).payout, 250);
  assert.equal(mia(b).result, 'lose');
  limpiar();
  repartir(['5', '6', '7', '7', '7', '10'], [[a, 100]]); // jugador 7+7+7 = 21 (se planta solo), banca 5+6+10 = 21
  act(a, 'hit');
  assert.equal(mia(a).score, 21);
  assert.equal(V(a).dealer.score, 21);
  assert.equal(mia(a).result, 'push');
  assert.equal(mia(a).payout, 100);
});

test('blackjack: la banca mira blackjack con 10 o as a la vista; con otra carta la ronda sigue', () => {
  for (const orden of [['A', 'K', '10', '9'], ['K', 'A', '10', '9'], ['Q', 'A', '10', '9'], ['10', 'A', '10', '9']]) {
    const a = user('BjPeek');
    repartir(orden, [[a, 100]]);
    assert.equal(V(a).phase, 'done', orden.join(','));
    assert.equal(mia(a).result, 'lose');
    assert.ok(V(a).dealer.cards.every(Boolean), 'la banca muestra sus cartas');
    limpiar();
  }
  const a = user('BjSinPeek');
  repartir(['A', '5', '10', '9'], [[a, 100]]); // as con 5: no es blackjack
  assert.equal(V(a).phase, 'playing');
  act(a, 'stand'); limpiar();
  repartir(['9', 'A', '10', '9'], [[a, 100]]); // 9 + as = 20: no hay blackjack
  assert.equal(V(a).phase, 'playing');
  act(a, 'stand');
});

// ---------------------------------------------------------------- banca
test('blackjack: la banca pide hasta 17 o más y se planta en 17', () => {
  const a = user('BjBanca1');
  repartir(['5', '7', '10', '8', '3', '2', 'K'], [[a, 100]]); // 12 → 15 → 17 y se planta (la K nunca sale)
  act(a, 'stand');
  const d = V(a).dealer;
  assert.equal(d.cards.length, 4);
  assert.equal(d.score, 17);
  assert.equal(mia(a).result, 'win');
});

test('blackjack: la banca se planta también en 17 blando (as + 6)', () => {
  const a = user('BjSoft');
  repartir(['A', '6', '10', '8', 'K'], [[a, 100]]);
  act(a, 'stand');
  const d = V(a).dealer;
  assert.equal(d.cards.length, 2, 'no pide con 17 blando');
  assert.equal(d.score, 17);
  assert.equal(mia(a).result, 'win');
});

test('blackjack: la banca con 16 pide y si se pasa gana el jugador que se plantó', () => {
  const a = user('BjBanca16');
  repartir(['10', '6', '10', '2', 'K'], [[a, 100]]); // banca 16 + K = 26
  act(a, 'stand');
  assert.equal(V(a).dealer.score, 26);
  assert.equal(mia(a).result, 'win');
});

test('blackjack: si todos se pasaron o tienen blackjack la banca no pide', () => {
  const a = user('BjPasado');
  repartir(['10', '2', '10', '6', 'K', '5'], [[a, 100]]);
  act(a, 'hit'); // 26: se pasó
  assert.equal(mia(a).result, 'lose');
  assert.equal(V(a).dealer.cards.length, 2, 'la banca se queda con 12');
  assert.equal(a.balance, 900);
  limpiar();
  const b = user('BjSoloBJ'), c = user('BjPasado2');
  repartir(['10', '2', 'A', 'K', '10', '6', 'K'], [[b, 100], [c, 100]]);
  act(c, 'hit');
  assert.equal(mia(c).result, 'lose');
  assert.equal(mia(b).result, 'blackjack');
  assert.equal(V(b).dealer.cards.length, 2, 'un blackjack y un pasado: la banca no pide');
});

test('blackjack: el as vale 11 o 1 según convenga (se ajusta solo)', () => {
  const a = user('BjAs');
  repartir(['10', '7', 'A', '6', 'K'], [[a, 100]]);
  assert.equal(mia(a).score, 17, 'as + 6 = 17 blando');
  act(a, 'hit'); // 17 + K → as vale 1 = 17
  assert.equal(mia(a).score, 17);
  assert.equal(mia(a).hand.length, 3);
  act(a, 'stand'); limpiar();
  repartir(['10', '7', 'A', 'A', '9'], [[a, 100]]);
  assert.equal(mia(a).score, 12, 'dos ases = 12');
  act(a, 'hit');
  assert.equal(mia(a).score, 21);
  assert.equal(V(a).phase, 'done', '21 se planta solo');
});

// ---------------------------------------------------------------- doblar
test('blackjack: doblar con 2 cartas duplica la apuesta, da una sola carta y planta solo', () => {
  const a = user('BjDobla');
  repartir(['10', '7', '5', '6', '10', 'K'], [[a, 100]]);
  assert.ok(V(a).opts.includes('double'));
  assert.equal(act(a, 'double'), null);
  const s = mia(a);
  assert.equal(s.hand.length, 3, 'una sola carta');
  assert.equal(s.bet, 200);
  assert.equal(V(a).phase, 'done', 'se plantó solo y la banca jugó');
  assert.equal(s.payout, 400);
  assert.equal(a.balance, 1200, '1000 - 100 - 100 (doblar) + 400');
});

test('blackjack: doblar y perder pierde las dos mitades; doblar y pasarse también', () => {
  const a = user('BjDoblaPerd');
  repartir(['10', '7', '5', '6', '3'], [[a, 100]]); // 14 contra 17
  act(a, 'double');
  assert.equal(mia(a).result, 'lose');
  assert.equal(a.balance, 800);
  limpiar();
  user('BjDoblaPerd');
  repartir(['10', '7', '10', '6', 'K'], [[a, 100]]);
  act(a, 'double');
  assert.equal(mia(a).state, 'done');
  assert.equal(mia(a).result, 'lose');
  assert.equal(a.balance, 800);
});

test('blackjack: no se puede doblar con más de 2 cartas', () => {
  const a = user('BjDoblaTres');
  repartir(['10', '7', '2', '3', '2', '10'], [[a, 100]]);
  act(a, 'hit');
  assert.ok(!V(a).opts.includes('double'));
  assert.equal(act(a, 'double'), 'Solo con 2 cartas');
  assert.equal(a.balance, 900);
  assert.equal(mia(a).bet, 100);
  act(a, 'stand');
});

test('blackjack: doblar sin saldo suficiente se rechaza y no deja saldo negativo', () => {
  const a = user('BjPobre', 100);
  repartir(['10', '7', '5', '6', '10'], [[a, 100]]);
  assert.equal(a.balance, 0);
  assert.ok(!V(a).opts.includes('double'), 'ni siquiera se ofrece');
  assert.equal(act(a, 'double'), 'Saldo insuficiente para doblar');
  assert.equal(a.balance, 0);
  assert.equal(mia(a).hand.length, 2, 'no se repartió carta');
  assert.equal(mia(a).bet, 100);
  act(a, 'stand');
  assert.ok(a.balance >= 0);
});

test('blackjack: con blackjack no hay turno: no se puede pedir ni doblar', () => {
  const a = user('BjBJ'), b = user('BjOtro');
  repartir(['10', '7', 'A', 'K', '5', '6'], [[a, 100], [b, 100]]);
  for (const x of ['hit', 'stand', 'double']) assert.equal(act(a, x), 'No es tu turno', x);
  act(b, 'stand');
});

// ---------------------------------------------------------------- turnos y mesa
test('blackjack: se juega por orden de mesa, nadie pide fuera de turno y la banca juega al final', () => {
  const a = user('BjT1'), b = user('BjT2');
  repartir(['10', '7', '2', '3', '4', '5', '5'], [[a, 100], [b, 100]]);
  assert.equal(V(a).turn, 0);
  assert.equal(act(b, 'hit'), 'No es tu turno');
  assert.equal(act(b, 'stand'), 'No es tu turno');
  assert.equal(V(a).dealer.cards[1], null, 'la carta tapada sigue oculta');
  act(a, 'stand');
  assert.equal(V(a).turn, 1);
  assert.equal(act(a, 'hit'), 'No es tu turno', 'ya se plantó');
  assert.equal(V(a).phase, 'playing');
  act(b, 'stand');
  assert.equal(V(a).phase, 'done');
});

test('blackjack: la carta tapada de la banca no viaja mientras se juega (puntaje solo de la carta a la vista)', () => {
  const a = user('BjTapa');
  repartir(['A', '5', '10', '9'], [[a, 100]]);
  const v = V(a);
  assert.equal(v.dealer.cards[1], null);
  assert.equal(v.dealer.score, 11);
  assert.ok(!JSON.stringify(v.dealer).includes('"5"'), 'la tapada no está en la vista');
  act(a, 'stand');
});

test('blackjack: máximo 8 jugadores sentados', () => {
  const us = Array.from({ length: 9 }, (_, i) => user('BjMesa' + i));
  for (let i = 0; i < 8; i++) assert.equal(act(us[i], 'join'), null);
  assert.equal(act(us[8], 'join'), 'Mesa llena');
  assert.equal(act(us[0], 'join'), null, 'volver a sentarse es inofensivo');
  assert.equal(act(us[0], 'leave'), null);
  assert.equal(act(us[8], 'join'), null);
});

test('blackjack: quien se sienta con la ronda empezada espera a la próxima y no puede apostar ni jugar', () => {
  const a = user('BjEnJuego'), b = user('BjLlega');
  repartir(['10', '7', '5', '6'], [[a, 100]]);
  act(b, 'join');
  assert.equal(act(b, 'bet', { amount: 10 }), 'La ronda ya empezó');
  assert.equal(act(b, 'hit'), 'No es tu turno');
  assert.equal(mia(b).hand.length, 0);
  act(a, 'stand');
  assert.equal(b.balance, 1000);
});

test('blackjack: no se puede cambiar la apuesta ni repartir una vez empezada la ronda', () => {
  const a = user('BjFija');
  repartir(['10', '7', '5', '6'], [[a, 100]]);
  assert.equal(act(a, 'bet', { amount: 500 }), 'La ronda ya empezó');
  assert.equal(act(a, 'rebet'), 'La ronda ya empezó');
  assert.equal(act(a, 'deal'), 'La ronda ya empezó');
  assert.equal(act(a, 'next'), 'Todavía no terminó');
  assert.equal(a.balance, 900);
  act(a, 'stand');
});

test('blackjack: no se puede levantar quien está jugando; entre rondas sí', () => {
  const a = user('BjLevanta');
  repartir(['10', '7', '5', '6'], [[a, 100]]);
  assert.equal(act(a, 'leave'), 'Esperá a que termine la ronda');
  assert.ok(bj.has(a.token));
  act(a, 'stand');
  assert.equal(act(a, 'leave'), null, 'terminada la ronda se puede');
  assert.ok(!bj.has(a.token));
});

test('blackjack: levantarse antes de repartir devuelve la apuesta', () => {
  const a = user('BjDevuelve');
  act(a, 'join'); act(a, 'bet', { amount: 300 });
  assert.equal(a.balance, 700);
  assert.equal(act(a, 'leave'), null);
  assert.equal(a.balance, 1000);
});

test('blackjack: quien mira sin apostar puede levantarse en plena ronda sin trabar a los demás', () => {
  const mirando = user('BjMira'), jugando = user('BjJuega');
  act(mirando, 'join');
  repartir(['10', '7', '5', '6'], [[jugando, 100]]);
  assert.equal(V(jugando).turn, 1, 'el jugador es el segundo de la mesa');
  assert.equal(act(mirando, 'leave'), null);
  assert.equal(V(jugando).turn, 0, 'el turno sigue siendo suyo');
  assert.ok(V(jugando).opts.includes('stand'));
  assert.equal(act(jugando, 'stand'), null);
  assert.equal(V(jugando).phase, 'done');
});

test('blackjack: si se levanta quien mira, el reloj de 30 s del que juega sigue andando (se planta solo)', async () => {
  const mirando = user('BjMira2'), jugando = user('BjJuega2');
  act(mirando, 'join');
  repartir(['10', '7', '5', '6'], [[jugando, 100]]);
  act(mirando, 'leave');
  await until(() => V(jugando).phase === 'done', 'auto-plantarse', 3000);
  assert.equal(mia(jugando).state, 'done');
});

// ---------------------------------------------------------------- apuestas y escrow
test('blackjack: la apuesta se descuenta al apostar, cambiarla ajusta la diferencia y 0 la devuelve', () => {
  const a = user('BjEscrow');
  act(a, 'join');
  assert.equal(act(a, 'bet', { amount: 100 }), null);
  assert.equal(a.balance, 900);
  assert.equal(act(a, 'bet', { amount: 250 }), null);
  assert.equal(a.balance, 750, 'la apuesta es el total, no se suma');
  assert.equal(act(a, 'bet', { amount: 50 }), null);
  assert.equal(a.balance, 950);
  assert.equal(act(a, 'bet', { amount: 0 }), null);
  assert.equal(a.balance, 1000);
  assert.equal(act(a, 'deal'), 'Apostá primero');
});

test('blackjack: no se apuesta más del saldo ni más de 100.000 por mano; montos inválidos rechazados', () => {
  const a = user('BjLimites', 500000);
  act(a, 'join');
  assert.equal(act(a, 'bet', { amount: 100000 }), null, 'el tope exacto se permite');
  assert.equal(a.balance, 400000);
  assert.equal(act(a, 'bet', { amount: 100001 }), 'Apuesta inválida');
  assert.equal(act(a, 'bet', { amount: 100000 + 10 }), 'Apuesta inválida');
  for (const amount of [-1, 'abc', NaN, Infinity, undefined, 1e30]) assert.equal(act(a, 'bet', { amount }), 'Apuesta inválida', String(amount));
  assert.equal(a.balance, 400000, 'las apuestas rechazadas no mueven saldo');
  act(a, 'bet', { amount: 0 });
  const b = user('BjSinSaldo', 90);
  act(b, 'join');
  assert.equal(act(b, 'bet', { amount: 100 }), 'Saldo insuficiente');
  assert.equal(b.balance, 90);
  assert.equal(act(b, 'bet', { amount: 90 }), null, 'puede apostar todo lo que tiene');
  assert.equal(b.balance, 0);
  assert.equal(act(b, 'bet', { amount: 91 }), 'Saldo insuficiente');
  assert.equal(b.balance, 0);
  assert.equal(act(b, 'bet', { amount: 90.9 }), null, 'se trunca a entero');
  assert.equal(b.balance, 0);
});

test('blackjack: repetir la apuesta anterior (y no se pasa del saldo)', () => {
  const a = user('BjRepite', 250);
  repartir(['10', '7', '10', '9'], [[a, 100]]);
  act(a, 'stand'); act(a, 'next');
  assert.equal(a.balance, 350);
  assert.equal(act(a, 'rebet'), null);
  assert.equal(mia(a).bet, 100);
  assert.equal(a.balance, 250);
  act(a, 'bet', { amount: 0 });
  db.credit(a, 50 - a.balance, 'test'); // quedan 50: no alcanza para repetir 100
  assert.equal(act(a, 'rebet'), 'Saldo insuficiente');
  assert.equal(a.balance, 50);
});

test('blackjack: sin sesión válida o sin sentarse no se puede jugar', () => {
  assert.equal(bj.act('token-falso', { a: 'join' }), 'Sesión inválida');
  const a = user('BjAfuera');
  assert.equal(act(a, 'bet', { amount: 10 }), 'No estás en la mesa');
  assert.equal(act(a, 'deal'), 'No estás en la mesa');
  assert.equal(act(a, 'explotar'), 'No estás en la mesa');
  act(a, 'join');
  assert.equal(act(a, 'explotar'), 'Acción desconocida');
});

test('blackjack: no existen dividir pares (split), seguro ni rendirse', () => {
  const a = user('BjSinExtras');
  repartir(['10', '7', '8', '8'], [[a, 100]]); // un par de 8 que se podría dividir
  for (const x of ['split', 'insurance', 'surrender', 'seguro', 'dividir']) assert.equal(act(a, x), 'Acción desconocida', x);
  assert.ok(!V(a).opts.some((o) => ['split', 'insurance', 'surrender'].includes(o)));
  assert.equal(mia(a).hand.length, 2);
  assert.equal(a.balance, 900);
  act(a, 'stand');
});

// ---------------------------------------------------------------- tiempos
test('blackjack: si no jugás en el tiempo de la jugada te plantás solo (y pedir carta reinicia el reloj)', async () => {
  const a = user('BjReloj');
  repartir(['10', '7', '2', '3', '2', '9'], [[a, 100]]);
  await sleep(250);
  act(a, 'hit'); // reinicia el reloj (BJ_TURN_MS = 400)
  await sleep(250); // 500 ms desde el reparto: sin reinicio ya se habría plantado
  assert.equal(V(a).phase, 'playing', 'pedir carta reinició el reloj');
  await until(() => V(a).phase === 'done', 'auto-plantarse', 2000);
  assert.equal(mia(a).hand.length, 3);
  assert.match(V(a).log.join(' '), /tardó mucho: se planta/);
});

test('blackjack: terminada la ronda arranca otra sola y se limpian apuestas y manos', async () => {
  const a = user('BjAuto');
  repartir(['10', '7', '10', '9'], [[a, 100]]);
  act(a, 'stand');
  assert.equal(V(a).phase, 'done');
  await until(() => V(a).phase === 'betting', 'nueva ronda automática', 2000);
  assert.equal(mia(a).bet, 0);
  assert.equal(mia(a).hand.length, 0);
  assert.equal(V(a).dealer.cards.length, 0);
  assert.equal(mia(a).lastBet, 100, 'recuerda la apuesta para repetir');
});

test('blackjack: "Nueva ronda" manual: la puede pedir cualquier sentado una vez terminada', () => {
  const a = user('BjNext'), b = user('BjNext2');
  act(b, 'join');
  repartir(['10', '7', '10', '9'], [[a, 100]]);
  act(a, 'stand');
  assert.equal(act(b, 'next'), null);
  assert.equal(V(a).phase, 'betting');
});

// ---------------------------------------------------------------- simulación con azar real
test('blackjack: 120 rondas con azar real respetan pagos, banca, mazo único y saldo', () => {
  rnd.queue.length = 0;
  const a = user('BjSimA', 5000), b = user('BjSimB', 5000);
  const vistos = {};
  for (let ronda = 0; ronda < 120; ronda++) {
    act(a, 'join'); act(b, 'join');
    const apuesta = 10 + (ronda % 5) * 10;
    const antes = [a.balance, b.balance];
    act(a, 'bet', { amount: apuesta }); act(b, 'bet', { amount: apuesta * 2 });
    assert.equal(act(a, 'deal'), null);
    let g = 0;
    while (V(a).phase === 'playing') {
      assert.ok(g++ < 40);
      for (const u of [a, b]) {
        const v = V(u);
        if (!v.opts.includes('hit')) continue;
        const s = v.seats[v.me];
        if (v.opts.includes('double') && s.score >= 9 && s.score <= 11 && ronda % 3 === 0) act(u, 'double');
        else act(u, s.score >= 16 ? 'stand' : 'hit');
      }
    }
    const v = V(a);
    assert.equal(v.phase, 'done');
    const banca = v.dealer.cards, d = v.dealer.score, dbj = banca.length === 2 && d === 21;
    // el mazo es de 52 cartas: no hay cartas repetidas entre banca y jugadores
    const todas = [...banca, ...v.seats.flatMap((s) => s.hand)].map((c) => c.r + c.s);
    assert.equal(new Set(todas).size, todas.length, 'cartas repetidas en la ronda ' + ronda);
    let algunoEnPie = false;
    v.seats.forEach((s, i) => {
      const pbj = s.hand.length === 2 && s.score === 21;
      let esperado;
      if (s.score > 21) esperado = 0;
      else if (pbj) esperado = dbj ? s.bet : Math.floor(s.bet * 2.5);
      else if (dbj) esperado = 0;
      else if (d > 21 || s.score > d) esperado = s.bet * 2;
      else if (s.score === d) esperado = s.bet;
      else esperado = 0;
      assert.equal(s.payout, esperado, `ronda ${ronda}: jugador ${i} (${s.score} vs banca ${d})`);
      if (s.score <= 21 && !pbj) algunoEnPie = true;
      vistos[s.result] = (vistos[s.result] || 0) + 1;
    });
    if (algunoEnPie && !dbj) assert.ok(d >= 17, `la banca se plantó en ${d}`);
    if (!algunoEnPie) assert.equal(banca.length, 2, 'si nadie queda en pie la banca no pide');
    [a, b].forEach((u, i) => assert.equal(u.balance, antes[i] - v.seats[i].bet + v.seats[i].payout, `saldo de ${u.name} en la ronda ${ronda}`));
    assert.ok(a.balance >= 0 && b.balance >= 0);
    act(a, 'next');
  }
  assert.ok(Object.keys(vistos).length >= 3, 'se vieron distintos resultados: ' + JSON.stringify(vistos));
});

// ================================================================ voces (frases para el cliente)
// Cada acción deja frases cortas { n, s, t, h? } en la view: `n` creciente, `h` = importante (resultados). Nunca info oculta.
const marca = (u) => (V(u).say.at(-1) || { n: 0 }).n;
const frases = (u, desde) => V(u).say.filter((x) => x.n > desde).map((x) => x.t);
const frasesHi = (u, desde) => V(u).say.filter((x) => x.n > desde && x.h).map((x) => x.t);

test('blackjack voz: pedir, plantarse, resultado: "Ana pide", "Ana se planta", "La banca saca 18", "Gana Ana"', () => {
  const a = user('Ana');
  const m = marca(a);
  repartir(['K', '8', '2', '3', '5', '9'], [[a, 100]]); // banca 18; jugador 2+3, pide 5 → 10, pide 9 → 19
  assert.deepEqual(frases(a, m), [], 'repartir sin blackjack no dice nada: la carta tapada no se menciona');
  act(a, 'hit');
  assert.deepEqual(frases(a, m), ['Ana pide']);
  act(a, 'hit');
  act(a, 'stand');
  assert.deepEqual(frases(a, m), ['Ana pide', 'Ana pide', 'Ana se planta', 'La banca saca 18. Gana Ana']);
  assert.deepEqual(frasesHi(a, m), ['La banca saca 18. Gana Ana'], 'el resultado (total de la banca + quién gana, en una sola frase) son importantes y pedir/plantarse no');
});

test('blackjack voz: pasarse es importante; si todos se pasan solo gana la banca (sin decir su total)', () => {
  const a = user('Beto');
  const m = marca(a);
  repartir(['10', '2', '10', '6', 'K'], [[a, 100]]);
  act(a, 'hit'); // 26
  assert.deepEqual(frases(a, m), ['Beto se pasa', 'Gana la banca']);
  assert.deepEqual(frasesHi(a, m), ['Beto se pasa', 'Gana la banca']);
});

test('blackjack voz: llegar a 21 pidiendo, doblar y doblar pasándose', () => {
  const a = user('Caro');
  let m = marca(a);
  repartir(['10', '7', '5', '6', '10'], [[a, 100]]); // banca 17, jugador 11 + 10 = 21
  act(a, 'hit');
  assert.deepEqual(frases(a, m), ['Caro pide y llega a 21', 'La banca saca 17. Gana Caro']);
  limpiar();
  m = marca(a);
  repartir(['10', '7', '5', '4', '2'], [[a, 100]]); // 9 + 2 = 11: dobla, pierde 11 vs 17
  act(a, 'double');
  assert.deepEqual(frases(a, m), ['Caro dobla', 'La banca saca 17. Gana la banca']);
  limpiar();
  m = marca(a);
  repartir(['10', '7', '10', '6', 'K'], [[a, 100]]);
  act(a, 'double');
  assert.deepEqual(frases(a, m), ['Caro dobla y se pasa', 'Gana la banca']);
  limpiar();
  m = marca(a);
  repartir(['10', '7', '5', '6', '10'], [[a, 100]]);
  act(a, 'double');
  assert.deepEqual(frases(a, m), ['Caro dobla y llega a 21', 'La banca saca 17. Gana Caro']);
});

test('blackjack voz: blackjack al repartir ("Blackjack para X"), de uno, de dos y de tres jugadores', () => {
  const a = user('Ana'), b = user('Beto'), c = user('Caro');
  let m = marca(a);
  repartir(['10', '2', 'A', 'K', '10', '6', 'K'], [[a, 100], [b, 100]]); // a: blackjack; b: 16 y se pasa
  assert.deepEqual(frases(a, m), ['Blackjack para Ana'], 'se dice en el reparto');
  assert.equal(frasesHi(a, m).length, 1);
  act(b, 'hit');
  assert.deepEqual(frases(a, m), ['Blackjack para Ana', 'Beto se pasa', 'Gana Ana']);
  limpiar();
  m = marca(a);
  repartir(['10', '2', 'A', 'K', 'A', 'Q'], [[a, 100], [b, 100]]);
  assert.deepEqual(frases(a, m), ['Blackjack para Ana y Beto', 'Ganan Ana y Beto'], 'todos con blackjack: la ronda termina en el acto');
  limpiar();
  m = marca(a);
  repartir(['10', '2', 'A', 'K', 'A', 'Q', 'A', 'J'], [[a, 100], [b, 100], [c, 100]]);
  assert.deepEqual(frases(a, m), ['Blackjack para 3 jugadores', 'Ganan 3 jugadores']);
});

test('blackjack voz: blackjack de la banca (se dice cuando se revela) y empate', () => {
  const a = user('Ana'), b = user('Beto');
  let m = marca(a);
  repartir(['A', 'K', 'A', 'K', '7', '7'], [[a, 100], [b, 100]]);
  assert.deepEqual(frases(a, m), ['Blackjack de la banca. Gana la banca']);
  limpiar();
  m = marca(a);
  repartir(['A', 'K', 'A', 'K'], [[a, 100]]);
  assert.deepEqual(frases(a, m), ['Blackjack de la banca. Empata Ana']);
  limpiar();
  m = marca(a);
  repartir(['K', '8', '10', '8'], [[a, 100]]);
  act(a, 'stand');
  assert.deepEqual(frases(a, m), ['Ana se planta', 'La banca saca 18. Empata Ana']);
});

test('blackjack voz: la banca se pasa; varios ganadores se condensan', () => {
  const a = user('Ana'), b = user('Beto'), c = user('Caro');
  let m = marca(a);
  repartir(['10', '6', '10', '2', 'K'], [[a, 100]]); // banca 16 + K = 26
  act(a, 'stand');
  assert.deepEqual(frases(a, m), ['Ana se planta', 'La banca se pasa. Gana Ana']);
  limpiar();
  m = marca(a);
  repartir(['K', '8', '10', '9', '10', '9'], [[a, 100], [b, 100]]);
  act(a, 'stand'); act(b, 'stand');
  assert.deepEqual(frases(a, m).slice(-1), ['La banca saca 18. Ganan Ana y Beto']);
  limpiar();
  m = marca(a);
  repartir(['K', '8', '10', '9', '10', '9', '10', '9'], [[a, 100], [b, 100], [c, 100]]);
  act(a, 'stand'); act(b, 'stand'); act(c, 'stand');
  assert.deepEqual(frases(a, m).slice(-1), ['La banca saca 18. Ganan 3 jugadores']);
});

test('blackjack voz: con nombres largos la frase del resultado se parte en dos (nunca pasa de 45 caracteres)', () => {
  const a = user('Abcdefghijkl'), b = user('Mnopqrstuvwx');
  const m = marca(a);
  repartir(['K', '8', '10', '9', '10', '9'], [[a, 100], [b, 100]]);
  act(a, 'stand'); act(b, 'stand');
  assert.deepEqual(frases(a, m).slice(-2), ['La banca saca 18', 'Ganan Abcdefghijkl y Mnopqrstuvwx']);
  assert.deepEqual(V(a).say.filter((x) => x.n > m).map((x) => !!x.h), [false, false, true, true]);
});

test('blackjack voz: ganó uno y perdió otro: solo se nombra a quien ganó', () => {
  const a = user('Ana'), b = user('Beto');
  const m = marca(a);
  repartir(['K', '8', '10', '9', '10', '5'], [[a, 100], [b, 100]]); // banca 18; Ana 19, Beto 15
  act(a, 'stand'); act(b, 'stand');
  assert.deepEqual(frases(a, m), ['Ana se planta', 'Beto se planta', 'La banca saca 18. Gana Ana']);
});

test('blackjack voz: al vencer el reloj la banca dice "se planta" por el jugador', async () => {
  const a = user('Ana');
  const m = marca(a);
  repartir(['K', '8', '10', '7'], [[a, 100]]);
  await until(() => V(a).phase === 'done', 'auto-plantarse', 2000);
  assert.deepEqual(frases(a, m), ['Ana se planta', 'La banca saca 18. Gana la banca']);
});

test('blackjack voz: la carta tapada no se filtra por las frases mientras se juega; todas cortas y con n creciente', () => {
  const a = user('Ana'), b = user('Beto');
  rnd.queue.length = 0;
  let ultima = marca(a);
  for (let ronda = 0; ronda < 80; ronda++) {
    act(a, 'join'); act(b, 'join');
    act(a, 'bet', { amount: 10 }); act(b, 'bet', { amount: 20 });
    act(a, 'deal');
    let g = 0;
    while (V(a).phase === 'playing') {
      assert.ok(g++ < 40);
      for (const u of [a, b]) {
        const v = V(u);
        if (!v.opts.includes('hit')) continue;
        const sc = v.seats[v.me].score;
        // mientras hay turnos pendientes, ninguna frase nombra a la banca salvo su blackjack al repartir
        assert.ok(!V(u).say.filter((x) => x.n > ultima).some((x) => /banca/.test(x.t)), 'la banca no habla antes de jugar: ' + JSON.stringify(V(u).say));
        act(u, sc >= 15 ? 'stand' : ronda % 4 === 0 && v.opts.includes('double') ? 'double' : 'hit');
      }
    }
    const nuevas = V(a).say.filter((x) => x.n > ultima);
    for (const x of nuevas) {
      assert.ok(x.t.length <= 45, 'frase larga: ' + x.t);
      assert.ok(x.t.split(' ').length <= 8, 'frase con muchas palabras: ' + x.t);
      assert.ok(Number.isInteger(x.s) && x.s >= 0);
    }
    assert.deepEqual(nuevas.map((x) => x.n), nuevas.map((_, i) => nuevas[0].n + i), 'numeración consecutiva');
    assert.ok(nuevas.at(-1).h, 'la última frase de la ronda es el resultado (importante)');
    ultima = nuevas.at(-1).n;
    act(a, 'next');
  }
  assert.deepEqual(Object.keys(V(a).say[0]).sort().filter((k) => !['h'].includes(k)), ['n', 's', 't'], 'solo n, s, t (y h)');
});

// ---------------------------------------------------------------- datos para la animación del cliente
test('blackjack vista: reloj del turno, cuenta atrás de la ronda y desde qué frase empieza el resultado (sin revelar nada)', () => {
  const a = user('BjRelojA'), b = user('BjRelojB');
  assert.equal(V(a).left, null, 'sin ronda no hay reloj');
  assert.equal(V(a).next, null);
  repartir(['K', '8', '10', '9', '2', '3'], [[a, 100], [b, 100]]); // banca 18, a 19, b 5
  const v = V(a);
  assert.equal(v.phase, 'playing');
  assert.ok(v.left > 0 && v.left <= v.durMs, 'ms que le quedan al turno');
  assert.equal(v.next, null);
  assert.equal(v.resN, 0, 'mientras se juega no hay frases de resultado');
  act(a, 'stand'); act(b, 'stand');
  const f = V(a);
  assert.equal(f.phase, 'done');
  assert.equal(f.left, null);
  assert.ok(f.next > 0 && f.next <= 300, 'la ronda siguiente arranca sola (BJ_NEXT_MS)');
  const resultado = f.say.filter((x) => x.n >= f.resN).map((x) => x.t);
  assert.deepEqual(resultado, ['La banca saca 18. Gana BjRelojA'], 'desde resN solo están las frases del resultado');
  assert.deepEqual(f.say.filter((x) => x.n < f.resN).slice(-2).map((x) => x.t), ['BjRelojA se planta', 'BjRelojB se planta'], 'justo antes de resN, lo que pasó con las cartas');
});

// ================================================================ integración HTTP
test('blackjack (HTTP): mesa de 8, límites de apuesta y carta tapada por la red', async (t) => {
  const srv = await startServer('bj', { START_BALANCE: '1000' });
  t.after(() => srv.stop());
  const ids = [];
  for (let i = 0; i < 9; i++) ids.push(await srv.login('Mesa' + i));
  const bjAct = (i, a, x = {}) => srv.post('/bj/act', { id: ids[i], a, ...x });
  for (let i = 0; i < 8; i++) assert.equal((await bjAct(i, 'join')).s, 200);
  const llena = await bjAct(8, 'join');
  assert.equal(llena.s, 400);
  assert.equal(llena.j.error, 'Mesa llena');
  assert.equal((await srv.get('/me?id=' + ids[0])).j.in, 'bj');
  assert.equal((await bjAct(0, 'bet', { amount: 100001 })).j.error, 'Apuesta inválida');
  assert.equal((await bjAct(0, 'bet', { amount: 5000 })).j.error, 'Saldo insuficiente');
  assert.equal(await srv.balance(ids[0]), 1000);
  assert.equal((await srv.post('/bj/act', { id: 'falso', a: 'join' })).j.error, 'Sesión inválida');
  assert.equal((await bjAct(0, 'bet', { amount: 100 })).s, 200);
  assert.equal(await srv.balance(ids[0]), 900);
  assert.equal((await bjAct(1, 'bet', { amount: 100 })).s, 200);
  assert.equal((await bjAct(0, 'deal')).s, 200);
  const v = (await srv.get('/bj/state?id=' + ids[1])).j;
  assert.ok(v.phase === 'playing' || v.phase === 'done');
  if (v.phase === 'playing') assert.equal(v.dealer.cards[1], null, 'la carta tapada no viaja');
  assert.equal((await bjAct(2, 'hit')).j.error, 'No es tu turno', 'el que no apostó no juega');
  if (v.phase === 'playing') assert.equal((await bjAct(0, 'leave')).j.error, 'Esperá a que termine la ronda');
});
