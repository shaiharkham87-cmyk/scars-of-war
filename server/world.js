// The Conquest Map, empires (Flags), bases, seasons, and the shared treasury.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import * as D from '../public/shared/data.js';
import * as W from '../public/shared/worldgen.js';
import * as R from '../public/shared/territory.js';
import { data, saveSoon, newId, backup, FLAG_DIR, nameBlocked, report } from './db.js';
import { GameError, cleanText, track, card, grant } from './game.js';
import * as TR from './territory.js';
import { fromGlobe } from './migrate.js';

const fail = (m) => { throw new GameError(m); };
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, String(k));
const pick = (a) => a[crypto.randomInt(a.length)];
let H = { send() {}, online: new Set(), changed() {}, all() {} };
let T = null; // the endless terrain, grown from the world seed on demand. It is never saved: db.json holds only claimed tiles and lairs.

// Rival AI warlords, spread over the heartland, the weakest nearest the centre. They hold land from the first day and defend it in wars.
// [id, name, level, fort stage, territories, flag]
const F = (c1, c2, p, e) => ({ c1, c2, p, e });
const WARLORDS = [
  ['w_ashen', 'Ashen Concord', 3, 1, 8, F('#5b6575', '#b3263a', 'bars', 'flame')], ['w_tide', 'Tidewarden Reach', 5, 2, 20, F('#1f7a88', '#f4efe2', 'stripes', 'moon')],
  ['w_thorn', 'Thornveil Covenant', 7, 2, 28, F('#2f8f5b', '#14181f', 'saltire', 'tree')], ['w_copper', 'Copperhelm League', 10, 3, 38, F('#e07a23', '#6b4423', 'quarters', 'hammer')],
  ['w_rime', 'Rimehold Clans', 13, 3, 48, F('#2f5fd0', '#f4efe2', 'chevron', 'wolf')], ['w_last', 'The Last Meridian', 18, 4, 70, F('#14181f', '#f2c14e', 'disc', 'star')],
  ['w_bramble', 'Bramble Throne', 2, 1, 4, F('#6b4423', '#2f8f5b', 'diagonal', 'tree')], ['w_mire', 'Mirefolk Union', 4, 1, 14, F('#2f8f5b', '#f2c14e', 'halves', 'moon')],
  ['w_gild', 'Gilded Caravan', 6, 2, 24, F('#f2c14e', '#b3263a', 'stripes', 'shop')], ['w_crow', 'Stormcrow Host', 8, 2, 32, F('#14181f', '#2f5fd0', 'chevron', 'sword')],
  ['w_violet', 'Violet Synod', 9, 2, 35, F('#5b3fb5', '#f4efe2', 'cross', 'star')], ['w_iron', 'Ironbark Kindred', 11, 3, 42, F('#5b6575', '#e07a23', 'quarters', 'hammer')],
  ['w_salt', 'Saltcrown Isles', 12, 3, 45, F('#f4efe2', '#1f7a88', 'saltire', 'ranks')], ['w_dusk', 'Duskmantle Order', 14, 3, 50, F('#a33b86', '#14181f', 'bars', 'moon')],
  ['w_lance', 'Sunspear Dominion', 15, 4, 56, F('#b3263a', '#f2c14e', 'disc', 'sword')], ['w_frost', 'Frostlantern Pact', 16, 4, 60, F('#2f5fd0', '#1f7a88', 'diagonal', 'flame')],
];

/* ------------------------------------------------------------------ setup */
/** A fixed SAVE_SECRET also fixes the world, so a host that loses its disk regrows the same world. */
function newSeed() {
  if (/^\d{1,10}$/.test(process.env.WORLD_SEED || '')) return Number(process.env.WORLD_SEED) >>> 0;
  return process.env.SAVE_SECRET ? crypto.createHmac('sha256', process.env.SAVE_SECRET).update('oathmarch world').digest().readUInt32BE(0) : crypto.randomInt(2 ** 32);
}
export function init(hooks) {
  H = hooks; TR.init(hooks);
  const db = data();
  db.empires ||= {};
  const w = (db.world ||= { tiles: {}, lairs: {}, season: null, crowns: [] });
  w.season ||= { n: 1, startsAt: Date.now(), endsAt: Date.now() + seasonMs(), battles: 0 };
  if (!Number.isInteger(db.worldSeed)) db.worldSeed = newSeed();
  T = W.worldFor(db.worldSeed);
  if (Object.values(db.empires).some((e) => e.base.lvl == null)) backup('before-forts'); // the four old tiers become the first levels of stages 1 to 4
  for (const e of Object.values(db.empires)) { e.treasury.shards ??= 0; e.base = D.cleanBase(e.base); }
  const before = !w.terr; if (before) { if (Object.keys(w.tiles || {}).length) backup('before-territories'); w.terr = {}; } // from before territories had levels, garrisons, and storage
  let moved = null;
  if (w.seed === db.worldSeed && !w.gen) { backup('before-infinite'); const tyrants = fromGlobe(db, T); reindex(); for (const n of tyrants) seasonDen(n); console.log(`[map] ${Object.keys(w.tiles).length} claimed tiles moved from the old globe to the endless world. The old save is kept as db.before-infinite.json`); saveSoon(); }
  else if (w.seed !== db.worldSeed || w.gen !== W.GEN) moved = lift(db, w); // an even older map, or a new seed: everyone is set down again
  reindex();
  if (!Object.keys(w.lairs).length) {
    D.BOSS_IDS.forEach((b, i) => den(b, ...polar(70 + i * 16, (i / D.BOSS_IDS.length) * TAU + turn()), W.LAIR_LAND[b]));
    for (let n = 1; n <= w.season.n; n++) seasonDen(n);
  }
  const rank = WARLORDS.map((x) => x[2]).sort((a, b) => a - b);
  WARLORDS.forEach(([id, name, lvl, tier, land, flag], i) => {
    const old = own(db.empires, id) ? db.empires[id] : null; if (old?.home) return;
    const e = old || (db.empires[id] = blank({ id, name, flag })), at = polar(40 + rank.indexOf(lvl) * 9, i * 2.399963 + turn()); // the golden angle spreads them evenly
    e.home = settle(...at, { gap: 14, salt: i }) || pickHome(); setTile(e.home, id); const held = moved?.get(id) || 1, n = Math.max(held, land); claimNear(e, n - 1);
    if (old) e.xp = Math.max(0, e.xp - Math.max(0, n - Math.max(3, held)) * 25); // more land on a bigger world, same level
    else { e.ai = true; e.base.tier = tier; e.xp = Math.max(0, D.levelAt(lvl) + 20 - D.flagPoints({ tiles: tilesOf(id).length, fort: D.firstLevel(tier) })); }
  });
  if (moved) {
    for (const e of Object.values(db.empires)) if (!e.home) { e.home = pickHome(); setTile(e.home, e.id); claimNear(e, (moved.get(e.id) || 1) - 1); note(e, `The world has become endless. Your capital now stands at ${W.tileName(e.home)}.`); }
    for (const p of Object.values(db.players)) { const e = own(db.empires, p.own) ? db.empires[p.own] : null; if (e) p.homeTile = e.home; else if (p.homeTile) { p.homeTile = pickHome(); setTile(p.homeTile, 'reserved'); } }
    saveSoon();
  }
  if (before) for (const e of Object.values(db.empires)) oldIncome(e); // what the land earned under the old rules is paid out one last time
  TR.adopt(); setInterval(tick, 30000).unref(); setInterval(buildTick, 1000).unref(); buildTick();
  tick();
}
/** Take every empire off a map that no longer matches the seed. Returns how many territories each one held. */
function lift(db, w) {
  if (Object.keys(w.tiles || {}).length) backup('before-infinite'); // moving is one-way, so keep the old save beside the new one
  const held = new Map(); for (const id of Object.values(w.tiles || {})) held.set(id, (held.get(id) || 0) + 1);
  w.tiles = {}; w.terr = {}; w.lairs = {}; w.seed = db.worldSeed; w.gen = W.GEN; delete w.radius; for (const e of Object.values(db.empires)) e.home = null;
  return held;
}
const seasonMs = () => (Number(process.env.SEASON_DAYS) || D.SEASON_DAYS) * D.DAY_MS;
const blank = (o) => ({ id: '', name: '', owner: null, flag: { c1: '#b3263a', c2: '#f2c14e', p: 'halves', e: 'tower' }, img: 0, home: null, base: { tier: 1, lvl: 1, dmg: {}, destroyed: false }, open: false, members: [], perms: structuredClone(D.DEFAULT_PERMS), invites: [], treasury: { gold: 0, gems: 0, wood: 0, stone: 0, iron: 0, food: 0, shards: 0 }, xp: 0, wins: 0, losses: 0, bossKills: 0, crowns: 0, incomeAt: Date.now(), created: Date.now(), shields: {}, log: [], ...o });

