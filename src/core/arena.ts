import { ARENA_H, ARENA_W } from './constants.ts';
import { next, pick, range, type Rng } from './rng.ts';
import type { ArenaSpec, Pad, Rect, Twist } from './types.ts';

export const LAYOUTS = ['open', 'pillars', 'gates', 'lanes', 'corners', 'islands'] as const;
export type Layout = (typeof LAYOUTS)[number];

export const TWIST_INFO: Record<Twist, { name: string; tip: string }> = {
  none: { name: 'Plain felt', tip: 'No tricks. Just you and the chain.' },
  shrink: { name: 'Tightening hoop', tip: 'The hoop closes in as the run goes on.' },
  pads: { name: 'Elastic', tip: 'Dash into a coil of elastic to bounce and fly further.' },
  dark: { name: 'Lights out', tip: 'Only your thread lights the felt.' },
  drift: { name: 'Silk', tip: 'You keep gliding after every dash.' },
};

const box = (cx: number, cy: number, w: number, h: number): Rect => ({ x: Math.round(cx - w / 2), y: Math.round(cy - h / 2), w: Math.round(w), h: Math.round(h) });

/** Build an arena. Layouts are mirrored so no side is unfair, and the middle is always open. */
export function makeArena(r: Rng, layout: Layout, twists: Twist[]): ArenaSpec {
  const w = ARENA_W, h = ARENA_H, cx = w / 2, cy = h / 2;
  const walls: Rect[] = [];
  const j = (v: number): number => range(r, -v, v);
  if (layout === 'pillars') {
    const dx = 250 + j(30), dy = 165 + j(20), s = 46 + j(8);
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) walls.push(box(cx + sx * dx, cy + sy * dy, s, s));
  } else if (layout === 'gates') {
    const dx = 285 + j(35), len = 170 + j(30);
    for (const sx of [-1, 1]) walls.push(box(cx + sx * dx, cy, 30, len));
  } else if (layout === 'lanes') {
    const dy = 185 + j(20), len = 240 + j(50);
    for (const sy of [-1, 1]) walls.push(box(cx, cy + sy * dy, len, 30));
  } else if (layout === 'corners') {
    const dx = 330 + j(25), dy = 205 + j(15), a = 100 + j(15);
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
      walls.push(box(cx + sx * dx, cy + sy * dy, a, 28));
      walls.push(box(cx + sx * (dx + a / 2 - 14), cy + sy * (dy - a / 2 + 14), 28, a));
    }
  } else if (layout === 'islands') {
    const dx = 230 + j(40), dy = 150 + j(20), flip = next(r) < 0.5 ? 1 : -1;
    walls.push(box(cx - dx, cy - dy * flip, 120, 40), box(cx + dx, cy + dy * flip, 120, 40));
  }
  const pads: Pad[] = [];
  if (twists.includes('pads')) {
    const style = Math.floor(next(r) * 3);
    const spots: [number, number][] =
      style === 0 ? [[-430, 0], [430, 0], [0, -290], [0, 290]]
      : style === 1 ? [[-420, -240], [420, 240], [420, -240], [-420, 240]]
      : [[-410, -130], [410, 130], [-150, 290], [150, -290]];
    for (const [x, y] of spots) {
      const p = { x: cx + x, y: cy + y, r: 30 };
      if (walls.every((q) => p.x + 90 < q.x || p.x - 90 > q.x + q.w || p.y + 90 < q.y || p.y - 90 > q.y + q.h)) pads.push(p);
    }
    if (!pads.length) pads.push({ x: cx, y: 90, r: 30 }, { x: cx, y: h - 90, r: 30 });
  }
  return { w, h, layout, walls, pads, twists, start: { x: cx, y: cy } };
}

export const randomLayout = (r: Rng): Layout => pick(r, LAYOUTS);
