// The battle screen: HUD, the one action you take each turn, and the animated replay of every turn.
import * as D from '../shared/data.js';
import * as W from '../shared/worldgen.js';
import { $, $$, esc, num, icon, hydrate, price, toast, calm, perkBar, perkCount, tierName } from './ui.js';
import { act } from './net.js';
import { sfx, music } from './audio.js';
import { preload, dropReliefs } from './art.js';
import { flagEl } from './flags.js';
import { Board, TEAM } from './board.js';
import { Vfx, TONES, drawShot, elementOf, toneOf } from './vfx.js';
import { pose, face, turn, spring, styleOf, hitDelay, releaseOf, FLIGHT, GUN_FLIGHT, DYING, BOSS_DYING, SPECIAL_HIT, COLLAPSE } from './anim.js';

const GLOW = { attack: '#ff5266', defend: '#62e0a0', advance: '#4f9bff' };
const flies = (e) => e.k === 'u' && !!(e.boss ? D.bossById(e.u) : D.UNITS[e.u])?.fly;
/** Drop what has run its course, in place. */
const keep = (list, now) => { let n = 0; for (let i = 0; i < list.length; i++) if (now - list[i].t0 < list[i].ms) list[n++] = list[i]; list.length = n; };
const byDepth = (a, b) => a.y - b.y;
const UNIT_KINDS = Object.keys(D.UNIT_ACTIONS);
const SOUND = { arrow: 'arrow', stone: 'arrow', ring: 'arrow', bolt: 'arrow', harpoon: 'arrow', storm: 'storm', ball: 'blast', bomb: 'blast', null: 'melee' };
export const wagerText = (s) => (!s || s.type === 'friendly' ? 'Friendly match' : s.type === 'land' ? `${s.amount} ${s.amount === 1 ? 'territory' : 'territories'} at stake` : s.type === 'gems' ? `${num(s.amount)} earned gems each` : `${num(s.amount)} ${D.MAT_NAMES[s.mat]} each`);

export class BattleView {
  constructor(el, m, { mats, leave, skins, joinHelp = null }) {
    Object.assign(this, { el, m, team: m.team, spectator: !!m.spectator, joinHelp, mats, leave, skins, ents: new Map(), vfx: new Vfx(calm.matches, Math.min(innerWidth, innerHeight) <= 620 ? 220 : 420), shots: [], pops: [], order: [], jolt: [null, null], scarNow: [], script: [], mode: null, sel: null, hand: 0, st: m.st, you: m.you, phase: m.phase, dead: false });
    this.until = performance.now() + m.phase.left; this.startAt = performance.now() + m.startsIn;
    this.weather = D.WEATHER.find((w) => w.id === m.weather); this.boss = m.boss && D.bossById(m.boss);
    const side = (t) => { const ps = m.players.filter((p) => p.team === t), b = m.bases[t]; return `<div class="bt-side ${t === this.team ? 'ally' : 'foe'}">${flagEl(b?.flag || ps[0]?.flag, 'big')}<div class="bt-who"><b>${ps.map((p) => esc(p.name) + (p.ai ? ' <i>AI</i>' : '')).join(' & ')}</b><div class="hpbar" data-hp="${t}"><i></i><span></span></div></div></div>`; };
    el.innerHTML = `<header class="bt-top">${side(this.team)}<div class="bt-mid"><b id="bt-phase"></b><span id="bt-clock"></span><small id="bt-round"></small></div>${this.boss ? `<div class="bt-side foe"><img class="bt-boss" src="/assets/bosses/${this.boss.art || this.boss.id}.png" alt=""><div class="bt-who"><b>${esc(this.boss.name)} <i id="bt-ph"></i></b><div class="hpbar boss" data-hp="boss"><i></i><u style="left:60%"></u><u style="left:30%"></u><span></span></div></div></div>` : side(1 - this.team)}
      <button class="bt-quit" aria-label="${m.spectator ? 'Leave' : 'Surrender'}">${icon(m.spectator ? 'close' : 'flag')}</button></header>
      <div class="bt-stage"><canvas id="field" aria-label="Battlefield"></canvas><div class="bt-badges"><span class="wx" style="--w:${this.weather.color}" title="${esc(this.weather.fx.join('. '))}">${icon(this.weather.icon)} ${this.weather.name}</span><span class="stake">${m.war ? `${icon('wars')} ${m.war.defending ? 'Defending' : 'War'}: ` : ''}${this.boss ? 'Boss battle' : wagerText(m.stake)}</span>${m.bases.map((b, t) => (b?.land && b.land.hp ? `<span class="stake land ${t === this.team ? '' : 'foe'}" title="Level ${b.land.level}, ${num(b.land.soldiers)} soldiers stationed">${icon('territories')} ${esc(b.land.name)}${b.land.tiles > 1 ? ` and ${b.land.tiles - 1} more` : ''}: +${num(b.land.hp)} HP${b.land.guards ? `, ${b.land.guards} ${b.land.guards === 1 ? 'guard' : 'guards'}` : ''}</span>` : '')).join('')}</div><div id="bt-over"></div><div class="bt-tip" id="bt-tip" role="status"></div></div>
      <footer class="bt-hand"><div id="bt-orders"></div>${m.spectator ? `<div class="bt-spec"><span class="tag live">LIVE</span><b id="bt-spec-info">Spectating live battle</b>${m.canHelp ? '<button class="btn gold" id="bt-join-help">Join to Help</button>' : ''}<button class="btn" id="bt-spec-leave">Back to Map</button></div>` : '<div class="bt-row"><div class="cp" id="bt-cp"></div><div class="bt-cards" id="bt-cards"></div><div class="bt-crafts" id="bt-crafts"></div><button class="btn big gold" id="bt-end" title="End your turn without acting">Pass</button></div>'}</footer>`;
    el.hidden = false; document.body.classList.add('in-battle'); music(this.boss ? 'boss' : 'battle');
    if (m.location) { const loc = document.createElement('span'); loc.className = 'bt-loc'; loc.textContent = `${W.BIOMES[m.location.biome]?.name || m.location.biome} · X ${m.location.x}, Y ${m.location.y}`; $('.bt-pills', el)?.appendChild(loc); }
    this.cv = $('#field', el); this.board = new Board(this.cv, { team: this.team, boss: m.boss, weather: this.weather, location: m.location });
    preload([...m.deck, ...m.st.ents.filter((e) => e.k === 'u').map((e) => e.u), ...(m.boss ? [m.boss] : []), ...(m.wild ? D.MONSTERS : [])]);
    this.sync(m.st); this.hud(); this.cards(); this.bind();
    if (m.startsIn > 900) this.banner(m.war ? (m.war.defending ? 'You are under attack!' : 'War!') : this.boss ? this.boss.name : m.wild ? 'The Wild Horde' : 'Prepare for battle', m.war ? `${m.war.attacker} marches on ${m.war.defender}` : this.boss ? this.boss.title : m.wild ? `Beasts hold this land. ${wagerText(m.stake)}` : wagerText(m.stake), m.war?.defending ? 'bad' : '', Math.min(2600, m.startsIn));
    sfx(m.war || this.boss || m.wild ? 'roar' : 'horn');
    let last = performance.now(); const loop = (now) => { if (this.dead) return; requestAnimationFrame(loop); const dt = Math.min(0.05, (now - last) / 1000); last = now; this.frame(now, dt); }; requestAnimationFrame(loop);
  }
  destroy() { this.dead = true; dropReliefs(); this.ac?.abort(); this.el.hidden = true; this.el.innerHTML = ''; document.body.classList.remove('in-battle'); }
  get mine() { return !this.spectator && !this.busy && this.phase.phase === 'plan' && this.phase.seat === this.m.seat; }
  /** Legal actions of the selected unit, as the server listed them for this turn. */
  get acts() { return (this.mine && this.sel && this.you.acts?.[this.sel]) || null; }

