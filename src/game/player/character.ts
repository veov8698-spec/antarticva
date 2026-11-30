// PERSONAGEM 3D ARTICULADO — novo explorador otimizado (150 mil triângulos, 66 ossos, PBR 2K)
// + rig completo transferido do explorador original e retargeting universal de animações Mixamo
// + neve direcional, ocultação da cabeça em 1ª pessoa, vapor da boca e mãos abertas relaxadas.
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { FBXLoader } from "three/examples/jsm/loaders/FBXLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import type { TextureLibrary } from "../render/textures";
import { patchAtmosphere } from "../render/atmosphere";
import { clamp, lerp } from "../core/noise";

import explorerUrl from "../../assets/character/explorer_new.glb";
import idleAnimData from "../../assets/character/locomotion/idle.anim.json";
import injuredIdleUrl from "../../assets/character/locomotion/injured_idle.fbx";
import walkingUrl from "../../assets/character/locomotion/walking.fbx";
import runningUrl from "../../assets/character/locomotion/running.fbx";
import jumpUrl from "../../assets/character/locomotion/jump.fbx";
import strafeLUrl from "../../assets/character/locomotion/left_strafe.fbx";
import strafeWalkLUrl from "../../assets/character/locomotion/left_strafe_walking.fbx";
import strafeRUrl from "../../assets/character/locomotion/right_strafe.fbx";
import strafeWalkRUrl from "../../assets/character/locomotion/right_strafe_walking.fbx";
import turnLUrl from "../../assets/character/locomotion/left_turn.fbx";
import turnRUrl from "../../assets/character/locomotion/right_turn.fbx";

// Descobre automaticamente clipes extras do Mixamo adicionados em assets/character/locomotion/*.fbx
const EXTRA_LOCO_GLOB = import.meta.glob("../../assets/character/locomotion/*.fbx", {
  eager: true,
  import: "default",
}) as Record<string, string>;

const pickOptionalClip = (patterns: string[]): string | undefined => {
  for (const [p, url] of Object.entries(EXTRA_LOCO_GLOB)) {
    const fn = p.toLowerCase().split("/").pop() ?? "";
    if (patterns.some((k) => fn.includes(k))) return url;
  }
  return undefined;
};

export type LocoState =
  | "idle"
  | "injuredIdle"
  | "walk"
  | "walkBack"
  | "injuredWalk"
  | "run"
  | "runBack"
  | "injuredRun"
  | "strafeL"
  | "strafeWalkL"
  | "strafeR"
  | "strafeWalkR"
  | "turnL"
  | "turnR"
  | "jump"
  | "runJump"
  | "gather"
  | "climb";

// Altura nativa do personagem integrado = 1.78m (+Z frente, +Y cima, +X esquerda)
const CHAR_SCALE = 1.0;

export interface CharacterMotion {
  state: LocoState;
  speed: number;
  sink: number;
  onGround: boolean;
  swim: boolean;
  crouch: boolean;
  climbing: boolean;
  climbSpeed: number;
  gatherT: number; // 0..1 progresso da animação de coleta
  suitSnow: number; // 0..1 neve acumulada nas botas/pernas
  suitWindSnow: number; // 0..1 neve soprada pela ventania no tronco, ombros e mochila
  suitWet: number; // 0..1 umidade na barra/botas
  injured: number; // 0..1 intensidade dos ferimentos pós-queda
  lookPitch: number;
  slopeFwd: number;
  slopeRight: number;
}

interface RestBoneMaps {
  world: Map<string, THREE.Quaternion>;
  parentWorld: Map<string, THREE.Quaternion>;
  boneByKey: Map<string, THREE.Bone>;
  hipRestPos: THREE.Vector3;
  hipWorldY: number;
  hipParentWorldInvQ: THREE.Quaternion;
}

interface SourceTrackData {
  name: string;
  type: "q" | "v";
  times: Float32Array | number[];
  values: Float32Array | number[];
}

interface SourceRetargetInput {
  duration: number;
  world: Map<string, THREE.Quaternion>;
  parentWorld: Map<string, THREE.Quaternion>;
  hipWorldPos: THREE.Vector3;
  hipParentMatrix: THREE.Matrix4;
  hipParentQuat: THREE.Quaternion;
  tracks: SourceTrackData[];
}

const normBoneKey = (name: string) => name.replace(/^mixamorig\d*:?/, "");

// Direções anatômicas de T-Pose pura no espaço nativo do explorer.glb (+Z frente, +Y cima, +X esquerda)
const IDEAL_LIMB_DIR: Record<string, THREE.Vector3> = {
  LeftUpLeg: new THREE.Vector3(0, -1, 0),
  LeftLeg: new THREE.Vector3(0, -1, 0),
  RightUpLeg: new THREE.Vector3(0, -1, 0),
  RightLeg: new THREE.Vector3(0, -1, 0),
  LeftFoot: new THREE.Vector3(0, -0.632, 0.775),
  RightFoot: new THREE.Vector3(0, -0.632, 0.775),
  LeftArm: new THREE.Vector3(1, 0, 0),
  LeftForeArm: new THREE.Vector3(1, 0, 0),
  RightArm: new THREE.Vector3(-1, 0, 0),
  RightForeArm: new THREE.Vector3(-1, 0, 0),
};
const LIMB_CHILD: Record<string, string> = {
  LeftUpLeg: "LeftLeg",
  LeftLeg: "LeftFoot",
  LeftFoot: "LeftToeBase",
  RightUpLeg: "RightLeg",
  RightLeg: "RightFoot",
  RightFoot: "RightToeBase",
  LeftArm: "LeftForeArm",
  LeftForeArm: "LeftHand",
  RightArm: "RightForeArm",
  RightForeArm: "RightHand",
};

