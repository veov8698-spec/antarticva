import * as THREE from 'three';
import { X_TAIL, X_NOSE, sideA } from './geometry';

/* ------------------------------ utilidades ------------------------------ */
let seed = 7;
const reseed = (s: number) => { seed = s; };
const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
const rr = (a: number, b: number) => a + (b - a) * rnd();

export function mkCanvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return { c, g: c.getContext('2d')! };
}

export function toTex(c: HTMLCanvasElement, opt: { color?: boolean; repeat?: [number, number] } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = opt.color === false ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (opt.repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(opt.repeat[0], opt.repeat[1]);
  }
  return t;
}

function grain(g: CanvasRenderingContext2D, w: number, h: number, n: number, color: string, a0: number, a1: number, size = 1.6) {
  for (let i = 0; i < n; i++) {
    g.globalAlpha = rr(a0, a1);
    g.fillStyle = color;
    g.fillRect(rnd() * w, rnd() * h, rr(0.6, size), rr(0.6, size));
  }
  g.globalAlpha = 1;
}

function blotches(g: CanvasRenderingContext2D, w: number, h: number, n: number, dark: string, light: string, aMax: number) {
  for (let i = 0; i < n; i++) {
    const x = rnd() * w, y = rnd() * h, r = rr(w * 0.02, w * 0.12);
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    const col = rnd() > 0.5 ? dark : light;
    gr.addColorStop(0, col);
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.globalAlpha = rr(0.02, aMax);
    g.fillStyle = gr;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  g.globalAlpha = 1;
}

/** Desenha linhas de painel e rebites. mode: cor ou relevo (bump) */
function panelGrid(g: CanvasRenderingContext2D, w: number, h: number, bands: number, spacing: number, mode: 'color' | 'bump', xMax = w) {
  const bh = h / bands;
  const line = (x0: number, y0: number, x1: number, y1: number) => {
    if (mode === 'color') {
      g.strokeStyle = 'rgba(70,40,0,0.26)'; g.lineWidth = 1.4;
      g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
      g.strokeStyle = 'rgba(255,235,160,0.14)'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(x0 + 1.5, y0 + 1.5); g.lineTo(x1 + 1.5, y1 + 1.5); g.stroke();
    } else {
      g.strokeStyle = '#000'; g.lineWidth = 3;
      g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
    }
    // rebites
    const len = Math.hypot(x1 - x0, y1 - y0);
    const step = 11;
    for (let d = 6; d < len; d += step) {
      const px = x0 + ((x1 - x0) * d) / len, py = y0 + ((y1 - y0) * d) / len;
      const off = 6;
      for (const sgn of [-1, 1]) {
        const ox = x1 === x0 ? sgn * off : 0, oy = y1 === y0 ? sgn * off : 0;
        if (mode === 'color') { g.fillStyle = 'rgba(80,45,0,0.28)'; } else { g.fillStyle = '#fff'; }
        g.beginPath(); g.arc(px + ox, py + oy, mode === 'color' ? 1.2 : 1.7, 0, Math.PI * 2); g.fill();
      }
    }
  };
  for (let b = 0; b <= bands; b++) {
    const y = b * bh;
    // costuras horizontais (com quebras)
    let x = 0;
    while (x < xMax) {
      const l = rr(w * 0.08, w * 0.28);
      if (rnd() > 0.12) line(x, y, Math.min(x + l, xMax), y);
      x += l;
    }
    if (b < bands) {
      let vx = rnd() * spacing;
      while (vx < xMax) {
        line(vx, y, vx, y + bh);
        vx += spacing * rr(0.7, 1.3);
      }
    }
  }
}

/* ------------------------------- Livery -------------------------------- */
const LW = 4096, LH = 1536;
const CX = (x: number) => ((x - X_TAIL) / (X_NOSE - X_TAIL)) * LW;
const CYs = (y: number, side: 1 | -1) => (1 - sideA(y, side)) * LH;
const PXM = LW / (X_NOSE - X_TAIL); // px por metro na horizontal

const YELLOW = '#f2b00f';

function drawMaple(g: CanvasRenderingContext2D, cx: number, cy: number, r: number, color: string) {
  const pts = [[0, -1], [.15, -.65], [.32, -.7], [.25, -.35], [.58, -.52], [.5, -.22], [.88, -.05], [.7, .1], [.78, .3], [.4, .25], [.35, .4], [.06, .35], [.04, .85], [-.04, .85], [-.06, .35], [-.35, .4], [-.4, .25], [-.78, .3], [-.7, .1], [-.88, -.05], [-.5, -.22], [-.58, -.52], [-.25, -.35], [-.32, -.7], [-.15, -.65]];
  g.fillStyle = color;
  g.beginPath();
  pts.forEach(([px, py], i) => (i ? g.lineTo(cx + px * r, cy + py * r) : g.moveTo(cx + px * r, cy + py * r)));
  g.closePath(); g.fill();
}

function drawRoundel(g: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  g.fillStyle = '#1b3a8c'; g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#f4f4f4'; g.beginPath(); g.arc(cx, cy, r * 0.76, 0, Math.PI * 2); g.fill();
  drawMaple(g, cx, cy, r * 0.62, '#c8102e');
}

function strokeSeq(g: CanvasRenderingContext2D, pts: [number, number][], w: number, color: string) {
  g.strokeStyle = color; g.lineWidth = w; g.lineJoin = 'miter'; g.miterLimit = 6; g.lineCap = 'butt';
  g.beginPath();
  pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.stroke();
}

function drawSide(g: CanvasRenderingContext2D, side: 1 | -1) {
  const Y = (y: number) => CYs(y, side);
  const sx = 1 / PXM; // não usado diretamente
  void sx;
  const mpx = (m: number) => m * PXM; // metros -> px
  const flipAt = (x: number, y: number, fn: () => void) => {
    g.save();
    g.translate(CX(x), Y(y));
    if (side === -1) g.scale(-1, -1);
    fn();
    g.restore();
  };

  // faixa vermelha traseira
  g.fillStyle = '#b3122a';
  const yTop = Y(2.6), yBot = Y(1.0);
  g.fillRect(CX(-6.05), Math.min(yTop, yBot), CX(-4.85) - CX(-6.05), Math.abs(yBot - yTop));
  // linha branca/vermelha da cabine (cheatline)
  const lineY = 2.2;
  const cheat = (x0: number, x1: number, y: number, w: number, c: string) => {
    g.fillStyle = c; g.fillRect(CX(x1), Y(y) - w / 2, CX(x0) - CX(x1), w);
  };
  cheat(2.2, -4.4, lineY, 12, '#9c1c2c');
  cheat(2.2, -4.4, lineY, 6, '#ffffff');
  cheat(-4.2, -6.1, 1.75, 10, '#9c1c2c');
  cheat(-4.2, -6.1, 1.75, 5, '#ffffff');
  cheat(-6.1, -7.6, 1.75, 10, '#9c1c2c');
  // zigue-zague
  const zz: [number, number][] = [[4.74, 1.57], [1.9, 1.57], [2.98, 2.28], [2.2, 2.28]].map(([x, y]) => [CX(x), Y(y)] as [number, number]);
  strokeSeq(g, zz, 20, '#9c1c2c');
  strokeSeq(g, zz, 9, '#ffffff');
  // número 802
  flipAt(5.75, 1.52, () => {
    g.fillStyle = '#111'; g.font = `bold ${mpx(0.34)}px Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('802', 0, 0);
  });
  // CANADA
  flipAt(1.5, 2.58, () => {
    g.fillStyle = '#1a1a1a'; g.font = `italic bold ${mpx(0.26)}px Georgia, serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('Canada', 0, 0);
  });
  // roundel
  flipAt(-3.75, 2.0, () => drawRoundel(g, 0, 0, mpx(0.25)));
  // emblema esquadrão
  flipAt(3.55, 1.95, () => {
    g.fillStyle = '#c8102e'; g.beginPath(); g.arc(0, 0, mpx(0.09), 0, Math.PI * 2); g.fill();
    g.fillStyle = '#e8c04a'; g.beginPath(); g.arc(0, 0, mpx(0.05), 0, Math.PI * 2); g.fill();
    drawMaple(g, 0, 0, mpx(0.035), '#c8102e');
  });
  // contorno da porta do cockpit
  g.strokeStyle = 'rgba(40,25,0,0.65)'; g.lineWidth = 2.4;
  const dx0 = CX(4.15), dx1 = CX(3.15), dy0 = Y(1.3), dy1 = Y(2.55);
  g.beginPath(); g.roundRect(dx1, Math.min(dy0, dy1), dx0 - dx1, Math.abs(dy1 - dy0), 18); g.stroke();
  // puxador
  g.fillStyle = '#222'; g.fillRect(CX(3.3), Y(1.85) - 5, mpx(0.12), 10);
  // porta de carga traseira
  const cx0 = CX(-1.9), cx1 = CX(-3.4), cy0 = Y(1.2), cy1 = Y(2.45);
  g.beginPath(); g.roundRect(cx1, Math.min(cy0, cy1), cx0 - cx1, Math.abs(cy1 - cy0), 14); g.stroke();
  g.beginPath(); g.moveTo((cx0 + cx1) / 2, Math.min(cy0, cy1)); g.lineTo((cx0 + cx1) / 2, Math.max(cy0, cy1)); g.stroke();
  // pequenos stencils
  flipAt(-2.65, 1.45, () => {
    g.fillStyle = '#7a1010'; g.font = `bold ${mpx(0.045)}px Arial`; g.textAlign = 'center';
    g.fillText('RESCUE · SAR', 0, 0);
  });
  flipAt(0.6, 1.2, () => {
    g.fillStyle = 'rgba(30,20,0,0.75)'; g.font = `${mpx(0.04)}px Arial`; g.textAlign = 'center';
    g.fillText('NO STEP', 0, 0);
  });
  // painel de acesso (retângulos)
  for (const [x, y, w, h] of [[-0.4, 1.35, 0.35, 0.25], [1.2, 1.3, 0.45, 0.22], [-5.4, 1.4, 0.3, 0.2]]) {
    const a = CX(x + w / 2), b = CX(x - w / 2), t = Y(y + h), d = Y(y);
    g.strokeStyle = 'rgba(40,25,0,0.5)'; g.lineWidth = 1.6;
    g.strokeRect(b, Math.min(t, d), a - b, Math.abs(d - t));
  }
}

export function fuselageTextures() {
  reseed(11);
  const { c, g } = mkCanvas(LW, LH);
  g.fillStyle = YELLOW; g.fillRect(0, 0, LW, LH);
  blotches(g, LW, LH, 140, 'rgba(120,70,0,1)', 'rgba(255,225,120,1)', 0.09);
  panelGrid(g, LW, LH, 12, 300, 'color', CX(6.5));
  // acabamento: sujeira
  for (let i = 0; i < 700; i++) {
    const x = rnd() * LW, y = rnd() * LH, l = rr(20, 150);
    g.fillStyle = `rgba(50,35,10,${rr(0.03, 0.1)})`;
    g.fillRect(x, y, rr(1, 3), l);
  }
  // fuligem dos escapamentos (acima/atrás das naceles)
  for (const sc of [0.25, 0.75]) {
    const gr = g.createLinearGradient(CX(0.3), 0, CX(-2.4), 0);
    gr.addColorStop(0, 'rgba(30,20,10,0.35)'); gr.addColorStop(1, 'rgba(30,20,10,0)');
    g.fillStyle = gr; g.fillRect(CX(-2.4), LH * (sc - 0.05), CX(0.3) - CX(-2.4), LH * 0.1);
  }
  // barriga suja
  for (const [y0, y1] of [[0, 0.12], [0.88, 1]] as const) {
    const gr = g.createLinearGradient(0, y0 * LH, 0, y1 * LH);
    gr.addColorStop(y0 === 0 ? 0 : 1, 'rgba(40,30,15,0.55)'); gr.addColorStop(y0 === 0 ? 1 : 0, 'rgba(40,30,15,0)');
    g.fillStyle = gr; g.fillRect(0, y0 * LH, LW, (y1 - y0) * LH);
  }
  grain(g, LW, LH, 60000, '#3a2600', 0.03, 0.1, 2);
  // anti-reflexo preto no topo do nariz
  g.fillStyle = '#16140f';
  g.fillRect(CX(7.0), LH * 0.36, CX(5.5) - CX(7.0), LH * 0.28);
  // laterais
  drawSide(g, 1);
  drawSide(g, -1);
  // bico preto (radome)
  const gr = g.createLinearGradient(CX(6.7), 0, CX(6.55), 0);
  gr.addColorStop(0, 'rgba(14,14,14,1)'); gr.addColorStop(1, 'rgba(14,14,14,0)');
  g.fillStyle = '#121212'; g.fillRect(CX(6.7), 0, LW - CX(6.7), LH);
  g.fillStyle = gr; g.fillRect(CX(6.7), 0, mpx2(0.15), LH);
  // cone de cauda
  g.fillStyle = '#1a1a1a'; g.fillRect(0, 0, CX(-7.85), LH);

  // bump
  reseed(11);
  const b = mkCanvas(LW, LH);
  b.g.fillStyle = '#8a8a8a'; b.g.fillRect(0, 0, LW, LH);
  panelGrid(b.g, LW, LH, 12, 300, 'bump', CX(6.5));
  grain(b.g, LW, LH, 90000, '#000', 0.04, 0.12, 2);
  grain(b.g, LW, LH, 40000, '#fff', 0.03, 0.08, 2);
  return { map: toTex(c), bump: toTex(b.c, { color: false }) };
}
const mpx2 = (m: number) => m * PXM;

/* ------------------------------- Asas ---------------------------------- */
export function wingTextures(o: { w: number; h: number; span: number; chord: number; blackFrom: number; blackTo: number; tipRed: number; roundels: boolean; seed: number; lowerBlack?: boolean }) {
  reseed(o.seed);
  const { c, g } = mkCanvas(o.w, o.h);
  const pxX = o.w / (o.chord * 2.05), pxY = o.h / o.span; // aproximado
  g.fillStyle = YELLOW; g.fillRect(0, 0, o.w, o.h);
  blotches(g, o.w, o.h, 80, 'rgba(120,70,0,1)', 'rgba(255,225,120,1)', 0.08);
  // preto na superfície superior (u>0.5)
  g.fillStyle = '#17150f';
  g.fillRect(o.w * o.blackFrom, 0, o.w * (o.blackTo - o.blackFrom), o.h);
  if (o.lowerBlack) g.fillRect(o.w * 0.42, 0, o.w * 0.08, o.h);
  // linhas de nervuras / painéis
  g.lineWidth = 1.4;
  for (let y = 0; y < o.h; y += pxY * 1.1) {
    g.strokeStyle = 'rgba(0,0,0,0.16)';
    g.beginPath(); g.moveTo(0, y); g.lineTo(o.w, y); g.stroke();
    for (let x = 6; x < o.w; x += 12) {
      g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(x, y + 3, 1.6, 1.6); g.fillRect(x, y - 4, 1.6, 1.6);
    }
  }
  for (const u of [0.1, 0.25, 0.4, 0.62, 0.8, 0.92]) {
    g.strokeStyle = 'rgba(0,0,0,0.25)';
    g.beginPath(); g.moveTo(o.w * u, 0); g.lineTo(o.w * u, o.h); g.stroke();
  }
  // pontas vermelhas
  g.fillStyle = '#c1121f';
  g.fillRect(0, 0, o.w, o.h * o.tipRed);
  g.fillRect(0, o.h * (1 - o.tipRed), o.w, o.h * o.tipRed);
  // roundels na parte inferior
  if (o.roundels) {
    for (const v of [0.2, 0.8]) {
      g.save();
      g.translate(o.w * 0.25, o.h * v);
      g.scale(1, pxY / pxX);
      drawRoundel(g, 0, 0, pxX * 0.33);
      g.restore();
    }
  }
  // sujeira
  for (let i = 0; i < 500; i++) {
    g.fillStyle = `rgba(40,30,10,${rr(0.03, 0.09)})`;
    g.fillRect(rnd() * o.w, rnd() * o.h, rr(1, 3), rr(10, 80));
  }
  grain(g, o.w, o.h, 30000, '#2a1a00', 0.03, 0.1, 2);
  const b = mkCanvas(o.w, o.h);
  b.g.fillStyle = '#8a8a8a'; b.g.fillRect(0, 0, o.w, o.h);
  b.g.lineWidth = 3;
  for (let y = 0; y < o.h; y += pxY * 1.1) {
    b.g.strokeStyle = '#000'; b.g.beginPath(); b.g.moveTo(0, y); b.g.lineTo(o.w, y); b.g.stroke();
    for (let x = 6; x < o.w; x += 12) { b.g.fillStyle = '#fff'; b.g.fillRect(x, y + 4, 2, 2); b.g.fillRect(x, y - 5, 2, 2); }
  }
  grain(b.g, o.w, o.h, 30000, '#000', 0.05, 0.1, 2);
  return { map: toTex(c), bump: toTex(b.c, { color: false }) };
}

/* ------------------------------ Deriva --------------------------------- */
export function finTextures() {
  reseed(23);
  const W = 1024, H = 1024;
  const { c, g } = mkCanvas(W, H);
  g.fillStyle = YELLOW; g.fillRect(0, 0, W, H);
  blotches(g, W, H, 60, 'rgba(120,70,0,1)', 'rgba(255,225,120,1)', 0.08);
  panelGrid(g, W, H, 5, 300, 'color');
  // faixa preta antiglare no bordo de ataque + base
  const fx = (x: number) => ((x + 8.1) / 3.7) * W;
  const fy = (y: number) => (1 - (y - 2.7) / 3.2) * H;
  // bordas de aço/preto no topo
  g.fillStyle = '#1a1a1a'; g.fillRect(0, 0, W, 16);
  // número
  g.fillStyle = '#111'; g.font = 'bold 74px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('802', fx(-5.9), fy(3.85));
  // pássaro (silhueta)
  g.save(); g.translate(fx(-6.2), fy(5.0)); g.fillStyle = '#141414';
  g.beginPath();
  g.moveTo(-70, 10); g.quadraticCurveTo(-35, -45, 5, -10); g.quadraticCurveTo(25, -40, 55, -38);
  g.quadraticCurveTo(40, -20, 52, 0); g.quadraticCurveTo(25, 5, 18, 28); g.quadraticCurveTo(0, 10, -20, 40);
  g.quadraticCurveTo(-20, 15, -70, 10); g.closePath(); g.fill();
  g.restore();
  // listras do leme
  g.fillStyle = '#b3122a'; g.fillRect(fx(-8.1), fy(3.25), fx(-6.9) - fx(-8.1), fy(2.7) - fy(3.25));
  // topo vermelho do estabilizador não aplicado; sujeira
  for (let i = 0; i < 350; i++) { g.fillStyle = `rgba(40,30,10,${rr(0.03, 0.09)})`; g.fillRect(rnd() * W, rnd() * H, rr(1, 3), rr(10, 90)); }
  grain(g, W, H, 40000, '#2a1a00', 0.03, 0.1, 2);
  const b = mkCanvas(W, H);
  b.g.fillStyle = '#8a8a8a'; b.g.fillRect(0, 0, W, H);
  reseed(23);
  panelGrid(b.g, W, H, 5, 300, 'bump');
  return { map: toTex(c), bump: toTex(b.c, { color: false }) };
}

/* ------------------------- Pintura amarela genérica -------------------- */
export function yellowPaintTextures() {
  reseed(5);
  const S = 1024;
  const { c, g } = mkCanvas(S, S);
  g.fillStyle = YELLOW; g.fillRect(0, 0, S, S);
  blotches(g, S, S, 50, 'rgba(120,70,0,1)', 'rgba(255,225,120,1)', 0.09);
  panelGrid(g, S, S, 3, 420, 'color');
  grain(g, S, S, 25000, '#2a1a00', 0.03, 0.1, 2);
  reseed(5);
  const b = mkCanvas(S, S);
  b.g.fillStyle = '#8a8a8a'; b.g.fillRect(0, 0, S, S);
  panelGrid(b.g, S, S, 3, 420, 'bump');
  return { map: toTex(c, { repeat: [1, 1] }), bump: toTex(b.c, { color: false, repeat: [1, 1] }) };
}

export function metalTextures(base = '#b9bec4') {
  reseed(9);
  const S = 512;
  const { c, g } = mkCanvas(S, S);
  g.fillStyle = base; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 2500; i++) {
    g.fillStyle = rnd() > 0.5 ? `rgba(255,255,255,${rr(0.02, 0.12)})` : `rgba(0,0,0,${rr(0.02, 0.1)})`;
    g.fillRect(rnd() * S, rnd() * S, rr(20, 200), 1);
  }
  const b = mkCanvas(S, S);
  b.g.fillStyle = '#808080'; b.g.fillRect(0, 0, S, S);
  for (let i = 0; i < 3000; i++) {
    b.g.fillStyle = rnd() > 0.5 ? `rgba(255,255,255,${rr(0.03, 0.12)})` : `rgba(0,0,0,${rr(0.03, 0.12)})`;
    b.g.fillRect(rnd() * S, rnd() * S, rr(20, 200), 1);
  }
  return { map: toTex(c, { repeat: [2, 2] }), bump: toTex(b.c, { color: false, repeat: [2, 2] }) };
}

