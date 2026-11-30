import * as THREE from "three";
import { clamp, lerp, smoothstep } from "../../core/noise";
import type { TextureLibrary } from "../../render/textures";
import { SPAWN } from "../geography";
import { sampleHeight } from "../heightfield";
import type { SurfaceKind } from "../surface";
import type { Particles } from "../../weather/particles";
import { buildAircraft, loadPolarAircraftRig, type Rig } from "./aircraft";
import { splitAircraftInHalf } from "./splitMesh";
import { CrashFx, evaluateCrashSnowField, type CrashSiteLayout } from "./crashFx";

export interface CutsceneAudioCue {
  type: "engineFail" | "impact" | "spark";
}

export interface CutsceneFrame {
  active: boolean;
  t: number;
  blink: number;
  fadeBlack: number;
  blur: number;
  muffle: number;
  caption: string;
  rpmL: number;
  rpmR: number;
  sputterL: number;
  camDistToPlane: number;
  firePower: number;
  cues: CutsceneAudioCue[];
}

export const CUTSCENE_DURATION = 16.5;
const PLANE_SCALE = 1.60;
const T_FAIL = 3.8;
const T_DIVE = 7.8;
const T_IMPACT = 9.15;
const T_BLACKOUT_IN = 10.6;
const T_WAKE_START = 11.4;

export class CrashCutscene {
  group = new THREE.Group();
  fx = new CrashFx();
  rig: Rig;
  frontHalf: THREE.Group;
  rearHalf: THREE.Group;
  brokenWingL: THREE.Group;
  brokenWingTipR: THREE.Group;
  tumbledPropL: THREE.Group;
  cargoItems: THREE.Object3D[];
  debris: THREE.Object3D[] = [];
  private collectedCargo = new Set<number>();

  private ceilMatF: THREE.MeshStandardMaterial;
  private ceilMatR: THREE.MeshStandardMaterial;
  private cabinLightF = new THREE.PointLight(0xffe4b5, 0, 12, 1.5);
  private cabinLightR = new THREE.PointLight(0xd2e9ff, 0, 11, 1.5);
  private cabinEmergRed = new THREE.PointLight(0xff2a14, 0, 7, 1.8);
  private sparkCooldown = 0;

  active = false;
  completed = false;
  t = 0;

  private firedFail = false;
  private firedImpact = false;
  private smokeEmitDist = 0;
  private snowPuffAcc = 0;

  private touchPos = new THREE.Vector3();
  private frontRest = new THREE.Vector3();
  private rearRest = new THREE.Vector3();
  private wingLRest = new THREE.Vector3();
  private wingRRest = new THREE.Vector3();
  private propLRest = new THREE.Vector3();
  private fireCenter = new THREE.Vector3();
  private fireEngineL = new THREE.Vector3();
  private fireTail = new THREE.Vector3();
  private layout: CrashSiteLayout;

  private invFrontMat = new THREE.Matrix4();
  private invRearMat = new THREE.Matrix4();

  private planePos = new THREE.Vector3();
  private planePrevPos = new THREE.Vector3();
  private planeVel = new THREE.Vector3();
  private nacPosL = new THREE.Vector3();
  private camPos = new THREE.Vector3();
  private camLook = new THREE.Vector3();
  private tmpV = new THREE.Vector3();
  private tmpL = new THREE.Vector3();

  readonly wakeX = SPAWN.x;
  readonly wakeZ = SPAWN.z;
  readonly wakeYaw = -0.05;
  readonly wakePitch = -0.04;

  constructor(textures: TextureLibrary) {
    this.group.name = "AirplaneCrashSystem";
    this.rig = buildAircraft(textures.snowCol);
    this.cabinLightF.position.set(2.0, 2.38, 0);
    this.cabinEmergRed.position.set(-0.2, 2.25, 0.32);
    this.cabinLightR.position.set(-2.2, 2.38, 0);

    for (let i = 0; i < 5; i++) {
      const w = i === 0 ? 1.45 : 0.8 + (i % 2) * 0.55;
      const d = i === 0 ? 0.24 : 0.62;
      const chunk = new THREE.Mesh(new THREE.BoxGeometry(w, 0.08, d), i % 2 === 0 ? this.rig.mats.yellow : this.rig.mats.charredMetal);
      chunk.castShadow = true;
      chunk.receiveShadow = true;
      this.group.add(chunk);
      this.debris.push(chunk);
    }

    const groundAt = (x: number, z: number) => sampleHeight(x, z, 0.5);
    this.touchPos.set(150, groundAt(150, 5136) + 1.0, 5136);
    this.frontRest.set(143.5, groundAt(143.5, 5176) - 1.58, 5176);
    this.rearRest.set(162.5, groundAt(162.5, 5173.5) - 0.83, 5173.5);
    this.wingLRest.set(134.5, groundAt(134.5, 5183.5) + 0.25, 5183.5);
    this.wingRRest.set(155.0, groundAt(155.0, 5163.5) + 0.18, 5163.5);
    this.propLRest.set(147.2, groundAt(147.2, 5186.0) + 0.34, 5186.0);

    this.layout = {
      touchX: this.touchPos.x,
      touchZ: this.touchPos.z,
      frontX: this.frontRest.x,
      frontZ: this.frontRest.z,
      rearX: this.rearRest.x,
      rearZ: this.rearRest.z,
      wingLX: this.wingLRest.x,
      wingLZ: this.wingLRest.z,
      propLX: this.propLRest.x,
      propLZ: this.propLRest.z,
      burnX: 141.5,
      burnZ: 5178.0,
    };

    const initParts = this.attachRig(this.rig);
    this.frontHalf = initParts.frontHalf;
    this.rearHalf = initParts.rearHalf;
    this.brokenWingL = initParts.brokenWingL;
    this.brokenWingTipR = initParts.brokenWingTipR;
    this.tumbledPropL = initParts.tumbledPropL;
    this.cargoItems = initParts.cargoItems;
    this.ceilMatF = initParts.ceilMatF;
    this.ceilMatR = initParts.ceilMatR;

    this.fx.buildDisplacedSnowMesh(this.layout, textures);
    this.group.add(this.fx.group);

    this.placeFinalWreck();
    this.rig.root.visible = true;
    this.setWreckVisible(true);
  }

