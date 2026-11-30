// LAGOS CONGELÁVEIS — simulação + física + render.
// Estágios: água líquida → película fina → parcialmente congelado (água escura visível sob gelo
// transparente) → congelado → neve acumulada. A espessura é calculada pela MESMA fórmula no
// shader (visual) e em JS (colisão): só gelo >= 0.30 m sustenta o jogador.
import * as THREE from "three";
import { LAKES, lakesNear, lakeD, sampleHeight, type Lake } from "./heightfield";
import { fbm, smoothstep, clamp } from "../core/noise";
import { U, GLSL_COMMON } from "../render/atmosphere";
import type { TerrainUniforms } from "../render/terrainMaterial";

export const SAFE_THICKNESS = 0.3;

// Reservatórios com maior renovação/calor armazenado não viram placas homogêneas no modo
// automático. O controle manual continua cobrindo todo o intervalo 0..1 e a física não muda.
function autoFreezeLimit(def: Lake): number {
  if (def.id === "escuro") return 0.18;
  if (def.id === "degelo") return 0.54;
  if (def.id === "espelho") return 0.66;
  if (def.id === "costeira") return 0.9;
  return 1;
}

export function iceLocal(freeze: number, weak: number, shore: number) {
  return freeze * 1.25 - 0.12 * weak - 0.2 * (1 - shore);
}
export function iceThickness(freeze: number, weak: number, shore: number) {
  return Math.max(0, iceLocal(freeze, weak, shore) - 0.15) * 0.9;
}
export function stageName(freeze: number, snow: number): string {
  if (freeze < 0.2) return "Água líquida";
  if (freeze < 0.42) return "Película fina de gelo";
  if (freeze < 0.68) return "Parcialmente congelado";
  if (snow > 0.28) return "Gelo com neve acumulada";
  return "Superfície congelada";
}

export interface LakeHit { lake: LakeRuntime; d: number; thickness: number; safe: boolean; level: number }

export class LakeRuntime {
  freeze: number;
  snow: number;
  res: number;
  weak: Float32Array;
  shore: Float32Array;
  tex: THREE.DataTexture;
  mesh!: THREE.Mesh;
  mat!: THREE.ShaderMaterial;
  maxDepth: number;
  constructor(public def: Lake) {
    this.freeze = def.freeze0;
    this.snow = def.snow0;
    this.res = def.R > 800 ? 224 : def.R > 400 ? 176 : 128;
    const res = this.res;
    this.weak = new Float32Array(res * res);
    this.shore = new Float32Array(res * res);
    this.maxDepth = def.depth + 6;
    const data = new Uint8Array(res * res * 4);
    const half = def.half;
    for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) {
      const x = def.x - half + ((i + 0.5) / res) * 2 * half;
      const z = def.z - half + ((j + 0.5) / res) * 2 * half;
      const d = lakeD(def, x, z);
      const depth = Math.max(0, def.level - sampleHeight(x, z, 5));
      const weak = fbm(x / 70 + def.seed, z / 70, 3) * 0.5 + 0.5;
      const shore = smoothstep(0.3, 1.0, d);
      const k = j * res + i;
      this.weak[k] = weak; this.shore[k] = shore;
      data[k * 4] = clamp(depth / this.maxDepth, 0, 1) * 255;
      data[k * 4 + 1] = weak * 255;
      data[k * 4 + 2] = shore * 255;
      // Cobertura além da linha d'água alimenta a saia de margem úmida no shader.
      data[k * 4 + 3] = clamp((1.16 - d) / 0.16, 0, 1) * 255;
    }
    this.tex = new THREE.DataTexture(data, res, res, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.tex.minFilter = this.tex.magFilter = THREE.LinearFilter;
    this.tex.generateMipmaps = false;
    this.tex.wrapS = this.tex.wrapT = THREE.ClampToEdgeWrapping;
    this.tex.needsUpdate = true;
  }

  private bilinear(arr: Float32Array, x: number, z: number): number {
    const half = this.def.half, res = this.res;
    const fx = clamp(((x - (this.def.x - half)) / (2 * half)) * res - 0.5, 0, res - 1.001);
    const fz = clamp(((z - (this.def.z - half)) / (2 * half)) * res - 0.5, 0, res - 1.001);
    const i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j;
    const a = arr[j * res + i], b = arr[j * res + i + 1], c = arr[(j + 1) * res + i], d = arr[(j + 1) * res + i + 1];
    return (a + (b - a) * tx) * (1 - tz) + (c + (d - c) * tx) * tz;
  }
  thicknessAt(x: number, z: number): number {
    return iceThickness(this.freeze, this.bilinear(this.weak, x, z), this.bilinear(this.shore, x, z));
  }
}

