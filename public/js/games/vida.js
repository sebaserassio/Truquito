// La Vida · cliente. El tablero se arma una sola vez (DOM incremental); cada mensaje del server solo actualiza partes.
// Todo lo que muestra sale de la vista del server (VD): el cliente envía intenciones y anima las diferencias.
let VD = null;
const vd = {
  board: null, groups: null, unmort: null, mode: '', lastMsg: 0, seq: -1, rid: -1, dl: 0, joinTried: false,
  shown: [], queue: [], walking: [], cash: [], keys: {}, timer: 0, modal: null, tr: null, trades: new Set(), curSeen: -1, cardKey: '', over: false,
  gl: false, useGL: false, ms: { roll: 1350, step: 150, card: 3300 }, cashAnim: [], hold: [], then: [], camFix: false, hidden: false,
};
const vdReduced = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
const VPC = ['#e63946', '#2d7dd2', '#2fbf71', '#f4c430', '#9b5de5', '#ff8c42', '#ff7ac8', '#eeeeee']; // 8 colores; además cada peón lleva su número y una forma distinta (daltonismo)
const vdPawnTxt = (c) => (c === 3 || c === 7 || c === 5 || c === 6 ? '#2a2113' : '#fff');
const vdPawnHtml = (c, mini) => `<i class="vdpawn ${mini ? 'mini' : ''}" data-s="${c % 4}" data-n="${c + 1}" style="--pc:${VPC[c]};--pt:${vdPawnTxt(c)}"></i>`;
const vm = (n) => '$' + fmt(n);
const vdAct = (a, x = {}) => api('/g/vida/act', { a, ...x });

// ---------- geometría del tablero (11x11, esquinas más grandes) ----------
const vdPos = (sq) => (sq <= 10 ? [11, 11 - sq] : sq <= 19 ? [21 - sq, 1] : sq <= 30 ? [1, sq - 19] : [sq - 29, 11]); // [fila, columna]
const vdSide = (sq) => (sq % 10 === 0 ? 'c' : sq < 10 ? 'b' : sq < 20 ? 'l' : sq < 30 ? 't' : 'r');
const vdAxis = (c) => (((c === 1 ? 0 : 1.5 + c - 2) + (c === 1 || c === 11 ? 1.5 : 1) / 2) / 12) * 100;
const vdXY = (sq) => { const [r, c] = vdPos(sq); return [vdAxis(c), vdAxis(r)]; };

// ---------- entrada ----------
async function enterVida() {
  VD = null; vd.mode = ''; vd.joinTried = false; vd.seq = -1; vd.rid = -1; vd.shown = []; vd.queue = []; vd.walking = []; vd.cash = []; vd.keys = {}; vd.modal = null; vd.tr = null; vd.trades = new Set(); vd.over = false; vd.cardKey = '';
  Voice.reset('vida');
  screen = 'vida'; render();
  if (!vd.board) {
    try { const b = await (await fetch(`/g/vida/state?id=${id}&board=1`, { cache: 'no-store' })).json(); vd.board = b.board; vd.groups = b.groups; vd.unmort = b.unmort; if (b.ms) vd.ms = b.ms; } catch (e) { return toast('Sin conexión con el host'); }
  }
  vd.camFix = localStorage.getItem('vdcam') === 'fix';
  vd.gl = await vdPick3d();
  if (!vd.gfxHook && typeof Gfx !== 'undefined' && Gfx.onChange) { vd.gfxHook = true; Gfx.onChange(vdGfxChanged); } // el selector de gráficos del panel 🔊
  if (screen !== 'vida') return;
  openStream('vida', '/g/vida/events?id=' + id, vdApply);
  clearInterval(vd.timer); vd.timer = setInterval(vdTick, 250);
}
// Tablero 3D (three.js) si el navegador tiene WebGL y el selector de gráficos (Gfx, audio.js) no pidió 2D; si no, el tablero CSS de respaldo.
// localStorage.vdcss = '1' fuerza el de respaldo. En modo 2D ni siquiera se descarga three.js. Gfx puede no existir.
async function vdPick3d() {
  const g = typeof Gfx !== 'undefined' ? Gfx : null;
  const gl = localStorage.getItem('vdcss') !== '1' && typeof VG !== 'undefined' && !(g && g.use3d === false) && (await need3d());
  if (gl) { try { await Promise.race([Promise.all([document.fonts.load('900 60px "Playfair Display"'), document.fonts.load('800 30px Inter')]), new Promise((r) => setTimeout(r, 1500))]); } catch (e) { /* sin fuentes: usa las de respaldo */ } }
  return gl;
}
// Cambió el modo de gráficos (panel 🔊, o el automático pasó a liviana por lentitud): se rearma SOLO el tablero; el estado de la partida es el del server (VD),
// así que posiciones, propiedades, plata y turno quedan como estaban (una caminata en curso salta a su casillero final).
async function vdGfxChanged() {
  if (screen !== 'vida') return;
  const tok = (vd.gfxTok = (vd.gfxTok || 0) + 1);
  const gl = await vdPick3d();
  if (tok !== vd.gfxTok || screen !== 'vida') return;
  vd.gl = gl;
  if (vd.mode !== 'game') return; // en el lobby alcanza con recordarlo: el tablero se arma al empezar
  VG.dispose(); vd.mode = ''; render();
}
async function vdPoll() {
  if (performance.now() - vd.lastMsg < 2500) return;
  vdApply(await (await fetch('/g/vida/state?id=' + id, { cache: 'no-store' })).json());
}

