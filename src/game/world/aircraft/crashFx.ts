import * as THREE from "three";
import { U, patchAtmosphere } from "../../render/atmosphere";
import type { TextureLibrary } from "../../render/textures";
import { sampleHeight } from "../heightfield";

const SMOKE_N = 360;
const FIRE_N = 240;

const FX_VERT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec4 aInfo; // age01, size, alpha, kind (0=smoke, 1=flame, 2=spark)
attribute vec2 aSeed; // rot, rand
uniform float uPx;
uniform float uViewportH;
varying float vAge;
varying float vKind;
varying float vAlpha;
varying float vRot;
varying float vSeed;
varying float vDist;
void main(){
  vec4 mv = viewMatrix * vec4(position, 1.0);
  vDist = max(-mv.z, 0.05);
  vAge = aInfo.x;
  vKind = aInfo.w;
  // Desvanece partículas que envolvem a câmera: evita um véu branco e o pico de overdraw
  // que antes tornava a navegação junto ao incêndio extremamente lenta.
  float nearFade = vKind < 0.5
    ? smoothstep(0.55, 2.9, vDist)
    : vKind < 1.5 ? smoothstep(0.24, 1.35, vDist) : smoothstep(0.08, 0.48, vDist);
  vAlpha = aInfo.z * nearFade;
  vRot = aSeed.x;
  vSeed = aSeed.y;
  float grow = vKind < 0.5 ? (0.50 + vAge * 2.3) : vKind < 1.5 ? (0.65 + (1.0 - vAge) * 0.55) : 1.0;
  float capScale = vKind < 0.5 ? 0.34 : vKind < 1.5 ? 0.17 : 0.035;
  float absoluteCap = vKind < 0.5 ? 340.0 : vKind < 1.5 ? 150.0 : 38.0;
  float maxPx = min(absoluteCap, max(24.0, uViewportH * capScale));
  gl_PointSize = clamp(aInfo.y * grow * uPx / vDist, 0.0, maxPx) * step(0.002, vAlpha);
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}
`;

const FX_FRAG = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform float uTime;
uniform float uDay;
uniform float uNight;
uniform vec3 uFogColor;
uniform float uFogLen;
uniform float uSnowFog;
varying float vAge;
varying float vKind;
varying float vAlpha;
varying float vRot;
varying float vSeed;
varying float vDist;

float h21(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vn(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p){
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 3; i++){ v += a * vn(p); p = p * 2.07 + 7.13; a *= 0.5; }
  return v;
}

void main(){
  #include <logdepthbuf_fragment>
  vec2 uv = gl_PointCoord * 2.0 - 1.0;
  float ca = cos(vRot + vAge * 1.4), sa = sin(vRot + vAge * 1.4);
  vec2 ruv = mat2(ca, -sa, sa, ca) * uv;
  float d = length(uv);
  if (d > 1.0) discard;

  float fogA = 1.0 - exp(-pow(vDist / max(uFogLen, 80.0), 1.45));
  float blizzardFade = clamp(uSnowFog * (1.0 - exp(-vDist * 0.011)) * 0.58, 0.0, 0.68);
  float atm = clamp(max(fogA, blizzardFade), 0.0, 0.90);

  if (vKind < 0.5) {
    float n = fbm(ruv * 2.3 + vec2(vSeed * 13.0, -uTime * 0.52 - vAge * 1.6));
    float mask = smoothstep(0.98, 0.16, d + (n - 0.5) * 0.52);
    float fadeIn = smoothstep(0.0, 0.07, vAge);
    float fadeOut = 1.0 - smoothstep(0.48, 1.0, vAge);
    float a = min(mask * fadeIn * fadeOut * vAlpha, 0.78);
    if (a < 0.008) discard;
    float emberBounce = smoothstep(0.24, 0.0, vAge) * (0.45 + 0.55 * n);
    vec3 soot = mix(vec3(0.016, 0.017, 0.02), vec3(0.068, 0.07, 0.078), n * 0.72) * (0.38 + 0.62 * uDay + 0.08 * uNight);
    soot += vec3(1.0, 0.28, 0.04) * emberBounce * (0.5 + 0.5 * sin(uTime * 11.0 + vSeed * 19.0));
    vec3 col = mix(soot, uFogColor, atm * 0.76);
    gl_FragColor = vec4(col, a);
    return;
  }

  if (vKind < 1.5) {
    vec2 fuv = vec2(uv.x * 1.18, uv.y * 0.85 - 0.12);
    float flick = vn(fuv * 3.6 + vec2(vSeed * 21.0, uTime * 5.2 + vAge * 3.5));
    float fd = length(fuv);
    float tongue = smoothstep(0.96, 0.12, fd + (flick - 0.5) * 0.52);
    float a = min(tongue * smoothstep(0.0, 0.10, vAge) * (1.0 - smoothstep(0.35, 1.0, vAge)) * vAlpha, 0.84);
    if (a < 0.01) discard;
    float hot = clamp((1.0 - fd) * 1.25 - vAge * 0.55 + flick * 0.25, 0.0, 1.0);
    vec3 fireCol = mix(vec3(1.1, 0.14, 0.02), vec3(2.2, 0.62, 0.06), smoothstep(0.18, 0.65, hot));
    fireCol = mix(fireCol, vec3(2.6, 2.0, 0.82), smoothstep(0.70, 0.98, hot));
    // Limita energia HDR acumulada sem apagar o núcleo quente das chamas.
    float fireEnergy = mix(0.62, 1.0, smoothstep(0.8, 3.5, vDist));
    fireCol = min(fireCol * fireEnergy, vec3(2.15, 1.55, 0.78));
    fireCol = mix(fireCol, uFogColor, atm * 0.42);
    gl_FragColor = vec4(fireCol, a);
    return;
  }

  float core = smoothstep(0.85, 0.05, d);
  float a = core * (1.0 - vAge) * vAlpha;
  if (a < 0.01) discard;
  vec3 sparkCol = mix(vec3(2.8, 0.85, 0.12), vec3(3.2, 2.1, 0.7), core);
  gl_FragColor = vec4(mix(sparkCol, uFogColor, atm * 0.35), a);
}
`;

