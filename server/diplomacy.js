// Pacts between two empires: requests with an inbox, AI warlords that answer for themselves, and the list of allies.
// Everything is stored in db.json: requests in `allyRequests`, and each empire keeps its `allies` by id.
import * as D from '../public/shared/data.js';
import { data, saveSoon, newId } from './db.js';
import { GameError } from './game.js';
import * as WO from './world.js';

const fail = (m) => { throw new GameError(m); };
const KEEP = 400, BOX = 30;
let H = { send() {}, online: new Set(), changed() {} };
export function init(h) {
  H = h; data().allyRequests ||= {};
  for (const e of Object.values(data().empires)) e.allies = (e.allies || []).filter((id) => WO.empire(id)?.allies?.includes(e.id) ?? false);
  setInterval(sweep, 60000).unref(); sweep();
}
const all = () => Object.values(data().allyRequests);

/* ---------------------------------------------------------------- lookups */
export const allied = (a, b) => !!(a && b && a.allies?.includes(b.id));
/** Empires sworn to `e` that can act right now. Those sworn to both sides of a fight stay out of it. */
export const friendsOf = (e, foe = null) => (e?.allies || []).map(WO.empire).filter((x) => x && !(foe && (x.id === foe.id || allied(x, foe))) && (x.ai || data().players[x.owner]?.empire === x.id));
export const helpers = (p, foe = null) => friendsOf(WO.empireOf(p), foe);
export const allies = (p) => (WO.empireOf(p)?.allies || []).map(WO.empire).filter(Boolean).map(WO.pub);
const speaks = (p, e) => !!e && WO.can(p, e, 'canDeclareWar');
/** Everyone who speaks for an empire: its owner first, and members trusted with war. */
const voices = (e) => e.members.map((m) => data().players[m.pid]).filter((q) => q && q.empire === e.id && speaks(q, e));

/** Requests to and from the player's empire, newest first. */
export function inbox(p) {
  const e = WO.empireOf(p); if (!speaks(p, e)) return [];
  return all().filter((r) => r.to === e.id || r.from === e.id).sort((a, b) => b.at - a.at).slice(0, BOX).map((r) => {
    const mine = r.from === e.id, o = WO.empire(mine ? r.to : r.from);
    return o && { id: r.id, out: mine, status: r.status, at: r.at, reply: r.reply || null, by: r.byName, unread: mine ? r.status !== 'pending' && !r.seen : r.status === 'pending', flag: WO.flagRef(o), home: o.home, level: WO.levelOf(o), ai: !!o.ai, owner: data().players[o.owner]?.name || null };
  }).filter(Boolean);
}

/* ---------------------------------------------------------------- changes */
const tell = (e, msg) => { for (const q of voices(e)) H.send(q.pid, msg); };
const fresh = (...es) => { for (const e of es) if (!e.ai) WO.touch(e); WO.mapDirty(); saveSoon(); };
function swear(a, b) {
  a.allies = [...new Set([...(a.allies || []), b.id])]; b.allies = [...new Set([...(b.allies || []), a.id])];
  WO.note(a, `Sworn allies with ${b.name}`); WO.note(b, `Sworn allies with ${a.name}`);
}
const full = (e) => (e.allies || []).length >= D.ALLY_MAX;
const close = (r, status, reply = null) => { r.status = status; r.reply = reply; r.doneAt = Date.now(); };
/** An AI warlord remembers who attacked it. */
export function grudge(e, by) { const g = ((e.grudges ||= {})[by.id] ||= { wars: 0, broken: 0 }); g.wars++; }

const YES = ['Your banner is welcome beside ours.', 'Agreed. Light a beacon and we will march.', 'Strong neighbours make quiet borders. We accept.'];
/** The warlord's answer: [accepted, short reply]. The same situation always gets the same answer. */
function decide(ai, me) {
  const mine = WO.levelOf(me), theirs = WO.levelOf(ai), g = ai.grudges?.[me.id] || {};
  if (full(ai)) return [false, 'We have sworn all the oaths we can keep.'];
  if (D.allyScore({ mine, theirs, ...g }) >= D.ALLY_ACCEPT) return [true, YES[(mine + theirs) % YES.length]];
  if (g.broken) return [false, 'You broke your word once. Once was enough.'];
  if (g.wars) return [false, 'Our walls still carry the marks of your last visit.'];
  return [false, `Come back when your Flag is stronger. We do not ride with level ${mine} banners.`];
}
/** What a warlord says when somebody writes to it in Global chat. */
export function chatLine(ai, me) {
  if (allied(ai, me)) return pick(['Our scouts are at your service, ally.', 'Call, and we will answer. That was the oath.'], me);
  const [yes] = decide(ai, me);
  return yes ? pick(['We have watched your banner. Send an envoy and we will listen.', 'You have our ear. Ask for an alliance.'], me) : ai.grudges?.[me.id] ? 'We have nothing to say to the one who attacked us.' : pick(['Small banners should speak softly.', 'Win a few more battles, then write again.'], me);
}
const pick = (a, e) => a[WO.levelOf(e) % a.length];

