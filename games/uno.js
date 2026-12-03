// Uno: 2 a 8 jugadores (humanos + bots). El server es la autoridad de todas las reglas.
// Baraja de 108 cartas: por color 1x"0", 2x"1-9", 2x Salto, 2x Reversa, 2x +2; más 4 Comodín y 4 Comodín +4.
const crypto = require('crypto');

const COLORS = ['r', 'y', 'g', 'b'];
const CNAME = { r: 'rojo', y: 'amarillo', g: 'verde', b: 'azul' };
const turnMs = () => +process.env.UNO_TURN_MS || 30000; // se leen al usarlos (los tests los cambian)
const botMs = () => +process.env.UNO_BOT_MS || 1100;
const MAX_PLAYERS = 10, HAND = 7, MAX_BET = 100000, MISS_LIMIT = 3;
const BOT_NAMES = ['🤖 Sofi', '🤖 Tomi', '🤖 Lucho', '🤖 Cami', '🤖 Nico', '🤖 Vale', '🤖 Fede', '🤖 Male', '🤖 Joaco'];

let uid = 0;
function buildDeck() {
  const d = [], add = (c, v) => d.push({ id: `${c}${v}_${uid++}`, c, v });
  for (const c of COLORS) {
    add(c, '0');
    for (const v of ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'skip', 'rev', 'draw2']) { add(c, v); add(c, v); }
  }
  for (let i = 0; i < 4; i++) { add('w', 'wild'); add('w', 'wild4'); }
  return d;
}
function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
// ¿se puede jugar `card` sobre `top` con el color vigente `color`? (`hand` es toda la mano del jugador)
// El Comodín +4 solo es legal si no tenés ninguna carta del color vigente.
function playable(card, hand, top, color) {
  if (card.c === 'w') return card.v === 'wild' || !hand.some((h) => h.c === color);
  return card.c === color || card.v === top.v;
}
const cardPoints = (c) => (c.c === 'w' ? 50 : /^\d$/.test(c.v) ? +c.v : 20);

