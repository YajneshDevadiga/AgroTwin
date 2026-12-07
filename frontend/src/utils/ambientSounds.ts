/**
 * Optional, zero-asset procedural Web Audio nature soundscape for AgroTwin 3D farm surroundings.
 * Strictly user-initiated (never auto-plays) and responds smoothly to live wind & rain intensity.
 */
class AmbientNatureAudioController {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private rainFilter: BiquadFilterNode | null = null;
  private rainGain: GainNode | null = null;
  private chirpTimer: number | null = null;
  private active = false;
  private isDaylight = true;

  public start(windSpeedKmh = 10, rainIntensityMm = 0, isDaylight = true): void {
    if (this.active) {
      this.update(windSpeedKmh, rainIntensityMm, isDaylight);
      return;
    }
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    this.ctx = ctx;
    this.isDaylight = isDaylight;

    const master = ctx.createGain();
    master.gain.setValueAtTime(0.001, ctx.currentTime);
    master.gain.exponentialRampToValueAtTime(0.28, ctx.currentTime + 0.8);
    master.connect(ctx.destination);
    this.masterGain = master;

    // 2-second seamless noise buffer for wind + rain texture
    const bufferSize = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      data[i] = (lastOut + 0.04 * white) / 1.04;
      lastOut = data[i];
      data[i] *= 2.8;
    }

    // Wind breeze channel
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = buffer;
    windSrc.loop = true;
    const wFilter = ctx.createBiquadFilter();
    wFilter.type = 'bandpass';
    wFilter.Q.value = 1.6;
    const wGain = ctx.createGain();
    windSrc.connect(wFilter);
    wFilter.connect(wGain);
    wGain.connect(master);
    windSrc.start();
    this.windFilter = wFilter;
    this.windGain = wGain;

    // Rain patter channel
    const rainSrc = ctx.createBufferSource();
    rainSrc.buffer = buffer;
    rainSrc.loop = true;
    const rFilter = ctx.createBiquadFilter();
    rFilter.type = 'highpass';
    rFilter.frequency.value = 1400;
    const rGain = ctx.createGain();
    rainSrc.connect(rFilter);
    rFilter.connect(rGain);
    rGain.connect(master);
    rainSrc.start();
    this.rainFilter = rFilter;
    this.rainGain = rGain;

    this.active = true;
    this.update(windSpeedKmh, rainIntensityMm, isDaylight);

    // Subtle occasional distant bird chirp during dry daylight
    this.chirpTimer = window.setInterval(() => {
      if (!this.active || !this.ctx || !this.masterGain || !this.isDaylight) return;
      if ((this.rainGain?.gain.value ?? 0) > 0.06 || Math.random() > 0.42) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      const baseFreq = 2400 + Math.random() * 950;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(baseFreq, now);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.32, now + 0.07);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.92, now + 0.14);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(0.035, now + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.18);
    }, 3400);
  }

  public update(windSpeedKmh: number, rainIntensityMm: number, isDaylight: boolean): void {
    this.isDaylight = isDaylight;
    if (!this.active || !this.ctx || !this.windFilter || !this.windGain || !this.rainGain) return;
    const now = this.ctx.currentTime;
    const windNorm = Math.max(0.05, Math.min(1, windSpeedKmh / 40));
    this.windFilter.frequency.setTargetAtTime(220 + windNorm * 580, now, 0.3);
    this.windGain.gain.setTargetAtTime(0.08 + windNorm * 0.38, now, 0.3);

    const rainNorm = rainIntensityMm > 0.2 ? Math.min(1, rainIntensityMm / 12) : 0;
    this.rainFilter?.frequency.setTargetAtTime(1100 + rainNorm * 1400, now, 0.3);
    this.rainGain.gain.setTargetAtTime(rainNorm * 0.42, now, 0.3);
  }

  public playMechanicalActivation(): void {
    if (!this.active || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(840, now + 0.14);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.08, now + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.24);
  }

  public playHydraulicLift(durationSec = 2.6): void {
    if (!this.active || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(72, now);
    osc.frequency.linearRampToValueAtTime(106, now + durationSec * 0.45);
    osc.frequency.linearRampToValueAtTime(68, now + durationSec);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(190, now);

    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.045, now + 0.35);
    g.gain.setValueAtTime(0.042, now + Math.max(0.4, durationSec - 0.55));
    g.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    osc.connect(filter);
    filter.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + durationSec + 0.05);
  }

  public playMechanicalLock(): void {
    if (!this.active || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(175, now);
    osc.frequency.exponentialRampToValueAtTime(64, now + 0.11);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.11, now + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  public stop(): void {
    this.active = false;
    if (this.chirpTimer !== null) {
      window.clearInterval(this.chirpTimer);
      this.chirpTimer = null;
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.masterGain = null;
    this.windFilter = null;
    this.windGain = null;
    this.rainFilter = null;
    this.rainGain = null;
  }
}

export const ambientNatureAudio = new AmbientNatureAudioController();