  private attachRig(rig: Rig) {
    rig.root.rotation.order = "YXZ";
    rig.root.position.set(0, 0, 0);
    rig.root.rotation.set(0, 0, 0);
    rig.root.scale.setScalar(1);
    if (rig.props[0]) rig.props[0].blades.rotation.x = 0.72;
    if (rig.props[1]) rig.props[1].blades.rotation.x = 0.32;
    rig.noseGear.rotation.z = Math.PI * 0.45;
    rig.mainGear.forEach((g) => { g.rotation.z = -Math.PI * 0.42; });
    rig.flaps.forEach((f) => { f.rotation.z = THREE.MathUtils.degToRad(26); });

    this.group.add(rig.root);
    const parts = splitAircraftInHalf(rig.root, rig.mats, -0.35, -4.2, 6.2);

    [parts.frontHalf, parts.rearHalf, parts.brokenWingL, parts.brokenWingTipR, parts.tumbledPropL].forEach((g) => {
      g.rotation.order = "YXZ";
      g.scale.setScalar(PLANE_SCALE);
      this.group.add(g);
    });
    parts.cargoItems.forEach((c) => {
      c.scale.setScalar(PLANE_SCALE * 0.92);
      c.rotation.order = "YXZ";
      this.group.add(c);
    });

    parts.frontHalf.add(this.cabinLightF);
    parts.frontHalf.add(this.cabinEmergRed);
    parts.rearHalf.add(this.cabinLightR);

    rig.root.scale.setScalar(PLANE_SCALE);
    rig.noseGear.rotation.z = 0;
    rig.mainGear.forEach((g) => { g.rotation.z = 0; });
    rig.flaps.forEach((f) => { f.rotation.z = THREE.MathUtils.degToRad(10); });
    return parts;
  }

  /** Substitui o rig inicial pelo DHC-6 Twin Otter Polar completo (exterior KBA + interior cabine/cockpit + esquis). */
  async loadDetailedAircraft(textures: TextureLibrary) {
    const detailedRig = await loadPolarAircraftRig(textures.snowCol);
    const oldRoot = this.rig.root;
    const oldPieces = [
      oldRoot,
      this.frontHalf,
      this.rearHalf,
      this.brokenWingL,
      this.brokenWingTipR,
      this.tumbledPropL,
      ...this.cargoItems,
    ];
    for (const o of oldPieces) {
      this.group.remove(o);
    }

    this.rig = detailedRig;
    const parts = this.attachRig(this.rig);
    this.frontHalf = parts.frontHalf;
    this.rearHalf = parts.rearHalf;
    this.brokenWingL = parts.brokenWingL;
    this.brokenWingTipR = parts.brokenWingTipR;
    this.tumbledPropL = parts.tumbledPropL;
    this.cargoItems = parts.cargoItems;
    this.ceilMatF = parts.ceilMatF;
    this.ceilMatR = parts.ceilMatR;
    this.placeFinalWreck();
  }

  private setWreckVisible(v: boolean) {
    this.frontHalf.visible = v;
    this.rearHalf.visible = v;
    this.brokenWingL.visible = v;
    this.brokenWingTipR.visible = v;
    this.tumbledPropL.visible = v;
    this.cargoItems.forEach((c, idx) => { c.visible = v && !this.collectedCargo.has(idx); });
    this.debris.forEach((d) => { d.visible = v; });
    if (this.fx.snowMesh) this.fx.snowMesh.visible = v;
  }

  prepareInitialState(playCutsceneOnStart = true) {
    if (playCutsceneOnStart) {
      this.rig.root.visible = false;
      this.setWreckVisible(false);
      this.active = false;
      this.completed = false;
      this.t = 0;
    } else {
      this.skipToEnd();
    }
  }

  start() {
    this.t = 0;
    this.active = true;
    this.completed = false;
    this.firedFail = false;
    this.firedImpact = false;
    this.collectedCargo.clear();
    this.rig.root.visible = true;
    this.setWreckVisible(false);
  }

  skipToEnd() {
    this.t = CUTSCENE_DURATION;
    this.active = false;
    this.completed = true;
    this.firedFail = true;
    this.firedImpact = true;
    this.rig.root.visible = false;
    this.placeFinalWreck();
    for (let i = 0; i < 24; i++) {
      this.fx.emitZone(0.08, this.fireEngineL, "wreckInferno");
      this.fx.emitZone(0.08, this.fireCenter, "wreckInferno");
      this.fx.emitZone(0.08, this.fireTail, "wreckSmolder");
    }
  }

