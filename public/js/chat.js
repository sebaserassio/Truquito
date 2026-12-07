// Chat de voz (WebRTC, malla completa). El server solo hace de "cartero" de señales (/voice/*); el audio va directo entre celulares.
// Quien tiene el nombre menor en el orden alfabético inicia la conexión con cada par, así nunca hay dos ofertas cruzadas.
// El micrófono exige contexto seguro: https (link de internet/túnel) o localhost (el celular que aloja).
const Chat = {
  active: false, muted: false, stream: null, conns: {}, timer: 0, ice: [], peers: [], me: '', max: 6,
  get supported() { return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.RTCPeerConnection); },
  why() { return window.isSecureContext ? 'Este navegador no permite chat de voz.' : 'El micrófono solo anda con https: entrá por el link de internet (el túnel) o desde el celular que aloja el server.'; },

  async join() {
    if (this.active) return;
    if (!this.supported) return toast(this.why());
    try { this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false }); }
    catch (e) { return toast('No pude usar el micrófono: dale permiso al navegador'); }
    if (!(await api('/voice/act', { a: 'join' }))) { this.stream.getTracks().forEach((t) => t.stop()); this.stream = null; return; }
    this.active = true; this.muted = false; this.setMic(); this.ui();
    this.loop();
  },
  async leave() {
    clearTimeout(this.timer);
    if (!this.active && !this.stream) return;
    this.active = false;
    for (const n of Object.keys(this.conns)) this.drop(n);
    if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
    this.stream = null; this.peers = [];
    this.ui();
    try { await api('/voice/act', { a: 'leave' }); } catch (e) { /* sin conexión: el server lo da de baja solo */ }
  },
  toggleMic() { if (!this.active) return this.join(); this.muted = !this.muted; this.setMic(); this.ui(); },
  setMic() { if (this.stream) this.stream.getAudioTracks().forEach((t) => (t.enabled = !this.muted)); },
  applyVol() { const v = Snd.effective * curve(Snd.vol.chat); for (const c of Object.values(this.conns)) c.audio.volume = Math.min(1, v); },

  async loop() {
    if (!this.active) return;
    try { await this.poll(); } catch (e) { /* red caída: se reintenta */ }
    const linking = Object.values(this.conns).some((c) => c.pc.connectionState !== 'connected') || this.peers.some((n) => !this.conns[n]);
    this.timer = setTimeout(() => this.loop(), linking ? 1000 : 3000); // rápido mientras se conectan, tranquilo después
  },
  async poll() {
    const r = await fetch('/voice/poll?id=' + id, { cache: 'no-store' });
    const d = await r.json();
    if (!this.active) return;
    if (!d.in) { await api('/voice/act', { a: 'join' }); return; } // el server nos dio de baja (celular dormido): volvemos a entrar
    this.ice = d.ice || []; this.me = d.me; this.max = d.max;
    this.peers = d.peers.filter((n) => n !== d.me);
    for (const m of d.msgs) await this.onSignal(m.from, m.data);
    for (const n of this.peers) if (!this.conns[n] && d.me < n) await this.connect(n, true);
    for (const [n, c] of Object.entries(this.conns)) {
      if (!this.peers.includes(n)) this.drop(n);
      else if (c.init && c.pc.connectionState !== 'connected' && Date.now() - c.t0 > 10000) this.drop(n); // oferta perdida o sin respuesta: se reintenta
    }
    this.ui();
  },

  send(to, data) { return api('/voice/act', { a: 'signal', to, data }); },
  async connect(name, initiator, g) {
    g = g || Math.random().toString(36).slice(2, 10);
    const pc = new RTCPeerConnection({ iceServers: this.ice });
    const audio = new Audio(); audio.autoplay = true; audio.playsInline = true;
    const c = { pc, g, audio, init: initiator, queue: [], out: [], flush: 0, t0: Date.now() };
    this.conns[name] = c;
    for (const t of this.stream.getAudioTracks()) pc.addTrack(t, this.stream);
    try { // voz liviana: ~24 kbps por par
      const s = pc.getSenders()[0], p = s && s.getParameters(); if (p) { p.encodings = p.encodings && p.encodings.length ? p.encodings : [{}]; p.encodings[0].maxBitrate = 24000; await s.setParameters(p); }
    } catch (e) { /* no todos los navegadores lo permiten */ }
    pc.ontrack = (e) => { audio.srcObject = e.streams[0]; this.applyVol(); audio.play().catch(() => {}); this.ui(); };
    pc.onicecandidate = (e) => { // se juntan unos ms y se mandan de a varios: menos pedidos al server (que es un celular)
      if (!e.candidate) return;
      c.out.push(e.candidate.toJSON ? e.candidate.toJSON() : e.candidate);
      if (!c.flush) c.flush = setTimeout(() => { c.flush = 0; const cs = c.out; c.out = []; this.send(name, { t: 'ice', g, c: cs }); }, 250);
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' && c.init && this.conns[name] === c) this.drop(name); // el que inicia reintenta en el próximo sondeo
      this.ui();
    };
    if (initiator) {
      await pc.setLocalDescription(await pc.createOffer());
      this.send(name, { t: 'offer', g, sdp: { type: pc.localDescription.type, sdp: pc.localDescription.sdp } });
    }
    return c;
  },
  async onSignal(from, d) {
    if (!this.stream) return;
    if (d.t === 'offer') {
      this.drop(from);
      const c = await this.connect(from, false, d.g);
      await c.pc.setRemoteDescription(d.sdp);
      await this.drain(c);
      await c.pc.setLocalDescription(await c.pc.createAnswer());
      this.send(from, { t: 'answer', g: d.g, sdp: { type: c.pc.localDescription.type, sdp: c.pc.localDescription.sdp } });
      return;
    }
    const c = this.conns[from];
    if (!c || c.g !== d.g) return; // señal de una conexión vieja
    if (d.t === 'answer') { await c.pc.setRemoteDescription(d.sdp); await this.drain(c); }
    else if (d.t === 'ice') { for (const x of d.c) { if (c.pc.remoteDescription) { try { await c.pc.addIceCandidate(x); } catch (e) { /* candidato tardío */ } } else c.queue.push(x); } }
  },
  async drain(c) { while (c.queue.length) { try { await c.pc.addIceCandidate(c.queue.shift()); } catch (e) { /* ignorar */ } } },
  drop(name) {
    const c = this.conns[name]; if (!c) return;
    delete this.conns[name]; clearTimeout(c.flush);
    c.pc.onconnectionstatechange = null; c.pc.close(); c.audio.srcObject = null;
  },

  // ---------- interfaz ----------
  state(n) { const c = this.conns[n], s = c && c.pc.connectionState; return s === 'connected' ? 'ok' : s === 'failed' ? 'fail' : 'wait'; },
  btn() {
    if (!this.supported && !this.active) return `<button class="mute" id="chatbtn" onclick="toast(Chat.why())" title="Chat de voz">🎤</button>`;
    return `<button class="mute ${this.active ? (this.muted ? 'micoff' : 'live') : ''}" id="chatbtn" onclick="Chat.toggleMic()" title="${this.active ? (this.muted ? 'Micrófono silenciado: tocá para hablar' : 'Hablando: tocá para silenciarte') : 'Entrar al chat de voz'}">🎙️</button>`;
  },
  ui() {
    const b = $('chatbtn'); if (b) b.outerHTML = this.btn();
    const a = $('achat'); if (a) a.innerHTML = this.panel();
  },
  panel() {
    if (!this.supported) return `<div class="box" style="font-size:13px">🎤 ${this.why()}</div>`;
    if (!this.active) return `<button class="sec" onclick="Chat.join()">🎤 Unirme al chat de voz</button><small class="idle" style="text-align:center">Hasta ${this.max} personas. El audio va directo entre celulares (liviano).</small>`;
    const names = this.peers.length ? this.peers.map((n) => `<span class="peer ${this.state(n)}"><i></i>${esc(n)}</span>`).join('') : '<small class="idle">Nadie más todavía</small>';
    return `<div><b class="serif" style="font-size:15px">🎙️ En el chat de voz</b><div class="peers">${names}</div></div>
      <div class="btns"><button class="${this.muted ? 'ok' : 'sec'}" onclick="Chat.toggleMic()">${this.muted ? '🎙️ Activar micrófono' : '🔇 Silenciar mi micrófono'}</button><button class="no" onclick="Chat.leave()">Salir del chat</button></div>`;
  },
};
window.addEventListener('pagehide', () => { if (Chat.active && id) try { fetch('/voice/act', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, a: 'leave' }) }); } catch (e) { /* nada */ } });
