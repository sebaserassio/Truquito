// Nucleo: estado global, API, navegacion, sonido, login, inicio y admin.
let id = localStorage.getItem('truco_id') || '';
let me = null, screen = 'login', adm = null, joinTried = false, tick = 0;
const streams = {}; // nombre -> EventSource
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = (n) => Number(n).toLocaleString('es-AR');
const $ = (i) => document.getElementById(i);

// ---------- aviso no bloqueante ----------
// toast(texto, tipo?): tipo 'ok' | 'err' | (vacio = info). Un solo aviso a la vez; el nuevo reemplaza al anterior.
let toastT = 0;
const TOAST_IC = { ok: '✓', err: '!', '': '✦' };
function toast(t, kind = '') {
  const el = $('toast');
  el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite');
  el.className = ''; void el.offsetWidth; // reinicia la animacion si ya habia uno
  el.innerHTML = `<i class="ti ${kind}">${TOAST_IC[kind] || TOAST_IC['']}</i><span>${esc(t)}</span>`;
  el.className = 'show ' + kind;
  clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('show'), 2800);
}
const reduceMotion = () => window.matchMedia && matchMedia('(prefers-reduced-motion:reduce)').matches;
// numero que "corre" hasta su valor nuevo (saldo, puntos). Guarda el valor mostrado en data-v.
function animNum(el, to, ms = 800) {
  if (!el) return;
  const from = +el.dataset.v || 0; el.dataset.v = to; cancelAnimationFrame(el._r);
  if (from === to || reduceMotion() || document.hidden) { el.textContent = fmt(to); return; }
  const t0 = performance.now();
  const step = (t) => { const k = Math.min(1, (t - t0) / ms); el.textContent = fmt(Math.round(from + (to - from) * (1 - Math.pow(1 - k, 3)))); if (k < 1) el._r = requestAnimationFrame(step); };
  el._r = requestAnimationFrame(step);
}
// avatar: circulo con la inicial y un color propio de cada nombre (siempre el mismo)
const AV_HUES = [4, 24, 42, 78, 142, 168, 192, 214, 252, 280, 312, 338];
const avHue = (name) => { let h = 0; for (const c of String(name)) h = (h * 31 + c.codePointAt(0)) >>> 0; return AV_HUES[h % AV_HUES.length]; };
const avatar = (name, cls = '') => `<span class="av ${cls}" style="--h:${avHue(name)}">${esc([...String(name).trim()][0] || '?').toUpperCase()}</span>`;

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
const hdr = (bal) => `<div class="hdr"><span class="pill"><i class="pi">👤</i><span class="pnm2">${esc(me ? me.name : '')}</span></span><span class="pill wal">🪙 ${fmt(bal)}</span>${muteBtn()}</div>`;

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
      toast(j.error || 'Error', 'err'); return null;
    }
    return j;
  } catch (e) { toast('Sin conexión con el host', 'err'); return null; }
}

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
let shown = '';     // pantalla que se dibujó la última vez (para la transición entre pantallas)
function render() {
  const app = $('app');
  if (screen !== shown) { // cambio de pantalla: entra con un fundido corto (la animación corre sola y no frena nada)
    shown = screen; document.body.dataset.scr = screen; window.scrollTo(0, 0); app.dataset.home = ''; app.dataset.login = ''; clearTimeout(fxT); if (screen === 'login' || screen === 'home') homeFx();
    if (!reduceMotion()) { app.classList.remove('xin'); void app.offsetWidth; app.classList.add('xin'); }
  }
  if (screen === 'login') return renderLogin(app);
  if (screen === 'home') return renderHome(app);
  if (screen === 'admin') return renderAdmin(app);
  if (SCREENS[screen]) return SCREENS[screen](app);
}
// fondo vivo (login e inicio): palos flotando + destellos, todo con transform/opacity; se pausa con la pestaña oculta
function ambient() {
  if (document.getElementById('ambient')) return;
  const el = document.createElement('div'); el.id = 'ambient'; el.setAttribute('aria-hidden', 'true');
  const S = ['♠', '♥', '♦', '♣'], rnd = (a, b) => a + Math.random() * (b - a);
  let h = '<b class="glow g1"></b><b class="glow g2"></b>';
  for (let i = 0; i < 12; i++) h += `<i class="fs ${i % 4 === 1 || i % 4 === 2 ? 'r' : ''}" style="left:${rnd(2, 96).toFixed(1)}%;--s:${rnd(22, 54).toFixed(0)}px;--d:${rnd(22, 40).toFixed(1)}s;--dl:${(-rnd(0, 36)).toFixed(1)}s;--dx:${rnd(-40, 40).toFixed(0)}px;--rot:${rnd(-40, 40).toFixed(0)}deg">${S[i % 4]}</i>`;
  for (let i = 0; i < 10; i++) h += `<u class="sp" style="left:${rnd(4, 96).toFixed(1)}%;top:${rnd(4, 92).toFixed(1)}%;--d:${rnd(3, 6).toFixed(1)}s;--dl:${(-rnd(0, 6)).toFixed(1)}s;--s:${rnd(6, 13).toFixed(0)}px"></u>`;
  el.innerHTML = h; document.body.prepend(el);
}
ambient();
// brillos esporádicos (el logo y UNA tarjeta por vez): animaciones de una sola vez, sin nada infinito que mantenga ocupado al navegador
let fxT = 0;
function homeFx() {
  clearTimeout(fxT);
  const step = (n) => {
    if (document.hidden || (screen !== 'home' && screen !== 'login')) return; // se reanuda sola al volver (visibilitychange / render)
    if (!reduceMotion()) {
      const b = document.querySelector('.logo .brand');
      if (b && n % 4 === 0) { b.classList.remove('sweep'); void b.offsetWidth; b.classList.add('sweep'); }
      const t = document.querySelectorAll('#tiles .tile');
      if (t.length) { const e = t[n % t.length]; e.classList.remove('shine'); void e.offsetWidth; e.classList.add('shine'); }
    }
    fxT = setTimeout(() => step(n + 1), 2200);
  };
  fxT = setTimeout(() => step(0), 900);
}
document.addEventListener('visibilitychange', () => { document.body.classList.toggle('hid', document.hidden); if (!document.hidden) homeFx(); });

