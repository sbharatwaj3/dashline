// Proves dailies are survivable: a careful bot plays a range of days. Usage: node scripts/survive.ts <first day> <count>
import { botRun, GUARDIAN, PERFECT, SKILLED, AVERAGE } from '../src/core/bot.ts';
import { daily, bossRush } from '../src/core/modes.ts';
import { keyOfDayNumber } from '../src/core/dates.ts';
import { STAGES, stageConfig } from '../src/core/campaign.ts';
import { toScore } from '../src/core/scoring.ts';
const [a, n] = process.argv.slice(2);
if (a === 'stages') {
  for (const s of STAGES) console.log(s.n, s.name, [GUARDIAN, PERFECT, SKILLED, AVERAGE].map((k) => { let won = 0, t = 0, ch = 0; const N = k === GUARDIAN ? 1 : 12; for (let i = 0; i < N; i++) { const w = botRun(stageConfig(s), k, i, 200); if (w.over === 'goal') won++; t += w.time; ch += w.players[0].bestChain; } return `${won}/${N} ${(t / N).toFixed(0)}s ch${(ch / N).toFixed(0)}`; }).join(' | '));
  const w = botRun(bossRush(3), GUARDIAN, 1, 400); console.log('rush', w.over, w.time, toScore(w.players[0].raw));
} else {
  let bad = 0; const t0 = performance.now();
  for (let d = +a; d < +a + +n; d++) { const key = keyOfDayNumber(d); const w = botRun(daily(key).config, GUARDIAN, d); if (w.over !== 'time') { bad++; console.log('fell', d, key, w.cfg.arena.layout, w.cfg.arena.twists.join(), w.time.toFixed(1)); } }
  console.log(`${n} days, ${bad} falls, ${((performance.now() - t0) / +n).toFixed(0)} ms each`);
}
