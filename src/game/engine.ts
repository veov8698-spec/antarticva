// ENGINE — orquestra todos os módulos: renderização HDR, luz solar/lunar com sombras em cascata
// única seguindo o jogador (com snapping de texel contra flicker), clima, céu, terreno em streaming,
// lagos, oceano, props, partículas, física/jogador, áudio e HUD. Resolução dinâmica estabiliza FPS.
import * as THREE from "three";
import { DEFAULT_SETTINGS, QUALITY_PRESETS, type HudState, type Settings } from "./core/config";
import { clamp, lerp } from "./core/noise";
import { U } from "./render/atmosphere";
import { loadTextures, type TextureLibrary } from "./render/textures";
import { createTerrainMaterial } from "./render/terrainMaterial";
import { Post } from "./render/post";
import { Terrain } from "./world/terrain";
import { GlobalHeightMap } from "./world/hmap";
import { LakeSystem, stageName } from "./world/lakes";
import { RiverSystem } from "./world/rivers";
import { Ocean } from "./world/ocean";
import { PropField } from "./world/props";
import { CaveSystem } from "./world/caves";
import { VegetationField } from "./world/vegetation";
import { ForestSystem } from "./world/forest";
import { regionName, resolveTeleport, TELEPORTS } from "./world/regions";
import { coastZ, sampleHeight } from "./world/heightfield";
import { SPAWN } from "./world/geography";
import { Sky } from "./sky/sky";
import { computeSkyColors, computeSolar, makeSkyColors, makeSolarState, seasonName } from "./sky/solar";
import { Weather } from "./weather/weather";
import { Particles } from "./weather/particles";
import { FootprintField } from "./player/footprints";
import { Player } from "./player/player";
import { SnowCharacter } from "./player/character";
import { FlareSystem } from "./player/flares";
import { SurvivalInventory } from "./player/inventory";
import { CrashCutscene, type CutsceneFrame } from "./world/aircraft/crashCutscene";
import { AudioEngine } from "./audio/audio";
import { smoothstep } from "./core/noise";

const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

export class Engine {
  settings: Settings = { ...DEFAULT_SETTINGS };
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  post!: Post;
  textures!: TextureLibrary;
  foot!: FootprintField;
  terrain!: Terrain;
  hmap!: GlobalHeightMap;
  lakes!: LakeSystem;
  rivers!: RiverSystem;
  ocean!: Ocean;
  props!: PropField;
  caves!: CaveSystem;
  vegetation!: VegetationField;
  forest!: ForestSystem;
  sky!: Sky;
  weather = new Weather();
  particles!: Particles;
  player!: Player;
  character!: SnowCharacter;
  flares!: FlareSystem;
  inventory = new SurvivalInventory();
  cutscene!: CrashCutscene;
  private pendingFlare: number | null = null;
  audio = new AudioEngine();
  sun = new THREE.DirectionalLight(0xffffff, 1);
  hemi = new THREE.HemisphereLight(0xaaccff, 0xffffff, 1);
  menuKeyLight = new THREE.PointLight(0xd4e6ff, 0, 5.5, 1.35);
  menuWarmFill = new THREE.PointLight(0xffb478, 0, 4.5, 1.5);
  solar = makeSolarState();
  skyC = makeSkyColors();
  onHud: ((h: HudState) => void) | null = null;
  onLock: ((locked: boolean) => void) | null = null;
  ready = false;

  private running = false;
  private raf = 0;
  private last = 0;
  private time = 0;
  private hudT = 0;
  private fpsAcc = 0; private fpsN = 0; private fps = 60;
  private dynRes = 1;
  private lowT = 0; private highT = 0;
  private shadowExtent = 100;
  private shadowMapSize = 2048;
  private baseFov = 72;
  private exposure = 1;
  private tmpV = new THREE.Vector3(); private tmpV2 = new THREE.Vector3();
  private tmpV3 = new THREE.Vector3(); private tmpV4 = new THREE.Vector3();
  private breathView = new THREE.Vector3();
  private mouthPos = new THREE.Vector3(); private mouthDir = new THREE.Vector3();
  private footLPos = new THREE.Vector3(); private footRPos = new THREE.Vector3();
  private camFwdVec = new THREE.Vector3();
  private lightColor = new THREE.Vector3();
  private runBlurSm = 0;
  private fireExposureSm = 1;
  private menuLightBlend = 0;
  private cutsceneCaption = "";
  private wasCutsceneActive = false;
  private lockWasLocked = false;
  private warmup = 0;
  private destroyed = false;
  private onResize = () => this.resize();
  private onGlobalPointerLock = () => {
    const locked = document.pointerLockElement === this.canvas;
    if (locked !== this.lockWasLocked) {
      this.lockWasLocked = locked;
      this.onLock?.(locked);
    }
  };

  constructor(public canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance", logarithmicDepthBuffer: true, stencil: false });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.info.autoReset = false;
    this.camera = new THREE.PerspectiveCamera(72, 1, 0.04, 260000);
    this.camera.rotation.order = "YXZ";
    this.scene.background = new THREE.Color(0x000000);
  }

  private async tick() { await nextFrame(); if (this.destroyed) throw new Error("disposed"); }

