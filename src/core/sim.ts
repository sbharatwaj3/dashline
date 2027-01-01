import { bulletScale, DT, RADIUS, TUNE } from './constants.ts';
import { advance, STEP, type Flight } from './dash.ts';
import { isOpen, makeEnemy, separate, updateEnemy } from './enemies.ts';
import { BOSSES, makeBoss, updateBoss, weakPoints, weakPos } from './bosses.ts';
import { keepIn, pushOut, TAU } from './geom.ts';
import { makeRng, range } from './rng.ts';
import { BOSS_POINTS, FINISH_BONUS, killPoints, multiplier, ORB_POINTS, TAG_POINTS, toScore, WEAK_POINTS } from './scoring.ts';
import type { Enemy, Input, OverReason, Player, RunConfig, SpawnKind, World } from './types.ts';
import { boundsAt, genWave, isFree, legalize } from './waves.ts';

const MAX_LINES = 4000;

function makePlayer(id: number, x: number, y: number): Player {
  return {
    id, x, y, px: x, py: y, vx: 0, vy: 0, alive: true, dashing: false, dx: 1, dy: 0, dashLeft: 0, dashExtra: 0, dashKills: 0, dashSlices: 0,
    dashInBullet: false, closeIds: [], lastPad: -1, cooldown: 0, airborne: false, hover: 0, bullet: 0, chain: 0, chainDashes: 0, chainStartTick: 0,
    bestChain: 0, bestChainDashes: 0, bestFrom: 0, bestTo: 0, iframes: 0.5, stun: 0, respawn: 0, spare: 0, torn: false,
    raw: 0, kills: 0, multis: 0, bestMulti: 0, slices: 0, styles: 0, dashes: 0, misses: 0, tags: 0, deaths: 0,
  };
}

export function createWorld(cfg: RunConfig): World {
  const s = cfg.arena.start;
  const players = cfg.players === 2 ? [makePlayer(0, s.x - 150, s.y), makePlayer(1, s.x + 150, s.y)] : [makePlayer(0, s.x, s.y)];
  if (players.length === 1) players[0].spare = TUNE.spares;
  return {
    cfg, tick: 0, time: 0, rngState: makeRng(cfg.seed ^ 0x5eed), players, enemies: [], pending: [], orbs: [], boss: null, bossIndex: 0, bossGap: 0.6,
    bounds: boundsAt(cfg.arena, 0, cfg.duration), hitstop: 0, scale: 1, waveIndex: 0, waveClock: 0, nextId: 1, over: null, events: [], lines: [], marks: [], log: [], brokenBy: null,
  };
}

export const canDash = (w: World, i = 0): boolean => {
  const p = w.players[i];
  return !w.over && p.alive && !p.dashing && p.cooldown <= 0 && p.stun <= 0 && w.hitstop <= 0;
};

export const scoreOf = (w: World, i = 0): number => toScore(w.players[i].raw);

/** Advance the game by one fixed step. The only way the world ever changes. */
export function step(w: World, input: Input = []): void {
  w.events.length = 0;
  if (w.over) return;
  w.tick++;
  if (w.hitstop > 0) {
    w.hitstop -= DT;
    freeze(w);
    return;
  }

  for (const p of w.players) {
    const a = input[p.id];
    if (a !== null && a !== undefined && Number.isFinite(a) && canDash(w, p.id)) startDash(w, p, a);
  }

  // Slow motion: while floating after a slice, until you dash or 0.6 real seconds pass.
  const solo = w.players[0];
  w.scale = 1;
  if (w.cfg.players === 1 && solo.bullet > 0 && !solo.dashing) {
    solo.bullet -= DT;
    w.scale = bulletScale(w.cfg.bullet);
  }
  const dt = DT * w.scale;
  w.time += dt;
  w.bounds = boundsAt(w.cfg.arena, w.time, w.cfg.duration);

  for (const p of w.players) {
    updatePlayer(w, p, dt);
    if (w.hitstop > 0) break;
  }
  updateSpawns(w, dt);
  for (const e of w.enemies) updateEnemy(w, e, dt);
  separate(w.enemies);
  if (w.boss) updateBoss(w, w.boss, dt, (k, x, y) => queueSpawn(w, k, x, y, 0));
  updateBossQueue(w, dt);
  updateOrbs(w, dt);
  for (const p of w.players) checkHarm(w, p);
  if (w.enemies.some((e) => e.dead)) w.enemies = w.enemies.filter((e) => !e.dead);
  if (w.orbs.some((o) => o.dead)) w.orbs = w.orbs.filter((o) => !o.dead);
  checkGoal(w);
}

