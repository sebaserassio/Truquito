// Reglas nuevas del Truco: envido solo para los "pies" (4 y 6 jugadores), modo "punta y hacha" (duelos 1 contra 1) y mano cortada.
// Todo en el mismo proceso contra games/truco.js (internals: la sala, options, deal, seatAct, startHand).
process.env.BOT_SPEED = '0.001'; // las esperas de los bots y el reparto de la mano siguiente se reducen al mínimo
const test = require('node:test');
const assert = require('node:assert/strict');
const { inProcessDb, until } = require('./helpers');

const db = inProcessDb('truco-pyh');
const factory = require('../games/truco');
const S = factory(db);
const { power, handWinner, pies, sureCut } = factory;
const { room, options, deal, seatAct, startHand, startGame, stop } = S.internals;
const A = (seat, a, extra = {}) => seatAct(seat, { a, ...extra });

const C = (id) => { const m = /^(\d+)(espada|basto|oro|copa)$/.exec(id); return { n: +m[1], s: m[2], id }; };
const H = () => room.hand;
const same = (arr, exp) => assert.deepEqual([...arr].sort(), [...exp].sort());
const PYH = { on: false, from: 5, when: 'any', to: 25, score: 'sum' };

// Mesa de n jugadores (equipos alternados) con una mano normal repartida; hands fija las cartas de algunos asientos.
function mesa(n, { target = 30, mano = 0, hands = {}, scores = [0, 0], pyh = {}, bots = [] } = {}) {
  stop(); // cancela los temporizadores (reparto y bots) que dejó el test anterior
  room.players = Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'J' + i, seat: i, team: i % 2, ...(bots.includes(i) ? { bot: true } : {}) }));
  Object.assign(room, { bet: 0, escrow: false, hostId: 'p0', phase: 'playing', target, scores: scores.slice(), mano, winner: null, log: [], say: [], pyhRound: null, pyhPrev: false, hand: null });
  room.pyh = { ...PYH, ...pyh };
  deal();
  for (const [seat, ids] of Object.entries(hands)) { H().hands[seat] = ids.map(C); H().orig[seat] = ids.map(C); }
  return H();
}
// Arranca la "mano siguiente de la mesa" como lo haría el server (puede ser de duelos).
function mesaPyh(n, { scores = [0, 0], target = 30, mano = 0, pyh = {}, prev = false } = {}) {
  mesa(n, { target, mano, scores, pyh: { on: true, ...pyh } });
  room.hand = null; room.pyhPrev = prev;
  startHand();
  return H();
}
function jugarHasta(seat) {
  let g = 0;
  while (H().turn !== seat) { const s = H().turn; assert.equal(A(s, 'play', { card: H().hands[s][0].id }), null); assert.ok(g++ < 20); }
}
function bazas(...pares) {
  for (const par of pares) for (let i = 0; i < H().ring.length; i++) { const seat = H().turn; assert.equal(A(seat, 'play', { card: par[seat] }), null, `asiento ${seat} juega ${par[seat]}`); }
}
// Termina el duelo/mano en curso: el asiento con turno se va al mazo (gana el otro equipo, +1 sin truco).
const mazo = () => { const s = H().turn; assert.equal(A(s, 'mazo'), null); return s; };
const siguiente = (idx) => until(() => room.hand && room.hand.duel && room.hand.duel.idx === idx && !room.hand.over, 'duelo ' + idx);
const nueva = (id) => until(() => room.hand && room.hand.id !== id && !room.hand.over, 'mano nueva');

// ================================================================ REGLA 1: pies del envido
test('pies: con 4 jugadores son el 3º y 4º en jugar desde el mano; con 6, el 5º y 6º; con 2, los dos', () => {
  for (const mano of [0, 1, 2, 3]) { mesa(4, { mano }); same(pies(H()), [(mano + 2) % 4, (mano + 3) % 4]); assert.notEqual(pies(H())[0] % 2, pies(H())[1] % 2, 'uno de cada equipo'); }
  for (const mano of [0, 2, 5]) { mesa(6, { mano }); same(pies(H()), [(mano + 4) % 6, (mano + 5) % 6]); assert.notEqual(pies(H())[0] % 2, pies(H())[1] % 2); }
  mesa(2); same(pies(H()), [0, 1]);
});

test('pies: en 2 contra 2 solo cantan envido (en su turno) los jugadores 3º y 4º; los 1º y 2º no tienen la opción', () => {
  mesa(4, { mano: 0 });
  for (const s of [0, 1]) { same(options(s).filter((x) => /envido|real|falta/.test(x)), []); }
  assert.equal(A(0, 'envido'), 'Acción no permitida ahora');
  A(0, 'play', { card: H().hands[0][0].id }); assert.equal(H().turn, 1);
  assert.equal(A(1, 'envido'), 'Acción no permitida ahora', 'el 2º tampoco');
  A(1, 'play', { card: H().hands[1][0].id });
  same(options(2), ['play', 'mazo', 'truco', 'envido', 'real', 'falta'], 'el 3º sí');
  A(2, 'play', { card: H().hands[2][0].id });
  assert.ok(options(3).includes('envido'), 'el 4º también');
});

