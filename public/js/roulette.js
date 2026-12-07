// Pantalla de la Ruleta americana (0 y 00). El DOM se arma una sola vez; cada mensaje del server solo actualiza partes.
// Rueda en 3D (three.js, render a demanda) con respaldo 2D. La mesa se apuesta tocando el centro (pleno), los bordes
// (caballo, cuadro, calle, línea) o con la lupa, que abre un número y deja tocar cada posición a su alrededor.
let RLV = null; // vista del server
const RLA = (2 * Math.PI) / 38;
const RLZ = RL.DZ;
const RLLAND = window.matchMedia('(orientation:landscape) and (min-width:600px)');
const rl = { chip: 50, lensMode: false, lens: null, deadline: 0, spin: null, ang: 0, angEnd: 0, raf: 0, built: false, buildId: 0, txt: '', resKey: '', bannerKey: '', lastMsg: 0, marks: new Map(), pressed: null,
  swallow: false, lpTimer: 0, tickIdx: -1, tickT: 0, flyT: [], note: '', noteT: 0, lastBetN: 0, g3: null, g2: null, mode: '', dirty: true, resT0: 0, guard: 0, clock: 0 };
const rlIdx = (n) => RL.WHEEL.indexOf(n);
const rlLbl = RL.label;
const rlCall = async (a, extra = {}) => { const j = await api('/rl/act', { a, ...extra }); if (j && (a === 'undo' || a === 'rebet' || a === 'double' || a === 'corona')) Snd.chip(); return j; };
const rlKfmt = (n) => (n >= 10000 ? Math.round(n / 1000) + 'K' : n >= 1000 ? +(n / 1000).toFixed(1) + 'K' : String(n));
const rlDenom = (n) => [1000, 500, 100, 50, 10].find((q) => n >= q) || 10;

function enterRl() {
  rlGfxHook(); RLV = null; joinTried = false; rlDispose(); rl.built = false; rl.spin = null; rl.lens = null; rl.marks = new Map(); rl.bannerKey = ''; rl.resKey = ''; Voice.reset('rl');
  screen = 'rl'; render();
  openStream('rl', '/rl/events?id=' + id, rlApply);
}

function rlApply(d) {
  rl.lastMsg = performance.now();
  const prev = RLV; RLV = d;
  Voice.feed('rl', d.say);
  rl.deadline = d.left != null ? performance.now() + d.left : 0;
  if (!d.joined && !joinTried) { joinTried = true; api('/rl/act', { a: 'join' }); }
  if (d.phase === 'spinning' && (!prev || prev.phase !== 'spinning') && d.spin) {
    rlStartSpin(d);
    if (d.spin.elapsed < 800) { Snd.bell(); Snd.whoosh(); }
  } else if (d.phase === 'spinning' && !rl.spin && d.spin) rlStartSpin(d);
  if (d.phase === 'result' && prev && prev.phase !== 'result') { rl.resT0 = performance.now(); rlFx(d); }
  if (d.phase === 'result' && !prev) rl.resT0 = 0;
  if (d.phase === 'betting') { if (rl.spin) rl.ang = rlRotorAt(performance.now()); rl.spin = null; rlFlyClear(); if (prev && prev.phase !== 'betting') rl.lastBetN = 0; }
  if (d.phase !== 'betting' && rl.lens != null) rlLensClose();
  render();
  rlKick();
}
POLLS.rl = async () => {
  if (performance.now() - rl.lastMsg < 2500) return; // el SSE sigue vivo
  const r = await fetch('/rl/state?id=' + id, { cache: 'no-store' });
  rlApply(await r.json());
};
function rlStartSpin(d) {
  rl.spin = { t0: performance.now() - d.spin.elapsed, dur: d.spinMs, n: d.spin.result, idx: rlIdx(d.spin.result), w0: rlRotorAt(performance.now()), done: false };
  rl.tickIdx = -1; rl.bannerKey = '';
}
function rlFx(d) {
  const y = d.round.you;
  if (!y || !y.bet) return;
  if (y.net > 0) { y.win >= y.bet * 12 ? Snd.bigwin() : Snd.win(); Snd.vib([60, 40, 60, 40, 160]); celebrate(y.net >= y.bet * 10 ? 40 : 16); }
  else if (y.net < 0) Snd.lose();
  rlFlySchedule(d);
}

// ================================================================ mesa
// Geometría en unidades de casillero (la misma de shared-roulette.js): columnas x=0..3, filas y=0..11, ceros en y -1..0.
// Alrededor van las apuestas externas. Cada elemento lleva su posición vertical (--p*) y horizontal (--l*); el CSS elige.
const RLT = { oW: 0.64, eW: 0.64, cH: 0.9 };
RLT.W = RLT.oW + 3 + RLT.eW; RLT.H = 1 + 12 + RLT.cH;
const rlPc = (v) => (+(v * 100).toFixed(3)) + '%';
function rlRect(x0, x1, y0, y1) {
  const a = x0 + RLT.oW, b = x1 + RLT.oW, c = y0 + 1, d = y1 + 1;
  return `--pl:${rlPc(a / RLT.W)};--pw:${rlPc((b - a) / RLT.W)};--pt:${rlPc(c / RLT.H)};--ph:${rlPc((d - c) / RLT.H)};--ll:${rlPc(c / RLT.H)};--lw:${rlPc((d - c) / RLT.H)};--lt:${rlPc((RLT.W - b) / RLT.W)};--lh:${rlPc((b - a) / RLT.W)}`;
}
function rlPt(x, y) {
  const a = x + RLT.oW, c = y + 1;
  return `--pl:${rlPc(a / RLT.W)};--pt:${rlPc(c / RLT.H)};--ll:${rlPc(c / RLT.H)};--lt:${rlPc((RLT.W - a) / RLT.W)}`;
}
const RLOUT = { dozen1: [-RLT.oW, 0, 0, 4], dozen2: [-RLT.oW, 0, 4, 8], dozen3: [-RLT.oW, 0, 8, 12], low: [3, 3 + RLT.eW, 0, 2], even: [3, 3 + RLT.eW, 2, 4], red: [3, 3 + RLT.eW, 4, 6], black: [3, 3 + RLT.eW, 6, 8], odd: [3, 3 + RLT.eW, 8, 10], high: [3, 3 + RLT.eW, 10, 12], col1: [0, 1, 12, 12 + RLT.cH], col2: [1, 2, 12, 12 + RLT.cH], col3: [2, 3, 12, 12 + RLT.cH] };
const RLOUT_LBL = { dozen1: '1ª 12', dozen2: '2ª 12', dozen3: '3ª 12', low: '1-18', even: 'PAR', red: '', black: '', odd: 'IMPAR', high: '19-36', col1: '2:1', col2: '2:1', col3: '2:1' };
const RLOUT_NAME = { dozen1: 'Primera docena', dozen2: 'Segunda docena', dozen3: 'Tercera docena', low: '1 a 18', even: 'Par', red: 'Rojo', black: 'Negro', odd: 'Impar', high: '19 a 36', col1: 'Primera columna', col2: 'Segunda columna', col3: 'Tercera columna' };
function rlCenter(kind) { const r = RLOUT[kind]; return [(r[0] + r[1]) / 2, (r[2] + r[3]) / 2]; }

function rlTableHtml() {
  let h = '';
  const num = (n, x0, x1, y0, y1) => `<div class="rc n ${RL.color(n)}" data-n="${n}" aria-label="${rlLbl(n)}" style="${rlRect(x0, x1, y0, y1)}"><b>${rlLbl(n)}</b></div>`;
  h += num(0, 0, 1.5, -1, 0) + num(RLZ, 1.5, 3, -1, 0);
  for (let n = 1; n <= 36; n++) { const c = (n - 1) % 3, r = Math.floor((n - 1) / 3); h += num(n, c, c + 1, r, r + 1); }
  for (const [k, [x0, x1, y0, y1]] of Object.entries(RLOUT)) h += `<div class="rc out k-${k}" data-k="${k}" aria-label="${RLOUT_NAME[k]}" style="${rlRect(x0, x1, y0, y1)}"><b>${RLOUT_LBL[k]}</b></div>`;
  return h;
}

