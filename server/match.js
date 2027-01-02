// Matchmaking, wagers, war declarations, and turn-based battle rooms.
import * as D from '../public/shared/data.js';
import * as W from '../public/shared/worldgen.js';
import { Tactics, BOSS } from './tactics.js';
import { makeAI, makeHorde, plan } from './tacai.js';
import { data, newId, saveSoon } from './db.js';
import { GameError, settleBattle } from './game.js';
import * as AL from './alliances.js';
import * as WO from './world.js';
import * as DP from './diplomacy.js';
import * as TR from './territory.js';

const fail = (m) => { throw new GameError(m); };
const rooms = new Map(), roomOf = new Map(), calls = new Map();
let queue = []; // { pid, at, key, stake }
// Test aids: FAST_BATTLE removes the animation pauses, TURN_SECONDS shortens the clock.
const FAST = process.env.FAST_BATTLE === '1', TURN = (Number(process.env.TURN_SECONDS) || D.TURN_SECONDS) * 1000;
const COUNTDOWN = FAST ? 50 : 3200, WAR_COUNTDOWN = FAST ? 50 : 6000, AI_MS = FAST ? 10 : 900, RALLY_MS = 20000, DROP_MS = FAST ? 200 : 6000;
let H = { send() {}, online: new Set(), changed() {} };

const avg = (a) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
const P = (pid) => data().players[pid];
const deckLevel = (p) => D.deckLevel(p.deck.map((id) => p.units[id].lvl));
const facLevel = (p) => Math.round(avg([p.fac.forge, p.fac.walls]));
const int = (n) => (Number.isSafeInteger(Number(n)) && Number(n) > 0 ? Number(n) : fail('Choose a wager amount'));
export const inBattle = (pid) => roomOf.has(pid);
export const baseBusy = (eid) => [...rooms.values()].some((r) => r.hosts.some((h) => h === eid));
export const mates = (pid) => { const r = rooms.get(roomOf.get(pid)); return r ? new Set(r.seats.filter((s) => s.pid && !s.left).map((s) => s.pid)) : null; };
export const counts = () => ({ rooms: rooms.size, queued: queue.length });

/* ----------------------------------------------------------------- wagers */
/** Normalise a wager and check the player can really cover it. Bought gems never count. */
function readStake(p, w, { war = false } = {}) {
  const type = w?.type || 'friendly', e = WO.empireOf(p);
  if (!Object.hasOwn(D.WAGERS, String(type))) fail('Unknown wager type');
  if (type === 'friendly') { if (war) fail('A war needs something at stake'); return { type, amount: 0 }; }
  const amount = int(w.amount);
  if (e.base.destroyed) fail('Rebuild your base before you put anything at stake');
  if (type === 'land') {
    if (amount > 3) fail('You can wager 1 to 3 territories');
    if (e.id !== p.own && !WO.can(p, e, 'canDeclareWar')) fail('Your rank does not allow wagering shared land');
    if (WO.landOf(e).length < amount) fail('You do not hold that much land. Your home territory can never be wagered.');
    return { type, amount };
  }
  if (type === 'gems') { if (p.earnedGems < amount) fail(`Only earned gems can be wagered. You have ${p.earnedGems} earned gems.`); return { type, amount }; }
  if (!D.MATS.includes(w.mat)) fail('Choose Wood, Stone, Iron, or Food');
  if (p.mats[w.mat] < amount) fail(`You do not have ${amount} ${D.MAT_NAMES[w.mat]}`);
  return { type, amount, mat: w.mat };
}
const sameKind = (a, b) => a.type === b.type && a.mat === b.mat && D.similar(a.amount, b.amount);
const covers = (p, s) => (s.type === 'gems' ? p.earnedGems >= s.amount : s.type === 'mats' ? p.mats[s.mat] >= s.amount : true);
const move = (p, s, n) => { if (!['gems', 'mats'].includes(s.type)) return; const k = s.type === 'gems' ? 'gems' : s.mat; if (n < 0) WO.spend(p, k, -n); else if (k === 'gems') p.earnedGems += n; else p.mats[k] += n; };
/** Take both stakes off the table up front so nobody can spend them mid-battle. */
function escrow(room, pids) {
  const s = room.stake;
  if (!['gems', 'mats'].includes(s.type)) return;
  data().escrow[room.id] = pids.map((pid) => ({ pid, type: s.type, mat: s.mat, amount: s.amount }));
  for (const pid of pids) move(P(pid), s, -s.amount);
  room.paid = pids; saveSoon();
}
function refundAll() { // the server stopped mid-battle: give every stake back
  const db = data(); db.escrow ||= {};
  for (const list of Object.values(db.escrow)) for (const x of list) if (P(x.pid)) move(P(x.pid), x, x.amount);
  db.escrow = {};
}

/* -------------------------------------------------------------- launching */
const human = (p, team) => {
  const e = WO.empireOf(p); WO.fitDeck(p);
  // Perks come from the saved army and Flag Level at this moment. Nothing the client sends can change them.
  const level = WO.levelOf(e), perkInfo = Object.fromEntries(p.deck.map((id) => [id, D.perkStatus(id, p.army[id] || 0, level)])), perks = Object.fromEntries(p.deck.map((id) => [id, perkInfo[id].tier]));
  const free = TR.freeArmy(p), stock = Object.fromEntries(p.deck.map((id) => [id, free[id] || 0])); // stationed soldiers count for perks, but only free ones take the field
  return { pid: p.pid, name: p.name, team, perks, perkInfo, stock, deck: [...p.deck], levels: Object.fromEntries(p.deck.map((id) => [id, p.units[id].lvl])), forge: p.fac.forge, spire: p.fac.spire, walls: p.fac.walls, slots: D.fortOf(e.base).slots, fort: WO.fortLevel(e), skins: { ...p.equip }, flag: WO.flagRef(e), cpMul: 1, crafts: 2 };
};
/** Land that is fought over helps to defend itself: outer works on top of the fort's HP, and its garrison on the field. */
function fortify(b, d) { if (!b || !d) return; b.works = Math.round(b.max * d.hp); b.max += b.works; b.hp += b.works; b.troops = d.troops; b.post = d.name; b.land = { name: d.name, level: d.level, tiles: d.tiles.length, soldiers: d.soldiers, hp: b.works, guards: d.troops.length }; }
const fieldBase = (e) => { const max = WO.maxHp(e), ruin = e.base.destroyed; return { tier: e.base.tier, lvl: e.base.lvl, max, hp: ruin ? Math.round(max * D.RUIN_HP) : WO.baseHp(e), dmg: { ...e.base.dmg }, ruin, castle: WO.pub(e).castle, flag: WO.flagRef(e), name: e.name }; };

