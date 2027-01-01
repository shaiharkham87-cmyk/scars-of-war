// Game data and formulas shared by the server (authoritative) and the browser (display).
// Everything here is original to Oathmarch.

export const TITLE = 'Scars Of War';
export const SUBTITLE = 'Conquest & Legions';
export const DECK_SIZE = 6;
// Battle deck slots: the base deck, one more for every Flag Level gained, and extra ones bought with gems.
export const MAX_BOUGHT_SLOTS = 10;
export const slotPrice = (bought) => 100 + 75 * bought;
/** Slots from a Flag Level and a number of bought slots. There is never a slot for a soldier that does not exist. */
export const deckSlots = (flagLevel, bought = 0) => Math.min(ROSTER.length, DECK_SIZE + Math.max(0, flagLevel - 1) + bought);
/** How strong a deck is: its best six soldiers, so filling extra slots with recruits never makes it look weaker. */
export const deckLevel = (levels) => { const top = [...levels].sort((a, b) => b - a).slice(0, DECK_SIZE); return top.reduce((a, b) => a + b, 0) / Math.max(1, top.length); };
export const MAX_UNIT_LEVEL = 15;
export const MAX_FACILITY_LEVEL = 20; // how far a given fort lets them go is facilityCap()
export const MATCH_WAIT_MS = 25000;

/* ------------------------------------------------------------ battlefield */
// Team 0 holds the left edge, team 1 the right. Two river columns split the board; two stone causeways
// are open to everyone, and the other lanes need a Team Bridge.
export const COLS = 10, ROWS = 5, RIVER = [4, 5], CAUSEWAYS = [1, 3], ZONE = 4;
export const TURN_SECONDS = 35, MAX_ROUNDS = 30, BOSS_ROUNDS = 36, DRUMS_FROM = 10, MAX_CP = 12, UNIT_CAP = 9;
export const isRiver = (c) => c === RIVER[0] || c === RIVER[1];
export const inZone = (team, c) => (team === 0 ? c < ZONE : c >= COLS - ZONE);
export const cheb = (a, b) => Math.max(Math.abs(a.c - b.c), Math.abs(a.r - b.r));
/** War drums: from round 10 every blow lands harder, so sieges always break. */
export const drums = (round) => 1 + 0.15 * Math.max(0, round - DRUMS_FROM + 1);
/** Command Points a player receives at the start of each of their turns. Fractions carry over to the next turn. */
export const cpGain = (round, spire = 1) => (round === 1 ? 7 : 1.5) + 0.1 * (spire - 1);
/** Extra Command Points a better spire brings to the first turn. */
export const cpOpening = (spire = 1) => Math.floor((spire - 1) / 2);

/** What one unit can do with a turn. A turn is one of these, one deployment, one structure, or a pass. */
export const UNIT_ACTIONS = {
  attack:  { name: 'Attack', icon: 'battle', desc: 'Strike a foe in range, or one step away.' },
  defend:  { name: 'Defend', icon: 'armory', desc: 'Guard an ally or your base: take every blow aimed at it until your next turn, with a shield and 25% stronger defence. Tap the unit itself to brace.' },
  advance: { name: 'Advance', icon: 'boot', desc: 'Move to a lit tile. Press again to march straight ahead.' },
};
// Only one soldier strikes each turn, so an ordered blow lands harder than the soldier's plain damage, above all on a base or a boss.
export const BLOW = 1.25, SIEGE_BLOW = 4.5;
export const blow = (t) => (t.base || t.boss ? SIEGE_BLOW : BLOW);
export const GUARD_SHIELD = 0.15; // a defender raises a shield worth this much of its health

/** Standing orders for Tactics.resolve(), which plays a whole round at once in tests. */
export const STRATEGIES = {
  advance: { name: 'Advance', icon: 'battle', desc: 'March forward and attack the nearest foe or base.' },
  hold:    { name: 'Hold', icon: 'armory', desc: 'Stay put, guard the lane, and take 25% stronger defence.' },
  target:  { name: 'Target', icon: 'range', desc: 'Hunt one enemy you pick, or a whole role.' },
  siege:   { name: 'Siege', icon: 'hammer', desc: 'Go for bridges, cannons, walls, and the enemy base first.' },
};
export const STRUCTURES = {
  bridge: { name: 'Team Bridge', cost: { wood: 30, stone: 20 }, hp: 900, desc: 'Spans the river. Only your team can cross it.' },
  cannon: { name: 'Field Cannon', cost: { iron: 30, wood: 20 }, hp: 650, dmg: 190, range: 6, splash: true, desc: 'Fires a heavy blast at ground troops when your turn begins.' },
  wall:   { name: 'Stone Wall', block: true, cost: { stone: 25 }, hp: 1200, desc: 'Blocks the lane and soaks up hits.' },
  tower:  { name: 'Arrow Watchtower', cost: { wood: 30, iron: 15 }, hp: 650, dmg: 130, range: 4, air: true, desc: 'Shoots ground and flying enemies when your turn begins.' },
  // Unlocked by raising the fort. `fort` is the Fort Level that opens the plans.
  bulwark:  { name: 'Iron Bulwark', fort: 21, block: true, cost: { stone: 45, iron: 40 }, hp: 2800, desc: 'A riveted wall that holds more than twice as long as stone.' },
  steamgun: { name: 'Steam Cannon', short: 'Steam Gun', fort: 26, cost: { iron: 70, wood: 30 }, hp: 950, dmg: 280, range: 6, splash: true, desc: 'A boiler-fed gun. Heavy blasts at ground troops when your turn begins.' },
  turret:   { name: 'Steel Turret', fort: 36, cost: { iron: 110, stone: 35 }, hp: 1400, dmg: 330, range: 6, air: true, proj: 'bolt', desc: 'Armored and accurate. Shoots ground and flying enemies when your turn begins.' },
  radar:    { name: 'Radar Array', short: 'Radar', fort: 41, cost: { iron: 90, food: 45 }, hp: 800, boost: 0.25, desc: 'Spots for your gunners: fort guns and crafted guns hit 25% harder while it stands.' },
  aegis:    { name: 'Aegis Spire', short: 'Aegis', fort: 46, cost: { iron: 120, stone: 80, food: 60 }, hp: 1100, ward: 170, desc: 'Shields every ally within 2 tiles each round.' },
};
/** The plans a fort of this level can build in battle. */
export const structuresAt = (fort = 1) => Object.keys(STRUCTURES).filter((k) => (STRUCTURES[k].fort || 1) <= fort);
/** Where a structure may be built. Returns an error string, or '' when the tile is valid (occupancy is checked separately). */
export function craftSpot(team, kind, c, r) {
  if (!(Number.isInteger(c) && Number.isInteger(r) && c >= 0 && c < COLS && r >= 0 && r < ROWS)) return 'That is off the battlefield';
  if (kind === 'bridge') return isRiver(c) && !CAUSEWAYS.includes(r) ? '' : 'Bridges go on an open river lane';
  if (STRUCTURES[kind]?.block && CAUSEWAYS.includes(r) && c === (team === 0 ? RIVER[0] : RIVER[1])) return '';
  return inZone(team, c) ? '' : 'Build on your own side of the river';
}

/* --------------------------------------------------------------- rarities */
export const RARITIES = {
  common:    { name: 'Common',    color: '#9fb0c3', order: 0, power: 10, dupShards: 6,   dupGold: 50,  costMul: 1 },
  rare:      { name: 'Rare',      color: '#4f9bff', order: 1, power: 16, dupShards: 15,  dupGold: 120, costMul: 1.4 },
  epic:      { name: 'Epic',      color: '#b06bff', order: 2, power: 26, dupShards: 40,  dupGold: 300, costMul: 2 },
  legendary: { name: 'Legendary', color: '#ffb02e', order: 3, power: 42, dupShards: 110, dupGold: 800, costMul: 3 },
  mythic:    { name: 'Mythic',    color: '#ff4d6d', order: 4, power: 70, dupShards: 260, dupGold: 2000, costMul: 4.2 },
};
export const RARITY_KEYS = Object.keys(RARITIES);

/* ------------------------------------------------------------------ units */
// targets: 'all' (ground+air), 'ground', 'tower'.  proj: projectile art; none = melee.
const unit = (id, name, role, rarity, cost, src, blurb, s) => ({
  id, name, role, rarity, cost, src, blurb,
  count: 1, targets: 'ground', fly: false, size: 0.45, el: EL[id] || null, ...s,
});
const EL = Object.fromEntries(Object.entries({
  fire: 'emberacolyte cinderdrake slagforge tollkeeper lantern brasshold boilerwright everember foundrywalker',
  water: 'harpooner bogmaw undertow coralregent reedmere',
  lightning: 'galewright stormfist stormroc',
  frost: 'rimewing hoarfrost frostjarl',
  sun: 'sunlance dawnchanter seraphine crownless pridewall sunforged dawnwing firstdawn',
  shadow: 'duskblade harrower hexweaver chorister wyrmling veilstalker wargrider gorehelm unburied eclipse chainedbarrow',
  nature: 'mossmender worldroot ironbriar thistle hedgewitch almoner bramblehold bloomqueen',
}).flatMap(([e, ids]) => ids.split(' ').map((id) => [id, e])));
const START = { type: 'start' }, PACK = { type: 'pack' };
const boss = (b) => ({ type: 'boss', boss: b }), quest = (q) => ({ type: 'quest', quest: q });

