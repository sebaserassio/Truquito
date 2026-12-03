// Invitar amigos: link + QR + WhatsApp. Elige solo el mejor link (internet > misma wifi) según lo que haya disponible.
let invite = { links: [], i: 0 };
async function openInvite() {
  closeInvite();
  let info = { lan: [], tunnel: null };
  try { info = await (await fetch('/server-info', { cache: 'no-store' })).json(); } catch (e) { /* sin info: se usa el link actual */ }
  const local = /^(localhost|127\.|\[::1\])/.test(location.hostname);
  const links = [];
  if (info.tunnel) links.push({ label: '🌍 Internet', url: info.tunnel, note: 'Funciona desde cualquier lugar, con datos o wifi.' });
  if (!local && !links.some((l) => l.url === location.origin)) links.push({ label: location.protocol === 'https:' ? '🌍 Internet' : '📶 Este link', url: location.origin, note: location.protocol === 'https:' ? 'Funciona desde cualquier lugar.' : 'Tienen que estar en la misma wifi.' });
  for (const u of info.lan || []) if (!links.some((l) => l.url === u)) links.push({ label: '📶 Misma wifi', url: u, note: 'Tienen que estar conectados a la misma wifi (o a tu hotspot).' });
  invite = { links, i: 0, idle: info.idleMin };
  const el = document.createElement('div');
  el.id = 'invite';
  document.body.appendChild(el);
  document.body.classList.add('noscroll');
  inviteRender();
}
function inviteRender() {
  const el = $('invite'); if (!el) return;
  const { links, i } = invite, l = links[i];
  let body;
  if (!l) body = `<div class="box" style="text-align:center">No encuentro un link para compartir.<br><small style="opacity:.8">Conectá el celular a una wifi, prendé el hotspot o activá el túnel de internet (<b>bash run.sh</b>) y probá de nuevo.</small></div>`;
  else {
    let qr = '';
    try { const q = qrcode(0, 'M'); q.addData(l.url); q.make(); qr = q.createSvgTag({ cellSize: 6, margin: 0, scalable: true }); } catch (e) { qr = ''; }
    body = `${links.length > 1 ? `<div class="mtabs" style="justify-content:center">${links.map((x, k) => `<button class="${k === i ? 'sel' : ''}" onclick="inviteTab(${k})">${x.label}</button>`).join('')}</div>` : `<div class="serif" style="text-align:center;color:var(--gold)">${l.label}</div>`}
      <div class="qr">${qr}</div>
      <div class="invurl" onclick="inviteCopy()">${esc(l.url)}</div>
      <div class="me">${esc(l.note)}<br>Escanealo con la cámara o mandalo por WhatsApp.</div>
      ${invite.idle ? `<div class="me" style="opacity:.7">El servidor se apaga solo tras ${invite.idle} min sin actividad.</div>` : ''}
      <div class="btns"><button class="wa" onclick="inviteWhatsApp()">💬 WhatsApp</button><button class="sec" onclick="inviteCopy()">📋 Copiar</button>${navigator.share ? `<button class="sec" onclick="inviteShare()">↗ Compartir</button>` : ''}</div>`;
  }
  el.innerHTML = `<div class="ibox"><div class="mhead"><b class="serif"><span class="em">📲</span> <span class="gold">Invitar amigos</span></b><button class="sec sm" onclick="closeInvite()">✕ Cerrar</button></div>${body}</div>`;
}
const inviteMsg = () => `¡Vení a jugar al Truquito! 🃏🎰 Truco, blackjack, ruleta y más entre amigos:\n${invite.links[invite.i].url}`;
function inviteTab(k) { invite.i = k; inviteRender(); Snd.click(); }
function inviteWhatsApp() { window.open('https://wa.me/?text=' + encodeURIComponent(inviteMsg()), '_blank'); }
async function inviteCopy() {
  const url = invite.links[invite.i].url;
  try { await navigator.clipboard.writeText(url); toast('Link copiado'); }
  catch (e) { const t = document.createElement('textarea'); t.value = url; document.body.appendChild(t); t.select(); try { document.execCommand('copy'); toast('Link copiado'); } catch (e2) { toast(url); } t.remove(); }
}
function inviteShare() { navigator.share({ title: 'Truquito', text: inviteMsg() }).catch(() => {}); }
function closeInvite() { const e = $('invite'); if (e) e.remove(); if (!$('manual')) document.body.classList.remove('noscroll'); }
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeInvite(); });
