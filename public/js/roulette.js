// Pantalla de la Ruleta europea. El DOM se construye una sola vez (hay canvas animado);
// cada mensaje del server solo actualiza partes (rlUpdate).
let R = null;
const A37 = (2 * Math.PI) / 37;
const V_START = 3.4, V_IDLE = 0.22; // rad/s de la rueda: arranque del giro y reposo
const rl = { sel: [], chip: 50, combo: false, deadline: 0, spin: null, ang: 0, raf: 0, lastTs: 0, built: false, rim: null, rotor: null, S: 0, ball: null, showWin: null, tickIdx: -1, tickT: 0, marks: {}, txt: '', resKey: '', bannerKey: '', lastMsg: 0 };
const rlIdx = (n) => RL.WHEEL.indexOf(n);
const rlCall = async (a, extra = {}) => { const j = await api('/rl/act', { a, ...extra }); if (j && (a === 'undo' || a === 'rebet' || a === 'double')) Snd.chip(); return j; };

function enterRl() {
  R = null; joinTried = false; rl.built = false; rl.spin = null; rl.sel = []; rl.combo = false; rl.marks = {}; rl.bannerKey = ''; rl.resKey = '';
  screen = 'rl'; render();
  openStream('rl', '/rl/events?id=' + id, rlApply);
}

function rlApply(d) {
  rl.lastMsg = performance.now();
  const prev = R; R = d;
  rl.deadline = d.left != null ? performance.now() + d.left : 0;
  if (!d.joined && !joinTried) { joinTried = true; api('/rl/act', { a: 'join' }); }
  if (d.phase === 'spinning' && (!prev || prev.phase !== 'spinning') && d.spin) {
    rlStartSpin(d);
    if (d.spin.elapsed < 800) { Snd.bell(); Snd.whoosh(); }
  } else if (d.phase === 'spinning' && !rl.spin && d.spin) rlStartSpin(d);
  if (d.phase === 'result' && prev && prev.phase !== 'result') rlFx(d);
  if (d.phase === 'betting') { rl.spin = null; if (prev && prev.phase !== 'betting') rl.sel = []; }
  render();
}
POLLS.rl = async () => {
  if (performance.now() - rl.lastMsg < 2500) return; // el SSE sigue vivo
  const r = await fetch('/rl/state?id=' + id, { cache: 'no-store' });
  rlApply(await r.json());
};
function rlStartSpin(d) {
  rl.spin = { t0: performance.now() - d.spin.elapsed, dur: d.spinMs, n: d.spin.result, a: rlIdx(d.spin.result) * A37, w0: rl.ang, done: false };
  rl.tickIdx = -1;
}
function rlFx(d) {
  const y = d.round.you;
  if (!y || !y.bet) return;
  if (y.net > 0) { y.win >= y.bet * 12 ? Snd.bigwin() : Snd.win(); Snd.vib([60, 40, 60, 40, 160]); celebrate(y.net >= y.bet * 10 ? 40 : 16); }
  else if (y.net < 0) Snd.lose();
}

// ---------- tabla ----------
// Cada casillero lleva dos posiciones en la grilla: vertical (--pc/--pr, celular parado)
// y horizontal (--lc/--lr, la mesa clasica, celular acostado). El CSS elige segun la orientacion.
function rlCells() {
  const cell = (cls, attr, label, pc, pr, lc, lr) => `<div class="rc ${cls}" ${attr} style="--pc:${pc};--pr:${pr};--lc:${lc};--lr:${lr}">${label}</div>`;
  let h = cell('green', 'data-n="0"', 0, '2/5', 1, 1, '1/4');
  for (let n = 1; n <= 36; n++) h += cell(RL.color(n), `data-n="${n}"`, n, 2 + ((n - 1) % 3), 2 + Math.floor((n - 1) / 3), 2 + Math.floor((n - 1) / 3), 3 - ((n - 1) % 3));
  [['dozen1', '1ª 12', 2, 2], ['dozen2', '2ª 12', 6, 6], ['dozen3', '3ª 12', 10, 10]].forEach(([k, l, r, c]) => (h += cell('out', `data-k="${k}"`, l, 1, `${r}/span 4`, `${c}/span 4`, 4)));
  [['low', '1-18', 2, 2, ''], ['even', 'PAR', 4, 4, ''], ['red', 'ROJO', 6, 6, 'red'], ['black', 'NEGRO', 8, 8, 'black'], ['odd', 'IMPAR', 10, 10, ''], ['high', '19-36', 12, 12, '']]
    .forEach(([k, l, r, c, cl]) => (h += cell('out ' + cl, `data-k="${k}"`, l, 5, `${r}/span 2`, `${c}/span 2`, 5)));
  [['col1', 2, 3], ['col2', 3, 2], ['col3', 4, 1]].forEach(([k, c, lr]) => (h += cell('out', `data-k="${k}"`, '2:1', c, 14, 14, lr)));
  return h;
}