export function treadBump() {
  const { c, g } = mkCanvas(256, 64);
  g.fillStyle = '#777'; g.fillRect(0, 0, 256, 64);
  g.fillStyle = '#ddd';
  for (let x = 0; x < 256; x += 16) g.fillRect(x, 0, 9, 64);
  g.fillStyle = '#222'; g.fillRect(0, 30, 256, 4);
  return toTex(c, { color: false });
}

export function rubberTex() {
  reseed(31);
  const { c, g } = mkCanvas(256, 256);
  g.fillStyle = '#1b1b1c'; g.fillRect(0, 0, 256, 256);
  grain(g, 256, 256, 6000, '#fff', 0.02, 0.07, 1.6);
  grain(g, 256, 256, 4000, '#000', 0.05, 0.2, 1.6);
  return toTex(c, { repeat: [4, 4] });
}

/* ------------------------------- Chão ---------------------------------- */
export function groundTextures() {
  reseed(77);
  const S = 2048;
  const { c, g } = mkCanvas(S, S);
  g.fillStyle = '#7d7f80'; g.fillRect(0, 0, S, S);
  blotches(g, S, S, 160, 'rgba(30,30,30,1)', 'rgba(200,200,200,1)', 0.12);
  grain(g, S, S, 220000, '#222', 0.04, 0.2, 2);
  grain(g, S, S, 100000, '#fff', 0.03, 0.12, 2);
  g.strokeStyle = 'rgba(20,20,20,0.7)'; g.lineWidth = 4;
  for (let i = 0; i <= 2; i++) { g.beginPath(); g.moveTo(i * S / 2, 0); g.lineTo(i * S / 2, S); g.stroke(); g.beginPath(); g.moveTo(0, i * S / 2); g.lineTo(S, i * S / 2); g.stroke(); }
  // manchas de óleo
  for (let i = 0; i < 10; i++) {
    const x = rnd() * S, y = rnd() * S, r = rr(20, 70);
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(10,10,10,0.5)'); gr.addColorStop(1, 'rgba(10,10,10,0)');
    g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const b = mkCanvas(S, S);
  b.g.fillStyle = '#808080'; b.g.fillRect(0, 0, S, S);
  grain(b.g, S, S, 150000, '#000', 0.05, 0.2, 2);
  grain(b.g, S, S, 150000, '#fff', 0.05, 0.2, 2);
  b.g.strokeStyle = '#000'; b.g.lineWidth = 6;
  for (let i = 0; i <= 2; i++) { b.g.beginPath(); b.g.moveTo(i * S / 2, 0); b.g.lineTo(i * S / 2, S); b.g.stroke(); b.g.beginPath(); b.g.moveTo(0, i * S / 2); b.g.lineTo(S, i * S / 2); b.g.stroke(); }
  return { map: toTex(c, { repeat: [14, 14] }), bump: toTex(b.c, { color: false, repeat: [14, 14] }) };
}

export function skyTexture() {
  const { c, g } = mkCanvas(16, 512);
  const gr = g.createLinearGradient(0, 0, 0, 512);
  gr.addColorStop(0, '#2c5e92'); gr.addColorStop(0.55, '#8fb7da'); gr.addColorStop(0.85, '#d6e4ee'); gr.addColorStop(1, '#e9eef0');
  g.fillStyle = gr; g.fillRect(0, 0, 16, 512);
  return toTex(c);
}

/* -------------------------------- Hélice ------------------------------- */
export function bladeTexture() {
  const { c, g } = mkCanvas(64, 512);
  g.fillStyle = '#111'; g.fillRect(0, 0, 64, 512);
  const gr = g.createLinearGradient(0, 0, 64, 0);
  gr.addColorStop(0, 'rgba(255,255,255,0.1)'); gr.addColorStop(1, 'rgba(0,0,0,0.2)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 512);
  g.fillStyle = '#f3f3f3'; g.fillRect(0, 512 * 0.08, 64, 512 * 0.06); // tip (v=1 no topo do canvas)
  g.fillStyle = '#d9a400'; g.fillRect(0, 512 * 0.15, 64, 512 * 0.015);
  g.fillStyle = '#9c9c9c'; g.fillRect(0, 512 * 0.9, 64, 512 * 0.1);
  g.fillStyle = '#c8102e'; g.beginPath(); g.arc(32, 512 * 0.45, 8, 0, Math.PI * 2); g.fill();
  grain(g, 64, 512, 2500, '#fff', 0.03, 0.1, 1.5);
  return toTex(c);
}

export function propDiscTexture() {
  reseed(3);
  const S = 512;
  const { c, g } = mkCanvas(S, S);
  const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  gr.addColorStop(0, 'rgba(70,70,70,0)');
  gr.addColorStop(0.1, 'rgba(70,70,70,0.25)');
  gr.addColorStop(0.7, 'rgba(60,60,60,0.28)');
  gr.addColorStop(0.9, 'rgba(240,240,240,0.35)');
  gr.addColorStop(0.97, 'rgba(240,240,240,0.15)');
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, S, S);
  g.globalCompositeOperation = 'destination-in';
  const m = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  m.addColorStop(0, '#fff'); m.addColorStop(0.97, '#fff'); m.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = m; g.fillRect(0, 0, S, S);
  return toTex(c);
}

/* ------------------------------- Cockpit ------------------------------- */
function gauge(g: CanvasRenderingContext2D, x: number, y: number, r: number, label: string, min: number, max: number, val: number, ticks = 10, unit = '') {
  const gr = g.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r);
  gr.addColorStop(0, '#1d1d1f'); gr.addColorStop(1, '#050505');
  g.fillStyle = '#2a2a2c'; g.beginPath(); g.arc(x, y, r + 5, 0, Math.PI * 2); g.fill();
  g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  const a0 = Math.PI * 0.75, a1 = Math.PI * 2.25;
  g.strokeStyle = '#eee'; g.fillStyle = '#eee'; g.lineWidth = 2;
  g.font = `${r * 0.2}px Arial`; g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let i = 0; i <= ticks; i++) {
    const a = a0 + ((a1 - a0) * i) / ticks;
    g.beginPath(); g.moveTo(x + Math.cos(a) * r * 0.82, y + Math.sin(a) * r * 0.82);
    g.lineTo(x + Math.cos(a) * r * 0.95, y + Math.sin(a) * r * 0.95); g.stroke();
    if (i % 2 === 0) g.fillText(String(Math.round(min + ((max - min) * i) / ticks)), x + Math.cos(a) * r * 0.65, y + Math.sin(a) * r * 0.65);
  }
  g.fillStyle = '#aaa'; g.font = `${r * 0.17}px Arial`; g.fillText(label, x, y + r * 0.35);
  g.fillText(unit, x, y + r * 0.5);
  const a = a0 + (a1 - a0) * ((val - min) / (max - min));
  g.strokeStyle = '#ff9d1c'; g.lineWidth = 3;
  g.beginPath(); g.moveTo(x - Math.cos(a) * r * 0.15, y - Math.sin(a) * r * 0.15); g.lineTo(x + Math.cos(a) * r * 0.85, y + Math.sin(a) * r * 0.85); g.stroke();
  g.fillStyle = '#ddd'; g.beginPath(); g.arc(x, y, r * 0.07, 0, Math.PI * 2); g.fill();
}

