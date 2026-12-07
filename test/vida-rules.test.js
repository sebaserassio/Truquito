// Reglas de "La Vida" (juego de tablero): lógica pura (movimiento, alquileres, construcción, hipotecas, quiebra, cartas,
// intercambios), flujo de turnos dentro del mismo proceso (con dados controlados) y partidas contra `node server.js`
// (permisos, apuestas/pozo, privacidad de la vista, timeouts y persistencia).
Object.assign(process.env, { VIDA_STEP_MS: '2', VIDA_TURN_MS: '60000', BOT_SPEED: '0.02' });
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { inProcessDb, rigRandom, startServer, until, sleep, tmpFile, rmData } = require('./helpers');

const db = inProcessDb('vida-unit');
const V = require('../games/vida');
const { BOARD, GSQ, SALARY } = V;
const rnd = rigRandom();
const files = [];
test.after(() => { rnd.restore(); files.forEach(rmData); });

const idx = (name) => BOARD.findIndex((s) => s.n === name);
const S2 = (n = 2) => V.newState(Array.from({ length: n }, (_, k) => ({ name: 'J' + k })));
const give = (S, i, ...sqs) => sqs.forEach((sq) => { S.own[sq] = i; });
const giveGroup = (S, i, g) => give(S, i, ...GSQ[g]);

// ---------------------------------------------------------------- datos
test('tablero: 40 casilleros con la composición pedida', () => {
  assert.equal(BOARD.length, 40);
  const n = (t) => BOARD.filter((s) => s.t === t).length;
  assert.deepEqual([n('prop'), n('trans'), n('serv'), n('tax'), n('suerte'), n('imprevisto'), n('go'), n('jail'), n('free'), n('gojail')], [22, 4, 2, 2, 3, 3, 1, 1, 1, 1]);
  assert.equal(Object.keys(GSQ).length, 8);
  assert.equal(BOARD[0].t, 'go'); assert.equal(BOARD[10].t, 'jail'); assert.equal(BOARD[20].t, 'free'); assert.equal(BOARD[30].t, 'gojail');
  const names = BOARD.map((s) => s.n).filter((x) => !['Suerte', 'Imprevisto'].includes(x));
  assert.equal(new Set(names).size, names.length, 'nombres únicos');
  for (const s of BOARD.filter((s) => s.t === 'prop')) {
    assert.equal(s.r.length, 6);
    assert.ok(s.r.every((x, k) => k === 0 || x > s.r[k - 1]), 'alquiler creciente en ' + s.n);
    assert.equal(s.p % 10, 0, 'precio redondo (hipoteca entera)');
  }
});
test('mazos: 16 cartas de Suerte y 16 de Imprevisto, cada mazo con una carta de salir libre', () => {
  assert.equal(V.SUERTE.length, 16); assert.equal(V.IMPREVISTO.length, 16);
  for (const d of ['suerte', 'imprevisto']) {
    assert.equal(V.CARDS[d].filter((c) => c.k === 'jcard').length, 1);
    assert.ok(V.CARDS[d].every((c) => c.t && c.t.length > 10));
  }
  const kinds = new Set([...V.SUERTE, ...V.IMPREVISTO].map((c) => c.k));
  for (const k of ['gain', 'pay', 'goto', 'back', 'nearest', 'jail', 'jcard', 'repair']) assert.ok(kinds.has(k), 'hay cartas ' + k);
});

// ---------------------------------------------------------------- movimiento y sueldo
test('movimiento: cobra el sueldo al pasar y al caer en la Salida, no antes', () => {
  const S = S2();
  S.players[0].pos = 30;
  assert.equal(V.moveBy(S, 0, 5), 0); assert.equal(S.players[0].pos, 35); assert.equal(S.players[0].cash, 1500);
  assert.equal(V.moveBy(S, 0, 10), 1); assert.equal(S.players[0].pos, 5); assert.equal(S.players[0].cash, 1500 + SALARY);
  S.players[0].pos = 36;
  V.moveBy(S, 0, 4); assert.equal(S.players[0].pos, 0); assert.equal(S.players[0].cash, 1500 + 2 * SALARY, 'caer en Salida cobra');
  assert.equal(V.moveStep(S, 0, -1), false, 'retroceder no cobra'); assert.equal(S.players[0].pos, 39);
});

// ---------------------------------------------------------------- alquileres
test('alquiler: propiedad sin dueño o hipotecada no cobra', () => {
  const S = S2(); const sq = idx('Palermo');
  assert.equal(V.rent(S, sq), 0);
  give(S, 0, sq); assert.equal(V.rent(S, sq), BOARD[sq].r[0]);
  S.mort[sq] = true; assert.equal(V.rent(S, sq), 0);
});
test('alquiler: se duplica solo con el barrio completo y sin construcciones; con construcciones paga la escala', () => {
  const S = S2(); const [a, b, c] = GSQ.norte;
  give(S, 0, a, b);
  assert.equal(V.rent(S, a), BOARD[a].r[0], 'barrio incompleto: base');
  give(S, 0, c);
  assert.equal(V.rent(S, a), BOARD[a].r[0] * 2, 'barrio completo: doble');
  S.lvl[a] = 1; S.lvl[b] = 1; S.lvl[c] = 1;
  for (let l = 1; l <= 5; l++) { S.lvl[a] = l; assert.equal(V.rent(S, a), BOARD[a].r[l], 'nivel ' + l); }
  S.lvl[a] = 0; S.lvl[b] = 0; S.lvl[c] = 0; S.mort[b] = true;
  assert.equal(V.rent(S, a), BOARD[a].r[0] * 2, 'una hipotecada del barrio no quita el doble a las demás');
});
test('alquiler: transportes según cuántos tiene el dueño; servicios según dados', () => {
  const S = S2(); const T = [5, 15, 25, 35];
  const exp = [25, 50, 100, 200];
  T.forEach((sq, k) => { give(S, 0, sq); assert.equal(V.rent(S, 5), exp[k]); });
  assert.equal(V.rent(S, 5, 7, { double: true }), 400, 'carta: el doble');
  const [l, w] = [12, 28];
  give(S, 1, l); assert.equal(V.rent(S, l, 9), 36, '4 × dados con un servicio');
  give(S, 1, w); assert.equal(V.rent(S, l, 9), 90, '10 × dados con los dos');
  S.own[w] = 0; assert.equal(V.rent(S, l, 9), 36, 'si los dos servicios son de dueños distintos, 4×');
  assert.equal(V.rent(S, l, 9, { svc10: true }), 90, 'carta: 10 ×');
});

// ---------------------------------------------------------------- construcción
test('construir: exige el barrio completo, dinero y que no haya hipotecas', () => {
  const S = S2(); const [a, b, c] = GSQ.centro; const h = V.houseCost(a);
  give(S, 0, a, b);
  assert.match(V.build(S, 0, a), /todo el barrio/);
  give(S, 0, c);
  assert.equal(V.build(S, 1, a), 'No es tuya');
  assert.match(V.build(S, 0, 5), /Solo se construye en propiedades/);
  S.mort[c] = true; assert.match(V.build(S, 0, a), /hipotecada/); S.mort[c] = false;
  S.players[0].cash = h - 1; assert.match(V.build(S, 0, a), /alcanza/); assert.equal(S.lvl[a], 0);
  S.players[0].cash = 1000;
  assert.equal(V.build(S, 0, a), null); assert.equal(S.lvl[a], 1); assert.equal(S.players[0].cash, 1000 - h);
});
test('construir: parejo (nunca más de un nivel de diferencia) y hasta 4 casas + edificio grande', () => {
  const S = S2(); const [a, b, c] = GSQ.norte; giveGroup(S, 0, 'norte'); S.players[0].cash = 99999;
  assert.equal(V.build(S, 0, a), null);
  assert.match(V.build(S, 0, a), /parejo/, 'no se puede levantar dos veces la misma');
  assert.equal(V.build(S, 0, b), null); assert.equal(V.build(S, 0, c), null);
  assert.equal(V.build(S, 0, a), null); // a=2
  assert.match(V.build(S, 0, a), /parejo/);
  for (let r = 0; r < 6; r++) for (const sq of [b, c, a]) { V.build(S, 0, sq); assert.ok(Math.max(S.lvl[a], S.lvl[b], S.lvl[c]) - Math.min(S.lvl[a], S.lvl[b], S.lvl[c]) <= 1); }
  assert.deepEqual([S.lvl[a], S.lvl[b], S.lvl[c]], [5, 5, 5]);
  assert.match(V.build(S, 0, a), /edificio grande/);
});
test('vender construcciones: a la mitad del costo y parejo; hipotecar exige barrio sin construcciones', () => {
  const S = S2(); const [a, b, c] = GSQ.villas; giveGroup(S, 0, 'villas'); S.players[0].cash = 99999;
  for (const sq of [a, b, c, a]) V.build(S, 0, sq); // a=2, b=1, c=1
  assert.match(V.sell(S, 0, b), /parejo/);
  const cash = S.players[0].cash;
  assert.equal(V.sell(S, 0, a), null); assert.equal(S.players[0].cash, cash + V.houseCost(a) / 2);
  assert.match(V.mortgage(S, 0, a), /Vendé primero/);
  assert.equal(V.sell(S, 0, 1) && 'x', 'x', 'no es construible');
  for (const sq of [a, b, c]) assert.equal(V.sell(S, 0, sq), null);
  assert.match(V.sell(S, 0, a), /No tiene construcciones/);
  assert.equal(V.mortgage(S, 0, a), null);
});
test('hipotecar y deshipotecar: cobra la mitad del precio y devolver cuesta 10% más', () => {
  const S = S2(); const sq = idx('Recoleta'); give(S, 0, sq); S.players[0].cash = 0;
  assert.equal(V.mortgage(S, 0, sq), null); assert.equal(S.players[0].cash, 130); assert.equal(S.mort[sq], true);
  assert.match(V.mortgage(S, 0, sq), /Ya está hipotecada/);
  assert.match(V.unmortgage(S, 0, sq), /alcanza/);
  S.players[0].cash = 500;
  assert.equal(V.unmortgage(S, 0, sq), null); assert.equal(S.players[0].cash, 500 - Math.ceil(260 * 0.55)); assert.equal(S.mort[sq], false);
  assert.match(V.unmortgage(S, 0, sq), /No está hipotecada/);
  assert.equal(V.mortgage(S, 1, sq), 'No es tuya');
  give(S, 0, 5); assert.equal(V.mortgage(S, 0, 5), null, 'también transportes y servicios');
});

