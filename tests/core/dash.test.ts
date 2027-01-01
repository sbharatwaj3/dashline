import { describe, expect, it } from 'vitest';
import { DT, TUNE } from '../../src/core/constants.ts';
import { tracePath } from '../../src/core/dash.ts';
import { canDash, step } from '../../src/core/sim.ts';
import { dash, lab, of, put, run } from './helpers.ts';

describe('the dash', () => {
  it('travels the set distance in the aimed direction', () => {
    const w = lab(), p = w.players[0];
    dash(w, 0);
    expect(p.x).toBeCloseTo(600 + TUNE.dashReach, 0);
    expect(p.y).toBeCloseTo(400, 3);
  });
  it.each([0, 1, 2, 3, 4, 5].map((i) => (i * Math.PI) / 3))('goes the same distance at angle %f', (a) => {
    const w = lab(), p = w.players[0];
    dash(w, a);
    expect(Math.hypot(p.x - 600, p.y - 400)).toBeCloseTo(TUNE.dashReach, 0);
  });
  it('is over in under a sixth of a second', () => {
    const w = lab();
    step(w, [0]);
    let n = 1;
    while (w.players[0].dashing) { step(w); n++; }
    expect(n * DT).toBeLessThan(1 / 6);
  });
  it('a miss starts the recharge and the dash is refused until it ends', () => {
    const w = lab();
    dash(w, 0);
    expect(w.players[0].cooldown).toBeGreaterThan(TUNE.recharge - 0.1);
    expect(canDash(w)).toBe(false);
    step(w, [0]);
    expect(w.players[0].dashing).toBe(false);
    const ev = run(w, Math.ceil(TUNE.recharge / DT) + 1);
    expect(of(ev, 'ready')).toHaveLength(1);
    expect(canDash(w)).toBe(true);
  });
  it('a kill refunds the dash at once', () => {
    const w = lab();
    put(w, 'drifter', 720, 400);
    dash(w, 0);
    expect(w.players[0].cooldown).toBe(0);
    expect(canDash(w)).toBe(true);
  });
  it('a second dash cannot start during a dash', () => {
    const w = lab();
    step(w, [0]);
    step(w, [Math.PI]);
    expect(w.players[0].dx).toBe(1);
    expect(w.players[0].dashes).toBe(1);
  });
  it('ignores angles that are not numbers', () => {
    const w = lab();
    step(w, [NaN]);
    step(w, [Infinity]);
    expect(w.players[0].dashes).toBe(0);
  });
  it('cannot be hurt while dashing', () => {
    const w = lab();
    put(w, 'turret', 640, 400);
    put(w, 'turret', 700, 400);
    dash(w, 0);
    expect(w.players[0].alive).toBe(true);
  });
  it('stops at the outer wall when hitting it head on', () => {
    const w = lab(), p = w.players[0];
    p.x = 1100;
    dash(w, 0);
    expect(p.x).toBeCloseTo(1200 - TUNE.playerR, 3);
  });
  it('slides along a wall when it only grazes it', () => {
    const w = lab(), p = w.players[0];
    p.y = 30;
    dash(w, -0.2);
    expect(p.y).toBeCloseTo(TUNE.playerR, 0);
    expect(p.x).toBeGreaterThan(800);
  });
  it('stops at an inner wall', () => {
    const w = lab(), p = w.players[0];
    w.cfg.arena.walls.push({ x: 700, y: 300, w: 40, h: 200 });
    dash(w, 0);
    expect(p.x).toBeCloseTo(700 - TUNE.playerR, 0);
  });
  it('bounces off a pad and flies on', () => {
    const w = lab(), p = w.players[0];
    w.cfg.arena.pads.push({ x: 720, y: 400, r: 30 });
    const ev = dash(w, 0);
    expect(of(ev, 'pad')).toHaveLength(1);
    expect(p.x).toBeLessThan(600);
  });
  it('keeps gliding in low gravity, and not otherwise', () => {
    const a = lab({}, ['drift']), b = lab();
    for (const w of [a, b]) dash(w, 0);
    const xa = a.players[0].x, xb = b.players[0].x;
    run(a, 60); run(b, 60);
    expect(a.players[0].x - xa).toBeGreaterThan(60);
    expect(b.players[0].x - xb).toBeLessThan(1);
  });
  it('the aim preview ends where the real dash ends', () => {
    for (const a of [0, 0.7, 1.9, 3, 4.4, 5.5]) {
      const w = lab(), p = w.players[0];
      w.cfg.arena.walls.push({ x: 720, y: 440, w: 60, h: 60 });
      w.cfg.arena.pads.push({ x: 430, y: 330, r: 30 });
      put(w, 'magnet', 600, 610, { harmless: 9 });
      const pts = tracePath(w, p.x, p.y, a);
      dash(w, a);
      expect(Math.hypot(p.x - pts[pts.length - 2], p.y - pts[pts.length - 1])).toBeLessThan(14);
    }
  });
});

