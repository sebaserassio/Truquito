// Chinchón (baraja española de 40 cartas, sin comodines). 2 a 4 jugadores (humanos + bots).
// El server es la autoridad: valida turnos, cartas, cierre y apuestas. La view(id) nunca manda manos ajenas
// ni el orden del mazo (solo cantidades); al cerrar la mano se revelan las manos de todos.
const crypto = require('crypto');

const TURN_MS = +process.env.CHINCHON_TURN_MS || 45000;
const BOT_MS = +process.env.CHINCHON_BOT_MS || 1300;
const REVEAL_MS = +process.env.CHINCHON_REVEAL_MS || 14000;
const LIMIT = 100;        // quien supera este puntaje queda eliminado
const CLOSE_MAX = 5;      // para cerrar, lo suelto tiene que sumar esto o menos
const CLOSE_BONUS = -10;  // cerrar con todas las cartas combinadas
const HAND = 7, MAX_PLAYERS = 4, MAX_BET = 100000;
const BOT_NAMES = ['Tano', 'Mecha', 'Cacho'];

const SUITS = ['espada', 'basto', 'oro', 'copa'];
const SL = { espada: 'e', basto: 'b', oro: 'o', copa: 'c' };
const NUMS = [1, 2, 3, 4, 5, 6, 7, 10, 11, 12];
const ORD = {}; NUMS.forEach((n, i) => { ORD[n] = i; });

const mk = (n, s) => ({ n, s, id: n + SL[s] });
const newDeck = () => SUITS.flatMap((s) => NUMS.map((n) => mk(n, s)));
const cardPoints = (c) => (c.n >= 10 ? 10 : c.n);
const parse = (id) => newDeck().find((c) => c.id === id) || null;
const cards = (str) => String(str).trim().split(/\s+/).filter(Boolean).map((id) => { const c = parse(id); if (!c) throw new Error('carta inválida: ' + id); return c; });
const label = (c) => `${c.n} de ${c.s}`;
const sum = (a) => a.reduce((t, c) => t + cardPoints(c), 0);
function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// ---------- combinaciones ----------
// Todas las combinaciones posibles (índices sobre `cs`): escaleras (3+ seguidas del mismo palo, con el salto 7→10) y tercias/cuartetas.
function allMelds(cs) {
  const out = [];
  for (const s of SUITS) {
    const ix = cs.map((c, i) => i).filter((i) => cs[i].s === s).sort((a, b) => ORD[cs[a].n] - ORD[cs[b].n]);
    let i = 0;
    while (i < ix.length) {
      let j = i;
      while (j + 1 < ix.length && ORD[cs[ix[j + 1]].n] === ORD[cs[ix[j]].n] + 1) j++;
      for (let a = i; a <= j; a++) for (let b = a + 2; b <= j; b++) out.push({ t: 'run', ix: ix.slice(a, b + 1) });
      i = j + 1;
    }
  }
  for (const n of NUMS) {
    const ix = cs.map((c, i) => i).filter((i) => cs[i].n === n);
    if (ix.length < 3) continue;
    out.push({ t: 'set', ix: ix.slice() });
    if (ix.length === 4) for (let k = 0; k < 4; k++) out.push({ t: 'set', ix: ix.filter((_, q) => q !== k) }); // las 4 tercias posibles
  }
  return out;
}

