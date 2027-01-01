// Moves a save from the old wrapping globe onto the endless world. Everybody keeps their fort, the size and shape of their land, and every
// territory's level, name, garrison, goods, and running build. The middle of the globe becomes the centre of the world (0, 0), so neighbours
// stay neighbours. The ground itself is new, so each empire is set down on the nearest spot where its land fits and looks the most like before.
import * as W from '../public/shared/worldgen.js';
import { World as Globe, WORLD_W, WORLD_H } from './globe.js';

const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
/** Returns the seasonal tyrants that still need a lair of their own in a frontier ring. */
export function fromGlobe(db, T) {
  const w = db.world, season = w.season?.n || 1, old = new Globe(db.worldSeed), tiles = {}, terr = {}, lairs = {}, homes = [], held = new Map();
  for (const [k, id] of Object.entries(w.tiles)) (held.get(id) || held.set(id, []).get(id)).push(k);
  const free = (x, y) => T.claimable(x, y) && W.ringAt(x, y) <= season && !own(tiles, W.tileKey(x, y)) && !own(lairs, W.tileKey(x, y)) && !T.lair(x, y);
  const keepable = (x, y) => T.solid(x, y) && T.biome(x, y) !== 'mountain' && free(x, y) && W.around(x, y, 1).every(([a, b]) => T.solid(a, b));
  const odd = (t, x, y) => (T.biome(x, y) === t.bio ? 0 : 4) + (T.spot(x, y) === t.spot ? 0 : 1);
  /** The best shift for one connected patch of land, near where it lay: as few lost tiles as possible, then the same kind of ground, then close by. The first tile leads. */
  function fit(patch, capital) {
    const [lead] = patch;
    for (const R of [20, 50, 100, 200]) {
      let best = null, low = Infinity;
      for (const [a, b] of W.around(0, 0, R)) {
        if (b & 1) continue; let s = W.tileDist([a, b], [0, 0]) * 0.25; const x = lead.x + a, y = lead.y + b; if (s >= low || !(capital ? keepable(x, y) : free(x, y))) continue; // an even number of rows, or the hexes would shear
        if (capital) { for (const h of homes) if (W.tileDist(h, [x, y]) < 6) s += 25; s += odd(lead, x, y) * 2; }
        for (const t of patch) { if (s >= low) break; s += free(t.x + a, t.y + b) ? odd(t, t.x + a, t.y + b) : 9; } if (s < low) { low = s; best = [a, b]; }
      }
      if (best) return best;
    }
    return null;
  }
  /** Set one empire down: every connected patch moves as one piece, the capital's first. Returns old key -> new key. */
  function settle(id, home, list) {
    const [hx, hy] = W.tileOf(home), map = new Map(), late = [], lost = () => { throw new Error(`no room on the endless world for ${id}`); };
    const left = new Map([home, ...list].map((k) => { const [x, y] = W.tileOf(k), t = { k, x: ((((x - hx + WORLD_W / 2) % WORLD_W) + WORLD_W) % WORLD_W) + hx - WORLD_W, y: y - WORLD_H / 2, bio: old.biome(k), spot: old.spot(k) }; return [W.tileKey(t.x, t.y), t]; })); // land across the old seam lies beside its capital again
    const take = (t, x, y) => { const n = W.tileKey(x, y); map.set(t.k, n); tiles[n] = id; if (w.terr && own(w.terr, t.k)) terr[n] = w.terr[t.k]; }; let base = null;
    for (const [k0, t0] of left) { // the capital is the first entry, so its patch goes first
      left.delete(k0); const patch = [t0]; for (const t of patch) for (const n of W.neighbors(W.tileKey(t.x, t.y))) if (left.has(n)) { patch.push(left.get(n)); left.delete(n); }
      const by = fit(patch, !base); if (!by) { if (!base) lost(); late.push(...patch); continue; } if (!base) { base = [t0.x + by[0], t0.y + by[1]]; homes.push(base); }
      for (const t of patch) if (free(t.x + by[0], t.y + by[1])) take(t, t.x + by[0], t.y + by[1]); else late.push(t);
    }
    for (const t of late) { // the few tiles that would fall into deep water go to the nearest free ground at the border instead
      let c = [...new Set([...map.values()].flatMap(W.neighbors))].filter((k) => free(...W.tileOf(k))); for (let R = 10; !c.length && R < 400; R *= 2) c = W.around(...base, R).filter(([x, y]) => free(x, y)).map(([x, y]) => W.tileKey(x, y));
      if (!c.length) lost(); const cost = (k) => W.tileDist(k, base) + odd(t, ...W.tileOf(k)); c.sort((a, b) => cost(a) - cost(b)); take(t, ...W.tileOf(c[0]));
    }
    return map;
  }
  const all = Object.values(db.empires), byAge = (a, b) => (a.created || 0) - (b.created || 0) || (a.id < b.id ? -1 : 1);
  const lay = (e) => { if (!e.home) return; const map = settle(e.id, e.home, held.get(e.id) || []), [x, y] = W.tileOf((e.home = map.get(e.home))); e.log?.push({ at: Date.now(), text: `The world has become endless. Your capital now stands at X ${x}, Y ${y}, with all its land.` }); if (e.log?.length > 40) e.log.shift(); };
  for (const e of all.filter((q) => !q.ai).sort(byAge)) lay(e); // players choose first
  for (const p of Object.values(db.players)) { const e = own(db.empires, p.own) ? db.empires[p.own] : null; if (e?.home) p.homeTile = e.home; else if (p.homeTile) p.homeTile = settle('reserved', p.homeTile, [p.homeTile]).get(p.homeTile); }
  for (const e of all.filter((q) => q.ai).sort(byAge)) lay(e);
  const later = [];
  for (const [k, boss] of Object.entries(w.lairs || {})) {
    const n = Number(/^season(\d+)$/.exec(boss)?.[1]) || 1; if (n > 1) { later.push(n); continue; } const [x0, y0] = W.tileOf(k), X = x0 - WORLD_W / 2, Y = y0 - WORLD_H / 2, want = W.LAIR_LAND[boss]; let spot = null;
    for (const need of [want, null]) for (const R of [12, 30, 70, 150]) { if (spot) break; let d = Infinity; for (const [x, y] of W.around(X, Y, R)) { const n2 = W.tileDist([x, y], [X, Y]); if (n2 < d && T.solid(x, y) && (!need || T.biome(x, y) === need) && free(x, y) && homes.every((h) => W.tileDist(h, [x, y]) >= 5)) { d = n2; spot = W.tileKey(x, y); } } }
    if (spot) lairs[spot] = boss;
  }
  Object.assign(w, { tiles, terr, lairs, gen: W.GEN }); delete w.radius;
  return later.sort((a, b) => a - b);
}