// ---------- mensajes del server ----------
function vdApply(d) {
  vd.lastMsg = performance.now();
  const prev = VD; VD = d;
  Voice.feed('vida', d.say);
  vd.dl = d.left != null ? performance.now() + d.left : 0;
  if (!d.joined && d.phase === 'lobby' && !vd.joinTried) { vd.joinTried = true; vdAct('join'); }
  if (prev && d.phase === 'playing' && vd.mode === 'game') vdEffects(prev, d);
  if (vd.mode === 'game') vdSyncPawns(d);
  render();
}
// sonidos, vibración, dinero flotante y animaciones según lo que cambió
function vdEffects(p, d) {
  const me = d.you;
  if (d.rid !== p.rid && d.dice) { vdRoll(d.dice); }
  vdMoney(p, d);
  d.players.forEach((q, k) => {
    const pq = p.players[k]; if (!pq) return;
    if (q.alive !== pq.alive && !q.alive) { Snd.lose(); }
    if (q.jail && !pq.jail) { Snd.lose(); if (k === me) Snd.vib([80, 40, 80]); }
  });
  if (d.cur !== p.cur || d.tp !== p.tp) {
    if (d.cur === me && d.tp === 'roll' && (p.cur !== me || p.tp !== 'roll') && !d.again) { Snd.bell(); Snd.vib(40); }
    if (d.tp === 'buy' && d.cur === me) Snd.tone(988, 0.2, 'triangle', 0.07);
  }
  if (d.card && !p.card) Snd.card();
  d.own.forEach((o, sq) => { if (o >= 0 && p.own[sq] < 0) { Snd.bell(); Snd.tone(1568, 0.3, 'sine', 0.05, 0.05); } if (d.lvl[sq] > p.lvl[sq]) { Snd.noise(0.07, 0.25, 900, 0, 1.5); Snd.tone(660, 0.08, 'triangle', 0.06, 0.04); } });
  const mine = new Set(d.trades.filter((t) => t.to === me).map((t) => t.id));
  for (const id of mine) if (!vd.trades.has(id)) { Snd.bell(); Snd.vib([40, 30, 40]); toast('🤝 Te hicieron una oferta de intercambio'); }
  vd.trades = mine;
  if (d.phase === 'over' && p.phase !== 'over') vdOver(d);
}
// Plata: se empareja quien paga con quien cobra (mismo monto) y las monedas viajan de uno al otro; si no, del/al banco (centro).
// Los números del panel y los "+$" recién se mueven cuando el peón terminó de caminar (la plata ya cambió en el server).
function vdMoney(p, d) {
  const diffs = [];
  d.players.forEach((q, k) => { const pq = p.players[k]; if (pq && q.cash !== pq.cash) diffs.push({ k, df: q.cash - pq.cash }); });
  if (!diffs.length) return;
  const used = new Set(), flows = [];
  diffs.filter((x) => x.df < 0).forEach((a) => { const m = diffs.find((b) => b.df > 0 && !used.has(b.k) && b.df === -a.df); if (m) { used.add(m.k); used.add(a.k); flows.push({ from: a.k, to: m.k, amt: m.df }); } });
  diffs.forEach((x) => { if (!used.has(x.k)) flows.push(x.df < 0 ? { from: x.k, to: -1, amt: -x.df } : { from: -1, to: x.k, amt: x.df }); });
  flows.forEach(vdFlow);
}
function vdFlow(f) {
  const hold = performance.now() + 3500; if (f.from >= 0) vd.hold[f.from] = hold; if (f.to >= 0) vd.hold[f.to] = hold;
  vdArrived(f.from >= 0 ? f.from : f.to, () => {
    const land = () => { if (f.to >= 0) { vd.hold[f.to] = 0; vdCashTo(f.to); vdFloat(f.to, '+' + vm(f.amt), 'up'); if (f.to === VD.you) Snd.chip(); else Snd.tone(1500, 0.05, 'sine', 0.03); } };
    if (f.from >= 0) { vd.hold[f.from] = 0; vdCashTo(f.from); vdFloat(f.from, '−' + vm(f.amt), 'dn'); if (f.from === VD.you) Snd.tone(300, 0.14, 'sawtooth', 0.04, 0, 190); }
    if (vd.useGL) VG.coins(f.from, f.to, f.amt, land); else land();
  });
}
const vdArrived = (k, fn) => { if (vd.walking[k]) (vd.then[k] = vd.then[k] || []).push(fn); else fn(); };
function vdCashTo(k) { // contador que sube o baja hasta la plata real del jugador
  const el = $('vcash' + k), p = VD && VD.players[k]; if (!el || !p) return;
  cancelAnimationFrame(vd.cashAnim[k]); vd.cashAnim[k] = 0;
  const from = vd.cash[k] === undefined ? p.cash : vd.cash[k], to = p.cash, txt = (v) => (p.alive ? vm(v) : 'Quebró');
  if (from === to || vdReduced() || document.hidden) { vd.cash[k] = to; el.textContent = txt(to); return; }
  el.classList.remove('up', 'dn'); void el.offsetWidth; el.classList.add(to > from ? 'up' : 'dn');
  const t0 = performance.now(), dur = Math.min(900, 350 + Math.abs(to - from) * 0.6);
  const step = (now) => {
    const u = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - u, 3); vd.cash[k] = Math.round(from + (to - from) * e);
    const cur = $('vcash' + k); if (cur) cur.textContent = txt(u < 1 ? vd.cash[k] : to);
    if (u < 1) vd.cashAnim[k] = requestAnimationFrame(step); else { vd.cashAnim[k] = 0; vd.cash[k] = VD.players[k] ? VD.players[k].cash : to; if (VD.players[k] && VD.players[k].cash !== to) vdCashTo(k); }
  };
  vd.cashAnim[k] = requestAnimationFrame(step);
}
function vdOver(d) {
  if (vd.over) return; vd.over = true;
  const f = d.final, mine = f && d.you >= 0 && f.winners.includes(d.players[d.you].name);
  if (mine) { Snd.bigwin(); Snd.vib([60, 40, 60, 40, 160]); celebrate(40); } else Snd.win();
}

// ---------- pantallas ----------
function vdScreen(app) {
  if (!VD || !vd.board) return (app.innerHTML = '<div class="lobby">Conectando…</div>');
  if (VD.phase === 'lobby' || !VD.joined) { vd.mode = 'lobby'; return vdLobby(app); }
  if (vd.mode !== 'game' || !$('vd')) vdBuild(app);
  vdUpdate();
}

function vdLobby(app) {
  const ae = document.activeElement;
  if (ae && ae.tagName === 'INPUT' && app.contains(ae)) return;
  let a = '', b = '';
  if (!VD.joined) b = VD.phase !== 'lobby' ? `<div class="box idle">Hay una partida en curso. Esperá a que termine.</div><button class="sec" onclick="home()">Inicio</button>` : `<div class="idle">Entrando…</div>`;
  else {
    a = `<div class="box vdlist"><b>Mesa (${VD.players.length}/${VD.max})</b>${VD.players.map((p, k) => `<div class="vdlrow">${vdPawnHtml(p.col, true)}<span><em class="vdn">${p.col + 1}</em>${esc(p.name)}${p.bot ? ' 🤖' : ''}${p.host ? ' 👑' : ''}${p.online ? '' : ' 💤'}</span>${VD.host && p.bot ? `<button class="sec sm" onclick="vdAct('rmbot',{idx:${k}})">Quitar</button>` : ''}</div>`).join('')}</div>
      <div class="box" style="text-align:center;font-size:13px">Recorré el tablero, comprá propiedades, cobrá alquileres y construí para dejar sin un peso a tus rivales. El último que queda en pie gana.${VD.limit ? `<br>Termina a la ronda ${VD.limit}: gana el de más patrimonio.` : ''}</div>`;
    if (VD.host) {
      const bets = [0, 10, 50, 100, 500, 1000]; if (!bets.includes(VD.bet)) bets.push(VD.bet);
      b = `<select onchange="this.blur();vdAct('bet',{amount:+this.value})">${bets.map((x) => `<option value="${x}" ${x === VD.bet ? 'selected' : ''}>${x ? `Apuesta: 🪙 ${fmt(x)} c/u (el ganador se lleva el pozo)` : 'Sin apuesta'}</option>`).join('')}</select>
        <select onchange="this.blur();vdAct('cash',{n:+this.value})">${[1000, 1500, 2500].map((x) => `<option value="${x}" ${x === VD.cash0 ? 'selected' : ''}>Cada uno arranca con $${fmt(x)}</option>`).join('')}</select>
        <select onchange="this.blur();vdAct('limit',{n:+this.value})">${[0, 20, 40, 60].map((x) => `<option value="${x}" ${x === VD.limit ? 'selected' : ''}>${x ? `Límite: ${x} rondas (gana el de más patrimonio)` : 'Sin límite de rondas'}</option>`).join('')}</select>
        <button class="sec" onclick="vdAct('addbot')" ${VD.players.length >= VD.max ? 'disabled' : ''}>🤖 Sumar bot</button>
        <button onclick="vdAct('start')" ${VD.players.length >= 2 ? '' : 'disabled'}>${VD.players.length >= 2 ? 'Empezar' : 'Esperando jugadores (mín. 2)…'}</button>`;
    } else b = `<div class="box idle">${VD.bet ? `Apuesta: 🪙 ${fmt(VD.bet)} c/u · pozo 🪙 ${fmt(VD.pot)}<br>` : ''}Arrancan con $${fmt(VD.cash0)}.<br>Esperando que el host empiece…</div>`;
    b += `<button class="sec" onclick="vdLeave()">Salir</button>`;
  }
  app.innerHTML = hdr(VD.balance) + `<div class="lobby">${ttl('🎲', 'La Vida')}<div class="lsplit"><div class="la">${a}</div><div class="lb">${b}</div></div></div>`;
}
async function vdLeave() { const j = await vdAct('leave'); if (j) { clearInterval(vd.timer); VG.dispose(); home(); } }
function vdHome() { clearInterval(vd.timer); VG.dispose(); home(); }

// ---------- armado del tablero ----------
function vdCellHtml(sq) {
  const s = vd.board[sq], [r, c] = vdPos(sq), side = vdSide(sq);
  const col = s.t === 'prop' ? vd.groups[s.g].c : '';
  const price = s.p ? vm(s.p) : s.amt ? '−' + vm(s.amt) : s.t === 'go' ? '+' + vm(200) : '';
  return `<div class="vdcell t-${s.t} s-${side}" data-sq="${sq}" style="grid-row:${r};grid-column:${c};${col ? '--gc:' + col : ''}">
    ${s.t === 'prop' ? '<i class="vdband"></i>' : ''}<span class="vdic">${s.ic}</span><span class="vdab">${esc(s.ab)}</span><span class="vdpr">${price}</span><i class="vdown"></i></div>`;
}
const vdPips = { 1: [[2, 2]], 2: [[1, 1], [3, 3]], 3: [[1, 1], [2, 2], [3, 3]], 4: [[1, 1], [1, 3], [3, 1], [3, 3]], 5: [[1, 1], [1, 3], [2, 2], [3, 1], [3, 3]], 6: [[1, 1], [1, 3], [2, 1], [2, 3], [3, 1], [3, 3]] };
const vdDie = (k) => `<div class="vddie" id="vdie${k}"><div class="vdcube" id="vcube${k}">${[1, 2, 3, 4, 5, 6].map((v) => `<div class="vdf f${v}">${vdPips[v].map(([r, c]) => `<i style="grid-area:${r}/${c}"></i>`).join('')}</div>`).join('')}</div></div>`;

