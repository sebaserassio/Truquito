// Pantalla de Chinchón. El DOM de la partida se arma una vez (chBuild); cada mensaje del server solo actualiza partes.
// Las cartas vienen de la baraja compartida (games/_deck-es.js, DeckES). Prefijo `ch` en todas las globales.
let CH = null;
const chv = { sel: null, drag: null, deadline: 0, lastMsg: 0, mode: '', seatSig: '', handKey: '', dockKey: '', infoKey: '', ovKey: '', ovAt: 0, panel: false, confirm: 0, tickS: -1, timer: 0, handNo: 0, dealAnim: false, pendingHand: false, busy: false };
const CH_FIG = { 10: 'S', 11: 'C', 12: 'R' };
const CH_ORD = { 1: 0, 2: 1, 3: 2, 4: 3, 5: 4, 6: 5, 7: 6, 10: 7, 11: 8, 12: 9 };
const CH_SUITS = ['espada', 'basto', 'oro', 'copa'];
const chCall = (a, extra = {}) => api('/g/chinchon/act', { a, ...extra });
const chLabel = (c) => `${c.n} de ${c.s}`;
const chSort = (a, b) => CH_SUITS.indexOf(a.s) - CH_SUITS.indexOf(b.s) || CH_ORD[a.n] - CH_ORD[b.n];
const chSortNum = (a, b) => CH_ORD[a.n] - CH_ORD[b.n] || CH_SUITS.indexOf(a.s) - CH_SUITS.indexOf(b.s);
const chSortBy = () => (localStorage.getItem('chsort') === 'num' ? chSortNum : chSort);
function chToggleSort() { localStorage.setItem('chsort', localStorage.getItem('chsort') === 'num' ? 'suit' : 'num'); Snd.click(); chv.handKey = chv.infoKey = ''; chInfo(); chHand(); }
const chPts = (c) => (c.n >= 10 ? 10 : c.n);

const chCard = (c, cls = '', attrs = '') => DeckES.card(c, 'ch-c ' + cls, attrs);
const chBack = (cls = '') => DeckES.back('ch-back ' + cls);

function enterChinchon() {
  CH = null; joinTried = false;
  Object.assign(chv, { sel: null, drag: null, mode: '', seatSig: '', handKey: '', dockKey: '', infoKey: '', ovKey: '', ovAt: 0, panel: false, confirm: 0, handNo: 0, busy: false });
  Voice.reset('chinchon');
  screen = 'chinchon'; render();
  openStream('chinchon', '/g/chinchon/events?id=' + id, chApply);
  clearInterval(chv.timer); chv.timer = setInterval(chTick, 250);
}

function chApply(d) {
  chv.lastMsg = performance.now();
  const prev = CH; CH = d;
  Voice.feed('chinchon', d.say);
  chv.deadline = d.left != null ? performance.now() + d.left : 0;
  if (!d.joined && d.phase === 'lobby' && !joinTried) { joinTried = true; chCall('join'); }
  if (prev && d.joined) chSounds(prev, d);
  chv.prev = prev;
  render();
}
const chPoll = async () => {
  if (performance.now() - chv.lastMsg < 2500) return;
  const r = await fetch('/g/chinchon/state?id=' + id, { cache: 'no-store' });
  const d = await r.json();
  if (!CH || JSON.stringify(d.last) !== JSON.stringify(CH.last) || d.phase !== CH.phase || d.turn !== CH.turn || d.deck !== CH.deck || d.handNo !== CH.handNo) chApply(d);
  else { CH = d; Voice.feed('chinchon', d.say); chv.deadline = d.left != null ? performance.now() + d.left : 0; }
  chv.lastMsg = 0;
};

function chSounds(prev, d) {
  if (d.phase === 'play' && d.turn === d.you && (prev.turn !== d.you || prev.phase !== 'play')) { Snd.tone(988, 0.12, 'triangle', 0.07); Snd.vib(40); }
  if (d.phase === 'play' && prev.phase === 'play' && d.last && prev.last && d.last.seq !== prev.last.seq && d.last.a === 'close') Snd.bell();
  if ((d.phase === 'reveal' || d.phase === 'over') && prev.phase === 'play' && d.result) {
    const rows = d.result.rows, mine = rows.find((r) => r.i === d.you);
    const low = Math.min(...rows.map((r) => r.delta));
    if (d.phase === 'over' && d.final) {
      if (d.final.idx.includes(d.you)) { Snd.bigwin(); Snd.vib([60, 40, 60, 40, 160]); celebrate(d.final.payout ? 40 : 24); } else Snd.lose();
    } else if (mine && mine.delta === low) { Snd.win(); Snd.vib([50, 30, 90]); } else Snd.lose();
  }
}

// ---------- pantallas ----------
const chScreen = (app) => {
  if (!CH) return (app.innerHTML = '<div class="lobby">Conectando…</div>');
  const mode = CH.phase === 'lobby' || !CH.joined ? 'lobby' : 'game';
  if (mode === 'lobby') { chv.mode = 'lobby'; chv.ovKey = ''; return chLobby(app); }
  if (chv.mode !== 'game' || !$('chhand')) chBuild(app);
  chUpdate();
};

async function chLeave() { const j = await chCall('leave'); if (j) { clearInterval(chv.timer); home(); } }

