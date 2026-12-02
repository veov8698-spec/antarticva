// MATERIAL DO TERRENO — Snow010A, Rock035, dark_rock e Ice004 CC0 em triplanar multi-escala.
// Geologia com fraturas/umidade/gelo aderido, neve por inclinação e exposição ao vento,
// pegadas dinâmicas, glints e oceano contínuo sem costura.
import * as THREE from "three";
import { patchAtmosphere } from "./atmosphere";
import type { TextureLibrary } from "./textures";

export interface TerrainUniforms {
  uFoot: { value: THREE.Texture };
  uFootRect: { value: THREE.Vector3 };
}

const VERT_PARS = /* glsl */ `
attribute vec4 aSurf; attribute vec4 aSurf2;
varying vec4 vS1; varying vec4 vS2; varying vec3 vWN;
`;
const FRAG_PARS = /* glsl */ `
varying vec4 vS1; varying vec4 vS2; varying vec3 vWN;
uniform sampler2D uTexSnowCol; uniform sampler2D uTexSnow; uniform sampler2D uTexSnowRough;
uniform sampler2D uTexRockCol; uniform sampler2D uTexRock; uniform sampler2D uTexRockRough; uniform sampler2D uTexRockAo;
uniform sampler2D uTexRock2Col; uniform sampler2D uTexRock2Nor;
uniform sampler2D uTexIce; uniform sampler2D uTexIceSurface; uniform sampler2D uFoot;
uniform vec3 uFootRect;
vec3 gFogP; float gAO = 1.0;

vec3 tTriCol(sampler2D t, vec3 wp, vec3 w3, float sc){
  return texture2D(t, wp.zy * sc).rgb * w3.x + texture2D(t, wp.xz * sc).rgb * w3.y + texture2D(t, wp.xy * sc).rgb * w3.z;
}
vec3 tTriNor(sampler2D t, vec3 wp, vec3 w3, float sc){
  vec2 tx = texture2D(t, wp.zy * sc).xy * 2. - 1.;
  vec2 ty = texture2D(t, wp.xz * sc).xy * 2. - 1.;
  vec2 tz = texture2D(t, wp.xy * sc).xy * 2. - 1.;
  return w3.x * vec3(0., tx.y, tx.x) + w3.y * vec3(ty.x, 0., ty.y) + w3.z * vec3(tz.x, tz.y, 0.);
}
vec4 tTriIce(sampler2D t, vec3 wp, vec3 w3, float sc){
  vec4 tx = texture2D(t, wp.zy * sc), ty = texture2D(t, wp.xz * sc), tz = texture2D(t, wp.xy * sc);
  vec2 nx = tx.xy * 2. - 1., ny = ty.xy * 2. - 1., nz = tz.xy * 2. - 1.;
  vec3 n = w3.x * vec3(0., nx.y, nx.x) + w3.y * vec3(ny.x, 0., ny.y) + w3.z * vec3(nz.x, nz.y, 0.);
  return vec4(n, tx.a * w3.x + ty.a * w3.y + tz.a * w3.z);
}
`;

