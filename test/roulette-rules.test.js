// Reglas de la ruleta europea: geometría de la mesa (shared-roulette.js), pagos, tiempos, límites y escrow.
// Parte 1: reglas puras. Parte 2: la mesa en el mismo proceso, con el número sorteado "arreglado".
// Parte 3: una ronda completa contra `node server.js` con azar real.
process.env.RL_BET_MS = '80';     // 20 s en producción
process.env.RL_SPIN_MS = '120';   // 7,5 s
process.env.RL_RESULT_MS = '150'; // 7 s
const test = require('node:test');
const assert = require('node:assert/strict');
const { inProcessDb, rigRandom, startServer, until, sleep } = require('./helpers');
const RL = require('../public/js/shared-roulette.js');

// ================================================================ Parte 1: reglas puras
const fila = (n) => Math.floor((n - 1) / 3), col = (n) => (n - 1) % 3;
const k = (nums) => nums.slice().sort((a, b) => a - b).join('-');

// La mesa descrita por geometría (distinta forma que la del código): todas las apuestas internas válidas y su multiplicador.
function mesaEsperada() {
  const m = new Map();
  const add = (nums, mult) => m.set(k(nums), mult);
  for (let n = 0; n <= 36; n++) add([n], 36); // pleno 35 a 1
  for (let a = 1; a <= 36; a++) for (let b = a + 1; b <= 36; b++) {
    const lado = fila(a) === fila(b) && col(b) - col(a) === 1, arriba = col(a) === col(b) && fila(b) - fila(a) === 1;
    if (lado || arriba) add([a, b], 18); // caballo 17 a 1
  }
  for (const n of [1, 2, 3]) add([0, n], 18);
  for (let r = 0; r < 12; r++) add([3 * r + 1, 3 * r + 2, 3 * r + 3], 12); // calle 11 a 1
  add([0, 1, 2], 12); add([0, 2, 3], 12); // trío con el cero
  for (let r = 0; r < 11; r++) for (let c = 0; c < 2; c++) { const b = 3 * r + c + 1; add([b, b + 1, b + 3, b + 4], 9); } // cuadro 8 a 1
  add([0, 1, 2, 3], 9); // primeros cuatro
  for (let r = 0; r < 11; r++) add([1, 2, 3, 4, 5, 6].map((x) => 3 * r + x), 6); // línea 5 a 1
  return m;
}

test('ruleta: las 145 apuestas internas válidas son exactamente las del manual y ninguna otra combinación de 1 a 6 números existe', () => {
  const esperada = mesaEsperada();
  assert.equal(esperada.size, 37 + 60 + 12 + 2 + 22 + 1 + 11); // plenos, caballos, calles, tríos, cuadros, primeros cuatro, líneas
  const halladas = new Map();
  const acc = [];
  (function rec(desde) {
    if (acc.length) { const m = RL.combo(acc); if (m) halladas.set(k(acc), m); }
    if (acc.length === 6) return;
    for (let n = desde; n <= 36; n++) { acc.push(n); rec(n + 1); acc.pop(); }
  })(0);
  assert.equal(halladas.size, esperada.size, 'cantidad de combinaciones válidas');
  for (const [clave, mult] of esperada) assert.equal(halladas.get(clave), mult, 'combinación ' + clave);
});

test('ruleta: cada tipo de apuesta paga lo que dice el manual (pleno 35:1, caballo 17:1, calle/trío 11:1, cuadro/primeros cuatro 8:1, línea 5:1)', () => {
  const casos = [
    [[17], 36], [[0], 36], [[1, 2], 18], [[1, 4], 18], [[0, 3], 18], [[34, 35, 36], 12], [[0, 1, 2], 12], [[0, 2, 3], 12],
    [[1, 2, 4, 5], 9], [[2, 3, 5, 6], 9], [[0, 1, 2, 3], 9], [[1, 2, 3, 4, 5, 6], 6], [[31, 32, 33, 34, 35, 36], 6],
  ];
  for (const [nums, mult] of casos) assert.equal(RL.combo(nums), mult, nums.join(','));
  assert.equal(RL.combo([5, 4]), 18, 'el orden de los números no importa');
});

test('ruleta: todas las apuestas pagan igual en promedio (multiplicador × números cubiertos = 36 → ventaja de la casa 1/37)', () => {
  for (const [clave] of mesaEsperada()) {
    const nums = clave.split('-').map(Number);
    assert.equal(RL.combo(nums) * nums.length, 36, clave);
  }
  for (const kind of RL.KINDS) { const o = RL.outside(kind); assert.equal(o.mult * o.nums.length, 36, kind); }
});

