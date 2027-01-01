// The living scene of one territory: its painted ground, its fort, and the stationed soldiers at work.
// Soldiers follow real paths: out to the workplace, a while of work, then back to the storehouse with a load.
import { img, drawUnit, look, facingToView, stepTurn } from './art.js';
import { drawKeep, smoke, puff } from './bases.js';
import { calm } from './dom.js';

const W = 1280, H = 720, TAU = Math.PI * 2, MID = W / 2;
/** Which fort stands on a level: a palisade, then a stone keep, a castle, and at the top a citadel. */
export const postTier = (level) => (level >= 10 ? 4 : level >= 7 ? 3 : level >= 4 ? 2 : 1);
// The ground inside the clearing, what grows around it, and a colour wash that ties the two together.
const LAND = {
  grass: { in: 'grass', out: 'grass', wash: '#d9c35a', a: 0.1 }, forest: { in: 'grass', out: 'forest', wash: '#2c4a1c', a: 0.24 }, hills: { in: 'hills', out: 'hills', wash: '#b59a45', a: 0.12 }, mountain: { in: 'hills', out: 'mountain', wash: '#6e6a62', a: 0.36 },
  desert: { in: 'desert', out: 'desert', wash: '#e8b765', a: 0.1 }, swamp: { in: 'swamp', out: 'swamp', wash: '#3d4a26', a: 0.16 }, coast: { in: 'grass', out: 'coast', wash: '#d8cf9a', a: 0.16 }, snow: { in: 'snow', out: 'snow', wash: '#c9dcf0', a: 0.1 }, ocean: { in: 'coast', out: 'ocean', wash: '#2f7ba8', a: 0.1 },
};
// What a workplace looks like for each material: a patch of a painting, and the goods lying around it.
const WORK = { wood: 'forest', stone: 'mountain', iron: 'mountain', food: 'field', gold: 'desert', shards: 'swamp' };
const SITES = [[196, 520], [1092, 528], [176, 292], [1100, 286], [770, 664]], STORE = [438, 590], FORT = [650, 470];
// Ways around the fort, so nobody walks through a wall.
const WAYS = [[[330, 590]], [[640, 618], [900, 600]], [[318, 560], [236, 420]], [[640, 618], [960, 570], [1052, 420]], [[600, 634]]];