function chLobby(app) {
  let a = '', b = '';
  if (!CH.joined) b = CH.phase !== 'lobby' ? `<div class="box idle">Hay una partida en curso. Esperá a que termine.</div><button class="sec" onclick="clearInterval(chv.timer);home()">Inicio</button>` : `<div class="idle">Entrando…</div>`;
  else {
    const humans = CH.players.length, total = humans + CH.bots;
    a = `<div class="box"><b>En la mesa (${total}/4)</b><br>${CH.players.map((p, i) => `${esc(p.name)}${i === CH.you ? ' (vos)' : ''}${p.online ? '' : ' 💤'}`).join('<br>')}${CH.bots ? '<br>' + Array.from({ length: CH.bots }, () => '🤖 Bot').join('<br>') : ''}</div>
      <div class="box" style="text-align:center;font-size:13px">Armá escaleras y tercias con tus 7 cartas y cerrá cuando lo suelto sume ${CH.closeMax} o menos.<br>Quien pasa de ${CH.limit} puntos queda eliminado: gana el último.</div>`;
    if (CH.host) {
      const bets = [0, 10, 50, 100, 500, 1000]; if (!bets.includes(CH.bet)) bets.push(CH.bet);
      b = `<select onchange="chCall('bots',{n:+this.value})">${Array.from({ length: CH.maxBots + 1 }, (_, n) => `<option value="${n}" ${n === CH.bots ? 'selected' : ''}>${n ? `${n} bot${n > 1 ? 's' : ''}` : 'Sin bots'}</option>`).join('')}</select>
        <select onchange="chCall('bet',{amount:+this.value})">${bets.map((x) => `<option value="${x}" ${x === CH.bet ? 'selected' : ''}>${x ? `Apuesta: 🪙 ${fmt(x)} c/u (gana el último en pie)` : 'Sin apuesta'}</option>`).join('')}</select>
        <button onclick="chCall('start')" ${total >= 2 ? '' : 'disabled'}>${total >= 2 ? 'Empezar' : 'Sumá un jugador o un bot'}</button>`;
    } else b = `<div class="box idle">${CH.bet ? `Apuesta: 🪙 ${fmt(CH.bet)} c/u<br>` : ''}Esperando que el host empiece…</div>`;
    b += `<button class="sec" onclick="chLeave()">Salir</button>`;
  }
  app.innerHTML = hdr(CH.balance) + `<div class="lobby">${ttl('🎴', 'Chinchón')}<div class="lsplit"><div class="la">${a}</div><div class="lb">${b}</div></div></div>`;
}

function chBuild(app) {
  chv.mode = 'game'; chv.seatSig = chv.handKey = chv.dockKey = chv.infoKey = chv.ovKey = ''; chv.handNo = 0;
  app.innerHTML = `<div id="ch" class="split chn"><div id="chhdr" style="order:-1;grid-column:1/-1"></div>
    <div class="sa">
      <div class="felt chn-table o1">
        <div class="ch-seats" id="chseats"></div>
        <div class="ch-piles">
          <div class="ch-pile" id="chdeck" onclick="chPile('deck')"><div class="stk" id="chstk"></div><small id="chdn"></small></div>
          <div class="ch-pile" id="chdisc" onclick="chPile('discard')"><div class="topc" id="chtop"></div><small>Descarte</small></div>
        </div>
        <div class="ch-msg" id="chmsg"></div>
      </div>
    </div>
    <div class="sb">
      <div class="ch-info o3" id="chinfo"></div>
      <div class="ch-hand o4" id="chhand"></div>
      <div class="dock" id="chdock"></div>
    </div>
    <div id="chfx"></div><div id="chover"></div></div>`;
  chBindHand($('chhand'));
  if (!chv.ro && window.ResizeObserver) { chv.ro = new ResizeObserver(() => chFit()); }
  if (chv.ro) { chv.ro.disconnect(); chv.ro.observe($('chhand')); }
}
window.addEventListener('resize', () => { if (screen === 'chinchon') chFit(); });

// ---------- actualización incremental ----------
const chRM = () => document.hidden || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
const chRect = (el) => (el ? el.getBoundingClientRect() : null);
function chUpdate() {
  const prev = chv.prev; chv.prev = null;
  const L = CH.last, newEv = prev && L && (!prev.last || L.seq !== prev.last.seq) && prev.phase !== 'lobby' ? L : null;
  // rectángulos "de antes" (antes de tocar el DOM)
  const deckR = chRect($('chstk')), discR = chRect($('chtop')), prevTop = prev && prev.top;
  let srcR = null;
  if (newEv && newEv.a === 'discard' && newEv.who === CH.you) { srcR = chRect(document.querySelector(`#chhand [data-id="${newEv.card.id}"]`)) || chRect($('chhand')); }
  if (prev && prev.handNo !== CH.handNo) chv.dealAnim = true;
  $('chhdr').innerHTML = hdr(CH.balance);
  chSeats(); chPiles(); chInfo(); chHand(); chDock(); chMsg();
  if (newEv) chAnimate(newEv, prev, deckR, discR, srcR, prevTop);
  chOverlay();
  if ((CH.phase === 'reveal' || CH.phase === 'over') && prev && prev.phase === 'play') { chv.ovAt = performance.now() + (chRM() ? 0 : 900); if (!chRM() && CH.result) chStamp(!!CH.result.chin, CH.players[CH.result.closer].name); setTimeout(chOverlay, 950); }
  if (CH.phase === 'play') chv.ovAt = 0;
  requestAnimationFrame(chFit);
}