export interface EmitterOpts {
  vx?: number; vy?: number; vz?: number;
  size: number; alpha: number; life: number;
  spread?: number;
}

class ParticleRing {
  pos: Float32Array;
  vel: Float32Array;
  info: Float32Array;
  seed: Float32Array;
  age: Float32Array;
  life: Float32Array;
  buoyancy: Float32Array;
  head = 0;
  geo: THREE.BufferGeometry;
  readonly points: THREE.Points;

  constructor(private n: number, private kind: 0 | 1 | 2, mat: THREE.ShaderMaterial, renderOrder: number, group: THREE.Group) {
    this.pos = new Float32Array(n * 3);
    this.vel = new Float32Array(n * 3);
    this.info = new Float32Array(n * 4);
    this.seed = new Float32Array(n * 2);
    this.age = new Float32Array(n).fill(1);
    this.life = new Float32Array(n).fill(1);
    this.buoyancy = new Float32Array(n);

    for (let i = 0; i < n; i++) {
      this.info[i * 4 + 3] = kind;
      this.seed[i * 2] = Math.random() * Math.PI * 2;
      this.seed[i * 2 + 1] = Math.random();
    }
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3));
    this.geo.setAttribute("aInfo", new THREE.BufferAttribute(this.info, 4));
    this.geo.setAttribute("aSeed", new THREE.BufferAttribute(this.seed, 2));
    this.geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e9);

    this.points = new THREE.Points(this.geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = renderOrder;
    this.points.visible = false;
    group.add(this.points);
  }

  emit(x: number, y: number, z: number, opts: EmitterOpts, buoy = 2.4) {
    this.points.visible = true;
    const i = this.head;
    this.head = (this.head + 1) % this.n;
    const sp = opts.spread ?? 0.35;
    this.pos[i * 3] = x + (Math.random() - 0.5) * sp;
    this.pos[i * 3 + 1] = y + (Math.random() - 0.5) * sp * 0.5;
    this.pos[i * 3 + 2] = z + (Math.random() - 0.5) * sp;
    this.vel[i * 3] = opts.vx ?? 0;
    this.vel[i * 3 + 1] = opts.vy ?? 0;
    this.vel[i * 3 + 2] = opts.vz ?? 0;
    this.age[i] = 0;
    this.life[i] = Math.max(0.15, opts.life * (0.8 + Math.random() * 0.45));
    this.buoyancy[i] = buoy * (0.75 + Math.random() * 0.5);
    this.info[i * 4] = 0;
    this.info[i * 4 + 1] = opts.size * (0.75 + Math.random() * 0.5);
    this.info[i * 4 + 2] = opts.alpha;
    this.info[i * 4 + 3] = this.kind;
  }

  step(dt: number, wind: THREE.Vector3, windMul: number, dragRate: number) {
    const drag = Math.exp(-dt * dragRate);
    let alive = 0;
    for (let i = 0; i < this.n; i++) {
      if (this.age[i] >= 1) {
        this.info[i * 4 + 2] = 0;
        continue;
      }
      alive++;
      this.age[i] += dt / this.life[i];
      this.info[i * 4] = Math.min(1, this.age[i]);
      const wx = wind.x * windMul;
      const wz = wind.z * windMul;
      this.vel[i * 3] = this.vel[i * 3] * drag + wx * (1 - drag) + Math.sin(this.age[i] * 9 + this.seed[i * 2]) * 0.8 * dt;
      this.vel[i * 3 + 2] = this.vel[i * 3 + 2] * drag + wz * (1 - drag) + Math.cos(this.age[i] * 8 + this.seed[i * 2]) * 0.8 * dt;
      this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * drag + this.buoyancy[i] * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
    }
    this.points.visible = alive > 0;
    if (alive === 0) return;
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aInfo.needsUpdate = true;
  }
}

