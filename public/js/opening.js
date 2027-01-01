// The opening: steel letters fall out of the dark, a dog tag drops on its chain, two claw marks rip the metal, and the game appears.
// Everything is painted on one canvas from a single clock, so it can be stepped frame by frame for recordings.
import { $, $$, calm } from './dom.js';
import { cue, hush, prime, samplesReady, silent, unlock } from './audio.js';

const SEEN = 'oathmarch.openingSeen', Q = new URLSearchParams(location.search), TAU = Math.PI * 2;
const WORDS = ['SCARS', 'OF', 'WAR'];
// Moments, in seconds after the start.
const HITS = [0.62, 0.86, 1.1, 1.34, 1.6, 2.0, 2.24, 2.62, 2.87, 3.16], HEAVY = new Set([0, 4, 9]), FALL = 0.36;
const TAG = 3.98, TAG_FALL = 0.42, GLINT = 4.4, CUTS = [5.02, 5.4], CUT_TIME = 0.13, LEAVE = 6.5, END = 7.6;

const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x)), mix = (a, b, k) => a + (b - a) * k, smooth = (k) => k * k * (3 - 2 * k);
let seed = 20270101; const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; }, span = (a, b) => a + rnd() * (b - a);
const sheet = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; };

/* ------------------------------------------------------------------ metal */
/** Distance from every solid pixel to the nearest edge, in pixels (two-pass chamfer). */
function depthOf(a, w, h) {
  const d = new Float32Array(w * h), D1 = 1, D2 = Math.SQRT2;
  for (let i = 0; i < d.length; i++) d[i] = a[i] > 0.5 ? 1e6 : 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (!d[i]) continue; if (!x || !y || x === w - 1 || y === h - 1) { d[i] = 1; continue; } d[i] = Math.min(d[i], d[i - 1] + D1, d[i - w] + D1, d[i - w - 1] + D2, d[i - w + 1] + D2); }
  for (let y = h - 2; y > 0; y--) for (let x = w - 2; x > 0; x--) { const i = y * w + x; if (d[i]) d[i] = Math.min(d[i], d[i + 1] + D1, d[i + w] + D1, d[i + w + 1] + D2, d[i + w - 1] + D2); }
  return d;
}
const blur = (a, w, h) => { const o = new Float32Array(a.length); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x, l = x ? i - 1 : i, r = x < w - 1 ? i + 1 : i, u = y ? i - w : i, v = y < h - 1 ? i + w : i; o[i] = (a[i] * 4 + (a[l] + a[r] + a[u] + a[v]) * 2 + a[y && x ? u - 1 : i] + a[y && x < w - 1 ? u + 1 : i] + a[y < h - 1 && x ? v - 1 : i] + a[y < h - 1 && x < w - 1 ? v + 1 : i]) / 16; } return o; };
/** Soft clouds between -1 and 1. */
function clouds(w, h, cell) { const nx = Math.ceil(w / cell) + 2, g = Float32Array.from({ length: nx * (Math.ceil(h / cell) + 2) }, () => rnd() * 2 - 1); return (x, y) => { const u = x / cell, v = y / cell, i = u | 0, j = v | 0, a = smooth(u - i), b = smooth(v - j), k = j * nx + i; return mix(mix(g[k], g[k + 1], a), mix(g[k + nx], g[k + nx + 1], a), b); }; }
const RAMP = [[0, 9, 11, 15], [0.22, 40, 45, 53], [0.45, 104, 112, 122], [0.66, 168, 175, 183], [0.84, 222, 227, 232], [1, 255, 255, 255]];
function steel(v) { v = clamp(v); let i = 1; while (i < RAMP.length - 1 && v > RAMP[i][0]) i++; const a = RAMP[i - 1], b = RAMP[i], k = (v - a[0]) / (b[0] - a[0]); return [mix(a[1], b[1], k), mix(a[2], b[2], k), mix(a[3], b[3], k)]; }
/**
 * Turn a flat shape into brushed, bevelled metal. `cut` is an optional second shape that is engraved into it.
 * Height comes from the distance to the edge, then a key light, a warm rim light, and a dark horizon do the rest.
 */