function chSeats() {
  const sig = JSON.stringify([CH.players, CH.turn, CH.phase === 'play', CH.limit]);
  if (sig === chv.seatSig) return; chv.seatSig = sig;
  const others = CH.players.map((p, i) => ({ p, i })).filter((x) => x.i !== CH.you);
  $('chseats').innerHTML = others.map(({ p, i }) => {
    const backs = Array.from({ length: Math.min(p.n, 8) }, () => DeckES.back('mb', 'style="--cw:13px"')).join('');
    return `<div class="ch-seat ${CH.turn === i ? 'turn' : ''} ${p.out ? 'out' : ''}" data-i="${i}"><div class="av">${p.bot ? '🤖' : esc(p.name.slice(0, 1).toUpperCase())}</div>
      <div class="sn"><div class="nm">${esc(p.name)}${p.dealer ? ' <i class="dl" title="Reparte">M</i>' : ''}${!p.bot && !p.online ? ' 💤' : ''}</div>
      <div class="pt ${p.score < 0 ? 'neg' : p.score > 70 ? 'hot' : ''}">${p.out ? 'FUERA' : p.score}<small>/${CH.limit}</small></div></div>
      <div class="bk">${p.out ? '' : backs}</div></div>`;
  }).join('');
}

function chPiles() {
  const stk = $('chstk'), n = CH.deck;
  const layers = Math.min(5, Math.max(0, Math.ceil(n / 6)));
  const key = 'd' + layers;
  if (stk.dataset.k !== key) { stk.dataset.k = key; stk.innerHTML = layers ? Array.from({ length: layers }, (_, i) => DeckES.back('ch-back', `style="--k:${i}"`)).join('') : '<i class="ch-empty"></i>'; }
  $('chdn').textContent = `Mazo · ${n}`;
  const top = $('chtop');
  if (!top.classList.contains('hid') && top.dataset.id !== (CH.top ? CH.top.id : '')) {
    top.dataset.id = CH.top ? CH.top.id : '';
    top.innerHTML = CH.top ? chCard(CH.top, 'pile') : '<i class="ch-empty"></i>';
  }
  const mine = CH.phase === 'play' && CH.turn === CH.you && !CH.drawn;
  $('chdeck').classList.toggle('go', mine && CH.deck > 0);
  $('chdisc').classList.toggle('go', mine && !!CH.top);
}

function chInfo() {
  const mineTurn = CH.phase === 'play' && CH.turn === CH.you;
  const me = CH.players[CH.you];
  const who = CH.phase === 'play' ? (mineTurn ? (CH.drawn ? '🎴 Soltá una carta o cerrá' : '🎴 Tu turno: robá una carta') : `Juega ${esc(CH.players[CH.turn].name)}…`) : CH.phase === 'reveal' ? 'Mano terminada' : 'Fin de la partida';
  const loose = CH.hand ? CH.loose : null;
  const key = [who, loose, me.score, CH.handNo, mineTurn, localStorage.getItem('chsort')].join('|');
  if (key === chv.infoKey) return; chv.infoKey = key;
  $('chinfo').innerHTML = `<div class="ch-turn ${mineTurn ? 'mine' : ''}"><span>${who}</span><b id="chtime"></b></div><div class="bar"><i id="chbar"></i></div>
    <div class="ch-pills"><span class="pp">Mano ${CH.handNo}</span><span class="pp">Vos <b>${me.score}</b>/${CH.limit}</span>${loose != null ? `<span class="pp ${loose <= CH.closeMax ? 'ok' : ''}">${CH.drawn && mineTurn ? 'Si soltás' : 'Sueltas'}: <b>${loose}</b></span>` : ''}<button class="sec sm" onclick="chToggleSort()" title="Ordenar las sueltas" aria-label="Ordenar las sueltas">↕<span class="tx"> ${localStorage.getItem('chsort') === 'num' ? 'Núm.' : 'Palo'}</span></button><button class="sec sm" onclick="chShowTable()" title="Puntajes" aria-label="Puntajes">📊<span class="tx"> Puntajes</span></button></div>`;
}
function chMsg() {
  const t = CH.log.length ? CH.log[CH.log.length - 1] : '';
  const el = $('chmsg'); if (el.textContent !== t) el.textContent = t;
}