function freeze(w: World): void {
  for (const p of w.players) { p.px = p.x; p.py = p.y; }
  for (const e of w.enemies) { e.px = e.x; e.py = e.y; }
  for (const o of w.orbs) { o.px = o.x; o.py = o.y; }
  if (w.boss) { w.boss.px = w.boss.x; w.boss.py = w.boss.y; }
}

function startDash(w: World, p: Player, angle: number): void {
  p.dashing = true;
  p.dx = Math.cos(angle);
  p.dy = Math.sin(angle);
  p.dashLeft = TUNE.dashReach;
  p.dashExtra = 320;
  p.dashKills = 0;
  p.dashSlices = 0;
  p.dashInBullet = p.bullet > 0;
  p.bullet = 0;
  p.lastPad = -1;
  p.vx = p.vy = 0;
  p.dashes++;
  p.closeIds.length = 0;
  for (const e of w.enemies) {
    if (Math.hypot(e.x - p.x, e.y - p.y) - e.r - TUNE.playerR < TUNE.closeCall) p.closeIds.push(e.id);
  }
  w.log.push(w.tick, p.id, angle);
  if (w.lines.length < MAX_LINES) w.lines.push({ pts: [p.x, p.y], kills: 0, chain: p.chain, player: p.id, tick: w.tick });
  w.events.push({ type: 'dash', player: p.id, x: p.x, y: p.y, angle });
}

function lineOf(w: World, p: Player): { pts: number[]; kills: number; chain: number } | null {
  for (let i = w.lines.length - 1; i >= 0 && i >= w.lines.length - 3; i--) if (w.lines[i].player === p.id) return w.lines[i];
  return null;
}

function updatePlayer(w: World, p: Player, dt: number): void {
  p.px = p.x;
  p.py = p.y;
  if (!p.alive) {
    if (w.cfg.players === 2 && (p.respawn -= dt) <= 0) revive(w, p);
    return;
  }
  if (p.iframes > 0) p.iframes -= dt;
  if (p.stun > 0) p.stun -= dt;
  if (p.cooldown > 0 && !p.dashing) {
    p.cooldown -= dt;
    if (p.cooldown <= 0) w.events.push({ type: 'ready', player: p.id });
  }
  if (p.dashing) {
    fly(w, p, TUNE.dashSpeed * dt);
    return;
  }
  if (p.airborne && p.bullet <= 0) {
    p.hover -= dt;
    if (p.hover <= 0) ground(w, p);
  }
  p.x += p.vx * dt;
  p.y += p.vy * dt;
  const drift = w.cfg.arena.twists.includes('drift');
  const f = Math.exp(-(drift ? TUNE.driftFriction : TUNE.friction) * dt);
  p.vx *= f;
  p.vy *= f;
  const wallHit = (nx: number, ny: number): void => {
    const dot = p.vx * nx + p.vy * ny;
    if (dot < 0) { p.vx -= 1.7 * dot * nx; p.vy -= 1.7 * dot * ny; }
  };
  const b = keepIn(p.x, p.y, TUNE.playerR, w.bounds);
  if (b) { p.x = b.x; p.y = b.y; wallHit(b.nx, b.ny); }
  for (const wall of w.cfg.arena.walls) {
    const hit = pushOut(p.x, p.y, TUNE.playerR, wall);
    if (hit) { p.x = hit.x; p.y = hit.y; wallHit(hit.nx, hit.ny); }
  }
}

