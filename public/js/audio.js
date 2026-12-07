// Voces (síntesis de voz del propio celular, sin archivos ni internet) y panel de volumen: general / efectos / voces.
// El server manda frases ({ n, s, t }: número creciente, asiento, texto); acá se leen con Voice.feed(clave, lista).
const Voice = {
  seen: {}, chosen: null, q: [], speaking: false, wd: 0, gap: 0,
  MAXQ: 4,      // si se acumulan más frases que esto, se descartan las más viejas (mejor decir lo último que ir atrasado)
  STALE_MS: 5000, // una frase que esperó más que esto ya no sirve: se saltea
  supported: () => 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined',
  pick() { // la mejor voz en español: rioplatense > latina > España; las que andan sin internet primero
    if (!this.supported()) return null;
    const rank = (v) => { const l = v.lang.replace('_', '-').toLowerCase(); return l.startsWith('es-ar') ? 0 : /^es-(419|us|mx)/.test(l) ? 1 : l.startsWith('es-es') ? 2 : l.startsWith('es') ? 3 : 9; };
    const es = speechSynthesis.getVoices().filter((v) => rank(v) < 9).sort((a, b) => rank(a) - rank(b) || (b.localService ? 1 : 0) - (a.localService ? 1 : 0));
    return (this.chosen = es[0] || null);
  },
  get level() { return Snd.effective * (Snd.vol.voice * Snd.vol.voice); },
  // Una sola voz a la vez, en cola. hi = frase importante (resultado): no se descarta por vieja ni por cola llena salvo que todo sea importante.
  say(text, seat = 0, hi = false) {
    if (!this.supported() || this.level <= 0.001) return;
    const clean = String(text).replace(/[^\p{L}\p{N}¡!¿?+.,\s-]/gu, '').replace(/\+(\d)/g, 'más $1').replace(/\s+/g, ' ').trim();
    if (!clean) return;
    this.q.push({ t: clean, s: seat, hi: !!hi, at: Date.now() });
    while (this.q.length > this.MAXQ) { const i = this.q.findIndex((x) => !x.hi); this.q.splice(i < 0 ? 0 : i, 1); }
    this.pump();
  },
  pump() {
    if (this.speaking) return;
    const now = Date.now();
    this.q = this.q.filter((x) => x.hi || now - x.at < this.STALE_MS);
    const x = this.q.shift();
    if (!x) return;
    const u = new SpeechSynthesisUtterance(x.t), v = this.chosen || this.pick();
    if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'es-AR';
    u.volume = Math.min(1, this.level); u.rate = 1.08; u.pitch = 0.8 + (x.s % 6) * 0.11; // cada asiento suena un poco distinto
    let done = false;
    const end = () => { if (done) return; done = true; clearTimeout(this.wd); this.speaking = false; this.gap = setTimeout(() => this.pump(), 120); };
    u.onend = end; u.onerror = end;
    this.speaking = true;
    clearTimeout(this.wd); this.wd = setTimeout(end, 2500 + x.t.length * 140); // algunos navegadores a veces no avisan que terminó
    try { speechSynthesis.speak(u); } catch (e) { end(); }
  },
  stop() { this.q = []; this.speaking = false; clearTimeout(this.wd); clearTimeout(this.gap); if (this.supported()) speechSynthesis.cancel(); },
  reset(key) { delete this.seen[key]; },
  // lista = frases del server { n, s, t, h }; la primera vez solo toma nota (no relee el historial al entrar a la mesa)
  feed(key, list) {
    const last = this.seen[key], max = list && list.length ? list[list.length - 1].n : 0;
    if (last === undefined || max < last) { this.seen[key] = max; return; }
    for (const x of list) if (x.n > last) this.say(x.t, x.s, !!x.h);
    this.seen[key] = Math.max(last, max);
  },
};
if (Voice.supported()) { speechSynthesis.onvoiceschanged = () => Voice.pick(); Voice.pick(); }

// ---------- panel de sonido ----------
function audioRow(k, ic, name, hint) {
  const v = Math.round(Snd.vol[k] * 100);
  return `<div class="arow"><div class="al"><span><i class="aic">${ic}</i> <b>${name}</b></span><span id="av-${k}">${v}%</span></div>
    <input type="range" min="0" max="100" step="5" value="${v}" style="--p:${v}%" oninput="audioSet('${k}',this.value)" onchange="audioTest('${k}')" aria-label="${name}">${hint ? `<small>${hint}</small>` : ''}</div>`;
}
function openAudio() {
  closeAudio();
  const el = document.createElement('div');
  el.id = 'audio';
  el.onclick = (e) => { if (e.target === el) closeAudio(); };
  const vs = Voice.supported() ? (Voice.chosen ? '' : 'No encontré una voz en español en este celular: instalá "Servicios de voz de Google" o una voz en español en los ajustes de Android.') : 'Este navegador no tiene síntesis de voz.';
  el.innerHTML = `<div class="abox"><div class="mhead"><b class="serif"><span class="em">${Snd.on ? '🔊' : '🔇'}</span> <span class="gold">Sonido y voces</span></b><button class="sec sm" onclick="closeAudio()">✕ Cerrar</button></div>
    ${audioRow('master', '🔊', 'General', 'Manda sobre todo lo demás')}
    ${audioRow('sfx', '🃏', 'Efectos', 'Cartas, fichas, campanas, vibración')}
    ${audioRow('voice', '🗣️', 'Voces', 'Los cantos y avisos en voz alta (¡Truco!, ¡UNO!…)')}
    ${typeof Chat !== 'undefined' ? audioRow('chat', '🎤', 'Chat de voz', 'Qué tan fuerte escuchás a los demás') : ''}
    ${vs ? `<div class="box" style="font-size:13px">${vs}</div>` : ''}
    ${typeof Chat !== 'undefined' ? `<div class="arow" id="achat" style="display:flex;flex-direction:column;gap:8px">${Chat.panel()}</div>` : ''}
    <div class="btns"><button class="sec" onclick="audioTest('voice',true)">▶ Probar voz</button><button class="${Snd.on ? 'no' : 'ok'}" id="amute" onclick="audioMute()">${Snd.on ? '🔇 Silenciar todo' : '🔊 Activar sonido'}</button></div></div>`;
  document.body.appendChild(el);
}
function closeAudio() { const e = $('audio'); if (e) e.remove(); }
function audioSet(k, v) { Snd.setVol(k, v / 100); const e = $('av-' + k); if (e) e.textContent = Math.round(v) + '%'; const r = e && e.closest('.arow').querySelector('input'); if (r) r.style.setProperty('--p', Math.round(v) + '%'); }
function audioTest(k, force) {
  Snd.init();
  if (k === 'voice' || force) { Voice.stop(); Voice.say('¡Truco!', 0); }
  else if (k !== 'chat') Snd.card();
}
function audioMute() { toggleSnd(); const b = $('amute'); if (b) { b.className = Snd.on ? 'no' : 'ok'; b.textContent = Snd.on ? '🔇 Silenciar todo' : '🔊 Activar sonido'; } }
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeAudio(); });