// ---------- mano ----------
function chHandGroups() {
  const byId = new Map(CH.hand.map((c) => [c.id, c])), used = new Set(), gs = [];
  for (const m of CH.melds) { gs.push({ t: m.t, cs: m.ids.map((i) => byId.get(i)) }); m.ids.forEach((i) => used.add(i)); }
  gs.sort((x, y) => (x.t === y.t ? chSort(x.cs[0], y.cs[0]) : x.t === 'run' ? -1 : 1));
  const loose = CH.hand.filter((c) => !used.has(c.id)).sort(chSortBy());
  if (loose.length) gs.push({ t: 'loose', cs: loose });
  return gs;
}
function chCan() { return !!CH && CH.phase === 'play' && CH.turn === CH.you && CH.drawn; }
function chHand() {
  const el = $('chhand');
  if (!CH.hand) { if (chv.handKey !== 'x') { chv.handKey = 'x'; el.innerHTML = ''; } return; }
  if (chv.sel && (!chCan() || !CH.hand.some((c) => c.id === chv.sel) || (CH.disc && !CH.disc[chv.sel]))) chv.sel = null;
  const gs = chHandGroups();
  const key = JSON.stringify([gs.map((g) => [g.t, g.cs.map((c) => c.id)]), localStorage.getItem('chsort'), chv.sel, CH.drawn && CH.turn === CH.you, CH.disc ? Object.entries(CH.disc).map(([k, o]) => k + (o ? (o.close ? o.p : 'x') : 'L')) : 0, CH.sug]);
  if (key === chv.handKey) return;
  if (chv.drag) { chv.pendingHand = true; return; }
  chv.handKey = key;
  const NAME = { run: 'Escalera', set: 'Tercia', loose: 'Sueltas' };
  let i = 0;
  el.innerHTML = gs.map((g) => `<div class="ch-grp ${g.t}"><i class="gl">${g.t === 'set' && g.cs.length === 4 ? 'Cuarteta' : NAME[g.t]}</i>${g.cs.map((c) => {
    const o = CH.disc && CH.disc[c.id];
    const bd = o && o.close ? `<u class="bd ${o.all ? 'all' : ''}">${o.all ? '−10' : o.p}</u>` : '';
    const cls = [chv.sel === c.id ? 'sel' : '', CH.sug === c.id && chCan() ? 'sug' : '', CH.disc && o === null ? 'lock' : '', chv.dealAnim ? 'deal' : ''].join(' ');
    return chCard(c, cls, `style="--i:${i++}"`).replace('</div>', bd + '</div>');
  }).join('')}</div>`).join('');
  chv.dealAnim = false;
  chFit();
}
function chFit() {
  const hd = $('chhand'); if (!hd || !CH || !CH.hand) return;
  const ng = hd.querySelectorAll('.ch-grp').length, n = CH.hand.length; if (!ng) return;
  const cs = getComputedStyle(hd), avail = hd.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const E = 14, GAP = 6;
  const land = window.innerWidth > window.innerHeight;
  const cwMax = Math.max(40, Math.min(innerWidth >= 700 && !land ? 120 : 94, land ? (window.innerHeight - 270) / 1.5 : (window.innerHeight * (window.innerHeight <= 700 ? 0.185 : 0.205)) / 1.5));
  let cw = 34, st = 14;
  for (let w = Math.floor(cwMax); w >= 34; w--) {
    const step = n > ng ? (avail - ng * E - (ng - 1) * GAP - ng * w) / (n - ng) : Infinity;
    if (n === ng ? ng * (w + E) + (ng - 1) * GAP <= avail : step >= w * 0.46) { cw = w; st = Math.min(step, w + 3); break; }
  }
  if (!isFinite(st)) st = cw + 3;
  hd.style.setProperty('--cw', cw + 'px'); hd.style.setProperty('--st', st + 'px');
}

// toque = elegir; arrastrar al descarte = descartar
function chBindHand(hd) {
  hd.onpointerdown = (e) => {
    const el = e.target.closest('.ch-c'); if (!el) return;
    chv.drag = { el, id: el.dataset.id, x: e.clientX, y: e.clientY, moved: false, pid: e.pointerId };
    try { el.setPointerCapture(e.pointerId); } catch (x) { /* sin captura */ }
  };
  hd.onpointermove = (e) => {
    const d = chv.drag; if (!d || d.pid !== e.pointerId) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) > 14 && chCan()) { d.moved = true; d.el.classList.add('drag'); }
    if (d.moved) { d.el.style.transform = `translate(${dx}px,${dy}px) scale(1.12) rotate(${Math.max(-12, Math.min(12, dx / 14))}deg)`; $('chdisc').classList.toggle('drop', chOverDisc(e)); }
  };
  const end = (e, cancel) => {
    const d = chv.drag; if (!d || d.pid !== e.pointerId) return;
    chv.drag = null; $('chdisc').classList.remove('drop');
    const snap = () => { d.el.classList.remove('drag'); d.el.style.transform = ''; if (chv.pendingHand) { chv.pendingHand = false; chHand(); } };
    if (cancel) return snap();
    if (!d.moved) { snap(); return chTap(d.id); }
    if (chOverDisc(e)) { chDiscard(d.id, d.el); chv.pendingHand = false; } else snap();
  };
  hd.onpointerup = (e) => end(e, false);
  hd.onpointercancel = (e) => end(e, true);
}
function chOverDisc(e) {
  const r = $('chdisc').getBoundingClientRect(), m = 22;
  return e.clientX > r.left - m && e.clientX < r.right + m && e.clientY > r.top - m && e.clientY < r.bottom + m;
}
function chTap(cid) {
  if (!CH || CH.phase !== 'play' || CH.turn !== CH.you) return;
  if (!CH.drawn) { Snd.click(); return toast('Primero robá del mazo o tomá el descarte'); }
  if (CH.disc && CH.disc[cid] === null) return toast('Esa la acabás de tomar: no se puede soltar');
  chv.sel = chv.sel === cid ? null : cid; chv.confirm = 0; Snd.click();
  chHand(); chDock(); chInfo();
}
async function chPile(from) {
  if (!CH || CH.phase !== 'play') return;
  if (CH.turn !== CH.you) return toast(`Juega ${CH.players[CH.turn].name}`);
  if (CH.drawn) return toast('Ya robaste: soltá una carta (arrastrala al descarte) o cerrá');
  Snd.card(); await chCall('draw', { from });
}
async function chDiscard(cid, el) {
  chv.sel = null; chv.confirm = 0;
  const j = await chCall('discard', { card: cid });
  if (!j && el) { el.classList.remove('drag'); el.style.transform = ''; }
  if (!j) { chv.handKey = ''; chHand(); chDock(); }
}
async function chClose() {
  const cid = chv.sel; if (!cid || !CH.disc || !CH.disc[cid] || !CH.disc[cid].close) return;
  if (performance.now() > chv.confirm) { chv.confirm = performance.now() + 2600; chDock(); setTimeout(chDock, 2650); return Snd.click(); }
  chv.confirm = 0; chv.sel = null;
  const j = await chCall('close', { card: cid });
  if (!j) { chv.handKey = ''; chHand(); chDock(); }
}