/** Break the chain: you touched the ground. */
function ground(w: World, p: Player): void {
  if (p.chain > 0) w.events.push({ type: 'grounded', player: p.id, chain: p.chain });
  p.airborne = false;
  p.chain = 0;
  p.chainDashes = 0;
  p.bullet = 0;
}

function endDash(w: World, p: Player, knocked = false): void {
  const hit = p.dashKills > 0 || p.dashSlices > 0;
  p.dashing = false;
  p.iframes = Math.max(p.iframes, TUNE.landGrace);
  const line = lineOf(w, p);
  if (line) { line.pts.push(p.x, p.y); line.kills = p.dashKills; line.chain = p.chain; }
  if (hit) {
    p.cooldown = 0;
    p.airborne = true;
    p.hover = TUNE.hover;
    p.chainDashes++;
    p.bestChainDashes = Math.max(p.bestChainDashes, p.chainDashes);
    p.bullet = w.cfg.players === 1 && w.cfg.bullet > 0 ? TUNE.bulletMax : 0;
    if (p.dashKills > 1) {
      p.multis++;
      p.bestMulti = Math.max(p.bestMulti, p.dashKills);
      w.events.push({ type: 'multi', player: p.id, x: p.x, y: p.y, n: p.dashKills });
    }
  } else {
    p.misses++;
    p.cooldown = TUNE.recharge;
    ground(w, p);
  }
  if (!knocked && w.cfg.arena.twists.includes('drift')) {
    p.vx = p.dx * TUNE.driftSpeed;
    p.vy = p.dy * TUNE.driftSpeed;
  }
  w.events.push({ type: 'land', player: p.id, hit });
}

function fly(w: World, p: Player, distance: number): void {
  const f: Flight = { x: p.x, y: p.y, dx: p.dx, dy: p.dy, left: p.dashLeft, lastPad: p.lastPad };
  let move = distance;
  while (move > 0.01 && p.dashing) {
    const s = Math.min(STEP, move, Math.max(f.left, 0.01));
    const res = advance(w, f, s);
    move -= s;
    p.x = f.x; p.y = f.y; p.dx = f.dx; p.dy = f.dy; p.dashLeft = f.left; p.lastPad = f.lastPad;
    if (res === 'pad') {
      lineOf(w, p)?.pts.push(p.x, p.y);
      w.events.push({ type: 'pad', player: p.id, x: p.x, y: p.y, pad: f.lastPad });
    }
    const killed = slice(w, p);
    if (!p.dashing) return;
    if (res === 'stop') {
      if (insideBoss(w, p) && p.dashExtra > 0 && f.left <= 0.001) {
        // Never strand the spark inside a boss: glide out the other side.
        f.left = 14;
        p.dashExtra -= 14;
      } else {
        endDash(w, p);
        return;
      }
    }
    if (killed) return; // hit-stop: freeze right on the cut
  }
}

const insideBoss = (w: World, p: Player): boolean => {
  const b = w.boss;
  return !!b && !b.dead && Math.hypot(p.x - b.x, p.y - b.y) < b.r + TUNE.playerR + 10;
};

function addChain(w: World, p: Player): void {
  if (p.chain === 0) p.chainStartTick = w.tick;
  p.chain++;
  p.kills++;
  if (p.chain > p.bestChain) {
    p.bestChain = p.chain;
    p.bestFrom = p.chainStartTick;
    p.bestTo = w.tick;
  }
  if (p.chain % TUNE.mendChain === 0 && p.spare < TUNE.spares && w.cfg.players === 1) {
    p.spare++;
    w.events.push({ type: 'mended', player: p.id });
  }
}

