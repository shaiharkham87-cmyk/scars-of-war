// The endless world. Terrain is a pure function of a seed and two whole numbers, worked out chunk by chunk when somebody looks.
// It has no width, no height, and no edge, and it never repeats. The server and every browser reach identical tiles,
// so unclaimed land is never stored or sent. Tiles are pointy hexes in offset rows ("x,y"); both numbers may be negative.
export const CHUNK = 16;
/** Which terrain recipe this is. Saves remember it: change the recipe and existing empires must be moved (server/migrate.js). */
export const GEN = 2;
/** Whole numbers stay exact up to here, about a quadrillion tiles each way. */
export const FARTHEST = 2 ** 50;

/* --------------------------------------------------------------- hex grid */
const WHOLE = /^(?:0|-?[1-9]\d{0,15})$/;
/** Read one coordinate. Returns null unless it is a plain whole number that stays exact. */
export const whole = (s) => { const n = WHOLE.test(s) ? Number(s) : NaN; return Math.abs(n) <= FARTHEST ? n : null; };
const pair = (k, sep) => { const p = String(k).split(sep), a = whole(p[0]), b = whole(p[1]); return p.length === 2 && a !== null && b !== null ? [a, b] : null; };
export const tileKey = (x, y) => `${x},${y}`;
export const tileOf = (k) => { const i = k.indexOf(','); return [+k.slice(0, i), +k.slice(i + 1)]; };
export const isTile = (k) => !!pair(k, ',');
/** Neighbour steps in the order E, SE, SW, W, NW, NE, for even and odd rows. */
export const STEPS = [[[1, 0], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1]], [[1, 0], [1, 1], [0, 1], [-1, 0], [0, -1], [1, -1]]];
export const neighbors = (k) => { const [x, y] = tileOf(k); return STEPS[y & 1].map(([a, b]) => tileKey(x + a, y + b)); };
const axial = (x, y) => x - (y - (y & 1)) / 2;
/** Steps between two tiles. */
export function tileDist(a, b) { const [ax, ay] = typeof a === 'string' ? tileOf(a) : a, [bx, by] = typeof b === 'string' ? tileOf(b) : b, r = ay - by, q = axial(ax, ay) - axial(bx, by); return (Math.abs(q) + Math.abs(r) + Math.abs(q + r)) / 2; }
/** Every tile within R steps, as [x, y]. */
export function around(x, y, R) { const o = [], q0 = axial(x, y); for (let dr = -R; dr <= R; dr++) { const r = y + dr; for (let dq = Math.max(-R, -dr - R); dq <= Math.min(R, -dr + R); dq++) o.push([q0 + dq + (r - (r & 1)) / 2, r]); } return o; }
export const chunkKey = (cx, cy) => `${cx}:${cy}`;
export const chunkOf = (k) => { const [x, y] = tileOf(k); return chunkKey(Math.floor(x / CHUNK), Math.floor(y / CHUNK)); };
/** Read a chunk key such as "-3:12". Returns null for anything else. */
export const parseChunk = (k) => pair(k, ':');

/* --------------------------------------------------------- frontier rings */
// The land opens outward from the centre of the world: a round heartland in season 1, then one more ring every season.
export const HEART = 224, RING = 96, ROW = 0.8660254037844386;
/** Distance from the centre of the world, in tiles, as the crow flies. */
export const fromCentre = (x, y) => { const X = x + 0.5 * (y & 1), Y = y * ROW; return Math.sqrt(X * X + Y * Y); };
/** The season in which a tile opens. 1 is the heartland. */
export const ringAt = (x, y) => { const d = fromCentre(x, y); return d < HEART ? 1 : 2 + Math.floor((d - HEART) / RING); };
/** How far the land is open in a season. */
export const openRadius = (season) => HEART + RING * (season - 1);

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
  snow:     { name: 'Eternal Ice', color: '#d7e4f0', yields: {}, barrier: true },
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
const SPOT_OF = Object.fromEntries(BIOME_IDS.map((b) => [b, SPOT_IDS.indexOf(Object.keys(SPOTS).find((q) => q !== 'village' && SPOTS[q].on.includes(b)))]).filter(([, i]) => i > 0));

