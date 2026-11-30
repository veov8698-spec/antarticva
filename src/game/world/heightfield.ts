// HEIGHTFIELD — fonte única da verdade para o relevo (render, colisão, props, física, áudio).
// Função pura e determinística de (x,z). O parâmetro minWL descarta oitavas menores que o
// comprimento de onda visível por LOD (LOD de terreno "por frequência"), mantendo a forma
// consistente entre níveis e entre chunks (sem costuras de geração).
import { noise, noised, nd, fbm, smoothstep, clamp, lerp, sqr, mulberry32 } from "../core/noise";
import { COAST_Z, WIND_ANGLE, LAKE_DEFS, HAND_CRATERS, RIFTS, ZONE_C, GLACIAL_VALLEYS, type GlacialValleyDef, type LakeDef } from "./geography";

/** Dados auxiliares da última amostra (máscaras de região/material). */
export const S = {
  mount: 0, glacier: 0, carve: 0, iceWall: 0, crater: 0, shelf: 0, rocky: 0,
  lake: 0, d: 0, ice: 0, coastal: 0, craterId: -1,
};

const CW = Math.cos(WIND_ANGLE), SW = Math.sin(WIND_ANGLE);

function octs(minWL: number, wl: number, max: number) {
  const n = Math.floor(Math.log2(wl / Math.max(minWL, 0.01))) + 1;
  return n < 1 ? 1 : n > max ? max : n;
}

export function coastZ(x: number): number {
  return COAST_Z + 2600 * fbm(x / 17000 + 3.1, 0.7, 2) + 700 * fbm(x / 3100, 5.2, 2) + 16 * noise(x / 70, 9.1) + 5 * noise(x / 17, 2.3);
}

export function spineZ(x: number): number {
  return -6600 + 6000 * Math.sin(x / 15500 + 0.6) + 1600 * noise(x / 5200 + 40, 3.3);
}

// ---------- picos proeminentes (massifs) ----------
export interface Peak { x: number; z: number; H: number; R: number; name: string }
const PEAK_NAMES = ["Monte Solitude", "Pico Boreal", "Massif Vostok", "Monte Aurora", "Pico Glacius", "Monte Hesperia", "Monte Sentinela", "Pico Ártico"];
export const PEAKS: Peak[] = (() => {
  const rng = mulberry32(4242);
  const xs = [-21000, -13500, -7500, -2500, 3500, 9500, 16000, 23000];
  return xs.map((bx, i) => {
    const x = bx + (rng() - 0.5) * 1800;
    const z = spineZ(x) + (rng() - 0.5) * 3000;
    // Posições e seeds permanecem estáveis; maior amplitude devolve escala aos maciços.
    return { x, z, H: 900 + rng() * 950, R: 2300 + rng() * 1500, name: PEAK_NAMES[i] };
  });
})();

// Cada maciço tem orientação e excentricidade próprias, sem depender de ruído em tempo de frame.
const PEAK_AXES = PEAKS.map((_, i) => {
  const a = i * 2.399963 + 0.35;
  return { c: Math.cos(a), s: Math.sin(a), aspect: 0.68 + (i % 3) * 0.09 };
});

export function mountainMask(x: number, z: number): number {
  let b = Math.exp(-sqr((z - spineZ(x)) / 5400));
  b = Math.max(b, 0.95 * Math.exp(-sqr((z + 31000 - 4500 * Math.sin(x / 9500 + 2.0)) / 7500)));
  b = Math.max(b, Math.exp(-sqr((x - 30500 - 3500 * Math.sin(z / 8000 + 1.0)) / 5800)) * smoothstep(14000, 2000, z));
  b = Math.max(b, 0.9 * Math.exp(-sqr((x + 29000 - 3000 * Math.sin(z / 7000)) / 6200)) * smoothstep(10000, -2000, z));
  const mod = 0.52 + 0.48 * (noise(x / 7600 + 9, z / 7600 - 4) * 0.5 + 0.5);
  return smoothstep(0.18, 0.68, b * mod);
}

