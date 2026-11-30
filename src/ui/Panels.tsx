import { WEATHER_LEVEL_PRESETS, type HudState, type Settings, type WeatherLevel } from "../game/core/config";
import { TELEPORTS } from "../game/world/geography";
import { Chip, Panel, Section, Segmented, Slider, Toggle } from "./controls";

type Patch = (p: Partial<Settings>) => void;

const WEATHER = [
  { id: "clear", label: "Limpo", p: { weatherLevel: "passive" as const, snow: 0, wind: 0.15, fog: 0.05, cloud: 0.12 } },
  { id: "cloud", label: "Nublado", p: { weatherLevel: "normal" as const, snow: 0.05, wind: 0.3, fog: 0.18, cloud: 0.85 } },
  { id: "snow", label: "Nevando", p: { weatherLevel: "medium" as const, snow: 0.5, wind: 0.35, fog: 0.3, cloud: 0.9 } },
  { id: "storm", label: "Tempestade", p: { weatherLevel: "extreme" as const, snow: 1.0, wind: 0.96, fog: 0.78, cloud: 1 } },
  { id: "fog", label: "Neblina", p: { weatherLevel: "normal" as const, snow: 0, wind: 0.1, fog: 0.85, cloud: 0.5 } },
];
const WEATHER_LEVEL_OPTIONS: { value: WeatherLevel; label: string }[] = [
  { value: "passive", label: "Passivo" }, { value: "normal", label: "Normal" },
  { value: "medium", label: "Médio" }, { value: "extreme", label: "Extremo" },
];
const WEATHER_LEVEL_HELP: Record<WeatherLevel, string> = {
  passive: "Céu limpo, sem precipitação e apenas deriva residual de neve.",
  normal: "Neve moderada, vento presente e visibilidade de longo alcance.",
  medium: "Nevasca com spindrift, nuvens densas e visibilidade reduzida.",
  extreme: "Frentes polares variam rajadas, densidade e visibilidade sem apagar o relevo.",
};
const SEASONS = [
  { label: "Verão", doy: 355 }, { label: "Outono", doy: 80 }, { label: "Inverno", doy: 172 }, { label: "Primavera", doy: 265 },
];
const pct = (v: number) => `${Math.round(v * 100)}%`;
const hourFmt = (h: number) => `${String(Math.floor(h)).padStart(2, "0")}:${String(Math.floor((h % 1) * 60)).padStart(2, "0")}`;
const seasonLabel = (doy: number) => {
  const d = ((doy % 365) + 365) % 365;
  const dt = new Date(2025, 0, 1 + d);
  return dt.toLocaleDateString("pt-BR", { day: "2-digit", month: "short" });
};
const weatherActive = (s: Settings, weather: typeof WEATHER[number]) =>
  !s.dynamicWeather && s.weatherLevel === weather.p.weatherLevel && s.snow === weather.p.snow && s.wind === weather.p.wind && s.fog === weather.p.fog && s.cloud === weather.p.cloud;

function WeatherLevelControl({ s, set }: { s: Settings; set: Patch }) {
  return (
    <div>
      <div className="mb-1 text-[12px] text-slate-200">Nível de clima</div>
      <Segmented
        value={s.weatherLevel}
        onChange={(weatherLevel) => set({ weatherLevel, ...WEATHER_LEVEL_PRESETS[weatherLevel], dynamicWeather: false })}
        options={WEATHER_LEVEL_OPTIONS}
      />
      <div className="mt-1.5 text-[10.5px] leading-4 text-slate-400">{WEATHER_LEVEL_HELP[s.weatherLevel]}</div>
    </div>
  );
}