/** Cut everything the spark is touching right now. Returns true if something broke. */
function slice(w: World, p: Player): boolean {
  let killed = false;
  for (let i = 0; i < w.enemies.length; i++) {
    const e = w.enemies[i];
    if (e.dead || (e.kind === 'shard' && e.age < TUNE.shardSlip)) continue;
    const ox = p.x - e.x, oy = p.y - e.y;
    const reach = e.r + TUNE.hitR;
    const d2 = ox * ox + oy * oy;
    if (d2 > reach * reach) continue;
    const d = Math.sqrt(d2) || 1;
    if (!isOpen(e, d2 > 1e-6 ? ox / d : -p.dx, d2 > 1e-6 ? oy / d : -p.dy)) {
      bounceOff(w, p, e, ox / d, oy / d);
      return killed;
    }
    kill(w, p, e);
    killed = true;
  }
  for (const o of w.orbs) {
    if (o.dead) continue;
    const reach = TUNE.orbR + TUNE.hitR;
    if ((o.x - p.x) ** 2 + (o.y - p.y) ** 2 > reach * reach) continue;
    o.dead = true;
    p.dashSlices++;
    p.slices++;
    const points = Math.round(ORB_POINTS * multiplier(p.chain));
    p.raw += points;
    w.events.push({ type: 'slice', player: p.id, x: o.x, y: o.y, chain: p.chain, points });
  }
  if (w.boss && !w.boss.dead && w.boss.intro <= 0) killed = sliceBoss(w, p) || killed;
  if (w.cfg.players === 2) tag(w, p);
  return killed;
}

function kill(w: World, p: Player, e: Enemy): void {
  e.dead = true;
  p.dashKills++;
  addChain(w, p);
  const close = p.closeIds.includes(e.id);
  const quick = p.dashInBullet;
  if (close || quick) p.styles++;
  const points = killPoints({ kind: e.kind, chain: p.chain, multi: p.dashKills, quick, close });
  p.raw += points;
  if (w.marks.length < MAX_LINES * 2) w.marks.push({ x: e.x, y: e.y, kind: e.kind, chain: p.chain });
  w.hitstop = Math.min(TUNE.hitstopMax, TUNE.hitstop + 0.008 * (p.dashKills - 1));
  w.events.push({ type: 'kill', player: p.id, x: e.x, y: e.y, kind: e.kind, chain: p.chain, points, multi: p.dashKills, close, quick, dx: p.dx, dy: p.dy });
  if (e.kind === 'splitter') {
    // The halves fly out sideways from the cut.
    for (const side of [-1, 1]) {
      const s = makeEnemy(w, 'shard', e.x - p.dy * side * 16, e.y + p.dx * side * 16);
      s.kx = -p.dy * side * 330;
      s.ky = p.dx * side * 330;
      s.harmless = 0.45;
      w.enemies.push(s);
    }
  }
}

function bounceOff(w: World, p: Player, e: Enemy, nx: number, ny: number): void {
  const d = e.r + TUNE.hitR + 4;
  p.x = e.x + nx * d;
  p.y = e.y + ny * d;
  const fix = keepIn(p.x, p.y, TUNE.playerR, w.bounds);
  if (fix) { p.x = fix.x; p.y = fix.y; }
  p.vx = nx * 620;
  p.vy = ny * 620;
  p.iframes = 0.45;
  e.kx -= nx * 160;
  e.ky -= ny * 160;
  w.hitstop = TUNE.hitstop;
  w.events.push({ type: 'block', player: p.id, x: e.x + nx * e.r, y: e.y + ny * e.r });
  endDash(w, p, true);
}

