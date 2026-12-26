import type { AudioManager } from "./AudioManager";

export type MusicMood = "silent" | "title" | "explore" | "sanctuary" | "boss" | "boss2" | "victory";

const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

/** Chord progressions as MIDI notes. D dorian for exploring, D minor/phrygian colour for the King. */
const EXPLORE_CHORDS = [
  [50, 57, 62, 65],
  [46, 53, 58, 62],
  [48, 55, 60, 64],
  [45, 52, 57, 60],
];
const SANCTUARY_CHORDS = [
  [50, 57, 62, 66],
  [43, 50, 59, 62],
  [47, 54, 59, 62],
  [45, 52, 57, 61],
];
const BOSS_CHORDS = [
  [38, 45, 50, 53],
  [39, 46, 51, 55],
  [38, 45, 50, 53],
  [36, 43, 48, 51],
];
const PENTATONIC = [62, 65, 67, 69, 72, 74, 77, 79];

/**
 * Generative score. A look-ahead scheduler queues notes slightly ahead of time on the audio clock,
 * so timing stays tight even when the game's frame rate dips.
 */
export class Music {
  mood: MusicMood = "silent";
  private timer: number | null = null;
  private nextBar = 0;
  private bar = 0;
  private bus: GainNode | null = null;

  constructor(private audio: AudioManager) {}

  setMood(mood: MusicMood): void {
    if (mood === this.mood) return;
    this.mood = mood;
    const ctx = this.audio.ctx;
    if (!ctx) return;
    // Fade out the old bus, start a fresh one.
    if (this.bus) {
      const old = this.bus;
      old.gain.setTargetAtTime(0, ctx.currentTime, 0.8);
      setTimeout(() => old.disconnect(), 4000);
    }
    this.bus = ctx.createGain();
    this.bus.gain.value = 0;
    this.bus.gain.setTargetAtTime(1, ctx.currentTime + 0.2, 1.2);
    this.bus.connect(this.audio.music);
    this.bar = 0;
    this.nextBar = ctx.currentTime + 0.3;
    if (this.timer === null) this.timer = window.setInterval(() => this.schedule(), 100);
  }

  stop(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }

  private get barLength(): number {
    switch (this.mood) {
      case "boss":
        return 2.0;
      case "boss2":
        return 1.6;
      case "victory":
        return 4;
      default:
        return 4.8;
    }
  }

  private schedule(): void {
    const ctx = this.audio.ctx;
    if (!ctx || !this.bus || this.mood === "silent") return;
    while (this.nextBar < ctx.currentTime + 0.6) {
      this.playBar(this.nextBar, this.bar);
      this.nextBar += this.barLength;
      this.bar++;
    }
  }

  private note(type: OscillatorType, freq: number, start: number, dur: number, gain: number, attack: number, release = dur * 0.6, detune = 0): void {
    const ctx = this.audio.ctx!;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    o.detune.value = detune;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(gain, start + attack);
    g.gain.setValueAtTime(gain, start + Math.max(attack, dur - release));
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    const f = ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = type === "sawtooth" ? 1400 : 4000;
    o.connect(f).connect(g).connect(this.bus!);
    o.start(start);
    o.stop(start + dur + 0.05);
  }

  /** A soft, piano-like pluck: sine plus a quiet octave, fast attack, long decay. */
  private pluck(freq: number, start: number, gain: number): void {
    this.note("sine", freq, start, 2.4, gain, 0.008, 2.3);
    this.note("triangle", freq * 2, start, 1.2, gain * 0.25, 0.005, 1.15);
  }

  private drum(start: number, gain: number, low = true): void {
    const ctx = this.audio.ctx!;
    const o = ctx.createOscillator();
    o.type = "sine";
    o.frequency.setValueAtTime(low ? 110 : 220, start);
    o.frequency.exponentialRampToValueAtTime(low ? 38 : 90, start + 0.3);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, start);
    g.gain.exponentialRampToValueAtTime(0.0001, start + 0.45);
    o.connect(g).connect(this.bus!);
    o.start(start);
    o.stop(start + 0.5);
  }

  private playBar(t: number, bar: number): void {
    const L = this.barLength;
    switch (this.mood) {
      case "title":
      case "explore": {
        const chord = EXPLORE_CHORDS[bar % EXPLORE_CHORDS.length];
        // Slow string-like pad.
        for (const n of chord) this.note("triangle", midi(n), t, L + 0.8, 0.045, 1.6, 1.8, (Math.random() - 0.5) * 8);
        this.note("sine", midi(chord[0] - 12), t, L + 0.5, 0.07, 1.2);
        // Sparse melody: a few plucks, more often in the title mood.
        const notes = this.mood === "title" ? 4 : 3;
        for (let i = 0; i < notes; i++) {
          if (Math.random() < 0.35) continue;
          const n = PENTATONIC[Math.floor(Math.random() * PENTATONIC.length)];
          this.pluck(midi(n), t + (i * L) / notes + Math.random() * 0.2, 0.05);
        }
        break;
      }
      case "sanctuary": {
        const chord = SANCTUARY_CHORDS[bar % SANCTUARY_CHORDS.length];
        chord.forEach((n, i) => this.pluck(midi(n + 12), t + i * 0.35, 0.05));
        for (const n of chord) this.note("sine", midi(n), t, L + 1, 0.03, 2, 2);
        break;
      }
      case "boss":
      case "boss2": {
        const chord = BOSS_CHORDS[bar % BOSS_CHORDS.length];
        const intense = this.mood === "boss2";
        // Brass-like pad.
        for (const n of chord) this.note("sawtooth", midi(n + 12), t, L, intense ? 0.04 : 0.03, 0.25, 0.4, (Math.random() - 0.5) * 10);
        // Driving low ostinato in eighths.
        const steps = 8;
        for (let i = 0; i < steps; i++) {
          const n = i % 4 === 3 ? chord[1] : chord[0];
          this.note("sawtooth", midi(n), t + (i * L) / steps, L / steps * 0.9, intense ? 0.08 : 0.06, 0.01, 0.1);
        }
        // War drums.
        for (let i = 0; i < 4; i++) this.drum(t + (i * L) / 4, i % 2 === 0 ? 0.7 : 0.4, i % 2 === 0);
        if (intense) for (let i = 0; i < 4; i++) this.drum(t + ((i + 0.5) * L) / 4, 0.25, false);
        // A choir-like high line on the downbeat.
        this.note("triangle", midi(chord[2] + 24), t, L, intense ? 0.03 : 0.02, 0.4, 0.5);
        break;
      }
      case "victory": {
        const chord = [50, 54, 57, 62, 66];
        chord.forEach((n, i) => this.pluck(midi(n + 12), t + i * 0.25, 0.06));
        for (const n of chord) this.note("triangle", midi(n), t, L, 0.035, 1.2, 1.5);
        if (bar >= 1) this.mood = "explore";
        break;
      }
      case "silent":
        break;
    }
  }
}