const FRAG_BLOCK = /* glsl */ `
{
  gFogP = vWP;
  vec3 wp = vWP;
  vec3 N = normalize(vWN);
  vec3 toCam = uCamPos - wp;
  float dist = length(toCam);
  vec3 V = toCam / max(dist, 0.001);
  float nL = vn2(wp.xz * 0.012);
  float nM = vn2(wp.xz * 0.085 + 7.3);
  float nF = vn2(wp.xz * 0.95 + 2.1);
  float powder = vS1.x, ice = vS1.y, moss = vS1.z, litho = vS1.w;
  float coastal = vS2.x, iceWall = vS2.y, lakeBed = vS2.z;
  float ao = vColor.r, carve = vColor.g;
  gAO = mix(1.0, ao, 0.9);

  // ---- pesos de material (neve / rocha / gelo) ----
  float fadeNear = 1.0 / (1.0 + dist / 65.0);
  float fadeMid = 1.0 / (1.0 + dist / 950.0);
  float detailAtten = 0.25 + 0.75 * fadeMid;
  vec2 horizontalN = N.xz / max(length(N.xz), 0.001);
  float windAspect = dot(horizontalN, uWindDir);
  float slopeExposure = (1.0 - clamp(N.y, 0.0, 1.0)) * (0.35 + 0.65 * uWindAmt);
  float windDeposit = (max(windAspect, 0.0) * 0.13 - max(-windAspect, 0.0) * 0.09) * slopeExposure;
  float stick = N.y + (nL - 0.5) * 0.18 + (nM - 0.5) * 0.16 * fadeMid + (nF - 0.5) * 0.06 * fadeNear + clamp(wp.y / 5000., 0., 0.8) * 0.12 + uSnowCover * 0.14 + (powder - 0.5) * 0.06 + windDeposit;
  float snowAmt = smoothstep(0.52, 0.88, stick);
  float iceW = max(smoothstep(0.3, 0.65, ice + (nL - 0.5) * 0.7), smoothstep(0.25, 0.6, iceWall));
  iceW *= 1.0 - lakeBed;
  float mossAmt = moss * smoothstep(0.2, 0.55, nM * 0.7 + nL * 0.5 + (nF - 0.5) * 0.15);
  snowAmt *= (1.0 - mossAmt * 0.85) * (1.0 - lakeBed);
  float snowW = snowAmt * (1.0 - iceW);
  float rockW = (1.0 - snowAmt) * (1.0 - iceW);

  // ---- normais de detalhe ----
  vec2 windUV = vec2(dot(wp.xz, uWindDir), dot(wp.xz, vec2(-uWindDir.y, uWindDir.x)));
  vec2 uvS = wp.xz * 0.32;
  vec4 s1 = texture2D(uTexSnow, uvS);
  vec4 s2 = texture2D(uTexSnow, windUV * vec2(0.06, 0.26));
  vec4 s3 = texture2D(uTexSnow, wp.xz * 0.036 + 0.37);
  vec2 sT = mix(s1.xy, s2.xy, 1.0 - powder) * 2.0 - 1.0;
  vec2 sB = s3.xy * 2.0 - 1.0;
  vec2 snowPert = sT * (0.28 * fadeNear + 0.025) + sB * 0.24 * fadeMid;

  vec3 w3 = pow(abs(N), vec3(4.0)); w3 /= max(w3.x + w3.y + w3.z, 1e-4);
  float rockMix = smoothstep(0.25, 0.75, litho);
  vec3 rn1Near = tTriNor(uTexRock, wp, w3, 0.15);
  vec3 rn2Near = tTriNor(uTexRock2Nor, wp, w3, 0.13);
  vec3 rnMid = tTriNor(uTexRock, wp, w3, 0.024);
  vec3 rockPert = mix(rn1Near, rn2Near, rockMix) * (0.52 * fadeNear + 0.08) + rnMid * (0.30 * fadeMid);
  float rockAo = tTriCol(uTexRockAo, wp, w3, 0.15).r;
  float rockRoughSample = tTriCol(uTexRockRough, wp, w3, 0.15).r;

  // Fraturas irregulares em duas escalas; o AO ancora a fissura na textura fotográfica.
  vec2 fractureP = vec2(wp.x * 0.72 - wp.z * 0.69, wp.y * 1.25 + wp.z * 0.22);
  float fractureNoise = fb3(fractureP * 0.12 + vec2(nL * 1.7, nM * 0.6));
  float fractureLine = 1.0 - smoothstep(0.018, 0.052, abs(fractureNoise - 0.5));
  float fissure = clamp(max(fractureLine * 0.65, smoothstep(0.10, 0.24, 1.0 - rockAo)) * (0.30 + 0.70 * fadeMid), 0.0, 1.0);
  float iceSeep = smoothstep(0.57, 0.82, fb3(wp.xz * 0.035 + wp.y * 0.02));
  float rockIce = clamp((fissure * 0.72 + iceSeep * 0.22) * (0.20 + coastal * 0.80) * (1.0 - uWet * 0.85) * (1.0 - snowAmt) * fadeMid, 0.0, 0.78);
  rockIce *= smoothstep(0.12, 0.68, 1.0 - N.y);

  vec4 ic = texture2D(uTexIce, wp.xz * 0.28);
  vec2 icT = ic.xy * 2. - 1.;
  vec4 iceD = tTriIce(uTexIceSurface, wp, w3, 0.18);
  vec3 icePert = vec3(icT.x, 0., icT.y) * w3.y * 0.62 * (0.4 + 0.6 * fadeNear) + rockPert * (1.0 - w3.y) * 0.38;
  icePert += iceD.xyz * (0.32 + 0.28 * fadeNear);

  // ---- pegadas (mapa de deformação dinâmico) ----
  vec2 fuv = (wp.xz - uFootRect.xy) / uFootRect.z;
  float te = 1.0 / 1024.0;
  float fFade = smoothstep(28., 15., length(wp.xz - uCamPos.xz));
  float dC = texture2D(uFoot, fuv).r;
  float dL = texture2D(uFoot, fuv - vec2(te, 0.)).r, dR = texture2D(uFoot, fuv + vec2(te, 0.)).r;
  float dD = texture2D(uFoot, fuv - vec2(0., te)).r, dU = texture2D(uFoot, fuv + vec2(0., te)).r;
  vec2 fGrad = vec2(dR - dL, dU - dD) * (0.34 / (2.0 * uFootRect.z * te));
  float fAmt = dC * fFade * snowW;

  vec3 Np = N;
  Np.xz += snowW * snowPert;
  Np += rockW * rockPert * (1.0 - rockIce * 0.45) + iceW * icePert + rockW * rockIce * iceD.xyz * 0.50;
  Np.xz -= fGrad * 2.85 * fFade * snowW;
  Np = normalize(Np);

  // ---- albedo: neve (Snow010A + variação sutil sem estourar bloom ou perder relevo ao sol) ----
  vec3 snowSample = mix(texture2D(uTexSnowCol, uvS).rgb, texture2D(uTexSnowCol, wp.xz * 0.036).rgb, 0.45);
  vec3 snowC = mix(vec3(0.60, 0.68, 0.79), vec3(0.73, 0.78, 0.85), powder);
  snowC *= mix(vec3(1.0), snowSample * 1.04, 0.42 * detailAtten);
  snowC *= 0.94 + 0.09 * nM * detailAtten;
  snowC = mix(snowC, vec3(0.52, 0.58, 0.65), uWet * coastal * 0.75);
  snowC *= mix(0.80, 1.0, ao);
  snowC = mix(snowC, vec3(0.54, 0.66, 0.85) * 0.84, (1.0 - ao) * 0.30);

  // ---- albedo: Rock035 frio/fraturado + dark_rock, com três famílias de tinta mineral ----
  vec3 rc1 = mix(tTriCol(uTexRockCol, wp, w3, 0.15), tTriCol(uTexRockCol, wp, w3, 0.024), 1.0 - fadeNear * 0.7);
  // Rock035 é intencionalmente escuro; o lift preserva fissuras sem transformar penhascos em silhuetas pretas.
  rc1 = pow(max(rc1, vec3(0.0001)), vec3(0.58)) * 0.42;
  vec3 rc2 = mix(tTriCol(uTexRock2Col, wp, w3, 0.13), tTriCol(uTexRock2Col, wp, w3, 0.022), 1.0 - fadeNear * 0.7) * 1.55;
  vec3 rockC = mix(rc1, rc2, rockMix);
  rockC *= mix(0.82, 0.45 + 0.55 * rockAo, fadeNear * 0.8 + 0.2);
  // Camadas geológicas deformadas, sem bandas de seno nem substituição do relevo.
  float strataFar = fb3(vec2(wp.y * 0.011 + nL * 2.4, (wp.x - wp.z) * 0.0028));
  float strataNear = fb3(vec2(wp.y * 0.085 + nM * 1.6, (wp.x + wp.z) * 0.018));
  float strata = mix(strataFar, mix(strataFar, strataNear, 0.45), fadeMid);
  // Strata fica subordinado à foto: menos ondulação/bandas procedurais no relevo.
  rockC *= 0.86 + 0.18 * smoothstep(0.22, 0.78, strata);
  rockC *= 0.90 + 0.16 * fb3(wp.xz * 0.015 + wp.y * 0.008);
  rockC *= mix(vec3(0.80, 0.92, 1.09), vec3(1.02, 1.01, 0.98), smoothstep(0.15, 0.58, litho));
  vec3 ochreTint = mix(vec3(1.0), vec3(1.18, 0.96, 0.78), smoothstep(0.65, 1.0, litho) * 0.65);
  rockC *= ochreTint;
  rockC *= 1.0 - fissure * 0.28;
  float wetRock = uWet * clamp(coastal * 0.75 + lakeBed + fissure * 0.45 + (1.0 - N.y) * 0.15, 0.0, 1.0) * (1.0 - snowAmt);
  rockC *= 1.0 - wetRock * 0.22;
  rockC = mix(rockC, vec3(0.12, 0.27, 0.35) * (0.72 + 0.28 * iceD.a), rockIce * 0.72);
  float lichenAmt = clamp(0.12 + coastal * 0.9 + moss * 0.4, 0., 1.) * (1.0 - smoothstep(500., 1300., wp.y)) * smoothstep(0.3, 0.8, N.y + 0.2);
  float lichenN = smoothstep(0.62, 0.78, vn2(wp.xz * 0.8 + wp.y * 0.5) + 0.1 * vn2(wp.xz * 5.));
  vec3 lichC = mix(vec3(0.56, 0.34, 0.06), vec3(0.35, 0.42, 0.12), vn2(wp.xz * 0.25));
  rockC = mix(rockC, lichC * 0.8, lichenN * lichenAmt * 0.58 * (1.0 - rockIce));
  vec3 mossC = mix(vec3(0.07, 0.12, 0.04), vec3(0.16, 0.2, 0.06), vn2(wp.xz * 0.5 + 4.));
  rockC = mix(rockC, mossC, mossAmt * 0.9);
  rockC = mix(rockC, vec3(0.06, 0.055, 0.05), lakeBed);

  // ---- albedo: gelo azul de geleira/penhasco ----
  float lay = 0.5 + 0.5 * sin(wp.y * 0.22 + nL * 5.0 + vn2(wp.xz * 0.03) * 3.0);
  float steepI = smoothstep(0.25, 0.7, 1.0 - N.y);
  lay = mix(0.5 + 0.35 * (nL - 0.5), lay, steepI * 0.45);
  vec3 iceC = mix(vec3(0.10, 0.32, 0.52), vec3(0.48, 0.70, 0.84), 0.35 + 0.55 * pow(lay, 1.5));
  iceC = mix(iceC, vec3(0.055, 0.18, 0.29), clamp(carve * 1.1, 0., 0.85));
  float frost = smoothstep(0.55, 0.8, vn2(wp.xz * 0.3)) * (1.0 - iceWall) * 0.8;
  frost = clamp(frost + max(windAspect, 0.0) * uSnowCover * 0.12 * (1.0 - iceWall), 0.0, 0.88);
  iceC = mix(iceC, snowC * 0.95, frost);
  iceC *= 0.85 + 0.3 * ic.a;
  float iceCrack = smoothstep(0.55, 0.90, 1.0 - ic.a) * (0.40 + 0.60 * fadeNear);
  iceC *= 1.0 - iceCrack * 0.22;

  vec3 albedo = snowW * snowC + rockW * rockC + iceW * iceC;
  albedo *= mix(0.5, 1.0, smoothstep(0.0, 1.0, wp.y));
  albedo = mix(albedo, albedo * vec3(0.46, 0.60, 0.86), smoothstep(0.0, 0.28, fAmt) * 0.94);
  diffuseColor.rgb = albedo;

  float snowRoughTex = texture2D(uTexSnowRough, uvS).r;
  float snowRough = mix(0.94, clamp(snowRoughTex, 0.50, 0.95), 0.72);
  snowRough = mix(snowRough, 0.68, (1.0 - powder) * 0.25);
  snowRough = mix(snowRough, 0.44, uWet * coastal * 0.75);
  float rockRough = clamp(mix(rockRoughSample, 0.82, rockMix), 0.38, 0.96);
  rockRough = mix(rockRough, 0.24, wetRock * 0.78);
  rockRough = mix(rockRough, clamp(iceD.a * 0.80 + 0.08, 0.08, 0.55), rockIce);
  float iceRough = clamp(iceD.a * 0.72 + 0.06 + ic.a * 0.08 + frost * 0.58, 0.07, 0.92);
  float rough = clamp(snowW * snowRough + rockW * rockRough + iceW * iceRough, 0.06, 1.0);
  roughnessFactor = rough;

  // ---- brilho de cristais de neve ----
  float ndl = max(dot(Np, uKeyDir), 0.);
  vec2 cell = floor(wp.xz * 55.);
  float rA = hs21(cell);
  vec3 mn = normalize(Np + (hs33(vec3(cell, 4.)) - 0.5) * 1.6);
  float spk = pow(max(dot(mn, normalize(V + uKeyDir)), 0.), 220.) * step(0.55, rA) * smoothstep(60., 8., dist);
  totalEmissiveRadiance += uSunColor * spk * 2.0 * snowW * uDay * (1. - uOvercast * 0.8) * smoothstep(0., 0.15, ndl);

  // ---- reflexo do céu no gelo + luz azul transmitida em fendas ----
  vec3 Rv = reflect(-V, Np); Rv.y = max(Rv.y, 0.02);
  float Fr = 0.03 + 0.97 * pow(1.0 - max(dot(V, Np), 0.0), 5.0);
  float iceReflection = iceW * (1.0 - iceRough) * 0.72 + rockW * rockIce * (1.0 - rockRough) * 0.42;
  totalEmissiveRadiance += skyGradient(Rv) * Fr * (iceReflection + rockW * wetRock * 0.09);
  totalEmissiveRadiance += vec3(0.04, 0.17, 0.3) * smoothstep(0.1, 0.8, carve) * iceW * (0.12 + 0.88 * uDay) * 0.55;

  // ---- oceano ----
  if (wp.y < 0.0) {
    vec3 rv = wp - uCamPos;
    vec3 vd = normalize(rv);
    vec3 P0 = wp;
    if (uCamPos.y > 0.2 && vd.y < -0.0005) P0 = uCamPos + vd * (-uCamPos.y / vd.y);
    vec3 oc = oceanColor(P0, vd, -wp.y, albedo);
    diffuseColor.rgb = vec3(0.0);
    roughnessFactor = 1.0;
    totalEmissiveRadiance = oc;
    Np = vec3(0., 1., 0.);
    gFogP = P0;
  }

  normal = normalize((viewMatrix * vec4(Np, 0.0)).xyz);
}
`;

