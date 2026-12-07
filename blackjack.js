// Blackjack contra la banca. Una mesa global, hasta 6 jugadores.
// Reglas: banca se planta en 17 (incluido 17 blando), blackjack paga 3:2, se puede doblar con 2 cartas.
// Sin split ni seguro. Mazo nuevo en cada ronda.
const crypto = require('crypto');
const feed = require('./sayfeed')(); // frases para la voz del cliente (públicas: nunca la carta tapada de la banca)

const SUITS = ['♠', '♥', '♦', '♣'];
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const MAX_SEATS = 8;
const MAX_BET = 100000;
const TURN_MS = +process.env.BJ_TURN_MS || 30000;  // por jugada (override solo para tests)
const NEXT_MS = +process.env.BJ_NEXT_MS || 15000;  // hasta la ronda automatica siguiente

module.exports = function (db) {
  const T = { phase: 'betting', seats: [], dealer: [], reveal: false, turn: -1, deck: [], log: [] };
  const clients = new Map(); // id -> Set(res)
  let turnTimer = null, nextTimer = null;
  let turnEnds = 0, nextEnds = 0, resN = 0; // para la vista: ms que quedan de turno / hasta la ronda siguiente, y desde qué frase empiezan las del resultado (el cliente las dice cuando se ve el resultado)

  const log = (t) => { T.log.push(t); if (T.log.length > 30) T.log.shift(); };
  const cardVal = (c) => (c.r === 'A' ? 11 : ['10', 'J', 'Q', 'K'].includes(c.r) ? 10 : +c.r);
  function score(h) {
    let t = 0, aces = 0;
    for (const c of h) { t += cardVal(c); if (c.r === 'A') aces++; }
    while (t > 21 && aces) { t -= 10; aces--; }
    return t;
  }
  const isBJ = (h) => h.length === 2 && score(h) === 21;
  function newDeck() {
    const d = [];
    for (const s of SUITS) for (const r of RANKS) d.push({ r, s });
    for (let i = d.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [d[i], d[j]] = [d[j], d[i]]; }
    return d;
  }
  const draw = () => T.deck.pop() || (T.deck = newDeck()).pop(); // con 8 jugadores y muchas cartas, si el mazo se agota se abre uno nuevo
  const seatOf = (id) => T.seats.find((s) => s.id === id);
  const active = () => T.seats.filter((s) => s.bet > 0 && s.inRound);
  const user = (s) => db.byId(s.id);
  const say = (s, t, hi) => feed.say(T.seats.indexOf(s), t, hi);
  const sayBank = (t) => feed.say(7, t, true);
  const who = (a) => (a.length === 1 ? a[0].name : a.length === 2 ? a[0].name + ' y ' + a[1].name : null); // null = demasiados: se dice la cantidad

  function startRound() {
    T.deck = newDeck();
    T.dealer = [draw(), draw()];
    T.reveal = false;
    T.turn = -1;
    for (const s of T.seats) {
      s.inRound = s.bet > 0;
      s.lastBet = s.bet || s.lastBet;
      s.hand = s.inRound ? [draw(), draw()] : [];
      s.state = s.inRound ? (isBJ(s.hand) ? 'bj' : 'play') : 'idle';
      s.result = null; s.payout = 0;
    }
    T.phase = 'playing';
    log('— Nueva ronda —');
    if ((cardVal(T.dealer[0]) >= 10) && isBJ(T.dealer)) { log('La banca tiene blackjack'); return finish(); }
    const bjs = T.seats.filter((s) => s.state === 'bj');
    if (bjs.length) feed.say(T.seats.indexOf(bjs[0]), 'Blackjack para ' + (who(bjs) || bjs.length + ' jugadores'), true);
    advance();
  }

  let tick = 0;
  function arm(i) {
    clearTimeout(turnTimer);
    const id = T.seats[i].id, my = ++tick;
    turnEnds = Date.now() + TURN_MS;
    turnTimer = setTimeout(() => {
      const s = T.seats[i];
      if (T.phase === 'playing' && T.turn === i && s && s.id === id && tick === my) {
        log(`${s.name} tardó mucho: se planta`);
        say(s, `${s.name} se planta`);
        s.state = 'stand';
        advance();
        broadcast();
      }
    }, TURN_MS);
  }

  function advance() {
    clearTimeout(turnTimer);
    for (let i = T.turn + 1; i < T.seats.length; i++) {
      if (T.seats[i].state === 'play') { T.turn = i; arm(i); return; }
    }
    T.turn = -1;
    dealerPlay();
  }

  function dealerPlay() {
    T.reveal = true;
    // la banca solo roba si algun jugador sigue en pie sin blackjack
    if (T.seats.some((s) => s.state === 'stand')) while (score(T.dealer) < 17) T.dealer.push(draw());
    finish();
  }

  function finish() {
    T.reveal = true;
    clearTimeout(turnTimer);
    const d = score(T.dealer), dbj = isBJ(T.dealer);
    const stood = T.seats.some((s) => s.inRound && s.state === 'stand'); // la banca solo muestra su total si alguien le juega
    for (const s of T.seats) {
      if (!s.inRound) continue;
      const p = score(s.hand);
      let mult = 0, res = 'lose';
      if (s.state === 'bust') { res = 'lose'; }
      else if (s.state === 'bj') { if (dbj) { res = 'push'; mult = 1; } else { res = 'blackjack'; mult = 2.5; } }
      else if (dbj) { res = 'lose'; }
      else if (d > 21 || p > d) { res = 'win'; mult = 2; }
      else if (p === d) { res = 'push'; mult = 1; }
      s.result = res;
      s.payout = Math.floor(s.bet * mult);
      if (s.payout > 0) db.credit(user(s), s.payout, 'Blackjack: ' + res);
      s.state = 'done';
    }
    T.phase = 'done';
    const fl = feed.list(); resN = (fl.length ? fl[fl.length - 1].n : 0) + 1;
    sayResults(d, dbj, stood);
    clearTimeout(nextTimer);
    nextEnds = Date.now() + NEXT_MS;
    nextTimer = setTimeout(() => { if (T.phase === 'done') { newRound(); broadcast(); } }, NEXT_MS);
  }

  function sayResults(d, dbj, stood) {
    const rows = T.seats.filter((s) => s.inRound);
    const bank = dbj ? 'Blackjack de la banca' : stood ? (d > 21 ? 'La banca se pasa' : `La banca saca ${d}`) : '';
    const wins = rows.filter((s) => s.payout > s.bet), pushes = rows.filter((s) => s.result === 'push');
    const first = (a) => T.seats.indexOf(a[0]);
    let res = '', seat = 7;
    if (wins.length) { res = (wins.length === 1 ? 'Gana ' : 'Ganan ') + (who(wins) || wins.length + ' jugadores'); seat = first(wins); }
    else if (rows.length > pushes.length) res = 'Gana la banca';
    else if (pushes.length) { res = pushes.length === 1 ? `Empata ${pushes[0].name}` : 'Empate'; seat = first(pushes); }
    // una sola frase si entra cómoda (menos esperas con la mesa llena); si no, dos
    const junta = bank && res ? `${bank}. ${res}` : '';
    if (junta && junta.length <= 45 && junta.split(' ').length <= 8) return feed.say(seat, junta, true);
    if (bank) sayBank(bank);
    if (res) feed.say(seat, res, true);
  }

  function newRound() {
    clearTimeout(nextTimer);
    T.phase = 'betting';
    T.dealer = []; T.reveal = false; T.turn = -1;
    for (const s of T.seats) { s.bet = 0; s.hand = []; s.state = 'idle'; s.result = null; s.payout = 0; s.inRound = false; }
  }

  // ---- acciones ----
  function act(id, m) {
    const u = db.byId(id);
    if (!u) return 'Sesión inválida';
    const a = m.a;
    let s = seatOf(id);
    if (a === 'join') {
      if (s) return null;
      if (T.seats.length >= MAX_SEATS) return 'Mesa llena';
      T.seats.push({ id, name: u.name, bet: 0, lastBet: 0, hand: [], state: 'idle', result: null, payout: 0, inRound: false });
      return null;
    }
    if (!s) return 'No estás en la mesa';
    switch (a) {
      case 'leave': {
        if (s.inRound && T.phase === 'playing') return 'Esperá a que termine la ronda';
        if (T.phase === 'betting' && s.bet > 0) db.credit(u, s.bet, 'Blackjack: apuesta devuelta');
        const i = T.seats.indexOf(s);
        T.seats.splice(i, 1);
        if (T.phase === 'playing' && T.turn > i) { T.turn--; arm(T.turn); } // el turno sigue siendo del mismo jugador
        return null;
      }
      case 'bet': case 'rebet': {
        if (T.phase !== 'betting') return 'La ronda ya empezó';
        const amount = a === 'rebet' ? s.lastBet : Math.trunc(+m.amount);
        if (!Number.isFinite(amount) || amount < 0 || amount > MAX_BET) return 'Apuesta inválida';
        const delta = amount - s.bet;
        if (delta > 0 && !db.credit(u, -delta, 'Blackjack: apuesta')) return 'Saldo insuficiente';
        if (delta < 0) db.credit(u, -delta, 'Blackjack: apuesta devuelta');
        s.bet = amount;
        return null;
      }
      case 'deal':
        if (T.phase !== 'betting') return 'La ronda ya empezó';
        if (s.bet <= 0) return 'Apostá primero';
        startRound();
        return null;
      case 'hit': case 'stand': case 'double': {
        if (T.phase !== 'playing' || T.seats[T.turn] !== s || s.state !== 'play') return 'No es tu turno';
        if (a === 'stand') { s.state = 'stand'; log(`${s.name} se planta (${score(s.hand)})`); say(s, `${s.name} se planta`); advance(); return null; }
        if (a === 'double') {
          if (s.hand.length !== 2) return 'Solo con 2 cartas';
          if (!db.credit(u, -s.bet, 'Blackjack: doblar')) return 'Saldo insuficiente para doblar';
          s.bet *= 2;
        }
        s.hand.push(draw());
        const p = score(s.hand);
        log(`${s.name} ${a === 'double' ? 'dobla y ' : ''}pide: ${p}`);
        const dob = a === 'double' ? ' dobla y' : '';
        if (p > 21) { s.state = 'bust'; log(`${s.name} se pasó`); say(s, `${s.name}${dob} se pasa`, true); advance(); }
        else if (p === 21 || a === 'double') { s.state = 'stand'; say(s, a === 'double' ? `${s.name} dobla${p === 21 ? ' y llega a 21' : ''}` : `${s.name} pide y llega a 21`); advance(); }
        else { say(s, `${s.name} pide`); arm(T.turn); } // sigue el mismo jugador: reinicia su reloj
        return null;
      }
      case 'next':
        if (T.phase !== 'done') return 'Todavía no terminó';
        newRound();
        return null;
    }
    return 'Acción desconocida';
  }

  // ---- vista ----
  function view(id) {
    const me = T.seats.findIndex((s) => s.id === id);
    const s = me >= 0 ? T.seats[me] : null;
    const u = db.byId(id);
    const opts = [];
    if (s) {
      if (T.phase === 'betting') opts.push('bet', ...(s.bet > 0 ? ['deal'] : []));
      if (T.phase === 'playing' && T.turn === me && s.state === 'play') opts.push('hit', 'stand', ...(s.hand.length === 2 && u.balance >= s.bet ? ['double'] : []));
      if (T.phase === 'done') opts.push('next');
    }
    const dealerCards = T.reveal ? T.dealer : T.dealer.map((c, i) => (i === 0 ? c : null));
    return {
      phase: T.phase, me, balance: u ? u.balance : 0, turn: T.turn, opts, log: T.log.slice(-6), say: feed.list(),
      left: T.phase === 'playing' && T.turn >= 0 ? Math.max(0, turnEnds - Date.now()) : null, durMs: TURN_MS,
      next: T.phase === 'done' ? Math.max(0, nextEnds - Date.now()) : null, resN: T.phase === 'done' ? resN : 0,
      dealer: { cards: dealerCards, score: T.dealer.length ? (T.reveal ? score(T.dealer) : cardVal(T.dealer[0])) : 0 },
      seats: T.seats.map((x) => ({
        name: x.name, bet: x.bet, lastBet: x.lastBet, hand: x.hand, score: x.hand.length ? score(x.hand) : 0,
        state: x.state, result: x.result, payout: x.payout, inRound: x.inRound,
        online: !!(clients.get(x.id) && clients.get(x.id).size),
      })),
    };
  }

  function broadcast() {
    for (const [id, set] of clients) {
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
