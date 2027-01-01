// The Fort screen: what the fort gives now, what the next level brings, the builders' clock, and the road through all ten stages.
import * as D from '../shared/data.js';
import { fortDesign } from '../shared/forts.js';
import { esc, num, icon, price, portrait, basePic } from './ui.js';

const own = (b) => b.fort ?? D.fortLevel(b), pct = (x) => `+${Math.round((x - 1) * 100)}%`;
/** How long something takes, in the two largest units. */
export const span = (ms) => { const m = Math.max(1, Math.round(ms / 60000)), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), r = m % 60; return d ? `${d}d${h ? ` ${h}h` : ''}` : h ? `${h}h${r ? ` ${r}m` : ''}` : `${m}m`; };
/** A running clock: 2d 04:10:09 */
export const countdown = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)), d = Math.floor(s / 86400), p = (x) => String(x).padStart(2, '0'); return `${d ? `${d}d ` : ''}${p(Math.floor((s % 86400) / 3600))}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`; };
const pips = (n, cls = '') => `<span class="pips ${cls}" aria-hidden="true">${Array.from({ length: D.STAGE_LEVELS }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}</span>`;

/** Soldiers stationed at home speed the builders up. */
const pace = (p) => p.flag.terr?.speed || 1;
/** Everything about the next step: what is missing, and whether the builders can start. */
export function fortPlan(p) {
  const f = p.flag, b = f.base, level = own(b), next = level < D.MAX_FORT_LEVEL ? D.fort(level + 1) : null; if (!next) return { level, next };
  const pool = f.roster.length > 1 && f.can.canSpendTreasury ? f.treasury : {}, have = (k) => (k === 'gold' ? p.gold : p.mats[k] || 0) + (pool[k] || 0), short = {};
  if (!p.devInfinite) for (const [k, n] of Object.entries(next.cost)) if (have(k) < n) short[k] = n - have(k);
  const why = !f.mine && !f.can.canSpendTreasury ? 'Your rank in this Flag cannot order building work.' : b.destroyed ? 'Rebuild your fort before you upgrade it.' : f.level < next.needs ? `${next.name} needs Flag Level ${next.needs}. You are level ${f.level}.` : '';
  return { level, next, have, short, why, poor: Object.keys(short).length > 0, gems: D.supplyGems(short), ready: !b.build && !why };
}
export const fortReady = (p) => { const n = fortPlan(p); return !!n.ready && !n.poor; };

const guns = (f, k) => { const g = f.def.filter((d) => d.kind === k); return g.length ? `${g.length} × ${g[0].dmg}, range ${g[0].range}` : 'None'; };
const ROWS = [
  ['hp', 'Castle HP', (f, p) => num(D.fortMax(f.level, p.fac.walls))], ['tower', 'Watchtowers, damage', (f) => guns(f, 'tower')], ['range', 'Cannons, damage', (f) => guns(f, 'cannon')],
  ['hammer', 'Structure slots in battle', (f) => f.slots], ['quests', 'Structures you can craft', (f) => f.structures.length], ['armory', 'Garrison in battle', (f) => (f.guards ? `${f.guards} × level ${f.guardLevel}` : 'None')],
  ['recruits', 'Extra army room', (f) => `+${num(f.garrison)}`], ['star', 'Recruits from battles', (f) => pct(f.army)], ['gold', 'Land income', (f) => pct(f.income)], ['gear', 'Facility level cap', (f) => f.facilities], ['sword', 'Soldier training cap', (f) => `Level ${f.training}`],
];
/** New things a level opens, as [icon or picture, title, text]. Plain number bumps are left to the feature list. */
function unlocks(level, p) {
  const f = D.fort(level), was = D.fort(level - 1), out = [], unit = f.stage > was.stage && D.STAGE_SOLDIERS[f.stage]; if (level < 2) return out;
  if (unit) out.push([portrait(unit), D.UNITS[unit].name, p.units[unit] ? 'More of this soldier join your army' : 'This soldier joins your army']);
  for (const k of f.structures) if (!was.structures.includes(k)) out.push([`<img src="/assets/structs/${k}.png" alt="">`, D.STRUCTURES[k].name, `New to craft. ${D.STRUCTURES[k].desc}`]);
  if (f.slots > was.slots) out.push([icon('hammer'), `Structure slot ${f.slots}`, 'Keep one more structure standing in battle']);
  for (const [k, n] of [['tower', 'watchtower'], ['cannon', 'cannon']]) { const c = (x) => x.def.filter((d) => d.kind === k).length; if (c(f) > c(was)) out.push([icon(k === 'tower' ? 'tower' : 'range'), `One more ${n}`, `Your fort now fires ${c(f)} of them every round`]); }
  if (f.guards > was.guards) out.push([icon('armory'), f.guards > 1 ? 'A bigger garrison' : 'A garrison', `${f.guards} free ${f.guards > 1 ? 'soldiers defend' : 'soldier defends'} your fort from round 1`]);
  if (f.facilities > was.facilities) out.push([icon('gear'), `Facilities to level ${f.facilities}`, 'Barracks, War Forge, Command Spire, and Masons\' Yard']);
  return out;
}
const unlockList = (list) => `<ul class="funlock">${list.map(([pic, t, d]) => `<li><span class="fpic">${pic}</span><div><b>${esc(t)}</b><small>${esc(d)}</small></div></li>`).join('')}</ul>`;
const townPic = (b, p, cls = '') => { const level = b.level || (b.lvl != null ? D.fortLevel(b) : D.firstLevel(b.tier || 1)); return '<canvas class="pt live ' + cls + '" role="img" aria-label="' + fortDesign(level).name + '" data-town="' + esc(JSON.stringify({ tier: b.tier || D.stageOf(level), lvl: b.lvl, fortLevel: level, castle: p.castle, ruin: !!b.destroyed, scars: (b.max && D.scars(b, b.max)) || undefined, flag: { id: p.flag.id, v: p.flag.v, c1: p.flag.c1, c2: p.flag.c2, p: p.flag.p, e: p.flag.e } })) + '"></canvas>'; };

