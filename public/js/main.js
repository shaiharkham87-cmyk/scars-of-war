// App shell: state, navigation, actions, matchmaking, rewards.
import * as D from '../shared/data.js';
import { fortDesign } from '../shared/forts.js';
import { BIOMES, tileName } from '../shared/worldgen.js';
import { net, on, act, connect, cached, resume } from './net.js';
import { $, $$, esc, num, short, icon, paint, hydrate, toast, modal, closeModal, modalOpen, clock, rewardChips, basePic, castlePic, mmss, calm } from './ui.js';
import * as V from './screens.js';
import * as L from './territory.js';
import { paintOutpost } from './outpost.js';
import { BattleView, wagerText } from './battle.js';
import { spinGlobe } from './globe.js';
import { WorldMap } from './worldmap.js';
import { Atlas } from './atlas.js';
import { flagEl, cropFlag } from './flags.js';
import { initChat, loadChat, onChat, setBlocked, matchChat, openChat } from './chat.js';
import { sfx, music, unlock, settings, setAudio } from './audio.js';
import { onArt } from './art.js';
import { opening } from './opening.js';
import { embers } from './embers.js';
import { paintTown, openPackShow, drawWheel, spinWheel, confetti } from './show.js';

const TABS = [['home', 'Home'], ['fort', 'Fort'], ['territories', 'Territories'], ['map', 'Map'], ['wars', 'Wars'], ['bosses', 'Bosses'], ['quests', 'Quests'], ['armory', 'Armory'], ['shop', 'Shop'], ['spin', 'Spin'], ['flag', 'Flag'], ['alliance', 'Alliance'], ['ranks', 'Ranks']];
const S = { p: cached(), alliance: null, online: 0, tab: 'home', sub: {}, wager: { type: 'friendly', amount: 0, mat: 'wood' }, season: null, terr: null, land: null, map: null, tile: null, coords: '', nomini: false, top: null, flags: null, diff: 'easy', role: 'All', swap: null, lb: null, allist: null, stripe: null, emb: 'tower', embc: D.ALLIANCE_COLORS[0], skew: 0, now: () => Date.now() + S.skew };
if (S.p && !S.p.flag) S.p = null; // a cached version 1 profile has no Flag yet
let dev = null, devKey = '', flyTo = null; // the admin key stays in memory only, so a dropped connection can unlock again
let wm = null, warTarget = null, F = null, draft = '';
let view = null, queue = null, busy = false, spinning = false, again = null, lastSize = S.p?.armySize;

/* ------------------------------------------------------------------- shell */
function shell() {
  const p = S.p; if (!p?.flag) return;
  const q = V.claimable(p), badge = { quests: q.d + q.s, spin: V.freeSpin(p, S.now()) || p.spin.extra ? 1 : 0, flag: p.invites.length, territories: p.flag.terr?.full || 0, home: p.flag.base.destroyed ? '!' : 0, fort: V.fortReady(p) ? '↑' : 0, alliance: (p.inbox || []).filter((r) => r.status === 'pending' && !r.out).length }, mail = V.unread(p), inf = (k) => (p.devInfinite && k !== 'bought' ? '∞' : null);
  const cur = (k, v, t) => `<button class="cur" data-act="go" data-id="shop" title="${t}" aria-label="${t}: ${inf(k) ? 'infinite' : num(v)}">${icon(k)}<b>${inf(k) || short(v)}</b></button>`;
  paint($('#top'), `<button class="brand" data-act="go" data-id="home"><svg viewBox="0 0 32 32" aria-hidden="true"><path d="M6 2h20v17c0 6-5 9-10 12C11 28 6 25 6 19z" fill="#b3263a" stroke="#e7b04a" stroke-width="2"/><path d="m10 19 6-6 6 6M10 13l6-6 6 6" fill="none" stroke="#f6d98a" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg><span>${D.TITLE}<small>${D.SUBTITLE}</small></span></button>
    <button class="armyline" data-act="go" data-id="flag">${flagEl(p.flag, 'big')}<span><b>${esc(p.flag.name)}</b><small>Flag Level ${p.flag.level}, ${esc(p.name)}</small></span></button>
    <div class="curs">${cur('gold', p.gold, 'Gold')}${cur('gems', p.earnedGems, 'Earned Gems (can be wagered)')}${cur('bought', p.boughtGems, 'Bought Gems (never wagered)')}${cur('shards', p.shards, 'Upgrade Shards')}${D.MATS.map((m) => cur(m, p.mats[m], D.MAT_NAMES[m])).join('')}</div><button class="iconbtn mail" data-act="inbox" aria-label="Inbox${mail ? `, ${mail} new` : ''}">${icon('mail')}${mail ? `<span class="dot">${mail}</span>` : ''}</button><button class="iconbtn" data-act="settings" aria-label="Settings">${icon('gear')}</button>`);
  paint($('#nav'), TABS.map(([k, l]) => `<button data-act="go" data-id="${k}" ${k === S.tab ? 'aria-current="page"' : ''}>${icon(k)}<span>${l}</span>${badge[k] ? `<span class="dot">${badge[k]}</span>` : ''}</button>`).join(''));
}
function screen() {
  if (!S.p?.flag || view || spinning) return;
  if (S.tab === 'map' && $('#worldmap')) { if (S.map) wm.set(S.map, S.p.flag.id, allyIds(), S.p.flag.bordering || []); arrive(); showTile(); const bar = $('#screen .season'); if (S.season && bar?.dataset.n !== String(S.season.n)) bar.outerHTML = V.seasonBar(S, true); return; }
  paint($('#screen'), V[S.tab](S)); $('#screen').dataset.tab = S.tab;
  if (S.tab === 'home') paintTown($('.town'), S.p, D.weatherOf(S.now()));
  if (S.tab === 'map') {
    wm = new WorldMap($('#worldmap'), { mini: $('#mini canvas'), onPick: (k) => { S.tile = k; sfx('click'); hideHits(); showTile(); }, onNeed: (keys) => S.map.need(keys), onLook: (k, i) => { S.coords = V.coords(k, i, S.map.season.n); $('#coords').innerHTML = S.coords; } });
    wm.sel = S.tile; if (S.map) wm.set(S.map, S.p.flag.id, allyIds(), S.p.flag.bordering || []); arrive(); showTile(); if (location.search.includes('debug')) window.__map = wm;
  }
  if (S.tab === 'spin') drawWheel($('#wheel'));
  if (S.tab === 'territories' && $('#outpost')) { const t = L.find(S, S.land), b = S.p.flag.base; paintOutpost($('#outpost'), t, { flag: S.p.flag, castle: S.p.castle, skins: S.p.equip, tier: t.home ? b.tier : 0, fortLevel: t.home ? D.fortLevel(b) : undefined, ruin: t.home && b.destroyed, scars: t.home && D.scars(b, b.max) }, () => L.fullness(S, L.find(S, t.k) || t)); }
}
const allyIds = () => (S.p.allies || []).map((a) => a.id);
/** Finish a Visit once the map is ready: centre on the capital and open its card. */
function arrive() { if (!flyTo || !S.map) return; S.tile = wm.sel = flyTo; wm.flyTo(flyTo); flyTo = null; }
function visit(home) { closeModal(); flyTo = home; if (S.tab !== 'map') return go('map'); arrive(); showTile(); }
/** Redraw the territory card, but only when it really changed, so buttons never vanish under a finger. */
function showTile() { const el = $('#tile'); if (!el) return; const h = V.tilePanel(S); el.classList.toggle('idle', !S.tile); el.parentElement.classList.toggle('picked', !!S.tile); if (el.was === h) return; el.was = h; el.innerHTML = h; hydrate(el); }
/* Flag search on the map: suggestions as you type, Enter takes the first. */
let hunt = 0, hits = [];
const hideHits = () => { clearTimeout(hunt); hunt = 0; const l = $('#fs-list'); if (l) l.hidden = true; };
function findFlags(q, go) { clearTimeout(hunt); if (!q.trim()) return hideHits(); const me = (hunt = setTimeout(async () => { try { const { list } = await act('flag_search', { q }); if (hunt !== me || !$('#fs-list')) return; hits = list; $('#fs-list').innerHTML = V.flagHits(list); $('#fs-list').hidden = false; if (go && list[0]) jumpTo(list[0]); } catch (e) { toast(e.message, 'bad'); } }, go ? 0 : 140)); }
function jumpTo(e) { hideHits(); const i = $('#fsearch'); if (i) { i.value = e.name; i.blur(); } S.tile = wm.sel = e.home; wm.flyTo(e.home); showTile(); }
const render = () => { shell(); screen(); };
function go(tab, sub) { if (tab !== S.tab) { S.swap = null; } if (tab === 'territories') S.land = null; S.tab = tab; if (sub) S.sub[tab] = sub; load(tab); render(); $('#screen').scrollTop = 0; scrollTo(0, 0); }
async function load(tab) {
  if (!net.ready || !S.p?.setup) return;
  try {
    if (tab === 'ranks' || tab === 'wars') { [S.lb, S.top] = await Promise.all([act('leaderboard'), act('top_flags')]); S.season = S.top.season; if (S.tab === tab) screen(); }
    if (tab === 'map') { const a = S.map || new Atlas(); await a.refresh(); a.onLand = () => { if (S.tab === 'map') showTile(); }; S.map = a; S.season = a.season; if (S.tab === 'map') screen(); }
    if (tab === 'territories' || tab === 'map') loadLand();
    if (tab === 'flag') { S.flags = (await act('flag_list')).list; if (S.tab === 'flag') screen(); }
    if (tab === 'alliance' && !S.alliance) { S.allist = (await act('al_list')).list; if (S.tab === 'alliance') screen(); }
    if (tab === 'shop') { const r = await fetch('/api/stripe/status'); S.stripe = await r.json(); if (S.tab === 'shop' && S.sub.shop === 'gems') screen(); }
  } catch { /* shown by the connection banner */ }
}
/** Fetch the list of territories. Changes can come in bursts, so only the newest answer counts. */
let landAsk = 0;
async function loadLand() {
  const me = ++landAsk; let r; try { r = await act('territories'); } catch { return; } if (me !== landAsk) return; S.terr = r; if (S.land && !L.find(S, S.land)) S.land = null;
  if (S.tab === 'territories') screen(); if (S.tab === 'map' && !view) showTile(); drawAssign();
}
/** Redraw the soldiers sheet in place, keeping its scroll position. */
function drawAssign() { const a = $('#assign'); if (!a) return; const s = $('#modal .sheet'), top = s.scrollTop, had = document.activeElement?.dataset; s.innerHTML = $('.x', s).outerHTML + L.assignSheet(S, a.dataset.tile); hydrate(s); s.scrollTop = top; if (had?.act && s.isConnected) $(`[data-act="${had.act}"][data-id="${CSS.escape(had.id || '')}"]`, s)?.focus({ preventScroll: true }); }
setInterval(() => { if (S.tab === 'ranks' && !view && !document.hidden) load('ranks'); }, 8000);
setInterval(() => {
  if (!S.p?.flag) return; for (const e of $$('[data-season]')) e.textContent = V.days(S.season.endsAt - S.now()); const left = D.nextReset(S.now()) - S.now(); for (const e of $$('[data-reset]')) e.textContent = clock(left);
  if (S.p.daily.day !== D.dayOf(S.now())) { S.p.daily = { day: D.dayOf(S.now()), stats: {}, claimed: [] }; render(); }
  for (const e of $$('[data-build]')) { const l = +e.dataset.build - S.now(); e.textContent = l > 0 ? V.countdown(l) : S.p.flag.base.destroyed ? 'Waiting' : 'Finishing'; }
  for (const e of $$('[data-speed]')) e.textContent = num(D.speedGems(+e.dataset.speed - S.now())); for (const e of $$('[data-buildbar]')) { const [a, z] = e.dataset.buildbar.split(':'); e.style.transform = `scaleX(${Math.max(0, Math.min(1, (S.now() - a) / (z - a)))})`; }
  if (S.tab === 'territories' && !view) L.tickStores(S, $('#screen'));
  if (queue) { queue.el.textContent = mmss((Date.now() - queue.at) / 1000); $('#q-fall').textContent = Math.max(0, Math.ceil((queue.fall - Date.now()) / 1000)); }
}, 500);