// ---------------------------------------------------------------- patrimonio, cárcel, quiebra
test('patrimonio y plata disponible vendiendo/hipotecando', () => {
  const S = S2(); giveGroup(S, 0, 'sur'); S.players[0].cash = 100;
  assert.equal(V.netWorth(S, 0), 100 + 120);
  assert.equal(V.raisable(S, 0), 60);
  S.lvl[GSQ.sur[0]] = 2; S.lvl[GSQ.sur[1]] = 2;
  assert.equal(V.netWorth(S, 0), 100 + 120 + 4 * 50);
  assert.equal(V.raisable(S, 0), 60 + 4 * 25);
  S.mort[GSQ.sur[0]] = true; S.lvl[GSQ.sur[0]] = 0; S.lvl[GSQ.sur[1]] = 0;
  assert.equal(V.raisable(S, 0), 30);
});
test('ir preso: va a la comisaría sin cobrar sueldo', () => {
  const S = S2(); S.players[0].pos = 30; V.sendToJail(S, 0);
  assert.equal(S.players[0].pos, 10); assert.equal(S.players[0].jail, true); assert.equal(S.players[0].cash, 1500);
});
test('quiebra con acreedor: construcciones al banco a la mitad, efectivo y propiedades (hipotecadas incluidas) pasan al acreedor', () => {
  const S = S2(3); giveGroup(S, 0, 'sur'); give(S, 0, 5); S.mort[5] = true; S.lvl[GSQ.sur[0]] = 2; S.lvl[GSQ.sur[1]] = 1;
  S.players[0].cash = 40; S.players[0].jc = ['suerte'];
  V.bankrupt(S, 0, 1);
  assert.equal(S.players[0].alive, false); assert.equal(S.players[0].cash, 0);
  assert.equal(S.players[1].cash, 1500 + 40 + 2 * 25 + 25);
  assert.deepEqual(V.ownedBy(S, 1), [GSQ.sur[0], 5, GSQ.sur[1]].sort((a, b) => a - b));
  assert.deepEqual(V.ownedBy(S, 0), []); assert.equal(S.mort[5], true, 'sigue hipotecada');
  assert.equal(S.lvl[GSQ.sur[0]], 0); assert.deepEqual(S.players[1].jc, ['suerte']);
});
test('quiebra contra el banco: las propiedades quedan libres y sin hipoteca; el efectivo desaparece; la carta vuelve al mazo', () => {
  const S = S2(3); give(S, 0, 5, 15); S.mort[5] = true; S.players[0].cash = 300; S.players[0].jc = ['imprevisto'];
  const len = S.dk.imprevisto.length;
  V.bankrupt(S, 0, -1);
  assert.deepEqual([S.own[5], S.own[15], S.mort[5]], [-1, -1, false]);
  assert.equal(S.players[1].cash, 1500); assert.equal(S.players[2].cash, 1500);
  assert.equal(S.dk.imprevisto.length, len + 1);
});

// ---------------------------------------------------------------- cartas
test('cartas: plan de cada tipo', () => {
  const S = S2(); const P = S.players[0]; const c = (k) => ({ ...k });
  assert.deepEqual(V.cardPlan(S, 0, c({ k: 'gain', n: 80 })), { gain: 80 });
  assert.deepEqual(V.cardPlan(S, 0, c({ k: 'pay', n: 50 })), { pay: 50 });
  P.pos = 7;
  assert.deepEqual(V.cardPlan(S, 0, c({ k: 'goto', sq: 5 })), { move: { left: 38, dir: 1, flags: {} } }, 'goto hacia atrás da la vuelta (cobra sueldo)');
  assert.deepEqual(V.cardPlan(S, 0, c({ k: 'goto', sq: 21 })), { move: { left: 14, dir: 1, flags: {} } });
  assert.deepEqual(V.cardPlan(S, 0, c({ k: 'back', n: 3 })), { move: { left: 3, dir: -1, flags: {} } });
  assert.deepEqual(V.cardPlan(S, 0, c({ k: 'nearest', type: 'trans' })), { move: { left: 8, dir: 1, flags: { double: true } } });
  P.pos = 36;
  assert.deepEqual(V.cardPlan(S, 0, c({ k: 'nearest', type: 'serv' })), { move: { left: 16, dir: 1, flags: { svc10: true } } }, 'del 36 al servicio 12 pasando por la Salida');
  assert.deepEqual(V.cardPlan(S, 0, c({ k: 'jail' })), { jail: true });
  assert.deepEqual(V.cardPlan(S, 0, c({ k: 'jcard' })), { jcard: true });
});
test('cartas: reparaciones cobran por casa y por edificio grande; las cartas de movimiento cobran sueldo al pasar', () => {
  const S = S2(); giveGroup(S, 0, 'costa'); const [a, b, c] = GSQ.costa;
  S.lvl[a] = 3; S.lvl[b] = 5; S.lvl[c] = 1;
  assert.equal(V.repairCost(S, 0, 25, 100), 25 * 3 + 100 + 25);
  assert.deepEqual(V.cardPlan(S, 0, { k: 'repair', h: 40, b: 115 }), { pay: 40 * 4 + 115 });
  assert.deepEqual(V.cardPlan(S, 1, { k: 'repair', h: 40, b: 115 }), { pay: 0 });
  S.players[1].pos = 22; const plan = V.cardPlan(S, 1, { k: 'goto', sq: 1 });
  assert.equal(V.moveBy(S, 1, plan.move.left), 1); assert.equal(S.players[1].pos, 1);
});
test('mazo: la carta de salir libre sale del mazo hasta que se use; las demás vuelven al fondo', () => {
  const S = S2(); S.dk.suerte = [V.JCARD.suerte, 0, 1];
  assert.equal(V.drawCard(S, 'suerte'), V.JCARD.suerte); assert.deepEqual(S.dk.suerte, [0, 1]);
  assert.equal(V.drawCard(S, 'suerte'), 0); assert.deepEqual(S.dk.suerte, [1, 0]);
});

// ---------------------------------------------------------------- intercambios (puros)
test('intercambio: valida dueños, plata y construcciones; ejecuta el cambio', () => {
  const S = S2(); const [a, b] = GSQ.sur, p = idx('Recoleta');
  give(S, 0, a); give(S, 1, p);
  const t = { from: 0, to: 1, give: { cash: 100, props: [a] }, get: { cash: 0, props: [p] } };
  assert.equal(V.tradeCheck(S, t), null);
  assert.match(V.tradeCheck(S, { ...t, give: { cash: 0, props: [b] } }), /ya no pertenece/);
  assert.match(V.tradeCheck(S, { ...t, give: { cash: 5000, props: [] } }), /plata/);
  assert.match(V.tradeCheck(S, { ...t, give: { cash: -5, props: [] } }), /inválida/);
  assert.match(V.tradeCheck(S, { ...t, give: { cash: 0, props: [] }, get: { cash: 0, props: [] } }), /vacío/);
  assert.match(V.tradeCheck(S, { ...t, to: 0 }), /vos mismo/);
  S.lvl[a] = 1;
  assert.match(V.tradeCheck(S, t), /construcciones/);
  S.lvl[a] = 0;
  V.tradeExec(S, t);
  assert.equal(S.own[a], 1); assert.equal(S.own[p], 0); assert.equal(S.players[0].cash, 1400); assert.equal(S.players[1].cash, 1600);
});

// ================================================================= flujo de turnos en el mismo proceso
let nUser = 0;
const mkUser = (saldo = 1000) => { const u = db.login('Vd' + String(nUser++).padStart(3, '0'), '1234').user; db.credit(u, saldo - u.balance, 'test'); return u; };
function mesa({ humanos = 2, bots = 0, bet = 0, limit = 0 } = {}) {
  const file = tmpFile('vida-unit'); files.push(file); process.env.VIDA_FILE = file; // cada mesa arranca limpia
  const G = V(db), us = Array.from({ length: humanos }, () => mkUser());
  const a = (u, act, x = {}) => G.act(u.token, { a: act, ...x });
  for (const u of us) assert.equal(a(u, 'join'), null);
  for (let k = 0; k < bots; k++) assert.equal(a(us[0], 'addbot'), null);
  assert.equal(a(us[0], 'bet', { amount: bet }), null);
  assert.equal(a(us[0], 'limit', { n: limit }), null);
  return { G, us, a, v: (u) => G.view(u.token), T: G.T };
}
// espera a que termine la animación de la jugada
const quieto = (G, u) => until(() => ['roll', 'buy', 'post', 'debt', 'over'].includes(G.view(u.token).tp) || G.view(u.token).phase === 'over', 'jugada terminada', 3000);
const dados = (x, y) => rnd.queue.push(x - 1, y - 1);
const actual = (M) => M.us.find((u, k) => M.v(u).cur === M.v(u).you) || null;

test('turno: solo el jugador de turno tira; tirar dos veces o comprar sin haber caído se rechaza', async () => {
  const M = mesa(); const T = M.T();
  assert.equal(M.a(M.us[0], 'start'), null);
  const cur = actual(M), otro = M.us.find((u) => u !== cur);
  assert.equal(M.a(otro, 'roll'), 'No es tu turno');
  assert.equal(M.a(cur, 'buy'), 'No hay nada para comprar');
  assert.equal(M.a(cur, 'pass'), 'No hay nada para rechazar');
  assert.equal(M.a(cur, 'endturn'), 'Todavía no podés terminar el turno');
  assert.equal(M.a(cur, 'jailpay'), 'No estás preso');
  dados(2, 4); T.players[M.v(cur).you].pos = 0;
  assert.equal(M.a(cur, 'roll'), null);
  assert.equal(M.a(cur, 'roll'), 'No podés tirar ahora');
  assert.equal(M.a(cur, 'build', { sq: 1 }), 'Esperá a que termine la jugada');
  assert.deepEqual(M.v(cur).dice, [2, 4]);
  await quieto(M.G, cur);
  const v = M.v(cur);
  assert.equal(v.players[v.you].pos, 6); assert.equal(v.tp, 'buy', 'Mataderos está libre');
  M.a(M.us[0], 'reset');
});

test('turno: caer en propiedad libre permite comprar o rechazar (queda libre), y se descuenta el precio', async () => {
  const M = mesa(); const T = M.T(); M.a(M.us[0], 'start');
  const cur = actual(M), i = M.v(cur).you; T.players[i].pos = 0;
  dados(1, 2); assert.equal(M.a(cur, 'roll'), null); await quieto(M.G, cur);   // 3 = Barracas
  let v = M.v(cur); assert.equal(v.tp, 'buy'); assert.equal(v.players[i].pos, 3);
  const otro = M.us.find((u) => u !== cur);
  assert.equal(M.a(otro, 'buy'), 'No es tu turno');
  assert.equal(M.a(cur, 'pass'), null);
  v = M.v(cur); assert.equal(v.own[3], -1); assert.equal(v.tp, 'post'); assert.equal(v.players[i].cash, 1500);
  assert.equal(M.a(cur, 'buy'), 'No hay nada para comprar');
  // la próxima vuelta cae de nuevo y compra
  T.players[i].pos = 0; T.tp = 'roll'; dados(1, 2);
  M.a(cur, 'roll'); await quieto(M.G, cur);
  assert.equal(M.a(cur, 'buy'), null);
  v = M.v(cur); assert.equal(v.own[3], i); assert.equal(v.players[i].cash, 1500 - 60);
  M.a(M.us[0], 'reset');
});

test('turno: sin dinero suficiente no se puede comprar, y el alquiler lo cobra el dueño', async () => {
  const M = mesa(); const T = M.T(); M.a(M.us[0], 'start');
  const cur = actual(M), otro = M.us.find((u) => u !== cur), i = M.v(cur).you, j = M.v(otro).you;
  T.players[i].pos = 0; T.players[i].cash = 10; dados(1, 2);
  M.a(cur, 'roll'); await quieto(M.G, cur);
  assert.equal(M.a(cur, 'buy'), 'No te alcanza el dinero'); assert.equal(M.v(cur).tp, 'buy');
  M.a(cur, 'pass'); M.a(cur, 'endturn');
  // ahora el otro es dueño de Barracas y el actual cae ahí
  T.own[3] = j; T.cur = i; T.tp = 'roll'; T.players[i].pos = 0; T.players[i].cash = 500; T.players[j].cash = 500; T.dbls = 0;
  dados(2, 1); M.a(cur, 'roll'); await quieto(M.G, cur);
  const v = M.v(cur); assert.equal(v.players[i].cash, 500 - 5); assert.equal(v.players[j].cash, 505);
  M.a(M.us[0], 'reset');
});


