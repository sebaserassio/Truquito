// Cuentas, saldo y panel admin: login, límites de nombre y PIN, permisos, libro de movimientos, persistencia
// y que el saldo nunca quede negativo ni se pueda tocar el de otro.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const { startServer, tmpFile, rmData, until, sleep } = require('./helpers');

test('cuentas: el primer usuario es admin con el saldo inicial; los demás no; cada uno tiene su propio token', async (t) => {
  const srv = await startServer('acc1', { START_BALANCE: '777' });
  t.after(() => srv.stop());
  const a = await srv.post('/login', { name: 'Jefa', pin: '1234' });
  assert.equal(a.s, 200);
  assert.equal(a.j.created, true);
  const b = await srv.post('/login', { name: 'Otro', pin: '1234' });
  assert.notEqual(a.j.id, b.j.id);
  const ma = (await srv.get('/me?id=' + a.j.id)).j, mb = (await srv.get('/me?id=' + b.j.id)).j;
  assert.equal(ma.admin, true);
  assert.equal(mb.admin, false);
  assert.equal(ma.balance, 777, 'START_BALANCE');
  assert.equal(mb.balance, 777);
  assert.equal(ma.in, null);
});

test('cuentas: nombre de 2 a 12 caracteres y PIN de 3 a 12 (se rechazan, no se recortan)', async (t) => {
  const srv = await startServer('acc2');
  t.after(() => srv.stop());
  const ok = async (name, pin) => (await srv.post('/login', { name, pin })).s === 200;
  const err = async (name, pin) => (await srv.post('/login', { name, pin })).j.error;
  assert.equal(await err('x', '1234'), 'Usuario: de 2 a 12 caracteres');
  assert.equal(await err('', '1234'), 'Usuario: de 2 a 12 caracteres');
  assert.equal(await err('    ', '1234'), 'Usuario: de 2 a 12 caracteres');
  assert.equal(await err(undefined, '1234'), 'Usuario: de 2 a 12 caracteres');
  assert.equal(await err('abcdefghijklm', '1234'), 'Usuario: de 2 a 12 caracteres', '13 caracteres: no se acepta ni se recorta');
  assert.ok(await ok('ab', '1234'));
  assert.ok(await ok('abcdefghijkl', '1234'), '12 caracteres');
  assert.ok(await ok('  Con   Espacios  ', '1234'), 'se limpian los espacios de más');
  assert.equal(await err('abc', '12'), 'PIN: de 3 a 12 caracteres');
  assert.equal(await err('abc', ''), 'PIN: de 3 a 12 caracteres');
  assert.equal(await err('abc', undefined), 'PIN: de 3 a 12 caracteres');
  assert.equal(await err('abc', '1234567890123'), 'PIN: de 3 a 12 caracteres');
  assert.ok(await ok('abc', '123'));
  assert.ok(await ok('abd', '123456789012'));
  assert.ok(await ok('abe', 4321), 'el PIN numérico se toma como texto');
  assert.ok(await ok('abe', '4321'));
  assert.equal((await srv.post('/login', { name: 'abe', pin: 4322 })).j.error, 'PIN incorrecto');
});

test('cuentas: el usuario es único sin distinguir mayúsculas y el PIN incorrecto no entra', async (t) => {
  const srv = await startServer('acc3');
  t.after(() => srv.stop());
  const a = await srv.post('/login', { name: 'Seba', pin: '1234' });
  const b = await srv.post('/login', { name: 'sEBA', pin: '1234' });
  assert.equal(b.s, 200);
  assert.equal(b.j.created, false);
  assert.equal(b.j.id, a.j.id, 'mismo usuario, mismo token');
  assert.equal((await srv.get('/me?id=' + a.j.id)).j.name, 'Seba', 'conserva cómo se escribió al registrarse');
  const mal = await srv.post('/login', { name: 'SEBA', pin: '0000' });
  assert.equal(mal.s, 400);
  assert.equal(mal.j.error, 'PIN incorrecto');
  assert.equal(mal.j.id, undefined);
  assert.equal((await srv.get('/admin/users?id=' + a.j.id)).j.users.length, 1, 'no se duplicó');
});

