// Battle effects: sparks, smoke, slashes, runes, shockwaves, muzzle flashes, and shots in flight.
// Everything is laid out from its start time, so effects can be booked ahead and never drift from the server's timeline. No rules live here.
import { puff } from './bases.js';

const TAU = Math.PI * 2, rnd = (a, b) => a + Math.random() * (b - a), out = (x) => 1 - (1 - x) ** 3;
const LOOSE = new Set(['puff', 'ember', 'spark', 'mote', 'bubble', 'drawn']); // what nobody misses when the field is full
/** Light, body, and dark of every element, as rgb triplets. */
export const TONES = {
  steel: ['255,246,214', '255,196,104', '120,104,92'], fire: ['255,236,170', '255,128,38', '70,50,46'], ice: ['240,252,255', '140,218,255', '110,150,186'], soul: ['240,228,255', '186,140,255', '76,58,120'], void: ['255,214,250', '186,70,232', '48,24,74'],
  storm: ['240,253,255', '120,220,255', '70,96,140'], holy: ['255,252,226', '255,216,110', '150,120,70'], leaf: ['236,255,206', '140,216,96', '62,92,44'], mud: ['214,226,120', '136,160,48', '74,68,34'], tide: ['224,248,255', '78,182,255', '48,92,140'], stone: ['240,228,206', '188,168,136', '98,86,72'], heal: ['240,255,236', '120,240,160', '60,130,90'], ward: ['236,250,255', '130,204,255', '60,110,170'],
};
const KIND = { arrow: 'steel', bolt: 'steel', harpoon: 'steel', ball: 'fire', bomb: 'fire', fire: 'fire', ember: 'fire', hex: 'void', storm: 'storm', holy: 'holy', void: 'void', soul: 'soul', leaf: 'leaf', ice: 'ice', stone: 'stone', sand: 'stone', ring: 'holy', tide: 'tide', prism: 'soul', mud: 'mud', quake: 'stone' };
export const toneOf = (kind) => TONES[KIND[kind] || kind] || TONES.steel;
/** What each boss is made of. Season bosses go by what they throw. */
const ELEMENT = { grubnok: 'mud', vesska: 'ice', kaelvhorr: 'fire', madrigal: 'soul', oruvaal: 'void' };
export const elementOf = (b) => ELEMENT[b.art || b.id] || ELEMENT[b.id] || KIND[b.proj] || 'fire';

export class Vfx {
  /** At most `cap` particles live at once. Spent ones are kept and used again, so a long battle makes no garbage. */
  constructor(calm, cap = 420) { this.calm = calm; this.cap = cap; this.list = []; this.spare = []; this.kick = null; this.rich = 1; this.slow = 0; }
  add(kind, o) {
    if (this.list.length >= this.cap) { if (LOOSE.has(kind)) return; const i = this.list.findIndex((p) => LOOSE.has(p.kind)); this.spare.push(...this.list.splice(Math.max(0, i), 1)); }
    const p = this.spare.pop() || {}; p.kind = kind; p.a = 1; p.life = 400; p.under = false; p.vx = p.vy = p.g = 0; this.list.push(Object.assign(p, o));
  }
  /** How many loose particles to throw: fewer for players who ask for less motion, and fewer on a device that is falling behind. */
  many(n) { return Math.ceil(n * (this.calm ? 0.3 : this.rich)); }
  /** Watch the frame time. A device that cannot hold about 50 frames a second gets lighter effects until it can. */
  tune(dt) { this.slow += (dt - this.slow) * 0.06; this.rich = Math.max(0.4, Math.min(1, this.rich + (this.slow > 0.021 ? -0.02 : 0.004))); }
  /** Rattle the whole field from `t0`. `amp` is in pixels. A weaker shake never cuts a stronger one short. */
  shake(t0, amp, ms = 420) { if (this.calm) return; const k = this.kick; if (!k || t0 >= k.t0 + k.ms * 0.6 || amp > k.amp) { if (k && k.t0 > t0 && k.amp > amp) return; this.next = k && t0 > k.t0 && t0 < k.t0 + k.ms ? k : null; this.kick = { t0, amp, ms }; } }
  offset(now) { let x = 0, y = 0; for (const k of [this.kick, this.next]) { const q = k ? (now - k.t0) / k.ms : 1; if (!(q >= 0 && q < 1)) continue; const a = k.amp * (1 - q) ** 2; x += Math.sin(now * 0.083) * a; y += Math.cos(now * 0.107) * a * 0.75; if (k === this.kick) break; } const o = (this.off ||= [0, 0]); o[0] = x; o[1] = y; return o; }

