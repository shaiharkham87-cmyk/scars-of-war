// Renders the app icon (crimson shield, gold rim, twin chevrons) to PNG with no dependencies.
import zlib from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'icons');
const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), l = Buffer.alloc(4), c = Buffer.alloc(4); l.writeUInt32BE(d.length); c.writeUInt32BE(crc(b)); return Buffer.concat([l, b, c]); };
const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * Math.max(0, Math.min(1, k)));

// Signed "inside-ness" of a heater shield scaled by s, centred slightly above the middle.
function shield(x, y, s) {
  const u = Math.abs(x) / s, v = (y + 0.02) / s;
  if (v < -0.62 || v > 0.78) return false;
  return v < 0.08 ? u < 0.56 : u < 0.56 * Math.sqrt(Math.max(0, 1 - ((v - 0.08) / 0.7) ** 1.7));
}
const seg = (px, py, ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy))); return Math.hypot(px - ax - t * dx, py - ay - t * dy); };

function pixel(x, y) { // x,y in -1..1
  let c = mix([34, 44, 68], [13, 17, 28], Math.hypot(x, y + 0.2) * 0.85);
  const a = Math.atan2(y + 0.05, x); if (Math.sin(a * 12) > 0.55) c = mix(c, [217, 164, 65], 0.1);
  if (shield(x, y - 0.05, 0.99)) c = [10, 12, 20];
  if (shield(x, y, 0.94)) c = mix([250, 222, 146], [150, 98, 32], (y + 0.6) / 1.3);
  if (shield(x, y, 0.82)) c = mix(x < 0 ? [205, 48, 70] : [172, 34, 56], [98, 14, 32], (y + 0.5) / 1.2);
  for (const o of [-0.13, 0.15]) { const d = Math.min(seg(x, y, -0.25, 0.1 + o, 0, -0.14 + o), seg(x, y, 0.25, 0.1 + o, 0, -0.14 + o)); if (d < 0.078) c = [70, 12, 24]; if (d < 0.056) c = mix([255, 240, 196], [226, 170, 70], (y + 0.3) / 0.7); }
  return c;
}
for (const size of [192, 512]) {
  const S = 3, raw = Buffer.alloc((size * 3 + 1) * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const s = [0, 0, 0];
    for (let i = 0; i < S; i++) for (let j = 0; j < S; j++) pixel(((x + (i + 0.5) / S) / size) * 2 - 1, ((y + (j + 0.5) / S) / size) * 2 - 1).forEach((v, k) => { s[k] += v; });
    for (let k = 0; k < 3; k++) raw[y * (size * 3 + 1) + 1 + x * 3 + k] = Math.round(s[k] / (S * S));
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 2;
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, `icon-${size}.png`), Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]));
  console.log(`icon-${size}.png`);
}
