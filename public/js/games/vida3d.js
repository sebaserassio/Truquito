// La Vida · tablero 3D con three.js (un solo canvas WebGL, render a demanda).
// Solo dibuja y anima: el estado lo manda el server y lo traduce vida.js (VG.syncBoard, VG.pawnTo, VG.roll, VG.card...).
// Presupuesto: el tablero entero es UNA textura de canvas (2048², o 1024² en low; nombres/íconos/precios) sobre geometría única; barrios,
// casas, hoteles, dueños y marcas de hipoteca son InstancedMesh; ~30 draw calls en total. En reposo no se renderiza nada.
const VG = (() => {
  'use strict';
  const TEX = 2048, S = 168, YT = 0.1, BAND = 0.3, GAP = 0.018; // textura lógica (px por unidad), alto de los casilleros, franja de barrio, ranura
  // Gráficos (selector 🔊 → Gfx, audio.js): en `low` el tablero pinta a 1024² (mismas coordenadas lógicas, se escala el lienzo), sin pasada de sombras,
  // pixelRatio 1, entorno de reflejos chico, menos segmentos y 30 fps tope. Gfx puede no existir: siempre defensivo.
  const gfxLow = () => typeof Gfx !== 'undefined' && !!Gfx.low;
  let TEXPX = TEX, KS = 1; // tamaño real del lienzo del tablero y escala de sombras del lienzo (shadowBlur no se escala con la transformación)
  const SEG = (hi, lo) => (R && R.low ? lo : hi);
  const SANS = '"Inter", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  const SERIF = '"Playfair Display", Georgia, serif';
  const EMOJI = '"Noto Color Emoji","Apple Color Emoji","Segoe UI Emoji",sans-serif';
  const COLW = [1.5, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1.5];
  const AX = [0]; COLW.forEach((w, i) => AX.push(AX[i] + w)); // AX[c-1]..AX[c] = tramo de la columna c (1..11)
  const POS = (sq) => (sq <= 10 ? [11, 11 - sq] : sq <= 19 ? [21 - sq, 1] : sq <= 30 ? [1, sq - 19] : [sq - 29, 11]);
  const SIDE = (sq) => (sq % 10 === 0 ? 'c' : sq < 10 ? 'b' : sq < 20 ? 'l' : sq < 30 ? 't' : 'r');
  const TYPECOL = {
    prop: ['#fbf4de', '#e9dcb4'], suerte: ['#e3f8e8', '#9edcad'], imprevisto: ['#ffe9cf', '#f4b57a'], tax: ['#ece7d8', '#cfc7ad'],
    trans: ['#eef2f5', '#cdd6dd'], serv: ['#eef2f5', '#cdd6dd'], go: ['#fff0a8', '#e8b93a'], jail: ['#ffd9b0', '#ee9c4d'], free: ['#d6f1ff', '#8fc9e8'], gojail: ['#ffc9c9', '#ee6b6b'],
  };
  const OWNABLE = (t) => t === 'prop' || t === 'trans' || t === 'serv';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, u) => a + (b - a) * u;
  const easeOut = (u) => 1 - (1 - u) * (1 - u);
  const easeInOut = (u) => (u < 0.5 ? 2 * u * u : 1 - 2 * (1 - u) * (1 - u));
  const backOut = (u) => { const c1 = 1.70158, c3 = c1 + 1, x = u - 1; return 1 + c3 * x * x * x + c1 * x * x; };
  const rng = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
  const fmtN = (n) => Number(n).toLocaleString('es-AR');
  let R = null; // estado del 3D (null = no hay tablero 3D)

  // ---------- geometría del tablero en unidades (0..12), el centro del tablero es el origen del mundo ----------
  const tileRect = (sq) => { const [r, c] = POS(sq); return { x0: AX[c - 1], z0: AX[r - 1], x1: AX[c], z1: AX[r] }; };
  const tileCenter = (sq) => { const t = tileRect(sq); return [(t.x0 + t.x1) / 2 - 6, (t.z0 + t.z1) / 2 - 6]; };

  // ---------- texturas por código ----------
  const mkCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const rrect = (g, x, y, w, h, r) => { g.beginPath(); if (g.roundRect) g.roundRect(x, y, w, h, r); else g.rect(x, y, w, h); };
  function fitText(g, text, maxW, px, weight, family) {
    for (let s = px; s > 8; s -= 2) { g.font = `${weight} ${s}px ${family}`; if (g.measureText(text).width <= maxW) return s; }
    return 8;
  }
  const mkScaled = (w, h) => { const sc = R && R.low ? 0.5 : 1, c = mkCanvas(w * sc, h * sc), g = c.getContext('2d'); g.scale(sc, sc); return [c, g]; }; // en low: mitad de resolución, mismas coordenadas
  const tex = (canvas, opts = {}) => {
    const t = new THREE.CanvasTexture(canvas); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = R ? R.aniso : 1;
    if (opts.repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  };

  function paintFelt(g) {
    const x = 1.5 * S, w = 9 * S, cx = 6 * S;
    const gr = g.createRadialGradient(cx, 5 * S, 0.5 * S, cx, 6 * S, 6.5 * S);
    gr.addColorStop(0, '#1d8c68'); gr.addColorStop(0.6, '#0f5a42'); gr.addColorStop(1, '#093325');
    g.fillStyle = gr; g.fillRect(x, x, w, w);
    const rn = rng(7); // fieltro: granitos claros y oscuros
    for (let i = 0; i < 9000; i++) { g.fillStyle = rn() < 0.5 ? 'rgba(255,255,255,.035)' : 'rgba(0,0,0,.06)'; g.fillRect(x + rn() * w, x + rn() * w, 2, 2); }
    g.lineWidth = 5; g.strokeStyle = 'rgba(240,207,107,.55)'; rrect(g, x + 0.3 * S, x + 0.3 * S, w - 0.6 * S, w - 0.6 * S, 20); g.stroke();
    g.lineWidth = 2; g.strokeStyle = 'rgba(240,207,107,.28)'; rrect(g, x + 0.46 * S, x + 0.46 * S, w - 0.92 * S, w - 0.92 * S, 14); g.stroke();
    // logo
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `900 ${1.05 * S}px ${SERIF}`;
    const lg = g.createLinearGradient(0, 2.1 * S, 0, 3.4 * S); lg.addColorStop(0, '#fff3c2'); lg.addColorStop(0.5, '#f0cf6b'); lg.addColorStop(1, '#b8902c');
    g.shadowColor = 'rgba(0,0,0,.55)'; g.shadowBlur = 14 * KS; g.shadowOffsetY = 6 * KS; g.fillStyle = lg; g.fillText('La Vida', cx, 2.75 * S); g.shadowColor = 'transparent';
    g.fillStyle = 'rgba(240,207,107,.75)'; g.font = `600 ${0.2 * S}px ${SANS}`;
    if ('letterSpacing' in g) g.letterSpacing = '5px';
    g.fillText('PROPIEDADES · NEGOCIOS · SUERTE', cx, 3.65 * S);
    if ('letterSpacing' in g) g.letterSpacing = '0px';
    // lugares de los mazos y mesa de dados
    for (const [bx, name, col] of [[3.9, 'SUERTE', '#7fe0a3'], [8.1, 'IMPREVISTO', '#ffb978']]) {
      g.setLineDash([14, 10]); g.lineWidth = 3; g.strokeStyle = col + '88'; rrect(g, (bx - 0.95) * S, 4.35 * S, 1.9 * S, 2.6 * S, 18); g.stroke(); g.setLineDash([]);
      g.fillStyle = col + 'cc'; g.font = `800 ${0.17 * S}px ${SANS}`; if ('letterSpacing' in g) g.letterSpacing = '4px'; g.fillText(name, bx * S, 7.22 * S); if ('letterSpacing' in g) g.letterSpacing = '0px';
    }
    g.fillStyle = 'rgba(0,0,0,.16)'; g.beginPath(); g.ellipse(cx, 9.0 * S, 3.3 * S, 1.15 * S, 0, 0, 7); g.fill();
    g.lineWidth = 3; g.strokeStyle = 'rgba(240,207,107,.35)'; g.stroke();
  }
  function paintTile(g, sq, s, groups) {
    const [r, c] = POS(sq), side = SIDE(sq);
    const x = AX[c - 1] * S, y = AX[r - 1] * S, w = COLW[c - 1] * S, h = COLW[r - 1] * S;
    const cl = TYPECOL[s.t], gr = g.createLinearGradient(x, y, x + w, y + h); gr.addColorStop(0, cl[0]); gr.addColorStop(1, cl[1]);
    g.fillStyle = gr; g.fillRect(x, y, w, h);
    let cx = x, cy = y, cw = w, ch = h;
    if (s.t === 'prop') {
      const B = BAND * S, bc = groups[s.g].c, bg = g.createLinearGradient(x, y, x + w, y + h);
      bg.addColorStop(0, bc); bg.addColorStop(1, bc);
      g.fillStyle = bg;
      if (side === 'b') { g.fillRect(x, y, w, B); cy += B; ch -= B; } else if (side === 't') { g.fillRect(x, y + h - B, w, B); ch -= B; } else if (side === 'l') { g.fillRect(x + w - B, y, B, h); cw -= B; } else { g.fillRect(x, y, B, h); cx += B; cw -= B; }
    }
    g.fillStyle = 'rgba(255,255,255,.55)'; g.fillRect(x, y, w, 3); g.fillRect(x, y, 3, h);
    g.fillStyle = 'rgba(0,0,0,.22)'; g.fillRect(x, y + h - 3, w, 3); g.fillRect(x + w - 3, y, 3, h);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const mx = cx + cw / 2, corner = side === 'c', ink = '#2a2113';
    const price = s.p ? '$' + fmtN(s.p) : s.amt ? '−$' + fmtN(s.amt) : s.t === 'go' ? '+$200' : '';
    if (s.t === 'jail') { // celda (la dibuja en 3D la reja) y letrero abajo
      g.fillStyle = '#3d444d'; g.fillRect(x + 0.1 * S, y + 0.1 * S, 0.88 * S, 0.88 * S); g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(x + 0.1 * S, y + 0.1 * S, 0.88 * S, 0.1 * S);
      g.font = `${0.36 * S}px ${EMOJI}`; g.fillStyle = '#000'; g.fillText(s.ic, x + 1.24 * S, y + 0.5 * S);
      g.font = `800 ${0.2 * S}px ${SANS}`; g.fillStyle = ink; g.fillText('COMISARÍA', x + 0.75 * S, y + 1.27 * S);
      g.font = `700 ${0.14 * S}px ${SANS}`; g.fillStyle = 'rgba(42,33,19,.75)'; g.fillText('visita · preso', x + 0.75 * S, y + 1.42 * S);
      return;
    }
    if (corner) { // el ícono lo pone el objeto 3D; acá va el nombre abajo
      g.font = `900 ${0.25 * S}px ${SANS}`; g.fillStyle = ink; g.fillText(s.ab, mx, cy + ch * 0.78);
      if (price) { g.font = `800 ${0.2 * S}px ${SANS}`; g.fillStyle = 'rgba(42,33,19,.8)'; g.fillText(price, mx, cy + ch * 0.92); }
      return;
    }
    const isz = Math.min(cw, ch) * 0.38;
    g.font = `${isz}px ${EMOJI}`; g.fillStyle = '#000';
    g.save(); g.shadowColor = 'rgba(0,0,0,.35)'; g.shadowBlur = 5 * KS; g.shadowOffsetY = 3 * KS;
    g.fillText(s.ic, mx, cy + ch * 0.3); g.restore();
    const ab = s.ab, fs = fitText(g, ab, cw * 0.92, Math.min(cw, ch) * 0.17, '800', SANS);
    g.font = `800 ${fs}px ${SANS}`; g.fillStyle = ink; g.fillText(ab, mx, cy + ch * 0.62);
    if (price) { g.font = `700 ${Math.min(fs * 0.9, cw * 0.16)}px ${SANS}`; g.fillStyle = 'rgba(42,33,19,.78)'; g.fillText(price, mx, cy + ch * 0.83); }
  }
  function paintBoard(board, groups) {
    const c = mkCanvas(TEXPX, TEXPX), g = c.getContext('2d');
    g.scale(TEXPX / TEX, TEXPX / TEX); // todo se pinta en coordenadas de 2048²; en `low` el lienzo es de 1024²
    g.fillStyle = '#17100a'; g.fillRect(0, 0, TEX, TEX);
    paintFelt(g);
    for (let sq = 0; sq < 40; sq++) paintTile(g, sq, board[sq], groups);
    return c;
  }
  function paintWood() {
    const sc = R.low ? 0.5 : 1, c = mkCanvas(512 * sc, 128 * sc), g = c.getContext('2d'), rn = rng(3); g.scale(sc, sc);
    const gr = g.createLinearGradient(0, 0, 0, 128); gr.addColorStop(0, '#7a4c28'); gr.addColorStop(0.5, '#5e3820'); gr.addColorStop(1, '#6e4425');
    g.fillStyle = gr; g.fillRect(0, 0, 512, 128);
    for (let i = 0; i < 90; i++) { const y = rn() * 128, a = 0.05 + rn() * 0.12; g.strokeStyle = rn() < 0.5 ? `rgba(30,15,5,${a})` : `rgba(210,150,90,${a * 0.6})`; g.lineWidth = 0.6 + rn() * 1.8; g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(150, y + (rn() - 0.5) * 8, 350, y + (rn() - 0.5) * 8, 512, y + (rn() - 0.5) * 6); g.stroke(); }
    return c;
  }
  function paintBack(deck) { // dorso del mazo
    const sue = deck === 'suerte', [c, g] = mkScaled(512, 768);
    const a = sue ? '#1f7a42' : '#c76a1a', b = sue ? '#17623a' : '#a2540f';
    g.fillStyle = '#fff'; rrect(g, 0, 0, 512, 768, 36); g.fill();
    g.save(); rrect(g, 18, 18, 476, 732, 24); g.clip();
    g.fillStyle = a; g.fillRect(0, 0, 512, 768);
    g.fillStyle = b; for (let i = -800; i < 1400; i += 48) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 24, 0); g.lineTo(i + 24 + 768, 768); g.lineTo(i + 768, 768); g.fill(); }
    g.restore();
    g.fillStyle = 'rgba(0,0,0,.28)'; g.beginPath(); g.arc(256, 384, 150, 0, 7); g.fill(); g.lineWidth = 8; g.strokeStyle = '#fff'; g.stroke();
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `190px ${EMOJI}`; g.fillStyle = '#000'; g.fillText(sue ? '🍀' : '📮', 256, 372);
    g.fillStyle = '#fff'; g.font = `900 52px ${SERIF}`; if ('letterSpacing' in g) g.letterSpacing = '8px'; g.fillText(sue ? 'SUERTE' : 'IMPREVISTO', 256, 600); if ('letterSpacing' in g) g.letterSpacing = '0px';
    return c;
  }
  function paintFront(card) { // frente de la carta que se levanta
    const sue = card.deck === 'suerte', c = R.cardFrontCanvas, g = c.getContext('2d');
    g.clearRect(0, 0, 512, 768);
    g.fillStyle = '#fff'; rrect(g, 0, 0, 512, 768, 36); g.fill();
    g.save(); rrect(g, 14, 14, 484, 740, 26); g.clip();
    const bg = g.createLinearGradient(0, 0, 0, 768); bg.addColorStop(0, '#fffdf4'); bg.addColorStop(1, '#efe5c8'); g.fillStyle = bg; g.fillRect(0, 0, 512, 768);
    g.fillStyle = sue ? '#1f7a42' : '#c76a1a'; g.fillRect(0, 0, 512, 190);
    g.fillStyle = 'rgba(255,255,255,.14)'; g.fillRect(0, 0, 512, 6);
    g.restore();
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#000'; g.font = `96px ${EMOJI}`; g.fillText(sue ? '🍀' : '📮', 256, 80);
    g.fillStyle = '#fff'; g.font = `900 44px ${SERIF}`; if ('letterSpacing' in g) g.letterSpacing = '7px'; g.fillText(sue ? 'SUERTE' : 'IMPREVISTO', 256, 155); if ('letterSpacing' in g) g.letterSpacing = '0px';
    // texto con corte de líneas
    const words = String(card.t).split(/\s+/), maxW = 400;
    let px = 46, lines;
    for (; px >= 26; px -= 2) {
      g.font = `700 ${px}px ${SANS}`; lines = []; let ln = '';
      for (const w of words) { const t = ln ? ln + ' ' + w : w; if (g.measureText(t).width > maxW && ln) { lines.push(ln); ln = w; } else ln = t; }
      lines.push(ln);
      if (lines.length * px * 1.28 <= 470) break;
    }
    g.fillStyle = '#2a2113'; g.font = `700 ${px}px ${SANS}`;
    const lh = px * 1.28, y0 = 190 + (768 - 190 - 40) / 2 - ((lines.length - 1) * lh) / 2;
    lines.forEach((l, i) => g.fillText(l, 256, y0 + i * lh));
    g.strokeStyle = sue ? '#1f7a4255' : '#c76a1a55'; g.lineWidth = 3; g.beginPath(); g.moveTo(120, 712); g.lineTo(392, 712); g.stroke();
    R.cardFront.needsUpdate = true;
  }
  function paintDice() { // 6 caras en un atlas de 4x2
    const [c, g] = mkScaled(1024, 512);
    const pips = { 1: [[2, 2]], 2: [[1, 1], [3, 3]], 3: [[1, 1], [2, 2], [3, 3]], 4: [[1, 1], [1, 3], [3, 1], [3, 3]], 5: [[1, 1], [1, 3], [2, 2], [3, 1], [3, 3]], 6: [[1, 1], [1, 3], [2, 1], [2, 3], [3, 1], [3, 3]] };
    for (let v = 1; v <= 6; v++) {
      const ox = ((v - 1) % 4) * 256, oy = Math.floor((v - 1) / 4) * 256;
      const gr = g.createRadialGradient(ox + 128, oy + 128, 20, ox + 128, oy + 128, 190); gr.addColorStop(0, '#fffdf6'); gr.addColorStop(0.75, '#f1ead8'); gr.addColorStop(1, '#cfc6ad');
      g.fillStyle = gr; g.fillRect(ox, oy, 256, 256);
      for (const [r, cc] of pips[v]) {
        const px = ox + 40 + (cc - 1) * 88 + 0, py = oy + 40 + (r - 1) * 88 + 0, one = v === 1, rad = one ? 36 : 25;
        const pg = g.createRadialGradient(px + 44 - 8, py + 44 - 8, 2, px + 44, py + 44, rad);
        pg.addColorStop(0, one ? '#ff7a7a' : '#555'); pg.addColorStop(1, one ? '#a50e1f' : '#0c0c0c');
        g.fillStyle = pg; g.beginPath(); g.arc(px + 44, py + 44, rad, 0, 7); g.fill();
      }
    }
    return c;
  }
  function paintBadge(n, col, txt) {
    const c = mkCanvas(96, 96), g = c.getContext('2d');
    g.fillStyle = col; g.beginPath(); g.arc(48, 48, 40, 0, 7); g.fill();
    g.lineWidth = 7; g.strokeStyle = '#fff'; g.stroke(); g.lineWidth = 2; g.strokeStyle = 'rgba(0,0,0,.5)'; g.beginPath(); g.arc(48, 48, 44, 0, 7); g.stroke();
    g.fillStyle = txt; g.font = `900 56px ${SANS}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(n), 48, 52);
    return c;
  }
  function paintOutline() { // marco dorado de casillero (halo / selector)
    const c = mkCanvas(128, 192), g = c.getContext('2d');
    g.shadowColor = '#ffd45a'; g.shadowBlur = 14; g.lineWidth = 9; g.strokeStyle = '#ffe28a'; rrect(g, 12, 12, 104, 168, 8); g.stroke();
    g.shadowBlur = 0; g.lineWidth = 3; g.strokeStyle = '#fff6cf'; rrect(g, 12, 12, 104, 168, 8); g.stroke();
    return c;
  }
  function paintHatch() { // hipoteca: rayado oscuro y candado
    const c = mkCanvas(128, 192), g = c.getContext('2d');
    g.fillStyle = 'rgba(20,16,12,.55)'; g.fillRect(0, 0, 128, 192);
    g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 7; for (let i = -192; i < 192; i += 22) { g.beginPath(); g.moveTo(i, 192); g.lineTo(i + 192, 0); g.stroke(); }
    g.font = `56px ${EMOJI}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#000'; g.fillText('🔒', 64, 96);
    return c;
  }
  function paintShadow() { // sombra suave del tablero sobre la mesa
    const c = mkCanvas(256, 256), g = c.getContext('2d'), gr = g.createRadialGradient(128, 128, 60, 128, 128, 128);
    gr.addColorStop(0, 'rgba(0,0,0,.62)'); gr.addColorStop(0.7, 'rgba(0,0,0,.35)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 256, 256); return c;
  }

  // ---------- geometrías ----------
  function quadInto(A, p0, p1, p2, p3, n, uv0, uv1, uv2, uv3) { // 4 vértices en sentido antihorario visto desde la normal
    const b = A.pos.length / 3;
    A.pos.push(...p0, ...p1, ...p2, ...p3); for (let i = 0; i < 4; i++) A.nor.push(...n);
    A.uv.push(...uv0, ...uv1, ...uv2, ...uv3); A.idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  function boardGeometry() {
    const top = { pos: [], nor: [], uv: [], idx: [] }, side = { pos: [], nor: [], uv: [], idx: [] };
    const uvOf = (bx, bz) => [(bx * S) / TEX, 1 - (bz * S) / TEX];
    const slab = (x0, z0, x1, z1, y1, y0) => { // losa: cara superior con textura + 4 laterales lisos
      const X0 = x0 - 6, X1 = x1 - 6, Z0 = z0 - 6, Z1 = z1 - 6;
      quadInto(top, [X0, y1, Z1], [X1, y1, Z1], [X1, y1, Z0], [X0, y1, Z0], [0, 1, 0], uvOf(x0, z1), uvOf(x1, z1), uvOf(x1, z0), uvOf(x0, z0));
      if (y0 === undefined) return;
      const z = [0, 0];
      quadInto(side, [X0, y0, Z1], [X1, y0, Z1], [X1, y1, Z1], [X0, y1, Z1], [0, 0, 1], z, z, z, z);
      quadInto(side, [X1, y0, Z0], [X0, y0, Z0], [X0, y1, Z0], [X1, y1, Z0], [0, 0, -1], z, z, z, z);
      quadInto(side, [X0, y0, Z0], [X0, y0, Z1], [X0, y1, Z1], [X0, y1, Z0], [-1, 0, 0], z, z, z, z);
      quadInto(side, [X1, y0, Z1], [X1, y0, Z0], [X1, y1, Z0], [X1, y1, Z1], [1, 0, 0], z, z, z, z);
    };
    for (let sq = 0; sq < 40; sq++) { const t = tileRect(sq); slab(t.x0 + GAP, t.z0 + GAP, t.x1 - GAP, t.z1 - GAP, YT, 0); }
    slab(1.5, 1.5, 10.5, 10.5, 0.02); // fondo del paño (hundido)
    const geo = new THREE.BufferGeometry(), all = { pos: [...top.pos, ...side.pos], nor: [...top.nor, ...side.nor], uv: [...top.uv, ...side.uv] };
    const off = top.pos.length / 3, idx = [...top.idx, ...side.idx.map((i) => i + off)];
    geo.setAttribute('position', new THREE.Float32BufferAttribute(all.pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(all.nor, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(all.uv, 2));
    geo.setIndex(idx); geo.addGroup(0, top.idx.length, 0); geo.addGroup(top.idx.length, side.idx.length, 1);
    return geo;
  }
  const colored = (geo, color, m) => { // geometría no indexada, sin uv, con color por vértice (para fusionar)
    let g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (m) g.applyMatrix4(m);
    g.deleteAttribute('uv');
    const c = new THREE.Color(color), n = g.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g;
  };
  const M4 = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
  const merge = (parts) => THREE.mergeGeometries(parts, false);

  function bandsGeometry(board, groups) {
    const parts = [];
    board.forEach((s, sq) => {
      if (s.t !== 'prop') return;
      const t = tileRect(sq), side = SIDE(sq), x0 = t.x0 + GAP + 0.02, x1 = t.x1 - GAP - 0.02, z0 = t.z0 + GAP + 0.02, z1 = t.z1 - GAP - 0.02;
      let bx0 = x0, bx1 = x1, bz0 = z0, bz1 = z1;
      if (side === 'b') bz1 = z0 + BAND - 0.04; else if (side === 't') bz0 = z1 - BAND + 0.04; else if (side === 'l') bx0 = x1 - BAND + 0.04; else bx1 = x0 + BAND - 0.04;
      const w = bx1 - bx0, d = bz1 - bz0, geo = new THREE.RoundedBoxGeometry(w, 0.06, d, 1, 0.02);
      parts.push(colored(geo, groups[s.g].c, M4((bx0 + bx1) / 2 - 6, YT + 0.025, (bz0 + bz1) / 2 - 6)));
    });
    return merge(parts);
  }
  function frameWood() { // marco de madera: dos barras largas y dos cortas (sin superposición)
    const sg = SEG(2, 1), long = new THREE.RoundedBoxGeometry(13.6, 0.5, 0.8, sg, 0.1), short = new THREE.RoundedBoxGeometry(12, 0.5, 0.8, sg, 0.1);
    const mk = (g, x, z, ry) => { const c = g.clone(); c.applyMatrix4(M4(x, 0, z, 0, ry, 0)); return c; };
    return merge([mk(long, 0, -6.4, 0), mk(long, 0, 6.4, 0), mk(short, -6.4, 0, Math.PI / 2), mk(short, 6.4, 0, Math.PI / 2)]);
  }
  function inlayGeometry() {
    const parts = [], y = 0.132, gold = '#e8b93a'; // casi al ras del marco: de lado no tapa el pie de los casilleros de abajo
    const bx = (w, d, x, z) => parts.push(colored(new THREE.BoxGeometry(w, 0.02, d), gold, M4(x, y, z)));
    bx(12.14, 0.06, 0, -6.02); bx(12.14, 0.06, 0, 6.02); bx(0.06, 12.14, -6.02, 0); bx(0.06, 12.14, 6.02, 0);
    bx(13.3, 0.04, 0, -6.72); bx(13.3, 0.04, 0, 6.72); bx(0.04, 13.3, -6.72, 0); bx(0.04, 13.3, 6.72, 0);
    return merge(parts);
  }
  function cornerDecor() { // Salida, Comisaría, Feriado y Operativo en 3D
    const parts = [], tc = (sq) => tileCenter(sq);
    // Salida: flecha dorada hacia donde se camina (izquierda) y pila de monedas
    const [gx, gz] = tc(0);
    const sh = new THREE.Shape(); sh.moveTo(-0.5, 0); sh.lineTo(-0.12, 0.3); sh.lineTo(-0.12, 0.12); sh.lineTo(0.5, 0.12); sh.lineTo(0.5, -0.12); sh.lineTo(-0.12, -0.12); sh.lineTo(-0.12, -0.3); sh.closePath();
    const ar = new THREE.ExtrudeGeometry(sh, { depth: 0.07, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 2 });
    parts.push(colored(ar, '#e8a91f', M4(gx - 0.02, YT + 0.02, gz - 0.14, Math.PI / 2, 0, 0, 0.95, 0.95, 1)));
    // Comisaría: celda con rejas
    const [jx, jz] = tc(10); const cx = jx - 0.28, cz = jz - 0.28;
    parts.push(colored(new THREE.BoxGeometry(0.86, 0.03, 0.86), '#4a525c', M4(cx, YT + 0.015, cz)));
    for (let i = 0; i < 6; i++) { const o = -0.4 + i * 0.16; parts.push(colored(new THREE.CylinderGeometry(0.018, 0.018, 0.62, SEG(8, 5)), '#b9c2cc', M4(cx + o, YT + 0.33, cz - 0.4)), colored(new THREE.CylinderGeometry(0.018, 0.018, 0.62, SEG(8, 5)), '#b9c2cc', M4(cx + o, YT + 0.33, cz + 0.4))); if (i > 0 && i < 5) parts.push(colored(new THREE.CylinderGeometry(0.018, 0.018, 0.62, SEG(8, 5)), '#b9c2cc', M4(cx - 0.4, YT + 0.33, cz + o)), colored(new THREE.CylinderGeometry(0.018, 0.018, 0.62, SEG(8, 5)), '#b9c2cc', M4(cx + 0.4, YT + 0.33, cz + o))); }
    parts.push(colored(new THREE.BoxGeometry(0.88, 0.04, 0.04), '#d6dde4', M4(cx, YT + 0.66, cz - 0.4)), colored(new THREE.BoxGeometry(0.88, 0.04, 0.04), '#d6dde4', M4(cx, YT + 0.66, cz + 0.4)), colored(new THREE.BoxGeometry(0.04, 0.04, 0.88), '#d6dde4', M4(cx - 0.4, YT + 0.66, cz)), colored(new THREE.BoxGeometry(0.04, 0.04, 0.88), '#d6dde4', M4(cx + 0.4, YT + 0.66, cz)));
    // Feriado: sombrilla de rayas
    const [fx, fz0] = tc(20), fz = fz0 - 0.2;
    parts.push(colored(new THREE.CylinderGeometry(0.02, 0.02, 0.8, 8), '#e9e2cf', M4(fx + 0.05, YT + 0.4, fz + 0.18)));
    const can = new THREE.ConeGeometry(0.46, 0.2, 10, 1, true).toNonIndexed(); // gajos alternados
    const cp = can.attributes.position, cc = new Float32Array(cp.count * 3), c1 = new THREE.Color('#ff5a5a'), c2 = new THREE.Color('#fff4de');
    for (let i = 0; i < cp.count; i += 3) { const ax = (cp.getX(i) + cp.getX(i + 1) + cp.getX(i + 2)) / 3, az = (cp.getZ(i) + cp.getZ(i + 1) + cp.getZ(i + 2)) / 3, k = Math.floor(((Math.atan2(az, ax) + Math.PI) / (2 * Math.PI)) * 10) % 2 ? c1 : c2; for (let j = 0; j < 3; j++) { cc[(i + j) * 3] = k.r; cc[(i + j) * 3 + 1] = k.g; cc[(i + j) * 3 + 2] = k.b; } }
    can.applyMatrix4(M4(fx + 0.05, YT + 0.76, fz + 0.18)); can.deleteAttribute('uv'); can.setAttribute('color', new THREE.BufferAttribute(cc, 3)); parts.push(can);
    parts.push(colored(new THREE.SphereGeometry(0.035, 8, 6), '#ffd45a', M4(fx + 0.05, YT + 0.88, fz + 0.18)));
    parts.push(colored(new THREE.CylinderGeometry(0.2, 0.22, 0.05, SEG(20, 12)), '#5ec6e8', M4(fx - 0.3, YT + 0.025, fz - 0.28))); // pileta/pelota
    // Operativo: baliza de patrullero
    const [ox, oz0] = tc(30), oz = oz0 - 0.3;
    parts.push(colored(new THREE.CylinderGeometry(0.3, 0.34, 0.1, SEG(20, 12)), '#1d2228', M4(ox, YT + 0.05, oz + 0.24)));
    parts.push(colored(new THREE.SphereGeometry(0.27, SEG(18, 10), SEG(10, 6), 0, Math.PI, 0, Math.PI / 2), '#e63946', M4(ox, YT + 0.1, oz + 0.24, 0, Math.PI / 2, 0)));
    parts.push(colored(new THREE.SphereGeometry(0.27, SEG(18, 10), SEG(10, 6), 0, Math.PI, 0, Math.PI / 2), '#2d7dd2', M4(ox, YT + 0.1, oz + 0.24, 0, -Math.PI / 2, 0)));
    return merge(parts);
  }
  function houseGeometry() {
    const p = [colored(new THREE.BoxGeometry(0.22, 0.16, 0.2), '#4fc97f', M4(0, 0.08, 0)), colored(new THREE.ConeGeometry(0.19, 0.13, 4), '#1e8a4c', M4(0, 0.225, 0, 0, Math.PI / 4, 0)), colored(new THREE.BoxGeometry(0.05, 0.08, 0.02), '#2a2113', M4(0, 0.05, 0.101))];
    return merge(p);
  }
  function hotelGeometry() {
    const B = (w, h, d, c, x, y, z) => colored(new THREE.BoxGeometry(w, h, d), c, M4(x, y, z));
    const p = [B(0.62, 0.2, 0.2, '#e0434b', 0, 0.1, 0), B(0.24, 0.34, 0.2, '#c92f3a', 0, 0.17, 0), B(0.3, 0.04, 0.26, '#7a1620', 0, 0.36, 0), B(0.66, 0.03, 0.24, '#7a1620', 0, 0.215, 0),
      B(0.07, 0.09, 0.02, '#ffe9a3', 0, 0.2, 0.101), B(0.07, 0.09, 0.02, '#ffe9a3', 0, 0.29, 0.101), B(0.07, 0.07, 0.02, '#ffe9a3', -0.21, 0.11, 0.101), B(0.07, 0.07, 0.02, '#ffe9a3', 0.21, 0.11, 0.101)];
    return merge(p);
  }
  function pawnGeometry(shape) {
    const lathe = (pts) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), SEG(28, 14));
    const parts = [];
    if (shape === 0) { // clásico: base, cuello y cabeza
      parts.push(lathe([[0, 0], [0.27, 0], [0.28, 0.05], [0.22, 0.1], [0.14, 0.26], [0.09, 0.42], [0.14, 0.47], [0.1, 0.5], [0, 0.5]]));
      parts.push(new THREE.SphereGeometry(0.17, SEG(20, 12), SEG(14, 8)).translate(0, 0.66, 0));
    } else if (shape === 1) parts.push(lathe([[0, 0], [0.28, 0], [0.29, 0.05], [0.24, 0.08], [0.1, 0.62], [0.04, 0.9], [0, 0.94]])); // cono
    else if (shape === 2) parts.push(lathe([[0, 0], [0.27, 0], [0.27, 0.05], [0.2, 0.08], [0.2, 0.6], [0.24, 0.66], [0.24, 0.72], [0.17, 0.78], [0.08, 0.8], [0, 0.8]])); // torre
    else { // diamante
      parts.push(lathe([[0, 0], [0.27, 0], [0.28, 0.05], [0.2, 0.09], [0, 0.09]]));
      parts.push(new THREE.OctahedronGeometry(0.3, 0).scale(1, 1.55, 1).translate(0, 0.58, 0));
    }
    return parts.length > 1 ? merge(parts.map((g) => { const n = g.index ? g.toNonIndexed() : g; n.deleteAttribute('uv'); return n; })) : parts[0];
  }
  function diceGeometry(size) { // cubo redondeado con UV al atlas (un solo material)
    const g = new THREE.RoundedBoxGeometry(size, size, size, SEG(4, 2), size * 0.13), p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
    const FACE = [[3, 'z', 'y'], [4, 'z', 'y'], [1, 'x', 'z'], [6, 'x', 'z'], [2, 'x', 'y'], [5, 'x', 'y']]; // +x -x +y -y +z -z
    for (let i = 0; i < p.count; i++) {
      const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
      let f; if (ax >= ay && ax >= az) f = n.getX(i) > 0 ? 0 : 1; else if (ay >= az) f = n.getY(i) > 0 ? 2 : 3; else f = n.getZ(i) > 0 ? 4 : 5;
      const [v, a, b] = FACE[f], pa = p['get' + a.toUpperCase()](i) / size + 0.5, pb = p['get' + b.toUpperCase()](i) / size + 0.5;
      const cu = clamp(pa, 0.04, 0.96), cv = clamp(pb, 0.04, 0.96), col = (v - 1) % 4, row = Math.floor((v - 1) / 4);
      uv.setXY(i, (col + cu) / 4, 1 - (row + 1 - cv) / 2);
    }
    uv.needsUpdate = true; return g;
  }
  const FACE_NORMAL = { 3: [1, 0, 0], 4: [-1, 0, 0], 1: [0, 1, 0], 6: [0, -1, 0], 2: [0, 0, 1], 5: [0, 0, -1] };

  // ---------- cámara ----------
  function fitDist(elev, aspect) {
    const cam = R.fitCam, pts = [];
    for (const x of [-6.85, 6.85]) for (const z of [-6.85, 6.85]) for (const y of [-0.3, 0.4]) pts.push(new THREE.Vector3(x, y, z));
    cam.aspect = aspect; cam.fov = R.camera.fov; cam.updateProjectionMatrix();
    let lo = 8, hi = 90;
    for (let i = 0; i < 30; i++) {
      const mid = (lo + hi) / 2; cam.position.set(0, Math.sin(elev) * mid, Math.cos(elev) * mid); cam.lookAt(0, 0, 0); cam.updateMatrixWorld(true);
      let m = 0; for (const p of pts) { const q = p.clone().project(cam); m = Math.max(m, Math.abs(q.x), Math.abs(q.y)); }
      if (m > 0.99) lo = mid; else hi = mid;
    }
    return hi;
  }
  const VIEW_ELEV = 1.1, FOLLOW_ELEV = 0.86; // radianes sobre el plano (63° y 49°)
  function camGoal() {
    const c = R.cam, m = R.mode;
    if (m === 'follow' || m === 'deed') {
      const pw = R.pawns[R.follow];
      const px = pw ? pw.g.position.x : 0, pz = pw ? pw.g.position.z : 0;
      c.g.tx = clamp(px, -5.2, 5.2); c.g.tz = clamp(pz, -5.2, 5.2); c.g.ty = 0.2; c.g.dist = R.fit / (m === 'deed' ? 1.65 : 1.7); c.g.elev = FOLLOW_ELEV; c.g.vs = m === 'deed' ? 0.17 : 0;
    } else { c.g.tx = 0; c.g.ty = 0; c.g.tz = 0.1; c.g.dist = R.fit; c.g.elev = VIEW_ELEV; c.g.vs = 0; }
  }
  function camUpdate(dt) {
    const c = R.cam; camGoal();
    const k = R.reduced ? 1 : 1 - Math.exp(-dt * 5.5); let moving = false;
    for (const key of ['tx', 'ty', 'tz', 'dist', 'elev', 'vs']) {
      const d = c.g[key] - c[key];
      const eps = key === 'elev' || key === 'vs' ? 0.0008 : 0.004;
      if (Math.abs(d) > eps) { c[key] += d * k; moving = true; } else c[key] = c.g[key];
    }
    applyCam(); return moving || (R.pawnMoving && (R.mode === 'follow' || R.mode === 'deed'));
  }
  function applyCam() {
    const c = R.cam, cam = R.camera;
    cam.position.set(c.tx, c.ty + Math.sin(c.elev) * c.dist, c.tz + Math.cos(c.elev) * c.dist); cam.lookAt(c.tx, c.ty, c.tz);
    const W = R.w, H = R.h;
    if (c.vs) cam.setViewOffset(W, H, 0, c.vs * H, W, H); else if (cam.view && cam.view.enabled) cam.clearViewOffset();
    cam.updateMatrixWorld(true);
  }

  // ---------- armado de la escena ----------
  function init(o) {
    dispose();
    QLIE = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, -1, 0)));
    const host = o.host, canvas = document.createElement('canvas'), low = gfxLow(); canvas.className = 'vdgl';
    TEXPX = low ? TEX / 2 : TEX; KS = TEXPX / TEX;
    host.insertBefore(canvas, host.firstChild);
    let renderer;
    // low: pixelRatio 1 (4× menos píxeles) y antialias por hardware (barato a esa resolución); high: pixelRatio ≤ 2 y antialias solo si la pantalla es de baja densidad
    try { renderer = new THREE.WebGLRenderer({ canvas, antialias: low || (window.devicePixelRatio || 1) < 1.75, alpha: true, powerPreference: 'high-performance' }); } catch (e) { canvas.remove(); return false; }
    renderer.setPixelRatio(low ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x000000, 0); renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = !low; renderer.shadowMap.type = THREE.PCFShadowMap;
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(32, 1, 0.5, 120);
    R = {
      low, host, canvas, renderer, scene, camera, fitCam: new THREE.PerspectiveCamera(32, 1, 0.5, 120), o, board: o.board, groups: o.groups, anims: [], raf: 0, last: 0, w: 1, h: 1, mode: 'view', follow: 0, fit: 28,
      cam: { tx: 0, ty: 0, tz: 0.1, dist: 28, elev: VIEW_ELEV, vs: 0, g: {} }, pawns: [], pl: [], st: null, aniso: low ? 1 : Math.min(4, renderer.capabilities.getMaxAnisotropy()), disposables: [],
      stat: { frames: 0, ms: 0, max: 0 }, chain: false, lastTick: 0, ft: [], reduced: !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches), pawnMoving: false, dice: [], diceVals: [1, 1], tokens: {},
    };
    const track = (x) => { R.disposables.push(x); return x; };
    try {
      // luces y reflejos
      const pm = new THREE.PMREMGenerator(renderer); const envScene = new THREE.RoomEnvironment(), env = pm.fromScene(envScene, 0.04, 0.1, 100, { size: low ? 64 : 256 }); if (envScene.dispose) envScene.dispose(); track(env.texture); pm.dispose();
      scene.environment = env.texture; scene.environmentIntensity = 0.42;
      scene.add(new THREE.HemisphereLight(0xfff4dc, 0x3a2a1a, 0.62));
      const sun = new THREE.DirectionalLight(0xfff0d6, 2.1); sun.position.set(-5, 12, 8); sun.castShadow = !low; if (!low) sun.shadow.mapSize.set(1024, 1024);
      Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 2, far: 32 }); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.02; sun.shadow.radius = 2.5;
      scene.add(sun); scene.add(sun.target);
      // mesa: sombra del tablero
      const sh = new THREE.Mesh(new THREE.PlaneGeometry(19, 19), new THREE.MeshBasicMaterial({ map: track(tex(paintShadow())), transparent: true, depthWrite: false }));
      sh.rotation.x = -Math.PI / 2; sh.position.set(0.2, -0.32, 0.9); track(sh.geometry); track(sh.material); scene.add(sh);
      // tablero
      const boardTex = track(tex(paintBoard(o.board, o.groups))); boardTex.anisotropy = R.aniso; R.boardTex = boardTex;
      const bgeo = track(boardGeometry()), bmesh = new THREE.Mesh(bgeo, [new THREE.MeshStandardMaterial({ map: boardTex, roughness: 0.6, metalness: 0, envMapIntensity: 0.55 }), new THREE.MeshStandardMaterial({ color: 0xd9cba2, roughness: 0.6 })]);
      bmesh.receiveShadow = true; bmesh.castShadow = true; scene.add(bmesh); track(bmesh.material[0]); track(bmesh.material[1]);
      const base = new THREE.Mesh(track(new THREE.BoxGeometry(12.1, 0.5, 12.1)), track(new THREE.MeshStandardMaterial({ color: 0x1c130a, roughness: 0.9 }))); base.position.y = -0.26; base.receiveShadow = true; scene.add(base);
      const bands = new THREE.Mesh(track(bandsGeometry(o.board, o.groups)), track(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.12, envMapIntensity: 0.9 }))); bands.castShadow = bands.receiveShadow = true; scene.add(bands);
      const woodT = track(tex(paintWood(), { repeat: true })); woodT.repeat.set(1, 1);
      const frame = new THREE.Mesh(track(frameWood()), track(new THREE.MeshStandardMaterial({ map: woodT, roughness: 0.42, metalness: 0.05, envMapIntensity: 0.8 }))); frame.position.y = -0.13; frame.castShadow = frame.receiveShadow = true; scene.add(frame);
      const inlay = new THREE.Mesh(track(inlayGeometry()), track(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.28, metalness: 0.9, envMapIntensity: 1.4 }))); scene.add(inlay);
      const decor = new THREE.Mesh(track(cornerDecor()), track(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.36, metalness: 0.35, envMapIntensity: 1.0, side: THREE.DoubleSide }))); decor.castShadow = decor.receiveShadow = true; scene.add(decor);
      buildInstances(track);
      buildPawns(o, track);
      buildDice(track);
      buildCards(track);
      buildCoins(track);
    } catch (e) { console.error('vida3d:', e); dispose(); return false; }
    // eventos
    R.ro = new ResizeObserver(() => resize()); R.ro.observe(host);
    R.onVis = () => { if (!document.hidden) want(); }; document.addEventListener('visibilitychange', R.onVis);
    let down = null;
    canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
    canvas.addEventListener('pointerup', (e) => { if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 10 && performance.now() - down.t < 600) { const sq = pick(e.clientX, e.clientY); if (sq >= 0 && o.onTap) o.onTap(sq); } down = null; });
    canvas.addEventListener('pointercancel', () => { down = null; });
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); if (R && R.canvas === canvas && o.onLost) o.onLost(); }); // un tablero ya desechado (dispose → forceContextLoss) no tumba al nuevo
    resize(true);
    return true;
  }
  const MAXH = 22 * 4;
  function buildInstances(track) {
    const ownables = [], idx = {};
    R.board.forEach((s, sq) => { if (OWNABLE(s.t)) { idx[sq] = ownables.length; ownables.push(sq); } });
    R.own = { list: ownables, idx }; R.propList = ownables.filter((q) => R.board[q].t === 'prop');
    const n = ownables.length, dummy = new THREE.Object3D();
    R.dummy = dummy;
    // dueño: tira de color en el borde exterior
    const strip = new THREE.InstancedMesh(track(new THREE.BoxGeometry(1, 1, 1)), track(new THREE.MeshStandardMaterial({ roughness: 0.3, metalness: 0.25, envMapIntensity: 1 })), n);
    strip.castShadow = true; strip.frustumCulled = false; R.strip = strip;
    R.tileFrame = ownables.map((sq) => { // [cx, cz, largo, rot90, posición de la franja de barrio y del borde]
      const t = tileRect(sq), side = SIDE(sq), cx = (t.x0 + t.x1) / 2 - 6, cz = (t.z0 + t.z1) / 2 - 6, w = t.x1 - t.x0, d = t.z1 - t.z0;
      let sx = cx, sz = cz, len = w - 0.16, rot = false, bx = cx, bz = cz;
      if (side === 'b') { sz = t.z1 - 6 - 0.09; bz = t.z0 - 6 + BAND / 2 + GAP; } else if (side === 't') { sz = t.z0 - 6 + 0.09; bz = t.z1 - 6 - BAND / 2 - GAP; } else if (side === 'l') { sx = t.x0 - 6 + 0.09; len = d - 0.16; rot = true; bx = t.x1 - 6 - BAND / 2 - GAP; } else { sx = t.x1 - 6 - 0.09; len = d - 0.16; rot = true; bx = t.x0 - 6 + BAND / 2 + GAP; }
      return { cx, cz, w, d, sx, sz, len, rot, bx, bz, side };
    });
    R.stripS = new Float32Array(n); // escala actual de cada tira
    for (let i = 0; i < n; i++) { setStrip(i, 0); strip.setColorAt(i, new THREE.Color(0xffffff)); }
    R.scene.add(strip);
    // casas y hoteles
    const houses = new THREE.InstancedMesh(track(houseGeometry()), track(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.1, envMapIntensity: 0.9 })), MAXH);
    const hotels = new THREE.InstancedMesh(track(hotelGeometry()), track(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.1, envMapIntensity: 0.9 })), 22);
    for (const m of [houses, hotels]) { m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; R.scene.add(m); }
    R.houses = houses; R.hotels = hotels; R.hs = new Float32Array(MAXH); R.hh = new Float32Array(22);
    houses.count = 0; hotels.count = 0;
    for (let i = 0; i < MAXH; i++) setHouse(i, 0); for (let i = 0; i < 22; i++) setHotel(i, 0);
    houses.count = MAXH; hotels.count = 22;
    // hipoteca y halos (planos con textura, un InstancedMesh cada uno)
    const plane = track(new THREE.PlaneGeometry(1, 1)); plane.rotateX(-Math.PI / 2);
    const mort = new THREE.InstancedMesh(plane, track(new THREE.MeshBasicMaterial({ map: track(tex(paintHatch())), transparent: true, depthWrite: false })), n);
    const halo = new THREE.InstancedMesh(plane, track(new THREE.MeshBasicMaterial({ map: track(tex(paintOutline())), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xffd45a })), n);
    for (const m of [mort, halo]) { m.frustumCulled = false; m.renderOrder = 2; R.scene.add(m); }
    R.mort = mort; R.halo = halo; R.mortS = new Float32Array(n); R.haloS = new Float32Array(n);
    for (let i = 0; i < n; i++) { setFlat(mort, i, 0.16, 0); setFlat(halo, i, 0.17, 0); }
    const sel = new THREE.Mesh(plane, track(new THREE.MeshBasicMaterial({ map: R.halo.material.map, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xffffff })));
    sel.visible = false; sel.renderOrder = 3; R.sel = sel; R.scene.add(sel);
  }
  function setStrip(i, s) {
    const f = R.tileFrame[i], d = R.dummy; R.stripS[i] = s;
    d.position.set(f.sx, YT + 0.035, f.sz); d.rotation.set(0, f.rot ? Math.PI / 2 : 0, 0); d.scale.set(Math.max(1e-4, f.len * s), Math.max(1e-4, 0.07 * s), Math.max(1e-4, 0.1 * s)); d.updateMatrix();
    R.strip.setMatrixAt(i, d.matrix); R.strip.instanceMatrix.needsUpdate = true;
  }
  function setFlat(mesh, i, y, s) { // plano del tamaño del casillero, apoyado sobre la losa
    const f = R.tileFrame[i], d = R.dummy;
    d.position.set(f.cx, YT + y, f.cz); d.rotation.set(0, f.rot ? Math.PI / 2 : 0, 0);
    d.scale.set(Math.max(1e-4, ((f.rot ? f.d : f.w) - 0.05) * s), 1, Math.max(1e-4, ((f.rot ? f.w : f.d) - 0.05) * s)); d.updateMatrix(); mesh.setMatrixAt(i, d.matrix); mesh.instanceMatrix.needsUpdate = true;
  }
  const HOUSE_OFF = [-0.345, -0.115, 0.115, 0.345];
  function setHouse(id, s, y = 0) {
    const sq = R.propList[Math.floor(id / 4)], d = R.dummy; R.hs[id] = s;
    const f = R.tileFrame[R.own.idx[sq]], o = HOUSE_OFF[id % 4];
    d.position.set(f.rot ? f.bx : f.cx + o, YT + 0.055 + y, f.rot ? f.cz + o : f.bz); d.rotation.set(0, 0, 0); d.scale.setScalar(Math.max(1e-4, s)); d.updateMatrix();
    R.houses.setMatrixAt(id, d.matrix); R.houses.instanceMatrix.needsUpdate = true;
  }
  function setHotel(id, s, y = 0) {
    const sq = R.propList[id], d = R.dummy; R.hh[id] = s;
    const f = R.tileFrame[R.own.idx[sq]];
    d.position.set(f.bx, YT + 0.055 + y, f.bz); d.rotation.set(0, f.rot ? Math.PI / 2 : 0, 0); d.scale.setScalar(Math.max(1e-4, s)); d.updateMatrix();
    R.hotels.setMatrixAt(id, d.matrix); R.hotels.instanceMatrix.needsUpdate = true;
  }
  function buildPawns(o, track) {
    R.pawnGeos = [0, 1, 2, 3].map((s) => track(pawnGeometry(s)));
    R.ring = new THREE.Mesh(track(new THREE.RingGeometry(0.36, 0.46, SEG(40, 24)).rotateX(-Math.PI / 2)), track(new THREE.MeshBasicMaterial({ color: 0xffb300, transparent: true, opacity: 0.95, depthWrite: false })));
    R.ring.visible = false; R.ring.renderOrder = 4; R.scene.add(R.ring);
    R.cols = o.cols; R.badgeTex = o.cols.map((c, k) => track(tex(paintBadge(k + 1, c.c, c.t))));
  }
  function makePawn(k) {
    const c = R.cols[R.pl[k].col], g = new THREE.Group(), body = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: c.c, roughness: 0.3, metalness: 0.15, envMapIntensity: 1.25 }); R.disposables.push(mat);
    const m = new THREE.Mesh(R.pawnGeos[R.pl[k].col % 4], mat); m.castShadow = true; m.receiveShadow = true; body.add(m);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: R.badgeTex[R.pl[k].col], depthTest: false, depthWrite: false, transparent: true })); R.disposables.push(sp.material);
    sp.scale.set(0.5, 0.5, 1); sp.position.y = 1.18; sp.renderOrder = 10; g.add(body, sp);
    R.scene.add(g);
    return { g, body, sp, m, x: 0, z: 0, s: 1, bx: 0, by: 1.25, bs: 0.5, tok: 0, sq: -1, vis: 1 };
  }
  function buildDice(track) {
    const geo = track(diceGeometry(1.0)), map = track(tex(paintDice())), mat = track(new THREE.MeshStandardMaterial({ map, roughness: 0.28, metalness: 0.02, envMapIntensity: 0.85 }));
    R.diceSize = 1.0; R.dice = [0, 1].map((k) => { const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.receiveShadow = true; R.scene.add(m); return { m, rest: new THREE.Vector3(-1.15 + k * 2.3, 0.02 + 0.5, 3.0 + (k ? 0.18 : -0.1)), q: new THREE.Quaternion() }; });
    setDice([1, 1], 0);
  }
  function buildCards(track) {
    const pw = 1.6, ph = 2.3, decks = {};
    R.cardGeo = track(new THREE.PlaneGeometry(pw, ph));
    R.deckPos = { suerte: new THREE.Vector3(3.9 - 6, 0.02, 5.65 - 6 + 0.0), imprevisto: new THREE.Vector3(8.1 - 6, 0.02, 5.65 - 6) };
    for (const deck of ['suerte', 'imprevisto']) {
      const backT = track(tex(paintBack(deck))), side = track(new THREE.MeshStandardMaterial({ color: 0xf4ecd4, roughness: 0.7 }));
      const g = new THREE.Group(), stackH = 0.2, stack = new THREE.Mesh(track(new THREE.BoxGeometry(pw, stackH, ph)), side); stack.position.y = stackH / 2; stack.castShadow = stack.receiveShadow = true;
      const top = new THREE.Mesh(R.cardGeo, track(new THREE.MeshStandardMaterial({ map: backT, roughness: 0.5, transparent: true, alphaTest: 0.5 }))); top.rotation.x = -Math.PI / 2; top.position.y = stackH + 0.003; top.receiveShadow = true;
      g.add(stack, top); g.position.copy(R.deckPos[deck]); g.rotation.y = deck === 'suerte' ? 0.09 : -0.09; R.scene.add(g); decks[deck] = { g, backT, top: stackH };
    }
    R.decks = decks;
    R.cardFrontCanvas = mkScaled(512, 768)[0]; R.cardFront = track(tex(R.cardFrontCanvas));
    const card = new THREE.Group(), front = new THREE.Mesh(R.cardGeo, track(new THREE.MeshStandardMaterial({ map: R.cardFront, roughness: 0.45, transparent: true, alphaTest: 0.5, envMapIntensity: 0.4 })));
    const backM = track(new THREE.MeshStandardMaterial({ map: decks.suerte.backT, roughness: 0.45, transparent: true, alphaTest: 0.5 }));
    const back = new THREE.Mesh(R.cardGeo, backM); back.rotation.y = Math.PI; front.position.z = 0.012; back.position.z = -0.012;
    const edge = new THREE.Mesh(track(new THREE.BoxGeometry(pw - 0.04, ph - 0.04, 0.02)), track(new THREE.MeshStandardMaterial({ color: 0xf4ecd4, roughness: 0.7 })));
    card.add(front, back, edge); front.castShadow = true; edge.castShadow = true; card.visible = false; R.scene.add(card);
    R.card = { g: card, back: backM, deck: null, tok: 0 };
  }
  function buildCoins(track) {
    const geo = track(new THREE.CylinderGeometry(0.17, 0.17, 0.04, SEG(22, 12))), mat = track(new THREE.MeshStandardMaterial({ color: 0xf0c13a, roughness: 0.25, metalness: 0.95, envMapIntensity: 1.6 }));
    R.coins = new THREE.InstancedMesh(geo, mat, 16); R.coins.castShadow = true; R.coins.frustumCulled = false; R.coinFree = [];
    const d = R.dummy; for (let i = 0; i < 16; i++) { d.position.set(0, -9, 0); d.scale.setScalar(1e-4); d.updateMatrix(); R.coins.setMatrixAt(i, d.matrix); R.coinFree.push(i); }
    R.scene.add(R.coins);
  }

  // ---------- bucle (a demanda) ----------
  function want() { if (R && !R.raf && !document.hidden) { R.last = performance.now(); R.raf = requestAnimationFrame(tick); } }
  // Tiempo de frame real para el selector de gráficos: solo entre frames CONSECUTIVOS de una animación (no cuenta el reposo ni la pestaña oculta)
  // y se informa el promedio de los últimos 6. En `low` ya no hace falta medir (y el tope de 30 fps taparía la medición).
  function gfxReport(now) {
    if (R.low) return;
    const g = typeof Gfx !== 'undefined' ? Gfx : null;
    if (R.chain && R.lastTick) { const d = now - R.lastTick; if (d < 400) { R.ft.push(d); if (R.ft.length > 6) R.ft.shift(); if (R.ft.length === 6 && g && g.report) g.report(R.ft.reduce((a, b) => a + b, 0) / 6); } else R.ft.length = 0; }
    else R.ft.length = 0;
    R.lastTick = now;
  }
  function tick() {
    if (!R) return; R.raf = 0; const now = performance.now();
    if (document.hidden) { R.chain = false; return; }
    if (R.low && R.chain && now - R.last < 28) { R.raf = requestAnimationFrame(tick); return; } // low: tope ~30 fps (menos calor y batería)
    gfxReport(now);
    const dt = Math.min(0.1, Math.max(0.001, (now - R.last) / 1000)); R.last = now;
    for (let i = R.anims.length - 1; i >= 0; i--) {
      const a = R.anims[i]; if (!a) continue;
      const u = (now - a.t0) / a.dur; if (u < 0) continue;
      if (u >= 1) { R.anims.splice(i, 1); a.f(1, now); if (a.end) a.end(); } else a.f(u, now);
    }
    R.anims = R.anims.filter(Boolean);
    const camMoving = camUpdate(dt);
    if (R.onFrameHero) R.onFrameHero();
    if (R.ring.visible && R.pawns[R.turn]) R.ring.position.set(R.pawns[R.turn].g.position.x, YT + 0.02, R.pawns[R.turn].g.position.z);
    const t0 = performance.now(); R.renderer.render(R.scene, R.camera); const ms = performance.now() - t0;
    R.stat.frames++; R.stat.ms += ms; R.stat.max = Math.max(R.stat.max, ms);
    R.chain = !!(R.anims.length || camMoving);
    if (R.chain) R.raf = requestAnimationFrame(tick);
  }
  const anim = (dur, f, end) => { if (!R) return null; const a = { t0: performance.now(), dur: Math.max(1, dur), f, end }; R.anims.push(a); want(); return a; };
  const after = (ms, fn) => anim(ms, () => {}, fn);
  function resize(force) {
    if (!R) return;
    const w = Math.max(1, R.host.clientWidth), h = Math.max(1, R.host.clientHeight);
    if (!force && w === R.w && h === R.h) return;
    R.w = w; R.h = h; R.renderer.setSize(w, h, false); R.camera.aspect = w / h; R.camera.updateProjectionMatrix();
    R.fit = fitDist(VIEW_ELEV, w / h); camGoal();
    if (R.first === undefined) { R.first = 1; Object.assign(R.cam, { tx: R.cam.g.tx, ty: R.cam.g.ty, tz: R.cam.g.tz, dist: R.cam.g.dist, elev: R.cam.g.elev, vs: R.cam.g.vs }); }
    else if (R.mode === 'view') R.cam.dist = R.fit;
    applyCam(); want();
  }
  function dispose() {
    if (!R) return;
    const r = R; R = null;
    cancelAnimationFrame(r.raf); if (r.ro) r.ro.disconnect(); if (r.onVis) document.removeEventListener('visibilitychange', r.onVis);
    r.scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { if (m.map) m.map.dispose(); m.dispose(); }); });
    r.disposables.forEach((x) => { try { x.dispose && x.dispose(); } catch (e) { /* ya liberado */ } });
    r.renderer.dispose(); try { r.renderer.forceContextLoss(); } catch (e) { /* sin contexto */ }
    if (r.canvas.parentNode) r.canvas.remove();
  }
  const render = () => want();

  // ---------- picking y proyección ----------
  function pick(cx, cy) {
    if (!R) return -1;
    const b = R.canvas.getBoundingClientRect(), v = new THREE.Vector2(((cx - b.left) / b.width) * 2 - 1, -((cy - b.top) / b.height) * 2 + 1);
    const ray = new THREE.Raycaster(); ray.setFromCamera(v, R.camera);
    const hit = new THREE.Vector3(); if (!ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -YT), hit)) return -1;
    const bx = hit.x + 6, bz = hit.z + 6;
    for (let sq = 0; sq < 40; sq++) { const t = tileRect(sq); if (bx >= t.x0 && bx <= t.x1 && bz >= t.z0 && bz <= t.z1) return sq; }
    return -1;
  }
  function screenOf(world) { // coordenadas en px dentro del contenedor
    const p = world.clone().project(R.camera); return [(p.x * 0.5 + 0.5) * R.w, (-p.y * 0.5 + 0.5) * R.h];
  }
  function pawnScreen(k, dy = 0.9) { if (!R || !R.pawns[k]) return null; const g = R.pawns[k].g.position; return screenOf(new THREE.Vector3(g.x, g.y + dy, g.z)); }

  // ---------- estado del tablero: dueños, casas, hipotecas ----------
  function groupsComplete(own) {
    const res = {}; for (const gk of Object.keys(R.groups)) { const sqs = R.board.map((s, q) => (s.g === gk ? q : -1)).filter((q) => q >= 0); res[gk] = sqs.every((q) => own[q] >= 0 && own[q] === own[sqs[0]]); }
    return res;
  }
  function syncBoard(d, colorOf, instant) {
    if (!R) return;
    const prev = R.st, inst = instant || !prev || R.reduced, ownIdx = R.own.idx, propList = R.propList;
    const comp = groupsComplete(d.own);
    R.own.list.forEach((sq, i) => {
      const o = d.own[sq], po = prev ? prev.own[sq] : -1, l = d.lvl[sq], pl = prev ? prev.lvl[sq] : 0, m = d.mort[sq], pm = prev ? prev.mort[sq] : false;
      if (o !== po || !prev) {
        if (o >= 0) { R.strip.setColorAt(i, new THREE.Color(colorOf(o))); R.strip.instanceColor.needsUpdate = true; }
        const from = R.stripS[i], to = o >= 0 ? 1 : 0;
        if (inst) setStrip(i, to); else tween(380, (u) => setStrip(i, lerp(from, to, to ? backOut(u) : easeOut(u))));
      }
      if (R.board[sq].t === 'prop') {
        const pi = propList.indexOf(sq);
        if (l !== pl || !prev) for (let h = 0; h < 4; h++) {
          const id = pi * 4 + h, tg = l >= 1 && l < 5 && h < l ? 1 : 0, from = R.hs[id];
          if (inst || from === tg) setHouse(id, tg); else tween(tg ? 520 : 240, (u) => { const s = tg ? backOut(u) : 1 - easeOut(u); setHouse(id, tg ? s : from * s, tg ? (1 - Math.min(1, u * 1.4)) * 0.5 : 0); }, null, h * 90);
        }
        if (l !== pl || !prev) {
          const tg = l >= 5 ? 1 : 0, from = R.hh[pi];
          if (inst || from === tg) setHotel(pi, tg); else tween(tg ? 650 : 240, (u) => { const s = tg ? backOut(u) : 1 - easeOut(u); setHotel(pi, tg ? s : from * s, tg ? (1 - Math.min(1, u * 1.3)) * 0.8 : 0); }, null, tg ? 150 : 0);
        }
      }
      if (m !== pm || !prev) { const from = R.mortS[i], to = m ? 1 : 0; R.mortS[i] = to; if (inst) setFlat(R.mort, i, 0.16, to); else tween(320, (u) => setFlat(R.mort, i, 0.16, lerp(from, to, easeOut(u)))); }
      const g = R.board[sq].g, hs = g && comp[g] && !m ? 1 : 0, hp = R.haloS[i];
      if (hs !== hp || !prev) { R.haloS[i] = hs; const wasComp = prev && prev.comp && prev.comp[g]; if (inst || !hs) setFlat(R.halo, i, 0.17, hs); else if (!wasComp) tween(900, (u) => setFlat(R.halo, i, 0.17, u < 0.5 ? lerp(0, 1.18, easeOut(u * 2)) : lerp(1.18, 1, easeOut((u - 0.5) * 2)))); else setFlat(R.halo, i, 0.17, 1); }
    });
    R.st = { own: d.own.slice(), lvl: d.lvl.slice(), mort: d.mort.slice(), comp }; void ownIdx; want();
  }
  function tween(dur, f, end, delay = 0) { // animación con retardo opcional
    const run = () => anim(dur, f, end); if (delay) after(delay, run); else run();
  }

  // ---------- peones ----------
  // Peones en reposo: posición (x, z), escala y la insignia numerada [bx, by, bs] (desplazamiento horizontal, altura y tamaño del sprite).
  // Con varios en el mismo casillero se acomodan en 1 o 2 filas y las insignias se reparten en una "rejilla" aparte, más separada que los peones,
  // con la fila de atrás más alta: con 8 peones ninguna insignia pisa a otra (se verifica por código en el QA).
  const PAWN_DZ = -0.18; // el peón se para en la mitad de atrás del casillero: de frente no tapa el nombre ni el precio
  function slotOf(k) {
    const P = R.pl[k], sq = P.sq, jailed = sq === 10 && P.jail;
    const same = R.pl.map((q, j) => j).filter((j) => R.pl[j].alive && R.pl[j].sq === sq && (R.pl[j].jail && sq === 10) === jailed);
    const idx = Math.max(0, same.indexOf(k)), cnt = Math.max(1, same.length);
    let [cx, cz] = tileCenter(sq);
    if (sq === 10) { if (jailed) { cx = -5.53; cz = 4.97; } else { cx = -4.8; cz = 5.3; } } else if (sq % 10 !== 0) cz += PAWN_DZ;
    const cols = Math.min(cnt, 4), rows = Math.ceil(cnt / cols), col = idx % cols, row = Math.floor(idx / cols), sp = jailed ? 0.24 : 0.3;
    const s = cnt === 1 ? 1 : cnt === 2 ? 0.85 : 0.72;
    const bsp = cnt === 1 ? 0 : jailed ? 0.3 : 0.38, bs = cnt === 1 ? 0.5 : cnt === 2 ? 0.36 : 0.34;
    return [cx + (cnt > 1 ? (col - (cols - 1) / 2) * sp : 0), cz + (rows > 1 ? (row - (rows - 1) / 2) * 0.3 : 0), s,
      cnt > 1 ? (col - (cols - 1) / 2) * (bsp - sp) : 0, 0.95 + 0.3 * s + (rows > 1 ? (rows - 1 - row) * 0.15 : 0), bs];
  }
  const lerpV = (a, b, u) => a.map((v, i) => lerp(v, b[i], u));
  function setPlayers(players) { // crea/actualiza los peones (alive, jail, pos)
    if (!R) return;
    players.forEach((p, k) => {
      const had = !!R.pawns[k];
      R.pl[k] = Object.assign(R.pl[k] || {}, { col: p.col, alive: p.alive, jail: p.jail, sq: had ? R.pl[k].sq : p.pos });
      if (!had) { R.pawns[k] = makePawn(k); R.pl[k].sq = p.pos; }
    });
    let ch = false;
    for (let k = 0; k < R.pawns.length; k++) { const P = R.pawns[k], v = R.pl[k].alive ? 1 : 0; if (P.vis !== v) { P.vis = v; P.g.visible = !!v; ch = true; } }
    reslot(); if (ch) want();
  }
  function reslot(skip = -1) { // los peones quietos se acomodan (deslizan) si cambió quién comparte casillero
    R.pawns.forEach((P, k) => {
      if (!P || k === skip || P.moving) return;
      const v = slotOf(k), cur = [P.x, P.z, P.s, P.bx, P.by, P.bs];
      if (P.placed && v.every((q, i) => Math.abs(cur[i] - q) < 1e-3)) return;
      if (!P.placed || R.reduced) { P.placed = true; place(P, v); return; }
      const tok = ++P.tok;
      anim(240, (u) => { if (P.tok === tok) place(P, lerpV(cur, v, easeOut(u))); });
    });
  }
  function place(P, v, y = 0) { P.x = v[0]; P.z = v[1]; P.s = v[2]; P.bx = v[3]; P.by = v[4]; P.bs = v[5]; P.g.position.set(v[0], YT + y, v[1]); P.body.scale.setScalar(v[2]); P.sp.position.set(v[3], v[4], 0); P.sp.scale.setScalar(v[5]); }
  function setTurn(k, on) { // anillo dorado bajo el peón que juega
    if (!R) return; const vis = !!on && !!R.pawns[k] && R.pl[k].alive;
    if (R.turn === k && R.ring.visible === vis) return;
    R.turn = k; R.ring.visible = vis;
    if (vis) R.ring.position.set(R.pawns[k].g.position.x, YT + 0.02, R.pawns[k].g.position.z); want();
  }
  // salta al casillero sq (un paso, o vuelo si jump). onTouch(): al apoyar. ms = duración del salto.
  function pawnTo(k, sq, jump, ms, jail, last, onDone) {
    if (!R || !R.pawns[k]) return;
    const P = R.pawns[k], pl = R.pl[k]; pl.sq = sq; if (jail !== undefined) pl.jail = jail;
    const v1 = slotOf(k), v0 = [P.x, P.z, P.s, P.bx, P.by, P.bs], tok = ++P.tok;
    if (R.reduced) { place(P, v1); reslot(); if (onDone) onDone(); return; }
    P.moving = true; R.pawnMoving = true;
    const dur = jump ? 720 : Math.max(60, ms), h = jump ? 3.0 : 0.42 + Math.min(0.3, Math.hypot(v1[0] - v0[0], v1[1] - v0[1]) * 0.05);
    anim(dur, (u) => {
      if (P.tok !== tok) return;
      const e = jump ? easeInOut(u) : u, y = 4 * h * u * (1 - u);
      place(P, lerpV(v0, v1, e), y);
      if (jump) P.body.rotation.y = u * Math.PI * 2; else if (!last) P.body.scale.y = P.s * (1 + 0.12 * Math.sin(u * Math.PI));
    }, () => {
      if (P.tok !== tok) return;
      P.body.rotation.y = 0; place(P, v1); P.moving = false; R.pawnMoving = R.pawns.some((q) => q && q.moving);
      if (last || jump) squash(P, jump ? 0.3 : 0.22);
      reslot(); if (onDone) onDone();
    });
  }
  function squash(P, amt) { // rebote al apoyar: aplasta, estira y se acomoda
    const s = P.s, tok = P.tok;
    anim(380, (u) => { if (P.tok !== tok) return; const w = Math.exp(-5 * u) * Math.cos(u * 15); P.body.scale.set(s * (1 - amt * 0.45 * w), s * (1 + amt * w), s * (1 - amt * 0.45 * w)); }, () => { if (P.tok === tok) P.body.scale.setScalar(P.s); });
  }
  function setJail(k, jail) { if (!R || !R.pl[k]) return; R.pl[k].jail = jail; reslot(); }
  function pawnPos(k) { const P = R && R.pawns[k]; return P ? P.g.position.clone() : null; }

  // ---------- dados ----------
  function dieQuat(v, yaw) {
    const n = FACE_NORMAL[v], q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(...n), new THREE.Vector3(0, 1, 0));
    return new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw).multiply(q);
  }
  function setDice(vals, rid) {
    if (!R) return; const rn = rng(((rid || 0) + 1) * 977);
    R.diceVals = vals.slice();
    R.dice.forEach((D, k) => { D.q = dieQuat(vals[k], (rn() - 0.5) * 1.1); D.m.position.copy(D.rest); D.m.quaternion.copy(D.q); });
    want();
  }
  // Tira los dados: el resultado lo decide el server; acá solo se anima, y siempre termina mostrando exactamente `vals`.
  function roll(vals, ms, rid, onImpact) {
    if (!R) return;
    if (R.reduced) return setDice(vals, rid);
    const total = clamp(ms, 450, 1500), rn = rng(((rid || 0) + 1) * 7919), tokRoll = (R.rollTok = (R.rollTok || 0) + 1);
    const plan = R.dice.map((D, k) => {
      const rest = D.rest.clone(); rest.x += (rn() - 0.5) * 0.5; rest.z += (rn() - 0.5) * 0.4;
      const start = new THREE.Vector3(rest.x + (k ? 2.6 : 3.4) + rn(), 3.6 + rn() * 0.5, rest.z + 2.4 + rn() * 0.8);
      const q = dieQuat(vals[k], (rn() - 0.5) * 1.1), axis = new THREE.Vector3(rn() - 0.5, rn() - 0.5, rn() - 0.5).normalize(), spin = Math.PI * 2 * (3.2 + rn() * 1.6) * (k ? -1 : 1);
      return { rest, start, q, axis, spin, bounce: [0.36 + k * 0.03, 0.62 + k * 0.02, 0.8, 0.93] };
    });
    const hs = [1.15, 0.5, 0.17];
    plan.forEach((pl, k) => {
      const D = R.dice[k], rr = pl.rest, q = new THREE.Quaternion();
      pl.fired = [false, false, false, false];
      anim(total, (u) => {
        if (R.rollTok !== tokRoll) return;
        const t = pl.bounce; let y;
        if (u < t[0]) { const s = u / t[0]; y = lerp(pl.start.y, rr.y, s * s); } else { let i = 1; while (i < 3 && u > t[i]) i++; const s = (u - t[i - 1]) / (t[i] - t[i - 1]); y = rr.y + hs[i - 1] * 4 * s * (1 - s); if (u > t[3]) y = rr.y; }
        for (let i = 0; i < 4; i++) if (!pl.fired[i] && u >= t[i]) { pl.fired[i] = true; if (onImpact) onImpact(i, k); }
        const e = 1 - Math.pow(1 - u, 2.2);
        D.m.position.set(lerp(pl.start.x, rr.x, e), y, lerp(pl.start.z, rr.z, e));
        q.setFromAxisAngle(pl.axis, pl.spin * Math.pow(1 - u, 1.7)); D.m.quaternion.copy(q).multiply(pl.q);
      }, () => { if (R.rollTok !== tokRoll) return; D.rest.copy(rr); D.m.position.copy(rr); D.q = pl.q; D.m.quaternion.copy(pl.q); R.diceVals[k] = vals[k]; });
    });
  }

  // ---------- cartas ----------
  const deckTop = (deck) => { const D = R.decks[deck]; return D.g.position.clone().add(new THREE.Vector3(0, D.top + 0.02, 0)); };
  let QLIE = null; // carta boca abajo sobre el mazo (se arma al iniciar: THREE se carga a demanda)
  function heroPose() {
    const cam = R.camera, D = 4.4, hH = 2 * D * Math.tan((cam.fov * Math.PI) / 360), hW = hH * cam.aspect;
    const w = Math.min(hW * 0.5, hH * 0.66 * (1.6 / 2.3)), sc = w / 1.6;
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion), up = new THREE.Vector3(0, 1, 0).applyQuaternion(cam.quaternion);
    return { pos: cam.position.clone().addScaledVector(fwd, D).addScaledVector(up, hH * 0.02), q: cam.quaternion.clone(), sc };
  }
  function card(c, onLift) { // c = { deck, t } o null
    if (!R) return; const C = R.card, tok = ++C.tok;
    if (!c) {
      if (!C.g.visible) return; R.onFrameHero = null;
      const from = { p: C.g.position.clone(), q: C.g.quaternion.clone(), s: C.g.scale.x }, to = deckTop(C.deck);
      anim(R.reduced ? 1 : 380, (u) => { if (C.tok !== tok) return; const e = easeInOut(u); C.g.position.lerpVectors(from.p, to, e); C.g.position.y += Math.sin(u * Math.PI) * 0.8; C.g.quaternion.slerpQuaternions(from.q, QLIE, e); C.g.scale.setScalar(lerp(from.s, 1, e)); }, () => { if (C.tok === tok) C.g.visible = false; });
      return;
    }
    R.onFrameHero = null; C.deck = c.deck; paintFront(c); C.back.map = R.decks[c.deck].backT; C.back.needsUpdate = true;
    const start = deckTop(c.deck), g = C.g; g.visible = true; g.position.copy(start); g.quaternion.copy(QLIE); g.scale.setScalar(1);
    const rn = rng(R.stat.frames + 11), tilt = (rn() - 0.5) * 0.5;
    if (R.reduced) { const h = heroPose(); g.position.copy(h.pos); g.quaternion.copy(h.q); g.scale.setScalar(h.sc); want(); return; }
    anim(1100, (u) => {
      if (C.tok !== tok) return;
      const h = heroPose(), e = easeInOut(clamp((u - 0.12) / 0.88, 0, 1));
      if (u < 0.12) { g.position.set(start.x, start.y + (u / 0.12) * 0.5, start.z); return; }
      g.position.lerpVectors(new THREE.Vector3(start.x, start.y + 0.5, start.z), h.pos, e); g.position.y += Math.sin(e * Math.PI) * 1.6;
      g.quaternion.slerpQuaternions(QLIE, h.q, e); if (e < 1) g.rotateZ(Math.sin(e * Math.PI) * tilt);
      g.scale.setScalar(lerp(1, h.sc, e));
    }, () => { if (C.tok !== tok) return; const keep = () => { if (!R || C.tok !== tok || !C.g.visible) return; const h = heroPose(); g.position.copy(h.pos); g.quaternion.copy(h.q); g.scale.setScalar(h.sc); }; R.onFrameHero = keep; keep(); want(); });
    if (onLift) onLift();
  }

  // ---------- monedas (alquiler, sueldo, impuestos) ----------
  function coins(from, to, amount, onLand) { // from/to: índice de jugador o -1 = banco (centro del tablero)
    if (!R || R.reduced) { if (onLand) onLand(); return; }
    const A = from >= 0 ? pawnPos(from) : new THREE.Vector3(0, YT + 0.2, -0.8), B = to >= 0 ? pawnPos(to) : new THREE.Vector3(0, YT + 0.2, -0.8);
    if (!A || !B) { if (onLand) onLand(); return; }
    A.y += 0.7; B.y += 0.7; const n = clamp(Math.round(Math.log10(Math.max(10, amount)) * 3), 3, 9), rn = rng(Math.round(amount) + 31), dur = 720, d = R.dummy;
    for (let i = 0; i < n; i++) {
      const id = R.coinFree.pop(); if (id === undefined) break; const delay = i * 70, h = 1.1 + rn() * 0.8, turns = 2 + rn() * 3, ox = (rn() - 0.5) * 0.4, oz = (rn() - 0.5) * 0.4;
      tween(dur, (u) => {
        const e = easeInOut(u); d.position.set(lerp(A.x, B.x + ox, e), lerp(A.y, B.y, e) + Math.sin(u * Math.PI) * h, lerp(A.z, B.z + oz, e)); d.rotation.set(u * turns * Math.PI * 2, 0, 0.4); d.scale.setScalar(1); d.updateMatrix();
        R.coins.setMatrixAt(id, d.matrix); R.coins.instanceMatrix.needsUpdate = true;
      }, () => { d.position.set(0, -9, 0); d.scale.setScalar(1e-4); d.updateMatrix(); R.coins.setMatrixAt(id, d.matrix); R.coins.instanceMatrix.needsUpdate = true; R.coinFree.push(id); if (i === n - 1 && onLand) onLand(); }, delay);
    }
    return n * 70 + dur;
  }

  // ---------- cámara y varios ----------
  function cam(mode, k) { if (!R) return; if (mode !== R.mode || k !== R.follow) { R.mode = mode; R.follow = k >= 0 ? k : R.follow; } want(); }
  function select(sq) { // marco dorado sobre el casillero tocado (-1 lo apaga)
    if (!R) return;
    if (sq < 0) { R.sel.visible = false; return want(); }
    const t = tileRect(sq), w = t.x1 - t.x0 - 0.04, d = t.z1 - t.z0 - 0.04, rot = SIDE(sq) === 'l' || SIDE(sq) === 'r';
    R.sel.visible = true; R.sel.position.set((t.x0 + t.x1) / 2 - 6, YT + 0.19, (t.z0 + t.z1) / 2 - 6);
    R.sel.rotation.set(0, rot ? Math.PI / 2 : 0, 0); R.sel.scale.set(rot ? d : w, 1, rot ? w : d); want();
  }
  // Memoria de texturas estimada (RGBA + mipmaps) de lo que el tablero tiene cargado; sirve para comparar high y low.
  const texBytes = () => { const seen = new Set(); R.scene.traverse((o) => { (o.material ? [].concat(o.material) : []).forEach((m) => { if (m.map && m.map.image) seen.add(m.map); }); }); let n = 0; seen.forEach((t) => { n += t.image.width * t.image.height * 4 * 1.33; }); return Math.round(n); };
  const stats = () => (R ? { low: R.low, px: R.renderer.getPixelRatio(), shadows: R.renderer.shadowMap.enabled, texBytes: texBytes(), calls: R.renderer.info.render.calls, tris: R.renderer.info.render.triangles, geos: R.renderer.info.memory.geometries, texs: R.renderer.info.memory.textures, frames: R.stat.frames, msAvg: R.stat.frames ? R.stat.ms / R.stat.frames : 0, msMax: R.stat.max, raf: !!R.raf, anims: R.anims.length } : null);
  const resetStats = () => { if (R) R.stat = { frames: 0, ms: 0, max: 0 }; };
  const ok = () => !!R;
  return { init, dispose, ok, render, resize, syncBoard, setPlayers, setTurn, pawnTo, setJail, pawnPos, setDice, roll, card, coins, cam, select, pick, pawnScreen, stats, resetStats, reslot, flat: tileCenter, get R() { return R; } };
})();
