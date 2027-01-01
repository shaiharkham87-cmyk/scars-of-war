// Character art. Every soldier and boss is a pre-rendered PNG; this module loads, tints, and draws them.
import * as D from '../shared/data.js';
import { warp } from './anim.js';
import { facingToView, viewSrc, hasMultiView, MULTI_VIEWS, TURN_ANGLES, stepTurn } from '../shared/view.js';
export { facingToView, viewSrc, hasMultiView, MULTI_VIEWS, TURN_ANGLES, stepTurn };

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
function resolveBase(id, view = 'front') {
  const L = look(id);
  if (view && view !== 'front' && hasMultiView(L.src)) {
    const vsrc = viewSrc(L.src, view), vf = img(vsrc);
    if (vf.ok) return { file: vf, src: vsrc, realView: true, L };
  }
  const f = img(L.src);
  return f.ok ? { file: f, src: L.src, realView: false, L } : null;
}
function variant(id, skin, mode, view = 'front') {
  const r = resolveBase(id, view);
  if (!r) return null;
  const { file, src, realView, L } = r;
  let base = file; if (L.solid && !realView) { base = variants.get(src); if (!base) variants.set(src, (base = solid(file))); }
  const tint = skin ? SKIN_TINT(skin) : L.tint;
  if (!tint && !mode) return base;
  const key = `${src}|${tint}|${skin}|${mode || ''}`;
  let c = variants.get(key);
  if (!c) {
    c = document.createElement('canvas'); c.width = file.naturalWidth; c.height = file.naturalHeight;
    const g = c.getContext('2d'); g.drawImage(base, 0, 0);
    if (mode) { const [how, step] = mode.split(':'); g.drawImage(variant(id, skin, null, view), 0, 0); g.globalCompositeOperation = 'source-atop'; g.globalAlpha = step / 5; g.fillStyle = how === 'hurt' ? '#ff2a1a' : '#fff'; g.fillRect(0, 0, c.width, c.height); } else {
      g.globalCompositeOperation = 'color'; g.globalAlpha = skin ? 0.72 : 0.62; g.fillStyle = tint; g.fillRect(0, 0, c.width, c.height);
      if (skin) { const t = D.SKINS[skin].pal.trim || '#fff', G = g.createLinearGradient(0, 0, 0, c.height); G.addColorStop(0, t); G.addColorStop(0.6, 'rgba(0,0,0,0)'); g.globalCompositeOperation = 'soft-light'; g.globalAlpha = 0.7; g.fillStyle = G; g.fillRect(0, 0, c.width, c.height); }
      g.globalAlpha = 1; g.globalCompositeOperation = 'destination-in'; g.drawImage(base, 0, 0); // restore the clean outline
    }
    variants.set(key, c);
  }
  return c;
}
/**
 * The same painting, standing in the light: a bright rim toward the sun, shade down the far side, darker feet, and a sliver of its own
 * thickness behind it. Nothing is repainted, so the style stays exactly as it was. The sun is at the upper left of the screen, so a picture
 * that will be drawn mirrored is lit from its other side. pitch: 1 faces us, 0 is side on, -1 shows its back.
 */
const reliefs = new Map();
export function relief(pic, key, mirror = false, pitch = 0, thick = 0.016) {
  const k = `${key}|${mirror ? 1 : 0}${pitch}`; let c = reliefs.get(k); if (c) return c;
  const w = pic.naturalWidth || pic.width, h = pic.naturalHeight || pic.height, sun = mirror ? 1 : -1, make = () => { const q = document.createElement('canvas'); q.width = w; q.height = h; return q; }, tmp = make(), z = tmp.getContext('2d'); c = make(); const g = c.getContext('2d');
  const wash = (mode, a, x0, y0, x1, y1, ...stops) => { const G = g.createLinearGradient(x0, y0, x1, y1); stops.forEach((s, i) => G.addColorStop(i / (stops.length - 1), s)); g.globalCompositeOperation = mode; g.globalAlpha = a; g.fillStyle = G; g.fillRect(0, 0, w, h); };
  const shape = (color, a, dx, dy) => { z.globalCompositeOperation = 'source-over'; z.globalAlpha = 1; z.clearRect(0, 0, w, h); z.drawImage(pic, 0, 0); z.globalCompositeOperation = dx == null ? 'source-atop' : 'source-in'; z.globalAlpha = a; z.fillStyle = color; z.fillRect(0, 0, w, h); z.globalAlpha = 1; if (dx != null) { z.globalCompositeOperation = 'destination-out'; z.drawImage(pic, dx, dy); } };
  const lit = sun < 0 ? 0 : w, d = Math.max(1, w * 0.011);
  g.drawImage(pic, 0, 0);
  if (pitch > 0) { wash('soft-light', 0.5, 0, 0, 0, h, '#ffe9c0', '#fff3dc', '#806a58'); wash('multiply', 0.3, lit, 0, w - lit, 0, '#ffffff', '#ffffff', '#6f7396'); } else if (pitch < 0) { wash('multiply', 0.55, 0, 0, 0, h, '#c3c8e2', '#8f94b8', '#6a6c90'); wash('soft-light', 0.4, lit, 0, w - lit, 0, '#ffe2ac', '#808080', '#39405e'); } else { wash('soft-light', 0.5, lit, 0, w - lit, h * 0.25, '#fff0cc', '#808080', '#2e3450'); wash('multiply', 0.4, lit, 0, w - lit, 0, '#ffffff', '#f4f2f6', '#6c7198'); }
  wash('multiply', 0.5, 0, h * 0.62, 0, h, '#ffffff', '#5d5a72');
  g.globalAlpha = 1; g.globalCompositeOperation = 'destination-in'; g.drawImage(pic, 0, 0);
  shape('#1a1834', 1, sun * d * 1.5, -d * 1.2); g.globalCompositeOperation = 'source-over'; g.globalAlpha = 0.34; g.drawImage(tmp, 0, 0);
  shape(pitch < 0 ? '#ffe6b4' : '#fff4d6', 1, -sun * d, d); g.globalCompositeOperation = 'screen'; g.globalAlpha = pitch < 0 ? 0.62 : 0.46; g.drawImage(tmp, 0, 0);
  if (thick) { shape('#0e0c18', 0.74); g.globalCompositeOperation = 'destination-over'; g.globalAlpha = 1; for (const n of [0.5, 1]) g.drawImage(tmp, -sun * w * thick * n * (pitch ? 0.6 : 1), h * thick * 0.35 * n); }
  reliefs.set(k, c); return c;
}
/** Let go of the lit copies when a battle is over. */
export const dropReliefs = () => reliefs.clear();
export const preload = (ids) => Promise.race([Promise.all(ids.map((id) => { const i = img(look(id).src); return i.ok ? 0 : new Promise((r) => { i.addEventListener('load', r, { once: true }); i.addEventListener('error', r, { once: true }); }); })), new Promise((r) => setTimeout(r, 6000))]);

