// Movement of the painted figures. Everything here is pure maths on a clock: no rules, no state, no pictures of its own.
// A figure stays one painting. pose() says how the whole body moves, and warp() bends the painting itself: chest, legs, and wings.
import * as D from '../shared/data.js';

const clamp = (x) => Math.max(0, Math.min(1, x)), ease = (x) => x * x * (3 - 2 * x), cubic = (x) => x * x * x, out = (x) => 1 - (1 - x) ** 3, mix = (a, b, k) => a + (b - a) * k;
/** Shoots past the mark and swings back to rest: 0 at 0, 1 at 1, over 1 in between. */
export const spring = (x) => (x >= 1 ? 1 : 1 - Math.cos(x * 9.4) * Math.exp(-5.2 * x) * (1 - x));
/** A wobble that starts at 0, swings both ways, and dies out by 1. */
const wobble = (x) => (x <= 0 || x >= 1 ? 0 : Math.sin(x * 15) * Math.exp(-4 * x) * (1 - x));
/** Milliseconds from the start of an attack until it lands, which is when the hit, its sparks, and its numbers play. */
export const MELEE_HIT = 230, RELEASE = 160, FLIGHT = 320, GUN_FLIGHT = 340, DYING = 820, BOSS_DYING = 1500, FLINCH = 380;
/** Bosses wind up for longer, and everyone sees it coming. */
export const BOSS_HIT = 430, BOSS_RELEASE = 330, SPECIAL_HIT = 580;
/** How long a fort takes to come down. */
export const COLLAPSE = 1400;
const LENGTH = { melee: 620, ranged: 560, cast: 700, special: 1200, heal: 700, smash: 980, hurl: 860 };

/** How a soldier fights, from its role and projectile. */
export function styleOf(u, proj) { const d = D.UNITS[u]; return !proj ? 'melee' : d && (d.role === 'Mage' || d.role === 'Support') ? 'cast' : 'ranged'; }
/** Time from the start of an attack until the shot leaves. */
export const releaseOf = (from) => (from?.boss ? BOSS_RELEASE : RELEASE);
/** Time from the attack event to the blow: `from` is the attacker's board piece, or null for a fort gun. */
export const hitDelay = (from, proj) => (!from || from.k === 's' ? GUN_FLIGHT : proj ? releaseOf(from) + FLIGHT : from.boss ? BOSS_HIT : MELEE_HIT);

/* ---------------------------------------------------------------- facing */
/** Point a piece along (dx, dy) on the screen. A move straight up or down keeps the side it was looking to. */
export function face(e, dx, dy) { const L = Math.hypot(dx, dy); if (L < 1e-3) return e; e.facingX = Math.abs(dx) / L > 0.2 ? Math.sign(dx) : e.facingX || 1; e.facingY = Math.abs(dy) / L > 0.38 ? Math.sign(dy) : 0; return e; }
/** Ease the drawn figure toward where it faces. `yaw` runs from -1 (left) to 1 (right), `pitch` from -1 (its back to us) to 1 (coming at us). */
export function turn(e, dt, calm = false) {
  const x = e.facingX || 1, y = e.facingY || 0; if (calm || e.yaw == null) { e.yaw = x; e.pitch = y; return e; }
  const k = 1 - Math.exp(-dt * 17); e.yaw += (x - e.yaw) * k; e.pitch += (y - e.pitch) * k * 0.7; if (Math.abs(x - e.yaw) < 0.01) e.yaw = x; if (Math.abs(y - e.pitch) < 0.01) e.pitch = y; return e;
}

// Poses are written into one object per piece, so a busy field makes no garbage for the browser to clean up.
const blank = () => Object.defineProperty({ x: 0, y: 0, rot: 0, sx: 1, sy: 1, alpha: 1, flash: 0, hurt: 0, glow: 0, lift: 0, bend: null }, 'b', { value: { lean: 0, sway: 0, breath: 0, stride: 0, step: 0, flap: 0, beat: 0 } });
/** Squash (n below 0) or stretch (n above 0) a body without changing its bulk. */
const flex = (o, n) => { o.sy *= 1 + n; o.sx *= 1 - n * 0.72; };

