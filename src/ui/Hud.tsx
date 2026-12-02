import type { HudState } from "../game/core/config";

const CARD = ["N", "NE", "L", "SE", "S", "SO", "O", "NO"];
const fmtHour = (h: number) => {
  const normalized = ((h % 24) + 24) % 24;
  const hh = Math.floor(normalized), mm = Math.floor((normalized - hh) * 60);
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
};
const percent = (value: number) => Math.max(0, Math.min(100, value * 100));

export function Hud({ h, showPerf }: { h: HudState; showPerf: boolean }) {
  if (h.menuOpen) return null;
  const dir = CARD[((Math.round(h.heading / 45) % 8) + 8) % 8];
  const stabilization = Math.max(0, Math.min(100, h.inventory.stabilization));
  const hypothermia = percent(h.hypothermia);
  const modeLabel = {
    walk: "",
    run: "Correndo",
    swim: "Nadando",
    fly: "Voo",
    slide: "Deslizando",
    climb: "Escalando",
    gather: "Coletando",
  }[h.mode];
  return (
    <>
      {/* mira (oculta no modo cinematográfico 3ª pessoa e durante a cutscene) */}
      {!h.thirdPerson && !h.cutsceneActive && (
        <div aria-hidden="true" className="pointer-events-none fixed left-1/2 top-1/2 z-10 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-black/60 bg-white/90 shadow-[0_0_0_1px_rgba(255,255,255,0.3),0_1px_4px_rgba(0,0,0,0.8)]" />
      )}

      {/* bússola, relógio e região */}
      {!h.cutsceneActive && (
        <div className="ant-hud-block ant-hud-compass pointer-events-none fixed left-4 top-3 z-10 select-none rounded-xl px-3 py-2 text-white">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-baseline gap-2">
              <span className="text-[22px] font-light tabular-nums tracking-wide">{Math.round(h.heading)}°</span>
              <span className="text-[12px] font-semibold tracking-[0.2em] text-sky-100">{dir}</span>
            </div>
            <div className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-black/35 px-2 py-0.5 text-sky-100">
              <svg aria-hidden="true" viewBox="0 0 16 16" className="h-3.5 w-3.5 text-sky-300" fill="none" stroke="currentColor" strokeWidth="1.5">
                <circle cx="8" cy="8" r="6.2" />
                <path d="M8 4.4V8l2.5 1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span className="text-[14px] font-medium tabular-nums tracking-wider text-white">{fmtHour(h.hour)}</span>
            </div>
          </div>
          <div className="mt-0.5 truncate text-[12px] leading-5 tracking-wide text-white/85" title={h.region}>{h.region}</div>
          {modeLabel && <div className="mt-1 text-[10.5px] font-medium uppercase tracking-[0.18em] text-sky-200">{modeLabel}</div>}
        </div>
      )}

      {/* clima */}
      {!h.cutsceneActive && (
        <div className="ant-hud-block ant-hud-weather pointer-events-none fixed bottom-4 left-4 z-10 select-none rounded-xl px-3 py-2 text-white">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-[26px] font-light leading-8 tabular-nums">{h.temperature.toFixed(0)}°C</span>
            <span className={h.windChill <= -35 ? "text-[11px] font-medium text-red-200" : "text-[11px] text-white/75"}>sensação {h.windChill.toFixed(0)}°</span>
          </div>
          <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] leading-4 text-white/80">
            <span>Vento {h.windSpeed.toFixed(0)} km/h</span>
            <span>Vis. {h.visibility >= 1000 ? `${(h.visibility / 1000).toFixed(1)} km` : `${Math.round(h.visibility)} m`}</span>
            <span className="tabular-nums">{fmtHour(h.hour)}</span>
          </div>
          <div className="mt-0.5 text-[10.5px] leading-4 text-white/65">{h.surface} · {h.season}</div>
          {hypothermia > 2 && (
            <div className="mt-2 w-44 max-w-full">
              <div className="mb-1 flex justify-between text-[10px] font-medium uppercase tracking-widest text-cyan-100">
                <span>Hipotermia</span><span className="tabular-nums">{Math.round(hypothermia)}%</span>
              </div>
              <div
                role="meter"
                aria-label="Hipotermia"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(hypothermia)}
                className="h-1.5 overflow-hidden rounded-full bg-black/45 ring-1 ring-white/15"
              >
                <div className="h-full rounded-full bg-cyan-300 transition-[width] duration-300" style={{ width: `${hypothermia}%` }} />
              </div>
            </div>
          )}
          {stabilization < 95 && (
            <div className="mt-2 w-44 max-w-full">
              <div className="mb-1 flex justify-between text-[10px] font-medium uppercase tracking-widest text-red-100">
                <span>Estabilização</span>
                <span className="tabular-nums">{stabilization}%</span>
              </div>
              <div
                role="meter"
                aria-label="Estabilização dos ferimentos"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={stabilization}
                className="h-1.5 overflow-hidden rounded-full bg-black/45 ring-1 ring-white/15"
              >
                <div className="h-full rounded-full bg-red-400 transition-[width] duration-300" style={{ width: `${stabilization}%` }} />
              </div>
            </div>
          )}
        </div>
      )}

      {/* barras cinematográficas + legenda durante a cutscene */}
      <div aria-hidden="true" className={`pointer-events-none fixed inset-x-0 top-0 z-20 bg-black transition-all duration-700 ${h.cutsceneActive ? "h-[9vh] opacity-100" : "h-0 opacity-0"}`} />
      <div aria-hidden="true" className={`pointer-events-none fixed inset-x-0 bottom-0 z-20 bg-black transition-all duration-700 ${h.cutsceneActive ? "h-[9vh] opacity-100" : "h-0 opacity-0"}`} />
      {h.cutsceneActive && h.cutsceneCaption && (
        <div className="ant-hud-caption pointer-events-none fixed inset-x-3 bottom-[11vh] z-30 flex justify-center">
          <div role="status" aria-live="polite" className="max-w-full rounded-lg border border-white/15 bg-black/75 px-4 py-2 text-center text-[12px] uppercase tracking-[0.16em] text-sky-50 shadow-lg backdrop-blur-md">
            {h.cutsceneCaption}
          </div>
        </div>
      )}

      {/* prompt contextual de coleta / escalada + informação de lago / mensagens */}
      <div className="ant-hud-prompts pointer-events-none fixed bottom-16 left-1/2 z-10 flex w-max max-w-[calc(100vw-1.5rem)] -translate-x-1/2 flex-col items-center gap-1.5">
        {!h.cutsceneActive && h.canGather && (
          <div className="max-w-full rounded-lg border border-emerald-300/45 bg-black/75 px-3.5 py-2 text-center text-[12px] leading-5 tracking-wide text-emerald-50 shadow-lg backdrop-blur-md">
            <kbd className="ant-kbd mr-1.5 border-emerald-300/30 bg-emerald-400/20 text-emerald-100">G</kbd>
            Coletar {h.canGather}
          </div>
        )}
        {!h.cutsceneActive && !h.canGather && h.canClimb && (
          <div className="max-w-full rounded-lg border border-sky-300/45 bg-black/75 px-3.5 py-2 text-center text-[12px] leading-5 tracking-wide text-sky-50 shadow-lg backdrop-blur-md">
            <kbd className="ant-kbd mr-1.5 border-sky-300/30 bg-sky-400/20 text-sky-100">W + Espaço</kbd>
            Escalar encosta
          </div>
        )}
        {h.lakeInfo && (
          <div className="max-w-full rounded-lg border border-white/15 bg-black/70 px-3.5 py-1.5 text-center text-[12px] leading-5 text-sky-50 shadow-lg backdrop-blur-md">{h.lakeInfo}</div>
        )}
        {h.message && (
          <div role="status" aria-live="polite" aria-atomic="true" className="max-w-full rounded-xl border border-white/15 bg-black/75 px-4 py-2 text-center text-[12.5px] leading-5 text-white shadow-lg backdrop-blur-md">
            {h.message}
          </div>
        )}
      </div>

      {/* desempenho (F3) — oculto na exploração normal */}
      {showPerf && (
        <aside aria-label="Desempenho" className="ant-hud-perf pointer-events-none fixed right-3 top-14 z-20 max-w-[calc(100vw-1.5rem)] rounded-lg border border-white/10 bg-black/80 p-2.5 font-mono text-[10.5px] leading-4 text-lime-200 shadow-lg backdrop-blur-md">
          <div>{h.fps.toFixed(0)} FPS · {h.drawCalls} draw calls · {(h.triangles / 1000).toFixed(0)}k tris</div>
          <div>chunks {h.chunks} (fila {h.pending})</div>
          <div>x {h.x.toFixed(0)} y {h.y.toFixed(0)} z {h.z.toFixed(0)} · {h.speed.toFixed(0)} km/h</div>
          <div>sol {h.sunElevation.toFixed(1)}° · aurora {h.auroraActive ? "ativa" : "off"}</div>
        </aside>
      )}
    </>
  );
}