  // ------------------------------------------------------------ carregamento progressivo
  async load(progress: (p: number, label: string) => void) {
    progress(0.02, "Carregando texturas PBR CC0…");
    await this.tick();
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.textures = await loadTextures(Math.min(8, maxAniso));
    if (this.destroyed) throw new Error("disposed");
    this.foot = new FootprintField();
    progress(0.1, "Gerando mapa de altura do continente…");
    await this.tick();
    this.hmap = new GlobalHeightMap();
    for (;;) {
      const p = this.hmap.step(24);
      progress(0.1 + p * 0.3, "Gerando mapa de altura do continente…");
      if (this.hmap.done) break;
      await this.tick();
    }
    progress(0.42, "Criando atmosfera e céu…");
    await this.tick();
    this.sky = new Sky();
    this.particles = new Particles();
    const mat = createTerrainMaterial(this.textures, this.foot);
    this.terrain = new Terrain(mat);
    progress(0.46, "Congelando lagos…");
    await this.tick();
    this.lakes = new LakeSystem(this.foot);
    this.rivers = new RiverSystem();
    this.ocean = new Ocean(this.textures);
    this.props = new PropField(this.textures);
    this.vegetation = new VegetationField(this.textures);
    this.forest = new ForestSystem(this.textures);
    this.cutscene = new CrashCutscene(this.textures);
    this.caves = new CaveSystem(this.textures);
    this.flares = new FlareSystem((x, z) => this.cutscene.getWalkSurface(x, z, 1e6)?.y ?? sampleHeight(x, z, 0.5));
    this.scene.add(this.sky.group, this.ocean.group, this.terrain.group, this.lakes.group, this.rivers.group, this.props.group, this.vegetation.group, this.cutscene.group, this.flares.group, this.caves.group, this.forest.group, this.particles.group);
    this.sun.castShadow = true;
    this.sun.shadow.bias = -0.00025;
    this.sun.shadow.normalBias = 0.055;
    this.sun.shadow.radius = 2.0;
    this.scene.add(this.sun, this.sun.target, this.hemi, this.menuKeyLight, this.menuWarmFill);

    this.player = new Player(this.lakes, this.foot, this.particles);
    this.player.cameraMode = this.settings.cameraMode;
    this.player.groundOverride = (x, z, curY) => this.caves.getWalkSurface(x, z, curY) ?? this.cutscene.getWalkSurface(x, z, curY);
    this.player.riverQuery = (x, z) => this.rivers.query(x, z);
    this.player.shelterFactor = (x, y, z) => Math.max(this.caves.shelterFactor(x, y, z), this.cutscene.getShelter(x, y, z));
    this.player.colliders = {
      pushOut: (pos, rad) => {
        this.props.pushOut(pos, rad);
        this.vegetation.pushOut(pos, rad);
        this.forest.pushOut(pos, rad);
        this.cutscene.pushOut(pos, rad);
        this.caves.pushOut(pos, rad);
      },
    };
    this.player.attach(this.canvas);
    this.player.events = {
      step: (k, run, p) => this.audio.footstep(k, run, p),
      land: (s, k) => this.audio.land(s, k),
      jump: () => this.audio.jump(),
      splash: () => this.audio.splash(),
      crack: (i) => this.audio.crackSound(i, { x: this.player.pos.x + (Math.random() - 0.5) * 12, y: this.player.pos.y, z: this.player.pos.z + (Math.random() - 0.5) * 12 }),
      toggleFlight: () => { this.set({ flight: !this.settings.flight }); this.onSettingsChanged?.(this.settings); },
      toggleCamera: () => {
        const next = this.settings.cameraMode === "third" ? "first" : "third";
        this.set({ cameraMode: next });
        this.onSettingsChanged?.(this.settings);
      },
      gather: () => this.tryGatherNearby(),
      useQuickSlot: (idx) => {
        const slotIdx = this.inventory.quickbar[idx];
        const item = slotIdx === null ? null : this.inventory.slots[slotIdx];
        const isFlare = item?.id === "signal_flare";
        const msg = this.inventory.useQuickbar(idx, (warm) => {
          this.player.hypothermia = clamp(this.player.hypothermia - warm, 0, 1);
        });
        if (isFlare) {
          const on = this.flares.toggleHeld();
          this.player.say(on ? "Sinalizador aceso — luz e sombras ativas." : "Sinalizador apagado.", 2.4);
          this.hudT = 1;
        } else if (msg) {
          this.player.baseInjured = this.inventory.getInjuredFactor();
          this.player.climbRopeBonus = this.inventory.hasRope();
          this.player.say(msg, 2.4);
          this.hudT = 1;
        }
      },
    };
    this.player.teleport(SPAWN.x, SPAWN.z, SPAWN.yaw);

    progress(0.48, "Carregando aeronave polar DHC-6 e explorador…");
    this.character = new SnowCharacter();
    await Promise.all([
      this.character.load(this.textures, (cp) => progress(0.49 + cp * 0.06, "Carregando aeronave polar DHC-6 e explorador…")),
      this.cutscene.loadDetailedAircraft(this.textures),
    ]);
    if (this.destroyed) throw new Error("disposed");
    this.scene.add(this.character.root);
    this.applyQuality(this.settings.quality, true);
    this.resize();
    window.addEventListener("resize", this.onResize);
    document.addEventListener("pointerlockchange", this.onGlobalPointerLock);

    // atmosfera inicial + pré-aquecimento do terreno ao redor do jogador
    this.stepSim(0.016, true);
    progress(0.55, "Esculpindo montanhas, geleiras e planícies…");
    let guard = 0;
    for (;;) {
      this.terrain.update(this.camera.position, 40);
      const total = Math.max(1, this.terrain.nodeCount);
      progress(0.55 + Math.min(0.4, (total / 160) * 0.4), "Esculpindo montanhas, geleiras e planícies…");
      if (this.terrain.busy === 0 && guard > 3) break;
      if (++guard > 400) break;
      await this.tick();
    }
    progress(0.95, "Distribuindo rochas, florestas polares e pradarias…");
    await this.tick();
    for (let i = 0; i < 6; i++) {
      this.props.update(this.camera.position, 120);
      this.vegetation.update(this.camera.position, 650);
      this.forest.update(this.camera.position, 80);
      await this.tick();
    }
    // compila shaders antes do primeiro frame visível (incluindo aeronave e fogo/fumaça)
    this.renderer.compile(this.scene, this.camera);
    this.cutscene.prepareInitialState(true);
    this.ready = true;
    progress(1, "Pronto");
  }

