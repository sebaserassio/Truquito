// Reglas del Uno: mazo, jugadas legales, cartas especiales, robar/pasar, UNO y cazar, tiempos, bots, apuesta y salas.
// Cada escenario usa un mazo armado carta por carta (opts.deckFn) para que el resultado sea determinista.
process.env.UNO_TURN_MS = '60000'; // largo: solo el test de tiempos lo acorta
process.env.UNO_BOT_MS = '30';
const test = require('node:test');
const assert = require('node:assert/strict');
const { inProcessDb, rigRandom, startServer, until, sleep } = require('./helpers');

const db = inProcessDb('uno-unit');
const factory = require('../games/uno');
const rnd = rigRandom();
test.after(() => rnd.restore());

let nId = 0, nUser = 0;
const mk = (code) => { const m = /^([rygbw])(.+)$/.exec(code); return { id: code + '_' + nId++, c: m[1], v: m[2] }; };
const user = (saldo = 1000) => { const u = db.login('Un' + String(nUser++).padStart(3, '0'), '1234').user; db.credit(u, saldo - u.balance, 'test'); return u; };

// Arma una partida: hands = manos de 7 cartas por código; first = carta inicial (número); rest = cartas que se roban en orden.
function game(hands, first, rest = [], { bet = 0, bots = 0, saldo = 1000, humans = hands.length - bots, rules = [] } = {}) {
  const H = hands.map((h) => h.map(mk)), F = mk(first), R = rest.map(mk);
  const U = factory(db, { deckFn: () => { const draws = []; for (let k = 0; k < 7; k++) for (const h of H) draws.push(h[k]); draws.push(F, ...R); return draws.reverse(); } });
  const us = Array.from({ length: humans }, () => user(saldo));
  const act = (u, a, x = {}) => U.act(u.token, { a, ...x });
  const V = (u) => U.view(u.token);
  for (const u of us) assert.equal(act(u, 'join'), null);
  if (bet) assert.equal(act(us[0], 'bet', { amount: bet }), null);
  if (bots) assert.equal(act(us[0], 'bots', { n: bots }), null);
  for (const key of rules) assert.equal(act(us[0], 'rules', { key, value: true }), null);
  rnd.queue.push(0); // empieza el jugador 0
  assert.equal(act(us[0], 'start'), null);
  const id = (u, code) => V(u).hand.find((c) => `${c.c}${c.v}` === code)?.id;
  const play = (u, code, color) => act(u, 'play', { card: id(u, code), color });
  return { U, us, act, V, id, play, H };
}
const hand7 = (...codes) => { const h = codes.slice(); while (h.length < 7) h.push('b8'); return h; };
const FILL = ['y1', 'y2', 'y3', 'y4', 'y5', 'y6', 'y7']; // mano sin rojo ni números del 8/9

test('mazo: 108 cartas con la composición oficial', () => {
  const d = factory.buildDeck();
  assert.equal(d.length, 108);
  assert.equal(new Set(d.map((c) => c.id)).size, 108, 'ids únicos');
  for (const c of ['r', 'y', 'g', 'b']) {
    const own = d.filter((x) => x.c === c);
    assert.equal(own.length, 25);
    assert.equal(own.filter((x) => x.v === '0').length, 1);
    for (const v of ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'skip', 'rev', 'draw2']) assert.equal(own.filter((x) => x.v === v).length, 2, c + v);
  }
  assert.equal(d.filter((x) => x.v === 'wild').length, 4);
  assert.equal(d.filter((x) => x.v === 'wild4').length, 4);
});

test('jugada legal: color, número o símbolo; comodín siempre; +4 solo sin cartas del color vigente', () => {
  const top = { c: 'r', v: '5' }, cards = (...x) => x.map(mk);
  assert.equal(factory.playable(mk('r9'), cards('r9'), top, 'r'), true, 'mismo color');
  assert.equal(factory.playable(mk('y5'), cards('y5'), top, 'r'), true, 'mismo número');
  assert.equal(factory.playable(mk('y6'), cards('y6'), top, 'r'), false, 'nada en común');
  assert.equal(factory.playable(mk('yskip'), cards('yskip'), { c: 'r', v: 'skip' }, 'r'), true, 'mismo símbolo');
  assert.equal(factory.playable(mk('wwild'), cards('wwild', 'r1'), top, 'r'), true, 'comodín con cartas del color');
  assert.equal(factory.playable(mk('wwild4'), cards('wwild4', 'r1'), top, 'r'), false, '+4 teniendo el color');
  assert.equal(factory.playable(mk('wwild4'), cards('wwild4', 'y1'), top, 'r'), true, '+4 sin el color');
  assert.equal(factory.playable(mk('gdraw2'), cards('gdraw2'), { c: 'w', v: 'wild' }, 'g'), true, 'sobre comodín rige el color elegido');
  assert.equal(factory.playable(mk('r5'), cards('r5'), { c: 'w', v: 'wild4' }, 'g'), false, 'sobre comodín no vale otro color');
});

