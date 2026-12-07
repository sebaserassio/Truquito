// Reglas del Chinchón: combinaciones (escaleras con salto 7→10, tercias, cuartetas), mejor distribución, puntos,
// chinchón, condición de cierre, turnos, permisos, apuestas (pozo/devolución), privacidad de manos, tiempos,
// eliminación a los 100 y una partida completa contra `node server.js`.
process.env.CHINCHON_TURN_MS = '400';    // 45 s en producción
process.env.CHINCHON_BOT_MS = '40';      // 1,3 s
process.env.CHINCHON_REVEAL_MS = '500';  // 14 s
const test = require('node:test');
const assert = require('node:assert/strict');
const { beforeEach } = test;
const { inProcessDb, rigRandom, shuffleSeq, startServer, until, sleep } = require('./helpers');

const db = inProcessDb('ch-unit');
const C = require('../games/chinchon');
const ch = C(db);
const rnd = rigRandom();
const { bestMelds, cards, isChinchon, closeOptions } = C;
const ids = (cs) => cs.map((c) => c.id);
const meldIds = (str) => bestMelds(cards(str)).melds.map((m) => m.t + ':' + ids(m.cards).join(','));

// ================================================================ lógica pura
test('escaleras: siguen el orden 1-7, 10, 11, 12 (el 7 va seguido del 10; no hay 8 ni 9)', () => {
  assert.deepEqual(meldIds('7e 10e 11e'), ['run:7e,10e,11e']);
  assert.deepEqual(meldIds('6o 7o 10o'), ['run:6o,7o,10o']);
  assert.deepEqual(meldIds('10b 11b 12b'), ['run:10b,11b,12b']);
  assert.deepEqual(meldIds('4c 5c 6c 7c 10c 11c 12c'), ['run:4c,5c,6c,7c,10c,11c,12c']);
  // sin comodín de vuelta: el 12 no sigue al 1 ni el 1 al 12
  assert.deepEqual(meldIds('11e 12e 1e'), []);
  assert.deepEqual(meldIds('12e 1e 2e'), []);
  // el 7 no sigue al 6 si falta el 7, ni "10 sigue al 6"
  assert.deepEqual(meldIds('5e 6e 10e'), []);
  // 3 cartas no consecutivas no son escalera
  assert.deepEqual(meldIds('1e 2e 4e'), []);
});

test('escaleras: tienen que ser del mismo palo y de al menos 3 cartas', () => {
  assert.deepEqual(meldIds('3e 4o 5c'), []);
  assert.deepEqual(meldIds('3e 4e 5o'), []);
  assert.deepEqual(meldIds('3e 4e'), []);
  assert.deepEqual(meldIds('3e 4e 5e'), ['run:3e,4e,5e']);
});

test('tercias y cuartetas: 3 o 4 cartas del mismo número y distinto palo', () => {
  assert.deepEqual(meldIds('5e 5o 5c'), ['set:5e,5o,5c']);
  assert.deepEqual(meldIds('12e 12b 12o 12c'), ['set:12e,12b,12o,12c']);
  assert.deepEqual(meldIds('5e 5o'), []);
  assert.deepEqual(meldIds('5e 6o 7c'), []);
});

test('una carta pertenece a una sola combinación (y se elige la distribución que deja menos puntos)', () => {
  // 3e sirve para la escalera 3-4-5 de espada o para la tercia de 3, pero no para las dos
  const r = bestMelds(cards('3e 4e 5e 3o 3c'));
  assert.equal(r.melds.length, 1);
  assert.equal(r.pts, 6);              // escalera 3-4-5 y quedan 3o + 3c
  assert.equal(r.melds[0].t, 'run');
  const r2 = bestMelds(cards('3e 4e 5e 3o 3c 3b'));
  assert.equal(r2.pts, 0 + 0 + 0);     // run 3e-4e-5e y tercia 3o-3c-3b: todas combinadas
  assert.equal(r2.all, true);
  // con 4 treses y una escalera que usa uno de ellos, conviene la escalera + tercia, no la cuarteta
  const r3 = bestMelds(cards('3e 3o 3c 3b 4e 5e 1o 12c'));
  assert.equal(r3.pts, 11);
  assert.deepEqual(r3.melds.map((m) => m.t).sort(), ['run', 'set']);
  const usadas = r3.melds.flatMap((m) => ids(m.cards));
  assert.equal(new Set(usadas).size, usadas.length, 'ninguna carta repetida entre combinaciones');
});

test('puntos de cartas sueltas: 1 a 7 su número; 10, 11 y 12 valen 10', () => {
  for (const n of [1, 2, 3, 4, 5, 6, 7]) assert.equal(C.cardPoints(C.parse(n + 'e')), n);
  for (const n of [10, 11, 12]) assert.equal(C.cardPoints(C.parse(n + 'o')), 10);
  assert.equal(bestMelds(cards('1e 4o 7c 10b 12e 2c 6b')).pts, 1 + 4 + 7 + 10 + 10 + 2 + 6);
  assert.equal(C.newDeck().length, 40, 'baraja de 40 cartas');
  assert.equal(C.newDeck().filter((c) => c.n === 8 || c.n === 9).length, 0, 'sin 8 ni 9');
});

test('mejor distribución: minimiza los puntos sueltos', () => {
  assert.equal(bestMelds(cards('7e 10e 11e 3o 3c 3b 12c')).pts, 10);
  // dos tercias posibles (7 y 10): la mejor deja suelto lo más barato
  const r = bestMelds(cards('7e 7o 7c 10e 10o 10c 1b'));
  assert.equal(r.pts, 1);
  assert.equal(r.melds.length, 2);
  // escalera larga vs. escalera + tercia con una carta compartida
  assert.equal(bestMelds(cards('4e 5e 6e 7e 4o 4c 12o')).pts, 10);
});

test('chinchón: escalera de las 7 cartas del mismo palo', () => {
  assert.equal(isChinchon(cards('1e 2e 3e 4e 5e 6e 7e')), true);
  assert.equal(isChinchon(cards('4o 5o 6o 7o 10o 11o 12o')), true);
  assert.equal(isChinchon(cards('3b 4b 5b 6b 7b 10b 11b')), true);
  assert.equal(isChinchon(cards('1e 2e 3e 4e 5e 6e 10e')), false, 'salta del 6 al 10');
  assert.equal(isChinchon(cards('1e 2e 3e 4e 5e 6e 7o')), false, 'otro palo');
  assert.equal(isChinchon(cards('1e 2e 3e 4e 5e 6e')), false, 'faltan cartas');
});

test('opciones de cierre: con 8 cartas, cada descarte deja X puntos; se cierra con 5 o menos', () => {
  const hand = cards('1e 2e 3e 4o 4c 4b 5o 12o');
  const o = closeOptions(hand, null);
  assert.deepEqual(o['12o'], { p: 5, close: true, all: false, chin: false });
  assert.equal(o['5o'].p, 10);
  assert.equal(o['5o'].close, false);
  const nope = closeOptions(cards('1e 2e 3e 4o 4c 4b 6o 12o'), null);
  assert.equal(nope['12o'].p, 6);
  assert.equal(nope['12o'].close, false, '6 puntos sueltos no alcanzan');
  const all = closeOptions(cards('1e 2e 3e 4o 4c 4b 12o 12c'), null);
  assert.equal(all['12o'].p, 10, 'el 12c y el 12o no combinan solos');
  const ten = closeOptions(cards('1e 2e 3e 4o 4c 4b 5b 5e'), null);
  assert.equal(ten['5e'].p, 5);
  const alldone = closeOptions(cards('1e 2e 3e 4o 4c 4b 4e 12c'), null);
  assert.equal(alldone['12c'].all, true, 'con todo combinado se cierra con −10');
  assert.equal(closeOptions(hand, '12o')['12o'], null, 'la carta recién tomada del descarte no se puede soltar');
});

test('eliminación: se supera 100 (100 justo sigue); gana el último; si caen todos a la vez, el de menor puntaje', () => {
  assert.equal(C.eliminated(100), false);
  assert.equal(C.eliminated(101), true);
  const P = (score, out) => ({ score, out });
  assert.equal(C.outcome([P(50, false), P(60, false), P(120, true)]), null);
  assert.deepEqual(C.outcome([P(50, false), P(130, true)]), { idx: [0], reason: 'last' });
  assert.deepEqual(C.outcome([P(104, true), P(130, true)]), { idx: [0], reason: 'lowest' });
  assert.deepEqual(C.outcome([P(104, true), P(104, true), P(130, true)]), { idx: [0, 1], reason: 'lowest' });
});

