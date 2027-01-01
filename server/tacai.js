// AI commanders. They take one action a turn, through the same engine calls a person uses.
import * as D from '../public/shared/data.js';
import { BOSS } from './tactics.js';

const pick = (a) => a[(Math.random() * a.length) | 0];
const NAMES = ['Aldric Fenmoor', 'Sable Winterrow', 'Torv Ashgate', 'Ysolde Karr', 'Brannoch Vey', 'Ottiline Marsh', 'Perrin Oxhollow', 'Mirelle Stroud',
  'Garrick Thorne', 'Hestia Quill', 'Dunstan Rook', 'Wren Calloway', 'Isembard Pike', 'Liora Dunmere', 'Casimir Holt', 'Nell Harrowgate'];

/** Build a balanced deck for an AI player. */
export function aiDeck(avgLevel = 1, difficulty = 'normal') {
  const max = difficulty === 'easy' ? (avgLevel < 3 ? 0 : 1) : avgLevel < 3 ? 1 : avgLevel < 6 ? 3 : 4;
  const pool = D.ROSTER.map((id) => D.UNITS[id]).filter((u) => D.RARITIES[u.rarity].order <= max && u.src.type !== 'quest' && u.src.type !== 'boss'), deck = [];
  const take = (f) => { const o = pool.filter((u) => !deck.includes(u.id) && f(u)); if (o.length) deck.push(pick(o).id); };
  take((u) => u.role === 'Tank');
  take((u) => u.role === 'Ranged' || u.role === 'Mage');
  take((u) => u.targets === 'all' && u.cost <= 4);
  take((u) => u.cost <= 3);
  take((u) => u.role === 'Fighter' || u.role === 'Swarm');
  while (deck.length < D.DECK_SIZE) take(() => true);
  return deck;
}
export function makeAI({ team, level = 1, difficulty = 'normal', facility = 1, tier = 1, fort = D.firstLevel(tier), name, deck, skins, flag = null }) {
  const d = D.DIFFICULTY[difficulty] || D.DIFFICULTY.normal, lvl = Math.max(1, Math.min(D.MAX_UNIT_LEVEL, Math.round(level + d.lvl))), cards = deck || aiDeck(lvl, difficulty);
  return { pid: null, name: name || pick(NAMES), team, deck: cards, levels: Object.fromEntries(cards.map((c) => [c, lvl])), forge: facility, spire: 1, walls: facility, slots: D.fort(fort).slots, fort, skins: skins || {}, cpMul: d.cp, crafts: d.crafts, difficulty, flag: flag || { name: 'Free Company', v: 0, c1: pick(D.FLAG_COLORS.slice(0, 8)), c2: pick(['#f4efe2', '#171b24']), p: pick(D.FLAG_PATTERNS), e: pick(D.FLAG_EMBLEMS.slice(0, 8)) } };
}

/** The Wild Horde: every beast and not one person. It crafts nothing, and its strength follows the player's deck and the land at stake. */
export function makeHorde({ team, level, land, fort, facility = 1 }) {
  const w = D.wildHorde(level, land), ai = makeAI({ team, level: w.level, fort, facility, deck: [...D.MONSTERS], name: 'Wild Horde', flag: { name: 'Untamed Beasts', v: 0, c1: '#2f8f5b', c2: '#14181f', p: 'diagonal', e: 'wolf' } });
  return { ...ai, levels: Object.fromEntries(D.MONSTERS.map((id) => [id, w.level])), cpMul: w.cp, crafts: 0 };
}

/* What an action is worth. Everything is measured in the same coin: a soldier is worth 100 per Command Point it cost. */
const worth = (e) => (e.k === 's' ? 220 + D.STRUCTURES[e.kind].hp / 20 : Math.max(1, D.UNITS[e.unit]?.cost || 1) * 100);
const ready = (sim, e) => { const u = D.UNITS[e.unit]; return e.atk * sim.form(e).mul * (1 + e.grow) * D.drums(sim.round) * (u.count > 1 ? Math.ceil((e.hp / e.max) * u.count) / u.count : 1) * (e.first ? u.firstStrike : 1); };
const against = (e, t) => D.blow(t) * (D.UNITS[e.unit].targets === 'tower' && t.k === 'u' && !t.boss ? 0.4 : 1);

