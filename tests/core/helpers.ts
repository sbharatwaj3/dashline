import { makeArena } from '../../src/core/arena.ts';
import { RADIUS } from '../../src/core/constants.ts';
import { makeEnemy } from '../../src/core/enemies.ts';
import { makeRng, next } from '../../src/core/rng.ts';
import { createWorld, step } from '../../src/core/sim.ts';
import type { Enemy, EnemyKind, GameEvent, RunConfig, Twist, World } from '../../src/core/types.ts';

/** An empty arena with no waves, so each test places exactly what it needs. */
export function lab(over: Partial<RunConfig> = {}, twists: Twist[] = []): World {
  const arena = makeArena(makeRng(1), 'open', twists);
  const w = createWorld({ mode: 'endless', seed: 1, arena, waves: null, duration: null, goal: null, bosses: [], bullet: 0.7, invincible: false, players: 1, ...over });
  w.players[0].iframes = 0;
  w.players[0].spare = 0;
  return w;
}

/** Put an enemy down. It is harmful straight away unless told otherwise. */
export function put(w: World, kind: EnemyKind, x: number, y: number, over: Partial<Enemy> = {}): Enemy {
  const e = makeEnemy(w, kind, x, y);
  Object.assign(e, { harmless: 0, r: RADIUS[kind] }, over);
  w.enemies.push(e);
  return e;
}

/** Step n times, collecting events. The first step may carry a dash. */
export function run(w: World, n: number, angle: number | null = null): GameEvent[] {
  const all: GameEvent[] = [];
  for (let i = 0; i < n; i++) { step(w, [i === 0 ? angle : null]); all.push(...w.events); }
  return all;
}
/** Dash and wait for the landing. */
export function dash(w: World, angle: number, id = 0): GameEvent[] {
  const all: GameEvent[] = [];
  for (let i = 0; i < 200; i++) {
    const cmd: (number | null)[] = [null, null];
    if (i === 0) cmd[id] = angle;
    step(w, cmd);
    all.push(...w.events);
    if (i > 0 && !w.players[id].dashing) break;
  }
  while (w.hitstop > 0 && !w.over) step(w);
  return all;
}
export const of = <T extends GameEvent['type']>(ev: GameEvent[], type: T): Extract<GameEvent, { type: T }>[] => ev.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);

/** A player who mashes random directions, for property tests. */
export function masher(seed: number, rate = 0.2): (w: World) => (number | null)[] {
  const r = makeRng(seed);
  return (w) => w.players.map(() => (next(r) < rate ? next(r) * Math.PI * 2 : null));
}
