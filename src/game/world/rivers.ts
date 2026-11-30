// RIOS — ribbons independentes, determinísticos e apoiados no heightfield existente.
// Não esculpem o terreno e não participam da física até o integrador consumir query().
import * as THREE from "three";
import { sampleHeight } from "./heightfield";
import { clamp, lerp, noise, smoothstep } from "../core/noise";
import { createRiverMaterial } from "./waterMaterials";

export interface RiverDefinition {
  id: string;
  name: string;
  /** Controle em coordenadas mundiais [x,z], montante → jusante. */
  points: readonly (readonly [number, number])[];
  /** Meia-largura média da água, em metros. */
  width: number;
  /** Lâmina média acima do leito atual; não altera sampleHeight. */
  depth: number;
  seed: number;
}

// As duas linhas foram sondadas no relevo real: predominância de descida e nenhum lago cruzado.
export const RIVER_DEFS: readonly RiverDefinition[] = [
  {
    id: "espelho-flow", name: "Fluxo do Espelho", width: 10, depth: 0.42, seed: 17.3,
    points: [[3400, 1600], [3900, 2800], [4500, 4300], [5100, 6000], [5600, 7800]],
  },
  {
    id: "degelo-flow", name: "Fluxo do Degelo", width: 8, depth: 0.34, seed: 41.7,
    points: [[-5900, 300], [-5500, 1400], [-5100, 2700], [-4700, 4000], [-4300, 5400]],
  },
];

interface RiverSample {
  x: number; z: number; ground: number; level: number; width: number;
  fx: number; fz: number;
}

interface RiverSegment {
  river: RiverRuntime;
  ax: number; az: number; ay: number; aw: number;
  bx: number; bz: number; by: number; bw: number;
  fx: number; fz: number; fy: number; length: number; index: number;
}

export interface RiverHit {
  river: RiverRuntime;
  /** Distância perpendicular ao eixo, em metros. */
  d: number;
  width: number;
  level: number;
  terrainH: number;
  depth: number;
  flowX: number;
  flowY: number;
  flowZ: number;
  /** Amostra contínua ao longo do curso; útil para deriva/partículas. */
  t: number;
}

export class RiverRuntime {
  readonly samples: RiverSample[] = [];
  mesh!: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  constructor(public readonly def: RiverDefinition) {}
}

