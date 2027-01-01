// Painted strongholds: cutouts of the ten fort stages, castle skins, damage, and the flags that fly above them.
// Everything that shows a base (home, map, battle, menus) draws through here.
import * as D from '../shared/data.js';
import { img } from './art.js';
import { flagSrc } from './flags.js';
import { calm } from './dom.js';

const TAU = Math.PI * 2, W = 1280, H = 720;
/** Cutout placement inside each 1280x720 painting, and where the flagpole stands. Produced by scripts/bake-art.js. */
export const KEEP = [null,
  { box: [158, 19, 907, 555], mast: [545, 34] }, { box: [94, 0, 1181, 715], mast: [820, 8] },
  { box: [13, 3, 1248, 710], mast: [803, 10] }, { box: [10, 10, 1259, 704], mast: [762, 78] },
  // Stages 5 to 10 have cutouts painted on their own, so their boxes are simply the size of the picture.
  { box: [0, 0, 860, 637], mast: [456, 6] }, { box: [0, 0, 860, 644], mast: [512, 100] }, { box: [0, 0, 860, 635], mast: [428, 116] },
  { box: [0, 0, 860, 617], mast: [480, 75] }, { box: [0, 0, 860, 653], mast: [540, 64] }, { box: [0, 0, 860, 645], mast: [482, 6] },
];
/** Points on the full paintings, in painting pixels: building pins, chimneys, flagpoles, and the parade ground. */
export const TOWN = [null,
  { pins: { keep: [548, 196], barracks: [396, 300], market: [800, 262], forge: [1052, 388], gate: [582, 478] }, smoke: [[672, 318, 1.2], [862, 212, 0.6], [212, 404, 0.6]], poles: [[546, 38, 46], [505, 402, 40], [660, 402, 40]], troops: [470, 600, 420, 64, 58], fires: [[672, 336]] },
  { pins: { keep: [826, 200], barracks: [604, 372], market: [948, 548], forge: [968, 372], gate: [366, 560] }, smoke: [[994, 200, 1.3], [672, 300, 0.6], [568, 262, 0.5]], poles: [[713, 80, 50], [298, 418, 40], [446, 470, 40]], troops: [530, 530, 300, 46, 50], fires: [[970, 374]] },
  { pins: { keep: [744, 324], barracks: [228, 350], market: [520, 420], forge: [112, 548], gate: [448, 584] }, smoke: [[170, 262, 0.6], [110, 490, 0.9], [285, 262, 0.5]], poles: [[579, 128, 44], [240, 462, 36], [960, 462, 36]], troops: [610, 412, 250, 52, 38], fires: [[110, 566]] },
  { pins: { keep: [760, 236], barracks: [430, 236], market: [566, 400], forge: [926, 420], gate: [438, 542] }, smoke: [[330, 250, 0.5], [1090, 300, 0.5]], poles: [[762, 78, 46], [428, 134, 36], [929, 266, 34]], troops: [440, 380, 220, 66, 34], fires: [] },
  { pins: { keep: [728, 250], barracks: [420, 240], market: [1090, 330], forge: [918, 330], gate: [405, 490] }, smoke: [[460, 60, 1], [700, 40, 0.8], [835, 40, 0.8], [985, 50, 0.8]], poles: [[416, 62, 46], [924, 140, 44], [1137, 140, 36]], troops: [590, 310, 170, 50, 30], fires: [[405, 520], [735, 240]] },
  { pins: { keep: [762, 240], barracks: [428, 290], market: [1100, 330], forge: [930, 400], gate: [430, 520] }, smoke: [[545, 70, 0.8], [675, 38, 0.8], [857, 58, 0.8], [948, 115, 0.8], [371, 135, 0.6]], poles: [[762, 56, 38], [429, 128, 40], [930, 235, 40]], troops: [440, 370, 240, 70, 36], fires: [] },
  { pins: { keep: [646, 190], barracks: [440, 250], market: [870, 230], forge: [880, 390], gate: [646, 470] }, smoke: [[500, 250, 0.5], [790, 250, 0.4]], poles: [[643, 42, 34], [178, 133, 36], [1094, 133, 34], [1076, 385, 40]], troops: [540, 500, 210, 60, 34], fires: [] },
  { pins: { keep: [622, 190], barracks: [520, 270], market: [840, 400], forge: [300, 400], gate: [434, 520] }, smoke: [[440, 370, 0.5], [880, 390, 0.5]], poles: [[317, 142, 40], [730, 128, 40], [1053, 155, 38], [1036, 370, 46]], troops: [500, 320, 240, 70, 36], fires: [] },
  { pins: { keep: [680, 130], barracks: [266, 300], market: [1000, 220], forge: [812, 325], gate: [450, 470] }, smoke: [], poles: [[546, 60, 36], [672, 50, 32], [852, 50, 32]], troops: [560, 240, 160, 36, 30], fires: [] },
  { pins: { keep: [750, 230], barracks: [400, 230], market: [560, 245], forge: [925, 280], gate: [440, 510] }, smoke: [], poles: [[548, 50, 36], [855, 45, 32], [1135, 190, 34]], troops: [450, 360, 240, 70, 36], fires: [] },
];