/* -------------------------------------------------------------- networking */
on('status', (ok) => { $('#offline').hidden = ok; if (!ok && queue) { queue = null; closeModal(); } });
on('replaced', () => { $('#offline').hidden = true; modal(`<h2>Opened in another window</h2><p>Your kingdom is active somewhere else. Only one window can play at a time.</p><button class="btn big gold" data-act="resume">Play here instead</button>`, { lock: true }); });
on('welcome', (m) => {
  S.p = m.profile; S.alliance = m.alliance; S.online = m.online; S.season = m.season; S.skew = m.profile.serverTime - Date.now(); lastSize = S.p.armySize; $('#boot').hidden = true;
  loadChat(m.chat, S.p.pid, S.p.blocked.map((b) => b.pid)); $('#chatbox').hidden = !S.p.setup;
  if (devKey) act('dev_unlock', { key: devKey }).then((d) => { dev = d; drawDev(); }, () => { devKey = ''; }); else dev = null;
  if (!S.p.setup) return intro();
  load(S.tab); render();
  const q = new URLSearchParams(location.search).get('purchase');
  if (q) { history.replaceState(null, '', '/'); toast(q === 'success' ? 'Payment received. Your Gems arrive as soon as Stripe confirms.' : 'Purchase cancelled. Nothing was charged.'); }
});
on('profile', (m) => { const was = S.p?.setup; S.p = m.profile; setBlocked(S.p.blocked.map((b) => b.pid)); if (!S.p.setup) return; if (!was) $('#chatbox').hidden = false; if (!S.p.alliance) S.alliance = null; render(); view?.onMats(S.p.mats); if (S.p.armySize > lastSize) $('#army-big')?.classList.add('bump'); lastSize = S.p.armySize; refreshDetail(); if (S.tab === 'territories' || $('#assign')) loadLand(); if (warTarget && $('#warwager')) warBox(); if ($('#inbox')) openInbox(); drawDev(); });
on('season', (m) => { S.season = m.season; if (!view) { toast(`Season ${m.season.n} begins: ${m.season.name}. Frontier ring ${m.season.n} is now open on the map.`, 'good'); render(); load(S.tab); } });
on('season_won', (m) => { const show = () => { sfx('prize'); modal(`<div class="reveal"><img class="crownpic" src="/assets/ui/season_crown.png" alt=""><h2>Seasonal Crown</h2><p>Your Flag finished ${esc(m.season)} on top. Your share of the ${num(m.pool)} gem prize pool:</p><div class="chips big">${rewardChips({ gems: m.gems })}</div><button class="btn big gold" data-act="close">Collect</button></div>`); }; if (view || modalOpen()) afterModal = show; else show(); });
let mapAt = 0; on('map_dirty', (m) => { S.map?.dirty(m.chunks); if (view || !['map', 'wars', 'ranks'].includes(S.tab)) return; clearTimeout(mapAt); mapAt = setTimeout(() => load(S.tab), 400); });
on('flag_invite', (m) => toast(`${m.from} invited you to fight under ${m.flag.name}. See the Flag tab.`, 'good'));
on('online', (m) => { S.online = m.n; for (const e of $$('[data-online]')) e.textContent = m.n; });
on('alliance', (m) => { S.alliance = m.alliance; if (S.tab === 'alliance') { if (!m.alliance) load('alliance'); screen(); } });
on('chat', (m) => { onChat(m.msg); if (m.msg.raid && !view) toast(m.msg.text); else if (m.msg.pid && m.msg.pid !== S.p.pid && m.msg.text.includes(`@${S.p.name}`) && !S.p.blocked.some((b) => b.pid === m.msg.pid)) toast(`${m.msg.name}: ${m.msg.text}`); });
on('ally_request', (m) => { sfx('horn'); toast(`${m.from} asks for an alliance. Answer in your Inbox.`, 'good'); });
on('ally_reply', (m) => { sfx(m.yes ? 'prize' : 'card'); toast(m.yes ? `${m.from} is now your ally` : `${m.from} declined your alliance`, m.yes ? 'good' : ''); });
on('ally_ended', (m) => toast(`${m.from} ended your alliance`, 'bad'));
on('raid_call', (m) => { const b = D.bossById(m.boss); if (view || queue || modalOpen()) return toast(`${m.from} needs help against ${b.name}`); sfx('roar'); modal(`<div class="reveal warcall"><h2>An ally calls for help</h2><div class="vs"><div>${flagEl(m.flag, 'hero')}<b>${esc(m.from)}</b></div><em>against</em><div><canvas class="pt live raidpic" data-unit="${esc(m.boss)}"></canvas><b>${esc(b.name)}</b></div></div><div class="row"><button class="btn big" data-act="close">Not now</button><button class="btn big crimson" data-act="raidjoin" data-id="${esc(m.boss)}">Join the raid</button></div></div>`); });
on('war_alert', (m) => { sfx('roar'); toast(`${m.attacker} attacked your Flag for ${wagerText(m.stake)}. Your garrison is defending.`, 'bad'); });
on('war_joined', (m) => toast(`${m.name} joined ${m.side ? 'the defence' : 'the attack'}`, 'good'));
on('war_off', (m) => { closeModal(); toast(m.reason, 'bad'); });
on('war_call', (m) => {
  if (view) return; const def = m.side === 1, mine = m.lead; sfx('roar');
  modal(`<div class="reveal warcall"><h2>${mine && !def ? (m.canDecline ? 'Challenge sent' : 'Calling your allies') : def ? (m.canDecline ? 'War challenge!' : 'War is coming!') : 'Call to arms'}</h2><div class="vs"><div>${flagEl(m.flagA, 'hero')}<b>${esc(m.attacker)}</b></div><em>against</em><div>${flagEl(m.flagD, 'hero')}<b>${esc(m.defender)}</b></div></div><p>${wagerText(m.stake)}</p><p class="timer">${m.canDecline ? 'Offer expires in' : 'Battle begins in'} <b id="war-left">${Math.ceil(m.left / 1000)}</b>s</p>${mine ? (def ? (m.canDecline ? `<p class="sub">They are equal or higher level. You may accept or decline with no penalty.</p><div class="row"><button class="btn big" data-act="wardecline" data-id="${m.id}">Decline</button><button class="btn big crimson" data-act="waraccept" data-id="${m.id}">Accept war</button></div>` : '<p class="sub">They can\'t be refused. You will take command when it begins.</p><button class="btn big gold" data-act="close">Ready</button>') : (m.canDecline ? '<p class="sub">Waiting for the defender to accept or decline.</p>' : `<button class="btn big gold" data-act="warnow" data-id="${m.id}">March now</button>`)) : `<div class="row"><button class="btn big" data-act="close">Stay out</button><button class="btn big crimson" data-act="warjoin" data-id="${m.id}">${def ? 'Join the defence' : 'Join the attack'}</button></div>`}</div>`, { lock: mine && !def });
  const end = Date.now() + m.left, t = setInterval(() => { const e = $('#war-left'); if (!e) return clearInterval(t); e.textContent = Math.max(0, Math.ceil((end - Date.now()) / 1000)); }, 250);
});
on('fort_done', (m) => { const show = () => { sfx('victory'); modal(V.fortDone(S, m)); if (m.raised) confetti($('#confetti')); }; if (view || queue || modalOpen()) afterModal = show; else show(); });
on('terr_done', (m) => { sfx('build'); toast(`${m.name} is now level ${m.level}`, 'good'); });
on('gems_bought', (m) => { sfx('prize'); toast(`${num(m.gems)} Gems delivered. Thank you!`, 'good'); });
on('war_won', (m) => { const show = () => { sfx('prize'); modal(`<div class="reveal"><h2>${esc(m.target)} has fallen</h2><p>Your alliance won the war. Your share of the spoils:</p><div class="chips big">${rewardChips(m.reward)}</div><button class="btn big gold" data-act="close">Collect</button></div>`); }; if (view || modalOpen()) afterModal = show; else show(); });
let afterModal = null;

