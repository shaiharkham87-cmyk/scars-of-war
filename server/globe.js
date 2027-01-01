// The old 384 x 192 globe, kept only so that saves from before the endless world can be moved onto it (see migrate.js).
// Nothing else may use this file. The live world is public/shared/worldgen.js.
export const WORLD_W = 384, WORLD_H = 192, CHUNK = 16, CHUNKS_X = WORLD_W / CHUNK, CHUNKS_Y = WORLD_H / CHUNK, POLE = 10;

/* --------------------------------------------------------------- hex grid */
export const wrapX = (x) => ((x % WORLD_W) + WORLD_W) % WORLD_W;
export const tileKey = (x, y) => `${wrapX(x)},${y}`;
export const tileOf = (k) => k.split(',').map(Number);
export const isTile = (k) => { const m = /^(\d{1,3}),(\d{1,3})$/.exec(k); return !!m && +m[1] < WORLD_W && +m[2] < WORLD_H && tileKey(+m[1], +m[2]) === k; };
/** Neighbour steps in the order E, SE, SW, W, NW, NE, for even and odd rows. */
export const STEPS = [[[1, 0], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1]], [[1, 0], [1, 1], [0, 1], [-1, 0], [0, -1], [1, -1]]];
/** Keys of the tiles around one tile. Wraps across the east-west seam and stops at the poles. */
export const neighbors = (k) => { const [x, y] = tileOf(k); return STEPS[y & 1].map(([a, b]) => [x + a, y + b]).filter(([, b]) => b >= 0 && b < WORLD_H).map(([a, b]) => tileKey(a, b)); };
const axial = (x, y) => x - (y - (y & 1)) / 2;
/** Steps between two tiles, going whichever way around the globe is shorter. */
export function tileDist(a, b) {
  const [ax, ay] = typeof a === 'string' ? tileOf(a) : a, [bx, by] = typeof b === 'string' ? tileOf(b) : b, r = ay - by; let best = Infinity;
  for (const s of [-WORLD_W, 0, WORLD_W]) { const q = axial(ax, ay) - axial(bx + s, by); best = Math.min(best, (Math.abs(q) + Math.abs(r) + Math.abs(q + r)) / 2); }
  return best;
}
/** Every tile within R steps, as [x, y] with x wrapped. */
export function around(x, y, R) {
  const o = [], q0 = axial(x, y);
  for (let dr = -R; dr <= R; dr++) { const r = y + dr; if (r < 0 || r >= WORLD_H) continue; for (let dq = Math.max(-R, -dr - R); dq <= Math.min(R, -dr + R); dq++) o.push([wrapX(q0 + dq + (r - (r & 1)) / 2), r]); }
  return o;
}
export const chunkOf = (k) => { const [x, y] = tileOf(k); return chunkKey(Math.floor(x / CHUNK), Math.floor(y / CHUNK)); };
export const wrapCX = (cx) => ((cx % CHUNKS_X) + CHUNKS_X) % CHUNKS_X;
export const chunkKey = (cx, cy) => `${wrapCX(cx)}:${cy}`;

/* ----------------------------------------------------------------- biomes */
// What the land pays per hour always matches the ground that is painted there.
export const BIOMES = {
  grass:    { name: 'Emerald Plains', color: '#6f9a35', yields: { food: 7, gold: 2 } },
  forest:   { name: 'Elderwood Forest', color: '#2f5426', yields: { wood: 7, food: 2 } },
  hills:    { name: 'Amber Hills', color: '#8a7f31', yields: { stone: 6, iron: 2 } },
  mountain: { name: 'Ironspine Mountains', color: '#6d6a5c', yields: { iron: 5, stone: 4 } },
  desert:   { name: 'Sunscorch Desert', color: '#d3a251', yields: { gold: 4, stone: 4 } },
  swamp:    { name: 'Gloomfen Swamp', color: '#4a4626', yields: { wood: 4, shards: 1 } },
  coast:    { name: 'Turquoise Coast', color: '#55c4b8', yields: { food: 4, gold: 1 } },
  ocean:    { name: 'Deep Ocean', color: '#12498c', yields: {}, barrier: true },
  snow:     { name: 'Polar Ice', color: '#d7e4f0', yields: {}, barrier: true },
};
export const BIOME_IDS = Object.keys(BIOMES);
const B = Object.fromEntries(BIOME_IDS.map((b, i) => [b, i]));
export const SPOTS = {
  grove:   { name: 'Timber Grove', icon: 'wood', on: ['forest'], add: { wood: 6 } },
  quarry:  { name: 'Stone Quarry', icon: 'stone', on: ['hills', 'desert'], add: { stone: 6 } },
  vein:    { name: 'Iron Vein', icon: 'iron', on: ['mountain'], add: { iron: 5 } },
  farm:    { name: 'Fertile Farm', icon: 'food', on: ['grass'], add: { food: 6 } },
  village: { name: 'Village', icon: null, on: ['grass', 'forest', 'hills', 'desert'], add: { food: 4, gold: 5 } },
};
const SPOT_IDS = [null, ...Object.keys(SPOTS)];

