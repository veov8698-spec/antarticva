// BIBLIOTECA DE TEXTURAS PBR (CC0 reais da ambientCG & Poly Haven + atlas botânicos + gelo procedural).
// Rock035 substitui a litologia fria; Ice004 é empacotado em RGBA (normal + rugosidade) sem textura extra de albedo.
// Todas são tileáveis ou atlas com mipmaps, filtragem anisotrópica e colorSpace correto.
import * as THREE from "three";
import { hash01, lerp, mulberry32 } from "../core/noise";

import rock1ColorUrl from "../../assets/textures/Rock035_Color.jpg";
import rock1NormalUrl from "../../assets/textures/Rock035_NormalGL.jpg";
import rock1RoughUrl from "../../assets/textures/Rock035_Roughness.jpg";
import rock1AoUrl from "../../assets/textures/Rock035_AO.jpg";

import iceNormalUrl from "../../assets/textures/Ice004_NormalGL.jpg";
import iceRoughUrl from "../../assets/textures/Ice004_Roughness.jpg";

import rock2ColorUrl from "../../assets/textures/dark_rock_diff_1k.jpg";
import rock2NormalUrl from "../../assets/textures/dark_rock_nor_gl_1k.jpg";
import rock2ArmUrl from "../../assets/textures/dark_rock_arm_1k.jpg";

import snowColorUrl from "../../assets/textures/Snow010A_Color.jpg";
import snowNormalUrl from "../../assets/textures/Snow010A_NormalGL.jpg";
import snowRoughUrl from "../../assets/textures/Snow010A_Roughness.jpg";

import barkColorUrl from "../../assets/textures/Bark012_Color.jpg";
import barkNormalUrl from "../../assets/textures/Bark012_NormalGL.jpg";

import leafColorUrl from "../../assets/textures/LeafSet024_Color.jpg";
import leafOpacityUrl from "../../assets/textures/LeafSet024_Opacity.jpg";

import grass1ColorUrl from "../../assets/textures/Foliage001_Color.jpg";
import grass1OpacityUrl from "../../assets/textures/Foliage001_Opacity.jpg";
import grass2ColorUrl from "../../assets/textures/Foliage003_Color.jpg";
import grass2OpacityUrl from "../../assets/textures/Foliage003_Opacity.jpg";

import needleColorUrl from "../../assets/textures/PineNeedles001_Color.jpg";
import needleOpacityUrl from "../../assets/textures/PineNeedles001_Opacity.jpg";

function pn(x: number, y: number, p: number, seed: number): number {
  const xi = Math.floor(x), yi = Math.floor(y);
  const fx = x - xi, fy = y - yi;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const x0 = ((xi % p) + p) % p, x1 = (x0 + 1) % p, y0 = ((yi % p) + p) % p, y1 = (y0 + 1) % p;
  const o = seed * 131;
  const a = hash01(x0 + o, y0), b = hash01(x1 + o, y0), c = hash01(x0 + o, y1), d = hash01(x1 + o, y1);
  return lerp(lerp(a, b, sx), lerp(c, d, sx), sy);
}
function fbmP(u: number, v: number, f: number, oct: number, seed: number): number {
  let s = 0, a = 0.5, n = 0;
  for (let i = 0; i < oct; i++) {
    s += a * pn(u * f, v * f, f, seed + i);
    n += a; a *= 0.5; f *= 2;
  }
  return s / n;
}
function voro(u: number, v: number, n: number, seed: number, out: number[]) {
  const x = u * n, y = v * n;
  const xi = Math.floor(x), yi = Math.floor(y);
  let f1 = 9, f2 = 9, id = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const cx = xi + i, cy = yi + j;
    const wx = ((cx % n) + n) % n, wy = ((cy % n) + n) % n;
    const px = cx + hash01(wx + seed * 17, wy), py = cy + hash01(wx, wy + seed * 29 + 7);
    const d = Math.hypot(px - x, py - y);
    if (d < f1) { f2 = f1; f1 = d; id = hash01(wx + 3, wy + 5 + seed); } else if (d < f2) f2 = d;
  }
  out[0] = f1; out[1] = f2; out[2] = id;
}

