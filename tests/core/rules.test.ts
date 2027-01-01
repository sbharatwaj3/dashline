import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { makeBoss, weakPoints, weakPos, BOSSES, isAngry } from '../../src/core/bosses.ts';
import { TUNE } from '../../src/core/constants.ts';
import { BASE, killPoints, labelFor, MAX_SCORE, MEDAL_SCORE, medalFor, medalRank, multiplier, toScore, UNBROKEN_CHAIN, type Medal } from '../../src/core/scoring.ts';
import { createWorld, step } from '../../src/core/sim.ts';
import type { BossKind, EnemyKind } from '../../src/core/types.ts';
import { dash, lab, of, put, run } from './helpers.ts';

const kind = fc.constantFrom(...(Object.keys(BASE) as EnemyKind[]));
const medals: Medal[] = ['none', 'bronze', 'silver', 'gold', 'unbroken'];

describe('scoring', () => {
  it('stays between 0 and 1,000,000 for any raw points', () => {
    fc.assert(fc.property(fc.double({ noNaN: false }), (raw) => { const s = toScore(raw); return s >= 0 && s <= MAX_SCORE && Number.isInteger(s); }));
  });
  it('more raw points never lower the score', () => {
    fc.assert(fc.property(fc.nat(5_000_000), fc.nat(100_000), (a, b) => toScore(a + b) >= toScore(a)));
  });
  it('a longer chain never scores less for the same kill', () => {
    fc.assert(fc.property(kind, fc.integer({ min: 1, max: 300 }), fc.nat(200), fc.integer({ min: 1, max: 12 }), fc.boolean(), fc.boolean(), (k, chain, more, multi, quick, close) =>
      killPoints({ kind: k, chain: chain + more, multi, quick, close }) >= killPoints({ kind: k, chain, multi, quick, close })));
  });
  it('a whole run with fewer breaks never scores less', () => {
    // The same kills in the same order; `breaks` says where the chain is dropped.
    const total = (kills: EnemyKind[], breaks: Set<number>): number => { let c = 0, raw = 0; kills.forEach((k, i) => { if (breaks.has(i)) c = 0; raw += killPoints({ kind: k, chain: ++c, multi: 1, quick: false, close: false }); }); return toScore(raw); };
    fc.assert(fc.property(fc.array(kind, { minLength: 1, maxLength: 80 }), fc.array(fc.nat(80), { maxLength: 12 }), fc.nat(12), (kills, br, drop) =>
      total(kills, new Set(br.slice(drop))) >= total(kills, new Set(br))));
  });
  it('multi-kills, quick kills and close calls are always worth more', () => {
    const k = { kind: 'drifter' as const, chain: 5, multi: 1, quick: false, close: false };
    const base = killPoints(k);
    expect(killPoints({ ...k, multi: 2 })).toBeGreaterThan(base);
    expect(killPoints({ ...k, quick: true })).toBeGreaterThan(base);
    expect(killPoints({ ...k, close: true })).toBeGreaterThan(killPoints({ ...k, quick: true }));
  });
  it('the multiplier runs from x1 to x5', () => {
    expect(multiplier(0)).toBe(1);
    expect(multiplier(40)).toBe(5);
    expect(multiplier(400)).toBe(5);
  });
});

describe('medals', () => {
  it('Unbroken needs a 40 chain, no second chance and 800,000', () => {
    fc.assert(fc.property(fc.nat(MAX_SCORE), fc.nat(120), fc.boolean(), (s, c, used) => (medalFor(s, c, used) === 'unbroken') === (s >= 800_000 && c >= 40 && !used)));
  });
  it.each([[0, 'none'], [MEDAL_SCORE.bronze - 1, 'none'], [MEDAL_SCORE.bronze, 'bronze'], [MEDAL_SCORE.silver, 'silver'], [MEDAL_SCORE.gold, 'gold'], [999_999, 'gold']] as const)('%i points with a short chain is %s', (s, m) => {
    expect(medalFor(s, 10, false)).toBe(m);
  });
  it('a used second chance turns Unbroken into gold', () => {
    expect(medalFor(900_000, UNBROKEN_CHAIN, false)).toBe('unbroken');
    expect(medalFor(900_000, UNBROKEN_CHAIN, true)).toBe('gold');
    expect(medalFor(900_000, UNBROKEN_CHAIN - 1, false)).toBe('gold');
  });
  it('a higher score never gives a lower medal', () => {
    fc.assert(fc.property(fc.nat(MAX_SCORE), fc.nat(MAX_SCORE), fc.nat(99), fc.boolean(), (a, b, c, u) => medalRank(medalFor(Math.max(a, b), c, u)) >= medalRank(medalFor(Math.min(a, b), c, u))));
  });
  it('has a label for each tier', () => {
    expect(medals.map(labelFor)).toEqual(['Grounded', 'Lifting off', 'In the flow', 'Sharp', 'Unbroken']);
  });
});