/* ---------------------------------------------------------------- lookups */
export const empire = (id) => (own(data().empires, id) ? data().empires[id] : null);
export const ownOf = (p) => empire(p.own);
export const empireOf = (p) => empire(p.empire) || ownOf(p);
const world = () => data().world;
export const tilesOf = (id) => [...(byOwner.get(id) || [])];
/** Empire IDs whose land counts as yours or your allies' for bordering war checks. */
export function friendlyEmpireIds(p) {
  const out = new Set(), me = empireOf(p), d = data();
  if (me) {
    out.add(me.id);
    for (const aid of me.allies || []) if (empire(aid)) out.add(aid);
  }
  const al = p?.alliance && d.alliances?.[p.alliance];
  if (al) for (const m of al.members || []) { const mp = d.players[m.pid], fe = mp && empireOf(mp); if (fe) out.add(fe.id); }
  return out;
}
/** True if any tile of targetId shares a hex edge with any tile owned by sourceIds. */
export function bordersEmpire(sourceIds, targetId) {
  const tiles = byOwner.get(targetId); if (!tiles || !tiles.size) return false;
  const w = world().tiles;
  for (const k of tiles) for (const n of W.neighbors(k)) if (sourceIds.has(w[n])) return true;
  return false;
}
/** True if player p (or their alliance members / sworn allies) holds land bordering targetId. */
export const borders = (p, targetId) => bordersEmpire(friendlyEmpireIds(p), targetId);
/** True if empireId owns tileKey or any hex sharing an edge with tileKey. */
export function bordersTile(empireId, tileKey) {
  if (!empireId || !tileKey) return false;
  const w = world().tiles;
  if (w[tileKey] === empireId) return true;
  for (const n of W.neighbors(tileKey)) if (w[n] === empireId) return true;
  return false;
}
export const lairs = () => world().lairs || {};
let battlesProvider = () => [];
export const setBattlesProvider = (fn) => { battlesProvider = fn || (() => []); };
/** All non-friendly empire IDs that share a hex edge with p or p's allies' land. */
export function borderingEmpires(p) {
  const src = friendlyEmpireIds(p), out = new Set(), w = world().tiles;
  for (const sid of src) {
    const tiles = byOwner.get(sid); if (!tiles) continue;
    for (const k of tiles) for (const n of W.neighbors(k)) {
      const o = w[n]; if (o && o !== 'reserved' && !src.has(o)) out.add(o);
    }
  }
  return [...out];
}
export const yieldsOf = (k) => T.yields(k), landInfo = (k) => T.info(k);
export const landOf = (e) => tilesOf(e.id).filter((k) => k !== e.home); // the home tile can never be lost
export const fortLevel = (e) => D.fortLevel(e.base);
/** The Fort Level a player lives under: the fort of the Flag they fight for. */
export const fortFor = (p) => { const e = empireOf(p); return e ? fortLevel(e) : 1; };
const points = (e) => D.flagPoints({ tiles: tilesOf(e.id).length, fort: fortLevel(e), wins: e.wins, bossKills: e.bossKills, xp: e.xp });
export const levelOf = (e) => D.levelOf(points(e));
const ownerP = (e) => (e.owner ? data().players[e.owner] : null);
export const wallsOf = (e) => ownerP(e)?.fac.walls || (e.ai ? Math.min(D.facilityCap(fortLevel(e)), Math.ceil(levelOf(e) / 3)) : 1);
export const maxHp = (e) => D.fortMax(fortLevel(e), wallsOf(e));
export const baseHp = (e) => D.baseHp(e.base, maxHp(e));
/** The little bundle the client needs to draw a flag anywhere. */
export const flagRef = (e) => e && ({ id: e.id, name: e.name, v: e.img, ...e.flag });
export const rankOf = (e, pid) => e.members.find((m) => m.pid === pid)?.rank;
export const can = (p, e, perm) => { const r = rankOf(e, p.pid); return r === 'Owner' || !!(r && e.perms[r]?.[perm]); };
const need = (p, e, perm) => { if (!can(p, e, perm)) fail(`Your rank does not allow that (${D.FLAG_PERMS[perm]})`); };
/** Take resources from a player. Dev accounts in infinite mode never run down. */
export function spend(p, k, n) { if (p.devInfinite) return; if (D.MATS.includes(k)) p.mats[k] -= n; else p[k === 'gems' ? 'earnedGems' : k] -= n; }
/** A Flag that dev tools have touched, or that a dev account fights under, is never ranked. */
export const isDev = (e) => !!e.devMode || e.members.some((m) => data().players[m.pid]?.devMode);
/** The Flag Level that counts for deck slots: the highest reached by the player's own Flag, or by the one they fight under while they serve it. */
export function slotLevel(p) {
  let best = 1;
  for (const e of new Set([ownOf(p), empireOf(p)])) { const m = e?.members.find((x) => x.pid === p.pid); if (m) { m.peak = Math.max(m.peak || 1, levelOf(e)); best = Math.max(best, m.peak); } }
  return best;
}
export const slotsOf = (p) => D.deckSlots(slotLevel(p), p.boughtSlots || 0);
export const fitDeck = (p) => { const n = slotsOf(p); if (p.deck.length > n) p.deck = p.deck.slice(0, n); return p.deck; };
export const busy = (p, e) => !!(H.inBattle?.(p.pid) || H.baseBusy?.(e.id));
export const ready = (p) => { if (!p.setup) fail('Raise your flag first'); };

