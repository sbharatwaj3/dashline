import { assistAngle } from './assist.ts';
import { botInput, makeBot, type BotSkill } from './bot.ts';
import { TUNE } from './constants.ts';
import { angleDiff } from './geom.ts';
import { makeRng, next, type Rng } from './rng.ts';
import { canDash, createWorld, step } from './sim.ts';
import type { RunConfig, World } from './types.ts';

/** A person on a laptop trackpad: sees late, needs time to move the pointer, aims at where things were, and sometimes picks badly. */
export interface Human {
  /** Seconds from being able to dash to deciding, and its spread. */
  reaction: number;
  spread: number;
  /** Seconds to swing the pointer by one radian. */
  travel: number;
  /** Aim error in radians, one standard deviation. */
  aim: number;
  /** Chance to go for the nearest thing without looking where it lands. */
  greedy: number;
  /** Chance to look away for half a second. */
  lapse: number;
  sloppy: number;
}
export const NEWCOMER: Human = { reaction: 0.32, spread: 0.07, travel: 0.16, aim: 0.13, greedy: 0.45, lapse: 0.04, sloppy: 0.9 };
export const REGULAR: Human = { reaction: 0.26, spread: 0.045, travel: 0.12, aim: 0.08, greedy: 0.15, lapse: 0.015, sloppy: 0.5 };
export const SKILLED: Human = { reaction: 0.22, spread: 0.025, travel: 0.09, aim: 0.05, greedy: 0.02, lapse: 0.004, sloppy: 0.2 };

const gauss = (r: Rng): number => Math.sqrt(-2 * Math.log(next(r) + 1e-9)) * Math.cos(2 * Math.PI * next(r));

export interface Hand { who: Human; rng: Rng; eyes: ReturnType<typeof makeBot>; see: number; plan: { angle: number; t: number } | null; angle: number; could: boolean }
export const makeHand = (who: Human, seed: number): Hand => {
  const eyes: BotSkill = { reaction: 0, wobble: 0, sloppy: who.sloppy };
  return { who, rng: makeRng(seed ^ 0x4a11d), eyes: makeBot(eyes, seed), see: 0, plan: null, angle: 0, could: false };
};

/** The dash this person makes on this step, or null. Aim assist is on, as it is for every new player. */
export function handInput(h: Hand, w: World): number | null {
  const { who, rng } = h;
  if (!canDash(w)) { h.could = false; h.plan = null; return null; }
  if (!h.could) {
    h.could = true;
    h.see = Math.max(0.12, who.reaction + gauss(rng) * who.spread) + (next(rng) < who.lapse ? 0.5 : 0);
  }
  if ((h.see -= 1 / 120) > 0) return null;
  if (!h.plan) {
    const p = w.players[0];
    let a: number | null = null;
    if (next(rng) < who.greedy) {
      const near = w.enemies.map((e) => ({ e, d: Math.hypot(e.x - p.x, e.y - p.y) })).sort((x, y) => x.d - y.d)[0];
      if (near && near.d < TUNE.dashReach + 20) a = Math.atan2(near.e.y - p.y, near.e.x - p.x);
    }
    a ??= botInput(h.eyes, w);
    if (a === null) return null;
    h.plan = { angle: a, t: 0.09 + who.travel * Math.abs(angleDiff(h.angle, a)) };
  }
  if ((h.plan.t -= 1 / 120) > 0) return null;
  h.angle = h.plan.angle;
  h.plan = null;
  return assistAngle(w, 0, h.angle + gauss(rng) * who.aim, 'light');
}

export function runHuman(cfg: RunConfig, who: Human, seed: number, maxSeconds = 240): World {
  const w = createWorld(cfg);
  const h = makeHand(who, seed);
  while (!w.over && w.tick < maxSeconds * 120) step(w, [handInput(h, w)]);
  return w;
}
