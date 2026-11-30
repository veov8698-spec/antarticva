import { useCallback, useEffect, useRef, useState } from "react";
import { Engine } from "./game/engine";
import { DEFAULT_SETTINGS, type HudState, type Settings } from "./game/core/config";
import { SurvivalInventory } from "./game/player/inventory";
import { Hud } from "./ui/Hud";
import { EnvPanel, SettingsPanel } from "./ui/Panels";
import { TacticalMenu } from "./ui/TacticalMenu";

const EMPTY_HUD: HudState = {
  x: 0, y: 0, z: 0, heading: 0, region: "", temperature: -15, windChill: -20, windSpeed: 0, visibility: 30000, surface: "", altitude: 0,
  hour: 18, sunElevation: 20, season: "", fps: 60, flight: false, speed: 0, hypothermia: 0, message: "", lakeInfo: "", mode: "walk",
  thirdPerson: false, frost: 0, auroraActive: false, drawCalls: 0, triangles: 0, chunks: 0, pending: 0,
  cutsceneActive: false, cutsceneCaption: "", canGather: null, canClimb: false, menuOpen: false,
  wreckDist: 0, wreckPos: { x: 144, z: 5176 }, supplyPins: [], inventory: new SurvivalInventory().snapshot(),
};

export default function App() {
  const hostRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<Engine | null>(null);
  const [progress, setProgress] = useState({ p: 0, label: "Iniciando…" });
  const [ready, setReady] = useState(false);
  const [started, setStarted] = useState(false);
  const [locked, setLocked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [settings, setSettings] = useState<Settings>({ ...DEFAULT_SETTINGS });
  const [hud, setHud] = useState<HudState>(EMPTY_HUD);
  const [panel, setPanel] = useState<null | "settings" | "env" | "inventory">(null);
  const [perf, setPerf] = useState(false);

  useEffect(() => {
    engineRef.current?.setMenuOpen(panel === "inventory");
  }, [panel]);

  useEffect(() => {
    const host = hostRef.current!;
    const canvas = document.createElement("canvas");
    canvas.className = "absolute inset-0 h-full w-full";
    canvas.tabIndex = 0;
    canvas.setAttribute("aria-label", "Mundo 3D interativo da Antártica. Clique para controlar o explorador.");
    host.appendChild(canvas);
    let engine: Engine;
    try {
      engine = new Engine(canvas);
    } catch (e) {
      setError("Não foi possível iniciar o WebGL2 neste navegador.");
      return;
    }
    engineRef.current = engine;
    (window as any).__antarctica = engine;
    engine.onHud = setHud;
    engine.onLock = setLocked;
    engine.onSettingsChanged = (s) => setSettings({ ...s });
    let alive = true;
    engine
      .load((p, label) => alive && setProgress({ p, label }))
      .then(() => {
        if (!alive) return;
        engine.start();
        setReady(true);
      })
      .catch((e) => {
        if (String(e?.message) !== "disposed") { console.error(e); alive && setError("Erro ao carregar o mundo: " + (e?.message ?? e)); }
      });
    return () => {
      alive = false;
      engine.dispose();
      if ((window as any).__antarctica === engine) delete (window as any).__antarctica;
      engineRef.current = null;
      canvas.remove();
    };
  }, []);

  const set = useCallback((patch: Partial<Settings>) => {
    const e = engineRef.current;
    if (!e) return;
    e.set(patch);
    setSettings({ ...e.settings });
  }, []);

  // atalhos
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if ((ev.target as HTMLElement)?.tagName === "INPUT") return;
      if (ev.code === "F3") { ev.preventDefault(); setPerf((p) => !p); }
      if (!started) return;
      if (hud.cutsceneActive && (ev.code === "Space" || ev.code === "Escape")) {
        ev.preventDefault();
        engineRef.current?.skipCutscene();
        return;
      }
      if (ev.code === "Tab" || ev.code === "KeyI") {
        ev.preventDefault();
        if (hud.cutsceneActive) return;
        setPanel((cur) => (cur === "inventory" ? null : "inventory"));
        if (document.pointerLockElement) document.exitPointerLock();
        return;
      }
      if (ev.code === "Escape") {
        setPanel((cur) => (cur ? null : cur));
        return;
      }
      if (ev.code === "KeyE" || ev.code === "KeyO") {
        const which = ev.code === "KeyE" ? "env" : "settings";
        setPanel((cur) => (cur === which ? null : which));
        if (document.pointerLockElement) document.exitPointerLock();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [started, hud.cutsceneActive]);

  const enter = () => {
    const e = engineRef.current;
    if (!e || !ready) return;
    setStarted(true);
    setPanel(null);
    e.beginCutscene();
  };
  const resume = () => {
    setPanel(null);
    if (!engineRef.current?.cutscene?.active) engineRef.current?.requestLock();
  };
  const toggle = (which: "settings" | "env" | "inventory") => {
    setPanel((cur) => (cur === which ? null : which));
    if (document.pointerLockElement) document.exitPointerLock();
  };

  return (
    <div className="fixed inset-0 overflow-hidden bg-[#06101c] font-sans text-slate-100">
      <div ref={hostRef} className="absolute inset-0" onClick={() => started && !locked && !panel && resume()} />

      {ready && started && <Hud h={hud} showPerf={perf} />}

      {/* botões discretos no topo */}
      {ready && started && !hud.cutsceneActive && panel !== "inventory" && (
        <div className="fixed right-3 top-3 z-40 flex gap-1.5">
          <button type="button" aria-label="Abrir inventário e Raio-X" aria-controls="tactical-menu" aria-haspopup="dialog" onClick={() => toggle("inventory")} title="Inventário & Raio-X (Tab / I)" className="flex h-9 items-center gap-1.5 rounded-full border border-white/10 bg-black/30 px-3 text-[11px] uppercase tracking-[0.15em] text-slate-100/90 backdrop-blur transition hover:bg-black/55">
            <svg viewBox="0 0 24 24" className="h-[15px] w-[15px]" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" /><rect x="5" y="6" width="14" height="15" rx="2.5" /><path d="M9 12h6" /></svg>
            <span className="hidden sm:inline">Tab</span>
          </button>
          <button type="button" aria-label="Abrir laboratório de ambiente" aria-expanded={panel === "env"} onClick={() => toggle("env")} title="Ambiente (E)" className="flex h-9 w-9 items-center justify-center rounded-full border border-white/10 bg-black/25 text-slate-100/90 backdrop-blur transition hover:bg-black/50">
            <svg viewBox="0 0 24 24" className="h-[17px] w-[17px]" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><path d="M14 14.8V5a2 2 0 1 0-4 0v9.8a4 4 0 1 0 4 0Z" /><path d="M12 9v7" /></svg>
          </button>
          <button type="button" aria-label="Abrir configurações" aria-expanded={panel === "settings"} onClick={() => toggle("settings")} title="Configurações (O)" className="flex h-9 w-9 items-center justify-center rounded-full border border-white/10 bg-black/25 text-slate-100/90 backdrop-blur transition hover:bg-black/50">
            <svg viewBox="0 0 24 24" className="h-[17px] w-[17px]" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z" /></svg>
          </button>
        </div>
      )}
      {ready && started && hud.cutsceneActive && (
        <button
          type="button"
          aria-label="Pular cena de introdução"
          onClick={() => engineRef.current?.skipCutscene()}
          className="fixed bottom-3 right-5 z-40 rounded-full border border-white/20 bg-black/50 px-3.5 py-1 text-[11px] uppercase tracking-[0.2em] text-white/80 backdrop-blur transition hover:bg-white/15"
        >
          Pular cena · Espaço
        </button>
      )}
      <TacticalMenu
        open={ready && started && panel === "inventory"}
        hud={hud}
        settings={settings}
        onClose={() => setPanel(null)}
        onSelectSlot={(idx) => engineRef.current?.selectInventorySlot(idx)}
        onUseSlot={(idx) => engineRef.current?.useInventorySlot(idx)}
        onDropSlot={(idx) => engineRef.current?.dropInventorySlot(idx)}
        onAssignQuick={(slotIdx, quickIdx) => engineRef.current?.assignQuickSlot(slotIdx, quickIdx)}
        onOpenSettingsPanel={() => setPanel("settings")}
        onOpenEnvPanel={() => setPanel("env")}
        onToggleCamera={() => set({ cameraMode: settings.cameraMode === "first" ? "third" : "first" })}
        onTeleport={(id) => {
          setPanel(null);
          engineRef.current?.teleport(id);
        }}
      />
      <SettingsPanel open={panel === "settings"} onClose={() => setPanel(null)} s={settings} set={set} hud={hud} />
      <EnvPanel open={panel === "env"} onClose={() => setPanel(null)} s={settings} set={set} hud={hud} teleport={(id) => engineRef.current?.teleport(id)} />

      {/* retomar */}
      {ready && started && !locked && !panel && !hud.cutsceneActive && (
        <div className="pointer-events-none fixed inset-x-0 bottom-5 z-20 flex justify-center">
          <div className="rounded-full border border-white/10 bg-black/45 px-4 py-1.5 text-[12px] text-white/90 backdrop-blur-md">Clique na cena para retomar · Tab inventário · G coletar · E ambiente · O config</div>
        </div>
      )}

      {/* título / carregamento */}
      {!started && (
        <div className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-gradient-to-b from-[#07121f] via-[#0b2036] to-[#0f2c44] px-6 text-center">
          <div className="text-[11px] uppercase tracking-[0.5em] text-sky-200/70">Open world</div>
          <h1 className="mt-3 bg-gradient-to-b from-white to-sky-200 bg-clip-text text-5xl font-extralight tracking-[0.18em] text-transparent sm:text-6xl">ANTARCTICA</h1>
          <div className="mt-1.5 text-[13px] font-light uppercase tracking-[0.55em] text-sky-100/70">The Last Frontier</div>
          <div
            className="mt-10 h-1 w-72 max-w-full overflow-hidden rounded-full bg-white/10"
            role="progressbar"
            aria-label="Carregamento do mundo"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(progress.p * 100)}
          >
            <div className="h-full rounded-full bg-sky-300/90 transition-all duration-300" style={{ width: `${Math.round(progress.p * 100)}%` }} />
          </div>
          <div className="mt-3 min-h-4 text-[12px] text-slate-300/80" role="status">
            {error ?? (ready ? "Mundo pronto" : `${progress.label} · ${Math.round(progress.p * 100)}%`)}
          </div>
          <button
            type="button"
            disabled={!ready || !!error} onClick={enter}
            className="mt-8 rounded-full border border-sky-200/40 bg-sky-300/10 px-8 py-2.5 text-[13px] uppercase tracking-[0.3em] text-sky-50 transition enabled:hover:bg-sky-300/25 disabled:opacity-30"
          >
            Iniciar exploração
          </button>
          <div className="mt-8 grid max-w-md grid-cols-2 gap-x-8 gap-y-1 text-left text-[11.5px] text-slate-300/75">
            <span>WASD — mover</span><span>Shift — correr</span>
            <span>Espaço — pular / escalar</span><span>Ctrl — agachar / descer</span>
            <span>G — coletar suprimentos</span><span>Tab / I — inventário & Raio-X</span>
            <span>V — câmera 3ª / 1ª pessoa</span><span>F — modo de voo · R — seguro</span>
            <span>E — ambiente</span><span>O — configurações</span>
          </div>
          <div className="mt-6 max-w-md text-[10.5px] leading-relaxed text-slate-400/70">
            Use fones. Cuidado com o gelo fino sobre os lagos — a água escura sob a superfície transparente indica gelo que não sustenta o seu peso.
          </div>
        </div>
      )}
    </div>
  );
}
