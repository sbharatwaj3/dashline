import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { addDays, dayIndex, dayNumber, daysBetween, EPOCH, isDay, keyFromIndex, keyOfDayNumber, localDay, prettyDay, weekday, weekNumber, weekStart } from '../../src/core/dates.ts';
import { ACTIONS, applyRun, bumpStreak, cleanName, dayRecord, GHOSTS_MAX, HISTORY_MAX, liveStreak, newSave, parseSave, SAVE_VERSION, stageOpen, stagesCleared, triesLeft, useTry, type RunResult, type SaveData } from '../../src/core/save.ts';
import { medalFor, medalRank, type Medal } from '../../src/core/scoring.ts';
import { shareText } from '../../src/core/share.ts';
import { isUnlocked, STYLES } from '../../src/core/unlocks.ts';

const day = fc.integer({ min: 1, max: 3000 }).map(keyOfDayNumber);
const result = (over: Partial<RunResult> = {}): RunResult => ({ mode: 'daily', key: '2027-01-17', stage: null, stars: 0, score: 500_000, chain: 20, kills: 60, multi: 3, dashes: 90, slices: 4, medal: 'silver', reason: 'time', seconds: 90, note: 'Day 42', ghost: null, ...over });
const anyRun = fc.record({ mode: fc.constantFrom('daily', 'archive', 'campaign', 'endless', 'weekly', 'bossrush', 'versus', 'practice') as fc.Arbitrary<RunResult['mode']>, key: day, stage: fc.integer({ min: 1, max: 20 }), stars: fc.nat(3), score: fc.nat(1_000_000), chain: fc.nat(90), kills: fc.nat(200), used: fc.boolean(), seconds: fc.nat(200) })
  .map(({ used, ...r }): RunResult => result({ ...r, medal: medalFor(r.score, r.chain, used), ghost: [1, 2, 3, 4], reason: r.stars ? 'goal' : 'dead' }));
const after = (runs: RunResult[]): SaveData => runs.reduce((s, r) => applyRun(s, r, r.key!), newSave());

describe('days', () => {
  it('number from the epoch, which is a Monday', () => {
    expect(dayNumber(EPOCH)).toBe(1);
    expect(weekday(EPOCH)).toBe(0);
    expect(dayNumber('2027-01-17')).toBe(42);
    expect(prettyDay('2027-01-17')).toBe('Sun 17 Jan');
  });
  it('a clock set before the epoch still gives a playable day', () => {
    expect(dayNumber('2020-01-01')).toBe(1);
  });
  it('adding days round trips across months, years and leap days', () => {
    fc.assert(fc.property(day, fc.integer({ min: -900, max: 900 }), (k, n) => daysBetween(k, addDays(k, n)) === n && addDays(addDays(k, n), -n) === k));
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2027-12-31', 1)).toBe('2028-01-01');
  });
  it('keys and indexes round trip', () => {
    fc.assert(fc.property(day, (k) => keyFromIndex(dayIndex(k)) === k));
  });
  it.each(['2027-02-30', '2027-13-01', 'today', '', '2027-1-1', null, 5])('rejects %s', (v) => { expect(isDay(v)).toBe(false); });
  it('weeks start on Monday', () => {
    fc.assert(fc.property(day, (k) => weekday(weekStart(k)) === 0 && daysBetween(weekStart(k), k) < 7 && weekNumber(k) === weekNumber(weekStart(k))));
  });
  it('uses the player\u2019s own calendar day', () => {
    expect(localDay(new Date(2027, 0, 5, 23, 59, 59))).toBe('2027-01-05');
    expect(localDay(new Date(2027, 0, 6, 0, 0, 1))).toBe('2027-01-06');
  });
  it.each(['Pacific/Kiritimati', 'Asia/Kolkata', 'America/Los_Angeles', 'Europe/London', 'America/Sao_Paulo', 'Australia/Lord_Howe'])('consecutive local noons are consecutive days in %s, daylight saving included', (tz) => {
    const old = process.env.TZ;
    process.env.TZ = tz;
    try {
      let prev = localDay(new Date(2027, 0, 1, 12));
      for (let i = 1; i < 400; i++) { const k = localDay(new Date(2027, 0, 1 + i, 12)); expect(daysBetween(prev, k)).toBe(1); prev = k; }
    } finally { process.env.TZ = old; }
  });
});

