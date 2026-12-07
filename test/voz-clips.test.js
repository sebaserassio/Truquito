// Clips de voz pregrabados (public/audio/voz): el índice cubre todas las frases fijas de tools/voz/frases.js, cada clip existe y pesa lo
// razonable, y el servidor los sirve con el tipo y el caché correctos.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { startServer } = require('./helpers');

const RAIZ = path.join(__dirname, '..');
const DIR = path.join(RAIZ, 'public', 'audio', 'voz');
const indice = JSON.parse(fs.readFileSync(path.join(DIR, 'index.json'), 'utf8'));
const frases = JSON.parse(execFileSync(process.execPath, [path.join(RAIZ, 'tools', 'voz', 'frases.js')], { encoding: 'utf8' }));

test('voz: frases.json está al día con tools/voz/frases.js', () => {
  const guardado = JSON.parse(fs.readFileSync(path.join(RAIZ, 'tools', 'voz', 'frases.json'), 'utf8'));
  assert.deepEqual(guardado, frases, 'si agregaste una frase, corré `node tools/voz/frases.js > tools/voz/frases.json` y volvé a generar los clips');
});

test('voz: el índice cubre todas las frases fijas y las claves son únicas', () => {
  assert.equal(indice.version, 1);
  assert.deepEqual(Object.keys(indice.frases).sort(), frases.map((f) => f.clave).sort());
  assert.equal(new Set(Object.values(indice.frases)).size, frases.length, 'un archivo por frase');
  for (const f of frases) assert.equal(indice.frases[f.clave], f.slug);
});

test('voz: cada voz tiene su clip para cada frase, en mp3 chico', () => {
  assert.ok(Object.keys(indice.voces).length >= 1);
  for (const v of Object.keys(indice.voces)) {
    assert.ok(indice.voces[v].nombre);
    for (const f of frases) {
      const p = path.join(DIR, v, f.slug + '.mp3');
      assert.ok(fs.existsSync(p), `falta ${v}/${f.slug}.mp3`);
      const kb = fs.statSync(p).size / 1024;
      assert.ok(kb > 1 && kb < 60, `${v}/${f.slug}.mp3 pesa ${kb.toFixed(1)} KB`);
      const cab = fs.readFileSync(p).subarray(0, 3);
      assert.ok(cab.toString('latin1') === 'ID3' || (cab[0] === 0xff && (cab[1] & 0xe0) === 0xe0), `${f.slug}: no parece mp3`);
    }
  }
});

test('voz: las frases fijas de los juegos son las que dicen los servers (Truco, Uno, Ruleta, Póker)', () => {
  const claves = new Set(Object.keys(indice.frases));
  const esperadas = ['¡truco!', '¡retruco!', '¡vale cuatro!', '¡quiero!', 'no quiero', 'me voy al mazo', '¡envido!', '¡real envido!', '¡falta envido!', '¡salto!', '¡reversa!', '¡más dos!', '¡uno!', '¡cazado!',
    '¡más cuatro! rojo', 'comodín, azul', 'no va más', 'hagan sus juegos', 'sale el cero', 'sale el doble cero', 'sale el 17, negro', 'sale el 32, rojo', 'gana la banca', 'flop', 'turn', 'river', 'sacó 7', 'sacó 8, dobles', 'cobra el sueldo'];
  for (const e of esperadas) assert.ok(claves.has(e), `falta la frase "${e}"`);
});

test('voz (HTTP): el servidor sirve el índice y los clips con su tipo y caché', async (t) => {
  const srv = await startServer('voz-clips', {});
  t.after(() => srv.stop());
  const r = await fetch(srv.base + '/audio/voz/index.json');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /json/);
  const v = Object.keys(indice.voces)[0], slug = frases[0].slug;
  const c = await fetch(`${srv.base}/audio/voz/${v}/${slug}.mp3`);
  assert.equal(c.status, 200);
  assert.equal(c.headers.get('content-type'), 'audio/mpeg');
  assert.match(c.headers.get('cache-control'), /max-age=\d+/);
  assert.ok((await c.arrayBuffer()).byteLength > 1000);
  assert.equal((await fetch(`${srv.base}/audio/voz/${v}/no-existe.mp3`)).status, 404);
  assert.equal((await fetch(`${srv.base}/audio/../server.js`)).status, 404, 'no sale de la carpeta');
});
