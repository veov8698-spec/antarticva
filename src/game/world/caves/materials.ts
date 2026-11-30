import * as THREE from "three";
import { patchAtmosphere } from "../../render/atmosphere";
import type { TextureLibrary } from "../../render/textures";
import type { CaveKind } from "./definitions";

export interface CaveMaterialRig {
  material: THREE.MeshStandardMaterial;
  liquid: { value: number };
}

const CAVE_PARS = /* glsl */ `
varying vec4 vCave;
varying vec3 vCaveN;
uniform sampler2D uCaveColor;
uniform sampler2D uCaveNormal;
uniform sampler2D uCaveRough;
uniform sampler2D uCaveAo;
uniform float uCaveIce;
uniform float uCaveLiquid;
vec4 caveTri(sampler2D t, vec3 wp, vec3 w, float scale) {
  return texture2D(t, wp.zy * scale) * w.x + texture2D(t, wp.xz * scale) * w.y + texture2D(t, wp.xy * scale) * w.z;
}
vec3 caveTriNormal(sampler2D t, vec3 wp, vec3 w, float scale) {
  vec2 tx = texture2D(t, wp.zy * scale).xy * 2.0 - 1.0;
  vec2 ty = texture2D(t, wp.xz * scale).xy * 2.0 - 1.0;
  vec2 tz = texture2D(t, wp.xy * scale).xy * 2.0 - 1.0;
  return w.x * vec3(0.0, tx.y, tx.x) + w.y * vec3(ty.x, 0.0, ty.y) + w.z * vec3(tz.x, tz.y, 0.0);
}
`;

const CAVE_SURFACE = /* glsl */ `
{
  vec3 wp = vWP;
  vec3 N = normalize(vCaveN);
  vec3 w = pow(abs(N), vec3(4.0));
  w /= max(w.x + w.y + w.z, 0.0001);
  float scale = uCaveIce > 0.5 ? 0.26 : 0.18;
  vec3 pert = caveTriNormal(uCaveNormal, wp, w, scale);
  float wet = clamp(vCave.y * uCaveLiquid, 0.0, 1.0);
  float ao = clamp(vCave.x, 0.0, 1.0);
  vec3 base;
  float rough;
  if (uCaveIce > 0.5) {
    float layers = 0.5 + 0.5 * sin(wp.y * 1.25 + vn2(wp.xz * 0.18) * 4.0 + vCave.w * 2.0);
    float bubble = caveTri(uCaveNormal, wp, w, scale).a;
    base = mix(vec3(0.075, 0.24, 0.36), vec3(0.38, 0.64, 0.77), 0.28 + layers * 0.46 + bubble * 0.2);
    float frost = (1.0 - vCave.z) * smoothstep(0.58, 0.86, vn2(wp.xz * 1.3 + wp.y));
    base = mix(base, vec3(0.67, 0.78, 0.85), frost * 0.56);
    rough = mix(0.18 + bubble * 0.18, 0.74, frost);
    N = normalize(N + pert * 0.38);
  } else {
    base = caveTri(uCaveColor, wp, w, scale).rgb;
    base *= mix(0.72, 1.12, vCave.w) * (0.55 + 0.45 * caveTri(uCaveAo, wp, w, scale).r);
    rough = clamp(caveTri(uCaveRough, wp, w, scale).g, 0.48, 0.96);
    base *= mix(1.0, 0.53, wet);
    rough = mix(rough, 0.17, wet * 0.86);
    N = normalize(N + pert * mix(0.72, 0.34, wet));
  }
  diffuseColor.rgb = base * mix(0.66, 1.0, ao);
  roughnessFactor = rough;
  normal = normalize((viewMatrix * vec4(N, 0.0)).xyz);
}
`;

export function createCaveMaterial(kind: CaveKind, tex: TextureLibrary): CaveMaterialRig {
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0 });
  const liquid = { value: 1 };
  material.onBeforeCompile = (shader) => {
    patchAtmosphere(shader);
    shader.uniforms.uCaveColor = { value: tex.rock2Col };
    shader.uniforms.uCaveNormal = { value: kind === "ice" ? tex.ice : tex.rock2Nor };
    shader.uniforms.uCaveRough = { value: tex.rock2Arm };
    shader.uniforms.uCaveAo = { value: tex.rock2Arm };
    shader.uniforms.uCaveIce = { value: kind === "ice" ? 1 : 0 };
    shader.uniforms.uCaveLiquid = liquid;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec4 aCave; varying vec4 vCave; varying vec3 vCaveN;")
      .replace("#include <beginnormal_vertex>", "#include <beginnormal_vertex>\nvCaveN = normalize(objectNormal);")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvCave = aCave;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\n" + CAVE_PARS)
      .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\n" + CAVE_SURFACE)
      .replace(
        "#include <lights_fragment_end>",
        `#include <lights_fragment_end>
         float caveOpen = clamp(vCave.z, 0.0, 1.0);
         reflectedLight.indirectDiffuse *= vCave.x * mix(0.22, 1.0, caveOpen);
         reflectedLight.indirectSpecular *= mix(0.20, 1.0, caveOpen);`
      )
      .replace(
        "applyAtmos(gl_FragColor.rgb, vWP)",
        "mix(gl_FragColor.rgb, applyAtmos(gl_FragColor.rgb, vWP), mix(0.24, 1.0, clamp(vCave.z, 0.0, 1.0)))"
      );
  };
  material.customProgramCacheKey = () => "natural-cave-shell-v1";
  return { material, liquid };
}

export function createCaveDetailMaterial(kind: CaveKind, tex: TextureLibrary): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    color: kind === "ice" ? 0x83b7ce : 0x77716b,
    map: kind === "rock" ? tex.rockCol : null,
    normalMap: kind === "ice" ? tex.ice : tex.rock,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughnessMap: kind === "rock" ? tex.rockRough : null,
    roughness: kind === "ice" ? 0.26 : 0.72,
    metalness: 0,
  });
  material.onBeforeCompile = (shader) => {
    patchAtmosphere(shader);
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <lights_fragment_end>",
      `#include <lights_fragment_end>
       reflectedLight.indirectDiffuse *= 0.48;
       reflectedLight.indirectSpecular *= 0.55;`
    );
  };
  material.customProgramCacheKey = () => "natural-cave-detail-v1-" + kind;
  return material;
}

export function createPoolMaterial(tex: TextureLibrary): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    color: 0x163c48,
    normalMap: tex.ice,
    normalScale: new THREE.Vector2(0.16, 0.16),
    roughness: 0.13,
    metalness: 0,
    transparent: true,
    opacity: 0.76,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  material.onBeforeCompile = (shader) => patchAtmosphere(shader);
  material.customProgramCacheKey = () => "natural-cave-pool-v1";
  return material;
}
