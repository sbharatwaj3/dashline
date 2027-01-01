import type { Medal } from './scoring.ts';

export type StyleId = 'beam' | 'comet' | 'ribbon' | 'prism' | 'zigzag';
export interface TrailColor { id: string; name: string; hex: string }

/** Spark colours everyone has from the start. */
export const COLORS: readonly TrailColor[] = [
  { id: 'glacier', name: 'Glacier', hex: '#5ef2ff' },
  { id: 'sherbet', name: 'Sherbet', hex: '#ff9ecf' },
  { id: 'firefly', name: 'Firefly', hex: '#c8ff5a' },
  { id: 'lantern', name: 'Lantern', hex: '#ffb55e' },
  { id: 'tidepool', name: 'Tidepool', hex: '#4dffb8' },
  { id: 'dusk', name: 'Dusk', hex: '#b6a1ff' },
  { id: 'moonmilk', name: 'Moonmilk', hex: '#e9efff' },
];
export const colorHex = (id: string): string => (COLORS.find((c) => c.id === id) ?? COLORS[0]).hex;

export interface TrailUnlock { id: StyleId; name: string; how: string; needs: { medal: Exclude<Medal, 'none'>; count: number } | null }
/** Trail shapes earned with daily medals. A better medal always counts toward a lesser one. */
export const STYLES: readonly TrailUnlock[] = [
  { id: 'beam', name: 'Beam', how: 'Yours from the start', needs: null },
  { id: 'comet', name: 'Comet', how: 'Win 1 daily medal of any kind', needs: { medal: 'bronze', count: 1 } },
  { id: 'ribbon', name: 'Ribbon', how: 'Win 3 daily silvers or better', needs: { medal: 'silver', count: 3 } },
  { id: 'zigzag', name: 'Livewire', how: 'Win 5 daily golds or better', needs: { medal: 'gold', count: 5 } },
  { id: 'prism', name: 'Prism', how: 'Win an Unbroken medal', needs: { medal: 'unbroken', count: 1 } },
];

export type MedalCounts = Record<Exclude<Medal, 'none'>, number>;
const ORDER = ['bronze', 'silver', 'gold', 'unbroken'] as const;

export function isUnlocked(s: TrailUnlock, m: MedalCounts): boolean {
  if (!s.needs) return true;
  const from = ORDER.indexOf(s.needs.medal);
  return ORDER.slice(from).reduce((n, k) => n + m[k], 0) >= s.needs.count;
}