function captureRestPose(root: THREE.Object3D): RestBoneMaps {
  root.updateMatrixWorld(true);
  const world = new Map<string, THREE.Quaternion>();
  const parentWorld = new Map<string, THREE.Quaternion>();
  const boneByKey = new Map<string, THREE.Bone>();
  const hipRestPos = new THREE.Vector3();
  const hipWorldPos = new THREE.Vector3();
  const hipParentWorldInvQ = new THREE.Quaternion();

  root.traverse((o) => {
    if (!(o as THREE.Bone).isBone) return;
    const bone = o as THREE.Bone;
    boneByKey.set(normBoneKey(bone.name), bone);
  });

  const p0 = new THREE.Vector3();
  const p1 = new THREE.Vector3();
  const actualDir = new THREE.Vector3();
  const idealNorm = new THREE.Vector3();

  for (const [key, bone] of boneByKey) {
    const wq = new THREE.Quaternion();
    bone.getWorldQuaternion(wq);

    const ideal = IDEAL_LIMB_DIR[key];
    const childKey = LIMB_CHILD[key];
    const child = childKey ? boneByKey.get(childKey) : undefined;
    if (ideal && child) {
      bone.getWorldPosition(p0);
      child.getWorldPosition(p1);
      actualDir.subVectors(p1, p0).normalize();
      idealNorm.copy(ideal).normalize();
      wq.premultiply(new THREE.Quaternion().setFromUnitVectors(actualDir, idealNorm));
    }
    world.set(key, wq);

    if (key === "Hips") {
      hipRestPos.copy(bone.position);
      bone.getWorldPosition(hipWorldPos);
      if (bone.parent) {
        bone.parent.getWorldQuaternion(hipParentWorldInvQ);
        hipParentWorldInvQ.invert();
      }
    }
  }

  for (const [key, bone] of boneByKey) {
    const parentKey = bone.parent && (bone.parent as THREE.Bone).isBone ? normBoneKey(bone.parent.name) : null;
    if (parentKey && world.has(parentKey)) {
      parentWorld.set(key, world.get(parentKey)!.clone());
    } else {
      const pq = new THREE.Quaternion();
      bone.parent?.getWorldQuaternion(pq);
      parentWorld.set(key, pq);
    }
  }

  return { world, parentWorld, boneByKey, hipRestPos, hipWorldY: hipWorldPos.y || 0.97, hipParentWorldInvQ };
}

function buildSourceFromObject(srcRoot: THREE.Object3D, srcClip: THREE.AnimationClip): SourceRetargetInput {
  srcRoot.updateMatrixWorld(true);
  const world = new Map<string, THREE.Quaternion>();
  const parentWorld = new Map<string, THREE.Quaternion>();
  const hipWorldPos = new THREE.Vector3(0, 1, 0);
  const hipParentMatrix = new THREE.Matrix4();
  const hipParentQuat = new THREE.Quaternion();
  const boneByKey = new Map<string, THREE.Bone>();

  srcRoot.traverse((o) => {
    if ((o as THREE.Bone).isBone) boneByKey.set(normBoneKey(o.name), o as THREE.Bone);
  });

  for (const [key, bone] of boneByKey) {
    const wq = new THREE.Quaternion();
    bone.getWorldQuaternion(wq);
    world.set(key, wq);
    if (key === "Hips") {
      bone.getWorldPosition(hipWorldPos);
      if (bone.parent) {
        hipParentMatrix.copy(bone.parent.matrixWorld);
        bone.parent.getWorldQuaternion(hipParentQuat);
      }
    }
  }

  for (const [key, bone] of boneByKey) {
    const parentKey = bone.parent && (bone.parent as THREE.Bone).isBone ? normBoneKey(bone.parent.name) : null;
    if (parentKey && world.has(parentKey)) {
      parentWorld.set(key, world.get(parentKey)!.clone());
    } else {
      const pq = new THREE.Quaternion();
      bone.parent?.getWorldQuaternion(pq);
      parentWorld.set(key, pq);
    }
  }

  const tracks: SourceTrackData[] = srcClip.tracks.map((t) => ({
    name: t.name,
    type: t instanceof THREE.QuaternionKeyframeTrack ? "q" : "v",
    times: t.times,
    values: t.values,
  }));

  return { duration: srcClip.duration, world, parentWorld, hipWorldPos, hipParentMatrix, hipParentQuat, tracks };
}

function buildSourceFromJson(data: typeof idleAnimData): SourceRetargetInput {
  const world = new Map<string, THREE.Quaternion>();
  const parentWorld = new Map<string, THREE.Quaternion>();
  for (const [k, q] of Object.entries(data.world)) world.set(k, new THREE.Quaternion(q[0], q[1], q[2], q[3]));
  for (const [k, q] of Object.entries(data.parentWorld)) parentWorld.set(k, new THREE.Quaternion(q[0], q[1], q[2], q[3]));

  const hipWorldPos = new THREE.Vector3(data.hipWorldPos[0], data.hipWorldPos[1], data.hipWorldPos[2]);
  const hipParentMatrix = new THREE.Matrix4().fromArray(data.hipParentElems);
  const hipParentQuat = new THREE.Quaternion().copy(parentWorld.get("Hips") ?? new THREE.Quaternion());
  const tracks: SourceTrackData[] = data.tracks.map((t) => ({
    name: t.name,
    type: t.type === "q" ? "q" : "v",
    times: t.times,
    values: t.values,
  }));
  return { duration: data.duration, world, parentWorld, hipWorldPos, hipParentMatrix, hipParentQuat, tracks };
}

/** Retarget direto Mixamo/GLB/FBX (+Z) -> explorer.glb (+Z) convertendo offset vertical do Hips via pai da Armature. */
function retargetFromSource(
  src: SourceRetargetInput,
  dst: RestBoneMaps,
  name: string,
  options: { stripTurnYaw?: boolean; keepJumpLift?: boolean; keepInPlaceSway?: boolean } = {}
): THREE.AnimationClip {
  const srcHipWorldY = src.hipWorldPos.y || 1;
  const hipScale = (dst.hipWorldY || 0.97) / srcHipWorldY;
  const newTracks: THREE.KeyframeTrack[] = [];

  const qTmp = new THREE.Quaternion();
  const qWorldTmp = new THREE.Quaternion();
  const qRes = new THREE.Quaternion();
  const qUnspin = new THREE.Quaternion();
  const qHipParentInv = src.hipParentQuat.clone().invert();
  const eTmp = new THREE.Euler(0, 0, 0, "YXZ");
  const upAxis = new THREE.Vector3(0, 1, 0);
  const wp = new THREE.Vector3();
  const worldDelta = new THREE.Vector3();

  for (const track of src.tracks) {
    const dot = track.name.indexOf(".");
    if (dot < 0) continue;
    const rawBone = track.name.slice(0, dot);
    const prop = track.name.slice(dot + 1);
    const key = normBoneKey(rawBone);
    const dstBone = dst.boneByKey.get(key);
    if (!dstBone) continue;

    if (prop === "quaternion" && track.type === "q") {
      const wDstP = dst.parentWorld.get(key);
      const wDstB = dst.world.get(key);
      const wSrcP = src.parentWorld.get(key);
      const wSrcB = src.world.get(key);
      if (!wDstP || !wDstB || !wSrcP || !wSrcB) continue;

      const pre = wDstP.clone().invert().multiply(wSrcP);
      const post = wSrcB.clone().invert().multiply(wDstB);

      const vals = new Float32Array(track.values.length);
      for (let i = 0; i < track.values.length; i += 4) {
        qTmp.fromArray(track.values, i);
        if (options.stripTurnYaw && key === "Hips") {
          qWorldTmp.copy(src.hipParentQuat).multiply(qTmp);
          eTmp.setFromQuaternion(qWorldTmp, "YXZ");
          qUnspin.setFromAxisAngle(upAxis, -eTmp.y);
          qWorldTmp.premultiply(qUnspin);
          qTmp.copy(qHipParentInv).multiply(qWorldTmp);
        }
        qRes.copy(pre).multiply(qTmp).multiply(post);
        vals[i] = qRes.x;
        vals[i + 1] = qRes.y;
        vals[i + 2] = qRes.z;
        vals[i + 3] = qRes.w;
      }
      newTracks.push(new THREE.QuaternionKeyframeTrack(`${dstBone.name}.quaternion`, track.times.slice(), vals));
    } else if (prop === "position" && key === "Hips" && track.type === "v") {
      const vals = new Float32Array(track.values.length);
      for (let i = 0; i < track.values.length; i += 3) {
        wp.set(track.values[i], track.values[i + 1], track.values[i + 2]).applyMatrix4(src.hipParentMatrix);
        const dxW = options.keepInPlaceSway ? (wp.x - src.hipWorldPos.x) * hipScale : 0;
        const rawDy = (wp.y - srcHipWorldY) * hipScale;
        const dyW = options.keepJumpLift ? rawDy * 0.45 : rawDy;
        const dzW = options.keepInPlaceSway ? (wp.z - src.hipWorldPos.z) * hipScale : 0;
        worldDelta.set(dxW, dyW, dzW).applyQuaternion(dst.hipParentWorldInvQ);
        vals[i] = dst.hipRestPos.x + worldDelta.x;
        vals[i + 1] = dst.hipRestPos.y + worldDelta.y;
        vals[i + 2] = dst.hipRestPos.z + worldDelta.z;
      }
      newTracks.push(new THREE.VectorKeyframeTrack(`${dstBone.name}.position`, track.times.slice(), vals));
    }
  }

  return new THREE.AnimationClip(name, src.duration, newTracks);
}

