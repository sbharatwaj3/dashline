import { COST, RADIUS, RUN_SECONDS, TUNE } from './constants.ts';
import { clamp, rectDistance, TAU } from './geom.ts';
import { makeRng, next, range, type Rng } from './rng.ts';
import { SPAWN_KINDS, type ArenaSpec, type Rect, type SpawnKind, type WaveConfig } from './types.ts';

export interface SpawnSpec { kind: SpawnKind; x: number; y: number; delay: number }

const EASY: readonly SpawnKind[] = ['drifter', 'splitter', 'charger'];
const WARM: readonly SpawnKind[] = ['drifter', 'splitter'];

/** Is this a legal place for something of radius r? */
export function isFree(arena: ArenaSpec, bounds: Rect, x: number, y: number, r: number): boolean {
  if (x < bounds.x + r || x > bounds.x + bounds.w - r || y < bounds.y + r || y > bounds.y + bounds.h - r) return false;
  for (const w of arena.walls) if (rectDistance(x, y, w) < r) return false;
  for (const p of arena.pads) if (Math.hypot(x - p.x, y - p.y) < p.r + r) return false;
  return true;
}

export const waveBudget = (c: WaveConfig, index: number): number => Math.min(20, c.budget + c.growth * index);

function chooseKind(r: Rng, c: WaveConfig, index: number, left: number, used: Map<SpawnKind, number>): SpawnKind {
  const cap = (k: SpawnKind): number => (k === 'elite' || k === 'magnet' ? 1 : k === 'turret' ? 1 + Math.floor(c.level / 4) : k === 'shield' ? 2 : 99);
  let total = 0;
  const options: [SpawnKind, number][] = [];
  for (const k of SPAWN_KINDS) {
    const weight = c.weights[k] ?? 0;
    if (weight <= 0 || COST[k] > left + 0.5 || (used.get(k) ?? 0) >= cap(k)) continue;
    // The first waves warm you up with simple shapes when there are any.
    if (index < 2 && !WARM.includes(k) && WARM.some((e) => (c.weights[e] ?? 0) > 0)) continue;
    options.push([k, weight]);
    total += weight;
  }
  if (!options.length) return fallback(c);
  let roll = next(r) * total;
  for (const [k, w] of options) if ((roll -= w) <= 0) return k;
  return options[options.length - 1][0];
}

function fallback(c: WaveConfig): SpawnKind {
  let best: SpawnKind = 'drifter';
  let cost = Infinity;
  for (const k of SPAWN_KINDS) if ((c.weights[k] ?? 0) > 0 && COST[k] < cost) { best = k; cost = COST[k]; }
  return best;
}

/** Wave number `index` for this seed. Pure: it never depends on what the player did. */
export function genWave(c: WaveConfig, arena: ArenaSpec, index: number): SpawnSpec[] {
  const r = makeRng((c.seed ^ Math.imul(index + 1, 0x9e3779b1)) >>> 0);
  let left = waveBudget(c, index);
  const used = new Map<SpawnKind, number>();
  const kinds: SpawnKind[] = [];
  while (left >= 0.9 && kinds.length < 14) {
    const k = chooseKind(r, c, index, left, used);
    used.set(k, (used.get(k) ?? 0) + 1);
    kinds.push(k);
    left -= COST[k];
  }
  // At least half of every wave can be cut from any side, so there is always a next target.
  const easy = EASY.find((k) => (c.weights[k] ?? 0) > 0);
  if (easy) {
    let hard = kinds.filter((k) => !EASY.includes(k)).length;
    for (let i = kinds.length - 1; i >= 0 && hard > Math.floor(kinds.length / 2); i--) {
      if (!EASY.includes(kinds[i])) { kinds[i] = easy; hard--; }
    }
  }
  // Easy shapes lead so lines and clusters are made of them.
  kinds.sort((a, b) => SPAWN_KINDS.indexOf(a) - SPAWN_KINDS.indexOf(b));

  const mid = { x: arena.w / 2, y: arena.h / 2 };
  const field: Rect = { x: 30, y: 30, w: arena.w - 60, h: arena.h - 60 };
  const a0 = range(r, 0, TAU);
  const ring = range(r, 190, 330);
  const shape = Math.floor(next(r) * 5);
  const out: SpawnSpec[] = [];
  kinds.forEach((kind, i) => {
    const t = i - (kinds.length - 1) / 2;
    let x: number, y: number;
    if (shape === 0) {
      // A line: one good dash can take several.
      const cx = mid.x + Math.cos(a0) * ring, cy = mid.y + Math.sin(a0) * ring * 0.8;
      const b = a0 + Math.PI / 2;
      x = cx + Math.cos(b) * t * 58;
      y = cy + Math.sin(b) * t * 58;
    } else if (shape === 1) {
      // An arc around the middle.
      x = mid.x + Math.cos(a0 + t * 0.34) * (ring + 60);
      y = mid.y + Math.sin(a0 + t * 0.34) * (ring + 10);
    } else if (shape === 2) {
      // Two sides closing in.
      const s = i % 2 ? 1 : -1;
      x = mid.x + s * (ring + 90) * Math.cos(a0 * 0.15);
      y = mid.y + t * 64;
    } else if (shape === 3) {
      // A ring all around.
      const a = a0 + (i / kinds.length) * TAU;
      x = mid.x + Math.cos(a) * (ring + 70);
      y = mid.y + Math.sin(a) * (ring + 10);
    } else {
      // Stepping stones, each a short dash from the last.
      const a = a0 + i * 0.95;
      const d = 130 + i * 26;
      x = mid.x + Math.cos(a) * d * 1.3;
      y = mid.y + Math.sin(a) * d * 0.85;
    }
    const spot = legalize(arena, field, clamp(x, 60, arena.w - 60), clamp(y, 60, arena.h - 60), RADIUS[kind] + 12, r);
    out.push({ kind, x: Math.round(spot.x), y: Math.round(spot.y), delay: Math.round(i * 6) / 100 });
  });
  return out;
}

/** Nearest free spot to (x, y), searched in a growing spiral. */
export function legalize(arena: ArenaSpec, bounds: Rect, x: number, y: number, r: number, rng: Rng): { x: number; y: number } {
  if (isFree(arena, bounds, x, y, r)) return { x, y };
  const a0 = range(rng, 0, TAU);
  for (let ringD = 24; ringD < 900; ringD += 24) {
    for (let i = 0; i < 12; i++) {
      const a = a0 + (i / 12) * TAU;
      const nx = x + Math.cos(a) * ringD, ny = y + Math.sin(a) * ringD;
      if (isFree(arena, bounds, nx, ny, r)) return { x: nx, y: ny };
    }
  }
  return { x: bounds.x + bounds.w / 2, y: bounds.y + bounds.h / 2 };
}

/** Bounds of the arena at a moment in time (they close in on shrinking days). */
export function boundsAt(arena: ArenaSpec, time: number, duration: number | null): Rect {
  if (!arena.twists.includes('shrink')) return { x: 0, y: 0, w: arena.w, h: arena.h };
  const t = clamp(time / (duration ?? RUN_SECONDS), 0, 1);
  const k = 1 - (1 - TUNE.shrinkTo) * t;
  const w = arena.w * k, h = arena.h * k;
  return { x: (arena.w - w) / 2, y: (arena.h - h) / 2, w, h };
}
