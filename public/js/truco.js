// Pantalla del Truco (estado en el server: /events /state /act)
let S = null;
const SYM = { espada: '🗡️', basto: '🌿', oro: '🪙', copa: '🍷' };
const LABEL = { envido: 'Envido', real: 'Real envido', falta: 'Falta envido', truco: '¡Truco!', retruco: '¡Retruco!', valecuatro: '¡Vale cuatro!', quiero: 'Quiero', noquiero: 'No quiero', mazo: 'Al mazo' };
const cardHtml = (c, cls = '') => `<div class="card ${cls} s-${c.s}"><b>${c.n}</b><i>${SYM[c.s]}</i></div>`;
const nameOf = (seat) => { const p = S.players.find((x) => x.seat === seat); return p ? p.name : '?'; };

function enterTruco() {
  S = null; joinTried = false; screen = 'truco'; render();
  openStream('truco', '/events?id=' + id, (d) => { trucoApply(d); });
}
function trucoApply(d) {
  window._l = JSON.stringify(d);
  const prev = S; S = d;
  if (S.you < 0 && S.phase === 'lobby' && !joinTried) { joinTried = true; api('/join', {}); }
  if (prev && prev.phase === 'playing' && S.phase === 'over') {
    const win = S.winner === S.you % 2;
    if (win) { Snd.win(); Snd.vib([60, 40, 120]); if (S.bet) confetti(); } else Snd.lose();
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
  let h = hdr(S.balance) + `<div class="top"><div><small>Nosotros</small>${esc(names[myT])}<br><span style="font-size:24px">${t0}</span></div>
    <div style="text-align:center"><small>a ${S.target}${S.bet ? ` · 🪙${fmt(S.bet)}` : ''}</small>${S.trucoLevel ? ['', 'Truco', 'Retruco', 'Vale 4'][S.trucoLevel] : ''}</div>
    <div style="text-align:right"><small>Ellos</small>${esc(names[1 - myT])}<br><span style="font-size:24px">${t1}</span></div></div>`;
  h += '<div class="row">' + S.players.filter((p) => p.seat !== S.you).map((p) =>
    `<div class="opp ${S.turn === p.seat ? 'turn' : ''} ${p.online ? '' : 'off'}">${esc(p.name)}${p.seat % 2 === myT ? ' 🤝' : ''}<br>${'<span class="back"></span>'.repeat(p.cards)}</div>`).join('') + '</div>';
  h += '<div class="table">';
  const all = [...S.tricks, ...(S.cur.length ? [{ plays: S.cur, w: null }] : [])];
  if (!all.length) h += '<div style="text-align:center;opacity:.6">Mesa vacía</div>';
  for (const t of all) h += `<div class="trick">` + t.plays.map((p) => `<div class="pl">${cardHtml(p.card, 'sm')}${esc(nameOf(p.seat))}</div>`).join('') + `</div>`;
  h += '</div>';
  if (S.banner) h += `<div class="tbanner">${esc(S.banner)}</div>`;
  if (S.phase === 'over') {
    const win = S.winner === myT;
    const money = S.bet ? (win ? ` +${fmt(S.bet)} 🪙` : ` −${fmt(S.bet)} 🪙`) : '';
    h += `<div class="banner ${win ? 'win' : 'lose'}">${win ? '🏆 ¡Ganaron!' : '😭 Perdieron'}${money}</div><div class="btns">${S.host ? `<button onclick="act('reset')">Volver al lobby</button>` : ''}<button class="sec" onclick="home()">Inicio</button></div>`;
  }
  h += `<div class="log">${S.log.slice(-5).map(esc).join('<br>')}</div>`;
  const o = S.opts;
  h += `<div class="btns">${o.filter((x) => x !== 'play').map((a) => `<button class="${a === 'noquiero' || a === 'mazo' ? 'no' : a === 'quiero' ? 'ok' : ''}" onclick="Snd.click();act('${a}')">${LABEL[a]}</button>`).join('')}</div>`;
  const canPlay = o.includes('play');
  h += `<div class="me ${canPlay ? 'turn' : ''}">${S.handOver ? 'Fin de mano…' : canPlay ? '👉 Tu turno: tocá una carta' : S.turn >= 0 && !S.banner ? 'Juega ' + esc(nameOf(S.turn)) : ''}</div>`;
  h += `<div class="row hand">${S.hand.map((c) => `<div onclick="${canPlay ? `act('play',{card:'${c.id}'})` : ''}">${cardHtml(c, canPlay ? 'can' : '')}</div>`).join('')}</div>`;
  if (S.phase === 'playing') h += `<div class="btns"><button class="sec" onclick="if(confirm('¿Reiniciar la mano? Se reparte de nuevo y se pierde lo jugado.'))act('rehand')">🔄 Reiniciar mano</button>${S.host ? `<button class="sec" onclick="if(confirm('¿Terminar la partida?${S.bet ? ' Se devuelven las apuestas.' : ''}'))act('reset')">Terminar partida</button>` : ''}<button class="sec" onclick="home()">Inicio</button></div>`;
  app.innerHTML = h;
};

function renderTrucoLobby(app) {
  const joined = S.you >= 0;
  let h = hdr(S.balance) + `<div class="lobby"><h1 class="gold">🃏 Truco</h1>`;
  if (!joined) h += S.phase !== 'lobby' ? `<div>Hay una partida en curso. Esperá a que termine.</div>` : `<div>Entrando…</div>`;
  const col = (t) => `<div class="box" style="flex:1;text-align:center"><b>${esc(S.teamNames[t])}</b><br>${S.players.filter((p) => p.team === t).map((p) => esc(p.name) + (p.online ? '' : ' 💤')).join('<br>') || '—'}${S.host ? `<br><button class="sec sm" style="margin-top:6px" onclick="act('addbot',{t:${t}})">+ Bot</button>${S.players.some((p) => p.bot && p.team === t) ? ` <button class="sec sm" style="margin-top:6px" onclick="act('rmbot',{t:${t}})">− Bot</button>` : ''}` : ''}</div>`;
  h += `<div>Jugadores (${S.n}/6)</div><div class="row" style="flex-wrap:nowrap">${col(0)}${col(1)}</div>`;
  if (joined) {
    const c0 = S.players.filter((p) => p.team === 0).length, c1 = S.n - c0, okTeams = c0 === c1 && S.n >= 2;
    h += `<button class="sec" onclick="act('team')">Cambiar de equipo</button>`;
    h += `<div class="row"><input id="t0" style="flex:1" placeholder="Nombre equipo 1" value="${esc(S.tn[0])}" onchange="act('teamname',{t:0,name:this.value})"><input id="t1" style="flex:1" placeholder="Nombre equipo 2" value="${esc(S.tn[1])}" onchange="act('teamname',{t:1,name:this.value})"></div>`;
    if (S.host) {
      const bets = [0, 10, 50, 100, 500, 1000]; if (!bets.includes(S.bet)) bets.push(S.bet);
      h += `<select id="tg" onchange="window.tg=this.value"><option value="30">A 30 puntos</option><option value="15" ${window.tg === '15' ? 'selected' : ''}>A 15 puntos</option></select>
      <select onchange="act('bet',{amount:+this.value})">${bets.map((b) => `<option value="${b}" ${b === S.bet ? 'selected' : ''}>${b ? `Apuesta: 🪙 ${fmt(b)} c/u` : 'Sin apuesta'}</option>`).join('')}</select>
      <button onclick="act('start',{target:+$('tg').value})" ${okTeams ? '' : 'disabled'}>Empezar (${okTeams ? c0 + ' vs ' + c1 : 'equipos desparejos'})</button>`;
    } else h += `<div>${S.bet ? `Apuesta: 🪙 ${fmt(S.bet)} c/u<br>` : ''}Esperando que el host empiece…</div>`;
    h += `<button class="sec" onclick="leaveTruco()">Salir</button>`;
  } else h += `<button class="sec" onclick="home()">Inicio</button>`;
  app.innerHTML = h + '</div>';
}
async function leaveTruco() { const j = await act('leave'); if (j) home(); }