// Mejor distribución: la que deja menos puntos sueltos (a igualdad, más cartas combinadas y menos combinaciones).
// Devuelve { melds:[{t:'run'|'set', cards}], loose:[cards], pts, all }.
function bestMelds(cs) {
  const n = cs.length;
  const byMin = Array.from({ length: n }, () => []);
  for (const m of allMelds(cs)) byMin[Math.min(...m.ix)].push({ ...m, mask: m.ix.reduce((a, i) => a | (1 << i), 0), v: m.ix.reduce((t, i) => t + cardPoints(cs[i]), 0) });
  let best = { v: -1, c: -1, pick: [] };
  const pick = [];
  (function go(i, used, v, c) {
    if (i === n) { if (v > best.v || (v === best.v && (c > best.c || (c === best.c && pick.length < best.pick.length)))) best = { v, c, pick: pick.slice() }; return; }
    if (used & (1 << i)) return go(i + 1, used, v, c);
    for (const m of byMin[i]) {
      if (m.mask & used) continue;
      pick.push(m); go(i + 1, used | m.mask, v + m.v, c + m.ix.length); pick.pop();
    }
    go(i + 1, used, v, c);
  })(0, 0, 0, 0);
  const inMeld = new Set();
  const melds = best.pick.map((m) => {
    m.ix.forEach((i) => inMeld.add(i));
    const cc = m.ix.map((i) => cs[i]).sort((a, b) => (m.t === 'run' ? ORD[a.n] - ORD[b.n] : SUITS.indexOf(a.s) - SUITS.indexOf(b.s)));
    return { t: m.t, cards: cc };
  });
  const loose = cs.filter((_, i) => !inMeld.has(i));
  return { melds, loose, pts: sum(loose), all: loose.length === 0 && n > 0 };
}
// Chinchón: escalera con las 7 cartas del mismo palo.
function isChinchon(cs) {
  if (cs.length !== HAND || cs.some((c) => c.s !== cs[0].s)) return false;
  const o = cs.map((c) => ORD[c.n]).sort((a, b) => a - b);
  return o.every((x, i) => i === 0 || x === o[i - 1] + 1);
}
// Pegado: cartas sueltas de un rival que se agregan a las combinaciones del que cerró (`melds` = bestMelds del que cerró).
// Escalera: carta del mismo palo contigua a un extremo (se puede encadenar). Tercia: la 4ª carta del mismo número. Cuarteta: nada.
// Devuelve [{ card, m }] (m = índice de la combinación, en orden de pegado) o null si no se pueden pegar todas.
function attachOrder(P, melds) {
  const st = melds.map((m) => (m.t === 'run'
    ? { t: 'run', s: m.cards[0].s, lo: ORD[m.cards[0].n], hi: ORD[m.cards[m.cards.length - 1].n] }
    : { t: 'set', n: m.cards[0].n, suits: new Set(m.cards.map((c) => c.s)), size: m.cards.length }));
  const used = P.map(() => false), out = [];
  (function go(left) {
    if (!left) return true;
    for (let i = 0; i < P.length; i++) {
      if (used[i]) continue;
      const c = P[i];
      for (let k = 0; k < st.length; k++) {
        const m = st[k];
        if (m.t === 'run') {
          if (c.s !== m.s || (ORD[c.n] !== m.lo - 1 && ORD[c.n] !== m.hi + 1)) continue;
          const old = { lo: m.lo, hi: m.hi };
          if (ORD[c.n] === m.lo - 1) m.lo--; else m.hi++;
          used[i] = true; out.push({ card: c, m: k });
          if (go(left - 1)) return true;
          out.pop(); used[i] = false; m.lo = old.lo; m.hi = old.hi;
        } else {
          if (c.n !== m.n || m.size !== 3 || m.suits.has(c.s)) continue;
          m.suits.add(c.s); m.size = 4; used[i] = true; out.push({ card: c, m: k });
          if (go(left - 1)) return true;
          out.pop(); used[i] = false; m.suits.delete(c.s); m.size = 3;
        }
      }
    }
    return false;
  })(P.length);
  return out.length === P.length ? out : null;
}
// Mejor pegado para un rival: prueba todos los subconjuntos de su mano y se queda con el que deja menos puntos sueltos
// (a igualdad, el que pega más cartas). Devuelve { att:[{card,m}], rest:[cartas], pts }.
function bestAttach(hand, melds) {
  let best = null;
  for (let mask = 0; mask < (1 << hand.length); mask++) {
    const P = hand.filter((_, i) => mask & (1 << i)), R = hand.filter((_, i) => !(mask & (1 << i)));
    const pts = bestMelds(R).pts;
    if (best && (pts > best.pts || (pts === best.pts && P.length <= best.att.length))) continue;
    const att = P.length ? attachOrder(P, melds) : [];
    if (att) best = { att, rest: R, pts };
  }
  return best;
}
// Para cada carta que se podría descartar (la mano tiene 8): cuánto queda suelto y si se puede cerrar con ella.
function closeOptions(hand, lastTaken) {
  const out = {};
  for (const c of hand) {
    if (c.id === lastTaken) { out[c.id] = null; continue; }
    const rest = hand.filter((x) => x !== c), r = bestMelds(rest);
    out[c.id] = { p: r.pts, close: r.pts <= CLOSE_MAX, all: r.all, chin: isChinchon(rest) };
  }
  return out;
}
// Mejor carta para soltar: menos puntos quedan; a igualdad, la más alta.
function bestDiscard(hand, lastTaken) {
  const opts = closeOptions(hand, lastTaken);
  let best = null;
  for (const c of hand) {
    const o = opts[c.id]; if (!o) continue;
    if (!best || o.p < best.o.p || (o.p === best.o.p && cardPoints(c) > cardPoints(best.c))) best = { c, o };
  }
  return best ? best.c : null;
}
// Quién gana la partida (null si sigue): el último que no está eliminado; si se eliminan todos a la vez, el de menor puntaje (empate: todos los empatados).
const eliminated = (score) => score > LIMIT;
function outcome(ps) {
  const left = ps.filter((p) => !p.out);
  if (left.length > 1) return null;
  if (left.length === 1) return { idx: [ps.indexOf(left[0])], reason: 'last' };
  const low = Math.min(...ps.map((p) => p.score));
  return { idx: ps.map((p, i) => (p.score === low ? i : -1)).filter((i) => i >= 0), reason: 'lowest' };
}
const synergy = (cs) => {
  let s = 0;
  for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++) {
    const a = cs[i], b = cs[j];
    if (a.n === b.n) s += 2;
    else if (a.s === b.s) { const d = Math.abs(ORD[a.n] - ORD[b.n]); if (d === 1) s += 2; else if (d === 2) s += 1; }
  }
  return s;
};