function forge(shape, { bevel, cut = null, grain = 1, wear = 1, rim = 0 }) {
  const w = shape.width, h = shape.height, read = (c) => { const p = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data, o = new Float32Array(w * h); for (let i = 0; i < o.length; i++) o[i] = p[i * 4 + 3] / 255; return o; };
  const A = read(shape), C = cut && read(cut), d = depthOf(A, w, h), dent = clouds(w, h, bevel * 2.6), stain = clouds(w, h, bevel * 5), fine = clouds(w, h, 3); let H = new Float32Array(w * h);
  for (let i = 0; i < H.length; i++) { const k = clamp(d[i] / bevel); H[i] = A[i] ? bevel * 0.95 * Math.sin(k * Math.PI / 2) + dent(i % w, (i / w) | 0) * bevel * 0.07 : 0; if (rim && d[i] > rim) H[i] -= bevel * 0.55 * smooth(clamp((d[i] - rim) / (bevel * 0.5))); }
  H = blur(H, w, h); if (C) { const c = blur(C, w, h); for (let i = 0; i < H.length; i++) H[i] -= c[i] * bevel * 0.85; }
  // Brush strokes: noise dragged sideways, a coarse set and a fine one.
  const S = new Float32Array(w * h); for (let y = 0; y < h; y++) { let a = rnd() - 0.5, b = rnd() - 0.5; const row = (rnd() - 0.5) * 0.5; for (let x = 0; x < w; x++) { a = a * 0.988 + (rnd() - 0.5) * 0.13; b = b * 0.9 + (rnd() - 0.5) * 0.3; S[y * w + x] = (a * 0.75 + b * 0.35 + row) * grain; } }
  const out = sheet(w, h), g = out.getContext('2d'), I = g.createImageData(w, h), P = I.data;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; if (!A[i]) continue; const gx = (x ? H[i - 1] : 0) - (x < w - 1 ? H[i + 1] : 0), gy = (y ? H[i - w] : 0) - (y < h - 1 ? H[i + w] : 0), n = 1 / Math.hypot(gx, gy, 1.5), nx = gx * n, ny = gy * n, nz = 1.5 * n;
    const key = Math.max(0, nx * -0.46 + ny * -0.72 + nz * 0.52), v = y / h + S[i] * 0.07 + dent(x, y) * 0.07, sky = v < 0.5 ? mix(0.66, 0.36, v * 2) : mix(0.56, 0.24, (v - 0.5) * 2); // bright sky, dark horizon, ground bounce
    const spec = Math.pow(Math.max(0, nx * -0.3 + ny * -0.55 + nz * 0.78), 26), edge = d[i] < 2.2 ? 0.16 : 0, dirt = wear * Math.max(0, stain(x, y) - 0.16) * 0.2 + wear * Math.max(0, fine(x, y) - 0.72) * 0.4;
    let L = key * 0.62 + sky * nz * 0.55 + spec * 0.42 + S[i] * 0.2 * nz + edge - dirt - 0.05, warm = Math.max(0, nx * 0.62 + ny * 0.58 - 0.1) * 0.5; if (C) { L *= 1 - C[i] * 0.74; warm *= 1 - C[i] * 0.6; }
    const c = steel(L), o = i * 4; P[o] = c[0] + warm * 215 + dirt * 22; P[o + 1] = c[1] + warm * 104 + dirt * 4; P[o + 2] = c[2] + warm * 34 - dirt * 10; P[o + 3] = A[i] * 255;
  }
  g.putImageData(I, 0, 0); return out;
}
function glyph(ch, px) {
  const m = sheet(1, 1).getContext('2d'); m.font = `700 ${px}px Grenze, Georgia, serif`; const t = m.measureText(ch), fat = px * 0.045, pad = Math.ceil(fat + 4), w = t.actualBoundingBoxLeft + t.actualBoundingBoxRight, c = sheet(w + pad * 2, px * 0.72 + pad * 2), g = c.getContext('2d');
  g.font = m.font; g.lineJoin = 'miter'; g.miterLimit = 3; g.lineWidth = fat; g.fillStyle = g.strokeStyle = '#fff'; const x = pad + t.actualBoundingBoxLeft, y = c.height - pad; g.fillText(ch, x, y); g.strokeText(ch, x, y);
  return { pic: forge(c, { bevel: Math.max(3, px * 0.032) }), pad, w };
}
function dogTag(w) {
  const h = Math.round(w * 0.56), shape = sheet(w, h), cut = sheet(w, h), g = shape.getContext('2d'), c = cut.getContext('2d'), r = h * 0.42, hole = { x: w / 2, y: h * 0.13, r: w * 0.023 };
  g.fillStyle = '#fff'; g.beginPath(); g.roundRect(1, 1, w - 2, h - 2, r); g.fill(); g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.arc(hole.x, hole.y, hole.r, 0, TAU); g.fill();
  c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'alphabetic'; c.font = `700 ${w * 0.112}px Grenze, Georgia, serif`; c.fillText('Made by', w / 2, h * 0.44); let px = w * 0.172; c.font = `700 ${px}px Grenze, Georgia, serif`; const tw = c.measureText('Shai Harkham').width; if (tw > w * 0.8) { px *= (w * 0.8) / tw; c.font = `700 ${px}px Grenze, Georgia, serif`; } c.fillText('Shai Harkham', w / 2, h * 0.73);
  return { pic: forge(shape, { bevel: Math.max(3, w * 0.018), cut, rim: w * 0.032, wear: 0.7, grain: 0.9 }), w, h, hole };
}
const puff = (r, rgb, a = 1) => { const c = sheet(r * 2, r * 2), g = c.getContext('2d'), G = g.createRadialGradient(r, r, 0, r, r, r); G.addColorStop(0, `rgba(${rgb},${a})`); G.addColorStop(0.45, `rgba(${rgb},${a * 0.38})`); G.addColorStop(1, `rgba(${rgb},0)`); g.fillStyle = G; g.fillRect(0, 0, r * 2, r * 2); return c; };
function bead(r) { const c = sheet(r * 2 + 2, r * 2 + 2), g = c.getContext('2d'), m = r + 1, G = g.createRadialGradient(m - r * 0.35, m - r * 0.4, r * 0.05, m, m, r); G.addColorStop(0, '#fff'); G.addColorStop(0.3, '#b9c0c8'); G.addColorStop(0.72, '#4b525b'); G.addColorStop(1, '#14171b'); g.fillStyle = G; g.beginPath(); g.arc(m, m, r, 0, TAU); g.fill(); return c; }
/** A dark, scarred wall that only shows when something lights it. */
function wall() { const w = 480, h = 300, a = clouds(w, h, 70), b = clouds(w, h, 22), e = clouds(w, h, 6), c = sheet(w, h), g = c.getContext('2d'), I = g.createImageData(w, h); for (let i = 0; i < w * h; i++) { const x = i % w, y = (i / w) | 0, v = 0.5 + a(x, y) * 0.34 + b(x, y) * 0.2 + e(x, y) * 0.07, o = i * 4; I.data[o] = 74 * v; I.data[o + 1] = 78 * v; I.data[o + 2] = 92 * v; I.data[o + 3] = 255; } g.putImageData(I, 0, 0); return c; }

