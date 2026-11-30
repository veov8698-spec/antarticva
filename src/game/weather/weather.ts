// CLIMA — estado atmosférico que AFETA os sistemas (não só visual):
//  • temperatura regional (costa x interior), sazonal, altitude (gradiente adiabático), dia/noite, nuvens;
//  • vento base + vento CATABÁTICO (desce a encosta, mais forte no interior frio e em declives);
//  • sensação térmica; visibilidade; acúmulo de neve; umidade da neve costeira; rajadas;
//  • modo dinâmico: ciclos de tempestade que passam pelo mundo.
import * as THREE from "three";
import { WEATHER_LEVEL_PRESETS, type Settings, type WeatherLevel } from "../core/config";
import { sampleHeight, coastZ } from "../world/heightfield";
import { clamp, smoothstep, lerp } from "../core/noise";
import { U } from "../render/atmosphere";
import type { SolarState } from "../sky/solar";

type ManualWeather = Pick<Settings, "snow" | "wind" | "fog" | "cloud">;

export interface WeatherState {
  snow: number; wind: number; fog: number; cloud: number;
  storm: number;
  temp: number; windChill: number;
  windSpeed: number; // m/s
  windVec: THREE.Vector3; // m/s (x,z)
  gust: number;
  visibility: number; // m
  fogEff: number;
  snowCover: number;
  catabatic: number; // m/s
  downhill: THREE.Vector2;
  groundGrad: THREE.Vector2;
  inland: number;
  extreme: number; // peso suave do nível polar, também usado pelas partículas
  squall: number; // pulso lento 0..1 de densidade/rajada, sem alternância brusca
}

export class Weather {
  s: WeatherState = {
    snow: 0.14, wind: 0.3, fog: 0.14, cloud: 0.38, storm: 0, temp: -15, windChill: -20, windSpeed: 5,
    windVec: new THREE.Vector3(), gust: 0, visibility: 30000, fogEff: 0.14, snowCover: 0.2, catabatic: 0,
    downhill: new THREE.Vector2(), groundGrad: new THREE.Vector2(), inland: 0.5,
    extreme: 0, squall: 0.5,
  };
  private t = 0;
  private gradTimer = 99;
  private tempSmooth = -15;
  private activeLevel: WeatherLevel | null = null;
  private previousManual: ManualWeather = { snow: 0, wind: 0, fog: 0, cloud: 0 };
  private targets: ManualWeather = { ...WEATHER_LEVEL_PRESETS.normal };
  private extremeMix = 0;
  windOffset = new THREE.Vector3();
  windAngle = 0;
  groundY = 0;

