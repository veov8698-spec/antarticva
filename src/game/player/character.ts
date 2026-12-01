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
import idleUrl from "../../assets/character/locomotion/idle.fbx";
import walkingUrl from "../../assets/character/locomotion/walking.fbx";
import runningUrl from "../../assets/character/locomotion/running.fbx";
import jumpUrl from "../../assets/character/locomotion/jump.fbx";
import strafeLUrl from "../../assets/character/locomotion/left_strafe.fbx";
import strafeWalkLUrl from "../../assets/character/locomotion/left_strafe_walking.fbx";
import strafeRUrl from "../../assets/character/locomotion/right_strafe.fbx";
import strafeWalkRUrl from "../../assets/character/locomotion/right_strafe_walking.fbx";
import turnLUrl from "../../assets/character/locomotion/left_turn.fbx";
import turnRUrl from "../../assets/character/locomotion/right_turn.fbx";

import injuredIdleUrl from "../../assets/character/locomotion/injured_idle.fbx";
import injuredHurtingIdleUrl from "../../assets/character/locomotion/injured_hurting_idle.fbx";
import injuredStumbleIdleUrl from "../../assets/character/locomotion/injured_stumble_idle.fbx";
import injuredWaveIdleUrl from "../../assets/character/locomotion/injured_wave_idle.fbx";
import injuredWalkUrl from "../../assets/character/locomotion/injured_walk.fbx";
import injuredWalkBackUrl from "../../assets/character/locomotion/injured_walk_backwards.fbx";
import injuredWalkTurnLUrl from "../../assets/character/locomotion/injured_walk_left_turn.fbx";
import injuredWalkTurnRUrl from "../../assets/character/locomotion/injured_walk_right_turn.fbx";
import injuredRunUrl from "../../assets/character/locomotion/injured_run.fbx";
import injuredRunBackUrl from "../../assets/character/locomotion/injured_run_backwards.fbx";
import injuredRunTurnLUrl from "../../assets/character/locomotion/injured_run_left_turn.fbx";
import injuredRunTurnRUrl from "../../assets/character/locomotion/injured_run_right_turn.fbx";
import injuredRunBackTurnLUrl from "../../assets/character/locomotion/injured_run_backwards_left_turn.fbx";
import injuredRunBackTurnRUrl from "../../assets/character/locomotion/injured_run_backwards_right_turn.fbx";
import injuredTurnLUrl from "../../assets/character/locomotion/injured_turn_left.fbx";
import injuredTurnRUrl from "../../assets/character/locomotion/injured_turn_right.fbx";
import injuredBackTurnLUrl from "../../assets/character/locomotion/injured_backwards_turn_left.fbx";
import injuredBackTurnRUrl from "../../assets/character/locomotion/injured_backwards_turn_right.fbx";
import injuredJumpUrl from "../../assets/character/locomotion/injured_standing_jump.fbx";
import injuredRunJumpUrl from "../../assets/character/locomotion/injured_run_jump.fbx";

// Descobre automaticamente clipes opcionais adicionados em assets/character/locomotion/*.fbx (ex: picking_up, climbing)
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
  | "injuredHurtingIdle"
  | "injuredStumbleIdle"
  | "injuredWaveIdle"
  | "walk"
  | "walkBack"
  | "injuredWalk"
  | "injuredWalkBack"
  | "injuredWalkTurnL"
  | "injuredWalkTurnR"
  | "run"
  | "runBack"
  | "injuredRun"
  | "injuredRunBack"
  | "injuredRunTurnL"
  | "injuredRunTurnR"
  | "injuredRunBackTurnL"
  | "injuredRunBackTurnR"
  | "strafeL"
  | "strafeWalkL"
  | "strafeR"
  | "strafeWalkR"
  | "turnL"
  | "turnR"
  | "injuredTurnL"
  | "injuredTurnR"
  | "injuredBackTurnL"
  | "injuredBackTurnR"
  | "jump"
  | "runJump"
  | "injuredJump"
  | "injuredRunJump"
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