function vdBuild(app) {
  VG.dispose(); vd.cashAnim.forEach((x) => cancelAnimationFrame(x));
  vd.mode = 'game'; vd.keys = {}; vd.shown = []; vd.queue = []; vd.walking = []; vd.then = []; vd.hold = []; vd.cashAnim = []; vd.cash = VD.players.map((p) => p.cash); vd.seq = VD.seq; vd.rid = VD.rid; vd.over = VD.phase === 'over'; vd.cardKey = '';
  const shell = (stage) => `<div id="vd" class="split vida"><div id="vdhdr" style="order:-1;grid-column:1/-1"></div>
    <div class="sa">${stage}</div>
    <div class="sb">
      <div class="vdstatus o1" id="vdstatus"><div id="vdst"></div><div class="bar"><i id="vdbar"></i></div></div>
      <div class="vdplayers o3" id="vdplayers"></div>
      <div class="vdtrades o4" id="vdtrades"></div>
      <div class="vdlog o5" id="vdlog"></div>
      <div class="dock vddock" id="vddock"></div>
    </div></div>`;
  vd.useGL = false;
  if (vd.gl) {
    app.innerHTML = shell(`<div class="vdstage gl o2" id="vdstage"><button class="vdcambtn ${vd.camFix ? 'off' : ''}" id="vdcam" onclick="vdCamToggle()" aria-label="Cámara automática">🎥</button>
      <div class="vdfloats" id="vdfloats"></div><div class="vddeed" id="vddeed"></div><div class="vdover" id="vdover"></div></div>`);
    let ok = false;
    try {
      ok = VG.init({ host: $('vdstage'), board: vd.board, groups: vd.groups, cols: VPC.map((c) => ({ c, t: vdPawnTxt(VPC.indexOf(c)) })),
        onTap: (sq) => { Snd.click(); vdModal('card', sq); }, onLost: () => { vd.gl = false; VG.dispose(); vd.mode = ''; render(); } });
    } catch (e) { console.error('La Vida 3D:', e); ok = false; }
    if (ok) {
      vd.useGL = true;
      VG.setPlayers(VD.players); VG.syncBoard(VD, (o) => VPC[VD.players[o].col], true); VG.setDice(VD.dice || [1, 1], VD.rid); VG.setTurn(VD.cur, VD.phase === 'playing'); vdCamPolicy();
      if (vd.modal && vd.modal.kind === 'card') VG.select(vd.modal.arg);
    } else vd.gl = false;
  }
  if (!vd.useGL) {
    app.innerHTML = shell(`<div class="vdstage o2" id="vdstage"><div class="vdscene"><div class="vdboard" id="vdboard">
      ${Array.from({ length: 40 }, (_, k) => vdCellHtml(k)).join('')}
      <div class="vdcenter" id="vdcenter">
        <div class="vdlogo"><b>La Vida</b><small>propiedades · negocios · suerte</small></div>
        <div class="vdcard" id="vdcard"><div class="vdcin"><div class="vdcfront"></div><div class="vdcback" id="vdcback"></div></div></div>
        <div class="vddeed" id="vddeed"></div>
        <div class="vddice" id="vddice">${vdDie(0)}${vdDie(1)}</div>
      </div>
      <div class="vdpawns" id="vdpawns"></div><div class="vdfloats" id="vdfloats"></div>
    </div></div>
    <div class="vdover" id="vdover"></div></div>`);
    $('vdboard').onclick = (e) => { const c = e.target.closest('.vdcell'); if (c) { Snd.click(); vdModal('card', +c.dataset.sq); } };
    vdDiceSet(VD.dice || [1, 1], false);
    vdFitLabels(); if (document.fonts && document.fonts.ready) document.fonts.ready.then(vdFitLabels);
  }
  VD.players.forEach((p, k) => { vd.shown[k] = p.pos; vd.queue[k] = []; });
}
// Tablero de respaldo: el rótulo de cada casillero (SUERTE, IMPREV, COL 60…) se achica lo justo para entrar entero. Va en cqw, así que la
// proporción que se mide acá vale para cualquier tamaño de pantalla.
function vdFitLabels() {
  const st = $('vdstage'); if (!st || !st.clientWidth) return;
  const cqw = st.clientWidth / 100;
  document.querySelectorAll('#vdboard .vdcell .vdab').forEach((el) => {
    el.style.fontSize = '';
    const cell = el.parentElement, cs = getComputedStyle(cell), avail = cell.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - 3, need = el.scrollWidth;
    if (need > avail && avail > 0) el.style.fontSize = Math.max(1.3, (parseFloat(getComputedStyle(el).fontSize) / cqw) * (avail / need)).toFixed(2) + 'cqw';
  });
}
function vdCamToggle() {
  vd.camFix = !vd.camFix; localStorage.setItem('vdcam', vd.camFix ? 'fix' : 'auto'); Snd.click();
  const b = $('vdcam'); if (b) b.classList.toggle('off', vd.camFix);
  toast(vd.camFix ? '🎥 Cámara fija' : '🎥 La cámara sigue al que juega'); vdCamPolicy();
}
// qué mira la cámara: vista general; sigue al peón mientras se mueve o saca carta; se acerca cuando hay que decidir la compra
function vdCamPolicy() {
  if (!vd.useGL || !VD) return;
  const d = VD; let mode = 'view';
  if (!vd.camFix && d.phase === 'playing' && d.players[d.cur] && d.players[d.cur].alive) mode = d.tp === 'moving' || d.tp === 'card' ? 'follow' : d.tp === 'buy' ? 'deed' : 'view';
  VG.cam(mode, d.cur);
}

// ---------- actualización ----------
const vdSet = (id, html, key) => { const el = $(id); if (!el) return; const k = key !== undefined ? key : html; if (vd.keys[id] !== k) { vd.keys[id] = k; el.innerHTML = html; } };
function vdUpdate() {
  const d = VD, me = d.you, mine = d.cur === me && d.players[me] && d.players[me].alive;
  $('vdhdr').innerHTML = hdr(d.balance);
  // casilleros
  if (vd.useGL) VG.syncBoard(d, (o) => VPC[d.players[o].col]);
  else document.querySelectorAll('#vdboard .vdcell').forEach((el) => {
    const sq = +el.dataset.sq, o = d.own[sq], l = d.lvl[sq], m = d.mort[sq], key = `${o}|${l}|${m}`;
    if (el.dataset.k === key) return;
    el.dataset.k = key;
    el.style.setProperty('--oc', o >= 0 ? VPC[d.players[o].col] : 'transparent');
    el.classList.toggle('owned', o >= 0); el.classList.toggle('mort', !!m);
    const band = el.querySelector('.vdband');
    if (band) band.innerHTML = l >= 5 ? '<u class="big"></u>' : '<u></u>'.repeat(l);
  });
  vdPawns(); vdCenter(); vdCamPolicy(); vdStatus(); vdPlayersPanel(); vdTradesPanel(); vdDock(); vdLogPanel(); vdOverPanel();
  if (vd.modal) vdModalRender();
}
function vdTurnText() {
  const d = VD, p = d.players[d.cur], me = d.you, mine = d.cur === me;
  if (d.phase === 'over') return '🏆 Fin de la partida';
  const nm = mine ? 'Vos' : esc(p.name);
  switch (d.tp) {
    case 'roll': return mine ? (p.jail ? '🚓 Estás preso: elegí cómo salir' : d.again ? '🎲 ¡Dobles! Tirá de nuevo' : '🎲 Tu turno: tirá los dados') : `🎲 Juega ${nm}`;
    case 'rolling': return mine ? '🎲 Tirás los dados…' : `🎲 ${nm} tira los dados…`;
    case 'moving': return mine ? '👣 Te movés…' : `👣 ${nm} se mueve…`;
    case 'card': return mine ? '🃏 Sacás una carta…' : `🃏 ${nm} saca una carta…`;
    case 'buy': return mine ? `🏷️ ¿Comprás ${esc(vd.board[p.pos].n)}?` : `🏷️ ${nm} decide si compra`;
    case 'debt': return mine ? `💸 Debés ${vm(d.debt.amt)}: juntá plata` : `💸 ${nm} tiene que juntar plata`;
    default: return mine ? '✅ Podés construir o negociar. ¿Terminás el turno?' : `⏳ ${nm} está terminando su turno`;
  }
}
function vdStatus() {
  const d = VD;
  $('vdstatus').classList.toggle('mine', d.cur === d.you);
  vdSet('vdst', `<span>${d.phase === 'playing' && d.players[d.cur] ? vdPawnHtml(d.players[d.cur].col, true) : ''}${vdTurnText()}</span><small>Ronda ${d.round}${d.limit ? '/' + d.limit : ''}${d.bet ? ` · pozo 🪙 ${fmt(d.pot)}` : ''}</small>`);
}
function vdTick() {
  if (screen !== 'vida') { clearInterval(vd.timer); VG.dispose(); return; }
  const bar = $('vdbar'); if (!bar || !VD) return;
  const now = performance.now();
  VD.players.forEach((p, k) => { if (vd.mode === 'game' && !vd.cashAnim[k] && vd.cash[k] !== p.cash && now > (vd.hold[k] || 0)) vdCashTo(k); });
  const left = vd.dl ? Math.max(0, vd.dl - performance.now()) : 0;
  bar.style.width = vd.dl && VD.durMs ? (left / VD.durMs) * 100 + '%' : '0';
  if (VD.cur === VD.you && vd.dl && left < 10000 && left > 0) { const s = Math.ceil(left / 1000); if (s !== vd.tickS) { vd.tickS = s; Snd.tick(0.05); } }
}

