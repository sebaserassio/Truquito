// Pantalla de Dibuja y adivina. Canvas fijo de 1000x750 (coordenadas logicas), escalado por CSS.
// El DOM de la partida se construye una vez; los mensajes del server solo actualizan partes.
let D = null;
const COLORS = ['#1c1917', '#e11d48', '#f97316', '#facc15', '#22c55e', '#14b8a6', '#0ea5e9', '#2563eb', '#7c3aed', '#db2777', '#92400e', '#94a3b8'];
const PAPER = '#fffdf6'; // color del "borrador" en la red: se dibuja como goma (borra hasta el papel)
const DR_IC = {
  pen: '<svg viewBox="0 0 24 24"><path d="M4 20l1-4L16.5 4.5a2 2 0 0 1 3 3L8 19l-4 1z"/><path d="M14 7l3 3"/></svg>',
  eraser: '<svg viewBox="0 0 24 24"><path d="M8 20h12"/><path d="M5 13l8-8a2 2 0 0 1 3 0l3 3a2 2 0 0 1 0 3l-8 8H9l-4-4a1.5 1.5 0 0 1 0-2z"/><path d="M9 9l6 6"/></svg>',
  undo: '<svg viewBox="0 0 24 24"><path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 13h10l1-13"/><path d="M10 11v6M14 11v6"/></svg>',
};
const SIZES = [6, 14, 30];
const dw = { ctx: null, chunks: [], last: new Map(), color: COLORS[0], size: SIZES[0], eraser: false, buf: [], sid: 0, flushT: 0, q: Promise.resolve(), ver: 0, mode: '', deadline: 0, lastMsg: 0, drawing: false, key: '', chatN: 0, tickS: -1, timer: 0, wkey: '', ovKey: '', pkey: '', chatSig: '', armClear: 0 };

function enterDr() {
  D = null; joinTried = false; dw.mode = ''; dw.chunks = []; dw.key = ''; dw.chatN = 0; Voice.reset('dr');
  screen = 'dr'; render();
  openStream('dr', '/dr/events?id=' + id, drApply, { sync: drSync, stroke: drStroke, clear: () => { dw.chunks = []; dw.ver++; drRedraw(); } });
  clearInterval(dw.timer); dw.timer = setInterval(drTick, 250);
}

function drApply(d) {
  dw.lastMsg = performance.now();
  const prev = D; D = d;
  Voice.feed('dr', d.say);
  dw.deadline = d.left != null ? performance.now() + d.left : 0;
  if (!d.joined && d.phase === 'lobby' && !joinTried) { joinTried = true; api('/dr/act', { a: 'join' }); }
  if (prev) {
    if (d.phase === 'drawing' && prev.phase !== 'drawing') Snd.bell();
    if (d.phase === 'reveal' && prev.phase !== 'reveal') (d.recap && d.recap.nobody ? Snd.lose() : Snd.win());
    const g = (x) => x.players.filter((p) => p.guessed).length;
    if (d.phase === 'drawing' && g(d) > g(prev)) {
      const mine = d.you >= 0 && d.players[d.you].guessed && !(prev.you >= 0 && prev.players[prev.you].guessed);
      d.players.forEach((p, i) => { if (p.guessed && !(prev.players[i] && prev.players[i].guessed)) drBubble(p.name, p.gain, i === d.you); });
      if (mine) { Snd.bigwin(); Snd.vib([60, 40, 120]); celebrate(18); } else Snd.tone(1175, 0.18, 'triangle', 0.08);
    }
    if (d.phase === 'over' && prev.phase !== 'over') {
      if (d.final && d.you >= 0 && d.final.winners.includes(d.players[d.you].name)) { Snd.bigwin(); Snd.vib([60, 40, 60, 40, 160]); celebrate(40); } else Snd.win();
    }
  }
  render();
}
POLLS.dr = async () => {
  if (performance.now() - dw.lastMsg < 2500) return;
  const r = await fetch(`/dr/state?id=${id}&since=${dw.chunks.length}&ver=${dw.ver}`, { cache: 'no-store' });
  const d = await r.json();
  if (D && !D.isDrawer || !D) {
    if (d.reset) { dw.chunks = []; drRedraw(); }
    for (const c of d.chunks) drPush(c);
  }
  dw.ver = d.ver;
  drApply(d);
};