// ================================================================ partida en el mismo proceso (mazo arreglado)
const usuarios = [];
let nUser = 0;
function user(saldo = 1000) {
  const u = db.login('Ch' + String(nUser++).padStart(3, '0'), '1234').user;
  db.credit(u, saldo - u.balance, 'test');
  usuarios.push(u);
  return u;
}
const act = (u, a, x = {}) => ch.act(u.token, { a, ...x });
const V = (u) => ch.view(u.token);
const handOf = (u) => V(u).hand.map((c) => c.id);

function limpiar() {
  const host = usuarios.find((u) => V(u).joined && V(u).host);
  if (host) { act(host, 'reset'); act(host, 'bet', { amount: 0 }); }
  for (const u of usuarios) act(u, 'leave');
  rnd.queue.length = 0;
}
beforeEach(limpiar);
test.after(() => { limpiar(); rnd.restore(); });

// Fija el reparto: hands[i] = cartas del asiento i (en orden de reparto); primero reparte `first`. Después va el descarte y las robadas del mazo.
function rig({ hands, top, draws = [], first = 0 }) {
  const n = hands.length, order = [];
  for (let k = 0; k < 7; k++) for (let j = 0; j < n; j++) order.push(hands[(first + j) % n][k]);
  order.push(top, ...draws);
  assert.equal(new Set(order).size, order.length, 'cartas repetidas en el reparto');
  const rest = C.newDeck().filter((c) => !order.includes(c.id));
  const target = [...rest, ...order.slice().reverse().map((id) => C.parse(id))]; // se roba desde el final
  rnd.queue.length = 0;
  rnd.queue.push(...shuffleSeq(C.newDeck(), target, (c) => c.id));
}
const H = (s) => s.split(' ');

// n humanos sentados; el primero es host
function mesa(n, { bet = 0, bots = 0, saldo = 1000 } = {}) {
  const us = Array.from({ length: n }, () => user(saldo));
  for (const u of us) assert.equal(act(u, 'join'), null);
  assert.equal(act(us[0], 'bet', { amount: bet }), null);
  assert.equal(act(us[0], 'bots', { n: bots }), null);
  return us;
}
const HAND_CIERRE5 = H('1e 2e 3e 4o 4c 4b 5o');   // combinado salvo 5o (5 puntos)
const HAND_CIERRE6 = H('1e 2e 3e 4o 4c 4b 6o');   // queda 6 suelto: no se puede cerrar
const HAND_TODO = H('3e 4e 5e 6e 7o 7c 7b');       // escalera 3-6 de espada + tercia de 7: todo combinado
const HAND_SUELTO = H('10e 11b 12o 10b 11o 12e 6c'); // ninguna combinación: 66 puntos sueltos
const HAND_CHIN = H('1o 2o 3o 4o 5o 6o 7o');
const HAND_TERCERA = H('1c 2c 3c 5c 7c 12b 4e');

test('lobby: solo el host cambia apuesta/bots, empieza y cancela; límites de bots y de mesa; mínimo 2 jugadores', () => {
  const [a, b] = [user(), user()];
  act(a, 'join'); act(b, 'join');
  assert.equal(V(a).host, true);
  assert.equal(V(b).host, false);
  assert.equal(act(b, 'bet', { amount: 10 }), 'Solo el host en el lobby');
  assert.equal(act(b, 'bots', { n: 1 }), 'Solo el host en el lobby');
  assert.equal(act(b, 'start'), 'Solo el host en el lobby');
  assert.equal(act(b, 'reset'), 'Solo el host');
  for (const amount of [-1, 100001, 'abc', NaN]) assert.equal(act(a, 'bet', { amount }), 'Apuesta inválida', String(amount));
  assert.equal(act(a, 'bots', { n: 3 }), 'Bots: de 0 a 2', '2 humanos + bots = 4 como máximo');
  assert.equal(act(a, 'bots', { n: -1 }), 'Bots: de 0 a 2');
  assert.equal(act(a, 'bots', { n: 2 }), null);
  assert.equal(V(a).bots, 2);
  const c = user(); act(c, 'join');
  assert.equal(V(a).bots, 1, 'al entrar un humano se achican los bots para no pasar de 4');
  const d = user(); act(d, 'join');
  assert.equal(V(a).bots, 0);
  assert.equal(act(user(), 'join'), 'Mesa llena (máx 4)');
  assert.equal(act(user(), 'start'), 'Solo el host en el lobby', 'quien no está sentado no empieza');
});

test('lobby: hace falta al menos 2 jugadores (humanos + bots) y saldo para la apuesta', () => {
  const [a] = mesa(1);
  assert.equal(act(a, 'start'), 'Se necesitan al menos 2 jugadores (sumá un bot)');
  const pobre = user(5);
  act(pobre, 'join');
  act(a, 'bet', { amount: 50 });
  assert.match(act(a, 'start'), /no tiene saldo para la apuesta/);
  assert.equal(V(a).phase, 'lobby');
  assert.equal(pobre.balance, 5, 'no se le descontó nada');
  assert.equal(a.balance, 1000);
});

test('reparto: 7 cartas a cada uno, 1 al descarte y el resto en el mazo; empieza el host', () => {
  const [a, b] = mesa(2);
  assert.equal(act(a, 'start'), null);
  assert.equal(V(a).phase, 'play');
  assert.equal(V(a).hand.length, 7);
  assert.equal(V(b).hand.length, 7);
  assert.equal(V(a).players[1].n, 7);
  assert.equal(V(a).deck, 40 - 14 - 1);
  assert.equal(V(a).pile, 1);
  assert.ok(V(a).top);
  assert.equal(V(a).turn, 0);
  const todas = [...handOf(a), ...handOf(b), V(a).top.id];
  assert.equal(new Set(todas).size, 15, 'ninguna carta repetida');
});

test('no se puede entrar ni salir con la partida en curso; solo el host cancela', () => {
  const [a, b] = mesa(2);
  const c = user();
  act(a, 'start');
  assert.equal(act(c, 'join'), 'Partida en curso');
  assert.equal(act(b, 'leave'), 'Partida en curso');
  assert.equal(act(a, 'leave'), 'Partida en curso');
  assert.equal(act(b, 'reset'), 'Solo el host');
  assert.equal(act(a, 'bet', { amount: 10 }), 'Solo el host en el lobby');
  assert.equal(act(a, 'bots', { n: 0 }), 'Solo el host en el lobby');
  assert.equal(act(a, 'start'), 'Solo el host en el lobby');
  assert.equal(act(c, 'draw', { from: 'deck' }), 'No estás en la partida');
  assert.equal(act(c, 'discard', { card: '1e' }), 'No estás en la partida');
  assert.equal(act(a, 'reset'), null);
  assert.equal(V(a).phase, 'lobby');
});

test('turnos: robar antes de descartar, un solo robo, solo en tu turno, solo cartas de tu mano', () => {
  const [a, b] = mesa(2);
  rig({ hands: [HAND_CIERRE6, HAND_SUELTO], top: '2o', draws: ['7b', '12c'] });
  act(a, 'start');
  assert.deepEqual(handOf(a).slice().sort(), HAND_CIERRE6.slice().sort());
  assert.equal(act(b, 'draw', { from: 'deck' }), 'No es tu turno');
  assert.equal(act(b, 'discard', { card: '10e' }), 'No es tu turno');
  assert.equal(act(a, 'discard', { card: '1e' }), 'Primero robá una carta');
  assert.equal(act(a, 'close', { card: '1e' }), 'Primero robá una carta');
  assert.equal(act(a, 'draw', { from: 'otro' }), 'Elegí mazo o descarte');
  assert.equal(act(a, 'draw', { from: 'deck' }), null);
  assert.equal(V(a).hand.length, 8);
  assert.equal(V(a).hand.at(-1).id, '7b', 'robó la primera carta del mazo');
  assert.equal(V(b).players[0].n, 8, 'el otro ve que tenés 8, no cuáles');
  assert.equal(act(a, 'draw', { from: 'deck' }), 'Ya robaste: ahora descartá');
  assert.equal(act(a, 'draw', { from: 'discard' }), 'Ya robaste: ahora descartá');
  assert.equal(act(a, 'discard', { card: '10e' }), 'Esa carta no está en tu mano');
  assert.equal(act(a, 'discard', { card: 'zz' }), 'Esa carta no está en tu mano');
  assert.equal(act(a, 'discard', { card: '7b' }), null);
  assert.equal(V(a).turn, 1);
  assert.equal(V(a).top.id, '7b');
  assert.equal(V(a).hand.length, 7);
  assert.equal(act(a, 'draw', { from: 'deck' }), 'No es tu turno');
  assert.equal(act(b, 'draw', { from: 'discard' }), null, 'b toma el 7b del descarte');
  assert.equal(V(b).hand.length, 8);
  assert.ok(handOf(b).includes('7b'));
  assert.equal(V(b).pile, 1, 'quedó la carta de debajo (el 2o inicial)');
  assert.equal(V(b).top.id, '2o');
});

