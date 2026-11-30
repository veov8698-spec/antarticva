// Núcleo matemático: ruído gradiente com derivadas analíticas (usado para erosão),
// hashing inteiro determinístico e utilidades. Tudo é puro e determinístico (mesma seed => mesmo mundo).

const GX = new Float32Array(256);
const GY = new Float32Array(256);
(function initGradients() {
  let s = 1337;
  for (let i = 0; i < 256; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    const a = (s / 4294967296) * Math.PI * 2;
    GX[i] = Math.cos(a);
    GY[i] = Math.sin(a);
  }
})();

export function hash2i(ix: number, iy: number): number {
  let h = Math.imul(ix | 0, 0x27d4eb2d) ^ Math.imul(iy | 0, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}
export const hash01 = (ix: number, iy: number) => hash2i(ix, iy) / 4294967296;

export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const sqr = (x: number) => x * x;
/** smoothstep que aceita bordas invertidas (a > b) */
export function smoothstep(a: number, b: number, x: number): number {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

/** saída de noised(): [valor, d/dx, d/dy] */
export const nd = new Float64Array(3);

/** Ruído de gradiente 2D (≈[-1,1]) com derivadas analíticas em nd[1], nd[2]. */
export function noised(px: number, py: number): number {
  const ix = Math.floor(px), iy = Math.floor(py);
  const fx = px - ix, fy = py - iy;
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const dux = 30 * fx * fx * (fx * (fx - 2) + 1);
  const duy = 30 * fy * fy * (fy * (fy - 2) + 1);
  const a = hash2i(ix, iy) & 255, b = hash2i(ix + 1, iy) & 255;
  const c = hash2i(ix, iy + 1) & 255, d = hash2i(ix + 1, iy + 1) & 255;
  const gax = GX[a], gay = GY[a], gbx = GX[b], gby = GY[b];
  const gcx = GX[c], gcy = GY[c], gdx = GX[d], gdy = GY[d];
  const va = gax * fx + gay * fy;
  const vb = gbx * (fx - 1) + gby * fy;
  const vc = gcx * fx + gcy * (fy - 1);
  const vd = gdx * (fx - 1) + gdy * (fy - 1);
  const k = va - vb - vc + vd;
  const S = 1.45;
  const v = (va + ux * (vb - va) + uy * (vc - va) + ux * uy * k) * S;
  nd[1] = (gax + ux * (gbx - gax) + uy * (gcx - gax) + ux * uy * (gax - gbx - gcx + gdx) + dux * (uy * k + vb - va)) * S;
  nd[2] = (gay + ux * (gby - gay) + uy * (gcy - gay) + ux * uy * (gay - gby - gcy + gdy) + duy * (ux * k + vc - va)) * S;
  nd[0] = v;
  return v;
}

/** Ruído de gradiente 2D sem derivadas (≈[-1,1]) */
export function noise(px: number, py: number): number {
  const ix = Math.floor(px), iy = Math.floor(py);
  const fx = px - ix, fy = py - iy;
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const a = hash2i(ix, iy) & 255, b = hash2i(ix + 1, iy) & 255;
  const c = hash2i(ix, iy + 1) & 255, d = hash2i(ix + 1, iy + 1) & 255;
  const va = GX[a] * fx + GY[a] * fy;
  const vb = GX[b] * (fx - 1) + GY[b] * fy;
  const vc = GX[c] * fx + GY[c] * (fy - 1);
  const vd = GX[d] * (fx - 1) + GY[d] * (fy - 1);
  return (va + ux * (vb - va) + uy * (vc - va) + ux * uy * (va - vb - vc + vd)) * 1.45;
}

/** fBm com rotação por oitava (evita alinhamento de eixos). */
export function fbm(x: number, y: number, oct: number, gain = 0.5): number {
  let sum = 0, amp = 1, norm = 0;
  for (let i = 0; i < oct; i++) {
    sum += amp * noise(x, y);
    norm += amp;
    amp *= gain;
    const nx = 1.6 * x - 1.2 * y + 5.31;
    const ny = 1.2 * x + 1.6 * y - 2.77;
    x = nx; y = ny;
  }
  return sum / norm;
}