// ---------- paneles ----------
const vdDots = (k) => { // una marca por propiedad (color del barrio; con borde dorado si tiene el barrio completo; tachada si está hipotecada)
  const d = VD, full = (g) => vd.board.every((s, q) => s.g !== g || d.own[q] === k);
  return vd.board.map((s, q) => (d.own[q] === k ? `<i class="vdot ${d.mort[q] ? 'm' : ''} ${s.t === 'prop' && full(s.g) ? 'f' : ''}" style="--gc:${s.t === 'prop' ? vd.groups[s.g].c : '#c9bfa0'}"></i>` : '')).join('');
};
function vdPlayersPanel() {
  const d = VD;
  const tpl = d.players.map((p, k) => `<button class="vdpl ${k === d.cur ? 'turn' : ''} ${k === d.you ? 'me' : ''} ${p.alive ? '' : 'dead'}" onclick="vdPlayerTap(${k})">
    ${vdPawnHtml(p.col, true)}<span class="nm"><em class="vdn">${p.col + 1}</em>${esc(p.name)}${p.bot ? ' 🤖' : p.auto ? ' 🤖' : ''}${p.online ? '' : ' 💤'}${p.jail ? ' 🚓' : ''}${p.jc ? ' 🎟️' : ''}</span>
    <b class="cash" id="vcash${k}">\u0001C${k}\u0001</b><small>${p.alive ? `Patrim. <span id="vnet${k}">\u0001N${k}\u0001</span> · ${p.n} prop.` : ''}</small>${p.alive && p.n ? `<span class="vdots">${vdDots(k)}</span>` : ''}</button>`).join('');
  if (vd.keys.vdplayers !== tpl) {
    vd.keys.vdplayers = tpl;
    $('vdplayers').innerHTML = tpl.replace(/\u0001C(\d+)\u0001/g, (_, k) => (d.players[k].alive ? vm(vd.cash[k] === undefined ? d.players[k].cash : vd.cash[k]) : 'Quebró')).replace(/\u0001N(\d+)\u0001/g, (_, k) => vm(d.players[k].net));
  }
  d.players.forEach((p, k) => { const el = $('vnet' + k); if (el) el.textContent = vm(p.net); });
}
function vdPlayerTap(k) {
  const d = VD; Snd.click();
  if (k === d.you || !d.players[k].alive || !d.players[d.you] || !d.players[d.you].alive) return;
  vdTradeOpen(k);
}
const vdLogLine = (l) => `<div class="k-${l.k}">${esc(l.t)}</div>`;
function vdLogPanel() {
  const el = $('vdlog'); if (!el) return;
  const html = VD.log.slice(-30).map(vdLogLine).join('');
  if (vd.keys.vdlog !== html) { vd.keys.vdlog = html; el.innerHTML = html; el.scrollTop = el.scrollHeight; }
}
const vdSq = (sq) => { const s = vd.board[sq]; return `<span class="vdsq" style="--gc:${s.t === 'prop' ? vd.groups[s.g].c : '#c9bfa0'}">${s.ic} ${esc(s.n)}</span>`; };
const vdOffer = (x) => [x.cash ? `<b>${vm(x.cash)}</b>` : '', ...x.props.map(vdSq)].filter(Boolean).join(' ') || '<i>nada</i>';
function vdTradesPanel() {
  const d = VD, me = d.you;
  vdSet('vdtrades', d.trades.map((t) => t.to === me
    ? `<div class="vdoffer in"><b>🤝 ${esc(d.players[t.from].name)} te ofrece</b><div>${vdOffer(t.give)}</div><b>y pide</b><div>${vdOffer(t.get)}</div><div class="btns"><button class="ok sm" onclick="Snd.click();vdAct('taccept',{tid:${t.id}})">Aceptar</button><button class="no sm" onclick="Snd.click();vdAct('treject',{tid:${t.id}})">Rechazar</button></div></div>`
    : `<div class="vdoffer out"><b>Tu oferta a ${esc(d.players[t.to].name)}</b><div>das ${vdOffer(t.give)}</div><div>pedís ${vdOffer(t.get)}</div><div class="btns"><button class="sec sm" onclick="Snd.click();vdAct('tcancel',{tid:${t.id}})">Cancelar oferta</button></div></div>`).join(''));
}
function vdDock() {
  const d = VD, me = d.you, p = d.players[me];
  if (d.phase === 'over') {
    return vdSet('vddock', `<div class="btns">${d.host ? `<button onclick="vdAct('reset')">Volver al lobby</button>` : '<div class="me">Esperá que el host vuelva al lobby</div>'}<button class="sec" onclick="vdLeave()">Salir</button></div>`);
  }
  if (!p || !p.alive) return vdSet('vddock', `<div class="me">Quedaste fuera de la partida. Mirá cómo sigue 👀</div><div class="btns">${d.host ? '<button class="sec sm" onclick="if(confirm(\'¿Cancelar la partida y devolver las apuestas?\'))vdAct(\'reset\')">Cancelar partida</button>' : ''}<button class="sec sm" onclick="vdHome()">Inicio</button></div>`);
  const mine = d.cur === me, st = d.tp;
  let main = '';
  if (p.auto) main = `<div class="me turn">🤖 Un bot juega por vos (no respondiste a tiempo)</div><button onclick="vdAct('resume')">Volver a jugar</button>`;
  else if (mine && st === 'roll') {
    main = p.jail
      ? `<div class="btns"><button onclick="vdAct('roll')">🎲 Tirar (dobles = salís) · ${p.jt}/3</button><button class="sec" onclick="vdAct('jailpay')" ${p.cash >= 50 ? '' : 'disabled'}>Pagar $50</button><button class="sec" onclick="vdAct('jailcard')" ${p.jc ? '' : 'disabled'}>🎟️ Usar carta</button></div>`
      : `<button class="vdroll" onclick="vdAct('roll')">🎲 ${d.again ? 'Tirar de nuevo' : 'Tirar los dados'}</button>`;
  } else if (mine && st === 'buy') {
    const s = vd.board[p.pos];
    main = `<div class="btns"><button class="ok" onclick="vdAct('buy')" ${p.cash >= s.p ? '' : 'disabled'}>Comprar ${vm(s.p)}</button><button class="no" onclick="vdAct('pass')">No comprar</button></div>${p.cash >= s.p ? '' : `<div class="me">Te faltan ${vm(s.p - p.cash)}: hipotecá o vendé algo si querés comprar.</div>`}`;
  } else if (mine && st === 'post') main = `<button onclick="vdAct('endturn')">Terminar turno</button>`;
  else if (mine && st === 'debt') main = `<div class="me turn">Debés ${vm(d.debt.amt)}${d.debt.to >= 0 ? ' a ' + esc(d.players[d.debt.to].name) : ''} (${esc(d.debt.why)}). Vendé construcciones o hipotecá; se paga solo al juntar.</div><div class="btns"><button onclick="vdModal('props')">🏘️ Mis propiedades</button><button class="no" onclick="vdSurrender()">Declararme en quiebra</button></div>`;
  else main = `<div class="me">${vdTurnText()}</div>`;
  const sec = `<div class="btns"><button class="sec sm" onclick="Snd.click();vdModal('props')">🏘️ Propiedades</button><button class="sec sm" onclick="Snd.click();vdTradeOpen()">🤝 Intercambio</button></div>`;
  vdSet('vddock', main + sec);
}
function vdSurrender() { if (confirm('¿Rendirte? Perdés la partida y tus propiedades vuelven al banco (o pasan a quien te cobra).')) vdAct('surrender'); }