test('puntos de las cartas que quedan: número, 20 las de acción, 50 los comodines', () => {
  assert.equal(factory.cardPoints(mk('r7')), 7);
  for (const c of ['rskip', 'brev', 'gdraw2']) assert.equal(factory.cardPoints(mk(c)), 20);
  for (const c of ['wwild', 'wwild4']) assert.equal(factory.cardPoints(mk(c)), 50);
});

test('al repartir: 7 cartas c/u, la primera del descarte es un número y fija el color', () => {
  const real = factory(db);
  const us = [user(), user(), user()];
  for (const u of us) real.act(u.token, { a: 'join' });
  assert.equal(real.act(us[0].token, { a: 'start' }), null); // mazo mezclado de verdad
  const v = real.view(us[0].token);
  assert.equal(v.hand.length, 7);
  assert.deepEqual(v.players.map((p) => p.n), [7, 7, 7]);
  assert.equal(v.deckN, 108 - 21 - 1);
  assert.match(v.top.v, /^\d$/);
  assert.equal(v.color, v.top.c);
  assert.ok([0, 1, 2].includes(v.turn), 'empieza alguien de la mesa (lo sortea el server)');
  const total = us.reduce((a, u) => a + real.view(u.token).hand.length, 0);
  assert.equal(total, 21);
});

test('privacidad: la view nunca trae manos ajenas ni el orden del mazo', () => {
  const g = game([hand7('r1'), hand7('y1'), hand7('g1')], 'r9');
  const raw = JSON.stringify(g.V(g.us[0]));
  assert.ok(!raw.includes('"y1_') && !raw.includes('"g1_'), 'no hay cartas ajenas');
  assert.ok(!('deck' in g.V(g.us[0])));
  assert.equal(g.V(g.us[1]).hand.length, 7);
});

test('turno: no se juega ni se roba fuera de turno; carta inválida o ajena se rechaza', () => {
  const g = game([hand7('r1'), hand7('r2'), hand7('r3')], 'r9');
  assert.match(g.play(g.us[1], 'r2'), /No es tu turno/);
  assert.match(g.act(g.us[1], 'draw'), /No es tu turno/);
  assert.match(g.act(g.us[1], 'pass'), /No es tu turno/);
  assert.match(g.act(g.us[0], 'play', { card: 'inventada' }), /Carta inválida/);
  assert.match(g.act(g.us[0], 'play', { card: g.id(g.us[1], 'r2') }), /Carta inválida/);
  assert.equal(g.play(g.us[0], 'r1'), null);
});

test('no se puede jugar una carta que no coincide', () => {
  const g = game([hand7('y6'), hand7('r2'), hand7('r3')], 'r9');
  assert.match(g.play(g.us[0], 'y6'), /no se puede jugar/);
  assert.equal(g.V(g.us[0]).hand.length, 7);
  assert.equal(g.V(g.us[0]).turn, 0);
});

test('un número del mismo valor y otro color es jugable', () => {
  const g = game([hand7('y9'), hand7('r2'), hand7('r3')], 'r9');
  assert.deepEqual(g.V(g.us[0]).playable, [g.id(g.us[0], 'y9')]);
  assert.equal(g.play(g.us[0], 'y9'), null);
  assert.equal(g.V(g.us[1]).color, 'y');
});

test('Salto: el siguiente pierde el turno', () => {
  const g = game([hand7('rskip'), hand7('r2'), hand7('r3')], 'r9');
  assert.equal(g.play(g.us[0], 'rskip'), null);
  assert.equal(g.V(g.us[2]).turn, 2);
});

test('Reversa con 3 jugadores: cambia el sentido', () => {
  const g = game([hand7('rrev'), hand7('r2'), hand7('r3')], 'r9');
  assert.equal(g.play(g.us[0], 'rrev'), null);
  assert.equal(g.V(g.us[0]).dir, -1);
  assert.equal(g.V(g.us[0]).turn, 2, 'ahora juega el que estaba antes');
  assert.equal(g.play(g.us[2], 'r3'), null);
  assert.equal(g.V(g.us[0]).turn, 1);
});

test('Reversa con 2 jugadores actúa como Salto', () => {
  const g = game([hand7('rrev'), hand7('r2')], 'r9');
  assert.equal(g.play(g.us[0], 'rrev'), null);
  assert.equal(g.V(g.us[0]).turn, 0, 'vuelve a jugar el mismo');
});

test('+2: el siguiente roba 2 y pierde el turno', () => {
  const g = game([hand7('rdraw2'), hand7('r2'), hand7('r3')], 'r9', ['b8', 'b9']);
  assert.equal(g.play(g.us[0], 'rdraw2'), null);
  assert.equal(g.V(g.us[1]).hand.length, 9);
  assert.equal(g.V(g.us[0]).turn, 2);
});

