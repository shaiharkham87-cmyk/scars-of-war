// Battle effects: sparks, smoke, slashes, runes, shockwaves, muzzle flashes, and shots in flight.
// Everything is laid out from its start time, so effects can be booked ahead and never drift from the server's timeline. No rules live here.
import { puff } from './bases.js';

const TAU = Math.PI * 2, rnd = (a, b) => a + Math.random() * (b - a), out = (x) => 1 - (1 - x) ** 3, MAX = 460;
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
  constructor(calm) { this.calm = calm; this.list = []; this.kick = null; }
  add(kind, o) { if (this.list.length >= MAX) this.list.splice(0, 20); this.list.push({ kind, a: 1, life: 400, ...o }); }
  /** How many loose particles to throw: fewer for players who ask for less motion. */
  many(n) { return this.calm ? Math.ceil(n * 0.3) : n; }
  /** Rattle the whole field from `t0`. `amp` is in pixels. */
  shake(t0, amp, ms = 420) { if (this.calm) return; const k = this.kick; if (!k || t0 > k.t0 + k.ms * 0.6 || amp > k.amp) this.kick = { t0, amp, ms }; }
  offset(now) { const k = this.kick, q = k ? (now - k.t0) / k.ms : 1; if (!(q >= 0 && q < 1)) return [0, 0]; const a = k.amp * (1 - q) ** 2; return [Math.sin(now * 0.083) * a, Math.cos(now * 0.107) * a * 0.75]; }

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
  shards(x, y, s, t0, T, n) { for (let i = 0; i < this.many(n); i++) { const a = rnd(-Math.PI, 0), v = s * rnd(0.8, 2.4); this.add('shard', { x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: s * 5, t0, life: rnd(380, 680), r: s * rnd(0.05, 0.12), rgb: T[i % 2 ? 1 : 2], spin: rnd(-12, 12) }); } }
  bolt(x0, y0, x1, y1, t0, T) { this.add('bolt', { x: x0, y: y0, x1, y1, t0, life: 230, rgb: T[1], lit: T[0], seed: Math.random() * 99 }); }
  /** A boss gathering power: light drawn in from all around, runes underfoot, then the release. */
  gather(x, y, s, t0, tone, ms) { this.rune(x, y + s * 0.36, s * 0.95, t0, tone, ms * 1.35); for (let i = 0; i < this.many(20); i++) { const a = rnd(0, TAU), d = s * rnd(0.9, 1.5); this.add('drawn', { x: x + Math.cos(a) * d, y: y + Math.sin(a) * d * 0.8, x1: x, y1: y, t0: t0 + rnd(0, ms * 0.6), life: ms * 0.42, r: s * rnd(0.02, 0.045), rgb: tone[1] }); } this.ring(x, y + s * 0.36, s * 1.7, t0 + ms, tone[1], { life: 560, w: 8 }); this.ring(x, y + s * 0.36, s * 1.25, t0 + ms + 80, tone[0], { life: 520, w: 4 }); this.embers(x, y, s * 1.2, t0 + ms, tone, 14); }

  draw(g, now, under) {
    if (!under) this.list = this.list.filter((p) => now - p.t0 < p.life);
    g.save(); g.lineCap = 'round'; g.lineJoin = 'round';
    for (const p of this.list) { if (!!p.under !== under) continue; const q = (now - p.t0) / p.life; if (q < 0 || q >= 1) continue; const t = (now - p.t0) / 1000; g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; DRAW[p.kind](g, p, q, p.x + (p.vx || 0) * t, p.y + (p.vy || 0) * t + ((p.g || 0) * t * t) / 2, t); }
    g.restore();
  }
}
const blot = (g, rgb, x, y, r) => g.drawImage(puff(rgb), x - r, y - r, r * 2, r * 2);
const zig = (g, p, x0, y0, x1, y1, n, amp) => { g.beginPath(); g.moveTo(x0, y0); const dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy) || 1; for (let i = 1; i < n; i++) { const k = i / n, j = Math.sin(p * 12.9 + i * 78.2) * amp; g.lineTo(x0 + dx * k - (dy / L) * j, y0 + dy * k + (dx / L) * j); } g.lineTo(x1, y1); g.stroke(); };
const DRAW = {
  glow(g, p, q, x, y) { g.globalCompositeOperation = 'lighter'; g.globalAlpha = p.a * (1 - q) ** 1.4; blot(g, p.rgb, x, y, p.r * (1 - p.grow + p.grow * 2 * out(q))); },
  puff(g, p, q, x, y) { g.globalAlpha = p.a * Math.sin(Math.min(1, 0.25 + q * 0.75) * Math.PI); blot(g, p.rgb, x, y, p.r * (1 + p.grow * out(q))); },
  spark(g, p, q, x, y, t) { const vy = p.vy + p.g * t, L = 0.032; g.globalCompositeOperation = 'lighter'; g.globalAlpha = 1 - q * q; g.strokeStyle = `rgb(${p.rgb})`; g.lineWidth = p.r * 2 * (1 - q * 0.6); g.beginPath(); g.moveTo(x, y); g.lineTo(x - p.vx * L, y - vy * L); g.stroke(); },
  ember(g, p, q, x, y, t) { g.globalCompositeOperation = 'lighter'; g.globalAlpha = Math.sin(Math.min(1, q + 0.2) * Math.PI) * (0.75 + Math.sin(t * 22 + p.wave) * 0.25); blot(g, p.rgb, x + Math.sin(t * 5 + p.wave) * p.r * 4, y, p.r * 3.4 * (1 - q * 0.5)); },
  mote(g, p, q, x, y) { const r = p.r * (1 - q * 0.4); g.globalCompositeOperation = 'lighter'; g.globalAlpha = Math.sin(q * Math.PI); blot(g, p.rgb, x, y, r * 2.6); g.strokeStyle = `rgb(${p.lit})`; g.lineWidth = r * 0.6; g.beginPath(); g.moveTo(x - r, y); g.lineTo(x + r, y); g.moveTo(x, y - r); g.lineTo(x, y + r); g.stroke(); },
  drawn(g, p, q) { const k = q * q, x = p.x + (p.x1 - p.x) * k, y = p.y + (p.y1 - p.y) * k; g.globalCompositeOperation = 'lighter'; g.globalAlpha = Math.sin(q * Math.PI); blot(g, p.rgb, x, y, p.r * 3); },
  bubble(g, p, q, x, y) { g.globalAlpha = 0.85 * (1 - q); g.fillStyle = `rgb(${p.rgb})`; const r = p.r * (0.6 + q * 0.7); g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); g.strokeStyle = `rgb(${p.lit})`; g.lineWidth = r * 0.22; g.beginPath(); g.arc(x, y, r * 0.66, -2.6, -1.2); g.stroke(); },
  shard(g, p, q, x, y, t) { g.globalAlpha = 1 - q ** 3; g.translate(x, y); g.rotate(p.spin * t); g.fillStyle = `rgb(${p.rgb})`; g.beginPath(); g.moveTo(-p.r, p.r * 0.5); g.lineTo(0, -p.r); g.lineTo(p.r * 0.9, p.r * 0.7); g.fill(); g.rotate(-p.spin * t); g.translate(-x, -y); },
  ring(g, p, q, x, y) { g.globalCompositeOperation = 'lighter'; const k = out(q); g.globalAlpha = (1 - q) * 0.95; g.strokeStyle = `rgb(${p.rgb})`; g.lineWidth = p.w * (1 - q) + 0.6; g.beginPath(); g.ellipse(x, y, p.r * k, p.r * k * 0.48, 0, 0, TAU); g.stroke(); g.globalAlpha *= 0.28; g.lineWidth = p.w * 3.5 * (1 - q); g.stroke(); },
  slash(g, p, q, x, y) { // a crescent that sweeps through and thins out
    const a = Math.min(1, q / 0.45), z = q < 0.45 ? 0 : (q - 0.45) / 0.55, from = -1.25 + z * 2.1, to = -1.25 + out(a) * 2.5; if (to - from < 0.05) return; g.translate(x, y); g.rotate(p.dir); g.globalCompositeOperation = 'lighter'; g.globalAlpha = 1 - z * 0.7;
    for (const [rgb, w, k] of [[p.edge, 0.3, 0.55], [p.rgb, 0.13, 1]]) { g.globalAlpha = (1 - z * 0.7) * k; g.fillStyle = `rgb(${rgb})`; g.beginPath(); g.arc(-p.r * 0.45, 0, p.r, from, to); g.arc(-p.r * (0.45 + w * p.w), 0, p.r * (1 - w * 0.12), to - 0.04, from + 0.04, true); g.fill(); } g.rotate(-p.dir); g.translate(-x, -y); },
  rune(g, p, q, x, y, t) { // two counter-turning circles with struck marks between them, flat on the ground
    const k = out(Math.min(1, q * 3.2)), r = p.r * k; g.save(); g.translate(x, y); g.scale(1, 0.42); g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.28 * Math.sin(q * Math.PI); blot(g, p.rgb, 0, 0, r * 1.25); g.globalAlpha = Math.min(1, (1 - q) * 2.2) * 0.95; g.strokeStyle = `rgb(${p.rgb})`; g.lineWidth = Math.max(1.6, p.r * 0.045);
    g.beginPath(); g.arc(0, 0, r, 0, TAU); g.moveTo(r * 0.68, 0); g.arc(0, 0, r * 0.68, 0, TAU); g.stroke(); g.strokeStyle = `rgb(${p.lit})`; g.rotate(t * 1.8); g.beginPath(); for (let i = 0; i < 8; i++) { const a = (i * TAU) / 8, c = Math.cos(a), s = Math.sin(a), m = r * 0.84, d = r * 0.1; g.moveTo(c * (m - d), s * (m - d)); g.lineTo(c * (m + d), s * (m + d)); if (i % 2) { g.moveTo(c * m - s * d, s * m + c * d); g.lineTo(c * (m + d), s * (m + d)); } } g.stroke(); g.rotate(-t * 3.4); g.beginPath(); for (let i = 0; i <= 3; i++) { const a = (i * TAU) / 3; g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r * 0.68, Math.sin(a) * r * 0.68); } g.stroke(); g.restore(); },
  ripple(g, p, q, x, y) { // a shield taking the blow
    const k = 0.82 + out(q) * 0.3; g.globalCompositeOperation = 'lighter'; g.globalAlpha = (1 - q) * 0.3; blot(g, p.rgb, x, y, p.r * 1.25); g.strokeStyle = `rgb(${p.rgb})`; for (let i = 0; i < 3; i++) { const z = q - i * 0.14; if (z < 0) continue; g.globalAlpha = (1 - q) * (1 - i * 0.25); g.lineWidth = 4 * (1 - q) + 0.8; g.beginPath(); g.ellipse(x, y, p.r * (k - i * 0.2), p.r * 1.18 * (k - i * 0.2), 0, 0, TAU); g.stroke(); }
    g.strokeStyle = `rgb(${p.lit})`; g.lineWidth = 1.5; g.globalAlpha = (1 - q) * 0.85; g.beginPath(); for (const [a, b] of [[0, 0], [0.5, 0.3], [-0.5, 0.3], [0, 0.62], [0.5, -0.3], [-0.5, -0.3], [0, -0.62]]) for (let i = 0; i <= 6; i++) { const w = (i * TAU) / 6; g[i ? 'lineTo' : 'moveTo'](x + (a + Math.cos(w) * 0.28) * p.r, y + (b + Math.sin(w) * 0.28) * p.r); } g.stroke(); },
  muzzle(g, p, q, x, y) { g.translate(x, y); g.rotate(p.dir); g.globalCompositeOperation = 'lighter'; const L = p.r * (0.7 + q * 0.5), a = 1 - q; for (const [c, k] of [['255,120,30', 1], ['255,224,150', 0.62]]) { g.globalAlpha = a; g.fillStyle = `rgb(${c})`; g.beginPath(); g.moveTo(-L * 0.1, -L * 0.16 * k); g.quadraticCurveTo(L * 0.5 * k, -L * 0.34 * k, L * k, 0); g.quadraticCurveTo(L * 0.5 * k, L * 0.34 * k, -L * 0.1, L * 0.16 * k); g.fill(); } g.rotate(-p.dir); g.translate(-x, -y); },
  bolt(g, p, q) { g.globalCompositeOperation = 'lighter'; const z = Math.floor(q * 4) + p.seed, d = Math.hypot(p.x1 - p.x, p.y1 - p.y) * 0.09; g.globalAlpha = (1 - q) * 0.45; g.strokeStyle = `rgb(${p.rgb})`; g.lineWidth = 8; zig(g, z, p.x, p.y, p.x1, p.y1, 8, d); g.globalAlpha = 1 - q; g.strokeStyle = `rgb(${p.lit})`; g.lineWidth = 2.4; zig(g, z, p.x, p.y, p.x1, p.y1, 8, d); },
  cracks(g, p, q, x, y) { g.globalAlpha = 0.65 * (1 - q); g.strokeStyle = '#1a100a'; g.lineWidth = Math.max(1.5, p.r * 0.035); g.beginPath(); for (let i = 0; i < p.n; i++) { const a = (i * TAU) / p.n + 0.4, k = out(Math.min(1, q * 5)) * p.r * (0.7 + ((i * 7) % 4) * 0.1); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * k * 0.5, y + Math.sin(a) * k * 0.24); g.lineTo(x + Math.cos(a + 0.22) * k, y + Math.sin(a + 0.22) * k * 0.48); } g.stroke(); },
};