test('no se puede descartar ni cerrar con la carta que se acaba de tomar del descarte', () => {
  const [a, b] = mesa(2);
  rig({ hands: [HAND_CIERRE5, HAND_SUELTO], top: '12c' });
  act(a, 'start');
  assert.equal(act(a, 'draw', { from: 'discard' }), null);
  assert.equal(V(a).lastTaken, '12c');
  assert.equal(V(a).disc['12c'], null, 'la vista lo marca como no descartable');
  assert.equal(act(a, 'discard', { card: '12c' }), 'No podés descartar la carta que tomaste del descarte');
  assert.equal(act(a, 'close', { card: '12c' }), 'No podés descartar la carta que tomaste del descarte');
  assert.equal(act(a, 'discard', { card: '5o' }), null, 'cualquier otra sí');
  assert.equal(V(b).turn, 1);
});

test('si se acaba el mazo se mezcla el descarte (menos la carta de arriba): no se pierde ni se repite ninguna carta', () => {
  const [a, b] = mesa(2);
  act(a, 'start');
  const total = () => V(a).hand.length + V(b).hand.length + V(a).deck + V(a).pile;
  let mezclo = false;
  for (let i = 0; i < 40; i++) {
    const u = V(a).turn === 0 ? a : b;
    const antes = V(a).deck;
    assert.equal(act(u, 'draw', { from: 'deck' }), null, 'robo ' + i);
    if (antes === 0) mezclo = true;
    assert.equal(act(u, 'discard', { card: V(u).hand.at(-1).id }), null);
    assert.equal(total(), 40, 'total de cartas en juego');
  }
  assert.ok(mezclo, 'el mazo llegó a 0 y se rehízo con el descarte');
  assert.ok(V(a).deck > 0);
  const todas = [...handOf(a), ...handOf(b)];
  assert.equal(new Set(todas).size, 14);
});

test('cerrar: con 6 o más sueltos el server lo rechaza; con 5 o menos se puede y se cuentan los puntos de todos', () => {
  const [a, b] = mesa(2);
  rig({ hands: [HAND_CIERRE6, HAND_SUELTO], top: '2o', draws: ['12c'] });
  act(a, 'start'); act(a, 'draw', { from: 'deck' });
  assert.match(act(a, 'close', { card: '12c' }), /sumar 5 o menos \(te quedarían 6\)/);
  assert.equal(V(a).phase, 'play', 'sigue la mano');
  assert.equal(V(a).hand.length, 8);
  assert.equal(V(a).disc['12c'].close, false);
  limpiar();
  const [c, d] = mesa(2);
  rig({ hands: [HAND_CIERRE5, HAND_SUELTO], top: '2o', draws: ['12c'] });
  act(c, 'start'); act(c, 'draw', { from: 'deck' });
  assert.equal(V(c).disc['12c'].close, true);
  assert.equal(act(c, 'close', { card: '12c' }), null);
  assert.equal(V(c).phase, 'reveal');
  const r = V(d).result;
  assert.equal(r.closer, 0);
  assert.equal(r.rows.find((x) => x.i === 0).delta, 5, 'el que cierra suma lo suyo');
  assert.equal(r.rows.find((x) => x.i === 1).delta, 66, 'el rival suma sus cartas sueltas');
  assert.equal(V(c).players[0].score, 5);
  assert.equal(V(c).players[1].score, 66);
  assert.deepEqual(V(c).hands, [{ n: 1, closer: 0, chin: false, d: [5, 66] }], 'tabla de puntajes por mano');
  assert.equal(act(d, 'draw', { from: 'deck' }), 'No hay una mano en juego');
});

test('cerrar con las 7 cartas combinadas vale −10 (el puntaje queda negativo) y el rival suma lo suyo', () => {
  const [a, b] = mesa(2);
  rig({ hands: [HAND_TODO, HAND_SUELTO], top: '2o', draws: ['12c'] });
  act(a, 'start'); act(a, 'draw', { from: 'deck' });
  assert.deepEqual(V(a).disc['12c'], { p: 0, close: true, all: true, chin: false });
  assert.equal(V(a).sug, '12c');
  assert.equal(act(a, 'close', { card: '12c' }), null);
  assert.equal(V(a).players[0].score, -10);
  assert.equal(V(a).players[1].score, 66);
  assert.equal(V(b).result.rows[0].delta, -10);
  assert.deepEqual(V(b).result.rows[0].melds.map((m) => m.t).sort(), ['run', 'set']);
  assert.deepEqual(V(b).result.rows[0].loose, []);
});

test('chinchón: cerrar con las 7 cartas de una escalera gana la partida al instante', () => {
  const [a, b] = mesa(2);
  rig({ hands: [HAND_CHIN, HAND_SUELTO], top: '2e', draws: ['12c'] });
  act(a, 'start'); act(a, 'draw', { from: 'deck' });
  assert.equal(V(a).disc['12c'].chin, true);
  assert.equal(act(a, 'close', { card: '12c' }), null);
  assert.equal(V(a).phase, 'over');
  assert.equal(V(a).final.reason, 'chinchon');
  assert.deepEqual(V(a).final.winners, [V(a).players[0].name]);
  assert.equal(V(a).result.chin, true);
  assert.equal(V(b).players[1].score, 0, 'no se suman puntos: la partida terminó');
  assert.equal(act(b, 'draw', { from: 'deck' }), 'No hay una mano en juego');
});

// ---------------------------------------------------------------- pegado
const CM = (str) => bestMelds(cards(str)).melds;
const pegar = (meldsStr, manoStr) => C.bestAttach(cards(manoStr), CM(meldsStr));
const attIds = (r) => r.att.map((x) => x.card.id).sort();

test('pegado a escalera: por los dos extremos, con el salto 7↔10 y encadenando', () => {
  // 3-4-5 de oro: se pega el 2 (extremo bajo) y el 6 (alto)
  const a = pegar('3o 4o 5o 7c 7b 7e 1e', '2o 6o 12e');
  assert.deepEqual(attIds(a), ['2o', '6o']);
  assert.equal(a.pts, 10);
  // encadenado: 6, 7 y 10 (el 7 une con el 10), en ese orden
  const b = pegar('3o 4o 5o 1c 2b 12c 11b', '6o 7o 10o');
  assert.deepEqual(b.att.map((x) => x.card.id), ['6o', '7o', '10o']);
  assert.equal(b.pts, 0);
  // 6-7-10 de copa: el 5 por abajo; el 11 y el 12 por arriba
  const c = pegar('6c 7c 10c 3b 3o 3e 1b', '5c 11c 12c 2e');
  assert.deepEqual(attIds(c), ['11c', '12c', '5c']);
  assert.equal(c.pts, 2);
  // el salto 7→10 también vale hacia abajo: el 7 se pega delante de 10-11-12
  assert.deepEqual(attIds(pegar('10o 11o 12o 5b 5c 5e 1e', '7o')), ['7o']);
  // el 12 no vuelve al 1 ni el 1 al 12
  assert.deepEqual(attIds(pegar('10o 11o 12o 5b 5c 5e 1e', '1o')), []);
  assert.deepEqual(attIds(pegar('1o 2o 3o 5b 5c 5e 1e', '12o')), []);
  // no hay 8 ni 9: el 6 no une con el 10
  assert.deepEqual(attIds(pegar('10o 11o 12o 5b 5c 5e 1e', '6o')), []);
  // el 7 solo no alcanza para 3-4-5: falta el 6 en el medio
  assert.deepEqual(attIds(pegar('3o 4o 5o 1c 2b 12c 11b', '7o')), []);
});