/* ------------------------------------------------------------------ noise */
// Only + - * / floor and sqrt are used, so every browser engine reaches identical tiles.
const WRAP = 4294967296, clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
// Integer maths works on 32 bits. What lies above them is mixed in separately, or the world would repeat every four billion tiles.
const high = (x, y) => { const a = x - (x | 0), b = y - (y | 0); return a || b ? Math.imul(a / WRAP, 0x2c1b3c6d) ^ Math.imul(b / WRAP, 0x297a2d39) : 0; };
/** A random number from 0 to 1 that belongs to a tile. */
export const hash = (x, y, s = 0) => { let h = (Math.imul(x + 101, 374761393) ^ Math.imul(y + 211, 668265263) ^ Math.imul(s + 7, 2246822519) ^ high(x, y)) >>> 0; h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0; return ((h ^ (h >>> 16)) >>> 0) / WRAP; };
const GX = [1, 0.924, 0.707, 0.383, 0, -0.383, -0.707, -0.924, -1, -0.924, -0.707, -0.383, 0, 0.383, 0.707, 0.924], GY = [0, 0.383, 0.707, 0.924, 1, 0.924, 0.707, 0.383, 0, -0.383, -0.707, -0.924, -1, -0.924, -0.707, -0.383];
const lean = (x, y, s, hi, dx, dy) => { let h = Math.imul(x, 0x9e3779b1) ^ Math.imul(y, 0x85ebca77) ^ s ^ hi; h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h = Math.imul(h ^ (h >>> 12), 0x297a2d39); h = (h ^ (h >>> 15)) & 15; return GX[h] * dx + GY[h] * dy; };
/** Gradient noise, about -1 to 1. The slope at each grid point is hashed from its whole coordinates, not looked up in a table, so there is no period. */
function noise(x, y, s) {
  const X = Math.floor(x), Y = Math.floor(y), a = x - X, b = y - Y, u = a * a * a * (a * (a * 6 - 15) + 10), v = b * b * b * (b * (b * 6 - 15) + 10), far = X !== (X | 0) || Y !== (Y | 0) || X === 2147483647 || Y === 2147483647;
  const p = lean(X, Y, s, far ? high(X, Y) : 0, a, b), q = lean(X + 1, Y, s, far ? high(X + 1, Y) : 0, a - 1, b), r = lean(X, Y + 1, s, far ? high(X, Y + 1) : 0, a, b - 1), t = lean(X + 1, Y + 1, s, far ? high(X + 1, Y + 1) : 0, a - 1, b - 1), m = p + (q - p) * u;
  return (m + (r + (t - r) * u - m) * v) * 1.5;
}
/** Several octaves. Each one is turned and scaled by an odd amount, so their grids never line up. */
function fbm(x, y, s, f, oct) { let sum = 0, k = 1, t = 0; x *= f; y *= f; for (let i = 0; i < oct; i++) { sum += noise(x, y, s + Math.imul(i + 1, 0x3c6ef372)) * k; t += k; k *= 0.5; const z = (x * 0.8 - y * 0.6) * 2.03; y = (x * 0.6 + y * 0.8) * 2.03; x = z; } return sum / t; }
/** The last few thousand results. Two halves take turns, so old entries fall away without any bookkeeping. */
class Recent {
  constructor(max) { this.max = max; this.a = new Map(); this.b = new Map(); }
  get size() { return this.a.size + this.b.size; }
  get(k) { let v = this.a.get(k); if (v === undefined && (v = this.b.get(k)) !== undefined) this.set(k, v); return v; }
  set(k, v) { if (this.a.size >= this.max / 2) { this.b = this.a; this.a = new Map(); } this.a.set(k, v); return v; }
}
const ring = (R) => [0, 1].map((p) => around(0, p, R).filter(([x, y]) => x || y !== p).map(([x, y]) => [x, y - p])), NEAR2 = ring(2), NEAR4 = ring(4);