function buildIceMap(size: number, aniso: number): THREE.DataTexture {
  const tmp = [0, 0, 0];
  const h = new Float32Array(size * size);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const u = i / size, v = j / size;
    voro(u, v, 7, 21, tmp);
    const facet = tmp[2] * 0.5 + (1 - tmp[0]) * 0.25;
    const scratch = 1 - Math.abs(fbmP(u * 1, v * 0.12, 10, 3, 22) * 2 - 1);
    const bubbles = pn(u * 90, v * 90, 90, 23) * 0.5 + pn(u * 180, v * 180, 180, 24) * 0.5;
    h[j * size + i] = 0.42 * facet + 0.28 * scratch * scratch + 0.14 * bubbles + 0.16 * fbmP(u, v, 6, 3, 25);
  }
  const data = new Uint8Array(size * size * 4);
  const w = (x: number) => (x + size) % size;
  const strength = 3.2;
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const dx = (h[j * size + w(i + 1)] - h[j * size + w(i - 1)]) * strength;
    const dy = (h[w(j + 1) * size + i] - h[w(j - 1) * size + i]) * strength;
    const l = Math.hypot(dx, dy, 1);
    const k = (j * size + i) * 4;
    data[k] = ((-dx / l) * 0.5 + 0.5) * 255;
    data[k + 1] = ((-dy / l) * 0.5 + 0.5) * 255;
    data[k + 2] = ((1 / l) * 0.5 + 0.5) * 255;
    data[k + 3] = Math.max(0, Math.min(1, h[j * size + i])) * 255;
  }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = aniso;
  t.colorSpace = THREE.NoColorSpace;
  t.needsUpdate = true;
  return t;
}

/** Normal RGB + rugosidade em A: um único sampler/GPU texture para o gelo fotogramétrico. */
function buildIceSurface(normalImg: HTMLImageElement, roughImg: HTMLImageElement, aniso: number): THREE.DataTexture {
  const w = normalImg.naturalWidth || 1024, h = normalImg.naturalHeight || 1024;
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const ctx = c.getContext("2d", { alpha: false })!;
  ctx.drawImage(normalImg, 0, 0, w, h);
  const data = new Uint8Array(ctx.getImageData(0, 0, w, h).data);
  ctx.drawImage(roughImg, 0, 0, w, h);
  const rough = ctx.getImageData(0, 0, w, h).data;
  for (let i = 0; i < data.length; i += 4) data[i + 3] = rough[i];
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = aniso;
  t.colorSpace = THREE.NoColorSpace;
  t.needsUpdate = true;
  return t;
}

function loadTex(loader: THREE.TextureLoader, url: string, srgb: boolean, aniso: number): Promise<THREE.Texture> {
  return new Promise((resolve, reject) => {
    loader.load(
      url,
      (t) => {
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.minFilter = THREE.LinearMipmapLinearFilter;
        t.magFilter = THREE.LinearFilter;
        t.generateMipmaps = true;
        t.anisotropy = aniso;
        t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        t.needsUpdate = true;
        resolve(t);
      },
      undefined,
      reject
    );
  });
}

function loadImg(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = url;
  });
}

function makeMaskedCanvas(col: HTMLImageElement, mask: HTMLImageElement, tint?: [number, number, number]): HTMLCanvasElement {
  const w = col.naturalWidth || 1024, h = col.naturalHeight || 1024;
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const ctx = c.getContext("2d")!;
  ctx.drawImage(col, 0, 0, w, h);
  const m = document.createElement("canvas"); m.width = w; m.height = h;
  const mctx = m.getContext("2d")!;
  mctx.drawImage(mask, 0, 0, w, h);
  const cd = ctx.getImageData(0, 0, w, h);
  const md = mctx.getImageData(0, 0, w, h);
  const d = cd.data, alpha = md.data;
  for (let i = 0; i < d.length; i += 4) {
    if (tint) {
      const lum = (d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) / 255;
      d[i] = Math.min(255, lum * tint[0]);
      d[i + 1] = Math.min(255, lum * tint[1]);
      d[i + 2] = Math.min(255, lum * tint[2]);
    }
    const a = alpha[i];
    d[i + 3] = a < 90 ? 0 : a;
  }
  ctx.putImageData(cd, 0, 0);
  return c;
}

