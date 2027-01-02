// The turn-based battle engine. Deterministic: no dice, so every exchange can be planned like chess.
// The one thing left to chance is which section of a fort a blow breaks. That never changes how much health the fort loses.
// Battles run like chess: nextTurn() hands the turn to one seat, which takes a single action (deploy, build, or
// command one unit to attack, defend, or advance) or passes. A round is one turn for every seat and the boss.
// Everything that happens is written to an event list the client animates. Positions are [column, row] on a 10x5 board.
import * as D from '../public/shared/data.js';

const { COLS, ROWS } = D;
const key = (c, r) => c * ROWS + r;
const inside = (c, r) => c >= 0 && c < COLS && r >= 0 && r < ROWS;
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const SPLASH = 0.6;
export const BOSS = -1; // the boss's place in the turn order
/** Strength of a soldier's perk as a fraction, or 0 when this is another soldier or the perk is locked. */
const perk = (e, id) => (e && e.unit === id && e.pk >= 0 ? D.PERKS[id].v[e.pk] / 100 : 0);

export class Tactics {
  /**
   * players: [{ pid, name, team, deck, levels, forge, spire, walls, slots, fort, skins, perks }]
   *   perks: { unitId: tier } from D.perkTier, worked out by the server. Missing or -1 means locked.
   * bases:   [{ tier, lvl, max, hp, castle, dmg }, same | null for boss fights]   dmg: damage each section already carries
   */
  constructor({ players, bases, boss = null, weather, mode = '1v1', bossHpMul = 1, rounds, seed = (Math.random() * 2 ** 32) >>> 0 }) {
    this.seed = seed; // the rules use no dice; AI commanders draw on this, so a battle with the same seed and orders replays exactly
    Object.assign(this, { players, bases, weather, mode, bossId: boss, round: 0, turn: null, queue: [], seq: 1, over: null, ev: [], marks: [], fuses: [], ents: new Map() });
    this.maxRounds = rounds || (boss ? D.BOSS_ROUNDS : D.MAX_ROUNDS);
    for (const p of players) Object.assign(p, { cp: 0, stats: { deploys: 0, kills: 0, damage: 0, healed: 0, crafts: 0, structures: 0, baseDamage: 0 } });
    this.masonry = this.seed ^ 0x5bd1e995; // a stream of its own, so the AI's choices do not depend on where a wall cracked
    // Sections: `own` is the fort's health without outer works, which soak up damage first. Ruins defend a palisade that has no scars of its own.
    for (const b of bases) if (b) { b.own = b.ruin ? b.hp : b.max - (b.works || 0); b.shell = b.works || 0; b.dmg = b.ruin ? {} : { ...b.dmg }; b.struck = {}; b.start = b.hp; b.def = b.den ? D.fortOf(b).def.map((g) => ({ ...g, proj: 'stone' })) : D.fortOf(b).def; } // a den has no guns, only boulders
    if (boss) {
      const b = D.bossById(boss), fx = D.weatherFx(weather, {}, true);
      this.bossDef = b; this.phase = 1;
      this.boss = this.add({ k: 'u', boss: true, unit: b.id, team: 1, seat: -1, c: COLS - 2, r: 2, hp: Math.round(b.hp * bossHpMul), atk: Math.round((b.dmg / b.int) * 3 * fx.dmg), mv: 0, rng: b.rng <= 3.2 ? 2 : 3, fly: !!b.fly, strat: 'advance', sh: 0, slow: 0, grow: 0, lvl: b.lvl });
      this.boss.max = this.boss.hp;
      this.timers = new Map(); this.beat = 0; this.cast = false;
    }
  }
  random(from = 'seed') { let t = (this[from] = (this[from] + 0x6d2b79f5) | 0); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; }
  add(e) { e.id = this.seq++; e.max ??= e.hp; this.ents.set(e.id, e); return e; }

  /* ------------------------------------------------------------- queries */
  list(f) { const o = []; for (const e of this.ents.values()) if (e.hp > 0 && f(e)) o.push(e); return o; }
  units(team) { return this.list((e) => e.k === 'u' && (team == null || e.team === team)); }
  structs(team) { return this.list((e) => e.k === 's' && (team == null || e.team === team)); }
  /** Whoever fills a tile. Bridges are walked on, so they never fill one. */
  at(c, r) { for (const e of this.ents.values()) if (e.hp > 0 && e.c === c && e.r === r && e.kind !== 'bridge') return e; return null; }
  bridge(r, team) { for (const e of this.ents.values()) if (e.kind === 'bridge' && e.hp > 0 && e.r === r && (team == null || e.team === team)) return e; return null; }
  passable(team, fly, c, r) { return inside(c, r) && (fly || !D.isRiver(c) || D.CAUSEWAYS.includes(r) || !!this.bridge(r, team)); }
  baseDist(team, c) { return team === 0 ? c + 1 : COLS - c; } // distance from a column to `team`'s base
  dist(e, t) {
    if (t.base) return this.baseDist(t.team, e.c);
    if (t.kind === 'bridge') return Math.min(...D.RIVER.map((c) => D.cheb(e, { c, r: t.r })));
    return D.cheb(e, t);
  }
  canHit(e, t) { return t.base || t.k === 's' || !t.fly || e.fly || D.UNITS[e.unit]?.targets === 'all' || e.boss; }
  slotsUsed(seat) { return this.structs().filter((s) => s.seat === seat).length; }

  /** Copies of a soldier this seat sent to the field that are still standing. Free helpers were never part of its free army. */
  fielded(seat, unit) { return this.list((e) => e.k === 'u' && e.seat === seat && e.unit === unit && !e.from && !e.kid).length; }

  /* -------------------------------------------------------------- orders */
  deploy(seat, unit, c, r) {
    const p = this.players[seat], u = D.UNITS[unit];
    if (!p || !p.deck.includes(unit)) return 'That soldier is not in your deck';
    if (!Number.isInteger(c) || !Number.isInteger(r) || !inside(c, r) || !D.inZone(p.team, c)) return 'Deploy on your own side of the river';
    if (this.at(c, r)) return 'That tile is taken';
    if (p.stock && this.fielded(seat, unit) >= (p.stock[unit] || 0)) return p.stock[unit] ? `All ${p.stock[unit]} of your free ${u.name} are already on the field` : `Every ${u.name} is stationed in a territory. Nobody is free to take the field`;
    if (p.cp < u.cost) return `You need ${u.cost - p.cp} more Command Points`;
    if (this.units(p.team).filter((e) => e.seat === seat && !e.guard && !D.UNITS[e.unit].token).length >= D.UNIT_CAP) return `You can field ${D.UNIT_CAP} units at once`;
    p.cp -= u.cost; p.stats.deploys++;
    const e = this.spawn(unit, p.team, seat, c, r, p.levels[unit] || 1, p.forge, p.skins?.[unit], p.perks?.[unit]), kennel = perk(e, 'houndmaster');
    this.born(e);
    if (u.withUnits) for (let i = 0; i < u.withUnits.n + (kennel ? 1 : 0); i++) { const s = this.near(c, r, p.team, false); if (s) { const k = this.spawn(u.withUnits.unit, p.team, seat, s[0], s[1], e.lvl, p.forge); hearten(k, kennel); k.kid = true; this.born(k); } }
    return null;
  }
  spawn(unit, team, seat, c, r, lvl = 1, forge = 1, skin, pk = -1) {
    const s = D.unitStats(unit, lvl, forge, pk), t = D.tac(unit), u = D.UNITS[unit];
    const coats = unit === 'quiltcoat' && pk >= 0 ? Math.round(s.hp * D.PERKS[unit].v[pk] / 100) : 0;
    return this.add({ k: 'u', unit, team, seat, c, r, hp: s.hp, atk: s.dmg, heal: s.heal, mv: t.move + (unit === 'kestrel' && pk >= 0 ? 1 : 0), rng: t.range, fly: u.fly, strat: u.targets === 'tower' ? 'siege' : 'advance', tgt: null, sh: coats, slow: 0, grow: 0, first: !!u.firstStrike, lvl, skin: skin || undefined, pk: D.PERKS[unit] && pk >= 0 ? pk : -1, age: 0 });
  }
  /** A standing order for resolve(). Battles use command() instead. */
  strategy(seat, id, strat, target) {
    const e = this.ents.get(Number(id));
    if (!e || e.k !== 'u' || e.hp <= 0 || e.seat !== seat) return 'Pick one of your own units';
    if (!Object.hasOwn(D.STRATEGIES, String(strat))) return 'Unknown strategy';
    let tgt = null;
    if (strat === 'target') {
      if (target && typeof target.role === 'string') { if (!['Tank', 'Fighter', 'Ranged', 'Mage', 'Swarm', 'Support', 'Flying', 'Siege'].includes(target.role)) return 'Unknown role'; tgt = { role: target.role }; } else {
        const t = this.ents.get(Number(target?.id));
        if (!t || t.hp <= 0 || t.team === e.team) return 'Choose an enemy to target';
        if (!this.canHit(e, t)) return 'That soldier cannot reach flying enemies';
        tgt = { id: t.id };
      }
    }
    e.strat = strat; e.tgt = tgt;
    return null;
  }
  /** Validation only; the caller pays the materials, then calls build(). */
  canCraft(seat, kind, c, r) {
    const p = this.players[seat];
    if (!Object.hasOwn(D.STRUCTURES, String(kind))) return 'Unknown structure';
    const plans = D.STRUCTURES[kind].fort || 1; if ((p.fort || 1) < plans) return `${D.STRUCTURES[kind].name} needs Fort Level ${plans}`;
    const bad = D.craftSpot(p.team, kind, c, r);
    if (bad) return bad;
    if (this.slotsUsed(seat) >= p.slots) return `Your base supports ${p.slots} battlefield ${p.slots === 1 ? 'structure' : 'structures'} at a time. Upgrade it for more.`;
    if (kind === 'bridge' ? this.bridge(r) : this.at(c, r)) return kind === 'bridge' ? 'There is already a bridge in that lane' : 'That tile is taken';
    return null;
  }
  build(seat, kind, c, r) {
    const p = this.players[seat], S = D.STRUCTURES[kind], lvl = Math.max(1, D.deckLevel(p.deck.map((id) => p.levels[id] || 1))), m = D.lvlMul(lvl);
    p.stats.crafts++;
    return this.born(this.add({ k: 's', kind, team: p.team, seat, c: kind === 'bridge' ? D.RIVER[0] : c, r, hp: Math.round(S.hp * m * D.wallsMul(p.walls || 1)), atk: Math.round((S.dmg || 0) * m), lvl: Math.round(lvl) }));
  }