/**
 * teams: [[pid...], [pid...]]. Empty seats are filled by AI up to `size` per team.
 * foe: optional { empire, player } describing an AI-defended empire.
 * wild: the other side is the Wild Horde, beasts only, fighting for unclaimed land.
 */
/** Pick the exact world-map tile and biome where this battle takes place. */
function battleLocation({ emp, fought, foe, struck, boss }) {
  let tile = null;
  if (boss) { const hit = Object.entries(WO.lairs()).find(([, id]) => id === boss); tile = hit?.[0] || emp[0]?.home || null; }
  else if (fought[1]?.[0]) tile = fought[1][0];
  else if (fought[0]?.[0]) tile = fought[0][0];
  else if (struck) tile = TR.atStake(struck, emp[0]?.home, 1)[0] || struck.home;
  else if (foe?.home) tile = foe.home;
  else if (emp[1]?.home) tile = emp[1].home;
  else tile = emp[0]?.home || '0,0';
  const [x, y] = W.tileOf(tile), info = WO.landInfo(tile);
  return { tile, x, y, biome: info.biome, place: W.tileName(tile), spot: info.spot || null, river: !!info.river };
}
/** Public summary of every live battle on the world map, for animated markers and spectating. */
export function liveBattles() {
  const out = [];
  for (const r of rooms.values()) {
    if (r.sim.over || !r.location) continue;
    const b0 = r.sim.bases[0], b1 = r.sim.bases[1];
    out.push({
      id: r.id, tile: r.location.tile, x: r.location.x, y: r.location.y, biome: r.location.biome, place: r.location.place,
      kind: r.kind, boss: r.boss || null, round: r.sim.round,
      sides: [b0?.name || r.sim.players[0]?.name || 'Side A', b1?.name || (r.boss ? D.bossById(r.boss).name : r.sim.players.find((x) => x.team === 1)?.name || 'Side B')],
      flags: [b0?.flag || null, b1?.flag || null],
      units: r.sim.units().slice(0, 6).map((u) => ({ u: u.unit, t: u.team })),
      spectators: r.spectators?.size || 0, helpers: r.seats.filter((s) => s.helper && !s.left).length,
    });
  }
  return out;
}
function broadcastBattles() {
  if (!H?.online) return;
  const battles = liveBattles();
  for (const pid of H.online) H.send(pid, { t: 'battles_update', battles });
}
/** Check whether player p is an alliance member (or sworn ally) whose own land borders this fight. */
export function canHelpTeam(p, room) {
  if (!room || room.sim.over) return { team: -1, reason: 'This battle has already ended' };
  if (inBattle(p.pid)) return { team: -1, reason: 'You are already in a battle' };
  const myEmp = WO.empireOf(p);
  if (!myEmp) return { team: -1, reason: 'Found an empire first' };
  let matchedAlly = false;
  for (const team of [0, 1]) {
    const hostId = room.hosts[team] || (team === 1 ? room.foe : null);
    const oppId = room.hosts[1 - team] || (team === 0 ? room.foe : null);
    const hostEmp = hostId && WO.empire(hostId);
    if (!hostEmp || myEmp.id === oppId) continue;
    const sameAlliance = !!(p.alliance && hostEmp.owner && P(hostEmp.owner)?.alliance === p.alliance);
    const sworn = DP.allied(myEmp, hostEmp);
    const sameFlag = myEmp.id === hostEmp.id;
    if (!sameAlliance && !sworn && !sameFlag) continue;
    matchedAlly = true;
    const helperCount = room.seats.filter((s, i) => s.helper && !s.left && room.sim.players[i].team === team).length;
    if (helperCount >= 2) return { team: -1, reason: 'Two helpers are already fighting for your ally' };
    const bordersFight = WO.bordersTile(myEmp.id, room.location?.tile) || (oppId && WO.bordersEmpire(new Set([myEmp.id]), oppId));
    if (!bordersFight) return { team: -1, reason: 'Your land must border this battle to join and help' };
    return { team, reason: null };
  }
  return { team: -1, reason: matchedAlly ? 'Your land must border this battle to join and help' : 'Only alliance members or sworn allies can join this fight' };
}
function dropSpectator(pid) { for (const r of rooms.values()) r.spectators?.delete(pid); }
function launch({ kind, teams, size = 1, boss = null, difficulty = 'normal', stake = { type: 'friendly', amount: 0 }, target = null, foe = null, attacker = null, defender = null, struck = null, wild = false }) {
  const now = Date.now(), lead = P(teams[0][0]), all = teams.flat().map(P), lvl = avg(all.map(deckLevel)), fac = Math.max(1, Math.round(avg(all.map(facLevel))));
  const hosts = [], players = [], bases = [];
  for (const team of boss ? [0] : [0, 1]) {
    const hp = teams[team]?.[0] ? P(teams[team][0]) : null, e = team === 1 && foe ? foe : hp ? WO.empireOf(hp) : null, { tier, lvl: step } = (e || WO.empireOf(lead)).base, fort = D.fortLevel({ tier, lvl: step });
    hosts.push(e && !e.ai ? e.id : null);
    if (team === 1 && defender) hosts[1] = defender;
    bases.push(e ? fieldBase(e) : { tier, lvl: step, max: D.fortMax(fort, fac), hp: D.fortMax(fort, fac), castle: null, flag: null, name: wild && team ? 'Wild Horde' : null, den: wild && team === 1 });
    for (const pid of teams[team] || []) players.push(human(P(pid), team));
    const mine = () => players.filter((x) => x.team === team).length;
    while (mine() < size) {
      const owner = team === 1 && foe?.owner && mine() === 0 ? P(foe.owner) : null;
      if (owner) { players.push({ ...human(owner, 1), pid: null, stands: owner.pid, flag: WO.flagRef(foe) }); continue; } // the absent owner's real army, led by AI
      if (wild && team === 1) { players.push(makeHorde({ team, level: lvl, land: stake.amount, fort, facility: fac })); continue; }
      const flag = team === 1 && foe ? WO.flagRef(foe) : null;
      players.push(makeAI({ team, level: foe?.ai && team === 1 ? Math.max(1, WO.levelOf(foe) * 0.6) : boss ? Math.max(lvl, D.bossById(boss).rec * 0.8) : lvl, facility: fac, fort, difficulty: team === 1 ? difficulty : 'normal', flag, name: team === 1 && foe?.ai && mine() === 0 ? `Warlord of ${foe.name}` : undefined }));
    }
  }
  // Who defends what: a land stake is defended by the very tiles that could be lost, a war for anything else by the capital, a strike by the nearest territory.
  const emp = bases.map((_, t) => (t === 1 && foe ? foe : teams[t]?.[0] ? WO.empireOf(P(teams[t][0])) : null)), fought = [[], []];
  if (stake.type === 'land') for (const t of [0, 1]) { const e = emp[t], rival = emp[1 - t] || (e && WO.nearestWarlord(e)); if (e && !e.ai && rival) { fought[t] = TR.atStake(e, rival.home, stake.amount); fortify(bases[t], TR.defenceOf(e, fought[t])); } }
  else if (kind === 'war' && foe && !foe.ai) fortify(bases[1], TR.defenceOf(foe, [foe.home]));
  else if (struck && !struck.ai) fortify(bases[1], TR.defenceOf(struck, TR.atStake(struck, WO.empireOf(lead).home, 1).concat(struck.home).slice(0, 1)));
  bases.forEach((b, t) => { if (!b.flag) b.flag = players.find((x) => x.team === t).flag; });
  if (boss) bases.push(null);
  const weather = D.weatherOf(now), sim = new Tactics({ players, bases, boss, weather, mode: boss ? 'boss' : size > 1 ? '2v2' : '1v1', bossHpMul: boss && size > 1 ? D.COOP_BOSS_HP : 1 });
  const location = battleLocation({ emp, fought, foe, struck, boss });
  const room = {
    id: newId('r_'), kind, wild, boss, difficulty, target, stake, sim, size, hosts, fought, attacker, defender, weather, location, spectators: new Set(), human: teams.flat().length > 1, foe: foe?.id || null,
    seats: players.map((p) => ({ pid: p.pid, lostAt: p.pid && !H.online.has(p.pid) ? now : 0, left: !p.pid, helper: false })), phase: 'countdown', until: now + (kind === 'war' ? WAR_COUNTDOWN : COUNTDOWN),
  };
  rooms.set(room.id, room);
  for (const s of room.seats) if (s.pid) { dequeue(s.pid); dropSpectator(s.pid); roomOf.set(s.pid, room.id); }
  broadcastBattles();
  return room;
}
function announce(room) { for (const s of room.seats) if (s.pid && !s.left) { H.changed(P(s.pid)); sendStart(room, s.pid); } }
function sendStart(room, pid, { spectator = false } = {}) {
  const sim = room.sim, seat = spectator ? -1 : room.seats.findIndex((s) => s.pid === pid), me = spectator ? null : sim.players[seat];
  const help = spectator ? canHelpTeam(P(pid), room) : { team: -1, reason: null };
  H.send(pid, {
    t: 'match_start', room: room.id, kind: room.kind, wild: room.wild, mode: sim.mode, boss: room.boss, seat, team: spectator ? 0 : me.team, spectator, canHelp: help.team >= 0, helpTeam: help.team, helpWhy: help.reason, location: room.location, weather: room.weather.id, difficulty: room.difficulty, stake: room.stake, human: room.human,
    target: room.target ? { name: room.target.name } : null, war: room.kind === 'war' ? { attacker: WO.empire(room.attacker)?.name, defender: WO.empire(room.defender || room.foe)?.name, defending: !spectator && me.team === 1 } : null,
    startsIn: room.phase === 'countdown' ? Math.max(0, room.until - Date.now()) : 0, phase: phaseMsg(room),
    players: sim.players.map((p, i) => ({ seat: i, name: p.name, team: p.team, ai: !p.pid, pid: p.pid, flag: p.flag, helper: !!p.helper })),
    bases: sim.bases.map((b) => b && { tier: b.tier, lvl: b.lvl, castle: b.castle, flag: b.flag, name: b.name, ruin: !!b.ruin, den: !!b.den, land: b.land || null }),
    fort: spectator ? 1 : me.fort, deck: spectator ? [] : me.deck, levels: spectator ? {} : me.levels, perks: spectator ? {} : me.perkInfo, st: sim.state(), you: spectator ? null : sim.you(seat),
  });
}

