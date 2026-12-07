// Truquito - servidor LAN. Sin dependencias: `node server.js`
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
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
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.mp3': 'audio/mpeg' };

const PORT = process.env.PORT || 3000;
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
  if (req.method === 'GET' && (u.pathname === '/' || /^\/(js|css|img|vendor|audio)\//.test(u.pathname))) {
    const rel = u.pathname === '/' ? 'index.html' : decodeURIComponent(u.pathname).slice(1);
    const file = path.join(PUBLIC, rel);
    if (!file.startsWith(PUBLIC + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); return res.end('404'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': /^\/(img|vendor|audio)\//.test(u.pathname) ? 'public, max-age=604800' : 'no-cache' });
    return res.end(fs.readFileSync(file));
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
    return json(res, 200, {
      name: acct.name, balance: acct.balance, admin: acct.admin,
      in: blackjack.has(id) ? 'bj' : roulette.has(id) ? 'rl' : drawing.has(id) ? 'dr' : (Object.keys(plugins).find((k) => plugins[k].has(id)) || null),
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
      blackjack.broadcast(); roulette.broadcast(); drawing.broadcast(); for (const g of Object.values(plugins)) g.broadcast();
      return json(res, 200, { users: db.list(), ledger: db.ledger(40) });
    }
  }
  res.writeHead(404); res.end('404');
});

setInterval(() => { blackjack.ping(); roulette.ping(); drawing.ping(); for (const g of Object.values(plugins)) g.ping(); }, 15000).unref();

// solo escucha si se ejecuta `node server.js` (los tests hacen require del server sin levantarlo)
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

module.exports = { server, db };
