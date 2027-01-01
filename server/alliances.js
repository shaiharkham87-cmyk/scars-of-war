// Alliances: membership, the shared feed, reinforcements, and a campaign against one Alliance Target.
import * as D from '../public/shared/data.js';
import { data, saveSoon, newId, nameBlocked } from './db.js';
import { GameError, cleanText, mask, card, grant, track } from './game.js';
import * as WO from './world.js';
import * as DP from './diplomacy.js';

const fail = (m) => { throw new GameError(m); };
const CHAT_MAX = 80, RALLY_MS = 10 * 60 * 1000;

const ALLIES = [
  { id: 'a_lantern', name: 'Lanternwatch Compact', tag: 'LNTN', emblem: 'flame', color: '#b5822b', desc: 'A friendly garrison that keeps the lights on for new commanders.',
    bots: [['Marshal Edda Voss', 420], ['Corin Lampwright', 260], ['Tamsin Reed', 180], ['Old Bartholem', 120]] },
  { id: 'a_river', name: 'Riverbound Accord', tag: 'RVBD', emblem: 'moon', color: '#2f5fd0', desc: 'Bridge-builders and boatmen. Patient in defence, quick to answer a horn.',
    bots: [['Admiral Joss Merrin', 760], ['Sefa Lowwater', 510], ['Ulric Bridgeward', 330], ['Pia Netmaker', 210]] },
  { id: 'a_stag', name: 'Stagheart Dominion', tag: 'STAG', emblem: 'tree', color: '#2f8f5b', desc: 'Forest legions that march for war. Expect long campaigns.',
    bots: [['High Ranger Ilse Thorn', 1500], ['Bram Oakhand', 940], ['Kestra Vale', 620], ['Fenn the Younger', 400]] },
];
export function ensureBuiltins() {
  const db = data();
  for (const a of Object.values(db.alliances)) if (a.target && !a.target.flag) a.target = null; // targets from version 1 no longer exist on the map
  for (const a of ALLIES) db.alliances[a.id] ??= {
    id: a.id, name: a.name, tag: a.tag, emblem: a.emblem, color: a.color, desc: a.desc, ai: true, created: Date.now(), members: [], chat: [], target: null, warWins: 0,
  };
}
const botsOf = (a) => (ALLIES.find((x) => x.id === a.id)?.bots || []).map(([name, size], i) => ({
  pid: `${a.id}_${i}`, ai: true, name, size, power: Math.round(size * 1.6), role: i === 0 ? 'Leader' : i === 1 ? 'Officer' : 'Member', online: (Math.floor(Date.now() / 900000) + i) % 3 !== 0 || i === 0,
}));

let hooks = { send() {}, online: new Set(), notify() {} };
export const init = (h) => { hooks = h; ensureBuiltins(); setInterval(botLife, 45000).unref(); };

export const of = (p) => (p.alliance ? data().alliances[p.alliance] || null : null);
const roleOf = (a, pid) => a.members.find((m) => m.pid === pid)?.role;

export function view(a) {
  if (!a) return null;
  const P = data().players;
  const members = [...botsOf(a), ...a.members.filter((m) => P[m.pid]).map((m) => ({ ...card(P[m.pid]), role: m.role, online: hooks.online.has(m.pid) }))]
    .sort((x, y) => y.size - x.size);
  let target = null;
  if (a.target) {
    const t = a.target;
    target = { ...t, contrib: Object.entries(t.contrib).map(([pid, v]) => ({ pid, name: P[pid]?.name || botsOf(a).find((b) => b.pid === pid)?.name || 'Former member', dmg: v })).sort((x, y) => y.dmg - x.dmg), rally: rally(a) };
  }
  return { id: a.id, name: a.name, tag: a.tag, emblem: a.emblem, color: a.color, desc: a.desc, ai: !!a.ai, members, chat: a.chat, target, warWins: a.warWins, size: members.reduce((s, m) => s + m.size, 0) };
}
export const list = () => Object.values(data().alliances).map((a) => { const v = view(a); return { id: v.id, name: v.name, tag: v.tag, emblem: v.emblem, color: v.color, desc: v.desc, ai: v.ai, count: v.members.length, size: v.size, warWins: v.warWins }; }).sort((x, y) => y.size - x.size);

const everyone = (a, msg) => { for (const m of a.members) hooks.send(m.pid, msg); };
export const push = (a) => everyone(a, { t: 'alliance', alliance: view(a) });
export function post(a, m) {
  const msg = { id: newId('m'), at: Date.now(), ...m };
  a.chat.push(msg);
  if (a.chat.length > CHAT_MAX) a.chat.splice(0, a.chat.length - CHAT_MAX);
  everyone(a, { t: 'chat', msg: { ...msg, ch: 'alliance' } });
  saveSoon();
}
export const feed = (a, text, extra = {}) => post(a, { sys: true, text, ...extra });

