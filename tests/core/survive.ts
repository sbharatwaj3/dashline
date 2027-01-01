import { expect, it } from 'vitest';
import { botRun, GUARDIAN } from '../../src/core/bot.ts';
import { keyOfDayNumber } from '../../src/core/dates.ts';
import { daily } from '../../src/core/modes.ts';

/** Split over several files so they run side by side. */
export function survives(from: number, count: number): void {
  it(`a careful bot lasts the full 90 seconds on days ${from} to ${from + count - 1}`, () => {
    const fell: string[] = [];
    for (let d = from; d < from + count; d++) {
      const w = botRun(daily(keyOfDayNumber(d)).config, GUARDIAN, d);
      if (w.over !== 'time' || w.time < 90) fell.push(`day ${d} at ${w.time.toFixed(1)}s`);
    }
    expect(fell).toEqual([]);
  });
}