/* ------------------------------------------------------------------ noise */
// Only + - * / and sqrt are used on top of rounded sines, so every browser engine reaches identical tiles.
const TAU = Math.PI * 2, RAD = WORLD_W / TAU, sharp = (v) => Math.round(v * 1e7) / 1e7, clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const hash = (x, y, s = 0) => { let h = (Math.imul(x + 101, 374761393) ^ Math.imul(y + 211, 668265263) ^ Math.imul(s + 7, 2246822519)) >>> 0; h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const rng = (s) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
/** Classic gradient noise in three dimensions, about -1 to 1. */
function perlin(seed) {
  const r = rng(seed), p = Array.from({ length: 256 }, (_, i) => i); for (let i = 255; i > 0; i--) { const j = (r() * (i + 1)) | 0; [p[i], p[j]] = [p[j], p[i]]; }
  const P = new Uint8Array(512); for (let i = 0; i < 512; i++) P[i] = p[i & 255];
  const f = (t) => t * t * t * (t * (t * 6 - 15) + 10), g = (h, x, y, z) => { h &= 15; const u = h < 8 ? x : y, v = h < 4 ? y : h === 12 || h === 14 ? x : z; return (h & 1 ? -u : u) + (h & 2 ? -v : v); };
  return (x, y, z) => {
    const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z), a = X & 255, b = Y & 255, c = Z & 255; x -= X; y -= Y; z -= Z;
    const u = f(x), v = f(y), w = f(z), A = P[a] + b, AA = P[A & 255] + c, AB = P[(A + 1) & 255] + c, D = P[a + 1] + b, DA = P[D & 255] + c, DB = P[(D + 1) & 255] + c, L = (s, t, k) => s + (t - s) * k;
    return L(L(L(g(P[AA], x, y, z), g(P[DA], x - 1, y, z), u), L(g(P[AB], x, y - 1, z), g(P[DB], x - 1, y - 1, z), u), v), L(L(g(P[AA + 1], x, y, z - 1), g(P[DA + 1], x - 1, y, z - 1), u), L(g(P[AB + 1], x, y - 1, z - 1), g(P[DB + 1], x - 1, y - 1, z - 1), u), v), w);
  };
}