/* ------------------------------------------------------------- matchmaking */
on('queue', (m) => {
  if (!queue || queue.key !== m.key) {
    const boss = m.key.startsWith('boss:') && D.bossById(m.key.slice(5)), strike = m.key.startsWith('strike:'), ally = boss || strike;
    modal(`<div class="search"><div class="radar">${boss ? `<canvas class="pt live" data-unit="${boss.id}"></canvas>` : icon(strike ? 'alliance' : 'battle')}</div><h2>${boss ? `Finding allies against ${esc(boss.name)}` : strike ? 'Rallying a joint attack' : 'Searching for match'}</h2><p class="timer">${ally ? 'Co-op, 2 commanders' : m.key === 'allied' ? '2v2, teams assigned automatically' : `1v1, ${wagerText(m.stake)}`}</p>
      <dl class="qstats"><div><dt>Players online</dt><dd data-online id="q-on">${m.online}</dd></div><div><dt>${m.key === 'duel' ? 'Same wager' : 'In queue'}</dt><dd id="q-n"></dd></div><div><dt>Elapsed</dt><dd id="q-t">0:00</dd></div></dl><p class="sub">AI ${ally ? 'allies join' : 'commanders step in'} in <b id="q-fall">25</b>s if nobody else arrives.</p>
      <button class="btn big gold" data-act="qnow">${ally ? 'Launch Now with AI Allies' : 'Play Now with AI'}</button><button class="btn" data-act="qcancel">Cancel</button></div>`, { lock: true });
    queue = { key: m.key, at: Date.now() - m.waited, el: $('#q-t') };
  }
  queue.fall = Date.now() + m.fallbackIn; $('#q-n').textContent = m.key === 'duel' ? m.count : `${m.count} / ${m.size}`; $('#q-on').textContent = m.online;
});
on('queue_off', (m) => { queue = null; closeModal(); toast(m.reason, 'bad'); });
on('match_start', (m) => {
  show.cut(); queue = null; afterModal = null; warTarget = null; closeModal(); const back = view?.m.room === m.room; if (view) view.destroy(); $('#app').inert = true; $('#screen').innerHTML = ''; if (!back) matchChat(true);
  view = new BattleView($('#battle'), m, { mats: S.p.mats, skins: S.p.equip, leave: m.spectator ? async () => { try { await act('spectate_leave'); } catch {} endView(); go('map'); } : () => modal(`<h2>Surrender this battle?</h2><p>It counts as a loss and pays almost nothing.${m.stake.type !== 'friendly' ? ` You will lose your stake: ${wagerText(m.stake)}.` : ''}</p><div class="row"><button class="btn big" data-act="close">Keep fighting</button><button class="btn big crimson" data-act="surrender">Surrender</button></div>`), joinHelp: m.spectator ? () => act('join_help', { room: m.room }).catch((e) => toast(e.message, 'bad')) : null });
  if (location.search.includes('debug')) window.__view = view;
});
on('turn', (m) => view?.onTurn(m)); on('resolve', (m) => view?.onResolve(m)); on('help', (m) => view?.onHelp(m)); on('helper_joined', (m) => { view?.onHelperJoined?.(m); toast(`${m.name} joined the battle!`, 'good'); }); on('battles_update', ({ battles }) => { if (S.map) { S.map.setBattles(battles); if (S.tab === 'map') showTile(); } });
on('match_abort', (m) => { endView(); toast(m.reason, 'bad'); });
function endView() { view?.destroy(); view = null; $('#app').inert = false; matchChat(false); music('menu'); render(); load(S.tab); }
function stakeLine(s) { if (!s || s.type === 'friendly') return ''; const what = s.type === 'land' ? `${s.land.length || s.amount} ${(s.land.length || s.amount) === 1 ? 'territory' : 'territories'}${s.land.length ? ` (${s.land.map(tileName).join(', ')})` : ''}` : s.type === 'gems' ? `${num(s.amount)} earned gems` : `${num(s.amount)} ${D.MAT_NAMES[s.mat]}`; return `<p class="stakeline ${s.draw ? '' : s.won ? 'ok' : 'bad'}">${s.draw ? 'Draw. Your stake was returned.' : `${s.won ? 'Wager won' : 'Wager lost'}: ${esc(what)}`}</p>`; }
on('match_end', (m) => {
  if (m.spectator) { modal(`<div class="result"><h2>Battle ended</h2><p>${m.draw ? 'The battle ended in a draw.' : `Side ${m.winner + 1} won the battle.`}</p><div class="row"><button class="btn big gold" data-act="spectateleave">Back to Map</button></div></div>`, { lock: true }); return; }
  const r = m.result, me = m.stats[m.seat], boss = m.boss && D.bossById(m.boss);
  const why = { base: m.win ? 'The enemy base is rubble.' : 'Your base has fallen.', boss: `${boss?.name} is defeated.`, time: 'The boss outlasted your army.', surrender: m.win ? 'The enemy surrendered.' : 'You left the field.', damage: m.win ? 'You did more damage to their base.' : 'They did more damage to your base.', field: m.win ? 'Your army won the field.' : 'Their army won the field.', draw: 'Neither side would break.' }[m.reason] || '';
  const last = view?.epilogue() || 0; // the fort finishes falling, or the boss dying, before anything covers it
  again = { kind: m.kind, mode: m.mode, boss: m.boss, human: m.human, difficulty: m.difficulty }; closeModal();
  setTimeout(() => {
    if (!view) return; music(null); sfx(m.win ? 'victory' : 'defeat');
    modal(`<div class="result ${m.win ? 'win' : m.draw ? 'draw' : 'loss'}"><canvas id="confetti"></canvas><h2>${m.win ? 'Victory' : m.draw ? 'Draw' : 'Defeat'}</h2><p>${esc(why)}</p>${stakeLine(r.stake)}
      ${r.reward.unit ? `<div class="newunit" style="--r:${D.RARITIES[D.UNITS[r.reward.unit].rarity].color}"><canvas class="pt live" data-unit="${r.reward.unit}"></canvas><div><small>New exclusive soldier</small><b>${esc(D.UNITS[r.reward.unit].name)}</b></div></div>` : ''}
      <div class="chips big">${rewardChips({ ...r.reward, unit: undefined })}</div>${r.reward.overflowGold ? `<p class="sub">Barracks full: extra recruits became ${num(r.reward.overflowGold)} Gold.</p>` : ''}
      ${r.base ? (r.base.destroyed ? '<p class="stakeline bad">Your base is destroyed. Rebuild it from Home.</p>' : r.base.lost ? `<p class="sub">Your base took ${num(r.base.lost)} damage and stands at ${num(r.base.hp)} / ${num(r.base.max)} HP. It will not heal by itself.</p>` : '<p class="sub">Your base was not touched.</p>') : ''}
      ${r.flagUp ? `<p class="rankup">${icon('crown')} Flag Level ${r.flagUp} reached${r.flagUp === S.p.slotLevel && S.p.slots < D.ROSTER.length ? '. New deck slot unlocked' : ''}</p>` : ''}${r.first ? '<p class="tag ok">First victory bonus included</p>' : ''}${r.rankUp ? `<p class="rankup">${icon('ranks')} Promoted to ${esc(r.rankUp)}</p>` : ''}${r.war ? `<p class="tag ok">${num(r.war.dmg)} campaign damage${r.war.bonus ? ` (rally +${r.war.bonus}%)` : ''}</p>` : ''}
      <table class="stats"><thead><tr><th>Commander</th><th>Damage</th><th>Kills</th><th>Base</th><th>Healed</th></tr></thead><tbody>${m.stats.map((s) => `<tr class="${s === me ? 'me' : ''} t${s.team === me.team ? 'a' : 'f'}"><td>${esc(s.name)}</td><td>${num(s.damage)}</td><td>${s.kills}</td><td>${num(s.baseDamage)}</td><td>${num(s.healed)}</td></tr>`).join('')}</tbody></table>
      <div class="row"><button class="btn big" data-act="home">Return home</button>${m.kind === 'war' ? '' : '<button class="btn big gold" data-act="again">Battle again</button>'}</div></div>`, { lock: true });
    if (m.win) confetti($('#confetti'));
  }, Math.max(m.reason === 'surrender' ? 200 : 900, last));
});