/** Injeta acúmulo direcional de neve pelo vento + umidade e preserva textura PBR/rosto do explorador. */
function enhanceCharacterMaterial(
  mat: THREE.MeshStandardMaterial,
  snowTex: THREE.Texture,
  uniforms: {
    uSuitSnow: { value: number };
    uSuitWindSnow: { value: number };
    uSuitWet: { value: number };
    uSuitWindDir: { value: THREE.Vector2 };
    uCharTime: { value: number };
    uCharBlink: { value: number };
  }
) {
  mat.side = THREE.FrontSide;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSuitSnow = uniforms.uSuitSnow;
    shader.uniforms.uSuitWindSnow = uniforms.uSuitWindSnow;
    shader.uniforms.uSuitWet = uniforms.uSuitWet;
    shader.uniforms.uSuitSnowTex = { value: snowTex };
    shader.uniforms.uSuitWindDir = uniforms.uSuitWindDir;
    shader.uniforms.uCharTime = uniforms.uCharTime;
    shader.uniforms.uCharBlink = uniforms.uCharBlink;
    patchAtmosphere(shader);

    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vSuitPos;
        varying vec3 vSuitWPos;
        varying vec3 vSuitWrm;`
      )
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
        vSuitPos = position;
        vSuitWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vSuitWrm = normalize(mat3(modelMatrix) * objectNormal);`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform float uSuitSnow;
        uniform float uSuitWindSnow;
        uniform float uSuitWet;
        uniform sampler2D uSuitSnowTex;
        uniform vec2 uSuitWindDir;
        uniform float uCharTime;
        uniform float uCharBlink;
        varying vec3 vSuitPos;
        varying vec3 vSuitWPos;
        varying vec3 vSuitWrm;
        float h2s(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453123); }
        float ns2(vec2 p){ vec2 i=floor(p),f=fract(p); vec2 u=f*f*(3.0-2.0*f);
          return mix(mix(h2s(i),h2s(i+vec2(1,0)),u.x),mix(h2s(i+vec2(0,1)),h2s(i+vec2(1,1)),u.x),u.y); }
        float suitFbm3(vec2 p){ float s=0.0,a=0.5; for(int i=0;i<3;i++){ s+=a*ns2(p); p*=2.03; a*=0.5; } return s; }`
      )
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
        vec3 wnS = normalize(vSuitWrm);
        float h = vSuitPos.y;
        float clothMask = 1.0 - smoothstep(1.48, 1.56, h) * smoothstep(-0.02, 0.08, vSuitPos.z);

        // Micro-trama de tecido tático + variação granular contra aspecto liso artificial
        float microWeave = sin(vSuitPos.x * 260.0 + vSuitPos.y * 80.0) * sin(vSuitPos.y * 260.0 + vSuitPos.z * 80.0);
        float fineGrain = suitFbm3(vSuitPos.xy * 42.0 + vSuitPos.z * 18.0);
        float coarseWear = suitFbm3(vSuitPos.xy * 11.5 - vSuitPos.z * 7.5);
        diffuseColor.rgb *= mix(1.0, (0.88 + 0.22 * fineGrain) * (0.94 + 0.12 * coarseWear) + microWeave * 0.035, clothMask);

        float bootZone = 1.0 - smoothstep(0.18, 0.56, h);
        float cuffSplash = smoothstep(0.08, 0.25, h) * (1.0 - smoothstep(0.55, 0.92, h)) * 0.45;
        float upperZone = smoothstep(0.95, 1.48, h) * clamp(wnS.y * 0.85 + 0.35, 0.0, 1.0);
        float chestBack = smoothstep(1.02, 1.50, h) * smoothstep(0.15, 0.85, abs(wnS.y) * 0.45 + 0.45);
        float windHit = max(0.0, dot(normalize(wnS.xz + vec2(1e-5)), normalize(uSuitWindDir)));
        float windZone = (upperZone * 0.82 + chestBack * 0.58) * (0.28 + 0.95 * pow(windHit, 1.35));

        vec2 sUv = vSuitWPos.xz * 2.4 + vec2(vSuitPos.y * 1.1, vSuitPos.x * 1.3);
        float snowDetail = suitFbm3(sUv * 2.3);
        float windStreaks = suitFbm3(vec2(vSuitPos.y * 5.2 + vSuitWPos.x * 1.8, vSuitPos.z * 6.0));
        vec3 snowSample = texture2D(uSuitSnowTex, vSuitWPos.xz * 0.55 + vSuitPos.xy * 0.7).rgb;

        // Geada e flocos de neve aderidos especificamente à barba e ao cabelo (mantendo olhos nítidos)
        float beardZone = smoothstep(1.48, 1.525, h) * (1.0 - smoothstep(1.585, 1.615, h)) * smoothstep(0.035, 0.085, vSuitPos.z) * (1.0 - smoothstep(0.075, 0.115, abs(vSuitPos.x)));
        float hairZone = smoothstep(1.645, 1.685, h) * (1.0 - smoothstep(0.095, 0.145, abs(vSuitPos.x)));
        float eyeSafe = smoothstep(1.630, 1.638, h) * (1.0 - smoothstep(1.662, 1.670, h)) * smoothstep(0.04, 0.09, vSuitPos.z);
        float flakeTex = suitFbm3(vSuitPos.xy * 38.0 + vSuitPos.z * 26.0);
        float microIce = suitFbm3(vSuitPos.xy * 95.0);
        float beardFrost = beardZone * smoothstep(0.38, 0.74, flakeTex * 0.65 + microIce * 0.35 + 0.16 * uSuitWindSnow) * max(0.58, uSuitWindSnow) * 0.86;
        float hairFrost = hairZone * smoothstep(0.42, 0.78, flakeTex * 0.6 + snowDetail * 0.4 + 0.16 * uSuitWindSnow) * max(0.55, uSuitWindSnow) * 0.80;
        float faceBaseShield = smoothstep(1.48, 1.55, h) * smoothstep(-0.01, 0.08, vSuitPos.z) * (1.0 - smoothstep(1.66, 1.72, h));

        // Piscar realista das pálpebras sobre os globos oculares (coord exata y=1.650, |x|=0.016..0.045, z>0.165)
        float eyeBoxX = smoothstep(0.014, 0.020, abs(vSuitPos.x)) * (1.0 - smoothstep(0.041, 0.048, abs(vSuitPos.x)));
        float eyeBoxZ = smoothstep(0.162, 0.178, vSuitPos.z);
        float eyeDy = vSuitPos.y - 1.650;
        float lidOpenSpan = 0.0086 * max(0.0, 1.0 - clamp(uCharBlink, 0.0, 1.0));
        float inEyeSlit = smoothstep(0.0115, 0.0065, abs(eyeDy)) * eyeBoxX * eyeBoxZ;
        float lidMask = inEyeSlit * smoothstep(lidOpenSpan - 0.0015, lidOpenSpan + 0.0015, abs(eyeDy)) * clamp(uCharBlink * 1.4, 0.0, 1.0);
        vec3 eyelidCol = vec3(0.47, 0.34, 0.31) * (0.82 + 0.24 * fineGrain);
        float lashLine = smoothstep(0.0019, 0.0002, abs(vSuitPos.y - 1.6485)) * smoothstep(0.62, 0.94, uCharBlink) * eyeBoxX * eyeBoxZ;
        eyelidCol = mix(eyelidCol, vec3(0.10, 0.07, 0.07), lashLine * 0.78);
        diffuseColor.rgb = mix(diffuseColor.rgb, eyelidCol, lidMask);

        float bootSnow = clamp((bootZone * 0.9 + cuffSplash) * smoothstep(0.32, 0.75, snowDetail + uSuitSnow * 0.48) * uSuitSnow * 1.25, 0.0, 0.85);
        float bodySnow = clamp(windZone * smoothstep(0.42, 0.80, windStreaks * 0.6 + snowDetail * 0.4 + uSuitWindSnow * 0.28) * uSuitWindSnow * 0.78, 0.0, 0.44);
        float snowMask = max(max(bootSnow, bodySnow) * (1.0 - faceBaseShield * 0.90), max(beardFrost, hairFrost)) * (1.0 - eyeSafe * 0.94);
        float wetMask = clamp(bootZone * 0.85 * uSuitWet * (1.0 - snowMask * 0.7), 0.0, 0.72);

        diffuseColor.rgb *= mix(1.0, 0.52, wetMask);
        vec3 packSnowCol = mix(vec3(0.86, 0.91, 0.97), snowSample * 1.05 + vec3(0.18), 0.55);
        diffuseColor.rgb = mix(diffuseColor.rgb, packSnowCol, snowMask);`
      )
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
        float weaveBumpX = suitFbm3(vSuitPos.xy * 55.0 + vec2(0.08, 0.0)) - suitFbm3(vSuitPos.xy * 55.0 - vec2(0.08, 0.0));
        float weaveBumpY = suitFbm3(vSuitPos.yz * 55.0 + vec2(0.08, 0.0)) - suitFbm3(vSuitPos.yz * 55.0 - vec2(0.08, 0.0));
        vec3 microPert = vec3(weaveBumpX, weaveBumpY, 0.0) * 1.45 * clothMask * (1.0 - snowMask * 0.65);
        normal = normalize(normal + (viewMatrix * vec4(microPert, 0.0)).xyz);`
      )
      .replace(
        "#include <metalnessmap_fragment>",
        `#include <metalnessmap_fragment>
        // Elimina brilho artificial liso no tecido mantendo metais técnicos e micro-cristais com pontos sutis de brilho
        float metalHardware = smoothstep(0.22, 0.58, metalnessFactor);
        float iceSparkCell = h2s(floor(vSuitPos.xy * 138.0 + vSuitPos.z * 112.0));
        float clothGlintMask = step(0.985, iceSparkCell) * smoothstep(0.45, 1.48, h) * (1.0 - faceBaseShield * 0.95);
        float hwTrimGlint = step(0.92, h2s(floor(vSuitPos.xy * 85.0))) * metalHardware;
        float charGlintWave = pow(max(0.0, sin(uCharTime * 3.4 + iceSparkCell * 110.0 + dot(vSuitWPos.xz, vec2(1.7, 2.3)))), 7.0);
        float suitGlint = max(clothGlintMask * (0.28 + 0.72 * charGlintWave), hwTrimGlint * 0.45);
        roughnessFactor = mix(max(roughnessFactor, 0.72 + fineGrain * 0.22), 0.14, clamp(metalHardware + suitGlint, 0.0, 1.0));
        roughnessFactor = mix(roughnessFactor, 0.28, wetMask);
        roughnessFactor = mix(roughnessFactor, 0.94, snowMask);
        roughnessFactor = mix(roughnessFactor, 0.64, lidMask);`
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        totalEmissiveRadiance += mix(vec3(0.45, 0.65, 0.92), vec3(0.85, 0.94, 1.0), metalHardware) * suitGlint * 0.34;`
      );
  };
  mat.customProgramCacheKey = () => "explorer_snow_pbr_v3";
  mat.needsUpdate = true;
}

