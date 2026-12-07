// Pantalla del Blackjack (mesa única contra la banca, hasta 8 jugadores).
// El DOM de la mesa se arma UNA vez (bjBuild) y cada mensaje del server solo se compara con lo que ya se ve (bjProcess):
// las cartas nuevas, el giro de la tapada y el resultado se programan en una línea de tiempo (BJ.clock) para que se vean
// una tras otra y la voz (Voice.feed) se diga recién cuando eso se ve. El server resuelve todo de golpe; acá se dramatiza.
let B = null;
const BJ = {
  gen: 0, built: false, prev: null, seats: {}, dl: null, clock: 0, pend: new Set(), vt: 0, deadline: 0, dur: 30000, lastMsg: 0, nextAt: 0,
  key: '', ro: null, tm: 0, tickS: -1, resShown: false, pre: false, reduced: false, flyFrom: null, flyUntil: 0, dockKey: '', hdrKey: '', balShown: null, geo: null,
  mine: -1, turnShown: -1,
};
const bjCall = (a, extra = {}) => api('/bj/act', { a, ...extra });
const BJ_STEP = 95, BJ_FLY = 440, BJ_FLIP = 620, BJ_DRAW = 800;      // ms: reparto escalonado, vuelo de carta, giro de la tapada, cartas de la banca
const BJ_SUIT = { '♠': 'S', '♥': 'H', '♦': 'D', '♣': 'C' }, BJ_RANK = { A: 'a', J: 'j', Q: 'q', K: 'k' };
const bjSrc = (c) => `/img/cards/${BJ_SUIT[c.s]}${BJ_RANK[c.r] || c.r}.svg`;
const bjR = (n) => Math.round(n * 10) / 10;
const bjReflow = (el) => void el.offsetWidth;
const bjNow = () => performance.now();

function bjVal(cards) { // total y si es "blando" (hay un as contando 11)
  let t = 0, a = 0;
  for (const c of cards) { t += c.r === 'A' ? 1 : ['10', 'J', 'Q', 'K'].includes(c.r) ? 10 : +c.r; if (c.r === 'A') a++; }
  const soft = a > 0 && t + 10 <= 21;
  return { t: soft ? t + 10 : t, soft };
}
const bjIsBJ = (cards) => cards.length === 2 && bjVal(cards).t === 21;

// ---------- entrada / mensajes ----------
function enterBj() {
  bjPreload();
  clearInterval(BJ.tm);
  BJ.gen++; BJ.built = false; BJ.prev = null; BJ.seats = {}; BJ.dl = null; BJ.clock = 0; BJ.vt = 0; BJ.pend = new Set(); BJ.key = ''; BJ.dockKey = ''; BJ.hdrKey = '';
  BJ.resShown = false; BJ.balShown = null; BJ.flyFrom = null; BJ.turnShown = -1; BJ.lastMsg = 0; BJ.deadline = 0;
  BJ.reduced = typeof reduceMotion === 'function' ? reduceMotion() : !!(window.matchMedia && matchMedia('(prefers-reduced-motion:reduce)').matches);
  if (BJ.ro) { BJ.ro.disconnect(); BJ.ro = null; }
  B = null; joinTried = false; screen = 'bj'; Voice.reset('bj'); render();
  openStream('bj', '/bj/events?id=' + id, bjApply);
  const g = BJ.gen;
  BJ.tm = setInterval(() => { if (BJ.gen !== g || screen !== 'bj') return clearInterval(BJ.tm); bjTick(); }, 250);
}
const bjSame = (d) => JSON.stringify({ ...d, left: 0, next: 0 });
function bjApply(d) {
  window._lb = bjSame(d); // el polling de respaldo no repinta lo que ya llegó por SSE
  BJ.lastMsg = bjNow();
  const prev = BJ.prev; B = d;
  if (B.me < 0 && !joinTried) { joinTried = true; bjCall('join'); }
  if (!BJ.built || !$('bj')) { render(); if (!BJ.built) return; }
  bjProcess(d, prev);
  BJ.prev = d;
}
POLLS.bj = async () => {
  if (BJ.lastMsg && bjNow() - BJ.lastMsg < 2500) return; // el SSE sigue vivo
  const r = await fetch('/bj/state?id=' + id, { cache: 'no-store' }); const t = await r.text();
  const d = JSON.parse(t), k = bjSame(d);
  if (k !== window._lb) bjApply(d);
};
document.addEventListener('visibilitychange', () => { if (!document.hidden && screen === 'bj') bjFlush(); });

let bjPre = false;
function bjPreload() { // cartas en cache antes de repartir (evita que aparezcan "a saltos")
  if (bjPre) return; bjPre = true;
  const ranks = ['a', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'j', 'q', 'k'];
  for (const s of ['S', 'H', 'D', 'C']) for (const r of ranks) new Image().src = `/img/cards/${s}${r}.svg`;
}

// ---------- línea de tiempo ----------
function bjAt(t, fn) { // ejecuta fn(fast) en el instante t (performance.now); bjFlush() lo corre todo ya
  const g = BJ.gen, o = { t, fn, h: 0 };
  o.h = setTimeout(() => { BJ.pend.delete(o); if (BJ.gen === g) fn(false); }, Math.max(0, t - bjNow()));
  BJ.pend.add(o); return o;
}
function bjFlush() {
  const l = [...BJ.pend].sort((a, b) => a.t - b.t); BJ.pend.clear();
  for (const o of l) { clearTimeout(o.h); try { o.fn(true); } catch (e) { console.error(e); } }
  BJ.clock = 0; BJ.vt = 0;
}
function bjVoice(t, list) { // la frase se dice cuando lo que cuenta ya se ve; siempre en orden
  if (!list.length) return;
  BJ.vt = Math.max(BJ.vt, t);
  const at = BJ.vt, g = BJ.gen;
  if (at <= bjNow() + 20) return Voice.feed('bj', list);
  bjAt(at, () => { if (BJ.gen === g && screen === 'bj') Voice.feed('bj', list); });
}