describe('chains and bullet time', () => {
  it('counts kills in a row and remembers the best', () => {
    const w = lab(), p = w.players[0];
    put(w, 'drifter', 720, 400);
    dash(w, 0);
    put(w, 'drifter', 740, 400);
    dash(w, Math.PI);
    expect(p.chain).toBe(2);
    expect(p.bestChain).toBe(2);
  });
  it('a miss breaks the chain but not the best chain', () => {
    const w = lab(), p = w.players[0];
    put(w, 'drifter', 720, 400);
    dash(w, 0);
    const ev = dash(w, Math.PI / 2);
    expect(p.chain).toBe(0);
    expect(p.bestChain).toBe(1);
    expect(of(ev, 'grounded')[0].chain).toBe(1);
  });
  it('slows time after a slice, for at most 0.6 real seconds', () => {
    const w = lab();
    put(w, 'drifter', 720, 400);
    dash(w, 0);
    let n = 0;
    step(w);
    while (w.scale < 1) { n++; step(w); }
    expect(n * DT).toBeGreaterThan(0.5);
    expect(n * DT).toBeLessThanOrEqual(0.6 + DT * 1.5);
  });
  it('does not slow time after a miss', () => {
    const w = lab();
    dash(w, 0);
    step(w);
    expect(w.scale).toBe(1);
  });
  it('dashing ends the slow motion straight away', () => {
    const w = lab();
    put(w, 'drifter', 720, 400);
    dash(w, 0);
    step(w);
    expect(w.scale).toBeLessThan(1);
    step(w, [Math.PI]);
    expect(w.scale).toBe(1);
  });
  it('strength 0 turns slow motion off', () => {
    const w = lab({ bullet: 0 });
    put(w, 'drifter', 720, 400);
    dash(w, 0);
    step(w);
    expect(w.scale).toBe(1);
  });
  it('more strength means slower time', () => {
    const at = (bullet: number): number => { const w = lab({ bullet }); put(w, 'drifter', 720, 400); dash(w, 0); step(w); return w.scale; };
    expect(at(1)).toBeLessThan(at(0.5));
    expect(at(0.5)).toBeLessThan(at(0.1));
  });
  it('floating too long touches the ground, but the dash stays ready', () => {
    const w = lab();
    put(w, 'drifter', 720, 400);
    dash(w, 0);
    const ev = run(w, 200);
    expect(of(ev, 'grounded')).toHaveLength(1);
    expect(w.players[0].chain).toBe(0);
    expect(canDash(w)).toBe(true);
  });
  it('freezes the world for a moment on a kill', () => {
    const w = lab();
    const far = put(w, 'drifter', 200, 200);
    put(w, 'drifter', 720, 400);
    step(w, [0]);
    while (!w.events.some((e) => e.type === 'kill')) step(w);
    expect(w.hitstop).toBeGreaterThan(0);
    const x = far.x;
    step(w);
    expect(far.x).toBe(x);
  });
  it('slices several enemies in one dash and reports the multi-kill', () => {
    const w = lab(), p = w.players[0];
    for (const x of [680, 740, 800]) put(w, 'drifter', x, 400);
    const ev = dash(w, 0);
    expect(of(ev, 'multi')[0].n).toBe(3);
    expect(p.bestMulti).toBe(3);
    expect(p.multis).toBe(1);
  });
  it('marks quick kills and close calls', () => {
    const w = lab();
    put(w, 'drifter', 720, 400);
    expect(of(dash(w, 0), 'kill')[0]).toMatchObject({ quick: false, close: false });
    const p = w.players[0];
    put(w, 'drifter', p.x - 50, p.y, { harmless: 1 });
    expect(of(dash(w, Math.PI), 'kill')[0]).toMatchObject({ quick: true, close: true });
  });
});
