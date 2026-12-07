// Truquito - servidor LAN. Sin dependencias: `node server.js`
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const db = require('./db');
const blackjack = require('./blackjack')(db);
const roulette = require('./roulette')(db);
const drawing = require('./drawing')(db);
const voice = require('./voice')(db);
const PUBLIC = path.join(__dirname, 'public');
// Juegos como plugins: games/<nombre>.js (server) + public/js/games/<nombre>.js (cliente) + public/css/games/<nombre>.css
// Cada modulo exporta function(db) -> { act(id,m), view(id), broadcast(), addClient(id,res), has(id), ping(), [state(query,id)], [post(kind,id,body)] }
// Ahorro de batería: el server se apaga solo tras IDLE_MIN minutos sin que nadie juegue (0 = nunca).
// Cuenta como actividad lo que hace la gente (POST: jugadas, login, admin; y abrir la página), no el sondeo pasivo de una pantalla olvidada.
const IDLE_MIN = process.env.IDLE_MIN === undefined ? 30 : +process.env.IDLE_MIN;
let lastActivity = Date.now();
function shutdown(why) {
  console.log(`\nApagando Truquito (${why}).`);
  try { const pid = +fs.readFileSync(path.join(__dirname, '.tunnel.pid'), 'utf8'); if (pid) process.kill(pid); } catch { /* sin túnel */ }
  try { require('child_process').execFile('termux-wake-unlock', () => {}); } catch { /* no es Termux */ }
  setTimeout(() => process.exit(0), 150); // db.js guarda los datos al salir
}
const GAMES_DIR = path.join(__dirname, 'games');
const plugins = {};
if (fs.existsSync(GAMES_DIR)) for (const f of fs.readdirSync(GAMES_DIR).filter((x) => x.endsWith('.js')).sort()) {
  try { plugins[path.basename(f, '.js')] = require(path.join(GAMES_DIR, f))(db); } // un juego roto no tumba al resto
  catch (e) { console.error(`No pude cargar el juego ${f}: ${e.message}`); }
}
const bundle = (dir, ext) => { // concatena los archivos de un directorio (para /games.js y /games.css)
  const d = path.join(PUBLIC, dir);
  return fs.existsSync(d) ? fs.readdirSync(d).filter((x) => x.endsWith(ext)).sort().map((x) => `/* ${x} */\n` + fs.readFileSync(path.join(d, x), 'utf8')).join('\n') : '';
};
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };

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
const room = { bet: 0, escrow: false, players: [], hostId: null, tn: ['', ''], phase: 'lobby', target: 30, scores: [0, 0], mano: 0, hand: null, log: [], winner: null, pace: 'normal', say: [], sayN: 0 };
// Ritmo: multiplica las esperas de los bots y el reparto (Rápido = como era antes). Lo elige el host en el lobby.
const PACE = { fast: 1, normal: 1.7, slow: 2.6 };
const BS = process.env.BOT_SPEED ? +process.env.BOT_SPEED : 1; // multiplicador de demoras (tests)
const bs = () => BS * (PACE[room.pace] || 1);
const clients = new Map(); // id -> Set(res)
let dealTimer = null;

const n = () => room.players.length;
const team = (seat) => seat % 2;
const next = (seat) => (seat + 1) % n();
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

