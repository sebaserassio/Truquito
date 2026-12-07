// Truco (plugin): 2 a 6 jugadores (1v1, 2v2, 3v3), a 15 o 30, sin flor, con bots, apuesta con escrow y ritmo elegible.
// Con 4 o 6 jugadores el envido lo cantan solo los dos "pies" (los últimos en jugar la mano) y lo responde el pie rival.
// Modo opcional "punta y hacha" (4 o 6 jugadores): manos de duelos 1 contra 1, una por pareja, que suman a un acumulador.
// El server es la autoridad de todas las reglas; las cartas ocultas nunca viajan (view(id) filtra por jugador).
// Rutas automáticas: /g/truco/events | state | act. Unirse es la acción `join` de act. Las acciones de la sala (lobby) y de la mano
// (play, mazo, cantos) entran por el mismo act(id, m).
const crypto = require('crypto');

const SUITS = ['espada', 'basto', 'oro', 'copa'];
const NUMS = [1, 2, 3, 4, 5, 6, 7, 10, 11, 12];
const TR = [null, 'truco', 'retruco', 'valecuatro'];
const HAND_PTS = [1, 2, 3, 4];
const LABEL = { envido: 'Envido', real: 'Real Envido', falta: 'Falta Envido', truco: 'Truco', retruco: 'Retruco', valecuatro: 'Vale Cuatro' };
const MAX_PLAYERS = 6, MAX_BET = 100000;

// ---------- reglas (puras) ----------
function power(c) {
  const { n, s } = c;
  if (n === 1 && s === 'espada') return 14;
  if (n === 1 && s === 'basto') return 13;
  if (n === 7 && s === 'espada') return 12;
  if (n === 7 && s === 'oro') return 11;
  if (n === 3) return 10;
  if (n === 2) return 9;
  if (n === 1) return 8;
  if (n === 12) return 7;
  if (n === 11) return 6;
  if (n === 10) return 5;
  if (n === 7) return 4;
  if (n === 6) return 3;
  if (n === 5) return 2;
  return 1;
}
const envVal = (c) => (c.n >= 10 ? 0 : c.n);
function envidoPts(cards) {
  let best = Math.max(...cards.map(envVal));
  for (const s of SUITS) {
    const v = cards.filter((c) => c.s === s).map(envVal).sort((a, b) => b - a);
    if (v.length >= 2) best = Math.max(best, 20 + v[0] + v[1]);
  }
  return best;
}
function handWinner(r, manoTeam) {
  const [a, b, c] = r;
  if (a !== undefined && a !== 'P') {
    if (b === undefined) return null;
    if (b === a || b === 'P') return a;
    if (c === undefined) return null;
    return c === 'P' ? a : c;
  }
  if (a === 'P') {
    if (b === undefined) return null;
    if (b !== 'P') return b;
    if (c === undefined) return null;
    return c === 'P' ? manoTeam : c;
  }
  return null;
}

function envidoRaises(calls) {
  const last = calls[calls.length - 1];
  if (last === 'falta') return [];
  if (last === 'real' || calls.includes('real')) return ['falta'];
  const out = [];
  if (calls.filter((c) => c === 'envido').length < 2) out.push('envido');
  out.push('real', 'falta');
  return out;
}
// Con 4 o 6 jugadores solo los dos últimos en jugar la mano (los "pies": uno de cada equipo) pueden cantar y responder envido.
// Con 2 (o en un duelo de punta y hacha) cantan los dos.
const pies = (h) => (h.ring.length >= 4 ? h.ring.slice(-2) : h.ring);
const DECK = SUITS.flatMap((s) => NUMS.map((num) => ({ n: num, s, id: num + s })));
// "Mano cortada": ¿la baza en juego ya la ganó seguro un equipo y eso define la mano? Solo mira lo público (cartas ya jugadas en esta mano):
// la carta más alta de la baza actual tiene que ganarle estrictamente a TODA carta que todavía no se vio (manos ajenas, propias y mazo), sin
// parda entre equipos, y con ese ganador la mano tiene que quedar decidida. Devuelve el equipo ganador o null.
function sureCut(h) {
  const seen = new Set([...h.tricks.flatMap((x) => x.plays), ...h.cur].map((p) => p.card.id));
  const top = Math.max(...h.cur.map((p) => power(p.card)));
  const tops = h.cur.filter((p) => power(p.card) === top);
  const teams = new Set(tops.map((p) => p.seat % 2));
  if (teams.size > 1) return null;
  if (DECK.some((c) => !seen.has(c.id) && power(c) >= top)) return null;
  const T = tops[0].seat % 2;
  return handWinner([...h.tricks.map((x) => x.w), T], h.mano % 2) === T ? T : null;
}
function canEnvido(h) {
  return !h.envido.done && h.tricks.length === 0 && h.truco.level === 0 && (!h.truco.pending || h.truco.pending.level === 1);
}