function building(S, f) {
  const b = S.p.flag.base, k = b.build, left = Math.max(0, k.until - S.now()), gems = D.speedGems(left);
  return `<div class="fclock"><div class="fclockh"><b>${icon('hammer')} Building ${f.stage > b.tier ? esc(f.name) : `level ${f.lvl}`}</b><strong data-build="${k.until}">${countdown(left)}</strong></div>
    <div class="bar goldbar"><i data-buildbar="${k.at}:${k.until}" style="transform:scaleX(${Math.min(1, 1 - left / (k.until - k.at))})"></i></div>
    <small>${b.destroyed ? 'The builders are waiting. Rebuild your fort so they can finish.' : `The builders keep working while you are away.${pace(S.p) > 1 ? ` Soldiers at home make them ${Math.round((pace(S.p) - 1) * 100)}% faster.` : ''}`}</small>
    <button class="btn big gold" data-act="fortspeed" ${b.destroyed ? 'disabled' : ''}>Finish now <span class="price">${icon('gems')}<b data-speed="${k.until}">${num(gems)}</b></span></button></div>`;
}
function costs(S, n) {
  const p = S.p; return `<h3>Cost</h3><ul class="fcost">${Object.entries(n.next.cost).map(([k, c]) => { const ok = !n.short[k]; return `<li class="${ok ? 'ok' : 'no'}">${icon(k)}<div><b>${num(c)}</b><small>${p.devInfinite ? 'You have ∞' : `You have ${num(n.have(k))}`}</small></div>${ok ? icon('check') : `<em>${num(n.short[k])} short</em>`}</li>`; }).join('')}</ul>
    <p class="ftime">${icon('clock')} Takes <b>${span(n.next.time / pace(p))}</b><span>or finish at once for ${price('gems', D.speedGems(n.next.time / pace(p)))}</span></p>
    ${n.why ? `<p class="lockbox">${icon('lock')} ${esc(n.why)}</p>` : ''}
    <div class="row"><button class="btn big gold" data-act="fortup" ${n.ready && !n.poor ? '' : 'disabled'}>${icon('hammer')} Upgrade</button>${n.poor ? `<button class="btn big" data-act="fortgems" ${n.ready ? '' : 'disabled'}>Pay missing with ${price('gems', n.gems, p.gems)}</button>` : ''}</div>`;
}
/** One of the ten stages on the road: shown small, opened with a tap. */
function levelCard(level, current, p) {
  const d = fortDesign(level), done = level <= current, here = level === current;
  return '<li><button class="fstage ' + (here ? 'here' : done ? 'done' : 'ahead') + '" data-act="fortstage" data-id="' + D.stageOf(level) + '" ' + (here ? 'aria-current="step"' : '') + '>' + basePic(D.stageOf(level), { castle: p.castle, flag: done ? p.flag : undefined, level }) + '<b>' + esc(d.name) + '</b><small>Level ' + level + '</small><em>' + (here ? 'You are here' : done ? 'Built' : 'Level ' + level) + '</em></button></li>';
}
function eraRoad(level, p) {
  const eras = [];
  for (let n = 1; n <= D.MAX_FORT_LEVEL; n++) {
    const d = fortDesign(n);
    if (!eras.length || eras[eras.length - 1].name !== d.era) eras.push({ name: d.era, levels: [] });
    eras[eras.length - 1].levels.push(n);
  }
  return eras.map((era) => '<section class="fera"><h3>' + esc(era.name) + '</h3><ol class="fstages">' + era.levels.map((n) => levelCard(n, level, p)).join('') + '</ol></section>').join('');
}
export function fort(S) {
  const p = S.p, b = p.flag.base, n = fortPlan(p), now = D.fort(n.level), next = n.next, up = next && next.stage > now.stage, hp = b.destroyed ? 0 : b.hp / b.max;
  const news = next ? unlocks(next.level, p) : [], rows = ROWS.map(([ic, l, get]) => { const a = get(now, p), c = next && get(next, p); return `<div class="${next && a !== c ? 'up' : ''}"><dt>${icon(ic)}${l}</dt><dd>${a}${next && a !== c ? ` <em>→</em> <b>${c}</b>` : ''}</dd></div>`; }).join('');
  return `<section class="fhero">${townPic(b, p)}<div class="fplate"><span class="fbadge" aria-hidden="true"><small>Fort</small><b>${n.level}</b></span><div><h1>${esc(fortDesign(now.level).name)}</h1><p>${esc(fortDesign(now.level).era)} era, Fort Level ${now.level} of ${D.MAX_FORT_LEVEL}</p>${pips(now.lvl, 'big')}</div></div>
      <div class="fhp ${b.destroyed ? 'down' : ''}"><div><b>${b.destroyed ? 'Destroyed' : `${num(b.hp)} / ${num(b.max)} HP`}</b>${hp < 1 ? `<button class="btn sm gold" data-act="fortrepair">${icon('hammer')} ${b.destroyed ? 'Rebuild' : 'Repair'}</button>` : ''}</div><div class="bar ${hp < 1 ? 'redbar' : 'goodbar'}"><i style="transform:scaleX(${hp})"></i></div></div></section>
    <div class="grid2 fgrid"><section class="panel fnext">${next ? `<div class="ptitle"><h2>Next: ${esc(fortDesign(next.level).name)}</h2><span class="tag">Fort Level ${next.level}</span></div>
      <div class="fprev ${up ? 'new' : ''}">${basePic(next.stage, { castle: p.castle, flag: p.flag, cls: 'live', level: next.level })}<span class="fbadge"><small>Fort</small><b>${next.level}</b></span></div><p class="sub">${esc(fortDesign(next.level).desc)}</p>
      ${news.length ? `<h3>Unlocks</h3>${unlockList(news)}` : ''}${b.build ? building(S, next) : costs(S, n)}` : `<div class="ptitle"><h2>Fort complete</h2><span class="tag ok">Top level</span></div><div class="fprev new">${basePic(now.stage, { castle: p.castle, flag: p.flag, cls: 'live', level: now.level })}</div><p class="sub">The greatest stronghold in the realm. All ${D.MAX_FORT_LEVEL} Fort Levels are yours.</p>`}</section>
      <div><section class="panel fnow"><div class="ptitle"><h2>What your fort gives</h2>${next ? '<span class="timer">Now <em>→</em> next level</span>' : ''}</div><dl class="ffeat">${rows}</dl></section>
      <section class="panel"><div class="ptitle"><h2>Structures you can craft</h2><span class="timer"><b>${now.structures.length}</b> of ${Object.keys(D.STRUCTURES).length} plans</span></div><ul class="fplans">${Object.entries(D.STRUCTURES).map(([k, s]) => { const ok = now.structures.includes(k); return `<li class="${ok ? '' : 'off'}" title="${esc(s.desc)}"><img src="/assets/structs/${k}.png" alt=""><b>${s.name}</b><small>${ok ? 'Ready' : `Fort Level ${s.fort}`}</small></li>`; }).join('')}</ul></section></div></div>
    <section class="panel froad"><div class="ptitle"><h2>The road to the Futuristic Citadel</h2><span class="timer"><b>${n.level}</b> of ${D.MAX_FORT_LEVEL} levels built</span></div><div class="bar goldbar"><i style="transform:scaleX(${n.level / D.MAX_FORT_LEVEL})"></i></div>${eraRoad(n.level, p)}</section>`;
}
/** A closer look at one stage: its town, its numbers from first to last level, and what each level opens. */
export function stageSheet(S, i) {
  const p = S.p, a = D.TIERS[i], z = D.fort(a.level + D.STAGE_LEVELS - 1), level = own(p.flag.base);
  return `<div class="fsheet"><div class="fpeek">${townPic({ tier: i, level: a.level }, p)}</div><h2>${a.name}</h2><p class="sub">${a.desc}</p><p class="chips"><span class="tag">Fort Levels ${a.level} to ${z.level}</span><span class="tag ${p.flag.level >= a.needs ? 'ok' : 'warn'}">Flag Level ${a.needs}</span></p>
    <dl class="ffeat">${ROWS.map(([ic, l, get]) => { const x = get(a, p), y = get(z, p); return `<div><dt>${icon(ic)}${l}</dt><dd>${x}${x !== y ? ` <em>to</em> <b>${y}</b>` : ''}</dd></div>`; }).join('')}</dl>
    ${Array.from({ length: D.STAGE_LEVELS }, (_, k) => a.level + k).map((l) => [l, unlocks(l, p)]).filter(([, u]) => u.length).map(([l, u]) => `<h3>Fort Level ${l} ${l <= level ? '<span class="tag ok">Done</span>' : ''}</h3>${unlockList(u)}`).join('')}</div>`;
}
/** The short card on the home screen. */
export function fortCard(S) {
  const p = S.p, b = p.flag.base, n = fortPlan(p), next = n.next; if (!next) return '<div class="nexttier"><div><b>The fort is complete</b><small class="ok">All 50 levels are built.</small><button class="btn" data-act="go" data-id="fort">See your fort</button></div></div>';
  return `<div class="nexttier">${basePic(next.stage, { castle: p.castle, flag: p.flag, level: next.level })}<div><b>${b.build ? 'Building' : 'Next'}: ${esc(fortDesign(next.level).name)}</b>${b.build ? `<small class="ok">${b.destroyed ? 'The builders wait for repairs' : `Ready in <span data-build="${b.build.until}">${countdown(b.build.until - S.now())}</span>`}</small>` : `<small class="${n.why ? 'warn' : 'ok'}">${esc(n.why || `Takes ${span(next.time / pace(p))}`)}</small><div class="chips">${Object.entries(next.cost).map(([k, c]) => price(k, c, p.devInfinite ? undefined : n.have(k))).join('')}</div>`}<button class="btn gold" data-act="go" data-id="fort">${icon('fort')} Open the Fort</button></div></div>`;
}
/** What to say when the builders are done. */
export function fortDone(S, m) {
  const f = D.fort(m.level), p = S.p, gift = m.gifts?.[0];
  return `<div class="reveal fdone">${m.raised ? '<canvas id="confetti"></canvas>' : ''}<h2>${esc(fortDesign(f.level).name)}</h2><div class="fpeek">${townPic({ tier: f.stage, level: f.level }, p)}<span class="fbadge"><small>Fort</small><b>${f.level}</b></span></div><p>${esc(fortDesign(f.level).desc)}</p>${pips(f.lvl, 'big')}
    ${unlockList(unlocks(m.level, p))}${gift && !gift.isNew ? '<p class="note">You already knew this soldier, so fresh recruits joined instead.</p>' : ''}<div class="row"><button class="btn big" data-act="close">Magnificent</button><button class="btn big gold" data-act="fortopen">${m.level < D.MAX_FORT_LEVEL ? 'Plan the next level' : 'See your fort'}</button></div></div>`;
}
