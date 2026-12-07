// Reglas del Póker Texas Hold'em: evaluador de manos, botes laterales, subida mínima, ciegas y turnos, privacidad de cartas,
// buy-in / retiro de fichas (conservación de la plata), timeouts y manos completas contra `node server.js`.
// Las pruebas en el mismo proceso arman una mesa nueva por prueba (instancia propia del módulo) con el mazo "arreglado".
const test = require('node:test');
const assert = require('node:assert/strict');
const { inProcessDb, rigRandom, shuffleSeq, startServer, until, sleep } = require('./helpers');

const db = inProcessDb('pk-unit');
const poker = require('../games/poker');
const { evaluate, buildPots, distribute, raiseBounds, fresh } = poker;
const rnd = rigRandom();
test.after(() => rnd.restore());

// ============================================================================
// Evaluador de manos
// ============================================================================
const ev = (s) => evaluate(s.split(' '));
const RK = '23456789TJQKA';

// Referencia independiente (fuerza bruta sobre las 21 combinaciones de 5) para comparar contra el evaluador.
function ref5(cs) {
  const r = cs.map((c) => RK.indexOf(c[0]) + 2).sort((a, b) => b - a);
  const flush = new Set(cs.map((c) => c[1])).size === 1;
  let straight = false, hi = r[0];
  if (new Set(r).size === 5) {
    if (r[0] - r[4] === 4) straight = true;
    else if (r.join() === '14,5,4,3,2') { straight = true; hi = 5; }
  }
  const g = {}; r.forEach((x) => (g[x] = (g[x] || 0) + 1));
  const ks = Object.keys(g).map(Number).sort((a, b) => g[b] - g[a] || b - a);
  const sig = ks.map((x) => g[x]).join('');
  if (straight && flush) return [8, hi];
  if (sig === '41') return [7, ...ks];
  if (sig === '32') return [6, ...ks];
  if (flush) return [5, ...r];
  if (straight) return [4, hi];
  if (sig === '311') return [3, ...ks];
  if (sig === '221') return [2, ...ks];
  if (sig === '2111') return [1, ...ks];
  return [0, ...r];
}
function ref7(cards) {
  let best = null;
  const n = cards.length;
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) {
    const five = cards.filter((_, i) => i !== a && i !== b);
    const v = ref5(five);
    if (!best || cmp(v, best) > 0) best = v;
  }
  return best;
}
const cmp = (a, b) => { for (let i = 0; i < Math.max(a.length, b.length); i++) { const d = (a[i] || 0) - (b[i] || 0); if (d) return Math.sign(d); } return 0; };

test('evaluador: las 9 categorías y su descripción en español', () => {
  const casos = [
    ['As Ks Qs Js Ts 2d 3c', 8, 'escalera-color', 'Escalera real'],
    ['9h 8h 7h 6h 5h Ad Kc', 8, 'escalera-color', 'Escalera de color al nueve'],
    ['Ah Ad Ac As 2d 3c 4h', 7, 'poker', 'Póker de ases'],
    ['Kh Kd Kc 2s 2d 9c 4h', 6, 'full', 'Full de reyes y doses'],
    ['Ah 9h 7h 4h 2h Kd Kc', 5, 'color', 'Color al as'],
    ['9h 8d 7c 6s 5h 2d 2c', 4, 'escalera', 'Escalera al nueve'],
    ['Qh Qd Qc 9s 5h 2d 3c', 3, 'trio', 'Trío de reinas'],
    ['Jh Jd 4c 4s Ah 2d 7c', 2, 'doble-par', 'Doble par de jotas y cuatros'],
    ['Th Td 4c 6s Ah 2d 9c', 1, 'par', 'Par de dieces'],
    ['Ah Jd 4c 6s 8h 2d 9c', 0, 'carta-alta', 'Carta alta: as'],
  ];
  let prev = -1;
  for (const [mano, cat, key, desc] of casos.slice().reverse()) {
    const r = ev(mano);
    assert.equal(r.cat, cat, mano); assert.equal(r.key, key, mano); assert.equal(r.desc, desc, mano);
    assert.equal(r.best.length, 5, mano);
    assert.ok(r.score > prev, 'cada categoría vale más que la anterior'); prev = r.score;
  }
});

test('evaluador: la rueda A-2-3-4-5 es escalera de 5 y pierde con la de 6; no hay escalera "dando la vuelta"', () => {
  const rueda = ev('Ah 2d 3c 4s 5h 9d Kc');
  assert.equal(rueda.cat, 4); assert.deepEqual(rueda.tb, [5]); assert.equal(rueda.desc, 'Escalera al cinco');
  assert.ok(ev('2h 3d 4c 5s 6h 9d Kc').score > rueda.score);
  assert.ok(ev('Th Jd Qc Ks Ah 2d 3c').score > ev('9h Td Jc Qs Kh 2d 3c').score, 'broadway > escalera al rey');
  assert.equal(ev('Qs Ks As 2d 3c 9h 8d').cat, 0, 'Q-K-A-2-3 no es escalera');
  const rc = ev('Ah 2h 3h 4h 5h 9d Kc');
  assert.equal(rc.cat, 8); assert.deepEqual(rc.tb, [5]); assert.ok(rc.best.includes('Ah'));
  assert.deepEqual(ev('Ah 2h 3h 4h 5h 6h Kc').tb, [6], 'con 6 de corrido gana la de 6');
  assert.equal(ev('Ah 2d 3c 4s 5h 6d 7c').tb[0], 7, 'la mejor escalera de las 7');
});

test('evaluador: mejor mano de 5 entre 7 cartas', () => {
  // tres pares: se juegan los dos mejores y el mejor kicker (que puede ser el tercer par)
  const tp = ev('Ah Ad Kh Kd Qh Qd 2c');
  assert.deepEqual(tp.tb, [14, 13, 12]); assert.equal(tp.desc, 'Doble par de ases y reyes');
  assert.equal(tp.best.length, 5);
  // dos tríos: full con el mayor trío y el otro como par
  assert.equal(ev('Ah Ad Ac Kh Kd Kc 2s').desc, 'Full de ases y reyes');
  // color de 6 cartas: se juegan las 5 más altas
  assert.deepEqual(ev('Ah Kh 9h 7h 4h 2h Qd').tb, [14, 13, 9, 7, 4]);
  // color y escalera de distinto palo: gana el color; escalera casi de color pero no es de color
  assert.equal(ev('Ah Kh Qh Jh 9h Td 2c').cat, 5);
  // escalera de color por encima de un póker imposible: A K Q J T del mismo palo + par
  assert.equal(ev('Ah Kh Qh Jh Th Ad Ac').cat, 8);
  // full por encima de color
  assert.equal(ev('Kh Kd Kc 2s 2d 9h 4h').cat, 6);
  // las 2 cartas privadas no suman: juega el tablero
  assert.equal(ev('2h 3d 4c 5s 6h 9d 9c').cat, 4);
  assert.throws(() => evaluate(['As', 'Ks']), /5 a 7/);
});

test('evaluador: kickers y empates', () => {
  // mismo par, desempata el kicker
  assert.ok(ev('Ah Ad Kc Qs 9d 4c 2h').score > ev('Ac Ad Kh Qd 8c 4d 2s').score);
  // póker: desempata la 5ª carta
  assert.ok(ev('Ah Ad Ac As Kd Qc 2h').score > ev('Ah Ad Ac As Qd Jc 2h').score);
  // dos pares con distinto par bajo / mismo par y kicker distinto
  assert.ok(ev('Ah Ad Kc Ks 9d 4c 2h').score > ev('Ac Ad Qh Qd Jc 4d 2s').score);
  assert.ok(ev('Ah Ad Kc Ks 9d 4c 2h').score > ev('Ac Ad Kh Kd 8c 4d 2s').score);
  // trío: desempata por kickers
  assert.ok(ev('7h 7d 7c As 9d 4c 2h').score > ev('7s 7d 7h Ks Qd 4c 2h').score);
  // carta alta: se comparan las 5
  assert.ok(ev('Ah Kd Qc Js 9d 4c 2h').score > ev('As Kh Qd Jc 8d 7c 6h').score);
  // empate exacto: el tablero juega para los dos
  const tablero = 'Ah Kd Qc Js Td';
  assert.equal(ev(tablero + ' 2c 3d').score, ev(tablero + ' 4h 5s').score);
  // los palos no desempatan
  assert.equal(ev('Ah Ad Kc Qs 9d 4c 2h').score, ev('As Ac Kh Qd 9s 4h 2c').score);
});

test('evaluador: las 5 cartas "best" son de la mano y reproducen el mismo puntaje', () => {
  const fr = fresh();
  for (let n = 0; n < 1500; n++) {
    const d = fr.slice();
    for (let i = d.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [d[i], d[j]] = [d[j], d[i]]; }
    const cards = d.slice(0, 7), r = evaluate(cards);
    assert.equal(r.best.length, 5);
    assert.equal(new Set(r.best).size, 5);
    for (const c of r.best) assert.ok(cards.includes(c));
    assert.equal(evaluate(r.best).score, r.score, cards.join(' '));
  }
});