  update(dt: number, set: Settings, p: THREE.Vector3, solar: SolarState, renderDistKm: number) {
    this.t += dt;
    const s = this.s;
    // O nível troca a base; deltas dos sliders/presets manuais continuam valendo.
    // Assim até chamadas externas que alterem somente weatherLevel mantêm o novo alvo.
    const level = set.weatherLevel ?? "normal";
    const profile = WEATHER_LEVEL_PRESETS[level];
    const prev = this.previousManual;
    if (this.activeLevel === null) {
      this.targets.snow = set.snow; this.targets.wind = set.wind; this.targets.fog = set.fog; this.targets.cloud = set.cloud;
    } else if (this.activeLevel !== level) {
      const manualChanged = set.snow !== prev.snow || set.wind !== prev.wind || set.fog !== prev.fog || set.cloud !== prev.cloud;
      const isLevelPreset = set.snow === profile.snow && set.wind === profile.wind && set.fog === profile.fog && set.cloud === profile.cloud;
      const next = !manualChanged || isLevelPreset ? profile : set;
      this.targets.snow = next.snow; this.targets.wind = next.wind; this.targets.fog = next.fog; this.targets.cloud = next.cloud;
    } else {
      this.targets.snow = clamp(this.targets.snow + set.snow - prev.snow, 0, 1);
      this.targets.wind = clamp(this.targets.wind + set.wind - prev.wind, 0, 1);
      this.targets.fog = clamp(this.targets.fog + set.fog - prev.fog, 0, 1);
      this.targets.cloud = clamp(this.targets.cloud + set.cloud - prev.cloud, 0, 1);
    }
    prev.snow = set.snow; prev.wind = set.wind; prev.fog = set.fog; prev.cloud = set.cloud;
    this.activeLevel = level;

    let tSnow = this.targets.snow, tWind = this.targets.wind, tFog = this.targets.fog, tCloud = this.targets.cloud;
    if (set.dynamicWeather) {
      const k = this.t;
      const st = smoothstep(0.55, 0.95, 0.5 + 0.5 * Math.sin(k * 0.0035 + Math.sin(k * 0.0011) * 2));
      tSnow = Math.max(tSnow, st * 0.95);
      tWind = Math.max(tWind, 0.2 + st * 0.75);
      tFog = Math.max(tFog, st * 0.5);
      tCloud = Math.max(tCloud, 0.2 + st * 0.8);
    }

    // Frentes polares lentas: variam partículas, vento e visibilidade em conjunto.
    // O peso suavizado evita uma troca instantânea de shader/densidade ao mudar o nível.
    this.extremeMix += ((level === "extreme" ? 1 : 0) - this.extremeMix) * (1 - Math.exp(-dt / 6));
    s.extreme = this.extremeMix;
    s.squall = 0.5 + 0.5 * Math.sin(this.t * 0.061 + Math.sin(this.t * 0.017) * 1.8);
    tSnow = clamp(tSnow * lerp(1, 0.78 + 0.34 * s.squall, this.extremeMix) + this.extremeMix * 0.025 * s.squall, 0, 1);
    tWind = clamp(tWind * lerp(1, 0.86 + 0.24 * s.squall, this.extremeMix), 0, 1);
    tFog = clamp(tFog + this.extremeMix * (0.02 + 0.055 * s.squall), 0, 1);

    const tau = level === "extreme" ? 8 : level === "medium" ? 6.5 : 5;
    const a = 1 - Math.exp(-dt / tau);
    s.snow += (tSnow - s.snow) * a;
    s.wind += (tWind - s.wind) * a;
    s.fog += (tFog - s.fog) * a;
    s.cloud += (tCloud - s.cloud) * a;
    s.storm = smoothstep(0.26, 0.84, s.snow * (0.55 + s.wind));

    // geografia local: gradiente do terreno (ventos catabáticos) a cada 0.4 s
    this.gradTimer += dt;
    if (this.gradTimer > 0.4) {
      this.gradTimer = 0;
      const e = 40;
      const hl = sampleHeight(p.x - e, p.z, 40), hr = sampleHeight(p.x + e, p.z, 40);
      const hd = sampleHeight(p.x, p.z - e, 40), hu = sampleHeight(p.x, p.z + e, 40);
      s.groundGrad.set((hr - hl) / (2 * e), (hu - hd) / (2 * e));
      this.groundY = sampleHeight(p.x, p.z, 10);
      s.downhill.set(-s.groundGrad.x, -s.groundGrad.y);
    }
    const d = coastZ(p.x) - p.z;
    s.inland = smoothstep(0, 24000, d);
    const alt = Math.max(p.y, this.groundY);

    // temperatura
    const seasonT = (solar.seasonF + 1) * 0.5;
    const tSummer = lerp(-2, -26, s.inland), tWinter = lerp(-22, -56, s.inland);
    let T = lerp(tWinter, tSummer, seasonT);
    T += -6.5 * (Math.max(alt, 0) - 100) / 1000 * 0.8;
    T += 3.5 * clamp(solar.sunElev / 25, -1, 1) * (0.4 + 0.6 * seasonT);
    T += 4 * s.cloud + 2 * s.storm;
    if (!set.tempAuto) T = set.tempManual;
    this.tempSmooth += (T - this.tempSmooth) * (1 - Math.exp(-dt / 4));
    s.temp = this.tempSmooth;

    // vento: base + catabático + rajadas
    const ang = (set.windDir * Math.PI) / 180;
    this.windAngle = ang;
    const baseSpeed = s.wind * 26;
    const slope = Math.hypot(s.groundGrad.x, s.groundGrad.y);
    const cold = smoothstep(-5, -35, s.temp);
    const cat = 9 * clamp(slope * 7, 0.1, 1) * s.inland * (0.5 + cold) * (1 + clamp(alt / 3000, 0, 1)) * (0.3 + s.wind);
    s.catabatic = cat;
    const gust = Math.max(0, Math.sin(this.t * 0.37) + 0.7 * Math.sin(this.t * 0.91 + 1.3) + 0.4 * Math.sin(this.t * 2.3) - 0.25);
    s.gust = clamp(gust * 0.55, 0, 1) * (0.25 + s.wind);
    const gm = 1 + s.gust * 0.75;
    const dl = Math.hypot(s.downhill.x, s.downhill.y) || 1;
    s.windVec.set(
      (Math.cos(ang) * baseSpeed + (s.downhill.x / dl) * cat) * gm,
      0,
      (Math.sin(ang) * baseSpeed + (s.downhill.y / dl) * cat) * gm
    );
    s.windSpeed = Math.hypot(s.windVec.x, s.windVec.z);
    this.windOffset.addScaledVector(s.windVec, dt);

    const v = Math.max(s.windSpeed * 3.6, 0);
    s.windChill = v > 4.8 ? 13.12 + 0.6215 * s.temp - 11.37 * Math.pow(v, 0.16) + 0.3965 * s.temp * Math.pow(v, 0.16) : s.temp;

    // neve acumulada
    if (s.temp < -1) s.snowCover += s.snow * dt * 0.0008;
    s.snowCover -= dt * (s.wind * s.wind * 0.0003 + (s.temp > -3 ? (s.temp + 3) * 0.0006 : 0));
    s.snowCover = clamp(s.snowCover, 0.05, 1);

    // Visibilidade baixa sem uma parede branca: névoa de distância e blowing snow
    // permanecem separados, com teto no componente raso e silhuetas preservadas.
    const snowFog = clamp(
      s.storm * 0.68 + Math.max(0, s.snow - 0.08) * 0.42 + clamp(s.windSpeed / 24, 0, 0.35) * s.snowCover * 0.3,
      0,
      0.78
    );
    s.fogEff = clamp(s.fog + s.storm * 0.62 + Math.max(0, s.snow - 0.28) * 0.32 + snowFog * 0.16, 0, 1.15);
    const nightGloom = smoothstep(3, -8, solar.sunElev);
    const polarDensity = this.extremeMix * (7 + 13 * s.squall);
    const fogLen = Math.max(180, ((renderDistKm * 1000 * 0.52) /
      (1 + 22 * s.fogEff * s.fogEff + snowFog * snowFog * 24 + polarDensity)) * (1 - nightGloom * 0.28));
    s.visibility = fogLen * 1.1;
    U.uFogLen.value = fogLen;
    U.uFogHeightDens.value = (1e-5 + s.fogEff * 1.4e-4 + snowFog * 1.5e-4) * (1 + nightGloom * 0.35);
    U.uFogHeightBase.value = 350 + 250 * Math.sin(this.t * 0.01);
    U.uSnowFog.value = snowFog;
    U.uCloud.value = s.cloud;
    U.uOvercast.value = smoothstep(0.55, 1, s.cloud);
    U.uWindAmt.value = clamp(s.windSpeed / 26, 0, 1.2);
    U.uWindDir.value.set(Math.cos(ang), Math.sin(ang));
    U.uWindOffs.value.set(this.windOffset.x * 0.35 + this.t * 3, this.windOffset.z * 0.35);
    U.uSnowCover.value = s.snowCover;
    U.uWet.value = smoothstep(-9, 0.5, s.temp);
  }
}
