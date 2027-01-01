import '@fontsource/chango/latin-400.css';
import '@fontsource/grandstander/latin-500.css';
import '@fontsource/grandstander/latin-700.css';
import './style.css';
import { App } from './ui/app.ts';
import { badSaveScreen, titleScreen } from './ui/screens.ts';
import { helpScreen } from './ui/screens-more.ts';
import { crash, guard } from './ui/crash.ts';

async function boot(): Promise<void> {
  const root = document.querySelector<HTMLElement>('#app')!;
  const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
  if (!canvas.getContext('2d')) throw new Error('This browser cannot draw on a canvas.');
  // The fonts are bundled; wait briefly so the canvas text uses them, but never block the game on them.
  await Promise.race([
    Promise.all(['20px Chango', '500 16px Grandstander', '700 16px Grandstander'].map((f) => document.fonts.load(f))).catch(() => undefined),
    new Promise((r) => setTimeout(r, 1500)),
  ]);
  const app = new App(root, canvas, { home: titleScreen, help: helpScreen, badSave: badSaveScreen });
  document.querySelector('#loading')?.remove();
  Object.assign(window, { dashline: app });
  app.start();
}

guard();
boot().catch(crash);