test('pies: la rotación del mano cambia quiénes son los pies (mano = 1: pies 3 y 0)', () => {
  mesa(4, { mano: 1 });
  for (const s of [1, 2]) assert.ok(!options(s).includes('envido'));
  jugarHasta(3); assert.ok(options(3).includes('envido'));
  A(3, 'play', { card: H().hands[3][0].id });
  assert.ok(options(0).includes('envido'));
});

test('pies: con 6 jugadores cantan solo el 5º y el 6º', () => {
  mesa(6, { mano: 0 });
  for (let k = 0; k < 4; k++) { assert.ok(!options(H().turn).includes('envido'), 'asiento ' + H().turn); A(H().turn, 'play', { card: H().hands[H().turn][0].id }); }
  assert.ok(options(4).includes('envido'));
  A(4, 'play', { card: H().hands[4][0].id });
  assert.ok(options(5).includes('envido'));
});

test('pies: el envido lo responde solo el pie del equipo rival y la view dice quién (resp)', () => {
  mesa(4, { mano: 0 });
  jugarHasta(2); A(2, 'envido');
  same(options(3), ['quiero', 'noquiero', 'envido', 'real', 'falta']);
  for (const s of [0, 1, 2]) same(options(s), []); // el compañero, el compañero del respondedor y el propio cantor no
  assert.equal(S.view('p3').resp, 3);
  assert.equal(S.view('p1').resp, 3);
  assert.match(S.view('p1').banner, /J2 cantó Envido/);
  assert.equal(A(1, 'quiero'), 'Acción no permitida ahora', 'el rival que no es pie no responde');
  assert.equal(A(0, 'quiero'), 'Acción no permitida ahora');
  assert.equal(A(3, 'real'), null, 'el pie rival puede subir');
  same(options(2), ['quiero', 'noquiero', 'falta']); // ahora responde el pie del equipo que cantó
  for (const s of [0, 1, 3]) same(options(s), []);
  assert.equal(S.view('p0').resp, 2);
  assert.equal(A(2, 'quiero'), null);
  assert.equal(H().envido.done, true);
});

test('pies: contestar "quiero" o "no quiero" suma como siempre (no quiero = 1 punto al que cantó)', () => {
  mesa(4, { mano: 0 });
  jugarHasta(2); A(2, 'envido'); A(3, 'noquiero');
  assert.deepEqual(room.scores, [1, 0]);
});

test('pies: con 6 jugadores responde solo el pie rival (5º o 6º del otro equipo)', () => {
  mesa(6, { mano: 0 });
  jugarHasta(4); A(4, 'envido');
  same(options(5), ['quiero', 'noquiero', 'envido', 'real', 'falta']);
  for (const s of [0, 1, 2, 3, 4]) same(options(s), []);
  assert.equal(S.view('p0').resp, 5);
});

test('pies: si te cantan truco solo podés cantar envido antes de contestar si sos pie; el truco lo responde cualquier rival', () => {
  mesa(4, { mano: 0 });
  A(0, 'truco');
  same(options(1), ['quiero', 'noquiero', 'retruco']); // rival no pie: contesta pero no canta envido
  same(options(3), ['quiero', 'noquiero', 'retruco', 'envido', 'real', 'falta']); // pie rival
  same(options(2), []); same(options(0), []);
  A(3, 'envido'); // "el envido va primero"
  same(options(2), ['quiero', 'noquiero', 'envido', 'real', 'falta'], 'responde el pie del equipo que cantó el truco');
  A(2, 'quiero');
  same(options(3), ['quiero', 'noquiero', 'retruco']);
  assert.equal(S.view('p0').resp, -1);
});

test('pies: en 1 contra 1 nada cambia (los dos cantan y responden)', () => {
  mesa(2);
  assert.ok(options(0).includes('envido'));
  A(0, 'envido');
  assert.ok(options(1).includes('quiero'));
});

test('pies: los bots también lo respetan (ninguno canta ni responde envido sin ser pie)', async () => {
  const malos = [];
  mesa(4, { bots: [0, 1, 2, 3] });
  // muchas manos de 4 bots: cada vez que hay un envido cantado, el que lo cantó y el que lo responde son pies de esa mano
  const t0 = Date.now(); let vistos = 0;
  S.broadcast();
  while (Date.now() - t0 < 6000 && vistos < 12) {
    const h = room.hand;
    if (h && h.envido.pending) {
      vistos++;
      if (!pies(h).includes(h.envido.pending.by)) malos.push('canta ' + h.envido.pending.by);
      const quien = Array.from({ length: 4 }, (_, s) => s).filter((s) => options(s).includes('quiero'));
      if (quien.length !== 1 || !pies(h).includes(quien[0]) || quien[0] % 2 === h.envido.pending.by % 2) malos.push('responde ' + quien);
      await until(() => !h.envido.pending || h.over, 'envido resuelto', 3000);
    }
    await new Promise((r) => setTimeout(r, 2));
  }
  room.phase = 'lobby';
  assert.deepEqual(malos, []);
  assert.ok(vistos >= 3, 'se cantaron envidos: ' + vistos);
});

