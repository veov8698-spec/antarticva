import { clamp, smoothstep } from "../../core/noise";
import { coastZ, sampleHeight } from "../heightfield";

export type CaveKind = "rock" | "ice";

export interface CaveDefinition {
  id: string;
  name: string;
  kind: CaveKind;
  x: number;
  z: number;
  yaw: number;
  length: number;
  halfWidth: number;
  height: number;
  curve: number;
  seed: number;
}

export interface CaveNode {
  s: number;
  x: number;
  y: number;
  z: number;
  rightX: number;
  rightZ: number;
  width: number;
  outerWidth: number;
  height: number;
  roofY: number;
}

export interface PreparedCave {
  def: CaveDefinition;
  nodes: CaveNode[];
}

export interface CaveLocation extends CaveNode {
  cave: PreparedCave;
  lateral: number;
  centerX: number;
  centerZ: number;
  openness: number;
  distanceToAxis: number;
}

const chamber = (s: number, length: number) => {
  const t = (s / length - 0.72) / 0.16;
  return Math.exp(-t * t);
};

function rawCenter(def: CaveDefinition, s: number) {
  const t = s / def.length;
  const side = def.curve * Math.sin(t * Math.PI * 1.35) + 0.35 * Math.sin(t * Math.PI * 3.0);
  const fx = -Math.sin(def.yaw), fz = -Math.cos(def.yaw);
  const rx = Math.cos(def.yaw), rz = -Math.sin(def.yaw);
  return {
    x: def.x + fx * s + rx * side,
    z: def.z + fz * s + rz * side,
  };
}

function dimensions(def: CaveDefinition, s: number) {
  const ch = chamber(s, def.length);
  const mouth = Math.exp(-s / 5.5);
  return {
    width: def.halfWidth + ch * 2.25 + mouth * 0.28,
    height: def.height + ch * 1.55 + mouth * 0.2,
  };
}

export function prepareCave(def: CaveDefinition): PreparedCave {
  const nodes: CaveNode[] = [];
  const count = Math.ceil(def.length);
  for (let i = 0; i <= count; i++) {
    const s = Math.min(def.length, i * def.length / count);
    const p = rawCenter(def, s);
    const before = rawCenter(def, Math.max(0, s - 0.25));
    const after = rawCenter(def, Math.min(def.length, s + 0.25));
    const dx = after.x - before.x, dz = after.z - before.z;
    const dl = Math.hypot(dx, dz) || 1;
    const fx = dx / dl, fz = dz / dl;
    const dim = dimensions(def, s);
    // O piso permanece acima do heightfield: a caverna é um afloramento/serac local,
    // não uma escavação booleana do terreno global.
    const y = sampleHeight(p.x, p.z, 1.5) + 0.18;
    nodes.push({
      s, x: p.x, y, z: p.z,
      rightX: -fz, rightZ: fx,
      width: dim.width,
      outerWidth: dim.width + 2.1,
      height: dim.height,
      roofY: y + dim.height + 1.55,
    });
  }
  return { def, nodes };
}

function rockyCoastEntrance() {
  const x = -17500;
  let z = coastZ(x) - 2500;
  for (let i = 0; i < 200; i++) {
    const h = sampleHeight(x, z, 6);
    if (h < 55 && h > 8) break;
    z += 15;
  }
  return { x, z: z - 30 };
}

/** Exatamente dois sítios dirigidos; nenhum espalhamento procedural por montanhas. */
export function buildCaveDefinitions(): PreparedCave[] {
  const rock = rockyCoastEntrance();
  return [
    prepareCave({
      id: "wet_rock_coast",
      name: "Gruta Úmida da Costa Rochosa",
      kind: "rock",
      x: rock.x,
      z: rock.z,
      yaw: Math.PI * 0.5,
      length: 42,
      halfWidth: 1.8,
      height: 3.25,
      curve: 3.2,
      seed: 31.7,
    }),
    prepareCave({
      id: "blue_ice_shelf",
      name: "Caverna Azul da Plataforma",
      kind: "ice",
      x: 9000,
      z: coastZ(9000) - 260,
      yaw: 0,
      length: 38,
      halfWidth: 1.7,
      height: 3.1,
      curve: 2.15,
      seed: 73.1,
    }),
  ];
}

export function sampleCaveNode(cave: PreparedCave, s: number): CaveNode {
  const nodes = cave.nodes;
  const q = clamp(s / cave.def.length, 0, 1) * (nodes.length - 1);
  const i = Math.min(nodes.length - 2, Math.floor(q));
  const f = clamp(q - i, 0, 1);
  const a = nodes[i], b = nodes[i + 1];
  return {
    s,
    x: a.x + (b.x - a.x) * f,
    y: a.y + (b.y - a.y) * f,
    z: a.z + (b.z - a.z) * f,
    rightX: a.rightX + (b.rightX - a.rightX) * f,
    rightZ: a.rightZ + (b.rightZ - a.rightZ) * f,
    width: a.width + (b.width - a.width) * f,
    outerWidth: a.outerWidth + (b.outerWidth - a.outerWidth) * f,
    height: a.height + (b.height - a.height) * f,
    roofY: a.roofY + (b.roofY - a.roofY) * f,
  };
}

export function locateCave(cave: PreparedCave, x: number, z: number): CaveLocation | null {
  let best = Infinity;
  let result: CaveLocation | null = null;
  const nodes = cave.nodes;
  for (let i = 0; i < nodes.length - 1; i++) {
    const a = nodes[i], b = nodes[i + 1];
    const dx = b.x - a.x, dz = b.z - a.z;
    const len2 = dx * dx + dz * dz || 1;
    const rawT = ((x - a.x) * dx + (z - a.z) * dz) / len2;
    if (rawT < -0.08 || rawT > 1.08) continue;
    const t = clamp(rawT, 0, 1);
    const cx = a.x + dx * t, cz = a.z + dz * t;
    const ox = x - cx, oz = z - cz;
    const d2 = ox * ox + oz * oz;
    if (d2 >= best) continue;
    best = d2;
    const s = a.s + (b.s - a.s) * t;
    const n = sampleCaveNode(cave, s);
    const lateral = ox * n.rightX + oz * n.rightZ;
    result = {
      ...n,
      cave,
      lateral,
      centerX: cx,
      centerZ: cz,
      openness: 1 - smoothstep(0, 10, s),
      distanceToAxis: Math.sqrt(d2),
    };
  }
  if (!result || Math.abs(result.lateral) > result.outerWidth + 1) return null;
  return result;
}

export function ceilingAt(location: CaveLocation, lateral = location.lateral) {
  const c = clamp(lateral / Math.max(location.width, 0.1), -0.96, 0.96);
  const upper = Math.sqrt(Math.max(0, 1 - c * c));
  const profile = Math.max(0, (upper + 0.38) / 1.38);
  return location.y + location.height * profile;
}

export function entranceDistance(cave: PreparedCave, x: number, z: number) {
  return Math.hypot(x - cave.def.x, z - cave.def.z);
}
