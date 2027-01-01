/** Small seeded random number generator (mulberry32). Same seed, same numbers, forever. */
export interface Rng {
  s: number;
}

export const makeRng = (seed: number): Rng => ({ s: seed >>> 0 });

export function next(r: Rng): number {
  r.s = (r.s + 0x6d2b79f5) >>> 0;
  let t = r.s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export const range = (r: Rng, lo: number, hi: number): number => lo + (hi - lo) * next(r);
export const int = (r: Rng, lo: number, hi: number): number => Math.floor(range(r, lo, hi + 1));
export const pick = <T>(r: Rng, list: readonly T[]): T => list[Math.min(list.length - 1, Math.floor(next(r) * list.length))];

/** FNV-1a string hash with a final mix, used to turn "2027-01-01" into a seed. */
export function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x45d9f3b);
  h ^= h >>> 16;
  return h >>> 0;
}