/* ------------------------------------------------------------------ turns */
// countdown -> plan (one seat or the boss chooses one action) -> resolve (everyone watches it) -> plan for the next seat, and so on.
function phaseMsg(room) {
  const turn = room.phase === 'plan' ? room.sim.turn : null;
  return { phase: room.phase, seat: turn, team: turn === null ? -1 : turn === BOSS ? 1 : room.sim.players[turn].team, left: Math.max(0, room.until - Date.now()), total: TURN, round: room.sim.round };
}
function cast(room, msg) { room.seats.forEach((s, i) => { if (s.pid && !s.left && !s.lostAt) H.send(s.pid, { ...msg, you: room.sim.you(i) }); }); for (const pid of room.spectators || []) if (H.online.has(pid)) H.send(pid, { ...msg, spectator: true, you: null }); }
/** Hand the turn to the next seat. Friends of both sides send help as the 2nd and 6th rounds open. */
function passTurn(room) {
  const { sim } = room, was = sim.round;
  sim.nextTurn();
  if (sim.over || sim.round === was || (sim.round !== 2 && sim.round !== 6)) return;
  const turn = sim.round === 2 ? 0 : 1, pids = room.seats.map((s) => s.pid);
  const help = (team, seat, q, opts) => { const r = q && AL.reinforcement(q, pids, { ...opts, turn }); if (r && sim.reinforce(team, seat, r.unit, r.lvl, r.from)) cast(room, { t: 'help', team, from: r.from, unit: r.unit }); };
  if (room.kind === 'war') for (const team of [0, 1]) { const seat = sim.players.findIndex((p) => p.team === team); help(team, seat, P(sim.players[seat].pid || sim.players[seat].stands), { foe: WO.empire(team ? room.attacker : room.defender || room.foe) }); }
  if (room.boss) { const seat = sim.players.findIndex((p) => p.pid); help(0, seat, P(sim.players[seat]?.pid), { pacts: true }); } // empires sworn to a raider send a soldier each time
}
function beginPhase(room) {
  const now = Date.now();
  room.phase = 'plan'; room.until = now + TURN; room.aiAt = now + AI_MS;
  cast(room, { t: 'turn', st: room.sim.state(), ...phaseMsg(room) });
}
const WEIGHT = { mv: 0.7, at: 1, ph: 4, ab: 2.5, die: 0.3, sp: 0.5, bo: 0.4, df: 0.6 };
/** The seat on turn has taken its one action. The turn passes on, and everyone watches what happened: the action first, then what the next turn opens with. */
function finishTurn(room, act) {
  const { sim } = room, by = sim.turn;
  passTurn(room);
  const ev = sim.takeEvents(), weight = ev.reduce((n, e) => n + (WEIGHT[e[0]] || 0), 0), ms = FAST ? 10 : weight ? Math.round(Math.min(7000, 750 + weight * 260)) : 250;
  room.phase = 'resolve'; room.until = Date.now() + ms;
  cast(room, { t: 'resolve', by, act, ev, st: sim.state(), ms, round: sim.round, over: !!sim.over });
}
function autoplay(room, i) { const p = room.sim.players[i]; if (room.seats[i].pid) p.crafts = 0; return plan(room.sim, i); }
function roomTick(room, now) {
  const { sim } = room;
  if (room.phase === 'countdown') { if (now >= room.until) { passTurn(room); sim.takeEvents(); beginPhase(room); } return; }
  if (room.phase === 'resolve') { if (now >= room.until) { if (sim.over) settle(room); else beginPhase(room); } return; }
  if (sim.turn === BOSS) { if (now >= room.aiAt) { sim.bossTurn(); finishTurn(room, 'boss'); } return; }
  const i = sim.turn, s = room.seats[i], bot = s.left || (s.lostAt && now - s.lostAt > DROP_MS);
  if (now < (bot ? room.aiAt : room.until)) return;
  // AI plays its own seats, dropped players, and war defenders who let the clock run out. Anyone else who runs out of time passes.
  finishTurn(room, bot || s.helper || (room.kind === 'war' && sim.players[i].team === 1) ? autoplay(room, i) : 'timeout');
}

