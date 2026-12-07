// Truco (cliente). Se carga vía /games.js; estado en el server (/g/truco/events | state | act). Todo vive en una IIFE;
// solo se exponen las funciones usadas desde onclick (enterTruco, trMenu, trAct, trCall, leaveTruco).
// La mesa se arma una sola vez (trBuild) y cada mensaje del server solo actualiza partes (trUpdate): jugadores sentados alrededor,
// cartas que vuelan desde cada lugar, cantos con golpe, resultado del envido y marcador de fósforos. La baraja viene de games/_deck-es.js.
(function () {
  let S = null;
  const call = (a, extra = {}) => api('/g/truco/act', { a, ...extra });
  const LABEL = { envido: 'Envido', real: 'Real envido', falta: 'Falta envido', truco: '¡Truco!', retruco: '¡Retruco!', valecuatro: '¡Vale cuatro!', quiero: 'Quiero', noquiero: 'No quiero', mazo: 'Al mazo' };
  const trv = { gen: 0, hn: 0, winSeat: null, mode: '', prev: null, sayN: null, els: new Map(), geo: null, sig: {}, menu: false, busy: 0, drag: null, over: '', env: null, shout: 0, ro: null, handIds: '', clearT: 0, wasHidden: false };
  const nameOf = (seat) => { const p = S.players.find((x) => x.seat === seat); return p ? p.name : '?'; };
  const trRM = () => document.hidden || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  const trWait = (ms, fn) => { const g = trv.gen; return setTimeout(() => { if (g === trv.gen && trv.mode === 'game' && screen === 'truco' && $('trstage')) fn(); }, ms); };

  // ---------- reglas que se muestran (solo para pintar: el server decide todo) ----------
  function trPower(c) {
    const { n, s } = c;
    if (n === 1 && s === 'espada') return 14; if (n === 1 && s === 'basto') return 13; if (n === 7 && s === 'espada') return 12; if (n === 7 && s === 'oro') return 11;
    if (n === 3) return 10; if (n === 2) return 9; if (n === 1) return 8; if (n === 12) return 7; if (n === 11) return 6; if (n === 10) return 5; if (n === 7) return 4; if (n === 6) return 3; if (n === 5) return 2; return 1;
  }
  function trEnvido(cards) {
    const v = (c) => (c.n >= 10 ? 0 : c.n); let best = Math.max(...cards.map(v));
    for (const s of ['espada', 'basto', 'oro', 'copa']) { const a = cards.filter((c) => c.s === s).map(v).sort((x, y) => y - x); if (a.length >= 2) best = Math.max(best, 20 + a[0] + a[1]); }
    return best;
  }

  // ---------- entrada / mensajes ----------
  window.enterTruco = function () {
    S = null; joinTried = false; screen = 'truco'; Voice.reset('truco');
    Object.assign(trv, { mode: '', prev: null, sayN: null, menu: false, busy: 0, over: '', env: null, handIds: '' }); trv.gen++;
    render();
    openStream('truco', '/g/truco/events?id=' + id, (d) => { trucoApply(d); });
  };
  function trucoApply(d) {
    window._l = JSON.stringify(d);
    const prev = S; S = d;
    if (S.you < 0 && S.phase === 'lobby' && !joinTried) { joinTried = true; call('join'); }
    Voice.feed('truco', S.say);
    if (prev && prev.phase === 'playing' && S.phase === 'over') {
      const win = S.winner === S.you % 2;
      if (win) { Snd.win(); Snd.vib([60, 40, 120]); } else Snd.lose();
    }
    if (prev && S.you >= 0 && S.hand.length < prev.hand.length) Snd.card();
    trv.prev = prev;
    trv.busy = 0;
    render();
  }
  const trucoPoll = async () => {
    const r = await fetch('/g/truco/state?id=' + id, { cache: 'no-store' }); const t = await r.text();
    if (t !== window._l) { window._l = t; trucoApply(JSON.parse(t)); }
  };
  const trucoScreen = (app) => {
    if (!S) return (app.innerHTML = '<div class="lobby">Conectando…</div>');
    if (S.you < 0 || S.phase === 'lobby') {
      const ae = document.activeElement;
      if (ae && ae.tagName === 'INPUT' && app.contains(ae) && S.you >= 0) return; // no pisar lo que se está tipeando
      trv.mode = 'lobby';
      return renderTrucoLobby(app);
    }
    if (trv.mode !== 'game' || !$('trstage')) trBuild(app);
    trUpdate();
  };

  // ---------- esqueleto ----------
  function trBuild(app) {
    trv.mode = 'game'; trv.gen++; trv.els = new Map(); trv.sig = {}; trv.over = ''; trv.sayN = S.say.length ? S.say[S.say.length - 1].n : 0; trv.handIds = ''; trv.hn = 0; trv.disp = S.scores.slice();
    if (window.DeckES) DeckES.ensure();
    app.innerHTML = `<div id="tr" class="split trs n${S.n}"><div id="trhdr" style="order:-1;grid-column:1/-1"></div>
      <div class="sa">
        <div class="tr-top o1" id="trtop"></div>
      <div class="tr-duel o1" id="trduel" hidden></div>
        <div class="tr-stage o2" id="trstage">
          <div class="tr-room" id="trroom"><div class="tr-plane" id="trplane"><div class="tr-wood"><div class="tr-felt"></div></div></div></div>
          <div class="tr-seats" id="trseats"></div>
          <div class="tr-cards" id="trcards"></div>
          <div class="tr-plq" id="trplq"></div>
          <div class="tr-fx" id="trfx"></div>
        </div>
      </div>
      <div class="sb">
        <div class="tr-ctl o3"><div class="tr-status" id="trstatus"></div><div class="tr-btns" id="trbtns"></div></div>
        <div class="tr-hand o4" id="trhand"></div>
      </div>
      <div id="trover"></div></div>`;
    trBindHand($('trhand'));
    if (trv.ro) trv.ro.disconnect();
    if (window.ResizeObserver) { trv.ro = new ResizeObserver(() => { if (trv.mode === 'game') trRelayout(); }); trv.ro.observe($('trstage')); }
    trv.geo = null;
  }
  window.addEventListener('resize', () => { if (screen === 'truco' && trv.mode === 'game') trRelayout(); });

  // ---------- geometría de la mesa (plano inclinado con perspectiva) ----------
  const TR_P = 1000;
  const TR_POS = { // por cantidad de jugadores y lugar relativo a vos (en sentido contrario a las agujas): [borde u, v, cartas u, v]
    2: [[0, 1, 0, .5], [0, -1, 0, -.5]],
    4: [[0, 1, 0, .5], [1, 0, .5, 0], [0, -1, 0, -.5], [-1, 0, -.5, 0]],
    6: [[0, 1, 0, .6], [1, .32, .56, .34], [1, -.52, .56, -.34], [0, -1, 0, -.5], [-1, -.52, -.56, -.34], [-1, .32, -.56, .34]],
  };
  function trGeo() {
    const st = $('trstage'); if (!st) return null;
    const W = st.clientWidth, H = st.clientHeight; if (!W || !H) return null;
    const N = S.n, a = Math.min(38, Math.max(22, 16 + (H / W) * 22)) * Math.PI / 180;
    const PW = W * (N === 6 ? .84 : .88), PH = Math.min(H * .74 / Math.cos(a), PW * 1.05);
    const cw = Math.round(Math.max(30, N === 2 ? Math.min(W * .18, H * .22) : N === 4 ? Math.min(W * .135, H * .17) : Math.min(W * .105, H * .135)));
    return { W, H, N, a, PW, PH, cw, key: [W, H, N].join() };
  }
  function trProj(g, x, y) { // punto del plano (px desde el centro) -> pantalla (px desde el centro del escenario) + escala por profundidad
    const z = y * Math.sin(g.a), s = TR_P / (TR_P - z);
    return { x: x * s, y: y * Math.cos(g.a) * s, s };
  }
  const trRel = (seat) => (seat - S.you + S.n) % S.n;
  function trSlot(seat, ti) { // posición de la carta de la baza `ti` jugada por `seat`
    const g = trv.geo, p = TR_POS[S.n][trRel(seat)], gap = g.cw * (S.n === 6 ? .5 : S.n === 4 ? .6 : .95);
    const x = p[2] * g.PW / 2 + (ti - 1) * gap, y = p[3] * g.PH / 2 + (ti - 1) * (S.n === 2 ? 0 : 0);
    const q = trProj(g, x, y), h = trHash(seat + ':' + ti);
    return { ...q, r: (h % 15) - 7, ti };
  }
  function trHash(s) { let h = 7; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
  const trRest = (g, k) => `translate(${k.x.toFixed(1)}px,${k.y.toFixed(1)}px) scale(${k.s.toFixed(3)}) perspective(900px) rotateX(${(g.a * 180 / Math.PI * .9).toFixed(1)}deg) rotateZ(${k.r}deg)`;

  function trRelayout() {
    const g = trGeo(); if (!g) return;
    if (trv.geo && trv.geo.key === g.key) return;
    trv.geo = g;
    const pl = $('trplane'); pl.style.cssText = `width:${g.PW}px;height:${g.PH}px;margin:${-g.PH / 2}px 0 0 ${-g.PW / 2}px;transform:rotateX(${(g.a * 180 / Math.PI).toFixed(1)}deg)`;
    $('trroom').style.perspective = TR_P + 'px';
    $('trstage').style.setProperty('--tcw', g.cw + 'px');
    trv.sig.seats = ''; trSeats();
    for (const [k, el] of trv.els) { const [seat, , ti] = k.split('|'); trPlaceCard(el, +seat, +ti); }
  }
  function trPlaceCard(el, seat, ti) {
    const g = trv.geo, k = trSlot(seat, ti);
    el.style.setProperty('--cw', g.cw + 'px');
    el.style.marginLeft = -g.cw / 2 + 'px'; el.style.marginTop = -g.cw * .75 + 'px';
    el.style.zIndex = 50 + Math.round(k.y / 4) + ti;
    el._rest = trRest(g, k); el._k = k;
    if (!el._anim) el.style.transform = el._rest;
  }

  // ---------- actualización incremental ----------
  function trUpdate() {
    const prev = trv.prev; trv.prev = null;
    const first = !trv.geo;
    trRelayout(); if (!trv.geo) { requestAnimationFrame(() => trv.mode === 'game' && trUpdate()); return; }
    $('trhdr').innerHTML = hdr(S.balance);
    const myT = S.you % 2;
    if (S.you >= 0 && S.duel && !trInDuel()) trv.env = null; // el que mira un duelo no tiene tantos propios
    const newHand = !!prev && prev.you >= 0 && S.hand.length === 3 && (prev.hand.length < 3 || (S.hand.map((c) => c.id).join() !== prev.hand.map((c) => c.id).join() && !S.tricks.length && !S.cur.length));
    if (newHand || !trv.hn) trv.hn = (trv.hn || 0) + 1;
    if (S.hand.length === 3 && (newHand || !trv.env)) trv.env = trEnvido(S.hand);
    const handRects = {}; document.querySelectorAll('#trhand .tr-hc').forEach((e) => { handRects[e.dataset.id] = e.getBoundingClientRect(); });
    const backRects = {}; document.querySelectorAll('#trseats .tr-seat').forEach((e) => { backRects[e.dataset.seat] = e.querySelector('.tr-fan').getBoundingClientRect(); });
    const logNew = trNewLines(prev, S);
    trSeats(); trHand(newHand, prev); trStatus(); trButtons(); trPlaque(prev); trDuel();
    const landed = trCards(prev, newHand, handRects, backRects, first);
    trEvents(prev, logNew, landed ? 560 : 0, newHand);
    // el marcador espera a que se vea lo que lo explica (la carta que cae o el resultado del envido)
    const env = logNew.some((l) => /^Envido: /.test(l)), rnd = logNew.some((l) => /^Punta y hacha: /.test(l)), sd = !prev || trRM() ? 0 : rnd ? 2400 : env ? 1500 : landed ? 700 : 0;
    if (sd && S.scores.join() !== (trv.disp || S.scores).join()) { clearTimeout(trv.scoreT); trv.scoreT = trWait(sd, () => { trv.disp = S.scores.slice(); trTop(); }); } else { clearTimeout(trv.scoreT); trv.disp = S.scores.slice(); }
    trTop();
    trOver(prev);
  }

  // marcador: nombres, puntos y fósforos
  function trTally(pts, target, was) {
    const groups = Math.ceil(target / 5), W = 26, gap = target === 30 ? 5 : 0, H = 26;
    let h = '';
    for (let gi = 0; gi < groups; gi++) {
      const n = Math.max(0, Math.min(5, pts - gi * 5)), ox = gi * W + (gi >= 3 && target === 30 ? gap : 0) + 2;
      const stick = (x1, y1, x2, y2, k) => `<g class="m ${k > n ? 'off' : ''}${was != null && gi * 5 + k > was && gi * 5 + k <= pts ? ' new' : ''}"><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#e9cf94" stroke-width="2.6" stroke-linecap="round"/><circle cx="${x1}" cy="${y1}" r="1.9" fill="#c4162a"/></g>`;
      h += `<g transform="translate(${ox} 0)">${stick(2, 3, 2, 21, 1)}${stick(2, 21, 20, 21, 2)}${stick(20, 21, 20, 3, 3)}${stick(20, 3, 2, 3, 4)}${stick(1, 23, 21, 1, 5)}</g>`;
    }
    const vw = groups * W + (target === 30 ? gap : 0) + 4;
    return `<svg viewBox="0 0 ${vw} ${H}" preserveAspectRatio="xMidYMid meet" aria-hidden="true">${h}</svg>`;
  }
  function trTop() {
    const myT = S.you % 2, names = S.teamNames, sc = trv.disp || S.scores;
    const key = JSON.stringify([sc, names, S.target, S.bet, trv.menu, S.phase, S.host, S.log.slice(-8)]);
    if (key === trv.sig.top) return; const prevSc = trv.sig.topSc; trv.sig.top = key; trv.sig.topSc = sc.slice();
    const side = (t, cls) => {
      const gain = prevSc && sc[t] > prevSc[t];
      return `<div class="tr-team ${cls}"><small>${cls === 'us' ? 'Nosotros' : 'Ellos'}</small><span class="nm">${esc(names[t])}</span><b class="pts ${gain ? 'up' : ''}">${sc[t]}</b><div class="tally">${trTally(sc[t], S.target, prevSc ? prevSc[t] : null)}</div></div>`;
    };
    $('trtop').innerHTML = side(myT, 'us') + `<div class="tr-mid"><small>a ${S.target}</small>${S.bet ? `<span class="bet">🪙 ${fmt(S.bet)}</span>` : ''}<button class="tr-menu" onclick="trMenu()" aria-label="Más opciones">⋯</button></div>` + side(1 - myT, 'them') +
      (trv.menu ? `<div class="tr-pop"><button class="sec sm" onclick="trMenu();if(confirm('¿Reiniciar la mano? Se reparte de nuevo y se pierde lo jugado.'))trCall('rehand')">🔄 Reiniciar mano</button>${S.host ? `<button class="sec sm" onclick="trMenu();if(confirm('¿Terminar la partida?${S.bet ? ' Se devuelven las apuestas.' : ''}'))trCall('reset')">Terminar partida</button>` : ''}<div class="hist"><b>Historial</b>${S.log.slice(-8).map(esc).join('<br>')}</div></div>` : '');
  }
  // ---------- punta y hacha ----------
  const trInDuel = () => !!S.duel && (S.duel.a === S.you || S.duel.b === S.you);
  function trDuel() { // cartel del duelo: quiénes juegan, acumulado de la ronda y, para los que miran, un panel en el lugar de la mano
    const el = $('trduel'), d = S.duel, root = $('tr');
    root.classList.toggle('duel', !!d);
    const key = JSON.stringify([d, S.players.map((p) => p.name), S.you, S.teamNames]);
    if (key === trv.sig.duel) return; trv.sig.duel = key;
    el.hidden = !d; if (!d) return;
    const myT = S.you % 2, nm = (s) => esc(nameOf(s).replace('🤖 ', ''));
    el.innerHTML = `<b>⚔️<span class="tr-dt"> Punta y hacha</span></b><span class="tr-dn">Duelo ${d.idx + 1} de ${d.total}</span><span class="tr-dv">${nm(d.a)} <i>vs</i> ${nm(d.b)}</span><em title="Acumulado de la ronda (${d.score === 'sum' ? 'se suman' : 'solo la diferencia'})"><span class="us">${d.acc[myT]}</span> — <span class="them">${d.acc[1 - myT]}</span></em>`;
  }
  function trMenu() { trv.menu = !trv.menu; trv.sig.top = ''; trTop(); Snd.click(); }

  // jugadores sentados
  function trSeats() {
    const g = trv.geo, N = S.n;
    const sig = JSON.stringify([g.key, S.players.map((p) => [p.name, p.cards, p.online, p.bot]), S.turn, S.mano, S.you, S.phase === 'playing' && !S.handOver, trv.env, S.duel && [S.duel.a, S.duel.b]]);
    if (sig === trv.sig.seats) return; trv.sig.seats = sig;
    const pw = 86, ph = 74;
    $('trseats').innerHTML = S.players.map((p) => {
      const r = trRel(p.seat), pos = TR_POS[N][r], q = trProj(g, pos[0] * g.PW / 2 * 1.02, pos[1] * g.PH / 2 * 1.06);
      let x = Math.max(-(g.W / 2 - pw / 2), Math.min(g.W / 2 - pw / 2, q.x)), y = Math.max(-(g.H / 2 - ph / 2), Math.min(g.H / 2 - ph / 2, q.y));
      if (r === 0) y = g.H / 2 - 28; // tu lugar: abajo a la izquierda, para no tapar tus cartas jugadas
      const mine = p.seat === S.you, team = p.team === S.you % 2 ? 'us' : 'them';
      const fan = Array.from({ length: p.cards }, (_, i) => `<i style="--o:${i - (p.cards - 1) / 2}">${DeckES.back('', 'style="--cw:15px"')}</i>`).join('');
      return `<div class="tr-seat ${team} r${r} ${S.turn === p.seat && !S.handOver ? 'turn' : ''} ${p.online ? '' : 'off'} ${mine ? 'me' : ''} ${S.duel ? (p.seat === S.duel.a || p.seat === S.duel.b ? 'duelist' : 'watch') : ''}" data-seat="${p.seat}" style="left:${r === 0 ? '8px' : `calc(50% + ${x.toFixed(1)}px)`};top:calc(50% + ${y.toFixed(1)}px)">
        <div class="tr-av">${p.bot ? '🤖' : esc(p.name.slice(0, 1).toUpperCase())}${S.mano === p.seat ? '<em class="tr-mano" title="Es mano">M</em>' : ''}</div>
        <div class="tr-nm">${esc(p.name.replace('🤖 ', ''))}</div>
        <div class="tr-fan ${mine ? 'mine' : ''}">${mine ? (trv.env != null && S.phase === 'playing' && !S.handOver ? `<span class="tr-env" title="Tus tantos de envido">${trv.env}<small>tantos</small></span>` : '') : fan}</div></div>`;
    }).join('');
  }

  // ficha central: cuánto vale la mano
  function trPending() {
    const b = S.banner || ''; if (!b) return 0;
    if (/Vale Cuatro$/i.test(b)) return 3; if (/Retruco$/i.test(b)) return 2; if (/Truco$/i.test(b)) return 1; return 0;
  }
  function trPlaque(prev) {
    const pend = trPending(), lv = pend || S.trucoLevel, pts = [1, 2, 3, 4][lv];
    const key = [lv, !!pend, S.handOver, S.phase].join();
    if (key === trv.sig.plq) return; trv.sig.plq = key;
    const NAMES = ['', 'Truco', 'Retruco', 'Vale 4'];
    const el = $('trplq'); const changed = prev && (prev.trucoLevel !== S.trucoLevel || trPending() !== 0);
    el.className = `tr-plq lv${lv} ${pend ? 'pend' : ''} ${S.handOver ? 'dim' : ''}`;
    el.innerHTML = `<div class="tr-coin"><b>${pts}</b><small>${lv ? NAMES[lv] : 'punto'}</small></div>`;
    if (changed && lv && !trRM()) { el.classList.remove('hit'); void el.offsetWidth; el.classList.add('hit'); }
  }

  // ---------- cartas en la mesa ----------
  function trPlays() { // [{k, seat, ti, card}] de la mano actual
    const out = [];
    S.tricks.forEach((t, ti) => t.plays.forEach((p) => out.push({ k: p.seat + '|' + p.card.id + '|' + ti, seat: p.seat, ti, card: p.card })));
    S.cur.forEach((p) => out.push({ k: p.seat + '|' + p.card.id + '|' + S.tricks.length, seat: p.seat, ti: S.tricks.length, card: p.card }));
    return out;
  }
  function trCards(prev, newHand, handRects, backRects, first) {
    const layer = $('trcards'), plays = trPlays(), want = new Set(plays.map((p) => p.k)); let landed = 0;
    if (newHand || (prev && prev.handOver && !S.handOver)) trSweep(true);
    for (const [k, el] of trv.els) if (!want.has(k)) { el.remove(); trv.els.delete(k); }
    const stRect = $('trstage').getBoundingClientRect(), cx = stRect.left + stRect.width / 2, cy = stRect.top + stRect.height / 2;
    for (const p of plays) {
      if (trv.els.has(p.k)) continue;
      const el = document.createElement('div'); el.className = 'tr-pc'; el.dataset.k = p.k;
      const mine = p.seat === S.you;
      el.innerHTML = DeckES.flip(p.card, 'up');
      const f = el.firstChild;
      layer.appendChild(el); trv.els.set(p.k, el); trPlaceCard(el, p.seat, p.ti);
      if (first || !prev || trRM()) continue;
      // vuela desde la mano (tu carta) o desde el abanico del jugador, con arco y giro 3D
      const from = mine ? handRects[p.card.id] : backRects[p.seat];
      if (!from) continue;
      landed++;
      const k = el._k, g = trv.geo, fx = from.left + from.width / 2 - cx, fy = from.top + from.height / 2 - cy;
      const k0 = Math.max(.3, (mine ? from.width : g.cw * .8) / g.cw), ang = g.a * 180 / Math.PI * .9;
      const T = (x, y, s, a, r) => `translate(${x}px,${y}px) scale(${s}) perspective(900px) rotateX(${a}deg) rotateZ(${r}deg)`;
      const ms = 480, lift = Math.max(26, Math.hypot(k.x - fx, k.y - fy) * .18);
      el._anim = true; el.style.willChange = 'transform';
      const a = el.animate([
        { transform: T(fx, fy, k0, 0, mine ? 0 : -8), offset: 0 },
        { transform: T((fx + k.x) / 2, (fy + k.y) / 2 - lift, (k0 + k.s) / 2 * 1.18, ang * .4, k.r / 2 + (fx < k.x ? 4 : -4)), offset: .55 },
        { transform: T(k.x, k.y, k.s, ang, k.r), offset: 1 },
      ], { duration: ms, easing: 'cubic-bezier(.25,.75,.3,1)' });
      a.onfinish = a.oncancel = () => { el._anim = false; el.style.willChange = ''; el.style.transform = el._rest; el.classList.add('landed'); Snd.card(); };
      if (!mine) {
        f.classList.remove('up'); f.style.transform = '';
        const fa = f.animate([{ transform: 'perspective(500px) rotateY(0deg)' }, { transform: 'perspective(500px) rotateY(180deg)' }], { duration: ms * .8, delay: ms * .12, easing: 'ease-in-out', fill: 'forwards' });
        fa.onfinish = () => { f.classList.add('up'); fa.cancel(); };
      }
    }
    // ganadora de cada baza
    S.tricks.forEach((t, ti) => {
      if (trv.sig['w' + ti] === trv.hn + ':' + t.w && prev) return; trv.sig['w' + ti] = trv.hn + ':' + t.w;
      const top = Math.max(...t.plays.map((p) => trPower(p.card)));
      const mark = () => t.plays.forEach((p) => { const el = trv.els.get(p.seat + '|' + p.card.id + '|' + ti); if (!el) return; const best = trPower(p.card) === top; el.classList.toggle('win', best && t.w !== 'P'); el.classList.toggle('tie', best && t.w === 'P'); el.classList.toggle('lose', !best); });
      if (prev && ti === S.tricks.length - 1 && landed) trWait(560, mark); else mark();
    });
    return landed;
  }
  function trSweep(fast) { // recoge las cartas de la mesa hacia el equipo que se llevó la mano
    const els = [...trv.els.values()]; if (!els.length) return;
    const g = trv.geo; trv.els = new Map();
    let dest = { x: 0, y: 0 };
    if (trv.winSeat != null) { const e = document.querySelector(`#trseats .tr-seat[data-seat="${trv.winSeat}"]`), st = $('trstage').getBoundingClientRect(); if (e) { const r = e.getBoundingClientRect(); dest = { x: r.left + r.width / 2 - st.left - st.width / 2, y: r.top + r.height / 2 - st.top - st.height / 2 }; } }
    els.forEach((el, i) => {
      if (trRM()) return el.remove();
      const k = el._k; el._anim = true;
      const a = el.animate([{ transform: el._rest, opacity: 1 }, { transform: `translate(${dest.x}px,${dest.y}px) scale(.35) perspective(900px) rotateX(${g.a * 57}deg) rotateZ(${(i % 2 ? 1 : -1) * 18}deg)`, opacity: 0 }], { duration: fast ? 260 : 420, delay: i * (fast ? 10 : 35), easing: 'cubic-bezier(.5,0,.8,.4)', fill: 'forwards' });
      a.onfinish = () => el.remove();
    });
    trv.winSeat = null;
  }

  // ---------- eventos: cantos, envido, fin de mano ----------
  function trNewLines(prev, cur) {
    if (!prev) return [];
    const a = prev.log, b = cur.log;
    for (let k = Math.min(a.length, b.length); k >= 0; k--) { if (k === 0) return b.slice(); let ok = true; for (let i = 0; i < k; i++) if (a[a.length - k + i] !== b[i]) { ok = false; break; } if (ok) return b.slice(k); }
    return b.slice();
  }
  function trEvents(prev, lines, delay, newHand) {
    const nm = S.teamNames, myT = S.you % 2;
    const fresh = S.say.filter((x) => x.n > trv.sayN); if (S.say.length) trv.sayN = Math.max(trv.sayN || 0, S.say[S.say.length - 1].n);
    if (!prev) return;
    for (const x of fresh) { if (/^(Punta y hacha|Duelo \d)/.test(x.t)) trRibbon('⚔️ ' + esc(x.t), 'us'); else trShout(x.s, x.t); }
    const quiso = fresh.some((x) => /quiero/i.test(x.t) && !/no quiero/i.test(x.t));
    for (const ln of lines) {
      let m;
      if ((m = /^Envido: (.*) (\d+) — (.*) (\d+)\. Gana (.*) \(\+(\d+)\)$/.exec(ln))) { const pts = [+m[2], +m[4]], w = pts[0] > pts[1] ? 0 : pts[1] > pts[0] ? 1 : m[5] === nm[0] && m[5] !== nm[1] ? 0 : m[5] === nm[1] && m[5] !== nm[0] ? 1 : null; trWait(quiso ? 900 : delay, () => trEnvidoResult(pts, w, +m[6])); }
      else if ((m = /^Punta y hacha: (.*) (\d+) — (.*) (\d+)\. (.*)$/.exec(ln))) trWait(delay + 1200, () => trRibbon(`⚔️ ${esc(m[1])} ${m[2]} — ${esc(m[3])} ${m[4]} · ${esc(m[5])}`, 'us'));
    else if ((m = /^No quiso el envido\. \+(\d+) para (.*)$/.exec(ln))) trWait(delay + 500, () => trRibbon(`No quiso el envido · +${m[1]} para ${esc(m[2])}`, m[2] === nm[myT] ? 'us' : 'them'));
      else if ((m = /Mano para (.*) \(\+(\d+)\)$/.exec(ln))) {
        const t = m[1] === nm[0] && m[1] !== nm[1] ? 0 : m[1] === nm[1] && m[1] !== nm[0] ? 1 : -1;
        trv.winSeat = t >= 0 ? S.players.find((p) => p.team === t).seat : null;
        trWait(delay + 120, () => trRibbon(`Mano para ${esc(m[1])} · +${m[2]}`, t < 0 ? 'us' : t === myT ? 'us' : 'them'));
        trWait(1900, () => { if (S.handOver) trSweep(false); });
      }
    }
  }
  function trShout(seat, text) {
    if (trRM()) return;
    const g = trv.geo, fx = $('trfx'); if (!g || !fx) return;
    const t = text.replace(/[¡!]/g, '').trim(), low = t.toLowerCase();
    const kind = /no quiero/.test(low) ? 'no' : /quiero/.test(low) ? 'si' : /mazo/.test(low) ? 'maz' : /envido/.test(low) ? 'env' : /vale/.test(low) ? 'tru3' : /retruco/.test(low) ? 'tru2' : 'tru';
    const p = TR_POS[S.n][trRel(seat)], q = trProj(g, p[2] * g.PW / 2, p[3] * g.PH / 2);
    const el = document.createElement('div'); el.className = 'tr-shout ' + kind;
    el.style.cssText = `left:calc(50% + ${(q.x * .55).toFixed(0)}px);top:calc(50% + ${(q.y * .55).toFixed(0)}px)`;
    el.innerHTML = `<b>${esc(t)}</b><small>${esc(nameOf(seat).replace('🤖 ', ''))}</small><i></i>`;
    fx.appendChild(el); setTimeout(() => el.remove(), 1700);
    const sw = el.offsetWidth / 2 + 6, cx = g.W / 2 + q.x * .55; // que el texto entero quede dentro del escenario (con un lado cerca del borde se cortaba)
    if (cx < sw || cx > g.W - sw) el.style.left = Math.max(sw, Math.min(g.W - sw, cx)).toFixed(0) + 'px';
    const st = $('trstage'); if (kind === 'tru' || kind === 'tru2' || kind === 'tru3' || kind === 'env') { st.classList.remove('shake'); void st.offsetWidth; st.classList.add('shake'); }
    if (kind === 'tru3' || kind === 'tru2' || kind === 'tru') { Snd.tone(kind === 'tru' ? 120 : 90, .32, 'sine', .22, 0, 48); Snd.noise(.12, .18, 500, 0, 1); Snd.vib(kind === 'tru' ? 25 : [30, 30, 50]); }
    else if (kind === 'env') { Snd.tone(660, .14, 'triangle', .07); Snd.tone(880, .16, 'triangle', .06, .08); }
    else if (kind === 'si') Snd.tone(784, .16, 'triangle', .07);
    else if (kind === 'no') Snd.tone(196, .22, 'sawtooth', .05, 0, 150);
  }
  function trRibbon(html, cls) {
    if (trRM()) { return; }
    const fx = $('trfx'); if (!fx) return;
    const el = document.createElement('div'); el.className = 'tr-ribbon ' + cls; el.innerHTML = html; el.style.top = `calc(9% + ${fx.querySelectorAll('.tr-ribbon').length * 42}px)`; fx.appendChild(el); setTimeout(() => el.remove(), 2600);
  }
  function trEnvidoResult(pts, w, gain) {
    const fx = $('trfx'); if (!fx) return; const myT = S.you % 2, names = S.teamNames;
    const col = (t, cls) => `<div class="c ${cls} ${w === t ? 'w' : w === null ? '' : 'l'}"><small>${esc(names[t])}</small><b>${pts[t]}</b></div>`;
    const el = document.createElement('div'); el.className = 'tr-envres';
    el.innerHTML = `<h4>Envido</h4><div class="cs">${col(myT, 'us')}<span>vs</span>${col(1 - myT, 'them')}</div><div class="gain ${w === myT ? 'us' : 'them'}">${w === null ? '' : w === myT ? 'Ganan ustedes' : 'Ganan ellos'} +${gain}</div>`;
    fx.appendChild(el); setTimeout(() => el.remove(), 3000);
    Snd.tone(523, .12, 'triangle', .06); Snd.tone(784, .2, 'triangle', .06, .1);
  }

  // ---------- estado y botones ----------
  function trStatus() {
    const o = S.opts, canPlay = o.includes('play'), resp = o.includes('quiero');
    let t = '', cls = '';
    if (S.phase === 'over') t = 'Fin de la partida';
    else if (S.handOver) t = 'Fin de mano…';
    else if (resp) { t = esc(S.banner) + ' — ¿qué respondés?'; cls = 'turn'; }
    else if (canPlay) { t = '👉 Tu turno: tocá una carta'; cls = 'turn'; }
    else if (S.banner) t = esc(S.banner) + (S.resp >= 0 ? ' · responde ' + esc(nameOf(S.resp).replace('🤖 ', '')) : '') + '…';
    else if (S.duel && !trInDuel()) t = 'Miran: juegan ' + esc(nameOf(S.duel.a).replace('🤖 ', '')) + ' y ' + esc(nameOf(S.duel.b).replace('🤖 ', ''));
    else if (S.turn >= 0) t = 'Juega ' + esc(nameOf(S.turn).replace('🤖 ', ''));
    if (trv.sig.status === t + cls) return; trv.sig.status = t + cls;
    const el = $('trstatus'); el.className = 'tr-status ' + cls; el.innerHTML = t;
  }
  function trButtons() {
    const o = S.opts.filter((x) => x !== 'play'), key = o.join() + S.phase;
    if (key === trv.sig.btns) return; trv.sig.btns = key;
    const cls = { quiero: 'ok', noquiero: 'no', mazo: 'maz', envido: 'env', real: 'env', falta: 'env', truco: 'tru', retruco: 'tru', valecuatro: 'tru' };
    const order = ['quiero', 'noquiero', 'truco', 'retruco', 'valecuatro', 'envido', 'real', 'falta', 'mazo'];
    $('trbtns').innerHTML = order.filter((a) => o.includes(a)).map((a) => `<button class="tr-b ${cls[a]}" onclick="trAct('${a}')">${LABEL[a]}</button>`).join('');
  }
  function trAct(a) { if (performance.now() < trv.busy) return; trv.busy = performance.now() + 700; Snd.click(); call(a); }

  // ---------- tu mano ----------
  function trHand(newHand, prev) {
    const el = $('trhand'), ids = S.hand.map((c) => c.id).join(), canPlay = S.opts.includes('play');
    if (S.duel && !trInDuel()) { // mirando un duelo: en el lugar de la mano va un panel con quiénes juegan
      const k = 'w' + JSON.stringify([S.duel.a, S.duel.b, S.duel.acc, S.duel.idx, S.you]);
      if (trv.handIds !== k) {
        const nm = (s) => esc(nameOf(s).replace('🤖 ', '')), myT = S.you % 2;
        el.classList.add('watch'); trv.handIds = k;
        el.innerHTML = `<div class="tr-watch"><b>👀 Miran el duelo</b><span>Juegan ${nm(S.duel.a)} y ${nm(S.duel.b)}</span><small>En la ronda: nosotros ${S.duel.acc[myT]} — ellos ${S.duel.acc[1 - myT]}</small></div>`;
      }
      el.classList.remove('can'); el.classList.add('over');
      return;
    }
    if (el.classList.contains('watch')) { el.classList.remove('watch'); el.innerHTML = ''; trv.handIds = ''; }
    if (ids !== trv.handIds) {
      const n = S.hand.length, have = new Map([...el.querySelectorAll('.tr-hc')].map((e) => [e.dataset.id, e]));
      if (!newHand && S.hand.every((c) => have.has(c.id))) { // se jugó una carta: las demás se reacomodan con transición
        have.forEach((e, id) => { if (!S.hand.some((c) => c.id === id)) e.remove(); });
        S.hand.forEach((c, i) => have.get(c.id).style.setProperty('--o', i - (n - 1) / 2));
      } else {
        el.innerHTML = S.hand.map((c, i) => `<div class="tr-hc" data-id="${c.id}" style="--o:${i - (n - 1) / 2}">${DeckES.flip(c, 'up')}</div>`).join('');
        if (newHand && !trRM()) trDealAnim(el);
      }
      trv.handIds = ids;
    }
    el.classList.toggle('can', canPlay);
    el.classList.toggle('over', S.handOver || S.phase !== 'playing');
  }
  function trDealAnim(el) {
    el.classList.add('dealing'); setTimeout(() => el.classList.remove('dealing'), 820); // las cartas vuelan sobre los botones: que no se lleven los toques
    const hr = el.getBoundingClientRect(), st = $('trstage').getBoundingClientRect();
    const cx = st.left + st.width / 2, cy = st.top + st.height / 2;
    el.querySelectorAll('.tr-hc').forEach((c, i) => {
      const r = c.getBoundingClientRect(), dx = cx - (r.left + r.width / 2), dy = cy - (r.top + r.height / 2);
      c.animate([{ transform: `translate(${dx}px,${dy}px) scale(.35) rotate(${i * 20 - 20}deg)`, opacity: 0 }, { opacity: 1, offset: .15 }, {}], { duration: 520, delay: i * 120, easing: 'cubic-bezier(.2,.8,.25,1)', fill: 'backwards' });
      const f = c.firstChild; f.classList.remove('up');
      const fa = f.animate([{ transform: 'rotateY(0deg)' }, { transform: 'rotateY(180deg)' }], { duration: 420, delay: i * 120 + 250, easing: 'ease-in-out', fill: 'forwards' });
      fa.onfinish = () => { f.classList.add('up'); fa.cancel(); };
    });
    document.querySelectorAll('#trseats .tr-seat .tr-fan:not(.mine) i').forEach((b, i) => {
      const r = b.getBoundingClientRect(), dx = cx - (r.left + r.width / 2), dy = cy - (r.top + r.height / 2);
      b.animate([{ transform: `translate(${dx}px,${dy}px) scale(1.8)`, opacity: 0 }, { opacity: 1, offset: .2 }, {}], { duration: 460, delay: i * 55, easing: 'cubic-bezier(.2,.8,.25,1)', fill: 'backwards' });
    });
    Snd.card(); setTimeout(() => Snd.card(), 140); setTimeout(() => Snd.card(), 280);
  }
  // tocar levanta la carta; soltarla (tap) o arrastrarla hacia la mesa la juega
  function trBindHand(hd) {
    hd.onpointerdown = (e) => {
      const el = e.target.closest('.tr-hc'); if (!el || S.handOver) return;
      trv.drag = { el, id: el.dataset.id, x: e.clientX, y: e.clientY, dx: 0, dy: 0, pid: e.pointerId };
      el.classList.add('lift'); try { el.setPointerCapture(e.pointerId); } catch (x) { /* sin captura */ }
    };
    hd.onpointermove = (e) => {
      const d = trv.drag; if (!d || d.pid !== e.pointerId) return;
      d.dx = e.clientX - d.x; d.dy = e.clientY - d.y;
      if (Math.hypot(d.dx, d.dy) > 14) { d.el.classList.add('drag'); d.el.style.setProperty('--dx', d.dx + 'px'); d.el.style.setProperty('--dy', d.dy + 'px'); }
    };
    const end = (e, cancel) => {
      const d = trv.drag; if (!d || d.pid !== e.pointerId) return; trv.drag = null;
      d.el.classList.remove('lift', 'drag'); d.el.style.removeProperty('--dx'); d.el.style.removeProperty('--dy');
      if (cancel || !S.opts.includes('play')) return;
      const moved = Math.hypot(d.dx, d.dy) > 14;
      if (!moved || d.dy < -36) { if (performance.now() < trv.busy) return; trv.busy = performance.now() + 700; call('play', { card: d.id }); }
    };
    hd.onpointerup = (e) => end(e, false); hd.onpointercancel = (e) => end(e, true);
  }

  // ---------- fin de partida ----------
  function trOver(prev) {
    const el = $('trover'); if (!el) return;
    if (S.phase !== 'over') { if (trv.over) { trv.over = ''; el.innerHTML = ''; } return; }
    if (trv.over === 'x') return; trv.over = 'x';
    const myT = S.you % 2, win = S.winner === myT, names = S.teamNames;
    const money = S.bet ? (win ? ` +${fmt(S.bet)} 🪙` : ` −${fmt(S.bet)} 🪙`) : '';
    const show = () => {
      el.innerHTML = `<div class="tr-end ${win ? 'win' : 'lose'}"><div class="rays"></div><div class="box"><div class="trophy">${win ? '🏆' : '🥈'}</div><h2 class="serif">${win ? '¡Ganaron!' : 'Perdieron'}</h2>
        <div class="fin"><span>${esc(names[myT])}<b>${S.scores[myT]}</b></span><i>—</i><span>${esc(names[1 - myT])}<b>${S.scores[1 - myT]}</b></span></div>
        ${S.bet ? `<div class="mny ${win ? 'win' : 'lose'}">${money.trim()}</div>` : ''}
        <div class="btns">${S.host ? `<button onclick="trCall('reset')">Volver al lobby</button>` : '<span class="idle">Esperando que el host vuelva al lobby…</span>'}<button class="sec" onclick="home()">Inicio</button></div></div></div>`;
      if (win && prev) { if (S.bet) celebrate(40); else celebrate(24); }
    };
    if (prev && !trRM()) trWait(1700, show); else show();
  }

  // ---------- lobby: punta y hacha (solo con 4 o 6 jugadores) ----------
  const trToOpts = (target) => (+target === 15 ? [10] : [15, 20, 25]); // `hasta` siempre menor al objetivo
  const trPyhSummary = () => { const c = S.pyh; return c.on ? `desde ${c.from} (${c.when === 'both' ? 'cuando los dos llegan' : 'cuando alguno llega'}) hasta ${c.to} · ${c.score === 'sum' ? 'se suman los puntos' : 'solo la diferencia'}` : 'no'; };
  function trTarget(v) { // al cambiar el objetivo, `hasta` se ajusta si ya no corresponde
    window.tg = v;
    if (S.pyh && S.pyh.active && !trToOpts(v).includes(S.pyh.to)) call('pyh', { key: 'to', value: trToOpts(v).slice(-1)[0] }); else render();
  }
  function trPyhBlock() {
    if (S.n < 4) return '';
    const c = S.pyh, f = (key, label, opts) => `<label class="tr-pf"><span>${label}</span><select onchange="trPyh('${key}',this.value)">${opts.map(([v, t]) => `<option value="${v}" ${String(c[key]) === String(v) ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`;
    const tos = trToOpts(window.tg || 30);
    return `<div class="tr-pyh box"><b>⚔️<span class="tr-dt"> Punta y hacha</span></b><small>Manos de duelos 1 contra 1, una por pareja</small>
      ${f('on', 'Modo', [['false', 'No'], ['true', 'Sí']])}
      ${c.on ? f('from', 'Desde', [[5, '5 puntos'], [6, '6 puntos'], [10, '10 puntos']]) + f('when', 'Cuándo', [['any', 'Llega un equipo'], ['both', 'Llegan los dos']]) + f('to', 'Hasta', tos.map((x) => [x, x + ' puntos'])) + f('score', 'Puntos', [['sum', 'Se suman'], ['diff', 'Solo la diferencia']]) : ''}</div>`;
  }
  function trPyh(key, v) { call('pyh', { key, value: key === 'on' ? v === 'true' : /^\d+$/.test(v) ? +v : v }); }
  function renderTrucoLobby(app) {
    const joined = S.you >= 0;
    const tname = (t) => S.tn[t] || `Equipo ${t + 1}`;
    const col = (t) => `<div class="box" style="flex:1;text-align:center"><b>${esc(tname(t))}</b><br>${S.players.filter((p) => p.team === t).map((p) => esc(p.name) + (p.online ? '' : ' 💤')).join('<br>') || '—'}${S.host ? `<br><button class="sec sm" style="margin-top:6px" onclick="trCall('addbot',{t:${t}})">+ Bot</button>${S.players.some((p) => p.bot && p.team === t) ? ` <button class="sec sm" style="margin-top:6px" onclick="trCall('rmbot',{t:${t}})">− Bot</button>` : ''}` : ''}</div>`;
    let a = '', b = '';
    if (!joined) a += S.phase !== 'lobby' ? `<div class="box idle">Hay una partida en curso. Esperá a que termine.</div>` : `<div class="idle">Entrando…</div>`;
    a += `<div class="me">Jugadores (${S.n}/6)</div><div class="row" style="flex-wrap:nowrap">${col(0)}${col(1)}</div>`;
    if (joined) {
      const c0 = S.players.filter((p) => p.team === 0).length, c1 = S.n - c0, okTeams = c0 === c1 && S.n >= 2;
      a += `<button class="sec" onclick="trCall('team')">Cambiar de equipo</button>
        <div class="row"><input id="t0" style="flex:1" placeholder="Nombre equipo 1" value="${esc(S.tn[0])}" onchange="trCall('teamname',{t:0,name:this.value})"><input id="t1" style="flex:1" placeholder="Nombre equipo 2" value="${esc(S.tn[1])}" onchange="trCall('teamname',{t:1,name:this.value})"></div>`;
      if (S.host) {
        const bets = [0, 10, 50, 100, 500, 1000]; if (!bets.includes(S.bet)) bets.push(S.bet);
        b += `<select id="tg" onchange="trTarget(this.value)"><option value="30">A 30 puntos</option><option value="15" ${window.tg === '15' ? 'selected' : ''}>A 15 puntos</option></select>
        <select onchange="trCall('pace',{value:this.value})" title="Ritmo de los bots y del reparto">${[['fast', 'Rápido · bots ~1,5 s'], ['normal', 'Normal · bots ~3,5 s'], ['slow', 'Animado · bots ~5 s']].map(([k, t]) => `<option value="${k}" ${k === S.pace ? 'selected' : ''}>Ritmo: ${t}</option>`).join('')}</select>
        <select onchange="trCall('bet',{amount:+this.value})">${bets.map((x) => `<option value="${x}" ${x === S.bet ? 'selected' : ''}>${x ? `Apuesta: 🪙 ${fmt(x)} c/u` : 'Sin apuesta'}</option>`).join('')}</select>
        ${trPyhBlock()}
        <button onclick="trCall('start',{target:+$('tg').value})" ${okTeams ? '' : 'disabled'}>Empezar (${okTeams ? c0 + ' vs ' + c1 : 'equipos desparejos'})</button>`;
      } else b += `<div class="box idle">${S.bet ? `Apuesta: 🪙 ${fmt(S.bet)} c/u<br>` : ''}Ritmo: ${{ fast: 'Rápido', normal: 'Normal', slow: 'Animado' }[S.pace]}<br>${S.pyh && S.pyh.active ? `Punta y hacha: ${trPyhSummary()}<br>` : ''}Esperando que el host empiece…</div>`;
      b += `<button class="sec" onclick="leaveTruco()">Salir</button>`;
    } else b += `<button class="sec" onclick="home()">Inicio</button>`;
    app.innerHTML = hdr(S.balance) + `<div class="lobby">${ttl('🃏', 'Truco')}<div class="lsplit"><div class="la">${a}</div><div class="lb">${b}</div></div></div>`;
  }
  async function leaveTruco() { const j = await call('leave'); if (j) home(); }

  registerGame({
    k: 'truco', cls: 'truco', ic: '🃏', t: 'Truco', d: '1v1, 2v2 o 3v3 · con apuesta y bots', go: 'enterTruco()',
    screen: trucoScreen, poll: trucoPoll,
    manual: {
      ic: '🃏', t: 'Truco', s: [
        { h: 'Objetivo', p: [
          'Llegar primero a 15 o 30 puntos (lo elige el host al empezar). Se juega 1 contra 1, 2 contra 2 o 3 contra 3. Los equipos tienen que ser parejos; los bots (🤖) pueden completar equipos.',
          'Baraja española de 40 cartas (sin 8, 9 ni comodines). Cada jugador recibe 3 cartas. No se juega con flor.'] },
        { h: 'Cómo se juega una mano', p: [
          'Cada mano tiene hasta 3 bazas. En cada baza cada jugador tira una carta y gana la más alta; quien la gana empieza la siguiente. Gana la mano el equipo que gane 2 bazas.',
          'El "mano" es quien juega primero; va rotando en cada mano.',
          'Parda (empate de cartas en una baza): si la primera es parda, gana quien gane la segunda; si la segunda también es parda, decide la tercera; si todas son pardas, gana el equipo del mano. Si ganaste la primera y la segunda es parda, ganás la mano. Si cada equipo ganó una baza y la tercera es parda, gana quien ganó la primera.'] },
        { h: 'Valor de las cartas (de mayor a menor)', tbl: [
          ['1º', 'Ancho de espada (1 de espada)'], ['2º', 'Ancho de basto (1 de basto)'], ['3º', '7 de espada'], ['4º', '7 de oro'],
          ['5º', 'Todos los 3'], ['6º', 'Todos los 2'], ['7º', '1 de oro y 1 de copa (los "falsos")'], ['8º', 'Todos los 12'],
          ['9º', 'Todos los 11'], ['10º', 'Todos los 10'], ['11º', '7 de copa y 7 de basto'], ['12º', 'Todos los 6'], ['13º', 'Todos los 5'], ['14º', 'Todos los 4']] },
        { h: 'Truco, Retruco y Vale cuatro', p: [
          'Truco vale 2 puntos, Retruco 3 y Vale cuatro 4. Sin canto, la mano vale 1.',
          'Quien recibe el canto puede: Quiero (se juega por esos puntos), No quiero (el que cantó suma el valor anterior: 1 por un Truco, 2 por un Retruco, 3 por un Vale cuatro) o subir al canto siguiente.',
          'Solo puede subir el equipo que dijo "quiero" al canto anterior. Si cantaste vos, no podés volver a subir hasta que el rival lo haga.',
          'Se canta en tu turno.'] },
        { h: 'Envido', p: [
          'Se juega durante la primera baza, antes de que todos hayan tirado su primera carta. Los cantos son Envido (2 puntos), Real Envido (3) y Falta Envido (los puntos que le faltan al que va ganando para llegar a la meta, mínimo 1).',
          'Subidas permitidas: Envido puede repetirse hasta 2 veces y subirse a Real o Falta; Real solo sube a Falta; Falta no se sube.',
          'No quiero: quien cantó suma 1 punto si fue un solo canto; si hubo subidas, suma lo que valían, juntos, los cantos anteriores (ej.: Envido + Envido + Real y no quiero: 4 puntos).',
          'Tantos: con dos cartas del mismo palo valen 20 + la suma de ambas (las figuras 10, 11 y 12 valen 0). Si no tenés dos del mismo palo, valés la carta más alta (las figuras valen 0). Se cuentan las cartas originales de la mano aunque ya las hayas tirado.',
          'Gana el equipo con el mejor tanto individual. Si hay empate, gana el primero en orden de juego a partir del mano.'] },
        { h: 'Envido en mesas de 4 y 6: los "pies"', p: [
          'Con 4 o 6 jugadores el envido lo cantan solo los dos últimos en jugar la mano, los "pies": con 4, el 3º y el 4º contando desde el mano de esa mano; con 6, el 5º y el 6º. Como los asientos alternan equipos, hay un pie de cada equipo.',
          'Cantar envido (o real, o falta) sigue siendo en tu turno y antes de terminar la primera baza, pero solo si sos pie. Lo responde (quiero, no quiero o subir) únicamente el pie del equipo rival; el resto no ve esas opciones y el cartel dice quién responde. Si subís, responde el pie del otro equipo.',
          'El truco, el retruco y el vale cuatro no cambian: los canta cualquiera en su turno y los responde cualquier rival. Con 2 jugadores tampoco cambia nada.'] },
        { h: 'El envido "va primero"', p: [
          'Si te cantan Truco (solo el primer canto, no Retruco ni Vale cuatro) y todavía no se jugó la primera baza, podés responder cantando Envido antes de contestar el truco (con 4 o 6 jugadores, solo si sos pie). Una vez aceptado el truco ya no se puede cantar envido.'] },
        { h: 'Mano cortada', p: [
          'Si ya es imposible que cambie el resultado, la mano se corta ahí nomás y los que faltaban no juegan su carta. Se decide solo con lo que ya se vio en la mesa en esa mano, nunca con las cartas que nadie mostró: así no se filtra quién tiene qué.',
          'La baza en juego es segura cuando su carta más alta le gana a todas las cartas que todavía no salieron (las de los demás, las tuyas sin jugar y el mazo cuentan como "podrían existir"), sin empate de poder entre equipos distintos, y además con ese ganador la mano ya queda decidida. Ejemplo: ganaste la 1ª baza con el 1 de espadas y en la 2ª tirás el 1 de basto: nadie puede ganarte, y la mano se corta. Si en cambio tirás el 7 de espadas y el 1 de basto no salió, no se corta (alguien podría tenerlo).',
          'Se cobran los puntos de siempre (1, o los del truco, retruco o vale cuatro aceptado) y el envido ya jugado no cambia. El primer 1 de espadas en la 1ª baza no corta, porque todavía no decide la mano.'] },
        { h: 'Punta y hacha (modo opcional, 2 contra 2 y 3 contra 3)', p: [
          'En las manos de punta y hacha cada jugador se enfrenta 1 contra 1 con un rival. Es una variante que cambia según la región; acá es opcional y se configura. El host la elige en el lobby (solo con 4 o 6 jugadores; por defecto está apagada y el juego es el de siempre).',
          'Duelos: uno por pareja (2 en 2 contra 2, 3 en 3 contra 3), uno atrás del otro. Cada duelo es una mano completa de 1 contra 1 (3 cartas cada uno, con truco, retruco, vale cuatro, envido —en el duelo cantan los dos— y mazo). Parejas: con 4, (1º y 2º asiento) y (3º y 4º); con 6, los que se sientan enfrentados. Empieza el duelista que viene primero desde el mano de la mesa. Los demás miran: ven las cartas jugadas, pero no tienen cartas ni opciones.',
          'Los puntos de los duelos no tocan el marcador: se acumulan, y cuando termina el último duelo se aplican. Recién ahí se puede ganar la partida. El falta envido usa el objetivo menos el puntaje más alto del marcador.'], tbl: [
          ['Desde (5, 6 o 10)', 'Con cuántos puntos arranca el modo'],
          ['Cuándo', 'Llega un equipo: alcanza con que uno llegue al "desde". Llegan los dos: los dos equipos tienen que llegar.'],
          ['Hasta (múltiplos de 5, menor al objetivo)', 'Se juegan duelos mientras el puntaje más alto sea menor que este valor. A 30: 15, 20 o 25; a 15: 10.'],
          ['Puntos', 'Se suman: cada equipo suma lo que ganó en los duelos. Solo la diferencia: se le suma solo la diferencia al equipo que sumó más (si empatan, nadie suma).'],
          ['Alternancia', 'Una vez cumplida la condición, las manos alternan: punta y hacha, normal, punta y hacha, normal… (la primera es de duelos) hasta llegar al "hasta".']] },
        { h: 'Irse al mazo', p: ['En tu turno podés irte al mazo: abandonás la mano y el equipo rival suma los puntos que estaban en juego (1 si no hubo truco; 2, 3 o 4 según el truco aceptado).'] },
        { h: 'Puntaje y fin de la partida', p: ['Los puntos se acumulan corridos (sin "malas" ni "buenas"). Gana el primer equipo que llega a 15 o 30. Si pasa del límite también gana.'] },
        { h: 'Cómo se juega una carta', p: [
          'Tocá una carta y mantenela: se levanta. Soltala sin moverla (toque corto) para jugarla. Para jugarla arrastrándola, llevala hacia arriba (a la mesa). Si te arrepentís, arrastrala hacia abajo y soltala sin llegar a la mesa.',
          'El marcador muestra los puntos con fósforos agrupados de a cinco.'] },
        { h: 'Ritmo y voces', p: [
          'El host elige el ritmo en el lobby: Rápido (esperas cortas), Normal o Animado (los bots piensan más y el reparto de la mano siguiente tarda un poco más), para que la partida no pase volando.',
          'Cada canto se dice en voz alta (¡Truco!, ¡Quiero!, Me voy al mazo…) con la voz de tu celular. Podés bajarla o apagarla sin tocar los efectos desde el botón 🔊.'] },
        { h: 'Apuestas en el truco', p: [
          'El host puede fijar una apuesta por jugador en el lobby. Se descuenta al empezar. Cada humano del equipo ganador cobra el doble de lo que puso.',
          'Contra bots se gana o se pierde 1 vez la apuesta (los bots son "la casa" y no tienen saldo).',
          'Si el host termina la partida a medias, se devuelven todas las apuestas.'] },
        { h: 'Se puede', ok: [
          'Cantar envido en la primera baza y subirlo (en mesas de 4 y 6, solo si sos pie).',
          'Cantar truco en tu turno y subirlo si aceptaste el anterior.',
          'Irte al mazo en tu turno.',
          'Cambiar de equipo y ponerle nombre a los equipos en el lobby.',
          'Agregar o quitar bots (solo el host, en el lobby).',
          'Reiniciar la mano (🔄): se reparte de nuevo y se pierde lo jugado, sin sumar puntos. Cualquier jugador puede, pensado para arreglar errores.',
          'Terminar la partida (solo el host): se devuelven las apuestas.',
          'Reconectarte: si cerrás la app volvés a la partida desde el inicio.'] },
        { h: 'No se puede', no: [
          'Jugar una carta fuera de tu turno.',
          'Cantar envido una vez terminada la primera baza o con el truco ya aceptado.',
          'Cantar o responder un envido en mesas de 4 y 6 si no sos pie (el 3º y 4º con 4 jugadores; el 5º y 6º con 6).',
          'Activar la punta y hacha con 2 jugadores, con la partida en curso o sin ser host.',
          'Subir un canto que hiciste vos o responder uno de tu propio equipo.',
          'Cantar flor: no existe en esta versión.',
          'Empezar con equipos desparejos (1v1, 2v2 o 3v3).',
          'Pasar de 6 jugadores en total.',
          'Unirte con la partida ya empezada, ni salirte a mitad (solo el host puede terminarla).',
          'Empezar la partida si algún jugador no tiene saldo para cubrir la apuesta.'] },
        { h: 'Glosario', tbl: [
          ['Mano', 'El jugador que abre la baza; rota en cada mano'], ['Baza', 'Una ronda en la que cada uno tira una carta'],
          ['Parda', 'Empate de cartas en una baza'], ['Tanto', 'Los puntos de envido de una mano'], ['Mazo', 'Abandonar la mano'], ['Ancho', 'El 1']] },
      ],
    },
  });
  window.trCall = call; window.trTarget = trTarget; window.trPyh = trPyh; window.trMenu = trMenu; window.trAct = trAct; window.leaveTruco = leaveTruco;
})();