  /* ------------------------------------------------------------ messages */
  onTurn(m) {
    this.flush(); this.busy = false; this.phase = m; this.until = performance.now() + m.left; this.st = m.st; this.you = m.you; this.mode = null; this.sel = null; this.sync(m.st); this.hud(); this.cards();
    if (!this.mine) return; sfx('turn'); // the full banner only when there is news: it would hide the board every turn
    if (m.round === 1 || m.round === D.DRUMS_FROM) this.banner('Your turn', m.round === 1 ? 'Pick 1 action: deploy, craft, or command a unit' : 'War drums sound. Every blow now lands harder each round.', '', 1300); else this.tag('Your turn', 'mine');
  }
  onHelp(m) { this.banner(m.team === this.team ? 'Reinforcements!' : 'Enemy reinforcements', `${m.from} sent ${D.UNITS[m.unit].name}`, m.team === this.team ? '' : 'bad', 1500); }
  onHelperJoined(m) { if (m.players) this.m.players = m.players; if (m.st) { this.st = m.st; this.sync(m.st); } this.banner('Ally joined!', `${m.name} entered the battle to help`, m.team === this.team ? '' : 'bad', 1600); this.hud(); }
  onMats(mats) { this.mats = mats; this.cards(); }
  onResolve(m) {
    this.flush(); this.busy = false; this.phase = { phase: 'resolve', team: -1, seat: null, round: m.round };
    if (m.act === 'timeout' || m.act === 'pass') this.tag(`${m.by === this.m.seat ? 'You' : this.m.players[m.by]?.name || 'The enemy'} ${m.act === 'pass' ? 'passed' : 'ran out of time'}`);
    this.until = performance.now() + m.ms; this.next = m.st; this.mode = null; this.sel = null; this.you = m.you; this.hud(); this.cards();
    // Lay the server's events on a timeline that fits its pause. Effects of a hit land when the blow or projectile arrives.
    const W = { mv: 0.7, at: 1, ph: 4, ab: 2.500, die: 0.3, sp: 0.5, bo: 0.4, df: 0.6 }, total = m.ev.reduce((n, e) => n + (W[e[0]] || 0), 0), unit = Math.max(0, m.ms - 650) / Math.max(1, total), t0 = performance.now() + 150; let cur = 0, hit = 0;
    for (const [i, e] of m.ev.entries()) { const k = e[0]; if (k === 'at') { const on = e[2]?.[0] === 'b' && m.ev.slice(i + 1, i + 5).find((x) => x[0] === 'hb' && x[1] === Number(e[2][1])); this.script.push([t0 + cur, on ? [...e.slice(0, 4), on[4]] : e]); // a shot at a fort flies to the very section it breaks
      hit = cur + hitDelay(typeof e[1] === 'number' ? this.ents.get(e[1]) || { k: 'u' } : null, e[3]); cur += unit; } else if (k === 'mv') { this.script.push([t0 + cur, e]); cur += W.mv * unit; hit = cur; } else { const at = Math.max(hit, 0); this.script.push([t0 + at, e]); if (W[k]) { cur = Math.max(cur, at) + W[k] * unit * (k === 'die' ? 0.3 : 1); if (k === 'ph' || k === 'ab') hit = cur; } } }
    this.script.sort((a, b) => a[0] - b[0]);
  }
  /** Jump to the end of a replay that is still running. */
  flush() { if (this.next) { const now = performance.now(); for (const [, e] of this.script) { if (e[0] === 'hb') { this.baseHp(e[1], e[3]); if (e[3] <= 0) this.collapse(e[1], now); } const x = e[0] === 'die' && this.ents.get(e[1]); if (x && !x.dying) this.fall(x, now); } this.script = []; this.sync(this.next); this.st = this.next; this.next = null; this.hud(); } }
  sync(st) {
    const seen = new Set();
    for (const s of st.ents) { seen.add(s.id); let e = this.ents.get(s.id); const [x, y] = this.at(s); if (!e) { e = this.stand(s, { born: performance.now() }); this.ents.set(s.id, e); } const keep = e.path ? { x: e.x, y: e.y } : { x, y }; Object.assign(e, { sh: 0, sl: 0, gd: null }, s, keep); }
    for (const [id, e] of this.ents) if (!seen.has(id) && !e.dying) this.ents.delete(id);
  }
  at(e) { if (!this.board.layout()) return [0, 0]; if (e.u === 'bridge') { const a = this.board.pos(4, e.r), b = this.board.pos(5, e.r); return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; } return this.board.pos(e.c, e.r); }
  ref(r) { if (typeof r === 'number') { const e = this.ents.get(r); return e && this.mid(e); } const t = Number(r[1]), [x, y] = this.board.basePos(t); return [x, y - this.board.baseSize() * (r[0] === 'g' ? 0.5 : 0.28)]; }

  /** A new piece looks toward the enemy: across the field, or up and down it on a tall screen. */
  stand(s, e) { const k = s.t === this.team ? 1 : -1; e.facingX = k; e.facingY = this.board.tall ? -k : 0; return e; }
  /** The middle of a piece as it is drawn: the chest of a soldier, the mouth of a gun. */
  mid(e) { const S = this.board.size; return [e.x, e.y - S * (e.k === 's' ? 0.45 : e.boss ? 0.5 : 0.2) - (flies(e) ? S * 0.24 : 0)]; }