const VERT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
uniform vec3 uRect;
uniform sampler2D uLakeTex;
uniform float uFreeze;
uniform float uTime;
uniform float uSeed;
varying vec3 vWP; varying vec2 vUv;
void main(){
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vUv = (wp.xz - uRect.xy) / uRect.z;
  vec4 L = texture2D(uLakeTex, vUv);
  float local = uFreeze * 1.25 - 0.12 * L.g - 0.2 * (1. - L.b);
  float cover = smoothstep(0.1, 0.2, local);
  float liquid = 1. - cover;
  float wave = sin(wp.x * 0.19 + uTime * 1.1) * 0.007 + sin(wp.z * 0.31 - uTime * 1.4) * 0.004;
  float floatIce = sin(wp.x * 0.027 + uTime * 0.55 + uSeed) * sin(wp.z * 0.031 - uTime * 0.43) * 0.045;
  wp.y += wave * liquid + floatIce * cover * (1. - smoothstep(0.78, 1., uFreeze));
  vWP = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
  #include <logdepthbuf_vertex>
}
`;

const FRAG = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
${GLSL_COMMON}
uniform sampler2D uLakeTex; uniform sampler2D uFoot;
uniform vec3 uFootRect; uniform float uFreeze; uniform float uSnow; uniform float uMaxDepth;
uniform vec3 uPlayer; uniform float uStress; uniform float uSeed;
varying vec3 vWP; varying vec2 vUv;

vec3 vor(vec2 p){
  vec2 i = floor(p), f = fract(p);
  float f1 = 8., f2 = 8., id = 0.;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++){
    vec2 g = vec2(float(x), float(y));
    vec2 o = vec2(hs21(i + g), hs21(i + g + 19.3));
    vec2 r = g + o - f;
    float d = dot(r, r);
    if (d < f1){ f2 = f1; f1 = d; id = hs21(i + g + 7.7); } else if (d < f2) f2 = d;
  }
  return vec3(sqrt(f1), sqrt(f2) - sqrt(f1), id);
}
float bubbles(vec2 p, float scale, float seed){
  vec2 q = p * scale; vec2 i = floor(q), f = fract(q);
  float r = hs21(i + seed);
  vec2 c = vec2(hs21(i + seed + 3.1), hs21(i + seed + 7.7)) * 0.6 + 0.2;
  float rad = 0.07 + 0.17 * hs21(i + seed + 9.1);
  float d = length(f - c);
  float ring = smoothstep(rad, rad - 0.05, d) * 0.35 + (smoothstep(rad - 0.07, rad - 0.02, d) - smoothstep(rad - 0.02, rad + 0.02, d)) * 0.9;
  return ring * step(0.74, r);
}

void main(){
  #include <logdepthbuf_fragment>
  vec4 L = texture2D(uLakeTex, vUv);
  float depthM = L.r * uMaxDepth;
  float weak = L.g, shore = L.b;
  vec3 toCam = uCamPos - vWP;
  float dist = length(toCam);
  vec3 V = toCam / dist;
  vec2 p = vWP.xz;
  float light = uDay * (1. - 0.55 * uOvercast);

  // --- estágio de congelamento (mesma fórmula da física em JS) ---
  float local = uFreeze * 1.25 - 0.12 * weak - 0.2 * (1. - shore);
  float fn = fb3(p * 0.012 + uSeed) * 2. - 1.;
  vec3 vF = vor(p * 0.11 + uSeed);
  float plates = (vF.z - 0.5) * 0.15 * smoothstep(0.55, 0.25, local) * smoothstep(0.04, 0.14, local);
  float localV = local + fn * 0.1 + plates;
  float thick = max(0., localV - 0.15) * 0.9;
  float cover = smoothstep(0.1, 0.2, localV);
  float stress = smoothstep(0.55, 0.2, thick) * cover;

  float nearP = smoothstep(16., 1.5, length(p - uPlayer.xz)) * uStress;

  // --- normal da superfície ---
  vec3 Nw = waveNormal(p, dist);
  Nw = normalize(mix(vec3(0., 1., 0.), Nw, 0.55));
  vec2 ip = p * 0.55;
  float e = 0.06;
  float h0 = fb3(ip);
  vec2 g = vec2(fb3(ip + vec2(e, 0.)) - h0, fb3(ip + vec2(0., e)) - h0) / e;
  float sc = vn2(vec2(p.x * 1.6, p.y * 0.22)) - 0.5;
  g += vec2(sc * 0.4, 0.);
  float nFade = 1. / (1. + dist / 50.);
  vec3 Ni = normalize(vec3(-g.x * 0.035 * nFade, 1., -g.y * 0.035 * nFade));

  // --- rachaduras ramificadas (3 escalas) + fratura profunda ---
  vec2 wp2 = p + 2.2 * vec2(vn2(p * 0.09), vn2(p * 0.09 + 5.));
  vec3 c1 = vor(wp2 * 0.065 + uSeed * 0.3);
  vec3 c2 = vor(wp2 * 0.27 + 11.);
  vec3 c3 = vor(wp2 * 1.15 + 23.);
  float px = dist * 0.0013;
  float l1 = 1. - smoothstep(0., (0.006 + px) * 0.065 * 14. + 0.01, c1.y);
  float l2 = 1. - smoothstep(0., (0.004 + px) * 0.27 * 3. + 0.008, c2.y);
  float l3 = 1. - smoothstep(0., (0.003 + px) * 1.15 * 2. + 0.01, c3.y);
  float crackAmt = (0.35 + stress * 0.9 + nearP * 0.8);
  float white = l1 * crackAmt + l2 * (stress * 1.1 + nearP * 1.2 + 0.12) + l3 * (stress * stress * 1.4 + nearP * 1.6);
  // fraturas radiais sob o jogador em gelo frágil
  vec2 dp = p - uPlayer.xz;
  float ang = atan(dp.y, dp.x);
  float spokes = pow(abs(sin(ang * 6.5 + vn2(p * 0.4) * 4.)), 24.) * smoothstep(9., 0.5, length(dp)) * nearP;
  white += spokes * 1.5;
  float halo = (1. - smoothstep(0., 0.2, c1.y)) * 0.12 * (0.4 + stress);
  float deepDark = (1. - smoothstep(0., 0.05 + px * 2., c1.y)) * (0.3 + 0.7 * smoothstep(0.7, 0.2, stress));

  // --- bolhas congeladas em duas profundidades (paralaxe) ---
  vec2 par = (V.xz / max(V.y, 0.2));
  float bub = bubbles(p + par * 0.18, 1.7, 3.) * 0.8 + bubbles(p + par * 0.55 + 4., 0.7, 9.) * 0.6 + bubbles(p + par * 0.3, 4.2, 15.) * 0.35;
  float milk = smoothstep(0.58, 0.8, fb3(p * vec2(0.06, 0.32) + 3.)) * 0.35 + smoothstep(0.62, 0.85, fb3(p * 0.4 + 9.)) * 0.18;

  // --- água / fundo visível ---
  vec3 bedCol = mix(vec3(0.1, 0.11, 0.12), vec3(0.025, 0.04, 0.055), smoothstep(0.2, 6., depthM)) * (0.6 + 0.8 * vn2(p * 0.5));
  float absorb = exp(-depthM * 0.5);
  vec3 waterBody = mix(vec3(0.002, 0.026, 0.05) * (0.3 + 0.7 * light) + 0.0008, bedCol * (0.2 + 0.8 * light) * vec3(0.42, 0.7, 0.82), absorb);
  vec3 rW = reflect(-V, Nw); rW.y = abs(rW.y) + 0.002;
  float Fw = 0.02 + 0.98 * pow(1. - max(dot(V, Nw), 0.), 5.);
  vec3 waterCol = mix(waterBody, skyReflect(normalize(rW)), Fw);
  waterCol += uSunColor * pow(max(dot(normalize(rW), uSunDir), 0.), 600.) * 8. * uDay * (1. - uOvercast);

  // --- gelo: transmissão + espalhamento + reflexo ---
  float tsh = terrainShadow(vWP + vec3(0., 1., 0.), uKeyDir);
  vec3 amb = mix(uHorizonColor, uZenithColor, 0.5) * 0.55 + vec3(0.01, 0.015, 0.025) + vec3(0.02, 0.035, 0.07) * uNight;
  vec3 dir = uSunColor * max(dot(Ni, uKeyDir), 0.) * 0.6 * light * tsh;
  vec3 iceTint = mix(vec3(0.62, 0.82, 0.92), vec3(0.1, 0.4, 0.58), smoothstep(0.1, 0.95, thick + 0.25 * fn + 0.1));
  vec3 trans = waterBody * exp(-thick * 1.6) * vec3(0.75, 0.92, 1.0);
  float scat = 1. - exp(-thick * 2.4);
  vec3 iceBody = iceTint * (amb + dir);
  vec3 iceCol = mix(trans, iceBody, scat * 0.78);
  iceCol = mix(iceCol, iceBody * 1.25, clamp(milk + bub * 0.55, 0., 1.) * 0.55 * smoothstep(0.1, 0.4, thick));
  iceCol *= 1. - 0.7 * deepDark * smoothstep(0.1, 0.4, thick);
  iceCol += vec3(0.7, 0.85, 0.95) * (amb + dir) * (halo + clamp(white, 0., 1.) * 0.85);
  vec3 rI = reflect(-V, Ni); rI.y = abs(rI.y) + 0.004;
  float Fi = (0.03 + 0.97 * pow(1. - max(dot(V, Ni), 0.), 5.)) * (1. - clamp(white, 0., 1.) * 0.8) * (1. - 0.4 * milk);
  iceCol += skyReflect(normalize(rI)) * Fi * 0.9;
  iceCol += uSunColor * pow(max(dot(normalize(rI), uKeyDir), 0.), 160.) * 2.2 * light * tsh * (1. - clamp(white, 0., 1.));

  vec3 col = mix(waterCol, iceCol, cover);

  // --- neve acumulada sobre o gelo (vento + bordas) ---
  vec2 wuv = vec2(dot(p, uWindDir), dot(p, vec2(-uWindDir.y, uWindDir.x)));
  float drift = fb3(wuv * vec2(0.03, 0.2) + uSeed);
  float snowMask = uSnow * smoothstep(0.2, 0.7, 0.55 * drift + 0.3 * fb3(p * 0.02) + (shore - 0.4) * 0.3 + 0.2) * cover;
  snowMask = clamp(snowMask * 1.15, 0., 1.);
  float ripple = fb3(wuv * vec2(0.5, 3.));
  vec3 Ns = normalize(vec3((ripple - 0.5) * 0.25, 1., (fb3(wuv * vec2(0.5, 3.) + 5.) - 0.5) * 0.25));
  vec3 snowCol = vec3(0.9, 0.94, 0.99) * (amb * 0.95 + uSunColor * max(dot(Ns, uKeyDir), 0.) * 0.62 * light * tsh);
  // pegadas sobre a neve do lago
  vec2 fuv = (p - uFootRect.xy) / uFootRect.z;
  float fAmt = texture2D(uFoot, fuv).r * smoothstep(19., 13., length(p - uCamPos.xz)) * smoothstep(0.1, 0.5, snowMask);
  snowCol *= 1. - 0.3 * smoothstep(0., 0.4, fAmt);
  float spk = pow(max(dot(normalize(Ns + (hs33(vec3(floor(p * 55.), 4.)) - 0.5) * 1.6), normalize(V + uKeyDir)), 0.), 220.) * step(0.55, hs21(floor(p * 55.))) * smoothstep(60., 8., dist);
  snowCol += uSunColor * spk * 1.6 * light * tsh;
  col = mix(col, snowCol, smoothstep(0.08, 0.55, snowMask));

  // Margem úmida irregular: prolonga o material para a faixa de splash/slush sem mexer no relevo.
  float wetEdge = L.a * (1. - smoothstep(0.02, 0.38, depthM));
  float bankBreak = fb3(p * 0.18 + uSeed * 0.7);
  vec3 wetCol = mix(vec3(0.012, 0.019, 0.023), vec3(0.06, 0.078, 0.084), bankBreak) * (0.24 + 0.76 * light);
  col = mix(col, wetCol, wetEdge * (0.66 + 0.24 * bankBreak));
  float edge = max(smoothstep(0.03, 0.55, depthM), wetEdge * (0.55 + 0.25 * bankBreak)) * smoothstep(0.0, 0.3, L.a);
  col = applyAtmos(col, vWP);
  gl_FragColor = vec4(col, edge);
}
`;