function sliceBoss(w: World, p: Player): boolean {
  const b = w.boss!;
  const at = weakPos(b, b.next);
  if (Math.hypot(at.x - p.x, at.y - p.y) > b.weak[b.next].r + TUNE.hitR - 2) return false;
  b.next++;
  p.dashKills++;
  addChain(w, p);
  const points = Math.round(WEAK_POINTS * multiplier(p.chain));
  p.raw += points;
  w.marks.push({ x: at.x, y: at.y, kind: 'boss', chain: p.chain });
  w.hitstop = TUNE.hitstopMax;
  w.events.push({ type: 'weak', player: p.id, x: at.x, y: at.y, left: b.weak.length - b.next, chain: p.chain, points });
  if (b.next >= b.weak.length && b.round + 1 < b.rounds) {
    // Shell cracks: a short pause, a push, then the next round in a new order.
    b.round++;
    b.next = 0;
    b.weak = weakPoints(b.kind, b.round);
    b.spin = -b.spin;
    b.intro = 1;
    b.state = 0;
    b.timer = 2.2;
    w.hitstop = 0.18;
    w.events.push({ type: 'bossRound', kind: b.kind, x: b.x, y: b.y, round: b.round });
  } else if (b.next >= b.weak.length) {
    b.dead = true;
    p.raw += BOSS_POINTS;
    w.hitstop = 0.28;
    w.orbs.length = 0;
    w.events.push({ type: 'bossDead', kind: b.kind, x: b.x, y: b.y });
    w.boss = null;
    w.bossIndex++;
    w.bossGap = 2;
  }
  return true;
}

function tag(w: World, p: Player): void {
  const other = w.players[1 - p.id];
  if (!other.alive || other.dashing || other.iframes > 0 || other.stun > 0) return;
  if (Math.hypot(other.x - p.x, other.y - p.y) > TUNE.playerR + TUNE.hitR) return;
  other.stun = 0.9;
  other.iframes = 1.6;
  other.vx = p.dx * 520;
  other.vy = p.dy * 520;
  ground(w, other);
  p.tags++;
  p.dashSlices++;
  p.raw += Math.round(TAG_POINTS * multiplier(p.chain));
  w.hitstop = TUNE.hitstopMax;
  w.events.push({ type: 'tag', player: p.id, x: other.x, y: other.y });
}

function checkHarm(w: World, p: Player): void {
  if (!p.alive || p.dashing || p.iframes > 0) return;
  for (const e of w.enemies) {
    if (e.dead || e.harmless > 0) continue;
    const reach = e.r + TUNE.playerR * 0.75;
    if ((e.x - p.x) ** 2 + (e.y - p.y) ** 2 < reach * reach) { w.brokenBy = e.kind; return hurt(w, p); }
  }
  for (const o of w.orbs) {
    const reach = TUNE.orbR + TUNE.playerR * 0.7;
    if (!o.dead && (o.x - p.x) ** 2 + (o.y - p.y) ** 2 < reach * reach) { o.dead = true; w.brokenBy = 'orb'; return hurt(w, p); }
  }
  const b = w.boss;
  if (b && b.intro <= 0 && Math.hypot(b.x - p.x, b.y - p.y) < b.r + TUNE.playerR * 0.6) { w.brokenBy = 'boss'; hurt(w, p); }
}

function hurt(w: World, p: Player): void {
  if (w.cfg.invincible) {
    p.iframes = 1;
    ground(w, p);
    w.events.push({ type: 'torn', player: p.id, x: p.x, y: p.y });
    shove(w, p, 150);
    return;
  }
  if (p.spare > 0) {
    p.spare--;
    p.torn = true;
    p.iframes = 1.5;
    p.cooldown = 0;
    ground(w, p);
    shove(w, p, 280);
    w.hitstop = 0.16;
    w.events.push({ type: 'torn', player: p.id, x: p.x, y: p.y });
    return;
  }
  p.alive = false;
  p.deaths++;
  w.events.push({ type: 'death', player: p.id, x: p.x, y: p.y });
  if (w.cfg.players === 2) {
    ground(w, p);
    p.respawn = 1.6;
    p.raw = Math.max(0, p.raw - 400);
  } else finish(w, 'dead');
}

/** Shockwave: push enemies away and clear nearby orbs. */
function shove(w: World, p: Player, reach: number): void {
  for (const e of w.enemies) {
    const dx = e.x - p.x, dy = e.y - p.y;
    const d = Math.hypot(dx, dy) || 1;
    if (d < reach) { e.kx += (dx / d) * 900; e.ky += (dy / d) * 900; e.harmless = Math.max(e.harmless, 0.6); }
  }
  for (const o of w.orbs) if (Math.hypot(o.x - p.x, o.y - p.y) < reach) o.dead = true;
  const b = w.boss;
  if (b) {
    // Bosses do not move for anyone, so the spark is thrown clear instead.
    const dx = p.x - b.x, dy = p.y - b.y;
    const d = Math.hypot(dx, dy) || 1;
    if (d < b.r + 60) { p.vx = (dx / d) * 1500; p.vy = (dy / d) * 1500; }
  }
}

