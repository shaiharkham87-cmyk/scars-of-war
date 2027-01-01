// Bakes public/assets/ui/steel.png: a seamless, see-through tile of brushed, scratched steel laid over every panel.
import fs from 'node:fs';
import zlib from 'node:zlib';
const N = 384, H = new Float32Array(N * N); let s = 7; const r = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }, at = (x, y) => (((y % N) + N) % N) * N + (((x % N) + N) % N);
// Brush strokes: noise smeared sideways, twice round each row so both ends meet.
for (let y = 0; y < N; y++) { const n = Float32Array.from({ length: N }, () => r() - 0.5), row = (r() - 0.5) * 0.35; let a = 0, b = 0; for (let x = 0; x < N * 3; x++) { a = a * 0.985 + n[x % N] * 0.12; b = b * 0.86 + n[x % N] * 0.28; if (x >= N * 2) H[at(x, y)] = a * 0.9 + b * 0.35 + row; } }
// Dents and wear: a few soft, wrapped blotches.
for (let i = 0; i < 46; i++) { const cx = r() * N, cy = r() * N, R = 18 + r() * 54, k = (r() - 0.55) * 0.26; for (let y = -R | 0; y < R; y++) for (let x = -R | 0; x < R; x++) { const d = Math.hypot(x, y) / R; if (d < 1) H[at((cx + x) | 0, (cy + y) | 0)] += k * (1 - d * d) ** 2; } }
// Scratches: a dark groove with a lit lower lip.
for (let i = 0; i < 30; i++) { let x = r() * N, y = r() * N; const a = (r() < 0.7 ? 0.5 : -0.6) + (r() - 0.5) * 0.9, len = 14 + r() * (i < 7 ? 120 : 42), deep = 0.25 + r() * (i < 7 ? 0.75 : 0.35); for (let t = 0; t < len; t += 0.5) { const k = Math.sin((t / len) * Math.PI) * deep * 0.5; H[at(x | 0, y | 0)] -= k; H[at(x | 0, (y | 0) + 1)] += k * 0.9; x += Math.cos(a) * 0.5; y += Math.sin(a) * 0.5; } }
const raw = Buffer.alloc((N * 2 + 1) * N); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const v = H[y * N + x], o = y * (N * 2 + 1) + 1 + x * 2; raw[o] = v > 0 ? 255 : 0; raw[o + 1] = Math.min(120, Math.round(Math.abs(v) * (v > 0 ? 62 : 130) / 5) * 5); }
const T = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; }), crc = (b) => { let c = 0xffffffff; for (const x of b) c = T[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }, chunk = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), l = Buffer.alloc(4), c = Buffer.alloc(4); l.writeUInt32BE(d.length); c.writeUInt32BE(crc(b)); return Buffer.concat([l, b, c]); };
const head = Buffer.alloc(13); head.writeUInt32BE(N, 0); head.writeUInt32BE(N, 4); head[8] = 8; head[9] = 4; const file = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
fs.writeFileSync(new URL('../public/assets/ui/steel.png', import.meta.url), file); console.log(`steel.png ${Math.round(file.length / 1024)} KB`);
