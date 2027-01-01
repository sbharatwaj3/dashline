// Plays many dailies with bots of different skill and prints what scores and chains they get.
import { AVERAGE, BEGINNER, botRun, PERFECT, SKILLED } from '../src/core/bot.ts';
import { addDays, EPOCH } from '../src/core/dates.ts';
import { daily } from '../src/core/modes.ts';
import { medalFor, toScore, type Medal } from '../src/core/scoring.ts';

const days = Number(process.argv[2] ?? 42);
for (const [name, skill, tries] of [['perfect', PERFECT, 1], ['skilled', SKILLED, 3], ['average', AVERAGE, 3], ['beginner', BEGINNER, 3]] as const) {
  const t0 = performance.now();
  const medals: Record<Medal, number> = { none: 0, bronze: 0, silver: 0, gold: 0, unbroken: 0 };
  const byDay: number[] = [];
  const chains: number[] = [], raws: number[] = [], times: number[] = [], reals: number[] = [], dashes: number[] = [];
  let died = 0, runs = 0;
  const perWeekday = [0, 0, 0, 0, 0, 0, 0];
  for (let d = 0; d < days; d++) {
    let best: Medal = 'none', score = 0;
    const rank = ['none', 'bronze', 'silver', 'gold', 'unbroken'];
    for (let t = 0; t < tries; t++) {
      const w = botRun(daily(addDays(EPOCH, d)).config, skill, d * 10 + t);
      const p = w.players[0];
      runs++;
      if (w.over === 'dead') { died++; if (name === 'perfect') console.log('  died', addDays(EPOCH, d), 'level', (d % 7) + 1, w.cfg.arena.layout, w.cfg.arena.twists.join(), w.time.toFixed(1)); }
      const s = toScore(p.raw);
      const m = medalFor(s, p.bestChain, p.shieldUsed);
      if (rank.indexOf(m) > rank.indexOf(best)) best = m;
      score = Math.max(score, s);
      chains.push(p.bestChain); raws.push(p.raw); times.push(w.time); reals.push(w.tick / 120); dashes.push(p.bestChainDashes);
    }
    medals[best]++;
    byDay.push(score);
    perWeekday[d % 7] += score / Math.ceil(days / 7);
  }
  const q = (a: number[]): string => { const s = [...a].sort((x, y) => x - y); return [0.1, 0.5, 0.9, 1].map((f) => s[Math.min(s.length - 1, Math.floor(f * s.length))].toFixed(0)).join(' / '); };
  console.log(`${name}: died ${died}/${runs}  (p10 / p50 / p90 / max)\n  chain ${q(chains)}\n  chain dashes ${q(dashes)}\n  raw ${q(raws)}\n  seconds ${q(times)}  real ${q(reals)}\n  best of day ${q(byDay)}\n  weekday means ${perWeekday.map((v) => Math.round(v / 1000)).join(' ')}\n  medals ${JSON.stringify(medals)}  ${((performance.now() - t0) / runs).toFixed(0)} ms/run`);
}