test('dobles: tira de nuevo; tres dobles seguidos mandan preso sin mover', async () => {
  const M = mesa(); const T = M.T(); M.a(M.us[0], 'start');
  const cur = actual(M), i = M.v(cur).you; T.players[i].pos = 0;
  dados(2, 2); M.a(cur, 'roll'); await quieto(M.G, cur);        // 4: Monotributo
  let v = M.v(cur); assert.equal(v.players[i].cash, 1300); assert.equal(v.tp, 'roll'); assert.equal(v.cur, i, 'sigue siendo su turno');
  dados(1, 1); M.a(cur, 'roll'); await quieto(M.G, cur);        // 6: Mataderos libre
  assert.equal(M.v(cur).tp, 'buy'); assert.equal(M.a(cur, 'pass'), null);
  v = M.v(cur); assert.equal(v.tp, 'roll'); assert.equal(v.cur, i, 'dobles: otra vez después de decidir la compra');
  dados(3, 3); M.a(cur, 'roll'); await quieto(M.G, cur);
  v = M.v(cur); assert.equal(v.players[i].pos, 10); assert.equal(v.players[i].jail, true); assert.equal(v.tp, 'post', 'tercer doble: preso y sin mover');
  assert.equal(v.players[i].cash, 1300, 'no cobra Salida');
  assert.equal(M.a(cur, 'endturn'), null); assert.notEqual(M.v(cur).cur, i);
  M.a(M.us[0], 'reset');
});

test('dobles: un doble que no es el tercero no se acumula entre turnos', async () => {
  const M = mesa(); const T = M.T(); M.a(M.us[0], 'start');
  const cur = actual(M), i = M.v(cur).you; T.players[i].pos = 0;
  dados(2, 2); M.a(cur, 'roll'); await quieto(M.G, cur);        // 4: impuesto, tira de nuevo
  dados(1, 2); M.a(cur, 'roll'); await quieto(M.G, cur);        // 7: carta
  assert.equal(T.dbls, 1);
  M.a(M.us[0], 'reset');
});

test('cárcel: caer en "Operativo" manda preso sin cobrar; salir pagando, con carta o con dobles; fianza forzada al tercer intento', async () => {
  const M = mesa(); const T = M.T(); M.a(M.us[0], 'start');
  const cur = actual(M), i = M.v(cur).you, P = T.players[i];
  P.pos = 26; dados(1, 3); M.a(cur, 'roll'); await quieto(M.G, cur);   // 30: preso
  let v = M.v(cur); assert.deepEqual([v.players[i].pos, v.players[i].jail, v.players[i].cash], [10, true, 1500]); assert.equal(v.tp, 'post');
  M.a(cur, 'endturn');
  // vuelve su turno: preso
  const otro = M.us.find((u) => u !== cur);
  T.cur = i; T.tp = 'roll'; T.dbls = 0;
  assert.equal(M.a(cur, 'jailcard'), 'No tenés carta');
  assert.equal(M.a(cur, 'jailpay'), null); v = M.v(cur);
  assert.deepEqual([v.players[i].jail, v.players[i].cash, v.tp], [false, 1450, 'roll'], 'pagar fianza y seguir en el turno');
  // con carta
  P.jail = true; P.jt = 0; P.jc = ['suerte']; const nDeck = T.dk.suerte.length;
  assert.equal(M.a(cur, 'jailcard'), null);
  assert.deepEqual([M.v(cur).players[i].jail, M.v(cur).players[i].jc], [false, 0]); assert.equal(T.dk.suerte.length, nDeck + 1, 'la carta vuelve al mazo');
  // intentos: dos fallidos, tercero paga y se mueve
  P.jail = true; P.jt = 0; P.pos = 10; P.cash = 1000; T.tp = 'roll';
  dados(1, 2); assert.equal(M.a(cur, 'roll'), null); await quieto(M.G, cur);
  v = M.v(cur); assert.deepEqual([v.players[i].jail, v.players[i].jt, v.players[i].pos, v.tp], [true, 1, 10, 'post'], 'sin dobles: sigue preso y termina el turno');
  T.tp = 'roll'; T.cur = i; dados(2, 3); M.a(cur, 'roll'); await quieto(M.G, cur);
  assert.equal(M.v(cur).players[i].jt, 2); assert.equal(M.v(cur).players[i].jail, true);
  T.tp = 'roll'; T.cur = i; T.own[15] = -1; dados(2, 3); M.a(cur, 'roll'); await quieto(M.G, cur);   // 10+5 = Subte: se mueve
  v = M.v(cur); assert.equal(v.players[i].jail, false); assert.equal(v.players[i].cash, 950, 'fianza obligatoria de $50'); assert.equal(v.players[i].pos, 15); assert.equal(v.tp, 'buy');
  M.a(cur, 'pass');
  // con dobles sale y se mueve, pero no tira de nuevo
  P.jail = true; P.jt = 0; P.pos = 10; T.tp = 'roll'; T.cur = i; T.again = false; dados(3, 3); M.a(cur, 'roll'); await quieto(M.G, cur);   // 16: Villa Crespo
  v = M.v(cur); assert.equal(v.players[i].jail, false); assert.equal(v.players[i].pos, 16); assert.equal(v.tp, 'buy');
  M.a(cur, 'pass'); assert.equal(M.v(cur).tp, 'post', 'con dobles para salir no hay tirada extra');
  assert.ok(otro);
  M.a(M.us[0], 'reset');
});

// carta controlada: pone `idx` arriba del mazo y juega una tirada que cae en un casillero de carta
async function conCarta(M, deck, idx, { desde, dados: [a, b] = [1, 2], antes } = {}) {
  const T = M.T(), cur = actual(M), i = M.v(cur).you;
  T.tp = 'roll'; T.cur = i; T.players[i].pos = desde; T.dk[deck] = [idx, ...T.dk[deck].filter((x) => x !== idx)]; T.dbls = 0;
  if (antes) antes(T, i);
  dados(a, b); assert.equal(M.a(cur, 'roll'), null);
  await until(() => M.v(cur).tp === 'card', 'carta a la vista', 3000);
  const texto = M.v(cur).card.t;
  await quieto(M.G, cur);
  return { cur, i, T, texto, P: T.players[i], v: () => M.v(cur) };
}
test('cartas en juego: cobro, pago, ir preso y carta de salir libre', async () => {
  const M = mesa(); M.a(M.us[0], 'start');
  let r = await conCarta(M, 'suerte', 0, { desde: 4 });                       // casillero 7
  assert.match(r.texto, /quiniela/); assert.equal(r.P.cash, 1600); assert.equal(r.P.pos, 7);
  r = await conCarta(M, 'imprevisto', 6, { desde: 14 });                      // casillero 17
  assert.match(r.texto, /Gastos médicos/); assert.equal(r.P.cash, 1500);
  r = await conCarta(M, 'suerte', 14, { desde: 4 });                          // ir preso
  assert.deepEqual([r.P.pos, r.P.jail, r.P.cash], [10, true, 1500]); assert.equal(r.v().tp, 'post');
  r.P.jail = false;
  r = await conCarta(M, 'imprevisto', 14, { desde: 14 });                     // salir libre: se guarda y sale del mazo
  assert.equal(r.v().players[r.i].jc, 1); assert.ok(!r.T.dk.imprevisto.includes(14));
  M.a(M.us[0], 'reset');
});
test('cartas en juego: avanzar cobra la Salida, retroceder no, y el transporte/servicio ajeno cobra doble/10×', async () => {
  const M = mesa(); M.a(M.us[0], 'start');
  const j = M.v(actual(M)).you ^ 1;
  let r = await conCarta(M, 'suerte', 3, { desde: 4 });                       // 7 -> Tren Sarmiento (5) pasando por la Salida
  assert.equal(r.P.pos, 5); assert.equal(r.P.cash, 1700); assert.equal(r.v().tp, 'buy');
  M.a(r.cur, 'pass');
  r = await conCarta(M, 'suerte', 4, { desde: 4 });                           // 7 -> Palermo (sin pasar por la Salida)
  assert.equal(r.P.pos, 21); assert.equal(r.P.cash, 1700); assert.equal(r.v().tp, 'buy');
  M.a(r.cur, 'pass');
  r = await conCarta(M, 'suerte', 6, { desde: 4 });                           // 7 -> retrocede 3 hasta el Monotributo
  assert.equal(r.P.pos, 4); assert.equal(r.P.cash, 1500, 'retroceder no cobra Salida: solo paga el impuesto de $200');
  r.T.own[15] = j; r.T.players[j].cash = 1000;
  r = await conCarta(M, 'suerte', 7, { desde: 4 });                           // próximo transporte (15), dueño ajeno: doble de $25
  assert.equal(r.P.pos, 15); assert.equal(r.P.cash, 1450); assert.equal(r.T.players[j].cash, 1050);
  r.T.own[12] = j;
  r = await conCarta(M, 'suerte', 8, { desde: 4 });                           // próximo servicio (12): 10 × dados (1+2)
  assert.equal(r.P.pos, 12); assert.equal(r.P.cash, 1450 - 30); assert.equal(r.T.players[j].cash, 1080);
  M.a(M.us[0], 'reset');
});
test('cartas en juego: reparaciones por casa y por edificio grande', async () => {
  const M = mesa(); M.a(M.us[0], 'start');
  const r = await conCarta(M, 'imprevisto', 10, { desde: 14, antes: (T, i) => { giveGroup(T, i, 'costa'); T.lvl[GSQ.costa[0]] = 2; T.lvl[GSQ.costa[1]] = 5; T.lvl[GSQ.costa[2]] = 1; } });
  assert.equal(r.P.cash, 1500 - (40 * 3 + 115));
  M.a(M.us[0], 'reset');
});

