// INVENTÁRIO TÁTICO & ESTADO MÉDICO — gerencia ferimentos localizados pós-queda (Raio-X),
// slots modulares vazios no início, coleta de suprimentos dos destroços e uso de itens curativos/térmicos.
import { clamp } from "../core/noise";

export type BodyZoneId = "rightArm" | "abdomen" | "rightLeg";

export interface InjuryZone {
  id: BodyZoneId;
  title: string;
  condition: string;
  detail: string;
  severity: number; // 0 = curado, 1 = crítico
}

export type ItemCategory = "medical" | "survival" | "gear" | "resource";

export interface InventoryItem {
  id: string;
  name: string;
  shortLabel: string;
  category: ItemCategory;
  icon: "medkit" | "bandage" | "rations" | "water" | "flare" | "radio" | "tools" | "rope" | "backpack" | "fuel";
  weightKg: number;
  qty: number;
  maxStack: number;
  healZone?: BodyZoneId | "all";
  healAmt?: number;
  hpRestore?: number;
  hydrationRestore?: number;
  energyRestore?: number;
  warmthRestore?: number;
  desc: string;
}

export interface TacticalLogEntry {
  time: string;
  text: string;
  kind: "warn" | "danger" | "ok" | "info";
}

export interface InventorySnapshot {
  hp: number;
  hydration: number;
  energy: number;
  stabilization: number;
  bleeding: boolean;
  fatigue: boolean;
  injuredFactor: number;
  injuries: InjuryZone[];
  slots: (InventoryItem | null)[];
  gearSlots: (InventoryItem | null)[];
  quickbar: (number | null)[]; // índices em `slots`
  selectedSlot: number | null;
  weightKg: number;
  maxWeightKg: number;
  collectedCount: number;
  hasRope: boolean;
  hasRadio: boolean;
  logs: TacticalLogEntry[];
}

export const BACKPACK_SLOT_COUNT = 20;
export const GEAR_SLOT_COUNT = 4;
export const QUICKBAR_COUNT = 6;

const nowStamp = () => {
  const d = new Date();
  return `[${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}:${String(d.getSeconds()).padStart(2, "0")}]`;
};

interface SupplyTemplate {
  id: string;
  name: string;
  shortLabel: string;
  category: ItemCategory;
  icon: InventoryItem["icon"];
  weightKg: number;
  maxStack: number;
  healZone?: BodyZoneId | "all";
  healAmt?: number;
  hpRestore?: number;
  hydrationRestore?: number;
  energyRestore?: number;
  warmthRestore?: number;
  desc: string;
}

