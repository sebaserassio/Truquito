// La Vida: juego de tablero de propiedades y negocios con dados (2 a 8 jugadores, con bots).
// Tablero de 40 casilleros con tema argentino. El server es la autoridad: valida turno, fase, montos y permisos.
// La lógica pura (alquileres, construcción, quiebra, cartas, intercambios) vive en funciones que reciben el
// estado `S` y se exportan como propiedades de la función exportada, para poder probarlas sin HTTP.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const sayFeed = require('../sayfeed');

const num = (k, d) => (process.env[k] !== undefined && process.env[k] !== '' && Number.isFinite(+process.env[k]) ? +process.env[k] : d);
const TURN_MS = num('VIDA_TURN_MS', 60000);            // tiempo de un humano para cada decisión
const STEP_MS = num('VIDA_STEP_MS', 150);              // pausa entre casilleros del peón
const ROLL_MS = num('VIDA_ROLL_MS', STEP_MS * 9);      // animación de los dados
const CARD_MS = num('VIDA_CARD_MS', STEP_MS * 22);     // la carta queda a la vista antes de aplicarse
const BOT_MS = Math.max(1, num('VIDA_BOT_MS', STEP_MS * 7) * num('BOT_SPEED', 1)); // "pensar" de los bots
const savers = new Set(); // al salir, cada instancia vuelca su partida si quedó algo pendiente
process.on('exit', () => savers.forEach((f) => f()));

const MAX_PLAYERS = 8, START_CASH = 1500, SALARY = 200, JAIL_FEE = 50, JAIL = 10, GOJAIL = 30, MAX_LVL = 5, MAX_TIMEOUTS = 3;
const CASH_OPTS = [1000, 1500, 2500];
const BOT_NAMES = ['Tano', 'Beto', 'Chiqui', 'Pipo', 'Nacho', 'Lola', 'Cacho', 'Mica'];
const STABLE = ['roll', 'buy', 'post', 'debt'];
const SAY_MAX = 45; // largo máximo de una frase de voz (caracteres)
const SAY_BASE_MS = num('VIDA_SAY_BASE_MS', 350 * num('BOT_SPEED', 1)), SAY_CHAR_MS = num('VIDA_SAY_CHAR_MS', 65 * num('BOT_SPEED', 1)); // lo que tarda en decirse una frase (estimado)

// ---------- datos del tablero ----------
const GROUPS = {
  sur: { n: 'Sur', c: '#9b6a3c', h: 50 },
  oeste: { n: 'Oeste', c: '#5bc0eb', h: 50 },
  centro: { n: 'Centro', c: '#e0559e', h: 100 },
  villas: { n: 'Villas', c: '#f08a24', h: 100 },
  norte: { n: 'Norte', c: '#e0243a', h: 150 },
  historico: { n: 'Histórico', c: '#f5d33b', h: 150 },
  costa: { n: 'Costa', c: '#2eab4f', h: 200 },
  premium: { n: 'Premium', c: '#2d6cdf', h: 200 },
};
const prop = (n, ab, ic, g, p, r) => ({ t: 'prop', n, ab, ic, g, p, r });
const BOARD = [
  { t: 'go', n: 'Salida', ab: 'SALIDA', ic: '🏁' },
  prop('Pompeya', 'POMP', '🧱', 'sur', 60, [3, 12, 36, 100, 170, 260]),
  { t: 'imprevisto', n: 'Imprevisto', ab: 'IMPREV', ic: '📮' },
  prop('Barracas', 'BARR', '🏭', 'sur', 60, [5, 24, 64, 190, 330, 460]),
  { t: 'tax', n: 'Monotributo', ab: 'MONOT', ic: '🧾', amt: 200 },
  { t: 'trans', n: 'Tren Sarmiento', ab: 'SARM', ic: '🚆', p: 200 },
  prop('Mataderos', 'MATA', '🐄', 'oeste', 100, [6, 30, 90, 270, 400, 550]),
  { t: 'suerte', n: 'Suerte', ab: 'SUERTE', ic: '🍀' },
  prop('Liniers', 'LINI', '🚏', 'oeste', 100, [6, 30, 90, 270, 400, 550]),
  prop('Floresta', 'FLRS', '🌳', 'oeste', 120, [8, 40, 100, 300, 450, 600]),
  { t: 'jail', n: 'Comisaría', ab: 'COMIS', ic: '🚓' },
  prop('Almagro', 'ALMA', '🥩', 'centro', 140, [10, 50, 150, 450, 625, 750]),
  { t: 'serv', n: 'Usina de Luz', ab: 'LUZ', ic: '💡', p: 150 },
  prop('Caballito', 'CABA', '🐴', 'centro', 140, [10, 50, 150, 450, 625, 750]),
  prop('Flores', 'FLOR', '🌺', 'centro', 160, [12, 60, 180, 500, 700, 900]),
  { t: 'trans', n: 'Subte Línea A', ab: 'SUBTE', ic: '🚇', p: 200 },
  prop('Villa Crespo', 'CRES', '🛍️', 'villas', 180, [14, 70, 200, 550, 750, 950]),
  { t: 'imprevisto', n: 'Imprevisto', ab: 'IMPREV', ic: '📮' },
  prop('Chacarita', 'CHAC', '🎭', 'villas', 180, [14, 70, 200, 550, 750, 950]),
  prop('Villa Urquiza', 'URQU', '🏘️', 'villas', 200, [16, 80, 220, 600, 800, 1000]),
  { t: 'free', n: 'Feriado largo', ab: 'FERIADO', ic: '🧉' },
  prop('Palermo', 'PALE', '🌿', 'norte', 220, [18, 90, 250, 700, 875, 1050]),
  { t: 'suerte', n: 'Suerte', ab: 'SUERTE', ic: '🍀' },
  prop('Belgrano', 'BELG', '🚋', 'norte', 220, [18, 90, 250, 700, 875, 1050]),
  prop('Núñez', 'NUÑE', '⚽', 'norte', 240, [20, 100, 300, 750, 925, 1100]),
  { t: 'trans', n: 'Colectivo 60', ab: 'COL 60', ic: '🚌', p: 200 },
  prop('San Telmo', 'TELM', '💃', 'historico', 260, [22, 110, 330, 800, 975, 1150]),
  prop('Recoleta', 'RECO', '🏛️', 'historico', 260, [22, 110, 330, 800, 975, 1150]),
  { t: 'serv', n: 'Agua Corriente', ab: 'AGUA', ic: '🚰', p: 150 },
  prop('Retiro', 'RETI', '🕰️', 'historico', 280, [24, 120, 360, 850, 1025, 1200]),
  { t: 'gojail', n: 'Operativo: ¡preso!', ab: 'PRESO', ic: '👮' },
  prop('Pinamar', 'PINA', '🏖️', 'costa', 300, [26, 130, 390, 900, 1100, 1275]),
  prop('Villa Gesell', 'GESE', '🌊', 'costa', 300, [26, 130, 390, 900, 1100, 1275]),
  { t: 'imprevisto', n: 'Imprevisto', ab: 'IMPREV', ic: '📮' },
  prop('Mar del Plata', 'MDQ', '🦭', 'costa', 320, [28, 150, 450, 1000, 1200, 1400]),
  { t: 'trans', n: 'Tren Roca', ab: 'ROCA', ic: '🚂', p: 200 },
  { t: 'suerte', n: 'Suerte', ab: 'SUERTE', ic: '🍀' },
  prop('Bariloche', 'BARI', '🏔️', 'premium', 350, [35, 175, 500, 1100, 1300, 1500]),
  { t: 'tax', n: 'Impuesto al lujo', ab: 'LUJO', ic: '💎', amt: 100 },
  prop('Puerto Madero', 'MADE', '🌉', 'premium', 400, [50, 200, 600, 1400, 1700, 2000]),
];
const GSQ = {}; // barrio -> casilleros
BOARD.forEach((s, i) => { if (s.t === 'prop') (GSQ[s.g] = GSQ[s.g] || []).push(i); });
const OWNABLE = (sq) => ['prop', 'trans', 'serv'].includes(BOARD[sq].t);
const houseCost = (sq) => GROUPS[BOARD[sq].g].h;

