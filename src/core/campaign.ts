import { makeArena, TWIST_INFO, type Layout } from './arena.ts';
import { BOSSES } from './bosses.ts';
import { hash, makeRng } from './rng.ts';
import type { BossKind, Goal, RunConfig, SpawnKind, Twist } from './types.ts';
import { wavesFor } from './modes.ts';

export interface Stage {
  n: number;
  name: string;
  tip: string;
  goal: Goal;
  layout: Layout;
  twist: Twist;
  level: number;
  weights: Partial<Record<SpawnKind, number>>;
  boss: BossKind | null;
  /** Chain needed for the third star. */
  star: number;
}

type Row = [string, string, Goal, Layout, Twist, number, Stage['weights'], BossKind | null, number];
const kills = (n: number): Goal => ({ type: 'kills', n });
const chain = (n: number): Goal => ({ type: 'chain', n });
const survive = (n: number): Goal => ({ type: 'survive', n });
const boss: Goal = { type: 'boss' };

const ROWS: Row[] = [
  ['First buttons', 'Loose buttons roll straight at you. Stitch down 20.', kills(20), 'open', 'none', 1, { drifter: 1 }, null, 8],
  ['Two for one', 'Poppers come apart. Stitch both halves too.', kills(35), 'open', 'none', 1, { drifter: 3, splitter: 2 }, null, 12],
  ['Stay up', 'Each stitch refills your dash. Reach a 12 chain.', chain(12), 'islands', 'none', 1.5, { drifter: 4, splitter: 1.5 }, null, 18],
  ['Here it comes', 'Pins flash, then rush in a straight line. Step off the line.', kills(30), 'pillars', 'none', 2, { drifter: 5, charger: 1.3 }, null, 14],
  ['Bulwark', BOSSES.bulwark.tip, boss, 'open', 'none', 2, {}, 'bulwark', 12],
  ['Watch your back', 'Thimbles block the front. Dash past, then stitch from behind.', kills(26), 'open', 'none', 2, { drifter: 5, shield: 1.3 }, null, 12],
  ['Bead rain', 'Pincushions shoot slow beads. Dash through them for points.', survive(25), 'gates', 'none', 2, { drifter: 6, splitter: 1, turret: 1.1 }, null, 14],
  ['Elastic', TWIST_INFO.pads.tip, kills(50), 'open', 'pads', 3, { drifter: 4, splitter: 2, charger: 1 }, null, 20],
  ['Crowded room', 'Everything so far, all at once. Stitch down 36.', kills(36), 'islands', 'none', 2.5, { drifter: 6, splitter: 2, charger: 1, shield: 0.4, turret: 0.4 }, null, 20],
  ['Pinwheel', BOSSES.pinwheel.tip, boss, 'open', 'none', 3.5, {}, 'pinwheel', 16],
  ['Strange pull', 'Magnets bend your dash. Get them first, or use the curve.', kills(50), 'open', 'none', 3.5, { drifter: 5, magnet: 2, splitter: 1 }, null, 16],
  ['Lights out', TWIST_INFO.dark.tip, survive(30), 'pillars', 'dark', 2.5, { drifter: 6, splitter: 2, charger: 0.7 }, null, 16],
  ['One open side', 'Buckles have one open side. Wait for it to turn to you.', kills(45), 'islands', 'none', 4, { drifter: 5, elite: 1.5, splitter: 1 }, null, 18],
  ['Closing in', TWIST_INFO.shrink.tip, survive(32), 'open', 'shrink', 3.5, { drifter: 6, splitter: 2, charger: 1, shield: 0.7 }, null, 20],
  ['Lodestone', BOSSES.lodestone.tip, boss, 'open', 'none', 4.5, {}, 'lodestone', 18],
  ['Feather weight', TWIST_INFO.drift.tip, kills(60), 'open', 'drift', 4.5, { drifter: 5, splitter: 2, charger: 1, turret: 1 }, null, 20],
  ['Crossfire', 'Pincushions cover the gaps. Keep moving.', survive(38), 'corners', 'none', 4, { drifter: 6, turret: 1.5, shield: 0.8, splitter: 1 }, null, 22],
  ['One long thread', 'Reach a 22 chain without touching the felt.', chain(22), 'open', 'pads', 5, { drifter: 6, splitter: 3, charger: 1, magnet: 0.5 }, null, 30],
  ['The whole sewing box', 'Everything there is. Stitch down 45.', kills(45), 'pillars', 'none', 4.5, { drifter: 6, splitter: 2, charger: 1.3, shield: 0.9, turret: 0.8, magnet: 0.6, elite: 0.6 }, null, 26],
  ['Axiom', BOSSES.axiom.tip, boss, 'open', 'none', 6, {}, 'axiom', 24],
];

export const STAGES: readonly Stage[] = ROWS.map(([name, tip, goal, layout, twist, level, weights, b, star], i) => ({ n: i + 1, name, tip, goal, layout, twist, level, weights, boss: b, star }));

export function stageConfig(s: Stage): RunConfig {
  const seed = hash(`dashline/stage/${s.n}`);
  const arena = makeArena(makeRng(seed), s.layout, s.twist === 'none' ? [] : [s.twist]);
  if (s.boss) arena.start = { x: arena.w / 2, y: arena.h * 0.8 };
  return {
    mode: 'campaign', seed, arena, duration: null, goal: s.goal, bosses: s.boss ? [s.boss] : [], bullet: 0.7, invincible: false, players: 1,
    waves: s.boss ? null : wavesFor(seed, s.level, s.weights),
  };
}

export function goalText(g: Goal): string {
  if (g.type === 'kills') return `Stitch down ${g.n}`;
  if (g.type === 'chain') return `Reach a ${g.n} chain`;
  if (g.type === 'survive') return `Survive ${g.n} seconds`;
  return 'Break the boss';
}

/** 1 star for clearing, 1 for not being hit, 1 for the chain target. */
export const starsFor = (s: Stage, cleared: boolean, usedSecond: boolean, bestChain: number): number =>
  cleared ? 1 + (usedSecond ? 0 : 1) + (bestChain >= s.star ? 1 : 0) : 0;