test('evaluador: coincide con una referencia por fuerza bruta (categoría y orden) en 6000 manos al azar', () => {
  const fr = fresh();
  let prev = null;
  for (let n = 0; n < 6000; n++) {
    const d = fr.slice();
    for (let i = d.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [d[i], d[j]] = [d[j], d[i]]; }
    const cards = d.slice(0, 7), r = evaluate(cards), ref = ref7(cards);
    assert.equal(r.cat, ref[0], cards.join(' '));
    if (prev) assert.equal(Math.sign(r.score - prev.r.score), cmp(ref, prev.ref), cards.join(' ') + ' vs ' + prev.cards.join(' '));
    prev = { r, ref, cards };
  }
});

test('evaluador: frecuencias de las categorías en 7 cartas son las esperadas (sanity)', () => {
  const fr = fresh(), N = 20000, cnt = new Array(9).fill(0);
  for (let n = 0; n < N; n++) {
    const d = fr.slice();
    for (let i = 0; i < 7; i++) { const j = i + Math.floor(Math.random() * (52 - i)); [d[i], d[j]] = [d[j], d[i]]; }
    cnt[evaluate(d.slice(0, 7)).cat]++;
  }
  // pares ~43.8%, doble par ~23.5%, trío ~4.8%, escalera ~4.6%, color ~3.0%, full ~2.6%
  assert.ok(cnt[1] / N > 0.41 && cnt[1] / N < 0.47, 'par ' + cnt[1] / N);
  assert.ok(cnt[2] / N > 0.21 && cnt[2] / N < 0.26, 'doble par ' + cnt[2] / N);
  assert.ok(cnt[6] / N > 0.018 && cnt[6] / N < 0.035, 'full ' + cnt[6] / N);
  assert.ok(cnt[0] / N > 0.15 && cnt[0] / N < 0.20, 'carta alta ' + cnt[0] / N);
});

// ============================================================================
// Botes laterales y reparto
// ============================================================================
test('botes: un solo bote si todos aportan lo mismo', () => {
  assert.deepEqual(buildPots([{ id: 1, total: 50 }, { id: 2, total: 50 }]), [{ amount: 100, eligible: [1, 2] }]);
});
test('botes: varios all-in con stacks distintos arman bote principal y laterales', () => {
  const pots = buildPots([{ id: 1, total: 100 }, { id: 2, total: 250 }, { id: 3, total: 500 }, { id: 4, total: 500 }]);
  assert.deepEqual(pots, [{ amount: 400, eligible: [1, 2, 3, 4] }, { amount: 450, eligible: [2, 3, 4] }, { amount: 500, eligible: [3, 4] }]);
});
test('botes: lo que puso un jugador que se retiró queda en el bote pero él no gana', () => {
  const pots = buildPots([{ id: 1, total: 100 }, { id: 2, total: 300 }, { id: 3, total: 300 }, { id: 4, total: 50, folded: true }]);
  assert.deepEqual(pots, [{ amount: 350, eligible: [1, 2, 3] }, { amount: 400, eligible: [2, 3] }]);
  const p2 = buildPots([{ id: 1, total: 200, folded: true }, { id: 2, total: 100 }, { id: 3, total: 300 }]);
  assert.deepEqual(p2, [{ amount: 300, eligible: [2, 3] }, { amount: 300, eligible: [3] }]);
});
test('botes: la suma de los botes es siempre lo aportado (propiedad al azar)', () => {
  for (let n = 0; n < 500; n++) {
    const ps = Array.from({ length: 2 + Math.floor(Math.random() * 7) }, (_, i) => ({ id: i + 1, total: 10 * (1 + Math.floor(Math.random() * 30)), folded: Math.random() < 0.3 }));
    if (ps.every((p) => p.folded)) ps[0].folded = false;
    const pots = buildPots(ps);
    assert.equal(pots.reduce((a, p) => a + p.amount, 0), ps.reduce((a, p) => a + p.total, 0));
    for (const pot of pots) for (const id of pot.eligible) assert.ok(!ps.find((p) => p.id === id).folded);
  }
});
test('reparto: cada bote lo gana el mejor de los elegibles; el que no es elegible no cobra el lateral', () => {
  const pots = buildPots([{ id: 1, total: 100 }, { id: 2, total: 300 }, { id: 3, total: 300 }]);
  // 1 tiene la mejor mano pero solo puso 100: cobra el principal (300); el lateral (400) es para el mejor de 2 y 3
  const d = distribute(pots, { 1: 900, 2: 700, 3: 800 }, [2, 3, 1]);
  assert.deepEqual(d.won, { 1: 300, 3: 400 });
  assert.deepEqual(d.pots.map((p) => p.winners), [[1], [3]]);
  assert.equal(Object.values(d.won).reduce((a, b) => a + b, 0), 700);
});
test('reparto: empate parte el bote en partes iguales y la ficha impar va al primero a la izquierda del botón', () => {
  const pots = [{ amount: 101, eligible: [1, 2, 3] }];
  const orden = [3, 1, 2]; // 3 es el primero a la izquierda del botón
  const d = distribute(pots, { 1: 500, 2: 100, 3: 500 }, orden);
  assert.deepEqual(d.won, { 3: 51, 1: 50 });
  const d3 = distribute([{ amount: 100, eligible: [1, 2, 3] }], { 1: 5, 2: 5, 3: 5 }, [2, 3, 1]);
  assert.deepEqual(d3.won, { 2: 34, 3: 33, 1: 33 });
  const d5 = distribute([{ amount: 5, eligible: [1, 2, 3] }], { 1: 5, 2: 5, 3: 5 }, [2, 3, 1]); // 2 fichas impares
  assert.deepEqual(d5.won, { 2: 2, 3: 2, 1: 1 });
  const dm = distribute([{ amount: 301, eligible: [1, 2, 3] }, { amount: 7, eligible: [1, 2] }], { 1: 9, 2: 9, 3: 9 }, [1, 2, 3]);
  assert.deepEqual(dm.won, { 1: 101 + 4, 2: 100 + 3, 3: 100 });
});

// ============================================================================
// Subida mínima
// ============================================================================
test('subida mínima: preflop, re-subidas, apuesta mínima = ciega grande, all-in corto', () => {
  const b = (o) => raiseBounds({ curBet: 0, lastRaise: 20, bet: 0, stack: 1000, bb: 20, canRaise: true, ...o });
  let r = b({ curBet: 20, bet: 0 });                          // preflop, sin subir todavía
  assert.deepEqual([r.kind, r.min, r.max, r.toCall], ['raise', 40, 1000, 20]);
  r = b({ curBet: 100, lastRaise: 80 });                      // subieron a 100 (de 20): la próxima es a 180
  assert.deepEqual([r.kind, r.min], ['raise', 180]);
  r = b({ curBet: 20, bet: 20 });                             // opción de la ciega grande
  assert.ok(r.canCheck); assert.equal(r.min, 40);
  r = b({});                                                  // postflop sin apuestas
  assert.deepEqual([r.kind, r.min, r.canCheck], ['bet', 20, true]);
  r = b({ stack: 15 });                                       // no llega a la mínima: solo all-in
  assert.deepEqual([r.kind, r.min, r.max], ['bet', 15, 15]);
  r = b({ curBet: 50, stack: 30 });                           // no alcanza ni a igualar
  assert.deepEqual([r.kind, r.canCall, r.callAmt], [null, true, 30]);
  r = b({ curBet: 50, stack: 50 });                           // igualar es quedar all-in: no hay subida
  assert.equal(r.kind, null);
  r = b({ curBet: 150, lastRaise: 80, canRaise: false });     // un all-in corto no reabre
  assert.equal(r.kind, null); assert.ok(r.canCall);
  r = b({ curBet: 100, lastRaise: 80, stack: 120 });          // la subida mínima no entra: queda all-in por menos
  assert.deepEqual([r.kind, r.min, r.max], ['raise', 120, 120]);
});

// ============================================================================
// Motor (mismo proceso): ciegas, turnos, subidas, botes laterales, privacidad, timeouts, fichas
// ============================================================================
let nUser = 0;
function user(saldo = 5000) {
  const u = db.login('Pk' + String(nUser++).padStart(3, '0'), '1234').user;
  db.credit(u, saldo - u.balance, 'test');
  return u;
}
const ENV_BASE = { POKER_ACT_MS: '60000', POKER_NEXT_MS: '60', POKER_RUN_MS: '15', POKER_BOT_MS: '2', POKER_IDLE_MS: '600000', POKER_SAY_BACKLOG: '0' }; // 0: sin salteo de frases (los tests de voz miden cada una); el salteo tiene su propio test
function mesa(env = {}) {
  Object.assign(process.env, ENV_BASE, env);
  return require('../games/poker')(db);
}
const A = (P, u, a, x = {}) => P.act(u.token, { a, ...x });
const V = (P, u) => P.view(u.token);
const stackOf = (P, u) => { const v = V(P, u); return v.seats[v.me].stack; };

