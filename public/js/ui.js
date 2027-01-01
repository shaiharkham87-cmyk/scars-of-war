// Small DOM toolkit: icons, cards, toasts, modals, portraits.
import * as D from '../shared/data.js';
import { fortDesign } from '../shared/forts.js';
import { drawPortrait, onArt, TURN_ANGLES, stepTurn } from './art.js';
import { drawKeep, drawTown, keepFrame } from './bases.js';
import { $, $$, esc, num, calm } from './dom.js';
import { icon } from './icons.js';
import { sfx } from './audio.js';

export * from './dom.js';
export { icon } from './icons.js';
const CUR = { gold: 'Gold', gems: 'Gems', shards: 'Shards', recruits: 'Recruits', wood: 'Wood', stone: 'Stone', iron: 'Iron', food: 'Food' };
export const price = (cur, n, have) => `<span class="price ${have != null && have < n ? 'short' : ''}">${icon(cur)}<b>${num(n)}</b></span>`;
export const rewardChips = (r) => Object.entries(r || {}).filter(([, v]) => v).map(([k, v]) => k === 'unit' ? `<span class="chip chip-unit">${icon('star')}${esc(D.UNITS[v].name)}</span>` : CUR[k] ? `<span class="chip">${icon(k)}${num(v)}<i>${CUR[k]}</i></span>` : '').join('');
export const portrait = (id, skin, cls = '') => `<canvas class="pt ${cls}" data-unit="${id}" ${skin ? `data-skin="${skin}"` : ''}></canvas>`;
/** A painted stronghold at any tier, wearing any castle skin and flying its flag. */
export const basePic = (tier, { castle, flag, ruin, scars, cls = '', level } = {}) => `<span class="bpic ${cls}"><canvas class="pt ${cls.includes('live') ? 'live' : ''}" role="img" aria-label="${ruin ? 'Ruined ' : ''}${fortDesign(level || D.firstLevel(tier)).name}" data-base="${esc(JSON.stringify({ tier, fortLevel: level || undefined, castle, ruin: !!ruin, scars: scars || undefined, flag: flag && { id: flag.id, v: flag.v, c1: flag.c1, c2: flag.c2, p: flag.p, e: flag.e } }))}"></canvas></span>`;
export const castlePic = (id, cls = '') => basePic(3, { castle: id, cls, level: 3 });
export const costChips = (cost, p) => Object.entries(cost).filter(([, n]) => n > 0).map(([k, n]) => price(k, n, k === 'gold' ? p.gold : k === 'gems' ? p.gems : k === 'shards' ? p.shards : p.mats[k])).join('');
export const emblem = (e, color) => `<span class="emblem" style="--c:${esc(color)}">${icon(D.EMBLEMS.includes(e) ? e : 'tower')}</span>`;

export function unlockText(id) {
  const s = D.UNITS[id].src;
  if (s.type === 'boss') return `Defeat ${D.BOSSES[s.boss].name}, ${D.BOSSES[s.boss].title}${D.MASTERY[s.boss] === id ? `, ${D.MASTERY_WINS} times` : ''}`;
  if (s.type === 'quest') { const q = D.STORY_QUESTS[s.quest]; return `Claim story quest: ${q.name} (${D.STORY[q.chapter].name.split(':')[0]})`; }
  const r = D.UNITS[id].rarity; return `Found in packs: ${Object.values(D.PACKS).filter((p) => p.odds[r] > 0).map((p) => p.name.replace(' Pack', '')).join(', ')}`;
}

/** Progress toward a soldier's perk, then its special tiers, from what the player owns now. */
export const perkOf = (p, id) => D.perkStatus(id, p.army?.[id] || 0, p.flag?.level || 1);
export const tierName = (tier) => (tier < 0 ? 'Locked' : tier ? `Tier ${tier}` : 'Perk on');
export const perkBar = ({ tier, count, need }) => `<span class="pbar ${tier < 0 ? 'off' : ''}" role="progressbar" aria-valuemin="0" aria-valuemax="${need ?? count}" aria-valuenow="${Math.min(count, need ?? count)}"><i style="width:${need ? Math.min(100, (count / need) * 100) : 100}%"></i></span>`;
export const perkCount = ({ count, need }) => (need ? `${num(count)} / ${num(need)}` : `${num(count)} · Max`);