function rlBuild(app) {
  app.innerHTML = `<div id="rl" class="split"><div id="rlhdr" style="order:-1;grid-column:1/-1"></div>
    <div class="sa">
      <div class="status"><div id="rlst"></div><div class="bar"><i id="rlbar"></i></div></div>
      <div class="wheelwrap"><canvas id="wheel"></canvas><div id="rlres" class="resbig"></div></div>
      <div class="hist" id="rlhist"></div>
      <div id="rlbanner"></div>
    </div>
    <div class="sb">
      <div class="rt" id="rt">${rlCells()}<div class="mks" id="mks"></div></div>
      <div class="led" id="rlpl"></div>
      <div class="btns hide-land"><button class="sec" onclick="home()">Inicio</button><button class="sec" onclick="leaveRl()">Levantarme</button></div>
      <div class="dock" id="dock">
        <div class="chips" id="rlchips">${CHIPS.map((v) => chipBtn(v, v === rl.chip, `rlChip(${v})`)).join('')}</div>
        <div class="btns"><button class="sec" onclick="rlCall('undo')">↶ Deshacer</button><button class="sec" onclick="rlCall('clear')">Limpiar</button>
          <button class="sec" id="bRe" onclick="rlCall('rebet')">Repetir</button><button class="sec" onclick="rlCall('double')">×2</button>
          <button class="sec" id="bCombo" onclick="rlToggleCombo()">Combinar</button></div>
        <div id="rlcombo"></div><div class="me" id="rlsum"></div></div>
    </div></div>`;
  $('rt').onclick = (e) => { const c = e.target.closest('.rc'); if (c) rlCell(c); };
  rl.built = true; rl.txt = ''; rl.resKey = '';
  rlInitCanvas();
  if (document.fonts && document.fonts.load) document.fonts.load('700 20px "Playfair Display"').then(() => { if ($('wheel')) rlInitCanvas(); }); // repinta la rueda con la tipografia ya cargada
  if (!rl.raf) rl.raf = requestAnimationFrame(rlLoop);
}
SCREENS.rl = (app) => {
  if (!R) { rl.built = false; return (app.innerHTML = '<div class="lobby">Conectando…</div>'); }
  if (!rl.built || !$('rl')) rlBuild(app);
  rlUpdate();
};

function rlChip(v) {
  rl.chip = v; Snd.click();
  document.querySelectorAll('#rlchips .chip').forEach((b) => b.classList.toggle('sel', b.textContent === String(chipLbl(v))));
}
function rlToggleCombo() { rl.combo = !rl.combo; rl.sel = []; Snd.click(); rlUpdate(); }
function rlCell(c) {
  if (!R || R.phase !== 'betting') { Snd.click(); return toast('Apuestas cerradas'); }
  const n = c.dataset.n;
  if (rl.combo && n !== undefined) {
    const v = +n, i = rl.sel.indexOf(v);
    if (i >= 0) rl.sel.splice(i, 1); else if (rl.sel.length < 6) rl.sel.push(v);
    Snd.click(); return rlUpdate();
  }
  if (R.balance < rl.chip) return toast('Saldo insuficiente');
  Snd.chip(); Snd.vib(10);
  rlCall('bet', c.dataset.k ? { kind: c.dataset.k, amount: rl.chip } : { nums: [+n], amount: rl.chip });
}
async function rlPlaceCombo() {
  if (R.balance < rl.chip) return toast('Saldo insuficiente');
  Snd.chip();
  const nums = rl.sel.slice(); rl.sel = [];
  await rlCall('bet', { nums, amount: rl.chip }); rlUpdate();
}
async function leaveRl() { const j = await rlCall('leave'); if (j) home(); }

