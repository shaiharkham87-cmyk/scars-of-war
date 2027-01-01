// Movement of the painted figures. Everything here is pure maths on a clock: no rules, no state, no pictures of its own.
// A figure stays one painting. pose() says how the whole body moves, and warp() bends the painting itself: chest, legs, and wings.
import * as D from '../shared/data.js';

const clamp = (x) => Math.max(0, Math.min(1, x)), ease = (x) => x * x * (3 - 2 * x), out = (x) => 1 - (1 - x) ** 3, mix = (a, b, k) => a + (b - a) * k;
/** Milliseconds from the start of an attack until it lands, which is when the hit, its sparks, and its numbers play. */
export const MELEE_HIT = 230, RELEASE = 160, FLIGHT = 260, GUN_FLIGHT = 300, DYING = 820, BOSS_DYING = 1500, FLINCH = 300;
const LENGTH = { melee: 460, ranged: 480, cast: 680, special: 950, heal: 700 };

/** How a soldier fights, from its role and projectile. */
export function styleOf(u, proj) { const d = D.UNITS[u]; return !proj ? 'melee' : d && (d.role === 'Mage' || d.role === 'Support') ? 'cast' : 'ranged'; }
/** Time from the attack event to the blow: `from` is the attacker's board piece, or null for a fort gun. */
export const hitDelay = (from, proj) => (!from || from.k === 's' ? GUN_FLIGHT : proj ? RELEASE + FLIGHT : MELEE_HIT);

/**
 * The pose of a board piece at time `now`. Lengths are in units of its own size.
 * e: { id, born, walk, way, clip: { kind, x, y, t0 }, hit, hitX, hitY, dying, st, boss, fly }
 * Returns { x, y, rot, sx, sy, alpha, flash, hurt, glow, lift, bend } where `lift` is the height off the ground.
 */
export function pose(e, now, calm = false) {
  const t = now / 1000, p = e.id * 1.7, big = e.boss ? 0.6 : 1, unit = e.k === 'u', fly = !!e.fly;
  const o = { x: 0, y: 0, rot: 0, sx: 1, sy: 1, alpha: 1, flash: 0, hurt: 0, glow: 0, lift: fly ? 0.24 : 0, bend: null }, b = { lean: 0, sway: 0, breath: 0, stride: 0, step: 0, flap: 0, beat: 0 };
  if (unit && !calm) { // breathing, a slow shift of weight, and wings
    const br = Math.sin(t * (e.boss ? 1.7 : 2.4) + p); b.breath = br * 0.022; b.sway = Math.sin(t * 1.15 + p * 1.3) * 0.016;
    if (fly) { const w = t * (e.boss ? 3 : 4.6) + p; b.flap = 0.075; b.beat = w; o.lift += Math.sin(w + 0.9) * 0.035 + Math.sin(t * 1.1 + p) * 0.02; o.rot += Math.sin(t * 0.9 + p) * 0.025; }
  }
  if (e.st === 'hold' && unit && !e.dying) { o.sy *= 0.965; o.sx *= 1.02; b.lean -= 0.025; } // braced behind the shield
  const age = (now - (e.born || 0)) / 300; if (age < 1) { const k = clamp(age); o.alpha = Math.max(0.15, k); if (!calm) { const s = Math.sin(k * Math.PI) * 0.12; o.sy *= 0.82 + 0.18 * out(k) + s; o.sx *= 1.1 - 0.1 * out(k) - s * 0.5; } }
  if (e.walk != null && unit) { // two strides to a tile
    const s = e.walk * 2, hop = Math.abs(Math.sin(s * Math.PI));
    if (fly) { o.rot += 0.13; b.flap = calm ? 0 : 0.12; o.lift += 0.04; } else if (!calm) { o.lift += hop * 0.11 * big; o.sy *= 0.955 + hop * 0.075; o.sx *= 1.03 - hop * 0.045; o.rot += 0.07 + Math.sin(s * Math.PI) * 0.035; b.lean += 0.06; b.stride = 0.07; b.step = s * Math.PI; }
  }
  const c = e.clip, q = c ? (now - c.t0) / LENGTH[c.kind] : 1;
  if (c && q >= 0 && q < 1) {
    const go = (n) => { o.x += c.x * n; o.y += c.y * n; };
    if (c.kind === 'melee') { // pull back, spring, settle
      const n = q < 0.34 ? -0.17 * ease(q / 0.34) : q < 0.52 ? mix(-0.17, 0.46, out((q - 0.34) / 0.18)) : 0.46 * (1 - ease((q - 0.52) / 0.48)), w = n / 0.46;
      go(n * (e.boss ? 1.3 : 1)); b.lean += w * 0.15; o.rot += w * 0.13; o.sx *= 1 + Math.max(0, w) * 0.07; o.sy *= 1 - Math.abs(w) * 0.045; if (q > 0.28 && q < 0.6) o.lift += Math.sin(((q - 0.28) / 0.32) * Math.PI) * 0.09;
    } else if (c.kind === 'ranged') { // draw, loose, recoil
      const r = RELEASE / LENGTH.ranged, n = q < r ? 0.05 * ease(q / r) : -0.15 * (1 - ease((q - r) / (1 - r))); go(n); b.lean += n * 0.95; o.rot += n * 0.55; o.sy *= 1 - Math.max(0, -n) * 0.25;
    } else if (c.kind === 'cast' || c.kind === 'heal') { const n = Math.sin(clamp(q * 1.15) * Math.PI); o.lift += n * 0.17; o.sy *= 1 + n * 0.05; o.sx *= 1 - n * 0.025; b.lean += (q < 0.3 ? -0.05 : 0.05) * n; o.glow = n; } else { // a boss gathers itself, then brings it down
      const up = q < 0.5 ? ease(q / 0.5) : q < 0.62 ? 1 - ((q - 0.5) / 0.12) * 1.7 : -0.7 * (1 - ease((q - 0.62) / 0.38));
      o.lift += Math.max(0, up) * 0.16; o.sy *= 1 + up * 0.085; o.sx *= 1 - up * 0.05; b.lean -= up * 0.1; o.rot -= up * 0.05; o.glow = q < 0.62 ? ease(clamp(q / 0.5)) : 1 - (q - 0.62) / 0.38; if (!calm && q < 0.5) o.x += Math.sin(now * 0.09) * 0.012 * up;
    }
  }
  const f = e.hit ? (now - e.hit) / FLINCH : 1;
  if (f >= 0 && f < 1) { // white, then red, while the blow carries the body back
    o.flash = f < 0.3 ? 0.9 * (1 - f / 0.3) : 0; o.hurt = f < 0.12 ? 0 : 0.55 * (1 - (f - 0.12) / 0.88);
    const k = (1 - f) ** 2 * (e.boss ? 0.35 : 1); o.x += (e.hitX || 0) * 0.17 * k; o.y += (e.hitY || 0) * 0.17 * k; if (!calm) { o.x += Math.sin(now * 0.11) * 0.035 * k; o.rot -= 0.1 * k; b.lean -= 0.08 * k; }
  }
  if (e.dying) {
    const d = clamp((now - e.dying) / (e.boss ? BOSS_DYING : DYING)), fall = ease(clamp((d - 0.22) / 0.42)), reel = Math.sin(clamp(d / 0.24) * Math.PI);
    o.alpha = 1 - ease(clamp((d - 0.58) / 0.42)); o.lift *= 1 - fall; b.flap *= 1 - fall; b.breath = b.sway = 0;
    if (unit) { o.x += (e.hitX || 0) * 0.12 * fall + (calm ? 0 : Math.sin(now * 0.07) * 0.025 * (1 - fall)); o.rot += -reel * 0.14 - fall * 1.3; o.sy *= 1 - fall * 0.16; o.y += fall * 0.06; } else { o.rot += fall * 0.16; o.sy *= 1 - fall * 0.5; o.x += calm ? 0 : Math.sin(now * 0.08) * 0.03 * (1 - d); }
  }
  if (!calm && unit) o.bend = b;
  return o;
}

