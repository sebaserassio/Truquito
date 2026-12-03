// Truquito - servidor LAN. Sin dependencias: `node server.js`
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const SUITS = ['espada', 'basto', 'oro', 'copa'];
const NUMS = [1, 2, 3, 4, 5, 6, 7, 10, 11, 12];
const TR = [null, 'truco', 'retruco', 'valecuatro'];
const HAND_PTS = [1, 2, 3, 4];
const LABEL = { envido: 'Envido', real: 'Real Envido', falta: 'Falta Envido', truco: 'Truco', retruco: 'Retruco', valecuatro: 'Vale Cuatro' };

// ---------- reglas ----------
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

// ---------- estado ----------
const room = { players: [], hostId: null, tn: ['', ''], phase: 'lobby', target: 30, scores: [0, 0], mano: 0, hand: null, log: [], winner: null };
const clients = new Map(); // id -> Set(res)
let dealTimer = null;

const n = () => room.players.length;
const team = (seat) => seat % 2;
const next = (seat) => (seat + 1) % n();
const nameOf = (seat) => room.players[seat].name;
const teamName = (t) => room.tn[t] || room.players.filter((p) => p.team === t).map((p) => p.name).join(' y ') || `Equipo ${t + 1}`;
const log = (t) => { room.log.push(t); if (room.log.length > 40) room.log.shift(); };

function startGame() {
  room.phase = 'playing';
  room.scores = [0, 0];
  room.mano = 0;
  room.winner = null;
  room.log = [];
  deal();
}