  /* ------------------------------------------------- one action for a unit */
  /** What a unit can do right now, after weather, slows, and the allies around it. */
  form(e) {
    const u = D.UNITS[e.unit], fx = D.weatherFx(this.weather, u), aura = this.auras(e);
    return {
      u, rng: Math.max(1, e.rng + (e.rng > 1 ? fx.range : 0)), mul: fx.dmg * aura.dmg * (e.slow ? 0.85 : 1),
      move: Math.max(0, Math.floor(e.mv + aura.move + fx.move - (e.slow ? 1 : 0) + (this.round % 2 && fx.move % 1 ? 0.5 : 0))),
    };
  }
  /** Every free tile within `move` steps, as a map from tile key to the steps that lead there. Allies can be walked past, foes only flown over. */
  walks(e, move) {
    const out = new Map([[key(e.c, e.r), []]]); let edge = [[e.c, e.r]]; const held = [];
    for (let i = 0; i < move; i++) {
      const next = [];
      for (const [c, r] of edge) for (const [dc, dr] of DIRS) {
        const x = c + dc, y = r + dr, k = key(x, y);
        if (!this.passable(e.team, e.fly, x, y) || out.has(k)) continue;
        const o = this.at(x, y); if (o && o.team !== e.team && !e.fly) continue;
        out.set(k, [...out.get(key(c, r)), [x, y]]); next.push([x, y]); if (o && o !== e) held.push(k);
      }
      edge = next;
    }
    for (const k of held) out.delete(k);
    return out;
  }
  baseOf(team) { return this.bases[team] ? { base: true, team, hp: this.bases[team].hp } : null; }
  /** A target by its reference: an entity id, or 'b0' and 'b1' for the bases. */
  find(ref) { if (ref === 'b0' || ref === 'b1') return this.baseOf(Number(ref[1])); const t = this.ents.get(Number(ref)); return t && t.hp > 0 ? t : null; }
  /** Steps a unit needs to strike a target: none when it is in range, one when it is a step away, null when it is out of reach. */
  lunge(e, t) {
    const { rng, move } = this.form(e); if (this.dist(e, t) <= rng) return [];
    let best = null;
    for (const s of this.walks(e, Math.min(1, move)).values()) if (s.length) { const d = this.dist({ c: s[0][0], r: s[0][1] }, t); if (d <= rng && (!best || d < best.d)) best = { d, s }; }
    return best?.s || null;
  }
  /** Everything this unit could attack with its action. */
  targets(e) { return [...this.list((x) => x.team !== e.team && this.canHit(e, x)), this.baseOf(1 - e.team)].filter((t) => t && this.lunge(e, t)); }
  /** Steps to a tile from which a unit can shield an ally or its own base, or null. A unit may also brace itself. */
  cover(e, t) {
    const by = (c, r) => (t.base ? this.baseDist(t.team, c) <= 1 : D.cheb({ c, r }, t) <= 1);
    if (t === e || by(e.c, e.r)) return [];
    let best = null;
    for (const s of this.walks(e, this.form(e).move).values()) { if (!s.length) continue; const [c, r] = s.at(-1); if (by(c, r) && (!best || s.length < best.length || (s.length === best.length && this.baseDist(1 - e.team, c) < this.baseDist(1 - e.team, best.at(-1)[0])))) best = s; }
    return best;
  }
  /** The way forward: steps toward the enemy base, or toward the boss. */
  onward(e) {
    const f = this.form(e), goal = this.baseOf(1 - e.team) || this.boss, F = this.flood(e), g = goal && this.reach(e, goal, F, f.rng);
    return g ? this.stepsTo(e, g.k, F, f.move) : [];
  }
  /** Every legal action of one unit, for the client to highlight and the AI to weigh. */
  options(e) {
    const ref = (t) => (t.base ? 'b' + t.team : t.id), go = this.onward(e);
    return {
      attack: this.targets(e).map(ref), defend: [...this.units(e.team), this.baseOf(e.team)].filter((t) => t && this.cover(e, t)).map(ref),
      advance: [...this.walks(e, this.form(e).move).values()].filter((s) => s.length).map((s) => s.at(-1)), go: go.at(-1) || null,
    };
  }
  /** One unit acts for its seat. Returns an error string and changes nothing, or returns null once it is done. */
  command(seat, { id, kind, targetId, c, r }) {
    const e = this.ents.get(Number(id));
    if (!e || e.k !== 'u' || e.boss || e.hp <= 0 || e.seat !== seat) return 'Pick one of your own units';
    if (!Object.hasOwn(D.UNIT_ACTIONS, String(kind))) return 'Unknown action';
    if (kind === 'advance') return this.advance(e, c, r);
    const t = this.find(targetId);
    return kind === 'attack' ? this.attack(e, t) : this.defend(e, t);
  }
  /** Strike a foe in range, or take one step and strike. An advance last round still carries its momentum into the blow. */
  attack(e, t) {
    if (!t || t.team === e.team) return 'Choose an enemy to attack';
    if (!this.canHit(e, t)) return 'That soldier cannot reach flying enemies';
    const steps = this.lunge(e, t); if (!steps) return 'That target is out of reach';
    const run = e.went >= this.round - 1 ? e.ran || 0 : 0;
    this.walk(e, steps); e.ran = 0;
    const f = this.form(e); this.strike(e, f.u, t, { mul: f.mul * D.blow(t), moved: steps.length + run }); e.slow = 0;
    return null;
  }
  /** Stand beside an ally, or in front of the base, and take every blow aimed at it until this seat's next turn. */
  defend(e, t) {
    if (!t || t.team !== e.team || (!t.base && t.k !== 'u')) return 'Choose an ally or your own base to defend';
    const steps = this.cover(e, t); if (!steps) return 'That ally is too far away to defend';
    this.walk(e, steps); e.slow = 0; e.strat = 'hold'; e.wards = t === e ? null : t.base ? 'b' + t.team : t.id;
    e.sh = Math.max(e.sh || 0, Math.round(e.max * D.GUARD_SHIELD));
    this.ev.push(['df', e.id, e.wards], ['sh', e.id, e.sh]);
    return null;
  }
  /** Move to a tile in reach, or straight toward the enemy when no tile is given. */
  advance(e, c, r) {
    const steps = c == null && r == null ? this.onward(e) : Number.isInteger(c) && Number.isInteger(r) && inside(c, r) ? this.walks(e, this.form(e).move).get(key(c, r)) : null;
    if (!steps?.length) return c == null ? 'The way ahead is blocked' : 'That tile is out of reach';
    this.walk(e, steps); e.ran = steps.length; e.slow = 0;
    return null;
  }
  walk(e, steps) { if (!steps.length) return; [e.c, e.r] = steps.at(-1); e.went = this.round; this.ev.push(['mv', e.id, steps]); }
  /** The unit that has sworn to take the next blow for this soldier or base. */
  blocker(t) { const on = t.base ? 'b' + t.team : t.id; return this.units(t.team).find((g) => g !== t && g.wards === on && (t.base ? this.baseDist(t.team, g.c) <= 1 : D.cheb(g, t) <= 1)) || null; }
  /** Whoever a blow really lands on once defenders have stepped in. */
  block(t) { const g = this.blocker(t); if (!g) return t; this.ev.push(['bk', g.id]); return g; }

