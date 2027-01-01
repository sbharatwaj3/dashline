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

/** Everything is cloth, thread, wood or metal: flat colour, a dark plum edge, no glow. */
export const INK = '#3a0c22';
export const FELT = '#a11c4f';
export const FELT_DEEP = '#7d1440';
export const MAT = '#0f5256';
export const CREAM = '#fff3e0';

const THREADS: Palette = {
  drifter: '#ffe6bf', shard: '#ffd79a', splitter: '#bfe3ff', shield: '#dbe3ea', charger: '#ffa02e', turret: '#8fd694', magnet: '#ff8676', elite: '#ffd23f',
  orb: '#ffffff', boss: '#86a9e6', weak: '#fff04d', wall: '#e9c18d', pad: '#c9a6ff',
};
/** Chosen to stay apart for red-green and blue-yellow colour blindness; every enemy also has its own shape. */
const SAFE: Palette = {
  drifter: '#ffe6bf', shard: '#ffd79a', splitter: '#8fd3ff', shield: '#eef2f6', charger: '#ff9a1f', turret: '#4fd0ae', magnet: '#ffffff', elite: '#f5e04a',
  orb: '#ffffff', boss: '#86a9e6', weak: '#fff04d', wall: '#e9c18d', pad: '#9ec8ff',
};
export const paletteFor = (l: Look): Palette => (l.colorBlind ? SAFE : THREADS);

export const DEFAULT_LOOK: Look = { trail: '#5fe3d4', style: 'beam', colorBlind: false, contrast: false, shake: true, calm: false };