// ---------------------------------------------------------------- gestión, deudas y quiebra en juego
test('gestión: construir/vender/hipotecar solo con permisos válidos y fuera de las animaciones', async () => {
  const M = mesa(); const T = M.T(); M.a(M.us[0], 'start');
  const cur = actual(M), otro = M.us.find((u) => u !== cur), i = M.v(cur).you, j = M.v(otro).you;
  const [a, b, c] = GSQ.centro;
  give(T, i, a, b); T.tp = 'roll'; T.cur = i;
  assert.match(M.a(cur, 'build', { sq: a }), /todo el barrio/);
  assert.equal(M.a(otro, 'build', { sq: a }), 'No es tuya');
  assert.equal(M.a(cur, 'build', { sq: 99 }), 'Casillero inválido');
  give(T, i, c);
  assert.equal(M.a(cur, 'build', { sq: a }), null); assert.equal(M.v(cur).lvl[a], 1); assert.equal(M.v(cur).players[i].cash, 1400);
  assert.match(M.a(cur, 'build', { sq: a }), /parejo/);
  assert.deepEqual(M.v(cur).can.build.sort((x, y) => x - y), [b, c].sort((x, y) => x - y));
  assert.equal(M.a(cur, 'sell', { sq: a }), null); assert.equal(M.v(cur).players[i].cash, 1450);
  assert.equal(M.a(cur, 'mortgage', { sq: a }), null); assert.equal(M.v(cur).mort[a], true); assert.equal(M.v(cur).players[i].cash, 1520);
  assert.match(M.a(cur, 'build', { sq: b }), /hipotecada/);
  assert.equal(M.a(cur, 'unmortgage', { sq: a }), null); assert.equal(M.v(cur).players[i].cash, 1520 - 77);
  // otro jugador gestiona lo suyo en turno ajeno
  give(T, j, 5); assert.equal(M.a(otro, 'mortgage', { sq: 5 }), null);
  // durante la tirada no se puede
  dados(1, 3); M.a(cur, 'roll');
  assert.equal(M.a(cur, 'build', { sq: b }), 'Esperá a que termine la jugada'); assert.equal(M.a(otro, 'mortgage', { sq: 15 }), 'Esperá a que termine la jugada');
  assert.equal(M.v(cur).can, null);
  M.a(M.us[0], 'reset');
});
test('deuda: si no alcanza el efectivo se juntan fondos hipotecando/vendiendo y se paga solo al llegar', async () => {
  const M = mesa(); const T = M.T(); M.a(M.us[0], 'start');
  const cur = actual(M), i = M.v(cur).you, j = i ^ 1, otro = M.us.find((u) => u !== cur);
  giveGroup(T, j, 'norte'); for (const sq of GSQ.norte) T.lvl[sq] = 2;     // alquiler de $250 en Palermo
  give(T, i, 5, 15); T.players[i].cash = 100; T.players[j].cash = 0; T.tp = 'roll'; T.cur = i; T.players[i].pos = 14;
  dados(3, 4); M.a(cur, 'roll'); await quieto(M.G, cur);                    // 14 + 7 = 21
  let v = M.v(cur); assert.equal(v.tp, 'debt'); assert.deepEqual([v.debt.to, v.debt.amt], [j, 250]); assert.equal(v.players[i].cash, 100, 'todavía no pagó');
  assert.equal(M.a(cur, 'endturn'), 'Todavía no podés terminar el turno');
  assert.equal(M.a(cur, 'roll'), 'No podés tirar ahora');
  assert.equal(M.a(cur, 'buy'), 'No hay nada para comprar');
  assert.equal(M.a(cur, 'mortgage', { sq: 5 }), null);
  v = M.v(cur); assert.equal(v.tp, 'debt'); assert.equal(v.players[i].cash, 200);
  assert.equal(M.a(cur, 'mortgage', { sq: 15 }), null);
  v = M.v(cur); assert.equal(v.tp, 'post', 'con $300 pagó los $250 y sigue'); assert.equal(v.players[i].cash, 50); assert.equal(v.players[j].cash, 250);
  assert.equal(v.debt, null);
  M.a(M.us[0], 'reset');
});
test('deuda: si ni vendiendo e hipotecando todo alcanza, quiebra al instante y el acreedor se queda con todo', async () => {
  const M = mesa(); const T = M.T(); M.a(M.us[0], 'start');
  const cur = actual(M), i = M.v(cur).you, j = i ^ 1;
  giveGroup(T, j, 'norte'); for (const sq of GSQ.norte) T.lvl[sq] = 3;     // $700 en Palermo
  give(T, i, 5, 15); T.mort[15] = true; T.players[i].cash = 20; T.players[j].cash = 100; T.tp = 'roll'; T.cur = i; T.players[i].pos = 14;
  dados(3, 4); M.a(cur, 'roll'); await quieto(M.G, cur);
  const v = M.v(cur);
  assert.equal(v.phase, 'over'); assert.deepEqual(v.final.winners, [v.players[j].name]); assert.equal(v.final.why, 'last');
  assert.equal(v.players[i].alive, false); assert.equal(v.players[i].cash, 0);
  assert.equal(v.own[5], j, 'las propiedades pasan al acreedor'); assert.equal(v.own[15], j); assert.equal(v.mort[15], true);
  assert.equal(v.players[j].cash, 120, 'recibe el efectivo del deudor');
  assert.match(M.a(cur, 'roll'), /terminó/);
  M.a(M.us[0], 'reset');
});

test('surrender: con 2 jugadores gana el otro; con 3 sigue la partida, el turno avanza y los bienes vuelven al banco', async () => {
  let M = mesa(); let T = M.T(); M.a(M.us[0], 'start');
  let cur = actual(M), i = M.v(cur).you;
  assert.equal(M.a(M.us.find((u) => u !== cur), 'surrender'), 'No es tu turno');
  assert.equal(M.a(cur, 'surrender'), null);
  let v = M.v(cur); assert.equal(v.phase, 'over'); assert.deepEqual(v.final.winners, [v.players[i ^ 1].name]);
  assert.equal(M.a(cur, 'roll'), 'La partida terminó');
  M.a(M.us[0], 'reset');
  M = mesa({ humanos: 3 }); T = M.T(); M.a(M.us[0], 'start');
  cur = actual(M); i = M.v(cur).you; give(T, i, 5, 15); T.lvl[1] = 0;
  assert.equal(M.a(cur, 'surrender'), null);
  v = M.v(cur); assert.equal(v.phase, 'playing'); assert.equal(v.players[i].alive, false); assert.notEqual(v.cur, i); assert.ok(v.players[v.cur].alive);
  assert.deepEqual([v.own[5], v.own[15]], [-1, -1]);
  assert.equal(M.a(cur, 'roll'), 'No estás jugando');
  assert.equal(M.a(cur, 'build', { sq: 1 }), 'No estás jugando');
  M.a(M.us[0], 'reset');
});

test('límite de rondas: al pasar la última gana quien tiene más patrimonio', async () => {
  const M = mesa({ limit: 1 }); const T = M.T(); M.a(M.us[0], 'start');
  const first = actual(M), a = M.v(first).you, other = M.us.find((u) => u !== first);
  T.players[a].cash = 6000;
  assert.equal(M.v(first).limit, 1);
  await jugarHasta(M, () => M.v(first).phase === 'over');
  const v = M.v(first);
  assert.equal(v.final.why, 'limit'); assert.deepEqual(v.final.winners, [v.players[a].name]);
  assert.ok(v.final.ranking[0].net >= v.final.ranking[1].net);
  assert.ok(other);
  M.a(M.us[0], 'reset');
});
// juega por todos los humanos (tira, rechaza compras, termina turnos, se rinde si debe) hasta que se cumpla `cond`
async function jugarHasta(M, cond, ms = 15000) {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error('Timeout jugando; estado: ' + JSON.stringify(M.G.view(M.us[0].token).tp));
    const u = actual(M);
    if (u) { const v = M.v(u); const x = { roll: 'roll', buy: 'pass', post: 'endturn', debt: 'surrender' }[v.tp]; if (x && v.players[v.you].alive) M.a(u, x); }
    await sleep(3);
  }
}

// ---------------------------------------------------------------- lobby y permisos
test('lobby: solo el host configura/empieza; límites de la mesa; no se entra ni sale en curso', async () => {
  const M = mesa({ humanos: 3 }); const [h, b, c] = M.us;
  for (const [a, x] of [['start'], ['bet', { amount: 10 }], ['cash', { n: 1000 }], ['limit', { n: 10 }], ['addbot'], ['rmbot', { idx: 0 }]]) assert.equal(M.a(b, a, x), 'Solo el host en el lobby', a);
  assert.equal(M.a(h, 'bet', { amount: -5 }), 'Apuesta inválida'); assert.equal(M.a(h, 'bet', { amount: 'x' }), 'Apuesta inválida');
  assert.equal(M.a(h, 'cash', { n: 1234 }), 'Monto inicial inválido'); assert.equal(M.a(h, 'limit', { n: -1 }), 'Límite inválido');
  assert.equal(M.a(h, 'cash', { n: 2500 }), null); assert.equal(M.a(h, 'limit', { n: 20 }), null);
  assert.equal(M.a(h, 'rmbot', { idx: 0 }), 'No hay un bot ahí');
  assert.equal(M.a(b, 'join'), null, 'unirse dos veces es inocuo'); assert.equal(M.v(h).players.length, 3);
  for (let k = 0; k < 5; k++) assert.equal(M.a(h, 'addbot'), null);
  assert.equal(M.v(h).players.length, 8); assert.equal(new Set(M.v(h).players.map((p) => p.col)).size, 8, '8 colores/fichas distintos');
  assert.match(M.a(h, 'addbot'), /llena \(máx 8\)/, 'el noveno no entra (bot)');
  const extra = mkUser(); assert.match(M.a(extra, 'join'), /llena \(máx 8\)/, 'el noveno no entra (humano)');
  assert.equal(M.a(h, 'rmbot', { idx: 7 }), null); assert.equal(M.v(h).players.length, 7);
  assert.equal(M.a(c, 'leave'), null); assert.equal(M.v(h).players.length, 6); assert.equal(M.v(c).joined, false);
  assert.equal(M.a(c, 'join'), null);
  assert.equal(M.a(c, 'start'), 'Solo el host en el lobby');
  assert.equal(M.a(h, 'start'), null);
  const v = M.v(h); assert.equal(v.phase, 'playing'); assert.equal(v.players.length, 7); assert.ok(v.players.every((p) => p.cash === 2500)); assert.equal(v.limit, 20);
  assert.equal(M.a(extra, 'join'), 'Partida en curso'); assert.equal(M.a(c, 'leave'), 'Partida en curso');
  for (const [a, x] of [['addbot'], ['bet', { amount: 5 }], ['start'], ['rmbot', { idx: 4 }], ['cash', { n: 1000 }]]) assert.ok(M.a(h, a, x), 'en curso: ' + a);
  assert.equal(M.a(extra, 'roll'), 'No estás jugando');
  assert.equal(M.a(h, 'xyz'), 'Acción desconocida');
  assert.equal(M.G.act('token-inexistente', { a: 'join' }), 'Sesión inválida');
  assert.equal(M.a(b, 'reset'), 'Solo el host');
  M.a(h, 'reset');
  assert.equal(M.v(h).phase, 'lobby'); assert.equal(M.v(h).players.length, 7, 'tras cancelar se mantiene la mesa');
});
test('lobby: con un solo jugador no empieza; si se va el host lo hereda otro humano y la mesa se vacía sin humanos', () => {
  const M = mesa(); const [h, b] = M.us;
  assert.equal(M.a(h, 'leave'), null); assert.equal(M.v(b).host, true);
  assert.match(M.a(b, 'start'), /al menos 2/);
  assert.equal(M.a(b, 'addbot'), null); assert.equal(M.a(b, 'leave'), null);
  assert.equal(M.v(b).players.length, 0, 'sin humanos se vacía (los bots no quedan solos)');
});