function attitude(g: CanvasRenderingContext2D, x: number, y: number, r: number) {
  g.save(); g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.clip();
  g.fillStyle = '#3a7bc8'; g.fillRect(x - r, y - r, r * 2, r);
  g.fillStyle = '#7a4a24'; g.fillRect(x - r, y, r * 2, r);
  g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath(); g.moveTo(x - r, y); g.lineTo(x + r, y); g.stroke();
  g.lineWidth = 2;
  for (let i = -3; i <= 3; i++) { if (!i) continue; g.beginPath(); g.moveTo(x - r * 0.25, y + i * r * 0.18); g.lineTo(x + r * 0.25, y + i * r * 0.18); g.stroke(); }
  g.restore();
  g.strokeStyle = '#ffcc00'; g.lineWidth = 4;
  g.beginPath(); g.moveTo(x - r * 0.6, y); g.lineTo(x - r * 0.2, y); g.lineTo(x, y + r * 0.1); g.lineTo(x + r * 0.2, y); g.lineTo(x + r * 0.6, y); g.stroke();
  g.strokeStyle = '#2a2a2c'; g.lineWidth = 8; g.beginPath(); g.arc(x, y, r + 4, 0, Math.PI * 2); g.stroke();
}

export function instrumentPanelTexture() {
  reseed(41);
  const W = 1024, H = 420;
  const { c, g } = mkCanvas(W, H);
  g.fillStyle = '#1c1d1f'; g.fillRect(0, 0, W, H);
  grain(g, W, H, 14000, '#fff', 0.02, 0.07, 1.5);
  // moldura central
  g.strokeStyle = '#0a0a0a'; g.lineWidth = 3; g.strokeRect(6, 6, W - 12, H - 12);
  const r = 62;
  // piloto (esq): ASI, ATT, ALT / TURN, HSI, VSI
  gauge(g, 100, 90, r, 'AIRSPEED', 0, 200, 120, 10, 'KT');
  attitude(g, 240, 90, r);
  gauge(g, 380, 90, r, 'ALT', 0, 10, 4.2, 10, 'x1000');
  gauge(g, 100, 220, r, 'TURN', -3, 3, 0.2, 6);
  gauge(g, 240, 220, r, 'HDG', 0, 360, 80, 12, '°');
  gauge(g, 380, 220, r, 'VSI', -20, 20, 2, 8, 'x100');
  // centro: motores
  gauge(g, 520, 80, 48, 'TORQUE L', 0, 100, 72, 10, '%');
  gauge(g, 640, 80, 48, 'TORQUE R', 0, 100, 74, 10, '%');
  gauge(g, 520, 190, 44, 'ITT L', 0, 900, 620, 9, '°C');
  gauge(g, 640, 190, 44, 'ITT R', 0, 900, 630, 9, '°C');
  gauge(g, 520, 295, 40, 'NG L', 0, 110, 90, 11, '%');
  gauge(g, 640, 295, 40, 'NG R', 0, 110, 91, 11, '%');
  // copiloto
  gauge(g, 780, 90, r, 'AIRSPEED', 0, 200, 118, 10, 'KT');
  attitude(g, 920, 90, r);
  gauge(g, 780, 220, r, 'ALT', 0, 10, 4.1, 10, 'x1000');
  gauge(g, 920, 220, r, 'VSI', -20, 20, 2, 8, 'x100');
  // rádios/GPS
  for (let i = 0; i < 3; i++) {
    g.fillStyle = '#0c0c0e'; g.fillRect(330 + i * 0, 300 + i * 0, 0, 0);
  }
  g.fillStyle = '#071a0c'; g.fillRect(150, 300, 190, 90);
  g.fillStyle = '#35e07a'; g.font = 'bold 16px monospace'; g.textAlign = 'left';
  g.fillText('GPS  CYOW → CYZF', 160, 325);
  g.fillText('DIST 124.3 NM', 160, 350);
  g.fillText('ETE  00:52', 160, 372);
  g.fillStyle = '#071a0c'; g.fillRect(720, 300, 190, 90);
  g.fillStyle = '#ffb22e'; g.fillText('COM1 121.500', 730, 325); g.fillText('NAV1 110.30', 730, 350); g.fillText('XPDR 1200  ALT', 730, 372);
  // luzes de alerta
  const warn: [string, string][] = [['FIRE L', '#e02020'], ['FIRE R', '#e02020'], ['OIL P', '#e8a020'], ['FUEL', '#e8a020'], ['GEN', '#e8a020'], ['DOOR', '#e8a020'], ['GEAR', '#2fcf5f']];
  warn.forEach(([t, col], i) => {
    const x = 420 + i * 0; void x;
    g.fillStyle = '#000'; g.fillRect(445 + (i % 4) * 0, 0, 0, 0);
    const px = 420 + (i % 4) * 86, py = 340 + Math.floor(i / 4) * 34;
    g.fillStyle = '#100'; g.fillRect(px - 30 + 58, py, 0, 0);
    g.fillStyle = col; g.globalAlpha = 0.85; g.fillRect(px - 5 + 0, py, 70, 26); g.globalAlpha = 1;
    g.fillStyle = '#111'; g.font = 'bold 13px Arial'; g.textAlign = 'center'; g.fillText(t, px + 30, py + 14);
  });
  return toTex(c);
}