// ---------- armado (una sola vez) ----------
const BJ_TRAY = [[10, 6], [50, 5], [100, 6], [500, 4], [1000, 3]];
function bjBuild(app) {
  const tray = BJ_TRAY.map(([v, n]) => `<span class="stack" style="--n:${n};--sd:var(--tsd)">${`<i class="chip flat v${v}"></i>`.repeat(n)}</span>`).join('');
  app.innerHTML = `<div id="bjhw" class="bjhw"></div>
  <div id="bj" class="split bjgame">
    <div class="sa">
      <div class="bjt o1" id="bjt"><div class="bjin" id="bjin">
        <div class="bjrail"><div class="bjfelt"></div></div>
        <svg class="bjleg" id="bjleg" aria-hidden="true"><defs><path id="bjp1"/><path id="bjp2"/><path id="bjp3"/></defs>
          <text class="l1"><textPath href="#bjp1" startOffset="50%" text-anchor="middle">BLACKJACK PAGA 3 A 2</textPath></text>
          <text class="l2"><textPath href="#bjp2" startOffset="50%" text-anchor="middle">LA BANCA SE PLANTA EN 17</textPath></text>
          <text class="l3"><textPath href="#bjp3" startOffset="50%" text-anchor="middle">DOBLAR CON 2 CARTAS</textPath></text></svg>
        <div class="bjtray" id="bjtray"><span class="stacks">${tray}</span></div>
        <div class="bjshoe" id="bjshoe"><svg viewBox="0 0 120 76" aria-hidden="true"><defs><linearGradient id="bjsl" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4d505c"/><stop offset=".12" stop-color="#2b2d35"/><stop offset="1" stop-color="#0d0d10"/></linearGradient><linearGradient id="bjsd" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#15161b"/><stop offset="1" stop-color="#000"/></linearGradient><linearGradient id="bjrd" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#a02440"/><stop offset="1" stop-color="#3f0817"/></linearGradient><linearGradient id="bjgd" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff0a8"/><stop offset=".5" stop-color="#e2b94a"/><stop offset="1" stop-color="#a67c1c"/></linearGradient><linearGradient id="bjcd" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fffdf4"/><stop offset="1" stop-color="#d9d2ba"/></linearGradient></defs><polygon points="6,52 112,44 116,52 118,60 10,68 4,60" fill="url(#bjsd)" stroke="#000" stroke-width=".5"/><polygon points="6,16 108,6 118,44 112,52 6,60" fill="url(#bjsl)" stroke="#000" stroke-width=".5"/><polygon points="6,16 108,6 109,8.5 7,18.5" fill="#fff" opacity=".2"/><polygon points="10,22 80,15 84,46 10,52" fill="#060607"/><g stroke="#a9a187" stroke-width=".5" fill="url(#bjcd)"><polygon points="10,23 76,16.5 80,45 10,51"/><polygon points="10,25.5 76,19 80,45 10,51"/><polygon points="10,28 74,21.6 78,45 10,51"/><polygon points="10,30.6 72,24.2 76,45 10,51"/><polygon points="10,33.2 70,27 74,45 10,51"/></g><polygon points="10,22 80,15 84,46 10,52" fill="#000" fill-opacity=".14" stroke="#000"/><polygon points="74,12 108,6 118,44 112,50 78,52" fill="url(#bjrd)" stroke="#000" stroke-width=".5"/><polygon points="74,12 108,6 109.3,9.5 75,15.5" fill="url(#bjgd)"/><polygon points="78,52 112,50 112,47.6 77.6,49.8" fill="url(#bjgd)"/><text x="93" y="34" font-family="Georgia,serif" font-weight="700" font-size="11" fill="#f0cf6b" text-anchor="middle" transform="rotate(-5 93 34)">♠</text></svg><i class="slot" id="bjslot"></i></div>
        <div id="bjdl"></div><div id="bjseats"></div><div id="bjfx" class="bjfx"></div>
      </div></div>
    </div>
    <div class="sb"><div class="dock ctl bjdock o9" id="bjdock"></div></div>
  </div>`;
  const dl = BJ.dl = bjHandObj('dealer');
  dl.dealer = true;
  const w = document.createElement('div'); w.className = 'bjdlr';
  w.innerHTML = `<div class="bjdplate"><b>BANCA</b></div>`;
  w.appendChild(dl.hand); $('bjdl').appendChild(w); dl.wrap = w;
  BJ.seats = {}; BJ.key = ''; BJ.dockKey = ''; BJ.hdrKey = ''; BJ.built = true; BJ.prev = null;
  const t = $('bjt');
  if (window.ResizeObserver) { BJ.ro = new ResizeObserver(() => bjLayout(true)); BJ.ro.observe(t); }
}
function bjHandObj() {
  const hand = document.createElement('div'); hand.className = 'bjhand';
  hand.innerHTML = '<div class="bjcs"></div><div class="bjsc"><b></b><i></i></div><div class="bjstamp"></div>';
  return { hand, cs: hand.children[0], sc: hand.children[1], b: hand.querySelector('.bjsc b'), cap: hand.querySelector('.bjsc i'), stamp: hand.children[2], cards: [], data: [], hole: false, cw: 30, dealer: false, shown: -1 };
}
SCREENS.bj = (app) => {
  if (!B) return (app.innerHTML = '<div class="lobby">Conectando…</div>');
  if (!BJ.built || !$('bj')) bjBuild(app);
  bjHdr();
};
function bjHdr(bal = BJ.balShown != null ? BJ.balShown : B.balance) {
  const h = hdr(bal), k = h + Snd.on + Snd.vol.master;
  if (k === BJ.hdrKey) return; BJ.hdrKey = k;
  $('bjhw').innerHTML = h;
}
function bjSetBal(v, bump) {
  const first = BJ.balShown == null;
  BJ.balShown = v; bjHdr(v);
  if (bump && !first) { const w = document.querySelector('#bjhw .wal'); if (w) { w.classList.remove('bjbump'); bjReflow(w); w.classList.add('bjbump'); } }
}

// ---------- asientos ----------
function bjSeatEl(name) {
  const el = document.createElement('div');
  el.className = 'bjs';
  el.innerHTML = `<div class="bjplate"><span class="bjavw"></span><span class="bjtx"><b class="bjnm"></b><span class="bjcap"></span></span><i class="bjbar"><u></u></i></div>
    <div class="bjspot"><span class="bjring"></span><span class="bjstk"></span><span class="bjamt"></span></div>`;
  const h = bjHandObj();
  el.appendChild(h.hand);
  $('bjseats').appendChild(el);
  const sc = Object.assign(h, { name, el, nm: el.querySelector('.bjnm'), avw: el.querySelector('.bjavw'), capt: el.querySelector('.bjcap'), bar: el.querySelector('.bjbar u'), stk: el.querySelector('.bjstk'), amt: el.querySelector('.bjamt'), spot: el.querySelector('.bjspot'), plate: el.querySelector('.bjplate'), bet: 0, i: -1, lbl: '' });
  el.querySelector('.bjnm').textContent = name;
  el.querySelector('.bjavw').innerHTML = typeof avatar === 'function' ? avatar(name, 'sm') : '';
  el.classList.add('in');
  return sc;
}
function bjSyncSeats(d) {
  const live = new Set(d.seats.map((s) => s.name));
  for (const n of Object.keys(BJ.seats)) if (!live.has(n)) { const sc = BJ.seats[n]; delete BJ.seats[n]; sc.el.classList.add('leaving'); setTimeout(() => sc.el.remove(), 320); }
  for (const s of d.seats) if (!BJ.seats[s.name]) BJ.seats[s.name] = bjSeatEl(s.name);
  d.seats.forEach((s, i) => { BJ.seats[s.name].i = i; });
}