describe('streaks', () => {
  const none = { current: 0, best: 0, last: null };
  it('grow by one on each next day', () => {
    let s = bumpStreak(none, '2027-03-27');
    for (let i = 1; i < 10; i++) s = bumpStreak(s, addDays('2027-03-27', i));
    expect(s).toEqual({ current: 10, best: 10, last: '2027-04-05' });
  });
  it('do not grow twice on one day', () => {
    const a = bumpStreak(none, '2027-01-05');
    expect(bumpStreak(a, '2027-01-05')).toEqual(a);
  });
  it('start again after a missed day but keep the best', () => {
    const s = bumpStreak({ current: 6, best: 6, last: '2027-01-05' }, '2027-01-07');
    expect(s).toEqual({ current: 1, best: 6, last: '2027-01-07' });
  });
  it('flying west (the day repeats) does not hurt a streak', () => {
    const s = { current: 4, best: 4, last: '2027-01-05' };
    expect(bumpStreak(s, '2027-01-04')).toEqual(s);
    expect(liveStreak(s, '2027-01-04')).toBe(4);
  });
  it('show as over only once a full day was missed', () => {
    const s = { current: 4, best: 4, last: '2027-01-05' };
    expect([liveStreak(s, '2027-01-05'), liveStreak(s, '2027-01-06'), liveStreak(s, '2027-01-07')]).toEqual([4, 4, 0]);
  });
  it('match a simple count for any set of played days', () => {
    fc.assert(fc.property(fc.uniqueArray(fc.nat(60), { minLength: 1 }), (list) => {
      const days = list.sort((a, b) => a - b), set = new Set(days);
      const s = days.reduce((st, d) => bumpStreak(st, keyOfDayNumber(d + 1)), none as SaveData['streak']);
      let n = 0;
      for (let d = days[days.length - 1]; set.has(d); d--) n++;
      return s.current === n && s.best >= n;
    }));
  });
  it('only finished dailies count', () => {
    expect(after([result({ mode: 'archive' }), result({ mode: 'endless' })]).streak.current).toBe(0);
    expect(after([result()]).streak.current).toBe(1);
  });
});