test('+2 no se acumula: se puede jugar otro +2 pero el castigo ya se robó', () => {
  const g = game([hand7('rdraw2'), hand7('r2'), hand7('gdraw2')], 'r9', ['b8', 'b9', 'b8', 'b9']);
  g.play(g.us[0], 'rdraw2');
  assert.equal(g.V(g.us[1]).hand.length, 9, 'robó 2 sin poder devolver el +2');
  assert.equal(g.V(g.us[2]).turn, 2);
});

test('Comodín: exige elegir un color válido y ese color rige', () => {
  const g = game([hand7('wwild'), hand7('g2'), hand7('r3')], 'r9');
  assert.match(g.play(g.us[0], 'wwild'), /Elegí un color/);
  assert.match(g.play(g.us[0], 'wwild', 'x'), /Elegí un color/);
  assert.equal(g.play(g.us[0], 'wwild', 'g'), null);
  assert.equal(g.V(g.us[1]).color, 'g');
  assert.deepEqual(g.V(g.us[1]).playable, [g.id(g.us[1], 'g2')]);
  assert.equal(g.V(g.us[1]).top.v, 'wild');
});

test('Comodín +4: ilegal con cartas del color vigente, legal sin ellas; roba 4 y saltea', () => {
  const g1 = game([hand7('wwild4', 'r1'), hand7('r2'), hand7('r3')], 'r9');
  assert.match(g1.play(g1.us[0], 'wwild4', 'g'), /solo se juega si no tenés cartas del color/);
  assert.equal(g1.V(g1.us[0]).hand.length, 7);
  const g2 = game([hand7('wwild4', ...FILL.slice(0, 6)), hand7('r2'), hand7('r3')], 'r9', ['b8', 'b9', 'b8', 'b9']);
  assert.equal(g2.play(g2.us[0], 'wwild4', 'g'), null);
  assert.equal(g2.V(g2.us[1]).hand.length, 11);
  assert.equal(g2.V(g2.us[0]).turn, 2);
  assert.equal(g2.V(g2.us[0]).color, 'g');
});

test('robar: una carta; si se puede jugar queda para jugarla o pasar; si no, se pasa solo', () => {
  const g = game([hand7(...FILL), hand7('r2'), hand7('r3')], 'r9', ['r6', 'b8']);
  assert.equal(g.V(g.us[0]).canDraw, true);
  assert.equal(g.act(g.us[0], 'draw'), null);
  const v = g.V(g.us[0]);
  assert.equal(v.hand.length, 8);
  assert.equal(v.turn, 0, 'sigue su turno porque la robada es jugable');
  assert.equal(v.canPass, true);
  assert.equal(v.canDraw, false);
  assert.match(g.act(g.us[0], 'draw'), /Ya robaste/);
  assert.match(g.play(g.us[0], 'y1'), /Solo podés jugar la carta que robaste/);
  assert.equal(g.act(g.us[0], 'pass'), null);
  assert.equal(g.V(g.us[1]).turn, 1);
  // robar una carta que NO se puede jugar termina el turno solo
  const g2 = game([hand7(...FILL), hand7('r2'), hand7('r3')], 'r9', ['b8']);
  g2.act(g2.us[0], 'draw');
  assert.equal(g2.V(g2.us[0]).turn, 1);
});

test('pasar sin haber robado no se puede; la carta robada sí se puede jugar', () => {
  const g = game([hand7(...FILL), hand7('r2'), hand7('r3')], 'r9', ['r6']);
  assert.match(g.act(g.us[0], 'pass'), /Primero robá/);
  g.act(g.us[0], 'draw');
  assert.equal(g.play(g.us[0], 'r6'), null);
  assert.equal(g.V(g.us[0]).hand.length, 7);
});

test('con el mazo vacío robar no rompe: se pasa el turno', () => {
  const g = game([hand7(...FILL), hand7('r2'), hand7('r3')], 'r9', []);
  assert.equal(g.act(g.us[0], 'draw'), null);
  assert.equal(g.V(g.us[0]).turn, 1);
  assert.equal(g.V(g.us[0]).hand.length, 7);
});

test('UNO: con 2 cartas o menos; con 3 o más se rechaza', () => {
  const g = game([hand7('r1'), hand7('r2'), hand7('r3')], 'r9');
  assert.match(g.act(g.us[0], 'uno'), /2 cartas o menos/);
  assert.equal(g.V(g.us[0]).canUno, false);
});