// Fija el mazo: hands[i] son las 2 cartas del asiento i; board 5 cartas; di = índice del botón (reparte desde su izquierda).
function rig(hands, board, di = 0) {
  const L = hands.length, seq = [];
  for (let k = 0; k < 2; k++) for (let j = 1; j <= L; j++) seq.push(hands[(di + j) % L][k]);
  seq.push(...board);
  const pool = fresh().filter((c) => !seq.includes(c));
  const target = [...pool, ...seq.slice().reverse()]; // se roba desde el final
  rnd.queue.length = 0;
  rnd.queue.push(...shuffleSeq(fresh(), target, (c) => c));
}
// Sienta a los usuarios (el primero es host) con buy-in y empieza la mano.
function sentar(P, us, buys = []) {
  us.forEach((u, i) => assert.equal(A(P, u, 'sit', { buyin: buys[i] || 1000 }), null));
}
const porTurno = (P, us) => { const v = V(P, us[0]); return v.turn >= 0 ? us[v.turn] : null; };
// pasa/iguala hasta que termine la mano (con acciones automáticas)
async function hastaResultado(P, us, ms = 6000) {
  const t0 = Date.now();
  while (V(P, us[0]).phase !== 'result') {
    const u = porTurno(P, us);
    if (u) { const o = V(P, u).opts; A(P, u, o.canCheck ? 'check' : 'call'); } else await sleep(5);
    if (Date.now() - t0 > ms) throw new Error('la mano no terminó');
  }
  return V(P, us[0]);
}

test('ciegas y turnos: cabeza a cabeza, el botón pone la chica y actúa primero preflop; después actúa último', () => {
  const P = mesa(), [a, b] = [user(), user()];
  sentar(P, [a, b]);
  rig([['As', 'Ah'], ['Ks', 'Kh']], ['2c', '7d', '9h', 'Jc', '3s']);
  assert.equal(A(P, a, 'start'), null);
  let v = V(P, a);
  assert.equal(v.phase, 'play'); assert.equal(v.button, 0); assert.equal(v.sbSeat, 0); assert.equal(v.bbSeat, 1);
  assert.deepEqual([v.seats[0].bet, v.seats[1].bet], [10, 20]);
  assert.equal(v.turn, 0, 'el botón/ciega chica actúa primero preflop');
  assert.deepEqual(V(P, a).seats[0].cards, ['As', 'Ah']);
  assert.equal(A(P, b, 'check'), 'No es tu turno');
  assert.equal(A(P, a, 'check'), 'No podés pasar: hay una apuesta');
  assert.equal(A(P, a, 'call'), null);
  assert.equal(V(P, a).turn, 1, 'la ciega grande tiene su opción');
  assert.equal(A(P, b, 'check'), null);
  v = V(P, a);
  assert.equal(v.street, 'flop'); assert.deepEqual(v.board, ['2c', '7d', '9h']);
  assert.equal(v.turn, 1, 'postflop actúa primero el que no es el botón');
  assert.equal(A(P, b, 'check'), null); assert.equal(A(P, a, 'check'), null);
  assert.equal(V(P, a).street, 'turn');
});

test('ciegas y turnos: 3 jugadores, primero actúa el de la izquierda de la ciega grande y el botón rota cada mano', async () => {
  const P = mesa(), us = [user(), user(), user()];
  sentar(P, us);
  assert.equal(A(P, us[0], 'start'), null);
  let v = V(P, us[0]);
  assert.deepEqual([v.button, v.sbSeat, v.bbSeat, v.turn], [0, 1, 2, 0]);
  assert.deepEqual([v.seats[1].bet, v.seats[2].bet], [10, 20]);
  A(P, us[0], 'call'); A(P, us[1], 'call'); A(P, us[2], 'check');
  v = V(P, us[0]);
  assert.equal(v.street, 'flop'); assert.equal(v.turn, 1, 'postflop empieza la ciega chica');
  await hastaResultado(P, us);
  await until(() => V(P, us[0]).phase === 'play' && V(P, us[0]).handNo === 2, 'mano 2');
  v = V(P, us[0]);
  assert.deepEqual([v.button, v.sbSeat, v.bbSeat, v.turn], [1, 2, 0, 1], 'el botón avanzó un asiento');
});

test('subida mínima en el motor: preflop y flop, bet mínimo = ciega grande, re-subidas', () => {
  const P = mesa(), [a, b, c] = [user(), user(), user()];
  sentar(P, [a, b, c]); A(P, a, 'start');
  assert.match(A(P, a, 'raise', { amount: 30 }), /mínima es a 40/);
  assert.match(A(P, a, 'raise', { amount: 39 }), /mínima/);
  assert.equal(A(P, a, 'bet', { amount: 40 }), 'Ya hay una apuesta: subí');
  assert.equal(A(P, a, 'raise', { amount: 'x' }), 'Monto inválido');
  assert.equal(A(P, a, 'raise', { amount: 5000 }), 'No tenés tantas fichas');
  assert.equal(A(P, a, 'raise', { amount: 40 }), null);
  assert.equal(V(P, b).opts.min, 60, 'la siguiente es al menos 20 más: 40 + 20');
  assert.match(A(P, b, 'raise', { amount: 50 }), /mínima es a 60/);
  assert.equal(A(P, b, 'raise', { amount: 100 }), null);       // subida de 60
  assert.equal(V(P, c).opts.min, 160, 'ahora la mínima es la última subida (60) sobre 100');
  assert.match(A(P, c, 'raise', { amount: 150 }), /mínima es a 160/);
  assert.equal(A(P, c, 'raise', { amount: 160 }), null);
  assert.equal(V(P, a).opts.min, 220);
  assert.equal(A(P, a, 'call'), null); assert.equal(A(P, b, 'call'), null);
  const v = V(P, b);
  assert.equal(v.street, 'flop'); assert.equal(v.pot, 480);
  // flop: sin apuesta, la mínima es la ciega grande
  assert.equal(A(P, b, 'raise', { amount: 40 }), 'Todavía no hay apuesta: apostá');
  assert.match(A(P, b, 'bet', { amount: 10 }), /apuesta mínima es 20/);
  assert.equal(A(P, b, 'bet', { amount: 20 }), null);
  assert.match(A(P, c, 'raise', { amount: 30 }), /mínima es a 40/);
  assert.equal(A(P, c, 'raise', { amount: 40 }), null);
});

test('un all-in corto no reabre las apuestas para quien ya actuó (pero sí para quien no actuó)', () => {
  // buy-ins: A 1000, B 1000, C 400. A sube a 300 (subida de 280); C se va all-in con 400 (subida de 100 < 280): corto.
  const P = mesa(), [a, b, c] = [user(), user(), user()];
  sentar(P, [a, b, c], [1000, 1000, 400]); A(P, a, 'start');
  assert.equal(A(P, a, 'raise', { amount: 300 }), null);
  assert.equal(A(P, b, 'call'), null);
  assert.equal(A(P, c, 'allin'), null);
  assert.equal(V(P, a).turn, 0);
  let o = V(P, a).opts;
  assert.equal(o.kind, null, 'A ya había actuado: solo igualar o retirarse');
  assert.equal(o.toCall, 100);
  assert.match(A(P, a, 'raise', { amount: 700 }), /no reabre/);
  assert.match(A(P, a, 'allin'), /no reabre/);
  assert.equal(A(P, a, 'call'), null);
  assert.equal(V(P, b).opts.kind, null, 'B también ya actuó');
  assert.match(A(P, b, 'raise', { amount: 700 }), /no reabre/);
  assert.equal(A(P, b, 'call'), null);
  assert.equal(V(P, a).street, 'flop');
});
test('un all-in completo sí reabre; y el que todavía no actuó puede subir sobre un all-in corto', () => {
  const P = mesa(), [a, b, c] = [user(), user(), user()];
  sentar(P, [a, b, c], [1000, 1000, 400]); A(P, a, 'start');
  A(P, a, 'raise', { amount: 100 }); A(P, b, 'call');
  assert.equal(A(P, c, 'allin'), null);            // 400: subida de 300 >= 80, completa
  assert.equal(V(P, a).opts.kind, 'raise');
  assert.equal(V(P, a).opts.min, 700);
  assert.equal(A(P, a, 'raise', { amount: 700 }), null);
  // segunda mesa: el corto ocurre antes de que actúe el siguiente
  const Q = mesa(), [d, e, f] = [user(), user(), user()];
  sentar(Q, [d, e, f], [1000, 400, 1000]); A(Q, d, 'start');
  A(Q, d, 'raise', { amount: 300 });               // subida de 280
  assert.equal(A(Q, e, 'allin'), null);            // B (small blind) 400: subida corta de 100
  assert.equal(V(Q, f).opts.kind, 'raise', 'C no había actuado: puede subir');
  assert.equal(V(Q, f).opts.min, 680);
  assert.equal(A(Q, f, 'raise', { amount: 680 }), null);
  assert.equal(V(Q, d).opts.kind, 'raise', 'la subida completa de C reabre para A');
});

