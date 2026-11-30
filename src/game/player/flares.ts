// SINALIZADORES — objetos reais caídos na neve, coleta pelo sistema de interação,
// modelo preso à mão do rig e uma única SpotLight vermelha com sombras reais.
import * as THREE from "three";
import type { Quality } from "../core/config";
import type { SnowCharacter } from "./character";
import type { Player } from "./player";

export interface FlareCollectable {
  id: number;
  label: string;
  dist: number;
  kind: "flare";
}

interface GroundFlare {
  id: number;
  group: THREE.Group;
  collected: boolean;
}

const SPOTS: readonly [number, number, number][] = [
  [150.8, 5192.5, 0.35],
  [146.2, 5183.6, -0.65],
  [155.8, 5171.0, 0.80],
  [139.6, 5180.4, -0.20],
];

export class FlareSystem {
  readonly group = new THREE.Group();
  private flares: GroundFlare[] = [];
  private heldGroup: THREE.Group;
  private groundLight = new THREE.PointLight(0xff1206, 0, 9, 1.8);
  private heldLight = new THREE.SpotLight(0xff1005, 0, 32, 0.74, 0.64, 1.65);
  private heldTipMat = new THREE.MeshStandardMaterial({
    color: 0xff2a0a,
    emissive: 0xff1003,
    emissiveIntensity: 7,
    roughness: 0.32,
    metalness: 0.05,
  });
  private groundTipMat = this.heldTipMat.clone();
  private bodyMat = new THREE.MeshStandardMaterial({ color: 0x6f0d08, roughness: 0.58, metalness: 0.24 });
  private bandMat = new THREE.MeshStandardMaterial({ color: 0x1b2026, roughness: 0.36, metalness: 0.72 });
  private bodyGeo = new THREE.CylinderGeometry(0.025, 0.027, 0.26, 12);
  private tipGeo = new THREE.SphereGeometry(0.031, 12, 8);
  private bandGeo = new THREE.CylinderGeometry(0.028, 0.028, 0.026, 12);
  private handPos = new THREE.Vector3();
  private handDir = new THREE.Vector3();
  private handRot = new THREE.Quaternion();
  private lightTargetPos = new THREE.Vector3();
  private lastShadowPos = new THREE.Vector3();
  private lastShadowTarget = new THREE.Vector3();
  private shadowClock = 0;
  private shadowHz = 30;
  private shadowPrimed = false;
  private active = false;
  private heldCount = 0;
  heldActive = false;

  constructor(private groundAt: (x: number, z: number) => number) {
    this.group.name = "EmergencyFlares";
    this.group.visible = false;
    this.groundTipMat.emissiveIntensity = 4.2;
    for (let i = 0; i < SPOTS.length; i++) {
      const [x, z, yaw] = SPOTS[i];
      const model = this.makeModel(false);
      model.position.set(x, this.groundAt(x, z) + 0.035, z);
      model.rotation.set(0.08, yaw, Math.PI * 0.5 + (i % 2 ? 0.12 : -0.08), "YXZ");
      this.group.add(model);
      this.flares.push({ id: i, group: model, collected: false });
    }

    this.heldGroup = this.makeModel(true);
    this.heldGroup.visible = false;
    this.group.add(this.heldGroup);

    this.groundLight.castShadow = false;
    this.heldLight.castShadow = false;
    this.heldLight.shadow.mapSize.set(512, 512);
    this.heldLight.shadow.camera.near = 0.10;
    this.heldLight.shadow.camera.far = 30;
    this.heldLight.shadow.bias = -0.00025;
    this.heldLight.shadow.normalBias = 0.025;
    this.heldLight.shadow.radius = 2;
    this.heldLight.shadow.autoUpdate = false;
    this.heldLight.shadow.needsUpdate = true;
    this.group.add(this.groundLight, this.heldLight, this.heldLight.target);
  }

  private makeModel(held: boolean): THREE.Group {
    const g = new THREE.Group();
    g.name = held ? "Sinalizador na mão" : "Sinalizador caído";
    const body = new THREE.Mesh(this.bodyGeo, this.bodyMat);
    body.castShadow = true;
    body.receiveShadow = true;
    const band = new THREE.Mesh(this.bandGeo, this.bandMat);
    band.position.y = -0.055;
    band.castShadow = true;
    const tip = new THREE.Mesh(this.tipGeo, held ? this.heldTipMat : this.groundTipMat);
    tip.position.y = 0.145;
    tip.scale.set(0.86, 1.25, 0.86);
    g.add(body, band, tip);
    return g;
  }

  reset() {
    this.active = true;
    this.group.visible = true;
    this.heldCount = 0;
    this.heldActive = false;
    this.shadowPrimed = false;
    this.heldGroup.visible = false;
    this.heldLight.intensity = 0;
    this.heldLight.castShadow = false;
    for (const flare of this.flares) {
      const [x, z] = SPOTS[flare.id];
      flare.collected = false;
      flare.group.visible = true;
      flare.group.position.y = this.groundAt(x, z) + 0.035;
    }
  }