/* ---------------------------------------------------------- shots in flight */
const SHAFT = new Set(['arrow', 'bolt', 'harpoon']), HEAVY = new Set(['ball', 'bomb', 'stone']), BEAM = new Set(['holy', 'prism', 'hex']);
/** One shot, `k` of the way from (x0, y0) to (x1, y1). Shafts and shells fly in an arc, magic flies straight, storms and beams join the two at once. */
export function drawShot(g, p, k, s, now = 0) {
  const T = toneOf(p.kind), arc = HEAVY.has(p.kind) ? s * (p.gun ? 1.05 : 0.8) : SHAFT.has(p.kind) ? s * 0.35 : 0, at = (q) => [p.x0 + (p.x1 - p.x0) * q, p.y0 + (p.y1 - p.y0) * q - Math.sin(q * Math.PI) * arc], [x, y] = at(k), b = at(Math.max(0, k - 0.04)), f = at(k + 0.04), a = Math.atan2(f[1] - b[1], f[0] - b[0]);
  g.save(); g.lineCap = 'round'; g.globalCompositeOperation = 'lighter';
  if (p.kind === 'storm' || BEAM.has(p.kind)) {
    const z = Math.floor(now / 45), fade = Math.min(1, (1 - k) * 4 + 0.25); g.globalAlpha = 0.4 * fade; g.strokeStyle = `rgb(${T[1]})`;
    if (p.kind === 'storm') { g.lineWidth = s * 0.12; zig(g, z, p.x0, p.y0, x, y, 7, s * 0.13); g.globalAlpha = fade; g.strokeStyle = `rgb(${T[0]})`; g.lineWidth = s * 0.035; zig(g, z, p.x0, p.y0, x, y, 7, s * 0.13); } else { g.lineWidth = s * (0.15 + Math.sin(now * 0.05) * 0.03); g.beginPath(); g.moveTo(p.x0, p.y0); g.lineTo(x, y); g.stroke(); g.globalAlpha = fade; g.strokeStyle = `rgb(${T[0]})`; g.lineWidth = s * 0.045; g.stroke(); }
    g.globalAlpha = fade; blot(g, T[1], p.x0, p.y0, s * 0.2); blot(g, T[1], x, y, s * 0.26); blot(g, T[0], x, y, s * 0.12); g.restore(); return;
  }
  const smoky = HEAVY.has(p.kind), n = 12; if (smoky) g.globalCompositeOperation = 'source-over';
  for (let i = n; i > 0; i--) { const q = k - i * 0.032; if (q < 0) continue; const [u, v] = at(q), m = 1 - i / n; if (smoky) { g.globalAlpha = 0.34 * m; blot(g, p.kind === 'stone' ? '196,178,146' : '150,142,136', u, v - s * 0.03 * (1 - m), s * (0.15 - 0.06 * m)); } else { g.globalAlpha = (SHAFT.has(p.kind) ? 0.4 : 0.6) * m; blot(g, T[1], u, v + Math.sin(i * 2.1 + now * 0.02) * s * (SHAFT.has(p.kind) ? 0 : 0.025), s * (SHAFT.has(p.kind) ? 0.065 : 0.07 + 0.09 * m)); } }
  g.globalAlpha = 1; g.translate(x, y);
  if (SHAFT.has(p.kind)) { const L = s * (p.kind === 'arrow' ? 0.34 : 0.46); g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.75; blot(g, T[1], 0, 0, s * 0.15); g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; g.rotate(a); g.strokeStyle = '#4a3018'; g.lineWidth = Math.max(2, s * (p.kind === 'arrow' ? 0.028 : 0.045)); g.beginPath(); g.moveTo(-L, 0); g.lineTo(0, 0); g.stroke(); g.fillStyle = p.kind === 'harpoon' ? '#dfe9f6' : '#fff0c8'; g.beginPath(); g.moveTo(s * 0.09, 0); g.lineTo(-s * 0.04, -s * 0.045); g.lineTo(-s * 0.04, s * 0.045); g.fill(); if (p.kind === 'arrow') { g.strokeStyle = '#efe6d2'; g.lineWidth = 1.5; g.beginPath(); for (const d of [0, 0.05]) { g.moveTo(-L + d * s, 0); g.lineTo(-L + (d - 0.05) * s, -s * 0.04); g.moveTo(-L + d * s, 0); g.lineTo(-L + (d - 0.05) * s, s * 0.04); } g.stroke(); } } else if (smoky) { const r = s * (p.kind === 'stone' ? 0.13 : 0.105), G = g.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.1, 0, 0, r); G.addColorStop(0, p.kind === 'stone' ? '#e2d5bd' : '#8b8790'); G.addColorStop(1, p.kind === 'stone' ? '#5c4f3e' : '#17161b'); g.fillStyle = G; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fill(); if (p.kind !== 'stone') { g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.55; blot(g, '255,140,50', 0, 0, r * 1.9); } } else { blot(g, T[1], 0, 0, s * 0.27); blot(g, T[0], 0, 0, s * 0.15); g.fillStyle = '#fff'; g.globalAlpha = 0.9; g.beginPath(); g.arc(0, 0, s * 0.042, 0, TAU); g.fill(); }
  g.restore();
}
