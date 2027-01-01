import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { LAYOUTS, makeArena, TWIST_INFO } from '../../src/core/arena.ts';
import { assistAngle, ASSIST_CONE } from '../../src/core/assist.ts';
import { botInput, makeBot, PERFECT, SKILLED } from '../../src/core/bot.ts';
import { goalText, STAGES, stageConfig, starsFor } from '../../src/core/campaign.ts';
import { RADIUS, TUNE } from '../../src/core/constants.ts';
import { addDays, EPOCH, keyOfDayNumber, weekday } from '../../src/core/dates.ts';
import { angleDiff, keepIn, pushOut, rectDistance } from '../../src/core/geom.ts';
import { bossRush, daily, endless, practice, tutorial, versus, weekly } from '../../src/core/modes.ts';
import { hash, int, makeRng, next } from '../../src/core/rng.ts';
import { medalFor, toScore } from '../../src/core/scoring.ts';
import { APPEAR_CLEAR, cloneWorld, createWorld, replay, scoreOf, step } from '../../src/core/sim.ts';
import { startTutorial, TUTORIAL, tutorialStep } from '../../src/core/tutorial.ts';
import { SPAWN_KINDS, type RunConfig, type Twist, type World } from '../../src/core/types.ts';
import { boundsAt, genWave, isFree, waveBudget } from '../../src/core/waves.ts';
import { dash, lab, masher, put } from './helpers.ts';

const day = fc.integer({ min: 1, max: 4000 }).map(keyOfDayNumber);
const seed = fc.nat(0xffffffff);
const twists = Object.keys(TWIST_INFO) as Twist[];
const fingerprint = (w: World): string => JSON.stringify([w.tick, w.time, w.players, w.enemies, w.orbs, w.pending, w.waveIndex, w.boss, w.over]);
const play = (cfg: RunConfig, s: number, ticks: number, check?: (w: World) => void): World => {
  const w = createWorld(cfg), m = masher(s);
  for (let i = 0; i < ticks && !w.over; i++) { step(w, m(w)); check?.(w); }
  return w;
};

describe('random numbers', () => {
  it('same seed, same numbers', () => {
    fc.assert(fc.property(seed, (s) => { const a = makeRng(s), b = makeRng(s); for (let i = 0; i < 20; i++) if (next(a) !== next(b)) return false; return true; }));
  });
  it('stays in range and covers it evenly', () => {
    const r = makeRng(5), count = [0, 0, 0, 0];
    for (let i = 0; i < 8000; i++) { const v = next(r); expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThan(1); count[Math.floor(v * 4)]++; }
    for (const c of count) expect(Math.abs(c - 2000)).toBeLessThan(200);
  });
  it('int includes both ends', () => {
    const r = makeRng(1), seen = new Set<number>();
    for (let i = 0; i < 200; i++) seen.add(int(r, 2, 4));
    expect([...seen].sort()).toEqual([2, 3, 4]);
  });
  it('neighbouring days get unrelated seeds', () => {
    const s = new Set<number>();
    for (let i = 0; i < 2000; i++) s.add(hash(addDays(EPOCH, i)));
    expect(s.size).toBe(2000);
  });
});

describe('geometry', () => {
  const rect = fc.record({ x: fc.integer({ min: 0, max: 500 }), y: fc.integer({ min: 0, max: 500 }), w: fc.integer({ min: 10, max: 300 }), h: fc.integer({ min: 10, max: 300 }) });
  it('a pushed circle no longer overlaps the wall', () => {
    fc.assert(fc.property(rect, fc.integer({ min: 0, max: 800 }), fc.integer({ min: 0, max: 800 }), fc.integer({ min: 5, max: 40 }), (r, x, y, rad) => { const p = pushOut(x, y, rad, r); return p ? rectDistance(p.x, p.y, r) >= rad - 1e-6 : rectDistance(x, y, r) >= rad - 1e-6; }));
  });
  it('keepIn always ends inside', () => {
    fc.assert(fc.property(fc.integer({ min: -900, max: 2000 }), fc.integer({ min: -900, max: 2000 }), (x, y) => { const b = { x: 100, y: 50, w: 800, h: 600 }; const p = keepIn(x, y, 11, b) ?? { x, y }; return p.x >= 111 && p.x <= 889 && p.y >= 61 && p.y <= 639; }));
  });
  it('angleDiff takes the short way round', () => {
    fc.assert(fc.property(fc.double({ min: -20, max: 20, noNaN: true }), fc.double({ min: -20, max: 20, noNaN: true }), (a, b) => { const d = angleDiff(a, b); return Math.abs(d) <= Math.PI + 1e-9 && Math.abs(Math.cos(a + d) - Math.cos(b)) < 1e-6; }));
  });
});

