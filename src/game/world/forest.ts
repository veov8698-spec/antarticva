// FLORESTAS DE CONÍFERAS NEVADAS — troncos Bark012 + ramos PineNeedles001,
// silhuetas irregulares, instancing por células, habitat limitado e colisão de troncos.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { sampleHeight, S, LAKES } from "./heightfield";
import { fbm, lerp, mulberry32, smoothstep } from "../core/noise";
import { createBarkMaterial, createFoliageMaterial } from "../render/vegetationMaterials";
import type { TextureLibrary } from "../render/textures";
import { SPAWN } from "./geography";

interface TreeInst {
  x: number; y: number; z: number;
  sx: number; sy: number; sz: number;
  ry: number; rx: number; rz: number;
  variant: number;
  snow: number;
}

interface ForestCell { trees: TreeInst[] }

function metaFor(geometry: THREE.BufferGeometry, outerSnow = 0.5): THREE.BufferGeometry {
  const pos = geometry.getAttribute("position");
  const meta = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    meta[i * 2] = 0.12 + Math.max(0, pos.getY(i)) * 0.085;
    meta[i * 2 + 1] = outerSnow;
  }
  geometry.setAttribute("aVegMeta", new THREE.BufferAttribute(meta, 2));
  return geometry;
}

function trunkGeometry(seed: number, height: number): THREE.BufferGeometry {
  const rng = mulberry32(seed);
  const parts: THREE.BufferGeometry[] = [];
  let x = 0, z = 0;
  for (let i = 0; i < 3; i++) {
    const h = height / 3;
    const bottom = 0.16 * (1 - i * 0.25), top = bottom * 0.72;
    const geo = new THREE.CylinderGeometry(top, bottom, h, 9, 2, false);
    geo.translate(x, h * (i + 0.5), z);
    x += (rng() - 0.5) * 0.08 * (i + 1);
    z += (rng() - 0.5) * 0.08 * (i + 1);
    parts.push(geo);
  }
  return metaFor(mergeGeometries(parts)!, 0.18);
}

function pineBoughsGeometry(seed: number, height: number): THREE.BufferGeometry {
  const rng = mulberry32(seed);
  const parts: THREE.BufferGeometry[] = [];
  const levels = 8 + Math.floor(rng() * 3);
  for (let level = 0; level < levels; level++) {
    const t = level / (levels - 1);
    const y = 0.85 + t * (height - 1.1);
    const spread = lerp(1.7, 0.32, t) * (0.85 + rng() * 0.28);
    const count = 4 + Math.floor(rng() * 3);
    for (let b = 0; b < count; b++) {
      const angle = (b / count) * Math.PI * 2 + level * 1.61 + (rng() - 0.5) * 0.5;
      const length = spread * (0.72 + rng() * 0.45);
      for (let card = 0; card < 2; card++) {
        const geo = new THREE.PlaneGeometry(length, length * (0.42 + rng() * 0.14), 3, 1);
        // Base do galho no tronco; duas faces cruzadas dão volume sem cones.
        geo.translate(length * 0.43, (rng() - 0.5) * 0.10, 0);
        geo.rotateZ(0.18 + rng() * 0.32 + (card ? Math.PI * 0.46 : 0));
        geo.rotateY(angle + card * 0.58);
        geo.translate((rng() - 0.5) * 0.08, y + (rng() - 0.5) * 0.16, (rng() - 0.5) * 0.08);
        parts.push(geo);
      }
    }
  }
  // Líder apical assimétrico, evitando a ponta perfeita de um cone.
  for (let i = 0; i < 3; i++) {
    const geo = new THREE.PlaneGeometry(0.62, 1.0, 2, 2);
    geo.translate(0.1 * i, height + 0.18 + i * 0.18, 0);
    geo.rotateY(i * Math.PI / 3 + rng() * 0.4);
    geo.rotateZ((rng() - 0.5) * 0.25);
    parts.push(geo);
  }
  return metaFor(mergeGeometries(parts)!, 0.72);
}

