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
  none: ['#2a3577', '#5563b8', 0], bronze: ['#7a3d1d', '#f0a070', 1], silver: ['#4b5a85', '#dfe7ff', 2], gold: ['#8a5a00', '#ffd84a', 3], unbroken: ['#0b3a55', '#ffffff', 4],
};
/** Medals are told apart by the number of slashes as well as the colour. */
export function medalIcon(m: Medal): HTMLElement {
  const [fill, line, n] = MEDAL_ART[m];
  const cuts = n === 4
    ? `<path d="M12 46 25 22 33 42 52 16" fill="none" stroke="var(--trail)" stroke-width="6" stroke-linejoin="round" stroke-linecap="round"/><path d="M12 46 25 22 33 42 52 16" fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`
    : Array.from({ length: n }, (_, i) => { const x = 32 + (i - (n - 1) / 2) * 11; return `<path d="M${x - 7} 44 ${x + 7} 20" stroke="${line}" stroke-width="5" stroke-linecap="round"/>`; }).join('');
  const el = svg(`<svg viewBox="0 0 64 64"><path d="M32 3 57 17.5v29L32 61 7 46.500v-29z" fill="${fill}" stroke="${line}" stroke-width="3.5" stroke-linejoin="round" ${m === 'none' ? 'stroke-dasharray="6 6"' : ''}/>${cuts}</svg>`, `medal medal-${m}`);
  return el;
}

export const num = (n: number): string => Math.round(n).toLocaleString('en-US');
export const clock = (s: number): string => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;