function vdOverPanel() {
  const d = VD, el = $('vdover');
  if (d.phase !== 'over' || !d.final) { el.classList.remove('show'); return; }
  const f = d.final, mine = d.you >= 0 && f.winners.includes(d.players[d.you].name);
  vdSet('vdover', `<div class="serif" style="font-size:22px;color:var(--gold)">🏆 ${esc(f.winners.join(' y '))}</div><small>${f.why === 'last' ? 'último en pie' : f.why === 'limit' ? 'más patrimonio al llegar al límite de rondas' : 'se quedaron solo los bots'}</small>
    ${f.ranking.map((r, i) => `<div>${i + 1}. ${esc(r.name)} · <b>${r.alive ? vm(r.net) : 'quebró'}</b></div>`).join('')}${f.pot ? `<div class="${mine ? 'win' : ''}">${mine ? '¡Cobraste' : 'Pozo'} 🪙 ${fmt(f.pot)}${mine && f.winners.length > 1 ? ' (compartido)' : mine ? '!' : ''}</div>` : ''}`);
  el.classList.add('show');
}

// ---------- peones (caminan casillero por casillero) ----------
function vdSyncPawns(d) {
  d.players.forEach((p, k) => {
    if (vd.shown[k] === undefined) { vd.shown[k] = p.pos; vd.queue[k] = []; return; }
    const last = vd.queue[k].length ? vd.queue[k][vd.queue[k].length - 1] : vd.shown[k];
    if (p.pos === last) return;
    if (document.hidden) { vd.queue[k] = []; vd.shown[k] = p.pos; vdPlacePawn(k, true, 600, true); return; } // pestaña oculta: sin caminata
    const fw = (p.pos - last + 40) % 40, bw = (last - p.pos + 40) % 40;
    if (fw <= 12) for (let i = 1; i <= fw; i++) vd.queue[k].push((last + i) % 40);
    else if (bw <= 3) for (let i = 1; i <= bw; i++) vd.queue[k].push((last - i + 40) % 40);
    else vd.queue[k].push(-1 - p.pos); // salto (preso): negativo = teletransporte
    if (!vd.walking[k]) vdWalk(k);
  });
}
function vdWalk(k) {
  const q = vd.queue[k];
  if (!q || !q.length) { vd.walking[k] = false; const th = vd.then[k] || []; vd.then[k] = []; th.forEach((fn) => fn()); return; }
  vd.walking[k] = true;
  const nxt = q.shift(), jump = nxt < 0, sq = jump ? -1 - nxt : nxt, gap = jump ? (vd.useGL ? 760 : 520) : Math.max(60, q.length > 4 ? 70 : Math.round(vd.ms.step * 0.87));
  vd.shown[k] = sq;
  vdPlacePawn(k, jump, gap, !q.length);
  if (!jump) Snd.tone(480 + (sq % 5) * 30, 0.05, 'triangle', 0.05);
  if (!q.length) Snd.noise(0.05, 0.1, 500, 0.02, 1); // apoya
  setTimeout(() => vdWalk(k), gap);
}
function vdPawns() {
  if (vd.useGL) { VG.setPlayers(VD.players); VG.setTurn(VD.cur, VD.phase === 'playing'); return; }
  const host = $('vdpawns'); if (!host) return;
  if (host.children.length !== VD.players.length) {
    host.innerHTML = VD.players.map((p, k) => `<div class="vdpw" id="vpw${k}"><div class="vdstand">${vdPawnHtml(p.col)}</div></div>`).join('');
    VD.players.forEach((p, k) => { if (vd.shown[k] === undefined) vd.shown[k] = p.pos; vdPlacePawn(k, true); });
  }
  VD.players.forEach((p, k) => {
    const el = $('vpw' + k); if (!el) return;
    el.classList.toggle('cur', k === VD.cur && VD.phase === 'playing'); el.classList.toggle('gone', !p.alive); el.classList.toggle('jailed', p.jail && vd.shown[k] === 10);
  });
}
function vdPlacePawn(k, jump, gap, last) {
  if (vd.useGL) return VG.pawnTo(k, vd.shown[k], jump, (gap || 130) * 0.95, VD.players[k] ? VD.players[k].jail : false, last);
  const el = $('vpw' + k); if (!el) return;
  const [x, y] = vdXY(vd.shown[k]);
  el.style.left = x + '%'; el.style.top = y + '%';
  el.classList.toggle('slide', !!jump);
  el.classList.remove('hop'); void el.offsetWidth; el.classList.add('hop');
  vdSlots();
}
// separa los peones que comparten casillero (tablero de respaldo). Cuantos más son, más chicos y con más separación entre insignias:
// 1 → 3,6cqw; 2 → 2,6; 3-8 → 2,2 (hasta 2 filas de 4). La separación es la del diámetro de la insignia (1,46 em) para que no se pisen.
function vdSlots() {
  VD.players.forEach((_, k) => {
    const el = $('vpw' + k); if (!el) return;
    const same = VD.players.map((_, j) => j).filter((j) => vd.shown[j] === vd.shown[k] && VD.players[j].alive), slot = same.indexOf(k), cnt = same.length;
    const cols = Math.min(cnt, 4), rows = Math.ceil(cnt / cols), col = slot % cols, row = Math.floor(slot / cols);
    const ps = cnt === 1 ? 3.6 : cnt === 2 ? 2.6 : cnt <= 4 ? 2.2 : 2.2, sx = ps * 1.6, sy = ps * 1.7;
    el.style.setProperty('--ps', ps + 'cqw'); el.classList.toggle('dense', cnt > 2);
    el.style.setProperty('--ox', (cnt > 1 ? (col - (cols - 1) / 2) * sx : 0) + 'cqw'); el.style.setProperty('--oy', (rows > 1 ? (row - (rows - 1) / 2) * sy : 0) + 'cqw');
    el.style.zIndex = row + (k === VD.cur ? 5 : 2);
  });
}
function vdFloat(k, text, cls) {
  const host = $('vdfloats'); if (!host || !vd.board) return;
  const el = document.createElement('div');
  if (vd.useGL) {
    const xy = VG.pawnScreen(k, 1.05); if (!xy) return;
    el.className = 'vdfl2 ' + cls; el.style.left = xy[0] + 'px'; el.style.top = xy[1] + 'px';
  } else {
    const [x, y] = vdXY(vd.shown[k] === undefined ? VD.players[k].pos : vd.shown[k]);
    el.className = 'vdfl ' + cls; el.style.left = x + '%'; el.style.top = y + '%';
  }
  el.textContent = text; host.appendChild(el); setTimeout(() => el.remove(), 1700);
}