  beginCutscene() {
    this.audio.start();
    this.audio.setVolumes(this.settings.masterVolume, this.settings.ambientVolume);
    this.cutscene?.start();
    this.wasCutsceneActive = true;
    this.cutsceneCaption = "Aproximação · Costa Antártica";
  }

  skipCutscene() {
    if (!this.cutscene) return;
    this.cutscene.skipToEnd();
    this.finishCutsceneHandoff();
    this.requestLock();
  }

  private finishCutsceneHandoff() {
    this.wasCutsceneActive = false;
    this.cutsceneCaption = "";
    this.audio.updateCutsceneEngines(false, 0, 0, 999, 0, 0);
    const p = this.player;
    this.inventory.resetPostCrash(true);
    p.baseInjured = this.inventory.getInjuredFactor();
    p.injured = p.baseInjured;
    p.climbRopeBonus = this.inventory.hasRope();
    p.cameraMode = "first";
    this.settings.cameraMode = "first";
    p.teleport(this.cutscene.wakeX, this.cutscene.wakeZ, this.cutscene.wakeYaw);
    p.pitch = this.cutscene.wakePitch;
    p.baseInjured = 0.85;
    p.injured = 0.85;
    p.lensWet = 0.08;
    p.lensFrost = 0.05;
    this.pendingFlare = null;
    this.flares.reset();
    // Contato inicial no local do despertar: duas marcas discretas já existem antes
    // do primeiro passo; os contatos seguintes continuam orientados pelos ossos reais.
    this.character.update(1 / 60, p.pos, p.charYaw, p.getCharacterMotion());
    if (this.character.getFootWorldPositions(this.footLPos, this.footRPos)) {
      this.foot.stamp(this.footLPos.x, this.footLPos.z, p.charYaw, 0.10, 0.31, 0.12);
      this.foot.stamp(this.footRPos.x, this.footRPos.z, p.charYaw, 0.10, 0.31, 0.12);
      this.foot.flush();
    }
    p.applyCamera(this.camera, this.baseFov, this.time);
    this.onSettingsChanged?.({ ...this.settings });
    this.hudT = 1;
  }

  setMenuOpen(open: boolean) {
    if (!this.player) return;
    this.player.menuOpen = open;
    if (open && document.pointerLockElement) document.exitPointerLock();
    this.hudT = 1;
  }

  private tryGatherNearby() {
    if (!this.ready || !this.cutscene || this.player.flight || this.player.isGathering) return;
    const cargo = this.cutscene.getNearestCollectable(this.player.pos);
    const flare = this.flares.getNearestCollectable(this.player.pos);
    if (flare && (!cargo || flare.dist < cargo.dist)) {
      this.pendingFlare = flare.id;
      this.player.triggerGather(1.35);
      this.player.say("Recolhendo sinalizador…", 1.2);
      this.hudT = 1;
      return;
    }
    if (!cargo) {
      this.player.say("Aproxime-se de uma caixa, suprimento ou sinalizador para coletar [G].", 2.2);
      return;
    }
    this.player.triggerGather();
    const collectedLabel = this.cutscene.collectCargo(cargo.index);
    if (!collectedLabel) return;
    const added = this.inventory.collectCrashSupply(collectedLabel);
    if (added) {
      this.player.climbRopeBonus = this.inventory.hasRope();
      this.player.say(`Coletado: ${added.name}`, 2.5);
    } else {
      this.player.say("Inventário sem espaço ou carga máxima atingida.", 2.4);
    }
    this.hudT = 1;
  }

  selectInventorySlot(slotIdx: number | null) {
    this.inventory.selectedSlot = slotIdx;
    this.hudT = 1;
  }