// ---------- trazos ----------
// El lienzo es transparente sobre el papel (CSS): la goma (color PAPER en la red) borra con destination-out.
function drCtx() { const cv = $('board'); dw.ctx = cv ? cv.getContext('2d') : null; return dw.ctx; }
function drPaper() { const x = drCtx(); if (!x) return; x.globalCompositeOperation = 'source-over'; x.clearRect(0, 0, 1000, 750); }
function drLine(c, w, a, b) {
  const x = dw.ctx; if (!x) return;
  x.globalCompositeOperation = c === PAPER ? 'destination-out' : 'source-over';
  x.strokeStyle = c; x.lineWidth = w; x.lineCap = 'round'; x.lineJoin = 'round';
  x.beginPath(); x.moveTo(a[0], a[1]); x.lineTo(b[0], b[1]); x.stroke();
}
function drDraw(ch) {
  let last = dw.last.get(ch.sid);
  for (const p of ch.p) { drLine(ch.c, ch.w, last || p, p); last = p; }
  dw.last.set(ch.sid, last);
}
function drPush(ch) {
  if (ch.op === 'clear') { dw.chunks = []; dw.ver++; return drRedraw(); }
  if (ch.op === 'undo') { dw.chunks = dw.chunks.filter((c) => c.sid !== ch.sid); dw.ver++; return drRedraw(); }
  dw.chunks.push(ch); drDraw(ch);
}
function drRedraw() { drPaper(); dw.last.clear(); for (const c of dw.chunks) drDraw(c); }
function drSync(m) { dw.chunks = m.chunks.slice(); dw.ver = m.ver; dw.last.clear(); if (drCtx()) drRedraw(); }
function drStroke(ch) { if (D && D.isDrawer) return; drPush(ch); }

