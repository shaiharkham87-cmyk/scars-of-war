// The Territories screens: the list of all land, one territory with its living scene, and the soldiers' muster sheet.
import * as D from '../shared/data.js';
import * as R from '../shared/territory.js';
import { BIOMES, SPOTS } from '../shared/worldgen.js';
import { esc, num, icon, price, portrait, basePic } from './ui.js';
import { span, countdown, fortPlan } from './fort.js';
import { postTier } from './outpost.js';

const NAME = { ...D.MAT_NAMES, gold: 'Gold', shards: 'Shards' }, pct = (x) => `${Math.round(x * 100)}%`, one = (n) => (Math.round(n * 10) / 10).toLocaleString('en-US');
export const find = (S, k) => S.terr?.list.find((t) => t.k === k);
/** Storage right now: what the server last said, plus the time since then at the same pace. */
export const stored = (S, t) => R.fill(t.store, { rate: t.rate, cap: t.storeCap }, (S.now() - t.at) / 3600000);
export const fullness = (S, t) => { const s = stored(S, t), c = Object.entries(t.storeCap); return c.length ? Math.min(1, Math.max(...c.map(([m, n]) => (s[m] || 0) / n))) : 0; };
const waiting = (S, list) => { const o = {}; for (const t of list) for (const [m, n] of Object.entries(stored(S, t))) o[m] = (o[m] || 0) + Math.floor(n + 1e-9); return o; };
const rates = (t) => Object.entries(t.rate).map(([m, n]) => `<span class="chip" title="${NAME[m]} per hour">${icon(m)} ${one(n)}/h</span>`).join('');
const place = (t) => `${t.spot ? `${SPOTS[t.spot].name}, ` : ''}${BIOMES[t.biome].name}`;
const tierOf = (S, t) => (t.home ? S.p.flag.base.tier : postTier(t.level));
const clockOf = (S, t) => `<span data-build="${t.build.until}">${countdown(Math.max(0, t.build.until - S.now()))}</span>`;
const go = (t) => `<button class="btn sm" data-act="visit" data-id="${t.k}">${icon('map')} Jump to map</button>`;

const RULE = 'Soldiers you station guard their land and work there. They still count toward your army size and perks, but they cannot fight in your deck. Only free soldiers march into battle.';