test('cuentas: nombres como "constructor" o "__proto__" son usuarios comunes y no rompen el panel admin', async (t) => {
  const srv = await startServer('acc4');
  t.after(() => srv.stop());
  const admin = await srv.login('Admin');
  assert.equal((await srv.post('/admin/act', { id: admin, a: 'add', user: 'constructor', amount: 10 })).j.error, 'Usuario inexistente');
  assert.equal((await srv.post('/admin/act', { id: admin, a: 'add', user: '__proto__', amount: 10 })).j.error, 'Usuario inexistente');
  for (const nombre of ['constructor', 'toString', '__proto__']) {
    const r = await srv.post('/login', { name: nombre, pin: '1234' });
    assert.equal(r.s, 200, nombre);
    assert.equal(r.j.created, true, nombre + ' se crea como usuario normal');
    assert.equal(await srv.balance(r.j.id), 1000);
  }
  const lista = (await srv.get('/admin/users?id=' + admin)).j.users.map((u) => u.name).sort();
  assert.deepEqual(lista, ['Admin', '__proto__', 'constructor', 'toString']);
});

test('cuentas: /me exige un token válido (el nombre de usuario no sirve de token) y no filtra PIN ni token', async (t) => {
  const srv = await startServer('acc5');
  t.after(() => srv.stop());
  const id = await srv.login('Privado', 'Zx9!q');
  assert.equal((await srv.get('/me?id=Privado')).s, 401);
  assert.equal((await srv.get('/me?id=')).s, 401);
  assert.equal((await srv.get('/me')).s, 401);
  assert.equal((await srv.post('/bj/act', { id: 'Privado', a: 'join' })).j.error, 'Sesión inválida');
  assert.equal((await srv.post('/rl/act', { id: 'Privado', a: 'join' })).j.error, 'Sesión inválida');
  assert.equal((await srv.post('/dr/act', { id: 'Privado', a: 'join' })).j.error, 'Sesión inválida');
  assert.equal((await srv.post('/g/truco/act', { id: 'Privado', a: 'join' })).j.error, 'Iniciá sesión');
  const me = (await srv.get('/me?id=' + id)).j;
  const crudo = JSON.stringify(me);
  assert.ok(!crudo.includes('Zx9!q') && !crudo.includes(id), '/me no devuelve PIN ni token');
  assert.deepEqual(Object.keys(me).sort(), ['admin', 'balance', 'in', 'name', 'ranking']);
  const adm = JSON.stringify((await srv.get('/admin/users?id=' + id)).j);
  assert.ok(!adm.includes('Zx9!q') && !adm.includes(id), 'el panel admin tampoco lista PIN ni tokens');
});

test('cuentas: el ranking muestra el top 10 de saldos, de mayor a menor', async (t) => {
  const srv = await startServer('acc6');
  t.after(() => srv.stop());
  const admin = await srv.login('Admin');
  for (let i = 1; i <= 12; i++) { await srv.login('Jug' + i); await srv.post('/admin/act', { id: admin, a: 'set', user: 'Jug' + i, amount: i * 100 }); }
  const { ranking } = (await srv.get('/me?id=' + admin)).j;
  assert.equal(ranking.length, 10);
  assert.deepEqual(ranking.map((r) => r.balance), [1200, 1100, 1000, 1000, 900, 800, 700, 600, 500, 400].sort((x, y) => y - x));
  assert.deepEqual(Object.keys(ranking[0]).sort(), ['admin', 'balance', 'name']);
  assert.equal(ranking[0].name, 'Jug12');
});