export function pub(e) {
  const tiles = byOwner.get(e.id)?.size || 0;
  return { ...flagRef(e), level: levelOf(e), pts: points(e), tier: e.base.tier, fort: fortLevel(e), home: e.home, ai: !!e.ai, tiles, open: e.open, owner: ownerP(e)?.name || null, ownerPid: e.owner, online: e.members.some((m) => H.online.has(m.pid)), destroyed: e.base.destroyed, castle: ownerP(e)?.castle || null, scars: (!e.ai && !e.base.destroyed && D.scars(e.base, maxHp(e))) || undefined, members: e.members.length, wins: e.wins, crowns: e.crowns, dormant: !!e.owner && ownerP(e)?.empire !== e.id, dev: isDev(e) };
}
/** Everything a member may see about the Flag they fight for. */
export function view(p) {
  const e = empireOf(p);
  if (!e) return null;
  const P = data().players, max = maxHp(e), lvl = levelOf(e), land = TR.totals(e);
  return {
    ...pub(e), mine: e.id === p.own, rank: rankOf(e, p.pid), perms: e.perms, can: Object.fromEntries(Object.keys(D.FLAG_PERMS).map((k) => [k, can(p, e, k)])), next: D.levelAt(lvl + 1), from: D.levelAt(lvl),
    base: { ...e.base, fort: fortLevel(e), max, hp: baseHp(e), costs: Object.fromEntries([...D.PART_KEYS, 'all'].map((k) => [k, D.repairCost(e.base, max, k, lvl)])) },
    treasury: e.treasury, income: land.income, stored: land.stored, terr: { soldiers: land.soldiers, builds: land.builds, full: land.full, speed: R.buildSpeed(TR.headcount(TR.rec(e.home))) }, land: landOf(e), log: e.log.slice(-12), desc: W.tileName(e.home),
    roster: e.members.filter((m) => P[m.pid]).map((m) => ({ ...card(P[m.pid]), rank: m.rank, online: H.online.has(m.pid), gave: m.gave || 0 })),
    invites: e.invites.filter((i) => P[i]).map((i) => ({ pid: i, name: P[i].name })),
    bordering: borderingEmpires(p),
  };
}
/** Open Flags this player may join right now, invitations first. */
const openFlags = (p) => Object.values(data().empires).filter((e) => e.open && !e.ai && e.id !== p.empire && e.members.length < D.FLAG_MAX_MEMBERS).map((e) => ({ ...pub(e), invited: e.invites.includes(p.pid) })).sort((a, b) => b.invited - a.invited || b.level - a.level).slice(0, 40);
export const invitesFor = (p) => Object.values(data().empires).filter((e) => e.open && e.invites.includes(p.pid)).map((e) => ({ ...flagRef(e), level: levelOf(e) }));

export const note = (e, text) => { e.log.push({ at: Date.now(), text }); if (e.log.length > 40) e.log.shift(); };
/** Refresh every online member of an empire, plus the map for everyone. */
export function touch(e, map = false) { for (const m of e.members) { const q = data().players[m.pid]; if (q) H.changed(q); } if (map) mapDirty(); saveSoon(); }

/* -------------------------------------------------------------------- map */
// Two small indexes over the claimed tiles, so nothing ever walks the whole map.
let byOwner = new Map(), byChunk = new Map(), dirty = new Set();
const put = (m, k, v) => (m.get(k) || m.set(k, new Set()).get(k)).add(v);
function reindex() { byOwner = new Map(); byChunk = new Map(); for (const [k, id] of Object.entries(world().tiles)) { put(byOwner, id, k); put(byChunk, W.chunkOf(k), k); } }
function setTile(k, id) { const t = world().tiles; if (t[k] !== id) TR.changeHands(k, t[k], id); byOwner.get(t[k])?.delete(k); t[k] = id; put(byOwner, id, k); put(byChunk, W.chunkOf(k), k); dirty.add(W.chunkOf(k)); }
/** Tell every open map what changed, naming only the chunks that need another look. */
export function mapDirty() { H.all({ t: 'map_dirty', chunks: [...dirty] }); dirty.clear(); }

const isFree = (k) => T.claimable(k) && T.open(k, world().season.n) && !own(world().tiles, k) && !own(world().lairs, k) && !T.lair(k);
/** Room for a castle: open ground with a few more free tiles around it. */
const roomy = (k) => T.solid(k) && T.biome(k) !== 'mountain' && isFree(k) && W.around(...W.tileOf(k), 2).filter(([x, y]) => T.solid(x, y) && isFree(W.tileKey(x, y))).length >= 12;
const landmarks = () => [...Object.values(data().empires).map((e) => e.home), ...(byOwner.get('reserved') || []), ...Object.keys(world().lairs)].filter(Boolean).map(W.tileOf);
function nearestFree(at) {
  const [x, y] = W.tileOf(at);
  for (const R of [3, 8, 20, 50, 110, 200]) { let best = null, d = Infinity; for (const [a, b] of W.around(x, y, R)) { const k = W.tileKey(a, b), n = W.tileDist([a, b], [x, y]); if (n < d && isFree(k)) { best = k; d = n; } } if (best) return best; }
  return null;
}
const TAU = Math.PI * 2, turn = () => W.hash(T.seed & 0xffff, 7, 1) * TAU; // every seed turns the starting layout its own way
/** The tile at a distance and a direction from the centre of the world. */
const polar = (d, angle) => { const y = Math.round((Math.sin(angle) * d) / W.ROW); return [Math.round(Math.cos(angle) * d - 0.5 * (y & 1)), y]; };
/** The nearest good spot to a tile, the same one every time. `want` is a preferred biome, `gap` the distance to other landmarks, `fits` an extra rule. */
function settle(x0, y0, { gap = 9, want = null, salt = 0, fits = null } = {}) {
  const marks = landmarks();
  for (const [R, g] of [[14, gap], [32, gap], [32, gap >> 1], [70, gap], [70, 3], [150, 3]]) {
    let best = null, low = Infinity;
    for (const [x, y] of W.around(x0, y0, R)) { const k = W.tileKey(x, y), n = W.tileDist([x, y], [x0, y0]) + W.hash(x, y, salt + 60) * 5; if (n < low && (!fits || fits(x, y)) && (want ? T.biome(x, y) === want && T.solid(x, y) && isFree(k) : roomy(k)) && marks.every((m) => W.tileDist(m, [x, y]) >= g)) { low = n; best = k; } }
    if (best) return best;
  }
  return want ? settle(x0, y0, { gap, salt, fits }) : null;
}
const den = (boss, x, y, want, fits) => { const k = settle(x, y, { gap: 9, want, fits, salt: 30 }); if (k) { world().lairs[k] = boss; dirty.add(W.chunkOf(k)); } };
/** Each season's tyrant settles in the frontier ring that opened with it. */
function seasonDen(n) { den(D.seasonBossId(n), ...polar(n === 1 ? W.HEART * 0.7 : W.openRadius(n) - W.RING / 2, W.hash(n, 5, T.seed & 0xffff) * TAU), null, (x, y) => W.ringAt(x, y) === n); }