function mapCrashSupplyTemplate(rawName: string): SupplyTemplate {
  const n = rawName.toLowerCase();
  if (n.includes("sinalizador de emergência") || n === "sinalizador") {
    return {
      id: "signal_flare",
      name: "Sinalizador de Emergência",
      shortLabel: "SINALIZADOR",
      category: "survival",
      icon: "flare",
      weightKg: 0.28,
      maxStack: 6,
      desc: "Luz vermelha de emergência. Use para acender/apagar; acompanha a mão do explorador.",
    };
  }
  if (n.includes("primeiros socorros") || n.includes("first aid")) {
    return {
      id: "first_aid",
      name: "Kit Primeiros Socorros",
      shortLabel: "1º SOCORROS",
      category: "medical",
      icon: "medkit",
      weightKg: 1.4,
      maxStack: 4,
      healZone: "all",
      healAmt: 0.42,
      hpRestore: 28,
      desc: "Estanca sangramento, desinfeta cortes e estabiliza fraturas pós-impacto.",
    };
  }
  if (n.includes("médica") || n.includes("medica")) {
    return {
      id: "medkit_pro",
      name: "Caixa Médica SAR",
      shortLabel: "MED-KIT SAR",
      category: "medical",
      icon: "medkit",
      weightKg: 2.2,
      maxStack: 3,
      healZone: "all",
      healAmt: 0.65,
      hpRestore: 42,
      warmthRestore: 0.12,
      desc: "Atadura compressiva, tala ortopédica e analgésico polar completo.",
    };
  }
  if (n.includes("água") || n.includes("agua")) {
    return {
      id: "water_canteen",
      name: "Água Purificada Polar",
      shortLabel: "ÁGUA 2L",
      category: "survival",
      icon: "water",
      weightKg: 1.8,
      maxStack: 5,
      hydrationRestore: 38,
      energyRestore: 10,
      desc: "Hidratação essencial contra fadiga severa no clima ártico seco.",
    };
  }
  if (n.includes("sobrevivência") || n.includes("sobrevivencia")) {
    return {
      id: "survival_kit",
      name: "Kit Térmico · Sinalizador",
      shortLabel: "TÉRMICO",
      category: "survival",
      icon: "flare",
      weightKg: 1.6,
      maxStack: 4,
      warmthRestore: 0.45,
      hpRestore: 10,
      healZone: "rightLeg",
      healAmt: 0.25,
      desc: "Manta térmica aluminizada e aquecedor químico de emergência.",
    };
  }
  if (n.includes("rádio") || n.includes("radio")) {
    return {
      id: "hf_radio",
      name: "Rádio HF · Transmissor ELT",
      shortLabel: "RÁDIO ELT",
      category: "gear",
      icon: "radio",
      weightKg: 2.4,
      maxStack: 1,
      desc: "Equipamento tático de busca e resgate para sintonizar sinal polar.",
    };
  }
  if (n.includes("corda")) {
    return {
      id: "climb_rope",
      name: "Corda Alpinista 25m",
      shortLabel: "CORDA 25M",
      category: "gear",
      icon: "rope",
      weightKg: 1.9,
      maxStack: 2,
      desc: "Corda dinâmica resistente ao gelo — acelera escalada em encostas íngremes.",
    };
  }
  if (n.includes("ferramenta")) {
    return {
      id: "sar_tools",
      name: "Kit de Ferramentas SAR",
      shortLabel: "FERRAMENTAS",
      category: "gear",
      icon: "tools",
      weightKg: 3.1,
      maxStack: 2,
      desc: "Chaves de aço, alicate isolado e reparo de emergência.",
    };
  }
  if (n.includes("mochila")) {
    return {
      id: "pack_expand",
      name: "Mochila Modular Ártica",
      shortLabel: "MOCHILA+",
      category: "gear",
      icon: "backpack",
      weightKg: 1.2,
      maxStack: 1,
      desc: "Amplia a capacidade máxima de carga tática para 65 KG.",
    };
  }
  if (n.includes("galão") || n.includes("galao")) {
    return {
      id: "fuel_can",
      name: "Combustível Querosene",
      shortLabel: "COMBUST.",
      category: "resource",
      icon: "fuel",
      weightKg: 3.5,
      maxStack: 4,
      warmthRestore: 0.35,
      desc: "Combustível útil para fogareiro e sinalização térmica.",
    };
  }
  if (n.includes("bote")) {
    return {
      id: "thermal_tarp",
      name: "Lona de Bote Salva-Vidas",
      shortLabel: "ABRIGAR",
      category: "survival",
      icon: "flare",
      weightKg: 2.8,
      maxStack: 1,
      warmthRestore: 0.38,
      energyRestore: 18,
      desc: "Abrigo corta-vento laranja de alta visibilidade contra tempestades.",
    };
  }
  // Caixa de suprimentos / Rations padrão
  return {
    id: "rations_72h",
    name: "Ração Energética 72H",
    shortLabel: "RAÇÃO 72H",
    category: "survival",
    icon: "rations",
    weightKg: 1.5,
    maxStack: 6,
    energyRestore: 36,
    hpRestore: 8,
    warmthRestore: 0.14,
    desc: "Ração militar altamente calórica para recuperação muscular no frio.",
  };
}

export class SurvivalInventory {
  hp = 54;
  hydration = 64;
  energy = 42;
  injuries: InjuryZone[] = [];
  slots: (InventoryItem | null)[] = Array(BACKPACK_SLOT_COUNT).fill(null);
  gearSlots: (InventoryItem | null)[] = Array(GEAR_SLOT_COUNT).fill(null);
  quickbar: (number | null)[] = Array(QUICKBAR_COUNT).fill(null);
  selectedSlot: number | null = null;
  collectedCount = 0;
  logs: TacticalLogEntry[] = [];

  constructor() {
    this.resetPostCrash(false);
  }

  /** Inicia inventário 100% vazio (slots profissionais) com ferimentos realistas da queda. */
  resetPostCrash(postCutscene = true) {
    this.slots.fill(null);
    this.gearSlots.fill(null);
    this.quickbar.fill(null);
    this.selectedSlot = null;
    this.collectedCount = 0;

    if (postCutscene) {
      this.hp = 54;
      this.hydration = 64;
      this.energy = 42;
      this.injuries = [
        {
          id: "rightArm",
          title: "BRAÇO DIREITO",
          condition: "Fratura leve · Ferimento profundo",
          detail: "Impacto contra o painel da cabine na queda.",
          severity: 0.84,
        },
        {
          id: "abdomen",
          title: "ABDÔMEN",
          condition: "Ferimento grave · Contusão ativa",
          detail: "Cinto comprimiu costelas no impacto frontal.",
          severity: 0.78,
        },
        {
          id: "rightLeg",
          title: "PERNA DIREITA",
          condition: "Entorse · Escoriação muscular",
          detail: "Sobrecarga ao sair da fuselagem partida.",
          severity: 0.62,
        },
      ];
      this.logs = [
        { time: nowStamp(), text: "Você sobreviveu à queda do Twin Otter.", kind: "info" },
        { time: nowStamp(), text: "Você está com frio extremo (-20°C+).", kind: "warn" },
        { time: nowStamp(), text: "Traumas no braço direito, abdômen e perna.", kind: "danger" },
      ];
    } else {
      this.hp = 100;
      this.hydration = 100;
      this.energy = 100;
      this.injuries = [
        { id: "rightArm", title: "BRAÇO DIREITO", condition: "Estável", detail: "Sem fraturas", severity: 0 },
        { id: "abdomen", title: "ABDÔMEN", condition: "Estável", detail: "Sem hematomas", severity: 0 },
        { id: "rightLeg", title: "PERNA DIREITA", condition: "Estável", detail: "Sem lesão", severity: 0 },
      ];
      this.logs = [{ time: nowStamp(), text: "Sinais vitais estáveis.", kind: "ok" }];
    }
  }