export class SnowCharacter {
  root = new THREE.Group();
  private leanGroup = new THREE.Group();
  private pivot = new THREE.Group();
  private mixer: THREE.AnimationMixer | null = null;
  private actions = new Map<LocoState, THREE.AnimationAction>();
  private weights = new Map<LocoState, number>();
  private characterMeshes: THREE.Mesh[] = [];
  private headBone: THREE.Bone | null = null;
  private hipsBone: THREE.Bone | null = null;
  private spineBone: THREE.Bone | null = null;
  private spine1Bone: THREE.Bone | null = null;
  private spine2Bone: THREE.Bone | null = null;
  private leftArmBone: THREE.Bone | null = null;
  private leftForeArmBone: THREE.Bone | null = null;
  private rightArmBone: THREE.Bone | null = null;
  private rightForeArmBone: THREE.Bone | null = null;
  private rightHandBone: THREE.Bone | null = null;
  private leftUpLegBone: THREE.Bone | null = null;
  private leftLegBone: THREE.Bone | null = null;
  private rightUpLegBone: THREE.Bone | null = null;
  private rightLegBone: THREE.Bone | null = null;
  private leftFootBone: THREE.Bone | null = null;
  private rightFootBone: THREE.Bone | null = null;
  private fingerCurls: { bone: THREE.Bone; q: THREE.Quaternion; weight: number }[] = [];
  private suitRoot: THREE.Object3D | null = null;
  private headVisible = true;
  private blinkWait = 2.4;
  private blinkProg = -1;
  private blinkDouble = false;

