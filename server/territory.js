// Territories: levels, garrisons, gathering, storage, and what they add to a defence.
// A record exists for every tile a player's empire owns. AI warlords hold plain land without records.
import * as D from '../public/shared/data.js';
import * as R from '../public/shared/territory.js';
import * as W from '../public/shared/worldgen.js';
import { data, saveSoon, nameBlocked } from './db.js';
import { GameError, cleanText } from './game.js';
import * as WO from './world.js';

const fail = (m) => { throw new GameError(m); };
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, String(k));
const HOUR = 3600000, SPEED = Number(process.env.BUILD_SPEED) || 1; // BUILD_SPEED is the same test aid the fort uses
const GOODS = [...D.MATS, 'gold', 'shards'];
const terr = () => data().world.terr;
const whole = (n) => { const x = Number(n); return Number.isSafeInteger(x) && x > 0 ? x : fail('Enter a whole number above zero'); };
const sum = (o) => Object.values(o || {}).reduce((a, b) => a + b, 0);
let H = { send() {} };
export const init = (hooks) => { H = hooks; };

/* ---------------------------------------------------------------- records */
const blank = () => ({ lvl: 1, name: null, at: Date.now(), store: {}, build: null, g: {} });
const ruled = (e) => !!(e && !e.ai && e.owner);
/** The record of a tile, or null for land no player rules. */
export const rec = (k) => (own(terr(), k) ? terr()[k] : null);
const recOf = (e, k) => rec(k) || (terr()[k] = blank());
const isHome = (e, k) => e.home === k;
/** While its ruler serves under another Flag, an empire sleeps: nothing is gathered. */
const asleep = (e) => data().players[e.owner]?.empire !== e.id;
export const levelAt = (e, k) => (isHome(e, k) ? WO.fortLevel(e) : recOf(e, k).lvl);
/** Everyone stationed on a tile, counted per soldier type. */
export function troops(r) { const o = {}; for (const g of Object.values(r?.g || {})) for (const [u, n] of Object.entries(g)) o[u] = (o[u] || 0) + n; return o; }
export const headcount = (r) => Object.values(r?.g || {}).reduce((a, g) => a + sum(g), 0);

/** A tile changes hands. The garrison goes home, the goods are carried off, and the walls lose a level. */
export function changeHands(k, from, to) {
  const t = terr(); if (!t) return; const old = rec(k), e = from && WO.empire(from), heir = to && WO.empire(to);
  if (old && ruled(e)) { settle(e, k); payOut(e, old.store); }
  if (ruled(heir)) t[k] = { ...blank(), lvl: old ? Math.max(1, old.lvl - 1) : 1 }; else delete t[k];
}

/* ------------------------------------------------------------- production */
const outputAt = (e, k, r) => R.output(WO.yieldsOf(k), { level: levelAt(e, k), home: isHome(e, k), soldiers: headcount(r), fort: D.fortOf(e.base).income, ruined: e.base.destroyed });
const storedAt = (e, k, r, now) => (asleep(e) ? r.store : R.fill(r.store, outputAt(e, k, r), (now - r.at) / HOUR));
/** Bring one tile's storage up to date, before anything that changes how fast it fills. */
function settle(e, k, now = Date.now()) {
  const r = recOf(e, k);
  if (r.build && r.build.until <= now) finish(e, k, r); // work that ended in between counts from the moment it ended
  if (now > r.at) { r.store = storedAt(e, k, r, now); r.at = now; }
  return r;
}
/** Bring a whole empire up to date: before the fort's level or ruin changes, or its ruler comes or goes. */
export function settleAll(e) { if (ruled(e)) for (const k of WO.tilesOf(e.id)) settle(e, k); }
/** Whole goods go to a lone ruler, or to the shared treasury of a team. Fractions stay in storage. */
function payOut(e, store) {
  const p = data().players[e.owner], team = e.members.length > 1, got = {};
  for (const m of GOODS) { const n = Math.floor((store[m] || 0) + 1e-9); if (n < 1) continue; const to = team ? e.treasury : D.MATS.includes(m) ? p.mats : p; to[m] = (to[m] || 0) + n; store[m] = Math.max(0, store[m] - n); got[m] = n; }
  return got;
}
/** Totals for the profile: goods per hour, and what waits in storage. */
export function totals(e) {
  const now = Date.now(), income = Object.fromEntries(GOODS.map((m) => [m, 0])), stored = { ...income }; let soldiers = 0, builds = 0, full = 0;
  if (!ruled(e)) return { income, stored, soldiers, builds, full };
  for (const k of WO.tilesOf(e.id)) {
    const r = recOf(e, k), o = outputAt(e, k, r), s = storedAt(e, k, r, now); soldiers += headcount(r); if (r.build) builds++;
    for (const m in o.rate) income[m] += o.rate[m]; for (const m in s) stored[m] = (stored[m] || 0) + s[m];
    if (Object.keys(o.cap).some((m) => s[m] >= o.cap[m] - 1e-6)) full++;
  }
  for (const m of GOODS) { income[m] = Math.round(income[m] * 10) / 10; stored[m] = Math.floor(stored[m] + 1e-9); }
  return { income, stored, soldiers, builds, full };
}

