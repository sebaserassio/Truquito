// Uno (cliente). Se carga vía /games.js. Todo vive en una IIFE; solo se exponen las funciones usadas desde onclick.
(function () {
  let U = null, seen = new Set(), topId = '', picking = null, deadline = 0, lastMsg = 0, timer = 0, prevMine = false, prevUno = '';
  const CN = { r: 'Rojo', y: 'Amarillo', g: 'Verde', b: 'Azul' };
  const SYM = { skip: '⊘', rev: '⇄', draw2: '+2', wild: '★', wild4: '+4' };
  const SKIP = '<svg viewBox="0 0 24 24" width="1em" height="1em"><circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="3.4"/><path d="M6.4 17.6 17.6 6.4" stroke="currentColor" stroke-width="3.4"/></svg>';
  const REV = '<svg viewBox="0 0 24 24" width="1em" height="1em"><path d="M4 8.5h11l-3-3M20 15.5H9l3 3" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const call = (a, extra = {}) => api('/g/uno/act', { a, ...extra });

  function ucard(c, cls = '') {
    const big = c.v === 'skip' ? SKIP : c.v === 'rev' ? REV : c.v === 'wild' ? '' : SYM[c.v] || c.v;
    const sym = SYM[c.v] || c.v;
    return `<div class="ucard c-${c.c} v-${c.v} ${cls}" data-id="${c.id}"><span class="ci tl">${sym}</span><span class="ov"><b>${big}</b></span><span class="ci br">${sym}</span></div>`;
  }
  const uback = (cls = '') => `<div class="ucard back ${cls}"><span class="ov"><b>UNO</b></span></div>`;

  window.enterUno = function () {
    U = null; seen = new Set(); topId = ''; picking = null; prevMine = false; prevUno = ''; joinTried = false;
    screen = 'uno'; render();
    openStream('uno', '/g/uno/events?id=' + id, apply);
    clearInterval(timer); timer = setInterval(tick, 250);
  };

  function apply(d) {
    lastMsg = performance.now();
    const prev = U; U = d;
    deadline = d.left != null ? performance.now() + d.left : 0;
    if (!d.joined && d.phase === 'lobby' && !joinTried) { joinTried = true; api('/g/uno/act', { a: 'join' }); }
    if (prev) {
      if (d.top && d.top.id !== (prev.top && prev.top.id)) Snd.card();
      else if (d.hand.length > prev.hand.length) Snd.card();
      const mine = d.you >= 0 && d.turn === d.you;
      if (mine && !prevMine && d.phase === 'playing') { Snd.tick(0.08); Snd.vib(70); }
      prevMine = mine;
      const unoNow = d.players.filter((p) => p.uno).map((p) => p.name).join('|');
      if (unoNow && unoNow !== prevUno) Snd.bell();
      prevUno = unoNow;
      if (d.phase === 'over' && prev.phase !== 'over' && d.final) {
        if (d.you >= 0 && d.players[d.you].name === d.final.winner) { Snd.bigwin(); Snd.vib([60, 40, 60, 40, 160]); celebrate(d.final.paid ? 40 : 24); } else Snd.lose();
      }
    }
    if (d.phase !== 'playing') picking = null;
    render();
  }
  async function poll() {
    if (performance.now() - lastMsg < 2500) return;
    const r = await fetch('/g/uno/state?id=' + id, { cache: 'no-store' });
    apply(await r.json());
  }

  // ---------- interacción ----------
  window.unoTap = function (cid) {
    if (!U || U.phase !== 'playing') return;
    if (U.turn !== U.you) { Snd.click(); return toast('Todavía no es tu turno'); }
    if (!U.playable.includes(cid)) { Snd.click(); const c = U.hand.find((x) => x.id === cid); return toast(c && c.v === 'wild4' ? 'El +4 solo se juega si no tenés cartas del color actual' : U.drawn ? 'Solo podés jugar la carta que robaste, o pasar' : 'Esa carta no se puede jugar'); }
    const c = U.hand.find((x) => x.id === cid);
    if (c.c === 'w') { picking = cid; Snd.click(); return render(); }
    Snd.card(); call('play', { card: cid });
  };
  window.unoColor = function (col) { const cid = picking; picking = null; Snd.card(); call('play', { card: cid, color: col }); render(); };
  window.unoDraw = function () { Snd.card(); call('draw'); };
  window.unoPass = function () { Snd.click(); call('pass'); };
  window.unoUno = function () { Snd.bell(); Snd.vib(40); call('uno'); };
  window.unoCatch = function () { Snd.chip(); call('catch'); };
  window.unoLeave = async function () { const j = await call('leave'); if (j) { clearInterval(timer); home(); } };

  // ---------- pantallas ----------
  function lobby(app) {
    let a = '', b = '';
    if (!U.joined) b = U.phase !== 'lobby' ? `<div class="box idle">Hay una partida en curso. Esperá a que termine.</div><button class="sec" onclick="home()">Inicio</button>` : `<div class="idle">Entrando…</div>`;
    else {
      const slots = 8 - U.players.length;
      a = `<div class="box"><b>Jugadores (${U.players.length}${U.bots ? ' + ' + U.bots + ' 🤖' : ''}/8)</b><br>${U.players.map((p) => esc(p.name) + (p.online ? '' : ' 💤')).join('<br>')}${U.bots ? `<br><span style="opacity:.75">${U.bots} bot${U.bots > 1 ? 's' : ''} de la casa</span>` : ''}</div>
        <div class="box" style="text-align:center;font-size:13px">Sé el primero en quedarte sin cartas. Cantá <b>UNO</b> cuando te quede una, o te cazan y robás 2.${U.bet ? `<br>Pozo: 🪙 ${fmt(U.pot)}` : ''}</div>`;
      if (U.host) {
        const bets = [0, 10, 50, 100, 500, 1000]; if (!bets.includes(U.bet)) bets.push(U.bet);
        b = `<select onchange="unoSet('bots',+this.value)">${Array.from({ length: Math.min(6, slots) + 1 }, (_, k) => `<option value="${k}" ${k === U.bots ? 'selected' : ''}>${k ? k + ' bot' + (k > 1 ? 's' : '') + ' 🤖' : 'Sin bots'}</option>`).join('')}</select>
          <select onchange="unoSet('bet',+this.value)">${bets.map((x) => `<option value="${x}" ${x === U.bet ? 'selected' : ''}>${x ? `Apuesta: 🪙 ${fmt(x)} c/u` : 'Sin apuesta'}</option>`).join('')}</select>
          <button onclick="call_uno('start')" ${U.players.length + U.bots >= 2 ? '' : 'disabled'}>${U.players.length + U.bots >= 2 ? 'Empezar' : 'Sumá un jugador o un bot'}</button>`;
      } else b = `<div class="box idle">${U.bet ? `Apuesta: 🪙 ${fmt(U.bet)} c/u<br>` : ''}Esperando que el host empiece…</div>`;
      b += `<button class="sec" onclick="unoLeave()">Salir</button>`;
    }
    app.innerHTML = hdr(U.balance) + `<div class="lobby"><h1 class="ttl"><span class="uno-logo">UNO</span></h1><div class="lsplit"><div class="la">${a}</div><div class="lb">${b}</div></div></div>`;
  }
  window.unoSet = (a, v) => call(a, a === 'bots' ? { n: v } : { amount: v });
  window.call_uno = (a) => call(a);

  function game(app) {
    const keep = document.querySelector('.uhand');
    const scroll = keep ? keep.scrollLeft : 0;
    const me = U.you, myTurn = U.turn === me && U.phase === 'playing';
    const cur = U.players[U.turn];
    const opps = U.players.map((p, k) => ({ p, k })).filter((x) => x.k !== me);
    // oponentes (en orden de juego a partir de mí)
    const n = U.players.length, order = [];
    for (let s = 1; s < n; s++) order.push(opps.find((o) => o.k === ((me + s) % n)));
    const fan = (c) => Array.from({ length: Math.min(c, 6) }, () => '<i></i>').join('');
    const oppHtml = order.filter(Boolean).map(({ p }) => `<div class="uopp ${p.turn ? 'turn' : ''} ${p.online ? '' : 'off'}"><div class="un">${esc(p.name)}${p.auto ? ' ⚙️' : ''}</div><div class="ufan">${fan(p.n)}</div><div class="uc">${p.n} carta${p.n === 1 ? '' : 's'}${p.uno ? ' <b class="unob">UNO!</b>' : ''}</div></div>`).join('');
    const t = U.top;
    const newTop = t && t.id !== topId; if (t) topId = t.id;
    const table = `<div class="felt utable" style="--cc:var(--u-${U.color})">
      <div class="upile"><button class="udeck" onclick="unoDraw()" ${U.canDraw ? '' : 'disabled'} title="Robar">${uback()}<span class="dn">${U.deckN}</span></button><small>Mazo</small></div>
      <div class="udir ${U.dir > 0 ? 'cw' : 'ccw'}" title="Sentido">↻</div>
      <div class="upile">${t ? ucard(t, 'top ' + (newTop ? 'land' : '')) : ''}<small class="ucol"><i style="background:var(--u-${U.color})"></i>${CN[U.color]}</small></div></div>`;
    const status = U.phase === 'over' ? 'Fin de la partida' : myTurn ? (U.canPass ? '👉 Jugá la carta que robaste o pasá' : '👉 Tu turno') : `Juega ${esc(cur ? cur.name : '')}`;
    const dock = `<div class="dock udock">
      <div class="ubtns">${U.canUno ? `<button class="ok" onclick="unoUno()">¡UNO!</button>` : ''}${U.catchName ? `<button class="no" onclick="unoCatch()">🎯 Cazar a ${esc(U.catchName)}</button>` : ''}${U.canPass ? `<button class="sec" onclick="unoPass()">Pasar</button>` : ''}${U.canDraw ? `<button onclick="unoDraw()">Robar carta</button>` : ''}</div>
      <div class="uhand">${U.hand.map((c) => { const ok = U.playable.includes(c.id); const isNew = !seen.has(c.id); seen.add(c.id); return ucard(c, `${myTurn ? (ok ? 'ok' : 'dim') : ''} ${isNew ? 'pop' : ''}`).replace('<div class="ucard', `<div onclick="unoTap('${c.id}')" class="ucard`); }).join('') || '<small class="idle">Sin cartas</small>'}</div></div>`;
    let over = '';
    if (U.phase === 'over' && U.final) {
      const f = U.final, mine = U.players[me] && U.players[me].name === f.winner;
      over = `<div class="banner ${mine ? 'win' : 'lose'}">${mine ? '🏆 ¡Ganaste!' : `🏆 Ganó ${esc(f.winner)}`}${f.paid && mine ? ` +${fmt(f.paid - U.bet)} 🪙` : f.pot && !mine && me >= 0 ? ` −${fmt(U.bet)} 🪙` : ''}
        <small>${f.players.filter((p) => p.name !== f.winner).map((p) => `${esc(p.name)}: ${p.cards} carta${p.cards === 1 ? '' : 's'} (${p.points} pts)`).join(' · ')}</small></div>
        <div class="btns">${U.host ? `<button onclick="call_uno('reset')">Volver al lobby</button>` : '<span class="idle">Esperando al host…</span>'}</div>`;
    }
    const pick = picking ? `<div class="upick"><div class="serif">Elegí el color</div><div class="ucols">${['r', 'y', 'g', 'b'].map((c) => `<button class="ucolb c-${c}" onclick="unoColor('${c}')">${CN[c]}</button>`).join('')}</div><button class="sec sm" onclick="unoCancelPick()">Cancelar</button></div>` : '';
    app.innerHTML = hdr(U.balance) + `<div class="split uno"><div class="sa"><div class="uopps">${oppHtml}</div>${table}
      <div class="status"><div id="unost">${status}</div><div class="bar"><i id="unobar"></i></div></div></div>
      <div class="sb">${over}${U.log.length ? `<div class="log">${U.log.map(esc).join('<br>')}</div>` : ''}${dock}</div>${pick}</div>`;
    const h = document.querySelector('.uhand'); if (h) h.scrollLeft = scroll;
  }
  window.unoCancelPick = function () { picking = null; render(); };

  function tick() {
    if (screen !== 'uno') return clearInterval(timer);
    const bar = $('unobar'); if (!bar || !U || U.phase !== 'playing') return;
    const left = deadline ? Math.max(0, deadline - performance.now()) : 0;
    bar.style.width = (left / U.durMs) * 100 + '%';
    bar.parentElement.classList.toggle('hot', left < 8000 && U.turn === U.you);
  }

  registerGame({
    k: 'uno', cls: 'uno', ic: '<span class="uno-ic">UNO</span>', t: 'Uno', d: '2 a 8 jugadores · con bots y apuesta', go: 'enterUno()',
    screen: (app) => { if (!U) return (app.innerHTML = '<div class="lobby">Conectando…</div>'); return U.joined && U.phase !== 'lobby' ? game(app) : lobby(app); },
    poll,
    manual: {
      ic: '🟥', t: 'Uno', s: [
        { h: 'Objetivo', p: ['Ser el primero en quedarte sin cartas. Se juega de 2 a 8 jugadores (humanos y bots 🤖). Baraja de 108 cartas: 4 colores con números del 0 al 9, Salto, Reversa y +2, más Comodines y Comodines +4. Cada jugador empieza con 7 cartas.'] },
        { h: 'Cómo se juega un turno', p: [
          'La primera carta del descarte es siempre un número y empieza un jugador al azar. En tu turno jugás UNA carta que coincida con la de arriba en color, en número o en símbolo, o un Comodín.',
          'Si no tenés qué jugar (o preferís no jugar), robás una carta del mazo. Si la carta robada se puede jugar, podés jugarla o pasar; si no se puede, perdés el turno solo.',
          'Cuando se acaba el mazo se mezcla el descarte (menos la carta de arriba).'] },
        { h: 'Cartas especiales', tbl: [
          ['Salto ⊘', 'El siguiente jugador pierde su turno'],
          ['Reversa ⇄', 'Cambia el sentido de juego (con 2 jugadores funciona como Salto)'],
          ['+2', 'El siguiente roba 2 cartas y pierde el turno'],
          ['Comodín ★', 'Lo jugás sobre cualquier carta y elegís el color'],
          ['Comodín +4', 'Elegís el color y el siguiente roba 4 y pierde el turno. Solo se puede jugar si NO tenés ninguna carta del color actual']] },
        { h: 'Cantar UNO', p: [
          'Cuando te queda una sola carta tenés que cantar ¡UNO!. Podés apretar el botón cuando te quedan 2 cartas (antes de jugar la penúltima) o justo después de jugarla.',
          'Si otro jugador te caza antes de que juegue el siguiente (botón 🎯 Cazar) y no cantaste, robás 2 cartas. Hay una espera de un instante para que alcances a cantar.',
          'Los bots cantan casi siempre y a veces cazan.'] },
        { h: 'Fin de la partida y apuesta', p: [
          'Gana quien se queda sin cartas (también si lo hace con una carta de acción: su efecto ya no se aplica). Al final se muestran las cartas y puntos que le quedaron a cada uno, solo para ver; no hay puntaje acumulado.',
          'El host puede fijar una apuesta por jugador. Se descuenta al empezar. El pozo es la apuesta por la cantidad total de jugadores (los bots ponen la parte de la casa) y se lo lleva el ganador; si gana un bot, se queda la casa. Si el host cancela antes de terminar, se devuelven las apuestas.'] },
        { h: 'Tiempos', p: ['Tenés 30 segundos por turno. Si se acaba el tiempo robás una carta y perdés el turno. Tras 3 turnos seguidos sin jugar, un bot juega por vos hasta que termine la partida.'] },
        { h: 'Se puede', ok: [
          'Robar una carta aunque tengas una jugable.',
          'Jugar la carta que acabás de robar si coincide.',
          'Pasar después de robar una carta jugable.',
          'Cazar a quien se olvidó de cantar UNO.',
          'Sumar bots (hasta completar 8 jugadores) para jugar con pocos amigos.',
          'Terminar la partida con cualquier carta, incluso un Comodín +4 o un +2.'] },
        { h: 'No se puede', no: [
          'Jugar fuera de tu turno ni más de una carta por turno.',
          'Jugar un Comodín +4 si tenés alguna carta del color actual.',
          'Acumular +2 o +4 sobre otro +2 o +4: el castigo se roba y se pierde el turno.',
          'Robar dos veces en el mismo turno ni jugar otra carta que no sea la que robaste.',
          'Desafiar un Comodín +4: esa regla no existe en esta versión.',
          'Cantar UNO con 3 o más cartas.',
          'Entrar o salirte con la partida en curso (solo el host puede cancelarla).',
          'Empezar con menos de 2 jugadores (podés sumar bots) ni con alguien sin saldo para la apuesta.'] },
      ],
    },
  });
})();