function strikeValue(sim, e, t, power) {
  const dmg = power * against(e, t);
  if (t.base) { const b = sim.bases[t.team]; return dmg >= b.hp ? 1e6 : 220 + (dmg / b.max) * 2200; }
  if (t.boss) return 200 + (dmg / t.max) * 4000;
  const hp = t.hp + (t.sh || 0), splash = D.UNITS[e.unit].splash ? sim.units(t.team).filter((x) => x !== t && D.cheb(x, t) <= 1).length * 50 : 0;
  return 60 + worth(t) * (Math.min(dmg, hp) / t.max) + (dmg >= hp ? worth(t) * 0.5 + 60 : 0) + (D.UNITS[t.unit]?.heal ? 40 : 0) + splash;
}

/** Choose and carry out the single best action for a seat. Returns what it did. Crafting uses the seat's own field stores, never a real player's materials. */
export function plan(sim, seat) {
  const p = sim.players[seat], me = p.team, foes = sim.units(1 - me), mine = sim.units(me), own = mine.filter((e) => e.seat === seat), boss = sim.boss;
  const fwd = (c) => (me === 0 ? c : D.COLS - 1 - c), col = fwd; // 0 = my back line, and the same sum turns a depth back into a column
  const near = foes.filter((e) => fwd(e.c) <= 5 && !e.boss), noise = { easy: 130, hard: 8 }[p.difficulty] ?? 30, moves = [], add = (score, what, run) => moves.push({ score: score + sim.random() * noise, what, run });
  const power = new Map([...mine, ...foes].filter((e) => !e.boss).map((e) => [e, ready(sim, e)])); if (boss) power.set(boss, boss.atk * D.drums(sim.round));
  /** The heaviest single blow the enemy could land on this spot next turn. */
  const threat = (t, c, r) => { const at = t.base ? t : { ...t, c, r }; return foes.reduce((m, f) => (sim.dist(f, at) <= (f.boss ? f.rng : sim.form(f).rng + 1) && (f.boss || sim.canHit(f, t)) ? Math.max(m, power.get(f) * (f.boss ? 1 : against(f, t))) : m), 0); };

  const base = sim.baseOf(me), baseRisk = base ? threat(base) : 0;
  for (const e of own) {
    const o = sim.options(e), u = D.UNITS[e.unit], go = (kind, x) => () => sim.command(seat, { id: e.id, kind, ...x }), risk = threat(e, e.c, e.r);
    for (const ref of o.attack) { const t = sim.find(ref); if (t.kind !== 'bridge') add(strikeValue(sim, e, t, power.get(e)) + (risk >= e.hp ? 50 : 0), 'attack', go('attack', { targetId: ref })); }
    // Step in front of someone worth more than the blow costs, or of a base about to fall.
    for (const ref of o.defend) {
      const t = sim.find(ref); if (t === e) continue;
      const hit = t.base ? baseRisk : threat(t, t.c, t.r), lethal = t.base ? hit >= base.hp : hit >= t.hp; if (!lethal || hit / 1.25 >= e.hp + e.max * D.GUARD_SHIELD) continue;
      add(t.base ? 5e4 : 20 + worth(t) * 0.55 - worth(e) * (hit / 1.25 / e.max) * 0.5, 'defend', go('defend', { targetId: ref }));
    }
    // Press forward along the shortest way; the closer to a target, the better.
    if (o.go) {
      const [c, r] = o.go, gain = fwd(c) - fwd(e.c), danger = threat(e, c, r), support = u.role === 'Support', lead = fwd(c) > Math.max(0, ...mine.filter((x) => x !== e).map((x) => fwd(x.c))), from = { ...e, c, r }, rng = sim.form(e).rng;
      const in1 = (t) => t && sim.canHit(e, t) && sim.dist(from, t) <= rng + 1, gate = sim.baseOf(1 - me), siege = in1(gate), sets = siege ? Math.min(400, strikeValue(sim, e, gate, power.get(e)) * 0.6) : foes.some(in1) ? 60 : 0;
      if (gain > 0 && !(e.rng > 1 && o.attack.length && !siege)) add(70 + gain * (foes.length < mine.length ? 65 : 45) + sets + (u.rng < 1.4 && !support ? 25 : 0) - (danger >= e.hp ? worth(e) * 0.4 : 0) - (support && lead ? 150 : 0), 'advance', go('advance', { c, r }));
    }
  }

  // Deploy whoever the field needs most.
  const can = p.deck.filter((id) => D.UNITS[id].cost <= p.cp && (!p.stock || sim.fielded(seat, id) < (p.stock[id] || 0)));
  if (can.length && own.filter((e) => !e.guard && !D.UNITS[e.unit].token).length < D.UNIT_CAP) {
    const air = foes.some((e) => e.fly && !e.boss), front = mine.filter((e) => D.UNITS[e.unit].rng < 1.4).length, back = mine.length - front, lane = (near.length ? near : foes).reduce((a, e) => { a[e.r] += e.hp; return a; }, [0, 0, 0, 0, 0]);
    const row = near.length ? lane.indexOf(Math.max(...lane)) : D.CAUSEWAYS[Math.floor(sim.random() * 2)], need = Math.max(-40, 200 - own.length * 42) + (near.length > own.length ? 70 : 0) + (p.cp >= D.MAX_CP - 2 ? 60 : 0);
    const risks = new Map(), spotRisk = (c, r) => { const k = c * D.ROWS + r; if (!risks.has(k)) risks.set(k, threat({ k: 'u', fly: false }, c, r)); return risks.get(k); };
    for (const id of can) {
      const u = D.UNITS[id], melee = u.rng < 1.4; let s = need + u.cost * 16;
      if (air && u.targets === 'all') s += 45;
      if (melee ? front <= back : back < front) s += 40;
      if (u.role === 'Support') s += mine.length >= 2 && !mine.some((e) => e.unit === id) ? 15 : -90;
      if (u.targets === 'tower') s += boss ? 20 : near.length ? -60 : mine.length >= 2 ? 30 : -20;
      if (near.length >= 3 && u.splash) s += 40;
      add(s, 'deploy', () => {
        const want = near.length && melee ? Math.max(0, Math.min(3, Math.min(...near.map((e) => fwd(e.c))) - 1)) : melee ? 3 : u.role === 'Support' ? 1 : 2, hp = D.unitStats(id, p.levels[id] || 1).hp; let best = null;
        for (let d = 0; d < D.ZONE; d++) for (let r = 0; r < D.ROWS; r++) { const c = col(d); if (sim.at(c, r)) continue; const k = Math.abs(d - want) * 1.3 + Math.abs(r - row) + (spotRisk(c, r) >= hp ? 6 : 0); if (!best || k < best.k) best = { k, c, r }; }
        return best ? sim.deploy(seat, id, best.c, best.r) : 'no room';
      });
    }
  }

  // Build one thing the field is missing.
  if (p.crafts > 0 && sim.round >= 2 && sim.slotsUsed(seat) < p.slots) {
    const works = sim.structs(me).filter((s) => s.seat === seat), open = (k) => (D.STRUCTURES[k].fort || 1) <= (p.fort || 1), pick = (a, b) => (open(a) ? a : b), has = (k) => works.some((s) => s.kind === k), gun = pick('steamgun', 'cannon'), tower = pick('turret', 'tower'), wall = pick('bulwark', 'wall'), air = foes.some((e) => e.fly && !e.boss);
    const kind = !has(gun) && !boss ? gun : air && !has(tower) ? tower : near.length > 2 && !has(wall) ? wall : !has('bridge') && !sim.bridge(2) ? 'bridge' : open('aegis') && !has('aegis') ? 'aegis' : open('radar') && !has('radar') ? 'radar' : tower;
    const spots = kind === 'bridge' ? [2, 0, 4].map((r) => [D.RIVER[0], r]) : (D.STRUCTURES[kind].block ? [3] : [2, 1, 0]).flatMap((d) => [2, 1, 3, 0, 4].map((r) => [col(d), r])), spot = spots.find(([c, r]) => !sim.canCraft(seat, kind, c, r));
    if (spot) add((kind === 'bridge' ? 60 : 140) + near.length * 20 + (own.length >= 2 ? 40 : -60), 'craft', () => { sim.build(seat, kind, ...spot); p.crafts--; return null; });
  }

  moves.sort((a, b) => b.score - a.score);
  for (const m of moves) { if (m.score <= 0) break; if (!m.run()) return m.what; } // anything refused is simply skipped
  return 'pass';
}

/** Let AI play a whole battle, turn by turn. Used by the balance script and the tests. */
export function playOut(sim) {
  while (!sim.over) { const seat = sim.nextTurn(); if (seat === null) break; if (seat === BOSS) sim.bossTurn(); else plan(sim, seat); sim.takeEvents(); }
  return sim;
}