// geometría: los asientos se reparten en un arco (primera base a la derecha de la pantalla), cada uno con su círculo de apuesta;
// la mano va hacia el centro (hacia la banca) y la chapa con el nombre hacia el borde. Tu lugar es más grande.
function bjLayout(force) {
  const t = $('bjt'); if (!t || !B) return;
  const W = t.clientWidth, H = t.clientHeight; if (!W || !H) return;
  const names = B.seats.map((s) => s.name);
  const key = W + 'x' + H + '|' + names.join('\u0001') + '|' + B.me;
  if (!force && key === BJ.key) return;
  BJ.key = key;
  const n = names.length, rail = Math.max(8, Math.min(22, W * 0.036)), land = W / H > 1.1;
  const meS = n <= 4 ? 1.3 : n <= 6 ? 1.18 : n === 7 ? 1.1 : 1.0, wts = names.map((_, i) => (i === B.me ? meS : 1)), sumW = wts.reduce((a, b) => a + b, 0) || 1;
  const wm = n >= 7 ? 1.8 : n >= 5 ? 2.0 : 2.25;                     // ancho máximo de una mano (en cartas): con la mesa llena las cartas se solapan más y las cartas crecen
  const maxCw = n <= 2 ? 0.17 * W : n <= 4 ? 0.14 * W : n <= 6 ? 0.115 * W : 0.115 * W;
  // tamaño de carta: el más grande en que las manos, círculos y chapas de distintos asientos no se pisan
  let cw = Math.min(maxCw, 64, H * 0.13, 56), geo;
  for (let it = 0; it < 40; it++) {
    geo = bjPlace(W, H, rail, cw, n, wts, sumW);
    if (bjOverlaps(geo, cw, wts, W, wm) === 0 || cw <= 24) break;
    cw *= 0.97;
  }
  BJ.geo = geo;
  const inn = $('bjin');
  inn.style.setProperty('--W', W + 'px'); inn.style.setProperty('--H', H + 'px'); inn.style.setProperty('--rail', rail + 'px'); inn.style.setProperty('--yc', geo.yc + 'px');
  inn.style.setProperty('--cw', bjR(cw) + 'px'); inn.style.setProperty('--dcw', bjR(geo.dcw) + 'px'); inn.style.setProperty('--tsd', bjR(Math.max(13, Math.min(24, W * 0.05))) + 'px');
  inn.classList.toggle('land', land);
  // banca
  const dl = BJ.dl; dl.cw = geo.dcw;
  dl.wrap.style.setProperty('--dcw', bjR(geo.dcw) + 'px'); dl.wrap.style.left = bjR(W / 2) + 'px'; dl.wrap.style.top = bjR(geo.dy) + 'px';
  bjHandLay(dl);
  // asientos
  names.forEach((nm, i) => {
    const sc = BJ.seats[nm], p = geo.p[i]; if (!sc) return;
    const me = i === B.me, scw = cw * wts[i];
    sc.cw = scw; sc.wm = wm;
    const st = sc.el.style;
    st.left = bjR(p.x) + 'px'; st.top = bjR(p.y) + 'px'; st.setProperty('--cw', bjR(scw) + 'px');
    st.setProperty('--hx', bjR(p.hx) + 'px'); st.setProperty('--hy', bjR(p.hy) + 'px');
    st.setProperty('--px', bjR(p.px) + 'px'); st.setProperty('--py', bjR(p.py) + 'px'); st.setProperty('--pw', bjR(geo.pwd * wts[i]) + 'px');
    st.setProperty('--zc', 3 + Math.round(p.y / H * 10) + (me ? 20 : 0));   // los asientos de más abajo tapan a los de arriba; tu mano siempre arriba (el z-index vive en cada carta: las chapas quedan sobre todas las manos)
    sc.el.classList.toggle('me', me);
    bjHandLay(sc);
  });
  // leyendas del paño en arcos concéntricos
  const svg = $('bjleg'), cxl = W / 2, Rb = Math.min(W * 0.33, (H - geo.yc) * 0.6), y1 = geo.yc + (H - geo.yc) * 0.18;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('width', W); svg.setAttribute('height', H);
  const arc = (id, y, R) => { const cy = y - R; $(id).setAttribute('d', `M ${bjR(cxl - R)} ${bjR(cy)} A ${bjR(R)} ${bjR(R)} 0 0 0 ${bjR(cxl + R)} ${bjR(cy)}`); };
  const fs = Math.max(8, Math.min(20, W * 0.036));
  arc('bjp1', y1, Rb); arc('bjp2', y1 + fs * 1.9, Rb); arc('bjp3', y1 + fs * 3.5, Rb);
  svg.style.setProperty('--fs', fs + 'px');
}
function bjOverlaps(geo, cw, wts, W, wm = 2.25) {
  const R = [];
  geo.p.forEach((p, i) => {
    const sc = wts[i], c = cw * sc;
    R.push({ i, x: p.x + p.hx, y: p.y + p.hy + c * 0.1, w: c * (wm + 0.05), h: c * 1.75 }, { i, x: p.x, y: p.y, w: c * 1.25, h: c * 1.25 + 14 }, { i, x: p.x + p.px, y: p.y + p.py, w: geo.pwd * sc, h: bjPlateH(c) });
  });
  R.push({ i: -1, x: W / 2, y: geo.dy + geo.dcw * 0.1, w: geo.dcw * 2.3, h: geo.dcw * 1.9 });
  let bad = 0;
  for (let a = 0; a < R.length; a++) for (let b = a + 1; b < R.length; b++) {
    const A = R[a], B2 = R[b]; if (A.i === B2.i && A.i >= 0) continue;
    if (Math.abs(A.x - B2.x) < (A.w + B2.w) / 2 - 4 && Math.abs(A.y - B2.y) < (A.h + B2.h) / 2 - 4) bad++;
  }
  return bad;
}
const bjPlateH = (c) => Math.max(c * 0.72, 3.1 * Math.max(8.5, Math.min(13, c * 0.33))); // alto real de la chapa (nombre + leyenda, en dos líneas)
function bjPlace(W, H, rail, cw, n, wts, sumW) {
  const dcw = Math.max(26, Math.min(cw * 1.22, 58, W * 0.13)), dch = dcw * 1.4;
  const dy = rail + 22 + dch / 2 + 4;                               // centro de la mano de la banca
  // centro del semicírculo de la mesa; con mesa llena (7-8) sube hasta la mano de la banca: los asientos solo ocupan desde ~25° hacia abajo,
  // así que el arco gana largo (≈ +10 % de carta en 360x640) sin tocar la banca
  const yc = n >= 7 ? Math.max(dy + 10, H * 0.13) : Math.max(dy + dch / 2 + 22, H * 0.2);
  const rs = cw * 0.62, hwd = cw * 1.75, pwd = Math.max(44, Math.min(cw * 2.1, 84)), pht = bjPlateH(cw);
  const rx0 = W / 2 - rail - rs - 6, bot = rail + 8 + pht + rs;      // reserva abajo para la chapa
  const ry0 = Math.max(40, H - yc - bot);
  const th1 = 7 * Math.PI / 180, th2 = Math.PI - th1;
  const rx = Math.max(40, rx0);
  const pts = [], N = 200; let L = 0, px = 0, py = 0;
  for (let k = 0; k <= N; k++) {
    const th = th1 + (th2 - th1) * k / N, x = W / 2 + rx * Math.cos(th), y = yc + ry0 * Math.sin(th);
    if (k) L += Math.hypot(x - px, y - py);
    pts.push({ th, L }); px = x; py = y;
  }
  const unit = Math.min(L / sumW, Math.max(W * 0.5, 120)), start = (L - unit * sumW) / 2;
  const p = []; let cum = 0;
  for (let i = 0; i < n; i++) {
    const s = start + unit * (cum + wts[i] / 2); cum += wts[i];
    let k = 0; while (k < N && pts[k + 1].L < s) k++;
    const a = pts[k], b = pts[Math.min(N, k + 1)], f = b.L > a.L ? (s - a.L) / (b.L - a.L) : 0, th = a.th + (b.th - a.th) * f;
    const x = W / 2 + rx * Math.cos(th), y = yc + ry0 * Math.sin(th);
    let vx = -Math.cos(th) / rx, vy = -Math.sin(th) / ry0; const nn = Math.hypot(vx, vy) || 1; vx /= nn; vy /= nn;  // normal hacia adentro
    const tu = Math.max(0, Math.min(1, (Math.sin(th) - 0.8) / 0.18));                                              // abajo del arco la mano va derecha hacia arriba
    vx = vx * (1 - tu); vy = vy * (1 - tu) - tu; const vn = Math.hypot(vx, vy) || 1; vx /= vn; vy /= vn;
    const sc = wts[i], c = cw * sc, rr = rs * sc;
    const hd = rr + (c * 0.9 * Math.abs(vx) + c * 0.74 * Math.abs(vy)) + 2;
    const o = { x, y, hx: vx * hd, hy: vy * hd, px: 0, py: rr + bjPlateH(c) * 0.5 + 3 + c * 0.12 };  // la chapa va siempre debajo del círculo
    const m = pwd * sc * 0.5 + 2;                                    // que la chapa y la mano no se salgan de la mesa
    o.px = Math.max(m - x, Math.min(W - m - x, o.px)); o.py = Math.min(H - bjPlateH(c) * 0.5 - 2 - y, o.py);
    o.hx = Math.max(hwd * 0.5 * sc + 2 - x, Math.min(W - hwd * 0.5 * sc - 2 - x, o.hx));
    p.push(o);
  }
  return { p, unit, yc, dy, dcw, L, rx, ry: ry0, pwd };
}

