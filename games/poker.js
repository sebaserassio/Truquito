// Póker Texas Hold'em No-Limit. Mesa única, 2 a 10 jugadores (humanos + bots de la casa).
// Las fichas de mesa son plata del saldo: se descuentan al sentarse (escrow) y vuelven al levantarse.
// Cartas como texto de 2 letras: rango (23456789TJQKA) + palo (s h d c). Ej.: 'As', 'Td'.
const crypto = require('crypto');
const sayFeed = require('../sayfeed');

const RANKS = '23456789TJQKA', SUITS = 'shdc';
const MAX_SEATS = 10;
const BLINDS = [[5, 10], [10, 20], [25, 50], [50, 100]];
const STREETS = ['preflop', 'flop', 'turn', 'river'];
const BOT_NAMES = ['Beto', 'Lola', 'Tano', 'Maru', 'Pipo', 'Nina', 'Fede', 'Cuca', 'Rufo', 'Mimi'];

// ---------- cartas y evaluador (funciones puras, exportadas para los tests) ----------
const rv = (c) => RANKS.indexOf(c[0]) + 2;
const fresh = () => { const d = []; for (const s of SUITS) for (const r of RANKS) d.push(r + s); return d; };
function shuffle(d) {
  for (let i = d.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [d[i], d[j]] = [d[j], d[i]]; }
  return d;
}

// alto de la escalera dentro de un conjunto de rangos (la rueda A-2-3-4-5 vale 5); 0 si no hay
function straightHigh(ranks) {
  const has = new Set(ranks);
  if (has.has(14)) has.add(1);
  for (let h = 14; h >= 5; h--) {
    let ok = true;
    for (let k = 0; k < 5; k++) if (!has.has(h - k)) { ok = false; break; }
    if (ok) return h;
  }
  return 0;
}

// categoría (0 carta alta … 8 escalera de color) + desempates, para 5 a 7 cartas
function rank7(cards) {
  const cnt = new Array(15).fill(0), bySuit = {};
  for (const c of cards) { const r = rv(c); cnt[r]++; (bySuit[c[1]] = bySuit[c[1]] || []).push(r); }
  let fl = null;
  for (const s in bySuit) if (bySuit[s].length >= 5) fl = { suit: s, ranks: bySuit[s].slice().sort((a, b) => b - a) };
  if (fl) { const h = straightHigh(fl.ranks); if (h) return { cat: 8, tb: [h], suit: fl.suit }; }
  const rs = [];
  for (let r = 14; r >= 2; r--) if (cnt[r]) rs.push(r);
  const quad = rs.find((r) => cnt[r] === 4);
  if (quad) return { cat: 7, tb: [quad, rs.find((r) => r !== quad)] };
  const trips = rs.filter((r) => cnt[r] >= 3);
  const pairs = rs.filter((r) => cnt[r] >= 2);
  if (trips.length) {
    const pr = pairs.find((r) => r !== trips[0]);
    if (pr) return { cat: 6, tb: [trips[0], pr] };
  }
  if (fl) return { cat: 5, tb: fl.ranks.slice(0, 5), suit: fl.suit };
  const sh = straightHigh(rs);
  if (sh) return { cat: 4, tb: [sh] };
  if (trips.length) return { cat: 3, tb: [trips[0], ...rs.filter((r) => r !== trips[0]).slice(0, 2)] };
  if (pairs.length >= 2) return { cat: 2, tb: [pairs[0], pairs[1], rs.find((r) => r !== pairs[0] && r !== pairs[1])] };
  if (pairs.length) return { cat: 1, tb: [pairs[0], ...rs.filter((r) => r !== pairs[0]).slice(0, 3)] };
  return { cat: 0, tb: rs.slice(0, 5) };
}
const scoreOf = (cat, tb) => { let s = cat; for (let i = 0; i < 5; i++) s = s * 15 + (tb[i] || 0); return s; };

const RN_S = { 2: 'dos', 3: 'tres', 4: 'cuatro', 5: 'cinco', 6: 'seis', 7: 'siete', 8: 'ocho', 9: 'nueve', 10: 'diez', 11: 'jota', 12: 'reina', 13: 'rey', 14: 'as' };
const RN_P = { 2: 'doses', 3: 'treses', 4: 'cuatros', 5: 'cincos', 6: 'seises', 7: 'sietes', 8: 'ochos', 9: 'nueves', 10: 'dieces', 11: 'jotas', 12: 'reinas', 13: 'reyes', 14: 'ases' };
function describe(cat, tb) {
  switch (cat) {
    case 8: return tb[0] === 14 ? 'Escalera real' : `Escalera de color al ${RN_S[tb[0]]}`;
    case 7: return `Póker de ${RN_P[tb[0]]}`;
    case 6: return `Full de ${RN_P[tb[0]]} y ${RN_P[tb[1]]}`;
    case 5: return `Color al ${RN_S[tb[0]]}`;
    case 4: return `Escalera al ${RN_S[tb[0]]}`;
    case 3: return `Trío de ${RN_P[tb[0]]}`;
    case 2: return `Doble par de ${RN_P[tb[0]]} y ${RN_P[tb[1]]}`;
    case 1: return `Par de ${RN_P[tb[0]]}`;
    default: return `Carta alta: ${RN_S[tb[0]]}`;
  }
}
// ---------- frases para la voz (públicas: nada de cartas ocultas; las manos solo salen en el showdown) ----------
const SAY_CHARS = 45, SAY_WORDS = 8;
const fitsSay = (t) => t.length <= SAY_CHARS && t.split(/\s+/).length <= SAY_WORDS;
const sayPick = (...opts) => opts.find(fitsSay) || opts[opts.length - 1]; // el último es el más corto
const HAND_SHORT = ['carta alta', 'par', 'doble par', 'trío', 'escalera', 'color', 'full', 'póker', 'escalera de color'];
const spokenHand = (e) => (e.cat === 0 ? `${RN_S[e.tb[0]]} alto` : e.desc.toLowerCase());
const joinNames = (a) => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' y ' + a[a.length - 1]);
const CAT_KEY = ['carta-alta', 'par', 'doble-par', 'trio', 'escalera', 'color', 'full', 'poker', 'escalera-color'];

