// Reglas del truco: jerarquía, parda, envido, cadena de truco, mazo, apuestas (escrow) y permisos del lobby.
// Parte 1: lógica pura y flujo de mano en el mismo proceso (games/truco.js exporta las reglas puras y, en `internals`, la sala).
// Parte 2: integración contra `node server.js` como proceso hijo (rutas /g/truco/*, lobby, permisos, escrow, premio).
process.env.BOT_SPEED = '0.001'; // las demoras (reparto de la mano siguiente, bots) se reducen al mínimo
const test = require('node:test');
const assert = require('node:assert/strict');
const { inProcessDb, startServer, until, sleep } = require('./helpers');

const db = inProcessDb('truco-unit');
const factory = require('../games/truco');
const S = factory(db);
const { power, envidoPts, handWinner, envidoRaises } = factory;
const { room, envidoValue, options, deal, seatAct: act } = S.internals;

const C = (id) => { const m = /^(\d+)(espada|basto|oro|copa)$/.exec(id); return { n: +m[1], s: m[2], id }; };
const H = () => room.hand;
const A = (seat, a, extra = {}) => act(seat, { a, ...extra });
const has = (seat, ...names) => names.every((x) => options(seat).includes(x));
const hasNot = (seat, ...names) => names.every((x) => !options(seat).includes(x));
const same = (arr, exp) => assert.deepEqual([...arr].sort(), [...exp].sort());

// Arma una mesa de n jugadores (equipos alternados: asiento % 2) con manos fijas por asiento.
function mesa(n, { target = 30, mano = 0, hands = {}, scores = [0, 0] } = {}) {
  room.players = Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'J' + i, seat: i, team: i % 2 }));
  Object.assign(room, { bet: 0, escrow: false, hostId: 'p0', phase: 'playing', target, scores: scores.slice(), mano, winner: null, log: [] });
  deal();
  for (const [seat, ids] of Object.entries(hands)) { H().hands[seat] = ids.map(C); H().orig[seat] = ids.map(C); }
  return H();
}
// Juega cartas (la primera de cada mano) hasta que le toque a `seat`: sirve para llegar al turno de un "pie" sin tocar los tantos (usan las cartas originales).
function jugarHasta(seat) {
  while (H().turn !== seat) { const s = H().turn; assert.equal(A(s, 'play', { card: H().hands[s][0].id }), null); }
}
// Juega bazas completas: cada elemento es { asiento: 'carta' }; respeta el orden de turnos del servidor.
function bazas(...pares) {
  for (const par of pares) {
    const h = H();
    const n = room.players.length;
    for (let i = 0; i < n; i++) {
      const seat = h.turn;
      assert.equal(A(seat, 'play', { card: par[seat] }), null, `asiento ${seat} juega ${par[seat]}`);
    }
  }
}

// ---------------------------------------------------------------- jerarquía de cartas
test('truco: las 14 posiciones de la jerarquía del manual son estrictamente decrecientes y respetan los empates', () => {
  const grupos = [
    ['1espada'], ['1basto'], ['7espada'], ['7oro'],
    ['3espada', '3basto', '3oro', '3copa'], ['2espada', '2basto', '2oro', '2copa'],
    ['1oro', '1copa'], ['12espada', '12basto', '12oro', '12copa'], ['11espada', '11basto', '11oro', '11copa'],
    ['10espada', '10basto', '10oro', '10copa'], ['7copa', '7basto'],
    ['6espada', '6basto', '6oro', '6copa'], ['5espada', '5basto', '5oro', '5copa'], ['4espada', '4basto', '4oro', '4copa'],
  ];
  assert.equal(grupos.length, 14);
  assert.equal(grupos.flat().length, 40, 'las 40 cartas aparecen una sola vez');
  grupos.forEach((g, i) => {
    const p = power(C(g[0]));
    for (const id of g) assert.equal(power(C(id)), p, `${id} empata con ${g[0]}`);
    if (i > 0) assert.ok(power(C(grupos[i - 1][0])) > p, `${grupos[i - 1][0]} gana a ${g[0]}`);
  });
});

// ---------------------------------------------------------------- tanto del envido
test('truco: tantos de envido (dos del mismo palo = 20 + suma; sin pareja = la carta más alta; las figuras valen 0)', () => {
  const casos = [
    [['7espada', '6espada', '1basto'], 33], [['7espada', '5espada', '4espada'], 32], [['12oro', '11oro', '10oro'], 20],
    [['12oro', '7oro', '1copa'], 27], [['7espada', '6basto', '5oro'], 7], [['12espada', '11basto', '10oro'], 0],
    [['1espada', '1basto', '1oro'], 1], [['12espada', '5espada', '4basto'], 25], [['1oro', '2oro', '3oro'], 25],
    [['4copa', '5basto', '12oro'], 5], [['7basto', '6copa', '6basto'], 33],
  ];
  for (const [mano, pts] of casos) assert.equal(envidoPts(mano.map(C)), pts, mano.join(' '));
});

test('truco: tanto de envido de las 9880 manos posibles coincide con una cuenta independiente', () => {
  const mazo = [];
  for (const s of ['espada', 'basto', 'oro', 'copa']) for (const n of [1, 2, 3, 4, 5, 6, 7, 10, 11, 12]) mazo.push(C(n + s));
  const v = (c) => (c.n >= 10 ? 0 : c.n);
  let n = 0, max = 0;
  for (let i = 0; i < 40; i++) for (let j = i + 1; j < 40; j++) for (let k = j + 1; k < 40; k++) {
    const mano = [mazo[i], mazo[j], mazo[k]];
    let esperado = Math.max(...mano.map(v));
    for (const [a, b] of [[0, 1], [0, 2], [1, 2]]) if (mano[a].s === mano[b].s) esperado = Math.max(esperado, 20 + v(mano[a]) + v(mano[b]));
    assert.equal(envidoPts(mano), esperado, mano.map((c) => c.id).join(' '));
    max = Math.max(max, esperado); n++;
  }
  assert.equal(n, 9880);
  assert.equal(max, 33, 'el máximo posible es 33 (7 y 6 del mismo palo)');
});

