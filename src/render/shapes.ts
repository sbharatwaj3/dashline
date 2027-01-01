import { CHARGE, ELITE_ARC, TURRET } from '../core/constants.ts';
import { TAU } from '../core/geom.ts';
import type { Enemy, EnemyKind } from '../core/types.ts';
import { INK } from './look.ts';

type Ctx = CanvasRenderingContext2D;

/**
 * Draw one thing from the sewing box, centred on (0, 0). The shape tells you what it does:
 * a round button rolls, a popper comes apart, a thimble blocks, a pin charges, a pincushion shoots, a magnet pulls, a buckle has one open side.
 */
export function drawEnemy(c: Ctx, kind: EnemyKind, r: number, facing: number, color: string, t: number, e: Enemy | null, line = 3): void {
  c.lineWidth = line;
  c.strokeStyle = INK;
  c.fillStyle = color;
  c.lineJoin = 'round';
  c.lineCap = 'round';
  c.save();
  switch (kind) {
    case 'drifter': {
      disc(c, 0, 0, r);
      c.stroke();
      rim(c, r * 0.74);
      // The two holes look where it is heading.
      c.rotate(facing);
      c.fillStyle = INK;
      for (const s of [-1, 1]) disc(c, r * 0.2, s * r * 0.27, r * 0.16);
      break;
    }
    case 'shard': {
      c.rotate(facing);
      c.beginPath();
      c.arc(0, 0, r, -Math.PI / 2, Math.PI / 2);
      c.closePath();
      c.fill();
      c.stroke();
      c.fillStyle = INK;
      disc(c, r * 0.42, 0, r * 0.18);
      break;
    }
    case 'splitter': {
      c.rotate(Math.sin(t * 2 + (e?.id ?? 0)) * 0.25 + Math.PI / 4);
      for (const s of [-1, 1]) {
        c.fillStyle = color;
        c.beginPath();
        c.arc(s * 3.5, 0, r, s < 0 ? Math.PI / 2 : -Math.PI / 2, s < 0 ? -Math.PI / 2 : Math.PI / 2);
        c.closePath();
        c.fill();
        c.stroke();
        c.beginPath();
        c.arc(s * 3.5, 0, r * 0.45, s < 0 ? Math.PI / 2 : -Math.PI / 2, s < 0 ? -Math.PI / 2 : Math.PI / 2);
        c.stroke();
      }
      break;
    }
    case 'shield': {
      c.rotate(facing);
      c.fillStyle = '#f7a9bd';
      disc(c, -2, 0, r * 0.66);
      c.stroke();
      // Steel front, with a thimble's dimples.
      c.lineWidth = line * 2.5 + 5;
      arc(c, r, -1.42, 1.42);
      c.strokeStyle = color;
      c.lineWidth = line * 2.5;
      arc(c, r, -1.42, 1.42);
      c.fillStyle = INK;
      for (let i = -2; i <= 2; i++) disc(c, Math.cos(i * 0.55) * r, Math.sin(i * 0.55) * r, 1.7);
      // Soft back: a small open target.
      c.fillStyle = '#fff';
      disc(c, -r * 0.62, 0, 4);
      break;
    }
    case 'charger': {
      const wind = e && e.state === 1 ? 1 - e.timer / CHARGE.windup : 0;
      const hot = e && (e.state === 2 || (e.state === 1 && Math.sin(t * 40) > 0));
      c.rotate(facing);
      if (wind > 0) c.translate(-wind * 7 + Math.sin(t * 70) * wind * 2, 0);
      c.fillStyle = hot ? '#fff' : '#eef2f6';
      c.beginPath();
      c.moveTo(r * 1.45, 0);
      c.lineTo(-r * 0.3, -r * 0.42);
      c.lineTo(-r * 0.3, r * 0.42);
      c.closePath();
      c.fill();
      c.stroke();
      c.fillStyle = hot ? '#fff' : color;
      disc(c, -r * 0.45, 0, r * 0.62);
      c.stroke();
      c.fillStyle = 'rgba(255,255,255,0.75)';
      disc(c, -r * 0.62, -r * 0.2, r * 0.14);
      break;
    }
    case 'turret': {
      const warn = e ? Math.max(0, 1 - e.timer / TURRET.warn) : 0;
      // One long pin shows where it will shoot.
      c.save();
      c.rotate(facing);
      c.lineWidth = line + 1;
      c.beginPath();
      c.moveTo(0, 0);
      c.lineTo(r * 1.4 - warn * 6, 0);
      c.stroke();
      c.fillStyle = '#fff';
      c.lineWidth = line * 0.7;
      disc(c, r * 1.4 - warn * 6, 0, 4.5 + warn * 2);
      c.stroke();
      c.restore();
      c.lineWidth = line;
      c.beginPath();
      for (let i = 0; i <= 32; i++) { const a = (i * TAU) / 32, d = r * (0.94 + 0.07 * Math.cos(a * 8)); c[i ? 'lineTo' : 'moveTo'](Math.cos(a) * d, Math.sin(a) * d); }
      c.fill();
      c.stroke();
      c.lineWidth = line * 0.6;
      c.globalAlpha *= 0.5;
      c.beginPath();
      for (let i = 0; i < 8; i++) { const a = ((i + 0.5) * TAU) / 8; c.moveTo(Math.cos(a) * r * 0.35, Math.sin(a) * r * 0.35); c.lineTo(Math.cos(a) * r * 0.86, Math.sin(a) * r * 0.86); }
      c.stroke();
      c.globalAlpha /= 0.5;
      c.fillStyle = warn > 0 ? '#fff' : INK;
      disc(c, 0, 0, 4 + warn * 5);
      break;
    }
    case 'magnet': {
      c.rotate(facing);
      c.lineCap = 'butt';
      const shoe = (from: number): void => {
        c.beginPath();
        c.moveTo(r + from, -r * 0.62);
        c.lineTo(0, -r * 0.62);
        c.arc(0, 0, r * 0.62, -Math.PI / 2, Math.PI / 2, true);
        c.lineTo(r + from, r * 0.62);
        c.stroke();
      };
      c.lineWidth = line * 2.6 + 5;
      shoe(2.5);
      c.strokeStyle = color;
      c.lineWidth = line * 2.6;
      shoe(0);
      c.strokeStyle = '#fff';
      c.beginPath();
      c.moveTo(r * 0.55, -r * 0.62); c.lineTo(r, -r * 0.62);
      c.moveTo(r * 0.55, r * 0.62); c.lineTo(r, r * 0.62);
      c.stroke();
      break;
    }
    case 'elite': {
      c.beginPath();
      for (let i = 0; i < 6; i++) { const a = facing + (i * TAU) / 6 + Math.PI / 6; c[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); }
      c.closePath();
      c.fillStyle = '#a5691c';
      c.fill();
      c.lineWidth = line * 1.5;
      c.stroke();
      c.fillStyle = color;
      c.lineWidth = line;
      c.beginPath();
      c.moveTo(0, 0);
      c.arc(0, 0, r * 1.1, facing - ELITE_ARC * 0.62, facing + ELITE_ARC * 0.62);
      c.closePath();
      c.fill();
      c.stroke();
      c.fillStyle = INK;
      disc(c, 0, 0, r * 0.34);
      break;
    }
  }
  c.restore();
}

function disc(c: Ctx, x: number, y: number, r: number): void {
  c.beginPath();
  c.arc(x, y, r, 0, TAU);
  c.fill();
}
function arc(c: Ctx, r: number, a: number, b: number): void {
  c.beginPath();
  c.arc(0, 0, r, a, b);
  c.stroke();
}
function rim(c: Ctx, r: number): void {
  const a = c.globalAlpha, w = c.lineWidth;
  c.globalAlpha = a * 0.3;
  c.lineWidth = w * 0.7;
  arc(c, r, 0, TAU);
  c.globalAlpha = a;
  c.lineWidth = w;
}
