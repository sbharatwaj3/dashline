import { CHARGE, TUNE } from './constants.ts';
import { tracePath } from './dash.ts';
import { isOpen } from './enemies.ts';
import { weakPos } from './bosses.ts';
import { TAU } from './geom.ts';
import { makeRng, next, type Rng } from './rng.ts';
import { canDash, cloneWorld, createWorld, step } from './sim.ts';
import type { RunConfig, World } from './types.ts';

/** A built-in player. It proves runs are survivable, tunes medals, and plays the title screen. */
export interface BotSkill {
  /** Real seconds between seeing a landing and the next dash. */
  reaction: number;
  /** Aim wobble in radians. */
  wobble: number;
  /** Chance to take a good-enough dash instead of the best one. */
  sloppy: number;
  /** Look ahead by simulating: slower, but very hard to kill. */
  careful?: boolean;
}
export const PERFECT: BotSkill = { reaction: 0, wobble: 0, sloppy: 0 };
/** Plays to survive, checking every move in a copy of the world first. */
export const GUARDIAN: BotSkill = { reaction: 0, wobble: 0, sloppy: 0, careful: true };
export const SKILLED: BotSkill = { reaction: 0.3, wobble: 0.06, sloppy: 0.3 };
export const AVERAGE: BotSkill = { reaction: 0.45, wobble: 0.11, sloppy: 0.55 };
export const BEGINNER: BotSkill = { reaction: 0.75, wobble: 0.2, sloppy: 0.9 };

export interface Bot { skill: BotSkill; rng: Rng; wait: number }
export const makeBot = (skill: BotSkill, seed = 1): Bot => ({ skill, rng: makeRng(seed), wait: skill.reaction });

interface Option { angle: number; value: number; kills: number; safe: number }

/** How safe is it to stand here for a moment? Bigger is safer; under 0 is a hit. */
function safety(w: World, x: number, y: number, gone: Set<number>, ahead: number): number {
  let s = 200;
  for (const e of w.enemies) {
    if (e.dead || gone.has(e.id)) continue;
    let d = Math.hypot(e.x - x, e.y - y) - e.r - TUNE.playerR;
    if (e.kind === 'charger' && (e.state === 1 || e.state === 2)) {
      // Stay off the rush line.
      const dx = x - e.x, dy = y - e.y, fx = Math.cos(e.facing), fy = Math.sin(e.facing);
      const along = dx * fx + dy * fy;
      const side = Math.abs(dx * fy - dy * fx);
      if (along > -10 && along < CHARGE.speed * CHARGE.rush + 30 && side < e.r + 26) d = Math.min(d, side - e.r - 24);
    }
    s = Math.min(s, d);
  }
  for (const o of w.orbs) {
    if (o.dead) continue;
    const ox = o.x + o.vx * ahead, oy = o.y + o.vy * ahead;
    s = Math.min(s, Math.hypot(ox - x, oy - y) - 22, Math.hypot(o.x - x, o.y - y) - 18);
  }
  for (const q of w.pending) if (q.t < 0.35) s = Math.min(s, Math.hypot(q.x - x, q.y - y) - 30);
  if (w.boss) s = Math.min(s, Math.hypot(w.boss.x - x, w.boss.y - y) - w.boss.r - 45);
  return s;
}

function judge(w: World, px: number, py: number, angle: number): Option {
  const pts = tracePath(w, px, py, angle);
  const gone = new Set<number>();
  let orbs = 0, boss = false;
  const cut = new Set<number>();
  let ex = pts[pts.length - 2], ey = pts[pts.length - 1];
  const near = w.enemies.filter((e) => !e.dead && (e.kind !== 'shard' || e.age >= TUNE.shardSlip) && Math.hypot(e.x - px, e.y - py) < 480);
  const wp = w.boss && w.boss.intro <= 0 ? weakPos(w.boss, w.boss.next) : null;
  outer: for (let i = 2; i < pts.length; i += 4) {
    const x = pts[i], y = pts[i + 1];
    for (const e of near) {
      if (gone.has(e.id)) continue;
      const dx = x - e.x, dy = y - e.y;
      const d = Math.hypot(dx, dy);
      if (d > e.r + TUNE.hitR - 5) continue;
      if (isOpen(e, dx / (d || 1), dy / (d || 1))) gone.add(e.id);
      else { ex = e.x + (dx / (d || 1)) * 90; ey = e.y + (dy / (d || 1)) * 90; break outer; }
    }
    for (const o of w.orbs) if (!cut.has(o.id) && Math.hypot(o.x - x, o.y - y) < 26) { cut.add(o.id); orbs++; }
    if (wp && !boss && Math.hypot(wp.x - x, wp.y - y) < 36) boss = true;
  }
  const kills = gone.size + (boss ? 1 : 0);
  const safe = safety(w, ex, ey, gone, 0.35);
  let follow = 0;
  for (const e of near) if (!gone.has(e.id) && e.kind !== 'shield' && e.kind !== 'elite' && Math.hypot(e.x - ex, e.y - ey) < TUNE.dashReach + 20) follow++;
  const value = kills * 1.2 + (boss ? 3 : 0) + (kills ? orbs * 0.3 : orbs * 0.6) + Math.min(3, follow) * 0.5 + (safe < 14 ? -6 + safe * 0.1 : Math.min(60, safe) * 0.02);
  return { angle, value, kills: kills + orbs, safe };
}

