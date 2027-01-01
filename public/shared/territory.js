// The numbers behind territories: levels, costs, build times, garrisons, gathering, storage, and defences.
// Used by the server, which decides everything, and by the client, which only shows the same numbers.
import { supplyGems } from './data.js';

export const MAX_LEVEL = 10, NAME_MIN = 3, NAME_MAX = 24, STORE_HOURS = 24;
const five = (n) => Math.round(n / 5) * 5, MIN = 60000;

/* ----------------------------------------------------------------- levels */
/** Build time to reach a level: 5 minutes for the first step, a day for the last. */
const TIMES = [0, 0, 5, 15, 45, 120, 240, 480, 720, 1080, 1440];
export const buildTime = (level) => (TIMES[level] || 0) * MIN;
/** What it costs to reach a level. Every step is 1.6 times dearer, and iron joins at level 5. */
export function cost(level) { const k = Math.pow(1.6, level - 2), o = { gold: five(60 * k), wood: five(40 * k), stone: five(40 * k) }; if (level >= 5) o.iron = five(8 * k); return o; }
/** How many soldiers can be stationed. The home fort counts Fort Levels instead. */
export const soldierCap = (level, home = false) => (home ? 20 + 2 * (level - 1) : 10 * level);
/** Every level adds a quarter of the land's basic yield. The home territory grows with its fort's land income instead. */
export const levelBonus = (level) => 1 + 0.25 * (level - 1);

/* --------------------------------------------------------------- soldiers */
/** Extra gathering: 50% with 10 soldiers, 100% with 30, and never more than 150% (90 soldiers). */
export const gatherBonus = (n) => Math.min(1.5, (2 * n) / (n + 30));
/** Extra building speed: 27% with 10 soldiers, 60% with 30, and never more than 100% (90 soldiers, twice as fast). */
export const buildBonus = (n) => Math.min(1, (1.5 * n) / (n + 45));
export const buildSpeed = (n) => 1 + buildBonus(n);

/* --------------------------------------------------------------- defences */
/** Outer works: 3% extra fort HP per level above 1, and up to 25% more for the garrison (50 soldiers). */
export const wallBonus = (level, home = false) => (home ? 0 : 0.03 * (level - 1));
export const guardBonus = (n) => Math.min(0.25, (0.4 * n) / (n + 30));
export const defence = (level, n, home = false) => wallBonus(level, home) + guardBonus(n);
/** Stationed soldiers who fight for free from round 1. */
export const GUARD_STEPS = [5, 25, 60];
export const guards = (n) => GUARD_STEPS.filter((x) => n >= x).length;

/* ------------------------------------------------------------- production */
/** Goods per hour. `fort` is the land income of the home fort. Returns the plain rate and the rate with soldiers. */
export function output(yields, { level, home = false, soldiers = 0, fort = 1, ruined = false }) {
  const base = fort * (home ? 1 : levelBonus(level)), now = base * (1 + gatherBonus(soldiers)) * (ruined ? 0.5 : 1), rate = {}, cap = {};
  for (const [m, n] of Object.entries(yields)) { rate[m] = n * now; cap[m] = n * base * STORE_HOURS; }
  return { rate, cap };
}
/** Goods in storage after some hours. Storage never grows past its cap, and never loses what is already inside. */
export function fill(store, { rate, cap }, hours) {
  const o = { ...store }, h = Math.max(0, hours);
  for (const m in rate) { const had = o[m] || 0; o[m] = Math.max(had, Math.min(cap[m], had + rate[m] * h)); }
  return o;
}
/** The good a territory is best at. */
export const mainGood = (yields) => Object.entries(yields).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
/** What is missing for a price, and the gems that would cover it. */
export function shortOf(price, have) { const short = {}; for (const [k, n] of Object.entries(price)) if (have(k) < n) short[k] = n - have(k); return { short, poor: Object.keys(short).length > 0, gems: supplyGems(short) }; }
