import { describe, expect, it } from 'vitest';
import { CHARGE, TUNE, TURRET } from '../../src/core/constants.ts';
import { tracePath } from '../../src/core/dash.ts';
import { isOpen } from '../../src/core/enemies.ts';
import { angleDiff } from '../../src/core/geom.ts';
import { dash, lab, of, put, run } from './helpers.ts';

const PI = Math.PI;

describe('drifter', () => {
  it('floats toward the spark', () => {
    const w = lab(), e = put(w, 'drifter', 900, 400);
    run(w, 120);
    expect(e.x).toBeLessThan(860);
  });
  it('ends the run on contact', () => {
    const w = lab();
    put(w, 'drifter', 612, 400);
    const ev = run(w, 2);
    expect(of(ev, 'death')).toHaveLength(1);
    expect(w.over).toBe('dead');
  });
  it('is safe to touch while it is brand new', () => {
    const w = lab();
    put(w, 'drifter', 612, 400, { harmless: 0.2 });
    run(w, 5);
    expect(w.over).toBeNull();
  });
  it('can be cut from any side', () => {
    for (const a of [0, 1, 2, 3, 4, 5]) {
      const w = lab();
      put(w, 'drifter', 600 + Math.cos(a) * 130, 400 + Math.sin(a) * 130);
      expect(of(dash(w, a), 'kill')).toHaveLength(1);
    }
  });
});

describe('splitter', () => {
  it('breaks into two shards that fly out sideways', () => {
    const w = lab();
    put(w, 'splitter', 720, 400);
    dash(w, 0);
    run(w, 10);
    const s = w.enemies.filter((e) => e.kind === 'shard');
    expect(s).toHaveLength(2);
    expect(s.some((e) => e.y < 390) && s.some((e) => e.y > 410)).toBe(true);
  });
  it('shards do not split again', () => {
    const w = lab();
    put(w, 'shard', 720, 400, { age: 1 });
    dash(w, 0);
    expect(w.enemies).toHaveLength(0);
  });
  it('fresh shards cannot hurt you for a moment', () => {
    const w = lab();
    put(w, 'splitter', 830, 400);
    dash(w, 0);
    expect(w.enemies.every((e) => e.harmless > 0)).toBe(true);
    expect(w.players[0].alive).toBe(true);
  });
});

describe('shield', () => {
  it('blocks a dash from the front and sends you back', () => {
    const w = lab(), p = w.players[0];
    const e = put(w, 'shield', 740, 400, { facing: PI });
    const ev = dash(w, 0);
    expect(of(ev, 'block')).toHaveLength(1);
    expect(of(ev, 'kill')).toHaveLength(0);
    expect(e.dead).toBe(false);
    expect(p.x).toBeLessThan(740);
    expect(p.cooldown).toBeGreaterThan(0);
  });
  it('falls to a dash from behind', () => {
    const w = lab();
    put(w, 'shield', 740, 400, { facing: 0 });
    expect(of(dash(w, 0), 'kill')).toHaveLength(1);
  });
  it.each([[0, false], [PI / 4, false], [PI / 3, false], [(PI * 2) / 3, true], [(PI * 3) / 4, true], [PI, true]])('from %f radians off its front: open is %s', (off, open) => {
    const w = lab(), e = put(w, 'shield', 700, 400, { facing: 1 });
    expect(isOpen(e, Math.cos(1 + off), Math.sin(1 + off))).toBe(open);
    expect(isOpen(e, Math.cos(1 - off), Math.sin(1 - off))).toBe(open);
  });
  it('turns to face you, but slowly enough to get behind', () => {
    const w = lab(), e = put(w, 'shield', 900, 400, { facing: 0 });
    run(w, 60);
    const left = Math.abs(angleDiff(e.facing, PI));
    expect(left).toBeGreaterThan(1.5);
    expect(left).toBeLessThan(PI);
  });
  it('a block is not deadly: you get a moment to recover', () => {
    const w = lab();
    put(w, 'shield', 740, 400, { facing: PI });
    dash(w, 0);
    run(w, 30);
    expect(w.players[0].alive).toBe(true);
  });
  it('kills made before the block still count as a hit', () => {
    const w = lab();
    put(w, 'drifter', 690, 400);
    put(w, 'shield', 790, 400, { facing: PI });
    dash(w, 0);
    expect(w.players[0].chain).toBe(1);
    expect(w.players[0].cooldown).toBe(0);
  });
});

describe('charger', () => {
  it('winds up, rushes, then rests', () => {
    const w = lab({ invincible: true }), e = put(w, 'charger', 850, 400);
    run(w, 2);
    expect(e.state).toBe(1);
    run(w, Math.ceil(CHARGE.windup * 120) + 2);
    expect(e.state).toBe(2);
    const x = e.x;
    run(w, 20);
    expect(x - e.x).toBeGreaterThan(60);
    run(w, Math.ceil(CHARGE.rush * 120));
    expect(e.state).toBe(3);
  });
  it('locks its direction before it goes, so you can step aside', () => {
    const w = lab(), e = put(w, 'charger', 850, 400);
    run(w, Math.ceil((CHARGE.windup - CHARGE.lock) * 120) + 4);
    const f = e.facing;
    w.players[0].y = 700;
    run(w, 20);
    expect(e.facing).toBe(f);
  });
  it('does not wind up from far away', () => {
    const w = lab(), e = put(w, 'charger', 1150, 400);
    run(w, 10);
    expect(e.state).toBe(0);
  });
  it('is stopped by walls', () => {
    const w = lab(), e = put(w, 'charger', 850, 400);
    w.cfg.arena.walls.push({ x: 700, y: 300, w: 30, h: 200 });
    run(w, 190);
    expect(e.x).toBeGreaterThanOrEqual(730 + e.r - 0.01);
  });
});