test('botes laterales en una mano real: tres all-in con stacks distintos; el sobrante sin igualar se devuelve', async () => {
  const P = mesa({ POKER_RUN_MS: '20' }), [a, b, c] = [user(), user(), user()];
  sentar(P, [a, b, c], [400, 800, 1500]);
  const saldo0 = [a, b, c].reduce((s, u) => s + u.balance, 0);
  rig([['As', 'Ah'], ['Ks', 'Kh'], ['Qs', 'Qh']], ['2c', '7d', '9h', 'Jc', '3s']); // A > B > C, nadie mejora
  A(P, a, 'start');
  assert.equal(A(P, a, 'allin'), null);
  assert.equal(A(P, b, 'allin'), null);
  assert.equal(A(P, c, 'allin'), null);
  let v = V(P, a);
  assert.equal(v.reveal, true, 'con todos all-in se muestran las manos');
  assert.equal(v.pots.length, 2, 'principal + un lateral');
  assert.deepEqual(v.pots.map((p) => p.amount), [1200, 800]);
  assert.deepEqual(v.pots.map((p) => p.eligible.length), [3, 2]);
  assert.equal(v.seats[2].bet, 800, 'a C se le devolvieron los 700 que nadie igualó');
  v = await until(() => { const x = V(P, a); return x.phase === 'result' && x; }, 'resultado');
  assert.deepEqual(v.board, ['2c', '7d', '9h', 'Jc', '3s']);
  assert.deepEqual(v.seats.map((s) => s.stack), [1200, 800, 700]);
  assert.deepEqual(v.result.winners.map((w) => w.amount).sort((x, y) => x - y), [800, 1200]);
  assert.equal(v.result.pots[0].winners.length, 1);
  assert.equal(v.seats[0].hand, 'Par de ases');
  assert.deepEqual(v.seats[0].best.slice().sort(), ['7d', '9h', 'Ah', 'As', 'Jc'].sort());
  assert.equal(v.seats.reduce((s, x) => s + x.stack, 0), 2700);
  assert.equal([a, b, c].reduce((s, u) => s + u.balance, 0), saldo0, 'las fichas siguen en escrow: el saldo no se movió durante la mano');
});

test('botes laterales: el mejor jugador con stack corto no cobra el lateral; el lateral va al mejor de los demás', async () => {
  const P = mesa({ POKER_RUN_MS: '20' }), [a, b, c] = [user(), user(), user()];
  sentar(P, [a, b, c], [400, 1000, 1000]);
  rig([['As', 'Ah'], ['Qs', 'Qh'], ['Ks', 'Kh']], ['2c', '7d', '9h', 'Jc', '3s']); // A > C > B
  A(P, a, 'start');
  A(P, a, 'allin'); A(P, b, 'call'); A(P, c, 'call');   // B y C igualan 400 y siguen
  // flop: B y C se juegan el lateral
  assert.equal(V(P, b).street, 'flop');
  A(P, b, 'bet', { amount: 100 }); A(P, c, 'call');
  A(P, b, 'check'); A(P, c, 'check'); A(P, b, 'check'); A(P, c, 'check');
  const v = await until(() => { const x = V(P, a); return x.phase === 'result' && x; }, 'resultado');
  assert.equal(v.pots.length, 2);
  assert.deepEqual(v.seats.map((s) => s.stack), [1200, 500, 700], 'A cobra el principal (1200); C gana el lateral (200) a B');
  assert.equal(v.seats.reduce((s, x) => s + x.stack, 0), 2400);
});

test('empate: el bote se parte y la ficha impar va al primero a la izquierda del botón', async () => {
  const P = mesa({ POKER_RUN_MS: '20' }), [a, b, c] = [user(), user(), user()];
  sentar(P, [a, b, c]);
  // el tablero es escalera real: empatan A y C (B se retira). Botón = A, orden desde su izquierda: B, C, A.
  rig([['2h', '3h'], ['4c', '5c'], ['6d', '7d']], ['As', 'Ks', 'Qs', 'Js', 'Ts']);
  A(P, a, 'start');
  A(P, a, 'call');       // A paga 20
  A(P, b, 'fold');       // B pierde 10
  A(P, c, 'check');
  while (V(P, a).phase === 'play') { const u = porTurno(P, [a, b, c]); A(P, u, 'check'); await sleep(2); }
  const v = V(P, a);
  assert.equal(v.pot, 50, 'A 20 + B 10 + C 20');
  assert.deepEqual([v.seats[0].stack, v.seats[2].stack], [1000 - 20 + 25, 1000 - 20 + 25], '25 y 25: sin ficha impar');
  // con ciegas 5/10 el bote es 25: A (botón) y C empatan y la ficha impar es de C, el primero a la izquierda del botón
  const Q = mesa({ POKER_RUN_MS: '20' }), [d, e, f] = [user(), user(), user()];
  sentar(Q, [d, e, f]);
  assert.equal(A(Q, d, 'config', { sb: 5, bb: 10 }), null);
  rig([['2h', '3h'], ['4c', '5c'], ['6d', '7d']], ['As', 'Ks', 'Qs', 'Js', 'Ts']);
  A(Q, d, 'start');
  A(Q, d, 'call'); A(Q, e, 'fold'); A(Q, f, 'check');
  while (V(Q, d).phase === 'play') { const u = porTurno(Q, [d, e, f]); A(Q, u, 'check'); await sleep(2); }
  const w = V(Q, d);
  assert.equal(w.pot, 25);
  assert.deepEqual([w.seats[0].stack, w.seats[1].stack, w.seats[2].stack], [1000 - 10 + 12, 1000 - 5, 1000 - 10 + 13]);
});

test('privacidad: la vista nunca trae cartas ajenas ni el mazo; en el showdown se muestran solo las de quienes siguen', async () => {
  const P = mesa(), [a, b, c, esp] = [user(), user(), user(), user()];
  sentar(P, [a, b, c]);
  rig([['As', 'Ah'], ['Ks', 'Kh'], ['Qs', 'Qh']], ['2c', '7d', '9h', 'Jc', '3s']);
  A(P, a, 'start');
  const mano = { a: ['As', 'Ah'], b: ['Ks', 'Kh'], c: ['Qs', 'Qh'] };
  const vistas = { a: V(P, a), b: V(P, b), c: V(P, c), esp: V(P, esp) };
  for (const [quien, v] of Object.entries(vistas)) {
    const json = JSON.stringify(v);
    assert.ok(!/deck|mazo/i.test(json));
    for (const [dueño, cartas] of Object.entries(mano)) {
      const visibles = quien === dueño;
      for (const c of cartas) assert.equal(json.includes(`"${c}"`), visibles, `${quien} ve ${c} de ${dueño}: ${visibles}`);
    }
    if (quien === 'esp') { assert.equal(v.me, -1); assert.ok(v.seats.every((s) => s.cards.every((x) => x === null))); }
  }
  assert.deepEqual(vistas.b.seats[0].cards, [null, null], 'se ve que tiene 2 cartas, no cuáles');
  // C se retira, A y B llegan al showdown
  A(P, a, 'call'); A(P, b, 'call'); A(P, c, 'check');
  await hastaResultado(P, [a, b, c]);
  const fin = V(P, esp), json = JSON.stringify(fin);
  assert.equal(fin.reveal, true);
  for (const c of ['As', 'Ah', 'Ks', 'Kh', 'Qs', 'Qh']) assert.ok(json.includes(`"${c}"`), 'showdown: ' + c);
  // segunda mano: quien se retira no muestra
  await until(() => V(P, a).handNo === 2 && V(P, a).phase === 'play', 'mano 2');
  const v2 = V(P, a), turno = porTurno(P, [a, b, c]);
  const otros = [a, b, c].filter((u) => u !== turno);
  A(P, turno, 'fold'); A(P, V(P, a).turn >= 0 ? [a, b, c][V(P, a).turn] : null, 'fold');
  const res = V(P, esp);
  assert.equal(res.phase, 'result'); assert.equal(res.result.byFold, true); assert.equal(res.reveal, false);
  assert.ok(res.seats.every((s) => s.cards.every((x) => x === null)), 'ganar sin mostrar: nadie ve cartas');
  assert.ok(v2 && otros.length === 2);
});

test('buy-in y retiro: la plata se descuenta al sentarse, vuelve al levantarse, y nunca se crea ni se destruye', () => {
  const P = mesa(), [a, b] = [user(1000), user(300)];
  assert.equal(A(P, a, 'sit', { buyin: 399 }), 'El buy-in va de 400 a 2.000');
  assert.equal(A(P, a, 'sit', { buyin: 2001 }), 'El buy-in va de 400 a 2.000');
  assert.equal(A(P, a, 'sit', { buyin: 'x' }), 'El buy-in va de 400 a 2.000');
  assert.equal(A(P, b, 'sit', { buyin: 400 }), 'Saldo insuficiente');
  assert.equal(b.balance, 300);
  assert.equal(A(P, a, 'sit', { buyin: 600 }), null);
  assert.equal(a.balance, 400); assert.equal(stackOf(P, a), 600);
  assert.equal(A(P, a, 'sit', { buyin: 400 }), 'Ya estás sentado');
  assert.equal(P.has(a.token), true);
  assert.equal(A(P, a, 'leave'), null);
  assert.equal(a.balance, 1000); assert.equal(P.has(a.token), false);
  assert.equal(A(P, a, 'fold'), 'No estás sentado en la mesa');
  assert.equal(A(P, a, 'rebuy', { amount: 100 }), 'No estás sentado en la mesa');
});

test('recompra: solo fuera de la mano, con tope del máximo y mínimo si el stack quedó en 0', async () => {
  const P = mesa(), [a, b] = [user(), user()];
  sentar(P, [a, b], [2000, 400]);
  assert.equal(A(P, b, 'rebuy', { amount: 100 }), null, 'antes de empezar se puede sumar hasta el máximo');
  assert.equal(stackOf(P, b), 500);
  assert.match(A(P, b, 'rebuy', { amount: 1600 }), /máximo en mesa es 2\.000/);
  assert.match(A(P, b, 'rebuy', { amount: 0 }), /Monto inválido/);
  rig([['As', 'Ah'], ['2s', '3h']], ['Kc', '7d', '9h', 'Jc', '4s']);
  A(P, a, 'start');
  assert.equal(A(P, a, 'rebuy', { amount: 10 }), 'Esperá a que termine la mano', 'en la mano no se puede');
  A(P, a, 'allin'); A(P, b, 'call');
  await until(() => V(P, a).phase === 'result', 'resultado');
  assert.equal(stackOf(P, b), 0, 'B perdió todo y queda sentado sin fichas');
  assert.equal(A(P, b, 'rebuy', { amount: 100 }), 'El mínimo para recomprar es 400');
  assert.equal(A(P, b, 'rebuy', { amount: 400 }), null);
  assert.equal(b.balance, 5000 - 400 - 100 - 400);
  // la mano siguiente arranca sola con los dos
  await until(() => V(P, a).phase === 'play' && V(P, a).handNo === 2, 'mano 2');
  assert.equal(V(P, a).seats.filter((s) => s.cards.length).length, 2);
});

