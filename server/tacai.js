// AI commanders. They issue the same orders through the same engine calls a person uses.
import * as D from '../public/shared/data.js';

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
  return { pid: null, name: name || pick(NAMES), team, deck: cards, levels: Object.fromEntries(cards.map((c) => [c, lvl])), forge: facility, spire: 1, walls: facility, slots: D.fort(fort).slots, fort, skins: skins || {}, cpMul: d.cp, crafts: d.crafts, flag: flag || { name: 'Free Company', v: 0, c1: pick(D.FLAG_COLORS.slice(0, 8)), c2: pick(['#f4efe2', '#171b24']), p: pick(D.FLAG_PATTERNS), e: pick(D.FLAG_EMBLEMS.slice(0, 8)) } };
}

/** Spend one turn for a seat. Crafting uses the seat's own field stores, never a real player's materials. */
export function plan(sim, seat) {
  const p = sim.players[seat], me = p.team, foes = sim.units(1 - me), mine = sim.units(me), boss = !!sim.boss;
  const fwd = (c) => (me === 0 ? c : D.COLS - 1 - c); // 0 = my back line
  const col = (d) => (me === 0 ? d : D.COLS - 1 - d);
  const near = foes.filter((e) => fwd(e.c) <= 5);
  const lane = (near.length ? near : foes).reduce((a, e) => { a[e.r] += e.hp; return a; }, [0, 0, 0, 0, 0]);
  if (!p.focus || sim.round % 4 === 0) p.focus = pick(D.CAUSEWAYS);
  // Meet the largest threat; otherwise keep massing on one crossing.
  const danger = near.length ? lane.indexOf(Math.max(...lane)) : p.focus;

  const air = foes.some((e) => e.fly);
  for (let guard = 0; guard < 8; guard++) {
    const can = p.deck.filter((id) => D.UNITS[id].cost <= p.cp && !p.used.includes(id) && (!p.stock || sim.fielded(seat, id) < (p.stock[id] || 0)));
    if (!can.length) break;
    const front = mine.filter((e) => D.UNITS[e.unit]?.rng < 1.4).length, back = mine.length - front;
    const score = (id) => {
      const u = D.UNITS[id], melee = u.rng < 1.4; let s = u.cost * 0.6 + Math.random() * 2;
      if (air && u.targets === 'all') s += 2;
      if (melee && front <= back) s += 2.2;
      if (!melee && back < front) s += 2;
      if (u.role === 'Support') s += mine.length >= 2 && !mine.some((e) => e.unit === id) ? 1 : -4;
      if (u.targets === 'tower') s += boss ? 0.5 : near.length ? -3 : mine.length >= 2 ? 1.5 : -1;
      if (near.length >= 3 && u.splash) s += 2;
      return s;
    };
    const id = can.map((x) => [score(x), x]).sort((a, b) => b[0] - a[0])[0][1], u = D.UNITS[id];
    const want = near.length && u.rng < 1.4 ? Math.max(0, Math.min(3, Math.min(...near.map((e) => fwd(e.c))) - 1)) : u.rng < 1.4 ? 3 : u.role === 'Support' ? 1 : 2;
    let best = null;
    for (let d = 0; d < D.ZONE; d++) for (let r = 0; r < D.ROWS; r++) { const c = col(d); if (sim.at(c, r)) continue; const s = Math.abs(d - want) * 1.3 + Math.abs(r - danger) + Math.random() * 0.4; if (!best || s < best.s) best = { s, c, r }; }
    if (!best || sim.deploy(seat, id, best.c, best.r)) break;
    mine.push(sim.at(best.c, best.r));
  }

  // Crafting.
  if (p.crafts > 0 && sim.round >= 2 && Math.random() < 0.55) {
    const own = sim.structs(me).filter((s) => s.seat === seat), open = (k) => (D.STRUCTURES[k].fort || 1) <= (p.fort || 1), best = { cannon: open('steamgun') ? 'steamgun' : 'cannon', tower: open('turret') ? 'turret' : 'tower', wall: open('bulwark') ? 'bulwark' : 'wall' }, has = (k) => own.some((s) => s.kind === (best[k] || k));
    const kind = !has('cannon') && !boss ? 'cannon' : air && !has('tower') ? 'tower' : near.length > 2 && !has('wall') ? 'wall' : !has('bridge') ? 'bridge' : open('aegis') && !has('aegis') ? 'aegis' : open('radar') && !has('radar') ? 'radar' : 'tower', plan = best[kind] || kind;
    for (let i = 0; i < 12; i++) {
      const spot = kind === 'bridge' ? [D.RIVER[0], pick([0, 2, 4])] : [col(kind === 'wall' ? 3 : pick([0, 1, 2])), kind === 'wall' ? danger : pick([0, 1, 2, 3, 4])];
      if (!sim.canCraft(seat, plan, ...spot)) { sim.build(seat, plan, ...spot); p.crafts--; break; }
    }
  }

  // Individual orders.
  const myBase = sim.bases[me], guns = sim.structs(1 - me).filter((s) => !D.STRUCTURES[s.kind].block && s.kind !== 'bridge'), hurt = myBase && myBase.hp / myBase.max < 0.4;
  let raiders = 0;
  for (const e of sim.units(me)) {
    if (e.seat !== seat || e.boss) continue;
    const u = D.UNITS[e.unit];
    if (u.targets === 'tower') { sim.strategy(seat, e.id, 'siege'); continue; }
    if (hurt && near.length && u.rng >= 4 && fwd(e.c) <= 3) { sim.strategy(seat, e.id, 'hold'); continue; }
    if (guns.length && !near.length && raiders < 2 && (u.fly || e.mv >= 2)) { raiders++; sim.strategy(seat, e.id, 'siege'); continue; }
    const healer = foes.find((f) => D.UNITS[f.unit]?.heal && D.cheb(f, e) <= e.mv + e.rng);
    if (healer && !sim.strategy(seat, e.id, 'target', { id: healer.id })) continue;
    sim.strategy(seat, e.id, 'advance');
  }
}