let peakSummit = 0;
function peakBoost(x: number, z: number): number {
  // Warp comum mantém os maciços coerentes; ruído local quebra o perfil radial de "cone".
  peakSummit = 0;
  const wx = x + 340 * noise(x / 2300 + 4.1, z / 2300 - 7.3);
  const wz = z + 340 * noise(x / 2300 - 9.7, z / 2300 + 2.6);
  let sum = 0, major = 0;
  for (let i = 0; i < PEAKS.length; i++) {
    const p = PEAKS[i], axis = PEAK_AXES[i];
    const dx = wx - p.x, dz = wz - p.z;
    const u = (dx * axis.c + dz * axis.s) / p.R;
    const v = (-dx * axis.s + dz * axis.c) / (p.R * axis.aspect);
    const q = u * u + v * v;
    if (q >= 9) continue;
    // Esta máscara estreita protege apenas o núcleo; a influência larga não fecha os vales.
    const summit = Math.exp(-q * 7);
    if (summit > peakSummit) peakSummit = summit;
    const broken = 1.08 + 0.24 * noise(u * 2.2 + i * 4.7, v * 2.2 - i * 3.1);
    const core = Math.exp(-q * broken);
    // Uma crista assimétrica liga o cume às apófises, sem produzir um domo liso.
    const rib = 0.24 * Math.exp(-(u * u * 0.7 + v * v * 5.5));
    const contribution = p.H * (core + rib);
    sum += contribution;
    if (contribution > major) major = contribution;
  }
  // Dominância do maciço principal evita a soma de gaussianas e os platôs entre picos.
  return major + 0.18 * (sum - major);
}

/** Distância ao eixo sinuoso de um vale; compartilhada pelo relevo e pelos nomes de região. */
export function valleyDistance(v: GlacialValleyDef, x: number, z: number): number {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const p of v.points) {
    if (p[0] < minX) minX = p[0];
    if (p[0] > maxX) maxX = p[0];
    if (p[1] < minZ) minZ = p[1];
    if (p[1] > maxZ) maxZ = p[1];
  }
  const margin = v.width * 2.5;
  if (x < minX - margin || x > maxX + margin || z < minZ - margin || z > maxZ + margin) return Infinity;

  const wx = x + v.width * 0.18 * noise(x / 1700 + v.seed, z / 1700 - v.seed);
  const wz = z + v.width * 0.18 * noise(x / 1700 - v.seed * 0.37, z / 1700 + v.seed * 0.61);
  let best = Infinity;
  for (let i = 0; i < v.points.length - 1; i++) {
    const a = v.points[i], b = v.points[i + 1];
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const len2 = dx * dx + dz * dz;
    const t = clamp(((wx - a[0]) * dx + (wz - a[1]) * dz) / len2, 0, 1);
    const ex = wx - (a[0] + dx * t), ez = wz - (a[1] + dz * t);
    const d2 = ex * ex + ez * ez;
    if (d2 < best) best = d2;
  }
  return Math.sqrt(best);
}