export class LakeSystem {
  group = new THREE.Group();
  lakes: LakeRuntime[] = [];
  playerStress = 0;
  private byId = new Map<string, LakeRuntime>();

  constructor(foot: TerrainUniforms) {
    this.group.name = "lakes";
    for (const def of LAKES) {
      const rt = new LakeRuntime(def);
      this.lakes.push(rt);
      this.byId.set(def.id, rt);
      rt.mat = new THREE.ShaderMaterial({
        vertexShader: VERT,
        fragmentShader: FRAG,
        transparent: true,
        depthWrite: true,
        uniforms: {
          ...U,
          uLakeTex: { value: rt.tex },
          uRect: { value: new THREE.Vector3(def.x - def.half, def.z - def.half, def.half * 2) },
          uFreeze: { value: rt.freeze },
          uSnow: { value: rt.snow },
          uMaxDepth: { value: rt.maxDepth },
          uPlayer: { value: new THREE.Vector3() },
          uStress: { value: 0 },
          uSeed: { value: def.seed },
          uFoot: foot.uFoot,
          uFootRect: foot.uFootRect,
        },
      });
      rt.mesh = new THREE.Mesh(this.buildGeometry(def), rt.mat);
      rt.mesh.position.y = def.level;
      rt.mesh.renderOrder = 2;
      this.group.add(rt.mesh);
    }
  }