function drSend(body) {
  dw.q = dw.q.then(() => fetch('/dr/stroke', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, ...body }) }).catch(() => {}));
}
function drFlush(end) {
  clearTimeout(dw.flushT); dw.flushT = 0;
  if (!dw.buf.length) return;
  const ch = { sid: dw.sid, c: dw.eraser ? PAPER : dw.color, w: dw.eraser ? dw.size * 1.6 : dw.size, p: dw.buf };
  dw.buf = [];
  dw.chunks.push(ch); drSend(ch);
}
function drPt(e) {
  const r = $('board').getBoundingClientRect();
  return [Math.round(((e.clientX - r.left) / r.width) * 1000), Math.round(((e.clientY - r.top) / r.height) * 750)];
}
function drBind() {
  const cv = $('board');
  cv.onpointerdown = (e) => {
    if (!D || !D.isDrawer || D.phase !== 'drawing') return;
    e.preventDefault(); cv.setPointerCapture(e.pointerId);
    dw.drawing = true; dw.sid = (Date.now() % 100000000) * 10 + (dw.chunks.length % 10); dw.last.delete(dw.sid);
    const p = drPt(e), c = dw.eraser ? PAPER : dw.color, w = dw.eraser ? dw.size * 1.6 : dw.size;
    dw.buf = [p]; drLine(c, w, p, p); dw.last.set(dw.sid, p);
    dw.flushT = setTimeout(drFlush, 60);
  };
  cv.onpointermove = (e) => {
    if (!dw.drawing) return;
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    const c = dw.eraser ? PAPER : dw.color, w = dw.eraser ? dw.size * 1.6 : dw.size;
    for (const ev of evs.length ? evs : [e]) {
      const p = drPt(ev), last = dw.last.get(dw.sid);
      if (last && Math.abs(p[0] - last[0]) + Math.abs(p[1] - last[1]) < 2) continue;
      drLine(c, w, last || p, p); dw.last.set(dw.sid, p); dw.buf.push(p);
    }
    if (!dw.flushT) dw.flushT = setTimeout(drFlush, 60);
  };
  const up = () => { if (!dw.drawing) return; dw.drawing = false; drFlush(true); };
  cv.onpointerup = up; cv.onpointercancel = up;
}
const drTap = () => { Snd.click(); Snd.vib(8); };
function drUndo() {
  drFlush();
  if (!dw.chunks.length) return drTap();
  const sid = dw.chunks[dw.chunks.length - 1].sid;
  dw.chunks = dw.chunks.filter((c) => c.sid !== sid); dw.ver++; drRedraw(); drTap();
  drSend({ op: 'undo' });
}
function drClear() { // dos toques (el primero arma, el segundo borra) para no perder el dibujo sin querer
  if (!dw.armClear) { dw.armClear = setTimeout(() => { dw.armClear = 0; drTools(); }, 2200); drTap(); return drTools(); }
  clearTimeout(dw.armClear); dw.armClear = 0;
  drFlush(); dw.chunks = []; dw.ver++; drRedraw(); Snd.click(); Snd.vib([12, 30, 12]); drTools(); drSend({ op: 'clear' });
}
function drColor(c) { dw.color = c; dw.eraser = false; drTap(); drTools(); }
function drSize(s) { dw.size = s; drTap(); drTools(); }
function drEraser(on) { dw.eraser = on; drTap(); drTools(); }
function drTools() {
  const el = $('drtools'); if (!el) return;
  const sizeBtn = (s, i) => `<button class="sz ${dw.size === s ? 'sel' : ''}" onclick="drSize(${s})" aria-label="Grosor ${i + 1}"><i style="width:${5 + s * 0.52}px;height:${5 + s * 0.52}px"></i></button>`;
  el.innerHTML = `<div class="swatches">${COLORS.map((c) => `<button class="sw ${!dw.eraser && dw.color === c ? 'sel' : ''}" style="--c:${c}" onclick="drColor('${c}')" aria-label="Color"></button>`).join('')}</div>
    <div class="trow"><div class="szs">${SIZES.map(sizeBtn).join('')}</div>
    <div class="tgrp"><button class="tb ${dw.eraser ? '' : 'sel'}" onclick="drEraser(false)" aria-label="Lápiz">${DR_IC.pen}</button><button class="tb ${dw.eraser ? 'sel' : ''}" onclick="drEraser(true)" aria-label="Goma">${DR_IC.eraser}</button></div>
    <div class="tgrp"><button class="tb" onclick="drUndo()" aria-label="Deshacer">${DR_IC.undo}</button><button class="tb ${dw.armClear ? 'arm' : ''}" onclick="drClear()" aria-label="Borrar todo">${dw.armClear ? '¿Seguro?' : DR_IC.trash}</button></div></div>`;
}

// ---------- pantallas ----------
const drAct = (a, extra = {}) => api('/dr/act', { a, ...extra });
async function drGuess() {
  const i = $('drin'); const t = i.value.trim(); if (!t) return;
  i.value = ''; i.focus();
  await drAct('guess', { text: t });
}
function drPick(i) { if (!D || !D.options || !D.options[i]) return; Snd.click(); Snd.vib(10); drAct('choose', { word: D.options[i] }); }
async function leaveDr() { const j = await drAct('leave'); if (j) { clearInterval(dw.timer); home(); } }
const drGo = () => { clearInterval(dw.timer); home(); };

SCREENS.dr = (app) => {
  if (!D) return (app.innerHTML = '<div class="lobby">Conectando…</div>');
  const mode = D.phase === 'lobby' || !D.joined ? 'lobby' : 'game';
  if (mode === 'lobby') { dw.mode = 'lobby'; return drLobby(app); }
  if (dw.mode !== 'game' || !$('board')) drBuild(app);
  drUpdate();
};