/** Give an empire up to n neutral tiles next to land it already holds. */
export function claimNear(e, n) {
  const got = [], far = (k) => W.tileDist(k, e.home) + W.hash(...W.tileOf(k), 41) * 1.4 + (T.solid(k) ? 0 : 1.5); // dry land first, then the shallows, with a ragged natural edge
  while (got.length < n) {
    const edge = [...new Set(tilesOf(e.id).flatMap(W.neighbors))].filter(isFree).sort((a, b) => far(a) - far(b)), k = edge[0] || nearestFree(e.home);
    if (!k) break;
    setTile(k, e.id); got.push(k);
  }
  return got;
}
/** Move n tiles from one empire to another: the ones that were fought over, then the nearest to the winner. Home tiles never move. */
export function takeLand(from, to, n, fought = []) {
  const near = TR.atStake(from, to.home, Infinity), got = [...new Set([...fought.filter((k) => near.includes(k)), ...near])].slice(0, n);
  for (const k of got) setTile(k, to.id);
  return got;
}
export const nearestWarlord = (e) => Object.values(data().empires).filter((x) => x.ai).sort((a, b) => W.tileDist(a.home, e.home) - W.tileDist(b.home, e.home))[0];
/** A random home on solid open ground. The circle it is drawn from grows with every settled capital, so the first players live around the centre and later ones farther and farther out. */
function pickHome() {
  const marks = landmarks(), edge = W.openRadius(world().season.n) - 4, roll = () => crypto.randomInt(2 ** 32) / 2 ** 32;
  for (const gap of [9, 6, 4, 2]) for (let r = Math.min(edge, spread(marks.length)); ; r = Math.min(edge, r * 1.25)) {
    for (let i = 0; i < 240; i++) { const at = polar(Math.sqrt(roll()) * r, roll() * TAU), k = W.tileKey(...at); if (roomy(k) && marks.every((m) => W.tileDist(m, at) >= gap)) return k; }
    if (r >= edge) break;
  }
  return fail('Every open ring is full right now. The next one opens with the new season.');
}
/** How far from the centre new homes are drawn when this many landmarks already stand. */
const spread = (n) => 30 + 11 * Math.sqrt(n);
/** Empires, lairs, and the season. `lite` leaves out the land, which the map streams chunk by chunk. */
export function mapView(lite = false) {
  const w = world();
  return { worldSeed: T.seed, gen: W.GEN, radius: W.openRadius(w.season.n), ...(lite ? {} : { tiles: w.tiles }), lairs: w.lairs, empires: Object.fromEntries(Object.values(data().empires).map((e) => [e.id, pub(e)])), season: seasonView(), crowns: w.crowns.slice(-5), battles: battlesProvider() };
}
/** Everything claimed inside the requested chunks. Both numbers may be negative, and there is no edge. */
export function chunkView(list) {
  const want = [...new Set(String(list || '').split(',').slice(0, 600).map((s) => { const c = W.parseChunk(s.trim()); return c ? W.chunkKey(...c) : fail('Ask for chunks as cx:cy'); }))], w = world(), chunks = {}, seen = new Set();
  for (const c of want) {
    const o = (chunks[c] = { tiles: {}, lairs: {} });
    for (const k of byChunk.get(c) || []) if (w.tiles[k] !== 'reserved') { o.tiles[k] = w.tiles[k]; seen.add(w.tiles[k]); }
  }
  for (const [k, b] of Object.entries(w.lairs)) { const c = chunks[W.chunkOf(k)]; if (c) c.lairs[k] = b; }
  return { worldSeed: T.seed, gen: W.GEN, season: w.season.n, chunks, empires: Object.fromEntries([...seen].map(empire).filter(Boolean).map((e) => [e.id, pub(e)])) };
}
/** Find Flags by name, or by their ruler's name. Names that start with the search come first. */
export function searchFlags(q) {
  const s = cleanText(String(q ?? ''), 30).toLowerCase(); if (!s) return [];
  const rank = (e) => { const n = e.name.toLowerCase(), o = ownerP(e)?.name.toLowerCase() || ''; return n === s ? 0 : n.startsWith(s) ? 1 : n.split(/\s+/).some((x) => x.startsWith(s)) ? 2 : n.includes(s) ? 3 : o.startsWith(s) ? 4 : 9; };
  return Object.values(data().empires).map((e) => [rank(e), e]).filter(([r]) => r < 9).sort((a, b) => a[0] - b[0] || a[1].name.localeCompare(b[1].name)).slice(0, 8)
    .map(([, e]) => { const [x, y] = W.tileOf(e.home); return { ...flagRef(e), home: e.home, x, y, level: levelOf(e), tier: e.base.tier, ai: !!e.ai, owner: ownerP(e)?.name || null, biome: T.biome(e.home), place: W.tileName(e.home) }; });
}

