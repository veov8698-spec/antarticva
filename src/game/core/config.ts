// Configurações globais, presets de qualidade e tipos compartilhados entre UI e engine.
import type { InventorySnapshot } from "../player/inventory";

export type Quality = "low" | "medium" | "high" | "ultra";
export type WeatherLevel = "passive" | "normal" | "medium" | "extreme";

export interface Settings {
  quality: Quality;
  resolutionScale: number; // 0.5 .. 1.5
  fov: number;
  mouseSens: number;
  masterVolume: number;
  ambientVolume: number;
  shadowQuality: number; // 0 off, 1 low, 2 med, 3 high
  renderDistance: number; // km
  particleDensity: number; // 0..1
  autoTime: boolean;
  hour: number; // 0..24
  timeSpeed: number; // horas de jogo por minuto real
  dayOfYear: number; // 0..365 (355 ≈ solstício de verão austral)
  latitude: number; // graus (negativo = hemisfério sul)
  snow: number; // 0..1 intensidade da nevasca
  wind: number; // 0..1
  windDir: number; // graus
  fog: number; // 0..1 neblina
  cloud: number; // 0..1 cobertura
  weatherLevel: WeatherLevel; // preset-base; os controles manuais continuam disponíveis
  dynamicWeather: boolean;
  tempAuto: boolean;
  tempManual: number; // °C
  aurora: boolean;
  auroraIntensity: number;
  flight: boolean;
  flightSpeed: number; // 0 normal, 1 rápido, 2 turbo
  lakeFreezeAuto: boolean;
  lakeFreezeManual: number; // 0..1
  bloom: boolean;
  cameraMode: "third" | "first";
}

export const WEATHER_LEVEL_PRESETS = {
  passive: { snow: 0, wind: 0.08, fog: 0.025, cloud: 0.16 },
  normal: { snow: 0.2, wind: 0.32, fog: 0.12, cloud: 0.52 },
  medium: { snow: 0.55, wind: 0.62, fog: 0.28, cloud: 0.86 },
  extreme: { snow: 0.96, wind: 0.96, fog: 0.46, cloud: 1 },
} satisfies Record<WeatherLevel, Pick<Settings, "snow" | "wind" | "fog" | "cloud">>;

export const DEFAULT_SETTINGS: Settings = {
  quality: "high",
  resolutionScale: 1,
  fov: 72,
  mouseSens: 1,
  masterVolume: 0.7,
  ambientVolume: 0.8,
  shadowQuality: 2,
  renderDistance: 45,
  particleDensity: 0.7,
  autoTime: true,
  hour: 23.2,
  timeSpeed: 0.25,
  dayOfYear: 120,
  latitude: -72,
  ...WEATHER_LEVEL_PRESETS.normal,
  weatherLevel: "normal",
  windDir: 40,
  dynamicWeather: false,
  tempAuto: true,
  tempManual: -26,
  aurora: true,
  auroraIntensity: 1.45,
  flight: false,
  flightSpeed: 1,
  lakeFreezeAuto: true,
  lakeFreezeManual: 0.8,
  bloom: true,
  cameraMode: "first",
};

export interface QualityPreset {
  pixelRatioCap: number;
  shadowQuality: number;
  renderDistance: number;
  particleDensity: number;
  msaa: number;
  lodK: number; // multiplicador do critério de subdivisão do terreno
  bloom: boolean;
  godrays: boolean;
}

export const QUALITY_PRESETS: Record<Quality, QualityPreset> = {
  low: { pixelRatioCap: 1, shadowQuality: 1, renderDistance: 25, particleDensity: 0.4, msaa: 0, lodK: 1.35, bloom: false, godrays: false },
  medium: { pixelRatioCap: 1.25, shadowQuality: 2, renderDistance: 35, particleDensity: 0.6, msaa: 2, lodK: 1.65, bloom: true, godrays: true },
  high: { pixelRatioCap: 1.5, shadowQuality: 2, renderDistance: 45, particleDensity: 0.75, msaa: 4, lodK: 2.05, bloom: true, godrays: true },
  ultra: { pixelRatioCap: 2, shadowQuality: 3, renderDistance: 70, particleDensity: 1, msaa: 4, lodK: 2.4, bloom: true, godrays: true },
};

/** Estado que a engine publica para o HUD (≈8 Hz). */
export interface HudState {
  x: number; y: number; z: number;
  heading: number; // graus, 0 = norte
  region: string;
  temperature: number;
  windChill: number;
  windSpeed: number; // km/h
  visibility: number; // m
  surface: string;
  altitude: number;
  hour: number;
  sunElevation: number;
  season: string;
  fps: number;
  flight: boolean;
  speed: number;
  hypothermia: number;
  message: string;
  lakeInfo: string;
  mode: "walk" | "run" | "swim" | "fly" | "slide" | "climb" | "gather";
  thirdPerson: boolean;
  frost: number; // 0..1 gelo na tela
  auroraActive: boolean;
  drawCalls: number;
  triangles: number;
  chunks: number;
  pending: number;
  cutsceneActive: boolean;
  cutsceneCaption: string;
  canGather: string | null;
  canClimb: boolean;
  menuOpen: boolean;
  wreckDist: number;
  wreckPos: { x: number; z: number };
  supplyPins: { x: number; z: number; label: string }[];
  inventory: InventorySnapshot;
}

export const WORLD_LIMIT = 60000;