/**
 * The pose of a board piece at time `now`. Lengths are in units of its own size.
 * e: { id, born, walk, way, clip: { kind, x, y, t0 }, hit, hitX, hitY, dying, st, boss, fly }
 * Returns { x, y, rot, sx, sy, alpha, flash, hurt, glow, lift, bend } where `lift` is the height off the ground. Pass last frame's pose as `into` to reuse it.
 */
export function pose(e, now, calm = false, into = null) {
  const t = now / 1000, p = e.id * 1.7, big = e.boss ? 0.6 : 1, unit = e.k === 'u', fly = !!e.fly, o = into || blank(), b = o.b;
  o.x = o.y = o.rot = o.flash = o.hurt = o.glow = 0; o.sx = o.sy = o.alpha = 1; o.lift = fly ? 0.24 : 0; o.bend = null; b.lean = b.sway = b.breath = b.stride = b.step = b.flap = b.beat = 0;
  if (unit && !calm) { // breathing that fills fast and empties slowly, a shift of weight, and wings
    const w = t * (e.boss ? 1.7 : 2.4) + p, br = Math.sin(w + Math.sin(w) * 0.35); b.breath = br * (e.boss ? 0.028 : 0.024); b.sway = Math.sin(t * 1.15 + p * 1.3) * 0.018; flex(o, br * 0.011);
    if (fly) { const q = t * (e.boss ? 3 : 4.6) + p; b.flap = 0.08; b.beat = q; o.lift += Math.sin(q + 0.9) * 0.04 + Math.sin(t * 1.1 + p) * 0.02; o.rot += Math.sin(t * 0.9 + p) * 0.025; flex(o, Math.cos(q + 0.9) * 0.014); }
  }
  if (e.st === 'hold' && unit && !e.dying) { o.sy *= 0.965; o.sx *= 1.02; b.lean -= 0.025; } // braced behind the shield
  const age = (now - (e.born || 0)) / 520; if (age < 1) { // drops in, squashes on landing, springs up
    const k = clamp(age); o.alpha = Math.max(0.15, clamp(k * 3.5)); if (!calm) { if (k < 0.34) { const f = k / 0.34; if (unit) { o.lift += (1 - f * f) * 0.55; flex(o, 0.13 * (1 - f * 0.4)); } else flex(o, -0.6 * (1 - ease(f))); } else flex(o, -0.2 * Math.cos(((k - 0.34) / 0.66) * 8.5) * Math.exp(-4.4 * ((k - 0.34) / 0.66)) * (1 - k) * 1.5); }
  }
  if (e.walk != null && unit) { // two strides to a tile: stretched at the top of each, squashed where the foot lands
    const s = e.walk * 2, hop = Math.abs(Math.sin(s * Math.PI));
    if (fly) { o.rot += 0.15; b.flap = calm ? 0 : 0.13; o.lift += 0.05; flex(o, -0.03); } else if (!calm) { o.lift += hop * 0.125 * big; flex(o, (hop * 0.13 - 0.06) * (0.5 + big * 0.5)); o.rot += 0.08 + Math.sin(s * Math.PI) * 0.045; b.lean += 0.07; b.stride = 0.085; b.step = s * Math.PI; }
  }
  const c = e.clip, ms = c ? now - c.t0 : 0, len = c ? LENGTH[c.kind] : 1, q = c ? ms / len : 1;
  if (c && q >= 0 && q < 1) {
    let go = 0;
    if (c.kind === 'melee' || c.kind === 'smash') { // coil, spring, hang on the blow for a beat, then rebound to rest
      const boss = c.kind === 'smash', hit = boss ? BOSS_HIT : MELEE_HIT, coil = hit * (boss ? 0.76 : 0.64), hang = hit + (boss ? 110 : 55), back = boss ? -0.24 : -0.18, far = boss ? 0.62 : 0.48; let w;
      if (ms < coil) { const k = out(ms / coil); w = -k; go = back * k; flex(o, -0.12 * k); if (boss && !calm) { o.lift += 0.16 * k; go += Math.sin(now * 0.09) * 0.014 * k; } } else if (ms < hit) { const k = cubic((ms - coil) / (hit - coil)); w = mix(-1, 1, k); go = mix(back, far, k); flex(o, mix(-0.12, 0.1, k)); o.lift += Math.sin(k * Math.PI) * 0.12 + (boss ? 0.16 * (1 - k) : 0); } else if (ms < hang) { w = 1; go = far; flex(o, -0.13); } else { const k = (ms - hang) / (len - hang); w = 1 - spring(k); go = far * w; flex(o, -0.13 * w); }
      b.lean += w * 0.17; o.rot += w * (boss ? 0.16 : 0.14); if (boss) o.glow = ms < hit ? ease(ms / hit) : 1 - (ms - hit) / (len - hit);
    } else if (c.kind === 'ranged' || c.kind === 'hurl') { // draw, loose, recoil, recover
      const boss = c.kind === 'hurl', r = boss ? BOSS_RELEASE : RELEASE, n = ms < r ? 0.07 * ease(ms / r) : -0.2 * (1 - spring((ms - r) / (len - r))) - 0.03 * (1 - q); go = n; b.lean += n * 0.95; o.rot += n * 0.55; flex(o, ms < r ? (boss ? 0.12 : -0.07) * ease(ms / r) : Math.min(0, n) * 0.55); if (boss) { o.lift += ms < r ? 0.12 * ease(ms / r) : 0.12 * (1 - out((ms - r) / (len - r))); o.glow = ms < r ? ease(ms / r) : 1 - (ms - r) / (len - r); }
    } else if (c.kind === 'cast' || c.kind === 'heal') { // sink, rise with the spell, settle
      const n = q < 0.16 ? 0 : Math.sin(clamp((q - 0.16) / 0.84) * Math.PI), sink = q < 0.16 ? Math.sin((q / 0.16) * Math.PI) : 0; o.lift += n * 0.2; flex(o, n * 0.08 - sink * 0.1); b.lean += (q < 0.3 ? -0.05 : 0.06) * n; o.glow = Math.sin(clamp(q * 1.15) * Math.PI);
    } else { // a boss gathers itself, hangs in the air, then brings it down
      const k = ms / SPECIAL_HIT, slam = (ms - SPECIAL_HIT) / (len - SPECIAL_HIT);
      if (k < 0.84) { const up = ease(k / 0.84); o.lift += up * 0.3; flex(o, k < 0.2 ? -0.1 * Math.sin((k / 0.2) * Math.PI) : up * 0.13); b.lean -= up * 0.1; o.rot -= up * 0.07; if (!calm) { o.x += Math.sin(now * 0.09) * 0.02 * up; o.y += Math.cos(now * 0.11) * 0.01 * up; } } else if (k < 1) { const d = cubic((k - 0.84) / 0.16); o.lift += 0.3 * (1 - d); flex(o, mix(0.13, 0.05, d)); o.rot += mix(-0.07, 0.06, d); } else { const w = 1 - spring(slam); flex(o, -0.24 * w); b.lean += 0.08 * w; o.rot += 0.06 * w; }
      o.glow = k < 1 ? ease(clamp(k * 1.1)) : 1 - slam;
    }
    o.x += c.x * go; o.y += c.y * go;
  }
  const f = e.hit ? (now - e.hit) / FLINCH : 1;
  if (f >= 0 && f < 1) { // white, then red, while the blow carries the body back and it springs upright again
    o.flash = f < 0.24 ? 0.95 * (1 - f / 0.24) : 0; o.hurt = f < 0.1 ? 0 : 0.58 * (1 - (f - 0.1) / 0.9);
    const k = (1 - f) ** 2 * (e.boss ? 0.35 : 1) * (unit ? 1 : 0.3); o.x += (e.hitX || 0) * 0.2 * k; o.y += (e.hitY || 0) * 0.2 * k;
    if (!calm) { const w = wobble(f) * (e.boss ? 0.4 : 1); o.x += Math.sin(now * 0.11) * 0.035 * k; if (unit) { o.rot -= 0.13 * k; b.lean -= 0.09 * k; } else o.rot += w * 0.09; flex(o, -0.13 * k + w * 0.07); }
  }
  if (e.dying) {
    const d = clamp((now - e.dying) / (e.boss ? BOSS_DYING : DYING)), k = clamp((d - 0.2) / 0.36), fall = k < 1 ? k * k * (1.1 * k - 0.1) : 1, land = clamp((d - 0.56) / 0.3), reel = Math.sin(clamp(d / 0.22) * Math.PI);
    o.alpha = 1 - ease(clamp((d - 0.62) / 0.38)); o.lift *= 1 - clamp(fall); b.flap *= 1 - clamp(fall); b.breath = b.sway = 0;
    if (unit) { // thrown upright, topples faster and faster, bounces once, lies still
      const hop = calm || !land || land >= 1 ? 0 : Math.abs(Math.sin(land * Math.PI * 1.6)) * (1 - land); o.x += (e.hitX || 0) * 0.16 * fall + (calm ? 0 : Math.sin(now * 0.07) * 0.025 * (1 - fall)); o.rot += -reel * 0.18 - fall * 1.34 + hop * 0.12; o.lift += hop * 0.05 * big; flex(o, reel * 0.07); if (land) { o.sy *= 1 - 0.14 * out(land); o.sx *= 1 + hop * 0.08; } o.y += fall * 0.06;
    } else { o.rot += fall * 0.2 + (calm ? 0 : Math.sin(now * 0.05) * 0.03 * (1 - d)); o.sy *= 1 - fall * 0.62; o.sx *= 1 + fall * 0.08; o.x += calm ? 0 : Math.sin(now * 0.08) * 0.04 * (1 - d); }
  }
  if (!calm && unit) o.bend = b;
  return o;
}

