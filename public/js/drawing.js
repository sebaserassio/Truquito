// Pantalla de Dibuja y adivina. Canvas fijo de 1000x750 (coordenadas logicas), escalado por CSS.
// El DOM de la partida se construye una vez; los mensajes del server solo actualizan partes.
let D = null;
const COLORS = ['#111111', '#e0243a', '#f08a24', '#f5d33b', '#2eab4f', '#2d6cdf', '#7b3fb8', '#8a5a2b', '#f06fb0'];
const SIZES = [6, 14, 30];
const dw = { ctx: null, chunks: [], last: new Map(), color: COLORS[0], size: SIZES[0], eraser: false, buf: [], sid: 0, flushT: 0, q: Promise.resolve(), ver: 0, mode: '', deadline: 0, lastMsg: 0, drawing: false, key: '', chatN: 0, tickS: -1, timer: 0 };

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
    if (d.phase === 'drawing' && g(d) > g(prev)) { const mine = d.you >= 0 && d.players[d.you].guessed && !(prev.you >= 0 && prev.players[prev.you].guessed); if (mine) { Snd.bigwin(); Snd.vib([60, 40, 120]); celebrate(18); } else Snd.tone(1175, 0.18, 'triangle', 0.08); }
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
function drCtx() { const cv = $('board'); dw.ctx = cv ? cv.getContext('2d') : null; return dw.ctx; }
function drPaper() { const x = drCtx(); if (!x) return; x.fillStyle = '#fffdf6'; x.fillRect(0, 0, 1000, 750); }
function drLine(c, w, a, b) {
  const x = dw.ctx; if (!x) return;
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
  const ch = { sid: dw.sid, c: dw.eraser ? '#fffdf6' : dw.color, w: dw.eraser ? dw.size * 1.6 : dw.size, p: dw.buf };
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
    const p = drPt(e), c = dw.eraser ? '#fffdf6' : dw.color, w = dw.eraser ? dw.size * 1.6 : dw.size;
    dw.buf = [p]; drLine(c, w, p, p); dw.last.set(dw.sid, p);
    dw.flushT = setTimeout(drFlush, 60);
  };
  cv.onpointermove = (e) => {
    if (!dw.drawing) return;
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    const c = dw.eraser ? '#fffdf6' : dw.color, w = dw.eraser ? dw.size * 1.6 : dw.size;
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
function drUndo() {
  drFlush();
  if (!dw.chunks.length) return;
  const sid = dw.chunks[dw.chunks.length - 1].sid;
  dw.chunks = dw.chunks.filter((c) => c.sid !== sid); dw.ver++; drRedraw(); Snd.click();
  drSend({ op: 'undo' });
}
function drClear() { drFlush(); dw.chunks = []; dw.ver++; drRedraw(); Snd.click(); drSend({ op: 'clear' }); }
function drColor(c) { dw.color = c; dw.eraser = false; drTools(); Snd.click(); }
function drSize(s) { dw.size = s; drTools(); Snd.click(); }
function drEraser() { dw.eraser = !dw.eraser; drTools(); Snd.click(); }
function drTools() {
  const el = $('drtools'); if (!el) return;
  el.innerHTML = `<div class="swatches">${COLORS.map((c) => `<button class="sw ${!dw.eraser && dw.color === c ? 'sel' : ''}" style="--c:${c}" onclick="drColor('${c}')"></button>`).join('')}
</div>
    <div class="szs"><button class="sec sm ${dw.eraser ? 'sel' : ''}" onclick="drEraser()">🧽 Goma</button>${SIZES.map((s) => `<button class="sz ${dw.size === s ? 'sel' : ''}" onclick="drSize(${s})"><i style="width:${4 + s / 2.2}px;height:${4 + s / 2.2}px"></i></button>`).join('')}
    <button class="sec sm" onclick="drUndo()">↶ Deshacer</button><button class="sec sm" onclick="drClear()">🗑 Borrar</button></div>`;
}

// ---------- pantallas ----------
const drAct = (a, extra = {}) => api('/dr/act', { a, ...extra });
async function drGuess() {
  const i = $('drin'); const t = i.value.trim(); if (!t) return;
  i.value = ''; i.focus();
  await drAct('guess', { text: t });
}
async function leaveDr() { const j = await drAct('leave'); if (j) { clearInterval(dw.timer); home(); } }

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
    a = `<div class="box"><b>Jugadores (${D.players.length}/8)</b><br>${D.players.map((p) => esc(p.name) + (p.online ? '' : ' 💤')).join('<br>')}</div>
      <div class="box" style="text-align:center;font-size:13px">Por turno, uno dibuja una palabra y el resto escribe para adivinarla.<br>Cuanto más rápido adivinás, más puntos. Cada uno dibuja ${D.rounds} vez${D.rounds > 1 ? 'es' : ''}.</div>`;
    if (D.host) {
      const bets = [0, 10, 50, 100, 500, 1000]; if (!bets.includes(D.bet)) bets.push(D.bet);
      b = `<select onchange="drAct('rounds',{n:+this.value})">${[1, 2, 3].map((n) => `<option value="${n}" ${n === D.rounds ? 'selected' : ''}>${n} ronda${n > 1 ? 's' : ''} (cada uno dibuja ${n})</option>`).join('')}</select>
        <select onchange="drAct('bet',{amount:+this.value})">${bets.map((x) => `<option value="${x}" ${x === D.bet ? 'selected' : ''}>${x ? `Apuesta: 🪙 ${fmt(x)} c/u (gana el de más puntos)` : 'Sin apuesta'}</option>`).join('')}</select>
        <button onclick="drAct('start')" ${D.players.length >= 2 ? '' : 'disabled'}>${D.players.length >= 2 ? 'Empezar' : 'Esperando jugadores (mín. 2)…'}</button>`;
    } else b = `<div class="box idle">${D.bet ? `Apuesta: 🪙 ${fmt(D.bet)} c/u<br>` : ''}Esperando que el host empiece…</div>`;
    b += `<button class="sec" onclick="leaveDr()">Salir</button>`;
  }
  app.innerHTML = hdr(D.balance) + `<div class="lobby">${ttl('✏️', 'Dibuja y adivina')}<div class="lsplit"><div class="la">${a}</div><div class="lb">${b}</div></div></div>`;
}