// ---------- centro: dados, carta, ficha ----------
const vdFace = { 1: [0, 0], 2: [0, -90], 3: [-90, 0], 4: [90, 0], 5: [0, 90], 6: [0, 180] };
function vdDiceSet(d, animate) {
  if (vd.useGL) return VG.setDice(d, VD ? VD.rid : 0);
  [0, 1].forEach((k) => {
    const c = $('vcube' + k); if (!c) return;
    const [rx, ry] = vdFace[d[k]], spin = animate ? 360 * (2 + k) : 0;
    c.style.transition = animate ? `transform ${0.9 + k * 0.15}s cubic-bezier(.15,.7,.25,1)` : 'none';
    c.style.transform = `rotateX(${rx - spin}deg) rotateY(${ry - spin * (k ? -1 : 1)}deg)`;
  });
}
function vdRoll(d) {
  if (vd.useGL) { // 3D: el server ya sorteó; los dados ruedan, rebotan y terminan mostrando `d`. Dura menos que ROLL_MS: la voz dice "Sacó N" cuando ya terminaron
    VG.roll(d, vd.ms.roll - 130, VD.rid, (i) => { Snd.noise(0.05, 0.28 - i * 0.06, 1100 + Math.random() * 900, 0, 2); Snd.tone(190 + i * 50 + Math.random() * 60, 0.05, 'square', 0.03); if (!i) Snd.vib(25); });
    return;
  }
  const host = $('vddice'); if (!host) return;
  [0, 1].forEach((k) => { const c = $('vcube' + k); c.style.transition = 'none'; c.style.transform = `rotateX(${(k ? 540 : 720)}deg) rotateY(${(k ? 720 : 540)}deg)`; });
  void host.offsetWidth;
  host.classList.remove('throw'); void host.offsetWidth; host.classList.add('throw');
  vdDiceSet(d, true);
  for (let i = 0; i < 8; i++) { Snd.noise(0.04, 0.18, 1500 + Math.random() * 2200, i * 0.1, 2); if (i % 2) Snd.tone(260 + Math.random() * 180, 0.03, 'square', 0.02, i * 0.1); }
  Snd.vib(25);
}
function vdDeedHtml(sq, full) {
  const s = vd.board[sq], g = s.t === 'prop' ? vd.groups[s.g] : null;
  const lum = (c) => { const n = parseInt(c.slice(1), 16); return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; };
  const head = `<div class="dh" style="--gc:${g ? g.c : '#8d8466'};--tc:${g && lum(g.c) > 0.6 ? '#2a2113' : '#fff'}"><span>${s.ic}</span><b>${esc(s.n)}</b>${g ? `<small>Barrio ${esc(g.n)}</small>` : ''}</div>`;
  let body = '';
  if (s.t === 'prop') {
    const lbl = ['Base', '1 casa', '2 casas', '3 casas', '4 casas', 'Edificio'];
    body = `<div class="dp">Precio ${vm(s.p)}</div><div class="dr">${s.r.map((r, i) => `<span><em>${lbl[i]}</em>${vm(r)}</span>`).join('')}</div>${full ? `<div class="dn">Barrio completo sin construir: alquiler base ×2<br>Construir: ${vm(g.h)} por nivel · vender: ${vm(g.h / 2)}<br>Hipoteca ${vm(s.p / 2)} · deshipotecar ${vm(vd.unmort[sq])}</div>` : `<div class="dn">Barrio completo: base ×2</div>`}`;
  } else if (s.t === 'trans') body = `<div class="dp">Precio ${vm(s.p)}</div><div class="dr four"><span><em>1 transporte</em>$25</span><span><em>2</em>$50</span><span><em>3</em>$100</span><span><em>4</em>$200</span></div>${full ? `<div class="dn">Hipoteca ${vm(s.p / 2)} · deshipotecar ${vm(vd.unmort[sq])}</div>` : ''}`;
  else if (s.t === 'serv') body = `<div class="dp">Precio ${vm(s.p)}</div><div class="dr"><span><em>Con 1 servicio</em>4 × dados</span><span><em>Con los 2</em>10 × dados</span></div>${full ? `<div class="dn">Hipoteca ${vm(s.p / 2)} · deshipotecar ${vm(vd.unmort[sq])}</div>` : ''}`;
  else body = `<div class="dn">${{ go: `Cobrás ${vm(200)} cada vez que pasás o caés acá.`, tax: `Pagás ${vm(s.amt || 0)} al banco.`, suerte: 'Sacás una carta de Suerte.', imprevisto: 'Sacás una carta de Imprevisto.', jail: 'Visita: no pasa nada. Si estás preso, acá cumplís la condena.', free: 'Descansás: no pasa nada.', gojail: 'Vas preso a la comisaría, sin cobrar la Salida.' }[s.t]}</div>`;
  return `<div class="vddc">${head}${body}</div>`;
}
function vdCenter() {
  const d = VD, p = d.players[d.cur];
  // carta
  const ck = d.card ? d.card.deck + '|' + d.card.t : '';
  if (ck !== vd.cardKey) {
    vd.cardKey = ck;
    if (vd.useGL) VG.card(d.card);
    else {
      const cardEl = $('vdcard');
      if (d.card) {
        const sue = d.card.deck === 'suerte';
        cardEl.className = 'vdcard show ' + d.card.deck;
        cardEl.querySelector('.vdcfront').innerHTML = `<span>${sue ? '🍀' : '📮'}</span><b>${sue ? 'SUERTE' : 'IMPREVISTO'}</b>`;
        $('vdcback').innerHTML = `<b>${sue ? '🍀 Suerte' : '📮 Imprevisto'}</b><p>${esc(d.card.t)}</p>`;
        setTimeout(() => cardEl.classList.add('flip'), 350);
      } else cardEl.className = 'vdcard';
    }
  }
  // ficha de propiedad al caer
  const deed = $('vddeed');
  if (d.tp === 'buy' && p) { vdSet('vddeed', vdDeedHtml(p.pos, false), 'b' + p.pos); deed.classList.add('show'); }
  else { deed.classList.remove('show'); }
  if (!vd.useGL) $('vddice').classList.toggle('hide', !!d.card || d.tp === 'buy');
}

