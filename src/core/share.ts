import { dayNumber, weekNumber } from './dates.ts';
import { MEDAL_NAME } from './scoring.ts';
import type { RunResult } from './save.ts';

const n = (v: number): string => v.toLocaleString('en-US');

/** Share text. Says how you did, never what the arena was. */
export function shareText(r: Pick<RunResult, 'mode' | 'key' | 'stage' | 'score' | 'chain' | 'medal' | 'stars' | 'reason'>): string {
  const medal = r.medal === 'none' ? '' : `${MEDAL_NAME[r.medal]} `;
  const tail = `${medal}${n(r.score)}, chain ${r.chain}`;
  switch (r.mode) {
    case 'daily':
    case 'archive': return `Dashline Day ${dayNumber(r.key ?? '2026-12-07')}: ${tail}`;
    case 'weekly': return `Dashline Week ${weekNumber(r.key ?? '2026-12-07')}: ${tail}`;
    case 'campaign': return `Dashline Stage ${r.stage}: ${r.stars ? `cleared, ${r.stars} of 3 stars` : 'not yet'}, chain ${r.chain}`;
    case 'bossrush': return `Dashline Boss Rush: ${r.reason === 'goal' ? 'all four broken, ' : ''}${n(r.score)}, chain ${r.chain}`;
    case 'versus': return 'Dashline Versus: good game';
    default: return `Dashline Endless: ${n(r.score)}, chain ${r.chain}`;
  }
}
