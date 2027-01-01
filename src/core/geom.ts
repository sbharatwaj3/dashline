import type { Rect } from './types.ts';

export const TAU = Math.PI * 2;
export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Smallest signed turn from angle a to angle b. */
export function angleDiff(a: number, b: number): number {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
}

export const turnToward = (a: number, b: number, max: number): number => a + clamp(angleDiff(a, b), -max, max);

/** Distance from a circle centre to a rectangle (0 when inside). */
export function rectDistance(x: number, y: number, r: Rect): number {
  const dx = Math.max(r.x - x, 0, x - (r.x + r.w));
  const dy = Math.max(r.y - y, 0, y - (r.y + r.h));
  return Math.hypot(dx, dy);
}

export interface Push { x: number; y: number; nx: number; ny: number }

/** Push a circle out of a rectangle. Returns null if they do not touch. */
export function pushOut(x: number, y: number, rad: number, r: Rect): Push | null {
  const cx = clamp(x, r.x, r.x + r.w);
  const cy = clamp(y, r.y, r.y + r.h);
  const dx = x - cx;
  const dy = y - cy;
  const d2 = dx * dx + dy * dy;
  if (d2 >= rad * rad) return null;
  if (d2 > 1e-9) {
    const d = Math.sqrt(d2);
    return { x: cx + (dx / d) * rad, y: cy + (dy / d) * rad, nx: dx / d, ny: dy / d };
  }
  const left = x - r.x, right = r.x + r.w - x, top = y - r.y, bottom = r.y + r.h - y;
  const m = Math.min(left, right, top, bottom);
  if (m === left) return { x: r.x - rad, y, nx: -1, ny: 0 };
  if (m === right) return { x: r.x + r.w + rad, y, nx: 1, ny: 0 };
  if (m === top) return { x, y: r.y - rad, nx: 0, ny: -1 };
  return { x, y: r.y + r.h + rad, nx: 0, ny: 1 };
}

/** Keep a circle inside the outer bounds. Returns null if it is already inside. */
export function keepIn(x: number, y: number, rad: number, b: Rect): Push | null {
  const cx = clamp(x, b.x + rad, b.x + b.w - rad);
  const cy = clamp(y, b.y + rad, b.y + b.h - rad);
  if (cx === x && cy === y) return null;
  const dx = cx - x, dy = cy - y;
  const d = Math.hypot(dx, dy) || 1;
  return { x: cx, y: cy, nx: dx / d, ny: dy / d };
}