// ---------------------------------------------------------------- parda
test('truco: quién gana la mano según las bazas, con todas las combinaciones de parda', () => {
  const P = 'P';
  const tabla = [
    // [bazas, mano, ganador]  (null = todavía no se define)
    [[0], 0, null], [[1], 0, null], [[P], 0, null],
    [[0, 0], 0, 0], [[1, 1], 0, 1], [[0, 1], 0, null], [[1, 0], 0, null],
    [[0, P], 0, 0], [[1, P], 0, 1], // ganaste la primera y la segunda es parda: ganás
    [[P, 0], 0, 0], [[P, 1], 0, 1], // primera parda: decide la segunda
    [[P, P], 0, null],
    [[0, 1, 0], 0, 0], [[0, 1, 1], 0, 1], [[1, 0, 0], 0, 0], [[1, 0, 1], 0, 1],
    [[0, 1, P], 0, 0], [[1, 0, P], 0, 1], // una cada uno y tercera parda: gana quien ganó la primera
    [[P, P, 0], 0, 0], [[P, P, 1], 0, 1], // pardas dos veces: decide la tercera
    [[P, P, P], 0, 0], [[P, P, P], 1, 1], // todas pardas: gana el equipo del mano
  ];
  for (const [r, mano, esperado] of tabla) assert.equal(handWinner(r, mano), esperado, `${JSON.stringify(r)} mano del equipo ${mano}`);
});

// ---------------------------------------------------------------- bazas jugadas de verdad
test('truco: gana la baza la carta más alta y esa persona abre la siguiente', () => {
  mesa(2, { hands: { 0: ['4copa', '5copa', '6copa'], 1: ['3espada', '1espada', '7oro'] } });
  assert.equal(A(0, 'play', { card: '4copa' }), null);
  assert.equal(H().turn, 1);
  assert.equal(A(1, 'play', { card: '3espada' }), null);
  assert.equal(H().tricks[0].w, 1);
  assert.equal(H().turn, 1, 'abre la siguiente quien ganó la baza');
});

test('truco: en una baza parda abre el mano', () => {
  mesa(2, { mano: 0, hands: { 0: ['3espada', '4copa', '5copa'], 1: ['3basto', '1espada', '7oro'] } });
  bazas({ 0: '3espada', 1: '3basto' });
  assert.equal(H().tricks[0].w, 'P');
  assert.equal(H().turn, 0);
});

test('truco: parda en la primera y gana la segunda quien la gane (la mano termina en 2 bazas)', () => {
  mesa(2, { hands: { 0: ['3espada', '4copa', '5copa'], 1: ['3basto', '1espada', '7oro'] } });
  bazas({ 0: '3espada', 1: '3basto' }, { 0: '4copa', 1: '1espada' });
  assert.equal(H().over, true);
  assert.equal(H().tricks.length, 2);
  assert.deepEqual(room.scores, [0, 1]);
});

test('truco: si ganaste la primera y la segunda es parda, ganás la mano', () => {
  mesa(2, { hands: { 0: ['1espada', '3espada', '5copa'], 1: ['4copa', '3basto', '7oro'] } });
  bazas({ 0: '1espada', 1: '4copa' }, { 0: '3espada', 1: '3basto' });
  assert.equal(H().over, true);
  assert.deepEqual(room.scores, [1, 0]);
});

test('truco: primera y segunda pardas, decide la tercera', () => {
  mesa(2, { hands: { 0: ['3espada', '2espada', '4copa'], 1: ['3basto', '2basto', '1espada'] } });
  bazas({ 0: '3espada', 1: '3basto' }, { 0: '2espada', 1: '2basto' });
  assert.equal(H().over, false);
  bazas({ 0: '4copa', 1: '1espada' });
  assert.equal(H().over, true);
  assert.deepEqual(room.scores, [0, 1]);
});

test('truco: si todas las bazas son pardas gana el equipo del mano (sea cual sea)', () => {
  for (const mano of [0, 1]) {
    mesa(2, { mano, hands: { 0: ['3espada', '2espada', '4copa'], 1: ['3basto', '2basto', '4basto'] } });
    bazas({ 0: '3espada', 1: '3basto' }, { 0: '2espada', 1: '2basto' }, { 0: '4copa', 1: '4basto' });
    assert.equal(H().over, true);
    assert.deepEqual(room.scores, mano === 0 ? [1, 0] : [0, 1], `mano ${mano}`);
  }
});

test('truco: una baza cada uno y la tercera parda, gana quien ganó la primera', () => {
  mesa(2, { hands: { 0: ['1espada', '4copa', '4oro'], 1: ['4basto', '1basto', '4copa'] } });
  bazas({ 0: '1espada', 1: '4basto' }, { 0: '4copa', 1: '1basto' }, { 0: '4oro', 1: '4copa' });
  assert.equal(H().over, true);
  assert.deepEqual(room.scores, [1, 0]);
});

test('truco: en 2 contra 2 la baza es del equipo de la carta más alta, y es parda si esa carta empata entre rivales', () => {
  // asientos 0 y 2 son equipo 0; 1 y 3 equipo 1. La carta más alta de cada equipo empata => parda.
  mesa(4, { hands: { 0: ['3espada', '4copa', '5copa'], 1: ['3basto', '4basto', '5basto'], 2: ['6copa', '6oro', '6basto'], 3: ['5oro', '4oro', '10oro'] } });
  bazas({ 0: '3espada', 1: '3basto', 2: '6copa', 3: '5oro' });
  assert.equal(H().tricks[0].w, 'P');
  mesa(4, { hands: { 0: ['3espada', '4copa', '5copa'], 1: ['4basto', '4oro', '5basto'], 2: ['1espada', '6oro', '6basto'], 3: ['5oro', '4oro', '10oro'] } });
  bazas({ 0: '3espada', 1: '4basto', 2: '1espada', 3: '5oro' });
  assert.equal(H().tricks[0].w, 0, 'el compañero con la carta más alta gana para el equipo');
  assert.equal(H().turn, 2, 'abre quien tiró la carta ganadora');
});