  private placeScatteredCargo() {
    const placeSnow = (idx: number, x: number, z: number, tiltX: number, yaw: number, tiltZ: number, sink = 0.08) => {
      const item = this.cargoItems[idx];
      if (!item) return;
      item.visible = !this.collectedCargo.has(idx);
      const dh = evaluateCrashSnowField(x, z, this.layout).dh;
      item.position.set(x, sampleHeight(x, z, 0.5) + dh - sink, z);
      item.rotation.set(tiltX, yaw, tiltZ, "YXZ");
    };
    const placeCabinFront = (idx: number, lx: number, lz: number, yaw: number, tiltZ: number) => {
      const item = this.cargoItems[idx];
      if (!item) return;
      item.visible = !this.collectedCargo.has(idx);
      this.tmpV.set(lx, 1.13, lz).applyMatrix4(this.frontHalf.matrixWorld);
      item.position.copy(this.tmpV);
      item.rotation.set(-0.18, -3.88 + yaw, tiltZ, "YXZ");
    };

    // Espalha todas as caixas de suprimentos, kit médico, água, rádio, bote e mochilas caídos na neve ao redor
    const snowSpots: [number, number, number, number, number, number][] = [
      [146.8, 5181.2, 0.35, 0.8, 1.25, 0.14],   // Rations virada na rampa
      [149.4, 5178.8, -0.45, 2.1, 0.92, 0.16],  // Medical caída
      [152.2, 5177.2, 0.25, -0.6, 1.48, 0.18],  // Water meio enterrada
      [154.6, 5180.5, 1.22, 1.4, 0.4, 0.12],    // Supplies tombada
      [148.2, 5183.4, -0.82, 0.3, -1.1, 0.16],  // Tools no monte
      [151.0, 5182.0, 0.4, 2.6, 0.55, 0.12],    // Radio perto da entrada
      [156.4, 5177.5, -1.1, -1.5, 0.3, 0.15],   // Survival (laranja) caída no meio
      [145.6, 5182.8, 0.18, 1.9, -1.35, 0.14],  // First Aid
      [157.8, 5181.8, 0.32, 0.5, 0.22, 0.18],   // Life Raft tombado na neve
      [159.4, 5176.2, -1.3, 1.1, 0.45, 0.10],   // Galão 1
      [153.4, 5175.0, 1.4, -0.7, 0.2, 0.12],    // Galão 2
      [147.0, 5175.4, 0.85, 2.2, -0.5, 0.11],   // Galão 3
      [158.8, 5179.0, 1.25, 0.9, 0.65, 0.12],   // Mochila 1
      [155.1, 5174.1, -1.1, -2.0, 0.35, 0.12],  // Mochila 2
      [146.2, 5179.4, 0.22, 0.4, 1.1, 0.10],    // Bolsa médica vermelha
      [150.2, 5176.1, 0.15, 1.7, 0.08, 0.08],   // Corda 1
      [149.7, 5175.7, 0.25, 0.3, 0.12, 0.09],   // Corda 2
      [142.8, 5184.5, -0.5, 1.2, 0.9, 0.14],    // Caixa extra espalhada
      [153.2, 5183.0, 0.65, -1.8, 0.35, 0.12],  // Mochila/extintor fora
      [157.1, 5171.5, 0.92, 0.2, -0.8, 0.16],   // Caixa junto à cauda
    ];
    let si = 0;
    for (let i = 0; i < this.cargoItems.length; i++) {
      if (i === 1) {
        // Deixa 2 itens caídos junto aos cantos dentro da cabine dianteira sem bloquear a passagem
        placeCabinFront(i, 1.15, 0.55, 0.7, 1.35);
      } else if (i === 0) {
        placeCabinFront(i, 2.35, -0.52, -1.1, 0.95);
      } else {
        const sp = snowSpots[si % snowSpots.length];
        placeSnow(i, sp[0], sp[1], sp[2], sp[3], sp[4], sp[5]);
        si++;
      }
    }
  }

  private placeFinalWreck() {
    this.setWreckVisible(true);
    this.frontHalf.position.copy(this.frontRest);
    this.frontHalf.rotation.set(-0.14, -3.88, -0.10, "YXZ");

    this.rearHalf.position.copy(this.rearRest);
    this.rearHalf.rotation.set(0.18, -0.82, -0.18, "YXZ");

    this.brokenWingL.position.copy(this.wingLRest);
    this.brokenWingL.rotation.set(0.46, -2.95, -0.24, "YXZ");

    this.wingRRest.y = sampleHeight(this.wingRRest.x, this.wingRRest.z, 0.5) + evaluateCrashSnowField(this.wingRRest.x, this.wingRRest.z, this.layout).dh + 0.1;
    this.brokenWingTipR.position.copy(this.wingRRest);
    this.brokenWingTipR.rotation.set(-0.28, -1.9, 0.25, "YXZ");

    this.tumbledPropL.position.copy(this.propLRest);
    this.tumbledPropL.rotation.set(0.42, -1.1, -0.95, "YXZ");

    const spots = [
      [149.2, 5170.0, 0.4, 0.22],
      [154.0, 5164.0, -0.9, -0.16],
      [140.5, 5181.5, 1.2, 0.28],
      [156.8, 5172.0, -0.35, -0.12],
      [146.0, 5168.5, 0.85, 0.14],
    ];
    this.debris.forEach((d, i) => {
      const [dx, dz, ry, rz] = spots[i % spots.length];
      const dh = evaluateCrashSnowField(dx, dz, this.layout).dh;
      d.position.set(dx, sampleHeight(dx, dz, 0.5) + dh + 0.04, dz);
      d.rotation.set(0.08 * (i % 2 ? 1 : -1), ry, rz);
    });

    this.frontHalf.updateMatrixWorld(true);
    this.rearHalf.updateMatrixWorld(true);
    this.invFrontMat.copy(this.frontHalf.matrixWorld).invert();
    this.invRearMat.copy(this.rearHalf.matrixWorld).invert();

    this.fireEngineL.set(3.0, 2.55, -2.85).applyMatrix4(this.frontHalf.matrixWorld);
    this.fireCenter.set(-0.15, 1.85, -1.05).applyMatrix4(this.frontHalf.matrixWorld);
    this.fireTail.set(-2.4, 2.15, 0.7).applyMatrix4(this.rearHalf.matrixWorld);

    this.rig.mats.env.uAirBreakF.value.set(-0.35, 1.6, 0).applyMatrix4(this.frontHalf.matrixWorld);
    this.rig.mats.env.uAirBreakR.value.set(-0.35, 1.6, 0).applyMatrix4(this.rearHalf.matrixWorld);

    this.placeScatteredCargo();
  }