function addScore(t, pts) {
  room.scores[t] += pts;
  if (room.scores[t] >= room.target) {
    room.phase = 'over';
    room.winner = t;
    if (room.hand) room.hand.over = true;
    log(`🏆 Ganó la partida: ${teamName(t)}`);
    if (room.escrow) settle(t);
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
    }, 3500 * (1 + (bs() / BS - 1) / 2) * BS); // el reparto espera la mitad de lo que se estira el ritmo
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
  const key = [room.mano, h.tricks.length, h.cur.length, e.calls.length, !!e.pending, e.done, t.pending ? t.pending.level : 0, t.level].join('|');
  if (botWait.key !== key) botWait = { key, t: Date.now() };
  for (const p of room.players) {
    if (!p.bot) continue;
    const o = options(p.seat);
    if (!o.length) continue;
    const humanMate = room.players.some((x) => !x.bot && x.team === p.team);
    const need = !o.includes('play') && humanMate ? 6000 * bs() : 1500 * bs();
    if (Date.now() - botWait.t < need) { botTimer = setTimeout(() => { botTimer = null; botMove(); }, 400 * BS); return; }
    let m = botDecide(p.seat, o);
    if (!o.includes(m.a)) m = o.includes('play') ? { a: 'play', card: h.hands[p.seat][0].id } : { a: 'noquiero' };
    const err = act(p.seat, m);
    if (err) console.error('bot err', err, m);
    return broadcast();
  }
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
  const user = db.byId(id);
  return {
    balance: user ? user.balance : 0, bet: room.bet,
    phase: room.phase, target: room.target, scores: room.scores, you: seat, host: !!p && p.id === room.hostId,
    n: n(), mano: room.mano, winner: room.winner,
    players: room.players.map((x) => ({
      name: x.name, seat: x.seat, team: x.team, bot: !!x.bot, online: !!x.bot || !!(clients.get(x.id) && clients.get(x.id).size),
      cards: h ? h.hands[x.seat].length : 0,
    })),
    turn: h && !h.over ? h.turn : -1,
    handOver: !!(h && h.over),
    hand: h && seat >= 0 ? h.hands[seat] : [],
    tricks: h ? h.tricks : [], cur: h ? h.cur : [],
    trucoLevel: h ? h.truco.level : 0,
    banner, opts: options(seat), log: room.log.slice(-12), say: room.say, pace: room.pace,
    teamNames: [teamName(0), teamName(1)], tn: room.tn,
  };
}
function broadcast() {
  for (const [id, set] of clients) {
    const data = `data: ${JSON.stringify(view(id))}\n\n`;
    for (const res of set) res.write(data);
  }
  scheduleBots();
}