export function SettingsPanel({ open, onClose, s, set, hud }: { open: boolean; onClose: () => void; s: Settings; set: Patch; hud: HudState }) {
  const isNight = hud.sunElevation < -3;
  return (
    <Panel open={open} onClose={onClose} title="Configurações">
      <Section title="Gráficos">
        <Segmented value={s.quality} onChange={(v) => set({ quality: v })} options={[{ value: "low", label: "Baixa" }, { value: "medium", label: "Média" }, { value: "high", label: "Alta" }, { value: "ultra", label: "Ultra" }]} />
        <Slider label="Resolução de render" value={s.resolutionScale} min={0.5} max={1.5} step={0.05} onChange={(v) => set({ resolutionScale: v })} format={pct} />
        <div>
          <div className="mb-1 text-[12px] text-slate-200">Qualidade das sombras</div>
          <Segmented value={s.shadowQuality} onChange={(v) => set({ shadowQuality: v })} options={[{ value: 0, label: "Off" }, { value: 1, label: "Baixa" }, { value: 2, label: "Média" }, { value: 3, label: "Alta" }]} />
        </div>
        <Slider label="Distância de renderização" value={s.renderDistance} min={10} max={80} step={1} onChange={(v) => set({ renderDistance: v })} format={(v) => `${v.toFixed(0)} km`} />
        <Slider label="Densidade de partículas" value={s.particleDensity} min={0} max={1} onChange={(v) => set({ particleDensity: v })} format={pct} />
        <Toggle label="Bloom" value={s.bloom} onChange={(v) => set({ bloom: v })} />
      </Section>
      <Section title="Câmera e controles">
        <div>
          <div className="mb-1 text-[12px] text-slate-200">Perspectiva (tecla V)</div>
          <Segmented value={s.cameraMode} onChange={(v) => set({ cameraMode: v })} options={[{ value: "third", label: "3ª Pessoa" }, { value: "first", label: "1ª Pessoa" }]} />
        </div>
        <Slider label="Campo de visão" value={s.fov} min={50} max={110} step={1} onChange={(v) => set({ fov: v })} format={(v) => `${v.toFixed(0)}°`} />
        <Slider label="Sensibilidade do mouse" value={s.mouseSens} min={0.2} max={3} onChange={(v) => set({ mouseSens: v })} format={(v) => `${v.toFixed(2)}×`} />
      </Section>
      <Section title="Áudio">
        <Slider label="Volume geral" value={s.masterVolume} min={0} max={1} onChange={(v) => set({ masterVolume: v })} format={pct} />
        <Slider label="Volume ambiental" value={s.ambientVolume} min={0} max={1} onChange={(v) => set({ ambientVolume: v })} format={pct} />
      </Section>
      <Section title="Mundo" hint={s.dynamicWeather ? "clima dinâmico" : "clima manual"}>
        <div className="flex gap-2">
          <Chip active={!isNight} onClick={() => set({ hour: 13, dayOfYear: 12, autoTime: false })}>☀ Dia</Chip>
          <Chip active={isNight} onClick={() => set({ hour: 0.5, dayOfYear: 120, autoTime: false })}>☾ Noite</Chip>
        </div>
        <Slider label={`Horário ${s.autoTime ? "(automático)" : ""}`} value={s.autoTime ? hud.hour : s.hour} min={0} max={23.99} step={0.05} onChange={(v) => set({ hour: v, autoTime: false })} format={hourFmt} />
        <Toggle label="Avanço automático do tempo" value={s.autoTime} onChange={(v) => set({ autoTime: v })} />
        <WeatherLevelControl s={s} set={set} />
        <div className="flex flex-wrap gap-1.5">
          {WEATHER.map((w) => <Chip key={w.id} active={weatherActive(s, w)} onClick={() => set({ ...w.p, dynamicWeather: false })}>{w.label}</Chip>)}
        </div>
        <Slider label="Intensidade da neve" value={s.snow} min={0} max={1} onChange={(v) => set({ snow: v })} format={pct} />
        <Slider label="Intensidade do vento" value={s.wind} min={0} max={1} onChange={(v) => set({ wind: v })} format={(v) => `${(v * 26 * 3.6).toFixed(0)} km/h`} />
        <Toggle label="Aurora austral" value={s.aurora} onChange={(v) => set({ aurora: v })} sub="visível à noite" />
        <Toggle label="Modo de voo" value={s.flight} onChange={(v) => set({ flight: v })} sub="tecla F" />
        {s.flight && (
          <Segmented value={s.flightSpeed} onChange={(v) => set({ flightSpeed: v })} options={[{ value: 0, label: "Normal" }, { value: 1, label: "Rápido" }, { value: 2, label: "Turbo" }]} />
        )}
      </Section>
      <div className="border-t border-white/10 px-4 py-3 text-[10.5px] leading-relaxed text-slate-400">
        WASD mover · Shift correr · Ctrl agachar · Espaço pular · V alternar câmera · Roda zoom/velocidade · F voo · R ponto seguro · E ambiente · O config · F3 desempenho
      </div>
    </Panel>
  );
}