  /* --------------------------------------------------------------- turns */
  /** Seats in playing order: sides alternate seat by seat. A boss acts once, after every player. */
  order() {
    const [a, b] = [0, 1].map((t) => this.players.flatMap((p, i) => (p.team === t ? [i] : [])));
    return this.boss ? [...a, BOSS] : Array.from({ length: Math.max(a.length, b.length) }, (_, i) => [a[i], b[i]]).flat().filter((i) => i != null);
  }
  /** Hand the turn on. Returns the seat that acts now, BOSS for the boss, or null when the battle is over. */
  /** Add an alliance helper mid-battle as a real chess seat with their own deck and one-action turn. */
  addHelper(player) {
    Object.assign(player, { helper: true, cp: Math.max(4, D.cpGain(this.round || 1, player.spire || 1)), purse: 0, stats: { deploys: 0, kills: 0, damage: 0, healed: 0, crafts: 0, structures: 0, baseDamage: 0 } });
    const seat = this.players.length;
    this.players.push(player);
    if (!this.over) {
      const pos = Math.min(this.queue.length, 1);
      this.queue.splice(pos, 0, seat);
    }
    return seat;
  }
  nextTurn() {
    if (!this.over && !this.queue.length) { if (this.round) this.endRound(); if (!this.over) { this.startRound(); this.queue = this.order(); } }
    this.turn = this.over ? null : this.queue.shift();
    if (this.turn >= 0 && this.turn !== null) this.beginTurn(this.turn);
    this.sweep(); if (this.over) this.turn = null;
    return this.turn;
  }
  /** A seat's turn begins: Command Points arrive, last turn's guards stand down, and its guns fire once. */
  beginTurn(seat) {
    const p = this.players[seat], first = this.round === 1;
    p.purse = (p.purse || 0) + D.cpGain(this.round, p.spire) * (p.cpMul || 1) + (first ? p.team + D.cpOpening(p.spire) : 0);
    const gain = Math.floor(p.purse + 1e-9); p.purse -= gain; p.cp = Math.min(D.MAX_CP, p.cp + gain); // the side that moves second starts with 1 more
    if (p.drain) { p.cp = Math.max(0, p.cp - p.drain); p.drain = 0; }
    for (const e of this.units(p.team)) if (e.seat === seat) { e.strat = 'advance'; e.wards = null; e.slip = 0; }
    this.landFuses(seat);
    if (!this.over) this.fireGuns(seat);
    if (!this.over) this.watch(seat);
  }
  /** Garrison soldiers are part of the fort: like its guns, they strike whoever is in range without being told. */
  watch(seat) {
    for (const e of this.list((x) => x.guard && x.seat === seat)) {
      if (this.over || e.hp <= 0) continue;
      const f = this.form(e), t = this.units(1 - e.team).filter((x) => this.canHit(e, x) && D.cheb(e, x) <= f.rng).sort((a, b) => D.cheb(e, a) - D.cheb(e, b) || a.hp - b.hp || a.id - b.id)[0];
      if (t) this.strike(e, f.u, t, { mul: f.mul, moved: 0 });
    }
  }
  sweep() { for (const e of [...this.ents.values()]) if (e.hp <= 0) this.ents.delete(e.id); }
  takeEvents() { const ev = this.ev; this.ev = []; return ev; }
  startRound() { this.round++; if (this.round === 1) this.bases.forEach((b, team) => this.garrison(b, team)); }
  /** Everyone has acted: burns, heals, shields, and summons happen once, then the round limit is checked. */
  endRound() { this.upkeep(); this.sweep(); if (!this.over && this.round >= this.maxRounds) this.timeout(); }
  /** High-stage forts keep a garrison: free soldiers that start in the back row and do not count toward the unit limit. */
  garrison(b, team) {
    if (!b) return; const f = b.ruin ? { guards: 0 } : D.fortOf(b), seat = this.players.findIndex((p) => p.team === team), c = team ? COLS - 1 : 0;
    for (let i = 0; i < f.guards; i++) { const r = [0, 4, 1][i]; // the middle lane stays clear, so nobody stands in front of the fort
      if (this.at(c, r)) continue; const e = this.spawn((b.den ? D.DEN_GUARDS : D.GUARDS)[i], team, seat, c, r, f.guardLevel); e.guard = true; e.from = b.den ? 'the den' : 'the garrison'; }
    // Soldiers stationed in the attacked territory stand in the next free places of the two back columns.
    for (const t of b.troops || []) { const s = [[c, 3], [c, 1], [c, 0], [c, 4], [team ? c - 1 : 1, 0], [team ? c - 1 : 1, 4]].find(([x, y]) => !this.at(x, y)); if (!s) break; const e = this.spawn(t.unit, team, seat, ...s, t.lvl); e.guard = true; e.from = b.post; }
  }
  /** Allied reinforcements arrive without costing Command Points. */
  reinforce(team, seat, unit, lvl, from) {
    const s = this.near(team === 0 ? 1 : COLS - 2, 2, team, false);
    if (!s) return null;
    const e = this.spawn(unit, team, seat, s[0], s[1], lvl, 1); e.from = from;
    return this.born(e);
  }

  /** Play one whole round at once, every unit following its standing order. A yardstick for tests; battles go turn by turn. */
  resolve() {
    this.ev = [];
    this.fireGuns();
    if (!this.over) this.landFuses();
    const order = this.units().filter((e) => !e.boss).sort((a, b) => b.mv - a.mv || ((a.id + this.round) % 2) - ((b.id + this.round) % 2) || a.id - b.id);
    for (const e of order) { if (this.over) break; if (e.hp > 0) this.act(e); }
    if (this.boss && !this.over) this.bossTurn();
    if (this.over) this.sweep(); else this.endRound();
    return this.ev;
  }
  timeout() {
    if (this.boss) return this.finish(1, 'time');
    const lost = this.bases.map((x) => (x.start - x.hp) / x.max);
    if (Math.abs(lost[0] - lost[1]) > 0.005) this.finish(lost[0] < lost[1] ? 0 : 1, 'damage');
    else { // equal siege damage: the side that fought harder takes the field
      const dealt = [0, 1].map((t) => this.players.reduce((n, p) => n + (p.team === t ? p.stats.damage : 0), 0)), top = Math.max(...dealt);
      if (top && Math.abs(dealt[0] - dealt[1]) / top > 0.1) this.finish(dealt[0] > dealt[1] ? 0 : 1, 'field'); else this.finish(-1, 'draw');
    }
  }
  finish(winner, reason) { this.over ??= { winner, reason }; }