test('cuentas: solo el admin usa el panel (usuarios, libro, backup y acciones); un jugador no puede tocar saldo ni PIN de nadie', async (t) => {
  const srv = await startServer('acc7');
  t.after(() => srv.stop());
  const admin = await srv.login('Admin'), pepe = await srv.login('Pepe'), lola = await srv.login('Lola');
  for (const ruta of ['/admin/users', '/admin/backup']) {
    assert.equal((await srv.get(ruta + '?id=' + pepe)).s, 403, ruta + ' no admin');
    assert.equal((await srv.get(ruta)).s, 403, ruta + ' sin sesión');
    assert.equal((await srv.get(ruta + '?id=Admin')).s, 403, ruta + ' con el nombre en vez del token');
  }
  for (const accion of [{ a: 'add', user: 'Pepe', amount: 5000 }, { a: 'add', user: 'Lola', amount: -500 }, { a: 'set', user: 'Pepe', amount: 99999 },
    { a: 'pin', user: 'Lola', pin: '0000' }, { a: 'admin', user: 'Pepe', value: true }]) {
    const r = await srv.post('/admin/act', { id: pepe, ...accion });
    assert.equal(r.s, 403, JSON.stringify(accion));
    assert.equal(r.j.error, 'Solo admin');
  }
  assert.equal((await srv.post('/admin/act', { ...{ a: 'add', user: 'Pepe', amount: 5000 } })).s, 403, 'sin id');
  assert.equal(await srv.balance(pepe), 1000);
  assert.equal(await srv.balance(lola), 1000);
  assert.equal((await srv.post('/login', { name: 'Lola', pin: '0000' })).s, 400, 'el PIN de Lola no cambió');
  assert.equal((await srv.get('/me?id=' + pepe)).j.admin, false);
  assert.equal((await srv.get('/admin/users?id=' + admin)).s, 200);
});

test('cuentas: acciones del admin: sumar, restar, fijar saldo, cambiar PIN y dar o quitar admin (con validaciones)', async (t) => {
  const srv = await startServer('acc8');
  t.after(() => srv.stop());
  const admin = await srv.login('Admin'), pepe = await srv.login('Pepe');
  const adm = (x) => srv.post('/admin/act', { id: admin, ...x });
  const saldo = async (n) => (await srv.get('/admin/users?id=' + admin)).j.users.find((u) => u.name === n).balance;
  assert.equal((await adm({ a: 'add', user: 'Pepe', amount: 500 })).s, 200);
  assert.equal(await saldo('Pepe'), 1500);
  assert.equal((await adm({ a: 'add', user: 'pepe', amount: -300 })).s, 200, 'el nombre no distingue mayúsculas');
  assert.equal(await saldo('Pepe'), 1200);
  assert.equal((await adm({ a: 'set', user: 'Pepe', amount: 50 })).s, 200);
  assert.equal(await saldo('Pepe'), 50);
  assert.equal((await adm({ a: 'add', user: 'Pepe', amount: 7.9 })).s, 200);
  assert.equal(await saldo('Pepe'), 57, 'los montos se truncan a entero');
  // el saldo nunca queda negativo
  for (const x of [{ a: 'add', user: 'Pepe', amount: -58 }, { a: 'set', user: 'Pepe', amount: -1 }, { a: 'add', user: 'Pepe', amount: -1e9 }]) {
    const r = await adm(x);
    assert.equal(r.s, 400, JSON.stringify(x));
    assert.equal(r.j.error, 'El saldo no puede quedar negativo');
    assert.equal(await saldo('Pepe'), 57, 'sin cambios');
  }
  assert.equal((await adm({ a: 'add', user: 'Pepe', amount: -57 })).s, 200, 'se puede dejar en 0');
  assert.equal(await saldo('Pepe'), 0);
  for (const amount of ['abc', undefined, {}]) assert.equal((await adm({ a: 'add', user: 'Pepe', amount })).j.error, 'Monto inválido', String(amount));
  assert.equal((await adm({ a: 'add', user: 'Fantasma', amount: 5 })).s, 404);
  assert.equal((await adm({ a: 'volar', user: 'Pepe', amount: 5 })).j.error, 'Acción desconocida');
  // PIN
  for (const pin of ['12', '1234567890123', '', undefined]) assert.equal((await adm({ a: 'pin', user: 'Pepe', pin })).j.error, 'PIN: de 3 a 12 caracteres', String(pin));
  assert.equal((await adm({ a: 'pin', user: 'Pepe', pin: 'nuevo1' })).s, 200);
  assert.equal((await srv.post('/login', { name: 'Pepe', pin: '1234' })).s, 400, 'el PIN viejo ya no sirve');
  assert.equal((await srv.post('/login', { name: 'Pepe', pin: 'nuevo1' })).j.id, pepe, 'mismo token con el PIN nuevo');
  // admin
  assert.equal((await adm({ a: 'admin', user: 'Admin', value: false })).j.error, 'No podés sacarte admin a vos mismo');
  assert.equal((await adm({ a: 'admin', user: 'Pepe', value: true })).s, 200);
  assert.equal((await srv.get('/me?id=' + pepe)).j.admin, true);
  assert.equal((await srv.get('/admin/users?id=' + pepe)).s, 200, 'el nuevo admin entra al panel');
  assert.equal((await srv.post('/admin/act', { id: pepe, a: 'add', user: 'Admin', amount: 1 })).s, 200);
  assert.equal((await adm({ a: 'admin', user: 'Pepe', value: false })).s, 200);
  assert.equal((await srv.get('/admin/users?id=' + pepe)).s, 403, 'quitado el admin, no entra más');
  assert.equal((await srv.post('/admin/act', { id: pepe, a: 'add', user: 'Pepe', amount: 100 })).s, 403);
});

