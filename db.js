// Persistencia simple: un solo archivo JSON (data.json). Sin dependencias, sin servidor de DB.
// Usuarios + saldo ficticio + libro de movimientos.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const FILE = process.env.DATA_FILE || path.join(__dirname, 'data.json');
const START = process.env.START_BALANCE ? +process.env.START_BALANCE : 1000;

let data = { users: {}, ledger: [] };
function tryLoad(f) { return JSON.parse(fs.readFileSync(f, 'utf8')); }
try {
  data = tryLoad(FILE);
  fs.copyFileSync(FILE, FILE + '.bak'); // copia de seguridad del arranque anterior
} catch (e) {
  if (e.code !== 'ENOENT') {
    console.error('data.json ilegible (' + e.message + '), pruebo con data.json.bak');
    try { data = tryLoad(FILE + '.bak'); } catch { console.error('Sin backup valido: arranco vacio'); }
  }
}
data.users = Object.assign(Object.create(null), data.users); // sin prototipo: 'constructor' o '__proto__' no son usuarios
data.ledger = data.ledger || [];

const byToken = new Map(Object.values(data.users).map((u) => [u.token, u]));

let pending = null, dirty = false;
function saveNow() {
  clearTimeout(pending);
  pending = null;
  if (!dirty) return;
  dirty = false;
  try {
    fs.writeFileSync(FILE + '.tmp', JSON.stringify(data));
    fs.renameSync(FILE + '.tmp', FILE); // escritura atomica: nunca queda a medias
  } catch (e) { console.error('No pude guardar data.json:', e.message); }
}
const save = () => { dirty = true; if (!pending) pending = setTimeout(saveNow, 200); };
process.on('exit', saveNow);
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { saveNow(); process.exit(0); });

const byId = (token) => byToken.get(token) || null;
const find = (name) => data.users[String(name || '').trim().toLowerCase()] || null;

function credit(u, amount, why) {
  amount = Math.trunc(amount);
  if (!u || !Number.isFinite(amount)) return false;
  if (u.balance + amount < 0) return false;
  if (amount === 0) return true;
  u.balance += amount;
  data.ledger.push({ t: Date.now(), u: u.name, d: amount, b: u.balance, w: why });
  if (data.ledger.length > 2000) data.ledger.splice(0, data.ledger.length - 2000);
  save();
  return true;
}

function login(name, pin) {
  name = String(name || '').trim().replace(/\s+/g, ' ');
  pin = String(pin || '').trim();
  if (name.length < 2 || name.length > 12) return { error: 'Usuario: de 2 a 12 caracteres' };
  if (pin.length < 3 || pin.length > 12) return { error: 'PIN: de 3 a 12 caracteres' };
  let u = data.users[name.toLowerCase()];
  if (u) return u.pin === pin ? { user: u } : { error: 'PIN incorrecto' };
  u = {
    name, pin, token: crypto.randomBytes(12).toString('hex'), balance: 0,
    admin: Object.keys(data.users).length === 0, // el primero en registrarse es admin
    created: Date.now(),
  };
  data.users[name.toLowerCase()] = u;
  byToken.set(u.token, u);
  credit(u, START, 'Saldo inicial');
  save();
  return { user: u, created: true };
}

const list = () => Object.values(data.users).map((u) => ({ name: u.name, balance: u.balance, admin: u.admin })).sort((a, b) => b.balance - a.balance);
const ledger = (n = 40) => data.ledger.slice(-n).reverse();
const raw = () => JSON.stringify(data, null, 1);

module.exports = { byId, find, credit, login, list, ledger, raw, save, START };