// ================================================================ REGLA 2: punta y hacha
test('punta y hacha: configuración — solo el host, solo en el lobby, solo con 4 o 6, valores válidos', () => {
  room.players = Array.from({ length: 4 }, (_, i) => ({ id: 'p' + i, name: 'J' + i, seat: i, team: i % 2 }));
  Object.assign(room, { phase: 'lobby', hostId: 'p0', hand: null }); room.pyh = { ...PYH };
  const P = (id, key, value) => S.act(id, { a: 'pyh', key, value });
  assert.equal(P('p1', 'on', true), 'Solo el host en el lobby');
  assert.equal(P('p0', 'on', true), null); assert.equal(room.pyh.on, true);
  for (const [k, v] of [['from', 5], ['from', 6], ['from', 10], ['when', 'any'], ['when', 'both'], ['to', 10], ['to', 15], ['to', 20], ['to', 25], ['score', 'sum'], ['score', 'diff']]) {
    assert.equal(P('p0', k, v), null, k + v); assert.equal(room.pyh[k], v);
  }
  for (const [k, v] of [['from', 7], ['from', '5'], ['when', 'todos'], ['to', 30], ['to', 5], ['score', 'resta'], ['on', 'si'], ['otro', 1], ['on', undefined]]) assert.equal(P('p0', k, v), 'Opción inválida', k + v);
  assert.equal(room.pyh.from, 10, 'las inválidas no cambian nada');
  room.phase = 'playing';
  assert.equal(P('p0', 'on', false), 'Solo el host en el lobby', 'con la partida en curso no se cambia');
  room.phase = 'lobby';
  room.players = room.players.slice(0, 2); // 1 contra 1: no hay punta y hacha
  assert.equal(P('p0', 'on', true), 'Punta y hacha: solo con 4 o 6 jugadores');
  assert.equal(P('p0', 'to', 15), 'Punta y hacha: solo con 4 o 6 jugadores');
  assert.equal(P('p0', 'on', false), null);
  assert.equal(S.view('p0').pyh.active, false);
});

test('punta y hacha: por defecto apagada (on:false, desde 5, algún equipo, hasta 25, se suman) y la view lo informa', () => {
  const f2 = factory(db), r2 = f2.internals.room;
  assert.deepEqual(r2.pyh, { on: false, from: 5, when: 'any', to: 25, score: 'sum' });
  assert.deepEqual(f2.view('x').pyh, { on: false, from: 5, when: 'any', to: 25, score: 'sum', active: false });
});

test('punta y hacha: al empezar, `hasta` se ajusta para ser menor al objetivo (15 → 10; 30 → 15, 20 o 25)', () => {
  const u = [1, 2, 3, 4].map((k) => db.login('Pyh' + k, '1234').user);
  room.players = u.map((x, i) => ({ id: x.token, name: x.name, seat: i, team: i % 2 }));
  Object.assign(room, { phase: 'lobby', hostId: u[0].token, hand: null, bet: 0, escrow: false });
  room.pyh = { on: true, from: 5, when: 'any', to: 25, score: 'sum' };
  assert.equal(S.act(u[0].token, { a: 'start', target: 15 }), null);
  assert.equal(room.target, 15); assert.equal(room.pyh.to, 10);
  assert.equal(S.act(u[0].token, { a: 'reset' }), null);
  room.pyh.to = 20; assert.equal(S.act(u[0].token, { a: 'start', target: 30 }), null);
  assert.equal(room.pyh.to, 20, 'válido para 30: se respeta');
  S.act(u[0].token, { a: 'reset' });
  room.pyh.to = 10; S.act(u[0].token, { a: 'start', target: 30 });
  assert.equal(room.pyh.to, 25, '10 no sirve para 30: vuelve al defecto');
  S.act(u[0].token, { a: 'reset' });
});

test('punta y hacha: apagada, el juego se comporta como siempre (todas las manos normales, juegan todos)', async () => {
  mesaPyh(4, { scores: [9, 20], pyh: { on: false } });
  assert.equal(H().duel, null); assert.equal(H().ring.length, 4); assert.equal(room.pyhRound, null);
  assert.equal(S.view('p0').duel, null);
  mazo();
  assert.deepEqual(room.scores, [9, 21]);
  const id = H().id; await nueva(id);
  assert.equal(H().duel, null); assert.equal(H().ring.length, 4);
});

test('punta y hacha: con 2 jugadores no se activa aunque esté en Sí', () => {
  mesaPyh(2, { scores: [9, 9] });
  assert.equal(H().duel, null);
});

test('punta y hacha: arranque "algún equipo llega a `desde`" (5) y "los dos llegan" (both)', () => {
  mesaPyh(4, { scores: [4, 0] }); assert.equal(H().duel, null, '4 < 5');
  mesaPyh(4, { scores: [0, 5] }); assert.ok(H().duel, 'alcanza con que llegue uno');
  mesaPyh(4, { scores: [5, 3], pyh: { when: 'both' } }); assert.equal(H().duel, null, 'el otro todavía no llegó');
  mesaPyh(4, { scores: [5, 5], pyh: { when: 'both' } }); assert.ok(H().duel);
  mesaPyh(4, { scores: [9, 9], pyh: { from: 10 } }); assert.equal(H().duel, null);
  mesaPyh(4, { scores: [10, 0], pyh: { from: 10 } }); assert.ok(H().duel);
  mesaPyh(4, { scores: [5, 0], pyh: { from: 6 } }); assert.equal(H().duel, null);
  mesaPyh(4, { scores: [6, 0], pyh: { from: 6 } }); assert.ok(H().duel);
});

