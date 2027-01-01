// Player profiles and the whole economy. The server owns every balance; the client only asks.
import crypto from 'node:crypto';
import * as D from '../public/shared/data.js';
import { data, saveSoon, newId, newToken, hashToken, openSave, censor, nameBlocked } from './db.js';
import * as WO from './world.js';
import * as DP from './diplomacy.js';
import * as TR from './territory.js';

export class GameError extends Error {}
const fail = (m) => { throw new GameError(m); };
const has = (o, k) => typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k);
export const roll = () => crypto.randomInt(1_000_000) / 10_000; // 0..100, four decimals

/* -------------------------------------------------------------- profiles */
export function cleanText(s, max) {
  return String(s ?? '').normalize('NFKC').replace(/[\p{C}<>]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}
export const mask = censor;

function fresh(pid, tokenHash, name) {
  const p = {
    pid, tokenHash, name, created: Date.now(), seen: Date.now(),
    gold: 250, earnedGems: 30, boughtGems: 0, shards: 12, mats: { wood: 140, stone: 140, iron: 60, food: 80 }, units: {}, army: {}, deck: D.STARTERS.slice(0, D.DECK_SIZE),
    fac: { barracks: 1, forge: 1, spire: 1, walls: 1 }, skins: [], equip: {}, castles: ['oathkeep'], castle: 'oathkeep',
    stats: {}, daily: { day: 0, stats: {}, claimed: [] }, story: [], spin: { day: 0, extra: 0, bought: 0 }, boosts: { recruits: 0, gold: 0 },
    bosses: {}, alliance: null, bestArmy: 0, bestTier: 1, bestFort: 1, wins: 0, losses: 0, boughtSlots: 0,
    setup: false, homeTile: null, own: null, empire: null, blocked: [],
  };
  for (const id of D.STARTERS) p.units[id] = { lvl: 1 };
  p.army = { vowblade: 6, reedbow: 5, gatewarden: 1, thistle: 4, emberacolyte: 2 };
  enlist(p); return p;
}
/** An unlocked soldier is always at least one real soldier in the army, so a deck never holds a card with nobody behind it. */
export const enlist = (p) => { p.army ||= {}; for (const id in p.units) if (D.UNITS[id] && !(p.army[id] >= 1)) p.army[id] = 1; };
/** Bring an older save up to date. Version 1 had one gem balance, so purchases are looked up to split it fairly. */
export function migrate(p) {
  if (p.gems != null) {
    const bought = Object.values(data().payments).filter((x) => x.pid === p.pid).reduce((a, x) => a + x.gems, 0);
    p.boughtGems = (p.boughtGems || 0) + Math.min(p.gems, bought); p.earnedGems = (p.earnedGems || 0) + p.gems - Math.min(p.gems, bought); delete p.gems;
  }
  p.earnedGems ??= 0; p.boughtGems ??= 0; p.mats ||= { wood: 140, stone: 140, iron: 60, food: 80 }; p.bestTier ||= 1; p.bestFort ||= D.firstLevel(Math.min(D.FORT_STAGES, p.bestTier)); p.blocked ||= []; p.spin.bought ||= 0;
  p.setup ??= false; p.homeTile ??= null; p.own ??= null; p.empire ??= p.own;
  p.boughtSlots ??= 0;
  p.deck = p.deck.filter((id) => D.UNITS[id]); enlist(p);
  return p;
}

/** Find, restore, or create the profile for a connecting client. */
export function login({ token, save, name }) {
  const db = data();
  if (typeof token === 'string' && token.length >= 20 && token.length < 100) {
    const h = hashToken(token);
    let p = Object.values(db.players).find((x) => x.tokenHash === h);
    if (!p) {
      const s = openSave(save);
      if (s && s.tokenHash === h && !db.players[s.pid]) { // host lost its disk: bring the signed snapshot back
        const snap = s.empireSave; delete s.empireSave;
        p = db.players[s.pid] = migrate(s); WO.restore(p, snap);
        if (p.alliance && !db.alliances[p.alliance]?.members.some((m) => m.pid === p.pid)) p.alliance = null;
      }
    }
    if (p) { migrate(p); p.seen = Date.now(); rollDay(p); takePending(p); saveSoon(); return { p, token }; }
  }
  const t = newToken(), pid = newId('p_');
  const want = cleanText(name, 18), p = fresh(pid, hashToken(t), want && !nameBlocked(want) ? want : `Commander ${crypto.randomInt(1000, 9999)}`);
  db.players[pid] = p;
  rollDay(p); saveSoon();
  return { p, token: t };
}
export const byToken = (token) => { const h = hashToken(token); return Object.values(data().players).find((x) => x.tokenHash === h) || null; };

function takePending(p) {
  const n = data().pendingGems[p.pid];
  if (n) { p.boughtGems = (p.boughtGems || 0) + n; delete data().pendingGems[p.pid]; }
}

export function rollDay(p) {
  const day = D.dayOf(Date.now());
  if (p.daily.day !== day) p.daily = { day, stats: {}, claimed: [] };
}

/** What the owning client may see. */
export function view(p) {
  rollDay(p);
  const { tokenHash, ...pub } = p, flag = WO.view(p);
  return { ...pub, blocked: p.blocked.map((pid) => ({ pid, name: data().players[pid]?.name || 'Unknown' })), gems: p.earnedGems + p.boughtGems, flag, stationed: TR.stationed(p), slots: WO.slotsOf(p), slotLevel: WO.slotLevel(p), inbox: DP.inbox(p), allies: DP.allies(p), invites: WO.invitesFor(p), armySize: D.armySize(p.army), armyPower: D.armyPower(p), serverTime: Date.now() };
}
/** What goes into the signed save: the profile plus enough to rebuild the player's empire. */
export const saveOf = (p) => ({ ...p, empireSave: WO.snapshot(p) });
export const card = (p) => ({ pid: p.pid, name: p.name, size: D.armySize(p.army), power: D.armyPower(p), wins: p.wins, rank: D.armyRank(D.armySize(p.army)).name, castle: p.castle, flag: WO.flagRef(WO.empireOf(p)) });

/* --------------------------------------------------------------- rewards */
export function track(p, m, n = 1) {
  rollDay(p);
  p.stats[m] = (p.stats[m] || 0) + n;
  p.daily.stats[m] = (p.daily.stats[m] || 0) + n;
}

/** Recruits join the player's weakest-staffed deck legions. Overflow past capacity becomes gold. */
export function recruit(p, n) {
  const room = Math.max(0, D.armyRoom(p.fac.barracks, WO.fortFor(p)) - D.armySize(p.army)), add = Math.min(room, n);
  const legions = p.deck.filter((id) => p.units[id]);
  let left = add;
  while (left > 0) {
    const id = legions.reduce((a, b) => ((p.army[a] || 0) <= (p.army[b] || 0) ? a : b));
    const k = Math.min(left, Math.max(1, Math.ceil(add / legions.length)));
    p.army[id] = (p.army[id] || 0) + k; left -= k;
  }
  if (add) track(p, 'recruited', add);
  const over = n - add;
  if (over) p.gold += over * 4;
  p.bestArmy = Math.max(p.bestArmy, D.armySize(p.army));
  return { added: add, overflowGold: over * 4 };
}

export function unlock(p, id) {
  if (p.units[id]) return false;
  p.units[id] = { lvl: 1 }; enlist(p);
  return true;
}

/** Apply a reward bundle and return what was actually granted, for display. */
export function grant(p, r) {
  const out = {};
  for (const k of ['gold', 'shards']) if (r[k]) { p[k] += r[k]; out[k] = r[k]; }
  for (const k of D.MATS) if (r[k]) { p.mats[k] += r[k]; out[k] = r[k]; }
  // `bought` marks prizes that came from purchased gems: they stay on the non-wagerable side.
  if (r.gems) { p[r.bought ? 'boughtGems' : 'earnedGems'] += r.gems; out.gems = r.gems; if (r.bought) out.bought = true; }
  if (r.recruits) { const x = recruit(p, r.recruits); out.recruits = x.added; if (x.overflowGold) out.overflowGold = x.overflowGold; }
  if (r.unit) {
    if (unlock(p, r.unit)) { out.unit = r.unit; out.recruits = (out.recruits || 0) + recruit(p, 10).added; }
    else { const d = D.RARITIES[D.UNITS[r.unit].rarity]; p.shards += d.dupShards; p.gold += d.dupGold; out.shards = (out.shards || 0) + d.dupShards; out.gold = (out.gold || 0) + d.dupGold; }
  }
  return out;
}

const pay = (p, cur, n) => {
  if (p.devInfinite) return false;
  if (cur === 'gems') return WO.payGems(p, n);
  if (p[cur] < n) fail(`You need ${n - p[cur]} more ${{ gold: 'Gold', shards: 'Upgrade Shards' }[cur]}`);
  p[cur] -= n;
};

/* ------------------------------------------------------------- packs/spin */
export function openPack(p, id) {
  const pk = D.PACKS[id], cards = [];
  for (let i = 0; i < pk.cards; i++) {
    let x = roll(), rarity = null;
    for (const k of D.RARITY_KEYS) { const w = pk.odds[k]; if (w > 0) { rarity = k; if (x < w) break; x -= w; } }
    const pool = D.packPool(rarity), unit = pool[crypto.randomInt(pool.length)], R = D.RARITIES[rarity];
    if (unlock(p, unit)) { const n = 6 + R.order * 3; cards.push({ unit, rarity, isNew: true, recruits: recruit(p, n).added }); }
    else { p.shards += R.dupShards; p.gold += R.dupGold; cards.push({ unit, rarity, isNew: false, shards: R.dupShards, gold: R.dupGold }); }
  }
  track(p, 'packs');
  return cards;
}

function spin(p) {
  const day = D.dayOf(Date.now());
  let bought = false;
  if (p.spin.day !== day) p.spin.day = day;
  else if (p.spin.extra > 0) { p.spin.extra--; if (p.spin.bought > 0) { p.spin.bought--; bought = true; } }
  else fail('No spins left. Your next free spin arrives at the daily reset.');
  let x = roll(), i = 0;
  while (i < D.WHEEL.length - 1 && x >= D.WHEEL[i].w) x -= D.WHEEL[i++].w;
  const s = D.WHEEL[i], out = { index: i, label: s.label };
  track(p, 'spins');
  if (s.kind === 'pack') { out.pack = s.pack; out.cards = openPack(p, s.pack); }
  else if (s.kind === 'skin') {
    const pool = [...Object.keys(D.SKINS).filter((k) => !p.skins.includes(k)), ...Object.keys(D.CASTLES).filter((k) => !p.castles.includes(k))];
    if (!pool.length) out.reward = grant(p, { gems: D.SKIN_FALLBACK_GEMS, bought });
    else { const k = pool[crypto.randomInt(pool.length)]; if (D.SKINS[k]) p.skins.push(k); else p.castles.push(k); out.skin = k; }
  } else if (s.kind === 'supplies') out.reward = grant(p, { wood: s.n, stone: s.n, iron: Math.round(s.n / 2), food: s.n });
  else out.reward = grant(p, { [s.kind]: s.n, bought });
  return out;
}

/* ---------------------------------------------------------------- quests */
export function questProgress(p, q, daily) {
  if (q.m === 'armySize') return Math.min(q.goal, Math.max(p.bestArmy, D.armySize(p.army)));
  if (q.m === 'fort') return Math.min(q.goal, p.bestFort || 1);
  return Math.min(q.goal, (daily ? p.daily.stats : p.stats)[q.m] || 0);
}
export const chapterOpen = (p, c) => c === 0 || !!D.STORY[c].free || D.STORY[c - 1].quests.every((q) => p.story.includes(q.id));

function claimQuest(p, id) {
  rollDay(p);
  const daily = D.dailyQuests(p.daily.day).find((q) => q.id === id), q = daily || (has(D.STORY_QUESTS, id) ? D.STORY_QUESTS[id] : null);
  if (!q) fail('That quest is not available today');
  if ((daily ? p.daily.claimed : p.story).includes(id)) fail('Already claimed');
  if (!daily && !chapterOpen(p, q.chapter)) fail('Finish the previous chapter first');
  if (questProgress(p, q, !!daily) < q.goal) fail('Quest not finished yet');
  (daily ? p.daily.claimed : p.story).push(id);
  if (daily) track(p, 'dailyClaims');
  return { reward: grant(p, q.reward), name: q.name };
}

/* --------------------------------------------------------------- actions */
export const actions = {
  rename(p, { name }) {
    const n = cleanText(name, 18);
    if (n.length < 2) fail('Choose a name with at least 2 characters');
    if (nameBlocked(n)) fail('That name contains a blocked word. Please choose another.');
    p.name = n;
  },
  setDeck(p, { deck }) {
    const slots = WO.slotsOf(p);
    if (!Array.isArray(deck) || deck.length < D.DECK_SIZE || new Set(deck).size !== deck.length) fail(`Pick at least ${D.DECK_SIZE} different soldiers`);
    if (deck.length > slots) fail(`Your deck has ${slots} slots unlocked. Level up your Flag or buy a slot for more.`);
    if (!deck.every((id) => has(p.units, id) && has(D.UNITS, id))) fail('That soldier is still locked');
    const free = TR.freeArmy(p), away = deck.find((id) => !free[id]); if (away) fail(`Every ${D.UNITS[away].name} is stationed in a territory. Recall one first.`);
    p.deck = [...deck];
  },
  upgradeUnit(p, { unit }) {
    if (!has(p.units, unit)) fail('That soldier is still locked');
    const u = p.units[unit];
    if (u.lvl >= D.MAX_UNIT_LEVEL) fail('Already at max level');
    const fort = WO.fortFor(p); if (u.lvl >= D.trainingCap(fort)) fail(`A level ${fort} fort trains soldiers up to level ${D.trainingCap(fort)}. Raise your fort to go further.`);
    const c = D.unitUpgradeCost(unit, u.lvl);
    if (p.gold < c.gold) pay(p, 'gold', c.gold);
    if (p.shards < c.shards) pay(p, 'shards', c.shards);
    pay(p, 'gold', c.gold); pay(p, 'shards', c.shards);
    const tier = D.perkTier(unit, p.army[unit] || 0, WO.levelOf(WO.empireOf(p))), before = D.unitStats(unit, u.lvl, p.fac.forge, tier);
    u.lvl++; track(p, 'upgrades');
    return { unit, lvl: u.lvl, before, after: D.unitStats(unit, u.lvl, p.fac.forge, tier) };
  },
  upgradeFacility(p, { fac }) {
    if (!has(D.FACILITIES, fac)) fail('Unknown facility');
    const l = p.fac[fac];
    if (l >= D.MAX_FACILITY_LEVEL) fail('Already at max level');
    const fort = WO.fortFor(p); if (l >= D.facilityCap(fort)) fail(`A level ${fort} fort holds facilities up to level ${D.facilityCap(fort)}. Raise your fort to go further.`);
    const c = D.facilityCost(l);
    if (p.gold < c.gold) pay(p, 'gold', c.gold);
    if (p.shards < c.shards) pay(p, 'shards', c.shards);
    pay(p, 'gold', c.gold); pay(p, 'shards', c.shards);
    p.fac[fac]++; track(p, 'facUpgrades');
    return { fac, lvl: p.fac[fac] };
  },
  buyPack(p, { pack }) {
    if (!has(D.PACKS, pack)) fail('Unknown pack');
    pay(p, 'gems', D.PACKS[pack].price);
    return { pack, cards: openPack(p, pack) };
  },
  buySkin(p, { skin }) {
    const isUnit = has(D.SKINS, skin);
    if (!isUnit && !has(D.CASTLES, skin)) fail('Unknown skin');
    const list = isUnit ? p.skins : p.castles;
    if (list.includes(skin)) fail('You already own this skin');
    pay(p, 'gems', (isUnit ? D.SKINS : D.CASTLES)[skin].price);
    list.push(skin);
    if (isUnit) p.equip[D.SKINS[skin].unit] = skin; else p.castle = skin;
    return { skin };
  },
  equipSkin(p, { skin, unit }) {
    if (skin === null) { if (has(p.equip, unit)) delete p.equip[unit]; return; }
    if (has(D.SKINS, skin)) { if (!p.skins.includes(skin)) fail('You do not own this skin'); p.equip[D.SKINS[skin].unit] = skin; }
    else if (has(D.CASTLES, skin)) { if (!p.castles.includes(skin)) fail('You do not own this skin'); p.castle = skin; }
    else fail('Unknown skin');
  },
  buyItem(p, { item }) {
    if (!has(D.GOLD_ITEMS, item)) fail('Unknown item');
    const it = D.GOLD_ITEMS[item];
    if (it.give.recruits && D.armySize(p.army) + it.give.recruits > D.armyRoom(p.fac.barracks, WO.fortFor(p))) fail('Your Barracks are too full. Upgrade them or your fort for more room.');
    pay(p, 'gold', it.price);
    if (it.give.boost) { p.boosts[it.give.boost] += D.BOOST_BATTLES; return { boost: it.give.boost, left: p.boosts[it.give.boost] }; }
    return { reward: grant(p, it.give) };
  },
  /** `price` is what the player was shown, so a double tap never buys the next, dearer slot. */
  buySlot(p, { price }) {
    if (p.boughtSlots >= D.MAX_BOUGHT_SLOTS) fail('You have bought every extra slot');
    if (WO.slotsOf(p) >= D.ROSTER.length) fail('Your deck already has room for every soldier');
    const cost = D.slotPrice(p.boughtSlots);
    if (price != null && price !== cost) fail(`The next slot costs ${cost} Gems`);
    pay(p, 'gems', cost); p.boughtSlots++;
    return { slots: WO.slotsOf(p), paid: cost, next: p.boughtSlots < D.MAX_BOUGHT_SLOTS ? D.slotPrice(p.boughtSlots) : null };
  },
  buyGold(p, { bundle }) {
    if (!has(D.GOLD_BUNDLES, bundle)) fail('Unknown gold bundle');
    const b = D.GOLD_BUNDLES[bundle];
    pay(p, 'gems', b.gems);
    p.gold += b.gold;
    return { gold: b.gold, gems: b.gems };
  },
    buySpin(p) { if (pay(p, 'gems', D.SPIN_PRICE)) p.spin.bought++; p.spin.extra++; return { extra: p.spin.extra }; },
  spin(p) { return spin(p); },
  claimQuest(p, { id }) { return claimQuest(p, id); },
};

/* -------------------------------------------------------- battle results */
/** info: { kind, boss, win, draw, surrendered, human, rounds, difficulty, stats, progress, weather, size } */
export function settleBattle(p, info) {
  const { kind, win, stats } = info, out = { first: false }, real = !info.surrendered && info.rounds >= 2;
  track(p, 'battles');
  if (stats.deploys) track(p, 'deploys', stats.deploys);
  if (stats.crafts) track(p, 'crafts', stats.crafts);
  if (info.size === 4) track(p, 'matches2v2');
  if (info.human) track(p, 'onlineMatches');
  if (info.staked && real) track(p, 'wagers');
  if (win) { track(p, 'wins'); p.wins++; if (info.size === 4) track(p, 'wins2v2'); if (kind === 'war') track(p, 'warWins'); } else if (!info.draw) p.losses++;

  let r;
  if (kind === 'boss') {
    const b = D.bossById(info.boss);
    if (win) {
      r = { ...b.reward, wood: (b.reward.wood || 0) + 60, stone: (b.reward.stone || 0) + 60, iron: (b.reward.iron || 0) + 15 * b.rec };
      if (!p.bosses[b.id]) { out.first = true; r.gold += b.first.gold; r.gems += b.first.gems; }
      p.bosses[b.id] = (p.bosses[b.id] || 0) + 1;
      const unit = D.bossUnit(b, p.bosses[b.id], p.units); if (unit) r.unit = unit;
      track(p, 'bossKills'); track(p, 'boss_' + b.id);
    } else r = { gold: Math.round(b.reward.gold * 0.25 * info.progress), shards: Math.round(b.reward.shards * 0.25 * info.progress), recruits: Math.round(6 * info.progress), wood: Math.round(40 * info.progress), stone: Math.round(40 * info.progress) };
  } else {
    const mul = kind === 'solo' ? D.DIFFICULTY[info.difficulty || 'normal'].reward : 1.4;
    r = win ? { gold: 130, recruits: 16, shards: 7, gems: 3, wood: 45, stone: 45, iron: 20, food: 30 } : { gold: info.draw ? 70 : 45, recruits: info.draw ? 8 : 5, shards: 3, wood: 18, stone: 18, iron: 7, food: 12 };
    for (const k in r) r[k] = Math.round(r[k] * mul);
  }
  if (!win && !real) r = { gold: 10 }; // no farming by instantly conceding
  if (win && info.human && info.surrendered && info.rounds < 3) r = { gold: 30 }; // or by having a friend concede
  for (const k of D.MATS) if (r[k]) r[k] = Math.round(r[k] * (info.weather?.mats || 1));
  const e = WO.empireOf(p);
  if (r.recruits) r.recruits = Math.round(r.recruits * D.recruitBonus(p.fac.barracks) * (e ? D.fortOf(e.base).army : 1));
  if (p.boosts.recruits > 0) { p.boosts.recruits--; if (r.recruits) r.recruits = Math.round(r.recruits * 1.5); out.boostRecruits = true; }
  if (p.boosts.gold > 0) { p.boosts.gold--; r.gold = Math.round(r.gold * 1.5); out.boostGold = true; }
  const before = D.armyRank(D.armySize(p.army));
  out.reward = grant(p, r);
  const after = D.armyRank(D.armySize(p.army));
  if (after.i > before.i) out.rankUp = after.name;
  saveSoon();
  return out;
}

/* ----------------------------------------------------------- leaderboard */
/** Largest armies: one row per commander, without dev accounts. Flags are ranked separately in world.js. */
export function leaderboard(pid, online) {
  const rows = Object.values(data().players).filter((p) => p.setup && !p.devMode).map((p) => ({ ...card(p), online: online.has(p.pid) })).sort((a, b) => b.size - a.size || b.power - a.power);
  rows.forEach((r, i) => { r.pos = i + 1; });
  return { rows: rows.slice(0, 50), me: rows.find((r) => r.pid === pid) || null, total: rows.length };
}