test('pegado a tercia: la 4ª carta del mismo número; a una cuarteta no se pega más', () => {
  const a = pegar('6o 6c 6b 1c 2c 3c 1e', '6e 12o');
  assert.deepEqual(attIds(a), ['6e']);
  // la cuarteta ya tiene los 4 palos: ninguna carta del número entra, y las demás no son contiguas a nada
  assert.deepEqual(attIds(pegar('5o 5c 5b 5e 10b 11b 12b', '4o 6o 1e')), []);
  // una tercia recibe una sola carta (la del palo que falta)
  assert.deepEqual(attIds(pegar('6o 6c 6b 1c 2c 3c 1e', '6e 4c')), ['4c', '6e']);
});

test('pegado: no se pega de otro palo ni de otro número', () => {
  assert.deepEqual(attIds(pegar('3o 4o 5o 7c 7b 7e 1e', '6e 2c 6b 4e 5c')), [], 'ninguna es del palo de la escalera ni el número de la tercia');
  assert.deepEqual(attIds(pegar('3o 4o 5o 7c 7b 7e 1e', '7o')), ['7o'], 'el 7 de oro entra a la tercia de 7 (su palo falta)');
  assert.deepEqual(attIds(pegar('3o 4o 5o 7c 7b 7e 1e', '5e 6b')), []);
});

test('pegado: elige lo que deja menos puntos (armar lo propio o pegar, según convenga)', () => {
  // el rival tiene su propia tercia de 6: pegar el 6 de oro a la escalera la rompería y sale peor → no pega
  const prop = pegar('3o 4o 5o 7c 7b 7e 1e', '6o 6c 6b 12e 11b 10c 1c');
  assert.deepEqual(attIds(prop), []);
  assert.equal(prop.pts, 10 + 10 + 10 + 1, 'se queda con su tercia');
  // lo mismo con las tres cartas de un número: armar la tercia propia (0) gana a pegar la 4ª a la tercia del que cerró
  const tres = pegar('6o 6c 6b 1c 2c 3c 1e', '6e 6o 6c');
  assert.deepEqual(attIds(tres), []);
  assert.equal(tres.pts, 0);
  // sin tercia propia, pegar el 6 conviene
  const peg = pegar('3o 4o 5o 7c 7b 7e 1e', '6o 6c 5e 12e 11b 10c 1c');
  assert.deepEqual(attIds(peg), ['6o']);
  assert.equal(peg.pts, 6 + 5 + 10 + 10 + 10 + 1);
  // pegar y armar a la vez: pega el 2 de oro y con el resto arma la tercia de 12
  const ambas = pegar('3o 4o 5o 7c 7b 7e 1e', '2o 1c 12e 12b 12c 11b');
  assert.deepEqual(attIds(ambas), ['2o']);
  assert.equal(ambas.pts, 1 + 10);
  // dos cartas pegables que conviene pegar las dos aunque una pudiera armar algo: 6o 7o pegan a la escalera
  assert.equal(pegar('3o 4o 5o 1c 2b 12c 11b', '6o 7o 12e 11e').pts, 20);
  // si pegar todo es posible, queda 0 suelto
  assert.equal(pegar('3o 4o 5o 1c 2b 12c 11b', '2o 6o 7o 10o 11o 12o').pts, 0);
});

test('pegado en la mano: los rivales suman menos por lo pegado y la vista del resultado lo cuenta', () => {
  const [a, b] = mesa(2);
  rig({ hands: [H('3o 4o 5o 7c 7b 7e 1e'), H('2o 6o 7o 10c 11b 12e 1b')], top: '2e', draws: ['12c'] });
  act(a, 'start'); act(a, 'draw', { from: 'deck' });
  assert.equal(act(a, 'close', { card: '12c' }), null);
  const r = V(b).result, rb = r.rows.find((x) => x.i === 1), ra = r.rows.find((x) => x.i === 0);
  assert.deepEqual(rb.att.map((x) => x.id).sort(), ['2o', '6o', '7o']);
  assert.equal(rb.raw, 2 + 6 + 7 + 10 + 10 + 10 + 1, 'sin pegar serían 46');
  assert.equal(rb.pts, 31);
  assert.equal(rb.delta, 31, 'lo que suma el rival ya viene descontado');
  assert.equal(V(a).players[1].score, 31);
  assert.equal(V(a).players[0].score, 1, 'el puntaje del que cerró no cambia');
  assert.deepEqual(ra.att, [], 'el que cerró no pega nada');
  assert.ok(rb.att.every((x) => x.m >= 0 && x.m < ra.melds.length), 'apuntan a combinaciones del que cerró');
  assert.deepEqual(V(a).hands, [{ n: 1, closer: 0, chin: false, d: [1, 31] }]);
  assert.deepEqual(rb.cards.map((x) => x.id).sort(), H('2o 6o 7o 10c 11b 12e 1b').sort(), 'se siguen mostrando todas sus cartas');
});

test('pegado: salto 7↔10, tercia con la 4ª carta y puntos por rival (con 3 jugadores)', () => {
  const [a, b, c] = mesa(3);
  rig({ hands: [H('6c 7c 10c 3b 3o 3e 1b'), H('5c 11c 2e 12b 10e 4o 6b'), H('6o 6e 12o 11b 4c 5e 7o')], top: '2o', draws: ['4b'] });
  act(a, 'start'); act(a, 'draw', { from: 'deck' });
  assert.equal(act(a, 'close', { card: '4b' }), null);
  const rows = V(b).result.rows;
  assert.deepEqual(rows[1].att.map((x) => x.id).sort(), ['11c', '5c'], 'pega por el extremo bajo y por el alto (7→10→11)');
  assert.equal(rows[1].pts, 2 + 10 + 10 + 4 + 6);
  assert.deepEqual(rows[2].att.map((x) => x.id), [], 'no tiene nada del palo ni la 4ª carta');
  assert.equal(rows[2].delta, rows[2].raw);
  limpiar();
  const [d, e] = mesa(2);
  rig({ hands: [H('6o 6c 6b 1c 2c 3c 1e'), H('6e 4c 12o 11b 10e 5b 7o')], top: '2e', draws: ['11c'] });
  act(d, 'start'); act(d, 'draw', { from: 'deck' });
  assert.equal(act(d, 'close', { card: '11c' }), null);
  const re = V(e).result.rows[1];
  assert.deepEqual(re.att.map((x) => x.id).sort(), ['4c', '6e'], '6e a la tercia (pasa a cuarteta) y 4c a la escalera 1-2-3 de copa');
  assert.equal(re.raw, 6 + 4 + 42);
  assert.equal(re.delta, 42);
  const tipos = re.att.map((x) => V(e).result.rows[0].melds[x.m].t).sort();
  assert.deepEqual(tipos, ['run', 'set']);
});

test('pegado: no se pega a las combinaciones de otros rivales ni se pega de más', () => {
  const [a, b, c] = mesa(3);
  const r1 = H('5b 6b 7b 11o 12o 10o 1c'), r2 = H('10b 12c 11e 10c 1b 2o 7e');
  rig({ hands: [HAND_CIERRE5, r1, r2], top: '2c', draws: ['11c'] });
  act(a, 'start'); act(a, 'draw', { from: 'deck' });
  assert.equal(act(a, 'close', { card: '11c' }), null);
  const rows = V(a).result.rows;
  assert.deepEqual(rows[2].att, [], 'el 10 de basto encaja en la escalera de otro rival, pero eso no se pega');
  assert.equal(rows[2].delta, 10 + 10 + 10 + 10 + 1 + 2 + 7);
  assert.deepEqual(rows[1].att, []);
  assert.equal(rows[1].delta, 1, 'sus propias combinaciones valen igual que antes');
});