/* ------------------------------------------------------------------- list */
function card(S, t) {
  const p = S.p, full = fullness(S, t), plain = Object.values(stored(S, t)).some((n) => n >= 1);
  const state = t.build ? `<span class="tstate busy">${icon('hammer')} Level ${t.build.to} in ${clockOf(S, t)}</span>` : t.next ? `<span class="tstate">${icon('hammer')} Level ${t.next.level} takes ${span(t.next.time)}</span>` : `<span class="tstate">${icon('star')} Highest level</span>`;
  return `<li class="tcard ${t.home ? 'home' : ''}"><button class="tpic b-${t.biome}" data-act="terropen" data-id="${t.k}" aria-label="Open ${esc(t.name)}">${basePic(tierOf(S, t), { castle: p.castle, flag: p.flag, ruin: t.home && p.flag.base.destroyed, scars: t.home && D.scars(p.flag.base, p.flag.base.max), level: t.home ? D.fortLevel(p.flag.base) : D.firstLevel(tierOf(S, t)) })}<span class="tlvl"><small>${t.home ? 'Fort' : 'Level'}</small><b>${t.level}</b></span>${t.home ? `<span class="thome">${icon('home')} Home</span>` : ''}</button>
    <div class="tinfo"><div class="tname"><b>${esc(t.name)}</b><small>${place(t)}, X ${t.x}, Y ${t.y}</small></div>
      <div class="chips">${rates(t)}<span class="chip ${t.soldiers ? '' : 'none'}" title="Stationed soldiers">${icon('recruits')} ${num(t.soldiers)} / ${num(t.cap)}</span></div>
      <div class="tstore"><div class="bar ${full >= 1 ? 'redbar' : 'goldbar'}"><i data-full="${t.k}" style="transform:scaleX(${full})"></i></div><small><span data-fulltext="${t.k}">${full >= 1 ? 'Storage full' : `Storage ${pct(full)}`}</span></small></div>${state}
      <div class="tbtns"><button class="btn sm gold" data-act="terropen" data-id="${t.k}">Open</button><button class="btn sm" data-act="terrcollect" data-id="${t.k}" ${plain ? '' : 'disabled'} data-can="${t.k}">Collect</button>${go(t)}</div></div></li>`;
}
/** Every soldier type: how many are free, and where the others are. */
function muster(S) {
  const p = S.p, T = S.terr, where = {}; for (const t of T.list) for (const [u, n] of Object.entries(t.mine)) (where[u] ||= []).push([t, n]);
  const ids = Object.keys(p.army).filter((u) => p.army[u] > 0 && D.UNITS[u]).sort((a, b) => (where[b] ? 1 : 0) - (where[a] ? 1 : 0) || p.army[b] - p.army[a]);
  return `<section class="panel"><div class="ptitle"><h2>Where your soldiers are</h2><span class="timer"><b>${num(p.armySize - Object.values(T.stationed).reduce((a, b) => a + b, 0))}</b> free of ${num(p.armySize)}</span></div><p class="sub">${RULE}</p><ul class="muster" data-keep="muster">${ids.map((u) => `<li>${portrait(u, p.equip?.[u])}<div><b>${esc(D.UNITS[u].name)}</b><small>${(where[u] || []).map(([t, n]) => `<button class="tlink" data-act="terropen" data-id="${t.k}">${esc(t.name)} ${num(n)}</button>`).join('') || 'All with the army'}</small></div><span class="mfree"><b>${num(T.free[u] || 0)}</b><small>free</small></span><span class="mfree"><b>${num(T.stationed[u] || 0)}</b><small>stationed</small></span></li>`).join('')}</ul></section>`;
}
export function territories(S) {
  const T = S.terr; if (!T) return '<div class="shead"><div><h1>Territories</h1><p>Riding out to your land…</p></div></div>';
  const t = S.land && find(S, S.land); if (t) return detail(S, t);
  const p = S.p, wait = waiting(S, T.list), any = Object.values(wait).some((n) => n > 0), team = p.flag.roster.length > 1;
  return `<div class="shead"><div><h1>Territories</h1><p>${num(T.list.length)} ${T.list.length === 1 ? 'territory' : 'territories'} under ${esc(p.flag.name)}</p></div></div>
    <section class="panel tsum"><div><h2>Waiting in storage</h2><div class="chips">${Object.keys(NAME).filter((m) => p.flag.income[m] || wait[m]).map((m) => `<span class="chip">${icon(m)} <b data-wait="${m}">${num(wait[m])}</b><i>+${one(p.flag.income[m] || 0)}/h</i></span>`).join('')}</div><small>Goods pile up even while you are away, for up to ${R.STORE_HOURS} hours. ${team ? 'They go to the shared treasury.' : ''}</small></div><button class="btn big gold" data-act="terrcollect" ${any ? '' : 'disabled'} data-can="all">Collect all</button></section>
    <ul class="tlist">${T.list.map((x) => card(S, x)).join('')}</ul>${muster(S)}`;
}