function drBuild(app) {
  dw.mode = 'game'; dw.key = ''; dw.chatN = 0;
  app.innerHTML = `<div id="dr" class="split draw"><div id="drhdr" style="order:-1;grid-column:1/-1"></div>
    <div class="sa"><div class="board o3"><canvas id="board" width="1000" height="750"></canvas><div class="over" id="drover"></div></div></div>
    <div class="sb">
      <div class="status o1"><div id="drinfo"></div><div class="bar"><i id="drbar"></i></div></div>
      <div class="wordbar o2" id="drword"></div>
      <div class="tools o4" id="drtools"></div>
      <div class="scores o5" id="drscores"></div>
      <div class="chat o6" id="drchat"></div>
      <div class="dock" id="drdock"><div class="guessrow" id="drguess"><input id="drin" placeholder="Tu respuesta…" maxlength="40" autocomplete="off" onkeydown="if(event.key==='Enter')drGuess()"><button onclick="drGuess()">Enviar</button></div><div class="me" id="drnote"></div></div>
    </div></div>`;
  drCtx(); drPaper(); dw.last.clear(); for (const c of dw.chunks) drDraw(c);
  drBind(); drTools();
}

function drUpdate() {
  $('drhdr').innerHTML = hdr(D.balance);
  const drawerName = D.drawer >= 0 && D.players[D.drawer] ? D.players[D.drawer].name : '';
  const key = D.phase + ':' + D.turn + ':' + D.isDrawer + ':' + (D.mask || '') + ':' + (D.options || []).join('|');
  const w = $('drword');
  if (key !== dw.key) {
    dw.key = key;
    if (D.phase === 'choosing') w.innerHTML = D.isDrawer ? D.options.map((o) => `<button onclick="Snd.click();drAct('choose',{word:'${esc(o)}'})">${esc(o)}</button>`).join('') : `<span style="opacity:.8">${esc(drawerName)} está eligiendo palabra…</span>`;
    else if (D.phase === 'drawing') w.innerHTML = D.isDrawer ? `<span class="big">${esc(D.word)}</span>` : [...D.mask].map((c) => (c === ' ' ? '<span class="gap"></span>' : `<span class="lt">${c === '_' ? '' : esc(c)}</span>`)).join('');
    else w.innerHTML = D.word ? `<span class="big">${esc(D.word)}</span>` : '';
  }
  const isDrawing = D.phase === 'drawing';
  $('drtools').style.display = D.isDrawer && isDrawing ? '' : 'none';
  $('board').style.cursor = D.isDrawer && isDrawing ? 'crosshair' : 'default';
  const canGuess = isDrawing && !D.isDrawer && !D.players[D.you].guessed;
  $('drguess').style.display = canGuess ? '' : 'none';
  $('drnote').textContent = D.isDrawer ? (isDrawing ? '🎨 Dibujá la palabra sin escribirla ni hablar' : '') : isDrawing && !canGuess ? '✅ ¡Adivinaste! Esperá a los demás' : '';
  $('drscores').innerHTML = D.players.map((p, i) => `<div class="sc ${p.drawer ? 'dw' : ''} ${p.guessed ? 'ok' : ''}">${esc(p.name)}${p.drawer ? ' ✏️' : p.guessed ? ' ✅' : ''}${p.online ? '' : ' 💤'}<b>${p.score}</b>${p.gain ? `<small class="win">+${p.gain}</small>` : ''}</div>`).join('');
  const chat = $('drchat');
  if (dw.chatN !== D.chat.length || D.chat.length === 0) {
    dw.chatN = D.chat.length;
    chat.innerHTML = D.chat.map((c) => c.k === 'sys' ? `<div class="sys">${esc(c.t)}</div>` : c.k === 'close' ? `<div class="cl">${esc(c.t)}</div>` : `<div><b>${esc(c.n)}:</b> ${esc(c.t)}</div>`).join('');
    chat.scrollTop = chat.scrollHeight;
  }
  const ov = $('drover');
  if (D.phase === 'reveal' && D.recap) {
    ov.innerHTML = `<div>La palabra era</div><div class="w">${esc(D.recap.word)}</div>${D.recap.nobody ? '<div class="lose">Nadie la adivinó</div>' : D.recap.gains.map((g) => `<div class="win">${esc(g.name)} +${g.pts}</div>`).join('')}`;
    ov.classList.add('show');
  } else if (D.phase === 'over' && D.final) {
    const f = D.final, mine = D.you >= 0 && f.winners.includes(D.players[D.you].name);
    ov.innerHTML = `<div class="serif" style="font-size:22px;color:var(--gold)">🏆 ${esc(f.winners.join(' y '))}</div>${f.ranking.map((r, i) => `<div>${i + 1}. ${esc(r.name)} · <b>${r.score}</b></div>`).join('')}${f.payout ? `<div class="${mine ? 'win' : ''}">${mine ? '¡Cobraste' : 'Premio'} 🪙 ${fmt(f.payout)}${mine ? '!' : ''}</div>` : ''}
      <div class="btns">${D.host ? `<button onclick="drAct('reset')">Volver al lobby</button>` : ''}<button class="sec" onclick="clearInterval(dw.timer);home()">Inicio</button></div>`;
    ov.classList.add('show');
  } else ov.classList.remove('show');
}

function drTick() {
  if (screen !== 'dr') return clearInterval(dw.timer);
  if (!D || dw.mode !== 'game' || !$('drinfo')) return;
  const left = dw.deadline ? Math.max(0, dw.deadline - performance.now()) : 0;
  const s = Math.ceil(left / 1000);
  const drawerName = D.drawer >= 0 && D.players[D.drawer] ? D.players[D.drawer].name : '';
  $('drinfo').textContent = D.phase === 'over' ? 'Fin de la partida' : `Turno ${D.turn}/${D.total} · dibuja ${drawerName}${D.phase === 'choosing' ? '' : ` · ${s} s`}`;
  $('drbar').style.width = D.durMs && D.phase !== 'over' ? (left / D.durMs) * 100 + '%' : '0';
  if (D.phase === 'drawing' && s <= 10 && s > 0 && s !== dw.tickS) { dw.tickS = s; Snd.tick(0.06); }
}