/* ---------------------------------------------------------------- seasons */
export const seasonView = () => { const s = world().season; return { n: s.n, name: D.seasonName(s.n), startsAt: s.startsAt, endsAt: s.endsAt, pool: Math.min(2500, D.SEASON_POOL + s.battles * 5), boss: D.seasonBossId(s.n), last: world().crowns.at(-1) || null }; };
/** The ranking behind Top Flags and the Seasonal Crown. `dev` also lists dev accounts, for choosing war targets. */
export function topFlags(n = 50, dev = false) { return Object.values(data().empires).filter((e) => dev || !isDev(e)).map(pub).filter((e) => !e.dormant).sort((a, b) => b.level - a.level || b.pts - a.pts).slice(0, n).map((e, i) => ({ ...e, pos: i + 1 })); }
export function advanceSeason() {
  const w = world(), s = seasonView(), win = topFlags(1e9).find((e) => !e.ai); // warlords are ranked, but only player Flags can be crowned
  if (win) {
    const e = empire(win.id), members = e.members.map((m) => data().players[m.pid]).filter(Boolean), share = Math.floor(s.pool / members.length);
    e.crowns++; note(e, `Won the Seasonal Crown of ${s.name} and ${s.pool} gems`);
    for (const q of members) { q.earnedGems += share; H.send(q.pid, { t: 'season_won', season: s.name, gems: share, pool: s.pool }); }
    w.crowns.push({ n: s.n, season: s.name, flag: flagRef(e), level: win.level, pool: s.pool, at: Date.now() });
  }
  const n = s.n + 1;
  w.season = { n, startsAt: Date.now(), endsAt: Date.now() + seasonMs(), battles: 0 };
  seasonDen(n);
  H.all({ t: 'season', season: seasonView() }); mapDirty();
  for (const pid of H.online) { const q = data().players[pid]; if (q) H.changed(q); }
  saveSoon();
  return seasonView();
}
function tick() {
  const w = world(), now = Date.now();
  if (now >= w.season.endsAt) advanceSeason();
  // Warlords creep outward a little each day so the frontier never goes quiet.
  if (now - (w.creepAt || 0) > D.DAY_MS / 2) { w.creepAt = now; for (const e of Object.values(data().empires)) if (e.ai && tilesOf(e.id).length < levelOf(e) * 5 && w.season.battles) claimNear(e, 1); if (dirty.size) mapDirty(); saveSoon(); }
}

/* ----------------------------------------------------------------- income */
const PAYS = [...D.MATS, 'gold', 'shards'];
function plainIncome(e) {
  const o = Object.fromEntries(PAYS.map((m) => [m, 0])), mul = D.fortOf(e.base).income * (e.base.destroyed ? 0.5 : 1);
  for (const k of tilesOf(e.id)) for (const [m, n] of Object.entries(T.yields(k))) o[m] += n * mul;
  for (const m in o) o[m] = Math.round(o[m] * 10) / 10;
  return o;
}
/** How land paid before territories had storage: by the hour, straight to a lone ruler or into the shared treasury. */
function oldIncome(e) {
  if (e.ai) return;
  const now = Date.now(), h = Math.min(D.INCOME_CAP_H, (now - e.incomeAt) / 3600000);
  if (h < 1 / 60) return;
  const inc = plainIncome(e), p = ownerP(e), team = e.members.length > 1;
  if (!p && !team) return;
  e.carry ||= {};
  for (const m of PAYS) { const n = inc[m] * h + (e.carry[m] || 0), to = team ? e.treasury : m === 'gold' || m === 'shards' ? p : p.mats; to[m] = (to[m] || 0) + Math.floor(n); e.carry[m] = n - Math.floor(n); }
  e.incomeAt = now; saveSoon();
}

/* --------------------------------------------------------------- payments */
/** Pay from the player's own pockets first, then from the treasury if their rank allows it. All or nothing. */
export function payAll(p, e, cost) {
  if (p.devMode && e) e.devMode = true;
  if (p.devInfinite) return;
  const t = e && e.members.length > 1 && can(p, e, 'canSpendTreasury') ? e.treasury : null, plan = [];
  for (const [k, n] of Object.entries(cost)) {
    const mine = k === 'gold' ? p.gold : p.mats[k] || 0, a = Math.min(mine, n), b = n - a;
    if (b > (t?.[k] || 0)) fail(`You need ${Math.ceil(b - (t?.[k] || 0))} more ${k === 'gold' ? 'Gold' : D.MAT_NAMES[k]}`);
    plan.push([k, a, b]);
  }
  for (const [k, a, b] of plan) { spend(p, k, a); if (b) t[k] -= b; }
}
/** Spend gems on non-wager things. Bought gems go first so earned gems stay free for wagers. Returns true if any bought gems were used. */
export function payGems(p, n) {
  if (p.devInfinite) return false;
  if (p.earnedGems + p.boughtGems < n) fail(`You need ${n - p.earnedGems - p.boughtGems} more Gems`);
  const b = Math.min(p.boughtGems, n);
  p.boughtGems -= b; p.earnedGems -= n - b;
  return b > 0;
}

/* ------------------------------------------------------------------ flags */
function cleanFlag(f) {
  const c = (x, d) => (D.FLAG_COLORS.includes(x) ? x : d);
  return { c1: c(f?.c1, D.FLAG_COLORS[0]), c2: c(f?.c2, D.FLAG_COLORS[2]), p: D.FLAG_PATTERNS.includes(f?.p) ? f.p : 'halves', e: D.FLAG_EMBLEMS.includes(f?.e) ? f.e : 'tower' };
}
function cleanName(name, self) {
  const n = cleanText(name, 24);
  if (n.length < 3) fail('Flag names need at least 3 characters');
  if (nameBlocked(n)) fail('That name contains a blocked word. Please choose another.');
  const same = (x) => x.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''), want = same(n);
  if (!want) fail('Use some letters or numbers in the name');
  if (Object.values(data().empires).some((e) => e.id !== self && same(e.name) === want)) fail('That Flag name is already taken');
  return n;
}
/** Read the pixel size out of a PNG, JPEG, or WebP header. Returns null for anything else. */
export function imageInfo(b) {
  if (b.length > 33 && b.readUInt32BE(0) === 0x89504e47 && b.readUInt32BE(4) === 0x0d0a1a0a && b.toString('latin1', 12, 16) === 'IHDR') return { ext: 'png', w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  if (b.length > 30 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') {
    const k = b.toString('latin1', 12, 16);
    if (k === 'VP8X') return { ext: 'webp', w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3) };
    if (k === 'VP8L') { const v = b.readUInt32LE(21); return { ext: 'webp', w: 1 + (v & 0x3fff), h: 1 + ((v >>> 14) & 0x3fff) }; }
    if (k === 'VP8 ') return { ext: 'webp', w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
  }
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    for (let i = 2; i + 9 < b.length;) { if (b[i] !== 0xff) return null; const m = b[i + 1]; if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { ext: 'jpg', w: b.readUInt16BE(i + 7), h: b.readUInt16BE(i + 5) }; i += 2 + b.readUInt16BE(i + 2); }
  }
  return null;
}
const MIME = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };
/** Save an uploaded flag. The browser crops to 3:2 first; the server checks that it really did. */
export function saveFlagImage(p, buf) {
  const e = ownOf(p);
  if (!p.setup || !e) return [409, { error: 'Name your Flag first' }];
  if (buf.length > D.FLAG_IMG_MAX) return [413, { error: 'Flag images can be up to 1 MB' }];
  const info = imageInfo(buf);
  if (!info) return [415, { error: 'Use a PNG, JPG, or WebP image' }];
  if (!(info.w >= 30 && info.h >= 20 && info.w <= 2400 && info.h <= 1600)) return [422, { error: 'Flag images must be between 30x20 and 2400x1600' }];
  if (Math.abs(info.w / info.h - 1.5) > 0.04) return [422, { error: 'Flag images must be cropped to 3:2' }];
  removeFlagFiles(e.id);
  fs.writeFileSync(path.join(FLAG_DIR, `${e.id}.${info.ext}`), buf);
  e.img = Date.now(); touch(e, true);
  return [200, { ok: true, url: `/api/flags/${e.id}`, v: e.img }];
}
const removeFlagFiles = (id) => { for (const x in MIME) fs.rmSync(path.join(FLAG_DIR, `${id}.${x}`), { force: true }); };
export function flagFile(id) { const e = empire(id); if (!e?.img) return null; for (const x in MIME) { const f = path.join(FLAG_DIR, `${e.id}.${x}`); if (fs.existsSync(f)) return { file: f, type: MIME[x] }; } return null; }
/** Server owner tool: take down an uploaded image and fall back to the designed flag. */
export function clearFlagImage(id) { const e = empire(id); if (!e) return false; removeFlagFiles(e.id); e.img = 0; touch(e, true); return true; }