  useInventorySlot(slotIdx: number) {
    const item = this.inventory.slots[slotIdx];
    const isFlare = item?.id === "signal_flare";
    const msg = this.inventory.useSlot(slotIdx, (warm) => {
      this.player.hypothermia = clamp(this.player.hypothermia - warm, 0, 1);
    });
    if (isFlare) {
      const on = this.flares.toggleHeld();
      this.player.say(on ? "Sinalizador aceso — luz e sombras ativas." : "Sinalizador apagado.", 2.4);
    } else if (msg) {
      this.player.baseInjured = this.inventory.getInjuredFactor();
      this.player.climbRopeBonus = this.inventory.hasRope();
      this.player.say(msg, 2.4);
    }
    this.hudT = 1;
  }

  dropInventorySlot(slotIdx: number) {
    const msg = this.inventory.dropSlot(slotIdx);
    if (msg) {
      this.player.climbRopeBonus = this.inventory.hasRope();
      this.player.say(msg, 2.0);
    }
    this.hudT = 1;
  }

  assignQuickSlot(slotIdx: number, quickIdx: number) {
    if (quickIdx >= 0 && quickIdx < this.inventory.quickbar.length) {
      this.inventory.quickbar[quickIdx] = slotIdx;
      this.hudT = 1;
    }
  }

  onSettingsChanged: ((s: Settings) => void) | null = null;

  start() {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    const loop = (t: number) => {
      if (!this.running) return;
      this.raf = requestAnimationFrame(loop);
      const measuredDt = Math.max(0.001, (t - this.last) / 1000);
      const dt = Math.min(measuredDt, 0.1);
      this.last = t;
      this.frame(dt, measuredDt);
    };
    this.raf = requestAnimationFrame(loop);
  }
  stop() { this.running = false; cancelAnimationFrame(this.raf); }

  requestLock() { this.audio.start(); this.audio.setVolumes(this.settings.masterVolume, this.settings.ambientVolume); this.player.requestLock(); }

  dispose() {
    this.destroyed = true;
    this.stop();
    window.removeEventListener("resize", this.onResize);
    document.removeEventListener("pointerlockchange", this.onGlobalPointerLock);
    this.player?.detach();
    this.character?.dispose();
    this.flares?.dispose();
    this.cutscene?.dispose();
    this.particles?.dispose();
    this.rivers?.dispose();
    this.caves?.dispose();
    this.forest?.dispose();
    this.terrain?.disposeAll();
    this.post?.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }

  // ------------------------------------------------------------ configuração
  set(patch: Partial<Settings>) {
    const prev = this.settings;
    const s = { ...prev, ...patch };
    this.settings = s;
    if (patch.quality && patch.quality !== prev.quality) {
      const q = QUALITY_PRESETS[patch.quality];
      s.shadowQuality = q.shadowQuality; s.renderDistance = q.renderDistance; s.particleDensity = q.particleDensity;
      this.settings = s;
      this.applyQuality(patch.quality, false);
      this.onSettingsChanged?.(s);
    }
    if (patch.resolutionScale !== undefined) this.resize();
    if (patch.shadowQuality !== undefined) this.applyShadow();
    if (patch.fov !== undefined) this.baseFov = patch.fov;
    if (patch.mouseSens !== undefined && this.player) this.player.mouseSens = patch.mouseSens;
    if (patch.masterVolume !== undefined || patch.ambientVolume !== undefined) this.audio.setVolumes(s.masterVolume, s.ambientVolume);
    if (patch.flight !== undefined && this.player) this.player.setFlight(patch.flight);
    if (patch.flightSpeed !== undefined && this.player) this.player.flightLevel = patch.flightSpeed;
    if (patch.cameraMode !== undefined && this.player) this.player.setCameraMode(patch.cameraMode);
    if (patch.bloom !== undefined && this.post) this.post.bloom.enabled = patch.bloom;
    if (patch.hour !== undefined) this.hourPos = patch.hour;
  }
  private hourPos = DEFAULT_SETTINGS.hour;

  private applyQuality(q: keyof typeof QUALITY_PRESETS, first: boolean) {
    const p = QUALITY_PRESETS[q];
    this.terrain.lodK = p.lodK;
    this.props.radiusScale = q === "low" ? 0.5 : q === "medium" ? 0.75 : q === "high" ? 1 : 1.3;
    this.vegetation.radiusScale = q === "low" ? 0.55 : q === "medium" ? 0.78 : q === "high" ? 1 : 1.25;
    this.forest.radiusScale = q === "low" ? 0.62 : q === "medium" ? 0.84 : q === "high" ? 1 : 1.15;
    this.forest.setQuality(q);
    this.character?.setCastShadow(q !== "low");
    this.flares?.setQuality(q);
    this.applyShadow();
    this.post?.dispose();
    const { w, h } = this.size();
    this.post = new Post(this.renderer, this.scene, this.camera, w, h, p.msaa, p.bloom && this.settings.bloom);
    this.resize();
    void first;
  }

  private applyShadow() {
    const q = this.settings.shadowQuality;
    const sizes = [0, 1024, 2048, 4096], ext = [0, 48, 72, 110];
    this.sun.castShadow = q > 0;
    this.shadowMapSize = sizes[q] || 1024;
    this.shadowExtent = ext[q] || 100;
    const sh = this.sun.shadow;
    sh.mapSize.set(this.shadowMapSize, this.shadowMapSize);
    if (sh.map) { sh.map.dispose(); sh.map = null as any; }
    const c = sh.camera as THREE.OrthographicCamera;
    c.left = -this.shadowExtent; c.right = this.shadowExtent; c.top = this.shadowExtent; c.bottom = -this.shadowExtent;
    c.near = 1; c.far = 900; c.updateProjectionMatrix();
  }