test('punta y hacha: solo mientras el puntaje más alto sea menor que `hasta`', () => {
  mesaPyh(4, { scores: [24, 3] }); assert.ok(H().duel, '24 < 25');
  mesaPyh(4, { scores: [25, 3] }); assert.equal(H().duel, null, '25 = hasta: ya no');
  mesaPyh(4, { scores: [14, 14], target: 30, pyh: { to: 15 } }); assert.ok(H().duel);
  mesaPyh(4, { scores: [15, 2], target: 30, pyh: { to: 15 } }); assert.equal(H().duel, null);
  mesaPyh(4, { scores: [9, 9], target: 15, pyh: { to: 10 } }); assert.ok(H().duel);
  mesaPyh(4, { scores: [10, 9], target: 15, pyh: { to: 10 } }); assert.equal(H().duel, null);
});

test('punta y hacha: las manos alternan (la primera que cumple es de duelos): duelos, normal, duelos, normal… y el mano rota', async () => {
  mesaPyh(4, { scores: [5, 0], mano: 0, pyh: { to: 25 } });
  assert.ok(H().duel); const tipos = [];
  for (let k = 0; k < 4; k++) {
    tipos.push(H().duel ? 'D' : 'N');
    // termina la mano (normal) o toda la ronda de duelos (2 duelos)
    if (H().duel) { mazo(); await siguiente(1); mazo(); }
    else mazo();
    const id = H().id; await nueva(id);
  }
  assert.deepEqual(tipos, ['D', 'N', 'D', 'N']);
  assert.equal(room.mano, 0, 'después de 4 manos de la mesa el mano dio la vuelta (4 jugadores)');
});

test('punta y hacha: parejas con 4 jugadores (0-1, 2-3) y con 6 enfrentados (0-3, 1-4, 2-5), siempre un jugador de cada equipo; el equipo 0 va en `a`', () => {
  mesaPyh(4, { scores: [5, 0] });
  assert.deepEqual(room.pyhRound.duels, [[0, 1], [2, 3]]);
  mesaPyh(6, { scores: [5, 0] });
  assert.deepEqual(room.pyhRound.duels, [[0, 3], [4, 1], [2, 5]]);
  for (const [a, b] of room.pyhRound.duels) { assert.equal(a % 2, 0); assert.equal(b % 2, 1); }
  assert.equal(room.pyhRound.duels.length, 3);
});

test('punta y hacha: el mano del duelo es el duelista que viene primero desde el mano de la mesa; juegan solo ellos 2 y los demás no tienen cartas ni opciones', () => {
  mesaPyh(4, { scores: [5, 0], mano: 1 }); // orden de la mesa: 1, 2, 3, 0 -> duelo (0,1): el 1 viene antes
  assert.deepEqual(H().ring, [1, 0]); assert.equal(H().mano, 1); assert.equal(H().turn, 1);
  assert.equal(H().hands[2].length, 0); assert.equal(H().hands[3].length, 0);
  assert.equal(H().hands[0].length, 3); assert.equal(H().hands[1].length, 3);
  for (const s of [2, 3]) same(options(s), []);
  same(options(1), ['play', 'mazo', 'truco', 'envido', 'real', 'falta']); // 1 contra 1: los dos son pies
  same(options(0), []);
  assert.equal(A(2, 'play', { card: '1espada' }), 'Acción no permitida ahora');
  mesaPyh(6, { scores: [5, 0], mano: 4 }); // orden 4,5,0,1,2,3 -> duelo (0,3): el 0 viene antes que el 3
  assert.deepEqual(H().ring, [0, 3]);
});

test('punta y hacha: truco, retruco, vale cuatro, envido y mazo valen igual en el duelo (1 contra 1, sin restricción de pies)', () => {
  mesaPyh(4, { scores: [5, 0], mano: 0 });
  H().hands[0] = ['4copa', '5copa', '6copa'].map(C); H().hands[1] = ['3espada', '2espada', '7oro'].map(C);
  H().orig[0] = H().hands[0].slice(); H().orig[1] = H().hands[1].slice();
  assert.equal(A(0, 'envido'), null); assert.equal(A(1, 'quiero'), null);
  assert.deepEqual(room.scores, [5, 0], 'el envido del duelo no toca el marcador');
  assert.deepEqual(room.pyhRound.acc, [2, 0], 'el 31 del 0 contra el 25 del 1');
  assert.equal(A(0, 'truco'), null); assert.equal(A(1, 'retruco'), null); assert.equal(A(0, 'valecuatro'), null); assert.equal(A(1, 'quiero'), null);
  assert.equal(H().truco.level, 3);
});

