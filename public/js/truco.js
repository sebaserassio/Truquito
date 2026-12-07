// Pantalla del Truco (estado en el server: /events /state /act)
let S = null;
const LABEL = { envido: 'Envido', real: 'Real envido', falta: 'Falta envido', truco: '¡Truco!', retruco: '¡Retruco!', valecuatro: '¡Vale cuatro!', quiero: 'Quiero', noquiero: 'No quiero', mazo: 'Al mazo' };
// Palos de la baraja española dibujados en SVG (viewBox 100x100)
const SUIT_SVG = {
  espada: '<path d="M50 4 L60 18 L60 64 L40 64 L40 18 Z" fill="#dfe7f5" stroke="#1b3fa0" stroke-width="4" stroke-linejoin="round"/><path d="M50 10 V62" stroke="#9fb3d9" stroke-width="3"/><rect x="22" y="64" width="56" height="10" rx="5" fill="#1b4fd8" stroke="#10286b" stroke-width="3"/><rect x="45" y="74" width="10" height="14" fill="#7a4a1c" stroke="#3b2310" stroke-width="2.5"/><circle cx="50" cy="93" r="6" fill="#1b4fd8" stroke="#10286b" stroke-width="3"/>',
  basto: '<path d="M43 94 C38 72 40 54 43 41 C33 35 31 20 41 11 C52 2 69 8 69 22 C69 31 63 37 58 41 C61 56 63 76 58 94 Z" fill="#b07a3c" stroke="#4a2c12" stroke-width="4" stroke-linejoin="round"/><path d="M49 45 C47 62 48 78 50 90" stroke="#6b4423" stroke-width="3" fill="none" stroke-linecap="round"/><path d="M55 48 C57 62 56 76 55 88" stroke="#d9a866" stroke-width="2.5" fill="none" stroke-linecap="round"/><ellipse cx="52" cy="60" rx="4" ry="5.5" fill="#6b4423"/><ellipse cx="47" cy="80" rx="3.5" ry="4.5" fill="#6b4423"/><path d="M50 16 C40 6 32 13 36 22 C41 21 46 19 50 16Z" fill="#4a9a35" stroke="#1d4a14" stroke-width="2.5" stroke-linejoin="round"/><path d="M58 14 C66 5 75 12 70 21 C65 20 61 18 58 14Z" fill="#4a9a35" stroke="#1d4a14" stroke-width="2.5" stroke-linejoin="round"/>',
  oro: '<circle cx="50" cy="50" r="44" fill="#f2c230" stroke="#9a6a10" stroke-width="5"/><circle cx="50" cy="50" r="31" fill="#ffe27a" stroke="#b8861a" stroke-width="3"/><path d="M50 26 L56 42 L73 43 L60 54 L64 71 L50 62 L36 71 L40 54 L27 43 L44 42 Z" fill="#e0a418" stroke="#9a6a10" stroke-width="2.5" stroke-linejoin="round"/>',
  copa: '<path d="M20 18 H80 C80 52 66 64 50 64 C34 64 20 52 20 18 Z" fill="#d6283c" stroke="#7a0f1d" stroke-width="4.5" stroke-linejoin="round"/><path d="M30 24 C32 40 38 48 46 52" stroke="#ff9aa6" stroke-width="4" fill="none" stroke-linecap="round"/><rect x="44" y="62" width="12" height="18" fill="#e8b93a" stroke="#8a6a14" stroke-width="3"/><path d="M28 92 H72 L62 80 H38 Z" fill="#e8b93a" stroke="#8a6a14" stroke-width="3.5" stroke-linejoin="round"/>',
};
const suit = (s) => `<svg viewBox="0 0 100 100" class="su-svg" aria-hidden="true">${SUIT_SVG[s]}</svg>`;
const FIG = { 10: 'S', 11: 'C', 12: 'R' };
const cardHtml = (c, cls = '') => `<div class="card sp ${cls} s-${c.s}"><b class="cn">${c.n}</b>${suit(c.s)}<b class="cn bt">${c.n}</b></div>`;
const nameOf = (seat) => { const p = S.players.find((x) => x.seat === seat); return p ? p.name : '?'; };

