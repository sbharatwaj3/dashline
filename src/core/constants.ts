import type { EnemyKind, SpawnKind } from './types.ts';

/** The game always moves in steps of this many real seconds. */
export const DT = 1 / 120;
export const ARENA_W = 1200;
export const ARENA_H = 800;
export const RUN_SECONDS = 90;

/** Every number that decides how a dash feels. Distances are arena units, times are seconds. */
export const TUNE = {
  playerR: 11,
  dashReach: 250,
  dashSpeed: 2100,
  /** Generous slice radius: a near graze still counts as a hit. */
  hitR: 23,
  recharge: 0.6,
  /** Real seconds of slow motion after a slicing dash. */
  bulletMax: 0.6,
  /** Game seconds you keep floating once slow motion runs out. */
  hover: 0.55,
  hitstop: 0.045,
  hitstopMax: 0.085,
  landGrace: 0.14,
  friction: 9,
  driftFriction: 0.9,
  driftSpeed: 230,
  /** Fresh halves of a splitter slip past the dash that made them. */
  shardSlip: 0.16,
  /** Spare lives at the start, and the most you can hold. Every `mendChain` slices in one chain wins one back. */
  spares: 2,
  mendChain: 15,
  spawnWarn: 0.75,
  spawnClear: 175,
  closeCall: 30,
  magnetRange: 230,
  magnetPull: 0.0062,
  orbSpeed: 125,
  orbR: 9,
  shrinkTo: 0.62,
} as const;

/** How slow time gets, from the bullet time strength setting (0 to 1). */
export const bulletScale = (strength: number): number => (strength <= 0 ? 1 : 0.42 - 0.3 * Math.min(1, strength));

export const RADIUS: Record<EnemyKind, number> = { drifter: 16, shard: 11, splitter: 20, shield: 20, charger: 17, turret: 19, magnet: 19, elite: 30 };
export const SPEED: Record<EnemyKind, number> = { drifter: 66, shard: 96, splitter: 54, shield: 50, charger: 62, turret: 0, magnet: 32, elite: 44 };
export const COST: Record<SpawnKind, number> = { drifter: 1, splitter: 1.7, charger: 1.9, shield: 2, turret: 2, magnet: 2, elite: 3.4 };

export const CHARGE = { range: 330, windup: 0.8, lock: 0.25, speed: 620, rush: 0.5, rest: 1 } as const;
export const TURRET = { first: 1.5, every: 2.7, warn: 0.5 } as const;
/** Half-width of the elite's weak side, in radians. */
export const ELITE_ARC = 0.95;
export const SHIELD_TURN = 1.15;