test('8 jugadores: los turnos pasan por todos en orden, las quiebras saltean al quebrado y gana el último', async () => {
  const M = mesa({ humanos: 8, bet: 20 }); const T = M.T(); const s0 = M.us.map(saldo);
  assert.equal(M.a(M.us[0], 'start'), null);
  const v0 = M.v(M.us[0]); assert.equal(v0.players.length, 8); assert.equal(v0.pot, 160);
  assert.equal(new Set(v0.players.map((p) => p.col)).size, 8);
  assert.ok(M.us.every((u) => saldo(u) === s0[M.us.indexOf(u)] - 20));
  // un turno completo: cada humano tira, rechaza y termina; el turno recorre a los 8 sin repetir
  const orden = [];
  for (let k = 0; k < 8; k++) {
    const u = actual(M), i = M.v(u).you; orden.push(i);
    T.players[i].pos = 0; dados(1, 2); assert.equal(M.a(u, 'roll'), null);   // casillero 3
    await quieto(M.G, u); if (M.v(u).tp === 'buy') M.a(u, 'pass');
    assert.equal(M.a(u, 'endturn'), null);
  }
  assert.equal(new Set(orden).size, 8); orden.forEach((i, k) => assert.equal(i, (orden[0] + k) % 8, 'orden de mesa'));
  assert.equal(M.v(M.us[0]).round, 2);
  // se rinden uno por uno (siempre el que tiene el turno): se saltean y al final gana el último
  const muertos = new Set();
  for (let k = 0; k < 7; k++) {
    const u = actual(M), i = M.v(u).you; assert.ok(!muertos.has(i)); assert.equal(M.a(u, 'surrender'), null); muertos.add(i);
    const v = M.v(M.us[0]); assert.equal(v.players.filter((p) => p.alive).length, 7 - k);
    if (k < 6) assert.ok(v.players[v.cur].alive, 'el turno pasa a alguien vivo');
  }
  const v = M.v(M.us[0]); assert.equal(v.phase, 'over'); assert.equal(v.final.winners.length, 1); assert.equal(v.final.pot, 160);
  const w = M.us.findIndex((u) => M.v(u).players[M.v(u).you].name === v.final.winners[0]);
  M.us.forEach((u, k) => assert.equal(saldo(u), s0[k] - 20 + (k === w ? 160 : 0)));
  M.a(M.us[0], 'reset');
});

// ---------------------------------------------------------------- apuesta y pozo
const saldo = (u) => db.byId(u.token).balance;
test('apuesta: se cobra a cada humano al empezar; el pozo cuenta a los bots; cancelar devuelve todo; no se cobra si alguien no puede pagar', async () => {
  const M = mesa({ humanos: 2, bots: 1, bet: 100 }); const [h, b] = M.us;
  const s0 = [saldo(h), saldo(b)]; db.credit(db.byId(b.token), 50 - saldo(b), 'test'); // b queda con $50: no puede pagar 100
  const e = M.a(h, 'start'); assert.match(e, /no tiene saldo para la apuesta/); assert.equal(saldo(h), s0[0], 'nadie pagó'); assert.equal(M.v(h).phase, 'lobby');
  db.credit(db.byId(b.token), 1000 - saldo(b), 'test');
  assert.equal(M.a(h, 'start'), null);
  assert.equal(saldo(h), s0[0] - 100); assert.equal(saldo(b), 900); assert.equal(M.v(h).pot, 300, 'pozo = apuesta × jugadores totales (con el bot)');
  assert.equal(M.a(h, 'reset'), null);
  assert.equal(saldo(h), s0[0]); assert.equal(saldo(b), 1000); assert.equal(M.v(h).phase, 'lobby');
  assert.equal(M.a(h, 'reset'), null); assert.equal(saldo(h), s0[0], 'cancelar dos veces no devuelve dos veces');
});
test('apuesta: el ganador humano se lleva el pozo (los bots son la casa); si gana un bot, la casa se lo queda', async () => {
  // humano gana: el bot quiebra pagando alquiler
  let M = mesa({ humanos: 1, bots: 1, bet: 100 }); let T = M.T(); const [h] = M.us; const s0 = saldo(h);
  M.a(h, 'start');
  const iH = 0, iB = 1;
  T.cur = iB; T.tp = 'roll'; T.dbls = 0; T.players[iB].cash = 0; T.players[iB].pos = 0; T.players[iH].pos = 0; T.own[3] = iH;
  dados(1, 2); M.a(h, 'resume'); // fuerza re-armar el timer del bot
  await until(() => M.v(h).phase === 'over', 'el bot quiebra', 3000);
  let v = M.v(h); assert.deepEqual(v.final.winners, [v.players[iH].name]); assert.equal(v.final.pot, 200);
  assert.equal(saldo(h), s0 - 100 + 200, 'recibe el pozo completo (apuesta × 2)');
  M.a(h, 'reset');
  assert.equal(saldo(h), s0 - 100 + 200, 'reset después de terminar no devuelve nada');
  // gana el bot: el humano pierde su apuesta y el pozo queda en la casa
  M = mesa({ humanos: 1, bots: 1, bet: 100 }); T = M.T(); const s1 = saldo(M.us[0]);
  M.a(M.us[0], 'start');
  T.cur = 0; T.tp = 'roll'; T.dbls = 0; T.players[0].cash = 0; T.players[0].pos = 0; T.own[3] = 1;
  dados(1, 2); assert.equal(M.a(M.us[0], 'roll'), null);
  await until(() => M.v(M.us[0]).phase === 'over', 'el humano quiebra', 3000);
  v = M.v(M.us[0]); assert.deepEqual(v.final.winners, [v.players[1].name]);
  assert.equal(saldo(M.us[0]), s1 - 100); M.a(M.us[0], 'reset');
});
test('apuesta: el pozo con 3 humanos es apuesta × 3 y el saldo nunca queda negativo', async () => {
  const M = mesa({ humanos: 3, bet: 250 }); const s0 = M.us.map(saldo);
  assert.equal(M.a(M.us[0], 'start'), null);
  assert.deepEqual(M.us.map(saldo), s0.map((x) => x - 250)); assert.ok(M.us.every((u) => saldo(u) >= 0));
  const cur = actual(M); M.a(cur, 'surrender');
  assert.equal(M.v(cur).phase, 'playing');
  assert.equal(M.a(M.us[0], 'reset'), null); assert.deepEqual(M.us.map(saldo), s0, 'cancelar devuelve las tres apuestas');
});

// ---------------------------------------------------------------- intercambios (flujo con el server)
test('intercambios: propuesta, validaciones, aceptar/rechazar/cancelar y privacidad de la oferta', async () => {
  const M = mesa({ humanos: 3 }); const T = M.T(); const [h, b, c] = M.us; M.a(h, 'start');
  const [ih, ib, ic] = [h, b, c].map((u) => M.v(u).you);
  give(T, ih, 1, 3); give(T, ib, 6, 8); T.players[ib].cash = 400; T.tp = 'post'; T.cur = ih; // fase estable
  const oferta = (de, a, give_, get_) => M.a(de, 'trade', { to: a, give: give_, get: get_ });
  assert.equal(oferta(h, ih, { cash: 10, props: [] }, { cash: 0, props: [] }), 'Jugador inválido');
  assert.equal(oferta(h, 7, { cash: 10, props: [] }, { cash: 0, props: [] }), 'Jugador inválido');
  assert.match(oferta(h, ib, { cash: 0, props: [] }, { cash: 0, props: [] }), /vacío/);
  assert.match(oferta(h, ib, { cash: 0, props: [6] }, { cash: 0, props: [] }), /ya no pertenece/);
  assert.match(oferta(h, ib, { cash: 99999, props: [] }, { cash: 0, props: [] }), /No tenés/);
  assert.match(oferta(h, ib, { cash: -1, props: [] }, { cash: 0, props: [1] }), /inválida/);
  assert.match(oferta(h, ib, { cash: 0, props: [1, 1] }, { cash: 0, props: [6] }), /inválida/);
  assert.equal(oferta(h, ib, { cash: 50, props: [1] }, { cash: 0, props: [6] }), null);
  assert.equal(M.v(h).trades.length, 1); assert.equal(M.v(b).trades.length, 1); assert.equal(M.v(c).trades.length, 0, 'el tercero no ve la oferta');
  assert.equal(M.a(c, 'taccept', { tid: M.v(h).trades[0].id }), 'Esa oferta no es para vos');
  assert.equal(M.a(c, 'tcancel', { tid: M.v(h).trades[0].id }), 'No es tu oferta');
  assert.equal(M.a(h, 'taccept', { tid: M.v(h).trades[0].id }), 'Esa oferta no es para vos');
  // reemplaza la anterior
  assert.equal(oferta(h, ib, { cash: 0, props: [3] }, { cash: 0, props: [8] }), null); assert.equal(M.v(h).trades.length, 1);
  const id2 = M.v(b).trades[0].id;
  assert.equal(M.a(b, 'treject', { tid: id2 }), null); assert.equal(M.v(h).trades.length, 0);
  assert.equal(M.a(b, 'taccept', { tid: id2 }), 'Esa oferta ya no existe');
  // cancelar
  oferta(h, ic, { cash: 5, props: [] }, { cash: 0, props: [] }); assert.equal(M.a(h, 'tcancel', { tid: M.v(c).trades[0].id }), null); assert.equal(M.v(c).trades.length, 0);
  // aceptar: se ejecuta y se revalida
  oferta(h, ib, { cash: 50, props: [1] }, { cash: 0, props: [6] }); const id3 = M.v(b).trades[0].id;
  const [ch0, cb0] = [M.v(h).players[ih].cash, M.v(b).players[ib].cash];
  assert.equal(M.a(b, 'taccept', { tid: id3 }), null);
  const v = M.v(h); assert.deepEqual([v.own[1], v.own[6]], [ib, ih]); assert.equal(v.players[ih].cash, ch0 - 50); assert.equal(v.players[ib].cash, cb0 + 50); assert.equal(v.trades.length, 0);
  // una oferta que queda inválida (la propiedad cambió de dueño) no se puede aceptar
  oferta(h, ib, { cash: 0, props: [3] }, { cash: 0, props: [8] }); const id4 = M.v(b).trades[0].id;
  T.own[3] = ic;
  assert.match(M.a(b, 'taccept', { tid: id4 }), /ya no pertenece/); assert.equal(M.v(b).trades.length, 0);
  // barrio con construcciones: no se negocia
  giveGroup(T, ih, 'sur'); T.lvl[GSQ.sur[0]] = 1; T.lvl[GSQ.sur[1]] = 1;
  assert.match(oferta(h, ib, { cash: 0, props: [GSQ.sur[0]] }, { cash: 10, props: [] }), /construcciones/);
  // no durante una tirada
  T.tp = 'moving'; T.mv = { left: 1, dir: 1 };
  assert.equal(oferta(h, ib, { cash: 10, props: [] }, { cash: 0, props: [] }), 'Esperá a que termine la jugada');
  M.a(h, 'reset');
});
test('intercambios con un bot: acepta ofertas muy buenas y rechaza las malas', async () => {
  const M = mesa({ humanos: 1, bots: 1 }); const T = M.T(); const [h] = M.us; M.a(h, 'start');
  const ih = 0, ib = 1; T.cur = ih; T.tp = 'post'; T.players[ib].cash = 1500; T.players[ih].cash = 1500; give(T, ib, 21);
  M.a(h, 'resume');
  assert.equal(M.a(h, 'trade', { to: ib, give: { cash: 10, props: [] }, get: { cash: 0, props: [21] } }), null);
  await until(() => M.v(h).trades.length === 0, 'el bot contesta', 3000);
  assert.equal(M.v(h).own[21], ib, 'rechazó la oferta tacaña'); assert.ok(M.v(h).log.some((l) => /rechazó la oferta/.test(l.t)));
  assert.equal(M.a(h, 'trade', { to: ib, give: { cash: 1000, props: [] }, get: { cash: 0, props: [21] } }), null);
  await until(() => M.v(h).own[21] === ih, 'el bot acepta', 3000);
  assert.equal(M.v(h).players[ih].cash, 500); assert.equal(M.v(h).players[ib].cash, 2500);
  M.a(h, 'reset');
});

