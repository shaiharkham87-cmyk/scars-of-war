// The tactical battlefield: layout, painted ground, weather, and unit/effect drawing. No rules live here.
import * as D from '../shared/data.js';
import { drawUnit, look, img, relief, facingToView, stepTurn } from './art.js';
import { drawKeep, waveFlag, puff, woundAt, Collapse, keepFrame } from './bases.js';
import { COLLAPSE } from './anim.js';
import { Sky } from './weather.js';

const TAU = Math.PI * 2, ARENA = '/assets/maps/battle_arena.webp', TOWN2 = '/assets/bases/tier2.webp';
const ROCKS = [[573, 162, 28, 22], [574, 201, 30, 26], [584, 272, 26, 20], [567, 327, 28, 22], [690, 252, 30, 26]]; // single boulders on the painted bank
export const TEAM = { ally: '#4f9bff', foe: '#ff5266' };
// The painted valley, regraded for each boss arena: ground colour, river colour, and a light or dark wash.
const THEMES = {
  vale: null,
  mire: { land: '#5d7a2a', a: 0.55, water: '#6f8f1f', wash: ['multiply', '#a9b583', 0.8] },
  glacier: { land: '#9cc8ea', a: 0.9, water: '#3fb4e8', wash: ['screen', '#8fb4d4', 0.62] },
  forge: { land: '#7a3a26', a: 0.8, water: '#ff6a10', lava: true, wash: ['multiply', '#8d6a66', 0.9] },
  crypt: { land: '#6d5aa8', a: 0.75, water: '#8a4dff', wash: ['multiply', '#9488b8', 0.85] },
  void: { land: '#5a2f8a', a: 0.85, water: '#9a35c8', wash: ['multiply', '#6f5f94', 0.95] },
};