function drLobby(app) {
  const ae = document.activeElement;
  if (ae && ae.tagName === 'INPUT' && app.contains(ae)) return;
  let a = '', b = '';
  if (!D.joined) b = D.phase !== 'lobby' ? `<div class="box idle">Hay una partida en curso. Esperá a que termine.</div><button class="sec" onclick="home()">Inicio</button>` : `<div class="idle">Entrando…</div>`;
  else {
    a = `<div class="box pbox"><div class="ph"><b class="serif">Jugadores</b><span class="cnt">${D.players.length}/12</span></div>
      <div class="pgrid">${D.players.map((p, i) => `<div class="pj ${p.online ? '' : 'off'}" style="--i:${i}">${avatar(p.name, 'lg')}${i === 0 ? '<span class="hc" title="Host">👑</span>' : ''}<span class="pjn">${esc(p.name)}</span></div>`).join('')}${D.players.length < 12 ? '<div class="pj wait"><span class="av lg ghost">?</span><span class="pjn">esperando…</span></div>' : ''}</div></div>
      <div class="box how"><b class="serif">Cómo se juega</b><div class="steps"><div><i>1</i>Por turno, uno dibuja una palabra.</div><div><i>2</i>El resto escribe para adivinarla: cuanto antes, más puntos.</div><div><i>3</i>Cada uno dibuja ${D.rounds} vez${D.rounds > 1 ? 'es' : ''}.</div></div></div>`;
    if (D.host) {
      const bets = [0, 10, 50, 100, 500, 1000]; if (!bets.includes(D.bet)) bets.push(D.bet);
      b = `<select onchange="drAct('rounds',{n:+this.value})">${[1, 2, 3].map((n) => `<option value="${n}" ${n === D.rounds ? 'selected' : ''}>${n} ronda${n > 1 ? 's' : ''} (cada uno dibuja ${n})</option>`).join('')}</select>
        <select onchange="drAct('bet',{amount:+this.value})">${bets.map((x) => `<option value="${x}" ${x === D.bet ? 'selected' : ''}>${x ? `Apuesta: 🪙 ${fmt(x)} c/u (gana el de más puntos)` : 'Sin apuesta'}</option>`).join('')}</select>
        <button class="big" onclick="drAct('start')" ${D.players.length >= 2 ? '' : 'disabled'}>${D.players.length >= 2 ? 'Empezar' : 'Esperando jugadores (mín. 2)…'}</button>`;
    } else b = `<div class="box idle">${D.bet ? `Apuesta: 🪙 ${fmt(D.bet)} c/u<br>` : ''}Esperando que el host empiece<span class="dots"><i></i><i></i><i></i></span></div>`;
    b += `<button class="sec" onclick="leaveDr()">Salir</button>`;
  }
  app.innerHTML = hdr(D.balance) + `<div class="lobby drlobby">${ttl('✏️', 'Dibuja y adivina')}<div class="lsplit"><div class="la">${a}</div><div class="lb">${b}</div></div></div>`;
}

function drBuild(app) {
  dw.mode = 'game'; dw.key = ''; dw.chatN = 0; dw.wkey = ''; dw.ovKey = ''; dw.pkey = ''; dw.chatSig = ''; dw.fkey = ''; dw.tickK = '';
  const C = 2 * Math.PI * 19;
  app.innerHTML = `<div id="dr" class="split draw"><div id="drhdr" style="order:-1;grid-column:1/-1"></div>
    <div class="sa"><div class="board o3" id="drboard"><div class="paper"><canvas id="board" width="1000" height="750"></canvas></div><div class="bubs" id="drbubs"></div><div class="over" id="drover"></div></div><div class="final o3" id="drfinal"></div></div>
    <div class="sb">
      <div class="status o1"><div class="ring" id="drring"><svg viewBox="0 0 44 44" aria-hidden="true"><circle class="rb" cx="22" cy="22" r="19"/><circle class="rf" id="drrf" cx="22" cy="22" r="19" stroke-dasharray="${C.toFixed(2)}" stroke-dashoffset="0"/></svg><b id="drsec"></b></div>
        <div class="sinfo"><div id="drinfo" class="t1"></div><div id="drsub" class="t2"></div></div></div>
      <div class="wordbar o2" id="drword"></div>
      <div class="scores o5" id="drscores"></div>
      <div class="chat o6" id="drchat"></div>
      <div class="dock" id="drdock"><div class="tools" id="drtools"></div><div class="guessrow" id="drguess"><input id="drin" placeholder="Tu respuesta…" maxlength="40" autocomplete="off" enterkeyhint="send" onkeydown="if(event.key==='Enter')drGuess()"><button onclick="drGuess()">Enviar</button></div><div class="me" id="drnote"></div></div>
    </div></div>`;
  dw.ringC = C;
  drCtx(); drPaper(); dw.last.clear(); for (const c of dw.chunks) drDraw(c);
  drBind(); drTools();
}