/* ---------------------------------------------------------- one territory */
function upgrade(S, t) {
  const p = S.p, can = S.terr.build, title = (h, tag) => `<div class="ptitle"><h2>${h}</h2>${tag ? `<span class="tag">${tag}</span>` : ''}</div>`;
  if (t.build) return `${title(`Building level ${t.build.to}`)}<div class="fclock"><div class="fclockh"><b>${icon('hammer')} Time left</b><strong data-build="${t.build.until}">${countdown(Math.max(0, t.build.until - S.now()))}</strong></div><div class="bar goldbar"><i data-buildbar="${t.build.at}:${t.build.until}" style="transform:scaleX(${Math.min(1, Math.max(0, (S.now() - t.build.at) / (t.build.until - t.build.at)))})"></i></div>
    <small>${t.speed > 1 ? `${num(t.soldiers)} soldiers are helping: work runs ${pct(t.speed - 1)} faster.` : 'Station soldiers here to finish sooner.'}</small><button class="btn big gold" data-act="${t.home ? 'fortspeed' : 'terrspeed'}" data-id="${t.k}" ${can ? '' : 'disabled'}>Finish now <span class="price">${icon('gems')}<b data-speed="${t.build.until}">${num(D.speedGems(t.build.until - S.now()))}</b></span></button></div>`;
  if (!t.next) return `${title('Highest level', `Level ${t.level}`)}<p class="sub">Nothing is left to build here.</p>`;
  if (t.home) { const n = fortPlan(p); return `${title(`Next: Fort Level ${t.next.level}`, `Takes ${span(t.next.time)}`)}<p class="sub">Your home grows with your fort.${n.why ? ` ${esc(n.why)}` : ''}</p><button class="btn big gold" data-act="go" data-id="fort">${icon('fort')} Open the Fort</button>`; }
  const pool = p.flag.roster.length > 1 && p.flag.can.canSpendTreasury ? p.flag.treasury : {}, have = (k) => (p.devInfinite ? Infinity : (k === 'gold' ? p.gold : p.mats[k] || 0) + (pool[k] || 0)), s = R.shortOf(t.next.cost, have), l = t.next.level, will = R.levelBonus(l) / R.levelBonus(t.level);
  const rows = [['quests', 'Goods per hour', Object.entries(t.rate).map(([m, n]) => `${one(n)} ${NAME[m]}`).join(', '), Object.values(t.rate).map((n) => one(n * will)).join(', ')], ['armory', 'Fort HP when attacked', `+${pct(t.defence.hp)}`, `+${pct(R.defence(l, t.soldiers))}`], ['recruits', 'Room for soldiers', num(t.cap), num(R.soldierCap(l))]];
  return `${title(`Next: level ${l}`, `of ${t.max}`)}<dl class="ffeat">${rows.map(([ic, a, b, c]) => `<div class="up"><dt>${icon(ic)}${a}</dt><dd>${b} <em>→</em> <b>${c}</b></dd></div>`).join('')}</dl>
    <h3>Cost</h3><ul class="fcost">${Object.entries(t.next.cost).map(([k, c]) => `<li class="${s.short[k] ? 'no' : 'ok'}">${icon(k)}<div><b>${num(c)}</b><small>You have ${p.devInfinite ? '∞' : num(have(k))}</small></div>${s.short[k] ? `<em>${num(s.short[k])} short</em>` : icon('check')}</li>`).join('')}</ul>
    <p class="ftime">${icon('clock')} Takes <b>${span(t.next.time)}</b>${t.speed > 1 ? `<span>with soldiers working ${pct(t.speed - 1)} faster</span>` : '<span>less with soldiers stationed here</span>'}</p>${can ? '' : `<p class="lockbox">${icon('lock')} Your rank in this Flag cannot order building work.</p>`}
    <div class="row"><button class="btn big gold" data-act="terrup" data-id="${t.k}:${l}" ${can && !s.poor ? '' : 'disabled'}>${icon('hammer')} Upgrade</button>${s.poor ? `<button class="btn big" data-act="terrupgems" data-id="${t.k}:${l}" ${can ? '' : 'disabled'}>Pay missing with ${price('gems', s.gems, p.gems)}</button>` : ''}</div>`;
}
function detail(S, t) {
  const now = stored(S, t), f = S.p.flag, any = Object.values(now).some((n) => n >= 1), team = f.roster.length > 1, kinds = Object.entries(t.all).sort((a, b) => b[1] - a[1]), nextGuard = R.GUARD_STEPS.find((x) => x > t.soldiers);
  return `<button class="btn sm tback" data-act="terrback">${icon('undo')} All territories</button>
    <section class="fhero tscene"><canvas id="outpost" role="img" aria-label="${esc(t.name)}: ${t.soldiers ? `${t.soldiers} soldiers gathering around the fort` : 'the fort, with nobody stationed yet'}"></canvas>
      <div class="fplate"><span class="fbadge" aria-hidden="true"><small>${t.home ? 'Fort' : 'Level'}</small><b>${t.level}</b></span><div><h1>${esc(t.name)}</h1><p>${t.home ? 'Home territory. ' : ''}${place(t)}, X ${t.x}, Y ${t.y}</p><div class="row tplate"><button class="btn sm" data-act="terrname" data-id="${t.k}" ${S.terr.build ? '' : 'disabled'}>Rename</button>${go(t)}</div></div></div>
      ${t.soldiers ? '' : `<p class="tempty">Nobody is stationed here yet. <button class="btn sm gold" data-act="terrassign" data-id="${t.k}">Assign soldiers</button></p>`}</section>
    <div class="grid2 fgrid"><div><section class="panel"><div class="ptitle"><h2>Storehouse</h2><span class="timer">Holds ${R.STORE_HOURS} hours of work</span></div><ul class="tgoods">${Object.keys(t.rate).map((m) => `<li>${icon(m)}<div><b><span data-store="${t.k}:${m}">${num(Math.floor((now[m] || 0) + 1e-9))}</span> <i>/ ${num(t.storeCap[m])} ${NAME[m]}</i></b><div class="bar goldbar"><i data-storebar="${t.k}:${m}" style="transform:scaleX(${Math.min(1, (now[m] || 0) / t.storeCap[m])})"></i></div></div><em>+${one(t.rate[m])}/h</em></li>`).join('')}</ul>
        <button class="btn big gold wide" data-act="terrcollect" data-id="${t.k}" ${any ? '' : 'disabled'} data-can="${t.k}">Collect</button>${team ? '<p class="note">Goods go to the shared treasury.</p>' : ''}${t.home && f.base.destroyed ? '<p class="note">Your fort lies in ruins, so all land gathers at half pace.</p>' : ''}</section>
      <section class="panel" id="terrup">${upgrade(S, t)}</section></div>
      <div><section class="panel"><div class="ptitle"><h2>Soldiers</h2><span class="timer"><b>${num(t.soldiers)}</b> of ${num(t.cap)}</span></div>${kinds.length ? `<ul class="tcrew">${kinds.map(([u, n]) => `<li title="${esc(D.UNITS[u].name)}">${portrait(u, S.p.equip?.[u])}<b>${num(n)}</b></li>`).join('')}</ul>` : '<p class="sub">Station soldiers to gather more, build faster, and guard this land.</p>'}
        <dl class="ffeat"><div><dt>${icon('quests')}Gathering</dt><dd>+${pct(t.gather)} <em>of ${pct(1.5)}</em></dd></div><div><dt>${icon('hammer')}Building speed</dt><dd>+${pct(t.speed - 1)} <em>of ${pct(1)}</em></dd></div></dl><p class="note">Each extra soldier helps a little less than the one before. 90 soldiers reach both limits.</p>
        <button class="btn big gold wide" data-act="terrassign" data-id="${t.k}">${icon('recruits')} Assign soldiers</button><p class="note">${RULE}</p></section>
      <section class="panel"><div class="ptitle"><h2>Defences</h2></div><dl class="ffeat"><div><dt>${icon('armory')}Extra fort HP</dt><dd>+${pct(t.defence.hp)}</dd></div><div><dt>${icon('battle')}Guards in battle</dt><dd>${t.defence.guards} of 3</dd></div></dl>
        <p class="note">${t.home ? 'Your home can never be taken. When a war is fought for gems or materials, this garrison helps to defend it.' : 'This land is fought over when it is the nearest to your opponent in a land wager or land war, or when an alliance strikes it. Its walls and garrison then protect your base before the fort itself is hurt.'} ${nextGuard ? `With ${nextGuard} soldiers here, ${t.defence.guards ? 'one more guard joins' : 'a guard joins'} the field for free.` : ''}</p></section></div></div>`;
}