// punto de la mesa -> casillero y posición fina del toque (en unidades de casillero)
function rlTapPoint(e) {
  const rt = $('rt'), b = rt.getBoundingClientRect(), land = RLLAND.matches;
  const fx = (e.clientX - b.left) / b.width, fy = (e.clientY - b.top) / b.height;
  const xp = land ? RLT.W * (1 - fy) : fx * RLT.W, yp = land ? fx * RLT.H : fy * RLT.H;
  // píxeles por unidad en cada eje de la mesa
  const ux = (land ? b.height : b.width) / RLT.W, uy = (land ? b.width : b.height) / RLT.H;
  return { x: xp - RLT.oW, y: yp - 1, ux, uy };
}
// Banda de borde de un casillero (en unidades): 0,3 por lado, o más si las celdas son chicas, para que la franja que toma el dedo en
// cada borde siga midiendo ~24 px (12 por lado, sin pasar de 0,36 para que el centro del pleno no desaparezca). Si ni así llega a 22 px
// (celdas de menos de ~31 px) el borde se toca con la lupa y el toque directo es siempre pleno.
const rlBand = (u) => Math.min(0.36, Math.max(0.3, 12 / u));
const rlDirect = (t) => Math.min(t.ux * rlBand(t.ux), t.uy * rlBand(t.uy)) >= 11;
// a qué apuesta apunta un toque sobre un número: el centro es pleno; cerca del borde, la posición más cercana (caballo, cuadro, calle...)
function rlResolve(e, n) {
  const t = rlTapPoint(e);
  if (!rlDirect(t)) return [n];
  const Mx = rlBand(t.ux), My = rlBand(t.uy);
  if (n === 0 || n === RLZ) { // los ceros: el centro es pleno; el borde de abajo (caballos y tríos con el 1-2-3) y el borde entre los dos ceros, la apuesta más cercana
    const edge = t.y > -My || Math.abs(t.x - 1.5) < Mx;
    return (edge && rlNearest(t, null)) || [n];
  }
  const c = (n - 1) % 3, r = Math.floor((n - 1) / 3);
  const dx = Math.abs(t.x - (c + 0.5)), dy = Math.abs(t.y - (r + 0.5));
  if (0.5 - dx >= Mx && 0.5 - dy >= My) return [n];
  return rlNearest(t, n) || [n];
}
// el borde interior de las docenas es el borde izquierdo de la mesa: ahí van la calle, la línea y la canasta (donde se dibuja su ficha)
function rlResolveDozen(e) {
  const t = rlTapPoint(e);
  if (!rlDirect(t) || t.x < -Math.min(0.5, Math.max(0.22, 10 / t.ux))) return null;
  let best = null, bd = 1e9;
  for (const a of RL.ANCH) {
    if (a.x !== 0 || !(a.type === 'calle' || a.type === 'linea' || a.type === 'canasta')) continue;
    const d = Math.hypot((a.x - t.x) * t.ux, (a.y - t.y) * t.uy);
    if (d < bd) { bd = d; best = a; }
  }
  return best ? best.nums : null;
}
function rlNearest(t, n) {
  let best = null, bd = 1e9;
  for (const a of RL.ANCH) {
    if (a.type === 'pleno') continue;
    if (n != null && !a.nums.includes(n)) continue;
    const d = Math.hypot((a.x - t.x) * t.ux, (a.y - t.y) * t.uy);
    if (d < bd) { bd = d; best = a; }
  }
  return best && bd <= Math.max(t.ux, t.uy) * 0.42 ? best.nums : null;
}

function rlBet(nums) {
  if (!RLV || RLV.phase !== 'betting') { Snd.click(); return toast('Apuestas cerradas'); }
  if (RLV.balance < rl.chip) return toast('Saldo insuficiente');
  Snd.chip(); Snd.vib(10);
  rlCover(nums);
  const a = nums.length > 1 ? RL.anchor(nums) : null;
  if (a) rlNote(`${RL.name(nums)} · paga ${a.mult - 1} a 1`);
  rlCall('bet', { nums, amount: rl.chip });
}
function rlBetKind(kind) {
  if (!RLV || RLV.phase !== 'betting') { Snd.click(); return toast('Apuestas cerradas'); }
  if (RLV.balance < rl.chip) return toast('Saldo insuficiente');
  Snd.chip(); Snd.vib(10);
  rlCover(RL.outside(kind).nums);
  rlNote(`${RLOUT_NAME[kind]} · paga ${RL.outside(kind).mult - 1} a 1`);
  rlCall('bet', { kind, amount: rl.chip });
}
// los casilleros que cubre la ficha recién puesta se iluminan un instante
function rlCover(nums) {
  const set = new Set(nums);
  document.querySelectorAll('#rt .rc.n').forEach((c) => c.classList.toggle('cov', set.has(+c.dataset.n)));
  clearTimeout(rl.covT); rl.covT = setTimeout(() => document.querySelectorAll('#rt .rc.cov').forEach((c) => c.classList.remove('cov')), 650);
}
function rlNote(t) {
  const el = $('rlnote'); if (!el) return;
  el.textContent = t; el.classList.add('on'); clearTimeout(rl.noteT);
  rl.noteT = setTimeout(() => el.classList.remove('on'), 2200);
}

function rlTableEvents(rt) {
  let x0 = 0, y0 = 0;
  const cancel = () => clearTimeout(rl.lpTimer);
  rt.addEventListener('pointerdown', (e) => {
    const c = e.target.closest('.rc'); cancel(); rl.swallow = false;
    if (!c || c.dataset.n === undefined) return;
    x0 = e.clientX; y0 = e.clientY;
    rl.lpTimer = setTimeout(() => { if (RLV && RLV.phase === 'betting') { rl.swallow = true; Snd.vib(18); Snd.click(); rlLensOpen(+c.dataset.n, true); } }, 430);
  });
  rt.addEventListener('pointermove', (e) => { if (Math.hypot(e.clientX - x0, e.clientY - y0) > 9) cancel(); });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) rt.addEventListener(ev, cancel);
  rt.addEventListener('contextmenu', (e) => e.preventDefault());
  rt.addEventListener('click', (e) => {
    if (rl.swallow) { rl.swallow = false; return; }
    const c = e.target.closest('.rc'); if (!c) return;
    if (c.dataset.k) { const e3 = c.dataset.k.startsWith('dozen') ? rlResolveDozen(e) : null; return e3 ? rlBet(e3) : rlBetKind(c.dataset.k); }
    const n = +c.dataset.n;
    if (rl.lensMode) { if (!RLV || RLV.phase !== 'betting') { Snd.click(); return toast('Apuestas cerradas'); } Snd.click(); return rlLensOpen(n); }
    rlBet(rlResolve(e, n));
  });
}

// ---------- fichas puestas sobre la mesa (pilas en el punto exacto de cada apuesta) ----------
function rlMarkerHtml(amount, won) {
  const v = rlDenom(amount), layers = amount >= 500 ? 3 : amount >= 100 ? 2 : 1;
  let h = '';
  for (let i = layers - 1; i >= 1; i--) h += `<i class="chip mini v${v} lay" style="--ly:${i * 3}px"></i>`;
  return `${h}<i class="chip mini v${v} top ${won ? 'won' : ''}">${rlKfmt(amount)}</i>`;
}
function rlMarkers() {
  const layer = $('mks'); if (!layer) return;
  const result = RLV.phase === 'result' && RLV.round ? RLV.round.result : null;
  const seen = new Set();
  for (const b of RLV.bets) {
    seen.add(b.key);
    let el = rl.marks.get(b.key);
    const won = result != null && b.nums.includes(result);
    const sig = b.amount + (won ? 'w' : '');
    if (!el) {
      el = document.createElement('div'); el.className = 'mk'; el.dataset.key = b.key;
      const p = RL.outside(b.key) ? rlCenter(b.key) : [RL.anchor(b.nums).x, RL.anchor(b.nums).y];
      el.style.cssText = rlPt(p[0], p[1]);
      layer.appendChild(el); el._sig = ''; el.classList.add('pop');
    }
    if (el._sig !== sig) {
      if (el._sig && !el.classList.contains('pop')) { el.classList.add('pop'); }
      el._sig = sig; el.dataset.amt = b.amount; el.dataset.won = won ? 1 : 0; el.innerHTML = rlMarkerHtml(b.amount, won);
      el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop');
    }
  }
  for (const [k, el] of rl.marks) if (!seen.has(k)) { el.remove(); rl.marks.delete(k); }
  for (const b of RLV.bets) if (!rl.marks.has(b.key)) rl.marks.set(b.key, layer.querySelector(`[data-key="${b.key}"]`));
}

// ---------- fin de ronda: las fichas ganadoras viajan al jugador, las perdedoras se barren ----------
function rlFlyClear() { rl.flyT.forEach(clearTimeout); rl.flyT = []; }
function rlFlySchedule(d) {
  rlFlyClear();
  if (reduceMotion()) return;
  const t = setTimeout(() => {
    const layer = $('mks'), tb = $('rt'); if (!layer || !tb || document.hidden) return;
    const w = document.querySelector('#rlhdr .pill.wal'), wb = w ? w.getBoundingClientRect() : null, rb = tb.getBoundingClientRect(), land = RLLAND.matches;
    let iw = 0, il = 0;
    for (const el of layer.children) {
      const b = el.getBoundingClientRect(), won = el.dataset.won === '1';
      let dx, dy, delay;
      if (won) { dx = (wb ? wb.left + wb.width / 2 : rb.left + rb.width / 2) - (b.left + b.width / 2); dy = (wb ? wb.top + wb.height / 2 : rb.top - 80) - (b.top + b.height / 2); delay = 60 * iw++; }
      else { dx = land ? -(b.left - rb.left) - 90 : 0; dy = land ? 0 : -(b.top - rb.top) - 90; delay = 40 * il++; }
      el.animate([{ translate: '0 0', scale: '1', opacity: 1 }, { translate: `${dx * 0.5}px ${dy * 0.5 - (won ? 26 : 0)}px`, scale: won ? '1.15' : '.9', opacity: 1, offset: 0.55 }, { translate: `${dx}px ${dy}px`, scale: won ? '.45' : '.7', opacity: 0 }],
        { duration: won ? 900 : 700, delay, easing: 'cubic-bezier(.5,0,.3,1)', fill: 'forwards' });
      if (won && iw === 1) rl.flyT.push(setTimeout(() => Snd.chip(), delay + 700));
    }
  }, 1700);
  rl.flyT.push(t);
}