// palabra: guiones que se van llenando (cada letra revelada aparece con un giro), o la palabra del dibujante
function drWord() {
  const w = $('drword');
  const drawerName = D.drawer >= 0 && D.players[D.drawer] ? D.players[D.drawer].name : '';
  if (D.phase === 'drawing' && !D.isDrawer && D.mask) {
    const key = 'm' + D.turn + ':' + D.mask.length;
    const fresh = dw.wkey !== key;
    if (fresh) { dw.wkey = key; w.className = 'wordbar o2'; w.innerHTML = [...D.mask].map((c) => (c === ' ' ? '<span class="gap"></span>' : '<span class="lt"></span>')).join(''); }
    [...D.mask].forEach((c, i) => {
      if (c === ' ') return;
      const el = w.children[i], shown = c === '_' ? '' : c.toUpperCase();
      if (el.textContent === shown) return;
      el.textContent = shown; el.classList.toggle('on', !!shown);
      if (shown && !fresh) { el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); Snd.tone(1480, 0.14, 'triangle', 0.06); }
    });
    return;
  }
  const key = ['w', D.phase, D.turn, D.isDrawer, D.phase === 'drawing' ? D.word : ''].join(':');
  if (dw.wkey === key) return;
  dw.wkey = key;
  if (D.phase === 'choosing') { w.className = 'wordbar o2 info'; w.innerHTML = D.isDrawer ? '<span>Los demás van a ver tu dibujo en vivo</span>' : `<span>Adiviná lo que dibuje ${esc(drawerName)}</span>`; }
  else if (D.phase === 'drawing' && D.isDrawer) { w.className = 'wordbar o2 mine'; w.innerHTML = `<div class="myword"><small>Tu palabra</small><b>${esc(D.word)}</b></div>`; }
  else { w.className = 'wordbar o2'; w.innerHTML = ''; }
}

// carteles encima del lienzo: elección de palabra (3 cartas) y cierre de turno
function drOverlay() {
  const ov = $('drover');
  let key = '';
  if (D.phase === 'choosing') key = 'c:' + D.turn + ':' + D.isDrawer;
  else if (D.phase === 'reveal' && D.recap) key = 'r:' + D.turn;
  if (key === dw.ovKey) return;
  dw.ovKey = key;
  if (!key) { ov.classList.remove('show'); return; }
  const drawerName = D.drawer >= 0 && D.players[D.drawer] ? D.players[D.drawer].name : '';
  if (D.phase === 'choosing') {
    ov.className = 'over show pick';
    ov.innerHTML = D.isDrawer
      ? `<div class="pk-t">¿Qué vas a dibujar?</div><div class="pk-row">${D.options.map((o, i) => `<button class="wcard" style="--i:${i}" onclick="drPick(${i})"><b>${esc(o)}</b><small>${o.replace(/ /g, '').length} letras${o.includes(' ') ? ' · ' + (o.split(' ').length) + ' palabras' : ''}</small></button>`).join('')}</div><div class="pk-s">Si no elegís, se toma la primera</div>`
      : `${avatar(drawerName, 'lg')}<div class="pk-t">${esc(drawerName)} está eligiendo</div><div class="pk-s">Preparate para adivinar<span class="dots"><i></i><i></i><i></i></span></div>`;
  } else {
    const r = D.recap;
    ov.className = 'over show rev';
    ov.innerHTML = `<div class="rv-l">${r.nobody ? 'Nadie la adivinó' : 'La palabra era'}</div><div class="rv-w">${[...r.word].map((c, i) => (c === ' ' ? '<span class="gap"></span>' : `<span class="lt on pop" style="--k:${i}">${esc(c.toUpperCase())}</span>`)).join('')}</div>
      <div class="rv-g">${r.nobody ? '<span class="gain no">Sin puntos este turno</span>' : r.gains.map((g, i) => `<span class="gain" style="--i:${i}">${avatar(g.name, 'sm')}${esc(g.name)} <b>+${g.pts}</b></span>`).join('')}</div>`;
  }
}