// ---------------------------------------------------------------- bots y partida completa
function invariantes(v, ctx) {
  const lvlOf = (g) => GSQ[g].map((s) => v.lvl[s]);
  v.players.forEach((p, k) => {
    assert.ok(p.cash >= 0, ctx + ': efectivo negativo de ' + p.name);
    if (!p.alive) assert.equal(p.cash, 0);
  });
  v.own.forEach((o, sq) => {
    if (o >= 0) assert.ok(v.players[o].alive, ctx + ': propiedad de un quebrado');
    else assert.ok(v.lvl[sq] === 0 && !v.mort[sq], ctx + ': propiedad libre con construcciones o hipoteca');
    if (v.mort[sq]) assert.equal(v.lvl[sq], 0, ctx + ': hipotecada con construcciones');
  });
  for (const g of Object.keys(GSQ)) {
    const l = lvlOf(g);
    assert.ok(Math.max(...l) - Math.min(...l) <= 1, ctx + ': construcción despareja en ' + g);
    if (Math.max(...l) > 0) assert.ok(new Set(GSQ[g].map((s) => v.own[s])).size === 1 && v.own[GSQ[g][0]] >= 0, ctx + ': construcciones sin barrio completo en ' + g);
  }
}
test('bots: una partida con bots corre sola hasta el final respetando todas las reglas', async () => {
  const M = mesa({ humanos: 1, bots: 3, limit: 25 }); const [h] = M.us; M.a(h, 'start');
  let n = 0;
  await jugarHasta(M, () => { const v = M.v(h); if (n++ % 5 === 0) invariantes(v, 'ronda ' + v.round); return v.phase === 'over'; }, 60000);
  const v = M.v(h); invariantes(v, 'final');
  assert.ok(['limit', 'last', 'nohumans'].includes(v.final.why)); assert.ok(v.final.winners.length >= 1);
  assert.ok(v.players.some((p) => p.n > 0) || v.final.why !== 'limit');
  M.a(h, 'reset');
});

// ================================================================= contra `node server.js`
const vidaEnv = (extra = {}) => ({ VIDA_FILE: tmpFile('vida-srv'), VIDA_STEP_MS: '3', BOT_SPEED: '0.02', VIDA_TURN_MS: '60000', ...extra });
const rmAll = (...fs_) => fs_.forEach(rmData);
const vget = (S, id) => S.get(`/g/vida/state?id=${id}`).then((r) => r.j);
const vact = (S, id, a, x = {}) => S.post('/g/vida/act', { id, a, ...x });

test('server: permisos por HTTP, vista consistente y sin datos ocultos ni tokens', async () => {
  const env = vidaEnv(); const S = await startServer('vida-http', env);
  try {
    const [a, b, c, ext] = await Promise.all(['Va', 'Vb', 'Vc', 'Vx'].map((n) => S.login(n)));
    const board = (await S.get(`/g/vida/state?id=${a}&board=1`)).j;
    assert.equal(board.board.length, 40); assert.ok(board.groups.norte);
    assert.deepEqual(board.ms, { roll: 27, step: 3, card: 66 }, 'el cliente anima los dados y los pasos con los tiempos del server');
    assert.equal((await S.get('/g/vida/state')).s, 200, 'vista de un anónimo');
    assert.equal((await vact(S, a, 'join')).s, 200); assert.equal((await vact(S, b, 'join')).s, 200); assert.equal((await vact(S, c, 'join')).s, 200);
    assert.equal((await vact(S, b, 'start')).s, 400);
    assert.equal((await vact(S, a, 'bet', { amount: 50 })).s, 200);
    assert.equal((await S.post('/g/vida/act', { id: 'falso', a: 'join' })).j.error, 'Sesión inválida');
    assert.equal((await S.get(`/me?id=${a}`)).j.in, 'vida');
    assert.equal((await S.get(`/me?id=${ext}`)).j.in, null);
    assert.equal((await vact(S, ext, 'roll')).j.error, 'La partida no empezó');
    assert.equal((await vact(S, a, 'start')).s, 200);
    assert.equal((await vact(S, ext, 'roll')).j.error, 'No estás jugando');
    assert.equal(await S.balance(a), 950);
    const views = await Promise.all([a, b, c, ext].map((id) => vget(S, id)));
    views.forEach((v, k) => {
      const txt = JSON.stringify(v);
      for (const t of [a, b, c, ext]) assert.ok(!txt.includes(t), 'la vista no contiene tokens');
      assert.equal(v.phase, 'playing'); assert.equal(v.players.length, 3); assert.ok(!('dk' in v)); assert.ok(!('deck' in v));
      assert.equal(v.joined, k < 3); assert.equal(v.you, k < 3 ? k : -1); assert.equal(v.host, k === 0);
    });
    assert.equal(views[3].can, null);
    assert.deepEqual(views[0].own, views[1].own); assert.equal(views[0].cur, views[2].cur); assert.equal(views[0].pot, 150);
    // jugar un turno por HTTP: solo el de turno puede tirar
    const ids = [a, b, c], cur = views[0].cur, otro = ids[(cur + 1) % 3];
    assert.equal((await vact(S, otro, 'roll')).j.error, 'No es tu turno');
    assert.equal((await vact(S, ids[cur], 'roll')).s, 200);
    const v2 = await vget(S, ids[cur]); assert.equal(v2.tp, 'rolling'); assert.ok(v2.dice.length === 2 && v2.dice.every((d) => d >= 1 && d <= 6));
    assert.equal((await vact(S, ids[cur], 'roll')).j.error, 'No podés tirar ahora');
    // cancelar: devuelve
    assert.equal((await vact(S, b, 'reset')).s, 400);
    assert.equal((await vact(S, a, 'reset')).s, 200);
    assert.deepEqual(await Promise.all([a, b, c].map((id) => S.balance(id))), [1000, 1000, 1000]);
  } finally { await S.stop(); rmAll(env.VIDA_FILE); }
});

test('server: SSE entrega la vista inicial y cada cambio, sin tokens ajenos', async () => {
  const env = vidaEnv(); const S = await startServer('vida-sse', env);
  const ac = new AbortController();
  try {
    const [a, b] = await Promise.all(['Sa', 'Sb'].map((n) => S.login(n)));
    await vact(S, a, 'join');
    const r = await fetch(`${S.base}/g/vida/events?id=${a}`, { signal: ac.signal });
    assert.equal(r.headers.get('content-type'), 'text/event-stream');
    const msgs = []; let buf = '';
    (async () => { const rd = r.body.getReader(); const dec = new TextDecoder(); for (;;) { const { value, done } = await rd.read().catch(() => ({ done: true })); if (done) return; buf += dec.decode(value); let k; while ((k = buf.indexOf('\n\n')) >= 0) { const ch = buf.slice(0, k); buf = buf.slice(k + 2); if (ch.startsWith('data: ')) msgs.push(JSON.parse(ch.slice(6))); } } })();
    await until(() => msgs.length >= 1, 'estado inicial');
    assert.equal(msgs[0].phase, 'lobby'); assert.equal(msgs[0].players.length, 1);
    await vact(S, b, 'join');
    await until(() => msgs.some((m) => m.players.length === 2), 'broadcast al unirse otro');
    assert.ok(!JSON.stringify(msgs).includes(b));
  } finally { ac.abort(); await S.stop(); rmAll(env.VIDA_FILE); }
});

test('server: timeouts — el humano que no juega tira solo, no compra, y tras 3 seguidos juega un bot; puede volver', async () => {
  const env = vidaEnv({ VIDA_TURN_MS: '150', VIDA_STEP_MS: '2' }); const S = await startServer('vida-to', env);
  try {
    const a = await S.login('Ta'); await vact(S, a, 'join'); await vact(S, a, 'addbot'); await vact(S, a, 'start');
    const yo = (v) => v.players[v.you];
    await until(async () => { const v = await vget(S, a); return v.log.some((l) => /Ta sacó/.test(l.t)); }, 'tiró solo', 5000);
    const v1 = await vget(S, a); assert.equal(yo(v1).auto, false, 'una sola vez no alcanza');
    await until(async () => yo(await vget(S, a)).auto, 'toma el control un bot', 8000);
    const v = await vget(S, a);
    const idx = v.log.findIndex((l) => /no responde/.test(l.t));
    assert.ok(idx >= 0, 'avisa que un bot juega por él');
    assert.ok(!v.log.slice(0, idx).some((l) => /^Ta compra/.test(l.t)), 'mientras responde el timeout no compra');
    assert.equal((await vact(S, a, 'resume')).s, 200);
    assert.equal(yo(await vget(S, a)).auto, false);
    await vact(S, a, 'reset');
  } finally { await S.stop(); rmAll(env.VIDA_FILE); }
});

test('server: partida completa con apuesta y bots; el pozo se paga una sola vez y el saldo no queda negativo', async () => {
  const env = vidaEnv({ VIDA_TURN_MS: '30', VIDA_STEP_MS: '2' }); const S = await startServer('vida-full', env);
  try {
    const a = await S.login('Fa'); await vact(S, a, 'join'); await vact(S, a, 'addbot'); await vact(S, a, 'addbot');
    await vact(S, a, 'bet', { amount: 100 }); await vact(S, a, 'limit', { n: 6 });
    assert.equal((await vact(S, a, 'start')).s, 200); assert.equal(await S.balance(a), 900);
    const v = await until(async () => { const x = await vget(S, a); return x.phase === 'over' && x; }, 'termina la partida', 60000);
    const esMio = v.final.winners.includes('Fa');
    assert.equal(v.final.pot, 300);
    assert.equal(await S.balance(a), 900 + (esMio ? (v.final.winners.length === 1 ? 300 : 150) : 0), 'cobra el pozo solo si gana');
    await sleep(100); await vact(S, a, 'reset');
    assert.equal(await S.balance(a), 900 + (esMio ? (v.final.winners.length === 1 ? 300 : 150) : 0), 'cancelar después de terminar no devuelve');
  } finally { await S.stop(); rmAll(env.VIDA_FILE); }
});

