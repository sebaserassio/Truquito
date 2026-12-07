// Ruleta americana (0 y 00) multijugador. Una mesa global. El server decide el numero (crypto.randomInt)
// en el momento de cerrar las apuestas; los clientes solo animan.
const crypto = require('crypto');
const RL = require('./public/js/shared-roulette.js');
const feed = require('./sayfeed')(); // frases para la voz del cliente: el número recién se dice al resolver (cuando la UI lo muestra)

const BET_MS = +process.env.RL_BET_MS || 20000;   // ventana de apuestas (arranca con la primera apuesta)
const SPIN_MS = +process.env.RL_SPIN_MS || 7500;  // duracion de la animacion
const RESULT_MS = +process.env.RL_RESULT_MS || 7000;
const MAX_SPOT = 100000, MAX_TOTAL = 1000000;

module.exports = function (db) {
  const T = { phase: 'betting', endsAt: 0, startedAt: 0, result: null, history: [], round: null };
  const players = new Set();
  const bets = new Map();   // id -> [{ key, nums, mult, amount }]
  const stacks = new Map(); // id -> [[{ key, amount }]] (para deshacer: cada entrada es una jugada; la corona deshace de una vez)
  const last = new Map();   // id -> apuestas de la ronda anterior (para repetir)
  const clients = new Map();
  let timer = null;

  const total = (id) => (bets.get(id) || []).reduce((a, b) => a + b.amount, 0);
  const user = (id) => db.byId(id);

  function place(id, key, nums, mult, amount, group) {
    const u = user(id);
    const list = bets.get(id) || [];
    const spot = list.find((b) => b.key === key);
    if ((spot ? spot.amount : 0) + amount > MAX_SPOT) return 'Máximo por casillero: ' + MAX_SPOT;
    if (total(id) + amount > MAX_TOTAL) return 'Máximo por ronda: ' + MAX_TOTAL;
    if (!db.credit(u, -amount, 'Ruleta: apuesta')) return 'Saldo insuficiente';
    if (spot) spot.amount += amount; else list.push({ key, nums, mult, amount });
    bets.set(id, list);
    if (!stacks.has(id)) stacks.set(id, []);
    if (group) group.push({ key, amount }); else stacks.get(id).push([{ key, amount }]);
    if (!T.endsAt) { T.endsAt = Date.now() + BET_MS; timer = setTimeout(startSpin, BET_MS); }
    return null;
  }
  // rebet/doblar son todo o nada: se validan los limites de todo el lote antes de poner la primera ficha
  function batchErr(id, items) {
    const list = bets.get(id) || [];
    const add = new Map();
    for (const b of items) add.set(b.key, (add.get(b.key) || 0) + b.amount);
    let tot = total(id);
    for (const [key, amt] of add) {
      const spot = list.find((b) => b.key === key);
      if ((spot ? spot.amount : 0) + amt > MAX_SPOT) return 'Máximo por casillero: ' + MAX_SPOT;
      tot += amt;
    }
    return tot > MAX_TOTAL ? 'Máximo por ronda: ' + MAX_TOTAL : null;
  }
  function remove(id, key, amount) {
    const list = bets.get(id) || [];
    const spot = list.find((b) => b.key === key);
    if (!spot) return;
    spot.amount -= amount;
    if (spot.amount <= 0) list.splice(list.indexOf(spot), 1);
    db.credit(user(id), amount, 'Ruleta: apuesta devuelta');
  }

  function startSpin() {
    timer = null;
    if (![...bets.values()].some((l) => l.length)) { T.endsAt = 0; return broadcast(); } // todos retiraron sus apuestas
    T.phase = 'spinning';
    feed.say(2, 'No va más', true);
    T.startedAt = Date.now();
    T.result = crypto.randomInt(RL.WHEEL.length);
    broadcast();
    timer = setTimeout(resolve, SPIN_MS);
  }

  function resolve() {
    const n = T.result;
    const rows = [];
    for (const [id, list] of bets) {
      if (!list.length) continue; // retiró todo con deshacer
      const bet = list.reduce((a, b) => a + b.amount, 0);
      const win = list.reduce((a, b) => a + (b.nums.includes(n) ? b.amount * b.mult : 0), 0);
      if (win > 0) db.credit(user(id), win, `Ruleta: salió ${n}`);
      rows.push({ id, name: user(id).name, bet, win, net: win - bet });
      last.set(id, list.map((b) => ({ ...b })));
    }
    T.round = { result: n, color: RL.color(n), rows };
    T.history.push(n);
    if (T.history.length > 30) T.history.shift();
    T.phase = 'result';
    feed.say(2, n === 0 ? 'Sale el cero' : n === RL.DZ ? 'Sale el doble cero' : `Sale el ${n}, ${{ red: 'rojo', black: 'negro' }[RL.color(n)]}`, true);
    const wins = rows.filter((r) => r.net > 0);
    if (wins.length === 1) feed.say(3, `Gana ${wins[0].name} ${wins[0].net}`, true);
    else if (wins.length === 2) feed.say(3, `Ganan ${wins[0].name} y ${wins[1].name}`, true);
    else if (wins.length) feed.say(3, `Ganan ${wins.length} jugadores`, true);
    else if (rows.some((r) => r.net < 0)) feed.say(3, 'Gana la banca', true);
    broadcast();
    timer = setTimeout(newRound, RESULT_MS);
  }

  function newRound() {
    timer = null;
    T.phase = 'betting'; T.endsAt = 0; T.round = null; T.result = null;
    feed.say(2, 'Hagan sus juegos');
    bets.clear(); stacks.clear();
    broadcast();
  }

  function act(id, m) {
    const u = user(id);
    if (!u) return 'Sesión inválida';
    if (m.a === 'join') { players.add(id); return null; }
    if (m.a === 'leave') { players.delete(id); return null; }
    if (!players.has(id)) return 'No estás en la mesa';
    if (T.phase !== 'betting') return 'Apuestas cerradas';
    switch (m.a) {
      case 'bet': {
        const amount = Math.trunc(+m.amount);
        if (!Number.isFinite(amount) || amount <= 0) return 'Monto inválido';
        if (m.kind) {
          const o = RL.outside(m.kind);
          return o ? place(id, m.kind, o.nums, o.mult, amount) : 'Apuesta inválida';
        }
        const nums = Array.isArray(m.nums) ? m.nums.map(Number) : [];
        const mult = RL.combo(nums);
        if (!mult) return 'Esa combinación no existe en la mesa';
        return place(id, RL.key(nums), nums.slice().sort((a, b) => a - b), mult, amount);
      }
      case 'undo': {
        const s = stacks.get(id);
        if (!s || !s.length) return null;
        for (const { key, amount } of s.pop().reverse()) remove(id, key, amount);
        return null;
      }
      case 'clear': {
        for (const b of (bets.get(id) || []).slice()) remove(id, b.key, b.amount);
        bets.delete(id); stacks.delete(id);
        return null;
      }
      case 'corona': { // las posiciones alrededor de un numero, cada una con tantas unidades como numeros cubre; todo o nada
        const n = Number(m.n), unit = Math.trunc(+m.amount);
        if (!Number.isInteger(n) || n < 1 || n > 36) return 'Número inválido';
        if (!Number.isFinite(unit) || unit <= 0) return 'Monto inválido';
        const items = RL.corona(n).map((a) => ({ key: a.key, nums: a.nums, mult: a.mult, amount: unit * a.nums.length }));
        if (u.balance < items.reduce((a, b) => a + b.amount, 0)) return 'Saldo insuficiente';
        const lim = batchErr(id, items);
        if (lim) return lim;
        const group = [];
        for (const b of items) { const e = place(id, b.key, b.nums, b.mult, b.amount, group); if (e) return e; }
        stacks.get(id).push(group);
        return null;
      }
      case 'rebet': {
        const prev = last.get(id);
        if (!prev || !prev.length) return 'No hay apuesta anterior';
        const need = prev.reduce((a, b) => a + b.amount, 0);
        if (u.balance < need) return 'Saldo insuficiente para repetir';
        const lim = batchErr(id, prev);
        if (lim) return lim;
        for (const b of prev) { const e = place(id, b.key, b.nums, b.mult, b.amount); if (e) return e; }
        return null;
      }
      case 'double': {
        const cur = (bets.get(id) || []).map((b) => ({ ...b }));
        if (!cur.length) return 'No hay nada para doblar';
        if (u.balance < cur.reduce((a, b) => a + b.amount, 0)) return 'Saldo insuficiente para doblar';
        const lim = batchErr(id, cur);
        if (lim) return lim;
        for (const b of cur) { const e = place(id, b.key, b.nums, b.mult, b.amount); if (e) return e; }
        return null;
      }
    }
    return 'Acción desconocida';
  }

  function view(id) {
    const u = user(id);
    const mine = bets.get(id) || [];
    const now = Date.now();
    const me = T.round && T.round.rows.find((r) => r.id === id);
    return {
      phase: T.phase, betMs: BET_MS, spinMs: SPIN_MS, say: feed.list(),
      left: T.phase === 'betting' && T.endsAt ? Math.max(0, T.endsAt - now) : null,
      spin: T.phase !== 'betting' ? { result: T.result, elapsed: now - T.startedAt } : null,
      history: T.history, balance: u ? u.balance : 0, joined: players.has(id),
      bets: mine.map((b) => ({ key: b.key, nums: b.nums, mult: b.mult, amount: b.amount })), total: total(id),
      canRebet: !!(last.get(id) && last.get(id).length),
      round: T.round && { result: T.round.result, color: T.round.color, you: me ? { bet: me.bet, win: me.win, net: me.net } : null, players: T.round.rows.map((r) => ({ name: r.name, net: r.net })) },
      players: [...players].map((p) => ({ name: user(p).name, bet: total(p), online: !!(clients.get(p) && clients.get(p).size) })),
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
  const ping = () => { for (const set of clients.values()) for (const r of set) r.write(': ping\n\n'); };
  return { act, view, broadcast, addClient, ping, has: (id) => players.has(id) };
};