/** Montanhas: ridged multifractal C1-contínuo sem saturação de platô + vales glaciais abertos. */
function mountainHeight(x: number, z: number, minWL: number, M: number): number {
  const w1 = noise(x / 3400 + 5.5, z / 3400 - 2.2), w2 = noise(x / 3400 - 8.1, z / 3400 + 4.3);
  let X = (x + 560 * w1) / 5600, Y = (z + 560 * w2) / 5600;
  const MACRO = 5;
  const maxOct = 11;
  const exact = clamp(Math.log2(5600 / Math.max(minWL, 0.01)) + 1, MACRO, maxOct);
  const n = Math.ceil(exact);
  let amp = 1, macroSum = 0, detailSum = 0, dsx = 0, dsz = 0, low = 0;
  for (let i = 0; i < n; i++) {
    const v = noised(X, Y);
    const av = Math.sqrt(v * v + 0.008);
    const r = Math.max(0, 1 - av);
    const dr = -v / av;
    dsx += dr * nd[1] * 0.44;
    dsz += dr * nd[2] * 0.44;
    const erod = 1 / (1 + 0.34 * (dsx * dsx + dsz * dsz));
    if (i < MACRO) {
      macroSum += amp * r * r * erod;
      if (i === 1) low = macroSum / 1.5;
    } else {
      const octW = i === n - 1 && n < maxOct ? clamp(exact - (n - 1), 0, 1) : 1;
      detailSum += octW * amp * (r * r * erod - 0.16);
    }
    amp *= 0.5;
    const nx = 1.6 * X - 1.2 * Y + 3.7, ny = 1.2 * X + 1.6 * Y - 1.9;
    X = nx; Y = ny;
  }
  // Compressão suave (sem platô plano): valores altos continuam ganhando cristas.
  const raw = Math.max(0, macroSum / 1.9375 - 0.03);
  const shape = raw / (raw + 0.34);
  const peak = Math.pow(shape, 1.55);
  const boost = peakBoost(x, z);

  // Cristas alongadas e deformadas criam planos de profundidade entre os cumes. O comprimento
  // de onda pertence às cinco oitavas macro: não é uma camada de detalhe que some no LOD distante.
  const ridgeN = noise((x + 680 * w1) / 4700 + 12.7, (z + 520 * w2) / 2100 - 8.4);
  const ridge = Math.pow(Math.max(0, 1 - Math.abs(ridgeN)), 3.0);
  const ridgeH = M * 560 * ridge * (0.35 + 0.65 * peak) * smoothstep(0.08, 0.55, M);
  // O impulso conserva presença mesmo sobre um setor fractal baixo, mas continua esculpido por ele.
  const macroH = M * (180 + 2750 * peak) + ridgeH +
    boost * (0.5 + 0.5 * Math.pow(shape, 1.1)) * smoothstep(0.1, 0.5, M);
  const detailH = M * detailSum * 390 * (0.28 + 0.72 * shape);
  const hm = macroH + detailH;

  // Vales glaciais aleatórios cedem próximo aos cumes: antes eles apagavam alguns picos nomeados.
  const valleyBroad = fbm(x / 4200 + 2.3, z / 4200 - 1.7, 2) * 0.5 + 0.5;
  const valleyField = low * 0.42 + valleyBroad * 0.58;
  const summitGuard = smoothstep(0.2, 0.72, peakSummit);
  const V = smoothstep(0.54, 0.24, valleyField) * smoothstep(0.18, 0.5, M) * (1 - 0.9 * summitGuard);
  const hg = M * 240 + 28 * noise(x / 1200 + 3, z / 1200) + 6 * noise(x / 280, z / 280 + 4);
  let h = lerp(hm, hg, V * 0.85);
  S.glacier = V;

  // Corredores dirigidos formam vales em U e passagens contínuas. Distância e recorte macro não
  // mudam com o LOD; não há amostras extras por chunk nem sementes locais que criem costuras.
  for (const valley of GLACIAL_VALLEYS) {
    const d = valleyDistance(valley, x, z);
    const outer = valley.width * 1.85;
    if (d >= outer) continue;
    const t = clamp(d / outer, 0, 1);
    const w = (1 - smoothstep(valley.width * 0.48, outer, d)) * smoothstep(0.08, 0.45, M);
    const cut = w * (1 - 0.88 * summitGuard);
    if (cut <= 0) continue;
    const floor = valley.floor + 140 * t * t + 24 * noise(x / 1000 + valley.seed, z / 1000 - valley.seed);
    const target = Math.max(floor, h - valley.depth * (1 - 0.55 * t));
    h = lerp(h, target, cut * 0.96);
    if (cut > S.glacier) S.glacier = cut;
  }
  return h;
}

function plains(x: number, z: number, minWL: number): number {
  let h = 30 * fbm(x / 2600 + 1.3, z / 2600 - 7.7, octs(minWL, 2600, 5));
  if (minWL < 260) h += 5 * noise(x / 210 + 3, z / 230);
  // pequenos montes e depressões
  if (minWL < 120) {
    const m = Math.max(0, noise(x / 150 + 20, z / 150) - 0.3);
    h += 16 * m * m;
    const hl = Math.min(0, noise(x / 390 + 4, z / 390 + 9) + 0.25);
    h += 12 * hl;
  }
  const u = x * CW + z * SW, v = -x * SW + z * CW;
  if (minWL < 60) { // dunas de neve alinhadas ao vento
    const crest = 1 - Math.abs(noise(u / 230 + 5, v / 66 - 3));
    h += 1.9 * crest * crest;
  }
  if (minWL < 20) { // sastrugi
    const s = 1 - Math.abs(noise(u / 62 + 13, v / 12.5));
    h += 0.4 * s * s;
  }
  if (minWL < 8) h += 0.09 * noise(u / 6, v / 2.4);
  return h;
}

