import type { Assist } from './assist.ts';
import { daysBetween, isDay, type DayKey } from './dates.ts';
import { betterMedal, MAX_SCORE, MEDALS, type Medal } from './scoring.ts';
import type { Mode, OverReason } from './types.ts';
import { COLORS, isUnlocked, STYLES, type MedalCounts, type StyleId } from './unlocks.ts';

export const SAVE_VERSION = 3;
export const DAILY_TRIES = 3;
export const HISTORY_MAX = 60;
export const GHOSTS_MAX = 4;

export const ACTIONS = ['up', 'down', 'left', 'right', 'dash', 'pause', 'restart'] as const;
export type Action = (typeof ACTIONS)[number];
export type KeyMap = Record<Action, string[]>;
export const DEFAULT_KEYS: KeyMap = {
  up: ['KeyW', 'ArrowUp'], down: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'],
  dash: ['Space'], pause: ['KeyP', 'Escape'], restart: ['KeyR'],
};

export interface Settings {
  sound: number;
  music: number;
  assist: Assist;
  bullet: number;
  shake: boolean;
  reducedMotion: boolean;
  contrast: boolean;
  colorBlind: boolean;
  ghost: boolean;
  keys: KeyMap;
}

export interface DayRecord { tries: number; best: number; chain: number; medal: Medal; done: boolean; archive: number; archiveMedal: Medal }
export interface BestRecord { best: number; chain: number; medal: Medal }
export interface StageRecord { stars: number; best: number }
export interface HistoryItem { mode: Mode; score: number; chain: number; kills: number; medal: Medal; day: DayKey; note: string }

export interface SaveData {
  version: typeof SAVE_VERSION;
  profile: { name: string; color: string; style: StyleId };
  settings: Settings;
  tutorialDone: boolean;
  stats: { bestScore: number; bestChain: number; bestMulti: number; kills: number; runs: number; dashes: number; slices: number; medals: MedalCounts };
  streak: { current: number; best: number; last: DayKey | null };
  days: Record<DayKey, DayRecord>;
  weeks: Record<DayKey, BestRecord>;
  stages: Record<string, StageRecord>;
  endless: BestRecord;
  bossRush: { best: number; time: number | null };
  versus: { games: number };
  ghosts: Record<DayKey, { score: number; path: number[] }>;
  history: HistoryItem[];
}

export const defaultSettings = (): Settings => ({
  sound: 0.8, music: 0.6, assist: 'light', bullet: 0.7, shake: true, reducedMotion: false, contrast: false, colorBlind: false, ghost: true,
  keys: structuredClone(DEFAULT_KEYS),
});

export const newSave = (): SaveData => ({
  version: SAVE_VERSION,
  profile: { name: 'Needle', color: 'glacier', style: 'beam' },
  settings: defaultSettings(),
  tutorialDone: false,
  stats: { bestScore: 0, bestChain: 0, bestMulti: 0, kills: 0, runs: 0, dashes: 0, slices: 0, medals: { bronze: 0, silver: 0, gold: 0, unbroken: 0 } },
  streak: { current: 0, best: 0, last: null },
  days: {}, weeks: {}, stages: {},
  endless: { best: 0, chain: 0, medal: 'none' },
  bossRush: { best: 0, time: null },
  versus: { games: 0 },
  ghosts: {},
  history: [],
});

// ---------- reading ----------

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, d: number, lo = 0, hi = 1e12): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const whole = (v: unknown, d = 0, hi = 1e12): number => Math.floor(num(v, d, 0, hi));
const bool = (v: unknown, d: boolean): boolean => (typeof v === 'boolean' ? v : d);
const medal = (v: unknown): Medal => (MEDALS.includes(v as Medal) ? (v as Medal) : 'none');
export const cleanName = (v: unknown): string => (typeof v === 'string' ? v.replace(/[\p{C}<>]/gu, '').trim().slice(0, 16) : '') || 'Needle';