  /* ------------------------------------------------------------ recipes */
  sparks(x, y, s, t0, tone = TONES.steel, n = 12, dir = null) { for (let i = 0; i < this.many(n); i++) { const a = dir == null ? rnd(0, TAU) : dir + rnd(-0.9, 0.9), v = s * rnd(0.9, 2.6); this.add('spark', { x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - s * 0.5, g: s * 4.2, t0, life: rnd(220, 460), r: s * rnd(0.018, 0.034), rgb: tone[i % 3 ? 1 : 0] }); } this.add('glow', { x, y, r: s * 0.5, t0, life: 190, rgb: tone[0], a: 0.95, grow: 0.5 }); }
  smoke(x, y, s, t0, tone = TONES.steel, n = 6, a = 0.5) { for (let i = 0; i < this.many(n); i++) this.add('puff', { x: x + rnd(-0.16, 0.16) * s, y: y + rnd(-0.1, 0.08) * s, vx: rnd(-0.22, 0.22) * s, vy: -s * rnd(0.25, 0.75), t0: t0 + i * 22, life: rnd(620, 1150), r: s * rnd(0.12, 0.24), grow: 1.7, rgb: tone[2], a }); }
  embers(x, y, s, t0, tone = TONES.fire, n = 10) { for (let i = 0; i < this.many(n); i++) this.add('ember', { x: x + rnd(-0.28, 0.28) * s, y: y + rnd(-0.3, 0.2) * s, vx: rnd(-0.18, 0.18) * s, vy: -s * rnd(0.4, 1.15), t0: t0 + rnd(0, 200), life: rnd(500, 1100), r: s * rnd(0.014, 0.03), rgb: tone[i % 2], wave: rnd(0, 9) }); }
  dust(x, y, s, t0, n = 4) { if (this.calm) return; for (let i = 0; i < n; i++) this.add('puff', { under: true, x: x + rnd(-0.1, 0.1) * s, y, vx: rnd(-0.55, 0.55) * s, vy: -s * rnd(0.04, 0.26), t0, life: rnd(300, 560), r: s * rnd(0.05, 0.1), grow: 1.6, rgb: '206,184,140', a: 0.5 }); }
  /** A blade or claw crossing the target. `dir` is the way the blow travels. */
  slash(x, y, s, t0, dir, tone = TONES.steel, claws = false) { for (let i = 0; i < (claws ? 3 : 1); i++) this.add('slash', { x: x + (claws ? Math.cos(dir + 1.57) * (i - 1) * s * 0.15 : 0), y: y + (claws ? Math.sin(dir + 1.57) * (i - 1) * s * 0.15 : 0), r: s * (claws ? 0.4 : 0.5), dir, t0: t0 - 40 + i * 24, life: 250, rgb: tone[0], edge: tone[1], w: claws ? 0.55 : 1 }); }
  ring(x, y, r, t0, rgb, o = {}) { this.add('ring', { under: true, x, y, r, t0, life: 480, rgb, w: 5, ...o }); }
  rune(x, y, r, t0, tone, life = 680) { this.add('rune', { under: true, x, y, r, t0, life, rgb: tone[1], lit: tone[0] }); }
  ripple(x, y, r, t0) { this.add('ripple', { x, y, r, t0, life: 430, rgb: TONES.ward[1], lit: TONES.ward[0] }); }
  heal(x, y, s, t0) { this.ring(x, y + s * 0.3, s * 0.52, t0, TONES.heal[1], { life: 620, w: 3.5 }); for (let i = 0; i < this.many(9); i++) { const a = (i / 9) * TAU; this.add('mote', { x: x + Math.cos(a) * s * 0.34, y: y + s * 0.3 + Math.sin(a) * s * 0.12, vx: 0, vy: -s * rnd(0.6, 1), t0: t0 + i * 28, life: rnd(560, 820), r: s * rnd(0.035, 0.055), rgb: TONES.heal[1], lit: TONES.heal[0] }); } }
  /** Smoke and fire at a gun's mouth, pointing along `dir`. */
  muzzle(x, y, s, t0, dir) { const mx = x + Math.cos(dir) * s * 0.3, my = y + Math.sin(dir) * s * 0.3; this.add('muzzle', { x: mx, y: my, r: s * 0.62, dir, t0, life: 150 }); this.add('glow', { x: mx, y: my, r: s * 0.7, t0, life: 200, rgb: '255,190,90', a: 0.9, grow: 0.4 }); for (let i = 0; i < this.many(9); i++) this.add('puff', { x: mx, y: my, vx: Math.cos(dir) * s * rnd(0.1, 0.9) + rnd(-0.12, 0.12) * s, vy: Math.sin(dir) * s * rnd(0.1, 0.6) - s * rnd(0.15, 0.6), t0: t0 + 30 + i * 18, life: rnd(700, 1300), r: s * rnd(0.1, 0.18), grow: 2.1, rgb: i % 3 ? '214,208,200' : '120,112,108', a: 0.55 }); }
  /** Something landing hard: the burst depends on what it is made of. */
  blast(x, y, r, t0, kind) {
    const T = toneOf(kind), s = r * 0.62;
    this.add('glow', { x, y, r: r * 1.05, t0, life: 330, rgb: T[1], a: 0.9, grow: 0.45 }); this.add('glow', { x, y, r: r * 0.55, t0, life: 190, rgb: T[0], a: 1, grow: 0.6 }); this.ring(x, y, r, t0, T[1], { life: 520, w: 6 });
    if (kind === 'quake' || kind === 'stone') { this.ring(x, y, r * 1.12, t0 + 90, T[0], { life: 560, w: 3 }); this.add('cracks', { under: true, x, y, r: r * 0.85, t0, life: 1100, n: 7 }); this.shards(x, y, s, t0, T, 12); this.smoke(x, y, s * 1.2, t0, T, 9, 0.55); return; }
    if (kind === 'ice') { this.shards(x, y, s * 1.1, t0, T, 14); this.smoke(x, y, s, t0, ['', '', '214,238,250'], 6, 0.4); return; }
    if (kind === 'mud') { for (let i = 0; i < this.many(14); i++) this.add('bubble', { x: x + rnd(-0.7, 0.7) * r, y: y + rnd(-0.25, 0.3) * r, vx: rnd(-0.1, 0.1) * s, vy: -s * rnd(0.2, 0.8), t0: t0 + rnd(0, 260), life: rnd(420, 900), r: s * rnd(0.05, 0.14), rgb: T[1], lit: T[0] }); this.smoke(x, y, s * 1.3, t0, ['', '', '122,146,44'], 8, 0.42); return; }
    if (kind === 'soul' || kind === 'void') { for (let i = 0; i < 3; i++) this.bolt(x + rnd(-0.5, 0.5) * r, y - r * rnd(1.4, 2), x + rnd(-0.3, 0.3) * r, y, t0 + i * 45, T); this.embers(x, y, s * 1.3, t0, T, 12); this.smoke(x, y, s, t0, T, 5, 0.5); return; }
    this.sparks(x, y, s * 1.1, t0, T, 16); this.embers(x, y, s * 1.2, t0, T, 10); this.smoke(x, y - s * 0.1, s * 1.25, t0 + 60, T, 8, 0.6);
  }
  /** A blow on masonry: a flash, chips flying off, a skirt of dust, and smoke that keeps climbing. `hard` runs from 0 to 1. */
  masonry(x, y, s, t0, hard = 0.4, flash = 1) {
    this.add('glow', { x, y, r: s * (0.55 + hard * 0.35), t0, life: 200, rgb: '255,244,214', a: 0.9 * flash, grow: 0.5 }); this.add('glow', { x, y, r: s * (0.7 + hard * 0.5), t0, life: 400, rgb: '255,140,50', a: 0.45 * flash, grow: 0.4 });
    this.shards(x, y, s * (0.9 + hard * 0.5), t0, TONES.stone, 8 + Math.round(hard * 12)); this.sparks(x, y, s * 0.9, t0, TONES.fire, 6 + Math.round(hard * 8)); this.smoke(x, y, s * (1 + hard * 0.5), t0 + 40, TONES.stone, 5 + Math.round(hard * 4), 0.55); this.smoke(x, y - s * 0.1, s, t0 + 260, ['', '', '52,44,44'], 4 + Math.round(hard * 4), 0.5); this.dust(x, y + s * 0.5, s * 1.3, t0 + 90, 5 + Math.round(hard * 6));
  }
  /** A boss lets go: a white core, rings racing out along the ground, and its element thrown in every direction. */
  shockwave(x, y, r, t0, tone) {
    this.add('glow', { x, y, r: r * 0.8, t0, life: 300, rgb: tone[0], a: 1, grow: 0.5 }); this.add('glow', { x, y, r: r * 1.5, t0, life: 560, rgb: tone[1], a: 0.7, grow: 0.5 });
    for (let i = 0; i < 3; i++) this.ring(x, y + r * 0.14, r * (1.6 - i * 0.3), t0 + i * 80, tone[i === 1 ? 0 : 1], { life: 640, w: 11 - i * 3 }); this.add('cracks', { under: true, x, y: y + r * 0.2, r: r * 0.95, t0, life: 1300, n: 9 });
    for (let i = 0; i < this.many(22); i++) { const a = (i / 22) * TAU + rnd(-0.1, 0.1), v = r * rnd(1.6, 3.2); this.add('spark', { x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.55, t0, life: rnd(260, 520), r: r * rnd(0.014, 0.03), rgb: tone[i % 2] }); }
    this.embers(x, y, r, t0, tone, 14); this.dust(x, y + r * 0.25, r * 1.5, t0 + 30, 14);
  }
  /** The aura of a boss about to strike: shorter than gather(), for its ordinary blows. */
  charge(x, y, s, t0, tone, ms) { this.rune(x, y + s * 0.42, s * 0.72, t0, tone, ms * 1.5); for (let i = 0; i < this.many(12); i++) { const a = rnd(0, TAU), d = s * rnd(0.8, 1.2); this.add('drawn', { x: x + Math.cos(a) * d, y: y + Math.sin(a) * d * 0.8, x1: x, y1: y, t0: t0 + rnd(0, ms * 0.5), life: ms * 0.5, r: s * rnd(0.02, 0.04), rgb: tone[1] }); } }
  shards(x, y, s, t0, T, n) { for (let i = 0; i < this.many(n); i++) { const a = rnd(-Math.PI, 0), v = s * rnd(0.8, 2.4); this.add('shard', { x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: s * 5, t0, life: rnd(380, 680), r: s * rnd(0.03, 0.08), rgb: T[i % 2 ? 1 : 2], spin: rnd(-12, 12) }); } }
  bolt(x0, y0, x1, y1, t0, T) { this.add('bolt', { x: x0, y: y0, x1, y1, t0, life: 230, rgb: T[1], lit: T[0], seed: Math.random() * 99 }); }
  /** A boss gathering power: light drawn in from all around, runes underfoot, then the release. */
  gather(x, y, s, t0, tone, ms) { this.rune(x, y + s * 0.36, s * 0.95, t0, tone, ms * 1.35); for (let i = 0; i < this.many(20); i++) { const a = rnd(0, TAU), d = s * rnd(0.9, 1.5); this.add('drawn', { x: x + Math.cos(a) * d, y: y + Math.sin(a) * d * 0.8, x1: x, y1: y, t0: t0 + rnd(0, ms * 0.6), life: ms * 0.42, r: s * rnd(0.02, 0.045), rgb: tone[1] }); } this.ring(x, y + s * 0.36, s * 1.7, t0 + ms, tone[1], { life: 560, w: 8 }); this.ring(x, y + s * 0.36, s * 1.25, t0 + ms + 80, tone[0], { life: 520, w: 4 }); this.embers(x, y, s * 1.2, t0 + ms, tone, 14); }

