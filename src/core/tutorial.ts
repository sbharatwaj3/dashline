import { ARENA_H, ARENA_W } from './constants.ts';
import { queueSpawn } from './sim.ts';
import type { GameEvent, World } from './types.ts';

export type Device = 'mouse' | 'keys' | 'touch' | 'pad';
export interface TutorialStep { id: 'dash' | 'refund' | 'bullet' | 'multi'; title: string; need: number; text: (d: Device) => string }

const HOW: Record<Device, string> = {
  mouse: 'Point with the mouse or trackpad. Click, or press Space, to dash.',
  keys: 'Aim with the arrow keys or WASD. Press Space to dash.',
  touch: 'Drag from the needle, then let go to dash.',
  pad: 'Aim with the stick. Press A to dash.',
};

export const TUTORIAL: readonly TutorialStep[] = [
  { id: 'dash', title: 'Dash', need: 2, text: (d) => `${HOW[d]} Try it twice.` },
  { id: 'refund', title: 'Chain a refund', need: 3, text: () => 'Dash through a button to stitch it down. Your dash comes straight back. Stitch 3 in a row without a miss.' },
  { id: 'bullet', title: 'Use bullet time', need: 2, text: () => 'After a stitch, time slows for a moment. Dash into the next button before the ring runs out. Do it twice.' },
  { id: 'multi', title: 'Get a multi-kill', need: 1, text: () => 'Buttons in a line are a gift. Stitch at least 2 with one dash.' },
];

export interface TutorialState { step: number; count: number; wait: number; done: boolean }
export const startTutorial = (): TutorialState => ({ step: 0, count: 0, wait: 0, done: false });

/** Feed one game step's events to the tutorial. Returns true when a lesson was just finished. */
export function tutorialStep(t: TutorialState, w: World, events: readonly GameEvent[], dt: number): boolean {
  if (t.done) return false;
  const s = TUTORIAL[t.step];
  const p = w.players[0];
  for (const e of events) {
    if (s.id === 'dash' && e.type === 'land') t.count++;
    if (s.id === 'refund' && e.type === 'kill') t.count = Math.max(t.count, e.chain);
    if (s.id === 'refund' && e.type === 'grounded' && t.count < s.need) t.count = 0;
    if (s.id === 'bullet' && e.type === 'kill' && e.quick && e.multi === 1) t.count++;
    if (s.id === 'multi' && e.type === 'multi') t.count++;
  }
  if (t.count >= s.need) {
    t.step++;
    t.count = 0;
    t.wait = 1.1;
    w.enemies.length = 0;
    w.pending.length = 0;
    p.chain = 0;
    if (t.step >= TUTORIAL.length) { t.step = TUTORIAL.length - 1; t.done = true; }
    return true;
  }
  t.wait -= dt;
  if (t.wait <= 0) supply(t, w);
  return false;
}

/** Keep the right targets in reach for the current lesson. */
function supply(t: TutorialState, w: World): void {
  const id = TUTORIAL[t.step].id;
  const left = w.enemies.length + w.pending.length;
  if (id === 'dash') return;
  const p = w.players[0];
  // Aim the targets toward the roomier side of the arena.
  const base = Math.atan2(ARENA_H / 2 - p.y, ARENA_W / 2 - p.x + 0.01);
  const put = (a: number, d: number): void => queueSpawn(w, 'drifter', p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, 0);
  if (id === 'multi') {
    if (left > 1) return;
    for (let i = 0; i < 3; i++) put(base, 182 + i * 42);
    t.wait = 1;
    return;
  }
  if (left >= 3) return;
  put(base + (left - 1) * 0.9, 200 + left * 20);
  t.wait = 0.25;
}
