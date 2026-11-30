// ÁUDIO AMBIENTAL — síntese procedural com Web Audio (sem arquivos externos):
// vento distante/próximo/rajadas, neve soprada, tempestade, ondas na costa, passos (neve/gelo/rocha/água),
// estalos de gelo posicionais (HRTF), rugidos de geleira, água sob o gelo e ambiente noturno.
import type { SurfaceKind } from "../world/surface";

export interface AudioParams {
  wind01: number; gust: number; storm: number; snow: number; catabatic: number;
  coastDist: number; night: number; onLakeIce: boolean; nearLakeIce: boolean; glacier: number; mountain: number;
  temp: number; x: number; y: number; z: number; yaw: number; pitch: number; speed: number; underwater: boolean;
  fireDist?: number; firePower?: number; sheltered?: number;
}

export class AudioEngine {
  ctx: AudioContext | null = null;
  private master!: GainNode; private amb!: GainNode; private sfx!: GainNode;
  private noise!: AudioBuffer;
  private g: Record<string, GainNode> = {};
  private f: Record<string, BiquadFilterNode> = {};
  private drone: GainNode[] = [];
  private masterVol = 0.7; private ambVol = 0.8;
  private tCreak = 6; private tRumble = 20; private tWater = 4; private tBlip = 8; private tCrackle = 0.2;
  private lfoWave!: OscillatorNode;
  private planeOscL?: OscillatorNode;
  private planeOscR?: OscillatorNode;
  private planeGainL?: GainNode;
  private planeGainR?: GainNode;
  private planeFilter?: BiquadFilterNode;
  private ambFilter?: BiquadFilterNode;
  enabled = false;

  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain(); this.master.gain.value = this.masterVol;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
    this.master.connect(comp); comp.connect(ctx.destination);
    this.amb = ctx.createGain(); this.amb.gain.value = this.ambVol;
    this.ambFilter = ctx.createBiquadFilter();
    this.ambFilter.type = "lowpass";
    this.ambFilter.frequency.value = 20000;
    this.ambFilter.Q.value = 0.7;
    this.amb.connect(this.ambFilter);
    this.ambFilter.connect(this.master);
    this.sfx = ctx.createGain(); this.sfx.gain.value = 1; this.sfx.connect(this.master);
    // buffer de ruído rosa (4 s)
    const len = ctx.sampleRate * 4;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + w * 0.099046; b1 = 0.963 * b1 + w * 0.2965164; b2 = 0.57 * b2 + w * 1.0526913;
      d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.22;
    }
    const loop = (type: BiquadFilterType, freq: number, q: number, name: string) => {
      const s = ctx.createBufferSource(); s.buffer = this.noise; s.loop = true; s.loopStart = Math.random() * 2;
      const fl = ctx.createBiquadFilter(); fl.type = type; fl.frequency.value = freq; fl.Q.value = q;
      const gn = ctx.createGain(); gn.gain.value = 0;
      s.connect(fl); fl.connect(gn); gn.connect(this.amb); s.start();
      this.g[name] = gn; this.f[name] = fl;
    };
    loop("lowpass", 260, 0.7, "windLow");
    loop("bandpass", 1200, 6, "whistle");
    loop("highpass", 3200, 0.5, "hiss");
    loop("bandpass", 5200, 0.6, "drift");
    loop("lowpass", 520, 0.7, "waves");
    loop("lowpass", 180, 1.2, "glacier");
    loop("bandpass", 340, 0.8, "fireRoar");

    // Síntese dupla dos turboélices do DHC-6 para a cutscene de queda
    const pf = ctx.createBiquadFilter();
    pf.type = "lowpass";
    pf.frequency.value = 340;
    pf.Q.value = 1.6;
    pf.connect(this.sfx);
    this.planeFilter = pf;
    const mkProp = () => {
      const osc = ctx.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.value = 72;
      const gn = ctx.createGain();
      gn.gain.value = 0;
      osc.connect(gn);
      gn.connect(pf);
      osc.start();
      return { osc, gn };
    };
    const pl = mkProp();
    const pr = mkProp();
    this.planeOscL = pl.osc;
    this.planeGainL = pl.gn;
    this.planeOscR = pr.osc;
    this.planeGainR = pr.gn;
    // ondas: LFO lento na amplitude
    this.lfoWave = ctx.createOscillator(); this.lfoWave.frequency.value = 0.11;
    const lg = ctx.createGain(); lg.gain.value = 0.5;
    this.lfoWave.connect(lg); lg.connect(this.g.waves.gain); this.lfoWave.start();
    // drone noturno
    for (const fr of [55, 82.6, 110.4]) {
      const o = ctx.createOscillator(); o.type = "sine"; o.frequency.value = fr * (1 + Math.random() * 0.004);
      const gn = ctx.createGain(); gn.gain.value = 0; o.connect(gn); gn.connect(this.amb); o.start(); this.drone.push(gn);
    }
    this.enabled = true;
  }

  setVolumes(master: number, ambient: number) {
    this.masterVol = master; this.ambVol = ambient;
    if (this.ctx) { this.master.gain.setTargetAtTime(master, this.ctx.currentTime, 0.1); this.amb.gain.setTargetAtTime(ambient, this.ctx.currentTime, 0.1); }
  }

  private burst(opts: { type: BiquadFilterType; freq: number; q?: number; peak: number; attack?: number; decay: number; when?: number; dest?: AudioNode; rate?: number }) {
    const ctx = this.ctx!; const t = ctx.currentTime + (opts.when ?? 0);
    const s = ctx.createBufferSource(); s.buffer = this.noise; s.playbackRate.value = opts.rate ?? 1;
    const fl = ctx.createBiquadFilter(); fl.type = opts.type; fl.frequency.value = opts.freq; fl.Q.value = opts.q ?? 1;
    const gn = ctx.createGain(); gn.gain.setValueAtTime(0, t);
    gn.gain.linearRampToValueAtTime(opts.peak, t + (opts.attack ?? 0.004));
    gn.gain.exponentialRampToValueAtTime(0.0001, t + (opts.attack ?? 0.004) + opts.decay);
    s.connect(fl); fl.connect(gn); gn.connect(opts.dest ?? this.sfx);
    s.start(t, Math.random() * 3, opts.decay + 0.1);
  }
  private tone(freq: number, freqEnd: number, peak: number, dur: number, dest?: AudioNode, type: OscillatorType = "sine", when = 0) {
    const ctx = this.ctx!; const t = ctx.currentTime + when;
    const o = ctx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t + dur);
    const gn = ctx.createGain(); gn.gain.setValueAtTime(0, t);
    gn.gain.linearRampToValueAtTime(peak, t + 0.01); gn.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(gn); gn.connect(dest ?? this.sfx); o.start(t); o.stop(t + dur + 0.05);
  }

  footstep(kind: SurfaceKind, run: boolean, powder: number) {
    if (!this.ctx) return;
    const v = run ? 1.25 : 1;
    if (kind === "snow" || (kind === "lakeIce" && powder > 0.2)) {
      const soft = 0.4 + 0.6 * powder;
      this.burst({ type: "bandpass", freq: 700 + (1 - soft) * 1300 + Math.random() * 400, q: 0.9, peak: 0.28 * v, decay: 0.13 + soft * 0.09 });
      this.burst({ type: "lowpass", freq: 240, q: 0.8, peak: 0.34 * v * soft, decay: 0.12 });
      for (let i = 0; i < 4; i++) this.burst({ type: "highpass", freq: 2600 + Math.random() * 2500, peak: 0.07 * v * (1.2 - soft * 0.5), decay: 0.025, when: 0.015 + i * 0.022 + Math.random() * 0.01 });
    } else if (kind === "ice" || kind === "lakeIce") {
      this.burst({ type: "bandpass", freq: 3600 + Math.random() * 800, q: 2.5, peak: 0.22 * v, decay: 0.07 });
      this.tone(1300 + Math.random() * 300, 780, 0.07 * v, 0.1);
      this.burst({ type: "lowpass", freq: 380, peak: 0.22 * v, decay: 0.09 });
    } else if (kind === "rock") {
      this.burst({ type: "lowpass", freq: 900, q: 0.8, peak: 0.3 * v, decay: 0.08 });
      this.burst({ type: "bandpass", freq: 2200 + Math.random() * 1200, q: 3, peak: 0.12 * v, decay: 0.04 });
    } else {
      this.burst({ type: "lowpass", freq: 1100, peak: 0.3 * v, decay: 0.45 });
      this.tone(220, 90, 0.07, 0.25);
    }
  }
  land(speed: number, kind: SurfaceKind) {
    if (!this.ctx) return;
    const p = Math.min(1, speed / 8);
    this.burst({ type: "lowpass", freq: kind === "snow" ? 200 : 600, peak: 0.45 * p, decay: 0.25 });
    if (kind !== "snow") this.burst({ type: "bandpass", freq: 3000, q: 2, peak: 0.15 * p, decay: 0.08 });
  }
  jump() { if (this.ctx) this.burst({ type: "bandpass", freq: 900, q: 0.8, peak: 0.08, decay: 0.12 }); }
  splash() {
    if (!this.ctx) return;
    this.burst({ type: "bandpass", freq: 1800, q: 0.6, peak: 0.5, decay: 0.8 });
    this.burst({ type: "lowpass", freq: 500, peak: 0.6, decay: 1.1 });
    this.tone(320, 70, 0.2, 0.6);
    this.crackSound(1, null);
  }
  /** estalo/gemido de gelo; se pos for dado, posicional */
  crackSound(intensity: number, pos: { x: number; y: number; z: number } | null) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    let dest: AudioNode = this.sfx;
    if (pos) {
      const p = ctx.createPanner(); p.panningModel = "HRTF"; p.distanceModel = "inverse"; p.refDistance = 8; p.rolloffFactor = 1.1;
      p.positionX.value = pos.x; p.positionY.value = pos.y; p.positionZ.value = pos.z; p.connect(this.sfx); dest = p;
    }
    this.burst({ type: "highpass", freq: 1800 + Math.random() * 1500, q: 0.7, peak: 0.45 * intensity, decay: 0.06 + Math.random() * 0.1, dest });
    this.tone(500 + Math.random() * 500, 70 + Math.random() * 90, 0.2 * intensity, 0.4 + Math.random() * 0.6, dest, "triangle");
    if (Math.random() < 0.6) this.burst({ type: "bandpass", freq: 2600, q: 4, peak: 0.25 * intensity, decay: 0.05, when: 0.08 + Math.random() * 0.12, dest });
  }
  private creak(pos: { x: number; y: number; z: number }, vol: number) {
    const ctx = this.ctx!;
    const p = ctx.createPanner(); p.panningModel = "HRTF"; p.refDistance = 12; p.rolloffFactor = 0.9;
    p.positionX.value = pos.x; p.positionY.value = pos.y; p.positionZ.value = pos.z; p.connect(this.amb);
    const t = ctx.currentTime, dur = 1.2 + Math.random() * 2.2;
    const o = ctx.createOscillator(); o.type = "sawtooth";
    const base = 90 + Math.random() * 260;
    o.frequency.setValueAtTime(base, t); o.frequency.exponentialRampToValueAtTime(base * (0.35 + Math.random() * 0.5), t + dur);
    const lfo = ctx.createOscillator(); lfo.frequency.value = 9 + Math.random() * 18;
    const lg = ctx.createGain(); lg.gain.value = base * 0.12; lfo.connect(lg); lg.connect(o.frequency);
    const fl = ctx.createBiquadFilter(); fl.type = "lowpass"; fl.frequency.value = 900 + Math.random() * 900; fl.Q.value = 6;
    const gn = ctx.createGain(); gn.gain.setValueAtTime(0, t); gn.gain.linearRampToValueAtTime(vol, t + dur * 0.3); gn.gain.linearRampToValueAtTime(0, t + dur);
    o.connect(fl); fl.connect(gn); gn.connect(p); o.start(t); lfo.start(t); o.stop(t + dur + 0.1); lfo.stop(t + dur + 0.1);
  }

  engineFailBang() {
    if (!this.ctx || !this.enabled) return;
    this.burst({ type: "lowpass", freq: 380, q: 1.2, peak: 0.9, decay: 0.45 });
    this.burst({ type: "bandpass", freq: 1400, q: 2.2, peak: 0.55, decay: 0.22, when: 0.04 });
    this.tone(160, 42, 0.45, 0.35, this.sfx, "sawtooth");
  }

  planeCrashExplosion() {
    if (!this.ctx || !this.enabled) return;
    // Impacto pesado + metais rasgando ao meio + arrasto violento na neve
    this.burst({ type: "lowpass", freq: 220, q: 0.9, peak: 1.1, decay: 1.8 });
    this.burst({ type: "bandpass", freq: 980, q: 1.8, peak: 0.72, decay: 0.9, when: 0.05 });
    this.burst({ type: "highpass", freq: 1800, q: 0.7, peak: 0.42, decay: 1.4, when: 0.12 });
    this.tone(95, 24, 0.65, 1.25, this.sfx, "triangle");
    this.tone(420, 75, 0.3, 0.75, this.sfx, "sawtooth", 0.08);
  }

  sparkBuzz(dist = 20) {
    if (!this.ctx || !this.enabled || dist > 35) return;
    const g = 1 / (1 + dist * 0.2);
    this.burst({ type: "bandpass", freq: 3400, q: 4, peak: 0.12 * g, decay: 0.045 });
    this.tone(180, 120, 0.06 * g, 0.09, this.sfx, "sawtooth");
  }

  updateCutsceneEngines(active: boolean, rpmL: number, rpmR: number, dist: number, sputterL: number, muffle: number) {
    if (!this.ctx || !this.enabled || !this.planeGainL || !this.planeGainR || !this.planeOscL || !this.planeOscR || !this.planeFilter) return;
    const t = this.ctx.currentTime;
    const atten = active ? 1 / (1 + dist * 0.016) : 0;
    const cough = sputterL > 0 ? 0.55 + 0.45 * Math.sin(t * 28) : 1;
    this.planeGainL.gain.setTargetAtTime(active ? rpmL * 0.22 * atten * cough : 0, t, 0.06);
    this.planeGainR.gain.setTargetAtTime(active ? rpmR * 0.22 * atten : 0, t, 0.06);
    this.planeOscL.frequency.setTargetAtTime(Math.max(24, 28 + rpmL * 64 - sputterL * 14), t, 0.08);
    this.planeOscR.frequency.setTargetAtTime(Math.max(24, 29 + rpmR * 63), t, 0.08);
    this.planeFilter.frequency.setTargetAtTime((220 + (rpmL + rpmR) * 180) * (1 - muffle) + 120 * muffle, t, 0.08);
  }

  update(dt: number, a: AudioParams) {
    if (!this.ctx || !this.enabled) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const l = ctx.listener;
    if (l.positionX) {
      l.positionX.value = a.x; l.positionY.value = a.y; l.positionZ.value = a.z;
      const fx = -Math.sin(a.yaw) * Math.cos(a.pitch), fy = Math.sin(a.pitch), fz = -Math.cos(a.yaw) * Math.cos(a.pitch);
      l.forwardX.value = fx; l.forwardY.value = fy; l.forwardZ.value = fz; l.upX.value = 0; l.upY.value = 1; l.upZ.value = 0;
    }
    const sm = (p: AudioParam, v: number, tc = 0.35) => p.setTargetAtTime(v, t, tc);
    const sh = Math.max(0, Math.min(1, a.sheltered ?? 0));
    if (this.ambFilter) sm(this.ambFilter.frequency, 20000 * (1 - sh) + 230 * sh, 0.14);
    const outMuffle = 1 - sh * 0.65;
    const w = a.wind01, uw = a.underwater ? 0.25 : 1;
    sm(this.g.windLow.gain, (0.1 + 0.55 * w + 0.35 * a.storm + 0.14 * a.catabatic / 10) * uw * (1 - sh * 0.38));
    sm(this.f.windLow.frequency, 180 + 450 * w + 380 * a.gust + 30 * a.catabatic);
    sm(this.g.whistle.gain, (w * w * 0.18 + a.gust * 0.14 + a.storm * 0.12) * uw * outMuffle);
    sm(this.f.whistle.frequency, 650 + 1700 * w + 900 * a.gust + Math.sin(t * 0.7) * 150, 0.2);
    sm(this.g.hiss.gain, (a.storm * 0.2 + (a.snow > 0.3 ? a.snow * 0.04 : 0) + a.gust * 0.03) * uw * (1 - sh * 0.85));
    sm(this.g.drift.gain, Math.max(0, w - 0.25) * 0.12 * (a.temp < -2 ? 1 : 0.3) * uw * (1 - sh * 0.9));
    const coast = Math.exp(-Math.max(a.coastDist, 0) / 2600);
    sm(this.g.waves.gain, (0.04 + 0.5 * coast * (0.5 + 0.5 * w)) * (a.coastDist > -4000 ? 1 : 0) * outMuffle, 0.6);
    sm(this.f.waves.frequency, 380 + 300 * w);
    sm(this.g.glacier.gain, a.glacier * 0.12 * uw * outMuffle);
    const fireProx = (a.firePower ?? 0) * Math.exp(-Math.max(0, (a.fireDist ?? 999) - 4) / 26);
    sm(this.g.fireRoar.gain, fireProx * 0.28 * uw * (1 - sh * 0.5), 0.18);
    sm(this.f.fireRoar.frequency, 280 + 220 * fireProx + Math.sin(t * 9) * 55, 0.12);
    const nt = a.night * 0.05 * (1 - a.storm);
    this.drone.forEach((g, i) => sm(g.gain, nt * (i === 0 ? 1 : 0.5), 1.5));

    // estalos secos de fogo nos destroços próximos
    this.tCrackle -= dt;
    if (this.tCrackle <= 0 && fireProx > 0.04) {
      this.tCrackle = 0.09 + Math.random() * 0.28;
      this.burst({ type: "highpass", freq: 2400 + Math.random() * 2800, q: 2.2, peak: 0.14 * fireProx * uw * (1 - sh * 0.72), decay: 0.035 });
    }

    // eventos esparsos
    this.tCreak -= dt; this.tRumble -= dt; this.tWater -= dt; this.tBlip -= dt;
    const icy = a.glacier > 0.15 || a.nearLakeIce || a.onLakeIce;
    if (this.tCreak <= 0 && icy && a.temp < -6) {
      this.tCreak = 5 + Math.random() * 13;
      const ang = Math.random() * Math.PI * 2, dist = 18 + Math.random() * 140;
      const pos = { x: a.x + Math.cos(ang) * dist, y: a.y, z: a.z + Math.sin(ang) * dist };
      if (a.onLakeIce && Math.random() < 0.6) this.crackSound(0.5 + Math.random() * 0.5, pos); else this.creak(pos, 0.22 + 0.2 * Math.random());
    }
    if (this.tRumble <= 0) {
      this.tRumble = 25 + Math.random() * 40;
      if (a.glacier > 0.15 || a.mountain > 0.3) this.burst({ type: "lowpass", freq: 90, q: 1, peak: 0.55, attack: 1.2, decay: 4 + Math.random() * 3, dest: this.amb });
    }
    if (this.tWater <= 0 && a.onLakeIce) {
      this.tWater = 2.5 + Math.random() * 5;
      this.burst({ type: "lowpass", freq: 260 + Math.random() * 200, q: 3, peak: 0.12, attack: 0.3, decay: 1.3, dest: this.amb });
      this.tone(160 + Math.random() * 120, 60, 0.05, 1.1, this.amb);
    }
    if (this.tBlip <= 0) {
      this.tBlip = 5 + Math.random() * 12;
      if (a.night > 0.5 && a.storm < 0.4) this.tone(1800 + Math.random() * 1400, 1400, 0.012, 2.4, this.amb); // cristais de gelo no ar
    }
  }
}
