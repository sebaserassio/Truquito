// Uno (cliente). Se carga vía /games.js. Todo vive en una IIFE; solo se exponen las funciones usadas desde onclick.
// El DOM de la partida se arma UNA vez (esqueleto) y después solo se actualizan partes: las cartas vuelan en una capa fija (#ufx)
// con Web Animations (solo transform/opacity). Las animaciones nunca bloquean el juego: el estado se aplica ya y las cartas
// "en vuelo" solo ocultan el destino hasta aterrizar (con tope de seguridad).
(function () {
  let U = null, picking = null, deadline = 0, lastMsg = 0, timer = 0, prevMine = false, prevUno = '', lastSay = null;
  let built = false, R = {}, handEls = new Map(), seatEls = [], pile = [], sel = null, nFly = 0, deckLayers = -1, handSorted = [], pendN = 0, scattered = false, handStep = 99;
  const myFly = new Map(), liveAnims = new Set();
  let RO = null;
  const RM = window.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  const canAnim = () => !RM.matches && !document.hidden;
  const CN = { r: 'Rojo', y: 'Amarillo', g: 'Verde', b: 'Azul' };
  const call = (a, extra = {}) => api('/g/uno/act', { a, ...extra });
  const rnd = (a, b) => a + Math.random() * (b - a);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const COL = { r: '#e1342a', y: '#f7c61b', g: '#2fae4b', b: '#1f7bd8' };

  // ---------- íconos (sprite SVG) ----------
  const ARC = (a0, a1, r, w, op) => { const p = (a) => [Math.cos(a * Math.PI / 180) * r, Math.sin(a * Math.PI / 180) * r].map((x) => x.toFixed(1)).join(' '); return `<path d="M${p(a0)}A${r} ${r} 0 0 1 ${p(a1)}" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" opacity="${op}"/>`; };
  const HEAD = (a, r) => { const t = a * Math.PI / 180, c = Math.cos(t), sn = Math.sin(t), tx = -sn, ty = c, px = c * r, py = sn * r; // punta tangente al círculo
    const f = (x, y) => x.toFixed(1) + ' ' + y.toFixed(1);
    return `<path d="M${f(px + tx * 19, py + ty * 19)}L${f(px - tx * 7 + c * 17, py - ty * 7 + sn * 17)}L${f(px - tx * 7 - c * 17, py - ty * 7 - sn * 17)}Z" fill="currentColor" stroke="currentColor" stroke-width="3" stroke-linejoin="round"/>`; };
  const ringSvg = () => {
    let g = '';
    for (const base of [-120, 60]) { g += ARC(base, base + 40, 80, 13, .28) + ARC(base + 40, base + 80, 80, 13, .6) + ARC(base + 80, base + 112, 80, 13, 1); g += HEAD(base + 112, 80); }
    return `<svg viewBox="-110 -110 220 220" class="udring"><g>${g}</g></svg>`;
  };
  const SPRITE = `<svg id="usprite" width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
    <symbol id="u-skip" viewBox="0 0 100 100"><circle cx="50" cy="50" r="31" fill="none" stroke="currentColor" stroke-width="13"/><path d="M28 72 72 28" stroke="currentColor" stroke-width="13" stroke-linecap="round"/></symbol>
    <symbol id="u-rev" viewBox="0 0 100 100"><g transform="rotate(-38 50 50) translate(6 6) scale(.88)" fill="currentColor" stroke="currentColor" stroke-width="6" stroke-linejoin="round"><path d="M12 20H52V9L88 26 52 43V32H12Z"/><path d="M88 68H48V57L12 74 48 91V80H88Z"/></g></symbol>
    <symbol id="u-d2" viewBox="0 0 100 100"><g stroke="#0006" stroke-width="3" fill="currentColor"><rect x="17" y="30" width="40" height="56" rx="7" transform="rotate(-13 37 58)"/><rect x="43" y="14" width="40" height="56" rx="7" transform="rotate(11 63 42)"/></g></symbol>
    <symbol id="u-d4" viewBox="0 0 100 100"><g stroke="#fff" stroke-width="3.5"><rect x="38" y="18" width="25" height="44" rx="5" transform="rotate(-30 50 80)" fill="${COL.b}"/><rect x="38" y="18" width="25" height="44" rx="5" transform="rotate(-10 50 80)" fill="${COL.g}"/><rect x="38" y="18" width="25" height="44" rx="5" transform="rotate(10 50 80)" fill="${COL.y}"/><rect x="38" y="18" width="25" height="44" rx="5" transform="rotate(30 50 80)" fill="${COL.r}"/></g></symbol>
  </defs></svg>`;
  if (!document.getElementById('usprite')) (document.body || document.documentElement).insertAdjacentHTML('beforeend', SPRITE);
  const ico = (n) => `<svg viewBox="0 0 100 100" aria-hidden="true"><use href="#u-${n}"/></svg>`;

  // ---------- cartas ----------
  function ucard(c, cls = '') {
    const v = c.v;
    const corner = v === 'skip' ? ico('skip') : v === 'rev' ? ico('rev') : v === 'draw2' ? '+2' : v === 'wild4' ? '+4' : v === 'wild' ? '<i class="wdot"></i>' : v;
    const mid = v === 'skip' ? ico('skip') : v === 'rev' ? ico('rev') : v === 'draw2' ? ico('d2') : v === 'wild4' ? ico('d4') : v === 'wild' ? '' : v;
    return `<div class="ucard c-${c.c} v-${v} ${cls}" data-id="${c.id}"><i class="ob"></i><b class="mid">${mid}</b><span class="ci tl">${corner}</span><span class="ci br">${corner}</span></div>`;
  }
  const uback = (cls = '') => `<div class="ucard back ${cls}"><i class="ob"></i><b class="mid">UNO</b></div>`;
  const CRANK = { r: 0, y: 1, g: 2, b: 3, w: 4 }, VRANK = { skip: 10, rev: 11, draw2: 12, wild: 20, wild4: 21 };
  const sortHand = (h) => h.slice().sort((a, b) => CRANK[a.c] - CRANK[b.c] || (VRANK[a.v] || +a.v) - (VRANK[b.v] || +b.v));
  const mk = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };

  window.enterUno = function () {
    U = null; picking = null; prevMine = false; prevUno = ''; joinTried = false; lastSay = null; built = false; sel = null; pile = []; scattered = false;
    Voice.reset('uno'); myFly.clear(); clearFx();
    screen = 'uno'; render();
    openStream('uno', '/g/uno/events?id=' + id, apply);
    clearInterval(timer); timer = setInterval(tick, 250);
  };
  const inGame = () => !!(U && U.joined && U.phase !== 'lobby');

  // ---------- mensajes del server ----------
  function apply(d) {
    lastMsg = performance.now();
    const prev = U; U = d;
    deadline = d.left != null ? performance.now() + d.left : 0;
    if (!d.joined && d.phase === 'lobby' && !joinTried) { joinTried = true; api('/g/uno/act', { a: 'join' }); }
    Voice.feed('uno', d.say);
    if (d.phase !== 'playing') picking = null;
    if (!inGame()) { render(); return; }
    const ev = prev && built && prev.phase !== 'lobby' ? diff(prev, d) : prev && prev.phase === 'lobby' && d.phase === 'playing' ? { deal: true, draws: [], says: [] } : null;
    update(ev, prev);
    if (prev) {
      const mine = d.you >= 0 && d.turn === d.you;
      if (mine && !prevMine && d.phase === 'playing') { Snd.tick(0.08); Snd.vib(70); if (R.hand) focusPlayable(); }
      prevMine = mine;
      const unoNow = d.players.filter((p) => p.uno).map((p) => p.name).join('|');
      if (unoNow && unoNow !== prevUno) Snd.bell();
      prevUno = unoNow;
      if (d.phase === 'over' && prev.phase !== 'over' && d.final) {
        const won = d.you >= 0 && d.players[d.you].name === d.final.winner;
        later(ev && ev.play && canAnim() ? 520 : 0, () => { if (won) { Snd.bigwin(); Snd.vib([60, 40, 60, 40, 160]); celebrate(d.final.paid ? 40 : 24); } else Snd.lose(); winFx(); });
      }
    }
  }
  async function poll() {
    if (performance.now() - lastMsg < 2500) return;
    const r = await fetch('/g/uno/state?id=' + id, { cache: 'no-store' });
    apply(await r.json());
  }
  const later = (ms, fn) => (ms > 0 ? setTimeout(() => { if (screen === 'uno') fn(); }, ms) : fn());

  // ¿qué pasó entre el mensaje anterior y este? (el server no manda eventos: se deducen de las diferencias)
  function diff(prev, d) {
    const ev = { play: null, draws: [], says: [], take: false, caught: -1 };
    if (prev.phase === 'playing') {
      if (d.top && prev.top && d.top.id !== prev.top.id) ev.play = { who: prev.turn, card: d.top };
      d.players.forEach((p, k) => { const pn = prev.players[k] ? prev.players[k].n : p.n; if (p.n > pn) ev.draws.push({ k, n: p.n - pn, from: pn }); });
      ev.take = !!(prev.pend && !d.pend && !ev.play);
      if (!ev.play && ev.draws.length === 1 && ev.draws[0].n === 2 && !ev.take && d.players[ev.draws[0].k].n >= 2 && prev.turn === d.turn) ev.caught = ev.draws[0].k;
    }
    if (lastSay != null) ev.says = (d.say || []).filter((x) => x.n > lastSay);
    if (ev.play && ev.play.who === d.you && !myFly.has(ev.play.card.id)) { const el = handEls.get(ev.play.card.id); ev.play.src = el ? el.getBoundingClientRect() : null; }
    return ev;
  }

  // ---------- interacción ----------
  const step = () => handStep;
  window.unoTap = function (cid) {
    if (!U || U.phase !== 'playing' || myFly.has(cid)) return;
    const c = U.hand.find((x) => x.id === cid); if (!c) return;
    if (step() < 32 && sel !== cid) { sel = cid; Snd.click(); layoutHand(); return; } // mano apretada: primer toque levanta, segundo juega
    if (U.turn !== U.you) { Snd.click(); return toast('Todavía no es tu turno'); }
    if (!U.playable.includes(cid)) { Snd.click(); return toast(U.pend ? `Hay +${U.pend.n} pendiente: respondé con un +2/+4 permitido o robá ${U.pend.n}` : c.v === 'wild4' ? 'El +4 solo se juega si no tenés cartas del color actual' : U.drawn ? 'Solo podés jugar la carta que robaste, o pasar' : 'Esa carta no se puede jugar'); }
    if (c.c === 'w') { picking = cid; Snd.click(); showPick(); return; }
    playCard(cid);
  };
  function playCard(cid, color) {
    sel = null; Snd.vib(14);
    startMyFlight(cid);
    call('play', color ? { card: cid, color } : { card: cid }).then((j) => { if (!j) cancelMyFlight(cid); });
  }
  window.unoColor = function (col) { const cid = picking; picking = null; hidePick(); if (cid) { Snd.click(); playCard(cid, col); } };
  window.unoCancelPick = function () { picking = null; hidePick(); };
  window.unoDraw = function () { Snd.click(); Snd.vib(10); call('draw'); };
  window.unoPass = function () { Snd.click(); call('pass'); };
  window.unoUno = function () { Snd.bell(); Snd.vib(40); call('uno'); };
  window.unoCatch = function () { Snd.chip(); call('catch'); };
  window.unoLeave = async function () { const j = await call('leave'); if (j) { clearInterval(timer); clearFx(); home(); } };

  // ---------- lobby ----------
  const RULES = [
    ['s2', 'Apilar +2', 'Se responde un +2 con otro +2 y el castigo se suma'],
    ['s4', 'Apilar +4', 'Se responde un +4 con otro +4'],
    ['cross', 'Cruzar +2 y +4', 'Un +4 sobre un +2, y un +2 sobre un +4'],
    ['any4', '+4 libre', 'Jugar el +4 aunque tengas cartas del color actual'],
  ];
  const PACES = [['fast', 'Rápido'], ['normal', 'Normal'], ['slow', 'Animado']];
  const PACE_HINT = { fast: 'bots ~1,3 s', normal: 'bots ~2,6 s', slow: 'bots ~4 s' };
  const rulesTxt = window.unoRulesTxt = () => { const on = RULES.filter((r) => U.rules[r[0]]).map((r) => r[1]); return on.length ? on.join(' · ') : 'oficiales'; };
  window.unoRule = (k, v) => call('rules', { key: k, value: v });
  window.unoSet = (a, v) => call(a, a === 'bots' ? { n: v } : a === 'pace' ? { value: v } : { amount: v });
  window.call_uno = (a) => call(a);
  const LOGO_CARDS = [{ c: 'r', v: '7' }, { c: 'y', v: 'skip' }, { c: 'w', v: 'wild' }, { c: 'g', v: 'draw2' }, { c: 'b', v: 'rev' }];

  function lobby(app) {
    let a = '', b = '';
    if (!U.joined) b = U.phase !== 'lobby' ? `<div class="box idle">Hay una partida en curso. Esperá a que termine.</div><button class="sec" onclick="home()">Inicio</button>` : `<div class="idle">Entrando…</div>`;
    else {
      const slots = 10 - U.players.length;
      a = `<div class="box ulist"><b>Jugadores (${U.players.length}${U.bots ? ' + ' + U.bots + ' 🤖' : ''}/10)</b>${U.players.map((p, k) => `<div class="upl"><i style="--uc:${['#e1342a', '#f7c61b', '#2fae4b', '#1f7bd8'][k % 4]}"></i>${esc(p.name)}${p.online ? '' : ' 💤'}${k === 0 ? ' <small>host</small>' : ''}</div>`).join('')}${U.bots ? `<div class="upl bot"><i></i>${U.bots} bot${U.bots > 1 ? 's' : ''} de la casa</div>` : ''}</div>
        <div class="box" style="text-align:center;font-size:13px">Sé el primero en quedarte sin cartas. Cantá <b>UNO</b> cuando te quede una, o te cazan y robás 2.${U.bet ? `<br>Pozo: 🪙 ${fmt(U.pot)}` : ''}</div>`;
      if (U.host) {
        const bets = [0, 10, 50, 100, 500, 1000]; if (!bets.includes(U.bet)) bets.push(U.bet);
        b = `<div class="usel2"><select onchange="unoSet('bots',+this.value)">${Array.from({ length: slots + 1 }, (_, k) => `<option value="${k}" ${k === U.bots ? 'selected' : ''}>${k ? k + ' bot' + (k > 1 ? 's' : '') + ' 🤖' : 'Sin bots'}</option>`).join('')}</select>
          <select onchange="unoSet('bet',+this.value)">${bets.map((x) => `<option value="${x}" ${x === U.bet ? 'selected' : ''}>${x ? `Apuesta 🪙 ${fmt(x)}` : 'Sin apuesta'}</option>`).join('')}</select></div>
          <select onchange="unoSet('pace',this.value)" title="Ritmo de los bots">${PACES.map(([k, t]) => `<option value="${k}" ${k === U.pace ? 'selected' : ''}>Ritmo: ${t} · ${PACE_HINT[k]}</option>`).join('')}</select>
          <div class="rules"><b>Reglas de la casa</b>${RULES.map(([k, t, d]) => `<button class="rule ${U.rules[k] ? 'on' : ''}" onclick="unoRule('${k}',${!U.rules[k]})"><span>${t}<small>${d}</small></span><i>${U.rules[k] ? 'Sí' : 'No'}</i></button>`).join('')}</div>
          <button onclick="call_uno('start')" ${U.players.length + U.bots >= 2 ? '' : 'disabled'}>${U.players.length + U.bots >= 2 ? 'Empezar' : 'Sumá un jugador o un bot'}</button>`;
      } else b = `<div class="box idle">${U.bet ? `Apuesta: 🪙 ${fmt(U.bet)} c/u<br>` : ''}Reglas de la casa: ${rulesTxt()}<br>Ritmo: ${PACES.find((x) => x[0] === U.pace)[1]}<br>Esperando que el host empiece…</div>`;
      b += `<button class="sec" onclick="unoLeave()">Salir</button>`;
    }
    app.innerHTML = hdr(U.balance) + `<div class="lobby ulobby"><div class="ulogo"><div class="ufanl">${LOGO_CARDS.map((c, k) => ucard({ ...c, id: 'lg' + k }, 'lg')).join('')}</div><h1 class="ttl"><span class="uno-logo">UNO</span></h1></div><div class="lsplit"><div class="la">${a}</div><div class="lb">${b}</div></div></div>`;
  }

  // ---------- esqueleto de la partida ----------
  function build(app) {
    clearFx();
    app.innerHTML = hdr(U.balance) + `<div class="split uno" id="uroot"><div class="sa">
      <div class="utable" id="utable" style="--cc:var(--u-${U.color})">
        <div class="uboard"><div class="udisk"></div><div class="uaura"></div><div class="udirw ${U.dir > 0 ? 'cw' : 'ccw'}" id="udirw">${ringSvg()}</div><div class="uwave" id="uwave"></div></div>
        <div class="uopps" id="uopps"></div>
        <div class="upiles">
          <div class="upile"><div class="ushad"></div><div class="ustack" id="udeckst"></div><button class="udeck" id="udeck" onclick="unoDraw()" title="Robar">${uback('dk')}<span class="dn" id="udn"></span></button></div>
          <div class="upile udisc" id="udisc"><div class="ushad"></div><div class="uhalo"></div><div class="ustack" id="ustack"></div><div class="uring" id="uring"></div><b class="upend" id="upend"></b></div>
        </div>
        <div class="ucoltag" id="ucoltag"></div><button class="urules sec sm" id="urules" onclick="toast('Reglas de la casa: ' + unoRulesTxt())" style="display:none">📋 Reglas</button>
        <div class="uscat" id="uscat"></div>
        <div class="ustat"><div id="unost"></div><div class="bar"><i id="unobar"></i></div><small id="unolog"></small></div>
        <div id="uover"></div>
      </div></div>
      <div class="sb"><div class="dock udock"><div class="ubtns" id="ubtns"></div><div class="uhand" id="uhand"><div class="uhin" id="uhin"></div></div></div></div>
      <div class="upick" id="upick" onclick="if(event.target===this)unoCancelPick()"><div class="uph serif">Elegí el color</div><div class="uwheel">${['r', 'y', 'g', 'b'].map((c) => `<button class="ucolb c-${c}" onclick="unoColor('${c}')"><span>${CN[c]}</span></button>`).join('')}<i class="uhub"><b>UNO</b></i></div><button class="sec sm" onclick="unoCancelPick()">Cancelar</button></div></div>`;
    const IDS = { table: 'utable', opps: 'uopps', deckst: 'udeckst', deck: 'udeck', dn: 'udn', disc: 'udisc', stack: 'ustack', ring: 'uring', pend: 'upend', coltag: 'ucoltag', scat: 'uscat', st: 'unost', bar: 'unobar', log: 'unolog', over: 'uover', btns: 'ubtns', hand: 'uhand', hin: 'uhin', pick: 'upick', dirw: 'udirw', wave: 'uwave', rules: 'urules' };
    for (const k in IDS) R[k] = $(IDS[k]);
    R.btnsHtml = ''; R.overHtml = '';
    handEls = new Map(); seatEls = []; deckLayers = -1; handSorted = []; pile = []; pendN = 0; scattered = false; sel = null;
    if (!$('ufx')) { const f = document.createElement('div'); f.id = 'ufx'; document.body.appendChild(f); }
    R.fx = $('ufx');
    // Toque: la carta se resuelve con las coordenadas del dedo (pointerup), no con las del `click` sintetizado. Chrome en el celular "ajusta"
    // el click hacia el elemento tocable más cercano (hasta ~10 px) y con las cartas solapadas caía en la vecina.
    // Un arrastre horizontal (scroll de la mano) no cuenta como toque.
    let pd = null, up = null;
    // La carta levantada (rotada, escalada y subida) es dueña de su columna: se mapea el punto a las coordenadas locales de la carta
    // con la inversa de su transform (el rect envolvente no sirve: con la rotación del abanico deja una cuña sin cubrir en su borde de abajo).
    const inSelColumn = (el, x, y) => {
      const w = el.offsetWidth, h = el.offsetHeight, hr = R.hin.getBoundingClientRect(), t = getComputedStyle(el).transform;
      const v = new DOMMatrix(t === 'none' ? undefined : t).inverse().transformPoint(new DOMPoint(x - hr.left - w / 2, y - hr.top - h));
      const last = handSorted.length && handSorted[handSorted.length - 1].id === sel;
      return v.x + w / 2 >= -2 && v.x + w / 2 <= (last ? w : Math.min(handStep, w)) + 2 && v.y + h >= -2 && v.y + h <= h + w * .6;
    };
    const cardAt = (x, y) => {
      const e = document.elementFromPoint(x, y), c = e && e.closest('.ucard.hc'), s = sel && handEls.get(sel);
      if (s && c !== s && inSelColumn(s, x, y)) return s; // ese toque sigue siendo de la carta levantada
      return c && R.hin.contains(c) ? c : null;
    };
    R.hin.addEventListener('pointerdown', (e) => { pd = { x: e.clientX, y: e.clientY, s: R.hand.scrollLeft, id: e.pointerId }; });
    R.hin.addEventListener('pointercancel', () => { pd = null; });
    R.hin.addEventListener('pointerup', (e) => {
      const d = pd; pd = null;
      up = { x: e.clientX, y: e.clientY, t: performance.now(), tap: !!d && d.id === e.pointerId && Math.hypot(e.clientX - d.x, e.clientY - d.y) <= 10 && Math.abs(R.hand.scrollLeft - d.s) <= 3 };
    });
    R.hin.addEventListener('click', (e) => { // el efecto sigue ocurriendo en el click (el selector de color no puede aparecer antes y comerse el click)
      const q = up && performance.now() - up.t < 800 ? up : null; up = null;
      const el = q ? (q.tap ? cardAt(q.x, q.y) : null) : e.target.closest('.ucard.hc'); // sin eventos de puntero (teclado): el target
      if (el) unoTap(el.dataset.id);
    });
    if (RO) RO.disconnect(); RO = new ResizeObserver(() => { if (built) layoutHand(); }); RO.observe(R.hand);
    buildSeats();
    built = true;
  }
  function clearFx() { for (const a of liveAnims) { try { a.cancel(); } catch (e) {} } liveAnims.clear(); nFly = 0; const f = $('ufx'); if (f) f.innerHTML = ''; }

  function seatOrder() { // oponentes en orden de juego a partir de mí
    const n = U.players.length, me = U.you, out = [];
    for (let s = 1; s < n + (me < 0 ? 1 : 0); s++) { const k = me < 0 ? s - 1 : (me + s) % n; out.push(k); }
    return out;
  }
  function buildSeats() {
    const ord = seatOrder(), m = ord.length;
    R.opps.innerHTML = ''; seatEls = [];
    R.opps.className = 'uopps m' + Math.min(m, 9); R.table.classList.toggle('dense', m > 6);
    ord.forEach((k, i) => {
      const span = Math.min(214, 56 + m * 38), th = (90 + span / 2 - span * (i + 0.5) / m) * Math.PI / 180, ring = m > 6 && i % 2 ? 0.7 : 1;
      const x = (ring * Math.cos(th)).toFixed(3), y = (ring * Math.sin(th)).toFixed(3), u = (1.12 * (-1 + 2 * (i + 0.5) / m)).toFixed(3);
      const el = mk(`<div class="uopp" data-k="${k}" style="--ax:calc(50% + ${x} * var(--srx));--ay:calc(var(--scy) - ${y} * var(--sry));--bx:calc(50% + ${u} * var(--srx));--by:${i % 2 ? 'var(--yb)' : 'var(--ya)'}"><div class="ufan"></div><div class="uplate"><span class="un"></span><b class="uc"></b></div><div class="utimer"><i></i></div><span class="unob">¡UNO!</span></div>`);
      el.fanN = 0; R.opps.appendChild(el); seatEls[k] = el;
    });
  }
  function syncSeats(ev) {
    const A = canAnim();
    for (const k of seatOrder()) {
      const p = U.players[k], el = seatEls[k]; if (!el) continue;
      el.classList.toggle('turn', !!p.turn); el.classList.toggle('off', !p.online); el.classList.toggle('uno', !!p.uno); el.classList.toggle('win', U.phase === 'over' && U.final && U.final.winner === p.name);
      const nm = el.querySelector('.un'), tx = esc(p.name) + (p.auto ? ' ⚙️' : '');
      if (nm.dataset.t !== tx) { nm.dataset.t = tx; nm.innerHTML = tx; }
      el.querySelector('.uc').textContent = p.n;
      const want = Math.min(p.n, 7);
      if (want !== el.fanN) {
        const fan = el.querySelector('.ufan'), had = el.fanN;
        while (fan.children.length > want) fan.lastChild.remove();
        while (fan.children.length < want) { const i = document.createElement('i'); fan.appendChild(i); if (A && ev && (ev.deal || ev.draws.some((d) => d.k === k)) && fan.children.length > had) hold(i); }
        el.fanN = want;
        [...fan.children].forEach((c, i) => { const d = i - (want - 1) / 2; c.style.setProperty('--r', (d * (want > 4 ? 6 : 8)).toFixed(1) + 'deg'); c.style.setProperty('--x', (d * 0.125).toFixed(3)); c.style.setProperty('--y', (d * d * 0.008).toFixed(3)); });
      }
    }
  }

  // ---------- actualización ----------
  function refreshHdr() { const h = document.querySelector('#app > .hdr'); if (h) { const t = hdr(U.balance); if (h.outerHTML !== t) { const n = mk(t); h.replaceWith(n); } } }
  function update(ev, prev) {
    const app = $('app');
    if (!built || !$('uroot')) { built = false; build(app); }
    else if (!prev || prev.balance !== U.balance) refreshHdr();
    const A = canAnim();
    if (U.phase !== 'over' && scattered) { scattered = false; R.scat.innerHTML = ''; }
    const wasColor = R.table.dataset.col;
    R.table.style.setProperty('--cc', `var(--u-${U.color})`); R.table.dataset.col = U.color;
    R.dirw.classList.toggle('cw', U.dir > 0); R.dirw.classList.toggle('ccw', U.dir < 0);
    syncSeats(ev);
    syncDeck();
    const top = syncPile(ev);
    const added = syncHand(ev);
    syncUi();
    if (ev) launch(ev, top, added);
    else if (U.phase === 'over' && !scattered) winFx(true);
    for (const x of (U.say || [])) if (lastSay == null || x.n > lastSay) lastSay = Math.max(lastSay || 0, x.n);
    if (lastSay == null) lastSay = 0;
  }
  function syncDeck() {
    const n = U.deckN, layers = n <= 0 ? 0 : clamp(Math.ceil(n / 16), 1, 6);
    R.dn.textContent = n; R.deck.disabled = !U.canDraw; R.deck.classList.toggle('can', !!U.canDraw);
    if (layers !== deckLayers) { deckLayers = layers; R.deckst.innerHTML = Array.from({ length: layers }, (_, i) => `<i class="ul" style="--i:${layers - i}"></i>`).join(''); }
    R.deck.style.visibility = n <= 0 ? 'hidden' : '';
  }
  function syncPile(ev) {
    const t = U.top;
    if (!t) { pile = []; R.stack.innerHTML = ''; return null; }
    const last = pile[pile.length - 1];
    if (last && last.c.id === t.id) return null;
    const mf = myFly.get(t.id);
    pile.push({ c: t, rot: mf ? mf.rot : rnd(-17, 17), dx: rnd(-.05, .05), dy: rnd(-.04, .04) });
    if (pile.length > 4) pile.shift();
    R.stack.innerHTML = pile.map((p, i) => ucard(p.c, 'pc' + (i === pile.length - 1 ? ' top' : '')).replace('<div ', `<div style="--rot:${p.rot.toFixed(1)}deg;--dx:${p.dx.toFixed(3)};--dy:${p.dy.toFixed(3)};--n:${pile.length - 1 - i}" `)).join('');
    const el = R.stack.lastElementChild, entry = pile[pile.length - 1];
    if (canAnim() && ev && (ev.play || ev.deal)) hold(el);
    return { el, entry };
  }
  function syncHand(ev) {
    const list = sortHand(U.hand), keep = new Set(list.map((c) => c.id)), added = [];
    const myTurn = U.turn === U.you && U.phase === 'playing', A = canAnim();
    for (const [cid, el] of handEls) if (!keep.has(cid)) { el.remove(); handEls.delete(cid); if (sel === cid) sel = null; }
    for (const c of list) {
      let el = handEls.get(c.id);
      if (!el) {
        el = mk(ucard(c, 'hc')); el.style.transition = 'none'; R.hin.appendChild(el); handEls.set(c.id, el); added.push(el);
        if (A && ev && (ev.deal || ev.draws.some((d) => d.k === U.you))) hold(el);
      }
      const ok = U.playable.includes(c.id);
      el.classList.toggle('ok', myTurn && ok); el.classList.toggle('dim', myTurn && !ok);
    }
    handSorted = list;
    layoutHand();
    if (added.length) requestAnimationFrame(() => requestAnimationFrame(() => added.forEach((el) => (el.style.transition = ''))));
    return added;
  }
  function layoutHand() {
    if (!R.hand) return;
    const list = handSorted, n = list.length, W = R.hand.clientWidth;
    if (!W) return;
    const cw = handEls.size ? (handEls.values().next().value.offsetWidth || 62) : 62;
    const pad = 12, minStep = Math.max(22, cw * .36), maxStep = cw * .8;
    let st = n > 1 ? (W - 2 * pad - cw) / (n - 1) : 0, scroll = false;
    if (n > 1 && st < minStep) { st = minStep; scroll = true; }
    st = Math.min(st, maxStep);
    handStep = n > 1 ? st : 99;
    const total = n > 1 ? st * (n - 1) + cw : cw, inner = scroll ? total + 2 * pad : W, off = scroll ? pad : (W - total) / 2;
    R.hin.style.width = inner + 'px';
    R.hand.classList.toggle('sc', scroll);
    const k = scroll ? 0 : Math.min(3.4, 28 / Math.max(n, 1)), lift = cw * .26;
    list.forEach((c, i) => {
      const el = handEls.get(c.id); if (!el) return;
      const d = i - (n - 1) / 2, rot = d * k, y = scroll ? 0 : d * d * Math.min(.9, 14 / Math.max(n, 6)) * (cw / 62);
      const up = sel === c.id ? -lift * 1.5 : el.classList.contains('ok') ? -lift * .8 : 0;
      el.style.transform = `translate(${(off + i * st).toFixed(1)}px,${(lift * 1.8 + 10 + y + up).toFixed(1)}px) rotate(${rot.toFixed(2)}deg)${sel === c.id ? ' scale(1.1)' : ''}`;
      el._x = off + i * st; el.style.zIndex = sel === c.id ? 200 : i + 1;
      el.classList.toggle('sel', sel === c.id);
    });
  }
  function focusPlayable() { // con mano larga: llevar al primer jugable a la vista
    if (!R.hand.classList.contains('sc')) return;
    const f = handSorted.find((c) => U.playable.includes(c.id)); if (!f) return;
    const el = handEls.get(f.id); if (el) R.hand.scrollTo({ left: Math.max(0, el._x - 24), behavior: canAnim() ? 'smooth' : 'auto' });
  }
  function syncUi() {
    const me = U.you, myTurn = U.turn === me && U.phase === 'playing', cur = U.players[U.turn];
    R.hand.classList.toggle('mine', myTurn); R.hand.parentElement.classList.toggle('mine', myTurn);
    if (picking && !(myTurn && U.playable.includes(picking))) { picking = null; }
    if (!picking) hidePick();
    const lsh = (a, b) => `<span class="lg">${a}</span><span class="sh">${b}</span>`; // en horizontal bajo la mesa es chica: texto corto
    const status = U.phase === 'over' ? 'Fin de la partida' : myTurn ? (U.pend ? lsh(`⚠️ +${U.pend.n}: respondé con un +2/+4 o robá ${U.pend.n}`, `⚠️ +${U.pend.n}: respondé o robá`) : U.canPass ? lsh('👉 Jugá la carta que robaste o pasá', '👉 Jugá la robada o pasá') : '👉 Tu turno') : U.pend ? `+${U.pend.n} para ${esc(cur ? cur.name : '')}: puede responder` : `Juega ${esc(cur ? cur.name : '')}`;
    if (R.st.dataset.t !== status) { R.st.dataset.t = status; R.st.innerHTML = status; }
    R.st.parentElement.classList.toggle('mine', myTurn);
    R.log.textContent = U.log.length ? U.log[U.log.length - 1].replace(/^[^\p{L}\p{N}+¡]+/u, '') : '';
    R.coltag.innerHTML = `<i style="background:var(--u-${U.color})"></i>${CN[U.color]}<span>${U.dir > 0 ? '↻' : '↺'}</span>`;
    // castigo pendiente: el cartel crece al apilar
    const pn = U.pend ? U.pend.n : 0;
    R.pend.textContent = pn ? '+' + pn : ''; R.pend.classList.toggle('on', !!pn); R.pend.style.setProperty('--k', clamp(1 + pn / 14, 1, 1.7).toFixed(2));
    if (pn && pn !== pendN && canAnim()) { for (const a of R.pend.getAnimations()) a.cancel(); R.pend.animate([{ transform: 'scale(.4) rotate(-14deg)', opacity: 0 }, { transform: 'scale(1.5) rotate(5deg)', opacity: 1, offset: .45 }, { transform: 'scale(1) rotate(0)', opacity: 1 }], { duration: 520, easing: 'cubic-bezier(.2,1.2,.4,1)' }); }
    pendN = pn;
    const bt = `${U.canUno ? `<button class="ok uuno" onclick="unoUno()">¡UNO!</button>` : ''}${U.catchName ? `<button class="no" onclick="unoCatch()">🎯 Cazar a ${esc(U.catchName)}</button>` : ''}${U.canPass ? `<button class="sec" onclick="unoPass()">Pasar</button>` : ''}${U.canDraw ? `<button class="${U.pend ? 'no' : ''}" onclick="unoDraw()">${U.pend ? `Robar ${U.pend.n}` : 'Robar carta'}</button>` : ''}`;
    if (bt !== R.btnsHtml) { R.btnsHtml = bt; R.btns.innerHTML = bt; }
    let over = '';
    if (U.phase === 'over' && U.final) {
      const f = U.final, mine = U.players[me] && U.players[me].name === f.winner;
      over = `<div class="banner ${mine ? 'win' : 'lose'}">${mine ? '🏆 ¡Ganaste!' : `🏆 Ganó ${esc(f.winner)}`}${f.paid && mine ? ` +${fmt(f.paid - U.bet)} 🪙` : f.pot && !mine && me >= 0 ? ` −${fmt(U.bet)} 🪙` : ''}
        <small>${f.players.filter((p) => p.name !== f.winner).map((p) => `${esc(p.name)}: ${p.cards} carta${p.cards === 1 ? '' : 's'} (${p.points} pts)`).join(' · ')}</small></div>
        <div class="btns">${U.host ? `<button onclick="call_uno('reset')">Volver al lobby</button>` : '<span class="idle">Esperando al host…</span>'}</div>`;
    }
    R.rules.style.display = RULES.some((r) => U.rules[r[0]]) ? '' : 'none';
    if (over !== R.overHtml) { R.overHtml = over; R.over.innerHTML = over; }
  }

  // ---------- animaciones ----------
  function hold(el, ms = 1700) { el.classList.add('uhold'); clearTimeout(el._ht); el._ht = setTimeout(() => release(el), ms); }
  function release(el) { if (!el) return; clearTimeout(el._ht); el.classList.remove('uhold'); }
  const center = (r) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width });
  function deckPt() { const r = R.deck.getBoundingClientRect(); return center(r); }
  function pilePt() { const r = R.stack.getBoundingClientRect(); return center(r); }
  function seatPt(k) {
    if (k === U.you) { const r = R.hand.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height * .55, w: handEls.size ? handEls.values().next().value.offsetWidth : 60 }; }
    const el = seatEls[k]; if (!el) return pilePt();
    const r = el.querySelector('.ufan').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: parseFloat(getComputedStyle(el).fontSize) * .34 };
  }
  // una carta que vuela. o: {face|null, x0,y0,w0, x1,y1,w1, r0,r1, flip, delay, dur, arc, tilt, onland}
  function fly(o) {
    const done = () => { if (o.onland) o.onland(); };
    if (!canAnim() || nFly > 36) { done(); return null; }
    const w = o.w1, h = w * 1.5, s0 = o.w0 / w;
    const e = document.createElement('div'); e.className = 'ufly'; e.style.setProperty('--w', w + 'px');
    e.innerHTML = o.face ? `<div class="face">${o.face}</div><div class="face fb">${uback()}</div>` : `<div class="face">${uback()}</div>`;
    const X = (x) => x - w / 2, Y = (y) => y - h / 2;
    const dist = Math.hypot(o.x1 - o.x0, o.y1 - o.y0), arc = o.arc != null ? o.arc : Math.min(80, dist * .2);
    const fl = o.flip ? 180 : 0, r0 = o.r0 || 0, r1 = o.r1 || 0, spin = o.spin || 0;
    const T = (x, y, r, s, ry, rx = 0) => `translate(${X(x).toFixed(1)}px,${Y(y).toFixed(1)}px) perspective(800px) rotateX(${rx}deg) rotateY(${ry}deg) rotateZ(${r}deg) scale(${s})`;
    const t0 = T(o.x0, o.y0, r0, s0, fl);
    const mx = (o.x0 + o.x1) / 2, my = (o.y0 + o.y1) / 2 - arc, sm = s0 > 1 ? 1 + (s0 - 1) * .3 : (s0 + 1) / 2 * 1.06;
    const kf = [
      { offset: 0, transform: t0, opacity: 0 },
      { offset: .001, transform: t0, opacity: 1, easing: 'cubic-bezier(.25,.65,.4,1)' },
      ...(o.flip ? [{ offset: .3, transform: T(o.x0 + (mx - o.x0) * .6, o.y0 + (my - o.y0) * .6, r0 + ((r0 + r1) / 2 + spin - r0) * .6, s0 + (sm - s0) * .6, 0, (o.tilt || 18) * .6), opacity: 1, easing: 'cubic-bezier(.45,0,.55,1)' }] : []),
      { offset: .5, transform: T(mx, my, (r0 + r1) / 2 + spin, sm, 0, o.tilt || 18), opacity: 1, easing: 'cubic-bezier(.45,0,.55,1)' },
      { offset: 1, transform: T(o.x1, o.y1, r1, 1, 0), opacity: 1 },
    ];
    e.style.transform = t0; e.style.opacity = 0;
    R.fx.appendChild(e); nFly++;
    const a = e.animate(kf, { duration: o.dur || 480, delay: o.delay || 0, fill: 'both' });
    liveAnims.add(a);
    const fin = () => { liveAnims.delete(a); e.remove(); nFly = Math.max(0, nFly - 1); };
    a.onfinish = () => { fin(); done(); };
    a.oncancel = fin;
    return a;
  }
  function thud() {
    if (!canAnim()) return;
    const top = R.stack.lastElementChild;
    if (top) top.animate([{ scale: 1.08 }, { scale: 1 }], { duration: 240, easing: 'ease-out' });
    for (const a of R.ring.getAnimations()) a.cancel();
    R.ring.animate([{ transform: 'translate(-50%,-50%) scale(.7)', opacity: .9 }, { transform: 'translate(-50%,-50%) scale(1.9)', opacity: 0 }], { duration: 520, easing: 'cubic-bezier(.2,.7,.3,1)' });
  }
  function startMyFlight(cid) {
    const el = handEls.get(cid); if (!el || !canAnim()) return;
    const r = el.getBoundingClientRect(), c = center(r), p = pilePt(), rot = rnd(-17, 17), c0 = U.hand.find((x) => x.id === cid);
    const mf = { rot, done: false, anim: null, el };
    myFly.set(cid, mf);
    el.classList.add('flyout');
    mf.anim = fly({ face: ucard(c0), x0: c.x, y0: c.y, w0: el.offsetWidth, x1: p.x, y1: p.y, w1: p.w, r0: parseFloat((/rotate\(([-\d.]+)deg/.exec(el.style.transform) || [0, 0])[1]), r1: rot, spin: rnd(-50, 50), dur: 440, tilt: 24,
      onland: () => { mf.done = true; Snd.card(); const t = R.stack.lastElementChild; if (t && t.classList.contains('uhold')) release(t); thud(); } });
    setTimeout(() => myFly.delete(cid), 3000);
  }
  function cancelMyFlight(cid) {
    const mf = myFly.get(cid); if (!mf) return;
    myFly.delete(cid); if (mf.anim) mf.anim.cancel(); if (mf.el) mf.el.classList.remove('flyout');
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) for (const a of [...liveAnims]) { try { a.finish(); } catch (e) {} } });

  function launch(ev, top, added) {
    if (!canAnim()) { if (top || ev.draws.length) Snd.card(); return; }
    const dk = deckPt(), pp = pilePt();
    if (ev.deal) return launchDeal(top, added, dk, pp);
    let base = 0;
    if (ev.play && top) {
      base = 430;
      const pl = ev.play, mine = pl.who === U.you, mf = myFly.get(pl.card.id);
      if (mf) { if (mf.done) release(top.el); myFly.delete(pl.card.id); }
      else {
        let src; if (mine && pl.src) { const c = center(pl.src); src = { x: c.x, y: c.y, w: handEls.size ? handEls.values().next().value.offsetWidth : 60 }; } else src = seatPt(pl.who);
        const fromBack = !mine;
        fly({ face: ucard(pl.card), flip: fromBack, x0: src.x, y0: src.y, w0: src.w, x1: pp.x, y1: pp.y, w1: pp.w, r0: rnd(-25, 25), r1: top.entry.rot, spin: rnd(-60, 60), dur: 450, tilt: 22,
          onland: () => { Snd.card(); release(top.el); thud(); } });
        if (!fromBack && pl.src) { /* mi carta ya se fue de la mano */ }
      }
    } else if (top) release(top.el);
    // robar / castigo / cazado
    const pen = !!ev.play;
    for (const d of ev.draws) {
      const N = d.n, iv = clamp(900 / N, 70, pen ? 170 : 150), t0 = pen ? base + 40 : 0;
      if (d.k === U.you) {
        added.forEach((el, j) => fly({ face: null, x0: dk.x, y0: dk.y, w0: dk.w, ...(() => { const c = center(el.getBoundingClientRect()); return { x1: c.x, y1: c.y, w1: el.offsetWidth }; })(), r0: rnd(-12, 12), r1: parseFloat((/rotate\(([-\d.]+)deg/.exec(el.style.transform) || [0, 0])[1]), flip: false, delay: t0 + j * iv, dur: 420, arc: 40, tilt: 10,
          onland: () => { release(el); Snd.card(); } }));
      } else {
        const sp = seatPt(d.k), fan = seatEls[d.k] ? [...seatEls[d.k].querySelectorAll('.ufan i.uhold')] : [];
        for (let j = 0; j < Math.min(N, 8); j++) fly({ face: null, x0: dk.x, y0: dk.y, w0: dk.w, x1: sp.x, y1: sp.y, w1: sp.w, r0: rnd(-10, 10), r1: rnd(-20, 20), delay: t0 + j * iv, dur: 400, arc: 30, tilt: 8,
          onland: () => { if (fan[j]) release(fan[j]); if (j === 0 || j === N - 1) Snd.card(); } });
        for (let j = Math.min(N, 8); j < fan.length; j++) release(fan[j]);
        if (!ev.play && d.n >= 1 && ev.caught !== d.k) later(t0 + 30, () => {});
      }
    }
    if (ev.take && ev.draws.length) later(0, () => penFx(ev.draws[0].k, ev.draws[0].n, false));
    effects(ev, base);
  }
  function launchDeal(top, added, dk, pp) {
    const n = U.players.length, iv = clamp(1000 / (7 * n), 14, 62), ord = [];
    for (let r = 0; r < 7; r++) for (let k = 0; k < n; k++) ord.push([k, r]);
    ord.forEach(([k, r], i) => {
      if (k === U.you) {
        const el = handSorted[r] && handEls.get(handSorted[r].id); if (!el) return;
        const c = center(el.getBoundingClientRect());
        fly({ face: null, x0: dk.x, y0: dk.y, w0: dk.w, x1: c.x, y1: c.y, w1: el.offsetWidth, r0: rnd(-20, 20), r1: parseFloat((/rotate\(([-\d.]+)deg/.exec(el.style.transform) || [0, 0])[1]), delay: i * iv, dur: 380, arc: 36, tilt: 8, onland: () => { release(el); if (r % 2 === 0) Snd.card(); } });
      } else {
        const sp = seatPt(k), fanI = seatEls[k] && seatEls[k].querySelectorAll('.ufan i')[r];
        fly({ face: null, x0: dk.x, y0: dk.y, w0: dk.w, x1: sp.x, y1: sp.y, w1: sp.w, r0: rnd(-20, 20), r1: rnd(-20, 20), delay: i * iv, dur: 380, arc: 30, tilt: 8, onland: () => { if (fanI) release(fanI); if (r === 0) Snd.tick(0.05); } });
      }
    });
    const tEnd = ord.length * iv + 120;
    if (top) fly({ face: ucard(top.entry.c), flip: true, x0: dk.x, y0: dk.y, w0: dk.w, x1: pp.x, y1: pp.y, w1: pp.w, r0: 0, r1: top.entry.rot, delay: tEnd, dur: 520, arc: 24, tilt: 12, onland: () => { release(top.el); Snd.card(); thud(); } });
    // por si algo quedó retenido
    for (const el of added) setTimeout(() => release(el), tEnd + 900);
  }

  // efectos de cartas especiales (a partir de lo que dice el server: mismas frases que la voz, mismo momento)
  function seatXY(k) { return seatPt(k); }
  function effects(ev, base) {
    const n = U.players.length;
    for (const x of ev.says) {
      const s = x.s, t = x.t;
      if (/^¡Salto/.test(t)) { const tg = ((s + (U.dir > 0 ? 1 : -1)) % n + n) % n; later(base * .6, () => stamp(tg)); }
      else if (/^¡Reversa/.test(t)) later(base * .6, revFx);
      else if (/^¡Más/.test(t)) { const tg = ((s + (U.dir > 0 ? 1 : -1)) % n + n) % n; { const dd = ev.draws.find((q) => q.k === tg); if (!U.pend) later(base * .75, () => penFx(tg, dd ? dd.n : /cuatro/i.test(t) ? 4 : 2, false)); } if (/cuatro/i.test(t)) later(base * .7, () => waveFx(U.color)); }
      else if (/^Comodín/.test(t)) later(base * .7, () => waveFx(U.color));
      else if (/^¡UNO/.test(t)) later(0, () => unoFx(s));
      else if (/^¡Cazado/.test(t)) { const v = ev.caught >= 0 ? ev.caught : ev.draws.length ? ev.draws[0].k : -1; later(0, () => caughtFx(v, s)); }
    }
  }
  const fxAt = (cls, html, x, y) => { x = clamp(x, 110, innerWidth - 110); y = clamp(y, 70, innerHeight - 70); const e = document.createElement('div'); e.className = 'ufxe ' + cls; e.innerHTML = html; e.style.left = x + 'px'; e.style.top = y + 'px'; R.fx.appendChild(e); return e; };
  function anim(e, kf, o) { const a = e.animate(kf, o); liveAnims.add(a); a.onfinish = a.oncancel = () => { liveAnims.delete(a); e.remove(); }; return a; }
  function ptOf(k) { return k === U.you ? { x: R.hand.getBoundingClientRect().left + R.hand.clientWidth / 2, y: R.hand.getBoundingClientRect().top + 10 } : (() => { const r = seatEls[k] ? seatEls[k].getBoundingClientRect() : R.table.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })(); }
  function stamp(k) {
    if (!canAnim()) return;
    const p = ptOf(k), e = fxAt('stamp', `<i class="sh"></i>${ico('skip')}<b>¡Salto!</b>`, p.x, p.y);
    Snd.tone(150, .16, 'sine', .14, 0, 60); Snd.noise(.07, .18, 900);
    anim(e, [{ transform: 'translate(-50%,-50%) scale(3) rotate(-24deg)', opacity: 0 }, { transform: 'translate(-50%,-50%) scale(.9) rotate(-9deg)', opacity: 1, offset: .22 }, { transform: 'translate(-50%,-50%) scale(1.05) rotate(-9deg)', opacity: 1, offset: .32 }, { transform: 'translate(-50%,-50%) scale(1) rotate(-9deg)', opacity: 1, offset: .75 }, { transform: 'translate(-50%,-58%) scale(1) rotate(-9deg)', opacity: 0 }], { duration: 1150, easing: 'ease-out' });
    if (seatEls[k]) seatEls[k].animate([{ transform: 'translate(-50%,-50%) scale(var(--ss,1))' }, { transform: 'translate(-50%,-50%) translateY(4px) scale(.93)', offset: .22 }, { transform: 'translate(-50%,-50%) scale(var(--ss,1))' }], { duration: 420 });
  }
  function revFx() {
    if (!canAnim()) return;
    const p = pilePt(), e = fxAt('rev', `${ico('rev')}`, p.x, p.y);
    Snd.noise(.5, .1, 500, 0, .8, 2600);
    anim(e, [{ transform: 'translate(-50%,-50%) scale(.3) rotate(0)', opacity: 0 }, { transform: 'translate(-50%,-50%) scale(1.3) rotate(200deg)', opacity: 1, offset: .4 }, { transform: 'translate(-50%,-50%) scale(1.1) rotate(360deg)', opacity: 1, offset: .75 }, { transform: 'translate(-50%,-50%) scale(1.5) rotate(420deg)', opacity: 0 }], { duration: 1000, easing: 'cubic-bezier(.3,.8,.3,1)' });
    for (const a of R.dirw.getAnimations({ subtree: false })) if (a.id === 'flip') a.cancel();
    const f = R.dirw.animate([{ transform: 'scale(1.18)', filter: 'brightness(1.8)' }, { transform: 'scale(1)', filter: 'none' }], { duration: 800, easing: 'ease-out' }); f.id = 'flip';
  }
  function penFx(k, total, atPile) {
    if (!canAnim()) return;
    const p = atPile ? pilePt() : ptOf(k), e = fxAt('pen', `+${total}`, p.x, p.y - (atPile ? 0 : 6));
    e.style.fontSize = (34 + Math.min(total, 12) * 3) + 'px';
    Snd.tone(220, .18, 'sawtooth', .05, 0, 130);
    anim(e, [{ transform: 'translate(-50%,-50%) scale(.3) rotate(-12deg)', opacity: 0 }, { transform: 'translate(-50%,-50%) scale(1.35) rotate(4deg)', opacity: 1, offset: .3 }, { transform: 'translate(-50%,-50%) scale(1) rotate(0)', opacity: 1, offset: .55 }, { transform: 'translate(-50%,-110%) scale(1)', opacity: 0 }], { duration: 1150, easing: 'ease-out' });
  }
  function waveFx(col) {
    if (!canAnim()) return;
    const p = pilePt(), c = COL[col];
    for (let i = 0; i < 2; i++) {
      const e = fxAt('wave', '', p.x, p.y); e.style.setProperty('--wc', c);
      anim(e, [{ transform: 'translate(-50%,-50%) scale(.15)', opacity: .95 }, { transform: 'translate(-50%,-50%) scale(7)', opacity: 0 }], { duration: 900, delay: i * 160, easing: 'cubic-bezier(.2,.6,.3,1)', fill: 'backwards' });
    }
    [523, 659, 784].forEach((f, i) => Snd.tone(f, .18, 'triangle', .05, i * .06));
    R.table.animate([{ filter: 'brightness(1.35) saturate(1.3)' }, { filter: 'none' }], { duration: 700, easing: 'ease-out' });
  }
  function unoFx(s) {
    if (!canAnim()) return;
    const p = ptOf(s), e = fxAt('bang', `<i class="rays"></i><b>¡UNO!</b>`, p.x, p.y);
    anim(e, [{ transform: 'translate(-50%,-50%) scale(.2) rotate(-14deg)', opacity: 0 }, { transform: 'translate(-50%,-50%) scale(1.2) rotate(-5deg)', opacity: 1, offset: .3 }, { transform: 'translate(-50%,-50%) scale(1) rotate(-5deg)', opacity: 1, offset: .75 }, { transform: 'translate(-50%,-64%) scale(1.05) rotate(-5deg)', opacity: 0 }], { duration: 1050, easing: 'cubic-bezier(.2,.8,.3,1)' });
  }
  function caughtFx(v, hunter) {
    if (!canAnim() || v < 0) return;
    const p = ptOf(v), e = fxAt('bang caught', `<i class="rays"></i><b>🎯 ¡Cazado!</b>`, p.x, p.y);
    Snd.tone(300, .22, 'square', .05, 0, 120);
    anim(e, [{ transform: 'translate(-50%,-50%) scale(.2) rotate(8deg)', opacity: 0 }, { transform: 'translate(-50%,-50%) scale(1.15) rotate(3deg)', opacity: 1, offset: .3 }, { transform: 'translate(-50%,-50%) scale(1) rotate(3deg)', opacity: 1, offset: .75 }, { transform: 'translate(-50%,-64%) scale(1) rotate(3deg)', opacity: 0 }], { duration: 1050, easing: 'cubic-bezier(.2,.8,.3,1)' });
    const tgt = v === U.you ? R.hand : seatEls[v];
    if (tgt) { const base = v === U.you ? 'none' : 'translate(-50%,-50%) scale(var(--ss,1))', sh = (x) => (v === U.you ? `translateX(${x}px)` : `translate(calc(-50% + ${x}px),-50%) scale(var(--ss,1))`);
      tgt.animate([{ transform: base }, { transform: sh(-9) }, { transform: sh(9) }, { transform: sh(-7) }, { transform: sh(6) }, { transform: sh(-3) }, { transform: base }], { duration: 560 }); }
    if (v === U.you) Snd.vib([80, 40, 80]);
  }
  function winFx(instant) {
    if (scattered) return; scattered = true;
    const names = ['r', 'y', 'g', 'b', 'w']; const vs = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'skip', 'rev', 'draw2'];
    const cards = Array.from({ length: 16 }, (_, i) => { const c = names[Math.floor(Math.random() * 5)], v = c === 'w' ? (Math.random() < .5 ? 'wild' : 'wild4') : vs[Math.floor(Math.random() * vs.length)]; return { c, v, id: 'sc' + i }; });
    R.scat.innerHTML = cards.map((c, i) => ucard(c, 'sc').replace('<div ', `<div style="--x:${rnd(6, 94).toFixed(1)}%;--y:${rnd(14, 90).toFixed(1)}%;--r:${rnd(-80, 80).toFixed(0)}deg;--d:${(i * 45)}ms" `)).join('');
    if (!instant && canAnim()) [...R.scat.children].forEach((el, i) => el.animate([{ transform: `translate(0,-120%) rotate(${rnd(-300, 300)}deg) scale(1.3)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 700, delay: i * 45, easing: 'cubic-bezier(.2,.9,.3,1.1)', fill: 'backwards' }));
  }

  // ---------- selector de color ----------
  function showPick() { R.pick.classList.add('on'); if (canAnim()) R.pick.querySelectorAll('.ucolb').forEach((b, i) => b.animate([{ transform: 'scale(.4) rotate(-20deg)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 380, delay: i * 50, easing: 'cubic-bezier(.3,1.5,.5,1)', fill: 'backwards' })); }
  function hidePick() { if (R.pick) R.pick.classList.remove('on'); }

  // ---------- reloj ----------
  function tick() {
    if (screen !== 'uno') { clearInterval(timer); clearFx(); return; }
    if (!built || !U || U.phase !== 'playing') return;
    const left = deadline ? Math.max(0, deadline - performance.now()) : 0, f = clamp(left / U.durMs, 0, 1);
    R.bar.style.transform = `scaleX(${f})`;
    R.bar.parentElement.classList.toggle('hot', left < 8000 && U.turn === U.you);
    const seat = seatEls[U.turn]; if (seat) { const i = seat.querySelector('.utimer i'); if (i) i.style.transform = `scaleX(${f})`; }
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) lastMsg = 0; });

  registerGame({
    k: 'uno', cls: 'uno', ic: '<span class="uno-ic">UNO</span>', t: 'Uno', d: '2 a 10 jugadores · con bots y apuesta', go: 'enterUno()',
    screen: (app) => {
      if (!U) return (app.innerHTML = '<div class="lobby">Conectando…</div>');
      if (inGame()) { if (!built || !$('uroot')) update(null, null); else { refreshHdr(); } return; }
      built = false; clearFx(); lobby(app);
    },
    poll,
    manual: {
      ic: '🟥', t: 'Uno', s: [
        { h: 'Objetivo', p: ['Ser el primero en quedarte sin cartas. Se juega de 2 a 10 jugadores (humanos y bots 🤖). Baraja de 108 cartas: 4 colores con números del 0 al 9, Salto, Reversa y +2, más Comodines y Comodines +4. Cada jugador empieza con 7 cartas.'] },
        { h: 'Cómo se juega un turno', p: [
          'La primera carta del descarte es siempre un número y empieza un jugador al azar. En tu turno jugás UNA carta que coincida con la de arriba en color, en número o en símbolo, o un Comodín. El color vigente brilla alrededor del descarte y la flecha dorada muestra el sentido de juego.',
          'Tu mano se ordena sola por color y número: las cartas que podés jugar se levantan y las demás se oscurecen. Con muchas cartas la mano se desplaza hacia los costados; si quedan muy apretadas, el primer toque levanta la carta y el segundo la juega.',
          'Si no tenés qué jugar (o preferís no jugar), robás una carta del mazo. Si la carta robada se puede jugar, podés jugarla o pasar; si no se puede, perdés el turno solo.',
          'Cuando se acaba el mazo se mezcla el descarte (menos la carta de arriba).'] },
        { h: 'Cartas especiales', tbl: [
          ['Salto ⊘', 'El siguiente jugador pierde su turno'],
          ['Reversa ⇄', 'Cambia el sentido de juego (con 2 jugadores funciona como Salto)'],
          ['+2', 'El siguiente roba 2 cartas y pierde el turno'],
          ['Comodín ★', 'Lo jugás sobre cualquier carta y elegís el color'],
          ['Comodín +4', 'Elegís el color y el siguiente roba 4 y pierde el turno. Solo se puede jugar si NO tenés ninguna carta del color actual (salvo que el host active "+4 libre")']] },
        { h: 'Reglas de la casa (las elige el host en el lobby)', p: [
          'Por defecto se juega con las reglas oficiales. Antes de empezar, el host puede activar cualquiera de estas variantes y todos las ven en el lobby y durante la partida:'], tbl: [
          ['Apilar +2', 'Un +2 se responde con otro +2: el castigo se suma (2, 4, 6…) y lo roba el primero que no pueda o no quiera responder'],
          ['Apilar +4', 'Un +4 se responde con otro +4 (aunque tengas cartas del color actual)'],
          ['Cruzar +2 y +4', 'Un +4 se puede poner sobre un +2, y un +2 sobre un +4; los castigos se suman'],
          ['+4 libre', 'El Comodín +4 se puede jugar siempre, aunque tengas cartas del color actual'],
          ['Ritmo', 'Rápido, Normal o Animado: cuánto esperan los bots y cuánto se resalta el efecto de una carta especial']] },
        { h: 'Castigo acumulado', p: [
          'Con "Apilar" activado, cuando te tiran un +2/+4 y tenés una carta para responder, el castigo queda pendiente: un cartel rojo +N crece sobre el descarte con cada carta que se suma, y solo podés jugar una carta que lo sume o tocar "Robar N" para levantar todo y perder el turno. Si no tenés cómo responder, robás de una y perdés el turno como siempre.',
          'Podés responder con cualquier color (la carta elegida fija el color de ahí en más). Si se acaba el tiempo, robás todo el castigo.'] },
        { h: 'Cantar UNO', p: [
          'Cuando te queda una sola carta tenés que cantar ¡UNO!. Podés apretar el botón cuando te quedan 2 cartas (antes de jugar la penúltima) o justo después de jugarla.',
          'Si otro jugador te caza antes de que juegue el siguiente (botón 🎯 Cazar) y no cantaste, robás 2 cartas. Hay una espera de un instante para que alcances a cantar.',
          'Los bots cantan casi siempre y a veces cazan.'] },
        { h: 'Fin de la partida y apuesta', p: [
          'Gana quien se queda sin cartas (también si lo hace con una carta de acción: su efecto ya no se aplica). Al final se muestran las cartas y puntos que le quedaron a cada uno, solo para ver; no hay puntaje acumulado.',
          'El host puede fijar una apuesta por jugador. Se descuenta al empezar. El pozo es la apuesta por la cantidad total de jugadores (los bots ponen la parte de la casa) y se lo lleva el ganador; si gana un bot, se queda la casa. Si el host cancela antes de terminar, se devuelven las apuestas.'] },
        { h: 'Tiempos', p: ['Tenés 30 segundos por turno. Si se acaba el tiempo robás una carta (o el castigo pendiente) y perdés el turno. Tras 3 turnos seguidos sin jugar, un bot juega por vos hasta que termine la partida.'] },
        { h: 'Se puede', ok: [
          'Robar una carta aunque tengas una jugable.',
          'Jugar la carta que acabás de robar si coincide.',
          'Pasar después de robar una carta jugable.',
          'Cazar a quien se olvidó de cantar UNO.',
          'Sumar bots (hasta completar 10 jugadores) para jugar con pocos amigos.',
          'Terminar la partida con cualquier carta, incluso un Comodín +4 o un +2.'] },
        { h: 'No se puede', no: [
          'Jugar fuera de tu turno ni más de una carta por turno.',
          'Jugar un Comodín +4 si tenés alguna carta del color actual (salvo con "+4 libre").',
          'Acumular +2 o +4 sobre otro +2 o +4, salvo que el host haya activado Apilar/Cruzar: por defecto el castigo se roba y se pierde el turno.',
          'Responder a un castigo pendiente con una carta que no sea +2/+4 permitido.',
          'Robar dos veces en el mismo turno ni jugar otra carta que no sea la que robaste.',
          'Desafiar un Comodín +4: esa regla no existe en esta versión.',
          'Cantar UNO con 3 o más cartas.',
          'Entrar o salirte con la partida en curso (solo el host puede cancelarla).',
          'Empezar con menos de 2 jugadores (podés sumar bots) ni con alguien sin saldo para la apuesta.'] },
      ],
    },
  });
})();