test('server: persistencia — reiniciar restaura la partida en curso (con su escrow) y el lobby; un archivo roto no tumba el server', async () => {
  const dataFile = tmpFile('vida-data'), env = vidaEnv({ DATA_FILE: dataFile });
  let S = await startServer('vida-p1', env);
  try {
    const a = await S.login('Pa'); const b = await S.login('Pb');
    await vact(S, a, 'join'); await vact(S, b, 'join'); await vact(S, a, 'addbot');
    await vact(S, a, 'bet', { amount: 40 }); await vact(S, a, 'cash', { n: 2500 }); await vact(S, a, 'limit', { n: 30 });
    const lob = await vget(S, a);
    await S.stop(); await sleep(50);
    S = await startServer('vida-p2', env);
    let v = await vget(S, a);
    assert.equal(v.phase, 'lobby'); assert.equal(v.joined, true); assert.equal(v.host, true);
    assert.deepEqual([v.bet, v.cash0, v.limit], [40, 2500, 30]); assert.deepEqual(v.players.map((p) => p.name), lob.players.map((p) => p.name));
    // empieza y se juega hasta un estado estable de un humano
    await vact(S, a, 'start');
    const humanos = [a, b];
    const turno = await until(async () => { for (const id of humanos) { const x = await vget(S, id); if (x.tp === 'roll' && x.cur === x.you && x.phase === 'playing') { return id; } } return false; }, 'turno de un humano', 10000);
    // no tiene timers de humano a corto plazo (VIDA_TURN_MS = 60 s), así que el estado queda quieto
    await vact(S, turno, 'roll'); await until(async () => ['buy', 'post', 'roll', 'debt', 'card'].includes((await vget(S, turno)).tp) && (await vget(S, turno)).tp !== 'card', 'quieto', 5000);
    const quieto2 = await until(async () => { for (const id of humanos) { const x = await vget(S, id); if (x.cur === x.you && ['buy', 'post', 'debt'].includes(x.tp)) return id; if (x.cur === x.you && x.tp === 'roll' && x.phase === 'playing') await vact(S, id, 'roll'); /* cayó donde no hay decisión: vuelve a tirar */ } return false; }, 'decisión humana pendiente', 40000);
    const antes = await vget(S, quieto2);
    assert.equal(await S.balance(a), 960); assert.equal(await S.balance(b), 960);
    await sleep(400); // deja pasar el guardado diferido
    await S.stop(); await sleep(50);
    S = await startServer('vida-p3', env);
    const despues = await vget(S, quieto2);
    const norm = (x) => { const y = { ...x }; delete y.left; delete y.seq; delete y.say; /* las frases de voz no se guardan */ y.players = x.players.map((p) => ({ ...p, online: 0 })); return y; };
    assert.deepEqual(norm(despues), norm(antes), 'la vista es idéntica tras reiniciar');
    assert.equal(despues.pot, 120);
    assert.equal(await S.balance(a), 960, 'el escrow sigue retenido');
    // la partida sigue: se puede actuar
    const x = despues.tp === 'buy' ? 'pass' : despues.tp === 'post' ? 'endturn' : null;
    if (x) assert.equal((await vact(S, quieto2, x)).s, 200);
    // cancelar devuelve las apuestas guardadas
    assert.equal((await vact(S, a, 'reset')).s, 200);
    assert.equal(await S.balance(a), 1000); assert.equal(await S.balance(b), 1000);
    await S.stop(); await sleep(50);
    // archivo ilegible: el server arranca con la mesa vacía
    fs.writeFileSync(env.VIDA_FILE, '{no es json');
    S = await startServer('vida-p4', env);
    v = await vget(S, a); assert.equal(v.phase, 'lobby'); assert.equal(v.joined, false); assert.equal(v.players.length, 0);
    assert.equal((await vact(S, a, 'join')).s, 200);
  } finally { await S.stop(); rmAll(env.VIDA_FILE, dataFile); }
});

// ================================================================= voces (frases cortas para el cliente)
// Cada frase es { n, s, t } (+ h si es importante). Son públicas: nunca llevan datos ocultos. Se cuentan desde un `n` base.
const SAY_MAX = 45;
const nSay = (M, u) => { const l = M.v(u).say; return l.length ? l[l.length - 1].n : 0; };
const dichas = (M, u, n0) => M.v(u).say.filter((x) => x.n > n0);
const textos = (M, u, n0) => dichas(M, u, n0).map((x) => x.t);
const nameOf = (M, u, i) => M.v(u).players[i].name;

test('voz: tirar los dados — "tira los dados" al empezar, el resultado recién al terminar el giro, y nada por cada paso del peón', async () => {
  const M = mesa(); const T = M.T(); M.a(M.us[0], 'start');
  const cur = actual(M), i = M.v(cur).you, n = nameOf(M, cur, i), n0 = nSay(M, cur);
  assert.match(M.v(cur).say[0].t, /^¡Empieza La Vida! Arranca /, 'avisa quién arranca');
  T.players[i].pos = 0; dados(2, 4);
  assert.equal(M.a(cur, 'roll'), null);
  assert.equal(M.v(cur).tp, 'rolling');
  assert.deepEqual(textos(M, cur, n0), [`${n} tira los dados`], 'mientras giran los dados todavía no dice el resultado');
  await quieto(M.G, cur);
  assert.deepEqual(textos(M, cur, n0), [`${n} tira los dados`, 'Sacó 6'], 'un paso del peón no se narra; Mataderos libre no dice nada');
  const l = dichas(M, cur, n0); assert.ok(l.every((x) => x.s === T.players[i].col), 'el asiento es el color del peón');
  assert.ok(l.every((x) => !x.h), 'son frases comunes (no importantes)');
  M.a(M.us[0], 'reset');
});

test('voz: dobles ("Sacó 8, dobles", sin repetir "tira los dados"), impuesto, compra y rechazo silencioso', async () => {
  const M = mesa(); const T = M.T(); M.a(M.us[0], 'start');
  const cur = actual(M), i = M.v(cur).you, n = nameOf(M, cur, i), n0 = nSay(M, cur);
  T.players[i].pos = 0; dados(2, 2); M.a(cur, 'roll'); await quieto(M.G, cur);                // 4: Monotributo $200
  assert.deepEqual(textos(M, cur, n0), [`${n} tira los dados`, 'Sacó 4, dobles', 'Paga 200 de Monotributo']);
  const n1 = nSay(M, cur); dados(1, 1); M.a(cur, 'roll'); await quieto(M.G, cur);            // 6: Mataderos libre
  assert.deepEqual(textos(M, cur, n1), ['Sacó 2, dobles'], 'la tirada repetida no se anuncia');
  const n2 = nSay(M, cur); assert.equal(M.a(cur, 'pass'), null);
  assert.deepEqual(textos(M, cur, n2), [], 'rechazar la compra no se narra');
  const n3 = nSay(M, cur); dados(1, 2); M.a(cur, 'roll'); await quieto(M.G, cur);            // 6+3 = 9: Floresta
  assert.equal(M.v(cur).tp, 'buy'); assert.equal(M.a(cur, 'buy'), null);
  assert.deepEqual(textos(M, cur, n3), ['Sacó 3', 'Compra Floresta']);
  M.a(M.us[0], 'reset');
});

test('voz: alquiler con monto, lugar y a quién; sueldo al pasar por la Salida', async () => {
  const M = mesa(); const T = M.T(); M.a(M.us[0], 'start');
  const cur = actual(M), i = M.v(cur).you, j = i ^ 1, n = nameOf(M, cur, i), dn = nameOf(M, cur, j);
  T.own[3] = j; T.players[i].pos = 0; T.tp = 'roll'; T.cur = i; T.dbls = 0; const n0 = nSay(M, cur);
  dados(2, 1); M.a(cur, 'roll'); await quieto(M.G, cur);
  assert.deepEqual(textos(M, cur, n0), [`${n} tira los dados`, 'Sacó 3', `Paga 5 a ${dn} por Barracas`]);
  // sueldo: pasa por la Salida (38 + 5 = 3: Barracas, ahora del dueño de turno → no paga)
  T.tp = 'roll'; T.cur = i; T.players[i].pos = 38; T.dbls = 0; T.own[3] = i; const n1 = nSay(M, cur);
  dados(2, 3); M.a(cur, 'roll'); await quieto(M.G, cur);
  assert.deepEqual(textos(M, cur, n1), [`${n} tira los dados`, 'Sacó 5', 'Cobra el sueldo']);
  M.a(M.us[0], 'reset');
});

test('voz: cárcel — operativo, tres dobles, intentos de salida, fianza, carta y dobles', async () => {
  const M = mesa(); const T = M.T(); M.a(M.us[0], 'start');
  const cur = actual(M), i = M.v(cur).you, n = nameOf(M, cur, i), P = T.players[i];
  P.pos = 26; let n0 = nSay(M, cur); dados(1, 3); M.a(cur, 'roll'); await quieto(M.G, cur);   // 30: preso
  assert.deepEqual(textos(M, cur, n0), [`${n} tira los dados`, 'Sacó 4', 'Operativo, va preso']);
  M.a(cur, 'endturn'); T.cur = i; T.tp = 'roll'; T.dbls = 0;
  n0 = nSay(M, cur); assert.equal(M.a(cur, 'jailpay'), null);
  assert.deepEqual(textos(M, cur, n0), [`${n} paga 50 y sale`]);
  P.jail = true; P.jt = 0; P.jc = ['suerte']; n0 = nSay(M, cur); M.a(cur, 'jailcard');
  assert.deepEqual(textos(M, cur, n0), [`${n} usa su carta y sale`]);
  P.jail = true; P.jt = 0; P.pos = 10; T.tp = 'roll'; n0 = nSay(M, cur); dados(1, 2); M.a(cur, 'roll'); await quieto(M.G, cur);
  assert.deepEqual(textos(M, cur, n0), [`${n} tira para salir`, 'Sacó 3, sigue preso']);
  T.tp = 'roll'; T.cur = i; n0 = nSay(M, cur); dados(2, 3); M.a(cur, 'roll'); await quieto(M.G, cur);    // 2º intento
  T.tp = 'roll'; T.cur = i; T.own[15] = -1; n0 = nSay(M, cur); dados(2, 3); M.a(cur, 'roll'); await quieto(M.G, cur);
  assert.deepEqual(textos(M, cur, n0), [`${n} tira para salir`, 'Sacó 5, paga 50 de fianza y sale']);
  M.a(cur, 'pass');
  P.jail = true; P.jt = 0; P.pos = 10; T.tp = 'roll'; T.cur = i; T.own[16] = -1; n0 = nSay(M, cur); dados(3, 3); M.a(cur, 'roll'); await quieto(M.G, cur);
  assert.deepEqual(textos(M, cur, n0).slice(0, 2), [`${n} tira para salir`, 'Sacó dobles, sale de la comisaría']);
  // tres dobles seguidos: preso sin mover
  M.a(M.us[0], 'reset');
  const M2 = mesa(); const T2 = M2.T(); M2.a(M2.us[0], 'start');
  const c2 = actual(M2), i2 = M2.v(c2).you; T2.players[i2].pos = 0; T2.dbls = 2; T2.tp = 'roll'; n0 = nSay(M2, c2);
  dados(3, 3); M2.a(c2, 'roll'); await quieto(M2.G, c2);
  assert.deepEqual(textos(M2, c2, n0), ['Tres dobles seguidos, ¡preso!']);
  M2.a(M2.us[0], 'reset');
});

test('voz: cartas — se anuncia el mazo al sacarla y el efecto recién cuando se aplica', async () => {
  const M = mesa(); M.a(M.us[0], 'start');
  const cur = actual(M), i = M.v(cur).you, T = M.T();
  const caso = async (deck, idx, desde, esperado, extra = {}) => {
    const n0 = nSay(M, cur); T.tp = 'roll'; T.cur = i; T.players[i].pos = desde; T.players[i].jail = false; T.dbls = 0;
    T.dk[deck] = [idx, ...T.dk[deck].filter((x) => x !== idx)]; if (extra.antes) extra.antes();
    dados(1, 2); assert.equal(M.a(cur, 'roll'), null);
    await until(() => M.v(cur).tp === 'card', 'carta a la vista', 3000);
    const antes = textos(M, cur, n0);
    assert.equal(antes[antes.length - 1], `Carta de ${deck === 'suerte' ? 'Suerte' : 'Imprevisto'}`, 'al sacar la carta no adelanta el efecto');
    await quieto(M.G, cur);
    const t = textos(M, cur, n0); assert.deepEqual(t.slice(antes.length), esperado, deck + ' ' + idx);
    if (M.v(cur).tp === 'buy') M.a(cur, 'pass');
  };
  await caso('suerte', 0, 4, ['Cobra 100']);
  await caso('imprevisto', 6, 14, ['Paga 100']);
  await caso('suerte', 4, 4, ['Avanza hasta Palermo']);
  await caso('suerte', 6, 4, ['Retrocede 3 lugares', 'Paga 200 de Monotributo']);
  await caso('suerte', 7, 4, ['Va al próximo transporte']);
  await caso('suerte', 8, 4, ['Va al próximo servicio']);
  await caso('suerte', 14, 4, ['Va preso']);
  await caso('imprevisto', 14, 14, ['Guarda la carta de salir libre']);
  M.a(M.us[0], 'reset');
});