/* ---------------------------------------------------------------- cutouts */
export const keepSrc = (tier) => `/assets/bases/keep${tier}.webp`;
const cache = new Map();
/** Recolour a picture for a castle skin, or char it when the base has fallen. Keeps the painting's light and detail. */
function graded(src, castle, ruin) {
  const pic = img(src), pal = castle && castle !== 'oathkeep' && D.CASTLES[castle]?.pal;
  if (!pic.ok || (!pal && !ruin)) return pic.ok ? pic : null;
  const key = [src, pal ? castle : '', !!ruin].join(); let c = cache.get(key);
  if (!c) {
    c = document.createElement('canvas'); const w = (c.width = pic.naturalWidth), h = (c.height = pic.naturalHeight), g = c.getContext('2d'), wash = (mode, fill, a) => { g.globalCompositeOperation = mode; g.globalAlpha = a; g.fillStyle = fill; g.fillRect(0, 0, w, h); };
    g.drawImage(pic, 0, 0);
    if (pal) { const G = g.createLinearGradient(0, 0, 0, h); G.addColorStop(0, pal.roof || pal.stone); G.addColorStop(0.42, pal.roof || pal.stone); G.addColorStop(0.62, pal.stone); G.addColorStop(1, pal.stone2); wash('color', G, 0.36); wash('multiply', pal.stone, 0.42); wash('soft-light', pal.glow, 0.4); }
    if (ruin) { wash('saturation', '#777', 0.75); wash('multiply', '#6a5f66', 0.9); }
    g.globalAlpha = 1; g.globalCompositeOperation = 'destination-in'; g.drawImage(pic, 0, 0); cache.set(key, c);
  }
  return c;
}
export const keepArt = (tier, o = {}) => graded(keepSrc(tier), o.castle, o.ruin);
/** Paint the whole town of a stage at (x, y), `w` wide. Returns false until the pictures have loaded. */
export function drawTownArt(g, b, x, y, w) {
  const src = `/assets/bases/tier${b.tier}.webp`, pic = img(src), k = w / W, dressed = b.ruin || (b.castle && b.castle !== 'oathkeep'); if (!pic.ok) return false;
  const cut = b.tier > 4; // these cutouts do not line up with the town, so the whole painting takes the colours
  g.imageSmoothingQuality = 'high'; g.drawImage(dressed && cut ? graded(src, b.castle, b.ruin) : pic, x, y, w, H * k); if (!dressed || cut) return true;
  const skin = keepArt(b.tier, b); if (!skin) return false; const [a, c, sw, sh] = KEEP[b.tier].box; g.drawImage(skin, x + a * k, y + c * k, sw * k, sh * k); return true;
}
/** The town filling a w by h frame, centred on the keep, with its flags flying. */
export function drawTown(g, b, w, h, t = 0) {
  const T = TOWN[b.tier], k = Math.max(w / W, h / H), x = Math.min(0, Math.max(w - W * k, w / 2 - T.pins.keep[0] * k)), y = Math.min(0, (h - H * k) * 0.3);
  if (!drawTownArt(g, b, x, y, W * k)) return; g.save(); g.translate(x, y); g.scale(k, k);
  for (const [a, c, s] of T.smoke) smoke(g, a, c, 22 * s, t + a, { a: 0.24 * Math.min(1, s + 0.3) }); if (b.flag) for (const [a, c, s] of T.poles) waveFlag(g, b.flag, a, c, s, t + a * 0.01); g.restore();
}
/** The same picture, halved as often as needed, so small castles stay clean instead of speckled. */
export function sized(pic, key, px) {
  let w = pic.naturalWidth || pic.width; if (px * 1.6 > w) return pic; let n = 0; while (w / 2 > px * 0.95 && n < 4) { w /= 2; n++; } if (!n) return pic;
  const k = `m${n}|${key}`; let c = cache.get(k); if (!c) { const from = n > 1 ? sized(pic, key, w * 2) : pic; c = document.createElement('canvas'); c.width = Math.round(w); c.height = Math.round((w * (pic.naturalHeight || pic.height)) / (pic.naturalWidth || pic.width)); const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(from, 0, 0, c.width, c.height); cache.set(k, c); }
  return c;
}