test('levantarse en plena mano: se retira al terminar; si ya se retiró de la mano, cobra enseguida', async () => {
  const P = mesa(), [a, b, c] = [user(), user(), user()];
  sentar(P, [a, b, c]);
  A(P, a, 'start');
  const antes = c.balance;
  assert.equal(A(P, c, 'leave'), null);              // C está en la mano (ciega grande)
  assert.equal(c.balance, antes, 'no cobra mientras juega');
  assert.equal(V(P, c).seats[2].leaving, true);
  assert.equal(A(P, c, 'stay'), null); assert.equal(V(P, c).seats[2].leaving, false);
  A(P, a, 'fold');                                   // A se retira de la mano
  assert.equal(A(P, a, 'leave'), null);
  assert.equal(a.balance, 5000 - 0, 'foldeó: cobra su stack enseguida'); // su ciega no (0) -> stack intacto
  A(P, b, 'fold');                                   // gana C por abandono
  const v = V(P, c);
  assert.equal(v.phase, 'result'); assert.equal(v.result.byFold, true);
  A(P, c, 'leave');
  await until(() => !P.has(c.token), 'C se levantó');
  assert.equal(c.balance, 5000 + 10, 'C ganó la ciega chica de B');
  assert.equal(b.balance, 4000, 'B sigue sentado: sus fichas (990) siguen en la mesa');
  assert.equal(V(P, b).seats.find((s) => s.name === b.name).stack, 990);
  assert.equal(P.has(a.token), false);
});

test('permisos del host: ciegas, bots y empezar; las ciegas quedan fijas una vez empezada la mesa', () => {
  const P = mesa(), [a, b] = [user(), user()];
  sentar(P, [a, b]);
  assert.equal(V(P, a).host, true); assert.equal(V(P, b).host, false);
  for (const x of [{ a: 'config', sb: 25, bb: 50 }, { a: 'addbot' }, { a: 'start' }, { a: 'rmbot', uid: 1 }]) assert.equal(P.act(b.token, x), 'Solo el host', x.a);
  assert.equal(A(P, a, 'config', { sb: 3, bb: 7 }), 'Ciegas inválidas');
  assert.equal(A(P, a, 'config', { sb: 5, bb: 10 }), null);
  assert.deepEqual([V(P, a).cfg.sb, V(P, a).cfg.bb, V(P, a).cfg.minBuy, V(P, a).cfg.maxBuy], [5, 10, 200, 1000]);
  assert.equal(A(P, a, 'config', { sb: 10, bb: 20 }), null);
  assert.equal(A(P, a, 'start'), null);
  assert.equal(A(P, a, 'start'), 'La mesa ya empezó');
  assert.match(A(P, a, 'config', { sb: 25, bb: 50 }), /fijas/);
  assert.equal(A(P, a, 'addbot'), 'Esperá a que termine la mano');
  assert.equal(A(P, a, 'nada'), 'Acción desconocida');
  const solo = mesa(), [c] = [user()];
  sentar(solo, [c]);
  assert.equal(A(solo, c, 'start'), 'Se necesitan al menos 2 jugadores con fichas');
});

test('bots: el host los agrega (hasta 10 en la mesa), juegan con fichas de la casa y no tocan ningún saldo', async () => {
  const P = mesa({ POKER_BOT_MS: '1' }), [a] = [user()];
  sentar(P, [a]);
  for (let i = 0; i < 9; i++) assert.equal(A(P, a, 'addbot'), null);
  assert.equal(A(P, a, 'addbot'), 'Mesa llena');
  assert.equal(V(P, a).seats.length, 10);
  assert.ok(V(P, a).seats.slice(1).every((s) => s.bot && s.stack === 1200));
  const botUid = V(P, a).seats[9].uid;
  assert.equal(A(P, a, 'rmbot', { uid: botUid }), null);
  assert.equal(A(P, a, 'rmbot', { uid: botUid }), 'Ese bot no está en la mesa');
  assert.equal(a.balance, 4000, 'solo el buy-in de A salió del saldo');
  const antes = db.list().reduce((s, u) => s + u.balance, 0);
  A(P, a, 'start');
  let manos = 0;
  const t0 = Date.now();
  while (manos < 4 && Date.now() - t0 < 60000) {
    const v = V(P, a);
    if (v.phase === 'result') { manos = Math.max(manos, v.handNo); await sleep(10); continue; }
    if (v.turn === v.me && v.opts) A(P, a, v.opts.canCheck ? 'check' : 'fold'); // determinista: solo paga las ciegas, nunca se queda sin fichas
    else await sleep(2);
  }
  assert.ok(manos >= 4, 'se jugaron manos completas con 9 jugadores');
  assert.equal(db.list().reduce((s, u) => s + u.balance, 0), antes, 'los saldos no se movieron durante la partida');
});

test('mesa de 10: el 11º es rechazado y una mano con 10 all-in de stacks distintos reparte 9 botes laterales sin perder fichas', async () => {
  const P = mesa({ POKER_RUN_MS: '15' }), us = Array.from({ length: 10 }, () => user());
  sentar(P, us, us.map((_, i) => 400 + 100 * i));
  const extra = user();
  assert.equal(A(P, extra, 'sit', { buyin: 400 }), 'Mesa llena');
  assert.equal(extra.balance, 5000, 'el rechazado no pierde saldo');
  assert.equal(A(P, us[0], 'addbot'), 'Mesa llena');
  assert.equal(V(P, us[0]).seats.length, 10);
  // la mejor mano es la del stack más corto y va bajando: cada uno gana "su" bote lateral
  rig([['As', 'Ah'], ['Ks', 'Kh'], ['Qs', 'Qh'], ['Ts', 'Th'], ['8s', '8h'], ['6s', '6h'], ['5s', '5h'], ['3s', '3h'], ['Qd', '3d'], ['Td', '3c']], ['2c', '4d', '7h', '9s', 'Jc']);
  assert.equal(A(P, us[0], 'start'), null);
  const v0 = V(P, us[0]);
  assert.deepEqual([v0.button, v0.sbSeat, v0.bbSeat, v0.turn], [0, 1, 2, 3]);
  assert.equal(v0.seats.filter((s) => s.cards.length === 2).length, 10);
  for (let k = 0; k < 10; k++) {
    const u = porTurno(P, us);
    assert.ok(u, 'le toca a alguien');
    assert.equal(A(P, u, 'allin'), null);
  }
  const rev = V(P, us[0]);
  assert.equal(rev.reveal, true);
  assert.equal(rev.pots.length, 9, 'principal + 8 laterales (los 100 de más del mayor stack se devuelven)');
  assert.equal(rev.pots.reduce((s, p) => s + p.amount, 0), 8400);
  const v = await until(() => { const x = V(P, us[0]); return x.phase === 'result' && x; }, 'resultado', 8000);
  assert.deepEqual(v.seats.map((s) => s.stack), [4000, 900, 800, 700, 600, 500, 400, 300, 200, 100]);
  assert.equal(v.seats.reduce((s, x) => s + x.stack, 0), 8500);
  assert.equal(v.result.pots.length, 9);
  assert.equal(us.reduce((s, u) => s + u.balance, 0), 10 * 5000 - 8500, 'saldos + escrow = lo de antes');
});

test('timeouts: si vence el tiempo se pasa (si se puede) o se retira; con 2 seguidos queda sentado afuera', async () => {
  const P = mesa({ POKER_ACT_MS: '120', POKER_NEXT_MS: '40' }), [a, b] = [user(), user()];
  sentar(P, [a, b]);
  A(P, a, 'start');
  // A (botón, ciega chica) no actúa: se retira solo
  let v = await until(() => { const x = V(P, b); return x.phase === 'result' && x; }, 'timeout de A');
  assert.equal(v.result.byFold, true); assert.equal(v.seats[0].st, 'fold');
  assert.equal(v.seats[0].timeouts, 1);
  // mano 2: el botón es B. B iguala y A (ciega grande, no se puede pasar... sí: tiene opción) deja vencer -> se pasa
  await until(() => V(P, b).phase === 'play' && V(P, b).handNo === 2, 'mano 2');
  assert.equal(V(P, b).turn, 1); A(P, b, 'call');
  v = await until(() => { const x = V(P, b); return x.street === 'flop' && x; }, 'A se pasó por timeout');
  assert.equal(v.seats[0].timeouts, 2); assert.equal(v.seats[0].sitOut, true);
  assert.equal(v.seats[0].st, 'out');
  // B sigue solo: cierra la mano por tiempo/abandono y no vuelve a arrancar (A sentado afuera)
  while (V(P, b).phase !== 'result') { const u = V(P, b); if (u.turn === 1 && u.opts) A(P, b, 'check'); else await sleep(5); }
  await sleep(150);
  assert.equal(V(P, b).phase, 'wait', 'con uno solo activo no hay mano');
  assert.equal(A(P, a, 'sitin'), null);
  await until(() => V(P, b).phase === 'play' && V(P, b).handNo === 3, 'mano 3');
  assert.equal(V(P, a).seats[0].timeouts, 0);
});

