// PARTÍCULAS — neve em 3 camadas de profundidade + 2 camadas de neve soprada pelo vento (spindrift
// rasante e plumas em rajadas) que seguem o relevo real via mapa de altura local, com turbulência
// em vórtices, alongamento fiel em espaço de tela, cristais cintilantes ao sol, puffs de passos e respiração.
import * as THREE from "three";
import { U } from "../render/atmosphere";
import { sampleHeight } from "../world/heightfield";
import type { WeatherState } from "./weather";

const LHM_RES = 24;
const LHM_SIZE = 96;
const FLAKE_LAYER_SHARE = [1.05, 1.05, 1.15] as const;

const VERT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec4 aSeed; attribute vec2 aRnd;
uniform vec3 uCam; uniform vec3 uWindOff; uniform vec3 uWindVel; uniform float uFallAcc; uniform float uFall;
uniform float uBox; uniform float uSize; uniform float uDensity; uniform float uPx; uniform float uTime;
uniform float uDrift; uniform float uMist; uniform float uSpores; uniform float uDriftHeight;
uniform float uShelterOn; uniform float uShelterIn; uniform mat4 uShelterM0; uniform mat4 uShelterM1;
uniform vec4 uGround; uniform vec2 uGrad;
uniform sampler2D uLocalHm; uniform vec4 uLocalHmRect; // x0, z0, size, active
varying float vA; varying vec2 vDir; varying float vStretch; varying float vGlint;

float sampleGroundY(vec2 xz){
  float gyPlane = uGround.z + uGrad.x * (xz.x - uGround.x) + uGrad.y * (xz.y - uGround.y);
  if (uLocalHmRect.w < 0.5) return gyPlane;
  vec2 huv = (xz - uLocalHmRect.xy) / uLocalHmRect.z;
  float inBox = step(0.02, huv.x) * step(huv.x, 0.98) * step(0.02, huv.y) * step(huv.y, 0.98);
  float gyTex = texture2D(uLocalHm, clamp(huv, 0.01, 0.99)).r;
  return mix(gyPlane, gyTex, inBox);
}