/** Soldier card. */
export function unitCard(id, p, { act, sel, badge = '' } = {}) {
  const u = D.UNITS[id], own = p.units[id], R = D.RARITIES[u.rarity], k = perkOf(p, id), name = D.PERKS[id].name;
  return `<button class="ucard r-${u.rarity} ${own ? '' : 'locked'} ${sel ? 'sel' : ''}" style="--r:${R.color}" ${act ? `data-act="${act}" data-id="${id}"` : ''} aria-label="${esc(u.name)}${own ? `, level ${own.lvl}` : ', locked'}. Perk: ${esc(name)}, ${k.tier < 0 ? esc(D.unlockPerkText(id)) : tierName(k.tier)}">
    <span class="cost">${u.cost}</span>${portrait(id, p.equip?.[id])}<span class="uname">${esc(u.name)}</span>
    <span class="usub">${own ? `Lv ${own.lvl}` : icon('lock')}${own && p.army[id] ? ` <em>${num(p.army[id])}</em>` : ''}</span>
    <span class="uperk ${k.tier < 0 ? 'off' : ''}" title="${esc(k.tier < 0 ? D.unlockPerkText(id) : D.perkText(id, k.tier))}"><b>${k.tier < 0 ? icon('lock') : ''}${esc(name)}</b>${perkBar(k)}<small><span>${perkCount(k)}</span><span>${tierName(k.tier)}</span></small></span>${badge}</button>`;
}

/* -------------------------------------------------------------- portraits */
const live = new Set();
export function hydrate(root = document) {
  for (const cv of $$('canvas.pt', root)) {
    if (cv._done) continue; cv._done = true;
    const draw = (t) => {
      const w = cv.clientWidth || 72, h = cv.clientHeight || 72, d = Math.min(2, devicePixelRatio || 1);
      if (cv.width !== Math.round(w * d) || cv.height !== Math.round(h * d)) { cv.width = Math.round(w * d); cv.height = Math.round(h * d); }
      const g = cv.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h);
      if (cv.dataset.base) { const b = JSON.parse(cv.dataset.base), [, , bw, bh] = keepFrame(b).box, pw = Math.min(w * 0.98, (h * (b.flag ? 0.76 : 0.86) * bw) / bh); drawKeep(g, b, w / 2, h / 2 + (pw * bh) / bw / 2 + h * (b.flag ? 0.1 : 0.05), pw, { t, flagW: pw * 0.17 }); }
      if (cv.dataset.town) drawTown(g, JSON.parse(cv.dataset.town), w, h, t);
      if (cv.dataset.unit) {
        const idx = cv.dataset.turn != null ? (((+cv.dataset.turn % TURN_ANGLES.length) + TURN_ANGLES.length) % TURN_ANGLES.length) : 0;
        const ang = TURN_ANGLES[idx], tv = cv.dataset.turn != null ? stepTurn(cv, ang, performance.now(), calm.matches) : { view: 'front', mirror: false, sx: 1 };
        drawPortrait(g, cv.dataset.unit, w, h, { skin: cv.dataset.skin, t, view: tv.view, mirror: tv.mirror, sx: tv.sx });
      }
    };
    if (cv.dataset.turn != null) {
      const wrap = cv.closest('.dpic'), lbl = wrap && $('.tlbl', wrap);
      const spin = (delta) => {
        const n = TURN_ANGLES.length, idx = (((+(cv.dataset.turn || 0) + delta) % n) + n) % n;
        cv.dataset.turn = String(idx);
        if (lbl) lbl.textContent = TURN_ANGLES[idx].label;
        draw(performance.now() / 1000);
      };
      if (wrap) for (const b of $$('[data-turn-dir]', wrap)) b.addEventListener('click', (e) => { e.stopPropagation(); spin(Number(b.dataset.turnDir) || 1); });
      let dragX = null;
      cv.addEventListener('pointerdown', (e) => { dragX = e.clientX; cv.setPointerCapture?.(e.pointerId); });
      cv.addEventListener('pointermove', (e) => { if (dragX == null) return; const dx = e.clientX - dragX; if (Math.abs(dx) >= 34) { spin(dx > 0 ? 1 : -1); dragX = e.clientX; } });
      const endDrag = () => { dragX = null; };
      cv.addEventListener('pointerup', endDrag); cv.addEventListener('pointercancel', endDrag);
    }
    draw(0.6); cv._draw = draw;
    if (cv.classList.contains('live')) live.add(cv);
  }
}
let lt = 0;
(function loop(ts) { requestAnimationFrame(loop); if (!live.size || ts - lt < 33) return; lt = ts; for (const cv of live) cv.isConnected ? calm.matches || cv._draw(ts / 1000) : live.delete(cv); })(0);
const redraw = () => { for (const cv of $$('canvas.pt')) cv._draw?.(0.6); };
onArt(redraw);
addEventListener('resize', () => { for (const cv of $$('canvas.pt')) cv._draw?.(0.6); });

