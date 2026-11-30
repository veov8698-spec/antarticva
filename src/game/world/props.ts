// PROPS — rochas (2 LODs), blocos de gelo, cristais, musgos/líquens e tufos polares (apenas onde a
// geografia permite: costa rochosa baixa e úmida), bandeiras de expedição. Instanciados (poucas draw
// calls), gerados por célula de forma determinística e carregados/descarregados conforme o jogador.
import * as THREE from "three";
import { mergeGeometries, mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { sampleHeight, S } from "./heightfield";
import { mulberry32, noise, clamp, smoothstep } from "../core/noise";
import { createPropMaterial, type PropKind } from "../render/propMaterials";
import type { TextureLibrary } from "../render/textures";
import { WIND_ANGLE, SPAWN } from "./geography";

interface Inst { x: number; y: number; z: number; sx: number; sy: number; sz: number; ry: number; rx: number; rz: number; v: number; c0: number; c1: number; c2: number; col: number }

interface PropClass {
  name: string; kind: PropKind;
  cell: number; radius: number; hiRadius: number;
  hi: THREE.BufferGeometry[]; lo: THREE.BufferGeometry[] | null;
  cast: boolean; maxPer: number;
  gen: (cx: number, cz: number, rng: () => number, out: Inst[]) => void;
}

function rockGeo(detail: number, seed: number): THREE.BufferGeometry {
  const raw = new THREE.IcosahedronGeometry(1, detail);
  raw.deleteAttribute("uv");
  raw.deleteAttribute("normal");
  const g = mergeVertices(raw, 1e-4);
  const p = g.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  // planos de clivagem geológica por variante (facetamento natural suave, sem quinas low-poly)
  const rng = mulberry32(Math.floor(seed * 997) + 17);
  const planes = Array.from({ length: 4 }, () =>
    new THREE.Vector3(rng() - 0.5, (rng() - 0.35) * 0.7, rng() - 0.5).normalize()
  );
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    let r = 1.0;
    for (const pl of planes) {
      const d = v.dot(pl);
      if (d > 0.25) r -= 0.19 * smoothstep(0.25, 0.95, d);
    }
    const n1 = noise(v.x * 1.8 + v.y * 1.2 + seed, v.z * 1.8 - v.y * 1.5);
    const n2 = noise(v.x * 4.2 - v.z * 2.0 + seed * 2, v.y * 4.4 + v.x * 1.1);
    const strata = Math.sin(v.y * 6.5 + n1 * 2.2 + seed) * 0.045;
    r += 0.22 * n1 + 0.08 * n2 + strata;
    if (v.y < -0.18) r *= 0.86;
    p.setXYZ(i, v.x * r, v.y * r * (v.y < -0.25 ? 0.78 : 1), v.z * r);
  }
  g.computeVertexNormals();
  return g;
}
function iceBlockGeo(seed: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(1, 1, 1, 2, 2, 2).toNonIndexed();
  const p = g.attributes.position as THREE.BufferAttribute;
  const key = (x: number, y: number, z: number) => `${x.toFixed(2)}|${y.toFixed(2)}|${z.toFixed(2)}`;
  const map = new Map<string, [number, number, number]>();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = key(x, y, z);
    if (!map.has(k)) map.set(k, [noise(x * 3 + seed, y * 3) * 0.28, noise(y * 3 + seed, z * 3) * 0.2, noise(z * 3 + seed, x * 3) * 0.28]);
    const d = map.get(k)!;
    p.setXYZ(i, x + d[0], y + d[1], z + d[2]);
  }
  g.computeVertexNormals();
  return g;
}
function crystalGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const rr = mulberry32(5);
  for (let i = 0; i < 6; i++) {
    const h = 0.6 + rr() * 0.9;
    const body = new THREE.CylinderGeometry(0.06, 0.09, h, 6, 1);
    const tip = new THREE.ConeGeometry(0.06, 0.28, 6);
    tip.translate(0, h / 2 + 0.14, 0);
    const m = mergeGeometries([body.toNonIndexed(), tip.toNonIndexed()])!;
    m.translate(0, h / 2, 0);
    m.rotateZ((rr() - 0.5) * 1.1); m.rotateY(rr() * 6.28);
    m.translate((rr() - 0.5) * 0.35, 0, (rr() - 0.5) * 0.35);
    parts.push(m);
  }
  const g = mergeGeometries(parts)!;
  g.computeVertexNormals();
  return g;
}
function mossGeo(): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, 2);
  const p = g.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = 1 + 0.22 * noise(v.x * 3 + 1, v.z * 3) + 0.1 * noise(v.x * 8, v.z * 8 + 2);
    p.setXYZ(i, v.x * n, Math.max(v.y, -0.2) * n, v.z * n);
  }
  g.computeVertexNormals();
  return g;
}
function tuftGeo(): THREE.BufferGeometry {
  const pos: number[] = [], idx: number[] = [];
  const rr = mulberry32(11);
  const B = 9;
  for (let b = 0; b < B; b++) {
    const a = rr() * 6.28, lean = 0.25 + rr() * 0.5, h = 0.6 + rr() * 0.4, w = 0.05;
    const dx = Math.cos(a), dz = Math.sin(a);
    const base = pos.length / 3;
    const px = (rr() - 0.5) * 0.2, pz = (rr() - 0.5) * 0.2;
    pos.push(px - dz * w, 0, pz + dx * w, px + dz * w, 0, pz - dx * w,
      px + dx * lean * 0.5 - dz * w * 0.8, h * 0.55, pz + dz * lean * 0.5 + dx * w * 0.8, px + dx * lean * 0.5 + dz * w * 0.8, h * 0.55, pz + dz * lean * 0.5 - dx * w * 0.8,
      px + dx * lean, h, pz + dz * lean);
    idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2, base + 2, base + 3, base + 4);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

const mk = (x: number, y: number, z: number, s: number, rng: () => number, v: number, c0: number, c1: number, c2: number, col = 0): Inst =>
  ({ x, y, z, sx: s, sy: s, sz: s, ry: rng() * 6.283, rx: 0, rz: 0, v, c0, c1, c2, col });

export class PropField {
  group = new THREE.Group();
  private classes: PropClass[] = [];
  private caches: Map<string, Inst[]>[] = [];
  private meshes: { hi: THREE.InstancedMesh[]; lo: THREE.InstancedMesh[] | null }[] = [];
  private last: { cx: number; cz: number; px: number; pz: number; complete: boolean }[] = [];
  private tmpM = new THREE.Matrix4(); private tmpQ = new THREE.Quaternion(); private tmpE = new THREE.Euler();
  private tmpP = new THREE.Vector3(); private tmpS = new THREE.Vector3(); private tmpC = new THREE.Color();
  private flagMaterials: THREE.Material[] = [];
  radiusScale = 1;
  stats = { instances: 0 };

  constructor(tex: TextureLibrary) {
    this.group.name = "props";
    const rockHi = [1, 2, 3, 4].map((s) => rockGeo(4, s * 7.3)), rockLo = [1, 2, 3, 4].map((s) => rockGeo(2, s * 7.3));
    const ice = [iceBlockGeo(2.1), iceBlockGeo(7.7)];
    this.add({
      name: "rocks", kind: "rock", cell: 48, radius: 520, hiRadius: 110, hi: rockHi, lo: rockLo, cast: true, maxPer: 1400,
      gen: (cx, cz, rng, out) => {
        const x0 = cx * 48, z0 = cz * 48;
        sampleHeight(x0 + 24, z0 + 24, 40);
        let base = 0.3 + 3.0 * S.mount + 3.4 * S.rocky + 1.6 * S.crater + 0.5 * S.glacier;
        if (S.shelf > 0.5 || S.lake > 0.2) base = 0;
        if (S.d < 30) base = 0;
        const n = Math.min(8, Math.floor(base + rng()));
        for (let i = 0; i < n; i++) {
          const x = x0 + rng() * 48, z = z0 + rng() * 48;
          const h = sampleHeight(x, z, 1);
          const lake = S.lake, iw = S.iceWall;
          const r = 0.22 + Math.pow(rng(), 3.3) * (S.mount > 0.2 ? 4.8 : 2.8);
          const dProbe = Math.max(1.2, r * 0.9);
          const hA = sampleHeight(x + dProbe, z, 10), hB = sampleHeight(x - dProbe, z, 10);
          const hC = sampleHeight(x, z + dProbe, 10), hD = sampleHeight(x, z - dProbe, 10);
          const hLow = Math.min(h, sampleHeight(x, z, 14), hA, hB, hC, hD);
          const hHigh = Math.max(h, hA, hB, hC, hD);
          const slopeSpan = (hHigh - hLow) / (dProbe * 2);
          if (h < 1.5 || lake > 0.12 || iw > 0.6 || slopeSpan > 0.92) { rng(); rng(); rng(); continue; }
          const litho = S.rocky > 0.25 ? 0.15 + rng() * 0.2 : S.crater > 0.4 ? 0.3 + rng() * 0.3 : rng();
          const lich = clamp(S.coastal * 0.9 + S.rocky * 0.5 + 0.12, 0, 1) * (h < 900 ? 1 : 0.2);
          const it = mk(x, hLow - r * 0.28, z, r, rng, Math.floor(rng() * 4), rng(), litho, lich, r > 1.1 ? r * 0.85 : 0);
          it.sx = r * (0.8 + rng() * 0.5); it.sy = r * (0.5 + rng() * 0.4); it.sz = r * (0.8 + rng() * 0.5);
          it.rx = (rng() - 0.5) * 0.35; it.rz = (rng() - 0.5) * 0.35;
          out.push(it);
        }
      },
    });
    this.add({
      name: "iceblocks", kind: "ice", cell: 36, radius: 420, hiRadius: 420, hi: ice, lo: null, cast: true, maxPer: 700,
      gen: (cx, cz, rng, out) => {
        const x0 = cx * 36, z0 = cz * 36;
        sampleHeight(x0 + 18, z0 + 18, 20);
        let w = Math.max(S.iceWall * 1.5, S.ice * 0.8);
        if (S.shelf > 0.5 && S.d < 260) w = Math.max(w, 0.9);
        if (w < 0.25 || S.lake > 0.2) return;
        const n = Math.min(6, Math.floor(w * 2.2 + rng() - 0.2));
        for (let i = 0; i < n; i++) {
          const x = x0 + rng() * 36, z = z0 + rng() * 36;
          const h = sampleHeight(x, z, 1);
          const iceOK = S.ice >= 0.3 || S.iceWall >= 0.25 || S.shelf > 0.5;
          const r = 0.5 + Math.pow(rng(), 2.4) * 3.2;
          const dP = Math.max(1.2, r * 0.85);
          const hLow = Math.min(h, sampleHeight(x, z, 14), sampleHeight(x + dP, z, 10), sampleHeight(x - dP, z, 10), sampleHeight(x, z + dP, 10), sampleHeight(x, z - dP, 10));
          const slopeSpan = (h - hLow) / dP;
          if (h < 1 || !iceOK || slopeSpan > 1.15) { rng(); rng(); continue; }
          const it = mk(x, hLow - r * 0.24, z, r, rng, Math.floor(rng() * 2), rng(), rng(), 0, 0);
          it.sx = r * (0.8 + rng() * 0.8); it.sy = r * (0.7 + rng() * 0.9); it.sz = r * (0.8 + rng() * 0.8);
          it.rx = (rng() - 0.5) * 0.5; it.rz = (rng() - 0.5) * 0.5;
          out.push(it);
        }
      },
    });
    this.add({
      name: "crystals", kind: "crystal", cell: 24, radius: 130, hiRadius: 130, hi: [crystalGeo()], lo: null, cast: false, maxPer: 900,
      gen: (cx, cz, rng, out) => {
        const x0 = cx * 24, z0 = cz * 24;
        sampleHeight(x0 + 12, z0 + 12, 10);
        const w = Math.max(S.ice, S.iceWall);
        if (w < 0.4 || S.lake > 0.2) return;
        const n = Math.floor(1.4 * w + rng() - 0.3);
        for (let i = 0; i < n; i++) {
          const x = x0 + rng() * 24, z = z0 + rng() * 24;
          const h = sampleHeight(x, z, 1);
          if (h < 1) continue;
          const s = 0.2 + rng() * 0.55;
          const it = mk(x, h - 0.03, z, s, rng, 0, rng(), rng(), 0, 0);
          it.rx = (rng() - 0.5) * 0.2; it.rz = (rng() - 0.5) * 0.2;
          out.push(it);
        }
      },
    });
    this.add({
      name: "moss", kind: "moss", cell: 14, radius: 150, hiRadius: 150, hi: [mossGeo()], lo: null, cast: false, maxPer: 2600,
      gen: (cx, cz, rng, out) => {
        const x0 = cx * 14, z0 = cz * 14;
        const h0 = sampleHeight(x0 + 7, z0 + 7, 8);
        if (S.rocky < 0.15 || h0 < 2 || h0 > 240 || S.lake > 0.1) return;
        const dens = S.rocky * 6 * (0.35 + 0.65 * (noise(x0 / 60 + 4, z0 / 60) * 0.5 + 0.5));
        const n = Math.min(9, Math.floor(dens + rng()));
        for (let i = 0; i < n; i++) {
          const x = x0 + rng() * 14, z = z0 + rng() * 14;
          const h = sampleHeight(x, z, 1);
          const hx = sampleHeight(x + 1.5, z, 1);
          if (h < 1.5 || Math.abs(hx - h) > 0.9 || S.lake > 0.1) { rng(); rng(); continue; }
          const s = 0.12 + Math.pow(rng(), 2) * 0.7;
          const it = mk(x, h - 0.02, z, s, rng, 0, rng(), rng(), 0, 0);
          it.sy = s * 0.35;
          out.push(it);
        }
      },
    });
    this.add({
      name: "tufts", kind: "tuft", cell: 14, radius: 100, hiRadius: 100, hi: [tuftGeo()], lo: null, cast: false, maxPer: 1800,
      gen: (cx, cz, rng, out) => {
        const x0 = cx * 14, z0 = cz * 14;
        const h0 = sampleHeight(x0 + 7, z0 + 7, 8);
        if (S.rocky < 0.45 || S.coastal < 0.5 || h0 < 2 || h0 > 90 || S.lake > 0.1) return;
        const n = Math.min(6, Math.floor(S.rocky * 2.2 * (0.3 + 0.7 * (noise(x0 / 45 + 9, z0 / 45) * 0.5 + 0.5)) + rng() - 0.2));
        for (let i = 0; i < n; i++) {
          const x = x0 + rng() * 14, z = z0 + rng() * 14;
          const h = sampleHeight(x, z, 1);
          if (h < 1.5 || S.lake > 0.1) continue;
          const s = 0.18 + rng() * 0.3;
          out.push(mk(x, h - 0.02, z, s, rng, 0, rng(), rng(), 0, 0));
        }
      },
    });
    this.buildFlags(tex);
    for (const c of this.classes) {
      const hi: THREE.InstancedMesh[] = [], lo: THREE.InstancedMesh[] | null = c.lo ? [] : null;
      const mat = createPropMaterial(c.kind, tex);
      const mkMesh = (g: THREE.BufferGeometry, hiLod: boolean) => {
        const m = new THREE.InstancedMesh(g, mat, c.maxPer);
        m.count = 0; m.frustumCulled = false;
        m.castShadow = c.cast && hiLod; m.receiveShadow = true;
        m.setColorAt(0, this.tmpC.setRGB(0, 0, 0));
        this.group.add(m);
        return m;
      };
      c.hi.forEach((g) => hi.push(mkMesh(g, true)));
      c.lo?.forEach((g) => lo!.push(mkMesh(g, false)));
      this.meshes.push({ hi, lo });
      this.caches.push(new Map());
      this.last.push({ cx: 1e9, cz: 1e9, px: 1e9, pz: 1e9, complete: false });
    }
  }

  private add(c: PropClass) { this.classes.push(c); }

  private buildFlags(tex: TextureLibrary) {
    const pts: [number, number][] = [];
    for (let i = 0; i <= 13; i++) pts.push([SPAWN.x + Math.sin(i * 0.6) * 90, SPAWN.z - 60 - i * 360]);
    for (let i = 1; i <= 7; i++) pts.push([SPAWN.x - i * 330, SPAWN.z - 400 - i * 190]);
    for (let i = 1; i <= 6; i++) pts.push([SPAWN.x + 350 * i, SPAWN.z - 700 - i * 450]);
    const good = pts.map(([x, z]) => ({ x, z, h: sampleHeight(x, z, 1), lake: S.lake })).filter((p) => p.h > 2 && p.lake < 0.05);
    const poleG = new THREE.CylinderGeometry(0.025, 0.035, 2.6, 6); poleG.translate(0, 1.3, 0);
    const clothG = new THREE.PlaneGeometry(1.2, 0.7, 8, 2); clothG.translate(0.6, 0, 0); // x em [0,1.2]
    const poleMat = createPropMaterial("rock", tex);
    const flagMat = createPropMaterial("flag", tex);
    this.flagMaterials.push(poleMat, flagMat);
    const poles = new THREE.InstancedMesh(poleG, poleMat, good.length);
    const cloths = new THREE.InstancedMesh(clothG, flagMat, good.length);
    const col = new THREE.Color(0.25, 0.25, 0.25);
    good.forEach((p, i) => {
      this.tmpM.makeTranslation(p.x, p.h - 0.1, p.z);
      poles.setMatrixAt(i, this.tmpM); poles.setColorAt(i, col.setRGB(0.5, 0.0, 0.0));
      this.tmpE.set(0, -WIND_ANGLE + Math.sin(i * 1.7) * 0.2, 0);
      this.tmpQ.setFromEuler(this.tmpE);
      this.tmpM.compose(this.tmpP.set(p.x, p.h + 2.15, p.z), this.tmpQ, this.tmpS.set(1, 1, 1));
      cloths.setMatrixAt(i, this.tmpM);
    });
    poles.frustumCulled = false; cloths.frustumCulled = false;
    poles.castShadow = true;
    this.group.add(poles, cloths);
  }

  /** empurra o jogador para fora de rochas grandes (colisão só onde necessário) */
  pushOut(p: THREE.Vector3, r: number) {
    const c = this.caches[0], cell = 48;
    const cx = Math.floor(p.x / cell), cz = Math.floor(p.z / cell);
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const arr = c.get(`${cx + i},${cz + j}`);
      if (!arr) continue;
      for (const it of arr) {
        if (it.col <= 0) continue;
        const dx = p.x - it.x, dz = p.z - it.z;
        const rr = it.col + r, d2 = dx * dx + dz * dz;
        if (d2 < rr * rr && p.y < it.y + it.col * 1.1) {
          const d = Math.sqrt(d2) || 0.001;
          p.x = it.x + (dx / d) * rr; p.z = it.z + (dz / d) * rr;
        }
      }
    }
  }

  private viewFwdX = 0;
  private viewFwdZ = -1;
  private lastViewFx = 0;
  private lastViewFz = -1;
  private viewCosMin = 0.12;

  update(cam: THREE.Vector3, genBudget: number, camFwd?: THREE.Vector3, cosMin = 0.12) {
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

    this.stats.instances = 0;
    for (let ci = 0; ci < this.classes.length; ci++) {
      const c = this.classes[ci], cache = this.caches[ci], last = this.last[ci];
      const radius = c.radius * this.radiusScale;
      const cx = Math.floor(cam.x / c.cell), cz = Math.floor(cam.z / c.cell);
      const R = Math.ceil(radius / c.cell);
      let generated = 0, missing = false;
      // altitude alta: sem props pequenos
      const high = cam.y - 0 > 600 && c.cell < 40;
      if (high) { for (const m of this.meshes[ci].hi) m.count = 0; this.meshes[ci].lo?.forEach((m) => (m.count = 0)); continue; }
      const moved = Math.hypot(cam.x - last.px, cam.z - last.pz) > 12;
      // Evita centenas de strings/consultas a Map por classe quando a cena está estável.
      if (last.complete && cx === last.cx && cz === last.cz && !moved && !turned) {
        this.stats.instances += this.countOf(ci);
        continue;
      }
      for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) {
        if (i * i + j * j > R * R + 1) continue;
        const key = `${cx + i},${cz + j}`;
        if (cache.has(key)) continue;
        if (generated >= genBudget) { missing = true; continue; }
        generated++;
        const rng = mulberry32((((cx + i) * 73856093) ^ ((cz + j) * 19349663) ^ (ci * 83492791)) >>> 0);
        const out: Inst[] = [];
        c.gen(cx + i, cz + j, rng, out);
        cache.set(key, out);
      }
      if (!missing && generated === 0 && cx === last.cx && cz === last.cz && !moved && !turned && last.px !== 1e9) {
        last.complete = true;
        this.stats.instances += this.countOf(ci);
        continue;
      }
      last.complete = !missing;
      last.cx = cx; last.cz = cz; last.px = cam.x; last.pz = cam.z;
      this.rebuild(ci, cam, cx, cz, R, radius);
      // descarrega células distantes
      if (cache.size > (2 * R + 1) * (2 * R + 1) * 2.4) {
        for (const k of cache.keys()) {
          const [kx, kz] = k.split(",").map(Number);
          if (Math.abs(kx - cx) > R + 3 || Math.abs(kz - cz) > R + 3) cache.delete(k);
        }
      }
      this.stats.instances += this.countOf(ci);
    }
  }

  private countOf(ci: number) {
    let n = 0;
    for (const m of this.meshes[ci].hi) n += m.count;
    this.meshes[ci].lo?.forEach((m) => (n += m.count));
    return n;
  }

  private rebuild(ci: number, cam: THREE.Vector3, cx: number, cz: number, R: number, radius: number) {
    const c = this.classes[ci], cache = this.caches[ci], mm = this.meshes[ci];
    const hiN = mm.hi.map(() => 0), loN = mm.lo ? mm.lo.map(() => 0) : [];
    const r2 = radius * radius, h2 = c.hiRadius * c.hiRadius * this.radiusScale * this.radiusScale;
    const fx = this.viewFwdX, fz = this.viewFwdZ, cosMin = this.viewCosMin;
    const shadowKeep2 = 46 * 46;
    for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) {
      const arr = cache.get(`${cx + i},${cz + j}`);
      if (!arr) continue;
      for (const it of arr) {
        const dx = it.x - cam.x, dz = it.z - cam.z, d2 = dx * dx + dz * dz;
        if (d2 > r2) continue;
        // Culling de cone traseiro além da zona próxima de sombras (46m)
        if (cosMin > -1 && d2 > shadowKeep2) {
          const invD = 1 / Math.sqrt(d2);
          if ((dx * fx + dz * fz) * invD < cosMin) continue;
        }
        const useHi = !mm.lo || d2 < h2;
        const list = useHi ? mm.hi : mm.lo!;
        const counts = useHi ? hiN : loN;
        const vi = it.v % list.length;
        const mesh = list[vi];
        const n = counts[vi];
        if (n >= c.maxPer) continue;
        this.tmpE.set(it.rx, it.ry, it.rz);
        this.tmpQ.setFromEuler(this.tmpE);
        this.tmpM.compose(this.tmpP.set(it.x, it.y, it.z), this.tmpQ, this.tmpS.set(it.sx, it.sy, it.sz));
        mesh.setMatrixAt(n, this.tmpM);
        mesh.setColorAt(n, this.tmpC.setRGB(it.c0, it.c1, it.c2));
        counts[vi] = n + 1;
      }
    }
    mm.hi.forEach((m, k) => { m.count = hiN[k]; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; });
    mm.lo?.forEach((m, k) => { m.count = loN[k]; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; });
  }
}

void smoothstep;
