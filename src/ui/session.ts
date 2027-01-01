import type { AudioEngine } from '../audio/audio.ts';
import { assistAngle, ASSIST_CONE, KEY_CONE, type Assist } from '../core/assist.ts';
import { DT } from '../core/constants.ts';
import { canDash, createWorld, step } from '../core/sim.ts';
import type { GameEvent, RunConfig, World } from '../core/types.ts';
import type { Renderer } from '../render/renderer.ts';
import type { Device, RunInput } from './input.ts';

export const GHOST_EVERY = 12;
const cone = (d: Device): number => (d === 'keys' ? KEY_CONE : ASSIST_CONE);

export interface SessionOptions {
  cfg: RunConfig;
  renderer: Renderer;
  audio: AudioEngine;
  input: RunInput | null;
  assist: Assist;
  /** 1 is normal; practice can run slower. */
  speed?: number;
  ghost?: readonly number[] | null;
  /** Another source of dashes: a bot or a replay. */
  driver?: (w: World) => (number | null)[];
  onEvents?: (events: readonly GameEvent[], w: World) => void;
  onFrame?: (w: World) => void;
  ambient?: boolean;
  /** Show the run without sound (replays). */
  mute?: boolean;
}

/** One run on screen: steps the world at a fixed rate, and passes events to picture and sound. */
export class Session {
  readonly world: World;
  readonly o: SessionOptions;
  paused = false;
  speed: number;
  /** Positions sampled 10 times a second, for the ghost. */
  readonly path: number[] = [];
  private acc = 0;

  constructor(o: SessionOptions) {
    this.o = o;
    this.speed = o.speed ?? 1;
    this.world = createWorld(o.cfg);
    o.renderer.reset();
  }

  /** Advance by real seconds and draw. */
  frame(seconds: number): void {
    const { input, renderer } = this.o;
    const w = this.world;
    if (!this.paused) {
      const dt = Math.min(0.1, seconds);
      input?.poll(dt);
      this.acc += dt * this.speed;
      while (this.acc >= DT) {
        this.acc -= DT;
        this.tick();
      }
      renderer.update(dt, w);
      const p = w.players[0];
      if (!this.o.ambient && !this.o.mute) this.o.audio.mood(Math.max(...w.players.map((q) => q.chain)), w.scale < 1 && p.bullet > 0);
    }
    const g = this.o.ghost;
    const gi = Math.floor(Math.max(0, w.tick - 1) / GHOST_EVERY) * 2;
    renderer.draw(w, {
      alpha: this.paused ? 1 : this.acc / DT,
      ambient: this.o.ambient,
      ghost: g && gi + 1 < g.length ? { x: g[gi], y: g[gi + 1] } : null,
      aims: input?.players.map((c, i) => ({ angle: assistAngle(w, i, c.angle, this.o.assist, cone(c.device)), show: c.device !== 'touch' || c.dragging })),
    });
    this.o.onFrame?.(w);
  }

  tick(): void {
    const { input, driver, assist } = this.o;
    const w = this.world;
    if (w.over) return;
    let cmd: (number | null)[] = [];
    if (driver) cmd = driver(w);
    else if (input) {
      cmd = input.players.map((c, i) => {
        if (!input.wants(i) || !canDash(w, i)) return null;
        input.spend(i);
        return assistAngle(w, i, c.angle, assist, cone(c.device));
      });
    }
    step(w, cmd);
    if (w.tick % GHOST_EVERY === 1) this.path.push(Math.round(w.players[0].x), Math.round(w.players[0].y));
    if (w.events.length) {
      this.o.renderer.consume(w.events, w);
      if (!this.o.ambient && !this.o.mute) this.o.audio.events(w.events, w);
      this.o.onEvents?.(w.events, w);
    }
  }
}