export function EnvPanel({ open, onClose, s, set, hud, teleport }: { open: boolean; onClose: () => void; s: Settings; set: Patch; hud: HudState; teleport: (id: string) => void }) {
  return (
    <Panel open={open} onClose={onClose} title="Laboratório de Ambiente" side="left">
      <Section title="Tempo e estação" hint={hud.season}>
        <Slider label="Horário" value={s.autoTime ? hud.hour : s.hour} min={0} max={23.99} step={0.05} onChange={(v) => set({ hour: v, autoTime: false })} format={hourFmt} />
        <Slider label={`Estação — dia ${seasonLabel(s.dayOfYear)}`} value={s.dayOfYear} min={0} max={364} step={1} onChange={(v) => set({ dayOfYear: v })} format={(v) => `${v.toFixed(0)}`} />
        <div className="flex flex-wrap gap-1.5">
          {SEASONS.map((x) => <Chip key={x.label} active={s.dayOfYear === x.doy} onClick={() => set({ dayOfYear: x.doy })}>{x.label}</Chip>)}
        </div>
        <Slider label="Latitude" value={s.latitude} min={-85} max={-55} step={1} onChange={(v) => set({ latitude: v })} format={(v) => `${v.toFixed(0)}°`} />
        <div className="text-[10.5px] text-slate-400">Sol a {hud.sunElevation.toFixed(1)}° do horizonte. Verão polar: sol da meia-noite; inverno: noite polar.</div>
      </Section>
      <Section title="Clima" hint={s.dynamicWeather ? "ciclo automático" : "presets manuais"}>
        <WeatherLevelControl s={s} set={set} />
        <div className="flex flex-wrap gap-1.5">
          {WEATHER.map((w) => <Chip key={w.id} active={weatherActive(s, w)} onClick={() => set({ ...w.p, dynamicWeather: false })}>{w.label}</Chip>)}
        </div>
        <Toggle label="Clima dinâmico" value={s.dynamicWeather} onChange={(v) => set({ dynamicWeather: v })} sub="tempestades ciclam" />
        <Toggle label="Temperatura automática" value={s.tempAuto} onChange={(v) => set({ tempAuto: v })} sub={`${hud.temperature.toFixed(0)}°C regional`} />
        <Slider label="Temperatura simulada" value={s.tempAuto ? hud.temperature : s.tempManual} min={-60} max={4} step={1} onChange={(v) => set({ tempManual: v, tempAuto: false })} format={(v) => `${v.toFixed(0)}°C`} />
        <Slider label="Vento" value={s.wind} min={0} max={1} onChange={(v) => set({ wind: v })} format={(v) => `${(v * 26 * 3.6).toFixed(0)} km/h`} />
        <Slider label="Direção do vento" value={s.windDir} min={0} max={360} step={1} onChange={(v) => set({ windDir: v })} format={(v) => `${v.toFixed(0)}°`} />
        <Slider label="Nevasca" value={s.snow} min={0} max={1} onChange={(v) => set({ snow: v })} format={pct} />
        <Slider label="Neblina" value={s.fog} min={0} max={1} onChange={(v) => set({ fog: v })} format={pct} />
        <Slider label="Cobertura de nuvens" value={s.cloud} min={0} max={1} onChange={(v) => set({ cloud: v })} format={pct} />
        <div className="text-[11px] text-slate-300">Visibilidade atual: <b className="text-sky-100">{hud.visibility >= 1000 ? `${(hud.visibility / 1000).toFixed(1)} km` : `${Math.round(hud.visibility)} m`}</b></div>
      </Section>
      <Section title="Aurora austral">
        <Toggle label="Ativar" value={s.aurora} onChange={(v) => set({ aurora: v })} />
        <Slider label="Intensidade" value={s.auroraIntensity} min={0.2} max={2} onChange={(v) => set({ auroraIntensity: v })} format={(v) => `${v.toFixed(2)}×`} />
      </Section>
      <Section title="Lagos congelados" hint="congelamento progressivo">
        <Toggle label="Congelamento automático" value={s.lakeFreezeAuto} onChange={(v) => set({ lakeFreezeAuto: v })} sub="segue a temperatura" />
        <Slider label="Estágio forçado" value={s.lakeFreezeManual} min={0} max={1} onChange={(v) => set({ lakeFreezeManual: v, lakeFreezeAuto: false })} format={(v) => (v < 0.2 ? "líquido" : v < 0.42 ? "película" : v < 0.68 ? "parcial" : "congelado")} />
      </Section>
      <Section title="Viagem rápida">
        <div className="flex flex-wrap gap-1.5">
          {TELEPORTS.map((t) => <Chip key={t.id} onClick={() => teleport(t.id)}>{t.label}</Chip>)}
        </div>
      </Section>
    </Panel>
  );
}
