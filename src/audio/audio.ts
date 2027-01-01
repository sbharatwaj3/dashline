import type { Medal } from '../core/scoring.ts';
import type { GameEvent, World } from '../core/types.ts';

/** Every sound is made here with oscillators and noise. There are no audio files. */

const BPM = 126;
const STEP = 60 / BPM / 4;
// Four bars in A minor: each entry is the bass note and the chord above it (MIDI numbers).
const BARS: readonly { bass: number; chord: readonly number[] }[] = [
  { bass: 33, chord: [57, 60, 64, 69] },
  { bass: 36, chord: [55, 60, 64, 67] },
  { bass: 31, chord: [55, 59, 62, 67] },
  { bass: 38, chord: [57, 62, 65, 69] },
];
const BASS_LINE = [0, -1, 0, 12, -1, 0, -1, 7, 0, -1, 0, 12, -1, 10, 12, -1];
const ARP_LINE = [0, 2, 1, 3, 2, 0, 3, 1, 0, 2, 3, 1, 2, 3, 1, 0];
const LEAD = [[12, 0], [10, 3], [7, 6], [5, 10], [7, 12]] as const;
const PENTA = [0, 3, 5, 7, 10];

const hz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);
/** The note for the Nth kill in a chain: climbs a scale for three octaves, then circles near the top. */
export function chainNote(chain: number): number {
  const i = chain < 16 ? chain - 1 : 11 + ((chain - 1) % 5);
  return 57 + 12 * Math.floor(i / 5) + PENTA[((i % 5) + 5) % 5];
}

