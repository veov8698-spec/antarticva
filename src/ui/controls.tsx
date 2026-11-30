import { useEffect, useId, useRef, type CSSProperties, type ReactNode } from "react";
import { cn } from "../utils/cn";

export function Section({ title, children, hint }: { title: string; children: ReactNode; hint?: string }) {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className="space-y-3 border-t border-white/10 px-4 py-4 first:border-t-0 first:pt-3.5">
      <div className="flex items-baseline justify-between gap-3">
        <h3 id={titleId} className="text-[11px] font-semibold uppercase tracking-[0.16em] text-sky-100/85">{title}</h3>
        {hint && <span className="text-right text-[10.5px] leading-4 text-slate-400">{hint}</span>}
      </div>
      {children}
    </section>
  );
}

export function Slider({
  label, value, min, max, step = 0.01, onChange, format, disabled,
}: { label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void; format?: (v: number) => string; disabled?: boolean }) {
  const id = useId();
  const valueId = `${id}-value`;
  const pct = max === min ? 0 : ((value - min) / (max - min)) * 100;
  const valueText = format ? format(value) : value.toFixed(2);
  const rangeStyle = { "--ant-range-progress": `${Math.max(0, Math.min(100, pct))}%` } as CSSProperties;

  return (
    <label htmlFor={id} className={cn("block select-none rounded-md", disabled && "cursor-not-allowed opacity-45")}>
      <div className="mb-0.5 flex items-center justify-between gap-3 text-[12px] leading-5 text-slate-200">
        <span>{label}</span>
        <output id={valueId} htmlFor={id} className="shrink-0 font-medium tabular-nums text-sky-100">{valueText}</output>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-valuetext={valueText}
        aria-describedby={valueId}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="ant-range w-full appearance-none rounded-md outline-none"
        style={rangeStyle}
      />
    </label>
  );
}

export function Toggle({ label, value, onChange, sub }: { label: string; value: boolean; onChange: (v: boolean) => void; sub?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={value}
      onClick={() => onChange(!value)}
      className="flex min-h-11 w-full items-center justify-between gap-4 rounded-lg px-2 py-1.5 text-left text-[12.5px] text-slate-100 transition-colors hover:bg-white/[0.06] hover:text-white"
    >
      <span className="min-w-0">
        <span className="block">{label}</span>
        {sub && <span className="mt-0.5 block text-[10.5px] leading-4 text-slate-400">{sub}</span>}
      </span>
      <span
        aria-hidden="true"
        className={cn("relative h-[22px] w-[40px] shrink-0 rounded-full border transition-colors", value ? "border-sky-200/60 bg-sky-400" : "border-white/20 bg-white/15")}
      >
        <span className={cn("absolute top-[2px] h-[16px] w-[16px] rounded-full bg-white shadow transition-transform", value ? "translate-x-[19px]" : "translate-x-[2px]")} />
      </span>
    </button>
  );
}

export function Segmented<T extends string | number>({ options, value, onChange }: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="flex gap-1 rounded-lg border border-white/[0.06] bg-black/25 p-1">
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={String(o.value)}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(o.value)}
            className={cn(
              "min-h-9 min-w-0 flex-1 rounded-md px-2 py-1.5 text-[11.5px] leading-4 transition-colors",
              active ? "bg-sky-300 font-semibold text-slate-950 shadow-sm" : "text-slate-300 hover:bg-white/10 hover:text-white",
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function Chip({ children, onClick, active }: { children: ReactNode; onClick: () => void; active?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "min-h-9 rounded-full border px-3 py-1.5 text-[11.5px] font-medium leading-4 transition-colors",
        active ? "border-sky-200/70 bg-sky-300/25 text-sky-50" : "border-white/15 bg-white/[0.05] text-slate-200 hover:border-white/30 hover:bg-white/10",
      )}
    >
      {children}
    </button>
  );
}

export function Panel({ open, title, onClose, children, side = "right" }: { open: boolean; title: string; onClose: () => void; children: ReactNode; side?: "right" | "left" }) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const frame = requestAnimationFrame(() => panelRef.current?.focus());
    return () => {
      cancelAnimationFrame(frame);
      previousFocus?.focus();
    };
  }, [open]);

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-modal={false}
      aria-hidden={!open}
      aria-labelledby={titleId}
      inert={!open}
      tabIndex={-1}
      data-side={side}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
      className={cn(
        "ant-panel fixed z-30 flex origin-top flex-col overflow-hidden rounded-2xl border text-slate-100 transition-[opacity,transform,visibility] duration-200",
        open ? "visible pointer-events-auto translate-y-0 opacity-100" : "invisible pointer-events-none -translate-y-2 opacity-0",
      )}
    >
      <div className="flex min-h-14 shrink-0 items-center justify-between gap-3 border-b border-white/10 px-4 py-2">
        <h2 id={titleId} className="min-w-0 truncate text-[13px] font-semibold tracking-wide text-white">{title}</h2>
        <button
          type="button"
          onClick={onClose}
          className="flex min-h-10 shrink-0 items-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 text-[11px] text-slate-200 transition-colors hover:bg-white/10 hover:text-white"
          aria-label={`Fechar ${title}`}
          aria-keyshortcuts="Escape"
          title="Fechar (Esc)"
        >
          <span>Fechar</span>
          <span aria-hidden="true" className="text-lg leading-none">×</span>
        </button>
      </div>
      <div className="ant-panel-body ant-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
    </div>
  );
}