function setupWorld(p) { if (!p.homeTile) { p.homeTile = pickHome(); setTile(p.homeTile, 'reserved'); } const [x, y] = W.tileOf(p.homeTile); return { home: p.homeTile, name: W.tileName(p.homeTile), terrain: T.biome(p.homeTile), x, y }; }
function found(p, name, flag) {
  const e = blank({ id: newId('e_'), name, flag: cleanFlag(flag), home: p.homeTile, owner: p.pid, members: [{ pid: p.pid, rank: 'Owner' }] });
  data().empires[e.id] = e; setTile(e.home, e.id);
  p.own = p.empire = e.id; p.setup = true;
  return e;
}
/** Rebuild a player's empire from their signed save after the host lost its disk. */
export function restore(p, snap) {
  p.own = p.empire = null; p.homeTile = null; const was = p.setup; p.setup = false;
  if (!snap || !was) return;
  const same = snap.seed === T.seed && snap.gen === W.GEN, tiles = (snap.tiles || []).slice(0, 2000); // land only means the same place on the same world
  p.homeTile = same && W.isTile(snap.home) && isFree(snap.home) ? snap.home : pickHome();
  let name = snap.name;
  try { name = cleanName(name); } catch { name = `${snap.name.slice(0, 18)} ${crypto.randomInt(100, 999)}`; }
  const e = found(p, name, snap.flag);
  Object.assign(e, { base: D.cleanBase(snap.base), xp: snap.xp, wins: snap.wins, bossKills: snap.bossKills, crowns: snap.crowns || 0, treasury: { ...e.treasury, ...snap.treasury }, devMode: !!snap.devMode }); e.members[0].peak = snap.peak || 1;
  if (same) { for (const k of tiles) if (W.isTile(k) && isFree(k)) setTile(k, e.id); TR.restore(e, p, snap.terr); }
  else if (tiles.length) { const got = claimNear(e, tiles.length - 1), rest = tiles.filter((k) => k !== snap.home), t = snap.terr || {}; TR.restore(e, p, snap.terr && Object.fromEntries([[e.home, t[snap.home]], ...got.map((k, i) => [k, t[rest[i]]])].filter(([, x]) => x))); } // new ground, same levels, garrisons, and goods
}
export const snapshot = (p) => { const e = ownOf(p); return e ? { name: e.name, flag: e.flag, home: e.home, base: e.base, xp: e.xp, wins: e.wins, bossKills: e.bossKills, crowns: e.crowns, treasury: e.treasury, tiles: tilesOf(e.id), terr: TR.snapshot(e, p.pid), seed: T.seed, gen: W.GEN, devMode: !!e.devMode, peak: e.members.find((m) => m.pid === p.pid)?.peak } : null; };

/* ------------------------------------------------------------------ forts */
// Test aid: BUILD_SPEED shortens every build. 1 is real time.
const BUILD_SPEED = Number(process.env.BUILD_SPEED) || 1;
/** The empire whose fort and land this player may build on right now. */
export function builder(p) {
  const e = empireOf(p) || fail('Raise your flag first');
  if (e.id !== p.own) need(p, e, 'canSpendTreasury');
  if (H.inBattle?.(p.pid) || H.baseBusy?.(e.id)) fail('You cannot build while this base is in battle');
  return e;
}
/** Pay for building work. With `pay: 'gems'` gems stand in for whatever supplies are missing. Returns the gems spent. */
export function buy(p, e, price, pay) {
  const cost = { ...price }, short = missing(p, e, cost); let gems = 0;
  if (pay === 'gems' && Object.keys(short).length) { gems = D.supplyGems(short); payGems(p, gems); for (const k in short) cost[k] -= short[k]; }
  payAll(p, e, cost); return gems;
}
/** What the player, and the treasury they may use, cannot cover. */
function missing(p, e, cost) {
  if (p.devInfinite) return {}; const t = e.members.length > 1 && can(p, e, 'canSpendTreasury') ? e.treasury : {}, o = {};
  for (const [k, n] of Object.entries(cost)) { const have = (k === 'gold' ? p.gold : p.mats[k] || 0) + (t[k] || 0); if (have < n) o[k] = n - have; }
  return o;
}
/** Remember the best fort a player has lived to see, and hand over the soldier each new stage brings. */
function fortReached(q, level) {
  const was = q.bestFort || 1, out = []; if (level <= was) return out;
  for (let s = D.stageOf(was) + 1; s <= D.stageOf(level); s++) { const unit = D.STAGE_SOLDIERS[s]; if (unit) out.push({ unit, isNew: !q.units[unit], reward: grant(q, { unit }) }); }
  q.bestFort = level; q.bestTier = Math.max(q.bestTier || 1, D.stageOf(level)); return out;
}
function finishBuild(e) {
  TR.settleAll(e); // a better fort pays more from now on, not for the hours before
  const old = e.base, f = D.fort(old.build.to), raised = f.stage > old.tier;
  e.base = { tier: f.stage, lvl: f.lvl, dmg: raised ? {} : old.dmg, destroyed: false }; // a new stage is built fresh; a level keeps its scars
  note(e, raised ? `The ${f.name} now stands` : `${f.name} reached level ${f.lvl}`);
  for (const m of e.members) { const q = data().players[m.pid]; if (q) { const gifts = fortReached(q, f.level); H.send(q.pid, { t: 'fort_done', level: f.level, raised, gifts }); } }
  touch(e, true);
}
/** Builds finish by the clock, whether or not anybody is online. Ruins and battles make the builders wait. */
function buildTick() { const now = Date.now(); for (const e of Object.values(data().empires)) { const b = e.base.build; if (b && now >= b.until && !e.base.destroyed && !H.baseBusy?.(e.id)) finishBuild(e); } TR.tick(now); }