/* --------------------------------------------------------- toasts, modals */
export function toast(text, kind = '') {
  const box = $('#toasts'), el = document.createElement('div'); el.className = `toast ${kind}`; el.textContent = text; box.append(el);
  if (kind === 'bad') sfx('error'); while (box.children.length > 3) box.firstChild.remove();
  setTimeout(() => el.classList.add('out'), 3200); setTimeout(() => el.remove(), 3600);
}
let onClose = null, returnTo = null;
export function modal(html, { cls = '', close = null, lock = false } = {}) {
  const m = $('#modal'); if (m.hidden) returnTo = document.activeElement; onClose = close; m.dataset.lock = lock ? '1' : '';
  m.innerHTML = `<div class="sheet ${cls}" role="dialog" aria-modal="true" tabindex="-1">${lock ? '' : `<button class="x" data-act="close" aria-label="Close">${icon('close')}</button>`}${html}</div>`;
  m.hidden = false; hydrate(m); $('.sheet', m).focus({ preventScroll: true }); return m;
}
export function closeModal() { const m = $('#modal'); if (m.hidden) return; m.hidden = true; m.innerHTML = ''; const f = onClose; onClose = null; f?.(); returnTo?.isConnected && returnTo.focus?.({ preventScroll: true }); }
export const modalOpen = () => !$('#modal').hidden;
addEventListener('keydown', (e) => {
  const m = $('#modal'); if (m.hidden) return;
  if (e.key === 'Escape' && !m.dataset.lock) { e.preventDefault(); closeModal(); }
  if (e.key === 'Tab') { const f = $$('button:not(:disabled),input,select,a[href]', m); if (!f.length) return; const i = f.indexOf(document.activeElement); if (e.shiftKey && i <= 0) { e.preventDefault(); f.at(-1).focus(); } else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); } }
});

/** Replace a container's HTML while keeping focus, caret, typed text, and scroll position. */
export function paint(el, html) {
  const a = document.activeElement, keep = a && a.id && el.contains(a) ? { id: a.id, v: a.value, s: a.selectionStart, e: a.selectionEnd } : null;
  const fields = $$('input[id],select[id]', el).map((i) => [i.id, i.value]), scr = $$('[data-keep]', el).map((x) => [x.dataset.keep, x.scrollTop, x.scrollLeft, x.scrollHeight - x.clientHeight - x.scrollTop < 30]);
  el.innerHTML = html; hydrate(el);
  for (const [id, v] of fields) { const i = document.getElementById(id); if (i && el.contains(i) && i.type !== 'range' && i.type !== 'file') i.value = v; }
  for (const [k, t, l, end] of scr) { const x = $(`[data-keep="${k}"]`, el); if (x) { x.scrollTop = end && k === 'chat' ? 1e9 : t; x.scrollLeft = l; } }
  if (keep) { const x = document.getElementById(keep.id); if (x) { x.focus({ preventScroll: true }); try { x.setSelectionRange(keep.s, keep.e); } catch { /* not a text field */ } } }
}