export function overheadPanelTexture() {
  reseed(53);
  const W = 1024, H = 384;
  const { c, g } = mkCanvas(W, H);
  g.fillStyle = '#26282a'; g.fillRect(0, 0, W, H);
  grain(g, W, H, 10000, '#fff', 0.02, 0.07, 1.5);
  const labels = ['BATT', 'GEN 1', 'GEN 2', 'START 1', 'START 2', 'IGN', 'FUEL L', 'FUEL R', 'PROP L', 'PROP R', 'ANTI-ICE', 'PITOT', 'NAV', 'STROBE', 'LAND', 'TAXI', 'CABIN', 'BEACON', 'AVION', 'DEFOG'];
  labels.forEach((l, i) => {
    const col = i % 10, row = Math.floor(i / 10);
    const x = 55 + col * 98, y = 85 + row * 150;
    g.fillStyle = '#111'; g.fillRect(x - 28, y - 40, 56, 100);
    g.strokeStyle = '#555'; g.strokeRect(x - 28, y - 40, 56, 100);
    g.fillStyle = '#d9d9d9'; g.fillRect(x - 4, y - 28 + (rnd() > 0.5 ? 0 : 40), 8, 26);
    g.fillStyle = '#ddd'; g.font = 'bold 12px Arial'; g.textAlign = 'center'; g.fillText(l, x, y + 78);
    g.fillStyle = rnd() > 0.5 ? '#3ad06c' : '#303030'; g.beginPath(); g.arc(x, y - 52, 5, 0, Math.PI * 2); g.fill();
  });
  return toTex(c);
}