const UNIT_LIST = [
  // Starting roster
  unit('vowblade', 'Vowblade Squire', 'Fighter', 'common', 3, START, 'Sworn to hold one step longer than the enemy.',
    { hp: 790, dmg: 104, int: 1.1, spd: 1.35, rng: 0.7 }),
  unit('reedbow', 'Reedbow Scout', 'Ranged', 'common', 3, START, 'Marsh-trained eyes, goose-feather arrows.',
    { hp: 370, dmg: 82, int: 1.0, spd: 1.3, rng: 5.2, targets: 'all', proj: 'arrow' }),
  unit('gatewarden', 'Gate Warden', 'Tank', 'common', 5, START, 'Carries the gate with him, hinges and all.',
    { hp: 1950, dmg: 88, int: 1.5, spd: 0.95, rng: 0.8, size: 0.65 }),
  unit('thistle', 'Thistle Imps', 'Swarm', 'common', 2, START, 'Four prickly volunteers with borrowed knives.',
    { hp: 150, dmg: 44, int: 0.9, spd: 1.9, rng: 0.5, count: 4, size: 0.3 }),
  unit('emberacolyte', 'Ember Acolyte', 'Mage', 'common', 4, START, 'Throws coals that burst over a crowd.',
    { hp: 450, dmg: 124, int: 1.6, spd: 1.15, rng: 4.6, targets: 'all', proj: 'fire', splash: 1.4 }),
  unit('mossmender', 'Moss Mender', 'Support', 'common', 3, START, 'Knits wounds shut with damp green light.',
    { hp: 520, dmg: 42, int: 1.3, spd: 1.2, rng: 4, targets: 'all', proj: 'leaf', heal: { amt: 46, r: 3.4, every: 1.2 } }),
  unit('logtrundler', 'Log Trundler', 'Siege', 'common', 4, START, 'A rolling ram that only cares about walls.',
    { hp: 1500, dmg: 330, int: 1.9, spd: 1.25, rng: 0.8, targets: 'tower', size: 0.65 }),
  // Soldier packs
  unit('pikeline', 'Pikeline Militia', 'Swarm', 'common', 3, PACK, 'Three farmers, three pikes, one plan.',
    { hp: 310, dmg: 74, int: 1.25, spd: 1.3, rng: 1.5, count: 3, size: 0.35, targets: 'all' }),
  unit('kestrel', 'Kestrel Lancer', 'Flying', 'rare', 4, PACK, 'Dives over the river without getting wet.',
    { hp: 800, dmg: 138, int: 1.2, spd: 1.8, rng: 0.9, fly: true, targets: 'all' }),
  unit('harpooner', 'Brine Harpooner', 'Ranged', 'rare', 4, PACK, 'Barbed irons that slow whatever they bite.',
    { hp: 520, dmg: 128, int: 1.5, spd: 1.15, rng: 5.4, targets: 'all', proj: 'harpoon', slow: { pct: 0.35, dur: 1.5 } }),
  unit('ironbriar', 'Ironbriar Brute', 'Tank', 'rare', 5, PACK, 'Strike the thorns and the thorns strike back.',
    { hp: 2150, dmg: 115, int: 1.5, spd: 0.95, rng: 0.8, size: 0.7, thorns: 0.25 }),
  unit('hexweaver', 'Hexweaver', 'Mage', 'rare', 4, PACK, 'Tangles whole squads in violet thread.',
    { hp: 440, dmg: 92, int: 1.5, spd: 1.15, rng: 4.8, targets: 'all', proj: 'hex', splash: 1.6, slow: { pct: 0.4, dur: 2 } }),
  unit('duskblade', 'Duskblade', 'Fighter', 'epic', 4, PACK, 'The first cut lands before the shadow does.',
    { hp: 760, dmg: 138, int: 0.85, spd: 2.05, rng: 0.7, firstStrike: 2.5 }),
  unit('galewright', 'Galewright', 'Mage', 'epic', 5, PACK, 'Her lightning leaps between helmets.',
    { hp: 620, dmg: 165, int: 1.6, spd: 1.15, rng: 5, targets: 'all', proj: 'storm', chain: 3 }),
  unit('ballista', 'Bastion Ballista', 'Siege', 'epic', 5, PACK, 'Outranges towers. Outstares kings.',
    { hp: 820, dmg: 265, int: 2.5, spd: 0.8, rng: 8.4, proj: 'bolt', size: 0.65 }),
  unit('dawnchanter', 'Dawnchanter', 'Support', 'epic', 4, PACK, 'Hymns that heal flesh and harden armor.',
    { hp: 620, dmg: 48, int: 1.2, spd: 1.2, rng: 4.2, targets: 'all', proj: 'holy', heal: { amt: 62, r: 3.6, every: 1.3 }, ward: { amt: 130, r: 3.6, every: 6 } }),
  unit('cinderdrake', 'Cinderdrake Magus', 'Flying', 'legendary', 6, PACK, 'A spellwright who outgrew her horse.',
    { hp: 1250, dmg: 190, int: 1.5, spd: 1.3, rng: 4, fly: true, targets: 'all', proj: 'fire', splash: 1.7, size: 0.7 }),
  unit('sunlance', 'Sunlance Paragon', 'Fighter', 'legendary', 5, PACK, 'Give him a straight road and stand aside.',
    { hp: 1500, dmg: 190, int: 1.3, spd: 1.5, rng: 1.2, charge: { dist: 3, mult: 2.4, spd: 1.8 }, size: 0.6 }),
  unit('harrower', 'Umbral Harrower', 'Ranged', 'legendary', 4, PACK, 'Every arrow carries a little life back home.',
    { hp: 600, dmg: 142, int: 1.15, spd: 1.3, rng: 5.8, targets: 'all', proj: 'void', leech: 0.3 }),
  unit('worldroot', 'Worldroot Colossus', 'Tank', 'mythic', 7, PACK, 'The forest finally chose a side.',
    { hp: 4000, dmg: 200, int: 1.7, spd: 0.85, rng: 1, size: 0.95, splash: 1.7, regen: 45 }),
  unit('seraphine', 'Seraphine of the Ninth Bell', 'Flying', 'mythic', 6, PACK, 'When the ninth bell rings, nobody stays down.',
    { hp: 1550, dmg: 195, int: 1.15, spd: 1.5, rng: 3.4, fly: true, targets: 'all', proj: 'holy', splash: 1.1, heal: { amt: 70, r: 3.6, every: 1.2 }, size: 0.6 }),
  // Boss-exclusive soldiers
  unit('bogmaw', 'Bogmaw Crusher', 'Tank', 'rare', 5, boss('grubnok'), 'Swore an oath to you. Mostly in burps.',
    { hp: 2050, dmg: 138, int: 1.6, spd: 1.0, rng: 0.9, size: 0.75, splash: 1.5 }),
  unit('rimewing', 'Rimewing Shrike', 'Flying', 'epic', 4, boss('vesska'), 'Her wingbeats leave frost on the grass.',
    { hp: 700, dmg: 108, int: 1.1, spd: 1.7, rng: 3.2, fly: true, targets: 'all', proj: 'ice', slow: { pct: 0.4, dur: 1.8 } }),
  unit('slagforge', 'Slagforge Hulk', 'Siege', 'epic', 6, boss('kaelvhorr'), 'Breaks walls. When broken, explodes.',
    { hp: 2500, dmg: 330, int: 1.9, spd: 0.95, rng: 0.9, targets: 'tower', size: 0.8, deathBlast: { dmg: 380, r: 2.3 } }),
  unit('chorister', 'Hollow Chorister', 'Mage', 'legendary', 5, boss('madrigal'), 'Sings alone. Is never alone.',
    { hp: 820, dmg: 125, int: 1.4, spd: 1.1, rng: 4.8, targets: 'all', proj: 'soul', splash: 1.2, summon: { unit: 'wisp', n: 2, every: 5.5 } }),
  unit('wyrmling', 'Starless Wyrmling', 'Flying', 'mythic', 6, boss('oruvaal'), 'Small, for something that eats constellations.',
    { hp: 1750, dmg: 235, int: 1.4, spd: 1.45, rng: 3.8, fly: true, targets: 'all', proj: 'void', splash: 1.9, leech: 0.15, size: 0.75 }),
  // Quest-exclusive soldiers
  unit('lantern', 'Lantern Pilgrim', 'Support', 'rare', 3, quest('s1_4'), 'Soldiers march faster toward the light.',
    { hp: 560, dmg: 56, int: 1.1, spd: 1.25, rng: 3.8, targets: 'all', proj: 'ember', haste: { pct: 0.3, r: 3.6 }, heal: { amt: 20, r: 3.6, every: 1.2 } }),
  unit('houndmaster', 'Roadwarden Houndmaster', 'Swarm', 'rare', 4, quest('s2_4'), 'The dogs were busy. His trackers were not.',
    { hp: 620, dmg: 95, int: 1.1, spd: 1.5, rng: 0.8, withUnits: { unit: 'hound', n: 2 } }),
  unit('tollkeeper', 'Tollkeeper Bombardier', 'Ranged', 'epic', 5, quest('s3_4'), 'Exact change only, or the fuse gets shorter.',
    { hp: 760, dmg: 205, int: 1.9, spd: 1.05, rng: 5.6, proj: 'bomb', splash: 1.9 }),
  unit('crownless', 'The Crownless Marshal', 'Fighter', 'legendary', 6, quest('s4_4'), 'Each foe he fells makes the next one easier.',
    { hp: 1900, dmg: 205, int: 1.1, spd: 1.35, rng: 1, splash: 1.3, killGrow: 0.12, size: 0.6 }),
  /* ---- The second muster: nine more of every rarity ---- */
  // Common
  unit('hedgespear', 'Hedgerow Spearhand', 'Fighter', 'common', 3, PACK, 'Learned the spear by chasing geese. The geese won.',
    { hp: 820, dmg: 100, int: 1.1, spd: 1.3, rng: 0.9 }),
  unit('slinger', 'Pebble Slinger', 'Ranged', 'common', 2, PACK, 'Her pockets rattle. Your helmet will too.',
    { hp: 300, dmg: 60, int: 1.0, spd: 1.35, rng: 5, targets: 'all', proj: 'stone' }),
  unit('quiltcoat', 'Quiltcoat Axeman', 'Tank', 'common', 4, PACK, 'Seven coats, one axe, no hurry.',
    { hp: 1620, dmg: 92, int: 1.5, spd: 1.0, rng: 0.8, size: 0.6 }),
  unit('ditchgoblin', 'Ditchwater Goblins', 'Swarm', 'common', 2, boss('grubnok'), 'They quit the Tyrant over unpaid mud.',
    { hp: 290, dmg: 88, int: 1.0, spd: 1.75, rng: 0.5, count: 2, size: 0.35 }),
  unit('hedgewitch', 'Granny Nettlewick', 'Mage', 'common', 4, PACK, 'The stew is for you. The steam is for them.',
    { hp: 470, dmg: 114, int: 1.5, spd: 1.1, rng: 4.8, targets: 'all', proj: 'hex', splash: 1.3 }),
  unit('drummer', 'Camp Drummer', 'Support', 'common', 3, quest('c_1'), 'Keeps the beat so nobody counts the enemy.',
    { hp: 600, dmg: 56, int: 1.1, spd: 1.25, rng: 0.8, haste: { pct: 0.2, r: 3.6 } }),
  unit('candlecap', 'Candlecap Miner', 'Siege', 'common', 3, PACK, 'Every wall has a basement if you try.',
    { hp: 1050, dmg: 240, int: 1.7, spd: 1.2, rng: 0.8, targets: 'tower' }),
  unit('fenwatch', 'Fenwatch Arbalist', 'Ranged', 'common', 4, PACK, 'Waits three days. Shoots once. Goes home.',
    { hp: 430, dmg: 168, int: 1.8, spd: 1.1, rng: 5.8, targets: 'all', proj: 'bolt' }),
  unit('rubblecart', 'Rubble Carter', 'Siege', 'common', 4, PACK, 'Yesterday it was your wall. Today it is delivery.',
    { hp: 720, dmg: 158, int: 2.2, spd: 0.9, rng: 5.6, proj: 'ball', splash: 1.2, size: 0.6 }),
  // Rare
  unit('outrider', 'Ashlance Outrider', 'Fighter', 'rare', 5, PACK, 'Arrives before the dust that warns you.',
    { hp: 1240, dmg: 144, int: 1.3, spd: 1.75, rng: 1, charge: { dist: 3, mult: 1.8, spd: 1.8 }, size: 0.6 }),
  unit('falconer', 'Mewsward Falconer', 'Ranged', 'rare', 4, PACK, 'Two sets of eyes, and both are hungry.',
    { hp: 530, dmg: 118, int: 1.25, spd: 1.25, rng: 5.6, targets: 'all', proj: 'arrow' }),
  unit('hoarfrost', 'Hoarfrost Sage', 'Mage', 'rare', 5, PACK, 'Speaks once each winter. Winter listens.',
    { hp: 590, dmg: 150, int: 1.7, spd: 1.05, rng: 4.8, targets: 'all', proj: 'ice', splash: 1.3, slow: { pct: 0.35, dur: 1.5 } }),
  unit('brasshold', 'Brasshold Defender', 'Tank', 'rare', 5, PACK, 'Stands where the arrow was going.',
    { hp: 2500, dmg: 132, int: 1.5, spd: 0.95, rng: 0.8, size: 0.65 }),
  unit('dunecaller', 'Dunecaller', 'Mage', 'rare', 4, PACK, 'Carries the whole desert, one sleeve at a time.',
    { hp: 570, dmg: 114, int: 1.4, spd: 1.2, rng: 4.2, targets: 'all', proj: 'sand', splash: 1.6 }),
  unit('almoner', 'Plague Almoner', 'Support', 'rare', 4, quest('c_2'), 'One flask cures. Please do not ask which.',
    { hp: 610, dmg: 96, int: 1.3, spd: 1.2, rng: 4.2, targets: 'all', proj: 'leaf', heal: { amt: 36, r: 3.4, every: 1.2 } }),
  unit('kegbelly', 'Kegbelly Cannoneer', 'Siege', 'rare', 5, PACK, 'Aims with his stomach. Rarely misses supper.',
    { hp: 1370, dmg: 236, int: 2.1, spd: 0.9, rng: 4.2, proj: 'ball', splash: 1.6, size: 0.65 }),
  unit('veilstalker', 'Veilstalker', 'Fighter', 'rare', 3, PACK, 'You saw her once. She allowed it.',
    { hp: 600, dmg: 110, int: 0.9, spd: 2.0, rng: 0.7, firstStrike: 1.5 }),
  unit('wargrider', 'Gloamwarg Rider', 'Fighter', 'rare', 4, PACK, 'Nobody knows which of them gives the orders.',
    { hp: 1030, dmg: 130, int: 1.1, spd: 1.8, rng: 0.8, size: 0.6 }),
  // Epic
  unit('gorehelm', 'Gorehelm Reaver', 'Fighter', 'epic', 5, PACK, 'Each wound you give him, he keeps and sharpens.',
    { hp: 1460, dmg: 182, int: 1.2, spd: 1.25, rng: 1, leech: 0.12, size: 0.6 }),
  unit('stormfist', 'Stormfist Adept', 'Fighter', 'epic', 4, PACK, 'Meditated under a thundercloud until it blinked.',
    { hp: 930, dmg: 130, int: 0.85, spd: 1.9, rng: 0.7, chain: 1 }),
  unit('gryphoneer', 'Skyreach Gryphoneer', 'Flying', 'epic', 5, PACK, 'From up here, every army looks small.',
    { hp: 1050, dmg: 162, int: 1.25, spd: 1.8, rng: 1, fly: true, targets: 'all', size: 0.65 }),
  unit('ramhorn', 'Ramhorn Juggernaut', 'Tank', 'epic', 6, PACK, 'Knocks once.',
    { hp: 2810, dmg: 156, int: 1.7, spd: 1.0, rng: 0.9, splash: 1.3, size: 0.75 }),
  unit('moonwell', 'Moonwell Oracle', 'Support', 'epic', 4, PACK, 'Pours moonlight and never spills.',
    { hp: 690, dmg: 64, int: 1.2, spd: 1.2, rng: 4.2, targets: 'all', proj: 'holy', heal: { amt: 74, r: 3.6, every: 1.2 } }),
  unit('reedmere', 'Coilbow of Reedmere', 'Ranged', 'epic', 5, PACK, 'The lake has teeth, and good aim.',
    { hp: 760, dmg: 182, int: 1.35, spd: 1.25, rng: 5.8, targets: 'all', proj: 'arrow' }),
  unit('bellward', 'Bellward Templar', 'Tank', 'epic', 5, quest('c_3'), 'Strike him and the whole valley hears it.',
    { hp: 2330, dmg: 140, int: 1.6, spd: 0.95, rng: 0.9, ward: { amt: 90, r: 3.6, every: 6 }, size: 0.7 }),
  unit('boilerwright', 'Boilerwright', 'Siege', 'epic', 5, boss('kaelvhorr'), 'The Smith fired him. So he took the furnace.',
    { hp: 1220, dmg: 236, int: 2.1, spd: 0.95, rng: 5.6, proj: 'bomb', splash: 1.4, deathBlast: { dmg: 200, r: 1.6 }, size: 0.65 }),
  unit('frostjarl', 'Frostbeard Jarl', 'Fighter', 'epic', 5, boss('vesska'), 'Left the White Silence because it was too warm.',
    { hp: 1570, dmg: 160, int: 1.3, spd: 1.2, rng: 1, slow: { pct: 0.35, dur: 1.5 }, size: 0.65 }),
  // Legendary
  unit('pridewall', 'Pridewall Paladin', 'Tank', 'legendary', 6, PACK, 'The lion on his shield is not decoration.',
    { hp: 2870, dmg: 156, int: 1.6, spd: 1.0, rng: 0.9, ward: { amt: 110, r: 3.6, every: 6 }, size: 0.7 }),
  unit('stormroc', 'Stormroc Rider', 'Flying', 'legendary', 6, PACK, 'Thunder is only the sound of it landing.',
    { hp: 1220, dmg: 166, int: 1.35, spd: 1.6, rng: 3.2, fly: true, targets: 'all', proj: 'storm', chain: 2, size: 0.7 }),
  unit('harpstring', 'Harpstring Deadeye', 'Ranged', 'legendary', 5, PACK, 'Plays one note. It always finds its audience.',
    { hp: 660, dmg: 192, int: 1.35, spd: 1.25, rng: 6, targets: 'all', proj: 'holy' }),
  unit('sunforged', 'Noonday Golem', 'Tank', 'legendary', 6, quest('c_4'), 'Built to hold up the sun on cloudy days.',
    { hp: 2770, dmg: 188, int: 1.8, spd: 0.95, rng: 1, splash: 1.5, size: 0.8 }),
  unit('ringblade', 'Ringblade Dancer', 'Fighter', 'legendary', 5, PACK, 'What goes around comes around twice.',
    { hp: 1020, dmg: 162, int: 1.1, spd: 1.7, rng: 3.6, targets: 'all', proj: 'ring' }),
  unit('undertow', 'Undertow Maiden', 'Mage', 'legendary', 5, PACK, 'She bows to the tide. The tide bows back.',
    { hp: 790, dmg: 162, int: 1.5, spd: 1.2, rng: 4.8, targets: 'all', proj: 'tide', splash: 1.6 }),
  unit('bramblehold', 'Bramblehold Ancient', 'Tank', 'legendary', 6, PACK, 'A castle grew legs to leave bad company.',
    { hp: 3010, dmg: 142, int: 1.6, spd: 0.85, rng: 1, thorns: 0.25, regen: 25, size: 0.85 }),
  unit('dawnwing', 'Dawnwing Oathbearer', 'Flying', 'legendary', 6, PACK, 'Remembers every name on the memorial stone.',
    { hp: 1390, dmg: 188, int: 1.2, spd: 1.7, rng: 1, fly: true, targets: 'all', firstStrike: 1.5, size: 0.6 }),
  unit('hornmarshal', 'Hornmarshal of the Red Host', 'Support', 'legendary', 5, PACK, 'One breath, and a thousand boots answer.',
    { hp: 1270, dmg: 122, int: 1.3, spd: 1.3, rng: 1, haste: { pct: 0.4, r: 3.6 }, heal: { amt: 40, r: 3.6, every: 1.2 }, size: 0.6 }),
  // Mythic
  unit('unburied', 'The Unburied King', 'Fighter', 'mythic', 6, quest('c_5'), 'They took the crown off. It came back.',
    { hp: 2100, dmg: 224, int: 1.15, spd: 1.3, rng: 1, splash: 1.4, leech: 0.12, size: 0.7 }),
  unit('coralregent', 'Regent of the Drowned Reef', 'Tank', 'mythic', 7, PACK, 'The sea sent an ambassador. It brought the sea.',
    { hp: 4050, dmg: 190, int: 1.6, spd: 0.9, rng: 1.5, splash: 1.5, regen: 30, size: 0.9 }),
  unit('everember', 'The Everember', 'Flying', 'mythic', 6, PACK, 'It has died in better wars than this one.',
    { hp: 1600, dmg: 220, int: 1.3, spd: 1.7, rng: 3.4, fly: true, targets: 'all', proj: 'fire', splash: 1.6, size: 0.75 }),
  unit('foundrywalker', 'The Walking Foundry', 'Siege', 'mythic', 7, PACK, 'Eats gates. Pours out better ones.',
    { hp: 3100, dmg: 430, int: 2.0, spd: 0.9, rng: 4, targets: 'tower', proj: 'fire', splash: 1.5, size: 0.95 }),
  unit('eclipse', 'Matron of the Last Eclipse', 'Mage', 'mythic', 6, boss('oruvaal'), 'She kept one star safe inside her hood.',
    { hp: 1400, dmg: 250, int: 1.4, spd: 1.15, rng: 5, targets: 'all', proj: 'void', splash: 1.8, size: 0.6 }),
  unit('bloomqueen', 'The Greenwood Queen', 'Support', 'mythic', 6, PACK, 'Where she steps, the battlefield forgets it was one.',
    { hp: 1450, dmg: 130, int: 1.2, spd: 1.15, rng: 4.2, targets: 'all', proj: 'leaf', heal: { amt: 95, r: 3.6, every: 1.2 }, ward: { amt: 120, r: 3.6, every: 6 }, size: 0.7 }),
  unit('prismwyrm', 'Prismheart Wyrm', 'Flying', 'mythic', 7, PACK, 'Every color it breathes is the wrong one for you.',
    { hp: 2050, dmg: 240, int: 1.3, spd: 1.4, rng: 3.8, fly: true, targets: 'all', proj: 'prism', chain: 3, size: 0.85 }),
  unit('chainedbarrow', 'The Chained Barrow', 'Tank', 'mythic', 7, boss('madrigal'), 'The chains were never there to keep you out.',
    { hp: 3750, dmg: 165, int: 1.6, spd: 0.85, rng: 3, targets: 'all', proj: 'soul', summon: { unit: 'wisp', n: 2, every: 5.5 }, size: 0.9 }),
  unit('firstdawn', 'Archon of the First Dawn', 'Support', 'mythic', 6, PACK, 'Was there when morning was invented. Approved it.',
    { hp: 1550, dmg: 165, int: 1.2, spd: 1.4, rng: 3.6, fly: true, targets: 'all', proj: 'holy', heal: { amt: 60, r: 3.6, every: 1.2 }, ward: { amt: 150, r: 3.6, every: 6 }, size: 0.7 }),
];