describe('spare needles', () => {
  const chainTo = (n: number): ReturnType<typeof lab> => {
    const w = lab(), p = w.players[0];
    for (let i = 0; i < n; i++) { const d = i % 2 ? Math.PI : 0; put(w, 'drifter', p.x + Math.cos(d) * 120, p.y); dash(w, d); }
    return w;
  };
  it('a solo run starts with the full set, versus with none', () => {
    const cfg = lab().cfg;
    expect(createWorld(cfg).players[0].spare).toBe(TUNE.spares);
    expect(createWorld({ ...cfg, players: 2 }).players.map((p) => p.spare)).toEqual([0, 0]);
  });
  it('one is won back at every 15 in a chain, not before, and never more than the full set', () => {
    expect(chainTo(TUNE.mendChain - 1).players[0].spare).toBe(0);
    expect(chainTo(TUNE.mendChain).players[0].spare).toBe(1);
    expect(chainTo(TUNE.mendChain * (TUNE.spares + 1)).players[0].spare).toBe(TUNE.spares);
  });
  it('saves you, breaks the chain and pushes enemies away', () => {
    const w = chainTo(TUNE.mendChain), p = w.players[0];
    run(w, 30);
    p.iframes = 0;
    const e = put(w, 'drifter', p.x + 10, p.y);
    const ev = run(w, 40);
    expect(of(ev, 'torn')).toHaveLength(1);
    expect(p).toMatchObject({ alive: true, spare: 0, torn: true, chain: 0 });
    expect(Math.abs(e.x - p.x)).toBeGreaterThan(60);
  });
  it('with none left, one hit ends the run', () => {
    const w = lab();
    put(w, 'drifter', 605, 400);
    step(w);
    expect(w.over).toBe('dead');
  });
  it('nothing changes after the run is over', () => {
    const w = lab();
    put(w, 'drifter', 605, 400);
    step(w);
    const before = JSON.stringify({ ...w, events: [] });
    step(w, [1]);
    expect(JSON.stringify({ ...w, events: [] })).toBe(before);
  });
});