export function createTerrainMaterial(tex: TextureLibrary, foot: TerrainUniforms): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0, vertexColors: true });
  m.onBeforeCompile = (shader) => {
    patchAtmosphere(shader);
    shader.uniforms.uTexSnowCol = { value: tex.snowCol };
    shader.uniforms.uTexSnow = { value: tex.snow };
    shader.uniforms.uTexSnowRough = { value: tex.snowRough };
    shader.uniforms.uTexRockCol = { value: tex.rockCol };
    shader.uniforms.uTexRock = { value: tex.rock };
    shader.uniforms.uTexRockRough = { value: tex.rockRough };
    shader.uniforms.uTexRockAo = { value: tex.rockAo };
    shader.uniforms.uTexRock2Col = { value: tex.rock2Col };
    shader.uniforms.uTexRock2Nor = { value: tex.rock2Nor };
    shader.uniforms.uTexIce = { value: tex.ice };
    shader.uniforms.uTexIceSurface = { value: tex.iceSurface };
    shader.uniforms.uFoot = foot.uFoot;
    shader.uniforms.uFootRect = foot.uFootRect;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\n" + VERT_PARS)
      .replace("#include <beginnormal_vertex>", "#include <beginnormal_vertex>\nvS1 = aSurf; vS2 = aSurf2; vWN = objectNormal;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\n" + FRAG_PARS)
      .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\n" + FRAG_BLOCK)
      .replace(
        "#include <lights_fragment_end>",
        `#include <lights_fragment_end>
         float tsh = terrainShadow(vWP + vWN * 1.0, uKeyDir);
         reflectedLight.directDiffuse *= tsh; reflectedLight.directSpecular *= tsh;
         reflectedLight.indirectDiffuse *= gAO;`
      )
      .replace("applyAtmos(gl_FragColor.rgb, vWP)", "applyAtmos(gl_FragColor.rgb, gFogP)");
  };
  m.customProgramCacheKey = () => "antarctica-terrain-v4-smoother-geology";
  return m;
}
