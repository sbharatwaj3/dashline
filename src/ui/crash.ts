import { h } from './dom.ts';
import { eraseAll } from './storage.ts';

let shown = false;

/** Last resort: say what happened and offer a way on. */
export function crash(err: unknown): void {
  if (shown) return;
  shown = true;
  console.error(err);
  document.querySelector('#loading')?.remove();
  const detail = err instanceof Error ? err.message : String(err);
  document.body.append(h('div', { class: 'screen center crash', role: 'alert' }, h('div', { class: 'card' },
    h('h1', {}, 'Something broke'),
    h('p', {}, 'Your saved progress should be fine. Reload to keep playing.'),
    h('p', { class: 'note' }, detail),
    h('button', { class: 'btn primary', onclick: () => location.reload() }, 'Reload'),
    h('button', { class: 'btn', onclick: () => { eraseAll(); location.reload(); } }, 'Erase my data and reload'))));
}

export function guard(): void {
  addEventListener('error', (e) => { if (e.error) crash(e.error); });
  addEventListener('unhandledrejection', (e) => crash(e.reason));
}
