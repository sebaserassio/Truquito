// Nucleo: estado global, API, navegacion, sonido, login, inicio y admin.
let id = localStorage.getItem('truco_id') || '';
let me = null, screen = 'login', adm = null, joinTried = false, tick = 0;
const streams = {}; // nombre -> EventSource
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = (n) => Number(n).toLocaleString('es-AR');
const $ = (i) => document.getElementById(i);

// ---------- aviso no bloqueante ----------
let toastT = 0;
function toast(t) {
  const el = $('toast');
  el.textContent = t; el.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('show'), 2600);
}

// ---------- sonido (WebAudio, sin archivos) ----------
// Tres volúmenes (0 a 1) que guarda cada usuario: general (master), efectos y voces (+ chat de voz). `on` = silenciar todo.
const VOL0 = { master: 1, sfx: 1, voice: 1, chat: 1 };
const curve = (v) => v * v; // el oído es logarítmico: 50% del slider suena como "la mitad"
const Snd = {
  on: localStorage.getItem('snd') !== '0', ctx: null, nbuf: null, out: null, vol: (() => { try { return { ...VOL0, ...JSON.parse(localStorage.getItem('vol') || '{}') }; } catch (e) { return { ...VOL0 }; } })(),
  init() {
    if (!this.ctx) {
      try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
      this.master = this.ctx.createGain(); this.out = this.ctx.createGain(); // out = canal de efectos
      this.out.connect(this.master); this.master.connect(this.ctx.destination);
      this.apply();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  },
  apply() { if (!this.ctx) return; this.master.gain.value = this.on ? curve(this.vol.master) : 0; this.out.gain.value = curve(this.vol.sfx); },
  setVol(k, v) { this.vol[k] = Math.max(0, Math.min(1, v)); localStorage.setItem('vol', JSON.stringify(this.vol)); this.apply(); if (typeof Chat !== 'undefined') Chat.applyVol(); },
  get effective() { return this.on ? curve(this.vol.master) : 0; }, // para voces y chat, que no pasan por WebAudio
  tone(f, d = 0.1, type = 'sine', v = 0.08, at = 0, slide) {
    if (!this.on || !this.ctx || this.vol.sfx <= 0) return;
    const c = this.ctx, t = c.currentTime + at, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + d);
    g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(g); g.connect(this.out); o.start(t); o.stop(t + d + 0.02);
  },
  noise(d = 0.08, v = 0.1, f = 2000, at = 0, q = 1, sweep) {
    if (!this.on || !this.ctx || this.vol.sfx <= 0) return;
    const c = this.ctx;
    if (!this.nbuf) { this.nbuf = c.createBuffer(1, c.sampleRate, c.sampleRate); const a = this.nbuf.getChannelData(0); for (let i = 0; i < a.length; i++) a[i] = Math.random() * 2 - 1; }
    const s = c.createBufferSource(); s.buffer = this.nbuf; s.loop = true;
    const fl = c.createBiquadFilter(); fl.type = 'bandpass'; fl.Q.value = q;
    const t = c.currentTime + at; fl.frequency.setValueAtTime(f, t);
    if (sweep) fl.frequency.exponentialRampToValueAtTime(sweep, t + d);
    const g = c.createGain(); g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    s.connect(fl); fl.connect(g); g.connect(this.out); s.start(t); s.stop(t + d + 0.02);
  },
  chip() { this.noise(0.05, 0.25, 3800, 0, 2); this.tone(1900, 0.05, 'square', 0.025); this.tone(1300, 0.07, 'sine', 0.04, 0.02); },
  click() { this.tone(900, 0.03, 'triangle', 0.05); },
  card() { this.noise(0.09, 0.22, 1600, 0, 0.8, 4200); },
  tick(v = 0.05) { this.tone(2400 + Math.random() * 500, 0.02, 'triangle', v); this.noise(0.015, v * 2, 5000, 0, 3); },
  whoosh() { this.noise(1.6, 0.18, 300, 0, 0.7, 1400); },
  win() { [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.3, 'triangle', 0.09, i * 0.09)); this.tone(1568, 0.5, 'sine', 0.05, 0.4); },
  bigwin() { [523, 659, 784, 1047, 1319, 1568].forEach((f, i) => this.tone(f, 0.35, 'triangle', 0.1, i * 0.08)); this.tone(2093, 0.8, 'sine', 0.05, 0.5); },
  lose() { this.tone(260, 0.45, 'sawtooth', 0.04, 0, 120); },
  bell() { this.tone(880, 0.6, 'sine', 0.08); this.tone(1320, 0.5, 'sine', 0.04, 0.02); },
  vib(p) { if (this.on && this.vol.sfx > 0 && navigator.vibrate) try { navigator.vibrate(p); } catch (e) {} },
};
document.addEventListener('pointerdown', () => Snd.init());
function toggleSnd() { Snd.on = !Snd.on; localStorage.setItem('snd', Snd.on ? '1' : '0'); Snd.init(); Snd.apply(); if (typeof Chat !== 'undefined') Chat.applyVol(); render(); }
const ttl = (ic, t) => `<h1 class="ttl"><span class="em">${ic}</span> <span class="gold">${t}</span></h1>`;
const muteBtn = () => `<span class="tbtns">${screen !== 'home' && screen !== 'login' ? `<button class="mute" onclick="home()" title="Inicio">🏠</button>` : ''}<button class="mute" onclick="openManual()" title="Manual de reglas">📖</button>${typeof Chat !== 'undefined' ? Chat.btn() : ''}<button class="mute" onclick="openAudio()" title="Sonido y voces">${Snd.on && Snd.vol.master > 0 ? '🔊' : '🔇'}</button></span>`;
const hdr = (bal) => `<div class="hdr"><span class="pill">👤 ${esc(me ? me.name : '')}</span><span class="pill wal">🪙 ${fmt(bal)}</span>${muteBtn()}</div>`;