// las 5 cartas que forman la mano
function pickBest(cards, r) {
  const pool = cards.slice(), out = [];
  const take = (rank, n, suit) => {
    for (let k = 0; k < n; k++) {
      const i = pool.findIndex((c) => rv(c) === rank && (!suit || c[1] === suit));
      if (i >= 0) out.push(pool.splice(i, 1)[0]);
    }
  };
  const { cat, tb } = r;
  if (cat === 8 || cat === 4) {
    const ranks = []; for (let k = 0; k < 5; k++) ranks.push(tb[0] - k === 1 ? 14 : tb[0] - k);
    for (const x of ranks) take(x, 1, cat === 8 ? r.suit : undefined);
  } else if (cat === 5) for (const x of tb) take(x, 1, r.suit);
  else {
    const pat = { 7: [4, 1], 6: [3, 2], 3: [3, 1, 1], 2: [2, 2, 1], 1: [2, 1, 1, 1], 0: [1, 1, 1, 1, 1] }[cat];
    pat.forEach((n, i) => take(tb[i], n));
  }
  return out;
}

function evaluate(cards) {
  if (!Array.isArray(cards) || cards.length < 5 || cards.length > 7) throw new Error('Se necesitan de 5 a 7 cartas');
  const r = rank7(cards);
  return { cat: r.cat, key: CAT_KEY[r.cat], tb: r.tb, score: scoreOf(r.cat, r.tb), desc: describe(r.cat, r.tb), best: pickBest(cards, r) };
}

// ---------- apuestas y botes (puras) ----------
// Límites de la acción de un jugador. `max`/`min` son totales de la calle ("subir A").
function raiseBounds({ curBet, lastRaise, bet, stack, bb, canRaise }) {
  const toCall = Math.max(0, curBet - bet), max = bet + stack;
  const out = { toCall, canCheck: toCall === 0, canCall: toCall > 0 && stack > 0, callAmt: Math.min(toCall, stack), kind: null, min: 0, max };
  if (stack > toCall && canRaise) {
    out.kind = curBet === 0 ? 'bet' : 'raise';
    out.min = Math.min(curBet === 0 ? bb : curBet + lastRaise, max);
  }
  return out;
}

// ps: [{id,total,folded}] -> [{amount, eligible:[id]}] (principal primero, luego laterales)
function buildPots(ps) {
  const levels = [...new Set(ps.filter((p) => p.total > 0).map((p) => p.total))].sort((a, b) => a - b);
  const pots = []; let prev = 0, carry = 0;
  for (const L of levels) {
    let amount = carry; carry = 0;
    for (const p of ps) amount += Math.min(p.total, L) - Math.min(p.total, prev);
    prev = L;
    const eligible = ps.filter((p) => !p.folded && p.total >= L).map((p) => p.id);
    if (!eligible.length) { carry = amount; continue; }
    const last = pots[pots.length - 1];
    if (last && last.eligible.length === eligible.length && last.eligible.every((x) => eligible.includes(x))) last.amount += amount;
    else pots.push({ amount, eligible });
  }
  if (carry && pots.length) pots[pots.length - 1].amount += carry;
  return pots;
}

// pots + puntaje de cada jugador en el showdown + ids ordenados desde la izquierda del botón
// -> { won: {id: fichas}, pots: [{amount, eligible, winners}] }. La ficha impar va al primero a la izquierda del botón.
function distribute(pots, scores, order) {
  const won = {}, detail = [];
  for (const pot of pots) {
    const el = order.filter((id) => pot.eligible.includes(id));
    const best = Math.max(...el.map((id) => scores[id]));
    const winners = el.filter((id) => scores[id] === best);
    const share = Math.floor(pot.amount / winners.length);
    let rem = pot.amount - share * winners.length;
    for (const id of winners) { won[id] = (won[id] || 0) + share + (rem > 0 ? 1 : 0); if (rem > 0) rem--; }
    detail.push({ amount: pot.amount, eligible: pot.eligible, winners });
  }
  return { won, pots: detail };
}