function crevasseCarve(x: number, z: number, wgt: number, minWL: number): number {
  if (wgt < 0.02 || minWL > 16) return 0;
  const lodW = smoothstep(16, 6, minWL);
  const wx = x + 38 * noise(x / 95, z / 95), wz = z + 38 * noise(x / 95 + 7, z / 95 + 3);
  const ca = 0.93, sa = 0.37;
  const u = wx * ca + wz * sa, v = -wx * sa + wz * ca;
  const n = Math.abs(noise(u / 320 + 3, v / 125 + 1.7));
  const w = 0.045 + 0.05 * (noise(u / 700, v / 210) * 0.5 + 0.5);
  if (n > w) return 0;
  const gate = smoothstep(-0.12, 0.14, noise(u / 210 + 9, v / 140 - 4));
  if (gate <= 0) return 0;
  const t = n / w;
  const c = 1 - smoothstep(0.62, 1.0, t);
  const depth = (14 + 46 * (noise(u / 90, v / 90) * 0.5 + 0.5)) * wgt * lodW;
  return depth * c * gate;
}

// ---------- crateras ----------
interface Crater { x: number; z: number; R: number; depth: number; s: number; id: number }
const GRID = 1800;
const bkey = (ix: number, iz: number) => (ix + 400) * 2000 + (iz + 400);
function bucketAdd<T>(map: Map<number, T[]>, x: number, z: number, r: number, item: T) {
  const x0 = Math.floor((x - r) / GRID), x1 = Math.floor((x + r) / GRID);
  const z0 = Math.floor((z - r) / GRID), z1 = Math.floor((z + r) / GRID);
  for (let ix = x0; ix <= x1; ix++) for (let iz = z0; iz <= z1; iz++) {
    const k = bkey(ix, iz);
    const a = map.get(k);
    if (a) a.push(item); else map.set(k, [item]);
  }
}

export const CRATERS: Crater[] = [];
const craterBucket = new Map<number, Crater[]>();
(function buildCraters() {
  const rng = mulberry32(777);
  HAND_CRATERS.forEach((c, i) => CRATERS.push({ ...c, s: rng() * 50, id: i }));
  const CELL = 3600;
  for (let ix = -14; ix <= 14; ix++) for (let iz = -12; iz <= 12; iz++) {
    const r1 = rng(), r2 = rng(), r3 = rng(), r4 = rng(), r5 = rng();
    if (r1 > 0.42) continue;
    const x = (ix + 0.15 + 0.7 * r2) * CELL, z = (iz + 0.15 + 0.7 * r3) * CELL;
    const R = 70 + r4 * r4 * 330, depth = R * (0.1 + 0.14 * r5);
    if (coastZ(x) - z < 5200) continue;
    if (mountainMask(x, z) > 0.1) continue;
    if (Math.hypot(x - 150, z - 5200) < 1500) continue;
    if (Math.hypot(x - ZONE_C.x, z - ZONE_C.z) < ZONE_C.r * 1.1) continue;
    let ok = true;
    for (const o of CRATERS) if (Math.hypot(o.x - x, o.z - z) < o.R + R + 500) { ok = false; break; }
    for (const l of LAKE_DEFS) if (Math.hypot(l.x - x, l.z - z) < l.R * 3 + R) { ok = false; break; }
    if (ok) CRATERS.push({ x, z, R, depth, s: rng() * 50, id: CRATERS.length });
  }
  for (const c of CRATERS) bucketAdd(craterBucket, c.x, c.z, c.R * 2.3, c);
})();