  /* ------------------------------------------------------------- movement */
  /** Dijkstra over the board from one unit's tile. */
  flood(e) {
    const cost = new Float64Array(COLS * ROWS).fill(Infinity), prev = new Int16Array(COLS * ROWS).fill(-1), done = new Uint8Array(COLS * ROWS), occ = new Map();
    for (const x of this.ents.values()) if (x.hp > 0 && x.kind !== 'bridge') occ.set(key(x.c, x.r), x);
    cost[key(e.c, e.r)] = 0;
    for (;;) {
      let k = -1;
      for (let i = 0; i < cost.length; i++) if (!done[i] && cost[i] < Infinity && (k < 0 || cost[i] < cost[k])) k = i;
      if (k < 0) break;
      done[k] = 1;
      const c = Math.floor(k / ROWS), r = k % ROWS;
      for (const [dc, dr] of DIRS) {
        const nc = c + dc, nr = r + dr;
        if (!this.passable(e.team, e.fly, nc, nr)) continue;
        const o = occ.get(key(nc, nr)), w = cost[k] + (!o || o === e ? 1 : e.fly ? 1.2 : o.team === e.team ? 2.2 : 4) + (dr ? 0.001 : 0);
        if (w < cost[key(nc, nr)]) { cost[key(nc, nr)] = w; prev[key(nc, nr)] = k; }
      }
    }
    return { cost, prev, occ };
  }
  /** Cheapest tile from which `e` can strike `t`. Occupied tiles are allowed but discouraged. */
  reach(e, t, F, rng) {
    let best = null;
    for (let c = 0; c < COLS; c++) for (let r = 0; r < ROWS; r++) {
      const k = key(c, r);
      if (F.cost[k] === Infinity || this.dist({ c, r }, t) > rng) continue;
      const o = F.occ.get(k), w = F.cost[k] + (o && o !== e ? 1.5 : 0);
      if (!best || w < best.w - 1e-9) best = { w, k };
    }
    return best;
  }
  /** The part of a flooded path to tile `k` that fits in one move. It always ends on a free tile. */
  stepsTo(e, k, F, move) {
    const path = []; let last = 0;
    for (; k !== key(e.c, e.r) && k >= 0; k = F.prev[k]) path.unshift(k);
    for (let i = 0; i < Math.min(move, path.length); i++) { const o = F.occ.get(path[i]); if (!o) last = i + 1; else if (o.team !== e.team && !e.fly) break; }
    return path.slice(0, last).map((x) => [Math.floor(x / ROWS), x % ROWS]);
  }
  near(c, r, team, fly) {
    let best = null;
    for (let x = 0; x < COLS; x++) for (let y = 0; y < ROWS; y++) {
      if (!this.passable(team, fly, x, y) || this.at(x, y) || (D.isRiver(x) && !fly)) continue;
      const d = Math.abs(x - c) + Math.abs(y - r) + (D.inZone(team, x) ? 0 : 3);
      if (!best || d < best.d) best = { d, s: [x, y] };
    }
    return best?.s || null;
  }
  auras(e) {
    const o = { dmg: 1, move: 0 };
    for (const a of this.units(e.team)) { const h = D.UNITS[a.unit]?.haste; if (h && a !== e && D.cheb(a, e) <= 2) { o.dmg = Math.max(o.dmg, 1 + h.pct / 2 + perk(a, 'lantern')); o.move = 1; } }
    return o;
  }