/* ------------------------------------------------------------------ result */
function settle(room) {
  const { sim, stake } = room, { winner, reason } = sim.over, db = data();
  rooms.delete(room.id); delete db.escrow[room.id];
  // Stakes first, so every result screen shows final balances.
  const sides = [0, 1].map((t) => { const s = room.seats.find((x, i) => x.pid && !x.helper && sim.players[i].team === t); return s ? P(s.pid) : null; });
  const emp = [WO.empire(room.hosts[0]), WO.empire(room.hosts[1]) || WO.empire(room.foe)];
  const payee = [sides[0], room.kind === 'war' ? P(emp[1]?.owner) : sides[1]];
  let land = [], map = false;
  if (stake.type !== 'friendly') {
    if (winner === -1) for (const pid of room.paid || []) move(P(pid), stake, stake.amount);
    else if (stake.type === 'land') {
      const w = emp[winner], l = emp[1 - winner];
      if (w) land = l ? WO.takeLand(l, w, stake.amount, room.fought[1 - winner]) : WO.claimNear(w, stake.amount); // beating the Wild Horde opens neutral frontier
      else if (l) land = WO.takeLand(l, WO.nearestWarlord(l), stake.amount, room.fought[1 - winner]);
      map = true;
    } else if (payee[winner]) move(payee[winner], stake, stake.amount * 2);
  }
  const damage = [0, 1].map((t) => { const b = sim.bases[t]; return b && emp[t] && !b.ruin ? WO.applyDamage(emp[t], Math.max(0, b.start - b.hp - (b.works || 0)), b.hp <= 0, b.struck) : b?.ruin ? { destroyed: true, hp: 0, max: b.max, lost: 0 } : null; });
  const ups = emp.map((e, t) => (e && !e.ai ? WO.creditBattle(e, { win: winner === t && room.kind !== 'boss' ? true : winner === t && !!room.boss, boss: room.boss }) : 0));
  if (room.kind === 'war') {
    const [a, d] = emp, text = winner === 0 ? `${a.name} broke ${d.name} in war` : winner === 1 ? `${d.name} held against ${a.name}` : `${a.name} and ${d.name} fought to a standstill`;
    if (d.ai) DP.grudge(d, a);
    for (const e of emp) WO.note(e, text + (land.length ? ` (${land.length} territories changed hands)` : ''));
  }
  const info = { winner, reason, land, damage, ups, map };
  room.seats.forEach((s, i) => { if (s.pid && !s.left) finishSeat(room, i, info); });
  for (const pid of room.spectators || []) if (H.online.has(pid)) H.send(pid, { t: 'match_end', spectator: true, winner, draw: winner === -1, reason, kind: room.kind, mode: sim.mode, boss: room.boss, rounds: sim.round, location: room.location, stats: sim.players.map((x) => ({ name: x.name, team: x.team, ...x.stats })) });
  room.spectators?.clear();
  broadcastBattles();
  for (const e of emp) if (e && !e.ai) WO.touch(e, false);
  if (map || ups.some(Boolean) || damage.some((d) => d?.lost)) WO.mapDirty(); // the world map shows every scar
  saveSoon();
}
function finishSeat(room, i, { winner, reason, land = [], damage = [], ups = [], surrendered = false }) {
  const s = room.seats[i], sim = room.sim, bp = sim.players[i], p = P(s.pid);
  s.left = true; if (roomOf.get(s.pid) === room.id) roomOf.delete(s.pid);
  if (!p) return;
  const win = winner === bp.team, draw = winner === -1, foeBase = sim.bases[1 - bp.team];
  const progress = sim.boss ? 1 - Math.max(0, sim.boss.hp) / sim.boss.max : foeBase ? (foeBase.start - foeBase.hp) / foeBase.max : 0;
  const res = settleBattle(p, { kind: room.kind, boss: room.boss, win, draw, surrendered: surrendered || reason === 'surrender', human: room.human, rounds: sim.round, difficulty: room.difficulty, stats: bp.stats, progress, weather: room.weather, size: room.size * 2, staked: !s.helper && room.stake.type !== 'friendly' });
  if (room.kind === 'strike') res.war = AL.warHit(p, room.target.id, { win, progress });
  res.stake = s.helper ? { type: 'friendly', amount: 0, won: win, draw, land: [] } : { ...room.stake, won: win, draw, land };
  res.base = s.helper ? null : (damage[bp.team] || null); res.flagUp = s.helper ? 0 : (ups[bp.team] || 0);
  H.changed(p);
  H.send(s.pid, { t: 'match_end', win, draw, reason, kind: room.kind, mode: sim.mode, boss: room.boss, difficulty: room.difficulty, human: room.human, rounds: sim.round, result: res, stats: sim.players.map((x) => ({ name: x.name, team: x.team, ...x.stats })), seat: i });
}

