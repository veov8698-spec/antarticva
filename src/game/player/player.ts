// JOGADOR 3ª / 1ª PESSOA — movimentação com peso, câmera cinematográfica com balanço ao andar/correr,
// sincronização de animações (Mixamo retargeted), afundamento de botas na neve, acúmulo de neve no traje,
// pegadas variáveis, gelo escorregadio, quebra de gelo frágil, natação/hipotermia e modo de voo.
import * as THREE from "three";
import { sampleHeight } from "../world/heightfield";
import { probeSurface, makeSurface, type SurfaceInfo, type SurfaceKind } from "../world/surface";
import type { LakeSystem } from "../world/lakes";
import type { RiverHit } from "../world/rivers";
import type { FootprintField } from "./footprints";
import type { Particles } from "../weather/particles";
import type { CharacterMotion, LocoState } from "./character";
import { WORLD_LIMIT } from "../core/config";
import { clamp, lerp } from "../core/noise";

export interface Colliders {
  pushOut(p: THREE.Vector3, r: number): void;
}

export interface PlayerEvents {
  step?: (kind: SurfaceKind, run: boolean, powder: number) => void;
  land?: (speed: number, kind: SurfaceKind) => void;
  splash?: () => void;
  crack?: (intensity: number) => void;
  jump?: () => void;
  toggleFlight?: () => void;
  toggleCamera?: () => void;
  gather?: () => void;
  useQuickSlot?: (slotIdx: number) => void;
}

const FLIGHT_SPEEDS = [45, 230, 950];
const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export interface GroundOverrideResult {
  y: number;
  kind?: SurfaceKind;
  powder?: number;
  caveId?: string;
  interior?: boolean;
}

export class Player {
  pos = new THREE.Vector3(150, 0, 5200);
  vel = new THREE.Vector3();
  yaw = 0;
  charYaw = 0;
  pitch = 0;
  roll = 0;
  keys = new Set<string>();
  cameraMode: "third" | "first" = "first";
  camDist = 1.92;
  flight = false;
  flightLevel = 1;
  flightMul = 1;
  onGround = false;
  mode: "walk" | "run" | "swim" | "fly" | "slide" | "climb" | "gather" = "walk";
  locoState: LocoState = "idle";
  surface: SurfaceInfo = makeSurface();
  hypothermia = 0;
  message = "";
  msgTimer = 0;
  speed = 0;
  fovBoost = 0;
  locked = false;
  events: PlayerEvents = {};
  colliders: Colliders | null = null;
  groundOverride: ((x: number, z: number, curY: number) => GroundOverrideResult | null) | null = null;
  shelterFactor: ((x: number, y: number, z: number) => number) | null = null;
  riverQuery: ((x: number, z: number) => RiverHit | null) | null = null;
  sheltered = 0;
  mouseSens = 1;
  fallStart = 0;
  lastSafe = new THREE.Vector3(150, 0, 5200);

  suitSnow = 0.22;
  suitWindSnow = 0.26;
  suitWet = 0;
  lensWet = 0.06;
  lensFrost = 0.04;
  injured = 0.85;
  baseInjured = 0.85;
  climbRopeBonus = false;
  canClimb = false;
  climbing = false;
  menuOpen = false;
  crouch = false;
  sink = 0;

  private gatherTimer = 0;
  private gatherDuration = 0.85;
  private climbSpeed = 0;
  private menuCamBlend = 0;
  private menuCamPos = new THREE.Vector3();
  private menuCamLook = new THREE.Vector3();
  private footLDown = true;
  private footRDown = true;
  private footStepAgeL = 0;
  private footStepAgeR = 0;
  private runCamSm = 0;
  private usingBoneSteps = false;

  private eyeH = 1.72;
  private bobDist = 0;
  private strideDist = 0;
  private stepLeft = false;
  private bobAmp = 0;
  private landDip = 0;
  private rollSm = 0;
  private pitchSm = 0;
  private strafeSm = 0;
  private slopeFwd = 0;
  private slopeRight = 0;
  private airTime = 0;
  private safeT = 0;
  private crackT = 0;
  private wasWater = false;
  private slideT = 0;
  private stormLevel = 0;
  private camPivotSm = new THREE.Vector3();
  private camInit = false;
  private dom: HTMLElement | null = null;
  private dragging = false;
  private lastX = 0;
  private lastY = 0;

  constructor(private lakes: LakeSystem, private foot: FootprintField, private particles: Particles) {}