// Summoned creatures: never in decks, packs, or rosters.
const token = (id, name, s) => ({
  id, name, role: 'Summon', rarity: 'common', cost: 0, token: true, src: { type: 'token' }, count: 1,
  targets: 'ground', fly: false, size: 0.35, ...s,
});
const TOKEN_LIST = [
  token('hound', 'Roadwarden Tracker', { art: 'pikeline', tint: '#4f7d3a', hp: 210, dmg: 58, int: 0.8, spd: 2.2, rng: 0.5 }),
  token('wisp', 'Hollow Wisp', { art: 'chorister', tint: '#9fd0ff', hp: 110, dmg: 50, int: 1, spd: 1.8, rng: 0.6, fly: true, targets: 'all' }),
  token('levy', 'Barrow Levy', { art: 'hedgespear', hp: 400, dmg: 80, int: 1.1, spd: 1.3, rng: 0.7 }),
  token('bogling', 'Bogling', { art: 'thistle', tint: '#6f8f2a', hp: 190, dmg: 40, int: 1, spd: 1.45, rng: 0.5 }),
  token('rimeguard', 'Rimeguard', { art: 'gatewarden', tint: '#6fc4ff', hp: 420, dmg: 62, int: 1.2, spd: 1.15, rng: 0.7 }),
  token('cinderling', 'Cinderling', { art: 'thistle', tint: '#ff6a2a', hp: 240, dmg: 62, int: 1, spd: 1.6, rng: 0.5, deathBlast: { dmg: 80, r: 1.3 } }),
  token('shade', 'Choir Shade', { art: 'duskblade', tint: '#8f6bff', hp: 260, dmg: 70, int: 1.3, spd: 1.3, rng: 3.6, targets: 'all', proj: 'soul' }),
  token('voidspawn', 'Voidspawn', { art: 'rimewing', tint: '#c0408f', hp: 380, dmg: 96, int: 1.1, spd: 1.5, rng: 0.7, fly: true, targets: 'all' }),
];

// Wild beasts. They hold unclaimed land and only ever fight for the Wild Horde: never in packs, rosters, perks, or a player's deck.
const monster = (id, name, role, rarity, cost, el, blurb, s) => ({ ...unit(id, name, role, rarity, cost, { type: 'monster' }, blurb, s), el, monster: true });
const MONSTER_LIST = [
  monster('thornbeast', 'Thornbeast', 'Tank', 'rare', 5, 'nature', 'The briar grew teeth, then an appetite.',
    { hp: 2250, dmg: 104, int: 1.5, spd: 1.1, rng: 0.9, thorns: 0.2, size: 0.8 }),
  monster('cragwurm', 'Cragwurm', 'Fighter', 'rare', 5, 'fire', 'The hill was asleep. Now it is hungry.',
    { hp: 1420, dmg: 176, int: 1.4, spd: 1.2, rng: 1, splash: 1.3, size: 0.75, left: true }),
  monster('ashdrake', 'Ashdrake', 'Ranged', 'rare', 5, 'fire', 'Every scorched field was its dinner table.',
    { hp: 720, dmg: 128, int: 1.3, spd: 1.4, rng: 4.6, fly: true, targets: 'all', proj: 'fire', size: 0.7 }),
  monster('mirefang', 'Mirefang', 'Swarm', 'common', 3, 'water', 'You hear the reeds move. Then you do not.',
    { hp: 640, dmg: 92, int: 0.95, spd: 2, rng: 0.7, size: 0.5, left: true }),
  monster('galehawk', 'Galehawk', 'Flying', 'rare', 4, 'lightning', 'It carries its own weather.',
    { hp: 760, dmg: 122, int: 1.1, spd: 2, rng: 0.9, fly: true, targets: 'all', size: 0.6 }),
  monster('stonegolem', 'Stonegolem', 'Tank', 'epic', 6, null, 'A landslide that learned to stand up.',
    { hp: 2900, dmg: 190, int: 1.9, spd: 0.85, rng: 1, size: 0.95 }),
];
export const MONSTERS = MONSTER_LIST.map((u) => u.id);
/** The beasts that guard the den itself, where a player's fort would post its garrison. */
export const DEN_GUARDS = ['stonegolem', 'mirefang', 'thornbeast'];
/**
 * The Wild Horde grows with the player's deck and with every territory at stake. Against young decks the beasts are
 * whelps, a little below the deck's level, and they catch up by level 11. Nothing is rounded, so it never jumps.
 */
export const wildHorde = (deckLvl, land) => { const l = Math.max(1, deckLvl); return { level: l - Math.max(0, 11 - l) * 0.2 + (land - 1) * 0.6, cp: 0.86 + 0.03 * (land - 1) }; };

export const UNITS = Object.fromEntries([...UNIT_LIST, ...TOKEN_LIST, ...MONSTER_LIST].map((u) => [u.id, u]));
export const ROSTER = UNIT_LIST.map((u) => u.id);
export const STARTERS = UNIT_LIST.filter((u) => u.src.type === 'start').map((u) => u.id);
export const packPool = (rarity) =>
  UNIT_LIST.filter((u) => u.rarity === rarity && (u.src.type === 'start' || u.src.type === 'pack')).map((u) => u.id);

/* -------------------------------------------------- turn-based conversion */
// The roster is balanced in hits and seconds; one round is worth two and a half seconds of fighting.
export function tac(id) {
  const u = UNITS[id];
  return {
    move: u.spd >= 1.7 ? 3 : u.spd >= 1.1 ? 2 : 1,
    range: u.rng < 1.4 ? 1 : u.rng <= 4.2 ? 2 : u.rng <= 6 ? 3 : 5,
    atk: (u.dmg / u.int) * 2.5 * (u.count > 1 ? 0.7 : 1), // per soldier; squads cannot all swing at once
  };
}

/** Plain-language trait list for cards and the soldier detail view. */
export function traits(u) {
  const o = [], pc = (n) => Math.round(n * 100) + '%';
  if (u.count > 1) o.push(`Squad of ${u.count}: hits softer as members fall`);
  if (u.fly) o.push('Flies over the river');
  if (u.targets === 'tower') o.push('Siege engine: full damage to structures and bases, 40% to troops');
  if (u.targets === 'all' && !u.fly) o.push('Can hit flying enemies');
  if (u.splash) o.push('Area damage: 60% to every foe next to the target');
  if (u.heal) o.push('Heals allies within 2 tiles each round');
  if (u.ward) o.push('Shields allies within 2 tiles every 3rd round');
  if (u.haste) o.push(`Allies within 2 tiles move 1 farther and hit ${pc(u.haste.pct / 2)} harder`);
  if (u.slow) o.push('Slows its target by 1 tile for a round');
  if (u.chain) o.push(`Lightning leaps to ${u.chain} more enemies`);
  if (u.thorns) o.push(`Reflects ${pc(u.thorns)} of melee damage`);
  if (u.firstStrike) o.push(`First hit deals ${u.firstStrike}x damage`);
  if (u.charge) o.push(`Deals ${u.charge.mult}x damage after a run of 2 tiles`);
  if (u.leech) o.push(`Heals for ${pc(u.leech)} of damage dealt`);
  if (u.regen) o.push('Regenerates health each round');
  if (u.deathBlast) o.push('Explodes on death');
  if (u.summon) o.push(`Summons a ${UNITS[u.summon.unit].name} every 2nd round`);
  if (u.withUnits) o.push(`Arrives with ${u.withUnits.n} ${UNITS[u.withUnits.unit].name}s`);
  if (u.killGrow) o.push(`Gains ${pc(u.killGrow)} damage per kill`);
  if (u.el) o.push(`${u.el[0].toUpperCase() + u.el.slice(1)} element`);
  return o;
}