  /* -------------------------------------------------------------- replay */
  play(e, now) {
    const [k, id] = e, x = this.ents.get(id), S = this.board.size, V = this.vfx;
    switch (k) {
      case 'mv': if (x) { const n = e[2].length, next = this.script.find((s) => s[1][0] === 'at' || s[1][0] === 'mv'), room = next ? Math.max(170, next[0] - now) : Infinity; x.path = [[x.x, x.y], ...e[2].map(([c, r]) => this.board.pos(c, r))]; x.t0 = now; x.dur = Math.min(room, 640, 250 * n + 40); [x.c, x.r] = e[2].at(-1); } break;
      case 'at': this.strike(x, id, e[2], e[3], now, e[4]); break;
      case 'snd': sfx(id); break;
      case 'hp': if (x) {
        const [a, b] = this.mid(x), held = x.sh > 0 || x.st === 'hold'; x.hp = e[3]; x.sh = e[4];
        if (e[2] < 0) { const d = this.blow, near = d && now - d.t < 900, away = near ? d : { x: x.t === this.team ? -1 : 1, y: 0 }; Object.assign(x, { hit: now, hitX: away.x, hitY: away.y }); if (held) V.ripple(a, b, S * (x.boss ? 0.95 : 0.52), now); const hard = Math.min(1, (-e[2] / x.max) * 1.8); if (x.k === 's') { V.masonry(a, b, S * 0.72, now, hard); V.shake(now, 2 + hard * 4, 260); } else if (hard > 0.5) V.shake(now, 2 + hard * 4, 260); this.pop(x.x, x.y - S * 0.7, num(-e[2]), x.t === this.team ? '#ff9aa4' : '#fff3c4', 1 + hard * 0.35); } else if (e[2] > 0) { V.heal(a, b, S * (x.boss ? 1.5 : 1), now); this.pop(x.x, x.y - S * 0.7, '+' + num(e[2]), '#8ff0a8'); }
        if (x.boss) this.bossHp(x);
      } break;
      case 'hb': { const was = this.scarNow[id], k = D.PART_KEYS.indexOf(e[4]), broke = k >= 0 && e[5]?.[k] >= 1 && !(was?.[k] >= 1) && e[3] > 0; this.baseHp(id, e[3], e[5]); const [a, b] = this.batter(id, e[2], e[4], now); this.pop(a, b - S * 0.4, '-' + num(e[2]), '#ffd76a', 1.4); if (broke) { this.pop(a, b - S * 0.95, `${D.PARTS[e[4]].name} broken!`, '#ff9a5c', 0.95); V.masonry(a, b, S * 1.2, now + 90, 1); } if (e[3] <= 0) this.collapse(id, now); break; }
      case 'die': if (x && !x.dying) { this.fall(x, now); sfx(x.k === 's' ? 'tower' : 'death'); } break;
      case 'bo': { const [a, b] = this.board.pos(e[1], e[2]), r = this.board.cw * (e[3] + 0.65); V.blast(a, b, r, now, e[4]); this.blow = null; V.shake(now, e[4] === 'quake' ? 11 : e[3] > 1 ? 8 : 4); sfx('blast'); break; }
      case 'sp': { const s = e[1], [a, b] = this.at(s); this.ents.set(s.id, this.stand(s, { sh: 0, sl: 0, ...s, x: a, y: b, born: now })); const f = b + this.board.ch * 0.33; V.dust(a, f, S * (s.k === 's' ? 1.3 : 1.1), now + 170, s.k === 's' ? 14 : 9); V.shake(now + 170, s.k === 's' ? 3 : 1.6, 200); V.ring(a, f, S * 0.6, now, s.t === this.team ? '96,160,255' : '255,92,110', { life: 420, w: 3 }); sfx(s.k === 's' ? 'build' : 'deploy'); break; }
      case 'df': if (x) { x.st = 'hold'; x.gd = e[2]; const [a, b] = this.mid(x); V.ripple(a, b, S * 0.5, now); this.pop(x.x, x.y - S * 0.95, 'Defending', '#9fdcff', 0.8); sfx('card'); } break;
      case 'bk': if (x) { const [a, b] = this.mid(x); V.ripple(a, b, S * 0.66, now); V.sparks(a, b, S * 0.8, now, TONES.ward, 10); this.pop(x.x, x.y - S * 1.1, 'Blocked!', '#9fdcff', 0.9); } break;
      case 'sh': if (x) { if (e[2] > (x.sh || 0)) { const [a, b] = this.mid(x); V.ripple(a, b, S * 0.48, now); } x.sh = e[2]; for (const s of this.ents.values()) if (s.u === 'aegis' && s.t === x.t && D.cheb(s, x) <= 2) s.pulse = now; } break;
      case 'sl': if (x) { x.sl = 1; V.ring(x.x, x.y + this.board.ch * 0.33, S * 0.55, now, TONES.ice[1], { life: 520, w: 4 }); } break;
      case 'he': if (x) { x.clip = { kind: 'heal', x: 0, y: 0, t0: now }; x.tone = TONES.heal[1]; V.rune(x.x, x.y + this.board.ch * 0.33, S * 0.66, now, TONES.heal); } sfx('heal'); break;
      case 'st': if (x) x.st = e[2]; break;
      case 'ph': sfx('roar'); this.banner(`Phase ${id}: ${e[2]}`, id === 3 ? `${this.boss.name} leaves the throne and marches on your base` : 'New abilities unlocked', 'rage', 1700); this.jolt[0] = { t0: now + SPECIAL_HIT, x: -1, hard: 0.7 }; $('#bt-ph').textContent = `Phase ${id}`; this.rouse(now); V.shake(now + SPECIAL_HIT, 14, 700); break;
      case 'ab': this.tag(id); this.rouse(now); V.shake(now + SPECIAL_HIT, e[2] === 'slam' ? 15 : 9, 560); sfx('warn'); break;
      case 'mk': this.st = { ...this.st, marks: id }; break;
      case 'pk': if (x && D.PERKS[x.u]) this.pop(x.x, x.y - S * 0.95, D.PERKS[x.u].name, '#ffd76a', 0.8); break;
      case 'dr': toast(`${this.boss.name} drained ${id} Command Points`, 'bad'); break;
    }
  }
  /** An attack, from wind-up to impact. `x` is the attacker, or undefined for a gun on a fort. */
  strike(x, id, target, proj, now, part) {
    const a = this.ref(id), b = part ? this.board.partPos(Number(target[1]), part) : this.ref(target); if (!a || !b) return;
    const S = this.board.size, V = this.vfx, L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, dx = (b[0] - a[0]) / L, dy = (b[1] - a[1]) / L, dir = Math.atan2(dy, dx), at = now + hitDelay(x, proj), tone = toneOf(proj), foot = this.board.ch * 0.33, big = x?.boss, loose = releaseOf(x); if (x) face(x, dx, dy);
    this.blow = { x: dx, y: dy, t: at }; this.script.push([at - 30, ['snd', SOUND[proj] || 'magic']]); this.script.sort((p, q) => p[0] - q[0]);
    if (!x || x.k === 's') { // a gun: fire and smoke at the mouth, then the shell on its way
      if (x) Object.assign(x, { kick: now, kickX: dx, kickY: dy }); const heavy = proj === 'ball' || proj === 'bomb', y = a[1] - (x?.u === 'tower' ? S * 0.35 : 0), mouth = heavy ? [a[0] + dx * S * 0.3, a[1] + dy * S * 0.3] : [a[0], y];
      if (heavy) V.muzzle(a[0], a[1], S, now, dir); else if (proj === 'bolt') { V.muzzle(a[0], a[1], S * 0.6, now, dir); } else if (proj === 'stone') V.dust(a[0], a[1], S, now, 5); else V.add('glow', { x: a[0], y, r: S * 0.3, t0: now, life: 160, rgb: tone[0], a: 0.7, grow: 0.4 });
      this.shots.push({ x0: mouth[0], y0: mouth[1], x1: b[0], y1: b[1], kind: proj, t0: now, ms: GUN_FLIGHT, gun: true }); V.sparks(b[0], b[1], S * (heavy ? 1 : 0.7), at, tone, heavy ? 14 : 8, dir + Math.PI); return;
    }
    const style = styleOf(x.u, proj), beast = big || D.UNITS[x.u]?.monster; x.clip = { kind: big ? (proj ? 'hurl' : 'smash') : style, x: dx, y: dy, t0: now }; x.tone = big ? TONES[elementOf(this.boss)][1] : tone[1];
    if (big) V.charge(a[0], a[1], S * 1.3, now, TONES[elementOf(this.boss)], proj ? loose : at - now);
    if (style === 'melee') {
      V.slash(b[0], b[1], S * (big ? 1.5 : 1), at, dir, big ? TONES[elementOf(this.boss)] : TONES.steel, beast); V.sparks(b[0] - dx * S * 0.12, b[1] - dy * S * 0.12, S * (big ? 1.4 : 1), at, TONES.steel, big ? 22 : 13, dir); if (!flies(x)) { V.dust(x.x, x.y + foot, S, now + 150, 5); V.dust(x.x + dx * S * 0.4, x.y + foot + dy * S * 0.3, S * 1.1, at, big ? 12 : 5); }
      if (big) { V.shockwave(b[0], b[1], S * 0.95, at, TONES[elementOf(this.boss)]); V.shake(at, 11, 480); } return;
    }
    if (style === 'cast') { V.rune(x.x, x.y + foot, S * 0.68, now, tone); V.embers(a[0], a[1], S * 0.8, now + 60, tone, 7); }
    V.add('glow', { x: a[0] + dx * S * 0.25, y: a[1] + dy * S * 0.2, r: S * (big ? 0.8 : 0.4), t0: now + loose - 50, life: 210, rgb: tone[1], a: 0.9, grow: 0.5 }); if (style === 'ranged' && (proj === 'ball' || proj === 'bomb')) V.muzzle(a[0], a[1], S * (big ? 1.3 : 0.7), now + loose - 20, dir); else V.sparks(a[0] + dx * S * 0.3, a[1] + dy * S * 0.24, S * (big ? 0.8 : 0.45), now + loose - 20, tone, big ? 10 : 5, dir);
    this.shots.push({ x0: a[0] + dx * S * 0.22, y0: a[1] + dy * S * 0.16, x1: b[0], y1: b[1], kind: proj, t0: now + loose, ms: FLIGHT, big }); V.sparks(b[0], b[1], S * (big ? 1.3 : 0.85), at, tone, big ? 20 : 11, dir + Math.PI); if (style === 'cast' || big) V.ring(b[0], b[1] + S * 0.2, S * (big ? 1 : 0.5), at, tone[1], { life: 380, w: 4 }); if (big) { V.blast(b[0], b[1], S * 0.9, at, proj); V.shake(at, 9, 460); }
  }
  /** A section of a fort takes a blow: it flashes, chips and dust fly, smoke climbs, and the whole fort shudders. */
  batter(team, n, part, now) {
    const B = this.board, V = this.vfx, S = B.size, b = this.st.bases[team], hard = Math.min(1, 0.25 + (n / (b?.max || 1)) * 5), [x, y] = B.partPos(team, part), d = this.blow && now - this.blow.t < 900 ? this.blow : { x: team === this.team ? -1 : 1 };
    this.jolt[team] = { t0: now, x: d.x, hard: 0.5 + hard * 0.8 }; V.masonry(x, y, S * (0.75 + hard * 0.35), now, hard); V.ring(x, y, S * (0.5 + hard * 0.5), now, '255,214,150', { life: 420, w: 4 }); V.shake(now, 4 + hard * 8, 320 + hard * 220); sfx('fort_hit'); return [x, y];
  }
  /** A fort falls: it is struck all over, its towers come down, and dust and smoke roll out across the field. */
  collapse(team, now) {
    const b = this.st.bases[team], info = this.m.bases[team]; if (!b || !info || this.board.falls?.[team]) return; const B = this.board, V = this.vfx, S = B.size, [x, y] = B.basePos(team), H = B.baseSize();
    B.collapse(team, { ...b, scars: [1, 1, 1] }, info, now, calm.matches); sfx('fort_collapse'); this.downAt = now + COLLAPSE;
    D.PART_KEYS.forEach((k, i) => { for (let j = 0; j < 2; j++) { const [a, c] = B.partPos(team, k, j); V.masonry(a, c, S * 0.8, now + 40 + i * 110 + j * 190, 0.8, 0.22); } }); for (let i = 0; i < 4; i++) { const a = x + Math.cos(i * 2.4) * H * 0.34, c = y - H * (0.12 + ((i * 0.37) % 0.4)); V.add('glow', { x: a, y: c, r: S * 0.7, t0: now + 200 + i * 210, life: 320, rgb: '255,140,50', a: 0.6, grow: 0.5 }); V.shards(a, c, S, now + 200 + i * 210, TONES.stone, 9); V.smoke(a, c, S * 1.7, now + 300 + i * 150, ['', '', i % 2 ? '58,50,48' : '150,138,122'], 5, 0.6); }
    for (let i = -2; i < 3; i++) V.dust(x + i * H * 0.2, y, S * 2, now + COLLAPSE * 0.55 + Math.abs(i) * 50, 7); V.ring(x, y, H * 1.1, now + COLLAPSE * 0.6, '230,206,160', { life: 800, w: 10 }); V.embers(x, y - H * 0.2, H * 0.8, now + COLLAPSE * 0.45, TONES.fire, 20); V.shake(now, 11, COLLAPSE * 0.75); V.shake(now + COLLAPSE * 0.58, 16, 760);
  }
  /** Show whatever is left of the last turn, and say how many ms the final blow still needs before the result may cover it. */
  epilogue() { this.flush(); const now = performance.now(); let end = this.downAt || 0; for (const e of this.ents.values()) if (e.boss && e.dying) end = Math.max(end, e.dying + BOSS_DYING); return end > now ? end - now + 250 : 0; }
  /** A boss gathers its element before something terrible. */
  rouse(now) { const x = [...this.ents.values()].find((e) => e.boss && !e.dying); if (!x) return; const T = TONES[elementOf(this.boss)], [a, b] = this.mid(x); x.clip = { kind: 'special', x: 0, y: 0, t0: now }; x.tone = T[1]; this.vfx.gather(a, b, this.board.size * 1.25, now, T, SPECIAL_HIT - 20); this.vfx.shake(now + 120, 2.5, 460); this.vfx.shockwave(a, b + this.board.size * 0.3, this.board.size * 1.7, now + SPECIAL_HIT, T); if (!calm.matches) for (let i = 0; i < 5; i++) this.vfx.bolt(a + Math.cos(i * 1.26) * this.board.size * 1.4, b + Math.sin(i * 1.26) * this.board.size * 0.9, a, b, now + 430 + i * 28, T); }
  /** A piece goes down: it reels, tumbles, and leaves smoke and embers behind. */
  fall(x, now) {
    const S = this.board.size, V = this.vfx, [a, b] = this.mid(x), f = x.y + this.board.ch * 0.33; x.dying = now; x.hp = 0; x.path = null; x.walk = null; x.clip = null;
    if (x.boss) { const k = elementOf(this.boss); for (let i = 0; i < 5; i++) V.blast(a + Math.cos(i * 2.5) * S * 0.6, b + Math.sin(i * 2.5) * S * 0.45, S * 0.9, now + i * 190, k); V.blast(a, b, S * 2.2, now + 1020, k); V.shake(now + 1000, 15, 700); return; }
    if (x.k === 's') { V.shards(a, b, S * 1.1, now, TONES.stone, 14); V.smoke(a, b + S * 0.2, S * 1.5, now + 80, TONES.fire, 10, 0.6); V.dust(a, f, S * 1.4, now + 260, 12); V.embers(a, b, S * 1.2, now + 60, TONES.fire, 10); return; }
    const T = { fire: TONES.fire, frost: TONES.ice, lightning: TONES.storm, shadow: TONES.soul, nature: TONES.leaf }[D.UNITS[x.u]?.el] || TONES.fire; V.dust(x.x, f, S * 1.1, now + DYING * 0.6, 8); V.smoke(x.x, f - S * 0.12, S * 1.05, now + DYING * 0.5, T, 8, 0.5); V.embers(x.x, f - S * 0.1, S, now + DYING * 0.45, T, 12);
  }
  pop(x, y, text, color, big = 1) { if (this.pops.length < 60) this.pops.push({ x: x + (Math.random() - 0.5) * 16, y, text, color, big, t0: performance.now(), ms: 950, lean: (Math.random() - 0.5) * 0.16 }); }
  tag(t, cls = '') { const d = document.createElement('div'); d.className = `bt-ability ${cls}`; d.textContent = t; $('#bt-over', this.el).append(d); setTimeout(() => d.remove(), 1300); }
  banner(a, b = '', cls = '', ms = 1200) { const o = $('#bt-over', this.el); $('.bt-banner', o)?.remove(); o.insertAdjacentHTML('beforeend', `<div class="bt-banner ${cls}"><b>${esc(a)}</b><span>${esc(b)}</span></div>`); const n = o.lastElementChild; setTimeout(() => n.remove(), ms); }