// ---------- dock ----------
function chDock() {
  const el = $('chdock');
  const mineTurn = CH.phase === 'play' && CH.turn === CH.you;
  const o = chv.sel && CH.disc ? CH.disc[chv.sel] : null;
  const armed = chv.confirm > performance.now();
  const key = [CH.phase, CH.turn, CH.drawn, chv.sel, armed, CH.top && CH.top.id, CH.deck, o && o.p, CH.sug].join('|');
  if (key === chv.dockKey) return; chv.dockKey = key;
  let h = '';
  if (CH.phase !== 'play') h = `<div class="me">${CH.phase === 'reveal' ? 'Mirá las manos…' : 'Partida terminada'}</div>`;
  else if (!mineTurn) h = `<div class="me">Juega <b>${esc(CH.players[CH.turn].name)}</b>${CH.players[CH.turn].bot ? ' 🤖' : ''}. Mientras esperás, ordená tus combinaciones.</div>`;
  else if (!CH.drawn) h = `<div class="me turn">Tu turno</div><div class="btns"><button onclick="chPile('deck')" ${CH.deck || CH.pile > 1 ? '' : 'disabled'}>🂠 Robar del mazo</button><button class="sec" onclick="chPile('discard')" ${CH.top ? '' : 'disabled'}>Tomar ${CH.top ? chLabel(CH.top) : 'el descarte'}</button></div>`;
  else {
    const canClose = !!(o && o.close);
    const any = CH.disc && Object.values(CH.disc).some((x) => x && x.close);
    const hint = chv.sel ? (canClose ? `Cerrando sumás ${o.all ? '−10' : o.p}` : `Cerrar no se puede: te quedarían ${o.p} sueltos`) : any ? '✂ ¡Podés cerrar! Elegí qué carta soltás' : 'Tocá una carta para soltarla, o arrastrala al descarte';
    h = `<div class="me ${any ? 'turn' : ''}">${hint}</div><div class="btns"><button onclick="chDiscard('${chv.sel}')" ${chv.sel ? '' : 'disabled'}>Descartar${chv.sel ? ' ' + chLabelShort(chv.sel) : ''}</button><button class="${armed ? 'no' : 'ok'}" onclick="chClose()" ${canClose ? '' : 'disabled'}>${armed ? '¿Seguro? Tocá de nuevo' : `Cerrar${canClose ? ` · ${o.all ? '−10' : '+' + o.p}` : ''}`}</button></div>`;
  }
  el.innerHTML = h;
}
const chLabelShort = (cid) => { const c = CH.hand.find((x) => x.id === cid); return c ? `${c.n}${{ espada: '⚔', basto: '🌿', oro: '🪙', copa: '🍷' }[c.s]}` : ''; };

// ---------- animaciones ----------
function chFly(html, from, to, ms, done, lift = 26) {
  const fx = $('chfx'); if (!fx || !from || !to) return done && done();
  const el = document.createElement('div'); el.className = 'ch-fly';
  el.style.cssText = `left:${from.left}px;top:${from.top}px;width:${from.width}px;height:${from.height}px;--cw:${from.width}px;--pw:${from.width}px`;
  el.innerHTML = html; fx.appendChild(el);
  const fl = el.querySelector('.ecf'); // carta de dos caras: sale boca abajo y se da vuelta en el aire
  if (fl) { const fa = fl.animate([{ transform: 'perspective(500px) rotateY(0deg)' }, { transform: 'perspective(500px) rotateY(180deg)' }], { duration: ms * .6, delay: ms * .2, easing: 'ease-in-out', fill: 'forwards' }); fa.onfinish = () => fl.classList.add('up'); }
  const dx = to.left - from.left, dy = to.top - from.top, sx = to.width / from.width, sy = to.height / from.height;
  let fin = false; const end = () => { if (fin) return; fin = true; el.remove(); if (done) done(); };
  try {
    el.animate([{ transform: 'translate(0,0) scale(1,1)' }, { transform: `translate(${dx / 2}px,${dy / 2 - lift}px) scale(${(1 + sx) / 2},${(1 + sy) / 2}) rotate(${dx > 0 ? 6 : -6}deg)`, offset: 0.5 }, { transform: `translate(${dx}px,${dy}px) scale(${sx},${sy})` }], { duration: ms, easing: 'cubic-bezier(.3,.7,.3,1)' }).onfinish = end;
  } catch (e) { end(); }
  setTimeout(end, ms + 400);
}
function chAnimate(ev, prev, deckR, discR, srcR, prevTop) {
  const seat = (i) => { // el avatar (en pantallas angostas se oculta: se usa el centro del asiento)
    const s = document.querySelector(`.ch-seat[data-i="${i}"]`), a = s && s.querySelector('.av'); if (!s) return null;
    if (a && a.offsetWidth) return a;
    return { classList: { add() {}, remove() {} }, getBoundingClientRect: () => { const r = s.getBoundingClientRect(); return { left: r.left + r.width / 2 - 14, top: r.top + r.height / 2 - 20, width: 28, height: 40 }; } };
  };
  const me = ev.who === CH.you;
  const faceBack = chBack('fly');
  if (ev.a === 'draw' || ev.a === 'take') {
    let html, from, c = null;
    if (me) { const old = new Set((prev.hand || []).map((x) => x.id)); c = (CH.hand || []).find((x) => !old.has(x.id)); }
    if (ev.a === 'draw') { from = deckR; html = me && c ? DeckES.flip(c) : faceBack; } else { from = discR; html = chCard(ev.card); }
    const target = me && c ? document.querySelector(`#chhand [data-id="${c.id}"]`) : seat(ev.who);
    if (!from || !target) return;
    if (me) target.classList.add('hid');
    Snd.card();
    chFly(html, from, chRect(target), 460, () => target.classList.remove('hid'));
  } else if (ev.a === 'discard') {
    const from = me ? srcR : chRect(seat(ev.who)); const top = $('chtop');
    if (!from) return;
    top.classList.add('hid');
    Snd.card();
    chFly(chCard(ev.card), from, chRect(top), 420, () => { top.classList.remove('hid'); chPiles(); const pc = top; pc.classList.remove('thud'); void pc.offsetWidth; pc.classList.add('thud'); Snd.tone(180, .08, 'sine', .08, 0, 120); }, 18);
  } else if (ev.a === 'close') {
    const from = me ? chRect($('chhand')) : chRect(seat(ev.who));
    if (from) chFly(faceBack, { left: from.left + from.width / 2 - 20, top: from.top, width: 40, height: 58 }, chRect($('chtop')), 520, null, 40);
  }
}
function chStamp(chin, name) {
  const fx = $('chfx'); if (!fx) return;
  const s = document.createElement('div'); s.className = 'ch-stamp' + (chin ? ' chin' : '');
  s.innerHTML = `<b>${chin ? '¡CHINCHÓN!' : '¡CORTE!'}</b><small>${esc(name)}</small>`;
  const fl = document.createElement('div'); fl.className = 'ch-flash'; fx.appendChild(fl); fx.appendChild(s);
  Snd.tone(110, .35, 'sine', .25, 0, 50); Snd.noise(.14, .2, 500, 0, 1);
  setTimeout(() => { s.remove(); fl.remove(); }, 1350);
}