export interface CrashSiteLayout {
  touchX: number; touchZ: number;
  frontX: number; frontZ: number;
  rearX: number; rearZ: number;
  wingLX: number; wingLZ: number;
  propLX: number; propLZ: number;
  burnX: number; burnZ: number;
}

/** Calcula ondulação exata da neve deslocada pelo impacto (sulco + montes fofos ao redor). */
export function evaluateCrashSnowField(wx: number, wz: number, layout: CrashSiteLayout): { dh: number; soot: number; inside: boolean } {
  const cx = 150;
  const cz = 5166;
  const R = 46;
  const distC = Math.hypot(wx - cx, wz - cz);
  if (distC >= R) return { dh: 0, soot: 0, inside: false };

  const fade = Math.max(0, 1 - distC / R);
  const edgeSmooth = fade * fade * (3 - 2 * fade);

  // Projeção no segmento da derrapagem principal (touch -> front)
  const sx = layout.frontX - layout.touchX;
  const sz = layout.frontZ - layout.touchZ;
  const sLen2 = sx * sx + sz * sz || 1;
  const proj = Math.max(0, Math.min(1, ((wx - layout.touchX) * sx + (wz - layout.touchZ) * sz) / sLen2));
  const px = layout.touchX + sx * proj;
  const pz = layout.touchZ + sz * proj;
  const perp = Math.hypot(wx - px, wz - pz);

  // Onda ondulada orgânica na neve fofa empurrada pelas asas e fuselagem
  const wave = Math.sin(wx * 0.42 + wz * 0.31) * 0.24 + Math.cos(wx * 0.78 - wz * 0.62) * 0.14;
  // Sulco fundo escavado ao longo do arrasto (exceto na rampa suave perto da entrada traseira da cabine aberta)
  const trench = Math.exp(-(perp * perp) / 9.5) * (-0.52 - 0.35 * Math.sin(proj * Math.PI));
  // Montes e ondas laterais de neve fofa empurrada (3.5..9 m ao lado do sulco)
  const sideBank = Math.exp(-Math.pow((perp - 5.2) / 3.2, 2)) * (1.25 + wave) * (0.35 + 0.65 * proj);

  // Banco de neve empurrado ADIANTE do nariz sem invadir a cabine/cockpit
  const dNose = Math.hypot(wx - (layout.frontX - 10.5), wz - (layout.frontZ - 10.5));
  const noseHeap = Math.exp(-(dNose * dNose) / 22) * (1.10 + wave * 0.65);

  // Mantém o interior da cabine dianteira desobstruído
  const dCabin = Math.hypot(wx - (layout.frontX - 2.6), wz - (layout.frontZ - 2.3));
  const cabinClear = Math.exp(-(dCabin * dCabin) / 26) * -0.90;

  // Monte ondulado enterrando a asa esquerda quebrada e hélice jogada
  const dWing = Math.hypot(wx - layout.wingLX, wz - layout.wingLZ);
  const wingHeap = Math.exp(-(dWing * dWing) / 24) * (1.35 + Math.sin(dWing * 0.9) * 0.32);

  const dProp = Math.hypot(wx - layout.propLX, wz - layout.propLZ);
  const propHeap = Math.exp(-(dProp * dProp) / 10) * (0.92 + Math.cos(dProp * 1.1) * 0.18);

  // Monte enterrando parte da cauda separada (rearHalf)
  const dTail = Math.hypot(wx - (layout.rearX + 2.2), wz - (layout.rearZ - 1.5));
  const tailHeap = Math.exp(-(dTail * dTail) / 22) * (1.42 + wave * 0.85);

  // Rampa de neve compacta exatamente na boca traseira da cabine dianteira para o jogador subir andando dentro do avião
  const dEntry = Math.hypot(wx - (layout.frontX + 0.8), wz - (layout.frontZ + 1.0));
  const entryMask = Math.exp(-(dEntry * dEntry) / 8.5);

  let dh = (trench + sideBank + noseHeap + cabinClear + wingHeap + propHeap + tailHeap) * edgeSmooth;
  // Mantém acesso de entrada limpo no vão partido sem cratera funda bloqueando a porta
  dh = dh * (1 - entryMask * 0.85) + 0.22 * entryMask;

  // Fuligem escurecida na trilha e próximo do incêndio
  const dBurn = Math.hypot(wx - layout.burnX, wz - layout.burnZ);
  const burnSoot = Math.exp(-(dBurn * dBurn) / 22) * 0.88;
  const trackSoot = Math.exp(-(perp * perp) / 6.0) * (0.35 + 0.55 * proj);
  const soot = Math.min(0.92, Math.max(burnSoot, trackSoot) * edgeSmooth);

  return { dh, soot, inside: edgeSmooth > 0.04 };
}