/* --------------------------------------------------------------- soldiers */
/** Every soldier of this player that is stationed somewhere, per type. They only serve the Flag they fight under. */
export function stationed(p) { const e = WO.empireOf(p), o = {}; if (ruled(e)) for (const k of WO.tilesOf(e.id)) for (const [u, n] of Object.entries(rec(k)?.g[p.pid] || {})) o[u] = (o[u] || 0) + n; return o; }
/** Soldiers free to march: the army without the garrisons. */
export function freeArmy(p) { const s = stationed(p); return Object.fromEntries(Object.entries(p.army).map(([u, n]) => [u, Math.max(0, n - (s[u] || 0))])); }
/** Change who is stationed somewhere. Storage settles at the old pace, and a running build speeds up or slows down from now on. */
function restaff(e, k, change) {
  const r = settle(e, k), was = R.buildSpeed(headcount(r)); change(r);
  const b = isHome(e, k) ? e.base.build : r.build, now = Date.now(), pace = R.buildSpeed(headcount(r));
  if (b && b.until > now && pace !== was) b.until = now + Math.round(((b.until - now) * was) / pace);
}
/** Call one player's soldiers back from every territory of an empire. */
export function withdraw(e, pid) { if (ruled(e)) for (const k of WO.tilesOf(e.id)) if (rec(k)?.g[pid]) restaff(e, k, (r) => { delete r.g[pid]; }); }

/* ----------------------------------------------------------------- builds */
function finish(e, k, r) {
  const b = r.build, end = Math.max(r.at, b.until); r.store = storedAt(e, k, r, end); r.at = end;
  r.lvl = Math.min(R.MAX_LEVEL, b.to); r.build = null; WO.note(e, `${nameOf(k, r)} reached level ${r.lvl}`);
  for (const m of e.members) H.send(m.pid, { t: 'terr_done', tile: k, name: nameOf(k, r), level: r.lvl });
}
/** Builds finish by the clock, whether or not anybody is online. */
export function tick(now = Date.now()) {
  const done = new Set(); for (const [k, r] of Object.entries(terr())) if (r.build && r.build.until <= now) { const e = WO.empire(data().world.tiles[k]); if (ruled(e)) { settle(e, k, now); done.add(e); } }
  for (const e of done) WO.touch(e);
}

/* --------------------------------------------------------------- defences */
/** The land an empire would lose first: its tiles nearest to the other capital. */
export const atStake = (e, home, n) => WO.landOf(e).sort((a, b) => W.tileDist(a, home) - W.tileDist(b, home)).slice(0, n);
/** What the attacked territories add to a base: outer works as a share of its HP, and soldiers who fight for free. */
export function defenceOf(e, tiles) {
  if (!ruled(e) || !tiles.length) return null;
  const all = {}; let hp = 0, n = 0;
  for (const k of tiles) { const r = settle(e, k), c = headcount(r); hp += R.defence(levelAt(e, k), c, isHome(e, k)) / tiles.length; n += c; for (const [pid, g] of Object.entries(r.g)) for (const [u, x] of Object.entries(g)) { const lvl = data().players[pid]?.units[u]?.lvl || 1, a = (all[u] ||= { n: 0, lvl }); a.n += x; a.lvl = Math.max(a.lvl, lvl); } }
  const kinds = Object.entries(all).sort((a, b) => b[1].n - a[1].n), troops = Array.from({ length: R.guards(n) }, (_, i) => kinds[i % kinds.length]).map(([unit, x]) => ({ unit, lvl: x.lvl }));
  return { tiles, name: nameOf(tiles[0], rec(tiles[0])), level: levelAt(e, tiles[0]), hp, soldiers: n, troops };
}

