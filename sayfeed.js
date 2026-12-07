// Frases para la voz del cliente. Cada juego tiene un feed: say(asiento, texto, importante) agrega una frase con número creciente
// y la view lo manda en `say`; el cliente (Voice.feed) lee solo las nuevas. Las frases son públicas: nunca llevan información oculta.
module.exports = function sayFeed(max = 8) {
  const list = []; let n = 0;
  return {
    say(seat, t, hi = false) { list.push(hi ? { n: ++n, s: seat, t, h: 1 } : { n: ++n, s: seat, t }); if (list.length > max) list.shift(); },
    list: () => list.slice(),
  };
};