/* -------------------------------------------------- perks and special tiers */
// Every soldier has one perk of its own. It wakes up once you own enough of THAT soldier, and three special tiers
// then make the soldier and its perk stronger. The client shows these numbers; the server applies them at battle start.
// v: the perk's strength at [unlocked, Tier 1, Tier 2, Tier 3], in percent. The effects themselves are in server/tactics.js.
const perk = (name, v, desc, plural) => ({ name, v, desc, plural });
export const PERKS = {
  vowblade:     perk('One Step Longer', [12, 18, 24, 30], (n) => `The first killing blow each battle fails. It stands back up with ${n}% health.`),
  reedbow:      perk('Gap in the Plate', [15, 20, 25, 35], (n) => `Arrows pierce shields, Defend, and armor perks, and hit Tanks ${n}% harder.`),
  gatewarden:   perk('Hinge and Bar', [15, 20, 25, 30], (n) => `Takes ${n}% less damage from everything.`),
  thistle:      perk('Too Small to Hit', [50, 60, 70, 80], (n) => `Takes ${n}% less damage from blasts and splash.`, 'Thistle Imps'),
  emberacolyte: perk('Coals in the Collar', [30, 38, 46, 55], (n) => `Its target keeps burning for ${n}% of the hit at the end of the round.`),
  mossmender:   perk('Deep Moss', [20, 30, 40, 55], (n) => `Healing reaches 1 tile farther and mends ${n}% more.`),
  logtrundler:  perk('Downhill Start', [20, 28, 36, 45], (n) => `Hits structures and bases ${n}% harder.`),
  pikeline:     perk('Points Out', [35, 45, 55, 70], (n) => `Stabs melee attackers first, for ${n}% of its own damage.`, 'Pikeline Militia'),
  kestrel:      perk('Borrowed Wind', [15, 20, 25, 35], (n) => `Flies 1 tile farther, and hits ${n}% harder after a run of 3 tiles or more.`),
  harpooner:    perk('Reel Them In', [15, 20, 28, 36], (n) => `Hits distant foes ${n}% harder and drags them 1 tile closer.`),
  ironbriar:    perk('Long Thorns', [10, 15, 20, 28], (n) => `Reflects ${n}% more damage, and ranged attackers feel the thorns too.`),
  hexweaver:    perk('Knotted Nerves', [18, 22, 26, 32], (n) => `Everyone caught in the hex deals ${n}% less damage with their next attack.`),
  duskblade:    perk('Second Shadow', [15, 22, 30, 40], (n) => `The first hit lands ${n}% harder, and every kill readies it again.`),
  galewright:   perk('Forked Sky', [70, 78, 86, 100], (n) => `Lightning leaps to 1 more enemy, and each leap deals ${n}% damage instead of 60%.`),
  ballista:     perk('Braced Frame', [18, 25, 32, 40], (n) => `Hits ${n}% harder when it strikes without moving first.`),
  dawnchanter:  perk('Second Verse', [10, 20, 30, 45], (n) => `Shields come every 2nd round instead of every 3rd, and are ${n}% stronger.`),
  cinderdrake:  perk('Wide Wake', [25, 32, 40, 50], (n) => `The blast spreads 2 tiles, dealing ${n}% damage in the outer ring.`, 'Cinderdrake Magi'),
  sunlance:     perk('Clean Through', [50, 60, 70, 85], (n) => `A charge also runs through foes up to 2 tiles behind the target for ${n}% damage.`),
  harrower:     perk('Shared Supper', [15, 20, 25, 32], (n) => `Also heals the most wounded ally within 3 tiles for ${n}% of the damage dealt.`),
  worldroot:    perk('Under the Canopy', [12, 16, 20, 25], (n) => `Allies next to it take ${n}% less damage.`, 'Worldroot Colossi'),
  seraphine:    perk('The Ninth Bell', [30, 40, 50, 65], (n) => `Once per battle, the first ally to fall within 3 tiles rises again with ${n}% health.`, 'Seraphine of the Ninth Bell'),
  bogmaw:       perk('Down in One', [12, 15, 18, 22], (n) => `Swallows a soldier whole if its hit leaves them at ${n}% health or less.`),
  rimewing:     perk('Brittle Frost', [12, 16, 20, 25], (n) => `Foes she hits take ${n}% more damage until the end of the next round.`),
  slagforge:    perk('Overfull Furnace', [25, 35, 50, 70], (n) => `Its death explosion reaches 2 tiles and hits ${n}% harder.`),
  chorister:    perk('Opening Number', [30, 45, 60, 80], (n) => `The first wisp comes at once, and every wisp has ${n}% more health and damage.`),
  wyrmling:     perk('Growing Appetite', [4, 5, 6, 8], (n) => `Hits ${n}% harder for every round it has been on the field, up to 5 rounds.`),
  lantern:      perk('Steady Flame', [6, 9, 12, 16], (n) => `Its light lends ${n}% more damage, and clears slows, burns, hexes, and frost from allies within 2 tiles each round.`),
  houndmaster:  perk('Full Kennel', [15, 25, 35, 50], (n) => `Brings 1 more tracker, and they all have ${n}% more health and damage.`),
  tollkeeper:   perk('Second Payment', [35, 45, 55, 70], (n) => `A second charge goes off on the same spot at the start of your next turn for ${n}% damage.`),
  crownless:    perk('No Crown but Ours', [8, 10, 13, 17], (n) => `Each kill shields the Marshal and allies within 2 tiles for ${n}% of the Marshal's full health.`, 'Crownless Marshals'),
  hedgespear:   perk('Set the Spear', [18, 24, 30, 40], (n) => `Hits ${n}% harder against any foe that moved this round or the last one.`),
  slinger:      perk('Skipping Stone', [40, 50, 60, 75], (n) => `The stone skips on to one more foe within 2 tiles of the target for ${n}% damage.`),
  quiltcoat:    perk('Seven Coats', [18, 24, 30, 40], (n) => `Arrives with a shield worth ${n}% of its health.`, 'Quiltcoat Axemen'),
  ditchgoblin:  perk('Gang Up', [12, 16, 20, 26], (n) => `Hits ${n}% harder for each other ally standing next to the target, up to 3.`, 'Ditchwater Goblins'),
  hedgewitch:   perk('Kettle Broth', [6, 8, 10, 13], (n) => `Each round the most wounded ally within 2 tiles recovers ${n}% of its full health.`, 'Granny Nettlewicks'),
  drummer:      perk('Hold the Beat', [10, 14, 18, 24], (n) => `Allies within 2 tiles that are defending take ${n}% less damage.`),
  candlecap:    perk('Undermine', [15, 20, 26, 34], (n) => `Hitting a battlefield structure also shakes the enemy base for ${n}% of the blow.`),
  fenwatch:     perk('Zeroed In', [12, 16, 20, 26], (n) => `Every shot in a row at the same target hits ${n}% harder than the last, up to 3 times.`),
  rubblecart:   perk('Spare Stones', [8, 11, 14, 18], (n) => `Each round it patches your structures within 2 tiles for ${n}% of their full health.`),
  outrider:     perk('Ride Through', [20, 26, 32, 40], (n) => `After a charge it takes ${n}% less damage until its next turn.`),
  falconer:     perk('Loose the Hawk', [22, 28, 34, 44], (n) => `At the end of each round the hawk strikes the weakest foe anywhere for ${n}% of the Falconer's damage.`),
  hoarfrost:    perk('Hard Freeze', [18, 24, 30, 40], (n) => `Hits ${n}% harder against any foe that was slowed this round or the last one.`),
  brasshold:    perk('Take the Blow', [18, 23, 28, 35], (n) => `Steps in front of allies next to it, taking ${n}% of every hit aimed at them.`),
  dunecaller:   perk('Scouring Sand', [18, 24, 30, 40], (n) => `Strips shields from every soldier it hits, and hits shielded and defending foes ${n}% harder.`),
  almoner:      perk('Catching', [15, 19, 23, 30], (n) => `Poisons its target for ${n}% of the hit in each of the next 3 rounds. If a poisoned foe falls, the poison jumps to foes next to it.`),
  kegbelly:     perk('Point Blank', [20, 26, 32, 42], (n) => `Hits a foe right in front of it ${n}% harder and knocks it back 1 tile.`),
  veilstalker:  perk('Hard to Pin', [22, 28, 34, 42], (n) => `Takes ${n}% less damage from ranged attacks, towers, and cannons.`),
  wargrider:    perk('Blood Scent', [18, 24, 30, 40], (n) => `Hits ${n}% harder against soldiers below half health.`),
  gorehelm:     perk('Blood Price', [40, 50, 62, 80], (n) => `Hits harder the more it is wounded, up to ${n}% harder near death.`),
  stormfist:    perk('Left, Then Right', [22, 28, 34, 44], (n) => `Strikes the same target a second time for ${n}% damage.`),
  gryphoneer:   perk('Above It All', [15, 20, 25, 32], (n) => `Takes ${n}% less damage from soldiers that cannot fly.`),
  ramhorn:      perk('Ground Shaker', [30, 38, 46, 60], (n) => `Every blow also shakes all other foes next to the Juggernaut for ${n}% damage.`),
  moonwell:     perk('Brimming Cup', [30, 40, 50, 65], (n) => `Each heal also leaves a shield worth ${n}% of it.`),
  reedmere:     perk('Cold Venom', [6, 8, 10, 13], (n) => `Each arrow also takes ${n}% of the target soldier's remaining health.`, 'Coilbows of Reedmere'),
  bellward:     perk('Answering Toll', [20, 26, 32, 42], (n) => `At the end of each round the bell throws ${n}% of the damage it took back at every foe within 1 tile.`),
  boilerwright: perk('Hot Barrels', [10, 13, 16, 20], (n) => `Your fort guns and crafted guns hit ${n}% harder while it stands.`),
  frostjarl:    perk('Winter Walks With Him', [14, 18, 22, 28], (n) => `Each round, foes next to him are slowed and take ${n}% of his damage.`),
  pridewall:    perk('Face the Lion', [15, 20, 25, 32], (n) => `Enemy soldiers within 2 tiles deal ${n}% less damage to anyone but the Paladin.`),
  stormroc:     perk('Thunder Follows', [35, 45, 55, 70], (n) => `Every second strike hits ${n}% harder.`),
  harpstring:   perk('Carrying Note', [5, 7, 9, 12], (n) => `Hits ${n}% harder for every tile between it and the target.`),
  sunforged:    perk('Second Noon', [16, 21, 26, 34], (n) => `Once per battle, falling below half health relights its core and restores ${n}% of its full health.`),
  ringblade:    perk('The Way Back', [45, 55, 65, 80], (n) => `The ring cuts every foe standing between the Dancer and the target for ${n}% damage.`),
  undertow:     perk('Crowded Waters', [7, 9, 11, 15], (n) => `Hits ${n}% harder for every extra foe caught in the wave.`),
  bramblehold:  perk('Deep Roots', [4, 5, 6, 8], (n) => `While defending it regrows ${n}% of its full health every round.`),
  dawnwing:     perk('Carry Their Names', [8, 10, 12, 16], (n) => `Hits ${n}% harder for every ally that has fallen within 3 tiles of it, up to 5.`),
  hornmarshal:  perk('Sound the Charge', [10, 13, 16, 21], (n) => `Allies within 2 tiles hit ${n}% harder after a run of 2 tiles or more.`, 'Hornmarshals of the Red Host'),
  unburied:     perk('Rise, My Host', [12, 15, 18, 24], (n) => `Every soldier he fells rises on your side as a Barrow Levy with ${n}% of his health and damage.`, 'Unburied Kings'),
  coralregent:  perk('Living Reef', [4, 5, 6, 8], (n) => `Takes ${n}% less damage for every round it has been on the field, up to 4 rounds.`, 'Regents of the Drowned Reef'),
  everember:    perk('From the Ashes', [20, 26, 32, 42], (n) => `The first time it falls, it bursts over foes within 1 tile for its full damage and rises again with ${n}% health.`, 'Everembers'),
  foundrywalker: perk('Feed the Furnace', [14, 18, 22, 28], (n) => `Repairs itself for ${n}% of the damage it deals to structures and bases.`, 'Walking Foundries'),
  eclipse:      perk('Totality', [22, 28, 34, 44], (n) => `Every 3rd round she is on the field, the sky goes dark and every foe takes ${n}% of her damage.`, 'Matrons of the Last Eclipse'),
  bloomqueen:   perk('Spring Everywhere', [2, 3, 4, 5], (n) => `Every ally on the field, near or far, regrows ${n}% of its full health each round.`, 'Greenwood Queens'),
  prismwyrm:    perk('Full Spectrum', [4, 5, 6, 8], (n) => `Hits ${n}% harder for every other role fighting on your side.`),
  chainedbarrow: perk('Room for One More', [2, 2.5, 3, 4], (n) => `Whenever any soldier falls, friend or foe, the Barrow mends ${n}% of its full health.`, 'Chained Barrows'),
  firstdawn:    perk('Mercy of Morning', [12, 15, 18, 24], (n) => `The first time each ally within 3 tiles drops below half health, it gains a shield worth ${n}% of its full health.`, 'Archons of the First Dawn'),
};
/** Soldiers of one kind needed to wake its perk. */
export const PERK_NEED = { common: 20, rare: 25, epic: 30, legendary: 40, mythic: 50 };
/** Special tiers: a multiple of the perk's need at Flag Level 1, and the health and damage each one gives. */
export const SPECIAL_TIERS = [{ mul: 2, boost: 0.04 }, { mul: 4, boost: 0.08 }, { mul: 7, boost: 0.12 }];
export const TIER_FLAG_STEP = 0.15; // every Flag Level above 1 asks for this much more of the Flag Level 1 number
export const perkNeed = (id) => PERK_NEED[UNITS[id].rarity];
export const tierNeed = (id, tier, flagLevel = 1) => Math.round((perkNeed(id) * SPECIAL_TIERS[tier - 1].mul * (1 + TIER_FLAG_STEP * (Math.max(1, flagLevel) - 1))) / 5) * 5;
/** -1 while the perk is locked, 0 once it is unlocked, then 1 to 3 for the special tiers. */
export function perkTier(id, count, flagLevel = 1) {
  if (!PERKS[id] || !(count >= perkNeed(id))) return -1;
  let t = 0; while (t < SPECIAL_TIERS.length && count >= tierNeed(id, t + 1, flagLevel)) t++;
  return t;
}
/** Everything a progress bar needs. `need` is the next goal, or null at the top tier. */
export function perkStatus(id, count = 0, flagLevel = 1) {
  const tier = perkTier(id, count, flagLevel);
  return { tier, count, need: tier < 0 ? perkNeed(id) : tier < SPECIAL_TIERS.length ? tierNeed(id, tier + 1, flagLevel) : null };
}
export const tierBoost = (tier) => 1 + (tier > 0 ? SPECIAL_TIERS[tier - 1].boost : 0);
export const perkText = (id, tier = 0) => PERKS[id].desc(PERKS[id].v[Math.max(0, tier)]);
export const pluralName = (id) => PERKS[id]?.plural || `${UNITS[id].name}s`;
export const unlockPerkText = (id) => `Own ${perkNeed(id)} ${pluralName(id)} to unlock`;

