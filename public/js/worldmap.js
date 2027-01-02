// The Conquest Map: an endless plain you can drag in any direction forever. terrain.js paints the ground; this file
// moves the camera and draws everything that stands on it, with less detail the farther out you look.
// The camera is kept in world pixels. Everything is drawn relative to a tile close to it, because a canvas loses precision at large numbers.
import * as W from '../shared/worldgen.js';
import * as D from '../shared/data.js';
import { img, look, drawUnit } from './art.js';
import { drawKeep, waveFlag, puff, sized } from './bases.js';
import { calm } from './dom.js';
import { GLYPHS } from './icons.js';
import { Terrain, SIZE, TW, TH, CW, CH, FAR_SPAN, STRIDE, SKETCH, center, centerOf, tileAt } from './terrain.js';

const TAU = Math.PI * 2, CASTLE = [0, 140, 156, 170, 190, 200, 212, 222, 232, 244, 258], FAR = 0.3, MAX_Z = 2.2, HOME_Z = 0.95, MIN_Z = 0.055, MINI_TILES = 384, ROOT = center(0, 0);
const CORNER = Array.from({ length: 7 }, (_, n) => { const a = (Math.PI / 180) * (60 * n - 30); return [Math.cos(a), Math.sin(a)]; });
const hexPath = (g, x, y, s) => { for (let i = 0; i < 6; i++) g[i ? 'lineTo' : 'moveTo'](x + CORNER[i][0] * s, y + CORNER[i][1] * s); g.closePath(); };
const rgbOf = (c) => { const n = parseInt(c.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; }, lum = (c) => { const [r, g, b] = rgbOf(c); return (r * 3 + g * 6 + b) / 10; };
const rimOf = (o) => (lum(o.c1) > 70 || lum(o.c1) > lum(o.c2) ? o.c1 : o.c2);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), ease = (k) => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2);
const mod = (a, n) => ((a % n) + n) % n, phase = (x, y) => mod(x * 7 + y * 13, 97); // a small number per tile, so waves and bobs stay smooth far from the centre
const ALLY = '#3df0c0'; // nobody can pick this colour for a flag, so it always means "sworn to you"
const LOCK = new Path2D(GLYPHS.lock), PIN = new Path2D('M0 0C-7-9-9-12-9-17a9 9 0 0 1 18 0C9-12 7-9 0 0z');

export class WorldMap {
  constructor(cv, { mini, onPick, onLook, onNeed }) {
    Object.assign(this, { cv, mini, onPick, onLook, onNeed, x: 0, y: 0, z: HOME_Z, aim: null, v: null, fly: null, sel: null, hover: null, ptr: new Map(), asked: 0, ox: 0, oy: 0, dens: [] }); this.bind(); if (mini) this.bindMini();
    const loop = (t) => { if (!cv.isConnected) return; requestAnimationFrame(loop); const dt = Math.min(0.05, (t - (this.last || t)) / 1000); this.last = t; const moving = this.step(dt, t); if (moving || this.ptr.size || t - (this.drawn || 0) > 30) { this.drawn = t; this.draw(t / 1000, t); } }; requestAnimationFrame(loop);
  }
  set(atlas, mine, allies = [], attackable = []) {
    const first = !this.m; this.m = atlas; this.mine = mine; this.allies = new Set(allies); this.attackable = new Set(attackable);
    if (this.ground?.world !== atlas.world || this.ground.season !== atlas.season.n) { this.ground = new Terrain(atlas.world, atlas.season.n); }
    if (first) { const h = atlas.empires[mine]?.home; if (h) [this.x, this.y] = centerOf(h); this.z = HOME_Z; this.clamp(); }
  }