describe('the same seed and inputs give the same run', () => {
  it('on any daily', () => {
    fc.assert(fc.property(day, seed, (k, s) => fingerprint(play(daily(k).config, s, 900)) === fingerprint(play(daily(k).config, s, 900))), { numRuns: 25 });
  });
  it('in endless', () => {
    fc.assert(fc.property(seed, (s) => fingerprint(play(endless(s), s + 1, 900)) === fingerprint(play(endless(s), s + 1, 900))), { numRuns: 20 });
  });
  it('the recorded log alone rebuilds the run exactly', () => {
    fc.assert(fc.property(day, seed, (k, s) => { const cfg = daily(k).config, w = play(cfg, s, 1500); return fingerprint(replay(cfg, w.log, w.tick)) === fingerprint(w); }), { numRuns: 20 });
  });
  it('a full bot run replays to the same score', () => {
    const cfg = daily('2027-02-14').config, w = createWorld(cfg), b = makeBot(SKILLED, 4);
    while (!w.over) step(w, [botInput(b, w)]);
    const r = replay(cfg, w.log);
    expect(r.players[0].raw).toBe(w.players[0].raw);
    expect(r.lines.length).toBe(w.lines.length);
    expect(r.marks).toEqual(w.marks);
  });
  it('survives a trip through JSON', () => {
    const cfg = daily('2027-03-03').config, w = play(cfg, 9, 1200);
    expect(fingerprint(replay(JSON.parse(JSON.stringify(cfg)), JSON.parse(JSON.stringify(w.log)), w.tick))).toBe(fingerprint(w));
  });
  it('a clone plays on exactly like the original and leaves it alone', () => {
    const w = play(daily('2027-01-10').config, 3, 700);
    w.over = null;
    const c = cloneWorld(w), before = fingerprint(w), m1 = masher(1), m2 = masher(1);
    for (let i = 0; i < 300; i++) step(c, m1(c));
    expect(fingerprint(w)).toBe(before);
    for (let i = 0; i < 300; i++) step(w, m2(w));
    expect(fingerprint(w)).toBe(fingerprint(c));
  });
});

describe('the same date gives the same arena', () => {
  it('for any date', () => {
    fc.assert(fc.property(day, (k) => JSON.stringify(daily(k)) === JSON.stringify(daily(k))));
  });
  it('and the same waves', () => {
    fc.assert(fc.property(day, fc.nat(40), (k, i) => { const a = daily(k).config, b = daily(k).config; return JSON.stringify(genWave(a.waves!, a.arena, i)) === JSON.stringify(genWave(b.waves!, b.arena, i)); }));
  });
  it('archive days use the very same arena', () => {
    const a = daily('2027-01-05').config, b = daily('2027-01-05', 'archive').config;
    expect({ ...b, mode: 'daily' }).toEqual(a);
  });
  it('different dates differ', () => {
    const s = new Set<string>();
    for (let i = 1; i <= 300; i++) { const c = daily(keyOfDayNumber(i)).config; s.add(JSON.stringify([2, 3, 4].map((n) => genWave(c.waves!, c.arena, n)))); }
    expect(s.size).toBe(300);
  });
  it('every twist and layout turns up', () => {
    const t = new Set<string>(), l = new Set<string>();
    for (let i = 1; i <= 120; i++) { const d = daily(keyOfDayNumber(i)); t.add(d.twist); l.add(d.config.arena.layout); }
    expect(t.size).toBe(twists.length);
    expect(l.size).toBe(LAYOUTS.length);
  });
  it('gets harder from Monday to Sunday', () => {
    const monday = EPOCH;
    const levels = [0, 1, 2, 3, 4, 5, 6].map((i) => daily(addDays(monday, i)));
    levels.forEach((d, i) => { expect(d.level).toBe(i + 1); expect(weekday(d.key)).toBe(i); });
    for (let i = 1; i < 7; i++) {
      const a = levels[i - 1].config.waves!, b = levels[i].config.waves!;
      expect(b.speed).toBeGreaterThan(a.speed);
      expect(b.interval).toBeLessThanOrEqual(a.interval);
      expect(waveBudget(b, 10)).toBeGreaterThan(waveBudget(a, 10));
      expect(Object.keys(b.weights).length).toBeGreaterThanOrEqual(Object.keys(a.weights).length);
    }
  });
});

