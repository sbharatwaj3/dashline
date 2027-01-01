import { describe, expect, it } from 'vitest';
import { STAGES, stageConfig } from '../../src/core/campaign.ts';
import { addDays, EPOCH } from '../../src/core/dates.ts';
import { NEWCOMER, REGULAR, runHuman, SKILLED, type Human } from '../../src/core/human.ts';
import { daily } from '../../src/core/modes.ts';
import { medalFor, toScore } from '../../src/core/scoring.ts';

const TRIES = 120;
const rate = (who: Human, n: number): number => {
  let won = 0;
  for (let i = 0; i < TRIES; i++) if (runHuman(stageConfig(STAGES[n - 1]), who, n * 1000 + i).over === 'goal') won++;
  return won / TRIES;
};

// Players with human reactions, trackpad travel time, aim error and lapses. These numbers are the promise of POLISH-PLAYBOOK.md.
describe('human-like players', () => {
  it('a newcomer clears stage 1 most of the time, and slices something within seconds', () => {
    expect(rate(NEWCOMER, 1)).toBeGreaterThan(0.65);
    for (let i = 0; i < 20; i++) expect(runHuman(stageConfig(STAGES[0]), NEWCOMER, i).lines.find((l) => l.kills)!.tick / 120).toBeLessThan(20);
  });
  it('the campaign has no wall: a regular player never drops more than 20 points from one stage to the next', () => {
    const r = STAGES.map((s) => rate(REGULAR, s.n));
    // 15 is the design target over many runs; 20 leaves room for the noise of 120 tries.
    r.forEach((v, i) => { if (i) expect(r[i - 1] - v, `into stage ${i + 1}`).toBeLessThan(0.2); });
    expect(Math.min(...r)).toBeGreaterThan(0.6);
  }, 60_000);
  it('the top daily medal is rare but real for a skilled player with three tries a day', () => {
    let days = 0;
    for (let d = 0; d < 56; d++) for (let i = 0; i < 3; i++) {
      const w = runHuman(daily(addDays(EPOCH, d)).config, SKILLED, d * 1000 + i), p = w.players[0];
      if (medalFor(toScore(p.raw), p.bestChain, p.torn) === 'unbroken') { days++; break; }
    }
    expect(days / 56).toBeGreaterThan(0.03);
    expect(days / 56).toBeLessThan(0.2);
  }, 60_000);
});