/* ------------------------------------------------------------------ views */
export const nameOf = (k, r) => r?.name || W.tileName(k);
function row(p, e, k, now) {
  const r = recOf(e, k), home = isHome(e, k), lvl = levelAt(e, k), n = headcount(r), o = outputAt(e, k, r), i = WO.landInfo(k), top = lvl >= (home ? D.MAX_FORT_LEVEL : R.MAX_LEVEL), b = home ? e.base.build : r.build, next = top ? null : lvl + 1, speed = R.buildSpeed(n), one = (x) => Math.round(x * 100) / 100;
  const round = (m, f) => Object.fromEntries(Object.entries(m).map(([a, x]) => [a, f(x)]));
  return {
    k, name: nameOf(k, r), home, x: i.x, y: i.y, biome: i.biome, spot: i.spot, river: i.river, level: lvl, max: home ? D.MAX_FORT_LEVEL : R.MAX_LEVEL,
    soldiers: n, cap: R.soldierCap(lvl, home), mine: { ...r.g[p.pid] }, all: troops(r), rate: round(o.rate, one), storeCap: round(o.cap, one), store: round(storedAt(e, k, r, now), one), at: now,
    gather: R.gatherBonus(n), speed, defence: { hp: R.defence(lvl, n, home), guards: R.guards(n) }, build: b ? { to: b.to, at: b.at, until: b.until } : null,
    next: next && { level: next, cost: home ? D.fort(next).cost : R.cost(next), time: Math.round((home ? D.fortTime(next) : R.buildTime(next)) / speed) },
  };
}
/** Every territory of the Flag this player fights for, the home first, then the highest and nearest. */
export function list(p) {
  const e = WO.empireOf(p) || fail('Raise your flag first'), now = Date.now(); settleAll(e);
  const rows = WO.tilesOf(e.id).map((k) => row(p, e, k, now)).sort((a, b) => b.home - a.home || b.level - a.level || W.tileDist(a.k, e.home) - W.tileDist(b.k, e.home));
  return { list: rows, free: freeArmy(p), stationed: stationed(p), build: e.id === p.own || WO.can(p, e, 'canSpendTreasury'), now };
}

/* ------------------------------------------------------------------ saves */
/** What a signed save remembers about one player's land. Other members' soldiers are not theirs to restore. */
export const snapshot = (e, pid) => Object.fromEntries(WO.tilesOf(e.id).map((k) => { const r = recOf(e, k); return [k, { ...r, g: r.g[pid] ? { [pid]: r.g[pid] } : {} }]; }));
/** Put saved records back on the tiles the empire really got again. Nothing beyond the rules survives. */
export function restore(e, p, snap) {
  if (!snap) return; const left = { ...p.army }, now = Date.now(), num = (x) => (Number.isFinite(x) && x > 0 ? x : 0);
  for (const k of WO.tilesOf(e.id)) {
    const s = own(snap, k) ? snap[k] : null, r = recOf(e, k); if (!s) continue;
    r.lvl = Math.min(R.MAX_LEVEL, Math.max(1, Math.floor(num(s.lvl)) || 1)); r.name = s.name && !nameBlocked(String(s.name)) ? cleanText(s.name, R.NAME_MAX) : null; r.at = Math.min(now, num(s.at) || now);
    for (const m of GOODS) if (num(s.store?.[m])) r.store[m] = num(s.store[m]);
    let room = R.soldierCap(levelAt(e, k), isHome(e, k)); const g = {};
    for (const [u, n] of Object.entries(s.g?.[p.pid] || {})) { const x = Math.min(room, Math.floor(num(n)), (left[u] || 0) - (p.deck.includes(u) ? 1 : 0)); if (own(D.UNITS, u) && x > 0) { g[u] = x; left[u] -= x; room -= x; } }
    if (sum(g)) r.g[p.pid] = g;
    if (!isHome(e, k) && s.build && r.lvl < R.MAX_LEVEL && num(s.build.until)) r.build = { to: r.lvl + 1, at: num(s.build.at), until: num(s.build.until) };
  }
}
/** Give every player-owned tile a record. Used once, when a save from before territories is opened. */
export function adopt() { for (const [k, id] of Object.entries(data().world.tiles)) { const e = WO.empire(id); if (ruled(e)) recOf(e, k); } }

/* ---------------------------------------------------------------- actions */
const place = (p, tile) => { const e = WO.empireOf(p) || fail('Raise your flag first'), k = String(tile); if (data().world.tiles[k] !== e.id) fail('Your Flag does not own that territory'); return [e, k]; };
/** Soldiers cannot be moved while their owner, or the fort they guard, is in battle. */
const calmNow = (p, e) => { if (WO.busy(p, e)) fail('You cannot move soldiers during a battle'); };

