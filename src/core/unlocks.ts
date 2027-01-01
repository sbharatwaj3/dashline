import type { Medal } from './scoring.ts';

export type StyleId = 'beam' | 'comet' | 'ribbon' | 'prism' | 'zigzag';
export interface TrailColor { id: string; name: string; hex: string }

/** Thread colours everyone has from the start. The ids stay as they were, so old saves keep their pick. */
export const COLORS: readonly TrailColor[] = [
  { id: 'glacier', name: 'Peacock', hex: '#5fe3d4' },
  { id: 'sherbet', name: 'Ballet', hex: '#ffb3d4' },
  { id: 'firefly', name: 'Lime', hex: '#d3f25b' },
  { id: 'lantern', name: 'Marigold', hex: '#ffbf47' },
  { id: 'tidepool', name: 'Mint', hex: '#9af0b8' },
  { id: 'dusk', name: 'Lilac', hex: '#cdb4ff' },
  { id: 'moonmilk', name: 'Bone', hex: '#fff6e6' },
];
export const colorHex = (id: string): string => (COLORS.find((c) => c.id === id) ?? COLORS[0]).hex;

export interface TrailUnlock { id: StyleId; name: string; how: string; needs: { medal: Exclude<Medal, 'none'>; count: number } | null }
/** Stitches earned with daily medals. A better medal always counts toward a lesser one. */
export const STYLES: readonly TrailUnlock[] = [
  { id: 'beam', name: 'Running stitch', how: 'Yours from the start', needs: null },
  { id: 'comet', name: 'Seed stitch', how: 'Win 1 daily medal of any kind', needs: { medal: 'bronze', count: 1 } },
  { id: 'ribbon', name: 'Satin stitch', how: 'Win 3 daily silvers or better', needs: { medal: 'silver', count: 3 } },
  { id: 'zigzag', name: 'Zigzag stitch', how: 'Win 5 daily golds or better', needs: { medal: 'gold', count: 5 } },
  { id: 'prism', name: 'Rainbow thread', how: 'Win an Unbroken medal', needs: { medal: 'unbroken', count: 1 } },
];

export type MedalCounts = Record<Exclude<Medal, 'none'>, number>;
const ORDER = ['bronze', 'silver', 'gold', 'unbroken'] as const;

export function isUnlocked(s: TrailUnlock, m: MedalCounts): boolean {
  if (!s.needs) return true;
  const from = ORDER.indexOf(s.needs.medal);
  return ORDER.slice(from).reduce((n, k) => n + m[k], 0) >= s.needs.count;
}
