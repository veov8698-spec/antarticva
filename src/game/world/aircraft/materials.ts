import * as THREE from "three";
import { patchAtmosphere } from "../../render/atmosphere";
import * as T from "./textures";

const whitePixel = new Uint8Array([235, 240, 245, 255]);
const fallbackSnowTex = new THREE.DataTexture(whitePixel, 1, 1, THREE.RGBAFormat);
fallbackSnowTex.needsUpdate = true;

export interface AircraftEnvUniforms {
  uAirSnow: { value: number };
  uAirSnowTex: { value: THREE.Texture };
  uAirBreakF: { value: THREE.Vector3 };
  uAirBreakR: { value: THREE.Vector3 };
}

export function createAircraftEnv(snowTex?: THREE.Texture): AircraftEnvUniforms {
  return {
    uAirSnow: { value: 0 },
    uAirSnowTex: { value: snowTex ?? fallbackSnowTex },
    uAirBreakF: { value: new THREE.Vector3(144, 4, 5176.5) },
    uAirBreakR: { value: new THREE.Vector3(161.5, 4, 5174) },
  };
}

/** Injeta atmosfera, neve lateral/interna após a queda e reflexos polares do céu e sol. */
export function patchAircraftMat<M extends THREE.Material>(
  mat: M,
  env: AircraftEnvUniforms,
  airKind = 0, // 0=pintura ext, 1=metal/cromo, 2=vidro, 3=interior/cargas
  refl = 0.34,
  specPow = 48,
): M {
  if (!(mat instanceof THREE.MeshStandardMaterial) || mat.userData.atmosPatched) return mat;
  mat.userData.atmosPatched = true;
  mat.userData.airEnv = env;
  mat.userData.uAirKind = { value: airKind };
  mat.userData.uAirRefl = { value: refl };
  mat.userData.uAirSpecPow = { value: specPow };

  const prev = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey?.bind(mat);

  mat.onBeforeCompile = (shader, renderer) => {
    prev?.call(mat, shader, renderer);
    patchAtmosphere(shader);
    shader.uniforms.uAirSnow = env.uAirSnow;
    shader.uniforms.uAirSnowTex = env.uAirSnowTex;
    shader.uniforms.uAirBreakF = env.uAirBreakF;
    shader.uniforms.uAirBreakR = env.uAirBreakR;
    shader.uniforms.uAirKind = mat.userData.uAirKind;
    shader.uniforms.uAirRefl = mat.userData.uAirRefl;
    shader.uniforms.uAirSpecPow = mat.userData.uAirSpecPow;

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        /* glsl */ `#include <common>
        uniform float uAirSnow;
        uniform sampler2D uAirSnowTex;
        uniform vec3 uAirBreakF;
        uniform vec3 uAirBreakR;
        uniform float uAirKind;
        uniform float uAirRefl;
        uniform float uAirSpecPow;`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        /* glsl */ `#include <emissivemap_fragment>
        vec3 Nw = normalize(transpose(mat3(viewMatrix)) * normal);
        vec3 Vw = normalize(uCamPos - vWP);
        vec3 Rw = reflect(-Vw, Nw);
        Rw.y = max(Rw.y, 0.02);

        float dBreakF = length(vWP - uAirBreakF);
        float dBreakR = length(vWP - uAirBreakR);
        float dBreak = min(dBreakF, dBreakR);

        float snowCov = 0.0;
        if (uAirSnow > 0.005) {
          vec3 bw = abs(Nw); bw /= max(bw.x + bw.y + bw.z, 1e-4);
          vec3 snowSample = texture2D(uAirSnowTex, vWP.xz * 0.40).rgb * bw.y
                          + texture2D(uAirSnowTex, vWP.xy * 0.44).rgb * bw.z
                          + texture2D(uAirSnowTex, vWP.zy * 0.44).rgb * bw.x;
          vec2 nUv1 = vWP.xz * 0.72 + vec2(vWP.y * 0.65, -vWP.y * 0.35);
          vec2 nUv2 = vWP.xz * 2.35 + vec2(vWP.y * 1.85 + 3.1, -vWP.y * 1.45 + 7.4);
          float clump = fb3(nUv1) * 0.56 + fb3(nUv2) * 0.44;
          float windStreak = fb3(vec2(vWP.x * 1.25 - vWP.z * 0.85, vWP.y * 3.8));

          if (uAirKind < 2.5) {
            // Exterior: neve apenas na parte inferior encostada no solo e em poucas manchas/bordas esparsas, mantendo pintura e reflexos limpos
            float floorRef = min(uAirBreakF.y, uAirBreakR.y) - 0.55;
            float bottomContact = exp(-max(0.0, vWP.y - floorRef) * 0.85) * smoothstep(0.18, 0.65, clump + 0.18);
            float sparseEdge = smoothstep(0.45, 0.82, Nw.y) * smoothstep(0.62, 0.88, clump) * 0.45;
            float sideDust = (1.0 - abs(Nw.y)) * exp(-max(0.0, vWP.y - floorRef) * 0.65) * smoothstep(0.48, 0.84, windStreak * 0.55 + clump * 0.45);
            float maxCov = uAirKind > 1.5 ? 0.25 : 0.78;
            snowCov = clamp((bottomContact * 0.82 + sideDust * 0.48 + sparseEdge) * uAirSnow, 0.0, maxCov);
          } else {
            // Interior e caixas: apenas respingos leves de neve no piso e cantos próximos da abertura partida
            float doorDrift = exp(-dBreak * 0.34);
            float lowFloor = smoothstep(0.25, 0.85, Nw.y);
            float rawInt = doorDrift * lowFloor * smoothstep(0.42, 0.78, clump * 0.65 + windStreak * 0.35);
            snowCov = clamp(rawInt * 0.68 * uAirSnow, 0.0, 0.58);
          }

          vec3 snowColMix = mix(vec3(0.75, 0.82, 0.90), vec3(0.95, 0.97, 1.0), clamp(snowSample.g * 0.55 + clump * 0.45, 0.0, 1.0));
          diffuseColor.rgb = mix(diffuseColor.rgb, snowColMix, snowCov);
          roughnessFactor = mix(roughnessFactor, 0.90, snowCov);
          metalnessFactor = mix(metalnessFactor, 0.02, snowCov);
        }

        // Reflexo realista do céu antártico, montanhas e sol na pintura, metais e vidros
        if (uAirRefl > 0.005) {
          float NoV = max(dot(Nw, Vw), 0.0);
          float Fr = 0.05 + 0.95 * pow(1.0 - NoV, 4.2);
          vec3 skyR = skyReflect(Rw);
          float sunSpec = pow(max(dot(Rw, uKeyDir), 0.0), uAirSpecPow) * (0.45 + uAirRefl * 0.95) * uDay * (1.0 - uOvercast * 0.72);
          float gate = uAirKind > 2.5 ? exp(-dBreak * 0.28) : 1.0;
          vec3 tintRefl = mix(vec3(1.0), diffuseColor.rgb, clamp(metalnessFactor * 0.82, 0.0, 0.82));
          vec3 reflLight = (skyR * (0.30 + 0.70 * Fr) * tintRefl + uSunColor * sunSpec) * uAirRefl * gate * (1.0 - snowCov * 0.92);
          totalEmissiveRadiance += reflLight * (0.20 + 0.80 * (uDay * 0.9 + 0.1));
        }`,
      );
  };

  mat.customProgramCacheKey = () => `${prevKey ? prevKey() : ""}|air_atmos_refl_snow_v2`;
  return mat;
}

