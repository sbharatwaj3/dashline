import type { EnemyKind } from './types.ts';

export const MAX_SCORE = 1_000_000;
export const BASE: Record<EnemyKind, number> = { drifter: 100, shard: 60, splitter: 130, shield: 240, charger: 180, turret: 190, magnet: 210, elite: 420 };
export const ORB_POINTS = 60;
export const WEAK_POINTS = 420;
export const BOSS_POINTS = 2500;
export const FINISH_BONUS = 1500;
export const TAG_POINTS = 400;

/**
 * How fast raw points fill the bar. Bigger means a harder game.
 * Tuned with scripts/tune.ts so the "skilled" bot earns Unbroken on about 1 day in 10 with three tries.
 */
export const CURVE = 58_000;

/** Chain multiplier: x1 at the start, x5 from a 40 chain. Never goes down as the chain grows. */
export const multiplier = (chain: number): number => 1 + 0.1 * Math.min(40, Math.max(0, chain));

export interface KillInfo { kind: EnemyKind; chain: number; multi: number; quick: boolean; close: boolean }

/** Points for one kill. `chain` and `multi` both include this kill. */
export function killPoints(k: KillInfo): number {
  const style = 1 + (k.quick ? 0.25 : 0) + (k.close ? 0.5 : 0) + 0.5 * Math.min(6, Math.max(0, k.multi - 1));
  return Math.round(BASE[k.kind] * multiplier(k.chain) * style);
}

/** Squash raw points into 0..1,000,000. Always rises with raw points, never passes the top. */
export function toScore(raw: number): number {
  if (!(raw > 0)) return 0;
  return Math.min(MAX_SCORE, Math.floor((MAX_SCORE * (1 - Math.exp(-raw / CURVE))) / 10) * 10);
}

export type Medal = 'none' | 'bronze' | 'silver' | 'gold' | 'unbroken';
export const MEDALS: readonly Medal[] = ['none', 'bronze', 'silver', 'gold', 'unbroken'];
export const MEDAL_SCORE = { bronze: 150_000, silver: 400_000, gold: 650_000, unbroken: 800_000 } as const;
export const UNBROKEN_CHAIN = 40;

export function medalFor(score: number, bestChain: number, usedSecondChance: boolean): Medal {
  if (score >= MEDAL_SCORE.unbroken && bestChain >= UNBROKEN_CHAIN && !usedSecondChance) return 'unbroken';
  if (score >= MEDAL_SCORE.gold) return 'gold';
  if (score >= MEDAL_SCORE.silver) return 'silver';
  if (score >= MEDAL_SCORE.bronze) return 'bronze';
  return 'none';
}

export const medalRank = (m: Medal): number => MEDALS.indexOf(m);
export const betterMedal = (a: Medal, b: Medal): Medal => (medalRank(a) >= medalRank(b) ? a : b);

const LABELS: Record<Medal, string> = { none: 'Grounded', bronze: 'Lifting off', silver: 'In the flow', gold: 'Sharp', unbroken: 'Unbroken' };
export const labelFor = (m: Medal): string => LABELS[m];
export const MEDAL_NAME: Record<Medal, string> = { none: 'No medal', bronze: 'Bronze', silver: 'Silver', gold: 'Gold', unbroken: 'Unbroken' };