  /* -------------------------------------------------------------- one unit */
  act(e) {
    const { u, rng, move, mul } = this.form(e), base = this.baseOf(1 - e.team);
    const foes = this.list((x) => x.team !== e.team && this.canHit(e, x)), units = foes.filter((x) => x.k === 'u'), works = foes.filter((x) => x.k === 's');
    let pool = e.strat === 'siege' || u.targets === 'tower' ? [...works, ...units.filter((x) => x.boss), base].filter(Boolean) : [...units, ...works.filter((x) => x.kind !== 'bridge'), base].filter(Boolean);
    if (e.strat === 'target' && e.tgt) {
      const t = e.tgt.id ? foes.filter((x) => x.id === e.tgt.id) : units.filter((x) => D.UNITS[x.unit]?.role === e.tgt.role);
      if (t.length) pool = t; else if (e.tgt.id) { e.strat = 'advance'; e.tgt = null; this.ev.push(['st', e.id, 'advance']); }
    }
    if (!pool.length) pool = units;
    let goal = null, moved = 0; e.slip = 0;
    if (e.strat !== 'hold' && pool.length) {
      const F = this.flood(e);
      for (const t of pool) { const x = this.reach(e, t, F, rng); if (x && (!goal || x.w < goal.w - 1e-9 || (x.w < goal.w + 1e-9 && better(t, goal.t)))) goal = { ...x, t }; }
      if (goal && move > 0) {
        const steps = this.stepsTo(e, goal.k, F, move);
        this.walk(e, steps); moved = steps.length;
      }
    }
    // Strike the chosen target if it is in reach, otherwise whatever is.
    const inReach = (t) => t && this.dist(e, t) <= rng;
    let t = goal && inReach(goal.t) ? goal.t : null;
    if (!t) {
      const score = (x) => (x.base ? 2 : x.k === 's' ? 3 : 1) * 1000 + this.dist(e, x) * 50 + x.hp / 100;
      t = [...foes.filter((x) => x.kind !== 'bridge' || e.strat === 'siege'), base].filter(inReach).sort((a, b) => score(a) - score(b))[0];
    }
    if (t) this.strike(e, u, t, { mul, moved });
    e.slow = 0;
  }
  strike(e, u, t, { mul, moved }) {
    t = this.block(t);
    const squad = u.count > 1 ? Math.ceil((e.hp / e.max) * u.count) / u.count : 1, troop = !t.base && t.k === 'u', far = this.dist(e, t) >= 2;
    let dmg = e.atk * mul * squad * (1 + e.grow) * D.drums(this.round);
    dmg *= (1 + perk(e, 'wyrmling') * Math.min(5, e.age)) * (1 - (e.weak || 0)); e.weak = 0;
    if (moved >= 3) dmg *= 1 + perk(e, 'kestrel');
    if (!moved) dmg *= 1 + perk(e, 'ballista');
    dmg *= this.fervor(e, t, moved);
    if (e.first) { dmg *= u.firstStrike * (1 + perk(e, 'duskblade')); e.first = false; }
    const charged = u.charge && moved >= 2;
    if (charged) dmg *= u.charge.mult;
    const versus = (x) => (u.targets === 'tower' && x.k === 'u' && !x.boss ? 0.4 : 1)
      * (x.k === 'u' && D.UNITS[x.unit]?.role === 'Tank' ? 1 + perk(e, 'reedbow') : 1)
      * (x.k !== 'u' ? 1 + perk(e, 'logtrundler') : 1) * this.edge(e, x);
    this.ev.push(['at', e.id, t.base ? 'b' + t.team : t.id, u.proj || null]);
    const points = troop && e.rng === 1 && perk(t, 'pikeline');
    if (points) { this.shout(t); this.hurt(e, t.atk * (Math.ceil((t.hp / t.max) * 3) / 3) * points, t); if (e.hp <= 0) return; }
    const wave = perk(e, 'undertow'); if (wave && !t.base) dmg *= 1 + wave * this.list((x) => x.team !== e.team && x !== t && this.canHit(e, x) && x.kind !== 'bridge' && D.cheb(x, t) <= 1).length;
    const hitOn = dmg * versus(t) * (far && troop ? 1 + perk(e, 'harpooner') : 1), sand = perk(e, 'dunecaller');
    if (sand && troop && !t.boss) t.sh = 0;
    let dealt = this.hurt(t, hitOn, e);
    const left = perk(e, 'stormfist'); if (left && (t.base || t.hp > 0) && !this.over) { this.shout(e); dealt += this.hurt(t, hitOn * left, e); }
    const venom = troop && !t.boss && t.hp > 0 && perk(e, 'reedmere'); if (venom) dealt += this.hurt(t, t.hp * venom, e);
    const dig = t.k === 's' && this.bases[t.team] && perk(e, 'candlecap'); if (dig && !this.over) { this.shout(e); this.hurt({ base: true, team: t.team }, dmg * dig, e); }
    const bite = troop && !t.boss && t.hp > 0 && perk(e, 'bogmaw');
    if (bite && t.hp <= t.max * bite) { this.shout(e); t.sh = 0; dealt += this.hurt(t, t.max * 9, e); }
    let kills = troop && t.hp <= 0 ? 1 : 0;
    const fuse = perk(e, 'tollkeeper');
    if (fuse) this.fuses.push({ c: t.c, r: t.r, base: !!t.base, dmg: dmg * fuse, seat: e.seat, team: e.team });
    if (!t.base) {
      if (u.slow && t.hp > 0 && t.k === 'u' && !t.boss) { this.chill(t); }
      if (troop && t.hp > 0) this.afflict(e, t, dealt, far);
      const around = this.list((x) => x.team !== e.team && x !== t && this.canHit(e, x) && x.kind !== 'bridge'), by = (n) => around.filter((x) => D.cheb(x, t) <= n), fork = perk(e, 'galewright'), hex = perk(e, 'hexweaver');
      const extra = u.splash ? by(1) : u.chain ? by(2).sort((p, q) => D.cheb(p, t) - D.cheb(q, t)).slice(0, u.chain + (fork ? 1 : 0)) : [];
      const also = (x, n, how) => { const blow = dmg * n * versus(x); if (sand && x.k === 'u' && !x.boss) x.sh = 0; dealt += this.hurt(x, blow, e, how); if (x.hp <= 0 && x.k === 'u') kills++; };
      for (const x of extra) { also(x, fork || SPLASH, u.splash && 'area'); if (hex && x.k === 'u' && !x.boss) x.weak = hex; }
      const wake = perk(e, 'cinderdrake'), lance = charged && perk(e, 'sunlance');
      if (wake) for (const x of by(2)) if (D.cheb(x, t) === 2) also(x, wake, 'area');
      if (lance) { const way = Math.sign(t.c - e.c) || (e.team ? -1 : 1); for (const x of around) if (x.r === t.r && (x.c - t.c) * way > 0 && (x.c - t.c) * way <= 2) also(x, lance); }
      const skip = perk(e, 'slinger'), quake = perk(e, 'ramhorn'), back = far && perk(e, 'ringblade');
      if (skip) { const x = by(2).filter((y) => y.hp > 0).sort((p, q) => D.cheb(p, t) - D.cheb(q, t) || p.id - q.id)[0]; if (x) also(x, skip); }
      if (quake) for (const x of around) if (x.hp > 0 && D.cheb(x, e) <= 1) also(x, quake, 'area');
      if (back) for (const x of around) if (x.hp > 0 && D.cheb(e, x) + D.cheb(x, t) === D.cheb(e, t)) also(x, back);
      const long = perk(t, 'ironbriar'), thorns = troop && !t.boss && D.UNITS[t.unit]?.thorns;
      if (thorns && (e.rng === 1 || long)) this.hurt(e, dmg * (thorns + long), t);
    }
    if (kills && u.killGrow) e.grow += kills * u.killGrow;
    const host = perk(e, 'unburied'), furnace = (t.base || t.k === 's') && perk(e, 'foundrywalker'); if (furnace && e.hp > 0) this.mend(e, dealt * furnace, e);
    if (host && e.hp > 0) for (let i = 0; i < Math.min(2, kills) && this.units(e.team).length < 16; i++) { const s = this.near(t.c ?? e.c, t.r ?? e.r, e.team, false); if (!s) break; const l = this.spawn('levy', e.team, e.seat, s[0], s[1], e.lvl); l.hp = l.max = Math.round(e.max * host); l.atk = Math.round(e.atk * host); this.shout(e); this.born(l); }
    if (charged && perk(e, 'outrider')) e.slip = perk(e, 'outrider');
    if (u.leech && e.hp > 0) this.mend(e, dealt * u.leech, e);
    if (e.hp <= 0) return;
    if (kills && perk(e, 'duskblade')) { e.first = true; this.shout(e); }
    const ours = (n) => this.units(e.team).filter((x) => !x.boss && D.cheb(x, e) <= n), crown = kills && perk(e, 'crownless'), supper = perk(e, 'harrower');
    if (crown) { this.shout(e); for (const x of ours(2)) { x.sh = Math.max(x.sh || 0, Math.round(e.max * crown)); this.ev.push(['sh', x.id, x.sh]); } }
    if (supper) { const x = ours(3).filter((y) => y !== e && y.hp < y.max).sort((p, q) => p.hp / p.max - q.hp / q.max || p.id - q.id)[0]; if (x) this.mend(x, dealt * supper, e); }
  }
  /** Damage a soldier gains from its own state and from whoever stands around it. `moved` is how far it came this round. */
  fervor(e, t, moved) {
    let m = (1 + perk(e, 'gorehelm') * (1 - e.hp / e.max)) * (1 + perk(e, 'dawnwing') * Math.min(5, e.names || 0));
    e.beat = (e.beat || 0) + 1; if (e.beat % 2 === 0) m *= 1 + perk(e, 'stormroc');
    const aim = perk(e, 'fenwatch'), on = t.base ? 'base' : t.id; if (aim) { e.streak = e.aim === on ? Math.min(3, e.streak + 1) : 0; e.aim = on; m *= 1 + aim * e.streak; }
    const prism = perk(e, 'prismwyrm'); if (prism) { const own = D.UNITS[e.unit].role, roles = new Set(this.units(e.team).map((x) => D.UNITS[x.unit]?.role).filter((r) => r && r !== own && r !== 'Summon')); m *= 1 + prism * roles.size; }
    if (moved >= 2) m *= 1 + Math.max(0, ...this.units(e.team).filter((a) => a !== e && D.cheb(a, e) <= 2).map((a) => perk(a, 'hornmarshal')));
    const lion = Math.max(0, ...this.units(1 - e.team).filter((a) => a !== t && D.cheb(a, e) <= 2).map((a) => perk(a, 'pridewall')));
    return m * (1 - lion);
  }
  /** Damage a soldier gains from what it is hitting. */
  edge(e, x) {
    let m = 1 + perk(e, 'harpstring') * Math.max(0, this.dist(e, x) - 1); if (x.k !== 'u') return m;
    const now = (r) => r != null && r >= this.round - 1;
    if (now(x.went)) m *= 1 + perk(e, 'hedgespear');
    if (now(x.chilled)) m *= 1 + perk(e, 'hoarfrost');
    if (x.hp < x.max / 2) m *= 1 + perk(e, 'wargrider');
    if (x.sh > 0 || x.strat === 'hold') m *= 1 + perk(e, 'dunecaller');
    if (D.cheb(e, x) <= 1) m *= 1 + perk(e, 'kegbelly');
    const gang = perk(e, 'ditchgoblin'); if (gang) m *= 1 + gang * Math.min(3, this.units(e.team).filter((a) => a !== e && D.cheb(a, x) <= 1).length);
    return m;
  }
  /** Slow a soldier, and remember when. */
  chill(t) { t.slow = 2; t.chilled = this.round; this.ev.push(['sl', t.id]); }
  /** Perks that leave something behind on a soldier that survived the hit. */
  afflict(e, t, dealt, far) {
    const coals = perk(e, 'emberacolyte'), frost = perk(e, 'rimewing'), hex = perk(e, 'hexweaver');
    if (coals) t.burn = { dmg: Math.max(t.burn?.dmg || 0, dealt * coals), seat: e.seat, team: e.team };
    if (frost) { t.brittle = Math.max(t.brittle || 0, frost); t.brittleFor = 2; }
    const pox = perk(e, 'almoner'); if (pox) t.venom = { dmg: Math.max(t.venom?.dmg || 0, dealt * pox), left: 3, seat: e.seat, team: e.team };
    if (t.boss) return;
    if (hex) t.weak = hex;
    if (!far && perk(e, 'kegbelly')) {
      const dc = Math.sign(t.c - e.c), dr = Math.sign(t.r - e.r), to = [[dc, dr], [dc, 0], [0, dr]].map(([x, y]) => ({ c: t.c + x, r: t.r + y })).find((x) => D.cheb(x, e) > 1 && this.passable(t.team, t.fly, x.c, x.r) && !this.at(x.c, x.r));
      if (to) { this.shout(e); [t.c, t.r] = [to.c, to.r]; this.ev.push(['mv', t.id, [[t.c, t.r]]]); }
    }
    if (far && perk(e, 'harpooner')) {
      const dc = Math.sign(e.c - t.c), dr = Math.sign(e.r - t.r), to = [[dc, dr], [dc, 0], [0, dr]].map(([x, y]) => ({ c: t.c + x, r: t.r + y })).find((x) => D.cheb(x, e) < D.cheb(t, e) && this.passable(t.team, t.fly, x.c, x.r) && !this.at(x.c, x.r));
      if (to) { this.shout(e); [t.c, t.r] = [to.c, to.r]; this.ev.push(['mv', t.id, [[t.c, t.r]]]); }
    }
  }
  /** Tell the client that a perk just fired. */
  shout(e) { this.ev.push(['pk', e.id]); }
  /** A soldier that was just cut down gets back up. */
  rise(t, part) { t.hp = Math.max(1, Math.round(t.max * part)); t.burn = null; t.venom = null; this.ev.push(['hp', t.id, t.hp, t.hp, Math.round(t.sh || 0)]); }
  /** Called when a soldier hits 0 health. Returns true if a perk keeps it in the fight. */
  saved(t) {
    const oath = !t.sworn && perk(t, 'vowblade');
    if (oath) { t.sworn = true; this.shout(t); this.rise(t, oath); return true; }
    const ash = !t.reborn && perk(t, 'everember');
    if (ash) { t.reborn = true; this.shout(t); this.rise(t, ash); this.ev.push(['bo', t.c, t.r, 1, 'fire']); for (const x of this.list((y) => y.team !== t.team && y.kind !== 'bridge' && D.cheb(y, t) <= 1)) this.hurt(x, t.atk * D.drums(this.round), t, 'area'); return true; }
    if (t.boss || D.UNITS[t.unit]?.token) return false;
    const bell = this.units(t.team).find((x) => x !== t && !x.rung && perk(x, 'seraphine') && D.cheb(x, t) <= 3);
    if (!bell) return false;
    bell.rung = true; this.shout(bell); this.rise(t, perk(bell, 'seraphine')); return true;
  }
  /** Damage multiplier from the perks around a soldier. Piercing arrows ignore the armor part. */
  guard(t, pierce, how, by) {
    let m = (1 + (t.brittle || 0)) * (how === 'area' ? 1 - perk(t, 'thistle') : 1);
    if (pierce) return m;
    m *= (1 - perk(t, 'gatewarden')) * (1 - (t.slip || 0)) * (1 - perk(t, 'coralregent') * Math.min(4, t.age || 0));
    if (by && (by.gun || by.k === 's' || (by.k === 'u' && by.rng > 1))) m *= 1 - perk(t, 'veilstalker');
    if (by?.k === 'u' && !by.fly) m *= 1 - perk(t, 'gryphoneer');
    if (t.strat === 'hold') m *= 1 - Math.max(0, ...this.units(t.team).filter((a) => a !== t && D.cheb(a, t) <= 2).map((a) => perk(a, 'drummer')));
    let shade = 0; for (const a of this.units(t.team)) if (a !== t && D.cheb(a, t) <= 1) shade = Math.max(shade, perk(a, 'worldroot'));
    return m * (1 - shade);
  }
  /** The Tollkeeper's second charge: one seat's, or everyone's. */
  landFuses(seat = null) {
    const due = (k) => seat === null || k.seat === seat, f = this.fuses.filter(due); this.fuses = this.fuses.filter((k) => !due(k));
    for (const k of f) {
      if (this.over) return;
      if (k.base) { this.hurt({ base: true, team: 1 - k.team }, k.dmg, k); continue; }
      this.ev.push(['bo', k.c, k.r, 1, 'fire']);
      for (const x of this.list((y) => y.team !== k.team && !y.fly && y.kind !== 'bridge' && D.cheb(y, k) <= 1)) this.hurt(x, k.dmg, k, 'area');
    }
  }
  /** Apply damage to a unit, structure, or base. Returns the amount that landed. `how` is 'area' for blasts and splash. */
  hurt(t, n, by, how) {
    if (by && by === this.boss) n *= D.drums(this.round);
    const src = by ? this.players[by.seat]?.stats : null;
    if (t.base) {
      const b = this.bases[t.team], d = Math.min(b.hp, Math.max(1, Math.round(n / (this.weather?.baseDef || 1))));
      b.hp -= d; const part = this.breach(b, d); this.ev.push(['hb', t.team, d, b.hp, part, this.scars(b)]);
      if (src) { src.damage += d; src.baseDamage += d; }
      if (b.hp <= 0) this.finish(1 - t.team, 'base');
      return d;
    }
    if (t.hp <= 0) return 0;
    const pierce = perk(by, 'reedbow') > 0;
    if (t.k === 'u' && by && how !== 'shared') { // a Brasshold Defender steps in front of the soldier beside it
      const post = this.units(t.team).filter((a) => a !== t && perk(a, 'brasshold') && !perk(t, 'brasshold') && D.cheb(a, t) <= 1).sort((a, b) => b.hp - a.hp || a.id - b.id)[0];
      if (post) { const part = n * perk(post, 'brasshold'); n -= part; this.hurt(post, part, by, 'shared'); if (this.over || t.hp <= 0) return 0; }
    }
    let d = n / (t.k === 'u' && t.strat === 'hold' && !pierce ? 1.25 : 1);
    if (t.k === 'u') d *= this.guard(t, pierce, how, by);
    if (t.sh > 0 && !pierce) { const s = Math.min(t.sh, d); t.sh -= s; d -= s; }
    d = Math.min(t.hp, Math.round(d)); t.hp -= d;
    this.ev.push(['hp', t.id, -d, t.hp, Math.round(t.sh || 0)]);
    if (src && by.team !== t.team) src.damage += d;
    if (t.hp <= 0 && t.k === 'u' && this.saved(t)) return d;
    if (t.hp <= 0) {
      if (src && by.team !== t.team) t.k === 'u' ? src.kills++ : src.structures++;
      this.fell(t);
    } else if (t.boss) this.checkPhase(); else if (t.k === 'u') this.wounded(t, d);
    return d;
  }
  /** Decide which section of a fort a blow lands on, and keep count. Outer works take the damage first, but the blow still shows somewhere. */
  breach(b, d) {
    const soak = Math.min(b.shell, d), roll = () => this.random('masonry'); b.shell -= soak;
    if (d === soak) { const up = D.standing(b, b.own); return up[Math.floor(roll() * up.length)] || D.PART_KEYS[0]; }
    const s = D.strikeBase(b, d - soak, b.own, roll); b.dmg = s.dmg; for (const [k, n] of Object.entries(s.hit)) b.struck[k] = (b.struck[k] || 0) + n;
    return s.part || D.PART_KEYS[0];
  }
  scars(b) { return b.hp <= 0 ? D.PART_KEYS.map(() => 1) : D.scars(b, b.own) || D.PART_KEYS.map(() => 0); }
  /** Perks that answer a wound. */
  wounded(t, d) {
    if (perk(t, 'bellward')) t.toll = (t.toll || 0) + d;
    if (t.hp >= t.max / 2) return;
    const noon = !t.relit && perk(t, 'sunforged'); if (noon) { t.relit = true; this.shout(t); this.mend(t, t.max * noon, t); }
    const dawn = !t.mercy && this.units(t.team).filter((a) => a !== t && perk(a, 'firstdawn') && D.cheb(a, t) <= 3).sort((a, b) => b.pk - a.pk)[0];
    if (dawn) { t.mercy = true; this.shout(dawn); t.sh = Math.max(t.sh || 0, Math.round(t.max * perk(dawn, 'firstdawn'))); this.ev.push(['sh', t.id, t.sh]); }
  }
  fell(t) {
    this.ev.push(['die', t.id]);
    if (t.boss) return this.finish(0, 'boss');
    if (t.kind === 'bridge') { // anyone standing on it scrambles back to the bank
      for (const e of this.units(t.team)) if (!e.fly && e.r === t.r && D.isRiver(e.c)) { const s = this.near(e.c, e.r, e.team, false); if (s) { [e.c, e.r] = s; this.ev.push(['mv', e.id, [s]]); } }
      return;
    }
    if (t.k === 'u') {
      if (t.venom) for (const x of this.units(t.team)) if (!x.boss && D.cheb(x, t) <= 1 && !(x.venom?.dmg >= t.venom.dmg)) x.venom = { ...t.venom, left: 3 };
      if (!D.UNITS[t.unit]?.token) for (const x of this.units()) { if (perk(x, 'chainedbarrow')) this.mend(x, x.max * perk(x, 'chainedbarrow'), x); if (x.team === t.team && perk(x, 'dawnwing') && D.cheb(x, t) <= 3) x.names = (x.names || 0) + 1; }
    }
    const b = t.k === 'u' && D.UNITS[t.unit]?.deathBlast;
    if (b) { const full = perk(t, 'slagforge'), R = full ? 2 : 1; this.ev.push(['bo', t.c, t.r, R, 'fire']); for (const x of this.list((y) => y.team !== t.team && !y.fly && D.cheb(y, t) <= R)) this.hurt(x, b.dmg * D.lvlMul(t.lvl) * (1 + full), t, 'area'); }
  }
  mend(t, n, by) {
    const h = Math.min(t.max - t.hp, Math.round(n * (this.weather?.heal || 1)));
    if (h <= 0) return;
    t.hp += h; this.ev.push(['hp', t.id, h, t.hp, Math.round(t.sh || 0)]);
    const s = this.players[by.seat]?.stats; if (s) s.healed += h;
  }