// ---------- http ----------
function readBody(req) {
  return new Promise((resolve) => {
    let b = '';
    req.on('data', (c) => { b += c; if (b.length > 1e5) req.destroy(); });
    req.on('end', () => { try { const v = JSON.parse(b || '{}'); resolve(v && typeof v === 'object' ? v : {}); } catch { resolve({}); } });
  });
}
const json = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  if (req.method === 'POST' || u.pathname === '/') lastActivity = Date.now();
  if (req.method === 'GET' && /^\/(sw\.js|manifest\.webmanifest|icon\.svg|offline\.html|icon-[a-z0-9-]+\.png|apple-touch-icon\.png)$/.test(u.pathname)) {
    const file = path.join(PUBLIC, u.pathname.slice(1));
    if (!fs.existsSync(file)) { res.writeHead(404); return res.end('404'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': u.pathname === '/sw.js' ? 'no-cache' : 'public, max-age=86400' });
    return res.end(fs.readFileSync(file));
  }
  if (req.method === 'GET' && u.pathname === '/server-info') { // para invitar amigos: IPs de la wifi y link de internet (túnel) si existe
    const lan = [];
    try { for (const list of Object.values(os.networkInterfaces())) for (const i of list || []) if (i.family === 'IPv4' && !i.internal) lan.push(`http://${i.address}:${PORT}`); } catch { /* sin red */ }
    let tunnel = null;
    try { const u = fs.readFileSync(path.join(__dirname, '.tunnel.url'), 'utf8').trim(); if (/^https:\/\/[a-z0-9.-]+$/i.test(u)) tunnel = u; } catch { /* no hay túnel */ }
    return json(res, 200, { lan, tunnel, idleMin: IDLE_MIN, idleLeftMin: IDLE_MIN > 0 ? Math.max(0, Math.ceil((IDLE_MIN * 60000 - (Date.now() - lastActivity)) / 60000)) : null });
  }
  if (req.method === 'GET' && (u.pathname === '/games.js' || u.pathname === '/games.css')) {
    const js = u.pathname === '/games.js';
    res.writeHead(200, { 'Content-Type': js ? MIME['.js'] : MIME['.css'], 'Cache-Control': 'no-cache' });
    if (!js) return res.end(bundle('css/games', '.css'));
    // cada juego se carga como <script> propio y en orden: si uno falla, los demás siguen andando
    const dir = path.join(PUBLIC, 'js/games');
    const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((x) => x.endsWith('.js')).sort().map((x) => '/js/games/' + x) : [];
    return res.end(`(function(){var f=${JSON.stringify(files)},i=0;function n(){if(i>=f.length){try{if(typeof render==='function')render()}catch(e){}return}var s=document.createElement('script');s.src=f[i++];s.onload=n;s.onerror=n;document.head.appendChild(s)}n()})();`);
  }
  if (req.method === 'GET' && (u.pathname === '/' || /^\/(js|css|img|vendor)\//.test(u.pathname))) {
    const rel = u.pathname === '/' ? 'index.html' : decodeURIComponent(u.pathname).slice(1);
    const file = path.join(PUBLIC, rel);
    if (!file.startsWith(PUBLIC + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); return res.end('404'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': /^\/(img|vendor)\//.test(u.pathname) ? 'public, max-age=604800' : 'no-cache' });
    return res.end(fs.readFileSync(file));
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
    const acct = db.byId(m.id);
    if (!acct) return json(res, 401, { error: 'Iniciá sesión' });
    const ex = room.players.find((p) => p.id === m.id);
    if (ex) return json(res, 200, { id: ex.id });
    if (room.phase !== 'lobby') return json(res, 403, { error: 'Partida en curso' });
    if (n() >= 6) return json(res, 403, { error: 'Sala llena (máx 6)' });
    const name = acct.name, id = acct.token;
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
        const poor = room.bet > 0 && room.players.find((x) => !x.bot && db.byId(x.id).balance < room.bet);
        if (poor) err = `${poor.name} no tiene saldo para la apuesta (${room.bet} 🪙)`;
        else {
          const t0 = room.players.filter((x) => x.team === 0), t1 = room.players.filter((x) => x.team === 1);
          room.players = t0.flatMap((x, i) => [x, t1[i]]);
          room.players.forEach((x, i) => (x.seat = i));
          room.target = m.target === 15 ? 15 : 30;
          if (room.bet > 0) {
            for (const x of room.players) if (!x.bot) db.credit(db.byId(x.id), -room.bet, 'Truco: apuesta');
            room.escrow = true;
          }
          startGame();
        }
      }
    } else if (m.a === 'addbot') {
      if (!isHost || room.phase !== 'lobby') err = 'Solo el host en el lobby';
      else if (n() >= 6) err = 'Sala llena (máx 6)';
      else {
        const name = BOTN.find((b) => !room.players.some((x) => x.name === b)) || '🤖 Bot';
        room.players.push({ id: 'bot' + Date.now() + n(), name, seat: n(), team: m.t === 1 ? 1 : 0, bot: true });
      }
    } else if (m.a === 'rmbot') {
      if (!isHost || room.phase !== 'lobby') err = 'Solo el host en el lobby';
      else {
        const b = room.players.filter((x) => x.bot && x.team === (m.t === 1 ? 1 : 0)).pop();
        if (b) { room.players = room.players.filter((x) => x !== b); room.players.forEach((x, i) => (x.seat = i)); }
      }
    } else if (m.a === 'bet') {
      const b = Math.trunc(+m.amount);
      if (!isHost || room.phase !== 'lobby') err = 'Solo el host en el lobby';
      else if (!Number.isFinite(b) || b < 0 || b > 100000) err = 'Apuesta inválida';
      else room.bet = b;
    } else if (m.a === 'pace') {
      if (!isHost || room.phase !== 'lobby') err = 'Solo el host en el lobby';
      else if (!PACE[m.value]) err = 'Ritmo inválido';
      else room.pace = m.value;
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
      else { clearTimeout(dealTimer); refund(); room.phase = 'lobby'; room.hand = null; room.winner = null; room.scores = [0, 0]; }
    } else if (m.a === 'leave') {
      if (room.phase !== 'lobby') err = 'Partida en curso';
      else {
        room.players = room.players.filter((x) => x !== p);
        room.players.forEach((x, i) => (x.seat = i));
        if (room.hostId === p.id) { const h2 = room.players.find((x) => !x.bot); room.hostId = h2 ? h2.id : null; }
      }
    } else if (room.phase !== 'playing') err = 'No hay partida';
    else err = act(p.seat, m);
    broadcast();
    return err ? json(res, 400, { error: err }) : json(res, 200, { ok: true });
  }
  // ----- cuentas -----
  if (req.method === 'POST' && u.pathname === '/login') {
    const m = await readBody(req);
    const r = db.login(m.name, m.pin);
    if (r.error) return json(res, 400, { error: r.error });
    return json(res, 200, { id: r.user.token, created: !!r.created });
  }
  if (req.method === 'GET' && u.pathname === '/me') {
    const id = u.searchParams.get('id') || '';
    const acct = db.byId(id);
    if (!acct) return json(res, 401, { error: 'Sesión inválida' });
    const inTruco = room.players.some((p) => p.id === id);
    return json(res, 200, {
      name: acct.name, balance: acct.balance, admin: acct.admin,
      in: inTruco ? 'truco' : blackjack.has(id) ? 'bj' : roulette.has(id) ? 'rl' : drawing.has(id) ? 'dr' : (Object.keys(plugins).find((k) => plugins[k].has(id)) || null),
      ranking: db.list().slice(0, 10),
    });
  }
  // ----- blackjack -----
  if (req.method === 'GET' && u.pathname === '/bj/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    return blackjack.addClient(u.searchParams.get('id') || '', res);
  }
  if (req.method === 'GET' && u.pathname === '/bj/state') return json(res, 200, blackjack.view(u.searchParams.get('id') || ''));
  if (req.method === 'POST' && u.pathname === '/bj/act') {
    const m = await readBody(req);
    const err = blackjack.act(m.id, m);
    blackjack.broadcast();
    return err ? json(res, 400, { error: err }) : json(res, 200, { ok: true });
  }
  // ----- ruleta -----
  if (req.method === 'GET' && u.pathname === '/rl/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    return roulette.addClient(u.searchParams.get('id') || '', res);
  }
  if (req.method === 'GET' && u.pathname === '/rl/state') return json(res, 200, roulette.view(u.searchParams.get('id') || ''));
  if (req.method === 'POST' && u.pathname === '/rl/act') {
    const m = await readBody(req);
    const err = roulette.act(m.id, m);
    roulette.broadcast();
    return err ? json(res, 400, { error: err }) : json(res, 200, { ok: true });
  }
  // ----- dibuja y adivina -----
  if (req.method === 'GET' && u.pathname === '/dr/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    return drawing.addClient(u.searchParams.get('id') || '', res);
  }
  if (req.method === 'GET' && u.pathname === '/dr/state') return json(res, 200, drawing.poll(u.searchParams.get('id') || '', +u.searchParams.get('since') || 0, +u.searchParams.get('ver') || 0));
  if (req.method === 'POST' && (u.pathname === '/dr/act' || u.pathname === '/dr/stroke')) {
    const m = await readBody(req);
    const err = u.pathname === '/dr/act' ? drawing.act(m.id, m) : drawing.stroke(m.id, m);
    if (u.pathname === '/dr/act') drawing.broadcast();
    return err ? json(res, 400, { error: err }) : json(res, 200, { ok: true });
  }
  // ----- chat de voz (solo señalización WebRTC; el audio va de celular a celular) -----
  if (req.method === 'GET' && u.pathname === '/voice/poll') return json(res, 200, voice.poll(u.searchParams.get('id') || ''));
  if (req.method === 'POST' && u.pathname === '/voice/act') {
    const m = await readBody(req);
    const err = voice.act(m.id, m);
    return err ? json(res, 400, { error: err }) : json(res, 200, { ok: true });
  }
  // ----- juegos plugin: /g/<nombre>/{events,state,act,post/<tipo>} -----
  const gm = u.pathname.match(/^\/g\/([a-z0-9_-]+)\/(events|state|act|post\/[a-z0-9_-]+)$/);
  if (gm && plugins[gm[1]]) {
    const g = plugins[gm[1]], what = gm[2], gid = u.searchParams.get('id') || '';
    if (req.method === 'GET' && what === 'events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      return g.addClient(gid, res);
    }
    if (req.method === 'GET' && what === 'state') return json(res, 200, g.state ? g.state(Object.fromEntries(u.searchParams), gid) : g.view(gid));
    if (req.method === 'POST' && what === 'act') {
      const m = await readBody(req);
      const err = g.act(m.id, m);
      g.broadcast();
      return err ? json(res, 400, { error: err }) : json(res, 200, { ok: true });
    }
    if (req.method === 'POST' && what.startsWith('post/') && g.post) {
      const m = await readBody(req);
      const err = g.post(what.slice(5), m.id, m);
      return err ? json(res, 400, { error: err }) : json(res, 200, { ok: true });
    }
  }
  // ----- admin -----
  if (u.pathname.startsWith('/admin/')) {
    const m = req.method === 'POST' ? await readBody(req) : {};
    const boss = db.byId(m.id || u.searchParams.get('id'));
    if (!boss || !boss.admin) return json(res, 403, { error: 'Solo admin' });
    if (u.pathname === '/admin/users') return json(res, 200, { users: db.list(), ledger: db.ledger(40) });
    if (u.pathname === '/admin/shutdown' && req.method === 'POST') { // terminar la juntada
      json(res, 200, { ok: true });
      return shutdown(`lo pidió ${boss.name}`);
    }
    if (u.pathname === '/admin/backup') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Disposition': 'attachment; filename="truquito-backup.json"' });
      return res.end(db.raw());
    }
    if (u.pathname === '/admin/act' && req.method === 'POST') {
      const target = db.find(m.user);
      if (!target) return json(res, 404, { error: 'Usuario inexistente' });
      const amt = Math.trunc(+m.amount);
      if (m.a === 'add' || m.a === 'set') {
        if (!Number.isFinite(amt)) return json(res, 400, { error: 'Monto inválido' });
        const delta = m.a === 'set' ? amt - target.balance : amt;
        if (!db.credit(target, delta, `Admin (${boss.name}): ${m.a === 'set' ? 'fijar' : 'ajuste'}`)) return json(res, 400, { error: 'El saldo no puede quedar negativo' });
      } else if (m.a === 'admin') {
        if (target === boss) return json(res, 400, { error: 'No podés sacarte admin a vos mismo' });
        target.admin = !!m.value; db.save();
      } else if (m.a === 'pin') {
        const pin = String(m.pin || '').trim();
        if (pin.length < 3 || pin.length > 12) return json(res, 400, { error: 'PIN: de 3 a 12 caracteres' });
        target.pin = pin; db.save();
      } else return json(res, 400, { error: 'Acción desconocida' });
      broadcast(); blackjack.broadcast(); roulette.broadcast(); drawing.broadcast(); for (const g of Object.values(plugins)) g.broadcast();
      return json(res, 200, { users: db.list(), ledger: db.ledger(40) });
    }
  }
  res.writeHead(404); res.end('404');
});

setInterval(() => { for (const set of clients.values()) for (const r of set) r.write(': ping\n\n'); blackjack.ping(); roulette.ping(); drawing.ping(); for (const g of Object.values(plugins)) g.ping(); }, 15000).unref();

// solo escucha si se ejecuta `node server.js` (los tests hacen require para probar las reglas)
if (require.main === module) server.listen(PORT, '0.0.0.0', () => {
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

if (require.main === module && IDLE_MIN > 0) {
  const every = Math.min(30000, Math.max(200, (IDLE_MIN * 60000) / 4));
  setInterval(() => { if (Date.now() - lastActivity > IDLE_MIN * 60000) shutdown(`${IDLE_MIN} min sin actividad`); }, every).unref();
}
if (require.main === module) {
  process.on('uncaughtException', (e) => console.error('ERR', e));
  process.on('unhandledRejection', (e) => console.error('ERR', e));
}

module.exports = { room, server, db, power, envVal, envidoPts, handWinner, envidoRaises, envidoValue, canEnvido, options, act, deal, startGame, view };