/** Each migration turns version N into N + 1. Never edit an old one; add a new one. */
const MIGRATIONS: Record<number, (o: Obj) => Obj> = {
  // 1: one flat object: { v: 1, name, best, chain, muted, tut }
  1: (o) => ({
    version: 2,
    profile: { name: o.name, color: 'glacier' },
    settings: { volume: o.muted === true ? 0 : 0.8 },
    tutorialDone: o.tut === true,
    stats: { bestScore: o.best, bestChain: o.chain },
  }),
  // 2: one volume for everything, one key per action, and medals were a plain list.
  2: (o) => {
    const s = isObj(o.settings) ? o.settings : {};
    const { volume, keys, ...rest } = s;
    const stats = isObj(o.stats) ? o.stats : {};
    const list = Array.isArray(stats.medals) ? (stats.medals as unknown[]) : null;
    const count = (m: string): number => (list ? list.filter((x) => x === m).length : 0);
    const oldKeys = isObj(keys) ? Object.fromEntries(Object.entries(keys).map(([k, v]) => [k, typeof v === 'string' ? [v] : v])) : undefined;
    return {
      ...o, version: 3,
      settings: { ...rest, sound: volume, music: typeof volume === 'number' ? volume * 0.75 : undefined, keys: oldKeys },
      stats: { ...stats, medals: list ? { bronze: count('bronze'), silver: count('silver'), gold: count('gold'), unbroken: count('unbroken') } : stats.medals },
    };
  },
};

export type ParseResult = { ok: true; data: SaveData; migrated: boolean } | { ok: false; reason: 'broken' | 'newer' };

export function parseSave(text: string): ParseResult {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return { ok: false, reason: 'broken' }; }
  if (!isObj(raw)) return { ok: false, reason: 'broken' };
  let o = raw;
  let v = typeof o.version === 'number' ? o.version : typeof o.v === 'number' ? o.v : NaN;
  if (v > SAVE_VERSION) return { ok: false, reason: 'newer' };
  const from = v;
  while (v < SAVE_VERSION) {
    const up = MIGRATIONS[v];
    if (!up) return { ok: false, reason: 'broken' };
    o = up(o);
    v++;
  }
  if (v !== SAVE_VERSION) return { ok: false, reason: 'broken' };
  // The big parts must at least be the right kind of thing; small slips are repaired.
  for (const k of ['profile', 'settings', 'stats'] as const) if (!isObj(o[k])) return { ok: false, reason: 'broken' };
  return { ok: true, data: repair(o), migrated: from !== SAVE_VERSION };
}

