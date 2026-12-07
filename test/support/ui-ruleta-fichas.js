// Verificación manual de la ruleta con toque real: para cada tipo de apuesta (centro, borde, esquina) toca y comprueba que la ficha
// queda en el punto lógico (anclaje) y cerca del dedo. Uso: con el server corriendo (PORT=3170 node server.js), `NODE_PATH=$(npm root -g) node test/support/ui-ruleta-fichas.js 3170`.
// Ojo: la mesa es compartida; si otra corrida ya cerró la ronda (20 s desde la primera ficha) las apuestas dan "NINGUNA": esperá y repetí.
const { chromium } = require('playwright');
const D = require('os').tmpdir() + '/';
const port = process.argv[2] || 3161;
async function run(label, vp, mobile) {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: vp, deviceScaleFactor: 2, isMobile: mobile, hasTouch: mobile });
  const p = await ctx.newPage(); const errs = [];
  p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); }); p.on('pageerror', e => errs.push('PAGEERR ' + e.message));
  await p.goto('http://localhost:' + port); await p.fill('#u', 'Seba' + label); await p.fill('#p', '1234'); await p.click('text=Entrar');
  await p.waitForSelector('.tile.rl'); await p.click('.tile.rl'); await p.waitForTimeout(2200);
  await p.evaluate(() => { document.getElementById('rt').scrollIntoView({ block: 'center' }); }); await p.waitForTimeout(400);
  const cell = (n) => p.$eval(`#rt .rc.n[data-n="${n}"]`, (e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  const tap = async (x, y) => (mobile ? p.touchscreen.tap(x, y) : p.mouse.click(x, y));
  // ficha activa: 10 (la más chica)
  // casos: [nombre, número, fx, fy] con fx,fy = fracción dentro de la celda (0..1) donde se toca
  const casos = [['centro 14', 14, .5, .5], ['borde der 14|15', 14, .97, .5], ['borde inf 14|17', 14, .5, .97], ['esquina 14-15-17-18', 14, .97, .97], ['borde izq 14|13', 14, .03, .5], ['esquina sup-izq 14-13-11-10', 14, .03, .03], ['centro 32', 32, .5, .5], ['esquina 2-3-5-6', 2, .97, .97]];
  const res = [];
  for (const [name, n, fx, fy] of casos) {
    await p.evaluate(() => rlCall('clear')); await p.waitForTimeout(350);
    const c = await cell(n);
    const tx = c.x + c.w * fx, ty = c.y + c.h * fy;
    await tap(tx, ty); await p.waitForTimeout(500);
    const r = await p.evaluate(() => {
      const mk = document.querySelector('#mks .mk'); if (!mk) return null;
      const ch = mk.querySelector('.chip').getBoundingClientRect(); const key = mk.dataset.key;
      const rt = document.getElementById('rt').getBoundingClientRect();
      const a = RL.ANCH.find((q) => q.key === key) || null;
      const land = RLLAND.matches;
      let ex = null;
      if (a) { const X = a.x + RLT.oW, Y = a.y + 1; ex = land ? [rt.left + (Y / RLT.H) * rt.width, rt.top + ((RLT.W - X) / RLT.W) * rt.height] : [rt.left + (X / RLT.W) * rt.width, rt.top + (Y / RLT.H) * rt.height]; }
      return { key, chip: [ch.x + ch.width / 2, ch.y + ch.height / 2].map((v) => +v.toFixed(1)), esperado: ex && ex.map((v) => +v.toFixed(1)) };
    });
    const dist = r && r.esperado ? Math.hypot(r.chip[0] - r.esperado[0], r.chip[1] - r.esperado[1]).toFixed(1) : '?';
    const dTap = r ? Math.hypot(r.chip[0] - tx, r.chip[1] - ty).toFixed(0) : '?';
    res.push(`${name.padEnd(30)} apuesta=${r ? r.key : 'NINGUNA'}  fichaVsAnclaje=${dist}px  fichaVsToque=${dTap}px`);
  }
  console.log(`== ${label} ${vp.width}x${vp.height}`); res.forEach((l) => console.log('  ' + l));
  await p.evaluate(() => rlCall('clear')); await p.waitForTimeout(300);
  for (const n of [14]) { const c = await cell(n); await tap(c.x + c.w * .5, c.y + c.h * .5); await tap(c.x + c.w * .97, c.y + c.h * .5); await tap(c.x + c.w * .5, c.y + c.h * .97); await tap(c.x + c.w * .97, c.y + c.h * .97); }
  await p.waitForTimeout(600); await p.screenshot({ path: D + `fix-${label}.png` });
  console.log('  errs', JSON.stringify(errs));
  await b.close();
}
(async () => {
  await run('vertical', { width: 412, height: 915 }, true);
  await run('acostado', { width: 915, height: 412 }, true);
  await run('chico', { width: 360, height: 640 }, true);
})();