function craterDelta(x: number, z: number, c: Crater, minWL: number): number {
  const dx = x - c.x, dz = z - c.z;
  const r2 = dx * dx + dz * dz;
  const lim = c.R * 2.2;
  if (r2 > lim * lim) return 0;
  const r = Math.sqrt(r2);
  const ca = dx / (r + 1e-6), sa = dz / (r + 1e-6);
  const wob = 1 + 0.17 * noise(ca * 1.4 + c.s, sa * 1.4 + c.s * 0.7) + 0.07 * noise(ca * 4 + c.s * 2, sa * 4 - c.s);
  const rr = r / (c.R * wob);
  let bowl = 0;
  if (rr < 1) {
    const t = smoothstep(1.0, 0.42, rr);
    bowl = -c.depth * Math.pow(t, 0.85);
    if (minWL < 30) bowl += 0.025 * c.depth * noise(x / 18, z / 18) * t; // blocos e terraços no fundo
  }
  const rimMod = 0.65 + 0.7 * (noise(ca * 2.5 + c.s * 3, sa * 2.5) * 0.5 + 0.5);
  const rim = c.depth * 0.17 * rimMod * Math.exp(-sqr((rr - 1.05) / 0.17));
  const apron = c.depth * 0.06 * Math.exp(-sqr((rr - 1.4) / 0.4));
  const inside = 1 - smoothstep(0.75, 1.15, rr);
  if (inside > S.crater) { S.crater = inside; S.craterId = c.id; }
  return bowl + rim + apron;
}

// ---------- ilhas / mar ----------
function seabed(d: number) { return -90 - 140 * smoothstep(0, -2500, d); }

