// VEGETAÇÃO ANTÁRTICA RASTEIRA — pradarias de Deschampsia antarctica em afloramentos rochosos
// costeiros e margens abrigadas sem gelo espesso (árvores removidas a pedido do usuário).
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { sampleHeight, S, LAKES } from "./heightfield";
import { mulberry32, fbm, smoothstep, lerp } from "../core/noise";
import { createFoliageMaterial } from "../render/vegetationMaterials";
import type { TextureLibrary } from "../render/textures";

interface VegInst {
  x: number; y: number; z: number;
  sx: number; sy: number; sz: number;
  rx: number; ry: number; rz: number;
  r: number; g: number; b: number;
}

function buildGrassClumpGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const rng = mulberry32(314);
  for (let k = 0; k < 6; k++) {
    const w = 0.72 + rng() * 0.28, h = 0.52 + rng() * 0.28;
    const pos: number[] = [], uv: number[] = [], meta: number[] = [], idx: number[] = [];
    const segs = 3;
    const lean = 0.16 + rng() * 0.18;
    for (let j = 0; j <= segs; j++) {
      const t = j / segs;
      const y = t * h, zOff = lean * t * t;
      pos.push(-w * 0.5, y, zOff, w * 0.5, y, zOff);
      uv.push(0.05, t, 0.95, t);
      meta.push(t, t * 0.6, t, t * 0.6);
    }
    for (let j = 0; j < segs; j++) {
      const a = j * 2, b = a + 1, c = a + 2, d = a + 3;
      idx.push(a, b, c, b, d, c);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute("aVegMeta", new THREE.Float32BufferAttribute(meta, 2));
    g.setIndex(idx);
    const ni = g.toNonIndexed();
    ni.computeVertexNormals();
    ni.rotateY((k / 6) * Math.PI + (rng() - 0.5) * 0.3);
    ni.translate((rng() - 0.5) * 0.22, -0.02, (rng() - 0.5) * 0.22);
    parts.push(ni);
  }
  return mergeGeometries(parts)!;
}

/** Análise ecológica do ponto: apenas áreas rochosas/abrigadas de baixa altitude para gramíneas antárticas. */
function analyzeSite(x: number, z: number) {
  const h = sampleHeight(x, z, 2);
  const mount = S.mount, rocky = S.rocky, shelf = S.shelf, iceWall = S.iceWall, carve = S.carve;
  const lake = S.lake, ice = S.ice, d = S.d;
  if (h < 2.2 || lake > 0.08 || shelf > 0.22 || iceWall > 0.24 || carve > 1.8 || d < 35 || h > 950) {
    return null;
  }
  const eps = 3.2;
  const hE = sampleHeight(x + eps, z, 6), hW = sampleHeight(x - eps, z, 6);
  const hS = sampleHeight(x, z + eps, 6), hN = sampleHeight(x, z - eps, 6);
  const hLow = Math.min(h, sampleHeight(x, z, 14), hE, hW, hS, hN);
  const slope = Math.hypot((hE - hW) / (2 * eps), (hS - hN) / (2 * eps));
  if (slope > 0.78) return null;

  let lakeProx = 0;
  for (let i = 0; i < LAKES.length; i++) {
    const l = LAKES[i];
    const dist = Math.hypot(x - l.x, z - l.z) - l.R * l.ar;
    if (dist > 0 && dist < 850) lakeProx = Math.max(lakeProx, 1 - dist / 850);
  }

  const icePen = smoothstep(0.35, 0.78, ice);
  const meadowMacro = fbm(x / 880 - 4.2, z / 880 + 1.8, 3) * 0.5 + 0.5;
  const rockShelter = smoothstep(0.18, 0.52, rocky);
  const foothillBand = smoothstep(0.04, 0.34, mount) * smoothstep(950, 320, h);
  const grassW =
    smoothstep(0.36, 0.68, meadowMacro * 0.45 + rockShelter * 0.52 + lakeProx * 0.45 + foothillBand * 0.28) *
    (1 - icePen * 0.85) *
    smoothstep(0.74, 0.26, slope) *
    smoothstep(920, 420, h);

  return { hLow, grassW };
}

interface VegLayer {
  cell: number;
  radius: number;
  maxHi: number;
  mesh: THREE.InstancedMesh;
  cache: Map<string, VegInst[]>;
  last: { cx: number; cz: number; px: number; pz: number; complete: boolean };
  gen: (cx: number, cz: number, rng: () => number, out: VegInst[]) => void;
}

export class VegetationField {
  group = new THREE.Group();
  private layers: VegLayer[] = [];
  private tmpM = new THREE.Matrix4();
  private tmpQ = new THREE.Quaternion();
  private tmpE = new THREE.Euler();
  private tmpP = new THREE.Vector3();
  private tmpS = new THREE.Vector3();
  private tmpC = new THREE.Color();
  radiusScale = 1;
  stats = { trees: 0, grass: 0 };

