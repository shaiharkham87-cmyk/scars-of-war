// Painted strongholds: one fort design per Fort Level, castle skins, damage, and the flags that fly above them.
// Everything that shows a base (home, map, battle, menus) draws through here.
import * as D from '../shared/data.js';
import { fortDesign } from '../shared/forts.js';
import { img, relief } from './art.js';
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
/** Which of the 50 forts a drawing subject stands for. */
export function artLevel(b) {
  const n = (x) => Math.max(1, Math.min(D.MAX_FORT_LEVEL, Math.round(Number(x)) || 1));
  if (!b) return 1;
  if (b.fortLevel != null) return n(b.fortLevel);
  if (b.lvl != null && b.tier != null) return n(D.fortLevel(b));
  if (typeof b.fort === 'number') return n(b.fort);
  if (b.tier != null) return n(D.firstLevel(b.tier));
  return 1;
}
export const keepSrc = (b) => '/assets/forts/' + fortDesign(typeof b === 'object' ? artLevel(b) : b).file;
export function keepFrame(b) {
  const level = typeof b === 'object' ? artLevel(b) : Math.max(1, Math.min(50, Math.round(Number(b)) || 1));
  const d = fortDesign(level), [x0, y0, x1] = d.box;
  return { level, box: [0, 0, 860, 760], mast: [Math.round((x0 + x1) / 2), Math.max(0, y0 - 6)], design: d };
}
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
export const keepArt = (b, o = {}) => graded(keepSrc(typeof b === 'object' ? { ...b, ...o } : { tier: b, ...o }), o.castle ?? (typeof b === 'object' ? b.castle : undefined), o.ruin ?? (typeof b === 'object' ? b.ruin : undefined));
/** Paint the whole town of a stage at (x, y), `w` wide. Returns false until the pictures have loaded. */
export function townRect(b, w = W, h = H) {
  const d = fortDesign(artLevel(b)), [, y0, , y1] = d.box;
  let fw = w * 0.72, fh = (fw * 760) / 860, fy = h * 0.96 - fh;
  if (fy + (y0 / 760) * fh < h * 0.04) {
    const maxFh = (h * 0.92) / Math.max(0.25, (y1 - y0) / 760);
    fh = Math.min(fh, maxFh);
    fw = (fh * 860) / 760;
    fy = h * 0.96 - (y1 / 760) * fh;
  }
  return { fx: w * 0.5 - fw / 2, fy, fw, fh, d };
}
export function townAnchors(b) {
  const { fx, fy, fw, fh, d } = townRect(b, W, H), [x0, y0, x1, y1] = d.box;
  const left = fx + (x0 / 860) * fw, right = fx + (x1 / 860) * fw, top = fy + (y0 / 760) * fh, bottom = fy + (y1 / 760) * fh;
  const cx = (left + right) / 2, bw = right - left, bh = bottom - top;
  const cl = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const pins = {
    keep: [cx, cl(top + bh * 0.28, 155, 345)],
    barracks: [cl(left + bw * 0.24, 230, 560), cl(top + bh * 0.50, 225, 470)],
    market: [cl(left + bw * 0.76, 720, 1050), cl(top + bh * 0.48, 225, 470)],
    forge: [cl(left + bw * 0.70, 700, 1030), cl(top + bh * 0.72, 340, 540)],
    gate: [cl(left + bw * 0.34, 270, 580), cl(top + bh * 0.72, 340, 540)],
  };
  const poles = [[cx, cl(top + 8, 44, 340), 40]];
  const smokePts = d.level <= 45 ? [[cx + bw * 0.14, top + bh * 0.38, 0.7]] : [];
  const troops = [cx - bw * 0.22, cl(bottom - 26, 480, 595), bw * 0.44, 34, 46];
  return { pins, poles, smoke: smokePts, troops, fires: [] };
}
export function drawTownArt(g, b, x, y, w) {
  const fort = keepArt(b, b);
  if (!fort) return false;
  const h = H * (w / W);
  g.imageSmoothingQuality = 'high';
  const sky = g.createLinearGradient(0, y, 0, y + h);
  sky.addColorStop(0, '#8fb4d4'); sky.addColorStop(0.42, '#d7c49a'); sky.addColorStop(0.62, '#7d9a55'); sky.addColorStop(1, '#3e5a32');
  g.fillStyle = sky; g.fillRect(x, y, w, h);
  g.fillStyle = 'rgba(62, 84, 42, 0.55)'; g.beginPath(); g.ellipse(x + w * 0.5, y + h * 0.78, w * 0.42, h * 0.16, 0, 0, Math.PI * 2); g.fill();
  const { fx, fy, fw, fh } = townRect(b, w, h);
  g.drawImage(fort, x + fx, y + fy, fw, fh);
  return true;
}