/* --------------------------------------------------------------- formulas */
export const lvlMul = (lvl) => Math.pow(1.1, lvl - 1);
/** `tier` is the soldier's special tier; it raises health and damage. */
export function unitStats(id, lvl, forge = 1, tier = 0) {
  const u = UNITS[id], m = lvlMul(lvl), b = tierBoost(tier);
  return {
    hp: Math.round(u.hp * u.count * m * b),
    dmg: Math.round(tac(id).atk * u.count * m * (1 + 0.04 * (forge - 1)) * b),
    heal: u.heal ? Math.round(u.heal.amt * 2.5 * m) : 0,
    power: soldierPower(id, lvl),
  };
}
/** Army Power contributed by ONE recruited soldier of this kind. */
export const soldierPower = (id, lvl) => Math.round(RARITIES[UNITS[id].rarity].power * Math.pow(1.12, lvl - 1));
export function unitUpgradeCost(id, lvl) {
  const m = RARITIES[UNITS[id].rarity].costMul;
  return { gold: Math.round((70 * m * Math.pow(1.34, lvl - 1)) / 5) * 5, shards: Math.round(5 * m * Math.pow(1.26, lvl - 1)) };
}

export const FACILITIES = {
  barracks: { name: 'Barracks', desc: 'Houses your legions and trains new recruits.',
    stats: (l) => [['Army capacity', armyCap(l).toLocaleString('en-US')], ['Recruit bonus', `+${(l - 1) * 8}%`]] },
  forge: { name: 'War Forge', desc: 'Keener steel for every soldier in the field.',
    stats: (l) => [['Troop damage', `+${(l - 1) * 4}%`]] },
  spire: { name: 'Command Spire', desc: 'Signal fires that carry more orders each turn.',
    stats: (l) => [['Command Points per turn', `+${((l - 1) / 10).toFixed(1)}`], ['Opening Command Points', `+${cpOpening(l)}`]] },
  walls: { name: 'Masons\' Yard', desc: 'Thicker stone for your base and everything you craft.',
    stats: (l) => [['Base and structure HP', `+${(l - 1) * 4}%`]] },
};
export const armyCap = (l) => Math.round((400 * Math.pow(1.55, l - 1) + 200) / 10) * 10;
export const recruitBonus = (l) => 1 + 0.08 * (l - 1);
export const wallsMul = (l) => 1 + 0.04 * (l - 1);
export const facilityCost = (l) => ({ gold: Math.round((220 * Math.pow(1.62, l - 1)) / 10) * 10, shards: Math.round(10 * Math.pow(1.42, l - 1)) });

export const armySize = (army) => Object.values(army || {}).reduce((a, b) => a + b, 0);
export function armyPower(p) {
  let s = 0;
  for (const [id, n] of Object.entries(p.army || {})) s += (n * soldierPower(id, p.units[id]?.lvl || 1)) / 10;
  for (const l of Object.values(p.fac || {})) s += (l - 1) * 60;
  return Math.round(s);
}
export const RANKS = [
  [0, 'Camp Sergeant'], [150, 'Banner Captain'], [400, 'Road Marshal'], [800, 'Keep Commander'], [1500, 'Lord of Spears'],
  [3000, 'Warden of the Marches'], [6000, 'High Legate'], [12000, 'Grand Oathmarshal'], [25000, 'Sovereign of Legions'],
];
export function armyRank(size) {
  let i = 0;
  while (i + 1 < RANKS.length && size >= RANKS[i + 1][0]) i++;
  return { i, name: RANKS[i][1], from: RANKS[i][0], next: RANKS[i + 1]?.[0] ?? null, nextName: RANKS[i + 1]?.[1] ?? null };
}

/* ----------------------------------------------------------------- bosses */
// Abilities activate from the phase that lists them and stay active afterwards.
export const BOSSES = {
  grubnok: {
    id: 'grubnok', name: 'Grubnok', title: 'Tyrant of the Drowned Mire', arena: 'mire', arenaName: 'The Drowned Mire', color: '#8fb340',
    rec: 1, hp: 11000, dmg: 110, int: 1.8, rng: 3, spd: 0.5, proj: null, splash: 1.8, size: 1.5, lvl: 1, drop: 'bogmaw',
    intro: 'He ate the bridge-keeper, the bridge, and the toll box.',
    phases: [
      { at: 1, name: 'Waking Belly', abilities: [{ k: 'minions', name: 'Bogling Spill', unit: 'bogling', n: 3, every: 11 }] },
      { at: 0.6, name: 'Rising Filth', abilities: [{ k: 'strike', name: 'Mud Barrage', every: 9, n: 3, r: 1.9, dmg: 150, art: 'mud' }, { k: 'slow', name: 'Sucking Mire', every: 16, pct: 0.4, dur: 4 }] },
      { at: 0.3, name: 'Gluttonous Rage', march: true, dmgMul: 1.4, spdMul: 1.3, abilities: [{ k: 'slam', name: 'Belly Quake', every: 7, r: 3.6, dmg: 190 }] },
    ],
    reward: { gold: 350, gems: 15, shards: 25, recruits: 35 }, first: { gold: 500, gems: 50 },
  },
  vesska: {
    id: 'vesska', name: 'Vesska', title: 'Matriarch of the White Silence', arena: 'glacier', arenaName: 'Glacier of Held Breath', color: '#7fd8ff',
    rec: 3, hp: 14500, dmg: 125, int: 1.5, rng: 5.5, spd: 0.5, proj: 'ice', splash: 1.3, size: 1.25, lvl: 3, drop: 'rimewing',
    intro: 'The last army that reached her is still standing there.',
    phases: [
      { at: 1, name: 'First Snow', abilities: [{ k: 'minions', name: 'Rimeguard Muster', unit: 'rimeguard', n: 2, every: 12 }, { k: 'strike', name: 'Icicle Rain', every: 10, n: 2, r: 1.6, dmg: 150, art: 'ice' }] },
      { at: 0.6, name: 'Whiteout', abilities: [{ k: 'slow', name: 'Held Breath', every: 14, pct: 0.6, dur: 4 }, { k: 'barrier', name: 'Glacial Mantle', every: 18, amt: 900 }] },
      { at: 0.3, name: 'Absolute Winter', march: true, dmgMul: 1.5, spdMul: 1.25, abilities: [{ k: 'lane', name: 'Avalanche', every: 11, dmg: 260, art: 'ice' }] },
    ],
    reward: { gold: 550, gems: 20, shards: 40, recruits: 55 }, first: { gold: 800, gems: 70 },
  },
  kaelvhorr: {
    id: 'kaelvhorr', name: "Kael-Vhorr", title: 'The Unquenched Smith', arena: 'forge', arenaName: 'The Unquenched Forge', color: '#ff7a2e',
    rec: 5, hp: 15500, dmg: 145, int: 1.9, rng: 2.8, spd: 0.55, proj: null, splash: 2, size: 1.55, lvl: 5, drop: 'slagforge',
    intro: 'He forged a blade for every king. Now he wants them back.',
    phases: [
      { at: 1, name: 'Stoked Coals', abilities: [{ k: 'minions', name: 'Cinderling Sparks', unit: 'cinderling', n: 4, every: 11 }, { k: 'strike', name: 'Slag Mortar', every: 9, n: 3, r: 1.9, dmg: 210, art: 'fire' }] },
      { at: 0.6, name: 'White Heat', abilities: [{ k: 'lane', name: 'Molten Channel', every: 13, dmg: 280, art: 'fire' }, { k: 'siege', name: 'Wallbreaker Shot', every: 12, dmg: 230, art: 'fire' }] },
      { at: 0.3, name: 'Meltdown', march: true, dmgMul: 1.5, spdMul: 1.35, abilities: [{ k: 'slam', name: 'Anvil Drop', every: 6, r: 4, dmg: 300 }] },
    ],
    reward: { gold: 800, gems: 28, shards: 60, recruits: 80 }, first: { gold: 1200, gems: 90 },
  },
  madrigal: {
    id: 'madrigal', name: 'Madrigal', title: 'The Hollow Choir', arena: 'crypt', arenaName: 'Cathedral of Low Voices', color: '#c48bff',
    rec: 7, hp: 18500, dmg: 130, int: 1.3, rng: 6, spd: 0.55, proj: 'soul', splash: 1.5, size: 1.35, lvl: 7, drop: 'chorister',
    intro: 'Forty singers went in. One voice came out.',
    phases: [
      { at: 1, name: 'Opening Hymn', abilities: [{ k: 'minions', name: 'Call the Shades', unit: 'shade', n: 3, every: 11 }, { k: 'drainEnergy', name: 'Silencing Note', every: 17, amt: 2 }] },
      { at: 0.6, name: 'Dissonance', abilities: [{ k: 'strike', name: 'Falling Notes', every: 7, n: 4, r: 1.7, dmg: 250, art: 'soul' }, { k: 'heal', name: 'Borrowed Breath', every: 16, pct: 0.02 }] },
      { at: 0.3, name: 'Final Requiem', march: true, dmgMul: 1.5, spdMul: 1.5, abilities: [{ k: 'slam', name: 'Crescendo', every: 7, r: 4.2, dmg: 320 }, { k: 'minions', name: 'Encore', unit: 'wisp', n: 4, every: 9 }] },
    ],
    reward: { gold: 1100, gems: 36, shards: 85, recruits: 110 }, first: { gold: 1800, gems: 120 },
  },
  oruvaal: {
    id: 'oruvaal', name: 'Oruvaal', title: 'The Starless Wyrm', arena: 'void', arenaName: 'Edge of the Unlit Sky', color: '#ff5fa8',
    rec: 9, hp: 22500, dmg: 150, int: 1.5, rng: 6, spd: 0.6, proj: 'void', splash: 2, size: 1.8, lvl: 9, fly: true, drop: 'wyrmling',
    intro: 'Count the stars tonight. Count them again tomorrow.',
    phases: [
      { at: 1, name: 'Dimming', abilities: [{ k: 'minions', name: 'Brood of Nothing', unit: 'voidspawn', n: 3, every: 11 }, { k: 'strike', name: 'Falling Stars', every: 8, n: 4, r: 1.9, dmg: 250, art: 'void' }] },
      { at: 0.6, name: 'Eclipse', abilities: [{ k: 'lane', name: 'Breath of No Light', every: 12, dmg: 340, art: 'void' }, { k: 'barrier', name: 'Event Horizon', every: 17, amt: 1600 }, { k: 'drainEnergy', name: 'Gravity Well', every: 19, amt: 2 }] },
      { at: 0.3, name: 'Last Night', march: true, dmgMul: 1.6, spdMul: 1.4, abilities: [{ k: 'slam', name: 'Collapse', every: 7, r: 4.5, dmg: 430 }, { k: 'siege', name: 'Devour the Walls', every: 9, dmg: 380, art: 'void' }] },
    ],
    reward: { gold: 1600, gems: 50, shards: 130, recruits: 160 }, first: { gold: 3000, gems: 200 },
  },
};
// Turn-based health and damage tuning, checked with `npm run balance`.
export const TOUGHNESS = { grubnok: 1.3, vesska: 1.55, kaelvhorr: 1.7, madrigal: 2.8, oruvaal: 1.25, season: 2.5 };
for (const [id, n] of Object.entries(TOUGHNESS)) if (BOSSES[id]) { BOSSES[id].hp = Math.round(BOSSES[id].hp * n / 100) * 100; BOSSES[id].dmg = Math.round(BOSSES[id].dmg * 1.5); }
export const BOSS_IDS = Object.keys(BOSSES);
/** A second exclusive soldier joins whoever has beaten the same tyrant this many times. */
export const MASTERY_WINS = 3;
export const MASTERY = { grubnok: 'ditchgoblin', vesska: 'frostjarl', kaelvhorr: 'boilerwright', madrigal: 'chainedbarrow', oruvaal: 'eclipse' };
/** The soldier a victory brings: the boss's own drop first, then the mastery soldier. `wins` counts the victory itself. */
export const bossUnit = (b, wins, owned) => (b.drop && !owned[b.drop] ? b.drop : MASTERY[b.id] && wins >= MASTERY_WINS && !owned[MASTERY[b.id]] ? MASTERY[b.id] : null);
export const COOP_BOSS_HP = 1.9;
/** Ability timers are written in seconds; on the board they become rounds. */
export const abilityRounds = (every) => Math.max(2, Math.round(every / 5));