// podio final (reemplaza al lienzo cuando termina la partida)
function drFinal() {
  const fin = $('drfinal'), board = $('drboard');
  if (D.phase !== 'over' || !D.final) { fin.style.display = 'none'; board.style.display = ''; dw.fkey = ''; return; }
  board.style.display = 'none'; fin.style.display = 'block';
  if (dw.fkey === 'over') return;
  dw.fkey = 'over';
  const f = D.final, mine = D.you >= 0 && f.winners.includes(D.players[D.you].name);
  const top = f.ranking.slice(0, 3), rest = f.ranking.slice(3), order = [1, 0, 2].filter((i) => top[i]);
  fin.innerHTML = `<div class="fin-t serif">${f.winners.length > 1 ? '¡Empate!' : '¡Tenemos campeón!'}</div>
    <div class="podium big">${order.map((i) => { const r = top[i], win = f.winners.includes(r.name); return `<div class="pod p${i + 1}${win ? ' win' : ''}" style="--i:${i}">${win ? '<span class="crown">👑</span>' : ''}${avatar(r.name)}<b class="pn">${esc(r.name)}</b><span class="pb">${fmt(r.score)} pts</span><span class="step"><em>${i + 1}</em></span></div>`; }).join('')}</div>
    ${rest.length ? `<div class="rest">${rest.map((r, i) => `<div class="rrow"><span class="rn">${i + 4}</span>${avatar(r.name, 'sm')}<span class="rnm">${esc(r.name)}</span><span class="rbal">${fmt(r.score)} pts</span></div>`).join('')}</div>` : ''}
    ${f.payout ? `<div class="payout ${mine ? 'mine' : ''}">${mine ? '¡Cobraste' : 'Premio'} 🪙 ${fmt(f.payout)}${mine ? '!' : ''}</div>` : ''}
    <div class="btns">${D.host ? `<button onclick="drAct('reset')">Volver al lobby</button>` : ''}<button class="sec" onclick="drGo()">Inicio</button></div>`;
}

// burbuja flotante sobre el lienzo + confeti chico cuando alguien acierta
function drBubble(name, pts, mine) {
  const host = $('drbubs'), board = $('drboard'); if (!host || !board || screen !== 'dr') return;
  const b = document.createElement('div');
  b.className = 'bub' + (mine ? ' mine' : '');
  b.style.left = (12 + Math.random() * 46).toFixed(0) + '%';
  b.innerHTML = `${avatar(name, 'sm')}<span>${esc(name)} acertó</span><b>+${pts}</b>`;
  host.appendChild(b); setTimeout(() => b.remove(), 2100);
  while (host.children.length > 4) host.firstChild.remove();
  if (!mine && typeof window.confetti === 'function') {
    const r = board.getBoundingClientRect();
    window.confetti({ particleCount: 16, spread: 55, startVelocity: 20, gravity: 1.1, ticks: 70, scalar: 0.7, origin: { x: (r.left + r.width * 0.5) / innerWidth, y: (r.top + r.height * 0.85) / innerHeight }, colors: ['#f0cf6b', '#fff3c2', '#5ed17d', '#e11d48'], disableForReducedMotion: true });
  }
}