// ---------- 3D (three.js, copiado en /vendor) ----------
// Se baja solo cuando una pantalla lo necesita. Resuelve true si hay WebGL; false si no (cada juego dibuja entonces su versión 2D).
let _3d = null;
function need3d() {
  if (_3d) return _3d;
  const ok = () => { try { const c = document.createElement('canvas'); return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl'))); } catch (e) { return false; } };
  return (_3d = new Promise((res) => {
    if (!ok()) return res(false);
    if (window.THREE) return res(true);
    const s = document.createElement('script'); s.src = '/vendor/three.min.js';
    s.onload = () => res(!!window.THREE); s.onerror = () => { _3d = null; res(false); };
    document.head.appendChild(s);
  }));
}

// ---------- fichas ----------
const CHIPS = [10, 50, 100, 500, 1000];
const chipLbl = (v) => (v >= 1000 ? v / 1000 + 'K' : v);
const chipBtn = (v, sel, fn) => `<button class="chip v${v} ${sel ? 'sel' : ''}" onclick="${fn}">${chipLbl(v)}</button>`;
const miniChip = (amt) => { const v = [1000, 500, 100, 50, 10].find((x) => amt >= x) || 10; return `<div class="chip mini v${v}">${amt >= 10000 ? Math.round(amt / 1000) + 'K' : amt >= 1000 ? (amt / 1000).toFixed(amt % 1000 ? 1 : 0) + 'K' : amt}</div>`; };

// festejo: confeti real (canvas-confetti, copiado en /vendor). n grande = premio grande.
function celebrate(n = 20) {
  if (typeof window.confetti !== 'function') return;
  const colors = ['#f0cf6b', '#e8b93a', '#fff3c2', '#5ed17d', '#e0243a'];
  window.confetti({ particleCount: Math.min(160, n * 4), spread: 75, startVelocity: 42, origin: { y: 0.45 }, colors, disableForReducedMotion: true });
  if (n >= 30) {
    setTimeout(() => window.confetti({ particleCount: 70, angle: 60, spread: 65, origin: { x: 0, y: 0.7 }, colors }), 250);
    setTimeout(() => window.confetti({ particleCount: 70, angle: 120, spread: 65, origin: { x: 1, y: 0.7 }, colors }), 400);
  }
}

// ---------- API ----------
async function api(path, body) {
  try {
    const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, ...body }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      if (r.status === 401 && id) { logout(); return null; }
      toast(j.error || 'Error'); return null;
    }
    return j;
  } catch (e) { toast('Sin conexión con el host'); return null; }
}
const act = (a, extra = {}) => api('/act', { a, ...extra });