// ================================================================ lupa
// Una ventana ampliada de tres filas alrededor del número: el centro (pleno), los 4 bordes (caballos), las 4 esquinas
// (cuadros) y, mas afuera, la calle y las 2 líneas. En la fila de arriba aparecen los ceros, y la canasta.
const RLL = { x0: -0.45, x1: 3.15, ry: 0.9 };
// al abrir con el dedo todavía apretado, la lupa no recibe toques hasta soltar (si no, el toque de soltar caería sobre una posición o el botón que quedó bajo el dedo)
function rlLensOpen(n, held) {
  rl.lens = n; rlLensRender(true);
  if (held) { rl.held = true; const el = $('rlens'); if (el) el.classList.add('hold'); }
}
for (const ev of ['pointerup', 'pointercancel']) document.addEventListener(ev, () => {
  if (!rl.held) return;
  rl.held = false; setTimeout(() => { const el = $('rlens'); if (el) el.classList.remove('hold'); }, 450);
}, true);
function rlLensClose() {
  rl.lens = null; const el = $('rlens'); if (el) { el.classList.remove('on'); setTimeout(() => { if (rl.lens == null && el.parentNode) el.remove(); }, 260); }
}
function rlLensGeom() {
  const n = rl.lens, zero = n === 0 || n === RLZ, r = zero ? 0 : Math.floor((n - 1) / 3);
  const y0 = r - 1;
  const card = Math.min(window.innerWidth - 24, 440), land = RLLAND.matches && window.innerHeight < 520;
  const avail = land ? Math.min(window.innerWidth * 0.55, 400) : card - 16;
  const maxU = land ? (window.innerHeight - 70) / (3 * RLL.ry) : 108;
  const U = Math.max(60, Math.floor(Math.min(avail / (RLL.x1 - RLL.x0), maxU)));
  return { zero, r, y0, U, Uy: U * RLL.ry, W: Math.round((RLL.x1 - RLL.x0) * U), H: Math.round(3 * U * RLL.ry) };
}
// las apuestas de la fila de los ceros están a 0,25 casilleros una de otra: se escalonan en vertical para que los círculos no se pisen
// (en la lupa de un número, hacia arriba, lejos de los círculos de ese número; en la de los ceros, alternadas arriba/abajo)
const rlNudge = (a, zero) => (a.y === 0 && (a.nums.includes(0) || a.nums.includes(RLZ)) ? (zero ? { 1: 16, 1.25: -15, 1.5: 16, 1.75: -15, 2: 16 } : { 1: -34, 1.25: -9, 1.5: -34, 1.75: -9, 2: -34 })[a.x] || 0 : 0);
function rlLensRender(open) {
  const n = rl.lens; if (n == null || !RLV) return;
  const g = rlLensGeom(), Ux = (x) => Math.round((x - RLL.x0) * g.U), Uy = (y) => Math.round((y - g.y0) * g.Uy);
  const mine = new Map(RLV.bets.map((b) => [b.key, b]));
  let cells = '';
  const cell = (m, x0, x1, y0, y1, on) => {
    if (y1 <= g.y0 || y0 >= g.y0 + 3) return '';
    return `<div class="lc ${RL.color(m)} ${on ? 'on' : ''}" data-n="${m}" style="left:${Ux(x0)}px;top:${Uy(y0)}px;width:${Ux(x1) - Ux(x0)}px;height:${Uy(y1) - Uy(y0)}px"><b>${rlLbl(m)}</b></div>`;
  };
  const focus = (m) => (g.zero ? m === 0 || m === RLZ : m === n);
  if (g.y0 <= -1) cells += cell(0, 0, 1.5, -1, 0, focus(0)) + cell(RLZ, 1.5, 3, -1, 0, focus(RLZ));
  for (let m = 1; m <= 36; m++) { const c = (m - 1) % 3, r = Math.floor((m - 1) / 3); cells += cell(m, c, c + 1, r, r + 1, focus(m)); }
  const list = g.zero ? RL.zeros() : RL.corona(n);
  const spots = list.map((a) => {
    const b = mine.get(a.key), cls = `hs t-${a.type} ${b ? 'has' : ''} ${a.type === 'pleno' ? 'big' : ''}`, dy = rlNudge(a, g.zero);
    return `<button class="${cls}" data-k="${a.key}" aria-label="${RL.name(a.nums)}" style="left:${Ux(a.x)}px;top:${Uy(a.y) + dy}px">${b ? rlMarkerHtml(b.amount) : a.type === 'pleno' ? '' : `<span class="plus">×${a.nums.length}</span>`}</button>`;
  }).join('');
  const inN = g.zero ? 0 : RLV.bets.filter((b) => b.nums.includes(n)).reduce((s, b) => s + b.amount, 0);
  const cost = g.zero ? 0 : RL.corona(n).reduce((s, a) => s + a.nums.length, 0) * rl.chip;
  const col = g.zero ? 'green' : RL.color(n), colTxt = { red: 'rojo', black: 'negro', green: 'verde' }[col];
  const html = `<div class="lens-card" role="dialog" aria-label="Lupa del ${g.zero ? 'cero' : n}">
    <div class="lens-hd"><span class="lbadge ${col}">${g.zero ? '0·00' : n}</span><b>${g.zero ? 'Los ceros' : `Lupa del ${n}`}</b><small>${g.zero ? 'canasta, caballos y tríos' : colTxt}</small><button class="lx" aria-label="Cerrar" onclick="rlLensClose()">✕</button></div>
    <div class="lens-body"><div class="lens-win" id="lwin" style="width:${g.W}px;height:${g.H}px">${cells}${spots}</div>
    <div class="lens-side"><div class="lens-info" id="linfo">${g.zero ? 'Tocá una posición: la ficha va justo ahí.' : 'Tocá cada posición alrededor del número: la ficha va justo ahí.'}</div>
      <div class="chips" id="lchips">${CHIPS.map((v) => chipBtn(v, v === rl.chip, `rlChip(${v})`)).join('')}</div>
      <div class="lens-act">${g.zero ? '' : `<button class="rlcrown" onclick="rlCrown()" ${RLV.balance < cost ? 'disabled' : ''}>👑 Corona · 🪙 ${fmt(cost)}</button>`}<button class="sec" onclick="rlCall('undo')">↶ Deshacer</button></div>
      <div class="me lens-tot">${inN ? `En juego en el ${n}: <b>🪙 ${fmt(inN)}</b>` : g.zero ? ' ' : 'Corona: una ficha en cada posición, con tantas unidades como números cubre.'}</div></div></div></div>`;
  let el = $('rlens');
  if (!el) { el = document.createElement('div'); el.id = 'rlens'; el.className = 'lens'; el.onclick = (e) => { if (e.target === el) rlLensClose(); }; $('rl').appendChild(el); void el.offsetWidth; }
  el.innerHTML = html; el.classList.add('on');
  const win = $('lwin');
  win.onpointerdown = (e) => { const s = e.target.closest('.hs'); if (s) rlLensPress(s.dataset.k); };
  win.onpointerup = win.onpointerleave = () => rlLensPress(null);
  win.onclick = (e) => { const s = e.target.closest('.hs'); if (s) rlBet(s.dataset.k.split('-').map(Number)); };
  rl.pressed = null;
  if (open) { document.querySelectorAll('#rt .rc.sel').forEach((c) => c.classList.remove('sel')); }
}
function rlLensPress(k) {
  const win = $('lwin'), info = $('linfo'); if (!win) return;
  const set = new Set(k ? k.split('-').map(Number) : []);
  win.querySelectorAll('.lc').forEach((c) => c.classList.toggle('cov', set.has(+c.dataset.n)));
  if (k) { const a = RL.ANCH.find((x) => x.key === k); info.innerHTML = `<b>${RL.name(a.nums)}</b> · paga ${a.mult - 1} a 1 · cubre ${a.nums.length} número${a.nums.length > 1 ? 's' : ''}`; }
}
async function rlCrown() {
  if (rl.lens == null || !RLV || RLV.phase !== 'betting') return;
  const n = rl.lens, cost = RL.corona(n).reduce((s, a) => s + a.nums.length, 0) * rl.chip;
  if (RLV.balance < cost) return toast('Saldo insuficiente');
  Snd.chip(); Snd.vib([12, 30, 12]);
  rlCover([n]);
  await rlCall('corona', { n, amount: rl.chip });
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && rl.lens != null) rlLensClose(); });

function rlChip(v) {
  rl.chip = v; Snd.click();
  document.querySelectorAll('#rlchips .chip,#lchips .chip').forEach((b) => b.classList.toggle('sel', b.textContent === String(chipLbl(v))));
  if (rl.lens != null) rlLensRender();
}
function rlToggleLens() { rl.lensMode = !rl.lensMode; Snd.click(); rlUpdate(); }