  /** Luzes elétricas com mau contato dentro das duas seções da cabine (oscilações, apagões e faíscas). */
  private updateBrokenLights(dt: number, timeSec: number, cues: CutsceneAudioCue[]) {
    if (!this.completed && (!this.active || this.t < T_IMPACT)) {
      this.cabinLightF.intensity = 0;
      this.cabinLightR.intensity = 0;
      this.cabinEmergRed.intensity = 0;
      return;
    }

    // Padrão determinístico realista de reator defeituoso (aceso -> tremor 26Hz -> apagão -> curto-circuito)
    const segF = Math.floor(timeSec * 1.45);
    const hF = Math.abs(Math.sin(segF * 12.9898) * 43758.5453) % 1;
    let powerF = 0;
    if (hF < 0.28) powerF = 0; // apagão total curto
    else if (hF < 0.62) powerF = Math.sin(timeSec * 46) > -0.15 ? 0.65 + 0.35 * Math.sin(timeSec * 97) : 0.04; // pisca-pisca com defeito
    else powerF = 0.85 + 0.15 * Math.sin(timeSec * 21);

    // Picos bruscos de faísca
    const burst = Math.sin(timeSec * 3.7) * Math.cos(timeSec * 8.3);
    this.sparkCooldown -= dt;
    if (burst > 0.94 && this.sparkCooldown <= 0) {
      this.sparkCooldown = 1.6 + Math.random() * 2.2;
      powerF = 1.75;
      this.tmpV.set(1.9, 2.38, (Math.random() - 0.5) * 0.4).applyMatrix4(this.frontHalf.matrixWorld);
      this.fx.emitSpark(this.tmpV.x, this.tmpV.y, this.tmpV.z);
      cues.push({ type: "spark" });
    }

    const segR = Math.floor(timeSec * 1.1 + 7.4);
    const hR = Math.abs(Math.sin(segR * 78.233) * 19341.123) % 1;
    let powerR = 0;
    if (hR < 0.48) powerR = 0.03; // seção traseira quase sem energia
    else if (hR < 0.82) powerR = Math.sin(timeSec * 38) > 0.1 ? 0.55 : 0.02;
    else powerR = 0.72;

    this.ceilMatF.emissiveIntensity = powerF * 3.2;
    this.cabinLightF.intensity = powerF * 8.5;

    this.ceilMatR.emissiveIntensity = powerR * 2.6;
    this.cabinLightR.intensity = powerR * 6.5;

    // Luz vermelha de emergência pulsando fraco na antepara
    const emerg = 0.25 + 0.75 * Math.max(0, Math.sin(timeSec * 3.2)) * (hF > 0.1 ? 1 : 0.3);
    this.cabinEmergRed.intensity = emerg * 3.6;

    // Tela de instrumentos piscando junto ao curto
    this.rig.mats.screen.emissiveIntensity = powerF > 0.1 ? 0.35 * powerF : 0.04;
  }

  getShelter(wx: number, wy: number, wz: number): number {
    if (!this.completed && (!this.active || this.t < T_IMPACT)) return 0;
    this.tmpL.set(wx, wy, wz).applyMatrix4(this.invFrontMat);
    if (this.tmpL.x > -0.15 && this.tmpL.x < 6.4 && this.tmpL.y > 0.8 && this.tmpL.y < 2.85 && Math.abs(this.tmpL.z) < 0.88) {
      return smoothstep(-0.15, 0.75, this.tmpL.x);
    }
    this.tmpL.set(wx, wy, wz).applyMatrix4(this.invRearMat);
    if (this.tmpL.x < -0.45 && this.tmpL.x > -5.5 && this.tmpL.y > 0.8 && this.tmpL.y < 2.85 && Math.abs(this.tmpL.z) < 0.85) {
      return smoothstep(-0.45, -1.25, this.tmpL.x);
    }
    return 0;
  }

  getShelterMatrices() {
    return {
      on: this.completed || (this.active && this.t >= T_IMPACT),
      m0: this.invFrontMat,
      m1: this.invRearMat,
    };
  }

  getWalkSurface(wx: number, wz: number, curY: number): { y: number; kind: SurfaceKind; powder: number } | null {
    if (!this.completed && (!this.active || this.t < T_IMPACT)) return null;
    const baseTerrain = sampleHeight(wx, wz, 0.5);
    const { dh, inside } = evaluateCrashSnowField(wx, wz, this.layout);
    const snowY = baseTerrain + dh;

    this.tmpL.set(wx, Math.max(curY, snowY), wz).applyMatrix4(this.invFrontMat);
    if (this.tmpL.x >= -0.85 && this.tmpL.x <= 4.75 && Math.abs(this.tmpL.z) <= 0.68) {
      this.tmpV.set(clamp(this.tmpL.x, -0.4, 4.65), 1.13, this.tmpL.z).applyMatrix4(this.frontHalf.matrixWorld);
      if (this.tmpV.y >= snowY - 0.18 && curY >= snowY - 0.55) {
        return { y: this.tmpV.y, kind: "rock", powder: 0 };
      }
    }

    this.tmpL.set(wx, Math.max(curY, snowY), wz).applyMatrix4(this.invRearMat);
    if (this.tmpL.x <= -0.10 && this.tmpL.x >= -3.85 && Math.abs(this.tmpL.z) <= 0.62) {
      this.tmpV.set(clamp(this.tmpL.x, -3.8, -0.35), 1.13, this.tmpL.z).applyMatrix4(this.rearHalf.matrixWorld);
      if (this.tmpV.y >= snowY - 0.18 && curY >= snowY - 0.55) {
        return { y: this.tmpV.y, kind: "rock", powder: 0 };
      }
    }

    if (inside) {
      return { y: snowY, kind: "snow", powder: clamp(0.68 + dh * 0.22, 0.52, 0.96) };
    }
    return null;
  }

