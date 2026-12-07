// Chat de voz: SOLO señalización. El audio viaja directo de celular a celular (WebRTC), no pasa por este server.
// Sala única y global (se puede charlar mientras se juega a cualquier cosa). Malla completa: cada uno se conecta con cada uno,
// por eso el tope es chico (6). Los peers se identifican por nombre de usuario; el token (secreto) nunca sale del server.
const MAX = +process.env.VOICE_MAX || 6;
const STALE_MS = +process.env.VOICE_STALE_MS || 12000; // sin sondear por tanto tiempo = se fue (celular bloqueado, sin red)
// STUN público gratuito, solo para descubrir la IP pública cuando se juega por internet (en la misma wifi no hace falta).
// VOICE_STUN="" lo apaga (chat solo en la misma red); VOICE_STUN="stun:a,stun:b" usa otros.
const STUN = (process.env.VOICE_STUN === undefined ? 'stun:stun.l.google.com:19302,stun:stun1.l.google.com:19302' : process.env.VOICE_STUN).split(',').map((x) => x.trim()).filter(Boolean);

module.exports = function (db) {
  const room = new Map(); // nombre -> { id (token), box: [], seen }
  const sweep = () => { const now = Date.now(); for (const [n, p] of room) if (now - p.seen > STALE_MS) room.delete(n); };
  const peers = () => [...room.keys()];
  const nameOf = (id) => { const u = db.byId(id); return u ? u.name : null; };

  const ice = () => (STUN.length ? [{ urls: STUN }] : []);
  return {
    // acciones: join | leave | signal {to, data}; devuelven null o texto de error
    act(id, m) {
      const name = nameOf(id);
      if (!name) return 'Sesión inválida';
      sweep();
      if (m.a === 'join') {
        if (!room.has(name) && room.size >= MAX) return `El chat de voz está lleno (máx ${MAX})`;
        room.set(name, { id, box: [], seen: Date.now() });
        return null;
      }
      if (m.a === 'leave') { room.delete(name); return null; }
      if (m.a === 'signal') {
        const me = room.get(name), to = room.get(String(m.to));
        if (!me) return 'No estás en el chat de voz';
        if (!to) return null; // se fue: la señal se pierde, no es un error
        const data = JSON.stringify(m.data || {});
        if (data.length > 20000) return 'Señal demasiado grande';
        if (to.box.length < 200) to.box.push({ from: name, data: JSON.parse(data) });
        return null;
      }
      return 'Acción desconocida';
    },
    // sondeo: quiénes están y los mensajes pendientes (se vacían al leerlos)
    poll(id) {
      const name = nameOf(id);
      sweep();
      const me = name && room.get(name);
      if (!me) return { in: false, peers: peers(), msgs: [], max: MAX };
      me.seen = Date.now();
      const msgs = me.box; me.box = [];
      return { in: true, me: name, peers: peers(), msgs, max: MAX, ice: ice() };
    },
    has: (id) => { const n = nameOf(id); return !!n && room.has(n); },
    clear: () => room.clear(),
  };
};
