// Cuts the high-stage battlefield structures out of the painted strongholds, so they match the rest of the art.
// Only needed when a source painting changes. Usage: node scripts/bake-structs.js   (needs Chrome, same as the UI test)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Page } from '../test/browser.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), PUB = path.join(ROOT, 'public'), TMP = path.join(ROOT, '.tmp', `bake-${process.pid}`);
// Outlines are in the pixels of the source picture. `grade` is a canvas filter, `flip` turns the gun to face right.
const CUTS = {
  steamgun: { flip: true, src: 'bases/tier6.webp', grade: 'brightness(1.2) contrast(1.05) saturate(1.1)', poly: [[646, 499], [650, 490], [700, 471], [733, 462], [745, 463], [750, 472], [747, 490], [760, 499], [764, 530], [762, 560], [765, 640], [748, 651], [718, 655], [690, 648], [678, 636], [681, 560], [678, 524], [684, 512], [655, 516]] },
  turret: { flip: true, src: 'bases/tier8.webp', grade: 'brightness(1.2) contrast(1.06)', poly: [[684, 482], [700, 466], [733, 447], [746, 448], [750, 462], [748, 474], [768, 483], [769, 506], [752, 524], [744, 534], [744, 636], [716, 648], [680, 644], [654, 632], [660, 540], [655, 512], [657, 488]] },
  radar: { src: 'bases/tier9.webp', grade: 'brightness(1.18) contrast(1.05)', poly: [[632, 318], [645, 312], [672, 312], [694, 318], [706, 338], [706, 364], [724, 374], [730, 392], [724, 410], [700, 421], [668, 424], [630, 418], [612, 404], [612, 388], [628, 377], [655, 370], [640, 346]] },
  aegis: { src: 'bases/keep10.webp', grade: 'brightness(1.02) contrast(1.05)', poly: [[222, 126], [250, 112], [300, 60], [318, 46], [336, 60], [350, 140], [372, 180], [350, 205], [300, 224], [262, 224], [222, 205]] },
  bulwark: { src: 'structs/wall.png', grade: 'saturate(.3) brightness(.92) contrast(1.25)', tint: '#5f7fa8', poly: null },
};
const inPage = async (CUTS) => {
  const load = (s) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = s; }), cv = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; return [c, g]; }, out = {};
  for (const [k, C] of Object.entries(CUTS)) {
    const im = await load(`/assets/${C.src}`), xs = C.poly?.map((p) => p[0]) || [0, im.naturalWidth], ys = C.poly?.map((p) => p[1]) || [0, im.naturalHeight], x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0, h = Math.max(...ys) - y0, s = C.poly ? 244 / Math.max(w, h) : 256 / w, [c, g] = cv(256, 256), dx = (256 - w * s) / 2, dy = C.poly ? 250 - h * s : 0;
    g.filter = C.grade; g.drawImage(im, x0, y0, w, h, dx, dy, w * s, h * s); g.filter = 'none';
    if (C.tint) { g.globalCompositeOperation = 'soft-light'; g.globalAlpha = 0.6; g.fillStyle = C.tint; g.fillRect(0, 0, 256, 256); g.globalAlpha = 1; g.globalCompositeOperation = 'destination-in'; g.drawImage(im, 0, 0, 256, 256); }
    if (C.poly) { const [m, q] = cv(256, 256); q.filter = 'blur(1.4px)'; q.fillStyle = '#fff'; q.beginPath(); for (const [x, y] of C.poly) q.lineTo(dx + (x - x0) * s, dy + (y - y0) * s); q.closePath(); q.fill(); g.globalCompositeOperation = 'destination-in'; g.drawImage(m, 0, 0); }
    if (C.flip) { const [f, q] = cv(256, 256); q.scale(-1, 1); q.drawImage(c, -256, 0); out[k] = f.toDataURL('image/png'); } else out[k] = c.toDataURL('image/png');
  }
  return out;
};
fs.mkdirSync(TMP, { recursive: true });
const srv = http.createServer((q, r) => { if (q.url === '/') { r.setHeader('Content-Type', 'text/html'); return r.end('<!doctype html>'); } try { r.end(fs.readFileSync(path.join(PUB, path.normalize(decodeURIComponent(q.url))))); } catch { r.statusCode = 404; r.end(); } }).listen(0, '127.0.0.1');
await new Promise((r) => srv.once('listening', r));
const P = new Page({ key: 'bake', w: 800, h: 600, tmp: TMP });
try {
  await P.open(`http://127.0.0.1:${srv.address().port}/`); await P.until('document.readyState==="complete"&&location.port');
  for (const [k, v] of Object.entries(await P.js(`(${inPage})(${JSON.stringify(CUTS)})`))) { const b = Buffer.from(v.split(',')[1], 'base64'); fs.writeFileSync(path.join(PUB, 'assets/structs', `${k}.png`), b); console.log(k, `${Math.round(b.length / 1024)} KB`); }
} finally { P.close(); srv.close(); await new Promise((r) => setTimeout(r, 400)); fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
process.exit(0);