// Partida de 2 donde el jugador 0 baja de a una carta roja y el 1 solo puede robar cartas que no sirven.
const run2 = (extra = {}) => game([['r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7'], ['b8', 'b9', 'b8', 'b9', 'b8', 'b9', 'b8']], 'r0', ['b8', 'b9', 'b8', 'b9', 'b8', 'b9', 'b8', 'b9'], extra);
async function bajar(g, hasta, { uno = false } = {}) { // juega r1.. mientras al 0 le queden más de `hasta` cartas
  const codes = ['r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7'];
  for (let k = 0; g.V(g.us[0]).hand.length > hasta; k++) {
    if (uno && g.V(g.us[0]).hand.length === 2) assert.equal(g.act(g.us[0], 'uno'), null);
    assert.equal(g.play(g.us[0], codes[k]), null);
    if (g.V(g.us[0]).phase !== 'playing' || g.V(g.us[0]).hand.length <= hasta) return; // sin robar: la caza sigue abierta
    assert.equal(g.act(g.us[1], 'draw'), null);
  }
}

test('quedarse con 1 carta sin cantar UNO: se puede cazar (tras una breve espera) y roba 2', async () => {
  const g = run2();
  await bajar(g, 1);
  assert.equal(g.V(g.us[0]).hand.length, 1);
  assert.equal(g.V(g.us[1]).catchName, g.V(g.us[0]).players[0].name);
  assert.equal(g.V(g.us[0]).catchName, null, 'nadie se caza a sí mismo');
  assert.match(g.act(g.us[0], 'catch'), /No podés cazarte/);
  assert.match(g.act(g.us[1], 'catch'), /Esperá un momento/);
  await sleep(700);
  assert.equal(g.act(g.us[1], 'catch'), null);
  assert.equal(g.V(g.us[0]).hand.length, 3);
  assert.match(g.act(g.us[1], 'catch'), /No hay a quién cazar/);
});

test('cantar UNO a tiempo evita la caza, antes (con 2) o después de jugar la penúltima', async () => {
  const a = run2();
  await bajar(a, 1, { uno: true });
  assert.equal(a.V(a.us[1]).catchName, null);
  assert.match(a.act(a.us[1], 'catch'), /No hay a quién cazar/);
  const b = run2();
  await bajar(b, 1);
  assert.equal(b.act(b.us[0], 'uno'), null, 'canta justo después de jugar');
  await sleep(700);
  assert.match(b.act(b.us[1], 'catch'), /No hay a quién cazar/);
  assert.equal(b.V(b.us[0]).hand.length, 1);
});

test('la caza vence cuando el siguiente jugador actúa', async () => {
  const g = run2();
  await bajar(g, 1);
  await sleep(700);
  g.act(g.us[1], 'draw'); // el siguiente ya actuó
  assert.match(g.act(g.us[1], 'catch'), /No hay a quién cazar/);
});

