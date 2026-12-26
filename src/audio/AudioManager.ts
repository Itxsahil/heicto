/**
 * All sound is synthesised at runtime with the Web Audio API, so every sound effect and note of music
 * is original and needs no licence. World sounds are positioned in 3D (HRTF panning) and share a
 * generated reverb.
 */

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export class AudioManager {
  ctx: AudioContext | null = null;
  master!: GainNode;
  music!: GainNode;
  sfx!: GainNode;
  private reverb!: ConvolverNode;
  private reverbSend!: GainNode;
  private noise!: AudioBuffer;
  private windGain: GainNode | null = null;
  private volumes = { master: 0.8, music: 0.6, sfx: 0.8 };

  /** Browsers only allow audio after a user gesture. Call this from a click or tap. */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === "suspended") void this.ctx.resume();
      return;
    }
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    const ctx = new Ctor();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.music = ctx.createGain();
    this.sfx = ctx.createGain();
    this.music.connect(this.master);
    this.sfx.connect(this.master);
    this.master.connect(ctx.destination);

    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this.makeImpulse(2.6, 2.8);
    this.reverbSend = ctx.createGain();
    this.reverbSend.gain.value = 0.25;
    this.reverbSend.connect(this.reverb);
    this.reverb.connect(this.master);

    this.applyVolumes();
    this.startWind();
  }

  setVolumes(master: number, music: number, sfx: number): void {
    this.volumes = { master, music, sfx };
    this.applyVolumes();
  }

  private applyVolumes(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.volumes.master, t, 0.05);
    this.music.gain.setTargetAtTime(this.volumes.music * 0.55, t, 0.05);
    this.sfx.gain.setTargetAtTime(this.volumes.sfx, t, 0.05);
  }

  private makeImpulse(seconds: number, decay: number): AudioBuffer {
    const ctx = this.ctx!;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return buf;
  }

  setListener(pos: Vec3, yaw: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const l = ctx.listener;
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    if (l.positionX) {
      l.positionX.value = pos.x;
      l.positionY.value = pos.y + 1.6;
      l.positionZ.value = pos.z;
      l.forwardX.value = fx;
      l.forwardY.value = 0;
      l.forwardZ.value = fz;
      l.upX.value = 0;
      l.upY.value = 1;
      l.upZ.value = 0;
    } else {
      l.setPosition(pos.x, pos.y + 1.6, pos.z);
      l.setOrientation(fx, 0, fz, 0, 1, 0);
    }
  }

  /** An output for one sound: panned in 3D if `pos` is given, plus a reverb send. */
  private out(pos?: Vec3, reverb = 0.3): AudioNode {
    const ctx = this.ctx!;
    const gain = ctx.createGain();
    if (pos) {
      const p = ctx.createPanner();
      p.panningModel = "HRTF";
      p.distanceModel = "inverse";
      p.refDistance = 3;
      p.maxDistance = 80;
      p.rolloffFactor = 1.2;
      p.positionX.value = pos.x;
      p.positionY.value = pos.y + 1;
      p.positionZ.value = pos.z;
      gain.connect(p);
      p.connect(this.sfx);
      if (reverb > 0) {
        const send = ctx.createGain();
        send.gain.value = reverb;
        p.connect(send);
        send.connect(this.reverbSend);
      }
    } else {
      gain.connect(this.sfx);
      if (reverb > 0) {
        const send = ctx.createGain();
        send.gain.value = reverb;
        gain.connect(send);
        send.connect(this.reverbSend);
      }
    }
    return gain;
  }

  private noiseBurst(dest: AudioNode, opts: { duration: number; type: BiquadFilterType; freq: number; freqEnd?: number; q?: number; gain: number; attack?: number; delay?: number }): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime + (opts.delay ?? 0);
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ctx.createBiquadFilter();
    f.type = opts.type;
    f.Q.value = opts.q ?? 1;
    f.frequency.setValueAtTime(opts.freq, t);
    if (opts.freqEnd) f.frequency.exponentialRampToValueAtTime(opts.freqEnd, t + opts.duration);
    const g = ctx.createGain();
    const a = opts.attack ?? 0.005;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(opts.gain, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + opts.duration);
    src.connect(f).connect(g).connect(dest);
    src.start(t, Math.random() * 1.5);
    src.stop(t + opts.duration + 0.05);
  }

  private tone(dest: AudioNode, opts: { type: OscillatorType; freq: number; freqEnd?: number; duration: number; gain: number; attack?: number; delay?: number; detune?: number }): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime + (opts.delay ?? 0);
    const o = ctx.createOscillator();
    o.type = opts.type;
    o.frequency.setValueAtTime(opts.freq, t);
    if (opts.freqEnd) o.frequency.exponentialRampToValueAtTime(opts.freqEnd, t + opts.duration);
    if (opts.detune) o.detune.value = opts.detune;
    const g = ctx.createGain();
    const a = opts.attack ?? 0.005;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(opts.gain, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + opts.duration);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + opts.duration + 0.05);
  }

  private startWind(): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = "bandpass";
    f.frequency.value = 420;
    f.Q.value = 0.6;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 220;
    lfo.connect(lfoGain).connect(f.frequency);
    const g = ctx.createGain();
    g.gain.value = 0.035;
    this.windGain = g;
    src.connect(f).connect(g).connect(this.sfx);
    src.start();
    lfo.start();
  }

  setWind(amount: number): void {
    if (this.windGain && this.ctx) this.windGain.gain.setTargetAtTime(0.035 * amount, this.ctx.currentTime, 1);
  }

  // ---------------------------------------------------------------- sound effects

  swing(pos: Vec3, heavy: boolean): void {
    if (!this.ctx) return;
    const o = this.out(pos, 0.15);
    this.noiseBurst(o, { duration: heavy ? 0.32 : 0.2, type: "bandpass", freq: heavy ? 500 : 900, freqEnd: heavy ? 1800 : 3200, q: 1.4, gain: heavy ? 0.5 : 0.35, attack: 0.03 });
  }

  hit(pos: Vec3, critical: boolean): void {
    if (!this.ctx) return;
    const o = this.out(pos, 0.25);
    this.tone(o, { type: "sine", freq: critical ? 120 : 160, freqEnd: 45, duration: 0.25, gain: critical ? 0.9 : 0.6 });
    this.noiseBurst(o, { duration: 0.12, type: "lowpass", freq: 2200, freqEnd: 400, gain: 0.5 });
    if (critical) this.tone(o, { type: "triangle", freq: 880, freqEnd: 660, duration: 0.5, gain: 0.25, delay: 0.02 });
  }

  block(pos: Vec3, broken: boolean): void {
    if (!this.ctx) return;
    const o = this.out(pos, 0.4);
    this.tone(o, { type: "square", freq: broken ? 330 : 1250, freqEnd: broken ? 160 : 1180, duration: broken ? 0.4 : 0.18, gain: 0.12 });
    this.tone(o, { type: "triangle", freq: 2480, duration: 0.3, gain: 0.1 });
    this.noiseBurst(o, { duration: 0.08, type: "highpass", freq: 3000, gain: 0.3 });
  }

  parry(pos: Vec3): void {
    if (!this.ctx) return;
    const o = this.out(pos, 0.6);
    for (const [f, d] of [[1760, 0.9], [2637, 0.7], [3520, 0.5]] as const) this.tone(o, { type: "sine", freq: f, duration: d, gain: 0.18 });
    this.noiseBurst(o, { duration: 0.1, type: "highpass", freq: 4000, gain: 0.4 });
  }

  footstep(pos: Vec3, running: boolean, surface: "grass" | "stone" | "water"): void {
    if (!this.ctx) return;
    const o = this.out(pos, surface === "stone" ? 0.3 : 0.05);
    if (surface === "water") this.noiseBurst(o, { duration: 0.18, type: "bandpass", freq: 1400, freqEnd: 600, q: 2, gain: running ? 0.25 : 0.15 });
    else if (surface === "stone") this.noiseBurst(o, { duration: 0.07, type: "bandpass", freq: 2200, q: 2.5, gain: running ? 0.2 : 0.12 });
    else this.noiseBurst(o, { duration: 0.11, type: "lowpass", freq: 900, freqEnd: 300, gain: running ? 0.22 : 0.13 });
  }

  dodge(pos: Vec3): void {
    if (!this.ctx) return;
    const o = this.out(pos, 0.05);
    this.noiseBurst(o, { duration: 0.35, type: "bandpass", freq: 300, freqEnd: 1200, q: 0.8, gain: 0.3, attack: 0.06 });
    this.noiseBurst(o, { duration: 0.12, type: "lowpass", freq: 500, gain: 0.25, delay: 0.4 });
  }

  flask(): void {
    if (!this.ctx) return;
    const o = this.out(undefined, 0.4);
    for (let i = 0; i < 3; i++) this.noiseBurst(o, { duration: 0.08, type: "bandpass", freq: 700 + i * 150, q: 5, gain: 0.2, delay: i * 0.09 });
    [523, 659, 784].forEach((f, i) => this.tone(o, { type: "sine", freq: f, duration: 1.2, gain: 0.08, delay: 0.3 + i * 0.06, attack: 0.1 }));
  }

  rest(): void {
    if (!this.ctx) return;
    const o = this.out(undefined, 0.9);
    this.noiseBurst(o, { duration: 1.6, type: "lowpass", freq: 300, freqEnd: 2500, gain: 0.25, attack: 0.4 });
    [196, 247, 294, 392].forEach((f, i) => this.tone(o, { type: "triangle", freq: f, duration: 3.5, gain: 0.07, attack: 0.6, delay: i * 0.15 }));
  }

  pickup(): void {
    if (!this.ctx) return;
    const o = this.out(undefined, 0.5);
    [880, 1175, 1568].forEach((f, i) => this.tone(o, { type: "sine", freq: f, duration: 0.5, gain: 0.1, delay: i * 0.07 }));
  }

  levelUp(): void {
    if (!this.ctx) return;
    const o = this.out(undefined, 0.8);
    [392, 523, 659, 784].forEach((f, i) => this.tone(o, { type: "triangle", freq: f, duration: 1.4, gain: 0.1, delay: i * 0.1, attack: 0.02 }));
  }

  ui(): void {
    if (!this.ctx) return;
    this.tone(this.out(undefined, 0), { type: "sine", freq: 660, freqEnd: 520, duration: 0.08, gain: 0.08 });
  }

  growl(pos: Vec3): void {
    if (!this.ctx) return;
    const o = this.out(pos, 0.3);
    this.tone(o, { type: "sawtooth", freq: 95 + Math.random() * 25, freqEnd: 70, duration: 0.7, gain: 0.12, attack: 0.08 });
    this.noiseBurst(o, { duration: 0.6, type: "bandpass", freq: 500, q: 3, gain: 0.15, attack: 0.1 });
  }

  roar(pos: Vec3): void {
    if (!this.ctx) return;
    const o = this.out(pos, 0.8);
    this.tone(o, { type: "sawtooth", freq: 70, freqEnd: 48, duration: 2.0, gain: 0.35, attack: 0.15 });
    this.tone(o, { type: "sawtooth", freq: 105, freqEnd: 72, duration: 1.8, gain: 0.2, attack: 0.2, detune: 12 });
    this.noiseBurst(o, { duration: 1.8, type: "bandpass", freq: 300, freqEnd: 900, q: 1.2, gain: 0.45, attack: 0.2 });
  }

  stomp(pos: Vec3): void {
    if (!this.ctx) return;
    const o = this.out(pos, 0.7);
    this.tone(o, { type: "sine", freq: 70, freqEnd: 28, duration: 0.9, gain: 1 });
    this.noiseBurst(o, { duration: 0.8, type: "lowpass", freq: 1200, freqEnd: 120, gain: 0.7 });
  }

  telegraph(pos: Vec3, kind: "light" | "heavy" | "area"): void {
    if (!this.ctx) return;
    // A short rising tell, so attacks can be heard coming as well as seen.
    const o = this.out(pos, 0.3);
    if (kind === "area") this.tone(o, { type: "sawtooth", freq: 60, freqEnd: 140, duration: 1.0, gain: 0.12, attack: 0.3 });
    else if (kind === "heavy") this.noiseBurst(o, { duration: 0.5, type: "bandpass", freq: 200, freqEnd: 700, q: 2, gain: 0.12, attack: 0.3 });
  }

  death(): void {
    if (!this.ctx) return;
    const o = this.out(undefined, 0.9);
    [220, 207.65, 174.61, 146.83].forEach((f, i) => this.tone(o, { type: "triangle", freq: f, duration: 2.6, gain: 0.1, delay: i * 0.35, attack: 0.05 }));
    this.tone(o, { type: "sine", freq: 55, duration: 3.5, gain: 0.3, attack: 0.1 });
  }

  victory(): void {
    if (!this.ctx) return;
    const o = this.out(undefined, 1);
    [261.63, 329.63, 392, 523.25, 659.25].forEach((f, i) => this.tone(o, { type: "triangle", freq: f, duration: 4, gain: 0.08, delay: i * 0.22, attack: 0.3 }));
  }
}