/* ---------------------------------------------------------------- actions */
function joinFlag(p, e) {
  if (!e || e.ai) fail('That Flag no longer exists');
  if (e.id === p.empire) fail('You already fight under that Flag');
  if (!e.open) fail('That Flag is not open to other players');
  if (e.members.length >= D.FLAG_MAX_MEMBERS) fail('That Flag is full');
  const home = ownOf(p);
  if (p.empire !== p.own) fail('Leave your current Flag first');
  if (home.members.length > 1) fail('Your own Flag still has members. Ask them to leave first.');
  TR.settleAll(home); TR.withdraw(home, p.pid); TR.settleAll(e); // the old land sleeps, and its garrison marches along
  home.open = false;
  e.members.push({ pid: p.pid, rank: 'Recruit' }); e.invites = e.invites.filter((x) => x !== p.pid); p.empire = e.id;
  note(e, `${p.name} joined the Flag`); touch(e, true);
}
function leaveFlag(p, why) {
  const e = empireOf(p);
  if (e.id === p.own) fail('This is your own Flag');
  TR.settleAll(e); TR.withdraw(e, p.pid); TR.settleAll(ownOf(p));
  e.members = e.members.filter((m) => m.pid !== p.pid); p.empire = p.own; fitDeck(p);
  note(e, `${p.name} ${why}`); touch(e, true); H.changed(p);
}
const findPlayer = (q) => {
  const P = data().players; if (own(P, q)) return P[q];
  const s = cleanText(q, 30).toLowerCase(), all = Object.values(P).filter((x) => x.setup && (x.name.toLowerCase() === s || ownOf(x)?.name.toLowerCase() === s));
  if (!all.length) fail('No player or Flag with that name');
  const exact = all.filter((x) => ownOf(x)?.name.toLowerCase() === s);
  if (all.length > 1 && exact.length !== 1) fail('Several players share that name. Invite them by their Flag name instead.');
  return exact[0] || all[0];
};
const value = (k, n) => n * { gold: 0.1, gems: 3, wood: 0.25, stone: 0.25, iron: 0.4, food: 0.25, shards: 0.5 }[k];
const int = (n) => { const x = Number(n); return Number.isSafeInteger(x) && x > 0 ? x : fail('Enter a whole number above zero'); };