  attach(dom: HTMLElement) {
    this.dom = dom;
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    dom.addEventListener("mousedown", this.onMouseDown);
    window.addEventListener("mouseup", this.onMouseUp);
    document.addEventListener("mousemove", this.onMouse);
    document.addEventListener("pointerlockchange", this.onLock);
    window.addEventListener("wheel", this.onWheel, { passive: true });
    window.addEventListener("blur", this.onBlur);
  }
  detach() {
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    this.dom?.removeEventListener("mousedown", this.onMouseDown);
    window.removeEventListener("mouseup", this.onMouseUp);
    document.removeEventListener("mousemove", this.onMouse);
    document.removeEventListener("pointerlockchange", this.onLock);
    window.removeEventListener("wheel", this.onWheel);
    window.removeEventListener("blur", this.onBlur);
  }
  private onBlur = () => {
    this.keys.clear();
    this.dragging = false;
  };
  private onMouseDown = (e: MouseEvent) => {
    if (e.button === 0) {
      this.dragging = true;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
    }
  };
  private onMouseUp = () => {
    this.dragging = false;
  };
  requestLock() {
    try {
      const res = this.dom?.requestPointerLock?.() as unknown as Promise<void> | undefined;
      res?.catch?.(() => {});
    } catch {
      // ignora restrição de pointer lock em frames embutidos
    }
  }
  private onLock = () => {
    this.locked = document.pointerLockElement === this.dom;
    if (!this.locked) this.keys.clear();
  };
  private onKeyDown = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement)?.tagName === "INPUT") return;
    if (e.repeat) return;
    this.keys.add(e.code);
    if (this.menuOpen) return;
    if (e.code === "KeyF") this.events.toggleFlight?.();
    if (e.code === "KeyV") this.events.toggleCamera?.();
    if (e.code === "KeyG") this.events.gather?.();
    if (e.code === "KeyR") this.respawn("Retornou ao último ponto seguro.");
    if (e.code >= "Digit1" && e.code <= "Digit6") {
      this.events.useQuickSlot?.(parseInt(e.code.slice(5), 10) - 1);
    }
  };
  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };
  private onMouse = (e: MouseEvent) => {
    if (this.menuOpen) return;
    let dx = 0;
    let dy = 0;
    if (this.locked) {
      dx = e.movementX;
      dy = e.movementY;
    } else if (this.dragging && (e.buttons & 1)) {
      dx = e.movementX || e.clientX - this.lastX;
      dy = e.movementY || e.clientY - this.lastY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
    } else {
      return;
    }
    const s = 0.0022 * this.mouseSens;
    this.yaw -= dx * s;
    const minP = this.cameraMode === "third" && !this.flight ? -0.95 : -1.45;
    const maxP = this.cameraMode === "third" && !this.flight ? 1.15 : 1.5;
    this.pitch = clamp(this.pitch - dy * s, minP, maxP);
  };
  private onWheel = (e: WheelEvent) => {
    if (!this.locked && e.target !== this.dom) return;
    if (this.flight) {
      this.flightMul = clamp(this.flightMul * (e.deltaY < 0 ? 1.18 : 1 / 1.18), 0.15, 10);
    } else if (this.cameraMode === "third") {
      this.camDist = clamp(this.camDist + (e.deltaY > 0 ? 0.22 : -0.22), 1.3, 3.8);
    }
  };

  triggerGather(duration = 0.85) {
    if (this.flight || this.mode === "swim" || this.climbing) return;
    this.gatherDuration = clamp(duration, 0.5, 2.0);
    this.gatherTimer = this.gatherDuration;
  }

  get isGathering() {
    return this.gatherTimer > 0;
  }

  get gatherProgress() {
    return this.gatherTimer > 0 ? clamp(1 - this.gatherTimer / this.gatherDuration, 0, 1) : 1;
  }

  say(t: string, secs = 3.2) {
    this.message = t;
    this.msgTimer = secs;
  }

  setFlight(on: boolean) {
    if (on === this.flight) return;
    this.flight = on;
    this.camInit = false;
    if (on) {
      this.vel.set(0, 0, 0);
      this.say("Modo de voo — Espaço sobe · Ctrl desce · Shift acelera · Roda do mouse ajusta a velocidade", 4.5);
    } else {
      this.say("Modo de voo desativado", 1.8);
    }
  }

  setCameraMode(mode: "third" | "first") {
    if (mode === this.cameraMode) return;
    this.cameraMode = mode;
    this.camInit = false;
    if (mode === "third") this.pitch = clamp(this.pitch, -0.95, 1.15);
    this.say(mode === "third" ? "Câmera em 3ª pessoa" : "Câmera em 1ª pessoa", 1.8);
  }

  teleport(x: number, z: number, yaw: number, flyAlt?: number) {
    this.pos.set(x, 0, z);
    const g = this.ground(x, z);
    this.pos.y = flyAlt !== undefined ? g + flyAlt : g + 0.05;
    this.vel.set(0, 0, 0);
    this.yaw = yaw;
    this.charYaw = yaw;
    this.pitch = flyAlt !== undefined ? -0.25 : 0.02;
    this.hypothermia = 0;
    this.suitWet = 0;
    this.lensWet = 0.04;
    this.lensFrost = 0.03;
    this.camInit = false;
    this.lastSafe.copy(this.pos);
    this.foot.follow(x, z);
  }

  respawn(msg: string) {
    this.pos.copy(this.lastSafe);
    this.pos.y = this.ground(this.pos.x, this.pos.z) + 0.1;
    this.vel.set(0, 0, 0);
    this.hypothermia = 0;
    this.suitWet = 0;
    this.lensWet = 0.04;
    this.lensFrost = 0.03;
    this.camInit = false;
    this.say(msg, 3.5);
  }

  ground(x: number, z: number): number {
    const ov = this.groundOverride?.(x, z, this.pos.y);
    if (ov) return ov.y;
    const h = sampleHeight(x, z, 0.7);
    const hit = this.lakes.query(x, z);
    if (hit && hit.safe) return Math.max(h, hit.level);
    return h;
  }

  private key(c: string) {
    return this.keys.has(c) ? 1 : 0;
  }

  update(dt: number, windVec: THREE.Vector3, temp: number, snowPuffAlpha: number, weatherSnow = 0.14, storm = 0) {
    dt = Math.min(dt, 0.05);
    if (this.msgTimer > 0) {
      this.msgTimer -= dt;
      if (this.msgTimer <= 0) this.message = "";
    }
    const lim = WORLD_LIMIT;
    if (Math.abs(this.pos.x) > lim || Math.abs(this.pos.z) > lim) {
      this.pos.x = clamp(this.pos.x, -lim, lim);
      this.pos.z = clamp(this.pos.z, -lim, lim);
      this.say("Limite do mundo explorável — tempestades fecham o horizonte.", 2.5);
    }
    probeSurface(this.pos.x, this.pos.z, this.lakes, this.surface, true);
    const ov = this.flight ? null : this.groundOverride?.(this.pos.x, this.pos.z, this.pos.y);
    if (ov) {
      this.surface.terrainH = ov.y;
      if (ov.kind !== undefined) this.surface.kind = ov.kind;
      if (ov.powder !== undefined) this.surface.powder = ov.powder;
      const e = 0.4;
      const hl = this.ground(this.pos.x - e, this.pos.z), hr = this.ground(this.pos.x + e, this.pos.z);
      const hd = this.ground(this.pos.x, this.pos.z - e), hu = this.ground(this.pos.x, this.pos.z + e);
      const gx = (hr - hl) / (2 * e), gz = (hu - hd) / (2 * e);
      const il = 1 / Math.hypot(gx, 1, gz);
      this.surface.nx = -gx * il; this.surface.ny = il; this.surface.nz = -gz * il;
    }
    if (ov?.interior) {
      this.surface.inLake = null;
      this.surface.waterLevel = null;
      this.surface.waterDepth = 0;
      this.surface.thickness = 0;
      this.surface.safe = true;
      this.surface.lakeFreeze = 0;
      this.surface.lakeSnow = 0;
      this.surface.carve = 0;
    }
    if (!ov && !this.flight) {
      const river = this.riverQuery?.(this.pos.x, this.pos.z);
      if (river && river.depth > 0.05) {
        this.surface.kind = "water";
        this.surface.terrainH = river.terrainH;
        this.surface.ground = river.terrainH;
        this.surface.waterLevel = river.level;
        this.surface.waterDepth = river.depth;
        this.surface.thickness = 0;
        this.surface.safe = false;
        this.surface.powder = 0;
        this.surface.inLake = null;
        this.surface.lakeFreeze = 0;
        this.surface.lakeSnow = 0;
      }
    }
    const shTarget = this.flight ? 0 : (this.shelterFactor?.(this.pos.x, this.pos.y + 1.0, this.pos.z) ?? 0);
    this.sheltered = lerp(this.sheltered, shTarget, 1 - Math.exp(-dt * 10));
    this.stormLevel = storm * (1 - this.sheltered);
    this.menuCamBlend = this.menuOpen ? Math.min(1, this.menuCamBlend + dt * 5.5) : Math.max(0, this.menuCamBlend - dt * 5.5);
    if (this.flight) this.updateFlight(dt);
    else this.updateWalk(dt, windVec, temp, snowPuffAlpha, weatherSnow * (1 - this.sheltered), storm * (1 - this.sheltered));
    this.foot.follow(this.pos.x, this.pos.z);
  }

  // ------------------------------------------------------------------ voo
  private updateFlight(dt: number) {
    this.mode = "fly";
    this.locoState = "idle";
    this.charYaw = this.yaw;
    const f = this.key("KeyW") - this.key("KeyS") + this.key("ArrowUp") - this.key("ArrowDown");
    const s = this.key("KeyD") - this.key("KeyA");
    const u = this.key("Space") - (this.key("ControlLeft") || this.key("KeyC"));
    const cp = Math.cos(this.pitch);
    const fx = -Math.sin(this.yaw) * cp, fy = Math.sin(this.pitch), fz = -Math.cos(this.yaw) * cp;
    const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
    const boost = this.keys.has("ShiftLeft") || this.keys.has("ShiftRight") ? 3.2 : 1;
    const sp = FLIGHT_SPEEDS[this.flightLevel] * this.flightMul * boost;
    const wx = fx * f + rx * s, wy = fy * f + u * 0.8, wz = fz * f + rz * s;
    const len = Math.hypot(wx, wy, wz) || 1;
    const k = 1 - Math.exp(-dt * 2.6);
    const m = Math.min(1, len);
    this.vel.x += ((wx / len) * sp * m - this.vel.x) * k;
    this.vel.y += ((wy / len) * sp * m - this.vel.y) * k;
    this.vel.z += ((wz / len) * sp * m - this.vel.z) * k;
    const sp3 = this.vel.length();
    const n = Math.max(1, Math.ceil((sp3 * dt) / 8));
    for (let i = 0; i < n; i++) {
      const sdt = dt / n;
      this.pos.addScaledVector(this.vel, sdt);
      const g = Math.max(this.ground(this.pos.x, this.pos.z), 0) + 1.7;
      if (this.pos.y < g) {
        this.pos.y = g;
        if (this.vel.y < 0) this.vel.y = 0;
      }
    }
    this.speed = Math.hypot(this.vel.x, this.vel.z);
    this.onGround = false;
    this.fovBoost = lerp(this.fovBoost, clamp(sp3 / 600, 0, 1) * 12, 1 - Math.exp(-dt * 3));
    this.rollSm = lerp(this.rollSm, -s * 0.05, 1 - Math.exp(-dt * 4));
    this.pitchSm = lerp(this.pitchSm, 0, 0.1);
    this.landDip = 0;
    this.suitSnow = Math.max(0, this.suitSnow - dt * 0.04);
    this.lensWet = Math.max(0, this.lensWet - dt * 0.018);
    this.lensFrost = Math.max(0, this.lensFrost - dt * 0.015);
    this.lakes.playerStress = 0;
  }

  // ------------------------------------------------------------------ caminhada
  private updateWalk(dt: number, windVec: THREE.Vector3, temp: number, puffAlpha: number, weatherSnow: number, storm: number) {
    const surf = this.surface;
    if (this.gatherTimer > 0) this.gatherTimer = Math.max(0, this.gatherTimer - dt);

    const activeMenu = this.menuOpen;
    const f = activeMenu ? 0 : this.key("KeyW") - this.key("KeyS") + this.key("ArrowUp") - this.key("ArrowDown");
    const sx = activeMenu ? 0 : this.key("KeyD") - this.key("KeyA");
    const crouch = !activeMenu && !!(this.key("ControlLeft") || this.key("KeyC"));
    this.crouch = crouch;
    const waterDepth = surf.kind === "water" && surf.waterLevel !== null ? Math.max(0, surf.waterLevel - surf.terrainH) : 0;
    const swim = surf.kind === "water" && waterDepth > 1.15;
    const wade = surf.kind === "water" && !swim && waterDepth > 0.2;
    const gathering = this.gatherTimer > 0;
    const run = !activeMenu && !gathering && !!(this.key("ShiftLeft") || this.key("ShiftRight")) && !crouch && !swim && (f > 0 || (this.cameraMode === "third" && (f !== 0 || sx !== 0)));

    // direção desejada no plano XZ relativa à câmera
    const fwdX = -Math.sin(this.yaw), fwdZ = -Math.cos(this.yaw);
    const rgtX = Math.cos(this.yaw), rgtZ = -Math.sin(this.yaw);
    let wx = fwdX * f + rgtX * sx, wz = fwdZ * f + rgtZ * sx;
    const wl = Math.hypot(wx, wz);
    if (wl > 1) {
      wx /= wl;
      wz /= wl;
    }

    // detecção de paredão/encosta íngreme para escalada (W + Espaço)
    const aheadG = this.ground(this.pos.x + fwdX * 0.9, this.pos.z + fwdZ * 0.9);
    const riseAhead = aheadG - this.pos.y;
    const steepFace = riseAhead > 0.42 || (surf.ny < 0.80 && f > 0 && riseAhead > 0.16);
    this.canClimb = !activeMenu && !swim && !crouch && !gathering && steepFace;
    if (this.canClimb && f > 0 && (this.key("Space") || this.climbing)) {
      this.climbing = true;
    } else if (!this.canClimb || f <= 0 || crouch || swim) {
      this.climbing = false;
    }

    let speed = gathering ? 0.35 : crouch ? 1.35 : run ? lerp(5.6, 4.35, this.injured) : lerp(2.7, 2.05, this.injured);
    if (this.climbing) {
      speed = this.climbRopeBonus ? 2.45 : 1.75;
    } else if (swim) speed = this.keys.has("ShiftLeft") ? 2.4 : 1.6;
    else if (wade) speed *= 0.55;
    if (!this.climbing && surf.kind === "snow") speed *= 1 - 0.3 * surf.powder * (run ? 1.15 : 0.55);
    if (f < 0 && this.cameraMode === "first") speed *= 0.7;
    const slippery = !this.climbing && (surf.kind === "ice" || (surf.kind === "lakeIce" && surf.lakeSnow < 0.35));
    let accel = this.climbing ? 9 : this.onGround ? (slippery ? 1.9 : swim ? 3 : 11) : 1.4;
    if (swim) accel = 3;

    // encostas: deslizamento (suspenso enquanto escala ativamente)
    const slopeAng = Math.acos(clamp(surf.ny, -1, 1));
    const slideThresh = slippery ? 0.3 : surf.kind === "rock" ? 0.95 : 0.62;
    let sliding = false;
    if (!this.climbing && this.onGround && !swim && slopeAng > slideThresh && surf.kind !== "rock") {
      sliding = true;
      const dl = Math.hypot(surf.nx, surf.nz) || 1;
      const a = 9.8 * Math.sin(slopeAng) * (slippery ? 0.85 : 0.5) * clamp((slopeAng - slideThresh) * 4 + 0.3, 0, 1.2);
      this.vel.x += (surf.nx / dl) * a * dt;
      this.vel.z += (surf.nz / dl) * a * dt;
      accel *= 0.25;
    }
    const k = 1 - Math.exp(-accel * dt);
    this.vel.x += (wx * speed - this.vel.x) * k;
    this.vel.z += (wz * speed - this.vel.z) * k;

    const outWind = 1 - this.sheltered;
    const wp = clamp((windVec.length() - 12) / 30, 0, 0.5) * outWind;
    this.vel.x += windVec.x * 0.004 * wp * dt * 60 * 0.15;
    this.vel.z += windVec.z * 0.004 * wp * dt * 60 * 0.15;

    // vertical (incluindo escalada contínua até o topo da encosta)
    const wasOnGround = this.onGround;
    if (this.climbing) {
      this.climbSpeed = (this.climbRopeBonus ? 3.2 : 2.25) * (run ? 1.2 : 1.0);
      this.vel.y = this.climbSpeed;
      this.onGround = false;
    } else if (swim) {
      this.climbSpeed = 0;
      const target = (surf.waterLevel as number) - 1.2;
      const want = (this.key("Space") ? 1.4 : 0) - (crouch ? 1.4 : 0);
      this.vel.y += ((target - this.pos.y) * 4 + want - this.vel.y) * Math.min(1, dt * 5);
      this.onGround = false;
    } else if (this.onGround) {
      this.climbSpeed = 0;
      if (!activeMenu && !gathering && this.key("Space") && !crouch) {
        this.vel.y = surf.kind === "snow" ? 4.3 - 1.0 * surf.powder : 4.4;
        this.onGround = false;
        this.airTime = 0.2;
        this.events.jump?.();
      } else this.vel.y = 0;
    } else {
      this.climbSpeed = 0;
      this.vel.y -= 9.8 * dt;
    }
    if (wade) {
      this.vel.x *= 1 - dt * 1.2;
      this.vel.z *= 1 - dt * 1.2;
    }
    if (this.pos.y < (surf.waterLevel ?? -1e9) - 0.1 && surf.kind === "water" && !swim && !this.onGround) this.vel.y *= 1 - dt * 3;

    // integração com sub-passos e colisão com terreno
    const sp3 = Math.hypot(this.vel.x, this.vel.z, this.vel.y);
    const n = Math.max(1, Math.ceil((sp3 * dt) / 0.3));
    const sdt = dt / n;
    for (let i = 0; i < n; i++) {
      const nx = this.pos.x + this.vel.x * sdt, nz = this.pos.z + this.vel.z * sdt;
      const hd = Math.hypot(this.vel.x, this.vel.z) * sdt;
      const maxRise = this.climbing ? 5.5 : hd * 1.15 + 0.16;
      let g = this.ground(nx, nz);
      if (!swim && g - this.pos.y > maxRise) {
        const gx = this.ground(nx, this.pos.z), gz = this.ground(this.pos.x, nz);
        const okX = gx - this.pos.y <= Math.abs(this.vel.x * sdt) * 1.15 + 0.16;
        const okZ = gz - this.pos.y <= Math.abs(this.vel.z * sdt) * 1.15 + 0.16;
        if (okX) this.pos.x = nx;
        else this.vel.x *= 0.2;
        if (okZ) this.pos.z = nz;
        else this.vel.z *= 0.2;
        g = this.ground(this.pos.x, this.pos.z);
      } else {
        this.pos.x = nx;
        this.pos.z = nz;
      }
      this.pos.y += this.vel.y * sdt;
      if (swim) {
        if (this.pos.y < g + 0.3) this.pos.y = g + 0.3;
        continue;
      }
      if (this.pos.y <= g) {
        if (!this.onGround && !this.climbing && this.vel.y < -2.2) this.land(-this.vel.y);
        this.pos.y = g;
        this.vel.y = 0;
        this.onGround = true;
      } else if (!this.climbing && this.onGround && this.vel.y <= 0 && this.pos.y - g < 0.45) {
        this.pos.y = g;
        this.onGround = true;
      } else this.onGround = false;
    }
    this.airTime = this.onGround || swim ? 0 : this.airTime + dt;

    if (this.pos.y > this.fallStart) this.fallStart = this.pos.y;
    if (this.onGround) {
      if (this.fallStart - this.pos.y > 22 && this.surface.carve > 3) this.say("Você caiu numa fenda. Pressione R para voltar ao último ponto seguro.", 5);
      this.fallStart = this.pos.y;
    }
    this.colliders?.pushOut(this.pos, 0.38);

    // entrada na água (quebra de gelo / mar)
    const inWaterNow = surf.kind === "water";
    if (inWaterNow && !this.wasWater && (surf.inLake || this.pos.y < 0.5)) {
      this.events.splash?.();
      this.particles.emitPuff(this.pos.x, (surf.waterLevel ?? 0) + 0.1, this.pos.z, 24, 2.2, 3.2, 0.9, 0.55, 1.3);
      if (surf.inLake) this.say("O gelo cedeu! Nade até a margem — a hipotermia avança.", 4);
      else this.say("Você entrou na água gelada — volte à margem.", 3);
    }
    this.wasWater = inWaterNow;

    // hipotermia (só aplica postura abrigada se hipotermia severa realmente subir)
    if (swim) this.hypothermia += dt / 28;
    else if (wade) this.hypothermia += dt / 70;
    else this.hypothermia -= dt / 35;
    this.hypothermia = clamp(this.hypothermia, 0, 1);
    if (this.hypothermia >= 1) this.respawn("Hipotermia severa — você foi resgatado no último ponto seguro.");
    if (!inWaterNow && this.hypothermia < 0.55) {
      this.injured = lerp(this.injured, this.baseInjured, 1 - Math.exp(-dt * 2.5));
    } else if (this.hypothermia >= 0.55) {
      this.injured = Math.max(this.baseInjured, this.injured, clamp((this.hypothermia - 0.55) * 1.4, 0, 0.85));
    }

    // modo / velocidade e rotação natural do corpo em 3ª pessoa
    const hs = Math.hypot(this.vel.x, this.vel.z);
    this.speed = hs;
    this.mode = gathering ? "gather" : this.climbing ? "climb" : swim ? "swim" : sliding ? "slide" : run && hs > 3.5 ? "run" : "walk";

    if (this.cameraMode === "first" && !this.climbing) {
      this.charYaw = this.yaw;
    } else if (this.climbing) {
      const dYaw = wrapAngle(this.yaw - this.charYaw);
      this.charYaw = wrapAngle(this.charYaw + dYaw * (1 - Math.exp(-dt * 10)));
    } else if (wl > 0.1) {
      const moveYaw = Math.atan2(-wx, -wz);
      const aligned = Math.abs(wrapAngle(this.yaw - this.charYaw)) < 1.15;
      const keepFacing = aligned && ((f === 0 && sx !== 0) || (f < 0 && sx === 0));
      const targetYaw = keepFacing ? this.yaw : moveYaw;
      const dYaw = wrapAngle(targetYaw - this.charYaw);
      this.charYaw = wrapAngle(this.charYaw + dYaw * (1 - Math.exp(-dt * (run ? 11 : 8.5))));
    }

    // escolha do clipe Mixamo retargeted
    const crx = Math.cos(this.charYaw), crz = -Math.sin(this.charYaw);
    const cfx = -Math.sin(this.charYaw), cfz = -Math.cos(this.charYaw);
    if (gathering) {
      this.locoState = "gather";
    } else if (this.climbing) {
      this.locoState = "climb";
    } else if (!this.onGround && !swim && (this.vel.y > 0.8 || this.airTime > 0.15)) {
      this.locoState = run && hs > 3.2 ? "runJump" : "jump";
    } else if (swim) {
      this.locoState = "walk";
    } else if (hs > 0.35 && !sliding) {
      const latRatio = (this.vel.x * crx + this.vel.z * crz) / hs;
      const fwdRatio = (this.vel.x * cfx + this.vel.z * cfz) / hs;
      const fast = run && hs > 3.4;
      if (Math.abs(latRatio) > 0.65 && f === 0 && sx !== 0) {
        this.locoState = latRatio < 0 ? (fast ? "strafeL" : "strafeWalkL") : fast ? "strafeR" : "strafeWalkR";
      } else if (fwdRatio < -0.55) {
        this.locoState = fast ? "runBack" : "walkBack";
      } else if (fast) {
        this.locoState = "run";
      } else {
        this.locoState = "walk";
      }
    } else {
      this.locoState = "idle";
    }

    // lastSafe
    this.safeT += dt;
    if (this.safeT > 1 && this.onGround && !inWaterNow && surf.carve < 2 && slopeAng < 0.6) {
      this.lastSafe.copy(this.pos);
      this.safeT = 0;
    }

    // gelo frágil
    this.updateIceStress(dt, wx, wz);

    // passos / pegadas / poeira
    const stride = run ? 1.1 : crouch ? 0.62 : 0.8;
    if (this.onGround && hs > 0.4 && !sliding) {
      this.strideDist += hs * dt;
      this.bobDist += hs * dt;
      if (this.strideDist >= stride) {
        this.strideDist -= stride;
        this.doStep(run, crouch, puffAlpha, temp);
      }
    }
    if (sliding && hs > 1) {
      this.slideT -= dt;
      if (this.slideT <= 0) {
        this.slideT = 0.07;
        if (surf.kind !== "ice") this.particles.emitPuff(this.pos.x, this.pos.y + 0.1, this.pos.z, 2, 1.2, 1.2, 0.8, 0.45, 1.5, windVec);
        if (surf.kind === "snow" && this.onGround) this.foot.stamp(this.pos.x, this.pos.z, Math.atan2(-this.vel.x, -this.vel.z), 0.05 + 0.1 * surf.powder, 0.6, 0.2);
      }
    }

    // acúmulo natural de neve nas botas e no traje inteiro sob nevasca e ventania
    const snowy = surf.kind === "snow" || (surf.kind === "lakeIce" && surf.lakeSnow > 0.25);
    const softSnow = surf.kind === "snow" ? surf.powder : surf.lakeSnow * 0.65;
    const wind01 = clamp(windVec.length() / 16, 0, 1.3) * outWind;
    if (inWaterNow || wade) {
      this.suitSnow = Math.max(0, this.suitSnow - dt * 0.38);
      this.suitWindSnow = Math.max(0, this.suitWindSnow - dt * 0.38);
      this.suitWet = clamp(this.suitWet + dt * 0.95, 0, 1);
    } else {
      this.suitWet = Math.max(0, this.suitWet - dt * 0.028);
      let snowRate = (weatherSnow * 0.024 + storm * 0.036) * outWind;
      if (snowy && this.onGround) {
        if (sliding && hs > 1) snowRate += 0.11;
        else if (hs > 0.35) snowRate += (0.030 + 0.055 * softSnow) * (run ? 1.65 : 1.0);
        else snowRate += 0.004;
      } else if (!snowy && weatherSnow < 0.04 && storm < 0.1) {
        snowRate -= 0.006;
      }
      this.suitSnow = clamp(this.suitSnow + snowRate * dt, 0, 1.0);

      // Ventania carregando neve cada vez mais sobre partes expostas ao vento (zero vento dentro do avião)
      let windSnowRate =
        (weatherSnow * 0.052 * (0.45 + wind01) +
        storm * 0.092 +
        (snowy ? (0.006 + wind01 * 0.032) : 0)) * outWind;
      if (outWind < 0.35 || (!snowy && weatherSnow < 0.04 && storm < 0.08 && wind01 < 0.22)) {
        windSnowRate -= 0.008;
      }
      this.suitWindSnow = clamp(this.suitWindSnow + windSnowRate * dt, 0, 1.0);
    }

    // câmera úmida (condensação/gotículas na lente) e bordas congelando progressivamente ao longo do tempo
    const frostCold = clamp((-temp - 3) / 34, 0, 1);
    const wetGain =
      inWaterNow || wade
        ? dt * 0.85
        : (weatherSnow * 0.022 + storm * 0.036 + wind01 * weatherSnow * 0.018) * outWind * dt;
    const wetDecay = (!inWaterNow && !wade && (outWind < 0.35 || (weatherSnow < 0.08 && storm < 0.08))) ? dt * 0.015 : 0;
    this.lensWet = clamp(this.lensWet + wetGain - wetDecay, 0, 0.92);

    const frostRate =
      (frostCold * (0.009 + 0.018 * storm + 0.009 * wind01 + 0.007 * weatherSnow) * (0.25 + 0.75 * outWind) + (inWaterNow ? 0.04 : 0)) * dt;
    const frostThaw = temp > -2 && storm < 0.1 ? dt * 0.025 : 0;
    this.lensFrost = clamp(this.lensFrost + frostRate - frostThaw, 0, 1.0);

    // afundamento das botas na neve macia e pegadas
    const targetEye = swim ? 1.45 : crouch ? 1.05 : 1.72;
    this.eyeH = lerp(this.eyeH, targetEye, 1 - Math.exp(-dt * 9));
    const snowSink =
      snowy && this.onGround
        ? (0.055 + 0.17 * softSnow) * (hs > 3.5 ? 1.18 : 1) + this.foot.depthAt(this.pos.x, this.pos.z) * 0.62
        : 0;
    this.sink = lerp(this.sink, snowSink, 1 - Math.exp(-dt * 6));

    // balanço cinematográfico da câmera e inclinação por terreno
    const bobTarget = this.onGround && hs > 0.35 ? (run ? 1.0 : crouch ? 0.45 : 0.62) * (slippery ? 0.4 : 1) * clamp(hs / 2.5, 0.35, 1.12) : 0;
    this.bobAmp = lerp(this.bobAmp, bobTarget, 1 - Math.exp(-dt * 6));
    this.strafeSm = lerp(this.strafeSm, sx, 1 - Math.exp(-dt * 6));
    const rightDotN = surf.nx * rgtX + surf.nz * rgtZ;
    const fwdDotN = surf.nx * fwdX + surf.nz * fwdZ;
    const rollT = -this.strafeSm * 0.018 + clamp(rightDotN * 0.16, -0.05, 0.05);
    const pitchT = clamp(fwdDotN * 0.14, -0.06, 0.06);
    this.rollSm = lerp(this.rollSm, rollT, 1 - Math.exp(-dt * 4));
    this.pitchSm = lerp(this.pitchSm, pitchT, 1 - Math.exp(-dt * 3));
    this.slopeFwd = surf.nx * cfx + surf.nz * cfz;
    this.slopeRight = surf.nx * crx + surf.nz * crz;
    this.fovBoost = lerp(this.fovBoost, run && hs > 3.5 ? 7.5 : 0, 1 - Math.exp(-dt * 4));
    this.landDip *= Math.exp(-dt * 6.5);
    void wasOnGround;
  }

  private land(speed: number) {
    this.landDip = clamp(speed * 0.028, 0, 0.32);
    if (speed > 7) this.injured = clamp(this.injured + (speed - 7) * 0.06, 0, 1);
    this.events.land?.(speed, this.surface.kind);
    if (this.surface.kind === "snow") {
      const d = clamp(speed * 0.02, 0.05, 0.3) * (0.4 + 0.6 * this.surface.powder);
      this.foot.stamp(this.pos.x, this.pos.z, this.charYaw, d, 0.42, 0.3);
      this.suitSnow = clamp(this.suitSnow + Math.min(0.14, speed * 0.016), 0, 0.98);
      this.suitWindSnow = clamp(this.suitWindSnow + Math.min(0.1, speed * 0.012), 0, 0.98);
      this.particles.emitPuff(this.pos.x, this.pos.y + 0.1, this.pos.z, Math.min(18, Math.round(speed * 1.6)), 1.6, 1.8, 0.9, 0.55, 1.6);
    }
  }

  private doStep(run: boolean, crouch: boolean, puffAlpha: number, _temp: number) {
    if (this.usingBoneSteps) return;
    const s = this.surface;
    this.stepLeft = !this.stepLeft;
    this.events.step?.(s.kind, run, s.powder);
    const heading = Math.atan2(-this.vel.x, -this.vel.z);
    const side = this.stepLeft ? -1 : 1;
    const hx = -Math.sin(heading), hz = -Math.cos(heading);
    const rx = Math.cos(heading), rz = -Math.sin(heading);
    const px = this.pos.x + rx * 0.11 * side - hx * 0.1, pz = this.pos.z + rz * 0.11 * side - hz * 0.1;
    const snowy = s.kind === "snow" || (s.kind === "lakeIce" && s.lakeSnow > 0.25);
    if (snowy) {
      const soft = s.kind === "lakeIce" ? s.lakeSnow * 0.7 : 0.35 + 0.65 * s.powder;
      const depth = (0.045 + 0.24 * soft * soft + 0.04) * (run ? 1.45 : 1) * (crouch ? 0.85 : 1);
      this.foot.stamp(px, pz, heading, depth, run ? 0.36 : 0.31, 0.12);
      const nPuff = run ? 7 : 3;
      this.particles.emitPuff(px, this.pos.y + 0.06, pz, nPuff, run ? 1.65 : 0.85, run ? 1.25 : 0.6, run ? 0.62 : 0.42, (0.28 + 0.44 * soft) * puffAlpha, run ? 1.45 : 1.05);
    }
  }

  /** Carimba os rastros reais dos 2 pés (LeftToe/RightToe) no chão e levanta poeira de neve a cada pisada. */
  syncFootContacts(dt: number, footL: THREE.Vector3, footR: THREE.Vector3, puffAlpha: number, windVec: THREE.Vector3) {
    this.usingBoneSteps = true;
    if (this.flight || !this.onGround || this.mode === "swim" || this.speed < 0.25) {
      this.footStepAgeL = 0;
      this.footStepAgeR = 0;
      return;
    }
    const s = this.surface;
    const snowy = s.kind === "snow" || (s.kind === "lakeIce" && s.lakeSnow > 0.25);
    const soft = s.kind === "lakeIce" ? s.lakeSnow * 0.7 : 0.35 + 0.65 * s.powder;
    const run = this.mode === "run" || this.locoState === "injuredRun";
    const heading = this.speed > 0.4 ? Math.atan2(-this.vel.x, -this.vel.z) : this.charYaw;

    const sinkComp = this.sink + (this.crouch ? 0.26 : 0);
    const handleFoot = (
      fp: THREE.Vector3,
      wasDown: boolean,
      age: number,
      otherH: number,
    ): { down: boolean; age: number } => {
      const gY = this.ground(fp.x, fp.z);
      const h = fp.y + sinkComp - gY;
      let nextAge = age + dt;
      const lifted = h > 0.075;
      const planted = h < 0.055 || (nextAge > (run ? 0.30 : 0.42) && h <= otherH + 0.02);
      if (wasDown && lifted) {
        return { down: false, age: nextAge };
      }
      if (!wasDown && planted && nextAge > 0.14) {
        nextAge = 0;
        this.events.step?.(s.kind, run, s.powder);
        if (snowy) {
          const depth = clamp((0.08 + 0.24 * soft * soft + 0.04) * (run ? 1.48 : 1.08) * (this.crouch ? 0.85 : 1), 0.06, 0.34);
          this.foot.stamp(fp.x, fp.z, heading, depth, run ? 0.37 : 0.32, 0.125);
          const nPuff = run ? 9 : 4;
          this.particles.emitPuff(
            fp.x,
            gY + 0.05,
            fp.z,
            nPuff,
            run ? 1.85 : 0.95,
            run ? 1.45 : 0.72,
            run ? 0.68 : 0.46,
            (0.32 + 0.48 * soft) * puffAlpha,
            run ? 1.55 : 1.15,
            windVec,
          );
        }
        return { down: true, age: 0 };
      }
      return { down: wasDown, age: nextAge };
    };

    const hL = footL.y + sinkComp - this.ground(footL.x, footL.z);
    const hR = footR.y + sinkComp - this.ground(footR.x, footR.z);
    const resL = handleFoot(footL, this.footLDown, this.footStepAgeL, hR);
    const resR = handleFoot(footR, this.footRDown, this.footStepAgeR, hL);
    this.footLDown = resL.down;
    this.footStepAgeL = resL.age;
    this.footRDown = resR.down;
    this.footStepAgeR = resR.age;
  }

  private updateIceStress(dt: number, wx: number, wz: number) {
    const s = this.surface;
    let stress = 0;
    if (s.inLake && s.kind === "lakeIce" && s.thickness < 0.55) stress = clamp((0.55 - s.thickness) / 0.25, 0, 1);
    const ax = this.pos.x + (wx || -Math.sin(this.yaw)) * 4, az = this.pos.z + (wz || -Math.cos(this.yaw)) * 4;
    const ahead = this.lakes.query(ax, az);
    if (ahead && !ahead.safe && (s.kind === "lakeIce" || !s.inLake)) {
      stress = Math.max(stress, 0.75);
      if (this.msgTimer <= 0 && this.surface.kind !== "water") this.say("Gelo frágil à frente — a água escura está visível sob a superfície.", 2.6);
    }
    this.lakes.playerStress += (stress - this.lakes.playerStress) * Math.min(1, dt * 3);
    this.crackT -= dt;
    if (stress > 0.3 && this.crackT <= 0) {
      this.crackT = 0.6 + Math.random() * (2.2 - stress * 1.4);
      this.events.crack?.(stress);
    }
  }

  getCharacterMotion(): CharacterMotion {
    return {
      state: this.locoState,
      speed: this.speed,
      sink: this.sink,
      onGround: this.onGround,
      swim: this.mode === "swim",
      crouch: this.crouch,
      climbing: this.climbing,
      climbSpeed: this.climbSpeed,
      gatherT: this.gatherTimer > 0 ? clamp(1 - this.gatherTimer / this.gatherDuration, 0, 1) : 0,
      suitSnow: this.suitSnow,
      suitWindSnow: this.suitWindSnow,
      suitWet: this.suitWet,
      injured: this.injured,
      lookPitch: this.pitch,
      slopeFwd: this.slopeFwd,
      slopeRight: this.slopeRight,
    };
  }

  /** Aplica câmera cinematográfica em 3ª pessoa, 1ª pessoa ou retrato em tempo real no menu tático. */
  applyCamera(cam: THREE.PerspectiveCamera, baseFov: number, timeSec: number) {
    const stride = this.mode === "run" ? 1.1 : 0.8;
    const ph = (Math.PI * this.bobDist) / stride;
    const isRun = this.mode === "run";
    const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);

    if (this.cameraMode === "first" || this.flight) {
      const bobY = (-Math.abs(Math.sin(ph)) * (isRun ? 0.055 : 0.03) + 0.015) * this.bobAmp;
      const sway = Math.sin(ph * 0.5) * (isRun ? 0.03 : 0.016) * this.bobAmp;
      const eyeY = this.flight ? 1.7 : Math.min(this.eyeH, 1.67) - this.sink * 0.85 - this.landDip + bobY;
      // Posiciona a câmera levemente mais à frente da gola/rosto e avança ao olhar para baixo para revelar corpo e botas sem corte
      const lookDownExtra = !this.flight && this.pitch < 0 ? clamp(-Math.sin(this.pitch) * 0.18, 0, 0.165) : 0;
      const fwdOff = this.flight ? 0 : 0.16 + lookDownExtra;
      const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
      cam.position.set(this.pos.x + rx * sway + fx * fwdOff, this.pos.y + eyeY, this.pos.z + rz * sway + fz * fwdOff);
      const breathe = this.flight ? 0 : Math.sin(timeSec * 1.1) * 0.0012;
      cam.rotation.set(
        this.pitch + this.pitchSm + breathe + Math.abs(Math.sin(ph)) * 0.004 * this.bobAmp,
        this.yaw,
        this.rollSm + Math.sin(ph * 0.5) * 0.004 * this.bobAmp,
        "YXZ"
      );
    } else {
      // 3ª PESSOA PRÓXIMA E DRAMÁTICA: enquadramento fechado sobre o ombro direito + balanço intenso
      const crouchOff = this.crouch ? 0.30 : 0;
      const swimOff = this.mode === "swim" ? 0.22 : 0;
      const injLimp = this.injured * (this.mode === "walk" ? 0.35 : 0);
      const bobY = (-Math.abs(Math.sin(ph)) * (isRun ? 0.072 : 0.034 + injLimp * 0.025) + (isRun ? 0.022 : 0.01)) * this.bobAmp;
      const swayX = Math.sin(ph * 0.5) * (isRun ? 0.052 : 0.024 + injLimp * 0.02) * this.bobAmp;
      const idleBreathe = Math.sin(timeSec * 1.15) * 0.0045;
      const stormShakeX = (Math.sin(timeSec * 23) + Math.cos(timeSec * 37)) * 0.0045 * (this.stormLevel + this.injured * 0.25);
      const stormShakeY = (Math.cos(timeSec * 29) - Math.sin(timeSec * 19)) * 0.004 * (this.stormLevel + this.injured * 0.25);

      const runZoom = isRun && this.speed > 3.3 ? clamp((this.speed - 3.1) / 2.2, 0, 1) : 0;
      this.runCamSm = lerp(this.runCamSm, runZoom, 0.12);

      const shoulder = 0.34 * clamp((this.camDist - 0.85) / 1.25, 0.35, 1.0) + 0.07 * this.runCamSm;
      const desiredPivotX = this.pos.x + rx * (shoulder + swayX * 0.72) + stormShakeX;
      const desiredPivotY = this.pos.y + 1.18 + 0.09 * this.runCamSm - crouchOff - swimOff - this.sink * 0.65 - this.landDip * 0.65 - this.injured * 0.06 + bobY * 0.72 + idleBreathe + stormShakeY;
      const desiredPivotZ = this.pos.z + rz * (shoulder + swayX * 0.72) + stormShakeX * 0.5;

      if (!this.camInit) {
        this.camPivotSm.set(desiredPivotX, desiredPivotY, desiredPivotZ);
        this.camInit = true;
      } else {
        this.camPivotSm.x = lerp(this.camPivotSm.x, desiredPivotX, 0.34);
        this.camPivotSm.y = lerp(this.camPivotSm.y, desiredPivotY, 0.40);
        this.camPivotSm.z = lerp(this.camPivotSm.z, desiredPivotZ, 0.34);
      }

      // Ao correr: aproxima a câmera para enquadramento fechado e cinematográfico acompanhando o braço protegendo o rosto
      const dist = this.camDist - this.runCamSm * 0.44 - crouchOff * 0.45;
      const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
      const lookX = -Math.sin(this.yaw) * cp, lookY = sp, lookZ = -Math.cos(this.yaw) * cp;

      let effDist = dist;
      const steps = 8;
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        const d = dist * t;
        const sx = this.camPivotSm.x - lookX * d;
        const sy = this.camPivotSm.y - lookY * d;
        const sz = this.camPivotSm.z - lookZ * d;
        const minY = Math.max(this.ground(sx, sz), (this.surface.waterLevel ?? -1e9) + 0.05) + 0.28;
        if (sy < minY) {
          effDist = Math.min(effDist, Math.max(0.55, d * 0.88));
        }
      }

      let camX = this.camPivotSm.x - lookX * effDist + rx * swayX * 0.45;
      let camY = this.camPivotSm.y - lookY * effDist + bobY * 0.45;
      let camZ = this.camPivotSm.z - lookZ * effDist + rz * swayX * 0.45;

      const camGroundMin = Math.max(this.ground(camX, camZ), (this.surface.waterLevel ?? -1e9) + 0.05) + 0.28;
      if (camY < camGroundMin) camY = camGroundMin;

      cam.position.set(camX, camY, camZ);
      const roll = this.rollSm * 0.7 + Math.sin(ph * 0.5) * (isRun ? 0.02 : 0.009 + injLimp * 0.008) * this.bobAmp;
      const pitchBob = Math.abs(Math.sin(ph)) * (isRun ? 0.012 : 0.005) * this.bobAmp + Math.sin(timeSec * 1.15) * 0.0016;
      cam.rotation.set(this.pitch + this.pitchSm * 0.35 + pitchBob, this.yaw, roll, "YXZ");
    }

    const thirdBaseOffset = this.cameraMode === "third" && !this.flight ? -4 : 0;
    let fov = baseFov + thirdBaseOffset + this.fovBoost;

    // Retrato cinematográfico em tempo real para o menu tático de inventário (personagem vivo na esquerda/centro ~35%)
    if (this.menuOpen || this.menuCamBlend > 0.002) {
      const cy = this.charYaw;
      const fdx = -Math.sin(cy), fdz = -Math.cos(cy);
      const crx = Math.cos(cy), crz = -Math.sin(cy);
      const swayX = Math.sin(timeSec * 0.7) * 0.018;
      // Câmera à frente do personagem olhando para trás; deslocar lookTarget em -cr move o personagem para ~35% à esquerda da tela
      const cx = this.pos.x + fdx * 2.65 - crx * (0.30 + swayX);
      const cz = this.pos.z + fdz * 2.65 - crz * (0.30 + swayX);
      const groundCam = Math.max(this.ground(cx, cz), (this.surface.waterLevel ?? -1e9) + 0.05) + 0.35;
      const camTargetY = Math.max(groundCam, this.pos.y + 1.24 - this.sink * 0.65);

      this.menuCamPos.set(cx, camTargetY, cz);
      this.menuCamLook.set(this.pos.x - crx * 0.54, this.pos.y + 1.05 - this.sink * 0.75, this.pos.z - crz * 0.54);

      if (this.menuOpen || this.menuCamBlend >= 0.99) {
        cam.position.copy(this.menuCamPos);
        cam.up.set(0, 1, 0);
        cam.lookAt(this.menuCamLook);
        fov = 44;
      } else {
        const tmpQ1 = cam.quaternion.clone();
        cam.position.lerp(this.menuCamPos, this.menuCamBlend);
        const savePos = cam.position.clone();
        cam.position.copy(this.menuCamPos);
        cam.up.set(0, 1, 0);
        cam.lookAt(this.menuCamLook);
        const tmpQ2 = cam.quaternion.clone();
        cam.position.copy(savePos);
        cam.quaternion.copy(tmpQ1).slerp(tmpQ2, this.menuCamBlend);
        fov = lerp(fov, 44, this.menuCamBlend);
      }
    }

    if (Math.abs(cam.fov - fov) > 0.01) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
  }
}