/* ----------------------------------------------------------------- quests */
// m = metric counter. 'armySize' and 'fort' read the best value reached instead of a counter.
const q = (id, name, m, goal, reward) => ({ id, name, m, goal, reward });
export const DAILY_POOL = [
  q('d_win', 'Win 3 battles', 'wins', 3, { gold: 250, gems: 10 }),
  q('d_play', 'Fight 4 battles', 'battles', 4, { gold: 200, gems: 8 }),
  q('d_deploy', 'Deploy 12 units', 'deploys', 12, { gold: 200, shards: 15 }),
  q('d_tower', 'Craft 4 battlefield structures', 'crafts', 4, { gold: 220, stone: 60, wood: 60 }),
  q('d_upgrade', 'Upgrade soldiers 2 times', 'upgrades', 2, { shards: 20, gems: 6 }),
  q('d_2v2', 'Play a 2v2 match', 'matches2v2', 1, { gold: 180, recruits: 20 }),
  q('d_boss', 'Defeat any boss', 'bossKills', 1, { shards: 25, gems: 12 }),
  q('d_pack', 'Open a soldier pack', 'packs', 1, { gold: 200, shards: 10 }),
  q('d_spin', 'Spin the daily wheel', 'spins', 1, { gold: 120, recruits: 10 }),
  q('d_recruit', 'Recruit 40 soldiers', 'recruited', 40, { gold: 200, gems: 8 }),
  q('d_wager', 'Finish a wagered 1v1 or a war', 'wagers', 1, { iron: 40, gems: 10 }),
  q('d_repair', 'Repair your base', 'repairs', 1, { wood: 50, stone: 50 }),
];
export const DAILY_COUNT = 6;
export function dailyQuests(day) {
  // Deterministic pick so every player shares the day's list. Spin is always offered.
  const pool = DAILY_POOL.filter((x) => x.id !== 'd_spin');
  let s = (day * 2654435761) >>> 0;
  const out = [DAILY_POOL.find((x) => x.id === 'd_spin')];
  while (out.length < DAILY_COUNT) { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; out.push(pool.splice((s >>> 8) % pool.length, 1)[0]); }
  return out;
}
export const STORY = [
  { name: 'Chapter I: The First Banner', text: 'A burned village, a borrowed standard, and volunteers who can almost march.', quests: [
    q('s1_1', 'Win your first battle', 'wins', 1, { gold: 300, gems: 20 }),
    q('s1_2', 'Deploy 8 units', 'deploys', 8, { gold: 250, recruits: 40 }),
    q('s1_3', 'Upgrade soldiers 2 times', 'upgrades', 2, { shards: 30, gems: 20 }),
    q('s1_4', 'Craft 5 battlefield structures', 'crafts', 5, { gold: 300, unit: 'lantern' }),
  ] },
  { name: 'Chapter II: Sworn Company', text: 'Nobody holds the road alone. Find the others who still keep their word.', quests: [
    q('s2_1', 'Raise a Stone Fort (Fort Level 6)', 'fort', 6, { gold: 350, gems: 25 }),
    q('s2_2', 'Join or found an alliance', 'allianceJoined', 1, { recruits: 60, gems: 30 }),
    q('s2_3', 'Open 3 soldier packs', 'packs', 3, { shards: 50, gold: 300 }),
    q('s2_4', 'Claim 6 daily quests', 'dailyClaims', 6, { recruits: 50, unit: 'houndmaster' }),
  ] },
  { name: 'Chapter III: Things Under the Hills', text: 'The old tyrants are stirring. Their thrones are warm again.', quests: [
    q('s3_1', 'Reach an army of 400', 'armySize', 400, { gold: 600, gems: 30 }),
    q('s3_2', 'Defeat Grubnok', 'boss_grubnok', 1, { shards: 60, gems: 30 }),
    q('s3_3', 'Upgrade facilities 4 times', 'facUpgrades', 4, { gold: 700, recruits: 80 }),
    q('s3_4', 'Defeat 3 bosses', 'bossKills', 3, { gems: 40, unit: 'tollkeeper' }),
  ] },
  { name: 'Chapter IV: The Empty Throne', text: 'Five tyrants, one throne, and a marshal who refuses to sit on it.', quests: [
    q('s4_1', 'Win 25 battles', 'wins', 25, { gold: 1500, gems: 60 }),
    q('s4_2', 'Strike an Alliance Target 3 times', 'warAttacks', 3, { shards: 120, recruits: 120 }),
    q('s4_3', 'Win 3 wars', 'warWins', 3, { gold: 2000, gems: 80 }),
    q('s4_4', 'Defeat Kael-Vhorr', 'boss_kaelvhorr', 1, { gems: 60, unit: 'crownless' }),
  ] },
  { name: 'Chapter V: The Largest Army', text: 'From the spire you can no longer see where the campfires end.', quests: [
    q('s5_1', 'Win 75 battles', 'wins', 75, { gold: 4000, gems: 120 }),
    q('s5_2', 'Win 10 matches of 2v2', 'wins2v2', 10, { shards: 250, gems: 100 }),
    q('s5_3', 'Defeat Oruvaal', 'boss_oruvaal', 1, { shards: 400, gems: 200 }),
    q('s5_4', 'Reach an army of 5,000', 'armySize', 5000, { gold: 10000, gems: 400 }),
  ] },
  { name: 'Chapter VI: Walls That Outlive Us', text: 'The masons stopped asking when it will be finished. Now they ask how far up it goes.', quests: [
    q('s6_1', 'Raise an Advanced Kingdom (Fort Level 16)', 'fort', 16, { iron: 1500, gems: 100 }),
    q('s6_2', 'Raise a Steam Bastion (Fort Level 26)', 'fort', 26, { iron: 5000, gems: 250 }),
    q('s6_3', 'Raise a Steel Stronghold (Fort Level 36)', 'fort', 36, { gold: 60000, gems: 500 }),
    q('s6_4', 'Finish the Futuristic Citadel (Fort Level 50)', 'fort', 50, { shards: 5000, gems: 1500 }),
  ] },
  // `free` chapters are open from the start, in any order.
  { name: 'Hired Blades: Contracts at the Tavern', free: true, text: 'Five strangers sit at the corner table. Each will follow you, for the right story. No chapter needed.', quests: [
    q('c_1', 'Win 5 battles', 'wins', 5, { gold: 250, unit: 'drummer' }),
    q('c_2', 'Upgrade soldiers 15 times', 'upgrades', 15, { shards: 60, unit: 'almoner' }),
    q('c_3', 'Win 5 matches of 2v2', 'wins2v2', 5, { gold: 900, unit: 'bellward' }),
    q('c_4', 'Defeat 12 bosses', 'bossKills', 12, { gems: 60, unit: 'sunforged' }),
    q('c_5', 'Win 120 battles', 'wins', 120, { gems: 150, unit: 'unburied' }),
  ] },
];
export const STORY_QUESTS = Object.fromEntries(STORY.flatMap((c, i) => c.quests.map((x) => [x.id, { ...x, chapter: i }])));

/* ------------------------------------------------------------------- shop */
export const PACKS = {
  basic:     { id: 'basic', name: 'Basic Pack', price: 50, cards: 3, color: '#9fb0c3', odds: { common: 74, rare: 22, epic: 3.7, legendary: 0.3, mythic: 0 } },
  rare:      { id: 'rare', name: 'Rare Pack', price: 120, cards: 4, color: '#4f9bff', odds: { common: 45, rare: 43, epic: 10.5, legendary: 1.3, mythic: 0.2 } },
  epic:      { id: 'epic', name: 'Epic Pack', price: 280, cards: 4, color: '#b06bff', odds: { common: 15, rare: 45, epic: 33, legendary: 6, mythic: 1 } },
  legendary: { id: 'legendary', name: 'Legendary Pack', price: 650, cards: 5, color: '#ffb02e', odds: { common: 0, rare: 35, epic: 42, legendary: 19, mythic: 4 } },
};

export const SKINS = {
  sk_vow_gilded:   { unit: 'vowblade', name: 'Gilded Vowkeeper', price: 180, aura: 'gold', pal: { cloth: '#8c1f2f', metal: '#f2c14e', trim: '#fff2c0', cloth2: '#5f1420' } },
  sk_reed_frost:   { unit: 'reedbow', name: 'Frostfen Scout', price: 160, aura: 'frost', pal: { cloth: '#bfe6ff', cloth2: '#5c93c9', trim: '#ffffff', wood: '#9ad7ff', hair: '#e8f7ff' } },
  sk_warden_obs:   { unit: 'gatewarden', name: 'Obsidian Gatekeeper', price: 220, aura: 'ember', pal: { cloth: '#2a1f38', metal: '#3c3a4f', trim: '#ff6a3c', cloth2: '#191322' } },
  sk_imps_pumpkin: { unit: 'thistle', name: 'Harvest Imps', price: 140, aura: 'ember', pal: { cloth: '#6b3d12', skin: '#f08a24', trim: '#ffe27a', cloth2: '#3e5a1c' } },
  sk_acolyte_blue: { unit: 'emberacolyte', name: 'Bluefire Acolyte', price: 180, aura: 'azure', pal: { cloth: '#1d3a75', cloth2: '#122450', trim: '#8fe3ff', glow: '#4fd0ff' } },
  sk_drake_crim:   { unit: 'cinderdrake', name: 'Crimson Dragonmagus', price: 420, aura: 'ember', pal: { scale: '#b3142e', scale2: '#5e0a1b', cloth: '#1c1c28', trim: '#ffd36b', glow: '#ff4040' } },
  sk_dusk_shadow:  { unit: 'duskblade', name: 'Shadow of the Ninth Hour', price: 320, aura: 'shadow', pal: { cloth: '#101019', cloth2: '#050508', trim: '#a44bff', metal: '#6d5b9c', glow: '#b45cff' } },
  sk_sun_moon:     { unit: 'sunlance', name: 'Moonlance Paragon', price: 380, aura: 'azure', pal: { metal: '#c9d6f2', trim: '#7fa8ff', cloth: '#26356e', cloth2: '#16204a', glow: '#a9c6ff', coat: '#e9eefc' } },
  sk_kestrel_ember:{ unit: 'kestrel', name: 'Phoenix Lancer', price: 300, aura: 'ember', pal: { feather: '#ff7a2e', feather2: '#c2271c', cloth: '#5e1414', trim: '#ffe08a' } },
  sk_mender_bloom: { unit: 'mossmender', name: 'Blossom Mender', price: 150, aura: 'petal', pal: { cloth: '#d986a8', cloth2: '#8f4468', trim: '#fff0f5', glow: '#ffb3d1', hair: '#f7d8e5' } },
  sk_root_autumn:  { unit: 'worldroot', name: 'Autumn Colossus', price: 480, aura: 'petal', pal: { body: '#5a3a26', body2: '#3a2317', accent: '#e07a23', glow: '#ffd24a' } },
  sk_brute_jade:   { unit: 'ironbriar', name: 'Jadebriar Brute', price: 240, aura: 'gold', pal: { body: '#1f7a62', body2: '#10463a', accent: '#f2c14e', glow: '#baffdf' } },
};
export const CASTLES = {
  oathkeep:  { name: 'Oathkeep', price: 0, pattern: 'chevron', pal: { stone: '#8f98a8', stone2: '#5f6879', roof: null, trim: '#d9a441', glow: '#ffd98a' } },
  obsidian:  { name: 'Obsidian Keep', price: 300, pattern: 'flame', pal: { stone: '#3b3947', stone2: '#1e1c28', roof: '#57203a', trim: '#ff6a3c', glow: '#ff7d4a' } },
  sunforge:  { name: 'Sunforge Citadel', price: 380, pattern: 'sun', pal: { stone: '#dcc28a', stone2: '#a07c3e', roof: '#c4551d', trim: '#ffe08a', glow: '#fff1b0' } },
  frostspire:{ name: 'Frostspire Fortress', price: 380, pattern: 'flake', pal: { stone: '#c3dcf0', stone2: '#7ba3c8', roof: '#3b6fb0', trim: '#ffffff', glow: '#9fe5ff' } },
  emerald:   { name: 'Emerald Bastion', price: 450, pattern: 'leaf', pal: { stone: '#6f9a80', stone2: '#3c5d4b', roof: '#145c3c', trim: '#f2d36b', glow: '#7dffb8' } },
};

export const GOLD_ITEMS = {
  rec_s:    { name: 'Volunteer Squad', desc: '+25 recruits', price: 300, give: { recruits: 25 } },
  rec_m:    { name: 'Sworn Company', desc: '+100 recruits', price: 1050, give: { recruits: 100 } },
  rec_l:    { name: 'Full Legion', desc: '+320 recruits', price: 2900, give: { recruits: 320 } },
  shard_s:  { name: 'Shard Satchel', desc: '+20 Upgrade Shards', price: 260, give: { shards: 20 } },
  shard_l:  { name: 'Shard Crate', desc: '+90 Upgrade Shards', price: 1000, give: { shards: 90 } },
  mat_wood: { name: 'Timber Wagon', desc: '+120 Wood', price: 220, give: { wood: 120 } },
  mat_stone:{ name: 'Quarry Load', desc: '+120 Stone', price: 220, give: { stone: 120 } },
  mat_iron: { name: 'Iron Ingots', desc: '+80 Iron', price: 260, give: { iron: 80 } },
  mat_food: { name: 'Grain Store', desc: '+120 Food', price: 180, give: { food: 120 } },
  boost_rec:{ name: 'War Horn', desc: '+50% recruits from your next 5 battles', price: 450, give: { boost: 'recruits' } },
  boost_gold:{ name: 'Tax Edict', desc: '+50% gold from your next 5 battles', price: 400, give: { boost: 'gold' } },
};
export const BOOST_BATTLES = 5;
export const SPIN_PRICE = 30;