  private size() {
    const p = QUALITY_PRESETS[this.settings.quality];
    const pr = Math.min(window.devicePixelRatio || 1, p.pixelRatioCap) * this.settings.resolutionScale * this.dynRes;
    const w = Math.max(2, Math.floor(this.canvas.clientWidth * pr)), h = Math.max(2, Math.floor(this.canvas.clientHeight * pr));
    return { w, h, pr };
  }
  private resize() {
    const { w, h } = this.size();
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.post?.setSize(w, h);
  }

  teleport(id: string) {
    const t = TELEPORTS.find((q) => q.id === id);
    if (!t) return;
    const r = resolveTeleport(t);
    this.player.teleport(r.x, r.z, r.yaw, this.settings.flight ? 60 : undefined);
    this.player.applyCamera(this.camera, this.baseFov, this.time);
    this.terrain.update(this.camera, 16);
    this.warmup = 2.0;
    this.player.say(`Viagem rápida: ${t.label} · carregando terreno`, 2.5);
  }

  // ------------------------------------------------------------ simulação por frame
  private stepSim(dt: number, force = false) {
    const s = this.settings;
    this.time += dt;
    U.uTime.value = this.time;
    if (s.autoTime && !force) {
      this.hourPos = (this.hourPos + (s.timeSpeed * dt) / 60) % 24;
      this.settings.hour = this.hourPos;
    }
    computeSolar(this.settings.hour, s.dayOfYear, s.latitude, this.solar);
    const p = this.player;
    this.weather.update(dt, s, p.pos, this.solar, s.renderDistance);
    const w = this.weather.s;
    computeSkyColors(this.solar, U.uOvercast.value, this.skyC);
    const sc = this.skyC;

    // uniforms compartilhados
    U.uSunDir.value.copy(this.solar.sunDir);
    U.uMoonDir.value.copy(this.solar.moonDir);
    U.uMoonIllum.value = this.solar.moonIllum;
    U.uSunColor.value.copy(sc.sunColor);
    U.uHorizonColor.value.copy(sc.horizon);
    U.uZenithColor.value.copy(sc.zenith);
    U.uFogColor.value.copy(sc.fog);
    U.uNight.value = sc.night; U.uDay.value = sc.day;
    U.uAuroraAmt.value = s.aurora ? s.auroraIntensity * (1 - 0.7 * U.uOvercast.value) : 0;

    // luz-chave: sol ou lua
    const sunDom = sc.sunI * 1.0 >= sc.moonI;
    const keyDir = sunDom ? this.solar.sunDir : this.solar.moonDir;
    U.uKeyDir.value.copy(keyDir);
    const I = (sunDom ? sc.sunI : sc.moonI) * Math.PI;
    this.sun.intensity = I;
    if (sunDom) this.sun.color.setRGB(sc.sunColor.x, sc.sunColor.y, sc.sunColor.z); else this.sun.color.setRGB(0.62, 0.74, 1.0);
    this.hemi.color.copy(sc.hemiSky); this.hemi.groundColor.copy(sc.hemiGround); this.hemi.intensity = sc.hemiI;
    this.exposure = lerp(this.exposure, sc.exposure, 1 - Math.exp(-dt * 1.5));
    this.renderer.toneMappingExposure = this.exposure;

    // jogador / personagem (visível inclusive em 1ª pessoa) / cutscene de queda / câmera
    const { h } = this.size();
    const cutWasActive = this.cutscene?.active ?? false;
    let cf: CutsceneFrame = {
      active: false, t: 0, blink: 0, fadeBlack: 0, blur: 0, muffle: 0,
      caption: "", rpmL: 0, rpmR: 0, sputterL: 0, camDistToPlane: 999,
      firePower: this.cutscene?.completed ? 1.0 : 0, cues: [],
    };

    if (!cutWasActive) {
      p.mouseSens = s.mouseSens;
      p.baseInjured = this.inventory.getInjuredFactor();
      p.climbRopeBonus = this.inventory.hasRope();
      p.update(dt, w.windVec, w.temp, 1, w.snow, w.storm);
      if (!force && !p.flight && this.cutscene.completed && !p.menuOpen) {
        this.inventory.stepVitals(dt, w.storm * (1 - p.sheltered), p.mode === "run" || p.mode === "climb", p.hypothermia);
      }
      if (!force && this.pendingFlare !== null && p.gatherProgress >= 0.56) {
        const id = this.pendingFlare;
        const added = this.inventory.collectCrashSupply("Sinalizador de emergência");
        if (added && this.flares.collect(id)) {
          p.say("Sinalizador aceso — a luz vermelha projeta sombras reais.", 3.2);
        } else if (!added) {
          p.say("Inventário sem espaço ou carga máxima atingida.", 2.4);
        }
        this.pendingFlare = null;
        this.hudT = 1;
      }
      p.applyCamera(this.camera, this.baseFov, this.time);
    }
    if (!force && this.cutscene) {
      cf = this.cutscene.update(dt, this.time, this.camera, h, w.windVec, this.particles);
      for (const cue of cf.cues) {
        if (cue.type === "engineFail") this.audio.engineFailBang();
        else if (cue.type === "impact") this.audio.planeCrashExplosion();
        else if (cue.type === "spark") this.audio.sparkBuzz(this.cutscene.getWreckCenter().distanceTo(this.camera.position));
      }
      this.cutsceneCaption = cf.caption;
      if (this.wasCutsceneActive && !cf.active) {
        this.finishCutsceneHandoff();
      }
    }

    const showChar = !p.flight && !cf.active;
    this.menuLightBlend = lerp(this.menuLightBlend, showChar && p.menuOpen ? 1 : 0, 1 - Math.exp(-dt * 8));
    const mk = this.menuLightBlend;
    if (mk > 0.01) {
      const fx = -Math.sin(p.charYaw), fz = -Math.cos(p.charYaw);
      const rx = Math.cos(p.charYaw), rz = -Math.sin(p.charYaw);
      this.menuKeyLight.position.set(p.pos.x + fx * 1.65 - rx * 0.75, p.pos.y + 1.85, p.pos.z + fz * 1.65 - rz * 0.75);
      this.menuKeyLight.intensity = mk * 4.2;
      this.menuWarmFill.position.set(p.pos.x + fx * 1.2 + rx * 0.9, p.pos.y + 1.25, p.pos.z + fz * 1.2 + rz * 0.9);
      this.menuWarmFill.intensity = mk * 1.8;
    } else {
      this.menuKeyLight.intensity = 0;
      this.menuWarmFill.intensity = 0;
    }
    if (this.character) {
      this.character.setVisible(showChar);
      this.character.setHeadVisible(showChar && (p.cameraMode === "third" || p.menuOpen));
      if (showChar) {
        this.character.update(dt, p.pos, p.charYaw, p.getCharacterMotion(), w.windVec);
        if (!force && this.character.getFootWorldPositions(this.footLPos, this.footRPos)) {
          p.syncFootContacts(dt, this.footLPos, this.footRPos, 1, w.windVec);
        }
      }
    }
    this.flares.update(this.time, p, this.character, sc.night, showChar, dt);
    this.character.setCastShadow(showChar && (this.settings.quality !== "low" || this.flares.heldActive));
    this.camera.updateMatrixWorld();
    U.uCamPos.value.copy(this.camera.position);
    this.caves.setClimate(w.temp);
    this.caves.update(this.camera, dt);
    const caveInterior = this.caves.environment.interior;

    // sombras: câmera ortográfica segue a câmera/jogador com snapping de texel
    const L = this.tmpV.copy(keyDir);
    if (L.y < 0.06) { L.y = 0.06; L.normalize(); }
    const ext = this.shadowExtent, tex = (2 * ext) / this.shadowMapSize;
    const right = this.tmpV2.set(0, 1, 0).cross(L).normalize();
    const up2 = this.tmpV3.crossVectors(L, right);
    const tp = this.camera.position;
    const px = Math.floor(tp.dot(right) / tex) * tex, py = Math.floor(tp.dot(up2) / tex) * tex, pz = tp.dot(L);
    const target = this.tmpV4.set(0, 0, 0).addScaledVector(right, px).addScaledVector(up2, py).addScaledVector(L, pz);
    this.sun.target.position.copy(target);
    this.sun.position.copy(target).addScaledVector(L, 450);
    this.sun.target.updateMatrixWorld();

    // mundo (culling de frustum e cone da câmera para otimização sem perda visual)
    this.terrain.maxDist = s.renderDistance * 1000 * 1.05;
    this.terrain.update(this.camera, force ? 30 : cf.active ? 18 : this.ready ? 5 : 20, force);
    const lakeAuto = s.lakeFreezeAuto;
    this.lakes.update(dt, w.temp, w.snow, w.wind, p.pos, lakeAuto, s.lakeFreezeManual);
    this.rivers.update(this.camera.position);
    this.ocean.update(this.camera.position, this.time, Math.min(190000, s.renderDistance * 1000 * 1.6));
    this.camera.getWorldDirection(this.camFwdVec);
    const cullFwd = force ? undefined : this.camFwdVec;
    this.props.update(this.camera.position, 4, cullFwd);
    this.vegetation.update(this.camera.position, 14, cullFwd);
    this.forest.update(this.camera.position, 12, cullFwd);
    if (this.warmup > 0 && !force) {
      this.warmup = Math.max(0, this.warmup - dt);
      this.terrain.update(this.camera, 12);
      this.props.update(this.camera.position, 18, cullFwd);
      this.vegetation.update(this.camera.position, 64, cullFwd);
      this.forest.update(this.camera.position, 40, cullFwd);
    }
    this.sky.update(this.camera.position, s.latitude, this.settings.hour, s.dayOfYear, this.solar.moonIllum);

    // partículas e vapor da boca do personagem no frio
    const viewDir = this.breathView.set(-Math.sin(p.yaw), 0, -Math.cos(p.yaw));
    const hasMouth = showChar && (p.cameraMode === "third" || p.menuOpen) && this.character?.getMouthPose(this.mouthPos, this.mouthDir);
    const breathOrigin = hasMouth ? this.mouthPos : this.camera.position;
    const breathDir = hasMouth ? this.mouthDir : viewDir;
    const breathRate = p.mode === "run" ? 1.85 : p.mode === "walk" && p.speed > 0.4 ? 1.3 : 1.0;

    this.lightColor.copy(sc.horizon).multiplyScalar(0.55 + 0.4 * sc.day).addScaledVector(sc.sunColor, 0.38 * sc.day * (1 - U.uOvercast.value * 0.6));
    this.lightColor.addScalar(0.05 * sc.night);
    this.lightColor.x = Math.min(this.lightColor.x, 1.1); this.lightColor.y = Math.min(this.lightColor.y, 1.1); this.lightColor.z = Math.min(this.lightColor.z, 1.1);
    const emitOriginY = cf.active ? sampleHeight(this.camera.position.x, this.camera.position.z, 2) : this.weather.groundY;
    const shMat = this.cutscene.getShelterMatrices();
    this.particles.update(
      dt,
      this.camera,
      w,
      this.weather.windOffset,
      { x: this.camera.position.x, z: this.camera.position.z, y: emitOriginY },
      s.particleDensity,
      h,
      this.camera.fov,
      this.lightColor,
      w.temp,
      breathDir,
      breathOrigin,
      !!hasMouth,
      breathRate,
      p.vel,
      { on: shMat.on || caveInterior > 0.02, inside: Math.max(p.sheltered, caveInterior), m0: shMat.m0, m1: shMat.m1 },
    );

    // pegadas
    this.foot.decay(w.wind, w.snow);
    this.foot.flush();

    // pós-processamento
    const ndc = this.tmpV.copy(this.solar.sunDir).multiplyScalar(1000).add(this.camera.position).project(this.camera);
    const fwd = this.tmpV2.set(0, 0, -1).applyQuaternion(this.camera.quaternion);
    const facing = fwd.dot(this.solar.sunDir) > 0.05;
    const sunVis = facing ? clamp(1.5 - Math.max(Math.abs(ndc.x), Math.abs(ndc.y)), 0, 1) * smoothstep(-3, 4, this.solar.sunElev) * (1 - U.uOvercast.value * 0.8) : 0;
    const gu = this.post.grade.uniforms as any;
    gu.uSunScreen.value.set(ndc.x * 0.5 + 0.5, ndc.y * 0.5 + 0.5);
    gu.uSunVis.value = sunVis;
    gu.uGod.value = QUALITY_PRESETS[s.quality].godrays ? 1 : 0;
    gu.uTime.value = this.time;
    const frost = clamp((-w.windChill - 28) / 48, 0, 0.72) * (0.45 + 0.55 * w.storm);
    gu.uFrost.value = cf.active ? frost * 0.45 : clamp(Math.max(frost * 0.65, p.lensFrost), 0, 0.78);
    gu.uLensWet.value = cf.active ? 0.06 : p.lensWet;
    const runTarget = !p.flight && p.mode === "run" && !cf.active ? clamp((p.speed - 3.3) / 2.2, 0, 1) : 0;
    this.runBlurSm = lerp(this.runBlurSm, runTarget, 1 - Math.exp(-dt * 7.5));
    gu.uRunBlur.value = Math.max(this.runBlurSm, cf.blur);
    gu.uBlink.value = cf.blink;
    gu.uFadeBlack.value = cf.fadeBlack;
    gu.uHypo.value = p.hypothermia;
    gu.uNight.value = sc.night;

    // Adaptação óptica junto ao incêndio: limita a soma de luz/bloom sem cortar ou escurecer
    // abruptamente a imagem. A resolução dinâmica continua ativa para segurar o frame time.
    const fireDist = this.cutscene && cf.firePower > 0.01
      ? this.cutscene.fx.fireLight.position.distanceTo(this.camera.position)
      : 999;
    const fireAmount = clamp(cf.firePower, 0, 1);
    const fireClarity = smoothstep(0.65, 5.0, fireDist);
    const exposureTarget = 1 - (1 - fireClarity) * 0.28 * fireAmount;
    this.fireExposureSm = lerp(this.fireExposureSm, exposureTarget, 1 - Math.exp(-dt * 5.5));
    const caveLight = this.caves.environment.light;
    this.renderer.toneMappingExposure = this.exposure * this.fireExposureSm * lerp(1, caveLight, caveInterior);
    const visualClarity = lerp(1, fireClarity, fireAmount);
    this.post.bloom.strength = lerp(0.085, 0.22, visualClarity);
    this.post.bloom.threshold = lerp(1.7, 1.45, visualClarity);

    // áudio (motores da cutscene + vento + fogo nos destroços)
    this.audio.updateCutsceneEngines(cf.active && cf.t < 11.4, cf.rpmL, cf.rpmR, cf.camDistToPlane, cf.sputterL, cf.muffle);
    this.audio.update(dt, {
      wind01: clamp(w.windSpeed / 26, 0, 1.2) * (1 - cf.muffle * 0.55), gust: w.gust, storm: w.storm, snow: w.snow, catabatic: w.catabatic,
      coastDist: coastZ(p.pos.x) - p.pos.z, night: sc.night, onLakeIce: p.surface.kind === "lakeIce", nearLakeIce: !!p.surface.inLake,
      glacier: clamp(p.surface.ice * 1.2, 0, 1), mountain: p.surface.mount, temp: w.temp,
      x: this.camera.position.x, y: this.camera.position.y, z: this.camera.position.z, yaw: p.yaw, pitch: p.pitch, speed: p.speed,
      underwater: p.surface.kind === "water" && this.camera.position.y < (p.surface.waterLevel ?? -1e9),
      fireDist, firePower: cf.firePower, sheltered: cf.active ? 0 : p.sheltered,
    });
  }

