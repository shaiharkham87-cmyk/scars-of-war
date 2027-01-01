// Character art. Every soldier and boss is a pre-rendered PNG; this module loads, tints, and draws them.
import * as D from '../shared/data.js';

const imgs = new Map(), variants = new Map(), waiting = new Set();
/** Call `f` whenever a new picture finishes loading. */
export const onArt = (f) => waiting.add(f);
let soon = 0;
const ready = () => { if (!soon) soon = setTimeout(() => { soon = 0; for (const f of waiting) f(); }, 30); };
export function img(src) {
  let i = imgs.get(src);
  if (!i) { i = new Image(); i.decoding = 'async'; i.onload = () => { i.ok = true; ready(); }; i.onerror = () => { if (/\/tier\d+\.webp$|maps\/(world_map|battle_arena)\.webp$/.test(i.src)) i.src = i.src.replace('.webp', '.jpg'); else i.bad = true; }; i.src = src; imgs.set(src, i); }
  return i;
}
/** Picture, tint, and drawing scale for any unit, summon, or boss. */
export function look(id) {
  const b = D.bossById(id);
  if (b) return { src: `/assets/bosses/${b.art || b.id}.png`, tint: b.tint || null, scale: 1.75 };
  const u = D.UNITS[id];
  return { src: `/assets/units/${u?.art || id}.png`, tint: u?.tint || null, scale: u?.token ? 0.74 : 0.86 + Math.min(0.3, (u?.size || 0.45) * 0.34) };
}
const SKIN_TINT = (k) => { const p = D.SKINS[k]?.pal; return p && (p.cloth || p.scale || p.feather || p.body); };
const AURA = { gold: '#ffd76a', frost: '#bfeaff', ember: '#ff7a3c', azure: '#62b8ff', shadow: '#a45cff', petal: '#ffb0d2' };

/** A cached recoloured copy: skins shift the costume colours, `flash` is the white hit silhouette. */
function variant(id, skin, mode) {
  const L = look(id), base = img(L.src);
  if (!base.ok) return null;
  const tint = skin ? SKIN_TINT(skin) : L.tint;
  if (!tint && !mode) return base;
  const key = `${L.src}|${tint}|${skin}|${mode || ''}`;
  let c = variants.get(key);
  if (!c) {
    c = document.createElement('canvas'); c.width = base.naturalWidth; c.height = base.naturalHeight;
    const g = c.getContext('2d'); g.drawImage(base, 0, 0);
    if (mode === 'flash') { g.globalCompositeOperation = 'source-atop'; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); } else {
      g.globalCompositeOperation = 'color'; g.globalAlpha = skin ? 0.72 : 0.62; g.fillStyle = tint; g.fillRect(0, 0, c.width, c.height);
      if (skin) { const t = D.SKINS[skin].pal.trim || '#fff', G = g.createLinearGradient(0, 0, 0, c.height); G.addColorStop(0, t); G.addColorStop(0.6, 'rgba(0,0,0,0)'); g.globalCompositeOperation = 'soft-light'; g.globalAlpha = 0.7; g.fillStyle = G; g.fillRect(0, 0, c.width, c.height); }
      g.globalAlpha = 1; g.globalCompositeOperation = 'destination-in'; g.drawImage(base, 0, 0); // restore the clean outline
    }
    variants.set(key, c);
  }
  return c;
}
export const preload = (ids) => Promise.race([Promise.all(ids.map((id) => { const i = img(look(id).src); return i.ok ? 0 : new Promise((r) => { i.addEventListener('load', r, { once: true }); i.addEventListener('error', r, { once: true }); }); })), new Promise((r) => setTimeout(r, 6000))]);

/**
 * Draw a character standing at (x, y). `h` is the height in pixels.
 * o: { skin, flip, flash 0..1, alpha, rot, sx, sy, t }
 */
export function drawUnit(g, id, x, y, h, o = {}) {
  const pic = variant(id, o.skin); if (!pic) return false;
  const aura = o.skin && AURA[D.SKINS[o.skin]?.aura];
  g.save(); g.translate(x, y);
  if (aura) {
    const t = o.t || 0, G = g.createRadialGradient(0, -h * 0.42, h * 0.08, 0, -h * 0.42, h * 0.62); G.addColorStop(0, aura + '66'); G.addColorStop(1, aura + '00'); g.fillStyle = G; g.fillRect(-h, -h * 1.1, h * 2, h * 1.3);
    g.fillStyle = aura; for (let i = 0; i < 6; i++) { const k = (t * 0.45 + i / 6) % 1, a = i * 2.4 + t * 0.5; g.globalAlpha = Math.sin(k * Math.PI) * 0.85; g.beginPath(); g.arc(Math.cos(a) * h * 0.38, -k * h * 0.95, h * 0.017, 0, 7); g.fill(); } g.globalAlpha = 1;
  }
  if (o.alpha != null) g.globalAlpha = o.alpha;
  if (o.rot) g.rotate(o.rot);
  g.scale((o.flip ? -1 : 1) * (o.sx || 1), o.sy || 1);
  g.imageSmoothingQuality = 'high';
  g.drawImage(pic, -h / 2, -h * 0.965, h, h); // art sits about 3.5% above the bottom edge
  if (o.flash > 0) { g.globalAlpha = o.flash * (o.alpha ?? 1); g.drawImage(variant(id, null, 'flash'), -h / 2, -h * 0.965, h, h); }
  g.restore();
  return true;
}
/** Fill a card or portrait canvas. */
export function drawPortrait(g, id, w, h, { skin, t = 0 } = {}) {
  const s = Math.min(w, h) * 0.97, y = h / 2 + s / 2;
  const S = g.createRadialGradient(0, 0, 0, 0, 0, s * 0.38); S.addColorStop(0, 'rgba(4,6,12,.62)'); S.addColorStop(1, 'rgba(4,6,12,0)'); g.save(); g.translate(w / 2, y - s * 0.045); g.scale(1, 0.2); g.fillStyle = S; g.fillRect(-s, -s, s * 2, s * 2); g.restore();
  drawUnit(g, id, w / 2, y - s * 0.01 - Math.abs(Math.sin(t * 1.7)) * s * 0.012, s, { skin, t, sy: 1 + Math.sin(t * 3.4) * 0.008 });
}