// ---------- manos ----------
function bjHandLay(h) { // reparte las cartas en abanico centrado en la mano
  const k = h.cards.length, cw = h.cw, stepMax = cw * 0.5, maxW = cw * (h.dealer ? 2.9 : (h.wm || 2.25));
  const step = k > 1 ? Math.min(stepMax, (maxW - cw) / (k - 1)) : 0;
  h.hand.style.setProperty('--cw', bjR(cw) + 'px');
  h.cards.forEach((ce, i) => {
    const m = i - (k - 1) / 2;
    ce._r = m * 3.6;
    ce.style.setProperty('--ox', bjR(m * step) + 'px'); ce.style.setProperty('--oy', bjR(Math.abs(m) * cw * 0.03) + 'px'); ce.style.setProperty('--r', bjR(ce._r) + 'deg');
  });
}
function bjCardEl(c) {
  const d = document.createElement('div');
  d.className = 'bjc';
  d.innerHTML = `<div class="in"><div class="fc"><img alt="" draggable="false" ${c ? `src="${bjSrc(c)}"` : ''}></div><div class="bk"></div></div>`;
  return d;
}
const bjVis = (h) => h.cards.filter((ce) => ce._landed && ce.dataset.hole !== '1').map((ce) => ce._c);
function bjPill(h, cards, hole) { // total de las cartas ya a la vista (con "blando" si cuenta un as como 11)
  const el = h.sc;
  if (!cards.length) { el.classList.remove('on', 'soft', 'bust', 'bjk', 'hole'); h.shown = -1; return; }
  const v = bjVal(cards), bust = v.t > 21, bjk = bjIsBJ(cards) && !hole;
  const txt = String(v.t), cap = bjk ? 'BJ' : hole ? '+ ?' : v.soft && !bust ? 'blando' : '';
  el.classList.add('on'); el.classList.toggle('soft', v.soft && !bust && !bjk); el.classList.toggle('bust', bust); el.classList.toggle('bjk', bjk); el.classList.toggle('hole', !!hole);
  if (h.b.textContent !== txt) { h.b.textContent = txt; el.classList.remove('bump'); bjReflow(el); el.classList.add('bump'); }
  h.cap.textContent = cap;
  h.shown = v.t;
}
function bjRefresh(h) { bjPill(h, bjVis(h), h.cards.some((ce) => ce._landed && ce.dataset.hole === '1')); }
function bjStamp(h, kind, text) {
  const s = h.stamp;
  if (!kind) { s.className = 'bjstamp'; s.textContent = ''; delete s.dataset.k; return; }
  const same = s.dataset.k === kind + text;
  s.dataset.k = kind + text; s.textContent = text; s.className = 'bjstamp on ' + kind;
  if (!same) { s.style.animation = 'none'; bjReflow(s); s.style.animation = ''; }
  if (kind === 'bust' && !same) { h.hand.classList.remove('shake'); bjReflow(h.hand); h.hand.classList.add('shake'); }
}
// la carta sale del zapato (arco + giro 3D) y se acomoda en la mano
function bjDealCard(h, k, down, fast) {
  const c = h.data[k], ce = bjCardEl(down ? null : c);
  ce._c = c; if (down || !c) ce.dataset.hole = '1';
  const face = !!c && !down;
  ce.classList.toggle('down', !face);
  h.cards.push(ce); h.cs.appendChild(ce);
  bjHandLay(h);
  if (fast || BJ.reduced || !ce.animate) return;
  const slot = $('bjslot').getBoundingClientRect(), to = ce.getBoundingClientRect();
  let dx = slot.left + slot.width / 2 - (to.left + to.width / 2), dy = slot.top + slot.height / 2 - (to.top + to.height / 2);
  const r = -(ce._r || 0) * Math.PI / 180, cs = Math.cos(r), sn = Math.sin(r); // el giro propio de la carta rota el vuelo: se compensa
  [dx, dy] = [dx * cs - dy * sn, dx * sn + dy * cs];
  const owner = h.el || h.wrap; if (owner) owner.classList.add('dealing');
  if (face) ce.classList.add('down');                // sale boca abajo y se da vuelta en el aire
  const a = ce.animate([
    { transform: `translate(${dx}px,${dy}px) rotate(-38deg) scale(.55)`, opacity: 0, offset: 0 },
    { transform: `translate(${dx * 0.5}px,${dy * 0.5 - 34}px) rotate(-14deg) scale(1.18)`, opacity: 1, offset: 0.5 },
    { transform: 'none', opacity: 1, offset: 1 }], { duration: BJ_FLY, easing: 'cubic-bezier(.25,.7,.3,1)', fill: 'backwards' });
  const sh = $('bjshoe'); sh.classList.remove('kick'); bjReflow(sh); sh.classList.add('kick');
  if (face) setTimeout(() => ce.classList.remove('down'), BJ_FLY * 0.34);
  a.onfinish = () => { if (owner) owner.classList.remove('dealing'); };
}
function bjFlipHole(h, fast) { // la tapada de la banca se da vuelta con giro 3D
  const ce = h.cards[1], c = h.data[1]; if (!ce || !c) return;
  ce._c = c;
  const img = ce.querySelector('img');
  if (!img.getAttribute('src')) img.src = bjSrc(c);
  const go = () => {
    delete ce.dataset.hole; ce.classList.remove('down');
    bjRefresh(h);
    if (!fast) Snd.card();
    if (!fast && !BJ.reduced && ce.animate) ce.animate([{ transform: 'translateY(0) scale(1)' }, { transform: 'translateY(-14px) scale(1.24)', offset: 0.45 }, { transform: 'none' }], { duration: BJ_FLIP, easing: 'cubic-bezier(.3,.6,.3,1)' });
  };
  if (fast || !img.decode) return go();
  let done = false; const once = () => { if (!done) { done = true; go(); } };
  img.decode().then(once, once); setTimeout(once, 120);
}
function bjLand(h, k, fast) { // una carta llegó: actualiza el total, suena y (si es tu mano) actualiza el panel
  const ce = h.cards[k]; if (ce) ce._landed = true;
  bjRefresh(h);
  if (!fast) Snd.card();
  if (h.el && B && h.i === B.me) bjDock();
}

