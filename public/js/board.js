// The tactical battlefield: layout, painted ground, weather, and unit/effect drawing. No rules live here.
import * as D from '../shared/data.js';
import { drawUnit, look, img } from './art.js';
import { drawKeep, waveFlag, puff, KEEP } from './bases.js';
import { Sky } from './weather.js';
import { calm } from './dom.js';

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

export class Board {
  constructor(cv, { team, boss, weather }) {
    Object.assign(this, { cv, g: cv.getContext('2d'), team, boss, weather });
    this.theme = THEMES[boss ? D.bossById(boss).arena : 'vale'] || null;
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
    const g = bg.getContext('2d'), { w, h, cw, ch, tall } = this, A = img(ARENA), T = this.theme; g.scale(this.d, this.d); g.imageSmoothingQuality = 'high'; g.fillStyle = '#33401f'; g.fillRect(0, 0, w, h);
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
    const g = this.g; g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(this.bg, 0, 0); g.setTransform(this.d, 0, 0, this.d, 0, 0);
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
  drawBase(team, b, info, shake = 0, t = 0) {
    if (!b || !info) return; const g = this.g, ally = team === this.team, color = ally ? TEAM.ally : TEAM.foe, [bx, y] = this.basePos(team), s = this.baseSize(), box = KEEP[b.tier].box, x = bx + (shake ? Math.sin(shake * 60) * 5 * shake : 0), w = Math.min(s * (this.tall ? (ally ? 0.84 : 0.64) : 0.9) * (box[2] / box[3]), this.tall ? this.w * 0.42 : this.cw * 2.3), f = Math.max(0, b.hp / b.max), wide = this.tall;
    g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.3; g.translate(x, y - s * 0.12); g.scale(1, 0.42); g.drawImage(puff(ally ? '70,140,255' : '255,70,90'), -w * 0.66, -w * 0.66, w * 1.32, w * 1.32); g.restore();
    const h = drawKeep(g, { tier: b.tier, castle: info.castle, flag: info.flag, ruin: b.ruin || b.hp <= 0 }, x, y, w, { t, hp: f, flip: !ally && !wide, flagW: Math.max(this.tall ? 22 : 26, w * 0.2) });
    const W = Math.max(84, w * 0.72), H = Math.max(13, this.ch * 0.17), L = x - W / 2, Y = y + 2; g.beginPath(); g.roundRect(L - 3, Y - 3, W + 6, H + 6, 6); g.fillStyle = '#0b0d15'; g.fill(); const R = g.createLinearGradient(0, Y - 3, 0, Y + H + 3); R.addColorStop(0, '#ffe3a0'); R.addColorStop(1, '#8a5a1a'); g.strokeStyle = R; g.lineWidth = 1.6; g.stroke();
    g.save(); g.beginPath(); g.roundRect(L, Y, W, H, 4); g.clip(); g.fillStyle = color; g.fillRect(L, Y, W * f, H); g.fillStyle = 'rgba(255,255,255,.3)'; g.fillRect(L, Y, W * f, H * 0.42); g.restore(); g.font = `700 ${Math.round(H * 0.95)}px Grenze,Georgia,serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 3; g.lineJoin = 'round'; g.strokeStyle = 'rgba(0,0,0,.75)'; const n = Math.round(Math.max(0, b.hp)).toLocaleString('en-US'); g.strokeText(n, x, Y + H / 2 + 1); g.fillStyle = '#fff'; g.fillText(n, x, Y + H / 2 + 1);
  }
  drawBridge(e, flag, t = 0) {
    const i = img('/assets/structs/bridge.png'); if (!i.ok) return; const g = this.g, a = this.rect(4, e.r), b = this.rect(5, e.r), x = (Math.min(a[0], b[0]) + Math.max(a[0], b[0]) + this.cw) / 2, y = (Math.min(a[1], b[1]) + Math.max(a[1], b[1]) + this.ch) / 2, ally = e.t === this.team;
    g.save(); g.globalAlpha = e.alpha ?? 1; g.translate(x, y);
    if (this.tall) { const s = this.ch * 2.5; g.drawImage(i, -s / 2, -s / 2, s, s); } else { const W = this.cw * 2.5, H = this.ch * 1.62; g.save(); g.transform(1, (H / W) * 0.56, 0, 1, 0, 0); g.drawImage(i, -W / 2, -H * 0.52, W, H); g.restore(); } // the shear levels the deck while posts stay upright
    if (e.flash) { g.globalCompositeOperation = 'lighter'; g.globalAlpha = e.flash * 0.5; g.drawImage(puff('255,255,255'), -this.cw, -this.ch / 2, this.cw * 2, this.ch); } g.restore(); g.globalAlpha = 1;
    waveFlag(g, flag, x + (ally ? -1 : 1) * this.cw * (this.tall ? 0.34 : 0.8), y + this.ch * 0.02, this.size * 0.2, t, { n: 6 });
  }

  /** One unit or structure. `e` carries display position x,y plus effect state. */
  drawEnt(e, t, { selected, flag }) {
    const g = this.g, ally = e.t === this.team, color = ally ? TEAM.ally : TEAM.foe, s = this.size, isU = e.k === 'u', L = isU ? look(e.u) : null, h = isU ? s * L.scale : s * 0.9;
    const fly = isU && D.UNITS[e.u]?.fly ? s * 0.24 + Math.sin(t * 3 + e.id) * s * 0.035 : 0, y = e.y + this.ch * 0.33;
    g.globalAlpha = e.alpha ?? 1;
    g.save(); g.translate(e.x, y); g.scale(1, 0.36); const R = h * (isU ? 0.42 : 0.52); g.drawImage(puff('8,8,14'), -R, -R, R * 2, R * 2); g.globalAlpha *= isU ? 0.75 : 0.5; g.globalCompositeOperation = 'lighter'; g.drawImage(puff(ally ? '50,120,255' : '255,45,70'), -R, -R, R * 2, R * 2); g.restore();
    if (isU) { g.strokeStyle = color; g.lineWidth = selected ? 3.4 : 2; g.beginPath(); g.ellipse(e.x, y, h * 0.31, h * 0.115, 0, 0, TAU); g.stroke(); if (selected) { g.strokeStyle = '#fff6c9'; g.lineWidth = 2; g.beginPath(); g.ellipse(e.x, y, h * 0.38 + Math.sin(t * 6) * 2, h * 0.155, 0, 0, TAU); g.stroke(); } }
    if (isU) {
      const walk = e.walk || 0, bob = calm.matches ? 0 : Math.sin(t * 2.600 + e.id * 1.7) * 0.018, hop = Math.abs(Math.sin(walk * Math.PI)) * s * 0.17;
      drawUnit(g, e.u, e.x + (e.lx || 0), y + s * 0.02 - fly - hop + (e.ly || 0), h, { skin: e.sk, flip: !ally, flash: e.flash || 0, alpha: e.alpha ?? 1, rot: (e.rot || 0) * (ally ? 1 : -1), sx: 1 - bob, sy: 1 + bob, t });
      if (e.sl) { g.globalAlpha = 0.5; g.strokeStyle = '#a7e4ff'; g.lineWidth = 2.500; g.setLineDash([4, 4]); g.beginPath(); g.ellipse(e.x, y, h * 0.38, h * 0.15, t, 0, TAU); g.stroke(); g.setLineDash([]); g.globalAlpha = 1; }
      if (e.sh) { g.strokeStyle = '#9fdcff'; g.fillStyle = '#7fc8ff22'; g.lineWidth = 2; g.beginPath(); g.ellipse(e.x, y - h * 0.42 - fly, h * 0.4, h * 0.5, 0, 0, TAU); g.fill(); g.stroke(); }
    } else {
      const i = img(`/assets/structs/${e.u}.png`), w = s * ({ tower: 1.28, turret: 1.24, radar: 1.24, aegis: 1.34 }[e.u] || 1.12); if (i.ok) { g.save(); g.translate(e.x + (e.lx || 0), y + s * 0.1 + (e.ly || 0)); if (!ally) g.scale(-1, 1); g.drawImage(i, -w / 2, -w * 0.94, w, w); if (e.flash) { g.globalCompositeOperation = 'lighter'; g.globalAlpha = e.flash * 0.7; g.drawImage(i, -w / 2, -w * 0.94, w, w); } g.restore(); }
      waveFlag(g, flag, e.x - w * 0.36 * (ally ? 1 : -1), y - s * 0.02, s * 0.22, t + e.id, { pole: 1.9, n: 6 });
    }
    g.globalAlpha = 1;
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
const SHOT = { arrow: '#f4e2b8', bolt: '#e6d2a0', harpoon: '#c4d2e4', ball: '#22242c', bomb: '#2b2620', fire: '#ff8a2e', ember: '#ffb04a', hex: '#c06bff', storm: '#8fe8ff', holy: '#ffe79a', void: '#b04bff', soul: '#c9a8ff', leaf: '#8fdc6a', ice: '#a9ecff', stone: '#b8afa0', sand: '#f0c67a', ring: '#ffd35c', tide: '#58c4ff', prism: '#f3d9ff' };
export function drawShot(g, p, k, s) {
  const x = p.x0 + (p.x1 - p.x0) * k, arc = ['arrow', 'bolt', 'ball', 'bomb', 'harpoon', 'stone'].includes(p.kind) ? s * (p.kind === 'ball' || p.kind === 'bomb' ? 0.9 : 0.35) : 0, yy = (q) => p.y0 + (p.y1 - p.y0) * q - Math.sin(q * Math.PI) * arc, y = yy(k), c = SHOT[p.kind] || '#fff', q = Math.max(0, k - 0.05), a = Math.atan2(y - yy(q), x - (p.x0 + (p.x1 - p.x0) * q)) || 0;
  g.save(); g.translate(x, y); g.rotate(a);
  if (p.kind === 'storm') { g.rotate(-a); g.strokeStyle = c; g.lineWidth = 3; g.shadowColor = c; g.shadowBlur = 12; g.beginPath(); g.moveTo(p.x0 - x, p.y0 - y); for (let i = 1; i < 7; i++) g.lineTo((p.x0 - x) * (1 - i / 7) + (Math.random() - 0.5) * 16, (p.y0 - y) * (1 - i / 7) + (Math.random() - 0.5) * 16); g.lineTo(0, 0); g.stroke(); } else if (['arrow', 'bolt', 'harpoon'].includes(p.kind)) { const L = s * (p.kind === 'arrow' ? 0.3 : 0.44); g.strokeStyle = '#4a3018'; g.lineWidth = p.kind === 'arrow' ? 2.400 : 4; g.beginPath(); g.moveTo(-L, 0); g.lineTo(0, 0); g.stroke(); g.fillStyle = c; g.beginPath(); g.moveTo(6, 0); g.lineTo(-4, -4); g.lineTo(-4, 4); g.fill(); } else { g.shadowColor = p.kind === 'ball' || p.kind === 'bomb' ? '#ff9a3c' : c; g.shadowBlur = 16; g.fillStyle = c; for (let i = 3; i >= 0; i--) { g.globalAlpha = 1 - i * 0.24; g.beginPath(); g.arc(-i * s * 0.09, 0, s * (0.1 - i * 0.018), 0, TAU); g.fill(); } g.fillStyle = '#fff'; g.globalAlpha = 0.8; g.beginPath(); g.arc(0, 0, s * 0.04, 0, TAU); g.fill(); }
  g.restore();
}