describe('spawning', () => {
  it('waves never place anything inside a wall, a pad or outside', () => {
    fc.assert(fc.property(day, fc.nat(60), (k, i) => { const c = daily(k).config; return genWave(c.waves!, c.arena, i).every((s) => isFree(c.arena, { x: 0, y: 0, w: c.arena.w, h: c.arena.h }, s.x, s.y, RADIUS[s.kind])); }), { numRuns: 300 });
  });
  it('nothing appears on top of the spark or in a wall, on any day, however you move', () => {
    fc.assert(fc.property(day, seed, (k, s) => {
      let ok = true;
      play({ ...daily(k).config, invincible: true }, s, 2400, (w) => {
        for (const e of w.events) {
          if (e.type !== 'spawn') continue;
          const p = w.players[0];
          if (Math.hypot(p.x - e.x, p.y - e.y) < APPEAR_CLEAR - 16) ok = false;
          for (const r of w.cfg.arena.walls) if (rectDistance(e.x, e.y, r) < RADIUS[e.kind] - 0.01) ok = false;
        }
      });
      return ok;
    }), { numRuns: 30 });
  });
  it('enemies and sparks always stay inside the arena and out of walls', () => {
    fc.assert(fc.property(day, seed, (k, s) => {
      let ok = true;
      play({ ...daily(k).config, invincible: true }, s, 1800, (w) => {
        const b = w.bounds;
        for (const q of [...w.enemies, ...w.players]) if (!Number.isFinite(q.x) || q.x < b.x - 1 || q.y < b.y - 1 || q.x > b.x + b.w + 1 || q.y > b.y + b.h + 1) ok = false;
        for (const r of w.cfg.arena.walls) { const p = w.players[0]; if (rectDistance(p.x, p.y, r) < 0.5) ok = false; }
      });
      return ok;
    }), { numRuns: 25 });
  });
  it('the start is always clear', () => {
    fc.assert(fc.property(day, (k) => { const a = daily(k).config.arena; return isFree(a, { x: 0, y: 0, w: a.w, h: a.h }, a.start.x, a.start.y, 60); }));
  });
  it('every wave has a target within one dash of a safe spot', () => {
    fc.assert(fc.property(day, fc.nat(40), (k, i) => {
      const c = daily(k).config, wave = genWave(c.waves!, c.arena, i), all = { x: 0, y: 0, w: c.arena.w, h: c.arena.h };
      const easy = wave.filter((s) => s.kind === 'drifter' || s.kind === 'splitter' || s.kind === 'charger');
      return easy.some((s) => {
        for (let a = 0; a < 24; a++) for (const d of [110, 150, 190, 230]) {
          const x = s.x + Math.cos((a * Math.PI) / 12) * d, y = s.y + Math.sin((a * Math.PI) / 12) * d;
          if (!isFree(c.arena, all, x, y, TUNE.playerR + 2)) continue;
          if (wave.some((o) => Math.hypot(o.x - x, o.y - y) < RADIUS[o.kind] + 45)) continue;
          // The straight line must be open too.
          let clear = true;
          for (let t = 0; t <= d; t += 8) if (!isFree(c.arena, all, x + ((s.x - x) * t) / d, y + ((s.y - y) * t) / d, TUNE.playerR)) clear = false;
          if (clear) return true;
        }
        return false;
      });
    }), { numRuns: 300 });
  });
  it('waves are never empty and never absurd', () => {
    fc.assert(fc.property(day, fc.nat(200), (k, i) => { const c = daily(k).config, n = genWave(c.waves!, c.arena, i).length; return n >= 2 && n <= 14; }));
  });
  it('the first waves only bring warm-up shapes', () => {
    fc.assert(fc.property(day, (k) => { const c = daily(k).config; return [0, 1].every((i) => genWave(c.waves!, c.arena, i).every((s) => s.kind === 'drifter' || s.kind === 'splitter')); }));
  });
  it('closing walls shrink smoothly to their final size', () => {
    const a = makeArena(makeRng(1), 'open', ['shrink']);
    expect(boundsAt(a, 0, 90).w).toBe(1200);
    expect(boundsAt(a, 90, 90).w).toBeCloseTo(1200 * TUNE.shrinkTo);
    expect(boundsAt(a, 500, 90).w).toBeCloseTo(1200 * TUNE.shrinkTo);
    expect(boundsAt(a, 45, 90).w).toBeLessThan(1200);
  });
});