// ---------- navegacion ----------
function closeStreams() { for (const k of Object.keys(streams)) { streams[k].close(); delete streams[k]; } }
function openStream(name, url, onmsg, named = {}) {
  closeStreams();
  const es = new EventSource(url);
  es.onmessage = (e) => onmsg(JSON.parse(e.data));
  for (const [ev, fn] of Object.entries(named)) es.addEventListener(ev, (e) => fn(JSON.parse(e.data)));
  streams[name] = es;
}
function go(s) { closeStreams(); Voice.stop(); screen = s; render(); }
async function refreshMe() {
  try {
    const r = await fetch('/me?id=' + id, { cache: 'no-store' });
    if (r.status === 401) { logout(); return false; }
    me = await r.json(); return true;
  } catch (e) { return false; }
}
function logout() { if (typeof Chat !== 'undefined') Chat.leave(); closeStreams(); id = ''; me = null; localStorage.removeItem('truco_id'); go('login'); }
async function home() { if (screen === 'rl') await api('/rl/act', { a: 'leave' }); await refreshMe(); go('home'); }

const SCREENS = {}; // nombre -> render(app)
const POLLS = {};   // nombre -> poll de respaldo (cuando SSE no llega)
function render() {
  const app = $('app');
  if (screen === 'login') return renderLogin(app);
  if (screen === 'home') return renderHome(app);
  if (screen === 'admin') return renderAdmin(app);
  if (SCREENS[screen]) return SCREENS[screen](app);
}