test('chinchón: no hay pegado (la partida termina al instante)', () => {
  const [a, b] = mesa(2);
  rig({ hands: [HAND_CHIN, H('10o 11b 12e 10b 11o 12b 6c')], top: '2e', draws: ['12c'] });
  act(a, 'start'); act(a, 'draw', { from: 'deck' });
  assert.equal(act(a, 'close', { card: '12c' }), null);
  const rb = V(b).result.rows[1];
  assert.deepEqual(rb.att, [], 'el 10 de oro seguiría al 7, pero con chinchón no se pega');
  assert.equal(rb.pts, rb.raw);
  assert.equal(V(b).phase, 'over');
});

test('pegado: la vista no filtra nada del pegado antes del cierre', () => {
  const [a, b] = mesa(2);
  rig({ hands: [H('3o 4o 5o 7c 7b 7e 1e'), H('2o 6o 7o 10c 11b 12e 1b')], top: '2e', draws: ['12c'] });
  act(a, 'start');
  for (const u of [a, b]) { assert.equal(V(u).result, null); assert.ok(!JSON.stringify(V(u)).includes('"att"')); }
  act(a, 'draw', { from: 'deck' });
  for (const u of [a, b]) { assert.equal(V(u).result, null); assert.ok(!JSON.stringify(V(u)).includes('"att"')); }
  act(a, 'close', { card: '12c' });
  assert.ok(JSON.stringify(V(b)).includes('"att"'));
});

test('eliminación: quien supera 100 queda afuera y gana el último; la mano siguiente arranca el que sigue al que reparte', () => {
  const [a, b] = mesa(2);
  rig({ hands: [HAND_CIERRE5, HAND_SUELTO], top: '2o', draws: ['12c'] });
  act(a, 'start'); act(a, 'draw', { from: 'deck' });
  assert.equal(act(a, 'close', { card: '12c' }), null);
  assert.equal(V(a).phase, 'reveal');
  assert.equal(V(a).handNo, 1);
  // mano 2: reparte el primer asiento, arranca el segundo (b)
  rig({ hands: [H('1b 2b 3b 5o 5c 5e 2o'), HAND_SUELTO], top: '6e', draws: ['6b', '7e'], first: 1 });
  act(a, 'ready');
  assert.equal(V(a).phase, 'reveal', 'espera al otro');
  act(b, 'ready');
  assert.equal(V(a).phase, 'play');
  assert.equal(V(a).handNo, 2);
  assert.equal(V(a).turn, 1);
  assert.equal(V(a).players[0].dealer, true);
  assert.equal(act(b, 'draw', { from: 'deck' }), null);
  assert.equal(act(b, 'discard', { card: '6b' }), null);
  assert.equal(act(a, 'draw', { from: 'deck' }), null);
  assert.equal(act(a, 'close', { card: '7e' }), null);
  assert.equal(V(a).players[0].score, 5 + 2);
  assert.equal(V(a).players[1].score, 66 + 66);
  assert.equal(V(a).players[1].out, true);
  assert.equal(V(a).phase, 'over');
  assert.equal(V(a).final.reason, 'last');
  assert.deepEqual(V(a).final.idx, [0]);
  assert.equal(V(a).hands.length, 2);
});

test('entre manos: sin que nadie apriete "seguir" la mano nueva arranca sola (CHINCHON_REVEAL_MS)', async () => {
  const [a, b] = mesa(2);
  rig({ hands: [HAND_CIERRE5, HAND_SUELTO], top: '2o', draws: ['12c'] });
  act(a, 'start'); act(a, 'draw', { from: 'deck' }); act(a, 'close', { card: '12c' });
  assert.equal(V(a).phase, 'reveal');
  assert.ok(V(a).left > 0);
  await until(() => V(a).phase === 'play', 'mano nueva');
  assert.equal(V(a).handNo, 2);
  assert.equal(V(a).hand.length, 7);
  assert.equal(V(a).players[0].score, 5, 'el puntaje se conserva');
});

test('tiempo: si un humano no juega, el server roba del mazo y suelta la carta suelta de mayor valor', async () => {
  const [a, b] = mesa(2);
  rig({ hands: [H('3e 4e 5e 6e 7o 7c 12c'), HAND_SUELTO], top: '2o', draws: ['7b', '1b', '1c'] });
  act(a, 'start');
  assert.ok(V(a).left > 0 && V(a).left <= 400);
  await until(() => V(a).turn === 1, 'timeout del primero');
  assert.equal(V(a).top.id, '12c', 'soltó el 12c (suelto de más valor: 10), no el 7b');
  assert.ok(handOf(a).includes('7b'), 'robó del mazo (el 7b) y se lo quedó');
  assert.equal(V(a).hand.length, 7);
  assert.equal(V(a).pile, 2);
  assert.ok(V(a).log.some((t) => /se quedó sin tiempo/.test(t)));
  await until(() => V(a).turn === 0, 'timeout del segundo');
  assert.equal(V(a).phase, 'play', 'el reloj nunca cierra la mano');
});

test('el timeout no suelta la carta tomada del descarte y nunca cierra aunque se pueda', async () => {
  const [a, b] = mesa(2);
  rig({ hands: [HAND_CIERRE5, HAND_SUELTO], top: '12c' });
  act(a, 'start');
  assert.equal(act(a, 'draw', { from: 'discard' }), null);
  await until(() => V(a).turn === 1, 'timeout');
  assert.notEqual(V(a).top.id, '12c', 'no soltó la que tomó');
  assert.equal(V(a).phase, 'play', 'aunque podía cerrar, no cierra solo');
  assert.equal(V(a).hands.length, 0);
});

test('privacidad: la vista nunca trae manos ajenas ni el mazo; al cerrar se revelan las manos de todos', () => {
  const [a, b, c] = mesa(3);
  const manos = [HAND_CIERRE5, HAND_SUELTO, HAND_TERCERA];
  rig({ hands: manos, top: '2o', draws: ['12c'] });
  act(a, 'start');
  const us = [a, b, c];
  us.forEach((yo, i) => {
    const s = JSON.stringify(V(yo));
    manos.forEach((mano, j) => { if (i !== j) for (const id of mano) assert.ok(!s.includes(`"id":"${id}"`), `${id} no debe viajar a otro jugador`); });
    assert.equal(V(yo).result, null);
    assert.equal(typeof V(yo).deck, 'number', 'del mazo solo la cantidad');
    assert.deepEqual(handOf(yo).slice().sort(), manos[i].slice().sort());
    assert.equal(V(yo).players.every((p) => typeof p.n === 'number' && !p.hand), true);
  });
  act(a, 'draw', { from: 'deck' });
  assert.equal(V(b).players[0].n, 8);
  assert.ok(!JSON.stringify(V(b)).includes('"id":"12c"'), 'la carta robada del mazo no se ve');
  assert.equal(V(b).disc, undefined, 'las opciones de cierre son solo de quien juega');
  assert.equal(V(c).sug, undefined);
  assert.equal(act(a, 'close', { card: '12c' }), null);
  us.forEach((u) => {
    const r = V(u).result;
    assert.equal(r.rows.length, 3);
    manos.forEach((mano, i) => assert.deepEqual(r.rows[i].cards.map((x) => x.id).sort(), mano.slice().sort()));
  });
});

test('un espectador sin sentarse no ve manos y no puede jugar', () => {
  const [a, b] = mesa(2);
  const x = user();
  act(a, 'start');
  const v = V(x);
  assert.equal(v.joined, false);
  assert.equal(v.hand, undefined);
  assert.equal(act(x, 'ready'), 'No estás en la partida');
  assert.equal(act(x, 'draw', { from: 'deck' }), 'No estás en la partida');
});

test('apuesta: cada humano pone su monto, el pozo es apuesta × total y se lo lleva el ganador', () => {
  const [a, b, c] = mesa(3, { bet: 100 });
  rig({ hands: [HAND_CHIN, HAND_SUELTO, HAND_TERCERA], top: '2e', draws: ['12c'] });
  assert.equal(act(a, 'start'), null);
  for (const u of [a, b, c]) assert.equal(u.balance, 900);
  assert.equal(V(a).pot, 300);
  act(a, 'draw', { from: 'deck' });
  assert.equal(act(a, 'close', { card: '12c' }), null);
  assert.equal(V(a).final.payout, 300);
  assert.equal(V(a).final.pot, 300);
  assert.equal(a.balance, 1200);
  assert.equal(b.balance, 900);
  assert.equal(c.balance, 900);
});