function enterTruco() {
  S = null; joinTried = false; screen = 'truco'; Voice.reset('truco'); render();
  openStream('truco', '/events?id=' + id, (d) => { trucoApply(d); });
}
function trucoApply(d) {
  window._l = JSON.stringify(d);
  const prev = S; S = d;
  if (S.you < 0 && S.phase === 'lobby' && !joinTried) { joinTried = true; api('/join', {}); }
  Voice.feed('truco', S.say);
  if (prev && prev.phase === 'playing' && S.phase === 'over') {
    const win = S.winner === S.you % 2;
    if (win) { Snd.win(); Snd.vib([60, 40, 120]); if (S.bet) celebrate(); } else Snd.lose();
  }
  if (prev && S.you >= 0 && S.hand.length < prev.hand.length) Snd.card();
  render();
}
POLLS.truco = async () => {
  const r = await fetch('/state?id=' + id, { cache: 'no-store' }); const t = await r.text();
  if (t !== window._l) { window._l = t; trucoApply(JSON.parse(t)); }
};
SCREENS.truco = (app) => {
  if (!S) return (app.innerHTML = '<div class="lobby">Conectando…</div>');
  if (S.you < 0 || S.phase === 'lobby') {
    const ae = document.activeElement;
    if (ae && ae.tagName === 'INPUT' && app.contains(ae) && S.you >= 0) return; // no pisar lo que se está tipeando
    return renderTrucoLobby(app);
  }
  const myT = S.you % 2, t0 = S.scores[myT], t1 = S.scores[1 - myT], names = S.teamNames;
  let h = hdr(S.balance) + `<div class="split"><div class="sa"><div class="top"><div><small>Nosotros</small>${esc(names[myT])}<br><span style="font-size:24px">${t0}</span></div>
    <div style="text-align:center"><small>a ${S.target}${S.bet ? ` · 🪙${fmt(S.bet)}` : ''}</small>${S.trucoLevel ? ['', 'Truco', 'Retruco', 'Vale 4'][S.trucoLevel] : ''}</div>
    <div style="text-align:right"><small>Ellos</small>${esc(names[1 - myT])}<br><span style="font-size:24px">${t1}</span></div></div>`;
  h += '<div class="row">' + S.players.filter((p) => p.seat !== S.you).map((p) =>
    `<div class="opp ${S.turn === p.seat ? 'turn' : ''} ${p.online ? '' : 'off'}">${esc(p.name)}${p.seat % 2 === myT ? ' 🤝' : ''}<br>${'<span class="back"></span>'.repeat(p.cards)}</div>`).join('') + '</div>';
  h += '<div class="felt table">';
  const all = [...S.tricks, ...(S.cur.length ? [{ plays: S.cur, w: null }] : [])];
  if (!all.length) h += '<div style="text-align:center;opacity:.6">Mesa vacía</div>';
  for (const t of all) h += `<div class="trick">` + t.plays.map((p) => `<div class="pl">${cardHtml(p.card, 'sm')}${esc(nameOf(p.seat))}</div>`).join('') + `</div>`;
  h += '</div>';
  h += '</div><div class="sb">';
  if (S.banner) h += `<div class="tbanner">${esc(S.banner)}</div>`;
  if (S.phase === 'over') {
    const win = S.winner === myT;
    const money = S.bet ? (win ? ` +${fmt(S.bet)} 🪙` : ` −${fmt(S.bet)} 🪙`) : '';
    h += `<div class="banner ${win ? 'win' : 'lose'}">${win ? '🏆 ¡Ganaron!' : '😭 Perdieron'}${money}</div><div class="btns">${S.host ? `<button onclick="act('reset')">Volver al lobby</button>` : ''}<button class="sec" onclick="home()">Inicio</button></div>`;
  }
  h += `<div class="log">${S.log.slice(-5).map(esc).join('<br>')}</div>`;
  const o = S.opts;
  const canPlay = o.includes('play');
  if (S.phase === 'playing') h += `<div class="btns"><button class="sec" onclick="if(confirm('¿Reiniciar la mano? Se reparte de nuevo y se pierde lo jugado.'))act('rehand')">🔄 Reiniciar mano</button>${S.host ? `<button class="sec" onclick="if(confirm('¿Terminar la partida?${S.bet ? ' Se devuelven las apuestas.' : ''}'))act('reset')">Terminar partida</button>` : ''}</div>`;
  h += '<div class="dock tdock">';
  h += `<div class="btns">${o.filter((x) => x !== 'play').map((a) => `<button class="${a === 'noquiero' || a === 'mazo' ? 'no' : a === 'quiero' ? 'ok' : ''}" onclick="Snd.click();act('${a}')">${LABEL[a]}</button>`).join('')}</div>`;
  h += `<div class="me ${canPlay ? 'turn' : ''}">${S.handOver ? 'Fin de mano…' : canPlay ? '👉 Tu turno: tocá una carta' : S.turn >= 0 && !S.banner ? 'Juega ' + esc(nameOf(S.turn)) : ''}</div>`;
  h += `<div class="row hand">${S.hand.map((c) => `<div onclick="${canPlay ? `act('play',{card:'${c.id}'})` : ''}">${cardHtml(c, canPlay ? 'can' : '')}</div>`).join('')}</div>`;
  h += '</div>';
  h += '</div></div>';
  app.innerHTML = h;
};

