// OCEANO + ICEBERGS. A água perto da costa é desenhada pelo próprio shader do terreno (interseção
// exata raio/plano y=0, com profundidade real => espuma, bancos rasos, fundo visível). Este plano
// só cobre o horizonte distante com a MESMA função oceanColor() (sem costura).
import * as THREE from "three";
import { U, GLSL_COMMON } from "../render/atmosphere";
import { createPropMaterial } from "../render/propMaterials";
import type { TextureLibrary } from "../render/textures";
import { sampleHeight, coastZ, S } from "./heightfield";
import { mulberry32, noise, fbm } from "../core/noise";

const VERT = /* glsl */ `
uniform vec3 uCenter; uniform float uScale;
varying vec3 vWP;
void main(){
  vec3 p = position;
  vWP = vec3(p.x * uScale + uCenter.x, 0.0, p.z * uScale + uCenter.z);
  gl_Position = projectionMatrix * viewMatrix * vec4(vWP, 1.0);
}
`;
const FRAG = /* glsl */ `
${GLSL_COMMON}
varying vec3 vWP;
void main(){
  vec3 vd = normalize(vWP - uCamPos);
  vec3 col = oceanColor(vWP, vd, 400.0, vec3(0.0));
  col = applyAtmos(col, vWP);
  gl_FragColor = vec4(col, 1.0);
}
`;

function bergGeometry(kind: "tabular" | "ramp" | "peak", seed: number, seg: number, bottom: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(1, 1, 1, seg, Math.max(2, Math.round(seg * 0.35)), seg);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i) + 0.5, z = p.getZ(i);
    // fachadas irregulares e cantos arredondados
    const jx = noise(x * 5 + seed, y * 4) * 0.035 + noise(z * 9 + seed * 2, y * 7) * 0.012;
    const jz = noise(z * 5 + seed * 3, y * 4) * 0.035 + noise(x * 9 + seed, y * 7 + 3) * 0.012;
    x += jx * (0.4 + y); z += jz * (0.4 + y);
    const r = Math.hypot(x, z);
    if (r > 0.42) { const k = 0.42 + (r - 0.42) * 0.82; x *= k / r; z *= k / r; }
    if (kind === "ramp") y *= 1 - 0.55 * Math.max(0, x + 0.1) * Math.max(0, x + 0.1) * 3 * (y > 0.5 ? 1 : 0.2);
    if (kind === "peak") {
      const w = 1 - y * 0.82; x *= w; z *= w;
      y += y > 0.9 ? noise(x * 6 + seed, z * 6) * 0.25 + 0.15 * Math.abs(noise(x * 14, z * 14 + seed)) : 0;
    } else if (y > 0.95) y += noise(x * 7 + seed, z * 7) * 0.025 + fbm(x * 15, z * 15 + seed, 2) * 0.012;
    p.setXYZ(i, x, y * (1 + bottom) - bottom, z);
  }
  g.computeVertexNormals();
  return g;
}

export class Ocean {
  group = new THREE.Group();
  plane: THREE.Mesh;
  private mat: THREE.ShaderMaterial;
  private bergsMats: THREE.Material[] = [];
  private floes: THREE.InstancedMesh;
  private floeCell = 70;
  private floeKey = "";
  private floeBase: { x: number; z: number; s: number; r: number; h: number }[] = [];
  private bobs: { mesh: THREE.InstancedMesh; items: { x: number; z: number; sx: number; sy: number; sz: number; ry: number; ph: number }[] }[] = [];
  private tmp = new THREE.Object3D();