  /* ------------------------------------------------------ guns and upkeep */
  /** Radar spots for every gun on its side, and a Boilerwright keeps them hot. */
  spotting(team) { return 1 + Math.max(0, ...this.structs(team).map((s) => D.STRUCTURES[s.kind].boost || 0)) + Math.max(0, ...this.units(team).map((e) => perk(e, 'boilerwright'))); }
  /** Crafted guns fire for the seat that built them, fort guns for the first seat of their side. Without a seat, everything fires. */
  fireGuns(seat = null) {
    for (const s of this.structs()) {
      if (seat !== null && s.seat !== seat) continue;
      const S = D.STRUCTURES[s.kind];
      if (!S.dmg || s.hp <= 0 || this.over) continue;
      this.shoot(s, S, s.atk * this.spotting(s.team), s.id);
    }
    this.bases.forEach((b, team) => {
      const gunner = this.players.findIndex((p) => p.team === team); if (!b?.def.length || b.ruin || (seat !== null && seat !== gunner)) return;
      const fired = new Map();
      b.def.forEach((g, i) => {
        if (this.over) return;
        const from = { c: team === 0 ? -1 : COLS, r: [2, 0, 4, 1, 3][i % ROWS], team, gun: true, seat: gunner };
        this.shoot(from, g, g.dmg * this.spotting(team), 'g' + team + i, fired);
      });
    });
  }
  shoot(from, S, dmg, ref, fired) {
    const foes = this.units(1 - from.team).filter((x) => (!x.fly || S.air) && D.cheb(from, x) <= S.range).sort((a, b) => ((fired?.get(a.id) || 0) - (fired?.get(b.id) || 0)) || D.cheb(from, a) - D.cheb(from, b) || a.hp - b.hp);
    if (!foes[0]) return; const t = this.block(foes[0]);
    fired?.set(t.id, (fired.get(t.id) || 0) + 1);
    this.ev.push(['at', ref, t.id, S.proj || (S.splash ? 'ball' : 'arrow')]);
    this.hurt(t, dmg, from);
    if (S.splash) { this.ev.push(['bo', t.c, t.r, 1, 'fire']); for (const x of this.list((y) => y.team !== from.team && y !== t && !y.fly && y.k === 'u' && D.cheb(y, t) <= 1)) this.hurt(x, dmg * SPLASH, from, 'area'); }
  }
  upkeep() {
    for (const e of this.units()) if (perk(e, 'lantern')) for (const a of this.units(e.team)) if (D.cheb(a, e) <= 2) { a.slow = 0; a.weak = 0; a.brittle = 0; a.burn = null; a.venom = null; a.chilled = null; }
    for (const e of this.units()) {
      const b = e.burn; e.burn = null; e.age++;
      if (b && e.hp > 0 && !this.over) { this.hurt(e, b.dmg, b); }
      if (e.brittle && --e.brittleFor <= 0) e.brittle = 0;
      const v = e.venom; if (v && e.hp > 0 && !this.over) { if (--v.left <= 0) e.venom = null; this.hurt(e, v.dmg, v); }
    }
    for (const e of this.units()) { if (this.over) return; if (e.hp > 0 && !e.boss) this.roundEnd(e); }
    if (this.over) return;
    for (const e of this.units()) {
      if (e.hp <= 0 || e.boss) continue;
      const u = D.UNITS[e.unit];
      if (u.heal) {
        const moss = perk(e, 'mossmender'), cup = perk(e, 'moonwell');
        const hurtAllies = this.units(e.team).filter((a) => !a.boss && a.hp < a.max && D.cheb(a, e) <= (moss ? 3 : 2));
        if (hurtAllies.length) { this.ev.push(['he', e.id]); for (const a of hurtAllies) { this.mend(a, e.heal * (1 + moss), e); if (cup) { a.sh = Math.max(a.sh || 0, Math.round(e.heal * cup)); this.ev.push(['sh', a.id, a.sh]); } } }
      }
      if (u.regen) this.mend(e, u.regen * 3 * D.lvlMul(e.lvl), e);
      const verse = perk(e, 'dawnchanter');
      if (u.ward && this.round % (verse ? 2 : 3) === 0) { const w = Math.round(u.ward.amt * 1.5 * D.lvlMul(e.lvl) * (1 + verse)); for (const a of this.units(e.team)) if (D.cheb(a, e) <= 2) { a.sh = Math.max(a.sh || 0, w); this.ev.push(['sh', a.id, a.sh]); } }
      const song = perk(e, 'chorister');
      if (u.summon && (this.round % 2 === 0 || (song && e.age === 1)) && this.units(e.team).length < 16) { const s = this.near(e.c, e.r, e.team, D.UNITS[u.summon.unit].fly); if (s) this.born(hearten(this.spawn(u.summon.unit, e.team, e.seat, s[0], s[1], e.lvl), song)); }
    }
    for (const s of this.structs()) { const w = Math.round((D.STRUCTURES[s.kind].ward || 0) * D.lvlMul(s.lvl)); if (w) for (const a of this.units(s.team)) if (!a.boss && a.hp > 0 && D.cheb(a, s) <= 2) { a.sh = Math.max(a.sh || 0, w); this.ev.push(['sh', a.id, a.sh]); } }
    for (const e of this.units()) if (e.slow) e.slow--; // applied this round, felt until the end of the next one
  }
  /** Perks that act once the clash is over. */
  roundEnd(e) {
    const p = (id) => perk(e, id), near = (n) => this.units(1 - e.team).filter((x) => x.hp > 0 && D.cheb(x, e) <= n), blow = (part) => e.atk * part * D.drums(this.round), worst = (a, b) => a.hp / a.max - b.hp / b.max || a.id - b.id;
    const broth = p('hedgewitch'), stones = p('rubblecart'), hawk = p('falconer'), winter = p('frostjarl'), roots = p('bramblehold'), spring = p('bloomqueen'), dark = p('eclipse'), toll = p('bellward');
    if (broth) { const x = this.units(e.team).filter((a) => a.hp < a.max && D.cheb(a, e) <= 2).sort(worst)[0]; if (x) { this.ev.push(['he', e.id]); this.mend(x, x.max * broth, e); } }
    if (stones) for (const x of this.structs(e.team)) if (this.dist(e, x) <= 2) this.mend(x, x.max * stones, e);
    if (roots && e.strat === 'hold') this.mend(e, e.max * roots, e);
    if (spring) for (const a of this.units(e.team)) this.mend(a, a.max * spring, e);
    if (hawk) { const x = this.units(1 - e.team).sort((a, b) => a.hp - b.hp || a.id - b.id)[0]; if (x) { this.ev.push(['at', e.id, x.id, 'arrow']); this.hurt(x, blow(hawk), e); } }
    if (winter) for (const x of near(1)) { this.hurt(x, blow(winter), e, 'area'); if (x.hp > 0 && !x.boss) this.chill(x); }
    if (toll && e.toll) { const n = e.toll * toll, hit = near(1); e.toll = 0; if (hit.length) { this.shout(e); this.ev.push(['bo', e.c, e.r, 1, 'quake']); for (const x of hit) this.hurt(x, n, e, 'area'); } }
    if (dark && e.age % 3 === 0) { this.shout(e); for (const x of this.units(1 - e.team)) this.hurt(x, blow(dark), e, 'area'); }
  }
  born(e) { this.ev.push(['sp', pack(e)]); return e; }