function repair(o: Obj): SaveData {
  const d = newSave();
  const p = o.profile as Obj, s = o.settings as Obj, t = o.stats as Obj;
  const m = isObj(t.medals) ? t.medals : {};
  d.stats = {
    bestScore: whole(t.bestScore, 0, MAX_SCORE), bestChain: whole(t.bestChain), bestMulti: whole(t.bestMulti), kills: whole(t.kills), runs: whole(t.runs), dashes: whole(t.dashes), slices: whole(t.slices),
    medals: { bronze: whole(m.bronze), silver: whole(m.silver), gold: whole(m.gold), unbroken: whole(m.unbroken) },
  };
  const style = STYLES.find((x) => x.id === p.style);
  d.profile = {
    name: cleanName(p.name),
    color: COLORS.some((c) => c.id === p.color) ? (p.color as string) : 'glacier',
    style: style && isUnlocked(style, d.stats.medals) ? style.id : 'beam',
  };
  const keys = isObj(s.keys) ? s.keys : {};
  const km = structuredClone(DEFAULT_KEYS);
  for (const a of ACTIONS) {
    const list = keys[a];
    if (Array.isArray(list) && list.length && list.every((k) => typeof k === 'string' && k.length < 32)) km[a] = list.slice(0, 2) as string[];
  }
  d.settings = {
    sound: num(s.sound, 0.8, 0, 1), music: num(s.music, 0.6, 0, 1), assist: s.assist === 'off' ? 'off' : 'light', bullet: num(s.bullet, 0.7, 0, 1),
    shake: bool(s.shake, true), reducedMotion: bool(s.reducedMotion, false), contrast: bool(s.contrast, false), colorBlind: bool(s.colorBlind, false), ghost: bool(s.ghost, true), keys: km,
  };
  d.tutorialDone = bool(o.tutorialDone, false);
  if (isObj(o.streak)) {
    const last = isDay(o.streak.last) ? o.streak.last : null;
    const current = last ? whole(o.streak.current) : 0;
    d.streak = { current, best: Math.max(current, whole(o.streak.best)), last };
  }
  const best = (r: Obj): BestRecord => ({ best: whole(r.best, 0, MAX_SCORE), chain: whole(r.chain), medal: medal(r.medal) });
  if (isObj(o.days)) for (const [k, r] of Object.entries(o.days)) if (isDay(k) && isObj(r)) {
    d.days[k] = { ...best(r), tries: whole(r.tries, 0, DAILY_TRIES), done: bool(r.done, false), archive: whole(r.archive, 0, MAX_SCORE), archiveMedal: medal(r.archiveMedal) };
  }
  if (isObj(o.weeks)) for (const [k, r] of Object.entries(o.weeks)) if (isDay(k) && isObj(r)) d.weeks[k] = best(r);
  if (isObj(o.stages)) for (const [k, r] of Object.entries(o.stages)) if (/^([1-9]|1\d|20)$/.test(k) && isObj(r)) d.stages[k] = { stars: whole(r.stars, 0, 3), best: whole(r.best, 0, MAX_SCORE) };
  if (isObj(o.endless)) d.endless = best(o.endless);
  if (isObj(o.bossRush)) d.bossRush = { best: whole(o.bossRush.best, 0, MAX_SCORE), time: typeof o.bossRush.time === 'number' ? num(o.bossRush.time, 0) : null };
  if (isObj(o.versus)) d.versus = { games: whole(o.versus.games) };
  if (isObj(o.ghosts)) for (const [k, g] of Object.entries(o.ghosts)) {
    if (isDay(k) && isObj(g) && Array.isArray(g.path) && g.path.length < 20_000 && g.path.every((n) => typeof n === 'number' && Number.isFinite(n))) d.ghosts[k] = { score: whole(g.score, 0, MAX_SCORE), path: g.path as number[] };
  }
  if (Array.isArray(o.history)) for (const h of o.history.slice(0, HISTORY_MAX) as unknown[]) {
    if (isObj(h) && MODES.includes(h.mode as Mode)) d.history.push({ mode: h.mode as Mode, score: whole(h.score, 0, MAX_SCORE), chain: whole(h.chain), kills: whole(h.kills), medal: medal(h.medal), day: isDay(h.day) ? h.day : '2026-12-07', note: typeof h.note === 'string' ? h.note.slice(0, 60) : '' });
  }
  return d;
}
const MODES: readonly Mode[] = ['daily', 'archive', 'campaign', 'endless', 'practice', 'tutorial', 'weekly', 'bossrush', 'versus'];

// ---------- playing ----------

export interface RunResult {
  mode: Mode;
  /** Day or week key for dated runs. */
  key: DayKey | null;
  stage: number | null;
  stars: number;
  score: number;
  chain: number;
  kills: number;
  multi: number;
  dashes: number;
  slices: number;
  medal: Medal;
  reason: OverReason;
  seconds: number;
  note: string;
  ghost: number[] | null;
}

const emptyDay = (): DayRecord => ({ tries: 0, best: 0, chain: 0, medal: 'none', done: false, archive: 0, archiveMedal: 'none' });
export const dayRecord = (s: SaveData, key: DayKey): DayRecord => s.days[key] ?? emptyDay();
export const triesLeft = (s: SaveData, key: DayKey): number => Math.max(0, DAILY_TRIES - dayRecord(s, key).tries);

/** Spend one daily try (called on the first dash, so opening the screen is free). */
export function useTry(s: SaveData, key: DayKey): SaveData {
  const d = dayRecord(s, key);
  return { ...s, days: { ...s.days, [key]: { ...d, tries: Math.min(DAILY_TRIES, d.tries + 1) } } };
}