test('un jugador sin fichas queda sentado sin jugar; el que se sienta afuera no recibe cartas', async () => {
  const P = mesa(), [a, b, c] = [user(), user(), user()];
  sentar(P, [a, b, c]);
  assert.equal(A(P, c, 'sitout'), null);
  A(P, a, 'start');
  const v = V(P, a);
  assert.equal(v.seats[2].cards.length, 0); assert.equal(v.seats[2].st, 'out');
  assert.equal(v.seats.filter((s) => s.cards.length === 2).length, 2);
  assert.equal(A(P, c, 'call'), 'No es tu turno');
});

test('sentado afuera y desconectado mucho tiempo: al terminar la mano se le devuelven las fichas al saldo', async () => {
  const P = mesa({ POKER_IDLE_MS: '30', POKER_NEXT_MS: '120' }), [a, b] = [user(), user()];
  sentar(P, [a, b], [600, 900]);
  A(P, a, 'start');
  assert.equal(A(P, b, 'sitout'), null);          // B se sienta afuera en plena mano (sigue en la mano y se retira solo)
  const antes = b.balance;
  assert.equal(A(P, a, 'fold'), null);
  await until(() => V(P, a).phase === 'result', 'fin de la mano');
  await until(() => !P.has(b.token), 'B devuelto', 4000);
  assert.ok(b.balance > antes, 'recibió sus fichas');
  const total = [a, b].reduce((s, u) => s + u.balance, 0) + stackOf(P, a);
  assert.equal(total, 10000, 'la plata se conserva');
});

test('simulación: manos completas al azar con 4 jugadores; la suma de fichas y saldos se conserva en todo momento', async () => {
  const P = mesa({ POKER_NEXT_MS: '25', POKER_RUN_MS: '8' }), us = [user(100000), user(100000), user(100000), user(100000)];
  const total0 = us.reduce((s, u) => s + u.balance, 0);
  sentar(P, us, [400, 700, 1000, 2000]);
  A(P, us[0], 'start');
  const inv = () => {
    const v = V(P, us[0]), fichas = v.seats.reduce((s, x) => s + x.stack, 0), bal = us.reduce((s, u) => s + u.balance, 0);
    const pot = v.phase === 'play' ? v.pot : 0;
    assert.equal(bal + fichas + pot, total0, `conservación (fase ${v.phase})`);
    return v;
  };
  const t0 = Date.now();
  let done = 0, last = 0;
  while (done < 25 && Date.now() - t0 < 40000) {
    const v = inv();
    if (v.phase === 'result') {
      if (v.handNo !== last) { last = v.handNo; done++; assert.ok(v.result.winners.length >= 1); }
      for (const [i, u] of us.entries()) if (v.seats[i] && v.seats[i].stack === 0 && Math.random() < 0.9) A(P, u, 'rebuy', { amount: 400 + 100 * Math.floor(Math.random() * 10) });
      await sleep(4); continue;
    }
    const u = v.turn >= 0 ? us[v.turn] : null;
    if (!u) { await sleep(2); continue; }
    const o = V(P, u).opts, r = Math.random();
    let res;
    if (o.canCheck && r < 0.55) res = A(P, u, 'check');
    else if (!o.canCheck && r < 0.12) res = A(P, u, 'fold');
    else if (o.kind && r < 0.5) res = A(P, u, o.kind, { amount: o.min + Math.floor(Math.random() * Math.max(1, Math.min(o.max, o.min * 4) - o.min)) });
    else if (o.kind && r < 0.58) res = A(P, u, 'allin');
    else if (o.canCall) res = A(P, u, 'call');
    else res = A(P, u, 'check');
    assert.equal(res, null, `acción legal rechazada: ${res}`);
  }
  assert.ok(done >= 25, `se jugaron ${done} manos: ` + JSON.stringify(V(P, us[0]), (k, x) => (k === 'log' ? undefined : x)));
  // cada mano repartió bien: todos los stacks son enteros y no negativos
  const v = V(P, us[0]);
  assert.ok(v.seats.every((s) => Number.isInteger(s.stack) && s.stack >= 0));
  for (const u of us) A(P, u, 'leave');
  await until(() => us.every((u) => !P.has(u.token)), 'todos se levantaron', 10000);
  assert.equal(us.reduce((s, u) => s + u.balance, 0), total0, 'al levantarse todos, la plata vuelve entera');
});

test('IA de los bots: la equidad estimada es razonable', () => {
  const eq = (h, b, n, s = 2500) => poker.equity(h, b, n, s);
  const aa = eq(['As', 'Ah'], [], 1), peor = eq(['7d', '2c'], [], 1);
  assert.ok(aa > 0.8 && aa < 0.9, 'AA contra 1: ' + aa);
  assert.ok(peor > 0.3 && peor < 0.42, '72o contra 1: ' + peor);
  assert.ok(eq(['As', 'Ah'], [], 5) < aa, 'más rivales, menos equidad');
  assert.ok(eq(['As', 'Ks'], ['Qs', 'Js', 'Ts', '2d', '3c'], 3, 400) > 0.99, 'escalera real: no hay quien gane');
  assert.ok(eq(['2d', '3c'], ['As', 'Ah', 'Kd', 'Kc', '9s'], 3, 600) < 0.2, 'sin nada contra 3 rivales: casi siempre pierde');
});

// ============================================================================
// Voces: frases públicas, cortas, en orden y sincronizadas con lo que se ve
// ============================================================================
// Junta las frases nuevas de la vista (n creciente) junto con lo que se veía en esa misma vista.
function oyente(P, u) {
  let last = 0; const out = [];
  return {
    out,
    poll() {
      const v = V(P, u);
      for (const x of v.say) if (x.n > last) { out.push({ ...x, board: v.board.length, phase: v.phase, reveal: v.reveal, street: v.street }); last = x.n; }
      return v;
    },
    textos: () => out.map((x) => x.t),
    clear() { out.length = 0; },
  };
}
const nombre = (u) => u.name;
const corta = (t) => t.length <= poker.SAY_CHARS && t.trim().split(/\s+/).length <= poker.SAY_WORDS;

test('voces: una mano narrada acción por acción (iguala, sube, retira, apuesta, con todo, calles y ganador), con la frase ya visible junto a la acción', async () => {
  const P = mesa({ POKER_RUN_MS: '15' }), [a, b, c] = [user(), user(), user()], oy = oyente(P, a);
  sentar(P, [a, b, c]);
  rig([['As', 'Ah'], ['Ks', 'Kh'], ['Qs', 'Qh']], ['2c', '7d', '9h', 'Jc', '3s']);
  oy.poll();
  assert.deepEqual(oy.out, [], 'sentarse antes de empezar la mesa no habla (sin ruido)');
  A(P, a, 'start'); oy.poll();
  assert.deepEqual(oy.out, [], 'repartir no habla: no hay nada que contar todavía');
  const paso = (u, acc, x) => { assert.equal(A(P, u, acc, x), null); oy.poll(); return oy.textos().at(-1); };
  assert.equal(paso(a, 'call'), `${nombre(a)} iguala`);
  assert.equal(paso(b, 'raise', { amount: 60 }), `${nombre(b)} sube a 60`);
  assert.equal(paso(c, 'fold'), `${nombre(c)} se retira`);
  paso(a, 'call');
  assert.deepEqual(oy.textos().slice(-2), [`${nombre(a)} iguala`, 'Flop'], 'la acción va antes que la calle que cierra');
  assert.equal(oy.out.at(-1).board, 3, 'el Flop se dice en el mismo mensaje en que aparecen las 3 cartas');
  assert.equal(paso(b, 'bet', { amount: 100 }), `${nombre(b)} apuesta 100`);
  assert.equal(A(P, a, 'allin'), null); oy.poll();
  assert.equal(oy.textos().at(-1), `${nombre(a)} va con todo, 940`);
  assert.equal(A(P, b, 'call'), null);
  const v = await until(() => { const x = oy.poll(); return x.phase === 'result' && x; }, 'resultado');
  assert.deepEqual(oy.textos().slice(-4), [`${nombre(b)} va con todo, 940`, 'Turn', 'River', `Gana ${nombre(a)} con par de ases`]);
  // sincronía: cada calle se dice en el mensaje en que ya está la carta; el ganador, cuando el server ya reveló el resultado
  const por = Object.fromEntries(oy.out.map((x) => [x.t, x]));
  assert.equal(por.Turn.board, 4); assert.equal(por.River.board, 5);
  const gana = oy.out.at(-1);
  assert.equal(gana.phase, 'result'); assert.equal(gana.reveal, true); assert.equal(gana.h, 1, 'el resultado es importante');
  assert.ok(oy.out.slice(0, -1).every((x) => !x.h), 'las acciones comunes no son importantes');
  assert.ok(v.result.winners.length === 1);
  // numeración consecutiva y todas cortas
  oy.out.forEach((x, i) => { if (i) assert.equal(x.n, oy.out[i - 1].n + 1, 'n consecutivo, sin huecos'); assert.ok(corta(x.t), x.t); });
  assert.ok(v.say.length <= 8 && v.say.every((x, i) => !i || x.n === v.say[i - 1].n + 1));
});

