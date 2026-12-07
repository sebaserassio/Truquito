// Póker Texas Hold'em (mesa única). El DOM de la mesa se construye una vez y cada mensaje del server solo actualiza partes
// (asientos, cartas, fichas, dock) para poder animar reparto, giro de cartas y viaje de fichas.
// La mesa es un plano inclinado en perspectiva (CSS 3D) con "anclas" invisibles: el JS lee dónde cae cada ancla en pantalla
// y ahí pone los asientos, apuestas y botes (en pantalla, derechos y legibles).
let PK = null;
const pk = { built: false, prev: null, mode: null, buy: 0, raise: 0, deadline: 0, dur: 30000, raf: 0, lastMsg: 0, dockKey: '', panelKey: '', lkey: '', anKey: '', sc: {}, slots: [], tickS: -1, preloaded: false, leaving: false, cfg: false,
  geo: null, ro: null, hiAt: 0, hiT: 0, sayT: 0, fedN: undefined, ringP: -1, potKey: '', puck: null, potPt: null };
const pkAct = (a, extra = {}) => api('/g/poker/act', { a, ...extra });
const PK_SUIT = { s: 'S', h: 'H', d: 'D', c: 'C' }, PK_RANK = { A: 'a', J: 'j', Q: 'q', K: 'k', T: '10' };
const pkImg = (c) => `/img/cards/${PK_SUIT[c[1]]}${PK_RANK[c[0]] || c[0]}.svg`;
const pkMoney = (n) => fmt(n);
// tiempos de la coreografía (ms): barrido de apuestas al bote, cuándo se da vuelta cada calle, pausa dramática del river, revelado del showdown
const PKT = { sweep: 480, flop: 560, turn: 660, river: 1050, reveal: 950, fold: 420 };
const pkMotion = () => !document.hidden && !(window.matchMedia && matchMedia('(prefers-reduced-motion:reduce)').matches);

function enterPoker() {
  if (!pk.preloaded) {
    pk.preloaded = true;
    for (const s of 'SHDC') for (const r of ['a', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'j', 'q', 'k']) new Image().src = `/img/cards/${s}${r}.svg`;
  }
  PK = null; pk.built = false; pk.prev = null; pk.mode = null; pk.lkey = ''; pk.anKey = ''; pk.dockKey = ''; pk.panelKey = ''; pk.leaving = false; pk.hiAt = 0; pk.fedN = undefined; pk.potKey = ''; pk.fxHand = -1;
  clearTimeout(pk.sayT); pk.sayT = 0; clearTimeout(pk.hiT); pk.hiT = 0;
  Voice.reset('poker');
  screen = 'poker'; render();
  openStream('poker', '/g/poker/events?id=' + id, pkApply);
}
function pkApply(d) {
  const old = PK;
  pk.lastMsg = performance.now();
  PK = d;
  pkSay(old, d);
  pk.deadline = d.left != null ? performance.now() + d.left : 0;
  pk.dur = d.durMs || 30000;
  window._lbpk = JSON.stringify(d);
  render();
}
const pkPoll = async () => {
  if (performance.now() - pk.lastMsg < 2500) return; // el SSE sigue vivo
  const r = await fetch('/g/poker/state?id=' + id, { cache: 'no-store' }), t = await r.text();
  if (t !== window._lbpk) { window._lbpk = t; pkApply(JSON.parse(t)); }
};

// ---------- voz sincronizada con lo que se ve ----------
// El server dice "Flop/Turn/River" y "Gana X" en el mismo mensaje en que cambia el estado, pero acá las cartas tardan en darse vuelta
// (barrido de apuestas, pausa del river, revelado del showdown): esas frases se retienen hasta que se ve la carta. Lo que va antes
// (apuestas) sale enseguida y el orden se conserva. Todo pasa igual por Voice.feed('poker', d.say).
const PK_STREET_SAY = { Flop: 'flop', Turn: 'turn', River: 'river' };
function pkBoardDelay(old, d, street) {
  const swept = old.seats.some((s) => s.bet > 0) ? PKT.sweep : 140;
  return swept + (street === 'flop' ? PKT.flop - PKT.sweep : street === 'turn' ? PKT.turn - PKT.sweep : PKT.river - PKT.sweep);
}
function pkSayDelay(old, d, x) {
  if (!pkMotion() || !old || old.handNo !== d.handNo) return 0;
  const st = PK_STREET_SAY[x.t];
  if (st && d.board.length > old.board.length) return pkBoardDelay(old, d, st) + 180;
  if (/^(Gana|Empatan|Y otros)/.test(x.t) && d.phase === 'result' && old.phase !== 'result' && d.result) return d.result.byFold ? PKT.fold - 120 : (old.reveal ? 500 : PKT.reveal) + 120;
  return 0;
}
function pkSay(old, d) {
  const list = d.say || [];
  if (!list.length) return;
  if (pk.sayT) return; // ya hay frases retenidas: salen todas juntas, en orden, cuando venza
  const fresh = list.filter((x) => pk.fedN === undefined || x.n > pk.fedN);
  let hold = null, ms = 0;
  for (const x of fresh) { const m = old ? pkSayDelay(old, d, x) : 0; if (m) { hold = x; ms = m; break; } }
  const mark = (l) => { if (l.length) pk.fedN = l[l.length - 1].n; };
  if (!hold) { Voice.feed('poker', list); mark(list); return; }
  const head = list.filter((x) => x.n < hold.n);
  if (head.length) { Voice.feed('poker', head); mark(head); }
  pk.sayT = setTimeout(() => {
    pk.sayT = 0;
    if (screen === 'poker' && PK) { Voice.feed('poker', PK.say || []); mark(PK.say || []); }
  }, ms);
}

// ---------- armado (una sola vez) ----------
function pkCardEl(cls) {
  const d = document.createElement('div');
  d.className = 'pkc off ' + (cls || '');
  d.innerHTML = '<i class="sh"></i><div class="in"><div class="bk"></div><img class="fc" alt="" draggable="false"></div>';
  return d;
}
function pkBuild(app) {
  app.innerHTML = `<div id="pk" class="split pk"><div id="pkhdr" class="pkh"></div>
    <div class="sa">
      <div class="pkt o1" id="pkt"><div class="pkin" id="pkin">
        <div class="pkplane" id="pkplane"><i class="pkshadow"></i><i class="pkbody"></i>
          <div class="pkrail"><div class="pkpad"></div><div class="pkfelt"><span class="pkmark"><i>♠</i>TRUQUITO<i>♥</i></span></div></div>
          <div id="pkanch"></div></div>
        <div class="pktag" id="pktag"></div>
        <div class="pkabs" id="pkpots"></div><div class="pkabs pkboard" id="pkboard"></div><div class="pkabs" id="pkwin"></div>
        <i class="pkprobe" id="pkprobe"></i><div id="pkbets"></div><div class="pkpuck snap" id="pkpuck"><b>D</b></div><div id="pkseats"></div><div id="pkfx"></div>
      </div></div>
    </div>
    <div class="sb"><div class="pkpanel o3" id="pkpanel"></div><div class="pklog o4" id="pklog"></div><div class="dock pkdock o9" id="pkdock"></div></div></div>`;
  const b = $('pkboard');
  pk.slots = [];
  for (let i = 0; i < 5; i++) { const c = pkCardEl('slot'); b.appendChild(c); pk.slots.push(c); }
  pk.sc = {}; pk.lkey = ''; pk.anKey = ''; pk.geo = null; pk.dockKey = ''; pk.panelKey = ''; pk.potKey = ''; pk.built = true; pk.prev = null;
  if (pk.ro) pk.ro.disconnect();
  if (window.ResizeObserver) { pk.ro = new ResizeObserver(() => pkGeo()); pk.ro.observe($('pkt')); }
  if (!pk.raf) pk.raf = requestAnimationFrame(pkLoop);
}
function pkScreen(app) {
  if (!PK) { pk.built = false; return (app.innerHTML = '<div class="lobby">Conectando…</div>'); }
  if (!pk.built || !$('pk')) pkBuild(app);
  pkUpdate();
}