  /* ----------------------------------------------------------------- boss */
  checkPhase() {
    const b = this.boss, f = b.hp / b.max;
    while (this.phase < 3 && f <= this.bossDef.phases[this.phase].at) {
      const ph = this.bossDef.phases[this.phase++];
      if (ph.dmgMul) b.atk = Math.round(b.atk * ph.dmgMul);
      if (ph.march) b.mv = 1;
      this.ev.push(['ph', this.phase, ph.name]);
    }
  }
  /** Blows the boss announced last turn come down. */
  landMarks() {
    const m = this.marks; this.marks = [];
    for (const k of m) {
      if (this.over) return;
      this.ev.push(['bo', k.c, k.r, k.lane ? 0 : 1, k.art]);
      for (const x of this.list((y) => y.team === 0 && y.kind !== 'bridge' && (k.lane ? y.r === k.r && y.c === k.c : D.cheb(y, k) <= 1))) this.hurt(x, k.dmg, this.boss, 'area');
    }
  }
  /** The boss's one action: a special that is ready, or else a blow, a minion's move, or a step forward, in rotation. */
  bossTurn() {
    this.landMarks(); if (this.over) return;
    const b = this.boss, specials = [];
    for (let i = 0; i < this.phase; i++) for (const a of this.bossDef.phases[i].abilities) { const id = i + a.k + a.name, left = (this.timers.get(id) ?? (i ? 1 : 2)) - 1; this.timers.set(id, left); if (this.useful(a)) specials.push({ a, id, left }); }
    specials.sort((x, y) => x.left - y.left); // the sort is stable, so ties keep the phase order
    const special = (s) => { this.timers.set(s.id, D.abilityRounds(s.a.every)); this.cast = true; this.ability(s.a, b); };
    if (specials[0]?.left <= 0 && !this.cast) return special(specials[0]);
    this.cast = false;
    const basics = [() => this.bossBlow(), () => this.minionTurn(), () => this.bossMarch()];
    for (let i = 0; i < 3; i++) if (basics[(this.beat + i) % 3]()) { this.beat = (this.beat + i + 1) % 3; return; }
    if (specials[0]) special(specials[0]);
  }
  /** Hit the nearest soldier, structure, or the base. Returns false when nothing is in range. */
  bossBlow() {
    const b = this.boss, near = [...this.list((x) => x.team === 0 && x.kind !== 'bridge'), this.baseOf(0)].filter((x) => this.dist(b, x) <= b.rng).sort((x, y) => this.dist(b, x) - this.dist(b, y))[0];
    if (!near) return false;
    const t = this.block(near);
    this.ev.push(['at', b.id, t.base ? 'b0' : t.id, this.bossDef.proj]); this.hurt(t, b.atk, b);
    if (!t.base) for (const x of this.list((y) => y.team === 0 && y !== t && y.k === 'u' && D.cheb(y, t) <= 1)) this.hurt(x, b.atk * SPLASH, b, 'area');
    return true;
  }
  /** Once enraged the boss walks on the base, and tramples whoever stands in the way. */
  bossMarch() {
    const b = this.boss; if (!b.mv) return false;
    const F = this.flood(b), g = this.reach(b, this.baseOf(0), F, 1), path = [];
    if (g) for (let k = g.k; k !== key(b.c, b.r) && k >= 0; k = F.prev[k]) path.unshift(k);
    if (!path.length) return false;
    const c = Math.floor(path[0] / ROWS), r = path[0] % ROWS, o = this.at(c, r);
    if (!o) { this.walk(b, [[c, r]]); return true; }
    if (o.team !== 0) return false;
    this.ev.push(['at', b.id, o.id, null]); this.hurt(o, b.atk * 1.5, b); return true;
  }
  /** One of the boss's minions acts by the same rules as any soldier: strike the weakest foe in reach, or else move up. */
  minionTurn() {
    const pack = this.units(1).filter((e) => !e.boss).sort((a, b) => a.c - b.c || a.id - b.id);
    for (const e of pack) { const t = this.targets(e).filter((x) => x.kind !== 'bridge').sort((x, y) => x.hp - y.hp)[0]; if (t) return !this.attack(e, t); }
    return pack.some((e) => !this.advance(e));
  }
  /** Whether a special would do anything right now. */
  useful(a) {
    const b = this.boss, foes = this.units(0);
    switch (a.k) {
      case 'minions': return this.units(1).length <= 6;
      case 'strike': case 'lane': case 'slow': return foes.length > 0;
      case 'slam': return foes.some((x) => D.cheb(x, b) <= 2) || this.baseDist(0, b.c) <= 2;
      case 'heal': return b.hp < b.max;
      default: return true;
    }
  }
  ability(a, b) {
    this.ev.push(['ab', a.name, a.k]);
    const foes = this.units(0), pick = (n) => [...foes].sort((x, y) => y.hp - x.hp || x.id - y.id).slice(0, n);
    switch (a.k) {
      case 'minions': for (let i = 0; i < Math.min(3, Math.ceil(a.n * 0.6)); i++) { if (this.units(1).length > 8) break; const s = this.near(COLS - 3, [1, 3, 2][i], 1, D.UNITS[a.unit].fly); if (s) this.born(this.spawn(a.unit, 1, -1, s[0], s[1], this.bossDef.lvl)); } break;
      case 'strike': for (const x of pick(Math.min(2, a.n))) this.marks.push({ c: x.c, r: x.r, dmg: a.dmg, art: a.art }); break;
      case 'lane': { const n = Array.from({ length: ROWS }, (_, r) => foes.filter((x) => x.r === r).length), r = n.indexOf(Math.max(...n)); for (let c = 0; c < COLS; c++) this.marks.push({ c, r, lane: true, dmg: a.dmg, art: a.art }); break; }
      case 'slow': for (const x of foes) { x.slow = 2; this.ev.push(['sl', x.id]); } break;
      case 'slam': this.ev.push(['bo', b.c, b.r, 2, 'quake']); for (const x of this.list((y) => y.team === 0 && y.kind !== 'bridge' && D.cheb(y, b) <= 2)) this.hurt(x, a.dmg, b, 'area'); if (this.baseDist(0, b.c) <= 2) this.hurt({ base: true, team: 0 }, a.dmg, b); break;
      case 'barrier': b.sh = Math.max(b.sh, a.amt); this.ev.push(['sh', b.id, b.sh]); break;
      case 'siege': { const t = this.block(this.baseOf(0)); this.ev.push(['at', b.id, t.base ? 'b0' : t.id, 'ball']); this.hurt(t, a.dmg * 0.6, b); break; }
      case 'heal': this.mend(b, b.max * a.pct, b); break;
      case 'drainEnergy': for (const p of this.players) if (p.team === 0) p.drain = a.amt; this.ev.push(['dr', a.amt]); break;
    }
    if (this.marks.length) this.ev.push(['mk', this.marks.map((m) => [m.c, m.r, m.lane ? 1 : 0])]);
  }