/* ------------------------------------------------------------- matchmaking */
const SIZE = (key) => (key === 'allied' ? 4 : 2);
function dequeue(pid) { const had = queue.find((x) => x.pid === pid); queue = queue.filter((x) => x.pid !== pid); return had; }
/** Oldest searcher first; returns the group they can play with right now, or null. */
function groupFor(x) {
  const same = queue.filter((y) => y.key === x.key);
  if (x.key === 'duel') { const e = WO.empireOf(P(x.pid)).id, y = same.find((z) => z !== x && sameKind(x.stake, z.stake) && (x.stake.type === 'friendly' || WO.empireOf(P(z.pid)).id !== e)); return y ? [x, y] : null; }
  return same.length >= SIZE(x.key) ? same.slice(0, SIZE(x.key)) : null;
}
function start(list) {
  const pids = list.map((x) => x.pid), key = list[0].key;
  for (const pid of pids) dequeue(pid);
  let room;
  if (key === 'duel') {
    const pair = list.length === 2, amount = Math.min(...list.map((x) => x.stake.amount)), stake = { ...list[0].stake, amount };
    if (!pair && stake.type !== 'friendly') stake.amount = Math.min(stake.amount, D.AI_STAKE_CAP[stake.type]);
    for (const pid of pids) { const p = P(pid); if (!covers(p, stake)) { for (const q of pids) H.send(q, { t: 'queue_off', reason: q === pid ? 'You can no longer cover that wager' : 'Your opponent could not cover the wager. Search again.' }); return; } }
    if (pair && Math.random() < 0.5) pids.reverse();
    room = launch({ kind: 'duel', teams: pair ? [[pids[0]], [pids[1]]] : [pids, []], stake });
    escrow(room, pids);
  } else if (key === 'allied') room = launch({ kind: 'allied', teams: [pids.slice(0, 2), pids.slice(2)], size: 2 });
  else if (key.startsWith('boss:')) room = launch({ kind: 'boss', boss: key.slice(5), teams: [pids], size: 2 });
  else room = strike(pids, 2);
  if (room) announce(room);
}
/** A land wager is for unclaimed land. Nobody is searched for: the beasts that live there fight at once. */
const hunt = (p, stake) => launch({ kind: 'duel', teams: [[p.pid], []], stake, wild: true });
function strike(pids, size) {
  const a = AL.of(P(pids[0])), t = a?.target, e = t && WO.empire(t.id);
  if (t && e && !WO.borders(P(pids[0]), e.id)) fail("Not bordering your or your allies' land");
  if (!e) { for (const pid of pids) H.send(pid, { t: 'queue_off', reason: 'The campaign ended before the attack began' }); return null; }
  // A campaign strike fights a garrison, not the target's real base, so it never damages another player's kingdom.
  const lvl = Math.max(1, WO.levelOf(e) * 0.6), room = launch({ kind: 'strike', teams: [pids, []], size, target: { ...t }, struck: e, difficulty: lvl > avg(pids.map((x) => deckLevel(P(x)))) ? 'hard' : 'normal' });
  const b = room.sim.bases[1]; b.flag = WO.flagRef(e); b.name = e.name;
  for (const p of room.sim.players) if (p.team === 1) p.flag = b.flag;
  return room;
}
function tell(x) {
  const same = queue.filter((y) => y.key === x.key && (x.key !== 'duel' || (y.stake.type === x.stake.type && y.stake.mat === x.stake.mat)));
  H.send(x.pid, { t: 'queue', key: x.key, stake: x.stake, count: x.key === 'duel' ? same.length : Math.min(SIZE(x.key), same.length), size: SIZE(x.key), waited: Date.now() - x.at, fallbackIn: Math.max(0, D.MATCH_WAIT_MS - (Date.now() - x.at)), online: H.online.size });
}
function queueTick() {
  const now = Date.now();
  for (const x of [...queue]) {
    if (!queue.includes(x)) continue;
    const g = groupFor(x);
    if (g) start(g);
    else if (now - x.at >= D.MATCH_WAIT_MS) start(x.key === 'duel' ? [x] : queue.filter((y) => y.key === x.key));
    else tell(x);
  }
  for (const c of [...calls.values()]) if (now >= c.until) { if (c.canDecline && !c.accepted) cancelWar(c, 'War challenge expired'); else startWar(c); }
}

