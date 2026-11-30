// MATERIAIS DE PROPS — Rock035/dark_rock PBR, fraturas, umidade, gelo Ice004 aderido,
// líquen e neve por inclinação/exposição; blocos de gelo, icebergs, musgo, tufos e cristais.
import * as THREE from "three";
import { patchAtmosphere } from "./atmosphere";
import type { TextureLibrary } from "./textures";

export type PropKind = "rock" | "ice" | "berg" | "moss" | "tuft" | "crystal" | "flag";
const KIND_ID: Record<PropKind, number> = { rock: 0, ice: 1, berg: 2, moss: 3, tuft: 4, crystal: 5, flag: 6 };

const FRAG_PARS_ROCK = /* glsl */ `
varying vec3 vWN2; varying vec3 vLP;
uniform sampler2D uTexRockCol; uniform sampler2D uTexRockNor; uniform sampler2D uTexRockRough; uniform sampler2D uTexRockAo;
uniform sampler2D uTexRock2Col; uniform sampler2D uTexRock2Nor; uniform sampler2D uTexRock2Arm;
uniform sampler2D uTexSnowNor; uniform sampler2D uTexSnowRough; uniform sampler2D uTexIceSurface;
vec3 triCol(sampler2D t, vec3 wp, vec3 w3, float sc){
  return texture2D(t, wp.zy * sc).rgb * w3.x + texture2D(t, wp.xz * sc).rgb * w3.y + texture2D(t, wp.xy * sc).rgb * w3.z;
}
vec3 triNor(sampler2D t, vec3 wp, vec3 w3, float sc){
  vec2 tx = texture2D(t, wp.zy * sc).xy * 2. - 1.;
  vec2 ty = texture2D(t, wp.xz * sc).xy * 2. - 1.;
  vec2 tz = texture2D(t, wp.xy * sc).xy * 2. - 1.;
  return w3.x * vec3(0., tx.y, tx.x) + w3.y * vec3(ty.x, 0., ty.y) + w3.z * vec3(tz.x, tz.y, 0.);
}
vec4 triIce(sampler2D t, vec3 wp, vec3 w3, float sc){
  vec4 tx = texture2D(t, wp.zy * sc), ty = texture2D(t, wp.xz * sc), tz = texture2D(t, wp.xy * sc);
  vec2 nx = tx.xy * 2. - 1., ny = ty.xy * 2. - 1., nz = tz.xy * 2. - 1.;
  vec3 n = w3.x * vec3(0., nx.y, nx.x) + w3.y * vec3(ny.x, 0., ny.y) + w3.z * vec3(nz.x, nz.y, 0.);
  return vec4(n, tx.a * w3.x + ty.a * w3.y + tz.a * w3.z);
}
`;

const FRAG_PARS_OTHER = /* glsl */ `
varying vec3 vWN2; varying vec3 vLP;
uniform sampler2D uTexRockNor; uniform sampler2D uTexIce; uniform sampler2D uTexIceSurface;
vec4 triIceOther(sampler2D t, vec3 wp, vec3 w3, float sc){
  vec4 tx = texture2D(t, wp.zy * sc), ty = texture2D(t, wp.xz * sc), tz = texture2D(t, wp.xy * sc);
  vec2 nx = tx.xy * 2. - 1., ny = ty.xy * 2. - 1., nz = tz.xy * 2. - 1.;
  vec3 n = w3.x * vec3(0., nx.y, nx.x) + w3.y * vec3(ny.x, 0., ny.y) + w3.z * vec3(nz.x, nz.y, 0.);
  return vec4(n, tx.a * w3.x + ty.a * w3.y + tz.a * w3.z);
}
`;