// Direções anatômicas de T-Pose pura para alinhar membros em A-pose com clipes Mixamo (+Z frente, +Y cima, +X esquerda).
// Os pés (LeftFoot/RightFoot) já coincidem nativamente entre o modelo e os FBXs do Mixamo, portanto não devem ser torcidos.
const IDEAL_LIMB_DIR: Record<string, THREE.Vector3> = {
  LeftUpLeg: new THREE.Vector3(0, -1, 0),
  LeftLeg: new THREE.Vector3(0, -1, 0),
  RightUpLeg: new THREE.Vector3(0, -1, 0),
  RightLeg: new THREE.Vector3(0, -1, 0),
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

/** Preserva integralmente a textura PBR original do personagem e aplica apenas a névoa/atmosfera da cena. */
function enhanceCharacterMaterial(mat: THREE.MeshStandardMaterial) {
  mat.side = THREE.FrontSide;
  mat.onBeforeCompile = (shader) => {
    patchAtmosphere(shader);
  };
  mat.customProgramCacheKey = () => "explorer_atmos_pbr_v1";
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
  private spineBone: THREE.Bone | null = null;
  private spine1Bone: THREE.Bone | null = null;
  private packSwingBone: THREE.Bone | null = null;
  private packSwingRestQ = new THREE.Quaternion();
  private canteenSwingBone: THREE.Bone | null = null;
  private canteenSwingRestQ = new THREE.Quaternion();
  private pouchLSwingBone: THREE.Bone | null = null;
  private pouchLSwingRestQ = new THREE.Quaternion();
  private pouchRSwingBone: THREE.Bone | null = null;
  private pouchRSwingRestQ = new THREE.Quaternion();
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

  private tmpParentQ = new THREE.Quaternion();
  private tmpSuitQ = new THREE.Quaternion();
  private tmpSuitInvQ = new THREE.Quaternion();
  private tmpDeltaQ = new THREE.Quaternion();
  private tmpFlareQ = new THREE.Quaternion();
  private tmpEuler = new THREE.Euler(0, 0, 0, "YXZ");
  private tmpHeadTiltQ = new THREE.Quaternion();
  private tmpHeadTiltAxis = new THREE.Vector3(1, 0, 0);

  // Offset local no osso Head (+Y topo da cabeça, +Z frente do rosto)
  private mouthLocalPos = new THREE.Vector3(0.0, 0.03, 0.11);
  private mouthLocalDir = new THREE.Vector3(0.0, -0.05, 1.0).normalize();

  private smoothSink = 0;
  private smoothCrouch = 0;
  private climbPhase = 0;
  private packPhase = 0;
  private packPitch = 0;
  private packPitchVel = 0;
  private packRoll = 0;
  private packRollVel = 0;
  private canteenPitch = 0;
  private canteenPitchVel = 0;
  private canteenOut = 0;
  private canteenOutVel = 0;
  private pouchBounce = 0;
  private pouchBounceVel = 0;
  private prevCharYaw = 0;
  private wasOnGround = true;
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

  async load(_textures: TextureLibrary, onProgress?: (p: number) => void) {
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
        // com margem para os clipes, sem recomputar vértices por frame.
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
          if (!enhancedMats.has(std)) {
            enhancedMats.add(std);
            enhanceCharacterMaterial(std);
          }
          return std;
        });
        mesh.material = Array.isArray(mesh.material) ? nextMats : nextMats[0];
      }
    });

    this.headBone = dstRest.boneByKey.get("Head") ?? null;
    this.spineBone = dstRest.boneByKey.get("Spine") ?? null;
    this.spine1Bone = dstRest.boneByKey.get("Spine1") ?? null;
    this.packSwingBone = dstRest.boneByKey.get("BackpackSwing") ?? null;
    if (this.packSwingBone) this.packSwingRestQ.copy(this.packSwingBone.quaternion);
    this.canteenSwingBone = dstRest.boneByKey.get("CanteenSwing") ?? null;
    if (this.canteenSwingBone) this.canteenSwingRestQ.copy(this.canteenSwingBone.quaternion);
    this.pouchLSwingBone = dstRest.boneByKey.get("PouchLSwing") ?? null;
    if (this.pouchLSwingBone) this.pouchLSwingRestQ.copy(this.pouchLSwingBone.quaternion);
    this.pouchRSwingBone = dstRest.boneByKey.get("PouchRSwing") ?? null;
    if (this.pouchRSwingBone) this.pouchRSwingRestQ.copy(this.pouchRSwingBone.quaternion);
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

    // Todas as animações base + pacote completo de machucado do Mixamo
    const clipSources: Partial<Record<LocoState, string>> = {
      idle: idleUrl,
      walk: walkingUrl,
      run: runningUrl,
      jump: jumpUrl,
      strafeL: strafeLUrl,
      strafeWalkL: strafeWalkLUrl,
      strafeR: strafeRUrl,
      strafeWalkR: strafeWalkRUrl,
      turnL: turnLUrl,
      turnR: turnRUrl,

      injuredIdle: injuredIdleUrl,
      injuredHurtingIdle: injuredHurtingIdleUrl,
      injuredStumbleIdle: injuredStumbleIdleUrl,
      injuredWaveIdle: injuredWaveIdleUrl,
      injuredWalk: injuredWalkUrl,
      injuredWalkBack: injuredWalkBackUrl,
      injuredWalkTurnL: injuredWalkTurnLUrl,
      injuredWalkTurnR: injuredWalkTurnRUrl,
      injuredRun: injuredRunUrl,
      injuredRunBack: injuredRunBackUrl,
      injuredRunTurnL: injuredRunTurnLUrl,
      injuredRunTurnR: injuredRunTurnRUrl,
      injuredRunBackTurnL: injuredRunBackTurnLUrl,
      injuredRunBackTurnR: injuredRunBackTurnRUrl,
      injuredTurnL: injuredTurnLUrl,
      injuredTurnR: injuredTurnRUrl,
      injuredBackTurnL: injuredBackTurnLUrl,
      injuredBackTurnR: injuredBackTurnRUrl,
      injuredJump: injuredJumpUrl,
      injuredRunJump: injuredRunJumpUrl,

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
    const turnStates = new Set<LocoState>([
      "turnL", "turnR", "injuredTurnL", "injuredTurnR",
      "injuredWalkTurnL", "injuredWalkTurnR", "injuredRunTurnL", "injuredRunTurnR",
      "injuredRunBackTurnL", "injuredRunBackTurnR", "injuredBackTurnL", "injuredBackTurnR",
    ]);
    const jumpStates = new Set<LocoState>(["jump", "runJump", "injuredJump", "injuredRunJump"]);
    const idleStates = new Set<LocoState>(["idle", "injuredIdle", "injuredHurtingIdle", "injuredStumbleIdle", "injuredWaveIdle", "gather"]);

    for (const [state, fbxScene] of fbxResults) {
      const srcClip = fbxScene.animations[0];
      if (!srcClip) continue;
      retargetedClips.push([
        state,
        retargetFromSource(buildSourceFromObject(fbxScene, srcClip), dstRest, state, {
          stripTurnYaw: turnStates.has(state),
          keepJumpLift: jumpStates.has(state),
          keepInPlaceSway: idleStates.has(state),
        }),
      ]);
    }

    this.mixer = new THREE.AnimationMixer(suitRoot);
    for (const [state, clip] of retargetedClips) {
      const action = this.mixer.clipAction(clip);
      action.enabled = true;
      action.setEffectiveWeight(state === "idle" ? 1 : 0);
      if (jumpStates.has(state) || state === "gather") {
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

  /** Resolve estado de clipe ideal (alternando automaticamente para animações de machucado quando injured > 0.08). */
  private resolveClipTarget(m: CharacterMotion): LocoState {
    const isInj = m.injured > 0.08;
    if (m.state === "gather") return this.actions.has("gather") ? "gather" : isInj && this.actions.has("injuredIdle") ? "injuredIdle" : "idle";
    if (m.state === "climb") return this.actions.has("climb") ? "climb" : isInj && this.actions.has("injuredWalk") ? "injuredWalk" : "walk";

    if (isInj) {
      if (m.state === "idle" || m.state === "injuredIdle") {
        return this.actions.has("injuredIdle") ? "injuredIdle" : "idle";
      }
      if (m.state === "injuredHurtingIdle" || m.state === "injuredStumbleIdle" || m.state === "injuredWaveIdle") {
        return this.actions.has(m.state) ? m.state : "injuredIdle";
      }
      if (m.state === "walk" || m.state === "injuredWalk") {
        return this.actions.has("injuredWalk") ? "injuredWalk" : "walk";
      }
      if (m.state === "walkBack" || m.state === "injuredWalkBack") {
        return this.actions.has("injuredWalkBack") ? "injuredWalkBack" : "walk";
      }
      if (m.state === "run" || m.state === "injuredRun") {
        return this.actions.has("injuredRun") ? "injuredRun" : "run";
      }
      if (m.state === "runBack" || m.state === "injuredRunBack") {
        return this.actions.has("injuredRunBack") ? "injuredRunBack" : "run";
      }
      if (m.state === "jump" || m.state === "injuredJump") {
        return this.actions.has("injuredJump") ? "injuredJump" : "jump";
      }
      if (m.state === "runJump" || m.state === "injuredRunJump") {
        return this.actions.has("injuredRunJump") ? "injuredRunJump" : this.actions.has("injuredJump") ? "injuredJump" : "jump";
      }
      if (m.state === "turnL" || m.state === "injuredTurnL") {
        return this.actions.has("injuredTurnL") ? "injuredTurnL" : "turnL";
      }
      if (m.state === "turnR" || m.state === "injuredTurnR") {
        return this.actions.has("injuredTurnR") ? "injuredTurnR" : "turnR";
      }
    } else {
      if (m.state === "injuredIdle") return this.actions.has("injuredIdle") ? "injuredIdle" : "idle";
      if (m.state === "injuredWalk") return this.actions.has("injuredWalk") ? "injuredWalk" : "walk";
      if (m.state === "injuredRun") return this.actions.has("injuredRun") ? "injuredRun" : "run";
    }

    if (m.state === "runJump") return this.actions.has("runJump") ? "runJump" : "jump";
    if (m.state === "walkBack") return this.actions.has("walkBack") ? "walkBack" : "walk";
    if (m.state === "runBack") return this.actions.has("runBack") ? "runBack" : "run";
    return this.actions.has(m.state) ? m.state : "idle";
  }

  update(dt: number, pos: THREE.Vector3, yaw: number, m: CharacterMotion, windVec?: THREE.Vector3) {
    if (!this.ready || !this.mixer) return;

    this.root.position.copy(pos);
    this.root.rotation.y = yaw;

    this.smoothSink = lerp(this.smoothSink, m.sink, 1 - Math.exp(-dt * 9));
    this.smoothCrouch = lerp(this.smoothCrouch, m.crouch ? 0.26 : 0, 1 - Math.exp(-dt * 10));

    if (m.climbing) {
      this.climbPhase += dt * clamp(Math.abs(m.climbSpeed) * 2.4 + 1.8, 1.2, 6.2);
    }

    const gatherDip = m.state === "gather" && !this.actions.has("gather") ? Math.sin(clamp(m.gatherT, 0, 1) * Math.PI) * 0.42 : 0;
    this.leanGroup.position.y = -(this.smoothSink + this.smoothCrouch + gatherDip);

    this.leanGroup.rotation.x = lerp(this.leanGroup.rotation.x, clamp(m.climbing ? -0.14 : m.slopeFwd * 0.22, -0.16, 0.16), 1 - Math.exp(-dt * 7));
    this.leanGroup.rotation.z = lerp(this.leanGroup.rotation.z, clamp(-m.slopeRight * 0.18, -0.14, 0.14), 1 - Math.exp(-dt * 7));

    const targetState = this.resolveClipTarget(m);
    const isJumpLike = targetState === "jump" || targetState === "runJump" || targetState === "injuredJump" || targetState === "injuredRunJump";
    const isRunLike = targetState === "run" || targetState === "runBack" || targetState === "injuredRun" || targetState === "injuredRunBack";
    const blendRate = isJumpLike || targetState === "gather" || isRunLike || targetState === "climb" ? 13 : 8.5;
    const kBlend = 1 - Math.exp(-dt * blendRate);

    for (const [st, action] of this.actions) {
      const targetW = st === targetState ? 1 : 0;
      const curW = this.weights.get(st) ?? 0;
      const nextW = curW + (targetW - curW) * kBlend;
      this.weights.set(st, nextW);
      action.setEffectiveWeight(nextW);

      if ((st === "jump" || st === "runJump" || st === "injuredJump" || st === "injuredRunJump" || st === "gather") && targetW > 0.5 && curW < 0.2) {
        action.reset();
        action.play();
      }
    }

    const setSpeed = (st: LocoState, ts: number) => {
      const a = this.actions.get(st);
      if (a) a.timeScale = ts;
    };
    const walkSign = m.state === "walkBack" && targetState === "walk" ? -1 : 1;
    const runSign = m.state === "runBack" && targetState === "run" ? -1 : 1;
    setSpeed("walk", clamp(m.speed / 2.65, 0.55, 1.35) * walkSign);
    setSpeed("walkBack", clamp(m.speed / 2.45, 0.55, 1.35));
    setSpeed("injuredWalk", clamp(m.speed / 2.0, 0.55, 1.3));
    setSpeed("injuredWalkBack", clamp(m.speed / 1.9, 0.55, 1.3));
    setSpeed("run", clamp(m.speed / 5.4, 0.72, 1.42) * runSign);
    setSpeed("runBack", clamp(m.speed / 4.8, 0.72, 1.42));
    setSpeed("injuredRun", clamp(m.speed / 4.2, 0.68, 1.35));
    setSpeed("injuredRunBack", clamp(m.speed / 3.8, 0.68, 1.35));
    setSpeed("strafeWalkL", clamp(m.speed / 2.25, 0.55, 1.3));
    setSpeed("strafeWalkR", clamp(m.speed / 2.25, 0.55, 1.3));
    setSpeed("strafeL", clamp(m.speed / 4.2, 0.65, 1.35));
    setSpeed("strafeR", clamp(m.speed / 4.2, 0.65, 1.35));
    setSpeed("jump", m.swim ? 0.8 : 1.35);
    setSpeed("runJump", 1.25);
    setSpeed("injuredJump", 1.15);
    setSpeed("injuredRunJump", 1.2);
    setSpeed("gather", 1.15);
    setSpeed("climb", clamp(Math.abs(m.climbSpeed) * 0.45 + 0.55, 0.35, 1.45));

    this.mixer.update(dt);

    if (this.headBone) {
      this.headBone.scale.setScalar(this.headVisible ? 1 : 0.0001);
    }

    // Mãos levemente relaxadas
    if (this.fingerCurls.length > 0) {
      const relax = m.climbing ? 0.95 : m.state === "gather" ? 0.88 : isRunLike ? 0.78 : 0.65;
      for (const fc of this.fingerCurls) {
        fc.bone.quaternion.slerp(fc.q, clamp(relax * fc.weight, 0, 1));
      }
    }

    if (this.suitRoot) {
      this.suitRoot.getWorldQuaternion(this.tmpSuitQ);
      this.tmpSuitInvQ.copy(this.tmpSuitQ).invert();

      // Balanço físico realista (mola amortecida) da mochila, cantil e bolsos do cinto com movimento
      if (this.packSwingBone || this.canteenSwingBone || this.pouchLSwingBone || this.pouchRSwingBone) {
        const safeDt = clamp(dt, 0.001, 0.05);
        const speedNorm = clamp(m.speed / 5.2, 0, 1.2);
        const stepFreq = isRunLike ? 11.2 : m.speed > 0.35 ? 6.8 : 1.5;
        this.packPhase += safeDt * stepFreq;

        const dYaw = Math.atan2(Math.sin(yaw - this.prevCharYaw), Math.cos(yaw - this.prevCharYaw));
        this.prevCharYaw = yaw;
        const yawRate = clamp(dYaw / safeDt, -5, 5);
        const landedKick = !this.wasOnGround && m.onGround ? 2.4 : 0;
        this.wasOnGround = m.onGround;

        const windSway = windVec ? clamp(windVec.length() * 0.0018, 0, 0.02) : 0;
        const bounceWave = m.speed > 0.35 ? Math.abs(Math.sin(this.packPhase)) : 0.5 + 0.5 * Math.sin(this.packPhase);
        const airLift = !m.onGround ? 0.11 : 0;
        const injLimping = m.injured > 0.08 ? 1.18 : 1.0;

        const kSpring = 82;
        const cDamp = 10.2;

        if (this.packSwingBone) {
          this.packSwingBone.quaternion.copy(this.packSwingRestQ);
          const targetPitch = clamp(
            0.015 + speedNorm * (0.075 + 0.115 * bounceWave) * injLimping + airLift + windSway,
            0,
            0.23
          );
          const targetRoll = clamp(
            Math.sin(this.packPhase * 0.5) * speedNorm * 0.075 * injLimping - yawRate * 0.026 - m.slopeRight * 0.035,
            -0.11,
            0.11
          );
          this.packPitchVel += ((targetPitch - this.packPitch) * kSpring - this.packPitchVel * cDamp + landedKick * 0.65) * safeDt;
          this.packPitch = clamp(this.packPitch + this.packPitchVel * safeDt, 0, 0.24);
          this.packRollVel += ((targetRoll - this.packRoll) * kSpring - this.packRollVel * cDamp) * safeDt;
          this.packRoll = clamp(this.packRoll + this.packRollVel * safeDt, -0.12, 0.12);
          this.rotateBoneInSuitSpace(this.packSwingBone, this.packPitch, 0, this.packRoll);
        }

        if (this.canteenSwingBone) {
          this.canteenSwingBone.quaternion.copy(this.canteenSwingRestQ);
          const targetCanteenPitch = clamp(
            Math.sin(this.packPhase) * speedNorm * 0.14 * injLimping + speedNorm * 0.04,
            -0.18,
            0.20
          );
          const targetCanteenOut = clamp(
            0.02 + speedNorm * (0.06 + 0.10 * bounceWave) + Math.max(0, -yawRate) * 0.03 + airLift * 0.9,
            0,
            0.22
          );
          this.canteenPitchVel += ((targetCanteenPitch - this.canteenPitch) * 95 - this.canteenPitchVel * 8.5) * safeDt;
          this.canteenPitch = clamp(this.canteenPitch + this.canteenPitchVel * safeDt, -0.20, 0.22);
          this.canteenOutVel += ((targetCanteenOut - this.canteenOut) * 95 - this.canteenOutVel * 9.0 + landedKick * 0.55) * safeDt;
          this.canteenOut = clamp(this.canteenOut + this.canteenOutVel * safeDt, 0, 0.24);
          this.rotateBoneInSuitSpace(this.canteenSwingBone, this.canteenPitch, 0, this.canteenOut);
        }

        if (this.pouchLSwingBone || this.pouchRSwingBone) {
          const targetPouch = clamp(
            -(0.01 + speedNorm * (0.045 + 0.075 * bounceWave) + airLift * 0.6),
            -0.14,
            0
          );
          this.pouchBounceVel += ((targetPouch - this.pouchBounce) * 110 - this.pouchBounceVel * 11.0 - landedKick * 0.4) * safeDt;
          this.pouchBounce = clamp(this.pouchBounce + this.pouchBounceVel * safeDt, -0.15, 0);
          if (this.pouchLSwingBone) {
            this.pouchLSwingBone.quaternion.copy(this.pouchLSwingRestQ);
            this.rotateBoneInSuitSpace(this.pouchLSwingBone, this.pouchBounce, 0, this.packRoll * 0.35);
          }
          if (this.pouchRSwingBone) {
            this.pouchRSwingBone.quaternion.copy(this.pouchRSwingRestQ);
            this.rotateBoneInSuitSpace(this.pouchRSwingBone, this.pouchBounce * 0.9, 0, this.packRoll * 0.35);
          }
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
      const lookAng = clamp(-m.lookPitch * 0.35 + (m.climbing ? -0.25 : 0.02), -0.35, 0.38);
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