/* ----------------------------- Interior --------------------------------- */
export function fabricTextures(base: string, repeat: [number, number] = [2, 2]) {
  reseed(61);
  const S = 256;
  const { c, g } = mkCanvas(S, S);
  g.fillStyle = base; g.fillRect(0, 0, S, S);
  for (let y = 0; y < S; y += 3) { g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(0, y, S, 1); }
  for (let x = 0; x < S; x += 3) { g.fillStyle = 'rgba(255,255,255,0.06)'; g.fillRect(x, 0, 1, S); }
  grain(g, S, S, 5000, '#000', 0.05, 0.2, 1.4);
  grain(g, S, S, 4000, '#fff', 0.03, 0.12, 1.4);
  const b = mkCanvas(S, S);
  b.g.fillStyle = '#808080'; b.g.fillRect(0, 0, S, S);
  for (let y = 0; y < S; y += 3) { b.g.fillStyle = '#333'; b.g.fillRect(0, y, S, 1); }
  for (let x = 0; x < S; x += 3) { b.g.fillStyle = '#cfcfcf'; b.g.fillRect(x, 0, 1, S); }
  return { map: toTex(c, { repeat }), bump: toTex(b.c, { color: false, repeat }) };
}

export function floorTextures() {
  const S = 512;
  const { c, g } = mkCanvas(S, S);
  g.fillStyle = '#8c9094'; g.fillRect(0, 0, S, S);
  const b = mkCanvas(S, S);
  b.g.fillStyle = '#606060'; b.g.fillRect(0, 0, S, S);
  const n = 8, cell = S / n;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const cx = i * cell + cell / 2, cy = j * cell + cell / 2;
    const ang = ((i + j) % 2 ? 1 : -1) * Math.PI / 4;
    for (const g2 of [g, b.g]) {
      g2.save(); g2.translate(cx, cy); g2.rotate(ang);
      g2.fillStyle = g2 === g ? '#b9bdc2' : '#f0f0f0';
      g2.beginPath(); g2.roundRect(-cell * 0.36, -cell * 0.07, cell * 0.72, cell * 0.14, cell * 0.07); g2.fill();
      g2.restore();
    }
  }
  reseed(2);
  grain(g, S, S, 7000, '#222', 0.05, 0.25, 2);
  return { map: toTex(c, { repeat: [19, 3] }), bump: toTex(b.c, { color: false, repeat: [19, 3] }) };
}

