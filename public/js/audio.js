// Voces (síntesis de voz del propio celular, sin archivos ni internet) y panel de volumen: general / efectos / voces.
// El server manda frases ({ n, s, t }: número creciente, asiento, texto); acá se leen con Voice.feed(clave, lista).
const VOICE_GOOD = /neural|natural|premium|enhanced|mejorad|wavenet|studio|online|network|siri|\bhd\b|high|alta calidad/i; // suelen sonar mucho mejor
const VOICE_POOR = /compact|embedded|x-low|\blow\b|espeak|festival|robot/i; // las robóticas
const Voice = {
  seen: {}, chosen: null, q: [], speaking: false, wd: 0, gap: 0, bad: new Set(), // bad: voces de red que fallaron en esta sesión
  clips: null, cur: null, warmed: '', // clips: índice de las frases pregrabadas (/audio/voz/index.json); cur: el clip que está sonando
  MAXQ: 4,      // si se acumulan más frases que esto, se descartan las más viejas (mejor decir lo último que ir atrasado)
  STALE_MS: 5000, // una frase que esperó más que esto ya no sirve: se saltea
  supported: () => 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined',
  get rate() { const r = +localStorage.getItem('voicerate'); return r >= 0.7 && r <= 1.6 ? r : 1.05; },
  // Puntaje de una voz: calidad primero (neuronal/de red > normal > robótica), después acento (rioplatense > latino > España).
  // Las voces de red (no locales) puntúan alto solo si hay internet; si fallan, se descartan y se cae a una local.
  score(v) {
    const l = String(v.lang || '').replace('_', '-').toLowerCase();
    if (!l.startsWith('es')) return -1e9;
    let s = l.startsWith('es-ar') ? 30 : /^es-(419|us|mx|co|cl|uy|pe|ve|py|bo|ec)/.test(l) ? 22 : l.startsWith('es-es') ? 15 : 8;
    if (VOICE_GOOD.test(v.name)) s += 60;
    if (VOICE_POOR.test(v.name)) s -= 40;
    if (!v.localService) s += navigator.onLine === false || this.bad.has(v.voiceURI) ? -100 : 25;
    return s + (v.default ? 2 : 0);
  },
  list() { return this.supported() ? speechSynthesis.getVoices().filter((v) => this.score(v) > -1e8).sort((a, b) => this.score(b) - this.score(a)) : []; },
  auto() { return this.list()[0] || null; },
  // la voz que elegió la persona en el panel (si sigue existiendo) o la mejor automática
  pick() {
    if (!this.supported()) return null;
    const want = localStorage.getItem('voicepick');
    const mine = want && this.list().find((v) => v.voiceURI === want && !this.bad.has(v.voiceURI));
    return (this.chosen = mine || this.auto());
  },
  get level() { return Snd.effective * (Snd.vol.voice * Snd.vol.voice); },
  // Una sola voz a la vez, en cola. hi = frase importante (resultado): no se descarta por vieja ni por cola llena salvo que todo sea importante.
  say(text, seat = 0, hi = false) {
    if (this.level <= 0.001) return;
    const clean = String(text).replace(/[^\p{L}\p{N}¡!¿?+.,\s-]/gu, '').replace(/\+(\d)/g, 'más $1').replace(/\s+/g, ' ').trim();
    if (!clean) return;
    const url = this.clipUrl(clean);
    if (!this.supported() && !url) return;
    this.q.push({ t: clean, s: seat, hi: !!hi, at: Date.now(), url });
    while (this.q.length > this.MAXQ) { const i = this.q.findIndex((x) => !x.hi); this.q.splice(i < 0 ? 0 : i, 1); }
    this.pump();
  },
  pump() {
    if (this.speaking) return;
    const now = Date.now();
    this.q = this.q.filter((x) => x.hi || now - x.at < this.STALE_MS);
    const x = this.q.shift();
    if (!x) return;
    if (x.url) return this.playClip(x);
    const u = new SpeechSynthesisUtterance(x.t), v = this.chosen && !this.bad.has(this.chosen.voiceURI) ? this.chosen : this.pick();
    if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'es-AR';
    u.volume = Math.min(1, this.level); u.rate = this.rate; u.pitch = 0.9 + (x.s % 6) * 0.04; // cada asiento suena apenas distinto (sin deformar la voz)
    let done = false, started = false;
    const end = (failed) => {
      if (done) return; done = true; clearTimeout(this.wd); this.speaking = false;
      if (failed && v && !v.localService && !x.retry) { this.bad.add(v.voiceURI); this.chosen = null; x.retry = 1; this.q.unshift(x); } // voz de red caída: se reintenta con la mejor local
      this.gap = setTimeout(() => this.pump(), 120);
    };
    u.onstart = () => { started = true; };
    u.onend = () => end(false);
    u.onerror = (e) => end(!(e && /interrupted|canceled/.test(e.error || '')));
    this.speaking = true;
    clearTimeout(this.wd);
    // una voz de red que no arranca en 2,5 s se da por caída; el resto, por si el navegador no avisa que terminó
    this.wd = setTimeout(() => { if (v && !v.localService && !started) { try { speechSynthesis.cancel(); } catch (e) { /* nada */ } end(true); } else end(false); }, (v && !v.localService ? 2500 : 2500 + x.t.length * 140));
    try { speechSynthesis.speak(u); } catch (e) { end(true); }
  },
  stop() { this.q = []; this.speaking = false; clearTimeout(this.wd); clearTimeout(this.gap); if (this.cur) { try { this.cur.pause(); } catch (e) { /* nada */ } this.cur = null; } if (this.supported()) speechSynthesis.cancel(); },
  // ---------- clips pregrabados (voz neuronal gratuita, ver docs/audio-voces-y-chat.md) ----------
  // Solo para las frases fijas ("¡Truco!", "Sale el 17, negro"…); las que llevan nombres o montos las dice la voz del celular.
  // Elección en el panel 🔊 (`localStorage.voiceclip`: 'ar' | 'mx' | 'off'); por defecto la argentina.
  get clipVoice() {
    if (!this.clips) return null;
    const ids = Object.keys(this.clips.voces || {}), m = localStorage.getItem('voiceclip');
    return m === 'off' ? null : ids.includes(m) ? m : ids.includes('ar') ? 'ar' : ids[0] || null;
  },
  clipUrl(clean) { const v = this.clipVoice, f = v && this.clips.frases[clean.toLowerCase()]; return f ? `/audio/voz/${v}/${f}.mp3` : null; },
  async loadClips() {
    try { const r = await fetch('/audio/voz/index.json'); if (r.ok) { this.clips = await r.json(); this.warm(); } } catch (e) { /* sin clips: voz del celular */ }
  },
  // baja los clips de la voz elegida en segundo plano (quedan en el caché del navegador): así suenan sin demora cuando hacen falta
  async warm() {
    const v = this.clipVoice; if (!v || this.warmed === v || (navigator.connection && navigator.connection.saveData)) return;
    this.warmed = v;
    for (const f of Object.values(this.clips.frases)) {
      if (this.warmed !== v) return;
      try { await fetch(`/audio/voz/${v}/${f}.mp3`); } catch (e) { return; }
      await new Promise((r) => setTimeout(r, 40));
    }
  },
  playClip(x) {
    let done = false;
    const a = new Audio(x.url); a.volume = Math.min(1, this.level);
    const fin = (ok) => { // ok=false: el clip falló (red, formato, bloqueo de reproducción): esa frase se dice con la voz del celular
      if (done) return; done = true; clearTimeout(this.wd); this.cur = null; this.speaking = false;
      if (!ok) { x.url = null; if (this.supported()) this.q.unshift(x); }
      this.gap = setTimeout(() => this.pump(), ok ? 120 : 0);
    };
    a.onended = () => fin(true); a.onerror = () => fin(false);
    this.speaking = true; this.cur = a;
    clearTimeout(this.wd); this.wd = setTimeout(() => { try { a.pause(); } catch (e) { /* nada */ } fin(false); }, 6000); // ningún clip dura tanto
    try { const pr = a.play(); if (pr && pr.catch) pr.catch(() => fin(false)); } catch (e) { fin(false); }
  },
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
setTimeout(() => Voice.loadClips(), 1500); // después de que la pantalla de inicio ya cargó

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
  const vs = Voice.supported() ? (Voice.pick() ? '' : 'No encontré una voz en español en este celular: instalá "Servicios de voz de Google" o una voz en español en los ajustes de Android.') : 'Este navegador no tiene síntesis de voz.';
  el.innerHTML = `<div class="abox"><div class="mhead"><b class="serif"><span class="em">${Snd.on ? '🔊' : '🔇'}</span> <span class="gold">Sonido y voces</span></b><button class="sec sm" onclick="closeAudio()">✕ Cerrar</button></div>
    ${audioRow('master', '🔊', 'General', 'Manda sobre todo lo demás')}
    ${audioRow('sfx', '🃏', 'Efectos', 'Cartas, fichas, campanas, vibración')}
    ${audioRow('voice', '🗣️', 'Voces', 'Los cantos y avisos en voz alta (¡Truco!, ¡UNO!…)')}
    ${audioClipHtml()}
    ${vs ? `<div class="box" style="font-size:13px">${vs}</div>` : audioVoiceHtml()}
    ${typeof Chat !== 'undefined' ? audioRow('chat', '🎤', 'Chat de voz', 'Qué tan fuerte escuchás a los demás') : ''}
    ${typeof Chat !== 'undefined' ? `<div class="arow" id="achat" style="display:flex;flex-direction:column;gap:8px">${Chat.panel()}</div>` : ''}
    ${audioGfxHtml()}
    <div class="btns"><button class="sec" onclick="audioTest('voice',true)">▶ Probar voz</button><button class="${Snd.on ? 'no' : 'ok'}" id="amute" onclick="audioMute()">${Snd.on ? '🔇 Silenciar todo' : '🔊 Activar sonido'}</button></div></div>`;
  document.body.appendChild(el);
}
// ---------- gráficos: Automática / Alta / Liviana / Sin 3D ----------
// Los juegos 3D (ruleta, La Vida) consultan `Gfx.use3d` (false = usar la versión 2D) y `Gfx.low` (true = menos resolución, sin sombras,
// texturas chicas) y le informan a `Gfx.report(msPorFrame)` cuánto tarda cada cuadro; en "Automática", si el promedio de 40 cuadros seguidos
// pasa de 38 ms (menos de ~26 fps) se pasa a liviana y se acuerda para la próxima. `Gfx.onChange(fn)` avisa cuando cambia el modo.
const Gfx = {
  cbs: [], frames: [],
  get mode() { const m = localStorage.getItem('gfx'); return m === 'high' || m === 'low' || m === '2d' ? m : 'auto'; },
  set mode(m) { if (m === 'auto') localStorage.removeItem('gfx'); else localStorage.setItem('gfx', m); localStorage.removeItem('gfxauto'); this.frames = []; this.cbs.forEach((f) => { try { f(this.mode); } catch (e) { /* un juego roto no frena a los demás */ } }); },
  get use3d() { return this.mode !== '2d'; },
  get low() { return this.mode === 'low' || (this.mode === 'auto' && localStorage.getItem('gfxauto') === '1'); },
  report(ms) {
    if (this.mode !== 'auto' || this.low || !(ms > 0)) return;
    this.frames.push(ms); if (this.frames.length > 40) this.frames.shift();
    if (this.frames.length >= 40 && this.frames.reduce((a, b) => a + b, 0) / 40 > 38) {
      localStorage.setItem('gfxauto', '1'); this.frames = [];
      toast('Gráficos livianos activados para que ande fluido (se cambia en 🔊)');
      this.cbs.forEach((f) => { try { f('low'); } catch (e) { /* nada */ } });
    }
  },
  onChange(fn) { this.cbs.push(fn); return () => { this.cbs = this.cbs.filter((x) => x !== fn); }; },
};
function audioGfxHtml() {
  const m = Gfx.mode, o = (v, t) => `<option value="${v}" ${m === v ? 'selected' : ''}>${t}</option>`;
  return `<div class="arow"><div class="al"><span><i class="aic">🎞️</i> <b>Gráficos</b></span><span>${m === 'auto' && Gfx.low ? 'liviana (automática)' : ''}</span></div>
    <select id="agfx" onchange="Gfx.mode=this.value;audioGfxRefresh()" aria-label="Calidad de los gráficos">${o('auto', 'Automática (recomendada)')}${o('high', 'Alta')}${o('low', 'Liviana (más fluida, menos detalle)')}${o('2d', 'Sin 3D (2D)')}</select>
    <small>Afecta a la ruleta y a La Vida. Si va lenta o el celular se calienta, probá "Liviana" o "Sin 3D".</small></div>`;
}
function audioGfxRefresh() { const e = $('agfx'); if (e) e.value = Gfx.mode; }