/* ----------------------------------------------------------- muster sheet */
export function assignSheet(S, k) {
  const t = find(S, k), p = S.p, T = S.terr; if (!t) return '<h2>Soldiers</h2><p class="sub">This territory is no longer yours.</p>';
  const room = Math.max(0, t.cap - t.soldiers), ids = Object.keys(p.army).filter((u) => p.army[u] > 0 && D.UNITS[u]).sort((a, b) => (t.mine[b] || 0) - (t.mine[a] || 0) || (T.free[b] || 0) - (T.free[a] || 0));
  const plus = (u, n, max, l = `+${n}`) => `<button class="btn sm" data-act="terradd" data-id="${u}:${n}" ${n > 0 && n <= max ? '' : 'disabled'} aria-label="Station ${n} ${esc(D.UNITS[u].name)}">${l}</button>`, minus = (u, n, here, l = `−${n}`) => `<button class="btn sm" data-act="terrsub" data-id="${u}:${n}" ${n > 0 && n <= here ? '' : 'disabled'} aria-label="Recall ${n} ${esc(D.UNITS[u].name)}">${l}</button>`;
  return `<div id="assign" data-tile="${k}"><h2>Soldiers at ${esc(t.name)}</h2><div class="asum"><div><small>Stationed</small><b>${num(t.soldiers)} / ${num(t.cap)}</b></div><div><small>Gathering</small><b>+${pct(t.gather)}</b></div><div><small>Building</small><b>+${pct(t.speed - 1)}</b></div><div><small>Fort HP</small><b>+${pct(t.defence.hp)}</b></div></div><div class="bar goldbar"><i style="transform:scaleX(${Math.min(1, t.soldiers / t.cap)})"></i></div>
    <p class="sub">${RULE} A soldier in your deck always keeps at least 1 free.</p>
    <ul class="alist">${ids.map((u) => { const free = T.free[u] || 0, here = t.mine[u] || 0, away = (T.stationed[u] || 0) - here, deck = p.deck.includes(u), max = Math.min(room, Math.max(0, free - (deck ? 1 : 0))); return `<li data-unit-row="${u}">${portrait(u, p.equip?.[u])}<div class="aname"><b>${esc(D.UNITS[u].name)}</b><small><span><b>${num(free)}</b> free</span><span><b>${num(here)}</b> here</span>${away ? `<span><b>${num(away)}</b> elsewhere</span>` : ''}${deck ? '<span class="adeck">In deck</span>' : ''}</small></div><div class="abtns">${minus(u, here, here, 'All back')}${minus(u, 1, here)}${plus(u, 1, max)}${plus(u, 10, max)}${plus(u, max, max, 'Max')}</div></li>`; }).join('')}</ul>
    <div class="row"><button class="btn" data-act="terrrecall" data-id="${k}" ${Object.keys(t.mine).length ? '' : 'disabled'}>Recall everyone</button><button class="btn gold" data-act="close">Done</button></div></div>`;
}
export const renameSheet = (t) => `<h2>Rename ${t.home ? 'your home' : 'this territory'}</h2><form data-form="terrname" class="form" data-tile="${t.k}"><label>Name<input id="t-name" minlength="${R.NAME_MIN}" maxlength="${R.NAME_MAX}" required autocomplete="off" value="${esc(t.name)}"></label><button class="btn big gold">Save name</button></form>`;
/** Keep storage numbers moving between two messages from the server. */
export function tickStores(S, root) {
  const T = S.terr; if (!T) return; const at = {}, get = (k) => (at[k] ||= { t: find(S, k), s: find(S, k) && stored(S, find(S, k)) }), all = (q, f) => { for (const e of root.querySelectorAll(q)) f(e); };
  all('[data-store]', (e) => { const [k, m] = e.dataset.store.split(':'), g = get(k); if (g.t) e.textContent = num(Math.floor((g.s[m] || 0) + 1e-9)); }); all('[data-storebar]', (e) => { const [k, m] = e.dataset.storebar.split(':'), g = get(k); if (g.t) e.style.transform = `scaleX(${Math.min(1, (g.s[m] || 0) / g.t.storeCap[m])})`; });
  all('[data-full]', (e) => { const g = get(e.dataset.full); if (g.t) e.style.transform = `scaleX(${fullness(S, g.t)})`; }); all('[data-fulltext]', (e) => { const g = get(e.dataset.fulltext); if (g.t) { const f = fullness(S, g.t); e.textContent = f >= 1 ? 'Storage full' : `Storage ${pct(f)}`; } });
  const wait = root.querySelector('[data-wait]') || root.querySelector('[data-can]') ? waiting(S, T.list) : {}; all('[data-wait]', (e) => { e.textContent = num(wait[e.dataset.wait]); }); all('[data-can]', (e) => { const g = e.dataset.can === 'all' ? null : get(e.dataset.can); e.disabled = !(g ? g.t && Object.values(g.s).some((n) => n >= 1) : Object.values(wait).some((n) => n > 0)); });
}
