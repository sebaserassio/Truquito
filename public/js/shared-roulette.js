// Reglas de la ruleta AMERICANA (38 casilleros: 0, 00 y 1-36). Se usa en el server (require) y en el cliente (window.RL),
// asi las apuestas validas, los pagos y la geometria de la mesa tienen una unica fuente de verdad.
// El 00 se representa internamente como 37.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RL = factory();
})(this, function () {
  const DZ = 37; // el doble cero
  // orden fisico de los casilleros en la rueda americana (sentido horario desde el 0)
  const WHEEL = [0, 28, 9, 26, 30, 11, 7, 20, 32, 17, 5, 22, 34, 15, 3, 24, 36, 13, 1, DZ, 27, 10, 25, 29, 12, 8, 19, 31, 18, 6, 21, 33, 16, 4, 23, 35, 14, 2];
  const REDS = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
  const color = (n) => (n === 0 || n === DZ ? 'green' : REDS.has(n) ? 'red' : 'black');
  const label = (n) => (n === DZ ? '00' : String(n));
  const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
  const all = range(1, 36);

  // apuestas externas: mult = lo que devuelve por unidad apostada (incluye lo apostado). El 0 y el 00 las pierden todas.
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

  // ---- geometria de la mesa (vertical): unidades de casillero. Columnas x=0..3 (1-4-7.. / 2-5-8.. / 3-6-9..), filas y=0..11
  // (1-2-3 arriba). Arriba de las filas esta la fila de los ceros (y de -1 a 0): el 0 ocupa x 0..1,5 (toca el 1 y la mitad
  // del 2) y el 00 ocupa x 1,5..3 (toca la otra mitad del 2 y el 3). Cada apuesta interna tiene un punto de la mesa ("ancla")
  // donde se pone la ficha: centro, borde entre dos, esquina entre cuatro, o el borde exterior izquierdo (calle y lineas).
  // `type` es el nombre de la apuesta; mult lo que devuelve por unidad (incluye lo apostado).
  const COMBOS = new Map(); // key -> mult
  const ANCH = [];          // { nums, mult, type, x, y, key }
  const add = (nums, mult, type, x, y) => {
    const s = nums.slice().sort((a, b) => a - b), k = s.join('-');
    COMBOS.set(k, mult);
    ANCH.push({ nums: s, mult, type, x, y, key: k });
  };
  const ZERO_CENTER = { 0: [0.75, -0.5], [DZ]: [2.25, -0.5] };
  add([0], 36, 'pleno', ...ZERO_CENTER[0]); add([DZ], 36, 'pleno', ...ZERO_CENTER[DZ]);
  for (let r = 0; r < 12; r++) {
    for (let c = 0; c < 3; c++) {
      const n = 3 * r + c + 1;
      add([n], 36, 'pleno', c + 0.5, r + 0.5);
      if (c < 2) add([n, n + 1], 18, 'caballo', c + 1, r + 0.5);          // caballo horizontal 17:1
      if (r < 11) add([n, n + 3], 18, 'caballo', c + 0.5, r + 1);         // caballo vertical
      if (r < 11 && c < 2) add([n, n + 1, n + 3, n + 4], 9, 'cuadro', c + 1, r + 1); // cuadro 8:1
    }
    add([3 * r + 1, 3 * r + 2, 3 * r + 3], 12, 'calle', 0, r + 0.5);       // calle 11:1
    if (r < 11) add(range(3 * r + 1, 3 * r + 6), 6, 'linea', 0, r + 1);     // linea (sixain) 5:1
  }
  add([0, DZ], 18, 'caballo', 1.5, -0.5);
  add([0, 1], 18, 'caballo', 0.5, 0); add([0, 2], 18, 'caballo', 1.25, 0);
  add([DZ, 2], 18, 'caballo', 1.75, 0); add([DZ, 3], 18, 'caballo', 2.5, 0);
  add([0, 1, 2], 12, 'trio', 1, 0); add([0, DZ, 2], 12, 'trio', 1.5, 0); add([DZ, 2, 3], 12, 'trio', 2, 0);
  add([0, DZ, 1, 2, 3], 7, 'canasta', 0, 0); // "top line": 5 numeros, paga 6 a 1

  // mult de una combinacion de numeros (0 si no es una apuesta valida de la mesa)
  function combo(nums) {
    if (!Array.isArray(nums) || nums.length < 1 || nums.length > 6) return 0;
    const v = nums.map(Number);
    if (v.some((n) => !Number.isInteger(n) || n < 0 || n > DZ) || new Set(v).size !== v.length) return 0;
    return COMBOS.get(key(v)) || 0;
  }

  const NAMES = { pleno: 'Pleno', caballo: 'Caballo', calle: 'Calle', trio: 'Trío', cuadro: 'Cuadro', linea: 'Línea', canasta: 'Canasta' };
  const anchorOf = new Map(ANCH.map((a) => [a.key, a]));
  const anchor = (nums) => anchorOf.get(key(nums)) || null;
  const typeOf = (nums) => { const a = anchor(nums); return a ? a.type : null; };
  const name = (nums) => { const a = anchor(nums); return a ? `${NAMES[a.type]} ${nums.slice().sort((p, q) => p - q).map(label).join('-')}` : ''; };

  // "Corona" de un numero (1-36): todas las posiciones de la mesa alrededor de ese numero (el centro, los bordes, las esquinas
  // y, mas afuera, la calle y las lineas de su fila). Un numero interior tiene 12; en la fila 1-2-3 se suman los ceros.
  // Cada una se apuesta con tantas unidades como numeros cubre.
  const ORDER = { pleno: 0, caballo: 1, trio: 2, cuadro: 2, calle: 3, linea: 4, canasta: 4 };
  function corona(n) {
    if (!Number.isInteger(n) || n < 1 || n > 36) return [];
    const c = (n - 1) % 3, r = Math.floor((n - 1) / 3), cx = c + 0.5, cy = r + 0.5;
    return ANCH.filter((a) => a.nums.includes(n) && ((Math.abs(a.x - cx) <= 0.5 && Math.abs(a.y - cy) <= 0.5) || (a.x === 0 && ORDER[a.type] >= 3)))
      .sort((a, b) => ORDER[a.type] - ORDER[b.type] || a.y - b.y || a.x - b.x);
  }
  // apuestas que incluyen el 0 o el 00 (la lupa de los ceros)
  const zeros = () => ANCH.filter((a) => a.nums.includes(0) || a.nums.includes(DZ));

  return { WHEEL, REDS, DZ, color, label, outside, combo, key, anchor, typeOf, name, corona, zeros, ANCH, KINDS: Object.keys(OUT) };
});