module.exports = function (db) {
  const G = {
    phase: 'lobby', hostId: null, bet: 0, bots: 0, escrow: false,
    players: [], deck: [], discard: [], dealer: -1, turn: -1, drawn: false, lastTaken: null,
    handNo: 0, endsAt: 0, durMs: 0, seq: 0, last: null, log: [], hands: [], result: null, final: null, closeCard: null,
  };
  const clients = new Map();
  let turnT = null, botT = null, revealT = null;
  const user = (id) => db.byId(id);
  const P = (id) => G.players.find((p) => !p.bot && p.id === id);
  const humans = () => G.players.filter((p) => !p.bot);
  const alive = () => G.players.filter((p) => !p.out);
  const unref = (t) => { if (t && t.unref) t.unref(); return t; };
  const say = (t) => { G.log.push(t); if (G.log.length > 8) G.log.shift(); };
  // Voz del cliente (frases cortas y públicas). Solo se narra lo que aporta: robos del DESCARTE (del mazo no se dice nada: es lo más
  // frecuente y no hay nada público que contar; tampoco se narra descartar ni mezclar el descarte, que en mesa de 4 pasa seguido), cierre,
  // resultado de la mano, eliminaciones, fin de la partida, tiempo agotado y mano nueva.
  // Los resultados van `hi` (no se descartan por viejos). Nunca se nombra una carta.
  const feed = require('../sayfeed')();
  const talk = (p, t, hi = false) => feed.say(G.players.indexOf(p), t, hi);
  const clearTimers = () => { clearTimeout(turnT); clearTimeout(botT); clearTimeout(revealT); turnT = botT = revealT = null; G.endsAt = 0; G.durMs = 0; };
  const ev = (a, p, card) => { G.seq++; G.last = { seq: G.seq, who: G.players.indexOf(p), a, card: card || null }; };

  // ---------- flujo de la partida ----------
  function start() {
    const hs = humans();
    for (let i = 0; i < G.bots; i++) G.players.push({ id: 'bot' + i, name: BOT_NAMES[i], bot: true, hand: [], score: 0, out: false, ready: false });
    G.players.forEach((p) => { p.hand = []; p.score = 0; p.out = false; p.ready = false; });
    G.hands = []; G.log = []; G.final = null; G.result = null; G.handNo = 0; G.seq = 0; G.last = null;
    if (G.bet > 0) {
      const paid = [];
      for (const p of hs) {
        if (!db.credit(user(p.id), -G.bet, 'Chinchón: apuesta')) { for (const q of paid) db.credit(user(q.id), G.bet, 'Chinchón: apuesta devuelta'); G.players = hs; return `${p.name} no tiene saldo para la apuesta (${G.bet} 🪙)`; }
        paid.push(p);
      }
      G.escrow = true;
    }
    G.dealer = G.players.length - 2; // newHand() lo avanza: reparte el último y arranca el host
    G.phase = 'play';
    newHand();
    return null;
  }
  function nextAlive(from) {
    for (let k = 1; k <= G.players.length; k++) { const i = (from + k) % G.players.length; if (!G.players[i].out) return i; }
    return -1;
  }
  function newHand() {
    clearTimers();
    G.handNo++;
    G.result = null; G.closeCard = null; G.last = null;
    G.players.forEach((p) => { p.hand = []; p.ready = false; });
    G.dealer = nextAlive(G.dealer);
    const first = nextAlive(G.dealer);
    G.deck = shuffle(newDeck());
    for (let k = 0; k < HAND; k++) for (let j = 0, i = first; j < alive().length; j++, i = nextAlive(i)) G.players[i].hand.push(G.deck.pop());
    G.discard = [G.deck.pop()];
    G.phase = 'play';
    say(`Mano ${G.handNo}: reparte ${G.players[G.dealer].name}`);
    talk(G.players[G.dealer], `Mano ${G.handNo}, reparte ${G.players[G.dealer].name}`);
    G.turn = first;
    startTurn();
  }
  function startTurn() {
    clearTimeout(turnT); clearTimeout(botT);
    G.drawn = false; G.lastTaken = null;
    const p = G.players[G.turn];
    if (p.bot) { G.endsAt = 0; G.durMs = 0; botT = unref(setTimeout(() => step(botDraw), BOT_MS)); }
    else { G.durMs = TURN_MS; G.endsAt = Date.now() + TURN_MS; turnT = unref(setTimeout(() => step(autoPlay), TURN_MS)); }
  }
  const step = (fn) => { try { fn(); } finally { broadcast(); } };

  function ensureDeck() {
    if (G.deck.length || G.discard.length < 2) return;
    const top = G.discard.pop();
    G.deck = shuffle(G.discard); G.discard = [top];
    say('Se mezcló el descarte');
  }
  function draw(p, from) {
    let c;
    if (from === 'deck') {
      ensureDeck();
      if (!G.deck.length) return 'No quedan cartas en el mazo';
      c = G.deck.pop(); ev('draw', p); say(`${p.name} robó del mazo`);
    } else {
      c = G.discard.pop(); G.lastTaken = c.id; ev('take', p, c); say(`${p.name} tomó el ${label(c)}`); talk(p, `${p.name} roba del descarte`);
    }
    p.hand.push(c); G.drawn = true;
    return null;
  }
  function discard(p, c) {
    p.hand.splice(p.hand.indexOf(c), 1);
    G.discard.push(c); ev('discard', p, c); say(`${p.name} descartó el ${label(c)}`);
    G.turn = nextAlive(G.turn);
    startTurn();
  }
  // cierre: la carta se descarta boca abajo y se cuentan las manos
  function close(p, c) {
    clearTimers();
    p.hand.splice(p.hand.indexOf(c), 1);
    G.closeCard = c;
    ev('close', p);
    const chin = isChinchon(p.hand), idx = G.players.indexOf(p);
    const rows = [], delta = G.players.map(() => null), cm = bestMelds(p.hand).melds;
    G.players.forEach((q, i) => {
      if (q.out) return;
      // los rivales pegan sus sueltas a las combinaciones del que cerró (automático y óptimo); con chinchón no hay pegado
      const a = q === p || chin ? { att: [], rest: q.hand } : bestAttach(q.hand, cm);
      const r = bestMelds(a.rest);
      const d = q === p ? (r.all ? CLOSE_BONUS : r.pts) : r.pts;
      delta[i] = chin ? 0 : d;
      rows.push({ i, cards: q.hand.slice().sort((x, y) => SUITS.indexOf(x.s) - SUITS.indexOf(y.s) || ORD[x.n] - ORD[y.n]), melds: r.melds.map((m) => ({ t: m.t, ids: m.cards.map((x) => x.id) })), loose: r.loose.map((x) => x.id), att: a.att.map((x) => ({ id: x.card.id, m: x.m })), raw: bestMelds(q.hand).pts, pts: r.pts, delta: d });
    });
    G.result = { closer: idx, chin, rows };
    G.hands.push({ n: G.handNo, closer: idx, chin, d: delta });
    say(chin ? `¡${p.name} cerró con CHINCHÓN!` : `${p.name} cerró${delta[idx] === CLOSE_BONUS ? ' con todo combinado (−10)' : ''}`);
    talk(p, chin ? `¡Chinchón de ${p.name}!` : delta[idx] === CLOSE_BONUS ? `${p.name} cierra con todo` : `${p.name} cierra`, true);
    if (chin) return finish([p], 'chinchon');
    const newlyOut = [];
    G.players.forEach((q, i) => { if (delta[i] !== null) { q.score += delta[i]; if (eliminated(q.score)) { q.out = true; newlyOut.push(q); } } });
    const end = outcome(G.players);
    if (end) return finish(end.idx.map((i) => G.players[i]), end.reason);
    const low = Math.min(...delta.filter((d) => d !== null)), best = G.players.filter((_, i) => delta[i] === low);
    talk(best[0], best.length === 1 ? `Gana ${best[0].name} la mano` : 'Empate en la mano', true);
    if (newlyOut.length) talk(newlyOut[0], `Fuera ${newlyOut.map((q) => q.name).join(' y ')}`, true);
    G.phase = 'reveal';
    G.players.forEach((q) => { q.ready = q.bot || q.out; });
    G.durMs = REVEAL_MS; G.endsAt = Date.now() + REVEAL_MS;
    revealT = unref(setTimeout(() => step(newHand), REVEAL_MS));
    return null;
  }
  function finish(winners, reason) {
    clearTimers();
    G.phase = 'over';
    const pot = G.bet * G.players.length;
    let payout = 0;
    if (G.escrow) {
      payout = Math.floor(pot / winners.length);
      const hw = winners.filter((w) => !w.bot);
      winners.forEach((w, i) => { if (!w.bot) db.credit(user(w.id), payout + (i === 0 ? pot - payout * winners.length : 0), 'Chinchón: premio'); });
      if (!hw.length) payout = 0;
      G.escrow = false;
    }
    G.final = { winners: winners.map((w) => w.name), idx: winners.map((w) => G.players.indexOf(w)), reason, payout, pot: G.bet ? pot : 0 };
    talk(winners[0], winners.length === 1 ? `Gana ${winners[0].name} la partida` : `Ganan ${winners.map((w) => w.name).join(' y ')}`, true);
    return null;
  }
  function backToLobby(refund) {
    clearTimers();
    if (G.escrow && refund) for (const p of humans()) db.credit(user(p.id), G.bet, 'Chinchón: apuesta devuelta');
    G.escrow = false;
    G.players = humans(); G.players.forEach((p) => { p.hand = []; p.score = 0; p.out = false; p.ready = false; });
    G.phase = 'lobby'; G.deck = []; G.discard = []; G.turn = -1; G.drawn = false; G.lastTaken = null; G.result = null; G.final = null; G.hands = []; G.log = []; G.last = null; G.closeCard = null; G.handNo = 0;
  }

  // ---------- juego de los bots y del reloj ----------
  function botDraw() {
    const p = G.players[G.turn];
    if (G.phase !== 'play' || !p || !p.bot || G.drawn) return;
    const top = G.discard[G.discard.length - 1];
    const cur = bestMelds(p.hand);
    const withTop = p.hand.concat(top), r = bestMelds(withTop);
    const inMeld = r.melds.some((m) => m.cards.includes(top));
    let y = Infinity;
    for (const c of p.hand) y = Math.min(y, bestMelds(withTop.filter((x) => x !== c)).pts);
    draw(p, (inMeld && y < cur.pts) || y <= cur.pts - 3 ? 'discard' : 'deck');
    botT = unref(setTimeout(() => step(botAct), BOT_MS));
  }
  function botAct() {
    const p = G.players[G.turn];
    if (G.phase !== 'play' || !p || !p.bot || !G.drawn) return;
    const opts = closeOptions(p.hand, G.lastTaken);
    let best = null;
    for (const c of p.hand) {
      const o = opts[c.id]; if (!o) continue;
      const key = [o.p, -synergy(p.hand.filter((x) => x !== c)), -cardPoints(c)];
      if (!best || key[0] < best.key[0] || (key[0] === best.key[0] && (key[1] < best.key[1] || (key[1] === best.key[1] && key[2] < best.key[2])))) best = { c, o, key };
    }
    if (best.o.chin || best.o.all || best.o.p <= 3 || (best.o.close && G.deck.length < 14)) return close(p, best.c);
    discard(p, best.c);
  }
  // reloj de un humano: roba del mazo y suelta la carta suelta más alta
  function autoPlay() {
    const p = G.players[G.turn];
    if (G.phase !== 'play' || !p || p.bot) return;
    if (!G.drawn && draw(p, 'deck')) draw(p, 'discard');
    say(`${p.name} se quedó sin tiempo`);
    talk(p, `${p.name} se quedó sin tiempo`);
    discard(p, bestDiscard(p.hand, G.lastTaken));
  }

  // ---------- acciones ----------
  function act(id, m) {
    const u = user(id);
    if (!u) return 'Sesión inválida';
    const me = P(id), isHost = id === G.hostId;
    switch (m.a) {
      case 'join':
        if (me) return null;
        if (G.phase !== 'lobby') return 'Partida en curso';
        if (humans().length >= MAX_PLAYERS) return 'Mesa llena (máx ' + MAX_PLAYERS + ')';
        G.players.push({ id, name: u.name, bot: false, hand: [], score: 0, out: false, ready: false });
        G.bots = Math.min(G.bots, MAX_PLAYERS - humans().length);
        if (!G.hostId) G.hostId = id;
        return null;
      case 'leave':
        if (!me) return null;
        if (G.phase !== 'lobby' && G.phase !== 'over') return 'Partida en curso';
        G.players = G.players.filter((p) => p !== me);
        if (G.hostId === id) G.hostId = humans()[0] ? humans()[0].id : null;
        if (!humans().length) { backToLobby(false); G.bots = 0; G.bet = 0; G.hostId = null; }
        return null;
      case 'bet': {
        const b = Math.trunc(+m.amount);
        if (!isHost || G.phase !== 'lobby') return 'Solo el host en el lobby';
        if (!Number.isFinite(b) || b < 0 || b > MAX_BET) return 'Apuesta inválida';
        G.bet = b; return null;
      }
      case 'bots': {
        const n = Math.trunc(+m.n);
        if (!isHost || G.phase !== 'lobby') return 'Solo el host en el lobby';
        if (!Number.isFinite(n) || n < 0 || n > MAX_PLAYERS - humans().length) return `Bots: de 0 a ${MAX_PLAYERS - humans().length}`;
        G.bots = n; return null;
      }
      case 'start': {
        if (!isHost || G.phase !== 'lobby') return 'Solo el host en el lobby';
        if (humans().length + G.bots < 2) return 'Se necesitan al menos 2 jugadores (sumá un bot)';
        const poor = G.bet > 0 && humans().find((p) => user(p.id).balance < G.bet);
        if (poor) return `${poor.name} no tiene saldo para la apuesta (${G.bet} 🪙)`;
        return start();
      }
      case 'reset':
        if (!isHost) return 'Solo el host';
        if (G.phase === 'lobby') return null;
        backToLobby(true); return null;
    }
    if (!me) return 'No estás en la partida';
    const idx = G.players.indexOf(me);
    switch (m.a) {
      case 'ready':
        if (G.phase !== 'reveal') return null;
        me.ready = true;
        if (G.players.every((p) => p.ready)) { clearTimeout(revealT); newHand(); }
        return null;
      case 'draw': {
        if (G.phase !== 'play') return 'No hay una mano en juego';
        if (G.turn !== idx) return 'No es tu turno';
        if (G.drawn) return 'Ya robaste: ahora descartá';
        if (m.from !== 'deck' && m.from !== 'discard') return 'Elegí mazo o descarte';
        return draw(me, m.from);
      }
      case 'discard': case 'close': {
        if (G.phase !== 'play') return 'No hay una mano en juego';
        if (G.turn !== idx) return 'No es tu turno';
        if (!G.drawn) return 'Primero robá una carta';
        const c = me.hand.find((x) => x.id === m.card);
        if (!c) return 'Esa carta no está en tu mano';
        if (c.id === G.lastTaken) return 'No podés descartar la carta que tomaste del descarte';
        if (m.a === 'discard') { discard(me, c); return null; }
        const r = bestMelds(me.hand.filter((x) => x !== c));
        if (r.pts > CLOSE_MAX) return `Para cerrar, lo suelto tiene que sumar ${CLOSE_MAX} o menos (te quedarían ${r.pts})`;
        return close(me, c);
      }
    }
    return 'Acción desconocida';
  }

  // ---------- vista ----------
  const pub = (c) => ({ n: c.n, s: c.s, id: c.id });
  const groups = (r) => r.melds.map((m) => ({ t: m.t, ids: m.cards.map((c) => c.id) }));
  function view(id) {
    const u = user(id), me = P(id), idx = G.players.indexOf(me);
    const hs = humans().length;
    const v = {
      phase: G.phase, host: id === G.hostId, joined: !!me, you: idx, balance: u ? u.balance : 0,
      bet: G.bet, bots: G.bots, maxBots: MAX_PLAYERS - hs, limit: LIMIT, closeMax: CLOSE_MAX,
      players: G.players.map((p, i) => ({ name: p.name, bot: p.bot, n: p.hand.length, score: p.score, out: p.out, ready: p.ready, dealer: i === G.dealer && G.phase !== 'lobby', online: p.bot || !!(clients.get(p.id) && clients.get(p.id).size) })),
      turn: G.phase === 'play' ? G.turn : -1, drawn: G.phase === 'play' && G.drawn, handNo: G.handNo,
      left: G.endsAt ? Math.max(0, G.endsAt - Date.now()) : null, durMs: G.durMs,
      deck: G.deck.length, pile: G.discard.length, top: G.discard.length ? pub(G.discard[G.discard.length - 1]) : null,
      last: G.last, log: G.log.slice(-6), hands: G.hands, pot: G.bet * (G.players.length || 0),
      result: G.phase === 'reveal' || G.phase === 'over' ? G.result : null, final: G.final, say: feed.list(),
    };
    if (me && G.phase === 'play') {
      const r = bestMelds(me.hand);
      v.hand = me.hand.map(pub); v.melds = groups(r); v.loose = r.pts;
      if (G.turn === idx && G.drawn) {
        v.disc = closeOptions(me.hand, G.lastTaken);
        const b = bestDiscard(me.hand, G.lastTaken); v.sug = b ? b.id : null;
        v.loose = b ? v.disc[b.id].p : r.pts;
        v.lastTaken = G.lastTaken;
      }
    }
    return v;
  }
  function send(res, data) { res.write(`data: ${JSON.stringify(data)}\n\n`); }
  function broadcast() { for (const [id, set] of clients) { const v = view(id); for (const res of set) send(res, v); } }
  function addClient(id, res) {
    if (!clients.has(id)) clients.set(id, new Set());
    clients.get(id).add(res);
    send(res, view(id));
    res.on('close', () => { clients.get(id)?.delete(res); broadcast(); });
  }
  const ping = () => { for (const set of clients.values()) for (const r of set) r.write(': ping\n\n'); };
  return { act, view, broadcast, addClient, ping, has: (id) => !!P(id) };
};

Object.assign(module.exports, { newDeck, parse, cards, cardPoints, bestMelds, bestAttach, attachOrder, allMelds, isChinchon, closeOptions, bestDiscard, outcome, eliminated, ORD, NUMS, SUITS, LIMIT, CLOSE_MAX, CLOSE_BONUS, HAND });