/** The town filling a w by h frame, centred on the keep, with its flags flying. */
export function drawTown(g, b, w, h, t = 0) {
  const T = townAnchors(b), k = Math.max(w / W, h / H), x = Math.min(0, Math.max(w - W * k, w / 2 - T.pins.keep[0] * k)), y = Math.min(0, (h - H * k) * 0.3);
  if (!drawTownArt(g, b, x, y, W * k)) return; g.save(); g.translate(x, y); g.scale(k, k);
  for (const [a, c, s] of T.smoke) smoke(g, a, c, 22 * s, t + a, { a: 0.24 * Math.min(1, s + 0.3) }); if (b.scars || b.ruin) drawTownScars(g, b.tier, b.scars || RUINED, t, b); if (b.flag) for (const [a, c, s] of T.poles) waveFlag(g, b.flag, a, c, s, t + a * 0.01); g.restore();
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
export function smoke(g, x, y, s, t, { dark = false, rgb = dark ? '44,38,42' : '226,224,220', n = 7, a = 0.3 } = {}) {
  for (let i = 0; i < n; i++) { const k = (t * 0.13 + i / n) % 1; put(g, rgb, x + Math.sin(k * 5 + i * 2 + t * 0.4) * s * 0.22 + k * k * s * 0.9, y - k * s * 3.2, s * (0.22 + k * 0.7), Math.sin(Math.min(1, k * 1.15) * Math.PI) * a); }
  g.globalAlpha = 1;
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

/* ------------------------------------------------- damage, section by section */
/**
 * Where each section stands in each painting: [walls, gates and towers, keep], in hundredths of the picture's width, both across and down.
 * A section shows its first wound at its first point, and spreads to the others as it gets worse.
 */
const WOUNDS = [null,
  [[[26.6, 42], [67, 45], [13.5, 34]], [[46.5, 47], [51, 45]], [[42.5, 11], [43, 19]]], [[[40.6, 50], [72, 55], [86, 22]], [[22.3, 48], [16.5, 42]], [[61, 9.5], [52.5, 15]]],
  [[[53, 48], [19, 43], [87.5, 38]], [[34.7, 49], [45, 47]], [[63, 14], [58, 27]]], [[[60, 47], [15.6, 35], [74, 48]], [[33, 42.5], [54.7, 44]], [[59, 13], [52, 19]]],
  [[[55, 48.5], [17, 41], [83, 42]], [[33, 51], [69.5, 45]], [[52.7, 12], [47.7, 25]]], [[[50, 51.5], [15.6, 41], [73.5, 54]], [[33, 47], [43.5, 47.6]], [[59.5, 16], [55.5, 23.5]]],
  [[[18, 51.5], [83, 51.5], [11.7, 26.5]], [[50, 59], [50, 40.5]], [[50, 19], [54, 29]]], [[[54, 61], [19, 50], [83, 48.5]], [[42, 51.5], [62.5, 54.7]], [[54, 19], [46, 28]]],
  [[[51.5, 54.7], [86, 42], [9.5, 36]], [[22, 58], [42.5, 51.5]], [[51.5, 29.7], [61, 36.7]]], [[[50, 63], [76.5, 63], [9.4, 50]], [[27.8, 58.5], [36.4, 58.6]], [[54.7, 17], [54, 29.7]]],
];
/** The same for the full town paintings of stages 5 to 10, in painting pixels. Earlier towns share their points with the cutout. */
const TOWN_WOUNDS = {
  5: [[[580, 560], [1090, 540], [220, 400]], [[390, 480], [860, 550]], [[750, 120], [930, 280]]], 6: [[[640, 530], [940, 600], [200, 420]], [[420, 510], [550, 520]], [[760, 150], [936, 320]]],
  7: [[[340, 520], [960, 530], [120, 220]], [[644, 440], [644, 560]], [[644, 180], [600, 240]]], 8: [[[640, 540], [930, 580], [200, 420]], [[424, 524], [1060, 500]], [[640, 260], [900, 420]]],
  9: [[[750, 500], [260, 390], [1000, 410]], [[456, 476], [680, 430]], [[670, 100], [810, 360]]], 10: [[[640, 530], [940, 580], [260, 430]], [[430, 516], [556, 530]], [[670, 120], [790, 180]]],
};
/** One wound point of a section, as fractions of the cutout's width across and of its height down. */
export function woundAt(tier, part, i = 0) {
  const frame = keepFrame(typeof tier === 'object' ? tier : { tier });
  const [x0, y0, x1, y1] = frame.design.box, bw = 860, bh = 760;
  const spots = [
    [[0.22, 0.72], [0.78, 0.72], [0.50, 0.84]],
    [[0.50, 0.62], [0.38, 0.58]],
    [[0.50, 0.28], [0.50, 0.42]],
  ];
  const p = spots[Math.max(0, Math.min(2, part))][i] || spots[0][0];
  const px = x0 + (x1 - x0) * p[0], py = y0 + (y1 - y0) * p[1];
  return [px / bw, py / bh];
}
const townWound = (tier, part, i) => { if (TOWN_WOUNDS[tier]) return TOWN_WOUNDS[tier][part][i]; const [x, y, w] = KEEP[tier].box, p = WOUNDS[tier][part][i]; return [x + (p[0] / 100) * w, y + (p[1] / 100) * w]; };

const dice = (n) => () => { n = (n * 16807) % 2147483647; return n / 2147483647; };
/** Broken masonry, painted once per shape and depth: soot, cracks that fork, and from depth 2 a hole with torn edges and fallen stones. */
function wound(depth, seed) {
  const key = `w${depth}${seed}`; let c = cache.get(key); if (c) return c;
  c = document.createElement('canvas'); c.width = c.height = 128; cache.set(key, c); const g = c.getContext('2d'), r = dice(seed * 977 + 131), J = (n) => (r() - 0.5) * 2 * n; g.translate(64, 66); g.lineCap = g.lineJoin = 'round'; for (let i = 0; i < 5; i++) r();
  g.globalAlpha = 0.12 + depth * 0.13; g.drawImage(puff('12,8,8'), -24 - depth * 4, -38 - depth * 5, 48 + depth * 8, 62 + depth * 7); g.globalAlpha = 1; // soot licks upward
  const reach = 20 + depth * 9, arms = 3 + depth, lines = []; for (let i = 0; i < arms; i++) { let a = ((i + r() * 0.7) / arms) * TAU, x = 0, y = 0; for (let k = 0; k < 6; k++) { a += (k % 2 ? 1 : -1) * (0.35 + r() * 0.6); const L = (reach / 6) * (0.7 + r() * 0.7), u = x + Math.cos(a) * L, v = y + Math.sin(a) * L; lines.push([x, y, u, v, 1 - k / 6.5]); if ((k === 2 || k === 3) && r() < 0.55) { const b = a + (r() < 0.5 ? -1 : 1); lines.push([u, v, u + Math.cos(b) * L * 1.3, v + Math.sin(b) * L * 1.3, 0.3]); } x = u; y = v; } }
  for (const [dx, color, wide] of [[1.1, 'rgba(255,234,200,.3)', 0.8], [0, 'rgba(14,8,8,.92)', 1]]) { g.strokeStyle = color; for (const [x, y, u, v, k] of lines) { g.lineWidth = (0.5 + k * (1 + depth * 0.42)) * wide; g.beginPath(); g.moveTo(x + dx, y + dx); g.lineTo(u + dx, v + dx); g.stroke(); } }
  if (depth > 1) { // the hole follows the courses of stone, so its edge runs in steps
    const R = 4 + depth * 3.1, pts = [], step = 3.2, snap = (v) => Math.round(v / step) * step; let lx = null, ly = null; for (let i = 0; i < 15; i++) { const a = (i / 15) * TAU, q = R * (0.62 + r() * 0.62), x = snap(Math.cos(a) * q * 0.86) + J(0.5), y = snap(Math.sin(a) * q * 1.2) + J(0.5); if (lx != null) pts.push(i % 2 ? [x, ly] : [lx, y]); pts.push([x, y]); lx = x; ly = y; }
    const hole = (ox, oy, k = 1) => { g.beginPath(); pts.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](x * k + ox, y * k + oy)); g.closePath(); };
    hole(1.5, 1.7, 1.06); g.fillStyle = '#cbb592'; g.globalAlpha = 0.62; g.fill(); hole(0.5, 0.6, 1.05); g.globalAlpha = 1; g.fillStyle = '#54443a'; g.fill(); hole(0, 0); g.fillStyle = '#070405'; g.fill(); // the far side of the wall catches the sun
    if (depth > 2) { g.save(); hole(0, 0); g.clip(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.16 * (depth - 1); g.drawImage(puff('255,96,24'), -R, R * 0.35, R * 2, R * 1.5); g.restore(); }
    for (let i = 0; i < 4 + depth * 4; i++) { const x = J(R * 1.5), y = R * (1.15 + r() * 0.55), q = 1 + r() * (1.1 + depth * 0.45); g.beginPath(); g.moveTo(x - q, y + q * 0.5); g.lineTo(x - q * 0.5, y - q * 0.7); g.lineTo(x + q * 0.8, y - q * 0.5); g.lineTo(x + q, y + q * 0.6); g.closePath(); g.fillStyle = ['#a3927a', '#776858', '#574a41'][i % 3]; g.fill(); g.strokeStyle = 'rgba(16,10,8,.75)'; g.lineWidth = 0.7; g.stroke(); }
  }
  return c;
}
/** One tongue of fire, painted once: a white-hot foot, orange body, and a red tip that bends over. */
function tongue() {
  let c = cache.get('tongue'); if (c) return c; c = document.createElement('canvas'); c.width = 72; c.height = 120; cache.set('tongue', c); const g = c.getContext('2d'); g.globalCompositeOperation = 'lighter';
  for (const [rgb, top, wide, a] of [['214,46,10', 0, 1, 0.34], ['255,118,24', 0.2, 0.78, 0.36], ['255,214,110', 0.48, 0.5, 0.4]]) for (let i = 0; i < 22; i++) { const k = top + (i / 21) * (1 - top), q = (1 - top ? (k - top) / (1 - top) : 0), R = 25 * wide * Math.sin(Math.min(1, 0.06 + q * 0.95) ** 0.8 * Math.PI * 0.62); put(g, rgb, 36 + Math.sin((1 - k) * 2.6) * 9 * (1 - k), 12 + k * 82, Math.max(2, R), a * (0.35 + q * 0.5)); }
  return c;
}
/** A fire of several tongues that lick and sway, `s` being about a third of its height. */
export function blaze(g, x, y, s, t, n = 3) {
  const c = tongue(); g.save(); g.globalCompositeOperation = 'lighter'; put(g, '255,110,30', x, y - s * 0.4, s * 2, 0.3 + Math.sin(t * 9 + x) * 0.07); g.globalAlpha = 0.95;
  for (let i = 0; i < n; i++) { const p = t * (7 + i * 1.3) + i * 2.1, mid = i - (n - 1) / 2, tall = s * (2.5 - Math.abs(mid) * 0.7) * (0.86 + Math.sin(p) * 0.16 + Math.sin(p * 2.3) * 0.07), wide = tall * 0.56; g.save(); g.translate(x + mid * s * 0.5, y); g.transform(i % 2 ? -1 : 1, 0, Math.sin(p * 0.7) * 0.16, 1, 0, 0); g.drawImage(c, -wide / 2, -tall * 0.94, wide, tall); g.restore(); }
  for (let i = 0; i < 2; i++) { const k = (t * 0.9 + i * 0.5) % 1; put(g, '255,190,90', x + Math.sin(k * 7 + i * 3) * s * 0.5, y - s * (0.6 + k * 2.9), s * 0.13, (1 - k) * 0.9); } g.restore();
}
/**
 * Every wound of a fort: cracks first, then a breach, smoke, and fire, each on the section that took the damage.
 * scars: 0 to 1 per section. `at(part, i)` gives the spot on screen, `s` the size of a wound, `lite` draws only the worst of each section, for tiny forts.
 */
function drawScars(g, scars, at, s, t, lite = false, haze = '44,38,42') {
  const burning = []; for (let p = 0; p < 3; p++) {
    const f = scars[p]; if (!(f > 0)) continue; const n = WOUNDS[1][p].length;
    for (let i = 0; i < (lite ? 1 : n); i++) { const deep = Math.min(1, f * n - i * 0.85); if (deep <= 0) break; const [x, y] = at(p, i), q = s * (0.85 + deep * 0.5), depth = Math.min(4, 1 + Math.floor(deep * 3.4)); g.globalAlpha = 1; g.drawImage(wound(depth, p * 3 + i), x - q * 1.25, y - q * 1.15, q * 2.5, q * 2.5); if (deep > 0.3) burning.push(x, y, q, deep, p * 5 + i * 2); }
  }
  for (let k = 0; k < burning.length; k += 5) { const x = burning[k], y = burning[k + 1], q = burning[k + 2], deep = burning[k + 3], o = burning[k + 4]; smoke(g, x, y - q * 0.25, q * (0.9 + deep * 0.7), t + o * 1.7, { rgb: haze, a: 0.26 + deep * 0.4, n: lite ? 4 : 8 }); if (deep > 0.55) blaze(g, x + q * 0.16, y + q * 0.4, q * (0.24 + deep * 0.3), t + o, lite ? 2 : 3); }
  g.globalAlpha = 1;
}
/** The wounds of a home town, drawn in the painting's own pixels. */
export function drawTownScars(g, tier, scars, t, b) {
  const subject = b || { tier };
  const { fx, fy, fw, fh } = townRect(subject, W, H);
  drawScars(g, scars, (p, i) => { const q = woundAt(subject, p, i); return [fx + q[0] * fw, fy + q[1] * fh]; }, 42, t, false, '96,86,86');
}

/**
 * Draw a stronghold standing with its base line at (x, y), `w` pixels wide.
 * b: { tier, castle, flag, ruin, scars: [walls, gates, keep] from D.scars() }, o: { t, flip, flagW, shadow, depth (light it for the battlefield) }
 */
export function drawKeep(g, b, x, y, w, { t = 0, flip = false, flagW = w * 0.2, shadow = true, depth = false } = {}) {
  const K = keepFrame(b), key = [K.level, b.castle, !!b.ruin].join(), full = keepArt(b, b), px = w * Math.abs(g.getTransform().a), [bx, by, bw, bh] = K.box, h = (w * bh) / bw; let pic = full && sized(full, key, px); if (!pic) return h;
  if (depth) { pic = relief(pic, `${key}:${pic.width}`, flip, 0, 0); g.save(); g.translate(x + w * 0.07, y - h * 0.07); g.scale(1, 0.34); put(g, '8,8,16', 0, 0, w * 0.68, 0.7); g.restore(); g.globalAlpha = 1; } // the sun is at the upper left, so the ground beside the fort lies in its shade
  if (shadow) { g.save(); g.translate(x, y - h * 0.1); g.scale(1, 0.3); put(g, '24,14,6', 0, 0, w * 0.6, 0.8); g.restore(); g.globalAlpha = 1; }
  g.save(); g.imageSmoothingQuality = 'high'; g.translate(x, 0); if (flip) g.scale(-1, 1); g.drawImage(pic, -w / 2, y - h, w, h); g.restore();
  const side = flip ? -1 : 1, scars = b.scars || (b.ruin ? RUINED : null);
  if (scars) drawScars(g, scars, (p, i) => { const q = woundAt(b, p, i); return [x + side * (q[0] - 0.5) * w, y - h + q[1] * h]; }, w * 0.062, t, px < 150);
  if (b.flag && flagW) waveFlag(g, b.flag, x + side * ((K.mast[0] - bx) / bw - 0.5) * w, y - h + ((K.mast[1] - by) / bh) * h + w * 0.02, flagW, t);
  return h;
}
const RUINED = [1, 1, 1];

/* --------------------------------------------------------------- collapse */
/** Break a painting into jagged blocks, each with the way it will fall. Done once, when a fort goes down. */
function fracture(pic, burnt, seed) {
  const nx = 13, ny = 8, W = pic.naturalWidth || pic.width, H = pic.naturalHeight || pic.height, k = Math.min(1, 640 / W), w = W * k, h = H * k, r = dice(seed * 7919 + 17), pts = [], out = [];
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { const edge = (v, n) => v === 0 || v === n; pts.push([(i + (edge(i, nx) ? 0 : (r() - 0.5) * 0.8)) * (w / nx), (j + (edge(j, ny) ? 0 : (r() - 0.5) * 0.8)) * (h / ny)]); }
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const q = [pts[j * (nx + 1) + i], pts[j * (nx + 1) + i + 1], pts[(j + 1) * (nx + 1) + i + 1], pts[(j + 1) * (nx + 1) + i]], x0 = Math.min(...q.map((p) => p[0])) - 2, y0 = Math.min(...q.map((p) => p[1])) - 2, cw = Math.ceil(Math.max(...q.map((p) => p[0])) - x0 + 2), ch = Math.ceil(Math.max(...q.map((p) => p[1])) - y0 + 2);
    const cut = (src) => { const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = cw; c.height = ch; g.translate(-x0, -y0); g.beginPath(); q.forEach((p, n) => g[n ? 'lineTo' : 'moveTo'](...p)); g.closePath(); g.save(); g.clip(); g.drawImage(src, 0, 0, w, h); g.restore(); g.globalCompositeOperation = 'source-atop'; g.strokeStyle = 'rgba(14,8,8,.6)'; g.lineWidth = 1.4; g.stroke(); return c; };
    const cx = (x0 + cw / 2) / w - 0.5, high = 1 - j / (ny - 1), lump = Math.sin(cx * 9 + 1) * 0.06; // rest: an uneven heap, highest in the middle
    out.push({ c: cut(pic), d: burnt ? cut(burnt) : null, x: cx, y: (y0 + ch / 2) / h, w: cw / w, h: ch / h, wait: 0.08 + r() * 0.12 + high * 0.16 + Math.abs(cx) * 0.1, spin: (r() - 0.5) * 2.2 + cx * high * 3.4, rx: cx * (1.02 + high * 0.34) + (r() - 0.5) * 0.1, ry: 1 - (0.03 + r() * (0.27 + lump)) * Math.max(0.12, 1 - (cx * 1.8) ** 2), z: 0 });
  }
  for (const p of out) p.z = p.ry + p.y * 0.01; return out.sort((a, b) => a.z - b.z);
}
export class Collapse {
  /** b as in drawKeep. `t0` is when the first stone moves, `ms` how long it all takes. */
  constructor(b, t0, ms, { flip = false, calm: still = false } = {}) { Object.assign(this, { b, t0, ms, flip, still, parts: null }); }
  get over() { return performance.now() >= this.t0 + this.ms; }
  /** The fort at time `now`: it shudders and cracks, the towers topple outward, everything drops into a burning heap, and the heap stays. */
  draw(g, x, y, w, now) {
    const q = Math.max(0, Math.min(1, (now - this.t0) / this.ms)), t = now / 1000, [, , bw, bh] = keepFrame(this.b).box, h = (w * bh) / bw, side = this.flip ? -1 : 1;
    if (!this.parts) { const a = keepArt(this.b, this.b), d = keepArt(this.b, { ...this.b, ruin: true }); if (!a || !d) return h; this.parts = fracture(a, d, artLevel(this.b)); this.core = d; }
    g.save(); g.translate(x, y - h * 0.08); g.scale(1, 0.3); put(g, '14,9,8', 0, 0, w * 0.62, 0.85); g.restore(); g.globalAlpha = 1;
    const melt = this.still ? 1 : Math.min(1, Math.max(0, (q - 0.12) / 0.66)), sunk = 1 - 0.7 * melt * melt; g.globalAlpha = this.still ? q : Math.min(1, q * 5); g.drawImage(this.core, x - w * 0.46, y - h * sunk * 0.96, w * 0.92, h * sunk * 0.96); // the burnt core sinks behind the falling stone, so no gap shows the field
    const shiver = this.still ? 0 : Math.sin(now * 0.08) * 0.012 * Math.min(1, q * 7) * (1 - q);
    for (const p of this.parts) {
      const k = this.still ? 1 : Math.max(0, Math.min(1, (q - p.wait) / (0.88 - p.wait))), fall = k * k * (1.5 - 0.5 * k), b = k > 0.78 && k < 1 ? Math.sin(((k - 0.78) / 0.22) * Math.PI) * 0.022 : 0, px = p.x + (p.rx - p.x) * k + shiver, py = p.y + (p.ry - p.y) * fall - b - Math.sin(Math.min(1, k * 1.6) * Math.PI) * 0.03, sc = 1 - 0.12 * k;
      g.save(); g.translate(x + side * px * w, y - h + py * h); g.scale(side * sc, sc); g.rotate(p.spin * (0.35 * k + 0.65 * fall)); const pw = p.w * w, ph = p.h * h, char = Math.min(1, Math.max(0, (q - 0.25) / 0.5)); g.globalAlpha = this.still ? 0.3 + 0.7 * q : 1; if (char < 1) g.drawImage(p.c, -pw / 2, -ph / 2, pw, ph); if (char > 0) { g.globalAlpha *= char; g.drawImage(p.d, -pw / 2, -ph / 2, pw, ph); } g.restore();
    }
    g.globalAlpha = 1; if (q > 0.5) for (let i = 0; i < 3; i++) { const a = x + (i - 1) * w * 0.26, s = w * 0.07 * Math.min(1, (q - 0.5) * 3); smoke(g, a, y - h * 0.16, s * 1.7, t + i * 2.3, { dark: true, a: 0.5, n: 6 }); blaze(g, a + s * 0.3, y - h * 0.04, s * 0.8, t + i); }
    return h;
  }
}
