import { makeArena, randomLayout, TWIST_INFO, type Layout } from './arena.ts';
import { RUN_SECONDS } from './constants.ts';
import { dayNumber, weekday, weekNumber, weekStart, type DayKey } from './dates.ts';
import { hash, makeRng, next, pick, range } from './rng.ts';
import type { ArenaSpec, BossKind, RunConfig, SpawnKind, Twist, WaveConfig } from './types.ts';

const TWISTS: readonly Twist[] = ['none', 'shrink', 'pads', 'dark', 'drift'];
type Weights = Partial<Record<SpawnKind, number>>;

/** Which shapes each weekday may bring. Monday is the gentlest, Sunday has everything. */
const WEEK: readonly Weights[] = [
  { drifter: 6, splitter: 2 },
  { drifter: 6, splitter: 2, charger: 1.5 },
  { drifter: 6, splitter: 2, charger: 1.5, turret: 1.2 },
  { drifter: 6, splitter: 2.5, charger: 1.5, turret: 1, shield: 1.2 },
  { drifter: 6, splitter: 2.5, charger: 2, turret: 1.2, shield: 1.2, magnet: 0.8 },
  { drifter: 6, splitter: 2.5, charger: 2, turret: 1.2, shield: 1.5, magnet: 1, elite: 0.7 },
  { drifter: 5.5, splitter: 2.5, charger: 2.2, turret: 1.4, shield: 1.6, magnet: 1, elite: 1.1 },
];

/** Wave settings for a difficulty level from 1 (Monday) to 7 (Sunday) and beyond. */
export function wavesFor(seed: number, level: number, weights: Weights): WaveConfig {
  return {
    seed, level, weights,
    budget: 3.4 + level * 0.25,
    growth: 0.24 + level * 0.022,
    interval: 5.4 - Math.min(7, level) * 0.12,
    speed: 0.92 + level * 0.035,
    maxAlive: 15 + Math.round(level),
  };
}

const base = (seed: number, arena: ArenaSpec): Omit<RunConfig, 'mode' | 'waves'> => ({ seed, arena, duration: RUN_SECONDS, goal: null, bosses: [], bullet: 0.7, invincible: false, players: 1 });

export interface DailyInfo { key: DayKey; day: number; level: number; twist: Twist; config: RunConfig }

/** The whole daily run comes from the date alone. */
export function daily(key: DayKey, mode: 'daily' | 'archive' = 'daily'): DailyInfo {
  const seed = hash(`dashline/daily/${key}`);
  const r = makeRng(seed);
  const level = weekday(key) + 1;
  const twist = pick(r, TWISTS);
  const layout = twist === 'shrink' ? pick(r, ['open', 'islands'] as const) : randomLayout(r);
  const arena = makeArena(r, layout, twist === 'none' ? [] : [twist]);
  // Nudge the mix so two Mondays never feel the same.
  const weights: Weights = {};
  for (const [k, v] of Object.entries(WEEK[level - 1]) as [SpawnKind, number][]) weights[k] = v * range(r, 0.6, 1.5);
  return { key, day: dayNumber(key), level, twist, config: { ...base(seed, arena), mode, waves: wavesFor(seed, level === 7 ? 8 : level, weights) } };
}

export function endless(seed: number): RunConfig {
  const r = makeRng(seed);
  const waves = wavesFor(seed, 2, WEEK[6]);
  return { ...base(seed, makeArena(r, randomLayout(r), [])), mode: 'endless', duration: null, waves: { ...waves, growth: 0.36, budget: 3, maxAlive: 24 } };
}

const MUTATORS: readonly { name: string; tip: string; apply: (c: WaveConfig) => WaveConfig }[] = [
  { name: 'Rush hour', tip: 'Everything moves faster.', apply: (c) => ({ ...c, speed: c.speed * 1.25 }) },
  { name: 'Full house', tip: 'Bigger waves, more targets.', apply: (c) => ({ ...c, budget: c.budget * 1.5, maxAlive: 24 }) },
  { name: 'Split decision', tip: 'Poppers everywhere.', apply: (c) => ({ ...c, weights: { ...c.weights, splitter: 14 } }) },
  { name: 'Hard shells', tip: 'Thimbles and buckles lead the way.', apply: (c) => ({ ...c, weights: { ...c.weights, shield: 5, elite: 3 } }) },
  { name: 'Crossfire', tip: 'Pincushions in every wave.', apply: (c) => ({ ...c, level: 8, weights: { ...c.weights, turret: 6 } }) },
  { name: 'Pins and needles', tip: 'Pins in every wave.', apply: (c) => ({ ...c, weights: { ...c.weights, charger: 9 } }) },
];

export interface WeeklyInfo { key: DayKey; week: number; names: string[]; tips: string[]; config: RunConfig }

/** One special arena per week: two twists and one rule change. */
export function weekly(day: DayKey): WeeklyInfo {
  const key = weekStart(day);
  const seed = hash(`dashline/weekly/${key}`);
  const r = makeRng(seed);
  const pool = TWISTS.filter((t) => t !== 'none');
  const a = pick(r, pool);
  const b = pick(r, pool.filter((t) => t !== a));
  const mut = pick(r, MUTATORS);
  const arena = makeArena(r, a === 'shrink' || b === 'shrink' ? 'open' : randomLayout(r), [a, b]);
  return {
    key, week: weekNumber(key),
    names: [mut.name, TWIST_INFO[a].name, TWIST_INFO[b].name],
    tips: [mut.tip, TWIST_INFO[a].tip, TWIST_INFO[b].tip],
    config: { ...base(seed, arena), mode: 'weekly', waves: mut.apply(wavesFor(seed, 5, WEEK[6])) },
  };
}

export interface PracticeOptions { kinds: SpawnKind[]; twist: Twist; layout: Layout; size: number; invincible: boolean }

export function practice(o: PracticeOptions, seed: number): RunConfig {
  const weights: Weights = {};
  for (const k of o.kinds.length ? o.kinds : (['drifter'] as const)) weights[k] = 1;
  const arena = makeArena(makeRng(seed), o.layout, o.twist === 'none' ? [] : [o.twist]);
  return {
    ...base(seed, arena), mode: 'practice', duration: null, invincible: o.invincible,
    waves: { seed, level: 4, weights, budget: o.size, growth: 0, interval: 6, speed: 1, maxAlive: 18 },
  };
}

export function bossRush(seed: number): RunConfig {
  const arena = makeArena(makeRng(seed), 'open', []);
  return { ...base(seed, { ...arena, start: { x: 600, y: 640 } }), mode: 'bossrush', duration: null, goal: { type: 'boss' }, bosses: ['bulwark', 'pinwheel', 'lodestone', 'axiom'], waves: null };
}

export function versus(seed: number): RunConfig {
  const r = makeRng(seed);
  const arena = makeArena(r, randomLayout(r), next(r) < 0.35 ? ['pads'] : []);
  const waves = wavesFor(seed, 3, { drifter: 6, splitter: 2, charger: 1.2, turret: 0.6 });
  return { ...base(seed, arena), mode: 'versus', duration: 75, players: 2, bullet: 0, waves: { ...waves, budget: 6, growth: 0.3 } };
}

/** An empty arena the tutorial fills by hand. */
export function tutorial(): RunConfig {
  return { ...base(7, makeArena(makeRng(7), 'open', [])), mode: 'tutorial', duration: null, waves: null, invincible: true, bullet: 1 };
}

export const bossOf = (c: RunConfig): BossKind | null => c.bosses[0] ?? null;