// ---------------------------------------------------------------- reparto
test('truco: baraja de 40 cartas sin 8, 9 ni comodines; 3 cartas por jugador y ninguna repetida (hasta 6 jugadores)', () => {
  for (let k = 0; k < 150; k++) {
    mesa(6);
    const todas = H().hands.flat();
    assert.equal(todas.length, 18);
    assert.equal(new Set(todas.map((c) => c.id)).size, 18);
    for (const c of todas) { assert.ok([1, 2, 3, 4, 5, 6, 7, 10, 11, 12].includes(c.n), c.id); assert.ok(['espada', 'basto', 'oro', 'copa'].includes(c.s)); }
    for (const hand of H().hands) assert.equal(hand.length, 3);
  }
});

test('truco: el mano rota en cada mano y la mano siguiente se reparte sola', async () => {
  mesa(2, { mano: 0 });
  assert.equal(H().turn, 0);
  A(0, 'mazo');
  assert.equal(H().over, true);
  await until(() => room.hand.over === false, 'mano nueva');
  assert.equal(room.mano, 1);
  assert.equal(H().turn, 1, 'abre el nuevo mano');
});

// ---------------------------------------------------------------- permisos de turno
test('truco: no se puede jugar ni cantar fuera de turno', () => {
  mesa(2, { hands: { 0: ['4copa', '5copa', '6copa'], 1: ['3espada', '1espada', '7oro'] } });
  assert.equal(A(1, 'play', { card: '3espada' }), 'Acción no permitida ahora');
  assert.equal(A(1, 'truco'), 'Acción no permitida ahora');
  assert.equal(A(1, 'envido'), 'Acción no permitida ahora');
  assert.equal(A(1, 'mazo'), 'Acción no permitida ahora');
  assert.equal(A(0, 'play', { card: '3espada' }), 'Carta inválida', 'una carta que no es tuya');
});

test('truco: la flor no existe (no hay acción para cantarla)', () => {
  mesa(2);
  assert.equal(A(0, 'flor'), 'Acción no permitida ahora');
  assert.equal(A(0, 'contraflor'), 'Acción no permitida ahora');
});

// ---------------------------------------------------------------- truco / retruco / vale cuatro
test('truco: sin canto la mano vale 1 punto', () => {
  mesa(2, { hands: { 0: ['1espada', '3copa', '7espada'], 1: ['4copa', '4basto', '4oro'] } });
  bazas({ 0: '1espada', 1: '4copa' }, { 0: '3copa', 1: '4basto' });
  assert.deepEqual(room.scores, [1, 0]);
});

test('truco: truco vale 2, retruco 3 y vale cuatro 4 al ganar la mano', () => {
  for (const [calls, pts] of [[['truco'], 2], [['truco', 'retruco'], 3], [['truco', 'retruco', 'valecuatro'], 4]]) {
    mesa(2, { hands: { 0: ['1espada', '3copa', '7espada'], 1: ['4copa', '4basto', '4oro'] } });
    calls.forEach((c, i) => assert.equal(A(i % 2, c), null, c)); // cada canto sube al anterior
    assert.equal(A(calls.length % 2, 'quiero'), null);
    bazas({ 0: '1espada', 1: '4copa' }, { 0: '3copa', 1: '4basto' });
    assert.deepEqual(room.scores, [pts, 0], calls.join('+'));
  }
});

test('truco: la cadena truco → retruco → vale cuatro la sube solo quien dijo quiero', () => {
  mesa(2, { hands: { 0: ['4copa', '5copa', '6copa'], 1: ['1espada', '3espada', '7espada'] } });
  A(0, 'truco');
  same(options(0), []); // el que cantó espera
  same(options(1), ['quiero', 'noquiero', 'retruco', 'envido', 'real', 'falta']);
  A(1, 'quiero');
  hasNot(0, 'truco', 'retruco', 'valecuatro');
  assert.ok(has(0, 'play', 'mazo'));
  assert.equal(A(0, 'retruco'), 'Acción no permitida ahora', 'no puede subir quien cantó');
  A(0, 'play', { card: '4copa' });
  assert.ok(has(1, 'retruco'), 'ahora sí puede subir quien aceptó');
  hasNot(1, 'truco', 'valecuatro');
  A(1, 'retruco');
  same(options(1), []);
  same(options(0), ['quiero', 'noquiero', 'valecuatro']);
  A(0, 'quiero');
  hasNot(0, 'valecuatro', 'retruco');
  assert.ok(has(1, 'play'));
  assert.equal(A(1, 'retruco'), 'Acción no permitida ahora', 'ya cantó él');
  A(1, 'play', { card: '1espada' }); // gana la baza y vuelve a abrir
  A(1, 'play', { card: '3espada' });
  assert.equal(H().turn, 0);
  assert.ok(has(0, 'valecuatro'), 'solo sube quien dijo quiero al retruco');
  hasNot(1, 'valecuatro');
  A(0, 'valecuatro');
  same(options(1), ['quiero', 'noquiero']);
  A(1, 'quiero');
  for (const s of [0, 1]) hasNot(s, 'truco', 'retruco', 'valecuatro');
});

test('truco: se puede subir el canto de inmediato sin esperar el turno', () => {
  mesa(2);
  A(0, 'truco');
  assert.equal(H().turn, 0);
  assert.equal(A(1, 'retruco'), null);
  assert.equal(A(0, 'valecuatro'), null);
  same(options(1), ['quiero', 'noquiero']);
});