/* -------------------------------------------------------------- the world */
const N = CHUNK * CHUNK, REACH = 2, LONGEST = REACH * CHUNK, SPAN = 2 * LONGEST + 3, DEN = 64; // a river is never longer than LONGEST, so a chunk only asks its neighbours within REACH
export const LAIR_LAND = { grubnok: 'swamp', vesska: 'forest', kaelvhorr: 'mountain', madrigal: 'hills', oruvaal: 'desert' };
const LAIR_IDS = Object.keys(LAIR_LAND);
export class World {
  constructor(seed) {
    this.seed = seed >>> 0; this.s = Array.from({ length: 12 }, (_, i) => Math.imul(this.seed ^ Math.imul(i + 1, 0x6c8e9cf5), 0x9e3779b1) ^ (this.seed >>> 7)); this.salt = this.seed & 0xffff;
    this.raws = new Recent(3000); this.beds = new Recent(1500); this.springs = new Recent(1500); this.done = new Recent(1200); this.dens = new Recent(2000); this.last = null;
  }

  /* ------------------------------------------------ 1. the shape of the land */
  /** Height and biome of one tile from noise alone. Writes into #b and #e. */
  #b = 0; #e = 0;
  #shape(x, y) {
    const s = this.s, X = x + 0.5 * (y & 1), Y = y * ROW, home = clamp(1.5 - Math.sqrt(X * X + Y * Y) / 300, 0, 1);
    // Continents: bent noise. Two far slower fields decide whether a region is open sea or a great landmass, and how rugged it is.
    const wx = X + fbm(X, Y, s[0], 0.016, 3) * 30, wy = Y + fbm(X, Y, s[1], 0.016, 3) * 30, rough = fbm(X, Y, s[2], 0.05, 4), vast = noise(X / 830, Y / 830, s[3]) * 0.36 + noise(X / 3100, Y / 3100, s[4]) * 0.22, wild = noise(X / 1300, Y / 1300, s[5]);
    const h = clamp(fbm(wx, wy, s[6], 0.011, 3) * 1.15, -0.42, 0.5) + rough * 0.42 + 0.075 + vast * (1 - home);
    const cold = (noise(X / 290, Y / 290, s[7]) * 0.55 + noise(X / 1700, Y / 1700, s[8]) * 0.75) * (1 - home * 0.5) + rough * 0.1;
    if (cold < -0.6) { this.#b = B.snow; this.#e = 0.12; return; }
    this.#e = clamp(h, -1, 1); if (h <= -0.11) { this.#b = B.ocean; return; } if (h <= 0) { this.#b = B.coast; return; }
    const ridge = 1 - Math.abs(fbm(X, Y, s[9], 0.026, 3)) * 2.9, peak = ridge * clamp(h * 3.2, 0, 1) + rough * 0.12 + wild * 0.1, wet = fbm(X, Y, s[10], 0.024, 3) + noise(X / 640, Y / 640, s[11]) * 0.22, heat = 0.5 + cold;
    this.#b = peak > 0.83 ? B.mountain : peak > 0.7 ? B.hills : heat > 0.5 && wet < (heat - 0.5) * 0.55 - 0.12 ? B.desert : wet > 0.2 && h < 0.5 && ridge < 0.5 ? B.swamp : wet > 0.05 || (heat < 0.2 && wet > -0.1) ? B.forest : wet < -0.26 && ridge > 0.1 ? B.hills : B.grass;
    this.#e = clamp(0.06 + h * 0.3 + Math.max(0, peak - 0.45) * 0.9, 0.04, 1);
  }
  /** A quick look at one tile for sketches and the minimap: the biome before ponds, shores, and rivers are settled. */
  glance(x, y) { this.#shape(x, y); return this.#b; }
  #raw(cx, cy) {
    const key = chunkKey(cx, cy), hit = this.raws.get(key); if (hit) return hit; const bio = new Uint8Array(N), elev = new Float32Array(N), x0 = cx * CHUNK, y0 = cy * CHUNK;
    for (let y = 0, i = 0; y < CHUNK; y++) for (let x = 0; x < CHUNK; x++, i++) { this.#shape(x0 + x, y0 + y); bio[i] = this.#b; elev[i] = this.#e; } return this.raws.set(key, { bio, elev });
  }
  /** Raw biomes of a chunk and everything around it, 48 x 48 tiles. */
  #wide(cx, cy) { const W3 = CHUNK * 3, o = new Uint8Array(W3 * W3); for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) { const { bio } = this.#raw(cx + i - 1, cy + j - 1); for (let y = 0; y < CHUNK; y++) o.set(bio.subarray(y * CHUNK, (y + 1) * CHUNK), (j * CHUNK + y) * W3 + i * CHUNK); } return o; }

  /* --------------------------------------------- 2. ponds, shores, and rivers */
  /** Fill puddles of fewer than 7 tiles, and put a shore between every land and deep water. */
  #bed(cx, cy) {
    const key = chunkKey(cx, cy), hit = this.beds.get(key); if (hit) return hit; const W3 = CHUNK * 3, w = this.#wide(cx, cy), raw = this.#raw(cx, cy), bio = raw.bio.slice(), elev = raw.elev.slice(), wet = (i) => w[i] === B.ocean || w[i] === B.coast, q = new Int32Array(7);
    for (let y = 0, i = 0; y < CHUNK; y++) for (let x = 0; x < CHUNK; x++, i++) {
      const at = (y + CHUNK) * W3 + x + CHUNK; if (!wet(at)) continue; let n = 1, shore = false; q[0] = at;
      for (let k = 0; k < n && n < 7; k++) for (const [a, b] of STEPS[((q[k] / W3) | 0) & 1]) { const j = q[k] + b * W3 + a; if (!wet(j)) continue; let seen = false; for (let m = 0; m < n; m++) if (q[m] === j) { seen = true; break; } if (!seen && n < 7) q[n++] = j; }
      if (n < 7) { bio[i] = B.grass; elev[i] = 0.05; continue; }
      if (bio[i] === B.ocean) { for (const [a, b] of STEPS[y & 1]) { const v = w[at + b * W3 + a]; if (v !== B.ocean && v !== B.coast && v !== B.snow) shore = true; } if (shore) bio[i] = B.coast; }
    }
    return this.beds.set(key, { bio, elev });
  }
  /** Rivers that rise in this chunk, each as a list of tiles from the spring to the last one before open water. */
  #spring(cx, cy) {
    const key = chunkKey(cx, cy), hit = this.springs.get(key); if (hit) return hit; const out = [], own = this.#raw(cx, cy); if (!own.bio.includes(B.mountain)) return this.springs.set(key, out); const W3 = CHUNK * 3, w = this.#wide(cx, cy), s = this.salt + 6;
    for (let y = 0, i = 0; y < CHUNK; y++) for (let x = 0; x < CHUNK; x++, i++) {
      if (own.bio[i] !== B.mountain) continue; const X = cx * CHUNK + x, Y = cy * CHUNK + y, h = hash(X, Y, s); if (h < 0.4 || NEAR4[y & 1].some(([a, b]) => w[(y + b + CHUNK) * W3 + x + a + CHUNK] === B.mountain && hash(X + a, Y + b, s) > h)) continue;
      const path = this.#descend(X, Y); if (path && path.length >= 6) out.push(path);
    }
    return this.springs.set(key, out);
  }
  /** The cheapest winding way down from a spring to water. Two rivers that meet share the rest of their way, because both follow the same costs. */
  #descend(X, Y) {
    const C = LONGEST + 1, cost = (this.cost ||= new Float64Array(SPAN * SPAN)), from = (this.from ||= new Int32Array(SPAN * SPAN)), HC = (this.hc ||= new Float64Array(SPAN * SPAN * 6)), HI = (this.hi ||= new Int32Array(SPAN * SPAN * 6)); cost.fill(Infinity); let size = 0, bcx = NaN, bcy = NaN, bed = null;
    const push = (c, t) => { let i = size++; while (i) { const u = (i - 1) >> 1; if (HC[u] <= c) break; HC[i] = HC[u]; HI[i] = HI[u]; i = u; } HC[i] = c; HI[i] = t; }; // a small binary heap
    const drop = () => { const c = HC[--size], t = HI[size]; let i = 0; for (;;) { let k = i * 2 + 1; if (k >= size) break; if (k + 1 < size && HC[k + 1] < HC[k]) k++; if (HC[k] >= c) break; HC[i] = HC[k]; HI[i] = HI[k]; i = k; } HC[i] = c; HI[i] = t; };
    const start = C * SPAN + C; cost[start] = 0; from[start] = -1; push(0, start);
    for (let n = 0; size && n < 2400; n++) {
      const c = HC[0], i = HI[0]; drop(); if (c > cost[i]) { n--; continue; } const dy = (i / SPAN) | 0, dx = i - dy * SPAN, x = X + dx - C, y = Y + dy - C, cx = Math.floor(x / CHUNK), cy = Math.floor(y / CHUNK); if (cx !== bcx || cy !== bcy) { bed = this.#bed(cx, cy); bcx = cx; bcy = cy; }
      const t = (y - cy * CHUNK) * CHUNK + x - cx * CHUNK, b = bed.bio[t]; if (b === B.snow) continue;
      if (b === B.ocean || b === B.coast) { const path = []; for (let j = from[i]; j >= 0; j = from[j]) { const ry = (j / SPAN) | 0; path.push([X + j - ry * SPAN - C, Y + ry - C]); } path.reverse(); path.push([x, y]); return path.length - 1 <= LONGEST ? path : null; }
      const d = c + 0.5 + Math.max(0, bed.elev[t]) * 1.6 + hash(x, y, this.salt + 5) * 2.2; // leaving a tile costs by its height
      if (dx < 1 || dy < 1 || dx > SPAN - 2 || dy > SPAN - 2) continue; for (const [p, q] of STEPS[y & 1]) { const j = i + q * SPAN + p; if (d < cost[j]) { cost[j] = d; from[j] = i; push(d, j); } }
    }
    return null;
  }

  /* --------------------------------------------------- 3. the finished chunk */
  /** Everything about 16 x 16 tiles: biome, height, river (the step it flows along, or -1), how many springs feed it, and spots. */
  chunk(cx, cy) {
    const l = this.last; if (l && l.cx === cx && l.cy === cy) return l; const key = chunkKey(cx, cy), hit = this.done.get(key); if (hit) return (this.last = hit);
    const { bio, elev } = this.#bed(cx, cy), river = new Int8Array(N).fill(-1), flow = new Uint8Array(N), spots = new Uint8Array(N), x0 = cx * CHUNK, y0 = cy * CHUNK;
    for (let j = -REACH; j <= REACH; j++) for (let i = -REACH; i <= REACH; i++) for (const path of this.#spring(cx + i, cy + j)) for (let n = 0; n < path.length - 1; n++) { const x = path[n][0] - x0, y = path[n][1] - y0; if (x < 0 || y < 0 || x >= CHUNK || y >= CHUNK) continue; const t = y * CHUNK + x; if (river[t] < 0) river[t] = STEPS[y & 1].findIndex(([a, b]) => path[n][0] + a === path[n + 1][0] && path[n][1] + b === path[n + 1][1]); if (flow[t] < 255) flow[t]++; }
    const first = (x, y, s, near) => { const v = hash(x, y, s); return near[y & 1].every(([a, b]) => hash(x + a, y + b, s) <= v); };
    for (let y = 0, i = 0; y < CHUNK; y++) for (let x = 0; x < CHUNK; x++, i++) {
      const id = BIOME_IDS[bio[i]], X = x0 + x, Y = y0 + y; if (BIOMES[id].barrier || id === 'coast' || id === 'swamp') continue;
      if (river[i] < 0 && SPOTS.village.on.includes(id) && first(X, Y, this.salt + 3, NEAR4)) spots[i] = SPOT_IDS.indexOf('village'); else if (first(X, Y, this.salt + 4, NEAR2)) spots[i] = SPOT_OF[id] || 0;
    }
    return (this.last = this.done.set(key, { cx, cy, bio, elev, river, flow, spots }));
  }
  /** Wild lairs: about every other 64 x 64 stretch beyond the heartland has one, on the ground its tyrant likes. */
  #den(cx, cy) {
    const key = chunkKey(cx, cy), hit = this.dens.get(key); if (hit !== undefined) return hit; const s = this.salt; let den = null;
    if (hash(cx, cy, s + 21) < 0.6) { const boss = LAIR_IDS[(hash(cx, cy, s + 22) * LAIR_IDS.length) | 0], want = B[LAIR_LAND[boss]]; for (let n = 0; n < 24; n++) { const x = cx * DEN + 4 + ((hash(cx, cy, s + 100 + n) * (DEN - 8)) | 0), y = cy * DEN + 4 + ((hash(cx, cy, s + 200 + n) * (DEN - 8)) | 0), b = this.glance(x, y); if (b === B.ocean || b === B.coast || b === B.snow || ringAt(x, y) < 2) continue; if (b === want) { den = { x, y, k: tileKey(x, y), boss }; break; } den ||= { x, y, k: tileKey(x, y), boss }; } }
    return this.dens.set(key, den);
  }

  /* ------------------------------------------------------------- lookups */
  #at(k, y, f) { let x = k; if (typeof k === 'string') [x, y] = tileOf(k); const cx = Math.floor(x / CHUNK), cy = Math.floor(y / CHUNK), c = this.chunk(cx, cy); return c[f][(y - cy * CHUNK) * CHUNK + x - cx * CHUNK]; }
  biome(k, y) { return BIOME_IDS[this.#at(k, y, 'bio')]; }
  elev(k, y) { return this.#at(k, y, 'elev'); }
  /** The tile a river flows on to, or null where there is none. */
  river(k, y) { const d = this.#at(k, y, 'river'); if (d < 0) return null; const [a, b] = typeof k === 'string' ? tileOf(k) : [k, y], [p, q] = STEPS[b & 1][d]; return tileKey(a + p, b + q); }
  spot(k, y) { return SPOT_IDS[this.#at(k, y, 'spots')]; }
  /** The boss whose wild lair stands on a tile, or null. */
  lair(k, y) { const [a, b] = typeof k === 'string' ? tileOf(k) : [k, y], d = this.#den(Math.floor(a / DEN), Math.floor(b / DEN)); return d && d.x === a && d.y === b ? d.boss : null; }
  /** Every wild lair in a rectangle of tiles, as { x, y, k, boss }. */
  lairsIn(x0, y0, x1, y1) { const o = []; for (let cy = Math.floor(y0 / DEN); cy <= Math.floor(y1 / DEN); cy++) for (let cx = Math.floor(x0 / DEN); cx <= Math.floor(x1 / DEN); cx++) { const d = this.#den(cx, cy); if (d && d.x >= x0 && d.x <= x1 && d.y >= y0 && d.y <= y1) o.push(d); } return o; }
  /** Land and shallows can be claimed. Deep ocean and ice never can. */
  claimable(k, y) { return !BIOMES[this.biome(k, y)].barrier; }
  solid(k, y) { const b = this.biome(k, y); return !BIOMES[b].barrier && b !== 'coast'; }
  open(k, season) { return ringAt(...tileOf(k)) <= season; }
  yields(k, y) { const o = { ...BIOMES[this.biome(k, y)].yields }, s = this.spot(k, y); if (s) for (const [m, n] of Object.entries(SPOTS[s].add)) o[m] = (o[m] || 0) + n; return o; }
  info(k) { const [x, y] = tileOf(k); return { x, y, biome: this.biome(k), spot: this.spot(k), river: this.#at(x, y, 'river') >= 0, yields: this.yields(k), claimable: this.claimable(k), opens: ringAt(x, y) }; }
}
let last = null;
export const worldFor = (seed) => (last?.seed === seed >>> 0 ? last : (last = new World(seed)));

const PA = ['Ashen', 'Amber', 'Briar', 'Cinder', 'Dawn', 'Elder', 'Fallow', 'Gale', 'Hollow', 'Iron', 'Larch', 'Mourn', 'North', 'Oath', 'Pale', 'Raven', 'Salt', 'Thorn', 'Umber', 'Wolf'], PB = ['ford', 'reach', 'mere', 'fell', 'watch', 'hollow', 'barrow', 'wick', 'moor', 'crag', 'stead', 'vale', 'march', 'holt', 'gate'];
export const tileName = (k) => { const [x, y] = tileOf(k); return PA[(hash(x, y, 2) * PA.length) | 0] + PB[(hash(x, y, 3) * PB.length) | 0]; };