test('ruleta: combinaciones que no existen en la mesa se rechazan (1 y 5, 3 y 4, cuatro seguidos, números lejanos, repetidos, fuera de rango)', () => {
  const malas = [
    [], [1, 5], [3, 4], [1, 4, 5], [1, 2, 3, 4], [1, 2, 5, 6], [2, 3, 4, 5], [0, 4], [0, 1, 3], [0, 1, 2, 3, 4], [1, 2, 3, 4, 5], [1, 2, 3, 4, 5, 7],
    [1, 3], [1, 36], [1, 1], [2, 2, 2], [-1], [37], [0, 37], [1.5], [NaN], [0, 1, 2, 3, 4, 5, 6], [1, 2, 3, 7, 8, 9], [34, 35, 36, 37],
    [3, 4, 5, 6], [1, 2, 4, 5, 7, 8], 'abc', null, undefined, 5, { 0: 1, length: 1 },
  ];
  for (const nums of malas) assert.equal(RL.combo(nums), 0, JSON.stringify(nums));
});

test('ruleta: apuestas externas: rojo/negro, par/impar, 1-18/19-36 (2x), docenas y columnas (3x)', () => {
  const rojos = [1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36];
  const todos = Array.from({ length: 36 }, (_, i) => i + 1);
  const esperado = {
    red: [rojos, 2], black: [todos.filter((n) => !rojos.includes(n)), 2],
    even: [todos.filter((n) => n % 2 === 0), 2], odd: [todos.filter((n) => n % 2 === 1), 2],
    low: [todos.filter((n) => n <= 18), 2], high: [todos.filter((n) => n >= 19), 2],
    dozen1: [todos.filter((n) => n <= 12), 3], dozen2: [todos.filter((n) => n >= 13 && n <= 24), 3], dozen3: [todos.filter((n) => n >= 25), 3],
    col1: [[1, 4, 7, 10, 13, 16, 19, 22, 25, 28, 31, 34], 3], col2: [[2, 5, 8, 11, 14, 17, 20, 23, 26, 29, 32, 35], 3], col3: [[3, 6, 9, 12, 15, 18, 21, 24, 27, 30, 33, 36], 3],
  };
  assert.deepEqual([...RL.KINDS].sort(), Object.keys(esperado).sort());
  for (const [kind, [nums, mult]] of Object.entries(esperado)) {
    const o = RL.outside(kind);
    assert.deepEqual(o.nums, nums, kind);
    assert.equal(o.mult, mult, kind);
    assert.ok(!o.nums.includes(0), kind + ': el 0 pierde las externas');
  }
  for (const malo of ['constructor', '__proto__', 'toString', 'RED', 'rojo', '', undefined, null, 5]) assert.equal(RL.outside(malo), null, String(malo));
});

test('ruleta: colores de la rueda europea (0 verde, 18 rojos y 18 negros) y orden físico de 37 casilleros', () => {
  assert.equal(RL.color(0), 'green');
  const rojos = [1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36];
  for (let n = 1; n <= 36; n++) assert.equal(RL.color(n), rojos.includes(n) ? 'red' : 'black', 'n=' + n);
  assert.equal(RL.WHEEL.length, 37);
  assert.deepEqual([...RL.WHEEL].sort((a, b) => a - b), Array.from({ length: 37 }, (_, i) => i));
  assert.equal(RL.WHEEL[0], 0);
});

// ================================================================ Parte 2: la mesa en el mismo proceso
const db = inProcessDb('rl-unit');
const ruleta = require('../roulette')(db);
const rnd = rigRandom();
test.after(() => rnd.restore());

let nUser = 0;
function user(saldo = 1000) {
  const u = db.login('Rl' + String(nUser++).padStart(3, '0'), '1234').user;
  db.credit(u, saldo - u.balance, 'test');
  return u;
}
const act = (u, a, x = {}) => ruleta.act(u.token, { a, ...x });
const V = (u) => ruleta.view(u.token);
const sentar = (u) => { act(u, 'join'); return u; };
const aBetting = () => until(() => ruleta.view('x').phase === 'betting', 'fase de apuestas', 4000);
const aResultado = (u) => until(() => V(u).phase === 'result', 'resultado', 4000);
const bet = (u, x, amount = 10) => act(u, 'bet', { amount, ...x });