test('voces: si todos se retiran gana el que queda, sin repetir el último retiro ni mostrar cartas', async () => {
  const P = mesa(), [a, b, c, esp] = [user(), user(), user(), user()], oy = oyente(P, a);
  sentar(P, [a, b, c]);
  rig([['As', 'Ah'], ['Ks', 'Kh'], ['Qs', 'Qh']], ['2c', '7d', '9h', 'Jc', '3s']);
  A(P, a, 'start'); oy.poll();
  A(P, a, 'raise', { amount: 80 }); A(P, b, 'fold'); oy.poll();
  A(P, c, 'fold'); oy.poll();
  assert.deepEqual(oy.textos(), [`${nombre(a)} sube a 80`, `${nombre(b)} se retira`, `Gana ${nombre(a)}, todos se retiran`]);
  assert.equal(oy.out.at(-1).h, 1); assert.equal(oy.out.at(-1).phase, 'result');
  const json = JSON.stringify(oy.out);
  for (const c2 of ['As', 'Ah', 'Ks', 'Kh', 'Qs', 'Qh']) assert.ok(!json.includes(c2), 'ninguna frase trae cartas: ' + c2);
  assert.deepEqual(V(P, esp).say, V(P, a).say, 'las frases son públicas: el espectador y los jugadores reciben las mismas');
});

test('voces: un empate se dice una sola vez; los botes laterales se condensan en pocas frases', async () => {
  const P = mesa({ POKER_RUN_MS: '20' }), [a, b, c] = [user(), user(), user()], oy = oyente(P, a);
  sentar(P, [a, b, c]);
  rig([['2h', '3h'], ['4c', '5c'], ['6d', '7d']], ['As', 'Ks', 'Qs', 'Js', 'Ts']); // escalera real en la mesa: empatan A y C
  A(P, a, 'start'); A(P, a, 'call'); A(P, b, 'fold'); A(P, c, 'check');
  while (V(P, a).phase === 'play') { const u = porTurno(P, [a, b, c]); A(P, u, 'check'); await sleep(2); oy.poll(); }
  oy.poll();
  assert.equal(oy.textos().at(-1), `Empatan ${nombre(a)} y ${nombre(c)} con escalera real`);
  assert.equal(oy.out.at(-1).h, 1);
  assert.equal(oy.textos().filter((t) => /^(Gana|Empatan)/.test(t)).length, 1);

  const Q = mesa({ POKER_RUN_MS: '20' }), [d, e, f] = [user(), user(), user()], oq = oyente(Q, d);
  sentar(Q, [d, e, f], [400, 800, 1500]);
  rig([['As', 'Ah'], ['Ks', 'Kh'], ['Qs', 'Qh']], ['2c', '7d', '9h', 'Jc', '3s']);
  A(Q, d, 'start'); oq.poll();
  for (const u of [d, e, f]) { A(Q, u, 'allin'); oq.poll(); }
  await until(() => oq.poll().phase === 'result', 'resultado');
  assert.deepEqual(oq.textos(), [`${nombre(d)} va con todo, 400`, `${nombre(e)} va con todo, 800`, `${nombre(f)} va con todo, 1500`, 'Flop', 'Turn', 'River',
    `Gana ${nombre(d)} con par de ases`, `Gana ${nombre(e)} con par de reyes`]);
  assert.deepEqual(oq.out.map((x) => !!x.h), [false, false, false, false, false, false, true, true]);
  assert.deepEqual(oq.out.slice(3, 6).map((x) => [x.board, x.reveal]), [[3, true], [4, true], [5, true]], 'las calles del all-in se dicen cuando se ven');
  assert.equal(oq.out[6].phase, 'result');
});

test('voces: mesa de 10 con 10 all-in: 9 botes se cuentan en dos frases importantes, no en diez', async () => {
  const P = mesa({ POKER_RUN_MS: '15' }), us = Array.from({ length: 10 }, () => user()), oy = oyente(P, us[0]);
  sentar(P, us, us.map((_, i) => 400 + 100 * i));
  rig([['As', 'Ah'], ['Ks', 'Kh'], ['Qs', 'Qh'], ['Ts', 'Th'], ['8s', '8h'], ['6s', '6h'], ['5s', '5h'], ['3s', '3h'], ['Qd', '3d'], ['Td', '3c']], ['2c', '4d', '7h', '9s', 'Jc']);
  A(P, us[0], 'start');
  for (let k = 0; k < 10; k++) { A(P, porTurno(P, us), 'allin'); oy.poll(); }
  const v = await until(() => { const x = oy.poll(); return x.phase === 'result' && x; }, 'resultado', 8000);
  const hi = oy.out.filter((x) => x.h);
  assert.equal(hi.length, 2, JSON.stringify(oy.textos()));
  assert.match(hi[0].t, /^Gana Pk\d+ con par de ases$/);
  assert.equal(hi[1].t, `Y otros ${v.result.winners.length - 1} cobran botes`);
  assert.ok(oy.out.every((x) => corta(x.t)));
});

test('voces: frases siempre cortas, aun con nombres de 12 letras y la mano más larga (escalera de color)', async () => {
  const P = mesa({ POKER_RUN_MS: '15' });
  const a = db.login('Maximiliano1', '1234').user, b = db.login('Maximiliana2', '1234').user;
  assert.ok(a && b);
  db.credit(a, 5000 - a.balance, 'test'); db.credit(b, 5000 - b.balance, 'test');
  const oy = oyente(P, a);
  sentar(P, [a, b]);
  rig([['9h', '8h'], ['2c', '3d']], ['7h', '6h', '5h', 'Kd', 'Qc']);
  A(P, a, 'start'); oy.poll();
  A(P, a, 'allin'); oy.poll(); A(P, b, 'call'); oy.poll();
  await until(() => oy.poll().phase === 'result', 'resultado');
  assert.ok(oy.out.length >= 5);
  for (const x of oy.out) assert.ok(corta(x.t), `${x.t} (${x.t.length})`);
  assert.equal(oy.textos().at(-1), `Gana ${a.name} con escalera de color`, 'si no entra "al nueve", se achica la mano pero se dice igual');
  assert.ok(oy.textos().some((t) => t === `${a.name} va con todo, 1000`));
});

test('voces: si la voz ya va atrasada se saltean pasadas e igualadas y los retiros se resumen; ganador, calles y apuestas siempre salen', () => {
  const P = mesa({ POKER_SAY_BACKLOG: '800' }), us = Array.from({ length: 5 }, () => user()), oy = oyente(P, us[0]);
  sentar(P, us);
  A(P, us[0], 'start'); oy.poll();
  const [p0, p1, p2, p3, p4] = us;
  A(P, p3, 'fold'); A(P, p4, 'fold'); A(P, p0, 'fold'); oy.poll();
  assert.deepEqual(oy.textos(), [`${p3.name} se retira`], 'la primera se dice; las siguientes, apiladas en el mismo instante, esperan');
  A(P, p1, 'raise', { amount: 60 }); oy.poll();
  assert.deepEqual(oy.textos().slice(1), [`${p4.name} y ${p0.name} se retiran`, `${p1.name} sube a 60`], 'el resumen sale antes de la próxima frase importante');
  A(P, p2, 'call'); oy.poll();
  assert.equal(oy.textos().at(-1), 'Flop', 'la igualada se saltea; la calle no');
  assert.ok(oy.out.every((x, i) => !i || x.n === oy.out[i - 1].n + 1));
  // si todos se retiran, el ganador reemplaza al resumen pendiente
  A(P, p1, 'bet', { amount: 100 }); A(P, p2, 'fold'); oy.poll();
  assert.deepEqual(oy.textos().slice(-2), [`${p1.name} apuesta 100`, `Gana ${p1.name}, todos se retiran`]);
});

test('voces: sentarse y levantarse solo se cuentan con la mesa en marcha; los bots y los sentados afuera no hacen ruido', async () => {
  const P = mesa({ POKER_BOT_MS: '1', POKER_ACT_MS: '60000' }), [a, b, c] = [user(), user(), user()], oy = oyente(P, a);
  sentar(P, [a]);
  A(P, a, 'addbot'); A(P, a, 'addbot'); oy.poll();
  assert.deepEqual(oy.out, [], 'agregar bots antes de empezar no habla');
  A(P, a, 'start'); oy.poll();
  A(P, b, 'sit', { buyin: 1000 }); oy.poll();
  assert.equal(oy.textos().at(-1), `${nombre(b)} se sienta`);
  A(P, b, 'leave'); oy.poll();
  assert.equal(oy.textos().at(-1), `${nombre(b)} se levanta`);
  assert.ok(!oy.textos().some((t) => /Beto|Lola|Tano/.test(t) && /sienta|levanta/.test(t)));
  // sentado afuera en su turno: se retira solo y NO se narra (evita ráfagas de retiros de quien no juega)
  const Q = mesa({ POKER_ACT_MS: '60000' }), [d, e, f] = [user(), user(), user()], oq = oyente(Q, e);
  sentar(Q, [d, e, f]);
  A(Q, d, 'start'); oq.poll();
  assert.equal(V(Q, e).turn, 0);
  assert.equal(A(Q, d, 'sitout'), null);
  await until(() => V(Q, e).turn === 1, 'se retiró solo', 3000);
  oq.poll();
  assert.deepEqual(oq.out, [], 'sin voz para el retiro automático del que está afuera');
  assert.equal(c.balance, 5000);
});