function renderTrucoLobby(app) {
  const joined = S.you >= 0;
  const tname = (t) => S.tn[t] || `Equipo ${t + 1}`;
  const col = (t) => `<div class="box" style="flex:1;text-align:center"><b>${esc(tname(t))}</b><br>${S.players.filter((p) => p.team === t).map((p) => esc(p.name) + (p.online ? '' : ' 💤')).join('<br>') || '—'}${S.host ? `<br><button class="sec sm" style="margin-top:6px" onclick="act('addbot',{t:${t}})">+ Bot</button>${S.players.some((p) => p.bot && p.team === t) ? ` <button class="sec sm" style="margin-top:6px" onclick="act('rmbot',{t:${t}})">− Bot</button>` : ''}` : ''}</div>`;
  let a = '', b = '';
  if (!joined) a += S.phase !== 'lobby' ? `<div class="box idle">Hay una partida en curso. Esperá a que termine.</div>` : `<div class="idle">Entrando…</div>`;
  a += `<div class="me">Jugadores (${S.n}/6)</div><div class="row" style="flex-wrap:nowrap">${col(0)}${col(1)}</div>`;
  if (joined) {
    const c0 = S.players.filter((p) => p.team === 0).length, c1 = S.n - c0, okTeams = c0 === c1 && S.n >= 2;
    a += `<button class="sec" onclick="act('team')">Cambiar de equipo</button>
      <div class="row"><input id="t0" style="flex:1" placeholder="Nombre equipo 1" value="${esc(S.tn[0])}" onchange="act('teamname',{t:0,name:this.value})"><input id="t1" style="flex:1" placeholder="Nombre equipo 2" value="${esc(S.tn[1])}" onchange="act('teamname',{t:1,name:this.value})"></div>`;
    if (S.host) {
      const bets = [0, 10, 50, 100, 500, 1000]; if (!bets.includes(S.bet)) bets.push(S.bet);
      b += `<select id="tg" onchange="window.tg=this.value"><option value="30">A 30 puntos</option><option value="15" ${window.tg === '15' ? 'selected' : ''}>A 15 puntos</option></select>
      <select onchange="act('pace',{value:this.value})" title="Ritmo de los bots y del reparto">${[['fast', 'Rápido'], ['normal', 'Normal'], ['slow', 'Animado']].map(([k, t]) => `<option value="${k}" ${k === S.pace ? 'selected' : ''}>Ritmo: ${t}</option>`).join('')}</select>
      <select onchange="act('bet',{amount:+this.value})">${bets.map((x) => `<option value="${x}" ${x === S.bet ? 'selected' : ''}>${x ? `Apuesta: 🪙 ${fmt(x)} c/u` : 'Sin apuesta'}</option>`).join('')}</select>
      <button onclick="act('start',{target:+$('tg').value})" ${okTeams ? '' : 'disabled'}>Empezar (${okTeams ? c0 + ' vs ' + c1 : 'equipos desparejos'})</button>`;
    } else b += `<div class="box idle">${S.bet ? `Apuesta: 🪙 ${fmt(S.bet)} c/u<br>` : ''}Ritmo: ${{ fast: 'Rápido', normal: 'Normal', slow: 'Animado' }[S.pace]}<br>Esperando que el host empiece…</div>`;
    b += `<button class="sec" onclick="leaveTruco()">Salir</button>`;
  } else b += `<button class="sec" onclick="home()">Inicio</button>`;
  app.innerHTML = hdr(S.balance) + `<div class="lobby">${ttl('🃏', 'Truco')}<div class="lsplit"><div class="la">${a}</div><div class="lb">${b}</div></div></div>`;
}
async function leaveTruco() { const j = await act('leave'); if (j) home(); }