test('ruleta: el 0 y todas las apuestas posibles: el 0 se paga solo a lo que lo incluye y pierde las 12 externas', async () => {
  await aBetting();
  const apuestas = [
    ['pleno 0', { nums: [0] }, 360], ['caballo 0-2', { nums: [0, 2] }, 180], ['trío 0-1-2', { nums: [0, 1, 2] }, 120], ['trío 0-2-3', { nums: [0, 2, 3] }, 120],
    ['primeros cuatro', { nums: [0, 1, 2, 3] }, 90], ['pleno 1', { nums: [1] }, 0],
    ...RL.KINDS.map((kind) => ['externa ' + kind, { kind }, 0]),
  ].map(([nombre, x, pago]) => ({ nombre, x, pago, u: sentar(user()) }));
  for (const a of apuestas) assert.equal(bet(a.u, a.x), null, a.nombre);
  rnd.queue.push(0);
  await aResultado(apuestas[0].u);
  assert.equal(V(apuestas[0].u).round.result, 0);
  assert.equal(V(apuestas[0].u).round.color, 'green');
  for (const a of apuestas) assert.equal(a.u.balance, 1000 - 10 + a.pago, a.nombre);
});

test('ruleta: pagos de cada tipo de apuesta (incluyen lo apostado) en rondas con número conocido', async () => {
  // [nombre, apuesta, pago total esperado por 10 apostados]
  const rondas = [
    [17, [['pleno', { nums: [17] }, 360], ['caballo', { nums: [17, 18] }, 180], ['caballo vertical', { nums: [14, 17] }, 180], ['calle', { nums: [16, 17, 18] }, 120],
      ['cuadro', { nums: [14, 15, 17, 18] }, 90], ['línea', { nums: [13, 14, 15, 16, 17, 18] }, 60], ['línea que no lo incluye', { nums: [19, 20, 21, 22, 23, 24] }, 0],
      ['negro', { kind: 'black' }, 20], ['impar', { kind: 'odd' }, 20], ['1-18', { kind: 'low' }, 20], ['docena 2', { kind: 'dozen2' }, 30], ['columna 2', { kind: 'col2' }, 30],
      ['rojo', { kind: 'red' }, 0], ['par', { kind: 'even' }, 0], ['19-36', { kind: 'high' }, 0], ['docena 1', { kind: 'dozen1' }, 0], ['docena 3', { kind: 'dozen3' }, 0],
      ['columna 1', { kind: 'col1' }, 0], ['columna 3', { kind: 'col3' }, 0], ['otro pleno', { nums: [18] }, 0]]],
    [36, [['pleno', { nums: [36] }, 360], ['calle', { nums: [34, 35, 36] }, 120], ['rojo', { kind: 'red' }, 20], ['par', { kind: 'even' }, 20], ['19-36', { kind: 'high' }, 20],
      ['docena 3', { kind: 'dozen3' }, 30], ['columna 3', { kind: 'col3' }, 30], ['negro', { kind: 'black' }, 0], ['impar', { kind: 'odd' }, 0], ['1-18', { kind: 'low' }, 0]]],
    [1, [['pleno', { nums: [1] }, 360], ['caballo con el 0', { nums: [0, 1] }, 180], ['caballo vertical', { nums: [1, 4] }, 180], ['calle', { nums: [1, 2, 3] }, 120], ['trío con el 0', { nums: [0, 1, 2] }, 120],
      ['cuadro', { nums: [1, 2, 4, 5] }, 90], ['primeros cuatro', { nums: [0, 1, 2, 3] }, 90], ['línea', { nums: [1, 2, 3, 4, 5, 6] }, 60],
      ['rojo', { kind: 'red' }, 20], ['impar', { kind: 'odd' }, 20], ['1-18', { kind: 'low' }, 20], ['docena 1', { kind: 'dozen1' }, 30], ['columna 1', { kind: 'col1' }, 30], ['negro', { kind: 'black' }, 0]]],
  ];
  for (const [resultado, lista] of rondas) {
    await aBetting();
    const apuestas = lista.map(([nombre, x, pago]) => ({ nombre, x, pago, u: sentar(user()) }));
    for (const a of apuestas) assert.equal(bet(a.u, a.x), null, a.nombre);
    rnd.queue.push(resultado);
    await aResultado(apuestas[0].u);
    for (const a of apuestas) {
      assert.equal(a.u.balance, 1000 - 10 + a.pago, `salió ${resultado}: ${a.nombre}`);
      assert.equal(V(a.u).round.you.net, a.pago - 10);
    }
  }
});

