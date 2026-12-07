// Chat de voz: solo señalización (el audio va de celular a celular). Sala única, tope, direccionamiento por nombre,
// el token nunca sale del server, bajas por inactividad. Y el servidor real por HTTP.
process.env.VOICE_STALE_MS = '300';
process.env.VOICE_MAX = '3';
const test = require('node:test');
const assert = require('node:assert/strict');
const { inProcessDb, startServer, sleep } = require('./helpers');

const db = inProcessDb('voice-unit');
const factory = require('../voice');
let nUser = 0;
const user = () => db.login('Vz' + String(nUser++).padStart(3, '0'), '1234').user;

test('voz: entrar, ver quién está y salir; sin sesión válida se rechaza', () => {
  const V = factory(db), a = user(), b = user();
  assert.equal(V.act('falso', { a: 'join' }), 'Sesión inválida');
  assert.equal(V.poll(a.token).in, false);
  assert.equal(V.act(a.token, { a: 'join' }), null);
  assert.equal(V.act(b.token, { a: 'join' }), null);
  assert.deepEqual(V.poll(a.token).peers.sort(), [a.name, b.name].sort());
  assert.equal(V.has(a.token), true);
  assert.equal(V.act(b.token, { a: 'leave' }), null);
  assert.deepEqual(V.poll(a.token).peers, [a.name]);
  assert.equal(V.has(b.token), false);
  assert.match(V.act(a.token, { a: 'inventada' }), /desconocida/);
});

test('voz: las señales llegan solo al destinatario, en orden y una sola vez; el token no se filtra', () => {
  const V = factory(db), a = user(), b = user(), c = user();
  for (const u of [a, b, c]) V.act(u.token, { a: 'join' });
  assert.equal(V.act(a.token, { a: 'signal', to: b.name, data: { t: 'offer', n: 1 } }), null);
  assert.equal(V.act(a.token, { a: 'signal', to: b.name, data: { t: 'ice', n: 2 } }), null);
  const m = V.poll(b.token).msgs;
  assert.deepEqual(m.map((x) => x.data.n), [1, 2]);
  assert.ok(m.every((x) => x.from === a.name));
  assert.deepEqual(V.poll(b.token).msgs, [], 'se vacía al leer');
  assert.deepEqual(V.poll(c.token).msgs, [], 'el tercero no ve nada ajeno');
  const raw = JSON.stringify([V.poll(a.token), V.poll(b.token), m]);
  for (const u of [a, b, c]) assert.ok(!raw.includes(u.token), 'ningún token viaja');
});

test('voz: señalizar exige estar adentro; hacia alguien que se fue se pierde sin error; tamaño acotado', () => {
  const V = factory(db), a = user(), b = user();
  assert.match(V.act(a.token, { a: 'signal', to: b.name, data: {} }), /No estás/);
  V.act(a.token, { a: 'join' });
  assert.equal(V.act(a.token, { a: 'signal', to: b.name, data: {} }), null, 'b no está: se descarta');
  V.act(b.token, { a: 'join' });
  assert.match(V.act(a.token, { a: 'signal', to: b.name, data: { x: 'y'.repeat(25000) } }), /grande/);
  assert.deepEqual(V.poll(b.token).msgs, []);
});

test('voz: tope de personas y volver a entrar no ocupa otro lugar', () => {
  const V = factory(db), us = [user(), user(), user(), user()];
  for (const u of us.slice(0, 3)) assert.equal(V.act(u.token, { a: 'join' }), null);
  assert.match(V.act(us[3].token, { a: 'join' }), /lleno/);
  assert.equal(V.act(us[0].token, { a: 'join' }), null, 'quien ya está puede re-entrar');
  V.act(us[1].token, { a: 'leave' });
  assert.equal(V.act(us[3].token, { a: 'join' }), null);
});

test('voz: quien deja de sondear se da de baja solo', async () => {
  const V = factory(db), a = user(), b = user();
  V.act(a.token, { a: 'join' }); V.act(b.token, { a: 'join' });
  await sleep(200); V.poll(a.token); // a sigue vivo, b no
  await sleep(200);
  assert.deepEqual(V.poll(a.token).peers, [a.name]);
  assert.equal(V.poll(b.token).in, false);
});

test('voz: ICE — por defecto STUN público; configurable', () => {
  const V = factory(db), a = user();
  V.act(a.token, { a: 'join' });
  const ice = V.poll(a.token).ice;
  assert.equal(ice.length, 1);
  assert.ok(ice[0].urls.every((u) => u.startsWith('stun:')));
});

test('voz (HTTP): rutas /voice/act y /voice/poll sobre el servidor real', async (t) => {
  const srv = await startServer('voice', {});
  t.after(() => srv.stop());
  const a = await srv.login('Ana'), b = await srv.login('Beto');
  assert.equal((await srv.post('/voice/act', { id: 'falso', a: 'join' })).s, 400);
  assert.equal((await srv.post('/voice/act', { id: a, a: 'join' })).s, 200);
  assert.equal((await srv.post('/voice/act', { id: b, a: 'join' })).s, 200);
  assert.equal((await srv.post('/voice/act', { id: a, a: 'signal', to: 'Beto', data: { t: 'offer' } })).s, 200);
  const p = (await srv.get('/voice/poll?id=' + b)).j;
  assert.equal(p.in, true);
  assert.deepEqual(p.peers.sort(), ['Ana', 'Beto']);
  assert.equal(p.msgs[0].from, 'Ana');
  assert.ok(!JSON.stringify(p).includes(a), 'el token de Ana no sale');
  assert.equal((await srv.get('/voice/poll?id=x')).j.in, false);
});