  /* ------------------------------------------------------------- snapshot */
  state() {
    return {
      round: this.round, max: this.maxRounds, turn: this.turn, ents: [...this.ents.values()].filter((e) => e.hp > 0).map(pack), marks: this.marks.map((m) => [m.c, m.r, m.lane ? 1 : 0]),
      bases: this.bases.map((b) => b && { hp: b.hp, max: b.max, tier: b.tier, ruin: !!b.ruin, scars: this.scars(b) }), phase: this.phase || 0,
    };
  }
  /** What only this seat may see. On its own turn that includes every legal action of its units. */
  you(seat) { const p = this.players[seat]; return { acts: this.turn === seat ? Object.fromEntries(this.units(p.team).filter((e) => e.seat === seat).map((e) => [e.id, this.options(e)])) : null, cp: p.cp, left: p.stock ? Object.fromEntries(p.deck.map((id) => [id, Math.max(0, (p.stock[id] || 0) - this.fielded(seat, id))])) : null, slots: p.slots, slotsUsed: this.slotsUsed(seat) }; }
}
/** Make a follower tougher and stronger by a fraction. */
const hearten = (e, n) => { if (n) { e.hp = e.max = Math.round(e.max * (1 + n)); e.atk = Math.round(e.atk * (1 + n)); } return e; };
const better = (a, b) => (a.k === 'u' && b.k !== 'u') || (a.hp < b.hp && a.k === b.k && !a.base);
export const pack = (e) => ({ id: e.id, k: e.k, u: e.unit || e.kind, t: e.team, s: e.seat, c: e.c, r: e.r, hp: e.hp, max: e.max, atk: e.atk, mv: e.mv, rng: e.rng, st: e.strat, tg: e.tgt || undefined, sh: Math.round(e.sh || 0) || undefined, sl: e.slow ? 1 : undefined, sk: e.skin, pk: e.pk >= 0 ? e.pk : undefined, lvl: e.lvl, boss: e.boss ? 1 : undefined, gd: e.wards ?? undefined, from: e.from });