describe('recording runs', () => {
  it('bests, medals and stars only ever improve', () => {
    fc.assert(fc.property(fc.array(anyRun, { maxLength: 30 }), anyRun, (runs, r) => {
      const a = after(runs), b = applyRun(a, r, r.key!);
      const up = (x: number, y: number): boolean => y >= x;
      const m = (x: Medal, y: Medal): boolean => medalRank(y) >= medalRank(x);
      return up(a.stats.bestScore, b.stats.bestScore) && up(a.stats.bestChain, b.stats.bestChain) && up(a.streak.best, b.streak.best) && up(a.endless.best, b.endless.best) && m(a.endless.medal, b.endless.medal)
        && Object.entries(a.days).every(([k, d]) => up(d.best, b.days[k].best) && m(d.medal, b.days[k].medal) && up(d.archive, b.days[k].archive) && m(d.archiveMedal, b.days[k].archiveMedal))
        && Object.entries(a.stages).every(([k, d]) => up(d.stars, b.stages[k].stars) && up(d.best, b.stages[k].best))
        && Object.entries(a.weeks).every(([k, d]) => up(d.best, b.weeks[k].best) && m(d.medal, b.weeks[k].medal));
    }));
  });
  it('medal totals always match the daily records', () => {
    fc.assert(fc.property(fc.array(anyRun, { maxLength: 40 }), (runs) => {
      const s = after(runs);
      return (['bronze', 'silver', 'gold', 'unbroken'] as const).every((m) => s.stats.medals[m] === Object.values(s.days).filter((d) => d.medal === m).length);
    }));
  });
  it('a better try on the same day swaps the medal', () => {
    const s = after([result({ medal: 'bronze' }), result({ medal: 'gold' }), result({ medal: 'silver' })]);
    expect(s.stats.medals).toEqual({ bronze: 0, silver: 0, gold: 1, unbroken: 0 });
  });
  it('never changes the save it was given', () => {
    const a = newSave(), t = JSON.stringify(a);
    applyRun(a, result(), '2027-01-17');
    useTry(a, '2027-01-17');
    expect(JSON.stringify(a)).toBe(t);
  });
  it('gives three tries a day and no more', () => {
    let s = newSave();
    const left = [triesLeft(s, '2027-01-17')];
    for (let i = 0; i < 4; i++) { s = useTry(s, '2027-01-17'); left.push(triesLeft(s, '2027-01-17')); }
    expect(left).toEqual([3, 2, 1, 0, 0]);
    expect(triesLeft(s, '2027-01-18')).toBe(3);
  });
  it('archive runs leave daily medals and tries alone', () => {
    const s = after([result({ mode: 'archive', medal: 'gold' })]);
    expect(s.stats.medals.gold).toBe(0);
    expect(dayRecord(s, '2027-01-17')).toMatchObject({ tries: 0, medal: 'none', archiveMedal: 'gold' });
  });
  it('practice and versus do not touch your records', () => {
    const s = after([result({ mode: 'practice' }), result({ mode: 'versus' })]);
    expect(s.stats.bestScore).toBe(0);
    expect(s.history).toHaveLength(0);
    expect(s.versus.games).toBe(1);
  });
  it('keeps a short history, newest first', () => {
    const s = after(Array.from({ length: HISTORY_MAX + 9 }, (_, i) => result({ mode: 'endless', score: i })));
    expect(s.history).toHaveLength(HISTORY_MAX);
    expect(s.history[0].score).toBe(HISTORY_MAX + 8);
  });
  it('keeps the ghost of the best try, and only the latest few days', () => {
    const s = after([result({ score: 9, ghost: [9] }), result({ score: 5, ghost: [5] }), ...Array.from({ length: 8 }, (_, i) => result({ key: keyOfDayNumber(50 + i), ghost: [i] }))]);
    expect(Object.keys(s.ghosts)).toHaveLength(GHOSTS_MAX);
    expect(after([result({ score: 9, ghost: [9] }), result({ score: 5, ghost: [5] })]).ghosts['2027-01-17'].path).toEqual([9]);
  });
  it('clearing a stage opens the next one', () => {
    const s = after([result({ mode: 'campaign', stage: 1, stars: 2 })]);
    expect([stageOpen(s, 1), stageOpen(s, 2), stageOpen(s, 3)]).toEqual([true, true, false]);
    expect(stagesCleared(s)).toBe(1);
  });
  it('boss rush keeps the fastest win and ignores losses', () => {
    const s = after([result({ mode: 'bossrush', reason: 'goal', seconds: 80 }), result({ mode: 'bossrush', reason: 'goal', seconds: 70 }), result({ mode: 'bossrush', reason: 'dead', seconds: 5 })]);
    expect(s.bossRush.time).toBe(70);
  });
});