test('voces: vence el tiempo -> se dice que se retira (o pasa), igual que cualquier acción; el último retiro lo cuenta el ganador', async () => {
  const P = mesa({ POKER_ACT_MS: '60' }), [a, b, c] = [user(), user(), user()], oy = oyente(P, a);
  sentar(P, [a, b, c]);
  A(P, a, 'start');
  await until(() => { oy.poll(); return V(P, a).phase === 'result'; }, 'terminó por tiempo', 3000);
  oy.poll();
  assert.deepEqual(oy.textos(), [`${nombre(a)} se retira`, `Gana ${nombre(c)}, todos se retiran`]);
});

test('voces: 4 manos con 9 bots: frases cortas, numeración sin huecos y lo importante solo al terminar la mano', async () => {
  const P = mesa({ POKER_BOT_MS: '1', POKER_NEXT_MS: '40', POKER_RUN_MS: '8' }), a = user();
  sentar(P, [a]);
  for (let i = 0; i < 9; i++) A(P, a, 'addbot');
  A(P, a, 'start');
  const oy = oyente(P, a), t0 = Date.now(); let manos = 0, hiPorMano = {};
  while (manos < 4 && Date.now() - t0 < 30000) {
    const v = oy.poll();
    if (v.phase === 'result') { manos = Math.max(manos, v.handNo); await sleep(5); continue; }
    if (v.turn === v.me && v.opts) A(P, a, v.opts.canCheck ? 'check' : 'fold'); // nunca iguala: no se queda sin fichas (con el humano en 0 la mesa se detiene)
    else await sleep(1);
  }
  oy.poll();
  assert.ok(manos >= 4);
  oy.out.forEach((x, i) => { if (i) assert.equal(x.n, oy.out[i - 1].n + 1, 'sin huecos ni repetidas'); assert.ok(corta(x.t), x.t); });
  assert.ok(oy.out.length > 20, 'se narró la partida');
  assert.ok(oy.textos().some((t) => /se retira/.test(t)) && oy.textos().some((t) => /^(Gana|Empatan)/.test(t)));
  for (const x of oy.out) if (x.h) hiPorMano[x.phase] = (hiPorMano[x.phase] || 0) + 1;
  assert.deepEqual(Object.keys(hiPorMano), ['result'], 'lo importante sale siempre al terminar la mano');
});

// ============================================================================
// Integración por HTTP (server real)
// ============================================================================
test('integración: sentarse, permisos, privacidad, mano completa y retiro de fichas por HTTP', async (t) => {
  const S = await startServer('pk', { POKER_ACT_MS: '8000', POKER_NEXT_MS: '150', POKER_RUN_MS: '30', POKER_BOT_MS: '15', START_BALANCE: '1000' });
  t.after(() => S.stop());
  const [ia, ib, ic] = [await S.login('Ana'), await S.login('Beto'), await S.login('Cami')];
  const post = (id, body) => S.post('/g/poker/act', { id, ...body });
  const state = async (id) => (await S.get('/g/poker/state?id=' + id)).j;
  const sumaSaldos = async () => (await S.balance(ia)) + (await S.balance(ib)) + (await S.balance(ic));
  assert.equal(await sumaSaldos(), 3000);

  let r = await post(ia, { a: 'sit', buyin: 100 });
  assert.equal(r.s, 400); assert.match(r.j.error, /buy-in va de 400 a 2\.000/);
  r = await post(ia, { a: 'sit', buyin: 5000 }); assert.equal(r.s, 400);
  r = await post('nadie', { a: 'sit', buyin: 400 }); assert.equal(r.s, 400); assert.equal(r.j.error, 'Sesión inválida');
  assert.equal((await post(ia, { a: 'sit', buyin: 500 })).s, 200);
  assert.equal(await S.balance(ia), 500);
  assert.equal((await S.get('/me?id=' + ia)).j.in, 'poker', 'el inicio lo muestra "en juego"');
  assert.equal((await post(ib, { a: 'sit', buyin: 400 })).s, 200);
  assert.equal((await post(ic, { a: 'sit', buyin: 1000 })).s, 200);
  assert.equal(await sumaSaldos(), 3000 - 1900);

  r = await post(ib, { a: 'start' }); assert.equal(r.s, 400); assert.equal(r.j.error, 'Solo el host');
  r = await post(ib, { a: 'config', sb: 25, bb: 50 }); assert.equal(r.s, 400);
  r = await post(ib, { a: 'fold' }); assert.equal(r.s, 400); assert.equal(r.j.error, 'No es tu turno');
  assert.equal((await post(ia, { a: 'start' })).s, 200);

  const ids = [ia, ib, ic];
  const v = await state(ia);
  assert.equal(v.phase, 'play'); assert.equal(v.me, 0); assert.equal(v.host, true);
  // privacidad: cada uno ve solo sus 2 cartas; el resto, tapadas
  const mias = {};
  for (const [i, id] of ids.entries()) { const s = await state(id); mias[i] = s.seats[i].cards; assert.equal(s.seats[i].cards.filter(Boolean).length, 2); }
  for (const [i, id] of ids.entries()) {
    const txt = JSON.stringify(await state(id));
    for (const [j, cartas] of Object.entries(mias)) if (+j !== i) for (const c of cartas) assert.ok(!txt.includes(`"${c}"`), `${i} ve ${c} de ${j}`);
  }
  const espectador = await state('nadie-sentado');
  assert.ok(espectador.seats.every((s) => s.cards.every((c) => c === null)));
  // SSE: el primer mensaje es la vista del jugador
  const ctl = new AbortController();
  const sse = await fetch(S.base + '/g/poker/events?id=' + ib, { signal: ctl.signal });
  const chunk = new TextDecoder().decode((await sse.body.getReader().read()).value);
  assert.ok(chunk.startsWith('data: {')); ctl.abort();
  const sseView = JSON.parse(chunk.slice(6));
  assert.equal(sseView.me, 1); assert.ok(!JSON.stringify(sseView).includes(`"${mias[0][0]}"`));

  // mano completa: todos igualan/pasan hasta el resultado
  const t0 = Date.now();
  for (;;) {
    const s = await state(ia);
    if (s.phase === 'result') break;
    if (Date.now() - t0 > 15000) throw new Error('la mano no terminó');
    if (s.turn >= 0) { const o = (await state(ids[s.turn])).opts; await post(ids[s.turn], { a: o.canCheck ? 'check' : 'call' }); } else await sleep(10);
  }
  const fin = await state(ia);
  assert.equal(fin.seats.reduce((s, x) => s + x.stack, 0), 1900, 'las fichas en mesa suman lo que entró');
  assert.ok(fin.result.winners.length >= 1);
  assert.equal(fin.reveal, true);
  assert.equal(await sumaSaldos(), 1100);

  // levantarse: vuelve toda la plata
  for (const id of ids) assert.equal((await post(id, { a: 'leave' })).s, 200);
  await until(async () => (await state(ia)).seats.length === 0, 'mesa vacía', 5000);
  assert.equal(await sumaSaldos(), 3000, 'la plata vuelve entera al saldo');
  assert.equal((await S.get('/me?id=' + ia)).j.in, null);
  assert.equal(S.errOut().trim(), '');
});

test('integración: partida con bots por HTTP (el humano juega y se levanta; sin errores en el server)', async (t) => {
  const S = await startServer('pk-bots', { POKER_ACT_MS: '8000', POKER_NEXT_MS: '100', POKER_RUN_MS: '20', POKER_BOT_MS: '5', START_BALANCE: '3000' });
  t.after(() => S.stop());
  const id = await S.login('Solo');
  const post = (body) => S.post('/g/poker/act', { id, ...body });
  const state = async () => (await S.get('/g/poker/state?id=' + id)).j;
  assert.equal((await post({ a: 'sit', buyin: 1000 })).s, 200);
  for (let i = 0; i < 3; i++) assert.equal((await post({ a: 'addbot' })).s, 200);
  assert.equal((await post({ a: 'config', sb: 25, bb: 50 })).s, 200); // todavía no empezó: se pueden cambiar
  assert.equal((await S.get('/g/poker/state?id=' + id)).j.cfg.bb, 50);
  assert.equal((await post({ a: 'config', sb: 10, bb: 20 })).s, 200);
  assert.equal((await post({ a: 'start' })).s, 200);
  const t0 = Date.now();
  let hands = 0, last = 0;
  while (hands < 4 && Date.now() - t0 < 30000) {
    const s = await state();
    if (s.phase === 'result' && s.handNo !== last) { last = s.handNo; hands++; }
    if (s.turn === s.me && s.opts) await post({ a: s.opts.canCheck ? 'check' : s.opts.callAmt * 3 < s.seats[s.me].stack ? 'call' : 'fold' });
    else await sleep(8);
  }
  assert.ok(hands >= 4, 'manos jugadas: ' + hands);
  assert.equal((await post({ a: 'leave' })).s, 200);
  await until(async () => (await state()).seats.length === 0, 'mesa reiniciada (sin humanos)', 6000);
  const bal = await S.balance(id);
  assert.ok(bal >= 2000 && Number.isInteger(bal), 'saldo entero y sin descuentos extra: ' + bal);
  assert.equal(S.errOut().trim(), '');
});
