// The opening scene: a textured globe spins up, slows, and drops a pin on the player's permanent home.
import { calm } from './dom.js';
import { sfx } from './audio.js';

const TW = 720, TH = 360, TAU = Math.PI * 2;
let land = null, dry = null; // `dry` marks land, so the pin never drops in the sea
function texture() {
  if (land) return land;
  const P = new Uint8Array(512), perm = Array.from({ length: 256 }, (_, i) => i); let s = 4242; const r = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let i = 255; i > 0; i--) { const j = (r() * (i + 1)) | 0; [perm[i], perm[j]] = [perm[j], perm[i]]; } for (let i = 0; i < 512; i++) P[i] = perm[i & 255];
  const f = (t) => t * t * (3 - 2 * t), L = (a, b, t) => a + (b - a) * t;
  const n3 = (x, y, z) => { const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z), u = f(x - X), v = f(y - Y), w = f(z - Z), h = (a, b, c) => P[(P[(P[(X + a) & 255] + Y + b) & 255] + Z + c) & 255] / 255; return L(L(L(h(0, 0, 0), h(1, 0, 0), u), L(h(0, 1, 0), h(1, 1, 0), u), v), L(L(h(0, 0, 1), h(1, 0, 1), u), L(h(0, 1, 1), h(1, 1, 1), u), v), w); };
  const fbm = (x, y, z) => { let a = 0, k = 0.5; for (let i = 0; i < 5; i++) { a += n3(x, y, z) * k; x *= 2.030; y *= 2.030; z *= 2.030; k *= 0.5; } return a; };
  land = new Uint8ClampedArray(TW * TH * 3); dry = new Uint8Array(TW * TH);
  for (let y = 0; y < TH; y++) { const la = (0.5 - y / TH) * Math.PI, cy = Math.cos(la), sy = Math.sin(la); for (let x = 0; x < TW; x++) {
    const lo = (x / TW) * TAU, X = Math.cos(lo) * cy, Z = Math.sin(lo) * cy, e = fbm(X * 1.700 + 9, sy * 1.700 + 5, Z * 1.700 + 3), m = fbm(X * 4 + 31, sy * 4 + 17, Z * 4 + 11), c = fbm(X * 3.200 + 60, sy * 5 + 40, Z * 3.200 + 50), ice = Math.abs(sy) + (m - 0.5) * 0.25; let col;
    if (e < 0.5) { const k = Math.max(0, Math.min(1, (e - 0.33) / 0.17)); col = [L(14, 60, k * k), L(50, 150, k * k), L(104, 190, k)]; } else { const k = Math.min(1, (e - 0.5) / 0.16); col = k < 0.06 ? [226, 205, 146] : m < 0.46 ? [L(196, 168, k), L(172, 132, k), L(96, 84, k)] : k > 0.72 ? [L(128, 236, (k - 0.72) * 3.500), L(118, 238, (k - 0.72) * 3.500), L(104, 244, (k - 0.72) * 3.500)] : [L(96, 58, m), L(158, 112, m), L(74, 58, m)]; }
    dry[y * TW + x] = e >= 0.51 && ice <= 0.88 ? 1 : 0; if (ice > 0.9) col = [236, 245, 252]; const cl = Math.max(0, Math.min(0.72, (c - 0.55) * 5)), i = (y * TW + x) * 3; for (let q = 0; q < 3; q++) land[i + q] = L(col[q], 255, cl);
  } }
  return land;
}
/** Runs the animation on `cv`. `where()` resolves with the server's pick; the returned promise settles after the pin lands. */
export function spinGlobe(cv, where) {
  const T = texture(), d = Math.min(1.5, devicePixelRatio || 1), W = cv.clientWidth, H = cv.clientHeight, N = Math.round(Math.min(W, H) * 0.8 * d), R = N / 2; cv.width = W * d; cv.height = H * d;
  const g = cv.getContext('2d'), ball = document.createElement('canvas'); ball.width = ball.height = N; const b = ball.getContext('2d'), im = b.createImageData(N, N), tilt = 0.38, ct = Math.cos(tilt), st = Math.sin(tilt), map = new Int32Array(N * N).fill(-1), row = new Int32Array(N * N), shade = new Float32Array(N * N), rim = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const X = (x - R + 0.5) / R, Y = (R - y - 0.5) / R, q = X * X + Y * Y; if (q > 1) continue; const Z = Math.sqrt(1 - q), y2 = Y * ct + Z * st, z2 = Z * ct - Y * st, i = y * N + x; map[i] = Math.round(((Math.atan2(X, z2) / TAU + 1) % 1) * TW); row[i] = Math.min(TH - 1, Math.floor((0.5 - Math.asin(Math.max(-1, Math.min(1, y2))) / Math.PI) * TH)); shade[i] = Math.max(0.16, Math.min(1.220, (-X * 0.5 + Y * 0.5 + Z * 0.76) * 1.100 + 0.12)); rim[i] = Math.pow(1 - Z, 3); }
  const stars = Array.from({ length: 130 }, () => [Math.random(), Math.random(), Math.random()]), q = { spin: 0, speed: 0, t0: performance.now(), target: null, done: false, last: 0 };
  const paint = (now) => {
    const off = Math.floor((((q.spin / TAU) % 1) + 1) * TW), a = im.data;
    for (let i = 0; i < map.length; i++) { const m = map[i], o = i * 4; if (m < 0) continue; const k = (m + off) % TW, y = row[i], p = (y * TW + k) * 3, grid = k % 60 === 0 || y % 30 === 0 ? 26 : 0, s = shade[i], f = rim[i] * 130; a[o] = (T[p] + grid) * s + f * 0.45; a[o + 1] = (T[p + 1] + grid) * s + f * 0.75; a[o + 2] = (T[p + 2] + grid) * s + f; a[o + 3] = 255; }
    b.putImageData(im, 0, 0); g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, W, H); const r = R / d, cx = W / 2, cy = H / 2 + 8;
    for (const [x, y, s] of stars) { g.globalAlpha = 0.3 + 0.6 * Math.abs(Math.sin(now / 900 + s * 9)); g.fillStyle = '#fff'; g.beginPath(); g.arc(x * W, y * H, 0.5 + s, 0, 7); g.fill(); } g.globalAlpha = 1;
    const G = g.createRadialGradient(cx, cy, r * 0.94, cx, cy, r * 1.180); G.addColorStop(0, 'rgba(120,200,255,.6)'); G.addColorStop(1, 'rgba(120,200,255,0)'); g.fillStyle = G; g.fillRect(0, 0, W, H); g.save(); g.beginPath(); g.arc(cx, cy, r - 0.5, 0, 7); g.clip(); g.drawImage(ball, cx - r, cy - r, r * 2, r * 2); g.restore();
    if (q.pin) { const k = Math.min(1, (now - q.pin) / 480), e = k < 0.7 ? 1 - (k / 0.7) ** 2 : Math.sin(((k - 0.7) / 0.3) * Math.PI) * 0.07, x = cx, y = cy - r * 0.08 - e * r * 1.300; if (k >= 0.7) for (let i = 0; i < 3; i++) { const z = ((now - q.pin) / 1500 + i / 3) % 1; g.strokeStyle = `rgba(255,215,110,${1 - z})`; g.lineWidth = 3; g.beginPath(); g.ellipse(cx, cy - r * 0.08, z * 70, z * 32, 0, 0, 7); g.stroke(); } g.fillStyle = '#d4344a'; g.strokeStyle = '#3a0a14'; g.lineWidth = 3; g.beginPath(); g.moveTo(x, y); g.bezierCurveTo(x - 30, y - 34, x - 23, y - 66, x, y - 66); g.bezierCurveTo(x + 23, y - 66, x + 30, y - 34, x, y); g.fill(); g.stroke(); g.fillStyle = '#ffe7a6'; g.beginPath(); g.arc(x, y - 43, 9, 0, 7); g.fill(); g.stroke(); }
  };
  /** Nudge the resting angle forward until solid ground sits under the pin. */
  const ashore = (to) => {
    const i = Math.round(R * 0.92) * N + Math.round(R), at = (s, dx) => dry[row[i] * TW + (map[i] + Math.floor((((s / TAU) % 1) + 1) * TW) + dx + TW) % TW];
    for (const gap of [12, 5, 0]) for (let k = 0; k < TW; k++) { const s = to + (k / TW) * TAU; let ok = true; for (let dx = -gap; ok && dx <= gap; dx++) ok = !!at(s, dx); if (ok) return s; }
    return to;
  };
  return new Promise((done) => {
    where().then((v) => { q.found = v; }, (e) => { q.fail = e; }); let last = performance.now(), tick = 0;
    (function loop(now) {
      if (!cv.isConnected) return done(null); if (q.fail) return done(Promise.reject(q.fail)); requestAnimationFrame(loop); const dt = Math.min(0.05, (now - last) / 1000), age = (now - q.t0) / 1000; last = now;
      if (!q.slow) { q.speed = Math.min(9, 0.6 + age * age * 3.500); q.spin += q.speed * dt; if (q.found && age > (calm.matches ? 0.2 : 2.200)) { q.slow = now; q.from = q.spin; q.dist = ashore(q.from + q.speed * 3.400 / 3) - q.from; } } else if (!q.pin) { const k = Math.min(1, (now - q.slow) / 3400); q.spin = q.from + q.dist * (1 - (1 - k) ** 3); const n = Math.floor(q.spin / 0.5); if (n !== tick) { tick = n; sfx('tick'); } if (k >= 1) { q.pin = now; setTimeout(() => sfx('tower'), 330); setTimeout(() => done(q.found), 1100); } }
      paint(now);
    })(last);
  });
}