module.exports = function (db, opts = {}) { // opts.deckFn: solo para tests (mazo armado)
  const T = {
    phase: 'lobby', hostId: null, bet: 0, bots: 0, escrow: false, pot: 0,
    players: [], deck: [], discard: [], dir: 1, turn: 0, color: 'r', drawn: null,
    endsAt: 0, log: [], catchable: null, final: null,
  };
  const clients = new Map();
  let turnTimer = null, botTimer = null, catchTimer = null;

  const user = (id) => db.byId(id);
  const P = (id) => T.players.find((p) => p.id === id);
  const top = () => T.discard[T.discard.length - 1];
  const n = () => T.players.length;
  const idx = (from, steps) => (((from + T.dir * steps) % n()) + n()) % n();
  const log = (t) => { T.log.push(t); if (T.log.length > 30) T.log.shift(); };
  const humans = () => T.players.filter((p) => !p.bot);
  const clearTimers = () => { clearTimeout(turnTimer); clearTimeout(botTimer); clearTimeout(catchTimer); turnTimer = botTimer = catchTimer = null; };

  // ---------- mazo ----------
  function drawCard() {
    if (!T.deck.length) { // se acabó el mazo: se mezcla el descarte menos la carta de arriba
      const t = T.discard.pop();
      T.deck = shuffle(T.discard); T.discard = [t];
    }
    return T.deck.pop() || null;
  }
  function give(i, k) {
    const p = T.players[i]; let got = 0;
    for (let x = 0; x < k; x++) { const c = drawCard(); if (!c) break; p.hand.push(c); got++; }
    p.uno = false;
    return got;
  }

  // ---------- flujo ----------
  function start() {
    T.players = humans();
    for (let i = 0; i < T.bots; i++) T.players.push({ id: 'bot' + i, name: BOT_NAMES[i % BOT_NAMES.length], bot: true, hand: [], uno: false, misses: 0 });
    T.pot = T.bet * T.players.length;
    if (T.bet > 0) { for (const p of humans()) db.credit(user(p.id), -T.bet, 'Uno: apuesta'); T.escrow = true; }
    T.deck = opts.deckFn ? opts.deckFn() : shuffle(buildDeck()); T.discard = [];
    for (const p of T.players) { p.hand = []; p.uno = false; p.misses = 0; p.auto = false; }
    for (let k = 0; k < HAND; k++) for (const p of T.players) p.hand.push(T.deck.pop());
    let first = T.deck.pop(); // la primera carta del descarte es siempre un número
    while (first.c === 'w' || !/^\d$/.test(first.v)) { T.deck.unshift(first); first = T.deck.pop(); }
    T.discard = [first]; T.color = first.c; T.dir = 1; T.drawn = null; T.catchable = null; T.final = null; T.log = [];
    T.turn = crypto.randomInt(T.players.length);
    T.phase = 'playing';
    log(`🃏 Empieza ${T.players[T.turn].name}`);
    armTurn();
  }
  function armTurn() {
    clearTimeout(turnTimer); clearTimeout(botTimer);
    if (T.phase !== 'playing') return;
    T.endsAt = Date.now() + turnMs();
    const p = T.players[T.turn];
    if (p.bot || p.auto) botTimer = setTimeout(() => { botStep(); }, botMs() + crypto.randomInt(400)).unref();
    else turnTimer = setTimeout(onTimeout, turnMs()).unref();
  }
  function advance(skip) {
    T.drawn = null;
    T.turn = idx(T.turn, skip ? 2 : 1);
    armTurn();
  }
  function onTimeout() {
    if (T.phase !== 'playing') return;
    const p = T.players[T.turn];
    if (p.bot || p.auto) return;
    log(`⏰ ${p.name} tardó mucho`);
    T.catchable = null;
    if (T.drawn === null) give(T.turn, 1);
    p.misses = (p.misses || 0) + 1;
    if (p.misses >= MISS_LIMIT) { p.auto = true; log(`🤖 ${p.name} sigue en automático`); }
    advance(false);
    broadcast();
  }
  function doPlay(i, card, color) {
    const p = T.players[i], nm = p.name;
    p.hand.splice(p.hand.indexOf(card), 1);
    T.discard.push(card);
    T.color = card.c === 'w' ? color : card.c;
    T.catchable = null;
    const label = { skip: 'Salto', rev: 'Reversa', draw2: '+2', wild: 'Comodín', wild4: 'Comodín +4' }[card.v] || card.v;
    log(`${nm} juega ${card.c === 'w' ? label : label + ' ' + CNAME[card.c]}${card.c === 'w' ? ' y elige ' + CNAME[color] : ''}`);
    if (p.hand.length === 0) return win(p);
    let skip = false;
    const nxt = idx(i, 1);
    if (card.v === 'skip') { skip = true; log(`⛔ ${T.players[nxt].name} pierde el turno`); }
    else if (card.v === 'rev') { T.dir *= -1; log('🔄 Cambia el sentido'); if (n() === 2) skip = true; }
    else if (card.v === 'draw2') { give(nxt, 2); skip = true; log(`➕ ${T.players[nxt].name} roba 2 y pierde el turno`); }
    else if (card.v === 'wild4') { give(nxt, 4); skip = true; log(`➕ ${T.players[nxt].name} roba 4 y pierde el turno`); }
    if (p.hand.length === 1) { if (!p.uno) T.catchable = { idx: i, at: Date.now() }; } else p.uno = false;
    advance(skip);
  }
  function doDraw(i) {
    const p = T.players[i];
    T.catchable = null;
    const c = drawCard();
    if (!c) { log('No quedan cartas para robar'); advance(false); return; }
    p.hand.push(c); p.uno = false;
    log(`${p.name} roba una carta`);
    if (playable(c, p.hand, top(), T.color)) { T.drawn = c.id; armTurn(); } // puede jugarla o pasar
    else advance(false);
  }
  function win(p) {
    clearTimers();
    T.phase = 'over'; T.endsAt = 0; T.drawn = null; T.catchable = null;
    let paid = 0;
    if (T.escrow) { T.escrow = false; if (!p.bot) { paid = T.pot; db.credit(user(p.id), paid, 'Uno: premio'); } }
    T.final = {
      winner: p.name, bot: !!p.bot, pot: T.bet > 0 ? T.pot : 0, paid,
      players: T.players.map((q) => ({ name: q.name, cards: q.hand.length, points: q.hand.reduce((a, c) => a + cardPoints(c), 0) })),
    };
    log(`🏆 ¡Ganó ${p.name}!${paid ? ` Cobra ${paid} 🪙` : T.final.pot && p.bot ? ' La casa se queda el pozo' : ''}`);
  }
  function reset() {
    clearTimers();
    if (T.escrow) { for (const p of humans()) db.credit(user(p.id), T.bet, 'Uno: apuesta devuelta'); T.escrow = false; }
    T.phase = 'lobby'; T.final = null; T.endsAt = 0; T.catchable = null; T.log = [];
    T.players = humans(); for (const p of T.players) { p.hand = []; p.uno = false; }
  }

  // ---------- acciones ----------
  function act(id, m) {
    const u = user(id);
    if (!u) return 'Sesión inválida';
    const me = P(id), isHost = id === T.hostId;
    switch (m.a) {
      case 'join':
        if (me) return null;
        if (T.phase !== 'lobby') return 'Partida en curso';
        if (T.players.length + T.bots >= MAX_PLAYERS) return `Sala llena (máx ${MAX_PLAYERS})`;
        T.players.push({ id, name: u.name, hand: [], uno: false, misses: 0 });
        if (!T.hostId) T.hostId = id;
        return null;
      case 'leave':
        if (!me) return null;
        if (T.phase === 'playing') return 'Partida en curso';
        T.players = T.players.filter((p) => p !== me);
        if (T.hostId === id) T.hostId = T.players[0] ? T.players[0].id : null;
        if (!T.players.length) { T.phase = 'lobby'; T.final = null; T.bots = 0; }
        return null;
      case 'bet': {
        const b = Math.trunc(+m.amount);
        if (!isHost || T.phase !== 'lobby') return 'Solo el host en el lobby';
        if (!Number.isFinite(b) || b < 0 || b > MAX_BET) return 'Apuesta inválida';
        T.bet = b; return null;
      }
      case 'bots': {
        const k = Math.trunc(+m.n);
        if (!isHost || T.phase !== 'lobby') return 'Solo el host en el lobby';
        if (!Number.isFinite(k) || k < 0 || k > MAX_PLAYERS - T.players.length) return 'Cantidad de bots inválida';
        T.bots = k; return null;
      }
      case 'start': {
        if (!isHost || T.phase !== 'lobby') return 'Solo el host en el lobby';
        if (T.players.length + T.bots < 2) return 'Se necesitan al menos 2 jugadores (podés sumar bots)';
        const poor = T.bet > 0 && T.players.find((p) => user(p.id).balance < T.bet);
        if (poor) return `${poor.name} no tiene saldo para la apuesta (${T.bet} 🪙)`;
        start(); return null;
      }
      case 'reset':
        if (!isHost) return 'Solo el host';
        reset(); return null;
    }
    if (!me) return 'No estás en la sala';
    if (T.phase !== 'playing') return 'No hay partida en curso';
    const i = T.players.indexOf(me), myTurn = i === T.turn;
    switch (m.a) {
      case 'play': {
        if (!myTurn) return 'No es tu turno';
        const card = me.hand.find((c) => c.id === m.card);
        if (!card) return 'Carta inválida';
        if (T.drawn !== null && T.drawn !== card.id) return 'Solo podés jugar la carta que robaste, o pasar';
        if (!playable(card, me.hand, top(), T.color)) return card.v === 'wild4' ? 'El +4 solo se juega si no tenés cartas del color actual' : 'Esa carta no se puede jugar ahora';
        let color = null;
        if (card.c === 'w') { if (!COLORS.includes(m.color)) return 'Elegí un color'; color = m.color; }
        me.misses = 0; doPlay(i, card, color); return null;
      }
      case 'draw':
        if (!myTurn) return 'No es tu turno';
        if (T.drawn !== null) return 'Ya robaste: jugá esa carta o pasá';
        me.misses = 0; doDraw(i); return null;
      case 'pass':
        if (!myTurn) return 'No es tu turno';
        if (T.drawn === null) return 'Primero robá una carta';
        me.misses = 0; advance(false); return null;
      case 'uno':
        if (me.hand.length > 2) return 'Solo se canta con 2 cartas o menos';
        if (!me.uno) { me.uno = true; log(`📣 ${me.name}: ¡UNO!`); }
        if (T.catchable && T.catchable.idx === i) T.catchable = null;
        return null;
      case 'catch': {
        const c = T.catchable;
        if (!c) return 'No hay a quién cazar';
        if (c.idx === i) return 'No podés cazarte a vos mismo';
        if (Date.now() - c.at < 600) return 'Esperá un momento: todavía puede cantar UNO';
        const t = T.players[c.idx];
        T.catchable = null;
        if (t.hand.length !== 1 || t.uno) return 'Ya cantó UNO';
        give(c.idx, 2); log(`🎯 ${me.name} cazó a ${t.name}: roba 2`);
        return null;
      }
    }
    return 'Acción desconocida';
  }

  // ---------- bots ----------
  function botPick(p) {
    const nextHand = T.players[idx(T.turn, 1)].hand.length;
    const count = {}; for (const c of p.hand) if (c.c !== 'w') count[c.c] = (count[c.c] || 0) + 1;
    const opts = p.hand.filter((c) => (T.drawn === null || c.id === T.drawn) && playable(c, p.hand, top(), T.color));
    if (!opts.length) return null;
    const score = (c) => {
      if (c.c === 'w') return c.v === 'wild4' ? (nextHand <= 2 ? 4 : -6) : -5;
      let s = (count[c.c] || 0) * 0.3 + (c.c === T.color ? 0.5 : 0);
      if (!/^\d$/.test(c.v)) s += nextHand <= 3 ? 3 : 0.4; else s += +c.v / 10;
      return s;
    };
    return opts.sort((a, b) => score(b) - score(a))[0];
  }
  function botColor(p, played) {
    const count = {}; for (const c of p.hand) if (c !== played && c.c !== 'w') count[c.c] = (count[c.c] || 0) + 1;
    const best = Object.keys(count).sort((a, b) => count[b] - count[a])[0];
    return best || COLORS[crypto.randomInt(4)];
  }
  function botStep() {
    botTimer = null;
    if (T.phase !== 'playing') return;
    const i = T.turn, p = T.players[i];
    if (!(p.bot || p.auto)) return;
    const card = botPick(p);
    if (card) {
      if (p.hand.length === 2 && Math.random() < 0.9) { p.uno = true; log(`📣 ${p.name}: ¡UNO!`); }
      doPlay(i, card, card.c === 'w' ? botColor(p, card) : null);
    } else if (T.drawn === null) doDraw(i);
    else advance(false);
    broadcast();
  }
  function scheduleCatch() { // los bots a veces cazan al que se olvidó de cantar UNO
    if (catchTimer || !T.catchable || T.phase !== 'playing') return;
    const c = T.catchable;
    catchTimer = setTimeout(() => {
      catchTimer = null;
      if (T.phase !== 'playing' || T.catchable !== c) return;
      const hunter = T.players.find((q, k) => q.bot && k !== c.idx);
      const t = T.players[c.idx];
      if (hunter && Math.random() < 0.6 && t.hand.length === 1 && !t.uno) { T.catchable = null; give(c.idx, 2); log(`🎯 ${hunter.name} cazó a ${t.name}: roba 2`); broadcast(); }
    }, 1600 + crypto.randomInt(900)).unref();
  }

  // ---------- vista ----------
  function view(id) {
    const u = user(id), me = P(id), i = me ? T.players.indexOf(me) : -1;
    const playing = T.phase === 'playing', myTurn = playing && i === T.turn;
    const opts = myTurn ? me.hand.filter((c) => (T.drawn === null || c.id === T.drawn) && playable(c, me.hand, top(), T.color)).map((c) => c.id) : [];
    const c = T.catchable;
    const catchable = !!(playing && me && c && c.idx !== i && T.players[c.idx] && T.players[c.idx].hand.length === 1 && !T.players[c.idx].uno);
    return {
      phase: T.phase, host: id === T.hostId, joined: !!me, you: i, balance: u ? u.balance : 0,
      bet: T.bet, bots: T.bots, pot: T.bet * (T.phase === 'lobby' ? T.players.length + T.bots : T.players.length),
      players: T.players.map((p, k) => ({ name: p.name, n: p.hand.length, bot: !!p.bot, auto: !!p.auto, uno: p.hand.length === 1 && !!p.uno, turn: playing && k === T.turn, online: p.bot ? true : !!(clients.get(p.id) && clients.get(p.id).size) })),
      turn: playing ? T.turn : -1, dir: T.dir, color: T.color, top: T.discard.length ? top() : null, deckN: T.deck.length,
      hand: me ? me.hand : [], playable: opts, canDraw: myTurn && T.drawn === null, canPass: myTurn && T.drawn !== null,
      drawn: myTurn ? T.drawn : null, canUno: !!(playing && me && me.hand.length <= 2 && !me.uno),
      catchName: catchable ? T.players[c.idx].name : null,
      left: playing && T.endsAt ? Math.max(0, T.endsAt - Date.now()) : null, durMs: turnMs(),
      log: T.log.slice(-8), final: T.final,
    };
  }
  function send(res, data) { res.write(`data: ${JSON.stringify(data)}\n\n`); }
  function broadcast() {
    for (const [id, set] of clients) { const v = view(id); for (const res of set) send(res, v); }
    scheduleCatch();
  }
  function addClient(id, res) {
    if (!clients.has(id)) clients.set(id, new Set());
    clients.get(id).add(res);
    send(res, view(id));
    res.on('close', () => { clients.get(id)?.delete(res); broadcast(); });
  }
  const ping = () => { for (const set of clients.values()) for (const r of set) r.write(': ping\n\n'); };
  return { act, view, broadcast, addClient, ping, has: (id) => !!P(id) };
};
module.exports.buildDeck = buildDeck;
module.exports.playable = playable;
module.exports.cardPoints = cardPoints;