// ---------- ventanas (ficha, propiedades, intercambio) ----------
function vdModal(kind, arg) { vd.modal = { kind, arg }; if (vd.useGL) VG.select(kind === 'card' ? arg : -1); vdModalRender(); }
function vdModalClose() { const m = $('vdmodal'); if (m) m.remove(); vd.modal = null; vd.tr = null; if (vd.useGL) VG.select(-1); }
function vdShell(inner) {
  let m = $('vdmodal');
  if (!m) {
    m = document.createElement('div'); m.id = 'vdmodal'; m.onclick = (e) => { if (e.target === m) vdModalClose(); }; document.body.appendChild(m);
    // el casillero 3D se abre en pointerup; en táctil el "click" posterior caía sobre esta ventana recién creada y la cerraba (o apretaba un botón de la ficha): se ignora un instante
    m.style.pointerEvents = 'none'; setTimeout(() => { if (m.isConnected) m.style.pointerEvents = ''; }, 450);
  }
  const html = `<div class="vdsheet">${inner}</div>`;
  if (m._h === html) return; // el server manda estado seguido: si la ventana no cambió no se redibuja (se perdían toques, el scroll y se repetía la animación)
  const sh = m.querySelector('.vdsheet'), sc = m.querySelector('.vdscroll'), a = sh ? sh.scrollTop : 0, b = sc ? sc.scrollTop : 0, first = !sh;
  m._h = html; m.innerHTML = html;
  if (!first) { const n = m.querySelector('.vdsheet'), c = m.querySelector('.vdscroll'); n.style.animation = 'none'; n.scrollTop = a; if (c) c.scrollTop = b; }
}
function vdModalRender() {
  const m = vd.modal, d = VD;
  if (!m || !d) return;
  if (m.kind === 'trade') return; // el formulario de intercambio no se redibuja solo (perdería lo escrito)
  if (!d.players[d.you] || !d.players[d.you].alive && m.kind !== 'card') return vdModalClose();
  if (m.kind === 'card') {
    const sq = m.arg, s = vd.board[sq], o = d.own[sq], can = d.can || { build: [], sell: [], mort: [], unmort: [] };
    let own = '';
    if (['prop', 'trans', 'serv'].includes(s.t)) {
      own = o < 0 ? '<div class="vdown-l">Sin dueño</div>' : `<div class="vdown-l">${vdPawnHtml(d.players[o].col, true)} Dueño: <b>${esc(d.players[o].name)}</b>${d.mort[sq] ? ' · <span class="lose">hipotecada</span>' : ''}${d.lvl[sq] ? ` · ${d.lvl[sq] >= 5 ? 'edificio grande' : d.lvl[sq] + ' casa' + (d.lvl[sq] > 1 ? 's' : '')}` : ''}</div>`;
      if (o === d.you) own += vdOwnerBtns(sq, can);
    }
    vdShell(vdDeedHtml(sq, true) + own + `<div class="btns"><button class="sec" onclick="vdModalClose()">Cerrar</button></div>`);
  } else if (m.kind === 'props') {
    const mineSq = [...Array(40).keys()].filter((k) => d.own[k] === d.you), can = d.can || { build: [], sell: [], mort: [], unmort: [] };
    const groups = [...new Set(mineSq.map((k) => vd.board[k].g || vd.board[k].t))];
    const rows = groups.map((g) => {
      const sqs = mineSq.filter((k) => (vd.board[k].g || vd.board[k].t) === g), isG = !!vd.groups[g];
      const full = isG && vd.board.filter((s) => s.g === g).length === sqs.length;
      return `<div class="vdgrp"><div class="gh" style="--gc:${isG ? vd.groups[g].c : '#8d8466'}">${isG ? 'Barrio ' + esc(vd.groups[g].n) : g === 'trans' ? 'Transportes' : 'Servicios'}${full ? ' · <em>completo ✔</em>' : ''}</div>${sqs.map((k) => `<div class="vdpr2"><span>${vdSq(k)}${d.lvl[k] ? ' ' + (d.lvl[k] >= 5 ? '🏢' : '🏠'.repeat(d.lvl[k])) : ''}${d.mort[k] ? ' <em class="lose">hipotecada</em>' : ''}</span>${vdOwnerBtns(k, can, true)}</div>`).join('')}</div>`;
    }).join('') || '<div class="idle">Todavía no tenés propiedades.</div>';
    const p = d.players[d.you];
    vdShell(`<h3 class="serif gold">🏘️ Mis propiedades</h3><div class="me">Efectivo ${vm(p.cash)} · Patrimonio ${vm(p.net)}</div>${d.can ? '' : '<div class="me">Esperá a que termine la jugada para construir o hipotecar.</div>'}<div class="vdscroll">${rows}</div>
      <div class="btns"><button class="sec" onclick="vdModalClose()">Cerrar</button>${d.cur === d.you && !p.auto && ['roll', 'buy', 'post', 'debt'].includes(d.tp) ? '<button class="no sm" onclick="vdModalClose();vdSurrender()">🏳️ Rendirme</button>' : ''}</div>`);
  }
}
function vdOwnerBtns(sq, can, small) {
  const s = vd.board[sq], g = s.g && vd.groups[s.g], b = (a, label, ok) => `<button class="${small ? 'sec sm' : 'sec'}" onclick="Snd.click();vdAct('${a}',{sq:${sq}})" ${ok ? '' : 'disabled'}>${label}</button>`;
  let h = '';
  if (s.t === 'prop') h += b('build', `＋ ${vm(g.h)}`, can.build.includes(sq)) + b('sell', `− +${vm(g.h / 2)}`, can.sell.includes(sq));
  h += VD.mort[sq] ? b('unmortgage', `Deshipotecar −${vm(vd.unmort[sq])}`, can.unmort.includes(sq)) : b('mortgage', `Hipotecar +${vm(s.p / 2)}`, can.mort.includes(sq));
  return `<div class="vdobtn">${h}</div>`;
}

// ---- intercambio ----
const vdTradeable = (k) => { const s = vd.board[k]; return s.t !== 'prop' || !vd.board.some((x, j) => x.g === s.g && VD.lvl[j] > 0); };
function vdTradeOpen(to) {
  const d = VD, others = d.players.map((p, k) => k).filter((k) => k !== d.you && d.players[k].alive);
  if (!d.players[d.you] || !d.players[d.you].alive) return;
  if (!others.length) return toast('No hay con quién negociar');
  vd.tr = { to: to !== undefined ? to : others[0], give: new Set(), get: new Set() };
  vd.modal = { kind: 'trade' };
  vdTradeRender();
}
function vdTradeRender(keep) {
  const d = VD, t = vd.tr, cg = keep ? ($('vtcg') || {}).value : '', cr = keep ? ($('vtcr') || {}).value : '';
  const mineSq = [...Array(40).keys()].filter((k) => d.own[k] === d.you), theirSq = [...Array(40).keys()].filter((k) => d.own[k] === t.to);
  const chip = (k, set, side) => `<button class="vdchip ${set.has(k) ? 'sel' : ''}" ${vdTradeable(k) ? '' : 'disabled'} onclick="vdTradeTog('${side}',${k})" style="--gc:${vd.board[k].g ? vd.groups[vd.board[k].g].c : '#c9bfa0'}">${vd.board[k].ic} ${esc(vd.board[k].ab)}</button>`;
  vdShell(`<h3 class="serif gold">🤝 Intercambio</h3>
    <select onchange="vdTradeTo(+this.value)">${d.players.map((p, k) => (k !== d.you && p.alive ? `<option value="${k}" ${k === t.to ? 'selected' : ''}>${esc(p.name)}${p.bot ? ' 🤖' : ''}</option>` : '')).join('')}</select>
    <div class="vdscroll"><div class="vdtcol"><b>Das</b><div class="vdchips">${mineSq.map((k) => chip(k, t.give, 'give')).join('') || '<i>sin propiedades</i>'}</div><label>+ plata $<input id="vtcg" type="number" inputmode="numeric" min="0" max="${d.players[d.you].cash}" value="${cg || ''}" placeholder="0" oninput="vdTradeSum()"></label></div>
    <div class="vdtcol"><b>Pedís</b><div class="vdchips">${theirSq.map((k) => chip(k, t.get, 'get')).join('') || '<i>sin propiedades</i>'}</div><label>+ plata $<input id="vtcr" type="number" inputmode="numeric" min="0" max="${d.players[t.to].cash}" value="${cr || ''}" placeholder="0" oninput="vdTradeSum()"></label></div>
    <div class="me">Las propiedades de un barrio con construcciones no se pueden negociar.</div></div>
    <div class="vdsum" id="vtsum"></div>
    <div class="btns"><button onclick="vdTradeSend()">Enviar oferta</button><button class="sec" onclick="vdModalClose()">Cancelar</button></div>`);
  vdTradeSum();
}
// resumen en vivo de lo que se ofrece y lo que se pide
function vdTradeSum() {
  const el = $('vtsum'), t = vd.tr; if (!el || !t) return;
  const n = (id) => Math.max(0, Math.trunc(+(($(id) || {}).value || 0))), side = (set, cash) => [cash ? `<b>${vm(cash)}</b>` : '', ...[...set].map(vdSq)].filter(Boolean).join(' ') || '<i>nada</i>';
  el.innerHTML = `<div><em>Das</em> ${side(t.give, n('vtcg'))}</div><div class="arr">⇄</div><div><em>Pedís</em> ${side(t.get, n('vtcr'))}</div>`;
}
function vdTradeTog(side, k) { const s = vd.tr[side]; s.has(k) ? s.delete(k) : s.add(k); Snd.click(); vdTradeRender(true); }
function vdTradeTo(k) { vd.tr = { to: k, give: vd.tr.give, get: new Set() }; vdTradeRender(true); }
async function vdTradeSend() {
  const t = vd.tr, n = (id) => Math.max(0, Math.trunc(+($(id).value || 0)));
  const j = await vdAct('trade', { to: t.to, give: { cash: n('vtcg'), props: [...t.give] }, get: { cash: n('vtcr'), props: [...t.get] } });
  if (j) { Snd.chip(); vdModalClose(); toast('Oferta enviada'); }
}

