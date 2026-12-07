// Simulador de speechSynthesis para tests de UI con Playwright (no es un test; lo usa quien verifica las voces a mano). Copiado de la sesión de trabajo.
// Simulador de speechSynthesis para Playwright: await page.addInitScript({ path: '<este archivo>' }) ANTES de page.goto.
// Imita un navegador real: una voz a la vez, cada frase dura ~ (250 ms + 70 ms por carácter) / rate, y si se llama speak()
// mientras ya está hablando la frase queda en la cola INTERNA del navegador (lo contamos en queuedWhileSpeaking: debe ser 0,
// porque Voice ya encola por su cuenta).
// Después de cargar la página: await page.evaluate(() => window.__speechHook())  (mide cuánto tarda cada frase en empezar).
// Al final: const r = await page.evaluate(() => window.__speechReport());
(() => {
  const S = (window.__speech = { enq: [], spoken: [], queuedWhileSpeaking: 0, cancels: 0, cur: null, internalQ: [] });
  const dur = (u) => (250 + u.text.length * 70) / (u.rate || 1);
  function startNext() {
    if (S.cur || !S.internalQ.length) return;
    const u = S.internalQ.shift();
    // window.__netDown = true simula que las voces de red (localService:false) fallan
    if (window.__netDown && u.voice && u.voice.localService === false) { S.netFails = (S.netFails || 0) + 1; setTimeout(() => { if (u.onerror) u.onerror({ error: 'network' }); startNext(); }, 30); return; }
    if (u.onstart) setTimeout(() => u.onstart({}), 0);
    S.voicesUsed = S.voicesUsed || []; S.voicesUsed.push(u.voice ? u.voice.name : '(sin voz)');
    const rec = { text: u.text, t0: performance.now(), t1: 0, dur: dur(u), seat: u.pitch };
    S.cur = rec; S.spoken.push(rec);
    rec.timer = setTimeout(() => { rec.t1 = performance.now(); S.cur = null; if (u.onend) u.onend({}); startNext(); }, rec.dur);
  }
  window.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; this.volume = 1; this.rate = 1; this.pitch = 1; this.lang = ''; this.voice = null; } };
  Object.defineProperty(window, 'speechSynthesis', { configurable: true, writable: true, value: {
    speaking: false, onvoiceschanged: null,
    getVoices: () => window.__voices || [{ name: 'Fake es-AR', lang: 'es-AR', localService: true, default: true, voiceURI: 'fake-ar' }],
    speak(u) { if (S.cur || S.internalQ.length) S.queuedWhileSpeaking++; S.internalQ.push(u); startNext(); },
    cancel() { S.cancels++; S.internalQ = []; if (S.cur) { clearTimeout(S.cur.timer); S.cur.t1 = performance.now(); S.cur.cut = true; S.cur = null; } },
  } });
  window.__speechHook = () => { // registra el momento en que cada frase entra a la cola de Voice
    const orig = Voice.say.bind(Voice);
    Voice.say = (text, seat, hi) => { S.enq.push({ text, at: performance.now(), hi: !!hi }); return orig(text, seat, hi); };
  };
  window.__speechReport = () => {
    // Voice limpia el texto antes de hablar (sin emojis, "+2" -> "más 2"): se normaliza igual para emparejar frases con lo que se dijo
    const norm = (t) => String(t).replace(/[^\p{L}\p{N}¡!¿?+.,\s-]/gu, '').replace(/\+(\d)/g, 'más $1').replace(/\s+/g, ' ').trim().toLowerCase();
    const lat = []; let k = 0; // Voice es FIFO: cada frase dicha corresponde a la próxima encolada con el mismo texto (las salteadas quedan "dropped")
    for (const r of S.spoken) {
      let j = k; while (j < S.enq.length && norm(S.enq[j].text) !== norm(r.text)) j++;
      if (j < S.enq.length) { lat.push({ ms: Math.round(r.t0 - S.enq[j].at), hi: S.enq[j].hi }); k = j + 1; }
    }
    const ms = lat.map((x) => x.ms), hi = lat.filter((x) => x.hi).map((x) => x.ms);
    return {
      enqueued: S.enq.length, spoken: S.spoken.length, dropped: S.enq.length - S.spoken.length,
      queuedWhileSpeaking: S.queuedWhileSpeaking, cut: S.spoken.filter((r) => r.cut).length,
      maxLatencyMs: ms.length ? Math.max(...ms) : 0, avgLatencyMs: ms.length ? Math.round(ms.reduce((a, b) => a + b, 0) / ms.length) : 0,
      maxLatencyImportantMs: hi.length ? Math.max(...hi) : 0,
      maxPhraseChars: Math.max(0, ...S.spoken.map((r) => r.text.length)),
      phrases: S.spoken.map((r) => `${Math.round(r.t0)}ms ${r.text}`),
    };
  };
})();