  frame(now, dt) {
    const B = this.board; if (!B.layout()) return; this.vfx.tune(dt); const t = now / 1000, g = B.g, S = B.size;
    while (this.script.length && this.script[0][0] <= now) this.play(this.script.shift()[1], now);
    if (this.next && !this.script.length && now > this.until - 120) this.flush();
    for (const [id, e] of this.ents) {
      e.fly = flies(e);
      if (e.path) { const q = Math.min(1, (now - e.t0) / e.dur), f = q * (e.path.length - 1), i = Math.min(e.path.length - 2, Math.floor(f)), k = f - i, [a, b] = [e.path[i], e.path[i + 1]]; e.x = a[0] + (b[0] - a[0]) * k; e.y = a[1] + (b[1] - a[1]) * k; e.walk = f; face(e, b[0] - a[0], b[1] - a[1]); const step = Math.floor(f * 2); if (step !== e.foot && !e.fly) { this.vfx.dust(e.x, e.y + B.ch * 0.33, S * (e.boss ? 1.8 : 1), now, e.boss ? 10 : 4); if (e.boss) this.vfx.shake(now, 3, 200); sfx('walk'); } e.foot = step; if (q >= 1) { e.path = null; e.walk = null; e.foot = 0; if (!e.fly) this.vfx.dust(e.x, e.y + B.ch * 0.33, S * 1.15, now, 6); } } else if (!e.dying) { e.walk = null; [e.x, e.y] = this.at(e); }
      if (e.dying && now - e.dying >= (e.boss ? BOSS_DYING : DYING)) { this.ents.delete(id); continue; }
      turn(e, dt, calm.matches); e.po = pose(e, now, calm.matches, e.po);
    }
    const hi = [], sel = this.sel && this.ents.get(this.sel);
    if (this.mine && this.mode?.k === 'unit') for (let c = 0; c < D.COLS; c++) for (let r = 0; r < D.ROWS; r++) if (D.inZone(this.team, c) && !this.who(c, r)) hi.push([c, r, TEAM.ally]);
    if (this.mine && this.mode?.k === 'craft') for (let c = 0; c < D.COLS; c++) for (let r = 0; r < D.ROWS; r++) if (!D.craftSpot(this.team, this.mode.id, c, r) && (this.mode.id === 'bridge' ? ![...this.ents.values()].some((e) => e.u === 'bridge' && e.r === r) : !this.who(c, r))) hi.push([c, r, '#ffc94d']);
    if (this.hover && hi.some((h) => h[0] === this.hover[0] && h[1] === this.hover[1])) hi.push([...this.hover, '#ffffff', '66']);
    const acts = this.acts, lit = acts ? this.lit() : [], bases = [];
    for (const kind of lit) for (const x of acts[kind]) { const o = typeof x === 'number' ? this.ents.get(x) : null, fill = kind === 'advance' ? '40' : '77'; if (Array.isArray(x)) hi.push([...x, GLOW[kind], fill]); else if (o?.u === 'bridge') hi.push([4, o.r, GLOW[kind], fill], [5, o.r, GLOW[kind], fill]); else if (o && o !== sel) hi.push([o.c, o.r, GLOW[kind], fill]); else if (!o) bases.push([Number(x[1]), GLOW[kind]]); }
    if (acts && this.hover && acts.advance.some((x) => x[0] === this.hover[0] && x[1] === this.hover[1]) && lit.includes('advance')) hi.push([...this.hover, '#ffffff', '66']);
    if (sel?.k === 'u' && !acts && !this.mode) for (let c = 0; c < D.COLS; c++) for (let r = 0; r < D.ROWS; r++) if (D.cheb(sel, { c, r }) <= sel.rng && !(sel.c === c && sel.r === r)) hi.push([c, r, sel.t === this.team ? '#a9c8ff' : '#ffb3bb', '1f']);
    if (this.mine && !sel && !this.mode) for (const id of Object.keys(this.you.acts || {})) { const o = this.ents.get(+id); if (o) hi.push([o.c, o.r, '#ffe08a', '1f']); } // whoever can act
    if (sel && sel.u !== 'bridge') hi.push([sel.c, sel.r, '#ffe08a', '66']);
    B.cam = this.vfx.offset(now); B.drawGround(t, this.next ? [] : this.st.marks, hi);
    const flags = [this.m.bases[0]?.flag, this.m.bases[1]?.flag || this.m.players.find((p) => p.team === 1)?.flag];
    const far = B.tall ? 1 - this.team : 0; for (const k of [far, 1 - far]) { const b = this.st.bases[k]; if (b) { const d = ((this.shown ||= [{}, {}])[k]); Object.assign(d, b); if (this.hpNow?.[k] != null) d.hp = this.hpNow[k]; if (this.scarNow[k]) d.scars = this.scarNow[k]; B.drawBase(k, d, this.m.bases[k], this.jolt[k], now); } }
    for (const [team, color] of bases) B.glowBase(team, color, t);
    const list = this.order; list.length = 0; for (const e of this.ents.values()) list.push(e); list.sort(byDepth); for (const e of list) if (e.u === 'bridge') B.drawBridge(e, flags[e.t], t);
    for (const e of list) if (typeof e.gd === 'number') { const o = this.ents.get(e.gd); if (o) { g.strokeStyle = '#9fdcff'; g.lineWidth = 3; g.setLineDash([6, 6]); g.lineDashOffset = -t * 20; g.beginPath(); g.moveTo(e.x, e.y); g.lineTo(o.x, o.y); g.stroke(); g.setLineDash([]); } } // who is guarding whom
    this.vfx.draw(g, now, true);
    for (const e of list) if (e.u !== 'bridge') B.drawEnt(e, t, { selected: e.id === this.sel, flag: flags[e.t] });
    for (const e of list) B.drawBar(e);
    keep(this.shots, now); for (const p of this.shots) if (now >= p.t0) drawShot(g, p, (now - p.t0) / p.ms, S * (p.big ? 1.6 : 1), now);
    this.vfx.draw(g, now, false);
    B.drawWeather(t);
    keep(this.pops, now); g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.font = `800 ${Math.round(Math.max(17, S * 0.27) * 1.18)}px Grenze,Georgia,serif`; g.strokeStyle = '#14101a'; g.lineWidth = 5;
    for (const p of this.pops) { const q = (now - p.t0) / p.ms, k = p.big * (calm.matches ? 1 : 0.3 + 0.7 * spring(Math.min(1, q / 0.42)) + 0.22 * Math.max(0, 1 - q / 0.16)), rise = 1 - (1 - q) ** 3; g.globalAlpha = q > 0.72 ? (1 - q) / 0.28 : 1; g.save(); g.translate(p.x, Math.max(16, p.y - rise * S * 0.55)); g.scale(k, k); if (!calm.matches) g.rotate(p.lean * (1 - rise)); g.strokeText(p.text, 0, 0); g.fillStyle = p.color; g.fillText(p.text, 0, 0); g.restore(); } g.globalAlpha = 1;
    const left = Math.max(0, Math.ceil((this.until - now) / 1000)), ck = $('#bt-clock', this.el), txt = this.phase.phase === 'plan' && this.phase.seat >= 0 ? `${left}s` : ''; if (ck.textContent !== txt) { ck.textContent = txt; ck.classList.toggle('low', left <= 8); if (this.mine && left <= 5 && left > 0) sfx('tick'); }
  }
  who(c, r) { for (const e of this.ents.values()) if (!e.dying && e.u !== 'bridge' && e.c === c && e.r === r) return e; return null; }

