// Reglas de la ruleta europea (un solo cero). Se usa en el server (require) y en el cliente (window.RL),
// asi las apuestas validas y los pagos tienen una unica fuente de verdad.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RL = factory();
})(this, function () {
  // orden fisico de los casilleros en la rueda
  const WHEEL = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];
  const REDS = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
  const color = (n) => (n === 0 ? 'green' : REDS.has(n) ? 'red' : 'black');
  const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
  const all = range(1, 36);

  // apuestas externas: mult = lo que devuelve por unidad apostada (incluye lo apostado)
  const OUT = {
    red: { nums: all.filter((n) => REDS.has(n)), mult: 2 },
    black: { nums: all.filter((n) => !REDS.has(n)), mult: 2 },
    even: { nums: all.filter((n) => n % 2 === 0), mult: 2 },
    odd: { nums: all.filter((n) => n % 2 === 1), mult: 2 },
    low: { nums: range(1, 18), mult: 2 },
    high: { nums: range(19, 36), mult: 2 },
    dozen1: { nums: range(1, 12), mult: 3 },
    dozen2: { nums: range(13, 24), mult: 3 },
    dozen3: { nums: range(25, 36), mult: 3 },
    col1: { nums: all.filter((n) => n % 3 === 1), mult: 3 },
    col2: { nums: all.filter((n) => n % 3 === 2), mult: 3 },
    col3: { nums: all.filter((n) => n % 3 === 0), mult: 3 },
  };
  const outside = (kind) => (Object.prototype.hasOwnProperty.call(OUT, kind) ? OUT[kind] : null);

  const key = (nums) => nums.slice().sort((a, b) => a - b).join('-');
  const COMBOS = new Map();
  const add = (nums, mult) => COMBOS.set(key(nums), mult);
  for (let n = 0; n <= 36; n++) add([n], 36); // pleno 35:1
  for (let r = 0; r < 12; r++) {
    const a = 3 * r + 1;
    add([a, a + 1], 18); add([a + 1, a + 2], 18); // caballo horizontal 17:1
    add([a, a + 1, a + 2], 12); // calle 11:1
    if (r < 11) {
      add([a, a + 1, a + 2, a + 3, a + 4, a + 5], 6); // linea 5:1
      add([a, a + 1, a + 3, a + 4], 9); add([a + 1, a + 2, a + 4, a + 5], 9); // cuadro 8:1
    }
  }
  for (let n = 1; n <= 33; n++) add([n, n + 3], 18); // caballo vertical
  add([0, 1], 18); add([0, 2], 18); add([0, 3], 18);
  add([0, 1, 2], 12); add([0, 2, 3], 12); // trios con el cero
  add([0, 1, 2, 3], 9); // primeros cuatro

  // mult de una combinacion de numeros (0 si no es una apuesta valida de la mesa)
  function combo(nums) {
    if (!Array.isArray(nums) || nums.length < 1 || nums.length > 6) return 0;
    const v = nums.map(Number);
    if (v.some((n) => !Number.isInteger(n) || n < 0 || n > 36) || new Set(v).size !== v.length) return 0;
    return COMBOS.get(key(v)) || 0;
  }
  return { WHEEL, REDS, color, outside, combo, key, KINDS: Object.keys(OUT) };
});
