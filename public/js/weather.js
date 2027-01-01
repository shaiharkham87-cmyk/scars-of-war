// The day's weather as an animated layer. The home town and the battlefield share the same sky.
import { puff } from './bases.js';
import { calm } from './dom.js';

const TAU = Math.PI * 2;
export class Sky {
  /** `soft` thins the haze so a painting underneath stays clear. */
  constructor(id, soft = 1) { Object.assign(this, { id, soft }); this.parts = Array.from({ length: 110 }, () => ({ x: Math.random(), y: Math.random(), v: 0.5 + Math.random(), s: Math.random() })); }
  draw(g, w, h, time) {
    const t = calm.matches ? 0 : time, P = this.parts, k = this.soft, id = this.id, big = Math.max(w, h);
    const full = (c, a) => { g.globalAlpha = a * k; g.fillStyle = c; g.fillRect(0, 0, w, h); g.globalAlpha = 1; };
    const dots = (from, to, rgb, size, at) => { for (const p of P.slice(from, to)) { const [x, y, a] = at(p), r = size * (0.6 + p.s); g.globalAlpha = Math.max(0, a); g.drawImage(puff(rgb), x - r, y - r, r * 2, r * 2); } g.globalAlpha = 1; };
    const motes = (rgb, a) => dots(0, 34, rgb, 3.4, (p) => [((p.x + t * 0.006 * p.v) % 1) * w + Math.sin(t * 0.5 + p.s * 9) * 16, ((p.y + 1 - ((t * 0.008 * p.v) % 1)) % 1) * h, a * (0.35 + 0.65 * Math.abs(Math.sin(t * 0.7 * p.v + p.s * 20)))]);
    const beams = (rgb, a) => { g.save(); g.globalCompositeOperation = 'lighter'; const ox = w * 0.96, oy = -h * 0.12; for (let i = 0; i < 6; i++) { const q = 1.9 + i * 0.17 + Math.sin(t * 0.12 + i) * 0.025, d = 0.02 + (i % 3) * 0.012, L = big * 1.35, G = g.createRadialGradient(ox, oy, 0, ox, oy, L); G.addColorStop(0, `rgba(${rgb},${a * (0.7 + 0.3 * Math.sin(t * 0.4 + i * 2))})`); G.addColorStop(1, `rgba(${rgb},0)`); g.fillStyle = G; for (const e of [d * 1.7, d, d * 0.5]) { g.beginPath(); g.moveTo(ox, oy); g.lineTo(ox + Math.cos(q - e) * L, oy + Math.sin(q - e) * L); g.lineTo(ox + Math.cos(q + e) * L, oy + Math.sin(q + e) * L); g.fill(); } } g.restore(); };
    if (id === 'rain') {
      full('#1c3058', 0.3); g.lineCap = 'round';
      for (const [a, b, L, c, lw, v] of [[0, 60, 12, 'rgba(190,215,250,.34)', 1, 1.1], [60, 110, 24, 'rgba(220,236,255,.5)', 1.6, 1.7]]) { g.strokeStyle = c; g.lineWidth = lw; g.beginPath(); for (const p of P.slice(a, b)) { const y = ((p.y + t * (0.5 + p.v * 0.5) * v) % 1.1) * h, x = ((p.x + 1 - ((t * 0.07) % 1)) % 1) * w; g.moveTo(x, y); g.lineTo(x - L * 0.25, y + L); } g.stroke(); }
      g.strokeStyle = 'rgba(220,236,255,.5)'; g.lineWidth = 1; for (const p of P.slice(0, 26)) { const q = (t * 1.6 * p.v + p.s) % 1; g.globalAlpha = (1 - q) * 0.7; g.beginPath(); g.ellipse(((p.x * 7.3) % 1) * w, h * (0.25 + p.y * 0.72), 1 + q * 7, 0.5 + q * 2.6, 0, 0, TAU); g.stroke(); } g.globalAlpha = 1;
    }
    if (id === 'fog') { full('#c9d3de', 0.12); for (let i = 0; i < 9; i++) { const r = big * (0.2 + (i % 3) * 0.06), x = ((i / 9 + t * 0.011 * (1 + (i % 3) * 0.5)) % 1.4) * w * 1.25 - w * 0.28, y = h * (0.06 + 0.115 * i); g.globalAlpha = 0.3 * k; g.drawImage(puff('228,234,241'), x - r, y - r * 0.3, r * 2, r * 0.6); } g.globalAlpha = 1; motes('255,255,255', 0.5); }
    if (id === 'night') { full('#0b1240', 0.46); g.save(); g.globalCompositeOperation = 'lighter'; const r = big * 0.5; g.globalAlpha = 0.2; g.drawImage(puff('120,150,255'), w * 0.85 - r, -r, r * 2, r * 2); dots(0, 30, '255,226,130', 5, (p) => [p.x * w + Math.sin(t * 0.4 + p.s * 9) * 18, p.y * h + Math.cos(t * 0.3 + p.s * 7) * 10, 0.2 + 0.8 * Math.abs(Math.sin(t * p.v + p.s * 9))]); g.restore(); }
    if (id === 'wind') {
      g.strokeStyle = 'rgba(255,255,255,.34)'; g.lineWidth = 1.5; g.beginPath(); for (const p of P.slice(0, 22)) { const x = ((p.x + t * p.v * 0.3) % 1.3) * w - 70, y = p.y * h + Math.sin(t + p.s * 9) * 8; g.moveTo(x, y); g.bezierCurveTo(x + 22, y - 9, x + 44, y + 6, x + 72, y - 2); } g.stroke();
      dots(22, 62, '255,255,255', 3, (p) => [((p.x + t * p.v * 0.16) % 1.1) * w, ((p.y + t * 0.045 * p.v) % 1) * h, 0.8]);
      for (const p of P.slice(62, 84)) { g.save(); g.translate(((p.x + t * p.v * 0.2) % 1.1) * w, p.y * h + Math.sin(t * 2 + p.s * 9) * 16); g.rotate(t * 3 + p.s * 9); g.fillStyle = ['#b9c45a', '#d98e3a', '#8fb04a'][(p.s * 3) | 0]; g.beginPath(); g.ellipse(0, 0, 4.6, 2, 0, 0, TAU); g.fill(); g.restore(); }
    }
    if (id === 'sun') { full('#ff9a2e', 0.07); beams('255,206,120', 0.1); motes('255,226,160', 0.9); dots(34, 54, '255,150,60', 3.4, (p) => { const q = (p.y + t * 0.05 * p.v) % 1; return [p.x * w + Math.sin(q * 9 + p.s * 9) * 14, h - q * h, Math.sin(q * Math.PI) * 0.8]; }); }
    if (id === 'dawn') { full('#ffd9a0', 0.06); beams('255,232,188', 0.09); motes('255,244,214', 0.95); }
    if (id === 'blood') {
      full('#6e0014', 0.26); const x = w * 0.9, y = h * 0.1, r = Math.min(w, h) * 0.055; g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.5; g.drawImage(puff('255,50,40'), x - r * 5, y - r * 5, r * 10, r * 10); g.restore(); const G = g.createRadialGradient(x - r * 0.3, y - r * 0.3, 0, x, y, r); G.addColorStop(0, '#ffb39a'); G.addColorStop(1, '#c02a2a'); g.fillStyle = G; g.globalAlpha = 0.92; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
      dots(0, 40, '255,110,70', 3.6, (p) => { const q = (p.y + t * 0.05 * p.v) % 1; return [p.x * w + Math.sin(q * 8 + p.s * 9) * 12, h - q * h, Math.sin(q * Math.PI) * 0.9]; });
    }
  }
}