  /* -------------------------------------------------------------- camera */
  get w() { return this.cv.clientWidth; }
  get h() { return this.cv.clientHeight; }
  /** How far out you can look. Very large screens stop a little earlier, so there is never too much to paint. */
  get minZ() { return Math.max(MIN_Z, this.w / (CW * 26), this.h / (CH * 20)); }
  clamp() { if (this.w) this.z = clamp(this.z, this.minZ, MAX_Z); }
  world(px, py) { return [(px - this.w / 2) / this.z + this.x, (py - this.h / 2) / this.z + this.y]; }
  tile(px, py) { return W.tileKey(...tileAt(...this.world(px, py))); }
  zoomTo(z, px = this.w / 2, py = this.h / 2) { const a = this.world(px, py); this.z = z; this.z = clamp(z, this.minZ, MAX_Z); const b = this.world(px, py); this.x += a[0] - b[0]; this.y += a[1] - b[1]; this.clamp(); }
  /** Ease toward a zoom level, keeping the point under the finger or cursor still. */
  zoom(k, px = this.w / 2, py = this.h / 2) { this.fly = this.v = null; const z = clamp((this.aim?.z || this.z) * k, this.minZ, MAX_Z); if (calm.matches) return this.zoomTo(z, px, py); this.aim = { z, px, py }; }
  /** Glide to a tile, rising on long trips so the land rushes by underneath. Very long trips skip the middle. */
  flyTo(k, z = HOME_Z) {
    const [x, y] = centerOf(k); this.v = this.aim = null; if (calm.matches) { Object.assign(this, { x, y, z }); return this.clamp(); }
    let dx = x - this.x, dy = y - this.y, d = Math.hypot(dx, dy); const most = TW * 420; if (d > most) { const k = 1 - most / d; this.x += dx * k; this.y += dy * k; dx = x - this.x; dy = y - this.y; d = most; }
    const top = Math.min(this.z, z, Math.max(this.minZ, (this.w * 0.75) / Math.max(1, d))); this.fly = { x: this.x, y: this.y, z: this.z, dx, dy, to: z, dip: Math.log(top / Math.sqrt(this.z * z)), t: 0, s: clamp(0.55 + d / 9000, 0.55, 1.7) };
  }
  home() { const h = this.m?.empires[this.mine]?.home; if (h) this.flyTo(h); }
  step(dt, now) {
    if (this.fly) { const f = this.fly; f.t = Math.min(1, f.t + dt / f.s); const e = ease(f.t), lz = Math.log(f.z) + (Math.log(f.to) - Math.log(f.z)) * e; this.x = f.x + f.dx * e; this.y = f.y + f.dy * e; this.z = Math.exp(lz + Math.min(0, f.dip) * Math.sin(Math.PI * f.t)); this.clamp(); if (f.t >= 1) this.fly = null; return true; }
    if (this.aim) { const a = this.aim, z = this.z + (a.z - this.z) * (1 - Math.exp(-dt * 13)); this.zoomTo(Math.abs(a.z / z - 1) < 0.002 ? a.z : z, a.px, a.py); if (this.z === a.z) this.aim = null; return true; }
    if (this.v && !this.ptr.size) { const s = Math.exp(-dt * 3.4); this.x -= (this.v[0] * dt) / this.z; this.y -= (this.v[1] * dt) / this.z; this.v[0] *= s; this.v[1] *= s; this.clamp(); if (Math.hypot(...this.v) < 8) this.v = null; return true; }
    return false;
  }
  bind() {
    const cv = this.cv; let moved = 0, gap = 0, at = 0;
    const spot = (e) => [e.offsetX, e.offsetY];
    cv.addEventListener('pointerdown', (e) => { cv.setPointerCapture(e.pointerId); this.ptr.set(e.pointerId, spot(e)); this.fly = this.v = this.aim = null; if (this.ptr.size === 1) moved = 0; gap = 0; at = e.timeStamp; });
    cv.addEventListener('pointermove', (e) => {
      const p = this.ptr.get(e.pointerId), q = spot(e); if (e.pointerType === 'mouse') this.hover = q; if (!p) return; const dx = q[0] - p[0], dy = q[1] - p[1]; moved += Math.abs(dx) + Math.abs(dy); this.ptr.set(e.pointerId, q);
      if (this.ptr.size === 2) { const [a, b] = [...this.ptr.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); this.x -= dx / 2 / this.z; this.y -= dy / 2 / this.z; if (gap && d) this.zoomTo((this.z * d) / gap, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); gap = d; return; }
      this.x -= dx / this.z; this.y -= dy / this.z; this.clamp(); const dt = Math.max(1, e.timeStamp - at) / 1000, k = Math.min(1, dt * 22); at = e.timeStamp; this.v = [(this.v?.[0] || 0) * (1 - k) + (dx / dt) * k, (this.v?.[1] || 0) * (1 - k) + (dy / dt) * k];
    });
    const up = (e) => {
      const one = this.ptr.size === 1 && this.ptr.has(e.pointerId); this.ptr.delete(e.pointerId); gap = 0; if (!one || calm.matches || e.timeStamp - at > 70 || moved < 9) this.v = null; if (this.v) this.v = this.v.map((n) => clamp(n, -3200, 3200));
      if (one && moved < 9 && e.type === 'pointerup') { const k = this.pick(...spot(e)); if (k) { this.sel = k; this.onPick(k); } }
    };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up); cv.addEventListener('pointerleave', () => { this.hover = null; });
    cv.addEventListener('wheel', (e) => { e.preventDefault(); this.zoom(Math.exp(-clamp(e.deltaY * (e.deltaMode ? 30 : 1), -240, 240) * (e.ctrlKey ? 0.01 : 0.0022)), e.offsetX, e.offsetY); }, { passive: false });
  }
  /** Castles and lairs stand taller than their tile, and far away they are icons, so taps on the picture count too. */
  pick(px, py) {
    const k = this.tile(px, py); if (!this.m) return k; const [x, y] = this.world(px, py), far = this.z < FAR, r = 24 / this.z; let best = null, d = Infinity; if (!far && (this.m.owner(k) || this.m.lair(k))) return k;
    for (const b of this.m.battles || []) { const [a, c] = centerOf(b.tile), dx = Math.abs(x - a), dy = y - c; if (Math.hypot(dx, dy) < Math.max(46, r)) return b.tile; }
    for (const h of [...Object.values(this.m.empires).map((e) => e.home), ...this.dens.map((q) => q.k)]) { if (!h) continue; const [a, b] = centerOf(h), dx = Math.abs(x - a), dy = y - b, e = this.m.empires[this.m.chunks.get(W.chunkOf(h))?.tiles[h]], w = e ? CASTLE[e.tier] : 110, hit = far ? Math.hypot(dx, dy + r * 0.4) < r : dx < w * 0.36 && dy < 30 && dy > -w * 0.42; if (hit && dx + Math.abs(dy) < d) { d = dx + Math.abs(dy); best = h; } }
    return best || k;
  }

  /* ------------------------------------------------------------- drawing */
  draw(t, now) {
    const cv = this.cv, d = Math.min(2, devicePixelRatio || 1), w = this.w, h = this.h, m = this.m; if (!w || !m?.world) return;
    if (cv.width !== Math.round(w * d) || cv.height !== Math.round(h * d)) { cv.width = Math.round(w * d); cv.height = Math.round(h * d); } this.clamp();
    const g = cv.getContext('2d'), z = this.z, L = this.x - w / 2 / z, top = this.y - h / 2 / z; g.setTransform(d, 0, 0, d, 0, 0); this.paintGround(g, d, L, top, now);
    this.ox = Math.round(this.x / TW); this.oy = 2 * Math.round(this.y / TH / 2); const X0 = this.ox * TW, Y0 = this.oy * TH, cx = this.x - X0, cy = this.y - Y0; // the tile everything else is measured from, always in an even row
    g.setTransform(d * z, 0, 0, d * z, (w / 2 - cx * z) * d, (h / 2 - cy * z) * d);
    const at = (x, y) => center(x - this.ox, y - this.oy), seen = (x, y, r) => Math.abs(x - cx) < w / 2 / z + r && Math.abs(y - cy) < h / 2 / z + r; this.at = at;
    const [x0, y0] = tileAt(L, top), [x1, y1] = tileAt(L + w / z, top + h / z), rim = 3 + Math.ceil(1.2 / z); this.dens = this.lairs(x0 - rim, y0 - rim, x1 + rim, y1 + rim);
    const far = z < FAR, land = [], homes = [];
    for (const key of this.view) for (const c of m.chunks.get(key)?.list || []) { const e = m.empires[c.id]; if (!e) continue; const [x, y] = at(c.x, c.y); if (e.home === c.k) { if (seen(x, y, 120 + 60 / z)) homes.push({ e, x, y, ph: phase(c.x, c.y) }); } if (seen(x, y, SIZE * 2)) land.push({ c, e, x, y }); }
    if (z > 0.45) this.grid(g, L, top, clamp((z - 0.45) * 4, 0, 1)); this.land(g, land, far); if (z > 0.2) this.places(g, L, top, t);
    if (z > 0.6) for (const { c, e, x, y } of land) if (e.home !== c.k && (e.tiles < 10 || W.hash(c.x, c.y, 51) < 0.24)) { // wide realms plant a banner here and there
      const s = m.world.spot(c.x, c.y); waveFlag(g, e, x + (s ? 14 : -11), y + 17, s ? 20 : 26, t + phase(c.x, c.y), { pole: 1.35, n: 6 }); }
    if (this.sel) { const [x, y] = at(...W.tileOf(this.sel)); g.beginPath(); hexPath(g, x, y, SIZE - 2); g.fillStyle = 'rgba(255,240,190,.14)'; g.fill(); const k = Math.max(1, 0.5 / z); for (const [lw, a] of [[11, 0.22], [6, 0.4], [2.4, 1]]) { g.strokeStyle = `rgba(255,232,160,${a * (0.78 + Math.sin(t * 4) * 0.22)})`; g.lineWidth = lw * k; g.stroke(); } }
    const named = [], stand = [...homes, ...this.dens.map((q) => { const [x, y] = at(q.x, q.y); return { boss: q.boss, x, y }; }).filter((q) => seen(q.x, q.y, 90 + 60 / z))].sort((a, b) => a.y - b.y);
    for (const { e, boss, x, y, ph } of stand) {
      if (boss) { const b = D.bossById(boss), s = Math.max(108, 50 / z); this.lair(g, b, boss, x, y, t, s / 108); named.push({ n: b.name, lv: null, x, y: y + (s / 108) * 36, kind: 'boss', p: 1e3 }); continue; }
      const mine = e.id === this.mine, ally = this.allies.has(e.id), cw = Math.max(CASTLE[e.tier] || 140, (38 + Math.min(4, e.tier) * 5 + Math.max(0, e.tier - 4) * 2) / z), k = cw / (CASTLE[e.tier] || 140), glow = mine ? '255,206,96' : ally ? rgbOf(ALLY).join() : rgbOf(rimOf(e)).join(); g.save(); g.globalCompositeOperation = 'lighter'; if (mine || ally || far) { g.globalAlpha = (far ? 0.62 : 0.3) + Math.sin(t * 2) * 0.07; g.drawImage(puff(glow), x - cw * 0.78, y - cw * 0.56, cw * 1.56, cw * 1.1); } g.restore();
      drawKeep(g, { tier: e.tier, fort: e.fort, castle: e.castle, flag: e, ruin: e.destroyed, scars: e.scars }, x, y + 32 * k * (far ? 0.55 : 1), cw, { t: t + ph, flagW: Math.max(cw * 0.25, 21 / z) }); named.push({ n: e.name, lv: e.level, x, y: y + (far ? 21 : 34) * k, kind: mine ? 'mine' : ally ? 'ally' : '', p: mine ? 1e4 : ally ? 5e3 : e.level });
    }
    for (const b of this.m.battles || []) {
      const [bx, by] = at(b.x, b.y);
      if (!seen(bx, by, 100 + 60 / z)) continue;
      const s = Math.max(1, 0.55 / z), pulse = 0.5 + 0.5 * Math.sin(t * 5);
      g.save(); g.translate(bx, by);
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = 0.38 + pulse * 0.28; g.drawImage(puff('255,82,102'), -56 * s, -44 * s, 112 * s, 88 * s);
      g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
      g.strokeStyle = `rgba(255,210,96,${0.65 + pulse * 0.3})`; g.lineWidth = 3 * s; g.beginPath(); g.ellipse(0, 6 * s, 34 * s, 16 * s, 0, 0, TAU); g.stroke();
      const u0 = b.units?.find((u) => u.t === 0)?.u || 'vowblade', u1 = b.units?.find((u) => u.t === 1)?.u || 'reedbow';
      const lunge = Math.sin(t * 6.5) * 4.5 * s, us = 38 * s;
      drawUnit(g, u0, -14 * s + lunge, 10 * s, us, { t, facingX: 1 });
      drawUnit(g, u1, 14 * s - lunge, 10 * s, us, { t: t + 0.4, facingX: -1 });
      if (pulse > 0.65) { g.fillStyle = '#fff3b0'; g.beginPath(); g.arc(0, -4 * s, (4 + pulse * 3) * s, 0, TAU); g.fill(); }
      g.restore();
      named.push({ n: `⚔ LIVE · R${b.round || 1}`, lv: null, x: bx, y: by + 26 * s, kind: 'boss', p: 2e4 });
    }
    this.frontier(g, t, seen);
    this.plates(g, named); this.clouds(g, d, w, h, t);
    if (now - this.asked > 160) { this.asked = now; this.onNeed(this.view); this.look(); if (this.mini?.clientWidth) this.drawMini(t); }
  }
  /** Copy the finished pictures into place. Edges land on whole device pixels, so no seam can show. */
  paintGround(g, d, L, top, now) {
    const G = this.ground, z = this.z, w = this.w, h = this.h, X = (v) => Math.round((v - L) * z * d) / d, Y = (v) => Math.round((v - top) * z * d) / d;
    const span = (n) => [Math.floor(L / (CW * n)), Math.floor((L + w / z) / (CW * n)), Math.floor(top / (CH * n)), Math.floor((top + h / z) / (CH * n))], each = (n, f) => { const [a, b, c, e] = span(n); for (let y = c; y <= e; y++) for (let x = a; x <= b; x++) f(x, y); }, off = (x, y, n) => Math.hypot((x + 0.5) * CW * n - this.x, (y + 0.5) * CH * n - this.y);
    const [x0, x1, y0, y1] = span(1), n = (x1 - x0 + 1) * (y1 - y0 + 1), wide = n > 42 || z * d < 0.13 * Math.min(d, 1.4), lv = wide ? 0 : G.level(z * d), S = wide ? FAR_SPAN : 1, got = [];
    G.begin(); this.view = []; each(1, (x, y) => this.view.push(W.chunkKey(x, y))); each(S, (x, y) => got.push([x, y, G.chunk(x, y, lv, now, off(x, y, S))])); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = wide ? 'high' : 'medium';
    const put = (c, x, y, n) => { const a = X(x * CW * n), b = Y(y * CH * n); g.drawImage(c, a, b, X((x + 1) * CW * n) - a, Y((y + 1) * CH * n) - b); };
    if (got.some(([, , c]) => !c || c.a < 1)) { const q = (SKETCH * STRIDE) / W.CHUNK; g.fillStyle = '#174a78'; g.fillRect(0, 0, w, h); each(q, (x, y) => { const c = G.sketch(x, y, off(x, y, q)); if (c) put(c, x, y, q); }); }
    for (const [x, y, c] of got) if (c) { g.globalAlpha = c.a; put(c.c, x, y, S); } g.globalAlpha = 1;
    if (!wide && !G.queue.length && got.length < 16) for (let cy = y0 - 1; cy <= y1 + 1; cy++) for (let cx = x0 - 1; cx <= x1 + 1; cx++) if (cx < x0 || cx > x1 || cy < y0 || cy > y1) G.want(cx, cy, lv);
    if (this.mini?.clientWidth) this.miniWish(); G.pump(now, this.ptr.size || this.v || this.fly ? 5 : 9);
  }
  /** Named lairs and wild ones in a rectangle of tiles, as { k, x, y, boss }. */
  lairs(x0, y0, x1, y1) { const o = this.m.world.lairsIn(x0, y0, x1, y1).slice(); for (const [k, boss] of Object.entries(this.m.lairs)) { const [x, y] = W.tileOf(k); if (x >= x0 && x <= x1 && y >= y0 && y <= y1) o.push({ k, x, y, boss }); } return o; }
  /** Visit every tile on screen. */
  tiles(L, top, f, pad = 1) { const z = this.z, y0 = Math.floor(top / TH) - pad, y1 = Math.ceil((top + this.h / z) / TH) + pad, x0 = Math.floor(L / TW) - 1 - pad, x1 = Math.ceil((L + this.w / z) / TW) + pad; for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) f(x, y, ...this.at(x, y)); }
  grid(g, L, top, a) { const w = this.m.world; g.beginPath(); this.tiles(L, top, (x, y, X, Y) => { if (w.solid(x, y)) hexPath(g, X, Y, SIZE - 1); }); g.globalAlpha = a; g.strokeStyle = 'rgba(8,18,34,.2)'; g.lineWidth = 2.6; g.stroke(); g.strokeStyle = 'rgba(255,250,230,.2)'; g.lineWidth = 1; g.stroke(); g.globalAlpha = 1; }
  /** Colour washes and glowing borders, for claimed land only. */
  land(g, vis, far) {
    const own = new Map(), m = this.m, k = Math.max(1, 0.5 / this.z), own_ = (x, y) => { const q = W.tileKey(x, y); return m.chunks.get(W.chunkOf(q))?.tiles[q]; }; for (const v of vis) (own.get(v.c.id) || own.set(v.c.id, []).get(v.c.id)).push(v); g.lineCap = g.lineJoin = 'round';
    for (const [id, list] of own) {
      const o = m.empires[id], ally = this.allies.has(id), atk = !ally && id !== this.mine && this.attackable?.has(id), rim = id === this.mine ? '#ffd65c' : ally ? ALLY : rimOf(o);
      g.beginPath(); for (const { x, y } of list) hexPath(g, x, y, SIZE); g.fillStyle = far || ally ? rim : o.c1; g.globalAlpha = far ? 0.55 : 0.32; g.fill();
      if (atk) { g.fillStyle = '#ff5247'; g.globalAlpha = far ? 0.22 : 0.16; g.fill(); } g.beginPath();
      for (const { c, x, y } of list) { if (c.v !== m.version) { c.v = m.version; c.edge = 0; W.STEPS[c.y & 1].forEach(([a, b], i) => { if (own_(c.x + a, c.y + b) !== id) c.edge |= 1 << i; }); } const s = SIZE - (far ? 0 : 3.5); for (let i = 0; i < 6; i++) if (c.edge & (1 << i)) { g.moveTo(x + CORNER[i][0] * s, y + CORNER[i][1] * s); g.lineTo(x + CORNER[i + 1][0] * s, y + CORNER[i + 1][1] * s); } }
      for (const [c, lw, a] of [['#0a0f1c', 7.5, 0.5], [atk ? '#ff6352' : rim, far ? 15 : 12, atk ? 0.42 : far ? 0.4 : 0.26], [rim, 4.4, 1], [atk ? '#ffd8b0' : '#fffbe8', 1.3, 0.75]]) { g.strokeStyle = c; g.lineWidth = lw * k; g.globalAlpha = a; g.stroke(); } if (ally) { g.setLineDash([9 * k, 11 * k]); g.strokeStyle = '#06382c'; g.lineWidth = 2.6 * k; g.stroke(); g.setLineDash([]); } else if (atk) { g.setLineDash([7 * k, 9 * k]); g.strokeStyle = '#ff4b3e'; g.lineWidth = 2.2 * k; g.globalAlpha = 0.85; g.stroke(); g.setLineDash([]); } g.globalAlpha = 1;
    }
  }
  /** Neutral villages and resource spots. */
  places(g, L, top, t) {
    const w = this.m.world, z = this.z, house = img('/assets/biomes/village.png'), cot = house.ok && sized(house, 'village', 104 * z * Math.min(2, devicePixelRatio || 1)), soft = clamp((z - 0.2) * 9, 0, 1), badge = clamp((z - 0.38) * 7, 0, 1), homes = this.m;
    this.tiles(L, top, (x, y, X, Y) => {
      const s = w.spot(x, y); if (!s) return; const k = W.tileKey(x, y), e = homes.owner(k); if (e?.home === k || this.m.lair(k)) return;
      if (s === 'village') { if (!cot) return; const q = 104; g.globalAlpha = soft * 0.6; g.drawImage(puff('16,18,8'), X - 54, Y - 14, 108, 52); g.globalAlpha = soft; g.drawImage(cot, X - q / 2, Y - q * 0.6, q, q); g.globalAlpha = 1; return; }
      if (!badge) return; const i = img(`/assets/icons/${W.SPOTS[s].icon}.png`), q = Math.max(30, 19 / z), b = Math.sin(t * 1.6 + phase(x, y)) * 1.2; if (!i.ok) return; g.globalAlpha = badge * 0.62; g.drawImage(puff('8,12,22'), X - q * 0.85, Y - q * 0.55, q * 1.7, q * 1.5); g.globalAlpha = badge; g.beginPath(); g.arc(X, Y + 3, q * 0.6, 0, TAU); g.fillStyle = 'rgba(18,24,40,.55)'; g.fill(); g.strokeStyle = '#e6b65c'; g.lineWidth = 1.8; g.stroke(); g.drawImage(i, X - q / 2, Y + 3 - q / 2 + b * 0.4, q, q); g.globalAlpha = 1;
    }, 2);
  }
  lair(g, b, id, x, y, t, k) {
    const i = img(look(id).src), p = 0.5 + Math.sin(t * 2.2) * 0.5; g.save(); g.translate(x, y + 20); g.scale(k, k); g.save(); g.scale(1, 0.46); g.globalAlpha = 0.85; g.drawImage(puff('14,6,14'), -66, -66, 132, 132);
    g.globalCompositeOperation = 'lighter'; g.strokeStyle = b.color; for (const [r, lw, a] of [[46, 13, 0.16 + p * 0.14], [46, 5, 0.6], [35, 2, 0.5]]) { g.globalAlpha = a; g.lineWidth = lw; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.stroke(); } g.globalAlpha = 0.9; g.lineWidth = 4; g.setLineDash([5, 13]); g.rotate(t * 0.4); g.beginPath(); g.arc(0, 0, 53, 0, TAU); g.stroke(); g.restore();
    if (i.ok) { const s = 108, o = Math.sin(t * 1.7) * 1.6; g.imageSmoothingQuality = 'high'; g.drawImage(i, -s / 2, 6 - s + o, s, s - o); }
    g.globalCompositeOperation = 'lighter'; g.fillStyle = b.color; for (let n = 0; n < 6; n++) { const q = (t * 0.35 + n / 6) % 1, a = n * 2.1 + t * 0.4; g.globalAlpha = Math.sin(q * Math.PI) * 0.9; g.beginPath(); g.arc(Math.cos(a) * 40, -q * 74, 1.8, 0, TAU); g.fill(); } g.restore();
  }
  /** Points along the border where ring `n` ends, as [x, y] in world pixels from the centre of the world, for the part within `H` pixels of the camera. */
  arc(n, H, step) { const r = W.openRadius(n) * TW, x = this.x - ROOT[0], y = this.y - ROOT[1], a0 = Math.atan2(y, x), half = Math.min(Math.PI, (2.2 * H) / r), c = Math.max(8, Math.min(220, Math.ceil((2 * half * r) / step))); return Array.from({ length: c + 1 }, (_, i) => { const a = a0 - half + (2 * half * i) / c; return [Math.cos(a) * r, Math.sin(a) * r]; }); }
  /** The ring borders within `H` pixels of the camera, by the last season that ends there. Borders that are already open are left out. */
  borders(H) { const D = Math.hypot(this.x - ROOT[0], this.y - ROOT[1]), at = (d) => (d / TW - W.HEART) / W.RING + 1, o = []; for (let n = Math.max(this.m.season.n, Math.ceil(at(D - H))); n <= at(D + H) && o.length < 12; n++) o.push(n); return o; }
  /** Golden lines where the next frontier rings begin, with banners that say when each one opens. */
  frontier(g, t, seen) {
    const z = this.z, H = Math.hypot(this.w, this.h) / 2 / z, dx = ROOT[0] - this.ox * TW, dy = ROOT[1] - this.oy * TH, k = Math.max(1, 0.55 / z), flags = []; g.lineCap = g.lineJoin = 'round';
    for (const n of this.borders(H)) {
      const next = n === this.m.season.n, r = W.openRadius(n) * TW; g.beginPath(); this.arc(n, H, 26 / z).forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](x + dx, y + dy));
      for (const [c, lw, a] of next ? [['#2a1804', 13, 0.45], ['#ffc64a', 22, 0.16 + Math.sin(t * 2) * 0.04], ['#ffd978', 5, 0.95], ['#fffbe0', 1.5, 0.9]] : [['#2a1804', 8, 0.3], ['#ffd978', 3, 0.7]]) { g.strokeStyle = c; g.lineWidth = lw * k; g.globalAlpha = a; if (!next) g.setLineDash([16 * k, 14 * k]); g.stroke(); } g.setLineDash([]); g.globalAlpha = 1;
      const c = Math.max(3, Math.round((Math.PI * 2 * r * 2 ** Math.round(Math.log2(z))) / 620)), a0 = Math.round((Math.atan2(this.y - ROOT[1], this.x - ROOT[0]) / (Math.PI * 2)) * c); // banners stand still while you pan
      for (let i = Math.max(-6, -Math.floor(c / 2)); i <= Math.min(6, Math.ceil(c / 2) - 1); i++) { const a = ((a0 + i) / c) * Math.PI * 2, x = Math.cos(a) * r + dx, y = Math.sin(a) * r + dy; if (seen(x, y, 120 / z)) flags.push([n + 1, x, y, mod(a0 + i, c)]); }
    }
    for (const [n, x, y, i] of flags) this.veil(g, n, x, y, t + i);
  }
  /** The golden lock banner on the border of a ring that has not opened yet. */
  veil(g, n, x, y, t) {
    const k = clamp(Math.sqrt(this.z / 0.16), 0.72, 1.25) / this.z; g.save(); g.translate(x, y + Math.sin(t * 1.3) * 2 / this.z); g.scale(k, k); g.globalAlpha = 0.55; g.drawImage(puff('60,36,6'), -105, -38, 210, 84); g.globalAlpha = 1; g.font = '700 13px Grenze,Georgia,serif';
    const s = `Ring ${n} opens in Season ${n}`, w = g.measureText(s).width + 48, B = g.createLinearGradient(0, -15, 0, 15); B.addColorStop(0, '#8a6420'); B.addColorStop(1, '#3b2708'); g.beginPath(); g.moveTo(-w / 2 - 10, -15); g.lineTo(w / 2 + 10, -15); g.lineTo(w / 2 + 2, 0); g.lineTo(w / 2 + 10, 15); g.lineTo(-w / 2 - 10, 15); g.lineTo(-w / 2 - 2, 0); g.closePath(); g.fillStyle = B; g.fill(); g.strokeStyle = '#ffe3a0'; g.lineWidth = 1.5; g.stroke();
    g.fillStyle = '#ffe9b8'; g.textBaseline = 'middle'; g.textAlign = 'left'; g.fillText(s, -w / 2 + 31, 1); g.translate(-w / 2 + 6, -9.5); g.scale(0.78, 0.78); g.fill(LOCK, 'evenodd'); g.restore();
  }
  /** Nameplates hold a readable size at any zoom. From far away, lesser names give way instead of piling up. */
  plates(g, list) {
    const z = this.z, far = z < FAR, px = far ? 11.5 : clamp(14 * Math.sqrt(z), 11.5, 19), k = px / 14 / z, taken = []; g.font = '700 14px Grenze,Georgia,serif'; list.sort((a, b) => b.p - a.p);
    for (const q of list) {
      const s = q.n.length > 20 && z < 0.8 ? `${q.n.slice(0, 18)}…` : q.n, L = q.lv == null ? '' : far ? `${q.lv}` : `Lv ${q.lv}`, lw = L ? g.measureText(L).width + 12 : 0, tw = g.measureText(s).width + 18 + lw, b = [q.x - (tw * k) / 2 - 2 / z, q.y - 2 / z, q.x + (tw * k) / 2 + 2 / z, q.y + 24 * k];
      if (z < 0.5 && taken.some((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1])) continue; taken.push(b); this.plate(g, s, L, lw, tw, q.x, q.y, k, q.kind);
    }
  }
  plate(g, s, L, lw, w, x, y, k, kind) {
    const boss = kind === 'boss', mine = kind === 'mine', ally = kind === 'ally', x0 = -w / 2, h = 21; g.save(); g.translate(x, y); g.scale(k, k); g.textBaseline = 'middle'; g.beginPath(); g.roundRect(x0 - 1.5, -1, w + 3, h + 4, 7); g.fillStyle = 'rgba(0,0,0,.45)'; g.fill();
    const B = g.createLinearGradient(0, 0, 0, h); for (const [q, c] of boss ? [[0, '#5a1424'], [1, '#22070f']] : mine ? [[0, '#6b4a14'], [1, '#2b1b06']] : ally ? [[0, '#0f6650'], [1, '#05261e']] : [[0, '#3a301f'], [1, '#14110d']]) B.addColorStop(q, c); g.beginPath(); g.roundRect(x0, 0, w, h, 6); g.fillStyle = B; g.fill();
    if (L) { g.save(); g.clip(); const G = g.createLinearGradient(0, 0, 0, h); G.addColorStop(0, '#ffe29a'); G.addColorStop(1, '#b97a24'); g.fillStyle = G; g.fillRect(x0 + w - lw, 0, lw, h); g.restore(); }
    const R = g.createLinearGradient(0, 0, 0, h); R.addColorStop(0, boss ? '#ff9aa4' : '#ffe6a6'); R.addColorStop(1, boss ? '#8f2236' : '#93601c'); g.strokeStyle = R; g.lineWidth = 1.6; g.beginPath(); g.roundRect(x0, 0, w, h, 6); g.stroke();
    g.textAlign = 'left'; g.fillStyle = boss ? '#ffd9dc' : mine ? '#fff0c2' : ally ? '#d5fff2' : '#f4ead2'; g.fillText(s, x0 + 9, h / 2 + 1); if (L) { g.textAlign = 'center'; g.fillStyle = '#2a1804'; g.fillText(L, x0 + w - lw / 2, h / 2 + 1); } g.restore();
  }
  clouds(g, d, w, h, t) {
    g.setTransform(d, 0, 0, d, 0, 0); t = calm.matches ? 0 : t; for (let i = 0; i < 4; i++) { const r = 190 + i * 42, span = w + r * 3, x = ((((i * 0.31 + t * 0.003 * (1 + i * 0.25)) * span - this.x * 0.03) % span) + span) % span - r * 1.5, y = mod(((i * 0.61 + 0.12) % 1) * h * 1.1 - this.y * 0.008 + r, h + r * 2) - r; g.globalAlpha = 0.1; g.drawImage(puff('12,24,44'), x - r + 30, y - r * 0.3 + 90, r * 2, r * 0.7); g.globalAlpha = 0.13; g.drawImage(puff('255,255,255'), x - r, y - r * 0.32, r * 2, r * 0.64); g.drawImage(puff('255,255,255'), x - r * 0.3, y - r * 0.42, r * 1.3, r * 0.6); } g.globalAlpha = 1;
    if (this.shade?.w !== w || this.shade.h !== h) { const V = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.45, w / 2, h / 2, Math.max(w, h) * 0.74); V.addColorStop(0, 'rgba(8,14,28,0)'); V.addColorStop(1, 'rgba(8,14,28,.42)'); this.shade = { w, h, V }; } g.fillStyle = this.shade.V; g.fillRect(0, 0, w, h);
  }

  /* ------------------------------------------------- readout and minimap */
  look() { const k = (this.hover && !this.ptr.size && this.tile(...this.hover)) || this.tile(this.w / 2, this.h / 2); if (k && k !== this.looked) { this.looked = k; this.onLook(k, this.m.world.info(k)); } }
  /** The minimap shows the land around the camera: at least MINI_TILES across, and always more than the big map does. Returns its scale and the edges of what it covers. */
  miniBox() { const w = this.mini.clientWidth, h = this.mini.clientHeight, [x, y] = this.held || [this.x, this.y], k = w / Math.max(MINI_TILES * TW, (this.w / this.z) * 2.1, ((this.h / this.z) * 1.5 * w) / h); return { w, h, k, x, y, L: x - w / 2 / k, T: y - h / 2 / k }; }
  /** Ask for the sketches under the minimap, and hand back those that are ready. */
  miniWish() { const { w, h, k, L, T, x, y } = this.miniBox(), sw = SKETCH * STRIDE * TW, sh = SKETCH * STRIDE * TH, o = []; for (let j = Math.floor(T / sh); j * sh < T + h / k; j++) for (let i = Math.floor(L / sw); i * sw < L + w / k; i++) { const c = this.ground.sketch(i, j, 1e7 + Math.hypot((i + 0.5) * sw - x, (j + 0.5) * sh - y)); if (c) o.push([c, i * sw, j * sh, sw, sh]); } return o; }
  bindMini() {
    const c = this.mini; let on = false; const jump = (e) => { const r = c.getBoundingClientRect(), b = this.miniBox(); this.fly = this.v = this.aim = null; this.x = b.x + (clamp(e.clientX - r.left, 0, r.width) - r.width / 2) / b.k; this.y = b.y + (clamp(e.clientY - r.top, 0, r.height) - r.height / 2) / b.k; this.clamp(); this.asked = 0; };
    c.addEventListener('pointerdown', (e) => { on = true; this.held = [this.x, this.y]; c.setPointerCapture(e.pointerId); jump(e); }); c.addEventListener('pointermove', (e) => { if (on) jump(e); }); for (const n of ['pointerup', 'pointercancel']) c.addEventListener(n, () => { on = false; this.held = null; this.asked = 0; }); // the picture holds still while a finger is on it
  }
  drawMini(t) {
    const c = this.mini, m = this.m, d = Math.min(2, devicePixelRatio || 1), B = this.miniBox(), { w, h, k, L, T } = B, W_ = Math.round(w * d), H_ = Math.round(h * d); if (c.width !== W_ || c.height !== H_) { c.width = W_; c.height = H_; }
    const g = c.getContext('2d'), X = (x) => (x - L) * k, Y = (y) => (y - T) * k, R = (v) => Math.round(v * d) / d, inside = (x, y, r = 4) => x > -r && y > -r && x < w + r && y < h + r; g.setTransform(d, 0, 0, d, 0, 0); g.fillStyle = '#174a78'; g.fillRect(0, 0, w, h); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    for (const [p, x, y, sw, sh] of this.miniWish()) { const a = R(X(x)), b = R(Y(y)); g.drawImage(p, a, b, R(X(x + sw)) - a, R(Y(y + sh)) - b); } g.lineWidth = 1;
    const H = Math.hypot(w, h) / 2 / k + Math.hypot(this.x - B.x, this.y - B.y); for (const n of this.borders(H)) { g.beginPath(); this.arc(n, H, 5 / k).forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](X(x + ROOT[0]), Y(y + ROOT[1]))); g.strokeStyle = 'rgba(30,16,2,.7)'; g.lineWidth = 3; g.stroke(); g.strokeStyle = '#ffd978'; g.lineWidth = n === m.season.n ? 1.6 : 0.8; g.stroke(); } g.lineWidth = 1;
    const a = tileAt(L, T), b = tileAt(L + w / k, T + h / k); for (const q of this.lairs(...a, ...b)) { const [x, y] = center(q.x, q.y); g.save(); g.translate(X(x), Y(y)); g.rotate(Math.PI / 4); g.fillStyle = D.bossById(q.boss).color; g.strokeStyle = '#2a0610'; g.fillRect(-2.6, -2.6, 5.2, 5.2); g.strokeRect(-2.6, -2.6, 5.2, 5.2); g.restore(); }
    for (const e of Object.values(m.empires)) if (e.home && e.id !== this.mine) { const [x, y] = centerOf(e.home); if (!inside(X(x), Y(y))) continue; g.beginPath(); g.arc(X(x), Y(y), 2.7, 0, TAU); g.fillStyle = this.allies.has(e.id) ? ALLY : rimOf(e); g.fill(); g.strokeStyle = '#0a0f1c'; g.stroke(); }
    const vw = (this.w / this.z) * k, vh = (this.h / this.z) * k, x = X(this.x) - vw / 2, y = Y(this.y) - vh / 2; g.strokeStyle = 'rgba(0,0,0,.6)'; g.lineWidth = 3; g.strokeRect(x, y, vw, vh); g.strokeStyle = '#ffe9b0'; g.lineWidth = 1.5; g.strokeRect(x, y, vw, vh);
    const home = m.empires[this.mine]?.home; if (!home) return; const [p, q] = centerOf(home), hx = X(p), hy = Y(q); g.save(); g.fillStyle = '#ff4056'; g.strokeStyle = '#3a0a14'; g.lineWidth = 2;
    if (inside(hx, hy, 0)) { g.translate(hx, hy); const s = 0.62 + Math.sin(t * 3) * 0.04; g.scale(s, s); g.fill(PIN); g.stroke(PIN); g.fillStyle = '#ffe7a6'; g.beginPath(); g.arc(0, -17, 3.4, 0, TAU); g.fill(); } // off the edge, an arrow points the way home
    else { const u = hx - w / 2, v = hy - h / 2, f = Math.min((w / 2 - 10) / Math.abs(u || 1e-9), (h / 2 - 10) / Math.abs(v || 1e-9)); g.translate(w / 2 + u * f, h / 2 + v * f); g.rotate(Math.atan2(v, u)); g.beginPath(); g.moveTo(8, 0); g.lineTo(-5, -6); g.lineTo(-2, 0); g.lineTo(-5, 6); g.closePath(); g.stroke(); g.fill(); } g.restore();
  }
}