// ---------- fichas ----------
const BJ_DEN = [100000, 25000, 10000, 5000, 1000, 500, 100, 50, 10];
function bjStacksHtml(amount, grow) {
  if (amount <= 0) return '';
  let left = amount; const cols = [];
  for (const v of BJ_DEN) { const n = Math.floor(left / v); if (n) { cols.push([v, Math.min(n, 8)]); left -= n * v; } }
  if (left > 0) cols.push([10, 1]);
  const use = cols.slice(0, 3), ks = use.length === 1 ? 1 : use.length === 2 ? 0.74 : 0.6;
  return `<span class="stacks">${use.map(([v, n], k) => `<span class="stack ${grow && k === use.length - 1 ? 'drop' : ''}" style="--n:${n};--sd:calc(var(--csd)*${ks})">${`<i class="chip flat v${v}"></i>`.repeat(n)}</span>`).join('')}</span>`;
}
function bjBetShow(sc, amount, animate) {
  if (sc.bet === amount) return;
  const grew = amount > sc.bet;
  sc.stk.innerHTML = bjStacksHtml(amount, grew && animate);
  sc.amt.textContent = amount > 0 ? fmt(amount) : '';
  sc.el.classList.toggle('hasbet', amount > 0);
  sc.bet = amount;
}
function bjFlyChip(sc, val, fromPt) { // ficha que viaja desde el botón hasta tu círculo
  const fx = $('bjfx'); if (!fx || !fromPt || BJ.reduced) return;
  const fr = fx.getBoundingClientRect(), sp = sc.spot.getBoundingClientRect();
  const el = document.createElement('i'); el.className = `chip flat v${val} bjflyc`;
  el.style.setProperty('--d', Math.max(22, sp.width * 0.8) + 'px');
  const tx = sp.left + sp.width / 2 - fr.left, ty = sp.top + sp.height / 2 - fr.top, sx = fromPt.x - fr.left, sy = fromPt.y - fr.top;
  el.style.left = tx + 'px'; el.style.top = ty + 'px'; fx.appendChild(el);
  const a = el.animate([{ transform: `translate(calc(-50% + ${sx - tx}px),calc(-50% + ${sy - ty}px)) scale(1.5)`, opacity: 0.2 }, { transform: `translate(calc(-50% + ${(sx - tx) * 0.45}px),calc(-50% + ${(sy - ty) * 0.45 - 40}px)) scale(1.15) rotate(180deg)`, opacity: 1, offset: 0.55 }, { transform: 'translate(-50%,-50%) scale(1)', opacity: 1 }], { duration: 380, easing: 'cubic-bezier(.3,.7,.3,1)' });
  a.onfinish = () => el.remove();
  BJ.flyUntil = bjNow() + 380;
}
async function bjChip(v, btn) {
  Snd.chip(); Snd.vib(8);
  const r = btn && btn.getBoundingClientRect();
  const mine = B && B.me >= 0 && B.seats[B.me], sc = mine && BJ.seats[mine.name];
  if (sc && r) bjFlyChip(sc, v, { x: r.left + r.width / 2, y: r.top + r.height / 2 });
  await bjCall('bet', { amount: (mine ? mine.bet : 0) + v });
}
// mueve la pila de fichas de un asiento hasta un punto del DOM (y las fichas `extra` que lleguen con ella) y la hace desaparecer
function bjSlideStack(sc, targetEl, o = {}, extra) {
  const stk = sc.stk; if (!stk.firstChild) { if (extra) extra.remove(); return; }
  if (BJ.reduced) { stk.innerHTML = ''; sc.amt.textContent = ''; sc.bet = 0; sc.el.classList.remove('hasbet'); if (extra) extra.remove(); return; }
  const a = stk.getBoundingClientRect(), b = targetEl.getBoundingClientRect();
  const dx = b.left + b.width / 2 - (a.left + a.width / 2), dy = b.top + b.height / 2 - (a.top + a.height / 2);
  const cl = stk.cloneNode(true); cl.className = 'bjstk bjgo'; stk.parentNode.insertBefore(cl, stk);
  stk.innerHTML = ''; sc.amt.textContent = ''; sc.bet = 0; sc.el.classList.remove('hasbet');
  const kf = [{ transform: 'none', opacity: 1 }, { transform: `translate(${dx * 0.5}px,${dy * 0.5 - 18}px) scale(1.05)`, opacity: 1, offset: 0.45 }, { transform: `translate(${dx}px,${dy}px) scale(${o.s || 0.6})`, opacity: 0 }];
  const opt = { duration: o.d || 750, delay: o.delay || 0, easing: 'cubic-bezier(.5,0,.3,1)', fill: 'both' };
  sc.spot.style.zIndex = 60;                                  // las fichas viajan por encima de cartas y chapas
  cl.animate(kf, opt).onfinish = () => { cl.remove(); if (!extra) sc.spot.style.zIndex = ''; };
  if (extra) { const ea = extra.animate(kf, opt); ea.onfinish = () => { extra.remove(); sc.spot.style.zIndex = ''; }; }
}
function bjPayStack(sc, net) { // las fichas de la ganancia llegan desde la bandeja de la banca y se suman a tu apuesta
  if (net <= 0 || BJ.reduced) return null;
  const tray = $('bjtray').getBoundingClientRect(), sp = sc.spot.getBoundingClientRect();
  const el = document.createElement('span'); el.className = 'bjstk bjwin'; el.innerHTML = bjStacksHtml(net, false);
  sc.spot.appendChild(el);
  const dx = tray.left + tray.width / 2 - (sp.left + sp.width / 2), dy = tray.top + tray.height / 2 - (sp.top + sp.height / 2);
  el.animate([{ transform: `translate(${dx}px,${dy}px) scale(.7)`, opacity: 0 }, { transform: `translate(${dx * 0.4}px,${dy * 0.4 - 24}px) scale(1.1)`, opacity: 1, offset: 0.5 }, { transform: 'translate(0,0) scale(1)', opacity: 1 }], { duration: 560, easing: 'cubic-bezier(.3,.7,.3,1)', fill: 'both' });
  return el;
}