test('truco: no quiero da al que cantó el valor anterior (1 por un truco, 2 por retruco, 3 por vale cuatro)', () => {
  const calls = ['truco', 'retruco', 'valecuatro'];
  for (let L = 1; L <= 3; L++) {
    mesa(2);
    let ultimo = 0;
    for (let k = 0; k < L; k++) { ultimo = k % 2; assert.equal(A(ultimo, calls[k]), null); }
    assert.equal(A(1 - ultimo, 'noquiero'), null);
    const esperado = [0, 0]; esperado[ultimo] = L;
    assert.deepEqual(room.scores, esperado, 'canto ' + calls[L - 1]);
    assert.equal(H().over, true);
  }
});

test('truco: en 2 contra 2 el compañero no responde ni sube un canto propio, pero sí cualquiera del rival', () => {
  mesa(4);
  A(0, 'truco');
  same(options(2), []); // compañero del que cantó
  same(options(0), []);
  for (const s of [1, 3]) assert.ok(has(s, 'quiero', 'noquiero', 'retruco'));
  A(3, 'quiero');
  assert.equal(H().truco.level, 1);
});

// ---------------------------------------------------------------- irse al mazo
test('truco: irse al mazo da al rival los puntos en juego (1 sin truco; 2, 3 o 4 según el truco aceptado)', () => {
  for (const [calls, pts] of [[[], 1], [['truco'], 2], [['truco', 'retruco'], 3], [['truco', 'retruco', 'valecuatro'], 4]]) {
    mesa(2);
    calls.forEach((c, i) => A(i % 2, c));
    if (calls.length) A(calls.length % 2, 'quiero');
    const yo = H().turn;
    assert.ok(has(yo, 'mazo'));
    A(yo, 'mazo');
    const esperado = [0, 0]; esperado[1 - yo] = pts;
    assert.deepEqual(room.scores, esperado, calls.join('+') || 'sin canto');
  }
});

test('truco: con un canto sin responder no se puede ir al mazo ni jugar carta', () => {
  mesa(2);
  A(0, 'truco');
  hasNot(0, 'mazo', 'play');
  hasNot(1, 'mazo', 'play');
});

// ---------------------------------------------------------------- envido: subidas
test('truco: subidas permitidas del envido (envido hasta 2 veces, real solo sube a falta, falta no se sube)', () => {
  same(envidoRaises(['envido']), ['envido', 'real', 'falta']);
  same(envidoRaises(['envido', 'envido']), ['real', 'falta']);
  same(envidoRaises(['real']), ['falta']);
  same(envidoRaises(['envido', 'real']), ['falta']);
  same(envidoRaises(['envido', 'envido', 'real']), ['falta']);
  same(envidoRaises(['falta']), []);
  same(envidoRaises(['envido', 'falta']), []);
  same(envidoRaises(['real', 'falta']), []);
});

test('truco: las subidas del envido se ofrecen solo al equipo que recibe el canto', () => {
  mesa(2);
  A(0, 'envido');
  same(options(0), []);
  same(options(1), ['quiero', 'noquiero', 'envido', 'real', 'falta']);
  A(1, 'envido');
  same(options(1), []);
  same(options(0), ['quiero', 'noquiero', 'real', 'falta']);
  A(0, 'real');
  same(options(1), ['quiero', 'noquiero', 'falta']);
  A(1, 'falta');
  same(options(0), ['quiero', 'noquiero']);
});

test('truco: valor del envido: 2, 3, falta; las subidas se suman; falta envido = lo que le falta al que va ganando (mínimo 1)', () => {
  room.target = 30; room.scores = [0, 0];
  assert.equal(envidoValue(['envido']), 2);
  assert.equal(envidoValue(['real']), 3);
  assert.equal(envidoValue(['envido', 'envido']), 4);
  assert.equal(envidoValue(['envido', 'real']), 5);
  assert.equal(envidoValue(['envido', 'envido', 'real']), 7);
  assert.equal(envidoValue(['falta']), 30);
  room.scores = [10, 4];
  assert.equal(envidoValue(['falta']), 20, 'le faltan 20 al que va ganando (10)');
  assert.equal(envidoValue(['envido', 'falta']), 20, 'la falta reemplaza lo anterior');
  room.target = 15; room.scores = [3, 14];
  assert.equal(envidoValue(['falta']), 1);
  room.scores = [0, 0]; room.target = 30;
});

test('truco: falta envido aceptada paga los puntos que le faltan al que va ganando', () => {
  mesa(2, { target: 30, scores: [12, 20], hands: { 0: ['7espada', '6espada', '4copa'], 1: ['12copa', '11oro', '4basto'] } });
  A(0, 'falta'); A(1, 'quiero');
  assert.deepEqual(room.scores, [12 + 10, 20], 'faltan 10 al que va ganando (20)');
});

// ---------------------------------------------------------------- envido: resolver
test('truco: envido quiero lo gana el mejor tanto y suma lo cantado', () => {
  const manos = { 0: ['7espada', '6espada', '4copa'], 1: ['12copa', '11oro', '4basto'] }; // 33 vs 4
  for (const [calls, pts] of [[['envido'], 2], [['real'], 3], [['envido', 'envido'], 4], [['envido', 'real'], 5]]) {
    mesa(2, { hands: manos });
    calls.forEach((c, i) => A(i % 2, c));
    const resp = (calls.length) % 2;
    assert.equal(A(resp, 'quiero'), null);
    assert.deepEqual(room.scores, [pts, 0], calls.join('+'));
  }
  mesa(2, { hands: { 0: manos[1], 1: manos[0] } });
  A(0, 'envido'); A(1, 'quiero');
  assert.deepEqual(room.scores, [0, 2], 'gana el rival con mejor tanto');
});