// ================================================================ pantalla
function rlBuild(app) {
  rlDispose();
  app.innerHTML = `<div id="rl" class="split"><div id="rlhdr" style="order:-1;grid-column:1/-1"></div>
    <div class="sa">
      <div class="status"><div id="rlst"></div><div class="bar"><i id="rlbar"></i></div></div>
      <div class="wheelwrap" id="rlcv"><div class="wshadow"></div><div id="rlres" class="resbig"></div><div id="rlbanner"></div></div>
      <div class="hist" id="rlhist"></div><div class="stats" id="rlstats"></div>
    </div>
    <div class="sb">
      <div class="rtw"><div class="rt" id="rt">${rlTableHtml()}<div class="mks" id="mks"></div></div></div>
      <div class="led" id="rlpl"></div>
      <div class="dock" id="dock">
        <div class="rlnote" id="rlnote"></div>
        <div class="chips" id="rlchips">${CHIPS.map((v) => chipBtn(v, v === rl.chip, `rlChip(${v})`)).join('')}</div>
        <div class="btns"><button class="sec" onclick="rlCall('undo')" aria-label="Deshacer">↶<span class="bl"> Deshacer</span></button><button class="sec" onclick="rlCall('clear')">Limpiar</button>
          <button class="sec" id="bRe" onclick="rlCall('rebet')">Repetir</button><button class="sec" onclick="rlCall('double')">×2</button>
          <button class="sec" id="bLens" onclick="rlToggleLens()" aria-label="Lupa">🔍<span class="bl"> Lupa</span></button></div>
        <div class="me" id="rlsum"></div></div>
    </div></div>`;
  rlTableEvents($('rt'));
  rl.built = true; rl.txt = ''; rl.resKey = ''; rl.marks = new Map();
  const id0 = ++rl.buildId;
  rlWheelInit(id0);
  clearInterval(rl.clock); rl.clock = setInterval(() => { if (screen !== 'rl') { clearInterval(rl.clock); rlDispose(); } else if (RLV && !document.hidden) rlStatus(performance.now()); }, 250);
}
SCREENS.rl = (app) => {
  if (!RLV) { rl.built = false; return (app.innerHTML = '<div class="lobby">Conectando…</div>'); }
  if (!rl.built || !$('rl')) rlBuild(app);
  rlUpdate();
};

function rlUpdate() {
  $('rlhdr').innerHTML = hdr(RLV.balance);
  const h = RLV.history.slice(-14);
  $('rlhist').innerHTML = h.map((n) => `<span class="${RL.color(n)}">${rlLbl(n)}</span>`).join('') || '<small style="opacity:.6">Sin giros todavía</small>';
  rlStats();
  const rt = $('rt'), open = RLV.phase === 'betting';
  rt.classList.toggle('closed', !open);
  rt.classList.toggle('lensmode', rl.lensMode);
  const resN = RLV.phase === 'result' && RLV.round ? RLV.round.result : null;
  rt.querySelectorAll('.rc').forEach((c) => {
    const n = c.dataset.n, k = c.dataset.k;
    const hit = resN != null && (n !== undefined ? +n === resN : RL.outside(k).nums.includes(resN));
    c.classList.toggle('hit', !!hit);
  });
  rlMarkers();
  document.querySelectorAll('#dock .btns button').forEach((b) => { b.disabled = !open && b.id !== 'bLens'; });
  $('bRe').disabled = !open || !RLV.canRebet;
  $('bLens').classList.toggle('ok', rl.lensMode); $('bLens').classList.toggle('sec', !rl.lensMode);
  $('rlsum').innerHTML = RLV.total ? `Apostado: <b style="color:var(--gold)">🪙 ${fmt(RLV.total)}</b> en ${RLV.bets.length} posición${RLV.bets.length > 1 ? 'es' : ''}` : (rl.lensMode ? 'Modo lupa: tocá un número para abrirlo' : 'Tocá el número o su borde · mantené apretado para la lupa');
  $('rlpl').innerHTML = '🎲 En la mesa: ' + (RLV.players.map((p) => `${esc(p.name)}${p.bet ? ` (🪙 ${fmt(p.bet)})` : ''}${p.online ? '' : ' 💤'}`).join(' · ') || '—');
  if (rl.lens != null) rlLensRender();
  // resultado de la ronda
  const key = RLV.phase + ':' + (RLV.round ? RLV.round.result : '');
  if (key !== rl.bannerKey) {
    rl.bannerKey = key;
    const b = $('rlbanner');
    if (RLV.phase === 'result' && RLV.round) {
      const y = RLV.round.you, col = { red: 'rojo', black: 'negro', green: 'verde' }[RLV.round.color];
      const oth = RLV.round.players.filter((p) => p.name !== me.name && p.net !== 0), others = oth.slice(0, 3).map((p) => `${esc(p.name)} ${p.net > 0 ? '+' : '−'}${fmt(Math.abs(p.net))}`).join(' · ') + (oth.length > 3 ? ` · y ${oth.length - 3} más` : '');
      const sub = `Salió ${rlLbl(RLV.round.result)} ${col}${others ? ' · ' + others : ''}`;
      b.innerHTML = y && y.bet > 0
        ? (y.net > 0 ? `<div class="banner win">🎉 ¡Ganaste +${fmt(y.net)} 🪙!<small>${sub}</small></div>` : y.net < 0 ? `<div class="banner lose">Perdiste −${fmt(-y.net)} 🪙<small>${sub}</small></div>` : `<div class="banner">Recuperaste lo apostado<small>${sub}</small></div>`)
        : `<div class="banner">Salió ${rlLbl(RLV.round.result)} ${col}<small>${others || 'No apostaste en esta ronda'}</small></div>`;
    } else b.innerHTML = '';
  }
  rlStatus(performance.now());
}

// calientes y fríos de los últimos giros (la mesa guarda hasta 30)
function rlStats() {
  const el = $('rlstats'); if (!el) return;
  const hs = RLV.history;
  if (hs.length < 6) { el.innerHTML = ''; return; }
  const cnt = new Map(), last = new Map();
  hs.forEach((n, i) => { cnt.set(n, (cnt.get(n) || 0) + 1); last.set(n, i); });
  const hot = [...cnt].filter(([, c]) => c > 1).sort((a, b) => b[1] - a[1] || last.get(b[0]) - last.get(a[0])).slice(0, 3);
  const cold = RL.WHEEL.map((n) => [n, last.has(n) ? last.get(n) : -1]).sort((a, b) => a[1] - b[1]).slice(0, 3).map((x) => x[0]);
  el.innerHTML = `<span title="Los que más salieron">🔥 ${hot.length ? hot.map(([n, c]) => `<b class="${RL.color(n)}">${rlLbl(n)}</b>×${c}`).join(' ') : '—'}</span><span title="Los que hace más que no salen">❄️ ${cold.map((n) => `<b class="${RL.color(n)}">${rlLbl(n)}</b>`).join(' ')}</span>`;
}

function rlStatus(now) {
  if (!RLV || !$('rlst')) return;
  let txt = '', pct = 0;
  if (RLV.phase === 'betting') {
    if (RLV.left == null) txt = 'Hagan sus apuestas · la ronda arranca con la primera ficha';
    else { const left = Math.max(0, rl.deadline - now); txt = `¡Apuesten! ${Math.ceil(left / 1000)} s`; pct = (left / RLV.betMs) * 100; }
  } else if (RLV.phase === 'spinning') { txt = '¡No va más!'; if (rl.spin) pct = Math.max(0, 100 - ((now - rl.spin.t0) / rl.spin.dur) * 100); }
  else txt = `Salió el ${rlLbl(RLV.round.result)}`;
  if (txt !== rl.txt) { rl.txt = txt; $('rlst').textContent = txt; }
  $('rlbar').style.transform = `scaleX(${(pct / 100).toFixed(3)})`;
  const landed = RLV.phase === 'result' || (RLV.phase === 'spinning' && rl.spin && rl.spin.done);
  const n = RLV.round ? RLV.round.result : RLV.history.length ? RLV.history[RLV.history.length - 1] : null;
  const show = n != null && (landed || RLV.phase === 'betting');
  const key = show ? n + (landed ? 'L' : 'h') : '-';
  if (key !== rl.resKey) {
    rl.resKey = key;
    const el = $('rlres');
    el.className = 'resbig ' + (show ? RL.color(n) + ' show' + (landed ? ' land' : '') : '');
    if (show) el.textContent = rlLbl(n);
  }
}