registerGame({
  k: 'vida', cls: 'vida', ic: '🎲', t: 'La Vida', d: 'Propiedades, alquileres y dados · 2 a 8 con bots', go: 'enterVida()', screen: vdScreen, poll: vdPoll,
  manual: {
    ic: '🎲', t: 'La Vida', s: [
      { h: 'Objetivo', p: [
        'Juego de tablero para 2 a 8 jugadores (humanos y bots 🤖). Cada uno arranca con plata de juego (por defecto $1.500; el host puede elegir $1.000 o $2.500) y un peón en la Salida. Esa plata es solo del juego: NO es tu saldo 🪙.',
        'Comprás propiedades, cobrás alquileres, construís y arruinás a los rivales. Gana el último jugador solvente. Si el host puso un límite de rondas, al terminar la última ronda gana quien tenga más patrimonio (efectivo + propiedades + construcciones).'] },
      { h: 'Cómo se juega un turno', p: [
        'En tu turno tirás dos dados y avanzás esa cantidad de casilleros (el tablero tiene 40, en círculo). Si pasás por la Salida o caés en ella cobrás $200.',
        'Si sacás dobles, jugás tu casillero y tirás de nuevo. Si sacás dobles tres veces seguidas, vas preso sin mover.',
        'Después de caer, podés construir, vender, hipotecar y negociar; cuando terminás tocás “Terminar turno”.',
        'Caer en una propiedad sin dueño: la podés comprar al precio de la ficha o rechazarla. Si la rechazás queda libre (no hay subasta) y la puede comprar quien caiga ahí después. Caer en una propiedad ajena: pagás el alquiler al dueño.'] },
      { h: 'El tablero en 3D', p: [
        'Los dados ruedan y rebotan sobre la mesa y siempre terminan mostrando lo que sorteó el server. Los peones saltan casillero por casillero; cada uno tiene color, número y forma (para distinguirlos sin depender del color).',
        'La cámara sigue al peón que se mueve y se acerca cuando hay que decidir una compra; el botón 🎥 la deja fija en la vista general. Los barrios completos brillan en dorado, las casas y edificios crecen al construir y las hipotecadas se ven rayadas con un candado. Las monedas viajan de quien paga a quien cobra, y el dinero de cada jugador sube o baja en su tarjeta.',
        'Si tu celular no tiene WebGL se usa un tablero plano en perspectiva con las mismas reglas. Si el 3D va lento o el celular se calienta, en 🔊 → Gráficos elegí “Liviana” (menos resolución y sin sombras) o “Sin 3D”: el tablero se rearma al instante y la partida sigue igual. En “Automática” pasa solo a liviana si detecta que va lento.'] },
      { h: 'Casilleros', tbl: [
        ['Salida', 'Cobrás $200 al pasar o caer'],
        ['Propiedades (22)', '8 barrios de colores: Sur, Oeste, Centro, Villas, Norte, Histórico, Costa y Premium (de $60 a $400)'],
        ['Transportes (4)', 'Tren Sarmiento, Subte A, Colectivo 60 y Tren Roca: alquiler $25 / $50 / $100 / $200 según cuántos tenga el dueño'],
        ['Servicios (2)', 'Usina de Luz y Agua Corriente: 4 × los dados con uno, 10 × los dados con los dos'],
        ['Impuestos (2)', 'Monotributo $200 e Impuesto al lujo $100, al banco'],
        ['Suerte / Imprevisto (6)', 'Sacás una carta del mazo correspondiente (16 cartas cada uno)'],
        ['Comisaría', 'Solo de visita si caés ahí; es la cárcel si estás preso'],
        ['Operativo: ¡preso!', 'Vas directo a la comisaría sin cobrar la Salida'],
        ['Feriado largo', 'Descanso: no pasa nada']] },
      { h: 'Alquileres y construcción', p: [
        'El alquiler de cada propiedad está en su ficha (tocá cualquier casillero para verla). Si un jugador tiene TODO el barrio y ninguna propiedad construida, el alquiler base se duplica.',
        'Con el barrio completo podés construir hasta 4 casas y después 1 edificio grande por propiedad. Se construye parejo: nunca puede haber más de un nivel de diferencia entre las propiedades del barrio. Cada nivel cuesta lo que dice la ficha (por barrio: $50, $100, $150 o $200).',
        'Vender una construcción te da la mitad de lo que costó, también parejo (primero la más construida). Hipotecar una propiedad te da la mitad de su precio; mientras está hipotecada no cobra alquiler y no se puede construir en el barrio. Para deshipotecar pagás el valor de la hipoteca más 10%. Para hipotecar tenés que vender antes las construcciones del barrio.'] },
      { h: 'Cárcel', p: [
        'Vas preso si caés en “Operativo: ¡preso!”, si te sale una carta de ir preso o si sacás tres dobles seguidos. Vas a la comisaría y tu turno termina.',
        'Para salir, en tu turno podés: pagar $50 y tirar normalmente, usar una carta de “salir libre” o intentar sacar dobles. Con dobles salís y avanzás esos casilleros (sin tirar de nuevo). Si fallás tres turnos seguidos, pagás $50 y avanzás lo que salió.',
        'Preso seguís cobrando alquileres, construyendo y negociando.'] },
      { h: 'Cartas de Suerte e Imprevisto', p: [
        'Hay cobros, pagos, avanzar hasta un casillero (cobrando la Salida si pasás), retroceder 3 lugares, ir al próximo transporte (si tiene dueño pagás el doble) o servicio (10 × dados), reparaciones (por casa y por edificio) e ir preso.',
        'La carta de “salir libre” se guarda hasta que la uses y después vuelve al mazo. Si quebrás con una, pasa a quien te cobra o vuelve al mazo.'] },
      { h: 'Intercambios', p: [
        'Podés ofrecerle a otro jugador (tocá su nombre o 🤝 Intercambio) propiedades y plata a cambio de las suyas. Tiene una oferta pendiente por vez; el otro la acepta o la rechaza (los bots contestan solos, y eligen con criterio). Cuando se acepta, el server revisa que todo siga siendo cierto: dueños, plata y que no haya construcciones en esos barrios.',
        'Las propiedades hipotecadas se pueden negociar y siguen hipotecadas. Las construcciones nunca se negocian: hay que venderlas antes.'] },
      { h: 'Quiebra y victoria', p: [
        'Si te toca pagar más de lo que tenés, tenés que juntar plata vendiendo construcciones o hipotecando; apenas te alcanza, se paga solo. Si aun vendiendo y hipotecando todo no llegás, quebrás al instante.',
        'Al quebrar con deuda a otro jugador, tus construcciones se venden al banco a la mitad y todo tu dinero y tus propiedades (con su hipoteca) pasan a ese jugador. Si le debías al banco, tus propiedades quedan libres. También podés rendirte en tu turno.',
        'Gana el último jugador que queda. Si quedan solo bots, la partida termina y gana el más rico.'] },
      { h: 'Apuesta', p: [
        'El host puede fijar una apuesta en el lobby. Cada humano la pone al empezar (se descuenta de su saldo 🪙); el pozo es la apuesta × la cantidad total de jugadores (los bots son “la casa” y ponen su parte). El ganador se lleva todo el pozo; si gana un bot, se lo queda la casa.',
        'Si el host cancela la partida, se devuelven todas las apuestas. No se puede entrar ni salir con la partida en curso.'] },
      { h: 'Tiempos', p: [
        'Tenés 60 segundos para cada decisión (tirar, comprar, terminar el turno, juntar plata). Si no jugás: tira los dados, no compra, paga lo que debe (vendiendo e hipotecando si hace falta) y termina el turno. Tras 3 tiempos agotados seguidos, un bot juega por vos hasta que toques “Volver a jugar”.',
        'La partida se guarda en el server: si se reinicia, sigue donde estaba.'] },
      { h: 'Voces', p: [
        'Una voz va contando lo importante: quién tira los dados, qué sacó, compras, alquileres e impuestos (con monto y a quién), cárcel, sueldo, cartas, construcciones, hipotecas, intercambios, quiebras y el ganador. Las podés bajar o apagar desde 🔊 (arriba): “Voces” regula solo la voz; los efectos son aparte.'] },
      { h: 'Se puede', ok: [
        'Tocar cualquier casillero (en el tablero 3D también) para ver su ficha, y desde ahí construir, vender o hipotecar lo tuyo.',
        'Construir, vender, hipotecar y negociar también en el turno de otro (menos mientras se mueven los peones).',
        'Rechazar una compra y quedarte con la plata.',
        'Salir de la cárcel pagando $50, con una carta o sacando dobles.',
        'Rendirte en tu turno.',
        'Jugar con bots y con un límite de rondas para que no se haga eterna.'] },
      { h: 'No se puede', no: [
        'Comprar una propiedad en la que no caíste, o jugar fuera de tu turno.',
        'Construir sin tener todo el barrio, con una propiedad del barrio hipotecada, ni de forma despareja.',
        'Hipotecar una propiedad con construcciones en su barrio.',
        'Negociar construcciones ni propiedades de barrios con construcciones.',
        'Gastar más plata de juego de la que tenés (hay que juntar antes lo que debés).',
        'Entrar o salir de la partida mientras está en curso.',
        'Apostar más de lo que tenés en tu saldo 🪙.'] },
    ],
  },
});
