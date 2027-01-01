import { CHARGE, ELITE_ARC, TURRET } from '../core/constants.ts';
import { TAU } from '../core/geom.ts';
import type { Enemy, EnemyKind } from '../core/types.ts';

type Ctx = CanvasRenderingContext2D;

const DARK = 'rgba(8,12,38,0.92)';

/**
 * Draw one enemy centred on (0, 0). The shape tells you what it does:
 * round drifts, a seam splits, a thick arc blocks, an arrow charges, a barrel shoots, a horseshoe pulls, one bright side is the way in.
 */
export function drawEnemy(c: Ctx, kind: EnemyKind, r: number, facing: number, color: string, t: number, e: Enemy | null, line = 3): void {
  c.lineWidth = line;
  c.strokeStyle = color;
  c.fillStyle = DARK;
  c.lineJoin = 'round';
  c.lineCap = 'round';
  c.save();
  switch (kind) {
    case 'drifter': {
      disc(c, r);
      c.fillStyle = color;
      c.beginPath();
      c.arc(Math.cos(facing) * r * 0.35, Math.sin(facing) * r * 0.35, r * 0.34, 0, TAU);
      c.fill();
      break;
    }
    case 'shard': {
      c.rotate(facing);
      c.beginPath();
      c.arc(0, 0, r, -Math.PI / 2, Math.PI / 2);
      c.closePath();
      c.fill();
      c.stroke();
      break;
    }
    case 'splitter': {
      c.rotate(Math.sin(t * 2 + (e?.id ?? 0)) * 0.25 + Math.PI / 4);
      for (const s of [-1, 1]) {
        c.beginPath();
        c.arc(s * 3.5, 0, r, s < 0 ? Math.PI / 2 : -Math.PI / 2, s < 0 ? -Math.PI / 2 : Math.PI / 2);
        c.closePath();
        c.fill();
        c.stroke();
        c.beginPath();
        c.fillStyle = color;
        c.arc(s * r * 0.55, 0, r * 0.17, 0, TAU);
        c.fill();
        c.fillStyle = DARK;
      }
      break;
    }
    case 'shield': {
      c.rotate(facing);
      c.beginPath();
      c.arc(-2, 0, r * 0.62, 0, TAU);
      c.fill();
      c.stroke();
      c.lineWidth = line * 2.5;
      c.beginPath();
      c.arc(0, 0, r, -1.42, 1.42);
      c.stroke();
      // Soft back: a small open target.
      c.fillStyle = '#fff';
      c.beginPath();
      c.arc(-r * 0.62, 0, 3.4, 0, TAU);
      c.fill();
      break;
    }
    case 'charger': {
      const wind = e && e.state === 1 ? 1 - e.timer / CHARGE.windup : 0;
      c.rotate(facing);
      if (wind > 0) c.translate(-wind * 7 + Math.sin(t * 70) * wind * 2, 0);
      c.beginPath();
      c.moveTo(r * 1.2, 0);
      c.lineTo(-r * 0.85, -r * 0.95);
      c.lineTo(-r * 0.4, 0);
      c.lineTo(-r * 0.85, r * 0.95);
      c.closePath();
      if (e && e.state === 1 && Math.sin(t * 40) > 0) c.fillStyle = color;
      if (e && e.state === 2) c.fillStyle = color;
      c.fill();
      c.stroke();
      break;
    }
    case 'turret': {
      c.save();
      c.rotate(Math.PI / 4);
      c.beginPath();
      c.rect(-r * 0.78, -r * 0.78, r * 1.56, r * 1.56);
      c.fill();
      c.stroke();
      c.restore();
      c.rotate(facing);
      const warn = e ? Math.max(0, 1 - e.timer / TURRET.warn) : 0;
      c.fillStyle = color;
      c.fillRect(0, -4, r * 1.25 - warn * 5, 8);
      c.beginPath();
      c.arc(0, 0, 5 + warn * 5, 0, TAU);
      c.fillStyle = warn > 0 ? '#fff' : color;
      c.fill();
      break;
    }
    case 'magnet': {
      c.rotate(facing);
      c.lineCap = 'butt';
      c.lineWidth = line * 2.6;
      c.beginPath();
      c.moveTo(r, -r * 0.62);
      c.lineTo(0, -r * 0.62);
      c.arc(0, 0, r * 0.62, -Math.PI / 2, Math.PI / 2, true);
      c.lineTo(r, r * 0.62);
      c.stroke();
      c.strokeStyle = '#fff';
      c.beginPath();
      c.moveTo(r * 0.62, -r * 0.62); c.lineTo(r, -r * 0.62);
      c.moveTo(r * 0.62, r * 0.62); c.lineTo(r, r * 0.62);
      c.stroke();
      break;
    }
    case 'elite': {
      c.beginPath();
      for (let i = 0; i < 6; i++) { const a = facing + (i * TAU) / 6 + Math.PI / 6; c[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); }
      c.closePath();
      c.fill();
      c.globalAlpha *= 0.55;
      c.lineWidth = line * 1.8;
      c.stroke();
      c.globalAlpha /= 0.55;
      c.fillStyle = color;
      c.beginPath();
      c.moveTo(0, 0);
      c.arc(0, 0, r * 1.06, facing - ELITE_ARC * 0.62, facing + ELITE_ARC * 0.62);
      c.closePath();
      c.fill();
      c.fillStyle = DARK;
      c.beginPath();
      c.arc(0, 0, r * 0.36, 0, TAU);
      c.fill();
      break;
    }
  }
  c.restore();
}

function disc(c: Ctx, r: number): void {
  c.beginPath();
  c.arc(0, 0, r, 0, TAU);
  c.fill();
  c.stroke();
}