test('truco: envido no quiero: 1 punto si fue un solo canto; con subidas, el valor de lo anterior', () => {
  const casos = [
    [['envido'], 1], [['real'], 1], [['falta'], 1],
    [['envido', 'envido'], 2], [['envido', 'real'], 2], [['envido', 'falta'], 2],
    [['envido', 'envido', 'real'], 4], [['real', 'falta'], 3], [['envido', 'real', 'falta'], 5],
  ];
  for (const [calls, pts] of casos) {
    mesa(2);
    calls.forEach((c, i) => assert.equal(A(i % 2, c), null, calls.join('+')));
    const ultimo = (calls.length - 1) % 2;
    A(1 - ultimo, 'noquiero');
    const esperado = [0, 0]; esperado[ultimo] = pts;
    assert.deepEqual(room.scores, esperado, calls.join('+'));
  }
});

test('truco: si empatan los tantos gana el primero en orden de juego a partir del mano', () => {
  const iguales = { 0: ['5oro', '2oro', '12copa'], 1: ['5copa', '2copa', '12oro'] }; // 27 y 27
  mesa(2, { mano: 0, hands: iguales });
  A(0, 'envido'); A(1, 'quiero');
  assert.deepEqual(room.scores, [2, 0], 'mano = asiento 0');
  mesa(2, { mano: 1, hands: iguales });
  A(1, 'envido'); A(0, 'quiero');
  assert.deepEqual(room.scores, [0, 2], 'mano = asiento 1');
  // 2 contra 2, mano = asiento 1: orden 1, 2, 3, 0 (los pies, que cantan y responden, son 3 y 0). Los asientos 1 y 2 empatan en 27.
  const h = { 0: ['4copa', '5basto', '6oro'], 1: ['5oro', '2oro', '12copa'], 2: ['5copa', '2copa', '12oro'], 3: ['4basto', '5oro', '12basto'] };
  mesa(4, { mano: 1, hands: h });
  jugarHasta(3); A(3, 'envido'); A(0, 'quiero');
  assert.deepEqual(room.scores, [0, 2], 'asiento 1 (equipo 1) antes que asiento 2 (equipo 0)');
  mesa(4, { mano: 2, hands: h });
  jugarHasta(0); A(0, 'envido'); A(1, 'quiero');
  assert.deepEqual(room.scores, [2, 0], 'asiento 2 (equipo 0) es el mano y desempata');
});

test('truco: cuenta el mejor tanto individual del equipo (2 contra 2)', () => {
  mesa(4, { hands: { 0: ['4copa', '5basto', '6oro'], 1: ['7espada', '6espada', '4copa'], 2: ['12copa', '11basto', '4oro'], 3: ['4basto', '5espada', '12basto'] } });
  jugarHasta(2); A(2, 'envido'); A(3, 'quiero'); // pies: 2 (equipo 0) y 3 (equipo 1); el 33 es del asiento 1, que no canta
  assert.deepEqual(room.scores, [0, 2], 'el 33 del asiento 1 le gana al resto');
});

test('truco: el tanto se cuenta con las cartas originales aunque ya las hayas tirado', () => {
  mesa(2, { hands: { 0: ['7espada', '6espada', '4copa'], 1: ['5basto', '4oro', '12copa'] } });
  A(0, 'play', { card: '7espada' });
  A(1, 'envido');
  A(0, 'quiero');
  assert.deepEqual(room.scores, [2, 0], '33 con el 7 de espada que ya jugó');
});

test('truco: el envido se puede cantar una sola vez por mano', () => {
  mesa(2);
  A(0, 'envido'); A(1, 'quiero');
  hasNot(0, 'envido', 'real', 'falta');
  hasNot(1, 'envido', 'real', 'falta');
  assert.equal(A(0, 'envido'), 'Acción no permitida ahora');
});

test('truco: el envido se canta en la primera baza, hasta que todos tiraron su primera carta', () => {
  mesa(2);
  A(0, 'play', { card: H().hands[0][0].id });
  assert.ok(has(1, 'envido', 'real', 'falta'), 'todavía falta la carta del segundo');
  A(1, 'play', { card: H().hands[1][0].id });
  assert.equal(H().tricks.length >= 1, true);
  if (!H().over) { const t = H().turn; hasNot(t, 'envido', 'real', 'falta'); assert.equal(A(t, 'envido'), 'Acción no permitida ahora'); }
});

test('truco: con el truco ya aceptado no se puede cantar envido (aunque sea la primera baza)', () => {
  mesa(2);
  A(0, 'truco'); A(1, 'quiero');
  hasNot(0, 'envido', 'real', 'falta');
  A(0, 'play', { card: H().hands[0][0].id });
  hasNot(1, 'envido', 'real', 'falta');
});

test('truco: el envido "va primero": solo contra el primer truco (no contra retruco ni vale cuatro)', () => {
  mesa(2, { hands: { 0: ['7espada', '6espada', '4copa'], 1: ['12copa', '11oro', '4basto'] } });
  A(0, 'truco');
  assert.ok(has(1, 'envido', 'real', 'falta'));
  A(1, 'envido');
  same(options(1), []);
  assert.ok(has(0, 'quiero', 'noquiero'));
  A(0, 'quiero');
  assert.deepEqual(room.scores, [2, 0], 'se resolvió el envido primero');
  assert.equal(H().over, false);
  same(options(1), ['quiero', 'noquiero', 'retruco']);
  same(options(0), []);
  A(1, 'quiero');
  assert.equal(H().truco.level, 1);
  // contra retruco ya no
  mesa(2);
  A(0, 'truco'); A(1, 'retruco');
  hasNot(0, 'envido', 'real', 'falta');
  A(0, 'valecuatro');
  hasNot(1, 'envido', 'real', 'falta');
});

test('truco: tras cantar envido contra el truco y responder, el truco sigue pendiente de respuesta', () => {
  mesa(2);
  A(0, 'truco'); A(1, 'envido'); A(0, 'noquiero');
  assert.deepEqual(room.scores, [0, 1]);
  assert.ok(has(1, 'quiero', 'noquiero'));
});

