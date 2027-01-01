// Chat: Global, Match, and Alliance / Flag channels with filtering, rate limits, blocking, and reports.
import { data, newId, censor, report, saveSoon } from './db.js';
import { GameError, cleanText } from './game.js';
import * as AL from './alliances.js';
import * as WO from './world.js';
import * as DP from './diplomacy.js';

const fail = (m) => { throw new GameError(m); };
const KEEP = 60, LIMIT = 5, WINDOW = 8000;
const global = [], recent = new Map(), log = new Map(); // `log` lets a report quote the real message, not what the reporter claims
let H = { send() {}, online: new Set(), mates: () => null };
export const init = (h) => { H = h; };

function audience(p, ch) {
  if (ch === 'global') return H.online;
  if (ch === 'match') return H.mates(p.pid) || fail('You are not in a battle right now');
  const a = AL.of(p), e = WO.empireOf(p), set = new Set([...(a?.members || []), ...(e?.members || [])].map((m) => m.pid));
  if (!a && (e?.members.length || 0) < 2) fail('Join an alliance or a shared Flag first');
  return set;
}
const hides = (pid, from) => data().players[pid]?.blocked?.includes(from);

/** Messages the player should see when they connect. */
export function history(p) {
  const a = AL.of(p), e = WO.empireOf(p);
  const team = [...(a?.chat || []), ...(e?.chat || [])].sort((x, y) => x.at - y.at).slice(-KEEP);
  const seen = (m) => !m.pid || !p.blocked.includes(m.pid);
  return { global: global.filter(seen), alliance: team.filter(seen).map((m) => ({ ...m, ch: 'alliance' })), match: [] };
}

/** A message that opens with "@" and a warlord's name gets a short answer from that AI empire. */
function answer(p, text) {
  const me = WO.empireOf(p), ai = Object.values(data().empires).find((e) => e.ai && text.startsWith(e.name.toLowerCase())); if (!ai) return;
  setTimeout(() => {
    const msg = { id: newId('m_'), ch: 'global', pid: ai.id, name: ai.name, flag: WO.flagRef(ai), text: `@${p.name} ${DP.chatLine(ai, me)}`, filtered: false, at: Date.now() };
    global.push(msg); if (global.length > KEEP) global.shift();
    for (const pid of H.online) if (!hides(pid, p.pid)) H.send(pid, { t: 'chat', msg });
  }, 900).unref();
}

export const actions = {
  chat(p, { ch, text }) {
    if (!p.setup) fail('Raise your flag first');
    if (!['global', 'match', 'alliance'].includes(ch)) fail('Unknown channel');
    const clean = cleanText(text, 200), s = censor(clean);
    if (!s) fail('Write a message first');
    const to = audience(p, ch), now = Date.now(), r = (recent.get(p.pid) || []).filter((t) => now - t < WINDOW);
    if (r.length >= LIMIT) fail(`Slow down. You can send ${LIMIT} messages every ${WINDOW / 1000} seconds.`);
    recent.set(p.pid, [...r, now]);
    const msg = { id: newId('m_'), ch, pid: p.pid, name: p.name, flag: WO.flagRef(WO.empireOf(p)), text: s, filtered: s !== clean, at: now };
    log.set(msg.id, msg); if (log.size > 600) log.delete(log.keys().next().value);
    if (ch === 'global') { global.push(msg); if (global.length > KEEP) global.shift(); }
    if (ch === 'alliance') { const a = AL.of(p), home = a || WO.empireOf(p); home.chat ||= []; home.chat.push(msg); if (home.chat.length > 80) home.chat.splice(0, home.chat.length - 80); saveSoon(); }
    for (const pid of to) if (!hides(pid, p.pid)) H.send(pid, { t: 'chat', msg });
    if (ch === 'global' && s.startsWith('@')) answer(p, s.slice(1).toLowerCase());
    return { id: msg.id };
  },
  chat_block(p, { pid, on = true }) {
    if (pid === p.pid || !Object.hasOwn(data().players, String(pid))) fail('That player cannot be blocked');
    p.blocked = p.blocked.filter((x) => x !== pid);
    if (on) p.blocked = [...p.blocked, pid].slice(-200);
    return { blocked: !!on };
  },
  chat_report(p, { id, reason }) {
    const stored = [...(AL.of(p)?.chat || []), ...(WO.empireOf(p)?.chat || [])], m = log.get(String(id)) || global.find((x) => x.id === id) || stored.find((x) => x.id === id && x.pid);
    if (!m) fail('That message is too old to report');
    if (m.pid === p.pid) fail('You cannot report your own message');
    // The filter already dealt with this one, so nothing is held against the sender. (Messages saved by older versions have no flag.)
    if (m.filtered ?? m.text.includes('####')) fail('That was already filtered.');
    report({ kind: 'chat', by: p.pid, byName: p.name, target: m.pid, targetName: m.name, channel: m.ch || 'alliance', text: m.text, sentAt: new Date(m.at).toISOString(), reason: cleanText(reason, 200) || 'Inappropriate message' });
  },
};
setInterval(() => { const now = Date.now(); for (const [k, v] of recent) if (now - v.at(-1) > WINDOW) recent.delete(k); }, 60000).unref();