/* -------------------------------------------------------------------- war */
const warMax = (e) => {
  const q = P(e.owner), lvl = WO.levelOf(e), set = e.ai || q?.devMode; // a dev account's bottomless stores are not a prize
  // Half of what the defender holds is the most a war can take, so nobody is wiped out in one blow.
  return { land: Math.min(3, WO.landOf(e).length), gems: set ? lvl * 10 : Math.floor((q?.earnedGems || 0) / 2), ...Object.fromEntries(D.MATS.map((m) => [m, set ? lvl * 50 : Math.floor((q?.mats[m] || 0) / 2)])) };
};
function checkWar(p, id) {
  const mine = WO.empireOf(p), e = WO.empire(id) || fail('That Flag no longer exists');
  if (e.id === mine.id || e.id === p.own) fail('You cannot declare war on your own Flag');
  if (!WO.can(p, mine, 'canDeclareWar')) fail('Your rank does not allow that (Declare war)');
  const a = AL.of(p);
  if (a && a.members.some((m) => m.pid === e.owner)) fail('You cannot declare war on a member of your own alliance');
  if (DP.allied(mine, e)) fail('You are allied with this empire. End the alliance before you declare war.');
  if (!WO.borders(p, e.id)) fail("Not bordering your or your allies' land");
  const wait = (e.shields[mine.id] || 0) - Date.now();
  if (wait > 0) fail(`You fought them recently. Try again in ${Math.ceil(wait / 60000)} minutes.`);
  return [mine, e];
}
const warCanDecline = (me, e) => !e.ai && WO.levelOf(me) >= WO.levelOf(e);
const isDefenderMember = (e, pid) => e && !e.ai && (e.owner === pid || e.members.some((m) => m.pid === pid));
function cancelWar(c, reason) {
  calls.delete(c.id);
  const targets = new Set([c.by, ...(c.ok?.[0] || []), ...(c.ok?.[1] || []), ...c.sides[0], ...c.sides[1]]);
  for (const pid of targets) H.send(pid, { t: 'war_off', reason });
}
function startWar(c) {
  calls.delete(c.id);
  const p = P(c.by), e = WO.empire(c.target), stake = c.stake;
  const bad = (reason) => { for (const pid of [...c.sides[0], ...c.sides[1]]) H.send(pid, { t: 'queue_off', reason }); H.send(c.by, { t: 'war_off', reason }); };
  if (!p || !e || inBattle(c.by)) return bad('The war was called off');
  if (!covers(p, stake) || (stake.type === 'land' && WO.landOf(WO.empireOf(p)).length < stake.amount)) return bad('You can no longer cover that wager');
  const owner = P(e.owner);
  if (stake.type !== 'land' && owner && !covers(owner, stake)) stake.amount = Math.min(stake.amount, stake.type === 'gems' ? owner.earnedGems : owner.mats[stake.mat]);
  const free = (pid) => H.online.has(pid) && !inBattle(pid);
  // Whoever is online defends: the owner first, then any member. Otherwise AI fields the owner's real army.
  const lead = e.ai ? null : [e.owner, ...e.members.map((m) => m.pid)].find((pid) => free(pid) && !c.sides[0].includes(pid));
  const teams = [[c.by, ...c.sides[0].filter((x) => x !== c.by && free(x))].slice(0, 2), [...(lead ? [lead] : []), ...c.sides[1].filter((x) => x !== lead && free(x))].slice(0, 2)];
  if (!lead) teams[1] = teams[1].slice(0, 1);
  const size = Math.max(1, teams[0].length, teams[1].length + (lead ? 0 : teams[1].length ? 1 : 0));
  const mine = WO.empireOf(p);
  e.shields[mine.id] = Date.now() + D.WAR_SHIELD_MS;
  const room = launch({ kind: 'war', teams, size, stake, foe: e, attacker: mine.id, defender: e.ai ? null : e.id, difficulty: 'normal' });
  escrow(room, owner ? [c.by, owner.pid] : [c.by]);
  for (const m of e.members) if (!room.seats.some((s) => s.pid === m.pid)) H.send(m.pid, { t: 'war_alert', attacker: mine.name, flag: WO.flagRef(mine), stake, away: true });
  announce(room);
  return room;
}

/* ---------------------------------------------------------------- actions */
const idle = (p) => { WO.ready(p); if (roomOf.has(p.pid)) fail('You are already in a battle'); };
const validBoss = (b) => {
  const d = typeof b === 'string' ? D.bossById(b) : null;
  if (!d || (d.seasonal && d.seasonal > WO.seasonView().n)) fail('Unknown boss');
  return b;
};
function mine(p) {
  const r = rooms.get(roomOf.get(p.pid)) || fail('No battle is running'), i = r.seats.findIndex((s) => s.pid === p.pid);
  if (r.phase !== 'plan' || r.sim.turn !== i) fail('Wait for your turn');
  return [r, i];
}