test('apuesta con bots: la casa pone la parte de los bots; el pozo cuenta a todos los jugadores', () => {
  const [a] = mesa(1, { bet: 100, bots: 1 });
  rig({ hands: [HAND_CHIN, HAND_SUELTO], top: '2e', draws: ['12c'] });
  assert.equal(act(a, 'start'), null);
  assert.equal(a.balance, 900, 'solo el humano paga');
  assert.equal(V(a).pot, 200);
  assert.equal(V(a).players.length, 2);
  assert.equal(V(a).players[1].bot, true);
  act(a, 'draw', { from: 'deck' }); act(a, 'close', { card: '12c' });
  assert.equal(a.balance, 1100, 'gana el pozo de 200: ganancia neta 100');
});

test('apuesta: si gana un bot se la queda la casa', async () => {
  const [a] = mesa(1, { bet: 100, bots: 1 });
  rig({ hands: [HAND_SUELTO, HAND_CHIN], top: '2e', draws: ['7b', '12c'] }); // el bot tiene chinchón y roba después del humano
  act(a, 'start');
  assert.equal(a.balance, 900);
  act(a, 'draw', { from: 'deck' }); act(a, 'discard', { card: '7b' });
  await until(() => V(a).phase === 'over', 'el bot cierra con chinchón');
  assert.equal(V(a).final.reason, 'chinchon');
  assert.equal(V(a).final.winners[0], V(a).players[1].name);
  assert.equal(V(a).final.payout, 0, 'el humano no cobra');
  assert.equal(a.balance, 900, 'perdió su apuesta; el pozo queda en la casa');
});

test('apuesta: si el host cancela a medias se devuelve todo (una sola vez); terminada la partida no se devuelve', () => {
  const [b, c] = mesa(2, { bet: 50 });
  assert.equal(act(b, 'start'), null);
  assert.equal(b.balance, 950);
  assert.equal(c.balance, 950);
  act(b, 'draw', { from: 'deck' });
  assert.equal(act(c, 'reset'), 'Solo el host');
  assert.equal(act(b, 'reset'), null);
  assert.equal(b.balance, 1000);
  assert.equal(c.balance, 1000);
  assert.equal(V(b).phase, 'lobby');
  assert.equal(act(b, 'reset'), null, 'cancelar de nuevo no devuelve dos veces');
  assert.equal(b.balance, 1000);
  // partida terminada: el pozo ya se pagó, resetear no devuelve nada
  rig({ hands: [HAND_CHIN, HAND_SUELTO], top: '2e', draws: ['12c'] });
  act(b, 'start'); act(b, 'draw', { from: 'deck' }); act(b, 'close', { card: '12c' });
  assert.equal(b.balance, 1050);
  assert.equal(c.balance, 950);
  assert.equal(act(b, 'leave'), null, 'terminada la partida se puede salir');
  assert.equal(V(c).host, true, 'el host pasa al siguiente');
  assert.equal(act(c, 'reset'), null);
  assert.equal(c.balance, 950, 'resetear una partida ya cobrada no devuelve nada');
});

test('apuesta: el saldo nunca queda negativo', () => {
  const [a, b] = mesa(2, { bet: 100, saldo: 100 });
  assert.equal(act(a, 'start'), null);
  assert.equal(a.balance, 0);
  assert.equal(b.balance, 0);
  assert.equal(db.credit(a, -1, 'x'), false, 'no se puede ir por debajo de cero');
  assert.equal(a.balance, 0);
  limpiar();
  const [c, d] = mesa(2, { bet: 100, saldo: 100 });
  d.balance -= 1; // alguien gastó plata entre el lobby y el inicio
  assert.match(act(c, 'start'), /no tiene saldo/);
  assert.equal(c.balance, 100);
});

test('bots: toman el descarte si les arma una combinación y juegan solos hasta el final de la partida', async () => {
  const [a] = mesa(1, { bots: 1 });
  rig({ hands: [H('1b 2b 4b 10c 11c 7e 3c'), H('4o 5o 1c 10b 12c 7b 2e')], top: '12e', draws: ['3o', '6c'] });
  act(a, 'start');
  act(a, 'draw', { from: 'deck' });
  assert.equal(act(a, 'discard', { card: '3o' }), null);
  await until(() => V(a).turn === 0 || V(a).phase !== 'play', 'turno del bot');
  assert.ok(V(a).log.some((t) => /Tano tomó el 3 de oro/.test(t)), 'el bot tomó el 3 de oro del descarte: ' + V(a).log);
  assert.ok(V(a).log.some((t) => /Tano descartó/.test(t)));
  assert.equal(V(a).hands.length, 0);
  // una partida entera contra un bot, con el humano jugando al instante
  limpiar();
  const [b] = mesa(1, { bots: 1 });
  act(b, 'start');
  await until(() => {
    const w = V(b);
    if (w.phase === 'play' && w.turn === 0 && !w.drawn) act(b, 'draw', { from: 'deck' });
    const x = V(b);
    if (x.phase === 'play' && x.turn === 0 && x.drawn) act(b, 'discard', { card: x.hand[0].id }); // juega mal a propósito: así la partida termina rápido
    if (x.phase === 'reveal') act(b, 'ready');
    return V(b).phase === 'over';
  }, 'fin de la partida con un bot', 40000);
  assert.ok(V(b).hands.length >= 1);
  assert.ok(['last', 'chinchon', 'lowest'].includes(V(b).final.reason));
  for (const h of V(b).hands) assert.equal(h.d.length, 2);
});

// ================================================================ voces (frases para la voz del cliente)
const mark = (u) => { const s = V(u).say; return s.length ? s[s.length - 1].n : 0; };
const dichas = (u, n) => V(u).say.filter((x) => x.n > n);
const textos = (u, n) => dichas(u, n).map((x) => x.t);
const nom = (u, i) => V(u).players[i].name;
const CARTA = /\b(1|2|3|4|5|6|7|10|11|12)\s?(de\s)?(espada|basto|oro|copa|e|b|o|c)\b|espada|basto|\boro\b|\bcopa\b/i;
// Reglas de toda frase: cortas (≤ 8 palabras / ≤ 45 caracteres), con asiento válido, y nunca nombran una carta.
function frasesOk(list, seats = 4) {
  for (const x of list) {
    assert.ok(x.t.length <= 45, `muy larga (${x.t.length}): ${x.t}`);
    assert.ok(x.t.trim().split(/\s+/).length <= 8, `más de 8 palabras: ${x.t}`);
    assert.ok(Number.isInteger(x.s) && x.s >= 0 && x.s < seats, 'asiento válido: ' + x.t);
    assert.ok(!CARTA.test(x.t.replace(/^Mano \d+, /, '')), 'no nombra cartas: ' + x.t);
  }
  list.forEach((x, i) => { if (i) assert.ok(x.n > list[i - 1].n, 'numeración creciente'); });
}

test('voz: robar del descarte se narra; robar del mazo y descartar no (y nunca se dice qué carta)', () => {
  const [a, b] = mesa(2);
  rig({ hands: [HAND_CIERRE5, HAND_SUELTO], top: '2o', draws: ['12c', '3b'] });
  const n0 = mark(a);
  act(a, 'start');
  const ini = dichas(a, n0);
  assert.deepEqual(ini.map((x) => x.t), [`Mano 1, reparte ${nom(a, 1)}`], 'al empezar dice quién reparte');
  assert.equal(ini[0].h, undefined, 'no es importante: si llega tarde se descarta');
  const n1 = mark(a);
  act(a, 'draw', { from: 'deck' });
  assert.deepEqual(dichas(a, n1), [], 'del mazo no se dice nada (ni qué carta)');
  act(a, 'discard', { card: '12c' });
  assert.deepEqual(dichas(a, n1), [], 'descartar no se narra');
  act(b, 'draw', { from: 'discard' });
  assert.deepEqual(dichas(a, n1), [{ n: n1 + 1, s: 1, t: `${nom(a, 1)} roba del descarte` }]);
  assert.deepEqual(V(a).say, V(b).say, 'las frases son públicas: iguales para todos');
  frasesOk(V(a).say, 2);
});