/**
 * Draw a square painting `h` pixels high, feet at the origin, bent like a cut-out puppet.
 * Walkers bend in rows: the feet stay planted while hips, chest, and head follow, and the legs swing in turn. Flyers bend in columns: the wings beat.
 * `fore` is the way the painting faces (1 right, -1 left). `near` above 0 brings the head and shoulders toward us, below 0 sends them away.
 */
export function warp(g, pic, h, b, fore = 1, near = 0) {
  const S = pic.naturalWidth || pic.width, L = -h / 2, T = -h * 0.965, over = 0.7; // a hair of overlap hides the seams
  if (b.flap > 0.001) {
    const n = 16, w = h / n, s = S / n, at = (i) => { const u = Math.abs((i + 0.5) / n - 0.5) * 2; return (Math.sin(b.beat - u * 1.1) * u ** 1.6 - Math.sin(b.beat) * 0.12) * b.flap * h; };
    for (let i = 0; i < n; i++) g.drawImage(pic, i * s, 0, s, S, L + i * w - over / 2, T - at(i), w + over, h);
    return;
  }
  const n = 14, hip = 0.34, rise = (v) => v + b.breath * Math.sin(clamp((v - 0.15) / 0.85) * Math.PI * 0.5), side = (v) => (b.lean * fore * v ** 1.5 + b.sway * v * v) * h; // v: 0 at the feet, 1 at the head
  for (let i = 0; i < n; i++) {
    const v1 = 1 - i / n, v0 = 1 - (i + 1) / n, m = (v0 + v1) / 2, y1 = rise(v1), y0 = rise(v0), chest = 1 + b.breath * 0.7 * Math.sin(m * Math.PI) + near * (m - 0.4), y = T + (1 - y1) * h, H = (y1 - y0) * h + over, x = L * chest + side(m), W = h * chest, sy = (i * S) / n, sh = S / n;
    const leg = b.stride && m < hip ? (1 - m / hip) * b.stride * h : 0;
    if (!leg) { g.drawImage(pic, 0, sy, S, sh, x, y, W, H); continue; }
    for (let k = 0; k < 8; k++) { const u = (k + 0.5) / 4 - 1, turn = Math.max(-1, Math.min(1, u * 3)) * Math.sin(b.step); g.drawImage(pic, (k * S) / 8, sy, S / 8, sh, x + (k * W) / 8 + turn * leg * 0.55 - over / 2, y - Math.max(0, turn) * leg * 0.6, W / 8 + over, H); } // one leg forward and up, the other planted behind
  }
}
