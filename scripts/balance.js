// Plays AI against AI to check pacing and boss difficulty. Usage: npm run balance [games per row]
import * as D from '../public/shared/data.js';
import { Tactics } from '../server/tactics.js';
import { makeAI, plan } from '../server/tacai.js';

const N = Number(process.argv[2]) || 200;
function play({ seats, tiers, boss, weather, hpMul }) {
  const bases = [0, 1].map((t) => (boss && t ? null : { tier: tiers[t], max: D.baseMax(tiers[t]), hp: D.baseMax(tiers[t]) }));
  const sim = new Tactics({ players: seats, bases, boss, bossHpMul: hpMul, weather });
  while (!sim.over) { sim.startRound(); const o = sim.round % 2 ? [0, 1] : [1, 0]; for (const t of o) seats.forEach((p, i) => p.team === t && plan(sim, i)); sim.resolve(); }
  return sim;
}
const pct = (x) => `${Math.round(x * 100)}%`.padStart(4);
console.log('Duels'); for (const [lvl, tier] of [[1, 1], [3, 2], [6, 3], [10, 4], [12, 5], [13, 6], [14, 7], [15, 8], [15, 9], [15, 10]]) {
  let r = 0, a = 0, d = 0; const why = {};
  for (let i = 0; i < N; i++) { const s = play({ seats: [0, 1].map((team) => makeAI({ team, level: lvl, tier })), tiers: [tier, tier], weather: D.WEATHER[i % 7] }); r += s.round; if (s.over.winner === 0) a++; if (s.over.winner < 0) d++; why[s.over.reason] = (why[s.over.reason] || 0) + 1; }
  console.log(`  level ${lvl} tier ${tier}: ${(r / N).toFixed(1)} rounds, left side wins ${pct(a / N)}, draws ${pct(d / N)}`, why);
}
console.log('Bosses at recommended level (AI standing in for the player)'); for (const id of [...D.BOSS_IDS, 'season1']) {
  const b = D.bossById(id), tier = Math.min(4, 1 + Math.floor(b.rec / 3)), out = [];
  for (const n of [1, 2]) { let w = 0, r = 0; for (let i = 0; i < N; i++) { const s = play({ seats: Array.from({ length: n }, () => makeAI({ team: 0, level: b.rec, tier })), tiers: [tier, 1], boss: id, hpMul: n > 1 ? D.COOP_BOSS_HP : 1, weather: D.WEATHER[i % 7] }); if (s.over.winner === 0) w++; r += s.round; } out.push(`${n === 1 ? 'solo' : 'co-op'} ${pct(w / N)} in ${(r / N).toFixed(1)} rounds`); }
  console.log(`  ${b.name.padEnd(14)} level ${b.rec} tier ${tier}: ${out.join(', ')}`);
}