export const actions = {
  setup_globe(p) { if (p.setup) fail('Your home is permanent and cannot be moved'); return setupWorld(p); },
  setup_flag(p, { name, flag, player }) {
    if (p.setup) fail('Your Flag is already raised');
    const n = cleanName(name); let who = null;
    if (player) { who = cleanText(player, 18); if (who.length < 2) fail('Choose a player name with at least 2 characters'); if (nameBlocked(who)) fail('That player name contains a blocked word'); }
    setupWorld(p); if (who) p.name = who;
    const e = found(p, n, flag); claimNear(e, 2); note(e, `${e.name} was founded at ${W.tileName(e.home)}`); touch(e, true);
    return { id: e.id, home: e.home };
  },
  flag_design(p, { flag, useImage }) {
    const e = ownOf(p) || fail('Raise your flag first'); e.flag = cleanFlag(flag);
    if (!useImage && e.img) { removeFlagFiles(e.id); e.img = 0; }
    touch(e, true);
  },
  flag_report(p, { id, reason }) {
    const e = empire(id); if (!e || e.ai) fail('That Flag cannot be reported');
    if (e.id === p.own) fail('This is your own Flag');
    report({ kind: 'flag', by: p.pid, byName: p.name, flag: e.id, flagName: e.name, owner: e.owner, image: !!e.img, reason: cleanText(reason, 200) || 'Inappropriate flag' });
  },
  map: (p, { lite }) => mapView(!!lite),
  map_chunks: (p, { chunks }) => chunkView(chunks),
  flag_search: (p, { q }) => ({ list: searchFlags(q) }),
  top_flags: (p) => { const all = topFlags(1e9); return { rows: all.slice(0, 50), me: all.find((e) => e.id === p.empire) || null, season: seasonView() }; },

  /* base */
  /** Start the next Fort Level. `pay: 'gems'` covers whatever supplies are missing. `to` is the level the player was shown, so a double tap never buys two. */
  base_upgrade(p, { pay = 'mats', to } = {}) {
    const e = builder(p), next = D.fort(fortLevel(e) + 1);
    if (e.base.build) fail('Your builders are already at work');
    if (fortLevel(e) >= D.MAX_FORT_LEVEL) fail('Your fort is already at the highest level');
    if (to != null && to !== next.level) fail(`The next step is Fort Level ${next.level}`);
    if (e.base.destroyed) fail('Rebuild your base before upgrading it');
    if (levelOf(e) < next.needs) fail(`${next.name} needs Flag Level ${next.needs}`);
    const gems = buy(p, e, next.cost, pay), pace = R.buildSpeed(TR.headcount(TR.rec(e.home))); // soldiers stationed at home lend a hand
    const now = Date.now(); e.base.build = { to: next.level, at: now, until: now + Math.max(50, Math.round((next.time * BUILD_SPEED) / pace)) };
    note(e, `${p.name} set the builders to work on ${next.name}, level ${next.lvl}`); touch(e);
    return { to: next.level, until: e.base.build.until, gems };
  },
  /** Finish the running build with gems. The price follows the time that is really left. */
  base_speedup(p) {
    const e = builder(p), b = e.base.build || fail('Nothing is being built');
    if (e.base.destroyed) fail('Rebuild your base first. The builders are waiting.');
    const gems = D.speedGems(b.until - Date.now()); payGems(p, gems); if (p.devMode) e.devMode = true;
    b.until = Date.now(); finishBuild(e);
    return { level: fortLevel(e), gems };
  },
  base_repair(p, { part = 'all', pay = 'mats' }) {
    const e = empireOf(p) || fail('Raise your flag first');
    if (H.inBattle?.(p.pid) || H.baseBusy?.(e.id)) fail('You cannot repair while this base is in battle');
    if (part !== 'all' && !own(D.PARTS, part)) fail('Unknown part of the base');
    const ruined = e.base.destroyed, c = D.repairCost(e.base, maxHp(e), part, levelOf(e));
    if (!c.hp) fail('Nothing to repair');
    if (pay === 'gems') payGems(p, c.gems); else payAll(p, e, c.mats);
    if (ruined) TR.settleAll(e);
    if (part === 'all' || ruined) e.base.dmg = {}; else e.base.dmg[part] = 0;
    e.base.destroyed = false; track(p, 'repairs');
    note(e, `${p.name} ${ruined ? 'rebuilt the base from ruins' : `repaired the ${part === 'all' ? 'base' : D.PARTS[part].name.toLowerCase()}`}`); touch(e, true);
    return { hp: c.hp, rebuilt: ruined, paid: pay === 'gems' ? { gems: c.gems } : c.mats };
  },

  /* team play */
  flag_list: (p) => ({ list: openFlags(p) }),
  flag_open(p, { open }) { const e = ownOf(p) || fail('Raise your flag first'); if (p.empire !== p.own) fail('Return to your own Flag first'); e.open = !!open; if (!open) e.invites = []; note(e, `${p.name} ${open ? 'opened the Flag to other players' : 'closed the Flag to new members'}`); touch(e, true); },
  flag_invite(p, { who }) {
    const e = empireOf(p) || fail('Raise your flag first'); need(p, e, 'canInvite');
    if (!e.open) fail('Turn on Open Flag first');
    const q = findPlayer(String(who || ''));
    if (e.members.some((m) => m.pid === q.pid)) fail(`${q.name} already fights under this Flag`);
    if (!e.invites.includes(q.pid)) e.invites = [...e.invites, q.pid].slice(-30);
    H.changed(q); H.send(q.pid, { t: 'flag_invite', from: p.name, flag: flagRef(e) }); touch(e);
    return { name: q.name };
  },
  flag_join(p, { id }) { ready(p); if (H.inBattle?.(p.pid)) fail('Finish your battle first'); joinFlag(p, empire(id)); },
  flag_leave(p) { if (H.inBattle?.(p.pid)) fail('Finish your battle first'); leaveFlag(p, 'left the Flag'); },
  flag_kick(p, { pid }) {
    const e = empireOf(p), m = e.members.find((x) => x.pid === pid); need(p, e, 'canManageRanks');
    if (!m || m.rank === 'Owner' || pid === p.pid) fail('Cannot remove that member');
    if (D.FLAG_RANKS.indexOf(m.rank) <= D.FLAG_RANKS.indexOf(rankOf(e, p.pid))) fail('You can only manage ranks below your own');
    leaveFlag(data().players[pid], 'was removed from the Flag');
  },
  flag_rank(p, { pid, rank }) {
    const e = empireOf(p), m = e.members.find((x) => x.pid === pid); need(p, e, 'canManageRanks');
    const mine = D.FLAG_RANKS.indexOf(rankOf(e, p.pid));
    if (!m || m.rank === 'Owner' || pid === p.pid || !D.FLAG_RANKS.slice(1).includes(rank)) fail('Cannot change that rank');
    if (D.FLAG_RANKS.indexOf(rank) <= mine || D.FLAG_RANKS.indexOf(m.rank) <= mine) fail('You can only manage ranks below your own');
    m.rank = rank; note(e, `${data().players[pid].name} is now ${rank}`); touch(e);
  },
  flag_perm(p, { rank, perm, on }) {
    const e = ownOf(p);
    if (!e || p.empire !== p.own) fail('Only the Owner can change permissions');
    if (!own(e.perms, rank) || !own(D.FLAG_PERMS, perm)) fail('Unknown permission');
    e.perms[rank][perm] = !!on; touch(e);
  },
  flag_give(p, { what, n }) {
    const e = empireOf(p) || fail('Raise your flag first'), k = String(what), x = int(n);
    if (!own(e.treasury, k)) fail('Unknown supply');
    const have = k === 'gems' ? p.earnedGems : k === 'gold' || k === 'shards' ? p[k] : p.mats[k];
    if (have < x) fail(k === 'gems' ? 'Only earned gems can go into the treasury, and you do not have that many' : 'You do not have that many');
    spend(p, k, x); if (p.devMode) e.devMode = true;
    e.treasury[k] += x; e.xp += value(k, x); const m = e.members.find((y) => y.pid === p.pid); m.gave = (m.gave || 0) + Math.round(value(k, x));
    touch(e);
  },
  flag_take(p, { what, n }) {
    const e = empireOf(p) || fail('Raise your flag first'), k = String(what), x = int(n); need(p, e, 'canSpendTreasury');
    if (!own(e.treasury, k)) fail('Unknown supply');
    if (e.treasury[k] < x) fail('The treasury does not hold that much');
    e.treasury[k] -= x; e.xp = Math.max(0, e.xp - value(k, x)); // moving goods in and out never farms levels
    if (k === 'gems') p.earnedGems += x; else if (k === 'gold' || k === 'shards') p[k] += x; else p.mats[k] += x;
    note(e, `${p.name} took ${x} ${k} from the treasury`); touch(e);
  },
};

/* --------------------------------------------------------- battle results */
/** Persist what a battle did to a base, section by section: `struck` is what each one lost. Returns a summary for the result screen. */
export function applyDamage(e, hpLost, fell, struck = {}) {
  if (!e || e.ai) return null;
  const max = maxHp(e);
  if (e.base.destroyed) return { destroyed: true, hp: 0, max, lost: 0 };
  const dmg = { ...e.base.dmg }; let left = hpLost;
  for (const k of D.PART_KEYS) { const n = Math.min(left, struck[k] || 0, Math.max(0, D.partMax(k, max) - (dmg[k] || 0))); if (n > 0) { dmg[k] = (dmg[k] || 0) + n; left -= n; } }
  e.base.dmg = D.strikeBase({ dmg }, left, max).dmg; // whatever no longer fits, because another battle broke that section meanwhile, lands on one still standing
  if (hpLost > 0 && e.home) dirty.add(W.chunkOf(e.home));
  if (fell || baseHp(e) <= 0) { TR.settleAll(e); e.base.destroyed = true; e.base.dmg = {}; note(e, 'The base was destroyed in battle'); }
  return { destroyed: e.base.destroyed, hp: baseHp(e), max, lost: hpLost };
}export function creditBattle(e, { win, boss }) {
  world().season.battles++;
  if (!e) return;
  const before = levelOf(e);
  if (win) { if (boss) e.bossKills++; else e.wins++; } else e.losses++;
  e.xp += win ? 10 : 4;
  const after = levelOf(e);
  if (after > before) note(e, `Flag Level ${after} reached`);
  return after > before ? after : 0;
}
export { grant };