// ---------- proceso de cada mensaje ----------
function bjClear(animate) { // ronda nueva: se levantan las cartas (vuelan al descarte de la banca) y se limpian marcas
  const tr = $('bjtray').getBoundingClientRect();
  const hands = [BJ.dl, ...Object.values(BJ.seats)];
  for (const h of hands) {
    if (animate && !BJ.reduced) {
      h.cards.forEach((ce, k) => {
        const r = ce.getBoundingClientRect(), dx = tr.left + tr.width / 2 - (r.left + r.width / 2), dy = tr.top - (r.top + r.height / 2);
        const cl = ce.cloneNode(true); cl.classList.add('bjgone'); cl.style.cssText = ce.style.cssText; ce.parentNode.insertBefore(cl, ce);
        cl.animate([{ transform: 'none', opacity: 1 }, { transform: `translate(${dx}px,${dy}px) rotate(${-24 + k * 8}deg) scale(.5)`, opacity: 0 }], { duration: 480, delay: k * 40, easing: 'cubic-bezier(.5,0,.8,.4)', fill: 'both' }).onfinish = () => cl.remove();
      });
    }
    h.cards.forEach((ce) => ce.remove());
    h.cards = []; h.data = []; h.hole = false; h.cs.textContent = '';
    bjPill(h, []); bjStamp(h, '');
    h.hand.classList.remove('shake');
    if (h.el) { h.el.querySelectorAll('.bjwin,.bjgo').forEach((x) => x.remove()); h.el.classList.remove('won', 'lost', 'push', 'turn', 'dim'); h.capt.textContent = ''; h.capt.className = 'bjcap'; h.lbl = ''; }
  }
}
function bjProcess(d, prev) {
  const first = !prev, animate = !first && !document.hidden, now = bjNow();   // con movimiento reducido se mantiene el orden y los sonidos, pero sin vuelos
  bjSyncSeats(d); bjLayout();
  if (d.left != null) BJ.deadline = now + d.left;
  BJ.dur = d.durMs || 30000;
  if (d.next != null) BJ.nextAt = now + d.next;
  if (d.phase === 'betting') {
    if (prev && prev.phase !== 'betting') { bjFlush(); bjClear(animate); BJ.resShown = false; }
    bjSetTurn(-1);
    d.seats.forEach((s) => {
      const sc = BJ.seats[s.name];
      if (animate && sc.i === d.me && s.bet > sc.bet && BJ.flyUntil > now) bjAt(BJ.flyUntil, () => bjBetShow(sc, s.bet, true)); // la ficha todavía viene volando
      else bjBetShow(sc, s.bet, animate && s.bet > sc.bet);
      sc.el.classList.toggle('off', !s.online); sc.el.classList.toggle('idle', !s.bet);
      sc.capt.textContent = ''; sc.capt.className = 'bjcap';
    });
    bjSetBal(d.balance, false);
    if (first) Voice.feed('bj', d.say); else bjVoice(now, d.say);
    bjDock();
    return;
  }
  // ---- ronda en juego o terminada: cartas nuevas, giro de la tapada, estados y resultado, uno tras otro ----
  const newRound = !first && prev.phase === 'betting';
  const go = (t, fn) => (animate ? bjAt(t, fn) : fn(true));
  const t0 = animate ? Math.max(now, BJ.clock) : now;
  const dl = BJ.dl, dcards = d.dealer.cards;
  const deals = [];
  d.seats.forEach((s, i) => {
    const sc = BJ.seats[s.name];
    for (let k = sc.data.length; k < s.hand.length; k++) { sc.data[k] = s.hand[k]; deals.push({ h: sc, k, ord: i }); }
  });
  let flip = false, flipAfter = false;
  if (dl.hole && dcards[1]) { flip = true; dl.hole = false; dl.data[1] = dcards[1]; }
  const dnew = [];
  for (let k = dl.data.length; k < dcards.length; k++) {
    const c = dcards[k];
    dl.data[k] = c;
    if (k === 1 && (!c || (newRound && c && d.phase === 'done'))) { dl.hole = !!(!c); if (c) flipAfter = true; dnew.push({ h: dl, k, ord: 1e3, down: true }); }
    else dnew.push({ h: dl, k, ord: 1e3 });
  }
  let order;
  if (newRound) order = [...deals, ...dnew].sort((a, b) => a.k - b.k || a.ord - b.ord).concat(flipAfter ? [{ flip: true }] : []);
  else order = [...deals, ...(flip ? [{ flip: true }] : []), ...dnew];
  let t = t0, tVis = t0, tPl = t0; const land = {};
  for (const e of order) {
    if (e.flip) {
      const tf = animate ? Math.max(t, tVis + 260) : t; go(tf, (f) => bjFlipHole(dl, f));
      tVis = Math.max(tVis, tf + (animate ? BJ_FLIP : 0)); t = tf + (animate ? BJ_FLIP + 180 : 0);
      continue;
    }
    const tt = t, h = e.h, k = e.k, tl = tt + (animate ? BJ_FLY : 0);
    go(tt, (f) => bjDealCard(h, k, !!e.down, f));
    go(tl, (f) => bjLand(h, k, f));
    tVis = Math.max(tVis, tl);
    if (!e.ord || e.ord < 1e3) { land[h.name] = tl; tPl = Math.max(tPl, tl + 120); }
    t = tt + (!animate ? 0 : newRound ? BJ_STEP : e.ord >= 1e3 ? BJ_DRAW : BJ_FLY + 260);
  }
  if (!newRound) tPl = Math.max(tPl, t0);
  const tSeats = newRound ? tVis + 70 : tPl;
  // estado de cada jugador (blackjack / se pasó / plantado) cuando ya se ve su última carta
  d.seats.forEach((s) => {
    const sc = BJ.seats[s.name], when = newRound ? tSeats : land[s.name] != null ? land[s.name] + 60 : t0;
    go(when, (f) => { bjSeatState(sc, s, d, f); sc.el.classList.toggle('off', !s.online); bjBetShow(sc, s.bet, animate && s.bet > sc.bet); });
  });
  // de quién es el turno (y el reloj)
  const tTurn = newRound && d.phase === 'playing' ? tSeats + 40 : tSeats;
  go(tTurn, () => bjSetTurn(d.phase === 'playing' ? d.turn : -1));
  // resultado: cuando ya se vio la última carta de la banca
  let tRes = tTurn;
  if (d.phase === 'done') { tRes = Math.max(tVis, tTurn) + (animate ? 520 : 0); go(tRes, (f) => bjResults(d, f)); }
  else BJ.resShown = false;
  BJ.clock = animate ? Math.max(BJ.clock, d.phase === 'done' ? tRes + 600 : Math.max(t, tTurn)) : 0;
  // voz: lo que pasó con las cartas se dice cuando se ve la última; el resultado, cuando se ve el resultado
  if (first) Voice.feed('bj', d.say);
  else {
    const rn = d.phase === 'done' ? d.resN : Infinity;
    bjVoice(tSeats + 60, d.say.filter((x) => x.n < rn));
    if (d.say.some((x) => x.n >= rn)) bjVoice(tRes + 180, d.say);
  }
  if (!animate) bjSetBal(d.balance, false);
  else if (d.phase !== 'done') bjSetBal(d.balance, false);
  bjDock();
  bjTimerStart();
}
function bjSeatState(sc, s, d, fast) {
  const v = bjVal(bjVis(sc)), n = bjVis(sc).length;
  let lbl = '', stamp = '', txt = '';
  if (!s.inRound) lbl = sc.i === d.me ? 'Esperá la ronda' : 'Mirando';
  else if (d.phase === 'done') return;
  else if (v.t > 21) { stamp = 'bust'; txt = 'SE PASÓ'; lbl = 'Se pasó'; }
  else if (n === 2 && v.t === 21) { stamp = 'bj'; txt = 'BLACKJACK'; lbl = 'Blackjack'; }
  else if (s.state === 'stand') lbl = v.t === 21 ? '21' : 'Plantado';
  if (stamp) { const had = sc.stamp.dataset.k; bjStamp(sc, stamp, txt); if (!fast && sc.i === d.me && !had) { if (stamp === 'bust') { Snd.lose(); Snd.vib([60, 40, 90]); } else { Snd.bigwin(); Snd.vib([40, 30, 80]); } } }
  sc.capt.textContent = lbl; sc.capt.className = 'bjcap ' + (stamp || '');
  sc.el.classList.toggle('idle', !s.inRound);
  sc.el.classList.toggle('bustd', stamp === 'bust');
}
function bjResults(d, fast) {
  const dl = BJ.dl, dc = dl.data.filter(Boolean), dv = bjVal(dc);
  if (bjIsBJ(dc) && dl.data.length === 2) bjStamp(dl, 'bj', 'BLACKJACK');
  else if (dv.t > 21) bjStamp(dl, 'bust', 'SE PASÓ');
  const tray = $('bjtray');
  let any = false;
  d.seats.forEach((s) => {
    const sc = BJ.seats[s.name]; if (!sc || !s.inRound) return;
    const net = s.payout - s.bet, bust = bjVal(sc.data.filter(Boolean)).t > 21;
    const res = s.result, me = sc.i === d.me;
    let cls, st, txt, cap;
    if (res === 'blackjack') { cls = 'win'; st = 'bj'; txt = 'BLACKJACK'; cap = '+' + fmt(net); }
    else if (res === 'win') { cls = 'win'; st = 'win'; txt = 'GANÓ'; cap = '+' + fmt(net); }
    else if (res === 'push') { cls = 'push'; st = 'push'; txt = 'EMPATE'; cap = 'Devuelto'; }
    else { cls = 'lose'; st = bust ? 'bust' : 'lose'; txt = bust ? 'SE PASÓ' : 'PERDIÓ'; cap = '−' + fmt(s.bet); }
    bjStamp(sc, st, txt);
    sc.capt.textContent = cap; sc.capt.className = 'bjcap ' + cls;
    sc.el.classList.remove('bustd');
    sc.el.classList.toggle('won', cls === 'win'); sc.el.classList.toggle('lost', cls === 'lose'); sc.el.classList.toggle('push', cls === 'push');
    if (!fast) {
      any = true;
      if (cls === 'win') { const p = bjPayStack(sc, net), g = BJ.gen; setTimeout(() => { if (BJ.gen === g) bjSlideStack(sc, sc.plate, { d: 800, s: 0.45 }, p); }, p ? 1100 : 0); }
      else if (cls === 'lose') bjSlideStack(sc, tray, { d: 760, s: 0.5, delay: 250 });
      else bjSlideStack(sc, sc.plate, { d: 700, s: 0.5, delay: 250 });
      if (me) bjFloat(sc, cls === 'win' ? '+' + fmt(net) : cls === 'lose' ? '−' + fmt(s.bet) : 'Empate', cls);
    } else { sc.stk.innerHTML = ''; sc.amt.textContent = ''; sc.bet = 0; sc.el.classList.remove('hasbet'); }
    if (me && !fast) {
      if (cls === 'win') { res === 'blackjack' ? Snd.bigwin() : Snd.win(); Snd.vib([50, 30, 90]); celebrate(res === 'blackjack' ? 34 : 14); }
      else if (cls === 'lose') { if (!bust) Snd.lose(); }
    }
  });
  if (any && !fast) Snd.chip();
  BJ.resShown = true;
  bjSetBal(d.balance, !fast);
  bjDock();
}
function bjFloat(sc, text, cls) { // "+150" que sube desde tu asiento
  const fx = $('bjfx'); if (!fx || BJ.reduced) return;
  const fr = fx.getBoundingClientRect(), r = sc.spot.getBoundingClientRect();
  const el = document.createElement('b'); el.className = 'bjfloat ' + cls; el.textContent = text;
  el.style.left = (r.left + r.width / 2 - fr.left) + 'px'; el.style.top = (r.top - fr.top) + 'px'; fx.appendChild(el);
  el.animate([{ transform: 'translate(-50%,0) scale(.6)', opacity: 0 }, { transform: 'translate(-50%,-26px) scale(1.15)', opacity: 1, offset: 0.25 }, { transform: 'translate(-50%,-64px) scale(1)', opacity: 0 }], { duration: 1500, easing: 'ease-out' }).onfinish = () => el.remove();
}