function finalizeCanvasTex(c: HTMLCanvasElement, aniso: number, clamp = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = aniso;
  t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

/** Cria atlas RGBA de galho de conífera (agulhas PineNeedles001 CC0 recoloridas + casca Bark012). */
function buildPineBoughAtlas(barkImg: HTMLImageElement, needleCol: HTMLImageElement, needleMask: HTMLImageElement, aniso: number): THREE.CanvasTexture {
  const needles = makeMaskedCanvas(needleCol, needleMask, [90, 158, 92]);
  const S = 1024;
  const c = document.createElement("canvas"); c.width = S; c.height = S;
  const ctx = c.getContext("2d")!;
  const rng = mulberry32(8191);

  // Esqueleto de galho central e ramificações em V usando Bark012
  const barkPat = ctx.createPattern(barkImg, "repeat");
  const drawTwig = (x0: number, y0: number, x1: number, y1: number, w0: number, w1: number) => {
    ctx.save();
    ctx.strokeStyle = barkPat || "#463628";
    ctx.lineCap = "round";
    ctx.lineWidth = (w0 + w1) * 0.5;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
    ctx.restore();
  };
  drawTwig(S * 0.5, S * 0.96, S * 0.5, S * 0.08, 16, 4);
  const subBranches: [number, number, number, number][] = [
    [0.5, 0.84, 0.14, 0.52], [0.5, 0.84, 0.86, 0.52],
    [0.5, 0.66, 0.10, 0.34], [0.5, 0.66, 0.90, 0.34],
    [0.5, 0.48, 0.18, 0.20], [0.5, 0.48, 0.82, 0.20],
    [0.5, 0.30, 0.28, 0.11], [0.5, 0.30, 0.72, 0.11],
  ];
  for (const [ax, ay, bx, by] of subBranches) drawTwig(S * ax, S * ay, S * bx, S * by, 9, 3);

  // Recortes reais de agulhas de PineNeedles001 (4x2 células principais)
  const cw = needles.width / 2, ch = needles.height / 4;
  const stampNeedles = (x: number, y: number, ang: number, sc: number) => {
    const col = Math.floor(rng() * 2), row = Math.floor(rng() * 4);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    ctx.scale(sc, sc * (rng() > 0.5 ? 1 : -1));
    ctx.drawImage(needles, col * cw, row * ch, cw, ch, -18, -ch * 0.16, cw * 0.46, ch * 0.34);
    ctx.restore();
  };

  // Preenche o caule central e cada ramo lateral com tufos densos de agulhas
  for (let i = 0; i < 42; i++) {
    const t = i / 41;
    const py = lerp(S * 0.90, S * 0.10, t);
    const spread = lerp(1.15, 0.55, t);
    stampNeedles(S * 0.5, py, -Math.PI * 0.5 - 0.55 - (rng() - 0.5) * 0.35, spread * (0.85 + 0.3 * rng()));
    stampNeedles(S * 0.5, py, -Math.PI * 0.5 + 0.55 + (rng() - 0.5) * 0.35, spread * (0.85 + 0.3 * rng()));
  }
  for (const [ax, ay, bx, by] of subBranches) {
    const baseA = Math.atan2(by - ay, bx - ax);
    for (let k = 0; k < 14; k++) {
      const t = (k + 0.5) / 14;
      const px = S * lerp(ax, bx, t), py = S * lerp(ay, by, t);
      const sc = lerp(0.95, 0.52, t);
      stampNeedles(px, py, baseA - 0.58 + (rng() - 0.5) * 0.3, sc);
      stampNeedles(px, py, baseA + 0.58 + (rng() - 0.5) * 0.3, sc);
    }
    stampNeedles(S * bx, S * by, baseA, 0.58);
  }
  return finalizeCanvasTex(c, aniso, true);
}

/** Cria atlas RGBA de ramo de Nothofagus antarctica usando folhas reais LeafSet024 CC0 + Bark012. */
function buildNothoBoughAtlas(barkImg: HTMLImageElement, leafCol: HTMLImageElement, leafMask: HTMLImageElement, aniso: number): THREE.CanvasTexture {
  const leaves = makeMaskedCanvas(leafCol, leafMask);
  const S = 1024;
  const c = document.createElement("canvas"); c.width = S; c.height = S;
  const ctx = c.getContext("2d")!;
  const rng = mulberry32(4123);
  const barkPat = ctx.createPattern(barkImg, "repeat");

  const drawTwig = (x0: number, y0: number, x1: number, y1: number, w: number) => {
    ctx.save();
    ctx.strokeStyle = barkPat || "#3f3328";
    ctx.lineCap = "round";
    ctx.lineWidth = w;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
    ctx.restore();
  };
  drawTwig(S * 0.5, S * 0.95, S * 0.48, S * 0.16, 12);
  const twigs: [number, number, number, number][] = [
    [0.5, 0.78, 0.16, 0.50], [0.5, 0.72, 0.84, 0.46],
    [0.49, 0.52, 0.18, 0.24], [0.49, 0.46, 0.82, 0.22],
    [0.48, 0.30, 0.32, 0.12], [0.48, 0.28, 0.68, 0.12],
  ];
  for (const [ax, ay, bx, by] of twigs) drawTwig(S * ax, S * ay, S * bx, S * by, 6);

  const cell = leaves.width / 3;
  const stampLeaf = (x: number, y: number, ang: number, sc: number) => {
    const gx = Math.floor(rng() * 3), gy = Math.floor(rng() * 2); // só folhas íntegras das 2 primeiras linhas
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    ctx.scale(sc, sc);
    ctx.drawImage(leaves, gx * cell, gy * cell, cell, cell, -cell * 0.35, -cell * 0.65, cell * 0.7, cell * 0.7);
    ctx.restore();
  };

  for (const [ax, ay, bx, by] of twigs) {
    const baseA = Math.atan2(by - ay, bx - ax) + Math.PI * 0.5;
    for (let k = 0; k < 6; k++) {
      const t = (k + 0.5) / 6;
      const px = S * lerp(ax, bx, t), py = S * lerp(ay, by, t);
      stampLeaf(px, py, baseA - 0.6 + (rng() - 0.5) * 0.5, 0.55 + rng() * 0.35);
      stampLeaf(px, py, baseA + 0.6 + (rng() - 0.5) * 0.5, 0.55 + rng() * 0.35);
    }
    stampLeaf(S * bx, S * by, baseA, 0.62);
  }
  for (let k = 0; k < 8; k++) {
    const py = S * lerp(0.82, 0.18, k / 7);
    stampLeaf(S * 0.49 + (rng() - 0.5) * 60, py, (rng() - 0.5) * 1.4, 0.65 + rng() * 0.35);
  }
  return finalizeCanvasTex(c, aniso, true);
}

/** Cria atlas RGBA de gramíneas polares (Deschampsia / Foliage003 + lâminas Foliage001). */
function buildGrassAtlas(g1Col: HTMLImageElement, g1Mask: HTMLImageElement, g2Col: HTMLImageElement, g2Mask: HTMLImageElement, aniso: number): THREE.CanvasTexture {
  const blades = makeMaskedCanvas(g1Col, g1Mask);
  const hair = makeMaskedCanvas(g2Col, g2Mask);
  const S = 1024;
  const c = document.createElement("canvas"); c.width = S; c.height = S;
  const ctx = c.getContext("2d")!;
  const rng = mulberry32(2026);
  const bladeW = (blades.width * 0.78) / 8;
  const hairW = hair.width / 4;
  for (let i = 0; i < 28; i++) {
    const bx = S * (0.14 + 0.72 * rng());
    const ang = (bx / S - 0.5) * 0.65 + (rng() - 0.5) * 0.35;
    const h = S * (0.58 + 0.38 * rng());
    ctx.save();
    ctx.translate(bx, S * 0.99);
    ctx.rotate(ang);
    if (i % 3 === 0) {
      const col = i % 4;
      const w = S * (0.14 + 0.06 * rng());
      ctx.drawImage(hair, col * hairW, 0, hairW, hair.height, -w * 0.5, -h, w, h);
    } else {
      const col = i % 8;
      const w = S * (0.065 + 0.03 * rng());
      ctx.drawImage(blades, col * bladeW + 8, 0, bladeW, blades.height, -w * 0.5, -h, w, h);
    }
    ctx.restore();
  }
  return finalizeCanvasTex(c, aniso, true);
}

export interface TextureLibrary {
  snowCol: THREE.Texture;
  snow: THREE.Texture;
  snowRough: THREE.Texture;
  rockCol: THREE.Texture;
  rock: THREE.Texture;
  rockRough: THREE.Texture;
  rockAo: THREE.Texture;
  rock2Col: THREE.Texture;
  rock2Nor: THREE.Texture;
  rock2Arm: THREE.Texture;
  barkCol: THREE.Texture;
  barkNor: THREE.Texture;
  pineBough: THREE.Texture;
  nothoBough: THREE.Texture;
  grassAtlas: THREE.Texture;
  /** Gelo procedural legado: RGB = normal, A = altura. Compartilhado com ocean/caves/props. */
  ice: THREE.DataTexture;
  /** Ice004 CC0: RGB = NormalGL, A = rugosidade. Não substitui o mapa procedural legado. */
  iceSurface: THREE.DataTexture;
}

let libPromise: Promise<TextureLibrary> | null = null;
export function loadTextures(aniso = 8): Promise<TextureLibrary> {
  if (libPromise) return libPromise;
  const loader = new THREE.TextureLoader();
  libPromise = Promise.all([
    loadTex(loader, snowColorUrl, true, aniso),
    loadTex(loader, snowNormalUrl, false, aniso),
    loadTex(loader, snowRoughUrl, false, aniso),
    loadTex(loader, rock1ColorUrl, true, aniso),
    loadTex(loader, rock1NormalUrl, false, aniso),
    loadTex(loader, rock1RoughUrl, false, aniso),
    loadTex(loader, rock1AoUrl, false, aniso),
    loadTex(loader, rock2ColorUrl, true, aniso),
    loadTex(loader, rock2NormalUrl, false, aniso),
    loadTex(loader, rock2ArmUrl, false, aniso),
    loadTex(loader, barkColorUrl, true, aniso),
    loadTex(loader, barkNormalUrl, false, aniso),
    loadImg(barkColorUrl),
    loadImg(needleColorUrl),
    loadImg(needleOpacityUrl),
    loadImg(leafColorUrl),
    loadImg(leafOpacityUrl),
    loadImg(grass1ColorUrl),
    loadImg(grass1OpacityUrl),
    loadImg(grass2ColorUrl),
    loadImg(grass2OpacityUrl),
    loadImg(iceNormalUrl),
    loadImg(iceRoughUrl),
  ]).then(([
    snowCol, snow, snowRough,
    rockCol, rock, rockRough, rockAo,
    rock2Col, rock2Nor, rock2Arm,
    barkCol, barkNor,
    barkImg, needleColImg, needleMaskImg, leafColImg, leafMaskImg, g1ColImg, g1MaskImg, g2ColImg, g2MaskImg,
    iceNormalImg, iceRoughImg,
  ]) => ({
    snowCol, snow, snowRough,
    rockCol, rock, rockRough, rockAo,
    rock2Col, rock2Nor, rock2Arm,
    barkCol, barkNor,
    pineBough: buildPineBoughAtlas(barkImg, needleColImg, needleMaskImg, aniso),
    nothoBough: buildNothoBoughAtlas(barkImg, leafColImg, leafMaskImg, aniso),
    grassAtlas: buildGrassAtlas(g1ColImg, g1MaskImg, g2ColImg, g2MaskImg, aniso),
    ice: buildIceMap(512, aniso),
    iceSurface: buildIceSurface(iceNormalImg, iceRoughImg, aniso),
  }));
  return libPromise;
}