function revive(w: World, p: Player): void {
  const s = w.cfg.arena.start;
  p.alive = true;
  p.x = p.px = s.x + (p.id ? 150 : -150);
  p.y = p.py = s.y;
  p.vx = p.vy = 0;
  p.cooldown = 0;
  p.iframes = 1.6;
  p.stun = 0;
}

/** Ask for a spawn. The spot is moved if it is on a player, in a wall, or outside the arena. */
export function queueSpawn(w: World, kind: SpawnKind, x: number, y: number, delay: number): void {
  const spot = safeSpot(w, x, y, RADIUS[kind] + 6);
  w.pending.push({ kind, x: spot.x, y: spot.y, t: TUNE.spawnWarn + delay, total: TUNE.spawnWarn + delay });
}

const farFromPlayers = (w: World, x: number, y: number, min: number): boolean => w.players.every((p) => !p.alive || Math.hypot(p.x - x, p.y - y) >= min);

function safeSpot(w: World, x: number, y: number, r: number): { x: number; y: number } {
  const arena = w.cfg.arena;
  const first = legalize(arena, w.bounds, x, y, r, w.rngState);
  if (farFromPlayers(w, first.x, first.y, TUNE.spawnClear)) return first;
  const cx = arena.w / 2, cy = arena.h / 2;
  const d = Math.max(120, Math.hypot(first.x - cx, first.y - cy));
  const a0 = Math.atan2(first.y - cy, first.x - cx);
  for (let i = 1; i < 12; i++) {
    const a = a0 + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * (TAU / 12);
    const sx = cx + Math.cos(a) * d, sy = cy + Math.sin(a) * d;
    if (isFree(arena, w.bounds, sx, sy, r) && farFromPlayers(w, sx, sy, TUNE.spawnClear)) return { x: sx, y: sy };
  }
  const b = w.bounds;
  let best = first, far = -1;
  for (let i = 0; i < 60; i++) {
    const sx = range(w.rngState, b.x + r, b.x + b.w - r), sy = range(w.rngState, b.y + r, b.y + b.h - r);
    if (!isFree(arena, b, sx, sy, r)) continue;
    const near = Math.min(...w.players.filter((p) => p.alive).map((p) => Math.hypot(p.x - sx, p.y - sy)), 1e4);
    if (near >= TUNE.spawnClear) return { x: sx, y: sy };
    if (near > far) { far = near; best = { x: sx, y: sy }; }
  }
  return best;
}

/** Closest a spark may be to a spawn point when the enemy finally appears. */
export const APPEAR_CLEAR = 62;

function updateSpawns(w: World, dt: number): void {
  const c = w.cfg.waves;
  if (c && !(w.cfg.bosses.length && w.boss)) {
    w.waveClock -= dt;
    const alive = w.enemies.length + w.pending.length;
    const early = alive <= 3 && w.waveClock < c.interval - 0.5;
    if ((w.waveClock <= 0 || early || w.waveIndex === 0) && alive < c.maxAlive) {
      const wave = genWave(c, w.cfg.arena, w.waveIndex);
      for (const s of wave) queueSpawn(w, s.kind, s.x, s.y, s.delay);
      w.events.push({ type: 'wave', index: w.waveIndex });
      w.waveIndex++;
      w.waveClock = c.interval;
    }
  }
  let done = false;
  for (const s of w.pending) {
    s.t -= dt;
    if (s.t > 0) continue;
    // Shrinking walls may have swallowed the spot, and a spark may be standing on it.
    const r = RADIUS[s.kind];
    const k = keepIn(s.x, s.y, r, w.bounds);
    if (k) { s.x = k.x; s.y = k.y; }
    if (!farFromPlayers(w, s.x, s.y, APPEAR_CLEAR)) { s.t = 0.12; continue; }
    w.enemies.push(makeEnemy(w, s.kind, s.x, s.y));
    w.events.push({ type: 'spawn', x: s.x, y: s.y, kind: s.kind });
    s.total = -1;
    done = true;
  }
  if (done) w.pending = w.pending.filter((s) => s.total > 0);
}