test('punta y hacha: duelos en secuencia; los puntos se acumulan sin tocar el marcador y recién al final se suman (sum)', async () => {
  mesaPyh(4, { scores: [6, 2] });
  assert.equal(room.pyhRound.idx, 0); assert.deepEqual(H().duel, { idx: 0 });
  const ganador0 = mazo(); // el que tenía el turno (mano del duelo) se va al mazo: +1 al otro equipo
  assert.deepEqual(room.scores, [6, 2], 'el marcador no se mueve a mitad de ronda');
  assert.deepEqual(room.pyhRound.acc, ganador0 % 2 === 0 ? [0, 1] : [1, 0]);
  assert.equal(H().over, true);
  await siguiente(1);
  assert.deepEqual(H().duel, { idx: 1 });
  assert.deepEqual(room.scores, [6, 2]);
  mazo();
  assert.equal(room.scores[0] + room.scores[1], 6 + 2 + 2, 'terminada la ronda se suman los puntos de los dos duelos');
  assert.ok(room.log.some((l) => /^Punta y hacha: .* 1 — .* 1\. Suman/.test(l)) || room.log.some((l) => /^Punta y hacha: .* 2 — .* 0\. Suman|^Punta y hacha: .* 0 — .* 2\. Suman/.test(l)));
  const id = H().id; await nueva(id);
  assert.equal(H().duel, null, 'después de la ronda viene una mano normal');
});

test('punta y hacha: 3 contra 3 son 3 duelos (uno por pareja) y se suman los 3', async () => {
  mesaPyh(6, { scores: [5, 5] });
  for (let k = 0; k < 3; k++) { assert.equal(H().duel.idx, k); assert.equal(H().ring.length, 2); mazo(); if (k < 2) await siguiente(k + 1); }
  assert.equal(room.scores[0] + room.scores[1], 10 + 3);
});

test('punta y hacha: modo "diff" suma solo la diferencia al equipo que sumó más (y si empatan, nada)', async () => {
  mesaPyh(4, { scores: [5, 5], pyh: { score: 'diff' } });
  // el equipo 0 gana los dos duelos (+1 cada uno, el rival se va al mazo): diferencia 2 para el equipo 0
  const gana = (t) => { while (H().turn % 2 !== 1 - t) { const s = H().turn; A(s, 'play', { card: H().hands[s][0].id }); } mazo(); };
  gana(0); await siguiente(1); gana(0);
  assert.deepEqual(room.scores, [7, 5]);
  assert.ok(room.log.some((l) => /Diferencia: \+2 para/.test(l)));
  mesaPyh(4, { scores: [5, 5], pyh: { score: 'diff' } });
  gana(0); await siguiente(1); gana(1);
  assert.deepEqual(room.scores, [5, 5], 'empate: nadie suma');
  assert.ok(room.log.some((l) => /Empate: nadie suma/.test(l)));
  mesaPyh(6, { scores: [5, 5], pyh: { score: 'diff' } });
  gana(1); await siguiente(1); gana(1); await siguiente(2); gana(0);
  assert.deepEqual(room.scores, [5, 6]);
});

test('punta y hacha: la partida no se gana a mitad de la ronda: se define al aplicar los puntos', async () => {
  mesaPyh(4, { scores: [24, 0], target: 30 });
  // el equipo 0 gana cada duelo con vale cuatro (4 puntos): 24 + 4 = 28 < 30 a mitad de ronda y 24 + 8 = 32 al final
  H().truco.level = 3; H().truco.owner = 1; // vale cuatro aceptado por el equipo 1
  while (H().turn % 2 !== 1) { const s = H().turn; A(s, 'play', { card: H().hands[s][0].id }); }
  A(H().turn, 'mazo'); // se va al mazo el equipo 1: el equipo 0 suma 4 en el acumulador
  assert.deepEqual(room.pyhRound.acc, [4, 0]); assert.deepEqual(room.scores, [24, 0]); assert.equal(room.phase, 'playing');
  await siguiente(1);
  H().truco.level = 3; H().truco.owner = 1;
  while (H().turn % 2 !== 1) { const s = H().turn; A(s, 'play', { card: H().hands[s][0].id }); }
  A(H().turn, 'mazo');
  assert.deepEqual(room.scores, [32, 0]);
  assert.equal(room.phase, 'over'); assert.equal(room.winner, 0);
});

test('punta y hacha: un falta envido ganado a mitad de la ronda alcanzaría el objetivo, pero la partida se define recién al final', async () => {
  mesaPyh(4, { scores: [9, 9], target: 15, pyh: { to: 10 } });
  const [a, b] = H().ring;
  H().orig[a] = H().hands[a] = ['7espada', '6espada', '4copa'].map(C); H().orig[b] = H().hands[b] = ['5basto', '4oro', '12copa'].map(C);
  A(a, 'falta'); A(b, 'quiero'); // el falta vale 15 - 9 = 6 y lo gana el 33 de `a`
  assert.deepEqual(room.pyhRound.acc[a % 2], 6); assert.deepEqual(room.scores, [9, 9]); assert.equal(room.phase, 'playing');
  mazo(); await siguiente(1);
  assert.equal(room.phase, 'playing');
  mazo();
  assert.equal(room.phase, 'over'); assert.equal(room.winner, a % 2, 'al final 9 + 6 + lo que sume');
});