/* ------------------------------------------------------------------ scene */
class Scene {
  constructor(cv) { Object.assign(this, { cv, g: cv.getContext('2d'), t: 0, sparks: [], dust: [], embers: [], trauma: 0, light: 0, fired: new Set(), cues: [] }); this.fit(); }
  /** Lay everything out for this window and forge the metal. */
  fit() {
    const d = Math.min(2, devicePixelRatio || 1), W = (this.W = this.cv.width = Math.round(innerWidth * d)), H = (this.H = this.cv.height = Math.round(innerHeight * d)), tall = W < H * 1.05, lines = tall ? [[0], [1, 2]] : [[0, 1, 2]]; this.d = d; seed = 20270101;
    let px = H * (tall ? 0.24 : 0.36); const gap = 0.035, space = 0.24, m = sheet(1, 1).getContext('2d'), wide = (line) => line.reduce((n, w, i) => n + (i ? px * space : 0) + [...WORDS[w]].reduce((a, c) => { const t = m.measureText(c); return a + t.actualBoundingBoxLeft + t.actualBoundingBoxRight + px * (gap + 0.045); }, 0), 0);
    m.font = `700 ${px}px Grenze, Georgia, serif`; const most = Math.max(...lines.map(wide)); px = Math.min(px, (px * W * (tall ? 0.9 : 0.86)) / most); m.font = `700 ${px}px Grenze, Georgia, serif`; this.px = px;
    const cap = px * 0.72, row = cap * 1.22, tagW = Math.round(Math.min(W * 0.66, tall ? 1e9 : px * 1.62)), top = (H - (row * lines.length + tagW * 0.56 + cap * 0.3)) / 2, art = new Map(); this.letters = []; this.cap = cap;
    lines.forEach((line, n) => { let x = (W - wide(line)) / 2; const base = top + row * n + cap; line.forEach((w, i) => { if (i) x += px * space; for (const ch of WORDS[w]) { if (!art.has(ch)) art.set(ch, glyph(ch, px)); const a = art.get(ch); this.letters.push({ a, x: x + px * 0.0225 + a.w / 2, base, tilt: span(-0.22, 0.22) }); x += a.w + px * (gap + 0.045); } }); });
    const last = top + row * (lines.length - 1) + cap; this.tag = { ...dogTag(tagW), x: W / 2, y: last + cap * (tall ? 0.34 : 0.3), from: -H * 0.05, spread: tagW * 0.34 }; this.bead = bead(Math.max(2, tagW * 0.0115));
    this.soft = puff(64, '255,255,255'); this.smoke = puff(96, '120,112,106', 0.5); this.glow = puff(64, '255,150,60'); this.red = puff(64, '255,30,36'); this.wall ||= wall(); this.plate = null; this.cut = [this.claw(0), this.claw(1)];
  }
  /** One ragged claw mark across the letters. Returns points with a width that swells and tapers. */
  claw(n) {
    const L = this.letters, x0 = Math.min(...L.map((l) => l.x)), x1 = Math.max(...L.map((l) => l.x)), y0 = Math.min(...L.map((l) => l.base)) - this.cap, y1 = Math.max(...L.map((l) => l.base)), w = x1 - x0, h = y1 - y0, tall = h > this.cap * 1.5, shift = (n ? 0.2 : -0.11) * w;
    const a = [x0 + w * (tall ? 0.86 : 0.62) + shift, y0 - h * (tall ? 0.16 : 0.3)], b = [x0 + w * (tall ? 0.2 : 0.37) + shift, y1 + h * (tall ? 0.14 : 0.3)], P = [], N = 64, len = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = -(b[1] - a[1]) / len, ny = (b[0] - a[0]) / len;
    for (let i = 0; i <= N; i++) { const k = i / N, bow = Math.sin(k * Math.PI) * len * 0.035, W = this.px * (n ? 0.05 : 0.06) * Math.pow(Math.sin(Math.PI * clamp(k * 0.97 + 0.015)), 0.62); P.push({ x: mix(a[0], b[0], k) + nx * bow, y: mix(a[1], b[1], k) + ny * bow, l: W * span(0.62, 1.1), r: W * span(0.62, 1.1), nx, ny }); } return P;
  }
  trace(g, P, grow = 1, dx = 0, dy = 0) { g.beginPath(); P.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](p.x + p.nx * p.l * grow + dx, p.y + p.ny * p.l * grow + dy)); for (let i = P.length - 1; i >= 0; i--) { const p = P[i]; g.lineTo(p.x - p.nx * p.r * grow + dx, p.y - p.ny * p.r * grow + dy); } g.closePath(); }
  /** All letters on one sheet, with the claw marks torn into them as far as they have got. */
  title(done) {
    const key = done.map((k) => k.toFixed(3)).join(); if (this.plate?.key === key) return this.plate; const c = this.plate?.c || sheet(this.W, this.H), g = c.getContext('2d'); g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, c.width, c.height); for (const l of this.letters) g.drawImage(l.a.pic, l.x - l.a.pic.width / 2, l.base - l.a.pic.height + l.a.pad);
    g.globalCompositeOperation = 'source-atop'; this.cut.forEach((P, n) => { if (!done[n]) return; const part = P.slice(0, Math.max(2, Math.ceil(P.length * done[n]))), s = this.px * 0.007; g.fillStyle = 'rgba(0,0,0,.55)'; this.trace(g, part, 1.5, s, s * 1.4); g.fill(); g.fillStyle = '#ffd9cf'; this.trace(g, part, 1.16, -s * 0.9, -s * 0.9); g.fill(); g.fillStyle = '#2a0005'; this.trace(g, part, 1.05); g.fill(); const a = P[0], b = P.at(-1), G = g.createLinearGradient(a.x, a.y, b.x, b.y); G.addColorStop(0, '#ff2a2a'); G.addColorStop(0.5, '#d80d1c'); G.addColorStop(1, '#ff3a2a'); g.fillStyle = G; this.trace(g, part, 0.8, s * 0.5, s * 0.6); g.fill(); g.fillStyle = 'rgba(255,150,120,.75)'; this.trace(g, part, 0.2, s * 1.1, s * 1.2); g.fill(); });
    return (this.plate = { key, c });
  }

  /* ------------------------------------------------------------- events */
  once(k, at, f) { if (this.t >= at && !this.fired.has(k)) { this.fired.add(k); f(); } }
  say(name, vol, rate) { this.cues.push([this.t, name, vol, rate || 1]); cue(name, vol, rate); }
  burst(x, y, n, power, up = 0.75) { const s = this.px; for (let i = 0; i < n; i++) { const a = -Math.PI / 2 + span(-1, 1) * 1.45, v = s * span(0.8, 4.4) * power; this.sparks.push({ x: x + span(-0.2, 0.2) * s, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v * up, life: span(0.35, 1.05), age: 0, w: span(0.009, 0.021) * s, floor: y + s * 0.01 }); } }
  kick(x, y, n) { const s = this.px; for (let i = 0; i < n; i++) { const side = i % 2 ? 1 : -1; this.dust.push({ x: x + side * span(0, 0.25) * s, y: y + span(-0.03, 0.03) * s, vx: side * span(0.25, 1.3) * s, vy: -span(0.02, 0.3) * s, r: span(0.1, 0.24) * s, life: span(0.7, 1.5), age: 0 }); } }
  step(dt) {
    this.t += dt; const t = this.t, s = this.px;
    this.letters.forEach((l, i) => this.once(`l${i}`, HITS[i], () => { const big = HEAVY.has(i); this.say(big ? 'impact_heavy' : 'impact', big ? 1 : 0.72, [0.96, 1.04, 0.92, 1.08, 0.98, 1.03, 0.91, 1.01, 1.06, 0.94][i]); this.burst(l.x, l.base, big ? 90 : 48, big ? 1.3 : 1); this.kick(l.x, l.base, big ? 16 : 9); this.trauma = Math.min(1, this.trauma + (big ? 0.85 : 0.5)); this.light = Math.max(this.light, big ? 1 : 0.65); }));
    this.once('tagsound', TAG - 0.22, () => this.say('tag_drop', 1)); this.once('tag', TAG, () => { this.trauma = Math.min(1, this.trauma + 0.22); this.light = Math.max(this.light, 0.35); this.burst(this.tag.x, this.tag.y, 12, 0.5); });
    CUTS.forEach((at, n) => { this.once(`cs${n}`, at - 0.1, () => this.say('slash', n ? 1 : 0.95, n ? 0.92 : 1.05)); this.once(`c${n}`, at, () => { this.trauma = Math.min(1, this.trauma + 0.6); this.light = Math.max(this.light, 0.55); }); if (t >= at && t < at + CUT_TIME) { const p = this.cut[n][Math.min(64, Math.floor(((t - at) / CUT_TIME) * 64))]; this.burst(p.x, p.y, Math.round(dt * 420), 0.75, 1); } });
    this.once('leave', LEAVE - 0.3, () => this.say('whoosh', 0.8)); this.once('music', LEAVE - 0.15, () => { this.cues.push([t, 'menu_theme', 1, 1]); this.onMusic?.(); });
    for (const p of this.sparks) { p.age += dt; p.vy += s * 7.2 * dt; p.x += p.vx * dt; p.y += p.vy * dt; if (p.y > p.floor && p.vy > 0) { p.y = p.floor; p.vy *= -0.36; p.vx *= 0.6; } } this.sparks = this.sparks.filter((p) => p.age < p.life);
    for (const p of this.dust) { p.age += dt; const k = Math.exp(-2.6 * dt); p.vx *= k; p.vy *= k; p.x += p.vx * dt; p.y += p.vy * dt; p.r += s * 0.16 * dt; } this.dust = this.dust.filter((p) => p.age < p.life);
    if (t > 0.6 && this.embers.length < 46 && rnd() < dt * 26) this.embers.push({ x: rnd() * this.W, y: this.H * span(0.7, 1.05), vx: span(-0.1, 0.1) * s, vy: -span(0.18, 0.55) * s, r: span(0.008, 0.02) * s, life: span(1.6, 3.4), age: 0, f: rnd() * 9 });
    for (const p of this.embers) { p.age += dt; p.x += (p.vx + Math.sin(p.age * 2 + p.f) * s * 0.08) * dt; p.y += p.vy * dt; } this.embers = this.embers.filter((p) => p.age < p.life);
    this.trauma = Math.max(0, this.trauma - dt * 2.3); this.light = Math.max(0, this.light - dt * 2);
  }

  /* -------------------------------------------------------------- picture */
  draw() {
    const { g, W, H, t, px } = this, out = smooth(clamp((t - LEAVE) / (END - LEAVE))), q = calm.matches ? 0 : this.trauma ** 2, hot = clamp(t / 3.2); g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; g.clearRect(0, 0, W, H);
    // The black lifts at the end and the game shows through.
    g.globalAlpha = 1 - clamp(out * 1.35 - 0.1); g.fillStyle = '#000'; g.fillRect(0, 0, W, H); const room = g.globalAlpha;
    const lit = clamp(this.light * 0.75 + hot * 0.2); if (t > 0.4) { g.globalAlpha = room * lit; g.drawImage(this.wall, -W * 0.04 + Math.sin(t * 0.3) * W * 0.01, -H * 0.04, W * 1.08, H * 1.08); const V = g.createRadialGradient(W / 2, H * 0.45, Math.min(W, H) * 0.12, W / 2, H * 0.48, Math.max(W, H) * 0.62); V.addColorStop(0, 'rgba(0,0,0,0)'); V.addColorStop(0.55, 'rgba(0,0,0,.6)'); V.addColorStop(1, '#000'); g.globalAlpha = room; g.fillStyle = V; g.fillRect(0, 0, W, H); }
    const z = 1 + out * out * 1.5 + t * 0.006; g.save(); g.translate(W / 2 + Math.sin(t * 91) * q * px * 0.07, H / 2 + Math.cos(t * 113) * q * px * 0.07); g.rotate(Math.sin(t * 71) * q * 0.008); g.scale(z, z); g.translate(-W / 2, -H / 2); const fade = 1 - clamp(out * 1.5 - 0.25);
    const spot = (pic, x, y, r, a, ry = r) => { if (a <= 0.004) return; g.globalAlpha = a; g.drawImage(pic, x - r, y - ry, r * 2, ry * 2); };
    g.globalCompositeOperation = 'lighter'; const mid = this.letters.reduce((n, l) => n + l.base, 0) / this.letters.length - this.cap / 2; spot(this.glow, W / 2, mid + this.cap * 0.55, W * 0.56, fade * (hot * 0.16 + this.light * 0.24), px * 1.15); const wound = clamp((t - CUTS[0]) * 5) * fade; spot(this.red, W / 2, mid, W * 0.42, wound * (0.17 + Math.sin(t * 3) * 0.02), px * 1.05); g.globalCompositeOperation = 'source-over';
    for (const p of this.dust) spot(this.smoke, p.x, p.y, p.r * 1.6, fade * 0.42 * Math.sin(Math.PI * Math.pow(p.age / p.life, 0.5)), p.r);
    this.cut.forEach((P, n) => { const k = clamp((t - CUTS[n]) / CUT_TIME); if (!k) return; const part = P.slice(0, Math.max(2, Math.ceil(P.length * k))); g.globalAlpha = fade * 0.9; g.fillStyle = '#1c0003'; this.trace(g, part, 1.25); g.fill(); g.fillStyle = '#8e0a14'; this.trace(g, part, 0.72); g.fill(); }); // the same claws, gouged into the wall behind
    if (t > TAG - TAG_FALL) this.drawTag(fade);
    if (t < HITS.at(-1) + 0.5) this.letters.forEach((l, i) => this.drawLetter(l, t - HITS[i], fade));
    else { const P = this.title(CUTS.map((at) => smooth(clamp((t - at) / CUT_TIME)))); g.globalAlpha = fade; g.drawImage(P.c, 0, 0); this.sweep(P.c, fade); this.slashes(fade); }
    g.globalCompositeOperation = 'lighter'; g.lineCap = 'round';
    for (const p of this.embers) spot(this.glow, p.x, p.y, p.r * 3.2, Math.sin((p.age / p.life) * Math.PI) * (0.55 + Math.sin(p.age * 11 + p.f) * 0.25) * Math.max(fade, room));
    for (const p of this.sparks) { const k = 1 - p.age / p.life; g.globalAlpha = Math.min(1, k * 1.6) * fade; g.strokeStyle = k > 0.72 ? '#fff6dc' : k > 0.4 ? '#ffc061' : '#ff6a1e'; g.lineWidth = p.w * (0.4 + k * 0.6); g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(p.x - p.vx * 0.04, p.y - p.vy * 0.04); g.stroke(); }
    g.restore(); if (out > 0 && out < 1) { g.globalCompositeOperation = 'lighter'; g.globalAlpha = Math.sin(out * Math.PI) * 0.34; g.drawImage(this.glow, -W * 0.3, -H * 0.5, W * 1.6, H * 2); g.globalCompositeOperation = 'source-over'; }
  }
  drawLetter(l, since, fade) {
    if (since < -FALL) return; const g = this.g, pic = l.a.pic, w = pic.width, h = pic.height, put = (s, alpha) => { const k = clamp(1 + s / FALL), e = Math.pow(k, 2.3), y = mix(-h * 0.8, l.base, e), z = mix(1.5, 1, e); g.save(); g.globalAlpha = alpha * fade; g.translate(l.x, y); g.rotate(l.tilt * (1 - e)); g.scale(z, z); g.drawImage(pic, -w / 2, -h + l.a.pad); g.restore(); };
    if (since < 0) { for (let i = 4; i; i--) put(since - i * 0.014, 0.11); put(since, 1); return; }
    const jolt = calm.matches ? 0 : Math.exp(-since * 13) * Math.abs(Math.sin(since * 30)) * this.px * 0.045, sq = Math.exp(-since * 16) * 0.06; g.save(); g.translate(l.x, l.base - jolt); g.scale(1 + sq, 1 - sq); g.globalAlpha = fade; g.drawImage(pic, -w / 2, -h + l.a.pad); g.globalCompositeOperation = 'lighter'; g.globalAlpha = Math.exp(-since * 7.5) * 0.8 * fade; g.drawImage(pic, -w / 2, -h + l.a.pad); g.restore();
    const f = Math.exp(-since * 9); if (f > 0.02) { g.globalCompositeOperation = 'lighter'; g.globalAlpha = f * 0.75 * fade; const r = this.px * (0.5 + since * 1.8); g.drawImage(this.glow, l.x - r * 1.5, l.base - r * 0.3, r * 3, r * 0.6); g.globalCompositeOperation = 'source-over'; }
  }
  drawTag(fade) {
    const { g, tag: T } = this, s = this.t - TAG, fall = clamp(1 + s / TAG_FALL), y = s < 0 ? mix(-T.h * 1.4, T.y, fall * fall) : T.y + (calm.matches ? 0 : Math.exp(-s * 5.5) * Math.sin(s * 21) * T.h * 0.13), a = (s < 0 ? 0.1 * (1 - fall) : Math.exp(-s * 0.95) * Math.sin(s * 4.6) * 0.085) * (calm.matches ? 0.3 : 1);
    const hx = T.x + Math.sin(a) * -T.h * 0.2, hy = y + T.hole.y; g.globalAlpha = fade;
    for (const side of [-1, 1]) { const ax = T.x + side * T.spread, ay = T.from, len = Math.hypot(hx - ax, hy - ay), gap = this.bead.width * 0.93, n = Math.max(2, Math.floor(len / gap)), sag = Math.max(0, s < 0 ? T.h * 0.1 : Math.exp(-s * 6) * T.h * 0.1); g.strokeStyle = '#3a4048'; g.lineWidth = this.bead.width * 0.24; g.beginPath(); g.moveTo(ax, ay); g.quadraticCurveTo((ax + hx) / 2 + side * sag, (ay + hy) / 2 + sag, hx, hy); g.stroke(); for (let i = 0; i <= n; i++) { const k = i / n, m = 2 * k * (1 - k), x = mix(ax, hx, k) + side * sag * m, yy = mix(ay, hy, k) + sag * m; g.drawImage(this.bead, x - this.bead.width / 2, yy - this.bead.height / 2); } }
    g.save(); g.translate(hx, hy); g.rotate(a); g.shadowColor = 'rgba(0,0,0,.85)'; g.shadowBlur = this.px * 0.09; g.shadowOffsetY = this.px * 0.05; g.drawImage(T.pic, -T.hole.x, -T.hole.y); g.shadowColor = 'transparent';
    const k = (this.t - TAG - 0.35) / 0.75; if (s > 0 && s < 0.4) { g.globalCompositeOperation = 'lighter'; g.globalAlpha = Math.exp(-s * 9) * 0.5 * fade; g.drawImage(T.pic, -T.hole.x, -T.hole.y); } if (k > 0 && k < 1) { this.shine ||= sheet(T.pic.width, T.pic.height); const c = this.shine.getContext('2d'); this.band(c, T.pic, k); g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.75 * fade; g.drawImage(this.shine, -T.hole.x, -T.hole.y); } g.restore();
    g.save(); g.globalAlpha = fade; g.drawImage(this.bead, hx - this.bead.width * 0.6, hy - this.bead.width * 0.6, this.bead.width * 1.2, this.bead.width * 1.2); g.restore();
  }
  /** A bar of light that slides over a piece of metal. */
  band(c, pic, k) { const w = pic.width, h = pic.height, x = mix(-0.25, 1.25, k) * w, r = Math.min(w * 0.12, h * 0.5); c.globalCompositeOperation = 'source-over'; c.clearRect(0, 0, w, h); const G = c.createLinearGradient(x - r, 0, x + r, r * 0.7); G.addColorStop(0, 'rgba(255,255,255,0)'); G.addColorStop(0.5, 'rgba(255,246,226,.85)'); G.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = G; c.fillRect(0, 0, w, h); c.globalCompositeOperation = 'destination-in'; c.drawImage(pic, 0, 0); }
  sweep(pic, fade) { const k = (this.t - GLINT) / 0.6; if (k <= 0 || k >= 1) return; this.beam ||= sheet(this.W, this.H); this.band(this.beam.getContext('2d'), pic, k); const g = this.g; g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.8 * fade; g.drawImage(this.beam, 0, 0); g.globalCompositeOperation = 'source-over'; }
  /** The bright streak of each claw while it is moving, and the heat it leaves behind. */
  slashes(fade) {
    const g = this.g; this.cut.forEach((P, n) => { const s = this.t - CUTS[n]; if (s < 0) return; const head = clamp(s / CUT_TIME), tail = clamp((s - 0.07) / 0.2), part = P.slice(Math.floor(tail * 62), Math.max(2, Math.ceil(head * P.length))); g.save(); g.globalCompositeOperation = 'lighter';
      if (part.length > 2 && s < 0.34) { g.shadowColor = '#ff2020'; g.shadowBlur = this.px * 0.16; g.globalAlpha = fade * clamp(1.15 - s * 3); g.fillStyle = '#ff5a48'; this.trace(g, part, 1.25); g.fill(); g.fillStyle = '#fff'; this.trace(g, part, 0.5); g.fill(); }
      g.globalAlpha = fade * (0.16 + 0.55 * Math.exp(-s * 2.6)) * clamp(s * 8); const Z = this.plate.c; if (head >= 1) { this.heat ||= [0, 1].map((i) => { const c = sheet(this.W, this.H), h = c.getContext('2d'); h.shadowColor = '#ff1c1c'; h.shadowBlur = this.px * 0.12; h.fillStyle = '#ff2a20'; this.trace(h, this.cut[i], 0.85); h.fill(); h.shadowColor = 'transparent'; h.globalCompositeOperation = 'destination-in'; h.drawImage(Z, 0, 0); return c; }); g.drawImage(this.heat[n], 0, 0); } g.restore(); });
  }
}