/* ---------------------------------------------------------------- dialogs */
let detailId = null;
function detail(id) { detailId = id; modal(V.unitDetail(S, id), { cls: 'wide', close: () => { detailId = null; } }); }
function refreshDetail() { if (!detailId || !$('.detail')) return; const s = $('#modal .sheet'), x = $('.x', s).outerHTML, top = s.scrollTop; s.innerHTML = x + V.unitDetail(S, detailId); s.scrollTop = top; hydrate(s); }
const newFlag = (f) => ({ f: { c1: f?.c1 || D.FLAG_COLORS[(Math.random() * 6) | 0], c2: f?.c2 || '#f4efe2', p: f?.p || 'chevron', e: f?.e || 'tower' }, url: null, blob: null });
/** First visit: globe, permanent home, then name and flag. */
let firstRun = 0;
async function intro() {
  const el = $('#intro'), me = ++firstRun; el.hidden = false; $('#app').inert = true;
  el.innerHTML = `<canvas id="globe" aria-hidden="true"></canvas><div class="intro-top"><h1>${D.TITLE}</h1><p id="intro-t">The world is turning. Fate picks where your empire begins.</p></div><div id="intro-b"></div>`;
  await show.done; if (me !== firstRun) return; // the world starts turning once the opening is over
  let h; try { h = await spinGlobe($('#globe'), () => act('setup_globe')); } catch (e) { $('#intro-t').textContent = e.message; return; }
  if (!h) return; sfx('horn'); $('#intro-t').textContent = 'Your permanent home'; $('#intro-b').innerHTML = `<div class="landed"><h2>${esc(h.name)}</h2><p>${BIOMES[h.terrain].name} at X ${h.x}, Y ${h.y}. This is your home for good. It can never be moved or taken.</p><button class="btn big gold" id="intro-go">Raise your flag</button></div>`; $('#intro-go').focus();
  $('#intro-go').onclick = () => { F = newFlag(); el.classList.add('naming'); $('#intro-b').innerHTML = `<form data-form="setup" class="form setup"><label>Flag name<input id="s-flag" maxlength="24" minlength="3" required autocomplete="off" placeholder="Wardens of the Ford"></label><label>Your commander name<input id="s-name" maxlength="18" minlength="2" required autocomplete="off" value="${esc(S.p.name)}"></label><div id="fbox">${V.flagForm(F)}</div><p class="err" id="s-err" role="alert"></p><button class="btn big gold">Found your empire</button></form>`; $('#s-flag').focus(); };
}
const drawF = () => { const b = $('#fbox'); if (b) b.innerHTML = V.flagForm(F); };
async function sendFlag(blob) { const r = await fetch('/api/flags', { method: 'POST', headers: { Authorization: `Bearer ${net.token}`, 'Content-Type': blob.type }, body: blob }), j = await r.json(); if (!r.ok) throw new Error(j.error); }
function warBox() {
  const e = warTarget, w = S.wager.type === 'friendly' ? (S.wager = { ...S.wager, type: 'mats', amount: 25 }) : S.wager;
  const body = `<h2>Declare war</h2><div class="vs"><div>${flagEl(S.p.flag, 'hero')}<b>${esc(S.p.flag.name)}</b><small>Level ${S.p.flag.level}</small></div><em>against</em><div>${flagEl(e, 'hero')}<b>${esc(e.name)}</b><small>Level ${e.level}, ${e.fort ? esc(fortDesign(e.fort).name) : D.TIERS[e.tier].short}</small></div></div>${e.why ? `<p class="stakeline bad">${esc(e.why)}</p>` : ''}<div id="warwager">${V.wagerPanel(S, w, { war: true, max: e.max })}</div><p class="stakeline">${e.canDecline ? 'They can decline — declining cancels with no penalty.' : "They can't refuse — war goes ahead."}</p><p class="sub">${e.ai ? 'This warlord defends with its own army.' : e.online ? (e.canDecline ? 'They are online and will be asked to accept or decline.' : 'They are online and will take command at once.') : (e.canDecline ? 'They are offline and cannot respond right now.' : 'They are offline. AI will defend with their real army and base.')}</p><div class="row"><button class="btn big crimson" data-act="wargo" ${e.why ? 'disabled' : ''}>${e.canDecline ? 'Send challenge' : 'March now'}</button><button class="btn big" data-act="wargo" data-id="rally" ${e.why ? 'disabled' : ''}>Call allies first</button></div>`;
  const s = $('#warwager') && $('#modal .sheet'); if (s) { s.innerHTML = $('.x', s).outerHTML + body; hydrate(s); } else modal(body, { cls: 'wide', close: () => { warTarget = null; } });
}
function openInbox() { const s = $('#inbox') && $('#modal .sheet'); if (s) { const top = s.scrollTop; s.innerHTML = $('.x', s).outerHTML + V.inbox(S); s.scrollTop = top; hydrate(s); } else modal(V.inbox(S), { cls: 'wide' }); }
/** Fill the Dev tools part of Settings. A key being typed is left alone. */
function drawDev() { const b = $('#devbox'); if (b && !(dev && !dev.open && $('#dev-key', b))) b.innerHTML = V.devPanel(S.p, dev); }
let installEvt = null; addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; });
function openSettings() {
  modal(`<h2>Settings</h2><form data-form="name" class="form inline"><label>Commander name<input id="w-name" maxlength="18" minlength="2" required value="${esc(S.p.name)}" autocomplete="off"></label><button class="btn">Save name</button></form>
    <div class="form"><label>Music volume<input type="range" id="v-music" min="0" max="1" step="0.05" value="${settings.music}"></label><label>Sound effects volume<input type="range" id="v-sfx" min="0" max="1" step="0.05" value="${settings.sfx}"></label></div>
    <div class="row"><button class="btn big" data-act="mute">${icon(settings.muted ? 'mute' : 'sound')} ${settings.muted ? 'Sound is off' : 'Sound is on'}</button>${installEvt ? '<button class="btn big" data-act="install">Install app</button>' : ''}</div>
    ${S.p.flag.mine ? '<div class="row"><button class="btn big" data-act="editflag">Change flag</button></div>' : ''}${S.p.blocked.length ? `<h3 class="mid">Blocked players</h3><ul class="wlist">${S.p.blocked.map((b) => `<li><div><b>${esc(b.name)}</b></div><button class="btn sm" data-act="unblock" data-id="${esc(b.pid)}">Unblock</button></li>`).join('')}</ul>` : ''}
    <p class="note">Your progress is saved on this device and on the server. Clearing your browser data signs you out of this kingdom.</p><section id="devbox"></section>`);
  drawDev(); act('dev_status').then((d) => { dev = d; drawDev(); }, () => {});
}
function rewardModal(title, r, text = '') { sfx('prize'); modal(`<div class="reveal"><h2>${esc(title)}</h2>${text ? `<p>${text}</p>` : ''}${r.unit ? `<div class="newunit" style="--r:${D.RARITIES[D.UNITS[r.unit].rarity].color}"><canvas class="pt live" data-unit="${r.unit}"></canvas><div><small>Quest-exclusive soldier unlocked</small><b>${esc(D.UNITS[r.unit].name)}</b></div></div>` : ''}<div class="chips big">${rewardChips({ ...r, unit: undefined })}</div><button class="btn big gold" data-act="close">Continue</button></div>`); }
function skinModal(k) { const s = D.SKINS[k], c = D.CASTLES[k]; modal(`<div class="reveal"><h2>${esc((s || c).name)}</h2><div class="bigskin">${s ? `<canvas class="pt live" data-unit="${s.unit}" data-skin="${k}"></canvas>` : castlePic(k, 'live')}</div><p>${s ? `New look for ${esc(D.UNITS[s.unit].name)}` : 'New castle look'}</p><div class="row"><button class="btn big" data-act="close">Later</button><button class="btn big gold" data-act="equipclose" data-id="${k}">Equip now</button></div></div>`); }
function confirmBox(title, text, yes, fn) { modal(`<h2>${title}</h2><p>${text}</p><div class="row"><button class="btn big" data-act="close">Cancel</button><button class="btn big crimson" data-act="yes">${yes}</button></div>`); confirmFn = fn; }
let confirmFn = null;