  getNearestCollectable(pos: THREE.Vector3, maxDist = 2.65): FlareCollectable | null {
    if (!this.active) return null;
    let best: FlareCollectable | null = null;
    for (const flare of this.flares) {
      if (flare.collected || !flare.group.visible) continue;
      const dx = flare.group.position.x - pos.x;
      const dz = flare.group.position.z - pos.z;
      const dy = flare.group.position.y - (pos.y + 0.75);
      const dist = Math.hypot(dx, dz);
      if (dist <= maxDist && Math.abs(dy) <= 1.8 && (!best || dist < best.dist)) {
        best = { id: flare.id, label: "sinalizador de emergência", dist, kind: "flare" };
      }
    }
    return best;
  }

  collect(id: number): boolean {
    const flare = this.flares[id];
    if (!flare || flare.collected) return false;
    flare.collected = true;
    flare.group.visible = false;
    this.heldCount++;
    this.setHeld(true);
    return true;
  }

  toggleHeld(): boolean {
    this.setHeld(!this.heldActive);
    return this.heldActive;
  }

  private setHeld(on: boolean) {
    this.heldActive = on && this.heldCount > 0;
    this.shadowPrimed = false;
    this.heldLight.shadow.needsUpdate = true;
    this.heldGroup.visible = this.heldActive;
    this.heldLight.castShadow = this.heldActive;
    if (!this.heldActive) this.heldLight.intensity = 0;
  }

  getRemainingPoints(): { x: number; z: number; label: string }[] {
    if (!this.active) return [];
    return this.flares.filter((f) => !f.collected && f.group.visible).map((f) => ({
      x: f.group.position.x,
      z: f.group.position.z,
      label: "Sinalizador",
    }));
  }

  setQuality(q: Quality) {
    this.shadowHz = q === "ultra" ? 60 : q === "high" ? 30 : q === "medium" ? 24 : 15;
    const size = q === "ultra" ? 1024 : q === "low" ? 256 : 512;
    this.shadowPrimed = false;
    if (this.heldLight.shadow.mapSize.x === size) return;
    this.heldLight.shadow.mapSize.set(size, size);
    if (this.heldLight.shadow.map) {
      this.heldLight.shadow.map.dispose();
      this.heldLight.shadow.map = null;
    }
  }

  update(timeSec: number, player: Player, character: SnowCharacter, night: number, characterVisible = true, dt = 1 / 60) {
    if (!this.active) return;
    const flicker = 0.91 + 0.06 * Math.sin(timeSec * 17.3) + 0.03 * Math.sin(timeSec * 41.7);
    this.heldTipMat.emissiveIntensity = 6.4 * flicker;
    this.groundTipMat.emissiveIntensity = 3.8 * flicker;

    let nearest: GroundFlare | null = null;
    let nearestD2 = 18 * 18;
    for (const flare of this.flares) {
      if (flare.collected || !flare.group.visible) continue;
      const d2 = flare.group.position.distanceToSquared(player.pos);
      if (d2 < nearestD2) {
        nearestD2 = d2;
        nearest = flare;
      }
    }
    if (nearest) {
      this.groundLight.position.copy(nearest.group.position);
      this.groundLight.position.y += 0.13;
      this.groundLight.intensity = (2.2 + night * 2.2) * flicker;
    } else {
      this.groundLight.intensity = 0;
    }

    if (!characterVisible || !this.heldActive || !character.getRightHandPose(this.handPos, this.handDir, this.handRot)) {
      this.heldGroup.visible = false;
      this.heldLight.intensity = 0;
      this.heldLight.castShadow = false;
      return;
    }
    this.heldGroup.visible = true;
    this.heldGroup.position.copy(this.handPos).addScaledVector(this.handDir, 0.055);
    this.heldGroup.quaternion.copy(this.handRot);

    const cp = Math.cos(player.pitch);
    const fx = -Math.sin(player.yaw) * cp;
    const fy = Math.sin(player.pitch);
    const fz = -Math.cos(player.yaw) * cp;
    this.heldLight.position.copy(this.handPos);
    this.lightTargetPos.copy(this.handPos).set(
      this.handPos.x + fx * 7,
      this.handPos.y + fy * 7 - 0.35,
      this.handPos.z + fz * 7,
    );
    this.heldLight.target.position.copy(this.lightTargetPos);
    this.heldLight.target.updateMatrixWorld();
    this.heldLight.intensity = (18 + night * 14) * flicker;
    this.heldLight.castShadow = true;
    this.shadowClock += dt;
    const moved = this.lastShadowPos.distanceToSquared(this.handPos) > 0.00004 ||
      this.lastShadowTarget.distanceToSquared(this.lightTargetPos) > 0.0025;
    if (this.shadowClock >= 1 / this.shadowHz && (moved || !this.shadowPrimed)) {
      this.shadowClock = 0;
      this.shadowPrimed = true;
      this.heldLight.shadow.needsUpdate = true;
      this.lastShadowPos.copy(this.handPos);
      this.lastShadowTarget.copy(this.lightTargetPos);
    }
  }

  dispose() {
    this.heldLight.shadow.map?.dispose();
    for (const geo of [this.bodyGeo, this.tipGeo, this.bandGeo]) geo.dispose();
    for (const mat of [this.bodyMat, this.bandMat, this.heldTipMat, this.groundTipMat]) mat.dispose();
  }
}