  constructor(tex: TextureLibrary) {
    this.group.name = "ocean";
    // plano com anéis logarítmicos (denso perto, esparso longe)
    const SEG = 96, RINGS = 42, R0 = 60, R1 = 190000;
    const pos: number[] = [], idx: number[] = [];
    const ratio = Math.pow(R1 / R0, 1 / (RINGS - 1));
    for (let r = 0; r < RINGS; r++) {
      const rad = r === 0 ? 0 : R0 * Math.pow(ratio, r - 1) * (r === 1 ? 1 : 1);
      for (let s = 0; s <= SEG; s++) { const a = (s / SEG) * Math.PI * 2; pos.push(Math.cos(a) * rad, 0, Math.sin(a) * rad); }
    }
    for (let r = 0; r < RINGS - 1; r++) for (let s = 0; s < SEG; s++) {
      const a = r * (SEG + 1) + s, b = a + SEG + 1;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
      uniforms: { ...U, uCenter: { value: new THREE.Vector3() }, uScale: { value: 1 } },
    });
    this.plane = new THREE.Mesh(geo, this.mat);
    this.plane.frustumCulled = false;
    this.plane.renderOrder = -5;
    this.group.add(this.plane);

    // ---- icebergs: gigantes tabulares + médios + blocos flutuantes ----
    const bergMat = createPropMaterial("berg", tex);
    this.bergsMats.push(bergMat);
    const rng = mulberry32(9090);
    const addClass = (geo: THREE.BufferGeometry, items: { x: number; z: number; sx: number; sy: number; sz: number; ry: number; ph: number }[]) => {
      if (!items.length) return;
      const m = new THREE.InstancedMesh(geo, bergMat, items.length);
      m.frustumCulled = false;
      m.castShadow = false; m.receiveShadow = true;
      const col = new THREE.Color();
      for (let i = 0; i < items.length; i++) { col.setRGB(rng(), rng(), 0); m.setColorAt(i, col); }
      m.instanceColor!.needsUpdate = true;
      this.group.add(m);
      this.bobs.push({ mesh: m, items });
      this.writeBob(this.bobs[this.bobs.length - 1], 0);
    };
    const giants: any[] = [], mids: any[] = [], ramps: any[] = [], peaks: any[] = [];
    // gigantes (células de 6 km)
    for (let ix = -10; ix <= 10; ix++) for (let iz = 0; iz <= 6; iz++) {
      const a = rng(), b = rng(), c = rng(), d = rng(), e = rng();
      if (a > 0.4) continue;
      const x = (ix + 0.15 + b * 0.7) * 6000;
      const cz = coastZ(x);
      const z = cz + 900 + iz * 5200 + c * 3500;
      if (sampleHeight(x, z, 400) > -30) continue;
      const w = 350 + d * d * 1500;
      giants.push({ x, z, sx: w, sy: 35 + e * 70, sz: w * (0.45 + rng() * 0.55), ry: rng() * 6.28, ph: rng() * 6.28 });
    }
    // médios (células 1.5 km, até ~35 km da costa)
    for (let ix = -26; ix <= 26; ix++) for (let iz = 0; iz < 22; iz++) {
      const a = rng(), b = rng(), c = rng(), d = rng(), e = rng(), f = rng();
      if (a > 0.3) continue;
      const x = (ix + 0.1 + b * 0.8) * 1500;
      const z = coastZ(x) + 500 + iz * 1500 + c * 1200;
      if (sampleHeight(x, z, 120) > -25) continue;
      const w = 50 + d * d * 260;
      const it = { x, z, sx: w, sy: 10 + e * 38, sz: w * (0.5 + rng() * 0.5), ry: rng() * 6.28, ph: f * 6.28 };
      (e > 0.7 ? peaks : e > 0.4 ? ramps : mids).push(it);
    }
    addClass(bergGeometry("tabular", 1.3, 16, 0.02), giants);
    addClass(bergGeometry("tabular", 4.1, 8, 0.03), mids);
    addClass(bergGeometry("ramp", 6.2, 10, 0.03), ramps);
    addClass(bergGeometry("peak", 2.2, 10, 0.03), peaks);