  private frame(dt: number, measuredDt = dt) {
    if (this.destroyed || !this.ready) return;
    this.renderer.info.reset();
    this.stepSim(dt);
    this.post.render(dt);

    // FPS medido com o tempo real do requestAnimationFrame; o dt limitado é só da física.
    // Assim a resolução dinâmica reage imediatamente a overdraw real perto do fogo.
    this.fpsAcc += measuredDt; this.fpsN++;
    if (this.fpsAcc >= 0.5) {
      const sampleWindow = this.fpsAcc;
      this.fps = this.fpsN / sampleWindow; this.fpsAcc = 0; this.fpsN = 0;
      if (this.fps < 30) { this.lowT += sampleWindow; this.highT = 0; } else if (this.fps > 56) { this.highT += sampleWindow; this.lowT = 0; } else { this.lowT = 0; this.highT = 0; }
      if (this.lowT >= 2 && this.dynRes > 0.55) { this.dynRes = Math.max(0.55, this.dynRes - 0.1); this.lowT = 0; this.resize(); }
      if (this.highT >= 8 && this.dynRes < 1) { this.dynRes = Math.min(1, this.dynRes + 0.05); this.highT = 0; this.resize(); }
    }
    this.hudT += dt;
    if (this.hudT > 0.12 && this.onHud) { this.hudT = 0; this.onHud(this.makeHud()); }
  }