export function baseHeight(x: number, z: number, minWL: number): number {
  S.mount = 0; S.glacier = 0; S.carve = 0; S.iceWall = 0; S.crater = 0; S.shelf = 0;
  S.rocky = 0; S.lake = 0; S.ice = 0; S.coastal = 0; S.craterId = -1;
  const cz = coastZ(x);
  const d = cz - z;
  S.d = d;
  S.coastal = smoothstep(9000, 800, d);
  const shelfW = smoothstep(-5500, 4500, x);
  let h = 24 + smoothstep(2500, 42000, d) * 430;

  const M = d > 3500 ? mountainMask(x, z) : 0;
  S.mount = M;
  h += (1 - 0.8 * M) * plains(x, z, minWL);
  let crevW = 0;
  if (M > 0.004) {
    h += mountainHeight(x, z, minWL, M);
    crevW = S.glacier * 0.55 * smoothstep(0.2, 0.5, M);
    S.ice = S.glacier;
  }

  // costa rochosa a oeste (península): colinas de rocha + enseadas
  const rockyW = (1 - shelfW) * smoothstep(-400, 500, d) * (1 - smoothstep(3000, 9500, d));
  if (rockyW > 0.005) {
    S.rocky = rockyW;
    const n = octs(minWL, 1100, 7);
    let X = x / 1100 + 20, Y = z / 1100 - 9, a = 1, r = 0, nn = 0;
    for (let i = 0; i < n; i++) {
      const v = 1 - Math.abs(noise(X, Y));
      r += a * v * v; nn += a; a *= 0.5;
      const nx = 1.7 * X - 1.1 * Y, ny = 1.1 * X + 1.7 * Y; X = nx; Y = ny;
    }
    h += rockyW * (270 * Math.pow(clamp((r / nn - 0.1) / 0.7, 0, 1), 1.6) + 14);
  }

  // plataforma de gelo a leste
  const shelfZone = shelfW * smoothstep(-80, 30, d) * (1 - smoothstep(3600, 6400, d));
  if (shelfZone > 0.002) {
    S.shelf = shelfZone;
    let sh = 22 + 2.2 * noise(x / 1700, z / 1700);
    if (minWL < 90) { const pr = 1 - Math.abs(noise(x / 500 + 2, z / 150 - 3)); sh += 3.4 * pr * pr * pr; }
    if (minWL < 16) sh += 0.4 * noise(x / 9, z / 4);
    h = lerp(h, sh, shelfZone);
    crevW = Math.max(crevW, 0.5 * shelfZone * smoothstep(1100, 0, d));
    S.iceWall = Math.max(S.iceWall, shelfZone * smoothstep(60, 0, d));
    S.ice = Math.max(S.ice, shelfZone * 0.35);
  }

  // Região C — penhascos e abismos de gelo
  const rcx = x - ZONE_C.x, rcz = z - ZONE_C.z;
  const rc = Math.sqrt(rcx * rcx + rcz * rcz) / ZONE_C.r;
  if (rc < 1.2) {
    const zw = (1 - smoothstep(0.5, 1.1, rc)) * (0.75 + 0.25 * noise(x / 900, z / 900));
    S.ice = Math.max(S.ice, zw * 0.85);
    crevW = Math.max(crevW, zw);
    // Grande Degrau de Gelo (escarpa)
    const z0 = ZONE_C.z + 600 + 380 * Math.sin(x / 640 + 1) + 250 * noise(x / 240 + 5, 1.3) + 24 * noise(x / 40, 7);
    const wx = smoothstep(3800, 5000, x) * smoothstep(10400, 9000, x);
    if (wx > 0.001) {
      const t = smoothstep(z0 - 8, z0 + 8, z) * (1 - smoothstep(z0 + 1500, z0 + 3600, z));
      let drop = 96 * wx * t;
      if (minWL < 20) drop += 4 * wx * t * Math.sin(t * 38) * smoothstep(0.1, 0.5, t) * (1 - smoothstep(0.5, 0.95, t)); // terraços
      h -= drop;
      S.iceWall = Math.max(S.iceWall, wx * (1 - smoothstep(0, 34, Math.abs(z - z0))));
    }
    // abismos com pontes de gelo
    let rift = 0;
    for (let i = 0; i < RIFTS.length; i++) {
      const r = RIFTS[i];
      const vx = r.x2 - r.x1, vz = r.z2 - r.z1;
      const len2 = vx * vx + vz * vz;
      const s = ((x - r.x1) * vx + (z - r.z1) * vz) / len2;
      if (s < -0.06 || s > 1.06) continue;
      const sc = clamp(s, 0, 1);
      const len = Math.sqrt(len2);
      let dist = Math.hypot(x - (r.x1 + vx * sc), z - (r.z1 + vz * sc));
      if (dist > r.w * 2.4) continue;
      const taper = 0.3 + 0.7 * smoothstep(0, 0.16, sc) * smoothstep(1, 0.84, sc);
      const half = r.w * 0.5 * (1 + 0.38 * noise(sc * len / 70 + r.id * 7, 0.3)) * taper;
      dist += 1.8 * noise(x / 13, z / 13);
      const t = dist / Math.max(half, 0.5);
      let c = 1 - smoothstep(0.8, 1.12, t);
      if (c <= 0) continue;
      let gate = 1;
      for (let b = 0; b < r.bridges.length; b++) gate *= smoothstep(r.bw * 0.45, r.bw * 1.0, Math.abs(s - r.bridges[b]) * len);
      c *= gate;
      if (c <= 0) continue;
      const dep = r.depth * (0.85 + 0.15 * noise(x / 27, z / 27)) * taper;
      rift = Math.max(rift, dep * c);
      S.iceWall = Math.max(S.iceWall, clamp(c * 5, 0, 1));
    }
    if (rift > 0) { h -= rift; S.carve = rift; }
  }
  const cv = crevasseCarve(x, z, crevW, minWL);
  if (cv > 0) { h -= cv; S.carve = Math.max(S.carve, cv); S.iceWall = Math.max(S.iceWall, clamp(cv / 6, 0, 1)); }

  // crateras
  const cl = craterBucket.get(bkey(Math.floor(x / GRID), Math.floor(z / GRID)));
  if (cl) for (let i = 0; i < cl.length; i++) h += craterDelta(x, z, cl[i], minWL);

  // costa: penhasco de plataforma / encosta rochosa / ilhotas
  if (d < 40) {
    const w = lerp(15, 240, clamp(S.rocky * 1.6, 0, 1));
    const t = smoothstep(0, -w, d);
    let hs = seabed(d);
    if (d < 0 && d > -4500 && shelfW < 0.75) {
      const i = noise(x / 850 + 11, z / 850 - 5) - 0.22;
      if (i > 0) hs = Math.max(hs, 190 * Math.pow(i, 0.9) * smoothstep(-4500, -500, d) * (1 - shelfW) - 4 + 10 * noise(x / 40, z / 40));
    }
    h = lerp(h, hs, t);
    if (hs > h) h = hs;
  }
  return h;
}