function drUpdate() {
  $('drhdr').innerHTML = hdr(D.balance);
  const isDrawing = D.phase === 'drawing';
  drWord(); drOverlay(); drFinal();
  const canGuess = isDrawing && !D.isDrawer && !D.players[D.you].guessed;
  const tools = D.isDrawer && isDrawing;
  $('drtools').style.display = tools ? '' : 'none';
  $('drguess').style.display = canGuess ? '' : 'none';
  $('board').style.cursor = tools ? 'crosshair' : 'default';
  const note = D.isDrawer ? (isDrawing ? 'Dibujá la palabra sin escribirla ni hablar' : '') : isDrawing && !canGuess ? '✅ ¡Adivinaste! Esperá a los demás' : '';
  const nt = $('drnote'); nt.textContent = note; nt.style.display = note ? '' : 'none';
  $('drdock').style.display = tools || canGuess || note ? '' : 'none';
  // jugadores: se arman una vez y después solo cambian puntos y estado (los puntos "suben" contando)
  const pk = D.players.map((p) => p.name).join('|'), sc = $('drscores');
  if (dw.pkey !== pk) {
    dw.pkey = pk;
    sc.innerHTML = D.players.map((p, i) => `<div class="pc" id="pc${i}">${avatar(p.name)}<i class="bdg"></i><div class="pt"><span class="pn">${esc(p.name)}</span><span class="pr"><b class="psc" data-v="${p.score}">${fmt(p.score)}</b><small class="pg"></small></span></div></div>`).join('');
  }
  const top = Math.max(0, ...D.players.map((p) => p.score));
  D.players.forEach((p, i) => {
    const el = $('pc' + i); if (!el) return;
    el.classList.toggle('dw', p.drawer); el.classList.toggle('ok', p.guessed); el.classList.toggle('off', !p.online); el.classList.toggle('me', i === D.you); el.classList.toggle('lead', top > 0 && p.score === top);
    el.querySelector('.bdg').textContent = p.drawer ? '✏️' : p.guessed ? '✓' : '';
    animNum(el.querySelector('.psc'), p.score, 900);
    const g = el.querySelector('.pg'), t = p.gain ? '+' + p.gain : '';
    if (g.textContent !== t) { g.textContent = t; if (t) { g.classList.remove('pop'); void g.offsetWidth; g.classList.add('pop'); el.classList.remove('hit'); void el.offsetWidth; el.classList.add('hit'); } }
  });
  // intentos: burbujas con avatar; solo se rearma cuando cambia el último mensaje (el server manda siempre los últimos 30)
  const chat = $('drchat'), last = D.chat[D.chat.length - 1], sig = D.chat.length + '|' + (last ? last.k + (last.n || '') + last.t : '');
  if (dw.chatSig !== sig) {
    const stick = chat.scrollHeight - chat.scrollTop - chat.clientHeight < 40;
    dw.chatSig = sig;
    chat.innerHTML = D.chat.map((c, i) => `<div class="${c.k === 'sys' ? 'sys' : c.k === 'close' ? 'cl' : 'msg'}${i === D.chat.length - 1 ? ' new' : ''}">${c.k === 'guess' ? `${avatar(c.n, 'sm')}<span><b>${esc(c.n)}</b> ${esc(c.t)}</span>` : esc(c.t)}</div>`).join('') || '<div class="empty">Acá aparecen los intentos</div>';
    if (stick) chat.scrollTop = chat.scrollHeight;
  }
  drTick(); // reloj y textos de estado
}

function drTick() {
  if (screen !== 'dr') return clearInterval(dw.timer);
  if (!D || dw.mode !== 'game' || !$('drinfo')) return;
  const left = dw.deadline ? Math.max(0, dw.deadline - performance.now()) : 0, s = Math.ceil(left / 1000);
  const drawerName = D.drawer >= 0 && D.players[D.drawer] ? D.players[D.drawer].name : '';
  const over = D.phase === 'over', timed = !over && D.durMs && dw.deadline;
  const ring = $('drring');
  $('drrf').style.strokeDashoffset = timed ? (dw.ringC * (1 - Math.min(1, left / D.durMs))).toFixed(2) : dw.ringC;
  ring.classList.toggle('low', timed && D.phase === 'drawing' && s <= 10 && s > 0);
  ring.classList.toggle('off', !timed);
  const tk = s + ':' + !!timed;
  if (tk !== dw.tickK) {
    dw.tickK = tk;
    $('drsec').textContent = timed ? s : '🏁';
    if (D.phase === 'drawing' && timed && s <= 10 && s > 0 && s !== dw.tickS) Snd.tick(0.06);
    dw.tickS = s;
    const pk = $('drpks'); if (pk) pk.textContent = s;
  }
  const t1 = over ? 'Fin de la partida' : `Turno ${D.turn} de ${D.total}`;
  const t2 = over ? 'Gracias por jugar' : D.phase === 'choosing' ? (D.isDrawer ? 'Elegí tu palabra' : `${drawerName} elige palabra`) : D.phase === 'drawing' ? (D.isDrawer ? 'Estás dibujando' : `Dibuja ${drawerName}`) : 'Fin del turno';
  if ($('drinfo').textContent !== t1) $('drinfo').textContent = t1;
  if ($('drsub').textContent !== t2) $('drsub').textContent = t2;
}