/* --------------------------------------------------------------- the show */
/**
 * Play the opening. `onMusic` starts the menu theme as the picture opens up.
 * Returns { done, cut }: a promise for the end, and a way to stop at once when a battle is waiting.
 */
export function opening({ onMusic = () => {} } = {}) {
  const el = $('#opening'); let end, over = false, raf = 0, scene = null, sung = false; const done = new Promise((r) => { end = r; });
  const sing = () => { if (!sung) { sung = true; onMusic(); } };
  // Nothing behind the opening can be reached until it is over.
  const behind = [...$$('#app > *'), ...$$('body > :not(#app, #opening, script)')], keys = (e) => { if (e.key === 'Escape') $('.op-skip:not([hidden])', el)?.click(); };
  const finish = (quiet) => { if (over) return; over = true; cancelAnimationFrame(raf); hush(false); removeEventListener('resize', fit); removeEventListener('keydown', keys); for (const e of behind) e.inert = false; el.dataset.state = 'done'; el.hidden = true; el.innerHTML = ''; if (!quiet) sing(); end(); };
  const fit = () => { if (scene) { scene.shine = scene.beam = scene.heat = null; scene.fit(); } };
  if (Q.get('intro') === 'skip') { finish(); return { done, cut: () => {} }; }
  let seen = false; try { seen = !!localStorage.getItem(SEEN); } catch { /* storage blocked: always play in full */ }
  (async () => {
    hush(true); for (const e of behind) e.inert = true; addEventListener('keydown', keys); el.innerHTML = '<canvas aria-hidden="true"></canvas><button class="op-gate" hidden><b>Tap to start</b></button><button class="op-skip" hidden>Skip</button>'; const gate = $('.op-gate', el), skip = $('.op-skip', el);
    skip.hidden = !seen; skip.onclick = (e) => { e.stopPropagation(); unlock(); finish(); };
    const sound = silent() ? true : await prime(); if (over) return; let tapped = Promise.resolve();
    if (!sound) { tapped = new Promise((r) => { gate.onclick = () => { unlock(); r(); }; }); gate.hidden = false; el.dataset.state = 'gate'; gate.focus({ preventScroll: true }); }
    await Promise.race([document.fonts.load('700 100px Grenze', 'SCARS OF WAR').catch(() => {}), new Promise((r) => setTimeout(r, 1500))]); await new Promise((r) => setTimeout(r, 30)); if (over) return;
    scene = new Scene($('canvas', el)); scene.onMusic = sing; addEventListener('resize', fit); await tapped; if (over) return; gate.classList.add('gone'); if (!silent()) { await prime(); await samplesReady(2500); } if (over) return; gate.hidden = true;
    const tick = (dt) => { scene.step(dt); scene.draw(); if (scene.t > END) { try { localStorage.setItem(SEEN, '1'); } catch { /* fine */ } finish(); } }; if (Q.has('debug')) window.__opening = { scene, tick, END };
    tick(0); el.dataset.state = 'play';
    if (Q.has('debug') && Q.get('intro') === 'step') return; // a recorder turns the crank
    let was = performance.now(); const loop = (now) => { if (over) return; raf = requestAnimationFrame(loop); const dt = Math.min(0.05, Math.max(0, (now - was) / 1000)); was = now; tick(dt); }; raf = requestAnimationFrame(loop);
  })().catch((e) => { console.warn('Opening skipped:', e); finish(); });
  return { done, cut: () => finish(true) };
}