export function wallTexture() {
  reseed(71);
  const W = 512, H = 256;
  const { c, g } = mkCanvas(W, H);
  g.fillStyle = '#c9c4b4'; g.fillRect(0, 0, W, H);
  for (let x = 0; x < W; x += 128) {
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x, 0, 3, H);
    g.fillStyle = 'rgba(255,255,255,0.2)'; g.fillRect(x + 3, 0, 2, H);
  }
  for (let y = 0; y < H; y += 3) { g.fillStyle = 'rgba(0,0,0,0.04)'; g.fillRect(0, y, W, 1); }
  grain(g, W, H, 9000, '#4a4030', 0.03, 0.12, 2);
  // scuffs
  for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(60,50,30,${rr(0.04, 0.14)})`; g.fillRect(rnd() * W, rnd() * H, rr(10, 40), rr(1, 3)); }
  return toTex(c, { repeat: [6, 1.2] });
}

export function woodTexture(base = '#a8794a') {
  reseed(83);
  const S = 256;
  const { c, g } = mkCanvas(S, S);
  g.fillStyle = base; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 160; i++) {
    g.strokeStyle = `rgba(60,30,10,${rr(0.05, 0.25)})`; g.lineWidth = rr(0.5, 2);
    const y = rnd() * S;
    g.beginPath(); g.moveTo(0, y);
    g.bezierCurveTo(S * 0.3, y + rr(-6, 6), S * 0.7, y + rr(-6, 6), S, y + rr(-4, 4)); g.stroke();
  }
  grain(g, S, S, 3000, '#2a1500', 0.05, 0.2, 1.5);
  return toTex(c);
}

/** Textura de etiqueta (frente de caixas, placas, etc.) */
export function labelTexture(text: string, bg: string, fg: string, opts: { w?: number; h?: number; sub?: string; cross?: boolean; strap?: boolean } = {}) {
  reseed(text.length * 13 + 5);
  const W = opts.w ?? 512, H = opts.h ?? 256;
  const { c, g } = mkCanvas(W, H);
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  grain(g, W, H, 5000, '#000', 0.04, 0.16, 2);
  grain(g, W, H, 3000, '#fff', 0.03, 0.1, 2);
  for (let i = 0; i < 60; i++) { g.fillStyle = `rgba(0,0,0,${rr(0.04, 0.12)})`; g.fillRect(rnd() * W, rnd() * H, rr(10, 60), rr(1, 2.5)); }
  g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 6; g.strokeRect(5, 5, W - 10, H - 10);
  if (opts.cross) {
    g.fillStyle = '#d4121f'; g.fillRect(W / 2 - 22, H * 0.12, 44, 120 * (H / 256)); g.fillRect(W / 2 - 60 * (H / 256), H * 0.12 + 38 * (H / 256), 120 * (H / 256), 44 * (H / 256));
  }
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `bold ${Math.min(H * 0.22, (W / Math.max(text.length, 4)) * 1.5)}px "Arial Black", Arial, sans-serif`;
  g.fillText(text, W / 2, opts.cross ? H * 0.82 : H * (opts.sub ? 0.42 : 0.5));
  if (opts.sub) { g.font = `bold ${H * 0.11}px Arial`; g.fillText(opts.sub, W / 2, H * 0.72); }
  if (opts.strap) { g.fillStyle = '#2a2a2a'; g.fillRect(W * 0.12, 0, 22, H); g.fillRect(W * 0.82, 0, 22, H); }
  return toTex(c);
}

export function checkTexture(a: string, b: string, n = 4) {
  const S = 128;
  const { c, g } = mkCanvas(S, S);
  g.fillStyle = a; g.fillRect(0, 0, S, S);
  g.fillStyle = b;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if ((i + j) % 2) g.fillRect((i * S) / n, (j * S) / n, S / n, S / n);
  return toTex(c);
}

export function netTexture() {
  const S = 128;
  const { c, g } = mkCanvas(S, S);
  g.clearRect(0, 0, S, S);
  g.strokeStyle = '#2d3a2a'; g.lineWidth = 3;
  g.beginPath();
  for (let i = 0; i <= S; i += 32) { g.moveTo(i, 0); g.lineTo(i, S); g.moveTo(0, i); g.lineTo(S, i); }
  g.stroke();
  return toTex(c, { repeat: [20, 6] });
}