describe('saves', () => {
  it('round trip exactly', () => {
    fc.assert(fc.property(fc.array(anyRun, { maxLength: 30 }), (runs) => { const s = after(runs); const r = parseSave(JSON.stringify(s)); expect(r).toEqual({ ok: true, data: s, migrated: false }); }));
  });
  it('never crash on rubbish', () => {
    fc.assert(fc.property(fc.oneof(fc.string(), fc.json()), (t) => { const r = parseSave(t); return r.ok || r.reason === 'broken' || r.reason === 'newer'; }));
  });
  it('repair to something that is itself a clean save, whatever the fields hold', () => {
    fc.assert(fc.property(fc.record({ version: fc.constant(SAVE_VERSION), profile: fc.object(), settings: fc.object(), stats: fc.object(), streak: fc.anything(), days: fc.anything(), history: fc.anything(), stages: fc.anything(), ghosts: fc.anything() }), (o) => {
      const r = parseSave(JSON.stringify(o));
      if (!r.ok) return false;
      const again = parseSave(JSON.stringify(r.data));
      return again.ok && JSON.stringify(again.data) === JSON.stringify(r.data);
    }));
  });
  it.each(['', 'null', '[]', '42', '{"version":3}', '{"version":0}', '{"hello":1}', '{"version":3,"profile":1,"settings":{},"stats":{}}', '{oops'])('calls %s broken', (t) => { expect(parseSave(t)).toEqual({ ok: false, reason: 'broken' }); });
  it('refuses a save from a newer version instead of damaging it', () => {
    expect(parseSave(JSON.stringify({ ...newSave(), version: SAVE_VERSION + 1 }))).toEqual({ ok: false, reason: 'newer' });
  });
  it('migrates version 1', () => {
    const r = parseSave(JSON.stringify({ v: 1, name: 'Ada', best: 123_450, chain: 17, muted: true, tut: true }));
    if (!r.ok) throw new Error('should load');
    expect(r.migrated).toBe(true);
    expect(r.data).toMatchObject({ version: 3, profile: { name: 'Ada', color: 'glacier' }, tutorialDone: true, stats: { bestScore: 123_450, bestChain: 17 }, settings: { sound: 0, music: 0 } });
  });
  it('migrates version 2', () => {
    const r = parseSave(JSON.stringify({ version: 2, profile: { name: 'Bo', color: 'firefly' }, settings: { volume: 0.4, keys: { dash: 'KeyX' } }, stats: { bestScore: 5, medals: ['gold', 'gold', 'bronze'] } }));
    if (!r.ok) throw new Error('should load');
    expect(r.data.settings.sound).toBe(0.4);
    expect(r.data.settings.music).toBeCloseTo(0.3);
    expect(r.data.settings.keys.dash).toEqual(['KeyX']);
    expect(r.data.settings.keys.up).toEqual(['KeyW', 'ArrowUp']);
    expect(r.data.stats.medals).toEqual({ bronze: 1, silver: 0, gold: 2, unbroken: 0 });
  });
  it('a migrated save loads again with no further change', () => {
    const r = parseSave(JSON.stringify({ v: 1, name: 'Ada', best: 9 }));
    if (!r.ok) throw new Error('should load');
    expect(parseSave(JSON.stringify(r.data))).toEqual({ ok: true, data: r.data, migrated: false });
  });
  it('a trail you have not earned falls back to the first one', () => {
    const s = newSave();
    s.profile.style = 'prism';
    const r = parseSave(JSON.stringify(s));
    expect(r.ok && r.data.profile.style).toBe('beam');
  });
  it('every action keeps at least one key', () => {
    const s = newSave();
    s.settings.keys.dash = [];
    const r = parseSave(JSON.stringify(s));
    for (const a of ACTIONS) expect(r.ok && r.data.settings.keys[a].length).toBeGreaterThan(0);
  });
  it.each([['  Ada  ', 'Ada'], ['', 'Needle'], [5, 'Needle'], ['<b>Bo</b>', 'bBo/b'], ['a'.repeat(40), 'a'.repeat(16)]])('cleans the name %s', (a, b) => { expect(cleanName(a)).toBe(b); });
});

describe('share text', () => {
  it('matches the promised format', () => {
    expect(shareText(result({ medal: 'gold', score: 812_400, chain: 31 }))).toBe('Dashline Day 42: Gold 812,400, chain 31');
  });
  it('leaves the medal out when there is none', () => {
    expect(shareText(result({ medal: 'none', score: 1200, chain: 2 }))).toBe('Dashline Day 42: 1,200, chain 2');
  });
  it.each([['weekly', /^Dashline Week 6: /], ['endless', /^Dashline Endless: /], ['campaign', /^Dashline Stage 7: cleared, 2 of 3 stars/], ['bossrush', /^Dashline Boss Rush: /], ['archive', /^Dashline Day 42: /]] as const)('has its own line for %s', (mode, re) => {
    expect(shareText(result({ mode, stage: 7, stars: 2 }))).toMatch(re);
  });
  it('gives nothing away about the arena', () => {
    fc.assert(fc.property(anyRun, (r) => !/wall|pad|dark|light|gravity|drift|turret|magnet|shield|http/i.test(shareText(r))));
  });
});

describe('trail unlocks', () => {
  const none = { bronze: 0, silver: 0, gold: 0, unbroken: 0 };
  it('start with one and open with medals', () => {
    expect(STYLES.filter((s) => isUnlocked(s, none)).map((s) => s.id)).toEqual(['beam']);
    expect(STYLES.every((s) => isUnlocked(s, { ...none, unbroken: 5 }))).toBe(true);
  });
  it('a better medal counts toward a lesser one', () => {
    expect(isUnlocked(STYLES[1], { ...none, gold: 1 })).toBe(true);
    expect(isUnlocked(STYLES[3], { ...none, silver: 50 })).toBe(false);
  });
});