function block(kind: number) {
  if (kind === 0) {
    return /* glsl */ `
{
  vec3 wp = vWP;
  vec3 N = normalize(vWN2);
  vec3 toCam = uCamPos - wp;
  float dist = length(toCam);
  vec3 V = toCam / max(dist, 0.001);
  float tint = vColor.r, seed = vColor.g, lich = vColor.b;
  float nL = vn2(wp.xz * 0.35 + seed * 10.);
  float nF = vn2(wp.xz * 2.3 + wp.y * 1.7);
  vec3 w3 = pow(abs(N), vec3(4.0)); w3 /= max(w3.x + w3.y + w3.z, 1e-4);

  float sc1 = 0.34, sc2 = 0.92;
  float microFade = smoothstep(38.0, 5.0, dist);
  float distFade = 0.35 + 0.65 / (1. + dist / 60.);

  // Rocha 1: Rock035 (frio, azul-acinzentado) + Rocha 2: dark_rock (basalto antártico)
  float rockMix = smoothstep(0.32, 0.78, seed + (nL - 0.5) * 0.25);
  vec3 c1 = pow(max(triCol(uTexRockCol, wp, w3, sc1), vec3(0.0001)), vec3(0.58)) * 0.42;
  vec3 c2 = triCol(uTexRock2Col, wp, w3, sc1 * 0.9);
  vec3 rc = mix(c1, c2 * 1.55, rockMix);
  if (microFade > 0.01) {
    vec3 cm1 = pow(max(triCol(uTexRockCol, wp + 1.37, w3, sc2), vec3(0.0001)), vec3(0.58)) * 0.42;
    vec3 cm2 = triCol(uTexRock2Col, wp + 1.37, w3, sc2) * 1.55;
    rc *= mix(vec3(1.0), mix(cm1, cm2, rockMix) * 1.35 + 0.45, microFade * 0.45);
  }

  vec3 n1 = triNor(uTexRockNor, wp, w3, sc1);
  vec3 n2 = triNor(uTexRock2Nor, wp, w3, sc1 * 0.9);
  vec3 nMicro = triNor(uTexRockNor, wp + 1.37, w3, sc2) * (0.45 * microFade);
  vec3 pert = mix(n1, n2, rockMix) + nMicro;
  vec3 Np = normalize(N + pert * 0.85 * distFade);

  float ao1 = triCol(uTexRockAo, wp, w3, sc1).r;
  float rg1 = triCol(uTexRockRough, wp, w3, sc1).r;
  vec3 arm2 = triCol(uTexRock2Arm, wp, w3, sc1 * 0.9);
  float rockAo = mix(ao1, arm2.r, rockMix);
  float rockRough = clamp(mix(rg1, arm2.g, rockMix), 0.38, 0.97);
  vec4 iceD = triIce(uTexIceSurface, wp, w3, 0.48);
  float fractureNoise = fb3(vec2(wp.x * 0.72 - wp.z * 0.69, wp.y * 1.25 + wp.z * 0.22) * 0.42 + seed);
  float fractureLine = 1.0 - smoothstep(0.020, 0.058, abs(fractureNoise - 0.5));
  float fissure = clamp(max(fractureLine * 0.58, smoothstep(0.10, 0.24, 1.0 - rockAo)) * distFade, 0.0, 1.0);

  rc *= (0.78 + 0.36 * tint) * (0.42 + 0.58 * rockAo) * (1.0 - fissure * 0.24);

  // A face de sotavento acumula; a face exposta perde neve sem apagar o relevo da rocha.
  vec2 horizontalN = N.xz / max(length(N.xz), 0.001);
  float windAspect = dot(horizontalN, uWindDir);
  float windDeposit = (max(windAspect, 0.0) * 0.13 - max(-windAspect, 0.0) * 0.10) * (1.0 - clamp(N.y, 0.0, 1.0)) * (0.35 + 0.65 * uWindAmt);
  float snowTop = smoothstep(0.56, 0.84, Np.y + (nL - 0.5) * 0.35 + (nF - 0.5) * 0.10 + (1.0 - rockAo) * 0.14 + uSnowCover * 0.18 + windDeposit);
  float rockIce = clamp((fissure * 0.75 + smoothstep(0.62, 0.84, nL) * 0.20) * (0.15 + lich * 0.85) * (1.0 - uWet * 0.85) * (1.0 - snowTop), 0.0, 0.74);
  float wetRock = uWet * clamp(lich * 0.8 + fissure * 0.4 + (1.0 - N.y) * 0.2, 0.0, 1.0) * (1.0 - snowTop);
  rc *= 1.0 - wetRock * 0.22;
  rc = mix(rc, vec3(0.12, 0.27, 0.35) * (0.72 + 0.28 * iceD.a), rockIce * 0.68);
  float lc = smoothstep(0.62, 0.80, vn2(wp.xz * 3.0 + wp.y * 2.0) + 0.12 * nF) * lich * (1.0 - snowTop) * (1.0 - rockIce);
  vec3 lichC = mix(vec3(0.52, 0.30, 0.05), vec3(0.32, 0.38, 0.12), vn2(wp.xz * 0.9));
  rc = mix(rc, lichC * 0.78, lc * 0.65);

  // Neve no topo com roughness real e normais independentes da rocha.
  Np = normalize(Np + iceD.xyz * rockIce * 0.40);
  vec3 snowPert = triNor(uTexSnowNor, wp, w3, 0.55) * 0.45 * distFade;
  Np = normalize(mix(Np, normalize(N + snowPert), snowTop * 0.75));
  vec3 snowC = mix(vec3(0.66, 0.73, 0.83), vec3(0.79, 0.84, 0.90), nL) * (0.93 + 0.08 * nF);
  snowC *= mix(0.84, 1.0, rockAo);
  float snowRough = mix(0.94, texture2D(uTexSnowRough, wp.xz * 0.55).r, 0.72);
  snowRough = mix(snowRough, 0.46, uWet * lich * 0.65);
  rockRough = mix(rockRough, 0.24, wetRock * 0.78);
  rockRough = mix(rockRough, clamp(iceD.a * 0.8 + 0.08, 0.08, 0.55), rockIce);

  diffuseColor.rgb = mix(rc, snowC, snowTop * 0.88);
  roughnessFactor = clamp(mix(rockRough, snowRough, snowTop * 0.88), 0.06, 1.0);
  vec3 Rv = reflect(-V, Np); Rv.y = max(Rv.y, 0.02);
  float Fr = 0.03 + 0.97 * pow(1.0 - max(dot(V, Np), 0.0), 5.0);
  totalEmissiveRadiance += skyGradient(Rv) * Fr * (rockIce * (1.0 - rockRough) * 0.38 + wetRock * 0.08) * (1.0 - snowTop);
  normal = normalize((viewMatrix * vec4(Np, 0.0)).xyz);
}
`;
  }
  return /* glsl */ `
{
  float kind = ${kind}.0;
  vec3 wp = vWP;
  vec3 N = normalize(vWN2);
  vec3 toCam = uCamPos - wp;
  float dist = length(toCam);
  vec3 V = toCam / max(dist, 0.001);
  float tint = vColor.r, seed = vColor.g;
  float nL = vn2(wp.xz * 0.35 + seed * 10.);
  float nF = vn2(wp.xz * 2.3 + wp.y * 1.7);
  vec3 w3 = pow(abs(N), vec3(4.0)); w3 /= max(w3.x + w3.y + w3.z, 1e-4);
  float sc = kind < 2.5 ? 0.42 : 0.05;
  vec4 rx = texture2D(uTexIce, wp.zy * sc), ry = texture2D(uTexIce, wp.xz * sc), rz = texture2D(uTexIce, wp.xy * sc);
  vec2 tx = rx.xy * 2. - 1., ty = ry.xy * 2. - 1., tz = rz.xy * 2. - 1.;
  vec3 pert = w3.x * vec3(0., tx.y, tx.x) + w3.y * vec3(ty.x, 0., ty.y) + w3.z * vec3(tz.x, tz.y, 0.);
  float rH = rx.a * w3.x + ry.a * w3.y + rz.a * w3.z;
  vec4 iceD = vec4(0.0);
  if (kind < 2.5) iceD = triIceOther(uTexIceSurface, wp, w3, sc * 0.75);
  float amp = kind < 1.5 ? 0.55 : kind < 2.5 ? 0.65 : 0.45;
  vec3 Np = normalize(N + (pert * amp + iceD.xyz * 0.32) * (0.35 + 0.65 / (1. + dist / 60.)));
  vec3 albedo = vec3(0.5); float rough = 0.8; vec3 emis = vec3(0.);

  vec2 horizontalN = N.xz / max(length(N.xz), 0.001);
  float windAspect = dot(horizontalN, uWindDir);
  float windDeposit = (max(windAspect, 0.0) * 0.12 - max(-windAspect, 0.0) * 0.08) * (1.0 - clamp(N.y, 0.0, 1.0)) * (0.35 + 0.65 * uWindAmt);
  float snowTop = smoothstep(0.46, 0.78, Np.y + (nL - 0.5) * 0.4 + (nF - 0.5) * 0.12 + uSnowCover * 0.18 + windDeposit);
  vec3 snowC = mix(vec3(0.68, 0.75, 0.84), vec3(0.81, 0.86, 0.91), nL) * (0.92 + 0.10 * nF);

  if (kind < 1.5) { // ---- bloco de gelo ----
    float lay = 0.5 + 0.5 * sin(wp.y * 2.4 + nL * 4.);
    vec3 ic = mix(vec3(0.12, 0.36, 0.56), vec3(0.52, 0.74, 0.86), 0.3 + 0.6 * lay * (0.6 + 0.8 * rH));
    float iceCrack = smoothstep(0.55, 0.90, 1.0 - rH);
    ic *= 1.0 - iceCrack * 0.20;
    albedo = mix(ic, snowC, snowTop * 0.78);
    rough = mix(clamp(iceD.a * 0.72 + 0.06 + rH * 0.08, 0.07, 0.62), 0.85, snowTop);
    float Fr = 0.04 + 0.96 * pow(1. - max(dot(V, Np), 0.), 5.);
    vec3 R = reflect(-V, Np); R.y = max(R.y, 0.02);
    emis += skyGradient(R) * Fr * (1. - snowTop) * 0.75 + vec3(0.03, 0.12, 0.2) * (1. - snowTop) * (0.3 + 0.7 * uDay);
  } else if (kind < 2.5) { // ---- iceberg ----
    float lay = 0.5 + 0.5 * sin(wp.y * 0.55 + nL * 3.);
    vec3 ic = mix(vec3(0.28, 0.56, 0.74), vec3(0.74, 0.84, 0.90), 0.3 + 0.6 * lay * (0.7 + 0.5 * rH));
    float sideBlue = smoothstep(0.7, 0.2, Np.y);
    ic = mix(ic, vec3(0.16, 0.48, 0.68), sideBlue * 0.55);
    albedo = mix(ic, snowC, snowTop * 0.86);
    albedo *= mix(0.55, 1.0, smoothstep(0.0, 2.5, wp.y));
    rough = mix(clamp(iceD.a * 0.80 + 0.12 + rH * 0.08, 0.14, 0.68), 0.85, snowTop);
    float Fr = 0.04 + 0.96 * pow(1. - max(dot(V, Np), 0.), 5.);
    vec3 R = reflect(-V, Np); R.y = max(R.y, 0.02);
    emis += skyGradient(R) * Fr * (1. - snowTop) * 0.5 + vec3(0.03, 0.14, 0.24) * sideBlue * (0.25 + 0.75 * uDay);
    float foam = (1.0 - smoothstep(0.0, 2.2, wp.y)) * (0.6 + 0.4 * vn2(wp.xz * 0.8 + uTime * 0.4));
    albedo = mix(albedo, vec3(0.78, 0.84, 0.89), foam * 0.8);
  } else if (kind < 3.5) { // ---- musgo polar ----
    vec3 g1 = vec3(0.07, 0.13, 0.04), g2 = vec3(0.2, 0.24, 0.07), g3 = vec3(0.3, 0.2, 0.06);
    albedo = mix(mix(g1, g2, tint), g3, smoothstep(0.75, 1.0, seed) * 0.6);
    albedo *= 0.55 + 0.9 * rH;
    albedo = mix(albedo, snowC, snowTop * 0.35);
    rough = 0.97;
  } else if (kind < 4.5) { // ---- tufos (Deschampsia) ----
    float hgt = clamp(vLP.y, 0., 1.);
    albedo = mix(vec3(0.07, 0.11, 0.03), vec3(0.28, 0.33, 0.1), hgt) * (0.7 + 0.5 * tint);
    albedo = mix(albedo, vec3(0.34, 0.28, 0.12), smoothstep(0.7, 1.0, seed) * hgt);
    rough = 0.9;
  } else { // ---- cristais de gelo / geada ----
    albedo = vec3(0.62, 0.78, 0.89);
    rough = 0.08;
    float Fr = 0.06 + 0.94 * pow(1. - max(dot(V, Np), 0.), 4.);
    vec3 R = reflect(-V, Np); R.y = max(R.y, 0.02);
    emis += skyGradient(R) * Fr + vec3(0.18, 0.4, 0.55) * (0.15 + 0.85 * uDay) * 0.5 + uSunColor * pow(max(dot(R, uKeyDir), 0.), 40.) * 1.4 * uDay;
  }
  diffuseColor.rgb = albedo;
  roughnessFactor = rough;
  totalEmissiveRadiance += emis;
  normal = normalize((viewMatrix * vec4(Np, 0.0)).xyz);
}
`;
}