function habitat(x: number, z: number): { y: number; density: number } | null {
  const h = sampleHeight(x, z, 4);
  if (h < 6 || h > 780 || Math.hypot(x - SPAWN.x, z - SPAWN.z) < 115) return null;
  const lake = S.lake, ice = S.ice, shelf = S.shelf, carve = S.carve;
  if (lake > 0.07 || shelf > 0.28 || carve > 1.8) return null;
  const eps = 5;
  const e = sampleHeight(x + eps, z, 5), w = sampleHeight(x - eps, z, 5);
  const n = sampleHeight(x, z + eps, 5), s = sampleHeight(x, z - eps, 5);
  const slope = Math.hypot((e - w) / (2 * eps), (n - s) / (2 * eps));
  if (slope > 0.60) return null;
  const macro = fbm(x / 1750 + 2.1, z / 1750 - 4.3, 3) * 0.5 + 0.5;
  const foothill = smoothstep(0.025, 0.28, S.mount) * (1 - smoothstep(480, 780, h));
  const coast = S.rocky * 0.65 + smoothstep(900, 120, h) * 0.22;
  let lakeProx = 0;
  for (const l of LAKES) {
    const dist = Math.hypot(x - l.x, z - l.z) - l.R * l.ar;
    if (dist > 60 && dist < 900) lakeProx = Math.max(lakeProx, 1 - dist / 900);
  }
  const density = smoothstep(0.50, 0.76, macro * 0.65 + foothill * 0.45 + coast * 0.30 + lakeProx * 0.28) * (1 - smoothstep(0.45, 0.82, ice));
  return density < 0.10 ? null : { y: h, density };
}

export class ForestSystem {
  readonly group = new THREE.Group();
  radiusScale = 1;
  readonly stats = { trees: 0 };
  private foliage: THREE.InstancedMesh[] = [];
  private trunks: THREE.InstancedMesh[] = [];
  private cache = new Map<string, ForestCell>();
  private last = { cx: 1e9, cz: 1e9, px: 1e9, pz: 1e9, complete: false };
  private viewX = 0;
  private viewZ = -1;
  private lastViewX = 0;
  private lastViewZ = -1;
  private cosMin = 0.08;
  private tmpM = new THREE.Matrix4();
  private tmpQ = new THREE.Quaternion();
  private tmpE = new THREE.Euler();
  private tmpP = new THREE.Vector3();
  private tmpS = new THREE.Vector3();
  private tmpC = new THREE.Color();

  constructor(tex: TextureLibrary) {
    this.group.name = "snow-forests";
    const bark = createBarkMaterial(tex);
    const pine = createFoliageMaterial(tex.pineBough, tex, "pine");
    for (let i = 0; i < 3; i++) {
      const height = 5.5 + i * 0.7;
      const tg = trunkGeometry(120 + i * 13, height);
      const fg = pineBoughsGeometry(820 + i * 17, height);
      const tm = new THREE.InstancedMesh(tg, bark, 340);
      const fm = new THREE.InstancedMesh(fg, pine, 340);
      tm.count = fm.count = 0;
      tm.castShadow = false;
      fm.castShadow = false;
      tm.receiveShadow = fm.receiveShadow = true;
      tm.frustumCulled = fm.frustumCulled = true;
      this.trunks.push(tm);
      this.foliage.push(fm);
      this.group.add(tm, fm);
    }
  }

  setQuality(q: "low" | "medium" | "high" | "ultra") {
    for (const mesh of this.foliage) mesh.castShadow = q === "high" || q === "ultra";
    for (const mesh of this.trunks) mesh.castShadow = q !== "low";
  }

  private generateCell(cx: number, cz: number, seed: number): ForestCell {
    const rng = mulberry32(seed);
    const cell: ForestCell = { trees: [] };
    const center = habitat(cx * 48 + 24, cz * 48 + 24);
    if (!center) return cell;
    const count = Math.min(9, Math.floor(center.density * 8 + rng() * 3));
    for (let i = 0; i < count; i++) {
      const x = cx * 48 + rng() * 48, z = cz * 48 + rng() * 48;
      const site = habitat(x, z);
      if (!site || rng() > site.density * 1.25) continue;
      const scale = 0.68 + rng() * 0.82;
      cell.trees.push({
        x, y: site.y - 0.06, z,
        sx: scale * (0.84 + rng() * 0.28), sy: scale, sz: scale * (0.84 + rng() * 0.28),
        ry: rng() * Math.PI * 2, rx: (rng() - 0.5) * 0.055, rz: (rng() - 0.5) * 0.055,
        variant: Math.floor(rng() * 3), snow: 0.65 + rng() * 0.35,
      });
    }
    return cell;
  }