// ---------- login ----------
const brandHtml = (sub) => `<div class="logo"><div class="suits" aria-hidden="true"><span>♠</span><span class="r">♥</span><span class="r">♦</span><span>♣</span></div><h1 class="brand gold" data-t="Truquito">Truquito</h1><div class="tag">${sub}</div></div>`;
function renderLogin(app) {
  if ($('u') && app.dataset.login) return; // ya está dibujado: no pisar lo que se está escribiendo
  app.dataset.login = '1';
  app.innerHTML = `<div class="lobby login">${brandHtml('Casino entre amigos')}
  <div class="box card">
    <div class="lead">Entrá con tu usuario y un PIN</div>
    <label class="fld"><span>Usuario</span><input id="u" placeholder="Tu nombre" maxlength="12" autocomplete="username" value="${esc(localStorage.getItem('truco_name') || '')}"></label>
    <label class="fld"><span>PIN</span><input id="p" placeholder="• • • •" type="password" maxlength="12" autocomplete="current-password" onkeydown="if(event.key==='Enter')doLogin()"></label>
    <button class="big" onclick="doLogin()">Entrar</button>
    <small class="fine">Si el usuario no existe, se crea con saldo inicial.</small>
  </div>
  <div class="perks"><span>♠ Truco</span><span>♥ Blackjack</span><span>♦ Ruleta</span><span>♣ Póker y más</span></div>
  <div class="fine2">🪙 Dinero 100% ficticio · solo para divertirse</div></div>`;
}
async function doLogin() {
  const name = $('u').value, pin = $('p').value;
  try {
    const r = await fetch('/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, pin }) });
    const j = await r.json();
    if (!r.ok) return toast(j.error || 'Error', 'err');
    id = j.id; localStorage.setItem('truco_id', id); localStorage.setItem('truco_name', name.trim());
    if (j.created) toast('¡Cuenta creada! Ya tenés saldo para jugar.', 'ok');
    $('app').dataset.login = '';
    boot();
  } catch (e) { toast('Sin conexión con el host', 'err'); }
}

// ---------- inicio ----------
const GAMES = [
  { k: 'bj', cls: 'bj', ic: '<svg class="ic-svg" viewBox="84 134 72 78"><path d="M120 138 C146 160 156 170 140 186 C132 193 124 190 122 184 C123 196 126 202 132 208 H108 C114 202 117 196 118 184 C116 190 108 193 100 186 C84 170 94 160 120 138 Z" fill="#f0cf6b" stroke="#8a6a14" stroke-width="3"/></svg>', t: 'Blackjack', d: 'Contra la banca · hasta 8 jugadores', go: 'enterBj()' },
  { k: 'rl', cls: 'rl', ic: '<span class="ic-wheel"></span>', t: 'Ruleta', d: 'Americana (0 y 00) · mesa compartida', go: 'enterRl()' },
  { k: 'dr', cls: 'dr', ic: '✏️', t: 'Dibuja y adivina', d: 'Uno dibuja, el resto adivina', go: 'enterDr()' },
];
// Registro de juegos plugin (public/js/games/<k>.js llama a esto). screen(app) dibuja; poll() es el respaldo sin SSE.
// Orden fijo de los juegos en el inicio y en el manual (los plugins cargan por orden alfabético, no por importancia).
const GAME_ORDER = ['general', 'truco', 'bj', 'rl', 'dr', 'chinchon', 'poker', 'uno', 'vida'];
const gameOrder = (k) => { const i = GAME_ORDER.indexOf(k); return i < 0 ? 99 : i; };
function registerGame(g) {
  GAMES.push({ k: g.k, cls: g.cls || g.k, ic: g.ic, t: g.t, d: g.d, go: g.go });
  GAMES.sort((a, b) => gameOrder(a.k) - gameOrder(b.k)); // estable: los nuevos sin lugar quedan al final
  if (g.manual) MANUAL[g.k] = g.manual;
  SCREENS[g.k] = g.screen;
  if (g.poll) POLLS[g.k] = g.poll;
}

// Inicio: el esqueleto se arma una vez; los refrescos (cada 3 s) solo actualizan saldo, ranking y "en juego" para no cortar animaciones.
const rankHtml = (rk, fresh) => {
  const top = rk.slice(0, 3), rest = rk.slice(3), pos = [1, 0, 2].filter((i) => top[i]); // podio: 2º, 1º, 3º
  const pod = pos.map((i) => { const u = top[i]; return `<div class="pod p${i + 1}${u.name === me.name ? ' mine' : ''}" style="--i:${i}">${i === 0 ? '<span class="crown">👑</span>' : ''}${avatar(u.name)}<b class="pn">${esc(u.name)}</b><span class="pb">🪙 ${fmt(u.balance)}</span><span class="step"><em>${i + 1}</em></span></div>`; }).join('');
  return `<b class="serif rk-t">🏆 Ranking</b><div class="podium ${fresh ? 'fresh' : ''}">${pod}</div>${rest.map((u, i) => `<div class="rrow${u.name === me.name ? ' mine' : ''}"><span class="rn">${i + 4}</span>${avatar(u.name, 'sm')}<span class="rnm">${esc(u.name)}</span><span class="rbal">🪙 ${fmt(u.balance)}</span></div>`).join('')}`;
};
function renderHome(app) {
  if (!me) return;
  const sig = [me.name, me.admin, Snd.on && Snd.vol.master > 0, GAMES.length, typeof Chat !== 'undefined' && Chat.active].join('|');
  if (app.dataset.home === sig && $('balnum')) return homeUpdate();
  const fresh = !app.dataset.home;
  app.dataset.home = sig;
  app.innerHTML = `${hdr(me.balance)}<div class="split home ${fresh ? 'fresh' : ''}"><div class="sa">
    ${brandHtml('Casino entre amigos').replace('class="logo"', 'class="logo o1"')}
    <div class="box wallet o2">${avatar(me.name, 'lg')}<div class="wl"><small>Hola, <b>${esc(me.name)}</b></small><div class="balbig"><i class="coin"></i><span id="balnum" data-v="0">${fmt(0)}</span></div></div></div>
    <div class="box rank o5" id="rank">${rankHtml(me.ranking, fresh)}</div></div>
    <div class="sb"><div class="tiles o3" id="tiles">${GAMES.map((g, i) => `<button class="tile ${g.cls}" style="--i:${i}" onclick="${g.go}"><span class="tbg"></span><span class="ic">${g.ic}</span><span class="tt"><b>${g.t}</b><small>${g.d}</small></span><em class="live">en juego</em></button>`).join('')}</div>
    <div class="btns o4"><button class="wa" onclick="openInvite()">📲 Invitar amigos</button>${me.admin ? `<button class="sec" onclick="openAdmin()">⚙️ Panel admin</button>` : ''}<button class="sec" onclick="logout()">Cerrar sesión</button></div></div></div>`;
  homeTilt($('tiles'));
  if (!fresh) $('balnum').dataset.v = me.balance;
  homeUpdate(fresh);
}
function homeUpdate(first) {
  animNum($('balnum'), me.balance, first ? 1100 : 800);
  const w = document.querySelector('.hdr .pill.wal'); if (w) w.textContent = '🪙 ' + fmt(me.balance);
  const rk = $('rank'), key = me.ranking.map((u) => u.name + ':' + u.balance).join('|');
  if (rk && rk.dataset.k !== key) { rk.innerHTML = rankHtml(me.ranking, false); rk.dataset.k = key; }
  document.querySelectorAll('#tiles .tile').forEach((t, i) => t.classList.toggle('on', me.in === GAMES[i].k));
}
// inclinar la tarjeta (3D) hacia donde se toca o apunta el mouse; el brillo sigue al dedo. Solo cambia 4 variables CSS.
function homeTilt(box) {
  if (!box) return;
  const set = (t, e) => {
    const r = t.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    t.style.setProperty('--rx', ((0.5 - y) * 16).toFixed(1) + 'deg'); t.style.setProperty('--ry', ((x - 0.5) * 18).toFixed(1) + 'deg');
    t.style.setProperty('--mx', (x * 100).toFixed(0) + '%'); t.style.setProperty('--my', (y * 100).toFixed(0) + '%');
  };
  const off = (e) => { const t = e.target.closest && e.target.closest('.tile'); if (t) { t.classList.remove('tilt'); t.style.removeProperty('--rx'); t.style.removeProperty('--ry'); } };
  box.addEventListener('pointerdown', (e) => { const t = e.target.closest('.tile'); if (t) { t.classList.add('tilt'); set(t, e); } });
  box.addEventListener('pointermove', (e) => { const t = e.target.closest('.tile'); if (!t) return; if (e.pointerType === 'mouse' || t.classList.contains('tilt')) { t.classList.add('tilt'); set(t, e); } });
  for (const ev of ['pointerup', 'pointercancel', 'pointerout']) box.addEventListener(ev, off);
}

// ---------- admin ----------
async function openAdmin() {
  const r = await fetch('/admin/users?id=' + id, { cache: 'no-store' });
  if (!r.ok) return toast('Solo admin', 'err');
  adm = await r.json(); screen = 'admin'; render();
}
function renderAdmin(app) {
  if (!adm) return;
  const time = (t) => new Date(t).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
  app.innerHTML = hdr(me.balance) + `<div class="lobby adm">${ttl('⚙️', 'Panel admin')}
  <div class="alist">${adm.users.map((u, i) => `<div class="urow" style="--i:${Math.min(i, 12)}"><div class="l1">${avatar(u.name)}<b class="un">${esc(u.name)}${u.admin ? ' <span class="star" title="Admin">⭐</span>' : ''}</b><span class="ub">🪙 ${fmt(u.balance)}</span></div>
    <div class="l2"><input id="amt${i}" type="number" inputmode="numeric" placeholder="Monto">
    <button class="ok" onclick="admAct('add',${i},1)" title="Sumar">＋</button><button class="no" onclick="admAct('add',${i},-1)" title="Restar">−</button><button class="sec" onclick="admAct('set',${i})" title="Fijar saldo">＝</button></div>
    <div class="l2 l3"><button class="sec sm" onclick="admPin(${i})">🔑 Cambiar PIN</button><button class="sec sm" onclick="admAdmin(${i})">${u.admin ? 'Quitar admin' : 'Hacer admin'}</button></div></div>`).join('')}</div>
  <div class="btns adm-act"><a href="/admin/backup?id=${id}" download><button class="sec">⬇️ Descargar backup</button></a><button class="no" onclick="admShutdown()">🔌 Apagar el servidor</button></div>
  <div class="box led"><b class="serif">Últimos movimientos</b><div class="lrows">${adm.ledger.map((l) => `<div class="lr"><span class="lt">${time(l.t)}</span><span class="lu">${esc(l.u)}</span><b class="${l.d > 0 ? 'win' : 'lose'}">${l.d > 0 ? '+' : ''}${fmt(l.d)}</b><span class="lb2">→ ${fmt(l.b)}</span><span class="lw">${esc(l.w)}</span></div>`).join('') || '<div class="idle">—</div>'}</div></div>
  <button class="sec" onclick="home()">Volver</button></div>`;
}
async function admAct(a, i, sign = 1) {
  const v = $('amt' + i).value;
  if (v === '') return toast('Ingresá un monto', 'err');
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
async function admPin(i) { const pin = prompt('Nuevo PIN para ' + adm.users[i].name); if (!pin) return; const j = await api('/admin/act', { a: 'pin', user: adm.users[i].name, pin }); if (j) { toast('PIN cambiado', 'ok'); adm = j; render(); } }
async function admAdmin(i) { const u = adm.users[i]; const j = await api('/admin/act', { a: 'admin', user: u.name, value: !u.admin }); if (j) { adm = j; render(); } }