test('truco: envido no se puede cantar contra truco si ya se jugó la primera baza', () => {
  mesa(2, { hands: { 0: ['1espada', '4copa', '5copa'], 1: ['4basto', '1basto', '5basto'] } });
  bazas({ 0: '1espada', 1: '4basto' });
  A(0, 'truco');
  hasNot(1, 'envido', 'real', 'falta');
});

// ---------------------------------------------------------------- fin de la partida
test('truco: gana la partida el primer equipo que llega al objetivo; si pasa del límite también gana', () => {
  mesa(2, { target: 15, scores: [3, 14] });
  A(0, 'truco'); A(1, 'retruco'); A(0, 'valecuatro'); A(1, 'quiero');
  A(0, 'mazo'); // el equipo 1 suma 4 y se pasa del objetivo
  assert.equal(room.phase, 'over');
  assert.equal(room.winner, 1);
  assert.deepEqual(room.scores, [3, 18]);
  for (const s of [0, 1]) same(options(s), []);
});

test('truco: la partida termina por envido y se puede pasar del objetivo sin "malas"', () => {
  mesa(2, { target: 15, scores: [14, 0], hands: { 0: ['7espada', '6espada', '4copa'], 1: ['12copa', '11oro', '4basto'] } });
  A(0, 'real'); A(1, 'quiero');
  assert.deepEqual(room.scores, [17, 0]);
  assert.equal(room.phase, 'over');
  assert.equal(room.winner, 0);
  assert.equal(H().over, true);
});

// ---------------------------------------------------------------- vista: cartas ocultas
test('truco: cada jugador solo ve sus cartas (las del rival nunca viajan)', () => {
  mesa(2, { hands: { 0: ['7espada', '6espada', '4copa'], 1: ['12copa', '11oro', '4basto'] } });
  const v0 = JSON.stringify(S.view('p0')), v1 = JSON.stringify(S.view('p1')), vx = JSON.stringify(S.view('nadie'));
  for (const id of ['12copa', '11oro', '4basto']) assert.ok(!v0.includes(id), 'p0 no ve ' + id);
  for (const id of ['7espada', '6espada', '4copa']) assert.ok(!v1.includes(id), 'p1 no ve ' + id);
  assert.ok(v0.includes('7espada'));
  assert.deepEqual(S.view('nadie').hand, []);
  for (const id of ['12copa', '7espada']) assert.ok(!vx.includes(id), 'un espectador no ve cartas');
});

// ---------------------------------------------------------------- premios (settle) en el mismo proceso
test('truco: con apuesta cada humano del equipo ganador cobra el doble; el perdedor no recibe nada', () => {
  const a = db.login('PremA', '1234').user, b = db.login('PremB', '1234').user;
  mesa(2);
  room.players[0].id = a.token; room.players[1].id = b.token;
  room.bet = 100; room.escrow = true;
  db.credit(a, -100, 'test'); db.credit(b, -100, 'test');
  const antes = [a.balance, b.balance];
  room.scores = [14, 0]; room.target = 15; H().turn = 1;
  assert.equal(A(1, 'mazo'), null); // el asiento 1 se va al mazo: el equipo 0 llega a 15
  assert.equal(room.phase, 'over');
  assert.equal(room.winner, 0);
  assert.equal(a.balance, antes[0] + 200);
  assert.equal(b.balance, antes[1]);
  assert.equal(room.escrow, false);
});

test('truco: contra bots se gana o se pierde 1 vez la apuesta (los bots son la casa)', () => {
  const a = db.login('PremC', '1234').user;
  for (const ganaHumano of [true, false]) {
    mesa(2);
    room.players[0].id = a.token; room.players[1].bot = true; room.players[1].id = 'bot-x';
    room.bet = 100; room.escrow = true; room.target = 15;
    db.credit(a, -100, 'test');
    const antes = a.balance;
    if (ganaHumano) { room.scores = [14, 0]; H().turn = 1; A(1, 'mazo'); } // el bot se va al mazo
    else { room.scores = [0, 14]; A(0, 'mazo'); } // el humano se va al mazo
    assert.equal(room.phase, 'over');
    assert.equal(a.balance, antes + (ganaHumano ? 200 : 0), ganaHumano ? 'ganó: +2x lo puesto (neto +1x)' : 'perdió lo puesto');
  }
});

test('truco: si ganan los bots no se paga nada y se queda la casa', () => {
  const a = db.login('PremD', '1234').user;
  mesa(2);
  room.players[0].id = a.token; room.players[1].bot = true; room.players[1].id = 'bot-y';
  room.bet = 50; room.escrow = true; room.target = 15; room.scores = [0, 14];
  db.credit(a, -50, 'test');
  const antes = a.balance;
  A(0, 'mazo');
  assert.equal(room.phase, 'over');
  assert.equal(room.winner, 1);
  assert.equal(a.balance, antes);
});

test('truco: 2 contra 2 con humanos y bots: cada humano ganador cobra 2x', () => {
  const a = db.login('PremE', '1234').user, b = db.login('PremF', '1234').user;
  mesa(4);
  room.players[0].id = a.token; room.players[2].bot = true; room.players[2].id = 'bot-1'; // equipo 0: humano + bot
  room.players[1].id = b.token; room.players[3].bot = true; room.players[3].id = 'bot-2'; // equipo 1: humano + bot
  room.bet = 100; room.escrow = true; room.target = 15; room.scores = [0, 14];
  db.credit(a, -100, 'test'); db.credit(b, -100, 'test');
  const [ba, bb] = [a.balance, b.balance];
  A(0, 'mazo');
  assert.equal(room.phase, 'over');
  assert.equal(a.balance, ba, 'perdió');
  assert.equal(b.balance, bb + 200, 'ganó');
});

