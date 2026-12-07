// Dibuja y adivina (estilo Pictionary). Una sala global, 2 a 8 jugadores.
// Por turno: el que dibuja elige 1 de 3 palabras, dibuja y los demas adivinan escribiendo.
// El server es quien conoce la palabra; los trazos se retransmiten tal cual.
const crypto = require('crypto');
const feed = require('./sayfeed')(); // frases para la voz del cliente: la palabra SOLO se dice cuando el turno ya terminó

const TURN_MS = +process.env.DR_TURN_MS || 75000;
const PICK_MS = +process.env.DR_PICK_MS || 15000;
const REVEAL_MS = +process.env.DR_REVEAL_MS || 6000;
const MAX_PLAYERS = 12, MAX_CHUNKS = 20000;

const WORDS = `mate,asado,bombilla,termo,empanada,dulce de leche,alfajor,medialuna,milanesa,choripan,facturas,fernet,helado,pizza,hamburguesa,tostadas,
colectivo,bicicleta,avion,barco,tren,subte,moto,camion,helicoptero,cohete,submarino,taxi,patineta,
gaucho,caballo,vaca,perro,gato,loro,tortuga,pinguino,elefante,jirafa,leon,mono,tiburon,ballena,pulpo,araña,mariposa,abeja,serpiente,cocodrilo,conejo,gallina,pez,
obelisco,cancha,arco,pelota,camiseta,trofeo,copa del mundo,tribuna,arquero,silbato,
casa,castillo,puente,torre,faro,molino,iglesia,piramide,carpa,iglu,escalera,ventana,puerta,
sol,luna,estrella,nube,lluvia,rayo,arcoiris,volcan,montaña,isla,playa,desierto,cascada,arbol,flor,cactus,hongo,
telefono,computadora,television,control remoto,auricular,camara,reloj,linterna,llave,candado,paraguas,anteojos,mochila,valija,
guitarra,piano,bateria,microfono,violin,trompeta,
corona,espada,escudo,fantasma,payaso,robot,vampiro,pirata,sirena,dragon,bruja,
cama,silla,mesa,heladera,ventilador,espejo,inodoro,ducha,lampara,sillon,
anillo,zapato,sombrero,corbata,bufanda,guantes,medias,remera,
bomba,regalo,globo,torta,vela,tijera,martillo,serrucho,lapiz,libro,balanza,brujula,mapa,tesoro,
manzana,banana,sandia,frutilla,pera,naranja,uva,palta,zanahoria,tomate,
dedo,ojo,nariz,oreja,corazon,diente,pie,mano,
bañera,cuchara,tenedor,cuchillo,olla,sarten,taza,botella`.split(/,\s*/).map((w) => w.trim()).filter(Boolean);

const norm = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
function lev(a, b) { // distancia de edicion (para el "¡casi!")
  const m = a.length, n = b.length; let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) { const cur = [i]; for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = cur; }
  return prev[n];
}
const pick = (arr, k) => { const a = arr.slice(), out = []; while (out.length < k && a.length) out.push(a.splice(crypto.randomInt(a.length), 1)[0]); return out; };