void main(){
  float j = 0.55 + 0.9 * aRnd.x;
  vec3 base = aSeed.xyz * uBox;
  float ph = aSeed.w * 62.8318;
  float windSpd = length(uWindVel.xz);
  float swirlAmp = 0.25 + min(windSpd * 0.06, 1.4);
  vec3 swirl = vec3(
    sin(uTime * 1.4 + ph + aSeed.y * 19.0) + 0.5 * cos(uTime * 2.7 + ph * 1.7),
    sin(uTime * 1.8 + ph * 1.3 + aSeed.x * 23.0) * 0.45,
    cos(uTime * 1.2 + ph + aSeed.z * 17.0) + 0.5 * sin(uTime * 2.4 + ph * 1.9)
  );

  vec3 q;
  vec3 vel;
  if (uSpores > 0.5) {
    float slowMul = 0.14 + 0.14 * aRnd.x;
    vec3 floatWave = vec3(
      sin(uTime * 0.68 + ph + aSeed.z * 13.0) * 0.85,
      sin(uTime * 0.52 + ph * 1.7 + aSeed.x * 11.0) * 0.65,
      cos(uTime * 0.61 + ph * 1.2 + aSeed.y * 17.0) * 0.85
    );
    q = base + uWindOff * slowMul + floatWave + swirl * 0.42 - vec3(0.0, uFallAcc * 0.14 * j, 0.0);
    vel = uWindVel * slowMul + floatWave * 0.4;
  } else if (uDrift > 0.5){
    float spdMul = 0.72 + 0.58 * aRnd.x;
    q = base + uWindOff * spdMul + swirl * swirlAmp * 0.45;
    vel = uWindVel * spdMul + vec3(swirl.x * 0.8, abs(swirl.y) * 0.5, swirl.z * 0.8);
  } else {
    float windMul = 0.48 + 0.42 * aRnd.x;
    q = base + uWindOff * windMul + vec3(0., -uFallAcc * j, 0.) + swirl * swirlAmp * 0.38;
    vel = vec3(uWindVel.x * windMul, -uFall * j, uWindVel.z * windMul) + swirl * 0.35;
  }

  vec3 rel = mod(q - uCam + vec3(uBox * 0.5), vec3(uBox)) - vec3(uBox * 0.5);
  vec3 wp = uCam + rel;

  if (uDrift > 0.5){
    float gy = sampleGroundY(wp.xz);
    float gustLift = max(0.0, sin(uTime * 0.9 + wp.x * 0.08 + wp.z * 0.07 + aSeed.w * 12.0));
    float h = pow(aSeed.w, 1.9) * uDriftHeight * (0.65 + 0.75 * gustLift);
    wp.y = gy + 0.04 + h + swirl.y * 0.14;
    rel.y = wp.y - uCam.y;
  }

  vec4 mv = viewMatrix * vec4(wp, 1.0);
  float dist = max(-mv.z, 0.01);
  float vis = step(aRnd.y, uDensity);
  float edge = max(max(abs(rel.x), abs(rel.z)), uDrift > 0.5 ? abs(rel.y) * 0.45 : abs(rel.y)) / (uBox * 0.5);
  float camNear = uMist > 0.5 ? mix(2.2, 6.2, uShelterIn) : (uSpores > 0.5 ? 0.25 : 0.35);
  float camFull = uMist > 0.5 ? mix(8.5, 13.0, uShelterIn) : (uSpores > 0.5 ? 0.95 : 1.6);
  float camFade = smoothstep(camNear, camFull, dist) * smoothstep(uBox * 0.52, uBox * 0.28, dist);
  vA = vis * (1. - smoothstep(0.62, 1.0, edge)) * camFade;
  if (uShelterOn > 0.5) {
    vec3 s0 = (uShelterM0 * vec4(wp, 1.0)).xyz;
    vec3 s1 = (uShelterM1 * vec4(wp, 1.0)).xyz;
    bool inF = s0.x > -0.30 && s0.x < 7.6 && s0.y > 0.75 && s0.y < 2.88 && abs(s0.z) < 0.98;
    bool inR = s1.x > -7.6 && s1.x < -0.38 && s1.y > 0.75 && s1.y < 2.88 && abs(s1.z) < 0.95;
    if (inF || inR) vA *= uSpores > 0.5 ? 0.45 : 0.0;
  }

  float size = uSize * (uMist > 0.5 ? (0.72 + 0.88 * aRnd.x) : uSpores > 0.5 ? (0.45 + 0.85 * aRnd.x) : (0.5 + 0.95 * aRnd.x * aRnd.x));

  // Velocidade em pixels de tela sem risco de inversão atrás da câmera
  vec3 vView = (viewMatrix * vec4(vel, 0.0)).xyz;
  float pz = max(-mv.z, 0.2);
  vec2 scrVel = (vView.xy * pz + mv.xy * vView.z) * (projectionMatrix[1][1] / (pz * pz));
  float sl = length(scrVel) * 28.0;
  vDir = (uMist > 0.5 || uSpores > 0.5) ? vec2(1., 0.) : (sl > 0.001 ? normalize(scrVel) : vec2(0., -1.));
  float maxStretch = uMist > 0.5 ? 0.65 : uSpores > 0.5 ? 0.45 : (uDrift > 0.5 ? 7.5 : 4.2);
  vStretch = (uMist > 0.5 || uSpores > 0.5) ? (1.0 + clamp(sl * 0.16, 0.0, maxStretch)) : (1. + clamp(sl * (uDrift > 0.5 ? 1.35 : 0.65), 0., maxStretch));

  // Cintilação de esporos atmosféricos e cristais de gelo em suspensão
  vGlint = uMist > 0.5 ? 1.0 : uSpores > 0.5 ? (0.55 + 0.85 * pow(max(0.0, sin(uTime * 2.6 + aSeed.w * 117.0)), 4.0)) : (0.72 + 0.24 * pow(max(0.0, sin(uTime * 4.5 + aSeed.w * 91.0)), 6.0));

  float maxPt = uMist > 0.5 ? 360.0 : 56.0;
  gl_PointSize = clamp(size * uPx / dist * vStretch, 0.0, maxPt) * step(0.001, vA);
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}
`;

const FRAG = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform vec3 uColor; uniform vec3 uFogColor; uniform float uDay; uniform float uAlpha; uniform float uMistFrag;
varying float vA; varying vec2 vDir; varying float vStretch; varying float vGlint;
void main(){
  #include <logdepthbuf_fragment>
  vec2 uv = gl_PointCoord * 2. - 1.;
  uv.y = -uv.y;
  vec2 perp = vec2(-vDir.y, vDir.x);
  // Espaço normalizado do floco/rastro/neblina: bancos de neblina usam queda gaussiana ultra suave
  vec2 q = vec2(dot(uv, vDir), dot(uv, perp) * (uMistFrag > 0.5 ? 1.45 : vStretch));
  float d = length(q);
  if (d > 1.0) discard;
  float a;
  if (uMistFrag > 0.5) {
    float g = exp(-d * d * 3.4) * smoothstep(1.0, 0.08, d);
    a = g * vA * uAlpha;
  } else {
    float soft = smoothstep(1.0, 0.14, d);
    float core = smoothstep(0.65, 0.0, d);
    a = soft * (0.45 + 0.55 * core) * vA * uAlpha;
    if (a < 0.008) discard;
    vec3 snowLight = mix(uColor, uFogColor, 0.22) * (0.72 + 0.12 * uDay);
    gl_FragColor = vec4(snowLight * (0.88 + 0.12 * core) * vGlint, a);
    return;
  }
  if (a < 0.004) discard;
  gl_FragColor = vec4(mix(uColor, uFogColor, 0.45) * (0.72 + 0.12 * uDay), a);
}
`;