module.exports = function (db) {
  // ---------- estado ----------
  const room = { bet: 0, escrow: false, players: [], hostId: null, tn: ['', ''], phase: 'lobby', target: 30, scores: [0, 0], mano: 0, hand: null, log: [], winner: null, pace: 'normal', say: [], sayN: 0,
    pyh: { on: false, from: 5, when: 'any', to: 25, score: 'sum' }, pyhRound: null, pyhPrev: false };
  let handSeq = 0;
  // Ritmo: multiplica las esperas de los bots y el reparto (Rápido = como era antes). Lo elige el host en el lobby.
  const PACE = { fast: 0.65, normal: 2, slow: 3.2 }; // Rápido es bastante más ágil que antes (pedido del dueño); Normal y Animado no cambian
  const BS = process.env.BOT_SPEED ? +process.env.BOT_SPEED : 1; // multiplicador de demoras (tests)
  const bs = () => BS * (PACE[room.pace] || 1);
  const clients = new Map(); // id -> Set(res)
  let dealTimer = null;

  const n = () => room.players.length;
  const team = (seat) => seat % 2;
  const nextIn = (h, seat) => h.ring[(h.ring.indexOf(seat) + 1) % h.ring.length]; // siguiente en jugar dentro de la mano
  const nameOf = (seat) => room.players[seat].name;
  const teamName = (t) => room.tn[t] || room.players.filter((p) => p.team === t).map((p) => p.name).join(' y ') || `Equipo ${t + 1}`;
  const log = (t) => { room.log.push(t); if (room.log.length > 40) room.log.shift(); };
  const say = (seat, t) => { room.say.push({ n: ++room.sayN, s: seat, t }); if (room.say.length > 6) room.say.shift(); }; // frases para la voz del cliente

  function startGame() {
    room.phase = 'playing';
    room.scores = [0, 0];
    room.mano = 0;
    room.winner = null;
    room.log = [];
    room.pyhRound = null; room.pyhPrev = false;
    startHand();
  }

  // Arma una mano nueva. Normal: juegan todos, en orden desde el mano. Duelo de punta y hacha: solo los dos duelistas (`duel` = {idx, ring}).
  function deal(duel = null) {
    const deck = [];
    for (const s of SUITS) for (const num of NUMS) deck.push({ n: num, s, id: num + s });
    for (let i = deck.length - 1; i > 0; i--) {
      const j = crypto.randomInt(i + 1);
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    const ring = duel ? duel.ring : Array.from({ length: n() }, (_, i) => (room.mano + i) % n());
    const hands = room.players.map(() => []);
    for (const s of ring) { const k = duel ? ring.indexOf(s) : s; hands[s] = deck.slice(k * 3, k * 3 + 3); }
    room.hand = {
      id: ++handSeq, ring, mano: ring[0], duel: duel ? { idx: duel.idx } : null,
      hands: hands.map((h) => h.slice()),
      orig: hands.map((h) => h.slice()),
      tricks: [], cur: [], turn: ring[0], over: false,
      truco: { level: 0, owner: -1, pending: null },
      envido: { done: false, calls: [], pending: null },
    };
    if (!duel) log(`— Nueva mano. Reparte/es mano: ${nameOf(room.mano)} —`);
  }

  // ---------- punta y hacha ----------
  // ¿la mano que viene es de duelos? Con el modo activo (4 o 6 jugadores) y cumplida la condición de arranque, las manos alternan
  // punta y hacha / normal (la primera que cumple ya es de duelos) mientras el puntaje más alto sea menor que `to`.
  function pyhWanted() {
    const c = room.pyh;
    if (!c.on || n() < 4) return false;
    const mx = Math.max(...room.scores), mn = Math.min(...room.scores);
    if (mx >= c.to || (c.when === 'both' ? mn : mx) < c.from) return false;
    return !room.pyhPrev;
  }
  // Parejas de duelo: 2v2 -> (0,1) y (2,3); 3v3 -> enfrentados (0,3), (1,4), (2,5). Siempre un jugador de cada equipo; `a` es del equipo 0.
  function pyhPairs() {
    const pairs = n() === 4 ? [[0, 1], [2, 3]] : [[0, 3], [1, 4], [2, 5]];
    return pairs.map(([x, y]) => (team(x) === 0 ? [x, y] : [y, x]));
  }
  function dealDuel(idx) {
    const [a, b] = room.pyhRound.duels[idx];
    const dist = (s) => (s - room.mano + n()) % n();
    const ring = dist(a) < dist(b) ? [a, b] : [b, a]; // el mano del duelo es el duelista que viene primero desde el mano de la mesa
    deal({ idx, ring });
    log(`— Duelo ${idx + 1} de ${room.pyhRound.duels.length}: ${nameOf(a)} vs ${nameOf(b)} —`);
    say(ring[0], `Duelo ${idx + 1} de ${room.pyhRound.duels.length}`);
  }
  function startHand() { // reparte la mano siguiente de la mesa (normal o ronda de duelos)
    room.pyhPrev = pyhWanted();
    if (!room.pyhPrev) { room.pyhRound = null; return deal(); }
    room.pyhRound = { duels: pyhPairs(), idx: 0, acc: [0, 0] };
    log(`— Punta y hacha: ${room.pyhRound.duels.length} duelos —`);
    say(room.mano, 'Punta y hacha');
    dealDuel(0);
  }
  function finishRound() { // terminaron todos los duelos: recién ahora los puntos pasan al marcador
    const R = room.pyhRound, [x, y] = R.acc, sum = room.pyh.score === 'sum';
    const add = sum ? [x, y] : [Math.max(0, x - y), Math.max(0, y - x)];
    log(`Punta y hacha: ${teamName(0)} ${x} — ${teamName(1)} ${y}. ` + (sum ? `Suman ${teamName(0)} +${x} y ${teamName(1)} +${y}` : add[0] || add[1] ? `Diferencia: +${add[0] || add[1]} para ${teamName(add[0] ? 0 : 1)}` : 'Empate: nadie suma'));
    room.scores[0] += add[0]; room.scores[1] += add[1];
    const win = [0, 1].filter((t) => room.scores[t] >= room.target);
    if (win.length) { // si pasaron los dos del objetivo, gana el de más puntos (empate: el equipo del mano)
      const w = win.length === 1 ? win[0] : room.scores[0] === room.scores[1] ? team(room.mano) : room.scores[0] > room.scores[1] ? 0 : 1;
      finishGame(w);
    }
  }

  // Apuesta: cada humano pone `bet` al empezar (escrow). Cada humano del equipo ganador cobra 2x.
  // Los bots son "la casa": su parte no existe, asi que contra bots se gana/pierde 1x.
  function settle(t) {
    room.escrow = false;
    const win = room.players.filter((p) => !p.bot && p.team === t);
    const prize = room.bet * 2;
    for (const p of win) db.credit(db.byId(p.id), prize, 'Truco: premio');
    log(win.length ? `💰 ${win.map((p) => p.name).join(' y ')} cobra${win.length > 1 ? 'n' : ''} ${prize} 🪙` : '💰 Ganaron los bots: se queda la casa');
  }
  function refund() {
    if (!room.escrow) return;
    room.escrow = false;
    for (const p of room.players) if (!p.bot) db.credit(db.byId(p.id), room.bet, 'Truco: apuesta devuelta');
  }

  function finishGame(t) {
    room.phase = 'over';
    room.winner = t;
    if (room.hand) room.hand.over = true;
    log(`🏆 Ganó la partida: ${teamName(t)}`);
    if (room.escrow) settle(t);
  }
  // En una mano normal los puntos van al marcador y pueden terminar la partida al instante; en un duelo se acumulan hasta el final de la ronda.
  function addScore(t, pts) {
    if (room.hand && room.hand.duel) { room.pyhRound.acc[t] += pts; return; }
    room.scores[t] += pts;
    if (room.scores[t] >= room.target) finishGame(t);
  }

  function endHand(winTeam, pts, why) {
    const h = room.hand;
    h.over = true;
    h.truco.pending = null;
    h.envido.pending = null;
    log(`${why ? why + ' ' : ''}Mano para ${teamName(winTeam)} (+${pts})`);
    addScore(winTeam, pts);
    const R = room.pyhRound, duel = !!h.duel;
    if (duel && R.idx === R.duels.length - 1) finishRound();
    if (room.phase === 'playing') {
      clearTimeout(dealTimer);
      dealTimer = setTimeout(() => {
        if (room.phase !== 'playing') return;
        if (duel && R.idx < R.duels.length - 1) dealDuel(++R.idx); // sigue el próximo duelo de la ronda
        else { room.mano = (room.mano + 1) % n(); startHand(); }
        broadcast();
      }, 3500 * (1 + (bs() / BS - 1) / 2) * BS); // el reparto espera la mitad de lo que se estira el ritmo
    }
  }

  function envidoValue(calls) {
    if (calls.includes('falta')) return Math.max(1, room.target - Math.max(...room.scores));
    return calls.reduce((a, c) => a + (c === 'envido' ? 2 : 3), 0);
  }

  function options(seat) {
    const h = room.hand;
    const o = [];
    if (!h || h.over || room.phase !== 'playing' || seat < 0 || !h.ring.includes(seat)) return o; // los que miran un duelo no tienen opciones
    const me = team(seat), e = h.envido, t = h.truco, pie = pies(h).includes(seat);
    if (e.pending) {
      if (team(e.pending.by) !== me && pie) o.push('quiero', 'noquiero', ...envidoRaises(e.calls)); // responde solo el pie del equipo rival
      return o;
    }
    if (t.pending) {
      if (team(t.pending.by) !== me) {
        o.push('quiero', 'noquiero');
        if (t.pending.level < 3) o.push(TR[t.pending.level + 1]);
        if (canEnvido(h) && pie) o.push('envido', 'real', 'falta');
      }
      return o;
    }
    if (h.turn !== seat) return o;
    o.push('play', 'mazo');
    if (t.level < 3 && t.owner !== me) o.push(TR[t.level + 1]);
    if (canEnvido(h) && pie) o.push('envido', 'real', 'falta');
    return o;
  }

  function resolveEnvido(accepted) {
    const h = room.hand, e = h.envido;
    const callerTeam = team(e.pending.by);
    e.done = true;
    e.pending = null;
    if (!accepted) {
      const pts = e.calls.length === 1 ? 1 : envidoValue(e.calls.slice(0, -1));
      log(`No quiso el envido. +${pts} para ${teamName(callerTeam)}`);
      addScore(callerTeam, pts);
      return;
    }
    const pts = envidoValue(e.calls);
    let bs = -1, bseat = 0;
    const best = [0, 0];
    for (const s of h.ring) { // en orden de juego desde el mano: el primero gana los empates
      const p = envidoPts(h.orig[s]);
      best[team(s)] = Math.max(best[team(s)], p);
      if (p > bs) { bs = p; bseat = s; }
    }
    const w = team(bseat);
    log(`Envido: ${teamName(0)} ${best[0]} — ${teamName(1)} ${best[1]}. Gana ${teamName(w)} (+${pts})`);
    addScore(w, pts);
  }

  function resolveTrick() {
    const h = room.hand;
    const plays = h.cur;
    const top = Math.max(...plays.map((p) => power(p.card)));
    const tops = plays.filter((p) => power(p.card) === top);
    const teams = new Set(tops.map((p) => team(p.seat)));
    const w = teams.size > 1 ? 'P' : team(tops[0].seat);
    h.tricks.push({ plays, w });
    h.cur = [];
    const hw = handWinner(h.tricks.map((t) => t.w), team(h.mano));
    if (hw !== null) return endHand(hw, HAND_PTS[h.truco.level]);
    h.turn = w === 'P' ? h.mano : tops[0].seat;
  }

  function seatAct(seat, m) {
    const h = room.hand;
    const a = m.a;
    if (!options(seat).includes(a)) return 'Acción no permitida ahora';
    const me = team(seat), e = h.envido, t = h.truco;
    const nm = nameOf(seat);
    switch (a) {
      case 'play': {
        const idx = h.hands[seat].findIndex((c) => c.id === m.card);
        if (idx < 0) return 'Carta inválida';
        const [card] = h.hands[seat].splice(idx, 1);
        h.cur.push({ seat, card });
        if (h.cur.length < h.ring.length) {
          const T = sureCut(h);
          if (T === null) h.turn = nextIn(h, seat);
          else { // mano cortada: los que faltaban no juegan
            h.tricks.push({ plays: h.cur, w: T }); h.cur = [];
            log('✂️ Mano cortada: ya no hay carta que pueda ganarle');
            endHand(T, HAND_PTS[t.level]);
          }
        } else resolveTrick();
        return null;
      }
      case 'mazo': {
        const pts = HAND_PTS[t.level];
        say(seat, 'Me voy al mazo');
        endHand(1 - me, pts, `${nm} se fue al mazo.`);
        return null;
      }
      case 'envido': case 'real': case 'falta':
        e.calls.push(a);
        e.pending = { by: seat };
        log(`${nm}: ¡${LABEL[a]}!`); say(seat, `¡${LABEL[a]}!`);
        return null;
      case 'truco': case 'retruco': case 'valecuatro': {
        const level = TR.indexOf(a);
        if (t.pending) { t.level = t.pending.level; t.owner = team(t.pending.by); }
        t.pending = { by: seat, level };
        log(`${nm}: ¡${LABEL[a]}!`); say(seat, `¡${LABEL[a]}!`);
        return null;
      }
      case 'quiero':
        say(seat, '¡Quiero!');
        if (e.pending) { log(`${nm}: Quiero`); resolveEnvido(true); }
        else { t.level = t.pending.level; t.owner = team(t.pending.by); t.pending = null; log(`${nm}: Quiero (${LABEL[TR[t.level]]})`); }
        return null;
      case 'noquiero':
        say(seat, 'No quiero');
        if (e.pending) { log(`${nm}: No quiero`); resolveEnvido(false); }
        else { const L = t.pending.level; log(`${nm}: No quiero`); endHand(team(t.pending.by), HAND_PTS[L - 1]); }
        return null;
    }
    return 'Acción desconocida';
  }


  // ---------- IA (bots) ----------
  const BOTN = ['🤖 Messi', '🤖 Dibu', '🤖 Diego', '🤖 Riquelme', '🤖 Tevez', '🤖 Kun'];
  let botTimer = null;
  let botWait = { key: '', t: 0 };

  function botScore(seat) {
    const h = room.hand, me = team(seat);
    const pw = h.hands[seat].map(power).sort((a, b) => b - a);
    const best = pw[0] || 0;
    const good = pw.filter((x) => x >= 10).length;
    const won = h.tricks.length && h.tricks[0].w === me;
    const lost = h.tricks.length && h.tricks[0].w === 1 - me;
    return good * 2 + (best >= 13 ? 2 : 0) + (best >= 12 ? 1 : 0) + (won ? 2 : 0) - (lost ? 1 : 0);
  }
  function botCard(seat) {
    const h = room.hand, me = team(seat);
    const cards = h.hands[seat].slice().sort((a, b) => power(a) - power(b));
    const best = cards[cards.length - 1];
    const opp = h.cur.filter((c) => team(c.seat) !== me).map((c) => power(c.card));
    const mate = h.cur.filter((c) => team(c.seat) === me).map((c) => power(c.card));
    if (!opp.length) {
      if (h.tricks.length === 0 && power(best) < 12 && cards.length > 1) return cards[Math.floor(cards.length / 2)];
      return best;
    }
    const oppTop = Math.max(...opp);
    if (mate.length && Math.max(...mate) > oppTop) return cards[0];
    const beat = cards.find((c) => power(c) > oppTop);
    return beat || cards[0];
  }
  function botDecide(seat, o) {
    const h = room.hand, me = team(seat), e = h.envido, t = h.truco;
    const myEnv = envidoPts(h.orig[seat]);
    const score = botScore(seat);
    const r = Math.random();
    if (e.pending) {
      if (myEnv >= 30 && o.includes('real') && r < 0.4) return { a: 'real' };
      if (myEnv >= 27 || (myEnv >= 24 && r < 0.4) || r < 0.08) return { a: 'quiero' };
      return { a: 'noquiero' };
    }
    if (t.pending) {
      if (o.includes('envido') && myEnv >= 28 && r < 0.6) return { a: 'envido' };
      const L = t.pending.level, raise = TR[L + 1];
      if (raise && o.includes(raise) && score >= 6 && r < 0.5) return { a: raise };
      if (score >= L + 1 || r < 0.12) return { a: 'quiero' };
      return { a: 'noquiero' };
    }
    if (o.includes('envido') && myEnv >= 27 && r < 0.75) return { a: myEnv >= 31 && r < 0.4 ? 'real' : 'envido' };
    const call = TR[t.level + 1];
    if (call && o.includes(call) && ((score >= 5 + t.level && r < 0.35) || r < 0.03)) return { a: call };
    return { a: 'play', card: botCard(seat).id };
  }
  function scheduleBots() {
    if (botTimer || room.phase !== 'playing' || !room.hand || room.hand.over) return;
    if (!room.players.some((p) => p.bot)) return;
    botTimer = setTimeout(() => { botTimer = null; botMove(); }, 700 * bs());
  }
  function botMove() {
    const h = room.hand;
    if (room.phase !== 'playing' || !h || h.over) return;
    const e = h.envido, t = h.truco;
    const key = [h.id, h.tricks.length, h.cur.length, e.calls.length, !!e.pending, e.done, t.pending ? t.pending.level : 0, t.level].join('|');
    if (botWait.key !== key) botWait = { key, t: Date.now() };
    for (const p of room.players) {
      if (!p.bot) continue;
      const o = options(p.seat);
      if (!o.length) continue;
      const humanMate = room.players.some((x) => !x.bot && x.team === p.team && options(x.seat).length); // un compañero humano que también puede responder
      const need = !o.includes('play') && humanMate ? 6000 * bs() : 1500 * bs();
      if (Date.now() - botWait.t < need) { botTimer = setTimeout(() => { botTimer = null; botMove(); }, 400 * BS); return; }
      let m = botDecide(p.seat, o);
      if (!o.includes(m.a)) m = o.includes('play') ? { a: 'play', card: h.hands[p.seat][0].id } : { a: 'noquiero' };
      const err = seatAct(p.seat, m);
      if (err) console.error('bot err', err, m);
      return broadcast();
    }
  }

  // ---------- vista por jugador ----------
  function view(id) {
    const p = room.players.find((x) => x.id === id);
    const seat = p ? p.seat : -1;
    const h = room.hand;
    let banner = '', resp = -1;
    if (h && !h.over) {
      if (h.envido.pending) {
        banner = `${nameOf(h.envido.pending.by)} cantó ${h.envido.calls.map((c) => LABEL[c]).join(' + ')}`;
        resp = pies(h).find((s) => team(s) !== team(h.envido.pending.by)); // el envido lo responde solo el pie rival
      }
      else if (h.truco.pending) banner = `${nameOf(h.truco.pending.by)} cantó ${LABEL[TR[h.truco.pending.level]]}`;
    }
    const user = db.byId(id);
    return {
      balance: user ? user.balance : 0, bet: room.bet,
      phase: room.phase, target: room.target, scores: room.scores, you: seat, host: !!p && p.id === room.hostId,
      n: n(), mano: h ? h.mano : room.mano, winner: room.winner,
      players: room.players.map((x) => ({
        name: x.name, seat: x.seat, team: x.team, bot: !!x.bot, online: !!x.bot || !!(clients.get(x.id) && clients.get(x.id).size),
        cards: h ? h.hands[x.seat].length : 0,
      })),
      turn: h && !h.over ? h.turn : -1,
      handOver: !!(h && h.over),
      hand: h && seat >= 0 ? h.hands[seat] : [],
      tricks: h ? h.tricks : [], cur: h ? h.cur : [],
      trucoLevel: h ? h.truco.level : 0,
      banner, resp, opts: options(seat), log: room.log.slice(-12), say: room.say, pace: room.pace,
      teamNames: [teamName(0), teamName(1)], tn: room.tn,
      pyh: { ...room.pyh, active: room.pyh.on && n() >= 4 },
      duel: h && h.duel && room.pyhRound ? { idx: h.duel.idx, total: room.pyhRound.duels.length, a: room.pyhRound.duels[h.duel.idx][0], b: room.pyhRound.duels[h.duel.idx][1], acc: room.pyhRound.acc, score: room.pyh.score, from: room.pyh.from, to: room.pyh.to } : null,
    };
  }
  function broadcast() {
    for (const [id, set] of clients) {
      const data = `data: ${JSON.stringify(view(id))}\n\n`;
      for (const res of set) res.write(data);
    }
    scheduleBots();
  }
  function addClient(id, res) {
    res.write(`data: ${JSON.stringify(view(id))}\n\n`);
    if (!clients.has(id)) clients.set(id, new Set());
    clients.get(id).add(res);
    res.on('close', () => { clients.get(id)?.delete(res); broadcast(); });
    broadcast();
  }
  const ping = () => { for (const set of clients.values()) for (const r of set) r.write(': ping\n\n'); };
  const has = (id) => room.players.some((p) => p.id === id);

  // ---------- acciones de la sala (lobby) y de la mano ----------
  function join(id) {
    const acct = db.byId(id);
    if (!acct) return 'Iniciá sesión';
    if (has(acct.token)) return null;
    if (room.phase !== 'lobby') return 'Partida en curso';
    if (n() >= MAX_PLAYERS) return `Sala llena (máx ${MAX_PLAYERS})`;
    const c0 = room.players.filter((x) => x.team === 0).length;
    room.players.push({ id: acct.token, name: acct.name, seat: n(), team: c0 <= n() - c0 ? 0 : 1 });
    if (!room.hostId) room.hostId = acct.token;
    return null;
  }
  function act(id, m) {
    if (m.a === 'join') return join(id);
    const p = room.players.find((x) => x.id === id);
    if (!p) return 'No estás en la sala';
    const isHost = p.id === room.hostId;
    if (m.a === 'start') {
      const c0 = room.players.filter((x) => x.team === 0).length, c1 = n() - c0;
      if (!isHost || room.phase !== 'lobby') return 'Solo el host en el lobby';
      if (c0 !== c1 || n() < 2) return 'Los equipos deben tener la misma cantidad (1v1, 2v2 o 3v3)';
      const poor = room.bet > 0 && room.players.find((x) => !x.bot && db.byId(x.id).balance < room.bet);
      if (poor) return `${poor.name} no tiene saldo para la apuesta (${room.bet} 🪙)`;
      const t0 = room.players.filter((x) => x.team === 0), t1 = room.players.filter((x) => x.team === 1);
      room.players = t0.flatMap((x, i) => [x, t1[i]]);
      room.players.forEach((x, i) => (x.seat = i));
      room.target = m.target === 15 ? 15 : 30;
      if (!(room.target === 15 ? [10] : [15, 20, 25]).includes(room.pyh.to)) room.pyh.to = room.target === 15 ? 10 : 25; // `to` siempre menor al objetivo
      if (room.bet > 0) {
        for (const x of room.players) if (!x.bot) db.credit(db.byId(x.id), -room.bet, 'Truco: apuesta');
        room.escrow = true;
      }
      startGame();
      return null;
    }
    if (m.a === 'addbot') {
      if (!isHost || room.phase !== 'lobby') return 'Solo el host en el lobby';
      if (n() >= MAX_PLAYERS) return `Sala llena (máx ${MAX_PLAYERS})`;
      const name = BOTN.find((b) => !room.players.some((x) => x.name === b)) || '🤖 Bot';
      room.players.push({ id: 'bot' + Date.now() + n(), name, seat: n(), team: m.t === 1 ? 1 : 0, bot: true });
      return null;
    }
    if (m.a === 'rmbot') {
      if (!isHost || room.phase !== 'lobby') return 'Solo el host en el lobby';
      const b = room.players.filter((x) => x.bot && x.team === (m.t === 1 ? 1 : 0)).pop();
      if (b) { room.players = room.players.filter((x) => x !== b); room.players.forEach((x, i) => (x.seat = i)); }
      return null;
    }
    if (m.a === 'bet') {
      const b = Math.trunc(+m.amount);
      if (!isHost || room.phase !== 'lobby') return 'Solo el host en el lobby';
      if (!Number.isFinite(b) || b < 0 || b > MAX_BET) return 'Apuesta inválida';
      room.bet = b;
      return null;
    }
    if (m.a === 'pace') {
      if (!isHost || room.phase !== 'lobby') return 'Solo el host en el lobby';
      if (!PACE[m.value]) return 'Ritmo inválido';
      room.pace = m.value;
      return null;
    }
    if (m.a === 'pyh') { // modo punta y hacha (solo 4 o 6 jugadores, solo el host, solo en el lobby)
      if (!isHost || room.phase !== 'lobby') return 'Solo el host en el lobby';
      const OPT = { on: [true, false], from: [5, 6, 10], when: ['any', 'both'], to: [10, 15, 20, 25], score: ['sum', 'diff'] };
      if (!OPT[m.key] || !OPT[m.key].includes(m.value)) return 'Opción inválida';
      if (n() < 4 && m.value !== false) return 'Punta y hacha: solo con 4 o 6 jugadores';
      room.pyh[m.key] = m.value;
      return null;
    }
    if (m.a === 'team') {
      if (room.phase !== 'lobby') return 'Partida en curso';
      p.team = 1 - p.team;
      return null;
    }
    if (m.a === 'teamname') {
      if (room.phase !== 'lobby') return 'Partida en curso';
      room.tn[m.t === 1 ? 1 : 0] = String(m.name || '').trim().slice(0, 16);
      return null;
    }
    if (m.a === 'rehand') {
      if (room.phase !== 'playing') return 'No hay partida';
      if (room.hand.over) return 'La mano ya terminó';
      log(`${p.name} reinició la mano (se reparte de nuevo)`);
      if (room.hand.duel) { deal({ idx: room.pyhRound.idx, ring: room.hand.ring }); } else deal(); // en un duelo se vuelve a repartir ese duelo
      return null;
    }
    if (m.a === 'reset') {
      if (!isHost) return 'Solo el host';
      clearTimeout(dealTimer); refund(); room.phase = 'lobby'; room.hand = null; room.winner = null; room.scores = [0, 0]; room.pyhRound = null; room.pyhPrev = false;
      return null;
    }
    if (m.a === 'leave') {
      if (room.phase !== 'lobby') return 'Partida en curso';
      room.players = room.players.filter((x) => x !== p);
      room.players.forEach((x, i) => (x.seat = i));
      if (room.hostId === p.id) { const h2 = room.players.find((x) => !x.bot); room.hostId = h2 ? h2.id : null; }
      return null;
    }
    if (room.phase !== 'playing') return 'No hay partida';
    return seatAct(p.seat, m);
  }

  // `internals` solo lo usan los tests de reglas (arman manos fijas y juegan por asiento)
  return { act, view, broadcast, addClient, ping, has, internals: { room, options, deal, seatAct, envidoValue, startGame, startHand, stop: () => { clearTimeout(dealTimer); clearTimeout(botTimer); botTimer = null; } } };
};
module.exports.power = power;
module.exports.envidoPts = envidoPts;
module.exports.handWinner = handWinner;
module.exports.envidoRaises = envidoRaises;
module.exports.pies = pies;
module.exports.sureCut = sureCut;