function join(p, a, role = 'Member') {
  a.members.push({ pid: p.pid, role }); p.alliance = a.id;
  if (!p.stats.allianceJoined) track(p, 'allianceJoined');
  feed(a, `${p.name} joined the alliance`); push(a);
}
function leave(p, a, why) {
  const was = roleOf(a, p.pid);
  a.members = a.members.filter((m) => m.pid !== p.pid); p.alliance = null;
  if (!a.ai && !a.members.length) { delete data().alliances[a.id]; return; }
  if (was === 'Leader' && !a.ai) { const n = a.members.find((m) => m.role === 'Officer') || a.members[0]; n.role = 'Leader'; }
  feed(a, `${p.name} ${why}`); push(a);
}
const need = (p) => of(p) || fail('Join an alliance first');
const canLead = (p, a) => a.ai || ['Leader', 'Officer'].includes(roleOf(a, p.pid));

/* ------------------------------------------------------------------- war */
/** A campaign target is any empire: an AI warlord or another player's Flag. */
export function targetInfo(id) {
  const e = typeof id === 'string' ? WO.empire(id) : null;
  return e && { ...WO.pub(e), size: WO.levelOf(e) };
}
export function rivals(p) {
  const a = of(p), mine = new Set([...(a?.members.map((m) => m.pid) || []), p.pid]);
  return WO.topFlags(200, true).filter((e) => !mine.has(e.ownerPid) && !DP.allied(WO.empireOf(p), e)).slice(0, 30);
}
/**
 * The strongest soldier an ally can send. Helpers are alliance members (or an AI captain) and allied empires, strongest first;
 * `turn` takes the next helper in line, `foe` keeps out empires sworn to both sides, and `pacts` asks allied empires only.
 */
export function reinforcement(p, skip = [], { foe = null, turn = 0, pacts = false } = {}) {
  const a = pacts ? null : of(p), P = data().players, out = (x) => x && x.pid !== p.pid && !skip.includes(x.pid), friends = DP.helpers(p, foe);
  const people = [...new Set([...(a?.members || []), ...friends.flatMap((e) => e.members)].map((m) => P[m.pid]))].filter(out).sort((x, y) => D.armyPower(y) - D.armyPower(x)), line = people.map((q) => () => fromPlayer(q));
  const captain = a && !a.members.some((m) => out(P[m.pid])) && botsOf(a)[0];
  if (captain) line.push(() => ({ unit: 'vowblade', lvl: Math.max(1, Math.round(avgLevel(p))), from: captain.name }));
  for (const e of friends) if (e.ai) line.push(() => ({ unit: ['vowblade', 'gatewarden', 'ironbriar', 'duskblade', 'ballista', 'galewright', 'sunlance'][Math.min(7, e.base.tier) - 1], lvl: Math.max(1, Math.min(D.MAX_UNIT_LEVEL, Math.round(Math.min(WO.levelOf(e) * 0.6, avgLevel(p) + 2)))), from: e.name }));
  return line.length ? line[turn % line.length]() : null;
}
function fromPlayer(q) { const unit = [...q.deck].sort((x, y) => D.soldierPower(y, q.units[y].lvl) - D.soldierPower(x, q.units[x].lvl))[0]; return { unit, lvl: q.units[unit].lvl, from: q.name }; }
const avgLevel = (p) => D.deckLevel(p.deck.map((id) => p.units[id].lvl));
const rally = (a) => { const t = a.target; return t ? Math.min(5, new Set((t.attacks || []).filter((x) => Date.now() - x.at < RALLY_MS).map((x) => x.pid)).size) : 0; };

/** Record a war battle. Returns the damage dealt, and resolves the war if the target falls. */
export function warHit(p, targetId, { win, progress }) {
  const a = of(p);
  track(p, 'warAttacks');
  if (!a?.target || a.target.id !== targetId) return { dmg: 0 };
  const bonus = rally(a) * 0.1;
  const dmg = Math.round((40 + (win ? 240 : 0) + 160 * progress + Math.min(400, D.armyPower(p) * 0.08)) * (1 + bonus));
  hit(a, p.pid, p.name, dmg, win);
  return { dmg, bonus: Math.round(bonus * 100) };
}
function hit(a, pid, name, dmg, win) {
  const t = a.target;
  t.hp = Math.max(0, t.hp - dmg);
  t.contrib[pid] = (t.contrib[pid] || 0) + dmg;
  t.attacks = [...(t.attacks || []).filter((x) => Date.now() - x.at < RALLY_MS), { pid, at: Date.now() }];
  feed(a, `${name} ${win ? 'broke through' : 'raided'} ${t.name}: ${dmg.toLocaleString('en-US')} war damage`);
  if (t.hp <= 0) {
    a.warWins++;
    const scale = t.max / 1500;
    for (const m of a.members) {
      const q = data().players[m.pid], share = t.contrib[m.pid];
      if (!q || !share) continue;
      const k = 0.6 + Math.min(0.9, share / t.max);
      const reward = grant(q, { gold: Math.round(900 * scale * k), gems: Math.round(35 * scale * k), shards: Math.round(70 * scale * k), recruits: Math.round(70 * scale * k) });
      track(q, 'warWon'); const e = WO.empireOf(q); if (e) e.xp += 40;
      hooks.notify(q, { t: 'war_won', target: t.name, reward });
    }
    a.target = null;
    feed(a, `${t.name} has fallen! War spoils were paid to everyone who fought.`);
  }
  push(a); saveSoon();
}

