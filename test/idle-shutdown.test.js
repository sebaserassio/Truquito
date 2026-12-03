// Ahorro de batería: el server se apaga solo sin actividad, no gasta nada después y guarda los datos.
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, sleep, tmpFile, rmData } = require('./helpers');

const exited = (S, ms) => new Promise((resolve) => {
  if (S.child.exitCode !== null) return resolve(true);
  const t = setTimeout(() => resolve(false), ms);
  S.child.once('exit', () => { clearTimeout(t); resolve(true); });
});

test('sin actividad el server se apaga solo (IDLE_MIN)', async () => {
  const S = await startServer('idle1', { IDLE_MIN: '0.03' }); // ~1,8 s
  try { assert.equal(await exited(S, 8000), true, 'debía apagarse'); } finally { await S.stop(); }
});

test('el sondeo pasivo de una pantalla olvidada NO lo mantiene prendido', async () => {
  const S = await startServer('idle2', { IDLE_MIN: '0.03' });
  try {
    const id = await S.login('Pasivo'); // el login cuenta como actividad: arranca el reloj
    const t0 = Date.now();
    while (S.child.exitCode === null && Date.now() - t0 < 9000) { await S.get('/me?id=' + id).catch(() => {}); await sleep(200); }
    assert.notEqual(S.child.exitCode, null, 'debía apagarse aunque haya sondeo');
  } finally { await S.stop(); }
});

test('jugar (POST) sí lo mantiene prendido', async () => {
  const S = await startServer('idle3', { IDLE_MIN: '0.03' });
  try {
    const id = await S.login('Activo');
    for (let k = 0; k < 8; k++) { await S.post('/bj/act', { id, a: 'join' }); await sleep(400); } // ~3,2 s > 1,8 s
    assert.equal(S.child.exitCode, null, 'seguía vivo mientras jugaban');
    assert.equal(await exited(S, 8000), true, 'y se apagó al dejar de jugar');
  } finally { await S.stop(); }
});

test('IDLE_MIN=0 desactiva el apagado automático', async () => {
  const S = await startServer('idle4', { IDLE_MIN: '0' });
  try { assert.equal(await exited(S, 2500), false); } finally { await S.stop(); }
});

test('/server-info informa cuánto falta para apagarse', async () => {
  const S = await startServer('idle5', { IDLE_MIN: '30' });
  try {
    const j = (await S.get('/server-info')).j;
    assert.equal(j.idleMin, 30);
    assert.ok(j.idleLeftMin >= 29 && j.idleLeftMin <= 30);
  } finally { await S.stop(); }
});

test('admin: "terminar la juntada" apaga el server; solo el admin; los datos quedan guardados', async () => {
  const file = tmpFile('idle6');
  const S = await startServer('idle6', { DATA_FILE: file, IDLE_MIN: '0' });
  try {
    const admin = await S.login('Jefe'), otro = await S.login('Otro');
    assert.equal((await S.post('/admin/shutdown', { id: otro })).s, 403);
    assert.equal(S.child.exitCode, null, 'un no-admin no apaga nada');
    await S.post('/admin/act', { id: admin, a: 'add', user: 'Otro', amount: 250 });
    assert.equal((await S.post('/admin/shutdown', { id: admin })).s, 200);
    assert.equal(await exited(S, 5000), true, 'se apagó');
    const S2 = await startServer('idle6b', { DATA_FILE: file, IDLE_MIN: '0' });
    try { assert.equal(await S2.balance(await S2.login('Otro')), 1250, 'el saldo sobrevivió al apagado'); } finally { await S2.stop(); }
  } finally { await S.stop(); rmData(file); }
});