test('ganar: vaciar la mano termina la partida aunque sea con carta de acción; no se juega más', async () => {
  const g = game([['rdraw2', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7'], ['b8', 'b9', 'b8', 'b9', 'b8', 'b9', 'b8']], 'r0', ['b8', 'b9', 'b8', 'b9', 'b8', 'b9', 'b8', 'b9', 'b8']);
  for (const code of ['r2', 'r3', 'r4', 'r5', 'r6', 'r7']) { assert.equal(g.play(g.us[0], code), null); g.act(g.us[1], 'draw'); }
  assert.equal(g.act(g.us[0], 'uno'), null);
  const antes = g.V(g.us[1]).hand.length;
  assert.equal(g.play(g.us[0], 'rdraw2'), null);
  const v = g.V(g.us[1]);
  assert.equal(v.phase, 'over');
  assert.equal(v.final.winner, g.V(g.us[0]).players[0].name);
  assert.equal(v.hand.length, antes, 'el +2 final ya no se aplica');
  assert.match(g.act(g.us[1], 'draw'), /No hay partida/);
  assert.deepEqual(v.final.players.map((p) => p.cards).sort(), [0, antes]);
});

test('apuesta: se descuenta al empezar y el ganador humano cobra el pozo completo', async () => {
  const g = run2({ bet: 100 });
  assert.equal(db.byId(g.us[0].token).balance, 900);
  assert.equal(db.byId(g.us[1].token).balance, 900);
  assert.equal(g.V(g.us[0]).pot, 200);
  await bajar(g, 0, { uno: true });
  assert.equal(g.V(g.us[0]).phase, 'over');
  assert.equal(db.byId(g.us[0].token).balance, 1100);
  assert.equal(db.byId(g.us[1].token).balance, 900);
  assert.equal(g.V(g.us[0]).final.paid, 200);
});

test('apuesta con bots: el pozo cuenta a los bots (la casa), y si gana un humano cobra todo', async () => {
  const g = game([['r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7'], ['b8', 'b9', 'b8', 'b9', 'b8', 'b9', 'b8']], 'r0', ['b8', 'b9', 'b8', 'b9', 'b8', 'b9', 'b8', 'b9'], { bet: 50, bots: 1, humans: 1 });
  assert.equal(g.V(g.us[0]).pot, 100);
  assert.equal(db.byId(g.us[0].token).balance, 950);
  for (const code of ['r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7']) {
    if (code === 'r7') g.act(g.us[0], 'uno');
    assert.equal(g.play(g.us[0], code), null);
    if (code !== 'r7') await until(() => g.V(g.us[0]).turn === 0, 'el bot juega');
  }
  assert.equal(g.V(g.us[0]).phase, 'over');
  assert.equal(db.byId(g.us[0].token).balance, 1050, 'cobra 100 (50 propios + 50 de la casa)');
});

test('cancelar a medias devuelve las apuestas; no se devuelve dos veces', () => {
  const g = game([hand7('r1'), hand7('r2')], 'r9', [], { bet: 80 });
  assert.equal(db.byId(g.us[0].token).balance, 920);
  assert.match(g.act(g.us[1], 'reset'), /Solo el host/);
  assert.equal(g.act(g.us[0], 'reset'), null);
  assert.equal(db.byId(g.us[0].token).balance, 1000);
  assert.equal(db.byId(g.us[1].token).balance, 1000);
  assert.equal(g.act(g.us[0], 'reset'), null);
  assert.equal(db.byId(g.us[0].token).balance, 1000);
  assert.equal(g.V(g.us[0]).phase, 'lobby');
});

test('salas: permisos del host, límites y partida en curso', () => {
  const U = factory(db);
  const us = Array.from({ length: 11 }, () => user());
  const act = (u, a, x = {}) => U.act(u.token, { a, ...x });
  for (const u of us.slice(0, 10)) assert.equal(act(u, 'join'), null);
  assert.match(act(us[10], 'join'), /Sala llena/);
  assert.match(act(us[1], 'bet', { amount: 10 }), /Solo el host/);
  assert.match(act(us[1], 'start'), /Solo el host/);
  assert.match(act(us[0], 'bet', { amount: -1 }), /Apuesta inválida/);
  assert.match(act(us[0], 'bet', { amount: 100001 }), /Apuesta inválida/);
  assert.match(act(us[0], 'bots', { n: 1 }), /inválida/, 'ya hay 10 humanos');
  assert.equal(act(us[9], 'leave'), null);
  assert.equal(act(us[0], 'bots', { n: 1 }), null);
  assert.match(act(us[10], 'join'), /Sala llena/, 'el bot ocupa el lugar');
  assert.equal(act(us[0], 'start'), null);
  assert.match(act(us[10], 'join'), /Partida en curso/);
  assert.match(act(us[1], 'leave'), /Partida en curso/);
  assert.match(act(us[10], 'draw'), /No estás en la sala/);
  assert.equal(act(us[0], 'reset'), null);
});

test('empezar: mínimo 2 jugadores (con bots) y saldo suficiente para la apuesta', () => {
  const U = factory(db), a = user(), b = user(30);
  U.act(a.token, { a: 'join' });
  assert.match(U.act(a.token, { a: 'start' }), /al menos 2/);
  U.act(a.token, { a: 'bots', n: 1 });
  U.act(a.token, { a: 'bet', amount: 100 });
  assert.equal(U.act(a.token, { a: 'start' }), null, 'solo y con un bot');
  U.act(a.token, { a: 'reset' });
  U.act(b.token, { a: 'join' });
  assert.match(U.act(a.token, { a: 'start' }), /no tiene saldo/);
  assert.equal(db.byId(a.token).balance, 1000, 'nada se descontó');
});

test('tiempo: si el jugador no actúa roba una carta y pierde el turno; a la 3ª seguida un bot lo reemplaza', async () => {
  process.env.UNO_TURN_MS = '250';
  try {
    const g = game([hand7(...FILL), hand7('r2'), hand7('r3')], 'r9', ['b8', 'b9', 'b8', 'b9', 'b8', 'b9', 'b8', 'b9']);
    await until(() => g.V(g.us[0]).hand.length === 8, 'timeout', 3000);
    assert.notEqual(g.V(g.us[0]).turn, 0);
    assert.equal(g.V(g.us[0]).players[0].auto, false, 'un solo timeout todavía no lo pasa a automático');
    await until(() => g.V(g.us[0]).players[0].auto, 'pasa a automático', 8000);
    assert.equal(g.V(g.us[0]).players[0].auto, true);
  } finally { process.env.UNO_TURN_MS = '60000'; }
});

test('bots: juegan solos con cartas legales y la partida avanza', async () => {
  const g = game([hand7('r1'), hand7('r2'), hand7('r3')], 'r9', ['b8', 'b9', 'b8', 'b9', 'b8', 'b9', 'b8', 'b9'], { bots: 2, humans: 1 });
  assert.equal(g.play(g.us[0], 'r1'), null);
  await until(() => g.V(g.us[0]).turn === 0, 'vuelve a jugar el humano', 4000);
  const v = g.V(g.us[0]);
  assert.deepEqual(v.players.map((p) => p.bot), [false, true, true]);
  assert.ok(v.players[1].n !== 7 || v.players[2].n !== 7, 'los bots jugaron o robaron');
  assert.ok(v.log.some((l) => /juega|roba/.test(l)));
});

test('partidas completas al azar: nunca se aceptan jugadas ilegales y se conserva el mazo', async () => {
  for (let round = 0; round < 15; round++) {
    const U = factory(db), us = [user(), user(), user()];
    const act = (u, a, x = {}) => U.act(u.token, { a, ...x });
    for (const u of us) act(u, 'join');
    assert.equal(act(us[0], 'start'), null);
    for (let step = 0; step < 600; step++) {
      const v0 = U.view(us[0].token);
      if (v0.phase === 'over') break;
      const me = us[v0.turn], v = U.view(me.token);
      // ninguna carta fuera de `playable` debe aceptarse
      for (const c of v.hand) if (!v.playable.includes(c.id)) assert.notEqual(act(me, 'play', { card: c.id, color: 'r' }), null, `aceptó ${c.c}${c.v} ilegal`);
      assert.equal(U.view(me.token).hand.length, v.hand.length, 'rechazar no cambia la mano');
      if (v.playable.length) {
        const cid = v.playable[step % v.playable.length], card = v.hand.find((c) => c.id === cid);
        const before = us.map((u) => U.view(u.token).hand.length);
        if (U.view(me.token).hand.length <= 2) act(me, 'uno');
        assert.equal(act(me, 'play', { card: cid, color: ['r', 'y', 'g', 'b'][step % 4] }), null);
        const after = us.map((u) => U.view(u.token).hand.length);
        assert.equal(after[v0.turn], before[v0.turn] - 1, 'bajó exactamente una carta');
        const vv = U.view(us[0].token);
        if (vv.phase === 'over') break;
        if (card.v === 'rev' && us.length > 2) assert.equal(vv.dir, -v.dir);
        const nxt = (v0.turn + v.dir * (card.v === 'rev' ? -1 : 1) + 3) % 3;
        if (card.v === 'draw2') assert.equal(after[nxt], before[nxt] + 2);
        if (card.v === 'wild4') assert.equal(after[nxt], before[nxt] + 4);
      } else {
        assert.equal(act(me, 'draw'), null);
        if (U.view(me.token).canPass) assert.equal(act(me, 'pass'), null);
      }
      const total = us.reduce((a, u) => a + U.view(u.token).hand.length, 0);
      assert.ok(total + U.view(us[0].token).deckN <= 107, 'cartas conservadas (el resto está en el descarte)');
    }
  }
});

test('servidor real: plugin montado en /g/uno, me.in y flujo básico por HTTP', async () => {
  const S = await startServer('uno-http', { UNO_BOT_MS: '30' });
  try {
    const a = await S.login('Ana'), b = await S.login('Beto');
    const act = (id, body) => S.post('/g/uno/act', { id, ...body });
    assert.equal((await act(a, { a: 'join' })).s, 200);
    assert.equal((await act(b, { a: 'join' })).s, 200);
    assert.equal((await S.get('/me?id=' + a)).j.in, 'uno');
    assert.equal((await act(b, { a: 'start' })).s, 400);
    assert.equal((await act(a, { a: 'start' })).s, 200);
    const v = (await S.get('/g/uno/state?id=' + a)).j;
    assert.equal(v.phase, 'playing');
    assert.equal(v.hand.length, 7);
    assert.equal((await act(a, { a: 'inventada' })).s, 400);
    assert.equal((await S.get('/g/uno/state?id=nadie')).s, 200);
    assert.equal((await S.get('/g/nada/state')).s, 404);
  } finally { await S.stop(); }
});

// ---------- reglas de la casa (configurables por el host en el lobby; apagadas = reglas oficiales) ----------
const REST = ['b8', 'b9', 'b8', 'b9', 'b8', 'b9', 'b8', 'b9'];

test('casa: por defecto nada se apila (reglas oficiales)', () => {
  const g = game([hand7('rdraw2'), hand7('gdraw2'), hand7('r3')], 'r9', REST);
  assert.deepEqual(g.V(g.us[0]).rules, { s2: false, s4: false, cross: false, any4: false });
  g.play(g.us[0], 'rdraw2');
  assert.equal(g.V(g.us[1]).hand.length, 9, 'robó 2 sin poder devolver');
  assert.equal(g.V(g.us[0]).pend, null);
});

test('casa s2: +2 sobre +2 se acumula; solo responden cartas que suman; quien no puede roba todo y pierde el turno', () => {
  const g = game([hand7('rdraw2'), hand7('gdraw2', 'r2'), hand7('r3')], 'r9', REST, { rules: ['s2'] });
  assert.equal(g.play(g.us[0], 'rdraw2'), null);
  let v = g.V(g.us[1]);
  assert.equal(v.hand.length, 7, 'todavía no robó: puede responder');
  assert.deepEqual(v.pend, { n: 2, kind: 'draw2' });
  assert.equal(v.turn, 1);
  assert.deepEqual(v.playable, [g.id(g.us[1], 'gdraw2')], 'solo el +2 sirve');
  assert.match(g.play(g.us[1], 'r2'), /pendiente/);
  assert.equal(g.play(g.us[1], 'gdraw2'), null);
  assert.equal(g.V(g.us[2]).hand.length, 11, 'el 3º roba 2+2=4');
  assert.equal(g.V(g.us[0]).pend, null);
  assert.equal(g.V(g.us[0]).turn, 0, 'el 3º pierde el turno');
  assert.equal(g.V(g.us[0]).color, 'g');
});

test('casa s2: se puede rendirse y robar lo acumulado con "robar"', () => {
  const g = game([hand7('rdraw2'), hand7('gdraw2', 'r2'), hand7('r3')], 'r9', REST, { rules: ['s2'] });
  g.play(g.us[0], 'rdraw2');
  assert.equal(g.V(g.us[1]).canDraw, true);
  assert.equal(g.act(g.us[1], 'draw'), null);
  assert.equal(g.V(g.us[1]).hand.length, 9);
  assert.equal(g.V(g.us[0]).pend, null);
  assert.equal(g.V(g.us[0]).turn, 2, 'perdió el turno');
});

test('casa s2: activar solo +2 no habilita +4 sobre +4 ni cruzar', () => {
  const g = game([hand7('rdraw2', 'wwild4'), hand7('gdraw2'), hand7('r3')], 'r9', REST, { rules: ['s2'] });
  g.play(g.us[0], 'rdraw2');
  assert.deepEqual(g.V(g.us[1]).playable, [g.id(g.us[1], 'gdraw2')]);
  const h = game([hand7('wwild4', ...FILL.slice(0, 6)), hand7('wwild4', 'gdraw2'), hand7('r3')], 'r9', REST, { rules: ['s2'] });
  h.play(h.us[0], 'wwild4', 'g');
  assert.equal(h.V(h.us[1]).pend, null, 'sin s4/cruzado no hay a quién responder: roba 4');
  assert.equal(h.V(h.us[1]).hand.length, 11);
});

test('casa s4: +4 sobre +4 (aunque tenga cartas del color)', () => {
  const g = game([hand7('wwild4', ...FILL.slice(0, 6)), hand7('wwild4', 'g1', 'gdraw2'), hand7('r3')], 'r9', REST, { rules: ['s4'] });
  assert.equal(g.play(g.us[0], 'wwild4', 'g'), null);
  assert.deepEqual(g.V(g.us[1]).pend, { n: 4, kind: 'wild4' });
  assert.deepEqual(g.V(g.us[1]).playable, [g.id(g.us[1], 'wwild4')], 'el +2 no sirve sin cruzado');
  assert.equal(g.play(g.us[1], 'wwild4', 'b'), null);
  assert.equal(g.V(g.us[2]).hand.length, 15, '7 + 4 + 4');
  assert.equal(g.V(g.us[0]).color, 'b');
});

test('casa cross: +4 sobre +2 y +2 sobre +4, sumando', () => {
  const g = game([hand7('rdraw2'), hand7('wwild4', 'r2'), hand7('gdraw2', 'r3')], 'r9', REST, { rules: ['cross'] });
  g.play(g.us[0], 'rdraw2');
  assert.deepEqual(g.V(g.us[1]).playable, [g.id(g.us[1], 'wwild4')], '+4 sobre +2: sirve aunque tenga rojo');
  assert.equal(g.play(g.us[1], 'wwild4', 'g'), null);
  assert.deepEqual(g.V(g.us[2]).pend, { n: 6, kind: 'wild4' });
  assert.deepEqual(g.V(g.us[2]).playable, [g.id(g.us[2], 'gdraw2')], '+2 sobre +4');
  assert.equal(g.play(g.us[2], 'gdraw2'), null);
  assert.equal(g.V(g.us[0]).hand.length, 7 - 1 + 8, 'el 1º roba 2+4+2');
  assert.equal(g.V(g.us[0]).turn, 1, 'el 1º pierde el turno');
});

test('casa any4: el +4 se puede jugar aunque tengas cartas del color vigente', () => {
  const g1 = game([hand7('wwild4', 'r1'), hand7('r2'), hand7('r3')], 'r9', REST);
  assert.ok(!g1.V(g1.us[0]).playable.includes(g1.id(g1.us[0], 'wwild4')));
  const g = game([hand7('wwild4', 'r1'), hand7('r2'), hand7('r3')], 'r9', REST, { rules: ['any4'] });
  assert.ok(g.V(g.us[0]).playable.includes(g.id(g.us[0], 'wwild4')));
  assert.equal(g.play(g.us[0], 'wwild4', 'y'), null);
  assert.equal(g.V(g.us[1]).hand.length, 11);
});

test('casa: solo el host cambia reglas y ritmo, y solo en el lobby; valores inválidos se rechazan', () => {
  const g = game([hand7('r1'), hand7('r2')], 'r9', REST);
  assert.match(g.act(g.us[0], 'rules', { key: 's2', value: true }), /lobby/, 'en juego no se cambia');
  const U = factory(db), us = [user(), user()];
  const act = (u, a, x = {}) => U.act(u.token, { a, ...x });
  for (const u of us) act(u, 'join');
  assert.match(act(us[1], 'rules', { key: 's2', value: true }), /Solo el host/);
  assert.match(act(us[1], 'pace', { value: 'slow' }), /Solo el host/);
  assert.match(act(us[0], 'rules', { key: 'inventada', value: true }), /inválida/);
  assert.match(act(us[0], 'pace', { value: 'turbo' }), /inválido/);
  assert.equal(act(us[0], 'rules', { key: 's2', value: true }), null);
  assert.equal(act(us[0], 'pace', { value: 'slow' }), null);
  const v = U.view(us[0].token);
  assert.equal(v.rules.s2, true); assert.equal(v.pace, 'slow');
  assert.equal(U.view(us[1].token).rules.s2, true, 'todos ven las reglas');
});

test('casa: si no responde al castigo pendiente, por tiempo roba todo', async () => {
  process.env.UNO_TURN_MS = '250';
  try {
    const g = game([hand7('rdraw2'), hand7('gdraw2', 'r2'), hand7('r3')], 'r9', REST, { rules: ['s2'] });
    g.play(g.us[0], 'rdraw2');
    await until(() => g.V(g.us[1]).hand.length === 9, 'robó el castigo por tiempo', 3000);
    assert.equal(g.V(g.us[0]).pend, null);
  } finally { process.env.UNO_TURN_MS = '60000'; }
});

test('casa: voces del server — frases para jugadas especiales y UNO', () => {
  const g = game([hand7('rskip', 'r1'), hand7('r2'), hand7('r3')], 'r9', REST);
  g.play(g.us[0], 'rskip');
  const say = g.V(g.us[0]).say;
  assert.equal(say.length, 1);
  assert.equal(say[0].t, '¡Salto!');
  assert.equal(say[0].s, 0);
  g.act(g.us[2], 'uno');
  assert.ok(g.V(g.us[0]).say.every((x, i, a) => i === 0 || x.n > a[i - 1].n), 'numeración creciente');
});

test('casa: partidas completas al azar con todas las reglas — jugadas legales, castigos acumulados y mazo conservado', () => {
  for (let round = 0; round < 15; round++) {
    const U = factory(db), us = [user(), user(), user(), user()];
    const act = (u, a, x = {}) => U.act(u.token, { a, ...x });
    for (const u of us) act(u, 'join');
    for (const key of ['s2', 's4', 'cross', 'any4']) act(us[0], 'rules', { key, value: true });
    assert.equal(act(us[0], 'start'), null);
    for (let step = 0; step < 900; step++) {
      const v0 = U.view(us[0].token);
      if (v0.phase === 'over') break;
      const me = us[v0.turn], v = U.view(me.token);
      for (const c of v.hand) if (!v.playable.includes(c.id)) assert.notEqual(act(me, 'play', { card: c.id, color: 'r' }), null, `aceptó ${c.c}${c.v} ilegal`);
      if (v.pend) for (const c of v.hand) assert.equal(v.playable.includes(c.id), c.v === 'draw2' || c.v === 'wild4', 'con castigo pendiente solo +2/+4');
      if (v.playable.length) {
        if (v.hand.length <= 2) act(me, 'uno');
        assert.equal(act(me, 'play', { card: v.playable[step % v.playable.length], color: ['r', 'y', 'g', 'b'][step % 4] }), null);
      } else {
        const before = v.hand.length;
        assert.equal(act(me, 'draw'), null);
        if (v.pend) assert.equal(U.view(me.token).hand.length, before + v.pend.n, 'roba todo lo acumulado');
        if (U.view(me.token).canPass) assert.equal(act(me, 'pass'), null);
      }
      const total = us.reduce((a, u) => a + U.view(u.token).hand.length, 0);
      assert.ok(total + U.view(us[0].token).deckN <= 107);
    }
  }
});