    // blocos flutuantes pequenos (dinâmicos em torno do jogador)
    const fg = bergGeometry("tabular", 7.7, 6, 0.5);
    this.floes = new THREE.InstancedMesh(fg, bergMat, 420);
    this.floes.frustumCulled = false;
    this.floes.count = 0;
    const fc = new THREE.Color();
    for (let i = 0; i < 420; i++) { fc.setRGB(rng(), rng(), 0); this.floes.setColorAt(i, fc); }
    this.floes.instanceColor!.needsUpdate = true;
    this.group.add(this.floes);
  }

  private writeBob(b: { mesh: THREE.InstancedMesh; items: any[] }, t: number) {
    const o = this.tmp;
    for (let i = 0; i < b.items.length; i++) {
      const it = b.items[i];
      const amp = Math.min(0.5, 6 / Math.max(it.sx, 1));
      o.position.set(it.x, Math.sin(t * 0.5 + it.ph) * amp, it.z);
      o.rotation.set(Math.sin(t * 0.37 + it.ph) * 0.004 * (30 / Math.max(it.sx, 30)), it.ry, Math.cos(t * 0.31 + it.ph * 2) * 0.004 * (30 / Math.max(it.sx, 30)));
      o.scale.set(it.sx, it.sy, it.sz);
      o.updateMatrix();
      b.mesh.setMatrixAt(i, o.matrix);
    }
    b.mesh.instanceMatrix.needsUpdate = true;
  }

  private updateFloes(cam: THREE.Vector3, t: number) {
    const cs = this.floeCell;
    const cx = Math.floor(cam.x / cs), cz = Math.floor(cam.z / cs);
    const key = cx + "_" + cz;
    if (key !== this.floeKey) {
      this.floeKey = key;
      this.floeBase.length = 0;
      const R = 8;
      for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) {
        const gx = cx + i, gz = cz + j;
        const rr = mulberry32(((gx * 73856093) ^ (gz * 19349663)) >>> 0);
        const a = rr(), b = rr(), c = rr(), d = rr(), e = rr();
        const x = (gx + b) * cs, z = (gz + c) * cs;
        const cl = coastZ(x);
        if (z < cl + 25) continue;
        // mais blocos perto da costa (gelo marinho / brash ice)
        const near = Math.exp(-(z - cl) / 3500);
        if (a > 0.12 + 0.5 * near) continue;
        if (this.floeBase.length >= 420) break;
        sampleHeight(x, z, 40);
        if (S.d > -20) continue;
        const s = 3 + d * d * 26;
        this.floeBase.push({ x, z, s, r: e * 6.28, h: 0.5 + d * 2.2 });
      }
      this.floes.count = this.floeBase.length;
    }
    const o = this.tmp;
    for (let i = 0; i < this.floeBase.length; i++) {
      const f = this.floeBase[i];
      o.position.set(f.x + Math.sin(t * 0.1 + f.r) * 2, Math.sin(t * 0.9 + f.r * 3) * 0.12, f.z + Math.cos(t * 0.08 + f.r) * 2);
      o.rotation.set(Math.sin(t * 0.7 + f.r) * 0.02, f.r + t * 0.01, Math.cos(t * 0.6 + f.r * 2) * 0.02);
      o.scale.set(f.s, f.h, f.s * 0.8);
      o.updateMatrix();
      this.floes.setMatrixAt(i, o.matrix);
    }
    this.floes.instanceMatrix.needsUpdate = true;
  }

  update(cam: THREE.Vector3, t: number, radiusM: number) {
    (this.mat.uniforms.uCenter.value as THREE.Vector3).set(cam.x, 0, cam.z);
    this.mat.uniforms.uScale.value = Math.max(0.1, radiusM / 190000);
    const near = cam.z > coastZ(cam.x) - 6000 || Math.abs(cam.y) > 800;
    this.floes.visible = near;
    if (near) this.updateFloes(cam, t);
    for (const b of this.bobs) {
      // bobbing leve em baixa frequência (a cada ~0.15 s)
      if (Math.floor(t * 6) !== (b as any)._k) { (b as any)._k = Math.floor(t * 6); this.writeBob(b, t); }
    }
  }
}