  /* ----------------------------------------------------------------- HUD */
  hud() {
    const p = this.phase, me = this.mine; $('#bt-phase').textContent = this.spectator ? (p.phase === 'resolve' ? 'Live · In action' : 'Spectating live') : p.phase === 'countdown' ? 'Get ready' : me ? 'Your turn' : p.phase === 'resolve' || this.busy ? 'In action' : p.team === this.team ? "Ally's turn" : this.boss ? "Boss's turn" : "Opponent's turn"; $('#bt-round').textContent = p.round ? `Round ${p.round} of ${this.st.max}${p.round >= D.DRUMS_FROM ? `, drums +${Math.round((D.drums(p.round) - 1) * 100)}%` : ''}` : '';
    this.el.classList.toggle('my-turn', me); const endBtn = $('#bt-end', this.el); if (endBtn) endBtn.disabled = !me; this.st.bases.forEach((b, t) => b && this.baseHp(t, b.hp, b.scars)); const b = this.st.ents.find((e) => e.boss); if (b) { this.bossHp(b); $('#bt-ph').textContent = `Phase ${this.st.phase}`; }
  }
  setBar(k, hp, max) { const e = $(`[data-hp="${k}"]`, this.el); if (!e) return; $('i', e).style.transform = `scaleX(${Math.max(0, hp / max)})`; $('span', e).textContent = `${num(hp)} / ${num(max)}`; }
  baseHp(t, hp, marks) { (this.hpNow ||= [])[t] = hp; if (marks) this.scarNow[t] = marks; const b = this.st.bases[t]; if (b) this.setBar(t, hp, b.max); }
  bossHp(e) { this.setBar('boss', e.hp, e.max); }
  cards() {
    if (this.spectator || !this.you) return;
    const y = this.you, me = this.mine; $('#bt-cp').innerHTML = `${icon('energy')}<b>${y.cp}</b><small>Command</small>`;
    // A big deck is dealt a few cards at a time: the arrows, a swipe, or the mouse wheel bring up the rest.
    const deck = this.m.deck, n = this.handSize, more = deck.length > n; this.hand = more ? Math.max(0, Math.min(this.hand, deck.length - n)) : 0; const page = (d, t) => `<button class="hpage" data-page="${d}" aria-label="${t} cards"><b>${d < 0 ? '‹' : '›'}</b></button>`;
    $('#bt-cards').classList.toggle('paged', more);
    $('#bt-cards').innerHTML = (more ? page(-1, 'Previous') : '') + deck.slice(this.hand, this.hand + n).map((id) => { const u = D.UNITS[id], left = y.left?.[id], gone = left === 0, poor = y.cp < u.cost || gone; return `<button class="hcard ${this.mode?.id === id ? 'sel' : ''} ${poor ? 'poor' : ''}" style="--r:${D.RARITIES[u.rarity].color}" data-unit-card="${id}" ${me && !poor ? '' : 'disabled'} title="${esc(u.name)}, ${u.role}"><span class="cost">${u.cost}</span><canvas class="pt" data-unit="${id}" ${this.skins[id] ? `data-skin="${this.skins[id]}"` : ''}></canvas><span class="hn">${gone ? 'None free' : esc(u.name)}</span>${left != null && left < 10 ? `<span class="hleft" title="Free soldiers you can still send">×${left}</span>` : ''}</button>`; }).join('') + (more ? `${page(1, 'Next')}<small class="hpos">${this.hand + 1}–${this.hand + n} of ${deck.length}</small>` : '');
    // The fort decides which plans are known. Four fit at a time, and a button turns to the rest.
    const full = y.slotsUsed >= y.slots, kinds = D.structuresAt(this.m.fort || 1), many = kinds.length > 4; this.plans = (this.plans || 0) % Math.ceil(kinds.length / 4); const from = this.plans * 4; $('#bt-crafts').classList.toggle('many', many);
    $('#bt-crafts').innerHTML = `<small>Craft ${y.slotsUsed}/${y.slots}</small>` + kinds.slice(from, from + 4).map((k) => { const s = D.STRUCTURES[k]; const ok = Object.entries(s.cost).every(([m, n]) => this.mats[m] >= n); return `<button class="ccard ${this.mode?.id === k ? 'sel' : ''}" data-craft="${k}" ${me && ok && !full ? '' : 'disabled'} title="${esc(s.desc)}"><img src="/assets/structs/${k}.png" alt=""><b>${s.short || s.name.split(' ').at(-1)}</b><span>${Object.entries(s.cost).map(([m, n]) => price(m, n, this.mats[m])).join('')}</span></button>`; }).join('') + (many ? `<button class="cpage" data-plans="1" aria-label="More structures">${this.plans + 1}/${Math.ceil(kinds.length / 4)}<b>›</b></button>` : '');
    hydrate(this.el); this.orders();
  }
  get handSize() { return this.m.deck.length <= D.DECK_SIZE ? D.DECK_SIZE : innerWidth >= 1280 ? 6 : 5; }
  /** Turn to the next few cards. Past either end the hand comes round again. */
  turnHand(d, step = this.handSize) { const end = this.m.deck.length - this.handSize; if (end <= 0) return; this.hand = d > 0 ? (this.hand >= end ? 0 : Math.min(end, this.hand + step)) : this.hand <= 0 ? end : Math.max(0, this.hand - step); this.cards(); }
  /** The perk line under a selected soldier. Counts are shown only for your own soldiers. */
  perkLine(e) {
    const P = e.k === 'u' && D.PERKS[e.u], mine = e.s === this.m.seat && e.t === this.team && !e.from && this.m.perks?.[e.u]; if (!P || !this.m.perks) return '';
    const tier = e.pk ?? -1, off = tier < 0, why = !off ? D.perkText(e.u, tier) : e.from ? 'Reinforcements fight without their perk' : mine ? D.unlockPerkText(e.u) : 'This soldier\'s perk is locked';
    return `<div class="ordp ${off ? 'off' : ''}"><div class="ordph"><b>${off ? icon('lock') : ''}${esc(P.name)}</b><span class="tag ${off ? '' : 'ok'}">${tierName(tier)}</span></div><small>${esc(why)}</small>${mine ? `<div class="ordpb">${perkBar(mine)}<small>${perkCount(mine)}${mine.need ? ` for ${off ? 'perk' : `Tier ${tier + 1}`}` : ''}</small></div>` : ''}</div>`;
  }
  /** Which of the selected unit's actions are lit: the chosen one, or attacks and moves together until one is chosen. */
  lit() { return UNIT_KINDS.includes(this.mode?.k) ? [this.mode.k] : this.mode ? [] : ['attack', 'advance']; }
  /** One line that always says whose turn it is and what a tap will do. */
  tip() {
    const M = this.mode?.k, A = this.acts, p = this.phase;
    if (!this.mine) return p.phase !== 'plan' || this.busy ? '' : p.team === this.team ? 'Your ally is choosing an action' : this.boss ? `${this.boss.name} is choosing an action` : "Opponent's turn";
    if (M === 'unit') return 'Tap a blue tile to deploy';
    if (M === 'craft') return D.STRUCTURES[this.mode.id].desc;
    if (M === 'attack') return 'Tap a red target to attack';
    if (M === 'defend') return 'Tap an ally or your base to guard it';
    if (M === 'advance') return A?.go ? 'Tap a blue tile, or Advance again to march' : 'Tap a blue tile to move there';
    if (A) return A.attack.length ? 'Tap red to attack, blue to advance' : 'Tap a blue tile to advance';
    return 'Your turn: pick 1 action';
  }
  orders() {
    const o = $('#bt-orders', this.el), e = this.sel && this.ents.get(this.sel), A = this.acts; $('#bt-tip', this.el).textContent = this.tip();
    if (!e) { o.innerHTML = ''; return; }
    const name = e.boss ? this.boss.name : e.k === 's' ? D.STRUCTURES[e.u].name : D.UNITS[e.u].name, ward = typeof e.gd === 'number' ? this.ents.get(e.gd) : null, guard = ward ? `, defending ${D.UNITS[ward.u].name}` : e.gd ? ', defending the base' : e.st === 'hold' ? ', braced' : '';
    const stats = `${num(e.hp)} / ${num(e.max)} HP${e.atk ? `, ${num(e.atk)} damage` : ''}${e.k === 'u' ? `, move ${e.mv}, range ${e.rng}` : ''}`;
    o.innerHTML = `<div class="ord"><div class="ordn"><b>${esc(name)}</b><small>${stats}${guard}${e.from ? `, sent by ${esc(e.from)}` : ''}</small></div>${this.perkLine(e)}${A ? UNIT_KINDS.map((k) => `<button class="btn strat ${k} ${this.mode?.k === k ? 'on' : ''}" data-kind="${k}" title="${D.UNIT_ACTIONS[k].desc}" ${A[k].length ? '' : 'disabled'}>${icon(D.UNIT_ACTIONS[k].icon)}${D.UNIT_ACTIONS[k].name}</button>`).join('') : ''}<button class="btn sm" data-desel="1" aria-label="Close">${icon('close')}</button></div>`;
  }
  /** Send the turn's one action. Nothing else can be tapped until the server answers, and a refused action gives the turn back. */
  async send(a, p) {
    if (!this.mine) return false;
    this.busy = true; this.mode = null; this.hud(); this.cards();
    try { await act(a, p); return true; } catch (e) { toast(e.message, 'bad'); this.busy = false; if (!this.dead) { this.hud(); this.cards(); } return false; }
  }
  unitAct(kind, p) { sfx('card'); return this.send('unit_action', { id: this.sel, kind, ...p }); }
  place(t) { const M = this.mode; if (!t || !M) return; if (M.k === 'unit') this.send('deploy', { unit: M.id, c: t[0], r: t[1] }); else if (M.k === 'craft') this.send('craft', { kind: M.id, c: t[0], r: t[1] }); }
  /** A tap on tile `t`, or on the keep of side `base`. With a unit selected, a lit target carries the action out at once. */
  tap(t, base = null) {
    $('.bt-banner', this.el)?.remove();
    if (t && (this.mode?.k === 'unit' || this.mode?.k === 'craft')) return this.place(t);
    const who = t && this.who(...t), e = who || (t && D.isRiver(t[0]) && [...this.ents.values()].find((x) => x.u === 'bridge' && x.r === t[1])) || null, ref = e ? e.id : base === null ? null : 'b' + base, A = this.acts;
    if (A) {
      const lit = this.lit();
      if (!who && t && lit.includes('advance') && A.advance.some((x) => x[0] === t[0] && x[1] === t[1])) return this.unitAct('advance', { c: t[0], r: t[1] });
      for (const kind of ['attack', 'defend']) if (ref !== null && lit.includes(kind) && A[kind].includes(ref)) return this.unitAct(kind, { targetId: ref });
      if (this.mode && ref !== null) return toast('That is out of reach');
    }
    this.mode = null; this.sel = e ? e.id : null; if (e) sfx('click'); this.cards();
  }
  bind() {
    const s = (this.ac = new AbortController()).signal, spot = (e) => { const r = this.cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }, at = (e) => this.board.tile(...spot(e)); let drag = null;
    this.cv.addEventListener('pointerup', (e) => { if (!drag) this.tap(at(e), this.board.baseAt(...spot(e))); }, { signal: s }); this.cv.addEventListener('pointermove', (e) => { this.hover = at(e); }, { signal: s }); this.cv.addEventListener('pointerleave', () => { this.hover = null; }, { signal: s });
    this.el.addEventListener('pointerdown', (e) => { const c = e.target.closest('[data-unit-card],[data-craft]'); if (!c || c.disabled) return; c.releasePointerCapture?.(e.pointerId); drag = { k: c.dataset.craft ? 'craft' : 'unit', id: c.dataset.unitCard || c.dataset.craft, x: e.clientX, y: e.clientY, was: this.mode?.id }; }, { signal: s });
    addEventListener('pointermove', (e) => { if (!drag) return; if (!drag.on && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 12) { drag.on = true; this.mode = { k: drag.k, id: drag.id }; this.orders(); } if (drag.on) this.hover = at(e); }, { signal: s });
    addEventListener('pointerup', (e) => { const d = drag; drag = null; if (!d) return; if (d.on) { const t = at(e); if (t) this.place(t); else { this.mode = null; const dx = e.clientX - d.x; if (d.k === 'unit' && Math.abs(dx) > 40 && e.target.closest?.('.bt-hand')) this.turnHand(dx < 0 ? 1 : -1); else this.cards(); } this.hover = null; } else { this.mode = d.was === d.id ? null : { k: d.k, id: d.id }; this.sel = null; sfx('card'); this.cards(); } }, { signal: s });
    addEventListener('pointercancel', () => { drag = null; }, { signal: s });
    let spun = 0; $('#bt-cards', this.el)?.addEventListener('wheel', (e) => { e.preventDefault(); const v = e.deltaY || e.deltaX; if (Math.abs(v) < 4 || e.timeStamp - spun < 120) return; spun = e.timeStamp; this.turnHand(v, 1); }, { signal: s, passive: false }); addEventListener('resize', () => this.cards(), { signal: s });
    this.el.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b || b.disabled) return;
      if (b.dataset.page) { sfx('click'); return this.turnHand(+b.dataset.page); }
      if (b.dataset.plans) { sfx('click'); this.plans++; return this.cards(); }
      if (b.id === 'bt-end') { sfx('horn'); this.send('end_turn'); } else if (b.id === 'bt-spec-leave' || b.classList.contains('bt-quit')) this.leave(); else if (b.id === 'bt-join-help' && this.joinHelp) { b.disabled = true; this.joinHelp(); }
      else if (b.dataset.kind) { const k = b.dataset.kind; if (k === 'advance' && this.mode?.k === k && this.acts?.go) this.unitAct(k, {}); else { sfx('click'); this.mode = this.mode?.k === k ? null : { k }; this.orders(); } }
      else if (b.dataset.desel) { this.sel = null; this.mode = null; this.cards(); }
      else if (b.dataset.unitCard && e.detail === 0) { this.mode = { k: 'unit', id: b.dataset.unitCard }; this.cards(); } else if (b.dataset.craft && e.detail === 0) { this.mode = { k: 'craft', id: b.dataset.craft }; this.cards(); } // keyboard
    }, { signal: s });
  }
}