  pushOut(pos: THREE.Vector3, r: number) {
    if (!this.completed && (!this.active || this.t < T_IMPACT)) return;
    const rLoc = r / PLANE_SCALE;

    this.tmpL.copy(pos).applyMatrix4(this.invFrontMat);
    const lx = this.tmpL.x, lz = this.tmpL.z;
    let movedF = false;
    if (lx >= -0.65 && lx <= 4.85 && Math.abs(lz) <= 0.72) {
      const aisleMin = -0.444 + rLoc;
      const aisleMax = 0.123 - rLoc;
      if (lz < aisleMin) {
        this.tmpL.z = aisleMin;
        movedF = true;
      } else if (lz > aisleMax) {
        this.tmpL.z = aisleMax;
        movedF = true;
      }
      if (lx > 4.45 - rLoc) {
        this.tmpL.x = 4.45 - rLoc;
        movedF = true;
      }
    } else if (lx >= -0.35 && lx <= 8.05 && Math.abs(lz) < 1.02 + rLoc) {
      const wallOut = lx > 5.0 ? Math.max(0.25, 0.96 * (1 - (lx - 5.0) / 3.2)) : 0.98;
      if (Math.abs(lz) < wallOut + rLoc) {
        if (lx > 5.0 && Math.abs(lz) < 0.45) {
          this.tmpL.x = Math.max(this.tmpL.x, 8.05 + rLoc);
        } else {
          this.tmpL.z = (lz >= 0 ? 1 : -1) * (wallOut + rLoc);
        }
        movedF = true;
      }
    }
    if (movedF) {
      this.tmpL.applyMatrix4(this.frontHalf.matrixWorld);
      pos.x = this.tmpL.x;
      pos.z = this.tmpL.z;
    }

    this.tmpL.copy(pos).applyMatrix4(this.invRearMat);
    const rx = this.tmpL.x, rz = this.tmpL.z;
    let movedR = false;
    if (rx <= -0.15 && rx >= -3.85 && Math.abs(rz) <= 0.65) {
      const wallZ = 0.30; // circulação livre sem atravessar bancos/cargas laterais
      if (Math.abs(rz) > wallZ) {
        this.tmpL.z = Math.sign(rz) * wallZ;
        movedR = true;
      }
      if (rx < -3.55 + rLoc) {
        this.tmpL.x = -3.55 + rLoc;
        movedR = true;
      }
    } else if (rx <= -0.35 && rx >= -8.0 && Math.abs(rz) < 0.95 + rLoc) {
      const taper = rx < -4.2 ? Math.max(0.2, 0.92 * (1 - (-4.2 - rx) / 4.2)) : 0.95;
      if (Math.abs(rz) < taper + rLoc) {
        this.tmpL.z = (rz >= 0 ? 1 : -1) * (taper + rLoc);
        movedR = true;
      }
    }
    if (movedR) {
      this.tmpL.applyMatrix4(this.rearHalf.matrixWorld);
      pos.x = this.tmpL.x;
      pos.z = this.tmpL.z;
    }

    const pushCircle = (cx: number, cz: number, rad: number) => {
      const dx = pos.x - cx, dz = pos.z - cz;
      const d = Math.hypot(dx, dz);
      const minD = rad + r;
      if (d < minD && d > 1e-4) {
        const s = (minD - d) / d;
        pos.x += dx * s;
        pos.z += dz * s;
      }
    };
    pushCircle(this.fireEngineL.x, this.fireEngineL.z, 1.35);
    pushCircle(this.propLRest.x, this.propLRest.z, 0.95);
  }

  getWreckCenter(): THREE.Vector3 {
    return this.fireEngineL;
  }

  /** Retorna o item coletável mais próximo dos destroços ou cabine dentro do alcance do jogador. */
  getNearestCollectable(pos: THREE.Vector3, maxDist = 2.65): { index: number; label: string; dist: number } | null {
    if (!this.completed) return null;
    let best: { index: number; label: string; dist: number } | null = null;
    for (let i = 0; i < this.cargoItems.length; i++) {
      if (this.collectedCargo.has(i)) continue;
      const item = this.cargoItems[i];
      if (!item || !item.visible) continue;
      const dx = item.position.x - pos.x;
      const dz = item.position.z - pos.z;
      const dy = item.position.y - (pos.y + 0.85);
      const d = Math.hypot(dx, dz);
      if (d <= maxDist && Math.abs(dy) <= 1.85 && (!best || d < best.dist)) {
        best = { index: i, label: item.name || "Suprimento", dist: d };
      }
    }
    return best;
  }

  collectCargo(index: number): string | null {
    const item = this.cargoItems[index];
    if (!item || this.collectedCargo.has(index)) return null;
    this.collectedCargo.add(index);
    item.visible = false;
    return item.name || "Suprimento";
  }

  getRemainingCargoPoints(): { x: number; z: number; label: string }[] {
    if (!this.completed) return [];
    const pts: { x: number; z: number; label: string }[] = [];
    for (let i = 0; i < this.cargoItems.length; i++) {
      if (this.collectedCargo.has(i)) continue;
      const c = this.cargoItems[i];
      if (c?.visible) pts.push({ x: c.position.x, z: c.position.z, label: c.name || "Suprimento" });
    }
    return pts;
  }

