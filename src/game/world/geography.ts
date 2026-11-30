// Dados geográficos "dirigidos" do continente (controle artístico sobre a geração procedural).
// Sistema de coordenadas: x = leste, z = sul, y = altitude (m). Nível do mar em y = 0.
// O oceano fica ao sul (+z); a cordilheira principal ao norte do ponto de partida.

export const COAST_Z = 22000;
/** direção (rad) para onde o vento predominante sopra: (cos, sin) em (x, z). Orienta dunas e sastrugi. */
export const WIND_ANGLE = 0.72;
export const SPAWN = { x: 150, z: 5200, yaw: 0 };

export interface LakeDef {
  id: string;
  name: string;
  x: number;
  z: number;
  R: number;
  ar: number; // razão do eixo longo
  rot: number;
  depth: number;
  bank: number;
  seed: number;
  freeze0: number; // estágio inicial de congelamento (0 líquido .. 1 congelado)
  snow0: number;
  rate: number; // multiplicador de velocidade de congelamento
  region: string;
}

export const LAKE_DEFS: LakeDef[] = [
  { id: "aurora", name: "Lago Aurora", x: -2300, z: 3000, R: 1050, ar: 1.35, rot: 0.5, depth: 38, bank: 1.8, seed: 3.1, freeze0: 1.0, snow0: 0.06, rate: 1.0, region: "Lagos Congelados" },
  { id: "espelho", name: "Lago Espelho", x: 2500, z: 1300, R: 640, ar: 1.2, rot: -0.4, depth: 24, bank: 1.5, seed: 8.7, freeze0: 0.5, snow0: 0.0, rate: 1.1, region: "Lagos Congelados" },
  { id: "degelo", name: "Lago Degelo", x: -6600, z: -200, R: 520, ar: 1.5, rot: 1.1, depth: 16, bank: 1.2, seed: 5.2, freeze0: 0.36, snow0: 0.0, rate: 1.6, region: "Lagos Congelados" },
  { id: "cratera", name: "Lago da Cratera", x: 7200, z: 9000, R: 240, ar: 1.1, rot: 0.2, depth: 26, bank: 1.2, seed: 12.4, freeze0: 0.95, snow0: 0.1, rate: 1.0, region: "Crateras" },
  { id: "escuro", name: "Lagoa Escura", x: -9000, z: 7000, R: 330, ar: 1.15, rot: 0.8, depth: 28, bank: 1.2, seed: 2.9, freeze0: 0.08, snow0: 0.0, rate: 0.7, region: "Crateras" },
  { id: "costeira", name: "Lagoa Costeira", x: -15500, z: 18500, R: 360, ar: 1.7, rot: 0.3, depth: 10, bank: 1.0, seed: 17.3, freeze0: 0.82, snow0: 0.05, rate: 0.9, region: "Costa Antártica" },
];

export interface CraterDef { x: number; z: number; R: number; depth: number }
export const HAND_CRATERS: CraterDef[] = [
  { x: 7200, z: 9000, R: 600, depth: 72 },
  { x: 5000, z: 10700, R: 310, depth: 44 },
  { x: 9300, z: 7600, R: 400, depth: 58 },
  { x: 8400, z: 11300, R: 190, depth: 30 },
  { x: 5900, z: 7400, R: 150, depth: 24 },
  { x: -9000, z: 7000, R: 640, depth: 66 },
  { x: -12200, z: 9600, R: 270, depth: 36 },
  { x: -7600, z: 11200, R: 440, depth: 52 },
  { x: -10800, z: 5200, R: 170, depth: 26 },
];

export interface RiftDef {
  x1: number; z1: number; x2: number; z2: number;
  w: number; depth: number; bridges: number[]; bw: number; id: number;
}
export const RIFTS: RiftDef[] = [
  { x1: 5200, z1: 300, x2: 6900, z2: 760, w: 24, depth: 125, bridges: [0.35, 0.74], bw: 14, id: 1 },
  { x1: 7000, z1: -600, x2: 8500, z2: 260, w: 15, depth: 82, bridges: [0.5], bw: 10, id: 2 },
  { x1: 6000, z1: 2000, x2: 8200, z2: 2420, w: 32, depth: 98, bridges: [0.22, 0.58, 0.86], bw: 16, id: 3 },
  { x1: 4300, z1: -700, x2: 5500, z2: -1250, w: 11, depth: 58, bridges: [0.6], bw: 8, id: 4 },
  { x1: 8700, z1: 1300, x2: 9500, z2: 2300, w: 18, depth: 70, bridges: [0.4], bw: 10, id: 5 },
];