export const actions = {
  queue(p, { mode, boss, wager }) {
    idle(p);
    let key, stake = { type: 'friendly', amount: 0 };
    if (mode === '1v1') { key = 'duel'; stake = readStake(p, wager); if (stake.type === 'land') return announce(hunt(p, stake)); } else if (mode === '2v2') key = 'allied';
    else if (mode === 'boss') key = 'boss:' + validBoss(boss);
    else if (mode === 'strike') { const a = AL.of(p) || fail('Join an alliance first'); if (!a.target) fail('Your alliance has no target yet'); key = 'strike:' + a.id; } else fail('Unknown mode');
    dequeue(p.pid);
    const x = { pid: p.pid, at: Date.now(), key, stake }; queue.push(x);
    const g = groupFor(x);
    if (g) return start(g);
    tell(x);
    const a = AL.of(p);
    if (mode === 'boss' && Date.now() - (raided.get(p.pid) || 0) > 20000) {
      raided.set(p.pid, Date.now());
      for (const e of DP.helpers(p)) for (const m of e.members) if (m.pid !== p.pid && H.online.has(m.pid) && !inBattle(m.pid)) H.send(m.pid, { t: 'raid_call', from: p.name, flag: WO.flagRef(WO.empireOf(p)), boss });
    }
    if (a && (mode === 'boss' || mode === 'strike') && Date.now() - (called.get(p.pid) || 0) > 20000) {
      called.set(p.pid, Date.now());
      if (mode === 'boss') AL.feed(a, `${p.name} is looking for allies against ${D.bossById(boss).name}`, { raid: boss }); else AL.feed(a, `${p.name} is forming a joint attack on ${a.target.name}`, { war: true });
    }
  },
  queue_cancel(p) { dequeue(p.pid); },
  queue_now(p) { const x = queue.find((y) => y.pid === p.pid) || fail('You are not searching for a match'); start(x.key === 'duel' ? [x] : [x, ...queue.filter((y) => y.key === x.key && y !== x)].slice(0, SIZE(x.key))); },
  practice(p, { mode, difficulty }) {
    idle(p); if (!['1v1', '2v2'].includes(mode) || !Object.hasOwn(D.DIFFICULTY, String(difficulty))) fail('Unknown mode');
    announce(launch({ kind: 'solo', teams: [[p.pid], []], difficulty, size: mode === '2v2' ? 2 : 1 }));
  },
  boss_solo(p, { boss }) { idle(p); announce(launch({ kind: 'boss', boss: validBoss(boss), teams: [[p.pid]] })); },
  strike_solo(p) { idle(p); const a = AL.of(p) || fail('Join an alliance first'); if (!a.target) fail('Your alliance has no target yet'); announce(strike([p.pid], 1)); },

  /* war */
  war_info(p, { id }) { const e = WO.empire(id) || fail('That Flag no longer exists'); let why = ''; try { WO.ready(p); checkWar(p, id); } catch (x) { why = x.message; } return { ...WO.pub(e), max: warMax(e), why, canDecline: warCanDecline(WO.empireOf(p), e) }; },
  war_declare(p, { target, wager, rally }) {
    idle(p); const [me, e] = checkWar(p, target), stake = readStake(p, wager, { war: true }), max = warMax(e)[stake.type === 'mats' ? stake.mat : stake.type];
    if (stake.amount > max) fail(max > 0 ? `${e.name} can only be made to stake ${max}` : `${e.name} has nothing like that to lose. Pick another wager.`);
    const canDecline = warCanDecline(me, e);
    const free = (pid) => H.online.has(pid) && !inBattle(pid);
    if (canDecline && ![e.owner, ...e.members.map((m) => m.pid)].some((pid) => free(pid))) {
      fail('That Flag is offline and cannot accept or decline your challenge right now');
    }
    dequeue(p.pid);
    const c = { id: newId('w_'), by: p.pid, target: e.id, stake, sides: [[p.pid], []], until: Date.now() + RALLY_MS, canDecline, accepted: false };
    if (!rally && !canDecline) { const r = startWar(c); if (!r) fail('The war could not start'); return { started: true, canDecline: false }; }
    calls.set(c.id, c);
    const ring = (q, side) => { const a = q && AL.of(q), f = side ? e : me; return new Set([...(a?.members || []), ...f.members, ...DP.friendsOf(f, side ? me : e).flatMap((x) => x.members)].map((m) => m.pid)); };
    const msg = { t: 'war_call', id: c.id, attacker: me.name, defender: e.name, flagA: WO.flagRef(me), flagD: WO.flagRef(e), stake, left: RALLY_MS, canDecline };
    const A = ring(p, 0), B = ring(P(e.owner), 1);
    for (const pid of A) if (pid !== p.pid && !B.has(pid)) H.send(pid, { ...msg, side: 0 });
    for (const pid of B) if (pid !== p.pid && !A.has(pid)) H.send(pid, { ...msg, side: 1, lead: isDefenderMember(e, pid) });
    c.ok = [A, B]; H.send(p.pid, { ...msg, side: 0, lead: true });
    return { started: false, id: c.id, canDecline };
  },
  war_accept(p, { id }) {
    idle(p); const c = calls.get(String(id)) || fail('That war has already begun');
    if (!c.canDecline) fail('This war does not need acceptance');
    const e = WO.empire(c.target);
    if (!isDefenderMember(e, p.pid)) fail('Only the defending Flag can accept');
    c.accepted = true;
    startWar(c);
    return { accepted: true };
  },
  war_decline(p, { id }) {
    const c = calls.get(String(id)) || fail('That war has already begun');
    if (!c.canDecline) fail('You cannot decline a war from a lower-level Flag');
    const e = WO.empire(c.target);
    if (!isDefenderMember(e, p.pid)) fail('Only the defending Flag can decline');
    cancelWar(c, `${e.name} declined the war`);
    return { declined: true };
  },
  war_join(p, { id }) {
    idle(p); const c = calls.get(String(id)) || fail('That war has already begun');
    const side = c.ok[0].has(p.pid) ? 0 : c.ok[1].has(p.pid) ? 1 : fail('You are not part of this war');
    if (!c.sides[side].includes(p.pid)) { if (c.sides[side].length >= 2) fail('That side is already full'); c.sides[side].push(p.pid); dequeue(p.pid); }
    H.send(c.by, { t: 'war_joined', name: p.name, side });
    if (!c.canDecline && c.sides[0].length >= 2 && (c.sides[1].length >= 2 || WO.empire(c.target)?.ai)) startWar(c);
  },
  war_now(p, { id }) {
    const c = calls.get(String(id));
    if (!c || c.by !== p.pid) fail('No war call is waiting');
    if (c.canDecline && !c.accepted) fail('Waiting for the defender to accept or decline');
    startWar(c);
  },

  /* One of these is a whole turn: it happens at once, and the turn passes to the next seat. */
  deploy(p, { unit, c, r }) { const [room, i] = mine(p), e = room.sim.deploy(i, String(unit), Number(c), Number(r)); if (e) fail(e); finishTurn(room, 'deploy'); },
  unit_action(p, { id, kind, targetId, c, r }) { const [room, i] = mine(p), e = room.sim.command(i, { id, kind, targetId, c, r }); if (e) fail(e); finishTurn(room, kind); },
  craft(p, { kind, c, r }) {
    const [room, i] = mine(p), e = room.sim.canCraft(i, String(kind), Number(c), Number(r)); if (e) fail(e);
    const cost = D.STRUCTURES[kind].cost;
    for (const [k, n] of Object.entries(cost)) if (p.mats[k] < n) fail(`You need ${n - p.mats[k]} more ${D.MAT_NAMES[k]}`);
    for (const [k, n] of Object.entries(cost)) WO.spend(p, k, n);
    const s = room.sim.build(i, kind, Number(c), Number(r));
    H.changed(p); finishTurn(room, 'craft'); return { id: s.id };
  },
  end_turn(p) { const [room] = mine(p); finishTurn(room, 'pass'); },
  live_battles: () => ({ battles: liveBattles() }),
  spectate(p, { room: id }) {
    if (inBattle(p.pid)) fail('Finish your current battle before spectating');
    const r = rooms.get(String(id)) || fail('That battle is no longer active');
    if (r.sim.over) fail('That battle has already ended');
    dropSpectator(p.pid);
    r.spectators.add(p.pid);
    sendStart(r, p.pid, { spectator: true });
    return { ok: true, room: r.id, location: r.location };
  },
  spectate_leave(p) { dropSpectator(p.pid); return { ok: true }; },
  join_help(p, { room: id }) {
    const r = rooms.get(String(id)) || fail('That battle is no longer active');
    const check = canHelpTeam(p, r);
    if (check.team < 0) fail(check.reason);
    dropSpectator(p.pid);
    const hp = human(p, check.team);
    const seat = r.sim.addHelper(hp);
    r.seats.push({ pid: p.pid, lostAt: 0, left: false, helper: true });
    roomOf.set(p.pid, r.id);
    r.human = true;
    const players = r.sim.players.map((x, i) => ({ seat: i, name: x.name, team: x.team, ai: !x.pid, pid: x.pid, flag: x.flag, helper: !!x.helper }));
    cast(r, { t: 'helper_joined', seat, team: check.team, name: hp.name, players, st: r.sim.state() });
    H.changed(p);
    sendStart(r, p.pid);
    broadcastBattles();
    return { ok: true, room: r.id, seat, team: check.team };
  },
  surrender(p) {
    const r = rooms.get(roomOf.get(p.pid)) || fail('No battle is running'), i = r.seats.findIndex((s) => s.pid === p.pid), team = r.sim.players[i].team;
    const others = r.seats.some((s, j) => j !== i && s.pid && !s.left && r.sim.players[j].team === team);
    if (others || r.seats[i].helper) { finishSeat(r, i, { winner: 1 - team, reason: 'surrender', surrendered: true }); return; } // an ally fights on with AI in the empty seat
    r.sim.finish(1 - team, 'surrender'); r.phase = 'plan'; settle(r);
  },
};
const called = new Map(), raided = new Map();

