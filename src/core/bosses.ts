import { TUNE } from './constants.ts';
import { clamp, TAU } from './geom.ts';
import { nearestPlayer, shoot } from './enemies.ts';
import { range } from './rng.ts';
import type { Boss, BossKind, SpawnKind, WeakPoint, World } from './types.ts';

export interface BossDef { name: string; r: number; points: number; rounds: number; reach: number; spin: number; speed: number; adds: SpawnKind[]; addEvery: number; tip: string }

export const BOSSES: Record<BossKind, BossDef> = {
  bulwark: { name: 'Bulwark', r: 58, points: 3, rounds: 4, reach: 96, spin: 0.45, speed: 30, adds: ['drifter', 'drifter', 'drifter'], addEvery: 3.4, tip: 'Three corners, four rounds. Slice the glowing number.' },
  pinwheel: { name: 'Pinwheel', r: 52, points: 5, rounds: 3, reach: 108, spin: 0.7, speed: 24, adds: ['drifter', 'drifter', 'splitter'], addEvery: 3.6, tip: 'It spins and spits orbs. Slice the orbs to stay up.' },
  lodestone: { name: 'Lodestone', r: 56, points: 6, rounds: 3, reach: 112, spin: -0.5, speed: 26, adds: ['drifter', 'splitter', 'drifter', 'charger'], addEvery: 3.6, tip: 'It bends your dash. Aim wide.' },
  axiom: { name: 'Axiom', r: 66, points: 8, rounds: 3, reach: 124, spin: 0.55, speed: 34, adds: ['drifter', 'drifter', 'splitter', 'drifter'], addEvery: 3.2, tip: 'Eight points, three times. After the first round it charges.' },
};

/** How far to hop around the rim between points. Later rounds use a different order. */
const HOPS: Record<BossKind, readonly number[]> = { bulwark: [1, 2, 1], pinwheel: [2, 1], lodestone: [1, 5], axiom: [3, 5] };

export function weakPoints(kind: BossKind, round: number): WeakPoint[] {
  const d = BOSSES[kind], hops = HOPS[kind], hop = hops[round % hops.length];
  return Array.from({ length: d.points }, (_, i) => ({ a: ((i * hop) % d.points) * (TAU / d.points), d: d.reach, r: 21 }));
}

export function makeBoss(w: World, kind: BossKind): Boss {
  const d = BOSSES[kind];
  const x = w.cfg.arena.w / 2, y = w.cfg.arena.h * 0.34;
  return { kind, x, y, px: x, py: y, r: d.r, angle: -Math.PI / 2, spin: d.spin, weak: weakPoints(kind, 0), next: 0, round: 0, rounds: d.rounds, timer: 3, addTimer: 1.2, state: 0, dirX: 0, dirY: 0, intro: INTRO, dead: false };
}
export const INTRO = 1.4;

export const weakPos = (b: Boss, i: number): { x: number; y: number } => {
  const p = b.weak[i];
  return { x: b.x + Math.cos(b.angle + p.a) * p.d, y: b.y + Math.sin(b.angle + p.a) * p.d };
};

export const isAngry = (b: Boss): boolean => b.round > 0;

export function updateBoss(w: World, b: Boss, dt: number, spawn: (kind: SpawnKind, x: number, y: number) => void): void {
  b.px = b.x;
  b.py = b.y;
  if (b.intro > 0) { b.intro -= dt; return; }
  const def = BOSSES[b.kind];
  const angry = isAngry(b);
  const fury = 1 + b.round * 0.35;
  b.angle += b.spin * fury * dt;
  b.timer -= dt;
  const p = nearestPlayer(w, b.x, b.y);
  let speed = def.speed * fury;
  if (p && b.state === 0) {
    const d = Math.hypot(p.x - b.x, p.y - b.y) || 1;
    b.dirX = (p.x - b.x) / d;
    b.dirY = (p.y - b.y) / d;
  }
  if (b.timer <= 0) {
    if (b.kind === 'bulwark') {
      b.spin = -b.spin;
      b.timer = 5;
    } else if (b.kind === 'pinwheel') {
      for (let i = 0; i < 5; i++) { const a = b.angle + Math.PI / 5 + (i * TAU) / 5; shoot(w, b.x + Math.cos(a) * (b.r + 8), b.y + Math.sin(a) * (b.r + 8), a, TUNE.orbSpeed); }
      b.timer = 3.2;
      if (range(w.rngState, 0, 1) < 0.35) b.spin = -b.spin;
    } else if (b.kind === 'lodestone') {
      b.spin = -b.spin;
      b.timer = 4;
    } else if (b.state === 0 && angry && b.kind === 'axiom') {
      b.state = 1; // wind up
      b.timer = 0.9;
      w.events.push({ type: 'windup', x: b.x, y: b.y });
    } else if (b.state === 1) {
      b.state = 2; // rush
      b.timer = 0.7;
    } else {
      b.state = 0;
      for (let i = 0; i < 6; i++) { const a = b.angle + (i * TAU) / 6; shoot(w, b.x + Math.cos(a) * (b.r + 8), b.y + Math.sin(a) * (b.r + 8), a, TUNE.orbSpeed * 0.95); }
      b.timer = angry ? 2.6 : 3.4;
    }
  }
  if (b.state === 1) speed = 0;
  if (b.state === 2) speed = 330;
  const pad = b.r + 92;
  const q = w.bounds;
  b.x = clamp(b.x + b.dirX * speed * dt, q.x + pad, q.x + q.w - pad);
  b.y = clamp(b.y + b.dirY * speed * dt, q.y + pad, q.y + q.h - pad);

  b.addTimer -= dt;
  // Keep enough small enemies around to refill the dash.
  const alive = w.enemies.length + w.pending.length;
  if ((b.addTimer <= 0 && alive < 9) || alive < 2) {
    for (const kind of def.adds) {
      const a = range(w.rngState, 0, TAU);
      const r = range(w.rngState, 190, 300);
      spawn(kind, b.x + Math.cos(a) * r, b.y + Math.sin(a) * r);
    }
    b.addTimer = def.addEvery * (angry ? 0.85 : 1);
  }
}