test('voz: deuda, hipoteca, pago de la deuda y quiebra con ganador (importantes)', async () => {
  const M = mesa(); const T = M.T(); M.a(M.us[0], 'start');
  const cur = actual(M), i = M.v(cur).you, j = i ^ 1, n = nameOf(M, cur, i), dn = nameOf(M, cur, j);
  giveGroup(T, j, 'norte'); for (const sq of GSQ.norte) T.lvl[sq] = 2;
  give(T, i, 5, 15); T.players[i].cash = 100; T.players[j].cash = 0; T.tp = 'roll'; T.cur = i; T.players[i].pos = 14; T.dbls = 0;
  let n0 = nSay(M, cur); dados(3, 4); M.a(cur, 'roll'); await quieto(M.G, cur);
  assert.deepEqual(textos(M, cur, n0), [`${n} tira los dados`, 'Sacó 7', `${n} debe 250 a ${dn}`]);
  n0 = nSay(M, cur); M.a(cur, 'mortgage', { sq: 5 }); M.a(cur, 'mortgage', { sq: 15 });
  assert.deepEqual(textos(M, cur, n0), [`${n} hipoteca Tren Sarmiento`, `${n} hipoteca Subte Línea A`, 'Pagó la deuda de 250']);
  // quiebra: el acreedor se queda con todo y gana
  M.a(M.us[0], 'reset');
  const M2 = mesa(); const T2 = M2.T(); M2.a(M2.us[0], 'start');
  const c2 = actual(M2), i2 = M2.v(c2).you, j2 = i2 ^ 1, n2 = nameOf(M2, c2, i2), d2 = nameOf(M2, c2, j2);
  giveGroup(T2, j2, 'norte'); for (const sq of GSQ.norte) T2.lvl[sq] = 3;
  give(T2, i2, 5, 15); T2.mort[15] = true; T2.players[i2].cash = 20; T2.players[j2].cash = 100; T2.tp = 'roll'; T2.cur = i2; T2.players[i2].pos = 14; T2.dbls = 0;
  n0 = nSay(M2, c2); dados(3, 4); M2.a(c2, 'roll'); await quieto(M2.G, c2);
  const l = dichas(M2, c2, n0);
  assert.deepEqual(l.map((x) => x.t), [`${n2} tira los dados`, 'Sacó 7', `${n2} quiebra: todo pasa a ${d2}`, `¡Ganó ${d2}!`]);
  assert.deepEqual(l.map((x) => !!x.h), [false, false, true, true], 'quiebra y ganador son importantes');
  assert.equal(l[3].s, T2.players[j2].col, 'el ganador habla con su tono');
  M2.a(M2.us[0], 'reset');
});

test('voz: rendirse con 3 jugadores dice la quiebra (al banco) y la partida sigue sin ganador', async () => {
  const M = mesa({ humanos: 3 }); M.a(M.us[0], 'start');
  const cur = actual(M), i = M.v(cur).you, n = nameOf(M, cur, i), n0 = nSay(M, cur);
  assert.equal(M.a(cur, 'surrender'), null);
  const l = dichas(M, cur, n0); assert.deepEqual(l.map((x) => x.t), [`${n} quiebra`]); assert.equal(l[0].h, 1);
  M.a(M.us[0], 'reset');
});

test('voz: construir, hipotecar, vender y levantar hipoteca con nombre; intercambio cerrado', async () => {
  const M = mesa({ humanos: 3 }); const T = M.T(); const [h, b, c] = M.us; M.a(h, 'start');
  const [ih, ib] = [h, b].map((u) => M.v(u).you), nh = nameOf(M, h, ih), nb = nameOf(M, h, ib);
  giveGroup(T, ih, 'sur'); give(T, ib, 6); T.tp = 'post'; T.cur = ih; T.players[ih].cash = 1000;
  let n0 = nSay(M, h);
  assert.equal(M.a(h, 'build', { sq: GSQ.sur[0] }), null); assert.equal(M.a(h, 'sell', { sq: GSQ.sur[0] }), null);
  assert.deepEqual(textos(M, h, n0), [`${nh} construye en Pompeya`, `${nh} vende en Pompeya`]);
  n0 = nSay(M, h); assert.equal(M.a(h, 'mortgage', { sq: GSQ.sur[0] }), null); assert.equal(M.a(h, 'unmortgage', { sq: GSQ.sur[0] }), null);
  assert.deepEqual(textos(M, h, n0), [`${nh} hipoteca Pompeya`, `${nh} levanta la hipoteca de Pompeya`]);
  n0 = nSay(M, h);
  assert.equal(M.a(h, 'trade', { to: ib, give: { cash: 10, props: [] }, get: { cash: 0, props: [6] } }), null);
  assert.deepEqual(textos(M, h, n0), [], 'solo se narra el trato cerrado, no cada oferta');
  assert.equal(M.a(b, 'taccept', { tid: M.v(b).trades[0].id }), null);
  assert.deepEqual(textos(M, h, n0), [`${nh} y ${nb} cerraron un trato`]);
  assert.ok(!c.token || !JSON.stringify(M.v(h).say).includes(c.token));
  M.a(h, 'reset');
});

test('voz: con nombres de 12 letras y el alquiler más caro ninguna frase pasa de 45 caracteres', async () => {
  const mk = (n) => { const u = db.login(n, '1234').user; db.credit(u, 1000 - u.balance, 'test'); return u; };
  const file = tmpFile('vida-unit'); files.push(file); process.env.VIDA_FILE = file;
  const G = V(db), us = [mk('Nombrelargo1'), mk('Nombrelargo2')];
  const a = (u, act, x = {}) => G.act(u.token, { a: act, ...x });
  for (const u of us) a(u, 'join');
  a(us[0], 'start'); const M = { G, us, a, v: (u) => G.view(u.token), T: G.T };
  const T = G.T(), cur = actual(M), i = M.v(cur).you, j = i ^ 1, MAD = idx('Puerto Madero'), n0 = nSay(M, cur);
  giveGroup(T, j, 'premium'); T.lvl[MAD] = 5; T.lvl[GSQ.premium[0]] = 5; T.players[i].cash = 3000; T.tp = 'roll'; T.cur = i; T.players[i].pos = 30; T.dbls = 0;
  dados(4, 5); a(cur, 'roll'); await quieto(G, cur);   // 39: Puerto Madero con edificio: $2000
  const t = textos(M, cur, n0);
  assert.ok(t.some((x) => x === `Paga 2000 a ${nameOf(M, cur, j)} por Puerto Madero`), t.join(' | '));
  // deuda y quiebra con el nombre más largo
  T.players[i].cash = 10; T.tp = 'roll'; T.cur = i; T.players[i].pos = 30; dados(4, 5); a(cur, 'roll'); await quieto(G, cur);
  const all = M.v(cur).say; assert.ok(all.length > 0 && all.every((x) => x.t.length <= SAY_MAX), all.map((x) => x.t).join(' | '));
  assert.ok(all.every((x) => x.t.length <= SAY_MAX));
  a(us[0], 'reset');
});

test('voz: la view incluye `say` con n creciente, igual para todos, sin datos ocultos y sin símbolo "$"', async () => {
  const M = mesa({ humanos: 1, bots: 3, limit: 12 }); const [h] = M.us; M.a(h, 'start');
  const vistos = new Map(); let ult = 0;
  await jugarHasta(M, () => {
    const l = M.v(h).say; assert.ok(l.length <= 8);
    for (const x of l) { if (!vistos.has(x.n)) { vistos.set(x.n, x); } }
    assert.ok(l.every((x, k, ar) => k === 0 || x.n > ar[k - 1].n), 'numeración creciente');
    assert.ok(l.every((x) => Object.keys(x).every((k) => ['n', 's', 't', 'h'].includes(k)) && Number.isInteger(x.s) && x.s >= 0 && x.s < 8), 'solo n, s, t y h');
    ult = Math.max(ult, ...l.map((x) => x.n));
    return M.v(h).phase === 'over';
  }, 90000);
  const todas = [...vistos.values()].sort((a, b) => a.n - b.n);
  assert.ok(todas.length > 20, 'una partida con bots genera frases (' + todas.length + ')');
  assert.ok(todas.every((x) => x.t.length <= SAY_MAX && x.t.split(/\s+/).length <= 8), 'cortas: ' + todas.filter((x) => x.t.length > SAY_MAX || x.t.split(/\s+/).length > 8).map((x) => x.t).join(' | '));
  assert.ok(todas.every((x) => !x.t.includes('$') && !x.t.includes(h.token)), 'sin "$" ni tokens');
  const hi = todas.filter((x) => x.h); assert.ok(hi.every((x) => /quiebra|^¡Ganó|^¡Ganaron|^¡Empate/.test(x.t)), 'importantes: solo quiebras y resultado final');
  const v = M.v(h), f = v.say[v.say.length - 1]; assert.ok(f.h && /^¡(Ganó|Ganaron|Empate)/.test(f.t), 'la última es el ganador: ' + f.t);
  assert.ok(v.final.winners.some((w) => f.t.includes(w)) || /Empate/.test(f.t));
  // después de "tira los dados" viene siempre el resultado (nunca otra cosa en el medio)
  todas.forEach((x, k) => { const sig = todas[k + 1]; if (/ tira (los dados|para salir)$/.test(x.t) && sig && sig.n === x.n + 1) assert.match(sig.t, /^(Sacó |Tres dobles)|trato|quiebra/, x.t + ' / ' + sig.t); });
  M.a(h, 'reset');
});

test('voz: dos jugadores reciben exactamente las mismas frases; la lista no se reinicia al volver al lobby', async () => {
  const M = mesa(); M.a(M.us[0], 'start');
  const [u, w] = M.us; assert.deepEqual(M.v(u).say, M.v(w).say);
  const k0 = nSay(M, u); assert.ok(k0 >= 1);
  M.a(u, 'reset'); M.a(u, 'start');
  assert.ok(nSay(M, u) > k0, 'la numeración sigue creciendo en la partida siguiente');
  M.a(u, 'reset');
});

test('server: la vista por HTTP lleva las frases (empieza la partida y tira los dados)', async () => {
  const env = vidaEnv(); const S = await startServer('vida-say', env);
  try {
    const [a, b] = await Promise.all(['Qa', 'Qb'].map((n) => S.login(n)));
    await vact(S, a, 'join'); await vact(S, b, 'join');
    assert.deepEqual((await vget(S, a)).say, [], 'sin frases antes de empezar');
    await vact(S, a, 'start');
    const v = await vget(S, a); assert.match(v.say[0].t, /^¡Empieza La Vida! Arranca (Qa|Qb)$/);
    assert.deepEqual(v.say, (await vget(S, b)).say);
    const ids = [a, b], cur = ids[v.cur];
    assert.equal((await vact(S, cur, 'roll')).s, 200);
    const v2 = await vget(S, a); assert.ok(v2.say.some((x) => / tira los dados$/.test(x.t)));
    assert.ok(!JSON.stringify(v2.say).includes(a) && !JSON.stringify(v2.say).includes(b));
  } finally { await S.stop(); rmAll(env.VIDA_FILE); }
});