  private tmpParentQ = new THREE.Quaternion();
  private tmpSuitQ = new THREE.Quaternion();
  private tmpSuitInvQ = new THREE.Quaternion();
  private tmpDeltaQ = new THREE.Quaternion();
  private tmpFlareQ = new THREE.Quaternion();
  private tmpEuler = new THREE.Euler(0, 0, 0, "YXZ");
  private tmpHeadTiltQ = new THREE.Quaternion();
  private tmpHeadTiltAxis = new THREE.Vector3(1, 0, 0);

  // Offset local no osso Head (+Y topo da cabeça, +Z frente do rosto)
  private mouthLocalPos = new THREE.Vector3(0.0, 0.04, 0.115);
  private mouthLocalDir = new THREE.Vector3(0.0, -0.05, 1.0).normalize();

  private uniforms = {
    uSuitSnow: { value: 0 },
    uSuitWindSnow: { value: 0 },
    uSuitWet: { value: 0 },
    uSuitWindDir: { value: new THREE.Vector2(1, 0) },
    uCharTime: { value: 0 },
    uCharBlink: { value: 0 },
  };
  private smoothSink = 0;
  private smoothCrouch = 0;
  private limpPhase = 0;
  private climbPhase = 0;
  private charClock = 0;
  private ready = false;

  constructor() {
    this.root.name = "PolarExplorerRoot";
    this.leanGroup.rotation.order = "YXZ";
    this.pivot.scale.setScalar(CHAR_SCALE);
    // O personagem olha para +Z; +PI no eixo Y gira +Z -> -Z (frente do Player com yaw = 0)
    this.pivot.rotation.y = Math.PI;
    this.leanGroup.add(this.pivot);
    this.root.add(this.leanGroup);
  }

