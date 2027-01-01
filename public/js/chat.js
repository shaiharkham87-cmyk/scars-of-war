// Collapsible chat window: Global, Match, and Alliance / Flag channels.
import { $, $$, esc, icon, toast, modalOpen } from './ui.js';
import { act } from './net.js';
import { flagEl } from './flags.js';
import * as D from '../shared/data.js';

const CH = { global: 'Global', match: 'Match', alliance: 'Alliance / Flag' };
const C = { open: false, ch: 'global', log: { global: [], match: [], alliance: [] }, unread: { global: 0, match: 0, alliance: 0 }, me: null, blocked: new Set() };
const time = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const fresh = (t) => Date.now() - t < 60000;

function line(m) {
  if (m.sys) return `<li class="sys"><span>${esc(m.text)}</span>${m.raid && D.bossById(m.raid) && fresh(m.at) ? `<button class="btn sm crimson" data-act="bossally" data-id="${esc(m.raid)}">Join raid</button>` : m.war && fresh(m.at) ? '<button class="btn sm crimson" data-act="strikejoint">Join attack</button>' : ''}<time>${time(m.at)}</time></li>`;
  const mine = m.pid === C.me, real = String(m.pid).startsWith('p_');
  return `<li class="${mine ? 'me' : ''}" data-mid="${esc(m.id)}"><div class="chd">${flagEl(m.flag)}<b>${esc(m.name)}</b><time>${time(m.at)}</time></div><div class="bub">${esc(m.text)}</div>${!mine && real ? `<div class="cact"><button data-chat="block" data-pid="${esc(m.pid)}" title="Block ${esc(m.name)}" aria-label="Block ${esc(m.name)}">${icon('block')}</button><button data-chat="report" data-id="${esc(m.id)}" title="Report message" aria-label="Report message">${icon('report')}</button></div>` : ''}</li>`;
}
const visible = (ch) => C.log[ch].filter((m) => !m.pid || !C.blocked.has(m.pid));
function list() { const u = $('#chat-log'); if (!u) return; u.innerHTML = visible(C.ch).map(line).join('') || `<li class="empty">${{ global: 'No messages yet. Say hello to everyone online.', match: 'Chat with your opponent and allies during a battle.', alliance: 'Join an alliance or a shared Flag to chat with your team.' }[C.ch]}</li>`; u.scrollTop = u.scrollHeight; }
function tabs() { const n = Object.values(C.unread).reduce((a, b) => a + b, 0), b = $('#chat-n'); b.textContent = n > 99 ? '99+' : n; b.hidden = !n; const t = $('#chat-tabs'); if (t) t.innerHTML = Object.entries(CH).map(([k, l]) => `<button role="tab" aria-selected="${k === C.ch}" data-chat="tab" data-ch="${k}">${l}${C.unread[k] ? `<span class="dot">${C.unread[k]}</span>` : ''}</button>`).join(''); }
export function openChat(on = !C.open, ch, text) { C.open = on; if (ch) C.ch = ch; $('#chatbox').classList.toggle('open', on); $('#chat-win').hidden = !on; $('#chat-btn').setAttribute('aria-expanded', on); if (on) { C.unread[C.ch] = 0; list(); const i = $('#chat-in'); if (text && !i.value.startsWith(text)) i.value = text; i.focus({ preventScroll: true }); i.setSelectionRange(i.value.length, i.value.length); } else $('#chat-in').blur(); tabs(); }

export function initChat() {
  const el = $('#chatbox'); el.innerHTML = `<section id="chat-win" hidden aria-label="Chat"><header><div id="chat-tabs" class="ctabs" role="tablist"></div><button class="cx" data-chat="toggle" aria-label="Close chat">${icon('close')}</button></header><ul id="chat-log" aria-live="polite"></ul><form id="chat-form"><input id="chat-in" maxlength="200" placeholder="Type a message" aria-label="Chat message" autocomplete="off"><button class="btn sm gold">Send</button></form></section><button id="chat-btn" data-chat="toggle" aria-expanded="false" title="Chat ( / )">${icon('chat')}<span>Chat</span><kbd>/</kbd><span class="dot" id="chat-n" hidden></span></button>`;
  el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-chat]'); if (!b) return; const k = b.dataset.chat;
    try {
      if (k === 'toggle') openChat(); if (k === 'tab') { C.ch = b.dataset.ch; C.unread[C.ch] = 0; tabs(); list(); }
      if (k === 'block') { if (b.dataset.sure) { await act('chat_block', { pid: b.dataset.pid }); C.blocked.add(b.dataset.pid); list(); toast('Blocked. You can undo this in Settings.', 'good'); } else { b.dataset.sure = 1; b.classList.add('sure'); b.append(' Block?'); setTimeout(() => { if (b.isConnected) { delete b.dataset.sure; b.classList.remove('sure'); b.lastChild.remove(); } }, 2500); } }
      if (k === 'report') { await act('chat_report', { id: b.dataset.id }); b.disabled = true; toast('Reported. Thank you.', 'good'); }
    } catch (x) { toast(x.message, 'bad'); }
  });
  $('#chat-form').addEventListener('submit', async (e) => { e.preventDefault(); const i = $('#chat-in'), v = i.value.trim(); if (!v) return; i.value = ''; try { await act('chat', { ch: C.ch, text: v }); } catch (x) { if (!i.value) i.value = v; toast(x.message, 'bad'); } });
  addEventListener('keydown', (e) => {
    const typing = e.target.closest?.('input,textarea,select,[contenteditable]');
    if (e.key === '/' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey && !modalOpen() && !el.hidden) { e.preventDefault(); openChat(); }
    if (e.key === 'Escape' && C.open && el.contains(document.activeElement)) { e.stopPropagation(); openChat(false); }
  });
  tabs();
}
export function loadChat(h, me, blocked) { C.me = me; C.blocked = new Set(blocked); Object.assign(C.log, h); $('#chatbox').hidden = false; tabs(); if (C.open) list(); }
export function setBlocked(b) { const s = new Set(b); if (s.size !== C.blocked.size) { C.blocked = s; if (C.open) list(); } }
export function onChat(m) { const L = C.log[m.ch]; if (!L || C.blocked.has(m.pid)) return; L.push(m); if (L.length > 80) L.shift(); if (C.open && C.ch === m.ch) { const u = $('#chat-log'), end = u.scrollHeight - u.clientHeight - u.scrollTop < 50; u.querySelector('.empty')?.remove(); u.insertAdjacentHTML('beforeend', line(m)); if (end || m.pid === C.me) u.scrollTop = u.scrollHeight; } else if (m.pid !== C.me) { C.unread[m.ch]++; tabs(); } }
export function matchChat(on) { if (on) { C.log.match = []; C.unread.match = 0; C.ch = 'match'; } else if (C.ch === 'match') C.ch = 'global'; tabs(); if (C.open) list(); }