test('cuentas: el libro registra cada movimiento con el saldo resultante y la suma de movimientos da el saldo de cada uno', async (t) => {
  const srv = await startServer('acc9', { START_BALANCE: '500' });
  t.after(() => srv.stop());
  const admin = await srv.login('Admin'), pepe = await srv.login('Pepe');
  await srv.post('/admin/act', { id: admin, a: 'add', user: 'Pepe', amount: 250 });
  await srv.post('/admin/act', { id: admin, a: 'set', user: 'Pepe', amount: 100 });
  await srv.post('/admin/act', { id: admin, a: 'add', user: 'Pepe', amount: -1000 }); // rechazado: no deja asiento
  const bj = (a, x = {}) => srv.post('/bj/act', { id: pepe, a, ...x });
  await bj('join'); await bj('bet', { amount: 40 }); await bj('bet', { amount: 0 });
  const { users, ledger } = (await srv.get('/admin/users?id=' + admin)).j;
  assert.ok(ledger.length <= 40);
  assert.ok(ledger[0].t >= ledger.at(-1).t, 'del más nuevo al más viejo');
  const dePepe = ledger.filter((l) => l.u === 'Pepe').reverse();
  assert.deepEqual(dePepe.map((l) => [l.d, l.b]), [[500, 500], [250, 750], [-650, 100], [-40, 60], [40, 100]]);
  assert.match(dePepe[0].w, /inicial/i);
  assert.match(dePepe[1].w, /Admin/);
  assert.match(dePepe[3].w, /Blackjack/);
  const backup = JSON.parse(await (await fetch(srv.base + '/admin/backup?id=' + admin)).text());
  for (const u of Object.values(backup.users)) {
    const suma = backup.ledger.filter((l) => l.u === u.name).reduce((s, l) => s + l.d, 0);
    assert.equal(suma, u.balance, 'el libro de ' + u.name + ' cuadra con su saldo');
  }
  assert.equal(users.find((u) => u.name === 'Pepe').balance, 100);
});