// World-map biome palettes: ground colour, river colour, wash, and static terrain props painted once per layout.
const BIOME_THEMES = {
  grass:    { land: '#6f9a35', a: 0.22, water: '#3a90c8', wash: ['multiply', '#e8f0d8', 0.22], bg: '#33401f', prop: 'grass' },
  forest:   { land: '#254a22', a: 0.58, water: '#2a6f78', wash: ['multiply', '#7fa07c', 0.55], bg: '#1e331c', prop: 'forest' },
  hills:    { land: '#9a8438', a: 0.48, water: '#4d88a8', wash: ['multiply', '#d6c696', 0.45], bg: '#4e4620', prop: 'hills' },
  mountain: { land: '#6e7278', a: 0.72, water: '#4f7fa8', wash: ['multiply', '#a8b0bc', 0.65], bg: '#3b3e45', prop: 'mountain' },
  desert:   { land: '#dfb05c', a: 0.82, water: '#3bb5a8', wash: ['soft-light', '#ffd88a', 0.55], bg: '#7a5c2a', prop: 'desert' },
  swamp:    { land: '#4e5428', a: 0.72, water: '#566d24', wash: ['multiply', '#8a8e62', 0.72], bg: '#2c3018', prop: 'swamp' },
  coast:    { land: '#c8be8e', a: 0.52, water: '#2ec4b6', wash: ['screen', '#9de8e0', 0.28], bg: '#2f6a6c', prop: 'coast' },
  snow:     { land: '#d7e6f5', a: 0.88, water: '#62b8e8', wash: ['screen', '#c6ddf2', 0.58], bg: '#7893ac', prop: 'snow' },
};
function propHash(n) { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
function drawBiomeProps(g, biome, w, h, rx, ry, rw, rh, ox, oy, cw, ch, tall, seed = 1) {
  if (!biome) return;
  g.save();
  const edgeSpots = [];
  const count = 18;
  for (let i = 0; i < count; i++) {
    const r1 = propHash(seed + i * 3 + 1), r2 = propHash(seed + i * 3 + 2), r3 = propHash(seed + i * 3 + 3);
    const x = r1 * w;
    const topBand = i % 2 === 0;
    const y = topBand ? Math.max(10, oy * (0.18 + r2 * 0.65)) : Math.min(h - 10, oy + ch * (tall ? D.COLS : D.ROWS) + Math.max(12, (h - (oy + ch * (tall ? D.COLS : D.ROWS))) * (0.2 + r2 * 0.65)));
    if (x > rx - 14 && x < rx + rw + 14 && !tall) continue;
    edgeSpots.push([x, y, 0.7 + r3 * 0.65]);
  }
  for (const [x, y, s] of edgeSpots) {
    if (biome === 'forest') {
      g.fillStyle = 'rgba(10,24,12,.45)'; g.beginPath(); g.ellipse(x, y + 8 * s, 18 * s, 7 * s, 0, 0, TAU); g.fill();
      g.fillStyle = '#1f4420'; g.beginPath(); g.arc(x, y - 4 * s, 15 * s, 0, TAU); g.fill();
      g.fillStyle = '#2f612d'; g.beginPath(); g.arc(x - 4 * s, y - 8 * s, 10 * s, 0, TAU); g.fill();
    } else if (biome === 'desert') {
      g.fillStyle = 'rgba(110,74,24,.32)'; g.beginPath(); g.ellipse(x, y + 4 * s, 26 * s, 7 * s, 0, 0, TAU); g.fill();
      g.fillStyle = '#c89242'; g.beginPath(); g.ellipse(x, y, 22 * s, 8 * s, 0, 0, TAU); g.fill();
      if (s > 1.05) { g.fillStyle = '#3d7a42'; g.fillRect(x - 2.5 * s, y - 16 * s, 5 * s, 16 * s); g.fillRect(x - 8 * s, y - 11 * s, 6 * s, 3.5 * s); g.fillRect(x + 2 * s, y - 9 * s, 6 * s, 3.5 * s); }
    } else if (biome === 'mountain' || biome === 'hills') {
      g.fillStyle = biome === 'mountain' ? '#4a4e58' : '#7b7148';
      g.beginPath(); g.moveTo(x - 18 * s, y + 6 * s); g.lineTo(x - 4 * s, y - 14 * s); g.lineTo(x + 12 * s, y - 4 * s); g.lineTo(x + 20 * s, y + 6 * s); g.closePath(); g.fill();
      g.fillStyle = biome === 'mountain' ? '#d8e4f0' : '#a89a5c';
      g.beginPath(); g.moveTo(x - 4 * s, y - 14 * s); g.lineTo(x - 9 * s, y - 5 * s); g.lineTo(x + 3 * s, y - 6 * s); g.closePath(); g.fill();
    } else if (biome === 'swamp') {
      g.fillStyle = 'rgba(28,38,14,.55)'; g.beginPath(); g.ellipse(x, y + 3 * s, 16 * s, 6 * s, 0, 0, TAU); g.fill();
      g.strokeStyle = '#3d3320'; g.lineWidth = 3 * s; g.beginPath(); g.moveTo(x, y + 4 * s); g.lineTo(x - 3 * s, y - 12 * s); g.moveTo(x - 2 * s, y - 6 * s); g.lineTo(x + 6 * s, y - 11 * s); g.stroke();
      g.fillStyle = '#4c6e2a'; g.beginPath(); g.ellipse(x + 10 * s, y + 2 * s, 6 * s, 3 * s, 0, 0, TAU); g.fill();
    } else if (biome === 'coast') {
      g.fillStyle = 'rgba(240,226,184,.5)'; g.beginPath(); g.ellipse(x, y + 2 * s, 20 * s, 7 * s, 0, 0, TAU); g.fill();
      g.fillStyle = '#7e898c'; g.beginPath(); g.ellipse(x + 5 * s, y - 1 * s, 9 * s, 5 * s, 0, 0, TAU); g.fill();
    } else if (biome === 'snow') {
      g.fillStyle = 'rgba(130,165,200,.4)'; g.beginPath(); g.ellipse(x, y + 6 * s, 18 * s, 6 * s, 0, 0, TAU); g.fill();
      g.fillStyle = '#eef6ff'; g.beginPath(); g.moveTo(x, y - 18 * s); g.lineTo(x - 11 * s, y + 4 * s); g.lineTo(x + 11 * s, y + 4 * s); g.closePath(); g.fill();
      g.fillStyle = '#9fc5e8'; g.beginPath(); g.moveTo(x, y - 18 * s); g.lineTo(x + 11 * s, y + 4 * s); g.lineTo(x + 1 * s, y + 4 * s); g.closePath(); g.fill();
    } else {
      g.fillStyle = '#53802a'; g.beginPath(); g.ellipse(x, y, 10 * s, 4 * s, 0, 0, TAU); g.fill();
      g.fillStyle = '#f2d96b'; g.beginPath(); g.arc(x - 3 * s, y - 2 * s, 2 * s, 0, TAU); g.arc(x + 4 * s, y - 1 * s, 1.8 * s, 0, TAU); g.fill();
    }
  }
  g.restore();
}

export class Board {
  constructor(cv, { team, boss, weather, location = null }) {
    Object.assign(this, { cv, g: cv.getContext('2d'), team, boss, weather, location });
    this.biome = location?.biome || 'grass';
    this.theme = boss ? (THEMES[D.bossById(boss).arena] || null) : (BIOME_THEMES[this.biome] || null);
    this.sky = new Sky(weather.id); img(ARENA); img(TOWN2);
  }
  layout() {
    const d = Math.min(2, devicePixelRatio || 1), w = this.cv.clientWidth, h = this.cv.clientHeight;
    if (!w || !h) return false;
    const art = !!img(ARENA).ok + !!img(TOWN2).ok; if (w === this.w && h === this.h && d === this.d) { if (art !== this.art) { this.art = art; this.paint(); } return true; } this.art = art;
    Object.assign(this, { w, h, d }); this.cv.width = Math.round(w * d); this.cv.height = Math.round(h * d);
    this.tall = h > w * (w <= 620 ? 0.72 : 1.02); // on a phone the field stays upright when the order buttons take some of its height
    if (this.tall) { this.cw = Math.min(w / 5.35, h / 9); this.ch = Math.min(this.cw * 0.92, h / (D.COLS + 3.7)); this.ox = (w - this.cw * 5) / 2; this.oy = (h - this.ch * D.COLS) * 0.56; } else {
      this.cw = Math.min(w / (D.COLS + 4), (h / 5.9) * 1.25); this.ch = Math.min(this.cw * 0.9, h / 5.95); this.ox = (w - this.cw * D.COLS) / 2; this.oy = h - this.ch * 5 - Math.max(6, (h - this.ch * 5.8) / 2);
    }
    this.size = Math.min(this.cw * 1.16, this.ch * 1.36);
    this.paint(); return true;
  }
  /** Centre of a tile. You always see your own base on the left, or at the bottom on a tall screen. */
  pos(c, r) { const k = this.team ? D.COLS - 1 - c : c; return this.tall ? [this.ox + (r + 0.5) * this.cw, this.oy + (D.COLS - 0.5 - k) * this.ch] : [this.ox + (k + 0.5) * this.cw, this.oy + (r + 0.5) * this.ch]; }
  tile(x, y) {
    let c, r;
    if (this.tall) { r = Math.floor((x - this.ox) / this.cw); c = D.COLS - 1 - Math.floor((y - this.oy) / this.ch); } else { c = Math.floor((x - this.ox) / this.cw); r = Math.floor((y - this.oy) / this.ch); }
    if (c < 0 || r < 0 || c >= D.COLS || r >= D.ROWS) return null;
    return [this.team ? D.COLS - 1 - c : c, r];
  }
  basePos(team) { const mine = team === this.team; if (this.tall) return [this.w / 2, mine ? Math.min(this.h - 20, this.oy + this.ch * (D.COLS + 1.3)) : this.oy - this.ch * 0.12]; return [mine ? this.ox - this.cw * 0.95 : this.ox + this.cw * (D.COLS + 0.95), this.oy + this.ch * 3.9]; }
  /** The side whose keep is drawn at this point, or null. Tiles come first where the two meet. */
  baseAt(x, y) { if (this.tile(x, y)) return null; const s = this.baseSize(), i = [0, 1].findIndex((k) => { const [a, b] = this.basePos(k); return Math.abs(x - a) < s * 0.7 && y > b - s * 1.1 && y < b + s * 0.3; }); return i < 0 || (i && this.boss) ? null : i; }
  /** A keep that can be attacked or defended right now. */
  glowBase(team, color, t) { const g = this.g, s = this.baseSize(), [x, y] = this.basePos(team); g.save(); g.translate(x, y - s * 0.06); g.scale(1, 0.36); g.globalAlpha = 0.75 + Math.sin(t * 5) * 0.25; g.strokeStyle = color; g.lineWidth = 5; g.beginPath(); g.arc(0, 0, s * (0.62 + Math.sin(t * 5) * 0.02), 0, TAU); g.stroke(); g.fillStyle = color + '55'; g.fill(); g.restore(); }
  baseSize() { return this.tall ? this.ch * 2.1 : Math.min(this.cw * 1.75, this.ch * 2.6); }
  rect(c, r) { const [x, y] = this.pos(c, r); return [x - this.cw / 2, y - this.ch / 2, this.cw, this.ch]; }

  /** Lay the painted valley under the grid once per layout, with its river on the two river columns. */
  paint() {
    const bg = (this.bg = document.createElement('canvas')); bg.width = this.cv.width; bg.height = this.cv.height;
    const g = bg.getContext('2d'), { w, h, cw, ch, tall } = this, A = img(ARENA), T = this.theme; g.scale(this.d, this.d); g.imageSmoothingQuality = 'high'; g.fillStyle = T?.bg || '#33401f'; g.fillRect(0, 0, w, h);
    const a = this.rect(4, 0), b = this.rect(5, 0), rx = Math.min(a[0], b[0]), ry = Math.min(a[1], b[1]), rw = tall ? cw * 5 : cw * 2, rh = tall ? ch * 2 : ch * 5; this.river = [rx, ry, rw, rh];
    const snap = (v) => Math.round(v * this.d) / this.d, strip = (src, dst) => src.slice(1).map((v, i) => [src[i], v, snap(dst[i]), snap(dst[i + 1])]);
    if (A.ok && !tall) { // three columns by three rows, stretched so banks and field edges meet the grid
      const top = this.oy, bot = this.oy + ch * 5;
      for (const [sx, sX, x, X] of strip([0, 562, 734, 1280], [0, rx, rx + rw, w])) for (const [sy, sY, y, Y] of strip([0, 112, 604, 720], [Math.min(0, top - ch * 1.1), top, bot, Math.max(h, bot + ch * 0.9)])) g.drawImage(A, sx, sy, sX - sx, sY - sy, x, y, X - x, Y - y);
    } else if (A.ok) { // upright screen: trees stay upright, only the river is turned
      const th = ry + ch * 0.3, by = ry + rh - ch * 0.3, bh = h - by, ta = Math.min(600, (540 * th) / w), ba = Math.min(600, (560 * bh) / w);
      g.drawImage(A, 740, 0, 540, ta, 0, 0, w, th); g.drawImage(A, 0, 720 - ba, 560, ba, 0, by, w, bh);
      const s = document.createElement('canvas'), sh = rh * 1.36; s.width = bg.width; s.height = Math.round(sh * this.d); const q = s.getContext('2d'); q.scale(this.d, this.d); q.save(); q.translate(0, sh); q.rotate(-Math.PI / 2); q.drawImage(A, 532, 60, 232, 600, 0, 0, sh, w); q.restore();
      q.globalCompositeOperation = 'destination-in'; const F = q.createLinearGradient(0, 0, 0, sh); F.addColorStop(0, '#0000'); F.addColorStop(0.16, '#000'); F.addColorStop(0.84, '#000'); F.addColorStop(1, '#0000'); q.fillStyle = F; q.fillRect(0, 0, w, sh); g.drawImage(s, 0, ry - rh * 0.18, w, sh);
    }
    if (T && A.ok) {
      const wash = (m, c, k, r = [0, 0, w, h]) => { g.globalCompositeOperation = m; g.globalAlpha = k; g.fillStyle = c; g.fillRect(...r); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; };
      wash('color', T.land, T.a); wash(...T.wash); const r = tall ? [0, ry + rh * 0.24, w, rh * 0.52] : [rx + rw * 0.22, 0, rw * 0.56, h], W = tall ? g.createLinearGradient(0, r[1], 0, r[1] + r[3]) : g.createLinearGradient(r[0], 0, r[0] + r[2], 0); W.addColorStop(0, T.water + '00'); W.addColorStop(0.18, T.water); W.addColorStop(0.82, T.water); W.addColorStop(1, T.water + '00'); wash('color', W, 1, r); if (T.lava) { wash('color-dodge', W, 0.55, r); wash('lighter', W, 0.28, r); }
    }
    if (!this.boss) drawBiomeProps(g, this.biome, w, h, rx, ry, rw, rh, this.ox, this.oy, cw, ch, tall, (this.location?.x || 1) * 31 + (this.location?.y || 1) * 17);
    for (const r of D.CAUSEWAYS) this.causeway(g, r);
    for (let c = 0; c < D.COLS; c++) for (let r = 0; r < D.ROWS; r++) { if (D.isRiver(c) && !D.CAUSEWAYS.includes(r)) continue; const [x, y] = this.rect(c, r); g.beginPath(); g.roundRect(x + 2, y + 2, cw - 4, ch - 4, 7); g.strokeStyle = 'rgba(20,14,4,.22)'; g.lineWidth = 2.4; g.stroke(); g.strokeStyle = 'rgba(255,248,220,.3)'; g.lineWidth = 1; g.stroke(); }
    const V = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.5, w / 2, h / 2, Math.max(w, h) * 0.66); V.addColorStop(0, 'rgba(8,10,20,0)'); V.addColorStop(1, 'rgba(8,10,20,.52)'); g.fillStyle = V; g.fillRect(0, 0, w, h);
  }
  /** The two permanent crossings: old cobbles laid over the water, edged with river rock. */
  causeway(g, r) {
    const A = img(ARENA), S = img(TOWN2), a = this.rect(4, r), b = this.rect(5, r), v = this.tall, L = (v ? this.ch : this.cw) * 2, B = v ? this.cw : this.ch, pad = L * 0.07; if (!A.ok || !S.ok) return;
    const c = document.createElement('canvas'), k = this.d, cl = L + pad * 2; c.width = Math.ceil(cl * k); c.height = Math.ceil(B * k); const q = c.getContext('2d'); q.scale(k, k); q.imageSmoothingQuality = 'high';
    q.save(); q.beginPath(); q.roundRect(0, B * 0.16, cl, B * 0.68, B * 0.12); q.clip(); for (let i = 0; i < 3; i++) { q.save(); if (i % 2) { q.translate((cl / 3) * (2 * i + 1), 0); q.scale(-1, 1); } q.drawImage(S, 612, 519, 88, 32, (cl / 3) * i - 0.5, B * 0.14, cl / 3 + 1, B * 0.72); q.restore(); } const G = q.createLinearGradient(0, B * 0.16, 0, B * 0.84); G.addColorStop(0, 'rgba(20,12,4,.4)'); G.addColorStop(0.22, 'rgba(255,240,210,.08)'); G.addColorStop(0.8, 'rgba(20,12,4,.05)'); G.addColorStop(1, 'rgba(20,12,4,.5)'); q.fillStyle = G; q.fillRect(0, 0, cl, B); q.restore();
    for (const [y, sy] of [[B * 0.13, 0], [B * 0.87, 1]]) for (let i = 0; i < 7; i++) { const s = B * (0.2 + ((i * 37 + sy) % 10) * 0.007), x = (cl / 6) * i; q.save(); q.beginPath(); q.ellipse(x, y, s * 0.72, s * 0.46, 0, 0, TAU); q.fillStyle = 'rgba(6,12,20,.45)'; q.fill(); const R = ROCKS[(i * 3 + sy) % 5]; q.beginPath(); q.ellipse(x, y - s * 0.12, s * 0.68, s * 0.46, (i % 3) * 0.3 - 0.3, 0, TAU); q.clip(); q.drawImage(A, ...R, x - s * 0.72, y - s * 0.62, s * 1.44, s); q.restore(); }
    if (this.theme) { q.globalCompositeOperation = 'source-atop'; q.globalAlpha = 0.5; q.fillStyle = this.theme.land; q.fillRect(0, 0, cl, B); }
    const x = (Math.min(a[0], b[0]) + Math.max(a[0], b[0]) + this.cw) / 2, y = (Math.min(a[1], b[1]) + Math.max(a[1], b[1]) + this.ch) / 2; g.save(); g.translate(x, y); if (v) g.rotate(Math.PI / 2); g.shadowColor = 'rgba(0,10,24,.7)'; g.shadowBlur = 12 * k; g.shadowOffsetY = 5 * k; g.drawImage(c, -cl / 2, -B / 2, cl, B); g.restore();
  }
  /** Ground, river glints, and highlighted tiles. */
  drawGround(t, marks = [], hi = []) {
    const g = this.g; const [sx, sy] = this.cam || [0, 0]; g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(this.bg, 0, 0); if (sx || sy) g.drawImage(this.bg, sx * this.d, sy * this.d); g.setTransform(this.d, 0, 0, this.d, sx * this.d, sy * this.d); // a shaking camera never shows the edge
    const [x, y, w, h] = this.river, v = this.tall; g.lineCap = 'round'; g.lineWidth = 1.5; g.strokeStyle = 'rgba(255,255,255,.75)';
    for (let i = 0; i < 24; i++) { const k = (i * 0.37 + t * 0.05 * (1 + (i % 3) * 0.4)) % 1, a = 0.33 + ((i * 0.618) % 1) * 0.34, [px, py] = v ? [x + k * w, y + a * h] : [x + a * w, k * this.h], q = v ? (px - this.ox) / this.cw : (py - this.oy) / this.ch; if (D.CAUSEWAYS.includes(Math.floor(q)) || D.CAUSEWAYS.includes(Math.floor(q + 0.14))) continue; g.globalAlpha = Math.sin(k * Math.PI) * 0.6; g.beginPath(); g.moveTo(px, py); if (v) g.quadraticCurveTo(px + 7, py - 3, px + 14, py); else g.quadraticCurveTo(px + 3, py + 7, px, py + 14); g.stroke(); }
    g.globalAlpha = 1; for (const [c, r, color, fill] of hi) this.glowTile(c, r, color, fill, t);
    const p = 0.55 + Math.sin(t * 5) * 0.25; for (const [c, r] of marks) { this.glowTile(c, r, '#ff3b46', '66', t); const [a, b, cw, ch] = this.rect(c, r), X = a + cw / 2, Y = b + ch / 2, R = ch * 0.3; g.save(); g.translate(X, Y); g.scale(1, 0.72); g.rotate(t * 0.8); g.globalAlpha = p + 0.2; g.strokeStyle = '#ffd0a0'; g.lineWidth = 2.4; g.beginPath(); g.arc(0, 0, R, 0, TAU); for (let i = 0; i < 4; i++) { const q = (i * TAU) / 4; g.moveTo(Math.cos(q) * R * 0.6, Math.sin(q) * R * 0.6); g.lineTo(Math.cos(q) * R * 1.35, Math.sin(q) * R * 1.35); } g.stroke(); g.restore(); }
  }
  /** A tile lit from its edges, with bright corner marks. The painting stays visible through it. */
  glowTile(c, r, color, fill = '30', t = 0) {
    const g = this.g, [x, y, cw, ch] = this.rect(c, r), a = x + 3, b = y + 3, w = cw - 6, h = ch - 6, faint = parseInt(fill, 16) < 40, G = g.createRadialGradient(x + cw / 2, y + ch / 2, ch * 0.1, x + cw / 2, y + ch / 2, cw * 0.66); G.addColorStop(0, color + '08'); G.addColorStop(1, color + fill);
    g.beginPath(); g.roundRect(a, b, w, h, 7); g.fillStyle = G; g.fill(); g.strokeStyle = color; g.globalAlpha = faint ? 0.4 : 0.55; g.lineWidth = 1.2; g.stroke(); if (faint) { g.globalAlpha = 1; return; }
    const L = Math.min(w, h) * 0.24; g.globalAlpha = 0.75 + Math.sin(t * 4) * 0.25; g.lineWidth = 2.8; g.lineJoin = 'round'; g.beginPath(); for (const [px, py, sx, sy] of [[a, b, 1, 1], [a + w, b, -1, 1], [a, b + h, 1, -1], [a + w, b + h, -1, -1]]) { g.moveTo(px + sx * L, py); g.lineTo(px + sx * 3, py); g.quadraticCurveTo(px, py, px, py + sy * 3); g.lineTo(px, py + sy * L); } g.stroke(); g.globalAlpha = 1;
  }
  /** How a fort is drawn: whose colours, and whether it lies in ruins. */
  keepOf(b, info) { const ruin = b.ruin || info.den; return { tier: b.tier, lvl: info.lvl ?? b.lvl, fortLevel: info.fortLevel, castle: info.castle, flag: info.flag, ruin, scars: ruin ? (b.scars || []).map((f) => 0.4 + f * 0.6) : b.scars }; }
  /** Where a section of a fort stands on screen. */
  partPos(team, part, i = 0) { const q = this.stand?.[team], k = D.PART_KEYS.indexOf(part); if (!q?.tier || k < 0) { const [x, y] = this.basePos(team); return [x, y - this.baseSize() * 0.3]; } const [u, v] = woundAt(q, k, i); return [q.x + (q.flip ? -1 : 1) * (u - 0.5) * q.w, q.y - q.h + v * q.h]; }
  /** Bring a fort down. It falls for COLLAPSE ms from `now` and stays down. */
  collapse(team, b, info, now, calm) { (this.falls ||= [])[team] ||= new Collapse(this.keepOf(b, info), now, COLLAPSE, { flip: team !== this.team && !this.tall, calm }); }
  /** hit: { t0, x, y, hard } while the fort still shudders from a blow that came along (x, y). */
  drawBase(team, b, info, hit = null, now = 0) {
    if (!b || !info) return; const t = now / 1000, k = hit ? 1 - (now - hit.t0) / 520 : 0, shake = k > 0 && k <= 1 ? k * k * hit.hard : 0, g = this.g, ally = team === this.team, color = ally ? TEAM.ally : TEAM.foe, [bx, y] = this.basePos(team), s = this.baseSize(), box = keepFrame({ tier: b.tier, lvl: info.lvl ?? b.lvl }).box, x = bx, w = Math.min(s * (this.tall ? (ally ? 0.84 : 0.64) : 0.9) * (box[2] / box[3]), this.tall ? this.w * 0.42 : this.cw * 2.3), f = Math.max(0, b.hp / b.max), wide = this.tall;
    g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.3; g.translate(x, y - s * 0.12); g.scale(1, 0.42); g.drawImage(puff(ally ? '70,140,255' : '255,70,90'), -w * 0.66, -w * 0.66, w * 1.32, w * 1.32); g.restore();
    const flip = !ally && !wide, st = ((this.stand ||= [{}, {}])[team]), fall = this.falls?.[team]; st.x = x; st.y = y; st.w = w; st.h = (w * box[3]) / box[2]; st.flip = flip; st.tier = b.tier; st.lvl = info.lvl ?? b.lvl;
    g.save(); g.translate(x, y); if (shake) { g.translate((hit.x * 7 + Math.sin(now * 0.085) * 4) * shake, 0); g.rotate((hit.x * 0.018 + Math.sin(now * 0.06) * 0.012) * shake); g.scale(1 + 0.035 * shake, 1 - 0.05 * shake); } // knocked back, squashed, and ringing
    if (fall) fall.draw(g, 0, 0, w, now); else drawKeep(g, this.keepOf(b, info), 0, 0, w, { t, flip, depth: true, flagW: Math.max(this.tall ? 22 : 26, w * 0.2) }); g.restore();
    const W = Math.max(84, w * 0.72), H = Math.max(13, this.ch * 0.17), L = x - W / 2, Y = y + 2; g.beginPath(); g.roundRect(L - 3, Y - 3, W + 6, H + 6, 6); g.fillStyle = '#0b0d15'; g.fill(); const R = g.createLinearGradient(0, Y - 3, 0, Y + H + 3); R.addColorStop(0, '#ffe3a0'); R.addColorStop(1, '#8a5a1a'); g.strokeStyle = R; g.lineWidth = 1.6; g.stroke();
    g.save(); g.beginPath(); g.roundRect(L, Y, W, H, 4); g.clip(); g.fillStyle = color; g.fillRect(L, Y, W * f, H); g.fillStyle = 'rgba(255,255,255,.3)'; g.fillRect(L, Y, W * f, H * 0.42); g.restore(); g.font = `700 ${Math.round(H * 0.95)}px Grenze,Georgia,serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 3; g.lineJoin = 'round'; g.strokeStyle = 'rgba(0,0,0,.75)'; const n = Math.round(Math.max(0, b.hp)).toLocaleString('en-US'); g.strokeText(n, x, Y + H / 2 + 1); g.fillStyle = '#fff'; g.fillText(n, x, Y + H / 2 + 1);
  }
  drawBridge(e, flag, t = 0) {
    const i = img('/assets/structs/bridge.png'); if (!i.ok) return; const g = this.g, a = this.rect(4, e.r), b = this.rect(5, e.r), x = (Math.min(a[0], b[0]) + Math.max(a[0], b[0]) + this.cw) / 2, y = (Math.min(a[1], b[1]) + Math.max(a[1], b[1]) + this.ch) / 2, ally = e.t === this.team;
    g.save(); g.globalAlpha = e.po?.alpha ?? 1; g.translate(x, y);
    if (this.tall) { const s = this.ch * 2.5; g.drawImage(i, -s / 2, -s / 2, s, s); } else { const W = this.cw * 2.5, H = this.ch * 1.62; g.save(); g.transform(1, (H / W) * 0.56, 0, 1, 0, 0); g.drawImage(i, -W / 2, -H * 0.52, W, H); g.restore(); } // the shear levels the deck while posts stay upright
    if (e.po?.flash) { g.globalCompositeOperation = 'lighter'; g.globalAlpha = e.po.flash * 0.5; g.drawImage(puff('255,255,255'), -this.cw, -this.ch / 2, this.cw * 2, this.ch); } g.restore(); g.globalAlpha = 1;
    waveFlag(g, flag, x + (ally ? -1 : 1) * this.cw * (this.tall ? 0.34 : 0.8), y + this.ch * 0.02, this.size * 0.2, t, { n: 6 });
  }

  /** One unit or structure. `e` carries its display position x, y and `po`, its pose from anim.js, in units of a figure's size. */
  drawEnt(e, t, { selected, flag }) {
    const g = this.g, ally = e.t === this.team, color = ally ? TEAM.ally : TEAM.foe, s = this.size, isU = e.k === 'u', L = isU ? look(e.u) : null, h = isU ? s * L.scale : s * 0.9, P = e.po, yaw = e.yaw ?? (ally ? 1 : -1), side = yaw < 0 ? -1 : 1, slim = Math.max(0.14, Math.abs(yaw)); // a piece that turns around narrows, swings past us, and widens the other way
    const lift = P.lift * s + (isU ? (1 - slim) * s * 0.07 : 0), y = e.y + this.ch * 0.33, x = e.x + P.x * s, by = y + P.y * s - lift, far = 1 - Math.min(0.4, P.lift * 0.9); // the shadow stays on the ground and fades as the body rises
    g.save(); g.globalAlpha = P.alpha * far * 0.85; g.translate(x + lift * 0.3, y + Math.max(0, P.y) * s * 0.4); g.scale(1, 0.36); const R = h * (isU ? 0.42 : 0.52) * (0.55 + far * 0.45); g.drawImage(puff('8,8,14'), -R * 0.92, -R, R * 2.1, R * 2); // the sun is at the upper left, so a leaping figure's shadow slides to the right
    if (lift < s * 0.2) { const q = R * 0.62 * (1 - lift / (s * 0.3)); g.globalAlpha = P.alpha * (1 - lift / (s * 0.2)) * 0.8; g.drawImage(puff('4,4,8'), -q, -q, q * 2, q * 2); } g.globalAlpha = P.alpha * far; g.globalAlpha *= isU ? 0.75 : 0.5; g.globalCompositeOperation = 'lighter'; g.drawImage(puff(ally ? '50,120,255' : '255,45,70'), -R, -R, R * 2, R * 2); g.restore();
    g.globalAlpha = P.alpha;
    if (isU && !e.dying) { g.strokeStyle = color; g.lineWidth = selected ? 3.4 : 2; g.beginPath(); g.ellipse(e.x, y, h * 0.31, h * 0.115, 0, 0, TAU); g.stroke(); if (selected) { g.strokeStyle = '#fff6c9'; g.lineWidth = 2; g.beginPath(); g.ellipse(e.x, y, h * 0.38 + Math.sin(t * 6) * 2, h * 0.155, 0, 0, TAU); g.stroke(); } }
    if (isU) {
      if (P.glow > 0.01) { g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = P.glow * 0.62 * P.alpha; const q = h * (0.62 + Math.sin(t * 14) * 0.03); g.drawImage(puff(e.tone || '150,200,255'), x - q, by - h * 0.45 - q, q * 2, q * 2); g.restore(); }
      const fv = facingToView(e.facingX ?? (ally ? 1 : -1), e.facingY ?? (this.tall ? (ally ? -1 : 1) : 0)), tv = stepTurn(e, fv, t * 1000);
      drawUnit(g, e.u, x, by + s * 0.02, h, { lit: true, view: tv.view, mirror: tv.mirror, pitch: e.pitch || 0, skin: e.sk, flip: side < 0, flash: P.flash, hurt: P.hurt, alpha: P.alpha, rot: P.rot * side, sx: P.sx * slim * tv.sx, sy: P.sy, bend: P.bend, t });
      if (e.sl) { g.globalAlpha = 0.5; g.strokeStyle = '#a7e4ff'; g.lineWidth = 2.500; g.setLineDash([4, 4]); g.beginPath(); g.ellipse(e.x, y, h * 0.38, h * 0.15, t, 0, TAU); g.stroke(); g.setLineDash([]); g.globalAlpha = 1; }
      if (e.sh && !e.dying) this.dome(x, by - h * 0.42, h * 0.4, h * 0.5, t + e.id, 0.8);
    } else {
      const i = img(`/assets/structs/${e.u}.png`), w = s * ({ tower: 1.28, turret: 1.24, radar: 1.24, aegis: 1.34 }[e.u] || 1.12), kick = e.kick ? Math.max(0, 1 - (t * 1000 - e.kick) / 260) : 0; // a gun jumps back when it fires
      if (i.ok) { g.save(); g.translate(x - (e.kickX || 0) * kick * s * 0.1, y + s * 0.1 + P.y * s - (e.kickY || 0) * kick * s * 0.06); g.rotate(P.rot * side - kick * 0.07 * side); g.scale(side * slim * P.sx * (1 + kick * 0.1), P.sy * (1 - kick * 0.13)); g.drawImage(relief(i, e.u, side < 0, 0, 0.022), -w / 2, -w * 0.94, w, w); const lit = Math.max(P.flash, P.hurt * 0.5); if (lit) { g.globalCompositeOperation = 'lighter'; g.globalAlpha = lit * 0.7 * P.alpha; g.drawImage(i, -w / 2, -w * 0.94, w, w); } g.restore(); }
      if (e.u === 'aegis' && !e.dying) { const k = e.pulse ? Math.max(0, 1 - (t * 1000 - e.pulse) / 900) : 0; this.dome(x, y - w * 0.3, w * (0.78 + (1 - k) * k * 0.5), w * (0.68 + (1 - k) * k * 0.4), t, 0.55 + k * 0.9); }
      if (!e.dying) waveFlag(g, flag, e.x - w * 0.36 * (ally ? 1 : -1), y - s * 0.02, s * 0.22, t + e.id, { pole: 1.9, n: 6 });
    }
    g.globalAlpha = 1;
  }
  /** A bubble of warding light: brighter at the rim, with a glint that slides around it. */
  dome(x, y, rx, ry, t, a = 1) {
    const g = this.g; g.save(); g.globalCompositeOperation = 'lighter'; g.translate(x, y); g.scale(rx, ry); const G = g.createRadialGradient(0, 0, 0.45, 0, 0, 1); G.addColorStop(0, 'rgba(110,190,255,0)'); G.addColorStop(0.86, 'rgba(120,200,255,.2)'); G.addColorStop(1, 'rgba(190,232,255,.42)');
    g.globalAlpha = Math.min(1, a * (0.85 + Math.sin(t * 2.6) * 0.15)); g.fillStyle = G; g.beginPath(); g.arc(0, 0, 1, 0, TAU); g.fill();
    g.lineCap = 'round'; g.strokeStyle = '#eaf8ff'; for (const [o, w] of [[0, 0.045], [2.4, 0.03]]) { const q = t * 1.1 + o; g.globalAlpha = Math.min(1, a) * 0.75; g.lineWidth = w; g.beginPath(); g.arc(0, 0, 0.94, q, q + 0.7); g.stroke(); } g.restore();
  }
  drawBar(e) {
    if (e.dying) return; const g = this.g, ally = e.t === this.team, s = this.size, w = s * (e.boss ? 0.9 : 0.62), x = e.x - w / 2, y = e.u === 'bridge' ? e.y - 4 : e.y + this.ch * 0.41, h = Math.max(5, s * 0.075), f = Math.max(0, e.hp / e.max);
        g.fillStyle = '#0c0f17'; g.beginPath(); g.roundRect(x - 2, y - 2, w + 4, h + 4, 4); g.fill(); g.strokeStyle = '#c99a48'; g.lineWidth = 1; g.stroke(); g.fillStyle = ally ? '#5fd18a' : '#ff6b7b'; g.fillRect(x, y, w * f, h); g.fillStyle = '#ffffff55'; g.fillRect(x, y, w * f, h * 0.35);
    if (e.sh) { g.fillStyle = '#9fdcff'; g.fillRect(x, y, w * Math.min(1, e.sh / e.max), h * 0.45); }
    if (e.st === 'hold') { const a = x - 4, b = y + h / 2, q = h * 1.35; g.beginPath(); g.moveTo(a - q, b - q); g.lineTo(a + q, b - q); g.quadraticCurveTo(a + q, b + q * 0.6, a, b + q * 1.3); g.quadraticCurveTo(a - q, b + q * 0.6, a - q, b - q); g.fillStyle = '#6fb2ff'; g.fill(); g.strokeStyle = '#0c0f17'; g.lineWidth = 2; g.stroke(); } // a shield while defending
  }
  /** Daily weather, painted over the whole field. */
  drawWeather(t) { this.sky.draw(this.g, this.w, this.h, t); }
}