test('voz: cerrar → "X cierra" y "Gana Y la mano", ambas importantes y en ese orden (cuando el server revela las cartas)', () => {
  const [a, b] = mesa(2);
  rig({ hands: [HAND_CIERRE5, HAND_SUELTO], top: '2o', draws: ['12c'] });
  act(a, 'start'); act(a, 'draw', { from: 'deck' });
  const n0 = mark(a);
  act(a, 'close', { card: '12c' });
  const d = dichas(a, n0);
  assert.deepEqual(d.map((x) => x.t), [`${nom(a, 0)} cierra`, `Gana ${nom(a, 0)} la mano`]);
  assert.ok(d.every((x) => x.h === 1), 'resultados importantes');
  assert.deepEqual(d.map((x) => x.s), [0, 0]);
  assert.deepEqual(d.map((x) => x.n), [n0 + 1, n0 + 2]);
  frasesOk(V(b).say, 2);
});

test('voz: cerrar con todo combinado (−10) lo cuenta; la mano la puede ganar un rival (el que suma menos)', () => {
  const [a, b] = mesa(2);
  rig({ hands: [HAND_TODO, HAND_SUELTO], top: '2o', draws: ['12c'] });
  act(a, 'start'); act(a, 'draw', { from: 'deck' });
  const n0 = mark(a);
  act(a, 'close', { card: '12c' });
  assert.deepEqual(textos(a, n0), [`${nom(a, 0)} cierra con todo`, `Gana ${nom(a, 0)} la mano`]);
  limpiar();
  // el que cierra suma 5 y el rival 0 (pega todo): gana la mano el rival
  const [c, d] = mesa(2);
  rig({ hands: [H('3o 4o 5o 7c 7b 7e 1e'), H('2o 6o 12e 10c 11b 12b 1b')], top: '2e', draws: ['12c'] });
  act(c, 'start'); act(c, 'draw', { from: 'deck' });
  const n1 = mark(c);
  act(c, 'close', { card: '12c' });
  const r = V(c).result.rows;
  const lo = Math.min(...r.map((x) => x.delta)), quien = r.filter((x) => x.delta === lo);
  assert.deepEqual(textos(c, n1), [`${nom(c, 0)} cierra`, quien.length === 1 ? `Gana ${nom(c, quien[0].i)} la mano` : 'Empate en la mano']);
});

test('voz: empate de puntos en la mano', () => {
  const [a, b] = mesa(2);
  // a cierra con 5 sueltos y b también queda con 5 (sin nada para pegar): empate
  rig({ hands: [HAND_CIERRE5, H('1o 2o 3o 6b 7b 10b 5c')], top: '2c', draws: ['12c'] });
  act(a, 'start'); act(a, 'draw', { from: 'deck' });
  const n0 = mark(a);
  act(a, 'close', { card: '12c' });
  assert.deepEqual(V(a).result.rows.map((x) => x.delta), [5, 5]);
  assert.deepEqual(textos(a, n0), [`${nom(a, 0)} cierra`, 'Empate en la mano']);
});

test('voz: chinchón → "¡Chinchón de X!" y "Gana X la partida", importantes', () => {
  const [a, b] = mesa(2);
  rig({ hands: [HAND_CHIN, HAND_SUELTO], top: '2e', draws: ['12c'] });
  act(a, 'start'); act(a, 'draw', { from: 'deck' });
  const n0 = mark(a);
  act(a, 'close', { card: '12c' });
  const d = dichas(a, n0);
  assert.deepEqual(d.map((x) => x.t), [`¡Chinchón de ${nom(a, 0)}!`, `Gana ${nom(a, 0)} la partida`]);
  assert.ok(d.every((x) => x.h === 1));
});

test('voz: eliminación ("Fuera X") cuando la partida sigue; al terminar solo "Gana X la partida"', () => {
  const [a, b, c] = mesa(3);
  rig({ hands: [HAND_CIERRE5, HAND_SUELTO, HAND_TERCERA], top: '2o', draws: ['12c'] });
  act(a, 'start'); act(a, 'draw', { from: 'deck' });
  let n0 = mark(a);
  act(a, 'close', { card: '12c' });
  assert.deepEqual(textos(a, n0), [`${nom(a, 0)} cierra`, `Gana ${nom(a, 0)} la mano`], 'nadie pasó de 100 todavía');
  // mano 2: b (66+66) queda afuera; c gana la mano con 1 suelto, a cierra con 5
  rig({ hands: [H('1e 2e 3e 4o 4c 4b 5o'), H('10e 11b 12o 10b 11o 12e 6c'), H('1b 2b 3b 5b 6b 7b 2c')], top: '6e', draws: ['3c', '1o', '12c'], first: 1 });
  act(a, 'ready'); act(b, 'ready'); act(c, 'ready');
  assert.equal(V(a).handNo, 2);
  assert.equal(V(a).turn, 1);
  act(b, 'draw', { from: 'deck' }); act(b, 'discard', { card: '3c' });
  act(c, 'draw', { from: 'deck' }); act(c, 'discard', { card: '2c' });
  act(a, 'draw', { from: 'deck' });
  n0 = mark(a);
  act(a, 'close', { card: '12c' });
  assert.equal(V(a).phase, 'reveal', 'la partida sigue con dos');
  assert.equal(V(a).players[1].out, true);
  assert.deepEqual(textos(a, n0), [`${nom(a, 0)} cierra`, `Gana ${nom(a, 2)} la mano`, `Fuera ${nom(a, 1)}`]);
  assert.ok(dichas(a, n0).every((x) => x.h === 1));
  assert.deepEqual(dichas(a, n0).map((x) => x.s), [0, 2, 1]);
  frasesOk(V(a).say, 3);
});

test('voz: fin de la partida por último en pie', () => {
  const [a, b] = mesa(2);
  rig({ hands: [HAND_CIERRE5, HAND_SUELTO], top: '2o', draws: ['12c'] });
  act(a, 'start'); act(a, 'draw', { from: 'deck' }); act(a, 'close', { card: '12c' });
  rig({ hands: [H('1b 2b 3b 5o 5c 5e 2o'), HAND_SUELTO], top: '6e', draws: ['6b', '7e'], first: 1 });
  act(a, 'ready'); act(b, 'ready');
  act(b, 'draw', { from: 'deck' }); act(b, 'discard', { card: '6b' }); act(a, 'draw', { from: 'deck' });
  const n0 = mark(a);
  act(a, 'close', { card: '7e' });
  assert.equal(V(a).phase, 'over');
  assert.deepEqual(textos(a, n0), [`${nom(a, 0)} cierra`, `Gana ${nom(a, 0)} la partida`]);
  assert.ok(dichas(a, n0).every((x) => x.h === 1));
});

test('voz: tiempo agotado se narra con el nombre de quien no jugó', async () => {
  const [a, b] = mesa(2);
  rig({ hands: [H('3e 4e 5e 6e 7o 7c 12c'), HAND_SUELTO], top: '2o', draws: ['7b', '1b', '1c'] });
  const n0 = mark(a);
  act(a, 'start');
  await until(() => V(a).turn === 1, 'timeout del primero');
  assert.ok(textos(a, n0).includes(`${nom(a, 0)} se quedó sin tiempo`), textos(a, n0).join(' | '));
  assert.ok(!textos(a, n0).some((t) => /12c|7b|siete|doce/.test(t)), 'no dice qué robó ni qué soltó');
});

test('voz: al acabarse el mazo y mezclar el descarte no se dice nada (en mesa de 4 pasa seguido)', () => {
  const [a, b] = mesa(2);
  rig({ hands: [HAND_CIERRE6, HAND_SUELTO], top: '2o' });
  act(a, 'start');
  // vaciamos el mazo con jugadas legales hasta que haya que mezclar
  const n0 = mark(a);
  let guard = 0;
  while (V(a).deck > 0 && guard++ < 100) {
    const u = V(a).turn === 0 ? a : b;
    act(u, 'draw', { from: 'deck' });
    const h = V(u).hand.find((c) => c.id !== V(u).lastTaken);
    act(u, 'discard', { card: h.id });
  }
  const u = V(a).turn === 0 ? a : b;
  act(u, 'draw', { from: 'deck' });
  assert.ok(V(a).log.some((t) => /Se mezcló el descarte/.test(t)), 'se mezcló');
  assert.deepEqual(dichas(a, n0), [], 'robar del mazo y descartar no se narran, ni mezclar');
});