const SUERTE = [
  { k: 'gain', n: 100, t: 'Ganaste la quiniela: cobrás $100.' },
  { k: 'gain', n: 150, t: 'Te llegó el aguinaldo: cobrás $150.' },
  { k: 'goto', sq: 0, t: 'Avanzá hasta la Salida y cobrá tu sueldo.' },
  { k: 'goto', sq: 5, t: 'Viajá en tren hasta el Tren Sarmiento. Si pasás por la Salida, cobrás el sueldo.' },
  { k: 'goto', sq: 21, t: 'Avanzá hasta Palermo. Si pasás por la Salida, cobrás el sueldo.' },
  { k: 'goto', sq: 34, t: 'Te vas de vacaciones: avanzá hasta Mar del Plata. Si pasás por la Salida, cobrás el sueldo.' },
  { k: 'back', n: 3, t: 'Retrocedé 3 lugares.' },
  { k: 'nearest', type: 'trans', t: 'Avanzá hasta el próximo transporte. Si tiene dueño, pagás el doble del alquiler.' },
  { k: 'nearest', type: 'serv', t: 'Avanzá hasta el próximo servicio. Si tiene dueño, pagás 10 veces lo que salió en los dados.' },
  { k: 'gain', n: 50, t: 'Un amigo te devuelve un favor: cobrás $50.' },
  { k: 'pay', n: 50, t: 'Multa por estacionar en doble fila: pagás $50.' },
  { k: 'pay', n: 100, t: 'Se rompió la heladera: pagás $100.' },
  { k: 'repair', h: 25, b: 100, t: 'Arreglos en tus propiedades: pagás $25 por cada casa y $100 por cada edificio.' },
  { k: 'jcard', t: 'Salí libre de la comisaría. Guardá esta carta hasta que la necesites.' },
  { k: 'jail', t: 'Operativo sorpresa: andá preso. No pasás por la Salida ni cobrás el sueldo.' },
  { k: 'gain', n: 200, t: 'Ganaste el sorteo del club: cobrás $200.' },
];
const IMPREVISTO = [
  { k: 'gain', n: 200, t: 'Error del banco a tu favor: cobrás $200.' },
  { k: 'gain', n: 100, t: 'Herencia de la tía Marta: cobrás $100.' },
  { k: 'gain', n: 50, t: 'Vendiste figuritas repetidas: cobrás $50.' },
  { k: 'gain', n: 20, t: 'Te devuelven un reintegro de impuestos: cobrás $20.' },
  { k: 'gain', n: 75, t: 'Ganaste la rifa de la escuela: cobrás $75.' },
  { k: 'gain', n: 40, t: 'Es tu cumpleaños y te regalan plata: cobrás $40.' },
  { k: 'pay', n: 100, t: 'Gastos médicos: pagás $100.' },
  { k: 'pay', n: 150, t: 'Arreglo del auto: pagás $150.' },
  { k: 'pay', n: 50, t: 'Expensas del consorcio: pagás $50.' },
  { k: 'pay', n: 20, t: 'Se rompió el termo: pagás $20.' },
  { k: 'repair', h: 40, b: 115, t: 'Reparaciones generales: pagás $40 por cada casa y $115 por cada edificio.' },
  { k: 'goto', sq: 0, t: 'Avanzá hasta la Salida y cobrá tu sueldo.' },
  { k: 'goto', sq: 1, t: 'Avanzá hasta Pompeya. Si pasás por la Salida, cobrás el sueldo.' },
  { k: 'goto', sq: 35, t: 'Tomás el Tren Roca: avanzá hasta ahí. Si pasás por la Salida, cobrás el sueldo.' },
  { k: 'jcard', t: 'Salí libre de la comisaría. Guardá esta carta hasta que la necesites.' },
  { k: 'jail', t: 'Te agarraron sin el carnet: andá preso. No pasás por la Salida ni cobrás el sueldo.' },
];
const CARDS = { suerte: SUERTE, imprevisto: IMPREVISTO };
const JCARD = { suerte: SUERTE.findIndex((c) => c.k === 'jcard'), imprevisto: IMPREVISTO.findIndex((c) => c.k === 'jcard') };

// ---------- azar ----------
const rnd = (n) => crypto.randomInt(n);
function shuffle(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }
const range = (n) => Array.from({ length: n }, (_, i) => i);

// ---------- estado ----------
function blank() {
  return {
    phase: 'lobby', hostId: null, bet: 0, cash0: START_CASH, limit: 0, escrow: false,
    players: [], own: Array(40).fill(-1), lvl: Array(40).fill(0), mort: Array(40).fill(false), dk: null,
    cur: 0, tp: 'roll', dice: null, rid: 0, dbls: 0, again: false, mv: null, next: null, card: null, debt: null,
    round: 1, trades: [], tid: 0, log: [], seq: 0, final: null, sk: 0, dl: 0,
  };
}
function newPlayer(id, name, bot, col, cash) {
  return { id, name, bot: !!bot, col, cash, pos: 0, jail: false, jt: 0, jc: [], alive: true, tmo: 0, auto: false };
}
// estado de una partida ya empezada (lo usan el server al arrancar y los tests)
function newState(specs, o = {}) {
  const S = blank();
  S.phase = 'playing'; S.cash0 = o.cash0 || START_CASH; S.limit = o.limit || 0;
  S.players = specs.map((s, k) => newPlayer(s.id || 'p' + k, s.name || 'J' + (k + 1), s.bot, k, S.cash0));
  S.dk = { suerte: shuffle(range(SUERTE.length)), imprevisto: shuffle(range(IMPREVISTO.length)) };
  return S;
}

// ---------- reglas puras ----------
const ownedBy = (S, i) => { const r = []; for (let s = 0; s < 40; s++) if (S.own[s] === i) r.push(s); return r; };
const ownsGroup = (S, i, g) => GSQ[g].every((s) => S.own[s] === i);
const countOwned = (S, i, type) => BOARD.reduce((n, s, k) => n + (s.t === type && S.own[k] === i ? 1 : 0), 0);

// Alquiler que se paga al caer en `sq` (0 si no tiene dueño o está hipotecado). opt: { double (carta de transporte), svc10 (carta de servicio) }
function rent(S, sq, dice = 7, opt = {}) {
  const s = BOARD[sq], o = S.own[sq];
  if (!OWNABLE(sq) || o < 0 || S.mort[sq]) return 0;
  if (s.t === 'prop') return S.lvl[sq] > 0 ? s.r[S.lvl[sq]] : s.r[0] * (ownsGroup(S, o, s.g) ? 2 : 1);
  if (s.t === 'trans') return 25 * 2 ** (countOwned(S, o, 'trans') - 1) * (opt.double ? 2 : 1);
  return dice * (opt.svc10 || countOwned(S, o, 'serv') >= 2 ? 10 : 4);
}
const groupLvls = (S, sq) => GSQ[BOARD[sq].g].map((s) => S.lvl[s]);
const mortValue = (sq) => BOARD[sq].p / 2;
const unmortCost = (sq) => Math.ceil(BOARD[sq].p * 0.55);

