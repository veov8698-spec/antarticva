import { useEffect, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import type { HudState, Settings } from "../game/core/config";
import type { BodyZoneId, InventoryItem } from "../game/player/inventory";
import { TELEPORTS } from "../game/world/geography";

export type TacticalTab = "map" | "inventory" | "missions" | "settings" | "exit";

interface TacticalMenuProps {
  open: boolean;
  hud: HudState;
  settings: Settings;
  onClose: () => void;
  onSelectSlot: (idx: number | null) => void;
  onUseSlot: (idx: number) => void;
  onDropSlot: (idx: number) => void;
  onAssignQuick: (slotIdx: number, quickIdx: number) => void;
  onOpenSettingsPanel: () => void;
  onOpenEnvPanel: () => void;
  onToggleCamera: () => void;
  onTeleport: (id: string) => void;
}

const NAV_TABS: { id: TacticalTab; label: string }[] = [
  { id: "map", label: "MAPA" },
  { id: "inventory", label: "INVENTÁRIO" },
  { id: "missions", label: "MISSÕES" },
  { id: "settings", label: "CONFIGURAÇÕES" },
];

function ItemSvg({ icon, className = "h-6 w-6" }: { icon: InventoryItem["icon"]; className?: string }) {
  switch (icon) {
    case "medkit":
      return (
        <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.6">
          <rect x="3" y="6" width="18" height="14" rx="2" className="fill-red-950/60 stroke-red-300" />
          <path d="M8 6V4.5A1.5 1.5 0 0 1 9.5 3h5A1.5 1.5 0 0 1 16 4.5V6" className="stroke-red-300" />
          <path d="M12 10v6M9 13h6" className="stroke-red-400" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      );
    case "bandage":
      return (
        <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.6">
          <rect x="5" y="7" width="14" height="10" rx="4" transform="rotate(-25 12 12)" className="fill-slate-800/70 stroke-amber-200" />
          <circle cx="11" cy="12" r="0.8" fill="currentColor" />
          <circle cx="13.5" cy="10.8" r="0.8" fill="currentColor" />
        </svg>
      );
    case "water":
      return (
        <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.6">
          <path d="M9 3h6v3l2 3v10a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V9l2-3V3Z" className="fill-sky-950/60 stroke-sky-300" />
          <path d="M9 14c1.5-1 4.5 1 6 0" className="stroke-sky-200" />
        </svg>
      );
    case "rations":
      return (
        <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.6">
          <rect x="5" y="4" width="14" height="16" rx="1.5" className="fill-lime-950/60 stroke-lime-300" />
          <path d="M8 9h8M8 13h6M8 17h4" className="stroke-lime-200" strokeLinecap="round" />
        </svg>
      );
    case "flare":
      return (
        <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.6">
          <rect x="9" y="7" width="6" height="14" rx="1" className="fill-orange-950/60 stroke-orange-300" />
          <path d="M12 2l1.2 2.5L15.5 3l-1.3 2.5L12 7l-2.2-1.5L8.5 3l2.3 1.5L12 2Z" className="fill-amber-300 stroke-amber-200" />
        </svg>
      );
    case "radio":
      return (
        <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.6">
          <path d="M7 3v5" className="stroke-amber-300" strokeLinecap="round" />
          <rect x="5" y="8" width="14" height="13" rx="2" className="fill-slate-900/80 stroke-emerald-300" />
          <rect x="8" y="11" width="8" height="3.5" className="fill-emerald-950 stroke-emerald-400" />
          <circle cx="9" cy="17.5" r="1" fill="currentColor" />
          <circle cx="15" cy="17.5" r="1" fill="currentColor" />
        </svg>
      );
    case "rope":
      return (
        <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.7">
          <ellipse cx="12" cy="12" rx="7" ry="5" className="stroke-amber-300" />
          <ellipse cx="12" cy="12" rx="4.5" ry="2.8" className="stroke-amber-200/70" />
          <path d="M17 14l2 5" className="stroke-amber-300" strokeLinecap="round" />
        </svg>
      );
    case "tools":
      return (
        <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.6">
          <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.7-3.7a6 6 0 0 1-7.9 7.9l-6.9 6.9a2.1 2.1 0 0 1-3-3l6.9-6.9a6 6 0 0 1 7.9-7.9l-3.7 3.6Z" className="stroke-slate-200" />
        </svg>
      );
    case "backpack":
      return (
        <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.6">
          <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" className="stroke-slate-300" />
          <rect x="5" y="6" width="14" height="15" rx="3" className="fill-slate-800/80 stroke-slate-300" />
          <rect x="8" y="13" width="8" height="5" rx="1" className="stroke-slate-400" />
        </svg>
      );
    default:
      return (
        <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.6">
          <path d="M6 6h9l3 3v11a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1Z" className="fill-amber-950/60 stroke-amber-400" />
          <path d="M8 11l8 6M16 11l-8 6" className="stroke-amber-300/60" />
        </svg>
      );
  }
}

function zoneColor(sev: number): string {
  if (sev >= 0.6) return "#ef4444";
  if (sev >= 0.22) return "#f59e0b";
  return "#34d399";
}

function SkeletonXray({
  injuries,
  stabilization,
  hypothermia,
}: {
  injuries: HudState["inventory"]["injuries"];
  stabilization: number;
  hypothermia: number;
}) {
  const byId: Record<BodyZoneId, HudState["inventory"]["injuries"][number] | undefined> = {
    rightArm: injuries.find((z) => z.id === "rightArm"),
    abdomen: injuries.find((z) => z.id === "abdomen"),
    rightLeg: injuries.find((z) => z.id === "rightLeg"),
  };
  const armS = byId.rightArm?.severity ?? 0;
  const abdS = byId.abdomen?.severity ?? 0;
  const legS = byId.rightLeg?.severity ?? 0;

  const accessibleSummary = [
    `Braço direito: ${byId.rightArm?.condition ?? "sem lesão ativa"}`,
    `Abdômen: ${byId.abdomen?.condition ?? "estável"}`,
    `Perna direita: ${byId.rightLeg?.condition ?? "sem lesão ativa"}`,
    `Estabilização ${stabilization}%`,
  ].join(". ");

  return (
    <div role="region" aria-label={`Raio-X. ${accessibleSummary}`} className="flex h-full flex-col justify-between rounded-md border border-white/12 bg-gradient-to-b from-[#0b1118]/85 via-[#090d14]/88 to-[#070a0f]/92 p-3.5 shadow-[0_20px_60px_rgba(0,0,0,0.75)] backdrop-blur-md">
      <div className="flex items-center justify-between border-b border-white/10 pb-2">
        <span className="text-[12px] font-semibold uppercase tracking-[0.22em] text-slate-100">RAIO-X</span>
        <span className="font-mono text-[9.5px] uppercase tracking-[0.16em] text-slate-400">SCAN BIOMÉTRICO</span>
      </div>

      {/* Área anatômica X-Ray + Callouts */}
      <div className="relative my-1.5 flex flex-1 items-center justify-center">
        <svg aria-hidden="true" focusable="false" viewBox="0 0 260 320" className="ant-xray-svg select-none">
          <defs>
            <radialGradient id="xrayArmGlow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor={zoneColor(armS)} stopOpacity={0.18 + armS * 0.55} />
              <stop offset="100%" stopColor={zoneColor(armS)} stopOpacity="0" />
            </radialGradient>
            <radialGradient id="xrayAbdGlow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor={zoneColor(abdS)} stopOpacity={0.18 + abdS * 0.62} />
              <stop offset="100%" stopColor={zoneColor(abdS)} stopOpacity="0" />
            </radialGradient>
            <radialGradient id="xrayLegGlow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor={zoneColor(legS)} stopOpacity={0.16 + legS * 0.52} />
              <stop offset="100%" stopColor={zoneColor(legS)} stopOpacity="0" />
            </radialGradient>
            <radialGradient id="xrayColdGlow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#38bdf8" stopOpacity={hypothermia * 0.25} />
              <stop offset="100%" stopColor="#38bdf8" stopOpacity="0" />
            </radialGradient>
          </defs>

          {/* Grid sutil estilo scanner médico */}
          <g stroke="rgba(148,163,184,0.06)" strokeWidth="0.6">
            {[40, 80, 120, 160, 200, 240, 280].map((y) => (
              <line key={y} x1="8" y1={y} x2="252" y2={y} />
            ))}
            {[40, 80, 120, 160, 200].map((x) => (
              <line key={x} x1={x} y1="8" x2={x} y2="312" />
            ))}
          </g>

          {/* Contorno muscular / corpo humano translúcido à esquerda do painel */}
          <g transform="translate(-32, 0)">
            {/* Silhueta */}
            <path
              d="M110 18 C122 18 128 28 127 42 C126 52 120 57 118 62 L138 69 C146 72 151 82 153 96 L158 148 C159 156 151 159 147 152 L141 102 L137 150 L141 174 L138 242 L134 298 C133 305 123 305 122 297 L120 228 L112 184 L108 184 L100 228 L98 297 C97 305 87 305 86 298 L82 242 L79 174 L83 150 L79 102 L73 152 C69 159 61 156 62 148 L67 96 C69 82 74 72 82 69 L102 62 C100 57 94 52 93 42 C92 28 98 18 110 18 Z"
              fill="rgba(148,163,184,0.09)"
              stroke="rgba(226,232,240,0.22)"
              strokeWidth="1"
            />
            {hypothermia > 0.08 && <circle cx="110" cy="130" r="65" fill="url(#xrayColdGlow)" />}

            {/* Crânio, coluna, costelas, bacia e ossos em transparência Raio-X */}
            <g stroke="rgba(226,232,240,0.48)" strokeWidth="1.2" fill="none" strokeLinecap="round">
              <ellipse cx="110" cy="36" rx="11" ry="14" fill="rgba(226,232,240,0.12)" />
              <path d="M103 44 h14 M110 50 v108" strokeWidth="2.4" stroke="rgba(241,245,249,0.55)" />
              {/* Clavículas & Costelas */}
              <path d="M84 72 Q110 66 136 72" strokeWidth="2" />
              {[78, 86, 94, 102, 110, 118].map((ry, idx) => (
                <path key={ry} d={`M${88 + idx * 0.8} ${ry} Q110 ${ry + 5} ${132 - idx * 0.8} ${ry}`} strokeWidth="1.35" opacity="0.8" />
              ))}
              {/* Pelve */}
              <path d="M88 152 C88 168 100 174 110 170 C120 174 132 168 132 152 Z" fill="rgba(226,232,240,0.11)" />
              {/* Braços (anatômico: esquerdo do observador = Braço Direito do corpo) */}
              <path d="M83 74 L74 115 L67 150" strokeWidth="2.6" />
              <path d="M137 74 L146 115 L153 150" strokeWidth="2.6" />
              {/* Pernas */}
              <path d="M97 166 L93 226 L91 294" strokeWidth="3" />
              <path d="M123 166 L127 226 L129 294" strokeWidth="3" />
            </g>

            {/* Zonas iluminadas de trauma no Raio-X */}
            {/* Braço direito do personagem (na frente/anatomia = lado esquerdo da vista frontal ou direito espelhado; marcamos Braço no X=145 e Abdômen X=110 e Perna X=126!) */}
            <circle cx="145" cy="112" r="28" fill="url(#xrayArmGlow)" className={armS > 0.3 ? "animate-pulse" : ""} />
            <circle cx="110" cy="134" r="30" fill="url(#xrayAbdGlow)" className={abdS > 0.3 ? "animate-pulse" : ""} />
            <circle cx="126" cy="222" r="28" fill="url(#xrayLegGlow)" className={legS > 0.3 ? "animate-pulse" : ""} />
          </g>

          {/* Linhas de chamada + rótulos clínicos à direita do esqueleto */}
          {/* 1. BRAÇO DIREITO */}
          <g>
            <circle cx="113" cy="112" r="3.2" fill={zoneColor(armS)} />
            <polyline points="113,112 138,94 150,94" fill="none" stroke="rgba(226,232,240,0.45)" strokeWidth="0.9" />
            <text x="155" y="92" fill="#f1f5f9" fontSize="9.5" fontWeight="600" letterSpacing="1.2">BRAÇO DIREITO</text>
            <text x="155" y="104" fill={zoneColor(armS)} fontSize="8.3">{armS > 0.45 ? "Fratura · Ferimento prof." : armS > 0.1 ? "Tala aplicada" : "Estabilizado"}</text>
          </g>
          {/* 2. ABDÔMEN */}
          <g>
            <circle cx="78" cy="134" r="3.2" fill={zoneColor(abdS)} />
            <polyline points="78,134 134,154 150,154" fill="none" stroke="rgba(226,232,240,0.45)" strokeWidth="0.9" />
            <text x="155" y="152" fill="#f1f5f9" fontSize="9.5" fontWeight="600" letterSpacing="1.2">ABDÔMEN</text>
            <text x="155" y="164" fill={zoneColor(abdS)} fontSize="8.3">{abdS > 0.45 ? "Ferimento grave · Dor" : abdS > 0.1 ? "Contusão controlada" : "Estável"}</text>
          </g>
          {/* 3. PERNA DIREITA */}
          <g>
            <circle cx="94" cy="222" r="3.2" fill={zoneColor(legS)} />
            <polyline points="94,222 136,222 150,222" fill="none" stroke="rgba(226,232,240,0.45)" strokeWidth="0.9" />
            <text x="155" y="220" fill="#f1f5f9" fontSize="9.5" fontWeight="600" letterSpacing="1.2">PERNA DIREITA</text>
            <text x="155" y="232" fill={zoneColor(legS)} fontSize="8.3">{legS > 0.45 ? "Entorse · Sangramento" : legS > 0.1 ? "Recuperando" : "Sem lesão ativa"}</text>
          </g>
        </svg>
      </div>

      {/* Barra Estabilização */}
      <div className="border-t border-white/10 pt-2.5">
        <div className="mb-1 flex items-center justify-between text-[10.5px] tracking-[0.16em]">
          <span className="uppercase text-slate-300">ESTABILIZAÇÃO</span>
          <span className="font-mono font-semibold text-white">{stabilization}%</span>
        </div>
        <div role="meter" aria-label="Estabilização dos ferimentos" aria-valuemin={0} aria-valuemax={100} aria-valuenow={stabilization} className="h-1.5 w-full overflow-hidden rounded-sm bg-white/10">
          <div
            className="h-full transition-all duration-500"
            style={{
              width: `${stabilization}%`,
              background: stabilization >= 75 ? "linear-gradient(90deg, #10b981, #34d399)" : "linear-gradient(90deg, #b91c1c, #ef4444)",
            }}
          />
        </div>
      </div>
    </div>
  );
}

export function TacticalMenu({
  open,
  hud,
  settings,
  onClose,
  onSelectSlot,
  onUseSlot,
  onDropSlot,
  onAssignQuick,
  onOpenSettingsPanel,
  onOpenEnvPanel,
  onToggleCamera,
  onTeleport,
}: TacticalMenuProps) {
  const [tab, setTab] = useState<TacticalTab>("inventory");

  useEffect(() => {
    if (!open) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setTab("inventory");
    const frame = requestAnimationFrame(() => document.getElementById("tactical-tab-inventory")?.focus());
    return () => {
      cancelAnimationFrame(frame);
      previousFocus?.focus();
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (ev: KeyboardEvent) => {
      if ((ev.target as HTMLElement)?.tagName === "INPUT") return;
      const sel = hud.inventory.selectedSlot;
      if (ev.code === "KeyT" && sel !== null) {
        ev.preventDefault();
        onUseSlot(sel);
      } else if (ev.code === "KeyR" && sel !== null) {
        ev.preventDefault();
        onDropSlot(sel);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, hud.inventory.selectedSlot, onUseSlot, onDropSlot]);

  if (!open) return null;

  const inv = hud.inventory;
  const selectedItem = inv.selectedSlot !== null ? inv.slots[inv.selectedSlot] : null;
  const isCritical = inv.stabilization < 55 || inv.hp < 50;
  const ecgStroke = inv.stabilization >= 75 ? "#34d399" : "#ef4444";

  const gearHints = ["MOCHILA", "RÁDIO ELT", "CORDA SAR", "UTILIDADE"];
  const statusLabel = isCritical ? "CRÍTICO" : inv.stabilization < 90 ? "RECUPERAÇÃO" : "ESTÁVEL";

  const focusTab = (id: TacticalTab) => {
    requestAnimationFrame(() => document.getElementById(`tactical-tab-${id}`)?.focus());
  };

  const focusInventorySlot = (index: number) => {
    requestAnimationFrame(() => document.getElementById(`inventory-slot-${index}`)?.focus());
  };

  const handleSlotKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
    let next = index;
    if (event.key === "ArrowRight") next = Math.min(inv.slots.length - 1, index + 1);
    else if (event.key === "ArrowLeft") next = Math.max(0, index - 1);
    else if (event.key === "ArrowDown") next = Math.min(inv.slots.length - 1, index + 4);
    else if (event.key === "ArrowUp" && index < 4) {
      event.preventDefault();
      event.stopPropagation();
      focusTab("inventory");
      return;
    } else if (event.key === "ArrowUp") next = Math.max(0, index - 4);
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = inv.slots.length - 1;
    else return;
    event.preventDefault();
    event.stopPropagation();
    focusInventorySlot(next);
  };

  const handleQuickKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(event.key)) return;
    const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>(".ant-quickbar-button:not(:disabled)"));
    const current = buttons.indexOf(event.currentTarget);
    let next = current;
    if (event.key === "ArrowRight") next = (current + 1) % buttons.length;
    else if (event.key === "ArrowLeft") next = (current - 1 + buttons.length) % buttons.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = buttons.length - 1;
    event.preventDefault();
    event.stopPropagation();
    buttons[next]?.focus();
  };

  const handleTabKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, id: TacticalTab) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      event.stopPropagation();
      if (id === "inventory") focusInventorySlot(inv.selectedSlot ?? 0);
      else if (id === "settings") requestAnimationFrame(() => document.querySelector<HTMLButtonElement>("#tactical-tabpanel button")?.focus());
      else document.getElementById("tactical-tabpanel")?.focus();
      return;
    }
    const current = NAV_TABS.findIndex((item) => item.id === id);
    let next = current;
    if (event.key === "ArrowRight") next = (current + 1) % NAV_TABS.length;
    else if (event.key === "ArrowLeft") next = (current - 1 + NAV_TABS.length) % NAV_TABS.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = NAV_TABS.length - 1;
    else return;
    event.preventDefault();
    event.stopPropagation();
    const nextTab = NAV_TABS[next].id;
    setTab(nextTab);
    focusTab(nextTab);
  };

  return (
    <div
      id="tactical-menu"
      role="dialog"
      aria-modal="true"
      aria-label="Menu tático"
      className="fixed inset-0 z-40 select-none overflow-hidden text-slate-100"
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
    >
      {/* Vinheta cinematográfica transparente que deixa o personagem 3D vivo bem visível na esquerda/centro */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "linear-gradient(90deg, rgba(5,8,13,0.78) 0%, rgba(5,8,13,0.22) 23%, rgba(5,8,13,0.02) 44%, rgba(6,10,16,0.58) 57%, rgba(4,7,11,0.88) 100%)",
        }}
      />
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background: "linear-gradient(180deg, rgba(4,7,12,0.72) 0%, rgba(4,7,12,0.0) 14%, rgba(4,7,12,0.0) 80%, rgba(4,7,12,0.82) 100%)",
        }}
      />

      {/* Navegação Superior Tática: setas/Home/End entre abas; Tab e Esc continuam fechando. */}
      <header className="ant-tactical-header">
        <p id="tactical-nav-help" className="sr-only">Use as setas esquerda e direita para trocar de aba e a seta para baixo para entrar no conteúdo. Tab ou Escape fecha o menu.</p>
        <nav className="ant-tactical-nav" role="tablist" aria-label="Seções do menu tático" aria-describedby="tactical-nav-help">
          {NAV_TABS.map((t) => {
            const active = tab === t.id;
            return (
              <button
                id={`tactical-tab-${t.id}`}
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                aria-controls="tactical-tabpanel"
                tabIndex={active ? 0 : -1}
                onClick={() => setTab(t.id)}
                onKeyDown={(event) => handleTabKeyDown(event, t.id)}
                className="ant-tactical-tab"
              >
                {t.label}
              </button>
            );
          })}
        </nav>
        <button
          type="button"
          onClick={onClose}
          className="ant-tactical-close"
          aria-label="Fechar menu tático (Tab ou Esc)"
          aria-keyshortcuts="Tab Escape"
          title="Fechar e retornar ao jogo (Tab ou Esc)"
        >
          <span className="ant-close-label">Fechar</span>
          <kbd className="ant-kbd ant-close-hint">Tab</kbd>
          <span aria-hidden="true" className="text-xl leading-none">×</span>
        </button>
      </header>

      <main id="tactical-tabpanel" role="tabpanel" tabIndex={-1} aria-labelledby={`tactical-tab-${tab}`} className="ant-tactical-content outline-none">
      {/* ABA PRINCIPAL: INVENTÁRIO + PERSONAGEM EM TEMPO REAL + RAIO-X + SLOTS TÁTICOS */}
      {tab === "inventory" && (
        <div className="ant-inventory-layout">
          {/* COLUNA ESQUERDA: STATUS DO JOGADOR + ECG + DIAGNÓSTICO + LOG */}
          <aside aria-label="Status e diagnóstico do jogador" className="ant-inventory-left ant-scroll">
            <div className="rounded-md border border-white/12 bg-slate-950/68 p-2.5 shadow-2xl backdrop-blur-md">
              <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-200">
                <span>STATUS DO JOGADOR</span>
                <span role="status" className={isCritical ? "rounded bg-red-950/70 px-1.5 py-0.5 text-[9px] text-red-200" : inv.stabilization < 90 ? "rounded bg-amber-950/60 px-1.5 py-0.5 text-[9px] text-amber-200" : "rounded bg-emerald-950/60 px-1.5 py-0.5 text-[9px] text-emerald-200"}>{statusLabel}</span>
              </div>

              {/* Silhueta mini + Lista de anomalias */}
              <div className="mt-2.5 flex gap-2.5">
                <div className="flex h-[94px] w-[54px] shrink-0 items-center justify-center rounded border border-white/10 bg-black/45 p-1">
                  <svg aria-hidden="true" focusable="false" viewBox="0 0 60 110" className="h-full w-full">
                    <path
                      d="M30 8 C35 8 38 13 38 18 C38 22 35 25 33 27 L44 31 L48 56 L42 58 L39 40 L37 64 L40 102 L34 102 L31 70 L29 70 L26 102 L20 102 L23 64 L21 40 L18 58 L12 56 L16 31 L27 27 C25 25 22 22 22 18 C22 13 25 8 30 8 Z"
                      fill="rgba(148,163,184,0.22)"
                      stroke="rgba(226,232,240,0.4)"
                      strokeWidth="1"
                    />
                    {inv.injuries[0]?.severity > 0.2 && <circle cx="42" cy="40" r="6" fill="rgba(239,68,68,0.65)" />}
                    {inv.injuries[1]?.severity > 0.2 && <circle cx="30" cy="49" r="7" fill="rgba(239,68,68,0.7)" />}
                    {inv.injuries[2]?.severity > 0.2 && <circle cx="35" cy="79" r="6" fill="rgba(245,158,11,0.65)" />}
                  </svg>
                </div>

                <div className="flex flex-1 flex-col justify-center gap-1.5 text-[10px] font-semibold tracking-[0.06em]">
                  {inv.bleeding && (
                    <div className="flex items-center gap-1.5 text-red-400">
                      <span className="inline-block h-2 w-2 rounded-full bg-red-500 animate-pulse" />
                      <span>SANGRAMENTO</span>
                    </div>
                  )}
                  {inv.injuries[0]?.severity > 0.25 && (
                    <div className="flex items-center gap-1.5 text-amber-300">
                      <span className="inline-block h-1.5 w-1.5 rotate-45 bg-amber-400" />
                      <span>FRATURA (BRAÇO DIR.)</span>
                    </div>
                  )}
                  {inv.injuries[1]?.severity > 0.25 && (
                    <div className="flex items-center gap-1.5 text-red-400">
                      <span>✚</span>
                      <span>FERIMENTO (ABDÔMEN)</span>
                    </div>
                  )}
                  {inv.fatigue && (
                    <div className="flex items-center gap-1.5 text-slate-300">
                      <span>zZ</span>
                      <span>FADIGA EXTREMA</span>
                    </div>
                  )}
                  {(hud.temperature < -8 || hud.hypothermia > 0.05) && (
                    <div className="flex items-center gap-1.5 text-sky-300">
                      <span>❄</span>
                      <span>HIPOTERMIA</span>
                    </div>
                  )}
                  {inv.stabilization >= 90 && !inv.bleeding && (
                    <div className="flex items-center gap-1.5 text-emerald-300">
                      <span>●</span>
                      <span>FERIMENTOS ESTÁVEIS</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Barras de Sinais Vitais */}
              <div className="mt-3 space-y-1.5 border-t border-white/10 pt-2.5 text-[11.5px]">
                <div role="meter" aria-label="Saúde" aria-valuemin={0} aria-valuemax={100} aria-valuenow={inv.hp} className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-slate-300"><span aria-hidden="true" className="text-red-400">♥</span> Saúde</span>
                  <span className="font-mono font-semibold tabular-nums text-white">{inv.hp} <span className="text-slate-500">/ 100</span></span>
                </div>
                <div role="meter" aria-label="Hidratação" aria-valuemin={0} aria-valuemax={100} aria-valuenow={inv.hydration} className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-slate-300"><span aria-hidden="true" className="text-sky-300">💧</span> Hidratação</span>
                  <span className="font-mono font-semibold tabular-nums text-white">{inv.hydration} <span className="text-slate-500">/ 100</span></span>
                </div>
                <div role="meter" aria-label="Energia" aria-valuemin={0} aria-valuemax={100} aria-valuenow={inv.energy} className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-slate-300"><span aria-hidden="true" className="text-amber-300">⚡</span> Energia</span>
                  <span className="font-mono font-semibold tabular-nums text-white">{inv.energy} <span className="text-slate-500">/ 100</span></span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-slate-300"><span className="text-cyan-200">🌡</span> Temp.</span>
                  <span className="font-mono font-semibold tabular-nums text-sky-100">{hud.temperature.toFixed(1)} °C</span>
                </div>
              </div>

              {/* Onda ECG em tempo real */}
              <div className="mt-2.5 h-8 overflow-hidden rounded border border-white/8 bg-black/50 px-1">
                <svg aria-hidden="true" focusable="false" viewBox="0 0 240 34" className="h-full w-full">
                  <path
                    d="M0,18 L28,18 L34,15 L40,18 L54,18 L58,6 L63,29 L68,12 L74,18 L108,18 L114,15 L120,18 L134,18 L138,5 L143,30 L148,11 L154,18 L188,18 L194,15 L200,18 L214,18 L218,7 L223,28 L228,13 L234,18 L240,18"
                    fill="none"
                    stroke={ecgStroke}
                    strokeWidth="1.45"
                    strokeDasharray="160 80"
                    className="ant-ecg-path"
                    opacity="0.9"
                  />
                </svg>
              </div>
            </div>

            {/* Caixa Diagnóstico */}
            <div className="rounded-md border border-white/12 bg-slate-950/68 p-3 backdrop-blur-md">
              <div className="text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-300">DIAGNÓSTICO</div>
              <p className="mt-1.5 text-[11px] leading-relaxed text-slate-300">
                {isCritical
                  ? "Você sofreu traumas graves na queda do avião. Colete kits médicos e suprimentos nos destroços com [G] e use-os para se estabilizar."
                  : inv.stabilization < 90
                  ? "Ferimentos parcialmente tratados. Mantenha o aquecimento corporal e procure suprimentos médicos extras."
                  : "Sinais vitais estabilizados. Você recuperou a mobilidade plena para explorar montanhas e escalar encostas."}
              </p>
            </div>

            {/* Log inferior esquerdo */}
            <div role="log" aria-label="Registro de sobrevivência" aria-live="polite" aria-relevant="additions text" className="rounded border border-white/10 bg-black/65 px-2.5 py-2 font-mono text-[10px] leading-4 text-slate-300 backdrop-blur-sm">
              {inv.logs.slice(-3).map((l, idx) => (
                <div
                  key={idx}
                  className={
                    l.kind === "danger"
                      ? "text-red-300"
                      : l.kind === "warn"
                      ? "text-amber-200"
                      : l.kind === "ok"
                      ? "text-emerald-300"
                      : "text-slate-300"
                  }
                >
                  {l.time} {l.text}
                </div>
              ))}
            </div>
          </aside>

          {/* CENTRO-INFERIOR: BARRA DE ACESSO RÁPIDO 1..6 + CONTROLES */}
          <div className="ant-quickbar-wrap">
            <div className="text-center text-[9px] font-semibold uppercase tracking-[0.2em] text-slate-300 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">Acesso rápido <span className="ml-1 font-normal normal-case tracking-normal text-slate-400">usar · atribuir</span></div>
            <div role="group" aria-label="Atalhos rápidos de itens" className="ant-quickbar ant-scroll">
              {inv.quickbar.map((slotIdx, qIdx) => {
                const it = slotIdx !== null ? inv.slots[slotIdx] : null;
                return (
                  <button
                    key={qIdx}
                    type="button"
                    onClick={() => {
                      if (slotIdx !== null) onUseSlot(slotIdx);
                      else if (inv.selectedSlot !== null) onAssignQuick(inv.selectedSlot, qIdx);
                    }}
                    onKeyDown={handleQuickKeyDown}
                    disabled={slotIdx === null && inv.selectedSlot === null}
                    aria-label={it ? `Atalho ${qIdx + 1}: usar ${it.name}, quantidade ${it.qty}` : inv.selectedSlot !== null ? `Atalho ${qIdx + 1}: atribuir item selecionado` : `Atalho ${qIdx + 1} vazio. Selecione um item para atribuir`}
                    title={it ? `Atalho ${qIdx + 1}: usar ${it.name}` : inv.selectedSlot !== null ? `Atalho ${qIdx + 1}: atribuir item selecionado` : `Atalho vazio ${qIdx + 1}`}
                    className="ant-quickbar-button relative flex items-center justify-center rounded border border-white/15 bg-black/60 transition-colors hover:border-sky-300/70 hover:bg-sky-950/35 disabled:opacity-35 disabled:hover:border-white/15 disabled:hover:bg-black/60"
                  >
                    <span className="absolute left-1 top-0.5 font-mono text-[9px] text-slate-500">{qIdx + 1}</span>
                    {it ? <ItemSvg icon={it.icon} className="h-6 w-6" /> : <span className="h-1.5 w-1.5 rounded-full bg-white/10" />}
                    {it && it.qty > 1 && <span className="absolute bottom-0.5 right-1 font-mono text-[9px] text-white/90">x{it.qty}</span>}
                  </button>
                );
              })}
            </div>
          </div>

          {/* DIREITA: RAIO-X + INVENTÁRIO TÁTICO (SLOTS VAZIOS PROFISSIONAIS) */}
          <div className="ant-inventory-right">
            {/* RAIO-X */}
            <div className="ant-xray">
              <SkeletonXray injuries={inv.injuries} stabilization={inv.stabilization} hypothermia={hud.hypothermia} />
            </div>

            {/* PAINEL INVENTÁRIO */}
            <section aria-label="Inventário e item selecionado" className="ant-inventory-panel ant-scroll border border-white/15 bg-slate-950/90 shadow-[0_20px_60px_rgba(0,0,0,0.8)] backdrop-blur-md">
              <div>
                {/* Cabeçalho Peso */}
                <div className="flex items-center justify-between border-b border-white/10 pb-1.5">
                  <span className="text-[12px] font-semibold uppercase tracking-[0.22em] text-slate-100">INVENTÁRIO</span>
                  <div role="meter" aria-label="Peso transportado" aria-valuemin={0} aria-valuemax={inv.maxWeightKg} aria-valuenow={Number(inv.weightKg.toFixed(1))} className="flex items-center gap-1.5 font-mono text-[11px] text-slate-200">
                    <span aria-hidden="true" className="text-slate-400">⚖</span>
                    <span>{inv.weightKg.toFixed(1)}</span>
                    <span className="text-slate-500">/ {inv.maxWeightKg} KG</span>
                  </div>
                </div>

                {/* Slots Táticos de Equipamento (Superior) */}
                <div className="mt-2">
                  <div className="mb-1 text-[9.5px] uppercase tracking-[0.18em] text-slate-400">EQUIPAMENTO TÁTICO</div>
                  <div role="list" aria-label="Equipamento tático" className="grid grid-cols-4 gap-1.5">
                    {inv.gearSlots.map((gear, gIdx) => (
                      <div
                        key={gIdx}
                        role="listitem"
                        aria-label={gear ? `${gearHints[gIdx]}: ${gear.name}` : `${gearHints[gIdx]}: vazio`}
                        title={gear ? `${gear.name}: ${gear.desc}` : `Slot tático vazio (${gearHints[gIdx]})`}
                        className={`relative flex h-11 flex-col items-center justify-center rounded-sm border transition ${
                          gear
                            ? "border-emerald-400/50 bg-emerald-950/35 text-emerald-100"
                            : "border-dashed border-white/15 bg-black/45 text-slate-500"
                        }`}
                      >
                        <span className="pointer-events-none absolute left-0.5 top-0.5 h-1.5 w-1.5 border-l border-t border-white/25" />
                        <span className="pointer-events-none absolute bottom-0.5 right-0.5 h-1.5 w-1.5 border-b border-r border-white/25" />
                        {gear ? (
                          <>
                            <ItemSvg icon={gear.icon} className="h-4 w-4" />
                            <span className="mt-0.5 text-[7.5px] font-medium tracking-wider">{gear.shortLabel}</span>
                          </>
                        ) : (
                          <span className="text-[7.5px] tracking-widest opacity-55">{gearHints[gIdx]}</span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Grade Principal 4x5 = 20 Slots Vazios Profissionais */}
                <div className="mt-2.5">
                  <div className="mb-1 flex items-center justify-between text-[9.5px] uppercase tracking-[0.18em] text-slate-400">
                    <span>CARGA MODULAR</span>
                    <span>{inv.slots.filter(Boolean).length} / {inv.slots.length}</span>
                  </div>
                  <p id="inventory-grid-help" className="sr-only">Use as setas para navegar entre os slots, Enter para selecionar e T para usar o item selecionado. Seta para cima na primeira linha retorna às abas.</p>
                  <div role="group" aria-label="Slots de carga modular" aria-describedby="inventory-grid-help" className="grid grid-cols-4 gap-1.5">
                    {inv.slots.map((item, idx) => {
                      const isSel = inv.selectedSlot === idx;
                      return (
                        <button
                          id={`inventory-slot-${idx}`}
                          key={idx}
                          type="button"
                          onClick={() => onSelectSlot(isSel ? null : idx)}
                          onKeyDown={(event) => handleSlotKeyDown(event, idx)}
                          onDoubleClick={() => item && onUseSlot(idx)}
                          aria-pressed={isSel}
                          aria-label={item ? `Slot ${idx + 1}: ${item.name}, quantidade ${item.qty}, ${(item.weightKg * item.qty).toFixed(1)} kg. Duplo clique ou T para usar` : `Slot ${idx + 1} vazio`}
                          title={item ? `${item.name} (${item.weightKg} kg) — duplo clique ou T para usar` : `Slot ${idx + 1} vazio`}
                          className={`ant-inventory-slot group relative flex flex-col items-center justify-center rounded border transition-colors ${
                            isSel
                              ? "border-sky-300 bg-sky-950/45 shadow-[0_0_12px_rgba(56,189,248,0.3)]"
                              : item
                              ? "border-white/25 bg-slate-900/75 hover:border-white/45"
                              : "border-white/10 bg-[#070a0f]/75 hover:border-white/25"
                          }`}
                        >
                          {/* Cantos táticos */}
                          <span className="pointer-events-none absolute left-0.5 top-0.5 h-1.5 w-1.5 border-l border-t border-white/20" />
                          <span className="pointer-events-none absolute bottom-0.5 right-0.5 h-1.5 w-1.5 border-b border-r border-white/20" />

                          {item ? (
                            <>
                              <ItemSvg icon={item.icon} className="h-4 w-4" />
                              <span className="mt-0.5 max-w-[92%] truncate text-[7.5px] font-medium tracking-wide text-slate-200">{item.shortLabel}</span>
                              {item.qty > 1 && (
                                <span className="absolute right-1 top-0.5 font-mono text-[8.5px] font-bold text-sky-200">×{item.qty}</span>
                              )}
                              <span className="absolute bottom-0.5 left-1 font-mono text-[7px] text-slate-400">{(item.weightKg * item.qty).toFixed(1)}</span>
                            </>
                          ) : (
                            <span className="font-mono text-[8px] text-slate-700 transition group-hover:text-slate-500">
                              {String(idx + 1).padStart(2, "0")}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Rodapé do Inventário: Detalhe do item selecionado + Ações T Usar / R Soltar / Tab Fechar */}
              <div className="mt-2.5 border-t border-white/10 pt-2">
                <div aria-live="polite" aria-atomic="true" className="min-h-[52px] rounded border border-white/10 bg-black/50 px-2.5 py-2 text-[10.5px] leading-relaxed">
                  {selectedItem ? (
                    <>
                      <div className="flex items-center justify-between font-semibold text-white">
                        <span>{selectedItem.name}</span>
                        <span className="font-mono text-[9.5px] text-slate-400">{selectedItem.weightKg.toFixed(1)} KG</span>
                      </div>
                      <div className="mt-0.5 text-[9.8px] text-slate-400">{selectedItem.desc}</div>
                    </>
                  ) : (
                    <div className="text-slate-400">
                      {inv.selectedSlot !== null ? "Este slot está vazio. Selecione um item com suprimento para ver as ações." : <>Selecione um item para ver detalhes. Colete suprimentos nos destroços com <span className="text-slate-200">[G]</span>.</>}
                    </div>
                  )}
                </div>

                <div className="mt-2 flex items-center justify-between gap-2 text-[10.5px]">
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      disabled={!selectedItem}
                      aria-keyshortcuts="R"
                      onClick={() => inv.selectedSlot !== null && onDropSlot(inv.selectedSlot)}
                      className="min-h-10 rounded border border-white/15 bg-black/55 px-2.5 py-1.5 text-slate-200 transition-colors hover:border-white/30 hover:bg-white/10 disabled:opacity-35"
                    >
                      <kbd className="mr-1 rounded bg-white/15 px-1 font-mono text-[9.5px]">R</kbd>Soltar
                    </button>
                    <button
                      type="button"
                      disabled={!selectedItem}
                      aria-keyshortcuts="T"
                      onClick={() => inv.selectedSlot !== null && onUseSlot(inv.selectedSlot)}
                      className="min-h-10 rounded border border-red-400/40 bg-red-950/55 px-2.5 py-1.5 text-red-100 transition-colors hover:border-red-300/60 hover:bg-red-900/60 disabled:opacity-35"
                    >
                      <kbd className="mr-1 rounded bg-white/15 px-1 font-mono text-[9.5px]">T</kbd>Usar
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={onClose}
                    aria-keyshortcuts="Tab Escape"
                    className="min-h-10 rounded border border-white/15 bg-black/55 px-2.5 py-1.5 text-slate-200 transition-colors hover:border-white/30 hover:bg-white/10"
                  >
                    <kbd className="mr-1 rounded bg-white/15 px-1 font-mono text-[9.5px]">Tab</kbd>Fechar
                  </button>
                </div>
              </div>
            </section>
          </div>
        </div>
      )}

      {/* ABA MAPA */}
      {tab === "map" && (
        <div className="ant-tab-view ant-scroll">
          <section aria-label="Radar tático" className="ant-tab-card p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2">
              <h2 className="text-[12px] font-semibold uppercase tracking-[0.22em]">RADAR TÁTICO ANTÁRTICO</h2>
              <span className="font-mono text-[10.5px] text-sky-300">{hud.region}</span>
            </div>
            <div className="ant-radar relative mt-4 overflow-hidden rounded border border-white/15 bg-[#06111c]">
              {/* Grade radial */}
              <svg role="img" aria-label={`Radar: ${hud.supplyPins.length} suprimentos próximos; destroços a ${hud.wreckDist} metros; posição ${hud.x.toFixed(0)} leste e ${hud.z.toFixed(0)} norte`} viewBox="0 0 300 220" className="h-full w-full">
                <circle cx="150" cy="110" r="35" fill="none" stroke="rgba(125,211,252,0.14)" />
                <circle cx="150" cy="110" r="70" fill="none" stroke="rgba(125,211,252,0.10)" />
                <circle cx="150" cy="110" r="105" fill="none" stroke="rgba(125,211,252,0.08)" />
                <line x1="150" y1="0" x2="150" y2="220" stroke="rgba(255,255,255,0.06)" />
                <line x1="0" y1="110" x2="300" y2="110" stroke="rgba(255,255,255,0.06)" />
                {/* Destroços */}
                {(() => {
                  const dx = clampVal((hud.wreckPos.x - hud.x) * 2.5, -135, 135);
                  const dz = clampVal((hud.wreckPos.z - hud.z) * 2.5, -95, 95);
                  return (
                    <g transform={`translate(${150 + dx}, ${110 + dz})`}>
                      <polygon points="0,-7 6,5 -6,5" fill="#f97316" />
                      <text x="9" y="3" fill="#fed7aa" fontSize="8.5">DESTROÇOS ({hud.wreckDist}m)</text>
                    </g>
                  );
                })()}
                {/* Suprimentos restantes próximos */}
                {hud.supplyPins.slice(0, 18).map((sp, i) => {
                  const sx = 150 + clampVal((sp.x - hud.x) * 2.5, -140, 140);
                  const sz = 110 + clampVal((sp.z - hud.z) * 2.5, -100, 100);
                  return <circle key={i} cx={sx} cy={sz} r="2.2" fill="#34d399" opacity="0.85" />;
                })}
                {/* Jogador no centro */}
                <circle cx="150" cy="110" r="4" fill="#38bdf8" />
                <circle cx="150" cy="110" r="10" fill="none" stroke="#38bdf8" strokeWidth="1" opacity="0.5" />
              </svg>
              <div className="absolute inset-x-2 bottom-2 flex flex-wrap gap-x-4 gap-y-1 rounded bg-black/65 px-2 py-1 font-mono text-[9.5px] text-slate-200">
                <span><span className="text-sky-400">●</span> Você</span>
                <span><span className="text-orange-400">▲</span> Destroços</span>
                <span><span className="text-emerald-400">●</span> Suprimentos ({hud.supplyPins.length})</span>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap justify-between gap-x-3 gap-y-1 font-mono text-[10.5px] text-slate-300">
              <span>COORD: {hud.x.toFixed(0)}E · {hud.z.toFixed(0)}N</span>
              <span>ALTITUDE: {hud.altitude.toFixed(0)} m</span>
            </div>
          </section>
          <section aria-labelledby="teleport-title" className="ant-tab-card ant-teleport-card p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2">
              <h2 id="teleport-title" className="text-[12px] font-semibold uppercase tracking-[0.22em]">Pontos de teletransporte</h2>
              <span className="font-mono text-[10px] text-slate-400">{TELEPORTS.length} destinos</span>
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-slate-400">Escolha uma região para viajar. O terreno é carregado progressivamente.</p>
            <div role="list" aria-label="Destinos disponíveis" className="ant-teleport-grid mt-3">
              {TELEPORTS.map((point) => (
                <button
                  key={point.id}
                  type="button"
                  role="listitem"
                  onClick={() => onTeleport(point.id)}
                  className="ant-teleport-button"
                  title={`Teletransportar para ${point.label}`}
                >
                  <span aria-hidden="true" className="ant-teleport-icon">↗</span>
                  <span className="min-w-0 text-left">
                    <span className="block truncate text-[11px] font-medium text-slate-100">{point.label}</span>
                    <span className="mt-0.5 block text-[9px] uppercase tracking-wider text-sky-300/70">{point.kind === "cave" ? "Caverna" : point.kind === "lake" ? "Lago" : "Região"}</span>
                  </span>
                </button>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* ABA MISSÕES */}
      {tab === "missions" && (
        <div className="ant-tab-view ant-scroll">
          <section aria-labelledby="missions-title" className="ant-tab-card space-y-2.5 p-5">
            <h2 id="missions-title" className="border-b border-white/10 pb-2 text-[12px] font-semibold uppercase tracking-[0.22em]">
              MISSÕES DE SOBREVIVÊNCIA
            </h2>
            {[
              {
                done: true,
                title: "Sobreviver ao pouso forçado",
                sub: "Desperte nos destroços do Twin Otter na costa antártica.",
              },
              {
                done: inv.collectedCount >= 4,
                title: `Recuperar suprimentos nos destroços (${Math.min(inv.collectedCount, 4)}/4)`,
                sub: "Pressione [G] próximo às caixas espalhadas na neve e dentro da cabine.",
              },
              {
                done: inv.stabilization >= 80,
                title: `Estabilizar ferimentos no Raio-X (${inv.stabilization}%)`,
                sub: "Use Kits Médicos / Primeiros Socorros para curar fraturas e recuperar a marcha normal.",
              },
              {
                done: inv.hasRadio,
                title: "Recuperar Rádio HF / ELT de emergência",
                sub: "Encontre a caixa de rádio próxima à entrada dianteira do avião.",
              },
              {
                done: hud.altitude > 40,
                title: "Escalar encosta rochosa / gelo para reconhecimento",
                sub: "Aproxime-se de uma encosta íngreme e segure [W + Espaço] para escalar.",
              },
            ].map((m, idx) => (
              <article
                key={idx}
                aria-label={`${m.title}: ${m.done ? "concluída" : "ativa"}`}
                className={`rounded border px-3 py-2.5 ${
                  m.done ? "border-emerald-400/40 bg-emerald-950/30" : "border-white/15 bg-black/50"
                }`}
              >
                <div className="ant-mission-head text-[12px] font-semibold">
                  <span className={`min-w-0 ${m.done ? "text-emerald-200" : "text-white"}`}><span aria-hidden="true" className="mr-1.5">{m.done ? "✓" : "○"}</span>{m.title}</span>
                  <span className={`shrink-0 font-mono text-[10px] ${m.done ? "text-emerald-300" : "text-amber-300"}`}>
                    {m.done ? "CONCLUÍDA" : "ATIVA"}
                  </span>
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-300">{m.sub}</p>
              </article>
            ))}
          </section>
        </div>
      )}

      {/* ABA CONFIGURAÇÕES RÁPIDAS */}
      {tab === "settings" && (
        <div className="ant-tab-view ant-scroll">
          <div className="ant-tab-card space-y-3 p-5">
            <div className="border-b border-white/10 pb-2 text-[12px] font-semibold uppercase tracking-[0.22em]">
              ACESSO RÁPIDO · SISTEMA
            </div>
            <button
              type="button"
              onClick={onToggleCamera}
              className="flex min-h-13 w-full items-center justify-between gap-3 rounded border border-white/15 bg-black/55 px-3.5 py-3 text-left text-[12px] leading-5 transition-colors hover:border-white/30 hover:bg-white/10"
            >
              <span>Alternar Câmera (Tecla V)</span>
              <span className="font-mono text-sky-300">{settings.cameraMode === "first" ? "1ª PESSOA" : "3ª PESSOA"}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenSettingsPanel();
              }}
              className="flex min-h-13 w-full items-center justify-between gap-3 rounded border border-white/15 bg-black/55 px-3.5 py-3 text-left text-[12px] leading-5 transition-colors hover:border-white/30 hover:bg-white/10"
            >
              <span>Abrir Configurações Gráficas / Áudio (O)</span>
              <span className="text-slate-400">→</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenEnvPanel();
              }}
              className="flex min-h-13 w-full items-center justify-between gap-3 rounded border border-white/15 bg-black/55 px-3.5 py-3 text-left text-[12px] leading-5 transition-colors hover:border-white/30 hover:bg-white/10"
            >
              <span>Abrir Laboratório de Clima / Ambiente (E)</span>
              <span className="text-slate-400">→</span>
            </button>
          </div>
        </div>
      )}
      </main>
    </div>
  );
}

function clampVal(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}