// ---------- elegir la voz ----------
function audioVoiceName(v) { const l = v.lang.replace('_', '-'); return `${v.name.replace(/\s*-?\s*\(?(es|spanish)[-_ ]?\w*\)?$/i, '') || v.name} · ${l}${v.localService ? '' : ' · online'}`; }
function audioVoiceHtml() {
  const list = Voice.list(), cur = Voice.pick(), saved = localStorage.getItem('voicepick') || '', auto = Voice.auto();
  const rate = Math.round(Voice.rate * 100);
  const poor = auto && Voice.score(auto) < 40;
  return `<div class="arow"><div class="al"><span><i class="aic">🗣️</i> <b>Voz</b></span><span id="avname">${cur ? esc(audioVoiceName(cur)) : ''}</span></div>
    <select id="avoice" onchange="audioPickVoice(this.value)" aria-label="Elegir la voz">
      <option value="" ${saved ? '' : 'selected'}>Automática${auto ? ' (' + esc(audioVoiceName(auto)) + ')' : ''}</option>
      ${list.map((v) => `<option value="${esc(v.voiceURI)}" ${saved === v.voiceURI ? 'selected' : ''}>${esc(audioVoiceName(v))}</option>`).join('')}
    </select>
    <div class="al" style="margin-top:8px"><span>Velocidad</span><span id="av-rate">${rate}%</span></div>
    <input type="range" min="70" max="140" step="5" value="${rate}" style="--p:${Math.round((rate - 70) / 70 * 100)}%" oninput="audioRate(this.value)" onchange="audioTest('voice',true)" aria-label="Velocidad de la voz">
    <small>Se guarda en este celular. Cada jugador oye con su propia voz.</small>
    ${poor ? `<details style="margin-top:6px;font-size:12px;opacity:.85"><summary>¿Suena robótica? Cómo mejorarla</summary>En Android: Ajustes → Administración general → Texto a voz → ⚙ de "Servicios de voz de Google" → Instalar datos de voz → Español. Después volvé acá y elegí la voz nueva.</details>` : ''}</div>`;
}
function audioClipHtml() {
  if (!Voice.clips) return '';
  const cur = Voice.clipVoice, o = (v, t) => `<option value="${v}" ${(cur || 'off') === v ? 'selected' : ''}>${t}</option>`;
  return `<div class="arow"><div class="al"><span><i class="aic">🎙️</i> <b>Voz de los cantos</b></span><span></span></div>
    <select id="aclip" onchange="audioPickClip(this.value)" aria-label="Voz de los cantos">${Object.entries(Voice.clips.voces).map(([k, v]) => o(k, esc(v.nombre))).join('')}${o('off', 'Voz del celular')}</select>
    <small>Grabada, para frases fijas como "¡Truco!" o "Sale el 17, negro". Lo que lleva nombres o montos lo dice la voz del celular.</small></div>`;
}
function audioPickClip(v) { localStorage.setItem('voiceclip', v); Voice.warm(); audioTest('voice', true); }
function audioPickVoice(uri) { if (uri) localStorage.setItem('voicepick', uri); else localStorage.removeItem('voicepick'); Voice.bad.clear(); Voice.pick(); audioTest('voice', true); const h = $('avname'); if (h && Voice.chosen) h.textContent = audioVoiceName(Voice.chosen); }
function audioRate(v) { localStorage.setItem('voicerate', (v / 100).toFixed(2)); const e = $('av-rate'); if (e) { e.textContent = Math.round(v) + '%'; e.closest('.arow').querySelector('input[type=range]').style.setProperty('--p', Math.round((v - 70) / 70 * 100) + '%'); } }
function closeAudio() { const e = $('audio'); if (e) e.remove(); }
function audioSet(k, v) { Snd.setVol(k, v / 100); const e = $('av-' + k); if (e) e.textContent = Math.round(v) + '%'; const r = e && e.closest('.arow').querySelector('input'); if (r) r.style.setProperty('--p', Math.round(v) + '%'); }
function audioTest(k, force) {
  Snd.init();
  if (k === 'voice' || force) { Voice.stop(); Voice.say('¡Truco!', 0); }
  else if (k !== 'chat') Snd.card();
}
function audioMute() { toggleSnd(); const b = $('amute'); if (b) { b.className = Snd.on ? 'no' : 'ok'; b.textContent = Snd.on ? '🔇 Silenciar todo' : '🔊 Activar sonido'; } }
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeAudio(); });