// ================================================================ integración HTTP
test('truco: voces — el server publica la frase de cada canto con numeración creciente', () => {
  mesa(2, { hands: { 0: ['1espada', '7oro', '3copa'], 1: ['4oro', '5copa', '6basto'] } });
  room.say = [];
  A(0, 'envido'); A(1, 'quiero');
  A(0, 'truco'); A(1, 'noquiero');
  const dichos = room.say.map((x) => x.t);
  assert.deepEqual(dichos, ['¡Envido!', '¡Quiero!', '¡Truco!', 'No quiero']);
  assert.deepEqual(room.say.map((x) => x.s), [0, 1, 0, 1]);
  assert.ok(room.say.every((x, i, a) => i === 0 || x.n > a[i - 1].n));
  assert.equal(S.view('p0').say.length, 4, 'la view lleva las frases');
});

test('truco (HTTP): lobby, permisos, escrow, premio, reinicio de mano y devolución', async (t) => {
  const srv = await startServer('truco', { START_BALANCE: '1000' });
  t.after(() => srv.stop());
  const { post, get, login, balance } = srv;
  const names = ['Ana', 'Beto', 'Caro', 'Dani', 'Eli', 'Fede', 'Gus'];
  const id = {};
  for (const n of names) id[n] = await login(n);
  const tr = (who, a, x = {}) => post('/g/truco/act', { id: id[who], a, ...x });
  const st = async (who) => (await get('/g/truco/state?id=' + id[who])).j;

  await t.test('unirse requiere sesión y es idempotente; el primero es host', async () => {
    assert.equal((await post('/g/truco/act', { id: 'falso', a: 'join' })).s, 400); // las acciones del plugin devuelven 400 con el texto del error
    assert.equal((await post('/g/truco/act', { id: id.Ana, a: 'join' })).s, 200);
    assert.equal((await post('/g/truco/act', { id: id.Ana, a: 'join' })).s, 200);
    assert.equal((await post('/g/truco/act', { id: id.Beto, a: 'join' })).s, 200);
    const s = await st('Ana');
    assert.equal(s.n, 2);
    assert.equal(s.host, true);
    assert.equal((await st('Beto')).host, false);
    assert.equal((await get('/me?id=' + id.Ana)).j.in, 'truco');
    assert.equal((await get('/me?id=' + id.Gus)).j.in, null);
  });

  await t.test('solo el host agrega o quita bots, fija la apuesta y empieza', async () => {
    for (const [a, x] of [['start', {}], ['addbot', { t: 0 }], ['rmbot', {}], ['bet', { amount: 10 }]]) {
      const r = await tr('Beto', a, x);
      assert.equal(r.s, 400, a);
      assert.equal(r.j.error, 'Solo el host en el lobby', a);
    }
    assert.equal((await tr('Gus', 'start')).j.error, 'No estás en la sala');
  });

  await t.test('la apuesta tiene que ser un entero entre 0 y 100.000', async () => {
    for (const amount of [-1, 100001, 'abc', 1e9]) assert.equal((await tr('Ana', 'bet', { amount })).j.error, 'Apuesta inválida', String(amount));
    assert.equal((await tr('Ana', 'bet', { amount: 100000 })).s, 200);
    assert.equal((await st('Ana')).bet, 100000);
    assert.equal((await tr('Ana', 'bet', { amount: 0 })).s, 200);
  });

  await t.test('el ritmo lo elige solo el host en el lobby; valores inválidos se rechazan', async () => {
    assert.equal((await st('Ana')).pace, 'normal', 'por defecto Normal');
    assert.equal((await tr('Beto', 'pace', { value: 'slow' })).j.error, 'Solo el host en el lobby');
    assert.equal((await tr('Ana', 'pace', { value: 'turbo' })).j.error, 'Ritmo inválido');
    assert.equal((await tr('Ana', 'pace', { value: 'slow' })).s, 200);
    assert.equal((await st('Beto')).pace, 'slow', 'todos lo ven');
    assert.equal((await tr('Ana', 'pace', { value: 'normal' })).s, 200);
  });

  await t.test('no se empieza con equipos desparejos ni con menos de 2', async () => {
    await post('/g/truco/act', { id: id.Caro, a: 'join' });
    assert.match((await tr('Ana', 'start')).j.error, /misma cantidad/);
    await tr('Caro', 'leave');
    await tr('Ana', 'leave'); // el host se va: queda Beto de host
    assert.match((await tr('Beto', 'start')).j.error, /misma cantidad/);
    assert.equal((await st('Beto')).host, true, 'el host pasa al siguiente humano');
    await post('/g/truco/act', { id: id.Ana, a: 'join' });
  });

  await t.test('máximo 6 jugadores (humanos + bots), 7º rechazado', async () => {
    for (const n of ['Caro', 'Dani', 'Eli', 'Fede']) assert.equal((await post('/g/truco/act', { id: id[n], a: 'join' })).s, 200);
    const r = await post('/g/truco/act', { id: id.Gus, a: 'join' });
    assert.equal(r.s, 400);
    assert.match(r.j.error, /Sala llena/);
    assert.match((await tr('Beto', 'addbot', { t: 0 })).j.error, /Sala llena/);
  });

  await t.test('todos pueden cambiar de equipo y poner nombre en el lobby; el nombre se recorta a 16', async () => {
    const t0 = (await st('Caro')).players.find((p) => p.name === 'Caro').team;
    await tr('Caro', 'team'); await tr('Caro', 'team');
    assert.equal((await st('Caro')).players.find((p) => p.name === 'Caro').team, t0);
    await tr('Dani', 'teamname', { t: 1, name: '  Los Muy Muy Muy Largos  ' });
    assert.equal((await st('Dani')).tn[1].length, 16);
  });

  await t.test('con apuesta: saldo insuficiente impide empezar y nadie paga', async () => {
    await tr('Beto', 'bet', { amount: 5000 });
    const r = await tr('Beto', 'start', { target: 15 });
    assert.equal(r.s, 400);
    assert.match(r.j.error, /no tiene saldo para la apuesta/);
    for (const n of names) assert.equal(await balance(id[n]), 1000, n);
    await tr('Beto', 'bet', { amount: 100 });
  });

  await t.test('al empezar se descuenta la apuesta de cada humano; objetivo 15 o, si no, 30', async () => {
    const r = await tr('Beto', 'start', { target: 99 });
    assert.equal(r.s, 200);
    const s = await st('Beto');
    assert.equal(s.phase, 'playing');
    assert.equal(s.target, 30, 'cualquier valor distinto de 15 es 30');
    for (const n of names.slice(0, 6)) assert.equal(await balance(id[n]), 900, n);
    assert.equal(await balance(id.Gus), 1000);
  });

  await t.test('con la partida en curso no se entra, no se sale, no se cambia equipo ni se vuelve a empezar', async () => {
    assert.equal((await post('/g/truco/act', { id: id.Gus, a: 'join' })).s, 400);
    assert.equal((await post('/g/truco/act', { id: id.Gus, a: 'join' })).j.error, 'Partida en curso');
    for (const [who, a] of [['Caro', 'leave'], ['Caro', 'team'], ['Caro', 'teamname'], ['Beto', 'addbot'], ['Beto', 'rmbot'], ['Beto', 'bet'], ['Beto', 'start']]) {
      assert.equal((await tr(who, a, { amount: 5 })).s, 400, a);
    }
  });

  await t.test('solo juega el que tiene el turno y solo cartas propias; las cartas ajenas no viajan', async () => {
    const vistas = {};
    for (const n of names.slice(0, 6)) vistas[n] = await st(n);
    const turno = names.slice(0, 6).find((n) => vistas[n].opts.includes('play'));
    assert.ok(turno);
    const otro = names.slice(0, 6).find((n) => n !== turno);
    assert.equal((await tr(otro, 'play', { card: vistas[otro].hand[0].id })).j.error, 'Acción no permitida ahora');
    assert.equal((await tr(otro, 'truco')).j.error, 'Acción no permitida ahora');
    assert.equal((await tr(turno, 'play', { card: vistas[otro].hand[0].id })).j.error, 'Carta inválida');
    assert.equal((await tr(turno, 'play', { card: 'xx' })).j.error, 'Carta inválida');
    for (const n of names.slice(0, 6)) {
      assert.equal(vistas[n].hand.length, 3);
      for (const m of names.slice(0, 6)) if (m !== n) for (const c of vistas[m].hand) assert.ok(!JSON.stringify(vistas[n]).includes(`"${c.id}"`), `${n} no ve ${c.id} de ${m}`);
    }
    assert.deepEqual((await st('Gus')).hand, []);
  });

  await t.test('cualquiera puede reiniciar la mano (reparte de nuevo, sin sumar puntos)', async () => {
    assert.equal((await tr('Dani', 'rehand')).s, 200);
    const s = await st('Dani');
    assert.deepEqual(s.scores, [0, 0]);
    assert.equal(s.hand.length, 3);
    assert.equal((await tr('Gus', 'rehand')).j.error, 'No estás en la sala');
  });

  await t.test('solo el host puede terminar la partida y se devuelven todas las apuestas', async () => {
    assert.equal((await tr('Caro', 'reset')).j.error, 'Solo el host');
    assert.equal((await tr('Beto', 'reset')).s, 200);
    assert.equal((await st('Beto')).phase, 'lobby');
    for (const n of names) assert.equal(await balance(id[n]), 1000, n);
    assert.equal((await tr('Beto', 'reset')).s, 200);
    for (const n of names) assert.equal(await balance(id[n]), 1000, 'reset repetido no devuelve de más');
  });

  await t.test('1 contra 1 a 15 con apuesta: el ganador cobra 2x y el dinero se conserva', async () => {
    for (const n of ['Caro', 'Dani', 'Eli', 'Fede']) await tr(n, 'leave');
    await tr('Beto', 'bet', { amount: 50 });
    assert.equal((await tr('Beto', 'start', { target: 15 })).s, 200);
    assert.equal(await balance(id.Ana), 950);
    assert.equal(await balance(id.Beto), 950);
    let guard = 0;
    while ((await st('Ana')).phase !== 'over') {
      assert.ok(guard++ < 400, 'la partida no termina');
      for (const n of ['Ana', 'Beto']) {
        const s = await st(n);
        if (s.opts.includes('mazo')) await tr(n, 'mazo');
      }
      await sleep(10);
    }
    const fin = await st('Ana');
    const ganoAna = fin.winner === fin.you % 2;
    assert.ok(Math.max(...fin.scores) >= 15);
    assert.equal(await balance(id.Ana), ganoAna ? 1050 : 950);
    assert.equal(await balance(id.Beto), ganoAna ? 950 : 1050);
    assert.equal((await tr('Ana', 'play', { card: '1espada' })).j.error, 'No hay partida');
    assert.equal((await tr('Ana', 'rehand')).s, 400);
    // reiniciar después de terminada no devuelve nada de nuevo
    await tr('Beto', 'reset');
    assert.equal(await balance(id.Ana) + (await balance(id.Beto)), 2000);
    const adm = (await get('/admin/users?id=' + id.Ana)).j;
    const motivos = adm.ledger.map((l) => l.w);
    assert.ok(motivos.includes('Truco: apuesta') && motivos.includes('Truco: premio'));
  });

  await t.test('humano contra bot con apuesta: se cobra una sola vez y reset devuelve', async () => {
    await tr('Beto', 'leave');
    const host = id.Ana;
    await post('/g/truco/act', { id: host, a: 'addbot', t: 1 });
    await post('/g/truco/act', { id: host, a: 'bet', amount: 200 });
    const b0 = await balance(host);
    assert.equal((await post('/g/truco/act', { id: host, a: 'start', target: 15 })).s, 200);
    assert.equal(await balance(host), b0 - 200);
    await post('/g/truco/act', { id: host, a: 'reset' });
    assert.equal(await balance(host), b0);
    await post('/g/truco/act', { id: host, a: 'bet', amount: 0 });
  });
});