// Allied AI captains in the built-in alliances chat a little and help with the war while players are around.
const LINES = ['Scouts are back. The causeways are clear.', 'Who needs an ally for a boss raid?', 'Fresh recruits drilling in the yard.', 'Check the weather before you pick a deck.', 'Repair your walls before you wager land.', 'A bridge in lane five wins more wars than a cannon.'];
function botLife() {
  for (const a of Object.values(data().alliances)) {
    if (!a.ai || !a.members.some((m) => hooks.online.has(m.pid))) continue;
    const b = botsOf(a)[(Math.random() * 4) | 0];
    if (a.target && Math.random() < 0.3) hit(a, b.pid, b.name, Math.round(30 + b.size * 0.05), false);
    else if (Math.random() < 0.15) post(a, { pid: b.pid, name: b.name, text: LINES[(Math.random() * LINES.length) | 0] });
  }
}

/* --------------------------------------------------------------- actions */
export const actions = {
  al_list: () => ({ list: list() }),
  al_rivals: (p) => ({ rivals: rivals(p) }),
  al_create(p, { name, tag, emblem, color, desc }) {
    if (of(p)) fail('Leave your current alliance first');
    const n = cleanText(name, 24), t = cleanText(tag, 5).toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (n.length < 3) fail('Alliance name needs at least 3 characters');
    if (nameBlocked(n) || nameBlocked(t)) fail('That name or tag contains a blocked word');
    if (t.length < 2) fail('Tag needs 2 to 5 letters or numbers');
    const all = Object.values(data().alliances);
    if (all.some((a) => a.name.toLowerCase() === n.toLowerCase())) fail('That alliance name is taken');
    if (all.some((a) => a.tag === t)) fail('That tag is taken');
    if (p.gold < D.ALLIANCE_COST) fail(`Founding an alliance costs ${D.ALLIANCE_COST} Gold`);
    WO.spend(p, 'gold', D.ALLIANCE_COST);
    const a = { id: newId('a_'), name: n, tag: t, emblem: D.EMBLEMS.includes(emblem) ? emblem : 'tower', color: D.ALLIANCE_COLORS.includes(color) ? color : D.ALLIANCE_COLORS[0], desc: mask(cleanText(desc, 100)) || 'A new oath, freshly sworn.', created: Date.now(), members: [], chat: [], target: null, warWins: 0 };
    data().alliances[a.id] = a;
    join(p, a, 'Leader');
    return { id: a.id };
  },
  al_join(p, { id }) {
    if (of(p)) fail('Leave your current alliance first');
    const a = Object.prototype.hasOwnProperty.call(data().alliances, String(id)) ? data().alliances[id] : fail('That alliance no longer exists');
    if (a.members.length >= D.ALLIANCE_MAX) fail('That alliance is full');
    join(p, a);
    return { id: a.id };
  },
  al_leave(p) { leave(p, need(p), 'left the alliance'); },
  al_role(p, { pid, role }) {
    const a = need(p), m = a.members.find((x) => x.pid === pid);
    if (roleOf(a, p.pid) !== 'Leader') fail('Only the leader can change roles');
    if (!m || pid === p.pid || !['Officer', 'Member'].includes(role)) fail('Cannot change that role');
    m.role = role; feed(a, `${data().players[pid].name} is now ${role === 'Officer' ? 'an Officer' : 'a Member'}`); push(a);
  },
  al_kick(p, { pid }) {
    const a = need(p), q = data().players[pid];
    if (roleOf(a, p.pid) !== 'Leader') fail('Only the leader can remove members');
    if (!q || pid === p.pid || !a.members.some((m) => m.pid === pid)) fail('Cannot remove that member');
    leave(q, a, 'was removed from the alliance');
    hooks.notify(q, { t: 'alliance', alliance: null });
  },
  al_target(p, { id }) {
    const a = need(p), t = typeof id === 'string' ? targetInfo(id) : null;
    if (!canLead(p, a)) fail('Only the leader or an officer can choose the target');
    if (a.target) fail(`The campaign against ${a.target.name} is still running`);
    if (!t || a.members.some((m) => m.pid === t.ownerPid)) fail('That rival cannot be targeted');
    if (DP.allied(WO.empireOf(p), t)) fail(`${t.name} is your ally`);
    if (!WO.borders(p, id)) fail("Not bordering your or your allies' land");
    const hp = Math.round(Math.min(12000, 900 + t.level * 300));
    a.target = { id, name: t.name, ai: !!t.ai, tier: t.tier, flag: WO.flagRef(WO.empire(id)), level: t.level, hp, max: hp, contrib: {}, attacks: [], at: Date.now() };
    feed(a, `${p.name} opened a campaign against ${t.name}`); push(a);
  },
  al_endwar(p) {
    const a = need(p);
    if (!canLead(p, a)) fail('Only the leader or an officer can call off a war');
    if (!a.target) fail('No war is running');
    feed(a, `${p.name} called off the war against ${a.target.name}`); a.target = null; push(a);
  },
};