  constructor(tex: TextureLibrary) {
    this.group.name = "vegetation";
    const grassMat = createFoliageMaterial(tex.grassAtlas, tex, "grass");
    const grassG = buildGrassClumpGeo();

    const im = new THREE.InstancedMesh(grassG, grassMat, 5800);
    im.count = 0;
    im.frustumCulled = false;
    im.castShadow = false;
    im.receiveShadow = true;
    im.setColorAt(0, this.tmpC.setRGB(1, 1, 1));
    this.group.add(im);

    this.layers.push({
      cell: 16,
      radius: 155,
      maxHi: 5800,
      mesh: im,
      cache: new Map(),
      last: { cx: 1e9, cz: 1e9, px: 1e9, pz: 1e9, complete: false },
      gen: (cx, cz, rng, out) => {
        const x0 = cx * 16, z0 = cz * 16;
        const center = analyzeSite(x0 + 8, z0 + 8);
        if (!center || center.grassW < 0.05) return;
        const n = Math.min(14, Math.floor(center.grassW * 11 + rng() * 2));
        for (let i = 0; i < n; i++) {
          const x = x0 + rng() * 16, z = z0 + rng() * 16;
          const site = analyzeSite(x, z);
          if (!site || site.grassW < 0.06) { rng(); continue; }
          const s = 0.62 + rng() * 0.72;
          const dry = rng();
          out.push({
            x, y: site.hLow - 0.04, z,
            sx: s * (0.9 + rng() * 0.35), sy: s * (0.72 + rng() * 0.48), sz: s * (0.9 + rng() * 0.35),
            rx: (rng() - 0.5) * 0.14, ry: rng() * Math.PI * 2, rz: (rng() - 0.5) * 0.14,
            r: lerp(0.75, 1.04, dry), g: lerp(0.90, 0.86, dry), b: lerp(0.65, 0.52, dry),
          });
        }
      },
    });
  }

  pushOut(_p: THREE.Vector3, _r: number) {
    // Sem árvores sólidas para colisão
  }

  private viewFwdX = 0;
  private viewFwdZ = -1;
  private lastViewFx = 0;
  private lastViewFz = -1;
  private viewCosMin = 0.08;

  update(cam: THREE.Vector3, genBudget: number, camFwd?: THREE.Vector3, cosMin = 0.08) {
    if (camFwd) {
      const l = Math.hypot(camFwd.x, camFwd.z) || 1;
      this.viewFwdX = camFwd.x / l;
      this.viewFwdZ = camFwd.z / l;
      this.viewCosMin = cosMin;
    } else {
      this.viewCosMin = -2;
    }
    const turned = this.viewCosMin > -1 && (this.viewFwdX * this.lastViewFx + this.viewFwdZ * this.lastViewFz) < 0.94;
    if (turned) {
      this.lastViewFx = this.viewFwdX;
      this.lastViewFz = this.viewFwdZ;
    }

    let grassCount = 0;
    for (let li = 0; li < this.layers.length; li++) {
      const L = this.layers[li];
      const radius = L.radius * this.radiusScale;
      const cx = Math.floor(cam.x / L.cell), cz = Math.floor(cam.z / L.cell);
      const R = Math.ceil(radius / L.cell);
      let generated = 0, missing = false;
      const moved = Math.hypot(cam.x - L.last.px, cam.z - L.last.pz) > 14;
      if (L.last.complete && cx === L.last.cx && cz === L.last.cz && !moved && !turned) {
        grassCount += L.mesh.count;
        continue;
      }
      for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) {
        if (i * i + j * j > R * R + 1) continue;
        const key = `${cx + i},${cz + j}`;
        if (L.cache.has(key)) continue;
        if (generated >= genBudget) { missing = true; continue; }
        generated++;
        const rng = mulberry32((((cx + i) * 73856093) ^ ((cz + j) * 19349663) ^ ((li + 11) * 83492791)) >>> 0);
        const out: VegInst[] = [];
        L.gen(cx + i, cz + j, rng, out);
        L.cache.set(key, out);
      }
      if (!missing && generated === 0 && cx === L.last.cx && cz === L.last.cz && !moved && !turned && L.last.px !== 1e9) {
        L.last.complete = true;
        grassCount += L.mesh.count;
        continue;
      }
      L.last.complete = !missing;
      L.last.cx = cx; L.last.cz = cz; L.last.px = cam.x; L.last.pz = cam.z;
      this.rebuild(L, cam, cx, cz, R, radius);
      if (L.cache.size > (2 * R + 1) * (2 * R + 1) * 2.2) {
        for (const k of L.cache.keys()) {
          const [kx, kz] = k.split(",").map(Number);
          if (Math.abs(kx - cx) > R + 3 || Math.abs(kz - cz) > R + 3) L.cache.delete(k);
        }
      }
      grassCount += L.mesh.count;
    }
    this.stats.trees = 0;
    this.stats.grass = grassCount;
  }

  private rebuild(L: VegLayer, cam: THREE.Vector3, cx: number, cz: number, R: number, radius: number) {
    let hiN = 0;
    const r2 = radius * radius;
    const fx = this.viewFwdX, fz = this.viewFwdZ, cosMin = this.viewCosMin;
    const nearKeep2 = 16 * 16;
    for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) {
      const arr = L.cache.get(`${cx + i},${cz + j}`);
      if (!arr) continue;
      for (const it of arr) {
        const dx = it.x - cam.x, dz = it.z - cam.z;
        const d2 = dx * dx + dz * dz;
        if (d2 > r2 || hiN >= L.maxHi) continue;
        if (cosMin > -1 && d2 > nearKeep2) {
          const invD = 1 / Math.sqrt(d2);
          if ((dx * fx + dz * fz) * invD < cosMin) continue;
        }
        this.tmpE.set(it.rx, it.ry, it.rz);
        this.tmpQ.setFromEuler(this.tmpE);
        this.tmpM.compose(this.tmpP.set(it.x, it.y, it.z), this.tmpQ, this.tmpS.set(it.sx, it.sy, it.sz));
        this.tmpC.setRGB(it.r, it.g, it.b);
        L.mesh.setMatrixAt(hiN, this.tmpM);
        L.mesh.setColorAt(hiN, this.tmpC);
        hiN++;
      }
    }
    L.mesh.count = hiN;
    L.mesh.instanceMatrix.needsUpdate = true;
    if (L.mesh.instanceColor) L.mesh.instanceColor.needsUpdate = true;
  }
}