  addLog(text: string, kind: TacticalLogEntry["kind"] = "info") {
    this.logs.push({ time: nowStamp(), text, kind });
    if (this.logs.length > 14) this.logs.shift();
  }

  getStabilization(): number {
    if (!this.injuries.length) return 100;
    const avg = this.injuries.reduce((s, z) => s + z.severity, 0) / this.injuries.length;
    return Math.round(clamp(1 - avg, 0, 1) * 100);
  }

  getInjuredFactor(): number {
    if (!this.injuries.length) return 0;
    const maxS = Math.max(...this.injuries.map((z) => z.severity));
    const avgS = this.injuries.reduce((s, z) => s + z.severity, 0) / this.injuries.length;
    return clamp(maxS * 0.55 + avgS * 0.45, 0, 1);
  }

  getMaxWeightKg(): number {
    const hasPack =
      this.gearSlots.some((g) => g?.id === "pack_expand") ||
      this.slots.some((s) => s?.id === "pack_expand");
    return hasPack ? 65 : 50;
  }

  getTotalWeightKg(): number {
    let w = 0;
    for (const s of this.slots) if (s) w += s.weightKg * s.qty;
    for (const g of this.gearSlots) if (g) w += g.weightKg * g.qty;
    return Math.round(w * 10) / 10;
  }

  hasRope(): boolean {
    return this.slots.some((s) => s?.id === "climb_rope") || this.gearSlots.some((g) => g?.id === "climb_rope");
  }

  hasRadio(): boolean {
    return this.slots.some((s) => s?.id === "hf_radio") || this.gearSlots.some((g) => g?.id === "hf_radio");
  }

  /** Coleta suprimento caído nos destroços; equipa mochila/rádio em gear slots ou guarda na grade tática. */
  collectCrashSupply(rawName: string): InventoryItem | null {
    const tpl = mapCrashSupplyTemplate(rawName);
    if (this.getTotalWeightKg() + tpl.weightKg > this.getMaxWeightKg() + 8) {
      this.addLog("Capacidade máxima de carga atingida.", "warn");
      return null;
    }

    // Itens de equipamento único vão preferencialmente para os slots táticos de equipamento se livres
    if (tpl.category === "gear" && (tpl.id === "pack_expand" || tpl.id === "hf_radio")) {
      const emptyGear = this.gearSlots.findIndex((g) => g === null);
      if (emptyGear >= 0 && !this.gearSlots.some((g) => g?.id === tpl.id)) {
        const gearItem: InventoryItem = { ...tpl, qty: 1 };
        this.gearSlots[emptyGear] = gearItem;
        this.collectedCount++;
        this.addLog(`Equipado: ${gearItem.name}`, "ok");
        return gearItem;
      }
    }

    // Empilha se já existir
    for (let i = 0; i < this.slots.length; i++) {
      const cur = this.slots[i];
      if (cur && cur.id === tpl.id && cur.qty < cur.maxStack) {
        cur.qty++;
        this.collectedCount++;
        this.addLog(`Coletado: ${cur.name} (x${cur.qty})`, "ok");
        return cur;
      }
    }

    const emptyIdx = this.slots.findIndex((s) => s === null);
    if (emptyIdx < 0) {
      this.addLog("Inventário cheio — libere um slot antes de coletar.", "warn");
      return null;
    }

    const item: InventoryItem = { ...tpl, qty: 1 };
    this.slots[emptyIdx] = item;
    this.selectedSlot = emptyIdx;
    this.collectedCount++;

    // Vincula consumíveis ao primeiro slot livre do atalho 1..6
    if (tpl.category === "medical" || tpl.category === "survival" || tpl.icon === "fuel") {
      const qbEmpty = this.quickbar.findIndex((q) => q === null);
      if (qbEmpty >= 0) this.quickbar[qbEmpty] = emptyIdx;
    }

    this.addLog(`Coletado: ${item.name}`, "ok");
    return item;
  }