export function createPropMaterial(kind: PropKind, tex: TextureLibrary): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0, flatShading: false });
  const isFlag = kind === "flag";
  const isRock = kind === "rock";
  m.side = kind === "tuft" || isFlag ? THREE.DoubleSide : THREE.FrontSide;
  m.onBeforeCompile = (shader) => {
    patchAtmosphere(shader);
    if (isRock) {
      shader.uniforms.uTexRockCol = { value: tex.rockCol };
      shader.uniforms.uTexRockNor = { value: tex.rock };
      shader.uniforms.uTexRockRough = { value: tex.rockRough };
      shader.uniforms.uTexRockAo = { value: tex.rockAo };
      shader.uniforms.uTexRock2Col = { value: tex.rock2Col };
      shader.uniforms.uTexRock2Nor = { value: tex.rock2Nor };
      shader.uniforms.uTexRock2Arm = { value: tex.rock2Arm };
      shader.uniforms.uTexSnowNor = { value: tex.snow };
      shader.uniforms.uTexSnowRough = { value: tex.snowRough };
      shader.uniforms.uTexIceSurface = { value: tex.iceSurface };
    } else {
      shader.uniforms.uTexRockNor = { value: tex.rock };
      shader.uniforms.uTexIce = { value: tex.ice };
      shader.uniforms.uTexIceSurface = { value: tex.iceSurface };
    }
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWN2; varying vec3 vLP;")
      .replace("#include <defaultnormal_vertex>", "#include <defaultnormal_vertex>\nvWN2 = normalize(transpose(mat3(viewMatrix)) * transformedNormal); vLP = position;");
    if (isFlag) {
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nuniform float uTime; uniform float uWindAmt;")
        .replace("#include <begin_vertex>", `#include <begin_vertex>
          float fw = clamp(position.x, 0.0, 1.3);
          transformed.y += sin(uTime * (6.0 + uWindAmt * 8.0) + fw * 6.0) * 0.1 * fw * (0.25 + uWindAmt * 1.3);
          transformed.z += sin(uTime * 4.3 + fw * 4.0) * 0.06 * fw * (0.25 + uWindAmt);`);
    }
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\n" + (isRock ? FRAG_PARS_ROCK : FRAG_PARS_OTHER))
      .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\n" + (isFlag ? flagBlock : block(KIND_ID[kind])))
      .replace(
        "#include <lights_fragment_end>",
        `#include <lights_fragment_end>
         float tsh = terrainShadow(vWP + vec3(0.,1.,0.), uKeyDir);
         reflectedLight.directDiffuse *= tsh; reflectedLight.directSpecular *= tsh;`
      );
  };
  m.customProgramCacheKey = () => "antarctica-prop-v3-" + kind;
  return m;
}

const flagBlock = /* glsl */ `
{
  vec3 Np = normalize(vWN2);
  vec3 c = vLP.y > 0.0 && vLP.x > 0.001 ? vec3(0.85, 0.08, 0.05) : vec3(0.75, 0.75, 0.78);
  if (vLP.x > 0.001 && abs(vLP.y - 0.35) < 0.05) c = vec3(0.95, 0.95, 0.95);
  diffuseColor.rgb = c;
  roughnessFactor = 0.8;
  normal = normalize((viewMatrix * vec4(Np, 0.0)).xyz);
}
`;