export function createMaterials(snowTex?: THREE.Texture) {
  const env = createAircraftEnv(snowTex);
  const std = (o: THREE.MeshStandardMaterialParameters, kind = 0, refl = 0.36, specPow = 52) =>
    patchAircraftMat(new THREE.MeshStandardMaterial(o), env, kind, refl, specPow);

  const fus = T.fuselageTextures();
  const yp = T.yellowPaintTextures();
  const metal = T.metalTextures();
  const dmetal = T.metalTextures("#6d7278");
  const wingT = T.wingTextures({ w: 1024, h: 4096, span: 19.8, chord: 1.98, blackFrom: 0.5, blackTo: 0.74, tipRed: 0.075, roundels: true, seed: 17, lowerBlack: true });
  const stabT = T.wingTextures({ w: 1024, h: 2048, span: 7.3, chord: 1.45, blackFrom: 0.5, blackTo: 1.0, tipRed: 0.07, roundels: false, seed: 29, lowerBlack: false });
  const fin = T.finTextures();
  const floor = T.floorTextures();
  const fabricBlue = T.fabricTextures("#3b4a63");
  const fabricOlive = T.fabricTextures("#565c3a");
  const fabricGrey = T.fabricTextures("#4b4d52");
  const wall = T.wallTexture();
  const tread = T.treadBump();
  const bladeTex = T.bladeTexture();
  const propDiscTex = T.propDiscTexture();

  const m = {
    env,
    // ---------- exterior ----------
    fus: std({ map: fus.map, bumpMap: fus.bump, bumpScale: 1.2, roughness: 0.30, metalness: 0.24 }, 0, 0.44, 58),
    fusInner: std({ map: wall, color: 0xffffff, roughness: 0.82, metalness: 0.04, side: THREE.BackSide }, 3, 0.08, 26),
    wing: std({ map: wingT.map, bumpMap: wingT.bump, bumpScale: 1.2, roughness: 0.30, metalness: 0.24 }, 0, 0.42, 56),
    stab: std({ map: stabT.map, bumpMap: stabT.bump, bumpScale: 1.2, roughness: 0.32, metalness: 0.22 }, 0, 0.40, 52),
    fin: std({ map: fin.map, bumpMap: fin.bump, bumpScale: 1.2, roughness: 0.30, metalness: 0.24 }, 0, 0.42, 56),
    yellow: std({ map: yp.map, bumpMap: yp.bump, bumpScale: 1.2, roughness: 0.30, metalness: 0.24 }, 0, 0.42, 54),
    yellowVC: std({ map: yp.map, bumpMap: yp.bump, bumpScale: 1.2, roughness: 0.30, metalness: 0.24, vertexColors: true }, 0, 0.42, 54),
    black: std({ color: 0x151515, roughness: 0.42, metalness: 0.18 }, 0, 0.30, 44),
    blackGloss: std({ color: 0x0c0c0d, roughness: 0.14, metalness: 0.55 }, 0, 0.68, 86),
    red: std({ color: 0xb3122a, roughness: 0.30, metalness: 0.22 }, 0, 0.44, 58),
    metal: std({ map: metal.map, bumpMap: metal.bump, bumpScale: 0.6, roughness: 0.24, metalness: 0.95 }, 1, 0.72, 92),
    darkMetal: std({ map: dmetal.map, bumpMap: dmetal.bump, bumpScale: 0.6, roughness: 0.36, metalness: 0.88 }, 1, 0.52, 72),
    charredMetal: std({ map: dmetal.map, bumpMap: dmetal.bump, bumpScale: 1.2, color: 0x262423, roughness: 0.86, metalness: 0.42, side: THREE.DoubleSide }, 1, 0.14, 24),
    chrome: std({ color: 0xe3e6ea, roughness: 0.08, metalness: 1.0 }, 1, 0.95, 130),
    rubber: std({ map: T.rubberTex(), bumpMap: tread, bumpScale: 2.5, roughness: 0.92, metalness: 0 }, 0, 0.06, 20),
    glass: std({ color: 0x0b1c28, roughness: 0.04, metalness: 0.78, transparent: true, opacity: 0.54 }, 2, 0.96, 145),
    frame: std({ color: 0x1a1b1d, roughness: 0.36, metalness: 0.68 }, 1, 0.42, 64),
    bladeL: std({ map: bladeTex, roughness: 0.30, metalness: 0.45, side: THREE.DoubleSide }, 1, 0.48, 72),
    bladeR: std({ map: bladeTex, roughness: 0.30, metalness: 0.45, side: THREE.DoubleSide }, 1, 0.48, 72),
    spinner: std({ color: 0x111112, roughness: 0.14, metalness: 0.78 }, 1, 0.74, 96),
    discL: new THREE.MeshBasicMaterial({ map: propDiscTex, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }),
    discR: new THREE.MeshBasicMaterial({ map: propDiscTex, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }),
    navRed: std({ color: 0x550000, emissive: 0xff1010, emissiveIntensity: 0.1, roughness: 0.2 }, 1, 0.5, 90),
    navGreen: std({ color: 0x003300, emissive: 0x10ff30, emissiveIntensity: 0.1, roughness: 0.2 }, 1, 0.5, 90),
    white: std({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.0, roughness: 0.2 }, 1, 0.5, 90),
    beacon: std({ color: 0x660000, emissive: 0xff0000, emissiveIntensity: 0.1, roughness: 0.2, transparent: true, opacity: 0.95 }, 2, 0.6, 90),

    // ---------- interior ----------
    floor: std({ map: floor.map, bumpMap: floor.bump, bumpScale: 3, roughness: 0.42, metalness: 0.82 }, 3, 0.18, 42),
    seatBlue: std({ map: fabricBlue.map, bumpMap: fabricBlue.bump, bumpScale: 1, roughness: 0.95 }, 3, 0.02, 16),
    seatOlive: std({ map: fabricOlive.map, bumpMap: fabricOlive.bump, bumpScale: 1, roughness: 0.95 }, 3, 0.02, 16),
    seatGrey: std({ map: fabricGrey.map, bumpMap: fabricGrey.bump, bumpScale: 1, roughness: 0.95 }, 3, 0.02, 16),
    plastic: std({ color: 0x232426, roughness: 0.52, metalness: 0.15 }, 3, 0.10, 32),
    plasticLight: std({ color: 0xb9b6a8, roughness: 0.62, metalness: 0.06 }, 3, 0.08, 28),
    panel: std({ map: T.instrumentPanelTexture(), roughness: 0.42, metalness: 0.18 }, 3, 0.14, 38),
    overhead: std({ map: T.overheadPanelTexture(), roughness: 0.48, metalness: 0.16 }, 3, 0.10, 32),
    orange: std({ color: 0xe8631a, roughness: 0.65, metalness: 0.04 }, 3, 0.06, 24),
    olive: std({ color: 0x4a5230, roughness: 0.78, metalness: 0.02 }, 3, 0.04, 20),
    tan: std({ color: 0xa88e5e, roughness: 0.85 }, 3, 0.03, 18),
    leather: std({ color: 0x4a2a16, roughness: 0.65 }, 3, 0.06, 24),
    steel: std({ color: 0xc8ccd0, roughness: 0.18, metalness: 0.95 }, 3, 0.45, 76),
    rope: std({ color: 0xc8b68a, roughness: 0.95 }, 3, 0.02, 16),
    strap: std({ color: 0x232323, roughness: 0.8 }, 3, 0.03, 18),
    ceilLight: std({ color: 0xffffff, emissive: 0xfff2d0, emissiveIntensity: 0.0, roughness: 0.35 }, 3, 0.18, 40),
    wood: std({ map: T.woodTexture(), roughness: 0.78 }, 3, 0.04, 20),
    woodDark: std({ map: T.woodTexture("#6f4a2a"), roughness: 0.78 }, 3, 0.04, 20),
    net: std({ map: T.netTexture(), transparent: true, side: THREE.DoubleSide, roughness: 0.9 }, 3, 0.02, 16),
    screen: std({ color: 0x07140a, emissive: 0x1a6a30, emissiveIntensity: 0.4, roughness: 0.18 }, 3, 0.36, 80),
  };

  return m;
}
export type Mats = ReturnType<typeof createMaterials>;
