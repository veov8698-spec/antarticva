import * as THREE from 'three';

/* ------------------------------------------------------------------ */
/*  Helpers gerais                                                    */
/* ------------------------------------------------------------------ */
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp01 = (t: number) => Math.max(0, Math.min(1, t));

/** Monta BufferGeometry e corrige automaticamente a orientação das faces (para fora). */
export function finishGeometry(pos: number[], uv: number[], idx: number[]): THREE.BufferGeometry {
  // centro
  let cx = 0, cy = 0, cz = 0;
  const n = pos.length / 3;
  for (let i = 0; i < pos.length; i += 3) {
    cx += pos[i]; cy += pos[i + 1]; cz += pos[i + 2];
  }
  cx /= n; cy /= n; cz /= n;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const ab = new THREE.Vector3(), ac = new THREE.Vector3(), nn = new THREE.Vector3();
  let score = 0;
  for (let i = 0; i < idx.length; i += 3) {
    a.fromArray(pos, idx[i] * 3); b.fromArray(pos, idx[i + 1] * 3); c.fromArray(pos, idx[i + 2] * 3);
    ab.subVectors(b, a); ac.subVectors(c, a); nn.crossVectors(ab, ac);
    const mx = (a.x + b.x + c.x) / 3 - cx, my = (a.y + b.y + c.y) / 3 - cy, mz = (a.z + b.z + c.z) / 3 - cz;
    score += nn.x * mx + nn.y * my + nn.z * mz;
  }
  if (score < 0) {
    for (let i = 0; i < idx.length; i += 3) {
      const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Loft entre anéis de pontos (cada anel já com ponto de fechamento repetido). */
export function loftRings(
  rings: THREE.Vector3[][],
  uvOf: (i: number, j: number, rings: THREE.Vector3[][]) => [number, number],
  caps = false,
): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const M = rings[0].length;
  rings.forEach((r, i) => r.forEach((p, j) => {
    pos.push(p.x, p.y, p.z);
    const t = uvOf(i, j, rings); uv.push(t[0], t[1]);
  }));
  for (let i = 0; i < rings.length - 1; i++) {
    for (let j = 0; j < M - 1; j++) {
      const a = i * M + j, b = a + 1, c = a + M, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  if (caps) {
    [0, rings.length - 1].forEach((ri) => {
      const ctr = new THREE.Vector3();
      rings[ri].forEach((p) => ctr.add(p));
      ctr.multiplyScalar(1 / M);
      const ci = pos.length / 3;
      pos.push(ctr.x, ctr.y, ctr.z); uv.push(0.5, 0.5);
      for (let j = 0; j < M - 1; j++) idx.push(ci, ri * M + j, ri * M + j + 1);
    });
  }
  return finishGeometry(pos, uv, idx);
}

/** Corpo de revolução ao longo do eixo X. */
export interface Station { x: number; ry: number; rz?: number; cy?: number }
export function revolve(stations: Station[], seg = 40, vertexColor?: (p: THREE.Vector3) => THREE.Color): THREE.BufferGeometry {
  const rings = stations.map((s) => {
    const r: THREE.Vector3[] = [];
    for (let j = 0; j <= seg; j++) {
      const ph = (j / seg) * Math.PI * 2;
      r.push(new THREE.Vector3(s.x, (s.cy ?? 0) + Math.cos(ph) * s.ry, Math.sin(ph) * (s.rz ?? s.ry)));
    }
    return r;
  });
  const g = loftRings(rings, (i, j) => [j / seg, i / (stations.length - 1)]);
  if (vertexColor) {
    const p = g.getAttribute('position');
    const cols: number[] = [];
    const v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      const c = vertexColor(v);
      cols.push(c.r, c.g, c.b);
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  }
  return g;
}

/* ------------------------------------------------------------------ */
/*  Fuselagem                                                         */
/* ------------------------------------------------------------------ */
export const X_TAIL = -8.1;
export const X_NOSE = 7.9;
export const X_CAB_FWD = 4.3;
export const X_CAB_AFT = -4.2;

export interface Prof { top: number; bot: number; w: number; n: number }

export function profile(x: number): Prof {
  if (x > X_CAB_FWD) {
    const s = clamp01((x - X_CAB_FWD) / (X_NOSE - X_CAB_FWD));
    const yc = lerp(1.77, 1.5, s);
    const top = yc + 0.95 * Math.pow(Math.max(0, 1 - Math.pow(s, 1.7)), 0.6);
    const bot = yc - 0.95 * Math.sqrt(Math.max(0, 1 - s * s));
    const w = 0.86 * Math.sqrt(Math.max(0, 1 - Math.pow(s, 2.2)));
    return { top, bot, w: Math.max(w, 0.004), n: lerp(3.2, 2.1, s) };
  }
  if (x < X_CAB_AFT) {
    const r = clamp01((X_CAB_AFT - x) / (X_CAB_AFT - X_TAIL));
    return {
      top: 2.72 + 0.2 * r,
      bot: lerp(0.82, 2.35, Math.pow(r, 1.4)),
      w: 0.86 - 0.74 * Math.pow(r, 1.5),
      n: lerp(3.2, 2.2, r),
    };
  }
  return { top: 2.72, bot: 0.82, w: 0.86, n: 3.2 };
}

export interface RingTable {
  cy: number; h: number; w: number;
  zs: Float32Array; ys: Float32Array; cum: Float32Array; total: number;
}

/** Tabela do semi-anel (+z) de baixo para cima, para reparametrizar por comprimento de arco. */
export function ringTable(x: number): RingTable {
  const p = profile(x);
  const cy = (p.top + p.bot) / 2, h = (p.top - p.bot) / 2, w = p.w;
  const N = 600;
  const zs = new Float32Array(N + 1), ys = new Float32Array(N + 1), cum = new Float32Array(N + 1);
  const e = 2 / p.n;
  for (let i = 0; i <= N; i++) {
    const ph = (i / N) * Math.PI;
    const c = Math.cos(ph), s = Math.sin(ph);
    zs[i] = w * Math.pow(Math.abs(s), e);
    ys[i] = cy - h * Math.sign(c) * Math.pow(Math.abs(c), e);
    if (i > 0) cum[i] = cum[i - 1] + Math.hypot(zs[i] - zs[i - 1], ys[i] - ys[i - 1]);
  }
  return { cy, h, w, zs, ys, cum, total: cum[N] };
}

/** a: 0..1 ao redor (0=quebra inferior, 0.25=lado +z, 0.5=topo, 0.75=lado -z) */
export function ringPos(t: RingTable, a: number): [number, number] {
  const plus = a <= 0.5;
  const f = (plus ? a : 1 - a) * 2;
  const target = clamp01(f) * t.total;
  let lo = 0, hi = t.cum.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (t.cum[mid] < target) lo = mid; else hi = mid;
  }
  const span = t.cum[hi] - t.cum[lo] || 1;
  const k = (target - t.cum[lo]) / span;
  const z = lerp(t.zs[lo], t.zs[hi], k), y = lerp(t.ys[lo], t.ys[hi], k);
  return [plus ? z : -z, y];
}

const CAB_TABLE = ringTable(0);
/** Fração de arco 'a' para uma altura y no trecho cilíndrico da cabine. */
export function sideA(y: number, side: 1 | -1): number {
  const t = CAB_TABLE;
  const yy = Math.max(t.ys[0], Math.min(t.ys[t.ys.length - 1], y));
  let lo = 0, hi = t.ys.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (t.ys[mid] < yy) lo = mid; else hi = mid;
  }
  const k = (yy - t.ys[lo]) / (t.ys[hi] - t.ys[lo] || 1);
  const arc = lerp(t.cum[lo], t.cum[hi], k) / t.total; // 0..1 na metade
  const a = arc * 0.5;
  return side === 1 ? a : 1 - a;
}

export function fuselageXs(): number[] {
  const xs: number[] = [];
  const NN = 36, NC = 22, NT = 26;
  const L = X_NOSE - X_CAB_FWD;
  for (let i = 0; i <= NN; i++) {
    const u = i / NN;
    xs.push(X_NOSE - L * u * u); // denso na ponta do nariz
  }
  for (let i = 1; i < NC; i++) xs.push(lerp(X_CAB_FWD, X_CAB_AFT, i / NC));
  for (let i = 0; i <= NT; i++) xs.push(lerp(X_CAB_AFT, X_TAIL, i / NT));
  return xs.filter((v, i) => i === 0 || Math.abs(v - xs[i - 1]) > 1e-4);
}

export function fuselageGeometry(shrink = 1, M = 96, rep: [number, number] = [1, 1]): THREE.BufferGeometry {
  const xs = fuselageXs();
  const rings: THREE.Vector3[][] = [];
  xs.forEach((x) => {
    const t = ringTable(x);
    const r: THREE.Vector3[] = [];
    for (let j = 0; j <= M; j++) {
      const a = j / M;
      const [z, y] = ringPos(t, a);
      r.push(new THREE.Vector3(x, t.cy + (y - t.cy) * shrink, z * shrink));
    }
    rings.push(r);
  });
  return loftRings(rings, (i, j) => [
    ((xs[i] - X_TAIL) / (X_NOSE - X_TAIL)) * rep[0],
    (j / M) * rep[1],
  ]);
}

/** Remendo que segue a superfície da fuselagem (janelas, para-brisa, molduras). */
export function surfacePatch(xa: number, xb: number, aa: number, ab: number, off: number, nx = 6, na = 8): THREE.BufferGeometry {
  const rings: THREE.Vector3[][] = [];
  for (let i = 0; i <= nx; i++) {
    const x = lerp(xa, xb, i / nx);
    const t = ringTable(x);
    const r: THREE.Vector3[] = [];
    for (let j = 0; j <= na; j++) {
      const a = lerp(aa, ab, j / na);
      const [z, y] = ringPos(t, a);
      const dz = z, dy = y - t.cy;
      const len = Math.hypot(dz, dy) || 1;
      r.push(new THREE.Vector3(x, y + (dy / len) * off, z + (dz / len) * off));
    }
    rings.push(r);
  }
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const M = na + 1;
  rings.forEach((r, i) => r.forEach((p, j) => { pos.push(p.x, p.y, p.z); uv.push(i / nx, j / na); }));
  for (let i = 0; i < nx; i++) for (let j = 0; j < na; j++) {
    const a = i * M + j, b = a + 1, c = a + M, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  return finishGeometry(pos, uv, idx);
}

/* ------------------------------------------------------------------ */
/*  Superfícies sustentadoras                                         */
/* ------------------------------------------------------------------ */
export function airfoilPts(xa: number, xb: number, N: number, t: number, m: number, p: number): [number, number][] {
  const xs: number[] = [];
  for (let i = 0; i <= N; i++) xs.push(xa + (xb - xa) * (1 - Math.cos((Math.PI * i) / N)) / 2);
  const thick = (x: number) => 5 * t * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1015 * x ** 4);
  const camber = (x: number) => (m === 0 ? 0 : x < p ? (m / (p * p)) * (2 * p * x - x * x) : (m / ((1 - p) ** 2)) * ((1 - 2 * p) + 2 * p * x - x * x));
  const pts: [number, number][] = [];
  for (let i = N; i >= 0; i--) pts.push([xs[i], camber(xs[i]) - thick(xs[i])]);
  for (let i = 1; i <= N; i++) pts.push([xs[i], camber(xs[i]) + thick(xs[i])]);
  pts.push(pts[0]);
  return pts;
}
export const camberAt = (x: number, m: number, p: number) =>
  m === 0 ? 0 : x < p ? (m / (p * p)) * (2 * p * x - x * x) : (m / ((1 - p) ** 2)) * ((1 - 2 * p) + 2 * p * x - x * x);

export interface WingSection { z: number; xle: number; y: number; chord: number }

export interface WingOpts {
  sections: WingSection[];
  xa: number; xb: number; N?: number; t: number; m: number; p: number;
  tipLen?: number; roundTips?: boolean;
}

export function liftingSurface(o: WingOpts): THREE.BufferGeometry {
  const N = o.N ?? 22;
  const base = o.sections.map((s) => {
    const pts = airfoilPts(o.xa, o.xb, N, o.t, o.m, o.p);
    return pts.map(([px, py]) => new THREE.Vector3(s.xle - s.chord * px, s.y + s.chord * py, s.z));
  });
  const rings: THREE.Vector3[][] = [];
  const zmin = o.sections[0].z, zmax = o.sections[o.sections.length - 1].z;
  const rr = (ring: THREE.Vector3[], k: number, dir: number, z0: number) => {
    const ctr = new THREE.Vector3();
    ring.forEach((p) => ctr.add(p));
    ctr.multiplyScalar(1 / ring.length);
    const ang = (k / 6) * Math.PI / 2;
    const sc = Math.cos(ang);
    return ring.map((p) => new THREE.Vector3(
      ctr.x + (p.x - ctr.x) * sc, ctr.y + (p.y - ctr.y) * sc, z0 + dir * (o.tipLen ?? 0.3) * Math.sin(ang)));
  };
  if (o.roundTips) for (let k = 6; k >= 1; k--) rings.push(rr(base[0], k, -1, zmin));
  base.forEach((r) => rings.push(r));
  if (o.roundTips) for (let k = 1; k <= 6; k++) rings.push(rr(base[base.length - 1], k, 1, zmax));
  const ptsRef = airfoilPts(o.xa, o.xb, N, o.t, o.m, o.p);
  return loftRings(rings, (i, j, rs) => {
    const z = rs[i][0].z;
    const f = (ptsRef[j][0] - o.xa) / (o.xb - o.xa || 1);
    const u = j <= N ? 0.5 - 0.5 * f : 0.5 + 0.5 * f;
    return [u, clamp01((z - zmin) / (zmax - zmin))];
  }, !o.roundTips);
}

/** Superfície de comando; geometria em coordenadas locais com origem na dobradiça. */
export function controlSurface(zA: number, zB: number, xle: number, y: number, chord: number,
  xa: number, xb: number, t: number, m: number, p: number): { geo: THREE.BufferGeometry; hinge: THREE.Vector3 } {
  const hinge = new THREE.Vector3(xle - chord * xa, y + chord * camberAt(xa, m, p), 0);
  const pts = airfoilPts(xa, xb, 10, t, m, p);
  const mk = (z: number) => pts.map(([px, py]) => new THREE.Vector3(xle - chord * px - hinge.x, y + chord * py - hinge.y, z));
  const geo = loftRings([mk(zA), mk(zB)], (i, j) => [j / (pts.length - 1), i], true);
  return { geo, hinge };
}

/** Remapeia UVs de uma extrusão plana (deriva/leme) usando caixa x/y. */
export function planarUV(geo: THREE.BufferGeometry, minX: number, maxX: number, minY: number, maxY: number) {
  const p = geo.getAttribute('position'), n = geo.getAttribute('normal');
  const uv = geo.getAttribute('uv');
  for (let i = 0; i < p.count; i++) {
    const nz = n.getZ(i);
    let u = (p.getX(i) - minX) / (maxX - minX);
    const v = (p.getY(i) - minY) / (maxY - minY);
    if (nz < -0.5) u = 1 - u;
    uv.setXY(i, Math.abs(nz) > 0.5 ? u : 0.01, Math.abs(nz) > 0.5 ? v : 0.01);
  }
  uv.needsUpdate = true;
}
