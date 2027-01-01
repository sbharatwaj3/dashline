export type EnemyKind = 'drifter' | 'shard' | 'splitter' | 'shield' | 'charger' | 'turret' | 'magnet' | 'elite';
/** Kinds that waves may contain. Shards only come out of splitters. */
export const SPAWN_KINDS = ['drifter', 'splitter', 'charger', 'shield', 'turret', 'magnet', 'elite'] as const;
export type SpawnKind = (typeof SPAWN_KINDS)[number];

export type BossKind = 'bulwark' | 'pinwheel' | 'lodestone' | 'axiom';
export type Twist = 'none' | 'shrink' | 'pads' | 'dark' | 'drift';
export type Mode = 'daily' | 'archive' | 'campaign' | 'endless' | 'practice' | 'tutorial' | 'weekly' | 'bossrush' | 'versus';

export interface Rect { x: number; y: number; w: number; h: number }
export interface Pad { x: number; y: number; r: number }

export interface ArenaSpec {
  w: number;
  h: number;
  layout: string;
  walls: Rect[];
  pads: Pad[];
  twists: Twist[];
  /** Where players start. */
  start: { x: number; y: number };
}

export interface WaveConfig {
  seed: number;
  /** 1 (gentle) and up. Drives wave size and mix. */
  level: number;
  /** Relative chance for each kind; missing means never. */
  weights: Partial<Record<SpawnKind, number>>;
  /** Spawn cost allowed in the first wave, and how much it grows each wave. */
  budget: number;
  growth: number;
  /** Longest wait between waves in seconds. */
  interval: number;
  speed: number;
  maxAlive: number;
}

export type Goal =
  | { type: 'kills'; n: number }
  | { type: 'chain'; n: number }
  | { type: 'survive'; n: number }
  | { type: 'boss' };

export interface RunConfig {
  mode: Mode;
  seed: number;
  arena: ArenaSpec;
  waves: WaveConfig | null;
  /** Seconds of game time, or null for no limit. */
  duration: number | null;
  goal: Goal | null;
  bosses: BossKind[];
  /** 0 = no slow motion, 1 = strongest. */
  bullet: number;
  invincible: boolean;
  players: 1 | 2;
}

export interface Enemy {
  id: number;
  kind: EnemyKind;
  x: number; y: number;
  px: number; py: number;
  /** Knock-back velocity, decays fast. */
  kx: number; ky: number;
  r: number;
  /** Direction it faces; for elites, where the weak point is. */
  facing: number;
  state: number;
  timer: number;
  age: number;
  /** Seconds during which touching it is safe (fresh from a spawn or a split). */
  harmless: number;
  dead: boolean;
}

export interface Pending { kind: SpawnKind; x: number; y: number; t: number; total: number }
export interface Orb { id: number; x: number; y: number; px: number; py: number; vx: number; vy: number; life: number; dead: boolean }

export interface WeakPoint { a: number; d: number; r: number }
export interface Boss {
  kind: BossKind;
  x: number; y: number;
  px: number; py: number;
  r: number;
  angle: number;
  spin: number;
  weak: WeakPoint[];
  /** Index of the weak point that must be sliced next. */
  next: number;
  /** Breaking every point starts the next round: new order, faster spin. The last round ends it. */
  round: number;
  rounds: number;
  timer: number;
  addTimer: number;
  state: number;
  dirX: number; dirY: number;
  intro: number;
  dead: boolean;
}

export interface Player {
  id: number;
  x: number; y: number;
  px: number; py: number;
  vx: number; vy: number;
  alive: boolean;
  dashing: boolean;
  dx: number; dy: number;
  dashLeft: number;
  dashExtra: number;
  dashKills: number;
  dashSlices: number;
  dashInBullet: boolean;
  closeIds: number[];
  lastPad: number;
  cooldown: number;
  /** True while the chain is alive between dashes. */
  airborne: boolean;
  hover: number;
  bullet: number;
  chain: number;
  chainDashes: number;
  chainStartTick: number;
  bestChain: number;
  bestChainDashes: number;
  bestFrom: number;
  bestTo: number;
  iframes: number;
  stun: number;
  respawn: number;
  /** Spare lives. A hit takes one; at zero the next hit ends the run. */
  spare: number;
  /** Took at least one hit this run. */
  torn: boolean;
  raw: number;
  kills: number;
  multis: number;
  bestMulti: number;
  slices: number;
  styles: number;
  dashes: number;
  misses: number;
  tags: number;
  deaths: number;
}

export interface DashLine { pts: number[]; kills: number; chain: number; player: number; tick: number }
export interface KillMark { x: number; y: number; kind: EnemyKind | 'boss'; chain: number }

export type GameEvent =
  | { type: 'dash'; player: number; x: number; y: number; angle: number }
  | { type: 'kill'; player: number; x: number; y: number; kind: EnemyKind; chain: number; points: number; multi: number; close: boolean; quick: boolean; dx: number; dy: number }
  | { type: 'slice'; player: number; x: number; y: number; chain: number; points: number }
  | { type: 'multi'; player: number; x: number; y: number; n: number }
  | { type: 'block'; player: number; x: number; y: number }
  | { type: 'pad'; player: number; x: number; y: number; pad: number }
  | { type: 'land'; player: number; hit: boolean }
  | { type: 'grounded'; player: number; chain: number }
  | { type: 'mended'; player: number }
  | { type: 'torn'; player: number; x: number; y: number }
  | { type: 'ready'; player: number }
  | { type: 'shoot'; x: number; y: number }
  | { type: 'windup'; x: number; y: number }
  | { type: 'spawn'; x: number; y: number; kind: SpawnKind }
  | { type: 'wave'; index: number }
  | { type: 'weak'; player: number; x: number; y: number; left: number; chain: number; points: number }
  | { type: 'bossIn'; kind: BossKind }
  | { type: 'bossRound'; kind: BossKind; x: number; y: number; round: number }
  | { type: 'bossDead'; kind: BossKind; x: number; y: number }
  | { type: 'tag'; player: number; x: number; y: number }
  | { type: 'death'; player: number; x: number; y: number }
  | { type: 'over'; reason: OverReason };

export type OverReason = 'dead' | 'time' | 'goal';

export interface World {
  cfg: RunConfig;
  tick: number;
  time: number;
  rngState: { s: number };
  players: Player[];
  enemies: Enemy[];
  pending: Pending[];
  orbs: Orb[];
  boss: Boss | null;
  bossIndex: number;
  bossGap: number;
  bounds: Rect;
  hitstop: number;
  scale: number;
  waveIndex: number;
  waveClock: number;
  nextId: number;
  over: OverReason | null;
  events: GameEvent[];
  lines: DashLine[];
  marks: KillMark[];
  /** Accepted dashes as [tick, player, angle, ...]: with the config, this is the whole run. */
  log: number[];
  /** What ended the run. */
  brokenBy: EnemyKind | 'orb' | 'boss' | null;
}

/** A dash command: angle in radians for a player, or null/undefined for none. */
export type Input = readonly (number | null | undefined)[];
