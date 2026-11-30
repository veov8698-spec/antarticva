import * as THREE from "three";
import { clamp, lerp } from "../../core/noise";
import type { TextureLibrary } from "../../render/textures";
import type { SurfaceKind } from "../surface";
import {
  buildCaveDefinitions,
  ceilingAt,
  entranceDistance,
  locateCave,
  sampleCaveNode,
  type CaveLocation,
  type PreparedCave,
} from "./definitions";
import {
  buildCaveShell,
  buildPoolGeometry,
  buildStalactiteGeometry,
  stalactitePlacements,
  type CaveLod,
  type StalactitePlacement,
} from "./geometry";
import { createCaveDetailMaterial, createCaveMaterial, createPoolMaterial, type CaveMaterialRig } from "./materials";

export interface CaveWalkSurface {
  y: number;
  kind: SurfaceKind;
  powder: number;
  caveId: string;
  interior: boolean;
}

export interface CaveEnvironment {
  caveId: string | null;
  interior: number;
  shelter: number;
  humidity: number;
  light: number;
  visibility: number;
  liquid: number;
}

interface DripRuntime {
  points: THREE.Points;
  sources: StalactitePlacement[];
}

interface CaveRuntime {
  cave: PreparedCave;
  group: THREE.Group;
  shell: THREE.Mesh;
  shellLod: CaveLod;
  details: THREE.InstancedMesh;
  placements: StalactitePlacement[];
  pool: THREE.Mesh | null;
  drips: DripRuntime | null;
  light: THREE.PointLight;
  lightBlend: number;
}

const DEFAULT_ENVIRONMENT: CaveEnvironment = {
  caveId: null,
  interior: 0,
  shelter: 0,
  humidity: 0,
  light: 1,
  visibility: 1,
  liquid: 1,
};

/**
 * Sistema local e independente de duas cavernas dirigidas. Todas as malhas usam
 * coordenadas mundiais; Terrain e heightfield não são modificados.
 */
export class CaveSystem {
  readonly group = new THREE.Group();
  readonly caves: PreparedCave[];
  readonly environment: CaveEnvironment = { ...DEFAULT_ENVIRONMENT };

  loadDistance = 280;
  unloadDistance = 390;
  highDistance = 90;

  private runtimes = new Map<string, CaveRuntime>();
  private rockMaterial: CaveMaterialRig;
  private iceMaterial: CaveMaterialRig;
  private rockDetails: THREE.MeshStandardMaterial;
  private iceDetails: THREE.MeshStandardMaterial;
  private poolMaterial: THREE.MeshStandardMaterial;
  private dripMaterial: THREE.PointsMaterial;
  private stalactiteGeometry: THREE.BufferGeometry;
  private cameraPosition = new THREE.Vector3();
  private time = 0;
  private liquidTarget = 1;
  private disposed = false;