// ---------- actualizacion del DOM (sin recrear el canvas) ----------
function rlMarkers() {
  const rt = $('rt'), layer = $('mks');
  const cell = (q) => rt.querySelector(q);
  const next = {}; let html = '';
  for (const b of R.bets) {
    let x = 0, y = 0;
    if (RL.outside(b.key)) { const c = cell(`[data-k="${b.key}"]`); x = c.offsetLeft + c.offsetWidth / 2; y = c.offsetTop + c.offsetHeight / 2; }
    else {
      const cs = b.nums.map((n) => cell(`[data-n="${n}"]`));
      x = cs.reduce((a, c) => a + c.offsetLeft + c.offsetWidth / 2, 0) / cs.length;
      y = cs.reduce((a, c) => a + c.offsetTop + c.offsetHeight / 2, 0) / cs.length;
    }
    const v = [1000, 500, 100, 50, 10].find((q) => b.amount >= q) || 10;
    const lbl = b.amount >= 10000 ? Math.round(b.amount / 1000) + 'K' : b.amount >= 1000 ? +(b.amount / 1000).toFixed(1) + 'K' : b.amount;
    const won = R.phase === 'result' && R.round && b.nums.includes(R.round.result);
    next[b.key] = b.amount;
    html += `<div class="chip mini v${v} ${rl.marks[b.key] !== b.amount ? 'pop' : ''} ${won ? 'won' : ''}" style="left:${x}px;top:${y}px">${lbl}</div>`;
  }
  layer.innerHTML = html; rl.marks = next;
}

function rlUpdate() {
  $('rlhdr').innerHTML = hdr(R.balance);
  $('rlhist').innerHTML = R.history.slice(-14).map((n) => `<span class="${RL.color(n)}">${n}</span>`).join('') || '<small style="opacity:.6">Sin giros todavía</small>';
  const rt = $('rt'), open = R.phase === 'betting';
  rt.classList.toggle('closed', !open);
  rt.querySelectorAll('.rc').forEach((c) => {
    const n = c.dataset.n, k = c.dataset.k;
    c.classList.toggle('sel', n !== undefined && rl.sel.includes(+n));
    const hit = R.phase === 'result' && R.round && (n !== undefined ? +n === R.round.result : RL.outside(k).nums.includes(R.round.result));
    c.classList.toggle('hit', !!hit);
  });
  rlMarkers();
  document.querySelectorAll('#dock .btns button, #rlcombo button').forEach((b) => { b.disabled = !open && b.id !== 'bCombo'; });
  $('bRe').disabled = !open || !R.canRebet;
  $('bCombo').classList.toggle('ok', rl.combo); $('bCombo').classList.toggle('sec', !rl.combo);
  const mult = rl.sel.length ? RL.combo(rl.sel) : 0;
  $('rlcombo').innerHTML = rl.combo
    ? (rl.sel.length ? `<button class="ok" ${mult && open ? '' : 'disabled'} onclick="rlPlaceCombo()">${mult ? `Apostar ${rl.sel.join('-')} · paga ${mult - 1} a 1` : `${rl.sel.join('-')} no es una combinación válida`}</button>`
      : `<div class="me">Tocá números pegados: 2 = caballo · 3 = calle · 4 = cuadro · 6 = línea</div>`) : '';
  $('rlsum').innerHTML = R.total ? `Apostado: <b style="color:var(--gold)">🪙 ${fmt(R.total)}</b> en ${R.bets.length} casillero${R.bets.length > 1 ? 's' : ''}` : 'Elegí una ficha y tocá la mesa';
  $('rlpl').innerHTML = '🎲 En la mesa: ' + (R.players.map((p) => `${esc(p.name)}${p.bet ? ` (🪙 ${fmt(p.bet)})` : ''}${p.online ? '' : ' 💤'}`).join(' · ') || '—');
  // resultado de la ronda
  const key = R.phase + ':' + (R.round ? R.round.result : '');
  if (key !== rl.bannerKey) {
    rl.bannerKey = key;
    const b = $('rlbanner');
    if (R.phase === 'result' && R.round) {
      const y = R.round.you, col = { red: 'rojo', black: 'negro', green: 'verde' }[R.round.color];
      const others = R.round.players.filter((p) => p.name !== me.name && p.net !== 0).map((p) => `${esc(p.name)} ${p.net > 0 ? '+' : '−'}${fmt(Math.abs(p.net))}`).join(' · ');
      const sub = `Salió ${R.round.result} ${col}${others ? '<br>' + others : ''}`;
      b.innerHTML = y && y.bet > 0
        ? (y.net > 0 ? `<div class="banner win">🎉 ¡Ganaste +${fmt(y.net)} 🪙!<small>${sub}</small></div>` : y.net < 0 ? `<div class="banner lose">Perdiste −${fmt(-y.net)} 🪙<small>${sub}</small></div>` : `<div class="banner">Recuperaste lo apostado<small>${sub}</small></div>`)
        : `<div class="banner">Salió ${R.round.result} ${col}<small>${others || 'No apostaste en esta ronda'}</small></div>`;
    } else b.innerHTML = '';
  }
}