describe('turret', () => {
  it('stays put and shoots slow orbs at you', () => {
    const w = lab({ invincible: true }), e = put(w, 'turret', 900, 400);
    const ev = run(w, Math.ceil((TURRET.first + TURRET.every) * 120) + 4);
    expect(of(ev, 'shoot')).toHaveLength(2);
    expect([e.x, e.y]).toEqual([900, 400]);
  });
  it('warns before each shot', () => {
    const w = lab(), e = put(w, 'turret', 900, 400);
    expect(of(run(w, Math.ceil(TURRET.first * 120) - 10), 'windup')).toHaveLength(1);
    expect(e.state).toBe(1);
  });
  it('orbs hurt if they reach you', () => {
    const w = lab();
    w.orbs.push({ id: 99, x: 640, y: 400, px: 640, py: 400, vx: -125, vy: 0, life: 5, dead: false });
    run(w, 60);
    expect(w.over).toBe('dead');
  });
  it('slicing an orb scores and refunds the dash without adding to the chain', () => {
    const w = lab(), p = w.players[0];
    w.orbs.push({ id: 99, x: 700, y: 400, px: 700, py: 400, vx: 0, vy: 0, life: 5, dead: false });
    const ev = dash(w, 0);
    expect(of(ev, 'slice')).toHaveLength(1);
    expect(p.raw).toBeGreaterThan(0);
    expect(p.cooldown).toBe(0);
    expect(p.chain).toBe(0);
    expect(p.slices).toBe(1);
  });
  it('slicing an orb keeps a running chain alive', () => {
    const w = lab(), p = w.players[0];
    put(w, 'drifter', 720, 400);
    dash(w, 0);
    w.orbs.push({ id: 99, x: p.x, y: p.y + 120, px: 0, py: 0, vx: 0, vy: 0, life: 5, dead: false });
    dash(w, PI / 2);
    expect(p.chain).toBe(1);
  });
  it('orbs vanish at walls and the edge', () => {
    const w = lab();
    w.orbs.push({ id: 1, x: 1190, y: 100, px: 0, py: 0, vx: 125, vy: 0, life: 9, dead: false });
    w.cfg.arena.walls.push({ x: 200, y: 50, w: 20, h: 100 });
    w.orbs.push({ id: 2, x: 190, y: 100, px: 0, py: 0, vx: 125, vy: 0, life: 9, dead: false });
    run(w, 30);
    expect(w.orbs).toHaveLength(0);
  });
});

describe('magnet', () => {
  it('bends a dash toward itself', () => {
    const w = lab(), p = w.players[0];
    put(w, 'magnet', 720, 520);
    dash(w, 0);
    expect(p.y).toBeGreaterThan(425);
  });
  it('bends the other way on the other side', () => {
    const w = lab(), p = w.players[0];
    put(w, 'magnet', 720, 280);
    dash(w, 0);
    expect(p.y).toBeLessThan(375);
  });
  it('pulls harder when closer, and not at all from far away', () => {
    const bend = (d: number): number => { const w = lab(); put(w, 'magnet', 725, 400 + d); const t = tracePath(w, 600, 400, 0); return t[t.length - 1] - 400; };
    expect(bend(90)).toBeGreaterThan(bend(180));
    expect(bend(TUNE.magnetRange + 200)).toBe(0);
  });
  it('does not drag a resting spark', () => {
    const w = lab(), p = w.players[0];
    put(w, 'magnet', 760, 400);
    run(w, 30);
    expect(p.x).toBe(600);
  });
  it('can be cut like anything else', () => {
    const w = lab();
    put(w, 'magnet', 720, 400);
    expect(of(dash(w, 0), 'kill')[0].kind).toBe('magnet');
  });
});

describe('elite', () => {
  it('breaks only through its bright side', () => {
    const open = lab(), shut = lab();
    put(open, 'elite', 740, 400, { facing: PI });
    put(shut, 'elite', 740, 400, { facing: 0 });
    expect(of(dash(open, 0), 'kill')).toHaveLength(1);
    expect(of(dash(shut, 0), 'block')).toHaveLength(1);
  });
  it('the bright side keeps turning', () => {
    const w = lab(), e = put(w, 'elite', 1000, 400, { facing: 0 });
    run(w, 120);
    expect(e.facing).toBeCloseTo(0.8, 1);
  });
  it('is worth the most', () => {
    const pts = (k: 'elite' | 'drifter'): number => { const w = lab(); put(w, k, 740, 400, { facing: PI }); dash(w, 0); return w.players[0].raw; };
    expect(pts('elite')).toBeGreaterThan(pts('drifter') * 3);
  });
});

describe('crowds', () => {
  it('enemies do not stack on one spot', () => {
    const w = lab({ invincible: true });
    w.players[0].x = 100;
    for (let i = 0; i < 10; i++) put(w, 'drifter', 900 + i, 400);
    run(w, 200);
    const e = w.enemies;
    for (let i = 0; i < e.length; i++) for (let j = i + 1; j < e.length; j++) expect(Math.hypot(e[i].x - e[j].x, e[i].y - e[j].y)).toBeGreaterThan(14);
  });
  it('enemies find their way around a wall', () => {
    const w = lab({ invincible: true });
    w.cfg.arena.walls.push({ x: 740, y: 330, w: 30, h: 140 });
    const e = put(w, 'drifter', 850, 400);
    run(w, 120 * 9);
    expect(Math.hypot(e.x - w.players[0].x, e.y - w.players[0].y)).toBeLessThan(260);
  });
});