/**
 * Draw a character standing at (x, y). `h` is the height in pixels.
 * o: { lit (stand in the battlefield's light), pitch -1..1 (see relief()), skin, flip, flash 0..1, hurt 0..1 (the red that follows the white), alpha, rot, sx, sy, t, bend (see warp() in anim.js) }
 */
export function drawUnit(g, id, x, y, h, o = {}) {
  const reqView = o.view || 'front', res = resolveBase(id, reqView);
  if (!res) return false;
  let pic = variant(id, o.skin, null, reqView); if (!pic) return false;
  const left = !!res.L.left, realView = res.realView, mirror = realView ? (o.mirror != null ? !!o.mirror : !!o.flip) : (!o.flip === left), bend = o.bend;
  const relPitch = realView ? (reqView === 'back' ? -1 : 0) : Math.round(o.pitch || 0);
  if (o.lit) pic = relief(pic, `${id}|${o.skin || ''}|${realView ? reqView : 'front'}`, mirror, relPitch);
  const aura = o.skin && AURA[D.SKINS[o.skin]?.aura];
  g.save(); g.translate(x, y);
  if (aura) {
    const t = o.t || 0, G = g.createRadialGradient(0, -h * 0.42, h * 0.08, 0, -h * 0.42, h * 0.62); G.addColorStop(0, aura + '66'); G.addColorStop(1, aura + '00'); g.fillStyle = G; g.fillRect(-h, -h * 1.1, h * 2, h * 1.3);
    g.fillStyle = aura; for (let i = 0; i < 6; i++) { const k = (t * 0.45 + i / 6) % 1, a = i * 2.4 + t * 0.5; g.globalAlpha = Math.sin(k * Math.PI) * 0.85; g.beginPath(); g.arc(Math.cos(a) * h * 0.38, -k * h * 0.95, h * 0.017, 0, 7); g.fill(); } g.globalAlpha = 1;
  }
  if (o.alpha != null) g.globalAlpha = o.alpha;
  if (o.rot) g.rotate(o.rot);
  if (o.pitch) g.transform(1, 0, o.pitch * (o.flip ? 0.05 : -0.05), 1 - Math.abs(o.pitch) * 0.035, 0, 0); // walking toward us or away tips the whole figure a little
  g.scale((mirror ? -1 : 1) * (o.sx || 1), o.sy || 1);
  g.imageSmoothingQuality = 'high';
  const how = o.flash > 0.1 ? 'flash' : o.hurt > 0.1 ? 'hurt' : null, p = how ? variant(id, o.skin, `${how}:${Math.ceil(o[how] * 5)}`, reqView) : pic; // the wash is part of the picture, so the bands of a bent figure never show
  if (bend && (o.alpha ?? 1) > 0.99) warp(g, p, h, bend, (!realView && left) ? -1 : 1, (o.pitch || 0) * 0.13); else g.drawImage(p, -h / 2, -h * 0.965, h, h); // art sits about 3.5% above the bottom edge
  g.restore();
  return true;
}
/** Fill a card or portrait canvas. */
export function drawPortrait(g, id, w, h, { skin, t = 0, view = 'front', mirror = false, sx = 1 } = {}) {
  const s = Math.min(w, h) * 0.97, y = h / 2 + s / 2;
  const S = g.createRadialGradient(0, 0, 0, 0, 0, s * 0.38); S.addColorStop(0, 'rgba(4,6,12,.62)'); S.addColorStop(1, 'rgba(4,6,12,0)'); g.save(); g.translate(w / 2, y - s * 0.045); g.scale(1, 0.2); g.fillStyle = S; g.fillRect(-s, -s, s * 2, s * 2); g.restore();
  drawUnit(g, id, w / 2, y - s * 0.01 - Math.abs(Math.sin(t * 1.7)) * s * 0.012, s, { skin, t, view, mirror, flip: mirror, sx, sy: 1 + Math.sin(t * 3.4) * 0.008 });
}