/* ------------------------------------------------------------- connections */
export function connected(p) {
  const r = rooms.get(roomOf.get(p.pid)); if (!r) return;
  r.seats.find((s) => s.pid === p.pid).lostAt = 0; sendStart(r, p.pid);
}
export function disconnected(pid) { dequeue(pid); dropSpectator(pid); const r = rooms.get(roomOf.get(pid)); if (r) r.seats.find((s) => s.pid === pid).lostAt = Date.now(); }

export function init(hooks) {
  H = hooks; WO.setBattlesProvider(liveBattles); refundAll();
  setInterval(() => {
    const now = Date.now();
    for (const r of [...rooms.values()]) {
      try { roomTick(r, now); } catch (e) {
        console.error('[room]', e);
        for (const x of data().escrow[r.id] || []) move(P(x.pid), x, x.amount); delete data().escrow[r.id];
        for (const s of r.seats) if (s.pid) { roomOf.delete(s.pid); H.send(s.pid, { t: 'match_abort', reason: 'The battle hit an error and was closed. Stakes were returned.' }); }
        rooms.delete(r.id);
      }
    }
  }, FAST ? 10 : 100).unref();
  setInterval(() => { try { queueTick(); } catch (e) { console.error('[queue]', e); } }, FAST ? 100 : 1000).unref();
}