describe('scores in real runs', () => {
  it('stay within 0 to 1,000,000 and never drop', () => {
    fc.assert(fc.property(day, seed, (k, s) => { let last = 0, ok = true; play(daily(k).config, s, 3000, (w) => { const v = scoreOf(w); if (v < last || v > 1_000_000) ok = false; last = v; }); return ok; }), { numRuns: 25 });
  });
  it('Unbroken only ever goes to a 40 chain with the second chance unused', () => {
    for (let i = 1; i <= 24; i++) {
      const cfg = daily(keyOfDayNumber(i)).config, w = createWorld(cfg), b = makeBot(i % 2 ? PERFECT : SKILLED, i);
      while (!w.over) step(w, [botInput(b, w)]);
      const p = w.players[0], s = toScore(p.raw);
      if (medalFor(s, p.bestChain, p.shieldUsed) === 'unbroken') { expect(p.bestChain).toBeGreaterThanOrEqual(40); expect(p.shieldUsed).toBe(false); expect(s).toBeGreaterThanOrEqual(800_000); }
    }
  });
});

describe('modes', () => {
  it('every layout and twist makes a legal arena', () => {
    for (const l of LAYOUTS) for (const t of twists) for (let s = 0; s < 8; s++) {
      const a = makeArena(makeRng(s), l, t === 'none' ? [] : [t]);
      expect(isFree(a, { x: 0, y: 0, w: a.w, h: a.h }, a.start.x, a.start.y, 50)).toBe(true);
      if (t === 'pads') expect(a.pads.length).toBeGreaterThan(0);
      for (const r of a.walls) { expect(r.x).toBeGreaterThan(40); expect(r.y).toBeGreaterThan(40); expect(r.x + r.w).toBeLessThan(1160); expect(r.y + r.h).toBeLessThan(760); }
    }
  });
  it('the weekly arena is the same all week and changes on Monday', () => {
    const a = weekly('2027-01-04'), b = weekly('2027-01-10'), c = weekly('2027-01-11');
    expect(b).toEqual(a);
    expect(c.key).not.toBe(a.key);
    expect(a.config.arena.twists).toHaveLength(2);
    expect(a.names).toHaveLength(3);
  });
  it('endless never has a time limit and keeps growing', () => {
    const c = endless(5);
    expect(c.duration).toBeNull();
    expect(waveBudget(c.waves!, 30)).toBeGreaterThan(waveBudget(c.waves!, 5));
  });
  it.each(SPAWN_KINDS)('practice with only %s brings only that', (k) => {
    const c = practice({ kinds: [k], twist: 'none', layout: 'open', size: 5, invincible: true }, 3);
    for (let i = 0; i < 6; i++) for (const s of genWave(c.waves!, c.arena, i)) expect(s.kind).toBe(k);
  });
  it('boss rush lines up all four bosses', () => {
    expect(bossRush(1).bosses).toEqual(['bulwark', 'pinwheel', 'lodestone', 'axiom']);
  });
  it('versus is for two and has a clock', () => {
    expect(versus(1)).toMatchObject({ players: 2, duration: 75, bullet: 0 });
  });
});

