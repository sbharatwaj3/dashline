import '@fontsource/kanit/latin-800-italic.css';
import '@fontsource/kanit/latin-700-italic.css';
import { AudioEngine } from './audio/audio.ts';
import { botInput, makeBot, SKILLED } from './core/bot.ts';
import { endless } from './core/modes.ts';
import { DEFAULT_KEYS } from './core/save.ts';
import { Renderer } from './render/renderer.ts';
import { DEFAULT_LOOK } from './render/look.ts';
import { RunInput } from './ui/input.ts';
import { Session } from './ui/session.ts';

// Phase 1: one arena, drifters only, straight into play.
const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
const renderer = new Renderer(canvas);
renderer.setLook(DEFAULT_LOOK);
const audio = new AudioEngine();
const q = new URLSearchParams(location.search);
const cfg = endless(Number(q.get('seed') ?? 3));
if (!q.has('all')) cfg.waves!.weights = { drifter: 1 };
const size = (): void => renderer.resize(innerWidth, innerHeight, devicePixelRatio);
addEventListener('resize', size);
size();
canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;touch-action:none';
document.body.style.margin = '0';
let session: Session;
const input = new RunInput(canvas, DEFAULT_KEYS, 1, {
  spark: (i) => renderer.toScreen(session.world.players[i].x, session.world.players[i].y),
  pause: () => { session.paused = !session.paused; },
  restart: () => start(),
  wake: () => { audio.unlock(); audio.play('run'); },
});
function start(): void {
  const bot = makeBot(SKILLED, 5);
  session = new Session({ cfg, renderer, audio, input, assist: 'light', driver: q.has('bot') ? (w) => [botInput(bot, w)] : undefined });
  Object.assign(window, { session, renderer });
}
start();
let last = performance.now();
const loop = (t: number): void => { session.frame((t - last) / 1000); last = t; requestAnimationFrame(loop); };
requestAnimationFrame(loop);
