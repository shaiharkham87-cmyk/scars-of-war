// Character art. Every soldier and boss is a pre-rendered PNG; this module loads, tints, and draws them.
import * as D from '../shared/data.js';
import { warp } from './anim.js';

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
  return { src: `/assets/${u?.monster ? 'monsters' : 'units'}/${u?.art || id}.png`, solid: !!u?.monster, left: !!u?.left, tint: u?.tint || null, scale: u?.token ? 0.74 : 0.86 + Math.min(0.3, (u?.size || 0.45) * 0.34) };
}
const SKIN_TINT = (k) => { const p = D.SKINS[k]?.pal; return p && (p.cloth || p.scale || p.feather || p.body); };
const AURA = { gold: '#ffd76a', frost: '#bfeaff', ember: '#ff7a3c', azure: '#62b8ff', shadow: '#a45cff', petal: '#ffb0d2' };

/**
 * The beasts were painted on black, and cutting them out also cut away their darkest shadows, so the ground showed through them.
 * This finds the outline of the body (gaps closed, holes filled) and lays the lost shadow back under the paint.
 */
function solid(base) {
  const w = base.naturalWidth, h = base.naturalHeight, c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true }); c.width = w; c.height = h; g.drawImage(base, 0, 0);
  const im = g.getImageData(0, 0, w, h), px = im.data, tiny = document.createElement('canvas'), q = tiny.getContext('2d'), soft = document.createElement('canvas'), z = soft.getContext('2d', { willReadFrequently: true }); tiny.width = tiny.height = 20; soft.width = w; soft.height = h; q.imageSmoothingQuality = z.imageSmoothingQuality = 'high'; q.drawImage(base, 0, 0, 20, 20); z.drawImage(tiny, 0, 0, w, h);
  const hue = z.getImageData(0, 0, w, h).data, // the average colour around each spot, which the lost shadows take on, darkened
    R = Math.round(w * 0.031), P = R + 1, W = w + P * 2, H = h + P * 2, far = 1e6;
  /** Distance from every pixel to the nearest one where `on` is true (two-pass chamfer). */
  const reach = (on) => {
    const d = new Float32Array(W * H); for (let i = 0; i < d.length; i++) d[i] = on(i) ? 0 : far;
    const near = (i, j, k) => { if (d[j] + k < d[i]) d[i] = d[j] + k; };
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if (x) near(i, i - 1, 1); if (y) { near(i, i - W, 1); if (x) near(i, i - W - 1, 1.41); if (x < W - 1) near(i, i - W + 1, 1.41); } }
    for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) { const i = y * W + x; if (x < W - 1) near(i, i + 1, 1); if (y < H - 1) { near(i, i + W, 1); if (x) near(i, i + W - 1, 1.41); if (x < W - 1) near(i, i + W + 1, 1.41); } }
    return d;
  };
  const ink = reach((i) => { const x = (i % W) - P, y = Math.floor(i / W) - P; return x >= 0 && y >= 0 && x < w && y < h && px[(y * w + x) * 4 + 3] > 36; });
  const out = new Uint8Array(W * H), todo = [0]; out[0] = 1; // everything the outside can reach without slipping through a gap
  while (todo.length) { const i = todo.pop(), x = i % W; for (const j of [x ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < W * H && !out[j] && ink[j] > R) { out[j] = 1; todo.push(j); } }
  const deep = reach((i) => out[i]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, a = px[i + 3] / 255, body = Math.max(0, Math.min(1, (deep[(y + P) * W + x + P] - R - 0.5) / 2)), A = a + body * (1 - a); if (A <= a) continue;
    const keep = Math.min(1, a * 1.8) / A; for (let k = 0; k < 3; k++) px[i + k] = Math.min(255, px[i + k] * Math.min(1, keep) + (8 + hue[i + k] * 0.34) * Math.max(0, 1 - keep)); px[i + 3] = A * 255; // faint paint comes back at nearly full strength
  }
  g.putImageData(im, 0, 0); return c;
}
/** A cached recoloured copy: skins shift the costume colours, and `mode` washes it white or red after a hit, in fifths ("flash:3"). */
function variant(id, skin, mode) {
  const L = look(id), file = img(L.src);
  if (!file.ok) return null;
  let base = file; if (L.solid) { base = variants.get(L.src); if (!base) variants.set(L.src, (base = solid(file))); }
  const tint = skin ? SKIN_TINT(skin) : L.tint;
  if (!tint && !mode) return base;
  const key = `${L.src}|${tint}|${skin}|${mode || ''}`;
  let c = variants.get(key);
  if (!c) {
    c = document.createElement('canvas'); c.width = file.naturalWidth; c.height = file.naturalHeight;
    const g = c.getContext('2d'); g.drawImage(base, 0, 0);
    if (mode) { const [how, step] = mode.split(':'); g.drawImage(variant(id, skin), 0, 0); g.globalCompositeOperation = 'source-atop'; g.globalAlpha = step / 5; g.fillStyle = how === 'hurt' ? '#ff2a1a' : '#fff'; g.fillRect(0, 0, c.width, c.height); } else {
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
 * o: { skin, flip, flash 0..1, hurt 0..1 (the red that follows the white), alpha, rot, sx, sy, t, bend (see warp() in anim.js) }
 */
export function drawUnit(g, id, x, y, h, o = {}) {
  const pic = variant(id, o.skin); if (!pic) return false; const left = look(id).left, bend = o.bend && (left ? { ...o.bend, lean: -o.bend.lean } : o.bend); // some beasts were painted facing left
  const aura = o.skin && AURA[D.SKINS[o.skin]?.aura];
  g.save(); g.translate(x, y);
  if (aura) {
    const t = o.t || 0, G = g.createRadialGradient(0, -h * 0.42, h * 0.08, 0, -h * 0.42, h * 0.62); G.addColorStop(0, aura + '66'); G.addColorStop(1, aura + '00'); g.fillStyle = G; g.fillRect(-h, -h * 1.1, h * 2, h * 1.3);
    g.fillStyle = aura; for (let i = 0; i < 6; i++) { const k = (t * 0.45 + i / 6) % 1, a = i * 2.4 + t * 0.5; g.globalAlpha = Math.sin(k * Math.PI) * 0.85; g.beginPath(); g.arc(Math.cos(a) * h * 0.38, -k * h * 0.95, h * 0.017, 0, 7); g.fill(); } g.globalAlpha = 1;
  }
  if (o.alpha != null) g.globalAlpha = o.alpha;
  if (o.rot) g.rotate(o.rot);
  g.scale((!o.flip === left ? -1 : 1) * (o.sx || 1), o.sy || 1);
  g.imageSmoothingQuality = 'high';
  const how = o.flash > 0.1 ? 'flash' : o.hurt > 0.1 ? 'hurt' : null, p = how ? variant(id, o.skin, `${how}:${Math.ceil(o[how] * 5)}`) : pic; // the wash is part of the picture, so the bands of a bent figure never show
  if (bend && (o.alpha ?? 1) > 0.99) warp(g, p, h, bend); else g.drawImage(p, -h / 2, -h * 0.965, h, h); // art sits about 3.5% above the bottom edge
  g.restore();
  return true;
}
/** Fill a card or portrait canvas. */
export function drawPortrait(g, id, w, h, { skin, t = 0 } = {}) {
  const s = Math.min(w, h) * 0.97, y = h / 2 + s / 2;
  const S = g.createRadialGradient(0, 0, 0, 0, 0, s * 0.38); S.addColorStop(0, 'rgba(4,6,12,.62)'); S.addColorStop(1, 'rgba(4,6,12,0)'); g.save(); g.translate(w / 2, y - s * 0.045); g.scale(1, 0.2); g.fillStyle = S; g.fillRect(-s, -s, s * 2, s * 2); g.restore();
  drawUnit(g, id, w / 2, y - s * 0.01 - Math.abs(Math.sin(t * 1.7)) * s * 0.012, s, { skin, t, sy: 1 + Math.sin(t * 3.4) * 0.008 });
}