// ================================================================ rueda: cinemática (compartida por 3D y 2D)
// Una sola línea de tiempo determinista a partir del resultado del server: el rotor frena, la bola sale contra el sentido del
// rotor por la pista, baja entre los diamantes, rebota en los separadores y cae justo en el casillero ganador. Termina en p = 1.
const V_START = 3.2, V_IDLE = 0.5, V_DECEL = 4000; // rad/s del rotor (arranque y reposo) y ms que tarda en frenar después del giro
const BALL = { track: 0.84, dia: 0.745, fret: 0.668, pocket: 0.55, turns: 10, k: 2.4, r: 0.034 };
// pista inclinada de afuera hacia adentro (alto de la superficie según el radio)
const rlSurf = (r) => (r >= 0.68 ? 0.09 * Math.pow((r - 0.68) / 0.22, 2) : r >= 0.62 ? -0.045 * rlSmooth(0.68, 0.62, r) : -0.045);
const rlSmooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function rlRotorAt(now) {
  const sp = rl.spin;
  if (sp) {
    const D = sp.dur / 1000, p = Math.max(0, Math.min(1, (now - sp.t0) / sp.dur));
    const th = sp.w0 + V_IDLE * p * D + ((V_START - V_IDLE) * D * (1 - Math.pow(1 - p, 3))) / 3;
    if (p < 1) return th;
    const t = Math.min(V_DECEL, now - (sp.t0 + sp.dur)) / 1000, T = V_DECEL / 1000;
    const thEnd = sp.w0 + V_IDLE * D + ((V_START - V_IDLE) * D) / 3;
    return thEnd + V_IDLE * (t - (t * t) / T + (t * t * t) / (3 * T * T)); // frena hasta quedar quieto
  }
  return rl.ang;
}
function rlBallAt(p, idx) {
  const tau = idx * RLA, S = 2 * Math.PI * BALL.turns * Math.pow(1 - p, BALL.k);
  let psi = tau + S + Math.sin(p * 90) * 0.06 * Math.pow(1 - p, 3) * (p > 0.85 ? 1 : 0), r, hop = 0;
  const sk = (x) => Math.abs(Math.sin(Math.PI * x));
  if (p < 0.5) r = BALL.track - 0.02 * rlSmooth(0, 0.5, p);
  else if (p < 0.76) {
    const q = (p - 0.5) / 0.26, e = rlSmooth(0, 1, q);
    r = BALL.track - 0.02 + (BALL.dia - (BALL.track - 0.02)) * e + 0.012 * Math.sin(q * 22) * (1 - q);
    hop = 0.012 * sk(q * 3.1) * (1 - q * 0.4);                         // golpea los diamantes
  } else if (p < 0.9) {
    const q = (p - 0.76) / 0.14, e = rlSmooth(0, 1, q);
    r = BALL.dia + (BALL.fret - BALL.dia) * rlSmooth(0, 0.4, q) + (BALL.pocket + 0.03 - BALL.fret) * rlSmooth(0.35, 1, q);
    hop = 0.05 * sk(q * 2.5) * Math.pow(1 - q, 1.4); void e;           // rebotes grandes en los separadores
  } else {
    const q = (p - 0.9) / 0.1;
    r = BALL.pocket + 0.03 * (1 - rlSmooth(0, 0.55, q));
    hop = 0.016 * sk(q * 3) * Math.pow(1 - q, 1.2);                    // últimos saltitos y se asienta
  }
  const inPocket = p >= 0.76 ? rlSmooth(0.8, 0.97, p) : 0;
  const y = rlSurf(r) + BALL.r * 0.92 + hop;
  return { psi, r, y, hop, in: inPocket };
}
// pose de la escena en el instante `now`: ángulo del rotor, bola y ritmo de la cámara
function rlPose(now) {
  const sp = rl.spin, V = RLV;
  let th = rl.ang, ball = null, cam = 0, active = false, p = 0, hl = 0;
  if (sp && V && (V.phase === 'spinning' || V.phase === 'result' || sp.done)) {
    p = Math.max(0, Math.min(1, (now - sp.t0) / sp.dur));
    th = rlRotorAt(now);
    if (p < 1) {
      const b = rlBallAt(p, sp.idx);
      ball = { phi: th + b.psi, r: b.r, y: b.y, psi: b.psi, p, in: b.in, show: Math.min(1, p / 0.04) };
      cam = rlSmooth(0.5, 0.97, p); active = true;
    } else {
      const b = rlBallAt(1, sp.idx);
      ball = { phi: th + b.psi, r: b.r, y: b.y, psi: b.psi, p: 1, in: 1, show: 1 };
      const t = now - (sp.t0 + sp.dur);
      cam = 1 - rlSmooth(0, 2600, t);
      active = t < V_DECEL || cam > 0.001;
      if (V.phase === 'result') hl = 1;
      if (!active) { rl.ang = th; sp.done = true; }
    }
    if (p >= 1) sp.done = true;
  } else if (V && V.phase !== 'betting' && V.round) {
    ball = rlRestBall(th, V.round.result); hl = 1;
  } else if (V && V.history.length) ball = rlRestBall(th, V.history[V.history.length - 1]);
  return { th, ball, cam, active, p, hl };
}
function rlRestBall(th, n) {
  const b = rlBallAt(1, rlIdx(n));
  return { phi: th + b.psi, r: b.r, y: b.y, psi: b.psi, p: 1, in: 1, show: 1 };
}

// ---------- ciclo de dibujo a demanda ----------
function rlKick() { rl.dirty = true; if (!rl.raf && screen === 'rl') rl.raf = requestAnimationFrame(rlLoop); }
function rlLoop(ts) {
  rl.raf = 0;
  if (screen !== 'rl' || !RLV || document.hidden) { rl.lastTs = 0; return; }
  const now = performance.now(), pose = rlPose(now);
  rlDraw(pose, now);
  rl.dirty = false;
  rlFrameReport(ts, pose.active);
  if (pose.ball && pose.active && pose.ball.p > 0.7 && pose.ball.p < 1) { // tic-tic al pasar por los casilleros
    const idx = Math.floor((((pose.ball.psi % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) / RLA + 0.5) % 38;
    if (idx !== rl.tickIdx) { rl.tickIdx = idx; if (now - rl.tickT > 55) { Snd.tick(0.03 + 0.05 * pose.ball.p); rl.tickT = now; } }
  }
  if (RLV.phase === 'spinning' && rl.spin && !rl.spin.done) { // un cierre exacto: la bola tiene que haber caído cuando llega el resultado
    if ((now - rl.spin.t0) >= rl.spin.dur) rl.spin.done = true;
  }
  if (pose.active || rl.dirty || (RLV.phase === 'spinning' && rl.spin && !rl.spin.done)) rl.raf = requestAnimationFrame(rlLoop);
  else rl.g3 && (rl.g3.idle = true);
}
// tiempo de frame medido (solo con la rueda en movimiento y frames seguidos) para que Gfx pase a modo liviano si el celular no da abasto
function rlFrameReport(ts, moving) {
  const dt = ts - rl.lastTs; rl.lastTs = moving ? ts : 0;
  if (!moving || !(dt > 0) || dt > 250 || !rlHasGfx() || !Gfx.report) return;
  const f = rl.frames; f.push(dt); if (f.length > 6) f.shift();
  if (f.length >= 4) { Gfx.report(f.reduce((a, b) => a + b, 0) / f.length); rlGfxCheck(); }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && screen === 'rl') rlKick(); });
window.addEventListener('resize', () => { if (screen === 'rl' && $('rlcv')) { rlResize(); if (rl.lens != null) rlLensRender(); rlKick(); } });

function rlDispose() {
  clearInterval(rl.clock); rl.clock = 0; cancelAnimationFrame(rl.raf); rl.raf = 0; rl.buildId++;
  rlWheelFree();
}
// libera solo la rueda (3D o 2D): se usa al cambiar el modo de gráficos con la pantalla abierta
function rlWheelFree() {
  if (rl.g3) {
    const g = rl.g3; rl.g3 = null;
    try { g.scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); const ms = o.material ? [].concat(o.material) : []; ms.forEach((m) => { for (const k in m) if (m[k] && m[k].isTexture) m[k].dispose(); m.dispose(); }); }); if (g.env) g.env.dispose(); g.renderer.dispose(); g.renderer.forceContextLoss(); } catch (e) {}
  }
  rl.g2 = null; rl.mode = '';
  document.querySelectorAll('#rlcv .wcv').forEach((c) => c.remove());
}

// ================================================================ rueda 3D (three.js)
const rlRoot = (a, r) => [r * Math.sin(a), -r * Math.cos(a)]; // ángulo desde las 12 en sentido horario -> x, z
// Gráficos (selector del panel 🔊): 'auto'/'high' = 3D completo, 'low' = 3D liviano, '2d' = sin three.js.
const rlHasGfx = () => typeof Gfx !== 'undefined'; // `Gfx` es un const global de audio.js (no cuelga de window)
const rlGfx = () => ({ use3d: !rlHasGfx() || Gfx.use3d !== false, low: rlHasGfx() && !!Gfx.low });
const rlGfxSig = () => { const g = rlGfx(); return (g.use3d ? '3d' : '2d') + (g.low ? 'L' : 'H'); };
async function rlWheelInit(bid) {
  const wrap = $('rlcv'), gx = rlGfx();
  rl.gfxSig = rlGfxSig(); rl.frames = []; rl.lastTs = 0;
  let ok = false;
  if (gx.use3d) { try { ok = await need3d(); } catch (e) { ok = false; } }
  if (bid !== rl.buildId || !$('rlcv')) return;
  if (ok) {
    try { if (await rl3Build(wrap, bid, gx.low)) { rlResize(); rlKick(); return; } } catch (e) { console.warn('3D', e); }
    if (bid !== rl.buildId) return;
  }
  rl2Build(wrap, gx.low); rlResize(); rlKick();
}
// el modo cambió (panel o detección automática de lentitud): se arma otra rueda sin tocar el resto de la pantalla
function rlGfxCheck() {
  if (screen !== 'rl' || !rl.built || !$('rlcv') || rl.gfxSig === rlGfxSig()) return;
  rlWheelFree(); rlWheelInit(++rl.buildId);
}
let rlGfxHooked = false;
function rlGfxHook() { if (!rlGfxHooked && rlHasGfx() && Gfx.onChange) { rlGfxHooked = true; Gfx.onChange(rlGfxCheck); } }
function rlResize() {
  const wrap = $('rlcv'); if (!wrap) return;
  const w = Math.round(wrap.clientWidth), h = Math.round(wrap.clientHeight);
  if (!w || !h) return;
  if (rl.g3) {
    const g = rl.g3; g.renderer.setSize(w, h, false); g.cam.aspect = w / h;
    g.fit = rl3Fit(w / h); g.cam.updateProjectionMatrix();
  } else if (rl.g2) rl2Size(wrap);
}
const rl3Fit = (asp) => Math.max(1, 1.04 / (0.92 * asp)); // la rueda entra a lo ancho aunque la caja sea angosta

function rlCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
async function rlFonts() { try { if (document.fonts && document.fonts.load) await Promise.race([document.fonts.load('700 40px "Playfair Display"'), new Promise((r) => setTimeout(r, 900))]); } catch (e) {} }

// madera procesal: vetas, poros y brillo
function rlWoodTex(w, h, base, seed) {
  const c = rlCanvas(w, h), x = c.getContext('2d');
  let s = seed; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  x.fillStyle = base; x.fillRect(0, 0, w, h);
  for (let i = 0; i < 260; i++) {
    const px = rnd() * w, a = 0.04 + rnd() * 0.12, dark = rnd() < 0.7;
    x.strokeStyle = dark ? `rgba(20,8,2,${a})` : `rgba(255,190,110,${a * 0.5})`; x.lineWidth = 0.6 + rnd() * 2.4;
    x.beginPath(); x.moveTo(px, 0);
    for (let y = 0; y <= h; y += 24) x.lineTo(px + Math.sin(y * 0.02 + i) * (3 + rnd() * 5), y);
    x.stroke();
  }
  const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, 'rgba(255,255,255,.07)'); g.addColorStop(1, 'rgba(0,0,0,.18)'); x.fillStyle = g; x.fillRect(0, 0, w, h);
  return c;
}
// textura del anillo de casilleros del rotor (mapeo plano: el mundo [-1,1] ocupa toda la textura)
function rlRotorTex(S) {
  const c = rlCanvas(S, S), x = c.getContext('2d'), R0 = S / 2, cx = R0, cy = R0;
  const fill = { red: ['#e0243a', '#7a0c19'], black: ['#3a3a43', '#050507'], green: ['#16b867', '#075a31'] };
  const rIn = R0 * 0.38, rOut = R0 * 0.672;
  x.fillStyle = '#1a0f06'; x.beginPath(); x.arc(cx, cy, R0 * 0.7, 0, 7); x.fill();
  for (let i = 0; i < 38; i++) {
    const n = RL.WHEEL[i], a0 = (i - 0.5) * RLA - Math.PI / 2, a1 = (i + 0.5) * RLA - Math.PI / 2, col = fill[RL.color(n)];
    const g = x.createRadialGradient(cx, cy, rIn, cx, cy, rOut);
    g.addColorStop(0, col[1]); g.addColorStop(0.45, col[0]); g.addColorStop(0.9, col[0]); g.addColorStop(1, col[1]);
    x.beginPath(); x.arc(cx, cy, rOut, a0, a1); x.arc(cx, cy, rIn, a1, a0, true); x.closePath(); x.fillStyle = g; x.fill();
    // sombra interna en los bordes del casillero (oclusión ambiental pintada)
    const sg = x.createLinearGradient(0, 0, 0, 1);
    x.save(); x.beginPath(); x.arc(cx, cy, rOut, a0, a1); x.arc(cx, cy, rIn, a1, a0, true); x.closePath(); x.clip();
    x.translate(cx, cy); x.rotate(i * RLA);
    const lg = x.createLinearGradient(-R0 * 0.05, 0, R0 * 0.05, 0); lg.addColorStop(0, 'rgba(0,0,0,.5)'); lg.addColorStop(0.28, 'rgba(0,0,0,0)'); lg.addColorStop(0.72, 'rgba(0,0,0,0)'); lg.addColorStop(1, 'rgba(0,0,0,.5)');
    x.fillStyle = lg; x.fillRect(-R0 * 0.05, -R0, R0 * 0.1, R0); void sg;
    x.restore();
    // número: va a lo largo del radio, legible desde el centro hacia afuera
    x.save(); x.translate(cx, cy); x.rotate(i * RLA); x.translate(0, -R0 * 0.52); x.rotate(-Math.PI / 2);
    x.fillStyle = '#fff'; x.font = `700 ${R0 * 0.092}px "Playfair Display",Georgia,serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.shadowColor = '#000c'; x.shadowBlur = R0 * 0.012;
    x.fillText(rlLbl(n), 0, 0); x.restore();
  }
  x.strokeStyle = '#f0cf6b'; x.lineWidth = R0 * 0.012; x.beginPath(); x.arc(cx, cy, rOut, 0, 7); x.stroke(); x.lineWidth = R0 * 0.008; x.beginPath(); x.arc(cx, cy, rIn, 0, 7); x.stroke();
  return c;
}
function rlTrackTex(S) {
  const c = rlCanvas(S, S), x = c.getContext('2d'), R0 = S / 2;
  const g = x.createRadialGradient(R0, R0, R0 * 0.66, R0, R0, R0 * 0.92);
  g.addColorStop(0, '#0d0907'); g.addColorStop(0.55, '#2b1b10'); g.addColorStop(1, '#4a3019');
  x.fillStyle = g; x.fillRect(0, 0, S, S);
  x.strokeStyle = 'rgba(240,207,107,.22)'; x.lineWidth = R0 * 0.004;
  for (let i = 0; i < 5; i++) { x.beginPath(); x.arc(R0, R0, R0 * (0.72 + i * 0.04), 0, 7); x.stroke(); }
  return c;
}
function rlSoftTex() { const c = rlCanvas(64, 64), x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 2, 32, 32, 30); g.addColorStop(0, 'rgba(0,0,0,.55)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); return c; }

async function rl3Build(wrap, bid, low) {
  await rlFonts();
  if (bid !== rl.buildId) return false;
  // calidad: en `low` (modo liviano) = pixel ratio 1, sin antialias ni mapa de entorno, materiales estándar, texturas y mallas a la mitad
  const Q = low ? { aa: false, pr: 1, env: false, aniso: 1, tex: 0.5, seg: 56, tor: 64, ball: [16, 10], knob: [16, 10], cyl: 12, hl: 3, phys: false }
    : { aa: true, pr: 2, env: true, aniso: 8, tex: 1, seg: 112, tor: 128, ball: [28, 18], knob: [32, 20], cyl: 24, hl: 6, phys: true };
  const T = THREE, cv = document.createElement('canvas'); cv.className = 'wcv'; cv.id = 'wheel3'; cv.setAttribute('aria-label', 'Rueda de la ruleta'); wrap.insertBefore(cv, wrap.firstChild);
  const renderer = new T.WebGLRenderer({ canvas: cv, antialias: Q.aa, alpha: true, powerPreference: low ? 'default' : 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, Q.pr));
  renderer.outputColorSpace = T.SRGBColorSpace; renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.12;
  renderer.setClearColor(0x000000, 0);
  const scene = new T.Scene();
  let env = null;
  if (Q.env) try { const pm = new T.PMREMGenerator(renderer); env = pm.fromScene(new T.RoomEnvironment(), 0.04).texture; pm.dispose(); scene.environment = env; } catch (e) { env = null; }
  const aniso = Math.min(Q.aniso, renderer.capabilities.getMaxAnisotropy());
  const tex = (canvas, repeat) => { const t = new T.CanvasTexture(canvas); t.colorSpace = T.SRGBColorSpace; t.anisotropy = aniso; if (repeat) { t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); } return t; };
  const ts = (n) => Math.round(n * Q.tex);
  const woodT = tex(rlWoodTex(ts(512), ts(512), '#4a230f', 7), [3, 1]), woodT2 = tex(rlWoodTex(ts(512), ts(512), '#4a2612', 19)), rotorT = tex(rlRotorTex(ts(1024))), trackT = tex(rlTrackTex(ts(512)));
  const Phys = (o) => { if (!Q.phys) { delete o.clearcoat; delete o.clearcoatRoughness; } return new (Q.phys ? T.MeshPhysicalMaterial : T.MeshStandardMaterial)(o); }; // el clearcoat cuesta un pase extra de sombreado por pixel
  const wood = Phys({ map: woodT, emissive: low ? 0x3a1d0c : 0, roughness: 0.4, metalness: 0.0, clearcoat: 0.8, clearcoatRoughness: 0.18, envMapIntensity: 0.32 });
  const wood2 = Phys({ map: woodT2, emissive: low ? 0x3a1d0c : 0, roughness: 0.42, clearcoat: 0.6, clearcoatRoughness: 0.25, envMapIntensity: 0.32 });
  const track = Phys({ map: trackT, emissive: low ? 0x1c130b : 0, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 0.9, side: T.DoubleSide });
  const brass = new T.MeshStandardMaterial({ color: 0xe0b455, metalness: low ? 0.55 : 1, roughness: low ? 0.4 : 0.26, emissive: low ? 0x3a2a08 : 0, envMapIntensity: 1.25, side: T.DoubleSide });
  const brassDark = new T.MeshStandardMaterial({ color: 0xb98a2e, metalness: low ? 0.55 : 1, roughness: low ? 0.45 : 0.36, emissive: low ? 0x2a1c05 : 0, envMapIntensity: 1.1, side: T.DoubleSide });
  const pockets = new T.MeshStandardMaterial({ map: rotorT, roughness: 0.34, metalness: 0.08, emissive: 0xffffff, emissiveMap: rotorT, emissiveIntensity: 0.28, envMapIntensity: 0.6, side: T.DoubleSide });
  const ballMat = Phys({ color: 0xfaf6ee, roughness: 0.12, metalness: 0.0, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1.4 });
  // UV planar: el mundo [-1,1] ocupa toda la textura
  const planar = (geo) => { const p = geo.attributes.position, uv = new Float32Array(p.count * 2); for (let i = 0; i < p.count; i++) { uv[i * 2] = 0.5 + p.getX(i) / 2; uv[i * 2 + 1] = 0.5 - p.getZ(i) / 2; } geo.setAttribute('uv', new T.BufferAttribute(uv, 2)); return geo; };
  const lathe = (pts, seg = Q.seg) => new T.LatheGeometry(pts.map(([r, y]) => new T.Vector2(r, y)), seg);
  const add = (parent, geo, mat) => { const m = new T.Mesh(geo, mat); parent.add(m); return m; };

  // ---- estático: cuenco de madera, pista, aros de bronce, diamantes
  const base = new T.Group(); scene.add(base);
  add(base, lathe([[0, -0.3], [0.9, -0.3], [0.99, -0.22], [1.0, -0.1], [1.0, 0.05], [0.985, 0.095], [0.93, 0.115]]), wood).material.side = T.DoubleSide;
  add(base, lathe([[0.93, 0.115], [0.9, 0.095]], Q.seg), wood2);
  const trackPts = []; for (let i = 0; i <= 14; i++) { const r = 0.9 - (0.22 * i) / 14; trackPts.push([r, rlSurf(r) + 0.001]); }
  add(base, planar(lathe(trackPts, Q.tor)), track);
  const ringOuter = add(base, new T.TorusGeometry(0.915, 0.014, 12, Q.tor), brass); ringOuter.rotation.x = Math.PI / 2; ringOuter.position.y = 0.1;
  const ringIn = add(base, new T.TorusGeometry(0.682, 0.01, 10, Q.tor), brass); ringIn.rotation.x = Math.PI / 2; ringIn.position.y = 0.002;
  const rimTop = add(base, new T.TorusGeometry(0.985, 0.016, 12, Q.tor), brassDark); rimTop.rotation.x = Math.PI / 2; rimTop.position.y = 0.075;
  const diaGeo = new T.OctahedronGeometry(0.02, 0); diaGeo.scale(1, 0.6, 1.6);
  const dia = new T.InstancedMesh(diaGeo, brass, 8); const dm = new T.Object3D();
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2 + 0.2, [px, pz] = rlRoot(a, 0.765); dm.position.set(px, rlSurf(0.765) + 0.014, pz); dm.rotation.set(0, -a, 0); dm.updateMatrix(); dia.setMatrixAt(i, dm.matrix); }
  base.add(dia);

  // ---- rotor: anillo de casilleros, separadores, cono, torreta y brazos
  const rotor = new T.Group(); scene.add(rotor);
  add(rotor, planar(lathe([[0.672, 0.0], [0.655, -0.03], [0.62, -0.044], [0.42, -0.048]], Q.tor)), pockets);
  const fretGeo = new T.BoxGeometry(0.011, 0.056, 0.27);
  const frets = new T.InstancedMesh(fretGeo, brass, 38), fm = new T.Object3D();
  for (let i = 0; i < 38; i++) { const a = (i + 0.5) * RLA, [px, pz] = rlRoot(a, 0.535); fm.position.set(px, -0.02, pz); fm.rotation.set(0, -a, 0); fm.updateMatrix(); frets.setMatrixAt(i, fm.matrix); }
  rotor.add(frets);
  const lip = add(rotor, new T.TorusGeometry(0.672, 0.011, 10, Q.tor), brass); lip.rotation.x = Math.PI / 2; lip.position.y = 0.002;
  add(rotor, lathe([[0.42, -0.05], [0.4, 0.0], [0.33, 0.03], [0.22, 0.075], [0.12, 0.125], [0.07, 0.15]], Q.seg * 0.85 | 0), brass);
  const cyl = add(rotor, new T.CylinderGeometry(0.03, 0.04, 0.17, Q.cyl), brass); cyl.position.y = 0.2;
  const knob = add(rotor, new T.SphereGeometry(0.052, Q.knob[0], Q.knob[1]), brass); knob.position.y = 0.3;
  for (let k = 0; k < 4; k++) {
    const arm = new T.Group(); arm.rotation.y = (k * Math.PI) / 2; rotor.add(arm);
    const rod = add(arm, new T.CylinderGeometry(0.011, 0.011, 0.2, 10), brass); rod.rotation.z = Math.PI / 2; rod.position.set(0.1 + 0.05, 0.26, 0);
    const bl = add(arm, new T.SphereGeometry(0.026, 16, 12), brass); bl.position.set(0.255, 0.26, 0);
  }
  // casillero ganador resaltado (se enciende en el resultado)
  const hlG = new T.BufferGeometry(), hv = [], hi = [], SEG = Q.hl;
  for (let j = 0; j <= SEG; j++) { const a = (j / SEG - 0.5) * RLA * 0.96; for (const rr of [0.43, 0.64]) { const [px, pz] = rlRoot(a, rr); hv.push(px, -0.012, pz); } }
  for (let j = 0; j < SEG; j++) { const a = j * 2; hi.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  hlG.setAttribute('position', new T.Float32BufferAttribute(hv, 3)); hlG.setIndex(hi);
  const hlM = new T.MeshBasicMaterial({ color: 0xffd45a, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide });
  const hl = new T.Mesh(hlG, hlM); hl.visible = false; rotor.add(hl);

  // ---- bola y su sombra
  const ball = new T.Mesh(new T.SphereGeometry(BALL.r, Q.ball[0], Q.ball[1]), ballMat); ball.visible = false; scene.add(ball);
  const shT = new T.CanvasTexture(rlSoftTex());
  const shadow = new T.Mesh(new T.PlaneGeometry(0.14, 0.14), new T.MeshBasicMaterial({ map: shT, transparent: true, depthWrite: false })); shadow.rotation.x = -Math.PI / 2; shadow.visible = false; scene.add(shadow);

  // ---- luces: cálida arriba, un contraluz frío y un punto para los brillos del bronce
  scene.add(new T.HemisphereLight(0xfff0d8, 0x2a1608, low ? 0.95 : 0.55));
  const key = new T.DirectionalLight(0xffd9a2, 2.1); key.position.set(-1.4, 2.6, 1.6); scene.add(key);
  const rim = new T.DirectionalLight(0x9db8ff, 0.7); rim.position.set(1.8, 1.4, -1.2); scene.add(rim);
  if (!low) { const glint = new T.PointLight(0xffe2b0, 1.1, 4); glint.position.set(0.2, 1.2, 0.4); scene.add(glint); } // la luz puntual suma un cálculo por pixel

  const cam = new T.PerspectiveCamera(30, 1, 0.1, 20);
  rl.g3 = { renderer, scene, cam, rotor, ball, shadow, hl, hlM, env, fit: 1, idle: true, base: new T.Vector3(0, 0, 0), tmp: new T.Vector3() };
  rl.mode = '3d';
  return true;
}

// la cámara queda arriba y un poco de frente; al final del giro se acerca despacio y sigue a la bola
function rl3Cam(pose) {
  const g = rl.g3, k = pose.cam, f = g.fit, el = 54 - 8 * k, d = 3.95 * f * (1 - 0.07 * k), a = (el * Math.PI) / 180;
  let tx = 0, tz = 0;
  if (pose.ball && k > 0) { const [bx, bz] = rlRoot(pose.ball.phi, pose.ball.r); tx = bx * 0.18 * k; tz = bz * 0.18 * k; }
  g.cam.position.set(tx, Math.sin(a) * d, tz + Math.cos(a) * d + 0.06);
  g.cam.lookAt(tx * 0.9, -0.04, tz * 0.9 + 0.02);
}
function rl3Draw(pose, now) {
  const g = rl.g3; if (!g) return;
  g.rotor.rotation.y = -pose.th;
  const b = pose.ball;
  if (b) {
    const [bx, bz] = rlRoot(b.phi, b.r), sc = 0.4 + 0.6 * b.show;
    g.ball.visible = true; g.ball.position.set(bx, b.y + 0.02 * (1 - b.show), bz); g.ball.scale.setScalar(sc);
    g.ball.rotation.y = b.phi * 3; g.ball.rotation.x = b.psi * 2;
    g.shadow.visible = true; g.shadow.position.set(bx + 0.012, rlSurf(b.r) + 0.004, bz + 0.012);
    g.shadow.material.opacity = 0.25 + 0.6 * Math.max(0, 1 - (b.y - rlSurf(b.r) - BALL.r) * 14);
    g.shadow.scale.setScalar(0.7 + (b.y - rlSurf(b.r)) * 4);
  } else { g.ball.visible = false; g.shadow.visible = false; }
  const res = RLV && RLV.phase === 'result' && RLV.round ? RLV.round.result : null;
  if (res != null && pose.hl) {
    const i = rlIdx(res); g.hl.visible = true; g.hl.rotation.y = -i * RLA;
    g.hlM.opacity = 0.62 + 0.3 * Math.sin(now / 170);
  } else g.hl.visible = false;
  rl3Cam(pose);
  g.renderer.render(g.scene, g.cam);
}

// ================================================================ rueda 2D (respaldo sin WebGL)
function rl2Build(wrap, low) {
  const cv = document.createElement('canvas'); cv.className = 'wcv'; cv.id = 'wheel'; wrap.insertBefore(cv, wrap.firstChild);
  rl.g2 = { cv, pr: low ? 1 : 2 }; rl.mode = '2d';
  if (document.fonts && document.fonts.load) document.fonts.load('700 20px "Playfair Display"').then(() => { if (rl.g2) { rl2Size($('rlcv')); rlKick(); } });
}
function rl2Size(wrap) {
  const g = rl.g2, cv = g.cv, dpr = Math.min(window.devicePixelRatio || 1, g.pr);
  const w = Math.round(wrap.clientWidth * dpr), h = Math.round(wrap.clientHeight * dpr);
  cv.width = w; cv.height = h; g.S = Math.min(w, h); g.rim = rl2Rim(Math.round(g.S)); g.rot = rl2Rotor(Math.round(g.S));
}
function rl2Rim(S) {
  const c = rlCanvas(S, S), x = c.getContext('2d'), R0 = S / 2;
  let g = x.createRadialGradient(R0, R0, R0 * 0.82, R0, R0, R0);
  g.addColorStop(0, '#7a4e26'); g.addColorStop(0.45, '#9a6630'); g.addColorStop(1, '#2a1709');
  x.fillStyle = g; x.beginPath(); x.arc(R0, R0, R0 * 0.99, 0, 7); x.fill();
  x.strokeStyle = '#f0cf6b'; x.lineWidth = R0 * 0.014; x.beginPath(); x.arc(R0, R0, R0 * 0.915, 0, 7); x.stroke();
  g = x.createRadialGradient(R0, R0, R0 * 0.66, R0, R0, R0 * 0.9);
  g.addColorStop(0, '#0e0e10'); g.addColorStop(0.55, '#2a2a2e'); g.addColorStop(1, '#4a4a50');
  x.fillStyle = g; x.beginPath(); x.arc(R0, R0, R0 * 0.9, 0, 7); x.fill();
  return c;
}
function rl2Rotor(S) {
  const c = rlCanvas(S, S), x = c.getContext('2d'), R0 = S / 2, cx = R0, cy = R0;
  const fill = { red: ['#e0243a', '#8e0f1e'], black: ['#34343b', '#0b0b0e'], green: ['#16a65e', '#0a5c33'] };
  for (let i = 0; i < 38; i++) {
    const n = RL.WHEEL[i], a0 = (i - 0.5) * RLA - Math.PI / 2, a1 = (i + 0.5) * RLA - Math.PI / 2, col = fill[RL.color(n)];
    const g = x.createRadialGradient(cx, cy, R0 * 0.4, cx, cy, R0 * 0.672);
    g.addColorStop(0, col[1]); g.addColorStop(0.5, col[0]); g.addColorStop(1, col[1]);
    x.beginPath(); x.arc(cx, cy, R0 * 0.672, a0, a1); x.arc(cx, cy, R0 * 0.4, a1, a0, true); x.closePath(); x.fillStyle = g; x.fill();
    x.strokeStyle = '#e8c35a'; x.lineWidth = R0 * 0.006; x.beginPath(); x.moveTo(cx + Math.cos(a0) * R0 * 0.4, cy + Math.sin(a0) * R0 * 0.4); x.lineTo(cx + Math.cos(a0) * R0 * 0.672, cy + Math.sin(a0) * R0 * 0.672); x.stroke();
    x.save(); x.translate(cx, cy); x.rotate(i * RLA); x.translate(0, -R0 * 0.6);
    x.fillStyle = '#fff'; x.font = `700 ${R0 * 0.066}px "Playfair Display",Georgia,serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.shadowColor = '#000a'; x.shadowBlur = R0 * 0.01;
    x.fillText(rlLbl(n), 0, 0); x.restore();
  }
  x.strokeStyle = '#e8c35a'; x.lineWidth = R0 * 0.012; x.beginPath(); x.arc(cx, cy, R0 * 0.672, 0, 7); x.stroke(); x.beginPath(); x.arc(cx, cy, R0 * 0.4, 0, 7); x.stroke();
  let g = x.createRadialGradient(cx - R0 * 0.08, cy - R0 * 0.1, R0 * 0.02, cx, cy, R0 * 0.4);
  g.addColorStop(0, '#fff0b0'); g.addColorStop(0.35, '#d9b24a'); g.addColorStop(0.75, '#7a5a16'); g.addColorStop(1, '#2e2008');
  x.fillStyle = g; x.beginPath(); x.arc(cx, cy, R0 * 0.39, 0, 7); x.fill();
  for (let k = 0; k < 4; k++) {
    x.save(); x.translate(cx, cy); x.rotate((k * Math.PI) / 2);
    g = x.createLinearGradient(-R0 * 0.02, 0, R0 * 0.02, 0); g.addColorStop(0, '#fff3c0'); g.addColorStop(0.5, '#e8c35a'); g.addColorStop(1, '#6e5010');
    x.fillStyle = g; x.fillRect(-R0 * 0.016, -R0 * 0.27, R0 * 0.032, R0 * 0.27);
    x.fillStyle = '#e8c35a'; x.beginPath(); x.arc(0, -R0 * 0.27, R0 * 0.03, 0, 7); x.fill(); x.restore();
  }
  x.fillStyle = '#fff8d8'; x.beginPath(); x.arc(cx, cy, R0 * 0.07, 0, 7); x.fill();
  return c;
}
function rl2Draw(pose, now) {
  const g = rl.g2; if (!g || !g.rim) return;
  const cv = g.cv, x = cv.getContext('2d'), S = g.S, R0 = S / 2, ox = (cv.width - S) / 2, oy = (cv.height - S) / 2;
  x.clearRect(0, 0, cv.width, cv.height);
  x.save(); x.translate(ox, oy);
  x.drawImage(g.rim, 0, 0);
  x.save(); x.translate(R0, R0); x.rotate(pose.th); x.drawImage(g.rot, -R0, -R0);
  const res = RLV && RLV.phase === 'result' && RLV.round ? RLV.round.result : null;
  if (res != null && pose.hl) {
    const i = rlIdx(res), a0 = (i - 0.5) * RLA - Math.PI / 2, a1 = (i + 0.5) * RLA - Math.PI / 2;
    x.beginPath(); x.arc(0, 0, R0 * 0.672, a0, a1); x.arc(0, 0, R0 * 0.4, a1, a0, true); x.closePath();
    x.fillStyle = `rgba(255,236,140,${0.3 + 0.2 * Math.sin(now / 160)})`; x.fill(); x.strokeStyle = '#fff6c2'; x.lineWidth = R0 * 0.014; x.stroke();
  }
  x.restore();
  const b = pose.ball;
  if (b) {
    const bx = R0 + Math.sin(b.phi) * b.r * R0 * 1.0, by = R0 - Math.cos(b.phi) * b.r * R0 * 1.0 - b.y * R0 * 0.2, br = R0 * 0.032 * (0.5 + 0.5 * b.show);
    x.fillStyle = '#0006'; x.beginPath(); x.ellipse(bx + br * 0.5, by + br * 0.9, br, br * 0.7, 0, 0, 7); x.fill();
    const gg = x.createRadialGradient(bx - br * 0.35, by - br * 0.4, br * 0.1, bx, by, br);
    gg.addColorStop(0, '#fff'); gg.addColorStop(0.6, '#d8d8d8'); gg.addColorStop(1, '#8a8a8a');
    x.fillStyle = gg; x.beginPath(); x.arc(bx, by, br, 0, 7); x.fill();
  }
  const gl = x.createRadialGradient(R0 * 0.68, R0 * 0.5, R0 * 0.05, R0, R0, R0 * 0.99);
  gl.addColorStop(0, 'rgba(255,255,255,.2)'); gl.addColorStop(0.45, 'rgba(255,255,255,0)'); gl.addColorStop(1, 'rgba(0,0,0,.32)');
  x.fillStyle = gl; x.beginPath(); x.arc(R0, R0, R0 * 0.985, 0, 7); x.fill();
  x.restore();
}
function rlDraw(pose, now) { if (rl.mode === '3d') rl3Draw(pose, now); else if (rl.mode === '2d') rl2Draw(pose, now); }