  async load(textures: TextureLibrary, onProgress?: (p: number) => void) {
    await MeshoptDecoder.ready;
    const gltfLoader = new GLTFLoader();
    gltfLoader.setMeshoptDecoder(MeshoptDecoder);
    const fbxLoader = new FBXLoader();

    onProgress?.(0.05);
    const explorerGltf = await gltfLoader.loadAsync(explorerUrl);
    onProgress?.(0.35);

    const suitRoot = explorerGltf.scene;
    const dstRest = captureRestPose(suitRoot);

    const enhancedMats = new Set<THREE.Material>();
    this.characterMeshes = [];
    suitRoot.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        const mesh = o as THREE.Mesh;
        this.characterMeshes.push(mesh);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        // SkinnedMesh usa boundingSphere própria no r187. Define-a uma única vez
        // com margem para os clipes, sem recomputar 150k vértices por frame.
        if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) {
          const skinned = mesh as THREE.SkinnedMesh;
          skinned.computeBoundingSphere();
          if (skinned.boundingSphere) skinned.boundingSphere.radius += 0.65;
        } else {
          mesh.geometry.computeBoundingSphere();
          if (mesh.geometry.boundingSphere) mesh.geometry.boundingSphere.radius += 0.65;
        }
        mesh.frustumCulled = true;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        const nextMats = mats.map((m) => {
          const std = (m as THREE.MeshStandardMaterial).clone();
          if (std.normalMap) std.normalScale = new THREE.Vector2(1.25, 1.25);
          std.roughness = 1.0;
          if (!enhancedMats.has(std)) {
            enhancedMats.add(std);
            enhanceCharacterMaterial(std, textures.snowCol, this.uniforms);
          }
          return std;
        });
        mesh.material = Array.isArray(mesh.material) ? nextMats : nextMats[0];
      }
    });

    this.headBone = dstRest.boneByKey.get("Head") ?? null;
    this.hipsBone = dstRest.boneByKey.get("Hips") ?? null;
    this.spineBone = dstRest.boneByKey.get("Spine") ?? null;
    this.spine1Bone = dstRest.boneByKey.get("Spine1") ?? null;
    this.spine2Bone = dstRest.boneByKey.get("Spine2") ?? null;
    this.leftArmBone = dstRest.boneByKey.get("LeftArm") ?? null;
    this.leftForeArmBone = dstRest.boneByKey.get("LeftForeArm") ?? null;
    this.rightArmBone = dstRest.boneByKey.get("RightArm") ?? null;
    this.rightForeArmBone = dstRest.boneByKey.get("RightForeArm") ?? null;
    this.rightHandBone = dstRest.boneByKey.get("RightHand") ?? null;
    this.leftUpLegBone = dstRest.boneByKey.get("LeftUpLeg") ?? null;
    this.leftLegBone = dstRest.boneByKey.get("LeftLeg") ?? null;
    this.rightUpLegBone = dstRest.boneByKey.get("RightUpLeg") ?? null;
    this.rightLegBone = dstRest.boneByKey.get("RightLeg") ?? null;
    this.leftFootBone = dstRest.boneByKey.get("LeftToeBase") ?? dstRest.boneByKey.get("LeftFoot") ?? null;
    this.rightFootBone = dstRest.boneByKey.get("RightToeBase") ?? dstRest.boneByKey.get("RightFoot") ?? null;
    this.fingerCurls = [];
    const eTmp = new THREE.Euler();
    const addFingerCurl = (key: string, rx: number, ry: number, rz: number, weight = 1) => {
      const b = dstRest.boneByKey.get(key);
      if (!b) return;
      eTmp.set(rx, ry, rz, "XYZ");
      const curl = new THREE.Quaternion().setFromEuler(eTmp);
      // Pose-alvo absoluta derivada do bind: não acumula a flexão que já venha no clipe.
      const target = b.quaternion.clone().multiply(curl);
      this.fingerCurls.push({ bone: b, q: target, weight });
    };
    for (const side of ["Left", "Right"] as const) {
      const sgn = side === "Left" ? 1 : -1;
      for (const [f, a1, a2, a3] of [
        ["Index", 0.24, 0.34, 0.20],
        ["Middle", 0.28, 0.40, 0.24],
        ["Ring", 0.32, 0.44, 0.28],
        ["Pinky", 0.36, 0.48, 0.30],
      ] as const) {
        addFingerCurl(`${side}Hand${f}1`, a1, 0, 0, 0.96);
        addFingerCurl(`${side}Hand${f}2`, a2, 0, 0);
        addFingerCurl(`${side}Hand${f}3`, a3, 0, 0, 0.92);
      }
      // Polegar levemente recolhido: palma aberta e relaxada, sem dedos esticados em leque.
      addFingerCurl(`${side}HandThumb1`, side === "Left" ? -0.05 : -0.06, 0.16, -0.10 * sgn, 0.90);
      addFingerCurl(`${side}HandThumb2`, 0.18, 0, 0, 0.88);
      addFingerCurl(`${side}HandThumb3`, 0.14, 0, 0, 0.82);
    }
    this.suitRoot = suitRoot;

    this.pivot.add(suitRoot);

    // Fontes obrigatórias + detecção dinâmica dos clipes extras do Mixamo (Injured Walk/Run, Backward, Running Jump, Picking Up, Climbing)
    const clipSources: Partial<Record<LocoState, string>> = {
      injuredIdle: injuredIdleUrl,
      injuredWalk: pickOptionalClip(["injured_walk", "injuredwalk"]),
      injuredRun: pickOptionalClip(["injured_run", "injuredrun", "stumble", "tripping"]),
      walk: walkingUrl,
      walkBack: pickOptionalClip(["walking_backward", "walk_backward", "walk_back", "backward_walk"]),
      run: pickOptionalClip(["running_new", "fast_run"]) ?? runningUrl,
      runBack: pickOptionalClip(["running_backward", "run_backward", "run_back", "backward_run"]),
      strafeL: strafeLUrl,
      strafeWalkL: strafeWalkLUrl,
      strafeR: strafeRUrl,
      strafeWalkR: strafeWalkRUrl,
      turnL: turnLUrl,
      turnR: turnRUrl,
      jump: pickOptionalClip(["jump_new"]) ?? jumpUrl,
      runJump: pickOptionalClip(["running_jump", "run_jump", "jump_run"]),
      gather: pickOptionalClip(["picking_up", "pickingup", "gather", "coleta"]),
      climb: pickOptionalClip(["climbing", "climb"]),
    };

    const entries = Object.entries(clipSources).filter((kv): kv is [LocoState, string] => !!kv[1]);
    let loaded = 0;
    const fbxResults = await Promise.all(
      entries.map(async ([state, url]) => {
        const s = await fbxLoader.loadAsync(url);
        loaded++;
        onProgress?.(0.35 + (loaded / entries.length) * 0.65);
        return [state, s] as const;
      })
    );

    const retargetedClips: [LocoState, THREE.AnimationClip][] = [];
    retargetedClips.push([
      "idle",
      retargetFromSource(buildSourceFromJson(idleAnimData), dstRest, "idle", { keepInPlaceSway: true }),
    ]);

    for (const [state, fbxScene] of fbxResults) {
      const srcClip = fbxScene.animations[0];
      if (!srcClip) continue;
      retargetedClips.push([
        state,
        retargetFromSource(buildSourceFromObject(fbxScene, srcClip), dstRest, state, {
          stripTurnYaw: state === "turnL" || state === "turnR",
          keepJumpLift: state === "jump" || state === "runJump",
          keepInPlaceSway: state === "injuredIdle" || state === "gather",
        }),
      ]);
    }

    this.mixer = new THREE.AnimationMixer(suitRoot);
    for (const [state, clip] of retargetedClips) {
      const action = this.mixer.clipAction(clip);
      action.enabled = true;
      action.setEffectiveWeight(state === "idle" ? 1 : 0);
      if (state === "jump" || state === "runJump" || state === "gather") {
        action.setLoop(THREE.LoopOnce, 1);
        action.clampWhenFinished = true;
      }
      action.play();
      this.actions.set(state, action);
      this.weights.set(state, state === "idle" ? 1 : 0);
    }

    this.ready = true;
  }

  setVisible(v: boolean) {
    this.root.visible = v;
  }

  setCastShadow(enabled: boolean) {
    for (const mesh of this.characterMeshes) mesh.castShadow = enabled;
  }

  /** Em 1ª pessoa reduz suavemente apenas o osso Head para que o corpo/braços/botas apareçam sem obstruir a câmera. */
  setHeadVisible(v: boolean) {
    this.headVisible = v;
    if (this.headBone) {
      this.headBone.scale.setScalar(v ? 1 : 0.0001);
    }
  }

  /** Aplica rotação aditiva em espaço do explorer (+X esquerda, +Y cima, +Z frente). */
  private rotateBoneInSuitSpace(bone: THREE.Bone | null, rx: number, ry: number, rz: number) {
    if (!bone?.parent) return;
    bone.parent.updateWorldMatrix(true, false);
    bone.parent.getWorldQuaternion(this.tmpParentQ);
    this.tmpEuler.set(rx, ry, rz, "YXZ");
    this.tmpFlareQ.setFromEuler(this.tmpEuler);
    this.tmpDeltaQ
      .copy(this.tmpParentQ)
      .invert()
      .multiply(this.tmpSuitQ)
      .multiply(this.tmpFlareQ)
      .multiply(this.tmpSuitInvQ)
      .multiply(this.tmpParentQ);
    bone.quaternion.premultiply(this.tmpDeltaQ);
  }

  /** Resolve estado de clipe ideal com fallback automático caso clipe opcional ainda não esteja no disco. */
  private resolveClipTarget(m: CharacterMotion): LocoState {
    if (m.state === "gather") return this.actions.has("gather") ? "gather" : "idle";
    if (m.state === "climb") return this.actions.has("climb") ? "climb" : "walk";
    if (m.state === "runJump") return this.actions.has("runJump") ? "runJump" : "jump";
    if (m.state === "walkBack") return this.actions.has("walkBack") ? "walkBack" : "walk";
    if (m.state === "runBack") return this.actions.has("runBack") ? "runBack" : "run";
    // A camada visual de ferido foi desativada por feedback do usuário: a saúde
    // continua no inventário, mas nunca substitui ou deforma os clips normais.
    if (m.state === "injuredIdle") return "idle";
    if (m.state === "injuredWalk") return "walk";
    if (m.state === "injuredRun") return "run";
    return this.actions.has(m.state) ? m.state : "idle";
  }

  update(dt: number, pos: THREE.Vector3, yaw: number, m: CharacterMotion, windVec?: THREE.Vector3) {
    if (!this.ready || !this.mixer) return;

    this.root.position.copy(pos);
    this.root.rotation.y = yaw;

    this.smoothSink = lerp(this.smoothSink, m.sink, 1 - Math.exp(-dt * 9));
    this.smoothCrouch = lerp(this.smoothCrouch, m.crouch ? 0.26 : 0, 1 - Math.exp(-dt * 10));
    // Ferimentos afetam apenas regras/HUD; nenhuma torção procedural de ferido é aplicada ao rig.
    const inj = 0;

    if (inj > 0.02 && !m.swim && m.onGround && !m.climbing) {
      const freq = m.state === "walk" || m.state === "injuredWalk" ? clamp(m.speed * 2.5, 2.2, 6.2) : m.state === "run" || m.state === "injuredRun" ? 7.5 : 1.5;
      this.limpPhase += dt * freq;
    }
    if (m.climbing) {
      this.climbPhase += dt * clamp(Math.abs(m.climbSpeed) * 2.4 + 1.8, 1.2, 6.2);
    }

    // Piscar natural das pálpebras e relógio de brilhos na roupa
    this.charClock += dt;
    this.uniforms.uCharTime.value = this.charClock;
    if (this.blinkProg < 0) {
      this.blinkWait -= dt;
      if (this.blinkWait <= 0) {
        this.blinkProg = 0;
        this.blinkDouble = Math.random() < 0.18;
      }
    }
    if (this.blinkProg >= 0) {
      this.blinkProg += dt / 0.15;
      if (this.blinkProg >= 1) {
        if (this.blinkDouble) {
          this.blinkDouble = false;
          this.blinkProg = 0;
        } else {
          this.blinkProg = -1;
          this.blinkWait = 2.6 + Math.random() * 3.1;
          this.uniforms.uCharBlink.value = 0;
        }
      } else {
        const s = Math.sin(this.blinkProg * Math.PI);
        this.uniforms.uCharBlink.value = s * s;
      }
    } else {
      this.uniforms.uCharBlink.value = 0;
    }

    const gatherDip = m.state === "gather" && !this.actions.has("gather") ? Math.sin(clamp(m.gatherT, 0, 1) * Math.PI) * 0.42 : 0;
    const injuredRunMotion = m.state === "run" || m.state === "injuredRun";
    const hasDedicatedInjClip = injuredRunMotion ? this.actions.has("injuredRun") : this.actions.has("injuredWalk");
    const injuredMoving = m.state === "walk" || m.state === "injuredWalk" || injuredRunMotion;
    const limpDip = inj > 0.02 && injuredMoving && m.onGround && !hasDedicatedInjClip
      ? Math.max(0, Math.sin(this.limpPhase)) * (injuredRunMotion ? 0.036 : 0.052) * inj
      : 0;
    this.leanGroup.position.y = -(this.smoothSink + this.smoothCrouch + limpDip + gatherDip);

    const limpRoll = inj > 0.02 && injuredMoving && !hasDedicatedInjClip
      ? Math.sin(this.limpPhase) * (injuredRunMotion ? 0.030 : 0.046) * inj
      : 0;
    this.leanGroup.rotation.x = lerp(this.leanGroup.rotation.x, clamp(m.climbing ? -0.14 : m.slopeFwd * 0.22, -0.16, 0.16), 1 - Math.exp(-dt * 7));
    this.leanGroup.rotation.z = lerp(this.leanGroup.rotation.z, clamp(-m.slopeRight * 0.18 + limpRoll, -0.14, 0.14), 1 - Math.exp(-dt * 7));

    this.uniforms.uSuitSnow.value = clamp(m.suitSnow, 0, 1);
    this.uniforms.uSuitWindSnow.value = clamp(m.suitWindSnow, 0, 1);
    this.uniforms.uSuitWet.value = clamp(m.suitWet, 0, 1);
    if (windVec && windVec.lengthSq() > 0.01) {
      const wl = Math.hypot(windVec.x, windVec.z) || 1;
      this.uniforms.uSuitWindDir.value.set(-windVec.x / wl, -windVec.z / wl);
    }

    const targetState = this.resolveClipTarget(m);
    const blendRate = targetState === "jump" || targetState === "runJump" || targetState === "gather" || targetState === "run" || targetState === "runBack" || targetState === "climb" ? 13 : 8.5;
    const kBlend = 1 - Math.exp(-dt * blendRate);

    for (const [st, action] of this.actions) {
      const targetW = st === targetState ? 1 : 0;
      const curW = this.weights.get(st) ?? 0;
      const nextW = curW + (targetW - curW) * kBlend;
      this.weights.set(st, nextW);
      action.setEffectiveWeight(nextW);

      if ((st === "jump" || st === "runJump" || st === "gather") && targetW > 0.5 && curW < 0.2) {
        action.reset();
        action.play();
      }
    }

    const setSpeed = (st: LocoState, ts: number) => {
      const a = this.actions.get(st);
      if (a) a.timeScale = ts;
    };
    const walkSign = m.state === "walkBack" && !this.actions.has("walkBack") ? -1 : 1;
    const runSign = m.state === "runBack" && !this.actions.has("runBack") ? -1 : 1;
    setSpeed("walk", clamp(m.speed / 2.65, 0.55, 1.35) * walkSign);
    setSpeed("walkBack", clamp(m.speed / 2.45, 0.55, 1.35));
    setSpeed("injuredWalk", clamp(m.speed / 2.1, 0.5, 1.25));
    setSpeed("run", clamp(m.speed / 5.4, 0.72, 1.42) * runSign);
    setSpeed("runBack", clamp(m.speed / 4.8, 0.72, 1.42));
    setSpeed("injuredRun", clamp(m.speed / 4.2, 0.65, 1.3));
    setSpeed("strafeWalkL", clamp(m.speed / 2.25, 0.55, 1.3));
    setSpeed("strafeWalkR", clamp(m.speed / 2.25, 0.55, 1.3));
    setSpeed("strafeL", clamp(m.speed / 4.2, 0.65, 1.35));
    setSpeed("strafeR", clamp(m.speed / 4.2, 0.65, 1.35));
    setSpeed("jump", m.swim ? 0.8 : 1.35);
    setSpeed("runJump", 1.25);
    setSpeed("gather", 1.15);
    setSpeed("climb", clamp(Math.abs(m.climbSpeed) * 0.45 + 0.55, 0.35, 1.45));

    this.mixer.update(dt);

    if (this.headBone) {
      this.headBone.scale.setScalar(this.headVisible ? 1 : 0.0001);
    }

    // Mãos abertas e relaxadas: uma flexão leve evita a aparência esticada/em leque
    // sem formar punho. A pose é calculada do bind e não acumula rotação do clipe.
    if (this.fingerCurls.length > 0) {
      const relax = m.climbing ? 0.95 : m.state === "gather" ? 0.88 : m.state === "run" || m.state === "injuredRun" ? 0.82 : 0.72;
      for (const fc of this.fingerCurls) {
        fc.bone.quaternion.slerp(fc.q, clamp(relax * fc.weight, 0, 1));
      }
    }

    if (this.suitRoot) {
      this.suitRoot.getWorldQuaternion(this.tmpSuitQ);
      this.tmpSuitInvQ.copy(this.tmpSuitQ).invert();

      // Afasta levemente os braços do corpo para evitar colisão com bolsos/mochila
      const flare = 0.04 * (1 - inj * 0.4);
      this.rotateBoneInSuitSpace(this.leftArmBone, 0, 0, flare);
      this.rotateBoneInSuitSpace(this.rightArmBone, 0, 0, -flare);

      // Animação procedural complementar se clipe Mixamo dedicado ainda não existir
      const hasInjClip = (targetState === "injuredIdle" && this.actions.has("injuredIdle")) ||
        (targetState === "injuredWalk" && this.actions.has("injuredWalk")) ||
        (targetState === "injuredRun" && this.actions.has("injuredRun"));

      if (inj > 0.05 && !m.swim && !m.climbing && m.state !== "gather" && !hasInjClip) {
        const shiver = Math.sin(this.limpPhase * 1.4) * 0.025 * inj;
        // Inclinação leve da coluna para postura machucada sem torcer os braços durante a corrida/caminhada
        this.rotateBoneInSuitSpace(this.spineBone, 0.14 * inj, 0.04 * inj, -0.04 * inj);
        this.rotateBoneInSuitSpace(this.spine1Bone, 0.10 * inj + shiver, -0.04 * inj, 0);
        this.rotateBoneInSuitSpace(this.spine2Bone, 0.05 * inj, 0, 0);

        // Apoio curto na perna direita, joelho rígido e arrasto do pé;
        // quadril e perna esquerda compensam sem transformar a corrida em simples tilt.
        if (injuredMoving && m.onGround) {
          const stride = Math.sin(this.limpPhase);
          const leftSupport = Math.max(0, stride);
          const rightDrag = Math.max(0, -stride);
          const runK = injuredRunMotion ? 1.25 : 1.0;
          this.rotateBoneInSuitSpace(this.hipsBone, 0.018 * stride * inj, 0.035 * stride * inj, 0.055 * stride * inj);
          this.rotateBoneInSuitSpace(this.rightUpLegBone, 0.20 * rightDrag * inj * runK, 0, 0.045 * rightDrag * inj);
          this.rotateBoneInSuitSpace(this.rightLegBone, (-0.24 * rightDrag + 0.10 * leftSupport) * inj, 0, 0);
          this.rotateBoneInSuitSpace(this.rightFootBone, -0.16 * rightDrag * inj, 0.08 * rightDrag * inj, 0);
          this.rotateBoneInSuitSpace(this.leftUpLegBone, -0.15 * leftSupport * inj * runK, 0, -0.035 * leftSupport * inj);
          this.rotateBoneInSuitSpace(this.leftLegBone, 0.17 * leftSupport * inj, 0, 0);
        }
      }

      if (m.state === "gather" && !this.actions.has("gather")) {
        const gA = Math.sin(clamp(m.gatherT, 0, 1) * Math.PI);
        this.rotateBoneInSuitSpace(this.spineBone, 0.42 * gA, 0, 0);
        this.rotateBoneInSuitSpace(this.spine1Bone, 0.28 * gA, 0.14 * gA, 0);
        this.rotateBoneInSuitSpace(this.rightArmBone, -1.05 * gA, -0.15 * gA, 0.18 * gA);
        this.rotateBoneInSuitSpace(this.rightForeArmBone, -0.45 * gA, 0, 0);
        this.rotateBoneInSuitSpace(this.leftUpLegBone, -0.48 * gA, 0, 0);
        this.rotateBoneInSuitSpace(this.leftLegBone, 0.92 * gA, 0, 0);
        this.rotateBoneInSuitSpace(this.rightUpLegBone, -0.52 * gA, 0, 0);
        this.rotateBoneInSuitSpace(this.rightLegBone, 0.96 * gA, 0, 0);
      }

      if (m.climbing && !this.actions.has("climb")) {
        const sL = Math.sin(this.climbPhase);
        const sR = Math.sin(this.climbPhase + Math.PI);
        this.rotateBoneInSuitSpace(this.spineBone, 0.18, 0.08 * sL, 0);
        this.rotateBoneInSuitSpace(this.leftArmBone, -1.55 - sL * 0.45, 0, 0.18);
        this.rotateBoneInSuitSpace(this.leftForeArmBone, -0.75 + sL * 0.35, 0, 0);
        this.rotateBoneInSuitSpace(this.rightArmBone, -1.55 - sR * 0.45, 0, -0.18);
        this.rotateBoneInSuitSpace(this.rightForeArmBone, -0.75 + sR * 0.35, 0, 0);
        this.rotateBoneInSuitSpace(this.leftUpLegBone, -0.48 - sR * 0.35, 0, 0);
        this.rotateBoneInSuitSpace(this.leftLegBone, 0.72 + Math.max(0, sR) * 0.45, 0, 0);
        this.rotateBoneInSuitSpace(this.rightUpLegBone, -0.48 - sL * 0.35, 0, 0);
        this.rotateBoneInSuitSpace(this.rightLegBone, 0.72 + Math.max(0, sL) * 0.45, 0, 0);
      }
    }

    if (this.headBone && this.headVisible) {
      const lookAng = clamp(-m.lookPitch * 0.35 + (m.climbing ? -0.25 : 0.02 + inj * 0.08), -0.35, 0.38);
      this.tmpHeadTiltQ.setFromAxisAngle(this.tmpHeadTiltAxis, lookAng);
      this.headBone.quaternion.multiply(this.tmpHeadTiltQ);
    }

    this.root.updateMatrixWorld(true);
  }

  /** Retorna posição mundial atual das duas botas (pé esquerdo e direito) para pegadas e poeira de neve reais. */
  getFootWorldPositions(leftOut: THREE.Vector3, rightOut: THREE.Vector3): boolean {
    if (!this.ready || !this.leftFootBone || !this.rightFootBone) return false;
    this.leftFootBone.getWorldPosition(leftOut);
    this.rightFootBone.getWorldPosition(rightOut);
    return true;
  }

  /** Posição/orientação da mão direita para um sinalizador realmente segurado pelo rig. */
  getRightHandPose(posOut: THREE.Vector3, dirOut: THREE.Vector3, rotationOut: THREE.Quaternion): boolean {
    if (!this.ready || !this.rightHandBone) return false;
    this.rightHandBone.updateWorldMatrix(true, false);
    this.rightHandBone.getWorldPosition(posOut);
    this.rightHandBone.getWorldQuaternion(rotationOut);
    dirOut.set(0, 0, 1).transformDirection(this.rightHandBone.matrixWorld).normalize();
    return true;
  }

  /** Retorna posição e direção mundial exata da boca para o vapor de respiração no frio. */
  getMouthPose(posOut: THREE.Vector3, dirOut: THREE.Vector3): boolean {
    if (!this.ready || !this.headBone) return false;
    this.headBone.updateWorldMatrix(true, false);
    posOut.copy(this.mouthLocalPos).applyMatrix4(this.headBone.matrixWorld);
    dirOut.copy(this.mouthLocalDir).transformDirection(this.headBone.matrixWorld).normalize();
    return true;
  }

  dispose() {
    this.mixer?.stopAllAction();
    this.root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        for (const mt of mats) mt?.dispose();
      }
    });
  }
}