const src = (b) => `/assets/biomes/${b}.webp`, goods = (m) => `/assets/icons/${m}.png`, cv = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const cache = new Map();
/** A soft-edged patch cut out of one of the map paintings. */
function patch(b, i, squash = 0.62) {
  const k = `patch|${b}|${i}`; if (cache.has(k)) return cache.get(k); const p = img(src(b)); if (!p.ok) return null;
  const c = cv(256, 256), g = c.getContext('2d'); g.drawImage(p, (i * 97) % 200, (i * 61) % 200, 300, 300, 0, 0, 256, 256); g.globalCompositeOperation = 'destination-in'; g.translate(128, 128); g.scale(1, squash); const G = g.createRadialGradient(0, 0, 20, 0, 0, 124); G.addColorStop(0, '#000'); G.addColorStop(0.4, '#000d'); G.addColorStop(0.75, '#0005'); G.addColorStop(1, '#0000'); g.fillStyle = G; g.fillRect(-128, -220, 256, 440); cache.set(k, c); return c;
}
const fill = (g, b, px) => { const p = g.createPattern(img(src(b)), 'repeat'); p.setTransform(new DOMMatrix([px / 512, 0, 0, px / 512, 0, 0])); g.fillStyle = p; g.fillRect(0, 0, W, H); };
let wheat = null;
function crop(g, x, y) { // a ripe field in rows, for land that grows food, thinning out into the grass at its edge
  if (!wheat) {
    wheat = cv(600, 300); const w = wheat.getContext('2d'), rnd = (q, r, k) => { const v = Math.sin(q * 127.1 + r * 311.7 + k * 74.7) * 43758.5; return v - Math.floor(v); }; w.scale(2, 2); w.translate(150, 78); w.lineCap = 'round';
    const edge = (px, py) => Math.hypot(px / 122, py / 52) + Math.sin(Math.atan2(py, px) * 5) * 0.05;
    const G = w.createRadialGradient(0, 0, 20, 0, 0, 122); G.addColorStop(0, 'rgba(92,66,28,.9)'); G.addColorStop(0.7, 'rgba(92,66,28,.75)'); G.addColorStop(1, 'rgba(92,66,28,0)'); w.save(); w.scale(1, 0.46); w.fillStyle = G; w.fillRect(-150, -150, 300, 300); w.restore();
    for (let r = -9; r <= 9; r++) for (let q = -40; q <= 40; q++) { const px = q * 3.2 + rnd(q, r, 1) * 3, py = r * 5.8 + rnd(q, r, 2) * 2.5, e = edge(px, py); if (e > 1.05 - rnd(q, r, 3) * 0.28) continue; const t = rnd(q, r, 4), h = 8 + rnd(q, r, 5) * 5, lean = 1.5 + rnd(q, r, 6) * 3; w.globalAlpha = 0.9; w.strokeStyle = t > 0.6 ? '#a8843a' : '#7d6229'; w.lineWidth = 0.9; w.beginPath(); w.moveTo(px, py); w.quadraticCurveTo(px, py - h * 0.6, px + lean, py - h); w.stroke(); w.strokeStyle = t > 0.75 ? '#e6c56c' : t > 0.35 ? '#c89d43' : '#a47a2e'; w.lineWidth = 1.9; w.beginPath(); w.moveTo(px + lean * 0.7, py - h * 0.72); w.lineTo(px + lean * 1.15, py - h - 1.5); w.stroke(); }
  }
  g.drawImage(wheat, x - 150, y - 78, 300, 150);
}
/** Everything that never moves, painted once per biome and set of goods. */
function ground(biome, mats, sites, store, fort) {
  const k = `ground|${biome}|${mats}|${sites.map((s) => s[0])}`, L = LAND[biome] || LAND.grass, need = [...new Set([L.in, L.out, 'forest', 'mountain', 'desert', 'swamp'])]; if (cache.has(k)) return cache.get(k);
  if (need.map((b) => img(src(b))).some((i) => !i.ok)) return null;
  const c = cv(W, H), g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; fill(g, L.in, 420);
  if (L.out !== L.in) { const o = cv(W, H), q = o.getContext('2d'); fill(q, L.out, L.out === 'mountain' ? 560 : 460); q.globalCompositeOperation = 'destination-out'; q.save(); q.translate(MID, H * 0.6); q.scale(1, 0.56); const G = q.createRadialGradient(0, 0, 360, 0, 0, 640); G.addColorStop(0, '#000'); G.addColorStop(0.55, '#000c'); G.addColorStop(1, '#0000'); q.fillStyle = G; q.fillRect(-MID, -H * 1.2, W, H * 2.4); q.restore(); g.drawImage(o, 0, 0); }
  g.globalCompositeOperation = 'soft-light'; g.globalAlpha = L.a * 2; g.fillStyle = L.wash; g.fillRect(0, 0, W, H); g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
  const soil = biome === 'desert' ? '222,178,110' : biome === 'swamp' ? '86,72,44' : '148,112,66'; g.save(); g.translate(fort[0], fort[1] - 40); g.scale(1, 0.44); g.globalAlpha = 0.85; g.drawImage(puff(soil), -440, -440, 880, 880); g.restore();
  // Trodden paths, a dark edge under a light middle.
  g.lineCap = g.lineJoin = 'round'; for (const [w, col, a] of [[44, soil, 0.22], [28, soil, 0.5], [12, '226,196,142', biome === 'swamp' || biome === 'forest' ? 0.06 : 0.16]]) { g.strokeStyle = `rgba(${col},${a})`; g.lineWidth = w; sites.forEach((s, i) => { const way = [store, ...WAYS[i].map((p) => [s.x(p[0]), p[1]]), s]; g.beginPath(); g.moveTo(...way[0]); for (let j = 1; j < way.length - 1; j++) g.quadraticCurveTo(...way[j], (way[j][0] + way[j + 1][0]) / 2, (way[j][1] + way[j + 1][1]) / 2); g.lineTo(...s); g.stroke(); }); }
  sites.forEach((s, i) => { const m = mats[i % mats.length], t = WORK[m], far = i === 2 || i === 3 ? 0.84 : 1, out = s[0] < MID ? -1 : 1; if (t === 'field') return crop(g, s[0] + (i === 4 ? 96 : out * 46), s[1] + 4); const p = patch(t, i + 1); if (p) g.globalAlpha = biome === 'desert' ? 0.8 : 1; if (p) for (const [dx, dy, z] of [[out * 62, -26, 210], [out * 18, -62, 170], [out * 100, 18, 150]]) g.drawImage(p, s[0] + dx - (z * far) / 2, s[1] + dy - (z * far) / 2, z * far, z * far); g.globalAlpha = 1; });
  const V = g.createRadialGradient(MID, H * 0.55, 300, MID, H * 0.55, 820); V.addColorStop(0, 'rgba(255,226,160,.10)'); V.addColorStop(0.5, 'rgba(8,12,24,0)'); V.addColorStop(1, 'rgba(6,10,22,.72)'); g.fillStyle = V; g.fillRect(0, 0, W, H);
  cache.set(k, c); return c;
}
const shade = (g, x, y, r, a = 0.55) => { g.globalAlpha = a; g.drawImage(puff('10,8,6'), x - r, y - r * 0.3, r * 2, r * 0.6); g.globalAlpha = 1; };
const good = (g, m, x, y, s, rot = 0) => { const i = img(goods(m)); if (!i.ok) return; g.save(); g.translate(x, y); g.rotate(rot); g.drawImage(i, -s / 2, -s / 2, s, s); g.restore(); };
/** The storehouse yard: the fuller it is, the higher the pile. */
function pile(g, [x, y], mats, full) {
  shade(g, x, y + 10, 92, 0.6); const n = 2 + Math.round(full * 13), rows = [6, 5, 3, 1]; let i = 0;
  for (let r = 0; r < rows.length && i < n; r++) for (let q = 0; q < rows[r] && i < n; q++, i++) good(g, mats[i % mats.length], x + (q - (rows[r] - 1) / 2) * 25 + (r & 1) * 3, y - r * 20 + (q & 1) * 6, 42, Math.sin(i * 7) * 0.2);
}
/** A point part of the way along a path of straight steps. */
function along(path, k) {
  const len = []; let all = 0; for (let i = 1; i < path.length; i++) { const d = Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]); len.push(d); all += d; } let d = k * all;
  for (let i = 0; i < len.length; i++) { if (d <= len[i] || i === len.length - 1) { const q = len[i] ? Math.min(1, d / len[i]) : 0, [a, b] = [path[i], path[i + 1]]; return [a[0] + (b[0] - a[0]) * q, a[1] + (b[1] - a[1]) * q, b[0] - a[0], all, b[1] - a[1]]; } d -= len[i]; } return [...path[0], 1, all, 0];
}
const length = (p) => along(p, 1)[3];