test('punta y hacha: el falta envido usa el objetivo real menos el puntaje más alto del marcador (no del acumulador)', () => {
  mesaPyh(4, { scores: [12, 8], target: 30 });
  A(H().turn, 'falta');
  assert.equal(S.internals.envidoValue(['falta']), 18);
  const cantor = H().envido.pending.by, resp = [0, 1, 2, 3].find((s) => options(s).includes('quiero'));
  assert.notEqual(cantor % 2, resp % 2);
  A(resp, 'noquiero'); // no quiero: 1 punto al acumulador
  assert.deepEqual(room.scores, [12, 8]); assert.equal(room.pyhRound.acc[cantor % 2], 1);
});

test('punta y hacha: reiniciar la mano en un duelo vuelve a repartir ese mismo duelo (cualquiera puede)', () => {
  mesaPyh(4, { scores: [5, 0] });
  const id = H().id;
  assert.equal(S.act('p3', { a: 'rehand' }), null, 'un jugador que mira también puede');
  assert.equal(H().duel.idx, 0); assert.notEqual(H().id, id); assert.equal(H().ring.length, 2);
  assert.equal(room.pyhRound.acc[0] + room.pyhRound.acc[1], 0);
  assert.equal(H().hands[2].length, 0);
});

test('punta y hacha: la view de los que miran no trae cartas (ni de los duelistas) y los duelistas no ven las del rival', () => {
  mesaPyh(4, { scores: [5, 0] });
  const [a, b] = [H().ring[0], H().ring[1]];
  const mias = (s) => H().hands[s].map((c) => c.id);
  const vm = S.view('p2'), vd = S.view('p' + a);
  assert.deepEqual(vm.hand, []); assert.deepEqual(vm.opts, []);
  const txt = JSON.stringify(vm);
  for (const id of [...mias(a), ...mias(b)]) assert.ok(!txt.includes(`"${id}"`), 'el espectador no ve ' + id);
  for (const id of mias(b)) assert.ok(!JSON.stringify(vd).includes(`"${id}"`), 'el duelista no ve la carta rival ' + id);
  assert.deepEqual(vd.players.map((p) => p.cards), [0, 1, 2, 3].map((s) => H().hands[s].length));
  assert.deepEqual(Object.keys(vm.duel).sort(), ['a', 'acc', 'b', 'from', 'idx', 'score', 'to', 'total']);
  assert.equal(vm.duel.total, 2); assert.equal(vm.duel.from, 5); assert.equal(vm.duel.to, 25); assert.equal(vm.duel.score, 'sum');
  assert.equal(vm.you, 2, 'los que miran siguen sentados (la UI no los manda al lobby)');
  assert.equal(vm.phase, 'playing');
  room.hand.over = true; mesa(4); assert.equal(S.view('p0').duel, null, 'fuera de punta y hacha es null');
});

test('punta y hacha: las cartas jugadas en el duelo las ven todos', () => {
  mesaPyh(4, { scores: [5, 0] });
  const s = H().turn, c = H().hands[s][0].id;
  A(s, 'play', { card: c });
  assert.ok(JSON.stringify(S.view('p3').cur).includes(c));
});

test('punta y hacha: voces — "Punta y hacha" al empezar la ronda y "Duelo N de M" en cada duelo, frases cortas', async () => {
  mesaPyh(4, { scores: [5, 0] });
  mazo(); await siguiente(1);
  const dichos = room.say.map((x) => x.t);
  assert.deepEqual(dichos, ['Punta y hacha', 'Duelo 1 de 2', 'Me voy al mazo', 'Duelo 2 de 2']);
  for (const t of dichos) { assert.ok(t.length <= 45); assert.ok(t.split(' ').length <= 8); }
  mesaPyh(6, { scores: [5, 0] });
  assert.deepEqual(room.say.map((x) => x.t), ['Punta y hacha', 'Duelo 1 de 3']);
});

test('punta y hacha: partida completa con bots 2 contra 2 y 3 contra 3 que termina sin trabarse', async () => {
  for (const n of [4, 6]) {
    room.players = Array.from({ length: n }, (_, i) => ({ id: 'b' + i, name: '🤖 B' + i, seat: i, team: i % 2, bot: true }));
    Object.assign(room, { phase: 'lobby', target: 15, scores: [0, 0], hand: null, log: [], winner: null, say: [], bet: 0, escrow: false });
    room.pyh = { on: true, from: 5, when: 'any', to: 10, score: n === 4 ? 'sum' : 'diff' };
    stop(); startGame(); S.broadcast();
    const vistos = new Set();
    await until(() => { if (room.hand) vistos.add(room.hand.duel ? 'D' : 'N'); return room.phase === 'over'; }, `partida de ${n} con bots`, 60000);
    assert.ok(Math.max(...room.scores) >= 15); assert.ok([0, 1].includes(room.winner));
    assert.ok(vistos.has('D') && vistos.has('N'), 'hubo duelos y manos normales: ' + [...vistos]);
    assert.ok(room.log.some((l) => /^Punta y hacha: /.test(l)), 'se resumió al menos una ronda');
  }
});

