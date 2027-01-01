import { expect, it } from 'vitest';
import { SPAWN_KINDS } from '../../src/core/types.ts';
import { daily } from '../../src/core/modes.ts';
import { createWorld, step } from '../../src/core/sim.ts';
import { tracePath } from '../../src/core/dash.ts';
import { lab, masher, put } from './helpers.ts';

/** A frame at 60 fps is 16.7 ms and holds two steps, so 1 ms leaves most of it for drawing. */
const BUDGET_MS = 1;

it(`one step with 200 enemies takes under ${BUDGET_MS} ms`, () => {
  const w = lab({ invincible: true }), m = masher(3);
  const fill = (): void => { for (let i = w.enemies.length; i < 200; i++) put(w, SPAWN_KINDS[i % 7], 40 + ((i * 97) % 1120), 40 + ((i * 53) % 720)); };
  for (let i = 0; i < 300; i++) { fill(); step(w, m(w)); }
  const times: number[] = [];
  for (let i = 0; i < 600; i++) { fill(); w.hitstop = 0; const t = performance.now(); step(w, m(w)); times.push(performance.now() - t); }
  times.sort((a, b) => a - b);
  expect(times[300]).toBeLessThan(BUDGET_MS);
});
it('a step on a normal day is far below that', () => {
  const w = createWorld({ ...daily('2027-01-10').config, invincible: true }), m = masher(1);
  const t = performance.now();
  for (let i = 0; i < 6000; i++) step(w, m(w));
  expect((performance.now() - t) / 6000).toBeLessThan(0.25);
});
it('the aim preview is cheap enough for every frame', () => {
  const w = lab();
  for (let i = 0; i < 60; i++) put(w, SPAWN_KINDS[i % 7], 40 + ((i * 97) % 1120), 40 + ((i * 53) % 720));
  const t = performance.now();
  for (let i = 0; i < 500; i++) tracePath(w, 600, 400, i);
  expect((performance.now() - t) / 500).toBeLessThan(0.5);
});
