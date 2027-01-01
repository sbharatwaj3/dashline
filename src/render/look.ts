import type { EnemyKind } from '../core/types.ts';

export type TrailStyle = 'beam' | 'comet' | 'ribbon' | 'prism' | 'zigzag';
export interface Look {
  trail: string;
  style: TrailStyle;
  colorBlind: boolean;
  contrast: boolean;
  shake: boolean;
  calm: boolean;
}

export type Palette = Record<EnemyKind | 'orb' | 'boss' | 'weak' | 'wall' | 'pad', string>;

const NEON: Palette = {
  drifter: '#ff5f7a', shard: '#ffb454', splitter: '#ff9f2e', shield: '#4f9dff', charger: '#ff3b5c', turret: '#b78bff', magnet: '#ff6be6', elite: '#ffd84a',
  orb: '#d5b8ff', boss: '#ff5f7a', weak: '#ffe45c', wall: '#4861c9', pad: '#39e6a0',
};
/** Chosen to stay apart for red-green and blue-yellow colour blindness; every enemy also has its own shape. */
const SAFE: Palette = {
  drifter: '#ff8a3d', shard: '#ffc08a', splitter: '#f0e442', shield: '#56b4e9', charger: '#ff5a1f', turret: '#cc9bd6', magnet: '#ffffff', elite: '#f5d90a',
  orb: '#eadcf5', boss: '#ff8a3d', weak: '#f0e442', wall: '#6f86d8', pad: '#00d3a7',
};
export const paletteFor = (l: Look): Palette => (l.colorBlind ? SAFE : NEON);

export const DEFAULT_LOOK: Look = { trail: '#5ef2ff', style: 'beam', colorBlind: false, contrast: false, shake: true, calm: false };