function sweep() {
  const now = Date.now(), R = data().allyRequests; let n = 0;
  for (const r of all()) if (r.status === 'pending' && now - r.at > D.ALLY_EXPIRE_MS) { close(r, 'expired'); n++; }
  const old = all().filter((r) => r.status !== 'pending').sort((a, b) => b.at - a.at).slice(KEEP); for (const r of old) { delete R[r.id]; n++; }
  if (n) saveSoon();
}

/* ---------------------------------------------------------------- actions */
function speaker(p) { WO.ready(p); const e = WO.empireOf(p); if (!speaks(p, e)) fail('Your rank does not allow speaking for this Flag'); return e; }
const find = (id) => (Object.hasOwn(data().allyRequests, String(id)) ? data().allyRequests[id] : fail('That request no longer exists'));

export const actions = {
  ally_request(p, { id }) {
    const me = speaker(p), e = WO.empire(id) || fail('That Flag no longer exists'), now = Date.now();
    if (e.id === me.id || e.id === p.own) fail('You cannot ally with your own Flag');
    if (allied(me, e)) fail(`${e.name} is already your ally`);
    if (full(me)) fail(`You can hold ${D.ALLY_MAX} alliances at once`);
    const between = all().filter((r) => (r.from === me.id && r.to === e.id) || (r.from === e.id && r.to === me.id)), theirs = between.find((r) => r.status === 'pending' && r.from === e.id);
    if (theirs) return actions.ally_answer(p, { id: theirs.id, yes: true }); // they asked first
    if (between.some((r) => r.status === 'pending')) fail('Your request is still waiting for an answer');
    const last = Math.max(0, ...between.filter((r) => r.from === me.id && r.status === 'declined').map((r) => r.doneAt)), wait = last + D.ALLY_RETRY_MS - now;
    if (wait > 0) fail(`They declined recently. Ask again in ${Math.ceil(wait / 60000)} minutes.`);
    if (all().filter((r) => r.from === me.id && r.status === 'pending').length >= D.ALLY_PENDING_MAX) fail('Too many requests are waiting for an answer');
    const owner = data().players[e.owner];
    if (!e.ai && (!owner || owner.empire !== e.id)) fail(`${e.name} is fighting under another Flag right now`);
    if (owner?.blocked.includes(p.pid)) fail(`${e.name} is not taking requests right now`);
    const rid = newId('q_'), r = (data().allyRequests[rid] = { id: rid, from: me.id, to: e.id, by: p.pid, byName: p.name, at: now, status: 'pending', reply: null, seen: false });
    if (e.ai) {
      const [yes, reply] = decide(e, me); close(r, yes ? 'accepted' : 'declined', reply); r.seen = true; if (yes) swear(me, e);
      fresh(me); return { id: r.id, status: r.status, reply, name: e.name };
    }
    fresh(me, e); tell(e, { t: 'ally_request', id: r.id, from: me.name, by: p.name, flag: WO.flagRef(me) });
    return { id: r.id, status: 'pending', name: e.name };
  },
  ally_answer(p, { id, yes }) {
    const me = speaker(p), r = find(id), e = WO.empire(r.from);
    if (r.to !== me.id) fail('That request was not sent to you');
    if (r.status !== 'pending') fail('That request was already answered');
    if (yes && full(me)) fail(`You can hold ${D.ALLY_MAX} alliances at once`);
    if (yes && full(e)) fail(`${e.name} cannot take on another ally`);
    close(r, yes ? 'accepted' : 'declined', yes ? `${me.name} accepted your alliance.` : `${me.name} declined your alliance.`);
    if (yes) swear(me, e);
    fresh(me, e); tell(e, { t: 'ally_reply', from: me.name, yes: !!yes, flag: WO.flagRef(me) });
    return { id: r.id, status: r.status, name: e.name };
  },
  ally_cancel(p, { id }) {
    const me = speaker(p), r = find(id);
    if (r.from !== me.id || r.status !== 'pending') fail('That request is not waiting any more');
    close(r, 'cancelled'); r.seen = true; fresh(me, WO.empire(r.to));
  },
  ally_break(p, { id }) {
    const me = speaker(p), e = WO.empire(id);
    if (!allied(me, e)) fail('That empire is not your ally');
    me.allies = me.allies.filter((x) => x !== e.id); e.allies = e.allies.filter((x) => x !== me.id);
    if (e.ai) { const g = ((e.grudges ||= {})[me.id] ||= { wars: 0, broken: 0 }); g.broken++; }
    WO.note(me, `The alliance with ${e.name} has ended`); WO.note(e, `The alliance with ${me.name} has ended`);
    fresh(me, e); tell(e, { t: 'ally_ended', from: me.name });
  },
  /** Opening the inbox marks answers as read. Waiting requests stay marked until they are answered. */
  inbox_read(p) { const e = WO.empireOf(p); if (speaks(p, e)) for (const r of all()) if (r.from === e.id && r.status !== 'pending') r.seen = true; },
};