  draw(g, now, under) {
    const L = this.list; if (!under) { let n = 0; for (let i = 0; i < L.length; i++) { const p = L[i]; if (now - p.t0 < p.life) L[n++] = p; else if (this.spare.length < this.cap) this.spare.push(p); } L.length = n; }
    g.save(); g.lineCap = 'round'; g.lineJoin = 'round';
    for (let i = 0; i < L.length; i++) { const p = L[i]; if (!!p.under !== under) continue; const q = (now - p.t0) / p.life; if (q < 0 || q >= 1) continue; const t = (now - p.t0) / 1000; g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; DRAW[p.kind](g, p, q, p.x + (p.vx || 0) * t, p.y + (p.vy || 0) * t + ((p.g || 0) * t * t) / 2, t); }
    g.restore();
  }
}
// Soft sprites and colour names, looked up by the rgb triplet itself so that drawing builds no strings.
const blots = new Map(), inks = new Map();
const blot = (g, rgb, x, y, r) => { let c = blots.get(rgb); if (!c) blots.set(rgb, (c = puff(rgb))); g.drawImage(c, x - r, y - r, r * 2, r * 2); };
const ink = (rgb) => { let c = inks.get(rgb); if (!c) inks.set(rgb, (c = `rgb(${rgb})`)); return c; };
const zig = (g, p, x0, y0, x1, y1, n, amp) => { g.beginPath(); g.moveTo(x0, y0); const dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy) || 1; for (let i = 1; i < n; i++) { const k = i / n, j = Math.sin(p * 12.9 + i * 78.2) * amp; g.lineTo(x0 + dx * k - (dy / L) * j, y0 + dy * k + (dx / L) * j); } g.lineTo(x1, y1); g.stroke(); };
const DRAW = {
  glow(g, p, q, x, y) { g.globalCompositeOperation = 'lighter'; g.globalAlpha = p.a * (1 - q) ** 1.4; blot(g, p.rgb, x, y, p.r * (1 - p.grow + p.grow * 2 * out(q))); },
  puff(g, p, q, x, y) { g.globalAlpha = p.a * Math.sin(Math.min(1, 0.25 + q * 0.75) * Math.PI); blot(g, p.rgb, x, y, p.r * (1 + p.grow * out(q))); },
  spark(g, p, q, x, y, t) { const vy = p.vy + p.g * t, L = 0.032; g.globalCompositeOperation = 'lighter'; g.globalAlpha = 1 - q * q; g.strokeStyle = ink(p.rgb); g.lineWidth = p.r * 2 * (1 - q * 0.6); g.beginPath(); g.moveTo(x, y); g.lineTo(x - p.vx * L, y - vy * L); g.stroke(); },
  ember(g, p, q, x, y, t) { g.globalCompositeOperation = 'lighter'; g.globalAlpha = Math.sin(Math.min(1, q + 0.2) * Math.PI) * (0.75 + Math.sin(t * 22 + p.wave) * 0.25); blot(g, p.rgb, x + Math.sin(t * 5 + p.wave) * p.r * 4, y, p.r * 3.4 * (1 - q * 0.5)); },
  mote(g, p, q, x, y) { const r = p.r * (1 - q * 0.4); g.globalCompositeOperation = 'lighter'; g.globalAlpha = Math.sin(q * Math.PI); blot(g, p.rgb, x, y, r * 2.6); g.strokeStyle = ink(p.lit); g.lineWidth = r * 0.6; g.beginPath(); g.moveTo(x - r, y); g.lineTo(x + r, y); g.moveTo(x, y - r); g.lineTo(x, y + r); g.stroke(); },
  drawn(g, p, q) { const k = q * q, x = p.x + (p.x1 - p.x) * k, y = p.y + (p.y1 - p.y) * k; g.globalCompositeOperation = 'lighter'; g.globalAlpha = Math.sin(q * Math.PI); blot(g, p.rgb, x, y, p.r * 3); },
  bubble(g, p, q, x, y) { g.globalAlpha = 0.85 * (1 - q); g.fillStyle = ink(p.rgb); const r = p.r * (0.6 + q * 0.7); g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); g.strokeStyle = ink(p.lit); g.lineWidth = r * 0.22; g.beginPath(); g.arc(x, y, r * 0.66, -2.6, -1.2); g.stroke(); },
  shard(g, p, q, x, y, t) { g.globalAlpha = 1 - q ** 3; g.translate(x, y); g.rotate(p.spin * t); g.fillStyle = ink(p.rgb); g.beginPath(); g.moveTo(-p.r, p.r * 0.5); g.lineTo(-p.r * 0.5, -p.r * 0.8); g.lineTo(p.r * 0.7, -p.r * 0.6); g.lineTo(p.r * 0.95, p.r * 0.6); g.fill(); g.globalAlpha *= 0.45; g.fillStyle = '#1a100c'; g.beginPath(); g.moveTo(-p.r, p.r * 0.5); g.lineTo(p.r * 0.1, p.r * 0.05); g.lineTo(p.r * 0.95, p.r * 0.6); g.fill(); g.rotate(-p.spin * t); g.translate(-x, -y); },
  ring(g, p, q, x, y) { g.globalCompositeOperation = 'lighter'; const k = out(q); g.globalAlpha = (1 - q) * 0.95; g.strokeStyle = ink(p.rgb); g.lineWidth = p.w * (1 - q) + 0.6; g.beginPath(); g.ellipse(x, y, p.r * k, p.r * k * 0.48, 0, 0, TAU); g.stroke(); g.globalAlpha *= 0.28; g.lineWidth = p.w * 3.5 * (1 - q); g.stroke(); },
  slash(g, p, q, x, y) { // a crescent that sweeps through and thins out
    const a = Math.min(1, q / 0.45), z = q < 0.45 ? 0 : (q - 0.45) / 0.55, from = -1.25 + z * 2.1, to = -1.25 + out(a) * 2.5; if (to - from < 0.05) return; g.translate(x, y); g.rotate(p.dir); g.globalCompositeOperation = 'lighter'; g.globalAlpha = 1 - z * 0.7;
    for (const [rgb, w, k] of [[p.edge, 0.3, 0.55], [p.rgb, 0.13, 1]]) { g.globalAlpha = (1 - z * 0.7) * k; g.fillStyle = ink(rgb); g.beginPath(); g.arc(-p.r * 0.45, 0, p.r, from, to); g.arc(-p.r * (0.45 + w * p.w), 0, p.r * (1 - w * 0.12), to - 0.04, from + 0.04, true); g.fill(); } g.rotate(-p.dir); g.translate(-x, -y); },
  rune(g, p, q, x, y, t) { // two counter-turning circles with struck marks between them, flat on the ground
    const k = out(Math.min(1, q * 3.2)), r = p.r * k; g.save(); g.translate(x, y); g.scale(1, 0.42); g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.28 * Math.sin(q * Math.PI); blot(g, p.rgb, 0, 0, r * 1.25); g.globalAlpha = Math.min(1, (1 - q) * 2.2) * 0.95; g.strokeStyle = ink(p.rgb); g.lineWidth = Math.max(1.6, p.r * 0.045);
    g.beginPath(); g.arc(0, 0, r, 0, TAU); g.moveTo(r * 0.68, 0); g.arc(0, 0, r * 0.68, 0, TAU); g.stroke(); g.strokeStyle = ink(p.lit); g.rotate(t * 1.8); g.beginPath(); for (let i = 0; i < 8; i++) { const a = (i * TAU) / 8, c = Math.cos(a), s = Math.sin(a), m = r * 0.84, d = r * 0.1; g.moveTo(c * (m - d), s * (m - d)); g.lineTo(c * (m + d), s * (m + d)); if (i % 2) { g.moveTo(c * m - s * d, s * m + c * d); g.lineTo(c * (m + d), s * (m + d)); } } g.stroke(); g.rotate(-t * 3.4); g.beginPath(); for (let i = 0; i <= 3; i++) { const a = (i * TAU) / 3; g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r * 0.68, Math.sin(a) * r * 0.68); } g.stroke(); g.restore(); },
  ripple(g, p, q, x, y) { // a shield taking the blow
    const k = 0.82 + out(q) * 0.3; g.globalCompositeOperation = 'lighter'; g.globalAlpha = (1 - q) * 0.3; blot(g, p.rgb, x, y, p.r * 1.25); g.strokeStyle = ink(p.rgb); for (let i = 0; i < 3; i++) { const z = q - i * 0.14; if (z < 0) continue; g.globalAlpha = (1 - q) * (1 - i * 0.25); g.lineWidth = 4 * (1 - q) + 0.8; g.beginPath(); g.ellipse(x, y, p.r * (k - i * 0.2), p.r * 1.18 * (k - i * 0.2), 0, 0, TAU); g.stroke(); }
    g.strokeStyle = ink(p.lit); g.lineWidth = 1.5; g.globalAlpha = (1 - q) * 0.85; g.beginPath(); for (const [a, b] of [[0, 0], [0.5, 0.3], [-0.5, 0.3], [0, 0.62], [0.5, -0.3], [-0.5, -0.3], [0, -0.62]]) for (let i = 0; i <= 6; i++) { const w = (i * TAU) / 6; g[i ? 'lineTo' : 'moveTo'](x + (a + Math.cos(w) * 0.28) * p.r, y + (b + Math.sin(w) * 0.28) * p.r); } g.stroke(); },
  muzzle(g, p, q, x, y) { g.translate(x, y); g.rotate(p.dir); g.globalCompositeOperation = 'lighter'; const L = p.r * (0.7 + q * 0.5), a = 1 - q; for (const [c, k] of [['255,120,30', 1], ['255,224,150', 0.62]]) { g.globalAlpha = a; g.fillStyle = ink(c); g.beginPath(); g.moveTo(-L * 0.1, -L * 0.16 * k); g.quadraticCurveTo(L * 0.5 * k, -L * 0.34 * k, L * k, 0); g.quadraticCurveTo(L * 0.5 * k, L * 0.34 * k, -L * 0.1, L * 0.16 * k); g.fill(); } g.rotate(-p.dir); g.translate(-x, -y); },
  bolt(g, p, q) { g.globalCompositeOperation = 'lighter'; const z = Math.floor(q * 4) + p.seed, d = Math.hypot(p.x1 - p.x, p.y1 - p.y) * 0.09; g.globalAlpha = (1 - q) * 0.45; g.strokeStyle = ink(p.rgb); g.lineWidth = 8; zig(g, z, p.x, p.y, p.x1, p.y1, 8, d); g.globalAlpha = 1 - q; g.strokeStyle = ink(p.lit); g.lineWidth = 2.4; zig(g, z, p.x, p.y, p.x1, p.y1, 8, d); },
  cracks(g, p, q, x, y) { g.globalAlpha = 0.65 * (1 - q); g.strokeStyle = '#1a100a'; g.lineWidth = Math.max(1.5, p.r * 0.035); g.beginPath(); for (let i = 0; i < p.n; i++) { const a = (i * TAU) / p.n + 0.4, k = out(Math.min(1, q * 5)) * p.r * (0.7 + ((i * 7) % 4) * 0.1); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * k * 0.5, y + Math.sin(a) * k * 0.24); g.lineTo(x + Math.cos(a + 0.22) * k, y + Math.sin(a + 0.22) * k * 0.48); } g.stroke(); },
};