test('ruleta: el número lo sortea el servidor con crypto.randomInt(37) al cerrar y no se conoce durante las apuestas', async () => {
  await aBetting();
  const u = sentar(user());
  const antes = rnd.calls.length;
  bet(u, { nums: [5] });
  assert.equal(V(u).spin, null, 'mientras se apuesta no hay resultado en la vista');
  rnd.queue.push(22);
  await aResultado(u);
  assert.equal(V(u).round.result, 22);
  assert.deepEqual(rnd.calls.slice(antes), [[37]], 'un único sorteo, de 0 a 36');
  assert.equal(V(u).history.at(-1), 22);
});

test('ruleta: sin sorteo forzado el resultado siempre es un entero de 0 a 36', async () => {
  await aBetting();
  const u = sentar(user());
  bet(u, { kind: 'red' });
  await aResultado(u);
  const r = V(u).round.result;
  assert.ok(Number.isInteger(r) && r >= 0 && r <= 36);
});

test('ruleta: la cuenta regresiva arranca con la primera ficha de cualquiera y las demás no la reinician', async () => {
  await aBetting();
  const a = sentar(user()), b = sentar(user());
  assert.equal(V(a).left, null, 'sin fichas no hay cuenta');
  bet(a, { kind: 'red' });
  const l1 = V(a).left;
  assert.ok(l1 > 0 && l1 <= 80, 'la ventana es RL_BET_MS: ' + l1);
  await sleep(25);
  bet(b, { kind: 'black' });
  assert.ok(V(b).left < l1, 'la ficha de otro jugador no reinicia la cuenta');
  assert.equal(V(a).betMs, 80);
  await aResultado(a);
});

test('ruleta: después de "¡No va más!" no se apuesta ni se retira nada (apuestas cerradas hasta la próxima ronda)', async () => {
  await aBetting();
  const u = sentar(user()), otro = sentar(user());
  bet(u, { nums: [7] });
  bet(otro, { kind: 'odd' });
  rnd.queue.push(7);
  await until(() => V(u).phase === 'spinning', 'giro', 3000);
  const saldo = u.balance;
  for (const [a, x] of [['bet', { amount: 10, kind: 'red' }], ['undo', {}], ['clear', {}], ['rebet', {}], ['double', {}]]) {
    assert.equal(act(u, a, x), 'Apuestas cerradas', a + ' durante el giro');
  }
  assert.equal(u.balance, saldo);
  assert.equal(V(u).bets.length, 1, 'la apuesta sigue en juego');
  await aResultado(u);
  assert.equal(act(u, 'clear'), 'Apuestas cerradas', 'tampoco durante el resultado');
  assert.equal(bet(u, { kind: 'red' }), 'Apuestas cerradas');
  assert.equal(u.balance, 1000 - 10 + 360);
  await aBetting();
  assert.equal(V(u).bets.length, 0, 'ronda nueva: mesa limpia');
});

test('ruleta: si todos retiran sus apuestas antes de que termine la cuenta no se gira (con "limpiar" o con "deshacer")', async () => {
  await aBetting();
  const a = sentar(user()), b = sentar(user());
  const girosAntes = V(a).history.length;
  bet(a, { kind: 'red' }); bet(b, { nums: [3] });
  assert.equal(act(a, 'clear'), null);
  assert.equal(act(b, 'undo'), null); // retirar con deshacer también cuenta
  assert.equal(a.balance, 1000);
  assert.equal(b.balance, 1000);
  await sleep(80 + 120 + 150 + 100);
  const v = V(a);
  assert.equal(v.phase, 'betting', 'no hubo giro');
  assert.equal(v.history.length, girosAntes);
  assert.equal(v.round, null);
  assert.equal(v.left, null, 'la cuenta se apaga');
  assert.equal(bet(a, { kind: 'red' }), null);
  assert.ok(V(a).left > 0, 'una ficha nueva vuelve a arrancar la cuenta');
  await aResultado(a);
});

test('ruleta: retirar todo con deshacer no borra la apuesta anterior para repetir', async () => {
  await aBetting();
  const a = sentar(user()), b = sentar(user());
  bet(a, { nums: [9] }); bet(b, { kind: 'red' });
  await aResultado(b);
  await aBetting();
  assert.equal(V(a).canRebet, true);
  bet(a, { nums: [9] }); bet(b, { kind: 'red' });
  act(a, 'undo'); // a retira todo; b sigue
  await aResultado(b);
  assert.equal(V(a).canRebet, true, 'a no jugó esta ronda: conserva la anterior');
  assert.equal(V(a).round.you, null);
  await aBetting();
  assert.equal(act(a, 'rebet'), null);
  assert.equal(V(a).bets.length, 1);
  await aResultado(a);
});