  update(
    dt: number,
    timeSec: number,
    cam: THREE.PerspectiveCamera,
    viewportH: number,
    wind: THREE.Vector3,
    particles: Particles,
  ): CutsceneFrame {
    const cues: CutsceneAudioCue[] = [];
    const res: CutsceneFrame = {
      active: this.active,
      t: this.t,
      blink: 0,
      fadeBlack: 0,
      blur: 0,
      muffle: 0,
      caption: "",
      rpmL: 0,
      rpmR: 0,
      sputterL: 0,
      camDistToPlane: 999,
      firePower: 0,
      cues,
    };

    this.updateBrokenLights(dt, timeSec, cues);

    // Sujeira realista de neve nas laterais, asas e interior começa ao bater na neve
    if (this.completed) {
      this.rig.mats.env.uAirSnow.value = 1.0;
    } else if (this.active && this.t >= T_IMPACT) {
      this.rig.mats.env.uAirSnow.value = clamp((this.t - T_IMPACT) / 0.85, 0, 1);
    } else {
      this.rig.mats.env.uAirSnow.value = 0.0;
    }

    if (!this.active) {
      if (this.completed) {
        this.fx.emitZone(dt, this.fireEngineL, "wreckInferno");
        this.fx.emitZone(dt, this.fireCenter, "wreckInferno");
        this.fx.emitZone(dt, this.fireTail, "wreckSmolder");
        res.firePower = 1.0;
      }
      this.fx.update(dt, timeSec, viewportH, cam.fov, wind, this.fireEngineL, res.firePower, cam.position);
      return res;
    }

    this.t += dt;
    const t = this.t;
    res.t = t;

    if (t >= CUTSCENE_DURATION) {
      this.active = false;
      this.completed = true;
      this.placeFinalWreck();
      res.active = false;
      res.firePower = 1.0;
      this.fx.update(dt, timeSec, viewportH, cam.fov, wind, this.fireEngineL, 1.0, cam.position);
      return res;
    }

    // ----------------- FASE 1 & 2: BEM ACIMA DAS MONTANHAS VENDO O CENÁRIO -> FALHA -> MERGULHO -----------------
    if (t < T_IMPACT) {
      this.rig.root.visible = true;
      this.setWreckVisible(false);

      const u = clamp(t / T_IMPACT, 0, 1);
      // Começa longe sobre a cordilheira norte (z=3350), bem alto acima dos picos para enquadrar o cenário inteiro!
      const px = lerp(195, this.touchPos.x, smoothstep(0.15, 0.95, u)) + Math.sin(t * 0.9) * 3.8 * smoothstep(T_FAIL, T_IMPACT, t);
      const pz = lerp(3350, this.touchPos.z, Math.pow(u, 1.08));
      const gUnder = sampleHeight(px, pz, 1);

      let alt = lerp(385, 175, smoothstep(0, T_FAIL / T_IMPACT, u));
      if (t >= T_FAIL) {
        const df = clamp((t - T_FAIL) / (T_IMPACT - T_FAIL), 0, 1);
        alt = lerp(175, 1.2, Math.pow(df, 1.32));
      }
      const py = Math.max(gUnder + 24, 240 + alt * 0.65) * (1 - smoothstep(T_DIVE, T_IMPACT, t)) + (gUnder + alt) * smoothstep(T_DIVE, T_IMPACT, t);

      this.planePrevPos.copy(this.planePos);
      this.planePos.set(px, py, pz);
      if (t > 0.02 && dt > 0.001) {
        this.planeVel.subVectors(this.planePos, this.planePrevPos).divideScalar(dt);
      } else {
        this.planeVel.set(-2, -16, 120);
      }

      const failK = smoothstep(T_FAIL, T_FAIL + 1.2, t);
      const diveK = smoothstep(T_FAIL + 0.4, T_DIVE + 0.6, t);
      const wobble = failK * (Math.sin(t * 3.1) * 0.14 + Math.cos(t * 5.2) * 0.07);
      const roll = -0.05 + failK * (-0.54 + Math.sin(t * 1.9) * 0.16) - diveK * 0.18 + wobble * 0.5;
      const pitch = -0.05 - diveK * 0.28 + Math.sin(t * 2.4) * 0.04 * failK;
      const yaw = -1.59 + wobble * 0.16 - diveK * 0.08;

      this.rig.root.position.copy(this.planePos);
      this.rig.root.rotation.set(roll, yaw, pitch, "YXZ");

      let rpmL = 0.92;
      let sputter = 0;
      if (t >= T_FAIL) {
        if (!this.firedFail) {
          this.firedFail = true;
          cues.push({ type: "engineFail" });
        }
        const fT = t - T_FAIL;
        sputter = smoothstep(0, 0.28, fT);
        const cough = fT < 2.2 ? Math.max(0, Math.sin(fT * 14) * 0.18 * (1 - fT / 2.2)) : 0;
        rpmL = Math.max(0, lerp(0.85, 0.02, clamp(fT / 1.9, 0, 1)) + cough);
      }
      const rpmR = t < T_DIVE ? 0.94 : lerp(0.94, 0.72, (t - T_DIVE) / (T_IMPACT - T_DIVE));
      res.rpmL = rpmL;
      res.rpmR = rpmR;
      res.sputterL = sputter;

      this.rig.apply(
        {
          rpmL,
          rpmR,
          gear: smoothstep(T_FAIL + 1.2, T_IMPACT - 0.8, t) * 0.5,
          flaps: failK * 22,
          aileron: failK * Math.sin(t * 2.8) * 0.75,
          elevator: diveK * -0.45,
          rudder: failK * 0.5,
          nav: true,
          strobe: true,
          landing: t > T_FAIL + 1.0,
          cabin: true,
        },
        timeSec,
        dt,
      );

      this.rig.root.updateMatrixWorld(true);
      this.nacPosL.set(3.15, 2.66, -2.85).applyMatrix4(this.rig.root.matrixWorld);

      if (t >= T_FAIL) {
        this.smokeEmitDist += Math.hypot(this.planeVel.x, this.planeVel.y, this.planeVel.z) * dt;
        const stepM = 0.9;
        while (this.smokeEmitDist >= stepM) {
          this.smokeEmitDist -= stepM;
          this.fx.emitZone(0.06, this.nacPosL, "flightEngine", this.planeVel);
        }
        if (Math.sin(t * 23) > 0.1) {
          this.fx.emitZone(dt * 0.9, this.nacPosL, "flightEngine", this.planeVel);
        }
      }

      if (t < T_FAIL + 0.35) {
        // Grande plano panorâmico alto acima das montanhas mostrando todo o cenário glacial abaixo!
        const k1 = smoothstep(0, T_FAIL + 0.35, t);
        this.camPos.set(px + lerp(48, 22, k1), py + lerp(16, 7.5, k1), pz + lerp(86, 36, k1));
        this.camLook.set(px - 6, py - 4, pz - 42);
        cam.fov = lerp(42, 46, k1);
        res.caption = t < 2.8 ? "Aproximação · Cordilheira Antártica" : "";
      } else if (t < T_DIVE) {
        const k2 = clamp((t - (T_FAIL + 0.35)) / (T_DIVE - (T_FAIL + 0.35)), 0, 1);
        const sh = (1 - Math.exp(-k2 * 3)) * 0.28;
        this.camPos.set(
          this.nacPosL.x + lerp(16, 18, k2) + Math.sin(timeSec * 31) * sh,
          this.nacPosL.y + lerp(5.5, 6.8, k2) + Math.cos(timeSec * 27) * sh,
          this.nacPosL.z + lerp(14, 9, k2) + Math.sin(timeSec * 19) * sh,
        );
        this.camLook.copy(this.nacPosL).lerp(this.planePos, 0.35).add(new THREE.Vector3(0, -1.5, 0));
        cam.fov = lerp(48, 56, k2);
        res.blur = k2 * 0.3;
        res.caption = t < T_FAIL + 2.4 ? "Falha no motor esquerdo!" : "";
      } else {
        const k3 = clamp((t - T_DIVE) / (T_IMPACT - T_DIVE), 0, 1);
        const baseY = sampleHeight(178, 5178, 0.5) + 3.0;
        this.camPos.set(
          lerp(180, 174, k3) + Math.sin(timeSec * 41) * k3 * 0.22,
          baseY + Math.cos(timeSec * 35) * k3 * 0.16,
          lerp(5184, 5176, k3),
        );
        this.camLook.set(px, Math.max(gUnder + 2.5, py + 1.4), pz);
        cam.fov = lerp(44, 54, k3);
        res.blur = 0.3 + k3 * 0.38;
      }

      cam.position.copy(this.camPos);
      cam.lookAt(this.camLook);
      cam.updateProjectionMatrix();
      res.camDistToPlane = this.camPos.distanceTo(this.planePos);
      res.firePower = sputter * 0.4;
      this.fx.update(dt, timeSec, viewportH, cam.fov, wind, this.nacPosL, res.firePower, cam.position);
      return res;
    }

    // ----------------- FASE 3: IMPACTO NA NEVE FOFA, PARTINDO AO MEIO & ASAS/HÉLICE/CAIXAS JOGADAS -----------------
    if (t < T_WAKE_START) {
      this.rig.root.visible = false;
      this.setWreckVisible(true);

      if (!this.firedImpact) {
        this.firedImpact = true;
        cues.push({ type: "impact" });
        this.fx.burstImpact(this.touchPos.x, this.touchPos.y, this.touchPos.z);
        particles.emitPuff(this.touchPos.x, this.touchPos.y + 0.3, this.touchPos.z, 80, 11, 9.5, 2.5, 0.92, 3.6, wind);
      }

      const skidU = clamp((t - T_IMPACT) / 1.55, 0, 1);
      const skidEase = 1 - Math.pow(1 - skidU, 2.2);

      this.frontHalf.position.lerpVectors(this.touchPos, this.frontRest, skidEase);
      const fDh = evaluateCrashSnowField(this.frontHalf.position.x, this.frontHalf.position.z, this.layout).dh;
      this.frontHalf.position.y = sampleHeight(this.frontHalf.position.x, this.frontHalf.position.z, 0.5) + fDh * skidEase - lerp(0.25, 1.32, skidEase);
      this.frontHalf.rotation.set(lerp(-0.48, -0.22, skidEase), lerp(-1.62, -3.88, skidEase), lerp(-0.24, -0.14, skidEase), "YXZ");

      const tailArc = Math.sin(skidEase * Math.PI) * 1.4;
      this.rearHalf.position.lerpVectors(this.touchPos, this.rearRest, skidEase);
      this.rearHalf.position.y = sampleHeight(this.rearHalf.position.x, this.rearHalf.position.z, 0.5) - lerp(0.15, 1.42, skidEase) + tailArc;
      this.rearHalf.rotation.set(lerp(-0.25, 0.24, skidEase), lerp(-1.55, -0.82, skidEase), lerp(0.15, -0.22, skidEase), "YXZ");

      this.brokenWingL.position.lerpVectors(this.touchPos, this.wingLRest, skidEase);
      this.brokenWingL.position.y += Math.sin(skidEase * Math.PI) * 2.2;
      this.brokenWingL.rotation.set(lerp(-0.4, 0.46, skidEase), lerp(-1.6, -2.95, skidEase), lerp(0.6, -0.24, skidEase), "YXZ");

      this.brokenWingTipR.position.lerpVectors(this.touchPos, this.wingRRest, skidEase);
      this.brokenWingTipR.position.y += Math.sin(skidEase * Math.PI) * 2.6;
      this.brokenWingTipR.rotation.set(-0.28, lerp(-0.2, -1.9, skidEase), 0.25, "YXZ");

      this.tumbledPropL.position.lerpVectors(this.touchPos, this.propLRest, skidEase);
      this.tumbledPropL.position.y += Math.sin(skidEase * Math.PI) * 3.1;
      this.tumbledPropL.rotation.set(lerp(0.1, 0.42, skidEase) + (1 - skidEase) * 6, -1.1, lerp(0, -0.95, skidEase), "YXZ");

      this.frontHalf.updateMatrixWorld(true);
      this.rearHalf.updateMatrixWorld(true);
      this.placeScatteredCargo();

      this.snowPuffAcc += dt * (1 - skidU * 0.7);
      if (this.snowPuffAcc > 0.045) {
        this.snowPuffAcc = 0;
        particles.emitPuff(
          this.frontHalf.position.x + (Math.random() - 0.5) * 4.5,
          this.frontHalf.position.y + 0.8,
          this.frontHalf.position.z + (Math.random() - 0.5) * 4.5,
          10, 4.5, 3.8, 1.8, 0.82, 2.4, wind,
        );
      }

      this.tmpV.set(3.0, 2.55, -2.85).applyMatrix4(this.frontHalf.matrixWorld);
      this.fx.emitZone(dt, this.tmpV, "wreckInferno");
      this.fx.emitZone(dt, this.rearHalf.position, "wreckSmolder");

      const shakeAmt = Math.max(0.05, (1 - skidU) * 0.82);
      const baseY = sampleHeight(174, 5188, 0.5) + 2.4;
      this.camPos.set(
        174 + Math.sin(timeSec * 47) * shakeAmt,
        baseY + Math.cos(timeSec * 53) * shakeAmt * 0.7,
        5188 + Math.cos(timeSec * 39) * shakeAmt * 0.6,
      );
      this.camLook.copy(this.frontHalf.position).add(new THREE.Vector3(0, 1.5, 0));
      cam.position.copy(this.camPos);
      cam.lookAt(this.camLook);
      cam.fov = lerp(52, 62, smoothstep(T_IMPACT, T_BLACKOUT_IN, t));
      cam.updateProjectionMatrix();

      res.blur = clamp((1 - skidU) * 0.85, 0.15, 0.85);
      if (t >= T_BLACKOUT_IN) {
        const bk = clamp((t - T_BLACKOUT_IN) / (T_WAKE_START - T_BLACKOUT_IN), 0, 1);
        res.fadeBlack = smoothstep(0, 0.9, bk);
        res.muffle = res.fadeBlack * 0.85;
      }
      res.firePower = 1.2;
      this.fx.update(dt, timeSec, viewportH, cam.fov, wind, this.tmpV, 1.25, cam.position);
      return res;
    }

    // ----------------- FASE 4: PRIMEIRA PESSOA ACORDANDO PISCANDO -----------------
    this.placeFinalWreck();
    this.fx.emitZone(dt, this.fireEngineL, "wreckInferno");
    this.fx.emitZone(dt, this.fireCenter, "wreckInferno");
    this.fx.emitZone(dt, this.fireTail, "wreckSmolder");

    const wt = t - T_WAKE_START;
    res.fadeBlack = Math.max(0, 1 - smoothstep(0.0, 0.55, wt));

    let blink = 0;
    if (wt < 1.35) {
      const a = smoothstep(0.15, 0.85, wt);
      const close1 = smoothstep(0.92, 1.32, wt);
      blink = lerp(0.96, 0.42, a) + close1 * 0.52;
    } else if (wt < 2.85) {
      const o2 = smoothstep(1.35, 2.15, wt);
      const close2 = smoothstep(2.35, 2.72, wt);
      blink = lerp(0.94, 0.16, o2) + close2 * 0.72;
    } else if (wt < 4.3) {
      const o3 = smoothstep(2.85, 3.45, wt);
      const quickB = Math.sin(clamp((wt - 3.65) / 0.48, 0, 1) * Math.PI);
      blink = lerp(0.88, 0.0, o3) + quickB * 0.68;
    }
    res.blink = clamp(blink, 0, 1);
    res.muffle = clamp(1 - wt / 3.4, 0, 0.72);
    res.blur = clamp((1 - wt / 3.6) * 0.42, 0, 0.45);

    const wakeG = sampleHeight(this.wakeX, this.wakeZ, 0.5) + evaluateCrashSnowField(this.wakeX, this.wakeZ, this.layout).dh;
    const riseK = smoothstep(1.5, 4.4, wt);
    const fx = -Math.sin(this.wakeYaw), fz = -Math.cos(this.wakeYaw);
    const camY = wakeG + lerp(0.56, 1.67, riseK) + Math.sin(wt * 2.2) * 0.03 * (1 - riseK);
    cam.position.set(this.wakeX + fx * lerp(0.0, 0.16, riseK), camY, this.wakeZ + fz * lerp(0.0, 0.16, riseK));
    const headRoll = lerp(0.24, 0.0, riseK) + Math.sin(wt * 1.9) * 0.04 * (1 - riseK);
    const headPitch = lerp(0.06, this.wakePitch, riseK);
    const headYaw = this.wakeYaw + lerp(0.14, 0.0, riseK);
    cam.rotation.set(headPitch, headYaw, headRoll, "YXZ");
    cam.fov = lerp(64, 72, smoothstep(0.5, 4.2, wt));
    cam.updateProjectionMatrix();

    res.firePower = 1.05;
    this.fx.update(dt, timeSec, viewportH, cam.fov, wind, this.fireEngineL, 1.05, cam.position);
    return res;
  }

  dispose() {
    this.fx.dispose();
    this.group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        const arr = Array.isArray(m.material) ? m.material : [m.material];
        for (const mt of arr) mt?.dispose();
      }
    });
  }
}