  get(id: string) { return this.byId.get(id); }

  private buildGeometry(l: Lake): THREE.BufferGeometry {
    const SEG = 160, RINGS = 34;
    const pos: number[] = [], idx: number[] = [];
    for (let s = 0; s <= SEG; s++) {
      const a = (s / SEG) * Math.PI * 2;
      // direção no espaço do lago -> mundo
      const lx = Math.cos(a) * l.ax, lz = Math.sin(a) * l.ay;
      const dx = lx * l.cr - lz * l.sr, dz = lx * l.sr + lz * l.cr;
      const len = Math.hypot(dx, dz);
      const ux = dx / len, uz = dz / len;
      const d1 = lakeD(l, l.x + ux, l.z + uz); // distância normalizada a 1 m
      const rEdge = (1.15 / Math.max(d1, 1e-6));
      for (let r = 0; r <= RINGS; r++) {
        const f = Math.pow(r / RINGS, 0.92);
        pos.push(ux * rEdge * f + l.x, 0, uz * rEdge * f + l.z);
      }
    }
    for (let s = 0; s < SEG; s++) for (let r = 0; r < RINGS; r++) {
      const a = s * (RINGS + 1) + r, b = (s + 1) * (RINGS + 1) + r;
      idx.push(a, a + 1, b, b, a + 1, b + 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    // geometry em coords de mundo em XZ; y vem de mesh.position
    g.computeBoundingSphere();
    return g;
  }

  /** consulta de física: o ponto está sobre um lago? qual a espessura? */
  query(x: number, z: number): LakeHit | null {
    const arr = lakesNear(x, z);
    if (!arr) return null;
    for (const l of arr) {
      const d = lakeD(l, x, z);
      if (d < 1.0) {
        const rt = this.byId.get(l.id)!;
        const thickness = rt.thicknessAt(x, z);
        return { lake: rt, d, thickness, safe: thickness >= SAFE_THICKNESS, level: l.level };
      }
    }
    return null;
  }

  update(dt: number, tempC: number, snowfall: number, wind01: number, player: THREE.Vector3, auto: boolean, manual: number) {
    for (const rt of this.lakes) {
      if (auto) {
        const rate = tempC < -1.5 ? ((-1.5 - tempC) / 20 / 300) * rt.def.rate : -((tempC + 1.5) / 10) / 420;
        rt.freeze = clamp(rt.freeze + rate * dt, 0, autoFreezeLimit(rt.def));
      } else {
        rt.freeze += (manual - rt.freeze) * Math.min(1, dt * 0.8);
      }
      if (rt.freeze > 0.5) {
        rt.snow += snowfall * dt * 0.004 * (rt.freeze > 0.7 ? 1 : 0.4);
        rt.snow -= wind01 * wind01 * dt * 0.0005;
        if (tempC > -3) rt.snow -= (tempC + 3) * 0.0008 * dt;
      } else rt.snow -= dt * 0.01;
      rt.snow = clamp(rt.snow, 0, 1);
      const u = rt.mat.uniforms;
      u.uFreeze.value = rt.freeze;
      u.uSnow.value = rt.snow;
      u.uPlayer.value.copy(player);
      u.uStress.value = this.playerStress;
    }
  }
}