test('cuentas: el libro guarda como máximo los últimos 2000 movimientos y el panel muestra 40', async (t) => {
  const srv = await startServer('acc10');
  t.after(() => srv.stop());
  const admin = await srv.login('Admin');
  await srv.login('Pepe');
  for (let i = 0; i < 2050; i++) await srv.post('/admin/act', { id: admin, a: 'add', user: 'Pepe', amount: 1 });
  const backup = JSON.parse(await (await fetch(srv.base + '/admin/backup?id=' + admin)).text());
  assert.equal(backup.ledger.length, 2000);
  assert.equal(backup.users.pepe.balance, 3050);
  assert.equal((await srv.get('/admin/users?id=' + admin)).j.ledger.length, 40);
});

test('cuentas: el backup lo descarga solo el admin, como archivo, con usuarios y libro', async (t) => {
  const srv = await startServer('acc11');
  t.after(() => srv.stop());
  const admin = await srv.login('Admin'), pepe = await srv.login('Pepe');
  const r = await fetch(srv.base + '/admin/backup?id=' + admin);
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-disposition'), /attachment/);
  const j = JSON.parse(await r.text());
  assert.ok(j.users.admin && j.users.pepe && Array.isArray(j.ledger));
  assert.equal((await fetch(srv.base + '/admin/backup?id=' + pepe)).status, 403);
});

test('saldo: nunca queda negativo por ningún camino (apuestas de distintos juegos con la misma plata, y peticiones en paralelo)', async (t) => {
  const srv = await startServer('acc12');
  t.after(() => srv.stop());
  const admin = await srv.login('Admin'), pobre = await srv.login('Pobre');
  await srv.post('/admin/act', { id: admin, a: 'set', user: 'Pobre', amount: 100 });
  const bal = () => srv.balance(pobre);
  // blackjack: apostar todo deja la plata "en juego" y no queda para otro juego
  await srv.post('/bj/act', { id: pobre, a: 'join' });
  assert.equal((await srv.post('/bj/act', { id: pobre, a: 'bet', amount: 100 })).s, 200);
  assert.equal(await bal(), 0);
  assert.equal((await srv.post('/bj/act', { id: pobre, a: 'bet', amount: 101 })).j.error, 'Saldo insuficiente');
  await srv.post('/rl/act', { id: pobre, a: 'join' });
  assert.equal((await srv.post('/rl/act', { id: pobre, a: 'bet', kind: 'red', amount: 1 })).j.error, 'Saldo insuficiente');
  assert.equal((await srv.post('/admin/act', { id: admin, a: 'add', user: 'Pobre', amount: -1 })).s, 400);
  // truco y dibujo: el host no puede empezar porque a "Pobre" no le queda saldo para cubrir la apuesta
  await srv.post('/g/truco/act', { id: admin, a: 'join' }); await srv.post('/g/truco/act', { id: pobre, a: 'join' });
  await srv.post('/g/truco/act', { id: admin, a: 'bet', amount: 100 });
  const tr = await srv.post('/g/truco/act', { id: admin, a: 'start' });
  assert.equal(tr.s, 400);
  assert.match(tr.j.error, /Pobre no tiene saldo/);
  await srv.post('/dr/act', { id: admin, a: 'join' }); await srv.post('/dr/act', { id: pobre, a: 'join' });
  await srv.post('/dr/act', { id: admin, a: 'bet', amount: 100 });
  assert.match((await srv.post('/dr/act', { id: admin, a: 'start' })).j.error, /Pobre no tiene saldo/);
  assert.equal(await bal(), 0);
  await srv.post('/bj/act', { id: pobre, a: 'bet', amount: 0 });
  assert.equal(await bal(), 100, 'al retirar la apuesta la plata vuelve');
  // 25 apuestas de ruleta de 10 al mismo tiempo con 100 de saldo: entran exactamente 10
  const rs = await Promise.all(Array.from({ length: 25 }, () => srv.post('/rl/act', { id: pobre, a: 'bet', kind: 'red', amount: 10 })));
  assert.equal(rs.filter((r) => r.s === 200).length, 10);
  assert.ok(rs.filter((r) => r.s !== 200).every((r) => r.j.error === 'Saldo insuficiente'));
  assert.equal(await bal(), 0);
  await srv.post('/rl/act', { id: pobre, a: 'clear' });
  assert.equal(await bal(), 100);
});