interface Layer {
  pts: THREE.Points;
  mat: THREE.ShaderMaterial;
  count: number;
  fallAcc: number;
  box: number;
  kind: "flake" | "driftLow" | "driftMid" | "mist" | "spores";
}

const PUFF_V = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec3 aInfo; // age01, size, alpha
uniform float uPx;
varying float vA;
void main(){
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vA = aInfo.z * (1. - aInfo.x) * smoothstep(0., 0.08, aInfo.x);
  gl_PointSize = clamp(aInfo.y * (0.5 + aInfo.x * 1.6) * uPx / max(-mv.z, 0.05), 0., 160.);
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}
`;
const PUFF_F = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform vec3 uColor;
varying float vA;
void main(){
  #include <logdepthbuf_fragment>
  vec2 uv = gl_PointCoord * 2. - 1.;
  float d = length(uv);
  if (d > 1.0) discard;
  float soft = smoothstep(1.0, 0.0, d);
  float a = soft * soft * (0.72 + 0.28 * smoothstep(0.65, 0.0, d)) * vA * 0.82;
  if (a < 0.005) discard;
  gl_FragColor = vec4(uColor, a);
}
`;

export class Particles {
  group = new THREE.Group();
  private layers: Layer[] = [];
  private lightCol = new THREE.Color();
  private puffPos: Float32Array; private puffInfo: Float32Array;
  private puffVel: Float32Array; private puffLife: Float32Array; private puffAge: Float32Array;
  private puffGeo: THREE.BufferGeometry; private puffMat: THREE.ShaderMaterial;
  private puffN = 320; private puffHead = 0;
  private breathT = 0.25;

  private lhmData = new Uint16Array(LHM_RES * LHM_RES);
  private lhmTex: THREE.DataTexture;
  private lhmRect = new THREE.Vector4(0, 0, LHM_SIZE, 0);
  private lhmCx = 1e9; private lhmCz = 1e9;