  private rebuild(cam: THREE.Vector3, cx: number, cz: number, R: number, radius: number) {
    const counts = [0, 0, 0];
    const r2 = radius * radius;
    for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) {
      const cell = this.cache.get(`${cx + i},${cz + j}`);
      if (!cell) continue;
      for (const tree of cell.trees) {
        const dx = tree.x - cam.x, dz = tree.z - cam.z;
        const d2 = dx * dx + dz * dz;
        if (d2 > r2) continue;
        if (d2 > 28 * 28) {
          const inv = 1 / Math.sqrt(d2);
          if ((dx * this.viewX + dz * this.viewZ) * inv < this.cosMin) continue;
        }
        const k = counts[tree.variant];
        if (k >= 340) continue;
        this.tmpE.set(tree.rx, tree.ry, tree.rz, "YXZ");
        this.tmpQ.setFromEuler(this.tmpE);
        this.tmpM.compose(this.tmpP.set(tree.x, tree.y, tree.z), this.tmpQ, this.tmpS.set(tree.sx, tree.sy, tree.sz));
        this.foliage[tree.variant].setMatrixAt(k, this.tmpM);
        this.trunks[tree.variant].setMatrixAt(k, this.tmpM);
        this.tmpC.setRGB(0.74 + tree.snow * 0.22, 0.82 + tree.snow * 0.16, 0.78 + tree.snow * 0.20);
        this.foliage[tree.variant].setColorAt(k, this.tmpC);
        this.trunks[tree.variant].setColorAt(k, this.tmpC.setRGB(0.72, 0.66, 0.58));
        counts[tree.variant]++;
      }
    }
    for (let v = 0; v < 3; v++) {
      this.foliage[v].count = this.trunks[v].count = counts[v];
      this.foliage[v].instanceMatrix.needsUpdate = this.trunks[v].instanceMatrix.needsUpdate = true;
      const foliageColor = this.foliage[v].instanceColor;
      const trunkColor = this.trunks[v].instanceColor;
      if (foliageColor) foliageColor.needsUpdate = true;
      if (trunkColor) trunkColor.needsUpdate = true;
    }
    this.stats.trees = counts[0] + counts[1] + counts[2];
  }

  update(cam: THREE.Vector3, genBudget: number, camFwd?: THREE.Vector3, cosMin = 0.08) {
    if (camFwd) {
      const l = Math.hypot(camFwd.x, camFwd.z) || 1;
      this.viewX = camFwd.x / l;
      this.viewZ = camFwd.z / l;
      this.cosMin = cosMin;
    } else this.cosMin = -2;
    const turned = this.cosMin > -1 && (this.viewX * this.lastViewX + this.viewZ * this.lastViewZ) < 0.94;
    if (turned) { this.lastViewX = this.viewX; this.lastViewZ = this.viewZ; }
    const radius = 520 * this.radiusScale;
    const cx = Math.floor(cam.x / 48), cz = Math.floor(cam.z / 48), R = Math.ceil(radius / 48);
    const moved = Math.hypot(cam.x - this.last.px, cam.z - this.last.pz) > 18;
    if (this.last.complete && cx === this.last.cx && cz === this.last.cz && !moved && !turned) return;
    let generated = 0, missing = false;
    for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) {
      if (i * i + j * j > R * R + 1) continue;
      const key = `${cx + i},${cz + j}`;
      if (this.cache.has(key)) continue;
      if (generated >= genBudget) { missing = true; continue; }
      generated++;
      this.cache.set(key, this.generateCell(cx + i, cz + j, (((cx + i) * 73856093) ^ ((cz + j) * 19349663) ^ 0x51f15e)));
    }
    this.last.complete = !missing;
    this.last.cx = cx; this.last.cz = cz; this.last.px = cam.x; this.last.pz = cam.z;
    this.rebuild(cam, cx, cz, R, radius);
    if (this.cache.size > (2 * R + 1) * (2 * R + 1) * 2.2) {
      for (const key of this.cache.keys()) {
        const [kx, kz] = key.split(",").map(Number);
        if (Math.abs(kx - cx) > R + 3 || Math.abs(kz - cz) > R + 3) this.cache.delete(key);
      }
    }
  }

  pushOut(pos: THREE.Vector3, radius: number) {
    const cx = Math.floor(pos.x / 48), cz = Math.floor(pos.z / 48);
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const cell = this.cache.get(`${cx + i},${cz + j}`);
      if (!cell) continue;
      for (const tree of cell.trees) {
        const dx = pos.x - tree.x, dz = pos.z - tree.z;
        const minD = radius + 0.12 * tree.sx;
        const d = Math.hypot(dx, dz);
        if (d < minD && d > 1e-4) {
          const k = (minD - d) / d;
          pos.x += dx * k;
          pos.z += dz * k;
        }
      }
    }
  }

  dispose() {
    for (const mesh of [...this.foliage, ...this.trunks]) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
    for (const mesh of [this.foliage[0], this.trunks[0]]) {
      if (!mesh) continue;
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const material of materials) material.dispose();
    }
    this.cache.clear();
    this.group.clear();
  }
}