// canX devuelve null si se puede (o el motivo); X lo hace. Todas devuelven null si anduvo, o el texto del error.
function canBuild(S, i, sq) {
  const s = BOARD[sq], p = S.players[i];
  if (!p || !p.alive) return 'No estás jugando';
  if (!s || s.t !== 'prop') return 'Solo se construye en propiedades';
  if (S.own[sq] !== i) return 'No es tuya';
  if (!ownsGroup(S, i, s.g)) return 'Necesitás todo el barrio ' + GROUPS[s.g].n;
  if (GSQ[s.g].some((x) => S.mort[x])) return 'Hay una propiedad hipotecada en el barrio';
  if (S.lvl[sq] >= MAX_LVL) return 'Ya tiene el edificio grande';
  if (S.lvl[sq] > Math.min(...groupLvls(S, sq))) return 'Construí parejo: primero en las otras propiedades del barrio';
  if (p.cash < houseCost(sq)) return 'No te alcanza el dinero';
  return null;
}
function canSell(S, i, sq) {
  const s = BOARD[sq], p = S.players[i];
  if (!p || !p.alive) return 'No estás jugando';
  if (!s || s.t !== 'prop' || S.own[sq] !== i) return 'No es tuya';
  if (S.lvl[sq] < 1) return 'No tiene construcciones';
  if (S.lvl[sq] < Math.max(...groupLvls(S, sq))) return 'Vendé parejo: primero en la propiedad más construida del barrio';
  return null;
}
function canMortgage(S, i, sq) {
  const p = S.players[i];
  if (!p || !p.alive) return 'No estás jugando';
  if (!OWNABLE(sq) || S.own[sq] !== i) return 'No es tuya';
  if (S.mort[sq]) return 'Ya está hipotecada';
  if (BOARD[sq].t === 'prop' && GSQ[BOARD[sq].g].some((x) => S.lvl[x] > 0)) return 'Vendé primero las construcciones del barrio';
  return null;
}
function canUnmortgage(S, i, sq) {
  const p = S.players[i];
  if (!p || !p.alive) return 'No estás jugando';
  if (!OWNABLE(sq) || S.own[sq] !== i) return 'No es tuya';
  if (!S.mort[sq]) return 'No está hipotecada';
  if (p.cash < unmortCost(sq)) return 'No te alcanza el dinero';
  return null;
}
function build(S, i, sq) { const e = canBuild(S, i, sq); if (e) return e; S.players[i].cash -= houseCost(sq); S.lvl[sq]++; return null; }
function sell(S, i, sq) { const e = canSell(S, i, sq); if (e) return e; S.lvl[sq]--; S.players[i].cash += houseCost(sq) / 2; return null; }
function mortgage(S, i, sq) { const e = canMortgage(S, i, sq); if (e) return e; S.mort[sq] = true; S.players[i].cash += mortValue(sq); return null; }
function unmortgage(S, i, sq) { const e = canUnmortgage(S, i, sq); if (e) return e; S.players[i].cash -= unmortCost(sq); S.mort[sq] = false; return null; }
// casilleros donde `i` puede hacer cada cosa (para habilitar botones en el cliente)
function perms(S, i) {
  const f = (fn) => ownedBy(S, i).filter((sq) => !fn(S, i, sq));
  return { build: f(canBuild), sell: f(canSell), mort: f(canMortgage), unmort: f(canUnmortgage) };
}

// patrimonio (para ranking y desempate) y plata que se puede juntar vendiendo/hipotecando
function netWorth(S, i) {
  let v = S.players[i].cash;
  for (const sq of ownedBy(S, i)) v += (S.mort[sq] ? mortValue(sq) : BOARD[sq].p) + (BOARD[sq].t === 'prop' ? S.lvl[sq] * houseCost(sq) : 0);
  return v;
}
function raisable(S, i) {
  let v = 0;
  for (const sq of ownedBy(S, i)) v += (S.mort[sq] ? 0 : mortValue(sq)) + (BOARD[sq].t === 'prop' ? S.lvl[sq] * houseCost(sq) / 2 : 0);
  return v;
}

function moveStep(S, i, dir = 1) { const p = S.players[i]; p.pos = (p.pos + dir + 40) % 40; return dir > 0 && p.pos === 0; } // true si cobra la Salida
function moveBy(S, i, n) { let sal = 0; for (let k = 0; k < n; k++) if (moveStep(S, i, 1)) { S.players[i].cash += SALARY; sal++; } return sal; }
function sendToJail(S, i) { const p = S.players[i]; p.pos = JAIL; p.jail = true; p.jt = 0; }

function distTo(pos, type) { for (let k = 1; k <= 40; k++) if (BOARD[(pos + k) % 40].t === type) return k; return 0; }
const repairCost = (S, i, h, b) => ownedBy(S, i).reduce((a, sq) => a + (BOARD[sq].t === 'prop' ? (S.lvl[sq] === 5 ? b : S.lvl[sq] * h) : 0), 0);
function drawCard(S, deck) { // saca la de arriba; la de "salir libre" no vuelve al mazo hasta que se use
  const id = S.dk[deck].shift();
  if (CARDS[deck][id].k !== 'jcard') S.dk[deck].push(id);
  return id;
}
// qué hace la carta (sin aplicarla): { gain } | { pay } | { move:{left,dir,flags} } | { jail } | { jcard }
function cardPlan(S, i, c) {
  const p = S.players[i];
  switch (c.k) {
    case 'gain': return { gain: c.n };
    case 'pay': return { pay: c.n };
    case 'repair': return { pay: repairCost(S, i, c.h, c.b) };
    case 'goto': return { move: { left: (c.sq - p.pos + 40) % 40 || 40, dir: 1, flags: {} } };
    case 'back': return { move: { left: c.n, dir: -1, flags: {} } };
    case 'nearest': return { move: { left: distTo(p.pos, c.type), dir: 1, flags: c.type === 'trans' ? { double: true } : { svc10: true } } };
    case 'jail': return { jail: true };
    default: return { jcard: true };
  }
}

// Quiebra: las construcciones se venden al banco a la mitad; el efectivo y las propiedades pasan al acreedor (o al banco: quedan libres).
function bankrupt(S, i, to) {
  const p = S.players[i];
  let cash = p.cash;
  for (const sq of ownedBy(S, i)) {
    if (BOARD[sq].t === 'prop') cash += S.lvl[sq] * houseCost(sq) / 2;
    S.lvl[sq] = 0;
    if (to >= 0) S.own[sq] = to; else { S.own[sq] = -1; S.mort[sq] = false; }
  }
  if (to >= 0) { S.players[to].cash += cash; S.players[to].jc.push(...p.jc); }
  else for (const d of p.jc) S.dk[d].push(JCARD[d]);
  p.cash = 0; p.jc = []; p.alive = false; p.jail = false; p.jt = 0;
}

// Intercambio { from, to, give:{cash,props}, get:{cash,props} }: `from` entrega give y recibe get. Devuelve null si es válido hoy.
function tradeCheck(S, t) {
  const A = S.players[t.from], B = S.players[t.to];
  if (!A || !B || !A.alive || !B.alive) return 'Jugador inválido';
  if (t.from === t.to) return 'No podés negociar con vos mismo';
  for (const [side, owner, other] of [[t.give, t.from, A], [t.get, t.to, B]]) {
    if (!side || !Number.isInteger(side.cash) || side.cash < 0 || !Array.isArray(side.props)) return 'Oferta inválida';
    if (new Set(side.props).size !== side.props.length) return 'Oferta inválida';
    if (other.cash < side.cash) return (owner === t.from ? 'No tenés' : B.name + ' no tiene') + ' esa plata';
    for (const sq of side.props) {
      if (!Number.isInteger(sq) || sq < 0 || sq > 39 || !OWNABLE(sq) || S.own[sq] !== owner) return 'Una propiedad ya no pertenece a quien la ofrece';
      if (BOARD[sq].t === 'prop' && GSQ[BOARD[sq].g].some((x) => S.lvl[x] > 0)) return 'No se negocian propiedades de un barrio con construcciones';
    }
  }
  if (!t.give.cash && !t.give.props.length && !t.get.cash && !t.get.props.length) return 'El intercambio está vacío';
  return null;
}
function tradeExec(S, t) {
  const A = S.players[t.from], B = S.players[t.to];
  A.cash += t.get.cash - t.give.cash; B.cash += t.give.cash - t.get.cash;
  for (const sq of t.give.props) S.own[sq] = t.to;
  for (const sq of t.get.props) S.own[sq] = t.from;
}

