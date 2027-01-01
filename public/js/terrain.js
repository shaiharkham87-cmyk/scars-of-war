// Paints the endless world, chunk by chunk, wherever the camera is. Nine seamless biome paintings are feathered into each other, rivers and relief go on top, and the
// result is kept in a small cache of canvases, so each frame only copies finished pictures. Far-away pictures are thrown out.
import * as W from '../shared/worldgen.js';
import { img } from './art.js';

export const SIZE = 44, TW = SIZE * Math.sqrt(3), TH = SIZE * 1.5, CW = TW * W.CHUNK, CH = TH * W.CHUNK;
/** Centre of a tile in world pixels. */
export const center = (x, y) => [TW * (x + 0.5 + 0.5 * (y & 1)), TH * (y + 0.5)];
export const centerOf = (k) => center(...W.tileOf(k));
/** The tile under a world point, as [x, y]. */
export function tileAt(px, py) {
  const v = py / TH, r0 = Math.floor(v); let best = null, d = Infinity;
  for (let r = r0 - 1; r <= r0 + 1; r++) { const c = Math.round(px / TW - 0.5 - 0.5 * (r & 1)), [x, y] = center(c, r), q = (x - px) ** 2 + (y - py) ** 2; if (q < d) { d = q; best = [c + 0, r + 0]; } } // + 0 turns -0 into 0
  return best;
}

const small = Math.min(screen.width, screen.height) < 700;
// Detail levels: how many canvas pixels one repeat of a painting takes, how many repeats span a picture, how many chunks wide and high it is,
// and how many samples a tile gets. Level 0 is the view from far out.
const LEVELS = [{ px: small ? 96 : 160, per: 2, span: 2, spt: 3 }, { px: 256, per: 2, span: 1, spt: 4 }, { px: 488, per: 2, span: 1, spt: 6 }, { px: 560, per: 3, span: 1, spt: 6 }].map((l) => ({ ...l, w: l.px * l.per, h: Math.round((l.px * l.per * CH) / CW), scale: (l.px * l.per) / (CW * l.span) }));
const MAX_CHUNKS = 48, MAX_FAR = 180, MAX_PIXELS = small ? 22e6 : 44e6, LAND = ['grass', 'hills', 'desert', 'swamp', 'forest', 'mountain', 'snow'], LAYERS = [...LAND, 'coast', 'ocean'].map((b) => W.BIOME_IDS.indexOf(b)), M = 2, PAD = 4;
/** Sketches are 32 x 32 samples, one for every STRIDE tiles, so one covers 4 x 4 chunks. */
export const FAR_SPAN = LEVELS[0].span, STRIDE = 2, SKETCH = 32;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), RGB = W.BIOME_IDS.map((b) => parseInt(W.BIOMES[b].color.slice(1), 16));
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const OCEAN = W.BIOME_IDS.indexOf('ocean');
const src = (b) => `/assets/biomes/${b}.webp`;
const scaled = new Map();
function texture(b, px) {
  const k = `${b}|${px}`; let c = scaled.get(k);
  if (!c) { let from = img(src(b)), w = from.naturalWidth; while (w / 2 > px) { const h = canvas(w / 2, w / 2); h.getContext('2d').drawImage(from, 0, 0, w / 2, w / 2); from = h; w /= 2; } c = canvas(px, px); const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(from, 0, 0, px, px); scaled.set(k, c); }
  return c;
}
/** Smooth value noise over tile space. */
function soft(u, v, f, s) { u *= f; v *= f; const X = Math.floor(u), Y = Math.floor(v), a = u - X, b = v - Y, i = a * a * (3 - 2 * a), j = b * b * (3 - 2 * b), t = W.hash(X, Y, s), q = W.hash(X, Y + 1, s); return (t + (W.hash(X + 1, Y, s) - t) * i) * (1 - j) + (q + (W.hash(X + 1, Y + 1, s) - q) * i) * j; }

