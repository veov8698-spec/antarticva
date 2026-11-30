// MATERIAIS DE VEGETAÇÃO — casca de árvore (Bark012 CC0), agulhas de coníferas nevadas,
// folhas de Nothofagus antarctica (LeafSet024 CC0), gramíneas (Deschampsia / Foliage001+003) e arbustos.
// Inclui balanço orgânico pelo vento, acúmulo dinâmico de neve sobre folhas/galhos e sombras reais.
import * as THREE from "three";
import { patchAtmosphere } from "./atmosphere";
import type { TextureLibrary } from "./textures";

export type VegKind = "bark" | "pine" | "notho" | "grass" | "shrub";

const WIND_VERT_PARS = /* glsl */ `
attribute vec2 aVegMeta; // x = sway01, y = outerSnow01
uniform float uTime; uniform float uWindAmt; uniform vec2 uWindDir;
varying vec3 vWN2; varying float vOuterSnow; varying float vSway;
`;

const WIND_VERT_BODY = /* glsl */ `
#include <begin_vertex>
{
  vec3 instPos = vec3(0.0);
  #ifdef USE_INSTANCING
    instPos = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
  #endif
  float ph = instPos.x * 0.17 + instPos.z * 0.13;
  float sw = aVegMeta.x;
  float gust = 0.35 + uWindAmt * 1.45 + 0.35 * sin(uTime * 0.8 + ph * 0.3);
  float amp = sw * sw * gust * 0.16;
  float w1 = sin(uTime * (1.7 + uWindAmt * 2.2) + ph + position.y * 0.6);
  float w2 = cos(uTime * 2.9 + ph * 1.7 + position.x * 1.3) * 0.35;
  transformed.x += (uWindDir.x * w1 + uWindDir.y * w2) * amp;
  transformed.z += (uWindDir.y * w1 - uWindDir.x * w2) * amp;
  vOuterSnow = aVegMeta.y;
  vSway = sw;
}
`;

export function createBarkMaterial(tex: TextureLibrary): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    map: tex.barkCol,
    normalMap: tex.barkNor,
    normalScale: new THREE.Vector2(1.1, 1.1),
    roughness: 0.92,
    metalness: 0,
  });
  m.onBeforeCompile = (shader) => {
    patchAtmosphere(shader);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\n" + WIND_VERT_PARS)
      .replace("#include <begin_vertex>", WIND_VERT_BODY)
      .replace("#include <defaultnormal_vertex>", "#include <defaultnormal_vertex>\nvWN2 = normalize(transpose(mat3(viewMatrix)) * transformedNormal);");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWN2; varying float vOuterSnow; varying float vSway;")
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
         vec3 Nwb = normalize(vWN2);
         float barkSnow = smoothstep(0.45, 0.88, Nwb.y + uSnowCover * 0.22 + (vn2(vWP.xz * 2.1) - 0.5) * 0.25);
         diffuseColor.rgb = mix(diffuseColor.rgb * 0.82, vec3(0.72, 0.78, 0.86), barkSnow * 0.72);`
      )
      .replace(
        "#include <lights_fragment_end>",
        `#include <lights_fragment_end>
         float tsh = terrainShadow(vWP + vec3(0., 1., 0.), uKeyDir);
         reflectedLight.directDiffuse *= tsh; reflectedLight.directSpecular *= tsh;`
      );
  };
  m.customProgramCacheKey = () => "antarctica-veg-bark-v1";
  return m;
}

export function createFoliageMaterial(map: THREE.Texture, tex: TextureLibrary, kind: Exclude<VegKind, "bark">): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    map,
    alphaTest: kind === "grass" ? 0.34 : 0.36,
    side: THREE.DoubleSide,
    roughness: 0.84,
    metalness: 0,
  });
  const isGrass = kind === "grass";
  const snowAmtMul = isGrass ? 0.42 : kind === "shrub" ? 0.76 : 0.92;
  const sssColor = kind === "notho" ? "vec3(0.14, 0.14, 0.04)" : "vec3(0.06, 0.15, 0.05)";

  m.onBeforeCompile = (shader) => {
    patchAtmosphere(shader);
    shader.uniforms.uTexSnowCol = { value: tex.snowCol };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\n" + WIND_VERT_PARS)
      .replace("#include <begin_vertex>", WIND_VERT_BODY)
      .replace("#include <defaultnormal_vertex>", "#include <defaultnormal_vertex>\nvWN2 = normalize(transpose(mat3(viewMatrix)) * transformedNormal);");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWN2; varying float vOuterSnow; varying float vSway;\nuniform sampler2D uTexSnowCol;")
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
         vec3 Nwf = normalize(vWN2);
         if (!gl_FrontFacing) Nwf = -Nwf;
         float snowNoise = vn2(vWP.xz * 1.6 + vWP.y * 0.9);
         float snowCap = smoothstep(0.14, 0.68, Nwf.y + vOuterSnow * 0.38 + uSnowCover * 0.28 + (snowNoise - 0.5) * 0.26);
         vec3 snowTex = texture2D(uTexSnowCol, vWP.xz * 0.35).rgb;
         vec3 snowTint = vec3(0.71, 0.77, 0.85) * mix(vec3(1.0), snowTex * 1.04, 0.35);
         diffuseColor.rgb = mix(diffuseColor.rgb, snowTint, snowCap * ${snowAmtMul.toFixed(2)});
         // Leve brilho translúcido sob luz solar na folhagem sem neve
         vec3 viewV = normalize(vWP - uCamPos);
         float sss = pow(max(dot(viewV, uKeyDir), 0.0), 3.5) * (1.0 - snowCap * 0.85) * uDay;
         totalEmissiveRadiance += ${sssColor} * sss * (1.0 - uOvercast * 0.7);`
      )
      .replace(
        "#include <lights_fragment_end>",
        `#include <lights_fragment_end>
         float tsh = terrainShadow(vWP + vec3(0., 1., 0.), uKeyDir);
         reflectedLight.directDiffuse *= tsh; reflectedLight.directSpecular *= tsh;`
      );
  };
  m.customProgramCacheKey = () => "antarctica-veg-foliage-v1-" + kind;
  return m;
}