export const GOLD_BUNDLES = {
  gold_s:  { name: 'Sack of Gold',   gems: 100,  gold: 1000 },
  gold_m:  { name: 'Coffer of Gold', gems: 450,  gold: 5000 },
  gold_l:  { name: 'Treasury Chest', gems: 850,  gold: 10000 },
  gold_xl: { name: "King's Mint",    gems: 4000, gold: 50000 },
};

export const GEM_BUNDLES = {
  pouch:   { name: 'Pouch of Gems', gems: 200, cents: 199 },
  chest:   { name: 'Chest of Gems', gems: 600, cents: 499 },
  vault:   { name: 'Royal Vault', gems: 1400, cents: 999 },
  hoard:   { name: "Emperor's Hoard", gems: 3200, cents: 1999 },
};

// Weights sum to 100, so each weight is its exact percentage.
export const WHEEL = [
  { id: 'gold_s', label: '200 Gold', kind: 'gold', n: 200, w: 24, color: '#8a6420' },
  { id: 'gems_s', label: '15 Gems', kind: 'gems', n: 15, w: 14, color: '#1f6f78' },
  { id: 'shards_s', label: '20 Shards', kind: 'shards', n: 20, w: 16, color: '#4b3a8c' },
  { id: 'pack_rare', label: 'Rare Pack', kind: 'pack', pack: 'rare', w: 6, color: '#2f5fd0' },
  { id: 'gold_l', label: '600 Gold', kind: 'gold', n: 600, w: 14, color: '#b5822b' },
  { id: 'supplies', label: 'Supply Cart', kind: 'supplies', n: 60, w: 10, color: '#9c2438' },
  { id: 'skin', label: 'Cosmetic Skin', kind: 'skin', w: 3, color: '#c23b7a' },
  { id: 'shards_l', label: '60 Shards', kind: 'shards', n: 60, w: 6, color: '#6a4fc4' },
  { id: 'gems_l', label: '50 Gems', kind: 'gems', n: 50, w: 4, color: '#2a9a8f' },
  { id: 'pack_epic', label: 'Epic Pack', kind: 'pack', pack: 'epic', w: 3, color: '#7d3fc9' },
];
export const SKIN_FALLBACK_GEMS = 150;

/* -------------------------------------------------------------- alliances */
export const EMBLEMS = ['tower', 'sword', 'wolf', 'flame', 'tree', 'star', 'moon', 'hammer'];
export const ALLIANCE_COLORS = ['#b3263a', '#2f5fd0', '#2f8f5b', '#7d3fc9', '#b5822b', '#3a4a66'];
export const ALLIANCE_COST = 300;
export const ALLIANCE_MAX = 30;

/* --------------------------------------------------------- allied empires */
// Two Flags that swear a pact: separate from the Alliances above, which many commanders join together.
export const ALLY_MAX = 8, ALLY_PENDING_MAX = 10, ALLY_EXPIRE_MS = 7 * 86400000, ALLY_RETRY_MS = 10 * 60000;
/** What an AI warlord thinks of an offer. Strength impresses them, and old wars and broken pacts are remembered. */
export const allyScore = ({ mine, theirs, wars = 0, broken = 0 }) => 50 + Math.min(40, (mine - theirs) * 6) - wars * 25 - broken * 30;
export const ALLY_ACCEPT = 35;

/* -------------------------------------------------------------- dev tools */
export const DEV_AMOUNT = 999999999;

/* ------------------------------------------------------------------- time */
export const DAY_MS = 86400000;
export const dayOf = (ms) => Math.floor(ms / DAY_MS);
export const nextReset = (ms) => (dayOf(ms) + 1) * DAY_MS;

export const DIFFICULTY = {
  easy:   { name: 'Easy',   lvl: -1, cp: 0.7, crafts: 1, reward: 0.7 },
  normal: { name: 'Normal', lvl: 0,  cp: 0.9, crafts: 2, reward: 1 },
  hard:   { name: 'Hard',   lvl: 1,  cp: 1.1, crafts: 4, reward: 1.5 },
};

/* --------------------------------------------------------------- supplies */
export const MATS = ['wood', 'stone', 'iron', 'food'];
export const MAT_NAMES = { wood: 'Wood', stone: 'Stone', iron: 'Iron', food: 'Food' };

/* ------------------------------------------------------------------ forts */
// A base is { tier, lvl, dmg, destroyed, build }. `tier` is the visual stage (1 to 10) and `lvl` the level inside it (1 to 5).
// Together they make one Fort Level from 1 to 50, and fort(level) says everything that level gives.
// Bases never heal by themselves. Battle damage eats the walls first, then the gates, then the keep.
export const FORT_STAGES = 10, STAGE_LEVELS = 5, MAX_FORT_LEVEL = FORT_STAGES * STAGE_LEVELS;
export const stageOf = (level) => Math.ceil(level / STAGE_LEVELS);
export const stepOf = (level) => ((level - 1) % STAGE_LEVELS) + 1;
export const firstLevel = (stage) => (stage - 1) * STAGE_LEVELS + 1;
export const fortLevel = (base) => firstLevel(base?.tier || 1) + (base?.lvl || 1) - 1;
/** Any saved base, old or new, in today's shape. An old base had no `lvl`: old tier N is the first level of stage N. */
export function cleanBase(b) {
  const n = (x, hi) => Math.max(1, Math.min(hi, Math.round(Number(x)) || 1)), base = { tier: n(b?.tier, FORT_STAGES), lvl: n(b?.lvl, STAGE_LEVELS), dmg: { ...b?.dmg }, destroyed: !!b?.destroyed }, k = b?.build;
  if (k && k.to === fortLevel(base) + 1 && k.to <= MAX_FORT_LEVEL && Number.isFinite(k.at) && Number.isFinite(k.until)) base.build = { to: k.to, at: k.at, until: k.until };
  return base;
}
// Each stage at its first level. Levels in between are blended from one stage to the next, and END closes the last stage.
const S10 = (name, short, needs, hp, income, army, towers, cannons, tower, cannon, range, guards, desc) => ({ name, short, needs, hp, income, army, towers, cannons, tower, cannon, range, guards, desc });
const STAGES = [null,
  S10('Wooden Palisade Fort', 'Palisade Fort', 1, 1200, 1, 1, 0, 0, 80, 0, 4, 0, 'Rough timber walls, a mud yard, and one leaky watch post.'),
  S10('Stone Fort', 'Stone Fort', 3, 2200, 1, 1, 1, 0, 110, 130, 4, 0, 'Carved masonry, an iron gate, and a watchtower that fires every round.'),
  S10('Grand Castle', 'Grand Castle', 7, 3600, 1.15, 1, 1, 2, 140, 150, 4, 0, 'A crenellated keep with royal towers, gilded banners, and two cannon decks.'),
  S10('Advanced Kingdom', 'Advanced Kingdom', 12, 5500, 1.3, 1.3, 2, 3, 190, 210, 5, 0, 'A sprawling citadel of bastions and spires, guarded by clockwork cannons.'),
  S10('Iron Citadel', 'Iron Citadel', 13, 7200, 1.5, 1.4, 2, 3, 205, 225, 5, 1, 'Black iron and basalt. Burning-lens guns watch every road, and a garrison never sleeps.'),
  S10('Steam Bastion', 'Steam Bastion', 14, 9000, 1.7, 1.5, 2, 4, 220, 240, 5, 1, 'Copper domes, roaring boilers, and a wall of steam cannons.'),
  S10('Gunpowder Star Fortress', 'Star Fortress', 16, 11000, 1.95, 1.6, 3, 4, 235, 255, 5, 2, 'Angled ramparts and a moat. There is no wall here that a gun cannot cover.'),
  S10('Steel Stronghold', 'Steel Stronghold', 18, 13200, 2.2, 1.7, 3, 4, 250, 270, 5, 2, 'Concrete and steel behind a ring of turrets and searchlights.'),
  S10('Modern Fortress', 'Modern Fortress', 20, 15600, 2.5, 1.85, 3, 5, 265, 285, 5, 3, 'Radar domes and hardened bunkers that see an army coming a day away.'),
  S10('Futuristic Citadel', 'Futuristic Citadel', 22, 18000, 2.8, 2, 4, 5, 280, 300, 5, 3, 'White spires, floating batteries, and shields of pure light.'),
];
const END = { hp: 20500, income: 3.1, army: 2.2, towers: 4, cannons: 6, tower: 300, cannon: 325 };
/** Fort Levels that open one more battlefield structure slot. */
export const SLOT_LEVELS = [1, 6, 11, 16, 23, 31, 39, 47];
/** Soldiers that swear themselves to whoever raises a stage. Each can still be found in packs too. */
export const STAGE_SOLDIERS = { 5: 'ballista', 6: 'galewright', 7: 'duskblade', 8: 'sunlance', 9: 'harrower', 10: 'worldroot' };
/** Extra homes inside the fort walls, on top of what the Barracks hold. */
export const garrison = (level) => Math.round((40 * (level - 1) * Math.pow(1.09, level - 1)) / 10) * 10;
/** The highest Facility level a fort can support: 3 at the start, 12 at Fort Level 27, 20 at the very top. */
export const facilityCap = (level) => 3 + Math.floor(((level - 1) * (MAX_FACILITY_LEVEL - 3)) / (MAX_FORT_LEVEL - 1));
/** The highest level soldiers can be trained to. */
export const trainingCap = (level) => Math.min(MAX_UNIT_LEVEL, 5 + Math.floor((level - 1) / 2.5));
export const armyRoom = (barracks, level = 1) => armyCap(barracks) + garrison(level);

// Costs and build times climb along these curves: [level, value], geometric in between.
const along = (pts, l) => { let i = 1; while (i < pts.length - 1 && l > pts[i][0]) i++; const [a, x] = pts[i - 1], [b, y] = pts[i]; return x * Math.pow(y / x, (l - a) / (b - a)); };
const UNITS_AT = [[2, 150], [6, 690], [11, 3600], [16, 13200], [50, 540000]], GOLD_AT = [[2, 60], [6, 600], [11, 3500], [16, 14000], [50, 800000]], SECONDS_AT = [[2, 60], [6, 1800], [11, 10800], [16, 28800], [50, 432000]];
// What each stage is built from, as shares of the whole.
const MIX = [null, { wood: 0.8, stone: 0.2 }, { stone: 0.5, wood: 0.35, food: 0.15 }, { stone: 0.55, wood: 0.2, iron: 0.15, food: 0.1 }, { stone: 0.45, iron: 0.35, wood: 0.1, food: 0.1 }, { iron: 0.55, stone: 0.25, wood: 0.1, food: 0.1 },
  { iron: 0.5, stone: 0.2, wood: 0.15, food: 0.15 }, { iron: 0.4, stone: 0.4, wood: 0.05, food: 0.15 }, { iron: 0.6, stone: 0.2, wood: 0.05, food: 0.15 }, { iron: 0.5, stone: 0.3, wood: 0.05, food: 0.15 }, { iron: 0.45, stone: 0.3, wood: 0.1, food: 0.15 }];
const neat = (n) => { const k = Math.pow(10, Math.max(0, Math.floor(Math.log10(n)) - 2)); return Math.round(n / k) * k; };
/** The price of raising a fort TO this level. Level 1 is where everybody starts. */
export function fortCost(level) {
  if (level < 2 || level > MAX_FORT_LEVEL) return null; const u = along(UNITS_AT, level), o = {};
  for (const m of ['wood', 'stone', 'iron', 'food']) if (MIX[stageOf(level)][m]) o[m] = neat(u * MIX[stageOf(level)][m]);
  return { ...o, gold: neat(along(GOLD_AT, level)) };
}
/** How long the builders need, in milliseconds. */
export const fortTime = (level) => (level < 2 ? 0 : Math.round(along(SECONDS_AT, level) / 30) * 30000);
/** Gems to finish a build that has this long left. */
export const speedGems = (ms) => (ms <= 0 ? 0 : Math.max(1, Math.ceil(Math.pow(ms / 60000, 0.72))));
const PER_GEM = { wood: 12, stone: 12, food: 12, iron: 8, gold: 30 };
/** Gems that stand in for supplies a player is short of. */
export const supplyGems = (short) => Math.ceil(Object.entries(short).reduce((a, [k, n]) => a + n / PER_GEM[k], 0) - 1e-9);