export class CrashFx {
  group = new THREE.Group();
  fireLight = new THREE.PointLight(0xff5e1c, 0, 42, 1.45);
  snowMesh: THREE.Mesh | null = null;
  private mat: THREE.ShaderMaterial;
  private smoke: ParticleRing;
  private flames: ParticleRing;
  private sparks: ParticleRing;
  private emitAccS = 0;
  private emitAccF = 0;
  private emitAccSp = 0;
  private simulationActive = true;

  constructor() {
    this.group.name = "CrashFx";
    this.mat = new THREE.ShaderMaterial({
      vertexShader: FX_VERT,
      fragmentShader: FX_FRAG,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uPx: { value: 800 },
        uViewportH: { value: 1080 },
        uTime: U.uTime,
        uDay: U.uDay,
        uNight: U.uNight,
        uFogColor: U.uFogColor,
        uFogLen: U.uFogLen,
        uSnowFog: U.uSnowFog,
      },
    });
    this.smoke = new ParticleRing(SMOKE_N, 0, this.mat, 7, this.group);
    this.flames = new ParticleRing(FIRE_N, 1, this.mat, 8, this.group);
    this.sparks = new ParticleRing(FIRE_N, 2, this.mat, 9, this.group);
    this.group.add(this.fireLight);
  }

  /** Malha de neve real deslocada pelo impacto: cratera, montes ondulados e fuligem. */
  buildDisplacedSnowMesh(layout: CrashSiteLayout, textures: TextureLibrary) {
    if (this.snowMesh) {
      this.snowMesh.geometry.dispose();
      (this.snowMesh.material as THREE.Material).dispose();
      this.group.remove(this.snowMesh);
    }
    const cx = 150, cz = 5166, size = 94, res = 96;
    const x0 = cx - size * 0.5, z0 = cz - size * 0.5;
    const pos: number[] = [];
    const uv: number[] = [];
    const col: number[] = [];
    const idx: number[] = [];

    for (let j = 0; j <= res; j++) {
      const tz = j / res;
      const wz = z0 + tz * size;
      for (let i = 0; i <= res; i++) {
        const tx = i / res;
        const wx = x0 + tx * size;
        const baseY = sampleHeight(wx, wz, 0.5);
        const { dh, soot, inside } = evaluateCrashSnowField(wx, wz, layout);
        // Borda externa mergulha levemente (-0.08m) abaixo do terreno natural para transição invisível
        const y = inside ? baseY + dh + 0.025 : baseY - 0.08;
        pos.push(wx, y, wz);
        uv.push(wx * 0.14, wz * 0.14);
        const shade = Math.max(0.14, 1.0 - soot * 0.84);
        col.push(shade, shade, Math.min(1.0, shade * 1.03));
      }
    }

    const row = res + 1;
    for (let j = 0; j < res; j++) {
      for (let i = 0; i < res; i++) {
        const a = j * row + i, b = a + 1, c = a + row, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({
      map: textures.snowCol,
      normalMap: textures.snow,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: textures.snowRough,
      roughness: 0.88,
      metalness: 0.02,
      vertexColors: true,
    });
    mat.onBeforeCompile = (shader) => patchAtmosphere(shader);
    mat.customProgramCacheKey = () => "crash_snow_mound_v1";

    this.snowMesh = new THREE.Mesh(geo, mat);
    this.snowMesh.castShadow = true;
    this.snowMesh.receiveShadow = true;
    this.group.add(this.snowMesh);
  }

  emitSpark(x: number, y: number, z: number) {
    for (let i = 0; i < 6; i++) {
      this.sparks.emit(x, y, z, {
        vx: (Math.random() - 0.5) * 1.8,
        vy: -0.6 - Math.random() * 1.4,
        vz: (Math.random() - 0.5) * 1.8,
        size: 0.14,
        alpha: 0.95,
        life: 0.38,
        spread: 0.18,
      }, -5.5);
    }
  }

  burstImpact(x: number, y: number, z: number) {
    for (let i = 0; i < 48; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 2.5 + Math.random() * 9.5;
      this.flames.emit(x, y + 0.5, z, {
        vx: Math.cos(a) * spd, vy: 1.5 + Math.random() * 7.5, vz: Math.sin(a) * spd,
        size: 1.7 + Math.random() * 2.1, alpha: 0.94, life: 1.05, spread: 2.6,
      }, 2.4);
    }
    for (let i = 0; i < 56; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 2.0 + Math.random() * 8.0;
      this.smoke.emit(x, y + 0.8, z, {
        vx: Math.cos(a) * spd, vy: 2.4 + Math.random() * 5.8, vz: Math.sin(a) * spd,
        size: 2.5 + Math.random() * 2.5, alpha: 0.90, life: 6.2, spread: 3.2,
      }, 3.6);
    }
    for (let i = 0; i < 64; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 6 + Math.random() * 15;
      this.sparks.emit(x, y + 0.7, z, {
        vx: Math.cos(a) * spd, vy: 4 + Math.random() * 11, vz: Math.sin(a) * spd,
        size: 0.30, alpha: 1.0, life: 1.35, spread: 1.8,
      }, -6.5);
    }
  }

  emitZone(
    dt: number,
    pos: THREE.Vector3,
    mode: "flightEngine" | "wreckInferno" | "wreckSmolder",
    velocity?: THREE.Vector3,
  ) {
    if (!this.simulationActive) {
      this.emitAccS = this.emitAccF = this.emitAccSp = 0;
      return;
    }
    const rateS = mode === "flightEngine" ? 42 : mode === "wreckInferno" ? 26 : 11;
    const rateF = mode === "flightEngine" ? 14 : mode === "wreckInferno" ? 38 : 7;
    const rateSp = mode === "wreckInferno" ? 28 : mode === "flightEngine" ? 12 : 0;

    this.emitAccS += dt * rateS;
    this.emitAccF += dt * rateF;
    this.emitAccSp += dt * rateSp;

    while (this.emitAccS >= 1) {
      this.emitAccS -= 1;
      const isFlight = mode === "flightEngine";
      this.smoke.emit(
        pos.x,
        pos.y + (isFlight ? 0 : 0.4),
        pos.z,
        {
          vx: (velocity ? velocity.x * 0.08 : 0) + (Math.random() - 0.5) * 1.5,
          vy: isFlight ? 2.2 + Math.random() * 1.8 : 2.8 + Math.random() * 2.6,
          vz: (velocity ? velocity.z * 0.08 : 0) + (Math.random() - 0.5) * 1.5,
          size: isFlight ? 2.4 + Math.random() * 1.5 : mode === "wreckInferno" ? 2.1 + Math.random() * 1.6 : 1.4,
          alpha: mode === "wreckSmolder" ? 0.64 : 0.90,
          life: isFlight ? 6.0 : 8.5,
          spread: isFlight ? 0.65 : mode === "wreckInferno" ? 1.55 : 0.85,
        },
        isFlight ? 2.0 : 3.4,
      );
    }

    while (this.emitAccF >= 1) {
      this.emitAccF -= 1;
      const isInferno = mode === "wreckInferno";
      this.flames.emit(
        pos.x,
        pos.y + 0.1,
        pos.z,
        {
          vx: (velocity ? velocity.x * 0.06 : 0) + (Math.random() - 0.5) * 1.3,
          vy: isInferno ? 2.6 + Math.random() * 3.0 : 1.5 + Math.random() * 1.7,
          vz: (velocity ? velocity.z * 0.06 : 0) + (Math.random() - 0.5) * 1.3,
          size: isInferno ? 1.35 + Math.random() * 1.15 : mode === "flightEngine" ? 0.88 : 0.72,
          alpha: mode === "flightEngine" ? 0.82 : 0.94,
          life: isInferno ? 0.78 : 0.48,
          spread: isInferno ? 1.45 : 0.42,
        },
        3.8,
      );
    }

    while (this.emitAccSp >= 1) {
      this.emitAccSp -= 1;
      this.sparks.emit(
        pos.x,
        pos.y + 0.4,
        pos.z,
        {
          vx: (Math.random() - 0.5) * 3.8,
          vy: 2.8 + Math.random() * 5.2,
          vz: (Math.random() - 0.5) * 3.8,
          size: 0.24,
          alpha: 0.95,
          life: 1.3,
          spread: 1.3,
        },
        -2.0,
      );
    }
  }

  update(dt: number, timeSec: number, viewportH: number, fovDeg: number, wind: THREE.Vector3, fireFocus?: THREE.Vector3, firePower = 0, cameraPos?: THREE.Vector3) {
    this.simulationActive = !cameraPos || !fireFocus || cameraPos.distanceToSquared(fireFocus) < 420 * 420;
    if (!this.simulationActive) {
      this.emitAccS = this.emitAccF = this.emitAccSp = 0;
      this.smoke.points.visible = this.flames.points.visible = this.sparks.points.visible = false;
      this.fireLight.intensity = 0;
      return;
    }
    this.mat.uniforms.uPx.value = (viewportH * 0.5) / Math.tan((fovDeg * Math.PI) / 360);
    this.mat.uniforms.uViewportH.value = Math.max(1, viewportH);
    this.smoke.step(dt, wind, 0.72, 1.35);
    this.flames.step(dt, wind, 0.26, 2.2);
    this.sparks.step(dt, wind, 0.95, 1.6);

    if (fireFocus && firePower > 0.01) {
      this.fireLight.position.set(
        fireFocus.x + Math.sin(timeSec * 19) * 0.22,
        fireFocus.y + 1.6 + Math.cos(timeSec * 23) * 0.18,
        fireFocus.z + Math.cos(timeSec * 17) * 0.22,
      );
      const flicker = 0.72 + 0.18 * Math.sin(timeSec * 13) + 0.12 * Math.cos(timeSec * 29) + 0.08 * Math.sin(timeSec * 47);
      let clarity = 1;
      if (cameraPos) {
        const d = cameraPos.distanceTo(fireFocus);
        const t = THREE.MathUtils.clamp((d - 0.65) / 4.0, 0, 1);
        clarity = 0.28 + 0.72 * t * t * (3 - 2 * t);
      }
      this.fireLight.intensity = 42 * firePower * Math.max(0.35, flicker) * clarity;
    } else {
      this.fireLight.intensity = 0;
    }
  }

  dispose() {
    this.smoke.geo.dispose();
    this.flames.geo.dispose();
    this.sparks.geo.dispose();
    this.snowMesh?.geometry.dispose();
    if (this.snowMesh) (this.snowMesh.material as THREE.Material).dispose();
    this.mat.dispose();
  }
}
