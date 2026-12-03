// Reglas de "La Vida" (juego de tablero): lógica pura (movimiento, alquileres, construcción, hipotecas, quiebra, cartas,
// intercambios), flujo de turnos dentro del mismo proceso (con dados controlados) y partidas contra `node server.js`
// (permisos, apuestas/pozo, privacidad de la vista, timeouts y persistencia).
const VIDA_FILE_UNIT = require('node:path').join(require('node:os').tmpdir(), `vida-unit-${process.pid}-${Date.now()}.json`);
Object.assign(process.env, { VIDA_FILE: VIDA_FILE_UNIT, VIDA_STEP_MS: '2', VIDA_TURN_MS: '60000', BOT_SPEED: '0.02' });
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { inProcessDb, rigRandom, startServer, until, sleep, tmpFile, rmData } = require('./helpers');

const db = inProcessDb('vida-unit');
const V = require('../games/vida');
const { BOARD, GSQ, SALARY } = V;
const rnd = rigRandom();
test.after(() => { rnd.restore(); for (const f of [VIDA_FILE_UNIT, VIDA_FILE_UNIT + '.tmp']) try { fs.unlinkSync(f); } catch { /* no existía */ } });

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