const ACROSS = [-1.65, -1.22, -1.0, -0.65, 0, 0.65, 1.0, 1.22, 1.65] as const;
const CELL = 256;
const cellKey = (x: number, z: number) => `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;

export class RiverSystem {
  readonly group = new THREE.Group();
  readonly rivers: RiverRuntime[] = [];
  /** Distância do centro do bounding sphere além da qual o curso é ocultado. */
  visibilityRange = 26000;
  private readonly byId = new Map<string, RiverRuntime>();
  private readonly grid = new Map<string, RiverSegment[]>();
  private readonly material: THREE.ShaderMaterial;

  constructor(defs: readonly RiverDefinition[] = RIVER_DEFS) {
    this.group.name = "rivers";
    this.material = createRiverMaterial();
    for (const def of defs) {
      const river = new RiverRuntime(def);
      this.rivers.push(river);
      this.byId.set(def.id, river);
      this.buildRiver(river);
      this.group.add(river.mesh);
    }
  }

  get(id: string): RiverRuntime | undefined { return this.byId.get(id); }

  private buildRiver(river: RiverRuntime): void {
    const def = river.def;
    const curve = new THREE.CatmullRomCurve3(
      def.points.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, "centripetal",
    );
    const segments = Math.max(48, Math.ceil(curve.getLength() / 28));
    const centers = curve.getSpacedPoints(segments);
    const samples = river.samples;

    for (let i = 0; i <= segments; i++) {
      const p = centers[i];
      const before = centers[Math.max(0, i - 1)], after = centers[Math.min(segments, i + 1)];
      const dx = after.x - before.x, dz = after.z - before.z;
      const invLen = 1 / Math.max(Math.hypot(dx, dz), 1e-5);
      const ground = sampleHeight(p.x, p.z, 3);
      const variation = noise(p.x / 370 + def.seed, p.z / 370) * 0.5 + 0.5;
      const width = def.width * (0.84 + variation * 0.34);
      const depth = def.depth * (0.82 + variation * 0.42);
      samples.push({ x: p.x, z: p.z, ground, level: ground + depth, width, fx: dx * invLen, fz: dz * invLen });
    }

    // Suaviza apenas a superfície, preservando ao menos 12 cm sobre o leito real.
    const rawLevels = samples.map((s) => s.level);
    for (let i = 1; i < segments; i++) {
      const smooth = rawLevels[i - 1] * 0.22 + rawLevels[i] * 0.56 + rawLevels[i + 1] * 0.22;
      samples[i].level = Math.max(smooth, samples[i].ground + 0.12);
    }

    const positions: number[] = [], indices: number[] = [];
    const acrossAttr: number[] = [], depthAttr: number[] = [], slopeAttr: number[] = [], flowAttr: number[] = [];
    for (let i = 0; i <= segments; i++) {
      const s = samples[i];
      const prev = samples[Math.max(0, i - 1)], next = samples[Math.min(segments, i + 1)];
      const run = Math.max(Math.hypot(next.x - prev.x, next.z - prev.z), 1);
      const slope = clamp(Math.abs(next.level - prev.level) / run, 0, 1);
      const sx = -s.fz, sz = s.fx;
      for (const a of ACROSS) {
        const offset = a * s.width;
        const x = s.x + sx * offset, z = s.z + sz * offset;
        let y = s.level;
        if (Math.abs(a) > 1) {
          const bankH = sampleHeight(x, z, 4) + 0.035;
          const t = smoothstep(1, 1.65, Math.abs(a));
          y = lerp(s.level, bankH, t);
        }
        positions.push(x, y, z);
        acrossAttr.push(a);
        depthAttr.push(Math.abs(a) <= 1 ? Math.max(0, s.level - s.ground) : 0);
        slopeAttr.push(slope);
        flowAttr.push(s.fx, s.fz);
      }
      if (i === segments) continue;
      const a = samples[i], b = samples[i + 1];
      const len = Math.max(Math.hypot(b.x - a.x, b.z - a.z), 1e-4);
      const segment: RiverSegment = {
        river, ax: a.x, az: a.z, ay: a.level, aw: a.width,
        bx: b.x, bz: b.z, by: b.level, bw: b.width,
        fx: (b.x - a.x) / len, fz: (b.z - a.z) / len,
        fy: (b.level - a.level) / len, length: len, index: i,
      };
      this.indexSegment(segment);
    }

    const row = ACROSS.length;
    for (let i = 0; i < segments; i++) for (let j = 0; j < row - 1; j++) {
      const a = i * row + j, b = a + row;
      indices.push(a, a + 1, b, a + 1, b + 1, b);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("aAcross", new THREE.Float32BufferAttribute(acrossAttr, 1));
    geometry.setAttribute("aDepth", new THREE.Float32BufferAttribute(depthAttr, 1));
    geometry.setAttribute("aSlope", new THREE.Float32BufferAttribute(slopeAttr, 1));
    geometry.setAttribute("aFlowDir", new THREE.Float32BufferAttribute(flowAttr, 2));
    geometry.setIndex(indices);
    geometry.computeBoundingSphere();
    river.mesh = new THREE.Mesh(geometry, this.material);
    river.mesh.name = `river:${def.id}`;
    river.mesh.renderOrder = 2;
  }

  private indexSegment(segment: RiverSegment): void {
    const margin = Math.max(segment.aw, segment.bw) * 1.05;
    const x0 = Math.floor((Math.min(segment.ax, segment.bx) - margin) / CELL);
    const x1 = Math.floor((Math.max(segment.ax, segment.bx) + margin) / CELL);
    const z0 = Math.floor((Math.min(segment.az, segment.bz) - margin) / CELL);
    const z1 = Math.floor((Math.max(segment.az, segment.bz) + margin) / CELL);
    for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
      const key = `${x},${z}`;
      const bucket = this.grid.get(key);
      if (bucket) bucket.push(segment); else this.grid.set(key, [segment]);
    }
  }

  /** Consulta opcional de física/gameplay; retorna null fora da faixa de água. */
  query(x: number, z: number): RiverHit | null {
    const candidates = this.grid.get(cellKey(x, z));
    if (!candidates) return null;
    let best: RiverSegment | null = null, bestT = 0, bestD = 0, bestScore = Infinity;
    for (const s of candidates) {
      const vx = s.bx - s.ax, vz = s.bz - s.az;
      const t = clamp(((x - s.ax) * vx + (z - s.az) * vz) / (s.length * s.length), 0, 1);
      const px = s.ax + vx * t, pz = s.az + vz * t;
      const d = Math.hypot(x - px, z - pz);
      const width = lerp(s.aw, s.bw, t);
      if (d > width || d / width >= bestScore) continue;
      best = s; bestT = t; bestD = d; bestScore = d / width;
    }
    if (!best) return null;
    const level = lerp(best.ay, best.by, bestT);
    const terrainH = sampleHeight(x, z, 0.7);
    return {
      river: best.river, d: bestD, width: lerp(best.aw, best.bw, bestT), level, terrainH,
      depth: Math.max(0, level - terrainH), flowX: best.fx, flowY: best.fy, flowZ: best.fz,
      t: best.index + bestT,
    };
  }

  /** Atualização barata: tempo/vento são globais; aqui só há culling por distância. */
  update(cam: THREE.Vector3, range = this.visibilityRange): void {
    for (const river of this.rivers) {
      const sphere = river.mesh.geometry.boundingSphere;
      if (!sphere) continue;
      const limit = Math.max(0, range) + sphere.radius;
      river.mesh.visible = cam.distanceToSquared(sphere.center) <= limit * limit;
    }
  }

  dispose(): void {
    for (const river of this.rivers) river.mesh.geometry.dispose();
    this.material.dispose();
    this.grid.clear();
  }
}