  /** Usa o item do slot (cura ferimentos do Raio-X, restaura energia/hidratação/calor). */
  useSlot(slotIndex: number, onWarm?: (amt: number) => void): string | null {
    const item = this.slots[slotIndex];
    if (!item) return null;

    if (!item.healAmt && !item.hpRestore && !item.hydrationRestore && !item.energyRestore && !item.warmthRestore) {
      this.addLog(`${item.name}: equipamento passivo ativo.`, "info");
      return `${item.name} ativo no inventário.`;
    }

    if (item.healAmt) {
      const targets =
        item.healZone === "all"
          ? this.injuries
          : this.injuries.filter((z) => z.id === item.healZone || z.severity > 0).sort((a, b) => b.severity - a.severity).slice(0, 2);
      for (const z of targets) {
        z.severity = clamp(z.severity - item.healAmt * (item.healZone === "all" || z.id === item.healZone ? 1 : 0.6), 0, 1);
        if (z.severity <= 0.08) {
          z.severity = 0;
          z.condition = "Estabilizado · Curado";
        } else if (z.severity < 0.45) {
          z.condition = "Em recuperação · Atadura aplicada";
        }
      }
    }
    if (item.hpRestore) this.hp = clamp(this.hp + item.hpRestore, 0, 100);
    if (item.hydrationRestore) this.hydration = clamp(this.hydration + item.hydrationRestore, 0, 100);
    if (item.energyRestore) this.energy = clamp(this.energy + item.energyRestore, 0, 100);
    if (item.warmthRestore) onWarm?.(item.warmthRestore);

    const usedName = item.name;
    item.qty--;
    if (item.qty <= 0) {
      this.slots[slotIndex] = null;
      this.quickbar = this.quickbar.map((q) => (q === slotIndex ? null : q));
      if (this.selectedSlot === slotIndex) this.selectedSlot = null;
    }

    const stab = this.getStabilization();
    this.addLog(`Usou ${usedName} · Estabilização ${stab}%`, "ok");
    return `Usou ${usedName} · Estabilização ${stab}%`;
  }

  useQuickbar(quickIdx: number, onWarm?: (amt: number) => void): string | null {
    const slotIdx = this.quickbar[quickIdx];
    if (slotIdx === null || slotIdx === undefined) return null;
    return this.useSlot(slotIdx, onWarm);
  }

  dropSlot(slotIndex: number): string | null {
    const item = this.slots[slotIndex];
    if (!item) return null;
    const name = item.name;
    item.qty--;
    if (item.qty <= 0) {
      this.slots[slotIndex] = null;
      this.quickbar = this.quickbar.map((q) => (q === slotIndex ? null : q));
      if (this.selectedSlot === slotIndex) this.selectedSlot = null;
    }
    this.addLog(`Descartou: ${name}`, "info");
    return `Descartou ${name}`;
  }

  /** Desgaste gradual sutil de sede/energia em tempestade/corrida/escalada. */
  stepVitals(dt: number, storm: number, runOrClimb: boolean, hypothermia: number) {
    this.hydration = clamp(this.hydration - dt * (runOrClimb ? 0.14 : 0.045), 0, 100);
    if (runOrClimb) {
      this.energy = clamp(this.energy - dt * 0.55, 0, 100);
    } else {
      this.energy = clamp(this.energy + dt * (this.hydration > 20 ? 0.35 : 0.08), 0, 100);
    }
    const inj = this.getInjuredFactor();
    if (inj > 0.65 && Math.random() < dt * 0.06) {
      this.hp = clamp(this.hp - 0.15, 22, 100);
    }
    if (hypothermia > 0.72) {
      this.hp = clamp(this.hp - dt * 0.65 * (storm * 0.5 + 0.5), 5, 100);
    }
  }

  snapshot(): InventorySnapshot {
    const bleeding = this.injuries.some((z) => z.severity >= 0.65);
    const fatigue = this.energy < 38 || this.hydration < 30;
    return {
      hp: Math.round(this.hp),
      hydration: Math.round(this.hydration),
      energy: Math.round(this.energy),
      stabilization: this.getStabilization(),
      bleeding,
      fatigue,
      injuredFactor: this.getInjuredFactor(),
      injuries: this.injuries.map((z) => ({ ...z })),
      slots: this.slots.map((s) => (s ? { ...s } : null)),
      gearSlots: this.gearSlots.map((g) => (g ? { ...g } : null)),
      quickbar: [...this.quickbar],
      selectedSlot: this.selectedSlot,
      weightKg: this.getTotalWeightKg(),
      maxWeightKg: this.getMaxWeightKg(),
      collectedCount: this.collectedCount,
      hasRope: this.hasRope(),
      hasRadio: this.hasRadio(),
      logs: this.logs.map((l) => ({ ...l })),
    };
  }
}