export const actions = {
  territories: (p) => list(p),
  /** `to` is the level the player was shown, so a double tap never buys two. */
  terr_upgrade(p, { tile, pay = 'mats', to } = {}) {
    const [e0, k] = place(p, tile); if (isHome(e0, k)) return WO.actions.base_upgrade(p, { pay, to });
    const e = WO.builder(p), r = settle(e, k), next = r.lvl + 1;
    if (r.build) fail('The builders here are already at work');
    if (r.lvl >= R.MAX_LEVEL) fail('This territory is already at the highest level');
    if (to != null && to !== next) fail(`The next step is level ${next}`);
    const gems = WO.buy(p, e, R.cost(next), pay), now = Date.now(), ms = Math.max(50, Math.round((R.buildTime(next) * SPEED) / R.buildSpeed(headcount(r))));
    r.build = { to: next, at: now, until: now + ms };
    WO.note(e, `${p.name} set the builders to work on ${nameOf(k, r)}`); WO.touch(e);
    return { to: next, until: r.build.until, gems };
  },
  terr_speedup(p, { tile }) {
    const [e0, k] = place(p, tile); if (isHome(e0, k)) return WO.actions.base_speedup(p);
    const e = WO.builder(p), r = settle(e, k); if (!r.build) fail('Nothing is being built here');
    const gems = D.speedGems(r.build.until - Date.now()); WO.payGems(p, gems); if (p.devMode) e.devMode = true;
    r.build.until = Date.now(); settle(e, k); WO.touch(e);
    return { level: r.lvl, gems };
  },
  terr_rename(p, { tile, name }) {
    const [e, k] = place(p, tile); if (e.id !== p.own && !WO.can(p, e, 'canSpendTreasury')) fail('Your rank does not allow renaming territories');
    const n = cleanText(name, 200);
    if (n.length < R.NAME_MIN || n.length > R.NAME_MAX) fail(`Territory names need ${R.NAME_MIN} to ${R.NAME_MAX} characters`);
    if (!/[\p{L}\p{N}]/u.test(n)) fail('Use some letters or numbers in the name');
    if (nameBlocked(n)) fail('That name contains a blocked word. Please choose another.');
    recOf(e, k).name = n; WO.touch(e); return { name: n };
  },
  terr_assign(p, { tile, unit, n }) {
    const [e, k] = place(p, tile), u = String(unit), x = whole(n); calmNow(p, e);
    if (!own(D.UNITS, u) || !own(p.army, u) || !p.army[u]) fail('You do not own that soldier');
    const free = freeArmy(p)[u], keep = p.deck.includes(u) ? 1 : 0, name = D.UNITS[u].name, r = recOf(e, k), room = R.soldierCap(levelAt(e, k), isHome(e, k)) - headcount(r);
    if (x > free) fail(`Only ${free} ${name} ${free === 1 ? 'is' : 'are'} free`);
    if (x > free - keep) fail(`${name} is in your battle deck, so at least 1 must stay free`);
    if (x > room) fail(room > 0 ? `There is room for ${room} more soldiers here` : 'This territory is full. Raise its level for more room.');
    restaff(e, k, () => { const g = (r.g[p.pid] ||= {}); g[u] = (g[u] || 0) + x; }); WO.touch(e);
    return { soldiers: headcount(r), free: free - x };
  },
  /** Without a soldier type, everybody this player stationed here comes back. */
  terr_recall(p, { tile, unit, n }) {
    const [e, k] = place(p, tile), r = recOf(e, k), g = r.g[p.pid]; calmNow(p, e);
    if (!g || (unit != null && !own(g, unit))) fail('You have no such soldiers stationed here');
    if (unit == null) { const x = sum(g); restaff(e, k, () => { delete r.g[p.pid]; }); WO.touch(e); return { back: x }; }
    const x = whole(n); if (x > g[unit]) fail(`Only ${g[unit]} of your ${D.UNITS[unit].name} are stationed here`);
    restaff(e, k, () => { g[unit] -= x; if (!g[unit]) delete g[unit]; if (!sum(g)) delete r.g[p.pid]; }); WO.touch(e);
    return { back: x };
  },
  /** Empty one storage, or all of them. */
  terr_collect(p, { tile } = {}) {
    const [e, one] = tile == null ? [WO.empireOf(p) || fail('Raise your flag first'), null] : place(p, tile), got = {};
    for (const k of one ? [one] : WO.tilesOf(e.id)) for (const [m, n] of Object.entries(payOut(e, settle(e, k).store))) got[m] = (got[m] || 0) + n;
    if (!sum(got)) fail('There is nothing to collect yet');
    saveSoon(); WO.touch(e); return { got, treasury: e.members.length > 1 };
  },
};
