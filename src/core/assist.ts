import { TUNE } from './constants.ts';
import { isOpen } from './enemies.ts';
import { weakPos } from './bosses.ts';
import { angleDiff } from './geom.ts';
import type { World } from './types.ts';

export type Assist = 'off' | 'light';
export const ASSIST_CONE = 0.2;
/** Arrow keys only point eight ways, so the keyboard gets more help. */
export const KEY_CONE = 0.42;

/** Light aim assist: if an enemy is almost on your line, nudge the line onto it. Never turns more than the cone. */
export function assistAngle(w: World, id: number, angle: number, assist: Assist, cone = ASSIST_CONE): number {
  if (assist === 'off') return angle;
  const p = w.players[id];
  let best = 0, bestScore = Infinity;
  const consider = (x: number, y: number, r: number): void => {
    const d = Math.hypot(x - p.x, y - p.y);
    if (d > TUNE.dashReach + r || d < 1) return;
    const off = angleDiff(angle, Math.atan2(y - p.y, x - p.x));
    if (Math.abs(off) > cone) return;
    const score = Math.abs(off) + d * 0.0002;
    if (score < bestScore) { bestScore = score; best = off; }
  };
  for (const e of w.enemies) {
    const d = Math.hypot(e.x - p.x, e.y - p.y) || 1;
    if (!e.dead && isOpen(e, (p.x - e.x) / d, (p.y - e.y) / d)) consider(e.x, e.y, e.r);
  }
  if (w.boss && w.boss.intro <= 0) { const q = weakPos(w.boss, w.boss.next); consider(q.x, q.y, 20); }
  return angle + best * 0.85;
}