function updateBossQueue(w: World, dt: number): void {
  if (w.boss || w.bossIndex >= w.cfg.bosses.length) return;
  w.bossGap -= dt;
  if (w.bossGap > 0) return;
  w.boss = makeBoss(w, w.cfg.bosses[w.bossIndex]);
  w.events.push({ type: 'bossIn', kind: w.boss.kind });
  // Do not land a boss on a spark.
  for (const p of w.players) {
    const b = w.boss, d = Math.hypot(p.x - b.x, p.y - b.y);
    if (d < BOSSES[b.kind].reach + 70) { p.vx = (p.x - b.x) / (d || 1) * 1400; p.vy = ((p.y - b.y) / (d || 1) || 1) * 1400; p.iframes = Math.max(p.iframes, 1.5); }
  }
}

function updateOrbs(w: World, dt: number): void {
  for (const o of w.orbs) {
    o.px = o.x;
    o.py = o.y;
    o.x += o.vx * dt;
    o.y += o.vy * dt;
    o.life -= dt;
    const b = w.bounds;
    if (o.life <= 0 || o.x < b.x || o.y < b.y || o.x > b.x + b.w || o.y > b.y + b.h) o.dead = true;
    for (const wall of w.cfg.arena.walls) if (pushOut(o.x, o.y, TUNE.orbR * 0.6, wall)) o.dead = true;
  }
}

function finish(w: World, reason: OverReason): void {
  w.over = reason;
  w.events.push({ type: 'over', reason });
}

function checkGoal(w: World): void {
  if (w.over) return;
  const g = w.cfg.goal, p = w.players[0];
  if (g) {
    const met =
      g.type === 'kills' ? p.kills >= g.n
      : g.type === 'chain' ? p.bestChain >= g.n
      : g.type === 'survive' ? w.time >= g.n
      : w.bossIndex >= w.cfg.bosses.length;
    if (met) return finish(w, 'goal');
  }
  if (w.cfg.duration !== null && w.time >= w.cfg.duration) {
    for (const q of w.players) if (q.alive) q.raw += FINISH_BONUS;
    finish(w, 'time');
  }
}

/** Run a recorded log again. Stops at `untilTick` if given. */
export function replay(cfg: RunConfig, log: readonly number[], untilTick = Infinity, maxTicks = 2_000_000): World {
  const w = createWorld(cfg);
  let i = 0;
  while (!w.over && w.tick < untilTick && w.tick < maxTicks) i = replayStep(w, log, i);
  return w;
}

/** One replay step; `i` is where we are in the log. Returns the new position. */
export function replayStep(w: World, log: readonly number[], i: number): number {
  const input: (number | null)[] = [null, null];
  while (i < log.length && log[i] === w.tick + 1) {
    input[log[i + 1]] = log[i + 2];
    i += 3;
  }
  step(w, input);
  return i;
}

/** A throw-away copy for looking ahead. History (lines, marks, log) is left out. */
export function cloneWorld(w: World): World {
  return {
    ...w,
    rngState: { ...w.rngState },
    players: w.players.map((p) => ({ ...p, closeIds: [...p.closeIds] })),
    enemies: w.enemies.map((e) => ({ ...e })),
    pending: w.pending.map((s) => ({ ...s })),
    orbs: w.orbs.map((o) => ({ ...o })),
    boss: w.boss ? { ...w.boss, weak: w.boss.weak.map((q) => ({ ...q })) } : null,
    bounds: { ...w.bounds }, events: [], lines: [], marks: [], log: [],
  };
}
