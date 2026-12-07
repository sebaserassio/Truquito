// Carga limpia de todas las pantallas con celular táctil en 3 tamaños: cuenta errores de consola y scroll horizontal.
// Uso: con el server corriendo (PORT=3170 node server.js), `NODE_PATH=$(npm root -g) node test/support/ui-carga-limpia.js` (el puerto está en la línea de goto).
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  for (const [label, vp] of [['412x915', { width: 412, height: 915 }], ['360x640', { width: 360, height: 640 }], ['915x412', { width: 915, height: 412 }]]) {
    const ctx = await b.newContext({ viewport: vp, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    const p = await ctx.newPage(); const errs = [];
    p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); }); p.on('pageerror', e => errs.push('PAGEERR ' + e.message));
    await p.goto('http://localhost:3170'); await p.fill('#u', 'F' + label.slice(0, 3)); await p.fill('#p', '1234'); await p.click('text=Entrar');
    await p.waitForSelector('.tile.truco'); await p.waitForTimeout(800);
    const over = [];
    for (const g of ['truco', 'bj', 'rl', 'dr', 'chinchon', 'poker', 'uno', 'vida']) {
      await p.evaluate(() => home()); await p.waitForTimeout(350);
      await p.tap(`.tile.${g}`); await p.waitForTimeout(g === 'rl' || g === 'vida' ? 2200 : 1100);
      if (await p.evaluate(() => document.documentElement.scrollWidth > innerWidth)) over.push(g);
    }
    console.log(label, '| errores de consola:', errs.length, errs.slice(0, 2).join(' || '), '| con scroll horizontal:', over.join(',') || 'ninguno');
    await ctx.close();
  }
  await b.close();
})();
