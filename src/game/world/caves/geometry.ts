import * as THREE from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { clamp, mulberry32, noise, smoothstep } from "../../core/noise";
import { ceilingAt, sampleCaveNode, type CaveNode, type PreparedCave } from "./definitions";

export type CaveLod = "high" | "low";

function profile(cave: PreparedCave, node: CaveNode, angle: number, outer: boolean) {
  const c = Math.cos(angle), s = Math.sin(angle);
  const seed = cave.def.seed;
  const coarse = noise(node.s * 0.19 + seed + c * 1.3, s * 1.7 - seed) * 0.19;
  const fine = noise(node.s * 0.63 - seed + s * 2.1, c * 2.7 + seed) * 0.065;
  const bump = coarse + fine;
  const vertical01 = Math.max(0, (s + 0.38) / 1.38);
  if (outer) {
    const lateral = c * (node.width + 2.1 + bump * 1.8);
    return {
      lateral,
      y: node.y - 0.68 + vertical01 * (node.height + 1.55 + bump),
      open: 1,
      ao: 0.98,
      wet: 0.04,
    };
  }
  return {
    lateral: c * (node.width + bump),
    y: node.y + vertical01 * Math.max(2.5, node.height + bump),
    open: 1 - smoothstep(0, 10, node.s),
    ao: clamp(0.32 + (1 - smoothstep(0, 12, node.s)) * 0.52 + (1 - vertical01) * 0.12, 0.25, 0.96),
    wet: cave.def.kind === "rock" ? clamp(0.28 + smoothstep(0, 14, node.s) * 0.57 + fine, 0, 0.94) : 0,
  };
}

/** Malha fechada de afloramento/serac com superfície externa, túnel interno, bocas e câmara. */
export function buildCaveShell(cave: PreparedCave, lod: CaveLod): THREE.BufferGeometry {
  const radial = lod === "high" ? 48 : 18;
  const rings = lod === "high" ? Math.ceil(cave.def.length * 1.35) : Math.ceil(cave.def.length / 3.5);
  const stride = radial + 1;
  const sideVertices = (rings + 1) * stride;
  const positions: number[] = [];
  const caveData: number[] = [];
  const indices: number[] = [];

  for (let outer = 1; outer >= 0; outer--) {
    for (let j = 0; j <= rings; j++) {
      const s = cave.def.length * j / rings;
      const node = sampleCaveNode(cave, s);
      for (let k = 0; k <= radial; k++) {
        const angle = k / radial * Math.PI * 2;
        const p = profile(cave, node, angle, outer === 1);
        positions.push(node.x + node.rightX * p.lateral, p.y, node.z + node.rightZ * p.lateral);
        const variation = noise(node.s * 0.12 + cave.def.seed, k / radial * 4.0) * 0.5 + 0.5;
        caveData.push(p.ao, p.wet, p.open, variation);
      }
    }
  }

  for (let side = 0; side < 2; side++) {
    const base = side * sideVertices;
    const outer = side === 0;
    for (let j = 0; j < rings; j++) for (let k = 0; k < radial; k++) {
      const a = base + j * stride + k;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      if (outer) indices.push(a, c, b, b, c, d);
      else indices.push(a, b, c, b, d, c);
    }
  }

  const innerBase = sideVertices;
  // Espessura visível da boca.
  for (let k = 0; k < radial; k++) {
    const o = k, i = innerBase + k;
    indices.push(i, o, i + 1, i + 1, o, o + 1);
  }
  // Fechamento traseiro da câmara e contracapa externa.
  const lastOuter = rings * stride;
  const lastInner = innerBase + rings * stride;
  const end = sampleCaveNode(cave, cave.def.length);
  const outerCenter = positions.length / 3;
  positions.push(end.x, end.y + end.height * 0.42, end.z);
  caveData.push(0.98, 0.04, 1, 0.5);
  const innerCenter = positions.length / 3;
  positions.push(end.x, end.y + end.height * 0.42, end.z);
  caveData.push(0.38, cave.def.kind === "rock" ? 0.82 : 0, 0, 0.5);
  for (let k = 0; k < radial; k++) {
    indices.push(innerCenter, lastInner + k, lastInner + k + 1);
    indices.push(outerCenter, lastOuter + k + 1, lastOuter + k);
    indices.push(lastInner + k, lastOuter + k + 1, lastInner + k + 1);
    indices.push(lastInner + k, lastOuter + k, lastOuter + k + 1);
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute("aCave", new THREE.Float32BufferAttribute(caveData, 4));
  g.setIndex(indices);
  const welded = mergeVertices(g, 1e-4);
  if (welded !== g) g.dispose();
  welded.computeVertexNormals();
  welded.computeBoundingBox();
  welded.computeBoundingSphere();
  return welded;
}

export function buildStalactiteGeometry(): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(0.78, 0.018, 1, 14, 7, false);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n = noise(x * 3.7 + y * 2.2, z * 3.7 - y * 1.3) * 0.08;
    p.setXYZ(i, x * (1 + n), y, z * (1 + n));
  }
  g.computeVertexNormals();
  return g;
}