const FORTS = [null];
for (let level = 1; level <= MAX_FORT_LEVEL; level++) {
  const stage = stageOf(level), lvl = stepOf(level), A = STAGES[stage], B = STAGES[stage + 1] || END, k = (lvl - 1) / STAGE_LEVELS, mix = (x) => A[x] + (B[x] - A[x]) * k;
  const towers = Math.round(mix('towers')), cannons = Math.round(mix('cannons')), tower = Math.round(mix('tower')), cannon = Math.round(mix('cannon'));
  FORTS.push({
    level, stage, lvl, name: A.name, short: A.short, desc: A.desc, needs: A.needs, hp: Math.round(mix('hp') / 20) * 20, slots: SLOT_LEVELS.filter((x) => x <= level).length, income: Math.round(mix('income') * 100) / 100, army: Math.round(mix('army') * 100) / 100,
    def: [...Array.from({ length: towers }, () => ({ kind: 'tower', dmg: tower, range: A.range + (stage > 8 ? 1 : 0), air: true, ...(stage > 7 ? { proj: stage === 10 ? 'storm' : 'bolt' } : {}) })), ...Array.from({ length: cannons }, () => ({ kind: 'cannon', dmg: cannon, range: A.range, splash: true }))],
    guards: A.guards, guardLevel: Math.min(MAX_UNIT_LEVEL, 2 + Math.round(level / 4)), garrison: garrison(level), facilities: facilityCap(level), training: trainingCap(level), structures: structuresAt(level), cost: fortCost(level), time: fortTime(level),
  });
}
/** Everything a fort gives at a Fort Level from 1 to 50. */
export const fort = (level) => FORTS[Math.max(1, Math.min(MAX_FORT_LEVEL, level))];
export const fortOf = (base) => fort(fortLevel(base));
/** The ten stages, each as it stands at its first level. */
export const TIERS = [null, ...Array.from({ length: FORT_STAGES }, (_, i) => FORTS[firstLevel(i + 1)])];
/** The garrison that mans a high-stage fort in battle: free soldiers that stand in the back row. */
export const GUARDS = ['gatewarden', 'harpooner', 'pikeline'];
export const PARTS = {
  walls: { name: 'Walls', share: 0.4, per100: { stone: 12 } },
  gates: { name: 'Gates and towers', share: 0.25, per100: { wood: 8, iron: 5 } },
  keep:  { name: 'Keep', share: 0.35, per100: { stone: 6, iron: 5, wood: 6 } },
};
export const PART_KEYS = Object.keys(PARTS);
const TIER_MUL = [0, 1, 1.3, 1.7, 2.2, 2.6, 3, 3.4, 3.8, 4.2, 4.6];
export const RUIN_HP = 0.25; // ruins still field an emergency palisade, so nobody is ever locked out of solo play
export const fortMax = (level, walls = 1) => Math.round(fort(level).hp * wallsMul(walls));
export const baseMax = (tier, walls = 1) => fortMax(firstLevel(tier), walls);
export const partMax = (part, max) => Math.round(max * PARTS[part].share);
export const baseHp = (base, max) => (base.destroyed ? 0 : Math.max(0, max - PART_KEYS.reduce((a, k) => a + Math.min(partMax(k, max), base.dmg[k] || 0), 0)));
/** The sections of a fort that still have health left. */
export const standing = (base, max) => PART_KEYS.filter((k) => partMax(k, max) > (base.dmg[k] || 0));
/**
 * Land `n` damage on one section picked at random from those still standing. What a broken section cannot take spills over to another.
 * `roll` gives numbers from 0 to 1. Returns the new damage, what each section lost, and the section that was struck first (null if none stands).
 */
export function strikeBase(base, n, max, roll = Math.random) {
  const dmg = { ...base.dmg }, hit = {}; let part = null;
  while (n > 0) {
    const up = standing({ dmg }, max); if (!up.length) break;
    const k = up[Math.min(up.length - 1, Math.floor(roll() * up.length))], take = Math.min(n, partMax(k, max) - (dmg[k] || 0));
    dmg[k] = (dmg[k] || 0) + take; hit[k] = (hit[k] || 0) + take; n -= take; part ??= k;
  }
  return { dmg, hit, part };
}
/** How badly each section is hurt, 0 to 1 in the order of PART_KEYS, or null for a fort without a scratch. This is all a picture of the fort needs. */
export function scars(base, max) {
  if (base.destroyed) return PART_KEYS.map(() => 1);
  const s = PART_KEYS.map((k) => { const f = Math.min(1, (base.dmg?.[k] || 0) / partMax(k, max)); return f > 0 ? Math.max(0.01, Math.round(f * 100) / 100) : 0; });
  return s.some(Boolean) ? s : null;
}
/** Cost of repairing one component, or `all`. A destroyed base can only be rebuilt whole, and the price scales with Flag Level. */
export function repairCost(base, max, part, flagLevel = 1) {
  const mul = TIER_MUL[base.tier] * (base.destroyed ? 1.5 + 0.1 * flagLevel : 1), mats = {}; let hp = 0;
  for (const k of part === 'all' || base.destroyed ? PART_KEYS : [part]) {
    const d = base.destroyed ? partMax(k, max) : Math.min(partMax(k, max), base.dmg[k] || 0);
    hp += d;
    if (d > 0) for (const [m, n] of Object.entries(PARTS[k].per100)) mats[m] = (mats[m] || 0) + Math.ceil((d / 100) * n * mul);
  }
  return { hp, mats, gems: hp > 0 ? Math.max(1, Math.ceil((hp / 45) * mul)) : 0 };
}

/* ---------------------------------------------------------------- weather */
// Indexed by UTC weekday, so every player in the world shares the same sky.
const W = (id, day, name, icon, color, fx, rules, extra = {}) => ({ id, day, name, icon, color, fx, rules, heal: 1, baseDef: 1, mats: 1, ...extra });
export const WEATHER = [
  W('dawn', 'Sunday', 'Clear Dawn', 'sun', '#ffd98a', ['Support and healing +25%', 'Base defence +15%', 'Material rewards +20%'], [], { heal: 1.25, baseDef: 1.15, mats: 1.2 }),
  W('fog', 'Monday', 'Heavy Fog', 'fog', '#b9c4d2', ['Ranged troops lose 1 range', 'Swarm, Assassin, and Fighter damage +15%'], [{ role: ['Ranged'], range: -1 }, { role: ['Swarm', 'Fighter'], dmg: 1.15 }]),
  W('night', 'Tuesday', 'Nightfall', 'moon', '#7c8cff', ['Mage, Flying, and Shadow damage +15%', 'Tanks move every other round'], [{ role: ['Mage', 'Flying'], el: ['shadow'], dmg: 1.15 }, { role: ['Tank'], move: -0.5 }]),
  W('rain', 'Wednesday', 'Rainstorm', 'rain', '#6fb2ff', ['Fire and Siege damage -15%', 'Water, Swamp, and Lightning damage +20%'], [{ role: ['Siege'], el: ['fire'], dmg: 0.85 }, { el: ['water', 'lightning'], dmg: 1.2 }]),
  W('wind', 'Thursday', 'High Winds', 'wind', '#9fe3d6', ['Flying damage +20% and faster flight', 'Ranged damage -10%'], [{ fly: true, dmg: 1.2, move: 0.5 }, { role: ['Ranged'], dmg: 0.9 }]),
  W('sun', 'Friday', 'Scorching Sun', 'flame', '#ffb04a', ['Fighter, Fire, and Sun damage +15%', 'Frost damage -15%'], [{ role: ['Fighter'], el: ['fire', 'sun'], dmg: 1.15 }, { el: ['frost'], dmg: 0.85 }]),
  W('blood', 'Saturday', 'Blood Moon', 'moon', '#ff5f6d', ['Melee and Tank damage +20%', 'Boss damage +10%'], [{ role: ['Tank'], melee: true, dmg: 1.2 }, { boss: true, dmg: 1.1 }]),
];
export const weatherOf = (ms) => WEATHER[new Date(ms).getUTCDay()];
/** Combined weather effect on one unit. Each rule applies once if any of its conditions match. */
export function weatherFx(w, u, isBoss = false) {
  const o = { dmg: 1, move: 0, range: 0 };
  for (const k of w?.rules || []) {
    const hit = isBoss ? k.boss : k.role?.includes(u.role) || k.el?.includes(u.el) || (k.fly && u.fly) || (k.melee && !u.proj && u.role !== 'Siege');
    if (hit) { o.dmg *= k.dmg || 1; o.move += k.move || 0; o.range += k.range || 0; }
  }
  return o;
}

/* ------------------------------------------------------------------ flags */
export const FLAG_PATTERNS = ['solid', 'halves', 'bars', 'stripes', 'cross', 'saltire', 'chevron', 'quarters', 'disc', 'diagonal'];
export const FLAG_COLORS = ['#b3263a', '#e07a23', '#f2c14e', '#2f8f5b', '#1f7a88', '#2f5fd0', '#5b3fb5', '#a33b86', '#14181f', '#5b6575', '#f4efe2', '#6b4423'];
export const FLAG_EMBLEMS = ['none', 'tower', 'sword', 'wolf', 'flame', 'tree', 'star', 'moon', 'hammer', 'ranks', 'shop', 'bosses'];
export const FLAG_IMG_MAX = 1024 * 1024;
export const FLAG_RANKS = ['Owner', 'Marshal', 'Quartermaster', 'Vanguard', 'Recruit'];
export const FLAG_PERMS = { canDeclareWar: 'Declare war', canSpendTreasury: 'Spend treasury', canInvite: 'Invite players', canManageRanks: 'Manage ranks' };
export const DEFAULT_PERMS = {
  Marshal: { canDeclareWar: true, canSpendTreasury: false, canInvite: true, canManageRanks: true },
  Quartermaster: { canDeclareWar: false, canSpendTreasury: true, canInvite: true, canManageRanks: false },
  Vanguard: { canDeclareWar: true, canSpendTreasury: false, canInvite: false, canManageRanks: false },
  Recruit: { canDeclareWar: false, canSpendTreasury: false, canInvite: false, canManageRanks: false },
};
export const FLAG_MAX_MEMBERS = 12;
const FORT_POINTS = [0, 200, 700, 1700, 3200, 5200, 7800, 11000, 15000, 19500, 24500]; // at the first level of each stage
export const fortPoints = (level) => { const s = stageOf(level), a = FORT_POINTS[s - 1]; return Math.round(a + ((FORT_POINTS[s] - a) * (stepOf(level) - 1)) / STAGE_LEVELS); };
/** Flag Level comes from land, the fort, victories, bosses, and what members contribute. */
export const flagPoints = ({ tiles = 3, fort: level = 1, wins = 0, bossKills = 0, xp = 0 }) => Math.round(Math.max(0, tiles - 3) * 25 + fortPoints(level) + wins * 15 + bossKills * 30 + xp);
export const levelOf = (pts) => 1 + Math.floor(Math.sqrt(Math.max(0, pts) / 50));
export const levelAt = (lvl) => 50 * (lvl - 1) ** 2;

// The map itself (tiles, biomes, and what land pays) lives in worldgen.js.
export const INCOME_CAP_H = 24;

/* ---------------------------------------------------------------- seasons */
export const SEASON_DAYS = 28, SEASON_POOL = 500;
const SEASON_NAMES = ['The Shattered Reach', 'The Frozen Verge', 'Emberfall Coast', 'The Singing Wastes', 'Edge of the Unlit Sky'];
export const seasonName = (n) => SEASON_NAMES[(n - 1) % SEASON_NAMES.length] + (n > SEASON_NAMES.length ? ` ${Math.ceil(n / SEASON_NAMES.length)}` : '');
// Every season opens a frontier ring with its own tyrant: a re-armed shape of an old horror, with a new name and kit.
const SEASONAL = [
  ['Morrowgast', 'Herald of the Broken Shore', 'madrigal', '#3fd0c0'], ['Skarn', 'The Ice That Walked', 'grubnok', '#8fd8ff'], ['Ignivar', 'The Coast-Eater', 'oruvaal', '#ffb347'],
  ['Thessaly Vane', 'Conductor of Ruin', 'vesska', '#e06bff'], ['Old Cinderjaw', 'Last Furnace of the World', 'kaelvhorr', '#7dff9a'],
];
export const seasonBossId = (n) => `season${n}`;
export function seasonBoss(n) {
  const [name, title, base, tint] = SEASONAL[(n - 1) % SEASONAL.length], b = BOSSES[base], mul = 1 + 0.15 * (n - 1), mix = BOSSES[SEASONAL[n % SEASONAL.length][2]];
  return {
    ...b, id: seasonBossId(n), art: base, tint, name, title, color: tint, seasonal: n, rec: 4 + n, lvl: 4 + n, hp: Math.round(13000 * TOUGHNESS.season * mul), dmg: Math.round(190 * mul), drop: null,
    intro: `Crawled out of the new frontier when ${seasonName(n)} opened.`,
    phases: [b.phases[0], { ...mix.phases[1] }, { ...b.phases[2] }],
    reward: { gold: 900, gems: 30, shards: 70, recruits: 90, iron: 80, stone: 120 }, first: { gold: 1500, gems: 120 },
  };
}
export const bossById = (id) => (Object.hasOwn(BOSSES, String(id)) ? BOSSES[id] : /^season[1-9]\d?$/.test(id) ? seasonBoss(Number(id.slice(6))) : null);

/* ---------------------------------------------------------------- wagers */
export const WAGERS = {
  friendly: { name: 'Friendly', amounts: [0], desc: 'Nothing at stake. Base damage still counts.' },
  land:     { name: 'Land', amounts: [1, 2, 3], desc: 'Winner takes map territories from the loser.', hunt: 'Fight wild beasts for unclaimed land.' },
  gems:     { name: 'Earned Gems', amounts: [5, 10, 25, 50, 100, 250], desc: 'Only earned gems can be wagered.' },
  mats:     { name: 'Materials', amounts: [25, 50, 100, 250, 500, 1000], desc: 'Stake Wood, Stone, Iron, or Food.' },
};
export const AI_STAKE_CAP = { gems: 50, mats: 250 }; // the most an AI commander will put up
export const WAR_SHIELD_MS = 10 * 60000;
export const similar = (a, b) => Math.max(a, b) <= Math.max(Math.min(a, b) * 2, 1) ;