// ---------- lagos ----------
export interface Lake extends LakeDef {
  level: number; ax: number; ay: number; cr: number; sr: number; half: number;
}
export const LAKES: Lake[] = [];
const lakeBucket = new Map<number, Lake[]>();

export function lakeD(l: Lake, x: number, z: number): number {
  const dx = x - l.x, dz = z - l.z;
  const u = (dx * l.cr + dz * l.sr) / l.ax, v = (-dx * l.sr + dz * l.cr) / l.ay;
  const r = Math.sqrt(u * u + v * v);
  if (r < 1e-3) return 0;
  const ca = u / r, sa = v / r;
  const wob = 1 + 0.2 * noise(ca * 1.3 + l.seed, sa * 1.3 + l.seed * 0.4) + 0.08 * noise(ca * 3.4 + l.seed * 2, sa * 3.4 - l.seed);
  return r / (l.R * wob);
}

(function buildLakes() {
  for (const def of LAKE_DEFS) {
    const l: Lake = { ...def, level: 0, ax: def.ar, ay: 1, cr: Math.cos(def.rot), sr: Math.sin(def.rot), half: def.R * def.ar * 1.5 };
    // nível da superfície: média/mínimo do anel de terreno ao redor
    let sum = 0, mn = 1e9;
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      const lx = Math.cos(a) * l.R * 0.85 * l.ax, lz = Math.sin(a) * l.R * 0.85 * l.ay;
      const x = l.x + lx * l.cr - lz * l.sr, z = l.z + lx * l.sr + lz * l.cr;
      const h = baseHeight(x, z, 60);
      sum += h; mn = Math.min(mn, h);
    }
    l.level = lerp(sum / 16, mn, 0.5) - 0.5;
    LAKES.push(l);
    bucketAdd(lakeBucket, l.x, l.z, l.half * 1.9, l);
  }
})();

export function lakesNear(x: number, z: number): Lake[] | undefined {
  return lakeBucket.get(bkey(Math.floor(x / GRID), Math.floor(z / GRID)));
}

function lakeAdjust(x: number, z: number, h0: number): number {
  const arr = lakeBucket.get(bkey(Math.floor(x / GRID), Math.floor(z / GRID)));
  if (!arr) return h0;
  let h = h0;
  for (let i = 0; i < arr.length; i++) {
    const l = arr[i];
    const d = lakeD(l, x, z);
    if (d > 1.9) continue;
    const w = smoothstep(1.9, 1.15, d);
    let target: number;
    if (d <= 1) {
      const t = 1 - d * d;
      target = l.level - l.depth * Math.pow(t, 0.8) - 0.25 * noise(x / 21, z / 21) * (1 - t);
    } else {
      target = l.level + l.bank * smoothstep(1.0, 1.5, d) + 0.35 * noise(x / 30, z / 30);
    }
    h = lerp(h, target, w);
    S.lake = Math.max(S.lake, smoothstep(1.12, 0.92, d));
    if (d < 1.6) { S.carve = 0; S.iceWall *= 1 - w; }
  }
  return h;
}

/** Altura completa do terreno (m). Preenche S com máscaras da região. */
export function sampleHeight(x: number, z: number, minWL = 1): number {
  return lakeAdjust(x, z, baseHeight(x, z, minWL));
}

/** Normal do terreno por diferenças centrais. */
export function terrainNormal(x: number, z: number, eps: number, out: { x: number; y: number; z: number }) {
  const mw = eps * 2;
  const hl = sampleHeight(x - eps, z, mw), hr = sampleHeight(x + eps, z, mw);
  const hd = sampleHeight(x, z - eps, mw), hu = sampleHeight(x, z + eps, mw);
  const nx = hl - hr, nz = hd - hu, ny = 2 * eps;
  const l = Math.hypot(nx, ny, nz);
  out.x = nx / l; out.y = ny / l; out.z = nz / l;
}