export interface StalactitePlacement {
  x: number;
  y: number;
  z: number;
  radius: number;
  length: number;
  tiltX: number;
  tiltZ: number;
  tipY: number;
  floorY: number;
  phase: number;
  speed: number;
}

export function stalactitePlacements(cave: PreparedCave): StalactitePlacement[] {
  const rng = mulberry32(Math.floor(cave.def.seed * 1000));
  const out: StalactitePlacement[] = [];
  const count = cave.def.kind === "rock" ? 62 : 78;
  for (let i = 0; i < count; i++) {
    const s = 3 + rng() * (cave.def.length - 4.5);
    const node = sampleCaveNode(cave, s);
    const lateral = (rng() * 2 - 1) * node.width * 0.68;
    const fakeLocation = { ...node, cave, lateral, centerX: node.x, centerZ: node.z, openness: 0, distanceToAxis: 0 };
    const ceiling = ceilingAt(fakeLocation, lateral);
    const length = 0.22 + Math.pow(rng(), 1.7) * (cave.def.kind === "ice" ? 1.5 : 1.05);
    const radius = 0.035 + rng() * 0.105;
    const x = node.x + node.rightX * lateral;
    const z = node.z + node.rightZ * lateral;
    out.push({
      x, y: ceiling - length * 0.5 - 0.035, z,
      radius, length,
      tiltX: (rng() - 0.5) * 0.12,
      tiltZ: (rng() - 0.5) * 0.12,
      tipY: ceiling - length - 0.035,
      floorY: node.y,
      phase: rng(),
      speed: 0.42 + rng() * 0.65,
    });
  }
  return out;
}

/** Três poças rasas na câmara rochosa; recortes naturais ocorrem onde o piso as intersecta. */
export function buildPoolGeometry(cave: PreparedCave): THREE.BufferGeometry {
  const positions: number[] = [], normals: number[] = [], uv: number[] = [], indices: number[] = [];
  const pools = [
    { s: 0.58, side: -0.35, r: 1.0 },
    { s: 0.72, side: 0.55, r: 1.55 },
    { s: 0.82, side: -0.75, r: 0.85 },
  ];
  for (const pool of pools) {
    const node = sampleCaveNode(cave, cave.def.length * pool.s);
    const cx = node.x + node.rightX * pool.side;
    const cz = node.z + node.rightZ * pool.side;
    const y = node.y + 0.035;
    const center = positions.length / 3;
    positions.push(cx, y, cz); normals.push(0, 1, 0); uv.push(0.5, 0.5);
    const segments = 40;
    for (let k = 0; k <= segments; k++) {
      const a = k / segments * Math.PI * 2;
      const wobble = 0.86 + 0.12 * Math.sin(a * 3 + cave.def.seed) + 0.06 * Math.sin(a * 7);
      const lx = Math.cos(a) * pool.r * wobble;
      const lz = Math.sin(a) * pool.r * 0.65 * wobble;
      positions.push(cx + lx, y, cz + lz);
      normals.push(0, 1, 0);
      uv.push(0.5 + lx / (pool.r * 2), 0.5 + lz / (pool.r * 1.3));
      if (k < segments) indices.push(center, center + k + 2, center + k + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(indices);
  g.computeBoundingSphere();
  return g;
}