  private makeHud(): HudState {
    const p = this.player, w = this.weather.s, sf = p.surface;
    const heading = ((-p.yaw * 180) / Math.PI + 360 * 10) % 360;
    const kindName: Record<string, string> = { snow: sf.powder > 0.6 ? "Neve fofa" : sf.powder > 0.3 ? "Neve compactada" : "Neve endurecida pelo vento", ice: "Gelo azul exposto", rock: "Rocha", lakeIce: "Gelo de lago", water: sf.inLake ? "Água sob o gelo rompido" : "Água do mar" };
    let lakeInfo = "";
    if (sf.inLake) {
      const l = this.lakes.lakes.find((q) => q.def.name === sf.inLake)!;
      lakeInfo = `${sf.inLake} — ${stageName(l.freeze, l.snow)} · gelo ${Math.round(sf.thickness * 100)} cm${sf.safe ? "" : " (INSEGURO)"}`;
    }
    const r = this.renderer.info.render;
    const nearCargo = !p.flight && !this.cutscene?.active ? this.cutscene?.getNearestCollectable(p.pos) ?? null : null;
    const nearFlare = !p.flight && !this.cutscene?.active ? this.flares.getNearestCollectable(p.pos) : null;
    const nearInteraction = nearFlare && (!nearCargo || nearFlare.dist < nearCargo.dist) ? nearFlare : nearCargo;
    const wc = this.cutscene?.getWreckCenter() ?? p.pos;
    const caveId = this.caves.environment.caveId;
    const region = caveId === "wet_rock_coast" ? "Gruta Úmida da Costa Rochosa" : caveId === "blue_ice_shelf" ? "Caverna Azul da Plataforma" : regionName(p.pos.x, p.pos.z);
    return {
      x: p.pos.x, y: p.pos.y, z: p.pos.z, heading, region,
      temperature: w.temp, windChill: w.windChill, windSpeed: w.windSpeed * 3.6, visibility: w.visibility,
      surface: p.flight ? "Em voo" : kindName[sf.kind] ?? sf.kind, altitude: p.pos.y - (p.flight ? sf.terrainH : 0),
      hour: this.settings.hour, sunElevation: this.solar.sunElev,
      season: this.solar.polar || seasonName(this.solar.seasonF, this.settings.dayOfYear),
      fps: this.fps, flight: p.flight, speed: p.speed * 3.6, hypothermia: p.hypothermia, message: p.message, lakeInfo,
      mode: p.mode, thirdPerson: !p.flight && p.cameraMode === "third", frost: clamp((-w.windChill - 22) / 38, 0, 1), auroraActive: this.settings.aurora && this.skyC.night > 0.3,
      drawCalls: r.calls, triangles: r.triangles, chunks: this.terrain.nodeCount, pending: this.terrain.pending,
      cutsceneActive: !!this.cutscene?.active, cutsceneCaption: this.cutsceneCaption,
      canGather: nearInteraction?.label ?? null,
      canClimb: p.canClimb,
      menuOpen: p.menuOpen,
      wreckDist: Math.round(Math.hypot(p.pos.x - wc.x, p.pos.z - wc.z)),
      wreckPos: { x: wc.x, z: wc.z },
      supplyPins: [...(this.cutscene?.getRemainingCargoPoints() ?? []), ...this.flares.getRemainingPoints()],
      inventory: this.inventory.snapshot(),
    };
  }
}
