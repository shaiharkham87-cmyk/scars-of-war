// Derives game-ready art from the source paintings: castle cutouts, a sharper world map, a soft page backdrop, and two extra icons.
// Only needed when a source painting changes. Usage: node scripts/bake-art.js   (needs Chrome, same as the UI test)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Page } from '../test/browser.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), PUB = path.join(ROOT, 'public'), TMP = path.join(ROOT, '.tmp', `bake-${process.pid}`);
// Outline of each stronghold in its 1280x720 painting. `sky` removes open sky between spires down to that height.
const KEEPS = {
  1: { sky: 0, oval: [612, 338, 430, 212], poly: [[484, 104], [545, 24], [608, 104], [604, 260], [490, 260]] },
  2: { sky: 0, poly: [[166, 392], [255, 335], [300, 262], [368, 248], [470, 188], [580, 148], [645, 150], [674, 170], [674, 74], [752, 76], [760, 2], [880, 2], [884, 56], [952, 74], [974, 182], [1012, 212], [1086, 212], [1160, 218], [1168, 272], [1256, 286], [1262, 480], [1280, 520], [1276, 610], [1120, 655], [900, 700], [660, 680], [480, 655], [350, 700], [210, 720], [90, 715], [240, 610], [176, 510]] },
  3: { sky: 330, poly: [[20, 600], [40, 470], [52, 345], [120, 250], [250, 232], [310, 285], [480, 250], [490, 190], [550, 180], [570, 118], [596, 118], [640, 126], [664, 180], [672, 50], [800, 0], [830, 0], [960, 70], [1040, 100], [1060, 185], [1105, 185], [1120, 268], [1180, 312], [1250, 345], [1252, 480], [1210, 575], [1090, 640], [880, 690], [680, 712], [480, 695], [320, 655], [170, 655]] },
  4: { sky: 300, poly: [[16, 410], [22, 270], [80, 190], [190, 160], [260, 120], [375, 98], [540, 44], [670, 4], [860, 18], [960, 76], [1040, 124], [1150, 170], [1250, 300], [1264, 480], [1244, 610], [1190, 690], [900, 712], [600, 706], [380, 716], [110, 640], [30, 520]] },
};
const inPage = async (KEEPS) => {
  const load = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
  const cv = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; return [c, g]; };
  const out = {}, W = 1280, H = 720;
  for (const [t, K] of Object.entries(KEEPS)) {
    const im = await load(`/assets/bases/tier${t}.webp`), [c, g] = cv(W, H); g.drawImage(im, 0, 0); const px = g.getImageData(0, 0, W, H), d = px.data;
    const [m, mg] = cv(W, H); mg.filter = 'blur(9px)'; mg.fillStyle = '#fff'; mg.beginPath(); K.poly.forEach(([x, y]) => mg.lineTo(x, y)); mg.closePath(); mg.fill();
    if (K.oval) { mg.filter = 'blur(20px)'; mg.beginPath(); mg.ellipse(...K.oval, 0, 0, 7); mg.fill(); }
    const a = mg.getImageData(0, 0, W, H).data;
    // Flood the sky from the top edge. Spires and walls stop it because their edges jump in colour.
    const sky = new Uint8Array(W * H);
    if (K.sky) { const q = []; for (let x = 0; x < W; x++) { q.push(x); sky[x] = 1; } while (q.length) { const i = q.pop(), x = i % W, y = (i / W) | 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + dx, Y = y + dy, j = Y * W + X; if (X < 0 || Y < 0 || X >= W || Y >= K.sky || sky[j]) continue; const o = i * 4, p = j * 4, lum = (d[p] * 3 + d[p + 1] * 6 + d[p + 2]) / 10; if (Math.max(Math.abs(d[o] - d[p]), Math.abs(d[o + 1] - d[p + 1]), Math.abs(d[o + 2] - d[p + 2])) < 9 && lum > 104) { sky[j] = 1; q.push(j); } } } }
    let x0 = W, y0 = H, x1 = 0, y1 = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; let s = 0; if (K.sky && y < K.sky + 2) { for (let b = -1; b <= 1; b++) for (let e = -1; e <= 1; e++) s += sky[Math.max(0, Math.min(W * H - 1, i + b * W + e))]; s /= 9; } const edge = Math.min(1, x / 22, (W - 1 - x) / 22, (H - 1 - y) / 22), v = a[i * 4 + 3] * (1 - Math.min(1, s * 1.5)) * edge; d[i * 4 + 3] = v; if (v > 24) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } }
    g.putImageData(px, 0, 0); const w = x1 - x0, h = y1 - y0, k = Math.min(1, 860 / w), [o, og] = cv(Math.round(w * k), Math.round(h * k)); og.filter = `brightness(${t > 3 ? 1.22 : 1.1}) contrast(1.05) saturate(1.12)`; og.drawImage(c, x0, y0, w, h, 0, 0, o.width, o.height);
    out[`bases/keep${t}.webp`] = o.toDataURL('image/webp', 0.88); out[`#keep${t}`] = [x0, y0, w, h];
  }
  { // World map at twice the size: upscale, unsharp mask, and a little canvas grain so close zoom stays crisp
    const im = await load('/assets/maps/world_map.webp'), w = 2560, h = 1440, [c, g] = cv(w, h), [b, bg] = cv(w, h); g.drawImage(im, 0, 0, w, h); bg.filter = 'blur(2.2px)'; bg.drawImage(c, 0, 0); const A = g.getImageData(0, 0, w, h), B = bg.getImageData(0, 0, w, h).data, d = A.data; let s = 9; const r = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296 - 0.5);
    for (let i = 0; i < d.length; i += 4) { const n = r() * 8; for (let q = 0; q < 3; q++) d[i + q] = d[i + q] + (d[i + q] - B[i + q]) * 0.7 + n; } g.putImageData(A, 0, 0); out['maps/world_map_hd.webp'] = c.toDataURL('image/webp', 0.8);
  }
  { const im = await load('/assets/bases/tier3.webp'), [c, g] = cv(480, 270); g.filter = 'blur(7px) brightness(.55) saturate(.8)'; g.drawImage(im, -16, -9, 512, 288); out['ui/backdrop.webp'] = c.toDataURL('image/webp', 0.8); }
  { // Shards: three slim violet crystals made from the gem render
    const im = await load('/assets/icons/gem_earned.png'), [c, g] = cv(96, 96); g.filter = 'hue-rotate(88deg) saturate(1.25) brightness(.95)'; for (const [x, y, rot, sx, sy] of [[30, 56, -0.42, 0.4, 0.74], [66, 56, 0.42, 0.4, 0.74], [48, 48, 0, 0.52, 1]]) { g.save(); g.translate(x, y); g.rotate(rot); g.scale(sx, sy); g.drawImage(im, -48, -48); g.restore(); } out['icons/shards.png'] = c.toDataURL('image/png');
  }
  { // Recruits: a gatewarden's helm in a gilded roundel
    const im = await load('/assets/units/gatewarden.png'), [c, g] = cv(96, 96), G = g.createRadialGradient(48, 36, 4, 48, 48, 46); G.addColorStop(0, '#5f8fe0'); G.addColorStop(1, '#14264f'); g.fillStyle = G; g.beginPath(); g.arc(48, 48, 41, 0, 7); g.fill(); g.save(); g.clip(); const s = im.naturalWidth; g.drawImage(im, s * 0.18, s * 0.055, s * 0.27, s * 0.27, 6, 8, 84, 84); g.restore(); const R = g.createLinearGradient(0, 4, 0, 92); R.addColorStop(0, '#ffe9a8'); R.addColorStop(0.5, '#d4963a'); R.addColorStop(1, '#7a4c14'); g.strokeStyle = '#2a1805'; g.lineWidth = 10; g.beginPath(); g.arc(48, 48, 41, 0, 7); g.stroke(); g.strokeStyle = R; g.lineWidth = 7; g.stroke(); out['icons/recruits.png'] = c.toDataURL('image/png');
  }
  return out;
};
fs.mkdirSync(TMP, { recursive: true });
const srv = http.createServer((q, r) => { const f = path.join(PUB, path.normalize(decodeURIComponent(q.url))); if (q.url === '/') { r.setHeader('Content-Type', 'text/html'); return r.end('<!doctype html>'); } try { r.end(fs.readFileSync(f)); } catch { r.statusCode = 404; r.end(); } }).listen(0, '127.0.0.1');
await new Promise((r) => srv.once('listening', r));
const P = new Page({ key: 'bake', w: 800, h: 600, tmp: TMP });
try {
  await P.open(`http://127.0.0.1:${srv.address().port}/`); await P.until('document.readyState==="complete"&&location.port');
  const o = await P.js(`(${inPage})(${JSON.stringify(KEEPS)})`);
  for (const [k, v] of Object.entries(o)) if (k[0] === '#') console.log(k.slice(1), 'crop', v.join(',')); else { const b = Buffer.from(v.split(',')[1], 'base64'); fs.writeFileSync(path.join(PUB, 'assets', k), b); console.log(k, `${Math.round(b.length / 1024)} KB`); }
} finally { P.close(); srv.close(); await new Promise((r) => setTimeout(r, 400)); fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
process.exit(0);