describe('bosses', () => {
  const kinds = Object.keys(BOSSES) as BossKind[];
  const arena = (k: BossKind): ReturnType<typeof lab> => { const w = lab(); w.boss = makeBoss(w, k); w.boss.intro = 0; w.boss.addTimer = 99; w.cfg.bosses = [k]; w.players[0].iframes = 1e9; for (let i = 0; i < 2; i++) put(w, 'turret', 40 + i * 1120, 760, { timer: 1e9 }); return w; };
  const hitNext = (w: ReturnType<typeof lab>): ReturnType<typeof dash> => {
    const b = w.boss!, p = w.players[0], q = weakPos(b, b.next);
    const a = Math.atan2(q.y - b.y, q.x - b.x);
    // Come in from outside, aimed past the point along the rim.
    p.x = q.x + Math.cos(a) * 60; p.y = q.y + Math.sin(a) * 60;
    p.cooldown = 0; p.dashing = false;
    return dash(w, Math.atan2(q.y - p.y, q.x - p.x));
  };
  it.each(kinds)('%s has the promised number of points, each used once per round', (k) => {
    for (let r = 0; r < BOSSES[k].rounds; r++) {
      const a = weakPoints(k, r).map((q) => q.a.toFixed(4));
      expect(a).toHaveLength(BOSSES[k].points);
      expect(new Set(a).size).toBe(BOSSES[k].points);
    }
  });
  it.each(kinds)('%s falls after every point is cut in order, every round', (k) => {
    const w = arena(k);
    let cuts = 0, dead = false;
    for (let i = 0; i < 80 && !dead; i++) { w.boss!.intro = 0; const ev = hitNext(w); cuts += of(ev, 'weak').length; dead = of(ev, 'bossDead').length > 0; }
    expect(dead).toBe(true);
    expect(cuts).toBe(BOSSES[k].points * BOSSES[k].rounds);
  });
  it('points out of order do nothing', () => {
    const w = arena('bulwark'), b = w.boss!, p = w.players[0];
    b.spin = 0;
    const q = weakPos(b, 1);
    p.x = q.x; p.y = q.y + 20;
    dash(w, Math.PI / 2);
    expect(b.next).toBe(0);
  });
  it('a cut point refunds the dash and adds to the chain', () => {
    const w = arena('pinwheel');
    hitNext(w);
    expect(w.players[0]).toMatchObject({ chain: 1, cooldown: 0 });
  });
  it('cannot be hurt while it arrives', () => {
    const w = arena('bulwark');
    w.boss!.intro = 5;
    hitNext(w);
    expect(w.boss!.next).toBe(0);
  });
  it('touching the body ends the run, dashing through it does not', () => {
    const w = arena('bulwark'), p = w.players[0], b = w.boss!;
    b.next = 2;
    p.iframes = 0;
    p.x = b.x - 180; p.y = b.y;
    dash(w, 0);
    expect(p.alive).toBe(true);
    expect(Math.hypot(p.x - b.x, p.y - b.y)).toBeGreaterThan(b.r);
    p.x = b.x; p.y = b.y; p.iframes = 0;
    step(w);
    expect(p.alive).toBe(false);
  });
  it('gets angrier each round', () => {
    const w = arena('axiom');
    expect(isAngry(w.boss!)).toBe(false);
    w.boss!.round = 1;
    expect(isAngry(w.boss!)).toBe(true);
  });
  it('keeps small enemies coming so the dash can be refilled', () => {
    const w = lab({ bosses: ['bulwark'], goal: { type: 'boss' }, invincible: true });
    run(w, 120 * 6);
    expect(w.enemies.length + w.pending.length).toBeGreaterThan(1);
  });
  it('the boss goal is met when the last boss falls', () => {
    const w = arena('bulwark');
    w.cfg.goal = { type: 'boss' };
    for (let i = 0; i < 40 && !w.over; i++) { if (w.boss) w.boss.intro = 0; hitNext(w); }
    expect(w.over).toBe('goal');
  });
});

describe('goals and the clock', () => {
  it('kills, chain and survive goals finish the stage', () => {
    const a = lab({ goal: { type: 'kills', n: 1 } }); put(a, 'drifter', 720, 400); dash(a, 0); run(a, 2);
    const b = lab({ goal: { type: 'chain', n: 2 } }); for (const x of [700, 780]) put(b, 'drifter', x, 400); dash(b, 0); run(b, 2);
    const c = lab({ goal: { type: 'survive', n: 1 } }); run(c, 122);
    expect([a.over, b.over, c.over]).toEqual(['goal', 'goal', 'goal']);
  });
  it('a timed run ends on time with a finish bonus', () => {
    const w = lab({ duration: 1 });
    run(w, 122);
    expect(w.over).toBe('time');
    expect(w.players[0].raw).toBeGreaterThan(0);
  });
  it('practice cannot end by being hit', () => {
    const w = lab({ invincible: true });
    put(w, 'drifter', 610, 400);
    run(w, 200);
    expect(w.players[0].alive).toBe(true);
    expect(w.over).toBeNull();
  });
});

describe('two players', () => {
  const two = (): ReturnType<typeof lab> => { const w = lab({ players: 2, bullet: 0 }); for (const p of w.players) p.iframes = 0; return w; };
  it('dash and score separately', () => {
    const w = two();
    put(w, 'drifter', w.players[1].x + 120, 400);
    dash(w, 0, 1);
    expect(w.players[0].raw).toBe(0);
    expect(w.players[1].raw).toBeGreaterThan(0);
  });
  it('dashing through the other spark tags and stuns it', () => {
    const w = two(), [a, b] = w.players;
    a.x = 500; b.x = 620;
    dash(w, 0, 0);
    expect(a.tags).toBe(1);
    expect(b.stun).toBeGreaterThan(0);
  });
  it('a fallen player comes back', () => {
    const w = two(), b = w.players[1];
    const e = put(w, 'drifter', b.x + 5, b.y);
    step(w);
    expect(b.alive).toBe(false);
    expect(w.over).toBeNull();
    e.dead = true;
    run(w, 220);
    expect(b.alive).toBe(true);
  });
  it('never slows time', () => {
    const w = two();
    put(w, 'drifter', w.players[0].x + 120, 400);
    dash(w, 0, 0);
    step(w);
    expect(w.scale).toBe(1);
  });
});