test('ruleta: apuestas inválidas: combinaciones que no existen, apuestas externas desconocidas y montos', async () => {
  await aBetting();
  const u = sentar(user());
  for (const nums of [[1, 5], [3, 4], [1, 2, 3, 4], [0, 1, 3], [37], [-1], [1, 1], [1.5], [], [1, 2, 3, 4, 5, 6, 7], 'x', null]) {
    assert.equal(bet(u, { nums }), 'Esa combinación no existe en la mesa', JSON.stringify(nums));
  }
  assert.equal(bet(u, {}), 'Esa combinación no existe en la mesa');
  for (const kind of ['constructor', '__proto__', 'rojo', 'toString', 'dozen4']) assert.equal(bet(u, { kind }), 'Apuesta inválida', kind);
  for (const amount of [0, -10, NaN, 'abc', Infinity, undefined, 0.5]) assert.equal(act(u, 'bet', { kind: 'red', amount }), 'Monto inválido', String(amount));
  assert.equal(act(u, 'baile'), 'Acción desconocida');
  assert.equal(u.balance, 1000, 'nada se descontó');
  assert.equal(V(u).left, null, 'una apuesta rechazada no arranca la cuenta');
});

test('ruleta: el servidor acepta las 145 combinaciones válidas y las 12 externas (y limpiar devuelve todo)', async () => {
  await aBetting();
  const u = sentar(user(1000000));
  const validas = [];
  for (let a = 0; a <= 36; a++) validas.push([a]);
  const acc = [];
  (function rec(desde) {
    if (acc.length && acc.length > 1 && RL.combo(acc)) validas.push(acc.slice());
    if (acc.length === 6) return;
    for (let n = desde; n <= 36; n++) { acc.push(n); rec(n + 1); acc.pop(); }
  })(0);
  assert.equal(validas.length, 145);
  for (const nums of validas) assert.equal(bet(u, { nums: nums.slice().reverse() }), null, nums.join('-'));
  for (const kind of RL.KINDS) assert.equal(bet(u, { kind }), null, kind);
  assert.equal(V(u).bets.length, 145 + 12);
  assert.equal(u.balance, 1000000 - 157 * 10);
  assert.equal(act(u, 'clear'), null);
  assert.equal(u.balance, 1000000);
  await sleep(300); // la cuenta vence sin fichas
});

test('ruleta: no se apuesta más del saldo; apostar todo el saldo se puede y nunca queda negativo', async () => {
  await aBetting();
  const u = sentar(user(100));
  assert.equal(bet(u, { kind: 'red' }, 101), 'Saldo insuficiente');
  assert.equal(u.balance, 100);
  assert.equal(bet(u, { kind: 'red' }, 100), null);
  assert.equal(u.balance, 0);
  assert.equal(bet(u, { nums: [1] }, 1), 'Saldo insuficiente');
  assert.equal(u.balance, 0);
  assert.equal(act(u, 'undo'), null);
  assert.equal(u.balance, 100);
  await sleep(300);
});

test('ruleta: máximo por casillero (100.000) y por ronda (1.000.000); un rechazo no mueve saldo', async () => {
  await aBetting();
  const u = sentar(user(5000000));
  assert.equal(bet(u, { nums: [17] }, 100000), null);
  assert.equal(bet(u, { nums: [17] }, 1), 'Máximo por casillero: 100000');
  assert.equal(bet(u, { nums: [18] }, 100001), 'Máximo por casillero: 100000');
  assert.equal(bet(u, { kind: 'red' }, 100000), null, 'otro casillero tiene su propio tope');
  assert.equal(V(u).bets.length, 2);
  const kinds = [...RL.KINDS.filter((x) => x !== 'red')];
  for (let i = 0; i < 8; i++) assert.equal(bet(u, { kind: kinds[i] }, 100000), null);
  assert.equal(V(u).total, 1000000);
  assert.equal(bet(u, { nums: [30] }, 10), 'Máximo por ronda: 1000000');
  assert.equal(V(u).total, 1000000);
  assert.equal(u.balance, 5000000 - 1000000);
  act(u, 'clear');
  assert.equal(u.balance, 5000000);
  await sleep(300);
});