test('seguridad básica: nadie puede leer data.json ni salirse de public/ por la web; cuerpos raros no cuelgan el server', async (t) => {
  const srv = await startServer('acc13');
  t.after(() => srv.stop());
  const id = await srv.login('Admin', 'secreto-pin');
  const crudo = (path) => new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: srv.port, path }, (res) => { let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => resolve({ s: res.statusCode, b })); }).on('error', reject);
  });
  for (const ruta of ['/data.json', '/../data.json', '/js/../../data.json', '/js/%2e%2e/%2e%2e/data.json', '/js/%2e%2e/server.js', '/css/..%2f..%2fserver.js', '/js/%2e%2e%2f%2e%2e%2fdata.json', '/server.js', '/db.js']) {
    const r = await crudo(ruta);
    assert.equal(r.s, 404, ruta);
    assert.ok(!r.b.includes('secreto-pin') && !r.b.includes('require('), ruta + ' no filtra contenido');
  }
  assert.equal((await crudo('/')).s, 200);
  assert.equal((await crudo('/js/shared-roulette.js')).s, 200);
  for (const cuerpo of ['null', '[]', '"texto"', '123', '{no es json', '']) {
    for (const ruta of ['/bj/act', '/rl/act', '/dr/act', '/dr/stroke', '/g/truco/act', '/login', '/admin/act']) {
      const r = await fetch(srv.base + ruta, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: cuerpo, signal: AbortSignal.timeout(3000) });
      assert.ok([200, 400, 401, 403].includes(r.status), `${ruta} con ${cuerpo}: ${r.status}`);
    }
  }
  assert.equal(await srv.balance(id), 1000);
});

test('persistencia: saldos, admin, PIN y token sobreviven a un reinicio; si data.json se corrompe se usa la copia del arranque anterior', async (t) => {
  const file = tmpFile('persist');
  t.after(() => rmData(file));
  let srv = await startServer('persist', { DATA_FILE: file, START_BALANCE: '1000' });
  const admin = await srv.login('Admin', 'pin-a'), pepe = await srv.login('Pepe', 'pin-p');
  await srv.post('/admin/act', { id: admin, a: 'set', user: 'Pepe', amount: 4321 });
  await srv.post('/admin/act', { id: admin, a: 'pin', user: 'Pepe', pin: 'pin-nuevo' });
  await srv.stop();
  assert.ok(fs.existsSync(file), 'se guardó data.json');
  assert.ok(!fs.existsSync(file + '.tmp'), 'la escritura es atómica: no queda el temporal');
  srv = await startServer('persist', { DATA_FILE: file });
  assert.equal(await srv.balance(pepe), 4321);
  assert.equal((await srv.get('/me?id=' + admin)).j.admin, true);
  assert.equal((await srv.post('/login', { name: 'pepe', pin: 'pin-nuevo' })).j.id, pepe);
  assert.equal((await srv.post('/login', { name: 'pepe', pin: 'pin-p' })).s, 400);
  assert.ok(fs.existsSync(file + '.bak'), 'al arrancar guarda una copia de seguridad');
  assert.equal((await srv.post('/login', { name: 'Nuevo', pin: '1234' })).j.created, true);
  assert.equal((await srv.get('/admin/users?id=' + admin)).j.users.find((u) => u.name === 'Nuevo').admin, false, 'tras reiniciar el siguiente usuario no es admin');
  await srv.stop();
  fs.writeFileSync(file, '{ esto no es json');
  srv = await startServer('persist', { DATA_FILE: file });
  assert.equal(await srv.balance(pepe), 4321, 'se recuperó de la copia');
  assert.equal((await srv.get('/me?id=' + admin)).j.admin, true);
  await srv.stop();
});