test('voz: nombres largos (12 letras) siguen entrando en 45 caracteres y 8 palabras', () => {
  const x = db.login('Maximiliano1', '1234').user, y = db.login('Bartolomeo22', '1234').user;
  db.credit(x, 1000 - x.balance, 'test'); db.credit(y, 1000 - y.balance, 'test'); usuarios.push(x, y);
  act(x, 'join'); act(y, 'join');
  rig({ hands: [HAND_TODO, HAND_SUELTO], top: '2o', draws: ['12c'] });
  act(x, 'start'); act(x, 'draw', { from: 'deck' }); act(x, 'close', { card: '12c' });
  const s = V(x).say;
  assert.ok(s.some((f) => f.t === 'Maximiliano1 cierra con todo'));
  frasesOk(s, 2);
  // las peores frases posibles con dos nombres de 12 letras
  const peor = ['Ganan Maximiliano1 y Bartolomeo22', 'Gana Maximiliano1 la partida', 'Maximiliano1 roba del descarte', 'Maximiliano1 se quedó sin tiempo', 'Fuera Maximiliano1 y Bartolomeo22', 'Mano 12, reparte Maximiliano1'];
  for (const t of peor) assert.ok(t.length <= 45 && t.split(' ').length <= 8, t);
});

test('voz: una partida entera con bots → frases cortas, numeración creciente, sin cartas y sin robos del mazo', async () => {
  const [a] = mesa(1, { bots: 2 });
  const visto = new Map();
  const n0 = mark(a);
  act(a, 'start');
  await until(() => {
    for (const x of V(a).say) if (x.n > n0) visto.set(x.n, x);
    const w = V(a);
    if (w.phase === 'play' && w.turn === 0 && !w.drawn) act(a, 'draw', { from: 'deck' });
    const q = V(a);
    if (q.phase === 'play' && q.turn === 0 && q.drawn) act(a, 'discard', { card: q.hand.find((c) => c.id !== q.lastTaken).id });
    if (q.phase === 'reveal') act(a, 'ready');
    return V(a).phase === 'over';
  }, 'fin de la partida', 40000);
  for (const x of V(a).say) if (x.n > n0) visto.set(x.n, x);
  const list = [...visto.values()].sort((p, q) => p.n - q.n);
  frasesOk(list, 3);
  assert.ok(list.some((x) => /^Gana .+ la partida$|^¡Chinchón de |^Ganan /.test(x.t)), 'dice quién ganó: ' + list.map((x) => x.t).join(' | '));
  assert.ok(list.some((x) => /^Mano 1, reparte /.test(x.t)));
  for (const x of list) {
    const ok = /^Mano \d+, reparte |roba del descarte$|cierra( con todo)?$|^Gana .+ la (mano|partida)$|^Fuera |^Ganan |^Empate en la mano$|^¡Chinchón de .+!$|se quedó sin tiempo$/.test(x.t);
    assert.ok(ok, 'frase inesperada: ' + x.t);
    if (/cierra|Gana|Fuera|Chinchón|Empate/.test(x.t)) assert.equal(x.h, 1, 'los resultados son importantes: ' + x.t);
    else assert.equal(x.h, undefined, 'lo demás no: ' + x.t);
  }
  assert.ok(!list.some((x) => /roba del mazo/.test(x.t)), 'del mazo no se narra');
});

// ================================================================ contra el server real
const sseOnce = async (base, id) => {
  const ac = new AbortController();
  const r = await fetch(`${base}/g/chinchon/events?id=${id}`, { signal: ac.signal });
  const reader = r.body.getReader();
  const { value } = await reader.read();
  ac.abort();
  return JSON.parse(new TextDecoder().decode(value).replace(/^data: /, '').trim());
};

test('server: rutas /g/chinchon/{events,state,act}, apuesta y partida completa contra un bot', async () => {
  const srv = await startServer('ch', { CHINCHON_TURN_MS: '5000', CHINCHON_BOT_MS: '15', CHINCHON_REVEAL_MS: '150', START_BALANCE: '1000' });
  try {
    const a = await srv.login('Ana'), b = await srv.login('Beto');
    const A = (id, body) => srv.post('/g/chinchon/act', { id, ...body });
    const S = async (id) => (await srv.get('/g/chinchon/state?id=' + id)).j;
    assert.equal((await srv.get('/g/chinchon/state?id=nadie')).s, 200);
    assert.equal((await A(a, { a: 'join' })).s, 200);
    assert.equal((await A(b, { a: 'join' })).s, 200);
    assert.equal((await A(b, { a: 'bet', amount: 10 })).s, 400, 'solo el host');
    assert.equal((await A(a, { a: 'bet', amount: 100 })).s, 200);
    assert.equal((await A(a, { a: 'bots', n: 3 })).j.error, 'Bots: de 0 a 2');
    assert.equal((await A(a, { a: 'bots', n: 1 })).s, 200);
    const sse = await sseOnce(srv.base, a);
    assert.equal(sse.phase, 'lobby');
    assert.equal((await A(a, { a: 'start' })).s, 200);
    assert.equal(await srv.balance(a), 900);
    assert.equal(await srv.balance(b), 900);
    const vb = await S(b);
    assert.equal(vb.pot, 300);
    assert.equal(vb.hand.length, 7);
    assert.equal(vb.players.length, 3);
    assert.equal((await A('basura', { a: 'draw', from: 'deck' })).s, 400);
    // juegan los dos humanos hasta que termina: roban del mazo y sueltan la primera carta
    const t0 = Date.now();
    for (;;) {
      if (Date.now() - t0 > 60000) throw new Error('la partida no terminó');
      let fin = false, movio = false;
      for (const id of [a, b]) {
        const v = await S(id);
        if (v.phase === 'over') { fin = true; break; }
        if (v.phase === 'reveal') { await A(id, { a: 'ready' }); movio = true; continue; }
        if (v.phase === 'play' && v.you === v.turn) {
          if (!v.drawn) await A(id, { a: 'draw', from: 'deck' });
          const w = await S(id);
          if (w.drawn && w.phase === 'play' && w.you === w.turn) await A(id, { a: 'discard', card: w.hand[0].id }); // juegan mal a propósito para que termine rápido
          movio = true;
        }
      }
      if (fin) break;
      if (!movio) await sleep(10);
    }
    const f = (await S(a)).final;
    assert.ok(f.winners.length >= 1);
    const [ba, bb] = [await srv.balance(a), await srv.balance(b)];
    const premio = f.payout * f.winners.filter((n) => ['Ana', 'Beto'].includes(n)).length;
    assert.equal(ba + bb, 1800 + premio, 'solo se paga el pozo a humanos ganadores; el resto es de la casa');
    assert.ok(ba >= 0 && bb >= 0);
  } finally { await srv.stop(); }
});

test('server: el reloj juega por quien no actúa (CHINCHON_TURN_MS) y la vista no filtra manos por HTTP', async () => {
  const srv = await startServer('ch2', { CHINCHON_TURN_MS: '300', CHINCHON_BOT_MS: '15', CHINCHON_REVEAL_MS: '150' });
  try {
    const a = await srv.login('Ana'), b = await srv.login('Beto');
    const A = (id, body) => srv.post('/g/chinchon/act', { id, ...body });
    const S = async (id) => (await srv.get('/g/chinchon/state?id=' + id)).j;
    await A(a, { a: 'join' }); await A(b, { a: 'join' });
    await A(a, { a: 'start' });
    const va = await S(a), vb = await S(b);
    const handA = va.hand.map((c) => c.id);
    for (const id of handA) if (vb.top.id !== id) assert.ok(!JSON.stringify(vb).includes(`"id":"${id}"`), 'la mano de A no viaja a B');
    await until(async () => (await S(a)).turn === 1, 'el reloj juega por Ana', 3000);
    assert.equal((await S(a)).pile, 2);
    await until(async () => (await S(a)).turn === 0, 'el reloj juega por Beto', 3000);
    assert.equal((await S(b)).hand.length, 7);
  } finally { await srv.stop(); }
});