// ================================================================ MANO CORTADA
const bajas = ['4espada', '4copa', '4basto', '4oro', '5espada', '5copa', '5basto', '5oro', '6espada', '6copa', '6basto', '6oro', '7copa', '7basto', '10espada', '10copa', '10basto', '10oro'];

test('mano cortada: 1 de espadas gana la 1ª baza y el mismo equipo juega el 1 de basto en la 2ª: se corta y cobra (2, 4 y 6 jugadores)', () => {
  for (const n of [2, 4, 6]) {
    const hands = { 0: ['1espada', '1basto', '12oro'] };
    for (let s = 1; s < n; s++) hands[s] = bajas.slice((s - 1) * 3, s * 3);
    mesa(n, { hands });
    bazas({ 0: '1espada', ...Object.fromEntries(Array.from({ length: n - 1 }, (_, i) => [i + 1, hands[i + 1][0]])) });
    assert.equal(H().turn, 0); assert.equal(H().over, false);
    assert.equal(A(0, 'play', { card: '1basto' }), null);
    assert.equal(H().over, true, `n=${n}: la mano se cortó`);
    assert.deepEqual(room.scores, [1, 0]);
    assert.equal(H().tricks.length, 2); assert.equal(H().tricks[1].plays.length, 1, 'solo se jugó una carta en la 2ª baza'); assert.deepEqual(H().cur, []);
    assert.equal(H().tricks[1].w, 0);
    for (let s = 1; s < n; s++) assert.equal(H().hands[s].length, 2, 'los demás no tiraron en la 2ª');
    assert.ok(room.log.some((l) => /✂️ Mano cortada/.test(l)));
    assert.ok(room.log.some((l) => /Mano para .* \(\+1\)/.test(l)));
    same(options(1), []);
  }
});

test('mano cortada: si falta alguna carta de las que ganan (1 de espadas y 7 de espadas, sin el 1 de basto) no se corta', () => {
  mesa(2, { hands: { 0: ['1espada', '7espada', '12oro'], 1: ['4copa', '4basto', '4oro'] } });
  bazas({ 0: '1espada', 1: '4copa' });
  assert.equal(A(0, 'play', { card: '7espada' }), null);
  assert.equal(H().over, false); assert.equal(H().turn, 1, 'el rival sigue jugando (el 1 de basto "podría" existir)');
  assert.equal(H().cur.length, 1);
});

test('mano cortada: la primera baza con el 1 de espadas no corta (no decide la mano)', () => {
  for (const n of [2, 4]) {
    mesa(n, { hands: { 0: ['1espada', '4copa', '4oro'] } });
    assert.equal(A(0, 'play', { card: '1espada' }), null);
    assert.equal(H().over, false); assert.equal(H().turn, 1); assert.equal(H().cur.length, 1);
  }
});

test('mano cortada: parda en la 1ª baza (dos 4) y carta segura en la 2ª: se corta', () => {
  mesa(2, { hands: { 0: ['4copa', '1espada', '12oro'], 1: ['4basto', '4oro', '5oro'] } });
  bazas({ 0: '4copa', 1: '4basto' });
  assert.equal(H().tricks[0].w, 'P'); assert.equal(H().turn, 0);
  A(0, 'play', { card: '1espada' });
  assert.equal(H().over, true); assert.deepEqual(room.scores, [1, 0]);
  assert.equal(H().hands[1].length, 2);
});

test('mano cortada: baza 3 con ganadores [A, B] y carta segura de A: se corta', () => {
  mesa(4, { hands: { 0: ['3espada', '4copa', '12oro'], 1: ['4oro', '2oro', '5espada'], 2: ['5copa', '5oro', '1espada'], 3: ['6oro', '5basto', '6basto'] } });
  bazas({ 0: '3espada', 1: '4oro', 2: '5copa', 3: '6oro' }, { 0: '4copa', 1: '2oro', 2: '5oro', 3: '5basto' });
  assert.deepEqual(H().tricks.map((t) => t.w), [0, 1]); assert.equal(H().turn, 1);
  A(1, 'play', { card: '5espada' });
  assert.equal(H().over, false); assert.equal(A(2, 'play', { card: '1espada' }), null);
  assert.equal(H().over, true, 'el 1 de espadas del equipo A define la 3ª baza');
  assert.deepEqual(room.scores, [1, 0]); assert.equal(H().hands[3].length, 1, 'el asiento 3 no jugó la 3ª baza');
  assert.deepEqual(H().tricks.map((t) => t.w), [0, 1, 0]);
});