/** Up to a dozen figures stand for the whole garrison, split the way the garrison is. */
export function crew(all, most = 12) {
  const kinds = Object.entries(all).sort((a, b) => b[1] - a[1]), n = kinds.reduce((a, [, c]) => a + c, 0), show = Math.min(most, n <= 4 ? n : Math.round(3 + Math.sqrt(n) * 1.1)), out = []; if (!n) return out;
  for (const [id, c] of kinds) for (let i = Math.max(1, Math.round((c / n) * show)); i > 0 && out.length < show; i--) out.push(id);
  return out;
}
/**
 * Bring a canvas to life. t: one row of the server's territory list. o: { flag, castle, tier, ruin, skins }
 * `read()` returns how full the storehouse is, 0 to 1.
 */
export function paintOutpost(canvas, t, o, read = () => 0) {
  if (!canvas) return; const mats = Object.keys(t.rate).sort((a, b) => t.rate[b] - t.rate[a]), team = crew(t.all); let last = 0;
  if (!mats.length) mats.push('wood'); for (const m of mats) img(goods(m));
  const tier = o.tier || postTier(t.level), size = (t.home ? 640 : 430 + Math.min(t.level, 10) * 14) * (tier === 2 ? 1.06 : 1);
  const draw = (ms) => {
    const d = Math.min(2, devicePixelRatio || 1), w = canvas.clientWidth, h = canvas.clientHeight; if (!w) return; if (canvas.width !== Math.round(w * d) || canvas.height !== Math.round(h * d)) { canvas.width = Math.round(w * d); canvas.height = Math.round(h * d); }
    // Wide frames show the whole scene. Narrow ones keep the height and pull the workplaces in, so nothing is cut off.
    const g = canvas.getContext('2d'), k = Math.max(h / H, w / W), see = w / k, squeeze = Math.min(1, (see - 40) / 1180), X = (x) => MID + (x - MID) * squeeze, s = ms / 1000, top = (h - H * k) * 0.6;
    const sites = SITES.map(([x, y]) => Object.assign([X(x), y], { x: X })), store = [X(STORE[0]), STORE[1]], fort = [X(FORT[0]), FORT[1]], back = ground(t.biome, mats, sites, store, fort); g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h); if (!back) return;
    g.translate(w / 2 - MID * k, top); g.scale(k, k); g.imageSmoothingQuality = 'high'; g.drawImage(back, 0, 0);
    const fw = Math.min(size, see * 0.74), things = [[fort[1] - 26, () => { drawKeep(g, { tier, fortLevel: o.fortLevel, castle: o.castle, ruin: o.ruin, scars: o.scars, flag: o.flag }, fort[0], fort[1], fw, { t: s, flagW: fw * 0.11 }); if (!o.ruin) smoke(g, fort[0] + fw * 0.06, fort[1] - fw * 0.2, 20, s, { a: 0.2 }); }], [store[1], () => pile(g, store, mats, read())]];
    sites.forEach((p, i) => { const m = mats[i % mats.length], out = p[0] < MID ? -1 : 1, z = i === 2 || i === 3 ? 0.84 : 1; things.push([p[1] - 8, () => { shade(g, p[0] + out * 40, p[1] + 6, 62 * z, 0.45); for (const [dx, dy, r] of [[34, -10, -0.2], [62, 2, 0.15], [46, -28, 0.05]]) good(g, m, p[0] + out * dx * z, p[1] + dy * z, 46 * z, r); }]); });
    const tall = Math.min(104, see * 0.15);
    team.forEach((id, i) => {
      const skin = o.skins?.[id], step = s * 7.5 + i * 1.7, size = tall * look(id).scale * 0.98; let x, y, dir = 1, dirY = 0, load = null, work = 0, move = true;
      if (i % 4 === 3) { // every fourth soldier walks the walls and keeps watch
        const a = s * 0.16 + i * 1.9, rx = fw * 0.56, ry = 138; x = fort[0] + Math.cos(a) * rx; y = fort[1] - 64 + Math.sin(a) * ry; dir = -Math.sin(a) * rx; dirY = Math.cos(a) * ry;
      } else {
        const n = (i - Math.floor(i / 4)) % sites.length, site = sites[n], spread = ((i * 37) % 50) - 25, path = [store, ...WAYS[n].map((p) => [X(p[0]), p[1]]), [site[0] + (site[0] < MID ? 1 : -1) * 6, site[1]]].map(([a, b], j) => [a + spread * (j ? 0.7 : 1.4), b + ((i * 23) % 22) * (j ? 0.6 : 1)]), go = length(path) / 78, toil = 4.2, rest = 1.1, all = go * 2 + toil + rest, q = (s + i * 3.7) % all;
        if (q < go) { [x, y, dir, , dirY] = along(path, q / go); } else if (q < go + toil) { [x, y] = path.at(-1); move = false; work = q - go; dir = site[0] < MID ? -1 : 1; dirY = 0; } else if (q < go * 2 + toil) { [x, y, dir, , dirY] = along([...path].reverse(), (q - go - toil) / go); load = mats[n % mats.length]; } else { [x, y] = path[0]; move = false; dir = 1; dirY = 0; }
      }
      things.push([y, () => {
        const near = 0.78 + (y / H) * 0.32, hgt = size * near, hop = move ? Math.abs(Math.sin(step)) * hgt * 0.07 : 0, swing = work ? Math.sin(work * 6.4) : 0, flip = dir < 0; shade(g, x, y, hgt * 0.34, 0.5);
        if (move && Math.abs(Math.sin(step)) < 0.25) { g.globalAlpha = 0.22; const r = hgt * 0.16; g.drawImage(puff('196,164,112'), x - (flip ? -1 : 1) * hgt * 0.2 - r, y - r, r * 2, r * 2); g.globalAlpha = 1; }
        const rot = move ? Math.sin(step) * 0.075 + (flip ? -0.04 : 0.04) : work ? (flip ? -1 : 1) * Math.max(0, swing) * 0.24 : 0;
        if (load) good(g, load, x - (flip ? -1 : 1) * hgt * 0.3, y - hgt * 0.62 - hop, hgt * 0.52, rot * 1.5);
        const tv = stepTurn((canvas._tv ||= [])[i] ||= {}, facingToView(dir, dirY), ms, calm.matches);
        drawUnit(g, id, x, y - hop, hgt, { view: tv.view, mirror: tv.mirror, flip, rot, skin, t: s + i, sx: tv.sx, sy: move ? 1 - Math.abs(Math.cos(step)) * 0.03 : 1 + Math.sin(s * 3 + i) * 0.01 });
        if (work && swing > 0.75) for (let c = 0; c < 4; c++) { const a = c * 1.5 + Math.floor(work * 2), r = (swing - 0.7) * hgt * 0.7; g.globalAlpha = 0.85; g.fillStyle = { wood: '#d9a25c', food: '#f4d268', gold: '#ffe07a', shards: '#9fd8ff' }[mats[(i - Math.floor(i / 4)) % sites.length % mats.length]] || '#d8d4cc'; g.fillRect(x + (flip ? -1 : 1) * hgt * 0.42 + Math.cos(a) * r, y - hgt * 0.24 - Math.abs(Math.sin(a)) * r, 4, 4); g.globalAlpha = 1; }
      }]);
    });
    for (const [, f] of things.sort((a, b) => a[0] - b[0])) f();
  };
  const loop = (ms) => { if (!canvas.isConnected) return; requestAnimationFrame(loop); if (ms - last < 32 || document.hidden) return; last = ms; draw(calm.matches ? 9000 : ms); };
  draw(calm.matches ? 9000 : performance.now()); requestAnimationFrame(loop);
}
