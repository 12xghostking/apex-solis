export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineGain: GainNode | null = null;
  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineSub: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private turboGain: GainNode | null = null;
  private turboOsc: OscillatorNode | null = null;
  private tireGain: GainNode | null = null;
  private tireFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private initialized = false;
  public muted = false;

  public unlock(): void {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    this.ctx = ctx;

    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : 0.42;
    master.connect(ctx.destination);
    this.masterGain = master;

    // Generate 2s white noise buffer
    const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;

    // --- Layered GT Engine Synth ---
    const engFilter = ctx.createBiquadFilter();
    engFilter.type = 'lowpass';
    engFilter.frequency.value = 420;
    engFilter.Q.value = 2.6;

    // Warm saturation waveshaper
    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      const x = (i / 128) - 1;
      curve[i] = Math.tanh(x * 2.4);
    }
    shaper.curve = curve;

    const engGain = ctx.createGain();
    engGain.gain.value = 0.0;

    const osc1 = ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc1.frequency.value = 78;

    const osc2 = ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.value = 156;

    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.value = 39;

    const g1 = ctx.createGain(); g1.gain.value = 0.36;
    const g2 = ctx.createGain(); g2.gain.value = 0.24;
    const g3 = ctx.createGain(); g3.gain.value = 0.42;

    osc1.connect(g1).connect(shaper);
    osc2.connect(g2).connect(shaper);
    sub.connect(g3).connect(shaper);
    shaper.connect(engFilter).connect(engGain).connect(master);

    osc1.start();
    osc2.start();
    sub.start();

    this.engineFilter = engFilter;
    this.engineGain = engGain;
    this.engineOsc1 = osc1;
    this.engineOsc2 = osc2;
    this.engineSub = sub;

    // --- Turbo / Nitro Whine ---
    const turboOsc = ctx.createOscillator();
    turboOsc.type = 'sine';
    turboOsc.frequency.value = 920;
    const turboGain = ctx.createGain();
    turboGain.gain.value = 0;
    turboOsc.connect(turboGain).connect(master);
    turboOsc.start();
    this.turboOsc = turboOsc;
    this.turboGain = turboGain;

    // --- Tire Screech ---
    const tireSrc = ctx.createBufferSource();
    tireSrc.buffer = buf;
    tireSrc.loop = true;
    const tireFilter = ctx.createBiquadFilter();
    tireFilter.type = 'bandpass';
    tireFilter.frequency.value = 1350;
    tireFilter.Q.value = 5.5;
    const tireGain = ctx.createGain();
    tireGain.gain.value = 0;
    tireSrc.connect(tireFilter).connect(tireGain).connect(master);
    tireSrc.start();
    this.tireFilter = tireFilter;
    this.tireGain = tireGain;

    // --- Wind / Road / Boost Whoosh ---
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = buf;
    windSrc.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'lowpass';
    windFilter.frequency.value = 340;
    const windGain = ctx.createGain();
    windGain.gain.value = 0;
    windSrc.connect(windFilter).connect(windGain).connect(master);
    windSrc.start();
    this.windFilter = windFilter;
    this.windGain = windGain;

    this.initialized = true;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.42, this.ctx.currentTime, 0.04);
    }
  }

  public update(params: {
    active: boolean;
    speedKmh: number;
    rpmNorm: number;
    throttle: number;
    driftAmount: number;
    offTrack: boolean;
    boosting: boolean;
    inTunnel: boolean;
  }): void {
    if (!this.initialized || !this.ctx) return;
    const t = this.ctx.currentTime;

    if (!params.active) {
      this.engineGain?.gain.setTargetAtTime(0, t, 0.1);
      this.turboGain?.gain.setTargetAtTime(0, t, 0.1);
      this.tireGain?.gain.setTargetAtTime(0, t, 0.1);
      this.windGain?.gain.setTargetAtTime(0, t, 0.1);
      return;
    }

    const baseFreq = 54 + params.rpmNorm * 145 + (params.boosting ? 24 : 0);
    this.engineOsc1?.frequency.setTargetAtTime(baseFreq, t, 0.03);
    this.engineOsc2?.frequency.setTargetAtTime(baseFreq * 1.995, t, 0.03);
    this.engineSub?.frequency.setTargetAtTime(baseFreq * 0.5, t, 0.03);

    const cutoff = 280 + params.rpmNorm * 1400 + params.throttle * 600 + (params.inTunnel ? 420 : 0);
    this.engineFilter?.frequency.setTargetAtTime(cutoff, t, 0.04);
    const engVol = 0.09 + params.throttle * 0.09 + params.rpmNorm * 0.06;
    this.engineGain?.gain.setTargetAtTime(engVol, t, 0.05);

    // Turbo whine rises with boost & high RPM
    const turboLevel = params.boosting ? 0.06 : Math.max(0, (params.rpmNorm - 0.65) * 0.045);
    this.turboOsc?.frequency.setTargetAtTime(980 + params.rpmNorm * 1250 + (params.boosting ? 450 : 0), t, 0.06);
    this.turboGain?.gain.setTargetAtTime(turboLevel, t, 0.05);

    // Tire screech / gravel rumble
    if (params.offTrack && params.speedKmh > 12) {
      this.tireFilter?.frequency.setTargetAtTime(220, t, 0.05);
      this.tireFilter?.Q.setTargetAtTime(0.8, t, 0.05);
      this.tireGain?.gain.setTargetAtTime(Math.min(0.18, params.speedKmh / 900), t, 0.05);
    } else {
      this.tireFilter?.frequency.setTargetAtTime(1280 + params.driftAmount * 360, t, 0.04);
      this.tireFilter?.Q.setTargetAtTime(5.2, t, 0.04);
      this.tireGain?.gain.setTargetAtTime(Math.min(0.16, params.driftAmount * 0.14), t, 0.04);
    }

    // Wind + nitro whoosh
    const spdNorm = Math.min(1, params.speedKmh / 290);
    this.windFilter?.frequency.setTargetAtTime(280 + spdNorm * 1200 + (params.boosting ? 900 : 0), t, 0.08);
    this.windGain?.gain.setTargetAtTime(spdNorm * 0.09 + (params.boosting ? 0.14 : 0), t, 0.06);
  }

  public playImpact(intensity: number): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;
    const vol = Math.min(0.35, 0.09 + intensity * 0.25);

    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(145, t);
    osc.frequency.exponentialRampToValueAtTime(38, t + 0.18);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
    osc.connect(g).connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.22);

    if (this.noiseBuffer) {
      const n = this.ctx.createBufferSource();
      n.buffer = this.noiseBuffer;
      const f = this.ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 1800;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(vol * 0.55, t);
      ng.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
      n.connect(f).connect(ng).connect(this.masterGain);
      n.start(t);
      n.stop(t + 0.16);
    }
  }

  /** Massive crunching Daytona-classic wreck boom + metallic screech! */
  public playCrashExplosion(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;

    const sub = this.ctx.createOscillator();
    sub.type = 'sawtooth';
    sub.frequency.setValueAtTime(115, t);
    sub.frequency.exponentialRampToValueAtTime(24, t + 0.52);
    const sg = this.ctx.createGain();
    sg.gain.setValueAtTime(0.38, t);
    sg.gain.exponentialRampToValueAtTime(0.001, t + 0.58);
    sub.connect(sg).connect(this.masterGain);
    sub.start(t);
    sub.stop(t + 0.6);

    if (this.noiseBuffer) {
      const n = this.ctx.createBufferSource();
      n.buffer = this.noiseBuffer;
      const f = this.ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.setValueAtTime(1450, t);
      f.frequency.exponentialRampToValueAtTime(420, t + 0.48);
      f.Q.value = 1.1;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.36, t);
      ng.gain.exponentialRampToValueAtTime(0.001, t + 0.52);
      n.connect(f).connect(ng).connect(this.masterGain);
      n.start(t);
      n.stop(t + 0.55);
    }
  }

  public playShiftPop(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const t = this.ctx.currentTime;
    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 480;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.14, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    n.connect(f).connect(g).connect(this.masterGain);
    n.start(t);
    n.stop(t + 0.11);
  }

  public playGearGrind(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(195, t);
    osc.frequency.linearRampToValueAtTime(132, t + 0.16);
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 820;
    f.Q.value = 3.5;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.18, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    osc.connect(f).connect(g).connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.24);
  }

  public playBoostBurst(tier: number): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;
    const base = tier >= 3 ? 660 : tier === 2 ? 520 : 400;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(base, t);
    osc.frequency.exponentialRampToValueAtTime(base * 2.1, t + 0.24);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.18, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.32);
    osc.connect(g).connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.34);
  }

  public playCountdownBeep(isGo: boolean): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = isGo ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(isGo ? 880 : 440, t);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.2, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + (isGo ? 0.45 : 0.22));
    osc.connect(g).connect(this.masterGain);
    osc.start(t);
    osc.stop(t + (isGo ? 0.48 : 0.25));
  }

  public playLapChime(isFinal: boolean): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;
    const notes = isFinal ? [523.25, 659.25, 783.99, 1046.5] : [523.25, 659.25, 783.99];
    notes.forEach((freq, i) => {
      const osc = this.ctx!.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t + i * 0.08);
      const g = this.ctx!.createGain();
      g.gain.setValueAtTime(0.14, t + i * 0.08);
      g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.08 + 0.32);
      osc.connect(g).connect(this.masterGain!);
      osc.start(t + i * 0.08);
      osc.stop(t + i * 0.08 + 0.35);
    });
  }

  public playVictoryFanfare(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;
    const chord = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    chord.forEach((freq, i) => {
      const osc = this.ctx!.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t + i * 0.09);
      const g = this.ctx!.createGain();
      g.gain.setValueAtTime(0.16, t + i * 0.09);
      g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.09 + 0.85);
      osc.connect(g).connect(this.masterGain!);
      osc.start(t + i * 0.09);
      osc.stop(t + i * 0.09 + 0.9);
    });
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.initialized = false;
  }
}