module.exports = function (db) {
  const T = {
    phase: 'lobby', hostId: null, bet: 0, rounds: 2, escrow: false,
    players: [], // { id, name, score, guessed, gain }
    turn: 0, total: 0, ver: 0, drawer: -1, word: '', options: [], revealed: new Set(), endsAt: 0, startedAt: 0, durMs: 0,
    chunks: [], chat: [], recap: null, final: null,
  };
  const clients = new Map();
  let timer = null, hintT = [];
  const user = (id) => db.byId(id);
  const P = (id) => T.players.find((p) => p.id === id);
  const sys = (t) => { T.chat.push({ k: 'sys', t }); if (T.chat.length > 60) T.chat.shift(); };
  const setTimer = (ms, fn) => { clearTimeout(timer); T.startedAt = Date.now(); T.durMs = ms; T.endsAt = Date.now() + ms; timer = setTimeout(fn, ms); };

  // ---------- flujo ----------
  function start() {
    T.total = T.players.length * T.rounds; T.turn = -1;
    T.players.forEach((p) => { p.score = 0; p.guessed = false; p.gain = 0; });
    T.chat = []; T.final = null;
    if (T.bet > 0) { for (const p of T.players) db.credit(user(p.id), -T.bet, 'Dibujo: apuesta'); T.escrow = true; }
    nextTurn();
  }
  function nextTurn() {
    clearTimers();
    T.turn++;
    if (T.turn >= T.total) return finish();
    T.drawer = T.turn % T.players.length;
    T.players.forEach((p) => { p.guessed = false; p.gain = 0; });
    T.chunks = []; T.ver++; T.word = ''; T.revealed = new Set(); T.recap = null;
    T.options = pick(WORDS, 3);
    T.phase = 'choosing';
    sys(`✏️ Le toca dibujar a ${T.players[T.drawer].name}`);
    feed.say(T.drawer, `Dibuja ${T.players[T.drawer].name}`);
    setTimer(PICK_MS, () => choose(T.options[0]));
    broadcast(); sendEvent('clear', {});
  }
  function choose(word) {
    if (T.phase !== 'choosing') return;
    T.word = word; T.options = [];
    T.phase = 'drawing';
    setTimer(TURN_MS, endTurn);
    const letters = [...T.word].map((c, i) => (c === ' ' ? -1 : i)).filter((i) => i >= 0);
    for (const frac of [0.4, 0.7]) {
      hintT.push(setTimeout(() => {
        if (T.phase !== 'drawing') return;
        const left = letters.filter((i) => !T.revealed.has(i));
        if (left.length > 2) { T.revealed.add(left[crypto.randomInt(left.length)]); broadcast(); }
      }, TURN_MS * frac));
    }
    broadcast();
  }
  function clearTimers() { clearTimeout(timer); hintT.forEach(clearTimeout); hintT = []; }
  function endTurn(all = false) { // all: terminó porque todos acertaron (si no, se acabó el tiempo; el timer lo llama sin argumentos)
    if (T.phase !== 'drawing') return;
    clearTimers();
    const d = T.players[T.drawer], n = T.players.filter((p) => p.guessed).length;
    T.recap = { word: T.word, gains: T.players.filter((p) => p.gain > 0).map((p) => ({ name: p.name, pts: p.gain })), nobody: n === 0 };
    sys(n ? `La palabra era “${T.word}”` : `Nadie adivinó. Era “${T.word}”`);
    feed.say(T.drawer, `${all === true ? 'Todos acertaron' : 'Se acabó el tiempo'}, era ${T.word}`, true);
    if (!n) d.gain = 0;
    T.phase = 'reveal';
    setTimer(REVEAL_MS, nextTurn);
    broadcast();
  }
  function finish() {
    clearTimers();
    T.phase = 'over'; T.drawer = -1; T.endsAt = 0;
    const top = Math.max(...T.players.map((p) => p.score));
    const winners = T.players.filter((p) => p.score === top);
    let payout = 0;
    if (T.escrow) {
      const pot = T.bet * T.players.length; payout = Math.floor(pot / winners.length);
      winners.forEach((w, i) => db.credit(user(w.id), payout + (i === 0 ? pot - payout * winners.length : 0), 'Dibujo: premio'));
      T.escrow = false;
    }
    feed.say(T.players.indexOf(winners[0]), winners.length === 1 ? `Ganó ${winners[0].name}` : winners.length === 2 ? `Empate entre ${winners[0].name} y ${winners[1].name}` : `Empate entre ${winners.length} jugadores`, true);
    T.final = { winners: winners.map((w) => w.name), payout, ranking: T.players.slice().sort((a, b) => b.score - a.score).map((p) => ({ name: p.name, score: p.score })) };
    broadcast();
  }
  function reset() {
    clearTimers();
    if (T.escrow) { for (const p of T.players) db.credit(user(p.id), T.bet, 'Dibujo: apuesta devuelta'); T.escrow = false; }
    T.phase = 'lobby'; T.drawer = -1; T.word = ''; T.chunks = []; T.ver++; T.recap = null; T.final = null; T.endsAt = 0; T.chat = [];
    broadcast(); sendEvent('clear', {});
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
        if (T.players.length >= MAX_PLAYERS) return 'Sala llena (máx ' + MAX_PLAYERS + ')';
        T.players.push({ id, name: u.name, score: 0, guessed: false, gain: 0 });
        if (!T.hostId) T.hostId = id;
        return null;
      case 'leave':
        if (!me) return null;
        if (T.phase !== 'lobby' && T.phase !== 'over') return 'Partida en curso';
        T.players = T.players.filter((p) => p !== me);
        if (T.hostId === id) T.hostId = T.players[0] ? T.players[0].id : null;
        if (!T.players.length) { T.phase = 'lobby'; T.final = null; }
        return null;
      case 'bet': {
        const b = Math.trunc(+m.amount);
        if (!isHost || T.phase !== 'lobby') return 'Solo el host en el lobby';
        if (!Number.isFinite(b) || b < 0 || b > 100000) return 'Apuesta inválida';
        T.bet = b; return null;
      }
      case 'rounds':
        if (!isHost || T.phase !== 'lobby') return 'Solo el host en el lobby';
        T.rounds = [1, 2, 3].includes(+m.n) ? +m.n : 2; return null;
      case 'start': {
        if (!isHost || T.phase !== 'lobby') return 'Solo el host en el lobby';
        if (T.players.length < 2) return 'Se necesitan al menos 2 jugadores';
        const poor = T.bet > 0 && T.players.find((p) => user(p.id).balance < T.bet);
        if (poor) return `${poor.name} no tiene saldo para la apuesta (${T.bet} 🪙)`;
        start(); return null;
      }
      case 'reset':
        if (!isHost) return 'Solo el host';
        reset(); return null;
    }
    if (!me) return 'No estás en la sala';
    const isDrawer = T.players[T.drawer] === me;
    switch (m.a) {
      case 'choose':
        if (T.phase !== 'choosing' || !isDrawer) return 'No podés elegir ahora';
        if (!T.options.includes(m.word)) return 'Palabra inválida';
        choose(m.word); return null;
      case 'guess': {
        if (T.phase !== 'drawing' || isDrawer || me.guessed) return null;
        const text = String(m.text ?? '').slice(0, 40);
        const g = norm(text);
        if (!g) return null;
        const w = norm(T.word);
        if (g === w) {
          const frac = Math.max(0, (T.endsAt - Date.now()) / T.durMs);
          const first = !T.players.some((p) => p.guessed);
          me.guessed = true; me.gain = 100 + Math.round(150 * frac) + (first ? 25 : 0); me.score += me.gain;
          const d = T.players[T.drawer]; const dg = 40 + Math.round(30 * frac); d.gain += dg; d.score += dg;
          sys(`✅ ${me.name} adivinó (+${me.gain})`);
          feed.say(T.players.indexOf(me), `¡${me.name} acertó!`);
          if (T.players.every((p) => p === d || p.guessed)) endTurn(true);
          return null;
        }
        const close = w.length >= 5 && lev(g, w) <= 1;
        T.chat.push({ k: 'guess', n: me.name, t: text });
        if (close) T.chat.push({ k: 'close', to: id, t: '🔥 ¡Casi!' });
        if (T.chat.length > 60) T.chat.shift();
        return null;
      }
    }
    return 'Acción desconocida';
  }

  // trazos: el que dibuja envia fragmentos { sid, c, w, p:[[x,y],...], op? }
  function stroke(id, m) {
    const me = P(id);
    if (!me || T.phase !== 'drawing' || T.players[T.drawer] !== me) return 'No estás dibujando';
    let chunk;
    if (m.op === 'clear') { T.chunks = []; T.ver++; chunk = { op: 'clear' }; }
    else if (m.op === 'undo') {
      const last = T.chunks.length ? T.chunks[T.chunks.length - 1].sid : null;
      if (last == null) return null;
      T.chunks = T.chunks.filter((c) => c.sid !== last); T.ver++; chunk = { op: 'undo', sid: last };
    } else {
      const pts = Array.isArray(m.p) ? m.p.slice(0, 80).filter(Array.isArray).map((q) => [Math.max(0, Math.min(1000, +q[0] || 0)), Math.max(0, Math.min(750, +q[1] || 0))]) : [];
      if (!pts.length || T.chunks.length >= MAX_CHUNKS) return null;
      chunk = { sid: Math.trunc(+m.sid) || 0, c: /^#[0-9a-f]{6}$/i.test(m.c) ? m.c : '#000000', w: Math.max(1, Math.min(40, Math.trunc(+m.w) || 4)), p: pts };
      T.chunks.push(chunk);
    }
    sendEvent('stroke', chunk, id);
    return null;
  }

  // ---------- vista ----------
  const maskOf = () => [...T.word].map((c, i) => (c === ' ' ? ' ' : T.revealed.has(i) ? c : '_')).join('');
  function view(id) {
    const u = user(id), me = P(id), idx = T.players.indexOf(me);
    const isDrawer = idx >= 0 && idx === T.drawer;
    const showWord = isDrawer || T.phase === 'reveal' || T.phase === 'over';
    return {
      phase: T.phase, say: feed.list(), host: id === T.hostId, joined: !!me, you: idx, drawer: T.drawer, isDrawer,
      balance: u ? u.balance : 0, bet: T.bet, rounds: T.rounds, turn: T.turn + 1, total: T.total,
      left: T.endsAt ? Math.max(0, T.endsAt - Date.now()) : null, durMs: T.durMs,
      word: showWord && T.word ? T.word : null, mask: T.phase === 'drawing' && !isDrawer ? maskOf() : null,
      options: isDrawer && T.phase === 'choosing' ? T.options : null,
      players: T.players.map((p, i) => ({ name: p.name, score: p.score, guessed: p.guessed, gain: p.gain, drawer: i === T.drawer, online: !!(clients.get(p.id) && clients.get(p.id).size) })),
      chat: T.chat.filter((c) => !c.to || c.to === id).slice(-30),
      recap: T.recap, final: T.final, n: T.chunks.length, ver: T.ver,
    };
  }
  function send(res, event, data) { res.write((event ? `event: ${event}\n` : '') + `data: ${JSON.stringify(data)}\n\n`); }
  function broadcast() { for (const [id, set] of clients) { const v = view(id); for (const res of set) send(res, null, v); } }
  function sendEvent(event, data, exceptId) { for (const [id, set] of clients) { if (id === exceptId) continue; for (const res of set) send(res, event, data); } }
  function addClient(id, res) {
    if (!clients.has(id)) clients.set(id, new Set());
    clients.get(id).add(res);
    send(res, null, view(id));
    send(res, 'sync', { chunks: T.chunks, ver: T.ver });
    res.on('close', () => { clients.get(id)?.delete(res); broadcast(); });
  }
  const ping = () => { for (const set of clients.values()) for (const r of set) r.write(': ping\n\n'); };
  // respaldo por polling: estado + trazos nuevos desde `since`
  const poll = (id, since, ver) => {
    const reset = ver !== T.ver || since > T.chunks.length;
    return { ...view(id), chunks: T.chunks.slice(reset ? 0 : since), reset };
  };
  return { act, stroke, view, poll, broadcast, addClient, ping, has: (id) => !!P(id), WORDS };
};