/** The angle this bot wants to dash right now, or null to wait. */
export function botInput(b: Bot, w: World, id = 0): number | null {
  const p = w.players[id];
  if (!canDash(w, id)) { b.wait = b.skill.reaction; return null; }
  if (b.wait > 0) { b.wait -= 1 / 120; return null; }
  if (w.tick % 3) return null;
  const here = safety(w, p.x, p.y, new Set(), 0.3);
  const options: Option[] = [];
  for (const e of w.enemies) {
    const d = Math.hypot(e.x - p.x, e.y - p.y);
    if (!e.dead && d < TUNE.dashReach + e.r + 20) for (const off of [0, 0.09, -0.09]) options.push(judge(w, p.x, p.y, Math.atan2(e.y - p.y, e.x - p.x) + off));
  }
  if (w.boss && w.boss.intro <= 0) { const q = weakPos(w.boss, w.boss.next); options.push(judge(w, p.x, p.y, Math.atan2(q.y - p.y, q.x - p.x))); }
  for (const o of w.orbs) if (Math.hypot(o.x - p.x, o.y - p.y) < TUNE.dashReach) options.push(judge(w, p.x, p.y, Math.atan2(o.y - p.y, o.x - p.x)));
  const hunting = options.filter((o) => o.kills > 0 && o.safe > 8).sort((a, z) => z.value - a.value);
  if (b.skill.careful) return careful(w, id, options, hunting);
  const wobble = (a: number): number => a + (next(b.rng) + next(b.rng) - 1) * b.skill.wobble;
  if (hunting.length) {
    const i = next(b.rng) < b.skill.sloppy ? Math.floor(next(b.rng) * Math.min(4, hunting.length)) : 0;
    return wobble(hunting[i].angle);
  }
  if (here < 26) {
    for (let i = 0; i < 32; i++) options.push(judge(w, p.x, p.y, (i / 32) * TAU));
    options.sort((a, z) => Math.min(80, z.safe) + z.kills * 25 - Math.min(80, a.safe) - a.kills * 25);
    if (options[0].safe > here || here < 10) return wobble(options[0].angle);
  }
  if (w.boss && w.boss.intro <= 0 && here > 26) {
    // Nothing in reach: line up with the next weak point, but only from a safe landing.
    const q = weakPos(w.boss, w.boss.next);
    const d = Math.hypot(q.x - p.x, q.y - p.y);
    if (d > TUNE.dashReach + 20) { const o = judge(w, p.x, p.y, Math.atan2(q.y - p.y, q.x - p.x) + (next(b.rng) - 0.5)); if (o.safe > 40) return o.angle; }
  }
  return null;
}

/** Steps lived (up to a limit) after making this move, and whether it cut something. */
function foresee(w: World, id: number, angle: number | null, ticks: number): { lived: number; hit: boolean } {
  const c = cloneWorld(w), p = c.players[id];
  const cmd: (number | null)[] = [null, null];
  let hit = false, landed = angle === null ? 0 : -1;
  const used = p.shieldUsed;
  for (let t = 0; t < 400; t++) {
    cmd[id] = t === 0 ? angle : null;
    step(c, cmd);
    for (const e of c.events) if (e.type === 'land') { hit = e.hit; landed = 0; }
    if (!p.alive || p.shieldUsed !== used || c.over === 'dead') return { lived: t, hit };
    // A miss leaves you stuck on the ground, so look further past it.
    if (landed >= 0 && c.hitstop <= 0 && ++landed > (hit ? 50 : ticks)) break;
    if (c.over) break;
  }
  return { lived: 999, hit };
}

function careful(w: World, id: number, options: Option[], hunting: Option[]): number | null {
  const p = w.players[id];
  for (const o of hunting.slice(0, 9)) if (foresee(w, id, o.angle, 110).lived === 999) return o.angle;
  const stay = foresee(w, id, null, 45);
  if (stay.lived === 999) return null;
  for (let i = 0; i < 24; i++) options.push(judge(w, p.x, p.y, (i / 24) * TAU));
  options.sort((a, z) => Math.min(80, z.safe) + z.kills * 30 - Math.min(80, a.safe) - a.kills * 30);
  let best: number | null = null, lived = stay.lived;
  for (const o of options.slice(0, 40)) {
    const f = foresee(w, id, o.angle, 110);
    if (f.lived > lived) { lived = f.lived; best = o.angle; if (lived === 999) break; }
  }
  return best;
}

/** Play a whole run with a bot. */
export function botRun(cfg: RunConfig, skill: BotSkill, seed = 1, maxSeconds = 400): World {
  const w = createWorld(cfg);
  const bots = w.players.map((p) => makeBot(skill, seed + p.id));
  const limit = maxSeconds * 120;
  while (!w.over && w.tick < limit) step(w, bots.map((b, i) => botInput(b, w, i)));
  return w;
}