/**
 * Draw a square painting `h` pixels high, feet at the origin, bent like a cut-out puppet.
 * Walkers bend in rows: the feet stay planted while hips, chest, and head follow, and the legs swing in turn. Flyers bend in columns: the wings beat.
 */
export function warp(g, pic, h, b) {
  const S = pic.naturalWidth || pic.width, L = -h / 2, T = -h * 0.965, over = 0.7; // a hair of overlap hides the seams
  if (b.flap > 0.001) {
    const n = 16, w = h / n, s = S / n, at = (i) => { const u = Math.abs((i + 0.5) / n - 0.5) * 2; return (Math.sin(b.beat - u * 1.1) * u ** 1.6 - Math.sin(b.beat) * 0.12) * b.flap * h; };
    for (let i = 0; i < n; i++) g.drawImage(pic, i * s, 0, s, S, L + i * w - over / 2, T - at(i), w + over, h);
    return;
  }
  const n = 14, hip = 0.34, rise = (v) => v + b.breath * Math.sin(clamp((v - 0.15) / 0.85) * Math.PI * 0.5), side = (v) => (b.lean * v ** 1.5 + b.sway * v * v) * h; // v: 0 at the feet, 1 at the head
  for (let i = 0; i < n; i++) {
    const v1 = 1 - i / n, v0 = 1 - (i + 1) / n, m = (v0 + v1) / 2, y1 = rise(v1), y0 = rise(v0), chest = 1 + b.breath * 0.7 * Math.sin(m * Math.PI), y = T + (1 - y1) * h, H = (y1 - y0) * h + over, x = L * chest + side(m), W = h * chest, sy = (i * S) / n, sh = S / n;
    const leg = b.stride && m < hip ? (1 - m / hip) * b.stride * h : 0;
    if (!leg) { g.drawImage(pic, 0, sy, S, sh, x, y, W, H); continue; }
    for (let k = 0; k < 8; k++) { const u = (k + 0.5) / 4 - 1, turn = Math.max(-1, Math.min(1, u * 3)) * Math.sin(b.step); g.drawImage(pic, (k * S) / 8, sy, S / 8, sh, x + (k * W) / 8 + turn * leg * 0.55 - over / 2, y - Math.max(0, turn) * leg * 0.6, W / 8 + over, H); } // one leg forward and up, the other planted behind
  }
}
