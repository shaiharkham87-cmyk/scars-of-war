// Builds a save file with ready-made players for tests.
// By default it writes the old v3 disc map, so every server test also proves that old saves move onto the endless world.
// With `worldSeed` it writes a current save, with the capitals side by side near the centre. With `globe` too, it writes a save from the old wrapping globe.
import crypto from 'node:crypto';
import * as D from '../public/shared/data.js';
import * as W from '../public/shared/worldgen.js';
import * as G from '../server/globe.js';
const SPOTS = ['2,2', '-3,2', '2,-4', '-2,-1', '4,-1', '-4,5', '0,4', '1,-2'], V3 = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
function site(seed, globe) {
  const M = globe ? G : W, T = globe ? new G.World(seed) : W.worldFor(seed), good = (x, y) => T.solid(x, y) && T.biome(x, y) !== 'mountain', open = (x, y) => (globe ? T.continent(x, y).opens === 1 : W.ringAt(x, y) === 1); let best = null, top = -1;
  const [x0, x1, y0, y1] = globe ? [0, G.WORLD_W, 30, G.WORLD_H - 30] : [-90, 90, -90, 90];
  for (let y = y0; y < y1; y += 3) for (let x = x0; x < x1; x += 3) { if (!good(x, y) || !open(x, y)) continue; const n = M.around(x, y, 8), v = n.filter(([a, b]) => good(a, b)).length + new Set(n.map(([a, b]) => T.biome(a, b))).size * 12; if (v > top) { top = v; best = [x, y]; } }
  const o = []; for (const [x, y] of M.around(...best, 18).sort((a, b) => M.tileDist(a, best) - M.tileDist(b, best))) if (good(x, y) && M.around(x, y, 1).every(([a, b]) => good(a, b)) && o.every((k) => M.tileDist(k, [x, y]) >= 5)) o.push(M.tileKey(x, y));
  return o;
}
const at = (list, i) => list[((i % list.length) + list.length) % list.length];
export function seedDB(people, { worldSeed, globe } = {}) {
  const spots = worldSeed == null ? SPOTS : site(worldSeed, globe), near = worldSeed == null ? (k) => { const [q, r] = k.split(',').map(Number); return V3.map(([a, b]) => `${q + a},${r + b}`); } : globe ? G.neighbors : W.neighbors;
  const db = { players: {}, empires: {}, world: { ...(worldSeed == null ? { radius: 9 } : { seed: worldSeed, ...(globe ? {} : { gen: W.GEN }) }), tiles: {}, lairs: {}, season: null, crowns: [] }, ...(worldSeed == null ? {} : { worldSeed }) }, tokens = {};
  Object.entries(people).forEach(([key, o], i) => {
    const t = (tokens[key] = crypto.randomBytes(24).toString('base64url')), pid = `p_${key.toLowerCase()}`, eid = `e_${key.toLowerCase()}`, home = spots[i], ids = [...new Set([...D.STARTERS, ...(o.units || []), ...(o.deck || [])])];
    db.players[pid] = { pid, tokenHash: crypto.createHash('sha256').update(t).digest('hex'), name: o.name || key, created: 1, seen: 1, gold: o.gold || 0, earnedGems: o.earnedGems || 0, boughtGems: o.boughtGems || 0, shards: o.shards || 0, mats: { wood: 0, stone: 0, iron: 0, food: 0, ...o.mats }, units: Object.fromEntries(ids.map((u) => [u, { lvl: o.lvl || 1 }])), army: o.army || { vowblade: 20 }, deck: o.deck || D.STARTERS.slice(0, 6), fac: { barracks: 3, forge: 1, spire: 1, walls: 1, ...o.fac }, skins: o.skins || [], equip: o.equip || {}, castles: ['oathkeep'], castle: 'oathkeep', stats: o.stats || {}, daily: { day: 0, stats: {}, claimed: [] }, story: o.story || [], spin: { day: 0, extra: 0, bought: 0 }, boosts: { recruits: 0, gold: 0 }, bosses: {}, alliance: null, bestArmy: 0, bestTier: o.tier || 1, wins: 0, losses: 0, setup: true, homeTile: home, own: eid, empire: eid, blocked: [] };
    const tiles = [home, ...near(home).slice(0, o.land ?? 3)]; for (const k of tiles) db.world.tiles[k] = eid;
    db.empires[eid] = { id: eid, name: o.flag || key, owner: pid, flag: { c1: at(D.FLAG_COLORS, i), c2: at(D.FLAG_COLORS, 10 - i), p: at(D.FLAG_PATTERNS, i + 1), e: at(D.FLAG_EMBLEMS, i + 1) }, img: 0, home, base: { tier: o.tier || 1, ...(o.fort ? { tier: D.stageOf(o.fort), lvl: D.stepOf(o.fort) } : {}), ...(o.build ? { build: o.build } : {}), dmg: o.dmg || {}, destroyed: !!o.destroyed }, open: !!o.open, members: [{ pid, rank: 'Owner' }], perms: structuredClone(D.DEFAULT_PERMS), invites: [], treasury: { gold: 0, gems: 0, wood: 0, stone: 0, iron: 0, food: 0 }, xp: o.xp || 0, wins: 0, losses: 0, bossKills: 0, crowns: 0, incomeAt: Date.now() + 3600000, created: 1, shields: {}, log: [] };
  });
  return { db, tokens };
}
