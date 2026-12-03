// `node --test test/` en Node >= 22 ejecuta la carpeta como si fuera un archivo: este índice corre los archivos *.test.js.
// En Node 20 el runner ya recorre la carpeta y acá no se hace nada (así no se duplican las pruebas).
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

if (path.resolve(process.argv[1]) === __dirname) {
  const archivos = fs.readdirSync(__dirname).filter((f) => f.endsWith('.test.js')).map((f) => path.join(__dirname, f));
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  process.exitCode = spawnSync(process.execPath, ['--test', ...archivos], { stdio: 'inherit', env }).status;
}