/* ------------------------------------------------------- soft sprites, fx */
/** A soft round puff in any colour, painted once. */
export function puff(rgb) {
  let c = cache.get('p' + rgb);
  if (!c) { c = document.createElement('canvas'); c.width = c.height = 96; const g = c.getContext('2d'), G = g.createRadialGradient(48, 48, 0, 48, 48, 48); G.addColorStop(0, `rgba(${rgb},1)`); G.addColorStop(0.45, `rgba(${rgb},.5)`); G.addColorStop(1, `rgba(${rgb},0)`); g.fillStyle = G; g.fillRect(0, 0, 96, 96); cache.set('p' + rgb, c); }
  return c;
}
const put = (g, rgb, x, y, r, a) => { g.globalAlpha = a; g.drawImage(puff(rgb), x - r, y - r, r * 2, r * 2); };
/** A rising smoke column of roughly `s` pixels across. */
export function smoke(g, x, y, s, t, { dark = false, n = 7, a = 0.3 } = {}) {
  for (let i = 0; i < n; i++) { const k = (t * 0.13 + i / n) % 1; put(g, dark ? '44,38,42' : '226,224,220', x + Math.sin(k * 5 + i * 2 + t * 0.4) * s * 0.22 + k * k * s * 0.9, y - k * s * 3.2, s * (0.22 + k * 0.7), Math.sin(Math.min(1, k * 1.15) * Math.PI) * a); }
  g.globalAlpha = 1;
}
export function flames(g, x, y, s, t) {
  g.save(); g.globalCompositeOperation = 'lighter'; put(g, '255,120,30', x, y - s * 0.3, s * 1.5, 0.3 + Math.sin(t * 9 + x) * 0.07);
  for (let i = 0; i < 7; i++) { const k = (t * 1.25 + i / 7) % 1; put(g, k < 0.35 ? '255,214,120' : '255,112,28', x + Math.sin(i * 2.4 + t * 3) * s * 0.28 * (1 - k * 0.5), y - k * s * 1.25, s * 0.42 * (1 - k * 0.75), (1 - k) * 0.85); }
  g.restore();
}