export class Terrain {
  constructor(world, season) {
    Object.assign(this, { world, season, open: W.openRadius(season), cache: new Map(), frame: 0, queue: [], pool: [], sketches: new Map(), wish: new Map(), shown: 0 });
    for (const b of W.BIOME_IDS) img(src(b));
  }
  get ready() { return (this.loaded ||= W.BIOME_IDS.every((b) => img(src(b)).ok)); }

  /** A tiny colour sketch of a wide area, for the minimap and for ground that is not painted yet. Null while it waits its turn. */
  sketch(bx, by, far = 0) { const k = W.chunkKey(bx, by), c = this.sketches.get(k); if (c) { c.used = this.frame; return c; } this.wish.set(k, { k, bx, by, far }); return null; }
  #sketch({ k, bx, by }) {
    const c = canvas(SKETCH, SKETCH), g = c.getContext('2d'), I = g.createImageData(SKETCH, SKETCH), n = SKETCH * STRIDE; c.used = this.frame;
    for (let j = 0, i = 0; j < SKETCH; j++) for (let q = 0; q < SKETCH; q++, i += 4) { const x = bx * n + q * STRIDE, y = by * n + j * STRIDE, b = this.world.glance(x, y), v = RGB[b], f = W.fromCentre(x, y) < this.open ? 0 : b === OCEAN ? 0.12 : 0.34; I.data[i] = (v >> 16) * (1 - f) + 250 * f; I.data[i + 1] = ((v >> 8) & 255) * (1 - f) + 214 * f; I.data[i + 2] = (v & 255) * (1 - f) + 140 * f; I.data[i + 3] = 255; }
    g.putImageData(I, 0, 0); this.sketches.set(k, c); this.fresh = true;
    if (this.sketches.size > 420) for (const [q] of [...this.sketches].sort((a, b) => a[1].used - b[1].used).slice(0, 120)) this.sketches.delete(q);
  }
  /** Copy the terrain of a rectangle of tiles out of its chunks. */
  #window(x0, y0, w, h) {
    const n = w * h, o = { x0, y0, w, bio: new Uint8Array(n), elev: new Float32Array(n), river: new Int8Array(n), flow: new Uint8Array(n) }, C = W.CHUNK;
    for (let cy = Math.floor(y0 / C); cy * C < y0 + h; cy++) for (let cx = Math.floor(x0 / C); cx * C < x0 + w; cx++) { const c = this.world.chunk(cx, cy), a = Math.max(x0, cx * C), b = Math.min(x0 + w, cx * C + C); for (let y = Math.max(y0, cy * C); y < Math.min(y0 + h, cy * C + C); y++) { const from = (y - cy * C) * C + a - cx * C, to = (y - y0) * w + a - x0; for (const f of ['bio', 'elev', 'river', 'flow']) o[f].set(c[f].subarray(from, from + b - a), to); } }
    return o;
  }

  /* ------------------------------------------------------------ painting */
  /** Paint `cols` x `rows` tiles starting at tile (x0, y0) into a `w` x `h` area at (ox, 0). `px` is one repeat of the paintings. */
  #paint(g, ox, w, h, x0, y0, cols, rows, spt, px) {
    const V = this.#window(x0 - PAD, y0 - PAD, cols + PAD * 2, rows + PAD * 2), R = this.open, nx = cols * spt + M * 2, ny = rows * spt + M * 2, n = nx * ny, wt = LAYERS.map(() => null), at = new Int8Array(9), E = new Float32Array(n), F = new Float32Array(n), tone = new Float32Array(n), sum = new Float32Array(9); LAYERS.forEach((b, i) => { at[b] = i; }); let foggy = false;
    for (let j = 0, o = 0; j < ny; j++) for (let i = 0; i < nx; i++, o++) {
      const u = x0 + (i - M + 0.5) / spt, v = y0 + (j - M + 0.5) / spt; // each sample leans on the tiles nearest to a gently warped point, so borders wander like brush strokes
      const uu = u + (soft(u, v, 0.75, 11) - 0.5) * 0.85 + (soft(u, v, 2, 12) - 0.5) * 0.5, vv = v + (soft(u, v, 0.75, 13) - 0.5) * 0.85 + (soft(u, v, 2, 14) - 0.5) * 0.5, r0 = Math.floor(vv); let T = 0, e = 0; sum.fill(0);
      for (let r = r0 - 1; r <= r0 + 1; r++) { const c = uu - 0.5 - 0.5 * (r & 1), c0 = Math.floor(c), dy = (vv - r - 0.5) * 0.866, Y = (r - V.y0) * V.w - V.x0; for (let q = c0; q <= c0 + 1; q++) { let k = 1 - ((c - q) ** 2 + dy * dy) / 1.05; if (k <= 0) continue; k *= k * k; const t = Y + q; sum[at[V.bio[t]]] += k; T += k; e += V.elev[t] * k; } }
      // Land that opens in a later season lies under golden mist: a thick bank along the border, and a light haze beyond it.
      const X = uu - 0.5, Z = (vv - 0.5) * W.ROW, out = Math.sqrt(X * X + Z * Z) - R, f = out <= 0 ? 0 : clamp(out / 2.5, 0, 1) * (0.3 + 0.7 * clamp(1 - out / 16, 0, 1)) * (1 - ((sum[7] + sum[8]) / T) * 0.6);
      for (let l = 0; l < 9; l++) if (sum[l] > 0) (wt[l] ||= new Uint8ClampedArray(n * 4))[o * 4 + 3] = (sum[l] / T) * 255;
      E[o] = e / T; F[o] = f; if (F[o] > 0.01) foggy = true; tone[o] = (soft(u, v, 0.0625, 15) - 0.5) * 0.2 + (soft(u, v, 0.25, 16) - 0.5) * 0.16;
    }
    const mask = (this.mask ||= canvas(1, 1)), tmp = (this.tmp ||= canvas(1, 1)), q = mask.getContext('2d'), t = tmp.getContext('2d'); if (mask.width !== nx || mask.height !== ny) { mask.width = nx; mask.height = ny; } if (tmp.width !== w || tmp.height !== h) { tmp.width = w; tmp.height = h; }
    const sx = w / cols / spt, sy = h / rows / spt, lay = (to, data, dx) => { q.putImageData(new ImageData(data, nx, ny), 0, 0); to.imageSmoothingEnabled = true; to.imageSmoothingQuality = 'medium'; to.drawImage(mask, dx - M * sx, -M * sy, nx * sx, ny * sy); };
    const left = Math.round((x0 / cols) * w), top = Math.round((y0 / rows) * h), fill = (b, ctx, a = 1) => { const p = ctx.createPattern(texture(b, px), 'repeat'); p.setTransform(new DOMMatrix([1, 0, 0, 1, -(left % px), -(top % px)])); ctx.globalAlpha = a; ctx.fillStyle = p; return p; };
    g.save(); g.beginPath(); g.rect(ox, 0, w, h); g.clip(); g.clearRect(ox, 0, w, h);
    const add = (l) => { if (!wt[l]) return; for (let i = 0, a = wt[l]; i < a.length; i += 4) a[i] = a[i + 1] = a[i + 2] = 255; t.globalCompositeOperation = 'copy'; t.globalAlpha = 1; lay(t, wt[l], 0); t.globalCompositeOperation = 'source-in'; fill(W.BIOME_IDS[LAYERS[l]], t); t.fillRect(0, 0, w, h); t.globalAlpha = 1; g.globalCompositeOperation = 'lighter'; g.drawImage(tmp, ox, 0); };
    for (let l = 0; l < LAND.length; l++) add(l); // weights always add up to one, so adding the layers gives a perfect cross-fade
    g.globalCompositeOperation = 'source-atop'; g.translate(ox, 0); this.#rivers(g, V, x0, y0, cols, rows, w / cols, h / rows, fill); g.translate(-ox, 0); // rivers stain only the land, so they melt into the surf
    add(7); add(8); g.globalCompositeOperation = 'destination-over'; g.fillStyle = '#1a2a30'; g.fillRect(ox, 0, w, h); g.globalCompositeOperation = 'source-over';
    // Relief: light from the north-west, deeper water darker, and broad warm and cool patches so no painting looks tiled.
    const S = new Uint8ClampedArray(n * 4); for (let j = 1, k = spt * 1.5; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) { const o = j * nx + i, e = E[o], lo = (v) => (v < 0 ? v * 0.15 : v); let s = (lo(E[o + 1]) - lo(E[o - 1]) + lo(E[o + nx]) - lo(E[o - nx])) * k + tone[o]; if (e < -0.1) s -= Math.min(0.34, (-0.1 - e) * 1.1); s = Math.max(-0.75, Math.min(0.6, s)); const p = o * 4; if (s > 0) { S[p] = 255; S[p + 1] = 243; S[p + 2] = 208; S[p + 3] = s * 120; } else { S[p] = 6; S[p + 1] = 12; S[p + 2] = 34; S[p + 3] = -s * 190; } }
    lay(g, S, ox);
    if (foggy) { const D = new Uint8ClampedArray(n * 4); for (let j = 0, o = 0; j < ny; j++) for (let i = 0; i < nx; i++, o++) { const u = x0 + (i - M) / spt, v = y0 + (j - M) / spt, p = o * 4, c = soft(u, v, 0.25, 21) * 0.6 + soft(u, v, 0.75, 22) * 0.4; D[p] = 250; D[p + 1] = 206 + c * 30; D[p + 2] = 128 + c * 60; D[p + 3] = F[o] * (70 + c * 105); } lay(g, D, ox); }
    g.restore();
  }
  #rivers(g, V, x0, y0, cols, rows, kx, ky, fill) {
    const paths = new Map(), z = kx / TW, spot = (x, y) => [(x - x0 + 0.5 + 0.5 * (y & 1) + (W.hash(x, y, 31) - 0.5) * 0.36) * kx, (y - y0 + 0.5 + (W.hash(x, y, 32) - 0.5) * 0.36) * ky], mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    for (let y = y0 - 2; y < y0 + rows + 2; y++) for (let x = x0 - 2; x < x0 + cols + 2; x++) {
      const i = (y - V.y0) * V.w + x - V.x0, d = V.river[i]; if (d < 0) continue; const me = spot(x, y), [da, db] = W.STEPS[y & 1][d], to = spot(x + da, y + db), from = [];
      for (const [a, b] of W.STEPS[y & 1]) { const j = i + b * V.w + a, e = V.river[j]; if (e < 0) continue; const [p, q] = W.STEPS[(y + b) & 1][e]; if (a + p === 0 && b + q === 0) from.push([spot(x + a, y + b), V.flow[j]]); }
      const path = (f) => { const w = 6 + Math.min(5, f) * 2.2; return paths.get(w) || paths.set(w, new Path2D()).get(w); }, out = mid(me, to);
      if (!from.length) { const p = path(1); p.moveTo(...me); p.lineTo(...out); } for (const [a, f] of from) { const p = path(f); p.moveTo(...mid(a, me)); p.quadraticCurveTo(...me, ...out); }
      if (V.river[i + db * V.w + da] < 0) { const p = path(V.flow[i]); p.moveTo(...out); p.lineTo(to[0] * 1.2 - out[0] * 0.2, to[1] * 1.2 - out[1] * 0.2); }
    }
    g.lineCap = g.lineJoin = 'round'; const pass = (style, a, f) => { for (const [w, p] of paths) { g.globalAlpha = a; g.strokeStyle = style; g.lineWidth = Math.max(z < 0.3 ? 1.1 : 1.6, f(w) * z); g.stroke(p); } };
    if (!paths.size) return; pass('#141c10', 0.3, (w) => w + 11); if (z > 0.3) pass('#d3bd84', 0.6, (w) => w + 5); pass('#1668ad', 1, (w) => w + 0.6); if (z > 0.3) { pass(fill('ocean', g), 0.4, (w) => w); pass('#3fa9e0', 0.55, (w) => w * 0.6); pass('#c4f1fb', 0.55, (w) => w * 0.18); } else pass('#3fa0e0', 0.9, (w) => w * 0.55); g.globalAlpha = 1;
  }

  /* --------------------------------------------------------------- cache */
  /** The best detail level for a zoom, in device pixels per world pixel. Level 0 is only used when the map says it is far out. */
  level(z) { return z < LEVELS[1].scale * 1.3 ? 1 : z < LEVELS[2].scale * 1.25 ? 2 : 3; }
  begin() { this.frame++; this.queue.length = 0; this.wish.clear(); this.shown = 0; }
  /** A finished picture, or null while it waits its turn. Other close-up levels stand in until then. */
  chunk(cx, cy, lv, now, far) {
    let hit = null; this.shown++;
    for (const l of lv ? [lv, lv - 1, lv + 1, lv - 2, lv + 2] : [0]) { const c = (l || !lv) && this.cache.get(`${l}/${cx}:${cy}`); if (c) { c.used = this.frame; hit = c; break; } }
    if (hit?.lv !== lv) this.queue.push({ key: `${lv}/${cx}:${cy}`, cx, cy, lv, far });
    return hit && { c: hit.c, a: Math.min(1, (now - hit.at) / 220) };
  }
  want(cx, cy, lv) { const key = `${lv}/${cx}:${cy}`; if (!this.cache.has(key)) this.queue.push({ key, cx, cy, lv, far: 1e9, spare: true }); }
  /** Spend a few milliseconds on what the view needs most: first rough sketches, then paintings from the middle outward. */
  pump(now, ms = 7) {
    const t0 = performance.now(), left = () => performance.now() - t0 < ms; for (const w of [...this.wish.values()].sort((a, b) => a.far - b.far)) { if (!left()) return; this.#sketch(w); }
    if (!this.ready) return; this.queue.sort((a, b) => a.far - b.far);
    while (this.queue.length && left()) { const job = this.queue.shift(); if (job.spare && this.#full(job.lv)) break; this.#store(job, now); }
  }
  #mine(lv) { return [...this.cache].filter(([, c]) => !c.lv === !lv); }
  #room(lv, list, more = 0) { return lv ? list.length + (more && 4) <= MAX_CHUNKS && list.reduce((n, [, c]) => n + c.c.width * c.c.height, more * LEVELS[lv].w * LEVELS[lv].h * 2) <= MAX_PIXELS : list.length + more <= Math.max(MAX_FAR, this.shown * 1.25); }
  #full(lv) { return !this.#room(lv, this.#mine(lv), 1); }
  #store({ key, cx, cy, lv }, now) {
    const L = LEVELS[lv], n = W.CHUNK * L.span; let c = this.pool.find((p) => p.width === L.w); if (c) this.pool.splice(this.pool.indexOf(c), 1); else c = canvas(L.w, L.h);
    this.#paint(c.getContext('2d'), 0, L.w, L.h, cx * n, cy * n, n, n, L.spt, L.px); this.cache.set(key, { c, lv, at: now, used: this.frame });
    const old = this.#mine(lv).sort((a, b) => a[1].used - b[1].used); while (old.length && !this.#room(lv, old)) { const [k, v] = old.shift(); if (v.used >= this.frame && old.length < MAX_CHUNKS) break; this.cache.delete(k); if (this.pool.length < 3) this.pool.push(v.c); }
  }
}
