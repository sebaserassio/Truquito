// Utilidades compartidas por los tests (sin dependencias). No tiene tests propios.
const { spawn } = require('node:child_process');
const net = require('node:net');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// espera hasta que fn() devuelva algo verdadero (o falla con msg)
async function until(fn, msg = 'condición', ms = 8000) {
  const t0 = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - t0 > ms) throw new Error('Timeout esperando: ' + msg);
    await sleep(15);
  }
}

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
  });
}

let seq = 0;
const tmpFile = (tag) => path.join(os.tmpdir(), `truquito-${tag}-${process.pid}-${Date.now()}-${seq++}.json`);
function rmData(file) { for (const f of [file, file + '.bak', file + '.tmp']) try { fs.unlinkSync(f); } catch { /* no existía */ } }

// Levanta `node server.js` como proceso hijo con puerto y archivo de datos propios.
async function startServer(tag, env = {}) {
  const port = await freePort();
  const dataFile = env.DATA_FILE || tmpFile(tag); // si se pasa DATA_FILE, quien llama lo borra
  const child = spawn(process.execPath, [path.join(ROOT, 'server.js')], {
    env: { ...process.env, PORT: String(port), DATA_FILE: dataFile, START_BALANCE: '1000', BOT_SPEED: '0.02', ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let errOut = '';
  child.stderr.on('data', (d) => { errOut += d; });
  await new Promise((resolve, reject) => {
    child.once('exit', (c) => reject(new Error('el server salió (' + c + '): ' + errOut)));
    child.stdout.on('data', (d) => { if (String(d).includes('corriendo')) resolve(); });
  });
  child.removeAllListeners('exit');
  const base = `http://127.0.0.1:${port}`;
  const post = async (p, b) => { const r = await fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return { s: r.status, j: await r.json().catch(() => null) }; };
  const get = async (p) => { const r = await fetch(base + p); return { s: r.status, j: await r.json().catch(() => null) }; };
  const login = async (name, pin = '1234') => { const r = await post('/login', { name, pin }); if (r.s !== 200) throw new Error('login ' + name + ': ' + JSON.stringify(r.j)); return r.j.id; };
  const balance = async (id) => (await get('/me?id=' + id)).j.balance;
  const stop = () => new Promise((resolve) => {
    const limpiar = () => { if (!env.DATA_FILE) rmData(dataFile); resolve(); };
    if (child.exitCode !== null) return limpiar();
    child.once('exit', limpiar);
    child.kill('SIGTERM');
  });
  return { port, base, dataFile, child, post, get, login, balance, stop, errOut: () => errOut };
}

// Para probar módulos en el mismo proceso: fija el archivo de datos ANTES de hacer require de db.js.
// Devuelve el db ya cargado; los archivos temporales se borran al terminar el proceso.
function inProcessDb(tag, env = {}) {
  const dataFile = tmpFile(tag);
  Object.assign(process.env, { DATA_FILE: dataFile, START_BALANCE: '1000', ...env });
  const db = require('../db');
  process.on('exit', () => rmData(dataFile)); // se registra después del guardado de db.js
  return db;
}

// Reemplaza crypto.randomInt: devuelve los valores encolados (en orden) y, si no hay, uno aleatorio real.
function rigRandom() {
  const crypto = require('node:crypto');
  const real = crypto.randomInt;
  const queue = [], calls = [];
  crypto.randomInt = (...a) => { calls.push(a); return queue.length ? queue.shift() : real(...a); };
  return { queue, calls, restore() { crypto.randomInt = real; } };
}

// Valores que debe devolver randomInt para que un Fisher-Yates (for i=n-1..1: j=randomInt(i+1); swap(i,j))
// que parte de `start` termine dejando el arreglo igual a `target` (se comparan por keyFn).
function shuffleSeq(start, target, keyFn = String) {
  const arr = start.slice(), seq = [];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = arr.findIndex((c, k) => k <= i && keyFn(c) === keyFn(target[i]));
    seq.push(j);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return seq;
}

module.exports = { ROOT, sleep, until, freePort, tmpFile, rmData, startServer, inProcessDb, rigRandom, shuffleSeq };