  constructor(textures: TextureLibrary) {
    this.group.name = "natural-caves";
    this.caves = buildCaveDefinitions();
    this.rockMaterial = createCaveMaterial("rock", textures);
    this.iceMaterial = createCaveMaterial("ice", textures);
    this.rockDetails = createCaveDetailMaterial("rock", textures);
    this.iceDetails = createCaveDetailMaterial("ice", textures);
    this.poolMaterial = createPoolMaterial(textures);
    this.dripMaterial = new THREE.PointsMaterial({
      color: 0x9fc8d8,
      size: 0.055,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    this.stalactiteGeometry = buildStalactiteGeometry();
  }

  /** Chame com Weather.s.temp: abaixo de zero, poças/goteiras líquidas desaparecem. */
  setClimate(temperatureC: number) {
    this.liquidTarget = clamp((temperatureC + 1) / 3, 0, 1);
  }

  private shellMaterial(cave: PreparedCave) {
    return cave.def.kind === "rock" ? this.rockMaterial.material : this.iceMaterial.material;
  }

  private makeShell(cave: PreparedCave, lod: CaveLod) {
    const mesh = new THREE.Mesh(buildCaveShell(cave, lod), this.shellMaterial(cave));
    mesh.name = `${cave.def.id}-shell-${lod}`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    return mesh;
  }

  private buildRuntime(cave: PreparedCave, lod: CaveLod): CaveRuntime {
    const group = new THREE.Group();
    group.name = cave.def.id;
    const shell = this.makeShell(cave, lod);
    group.add(shell);

    const placements = stalactitePlacements(cave);
    const details = new THREE.InstancedMesh(
      this.stalactiteGeometry,
      cave.def.kind === "rock" ? this.rockDetails : this.iceDetails,
      placements.length,
    );
    details.name = `${cave.def.id}-stalactites`;
    details.castShadow = true;
    details.receiveShadow = true;
    const matrix = new THREE.Matrix4();
    const position = new THREE.Vector3();
    const scale = new THREE.Vector3();
    const quaternion = new THREE.Quaternion();
    const euler = new THREE.Euler();
    const color = new THREE.Color();
    placements.forEach((p, i) => {
      position.set(p.x, p.y, p.z);
      scale.set(p.radius, p.length, p.radius);
      quaternion.setFromEuler(euler.set(p.tiltX, 0, p.tiltZ));
      matrix.compose(position, quaternion, scale);
      details.setMatrixAt(i, matrix);
      const tint = 0.82 + (i % 7) * 0.025;
      color.setRGB(tint, tint, tint);
      details.setColorAt(i, color);
    });
    details.instanceMatrix.needsUpdate = true;
    if (details.instanceColor) details.instanceColor.needsUpdate = true;
    details.computeBoundingSphere();
    group.add(details);

    let pool: THREE.Mesh | null = null;
    let drips: DripRuntime | null = null;
    if (cave.def.kind === "rock") {
      pool = new THREE.Mesh(buildPoolGeometry(cave), this.poolMaterial);
      pool.name = `${cave.def.id}-pools`;
      pool.renderOrder = 3;
      group.add(pool);
      const sources = placements.filter((_, i) => i % 2 === 0);
      const positions = new Float32Array(sources.length * 3);
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
      const mid = sampleCaveNode(cave, cave.def.length * 0.5);
      geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(mid.x, mid.y + 2, mid.z), cave.def.length);
      const points = new THREE.Points(geometry, this.dripMaterial);
      points.name = `${cave.def.id}-drips`;
      points.renderOrder = 4;
      drips = { points, sources };
      group.add(points);
    }

    const chamber = sampleCaveNode(cave, cave.def.length * 0.72);
    const light = new THREE.PointLight(cave.def.kind === "ice" ? 0x72b9e0 : 0xb9c6c8, 0, 15, 1.7);
    light.name = `${cave.def.id}-transition-light`;
    light.position.set(chamber.x, chamber.y + 1.8, chamber.z);
    light.castShadow = false;
    group.add(light);
    this.group.add(group);
    return { cave, group, shell, shellLod: lod, details, placements, pool, drips, light, lightBlend: 0 };
  }

  private setShellLod(runtime: CaveRuntime, lod: CaveLod) {
    if (runtime.shellLod === lod) return;
    runtime.group.remove(runtime.shell);
    runtime.shell.geometry.dispose();
    runtime.shell = this.makeShell(runtime.cave, lod);
    runtime.shellLod = lod;
    runtime.group.add(runtime.shell);
  }

  private unload(runtime: CaveRuntime) {
    this.group.remove(runtime.group);
    runtime.shell.geometry.dispose();
    runtime.details.dispose();
    runtime.pool?.geometry.dispose();
    runtime.drips?.points.geometry.dispose();
    this.runtimes.delete(runtime.cave.def.id);
  }

  private insideLocation(cave: PreparedCave, x: number, y: number, z: number): CaveLocation | null {
    const location = locateCave(cave, x, z);
    if (!location || Math.abs(location.lateral) > location.width) return null;
    const ceiling = ceilingAt(location);
    if (y < location.y - 0.35 || y > ceiling + 0.45) return null;
    return location;
  }

  private rawEnvironment(cave: PreparedCave, x: number, y: number, z: number): CaveEnvironment | null {
    const location = this.insideLocation(cave, x, y, z);
    if (!location) return null;
    const wall = 1 - clamp((Math.abs(location.lateral) / Math.max(location.width, 0.01) - 0.72) / 0.28, 0, 1);
    const shelter = wall * (0.15 + 0.85 * (1 - location.openness));
    return {
      caveId: cave.def.id,
      interior: shelter,
      shelter,
      humidity: cave.def.kind === "rock" ? 0.55 + shelter * 0.4 : 0.7 + shelter * 0.25,
      light: 1 - shelter * 0.88,
      visibility: 1 - shelter * 0.78,
      liquid: this.rockMaterial.liquid.value,
    };
  }

  sampleEnvironment(x: number, y: number, z: number): CaveEnvironment {
    let best: CaveEnvironment | null = null;
    for (const cave of this.caves) {
      const env = this.rawEnvironment(cave, x, y, z);
      if (env && (!best || env.shelter > best.shelter)) best = env;
    }
    return best ?? { ...DEFAULT_ENVIRONMENT, liquid: this.rockMaterial.liquid.value };
  }

  /** Assinatura compatível com Player.shelterFactor. */
  shelterFactor = (x: number, y: number, z: number): number => {
    let shelter = 0;
    for (const cave of this.caves) {
      const env = this.rawEnvironment(cave, x, y, z);
      if (env) shelter = Math.max(shelter, env.shelter);
    }
    return shelter;
  };

  /** Retorna piso interno ou teto do afloramento; null delega ao terreno/cabine. */
  getWalkSurface = (x: number, z: number, curY: number): CaveWalkSurface | null => {
    for (const cave of this.caves) {
      const location = locateCave(cave, x, z);
      if (!location) continue;
      const kind: SurfaceKind = cave.def.kind === "ice" ? "ice" : "rock";
      const inner = Math.abs(location.lateral) <= location.width * 0.94;
      if (inner && curY < location.roofY - 0.2) {
        return {
          y: location.y,
          kind,
          powder: cave.def.kind === "ice" ? 0.06 : 0,
          caveId: cave.def.id,
          interior: true,
        };
      }
      if (Math.abs(location.lateral) <= location.outerWidth && curY >= location.roofY - 0.45) {
        return {
          y: location.roofY,
          kind,
          powder: cave.def.kind === "ice" ? 0.2 : 0,
          caveId: cave.def.id,
          interior: false,
        };
      }
    }
    return null;
  };

  /** Colisão simples de paredes/teto; preserva Y exceto ao limitar a cabeça. */
  pushOut = (pos: THREE.Vector3, radius: number): void => {
    for (const cave of this.caves) {
      const location = locateCave(cave, pos.x, pos.z);
      if (!location || pos.y < location.y - 0.5 || pos.y > location.roofY + 0.6) continue;
      const absLat = Math.abs(location.lateral);
      const inside = absLat <= location.width && pos.y <= ceilingAt(location) + 0.35;
      if (inside) {
        const maxLat = Math.max(0.25, location.width * 0.9 - radius);
        if (absLat > maxLat) {
          const lateral = Math.sign(location.lateral || 1) * maxLat;
          pos.x = location.centerX + location.rightX * lateral;
          pos.z = location.centerZ + location.rightZ * lateral;
          location.lateral = lateral;
        }
        const ceiling = ceilingAt(location);
        if (pos.y + 1.62 > ceiling && pos.y < ceiling + 0.3) pos.y = Math.max(location.y, ceiling - 1.62);
        if (location.s > cave.def.length - radius && location.s <= cave.def.length + 0.2) {
          const n = sampleCaveNode(cave, cave.def.length - radius);
          const lateral = clamp(location.lateral, -maxLat, maxLat);
          pos.x = n.x + n.rightX * lateral;
          pos.z = n.z + n.rightZ * lateral;
        }
      } else if (location.s > 0.5 && absLat < location.outerWidth + radius && pos.y < location.roofY) {
        const lateral = Math.sign(location.lateral || 1) * (location.outerWidth + radius);
        pos.x = location.centerX + location.rightX * lateral;
        pos.z = location.centerZ + location.rightZ * lateral;
      }
    }
  };

  private updateDrips(runtime: CaveRuntime) {
    if (!runtime.drips) return;
    const liquid = this.rockMaterial.liquid.value;
    runtime.drips.points.visible = liquid > 0.04;
    if (!runtime.drips.points.visible) return;
    const attribute = runtime.drips.points.geometry.attributes.position as THREE.BufferAttribute;
    runtime.drips.sources.forEach((source, i) => {
      const f = (this.time * source.speed + source.phase) % 1;
      attribute.setXYZ(i, source.x, lerp(source.tipY, source.floorY + 0.055, f), source.z);
    });
    attribute.needsUpdate = true;
  }

  /** Atualiza streaming, goteiras, luz e transição de ambiente. */
  update(camera: THREE.Camera | THREE.Vector3, dt: number, generationBudgetMs = 3): void {
    if (this.disposed) return;
    if ((camera as THREE.Camera).isCamera) (camera as THREE.Camera).getWorldPosition(this.cameraPosition);
    else this.cameraPosition.copy(camera as THREE.Vector3);
    const pos = this.cameraPosition;
    this.time += dt;
    const liquidBlend = 1 - Math.exp(-dt * 2.2);
    this.rockMaterial.liquid.value = lerp(this.rockMaterial.liquid.value, this.liquidTarget, liquidBlend);
    this.dripMaterial.opacity = 0.72 * this.rockMaterial.liquid.value;
    this.poolMaterial.opacity = 0.76 * this.rockMaterial.liquid.value;

    let work: { cave: PreparedCave; distance: number; lod: CaveLod } | null = null;
    for (const cave of this.caves) {
      const distance = entranceDistance(cave, pos.x, pos.z);
      const runtime = this.runtimes.get(cave.def.id);
      if (runtime && distance > this.unloadDistance) {
        this.unload(runtime);
        continue;
      }
      const lod: CaveLod = distance < this.highDistance ? "high" : "low";
      if (distance < this.loadDistance && (!runtime || runtime.shellLod !== lod)) {
        if (!work || distance < work.distance) work = { cave, distance, lod };
      }
    }
    if (work && generationBudgetMs > 0) {
      const existing = this.runtimes.get(work.cave.def.id);
      if (existing) this.setShellLod(existing, work.lod);
      else this.runtimes.set(work.cave.def.id, this.buildRuntime(work.cave, work.lod));
      // No máximo um item síncrono por chamada; generationBudgetMs=0 adia geração.
      // Uma futura versão pode fracionar a construção por anéis sem mudar a API.
    }

    const target = this.sampleEnvironment(pos.x, pos.y, pos.z);
    const blend = 1 - Math.exp(-dt * 4.5);
    this.environment.interior = lerp(this.environment.interior, target.interior, blend);
    this.environment.shelter = lerp(this.environment.shelter, target.shelter, blend);
    this.environment.humidity = lerp(this.environment.humidity, target.humidity, blend);
    this.environment.light = lerp(this.environment.light, target.light, blend);
    this.environment.visibility = lerp(this.environment.visibility, target.visibility, blend);
    this.environment.liquid = this.rockMaterial.liquid.value;
    this.environment.caveId = target.caveId ?? (this.environment.interior < 0.02 ? null : this.environment.caveId);

    for (const runtime of this.runtimes.values()) {
      const local = this.rawEnvironment(runtime.cave, pos.x, pos.y, pos.z);
      const targetLight = local ? local.shelter : 0;
      runtime.lightBlend = lerp(runtime.lightBlend, targetLight, blend);
      runtime.light.intensity = runtime.lightBlend * (runtime.cave.def.kind === "ice" ? 5.5 : 4.2);
      if (entranceDistance(runtime.cave, pos.x, pos.z) < 175) this.updateDrips(runtime);
      else if (runtime.drips) runtime.drips.points.visible = false;
      if (runtime.pool) runtime.pool.visible = this.rockMaterial.liquid.value > 0.035;
    }
  }

  get stats() {
    return {
      loaded: this.runtimes.size,
      high: [...this.runtimes.values()].filter((r) => r.shellLod === "high").length,
      low: [...this.runtimes.values()].filter((r) => r.shellLod === "low").length,
      caveIds: this.caves.map((c) => c.def.id),
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const runtime of [...this.runtimes.values()]) this.unload(runtime);
    this.stalactiteGeometry.dispose();
    this.rockMaterial.material.dispose();
    this.iceMaterial.material.dispose();
    this.rockDetails.dispose();
    this.iceDetails.dispose();
    this.poolMaterial.dispose();
    this.dripMaterial.dispose();
    this.group.clear();
    this.group.removeFromParent();
  }
}