/** A daily finished on `day` counts toward the streak. Playing twice, or a clock that moves back, changes nothing. */
export function bumpStreak(st: SaveData['streak'], day: DayKey): SaveData['streak'] {
  if (!st.last) return { current: 1, best: Math.max(1, st.best), last: day };
  const gap = daysBetween(st.last, day);
  if (gap <= 0) return st;
  const current = gap === 1 ? st.current + 1 : 1;
  return { current, best: Math.max(st.best, current), last: day };
}

/** The streak to show today: it is over once a whole day was missed. */
export const liveStreak = (st: SaveData['streak'], today: DayKey): number => (st.last && daysBetween(st.last, today) <= 1 ? st.current : 0);

/** Fold a finished run into the save. Bests and medals can only go up. */
export function applyRun(s: SaveData, r: RunResult, today: DayKey): SaveData {
  const n: SaveData = { ...s, stats: { ...s.stats, medals: { ...s.stats.medals } } };
  if (r.mode === 'practice' || r.mode === 'tutorial') return n;
  if (r.mode === 'versus') { n.versus = { games: s.versus.games + 1 }; return n; }
  const t = n.stats;
  t.runs++;
  t.kills += r.kills;
  t.dashes += r.dashes;
  t.slices += r.slices;
  t.bestScore = Math.max(t.bestScore, r.score);
  t.bestChain = Math.max(t.bestChain, r.chain);
  t.bestMulti = Math.max(t.bestMulti, r.multi);

  if (r.mode === 'daily' && r.key) {
    const d = dayRecord(s, r.key);
    const top = betterMedal(d.medal, r.medal);
    if (top !== d.medal) {
      // One medal per day: upgrading swaps the old one for the better one.
      if (d.medal !== 'none') t.medals[d.medal]--;
      if (top !== 'none') t.medals[top]++;
    }
    n.days = { ...s.days, [r.key]: { ...d, best: Math.max(d.best, r.score), chain: Math.max(d.chain, r.chain), medal: top, done: true } };
    n.streak = bumpStreak(s.streak, r.key);
    if (r.ghost && r.score >= d.best && r.score > 0) {
      const all = { ...s.ghosts, [r.key]: { score: r.score, path: r.ghost } };
      n.ghosts = Object.fromEntries(Object.keys(all).sort().slice(-GHOSTS_MAX).map((k) => [k, all[k]]));
    }
  } else if (r.mode === 'archive' && r.key) {
    const d = dayRecord(s, r.key);
    n.days = { ...s.days, [r.key]: { ...d, archive: Math.max(d.archive, r.score), archiveMedal: betterMedal(d.archiveMedal, r.medal) } };
  } else if (r.mode === 'weekly' && r.key) {
    n.weeks = { ...s.weeks, [r.key]: better(s.weeks[r.key], r) };
  } else if (r.mode === 'endless') {
    n.endless = better(s.endless, r);
  } else if (r.mode === 'campaign' && r.stage) {
    const old = s.stages[r.stage] ?? { stars: 0, best: 0 };
    n.stages = { ...s.stages, [r.stage]: { stars: Math.max(old.stars, r.stars), best: Math.max(old.best, r.score) } };
  } else if (r.mode === 'bossrush') {
    const won = r.reason === 'goal';
    n.bossRush = { best: Math.max(s.bossRush.best, r.score), time: won ? Math.min(s.bossRush.time ?? Infinity, r.seconds) : s.bossRush.time };
  }
  n.history = [{ mode: r.mode, score: r.score, chain: r.chain, kills: r.kills, medal: r.medal, day: today, note: r.note }, ...s.history].slice(0, HISTORY_MAX);
  return n;
}

const better = (a: BestRecord | undefined, r: RunResult): BestRecord => ({ best: Math.max(a?.best ?? 0, r.score), chain: Math.max(a?.chain ?? 0, r.chain), medal: betterMedal(a?.medal ?? 'none', r.medal) });

/** Stage 1 is open; each cleared stage opens the next. */
export const stageOpen = (s: SaveData, n: number): boolean => n === 1 || (s.stages[n - 1]?.stars ?? 0) > 0;
export const stagesCleared = (s: SaveData): number => Object.values(s.stages).filter((x) => x.stars > 0).length;
