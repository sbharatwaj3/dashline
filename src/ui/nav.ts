/** Arrow-key and gamepad movement between buttons. Picks the closest control in the direction pressed. */
export type Dir = 'up' | 'down' | 'left' | 'right';
const PICK = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), a[href], summary';

export const focusables = (root: HTMLElement): HTMLElement[] => [...root.querySelectorAll<HTMLElement>(PICK)].filter((e) => !e.closest('[hidden]') && e.tabIndex >= 0);

export function moveFocus(root: HTMLElement, dir: Dir): boolean {
  const all = focusables(root);
  if (!all.length) return false;
  const cur = document.activeElement as HTMLElement | null;
  if (!cur || !all.includes(cur)) { (root.querySelector<HTMLElement>('[data-first]') ?? all[0]).focus(); return true; }
  const a = cur.getBoundingClientRect();
  let best: HTMLElement | null = null, score = Infinity;
  for (const el of all) {
    if (el === cur) continue;
    const b = el.getBoundingClientRect();
    const dx = b.left + b.width / 2 - (a.left + a.width / 2), dy = b.top + b.height / 2 - (a.top + a.height / 2);
    const along = dir === 'up' ? -dy : dir === 'down' ? dy : dir === 'left' ? -dx : dx;
    const side = dir === 'up' || dir === 'down' ? Math.max(0, Math.abs(dx) - (a.width + b.width) / 2) : Math.max(0, Math.abs(dy) - (a.height + b.height) / 2);
    if (along < 4) continue;
    const s = along + side * 2.5 + Math.abs(dir === 'up' || dir === 'down' ? dx : dy) * 0.15;
    if (s < score) { score = s; best = el; }
  }
  if (!best) return false;
  best.focus();
  best.scrollIntoView?.({ block: 'nearest' });
  return true;
}