// ---------- rueda (canvas) ----------
function rlInitCanvas() {
  const cv = $('wheel'), css = cv.getBoundingClientRect().width || 300, dpr = Math.min(window.devicePixelRatio || 1, 2);
  rl.S = Math.round(css * dpr); cv.width = cv.height = rl.S;
  rl.rim = rlMakeRim(rl.S); rl.rotor = rlMakeRotor(rl.S);
}
window.addEventListener('resize', () => { if (screen === 'rl' && $('wheel')) { rlInitCanvas(); if (R) setTimeout(rlMarkers, 60); } });
const mkCanvas = (S) => { const c = document.createElement('canvas'); c.width = c.height = S; return c; };

function rlMakeRim(S) {
  const c = mkCanvas(S), x = c.getContext('2d'), R0 = S / 2;
  let g = x.createRadialGradient(R0, R0, R0 * 0.82, R0, R0, R0);
  g.addColorStop(0, '#7a4e26'); g.addColorStop(0.45, '#9a6630'); g.addColorStop(1, '#2a1709');
  x.fillStyle = g; x.beginPath(); x.arc(R0, R0, R0 * 0.99, 0, 7); x.fill();
  x.strokeStyle = '#f0cf6b'; x.lineWidth = R0 * 0.014; x.beginPath(); x.arc(R0, R0, R0 * 0.925, 0, 7); x.stroke();
  x.strokeStyle = '#00000088'; x.lineWidth = R0 * 0.01; x.beginPath(); x.arc(R0, R0, R0 * 0.94, 0, 7); x.stroke();
  // pista de la bola (inclinada)
  g = x.createRadialGradient(R0, R0, R0 * 0.76, R0, R0, R0 * 0.915);
  g.addColorStop(0, '#0e0e10'); g.addColorStop(0.55, '#2a2a2e'); g.addColorStop(1, '#4a4a50');
  x.fillStyle = g; x.beginPath(); x.arc(R0, R0, R0 * 0.915, 0, 7); x.fill();
  // marcas de la pista
  x.strokeStyle = '#ffffff14'; x.lineWidth = R0 * 0.004;
  for (let i = 0; i < 4; i++) { x.beginPath(); x.arc(R0, R0, R0 * (0.8 + i * 0.03), 0, 7); x.stroke(); }
  return c;
}
function rlMakeRotor(S) {
  const c = mkCanvas(S), x = c.getContext('2d'), R0 = S / 2, cx = R0, cy = R0;
  const fill = { red: ['#e0243a', '#8e0f1e'], black: ['#34343b', '#0b0b0e'], green: ['#16a65e', '#0a5c33'] };
  for (let i = 0; i < 37; i++) {
    const n = RL.WHEEL[i], a0 = (i - 0.5) * A37 - Math.PI / 2, a1 = (i + 0.5) * A37 - Math.PI / 2, col = fill[RL.color(n)];
    const g = x.createRadialGradient(cx, cy, R0 * 0.56, cx, cy, R0 * 0.78);
    g.addColorStop(0, col[1]); g.addColorStop(0.5, col[0]); g.addColorStop(1, col[1]);
    x.beginPath(); x.arc(cx, cy, R0 * 0.78, a0, a1); x.arc(cx, cy, R0 * 0.56, a1, a0, true); x.closePath();
    x.fillStyle = g; x.fill();
    x.strokeStyle = '#e8c35a'; x.lineWidth = R0 * 0.006;
    x.beginPath(); x.moveTo(cx + Math.cos(a0) * R0 * 0.56, cy + Math.sin(a0) * R0 * 0.56); x.lineTo(cx + Math.cos(a0) * R0 * 0.78, cy + Math.sin(a0) * R0 * 0.78); x.stroke();
    x.save(); x.translate(cx, cy); x.rotate(i * A37); x.translate(0, -R0 * 0.715);
    x.fillStyle = '#fff'; x.font = `700 ${R0 * 0.072}px "Playfair Display",Georgia,serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.shadowColor = '#000a'; x.shadowBlur = R0 * 0.01;
    x.fillText(n, 0, 0); x.restore();
  }
  x.strokeStyle = '#e8c35a'; x.lineWidth = R0 * 0.012;
  x.beginPath(); x.arc(cx, cy, R0 * 0.78, 0, 7); x.stroke(); x.beginPath(); x.arc(cx, cy, R0 * 0.56, 0, 7); x.stroke();
  // cono central
  let g = x.createRadialGradient(cx - R0 * 0.08, cy - R0 * 0.1, R0 * 0.02, cx, cy, R0 * 0.56);
  g.addColorStop(0, '#fff0b0'); g.addColorStop(0.35, '#d9b24a'); g.addColorStop(0.75, '#7a5a16'); g.addColorStop(1, '#2e2008');
  x.fillStyle = g; x.beginPath(); x.arc(cx, cy, R0 * 0.55, 0, 7); x.fill();
  x.strokeStyle = '#00000055'; x.lineWidth = R0 * 0.006;
  for (let i = 1; i < 5; i++) { x.beginPath(); x.arc(cx, cy, R0 * (0.12 + i * 0.09), 0, 7); x.stroke(); }
  // brazos
  for (let k = 0; k < 4; k++) {
    x.save(); x.translate(cx, cy); x.rotate((k * Math.PI) / 2);
    g = x.createLinearGradient(-R0 * 0.02, 0, R0 * 0.02, 0); g.addColorStop(0, '#fff3c0'); g.addColorStop(0.5, '#e8c35a'); g.addColorStop(1, '#6e5010');
    x.fillStyle = g; x.fillRect(-R0 * 0.018, -R0 * 0.36, R0 * 0.036, R0 * 0.36);
    const b = x.createRadialGradient(-R0 * 0.012, -R0 * 0.375, R0 * 0.005, 0, -R0 * 0.36, R0 * 0.04);
    b.addColorStop(0, '#fffbe0'); b.addColorStop(1, '#a8801e'); x.fillStyle = b; x.beginPath(); x.arc(0, -R0 * 0.36, R0 * 0.035, 0, 7); x.fill();
    x.restore();
  }
  g = x.createRadialGradient(cx - R0 * 0.02, cy - R0 * 0.03, R0 * 0.005, cx, cy, R0 * 0.09);
  g.addColorStop(0, '#fff8d8'); g.addColorStop(1, '#a8801e'); x.fillStyle = g; x.beginPath(); x.arc(cx, cy, R0 * 0.085, 0, 7); x.fill();
  return c;
}

const rBall = (p) => {
  const track = 0.855, pocket = 0.672;
  if (p < 0.62) return track;
  if (p < 0.9) { const q = (p - 0.62) / 0.28, e = q * q * (3 - 2 * q); return track + (pocket - track) * e + Math.sin(q * 18) * 0.012 * (1 - q); }
  return pocket + Math.sin((p - 0.9) * 140) * 0.012 * Math.max(0, 1 - (p - 0.9) / 0.1);
};

function rlDraw(ts) {
  const cv = $('wheel'); if (!cv || !rl.rim) return;
  const x = cv.getContext('2d'), S = rl.S, R0 = S / 2;
  x.clearRect(0, 0, S, S);
  x.drawImage(rl.rim, 0, 0);
  x.save(); x.translate(R0, R0); x.rotate(rl.ang); x.drawImage(rl.rotor, -R0, -R0);
  if (rl.showWin != null) {
    const i = rlIdx(rl.showWin), a0 = (i - 0.5) * A37 - Math.PI / 2, a1 = (i + 0.5) * A37 - Math.PI / 2;
    x.beginPath(); x.arc(0, 0, R0 * 0.78, a0, a1); x.arc(0, 0, R0 * 0.56, a1, a0, true); x.closePath();
    x.fillStyle = `rgba(255,236,140,${0.3 + 0.2 * Math.sin(ts / 160)})`; x.fill(); x.strokeStyle = '#fff6c2'; x.lineWidth = R0 * 0.014; x.stroke();
  }
  x.restore();
  if (rl.ball) {
    const bx = R0 + Math.sin(rl.ball.th) * rl.ball.r * R0, by = R0 - Math.cos(rl.ball.th) * rl.ball.r * R0, br = R0 * 0.03;
    x.fillStyle = '#0006'; x.beginPath(); x.ellipse(bx + br * 0.5, by + br * 0.9, br, br * 0.7, 0, 0, 7); x.fill();
    const g = x.createRadialGradient(bx - br * 0.35, by - br * 0.4, br * 0.1, bx, by, br);
    g.addColorStop(0, '#fff'); g.addColorStop(0.6, '#d8d8d8'); g.addColorStop(1, '#8a8a8a');
    x.fillStyle = g; x.beginPath(); x.arc(bx, by, br, 0, 7); x.fill();
  }
  // brillo de vidrio: da volumen
  const gl = x.createRadialGradient(R0 * 0.68, R0 * 0.5, R0 * 0.05, R0, R0, R0 * 0.99);
  gl.addColorStop(0, 'rgba(255,255,255,.2)'); gl.addColorStop(0.45, 'rgba(255,255,255,0)'); gl.addColorStop(1, 'rgba(0,0,0,.32)');
  x.fillStyle = gl; x.beginPath(); x.arc(R0, R0, R0 * 0.985, 0, 7); x.fill();
}

function rlLoop(ts) {
  if (screen !== 'rl') { rl.raf = 0; return; }
  rl.raf = requestAnimationFrame(rlLoop);
  if (!R || !rl.rim || !$('wheel')) return;
  const dt = Math.min(0.05, (ts - (rl.lastTs || ts)) / 1000); rl.lastTs = ts;
  const now = performance.now(), sp = rl.spin;
  rl.ball = null; rl.showWin = null;
  const spinning = R.phase === 'spinning' && sp && !sp.done;
  if (spinning) {
    const Ds = sp.dur / 1000, p = Math.min(1, (now - sp.t0) / sp.dur);
    rl.ang = sp.w0 + V_IDLE * p * Ds + ((V_START - V_IDLE) * Ds * (1 - Math.pow(1 - p, 3))) / 3;
    let phi = sp.a + 44 * Math.pow(1 - p, 2.2);
    if (p > 0.88) phi += Math.sin((p - 0.88) * 110) * 0.03 * Math.max(0, 1 - (p - 0.88) / 0.12);
    rl.ball = { th: rl.ang + phi, r: rBall(p) };
    if (p > 0.5) { // tic-tic al pasar por los casilleros
      const rel = ((phi % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI), idx = Math.floor(rel / A37 + 0.5) % 37;
      if (idx !== rl.tickIdx) { rl.tickIdx = idx; if (now - rl.tickT > 45) { Snd.tick(0.03 + 0.05 * p); rl.tickT = now; } }
    }
    if (p >= 1) sp.done = true;
  } else {
    rl.ang += V_IDLE * dt;
    const n = R.round ? R.round.result : sp && sp.done ? sp.n : null;
    if ((R.phase === 'result' || (R.phase === 'spinning' && sp && sp.done)) && n != null) {
      rl.ball = { th: rl.ang + rlIdx(n) * A37, r: 0.672 }; rl.showWin = n;
    }
  }
  rlDraw(ts);
  rlStatus(now);
}

function rlStatus(now) {
  let txt = '', pct = 0;
  if (R.phase === 'betting') {
    if (R.left == null) txt = 'Hagan sus apuestas · la ronda arranca con la primera ficha';
    else { const left = Math.max(0, rl.deadline - now); txt = `¡Apuesten! ${Math.ceil(left / 1000)} s`; pct = (left / R.betMs) * 100; }
  } else if (R.phase === 'spinning') { txt = '¡No va más!'; if (rl.spin) pct = Math.max(0, 100 - ((now - rl.spin.t0) / rl.spin.dur) * 100); }
  else txt = `Salió el ${R.round.result}`;
  if (txt !== rl.txt) { rl.txt = txt; $('rlst').textContent = txt; }
  $('rlbar').style.width = pct + '%';
  const landed = R.phase === 'result' || (R.phase === 'spinning' && rl.spin && rl.spin.done);
  const n = R.round ? R.round.result : R.history.length ? R.history[R.history.length - 1] : null;
  const show = n != null && (landed || R.phase === 'betting');
  const key = show ? n + (landed ? 'L' : 'h') : '-';
  if (key !== rl.resKey) {
    rl.resKey = key;
    const el = $('rlres');
    el.className = 'resbig ' + (show ? RL.color(n) + ' show' : '');
    if (show) el.textContent = n;
  }
}
