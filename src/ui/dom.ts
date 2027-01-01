import type { Medal } from '../core/scoring.ts';

type Child = Node | string | number | null | undefined | false;
type Attrs = Record<string, string | number | boolean | null | undefined | ((e: never) => void)>;

/** Tiny element builder: h('button', { class: 'x', onclick: fn }, 'Hi') */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...kids: (Child | Child[])[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
  for (const c of kids.flat()) if (c !== null && c !== undefined && c !== false) el.append(typeof c === 'number' ? String(c) : c);
  return el;
}

export function setText(el: HTMLElement, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}

export function svg(markup: string, cls = ''): HTMLElement {
  const s = document.createElement('span');
  s.className = `svg ${cls}`;
  s.setAttribute('aria-hidden', 'true');
  s.innerHTML = markup; // only ever called with the fixed drawings in this file
  return s;
}

const MEDAL_ART: Record<Medal, [string, string, number]> = {
  none: ['#8a1a45', '#f2b8cb', 0], bronze: ['#c9763f', '#ffe0c2', 1], silver: ['#aebccb', '#ffffff', 2], gold: ['#f2a81d', '#fff6c9', 3], unbroken: ['#0f5256', '#ffffff', 4],
};
/** Sewn-on badges, told apart by the number of crosses as well as the colour. */
export function medalIcon(m: Medal): HTMLElement {
  const [fill, line, n] = MEDAL_ART[m];
  const cross = (x: number, y: number, s: number, c: string): string => `<path d="M${x - s} ${y - s}l${s * 2} ${s * 2}m0 ${-s * 2}l${-s * 2} ${s * 2}" stroke="${c}" stroke-width="4.5" stroke-linecap="round"/>`;
  const art = n === 4
    ? '<path d="M14 42C22 18 30 50 38 30S50 20 51 17" fill="none" stroke="var(--trail)" stroke-width="5" stroke-linecap="round" stroke-dasharray="8 7"/><path d="M12 50 54 12" stroke="#fff" stroke-width="4" stroke-linecap="round"/>'
    : [[], [[32, 32]], [[22, 32], [42, 32]], [[32, 22], [21, 41], [43, 41]]][n].map(([x, y]) => cross(x, y, n === 1 ? 9 : 6, line)).join('');
  return svg(`<svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="28" fill="${fill}" stroke="#3a0c22" stroke-width="3"/><circle cx="32" cy="32" r="23" fill="none" stroke="${line}" stroke-width="2.5" stroke-linecap="round" stroke-dasharray="5 5"/>${art}</svg>`, `medal medal-${m}`);
}

export const num = (n: number): string => Math.round(n).toLocaleString('en-US');
export const clock = (s: number): string => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;