test('ruleta: deshacer saca la última ficha y la devuelve; limpiar retira todo; en el casillero con varias fichas saca solo la última', async () => {
  await aBetting();
  const u = sentar(user());
  bet(u, { nums: [4] }, 50); bet(u, { kind: 'red' }, 100); bet(u, { nums: [4] }, 10);
  assert.equal(u.balance, 840);
  assert.equal(V(u).bets.find((b) => b.key === '4').amount, 60);
  act(u, 'undo');
  assert.equal(u.balance, 850);
  assert.equal(V(u).bets.find((b) => b.key === '4').amount, 50);
  act(u, 'undo'); act(u, 'undo');
  assert.equal(V(u).bets.length, 0);
  assert.equal(u.balance, 1000);
  assert.equal(act(u, 'undo'), null, 'deshacer sin fichas no hace nada');
  bet(u, { nums: [4] }, 50); bet(u, { kind: 'odd' }, 20);
  act(u, 'clear');
  assert.equal(u.balance, 1000);
  assert.equal(V(u).bets.length, 0);
  await sleep(300);
});

test('ruleta: doblar duplica todas las apuestas actuales y repetir vuelve a poner las de la ronda anterior', async () => {
  await aBetting();
  const u = sentar(user());
  assert.equal(act(u, 'rebet'), 'No hay apuesta anterior');
  assert.equal(act(u, 'double'), 'No hay nada para doblar');
  bet(u, { nums: [8] }, 30); bet(u, { kind: 'odd' }, 50);
  assert.equal(act(u, 'double'), null);
  assert.equal(u.balance, 1000 - 160);
  assert.deepEqual(V(u).bets.map((b) => b.amount).sort((a, b) => a - b), [60, 100]);
  rnd.queue.push(8);
  await aResultado(u);
  assert.equal(u.balance, 1000 - 160 + 60 * 36, 'ganó el pleno 8 doblado (60 × 36)');
  await aBetting();
  assert.equal(V(u).canRebet, true);
  assert.equal(act(u, 'rebet'), null);
  assert.deepEqual(V(u).bets.map((b) => b.amount).sort((a, b) => a - b), [60, 100], 'las apuestas de la ronda anterior');
  assert.equal(u.balance, 1000 - 160 + 60 * 36 - 160);
  act(u, 'clear');
  await sleep(300);
});

test('ruleta: doblar o repetir sin saldo suficiente se rechaza entero (no deja saldo negativo ni apuestas a medias)', async () => {
  await aBetting();
  const u = sentar(user(250));
  bet(u, { nums: [8] }, 100); bet(u, { kind: 'odd' }, 100);
  assert.equal(u.balance, 50);
  assert.equal(act(u, 'double'), 'Saldo insuficiente para doblar');
  assert.equal(u.balance, 50);
  assert.deepEqual(V(u).bets.map((b) => b.amount), [100, 100]);
  rnd.queue.push(9);
  await aResultado(u);
  db.credit(u, 100 - u.balance, 'test'); // le quedan 100: no alcanza para repetir 200
  await aBetting();
  assert.equal(act(u, 'rebet'), 'Saldo insuficiente para repetir');
  assert.equal(u.balance, 100);
  assert.equal(V(u).bets.length, 0);
});

test('ruleta: doblar o repetir es todo o nada también con los topes (no se duplican algunas apuestas y otras no)', async () => {
  await aBetting();
  const u = sentar(user(5000000));
  bet(u, { nums: [3] }, 10); bet(u, { nums: [4] }, 60000); // el segundo casillero no puede duplicarse (120.000 > tope)
  assert.equal(act(u, 'double'), 'Máximo por casillero: 100000');
  assert.deepEqual(V(u).bets.map((b) => b.amount), [10, 60000], 'ninguna se duplicó');
  assert.equal(u.balance, 5000000 - 60010);
  rnd.queue.push(20);
  await aResultado(u);
  await aBetting();
  bet(u, { nums: [4] }, 60000);
  const antes = u.balance;
  assert.equal(act(u, 'rebet'), 'Máximo por casillero: 100000', 'repetir pondría 120.000 en el 4');
  assert.deepEqual(V(u).bets.map((b) => b.amount), [60000], 'no se puso la ficha del 3');
  assert.equal(u.balance, antes);
  act(u, 'clear');
  await sleep(300);
});

test('ruleta: hace falta sentarse para apostar; salir de la mesa no cancela lo ya apostado, que se juega y se paga', async () => {
  await aBetting();
  const u = user();
  assert.equal(bet(u, { kind: 'red' }), 'No estás en la mesa');
  assert.equal(act(u, 'undo'), 'No estás en la mesa');
  assert.equal(ruleta.act('token-falso', { a: 'join' }), 'Sesión inválida');
  sentar(u);
  assert.ok(ruleta.has(u.token));
  bet(u, { nums: [7] });
  assert.equal(act(u, 'leave'), null);
  assert.ok(!ruleta.has(u.token));
  rnd.queue.push(7);
  await until(() => ruleta.view(u.token).phase === 'result', 'resultado', 3000);
  assert.equal(u.balance, 1000 - 10 + 360, 'cobra aunque ya no esté en la mesa');
});