/* ---------------------------------------------------------------- actions */
const A = {
  close: closeModal, resume: () => { closeModal(); resume(); }, yes: async () => { const f = confirmFn; closeModal(); await f(); },
  go: (id) => go(id), sub: (id) => { const [t, s] = id.split(':'); S.sub[t] = s; S.swap = null; if (t === 'shop') load('shop'); screen(); }, gosub: (id) => go(...id.split(':')),
  inbox: () => { openInbox(); if ((S.p.inbox || []).some((r) => r.out && r.unread)) return act('inbox_read'); }, visit: (home) => visit(home), raidjoin: (id) => { closeModal(); return act('queue', { mode: 'boss', boss: id }); },
  message: (id) => { const e = S.map?.empires[id]; if (e) openChat(true, 'global', `@${e.ai ? e.name : e.owner} `); },
  allyask: async (id) => {
    const r = await act('ally_request', { id }), yes = r.status === 'accepted', e = S.map?.empires[id]; if (r.status === 'pending') { sfx('horn'); return toast(`Your request was sent to ${r.name}`, 'good'); }
    sfx(yes ? 'prize' : 'card'); modal(`<div class="reveal"><h2>${yes ? 'Alliance sworn' : 'Alliance declined'}</h2>${e ? flagEl(e, 'hero') : ''}<p><b>${esc(r.name)}</b></p>${r.reply ? `<p class="lore">“${esc(r.reply)}”</p>` : ''}<button class="btn big ${yes ? 'gold' : ''}" data-act="close">${yes ? 'To our friendship' : 'Understood'}</button></div>`);
  },
  allyyes: async (id) => { const r = await act('ally_answer', { id, yes: true }); sfx('prize'); toast(`${r.name} is now your ally`, 'good'); }, allyno: async (id) => { const r = await act('ally_answer', { id, yes: false }); toast(`You declined ${r.name}`); },
  allycancel: async (id) => { await act('ally_cancel', { id }); toast('Request withdrawn'); }, allybreak: (id) => confirmBox('End this alliance?', 'They will stop sending help, and either side may declare war again. AI warlords remember a broken oath.', 'End alliance', () => act('ally_break', { id })),
  devfill: async (id) => { await act('dev_fill', { what: id }); sfx('coin'); toast('Resources filled', 'good'); }, devinf: async (id) => { await act('dev_infinite', { on: !!id }); toast(id ? 'Infinite resources are on' : 'Infinite resources are off', 'good'); },
  devfort: async () => { await act('dev_fort'); sfx('victory'); toast(`Your fort is now a level ${D.MAX_FORT_LEVEL} ${D.TIERS.at(-1).name}`, 'good'); }, devall: async () => { await act('dev_unlock_all'); sfx('prize'); toast('Every soldier and skin is unlocked', 'good'); },
  slothelp: () => { $('.filters').scrollIntoView({ block: 'start', behavior: calm.matches ? 'auto' : 'smooth' }); toast('Tap a soldier, then choose Add to deck'); },
  buyslot: (id) => confirmBox('Unlock a deck slot?', `This costs ${num(+id)} Gems and lasts forever. The slot after it will cost more.`, 'Unlock', async () => { const r = await act('buySlot', { price: +id }); sfx('upgrade'); toast(`Your deck now has ${r.slots} slots`, 'good'); }),
  undeck: async (id) => { await act('setDeck', { deck: S.p.deck.filter((x) => x !== id) }); sfx('card'); closeModal(); toast(`${D.UNITS[id].name} left the deck`); },
  settings: openSettings, mute: () => { setAudio({ muted: !settings.muted }); openSettings(); }, install: async () => { installEvt?.prompt(); installEvt = null; },
  diff: (id) => { S.diff = id; screen(); }, role: (id) => { S.role = id; screen(); },
  wtype: (id) => { S.wager = { ...S.wager, type: id, amount: D.WAGERS[id].amounts[0] }; warTarget ? warBox() : screen(); }, wmat: (id) => { S.wager.mat = id; warTarget ? warBox() : screen(); }, wamt: (id) => { S.wager.amount = +id; warTarget ? warBox() : screen(); },
  focus: (id) => $(`#${id}`)?.scrollIntoView({ block: 'center', behavior: calm.matches ? 'auto' : 'smooth' }),
  wagerland: () => { S.wager = { ...S.wager, type: 'land', amount: 1 }; go('home'); $('#find').scrollIntoView({ block: 'center' }); },
  firstfight: () => { closeModal(); return act('practice', { mode: '1v1', difficulty: 'easy' }); },
  find: () => act('queue', { mode: '1v1', wager: S.wager }), find22: () => act('queue', { mode: '2v2' }), practice: (id) => act('practice', { mode: id, difficulty: S.diff }),
  forecast: () => modal(V.forecast(S), { cls: 'wide' }), mzoom: (id) => wm.zoom(+id), mhome: () => wm.home(), tileoff: () => { S.tile = wm.sel = null; showTile(); },
  mini: () => { S.nomini = !S.nomini; $('.mapwrap').classList.toggle('nomini', S.nomini); $('[data-act="mini"]').setAttribute('aria-pressed', !S.nomini); }, flagjump: (id) => { const e = hits.find((h) => h.id === id); if (e) jumpTo(e); }, openchat: () => openChat(true, 'alliance'),
  repair: async (id) => { const [part, pay] = id.split(':'), r = await act('base_repair', { part, pay }); sfx('build'); toast(r.rebuilt ? 'Your base stands again' : `Repaired ${num(r.hp)} HP`, 'good'); },
  fortup: async () => { const { next } = V.fortPlan(S.p), r = await act('base_upgrade', { to: next.level }); sfx('build'); toast(`The builders are at work on Fort Level ${r.to}`, 'good'); },
  fortgems: () => { const n = V.fortPlan(S.p), list = Object.entries(n.short).map(([k, v]) => `${num(v)} ${k}`).join(', '); confirmBox('Pay the missing supplies with gems?', `You are short of ${list}. That costs ${num(n.gems)} Gems. Everything else comes from your supplies.`, `Pay ${num(n.gems)} Gems`, async () => { const r = await act('base_upgrade', { to: n.next.level, pay: 'gems' }); sfx('build'); toast(`The builders are at work on Fort Level ${r.to}`, 'good'); }); },
  fortspeed: () => { const b = S.p.flag.base.build; if (b) confirmBox('Finish the building work now?', `This costs up to ${num(D.speedGems(b.until - S.now()))} Gems. The price falls as the work goes on.`, 'Finish now', () => act('base_speedup')); },
  fortstage: (id) => modal(V.stageSheet(S, +id), { cls: 'wide' }), fortopen: () => { closeModal(); go('fort'); }, fortrepair: () => { go('home'); $('#base').scrollIntoView({ block: 'start' }); },
  terropen: (id) => { closeModal(); S.land = id; if (S.tab !== 'territories') { S.tab = 'territories'; load('territories'); } render(); scrollTo(0, 0); }, terrback: () => { S.land = null; screen(); scrollTo(0, 0); },
  terrcollect: async (id) => { const r = await act('terr_collect', id ? { tile: id } : {}); sfx('coin'); toast(`${r.treasury ? 'To the treasury' : 'Collected'}: ${Object.entries(r.got).map(([k, v]) => `${num(v)} ${k}`).join(', ')}`, 'good'); },
  terrup: async (id) => { const [tile, to] = id.split(':'), r = await act('terr_upgrade', { tile, to: +to }); sfx('build'); toast(`The builders are at work on level ${r.to}`, 'good'); },
  terrupgems: (id) => { const [tile, to] = id.split(':'); confirmBox('Pay the missing supplies with gems?', 'Whatever you have is used first. Gems cover only what is missing.', 'Pay with Gems', async () => { const r = await act('terr_upgrade', { tile, to: +to, pay: 'gems' }); sfx('build'); toast(`The builders are at work on level ${r.to}${r.gems ? ` for ${num(r.gems)} Gems` : ''}`, 'good'); }); },
  terrspeed: (id) => { const t = L.find(S, id); if (t?.build) confirmBox('Finish the building work now?', `This costs up to ${num(D.speedGems(t.build.until - S.now()))} Gems. The price falls as the work goes on.`, 'Finish now', () => act('terr_speedup', { tile: id })); },
  terrname: (id) => { modal(L.renameSheet(L.find(S, id))); $('#t-name').focus(); }, terrassign: (id) => modal(L.assignSheet(S, id), { cls: 'wide' }),
  terradd: async (id) => { const [unit, n] = id.split(':'); await act('terr_assign', { tile: $('#assign').dataset.tile, unit, n: +n }); sfx('card'); }, terrsub: async (id) => { const [unit, n] = id.split(':'); await act('terr_recall', { tile: $('#assign').dataset.tile, unit, n: +n }); sfx('card'); },
  terrrecall: async (id) => { const r = await act('terr_recall', { tile: id }); sfx('card'); toast(`${num(r.back)} soldiers are free again`, 'good'); },
  war: async (id) => { warTarget = await act('war_info', { id }); warBox(); }, wargo: async (id) => { await act('war_declare', { target: warTarget.id, wager: S.wager, rally: id === 'rally' }); }, warnow: (id) => act('war_now', { id }), waraccept: async (id) => { await act('war_accept', { id }); closeModal(); }, wardecline: async (id) => { await act('war_decline', { id }); closeModal(); toast('War declined with no penalty', 'good'); }, warjoin: async (id) => { await act('war_join', { id }); closeModal(); toast('You will march when the war begins', 'good'); },
  reportflag: (id) => confirmBox('Report this flag?', 'Use this for rude, hateful, or private pictures and names. The server owner will see your report.', 'Report', async () => { await act('flag_report', { id }); toast('Reported. Thank you.', 'good'); }),
  openflag: (id) => act('flag_open', { open: !!id }), refreshflags: () => load('flag'), joinflag: (id) => confirmBox('Fight under this Flag?', 'You share their land, base, and treasury. Your own empire waits for you and you can return at any time.', 'Join', async () => { await act('flag_join', { id }); sfx('horn'); go('flag'); }),
  leaveflag: () => confirmBox('Leave this Flag?', 'You return to your own empire. Whatever you gave to the treasury stays here.', 'Leave', async () => { await act('flag_leave'); load('flag'); }), flagkick: (id) => confirmBox('Remove this member?', 'They return to their own empire.', 'Remove', () => act('flag_kick', { pid: id })),
  editflag: () => { F = newFlag(S.p.flag); modal(`<h2>Change your flag</h2><form data-form="reflag" class="form"><div id="fbox">${V.flagForm(F)}</div><button class="btn big gold">Save flag</button></form>`, { cls: 'wide' }); },
  fset: (id) => { const [k, v] = id.split(':'); F.f[k] = v; drawF(); }, fdrop: () => { F.url = F.blob = null; drawF(); }, unblock: async (id) => { await act('chat_block', { pid: id, on: false }); openSettings(); },
  qnow: () => act('queue_now'), qcancel: async () => { queue = null; closeModal(); await act('queue_cancel'); },
  bosssolo: (id) => act('boss_solo', { boss: id }), bossally: (id) => act('queue', { mode: 'boss', boss: id }), strikesolo: () => act('strike_solo'), strikejoint: () => act('queue', { mode: 'strike' }),
  surrender: async () => { closeModal(); await act('surrender'); },
  spectate: (id) => act('spectate', { room: id }),
  spectateleave: async () => { closeModal(); try { await act('spectate_leave'); } catch {} endView(); go('map'); },
  joinhelp: (id) => act('join_help', { room: id }), home: () => { closeModal(); endView(); },
  again: async () => {
    const a = again; closeModal(); endView();
    if (a.kind === 'boss') return a.human ? act('queue', { mode: 'boss', boss: a.boss }) : act('boss_solo', { boss: a.boss });
    if (a.kind === 'strike') return S.alliance?.target ? act('strike_solo') : toast('The campaign is over. Choose a new target.');
    return a.kind === 'duel' ? act('queue', { mode: '1v1', wager: S.wager }) : a.kind === 'allied' ? act('queue', { mode: '2v2' }) : act('practice', { mode: a.mode, difficulty: a.difficulty });
  },
  claim: async (id) => { const r = await act('claimQuest', { id }); if (r.reward.unit) rewardModal('Quest complete', r.reward, esc(r.name)); else { sfx('coin'); toast(`${r.name}: ${Object.entries(r.reward).filter(([k]) => k !== 'overflowGold').map(([k, v]) => `+${num(v)} ${k}`).join(', ')}`, 'good'); } },
  unit: (id) => detail(id), todeck: async (id) => { closeModal(); if (S.p.deck.length < (S.p.slots ?? D.DECK_SIZE)) { await act('setDeck', { deck: [...S.p.deck, id] }); sfx('card'); return toast(`${D.UNITS[id].name} joined the deck`, 'good'); } S.swap = id; go('armory', 'soldiers'); S.swap = id; screen(); }, swapoff: () => { S.swap = null; screen(); },
  swapin: async (id) => { const deck = S.p.deck.map((x) => (x === id ? S.swap : x)); S.swap = null; await act('setDeck', { deck }); sfx('card'); toast('Deck updated', 'good'); },
  upunit: async (id) => { const r = await act('upgradeUnit', { unit: id }); sfx('upgrade'); toast(`${D.UNITS[id].name} level ${r.lvl}: HP ${num(r.before.hp)} → ${num(r.after.hp)}, Damage ${num(r.before.dmg)} → ${num(r.after.dmg)}`, 'good'); $('.dpic')?.classList.add('flash'); },
  upfac: async (id) => { const r = await act('upgradeFacility', { fac: id }); sfx('upgrade'); toast(`${D.FACILITIES[id].name} is now level ${r.lvl}`, 'good'); },
  buypack: async (id) => { const r = await act('buyPack', { pack: id }); openPackShow(D.PACKS[id], r.cards); },
  buyskin: async (id) => { await act('buySkin', { skin: id }); sfx('upgrade'); toast(`${(D.SKINS[id] || D.CASTLES[id]).name} bought and equipped`, 'good'); },
  equip: async (id) => { await act('equipSkin', { skin: id }); sfx('card'); }, equipclose: async (id) => { await act('equipSkin', { skin: id }); sfx('upgrade'); closeModal(); }, unequip: async (id) => { await act('equipSkin', { skin: null, unit: id }); sfx('card'); },
  buyitem: async (id) => { const r = await act('buyItem', { item: id }); sfx('coin'); toast(r.reward ? `${D.GOLD_ITEMS[id].name}: ${Object.entries(r.reward).map(([k, v]) => `+${num(v)} ${k}`).join(', ')}` : `${D.GOLD_ITEMS[id].name} active for ${r.left} battles`, 'good'); },
  buygold: async (id) => { const r = await act('buyGold', { bundle: id }); sfx('coin'); toast(`+${num(r.gold)} Gold`, 'good'); },
    buyspin: async () => { const r = await act('buySpin'); sfx('coin'); toast(`Extra spin added. You have ${r.extra}.`, 'good'); },
  dospin: async () => {
    if (spinning) return; spinning = true; $('#spinbtn').disabled = true;
    try {
      const r = await act('spin'); await spinWheel($('#wheel'), r.index);
      spinning = false; render(); sfx('prize');
      if (r.cards) openPackShow(D.PACKS[r.pack], r.cards); else if (r.skin) skinModal(r.skin); else rewardModal('You won!', r.reward, esc(r.label));
    } finally { spinning = false; if (S.tab === 'spin') render(); }
  },
  buygems: async (id) => { const r = await fetch('/api/stripe/checkout', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${net.token}` }, body: JSON.stringify({ bundle: id }) }), j = await r.json(); if (!r.ok) throw new Error(j.error); location.href = j.url; },
  allist: () => load('alliance'), aljoin: async (id) => { await act('al_join', { id }); sfx('horn'); toast('Welcome to the alliance', 'good'); },
  alleave: () => confirmBox('Leave this alliance?', 'You keep everything you earned, but lose your place in any running campaign.', 'Leave', async () => { await act('al_leave'); load('alliance'); }),
  emb: (id) => { S.emb = id; screen(); }, embc: (id) => { S.embc = id; screen(); },
  alrole: (id, el) => act('al_role', { pid: id, role: el.dataset.role }), alkick: (id) => confirmBox('Remove this member?', 'They can ask to join again later.', 'Remove', () => act('al_kick', { pid: id })),
  picktarget: async () => { const { rivals } = await act('al_rivals'); modal(`<h2>Choose your Alliance Target</h2><p class="sub">Higher-level Flags take longer to break and pay more.</p><ul class="wlist">${rivals.map((r) => `<li>${flagEl(r, 'big')}<div><b>${esc(r.name)}</b><small>${r.ai ? 'AI warlord' : 'Rival Flag'}, level ${r.level}, ${r.fort ? esc(fortDesign(r.fort).name) : D.TIERS[r.tier].short}</small></div><button class="btn sm crimson" data-act="settarget" data-id="${esc(r.id)}">Target</button></li>`).join('')}</ul>`, { cls: 'wide' }); },
  settarget: async (id) => { await act('al_target', { id }); sfx('horn'); closeModal(); }, endwar: () => confirmBox('Call off the campaign?', 'All progress against this target is lost.', 'Call off', () => act('al_endwar')),
};
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-act]'); if (!b || b.disabled) return; if (b.closest('#chatbox')) openChat(false);
  const f = A[b.dataset.act]; if (!f) return; if (busy && !['close', 'go', 'qcancel'].includes(b.dataset.act)) return;
  if (!['upunit', 'upfac', 'unit', 'repair'].includes(b.dataset.act)) sfx('click');
  busy = true; try { const r = f(b.dataset.id, b); busy = b.dataset.act !== 'dospin' && r instanceof Promise; await r; } catch (er) { toast(er.message, 'bad'); } finally { busy = false; if (!modalOpen() && afterModal && !view) { const g = afterModal; afterModal = null; g(); } }
});
document.addEventListener('submit', async (e) => {
  const f = e.target.dataset.form; if (!f) return; e.preventDefault();
  try {
    if (f === 'fsearch') findFlags($('#fsearch').value, true);
    if (f === 'devkey') { const key = $('#dev-key').value; dev = await act('dev_unlock', { key }); devKey = key; $('#devbox').innerHTML = ''; drawDev(); toast('Dev tools unlocked', 'good'); }
    if (f === 'terrname') { const r = await act('terr_rename', { tile: e.target.dataset.tile, name: $('#t-name').value }); closeModal(); sfx('horn'); toast(`This land is now called ${r.name}`, 'good'); }
    if (f === 'name') { await act('rename', { name: $('#w-name').value }); closeModal(); sfx('horn'); }
    if (f === 'setup') {
      const err = $('#s-err'); err.textContent = '';
      try { await act('setup_flag', { name: $('#s-flag').value, player: $('#s-name').value, flag: F.f }); } catch (x) { err.textContent = x.message; return; }
      if (F.blob) await sendFlag(F.blob).catch((x) => toast(`${x.message}. Your designed flag is flying instead.`, 'bad'));
      $('#intro').hidden = true; $('#intro').innerHTML = ''; $('#app').inert = false; $('#chatbox').hidden = false; sfx('victory'); render(); load('home');
      modal(`<div class="hello"><div class="trio">${['gatewarden', 'vowblade', 'reedbow'].map((u) => `<canvas class="pt live" data-unit="${u}"></canvas>`).join('')}</div><h2>${esc(S.p.flag.name)} rises</h2><p>You start with a timber fort, a handful of weak soldiers, and three scraps of land. Battles go turn by turn, like chess. Each turn you take one action: deploy a soldier, build something, or tap one of your units to attack, defend, or advance.</p><button class="btn big gold" data-act="firstfight">Fight a first battle</button><button class="btn" data-act="close">Look around first</button></div>`);
    }
    if (f === 'reflag') { if (F.blob) await sendFlag(F.blob); else await act('flag_design', { flag: F.f }); closeModal(); sfx('horn'); toast('Your new flag is flying', 'good'); }
    if (f === 'invite') { const r = await act('flag_invite', { who: $('#inv-name').value }); $('#inv-name').value = ''; toast(`${r.name} was invited`, 'good'); }
    if (f === 'give') { await act(e.submitter?.value === 'take' ? 'flag_take' : 'flag_give', { what: $('#tre-what').value, n: +$('#tre-n').value }); sfx('coin'); }
    if (f === 'alcreate') { await act('al_create', { name: $('#al-name').value, tag: $('#al-tag').value, desc: $('#al-desc').value, emblem: S.emb, color: S.embc }); sfx('horn'); toast('Your alliance is founded', 'good'); }
  } catch (er) { toast(er.message, 'bad'); }
});
document.addEventListener('pointerdown', (e) => { if (!e.target.closest('.fsearch')) hideHits(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && e.target.id === 'fsearch') { hideHits(); e.target.blur(); } });
document.addEventListener('input', (e) => { if (e.target.id === 'fsearch') findFlags(e.target.value); if (e.target.id === 'v-music') setAudio({ music: +e.target.value }); if (e.target.id === 'v-sfx') { setAudio({ sfx: +e.target.value }); } });
document.addEventListener('change', async (e) => {
  const t = e.target;
  try {
    if (t.id === 'flag-file' && t.files[0]) { const c = await cropFlag(t.files[0], D.FLAG_IMG_MAX); F.url = c.url; F.blob = c.blob; drawF(); }
    if (t.dataset.perm) { const [rank, perm] = t.dataset.perm.split(':'); await act('flag_perm', { rank, perm, on: t.checked }); }
    if (t.dataset.rank) await act('flag_rank', { pid: t.dataset.rank, rank: t.value });
  } catch (x) { toast(x.message, 'bad'); }
});
for (const ev of ['pointerdown', 'pointerup', 'click', 'keydown']) addEventListener(ev, unlock, { capture: true });
addEventListener('resize', () => { if (S.tab === 'spin' && !spinning && $('#wheel')) drawWheel($('#wheel')); });
onArt(() => { if (S.tab === 'spin' && !spinning && $('#wheel')) drawWheel($('#wheel')); });

/* ------------------------------------------------------------------- boot */
const show = opening({ onMusic: () => { if (!view) music('menu'); } });
initChat(); embers($('#embers')); render(); connect();
if (S.p) $('#boot').hidden = true;
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('/sw.js').catch(() => {});