/* ------------------------------------------------------------------ flags */
/** The player's flag as a small bitmap, falling back to the designed flag if an upload cannot load. */
function flagBitmap(f) {
  let i = img(flagSrc(f)); if (i.bad) i = img(flagSrc({ ...f, v: 0 })); if (!i.ok) return null;
  let c = cache.get(i.src); if (!c) { if (cache.size > 400) cache.clear(); c = document.createElement('canvas'); c.width = 192; c.height = 128; c.getContext('2d').drawImage(i, 0, 0, 192, 128); cache.set(i.src, c); }
  return c;
}
/** A flag rippling on its pole. (x, y) is the foot of the pole, `w` the width of the cloth. */
export function waveFlag(g, f, x, y, w, t, { pole = 1.25, n = 6 } = {}) {
  const c = f && flagBitmap(f); if (!c) return; n = Math.max(n, Math.min(40, Math.round((w * Math.abs(g.getTransform().a)) / 3))); const h = w * 0.66, top = y - w * pole, pw = Math.max(1.2, w * 0.055), sw = w / n; t = calm.matches ? 1 : t;
  g.save(); g.lineCap = 'round'; g.strokeStyle = '#20140a'; g.lineWidth = pw * 1.9; g.beginPath(); g.moveTo(x, y); g.lineTo(x, top - w * 0.05); g.stroke(); g.strokeStyle = '#d9a64a'; g.lineWidth = pw; g.stroke();
  for (let i = 0; i < n; i++) { const k = i / n, p = k * 5 - t * 4.2 + x * 0.05, dy = Math.sin(p) * h * 0.1 * (0.25 + k), s = Math.cos(p); g.drawImage(c, (i * 192) / n, 0, 192 / n, 128, x + i * sw, top + dy, sw + 0.6, h); g.globalAlpha = 0.28 * Math.abs(s) * (0.3 + k); g.fillStyle = s > 0 ? '#fff' : '#000'; g.fillRect(x + i * sw, top + dy, sw + 0.3, h); g.globalAlpha = 1; }
  g.fillStyle = '#ffe3a0'; g.beginPath(); g.arc(x, top - w * 0.07, pw * 1.5, 0, TAU); g.fill(); g.restore();
}

/**
 * Draw a stronghold standing with its base line at (x, y), `w` pixels wide.
 * b: { tier, castle, flag, ruin }, o: { t, flip, hp 0..1, flagW, shadow }
 */
export function drawKeep(g, b, x, y, w, { t = 0, flip = false, hp = 1, flagW = w * 0.2, shadow = true } = {}) {
  const K = KEEP[b.tier], full = keepArt(b.tier, b), pic = full && sized(full, [b.tier, b.castle, !!b.ruin].join(), w * Math.abs(g.getTransform().a)), [bx, by, bw, bh] = K.box, h = (w * bh) / bw, ruin = b.ruin; if (!pic) return h;
  if (shadow) { g.save(); g.translate(x, y - h * 0.1); g.scale(1, 0.3); put(g, '24,14,6', 0, 0, w * 0.6, 0.8); g.restore(); g.globalAlpha = 1; }
  g.save(); g.imageSmoothingQuality = 'high'; g.translate(x, 0); if (flip) g.scale(-1, 1); g.drawImage(pic, -w / 2, y - h, w, h); g.restore();
  const at = (px, py) => [x + (flip ? -1 : 1) * ((px - bx) / bw - 0.5) * w, y - h + ((py - by) / bh) * h];
  if (hp < 0.999 || ruin) { // the worse the damage, the more of it burns
    const hurt = ruin ? 1 : 1 - hp, spots = [[0.36, 0.5], [0.66, 0.42], [0.52, 0.66], [0.22, 0.62], [0.8, 0.64]], n = Math.ceil(hurt * 5);
    for (let i = 0; i < n; i++) { const a = x + (spots[i][0] - 0.5) * w, c = y - h + spots[i][1] * h, s = w * (0.07 + hurt * 0.05); cracks(g, a, c, s * 1.2, i, hurt); if (hurt > 0.3) flames(g, a, c + s * 0.4, s, t + i); smoke(g, a, c, s * 1.5, t + i * 3, { dark: true, a: 0.25 + hurt * 0.35, n: 6 }); }
  }
  if (b.flag && flagW) waveFlag(g, b.flag, ...at(...K.mast).map((v, i) => (i ? v + w * 0.02 : v)), flagW, t);
  return h;
}
function cracks(g, x, y, s, k, a) {
  g.save(); g.globalAlpha = Math.min(0.85, 0.35 + a); g.strokeStyle = '#160d0c'; g.lineWidth = Math.max(1, s * 0.09); g.beginPath();
  for (let i = 0; i < 5; i++) { const q = i * 1.3 + k; g.moveTo(x, y); g.lineTo(x + Math.cos(q) * s * 0.5, y + Math.sin(q) * s * 0.4); g.lineTo(x + Math.cos(q + 0.35) * s, y + Math.sin(q + 0.35) * s * 0.75); } g.stroke(); g.restore();
}