test('ruleta: la ronda muestra cuánto ganó o perdió cada uno y el historial guarda los números', async () => {
  await aBetting();
  const a = sentar(user()), b = sentar(user());
  bet(a, { nums: [11] }); bet(b, { kind: 'high' }, 40);
  rnd.queue.push(11);
  await aResultado(a);
  assert.deepEqual(V(a).round.you, { bet: 10, win: 360, net: 350 });
  assert.deepEqual(V(b).round.you, { bet: 40, win: 0, net: -40 });
  const nets = V(a).round.players.map((p) => p.net).sort((x, y) => x - y);
  assert.deepEqual(nets, [-40, 350]);
  assert.equal(V(a).history.at(-1), 11);
});

// ---------------------------------------------------------------- voces (frases para el cliente)
// Las frases son { n, s, t, h? } con n creciente. El número recién se dice al resolver (cuando la UI lo muestra), nunca antes.
const hablado = (desde) => ruleta.view('x').say.filter((x) => x.n > desde);
const marcaV = () => (ruleta.view('x').say.at(-1) || { n: 0 }).n;
const nombre = (u) => u.name;

test('ruleta voz: "No va más" al cerrar, "Sale el 17, negro" y los pagos al resolver, "Hagan sus juegos" al abrir la ronda', async () => {
  await aBetting();
  const a = sentar(user()), b = sentar(user());
  const m = marcaV();
  bet(a, { nums: [17] }); bet(b, { kind: 'red' });
  assert.deepEqual(hablado(m), [], 'mientras se apuesta no se dice nada');
  rnd.queue.push(17);
  await until(() => V(a).phase === 'spinning', 'giro', 2000);
  assert.deepEqual(hablado(m).map((x) => x.t), ['No va más'], 'durante el giro solo "No va más": el número todavía no se dice');
  assert.ok(!JSON.stringify(V(b).say).includes('17'), 'el número no viaja en las frases antes de resolver');
  await aResultado(a);
  assert.deepEqual(hablado(m).map((x) => x.t), ['No va más', 'Sale el 17, negro', `Gana ${nombre(a)} 350`]);
  assert.deepEqual(hablado(m).map((x) => !!x.h), [true, true, true], 'son todas importantes');
  await aBetting();
  assert.deepEqual(hablado(m).map((x) => x.t).at(-1), 'Hagan sus juegos');
  assert.ok(!hablado(m).at(-1).h);
});

test('ruleta voz: el 0 se dice "cero" y si nadie gana "Gana la banca"; el rojo se dice rojo', async () => {
  await aBetting();
  const a = sentar(user());
  let m = marcaV();
  bet(a, { kind: 'red' });
  rnd.queue.push(0);
  await aResultado(a);
  assert.deepEqual(hablado(m).map((x) => x.t), ['No va más', 'Sale el cero', 'Gana la banca']);
  await aBetting();
  m = marcaV();
  bet(a, { kind: 'black' });
  rnd.queue.push(1);
  await aResultado(a);
  assert.deepEqual(hablado(m).map((x) => x.t), ['No va más', 'Sale el 1, rojo', 'Gana la banca']);
  await aBetting();
});

test('ruleta voz: con 2 ganadores se nombran y con 3 o más se condensa; el que recupera lo apostado no cuenta', async () => {
  await aBetting();
  const a = sentar(user()), b = sentar(user()), c = sentar(user());
  let m = marcaV();
  bet(a, { nums: [5] }); bet(b, { nums: [5] }); bet(c, { kind: 'high' });
  rnd.queue.push(5);
  await aResultado(a);
  assert.deepEqual(hablado(m).map((x) => x.t).slice(1), ['Sale el 5, rojo', `Ganan ${nombre(a)} y ${nombre(b)}`]);
  await aBetting();
  m = marcaV();
  bet(a, { nums: [5] }); bet(b, { nums: [5] }); bet(c, { kind: 'red' });
  rnd.queue.push(5);
  await aResultado(a);
  assert.deepEqual(hablado(m).map((x) => x.t).slice(1), ['Sale el 5, rojo', 'Ganan 3 jugadores']);
  await aBetting();
  m = marcaV();
  bet(a, { nums: [0] }); bet(a, { nums: [1] }, 10); // 20 apostado, el 1 devuelve 360: gana
  rnd.queue.push(1);
  await aResultado(a);
  assert.deepEqual(hablado(m).map((x) => x.t).slice(1), ['Sale el 1, rojo', `Gana ${nombre(a)} 340`]);
  await aBetting();
});