// ---------- login ----------
function renderLogin(app) {
  app.innerHTML = `<div class="lobby"><h1 class="gold">♠ Truquito ♥</h1>
  <div class="box" style="text-align:center">Entrá con tu usuario y un PIN.<br><small style="opacity:.7">Si el usuario no existe, se crea con saldo inicial.</small></div>
  <input id="u" placeholder="Usuario" maxlength="12" autocomplete="username" value="${esc(localStorage.getItem('truco_name') || '')}">
  <input id="p" placeholder="PIN" type="password" maxlength="12" autocomplete="current-password" onkeydown="if(event.key==='Enter')doLogin()">
  <button onclick="doLogin()">Entrar</button></div>`;
}
async function doLogin() {
  const name = $('u').value, pin = $('p').value;
  try {
    const r = await fetch('/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, pin }) });
    const j = await r.json();
    if (!r.ok) return toast(j.error || 'Error');
    id = j.id; localStorage.setItem('truco_id', id); localStorage.setItem('truco_name', name.trim());
    if (j.created) toast('¡Cuenta creada! Ya tenés saldo para jugar.');
    boot();
  } catch (e) { toast('Sin conexión con el host'); }
}

// ---------- inicio ----------
const GAMES = [
  { k: 'truco', cls: 'truco', ic: '🃏', t: 'Truco', d: '1v1, 2v2 o 3v3 · con apuesta y bots', go: 'enterTruco()' },
  { k: 'bj', cls: 'bj', ic: '<svg class="ic-svg" viewBox="84 134 72 78"><path d="M120 138 C146 160 156 170 140 186 C132 193 124 190 122 184 C123 196 126 202 132 208 H108 C114 202 117 196 118 184 C116 190 108 193 100 186 C84 170 94 160 120 138 Z" fill="#f0cf6b" stroke="#8a6a14" stroke-width="3"/></svg>', t: 'Blackjack', d: 'Contra la banca · hasta 8 jugadores', go: 'enterBj()' },
  { k: 'rl', cls: 'rl', ic: '<span class="ic-wheel"></span>', t: 'Ruleta', d: 'Europea · mesa compartida', go: 'enterRl()' },
  { k: 'dr', cls: 'dr', ic: '✏️', t: 'Dibuja y adivina', d: 'Uno dibuja, el resto adivina', go: 'enterDr()' },
];
// Registro de juegos plugin (public/js/games/<k>.js llama a esto). screen(app) dibuja; poll() es el respaldo sin SSE.
function registerGame(g) {
  GAMES.push({ k: g.k, cls: g.cls || g.k, ic: g.ic, t: g.t, d: g.d, go: g.go });
  if (g.manual) MANUAL[g.k] = g.manual;
  SCREENS[g.k] = g.screen;
  if (g.poll) POLLS[g.k] = g.poll;
}

function renderHome(app) {
  if (!me) return;
  app.innerHTML = `${hdr(me.balance)}<div class="split home"><div class="sa">
    <h1 class="gold brand o1">♠ Truquito ♥</h1>
    <div class="box wallet o2"><span>Hola <b>${esc(me.name)}</b></span><div class="balbig">🪙 ${fmt(me.balance)}</div></div>
    <div class="box rank o5"><b class="serif">🏆 Ranking</b>${me.ranking.map((u, i) => `<div><span>${i + 1}. ${esc(u.name)}</span><span>🪙 ${fmt(u.balance)}</span></div>`).join('')}</div></div>
    <div class="sb"><div class="tiles o3">${GAMES.map((g) => `<button class="tile ${g.cls}" onclick="${g.go}"><span class="ic">${g.ic}</span><span><b>${g.t}${me.in === g.k ? ' · en juego' : ''}</b><small>${g.d}</small></span></button>`).join('')}</div>
    <div class="btns o4"><button class="wa" onclick="openInvite()">📲 Invitar amigos</button>${me.admin ? `<button class="sec" onclick="openAdmin()">⚙️ Panel admin</button>` : ''}<button class="sec" onclick="logout()">Cerrar sesión</button></div></div></div>`;
}

// ---------- admin ----------
async function openAdmin() {
  const r = await fetch('/admin/users?id=' + id, { cache: 'no-store' });
  if (!r.ok) return toast('Solo admin');
  adm = await r.json(); screen = 'admin'; render();
}
function renderAdmin(app) {
  if (!adm) return;
  const time = (t) => new Date(t).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
  app.innerHTML = hdr(me.balance) + `<div class="lobby">${ttl('⚙️', 'Panel admin')}
  ${adm.users.map((u, i) => `<div class="urow"><div class="l1"><b>${esc(u.name)}${u.admin ? ' ⭐' : ''}</b><span>🪙 ${fmt(u.balance)}</span></div>
    <div class="l2"><input id="amt${i}" type="number" inputmode="numeric" placeholder="monto">
    <button class="ok" onclick="admAct('add',${i},1)">＋</button><button class="no" onclick="admAct('add',${i},-1)">−</button><button class="sec" onclick="admAct('set',${i})">=</button></div>
    <div class="l2" style="margin-top:6px"><button class="sec sm" onclick="admPin(${i})">🔑 PIN</button><button class="sec sm" onclick="admAdmin(${i})">${u.admin ? 'Quitar admin' : 'Hacer admin'}</button></div></div>`).join('')}
  <button class="no" style="width:100%" onclick="admShutdown()">🔌 Terminar la juntada (apagar el servidor)</button>
  <a href="/admin/backup?id=${id}" download><button class="sec" style="width:100%">⬇️ Descargar backup (data.json)</button></a>
  <div class="box led"><b>Últimos movimientos</b><br>${adm.ledger.map((l) => `${time(l.t)} · ${esc(l.u)} · ${l.d > 0 ? '+' : ''}${l.d} → ${fmt(l.b)} · ${esc(l.w)}`).join('<br>') || '—'}</div>
  <button class="sec" onclick="home()">Volver</button></div>`;
}
async function admAct(a, i, sign = 1) {
  const v = $('amt' + i).value;
  if (v === '') return toast('Ingresá un monto');
  const j = await api('/admin/act', { a, user: adm.users[i].name, amount: Math.abs(+v) * (a === 'add' ? sign : 1) });
  if (j) { adm = j; render(); }
}
async function admShutdown() {
  if (!confirm('¿Terminar la juntada? Se apaga el servidor y nadie puede seguir jugando hasta que lo vuelvas a prender (los saldos quedan guardados).')) return;
  const j = await api('/admin/shutdown', {});
  if (!j) return;
  closeStreams(); screen = 'off';
  $('app').innerHTML = '<div class="lobby"><div style="font-size:54px">🔌</div><h1 class="gold">Servidor apagado</h1><div class="box" style="text-align:center">Listo, terminó la juntada. Los saldos quedaron guardados.<br>Para volver a jugar, prendelo con el ícono de Truquito.</div></div>';
}
async function admPin(i) { const pin = prompt('Nuevo PIN para ' + adm.users[i].name); if (!pin) return; const j = await api('/admin/act', { a: 'pin', user: adm.users[i].name, pin }); if (j) { toast('PIN cambiado'); adm = j; render(); } }
async function admAdmin(i) { const u = adm.users[i]; const j = await api('/admin/act', { a: 'admin', user: u.name, value: !u.admin }); if (j) { adm = j; render(); } }
