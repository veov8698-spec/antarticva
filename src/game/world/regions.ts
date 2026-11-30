// Identificação de regiões (HUD) e resolução de pontos de viagem rápida.
import { sampleHeight, S, PEAKS, coastZ, lakeD, LAKES, valleyDistance } from "./heightfield";
import { ZONE_C, TELEPORTS, GLACIAL_VALLEYS, MOUNTAIN_PASSES, type Teleport } from "./geography";
import { buildCaveDefinitions } from "./caves/definitions";

export function regionName(x: number, z: number): string {
  const h = sampleHeight(x, z, 40);
  const d = S.d;
  if (h < -1) return "Oceano Austral";
  if (S.lake > 0.3) return "Lagos Congelados";
  for (const l of LAKES) if (lakeD(l, x, z) < 1.5) return l.region;
  if (S.crater > 0.45) return "Crateras e Depressões";
  if (Math.hypot(x - ZONE_C.x, z - ZONE_C.z) < ZONE_C.r * 0.85 && (S.iceWall > 0.15 || S.carve > 0 || S.ice > 0.3)) return "Penhascos e Abismos de Gelo";
  if (S.mount > 0.2) {
    for (const p of MOUNTAIN_PASSES) if (Math.hypot(x - p.x, z - p.z) < p.r) return `Cordilheira — ${p.name}`;
  }
  for (const p of PEAKS) if (Math.hypot(x - p.x, z - p.z) < p.R * 0.8 && S.mount > 0.3) return `Cordilheira — ${p.name}`;
  if (S.mount > 0.35 && S.glacier > 0.4) {
    let nearest: string | null = null, best = Infinity;
    for (const valley of GLACIAL_VALLEYS) {
      const d = valleyDistance(valley, x, z);
      if (d < best && d < valley.width * 1.85) { best = d; nearest = valley.name; }
    }
    if (nearest) return `Cordilheira — ${nearest}`;
  }
  if (S.mount > 0.35) return S.glacier > 0.4 ? "Cordilheira — Geleira" : "Cordilheiras Monumentais";
  if (d < 6500) return S.shelf > 0.3 ? "Costa — Plataforma de Gelo" : S.rocky > 0.2 ? "Costa Rochosa" : "Costa Antártica";
  return "Planícies Glaciais";
}

export interface ResolvedTeleport { x: number; z: number; yaw: number; flyAlt?: number }

export function resolveTeleport(t: Teleport): ResolvedTeleport {
  if (t.kind === "xy") return { x: t.x, z: t.z, yaw: t.yaw };
  if (t.kind === "cave") {
    const cave = buildCaveDefinitions().find((c) => c.def.id === t.cave);
    if (cave) return { x: cave.def.x, z: cave.def.z, yaw: cave.def.yaw };
  }
  if (t.kind === "lake") {
    const l = LAKES.find((q) => q.id === t.lake)!;
    // caminha para leste até sair do lago + margem
    let x = l.x;
    for (let i = 0; i < 400; i++) { x += 10; if (lakeD(l, x, l.z) > 1.22) break; }
    const dx = l.x - x, dz = 0;
    return { x, z: l.z, yaw: Math.atan2(-dx, -dz) };
  }
  if (t.kind === "coastShelf") {
    const x = t.x;
    return { x, z: coastZ(x) - 140, yaw: Math.PI };
  }
  // costa rochosa: procura onde o terreno desce abaixo de 55 m
  const x = t.x;
  let z = coastZ(x) - 2500;
  for (let i = 0; i < 200; i++) { if (sampleHeight(x, z, 6) < 55 && sampleHeight(x, z, 6) > 8) break; z += 15; }
  return { x, z: z - 30, yaw: Math.PI };
}

export { TELEPORTS };