export const ZONE_C = { x: 6700, z: 900, r: 4300 };

/**
 * Corredores glaciais dirigidos. Eles atravessam somente as cadeias já presentes no
 * heightfield; não são um segundo mapa nem substituem as definições de lagos, costa ou fendas.
 * width/depth/floor estão em metros e os pontos formam o eixo aproximado do vale.
 */
export interface GlacialValleyDef {
  id: string;
  name: string;
  points: readonly (readonly [number, number])[];
  width: number;
  depth: number;
  floor: number;
  seed: number;
}

export const GLACIAL_VALLEYS: GlacialValleyDef[] = [
  {
    id: "aurora", name: "Vale Aurora", width: 620, depth: 1900, floor: 150, seed: 3.7,
    points: [[-4050, -7900], [-3500, -5650], [-3450, -3350], [-2900, -1050], [-2500, 1050]],
  },
  {
    id: "branco", name: "Vale do Passo Branco", width: 690, depth: 2200, floor: 120, seed: 8.2,
    points: [[250, -7900], [720, -5650], [1280, -3400], [1030, -1150], [1380, 850]],
  },
  {
    id: "vostok", name: "Vale Vostok", width: 580, depth: 1850, floor: 180, seed: 12.9,
    points: [[-11100, -10100], [-10500, -7550], [-10050, -5100], [-9450, -2500], [-8550, 0]],
  },
  {
    id: "sentinela", name: "Vale Sentinela", width: 720, depth: 2100, floor: 210, seed: 18.4,
    points: [[11350, -8750], [12100, -6400], [12600, -4050], [12000, -1650], [11050, 750]],
  },
];

/** Marcos nomeados nas passagens; usados pelo HUD sem criar novos destinos de viagem. */
export interface MountainPassDef { id: string; name: string; x: number; z: number; r: number }
export const MOUNTAIN_PASSES: MountainPassDef[] = [
  { id: "branco", name: "Passo Branco", x: 1280, z: -3400, r: 1050 },
  { id: "vostok", name: "Passo Vostok", x: -10050, z: -5100, r: 900 },
  { id: "sentinela", name: "Passo Sentinela", x: 12600, z: -4050, r: 1100 },
];

export interface Teleport {
  id: string;
  label: string;
  kind: "xy" | "coastShelf" | "coastRocky" | "lake" | "cave";
  x: number; z: number; lake?: string; cave?: string; yaw: number; flyAlt?: number;
}
export const TELEPORTS: Teleport[] = [
  { id: "plains", label: "Planícies Glaciais", kind: "xy", x: SPAWN.x, z: SPAWN.z, yaw: 0 },
  { id: "range", label: "Sopé da Cordilheira", kind: "xy", x: 900, z: -700, yaw: 0 },
  { id: "pass_white", label: "Passo Branco", kind: "xy", x: 1280, z: -3400, yaw: 0.2 },
  { id: "forest", label: "Floresta Nevada", kind: "xy", x: -3000, z: 2000, yaw: 0.4 },
  { id: "aurora", label: "Lago Aurora", kind: "lake", lake: "aurora", x: 0, z: 0, yaw: 0.6 },
  { id: "espelho", label: "Lago Espelho (parcial)", kind: "lake", lake: "espelho", x: 0, z: 0, yaw: 0.3 },
  { id: "degelo", label: "Lago Degelo (fino)", kind: "lake", lake: "degelo", x: 0, z: 0, yaw: 0.5 },
  { id: "cliff", label: "Penhascos e Abismos de Gelo", kind: "xy", x: 6150, z: 1180, yaw: 3.0 },
  { id: "craters", label: "Crateras", kind: "lake", lake: "cratera", x: 0, z: 0, yaw: 1.2 },
  { id: "shelf", label: "Costa — Plataforma de Gelo", kind: "coastShelf", x: 9000, z: 0, yaw: Math.PI },
  { id: "rocky", label: "Costa Rochosa (musgos)", kind: "coastRocky", x: -17500, z: 0, yaw: Math.PI },
  { id: "wet_cave", label: "Gruta Úmida da Costa", kind: "cave", cave: "wet_rock_coast", x: 0, z: 0, yaw: Math.PI * 0.5 },
  { id: "ice_cave", label: "Caverna Azul da Plataforma", kind: "cave", cave: "blue_ice_shelf", x: 0, z: 0, yaw: 0 },
];
