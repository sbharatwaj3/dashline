import { CHARGE, ELITE_ARC, RADIUS, SHIELD_TURN, SPEED, TURRET, TUNE } from './constants.ts';
import { angleDiff, keepIn, pushOut, turnToward } from './geom.ts';
import { range } from './rng.ts';
import type { Enemy, EnemyKind, Player, World } from './types.ts';

export const MAX_ORBS = 40;

export function makeEnemy(w: World, kind: EnemyKind, x: number, y: number): Enemy {
  const p = nearestPlayer(w, x, y);
  const facing = p ? Math.atan2(p.y - y, p.x - x) : 0;
  return {
    id: w.nextId++, kind, x, y, px: x, py: y, kx: 0, ky: 0, r: RADIUS[kind],
    facing: kind === 'elite' ? range(w.rngState, 0, Math.PI * 2) : facing,
    state: 0, timer: kind === 'turret' ? TURRET.first : 0, age: 0, harmless: 0.2, dead: false,
  };
}

export function nearestPlayer(w: World, x: number, y: number): Player | null {
  let best: Player | null = null;
  let bd = Infinity;
  for (const p of w.players) {
    if (!p.alive) continue;
    const d = (p.x - x) ** 2 + (p.y - y) ** 2;
    if (d < bd) { bd = d; best = p; }
  }
  return best;
}

/**
 * Can a slice from this side hurt it? (nx, ny) points from the enemy to the spark.
 * Shields only fall from behind; elites only through their bright side.
 */
export function isOpen(e: Enemy, nx: number, ny: number): boolean {
  if (e.kind === 'shield') return nx * Math.cos(e.facing) + ny * Math.sin(e.facing) < 0.1;
  if (e.kind === 'elite') return Math.abs(angleDiff(e.facing, Math.atan2(ny, nx))) < ELITE_ARC;
  return true;
}

export function shoot(w: World, x: number, y: number, a: number, speed: number): void {
  if (w.orbs.length >= MAX_ORBS) return;
  w.orbs.push({ id: w.nextId++, x, y, px: x, py: y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, life: 9, dead: false });
  w.events.push({ type: 'shoot', x, y });
}

export function updateEnemy(w: World, e: Enemy, dt: number): void {
  e.px = e.x;
  e.py = e.y;
  e.age += dt;
  if (e.harmless > 0) e.harmless -= dt;
  const speedUp = w.cfg.waves ? w.cfg.waves.speed : 1;
  const p = nearestPlayer(w, e.x, e.y);
  let vx = 0, vy = 0;
  if (p) {
    const dx = p.x - e.x, dy = p.y - e.y;
    const d = Math.hypot(dx, dy) || 1;
    const toward = Math.atan2(dy, dx);
    const sp = SPEED[e.kind] * speedUp;
    switch (e.kind) {
      case 'drifter':
      case 'shard':
      case 'splitter': {
        // A gentle weave so groups do not stack into one dot.
        const sway = Math.sin(e.age * 1.7 + e.id) * 0.35;
        e.facing = toward + sway;
        vx = Math.cos(e.facing) * sp;
        vy = Math.sin(e.facing) * sp;
        break;
      }
      case 'magnet':
        e.facing = toward;
        vx = (dx / d) * sp;
        vy = (dy / d) * sp;
        break;
      case 'shield':
        e.facing = turnToward(e.facing, toward, SHIELD_TURN * dt);
        vx = Math.cos(e.facing) * sp;
        vy = Math.sin(e.facing) * sp;
        break;
      case 'elite':
        e.facing += 0.8 * dt;
        vx = (dx / d) * sp;
        vy = (dy / d) * sp;
        break;
      case 'turret':
        e.facing = turnToward(e.facing, toward, 2.5 * dt);
        e.timer -= dt;
        if (e.state === 0 && e.timer <= TURRET.warn) { e.state = 1; w.events.push({ type: 'windup', x: e.x, y: e.y }); }
        if (e.timer <= 0) {
          shoot(w, e.x + Math.cos(e.facing) * 24, e.y + Math.sin(e.facing) * 24, e.facing, TUNE.orbSpeed * Math.min(1.25, speedUp));
          e.timer = TURRET.every;
          e.state = 0;
        }
        break;
      case 'charger':
        e.timer -= dt;
        if (e.state === 0) {
          e.facing = toward;
          vx = (dx / d) * sp;
          vy = (dy / d) * sp;
          if (d < CHARGE.range && e.timer <= 0 && e.harmless <= 0) {
            e.state = 1;
            e.timer = CHARGE.windup;
            w.events.push({ type: 'windup', x: e.x, y: e.y });
          }
        } else if (e.state === 1) {
          if (e.timer > CHARGE.lock) e.facing = turnToward(e.facing, toward, 4 * dt);
          if (e.timer <= 0) { e.state = 2; e.timer = CHARGE.rush; }
        } else if (e.state === 2) {
          vx = Math.cos(e.facing) * CHARGE.speed;
          vy = Math.sin(e.facing) * CHARGE.speed;
          if (e.timer <= 0) { e.state = 3; e.timer = CHARGE.rest; }
        } else if (e.timer <= 0) {
          e.state = 0;
          e.timer = 0.6;
        }
        break;
    }
  }
  e.x += (vx + e.kx) * dt;
  e.y += (vy + e.ky) * dt;
  const f = Math.exp(-6 * dt);
  e.kx *= f;
  e.ky *= f;
  settle(w, e, vx, vy, dt);
}

/** Keep an enemy out of walls, sliding around them instead of sticking. */
function settle(w: World, e: Enemy, vx: number, vy: number, dt: number): void {
  for (const wall of w.cfg.arena.walls) {
    const hit = pushOut(e.x, e.y, e.r, wall);
    if (!hit) continue;
    e.x = hit.x;
    e.y = hit.y;
    if (e.kind === 'charger' && e.state === 2) { e.state = 3; e.timer = CHARGE.rest; continue; }
    if (vx * hit.nx + vy * hit.ny < 0) {
      // Walk around: slide along the face, always the same way for one enemy.
      const side = e.id % 2 ? 1 : -1;
      const sp = Math.hypot(vx, vy) * 0.9 * dt * side;
      e.x += -hit.ny * sp;
      e.y += hit.nx * sp;
    }
  }
  const b = keepIn(e.x, e.y, e.r, w.bounds);
  if (b) {
    e.x = b.x;
    e.y = b.y;
    if (e.kind === 'charger' && e.state === 2) { e.state = 3; e.timer = CHARGE.rest; }
  }
}

/** Stop enemies from sitting on top of each other. */
export function separate(list: Enemy[]): void {
  const n = list.length;
  for (let i = 0; i < n; i++) {
    const a = list[i];
    for (let j = i + 1; j < n; j++) {
      const b = list[j];
      const dx = b.x - a.x;
      const min = (a.r + b.r) * 0.95;
      if (dx > min || dx < -min) continue;
      const dy = b.y - a.y;
      if (dy > min || dy < -min) continue;
      const d2 = dx * dx + dy * dy;
      if (d2 >= min * min || d2 < 1e-6) continue;
      const d = Math.sqrt(d2);
      const push = ((min - d) / d) * 0.1;
      const am = a.kind === 'turret' ? 0 : 1, bm = b.kind === 'turret' ? 0 : 1;
      a.x -= dx * push * am;
      a.y -= dy * push * am;
      b.x += dx * push * bm;
      b.y += dy * push * bm;
    }
  }
}
