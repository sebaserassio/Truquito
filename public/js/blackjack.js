// Pantalla del Blackjack (mesa unica contra la banca)
let B = null, bjSeen = new Set(), bjBet = 50;
const bjCall = (a, extra = {}) => api('/bj/act', { a, ...extra });

function enterBj() {
  B = null; joinTried = false; bjSeen = new Set(); screen = 'bj'; render();
  openStream('bj', '/bj/events?id=' + id, bjApply);
}
function bjApply(d) {
  window._lb = JSON.stringify(d); // el polling de respaldo no repinta lo que ya llegó por SSE
  const prev = B; B = d;
  if (B.me < 0 && !joinTried) { joinTried = true; bjCall('join'); }
  if (prev && prev.phase !== 'betting' && B.phase === 'betting') bjSeen = new Set();
  const count = (x) => x.dealer.cards.length + x.seats.reduce((a, s) => a + s.hand.length, 0);
  if (prev && count(B) > count(prev)) Snd.card();
  if (prev && prev.phase === 'playing' && B.phase === 'done' && B.me >= 0) {
    const s = B.seats[B.me];
    if (s.inRound) {
      if (s.payout > s.bet) { s.result === 'blackjack' ? Snd.bigwin() : Snd.win(); Snd.vib([50, 30, 90]); confetti(s.result === 'blackjack' ? 34 : 14); }
      else if (s.payout < s.bet) Snd.lose();
    }
  }
  render();
}
POLLS.bj = async () => {
  const r = await fetch('/bj/state?id=' + id, { cache: 'no-store' }); const t = await r.text();
  if (t !== window._lb) { window._lb = t; bjApply(JSON.parse(t)); }
};

// una carta; `key` identifica la posicion para animar solo las nuevas
function pcard(c, key, delay = 0) {
  const k = key + ':' + (c ? c.r + c.s : 'x');
  let cls = '';
  if (!bjSeen.has(k)) {
    cls = bjSeen.has(key + ':x') && c ? 'flip' : 'new'; // la tapada de la banca se da vuelta
    bjSeen.add(k);
  }
  if (!c) return `<div class="pcard back ${cls}" style="--d:${delay}s"></div>`;
  const red = c.s === '♥' || c.s === '♦';
  return `<div class="pcard ${red ? 'red' : ''} ${cls}" style="--d:${delay}s"><span class="rk">${c.r}</span><span class="su">${c.s}</span><span class="bg">${c.s}</span></div>`;
}
const scoreTag = (sc, bust, bjk) => `<span class="score ${bust ? 'bust' : bjk ? 'bjk' : ''}">${sc}</span>`;

SCREENS.bj = (app) => {
  if (!B) return (app.innerHTML = '<div class="lobby">Conectando…</div>');
  const mine = B.me >= 0 ? B.seats[B.me] : null;
  const st = { bust: 'Se pasó', bj: '¡Blackjack!', stand: 'Plantado', play: 'Jugando', idle: 'Mirando', done: '' };
  const hid = B.dealer.cards.includes(null);
  let h = hdr(B.balance) + `<div class="felt"><div class="serif" style="font-size:15px;color:var(--gold)">BANCA ${B.dealer.cards.length ? scoreTag(B.dealer.score + (hid ? '+?' : ''), !hid && B.dealer.score > 21, false) : ''}</div>
    <div class="hand-row">${B.dealer.cards.length ? B.dealer.cards.map((c, i) => pcard(c, 'd' + i, i * 0.18)).join('') : '<span style="opacity:.6">Esperando apuestas…</span>'}</div>
    <div class="arc">Blackjack paga 3 a 2 · La banca se planta en 17</div></div>`;
  h += B.seats.map((s, i) => {
    let label = st[s.state] || '', cls = '';
    if (B.phase === 'done' && s.inRound) {
      const net = s.payout - s.bet;
      label = s.result === 'push' ? 'Empate' : s.result === 'blackjack' ? `¡Blackjack! +${fmt(net)}` : net > 0 ? `Ganó +${fmt(net)}` : `Perdió −${fmt(s.bet)}`;
      cls = s.result === 'push' ? 'push' : net > 0 ? 'win' : 'lose';
    }
    const seatCls = (B.phase === 'done' && s.inRound) ? (s.payout > s.bet ? 'won' : s.payout < s.bet ? 'lost' : '') : '';
    return `<div class="seat ${i === B.me ? 'me' : ''} ${B.turn === i ? 'turn' : ''} ${seatCls}"><div class="nm"><span>${esc(s.name)}${i === B.me ? ' (vos)' : ''}${s.online ? '' : ' 💤'}</span><span>${s.bet ? miniChip(s.bet).replace('chip mini', 'chip mini') : ''}</span></div>
      <div class="hand-row">${s.hand.map((c, j) => pcard(c, 's' + i + '_' + j, j * 0.18 + 0.1)).join('') || '<small style="opacity:.5">—</small>'}${s.hand.length ? scoreTag(s.score, s.score > 21, s.state === 'bj') : ''}</div>
      <div class="st ${cls}">${label}</div></div>`;
  }).join('');
  h += `<div class="log">${B.log.map(esc).join('<br>') || '&nbsp;'}</div>`;
  if (mine) {
    if (B.phase === 'betting') {
      h += `<div class="me">Tu apuesta: <b style="color:var(--gold)">🪙 ${fmt(mine.bet)}</b></div>
        <div class="chips">${CHIPS.map((c) => chipBtn(c, false, `Snd.chip();bjCall('bet',{amount:${mine.bet + c}})`)).join('')}</div>
        <div class="btns">${mine.lastBet ? `<button class="sec" onclick="Snd.chip();bjCall('rebet')">Repetir ${fmt(mine.lastBet)}</button>` : ''}<button class="sec" onclick="bjCall('bet',{amount:0})">Limpiar</button>
        <button class="ok" ${mine.bet > 0 ? '' : 'disabled'} onclick="Snd.click();bjCall('deal')">Repartir</button></div>`;
    } else if (B.phase === 'playing') {
      h += B.opts.length
        ? `<div class="me turn">👉 Tu turno (30 s)</div><div class="btns"><button onclick="Snd.click();bjCall('hit')">Pedir</button><button class="no" onclick="Snd.click();bjCall('stand')">Plantarse</button>${B.opts.includes('double') ? `<button class="sec" onclick="Snd.chip();bjCall('double')">Doblar</button>` : ''}</div>`
        : `<div class="me">${B.turn >= 0 ? 'Juega ' + esc(B.seats[B.turn].name) : ''}${mine.inRound ? '' : ' · esperá la próxima ronda'}</div>`;
    } else h += `<div class="btns"><button onclick="bjCall('next')">Nueva ronda</button></div><div class="me">Arranca sola en unos segundos</div>`;
  }
  h += `<div class="btns"><button class="sec" onclick="home()">Inicio</button>${mine && !(mine.inRound && B.phase === 'playing') ? `<button class="sec" onclick="leaveBj()">Levantarme</button>` : ''}</div>`;
  app.innerHTML = h;
};
async function leaveBj() { const j = await bjCall('leave'); if (j) home(); }