function deal() {
  const deck = [];
  for (const s of SUITS) for (const num of NUMS) deck.push({ n: num, s, id: num + s });
  for (let i = deck.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  const hands = room.players.map((_, i) => deck.slice(i * 3, i * 3 + 3));
  room.hand = {
    hands: hands.map((h) => h.slice()),
    orig: hands.map((h) => h.slice()),
    tricks: [], cur: [], turn: room.mano, over: false,
    truco: { level: 0, owner: -1, pending: null },
    envido: { done: false, calls: [], pending: null },
  };
  log(`— Nueva mano. Reparte/es mano: ${nameOf(room.mano)} —`);
}

function addScore(t, pts) {
  room.scores[t] += pts;
  if (room.scores[t] >= room.target) {
    room.phase = 'over';
    room.winner = t;
    if (room.hand) room.hand.over = true;
    log(`🏆 Ganó la partida: ${teamName(t)}`);
  }
}

function endHand(winTeam, pts, why) {
  const h = room.hand;
  h.over = true;
  h.truco.pending = null;
  h.envido.pending = null;
  log(`${why ? why + ' ' : ''}Mano para ${teamName(winTeam)} (+${pts})`);
  addScore(winTeam, pts);
  if (room.phase === 'playing') {
    clearTimeout(dealTimer);
    dealTimer = setTimeout(() => {
      if (room.phase !== 'playing') return;
      room.mano = next(room.mano);
      deal();
      broadcast();
    }, 3500);
  }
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
function envidoValue(calls) {
  if (calls.includes('falta')) return Math.max(1, room.target - Math.max(...room.scores));
  return calls.reduce((a, c) => a + (c === 'envido' ? 2 : 3), 0);
}
function canEnvido(h) {
  return !h.envido.done && h.tricks.length === 0 && h.truco.level === 0 && (!h.truco.pending || h.truco.pending.level === 1);
}

function options(seat) {
  const h = room.hand;
  const o = [];
  if (!h || h.over || room.phase !== 'playing' || seat < 0) return o;
  const me = team(seat), e = h.envido, t = h.truco;
  if (e.pending) {
    if (team(e.pending.by) !== me) o.push('quiero', 'noquiero', ...envidoRaises(e.calls));
    return o;
  }
  if (t.pending) {
    if (team(t.pending.by) !== me) {
      o.push('quiero', 'noquiero');
      if (t.pending.level < 3) o.push(TR[t.pending.level + 1]);
      if (canEnvido(h)) o.push('envido', 'real', 'falta');
    }
    return o;
  }
  if (h.turn !== seat) return o;
  o.push('play', 'mazo');
  if (t.level < 3 && t.owner !== me) o.push(TR[t.level + 1]);
  if (canEnvido(h)) o.push('envido', 'real', 'falta');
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
  for (let i = 0; i < n(); i++) {
    const s = (room.mano + i) % n();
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
  const hw = handWinner(h.tricks.map((t) => t.w), team(room.mano));
  if (hw !== null) return endHand(hw, HAND_PTS[h.truco.level]);
  h.turn = w === 'P' ? room.mano : tops[0].seat;
}

function act(seat, m) {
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
      if (h.cur.length < n()) h.turn = next(seat);
      else resolveTrick();
      return null;
    }
    case 'mazo': {
      const pts = HAND_PTS[t.level];
      endHand(1 - me, pts, `${nm} se fue al mazo.`);
      return null;
    }
    case 'envido': case 'real': case 'falta':
      e.calls.push(a);
      e.pending = { by: seat };
      log(`${nm}: ¡${LABEL[a]}!`);
      return null;
    case 'truco': case 'retruco': case 'valecuatro': {
      const level = TR.indexOf(a);
      if (t.pending) { t.level = t.pending.level; t.owner = team(t.pending.by); }
      t.pending = { by: seat, level };
      log(`${nm}: ¡${LABEL[a]}!`);
      return null;
    }
    case 'quiero':
      if (e.pending) { log(`${nm}: Quiero`); resolveEnvido(true); }
      else { t.level = t.pending.level; t.owner = team(t.pending.by); t.pending = null; log(`${nm}: Quiero (${LABEL[TR[t.level]]})`); }
      return null;
    case 'noquiero':
      if (e.pending) { log(`${nm}: No quiero`); resolveEnvido(false); }
      else { const L = t.pending.level; log(`${nm}: No quiero`); endHand(team(t.pending.by), HAND_PTS[L - 1]); }
      return null;
  }
  return 'Acción desconocida';
}

// ---------- vista por jugador ----------
function view(id) {
  const p = room.players.find((x) => x.id === id);
  const seat = p ? p.seat : -1;
  const h = room.hand;
  let banner = '';
  if (h && !h.over) {
    if (h.envido.pending) banner = `${nameOf(h.envido.pending.by)} cantó ${h.envido.calls.map((c) => LABEL[c]).join(' + ')}`;
    else if (h.truco.pending) banner = `${nameOf(h.truco.pending.by)} cantó ${LABEL[TR[h.truco.pending.level]]}`;
  }
  return {
    phase: room.phase, target: room.target, scores: room.scores, you: seat, host: !!p && p.id === room.hostId,
    n: n(), mano: room.mano, winner: room.winner,
    players: room.players.map((x) => ({
      name: x.name, seat: x.seat, team: x.team, online: !!(clients.get(x.id) && clients.get(x.id).size),
      cards: h ? h.hands[x.seat].length : 0,
    })),
    turn: h && !h.over ? h.turn : -1,
    handOver: !!(h && h.over),
    hand: h && seat >= 0 ? h.hands[seat] : [],
    tricks: h ? h.tricks : [], cur: h ? h.cur : [],
    trucoLevel: h ? h.truco.level : 0,
    banner, opts: options(seat), log: room.log.slice(-12),
    teamNames: [teamName(0), teamName(1)], tn: room.tn,
  };
}
function broadcast() {
  for (const [id, set] of clients) {
    const data = `data: ${JSON.stringify(view(id))}\n\n`;
    for (const res of set) res.write(data);
  }
}

// ---------- http ----------
function readBody(req) {
  return new Promise((resolve) => {
    let b = '';
    req.on('data', (c) => { b += c; if (b.length > 1e5) req.destroy(); });
    req.on('end', () => { try { resolve(JSON.parse(b || '{}')); } catch { resolve({}); } });
  });
}
const json = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  if (req.method === 'GET' && (u.pathname === '/' || u.pathname === '/index.html')) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(fs.readFileSync(path.join(__dirname, 'index.html')));
  }
  if (req.method === 'GET' && u.pathname === '/events') {
    const id = u.searchParams.get('id') || '';
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write(`data: ${JSON.stringify(view(id))}\n\n`);
    if (!clients.has(id)) clients.set(id, new Set());
    clients.get(id).add(res);
    req.on('close', () => { clients.get(id)?.delete(res); broadcast(); });
    return broadcast();
  }
  if (req.method === 'GET' && u.pathname === '/state') return json(res, 200, view(u.searchParams.get('id') || ''));
  if (req.method === 'POST' && u.pathname === '/join') {
    const m = await readBody(req);
    const ex = room.players.find((p) => p.id === m.id);
    if (ex) return json(res, 200, { id: ex.id });
    if (room.phase !== 'lobby') return json(res, 403, { error: 'Partida en curso' });
    if (n() >= 6) return json(res, 403, { error: 'Sala llena (máx 6)' });
    const name = String(m.name || '').trim().slice(0, 12) || `Jugador${n() + 1}`;
    const id = crypto.randomBytes(8).toString('hex');
    const c0 = room.players.filter((x) => x.team === 0).length;
    room.players.push({ id, name, seat: n(), team: c0 <= n() - c0 ? 0 : 1 });
    if (!room.hostId) room.hostId = id;
    broadcast();
    return json(res, 200, { id });
  }
  if (req.method === 'POST' && u.pathname === '/act') {
    const m = await readBody(req);
    const p = room.players.find((x) => x.id === m.id);
    if (!p) return json(res, 403, { error: 'No estás en la sala' });
    let err = null;
    const isHost = p.id === room.hostId;
    if (m.a === 'start') {
      const c0 = room.players.filter((x) => x.team === 0).length, c1 = n() - c0;
      if (!isHost || room.phase !== 'lobby') err = 'Solo el host en el lobby';
      else if (c0 !== c1 || n() < 2) err = 'Los equipos deben tener la misma cantidad (1v1, 2v2 o 3v3)';
      else {
        const t0 = room.players.filter((x) => x.team === 0), t1 = room.players.filter((x) => x.team === 1);
        room.players = t0.flatMap((x, i) => [x, t1[i]]);
        room.players.forEach((x, i) => (x.seat = i));
        room.target = m.target === 15 ? 15 : 30;
        startGame();
      }
    } else if (m.a === 'team') {
      if (room.phase !== 'lobby') err = 'Partida en curso';
      else p.team = 1 - p.team;
    } else if (m.a === 'teamname') {
      if (room.phase !== 'lobby') err = 'Partida en curso';
      else room.tn[m.t === 1 ? 1 : 0] = String(m.name || '').trim().slice(0, 16);
    } else if (m.a === 'rehand') {
      if (room.phase !== 'playing') err = 'No hay partida';
      else if (room.hand.over) err = 'La mano ya terminó';
      else { log(`${p.name} reinició la mano (se reparte de nuevo)`); deal(); }
    } else if (m.a === 'reset') {
      if (!isHost) err = 'Solo el host';
      else { clearTimeout(dealTimer); room.phase = 'lobby'; room.hand = null; room.winner = null; room.scores = [0, 0]; }
    } else if (m.a === 'leave') {
      if (room.phase !== 'lobby') err = 'Partida en curso';
      else {
        room.players = room.players.filter((x) => x !== p);
        room.players.forEach((x, i) => (x.seat = i));
        if (room.hostId === p.id) room.hostId = room.players[0] ? room.players[0].id : null;
      }
    } else if (room.phase !== 'playing') err = 'No hay partida';
    else err = act(p.seat, m);
    broadcast();
    return err ? json(res, 400, { error: err }) : json(res, 200, { ok: true });
  }
  res.writeHead(404); res.end('404');
});

setInterval(() => { for (const set of clients.values()) for (const r of set) r.write(': ping\n\n'); }, 15000);

server.listen(PORT, '0.0.0.0', () => {
  console.log(`\nTruquito corriendo en el puerto ${PORT}`);
  console.log(`  Host (este celular):  http://localhost:${PORT}`);
  try {
    for (const list of Object.values(os.networkInterfaces()))
      for (const i of list || []) if (i.family === 'IPv4' && !i.internal) console.log(`  Amigos (misma wifi):  http://${i.address}:${PORT}`);
  } catch {
    console.log('  No pude leer la IP. Mirala en Ajustes > Wi-Fi, o con `ifconfig`, y entrá a http://<ip>:' + PORT);
  }
  console.log('');
});

process.on('uncaughtException', (e) => console.error('ERR', e));
process.on('unhandledRejection', (e) => console.error('ERR', e));

module.exports = { room, server };