  constructor() {
    this.group.name = "particles";
    this.lhmTex = new THREE.DataTexture(this.lhmData, LHM_RES, LHM_RES, THREE.RedFormat, THREE.HalfFloatType);
    this.lhmTex.minFilter = THREE.LinearFilter;
    this.lhmTex.magFilter = THREE.LinearFilter;
    this.lhmTex.wrapS = this.lhmTex.wrapT = THREE.ClampToEdgeWrapping;
    this.lhmTex.generateMipmaps = false;

    const mk = (count: number, box: number, size: number, kind: Layer["kind"], driftHeight = 1.2) => {
      const seed = new Float32Array(count * 4), rnd = new Float32Array(count * 2);
      for (let i = 0; i < count; i++) {
        seed[i * 4] = Math.random(); seed[i * 4 + 1] = Math.random(); seed[i * 4 + 2] = Math.random(); seed[i * 4 + 3] = Math.random();
        rnd[i * 2] = Math.random(); rnd[i * 2 + 1] = Math.random();
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
      g.setAttribute("aSeed", new THREE.BufferAttribute(seed, 4));
      g.setAttribute("aRnd", new THREE.BufferAttribute(rnd, 2));
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e9);
      const isDrift = kind === "driftLow" || kind === "driftMid";
      const isMist = kind === "mist";
      const isSpores = kind === "spores";
      const mat = new THREE.ShaderMaterial({
        vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false,
        uniforms: {
          uCam: { value: new THREE.Vector3() }, uWindOff: { value: new THREE.Vector3() }, uWindVel: { value: new THREE.Vector3() },
          uFallAcc: { value: 0 }, uFall: { value: 1 }, uBox: { value: box }, uSize: { value: size }, uDensity: { value: 0 },
          uPx: { value: 800 }, uTime: U.uTime, uDrift: { value: isDrift ? 1 : 0 }, uMist: { value: isMist ? 1 : 0 }, uMistFrag: { value: isMist ? 1 : 0 }, uSpores: { value: isSpores ? 1 : 0 }, uDriftHeight: { value: driftHeight },
          uShelterOn: { value: 0 }, uShelterIn: { value: 0 },
          uShelterM0: { value: new THREE.Matrix4() }, uShelterM1: { value: new THREE.Matrix4() },
          uGround: { value: new THREE.Vector4() }, uGrad: { value: new THREE.Vector2() },
          uLocalHm: { value: this.lhmTex }, uLocalHmRect: { value: this.lhmRect },
          uColor: { value: new THREE.Color(1, 1, 1) }, uFogColor: U.uFogColor, uDay: U.uDay,
          uAlpha: { value: isMist ? 0.14 : isSpores ? 0.50 : isDrift ? 0.42 : 0.68 },
        },
      });
      const pts = new THREE.Points(g, mat);
      pts.frustumCulled = false;
      pts.renderOrder = isMist ? 4 : 5;
      this.group.add(pts);
      this.layers.push({ pts, mat, count, fallAcc: 0, box, kind });
    };
    mk(5200, 18, 0.052, "flake");
    mk(9200, 58, 0.088, "flake");
    mk(11000, 175, 0.145, "flake");
    mk(6800, 38, 0.082, "driftLow", 1.8);
    mk(4800, 76, 0.125, "driftMid", 5.0);
    mk(340, 56, 5.2, "mist", 3.6);
    mk(2200, 14, 0.044, "spores", 2.4);

    this.puffPos = new Float32Array(this.puffN * 3);
    this.puffInfo = new Float32Array(this.puffN * 3);
    this.puffVel = new Float32Array(this.puffN * 3);
    this.puffLife = new Float32Array(this.puffN).fill(1);
    this.puffAge = new Float32Array(this.puffN).fill(1);
    this.puffGeo = new THREE.BufferGeometry();
    this.puffGeo.setAttribute("position", new THREE.BufferAttribute(this.puffPos, 3));
    this.puffGeo.setAttribute("aInfo", new THREE.BufferAttribute(this.puffInfo, 3));
    this.puffGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e9);
    this.puffMat = new THREE.ShaderMaterial({
      vertexShader: PUFF_V, fragmentShader: PUFF_F, transparent: true, depthWrite: false,
      uniforms: { uPx: { value: 800 }, uColor: { value: new THREE.Color(1, 1, 1) } },
    });
    const pp = new THREE.Points(this.puffGeo, this.puffMat);
    pp.frustumCulled = false; pp.renderOrder = 6;
    this.group.add(pp);
  }

  private updateLocalHeightMap(cx: number, cz: number) {
    if (Math.hypot(cx - this.lhmCx, cz - this.lhmCz) < 3.5) return;
    this.lhmCx = cx; this.lhmCz = cz;
    const x0 = cx - LHM_SIZE * 0.5, z0 = cz - LHM_SIZE * 0.5;
    const cell = LHM_SIZE / LHM_RES;
    for (let j = 0; j < LHM_RES; j++) {
      const z = z0 + (j + 0.5) * cell;
      for (let i = 0; i < LHM_RES; i++) {
        const x = x0 + (i + 0.5) * cell;
        this.lhmData[j * LHM_RES + i] = THREE.DataUtils.toHalfFloat(sampleHeight(x, z, 3));
      }
    }
    this.lhmTex.needsUpdate = true;
    this.lhmRect.set(x0, z0, LHM_SIZE, 1);
  }

  /** nuvem de neve/poeira. speed em m/s, size em m. */
  emitPuff(x: number, y: number, z: number, count: number, speed: number, up: number, size: number, alpha = 0.6, life = 1.2, wind?: THREE.Vector3) {
    for (let k = 0; k < count; k++) {
      const i = this.puffHead; this.puffHead = (this.puffHead + 1) % this.puffN;
      const a = Math.random() * Math.PI * 2, s = speed * (0.3 + Math.random() * 0.7);
      this.puffPos[i * 3] = x + (Math.random() - 0.5) * 0.25; this.puffPos[i * 3 + 1] = y; this.puffPos[i * 3 + 2] = z + (Math.random() - 0.5) * 0.25;
      this.puffVel[i * 3] = Math.cos(a) * s + (wind ? wind.x * 0.3 : 0);
      this.puffVel[i * 3 + 1] = up * (0.4 + Math.random() * 0.8);
      this.puffVel[i * 3 + 2] = Math.sin(a) * s + (wind ? wind.z * 0.3 : 0);
      this.puffAge[i] = 0; this.puffLife[i] = life * (0.7 + Math.random() * 0.6);
      this.puffInfo[i * 3 + 1] = size * (0.6 + Math.random() * 0.8);
      this.puffInfo[i * 3 + 2] = alpha;
    }
  }

  update(
    dt: number,
    cam: THREE.Camera,
    w: WeatherState,
    windOffset: THREE.Vector3,
    ground: { x: number; z: number; y: number },
    densityMul: number,
    viewportH: number,
    fovDeg: number,
    lightColor: THREE.Vector3,
    temp: number,
    viewDir: THREE.Vector3,
    eye: THREE.Vector3,
    fromMouth = false,
    breathRate = 1,
    emitterVel?: THREE.Vector3,
    shelter?: { on: boolean; inside: number; m0: THREE.Matrix4; m1: THREE.Matrix4 },
  ) {
    this.updateLocalHeightMap(cam.position.x, cam.position.z);
    const px = (viewportH * 0.5) / Math.tan((fovDeg * Math.PI) / 360);
    this.lightCol.setRGB(lightColor.x, lightColor.y, lightColor.z);
    // Sem precipitação não há flocos artificiais; vento continua visível no spindrift.
    // No extremo, uma frente lenta modula densidade e arraste sem criar geometria nova.
    const polarDensity = 1 + w.extreme * (0.3 * w.squall - 0.18);
    const intensity = w.snow * (1.0 + 0.35 * w.storm) * polarDensity;
    const fall = 0.95 + 1.75 * w.snow + w.storm * 1.65;
    const baseDrift = Math.max(0.36 * Math.min(1, w.windSpeed / 5.0), (w.windSpeed / 16) * 1.45 + w.storm * 0.72);
    const driftAmt = Math.max(0, Math.min(1.2, baseDrift * polarDensity)) * (w.temp < -1.5 ? 1 : 0.25) * (0.48 + 0.52 * w.snowCover);
    this.layers.forEach((L, idx) => {
      const u = L.mat.uniforms;
      // O preset limita os vértices enviados, enquanto uDensity mantém a mesma
      // densidade visual probabilística do clima (sem contar a qualidade duas vezes).
      const densityFloor = L.kind === "spores" ? 0.45 : L.kind === "mist" ? 0.4 : 0;
      const vertexRatio = Math.min(1, Math.max(densityFloor, densityMul));
      const drawCount = Math.ceil(L.count * vertexRatio);
      L.pts.geometry.setDrawRange(0, drawCount);
      L.pts.visible = drawCount > 0;
      u.uCam.value.copy(cam.position);
      const wo = u.uWindOff.value as THREE.Vector3; wo.copy(windOffset);
      (u.uWindVel.value as THREE.Vector3).copy(w.windVec);
      u.uPx.value = px;
      u.uShelterOn.value = shelter?.on ? 1 : 0;
      u.uShelterIn.value = shelter?.inside ?? 0;
      if (shelter?.on) {
        (u.uShelterM0.value as THREE.Matrix4).copy(shelter.m0);
        (u.uShelterM1.value as THREE.Matrix4).copy(shelter.m1);
      }
      (u.uColor.value as THREE.Color).copy(this.lightCol);
      if (L.kind === "flake") {
        L.fallAcc += fall * dt;
        u.uFallAcc.value = L.fallAcc; u.uFall.value = fall;
        u.uDensity.value = Math.min(1, intensity * FLAKE_LAYER_SHARE[idx] * 1.45);
        u.uAlpha.value = Math.min(0.68, 0.5 + 0.14 * w.storm);
        // Garante brilho lunar/auroral mínimo nos flocos de nevasca noturna
        (u.uColor.value as THREE.Color).setRGB(
          Math.max(0.28, this.lightCol.r),
          Math.max(0.36, this.lightCol.g),
          Math.max(0.50, this.lightCol.b),
        );
      } else if (L.kind === "spores") {
        const ambient = Math.min(1, w.snow * 1.5 + w.storm * 0.35 + w.extreme * 0.25);
        u.uFallAcc.value = (this.layers[0]?.fallAcc ?? 0);
        u.uDensity.value = 0.12 + 0.88 * ambient;
        u.uAlpha.value = 0.16 + 0.34 * ambient;
        (u.uColor.value as THREE.Color).setRGB(
          Math.max(0.44, this.lightCol.r),
          Math.max(0.58, this.lightCol.g),
          Math.max(0.80, this.lightCol.b),
        );
      } else if (L.kind === "driftLow") {
        u.uGround.value.set(ground.x, ground.z, ground.y, 0);
        u.uGrad.value.copy(w.groundGrad);
        u.uDensity.value = Math.min(1, driftAmt * 1.55);
        u.uAlpha.value = Math.min(0.66, 0.42 + 0.22 * driftAmt);
        (u.uColor.value as THREE.Color).setRGB(Math.max(0.26, this.lightCol.r), Math.max(0.34, this.lightCol.g), Math.max(0.48, this.lightCol.b));
      } else if (L.kind === "mist") {
        const snowFog = U.uSnowFog.value;
        u.uGround.value.set(ground.x, ground.z, ground.y, 0);
        u.uGrad.value.copy(w.groundGrad);
        u.uDensity.value = Math.min(0.86, snowFog * (0.82 + 0.18 * w.squall * w.extreme));
        u.uAlpha.value = Math.min(0.14, 0.008 + snowFog * 0.105 + w.storm * 0.018);
      } else {
        u.uGround.value.set(ground.x, ground.z, ground.y, 0);
        u.uGrad.value.copy(w.groundGrad);
        u.uDensity.value = Math.min(1, Math.max(0.14, driftAmt) * 1.35);
        u.uAlpha.value = Math.min(0.64, 0.32 + 0.28 * driftAmt);
        (u.uColor.value as THREE.Color).setRGB(Math.max(0.24, this.lightCol.r), Math.max(0.32, this.lightCol.g), Math.max(0.46, this.lightCol.b));
      }
      L.pts.visible = drawCount > 0 && u.uDensity.value > 0.001 && u.uAlpha.value > 0.001;
    });
    // puffs (passos, poeira, respiração)
    const puffDrag = Math.exp(-dt * 1.8);
    for (let i = 0; i < this.puffN; i++) {
      if (this.puffAge[i] >= 1) { this.puffInfo[i * 3] = 1; continue; }
      this.puffAge[i] += dt / this.puffLife[i];
      this.puffInfo[i * 3] = this.puffAge[i];
      this.puffVel[i * 3] *= puffDrag; this.puffVel[i * 3 + 2] *= puffDrag;
      this.puffVel[i * 3] += w.windVec.x * 0.42 * dt; this.puffVel[i * 3 + 2] += w.windVec.z * 0.42 * dt;
      // Vapor quente sobe suavemente; puffs pesados perto do chão caem com gravidade
      const buoy = this.puffVel[i * 3 + 1] > 0.12 ? 0.14 : -0.18;
      this.puffVel[i * 3 + 1] = this.puffVel[i * 3 + 1] * puffDrag + dt * buoy;
      this.puffPos[i * 3] += this.puffVel[i * 3] * dt;
      this.puffPos[i * 3 + 1] += this.puffVel[i * 3 + 1] * dt;
      this.puffPos[i * 3 + 2] += this.puffVel[i * 3 + 2] * dt;
    }
    // respiração quente condensada saindo da boca no frio (T < 6°C), bem nítida dia e noite
    this.breathT -= dt * breathRate;
    if (this.breathT <= 0 && temp < 6) {
      this.breathT = 0.82 + Math.random() * 0.35;
      const k = Math.min(1, Math.max(0.35, (6 - temp) / 22));
      const count = fromMouth ? 14 : 7;
      const ox = fromMouth ? eye.x + viewDir.x * 0.045 : eye.x + viewDir.x * 0.34;
      const oy = fromMouth ? eye.y + viewDir.y * 0.035 : eye.y - 0.12;
      const oz = fromMouth ? eye.z + viewDir.z * 0.045 : eye.z + viewDir.z * 0.34;
      const puffSize = fromMouth ? 0.19 + 0.19 * k : 0.24 + 0.20 * k;
      const puffAlpha = (fromMouth ? 0.78 : 0.48) * Math.max(0.75, k);
      this.emitPuff(ox, oy, oz, count, fromMouth ? 0.14 : 0.16, fromMouth ? 0.34 : 0.20, puffSize, puffAlpha, fromMouth ? 2.45 : 1.75, w.windVec);
      for (let q = 0; q < count; q++) {
        const i = (this.puffHead - 1 - q + this.puffN) % this.puffN;
        if (fromMouth) {
          this.puffPos[i * 3] = ox + viewDir.x * (q * 0.032) + (Math.random() - 0.5) * 0.035;
          this.puffPos[i * 3 + 1] = oy + (Math.random() - 0.5) * 0.025 + q * 0.008;
          this.puffPos[i * 3 + 2] = oz + viewDir.z * (q * 0.032) + (Math.random() - 0.5) * 0.035;
        }
        const exSpd = (fromMouth ? 0.92 + q * 0.08 : 0.65) * Math.max(0.82, breathRate * 0.75);
        this.puffVel[i * 3] += viewDir.x * exSpd + (emitterVel ? emitterVel.x * 0.42 : 0) + (Math.random() - 0.5) * 0.22;
        this.puffVel[i * 3 + 1] += viewDir.y * exSpd * 0.35 + 0.32 + q * 0.018;
        this.puffVel[i * 3 + 2] += viewDir.z * exSpd + (emitterVel ? emitterVel.z * 0.42 : 0) + (Math.random() - 0.5) * 0.22;
      }
    }
    this.puffMat.uniforms.uPx.value = px;
    // Garante vapor da boca e respingos de bota iluminados pelo luar/fogueira/aurora à noite
    (this.puffMat.uniforms.uColor.value as THREE.Color).setRGB(
      Math.max(0.24, this.lightCol.r * 0.82),
      Math.max(0.32, this.lightCol.g * 0.82),
      Math.max(0.44, this.lightCol.b * 0.82),
    );
    this.puffGeo.attributes.position.needsUpdate = true;
    this.puffGeo.attributes.aInfo.needsUpdate = true;
  }

  dispose() {
    for (const layer of this.layers) {
      layer.pts.geometry.dispose();
      layer.mat.dispose();
    }
    this.lhmTex.dispose();
    this.puffGeo.dispose();
    this.puffMat.dispose();
  }
}
