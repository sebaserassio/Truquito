// Baraja española de 40 cartas dibujada por código (SVG, cero archivos). La comparten Truco y Chinchón.
// DeckES.card(c, cls, attrs) -> carta boca arriba; DeckES.back(cls) -> reverso; DeckES.flip(c, cls) -> carta de dos caras (para girar en 3D).
// El tamaño lo da --cw (ancho de la carta); el alto es 1,5 veces. Estilos en css/games/_deck-es.css.
window.DeckES = (() => {
  const SUITS = ['espada', 'basto', 'oro', 'copa'];
  const INK = { espada: '#1b3fa0', basto: '#1d6a1d', oro: '#8a5a08', copa: '#a8122a' };
  const TINT = { espada: '#cfdcf6', basto: '#d3e7c6', oro: '#f6e4ae', copa: '#f5ccd2' };
  const MAIN = { espada: '#2f5fd0', basto: '#2f8f34', oro: '#e0a01c', copa: '#cf1f36' };
  const DARK = { espada: '#142f80', basto: '#16521b', oro: '#8a5a08', copa: '#7a0f1d' };
  const EMOJI = { espada: '⚔', basto: '🌿', oro: '🪙', copa: '🍷' };

  // ---------- palos (viewBox 100x100) ----------
  const DEFS = `<svg id="es-defs" width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
    <radialGradient id="g-oro" cx=".35" cy=".3" r=".85"><stop offset="0" stop-color="#fff3b0"/><stop offset=".5" stop-color="#f2c230"/><stop offset="1" stop-color="#a8700c"/></radialGradient>
    <radialGradient id="g-oro2" cx=".4" cy=".35" r=".8"><stop offset="0" stop-color="#ffe98a"/><stop offset="1" stop-color="#e8a91c"/></radialGradient>
    <linearGradient id="g-gold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff0a0"/><stop offset=".5" stop-color="#f0b520"/><stop offset="1" stop-color="#9a660a"/></linearGradient>
    <linearGradient id="g-steel" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#8fa5d6"/><stop offset=".45" stop-color="#f6f9ff"/><stop offset="1" stop-color="#9db0dc"/></linearGradient>
    <linearGradient id="g-wood" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#6b3f16"/><stop offset=".4" stop-color="#c8924c"/><stop offset="1" stop-color="#6b3f16"/></linearGradient>
    <linearGradient id="g-copa" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f25a6c"/><stop offset=".55" stop-color="#c4162a"/><stop offset="1" stop-color="#7a0f1d"/></linearGradient>
    <symbol id="es-oro" viewBox="0 0 100 100">
      <circle cx="50" cy="50" r="47" fill="url(#g-oro)" stroke="#6b4206" stroke-width="3"/>
      <circle cx="50" cy="50" r="40" fill="none" stroke="#fff6c2" stroke-width="2.2" stroke-dasharray="1 4.6" stroke-linecap="round"/>
      <circle cx="50" cy="50" r="33" fill="url(#g-oro2)" stroke="#8a5a08" stroke-width="2"/>
      <g fill="#f4b928" stroke="#8a5a08" stroke-width="1.5" stroke-linejoin="round">
        <path id="es-pet" d="M50 50C43 41 43 30 50 21C57 30 57 41 50 50Z"/>
        <use href="#es-pet" transform="rotate(45 50 50)"/><use href="#es-pet" transform="rotate(90 50 50)"/><use href="#es-pet" transform="rotate(135 50 50)"/>
        <use href="#es-pet" transform="rotate(180 50 50)"/><use href="#es-pet" transform="rotate(225 50 50)"/><use href="#es-pet" transform="rotate(270 50 50)"/><use href="#es-pet" transform="rotate(315 50 50)"/>
      </g>
      <circle cx="50" cy="50" r="8" fill="#fff0a0" stroke="#8a5a08" stroke-width="2"/><circle cx="50" cy="50" r="3" fill="#d9981a"/>
      <path d="M14 38C20 22 34 12 50 11" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="3" stroke-linecap="round"/>
    </symbol>
    <symbol id="es-copa" viewBox="0 0 100 100">
      <path d="M13 13H87C87 44 71 62 50 62C29 62 13 44 13 13Z" fill="url(#g-copa)" stroke="#5e0b17" stroke-width="3" stroke-linejoin="round"/>
      <rect x="10" y="8" width="80" height="10" rx="5" fill="url(#g-gold)" stroke="#6b4206" stroke-width="2.5"/>
      <path d="M22 24C23 38 31 49 43 55" fill="none" stroke="#ffc2ca" stroke-width="4.5" stroke-linecap="round" opacity=".85"/>
      <path d="M50 26L56 36L50 46L44 36Z" fill="url(#g-gold)" stroke="#6b4206" stroke-width="1.8" stroke-linejoin="round"/>
      <path d="M44 61H56L55 73H45Z" fill="url(#g-gold)" stroke="#6b4206" stroke-width="2.4" stroke-linejoin="round"/>
      <ellipse cx="50" cy="75" rx="13" ry="6.5" fill="url(#g-gold)" stroke="#6b4206" stroke-width="2.4"/>
      <path d="M45 80H55L57 86H43Z" fill="url(#g-gold)" stroke="#6b4206" stroke-width="2.2" stroke-linejoin="round"/>
      <path d="M20 95C20 88 33 85 50 85C67 85 80 88 80 95Z" fill="url(#g-gold)" stroke="#6b4206" stroke-width="2.6" stroke-linejoin="round"/>
    </symbol>
    <symbol id="es-espada" viewBox="0 0 100 100">
      <path d="M50 1L59 12V66H41V12Z" fill="url(#g-steel)" stroke="#12307a" stroke-width="2.6" stroke-linejoin="round"/>
      <path d="M50 7V64" stroke="#6f8ac8" stroke-width="2.4" stroke-linecap="round"/>
      <path d="M45 14V62M55 14V62" stroke="#fff" stroke-opacity=".7" stroke-width="1.4"/>
      <path d="M16 66C16 59 30 61 50 66C70 61 84 59 84 66C84 74 70 73 50 71C30 73 16 74 16 66Z" fill="url(#g-gold)" stroke="#6b4206" stroke-width="2.6" stroke-linejoin="round"/>
      <circle cx="16" cy="67" r="4.4" fill="url(#g-gold)" stroke="#6b4206" stroke-width="2"/><circle cx="84" cy="67" r="4.4" fill="url(#g-gold)" stroke="#6b4206" stroke-width="2"/>
      <rect x="44" y="72" width="12" height="16" rx="2" fill="#7a4a1c" stroke="#3b2108" stroke-width="2.2"/>
      <path d="M44 77L56 75M44 82L56 80M44 87L56 85" stroke="#d9a866" stroke-width="1.6"/>
      <circle cx="50" cy="93" r="6.4" fill="url(#g-gold)" stroke="#6b4206" stroke-width="2.4"/>
    </symbol>
    <symbol id="es-basto" viewBox="0 0 100 100">
      <path d="M43 97C36 77 38 60 41 46C30 40 27 24 37 14C48 4 69 8 70 24C70 34 63 40 58 46C62 62 64 79 58 97Z" fill="url(#g-wood)" stroke="#3b2108" stroke-width="3" stroke-linejoin="round"/>
      <path d="M45 40C41 56 42 76 47 92" fill="none" stroke="#e8c58c" stroke-opacity=".7" stroke-width="3" stroke-linecap="round"/>
      <ellipse cx="53" cy="60" rx="4" ry="5.6" fill="#5a3412" stroke="#3b2108" stroke-width="1.4"/><ellipse cx="48" cy="82" rx="3.4" ry="4.4" fill="#5a3412"/>
      <ellipse cx="48" cy="26" rx="4" ry="5" fill="#5a3412" opacity=".8"/>
      <path d="M52 16C42 4 32 12 36 22C42 22 48 20 52 16Z" fill="#4aa13a" stroke="#1d4a14" stroke-width="2.2" stroke-linejoin="round"/>
      <path d="M60 15C68 5 78 12 72 22C66 21 62 19 60 15Z" fill="#5ab648" stroke="#1d4a14" stroke-width="2.2" stroke-linejoin="round"/>
      <path d="M38 17C42 17 46 16 50 14" stroke="#1d4a14" stroke-width="1.2" fill="none"/>
    </symbol>
  </defs></svg>`;
  function ensure() {
    if (document.getElementById('es-defs')) return;
    if (!document.body) return;
    document.body.insertAdjacentHTML('beforeend', DEFS);
  }
  const sym = (s, x, y, w, h = w, extra = '') => `<use href="#es-${s}" x="${x}" y="${y}" width="${w}" height="${h}" ${extra}/>`;

  // ---------- figuras (panel de 52x122, se dibuja en (24,14)) ----------
  const GOLD = 'url(#g-gold)';
  function crown(cx, y) {
    return `<path d="M${cx - 10} ${y + 16}L${cx - 9} ${y + 3}L${cx - 4.5} ${y + 9}L${cx} ${y}L${cx + 4.5} ${y + 9}L${cx + 9} ${y + 3}L${cx + 10} ${y + 16}Z" fill="${GOLD}" stroke="#6b4206" stroke-width="1.3" stroke-linejoin="round"/>
      <rect x="${cx - 10}" y="${y + 13}" width="20" height="4.5" rx="1.5" fill="#c4162a" stroke="#6b4206" stroke-width="1"/><circle cx="${cx}" cy="${y + 15.2}" r="1.5" fill="#fff6c2"/>`;
  }
  const face = (cx, cy, rx = 8.6, ry = 10.5) => `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="#f3cfa5" stroke="#5a3412" stroke-width="1.2"/>
      <circle cx="${cx - 3.4}" cy="${cy - 1.6}" r="1.2" fill="#2a1a0a"/><circle cx="${cx + 3.4}" cy="${cy - 1.6}" r="1.2" fill="#2a1a0a"/>
      <path d="M${cx} ${cy - 1}L${cx - 1.4} ${cy + 3}H${cx + .4}" fill="none" stroke="#a5683a" stroke-width=".9" stroke-linecap="round"/>
      <circle cx="${cx - 5}" cy="${cy + 2.6}" r="2" fill="#e68a7a" opacity=".45"/><circle cx="${cx + 5}" cy="${cy + 2.6}" r="2" fill="#e68a7a" opacity=".45"/>`;
  function figure(n, s) {
    const ink = INK[s], tint = TINT[s], main = MAIN[s], dark = DARK[s];
    const bg = `<rect width="52" height="122" rx="5" fill="${tint}" stroke="${ink}" stroke-width="1.6"/><rect x="2.5" y="2.5" width="47" height="117" rx="3.5" fill="none" stroke="${ink}" stroke-opacity=".35" stroke-width=".8"/>
      <path d="M0 80Q26 70 52 80V122H0Z" fill="${dark}" opacity=".14"/>`;
    let art = '';
    if (n === 12) { // Rey: busto con corona, barba y manto de armiño; sostiene el emblema del palo
      art = `<path d="M4 122V52Q4 20 26 20Q48 20 48 52V122Z" fill="${dark}" opacity=".3"/>
        <path d="M6 122L10 68Q26 58 42 68L46 122Z" fill="${main}" stroke="${ink}" stroke-width="1.5" stroke-linejoin="round"/>
        <path d="M26 66V122" stroke="${GOLD}" stroke-width="7"/><path d="M26 66V122" stroke="#6b4206" stroke-width=".8" stroke-dasharray="2.2 2.2"/>
        <path d="M5 100L47 100" stroke="${GOLD}" stroke-width="3.4"/>
        <path d="M9 72Q26 60 43 72L41 81Q26 70 11 81Z" fill="#fffdf4" stroke="${ink}" stroke-width="1.1"/>
        <path d="M14 74l1 3 2-2M22 70l1 3 2-2M31 70l1 3 2-2M38 74l1 3 2-2" stroke="#222" stroke-width="1.3" fill="none" stroke-linecap="round"/>
        <path d="M17 44Q15 70 26 72Q37 70 35 44Q32 58 26 58Q20 58 17 44Z" fill="#eceef2" stroke="#8a8f99" stroke-width=".9"/>
        ${face(26, 45)}
        <path d="M18 50Q26 45 34 50Q26 54 18 50Z" fill="#dcdfe6" stroke="#8a8f99" stroke-width=".7"/>
        <path d="M17 40Q26 30 35 40Q35 34 26 31Q17 34 17 40Z" fill="#d8dce4" stroke="#8a8f99" stroke-width=".7"/>
        ${crown(26, 21)}
        <circle cx="39" cy="88" r="3.4" fill="#f3cfa5" stroke="#5a3412" stroke-width="1"/>
        ${s === 'espada' ? `<g transform="rotate(8 40 80)">${sym('espada', 30, 62, 20, 46)}</g>` : s === 'basto' ? sym('basto', 29, 70, 22, 34) : sym(s, 29, 70, 22, 22)}`;
    } else if (n === 11) { // Caballo: jinete con sombrero emplumado sobre un caballo de perfil
      art = `<path d="M2 99C2 90 12 86 24 86C34 86 40 88 44 91C47 93 50 96 50 100V104H2Z" fill="${dark}" opacity=".16"/>
        <g stroke="#3b2108" stroke-width="1.3" stroke-linejoin="round" stroke-linecap="round">
          <path d="M8 84C8 74 17 70 28 70C34 70 38 72 41 70L44 60C45 54 43 50 41 47L44 38L47 42L48 51C50 56 49 64 47 70C49 76 48 84 46 88V108H42L41 94H20L19 108H14L13 94C10 92 8 88 8 84Z" fill="#fbf4e6"/>
          <path d="M44 38L47 42L48 51L45 49Z" fill="#e8dcc4"/>
          <path d="M39 46C41 44 43 44 44 46" fill="none"/>
          <path d="M33 54C36 66 38 72 36 78" fill="none" stroke="#8a6a3a" stroke-width="3"/>
          <path d="M31 58C33 64 33 68 32 72" fill="none" stroke="#8a6a3a" stroke-width="2.2"/>
          <path d="M8 80C2 82 1 92 3 100" fill="none" stroke="#8a6a3a" stroke-width="3.4"/>
          <path d="M18 94V108M24 94V108M36 94V108" fill="none" stroke="#b9a483" stroke-width="1"/>
        </g>
        <path d="M13 70C16 69 32 69 36 70L34 76H15Z" fill="${main}" stroke="${ink}" stroke-width="1.2"/>
        <path d="M13 78H36" stroke="${GOLD}" stroke-width="2.4"/>
        <circle cx="44.6" cy="42.4" r="1" fill="#222"/>
        <path d="M45 50L47 52" stroke="#a5683a" stroke-width="1.2"/>
        <path d="M14 44L18 24Q26 20 34 24L36 46Q30 50 14 44Z" fill="${main}" stroke="${ink}" stroke-width="1.5" stroke-linejoin="round"/>
        <path d="M18 28H34M17 36H35" stroke="${GOLD}" stroke-width="1.4"/>
        <path d="M15 66L17 46Q26 52 35 46L37 66Z" fill="${dark}" stroke="${ink}" stroke-width="1.3" stroke-linejoin="round"/>
        ${face(26, 33, 7.4, 8.4)}
        <path d="M13 24C13 20 20 18 26 18C32 18 39 20 39 24C34 22 18 22 13 24Z" fill="${main}" stroke="${ink}" stroke-width="1.3" stroke-linejoin="round"/>
        <path d="M18 22C16 12 26 6 34 8C32 12 28 18 24 22Z" fill="#fff" stroke="${ink}" stroke-width="1.1"/>
        <path d="M30 10C34 6 40 8 42 12C38 12 34 12 30 10Z" fill="${main}" stroke="${ink}" stroke-width="1"/>
        ${s === 'espada' ? `<g transform="rotate(-18 10 72)">${sym('espada', 3, 46, 16, 38)}</g>` : s === 'basto' ? `<g transform="rotate(-10 12 70)">${sym('basto', 2, 46, 20, 34)}</g>` : sym(s, 1, 50, 19, 19)}`;
    } else { // Sota: paje de pie con sombrero de pluma y calzas bicolores
      art = `<path d="M10 122L12 96H40L42 122Z" fill="${dark}" opacity=".12"/>
        <path d="M13 120L15 82H26L25 120Z" fill="${main}" stroke="${ink}" stroke-width="1.3" stroke-linejoin="round"/>
        <path d="M27 120L27 82H38L40 120Z" fill="#fffdf4" stroke="${ink}" stroke-width="1.3" stroke-linejoin="round"/>
        <path d="M10 120H25V116H10ZM27 120H42V116H27Z" fill="#2a1a0a" stroke="#000" stroke-width=".8"/>
        <path d="M11 84L13 58Q26 52 39 58L41 84Q26 90 11 84Z" fill="${main}" stroke="${ink}" stroke-width="1.5" stroke-linejoin="round"/>
        <path d="M26 56V86" stroke="${GOLD}" stroke-width="3.2"/>
        <path d="M11 78Q26 84 41 78" fill="none" stroke="${GOLD}" stroke-width="3"/>
        <circle cx="26" cy="79.4" r="2.2" fill="${GOLD}" stroke="#6b4206" stroke-width=".8"/>
        <path d="M17 58Q26 62 35 58L33 52Q26 56 19 52Z" fill="#fffdf4" stroke="${ink}" stroke-width="1"/>
        <path d="M11 84L8 74L12 62" fill="none" stroke="${ink}" stroke-width="1.4"/>
        <circle cx="8" cy="76" r="3.4" fill="#f3cfa5" stroke="#5a3412" stroke-width="1"/>
        ${face(26, 41, 7.6, 9)}
        <path d="M17 38C17 33 20 32 26 32C32 32 35 33 35 38C32 36 20 36 17 38Z" fill="#6b3f16" stroke="#3b2108" stroke-width=".8"/>
        <path d="M11 33C11 28 18 27 26 27C34 27 41 28 41 33C34 31 18 31 11 33Z" fill="${main}" stroke="${ink}" stroke-width="1.3" stroke-linejoin="round"/>
        <path d="M17 29C16 16 26 8 36 8C38 8 40 10 40 13C34 14 30 20 28 29Z" fill="${main}" stroke="${ink}" stroke-width="1.4" stroke-linejoin="round"/>
        <path d="M18 27C20 26 34 26 38 27" fill="none" stroke="${GOLD}" stroke-width="2"/>
        <path d="M30 14C34 4 44 2 48 6C44 6 42 10 40 14C36 12 34 12 30 14Z" fill="#fff" stroke="${ink}" stroke-width="1.1" stroke-linejoin="round"/>
        ${s === 'espada' ? `<g transform="rotate(10 40 80)">${sym('espada', 31, 46, 18, 44)}</g>` : s === 'basto' ? sym('basto', 31, 56, 20, 34) : sym(s, 31, 62, 20, 20)}`;
    }
    return `<g transform="translate(24 14)">${bg}${art}</g>`;
  }

  // ---------- caras ----------
  const PIPS = {
    1: [[50, 75, 62]],
    2: [[50, 36, 40], [50, 114, 40]],
    3: [[50, 30, 36], [50, 75, 36], [50, 120, 36]],
    4: [[36, 42, 31], [64, 42, 31], [36, 108, 31], [64, 108, 31]],
    5: [[36, 40, 31], [64, 40, 31], [50, 75, 31], [36, 110, 31], [64, 110, 31]],
    6: [[36, 34, 31], [64, 34, 31], [36, 75, 31], [64, 75, 31], [36, 116, 31], [64, 116, 31]],
    7: [[33, 32, 27], [67, 32, 27], [50, 53, 25], [33, 75, 27], [67, 75, 27], [33, 118, 27], [67, 118, 27]],
  };
  const idx = (n, s, k = 1) => `<g transform="translate(${7 - 7 * k} ${6 - 6 * k}) scale(${k})"><text x="14" y="${n >= 10 ? 20 : 21}" text-anchor="middle" font-family="Playfair Display,Georgia,serif" font-weight="900" font-size="${n >= 10 ? 15 : 18}" fill="${INK[s]}">${n}</text>${sym(s, 7, 25, 14)}</g>`;
  const cache = {};
  function faceSvg(n, s, sm) {
    const k = n + s + (sm ? 'm' : '');
    if (cache[k]) return cache[k];
    const ink = INK[s];
    let mid = '';
    if (n >= 10) mid = figure(n, s);
    else for (const [x, y, w0] of PIPS[n]) { const w = s === 'espada' || s === 'basto' ? w0 * 1.18 : w0; mid += sym(s, x - w / 2, y - w / 2, w, w); }
    // el As de espada es más largo y lleva una cinta
    if (n === 1 && s === 'espada') mid = sym('espada', 21, 14, 58, 122);
    if (n === 1 && s === 'basto') mid = sym('basto', 20, 20, 60, 110);
    if (n === 1 && s === 'oro') mid = sym('oro', 16, 41, 68, 68) + `<path d="M16 75a34 34 0 0 1 68 0" fill="none" stroke="${ink}" stroke-opacity=".0"/>`;
    return (cache[k] = `<svg viewBox="0 0 100 150" aria-hidden="true"><rect x="4.5" y="4.5" width="91" height="141" rx="5" fill="none" stroke="${ink}" stroke-opacity=".6" stroke-width="1.2"/><rect x="7" y="7" width="86" height="136" rx="3.5" fill="none" stroke="${ink}" stroke-opacity=".25" stroke-width=".7"/>
      <g class="ix">${idx(n, s, sm ? (n >= 10 ? 1.2 : 1.5) : 1)}</g><g class="ix" transform="rotate(180 50 75)">${idx(n, s, sm ? (n >= 10 ? 1.2 : 1.5) : 1)}</g>${mid}</svg>`);
  }

  // ---------- API ----------
  const label = (c) => `${c.n} de ${c.s}`;
  const small = (cls) => /(^|\s)sm(\s|$)/.test(cls);
  const card = (c, cls = '', attrs = '') => `<div class="ec s-${c.s} ${cls}" data-id="${c.id || c.n + c.s}" ${attrs}>${faceSvg(c.n, c.s, small(cls))}</div>`;
  const back = (cls = '', attrs = '') => `<i class="ec ec-back ${cls}" ${attrs}></i>`;
  // carta de dos caras (el reverso arriba hasta que gira): .ecf.up = mostrar la cara
  const flip = (c, cls = '', attrs = '') => `<div class="ecf ${cls}" ${attrs}><div class="ec ecf-f s-${c.s}">${faceSvg(c.n, c.s, small(cls))}</div><i class="ec ec-back ecf-b"></i></div>`;
  ensure();
  return { SUITS, INK, EMOJI, card, back, flip, label, sym: (s) => `<svg class="su-svg" viewBox="0 0 100 100" aria-hidden="true"><use href="#es-${s}"/></svg>`, ensure };
})();