test('mano cortada: un empate de poder entre equipos distintos en la baza actual no corta', () => {
  // 6 jugadores: en la 1ª baza salen el 1 de espadas, el 1 de basto, los dos 7 fuertes y dos 3; en la 2ª los otros dos 3 de equipos distintos
  mesa(6, { hands: { 0: ['1espada', '3oro', '12oro'], 1: ['1basto', '3copa', '12copa'], 2: ['7espada', '4copa', '5copa'], 3: ['7oro', '4oro', '5oro'], 4: ['3espada', '4basto', '5basto'], 5: ['3basto', '4espada', '5espada'] } });
  bazas({ 0: '1espada', 1: '1basto', 2: '7espada', 3: '7oro', 4: '3espada', 5: '3basto' });
  assert.equal(H().turn, 0);
  A(0, 'play', { card: '3oro' });
  assert.equal(A(1, 'play', { card: '3copa' }), null);
  assert.equal(H().over, false); assert.equal(H().turn, 2, 'los 3 de equipos distintos empatan: sigue el juego');
  // el mismo poder pero del mismo equipo sí es seguro (ya se vieron las cartas más altas) y define la mano
  assert.equal(sureCut({ ring: [0, 1], mano: 0, tricks: [{ plays: [{ seat: 0, card: C('1espada') }], w: 0 }], cur: [{ seat: 0, card: C('1basto') }] }), 0);
});

test('mano cortada: con truco, retruco o vale cuatro aceptado se cobran los puntos del nivel', () => {
  for (const [calls, pts] of [[[], 1], [['truco'], 2], [['truco', 'retruco'], 3], [['truco', 'retruco', 'valecuatro'], 4]]) {
    mesa(2, { hands: { 0: ['1espada', '1basto', '12oro'], 1: ['4copa', '4basto', '4oro'] } });
    calls.forEach((c, i) => assert.equal(A(i % 2, c), null, c));
    if (calls.length) assert.equal(A(calls.length % 2, 'quiero'), null);
    bazas({ 0: '1espada', 1: '4copa' });
    A(0, 'play', { card: '1basto' });
    assert.equal(H().over, true, calls.join('+'));
    assert.deepEqual(room.scores, [pts, 0], calls.join('+') || 'sin canto');
  }
});

test('mano cortada: el envido ya jugado no cambia y la mano corta igual', () => {
  mesa(2, { hands: { 0: ['1espada', '1basto', '12oro'], 1: ['4copa', '4basto', '4oro'] } });
  A(0, 'envido'); A(1, 'noquiero'); assert.deepEqual(room.scores, [1, 0]);
  bazas({ 0: '1espada', 1: '4copa' }); A(0, 'play', { card: '1basto' });
  assert.deepEqual(room.scores, [2, 0]);
});

test('mano cortada: también dentro de un duelo de punta y hacha (se acumula, no toca el marcador)', async () => {
  mesaPyh(4, { scores: [5, 0], mano: 0 });
  const [a, b] = H().ring;
  H().hands[a] = ['1espada', '1basto', '12oro'].map(C); H().hands[b] = ['4copa', '4basto', '4oro'].map(C);
  bazas({ [a]: '1espada', [b]: '4copa' }); A(a, 'play', { card: '1basto' });
  assert.equal(H().over, true);
  assert.deepEqual(room.scores, [5, 0]);
  assert.equal(room.pyhRound.acc[a % 2], 1);
  await siguiente(1);
});

test('mano cortada: la view no agrega información oculta (las cartas que no se jugaron siguen sin verse)', () => {
  mesa(4, { hands: { 0: ['1espada', '1basto', '12oro'], 1: ['4copa', '4basto', '4oro'], 2: ['5copa', '5basto', '5oro'], 3: ['6copa', '6basto', '6oro'] } });
  bazas({ 0: '1espada', 1: '4copa', 2: '5copa', 3: '6copa' }); A(0, 'play', { card: '1basto' });
  assert.equal(H().over, true);
  const v = JSON.stringify(S.view('p3'));
  for (const c of ['4basto', '4oro', '5basto', '5oro', '12oro']) assert.ok(!v.includes(`"${c}"`), 'no se filtra ' + c);
  assert.ok(v.includes('"6basto"') && v.includes('"6oro"'), 'cada uno ve las suyas');
});

test('mano cortada: los bots no se traban (el que esperaba jugar en esa baza no queda esperando)', async () => {
  mesa(2, { hands: { 0: ['1espada', '1basto', '12oro'], 1: ['4copa', '4basto', '4oro'] }, bots: [1] });
  bazas({ 0: '1espada', 1: '4copa' }); A(0, 'play', { card: '1basto' });
  const id = H().id; S.broadcast();
  assert.equal(H().over, true);
  await nueva(id);
  await until(() => { const h = room.hand; return h.tricks.length > 0 || h.cur.length > 0 || h.over || h.truco.pending || h.envido.pending; }, 'el bot actúa en la mano siguiente (juega o canta)', 10000);
  room.phase = 'lobby';
});

test('mano cortada: handWinner con el ganador de la baza actual decide la mano solo cuando corresponde (tabla)', () => {
  const T = (r, t, mano = 0) => handWinner([...r, t], mano);
  assert.equal(T([], 0), null); assert.equal(T([0], 0), 0); assert.equal(T([1], 0), null); assert.equal(T(['P'], 1), 1);
  assert.equal(T([0, 1], 0), 0); assert.equal(T([0, 1], 1), 1);
  assert.ok(power(C('1espada')) > power(C('1basto')));
});