// ---------- el plugin ----------
module.exports = function (db) {
  const FILE = process.env.VIDA_FILE || path.join(__dirname, '..', 'data-vida.json');
  let T = blank();
  const clients = new Map(); // token -> Set<res>
  let timer = null, armed = '', saveT = null;
  const tradeTimers = new Map();
  const user = (id) => db.byId(id);
  const idxOf = (id) => T.players.findIndex((p) => !p.bot && p.id === id);
  const cur = () => T.players[T.cur];
  const isBot = (p) => p.bot || p.auto;
  const bank = () => T.players.filter((p) => p.alive);
  const t0 = (fn, ms) => { const t = setTimeout(fn, ms); if (t.unref) t.unref(); return t; };

  // ---------- voces ----------
  // Frases CORTAS y públicas para la voz del cliente (sin "$": la voz lo descarta; el asiento es el color del peón).
  // En el turno de alguien se omite el sujeto después de "X tira los dados" (el tono de voz ya es el suyo).
  // `fit` elige la primera variante que entra en SAY_MAX (nombres largos).
  const feed = sayFeed();
  const fit = (...v) => v.find((x) => x.length <= SAY_MAX) || v[v.length - 1].slice(0, SAY_MAX);
  // Los bots esperan a que la voz alcance lo ya narrado (hasta 3 s) para que la voz no quede atrasada respecto de la pantalla.
  let speechEnd = 0;
  const say = (p, t, hi = false) => { feed.say(p.col, t, hi); speechEnd = Math.max(Date.now(), speechEnd) + SAY_BASE_MS + t.length * SAY_CHAR_MS; };
  const speechLag = () => Math.min(3000 * num('BOT_SPEED', 1), Math.max(0, speechEnd - Date.now()));
  const SAY_MANAGE = { build: 'construye en', sell: 'vende en', mortgage: 'hipoteca', unmortgage: 'levanta la hipoteca de' };
  const sayManage = (p, kind, sq) => say(p, fit(`${p.name} ${SAY_MANAGE[kind]} ${BOARD[sq].n}`, `${p.name} ${SAY_MANAGE[kind].split(' ')[0]} ${BOARD[sq].n}`, `${SAY_MANAGE[kind].split(' ')[0]} ${BOARD[sq].n}`));

  // ---------- persistencia ----------
  function persist() {
    clearTimeout(saveT); saveT = setTimeout(save, 250); if (saveT.unref) saveT.unref();
  }
  function save() {
    clearTimeout(saveT); saveT = null;
    try { fs.writeFileSync(FILE + '.tmp', JSON.stringify(T)); fs.renameSync(FILE + '.tmp', FILE); } catch (e) { console.error('No pude guardar la partida de La Vida:', e.message); }
  }
  savers.add(() => { if (saveT) save(); });
  function load() {
    let d;
    try { d = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { return; }
    if (!d || !Array.isArray(d.players) || !Array.isArray(d.own) || d.own.length !== 40 || !['lobby', 'playing', 'over'].includes(d.phase)) return;
    T = Object.assign(blank(), d);
    if (T.phase === 'playing' && (!T.players[T.cur] || !T.dk)) T = blank();
  }

  // ---------- registro, avisos ----------
  const log = (t, k = 'i', p = -1, a = 0) => { T.log.push({ n: ++T.seq, t, k, p, a }); if (T.log.length > 80) T.log.shift(); };
  const touch = () => { T.sk++; };

  // ---------- tiempos ----------
  function arm() {
    const key = [T.phase, T.cur, T.tp, T.rid, T.mv ? T.mv.left : '', T.sk].join('|');
    if (key === armed) return;
    armed = key; clearTimeout(timer); timer = null; T.dl = 0;
    if (T.phase !== 'playing') return;
    const p = cur();
    const go = (fn, ms) => { timer = t0(() => { timer = null; try { fn(); } catch (e) { console.error('vida:', e); } settle(); }, ms); };
    switch (T.tp) {
      case 'rolling': return go(afterRoll, ROLL_MS);
      case 'moving': return go(step, STEP_MS);
      case 'card': return go(applyCard, CARD_MS);
      default:
        if (isBot(p)) return go(botStep, Math.max(BOT_MS, speechLag()));
        T.dl = Date.now() + TURN_MS; go(autoStep, TURN_MS);
    }
  }
  // después de cualquier cambio: re-armar timers, guardar y avisar
  function settle() { arm(); persist(); broadcast(); }

  // ---------- flujo del turno ----------
  function startGame() {
    const n = T.players.length;
    T.own = Array(40).fill(-1); T.lvl = Array(40).fill(0); T.mort = Array(40).fill(false);
    T.dk = { suerte: shuffle(range(SUERTE.length)), imprevisto: shuffle(range(IMPREVISTO.length)) };
    T.players.forEach((p) => Object.assign(p, newPlayer(p.id, p.name, p.bot, p.col, T.cash0)));
    T.cur = rnd(n); T.round = 1; T.trades = []; T.log = []; T.final = null; T.rid = 0; T.dice = null;
    T.phase = 'playing';
    log(`¡Empieza La Vida! Arranca ${cur().name}.`);
    say(cur(), fit(`¡Empieza La Vida! Arranca ${cur().name}`, `Arranca ${cur().name}`));
    startTurn();
  }
  function startTurn() {
    T.tp = 'roll'; T.dbls = 0; T.again = false; T.mv = null; T.next = null; T.card = null; T.debt = null; touch();
  }
  function endTurn() {
    const from = T.cur; let n = from, wrapped = false;
    do { n++; if (n >= T.players.length) { n = 0; wrapped = true; } } while (!T.players[n].alive);
    T.cur = n;
    if (wrapped) T.round++;
    if (T.limit && T.round > T.limit) return finish(richest(), 'limit');
    startTurn();
    log(`Turno de ${cur().name}.`, 't', T.cur);
  }
  const richest = () => {
    const al = bank(); const top = Math.max(...al.map((p) => netWorth(T, T.players.indexOf(p))));
    return al.filter((p) => netWorth(T, T.players.indexOf(p)) === top).map((p) => T.players.indexOf(p));
  };

  function doRoll() {
    const p = cur();
    if (p.jail) say(p, `${p.name} tira para salir`);
    else if (!T.dbls) say(p, `${p.name} tira los dados`); // la segunda tirada de unos dobles no se anuncia: "Sacó 8, dobles" ya lo dijo
    const d1 = rnd(6) + 1, d2 = rnd(6) + 1, dbl = d1 === d2, sum = d1 + d2;
    T.dice = [d1, d2]; T.rid++; T.again = false; T.tp = 'rolling';
    log(`${p.name} sacó ${d1} y ${d2}${dbl ? ' (dobles)' : ''}.`, 'r', T.cur);
    if (p.jail) {
      if (dbl) { p.jail = false; p.jt = 0; log(`${p.name} sacó dobles y sale de la comisaría.`, 'j', T.cur); T.next = { k: 'move', steps: sum, say: 'Sacó dobles, sale de la comisaría' }; }
      else {
        p.jt++;
        if (p.jt >= 3) { log(`${p.name} falló el tercer intento: paga $${JAIL_FEE} de fianza y sale.`, 'j', T.cur); T.next = { k: 'fine', steps: sum, say: `Sacó ${sum}, paga ${JAIL_FEE} de fianza y sale` }; }
        else { log(`${p.name} no sacó dobles (intento ${p.jt}/3).`, 'j', T.cur); T.next = { k: 'stay', say: `Sacó ${sum}, sigue preso` }; }
      }
    } else if (dbl) {
      T.dbls++;
      if (T.dbls >= 3) T.next = { k: 'jail3', say: 'Tres dobles seguidos, ¡preso!' };
      else { T.again = true; T.next = { k: 'move', steps: sum, say: `Sacó ${sum}, dobles` }; }
    } else T.next = { k: 'move', steps: sum, say: `Sacó ${sum}` };
  }
  function afterRoll() {
    const n = T.next, p = cur(); T.next = null;
    if (n.say) say(p, n.say); // el resultado se dice recién al terminar el giro de los dados
    if (n.k === 'move') return startMove(n.steps, 1, {});
    if (n.k === 'stay') { T.tp = 'post'; return; }
    if (n.k === 'jail3') { log(`${p.name} sacó dobles tres veces seguidas: ¡preso!`, 'j', T.cur); sendToJail(T, T.cur); T.again = false; T.tp = 'post'; return; }
    p.jail = false; p.jt = 0; // fianza obligatoria al tercer intento fallido
    proceed(charge(T.cur, JAIL_FEE, -1, 'fianza', { k: 'move', steps: n.steps }), { k: 'move', steps: n.steps });
  }
  function startMove(steps, dir, flags) {
    if (steps <= 0) return land();
    T.mv = { left: steps, dir, ...flags }; T.tp = 'moving';
  }
  function step() {
    const p = cur();
    if (moveStep(T, T.cur, T.mv.dir)) { p.cash += SALARY; log(`${p.name} cobra el sueldo: $${SALARY}.`, 'g', T.cur, SALARY); say(p, 'Cobra el sueldo'); }
    if (--T.mv.left <= 0) land();
  }
  function land() {
    const p = cur(), sq = BOARD[p.pos], mv = T.mv || {}; T.mv = null;
    switch (sq.t) {
      case 'prop': case 'trans': case 'serv': {
        const o = T.own[p.pos];
        if (o === -1) { T.tp = 'buy'; touch(); return; }
        if (o === T.cur || T.mort[p.pos]) return afterLand();
        const amt = rent(T, p.pos, T.dice ? T.dice[0] + T.dice[1] : 7, mv);
        log(`${p.name} paga $${amt} de alquiler a ${T.players[o].name} por ${sq.n}.`, 'p', T.cur, -amt);
        const st = charge(T.cur, amt, o, 'alquiler en ' + sq.n, { k: 'land' });
        if (st === 'paid') say(p, fit(`Paga ${amt} a ${T.players[o].name} por ${sq.n}`, `Paga ${amt} a ${T.players[o].name}`));
        return proceed(st, { k: 'land' });
      }
      case 'tax':
        log(`${p.name} paga $${sq.amt} de ${sq.n}.`, 'p', T.cur, -sq.amt);
        const st = charge(T.cur, sq.amt, -1, sq.n, { k: 'land' });
        if (st === 'paid') say(p, `Paga ${sq.amt} de ${sq.n}`);
        return proceed(st, { k: 'land' });
      case 'suerte': case 'imprevisto': {
        const id = drawCard(T, sq.t);
        T.card = { deck: sq.t, id }; T.tp = 'card';
        log(`${p.name} saca una carta de ${sq.t === 'suerte' ? 'Suerte' : 'Imprevisto'}.`, 'c', T.cur);
        say(p, `Carta de ${sq.t === 'suerte' ? 'Suerte' : 'Imprevisto'}`);
        return;
      }
      case 'gojail':
        log(`${p.name} va preso.`, 'j', T.cur); say(p, 'Operativo, va preso'); sendToJail(T, T.cur); T.again = false;
        return afterLand();
      default: return afterLand();
    }
  }
  function applyCard() {
    const { deck, id } = T.card, c = CARDS[deck][id], p = cur(); T.card = null;
    const plan = cardPlan(T, T.cur, c);
    if (plan.gain) { p.cash += plan.gain; log(`${p.name} cobra $${plan.gain}.`, 'g', T.cur, plan.gain); say(p, `Cobra ${plan.gain}`); return afterLand(); }
    if (plan.pay !== undefined) {
      if (plan.pay > 0) log(`${p.name} paga $${plan.pay}.`, 'p', T.cur, -plan.pay);
      const st = charge(T.cur, plan.pay, -1, 'carta', { k: 'land' });
      if (st === 'paid' && plan.pay > 0) say(p, `Paga ${plan.pay}`);
      return proceed(st, { k: 'land' });
    }
    if (plan.move) {
      say(p, c.k === 'back' ? `Retrocede ${c.n} lugares` : c.k === 'nearest' ? `Va al próximo ${c.type === 'trans' ? 'transporte' : 'servicio'}` : `Avanza hasta ${BOARD[c.sq].n}`);
      return startMove(plan.move.left, plan.move.dir, plan.move.flags);
    }
    if (plan.jail) { log(`${p.name} va preso.`, 'j', T.cur); say(p, 'Va preso'); sendToJail(T, T.cur); T.again = false; return afterLand(); }
    p.jc.push(deck); log(`${p.name} guarda una carta de salir libre.`, 'j', T.cur); say(p, 'Guarda la carta de salir libre');
    afterLand();
  }
  function afterLand() {
    const p = cur(); T.debt = null; T.mv = null; touch();
    if (T.again && p.alive && !p.jail) { T.again = false; T.tp = 'roll'; log(`${p.name} sacó dobles: tira de nuevo.`, 'i', T.cur); }
    else T.tp = 'post';
  }

  // cobra `amt` al jugador i (a `to`, o al banco si -1). 'paid' | 'debt' | 'bankrupt'
  function charge(i, amt, to, why, then) {
    const p = T.players[i];
    if (amt <= 0) return 'paid';
    if (p.cash >= amt) { p.cash -= amt; if (to >= 0) T.players[to].cash += amt; return 'paid'; }
    if (p.cash + raisable(T, i) < amt) { goBankrupt(i, to); return 'bankrupt'; }
    T.debt = { to, amt, why, then: then || { k: 'land' } }; T.tp = 'debt'; touch();
    log(`${p.name} debe $${amt}${to >= 0 ? ' a ' + T.players[to].name : ''} y tiene que juntar plata.`, 'd', i);
    say(p, to >= 0 ? fit(`${p.name} debe ${amt} a ${T.players[to].name}`, `Debe ${amt} a ${T.players[to].name}`, `Debe ${amt}`) : fit(`${p.name} debe ${amt} al banco`, `Debe ${amt}`));
    return 'debt';
  }
  function proceed(st, then) { if (st === 'paid') runThen(then); }
  function runThen(then) {
    if (then && then.k === 'move') return startMove(then.steps, 1, {});
    afterLand();
  }
  // si estaba en deuda y ya le alcanza, paga y sigue
  function checkDebt() {
    if (T.tp !== 'debt' || !T.debt) return;
    const p = cur(), d = T.debt;
    if (p.cash < d.amt) return;
    p.cash -= d.amt; if (d.to >= 0) T.players[d.to].cash += d.amt;
    log(`${p.name} pagó su deuda de $${d.amt}.`, 'd', T.cur); say(p, `Pagó la deuda de ${d.amt}`);
    const then = d.then; T.debt = null; runThen(then);
  }
  function goBankrupt(i, to) {
    const p = T.players[i];
    log(to >= 0 ? `💥 ${p.name} quiebra: sus bienes pasan a ${T.players[to].name}.` : `💥 ${p.name} quiebra: sus propiedades vuelven al banco.`, 'b', i);
    say(p, to >= 0 ? fit(`${p.name} quiebra: todo pasa a ${T.players[to].name}`, `${p.name} quiebra`) : `${p.name} quiebra`, true);
    bankrupt(T, i, to);
    T.debt = null; T.card = null; T.mv = null; T.next = null;
    for (const t of T.trades.filter((t) => t.from === i || t.to === i)) cancelTradeTimer(t.id);
    T.trades = T.trades.filter((t) => t.from !== i && t.to !== i);
    const al = bank();
    if (al.length <= 1) return finish(al.map((p) => T.players.indexOf(p)), 'last');
    if (!al.some((p) => !p.bot)) return finish(richest(), 'nohumans');
    if (i === T.cur) endTurn();
  }
  function finish(winners, why) {
    clearTimeout(timer); timer = null; armed = '';
    const pot = T.escrow ? T.bet * T.players.length : 0;
    const share = Math.floor(pot / winners.length);
    winners.forEach((w, k) => {
      const p = T.players[w], amt = share + (k === 0 ? pot - share * winners.length : 0);
      if (amt > 0 && !p.bot) db.credit(user(p.id), amt, 'La Vida: premio');
    });
    T.escrow = false; T.phase = 'over'; T.tp = 'over'; T.mv = null; T.card = null; T.debt = null; T.trades = [];
    T.final = {
      winners: winners.map((w) => T.players[w].name), why, pot, share,
      ranking: T.players.map((p, k) => ({ name: p.name, net: p.alive ? netWorth(T, k) : 0, alive: p.alive, bot: p.bot })).sort((a, b) => b.alive - a.alive || b.net - a.net),
    };
    log(`🏆 Ganó ${T.final.winners.join(' y ')}.`, 'w');
    const wn = T.final.winners;
    say(T.players[winners[0]], wn.length === 1 ? fit(`¡Ganó ${wn[0]}!`) : wn.length === 2 ? fit(`¡Ganaron ${wn[0]} y ${wn[1]}!`, '¡Empate entre dos!') : `¡Empate entre ${wn.length}!`, true);
  }

  // vende construcciones y después hipoteca, hasta juntar `need` (para timeouts y bots)
  function autoLiquidate(i, need) {
    const p = T.players[i], cash0 = p.cash;
    for (let guard = 0; guard < 400 && p.cash < need; guard++) {
      const sellable = ownedBy(T, i).filter((sq) => T.lvl[sq] > 0 && !canSell(T, i, sq));
      if (sellable.length) { const sq = sellable.sort((a, b) => T.lvl[b] - T.lvl[a])[0]; sell(T, i, sq); log(`${p.name} vende una construcción en ${BOARD[sq].n}.`, 's', i, houseCost(sq) / 2); continue; }
      const mortable = ownedBy(T, i).filter((sq) => !canMortgage(T, i, sq));
      if (!mortable.length) break;
      const sq = mortable.sort((a, b) => mortValue(b) - mortValue(a))[0];
      mortgage(T, i, sq); log(`${p.name} hipoteca ${BOARD[sq].n}.`, 's', i, mortValue(sq));
    }
    if (p.cash > cash0) say(p, `${p.name} junta plata para pagar`); // una sola frase aunque venda o hipoteque varias veces
  }

  // ---------- timeouts (humano que no juega) y bots ----------
  function autoStep() {
    const p = cur();
    if (!p || T.phase !== 'playing') return;
    p.tmo++;
    if (p.tmo >= MAX_TIMEOUTS && !p.bot) { p.auto = true; log(`${p.name} no responde: un bot juega por él.`, 'i', T.cur); }
    switch (T.tp) {
      case 'roll': return doRoll();
      case 'buy': log(`${p.name} no compra ${BOARD[p.pos].n}.`, 'i', T.cur); return afterLand();
      case 'post': return endTurn();
      case 'debt': autoLiquidate(T.cur, T.debt.amt); checkDebt(); if (T.tp === 'debt') goBankrupt(T.cur, T.debt.to); return;
    }
  }
  const hasGroupPart = (i, sq) => BOARD[sq].t === 'prop' && GSQ[BOARD[sq].g].some((x) => T.own[x] === i);
  function botManage(i) {
    const p = T.players[i], reserve = 250;
    for (const sq of ownedBy(T, i).filter((s) => T.mort[s])) if (p.cash - unmortCost(sq) >= reserve && !unmortgage(T, i, sq)) { log(`${p.name} levanta la hipoteca de ${BOARD[sq].n}.`, 's', i); sayManage(p, 'unmortgage', sq); return true; }
    const cands = ownedBy(T, i).filter((sq) => BOARD[sq].t === 'prop' && p.cash - houseCost(sq) >= reserve).sort((a, b) => BOARD[b].p - BOARD[a].p);
    for (const sq of cands) if (!build(T, i, sq)) { log(`${p.name} construye en ${BOARD[sq].n}.`, 'k', i, -houseCost(sq)); sayManage(p, 'build', sq); return true; }
    return false;
  }
  // los bots negocian poco: de vez en cuando ofrecen plata por la propiedad que les falta para completar un barrio
  function botPropose(i) {
    const p = T.players[i];
    if (T.trades.some((t) => t.from === i)) return false;
    for (const g of Object.keys(GSQ)) {
      const sqs = GSQ[g], miss = sqs.filter((x) => T.own[x] !== i);
      if (miss.length !== 1 || T.own[miss[0]] < 0 || !T.players[T.own[miss[0]]].alive) continue;
      const price = Math.ceil(BOARD[miss[0]].p * 1.7 / 10) * 10;
      const t = { id: ++T.tid, from: i, to: T.own[miss[0]], give: { cash: price, props: [] }, get: { cash: 0, props: [miss[0]] } };
      if (p.cash - price < 250 || tradeCheck(T, t)) continue;
      T.trades.push(t);
      log(`${p.name} le propone un intercambio a ${T.players[t.to].name}.`, 'x', i);
      if (isBot(T.players[t.to])) tradeTimers.set(t.id, t0(() => botAnswer(t.id), BOT_MS * 2));
      return true;
    }
    return false;
  }
  function botStep() {
    const p = cur(), i = T.cur;
    if (!p || T.phase !== 'playing' || !isBot(p)) return;
    switch (T.tp) {
      case 'roll':
        if (p.jail) {
          if (p.jc.length) return useJailCard(i);
          if (p.cash >= 400) return payFine(i);
        }
        if (botManage(i) || (Math.random() < 0.33 && botPropose(i))) return touch();
        return doRoll();
      case 'buy': {
        const sq = p.pos, price = BOARD[sq].p;
        const want = p.cash - price >= 200 || (p.cash - price >= 40 && (hasGroupPart(i, sq) || BOARD[sq].t !== 'prop'));
        if (want) return buyHere(i);
        log(`${p.name} no compra ${BOARD[sq].n}.`, 'i', i); return afterLand();
      }
      case 'post':
        if (botManage(i)) return touch();
        return endTurn();
      case 'debt': autoLiquidate(i, T.debt.amt); checkDebt(); if (T.tp === 'debt') goBankrupt(i, T.debt.to); return;
    }
  }

  // ---------- acciones sobre uno mismo ----------
  function buyHere(i) {
    const p = T.players[i], sq = p.pos, s = BOARD[sq];
    if (p.cash < s.p) return 'No te alcanza el dinero';
    p.cash -= s.p; T.own[sq] = i;
    log(`${p.name} compra ${s.n} por $${s.p}.`, 'b', i, -s.p);
    say(p, `Compra ${s.n}`);
    afterLand(); return null;
  }
  function payFine(i) {
    const p = T.players[i];
    if (p.cash < JAIL_FEE) return 'No te alcanza para la fianza';
    p.cash -= JAIL_FEE; p.jail = false; p.jt = 0; touch();
    log(`${p.name} paga $${JAIL_FEE} y sale de la comisaría.`, 'j', i, -JAIL_FEE);
    say(p, fit(`${p.name} paga ${JAIL_FEE} y sale`, `Paga ${JAIL_FEE} y sale`));
    return null;
  }
  function useJailCard(i) {
    const p = T.players[i], d = p.jc.shift();
    T.dk[d].push(JCARD[d]); p.jail = false; p.jt = 0; touch();
    log(`${p.name} usa su carta y sale de la comisaría.`, 'j', i);
    say(p, fit(`${p.name} usa su carta y sale`, 'Usa su carta y sale'));
    return null;
  }

  // ---------- intercambios ----------
  const tradeOf = (id) => T.trades.find((t) => t.id === id);
  function cancelTradeTimer(id) { clearTimeout(tradeTimers.get(id)); tradeTimers.delete(id); }
  function dropTrade(id) { cancelTradeTimer(id); T.trades = T.trades.filter((t) => t.id !== id); }
  function acceptTrade(t) {
    tradeExec(T, t);
    const A = T.players[t.from], B = T.players[t.to];
    log(`🤝 ${A.name} y ${B.name} cerraron un intercambio.`, 'x', t.to);
    say(B, fit(`${A.name} y ${B.name} cerraron un trato`, 'Trato cerrado'));
    dropTrade(t.id);
    for (const o of T.trades.slice()) if (tradeCheck(T, o)) dropTrade(o.id); // las ofertas que quedaron inválidas
    checkDebt();
  }
  function botAnswer(id) {
    tradeTimers.delete(id);
    const t = tradeOf(id);
    if (!t || T.phase !== 'playing') return;
    const b = T.players[t.to];
    if (!isBot(b)) return; // el humano volvió a jugar: contesta él
    if (!STABLE.includes(T.tp)) { tradeTimers.set(id, t0(() => botAnswer(id), BOT_MS * 2)); return; }
    if (tradeCheck(T, t)) dropTrade(id);
    else {
      const val = (i, sq, gain) => { // valor de una propiedad para i; completar un barrio la vuelve mucho más valiosa
        const s = BOARD[sq]; let v = s.p;
        if (s.t === 'prop') { const have = GSQ[s.g].filter((x) => T.own[x] === i).length; v *= gain ? (have + 1 === GSQ[s.g].length ? 2 : have ? 1.3 : 1) : (have === GSQ[s.g].length ? 3 : 1); }
        return v;
      };
      const recv = t.give.cash + t.give.props.reduce((a, sq) => a + val(t.to, sq, true), 0);
      const lose = t.get.cash + t.get.props.reduce((a, sq) => a + val(t.to, sq, false) * (ownsAfter(t.from, t.give.props, sq) ? 1.4 : 1), 0);
      if (recv >= lose * 1.15 && b.cash + t.give.cash - t.get.cash >= 50) acceptTrade(t);
      else { log(`${b.name} rechazó la oferta de ${T.players[t.from].name}.`, 'x', t.to); dropTrade(id); }
    }
    settle();
  }
  // ¿el que recibe (A) completaría el barrio de sq con las propiedades que se lleva?
  const ownsAfter = (A, props, sq) => BOARD[sq].t === 'prop' && GSQ[BOARD[sq].g].every((x) => T.own[x] === A || props.includes(x) || x === sq);

  // ---------- acciones ----------
  const sanitizeSide = (s) => ({ cash: Math.trunc(+(s && s.cash) || 0), props: Array.isArray(s && s.props) ? s.props.map((x) => Math.trunc(+x)) : [] });
  function act(id, m) {
    let r;
    try { r = actInner(id, m || {}); } catch (e) { console.error('vida:', e); r = 'Error interno'; }
    if (!r) { const i = idxOf(id); if (T.phase === 'playing' && i === T.cur) { touch(); if (!['resume'].includes(m.a)) { const p = cur(); if (p && !p.auto) p.tmo = 0; } } checkDebt(); }
    settle();
    return r;
  }
  function actInner(id, m) {
    const u = user(id);
    if (!u) return 'Sesión inválida';
    const i = idxOf(id), me = T.players[i], isHost = id === T.hostId;
    switch (m.a) {
      case 'join': {
        if (me) return null;
        if (T.phase !== 'lobby') return 'Partida en curso';
        if (T.players.length >= MAX_PLAYERS) return 'La mesa está llena (máx ' + MAX_PLAYERS + ')';
        const used = new Set(T.players.map((p) => p.col));
        T.players.push(newPlayer(id, u.name, false, range(MAX_PLAYERS).find((c) => !used.has(c)), T.cash0));
        if (!T.hostId) T.hostId = id;
        return null;
      }
      case 'leave': {
        if (!me) return null;
        if (T.phase === 'playing') return 'Partida en curso';
        T.players.splice(i, 1);
        if (T.hostId === id) { const h = T.players.find((p) => !p.bot); T.hostId = h ? h.id : null; }
        if (!T.players.some((p) => !p.bot)) { T = blank(); }
        return null;
      }
      case 'bet': {
        const b = Math.trunc(+m.amount);
        if (!isHost || T.phase !== 'lobby') return 'Solo el host en el lobby';
        if (!Number.isFinite(b) || b < 0 || b > 100000) return 'Apuesta inválida';
        T.bet = b; return null;
      }
      case 'cash': {
        if (!isHost || T.phase !== 'lobby') return 'Solo el host en el lobby';
        if (!CASH_OPTS.includes(+m.n)) return 'Monto inicial inválido';
        T.cash0 = +m.n; return null;
      }
      case 'limit': {
        const n = Math.trunc(+m.n);
        if (!isHost || T.phase !== 'lobby') return 'Solo el host en el lobby';
        if (!Number.isFinite(n) || n < 0 || n > 500) return 'Límite inválido';
        T.limit = n; return null;
      }
      case 'addbot': {
        if (!isHost || T.phase !== 'lobby') return 'Solo el host en el lobby';
        if (T.players.length >= MAX_PLAYERS) return 'La mesa está llena (máx ' + MAX_PLAYERS + ')';
        const used = new Set(T.players.map((p) => p.col)), names = new Set(T.players.map((p) => p.name));
        const name = BOT_NAMES.find((n) => !names.has(n)) || 'Bot' + T.players.length;
        T.players.push(newPlayer('bot:' + crypto.randomBytes(4).toString('hex'), name, true, range(MAX_PLAYERS).find((c) => !used.has(c)), T.cash0));
        return null;
      }
      case 'rmbot': {
        if (!isHost || T.phase !== 'lobby') return 'Solo el host en el lobby';
        const k = Math.trunc(+m.idx);
        if (!T.players[k] || !T.players[k].bot) return 'No hay un bot ahí';
        T.players.splice(k, 1); return null;
      }
      case 'start': {
        if (!isHost || T.phase !== 'lobby') return 'Solo el host en el lobby';
        if (T.players.length < 2) return 'Se necesitan al menos 2 jugadores (podés sumar bots)';
        const humans = T.players.filter((p) => !p.bot);
        const poor = T.bet > 0 && humans.find((p) => user(p.id).balance < T.bet);
        if (poor) return `${poor.name} no tiene saldo para la apuesta (${T.bet} 🪙)`;
        if (T.bet > 0) {
          const paid = [];
          for (const p of humans) { if (!db.credit(user(p.id), -T.bet, 'La Vida: apuesta')) { for (const q of paid) db.credit(user(q.id), T.bet, 'La Vida: apuesta devuelta'); return 'No se pudo cobrar la apuesta'; } paid.push(p); }
          T.escrow = true;
        }
        startGame(); return null;
      }
      case 'reset': {
        if (!isHost || !me) return 'Solo el host';
        if (T.phase === 'lobby') return null;
        if (T.escrow) { for (const p of T.players.filter((p) => !p.bot)) db.credit(user(p.id), T.bet, 'La Vida: apuesta devuelta'); T.escrow = false; }
        const keep = T.players.filter((p) => p.bot || user(p.id)).map((p, k) => newPlayer(p.id, p.name, p.bot, p.col, T.cash0));
        const { bet, cash0, limit, hostId } = T;
        T = Object.assign(blank(), { bet, cash0, limit, hostId, players: keep });
        clearTimeout(timer); timer = null; armed = '';
        for (const k of [...tradeTimers.keys()]) cancelTradeTimer(k);
        return null;
      }
    }
    if (T.phase !== 'playing') return T.phase === 'over' ? 'La partida terminó' : 'La partida no empezó';
    if (!me || !me.alive) return 'No estás jugando';
    const mine = i === T.cur;
    if (m.a === 'resume') { me.auto = false; me.tmo = 0; return null; }
    const stable = STABLE.includes(T.tp);
    switch (m.a) {
      // --- acciones del turno ---
      case 'roll': case 'buy': case 'pass': case 'endturn': case 'jailpay': case 'jailcard': case 'surrender': {
        if (!mine) return 'No es tu turno';
        if (me.auto) return 'Un bot juega por vos: tocá “Volver a jugar”';
        switch (m.a) {
          case 'roll': if (T.tp !== 'roll') return 'No podés tirar ahora'; doRoll(); return null;
          case 'buy': if (T.tp !== 'buy') return 'No hay nada para comprar'; return buyHere(i);
          case 'pass': if (T.tp !== 'buy') return 'No hay nada para rechazar'; log(`${me.name} no compra ${BOARD[me.pos].n}.`, 'i', i); afterLand(); return null;
          case 'endturn': if (T.tp !== 'post') return 'Todavía no podés terminar el turno'; endTurn(); return null;
          case 'jailpay': if (T.tp !== 'roll' || !me.jail) return 'No estás preso'; return payFine(i);
          case 'jailcard': if (T.tp !== 'roll' || !me.jail) return 'No estás preso'; if (!me.jc.length) return 'No tenés carta'; return useJailCard(i);
          default:
            if (!['roll', 'buy', 'post', 'debt'].includes(T.tp)) return 'Esperá a que termine la jugada';
            goBankrupt(i, T.tp === 'debt' ? T.debt.to : -1); return null;
        }
      }
      // --- gestión de propiedades ---
      case 'build': case 'sell': case 'mortgage': case 'unmortgage': {
        if (!stable) return 'Esperá a que termine la jugada';
        const sq = Math.trunc(+m.sq);
        if (!Number.isInteger(sq) || sq < 0 || sq > 39) return 'Casillero inválido';
        const fn = { build, sell, mortgage, unmortgage }[m.a];
        const cash = me.cash, err = fn(T, i, sq);
        if (err) return err;
        const d = me.cash - cash;
        log(`${me.name} ${{ build: 'construye en', sell: 'vende una construcción en', mortgage: 'hipoteca', unmortgage: 'levanta la hipoteca de' }[m.a]} ${BOARD[sq].n}.`, 'k', i, d);
        sayManage(me, m.a, sq);
        return null;
      }
      // --- intercambios ---
      case 'trade': {
        if (!stable) return 'Esperá a que termine la jugada';
        const to = Math.trunc(+m.to);
        if (!T.players[to] || to === i) return 'Jugador inválido';
        const t = { id: ++T.tid, from: i, to, give: sanitizeSide(m.give), get: sanitizeSide(m.get) };
        const err = tradeCheck(T, t);
        if (err) return err;
        for (const o of T.trades.filter((o) => o.from === i)) dropTrade(o.id); // una oferta por jugador
        T.trades.push(t);
        log(`${me.name} le propone un intercambio a ${T.players[to].name}.`, 'x', i);
        if (isBot(T.players[to])) tradeTimers.set(t.id, t0(() => botAnswer(t.id), BOT_MS * 2));
        return null;
      }
      case 'tcancel': case 'treject': case 'taccept': {
        const t = tradeOf(Math.trunc(+m.tid));
        if (!t) return 'Esa oferta ya no existe';
        if (m.a === 'tcancel') { if (t.from !== i) return 'No es tu oferta'; dropTrade(t.id); return null; }
        if (t.to !== i) return 'Esa oferta no es para vos';
        if (m.a === 'treject') { log(`${me.name} rechazó la oferta de ${T.players[t.from].name}.`, 'x', i); dropTrade(t.id); return null; }
        if (!stable) return 'Esperá a que termine la jugada';
        const err = tradeCheck(T, t);
        if (err) { dropTrade(t.id); return err; }
        acceptTrade(t); return null;
      }
    }
    return 'Acción desconocida';
  }

  // ---------- vista ----------
  function view(id) {
    const u = user(id), me = idxOf(id), playing = T.phase === 'playing';
    const v = {
      phase: T.phase, host: id === T.hostId, joined: me >= 0, you: me, balance: u ? u.balance : 0,
      bet: T.bet, cash0: T.cash0, limit: T.limit, round: T.round, max: MAX_PLAYERS, pot: T.bet * T.players.length,
      players: T.players.map((p, k) => ({
        name: p.name, bot: p.bot, auto: p.auto, col: p.col, cash: p.cash, pos: p.pos, jail: p.jail, jt: p.jt, jc: p.jc.length, alive: p.alive,
        net: playing || T.phase === 'over' ? netWorth(T, k) : p.cash, n: ownedBy(T, k).length, host: p.id === T.hostId,
        online: p.bot || !!(clients.get(p.id) && clients.get(p.id).size),
      })),
      own: T.own, lvl: T.lvl, mort: T.mort,
      cur: T.cur, tp: T.tp, dice: T.dice, rid: T.rid, again: T.again,
      card: T.card ? { deck: T.card.deck, t: CARDS[T.card.deck][T.card.id].t } : null,
      debt: T.debt ? { to: T.debt.to, amt: T.debt.amt, why: T.debt.why } : null,
      left: T.dl ? Math.max(0, T.dl - Date.now()) : null, durMs: TURN_MS,
      log: T.log.slice(-40), seq: T.seq, final: T.final, say: feed.list(),
      trades: T.trades.filter((t) => t.from === me || t.to === me).map((t) => ({ id: t.id, from: t.from, to: t.to, give: t.give, get: t.get })),
      can: null,
    };
    if (playing && me >= 0 && T.players[me].alive && STABLE.includes(T.tp)) v.can = perms(T, me);
    return v;
  }
  const boardData = () => ({ board: BOARD, groups: GROUPS, salary: SALARY, fee: JAIL_FEE, ms: { roll: ROLL_MS, step: STEP_MS, card: CARD_MS }, unmort: BOARD.map((s, k) => (OWNABLE(k) ? unmortCost(k) : 0)) });
  const state = (q, id) => (q && q.board ? boardData() : view(id));

  function send(res, data) { res.write(`data: ${JSON.stringify(data)}\n\n`); }
  function broadcast() { for (const [id, set] of clients) { if (!set.size) continue; const v = view(id); for (const res of set) send(res, v); } }
  function addClient(id, res) {
    if (!clients.has(id)) clients.set(id, new Set());
    clients.get(id).add(res);
    send(res, view(id));
    res.on('close', () => { const s = clients.get(id); if (s) s.delete(res); broadcast(); });
  }
  const ping = () => { for (const set of clients.values()) for (const r of set) r.write(': ping\n\n'); };

  // ---------- arranque ----------
  load();
  for (const t of T.trades) if (T.phase === 'playing' && isBot(T.players[t.to])) tradeTimers.set(t.id, t0(() => botAnswer(t.id), BOT_MS * 2));
  arm();
  return { act, view, state, broadcast, addClient, ping, has: (id) => idxOf(id) >= 0, T: () => T };
};

Object.assign(module.exports, {
  BOARD, GROUPS, GSQ, SUERTE, IMPREVISTO, CARDS, JCARD, SALARY, JAIL_FEE, JAIL, GOJAIL, START_CASH, MAX_LVL,
  newState, rent, ownsGroup, build, sell, mortgage, unmortgage, perms, netWorth, raisable, moveStep, moveBy, sendToJail,
  distTo, repairCost, drawCard, cardPlan, bankrupt, tradeCheck, tradeExec, ownedBy, houseCost, mortValue, unmortCost,
  canBuild, canSell, canMortgage, canUnmortgage,
});