/* ---------------------------------------------------------- shots in flight */
const SHAFT = new Set(['arrow', 'bolt', 'harpoon']), HEAVY = new Set(['ball', 'bomb', 'stone']), BEAM = new Set(['holy', 'prism']), BLAZE = new Set(['fire', 'ember']);
const shells = new Map();
/** A cannonball or a boulder, painted once and turned in flight. */
function shell(stone) {
  let c = shells.get(stone); if (c) return c; c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), G = g.createRadialGradient(22, 20, 3, 32, 32, 30); G.addColorStop(0, stone ? '#efe2c8' : '#9a96a2'); G.addColorStop(0.5, stone ? '#a08c6c' : '#3a3842'); G.addColorStop(1, stone ? '#4a3e30' : '#121117'); g.fillStyle = G; g.beginPath();
  if (stone) { for (let i = 0; i < 9; i++) { const a = (i / 9) * TAU, r = 24 + ((i * 7) % 5) * 1.5; g[i ? 'lineTo' : 'moveTo'](32 + Math.cos(a) * r, 32 + Math.sin(a) * r); } g.closePath(); } else g.arc(32, 32, 28, 0, TAU); g.fill();
  if (stone) { g.strokeStyle = 'rgba(40,28,18,.6)'; g.lineWidth = 2; g.beginPath(); g.moveTo(18, 22); g.lineTo(30, 32); g.lineTo(27, 46); g.moveTo(30, 32); g.lineTo(46, 29); g.stroke(); } shells.set(stone, c); return c;
}
/** How high a shot climbs, for a flight of length L. Long shots and heavy shots climb most. */
const climb = (kind, L, s) => (HEAVY.has(kind) ? Math.min(s * 1.7, s * 0.45 + L * 0.2) : SHAFT.has(kind) ? Math.min(s * 1.1, s * 0.12 + L * 0.15) : Math.min(s * 0.9, s * 0.2 + L * 0.1));
const fx = (p, q) => p.x0 + (p.x1 - p.x0) * q, fy = (p, q, arc) => p.y0 + (p.y1 - p.y0) * q - Math.sin(q * Math.PI) * arc;
/** One shot, `k` of the way from (x0, y0) to (x1, y1). Arrows, shells, and magic all fly in an arc with a glowing tail and a shadow on the ground. Storms and beams join the two at once. */
export function drawShot(g, p, k, s, now = 0) {
  const T = toneOf(p.kind), shaft = SHAFT.has(p.kind), smoky = HEAVY.has(p.kind), stone = p.kind === 'stone'; g.save(); g.lineCap = 'round'; g.globalCompositeOperation = 'lighter';
  if (p.kind === 'storm' || BEAM.has(p.kind)) {
    const x = fx(p, k), y = fy(p, k, 0), z = Math.floor(now / 45), fade = Math.min(1, (1 - k) * 4 + 0.25); g.globalAlpha = 0.4 * fade; g.strokeStyle = ink(T[1]);
    if (p.kind === 'storm') { g.lineWidth = s * 0.12; zig(g, z, p.x0, p.y0, x, y, 7, s * 0.13); g.globalAlpha = fade; g.strokeStyle = ink(T[0]); g.lineWidth = s * 0.035; zig(g, z, p.x0, p.y0, x, y, 7, s * 0.13); } else { g.lineWidth = s * (0.15 + Math.sin(now * 0.05) * 0.03); g.beginPath(); g.moveTo(p.x0, p.y0); g.lineTo(x, y); g.stroke(); g.globalAlpha = fade; g.strokeStyle = ink(T[0]); g.lineWidth = s * 0.045; g.stroke(); }
    g.globalAlpha = fade; blot(g, T[1], p.x0, p.y0, s * 0.2); blot(g, T[1], x, y, s * 0.26); blot(g, T[0], x, y, s * 0.12); g.restore(); return;
  }
  const arc = climb(p.kind, Math.hypot(p.x1 - p.x0, p.y1 - p.y0), s), x = fx(p, k), y = fy(p, k, arc), a = Math.atan2(fy(p, k + 0.03, arc) - fy(p, k - 0.03, arc), fx(p, k + 0.03) - fx(p, k - 0.03)), up = Math.sin(k * Math.PI), blaze = BLAZE.has(p.kind);
  g.globalCompositeOperation = 'source-over'; g.globalAlpha = 0.34 * (1 - up * 0.45); g.save(); g.translate(x, p.y0 + (p.y1 - p.y0) * k + s * 0.3); g.scale(1, 0.4); blot(g, '8,8,14', 0, 0, s * (0.13 + up * 0.06)); g.restore();
  if (smoky) for (let i = 10; i > 0; i--) { const q = k - i * 0.036; if (q < 0) continue; const m = 1 - i / 10; g.globalAlpha = 0.34 * m; blot(g, stone ? '196,178,146' : '150,142,136', fx(p, q), fy(p, q, arc) - s * 0.04 * (1 - m), s * (0.17 - 0.07 * m)); }
  g.globalCompositeOperation = 'lighter'; // a ribbon of light that thins toward its end: wide and soft, then narrow and bright
  for (let pass = 0; pass < 2; pass++) { g.strokeStyle = ink(smoky && !stone ? '255,150,60' : T[pass ? 0 : 1]); for (let i = 7; i > 0; i--) { const q0 = k - i * 0.034, q1 = q0 + 0.034; if (q1 <= 0) continue; const m = 1 - (i - 1) / 7, u = Math.max(0, q0); g.globalAlpha = (pass ? 0.8 : 0.36) * m * (stone ? 0.35 : 1); g.lineWidth = s * (shaft ? 0.05 : 0.13) * m * (pass ? 0.36 : 1); g.beginPath(); g.moveTo(fx(p, u), fy(p, u, arc)); g.lineTo(fx(p, q1), fy(p, q1, arc)); g.stroke(); } }
  if (!shaft && !smoky) for (let i = 6; i > 0; i--) { const q = k - i * 0.045; if (q < 0) continue; const m = 1 - i / 6; g.globalAlpha = 0.7 * m; const w = Math.sin(i * 2.1 + now * 0.025) * s * 0.055 * (1 - m * 0.5); blot(g, T[i & 1], fx(p, q) + w, fy(p, q, arc) + (blaze ? -Math.abs(w) : w), s * (0.05 + 0.08 * m)); }
  g.globalAlpha = 1; g.translate(x, y);
  if (shaft) { const L = s * (p.kind === 'arrow' ? 0.34 : 0.46); g.globalAlpha = 0.75; blot(g, T[1], 0, 0, s * 0.15); g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; g.rotate(a); g.strokeStyle = '#4a3018'; g.lineWidth = Math.max(2, s * (p.kind === 'arrow' ? 0.028 : 0.045)); g.beginPath(); g.moveTo(-L, 0); g.lineTo(0, 0); g.stroke(); g.fillStyle = p.kind === 'harpoon' ? '#dfe9f6' : '#fff0c8'; g.beginPath(); g.moveTo(s * 0.09, 0); g.lineTo(-s * 0.04, -s * 0.045); g.lineTo(-s * 0.04, s * 0.045); g.fill(); if (p.kind === 'arrow') { g.strokeStyle = '#efe6d2'; g.lineWidth = 1.5; g.beginPath(); for (let i = 0; i < 2; i++) { const d = i * 0.05; g.moveTo(-L + d * s, 0); g.lineTo(-L + (d - 0.05) * s, -s * 0.04); g.moveTo(-L + d * s, 0); g.lineTo(-L + (d - 0.05) * s, s * 0.04); } g.stroke(); } } else if (smoky) { const r = s * (stone ? 0.16 : 0.12) * (1 + up * 0.18); if (!stone) { g.globalAlpha = 0.6; blot(g, '255,140,50', 0, 0, r * 2.1); } g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; g.rotate(now * 0.012); g.drawImage(shell(stone), -r, -r, r * 2, r * 2); } else { const r = s * (blaze ? 0.17 : 0.14) * (1 + Math.sin(now * 0.04) * 0.08); blot(g, T[1], 0, 0, r * 2); blot(g, T[0], 0, 0, r * 1.1); g.fillStyle = '#fff'; g.globalAlpha = 0.9; g.beginPath(); g.arc(0, 0, r * 0.3, 0, TAU); g.fill(); if (!blaze) { g.rotate(now * 0.01); g.strokeStyle = ink(T[0]); g.lineWidth = s * 0.018; g.beginPath(); g.ellipse(0, 0, r * 1.15, r * 0.42, 0, 0, TAU); g.stroke(); } }
  g.restore();
}