// ---------- turno y reloj ----------
function bjSetTurn(i) {
  BJ.turnShown = i;
  for (const sc of Object.values(BJ.seats)) { const on = sc.i === i; if (sc.el.classList.contains('turn') !== on) sc.el.classList.toggle('turn', on); if (!on) sc.bar.getAnimations().forEach((a) => a.cancel()); }
  bjDock(); bjTimerStart();
}
function bjTimerStart() { // barra del turno: una animación de transform (sin JS por cuadro)
  if (!B || BJ.turnShown < 0 || B.phase !== 'playing') return;
  const s = B.seats[BJ.turnShown], sc = s && BJ.seats[s.name]; if (!sc) return;
  const left = Math.max(0, BJ.deadline - bjNow()), dur = BJ.dur || 30000;
  const f = Math.max(0, Math.min(1, left / dur));
  const col = (x) => (x > 0.5 ? '#5ed17d' : x > 0.25 ? '#f0cf6b' : '#ff6a5a');
  const kf = [{ transform: `scaleX(${f})`, backgroundColor: col(f), offset: 0 }];       // la barra cambia de verde a rojo según lo que queda
  for (const x of [0.5, 0.25]) if (f > x) kf.push({ transform: `scaleX(${x})`, backgroundColor: col(x + 0.001), offset: (f - x) / f }, { transform: `scaleX(${x - 0.0001})`, backgroundColor: col(x - 0.001), offset: Math.min(1, (f - x) / f + 0.0001) });
  kf.push({ transform: 'scaleX(0)', backgroundColor: '#ff6a5a', offset: 1 });
  const run = (el) => { if (!el) return; el.getAnimations().forEach((a) => a.cancel()); if (!el.animate) return; el.animate(kf, { duration: left, easing: 'linear', fill: 'forwards' }); };
  run(sc.bar); run(document.querySelector('#bjdock .bjtb u'));
}
function bjTick() { // 4 veces por segundo: segundos del turno, cuenta atrás de la ronda y avisos
  if (!B) return;
  const now = bjNow();
  const tm = document.getElementById('bjtt');
  if (B.phase === 'playing' && BJ.turnShown >= 0 && BJ.deadline) {
    const left = Math.max(0, BJ.deadline - now), sec = Math.ceil(left / 1000);
    if (tm) { tm.textContent = sec + ' s'; tm.classList.toggle('low', left < 8000); }
    if (BJ.turnShown === B.me && left < 6000 && left > 0 && sec !== BJ.tickS) { BJ.tickS = sec; Snd.tick(0.07); Snd.vib(15); }
  }
  const cd = document.getElementById('bjcd');
  if (cd && B.phase === 'done' && BJ.nextAt) cd.textContent = Math.max(0, Math.ceil((BJ.nextAt - now) / 1000));
}

