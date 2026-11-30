// Sondagem de superfície: tipo de material sob o jogador (neve/gelo/rocha/gelo de lago/água),
// altura de apoio considerando espessura do gelo, normal e maciez da neve.
import { sampleHeight, terrainNormal, S } from "./heightfield";
import { clamp, noise } from "../core/noise";
import type { LakeSystem } from "./lakes";

export type SurfaceKind = "snow" | "ice" | "rock" | "lakeIce" | "water";

export interface SurfaceInfo {
  kind: SurfaceKind;
  terrainH: number;
  ground: number; // altura onde o jogador se apoia
  waterLevel: number | null;
  waterDepth: number;
  powder: number;
  nx: number; ny: number; nz: number;
  thickness: number; // espessura do gelo do lago (m)
  safe: boolean;
  inLake: string | null;
  lakeFreeze: number;
  mount: number; ice: number; coastal: number; rocky: number; carve: number; d: number; craterId: number;
  lakeSnow: number;
}

export function makeSurface(): SurfaceInfo {
  return { kind: "snow", terrainH: 0, ground: 0, waterLevel: null, waterDepth: 0, powder: 0.5, nx: 0, ny: 1, nz: 0, thickness: 0, safe: true, inLake: null, lakeFreeze: 0, mount: 0, ice: 0, coastal: 0, rocky: 0, carve: 0, d: 0, craterId: -1, lakeSnow: 0 };
}

const tmpN = { x: 0, y: 1, z: 0 };

export function probeSurface(x: number, z: number, lakes: LakeSystem, out: SurfaceInfo, full = true): SurfaceInfo {
  const h = sampleHeight(x, z, 0.7);
  out.terrainH = h;
  out.mount = S.mount; out.ice = S.ice; out.coastal = S.coastal; out.rocky = S.rocky; out.carve = S.carve; out.d = S.d; out.craterId = S.craterId;
  const iceWall = S.iceWall, lakeBed = S.lake;
  if (full) { terrainNormal(x, z, 0.6, tmpN); out.nx = tmpN.x; out.ny = tmpN.y; out.nz = tmpN.z; }
  out.waterLevel = null; out.waterDepth = 0; out.thickness = 0; out.safe = true; out.inLake = null; out.lakeFreeze = 0; out.lakeSnow = 0;
  out.ground = h;
  if (h < 0) {
    out.kind = "water"; out.waterLevel = 0; out.waterDepth = -h; out.safe = false;
    return out;
  }
  const hit = lakes.query(x, z);
  if (hit) {
    out.inLake = hit.lake.def.name;
    out.lakeFreeze = hit.lake.freeze; out.lakeSnow = hit.lake.snow;
    out.thickness = hit.thickness; out.safe = hit.safe;
    out.waterLevel = hit.level; out.waterDepth = Math.max(0, hit.level - h);
    if (hit.safe) { out.kind = "lakeIce"; out.ground = Math.max(h, hit.level); out.powder = clamp(hit.lake.snow * 1.2, 0, 1); }
    else if (out.waterDepth > 0.05) { out.kind = "water"; out.ground = h; }
    else { out.kind = "snow"; }
    if (hit) return out;
  }
  if (out.ny < 0.62 && iceWall < 0.5) out.kind = "rock";
  else if (iceWall > 0.4 || out.ice > 0.62) out.kind = "ice";
  else out.kind = "snow";
  if (lakeBed > 0.5 && !hit) out.kind = "rock";
  if (full && out.kind === "snow") {
    const e = 3;
    const avg = (sampleHeight(x - e, z, 1) + sampleHeight(x + e, z, 1) + sampleHeight(x, z - e, 1) + sampleHeight(x, z + e, 1)) * 0.25;
    out.powder = clamp(0.52 + ((avg - h) / e) * 1.3 - (1 - out.ny) * 1.3 + 0.32 * noise(x / 190 + 3, z / 190) + 0.12 * out.mount, 0, 1);
  }
  return out;
}