type Kind = 'menu' | 'run' | 'boss';

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private sfx!: GainNode;
  private music!: GainNode;
  private tone!: BiquadFilterNode;
  private noise!: AudioBuffer;
  private kind: Kind | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private nextAt = 0;
  private stepNo = 0;
  private heat = 0;
  private hum: { stop: () => void } | null = null;
  private vol = { sound: 0.8, music: 0.6 };

  /** Browsers only allow sound after a tap or key press, so call this from one. */
  unlock(): void {
    if (!this.ctx) {
      const AC = globalThis.AudioContext;
      if (!AC) return;
      try {
        const ctx = new AC({ latencyHint: 'interactive' });
        const out = ctx.createDynamicsCompressor();
        out.threshold.value = -14;
        out.ratio.value = 5;
        out.connect(ctx.destination);
        this.sfx = ctx.createGain();
        this.sfx.connect(out);
        this.tone = ctx.createBiquadFilter();
        this.tone.type = 'lowpass';
        this.tone.frequency.value = 16_000;
        this.music = ctx.createGain();
        this.tone.connect(this.music);
        this.music.connect(out);
        this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
        const d = this.noise.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
        this.ctx = ctx;
        this.setVolumes(this.vol.sound, this.vol.music);
        if (this.kind) this.startClock();
      } catch { this.ctx = null; return; }
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => undefined);
  }

  setVolumes(sound: number, music: number): void {
    this.vol = { sound, music };
    if (!this.ctx) return;
    this.sfx.gain.setTargetAtTime(sound * 0.9, this.ctx.currentTime, 0.02);
    this.music.gain.setTargetAtTime(music * 0.5, this.ctx.currentTime, 0.05);
  }

  suspend(): void { if (this.ctx?.state === 'running') void this.ctx.suspend().catch(() => undefined); }
  resume(): void { if (this.ctx?.state === 'suspended') void this.ctx.resume().catch(() => undefined); }

  // ---------- music ----------

  play(kind: Kind): void {
    if (this.kind === kind) return;
    this.kind = kind;
    this.heat = 0;
    if (kind !== 'boss') this.stopHum();
    if (this.ctx) this.startClock();
  }

  private startClock(): void {
    if (this.timer || !this.ctx) return;
    this.nextAt = this.ctx.currentTime + 0.06;
    this.stepNo = 0;
    this.timer = setInterval(() => this.schedule(), 25);
  }

  /** Called every frame: the track fills in with the chain and goes under water in bullet time. */
  mood(chain: number, slow: boolean): void {
    this.heat += (Math.min(1, chain / 24) - this.heat) * 0.05;
    if (this.ctx) this.tone.frequency.setTargetAtTime(slow ? 520 : 9000 + this.heat * 8000, this.ctx.currentTime, slow ? 0.03 : 0.06);
  }

  private schedule(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    if (this.nextAt < ctx.currentTime - 0.2) this.nextAt = ctx.currentTime + 0.05;
    while (this.nextAt < ctx.currentTime + 0.12) {
      this.beat(this.stepNo, this.nextAt);
      this.nextAt += STEP;
      this.stepNo++;
    }
  }

  private beat(n: number, t: number): void {
    if (this.vol.music <= 0) return;
    const s = n % 16, bar = BARS[Math.floor(n / 16) % 4], h = this.heat, menu = this.kind === 'menu', boss = this.kind === 'boss';
    const out = this.tone;
    if (menu) {
      if (s === 0) for (const m of bar.chord) this.note(out, 'triangle', hz(m), t, STEP * 15, 0.05, 0.4);
      if (s % 4 === 2) this.note(out, 'sine', hz(bar.chord[(n >> 2) % 4] + 12), t, 0.5, 0.06, 0.01);
      if (s === 0 || s === 10) this.note(out, 'sine', hz(bar.bass + 12), t, 0.5, 0.2, 0.02);
      return;
    }
    if (s % 4 === 0) this.kick(out, t, 0.75);
    const b = BASS_LINE[s];
    if (b >= 0) this.note(out, 'sawtooth', hz(bar.bass + b + (h > 0.7 ? 12 : 0)), t, STEP * 0.9, 0.13 + h * 0.07, 0.004, 320 + h * 1500);
    if (s % 4 === 2 && h > 0.08) this.hiss(out, t, 0.05, 8500, 0.1 + h * 0.1);
    if (h > 0.25 && s % 2 === 1) this.hiss(out, t, 0.025, 10_500, 0.05 + h * 0.06);
    if ((s === 4 || s === 12) && h > 0.15) { this.hiss(out, t, 0.14, 1900, 0.22); this.note(out, 'triangle', 190, t, 0.08, 0.16, 0.001); }
    if (h > 0.33 || boss) this.note(out, 'square', hz(bar.chord[ARP_LINE[s]] + 12), t, STEP * 0.7, 0.025 + h * 0.035, 0.002, 1400 + h * 3500);
    if (h > 0.6) for (const [deg, at] of LEAD) if (at === s && Math.floor(n / 16) % 2 === 0) this.note(out, 'sawtooth', hz(bar.chord[0] + 12 + deg), t, STEP * 2.6, 0.05, 0.01, 3200);
    if (h > 0.45 && s === 0) for (const m of bar.chord) this.note(out, 'sawtooth', hz(m), t, STEP * 14, 0.018, 0.08, 1500);
    if (boss && s % 8 === 6) this.note(out, 'sawtooth', hz(bar.bass + 1), t, STEP * 2, 0.12, 0.01, 500);
  }

  // ---------- building blocks ----------

  private note(out: AudioNode, type: OscillatorType, f: number, t: number, len: number, vol: number, attack = 0.003, cut = 0, to = 0): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (to) o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + len);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(attack + 0.01, len));
    if (cut) { const q = ctx.createBiquadFilter(); q.type = 'lowpass'; q.frequency.value = cut; o.connect(q); q.connect(g); } else o.connect(g);
    g.connect(out);
    o.start(t);
    o.stop(t + len + 0.03);
  }
  private hiss(out: AudioNode, t: number, len: number, f: number, vol: number, to = 0, q = 0.8): void {
    const ctx = this.ctx!;
    const s = ctx.createBufferSource(), b = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = this.noise;
    b.type = 'bandpass';
    b.Q.value = q;
    b.frequency.setValueAtTime(f, t);
    if (to) b.frequency.exponentialRampToValueAtTime(to, t + len);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    s.connect(b); b.connect(g); g.connect(out);
    s.start(t, Math.random() * 0.5, len + 0.02);
  }
  private kick(out: AudioNode, t: number, vol: number, from = 130, to = 42, len = 0.22): void {
    this.note(out, 'sine', from, t, len, vol, 0.002, 0, to);
  }

  // ---------- game sounds ----------

  /** Play the sounds for one step's events. */
  events(events: readonly GameEvent[], w: World): void {
    if (!this.ctx || this.ctx.state !== 'running') {
      for (const e of events) { if (e.type === 'bossIn') this.kind = 'boss'; if (e.type === 'bossDead') this.kind = 'run'; }
      return;
    }
    const t = this.ctx.currentTime, out = this.sfx;
    for (const e of events) {
      switch (e.type) {
        case 'dash': this.hiss(out, t, 0.15, 700, 0.32, 3600, 1.4); break;
        case 'kill': {
          const c = e.chain;
          this.hiss(out, t, 0.11, 5200, 0.3, 2600);
          for (let i = 0; i < 3; i++) this.note(out, 'triangle', 2200 + Math.random() * 3200, t + i * 0.012, 0.09, 0.05, 0.001);
          this.kick(out, t, 0.7, 120 + Math.min(90, c * 3), 46 + Math.min(30, c), 0.2);
          this.note(out, 'square', hz(chainNote(c)), t, 0.2, 0.09, 0.002, 2400 + c * 60);
          this.note(out, 'sine', hz(chainNote(c) + 12), t, 0.28, 0.1, 0.002);
          break;
        }
        case 'weak': this.kick(out, t, 0.9, 200, 40, 0.34); this.hiss(out, t, 0.25, 3000, 0.35, 700); for (const d of [0, 7, 12]) this.note(out, 'square', hz(chainNote(e.chain) + d), t + d * 0.006, 0.34, 0.07, 0.002, 3000); break;
        case 'slice': this.note(out, 'sine', 1500, t, 0.14, 0.16, 0.002, 0, 2600); break;
        case 'multi': for (let i = 0; i < Math.min(5, e.n); i++) this.note(out, 'triangle', hz(69 + PENTA[i % 5] + 12), t + 0.05 + i * 0.045, 0.16, 0.11); break;
        case 'block': for (const f of [410, 617, 893]) this.note(out, 'square', f, t, 0.16, 0.08, 0.001, 2600); this.hiss(out, t, 0.08, 2400, 0.25); break;
        case 'pad': this.note(out, 'sine', 240, t, 0.22, 0.3, 0.002, 0, 720); break;
        case 'land': if (!e.hit) this.note(out, 'sine', 120, t, 0.12, 0.2, 0.002, 0, 70); break;
        case 'grounded': if (e.chain >= 3) this.note(out, 'triangle', 300, t, 0.3, 0.14, 0.004, 0, 110); break;
        case 'ready': this.note(out, 'sine', 880, t, 0.07, 0.08); break;
        case 'shieldEarned': [0, 4, 7, 12].forEach((d, i) => this.note(out, 'triangle', hz(69 + d), t + i * 0.07, 0.3, 0.16)); break;
        case 'shieldUsed': this.kick(out, t, 1, 260, 32, 0.5); this.hiss(out, t, 0.45, 900, 0.5, 200); break;
        case 'windup': this.note(out, 'sawtooth', 180, t, 0.35, 0.05, 0.05, 1200, 420); break;
        case 'shoot': this.note(out, 'sine', 620, t, 0.16, 0.1, 0.002, 0, 210); break;
        case 'tag': this.kick(out, t, 1, 240, 50, 0.3); this.note(out, 'square', 660, t, 0.25, 0.1, 0.002, 2000, 220); break;
        case 'death': this.hiss(out, t, 0.6, 1800, 0.5, 120); this.note(out, 'sawtooth', 320, t, 0.8, 0.2, 0.004, 1600, 40); break;
        case 'bossIn': this.kind = 'boss'; this.startHum(); this.kick(out, t, 1, 90, 28, 0.9); break;
        case 'bossRound': this.kick(out, t, 1, 160, 30, 0.6); this.hiss(out, t, 0.5, 1600, 0.45, 150); break;
        case 'bossDead': this.stopHum(); this.kind = 'run'; this.hiss(out, t, 1, 2500, 0.6, 90); this.kick(out, t, 1, 200, 24, 1); break;
        case 'over': this.stopHum(); if (e.reason !== 'dead') [0, 3, 7, 12].forEach((d, i) => this.note(out, 'triangle', hz(69 + d), t + i * 0.09, 0.5, 0.15)); break;
        default: break;
      }
    }
    if (w.over) this.stopHum();
  }

  /** A low, uneasy hum for as long as a boss is around. */
  private startHum(): void {
    if (this.hum || !this.ctx) return;
    const ctx = this.ctx;
    const g = ctx.createGain(), f = ctx.createBiquadFilter(), lfo = ctx.createOscillator(), depth = ctx.createGain();
    f.type = 'lowpass';
    f.frequency.value = 240;
    g.gain.setValueAtTime(0.0001, ctx.currentTime);
    g.gain.linearRampToValueAtTime(0.16, ctx.currentTime + 1.2);
    lfo.frequency.value = 0.7;
    depth.gain.value = 110;
    lfo.connect(depth);
    depth.connect(f.frequency);
    const os = [55, 55.7, 82.1].map((v) => { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = v; o.connect(f); o.start(); return o; });
    f.connect(g);
    g.connect(this.sfx);
    lfo.start();
    this.hum = { stop: () => { const t = ctx.currentTime; g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(0.0001, t, 0.12); for (const o of [...os, lfo]) o.stop(t + 0.7); } };
  }
  stopHum(): void { this.hum?.stop(); this.hum = null; }

  // ---------- menu sounds ----------

  ui(kind: 'tap' | 'back' | 'move' | 'count' | 'go' | 'good'): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime, o = this.sfx;
    if (kind === 'tap') { this.note(o, 'triangle', 520, t, 0.09, 0.16, 0.002, 0, 880); this.hiss(o, t, 0.05, 4200, 0.08); }
    else if (kind === 'back') this.note(o, 'triangle', 560, t, 0.1, 0.13, 0.002, 0, 330);
    else if (kind === 'move') this.note(o, 'sine', 760, t, 0.035, 0.05);
    else if (kind === 'count') this.note(o, 'square', 440, t, 0.12, 0.09, 0.002, 1800);
    else if (kind === 'go') this.note(o, 'square', 880, t, 0.3, 0.1, 0.002, 2600);
    else [0, 7, 12].forEach((d, i) => this.note(o, 'triangle', hz(72 + d), t + i * 0.06, 0.22, 0.13));
  }

  medal(m: Medal): void {
    if (!this.ctx || this.ctx.state !== 'running' || m === 'none') return;
    const t = this.ctx.currentTime;
    const tune = { bronze: [0, 7], silver: [0, 4, 7], gold: [0, 4, 7, 12], unbroken: [0, 4, 7, 12, 16, 19, 24] }[m];
    this.kick(this.sfx, t, 0.9, 170, 40, 0.4);
    tune.forEach((d, i) => { this.note(this.sfx, 'triangle', hz(69 + d), t + i * 0.085, 0.6, 0.17); this.note(this.sfx, 'square', hz(81 + d), t + i * 0.085, 0.3, 0.035, 0.002, 4000); });
  }
}