// ---------- reloj ----------
function chTick() {
  if (screen !== 'chinchon') return clearInterval(chv.timer);
  if (!CH || chv.mode !== 'game') return;
  const t = $('chtime'), bar = $('chbar');
  const left = chv.deadline ? Math.max(0, chv.deadline - performance.now()) : 0, s = Math.ceil(left / 1000);
  if (t) t.textContent = CH.phase === 'play' && CH.durMs && CH.left != null ? `${s} s` : '';
  if (bar) bar.style.width = CH.phase === 'play' && CH.durMs && chv.deadline ? (left / CH.durMs) * 100 + '%' : '0';
  if (CH.phase === 'play' && CH.turn === CH.you && s <= 5 && s > 0 && s !== chv.tickS) { chv.tickS = s; Snd.tick(0.07); Snd.vib(15); }
  const cd = $('chcd'); if (cd && CH.phase === 'reveal') cd.textContent = s ? ` (${s})` : '';
  if (chv.confirm && performance.now() > chv.confirm) { chv.confirm = 0; chDock(); }
}

// ---------- resultado de la mano / puntajes ----------
function chShowTable() { chv.panel = true; chv.ovKey = ''; chOverlay(); Snd.click(); }
function chHideTable() { chv.panel = false; chv.ovKey = ''; chOverlay(); }
function chMini(c, cls = '') { return DeckES.card(c, 'ch-c mini sm ' + cls); }
function chScoreTable() {
  const ps = CH.players;
  return `<table class="ch-tbl"><thead><tr><th>#</th>${ps.map((p) => `<th class="${p.out ? 'out' : ''}">${p.bot ? '🤖 ' : ''}${esc(p.name)}</th>`).join('')}</tr></thead><tbody>
    ${CH.hands.map((h) => `<tr><td>${h.n}</td>${h.d.map((x, i) => `<td class="${x === null ? 'nil' : x < 0 ? 'neg' : ''} ${h.closer === i ? 'cl' : ''}">${x === null ? '—' : h.chin && h.closer === i ? 'Chinchón' : x}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${ps.length + 1}" class="nil">Todavía no se cerró ninguna mano</td></tr>`}
    </tbody><tfoot><tr><td>Total</td>${ps.map((p) => `<td class="${p.out ? 'out' : ''}">${p.out ? 'FUERA ' : ''}${p.score}</td>`).join('')}</tr></tfoot></table>`;
}
function chOverlay() {
  const ov = $('chover'); if (!ov) return;
  const show = chv.panel || ((CH.phase === 'reveal' || CH.phase === 'over') && performance.now() >= chv.ovAt && CH.result);
  if (!show) { if (chv.ovKey) { chv.ovKey = ''; ov.innerHTML = ''; } return; }
  const r = CH.result, f = CH.final;
  const key = [chv.panel, CH.phase, CH.handNo, CH.players.map((p) => p.ready).join(), CH.hands.length, f && f.winners.join()].join('|');
  if (key === chv.ovKey) return; chv.ovKey = key;
  if (chv.panel && !(CH.phase === 'reveal' || CH.phase === 'over')) {
    ov.innerHTML = `<div class="ch-ov" onclick="if(event.target===this)chHideTable()"><div class="ch-panel"><h2 class="serif gold">Puntajes</h2>${chScoreTable()}<div class="btns"><button onclick="chHideTable()">Cerrar</button></div></div></div>`; return;
  }
  if (!r) return;
  const closer = CH.players[r.closer];
  const title = r.chin ? `¡${esc(closer.name)} hizo CHINCHÓN!` : `${esc(closer.name)} cerró`;
  const closeRow = r.rows.find((x) => x.i === r.closer);
  const sub = r.chin ? 'Gana la partida al instante' : closeRow.delta === -10 ? 'Con todo combinado: −10' : `Con ${closeRow.delta} suelto${closeRow.delta === 1 ? '' : 's'}`;
  const mLabel = (m) => { const mm = closeRow.melds[m]; return `${mm.t === 'run' ? 'la escalera' : 'la tercia'} de ${closer.name}`; };
  const byMeld = new Map(); // cartas pegadas por combinación del que cerró
  r.rows.forEach((x) => x.att.forEach((a) => { if (!byMeld.has(a.m)) byMeld.set(a.m, []); byMeld.get(a.m).push(x.cards.find((c) => c.id === a.id)); }));
  const rows = r.rows.map((x, k) => {
    const p = CH.players[x.i], melded = new Set();
    x.melds.forEach((m) => m.ids.forEach((cid) => melded.add(cid)));
    const byGroup = x.melds.map((m, mi) => {
      let cs = m.ids.map((cid) => ({ c: x.cards.find((c) => c.id === cid), pg: false }));
      if (x.i === r.closer && byMeld.has(mi)) { cs = cs.concat(byMeld.get(mi).map((c) => ({ c, pg: true }))); if (m.t === 'run') cs.sort((u, v) => CH_ORD[u.c.n] - CH_ORD[v.c.n]); }
      return `<div class="ch-mg ${m.t}">${cs.map((e) => chMini(e.c, e.pg ? 'pg' : '')).join('')}</div>`;
    }).join('');
    const loose = x.cards.filter((c) => !melded.has(c.id) && !x.att.some((a) => a.id === c.id)).map((c) => chMini(c, 'lo')).join('');
    const pegs = [...new Set(x.att.map((a) => a.m))].map((m) => `<div class="ch-peg"><small>Pegó a ${esc(mLabel(m))}</small><div class="ch-mg att">${x.att.filter((a) => a.m === m).map((a) => chMini(x.cards.find((c) => c.id === a.id), 'pg')).join('')}</div></div>`).join('');
    const saved = x.raw - x.pts;
    return `<div class="ch-row ${x.i === r.closer ? 'closer' : ''} ${x.i === CH.you ? 'me' : ''}" style="--k:${k}"><div class="rh"><b>${p.bot ? '🤖 ' : ''}${esc(p.name)}${x.i === CH.you ? ' (vos)' : ''}</b><span class="dl ${x.delta < 0 ? 'neg' : ''}">${r.chin ? '' : x.delta > 0 ? '+' : ''}${r.chin ? '' : x.delta}${!r.chin && saved > 0 ? `<small class="sv">pegando −${saved}</small>` : ''}</span></div><div class="crd">${pegs}${byGroup}${loose ? `<div class="ch-mg loose">${loose}</div>` : ''}</div></div>`;
  }).join('');
  let foot;
  if (CH.phase === 'over' && f) {
    const mine = f.idx.includes(CH.you);
    foot = `<div class="ch-final ${mine ? 'win' : ''}"><div class="serif" style="font-size:22px;color:var(--gold)">🏆 ${esc(f.winners.join(' y '))}</div>${f.reason === 'chinchon' ? '<div>por Chinchón</div>' : f.reason === 'lowest' ? '<div>menor puntaje</div>' : '<div>último en pie</div>'}${f.pot ? `<div class="${mine && f.payout ? 'win' : ''}">${mine && f.payout ? `¡Cobraste 🪙 ${fmt(f.payout)}!` : f.payout ? `Premio 🪙 ${fmt(f.payout)}` : `Pozo 🪙 ${fmt(f.pot)} para la casa`}</div>` : ''}</div>
      <div class="btns">${CH.host ? `<button onclick="chCall('reset')">Volver al lobby</button>` : '<span class="idle">Esperando que el host vuelva al lobby…</span>'}<button class="sec" onclick="clearInterval(chv.timer);home()">Inicio</button></div>`;
  } else {
    const me = CH.players[CH.you], ready = me.ready;
    foot = `<div class="btns"><button onclick="chCall('ready');this.disabled=true" ${ready || me.out ? 'disabled' : ''}>${ready ? 'Esperando…' : 'Seguir ▸'}<span id="chcd"></span></button>${chv.panel ? '<button class="sec" onclick="chHideTable()">Ocultar</button>' : ''}</div><div class="idle">${CH.players.filter((p) => !p.bot && !p.out).map((p) => `${esc(p.name)} ${p.ready ? '✅' : '⏳'}`).join(' · ')}</div>`;
  }
  ov.innerHTML = `<div class="ch-ov"><div class="ch-panel"><div class="ch-res"><h2 class="serif gold">${title}</h2><div class="sub">${sub}</div></div>${rows}<h3 class="serif">Puntajes</h3>${chScoreTable()}<div class="ch-act">${foot}</div></div></div>`;
}

// ---------- registro (tile, manual, pantalla) ----------
registerGame({
  k: 'chinchon', cls: 'chinchon', ic: '🎴', t: 'Chinchón', d: '2 a 4 jugadores · escaleras y tercias · con bots', go: 'enterChinchon()',
  screen: chScreen, poll: chPoll,
  manual: {
    ic: '🎴', t: 'Chinchón', s: [
      { h: 'Objetivo', p: [
        'Quedarte con la menor cantidad de puntos. La partida va hasta 100: quien supera 100 queda eliminado y gana el último que queda. Si en una misma mano quedan eliminados todos los que seguían, gana el de menor puntaje (si empatan, comparten el premio).',
        'Juegan de 2 a 4 (personas y bots entre todos; el host elige cuántos bots). Baraja española de 40 cartas (sin 8, 9 ni comodines). Cada uno recibe 7 cartas, se da vuelta una al descarte y el resto es el mazo. Se juegan varias manos.'] },
      { h: 'Combinaciones', p: [
        'Escalera: 3 o más cartas seguidas del mismo palo. El orden es 1, 2, 3, 4, 5, 6, 7, 10, 11, 12: después del 7 viene el 10 (sota), 11 (caballo) y 12 (rey). El 1 no va después del 12.',
        'Tercia o cuarteta: 3 o 4 cartas del mismo número y de distinto palo.',
        'Una carta pertenece a una sola combinación. La app te agrupa y marca solas las combinaciones de tu mano, eligiendo la distribución que deja menos puntos sueltos.',
        'Chinchón: una escalera con las 7 cartas del mismo palo.'] },
      { h: 'Cómo se juega un turno', p: [
        'Primero robás una carta: la de arriba del mazo o la de arriba del descarte (tocá el mazo o el descarte). Después soltás una carta al descarte: tocala y apretá "Descartar", o arrastrala hasta el descarte.',
        'La carta que tomaste del descarte no se puede soltar en el mismo turno.',
        'Si se acaba el mazo, se mezcla el descarte (menos la carta de arriba) y sigue el juego.'] },
      { h: 'Cerrar la mano', p: [
        'Después de robar, en vez de descartar podés cerrar: soltás una carta boca abajo y, con las 7 que te quedan, lo que no está combinado tiene que sumar 5 puntos o menos. El botón "Cerrar" se habilita solo cuando es válido y te muestra cuánto sumarías (pide una segunda confirmación).',
        'Si cerrás con las 7 cartas combinadas, sumás −10. Si cerrás con Chinchón, ganás la partida al instante.',
        'Al cerrar se muestran todas las manos. Cada rival suma las cartas que le quedan sueltas (con su mejor distribución) y vos sumás lo tuyo (0 a 5, o −10). Después de unos segundos, o cuando todos aprietan "Seguir", empieza la mano siguiente: reparte el siguiente y arranca el que sigue.'] },
      { h: 'Pegar cartas', p: [
        'Cuando alguien cierra, cada rival puede pegar cartas sueltas de su mano a las combinaciones de quien cerró, y las cartas pegadas no suman puntos. Es automático: el server prueba todas las opciones y le aplica a cada rival la que deja menos puntos sueltos (a igualdad, la que pega más cartas). Si le conviene más armar una combinación propia, no pega.',
        'Escalera: se pega una carta del mismo palo, contigua a cualquiera de sus dos extremos, con el orden 1-7, 10, 11, 12 (el 7 une con el 10; no hay vuelta del 12 al 1). Se puede encadenar: sobre 3-4-5 de oro se pegan el 6 y después el 7.',
        'Tercia: se pega la cuarta carta del mismo número (el palo que falta) y pasa a cuarteta. Una cuarteta no admite más.',
        'Solo se pega a las combinaciones de quien cerró (no a las de otros rivales), cada carta va a una sola combinación y quien cerró no pega nada. Con Chinchón la partida termina al instante: no hay pegado. En el resultado de la mano se ve qué pegó cada rival y a qué combinación.'] },
      { h: 'Puntaje', tbl: [
        ['Cartas 1 a 7', 'Su número'],
        ['10, 11 y 12 (sota, caballo y rey)', '10 puntos cada una'],
        ['Cerrar con 5 o menos sueltos', 'Sumás esos puntos'],
        ['Cerrar con las 7 combinadas', '−10'],
        ['Cerrar con Chinchón', 'Ganás la partida'],
        ['Rivales al cerrar', 'Suman sus cartas sueltas'],
        ['Más de 100 puntos', 'Eliminado']] },
      { h: 'Apuesta (opcional)', p: [
        'La fija el host en el lobby. Cada persona pone su monto al empezar y el pozo es la apuesta por la cantidad total de jugadores: los bots son la casa y su parte la pone la casa. Se lo lleva el ganador de la partida (si hay empate, se reparte); si gana un bot, se lo queda la casa. Si el host cancela a medias, se devuelve todo.'] },
      { h: 'Tiempos', p: [
        'Cada turno dura 45 segundos. Si no jugás, el server roba del mazo por vos y suelta la carta suelta de mayor valor (nunca cierra por vos).',
        'Los bots piensan un instante antes de cada jugada. Entre mano y mano hay 14 segundos para mirar las cartas.'] },
      { h: 'Voces', p: [
        'El juego narra en voz alta lo importante: cuando alguien roba del descarte, cierra, hace Chinchón, quién gana la mano, quién queda fuera y quién gana la partida. Nunca dice qué cartas tiene nadie. Podés bajar el volumen o apagarlas desde el 🔊 de arriba (Voces).'] },
      { h: 'Se puede', ok: [
        'Ordenar tus cartas sueltas por palo o por número con el botón de orden (se acuerda tu elección).',
        'Robar del mazo o del descarte y soltar cualquier carta de tu mano, salvo la que acabás de tomar del descarte.',
        'Cerrar con 5 puntos sueltos o menos, o con todo combinado (−10), o con Chinchón.',
        'Jugar solo contra bots (de 1 a 3) o con hasta 4 personas.',
        'Apostar: el pozo es la apuesta por la cantidad de jugadores.',
        'Pegar tus sueltas a las combinaciones de quien cierra (automático) para sumar menos.',
        'Mirar la tabla de puntajes por mano en cualquier momento (📊).'] },
      { h: 'No se puede', no: [
        'Cerrar con más de 5 puntos sueltos: el server lo rechaza.',
        'Jugar fuera de tu turno, descartar sin robar o robar dos veces.',
        'Descartar una carta que no tenés ni la que tomaste del descarte en ese turno.',
        'Entrar o salir con la partida en curso. Solo el host cambia la apuesta o los bots, empieza y cancela.',
        'Pegar a las combinaciones de otros rivales, una carta de otro palo o no contigua a una escalera, ni una quinta carta a una cuarteta.',
        'Usar el 8, el 9 o comodines: la baraja es de 40 cartas.'] },
    ],
  },
});
