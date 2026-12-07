// Lista de las frases FIJAS que dicen los juegos (las que no llevan nombres ni montos). Se pregrabaron con una voz neuronal gratuita (Piper);
// el resto (nombres, montos) lo dice la voz del celular. Si un juego agrega una frase fija nueva, se agrega acá y se vuelve a generar (ver docs/audio-voces-y-chat.md).
// Uso: `node tools/voz/frases.js > tools/voz/frases.json`
const RL = require('../../public/js/shared-roulette.js');
const COLORES = ['rojo', 'amarillo', 'verde', 'azul'];
const P = []; // { text, pron? }: text = lo que manda el server; pron = cómo pronunciarlo si la voz lo lee mal
const add = (text, pron) => P.push(pron ? { text, pron } : { text });

// Truco
['¡Envido!', '¡Real Envido!', '¡Falta Envido!', '¡Truco!', '¡Retruco!', '¡Vale Cuatro!', '¡Quiero!', 'No quiero', 'Me voy al mazo'].forEach((t) => add(t));
// Truco, punta y hacha (duelos de 2 contra 2: 2 duelos; de 3 contra 3: 3 duelos)
['Punta y hacha', 'Duelo 1 de 2', 'Duelo 2 de 2', 'Duelo 1 de 3', 'Duelo 2 de 3', 'Duelo 3 de 3'].forEach((t) => add(t));
// Uno
['¡Salto!', '¡Reversa!', '¡Más dos!', '¡UNO!', '¡Cazado!'].forEach((t) => add(t));
for (const c of COLORES) { add(`¡Más cuatro! ${c}`); add(`Comodín, ${c}`); }
// Ruleta
['No va más', 'Hagan sus juegos', 'Sale el cero', 'Sale el doble cero', 'Gana la banca'].forEach((t) => add(t));
for (let n = 1; n <= 36; n++) add(`Sale el ${n}, ${{ red: 'rojo', black: 'negro' }[RL.color(n)]}`);
// Póker
add('Flop', 'Flop'); add('Turn', 'Térn'); add('River', 'Ríver');
// La Vida
['Cobra el sueldo', 'Carta de Suerte', 'Carta de Imprevisto', 'Operativo, va preso', 'Va preso', 'Guarda la carta de salir libre', 'Va al próximo transporte', 'Va al próximo servicio',
  'Trato cerrado', 'Usa su carta y sale', 'Paga 50 y sale', '¡Empate entre dos!', 'Sacó dobles, sale de la comisaría', 'Tres dobles seguidos, ¡preso!', 'Retrocede 3 lugares'].forEach((t) => add(t));
for (let s = 2; s <= 12; s++) add(`Sacó ${s}`);
for (let s = 2; s <= 12; s += 2) add(`Sacó ${s}, dobles`);
for (let s = 3; s <= 11; s++) { add(`Sacó ${s}, sigue preso`); add(`Sacó ${s}, paga 50 de fianza y sale`); }

// misma limpieza que hace Voice.say en public/js/audio.js: así la clave coincide con lo que el cliente va a decir
const clave = (t) => String(t).replace(/[^\p{L}\p{N}¡!¿?+.,\s-]/gu, '').replace(/\+(\d)/g, 'más $1').replace(/\s+/g, ' ').trim().toLowerCase();
const slug = (t) => clave(t).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const vistos = new Set();
const out = P.map((p) => ({ clave: clave(p.text), slug: slug(p.text), text: p.text, pron: p.pron || p.text })).filter((p) => !vistos.has(p.clave) && vistos.add(p.clave));
console.log(JSON.stringify(out, null, 1));