/* ------------------------------------------------------------- the planet */
export class World {
  constructor(seed) {
    this.seed = seed >>> 0; const N = WORLD_W * WORLD_H;
    this.biomes = new Uint8Array(N); this.elev = new Float32Array(N); this.cont = new Uint8Array(N); this.spots = new Uint8Array(N); this.river = new Int32Array(N).fill(-1); this.flow = new Uint16Array(N);
    this.continents = this.#layout(); this.#terrain(); this.#water(); this.#rivers(); this.#places();
  }
  /** Six great continents open in season 1. Six smaller frontier continents lie in the gaps and open one season at a time. */
  #layout() {
    const r = rng(this.seed ^ 0x5eed), o = [], off = r() * WORLD_W, flip = r() < 0.5, turn = (r() * 6) | 0, gap = WORLD_W / 6;
    for (let i = 0; i < 12; i++) { const main = i < 6, n = i % 6, high = (n % 2 === 0) === flip, top = main ? high : !high;
      o.push({ id: i, x: wrapX(off + (n + (main ? 0 : 0.04) + (r() - 0.5) * 0.24) * gap), y: WORLD_H * (top ? (main ? 0.345 : 0.245) : main ? 0.655 : 0.755) + (r() - 0.5) * 12, r: main ? 27 + r() * 11 : 15 + r() * 6, sx: 0.72 + r() * 0.5, lean: (r() - 0.5) * 1.3, opens: main ? 1 : 2 + ((n * 5 + turn) % 6) }); }
    return o;
  }
  #terrain() {
    const s = this.seed, n1 = perlin(s ^ 0x11), n2 = perlin(s ^ 0x22), n3 = perlin(s ^ 0x33), C = this.continents, cos = [], sin = [];
    for (let i = 0; i < WORLD_W * 2; i++) { cos.push(sharp(Math.cos((TAU * i) / 2 / WORLD_W)) * RAD); sin.push(sharp(Math.sin((TAU * i) / 2 / WORLD_W)) * RAD); } // half steps, because odd rows sit half a tile east
    const fbm = (n, x, y, z, f, oct) => { let a = 0, k = 1, t = 0; for (let i = 0; i < oct; i++) { a += n(x * f + i * 17.3, y * f + i * 9.1, z * f - i * 5.7) * k; t += k; k *= 0.5; f *= 2.03; } return a / t; };
    for (let y = 0; y < WORLD_H; y++) for (let x = 0; x < WORLD_W; x++) {
      const i = y * WORLD_W + x, c = x * 2 + (y & 1), X = cos[c], Z = sin[c], Y = y * 0.866, lat = Math.abs(y - (WORLD_H - 1) / 2) / (WORLD_H / 2);
      // Which continent pulls hardest here? Coastlines bend with the noise, and straits open wherever two pulls are equal.
      const wx = fbm(n1, X, Y, Z, 0.024, 4) * 52, wy = fbm(n2, X, Y, Z, 0.024, 4) * 44; let a = -9, b = -9, id = 0;
      for (const k of C) { const dy = (y + wy - k.y) * 0.95; let dx = wrapX(x + wx - k.x + WORLD_W / 2) - WORLD_W / 2; dx = (dx + dy * k.lean) * k.sx; const v = 1 - Math.sqrt(dx * dx + dy * dy) / k.r; if (v > a) { b = a; a = v; id = k.id; } else if (v > b) b = v; }
      const rough = fbm(n3, X, Y, Z, 0.045, 5), strait = clamp(1 - ((a - b) * C[id].r) / (8 + rough * 14), 0, 1), pole = clamp((lat - 0.8) / 0.1, 0, 1);
      const h = clamp(a, -0.42, 0.5) + rough * 0.95 + 0.05 - strait * 0.75 - pole * 0.9;
      this.cont[i] = id; let e = clamp(h, -1, 1), bio;
      const edge = y < WORLD_H / 2 ? y : WORLD_H - 1 - y;
      if (edge < POLE || edge < POLE + 2.5 + n2(X * 0.09, 40, Z * 0.09) * 6) { bio = B.snow; e = 0.12; } else if (h <= -0.11) bio = B.ocean; else if (h <= 0) bio = B.coast; else {
        const ridge = 1 - Math.abs(fbm(n1, X + 90, Y, Z, 0.03, 3)) * 3.4, rise = clamp(h * 3.2, 0, 1), peak = ridge * rise + rough * 0.16, wet = fbm(n2, X, Y + 300, Z, 0.027, 3) + n3(X * 0.12, Y * 0.12, Z * 0.12) * 0.12, heat = 1 - lat + n1(X * 0.05, 77, Z * 0.05) * 0.12;
        if (peak > 0.79) bio = B.mountain; else if (peak > 0.66) bio = B.hills; else if (heat > 0.55 && wet < (heat - 0.55) * 0.5 - 0.17) bio = B.desert; else if (wet > 0.15 && h < 0.5 && ridge < 0.45) bio = B.swamp; else if (wet > 0.04 || (lat > 0.64 && wet > -0.06)) bio = B.forest; else if (wet < -0.2 && ridge > 0.1) bio = B.hills; else bio = B.grass;
        e = clamp(0.06 + h * 0.3 + Math.max(0, peak - 0.45) * 0.9, 0.04, 1);
      }
      this.biomes[i] = bio; this.elev[i] = e;
    }
  }
  #near(i, f) { const y = (i / WORLD_W) | 0, x = i - y * WORLD_W; for (const [a, b] of STEPS[y & 1]) { const Y = y + b; if (Y >= 0 && Y < WORLD_H) f(Y * WORLD_W + wrapX(x + a)); } }
  /** Fill puddles, find the one great sea, and put a shore between every land and deep water. */
  #water() {
    const b = this.biomes, N = b.length, seen = new Uint8Array(N), wet = (i) => b[i] === B.ocean || b[i] === B.coast; let sea = [];
    for (let s = 0; s < N; s++) { if (seen[s] || !wet(s)) continue; const q = [s]; seen[s] = 1; for (let k = 0; k < q.length; k++) this.#near(q[k], (j) => { if (!seen[j] && wet(j)) { seen[j] = 1; q.push(j); } }); if (q.length < 7) for (const i of q) { b[i] = B.grass; this.elev[i] = 0.05; } if (q.length > sea.length) sea = q; }
    this.sea = new Uint8Array(N); for (const i of sea) this.sea[i] = 1;
    for (let i = 0; i < N; i++) if (b[i] === B.ocean) { let shore = false; this.#near(i, (j) => { if (!wet(j) && b[j] !== B.snow) shore = true; }); if (shore) b[i] = B.coast; }
  }
  /** Rivers start in the mountains and always reach the sea: every land tile knows its cheapest winding way down. */
  #rivers() {
    const b = this.biomes, N = b.length, s = this.seed & 0xffff, cost = new Float64Array(N).fill(Infinity), down = new Int32Array(N).fill(-1), H = [];
    const less = (i, j) => H[i][0] < H[j][0], swap = (i, j) => { [H[i], H[j]] = [H[j], H[i]]; };
    const push = (v) => { let i = H.push(v) - 1; while (i && less(i, (i - 1) >> 1)) { swap(i, (i - 1) >> 1); i = (i - 1) >> 1; } };
    const pop = () => { const t = H[0], l = H.pop(); if (H.length) { H[0] = l; for (let i = 0; ;) { let c = i * 2 + 1; if (c >= H.length) break; if (c + 1 < H.length && less(c + 1, c)) c++; if (!less(c, i)) break; swap(i, c); i = c; } } return t; };
    for (let i = 0; i < N; i++) if (this.sea[i] && b[i] === B.coast) { cost[i] = 0; push([0, i]); }
    while (H.length) { const [c, i] = pop(); if (c > cost[i]) continue; this.#near(i, (j) => { if (this.sea[j] || b[j] === B.snow) return; const y = (j / WORLD_W) | 0, d = c + 0.5 + Math.max(0, this.elev[j]) * 1.6 + hash(j - y * WORLD_W, y, s + 5) * 2.2; if (d < cost[j]) { cost[j] = d; down[j] = i; push([d, j]); } }); }
    for (let i = 0; i < N; i++) {
      if (b[i] !== B.mountain) continue; const y = (i / WORLD_W) | 0, x = i - y * WORLD_W, h = hash(x, y, s + 6); if (h < 0.4 || around(x, y, 4).some(([a, c]) => (a !== x || c !== y) && b[c * WORLD_W + a] === B.mountain && hash(a, c, s + 6) > h)) continue;
      const path = []; let j = i; while (j >= 0 && !this.sea[j]) { path.push(j); j = down[j]; } if (j < 0 || path.length < 6) continue;
      for (const k of path) { this.river[k] = down[k]; this.flow[k]++; }
    }
  }
  /** Villages and resource spots, spaced apart, each on ground that suits it. */
  #places() {
    const b = this.biomes, s = this.seed & 0xffff, H = [3, 4].map((n) => { const a = new Float32Array(b.length); for (let i = 0; i < a.length; i++) a[i] = hash(i % WORLD_W, (i / WORLD_W) | 0, s + n); return a; });
    const first = (h, x, y, R) => { const v = h[y * WORLD_W + x]; for (const [a, c] of around(x, y, R)) if (h[c * WORLD_W + a] > v) return false; return true; };
    for (let i = 0; i < b.length; i++) {
      const id = BIOME_IDS[b[i]], y = (i / WORLD_W) | 0, x = i % WORLD_W; if (BIOMES[id].barrier || id === 'coast' || id === 'swamp') continue;
      if (this.river[i] < 0 && SPOTS.village.on.includes(id) && first(H[0], x, y, 4)) this.spots[i] = SPOT_IDS.indexOf('village');
      else if (first(H[1], x, y, 2)) { const k = Object.keys(SPOTS).find((q) => q !== 'village' && SPOTS[q].on.includes(id)); if (k) this.spots[i] = SPOT_IDS.indexOf(k); }
    }
  }

  /* ------------------------------------------------------------- lookups */
  #i(k, y) { let x = k; if (typeof k === 'string') [x, y] = tileOf(k); return y >= 0 && y < WORLD_H ? y * WORLD_W + wrapX(x) : -1; }
  biome(k, y) { const i = this.#i(k, y); return i < 0 ? 'snow' : BIOME_IDS[this.biomes[i]]; }
  spot(k, y) { const i = this.#i(k, y); return i < 0 ? null : SPOT_IDS[this.spots[i]]; }
  continent(k, y) { return this.continents[this.cont[Math.max(0, this.#i(k, y))]]; }
  /** Land and shallows can be claimed. Deep ocean and polar ice never can. */
  claimable(k, y) { return !BIOMES[this.biome(k, y)].barrier; }
  solid(k, y) { const b = this.biome(k, y); return !BIOMES[b].barrier && b !== 'coast'; }
  open(k, season) { return this.continent(k).opens <= season; }
  yields(k, y) { const o = { ...BIOMES[this.biome(k, y)].yields }, s = this.spot(k, y); if (s) for (const [m, n] of Object.entries(SPOTS[s].add)) o[m] = (o[m] || 0) + n; return o; }
  info(k) { const [x, y] = tileOf(k), c = this.continent(k), i = this.#i(k); return { x, y, biome: this.biome(k), spot: this.spot(k), river: this.river[i] >= 0, yields: this.yields(k), claimable: this.claimable(k), opens: c.opens }; }
}
let last = null;
export const worldFor = (seed) => (last?.seed === seed >>> 0 ? last : (last = new World(seed)));