describe('campaign', () => {
  it('has 20 stages with a boss every 5', () => {
    expect(STAGES).toHaveLength(20);
    expect(STAGES.filter((s) => s.boss).map((s) => s.n)).toEqual([5, 10, 15, 20]);
    expect(new Set(STAGES.map((s) => s.boss).filter(Boolean)).size).toBe(4);
  });
  it('brings in every enemy and every twist along the way', () => {
    const k = new Set(STAGES.flatMap((s) => Object.keys(s.weights)));
    expect(k.size).toBe(SPAWN_KINDS.length);
    expect(new Set(STAGES.map((s) => s.twist)).size).toBe(twists.length);
  });
  it.each(STAGES.map((s) => [s.n, s] as const))('stage %i builds, has a name, a tip and a goal', (n, s) => {
    const c = stageConfig(s);
    expect(c.mode).toBe('campaign');
    expect(s.name.length && s.tip.length && goalText(s.goal).length).toBeTruthy();
    expect(JSON.stringify(stageConfig(s))).toBe(JSON.stringify(c));
    expect(c.waves === null).toBe(s.boss !== null);
    expect(n).toBe(s.n);
  });
  it('gives 1 to 3 stars, and none for losing', () => {
    const s = STAGES[0];
    expect(starsFor(s, false, false, 99)).toBe(0);
    expect(starsFor(s, true, true, 0)).toBe(1);
    expect(starsFor(s, true, false, 0)).toBe(2);
    expect(starsFor(s, true, false, s.star)).toBe(3);
  });
});

describe('aim assist', () => {
  it('off changes nothing', () => {
    const w = lab();
    put(w, 'drifter', 720, 410);
    expect(assistAngle(w, 0, 0, 'off')).toBe(0);
  });
  it('light turns toward a near miss, and never past its cone', () => {
    fc.assert(fc.property(fc.double({ min: -3, max: 3, noNaN: true }), (a) => { const w = lab(); put(w, 'drifter', 720, 410); return Math.abs(assistAngle(w, 0, a, 'light') - a) <= ASSIST_CONE; }));
    const w = lab();
    put(w, 'drifter', 750, 418);
    expect(assistAngle(w, 0, 0, 'light')).toBeGreaterThan(0.05);
  });
  it('does not pull you into a shield', () => {
    const w = lab();
    put(w, 'shield', 750, 418, { facing: Math.PI });
    expect(assistAngle(w, 0, 0, 'light')).toBe(0);
  });
});

describe('tutorial', () => {
  it('has the four promised lessons in order', () => {
    expect(TUTORIAL.map((t) => t.id)).toEqual(['dash', 'refund', 'bullet', 'multi']);
    for (const t of TUTORIAL) for (const d of ['mouse', 'keys', 'touch', 'pad'] as const) expect(t.text(d).length).toBeGreaterThan(20);
  });
  it('can be finished from start to end by a simple player', () => {
    const w = createWorld(tutorial()), t = startTutorial(), b = makeBot(PERFECT, 2);
    for (let i = 0; i < 120 * 120 && !t.done; i++) {
      const a = t.step === 0 ? (i % 200 === 0 ? i : null) : botInput(b, w);
      step(w, [a]);
      tutorialStep(t, w, w.events, 1 / 120);
    }
    expect(t.done).toBe(true);
  });
  it('counts lessons only from the right action', () => {
    const w = lab({ mode: 'tutorial' }), t = startTutorial();
    tutorialStep(t, w, dash(w, 0), 0);
    expect(t).toMatchObject({ step: 0, count: 1 });
  });
});