// ---------- IA de los bots ----------
function equity(hole, board, nOpp, sims) {
  const rest = fresh().filter((c) => !hole.includes(c) && !board.includes(c));
  const need = nOpp * 2 + 5 - board.length;
  let wins = 0;
  for (let k = 0; k < sims; k++) {
    for (let i = 0; i < need; i++) { const j = i + Math.floor(Math.random() * (rest.length - i)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
    const full = board.concat(rest.slice(nOpp * 2, need));
    const me = evaluate(hole.concat(full)).score;
    let lost = false, ties = 1;
    for (let o = 0; o < nOpp && !lost; o++) {
      const sc = evaluate([rest[o * 2], rest[o * 2 + 1], ...full]).score;
      if (sc > me) lost = true; else if (sc === me) ties++;
    }
    if (!lost) wins += 1 / ties;
  }
  return wins / sims;
}

module.exports = function (db) {
  const ACT_MS = +process.env.POKER_ACT_MS || 30000;   // por jugada
  const NEXT_MS = +process.env.POKER_NEXT_MS || 5000;  // pausa entre manos
  const RUN_MS = +process.env.POKER_RUN_MS || 1500;    // entre calles cuando todos están all-in
  const BOT_MS = +process.env.POKER_BOT_MS || 1000;    // "piensan" entre 1x y 2x esto
  const IDLE_MS = +process.env.POKER_IDLE_MS || 600000; // sentado afuera y desconectado: se le devuelven las fichas

  const T = { phase: 'lobby', started: false, sb: 10, bb: 20, seats: [], btn: -1, hostId: null, handNo: 0, log: [] };
  let H = null, uidSeq = 0, tickN = 0;
  let turnT = null, nextT = null, runT = null, botT = null;
  const clients = new Map();
  const feed = sayFeed();
  // Voz: s = asiento que habla (cambia el tono); sin asiento = crupier. Los clientes dicen una frase a la vez (~1 s cada una) y los bots
  // juegan cada 1-2 s, así que se estima cuánto tiene encolado la voz (voz.busy): si ya va atrasada, los retiros / pasadas / igualadas
  // (frases "menores") se saltean y los retiros se resumen en una sola frase; ganador, calles y apuestas siempre salen.
  const SAY_BACKLOG = process.env.POKER_SAY_BACKLOG !== undefined ? +process.env.POKER_SAY_BACKLOG : 800; // ms de atraso tolerado (0 = decir todo)
  const voz = { busy: 0, folds: [] };
  const speak = (s, t, hi) => { voz.busy = Math.max(voz.busy, Date.now()) + (250 + t.length * 70) / 1.08 + 120; feed.say(s ? s.uid : 0, t, hi); };
  function flushFolds() {
    const f = voz.folds.splice(0), nm = f.map((x) => x.name);
    if (f.length) speak(f[0], sayPick(f.length === 1 ? `${nm[0]} se retira` : `${joinNames(nm)} se retiran`, `Se retiran ${f.length}`));
  }
  const say = (s, t, hi) => { flushFolds(); speak(s, t, hi); };
  function sayMinor(p, t, fold) {
    if (SAY_BACKLOG > 0 && voz.busy - Date.now() > SAY_BACKLOG) { if (fold) voz.folds.push(p); return; }
    say(p, t);
  }
  const later = (fn, ms) => { const t = setTimeout(fn, ms); if (t.unref) t.unref(); return t; }; // no retienen el proceso (tests)

  const minBuy = () => T.bb * 20, maxBuy = () => T.bb * 100, botStack = () => T.bb * 60;
  const log = (t) => { T.log.push(t); if (T.log.length > 40) T.log.shift(); };
  const seatOf = (id) => T.seats.find((s) => s.id === id);
  const online = (s) => !!(clients.get(s.id) && clients.get(s.id).size);
  const potTotal = () => (H ? H.players.reduce((a, p) => a + p.total, 0) : 0);
  const clearTimers = () => { clearTimeout(turnT); clearTimeout(nextT); clearTimeout(runT); clearTimeout(botT); tickN++; };
  const fmtN = (n) => Number(n).toLocaleString('es-AR');

  // ---------- mesa ----------
  function newSeat(id, name, bot, stack) {
    return { uid: ++uidSeq, id, name, bot, stack, bet: 0, total: 0, cards: [], inHand: false, folded: false, allin: false, acted: false, betAtAct: 0,
      sitOut: false, sitSince: 0, timeouts: 0, leaveAfter: false, lastAct: '', won: 0,
      pers: { aggr: 0.7 + Math.random() * 0.6, bluff: 0.03 + Math.random() * 0.1 } };
  }
  const humans = () => T.seats.filter((s) => !s.bot);
  function resetTable() {
    clearTimers();
    T.seats = []; T.phase = 'lobby'; T.started = false; T.btn = -1; T.hostId = null; H = null; T.log = [];
  }
  function removeSeat(s) {
    const i = T.seats.indexOf(s);
    if (i < 0) return;
    T.seats.splice(i, 1);
    if (i <= T.btn) T.btn--;
    if (T.hostId === s.id) { const h = humans()[0]; T.hostId = h ? h.id : null; }
    if (!humans().length) resetTable();
  }
  function cashOut(s, why) {
    if (s.bot || s.stack <= 0) { s.stack = 0; return; }
    const u = db.byId(s.id);
    if (u) db.credit(u, s.stack, why || 'Póker: fichas devueltas');
    s.stack = 0;
  }
  const canStart = () => { const e = T.seats.filter((s) => s.stack > 0 && !s.sitOut && !s.leaveAfter); return e.length >= 2 && e.some((s) => !s.bot); };
  function tryStart() {
    if (!T.started || T.phase !== 'wait' || !canStart()) return;
    clearTimeout(nextT);
    nextT = later(() => { if (T.phase === 'wait' && canStart()) { startHand(); broadcast(); } }, Math.min(1000, NEXT_MS));
  }

  // ---------- mano ----------
  function startHand() {
    clearTimers();
    for (const s of T.seats) if (s.bot && s.stack < T.bb * 10) s.stack = botStack(); // la casa repone
    const part = T.seats.filter((s) => s.stack > 0 && !s.sitOut && !s.leaveAfter);
    const n = T.seats.length;
    let i = T.btn;
    do { i = (i + 1 + n) % n; } while (!part.includes(T.seats[i]));
    T.btn = i;
    for (const s of T.seats) Object.assign(s, { bet: 0, total: 0, cards: [], inHand: false, folded: false, allin: false, acted: false, betAtAct: 0, lastAct: '', won: 0 });
    const players = T.seats.filter((s) => part.includes(s));
    for (const s of players) s.inHand = true;
    const dealer = T.seats[T.btn], di = players.indexOf(dealer), hu = players.length === 2, L = players.length;
    const sbSeat = hu ? dealer : players[(di + 1) % L], bbSeat = players[(di + (hu ? 1 : 2)) % L];
    voz.folds = [];
    H = { players, dealer, sbSeat, bbSeat, deck: shuffle(fresh()), board: [], street: 'preflop', curBet: 0, lastRaise: T.bb, turn: null, deadline: 0, reveal: false, result: null, nextAt: 0 };
    for (let k = 0; k < 2; k++) for (let j = 1; j <= L; j++) players[(di + j) % L].cards.push(H.deck.pop());
    const post = (s, amt) => { const a = Math.min(amt, s.stack); s.stack -= a; s.bet += a; s.total += a; if (!s.stack) s.allin = true; };
    post(sbSeat, T.sb); post(bbSeat, T.bb);
    H.curBet = Math.max(sbSeat.bet, bbSeat.bet);
    T.phase = 'play'; T.handNo++;
    log(`— Mano ${T.handNo} · ciegas ${T.sb}/${T.bb} · botón ${dealer.name} —`);
    proceed(bbSeat);
  }

  const needsAct = (p) => !p.folded && !p.allin && (!p.acted || p.bet < H.curBet);
  function nextActor(from) {
    const ps = H.players, canAct = ps.filter((p) => !p.folded && !p.allin);
    if (canAct.length === 0 || (canAct.length === 1 && canAct[0].bet >= H.curBet)) return null;
    const k = ps.indexOf(from);
    for (let j = 1; j <= ps.length; j++) { const p = ps[(k + j) % ps.length]; if (needsAct(p)) return p; }
    return null;
  }
  function proceed(from) {
    const live = H.players.filter((p) => !p.folded);
    if (live.length === 1) { H.act = null; return winByFold(live[0]); } // el último retiro lo cuenta el ganador
    if (H.act) { H.act.minor ? sayMinor(H.act.s, H.act.t, H.act.fold) : say(H.act.s, H.act.t); H.act = null; } // la frase sale con la acción ya aplicada, antes de la calle siguiente
    const nxt = nextActor(from);
    if (nxt) return setTurn(nxt);
    closeRound();
  }

  function bounds(p) {
    return raiseBounds({ curBet: H.curBet, lastRaise: H.lastRaise, bet: p.bet, stack: p.stack, bb: T.bb, canRaise: !p.acted || H.curBet - p.betAtAct >= H.lastRaise });
  }

  function setTurn(p) {
    clearTimeout(turnT); clearTimeout(botT);
    H.turn = p; H.dur = p.bot ? BOT_MS * 2 : p.sitOut ? 250 : ACT_MS; H.deadline = Date.now() + H.dur;
    const my = ++tickN;
    if (p.bot) botT = later(() => { if (H && H.turn === p && tickN === my) botAct(p); }, BOT_MS * (1 + Math.random()));
    else turnT = later(() => timeout(p, my), p.sitOut ? 250 : ACT_MS); // el que está afuera se retira rápido
    broadcast();
  }
  function timeout(p, my) {
    if (!H || H.turn !== p || tickN !== my) return;
    const b = bounds(p), was = p.sitOut;
    perform(p, b.canCheck ? 'check' : 'fold');
    if (!was) {
      p.timeouts++;
      log(`${p.name} se quedó sin tiempo`);
      if (p.timeouts >= 2) { p.sitOut = true; p.sitSince = Date.now(); log(`${p.name} queda sentado afuera`); }
    }
    proceed(p); broadcast();
  }

  // el que está sentado afuera se retira solo: sin voz (si no, una ráfaga de retiros de gente que no juega)
  const actSay = (p, t, minor, fold) => { if (!p.sitOut) H.act = { s: p, t, minor, fold }; };
  // aplica una acción (valida). Devuelve null o un texto de error.
  function perform(p, a, amount) {
    const b = bounds(p);
    switch (a) {
      case 'fold':
        p.folded = true; p.lastAct = 'No va'; log(`${p.name} se retira`); actSay(p, `${p.name} se retira`, true, true);
        return null;
      case 'check':
        if (!b.canCheck) return 'No podés pasar: hay una apuesta';
        p.acted = true; p.betAtAct = H.curBet; p.lastAct = 'Pasó'; log(`${p.name} pasa`); actSay(p, `${p.name} pasa`, true);
        return null;
      case 'call': {
        if (!b.canCall) return 'No hay nada que igualar';
        const pay = b.callAmt;
        p.stack -= pay; p.bet += pay; p.total += pay; p.acted = true; p.betAtAct = H.curBet;
        if (!p.stack) p.allin = true;
        p.lastAct = p.allin ? `All-in ${p.bet}` : `Igualó ${p.bet}`; log(`${p.name} ${p.allin ? 'va all-in con' : 'iguala'} ${fmtN(p.bet)}`);
        actSay(p, p.allin ? sayPick(`${p.name} va con todo, ${p.bet}`, `${p.name} va con todo`) : `${p.name} iguala`, !p.allin);
        return null;
      }
      case 'bet': case 'raise': case 'allin': {
        let to;
        if (a === 'allin') {
          if (p.stack <= 0) return 'No tenés fichas';
          to = p.bet + p.stack;
          if (to <= H.curBet) return perform(p, 'call');
        } else {
          if (a === 'bet' && H.curBet > 0) return 'Ya hay una apuesta: subí';
          if (a === 'raise' && H.curBet === 0) return 'Todavía no hay apuesta: apostá';
          to = Math.trunc(+amount);
          if (!Number.isFinite(to)) return 'Monto inválido';
        }
        if (!b.kind) return p.stack <= b.toCall ? 'Solo podés igualar o retirarte' : 'No podés volver a subir: el all-in anterior no reabre las apuestas';
        if (to > b.max) return 'No tenés tantas fichas';
        if (to < b.min) return H.curBet === 0 ? `La apuesta mínima es ${b.min}` : `La subida mínima es a ${b.min}`;
        const add = to - p.bet, inc = to - H.curBet, opening = H.curBet === 0;
        p.stack -= add; p.bet = to; p.total += add; p.acted = true; p.betAtAct = to;
        if (!p.stack) p.allin = true;
        if (inc >= H.lastRaise) H.lastRaise = inc; // all-in corto: sube la apuesta pero no la subida mínima ni reabre
        H.curBet = to;
        p.lastAct = p.allin ? `All-in ${to}` : opening ? `Apostó ${to}` : `Subió a ${to}`;
        log(`${p.name} ${p.allin ? 'va all-in con' : opening ? 'apuesta' : 'sube a'} ${fmtN(to)}`);
        actSay(p, p.allin ? sayPick(`${p.name} va con todo, ${to}`, `${p.name} va con todo`) : sayPick(`${p.name} ${opening ? 'apuesta' : 'sube a'} ${to}`, `${p.name} ${opening ? 'apuesta' : 'sube'}`));
        return null;
      }
    }
    return 'Acción desconocida';
  }

  function returnUncalled() {
    const ps = H.players.slice().sort((a, b) => b.bet - a.bet);
    if (ps.length < 2 || ps[0].bet <= ps[1].bet) return;
    const diff = ps[0].bet - ps[1].bet, s = ps[0];
    s.bet -= diff; s.total -= diff; s.stack += diff;
    s.allin = s.stack === 0;
    log(`Se devuelven ${fmtN(diff)} a ${s.name}`);
  }

  function closeRound() {
    clearTimeout(turnT); clearTimeout(botT);
    H.turn = null; H.deadline = 0; tickN++;
    returnUncalled();
    const live = H.players.filter((p) => !p.folded);
    if (live.filter((p) => !p.allin).length <= 1) { // no hay más apuestas posibles: se muestran las manos y se reparten las calles
      H.reveal = true; broadcast();
      runT = later(() => { advance(); broadcast(); }, RUN_MS);
      return;
    }
    advance();
  }
  const advance = () => (H.street === 'river' ? showdown() : nextStreet());

  function nextStreet() {
    H.street = STREETS[STREETS.indexOf(H.street) + 1];
    const k = H.street === 'flop' ? 3 : 1;
    for (let i = 0; i < k; i++) H.board.push(H.deck.pop());
    log(`${{ flop: 'Flop', turn: 'Turn', river: 'River' }[H.street]}: ${H.board.join(' ')}`);
    say(null, { flop: 'Flop', turn: 'Turn', river: 'River' }[H.street]);
    for (const p of H.players) { p.bet = 0; p.acted = false; p.betAtAct = 0; p.lastAct = ''; }
    H.curBet = 0; H.lastRaise = T.bb;
    const canAct = H.players.filter((p) => !p.folded && !p.allin);
    if (canAct.length <= 1) { runT = later(() => { advance(); broadcast(); }, RUN_MS); broadcast(); return; }
    proceed(H.dealer);
  }

  function winByFold(w) {
    clearTimeout(turnT); clearTimeout(botT);
    const total = potTotal();
    w.stack += total; w.won = total; w.lastAct = '';
    H.result = { byFold: true, winners: [{ uid: w.uid, amount: total, desc: null }], pots: [{ amount: total, eligible: [w.uid], winners: [w.uid] }] };
    log(`${w.name} gana ${fmtN(total)} (todos se retiraron)`);
    voz.folds = []; // los retiros que faltaba contar ya los resume el ganador
    say(w, sayPick(`Gana ${w.name}, todos se retiran`, `Gana ${w.name}`), true);
    endHand();
  }

  function showdown() {
    H.reveal = true;
    const live = H.players.filter((p) => !p.folded), scores = {}, evs = {};
    for (const p of live) { evs[p.uid] = evaluate(p.cards.concat(H.board)); scores[p.uid] = evs[p.uid].score; }
    const pots = buildPots(H.players.map((p) => ({ id: p.uid, total: p.total, folded: p.folded })));
    const di = H.players.indexOf(H.dealer), L = H.players.length;
    const order = []; for (let j = 1; j <= L; j++) order.push(H.players[(di + j) % L].uid);
    const d = distribute(pots, scores, order);
    const winners = [];
    for (const p of H.players) if (d.won[p.uid]) { p.stack += d.won[p.uid]; p.won = d.won[p.uid]; winners.push({ uid: p.uid, amount: p.won, desc: evs[p.uid].desc }); log(`${p.name} gana ${fmtN(p.won)} con ${evs[p.uid].desc}`); }
    H.result = { byFold: false, winners, pots: d.pots };
    sayResult(winners, d.pots, evs);
    endHand();
  }

  // quién gana y con qué (público: son manos que ya se muestran). Muchos ganadores (botes laterales) se condensan en pocas frases.
  function sayResult(winners, pots, evs) {
    const ws = winners.slice().sort((a, b) => b.amount - a.amount).map((w) => ({ p: H.players.find((x) => x.uid === w.uid), e: evs[w.uid] }));
    const one = (x) => say(x.p, sayPick(`Gana ${x.p.name} con ${spokenHand(x.e)}`, `Gana ${x.p.name} con ${HAND_SHORT[x.e.cat]}`, `Gana ${x.p.name}`), true);
    if (ws.length === 1) return one(ws[0]);
    if (pots.length === 1) { // bote partido
      const names = joinNames(ws.map((x) => x.p.name));
      return say(ws[0].p, sayPick(`Empatan ${names} con ${spokenHand(ws[0].e)}`, `Empatan ${names}`, `Empatan ${ws.length} jugadores`), true);
    }
    one(ws[0]);
    if (ws.length === 2) one(ws[1]);
    else say(ws[1].p, `Y otros ${ws.length - 1} cobran botes`, true);
  }

  function endHand() {
    clearTimeout(turnT); clearTimeout(botT); clearTimeout(runT);
    H.turn = null; H.deadline = 0; tickN++;
    for (const p of H.players) { p.bet = 0; p.lastAct = p.lastAct || ''; }
    T.phase = 'result'; H.nextAt = Date.now() + NEXT_MS;
    nextT = later(afterHand, NEXT_MS);
    broadcast();
  }
  function afterHand() {
    if (T.phase !== 'result') return;
    const now = Date.now();
    for (const s of T.seats.slice()) {
      const idle = s.sitOut && !s.bot && !online(s) && now - s.sitSince > IDLE_MS;
      if (s.leaveAfter || idle) { cashOut(s, idle ? 'Póker: fichas devueltas (inactivo)' : undefined); removeSeat(s); }
    }
    if (!T.started) return broadcast(); // la mesa se reinició (se fueron todos los humanos)
    H = null;
    for (const s of T.seats) { s.cards = []; s.inHand = false; s.folded = false; s.allin = false; s.bet = 0; s.total = 0; s.won = 0; s.lastAct = ''; }
    T.phase = 'wait';
    if (canStart()) startHand(); else log('Esperando jugadores con fichas…');
    broadcast();
  }

  // ---------- bots ----------
  function botAct(p) {
    if (!H || H.turn !== p) return;
    const d = botDecide(p);
    let err = perform(p, d.a, d.amount);
    if (err) err = perform(p, bounds(p).canCheck ? 'check' : bounds(p).canCall ? 'call' : 'fold');
    proceed(p); broadcast();
  }
  function botDecide(p) {
    const b = bounds(p), opp = H.players.filter((x) => x !== p && !x.folded).length;
    const pot = potTotal(), eq = equity(p.cards, H.board, Math.max(1, opp), 220), ratio = eq * (opp + 1);
    const { aggr, bluff } = p.pers, rnd = Math.random;
    const strong = opp === 1 ? 1.5 : 1.8, medium = opp === 1 ? 1.25 : 1.45;
    const size = (x) => { // "subir a" redondeado a la ciega chica y acotado; casi todo el stack = all-in
      let to = Math.max(b.min, Math.round(x / T.sb) * T.sb);
      if (to >= b.max * 0.8) to = b.max;
      return Math.min(to, b.max);
    };
    const raise = (x) => ({ a: b.kind, amount: size(x) });
    if (b.toCall === 0) {
      if (b.kind) {
        if (ratio >= strong || (ratio >= medium && rnd() < 0.55 * aggr)) return raise(H.curBet + Math.max(H.curBet === 0 ? T.bb : H.lastRaise, pot * (0.45 + rnd() * 0.4)));
        if (H.street !== 'preflop' && opp <= 2 && rnd() < bluff) return raise(pot * 0.5);
      }
      return { a: 'check' };
    }
    const odds = b.toCall / (pot + b.toCall);
    const pen = Math.min(0.18, (b.toCall / Math.max(pot - b.toCall, 1)) * 0.1);
    const e = eq - pen;
    if (b.kind && ratio >= strong * 1.15 && e > odds + 0.1 && rnd() < 0.65 * aggr) return raise(H.curBet + Math.max(H.lastRaise, pot * 0.75));
    if (e >= odds * 1.08 + 0.02) return { a: 'call' };
    if (H.street === 'preflop' && b.toCall <= T.bb && ratio >= 0.95) return { a: 'call' };
    return { a: 'fold' };
  }

  // ---------- acciones de los jugadores ----------
  function act(id, m) {
    const u = db.byId(id);
    if (!u) return 'Sesión inválida';
    const a = m.a;
    let s = seatOf(id);
    const isHost = id === T.hostId;
    if (a === 'sit') {
      if (s) return 'Ya estás sentado';
      if (T.seats.length >= MAX_SEATS) return 'Mesa llena';
      const buy = Math.trunc(+m.buyin);
      if (!Number.isFinite(buy) || buy < minBuy() || buy > maxBuy()) return `El buy-in va de ${fmtN(minBuy())} a ${fmtN(maxBuy())}`;
      if (!db.credit(u, -buy, 'Póker: buy-in')) return 'Saldo insuficiente';
      s = newSeat(id, u.name, false, buy);
      T.seats.push(s);
      if (!T.hostId || !seatOf(T.hostId)) T.hostId = id;
      log(`${u.name} se sienta con ${fmtN(buy)}`);
      if (T.started) say(s, `${u.name} se sienta`);
      tryStart();
      return null;
    }
    if (!s) return 'No estás sentado en la mesa';
    const inPlay = !!(H && T.phase === 'play' && s.inHand && !s.folded);
    switch (a) {
      case 'leave':
        if (s.inHand && (T.phase === 'play' || T.phase === 'result')) {
          if (T.phase === 'play' && s.folded) cashOut(s);
          s.leaveAfter = true;
          log(`${s.name} se levanta al terminar la mano`);
          return null;
        }
        cashOut(s); log(`${s.name} se levanta`); if (T.started) say(s, `${s.name} se levanta`); removeSeat(s);
        return null;
      case 'stay':
        s.leaveAfter = false; return null;
      case 'rebuy': {
        if (inPlay) return 'Esperá a que termine la mano';
        if (s.leaveAfter) return 'Te estás levantando';
        const amt = Math.trunc(+m.amount);
        if (!Number.isFinite(amt) || amt <= 0) return 'Monto inválido';
        if (s.stack + amt > maxBuy()) return `El máximo en mesa es ${fmtN(maxBuy())}`;
        if (s.stack === 0 && amt < minBuy()) return `El mínimo para recomprar es ${fmtN(minBuy())}`;
        if (!db.credit(u, -amt, 'Póker: recompra')) return 'Saldo insuficiente';
        s.stack += amt; log(`${s.name} recompra ${fmtN(amt)}`);
        tryStart();
        return null;
      }
      case 'sitout':
        s.sitOut = true; s.sitSince = Date.now();
        if (H && H.turn === s && T.phase === 'play') setTurn(s); // le toca ahora: se retira enseguida
        return null;
      case 'sitin':
        if (s.stack <= 0) return 'Recomprá fichas primero';
        s.sitOut = false; s.timeouts = 0; tryStart(); return null;
      case 'config': {
        if (!isHost) return 'Solo el host';
        if (T.started) return 'Las ciegas quedan fijas una vez que empieza la mesa';
        const bl = BLINDS.find(([x, y]) => x === +m.sb && y === +m.bb);
        if (!bl) return 'Ciegas inválidas';
        [T.sb, T.bb] = bl; return null;
      }
      case 'addbot': {
        if (!isHost) return 'Solo el host';
        if (T.phase === 'play') return 'Esperá a que termine la mano';
        if (T.seats.length >= MAX_SEATS) return 'Mesa llena';
        const name = BOT_NAMES.find((n) => !T.seats.some((x) => x.name === n)) || 'Bot' + (uidSeq + 1);
        T.seats.push(newSeat('bot:' + (uidSeq + 1), name, true, botStack()));
        tryStart();
        return null;
      }
      case 'rmbot': {
        if (!isHost) return 'Solo el host';
        if (T.phase === 'play') return 'Esperá a que termine la mano';
        const b = T.seats.find((x) => x.bot && x.uid === +m.uid);
        if (!b) return 'Ese bot no está en la mesa';
        removeSeat(b); return null;
      }
      case 'start':
        if (!isHost) return 'Solo el host';
        if (T.started) return 'La mesa ya empezó';
        if (!canStart()) return 'Se necesitan al menos 2 jugadores con fichas';
        T.started = true; startHand(); return null;
      case 'fold': case 'check': case 'call': case 'bet': case 'raise': case 'allin': {
        if (!H || T.phase !== 'play' || H.turn !== s) return 'No es tu turno';
        const err = perform(s, a, m.amount);
        if (err) return err;
        s.timeouts = 0;
        proceed(s);
        return null;
      }
    }
    return 'Acción desconocida';
  }

  // ---------- vista (nunca incluye cartas ajenas ocultas ni el mazo) ----------
  function view(id) {
    const u = db.byId(id), me = T.seats.findIndex((s) => s.id === id), mine = me >= 0 ? T.seats[me] : null;
    const now = Date.now(), res = H && H.result;
    const seats = T.seats.map((s) => {
      const inH = !!(H && s.inHand), live = inH && !s.folded, own = s.id === id;
      let cards = [], best = null, hand = null;
      if (live && (own || H.reveal)) cards = s.cards.slice();
      else if (own && inH && s.cards.length) cards = s.cards.slice(); // propias, aunque se hayan retirado
      else if (live) cards = s.cards.map(() => null);
      if (live && H.board.length >= 3 && (own || H.reveal)) {
        const ev = evaluate(s.cards.concat(H.board));
        hand = ev.desc;
        if (H.reveal) best = ev.best;
      }
      let st = 'wait';
      if (s.stack === 0 && !inH) st = 'bust';
      else if (s.sitOut) st = 'out';
      else if (inH) st = s.folded ? 'fold' : s.allin ? 'allin' : 'in';
      return { uid: s.uid, name: s.name, bot: s.bot, stack: s.stack, bet: s.bet, total: s.total, cards, best, hand, st, act: s.lastAct, won: s.won,
        online: s.bot || online(s), leaving: s.leaveAfter, sitOut: s.sitOut, timeouts: s.timeouts };
    });
    const out = {
      phase: T.phase, started: T.started, street: H ? H.street : null, handNo: T.handNo, me, balance: u ? u.balance : 0,
      host: !!id && id === T.hostId, hostName: (humans().find((s) => s.id === T.hostId) || {}).name || '',
      cfg: { sb: T.sb, bb: T.bb, minBuy: minBuy(), maxBuy: maxBuy(), blinds: BLINDS, maxSeats: MAX_SEATS },
      board: H ? H.board.slice() : [], pot: potTotal(), curBet: H ? H.curBet : 0, reveal: !!(H && H.reveal),
      pots: H ? buildPots(H.players.map((p) => ({ id: p.uid, total: p.total, folded: p.folded }))).map((p) => ({ amount: p.amount, eligible: p.eligible })) : [],
      button: H ? T.seats.indexOf(H.dealer) : -1, sbSeat: H ? T.seats.indexOf(H.sbSeat) : -1, bbSeat: H ? T.seats.indexOf(H.bbSeat) : -1,
      turn: H && H.turn ? T.seats.indexOf(H.turn) : -1, left: H && H.turn ? Math.max(0, H.deadline - now) : null, durMs: H && H.turn ? H.dur : ACT_MS,
      next: T.phase === 'result' && H ? Math.max(0, H.nextAt - now) : null, nextMs: NEXT_MS,
      seats, result: res ? { byFold: res.byFold, winners: res.winners, pots: res.pots } : null, log: T.log.slice(-8), say: feed.list(), opts: null,
    };
    if (mine && H && T.phase === 'play' && H.turn === mine) out.opts = { ...bounds(mine), curBet: H.curBet, pot: potTotal() };
    return out;
  }

  function broadcast() {
    for (const [id, set] of clients) {
      if (!set.size) continue;
      const data = `data: ${JSON.stringify(view(id))}\n\n`;
      for (const res of set) res.write(data);
    }
  }
  function addClient(id, res) {
    if (!clients.has(id)) clients.set(id, new Set());
    clients.get(id).add(res);
    res.write(`data: ${JSON.stringify(view(id))}\n\n`);
    res.on('close', () => { clients.get(id)?.delete(res); broadcast(); });
  }
  const has = (id) => !!seatOf(id);
  const ping = () => { for (const set of clients.values()) for (const r of set) r.write(': ping\n\n'); };

  return { act, view, broadcast, addClient, has, ping };
};

Object.assign(module.exports, { SAY_CHARS, SAY_WORDS, evaluate, buildPots, distribute, raiseBounds, equity, fresh, shuffle, describe, BLINDS, MAX_SEATS });