// ---------- utilidades de DOM / animación ----------
const pkHue = (s) => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
const pkReflow = (el) => void el.offsetWidth;
function pkSnap(el, fn) { el.classList.add('snap'); fn(); pkReflow(el); el.classList.remove('snap'); }
function pkFaceUp(el, c, delay, instant, snd, slow) {
  el._c = c; el.querySelector('.fc').src = pkImg(c);
  clearTimeout(el._t);
  el.classList.toggle('slow', !!slow);
  if (instant) return pkSnap(el, () => el.classList.add('up'));
  el._t = setTimeout(() => { el.classList.add('up'); if (snd) Snd.card(); }, delay);
}
function pkCardReset(el) { clearTimeout(el._t); el._c = undefined; pkSnap(el, () => el.classList.remove('up', 'hi', 'dim', 'slow')); }
function pkFly(el, dx, dy, opt = {}) { // llega a su lugar desde (dx,dy)
  if (!el.animate) return;
  el.animate([{ transform: `translate(${dx}px,${dy}px) scale(${opt.s || 0.6}) rotate(${opt.r || 0}deg)`, opacity: 0 }, { transform: 'none', opacity: 1 }],
    { duration: opt.d || 450, delay: opt.delay || 0, easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' });
}
const pkCenter = (el) => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; };
const pkPotPt = () => { const r = $('pkin').getBoundingClientRect(), g = pk.geo; return g ? { x: r.left + g.pot.x, y: r.top + g.pot.y } : { x: r.left + r.width / 2, y: r.top + r.height * 0.4 }; };

// ---------- fichas: monto -> pilas de denominaciones (estilo en _chips.css) ----------
const PK_DEN = [100000, 25000, 10000, 5000, 1000, 500, 100, 50, 25, 10, 5, 1];
function pkBreak(n, maxStacks = 3, maxH = 6) {
  const bb = PK ? PK.cfg.bb : 10, min = Math.max(1, Math.floor(bb / 4)), out = [];
  for (const v of PK_DEN) {
    if (v < min && out.length) break;
    if (n >= v) { const k = Math.floor(n / v); out.push({ v, k: Math.min(maxH, k) }); n -= k * v; if (out.length >= maxStacks) break; }
  }
  return out.length ? out : [{ v: min, k: 1 }];
}
const pkStacks = (n, maxStacks, maxH) => `<span class="stacks">${pkBreak(n, maxStacks, maxH).map((s) => `<span class="stack" style="--n:${s.k}">${`<i class="chip flat v${s.v}"></i>`.repeat(s.k)}</span>`).join('')}</span>`;
const pkSz = () => ($('pkprobe') && $('pkprobe').offsetWidth) || 40; // --sz en px (tamaño base de asiento)

// ---------- asientos ----------
function pkSeatEl() {
  const el = document.createElement('div');
  el.className = 'ps';
  el.innerHTML = `<div class="pscards"></div><div class="pav"><div class="pav-in"></div><span class="pblind"></span></div>
    <div class="pplate"><b class="pnm"></b><span class="pst"></span></div><div class="pact"></div>`;
  const sc = { el, cards: [pkCardEl('hole'), pkCardEl('hole')], av: el.querySelector('.pav'), nm: el.querySelector('.pnm'), st: el.querySelector('.pst'), act: el.querySelector('.pact'), ini: el.querySelector('.pav-in'), bl: el.querySelector('.pblind'), stack: -1, hn: -1 };
  sc.cards.forEach((c) => el.querySelector('.pscards').appendChild(c));
  el.querySelector('.pscards').addEventListener('click', () => { if (el.classList.contains('me')) { Snd.click(); el.querySelector('.pscards').classList.remove('rise'); el.classList.toggle('lift'); } });
  $('pkseats').appendChild(el);
  const bet = document.createElement('div');
  bet.className = 'pbet'; bet.hidden = true;
  $('pkbets').appendChild(bet);
  sc.bet = bet; sc.betN = 0;
  return sc;
}
// posición de cada seat en el óvalo (j = lugar relativo a mí, 0 = abajo, en sentido horario)
const pkAngle = (j, N) => Math.PI / 2 + j * 2 * Math.PI / N;
function pkAnchors() {
  const N = PK.seats.length, key = N + ':' + (PK.seats.length > 6 ? 'd' : 's');
  if (key === pk.anKey) return;
  pk.anKey = key;
  const an = [];
  const put = (id, x, y) => an.push(`<i class="pka" id="${id}" style="left:${x.toFixed(2)}%;top:${y.toFixed(2)}%"></i>`);
  for (let j = 0; j < N; j++) { const a = pkAngle(j, N); put('pks' + j, 50 + Math.cos(a) * 46.5, 50 + Math.sin(a) * 45); }
  put('pka-c', 50, 50); put('pka-p', 50, 31); put('pka-b', 50, 51);
  $('pkanch').innerHTML = an.join('');
  pk.geo = null; pk.lkey = '';
}
function pkGeo() {
  if (!PK || !pk.built || !$('pkin') || !$('pks0')) return;
  const R = $('pkin').getBoundingClientRect(); if (!R.width) return;
  const pt = (id) => { const r = $(id).getBoundingClientRect(); return { x: r.left + r.width / 2 - R.left, y: r.top + r.height / 2 - R.top, s: r.width / 10 }; };
  const N = PK.seats.length, g = { W: R.width, H: R.height, c: pt('pka-c'), pot: pt('pka-p'), board: pt('pka-b'), seat: [] };
  for (let j = 0; j < N; j++) g.seat.push(pt('pks' + j));
  pk.geo = g; pk.lkey = '';
  if (PK.seats.length) pkLayout();
}
function pkLayout() {
  const d = PK, N = d.seats.length, me = d.me >= 0 ? d.me : 0, key = d.seats.map((s) => s.uid).join(',') + ':' + me + ':' + d.button;
  const g = pk.geo; if (!g || key === pk.lkey) return;
  const sz = pkSz();
  const at = (el, x, y) => { el.style.left = x.toFixed(1) + 'px'; el.style.top = y.toFixed(1) + 'px'; };
  at($('pkpots'), g.pot.x, g.pot.y); at($('pkboard'), g.board.x, g.board.y); at($('pkwin'), g.pot.x, g.pot.y);
  d.seats.forEach((s, i) => {
    const sc = pk.sc[s.uid]; if (!sc) return;
    const j = (i - me + N) % N, p = g.seat[j];
    const sx = p.x, sy = p.y, dx = g.c.x - sx, dy = g.c.y - sy, len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len;
    sc.el.style.left = sx.toFixed(1) + 'px'; sc.el.style.top = sy.toFixed(1) + 'px';
    sc.el.style.setProperty('--ps', Math.max(0.9, Math.min(1.08, p.s)).toFixed(3));
    sc.el.style.zIndex = 3 + Math.round(sy / g.H * 8);
    // apuesta: sobre el paño, entre el asiento y el centro (la mía, al costado de mis cartas)
    const mine = j === 0, top = Math.abs(p.x - g.c.x) < g.W * 0.12 && sy < g.c.y;
    const f = mine ? 0.3 : top ? 0.38 : sy < g.c.y ? 0.34 : 0.42;
    let bx = sx + dx * f, by = sy + dy * f;
    if (mine) { // la mía va justo arriba de mis cartas (a los costados se pisaba con ellas y con el vecino)
      const hc = sc.el.querySelector('.pscards'), k = parseFloat(sc.el.style.getPropertyValue('--ps')) || 1;
      bx = sx; by = sy + (hc.offsetTop - sc.el.offsetHeight / 2) * k - sz * 0.55;
    } else { // nunca más cerca del asiento que el borde de su chapa (si no, la ficha tapa el nombre)
      const a = sz * 1.85, b = sz * 1.1, clear = Math.min(a / (Math.abs(ux) || 1e-3), b / (Math.abs(uy) || 1e-3)), t = Math.min(Math.max(len * f, clear), len * 0.7);
      bx = sx + ux * t; by = sy + uy * t;
    }
    at(sc.bet, bx, by);
    sc.geo = { sx, sy, bx, by, ux, uy, j };
  });
  pkPuckPlace();
  pk.lkey = key;
}
function pkPuckPlace() {
  const d = PK, g = pk.geo, pu = $('pkpuck');
  if (!g || !d || d.button < 0 || !d.started) { pu.classList.add('gone'); return; }
  const s = d.seats[d.button], sc = s && pk.sc[s.uid]; if (!sc || !sc.geo) { pu.classList.add('gone'); return; }
  const sz = pkSz(), G = sc.geo;
  // al costado del asiento, del lado del paño
  const px = G.j === 0 ? G.sx - sz * 1.45 : G.sx + G.ux * sz * 1.05 - G.uy * sz * 1.0, py = G.j === 0 ? G.sy - sz * 0.1 : G.sy + G.uy * sz * 1.05 + G.ux * sz * 1.0;
  const first = pu.classList.contains('gone');
  if (first) pu.classList.add('snap');
  pu.style.transform = `translate(${px.toFixed(1)}px,${py.toFixed(1)}px)`;
  if (first) { pkReflow(pu); pu.classList.remove('gone'); pu.classList.remove('snap'); }
  pu.classList.remove('gone');
}

function pkLabel(s, i, ready) {
  const d = PK;
  if (d.phase === 'result' && d.result) {
    const w = d.result.winners.find((x) => x.uid === s.uid);
    if (w && ready) return { t: '+' + pkMoney(w.amount), c: 'win' };
    if (s.hand && d.reveal && s.st !== 'fold') return { t: s.hand, c: '' };
  }
  if (s.leaving) return { t: 'Se levanta', c: 'dim' };
  if (s.st === 'out') return { t: 'Afuera', c: 'dim' };
  if (s.st === 'bust') return { t: 'Sin fichas', c: 'dim' };
  if (i === d.me && s.hand && d.phase === 'play' && s.st !== 'fold') return { t: s.hand, c: 'hand' };
  if (s.st === 'fold') return { t: 'No va', c: 'dim' };
  if (s.st === 'allin') return { t: 'ALL-IN', c: 'allin' };
  if (s.act) return { t: s.act, c: '' };
  return { t: '', c: '' };
}

function pkSeatCards(s, i, sc, ctx) {
  const d = PK, N = d.seats.length, L = ctx.players;
  const winU = ctx.winners, show = ctx.showdown;
  const hole = sc.el.querySelector('.pscards');
  sc.cards.forEach((el, k) => {
    const c = s.cards[k];
    let isNew = false;
    if (el._hn !== d.handNo) { el._hn = d.handNo; pkCardReset(el); isNew = true; }
    if (c === undefined) { el.classList.add('off'); el.classList.remove('hi', 'dim'); return; }
    const wasOff = el.classList.contains('off');
    el.classList.remove('off');
    if ((isNew || wasOff) && ctx.animate) { // reparto: sale del mazo (centro de arriba), de a una, empezando por la izquierda del botón
      const order = ((i - d.button - 1 + N) % N), delay = (k * L + order) * 95;
      const to = pkCenter(el), from = pkPotPt();
      pkFly(el, from.x - to.x, from.y - to.y, { s: 0.45, r: -30, delay, d: 440 });
      setTimeout(() => Snd.card(), delay + 130);
      el._deal = delay;
    }
    if (c === null) { if (el._c) { clearTimeout(el._t); el._c = null; el.classList.remove('up'); } }
    else if (el._c !== c) {
      const own = i === d.me;
      let delay = 0;
      if (ctx.animate) delay = isNew || wasOff ? (el._deal || 0) + 620 + k * 150 : ctx.justRevealed ? ((i - d.button - 1 + N) % N) * 90 + k * 70 : k * 160;
      pkFaceUp(el, c, delay, !ctx.animate, ctx.animate && (own || (ctx.justRevealed && k === 0)));
      if (own && ctx.animate && (isNew || wasOff) && k === 1) { clearTimeout(hole._rt); hole._rt = setTimeout(() => { hole.classList.remove('rise'); pkReflow(hole); hole.classList.add('rise'); }, delay + 120); }
    }
    // mejor mano del showdown: sus 5 cartas resaltadas, el resto atenuado
    const inBest = c && ctx.bestUnion.has(c), winner = winU.has(s.uid);
    el.classList.toggle('hi', !!(show && c && winner && inBest));
    el.classList.toggle('dim', !!(show && c && !(winner && inBest)));
  });
}

function pkSeats(ctx) {
  const d = PK;
  const live = new Set(d.seats.map((s) => s.uid));
  for (const u of Object.keys(pk.sc)) if (!live.has(+u)) { pk.sc[u].el.remove(); pk.sc[u].bet.remove(); delete pk.sc[u]; pk.lkey = ''; }
  for (const s of d.seats) if (!pk.sc[s.uid]) { pk.sc[s.uid] = pkSeatEl(); pk.lkey = ''; }
  d.seats.forEach((s, i) => {
    const sc = pk.sc[s.uid], el = sc.el;
    const win = ctx.ready && d.phase === 'result' && d.result && d.result.winners.some((w) => w.uid === s.uid);
    el.classList.toggle('me', i === d.me);
    el.classList.toggle('turn', i === d.turn);
    el.classList.toggle('fold', s.st === 'fold');
    el.classList.toggle('allin', s.st === 'allin');
    el.classList.toggle('out', s.st === 'out' || s.st === 'bust');
    el.classList.toggle('off', !s.online);
    el.classList.toggle('winner', !!win);
    if (i !== d.me) el.classList.remove('lift');
    if (sc.uidName !== s.name + s.bot) { sc.uidName = s.name + s.bot; sc.ini.innerHTML = s.bot ? '🤖' : esc(s.name.slice(0, 1).toUpperCase()); sc.ini.style.setProperty('--ac', `hsl(${pkHue(s.name)} 50% 34%)`); sc.nm.textContent = s.name; }
    sc.st.textContent = pkMoney(s.stack);
    if (sc.stack !== s.stack) { if (ctx.animate && sc.stack >= 0 && s.stack > sc.stack && !(d.phase === 'result' && !ctx.ready)) { sc.st.classList.remove('bump'); pkReflow(sc.st); sc.st.classList.add('bump'); } sc.stack = s.stack; }
    const lb = pkLabel(s, i, ctx.ready);
    sc.act.textContent = lb.t; sc.act.className = 'pact ' + lb.c + (lb.t ? ' on' : '');
    const bt = i === d.sbSeat && d.players > 2 ? 'CC' : i === d.bbSeat ? 'CG' : '';
    sc.bl.textContent = bt; sc.bl.className = 'pblind ' + (bt === 'CC' ? 'sb' : 'bb'); sc.bl.style.display = bt ? '' : 'none';
    if (i !== d.turn) { sc.av.style.setProperty('--p', 0); sc.av.classList.remove('low'); sc.ringV = -1; }
    pkSeatCards(s, i, sc, ctx);
  });
  pkLayout();
}

// fichas apostadas delante de cada jugador; viajan al bote cuando se cierra la calle
function pkBets(ctx) {
  const d = PK, prev = pk.prev;
  let n = 0;
  d.seats.forEach((s) => {
    const sc = pk.sc[s.uid], b = sc.bet;
    if (s.bet > 0) {
      const grew = s.bet > sc.betN;
      if (grew || b.hidden) { b.innerHTML = `${pkStacks(s.bet, 2, 5)}<b>${pkMoney(s.bet)}</b>`; b.classList.toggle('drop', grew && ctx.animate); }
      b.hidden = false;
      if (grew && ctx.animate && sc.geo) { const f = pkCenter(sc.av), t = pkCenter(b); pkFly(b, f.x - t.x, f.y - t.y, { s: 0.7, d: 420 }); }
    } else if (!b.hidden) {
      const f = pkCenter(b); // medir antes de ocultar
      b.hidden = true;
      if (ctx.animate && sc.betN > 0 && prev && pk.geo) { // se junta al bote
        const t = pkPotPt(), clone = b.cloneNode(true), r = $('pkin').getBoundingClientRect();
        clone.hidden = false; clone.classList.add('fly'); clone.classList.remove('drop'); $('pkfx').appendChild(clone);
        clone.style.left = f.x - r.left + 'px'; clone.style.top = f.y - r.top + 'px';
        const a = clone.animate([{ transform: 'none', opacity: 1 }, { transform: `translate(${t.x - f.x}px,${t.y - f.y}px) scale(.6)`, opacity: 0.15 }], { duration: PKT.sweep, delay: 40 + n * 45, easing: 'cubic-bezier(.5,0,.75,.4)', fill: 'both' });
        a.onfinish = () => clone.remove();
        n++;
      }
    }
    sc.betN = s.bet;
  });
  if (n && ctx.animate) setTimeout(() => Snd.chip(), 180);
}

// ---------- centro de la mesa ----------
const PK_STREETS = { preflop: 'Preflop', flop: 'Flop', turn: 'Turn', river: 'River' };
function pkPots(ctx) {
  const d = PK, box = $('pkpots');
  const sides = d.pots.length > 1 && d.seats.some((x) => x.st === 'allin');
  const showPot = d.pot > 0;
  const key = showPot ? JSON.stringify([d.pot, sides ? d.pots : 0]) : '';
  if (key !== pk.potKey) {
    const grew = key && pk.prev && d.pot > (pk.prevPot || 0);
    pk.potKey = key; pk.prevPot = showPot ? d.pot : 0;
    if (!showPot) box.innerHTML = '';
    else {
      const av = (uids) => uids.map((u) => { const s = d.seats.find((x) => x.uid === u); return s ? `<i style="--ac:hsl(${pkHue(s.name)} 50% 38%)">${s.bot ? '·' : esc(s.name.slice(0, 1).toUpperCase())}</i>` : ''; }).join('');
      const groups = sides ? d.pots.map((p, i) => ({ n: p.amount, t: i ? 'Lateral' + (d.pots.length > 2 ? ' ' + i : '') : 'Principal', who: p.eligible })) : [{ n: d.pot, t: 'Bote', who: null }];
      box.innerHTML = groups.map((g) => `<div class="pkpg${g.who ? ' side' : ''}">${pkStacks(g.n, 3, 7)}<span class="lbl">${g.t} <b>${pkMoney(g.n)}</b></span>${g.who ? `<span class="who">${av(g.who)}</span>` : ''}</div>`).join('');
      if (grew && ctx.animate) { box.classList.remove('bump'); pkReflow(box); box.classList.add('bump'); }
    }
  }
  box.classList.toggle('leaving', d.phase === 'result' && ctx.ready);
}
function pkCenterUpdate(ctx) {
  const d = PK, tag = $('pktag');
  tag.innerHTML = `<i class="chip flat v10"></i><i class="chip flat v25" style="margin-left:-.5em"></i>${d.handNo ? `Mano ${d.handNo} · <b>${d.cfg.sb}/${d.cfg.bb}</b>${d.street ? ' · ' + PK_STREETS[d.street] : ''}` : `Ciegas <b>${d.cfg.sb}/${d.cfg.bb}</b>`}`;
  pkPots(ctx);
  // tablero: el flop sale de a tres, el turn y el river con pausa; el river tiene la pausa más dramática
  const prevN = ctx.prevBoard, show = ctx.showdown, winU = ctx.bestUnion;
  const newCards = d.board.length - prevN;
  const base = ctx.sweepMs || 140;
  pk.slots.forEach((el, i) => {
    const c = d.board[i];
    if (ctx.newHand) { pkCardReset(el); el.classList.add('off'); }
    if (!c) { if (el._c) pkCardReset(el); el.classList.add('off'); el.classList.remove('hi', 'dim'); return; }
    el.classList.remove('off');
    if (el._c !== c) {
      const k = Math.max(0, i - prevN), street = i >= 4 ? 'river' : i === 3 ? 'turn' : 'flop';
      const t0 = ctx.animate ? base + (street === 'flop' ? PKT.flop - PKT.sweep : street === 'turn' ? PKT.turn - PKT.sweep : PKT.river - PKT.sweep) + k * 190 : 0;
      pkFaceUp(el, c, t0 + 120, !ctx.animate, ctx.animate && k === 0, street === 'river' && newCards === 1);
      if (ctx.animate) {
        const to = pkCenter(el), from = pkPotPt();
        pkFly(el, from.x - to.x, from.y - to.y - 24, { s: 0.55, r: 10, delay: t0 - 60, d: street === 'river' ? 620 : 420 });
        if (street === 'river') { const sl = el; sl.classList.remove('drama'); setTimeout(() => { sl.classList.add('drama'); setTimeout(() => sl.classList.remove('drama'), 1300); }, t0 + 120); }
      }
    }
    el.classList.toggle('hi', !!(show && winU.has(c)));
    el.classList.toggle('dim', !!(show && !winU.has(c)));
  });
  // resultado
  let w = '';
  if (d.phase === 'result' && d.result && ctx.ready) {
    const r = d.result, name = (u) => { const s = d.seats.find((x) => x.uid === u); return s ? esc(s.name) : '?'; };
    if (r.byFold) w = `<div class="pkw"><span class="tr">🏆</span> <b>${name(r.winners[0].uid)}</b> gana <b>${pkMoney(r.winners[0].amount)}</b><small>todos se retiraron</small></div>`;
    else w = r.winners.map((x) => `<div class="pkw"><span class="tr">🏆</span> <b>${name(x.uid)}</b> · ${esc(x.desc || '')} <b>+${pkMoney(x.amount)}</b></div>`).join('');
  }
  if ($('pkwin').dataset.k !== w) { $('pkwin').dataset.k = w; $('pkwin').innerHTML = w; }
}

// ---------- paneles ----------
function pkPanel() {
  const d = PK, mine = d.me >= 0 ? d.seats[d.me] : null, p = $('pkpanel');
  const bots = d.seats.filter((s) => s.bot);
  const canCfg = d.host && !d.started, canBots = d.host && d.phase !== 'play', open = !d.started || pk.cfg;
  const key = JSON.stringify([open, d.started, d.cfg.sb, d.cfg.bb, d.host, canBots, bots.map((b) => [b.uid, b.name]), d.seats.length, d.hostName, !!mine, d.phase === 'play']);
  if (key === pk.panelKey) return;
  pk.panelKey = key;
  let h = '';
  if (open && (!d.started || (canBots && mine))) {
    h += `<div class="box pkcfg"><div class="pkrow"><b class="serif">Mesa</b><span>Buy-in 🪙 ${pkMoney(d.cfg.minBuy)} – ${pkMoney(d.cfg.maxBuy)}</span></div>`;
    h += `<div class="pkrow"><span>Ciegas</span><div class="btns">${d.cfg.blinds.map(([a, b]) => `<button class="sec sm ${a === d.cfg.sb ? 'sel' : ''}" ${canCfg ? '' : 'disabled'} onclick="Snd.click();pkAct('config',{sb:${a},bb:${b}})">${a}/${b}</button>`).join('')}</div></div>`;
    if (d.host) h += `<div class="pkrow"><span>Bots</span><div class="btns"><button class="sec sm" ${canBots && d.seats.length < d.cfg.maxSeats ? '' : 'disabled'} onclick="Snd.chip();pkAct('addbot')">＋ Bot</button>${bots.map((b) => `<button class="sec sm" ${canBots ? '' : 'disabled'} onclick="pkAct('rmbot',{uid:${b.uid}})">🤖 ${esc(b.name)} ✕</button>`).join('')}</div></div>`;
    else if (!d.started) h += `<div class="me">Las ciegas y los bots los elige ${esc(d.hostName || 'el host')}.</div>`;
    h += '</div>';
  }
  p.innerHTML = h; p.hidden = !h;
}
function pkLog() {
  const el = $('pklog'), t = PK.log.map(esc).join('<br>');
  if (el.dataset.k !== t) { el.dataset.k = t; el.innerHTML = t; el.scrollTop = el.scrollHeight; }
}

// ---------- dock: acciones, buy-in, estado ----------
function pkBuyRange() {
  const d = PK, mine = d.me >= 0 ? d.seats[d.me] : null, stack = mine ? mine.stack : 0;
  const hi = Math.min(d.cfg.maxBuy - stack, d.balance);
  const lo = mine ? (stack === 0 ? d.cfg.minBuy : Math.min(d.cfg.bb, hi)) : d.cfg.minBuy;
  return { lo, hi };
}
const pkPreset = (lbl, v, cls, amt) => `<span class="pq"><button class="chip ${cls}" onclick="pkRaiseSet(${v})">${lbl}</button><small>${amt}</small></span>`;
function pkBuyHtml(sit) {
  const d = PK, { lo, hi } = pkBuyRange();
  if (hi < lo) return `<div class="me">${sit ? `Necesitás al menos 🪙 ${pkMoney(lo)} de saldo para sentarte.` : 'No podés recomprar más.'}</div>${sit ? '' : '<div class="btns"><button class="sec" onclick="pkMode(null)">Volver</button></div>'}`;
  if (!pk.buy || pk.buy < lo || pk.buy > hi) pk.buy = Math.min(hi, Math.max(lo, sit ? d.cfg.bb * 50 : lo));
  const stepv = Math.max(1, d.cfg.sb), mid = Math.round((lo + hi) / 2);
  const q = (lbl, v, cls) => `<span class="pq"><button class="chip ${cls}" onclick="pkBuySet(${v})">${lbl}</button><small>${pkMoney(v)}</small></span>`;
  return `<div class="pkamt"><span>${sit ? 'Sentarte con' : 'Recomprar'}</span><b>🪙 <span id="pkbuyv">${pkMoney(pk.buy)}</span></b></div>
    <div class="pkslide"><button class="sec sm" onclick="pkBuySet(pk.buy-${d.cfg.bb})">−</button><input type="range" id="pkbuyr" min="${lo}" max="${hi}" step="${stepv}" value="${pk.buy}" style="--f:${(hi > lo ? (pk.buy - lo) / (hi - lo) * 100 : 100).toFixed(1)}%" oninput="pkBuySet(+this.value)"><button class="sec sm" onclick="pkBuySet(pk.buy+${d.cfg.bb})">＋</button></div>
    <div class="pkq">${q('Mín', lo, 'v10')}${q('½', mid, 'v50')}${q('Máx', hi, 'v1000')}</div>
    <div class="btns pkbtns"><button class="ok" onclick="pkBuyGo(${sit})">${sit ? 'Sentarme' : 'Recomprar'}</button>${sit ? '' : '<button class="sec" onclick="pkMode(null)">Cancelar</button>'}</div>
    <div class="me">Rango de la mesa: 🪙 ${pkMoney(d.cfg.minBuy)} – ${pkMoney(d.cfg.maxBuy)}</div>`;
}
function pkBuySet(v) {
  const { lo, hi } = pkBuyRange();
  pk.buy = Math.max(lo, Math.min(hi, Math.round(v)));
  if ($('pkbuyv')) $('pkbuyv').textContent = pkMoney(pk.buy);
  if ($('pkbuyr')) { $('pkbuyr').value = pk.buy; $('pkbuyr').style.setProperty('--f', (hi > lo ? (pk.buy - lo) / (hi - lo) * 100 : 100).toFixed(1) + '%'); }
  Snd.tick(0.03);
}
async function pkBuyGo(sit) {
  Snd.chip();
  const j = await pkAct(sit ? 'sit' : 'rebuy', sit ? { buyin: pk.buy } : { amount: pk.buy });
  if (j && !sit) pkMode(null);
}
function pkCfg() { pk.cfg = !pk.cfg; Snd.click(); pk.panelKey = ''; pk.dockKey = ''; pkPanel(); pkDock(); }
function pkMode(m) { pk.mode = m; pk.dockKey = ''; Snd.click(); pkDock(); }

function pkRaiseHtml(o) {
  const lbl = o.kind === 'bet' ? 'Apostar' : 'Subir a';
  const base = o.pot + o.toCall, cl = (v) => Math.max(o.min, Math.min(o.max, Math.round(v)));
  const half = cl(o.curBet + base / 2), tq = cl(o.curBet + base * 0.75), potTo = cl(o.curBet + base);
  return `<div class="pkamt"><span>${lbl}</span><b>🪙 <span id="pkamt">0</span></b></div>
    <div class="pkslide"><button class="sec sm" onclick="pkRaiseSet(pk.raise-${PK.cfg.bb})">−</button><input type="range" id="pkrng" min="${o.min}" max="${o.max}" step="1" value="${o.min}" oninput="pkRaiseSet(+this.value)"><button class="sec sm" onclick="pkRaiseSet(pk.raise+${PK.cfg.bb})">＋</button></div>
    <div class="pkq">${pkPreset('Mín', o.min, 'v10', pkMoney(o.min))}${pkPreset('½', half, 'v50', pkMoney(half))}${pkPreset('¾', tq, 'v100', pkMoney(tq))}${pkPreset('Bote', potTo, 'v500', pkMoney(potTo))}${pkPreset('Todo', o.max, 'v1000', pkMoney(o.max))}</div>`;
}
function pkRaiseSet(v) {
  const o = PK && PK.opts; if (!o || !o.kind) return;
  pk.raise = Math.max(o.min, Math.min(o.max, Math.round(v)));
  if ($('pkamt')) $('pkamt').textContent = pkMoney(pk.raise);
  if ($('pkrng')) { $('pkrng').value = pk.raise; $('pkrng').style.setProperty('--f', (o.max > o.min ? (pk.raise - o.min) / (o.max - o.min) * 100 : 100).toFixed(1) + '%'); }
  const b = $('pkgo');
  if (b) { const all = pk.raise >= o.max; b.textContent = all ? `All-in ${pkMoney(o.max)}` : `${o.kind === 'bet' ? 'Apostar' : 'Subir a'} ${pkMoney(pk.raise)}`; b.classList.toggle('no', all); }
  Snd.tick(0.03);
}
function pkRaiseGo() {
  const o = PK.opts; if (!o || !o.kind) return;
  Snd.chip(); Snd.vib(15);
  pkAct(pk.raise >= o.max ? 'allin' : o.kind, { amount: pk.raise });
}
function pkDo(a) { Snd.click(); if (a === 'fold') Snd.vib(12); else Snd.chip(); pkAct(a); }
async function pkLeave() {
  Snd.click();
  const s = PK.seats[PK.me];
  const pending = !!s && s.cards.length > 0 && s.st !== 'fold' && (PK.phase === 'play' || PK.phase === 'result'); // en la mano: se levanta al terminar
  const j = await pkAct('leave');
  if (j) { if (pending) toast('Te levantás al terminar la mano'); else home(); }
}

function pkDock() {
  const d = PK, mine = d.me >= 0 ? d.seats[d.me] : null, dock = $('pkdock'), o = d.opts;
  let html = '', key;
  if (!mine) {
    key = ['spec', d.seats.length >= d.cfg.maxSeats, d.balance, d.cfg.bb].join('|');
    html = d.seats.length >= d.cfg.maxSeats ? '<div class="me">Mesa llena: mirás la partida.</div>' : pkBuyHtml(true);
    if (d.seats.length < d.cfg.maxSeats) key += '|' + pk.buy;
  } else if (pk.mode === 'rebuy' && !(d.phase === 'play' && mine.st !== 'fold' && mine.st !== 'bust' && mine.cards.length)) {
    key = ['rebuy', mine.stack, d.balance].join('|');
    html = pkBuyHtml(false);
  } else if (o) {
    key = ['act', JSON.stringify(o), d.handNo, d.street].join('|');
    const toCall = o.toCall, call = o.canCheck ? `<button class="ok" onclick="pkDo('check')">Pasar</button>` : `<button class="${o.callAmt < toCall ? 'no' : 'ok'}" onclick="pkDo('call')">${o.callAmt < toCall ? 'All-in ' + pkMoney(o.callAmt) : 'Igualar ' + pkMoney(o.callAmt)}</button>`;
    html = `<div class="pkturn"><span>👉 Tu turno</span><b id="pktime"></b><div class="bar"><i id="pkbar"></i></div></div>
      ${o.kind ? pkRaiseHtml(o) : `<div class="me">${o.toCall > 0 ? `Para seguir hay que poner 🪙 ${pkMoney(o.callAmt)}${o.callAmt < toCall ? ' (todo lo que tenés)' : ''}.` : ''}</div>`}
      <div class="btns pkbtns"><button class="no" onclick="pkDo('fold')">Retirar</button>${call}${o.kind ? `<button id="pkgo" onclick="pkRaiseGo()"></button>` : ''}</div>`;
  } else {
    const turnName = d.turn >= 0 ? d.seats[d.turn].name : '';
    const btns = [];
    if (!d.started && d.host) btns.push(`<button class="ok full" ${d.seats.filter((s) => s.stack > 0).length >= 2 ? '' : 'disabled'} onclick="Snd.bell();pkAct('start')">Repartir</button>`);
    if (mine.leaving) btns.push(`<button class="ok full" onclick="pkAct('stay')">Quedarme</button>`);
    else {
      if (mine.stack === 0 && d.started) btns.push(`<button class="ok full" onclick="pkMode('rebuy')">Recomprar</button>`);
      else if (mine.stack < d.cfg.maxBuy && !(d.phase === 'play' && mine.cards.length && mine.st !== 'fold')) btns.push(`<button class="sec" onclick="pkMode('rebuy')">Recomprar</button>`);
      if (d.host && d.started && d.phase !== 'play') btns.push(`<button class="sec ${pk.cfg ? 'sel' : ''}" onclick="pkCfg()">Bots</button>`);
      if (d.started) btns.push(mine.sitOut ? `<button class="ok" onclick="pkAct('sitin')">Volver a jugar</button>` : `<button class="sec" onclick="pkAct('sitout')">Sentarme afuera</button>`);
      btns.push(`<button class="sec" onclick="pkLeave()">Levantarme</button>`);
    }
    let msg;
    if (mine.leaving) msg = 'Te levantás al terminar la mano.';
    else if (!d.started) msg = d.host ? 'Sumá bots si querés y repartí cuando estén todos.' : `Esperando que ${esc(d.hostName || 'el host')} reparta.`;
    else if (d.phase === 'wait') msg = 'Esperando jugadores con fichas…';
    else if (d.phase === 'result') msg = `Próxima mano en <span id="pknext">${Math.ceil((d.next || 0) / 1000)}</span> s`;
    else if (mine.st === 'fold') msg = 'Te retiraste de esta mano.';
    else if (mine.sitOut) msg = 'Estás sentado afuera: no recibís cartas.';
    else if (mine.stack === 0 && !mine.cards.length) msg = 'Sin fichas: recomprá para jugar.';
    else if (!mine.cards.length) msg = 'Entrás en la próxima mano.';
    else msg = turnName ? `Juega <b>${esc(turnName)}</b>…` : '…';
    key = ['wait', msg, btns.join('').length, mine.stack, mine.sitOut, mine.leaving, d.started, pk.cfg, d.phase === 'play', d.seats.filter((s) => s.stack > 0).length >= 2].join('|');
    html = `<div class="me pkmsg">${msg}</div><div class="btns pkbtns wrap">${btns.join('')}</div>`;
  }
  if (key !== pk.dockKey) { pk.dockKey = key; dock.innerHTML = html; if (o && o.kind) { pk.raise = o.min; pkRaiseSet(pk.raise); } }
}

// ---------- actualización general ----------
function pkUpdate() {
  const d = PK, prev = pk.prev, fresh = prev !== d, animate = fresh && !!prev && pkMotion();
  d.players = d.seats.filter((s) => s.cards.length).length;
  const mine = d.me >= 0 ? d.seats[d.me] : null;
  $('pkhdr').innerHTML = hdr(d.balance);
  $('pk').classList.toggle('pklb', !d.started || pk.cfg);
  const newHand = !!prev && d.handNo !== prev.handNo || (!!prev && prev.phase !== 'play' && d.phase === 'play');
  // showdown: se dan vuelta las cartas y recién después se marca al ganador (pk.hiAt); en retiros no hay revelado
  const entering = !!prev && fresh && d.phase === 'result' && prev.phase !== 'result';
  if (entering) pk.hiAt = animate ? performance.now() + (d.result && !d.result.byFold ? (prev.reveal ? 500 : PKT.reveal) : PKT.fold) : 0;
  else if (d.phase !== 'result') pk.hiAt = 0;
  const ready = d.phase !== 'result' || performance.now() >= pk.hiAt;
  const justRevealed = !!prev && fresh && d.reveal && !prev.reveal && d.handNo === prev.handNo;
  const showdown = d.phase === 'result' && !!d.result && !d.result.byFold && d.reveal && ready;
  const winners = new Set(d.result && !d.result.byFold ? d.result.winners.map((w) => w.uid) : []);
  const bestUnion = new Set();
  if (d.phase === 'result' && d.result && !d.result.byFold) for (const s of d.seats) if (winners.has(s.uid) && s.best) s.best.forEach((c) => bestUnion.add(c));
  const sweepMs = prev && prev.seats.some((s) => s.bet > 0) && d.seats.every((s) => !s.bet) ? PKT.sweep : 140;
  const ctx = { animate, newHand, ready, showdown, justRevealed, players: d.players, winners, bestUnion, sweepMs, prevBoard: prev && prev.handNo === d.handNo ? prev.board.length : 0 };
  const dense = d.seats.length >= 9;
  $('pkin').classList.toggle('dense', dense);
  pkAnchors();
  if (!pk.geo) pkGeo();
  pkSeats(ctx);
  pkBets(ctx);
  pkCenterUpdate(ctx);
  pkPanel(); pkLog(); pkDock();
  pkPuckPlace();
  if (fresh && prev) pkEffects(prev, d, mine, ctx);
  if (d.phase === 'result' && !ready && !pk.hiT) {
    pk.hiT = setTimeout(() => { pk.hiT = 0; if (PK && PK.phase === 'result' && PK.handNo === d.handNo && screen === 'poker' && $('pk')) { pkUpdate(); pkWinFx(PK); } }, Math.max(30, pk.hiAt - performance.now()));
  }
  if (d.phase === 'result' && ready && entering && !pk.hiT) pkWinFx(d);
  pk.prev = d;
}

function pkEffects(prev, d, mine) {
  const bets = (x) => x.seats.reduce((a, s) => a + s.bet, 0);
  if (bets(d) > bets(prev) && d.handNo === prev.handNo) Snd.chip();
  if (d.turn === d.me && d.me >= 0 && prev.turn !== d.me && d.phase === 'play') { Snd.bell(); Snd.vib([70, 40, 70]); }
}
// ganador: las fichas del bote viajan a su stack, resplandor, sonido (todo cuando ya se ven las cartas)
function pkWinFx(d) {
  if (pk.fxHand === d.handNo) return;
  pk.fxHand = d.handNo;
  if (!d.result || !pk.geo || !pkMotion()) { pkWinSound(d); return; }
  const t = pkPotPt(), r = $('pkin').getBoundingClientRect(), fx = $('pkfx');
  d.result.winners.forEach((w, n) => {
    const s = d.seats.find((x) => x.uid === w.uid), sc = s && pk.sc[s.uid]; if (!sc) return;
    const to = pkCenter(sc.av), k = Math.max(4, Math.min(9, 3 + Math.round(Math.log10(Math.max(10, w.amount / d.cfg.bb * 10)) * 2)));
    const parts = pkBreak(w.amount, 3, 1);
    for (let i = 0; i < k; i++) {
      const c = document.createElement('i');
      c.className = `chip flat v${parts[i % parts.length].v} fly`;
      const jx = (i % 3 - 1) * 6, jy = (i % 2) * 4; // sale algo desparramada del bote pero llega justo al centro del avatar (el keyframe ya centra la ficha)
      c.style.cssText = `left:${t.x - r.left + jx}px;top:${t.y - r.top + jy}px;--d:${Math.round(pkSz() * 0.5)}px;--dx:${to.x - t.x - jx}px;--dy:${to.y - t.y - jy}px;--dur:.75s;--delay:${(n * 0.15 + i * 0.07).toFixed(2)}s;--arc:${28 + (i % 3) * 8}px`;
      c.addEventListener('animationend', () => c.remove());
      fx.appendChild(c);
    }
    setTimeout(() => Snd.chip(), 250 + n * 150);
    setTimeout(() => { sc.st.classList.remove('bump'); pkReflow(sc.st); sc.st.classList.add('bump'); }, 800 + n * 150);
  });
  pkWinSound(d);
}
function pkWinSound(d) {
  const mine = d.me >= 0 ? d.seats[d.me] : null;
  if (!mine || !d.result) return;
  const w = d.result.winners.find((x) => x.uid === mine.uid);
  if (w) {
    const strong = /^(Full|Color|Póker|Escalera)/.test(w.desc || ''), big = w.amount >= d.cfg.bb * 20;
    (strong || big) ? Snd.bigwin() : Snd.win();
    Snd.vib(strong ? [60, 40, 60, 40, 160] : [50, 30, 90]);
    if (w.amount > mine.total) celebrate(strong ? 40 : big ? 24 : 12);
  } else if (mine.total > d.cfg.bb * 3 && mine.cards.length) Snd.lose();
}

// reloj: anillo del asiento en turno, cuenta atrás del dock y de la pausa entre manos
function pkLoop() {
  pk.raf = 0;
  if (screen !== 'poker' || !$('pk')) return;
  const d = PK;
  if (d && d.turn >= 0 && pk.deadline) {
    const left = Math.max(0, pk.deadline - performance.now()), p = Math.max(0, Math.min(1, left / pk.dur)), s = d.seats[d.turn], sc = s && pk.sc[s.uid];
    if (sc) {
      const v = Math.round(p * 500) / 5;
      if (sc.ringV !== v) { sc.ringV = v; sc.av.style.setProperty('--p', v.toFixed(1)); sc.av.classList.toggle('low', p < 0.25); }
    }
    const t = $('pktime'); if (t) t.textContent = Math.ceil(left / 1000) + ' s';
    const bar = $('pkbar'); if (bar) bar.style.width = (p * 100).toFixed(1) + '%';
    if (d.turn === d.me && left < 6000 && left > 0) { const sec = Math.ceil(left / 1000); if (sec !== pk.tickS) { pk.tickS = sec; Snd.tick(0.07); Snd.vib(15); } }
  }
  if (d && d.phase === 'result' && d.next != null && $('pknext')) $('pknext').textContent = Math.max(0, Math.ceil((d.next - (performance.now() - pk.lastMsg)) / 1000));
  // solo hay cuadros por segundo cuando corre un reloj (anillo del turno); en reposo apenas un chequeo cada 300 ms
  pk.raf = d && d.turn >= 0 && pk.deadline && !document.hidden ? requestAnimationFrame(pkLoop) : setTimeout(pkLoop, 300);
}

registerGame({
  k: 'poker', cls: 'poker', ic: '<span class="pk-ic"><i></i></span>', t: 'Póker', d: "Texas Hold'em · hasta 10 con bots · fichas reales", go: 'enterPoker()',
  screen: pkScreen, poll: pkPoll,
  manual: {
    ic: '♠️', t: "Póker Texas Hold'em", s: [
      { h: 'Objetivo', p: [
        "Ganar fichas armando la mejor mano de 5 cartas con tus 2 cartas privadas y las 5 comunitarias del centro, o quedarte solo en la mano porque todos los demás se retiran. Se juega No-Limit: podés apostar todo tu stack en cualquier momento.",
        'Mesa única de 2 a 10 jugadores (humanos y bots 🤖). Las fichas de la mesa son tu saldo: al sentarte elegís un buy-in y se descuenta del saldo; al levantarte, lo que tengas en la mesa vuelve al saldo.'] },
      { h: 'Cómo se juega una mano', p: [
        'Se reparten 2 cartas tapadas a cada jugador. El botón (D) rota un asiento por mano. A su izquierda van la ciega chica (CC) y la ciega grande (CG), apuestas obligatorias que arrancan el bote.',
        'Preflop: apuesta con las 2 cartas privadas; empieza el jugador a la izquierda de la ciega grande. Flop: se dan vuelta 3 cartas comunitarias y hay otra ronda de apuestas. Turn: una 4ª carta y otra ronda. River: la 5ª carta y la última ronda. Showdown: los que siguen muestran sus manos y gana la mejor.',
        'Después del flop empieza apostando el primer jugador activo a la izquierda del botón.',
        'Cabeza a cabeza (2 jugadores): el botón pone la ciega chica y actúa primero antes del flop; en las demás rondas actúa último.',
        'Si todos menos uno se retiran, ese jugador gana el bote sin mostrar sus cartas.'] },
      { h: 'Orden de las manos (de mayor a menor)', tbl: [
        ['Escalera de color', '5 cartas seguidas del mismo palo (la más alta, A-K-Q-J-10, es la escalera real)'],
        ['Póker', '4 cartas del mismo valor'],
        ['Full', 'Un trío y un par'],
        ['Color', '5 cartas del mismo palo'],
        ['Escalera', '5 cartas seguidas de distinto palo (el as vale arriba o abajo: A-2-3-4-5 es la más baja)'],
        ['Trío', '3 cartas del mismo valor'],
        ['Doble par', 'Dos pares distintos'],
        ['Par', '2 cartas del mismo valor'],
        ['Carta alta', 'Ninguna de las anteriores: vale la carta más alta']] },
      { h: 'Desempates', p: [
        'Si dos jugadores tienen la misma categoría gana la combinación más alta (por ejemplo un full de ases y reyes le gana a uno de reyes y ases) y después las cartas de desempate ("kickers"): con un par de reyes gana quien tenga mejor acompañante. Los palos no desempatan.',
        'Si la mejor mano es igual, el bote se reparte en partes iguales. Si queda una ficha de resto, va al primer jugador a la izquierda del botón entre los que empatan.',
        'Al terminar se dan vuelta las cartas, se muestra el nombre de la mano ganadora (ej.: "Full de ases y reyes"), se resaltan las 5 cartas que la forman (el resto se atenúa) y las fichas del bote viajan al stack del ganador.'] },
      { h: 'Acciones y reglas de apuesta', p: [
        'Solo podés actuar en tu turno. Podés retirarte, pasar (si nadie apostó), igualar, apostar (si nadie apostó) o subir (si ya hay una apuesta). Con "Todo" (all-in) ponés todo tu stack.',
        'Apuesta mínima: la ciega grande. Subida mínima: tiene que ser al menos tan grande como la última subida de la ronda (si apostaron 40 sobre 20, la próxima es a 60 como mínimo). Si no te alcanzan las fichas para la mínima, podés ir all-in por lo que tengas.',
        'Un all-in por menos de una subida completa no reabre las apuestas: quien ya había actuado solo puede igualar o retirarse (el que todavía no actuó sí puede subir).',
        'Si apostás más de lo que pudieron igualar los demás (porque se quedaron all-in con menos), al cerrarse la ronda el sobrante te vuelve.',
        'Ciegas por mesa (las fija el host en el lobby): 5/10, 10/20, 25/50 o 50/100. Una vez que empieza la mesa quedan fijas.'] },
      { h: 'Botes laterales', p: [
        'Cuando alguien va all-in con menos fichas que los demás, se arma un bote principal con lo que cada uno pudo igualar y un bote lateral con el resto entre los que siguen. Solo ganan cada bote los jugadores que pusieron fichas en él y no se retiraron.',
        'Ejemplo: A va all-in con 400, B con 800 y C con 1.500. El principal (1.200) lo disputan los tres; el lateral (800) solo B y C; los 700 de C que nadie igualó le vuelven. Si A tiene la mejor mano cobra solo el principal; el lateral va para el mejor entre B y C.',
        'Los botes se ven en el centro de la mesa, cada uno con sus fichas; los laterales muestran quiénes pueden ganarlos.'] },
      { h: 'Fichas, buy-in y recompra', p: [
        'Buy-in: entre 20 y 100 ciegas grandes (con 10/20: de 400 a 2.000). Se descuenta del saldo al sentarte. Necesitás saldo suficiente.',
        'Al levantarte se te devuelve tu stack. Si estás jugando una mano, te levantás al terminarla (podés cancelarlo con "Quedarme"); si ya te retiraste de la mano, se te devuelve en el momento.',
        'Si te quedás sin fichas seguís sentado sin jugar hasta que recompres (mínimo 20 ciegas grandes). Mientras tengas menos del máximo (100 ciegas grandes) también podés sumar fichas entre manos.',
        'Si salís al inicio sin levantarte seguís sentado y tus fichas quedan en la mesa: volvé a entrar y tocá "Levantarme" para cobrarlas.',
        'La plata de la mesa nunca se crea ni se destruye: lo que uno gana, otro lo pierde. Los bots son "la casa": juegan con fichas propias y no tocan el saldo de nadie.'] },
      { h: 'Bots', p: [
        'El host puede agregar o sacar bots (hasta completar 10 jugadores en total) en el lobby y entre manos. Los bots calculan sus chances según su mano y el tablero, apuestan, suben y se retiran con criterio, y tienen "personalidad" distinta (más agresivos o más prudentes).'] },
      { h: 'Voces', p: [
        'La mesa cuenta lo que pasa con frases cortas: quién se retira, pasa, iguala, apuesta o va con todo, cada calle (flop, turn, river) y quién gana con qué mano. Nunca dice cartas tapadas.',
        'Se bajan o se apagan desde el botón 🔊 de arriba (deslizador "Voces"), sin afectar los demás sonidos.'] },
      { h: 'Tiempos', p: [
        'Cada jugada tiene 30 segundos (la barra gira alrededor de tu avatar). Si se vence, pasás si se puede y, si no, te retirás.',
        'Con 2 vencimientos seguidos quedás "sentado afuera": no recibís cartas hasta que toques "Volver a jugar". Si seguís sentado afuera y desconectado más de 10 minutos, al terminar la mano se te devuelven las fichas al saldo y te sacan de la mesa.',
        'Entre mano y mano hay una pausa de 5 segundos con la mano a la vista; la siguiente arranca sola mientras haya 2 o más jugadores con fichas.'] },
      { h: 'Se puede', ok: [
        'Mirar la mesa sin sentarte y sentarte cuando quieras (si hay lugar y saldo).',
        'Subir con el deslizador, con los botones − / ＋ o con las fichas de atajo: Mín, ½ bote, ¾, Bote y Todo (debajo de cada una se ve el monto).',
        'Tocar tus cartas en la mesa para levantarlas y verlas más grandes (tocá de nuevo para bajarlas).',
        'Ir all-in con cualquier cantidad de fichas, aunque no llegues a la apuesta mínima.',
        'Recomprar fichas entre manos hasta el máximo de la mesa.',
        'Sentarte afuera y volver cuando quieras.',
        'Levantarte y recuperar tus fichas en tu saldo.',
        'Ganar el bote sin mostrar tus cartas si todos se retiran.'] },
      { h: 'No se puede', no: [
        'Jugar fuera de tu turno, ni retirarte antes de que te toque.',
        'Subir menos que la mínima, ni apostar más fichas de las que tenés.',
        'Volver a subir después de un all-in corto que no reabre las apuestas.',
        'Recomprar ni sumar fichas en plena mano.',
        'Sentarte con un buy-in menor al mínimo o mayor al máximo, ni sin saldo suficiente.',
        'Cambiar las ciegas una vez que empezó la mesa, ni agregar o sacar bots en medio de una mano; solo el host puede hacerlo y empezar la partida.',
        'Ver las cartas de los demás: solo se muestran en el showdown (y las de quienes se retiraron nunca).',
        'Esconder tu mano en el showdown: los que llegan al final muestran todas las cartas.',
        'Sentarte con la mesa llena (10 jugadores contando bots).'] },
    ] },
});
