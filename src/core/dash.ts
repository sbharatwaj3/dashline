import { TUNE } from './constants.ts';
import { keepIn, pushOut } from './geom.ts';
import type { World } from './types.ts';

/** The moving part of a dash. The real dash and the aim preview both use it, so the preview never lies. */
export interface Flight { x: number; y: number; dx: number; dy: number; left: number; lastPad: number }

export const STEP = 7;
const SLIDE = -0.5;
const PAD_KICK = 190;

/** Move a dash forward by `s` units. Returns what it ran into. */
export function advance(w: World, f: Flight, s: number): 'ok' | 'stop' | 'pad' {
  // Magnets bend the line.
  const pulls = w.enemies;
  for (let i = 0; i < pulls.length; i++) {
    const e = pulls[i];
    if (e.kind === 'magnet' && !e.dead) bend(f, e.x, e.y, TUNE.magnetRange, TUNE.magnetPull, s);
  }
  if (w.boss && w.boss.kind === 'lodestone' && !w.boss.dead && w.boss.intro <= 0) bend(f, w.boss.x, w.boss.y, 330, 0.0028, s);

  f.x += f.dx * s;
  f.y += f.dy * s;
  f.left -= s;

  const pads = w.cfg.arena.pads;
  for (let i = 0; i < pads.length; i++) {
    const p = pads[i];
    const ox = f.x - p.x, oy = f.y - p.y;
    const d = Math.hypot(ox, oy);
    if (d < p.r + TUNE.playerR && f.lastPad !== i) {
      const nx = d > 0.01 ? ox / d : -f.dx;
      const ny = d > 0.01 ? oy / d : -f.dy;
      const dot = f.dx * nx + f.dy * ny;
      if (dot < 0) {
        f.dx -= 2 * dot * nx;
        f.dy -= 2 * dot * ny;
      }
      f.left = Math.max(f.left, PAD_KICK);
      f.lastPad = i;
      return 'pad';
    }
  }

  let hit = keepIn(f.x, f.y, TUNE.playerR, w.bounds);
  if (hit) {
    f.x = hit.x;
    f.y = hit.y;
    if (!glance(f, hit.nx, hit.ny)) return 'stop';
  }
  const walls = w.cfg.arena.walls;
  for (let i = 0; i < walls.length; i++) {
    hit = pushOut(f.x, f.y, TUNE.playerR, walls[i]);
    if (hit) {
      f.x = hit.x;
      f.y = hit.y;
      if (!glance(f, hit.nx, hit.ny)) return 'stop';
    }
  }
  return f.left <= 0.001 ? 'stop' : 'ok';
}

/** Shallow hits slide along the wall; head-on hits stop the dash. */
function glance(f: Flight, nx: number, ny: number): boolean {
  const dot = f.dx * nx + f.dy * ny;
  if (dot >= 0) return true;
  if (dot < SLIDE) return false;
  const tx = f.dx - dot * nx, ty = f.dy - dot * ny;
  const d = Math.hypot(tx, ty) || 1;
  f.dx = tx / d;
  f.dy = ty / d;
  return true;
}

function bend(f: Flight, mx: number, my: number, reach: number, pull: number, s: number): void {
  const ox = mx - f.x, oy = my - f.y;
  const d = Math.hypot(ox, oy);
  if (d > reach || d < 1) return;
  const k = (pull * (1.15 - d / reach) * s) / d;
  f.dx += ox * k;
  f.dy += oy * k;
  const n = Math.hypot(f.dx, f.dy) || 1;
  f.dx /= n;
  f.dy /= n;
}

/** Where a dash would go, as flat [x, y, x, y, ...] points. Ignores shields; they depend on timing. */
export function tracePath(w: World, x: number, y: number, angle: number): number[] {
  const f: Flight = { x, y, dx: Math.cos(angle), dy: Math.sin(angle), left: TUNE.dashReach, lastPad: -1 };
  const pts = [x, y];
  for (let i = 0; i < 160; i++) {
    const r = advance(w, f, Math.min(STEP, f.left));
    pts.push(f.x, f.y);
    if (r === 'stop') break;
  }
  return pts;
}