// ---------- panel de controles ----------
// tu mano en grande (las cartas de la mesa quedan chicas con muchos jugadores): solo las que ya se ven en la mesa
function bjMyCards(msc) {
  const cs = msc ? msc.cards.filter((ce) => ce._landed && ce._c && ce.dataset.hole !== '1').map((ce) => ce._c) : [];
  if (!cs.length) return { html: '', key: '' };
  return { key: cs.map((c) => c.r + c.s).join(), html: `<div class="bjmy" style="--nm:${Math.max(1, cs.length - 1)}" aria-label="Tu mano">${cs.map((c) => `<img src="${bjSrc(c)}" alt="${c.r}${c.s}" draggable="false">`).join('')}</div>` };
}
function bjDock() {
  const dk = $('bjdock'); if (!dk || !B) return;
  const mine = B.me >= 0 ? B.seats[B.me] : null, d = B;
  const my = mine && d.phase !== 'betting' && mine.inRound ? bjMyCards(BJ.seats[mine.name]) : { html: '', key: '' };
  let h = '', key = '';
  const leave = mine && !(mine.inRound && d.phase === 'playing') ? `<button class="bjleave" onclick="leaveBj()" title="Levantarme de la mesa">Levantarme</button>` : '';
  if (!mine) {
    key = 'spec'; h = `<div class="bjst"><span>Mirando la mesa</span></div><div class="btns"><button class="bjbig ok" onclick="Snd.click();joinTried=false;bjCall('join')">Sentarme</button></div>`;
  } else if (d.phase === 'betting') {
    key = 'bet' + mine.bet + ':' + mine.lastBet + ':' + d.balance;
    h = `<div class="bjst"><span>Tu apuesta · <b>${mine.bet ? '🪙 ' + fmt(mine.bet) : 'elegí fichas'}</b></span>${leave}</div>
      <div class="chips bjchips">${CHIPS.map((c) => `<button class="chip v${c}" ${c > d.balance ? 'disabled' : ''} onclick="bjChip(${c},this)" aria-label="Apostar ${c}">${chipLbl(c)}</button>`).join('')}</div>
      <div class="bjrow"><button class="sec" ${mine.bet ? '' : 'disabled'} onclick="Snd.click();bjCall('bet',{amount:0})">Limpiar</button>
        <button class="ok bjbig" ${mine.bet > 0 ? '' : 'disabled'} onclick="Snd.click();bjCall('deal')">Repartir</button>
        <button class="sec" ${mine.lastBet && mine.lastBet <= d.balance + mine.bet && mine.lastBet !== mine.bet ? '' : 'disabled'} onclick="Snd.chip();bjCall('rebet')">Repetir ${mine.lastBet ? fmt(mine.lastBet) : ''}</button></div>`;
  } else if (d.phase === 'playing') {
    const msc = BJ.seats[mine.name], vis = msc ? bjVis(msc) : [], v = vis.length ? bjVal(vis) : null;
    if (d.opts.length && d.turn === d.me && BJ.turnShown === d.me) {
      const dbl = d.opts.includes('double');
      key = 'turn' + mine.hand.length + ':' + dbl + ':' + vis.length + ':' + my.key;
      h = `<div class="bjtop">${my.html}<div class="bjst turn"><span>Tu turno${v ? ' · <b>' + v.t + (v.soft ? ' blando' : '') + '</b>' : ''}</span><span class="bjtt" id="bjtt">${Math.ceil(Math.max(0, BJ.deadline - bjNow()) / 1000)} s</span></div></div>
        <div class="bjtb"><u></u></div>
        <div class="bjact"><button class="hit" onclick="Snd.click();bjDo('hit')"><i>＋</i>Pedir</button><button class="stand" onclick="Snd.click();bjDo('stand')"><i>✋</i>Plantarse</button>${dbl ? `<button class="dbl" onclick="Snd.chip();bjDo('double')"><i>×2</i>Doblar</button>` : ''}</div>`;
    } else {
      const who = d.turn >= 0 && d.seats[d.turn] && BJ.turnShown >= 0 ? d.seats[d.turn].name : '';
      key = 'wait' + d.turn + ':' + BJ.turnShown + ':' + mine.inRound + ':' + (v ? v.t + '' + v.soft : '') + ':' + my.key;
      h = `<div class="bjtop">${my.html}<div class="bjst"><span>${mine.inRound ? (who ? 'Juega <b>' + esc(who) + '</b>' : 'Reparto…') : 'Esperá la próxima ronda'}</span><span class="bjtt" id="bjtt"></span>${leave}</div></div>
        <div class="bjtb"><u></u></div>
        ${mine.inRound && v ? `<div class="bjmine">Tu mano: <b>${v.t}${v.soft ? ' blando' : ''}</b> · apuesta 🪙 ${fmt(mine.bet)}</div>` : ''}`;
    }
  } else { // done
    if (!BJ.resShown) { key = 'bank'; h = `<div class="bjst"><span>La banca da vuelta su carta…</span></div>`; }
    else {
      const net = mine.inRound ? mine.payout - mine.bet : 0;
      const msg = !mine.inRound ? 'Ronda terminada' : mine.result === 'blackjack' ? `¡Blackjack! <b class="win">+${fmt(net)}</b>` : net > 0 ? `¡Ganaste! <b class="win">+${fmt(net)}</b>` : net === 0 ? 'Empate · te devuelven la apuesta' : `Perdiste <b class="lose">−${fmt(mine.bet)}</b>`;
      key = 'done' + mine.result + net + ':' + my.key;
      h = `<div class="bjtop">${my.html}<div class="bjst"><span>${msg}</span>${leave}</div></div><div class="bjnext">Nueva ronda en <b id="bjcd">${Math.max(0, Math.ceil((BJ.nextAt - bjNow()) / 1000))}</b> s</div>
        <div class="btns"><button class="bjbig ok" onclick="Snd.click();bjCall('next')">Nueva ronda</button></div>`;
    }
  }
  if (key === BJ.dockKey) return;
  BJ.dockKey = key; dk.innerHTML = h;
  if (key.startsWith('turn') || key.startsWith('wait')) bjTimerStart();
}
async function bjDo(a) { // una jugada: los botones se apagan hasta que responde el server (evita el doble toque)
  document.querySelectorAll('#bjdock .bjact button').forEach((b) => { b.disabled = true; });
  const j = await bjCall(a);
  BJ.dockKey = ''; if (!j || B) bjDock();
}
async function leaveBj() { const j = await bjCall('leave'); if (j) home(); }