test('ruleta voz: si todos retiran sus apuestas no se gira ni se dice nada; todas las frases son cortas y con n creciente', async () => {
  await aBetting();
  const a = sentar(user());
  const m = marcaV();
  bet(a, { kind: 'red' });
  act(a, 'clear');
  await sleep(200);
  assert.deepEqual(hablado(m), []);
  const nums = [3, 14, 0, 36, 22];
  const antes = marcaV();
  for (const n of nums) {
    await aBetting();
    bet(a, { nums: [n] }); rnd.queue.push(n);
    await aResultado(a);
  }
  await aBetting();
  const todas = ruleta.view('x').say;
  assert.ok(todas.length > 0 && todas.length <= 8, 'el feed guarda las últimas 8');
  for (const x of todas) { assert.ok(x.t.length <= 45 && x.t.split(' ').length <= 8, x.t); }
  assert.deepEqual(todas.map((x) => x.n), todas.map((_, i) => todas[0].n + i));
  assert.ok(marcaV() - antes >= nums.length * 3, 'cada ronda dice varias frases');
});

// ================================================================ Parte 3: una ronda real por HTTP
test('ruleta (HTTP): ronda completa con tiempos del server y pagos según el número que salió', async (t) => {
  const srv = await startServer('rl', { RL_BET_MS: '500', RL_SPIN_MS: '300', RL_RESULT_MS: '400', START_BALANCE: '1000' });
  t.after(() => srv.stop());
  const id = await srv.login('RuletaHTTP'), otro = await srv.login('Mirón');
  const rl = (who, a, x = {}) => srv.post('/rl/act', { id: who, a, ...x });
  const estado = async (who) => (await srv.get('/rl/state?id=' + who)).j;
  assert.equal((await rl(id, 'bet', { kind: 'red', amount: 10 })).j.error, 'No estás en la mesa');
  assert.equal((await rl('falso', 'join')).j.error, 'Sesión inválida');
  await rl(id, 'join'); await rl(otro, 'join');
  assert.equal((await srv.get('/me?id=' + id)).j.in, 'rl');
  assert.equal((await rl(id, 'bet', { nums: [1, 5], amount: 10 })).j.error, 'Esa combinación no existe en la mesa');
  assert.equal((await rl(id, 'bet', { kind: 'red', amount: 5000 })).j.error, 'Saldo insuficiente');
  assert.equal((await estado(id)).left, null);
  const apuestas = [[{ kind: 'red' }, 100], [{ nums: [0, 1, 2, 3] }, 20], [{ nums: [17] }, 10], [{ kind: 'dozen1' }, 50]];
  for (const [x, amount] of apuestas) assert.equal((await rl(id, 'bet', { ...x, amount })).s, 200);
  assert.equal(await srv.balance(id), 1000 - 180);
  const abierta = await estado(id);
  assert.equal(abierta.phase, 'betting');
  assert.ok(abierta.left > 0 && abierta.left <= 500);
  assert.equal(abierta.spin, null);
  const t0 = Date.now();
  await until(async () => (await estado(id)).phase === 'spinning', 'giro', 3000);
  assert.ok(Date.now() - t0 >= 300, 'la ventana de apuestas dura lo que dice RL_BET_MS');
  assert.equal((await rl(id, 'bet', { kind: 'black', amount: 10 })).j.error, 'Apuestas cerradas');
  assert.equal((await rl(id, 'clear')).j.error, 'Apuestas cerradas');
  const r = await until(async () => { const e = await estado(id); return e.phase === 'result' ? e : null; }, 'resultado', 3000);
  const n = r.round.result;
  assert.ok(Number.isInteger(n) && n >= 0 && n <= 36);
  const pago = apuestas.reduce((s, [x, amount]) => {
    const o = x.kind ? RL.outside(x.kind) : { nums: x.nums, mult: RL.combo(x.nums) };
    return s + (o.nums.includes(n) ? amount * o.mult : 0);
  }, 0);
  assert.equal(await srv.balance(id), 1000 - 180 + pago);
  assert.deepEqual(r.round.you, { bet: 180, win: pago, net: pago - 180 });
  assert.equal(r.round.color, RL.color(n));
  assert.equal((await estado(otro)).round.you, null, 'quien no apostó no tiene resultado propio');
  await until(async () => (await estado(id)).phase === 'betting', 'nueva ronda', 3000);
  assert.equal((await estado(id)).history.at(-1), n);
});
