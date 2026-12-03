// Arranque: siempre se cae en el inicio (cada juego se retoma desde ahi).
async function boot() {
  if (!id) return go('login');
  if (!(await refreshMe())) return;
  go('home');
}
// respaldo cuando SSE no llega (tuneles): cada pantalla de juego define su poll
setInterval(async () => {
  tick++;
  try {
    if (POLLS[screen]) await POLLS[screen]();
    else if (screen === 'home' && tick % 3 === 0 && (await refreshMe())) render();
  } catch (e) {}
}, 1000);
boot();
