// End-to-end checks against real server processes. Exits 0 only if everything passes.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import * as D from '../public/shared/data.js';
import * as W from '../public/shared/worldgen.js';
import * as R from '../public/shared/territory.js';
import * as G from '../server/globe.js';
import { Tactics, BOSS } from '../server/tactics.js';
import { makeAI, makeHorde, plan, playOut } from '../server/tacai.js';
import * as A from '../public/js/anim.js';
import { facingToView, viewSrc, hasMultiView, MULTI_VIEWS, stepTurn } from '../public/shared/view.js';
import { FORT_DESIGNS, fortDesign } from '../public/shared/forts.js';
import { seedDB } from './seed.js';
import { censor, nameBlocked, loadWords } from '../server/db.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), TMP = path.join(ROOT, '.tmp', `verify-${process.pid}`);
const PORT = Number(process.env.TEST_PORT) || 4560, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const procs = [], clients = [];
let passed = 0;

async function boot(port, dir, env = {}, people = null, seed = {}) {
  const e = { ...process.env, PORT: String(port), DATA_DIR: path.join(TMP, dir), ...env };
  for (const k of ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'SAVE_SECRET', 'ADMIN_KEY', 'FAST_BATTLE', 'TURN_SECONDS', 'SEASON_DAYS', 'PUBLIC_URL']) if (!(k in env)) delete e[k];
  let tokens = {}; if (people) { const s = seedDB(people, seed); tokens = s.tokens; fs.mkdirSync(e.DATA_DIR, { recursive: true }); fs.writeFileSync(path.join(e.DATA_DIR, 'db.json'), JSON.stringify(s.db)); }
  const p = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, env: e, stdio: ['ignore', 'pipe', 'pipe'] });
  Object.assign(p, { log: '', tokens, port, url: `http://127.0.0.1:${port}`, dir: e.DATA_DIR }); p.stdout.on('data', (d) => { p.log += d; }); p.stderr.on('data', (d) => { p.log += d; }); procs.push(p);
  p.as = (key, headers) => new Client(key).open(port, { token: tokens[key] }, headers); p.fresh = (name) => new Client(name).open(port);
  for (let i = 0; i < 80; i++) { if (p.exitCode != null) throw new Error(`server exited early:\n${p.log}`); try { if ((await fetch(`${p.url}/api/health`)).ok) return p; } catch { /* not up yet */ } await sleep(100); }
  throw new Error(`server never answered on ${port}:\n${p.log}`);
}
const halt = (p) => new Promise((r) => { if (p.exitCode != null) return r(); p.once('exit', r); p.kill('SIGTERM'); });

class Client {
  constructor(name) { this.name = name; this.log = []; this.waits = []; this.on = []; this.seq = 1; clients.push(this); }
  async open(port, hello = {}, headers = {}) {
    this.ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers });
    this.ws.on('message', (raw) => { const m = JSON.parse(raw); if (m.profile) this.profile = m.profile; if (m.save) this.save = m.save; if (m.token) this.token = m.token; this.log.push(m); this.waits = this.waits.filter((w) => { if (!w.f(m)) return true; clearTimeout(w.timer); w.ok(m); return false; }); for (const f of this.on) f(m); });
    await new Promise((ok, no) => { this.ws.once('open', ok); this.ws.once('error', no); });
    this.ws.send(JSON.stringify({ t: 'hello', name: this.name, ...hello })); await this.wait((m) => m.t === 'welcome', 'welcome'); return this;
  }
  /** Resolve with the first message (past or future) that matches. `mark()` forgets the past. */
  wait(f, label, ms = 12000) { const g = typeof f === 'string' ? (m) => m.t === f : f, old = this.log.find(g); if (old) return Promise.resolve(old); return new Promise((ok, no) => this.waits.push({ f: g, ok, timer: setTimeout(() => no(new Error(`${this.name} timed out waiting for ${label || f}`)), ms) })); }
  mark() { this.log = []; }
  async act(a, p = {}) { const id = this.seq++; this.ws.send(JSON.stringify({ t: 'act', id, a, p })); const r = await this.wait((m) => m.t === 'res' && m.id === id, `reply to ${a}`); if (!r.ok) throw new Error(r.error); return r.data; }
  no(a, p, re) { return assert.rejects(this.act(a, p), re, `${a} should be refused`); }
  async until(f, label) { for (let i = 0; i < 400; i++) { if (f(this.profile)) return; await sleep(20); } throw new Error(`${this.name}: ${label}`); }
  get seat() { return this.log.findLast((x) => x.t === 'match_start')?.seat; }
  /** The next chance to act, in this round or a later one. Turns already taken do not count. */
  myTurn(round = 1) { return this.wait((m) => m.t === 'turn' && m.round >= round && m.seat === this.seat, `turn ${round}`); }
  /** Take one action, and return the message that shows everyone what it did. */
  async move(a, p) { const n = this.log.length; await this.act(a, p); return this.log.slice(n).find((m) => m.t === 'resolve') || this.wait((m) => m.t === 'resolve' && m.by === this.seat, 'the action to play out'); }
  /** Play the current battle to its end with a simple, honest bot that reads only what the server tells it. */
  async play({ passive = false, stopWhen = null } = {}) {
    const s = await this.wait('match_start'), me = s.team, flip = (c) => (me ? 9 - c : c); let busy = Promise.resolve();
    const turn = async (m) => {
      if (stopWhen?.(m)) return this.act('surrender');
      if (passive) return this.act('end_turn');
      const ents = new Map(m.st.ents.map((e) => [e.id, e])), acts = Object.entries(m.you.acts).map(([id, o]) => ({ id: +id, e: ents.get(+id), ...o }));
      // A base first, then a boss, then whatever loses the most worth: kills and guns count extra.
      const gain = (e, t) => { if (typeof t === 'string') return 100; const x = ents.get(t); if (x.boss) return 50; const d = Math.min(e.atk * D.BLOW, x.hp); return (d / x.max) * (D.UNITS[x.u]?.cost || (D.STRUCTURES[x.u]?.dmg ? 6 : 2)) + (d >= x.hp ? 2 : 0); }, hits = acts.flatMap((x) => x.attack.map((t) => ({ x, t, w: gain(x.e, t) }))).sort((a, b) => b.w - a.w);
      const unit = s.deck.filter((u) => D.UNITS[u].cost <= m.you.cp && m.you.left?.[u] !== 0).sort((a, b) => D.UNITS[b].cost - D.UNITS[a].cost)[0], spot = [3, 2, 1, 0].flatMap((c) => [1, 3, 2, 0, 4].map((r) => [flip(c), r])).find(([c, r]) => !m.st.ents.some((e) => e.c === c && e.r === r)), go = acts.filter((x) => x.go).sort((a, b) => flip(b.e.c) - flip(a.e.c))[0];
      const strike = () => this.act('unit_action', { id: hits[0].x.id, kind: 'attack', targetId: hits[0].t });
      if (hits[0]?.w >= 2) return strike();
      if (unit && spot && acts.length < 5) return this.act('deploy', { unit, c: spot[0], r: spot[1] });
      if (go && m.round % 3 === 0) return this.act('unit_action', { id: go.id, kind: 'advance' }); // keep the pressure on
      if (hits[0]) return strike();
      if (go) return this.act('unit_action', { id: go.id, kind: 'advance' });
      return this.act('end_turn');
    };
    const f = (m) => { if (m.t === 'turn' && m.seat === s.seat) busy = busy.then(() => turn(m)).catch((e) => { if (!/No battle|Wait for your turn/.test(e.message)) { this.playError = e; console.error(`  bot ${this.name}: ${e.message}`); } }); };
    const now = this.log.findLast((m) => m.t === 'turn'); this.on.push(f); if (now) f(now);
    const end = await this.wait('match_end', 'the end of the battle', 45000); this.on = this.on.filter((x) => x !== f); await busy; if (this.playError) throw this.playError; return end;
  }
  close() { this.ws?.close(); }
}
const check = async (name, fn) => { const t = Date.now(); try { await fn(); } catch (e) { e.message = `${name}: ${e.message}`; throw e; } passed++; console.log(`  ok  ${name} (${Date.now() - t}ms)`); };
const png = (w, h) => { const crcT = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; }), crc = (b) => { let c = ~0; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; }, chunk = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), o = Buffer.alloc(8 + d.length + 4); o.writeUInt32BE(d.length); b.copy(o, 4); o.writeUInt32BE(crc(b), 8 + d.length); return o; }, hd = Buffer.alloc(13); hd.writeUInt32BE(w); hd.writeUInt32BE(h, 4); hd[8] = 8; hd[9] = 2; return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', hd), chunk('IDAT', zlib.deflateSync(Buffer.alloc((w * 3 + 1) * h, 120))), chunk('IEND', Buffer.alloc(0))]); };
const reports = (s) => JSON.stringify(JSON.parse(fs.readFileSync(path.join(s.dir, 'reports.json'), 'utf8')));
const strong = { units: D.ROSTER, lvl: 9, fac: { forge: 8, spire: 6, walls: 8 } }, mats = (n) => ({ wood: n, stone: n, iron: n, food: n });
const near = (a) => assert.ok(Math.abs(a - 100) < 1e-9, `odds sum to ${a}`);

/* ---------------------------------------------------------- 1. content */
const content = () => check('1. Content: 75 soldier and 5 boss PNGs are real and served, the four old base tiers, 7-day weather', async () => {
  const s = await boot(PORT, 'content');
  assert.equal(D.ROSTER.length, 75); assert.equal(D.BOSS_IDS.length, 5);
  await Promise.all([...D.ROSTER.map((i) => `units/${i}`), ...D.BOSS_IDS.map((i) => `bosses/${i}`)].map(async (f) => { const r = await fetch(`${s.url}/assets/${f}.png`), b = Buffer.from(await r.arrayBuffer()); assert.equal(r.status, 200, f); assert.equal(r.headers.get('content-type'), 'image/png'); assert.equal(b.toString('latin1', 1, 4), 'PNG', f); assert.ok(b.readUInt32BE(16) >= 128, `${f} is large enough`); }));
  const T = [1, 2, 3, 4].map((i) => D.TIERS[i]); assert.deepEqual(T.map((t) => t.hp), [1200, 2200, 3600, 5500]); assert.deepEqual(T.map((t) => t.slots), [1, 2, 3, 4]); assert.deepEqual(T.map((t) => t.income), [1, 1, 1.15, 1.3]); assert.ok(T.every((t, i) => !i || t.def.length > T[i - 1].def.length)); assert.equal(new Set(T.map((t) => t.name)).size, 4);
  assert.equal(D.WEATHER.length, 7); assert.equal(new Set(D.WEATHER.map((w) => w.name)).size, 7); assert.equal(new Set([0, 1, 2, 3, 4, 5, 6].map((d) => D.weatherOf(Date.UTC(2027, 0, 3 + d)).day)).size, 7); assert.ok(D.WEATHER.every((w) => w.fx.length));
  assert.ok(D.BOSS_IDS.every((b) => D.BOSSES[b].phases.length === 3 && D.UNITS[D.BOSSES[b].drop].src.boss === b && D.UNITS[D.MASTERY[b]].src.boss === b)); near(D.WHEEL.reduce((a, w) => a + w.w, 0)); for (const p of Object.values(D.PACKS)) near(Object.values(p.odds).reduce((a, b) => a + b, 0));
  for (let d = 0; d < 400; d++) assert.equal(new Set(D.dailyQuests(20000 + d).map((q) => q.id)).size, D.DAILY_COUNT);
  assert.match(await (await fetch(s.url + '/')).text(), /Scars Of War/); const man = await (await fetch(s.url + '/manifest.json')).json(); for (const i of man.icons) { const b = Buffer.from(await (await fetch(s.url + i.src)).arrayBuffer()); assert.equal(b.readUInt32BE(16), Number(i.sizes.split('x')[0])); }
  const sw = await (await fetch(s.url + '/sw.js')).text(), mods = fs.readdirSync(path.join(ROOT, 'public/js')).map((f) => f.slice(0, -3)); for (const m of mods) assert.ok(sw.includes(`'${m}'`), `service worker caches ${m}.js`);
  for (const f of ['/..%2fpackage.json', '/data/db.json', '/blocked-words.txt']) assert.equal((await fetch(s.url + f)).status, 404, f);
  // Stripe stays off unless both keys are set
  assert.equal((await (await fetch(s.url + '/api/stripe/status')).json()).enabled, false); const co = await fetch(s.url + '/api/stripe/checkout', { method: 'POST', body: '{"bundle":"pouch"}' }); assert.equal(co.status, 503);
  await halt(s);
});

/* ------------------------------------------------------------ 2. setup */
const setup = () => check('2. Setup: permanent globe home, unique clean Flag name, image upload and retrieval, flag reports', async () => {
  const s = await boot(PORT + 1, 'setup', { ADMIN_KEY: 'test-admin-key' }), [a, b] = await Promise.all([s.fresh('Ada'), s.fresh('Bea')]);
  await a.no('queue', { mode: '1v1', wager: { type: 'friendly' } }, /flag/i); 
  const h = await a.act('setup_globe'), h2 = await b.act('setup_globe'); assert.ok(h.name && h.terrain); assert.notEqual(h.home, h2.home); assert.equal((await a.act('setup_globe')).home, h.home, 'asking again never rerolls it');
  for (const bad of ['Shit Lords', 'sh1t lords', 'ab', '']) await a.no('setup_flag', { name: bad, flag: {} }, /./);
  await a.act('setup_flag', { name: 'River Wardens', player: 'Ada', flag: { c1: D.FLAG_COLORS[0], c2: D.FLAG_COLORS[2], p: 'cross', e: 'star' } }); await b.no('setup_flag', { name: '  river   WARDENS ', flag: {} }, /taken/i); await b.act('setup_flag', { name: 'Hill Wardens', flag: {} });
  await a.no('setup_globe', {}, /permanent/); await a.until((p) => p.setup, 'setup saved'); const f = a.profile.flag; assert.equal(f.name, 'River Wardens'); assert.equal(f.tier, 1); assert.equal(f.base.max, 1200); assert.equal(f.p, 'cross');
  const up = (c, body, type = 'image/png') => fetch(s.url + '/api/flags', { method: 'POST', headers: { Authorization: `Bearer ${c?.token}`, 'Content-Type': type }, body }), img = png(300, 200);
  assert.equal((await fetch(`${s.url}/api/flags/${f.id}`)).status, 404); assert.equal((await up(a, img)).status, 200); const got = await fetch(`${s.url}/api/flags/${f.id}`); assert.equal(got.status, 200); assert.equal(got.headers.get('content-type'), 'image/png'); assert.ok(Buffer.from(await got.arrayBuffer()).equals(img)); assert.ok(fs.readdirSync(path.join(s.dir, 'flags')).length === 1); await a.until((p) => p.flag.v > 0, 'image version');
  const refused = async (r) => { const x = await r.catch(() => ({ status: 413 })); assert.ok(x.status >= 400 && x.status < 500, `status ${x.status}`); }; await refused(up(a, png(200, 200))); await refused(up(a, Buffer.from('<svg onload=alert(1)>'))); await refused(up({ token: 'nope' }, img)); await refused(up(a, Buffer.concat([img, Buffer.alloc(1100000)])));
  await a.act('flag_design', { flag: { c1: D.FLAG_COLORS[1], c2: D.FLAG_COLORS[3], p: 'bars', e: 'moon' } }); await a.until((p) => p.flag.p === 'bars' && !p.flag.v, 'designer flag replaces the picture'); assert.equal((await up(a, img)).status, 200);
  await b.act('flag_report', { id: f.id, reason: 'Testing' }); assert.match(reports(s), /River Wardens/); await a.no('flag_report', { id: f.id }, /./);
  assert.equal((await fetch(`${s.url}/api/admin/clear-flag?id=${f.id}`, { method: 'POST' })).status, 404); assert.equal((await fetch(`${s.url}/api/admin/clear-flag?id=${f.id}`, { method: 'POST', headers: { Authorization: 'Bearer test-admin-key' } })).status, 200); assert.equal((await fetch(`${s.url}/api/flags/${f.id}`)).status, 404);
  const m = await a.act('map'); assert.equal(m.tiles[f.home], f.id); assert.ok(Object.values(m.empires).filter((e) => e.ai).length >= 6); assert.ok(Object.keys(m.lairs).length >= 5); a.close(); b.close(); await halt(s);
});

/* ------------------------------------------------- 3 and 5. wagers, war */
const rules = async () => {
  const g = (earnedGems, boughtGems = 0) => ({ earnedGems, boughtGems, mats: mats(500) });
  const S = await boot(PORT + 2, 'rules', { FAST_BATTLE: '1' }, { Ann: { ...g(100, 5000), flag: 'Ann Flag' }, Ben: { ...g(80), flag: 'Ben Flag' }, Cy: { ...g(10, 5000), flag: 'Cy Flag' }, Dot: { ...g(600), flag: 'Dot Flag' }, Eli: { ...g(50), flag: 'Eli Flag' }, Flo: { ...g(50), flag: 'Flo Flag', tier: 2 }, Gus: { ...g(0), flag: 'Ruin Flag', destroyed: true, xp: 400 }, Hal: { ...g(0), flag: 'Hal Flag' } });
  const [ann, ben, cy, dot, eli, flo, gus, hal] = await Promise.all(['Ann', 'Ben', 'Cy', 'Dot', 'Eli', 'Flo', 'Gus', 'Hal'].map(S.as)), gems = (amount) => ({ mode: '1v1', wager: { type: 'gems', amount } });
  await check('3. Wagers: bought gems can never be wagered, earned gems can, and only like wagers are paired', async () => {
    await cy.no('queue', gems(50), /Only earned gems can be wagered/); await cy.no('queue', gems(11), /Only earned/); for (const bad of [-5, 0, 2.5, 'x', null, 1e99]) await cy.no('queue', gems(bad), /./);
    await cy.no('queue', { mode: '1v1', wager: { type: 'boughtGems', amount: 5 } }, /Unknown wager/); await cy.no('flag_give', { what: 'gems', n: 50 }, /earned/i); await cy.no('queue', { mode: '1v1', wager: { type: 'land', amount: 4 } }, /1 to 3/); await cy.no('queue', { mode: '1v1', wager: { type: 'mats', mat: 'wood', amount: 900 } }, /do not have/); await gus.no('queue', gems(5), /Rebuild/);
    await dot.act('queue', gems(250)); await cy.act('queue', gems(10)); await eli.act('queue', { mode: '1v1', wager: { type: 'mats', mat: 'iron', amount: 50 } }); await ann.act('queue', gems(50)); assert.ok((await ann.wait('queue')).online >= 8); await ben.act('queue', gems(40));
    const [x, y] = await Promise.all([ann.wait('match_start'), ben.wait('match_start')]); assert.equal(x.room, y.room); assert.deepEqual([x.stake.type, x.stake.amount], ['gems', 40]); assert.ok(x.players.every((p) => !p.ai && p.flag.name)); for (const c of [dot, cy, eli]) assert.ok(!c.log.some((m) => m.t === 'match_start'), 'unlike wagers are left alone');
    await Promise.all([ann.until((p) => p.earnedGems === 60, 'stake held'), ben.until((p) => p.earnedGems === 40, 'stake held')]); await ben.act('surrender'); const [e, l] = await Promise.all([ann.wait('match_end'), ben.wait('match_end')]); assert.ok(e.win && !l.win && e.result.stake.won); await sleep(60);
    assert.equal(ann.profile.earnedGems, 140 + (e.result.reward.gems || 0)); assert.equal(ben.profile.earnedGems, 40 + (l.result.reward.gems || 0)); assert.equal(ann.profile.boughtGems, 5000);
  });
  await check('3. Wagers: materials change hands, and Play Now answers with an AI commander', async () => {
    for (const c of [cy, dot, eli]) { await c.act('queue_cancel'); c.mark(); }
    dot.mark(); await dot.act('queue', { mode: '1v1', wager: { type: 'mats', mat: 'wood', amount: 100 } }); await dot.act('queue_now'); const s = await dot.wait('match_start'); assert.ok(s.players[1].ai && s.players[1].flag.c1); assert.equal(s.stake.amount, 100); await dot.act('surrender'); const d = await dot.wait('match_end'); await sleep(60); assert.equal(dot.profile.mats.wood, 400 + (d.result.reward.wood || 0));
  });
  await check('4. Repairs: a destroyed base blocks wagers, costs more to rebuild at higher levels, and any gems can pay', async () => {
    const cost = (lvl, tier = 1) => D.repairCost({ tier, dmg: {}, destroyed: true }, D.TIERS[tier].hp, 'all', lvl), sum = (c) => Object.values(c.mats).reduce((a, b) => a + b, 0); assert.ok(sum(cost(10)) > sum(cost(1)) && sum(cost(1, 3)) > sum(cost(1, 1)) && cost(10).gems > cost(1).gems);
    assert.ok(gus.profile.flag.base.destroyed); assert.equal(gus.profile.flag.base.hp, 0); gus.mark(); await gus.act('practice', { mode: '1v1', difficulty: 'easy' }); const s = await gus.wait('match_start'); assert.ok(s.bases[0].ruin && s.st.bases[0].hp < s.st.bases[0].max / 2); await gus.no('base_repair', { part: 'all' }, /battle/); await gus.act('surrender'); await gus.wait('match_end');
    const c = gus.profile.flag.base.costs.all.mats, before = { ...gus.profile.mats }; const r = await gus.act('base_repair', { part: 'all', pay: 'mats' }); assert.ok(r.rebuilt); await gus.until((p) => !p.flag.base.destroyed && p.flag.base.hp === p.flag.base.max, 'base rebuilt'); for (const [k, n] of Object.entries(c)) assert.equal(gus.profile.mats[k], before[k] - n);
  });
  await check('5. Open Flag: join, invites, shared treasury, ranks, and permissions enforced by the server', async () => {
    const id = ann.profile.flag.id, pid = (c) => c.profile.pid; await hal.no('flag_join', { id }, /open|invite/i); await ann.act('flag_open', { open: true }); assert.ok((await hal.act('flag_list')).list.some((e) => e.id === id)); await hal.act('flag_join', { id }); await ann.act('flag_invite', { who: 'Ben' }); await ben.wait('flag_invite'); await ben.act('flag_join', { id }); await ann.until((p) => p.flag.roster.length === 3, 'three members'); await ben.until((p) => p.flag.id === id && p.flag.rank === 'Recruit', 'recruit'); assert.equal(ben.profile.flag.level, ann.profile.flag.level);
    await hal.act('flag_give', { what: 'wood', n: 100 }); await hal.until((p) => p.flag.treasury.wood >= 100, 'treasury filled'); await ben.no('flag_take', { what: 'wood', n: 10 }, /rank/i); await ben.no('flag_invite', { who: 'Dot' }, /rank/i); await ben.no('war_declare', { target: 'w_last', wager: { type: 'mats', mat: 'wood', amount: 25 } }, /rank/i); await ben.no('flag_rank', { pid: pid(hal), rank: 'Marshal' }, /rank/i); await ben.no('flag_perm', { rank: 'Recruit', perm: 'canSpendTreasury', on: true }, /Owner/);
    await ann.act('flag_perm', { rank: 'Recruit', perm: 'canSpendTreasury', on: true }); await ben.act('flag_take', { what: 'wood', n: 10 }); await ann.act('flag_perm', { rank: 'Recruit', perm: 'canSpendTreasury', on: false }); await ben.no('flag_take', { what: 'wood', n: 10 }, /rank/i); await ann.act('flag_rank', { pid: pid(ben), rank: 'Marshal' }); await ben.until((p) => p.flag.rank === 'Marshal' && p.flag.can.canDeclareWar, 'promoted'); await ben.act('flag_rank', { pid: pid(hal), rank: 'Vanguard' }); await ben.no('flag_rank', { pid: pid(hal), rank: 'Marshal' }, /below/); await ben.no('flag_kick', { pid: pid(ann) }, /./); await ben.act('flag_kick', { pid: pid(hal) }); await hal.until((p) => p.flag.name === 'Hal Flag', 'back home'); await ben.act('flag_leave'); await ben.until((p) => p.flag.name === 'Ben Flag', 'back home');
  });
  for (const c of [ann, ben, cy, dot, eli, flo, gus, hal]) c.close(); await halt(S);
};

/** Give empire aId one tile adjacent to bId in a booted server's db.json, then reboot on the same port. */
async function linkBorders(S, port, name, env, pairs) {
  await halt(S);
  const file = path.join(S.dir, 'db.json'), db = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const [aId, bId] of pairs) {
    const bTiles = Object.entries(db.world.tiles).filter(([, v]) => v === bId).map(([k]) => k);
    let placed = false;
    for (const k of bTiles) {
      for (const n of W.neighbors(k)) {
        if (!db.world.tiles[n]) { db.world.tiles[n] = aId; placed = true; break; }
      }
      if (placed) break;
    }
    assert.ok(placed, 'could not place bordering tile for ' + aId + ' -> ' + bId);
  }
  fs.writeFileSync(file, JSON.stringify(db));
  const S2 = await boot(port, name, env);
  S2.tokens = S.tokens;
  S2.as = (who) => new Client(who).open(port, { token: S.tokens[who] });
  return S2;
}

const war = async () => {
  let S = await boot(PORT + 3, 'war', { FAST_BATTLE: '1' }, { Raider: { ...strong, lvl: 15, deck: ['kestrel', 'gryphoneer', 'cinderdrake', 'seraphine', 'stormroc', 'reedbow'], gold: 500, mats: mats(600), earnedGems: 40, flag: 'Raiders' }, Sleeper: { mats: mats(600), flag: 'Sleepers', xp: 900, tier: 2, dmg: { walls: 300 } }, Awake: { mats: mats(600), flag: 'Awakened', xp: 900, tier: 3 }, Friend: { ...strong, flag: 'Friends' }, Small: { flag: 'Small Ones' } });
  S = await linkBorders(S, PORT + 3, 'war', { FAST_BATTLE: '1' }, [['e_raider', 'e_sleeper'], ['e_raider', 'e_awake']]);
  const [r, aw, fr] = await Promise.all(['Raider', 'Awake', 'Friend'].map(S.as)), wager = { type: 'mats', mat: 'stone', amount: 100 };
  await check('5. War: an offline defender cannot refuse, and AI defends with their real army and damaged base', async () => {
    await r.no('war_declare', { target: 'e_small', wager }, /Not bordering your or your allies' land/); await r.no('war_declare', { target: 'e_sleeper', wager: { type: 'friendly' } }, /stake/); await r.no('war_declare', { target: 'e_sleeper', wager: { type: 'mats', mat: 'stone', amount: 500 } }, /only be made to stake/);
    await r.act('war_declare', { target: 'e_sleeper', wager }); const s = await r.wait('match_start'); assert.equal(s.kind, 'war'); assert.equal(s.players[1].name, 'Sleeper'); assert.ok(s.players[1].ai); assert.equal(s.bases[1].tier, 2); assert.equal(s.st.bases[1].hp, 1900, 'real, already damaged base HP'); const e = await r.play(); assert.equal(e.win, true, e.reason);
    await sleep(60); assert.equal(r.profile.mats.stone, 700 + (e.result.reward.stone || 0)); await r.no('war_declare', { target: 'e_sleeper', wager }, /recently/); const z = await S.as('Sleeper'); assert.equal(z.profile.mats.stone, 500); assert.ok(z.profile.flag.base.hp < 1900, `base stayed damaged: ${z.profile.flag.base.hp}`); assert.match(JSON.stringify(z.profile.flag.log), /war/); z.close();
  });
  await check('5. War: an online defender is alerted at once and has no way to refuse, and allies can join', async () => {
    const { id } = await r.act('al_create', { name: 'Raid Pact', tag: 'RAID', emblem: 'wolf' }); await fr.act('al_join', { id }); r.mark(); await r.act('war_declare', { target: 'e_awake', wager, rally: true }); const [call, ally] = await Promise.all([aw.wait('war_call'), fr.wait('war_call')]); assert.equal(call.side, 1); assert.equal(call.attacker, 'Raiders'); assert.equal(ally.side, 0);
    for (const a of ['war_refuse', 'war_cancel']) await aw.no(a, { id: call.id }, /Unknown/); await aw.no('war_decline', { id: call.id }, /cannot decline/); await fr.act('war_join', { id: call.id }); await r.act('war_now', { id: call.id }); const ss = await Promise.all([r, aw, fr].map((c) => c.wait('match_start'))); assert.equal(new Set(ss.map((s) => s.room)).size, 1); assert.deepEqual(ss.map((s) => s.team), [0, 1, 0]); assert.equal(ss[1].war.defending, true); assert.equal(ss[0].mode, '2v2');
    await aw.act('surrender'); const e = await r.wait('match_end'); assert.ok(e.win); await aw.until((p) => p.mats.stone >= 500 && p.mats.stone < 600, 'stake lost');
  });
  for (const c of [r, aw, fr]) c.close(); await halt(S);
};

/* ------------------------------------------------------------ 4. battle */
const engine = () => check('4. Battle rules: all four strategies, all four structures, and the river behave as described', async () => {
  const sim = (deck = ['vowblade', 'reedbow', 'gatewarden', 'emberacolyte', 'thistle', 'mossmender'].filter((u) => D.UNITS[u]), tier = 4) => { const s = new Tactics({ players: [0, 1].map((team) => ({ ...makeAI({ team, deck, tier, difficulty: 'normal' }), pid: null })), bases: [0, 1].map(() => ({ tier: 1, hp: 1200, max: 1200 })), weather: D.WEATHER[0], mode: '1v1' }); s.startRound(); return s; };
  const put = (s, seat, u, c, r) => { s.players[seat].cp = 12; s.players[seat].used = []; assert.equal(s.deploy(seat, u, c, r), null); return s.at(c, r); };
  let s = sim(); assert.ok(s.deploy(0, 'vowblade', 7, 1), 'no deploying on the enemy side'); const a = put(s, 0, 'vowblade', 1, 1), h = put(s, 0, 'gatewarden', 1, 3); assert.equal(s.strategy(0, a.id, 'advance'), null); assert.equal(s.strategy(0, h.id, 'hold'), null); assert.ok(s.strategy(1, a.id, 'hold'), 'cannot order enemy units'); assert.ok(s.strategy(0, a.id, 'dance')); const ev = s.resolve(); assert.ok(a.c > 1 && h.c === 1, 'Advance moves, Hold stays'); assert.ok(ev.some((e) => e[0] === 'mv'));
  s = sim(); const g = put(s, 0, 'vowblade', 3, 1), dec = put(s, 1, 'gatewarden', 6, 1); assert.equal(s.strategy(0, g.id, 'siege'), null); const hp0 = s.bases[1].hp; for (let i = 0; i < 9 && s.bases[1].hp === hp0 && g.hp > 0; i++) { g.hp = g.max; s.resolve(); s.startRound(); } assert.ok(s.bases[1].hp < hp0, 'Siege reaches the enemy base'); assert.ok(dec);
  s = sim(); const t = put(s, 0, 'reedbow', 3, 2), n = put(s, 1, 'gatewarden', 6, 2), f = put(s, 1, 'emberacolyte', 6, 3); assert.equal(s.strategy(0, t.id, 'target', { id: f.id }), null); assert.equal(s.strategy(1, n.id, 'hold'), null); assert.equal(s.strategy(1, f.id, 'hold'), null); for (let i = 0; i < 3 && f.hp === f.max; i++) { t.hp = t.max; s.resolve(); s.startRound(); } assert.ok(f.hp < f.max, 'Target hits the chosen enemy'); assert.equal(n.hp, n.max, 'and leaves the nearer one alone'); assert.equal(s.strategy(0, t.id, 'target', { role: 'Mage' }), null);
  s = sim(); for (const [k, c, r] of [['bridge', 4, 2], ['cannon', 2, 2], ['wall', 3, 3], ['tower', 1, 1]]) { assert.equal(s.canCraft(0, k, c, r), null, k); assert.ok(s.build(0, k, c, r).hp > 0); } assert.ok(s.bridge(2)); assert.ok(s.canCraft(0, 'wall', 2, 4), 'slots are full'); const x = put(s, 1, 'gatewarden', 6, 2); s.strategy(1, x.id, 'hold'); s.resolve(); assert.ok(x.hp < x.max, 'the cannon or watchtower shoots');
  s = sim(undefined, 1); assert.equal(s.canCraft(0, 'wall', 3, 3), null); const w = s.build(0, 'wall', 3, 1); assert.ok(s.canCraft(0, 'wall', 3, 3), 'a tier 1 base supports one'); const brute = put(s, 1, 'vowblade', 6, 1); for (let i = 0; i < 12 && w.hp > 0; i++) { brute.hp = brute.max; s.resolve(); s.startRound(); } assert.ok(w.hp <= 0, 'structures can be destroyed');
});
const chess = () => check('4. Single-action turns: who acts when, Attack, Defend, Advance, guns, garrisons, momentum, the boss, and the AI', async () => {
  const DECK = ['vowblade', 'reedbow', 'gatewarden', 'emberacolyte', 'thistle', 'mossmender'], mk = ({ boss = null, size = 1, fort = 1, ...o } = {}) => new Tactics({ players: (boss ? [0] : [0, 1]).flatMap((team) => Array.from({ length: size }, () => makeAI({ team, deck: DECK, fort }))), bases: [0, boss ? null : 1].map((t) => (t === null ? null : { tier: 1, hp: 5000, max: 5000 })), boss, weather: D.WEATHER[0], seed: 7, ...o });
  const put = (s, seat, unit, c, r, o = {}) => Object.assign(s.spawn(unit, s.players[seat].team, seat, c, r), o), order = (s, n) => Array.from({ length: n }, () => s.nextTurn()), kinds = (ev) => ev.map((e) => e[0]), ok = (x) => assert.equal(x, null);
  // Order of play and income.
  assert.deepEqual(order(mk(), 5), [0, 1, 0, 1, 0]); assert.deepEqual(order(mk({ size: 2 }), 6), [0, 2, 1, 3, 0, 2]); assert.deepEqual(order(mk({ boss: 'grubnok' }), 4), [0, BOSS, 0, BOSS]); assert.deepEqual(order(mk({ boss: 'grubnok', size: 2 }), 6), [0, 1, BOSS, 0, 1, BOSS]);
  let s = mk(); for (const p of s.players) p.cpMul = 1; s.nextTurn(); assert.deepEqual(s.players.map((p) => p.cp), [7, 0], 'only the seat on turn is paid'); s.nextTurn(); assert.equal(s.players[1].cp, 8, 'moving second is worth 1 point'); order(s, 4); assert.equal(s.players[0].cp, 10, '1.5 a turn adds up'); assert.ok(s.you(1).acts && !s.you(0).acts, 'only the seat on turn sees actions'); order(s, 20); assert.equal(s.players[0].cp, D.MAX_CP);
  // Attack: in range, or after one step, and never farther.
  s = mk(); s.nextTurn(); let a = put(s, 0, 'vowblade', 3, 1), f = put(s, 1, 'gatewarden', 5, 1), far = put(s, 1, 'reedbow', 8, 1); let o = s.options(a); assert.deepEqual(o.attack, [f.id]); assert.match(s.command(0, { id: a.id, kind: 'attack', targetId: far.id }), /out of reach/); assert.match(s.command(0, { id: a.id, kind: 'attack', targetId: a.id }), /enemy/); assert.match(s.command(1, { id: a.id, kind: 'attack', targetId: f.id }), /own units/); assert.deepEqual([a.c, f.hp, s.ev.length], [3, f.max, 0], 'refused actions change nothing'); ok(s.command(0, { id: a.id, kind: 'attack', targetId: f.id })); assert.equal(a.c, 4); assert.equal(f.max - f.hp, Math.round(a.atk * D.BLOW)); assert.deepEqual(kinds(s.ev), ['mv', 'at', 'hp']); assert.equal(s.players[0].stats.damage, f.max - f.hp);
  s = mk(); s.nextTurn(); a = put(s, 0, 'vowblade', 9, 1); assert.ok(s.options(a).attack.includes('b1')); ok(s.command(0, { id: a.id, kind: 'attack', targetId: 'b1' })); assert.ok(s.bases[1].hp < 5000); assert.equal(s.players[0].stats.baseDamage, 5000 - s.bases[1].hp); const bat = put(s, 1, 'kestrel', 8, 1); assert.match(s.command(0, { id: a.id, kind: 'attack', targetId: bat.id }), /flying/);
  s = mk(); s.bases[1].hp = 10; s.nextTurn(); a = put(s, 0, 'vowblade', 9, 1); ok(s.command(0, { id: a.id, kind: 'attack', targetId: 'b1' })); assert.deepEqual(s.over, { winner: 0, reason: 'base' }); assert.equal(s.nextTurn(), null, 'no turns after the end');
  // Advance: every lit tile works, the river and foes block, and no tile means straight ahead.
  s = mk(); s.nextTurn(); a = put(s, 0, 'vowblade', 3, 2); o = s.options(a); assert.ok(o.advance.length && o.advance.every(([c, r]) => !D.isRiver(c) || D.CAUSEWAYS.includes(r))); assert.ok(!o.advance.some(([c, r]) => c === 4 && r === 2)); assert.match(s.command(0, { id: a.id, kind: 'advance', c: 4, r: 2 }), /out of reach/); s.build(0, 'bridge', 4, 2); assert.ok(s.options(a).advance.some(([c, r]) => c === 4 && r === 2), 'a bridge opens the lane'); ok(s.command(0, { id: a.id, kind: 'advance' })); assert.equal(a.c, 5); for (const [c, r] of o.advance) { const x = mk(); x.nextTurn(); const b = put(x, 0, 'vowblade', 3, 2); ok(x.command(0, { id: b.id, kind: 'advance', c, r })); assert.deepEqual([b.c, b.r], [c, r]); }
  // Momentum: a charge needs a run, and an advance last turn counts as one.
  const charge = (run) => { const x = mk(); x.nextTurn(); const h = put(x, 0, 'sunlance', run ? 2 : 4, 1), t = put(x, 1, 'gatewarden', 5, 1, { hp: 1e5, max: 1e5 }); if (run) ok(x.command(0, { id: h.id, kind: 'advance', c: 4, r: 1 })); x.nextTurn(); x.nextTurn(); ok(x.command(0, { id: h.id, kind: 'attack', targetId: t.id })); return 1e5 - t.hp; }; assert.ok(charge(true) > charge(false) * 2, 'a charge lands after an advance');
  // Defend: the guard walks over, takes the blow for its ward, and stands down on its next turn.
  s = mk(); s.nextTurn(); const weak = put(s, 0, 'reedbow', 3, 1), tank = put(s, 0, 'gatewarden', 2, 2); f = put(s, 1, 'vowblade', 5, 1); ok(s.command(0, { id: tank.id, kind: 'defend', targetId: weak.id })); assert.equal(tank.wards, weak.id); assert.equal(tank.sh, Math.round(tank.max * D.GUARD_SHIELD)); assert.ok(D.cheb(tank, weak) <= 1); s.nextTurn(); s.takeEvents(); ok(s.command(1, { id: f.id, kind: 'attack', targetId: weak.id })); assert.equal(weak.hp, weak.max, 'the ward is unhurt'); assert.ok(tank.sh < tank.max * D.GUARD_SHIELD); assert.ok(s.ev.some((e) => e[0] === 'bk' && e[1] === tank.id)); s.nextTurn(); assert.equal(tank.wards, null); s.nextTurn(); ok(s.command(1, { id: f.id, kind: 'attack', targetId: weak.id })); assert.ok(weak.hp < weak.max, 'the guard has stood down');
  s = mk(); s.nextTurn(); a = put(s, 0, 'gatewarden', 0, 1); f = put(s, 1, 'vowblade', 0, 3); const distant = put(s, 0, 'reedbow', 8, 4); assert.match(s.command(0, { id: a.id, kind: 'defend', targetId: distant.id }), /too far/); assert.match(s.command(0, { id: a.id, kind: 'defend', targetId: f.id }), /ally/); ok(s.command(0, { id: a.id, kind: 'defend', targetId: 'b0' })); s.nextTurn(); ok(s.command(1, { id: f.id, kind: 'attack', targetId: 'b0' })); assert.equal(s.bases[0].hp, 5000, 'the base is unhurt'); assert.ok(a.sh < a.max * D.GUARD_SHIELD);
  // Guns fire once a round, as their owner's turn begins. So does the garrison.
  s = mk(); s.nextTurn(); s.build(0, 'cannon', 2, 2); f = put(s, 1, 'gatewarden', 7, 2, { hp: 1e5, max: 1e5 }); s.nextTurn(); assert.equal(f.hp, 1e5, 'not on the enemy turn'); s.takeEvents(); s.nextTurn(); assert.ok(f.hp < 1e5); assert.equal(s.takeEvents().filter((e) => e[0] === 'at').length, 1); let hp = f.hp; s.nextTurn(); assert.equal(f.hp, hp); s.nextTurn(); assert.ok(f.hp < hp);
  s = mk({ bases: [{ tier: 1, hp: 5000, max: 5000, post: 'Mill', troops: [{ unit: 'vowblade', lvl: 1 }] }, { tier: 1, hp: 5000, max: 5000 }] }); s.nextTurn(); const post = s.units(0).find((e) => e.guard); f = put(s, 1, 'gatewarden', post.c + 1, post.r, { hp: 1e5, max: 1e5 }); s.takeEvents(); s.nextTurn(); s.nextTurn(); assert.ok(s.ev.some((e) => e[0] === 'at' && e[1] === post.id), 'a stationed soldier strikes unasked');
  // Burns, heals, and ages tick once a round, slows wear off, and the round limit still decides.
  s = mk(); s.nextTurn(); a = put(s, 0, 'vowblade', 1, 1, { burn: { dmg: 50, seat: 1, team: 1 } }); s.chill(a); s.nextTurn(); assert.equal(a.hp, a.max); s.nextTurn(); assert.equal(a.max - a.hp, 50); assert.ok(a.slow && a.age === 1); s.nextTurn(); s.nextTurn(); assert.ok(!a.slow); assert.equal(a.max - a.hp, 50);
  s = mk({ rounds: 3 }); s.nextTurn(); s.hurt({ base: true, team: 1 }, 500, null); for (let i = 0; i < 5; i++) s.nextTurn(); assert.ok(!s.over); assert.equal(s.nextTurn(), null); assert.deepEqual(s.over, { winner: 0, reason: 'damage' });
  // A boss takes one action a turn: a special, a blow, a minion's move, or a step, and announced blows land a turn later.
  for (const boss of D.BOSS_IDS) { s = mk({ boss }); put(s, 0, 'gatewarden', 6, 2, { hp: 1e6, max: 1e6 }); let specials = 0, blows = 0; for (let i = 0; i < 24 && !s.over; i++) { s.nextTurn(); s.takeEvents(); if (i === 8 || i === 16) s.boss.sh = 0; if (i === 8) s.hurt(s.boss, s.boss.max * 0.45, null); if (i === 16) s.hurt(s.boss, s.boss.max * 0.3, null); s.nextTurn(); s.takeEvents(); const was = s.marks.length; s.bossTurn(); const ab = s.ev.filter((e) => e[0] === 'ab').length, hit = s.ev.filter((e) => e[0] === 'at').length, mv = s.ev.filter((e) => e[0] === 'mv').length; assert.ok(ab <= 1 && (ab ? mv === 0 : hit <= 1 && mv <= 1), `${boss}: one action, not ${JSON.stringify(s.ev)}`); specials += ab; if (hit && !ab) blows++; if (was) assert.ok(s.ev.some((e) => e[0] === 'bo'), 'marks land'); } assert.equal(s.phase, 3, boss); assert.ok(specials > 4 && blows > 4, `${boss}: ${specials} specials, ${blows} blows`); }
  // The AI takes one sensible action, and the same seed plays the same battle.
  const ai = (set) => { const x = mk(); x.nextTurn(); x.players[0].crafts = 0; x.players[0].cp = 0; set(x); x.takeEvents(); return [plan(x, 0), x]; };
  let [what, x] = ai((y) => { y.bases[1].hp = 300; put(y, 0, 'vowblade', 9, 1); put(y, 1, 'reedbow', 8, 2, { hp: 1 }); }); assert.equal(what, 'attack'); assert.equal(x.over?.winner, 0, 'it ignores a soldier to take the base'); [what, x] = ai((y) => put(y, 0, 'vowblade', 1, 1)); assert.equal(what, 'advance'); assert.ok(x.units(0)[0].c > 1); [what, x] = ai((y) => { y.players[0].cp = 7; }); assert.equal(what, 'deploy'); assert.equal(x.units(0).length, 1, 'one soldier, not a handful');
  [what, x] = ai((y) => { y.bases[0].hp = 200; put(y, 0, 'gatewarden', 1, 1); put(y, 1, 'gatewarden', 0, 4); }); assert.equal(what, 'defend', 'a base about to fall is guarded'); [what, x] = ai((y) => { y.round = 3; y.players[0].crafts = 2; for (const r of [0, 1]) put(y, 0, 'vowblade', 3, r, { mv: 0 }); }); assert.equal(what, 'craft'); assert.equal(x.structs(0).length, 1); [what] = ai(() => {}); assert.equal(what, 'pass');
  const replay = () => { const y = mk(), log = []; while (!y.over) { const t = y.nextTurn(); if (t === null) break; log.push(plan(y, t), y.takeEvents()); } return JSON.stringify([log, y.over]); }; assert.equal(replay(), replay()); assert.ok(Object.keys(replay()).length);
});
const battle = async () => {
  const S = await boot(PORT + 4, 'battle', { FAST_BATTLE: '1' }, { Kit: { mats: mats(500), tier: 2, flag: 'Kit Flag', boughtGems: 300 }, Lou: { mats: mats(5000), fort: 6, flag: 'Lou Flag', gold: 9000 }, Boss: { ...strong, mats: mats(500), tier: 4, flag: 'Boss Flag', xp: 900, stats: { crafts: 4 } }, P1: { flag: 'P One' }, P2: { flag: 'P Two' }, P3: { flag: 'P Three' }, P4: { flag: 'P Four' } });
  await Promise.all([
    check('4. Turn-based battle: one action ends the turn, crafting is paid from supplies, then lasting base damage and repairs', async () => {
      const k = await S.as('Kit'); await k.act('practice', { mode: '1v1', difficulty: 'hard' }); const t1 = await k.myTurn(); assert.equal(t1.seat, 0); assert.deepEqual(t1.you.acts, {}, 'nobody on the field yet');
      await k.no('deploy', { unit: 'vowblade', c: 8, r: 1 }, /your own side/); await k.no('deploy', { unit: 'oruvaal', c: 2, r: 1 }, /deck/); await k.no('unit_action', { id: 1, kind: 'attack', targetId: 'b1' }, /own units/); for (const gone of ['strategy', 'recall']) await k.no(gone, { id: 1 }, /Unknown action/);
      // Deploy: a refused action kept the turn, a good one ends it at once, and the enemy answers before round 2 begins.
      const [dep] = await Promise.all([k.move('deploy', { unit: 'vowblade', c: 3, r: 1 }), k.no('deploy', { unit: 'reedbow', c: 2, r: 1 }, /Wait for your turn/), k.no('end_turn', {}, /Wait for your turn/)]); assert.deepEqual([dep.by, dep.act], [0, 'deploy']); assert.equal(dep.ev[0][0], 'sp'); const me = dep.st.ents.find((e) => e.t === 0 && e.u === 'vowblade'); assert.equal(dep.st.turn, 1, 'the turn has passed');
      const t2 = await k.myTurn(2), ai = k.log.filter((m) => m.t === 'resolve' && m.by === 1); assert.equal(ai.length, 1, 'the AI took exactly one action'); assert.ok(['deploy', 'craft', 'attack', 'defend', 'advance'].includes(ai[0].act), ai[0].act); assert.ok(t2.you.cp > dep.you.cp, 'Command Points arrive at the start of a turn');
      // Advance, then craft, each its own turn.
      const o = t2.you.acts[me.id]; assert.ok(o.advance.length); await k.no('unit_action', { id: me.id, kind: 'advance', c: 9, r: 4 }, /out of reach/); await k.no('unit_action', { id: me.id, kind: 'attack', targetId: 'b1' }, /out of reach/); await k.no('unit_action', { id: me.id, kind: 'dance' }, /Unknown action/); const adv = await k.move('unit_action', { id: me.id, kind: 'advance', c: o.advance[0][0], r: o.advance[0][1] }); assert.equal(adv.act, 'advance'); assert.deepEqual(adv.ev[0].slice(0, 2), ['mv', me.id]); assert.deepEqual(adv.ev[0][2].at(-1), o.advance[0]);
      await k.myTurn(3); const w = k.profile.mats, n = k.log.length; const made = await k.act('craft', { kind: 'bridge', c: 4, r: 2 }); assert.ok(made.id); await sleep(40); for (const m of D.MATS) assert.equal(k.profile.mats[m], w[m] - (D.STRUCTURES.bridge.cost[m] || 0), m); assert.equal(k.log.slice(n).find((m) => m.t === 'resolve').act, 'craft');
      await k.myTurn(4); const d = await k.move('unit_action', { id: (await k.myTurn(4)).st.ents.find((e) => e.t === 0 && e.k === 'u')?.id, kind: 'defend', targetId: 'b0' }).catch((e) => e); assert.ok(d.act === 'defend' || /too far|own units/.test(d.message));
      const e = await k.play({ passive: true, stopWhen: (m) => m.st.bases[0].hp < m.st.bases[0].max }); await k.until((p) => p.flag.base.hp < p.flag.base.max, 'damage saved'); const b = k.profile.flag.base; assert.equal(b.hp, e.result.base.hp); if (!b.destroyed) { const part = D.PART_KEYS.find((x) => b.dmg[x] > 0); await k.act('base_repair', { part, pay: 'mats' }); await k.until((p) => !p.flag.base.dmg[part], 'part repaired'); }
      if (k.profile.flag.base.hp < k.profile.flag.base.max) await k.act('base_repair', { part: 'all', pay: 'gems' }); await k.until((p) => p.flag.base.hp === p.flag.base.max, 'full health'); k.mark(); await k.act('practice', { mode: '1v1', difficulty: 'hard' }); await k.play({ passive: true }); await k.until((p) => p.flag.base.destroyed, 'zero HP destroys the base'); const g = k.profile.boughtGems; await k.act('base_repair', { part: 'all', pay: 'gems' }); await k.until((p) => !p.flag.base.destroyed && p.boughtGems < g, 'bought gems can pay for repairs'); k.close();
    }),
    check('4. Base upgrades need a Flag Level, materials, and gold', async () => { const l = await S.as('Lou'); await l.act('flag_give', { what: 'gold', n: 3000 }); await l.until((p) => p.flag.level >= D.TIERS[2].needs, `level ${D.TIERS[2].needs}`); await l.act('base_upgrade'); await l.until((p) => p.flag.base.build?.to === 7, 'builders at work'); assert.equal(l.profile.flag.base.max, 2200, 'nothing changes until the work is done'); l.close(); }),
    check('4. 2v2 pairs four players, and Find Allies pairs two against a boss', async () => {
      const cs = await Promise.all(['P1', 'P2', 'P3', 'P4'].map(S.as)); for (const c of cs) await c.act('queue', { mode: '2v2' }); const ss = await Promise.all(cs.map((c) => c.wait('match_start'))); assert.equal(new Set(ss.map((s) => s.room)).size, 1); assert.equal(ss.filter((s) => s.team === 1).length, 2); assert.ok(ss[0].players.every((p) => !p.ai)); await Promise.all(cs.map((c) => c.play())); const seats = cs[0].log.filter((m) => m.t === 'turn').map((m) => m.seat); assert.deepEqual(seats.slice(0, 8), [0, 2, 1, 3, 0, 2, 1, 3], 'sides alternate, seat by seat'); for (const c of cs) c.mark();
      for (const c of cs.slice(0, 2)) await c.act('queue', { mode: 'boss', boss: 'grubnok' }); const [a, b] = await Promise.all(cs.slice(0, 2).map((c) => c.wait('match_start'))); assert.equal(a.room, b.room); assert.equal(a.boss, 'grubnok'); assert.equal(a.team, b.team); for (const c of cs) c.close();
    }),
    check('8. A full three-phase boss fight: victory, exclusive soldier, Daily and Story quest rewards', async () => {
      const b = await S.as('Boss'); await b.act('boss_solo', { boss: 'grubnok' }); await b.myTurn(); await b.act('craft', { kind: 'cannon', c: 2, r: 2 }); const e = await b.play(); assert.ok(e.win, `ended by ${e.reason}`); const order = b.log.filter((m) => m.t === 'resolve'); assert.ok(order.every((m, i) => (i % 2 ? m.by === BOSS && m.act === 'boss' : m.by === 0)), 'the boss answers every turn with one of its own'); const ph = b.log.filter((m) => m.t === 'resolve').flatMap((m) => m.ev).filter((v) => v[0] === 'ph').map((v) => v[1]); assert.ok(ph.includes(2) && ph.includes(3), `phases ${ph}`); assert.equal(e.result.reward.unit ?? 'bogmaw', 'bogmaw'); assert.ok(e.result.first && b.profile.units.bogmaw); assert.equal(b.profile.stats.boss_grubnok, 1);
      assert.equal(b.profile.daily.stats.wins, 1); const q = D.STORY_QUESTS.s1_4; assert.equal(q.m, 'crafts'); await b.act('claimQuest', { id: 's1_4' }); await b.no('claimQuest', { id: 's1_4' }, /Already/); await b.no('claimQuest', { id: 's4_4' }, /chapter|finished/); await b.act('spin'); const day = D.dailyQuests(D.dayOf(Date.now())).find((x) => x.m === 'spins'); if (day) await b.act('claimQuest', { id: day.id }); b.close();
    }),
  ]);
  await halt(S);
};

/* ----------------------------------------------------------- 6. seasons */
const seasons = () => check('6. Seasons: Top Flags ranking, countdown, crown and prize pool, and new frontier land', async () => {
  const S = await boot(PORT + 5, 'season', { ADMIN_KEY: 'test-admin-key', FAST_BATTLE: '1' }, { Top: { flag: 'High Flag', tier: 4, xp: 2500 }, Mid: { flag: 'Mid Flag', tier: 2, xp: 300 }, Low: { flag: 'Low Flag' } }), [t, l] = await Promise.all(['Top', 'Low'].map(S.as));
  const top = await l.act('top_flags'), lv = top.rows.map((r) => r.level); assert.deepEqual(lv, [...lv].sort((a, b) => b - a)); const at = (n) => top.rows.findIndex((r) => r.name === n); assert.ok(at('High Flag') < at('Mid Flag') && at('Mid Flag') < at('Low Flag')); assert.ok(top.season.endsAt > Date.now()); assert.ok((await (await fetch(S.url + '/api/flags/top')).json()).rows?.length);
  const pos = at('Low Flag'); await l.no('boss_solo', { boss: D.seasonBossId(top.season.n + 1) }, /Unknown boss/); const r0 = (await l.act('map')).radius, g0 = t.profile.earnedGems, next = () => fetch(S.url + '/api/admin/season', { method: 'POST', headers: { Authorization: 'Bearer test-admin-key' } }); assert.equal((await fetch(S.url + '/api/admin/season', { method: 'POST' })).status, 404); assert.equal((await next()).status, 200);
  const won = await t.wait('season_won'); assert.ok(won.gems > 0); await t.until((p) => p.earnedGems === g0 + won.gems, 'prize gems'); assert.equal(t.profile.flag.crowns, 1); const m = await l.act('map'); assert.ok(m.radius > r0, 'the map grew'); assert.equal(m.season.n, top.season.n + 1); assert.ok(Object.values(m.lairs).includes(m.season.boss)); assert.equal((await l.act('top_flags')).season.last.flag.name, 'High Flag'); await l.act('boss_solo', { boss: m.season.boss }); assert.equal((await l.wait('match_start')).boss, m.season.boss); assert.ok(pos >= 0);
  t.close(); l.close(); await halt(S);
});

/* ------------------------------------------------------ 9. the endless world */
const FAR = [[10000, 0], [-10000, 0], [0, 10000], [0, -10000], [1000000, 0], [-1000000, 0], [0, 1000000], [-1000000, -1000000], [1000000, -1000000], [2 ** 32, 0], [0, -(2 ** 32)], [1e12, -1e12]];
const block = (T, x, y, n = 4) => { const o = []; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) o.push(...T.chunk(Math.floor(x / 16) + i, Math.floor(y / 16) + j).bio); return o; };
const alike = (a, b) => a.filter((v, i) => v === b[i]).length / a.length;
const terrain = async () => {
  await check('9. Terrain: the same seed and coordinates always give the same tiles, in any order, here and in a separate process', async () => {
    const far = [[0, 0], [-7, 3], [3125, -62500], [-62500, 62500], [1e9, -1e9]], sum = (T, list) => { const h = crypto.createHash('sha256'), by = new Map(list.map(([x, y]) => [`${x}:${y}`, T.chunk(x, y)])); for (const [x, y] of far) { const c = by.get(`${x}:${y}`); for (const f of ['bio', 'elev', 'river', 'flow', 'spots']) h.update(Buffer.from(c[f].buffer)); } return h.digest('hex'); };
    const one = sum(new W.World(20270101), far); assert.equal(sum(new W.World(20270101), [...far].reverse()), one, 'the order of looking changes nothing'); assert.notEqual(sum(new W.World(7), far), one);
    assert.equal(one.slice(0, 16), 'fdfba69b45bd0a2c', 'terrain for an existing seed must never change, or saved empires end up in the sea'); // if this must change, raise GEN and move the saves
    const code = `import crypto from 'node:crypto';import { World } from ${JSON.stringify(new URL('../public/shared/worldgen.js', import.meta.url).href)};const T = new World(20270101), h = crypto.createHash('sha256');for (const [x, y] of ${JSON.stringify(far)}) { const c = T.chunk(x, y); for (const f of ['bio', 'elev', 'river', 'flow', 'spots']) h.update(Buffer.from(c[f].buffer)); } console.log(h.digest('hex'));`;
    const p = spawn(process.execPath, ['--input-type=module', '-e', code], { stdio: ['ignore', 'pipe', 'inherit'] }); let out = ''; p.stdout.on('data', (d) => { out += d; }); await new Promise((r) => p.on('close', r)); assert.equal(out.trim(), one);
    // Forget everything and ask again: eviction must not change the land.
    const T = new W.World(5), small = { raws: 120, beds: 60, springs: 60, done: 40 }; for (const k in small) { assert.ok(T[k].max <= 3000); T[k].max = small[k]; } const a = block(T, 400, 400), c = T.chunk(25, 25); for (let i = 0; i < 90; i++) T.chunk(5000 + i, 0); for (const k in small) assert.ok(T[k].size <= small[k], `the ${k} cache stays small`); assert.deepEqual(block(T, 400, 400), a); assert.ok(T.chunk(25, 25) !== c, 'it really was forgotten and grown again');
  });
  await check('9. Terrain: no period. Chunks 10,000, 1,000,000, and billions of tiles away all differ', async () => {
    for (const seed of [1, 42, 1835025280]) { const T = new W.World(seed), from = [[0, 0], [160, -320]]; for (const [x, y] of from) { const here = block(T, x, y); assert.ok(new Set(here).size > 1); for (const [dx, dy] of FAR) { const there = block(T, x + dx, y + dy); assert.ok(alike(here, there) < 0.8, `seed ${seed}: ${x},${y} and +${dx},${dy} are ${alike(here, there)} alike`); } } }
    // Any smaller period would show up as a shifted copy of a long strip, so slide one along 40,000 tiles each way.
    const T = new W.World(42), cut = (f) => Array.from({ length: 260 }, (_, i) => f(i * 3)), E = cut((i) => T.glance(i, 5)), S = cut((i) => T.glance(5, i)), row = Uint8Array.from({ length: 41000 }, (_, x) => T.glance(x, 5)), col = Uint8Array.from({ length: 41000 }, (_, y) => T.glance(5, y)); for (let d = 120; d < 40000; d++) for (const [strip, line] of [[E, row], [S, col]]) { let same = 0; for (let i = 0; i < 260; i++) if (strip[i] === line[d + i * 3]) same++; assert.ok(same < 250, `the land repeats after ${d} tiles`); }
  });
  await check('9. Terrain: no wrap and no edge. Past the old borders lies new land, and neighbours and distances work with negative and huge numbers', async () => {
    const T = new W.World(42); for (const [x, y] of [[383, 60], [-1, 60], [100, 191], [100, -1]]) { const a = block(T, x, y, 6); for (const [dx, dy] of [[384, 0], [-384, 0], [0, 192], [0, -192], [384, 192]]) assert.ok(alike(a, block(T, x + dx, y + dy, 6)) < 0.8, `${x},${y} against ${dx},${dy}`); }
    for (const y of [-400, -200, -1, 0, 191, 192, 400]) { const seen = new Set(Array.from({ length: 1200 }, (_, x) => T.biome(x - 600, y))); assert.ok(seen.size >= 4, `row ${y} is ordinary land, not an ice wall`); }
    for (const k of ['0,0', '0,-1', '-1,-1', '-1,0', '383,50', '-62501,77777', '1000000000000,-999999999999']) { assert.ok(W.isTile(k)); const n = W.neighbors(k); assert.equal(new Set(n).size, 6); for (const q of n) { assert.ok(W.isTile(q) && W.neighbors(q).includes(k), `${q} and ${k} touch both ways`); assert.equal(W.tileDist(k, q), 1); } const [x, y] = W.tileOf(k); assert.equal(W.tileKey(x, y), k); assert.equal(W.around(x, y, 3).length, 37); assert.ok(W.around(x, y, 3).every((q) => W.tileDist(q, [x, y]) <= 3)); }
    assert.equal(W.tileDist('0,0', '384,0'), 384, 'there is no short way round'); assert.equal(W.chunkOf('-1,-1'), '-1:-1'); assert.equal(W.chunkOf('-16,-17'), '-1:-2'); assert.deepEqual(W.parseChunk('-3:12'), [-3, 12]);
    for (const bad of ['', '1', '1,', '1.5,2', '01,2', '-0,1', '1e3,2', '1,2,3', ' 1,2', '99999999999999999,1', '__proto__', 'NaN,1']) assert.ok(!W.isTile(bad), bad);
  });
  await check('9. Terrain: every region has land worth holding, rivers reach water without loops, and far regions have a character of their own', async () => {
    const seen = new Set(), spots = new Set(), mixes = []; let rivers = 0, dens = 0;
    for (const [seed, ox, oy] of [[42, 0, 0], [42, 3125, 0], [42, -62500, 62500], [7, 3125, -9000], [99991, -700, 400], [7, 3125, 0]]) {
      const T = new W.World(seed), n = {}; for (let cy = oy - 7; cy < oy + 7; cy++) for (let cx = ox - 7; cx < ox + 7; cx++) { const c = T.chunk(cx, cy); for (let i = 0; i < 256; i++) {
        const b = W.BIOME_IDS[c.bio[i]], x = cx * 16 + (i % 16), y = cy * 16 + (i >> 4), sp = T.spot(x, y); n[b] = (n[b] || 0) + 1; seen.add(b); if (sp) { spots.add(sp); assert.ok(W.SPOTS[sp].on.includes(b), `${sp} on ${b}`); } if (b === 'ocean' || b === 'snow') assert.ok(!T.claimable(x, y) && !Object.keys(T.yields(x, y)).length);
        if (b === 'ocean') for (const q of W.neighbors(W.tileKey(x, y))) assert.ok(['ocean', 'coast', 'snow'].includes(T.biome(q)), 'every land has a shore');
        if (c.river[i] >= 0) { rivers++; let k = T.river(x, y), s = 0, last = k; while (k) { last = k; k = T.river(k); assert.ok(++s < 200, 'rivers never loop'); } assert.ok(['coast', 'ocean'].includes(T.biome(last)), 'every river reaches water'); } } }
      mixes.push(W.BIOME_IDS.map((b) => (n[b] || 0) / (14 * 14 * 256))); dens += T.lairsIn(ox * 16 - 320, oy * 16 - 320, ox * 16 + 320, oy * 16 + 320).length;
    }
    assert.equal(seen.size, 9); assert.equal(spots.size, 5); assert.ok(rivers > 300); assert.ok(dens > 40, `${dens} wild lairs`); for (let i = 1; i < 3; i++) assert.ok(mixes[0].reduce((a, v, j) => a + Math.abs(v - mixes[i][j]), 0) > 0.15, 'far regions are made of different land');
    const T = new W.World(42); for (const d of T.lairsIn(40000, 40000, 41000, 41000)) { assert.equal(T.lair(d.k), d.boss); assert.ok(D.BOSSES[d.boss] && T.solid(d.k)); } assert.equal(T.lairsIn(-150, -150, 150, 150).length, 0, 'the heartland keeps its named lairs');
    const Y = (b) => W.BIOMES[b].yields; assert.ok(Y('forest').wood && Y('hills').stone && Y('mountain').iron && Y('grass').food && Y('grass').gold && Y('swamp').shards && Y('swamp').wood && Y('desert').gold && Y('desert').stone);
  });
  await check('9. Frontier rings: land opens by distance from the centre, one ring per season, the same in every direction', async () => {
    assert.equal(W.ringAt(0, 0), 1); for (let n = 1; n < 9; n++) { const r = W.openRadius(n); for (let a = 0; a < 24; a++) for (const [d, want] of [[r - 2, n], [r + 2, n + 1]]) { const y = Math.round((Math.sin(a) * d) / W.ROW), x = Math.round(Math.cos(a) * d - 0.5 * (y & 1)); assert.equal(W.ringAt(x, y), want, `${x},${y}`); } assert.equal(W.openRadius(n + 1) - r, W.RING); }
    const T = new W.World(3), k = `${W.HEART + 40},0`; assert.ok(!T.open(k, 1) && T.open(k, 2)); assert.equal(T.info(k).opens, 2); assert.ok(W.ringAt(-50000, 0) > 500 && W.ringAt(1e12, 1e12) > 1e9); let last = 0; for (let x = 0; x < 3000; x += 7) { const n = W.ringAt(-x, 0); assert.ok(n >= last); last = n; }
  });
  await check('9. Panning far from the centre: generation is as fast and as smooth at 1,000,000,000,000 tiles as at home', async () => {
    const T = new W.World(42), pan = (ox, oy) => { const ms = []; let rough = 0, n = 0; for (let i = 0; i < 24; i++) { const t = performance.now(); for (let j = 0; j < 8; j++) T.chunk(ox + i, oy + j); ms.push(performance.now() - t); for (let j = 0; j < 8; j++) { const e = T.chunk(ox + i, oy + j).elev; for (let q = 0; q < 255; q++) { assert.ok(Number.isFinite(e[q])); if ((q & 15) < 15) { rough += Math.abs(e[q] - e[q + 1]); n++; } } } } return { ms: ms.sort((a, b) => a - b)[12] / 8, rough: rough / n }; };
    pan(500, 500); const home = pan(0, 0); for (const [x, y] of [[3125, 3125], [-62500, 62500], [62500000000, -62500000000]]) { const far = pan(x, y); assert.ok(far.ms < Math.max(12, home.ms * 4), `${far.ms.toFixed(2)} ms a chunk at ${x}, ${home.ms.toFixed(2)} at home`); assert.ok(far.rough > home.rough * 0.3 && far.rough < home.rough * 3, `slopes stay natural: ${far.rough} against ${home.rough}`); }
  });
};
const world = async () => {
  const get = async (s, q) => { const r = await fetch(`${s.url}/api/world/${q}`); return [r.status, await r.json()]; }, saved = (s) => JSON.parse(fs.readFileSync(path.join(s.dir, 'db.json'), 'utf8'));
  await check('9. World: db.json stores only claimed tiles, and the server grows the same land as the browser', async () => {
    const s = await boot(PORT + 12, 'world', {}, null), u = await s.fresh('Uma'); await u.act('setup_flag', { name: 'Uma Flag', flag: {} }); const m = await u.act('map'), ai = Object.values(m.empires).filter((e) => e.ai), T = W.worldFor(m.worldSeed); assert.equal(m.gen, W.GEN); assert.ok(ai.length >= 12 && ai.length <= 16, `${ai.length} warlords`);
    const side = (k) => { const [x, y] = W.tileOf(k); return `${x < 0}${y < 0}`; }; assert.equal(new Set(ai.map((e) => side(e.home))).size, 4, 'warlords on every side'); assert.ok(new Set(Object.keys(m.lairs).map(side)).size >= 3); for (const [k, b] of Object.entries(m.lairs)) assert.ok(T.solid(k) && T.open(k, 1), b);
    const inc = u.profile.flag.income, want = {}; for (const k of [u.profile.flag.home, ...u.profile.flag.land]) for (const [r, n] of Object.entries(T.yields(k))) want[r] = (want[r] || 0) + n; for (const [r, n] of Object.entries(want)) assert.ok(Math.abs(inc[r] - n) < 0.11, `income matches the painted ground: ${r}`);
    // Looking at far places must not add anything to the save.
    for (const c of ['62500:62500,-62500:-62500', '-3125:3125', '99999999:-99999999']) assert.equal((await get(s, `chunks?chunks=${c}`))[0], 200);
    u.close(); await halt(s); const db = saved(s); assert.equal(db.worldSeed, m.worldSeed); assert.deepEqual(Object.keys(db.world).sort(), ['creepAt', 'crowns', 'gen', 'lairs', 'season', 'seed', 'terr', 'tiles'], 'no terrain is stored'); const n = Object.keys(db.world.tiles).length; assert.equal(n, Object.keys(m.tiles).length); assert.equal(n, Object.values(m.empires).reduce((a, e) => a + e.tiles, 0), 'every stored tile has an owner'); assert.ok(n > 50 && n < 1000, `${n} tiles saved`); assert.ok(JSON.stringify(db).length < 120000); assert.deepEqual(Object.keys(db.world.terr).sort(), [u.profile.flag.home, ...u.profile.flag.land].sort(), 'records only for player land'); assert.ok(Object.keys(db.world.tiles).every((k) => W.isTile(k) && T.claimable(k) && T.open(k, 1)), 'only open, claimable ground is ever held');
    const s2 = await boot(PORT + 12, 'world'), at = W.chunkOf(u.profile.flag.home), [, again] = await get(s2, `chunks?chunks=${at}`); assert.equal(again.worldSeed, m.worldSeed); assert.equal(again.chunks[at].tiles[u.profile.flag.home], u.profile.flag.id); await halt(s2);
  });
  await check('9. World: the chunk API takes any whole numbers, negative and huge, and never folds them together', async () => {
    const s = await boot(PORT + 13, 'endless'), ask = '-1:4,0:4,24:4,23:4,-5:-9,62500:-62500,123456789012:-987654321098', [c1, a] = await get(s, `chunks?chunks=${ask}`); assert.equal(c1, 200); assert.deepEqual(Object.keys(a.chunks).sort(), ask.split(',').sort()); assert.deepEqual(a.chunks['62500:-62500'], { tiles: {}, lairs: {} });
    const every = []; for (let y = -16; y < 16; y++) for (let x = -16; x < 16; x++) every.push(`${x}:${y}`); const [, full] = await get(s, `chunks?chunks=${every.join(',')}`); assert.equal(Object.keys(full.chunks).length, 1024 > 600 ? 600 : 1024); const [, rest] = await get(s, `chunks?chunks=${every.slice(600).join(',')}`), chunks = { ...full.chunks, ...rest.chunks };
    const z = await s.fresh('Zed'), m = await z.act('map', { lite: true }); assert.ok(!m.tiles); const held = Object.values(chunks).flatMap((c) => Object.values(c.tiles)); for (const e of Object.values(m.empires)) assert.equal(held.filter((id) => id === e.id).length, e.tiles, e.name); assert.equal(Object.values(chunks).flatMap((c) => Object.keys(c.lairs)).length, Object.keys(m.lairs).length); for (const [k, c] of Object.entries(chunks)) for (const t of Object.keys(c.tiles)) assert.equal(W.chunkOf(t), k);
    assert.deepEqual((await z.act('map_chunks', { chunks: '-1:4' })).chunks, { '-1:4': a.chunks['-1:4'] }); for (const bad of ['x', '1.5:2', '1:', '', '1:2:3', '__proto__', '1e9:2', '99999999999999999:1']) assert.equal((await get(s, `chunks?chunks=${bad}`))[0], 400, bad); z.close(); await halt(s);
  });
  await check('9. World: homes spread outward as the world fills up, Flag search finds coordinates, and disc-map saves move over', async () => {
    const s = await boot(PORT + 14, 'spawn', { ADMIN_KEY: 'test-admin-key' }, { Vera: { flag: 'Old Banner', land: 5, tier: 2 }, Walt: { flag: 'Older Banner' } }), v = await s.as('Vera'), ps = []; const homes = []; for (let i = 0; i < 72; i += 12) { const some = await Promise.all(Array.from({ length: 12 }, (_, j) => s.fresh(`New ${i + j}`))); ps.push(...some); homes.push(...(await Promise.all(some.map((p) => p.act('setup_globe'))))); } const T = W.worldFor((await v.act('map', { lite: true })).worldSeed);
    for (const h of homes) { assert.ok(W.isTile(h.home) && T.solid(h.home) && T.open(h.home, 1), `${h.home} is ${T.biome(h.home)}`); assert.equal(h.terrain, T.biome(h.home)); } assert.equal(new Set(homes.map((h) => h.home)).size, 72); for (let i = 0; i < 72; i++) for (let j = 0; j < i; j++) assert.ok(W.tileDist(homes[i].home, homes[j].home) >= 4, 'room between neighbours');
    const mean = (l) => l.reduce((a, h) => a + W.fromCentre(...W.tileOf(h.home)), 0) / l.length; assert.ok(mean(homes.slice(0, 24)) < mean(homes.slice(48)), `the first live nearer the centre: ${mean(homes.slice(0, 24))} against ${mean(homes.slice(48))}`); assert.ok(Math.max(...homes.slice(0, 12).map((h) => W.fromCentre(h.x, h.y))) < 140, 'the first players are neighbours');
    const f = v.profile.flag; assert.equal(f.tiles, 6, 'the old empire keeps its size'); assert.equal(JSON.parse(fs.readFileSync(path.join(s.dir, 'db.before-infinite.json'), 'utf8')).world.radius, 9, 'the old save is kept'); assert.equal(f.tier, 2); assert.equal(v.profile.homeTile, f.home); for (const k of [f.home, ...f.land]) assert.ok(W.isTile(k) && T.claimable(k)); assert.ok(T.solid(f.home));
    await ps[0].act('setup_flag', { name: 'Pearl Comet', flag: {} }); const [hit] = (await v.act('flag_search', { q: 'pearl' })).list; assert.equal(hit.name, 'Pearl Comet'); assert.equal(`${hit.x},${hit.y}`, homes[0].home); assert.equal((await v.act('flag_search', { q: 'MERIDIAN' })).list[0].id, 'w_last'); assert.deepEqual((await v.act('flag_search', { q: 'old' })).list.slice(0, 2).map((e) => e.name), ['Old Banner', 'Older Banner'], 'best matches first'); assert.deepEqual((await v.act('flag_search', { q: 'zzz' })).list, []); assert.equal((await get(s, 'search?q=old%20banner'))[1].list[0].home, f.home);
    for (const n of [2, 3]) { const r0 = (await v.act('map', { lite: true })).radius; v.mark(); await fetch(`${s.url}/api/admin/season`, { method: 'POST', headers: { Authorization: 'Bearer test-admin-key' } }); const m = await v.act('map', { lite: true }), den = Object.entries(m.lairs).find(([, b]) => b === m.season.boss)[0]; assert.equal(m.season.n, n); assert.equal(m.radius, r0 + W.RING, 'one more ring is open'); assert.equal(W.ringAt(...W.tileOf(den)), n, 'the new tyrant rules the new ring'); assert.ok(v.log.some((x) => x.t === 'map_dirty' && x.chunks.includes(W.chunkOf(den)))); }
    for (const c of [v, ...ps]) c.close(); await halt(s);
  });
  await check('9. Migration: a globe save keeps every empire, tile, level, name, garrison, and good, close to where it lay', async () => {
    const people = { Ivy: { flag: 'Ivy Land', land: 6, tier: 3, army: { vowblade: 40 } }, Joe: { flag: 'Joe Land', land: 4 } }, seeded = seedDB(people, { worldSeed: 1835025280, globe: true }), old = new G.World(1835025280), db = seeded.db, dir = path.join(TMP, 'globe'), now = Date.now();
    // A warlord whose land crosses the old seam, far-flung land, a player who has a home but no Flag yet, and every named lair.
    const give = (id, home, n) => { const t = [home]; for (const k of t) for (const q of G.neighbors(k)) if (t.length < n && !t.includes(q) && old.claimable(q) && !db.world.tiles[q]) t.push(q); for (const k of t) db.world.tiles[k] = id; return t; }, near0 = []; for (let y = 30; y < 160; y++) for (const x of [0, 383]) if (old.solid(x, y) && old.biome(x, y) !== 'mountain') near0.push(`${x},${y}`); const seam = near0.find((k) => { const t = [k]; for (const q of t) for (const r of G.neighbors(q)) if (t.length < 24 && !t.includes(r) && old.claimable(r)) t.push(r); return t.length === 24 && t.some((q) => +q.split(',')[0] < 5) && t.some((q) => +q.split(',')[0] > 378); });
    assert.ok(seam); db.empires.w_ashen = { ...structuredClone(db.empires.e_joe), id: 'w_ashen', name: 'Ashen Concord', owner: null, ai: true, members: [], home: seam }; give('w_ashen', seam, 24);
    const lone = Array.from({ length: 384 }, (_, x) => `${x},60`).find((k) => old.solid(k) && !db.world.tiles[k] && G.tileDist(k, db.empires.e_ivy.home) > 60); db.world.tiles[lone] = 'e_ivy'; const spare = Array.from({ length: 384 }, (_, x) => `${x},120`).find((k) => old.solid(k) && old.biome(k) !== 'mountain' && !db.world.tiles[k]); db.world.tiles[spare] = 'reserved'; db.players.p_new = { ...structuredClone(db.players.p_joe), pid: 'p_new', name: 'New', setup: false, own: null, empire: null, homeTile: spare, tokenHash: 'x' };
    db.world.lairs = { '40,60': 'grubnok', '100,70': 'vesska', '200,90': 'kaelvhorr', '260,100': 'madrigal', '300,120': 'oruvaal', '350,90': 'season1', '30,150': 'season2' }; db.world.season = { n: 2, startsAt: now, endsAt: now + 9e8, battles: 3 }; db.world.terr = {};
    const mine = Object.keys(db.world.tiles).filter((k) => db.world.tiles[k] === 'e_ivy'), deep = mine.find((k) => k !== db.empires.e_ivy.home); for (const [k, id] of Object.entries(db.world.tiles)) if (/^e_/.test(id)) db.world.terr[k] = { lvl: 1, name: null, at: now, store: {}, build: null, g: {} }; Object.assign(db.world.terr[deep], { lvl: 7, name: 'Lantern Ford', store: { wood: 55.5 }, g: { p_ivy: { vowblade: 9 } }, build: { to: 8, at: now, until: now + 9e7 } });
    fs.mkdirSync(dir, { recursive: true }); const raw = JSON.stringify(db); fs.writeFileSync(path.join(dir, 'db.json'), raw); const s = await boot(PORT + 28, 'globe', { ADMIN_KEY: 'test-admin-key' }), ivy = await new Client('Ivy').open(PORT + 28, { token: seeded.tokens.Ivy }), m = await ivy.act('map'), T = W.worldFor(m.worldSeed), count = (t, id) => Object.values(t).filter((x) => x === id).length;
    assert.equal(fs.readFileSync(path.join(dir, 'db.before-infinite.json'), 'utf8'), raw, 'an exact copy of the old save is kept'); assert.equal(m.worldSeed, 1835025280);
    for (const id of ['e_ivy', 'e_joe']) assert.equal(m.empires[id].tiles, count(db.world.tiles, id), id); assert.ok(m.empires.w_ashen.tiles >= 24);
    for (const id of ['e_ivy', 'e_joe', 'w_ashen']) { const [x, y] = db.empires[id].home.split(',').map(Number); assert.ok(W.tileDist([x - 192, y - 96], m.empires[id].home) <= 25, `${id} stays near its old place`); } for (const [k] of Object.entries(m.tiles)) assert.ok(W.isTile(k) && T.claimable(k) && T.open(k, 2), k);
    const ash = Object.keys(m.tiles).filter((k) => m.tiles[k] === 'w_ashen'); assert.ok(ash.every((k) => W.tileDist(k, m.empires.w_ashen.home) < 30), 'land across the old seam stays in one piece');
    const list = (await ivy.act('territories')).list, ford = list.find((t) => t.name === 'Lantern Ford'); assert.equal(list.length, mine.length); assert.deepEqual([ford.level, ford.soldiers, ford.mine, ford.build.to], [7, 9, { vowblade: 9 }, 8]); assert.ok(ford.store.wood >= 55); assert.equal(list.filter((t) => t.level === 1 || t.home).length, mine.length - 1); assert.equal(ivy.profile.army.vowblade, 40); assert.match(JSON.stringify(ivy.profile.flag.log), /endless/);
    assert.deepEqual(Object.values(m.lairs).sort(), ['grubnok', 'kaelvhorr', 'madrigal', 'oruvaal', 'season1', 'season2', 'vesska']); const den = Object.entries(m.lairs).find(([, b]) => b === 'season2')[0]; assert.equal(W.ringAt(...W.tileOf(den)), 2);
    ivy.close(); await halt(s); const after = saved(s), fresh = after.players.p_new.homeTile; assert.equal(after.world.tiles[fresh], 'reserved'); assert.ok(T.solid(fresh)); for (const e of Object.values(after.empires)) assert.equal(after.world.tiles[e.home], e.id); for (const id of ['p_ivy', 'p_joe']) assert.equal(after.players[id].homeTile, after.empires[after.players[id].own].home);
    const s2 = await boot(PORT + 28, 'globe'); await halt(s2); assert.deepEqual(saved(s2).world.tiles, after.world.tiles, 'a second start moves nothing');
  });
};

/* -------------------------------------------------------------- 7. chat */
const filter = () => check('7. Word filter: disguised words become ####, innocent words are left alone', async () => {
  loadWords(fs.readFileSync(path.join(ROOT, 'server/blocked-words.default.txt'), 'utf8'));
  for (const w of ['f*ck', 'sh1t', 'b!tch', 'fucking', 'nudes', 'FUCK', 'f**k', 'f*cking', 'fuuuck', 'motherf*cker', 'p0rn', '$ex', 'r@pe', 'c0ck', 'd1cks', 'pu$$y', 'pussies', 'wh0res', 'h03', 'shitty', 'bullshit', 'raped', 'raping', 'cumming', 'sluts', 'boob', 'n!gg3r', '*shit*', '@dick']) { assert.equal(censor(w), '####', w); assert.equal(censor(`oh ${w}!`).slice(0, 7), 'oh ####', w); assert.ok(nameBlocked(w), w); }
  for (const w of ['class', 'assassin', 'Scunthorpe', 'hoedown', 'grapes', 'document', 'titans', 'cocktail', 'peacock', 'dickens', 'Essex', 'snaked', 'thorny', 'rapper', 'rapping', 'therapist', 'cumin', 'cocky', 'cocker', 'shiitake', 'Yamashita', 'snigger', 'pussycat', 'duck', 'shoe', 'scum', 'sextant', 'Niger', 'penistone', '7175', '*hello*', 'who\'re']) { assert.equal(censor(w), w, w); assert.ok(!nameBlocked(w), w); }
  assert.ok(nameBlocked('S h i t')); assert.ok(!nameBlocked('Class Hit')); assert.equal(censor('5*5 is 25, nice!'), '5*5 is 25, nice!');
});
const chat = () => check('7. Chat: three channels with flags, #### filter, rate limit, block, and reports', async () => {
  const S = await boot(PORT + 6, 'chat', { FAST_BATTLE: '1' }, { Una: { gold: 500, flag: 'Una Flag' }, Vic: { flag: 'Vic Flag' }, Wes: { flag: 'Wes Flag' } }), [u, v, w] = await Promise.all(['Una', 'Vic', 'Wes'].map(S.as)), heard = (c, text) => c.wait((m) => m.t === 'chat' && m.msg.text === text, `"${text}"`), not = (c, text) => assert.ok(!c.log.some((m) => m.t === 'chat' && m.msg.text === text), `${c.name} should not see "${text}"`);
  assert.equal(fs.readFileSync(path.join(S.dir, 'blocked-words.txt'), 'utf8').trim().split('\n').join(' '), 'fuck shit whore nigger nigga bitch cunt sex sexy porn nude nudes naked dick cock penis pussy vagina boobs tits horny rape cum slut hoe');
  await u.act('chat', { ch: 'global', text: 'hello sh1t world' }); const m = await heard(v, 'hello #### world'); assert.equal(m.msg.name, 'Una'); assert.equal(m.msg.flag.name, 'Una Flag'); assert.ok(m.msg.at); await u.no('chat', { ch: 'match', text: 'x' }, /battle/); await u.no('chat', { ch: 'alliance', text: 'x' }, /Join/);
  const { id } = await u.act('al_create', { name: 'Chatters', tag: 'CHAT', emblem: 'star' }); await v.act('al_join', { id }); await u.act('chat', { ch: 'alliance', text: 'allies only' }); await heard(v, 'allies only'); not(w, 'allies only');
  const q = { mode: '1v1', wager: { type: 'friendly' } }; await u.act('queue', q); await w.act('queue', q); await w.wait('match_start'); await w.act('chat', { ch: 'match', text: 'good luck' }); await heard(u, 'good luck'); not(v, 'good luck');
  assert.equal(m.msg.filtered, true); await v.no('chat_report', { id: m.msg.id, reason: 'Rude' }, /^Error: That was already filtered\.$/); assert.ok(!fs.existsSync(path.join(S.dir, 'reports.json')), 'a filtered message leaves no report');
  await u.act('chat', { ch: 'global', text: 'you play badly' }); const r = await heard(v, 'you play badly'); assert.equal(r.msg.filtered, false); await v.act('chat_report', { id: r.msg.id, reason: 'Rude' }); assert.match(reports(S), /you play badly/); await v.no('chat_report', { id: m.msg.id }, /already filtered/); assert.equal(JSON.parse(reports(S)).length, 1); assert.ok(!JSON.stringify([...v.log, reports(S)]).includes('sh1t'), 'raw text is never exposed');
  await v.act('chat_block', { pid: u.profile.pid }); await u.act('chat', { ch: 'global', text: 'after block' }); await heard(w, 'after block'); not(v, 'after block'); await v.act('chat_block', { pid: u.profile.pid, on: false }); await v.until((p) => !p.blocked.length, 'unblocked');
  let sent = 0; for (let i = 0; i < 6; i++) try { await v.act('chat', { ch: 'global', text: `spam ${i}` }); sent++; } catch (e) { assert.match(e.message, /Slow down/); } assert.equal(sent, 5); for (const c of [u, v, w]) c.close(); await halt(S);
});

/* ------------------------------------------- 8. shop, saves, payments */
const shop = () => check('8. Shop: packs, skins, supplies, and spins charge bought gems first and never mix the two kinds', async () => {
  const S = await boot(PORT + 7, 'shop', {}, { Ida: { earnedGems: 200, boughtGems: 400, gold: 5000, shards: 300, flag: 'Ida Flag' }, Broke: { flag: 'Broke Flag' } }), [a, b] = await Promise.all(['Ida', 'Broke'].map(S.as)), bal = () => [a.profile.earnedGems, a.profile.boughtGems];
  const r = await a.act('buyPack', { pack: 'basic' }); assert.equal(r.cards.length, 3); assert.deepEqual(bal(), [200, 350]); for (const c of r.cards) assert.ok(c.isNew ? a.profile.units[c.unit] : c.shards > 0 && c.gold > 0); await a.act('buySkin', { skin: 'sk_vow_gilded' }); assert.equal(a.profile.earnedGems, 200); assert.ok(a.profile.skins.includes('sk_vow_gilded')); await a.act('equipSkin', { skin: 'sk_vow_gilded' }); assert.equal(a.profile.equip.vowblade, 'sk_vow_gilded');
  const w0 = a.profile.mats.wood; await a.act('buyItem', { item: 'mat_wood' }); assert.ok(a.profile.mats.wood > w0);
  const gBefore = a.profile.gold, bgBefore = a.profile.boughtGems; const bgRes = await a.act('buyGold', { bundle: 'gold_s' }); assert.equal(bgRes.gold, 1000); assert.equal(a.profile.gold, gBefore + 1000); assert.equal(a.profile.boughtGems, bgBefore - 100, 'bought gems spent first for Gold'); assert.equal(a.profile.earnedGems, 200, 'earned gems untouched'); await b.no('buyGold', { bundle: 'gold_s' }, /more Gems/); await a.no('buyGold', { bundle: 'nope' }, /Unknown/);
  const sp = await a.act('spin'); assert.ok(D.WHEEL[sp.index]); await b.act('spin'); await b.no('buyPack', { pack: 'legendary' }, /more Gems/); await b.no('equipSkin', { skin: 'sk_root_autumn' }, /do not own/); const up = await a.act('upgradeUnit', { unit: 'vowblade' }); assert.ok(up.after.hp > up.before.hp && up.after.dmg > up.before.dmg); await a.no('setDeck', { deck: ['vowblade', 'reedbow', 'gatewarden', 'thistle', 'emberacolyte', 'oruvaal'] }, /locked/); await a.no('constructor', {}, /Unknown/); assert.ok((await a.act('leaderboard')).rows.some((x) => x.pid === a.profile.pid)); a.close(); b.close(); await halt(S);
});
const stripe = () => check('8. Stripe webhook: only a signed, paid event adds gems, once, as bought gems', async () => {
  const secret = 'whsec_test', s = await boot(PORT + 8, 'stripe', { STRIPE_SECRET_KEY: 'sk_test_dummy', STRIPE_WEBHOOK_SECRET: secret }), a = await s.fresh('Nora'), g0 = a.profile.earnedGems; assert.equal((await (await fetch(s.url + '/api/stripe/status')).json()).enabled, true);
  const ev = (o = {}) => JSON.stringify({ type: 'checkout.session.completed', data: { object: { id: 'cs_1', payment_status: 'paid', metadata: { pid: a.profile.pid, bundle: 'pouch', gems: '200' }, ...o } } }), post = (body, key = secret, t = Math.floor(Date.now() / 1000)) => fetch(s.url + '/api/stripe/webhook', { method: 'POST', body, headers: { 'stripe-signature': `t=${t},v1=${crypto.createHmac('sha256', key).update(`${t}.${body}`).digest('hex')}` } });
  assert.equal((await post(ev(), 'wrong')).status, 400); assert.equal((await post(ev(), secret, 1000)).status, 400); assert.equal((await post(ev({ id: 'cs_0', payment_status: 'unpaid' }))).status, 200); await sleep(100); assert.equal(a.profile.boughtGems, 0); assert.equal((await post(ev())).status, 200); assert.equal((await post(ev())).status, 200); await a.wait('gems_bought'); await sleep(100); assert.deepEqual([a.profile.earnedGems, a.profile.boughtGems], [g0, 200]); a.close(); await halt(s);
});
const saves = () => check('Saves: rejoin mid-battle, stakes refunded after a restart, signed restore after a wiped disk, forged saves ignored', async () => {
  const env = { SAVE_SECRET: 'fixed-for-test' }, s1 = await boot(PORT + 9, 'save', env, { Mara: { flag: 'Mara Flag', earnedGems: 90, boughtGems: 70, tier: 2, xp: 200 } }), a = await s1.as('Mara'); await a.act('queue', { mode: '1v1', wager: { type: 'gems', amount: 50 } }); await a.act('queue_now'); const room = (await a.wait('match_start')).room; await a.until((p) => p.earnedGems === 40, 'stake held'); a.close(); await sleep(150);
  const b = await s1.as('Mara'); assert.equal((await b.wait('match_start')).room, room, 'same battle'); b.close(); await halt(s1); const s2 = await boot(PORT + 9, 'save', env), tok = b.token || a.token; const c = await new Client('Mara').open(PORT + 9, { token: tok }); assert.equal(c.profile.earnedGems, 90, 'stake refunded'); await c.act('spin'); await sleep(100); const save = c.save, p0 = c.profile; c.close(); await halt(s2);
  const s3 = await boot(PORT + 9, 'save-wiped', env), d = await new Client('Mara').open(PORT + 9, { token: tok, save }); assert.equal(d.profile.pid, p0.pid); assert.equal(d.profile.flag.name, 'Mara Flag'); assert.equal(d.profile.flag.tier, 2); assert.equal(d.profile.boughtGems, p0.boughtGems); d.close(); const [body, sig] = save.split('.'), forged = JSON.parse(Buffer.from(body, 'base64url')); forged.pid = 'p_forged'; forged.earnedGems = 999999; const x = await new Client('Cheat').open(PORT + 9, { token: 'Z'.repeat(32), save: `${Buffer.from(JSON.stringify(forged)).toString('base64url')}.${sig}` }); assert.ok(x.profile.earnedGems < 1000 && !x.profile.setup); x.close(); await halt(s3);
});
const migrate = () => check('Saves: a version 1 player keeps soldiers, skins, and gems, and is asked to raise a flag', async () => {
  const dir = path.join(TMP, 'v1'), token = crypto.randomBytes(24).toString('base64url'); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'db.json'), JSON.stringify({ v: 1, secret: 'a'.repeat(64), players: { p_old: { pid: 'p_old', tokenHash: crypto.createHash('sha256').update(token).digest('hex'), name: 'Oldtimer', created: 1, seen: 1, gold: 900, gems: 350, shards: 40, units: Object.fromEntries([...D.STARTERS, 'duskblade'].map((u) => [u, { lvl: 3 }])), army: { vowblade: 44 }, deck: D.STARTERS.slice(0, 6), fac: { barracks: 2, forge: 1, spire: 1, walls: 1 }, skins: ['sk_vow_gilded'], equip: {}, castles: ['oathkeep'], castle: 'oathkeep', stats: { wins: 3 }, daily: { day: 0, stats: {}, claimed: [] }, story: [], spin: { day: 0, extra: 0 }, boosts: { recruits: 0, gold: 0 }, bosses: {}, alliance: null, bestArmy: 44, wins: 3, losses: 1 } }, alliances: {}, payments: { cs_9: { pid: 'p_old', gems: 200 } }, pendingGems: {} }));
  const s = await boot(PORT + 10, 'v1'), a = await new Client('Old').open(PORT + 10, { token }); assert.equal(a.profile.pid, 'p_old'); assert.deepEqual([a.profile.earnedGems, a.profile.boughtGems], [150, 200]); assert.equal(a.profile.units.duskblade.lvl, 3); assert.ok(!a.profile.setup); await a.act('setup_globe'); await a.act('setup_flag', { name: 'Old Guard', flag: {} }); await a.until((p) => p.flag?.name === 'Old Guard' && p.armySize === 44 + 7, 'flag raised, and each of the 7 other unlocked soldiers now counts as one real soldier'); a.close(); await halt(s);
});
const timing = () => check('Timing: AI steps in after 25 seconds, and an idle turn ends by itself', async () => {
  const s = await boot(PORT + 11, 'timing', { TURN_SECONDS: '2' }, { Odo: { earnedGems: 200, flag: 'Odo Flag' }, Pim: { flag: 'Pim Flag' } }), [o, p] = await Promise.all(['Odo', 'Pim'].map(s.as)), t = Date.now(); await o.act('queue', { mode: '1v1', wager: { type: 'gems', amount: 100 } }); await p.act('practice', { mode: '1v1', difficulty: 'easy' }); const first = await p.myTurn(1); assert.equal(first.total, 2000); const t1 = Date.now(), late = await p.wait('resolve'); assert.ok(Date.now() - t1 > 1500); assert.deepEqual([late.by, late.act], [0, 'timeout'], 'the clock passes for an idle player'); assert.equal(late.st.turn, 1); assert.equal((await p.myTurn(2)).round, 2, 'and the battle goes on'); const m = await o.wait('match_start', 'AI fallback', 30000), took = Date.now() - t; assert.ok(took > 23500 && took < 28500, `took ${took}ms`); assert.ok(m.players[1].ai); assert.equal(m.stake.amount, D.AI_STAKE_CAP.gems, 'AI stakes are capped'); o.close(); p.close(); await halt(s);
});

/* -------------------------------------------- 10. allied empires */
const allies = async () => {
  let S = await boot(PORT + 15, 'allies', { FAST_BATTLE: '1' }, { Anna: { ...strong, flag: 'Anna Realm', mats: mats(600), land: 3 }, Bert: { ...strong, flag: 'Bert Realm', xp: 900, mats: mats(600) }, Cole: { flag: 'Cole Realm' } });
  S = await linkBorders(S, PORT + 15, 'allies', { FAST_BATTLE: '1' }, [['e_anna', 'w_ashen'], ['e_anna', 'w_tide']]);
  const [a, b, c] = await Promise.all(['Anna', 'Bert', 'Cole'].map(S.as)), box = (x) => x.profile.inbox[0], has = (x, id) => x.profile.allies.some((e) => e.id === id);
  await check('10. Allies: a request notifies the owner, lands in their inbox, and can be declined or accepted', async () => {
    await a.no('ally_request', { id: 'e_anna' }, /own Flag/); await a.no('ally_request', { id: 'nope' }, /no longer exists/); const r = await a.act('ally_request', { id: 'e_bert' }); assert.equal(r.status, 'pending'); const live = await b.wait('ally_request'); assert.equal(live.from, 'Anna Realm'); await b.until((p) => p.inbox.length === 1, 'inbox entry'); assert.ok(box(b).unread && !box(b).out && box(b).status === 'pending' && box(b).flag.name === 'Anna Realm'); assert.ok(a.profile.inbox[0].out);
    await a.no('ally_request', { id: 'e_bert' }, /waiting/); await c.no('ally_answer', { id: r.id, yes: true }, /not sent to you/); await a.no('ally_answer', { id: r.id, yes: true }, /not sent to you/); assert.ok(!has(a, 'e_bert'), 'asking is not enough'); await b.act('ally_answer', { id: r.id, yes: false }); assert.equal((await a.wait('ally_reply')).yes, false); await a.until((p) => p.inbox[0].status === 'declined' && p.inbox[0].unread, 'declined'); assert.ok(!has(a, 'e_bert') && !has(b, 'e_anna'));
    await a.act('inbox_read'); await a.until((p) => !p.inbox[0].unread, 'read'); await b.no('ally_answer', { id: r.id, yes: true }, /already answered/); await a.no('ally_request', { id: 'e_bert' }, /declined recently/); const q = await b.act('ally_request', { id: 'e_anna' }); await a.wait('ally_request'); await a.act('ally_answer', { id: q.id, yes: true }); await Promise.all([a.until((p) => p.allies[0]?.id === 'e_bert', 'allied'), b.until((p) => p.allies[0]?.id === 'e_anna', 'allied')]); await a.no('ally_request', { id: 'e_bert' }, /already your ally/);
    await a.no('war_declare', { target: 'e_bert', wager: { type: 'mats', mat: 'stone', amount: 25 } }, /allied with this empire/); const w = await c.act('ally_request', { id: 'e_bert' }); await c.act('ally_cancel', { id: w.id }); await b.no('ally_answer', { id: w.id, yes: true }, /already answered/);
  });
  await check('10. Allies: AI empires answer at once from level and history, and talk back in Global chat', async () => {
    const yes = await a.act('ally_request', { id: 'w_bramble' }); assert.equal(yes.status, 'accepted'); assert.ok(yes.reply.length > 5); const no = await a.act('ally_request', { id: 'w_last' }); assert.equal(no.status, 'declined'); assert.ok(no.reply.length > 5); await a.until((p) => p.allies.some((e) => e.id === 'w_bramble') && !p.allies.some((e) => e.id === 'w_last'), 'AI ally'); assert.equal(a.profile.inbox.find((r) => r.id === no.id).reply, no.reply); await a.no('ally_request', { id: 'w_last' }, /declined recently/);
    const s = (o) => D.allyScore({ mine: 3, theirs: 3, ...o }); assert.ok(s({}) >= D.ALLY_ACCEPT && s({ wars: 1 }) < D.ALLY_ACCEPT && s({ broken: 1 }) < D.ALLY_ACCEPT && s({ theirs: 9 }) < D.ALLY_ACCEPT); await c.act('chat', { ch: 'global', text: '@Bramble Throne greetings' }); const m = await c.wait((x) => x.t === 'chat' && x.msg.pid === 'w_bramble', 'warlord reply'); assert.match(m.msg.text, /^@Cole /);
  });
  await check('10. Allies: they reinforce wars and boss raids, and hear calls for help', async () => {
    a.mark(); b.mark(); await a.act('boss_solo', { boss: 'grubnok' }); a.play({ stopWhen: (m) => m.round >= 3 }).catch(() => {}); const h = await a.wait('help', 'boss reinforcement'); assert.equal(h.team, 0); assert.equal(h.from, 'Bert'); await a.wait('match_end'); await sleep(60);
    a.mark(); await a.act('war_declare', { target: 'w_ashen', wager: { type: 'mats', mat: 'wood', amount: 25 } }); a.play({ passive: true, stopWhen: (m) => m.round >= 3 }).catch(() => {}); assert.equal((await a.wait('help', 'war reinforcement')).from, 'Bert'); await a.wait('match_end'); await sleep(60);
    a.mark(); b.mark(); c.mark(); await a.act('queue', { mode: 'boss', boss: 'grubnok' }); assert.equal((await b.wait('raid_call')).from, 'Anna'); await b.act('queue', { mode: 'boss', boss: 'grubnok' }); const [x, y] = await Promise.all([a, b].map((p) => p.wait('match_start'))); assert.equal(x.room, y.room); await a.act('surrender'); await b.act('surrender'); await sleep(80);
    a.mark(); b.mark(); await a.act('war_declare', { target: 'w_tide', wager: { type: 'mats', mat: 'wood', amount: 25 }, rally: true }); const call = await b.wait('war_call'); assert.equal(call.side, 0); await b.act('war_join', { id: call.id }); const [p, q] = await Promise.all([a, b].map((z) => z.wait('match_start'))); assert.equal(p.room, q.room); assert.equal(q.team, 0); assert.ok(!c.log.some((m) => ['war_call', 'raid_call'].includes(m.t)), 'strangers hear nothing'); await b.act('surrender'); await a.act('surrender'); await sleep(80);
  });
  await check('10. Allies: pacts and requests are saved, survive a restart, and can be ended', async () => {
    const r = await c.act('ally_request', { id: 'e_anna' }); for (const x of [a, b, c]) x.close(); await halt(S); const db = JSON.parse(fs.readFileSync(path.join(S.dir, 'db.json'), 'utf8')); assert.equal(db.allyRequests[r.id].status, 'pending'); assert.ok(db.empires.e_anna.allies.includes('e_bert') && db.empires.e_bert.allies.includes('e_anna'));
    const S2 = await boot(PORT + 15, 'allies'), a2 = await new Client('Anna').open(PORT + 15, { token: a.token }), b2 = await new Client('Bert').open(PORT + 15, { token: b.token }); assert.equal(a2.profile.allies.length, 2); assert.equal(a2.profile.inbox[0].id, r.id); await a2.act('ally_break', { id: 'e_bert' }); await b2.wait('ally_ended'); await b2.until((p) => !p.allies.length, 'pact over'); await a2.act('ally_break', { id: 'w_bramble' }); await a2.until((p) => !p.allies.length, 'no allies'); assert.equal((await a2.act('ally_request', { id: 'w_bramble' })).status, 'declined', 'a broken oath is remembered'); await a2.no('ally_break', { id: 'w_bramble' }, /not your ally/); a2.close(); b2.close(); await halt(S2);
  });
};

/* ------------------------------------------------- 11. dev tools */
const dev = async () => {
  const KEY = crypto.randomBytes(32).toString('hex'), S = await boot(PORT + 16, 'dev', { ADMIN_KEY: 'test-admin-key', FAST_BATTLE: '1' }, { Owner: { flag: 'Owner Realm', gold: 100, earnedGems: 10, xp: 5000 }, Fair: { flag: 'Fair Realm', xp: 300 }, Later: { flag: 'Later Realm', xp: 9000 } });
  const tunnel = { host: 'some-words.trycloudflare.com', 'cf-connecting-ip': '203.0.113.9', 'cf-ray': 'abc', 'x-forwarded-for': '203.0.113.9', 'x-forwarded-proto': 'https' }, TOOLS = [['dev_fill', { what: 'all' }], ['dev_infinite', { on: true }], ['dev_fort', {}], ['dev_unlock_all', {}]];
  await check('11. Dev tools: refused through the tunnel, a forged address, or another website, until the admin key is given', async () => {
    for (const h of [tunnel, { ...tunnel, host: `localhost:${PORT + 16}` }, { host: 'some-words.trycloudflare.com' }, { 'x-forwarded-for': '127.0.0.1' }, { origin: 'https://evil.example' }]) { const o = await S.as('Owner', h); assert.equal((await o.act('dev_status')).open, false); for (const [t, q] of TOOLS) await o.no(t, q, /locked/); o.close(); await sleep(30); }
    const o = await S.as('Owner', tunnel); await o.no('dev_unlock', { key: KEY }, /not right/); fs.writeFileSync(path.join(S.dir, 'admin_key.txt'), `${KEY}\n`); for (const bad of ['', KEY.slice(1), `${KEY}x`, { length: 64 }]) await o.no('dev_unlock', { key: bad }, /not right/); await o.no('dev_unlock', { key: KEY }, /Too many/); assert.equal(o.profile.gold, 100); assert.ok(!o.profile.devMode); o.close();
    const f = await S.as('Fair', tunnel); assert.equal((await f.act('dev_unlock', { key: KEY })).open, true); assert.ok(!f.log.some((m) => JSON.stringify(m).includes(KEY)), 'the key is never sent back'); f.close(); await sleep(30); const again = await S.as('Fair', tunnel); await again.no('dev_fort', {}, /locked/); again.close(); assert.ok(!f.profile.devMode, 'unlocking alone changes nothing');
  });
  await check('11. Dev tools: localhost opens them, and infinite mode never runs down', async () => {
    const o = await S.as('Owner', { origin: `http://127.0.0.1:${PORT + 16}` }); assert.deepEqual(await o.act('dev_status'), { open: true, local: true, devMode: false, infinite: false }); await o.act('dev_fill', { what: 'gold' }); await o.until((p) => p.gold === D.DEV_AMOUNT && p.earnedGems === 10 && p.devMode, 'gold only'); const g = D.DEV_AMOUNT; await o.act('buyItem', { item: 'shard_s' }); assert.equal(o.profile.gold, g - 260, 'filling alone still spends');
    await o.act('dev_infinite', { on: true }); const all = (p) => [p.earnedGems, p.gold, p.shards, ...D.MATS.map((m) => p.mats[m])]; await o.until((p) => all(p).every((n) => n === g), 'all filled'); await o.act('buySkin', { skin: 'sk_vow_gilded' }); await o.act('buySpin'); await o.act('buySlot'); await o.act('upgradeUnit', { unit: 'vowblade' }); await o.act('upgradeFacility', { fac: 'forge' }); await o.act('flag_give', { what: 'wood', n: 500 }); await o.act('al_create', { name: 'Dev Circle', tag: 'DEV', emblem: 'star' }); await o.act('buyPack', { pack: 'basic' }); assert.ok(all(o.profile).every((n) => n >= g), all(o.profile).join());
    await o.act('dev_fort'); await o.until((p) => p.flag.tier === 10 && p.flag.base.fort === D.MAX_FORT_LEVEL && p.bestFort === D.MAX_FORT_LEVEL && !p.flag.base.destroyed, 'max fort'); await o.act('dev_unlock_all'); await o.until((p) => D.ROSTER.every((id) => p.units[id]) && p.skins.length === Object.keys(D.SKINS).length && p.castles.length === Object.keys(D.CASTLES).length, 'all unlocked'); assert.equal(o.profile.units.vowblade.lvl, 2, 'levels are kept');
    await o.act('practice', { mode: '1v1', difficulty: 'easy' }); await o.myTurn(); await o.act('craft', { kind: 'cannon', c: 2, r: 2 }); await sleep(40); assert.ok(o.profile.mats.iron >= g); await o.act('surrender'); await o.wait('match_end'); o.mark(); await o.act('queue', { mode: '1v1', wager: { type: 'gems', amount: 50 } }); await o.act('queue_now'); await o.wait('match_start'); await o.act('surrender'); await o.wait('match_end'); await sleep(40); assert.ok(o.profile.earnedGems >= g, 'a lost wager costs nothing');
    await o.act('dev_infinite', { on: false }); const was = o.profile.gold; await o.act('buyItem', { item: 'shard_s' }); assert.equal(o.profile.gold, was - 260); assert.ok(o.profile.devMode, 'the mark stays'); o.close();
  });
  await check('11. Dev accounts are left out of Top Flags, armies, and the Seasonal Crown, and a saved list can mark them', async () => {
    const f = await S.as('Fair'), none = (rows) => assert.ok(!rows.some((r) => /Owner/.test(r.name)), 'dev account is ranked'); none((await f.act('top_flags')).rows); none((await (await fetch(`${S.url}/api/flags/top`)).json()).rows); none((await f.act('leaderboard')).rows); none((await (await fetch(`${S.url}/api/leaderboard`)).json()).rows); assert.ok((await f.act('top_flags')).rows.some((r) => r.name === 'Later Realm')); f.close(); await halt(S);
    fs.writeFileSync(path.join(S.dir, 'dev-accounts.json'), JSON.stringify({ pids: ['p_later', 'p_nobody'] })); const S2 = await boot(PORT + 16, 'dev', { ADMIN_KEY: 'test-admin-key' }), f2 = await new Client('Fair').open(PORT + 16, { token: f.token }), rows = (await f2.act('top_flags')).rows.filter((r) => !r.ai); assert.deepEqual(rows.map((r) => r.name), ['Fair Realm']); assert.ok(!fs.existsSync(path.join(S.dir, 'dev-accounts.json')));
    await fetch(`${S2.url}/api/admin/season`, { method: 'POST', headers: { Authorization: 'Bearer test-admin-key' } }); await f2.wait('season_won'); assert.equal((await f2.act('top_flags')).season.last.flag.name, 'Fair Realm'); f2.close(); await halt(S2); const p = JSON.parse(fs.readFileSync(path.join(S.dir, 'db.json'), 'utf8')).players.p_later; assert.ok(p.devMode && p.devInfinite && p.gold === D.DEV_AMOUNT && p.boughtGems === 0);
  });
};

/* ------------------------------------------------- 12. deck slots */
const slots = () => check('12. Deck slots: one per Flag Level, more for gems at a rising price, and never more soldiers than slots', async () => {
  assert.deepEqual([D.deckSlots(1), D.deckSlots(4), D.deckSlots(4, 2), D.deckSlots(99, 10)], [6, 9, 11, D.ROSTER.length]); assert.ok(D.slotPrice(1) > D.slotPrice(0)); assert.equal(D.deckLevel([5, 5, 5, 5, 5, 5, 1, 1]), 5);
  const S = await boot(PORT + 17, 'slots', { FAST_BATTLE: '1' }, { Sol: { flag: 'Sol Realm', gold: 5000, earnedGems: 300, units: D.ROSTER, mats: mats(300) }, Max: { flag: 'Max Realm', xp: 3000, open: true } }), s = await S.as('Sol'), deck = (n) => ({ deck: D.ROSTER.slice(0, n) }); assert.equal(s.profile.slots, 6); assert.deepEqual(s.profile.deck, D.STARTERS.slice(0, 6), 'current decks are kept');
  await s.no('setDeck', deck(7), /6 slots/); await s.no('setDeck', deck(5), /at least 6/); await s.no('setDeck', { deck: [...D.ROSTER.slice(0, 6), D.ROSTER[0]] }, /different/); await s.act('flag_give', { what: 'gold', n: 2100 }); await s.until((p) => p.flag.level === 3 && p.slots === 8, 'two levels, two slots'); await s.act('setDeck', deck(8)); await s.no('setDeck', deck(9), /8 slots/);
  await s.no('buySlot', { price: 5 }, /costs 100/); const b = await s.act('buySlot', { price: 100 }); assert.deepEqual([b.slots, b.paid, b.next], [9, 100, 175]); await s.no('buySlot', { price: 100 }, /costs 175/); await s.act('buySlot', { price: 175 }); await s.until((p) => p.slots === 10 && p.earnedGems === 25, 'paid 100 then 175'); await s.no('buySlot', {}, /more Gems/); await s.act('setDeck', deck(10)); await s.no('setDeck', deck(11), /10 slots/);
  await s.act('flag_take', { what: 'gold', n: 2100 }); await s.until((p) => p.flag.level === 1, 'level falls'); assert.equal(s.profile.slots, 10, 'earned slots are never taken back'); await s.act('practice', { mode: '1v1', difficulty: 'easy' }); const m = await s.wait('match_start'); assert.equal(m.deck.length, 10); await s.myTurn(); await s.no('deploy', { unit: D.ROSTER[20], c: 2, r: 2 }, /not in your deck/); const u = (await s.move('deploy', { unit: m.deck[9], c: 2, r: 1 })).st.ents.find((e) => e.u === m.deck[9]); await s.myTurn(2); assert.equal((await s.move('unit_action', { id: u.id, kind: 'advance' })).act, 'advance'); await s.act('surrender'); await s.wait('match_end'); await sleep(50);
  await s.act('flag_join', { id: 'e_max' }); await s.until((p) => p.slots === 15, 'a shared Flag lends its level'); await s.act('setDeck', deck(15)); await s.act('flag_leave'); await s.until((p) => p.slots === 10 && p.deck.length === 10, 'and takes it back on leaving'); s.close(); await halt(S);
});

/* ------------------------------------------------- 13. perks and special tiers */
/** One small fight per perk. Each returns a number that the perk has to push in the stated direction. */
const PERK_FIGHTS = (() => {
  const E = (s, u, c, r, o = {}) => Object.assign(s.place(1, u, c, r), { strat: 'hold', hp: 1e5, max: 1e5, ...o }), A = (s, u, c, r, o = {}) => Object.assign(s.place(0, u, c, r), { strat: 'hold', ...o }), lost = (e) => e.max - e.hp, go = (s, n = 1) => { for (let i = 0; i < n; i++) { if (i) s.startRound(); s.resolve(); } };
  const shot = (n, far = 2) => (s, h) => { const d = E(s, 'gatewarden', h.c + far, h.r, { atk: 0 }); h.strat = 'hold'; go(s, n); return lost(d); };
  const hitBy = (u, far = 1) => (s, h) => { const d = E(s, u, h.c + far, h.r); h.strat = 'hold'; go(s); return [lost(h), lost(d)]; };
  return {
    vowblade: [1, (s, h) => { h.hp = 1; hitBy('duskblade')(s, h); return h.hp; }], reedbow: [1, (s, h) => { const d = E(s, 'gatewarden', 5, 1, { atk: 0, sh: 60 }); go(s); return lost(d); }], gatewarden: [-1, (s, h) => hitBy('vowblade')(s, h)[0]],
    thistle: [-1, (s, h) => { const a = A(s, 'gatewarden', 3, 2), e = E(s, 'emberacolyte', 5, 2); h.strat = 'hold'; assert.equal(s.strategy(1, e.id, 'target', { id: a.id }), null); go(s); return lost(h); }], emberacolyte: [1, shot(1)], mossmender: [1, (s) => { const a = A(s, 'gatewarden', 0, 1, { hp: 100 }); go(s); return a.hp; }],
    logtrundler: [1, (s, h) => { h.c = 9; go(s); return s.bases[1].start - s.bases[1].hp; }], pikeline: [1, (s, h) => hitBy('vowblade')(s, h)[1]], kestrel: [1, (s, h) => { h.c = 0; h.strat = 'advance'; go(s); return h.c; }], harpooner: [-1, (s, h) => { const d = E(s, 'gatewarden', 6, 1, { atk: 0 }); h.strat = 'hold'; go(s); return d.c; }],
    ironbriar: [1, (s, h) => hitBy('reedbow', 3)(s, h)[1]], hexweaver: [-1, (s, h) => { E(s, 'vowblade', 4, 1); h.strat = 'hold'; h.hp = h.max = 1e5; go(s, 2); return lost(h); }], duskblade: [1, (s, h) => { E(s, 'reedbow', 4, 1, { hp: 1 }); go(s); return h.first ? 1 : 0; }],
    galewright: [1, (s) => { const all = [[5, 1], [6, 0], [6, 1], [6, 2], [7, 1]].map(([c, r]) => E(s, 'gatewarden', c, r, { atk: 0 })); go(s); return all.reduce((n, e) => n + lost(e), 0); }], ballista: [1, shot(1)], dawnchanter: [1, (s, h) => { go(s, 2); return h.sh; }], cinderdrake: [1, (s) => { E(s, 'gatewarden', 5, 1, { atk: 0 }); const d = E(s, 'gatewarden', 7, 1, { atk: 0 }); go(s); return lost(d); }],
    sunlance: [1, (s, h) => { h.c = 0; h.strat = 'advance'; E(s, 'gatewarden', 3, 1, { atk: 0 }); const d = E(s, 'gatewarden', 5, 1, { atk: 0 }); go(s); return lost(d); }], harrower: [1, (s) => { const a = A(s, 'gatewarden', 1, 1, { hp: 100 }); E(s, 'gatewarden', 5, 1, { atk: 0 }); go(s); return a.hp; }], worldroot: [-1, (s) => { const a = A(s, 'vowblade', 3, 2); E(s, 'duskblade', 4, 2); go(s); return lost(a); }],
    seraphine: [1, (s) => { const a = A(s, 'vowblade', 3, 2, { hp: 1 }); E(s, 'duskblade', 4, 2); go(s); return a.hp > 0 ? a.hp : 0; }], bogmaw: [-1, (s) => { const d = E(s, 'gatewarden', 4, 1, { atk: 0, hp: 600, max: 6000 }); go(s); return d.hp; }], rimewing: [1, shot(2)], slagforge: [1, (s, h) => { h.hp = 1; h.strat = 'hold'; E(s, 'duskblade', 4, 1); const d = E(s, 'gatewarden', 5, 1, { atk: 0 }); go(s); return lost(d); }],
    chorister: [1, (s) => { go(s); return s.units(0).filter((e) => e.unit === 'wisp').length; }], wyrmling: [1, shot(3)], lantern: [1, (s) => { const a = A(s, 'gatewarden', 3, 2, { hp: 1000, burn: { dmg: 200, seat: 1, team: 1 } }); go(s); return a.hp; }], houndmaster: [1, (s) => s.units(0).length], tollkeeper: [1, shot(2)], crownless: [1, (s, h) => { E(s, 'reedbow', 4, 1, { hp: 1 }); go(s); return h.sh; }],
    // The second muster
    hedgespear: [1, (s) => { const d = E(s, 'duskblade', 6, 1, { strat: 'advance', atk: 0 }); go(s, 2); return lost(d); }], slinger: [1, (s) => { E(s, 'gatewarden', 5, 1, { atk: 0 }); const d = E(s, 'gatewarden', 7, 1, { atk: 0 }); go(s); return lost(d); }], quiltcoat: [1, (s, h) => h.sh],
    ditchgoblin: [1, (s, h) => { A(s, 'gatewarden', 3, 2, { atk: 0 }); return shot(1, 1)(s, h); }], hedgewitch: [1, (s) => { const a = A(s, 'gatewarden', 1, 1, { hp: 100 }); go(s); return a.hp; }], drummer: [-1, (s, h) => { h.c = 2; const a = A(s, 'gatewarden', 3, 2); E(s, 'vowblade', 4, 2); go(s); return lost(a); }],
    candlecap: [1, (s, h) => { const w = s.build(1, 'wall', 6, 1); w.hp = w.max = 1e5; h.c = 5; h.strat = 'siege'; go(s); return s.bases[1].start - s.bases[1].hp; }], fenwatch: [1, shot(3)], rubblecart: [1, (s) => { const w = s.build(0, 'wall', 2, 1); w.hp = 100; go(s); return w.hp; }],
    outrider: [-1, (s, h) => { h.c = 0; h.strat = 'advance'; E(s, 'gatewarden', 3, 1, { mv: 0 }); go(s); return lost(h); }], falconer: [1, (s) => { const d = E(s, 'vowblade', 9, 4, { hp: 9e4, atk: 0 }); go(s); return 9e4 - d.hp; }], hoarfrost: [1, shot(2)],
    brasshold: [-1, (s) => { const a = A(s, 'vowblade', 3, 2); E(s, 'duskblade', 4, 2); go(s); return lost(a); }], dunecaller: [1, (s) => { const d = E(s, 'gatewarden', 5, 1, { atk: 0, sh: 60 }); go(s); return lost(d); }], almoner: [1, shot(1)], kegbelly: [1, (s) => { const d = E(s, 'gatewarden', 4, 1, { atk: 0 }); go(s); return d.c * 1e4 + lost(d); }],
    veilstalker: [-1, (s, h) => hitBy('reedbow', 3)(s, h)[0]], wargrider: [1, (s) => { const d = E(s, 'gatewarden', 4, 1, { atk: 0, hp: 4e4 }); go(s); return 4e4 - d.hp; }], gorehelm: [1, (s, h) => { h.hp = h.max / 4; return shot(1, 1)(s, h); }], stormfist: [1, shot(1, 1)], gryphoneer: [-1, (s, h) => hitBy('pikeline')(s, h)[0]],
    ramhorn: [1, (s) => { E(s, 'gatewarden', 4, 1, { atk: 0 }); const d = E(s, 'gatewarden', 2, 1, { atk: 0 }); go(s); return lost(d); }], moonwell: [1, (s) => { const a = A(s, 'gatewarden', 2, 1, { hp: 100 }); go(s); return a.sh; }], reedmere: [1, shot(1)], bellward: [1, (s) => { const d = E(s, 'vowblade', 4, 1); E(s, 'gatewarden', 3, 2, { atk: 0 }); go(s); return lost(d); }],
    boilerwright: [1, (s, h) => { h.atk = 0; s.build(0, 'cannon', 2, 2); return shot(1, 4)(s, h); }], frostjarl: [1, (s) => { E(s, 'gatewarden', 4, 1, { atk: 0 }); const d = E(s, 'gatewarden', 3, 2, { atk: 0 }); go(s); return lost(d); }], pridewall: [-1, (s) => { const a = A(s, 'vowblade', 3, 2); E(s, 'duskblade', 4, 3); go(s); return lost(a); }],
    stormroc: [1, shot(2)], harpstring: [1, shot(1, 3)], sunforged: [1, (s, h) => { h.hp = h.max / 2 + 1; E(s, 'duskblade', 4, 1); go(s); return h.hp; }], ringblade: [1, (s, h) => { const d = E(s, 'gatewarden', 4, 1, { atk: 0 }), t = E(s, 'gatewarden', 5, 1, { atk: 0 }); assert.equal(s.strategy(0, h.id, 'target', { id: t.id }), null); go(s); return lost(d); }],
    undertow: [1, (s, h) => { E(s, 'gatewarden', 6, 1, { atk: 0 }); E(s, 'gatewarden', 5, 2, { atk: 0 }); return shot(1)(s, h); }], bramblehold: [1, (s, h) => { h.hp = 500; go(s); return h.hp; }], dawnwing: [1, (s, h) => { s.hurt(A(s, 'vowblade', 2, 1), 1e6, null); return shot(1, 1)(s, h); }], hornmarshal: [1, (s, h) => { h.c = 2; A(s, 'vowblade', 1, 2, { strat: 'advance' }); const d = E(s, 'gatewarden', 4, 2, { atk: 0 }); go(s); return lost(d); }],
    unburied: [1, (s) => { E(s, 'reedbow', 4, 1, { hp: 1 }); go(s); return s.units(0).reduce((n, e) => n + (e.unit === 'levy' ? e.max : 0), 0); }], coralregent: [-1, (s, h) => { E(s, 'vowblade', 4, 1); h.hp = h.max = 1e5; go(s, 4); return lost(h); }], everember: [1, (s, h) => { h.hp = 1; E(s, 'reedbow', 6, 1); go(s); return h.hp; }],
    foundrywalker: [1, (s, h) => { h.c = 8; h.hp = 1000; go(s); return h.hp; }], eclipse: [1, (s, h) => { h.c = 0; const d = E(s, 'gatewarden', 9, 1, { atk: 0 }); go(s, 3); return lost(d); }], bloomqueen: [1, (s, h) => { h.c = 0; const a = A(s, 'gatewarden', 7, 3, { hp: 100 }); go(s); return a.hp; }],
    prismwyrm: [1, (s, h) => { A(s, 'gatewarden', 0, 0); A(s, 'reedbow', 0, 2); return shot(1)(s, h); }], chainedbarrow: [1, (s, h) => { h.hp = 500; s.hurt(s.place(1, 'vowblade', 9, 2), 1e6, null); return h.hp; }], firstdawn: [1, (s) => { const a = A(s, 'gatewarden', 2, 1); s.hurt(a, a.max * 0.8, null); return a.sh; }],
  };
})();
const perks = async () => {
  const field = (unit, tier) => { const mk = (team) => ({ ...makeAI({ team, level: 3, deck: D.ROSTER, tier: 4 }), perks: team ? undefined : { [unit]: tier } }), s = new Tactics({ players: [mk(0), mk(1)], bases: [0, 1].map(() => ({ tier: 1, hp: 90000, max: 90000 })), weather: D.WEATHER[0] }); s.startRound(); s.place = (seat, u, c, r) => { const p = s.players[seat]; p.cp = 12; p.used = []; const spot = seat ? [9, 4] : [0, 4]; assert.equal(s.deploy(seat, u, ...spot), null); const e = s.at(...spot); [e.c, e.r] = [c, r]; return e; }; return s; };
  const run = (unit, tier) => { const s = field(unit, tier), h = s.place(0, unit, 3, 1); h.strat = 'hold'; return PERK_FIGHTS[unit][1](s, h); };
  await check('13. Perks: 75 different ones, sensible soldier counts, and tiers that ask for more at every Flag Level', async () => {
    assert.deepEqual(Object.keys(D.PERKS).sort(), [...D.ROSTER].sort()); assert.equal(new Set(Object.values(D.PERKS).map((p) => p.name)).size, D.ROSTER.length); assert.equal(new Set(D.ROSTER.map((u) => D.PERKS[u].desc('#'))).size, D.ROSTER.length);
    assert.deepEqual(D.RARITY_KEYS.map((r) => D.PERK_NEED[r]), [20, 25, 30, 40, 50]); assert.equal(D.unlockPerkText('vowblade'), 'Own 20 Vowblade Squires to unlock');
    for (const u of D.ROSTER) { const n = D.perkNeed(u), v = D.PERKS[u].v; assert.ok(v.length === 4 && v.every((x, i) => !i || x > v[i - 1]), u); for (const f of [1, 2, 5, 12, 30]) { assert.equal(D.perkTier(u, n - 1, f), -1); assert.equal(D.perkTier(u, n, f), 0, 'the perk itself never costs more at a higher Flag'); const t = [1, 2, 3].map((i) => D.tierNeed(u, i, f)); assert.ok(n < t[0] && t[0] < t[1] && t[1] < t[2]); t.forEach((x, i) => { assert.equal(D.perkTier(u, x - 1, f), i); assert.equal(D.perkTier(u, x, f), i + 1); assert.ok(D.tierNeed(u, i + 1, f + 1) > x, `${u} tier ${i + 1} grows after Flag Level ${f}`); }); } }
    assert.deepEqual([1, 2, 3].map((t) => D.tierNeed('vowblade', t, 1)), [40, 80, 140]); assert.deepEqual([1, 2, 3].map((t) => D.tierNeed('vowblade', t, 11)), [100, 200, 350]); assert.deepEqual([D.perkTier('vowblade', 140, 1), D.perkTier('vowblade', 140, 11)], [3, 1]);
    assert.deepEqual(D.perkStatus('vowblade', 12, 4), { tier: -1, count: 12, need: 20 }); assert.equal(D.perkStatus('vowblade', 9999, 4).need, null); for (const bad of [undefined, NaN, null]) assert.equal(D.perkTier('vowblade', bad, 1), -1);
    const a = D.unitStats('gatewarden', 5, 3), b = D.unitStats('gatewarden', 5, 3, 3); assert.ok(b.hp > a.hp && b.dmg > a.dmg); assert.deepEqual(D.unitStats('gatewarden', 5, 3, -1), a); assert.deepEqual(D.unitStats('gatewarden', 5, 3, 0), a);
  });
  await check('13. Perks: each of the 75 changes the same fight when it is unlocked, and Tier 3 is stronger still', async () => {
    assert.deepEqual(Object.keys(PERK_FIGHTS).sort(), [...D.ROSTER].sort());
    for (const u of D.ROSTER) { const way = PERK_FIGHTS[u][0], [off, on, top] = [-1, 0, 3].map((t) => run(u, t)); assert.ok(Number.isFinite(off) && (on - off) * way > 0, `${u}: locked ${off}, unlocked ${on}`); assert.ok((top - on) * way >= 0, `${u}: unlocked ${on}, Tier 3 ${top}`); assert.equal(run(u, undefined), off, `${u}: no entry means locked`); }
    // The same duel to the end: the perk turns a loss into a win.
    const duel = (tier) => { const s = field('gatewarden', tier), h = s.place(0, 'gatewarden', 3, 1), e = s.place(1, 'vowblade', 4, 1); e.hp = e.max = Math.round(h.max * 0.9); e.atk = Math.round(h.atk * 1.15); for (let i = 0; i < 60 && h.hp > 0 && e.hp > 0; i++) s.resolve(); return h.hp > 0; }; assert.equal(duel(-1), false, 'the Gate Warden loses with its perk locked'); assert.equal(duel(0), true, 'and wins the same duel once it is unlocked');
    const s = field('seraphine', 0); s.place(0, 'seraphine', 1, 1); for (const fate of [true, false]) { const a = s.place(0, 'reedbow', 2, 1 + !fate); s.hurt(a, 1e6, null); assert.equal(a.hp > 0, fate, 'the bell rings once'); }
  });
  await check('13. Perks: the server reads them from the saved army and Flag Level, and nothing a client sends changes that', async () => {
    const army = { vowblade: 85, reedbow: 20, gatewarden: 19 }, S = await boot(PORT + 18, 'perks', { FAST_BATTLE: '1' }, { Low: { flag: 'Low Flag', land: 0, army }, High: { flag: 'High Flag', xp: 5000, army }, Dev: { flag: 'Dev Flag', army: { vowblade: 6 } } });
    const save = path.join(S.dir, 'db.json'), start = async (c, extra) => { c.mark(); await c.act('practice', { mode: '1v1', difficulty: 'easy', ...extra }); return c.wait('match_start'); }, low = await S.as('Low'), high = await S.as('High'), fake = { perks: { gatewarden: 3, vowblade: 3 }, perkInfo: {}, army: { gatewarden: 999 }, pk: 3, tier: 3, flagLevel: 1 };
    assert.equal(low.profile.flag.level, 1); assert.ok(high.profile.flag.level > 8); for (const [u, n] of Object.entries(army)) assert.equal(low.profile.army[u], n, 'armies are kept'); assert.ok(Object.keys(low.profile.units).every((u) => low.profile.army[u] >= 1), 'an unlocked soldier is at least one soldier');
    const a = await start(low, fake), b = await start(high, fake); assert.deepEqual(a.perks.vowblade, { tier: 2, count: 85, need: 140 }); assert.equal(b.perks.vowblade.tier, 0, 'the same army is a lower tier under a higher Flag'); assert.equal(b.perks.vowblade.need, D.tierNeed('vowblade', 1, high.profile.flag.level)); for (const m of [a, b]) { assert.equal(m.perks.reedbow.tier, 0); assert.deepEqual(m.perks.gatewarden, { tier: -1, count: 19, need: 20 }); assert.ok(m.players.every((p) => !p.perks && !p.perkInfo), 'nobody sees another army'); }
    await low.myTurn(); await low.move('deploy', { unit: 'vowblade', c: 2, r: 1, ...fake }); await low.myTurn(2); await low.move('deploy', { unit: 'reedbow', c: 1, r: 1, ...fake }); const on = (c, u) => c.log.findLast((m) => m.t === 'resolve' && m.by === 0).st.ents.find((e) => e.u === u), v = on(low, 'vowblade'); assert.equal(v.pk, 2); assert.equal(v.max, D.unitStats('vowblade', 1, 1, 2).hp); assert.equal(on(low, 'reedbow').pk, 0);
    await high.myTurn(); await high.move('deploy', { unit: 'gatewarden', c: 2, r: 1, ...fake }); const g = on(high, 'gatewarden'); assert.equal(g.pk, undefined, 'one soldier short stays locked'); assert.equal(g.max, D.unitStats('gatewarden', 1).hp); for (const t of ['setArmy', 'perk', 'perks']) await high.no(t, fake, /./); for (const c of [low, high]) { await c.act('surrender'); await c.wait('match_end'); }
    const d = await S.as('Dev'); await d.act('dev_infinite', { on: true }); const m = await start(d); assert.equal(m.perks.vowblade.tier, -1, 'infinite resources are not soldiers'); await d.act('surrender'); await d.wait('match_end'); assert.ok(d.profile.devInfinite && d.profile.gold >= D.DEV_AMOUNT && d.profile.army.vowblade >= 6); for (const c of [low, high, d]) c.close(); await halt(S); assert.ok(JSON.parse(fs.readFileSync(save, 'utf8')).players.p_low.army.vowblade >= 85);
  });
};

/* ------------------------------------------------- 15. the second muster */
/** A rough power score per Command Point, from health and damage with a fair price on every trait. */
const worth = (id) => {
  const u = D.UNITS[id], t = D.tac(id), s = D.unitStats(id, 1), dmg = s.dmg * (u.targets === 'tower' ? 0.6 : 1) * (u.splash ? 1.35 : 1) * (1 + 0.2 * (u.chain || 0)) * (t.range > 1 ? 1.35 : 1) * (1 + ((u.charge?.mult || 1) - 1) * 0.4) * (1 + ((u.firstStrike || 1) - 1) * 0.15) + s.heal * 1.3 + (u.ward?.amt || 0) * 0.9 + (u.summon ? 60 : 0) + (u.haste?.pct || 0) * 400;
  return Math.sqrt((s.hp * (u.fly ? 1.25 : 1) * (1 + (t.move - 2) * 0.06) + (u.regen || 0) * 9 + (u.leech || 0) * s.dmg * 3) * dmg) / (u.cost + 1.5);
};
const roster = async () => {
  const fresh = D.ROSTER.slice(30), of = (ids, r) => ids.filter((id) => D.UNITS[id].rarity === r), old = D.ROSTER.slice(0, 30);
  await check('15. Roster: 45 new soldiers, nine of every rarity, each with a name, story, stats, its own picture, and a way to get it', async () => {
    assert.equal(fresh.length, 45); assert.equal(D.ROSTER[0], 'vowblade', 'the first thirty keep their places'); const pics = new Set(); for (const r of D.RARITY_KEYS) { assert.equal(of(fresh, r).length, 9, r); assert.ok(of(D.ROSTER, r).length >= 9); assert.ok(of(fresh, r).filter((u) => D.UNITS[u].src.type === 'pack').length >= 6, `${r}: most come from packs`); }
    assert.equal(new Set(D.ROSTER.map((u) => D.UNITS[u].name)).size, 75); assert.equal(new Set(D.ROSTER.map((u) => D.UNITS[u].blurb)).size, 75);
    for (const id of D.ROSTER) { const u = D.UNITS[id], b = fs.readFileSync(path.join(ROOT, `public/assets/units/${id}.png`)); assert.ok(!u.art && !u.tint, `${id} has its own art`); pics.add(crypto.createHash('sha1').update(b).digest('hex')); assert.ok(b.length > 20000 && b.readUInt32BE(16) === 256 && b[25] === 6, `${id} is a transparent picture`); assert.ok(u.hp > 0 && u.dmg > 0 && u.int > 0 && u.cost >= 2 && u.cost <= 7 && u.blurb.length > 8, id); assert.ok(['Tank', 'Fighter', 'Ranged', 'Mage', 'Swarm', 'Support', 'Flying', 'Siege'].includes(u.role), id); assert.equal(u.fly, u.role === 'Flying' || id === 'firstdawn', id); }
    assert.equal(pics.size, 75, 'no picture is used twice');
    for (const id of fresh) { const { src, rarity } = D.UNITS[id]; if (src.type === 'pack') { assert.ok(D.packPool(rarity).includes(id)); assert.ok(Object.values(D.PACKS).some((p) => p.odds[rarity] > 0), id); } else if (src.type === 'boss') assert.equal(D.MASTERY[src.boss], id); else { assert.equal(src.type, 'quest'); assert.equal(D.STORY_QUESTS[src.quest].reward.unit, id); } }
  });
  await check('15. Roster: new soldiers are as strong as the old ones of their rarity, on paper and in battle', async () => {
    for (const r of D.RARITY_KEYS) { const a = of(old, r).map(worth), lo = Math.min(...a) * 0.9, hi = Math.max(...a) * 1.1, avg = (x) => x.reduce((m, n) => m + n, 0) / x.length, b = of(fresh, r).map(worth); of(fresh, r).forEach((u, i) => assert.ok(b[i] >= lo && b[i] <= hi, `${u} scores ${b[i].toFixed(0)}, outside ${lo.toFixed(0)} to ${hi.toFixed(0)}`)); assert.ok(avg(b) / avg(a) > 0.85 && avg(b) / avg(a) < 1.15, `${r} average ${avg(b).toFixed(0)} against ${avg(a).toFixed(0)}`); }
    // New decks against old decks of the same rarity, with the same AI on both sides. The draws and the AI are seeded, so a result outside the limits is a change in balance and never bad luck.
    let dice = 1; const pick = (ids) => { const p = [...ids], o = []; while (o.length < 6) { dice = (dice * 48271) % 2147483647; o.push(p.splice(dice % p.length, 1)[0]); } return o; };
    for (const r of D.RARITY_KEYS) { const was = of(old, r), from = was.length >= 6 ? was : [...was, ...of(old, 'legendary')].slice(0, 6), mates = was.length >= 6 ? [] : from.filter((u) => !was.includes(u)); let won = 0, n = 0;
      for (let i = 0; i < 240; i++) { if (i % 8 === 0) await sleep(0); const a = [...pick(of(fresh, r)).slice(0, 6 - mates.length), ...mates], b = pick(from), side = i % 2, s = new Tactics({ players: [0, 1].map((team) => makeAI({ team, level: 5, tier: 2, deck: team === side ? a : b })), bases: [0, 1].map(() => ({ tier: 2, lvl: 1, hp: 2200, max: 2200 })), weather: D.WEATHER[i % 7], seed: i }); playOut(s); if (s.over.winner >= 0) { n++; if (s.over.winner === side) won++; } }
      assert.ok(won / n > 0.28 && won / n < 0.72, `${r}: new soldiers win ${Math.round((won / n) * 100)}%`); }
  });
  await check('15. Roster: third victories, tavern contracts, packs, dev unlock, and big decks hand out and use the new soldiers', async () => {
    const S = await boot(PORT + 22, 'roster', { FAST_BATTLE: '1' }, { Hero: { flag: 'Hero Realm', ...strong, units: [], lvl: 15, fac: { forge: 20, spire: 20, walls: 20 }, deck: ['worldroot', 'seraphine', 'cinderdrake', 'sunlance', 'harrower', 'wyrmling'], fort: 50, stats: { wins: 4, upgrades: 15, wins2v2: 5 } }, Full: { flag: 'Full Realm', units: D.ROSTER, earnedGems: 99999, xp: 500000, fort: 50, mats: mats(900) }, Dev: { flag: 'Dev Realm' } });
    const h = await S.as('Hero'), claim = (id, unit) => h.act('claimQuest', { id }).then((r) => assert.equal(r.reward.unit, unit)); await h.no('claimQuest', { id: 'c_1' }, /not finished/); await h.no('claimQuest', { id: 's2_1' }, /previous chapter/); await claim('c_2', 'almoner'); await claim('c_3', 'bellward'); await h.no('claimQuest', { id: 'c_2' }, /Already/);
    for (let i = 1; i <= 3; i++) { h.mark(); await h.act('boss_solo', { boss: 'grubnok' }); const end = await h.play(); assert.ok(end.win, 'a top army beats Grubnok'); assert.equal(end.result.reward.unit, [null, 'bogmaw', undefined, 'ditchgoblin'][i], `victory ${i}`); } await claim('c_1', 'drummer'); assert.ok(['ditchgoblin', 'drummer', 'almoner', 'bellward'].every((u) => h.profile.units[u])); h.close();
    const f = await S.as('Full'); assert.equal(f.profile.slots, 75, 'room for everybody'); await f.act('setDeck', { deck: D.ROSTER }); await f.act('practice', { mode: '1v1', difficulty: 'easy' }); const m = await f.wait('match_start'); assert.equal(m.deck.length, 75); assert.equal(Object.keys(m.perks).length, 75); await f.myTurn(); await f.act('deploy', { unit: 'firstdawn', c: 2, r: 1 }); await f.act('surrender'); await f.wait('match_end'); f.close();
    const d = await S.as('Dev', { origin: `http://127.0.0.1:${PORT + 22}` }); await d.act('dev_unlock_all'); await d.until((p) => Object.keys(p.units).length === 75, 'all 75'); d.close(); await halt(S);
    for (const [n, want] of [[1, 'bogmaw'], [3, 'bogmaw']]) assert.equal(D.bossUnit(D.BOSSES.grubnok, n, {}), want); assert.equal(D.bossUnit(D.BOSSES.grubnok, 2, { bogmaw: 1 }), null); assert.equal(D.bossUnit(D.BOSSES.grubnok, 9, { bogmaw: 1 }), 'ditchgoblin', 'old saves with many victories get it next time');
  });
};

/* ------------------------------------------------- 14. fort levels */
const forts = async () => {
  const L = Array.from({ length: D.MAX_FORT_LEVEL }, (_, i) => D.fort(i + 1)), total = (c) => D.MATS.reduce((a, m) => a + (c[m] || 0), 0), ups = (f, strict) => assert.ok(L.slice(1).every((x, i) => (strict ? f(x) > f(L[i]) : f(x) >= f(L[i]))), f.toString());
  await check('14. Forts: ten painted stages of five levels, with costs and build times that only ever rise', async () => {
    assert.equal(L.length, 50); assert.equal(new Set(L.map((f) => f.name)).size, 10); for (let s = 1; s <= 10; s++) { assert.equal(L.filter((f) => f.stage === s).length, 5); for (const k of ['tier', 'keep']) assert.ok(fs.statSync(path.join(ROOT, `public/assets/bases/${k}${s}.webp`)).size > 20000, `${k}${s}`); }
    const C = L.slice(1); assert.ok(C.every((f, i) => !i || (total(f.cost) > total(C[i - 1].cost) && f.cost.gold > C[i - 1].cost.gold && f.time > C[i - 1].time))); assert.ok(C.at(-1).time > 1000 * C[0].time);
    const top = (c) => D.MATS.reduce((a, m) => ((c[m] || 0) > (c[a] || 0) ? m : a)); assert.deepEqual([2, 8, 22].map((l) => top(D.fortCost(l))), ['wood', 'stone', 'iron'], 'materials shift as the fort grows'); assert.ok(D.speedGems(0) === 0 && D.speedGems(60000) >= 1 && D.speedGems(9e7) > D.speedGems(9e6));
  });
  await check('14. Forts: every level changes something real, and the fort caps facilities and training', () => {
    ups((f) => f.hp, 1); ups((f) => f.garrison, 1); for (const f of [(x) => x.slots, (x) => x.def.length, (x) => x.income, (x) => x.guards, (x) => x.facilities, (x) => x.training, (x) => x.structures.length]) { ups(f); assert.ok(f(L[49]) > f(L[0])); }
    assert.ok(L.findIndex((f) => f.facilities >= 12) + 1 > 20, 'the old cap of 12 needs a high fort'); assert.ok(D.facilityCap(50) > 12); for (const [k, s] of Object.entries(D.STRUCTURES)) { assert.ok(fs.existsSync(path.join(ROOT, `public/assets/structs/${k}.png`)), k); if (s.fort) assert.ok(!D.fort(s.fort - 1).structures.includes(k) && D.fort(s.fort).structures.includes(k)); }
    const field = (fort) => { const s = new Tactics({ players: [0, 1].map((team) => ({ ...makeAI({ team, tier: D.stageOf(fort), fort, difficulty: 'normal' }), pid: null })), bases: [0, 1].map(() => ({ tier: D.stageOf(fort), lvl: D.stepOf(fort), hp: 9000, max: 9000 })), weather: D.WEATHER[0], mode: '1v1' }); s.startRound(); for (const p of s.players) p.mats = mats(9999); return s; };
    const lo = field(20), hi = field(50); assert.match(String(lo.canCraft(0, 'aegis', 1, 1)), /Fort Level 46/); assert.equal(hi.canCraft(0, 'aegis', 1, 1), null); const guards = (s) => s.state().ents.filter((e) => e.k === 'u').length; assert.deepEqual([guards(lo), guards(hi)], [0, 6], 'a high fort has a garrison on each side');
    const shot = (f) => { const s = field(f), foe = s.spawn('vowblade', 1, 1, 2, 2, 1); foe.hp = foe.max = 1e6; foe.strat = 'hold'; for (const e of s.ents.values()) if (e.guard) s.ents.delete(e.id); s.resolve(); return 1e6 - foe.hp; }; assert.ok(shot(50) > shot(16) && shot(16) > shot(1), 'better forts shoot harder');
  });
  const big = { ...strong, gold: 900000, shards: 90000, mats: mats(300000), xp: 30000 }, sup = { gold: 5000, mats: mats(3000), earnedGems: 500 };
  const people = { Old: { flag: 'Old Kingdom', tier: 4, xp: 3000, gold: 77, mats: mats(50), fac: { forge: 12 }, dmg: { walls: 300 } }, Ruin: { flag: 'Ruin Hold', tier: 3, destroyed: true }, Ann: { flag: 'Ann Keep', ...sup }, Poor: { flag: 'Poor Keep', earnedGems: 100 }, High: { flag: 'High Keep', ...big, fort: 20 }, Away: { flag: 'Away Keep', fort: 3, build: { to: 4, at: Date.now() - 9e6, until: Date.now() - 1000 } } };
  const S = await boot(PORT + 21, 'forts', {}, people), file = path.join(S.dir, 'db.json'), disk = () => JSON.parse(fs.readFileSync(file, 'utf8'));
  await check('14. Forts: an old save lands on the first level of its stage, with damage, ruins, and supplies untouched', async () => {
    const o = await S.as('Old'), f = o.profile.flag; assert.deepEqual([f.tier, f.base.lvl, f.base.fort, f.base.max, f.base.hp], [4, 1, 16, 5500, 5200]); assert.deepEqual([o.profile.gold, o.profile.fac.forge, o.profile.bestFort], [77, 12, 16]); assert.equal(o.profile.army.vowblade, 20); assert.equal(D.armySize(o.profile.army), 20 + 6); o.close();
    const r = await S.as('Ruin'); assert.deepEqual([r.profile.flag.base.fort, r.profile.flag.base.destroyed], [11, true]); await r.no('base_upgrade', {}, /Rebuild/); r.close(); assert.ok(fs.existsSync(path.join(S.dir, 'db.before-forts.json')), 'the old save is kept');
    const again = D.cleanBase(D.cleanBase({ tier: 4, dmg: { keep: 5 } })); assert.deepEqual(again, { tier: 4, lvl: 1, dmg: { keep: 5 }, destroyed: false }); const a = await S.as('Ann'), ai = (await a.act('top_flags')).rows.filter((x) => x.ai); assert.ok(ai.length > 5 && ai.every((x) => x.fort === D.firstLevel(x.tier)), 'AI warlords moved too'); a.close();
  });
  await check('14. Forts: the server keeps the clock, takes the price once, and sells only what is missing for gems', async () => {
    const a = await S.as('Ann'), g = a.profile.gold, c = D.fortCost(2); await a.no('base_speedup', {}, /Nothing/); await a.no('base_upgrade', { to: 9 }, /Fort Level 2/); const r = await a.act('base_upgrade', { to: 2, until: 0, time: 0, level: 50 }); assert.ok(r.until - Date.now() > D.fortTime(2) - 3000, 'a client cannot shorten it'); await a.until((p) => p.flag.base.build, 'building'); assert.equal(a.profile.gold, g - c.gold); assert.equal(a.profile.mats.wood, 3000 - c.wood); await a.no('base_upgrade', {}, /already at work/); await sleep(1300); assert.equal(a.profile.flag.base.fort, 1, 'still building');
    const gems = a.profile.earnedGems, s = await a.act('base_speedup'); await a.until((p) => p.flag.base.fort === 2 && !p.flag.base.build, 'finished with gems'); assert.ok(s.gems >= 1); assert.equal(a.profile.earnedGems, gems - s.gems); assert.ok(a.log.some((m) => m.t === 'fort_done' && m.level === 2)); assert.equal(a.profile.flag.base.max, D.fortMax(2, 1)); a.close();
    const p = await S.as('Poor'); await p.no('base_upgrade', {}, /./); const due = D.supplyGems(D.fortCost(2)); await p.act('base_upgrade', { pay: 'gems' }); await p.until((x) => x.flag.base.build && x.earnedGems === 100 - due, 'gems stood in'); p.close();
  });
  await check('14. Forts: facilities stop at the fort\'s cap, a new stage brings its soldier, and the cap moves up', async () => {
    const o = await S.as('High'); assert.equal(o.profile.fac.forge, 8); await o.act('upgradeFacility', { fac: 'forge' }); await o.no('upgradeFacility', { fac: 'forge' }, /level 20 fort holds facilities up to level 9/); o.close(); const a = await S.as('Ann'); await a.no('upgradeFacility', { fac: 'barracks' }, /up to level 3/); a.close();
  });
  await check('14. Forts: builds are saved and finish while nobody is there', async () => {
    const w = await S.as('Away'); assert.equal(w.profile.flag.base.fort, 4, 'finished while offline'); w.close(); await halt(S); const d = disk(); assert.equal(d.empires.e_poor.base.build.to, 2, 'the timer is on disk'); d.empires.e_poor.base.build.until = Date.now() - 5000; const h = d.empires.e_high.base; h.build = { to: 21, at: 1, until: 2 }; delete d.players.p_high.units.ballista; fs.writeFileSync(file, JSON.stringify(d));
    const S2 = await boot(PORT + 21, 'forts'), on = (n) => new Client(n).open(PORT + 21, { token: S.tokens[n] }), p = await on('Poor'), x = await on('High'); assert.equal(p.profile.flag.base.fort, 2); assert.equal(x.profile.flag.tier, 5, 'a new stage stands'); assert.ok(x.profile.units[D.STAGE_SOLDIERS[5]], 'its soldier joined'); p.close(); x.close(); await halt(S2);
  });
};

/* ------------------------------------------------------- 16. territories */
const HOUR = 3600000, close = (a, b, what, eps = 0.05) => assert.ok(Math.abs(a - b) <= eps, `${what}: ${a} should be ${b}`);
const territories = async () => {
  await check('16. Territories: every biome gathers its own goods, and levels, soldiers, and defences follow diminishing, capped curves', () => {
    const main = Object.fromEntries(W.BIOME_IDS.map((b) => [b, R.mainGood(W.BIOMES[b].yields)])); assert.deepEqual(main, { grass: 'food', forest: 'wood', hills: 'stone', mountain: 'iron', desert: 'gold', swamp: 'wood', coast: 'food', ocean: null, snow: null }); assert.ok(W.BIOMES.swamp.yields.shards && W.BIOMES.desert.yields.stone); assert.ok(W.BIOMES.snow.barrier && W.BIOMES.ocean.barrier, 'ice and open water can never be owned');
    for (const [f, cap] of [[R.gatherBonus, 1.5], [R.buildBonus, 1], [R.guardBonus, 0.25]]) { assert.equal(f(0), 0); let gain = Infinity; for (let n = 10; n <= 50; n += 10) { const g = f(n) - f(n - 10); assert.ok(g > 0 && g < gain, 'each ten soldiers add less than the ten before'); gain = g; } assert.ok(f(500) === cap && f(100) === cap, 'and there is a ceiling'); }
    for (let l = 2; l <= R.MAX_LEVEL; l++) { const a = R.cost(l - 1), b = R.cost(l); assert.ok(l === 2 || (b.gold > a.gold && b.wood > a.wood && R.buildTime(l) > R.buildTime(l - 1))); assert.ok(R.soldierCap(l) > R.soldierCap(l - 1) && R.defence(l, 0) > R.defence(l - 1, 0) && R.levelBonus(l) > R.levelBonus(l - 1)); } assert.deepEqual([R.cost(2), R.buildTime(2), R.buildTime(10)], [{ gold: 60, wood: 40, stone: 40 }, 300000, 24 * HOUR]);
    const o = R.output(W.BIOMES.forest.yields, { level: 3, soldiers: 30 }); assert.deepEqual([o.rate.wood, o.cap.wood], [7 * 1.5 * 2, 7 * 1.5 * 24]); assert.equal(R.fill({ wood: 1 }, o, 2).wood, 43); assert.equal(R.fill({}, o, 1000).wood, o.cap.wood); assert.equal(R.fill({ wood: 9999 }, o, 5).wood, 9999, 'a smaller cap never destroys goods'); assert.equal(R.fill({ wood: 5 }, o, -3).wood, 5, 'a clock that runs backwards pays nothing');
  });
  const rich = { gold: 50000, earnedGems: 900, mats: mats(20000), army: { vowblade: 120, reedbow: 40, gatewarden: 3, thistle: 10 }, land: 4 }, env = { SAVE_SECRET: 'terr-test', FAST_BATTLE: '1' }, seed = { worldSeed: 4242 };
  const S = await boot(PORT + 23, 'terr', env, { Ana: { ...rich, flag: 'Ana Land' }, Bo: { ...rich, flag: 'Bo Land' }, Old: { ...rich, gold: 0, mats: mats(0), flag: 'Old Land' } }, seed), file = (s) => path.join(s.dir, 'db.json'), disk = (s) => JSON.parse(fs.readFileSync(file(s), 'utf8')), T = W.worldFor(4242);
  const a = await S.as('Ana'), b = await S.as('Bo'), list = async (c = a) => (await c.act('territories')).list, at = async (k, c = a) => (await list(c)).find((t) => t.k === k); let k0, home;
  await check('16. Territories: the list names every territory, with its biome, level, garrison, output, and the home marked', async () => {
    const r = await a.act('territories'), f = a.profile.flag; assert.equal(r.list.length, f.tiles); assert.equal(r.list.length, 5); assert.ok(r.list[0].home && r.list[0].k === f.home && r.list.filter((t) => t.home).length === 1); home = f.home; k0 = r.list[1].k; assert.deepEqual(new Set(r.list.map((t) => t.k)), new Set([f.home, ...f.land]));
    for (const t of r.list) { assert.equal(t.biome, T.biome(t.k)); assert.equal(t.level, 1); assert.equal(t.name, W.tileName(t.k)); assert.equal(`${t.x},${t.y}`, t.k); assert.deepEqual([t.soldiers, t.build, t.speed], [0, null, 1]); assert.deepEqual(t.rate, T.yields(t.k), 'level 1 land without soldiers gathers what the map shows'); for (const [m, n] of Object.entries(t.rate)) close(t.storeCap[m], n * 24, 'storage holds a day'); } assert.equal(r.list[0].cap, 20); assert.equal(r.list[1].cap, 10); assert.deepEqual(r.list[1].next.cost, R.cost(2));
    await a.no('terr_assign', { tile: b.profile.flag.home, unit: 'vowblade', n: 1 }, /does not own/); await a.no('terr_collect', { tile: b.profile.flag.home }, /does not own/); await a.no('terr_upgrade', { tile: '__proto__' }, /does not own/); await a.no('terr_rename', { tile: '0,0', name: 'Mine' }, /does not own/);
  });
  await check('16. Territories: renaming checks the length and the blocked words', async () => {
    for (const [name, re] of [['ab', /3 to 24/], ['', /3 to 24/], ['x'.repeat(25), /3 to 24/], ['sh1t hill', /blocked/], ['!!!!', /letters/]]) await a.no('terr_rename', { tile: k0, name }, re);
    await a.act('terr_rename', { tile: k0, name: '  Old <b>  Mill ' }); assert.equal((await at(k0)).name, 'Old b Mill'); await a.act('terr_rename', { tile: home, name: 'The Hearth' }); assert.equal((await at(home)).name, 'The Hearth');
  });
  await check('16. Territories: upgrades take the price once, run on the server clock, and finish with gems', async () => {
    const g = a.profile.gold, w = a.profile.mats.wood; await a.no('terr_speedup', { tile: k0 }, /Nothing/); await a.no('terr_upgrade', { tile: k0, to: 7 }, /level 2/); const r = await a.act('terr_upgrade', { tile: k0, to: 2, until: 1, level: 10 }); close(r.until - Date.now(), R.buildTime(2), 'a client cannot shorten it', 3000); await a.until((p) => p.gold === g - 60 && p.mats.wood === w - 40, 'paid'); await a.no('terr_upgrade', { tile: k0 }, /already at work/); assert.equal((await at(k0)).level, 1);
    const other = (await list())[2].k; await a.act('terr_upgrade', { tile: other }); assert.equal(a.profile.flag.terr.builds, 2, 'each territory has its own builders');
    const gems = a.profile.earnedGems, s = await a.act('terr_speedup', { tile: k0 }); assert.equal(s.gems, D.speedGems(R.buildTime(2) - 500)); await a.until((p) => p.earnedGems === gems - s.gems, 'gems paid'); const t = await at(k0), y = T.yields(k0); assert.equal(t.level, 2); assert.equal(t.cap, 20); assert.ok(a.log.some((m) => m.t === 'terr_done' && m.tile === k0 && m.level === 2)); for (const m in y) close(t.rate[m], y[m] * 1.25, 'level 2 gathers a quarter more'); close(t.defence.hp, 0.03, 'and its walls are stronger', 1e-9);
    const u = await a.act('terr_upgrade', { tile: home, to: 2 }); assert.equal(u.to, 2); await a.until((p) => p.flag.base.build?.to === 2, 'the home territory is the fort'); assert.equal((await at(home)).build.until, a.profile.flag.base.build.until);
  });
  await check('16. Soldiers: nobody can station more than they own or a territory holds, and the army and perks still count them', async () => {
    const size = a.profile.armySize, put = (n, unit = 'vowblade', tile = k0) => a.act('terr_assign', { tile, unit, n }), no = (n, re, unit = 'vowblade', tile = k0) => a.no('terr_assign', { tile, unit, n }, re);
    for (const n of [0, -5, 1.5, '1e9', null, 'x']) await no(n, /whole number|free|room/); await no(121, /Only 120/); await no(21, /room for 20/); await no(1, /do not own/, 'seraphine'); await no(1, /do not own/, 'constructor'); await no(3, /at least 1 must stay free/, 'gatewarden');
    assert.equal((await put(12)).free, 108); await put(8, 'reedbow'); await no(1, /full/); await a.until((p) => p.stationed.vowblade === 12 && p.stationed.reedbow === 8, 'stationed'); assert.equal(a.profile.armySize, size, 'the army is as large as before'); assert.equal(a.profile.army.vowblade, 120);
    const t = await at(k0), y = T.yields(k0); assert.deepEqual([t.soldiers, t.mine], [20, { vowblade: 12, reedbow: 8 }]); for (const m in y) close(t.rate[m], y[m] * 1.25 * (1 + R.gatherBonus(20)), 'soldiers gather more'); assert.equal((await a.act('territories')).free.vowblade, 108);
    await a.no('terr_recall', { tile: k0, unit: 'vowblade', n: 13 }, /Only 12/); await a.no('terr_recall', { tile: k0, unit: 'thistle', n: 1 }, /no such/); await a.act('terr_recall', { tile: k0, unit: 'vowblade', n: 2 }); assert.equal((await at(k0)).soldiers, 18); assert.equal((await a.act('terr_recall', { tile: k0 })).back, 18); await a.until((p) => !Object.keys(p.stationed).length, 'all back');
  });
  await check('16. Soldiers: a garrison speeds its builders up, right away and only while it stays', async () => {
    const left = async () => (await at(k0)).build.until - Date.now(); await a.act('terr_upgrade', { tile: k0, to: 3 }); const plain = await left(); close(plain, R.buildTime(3), 'plain pace', 3000);
    await a.act('terr_assign', { tile: k0, unit: 'vowblade', n: 10 }); const ten = await left(); close(ten, plain / R.buildSpeed(10), 'ten soldiers', 3000); await a.act('terr_assign', { tile: k0, unit: 'vowblade', n: 10 }); const twenty = await left(); close(twenty, plain / R.buildSpeed(20), 'twenty soldiers', 3000); assert.ok(ten - twenty < plain - ten, 'the second ten save less time'); await a.act('terr_recall', { tile: k0 }); close(await left(), plain, 'back to the plain pace', 3000);
    await a.act('terr_assign', { tile: k0, unit: 'vowblade', n: 20 }); await a.act('terr_speedup', { tile: k0 }); const t = await at(k0); assert.equal(t.level, 3); close(t.next.time, R.buildTime(4) / R.buildSpeed(20), 'the next build starts at that pace', 2);
    const was = a.profile.flag.base.build.until - Date.now(); await a.act('terr_assign', { tile: home, unit: 'vowblade', n: 20 }); await a.until((p) => p.flag.base.build && p.flag.base.build.until - Date.now() < was * 0.8, 'soldiers at home help with the fort'); await a.act('terr_recall', { tile: home });
  });
  await check('16. Battles: stationed soldiers keep their perks for the army but never take the field', async () => {
    await b.act('terr_assign', { tile: b.profile.flag.home, unit: 'vowblade', n: 20 }); for (const t of (await list(b)).slice(1)) await b.act('terr_assign', { tile: t.k, unit: 'reedbow', n: 9 }); await b.until((p) => p.stationed.reedbow === 36, 'stationed'); b.mark(); await b.act('practice', { mode: '1v1', difficulty: 'easy', stock: { reedbow: 99 } }); const s = await b.wait('match_start'); assert.equal(s.perks.vowblade.count, 120, 'perks count the whole army'); assert.deepEqual([s.you.left.vowblade, s.you.left.reedbow, s.you.left.gatewarden], [100, 4, 3]);
    await b.no('terr_recall', { tile: b.profile.flag.home }, /during a battle/); await b.no('terr_assign', { tile: b.profile.flag.home, unit: 'thistle', n: 1 }, /during a battle/); await b.act('surrender'); await b.wait('match_end');
    const mk = (stock) => { const x = new Tactics({ players: [0, 1].map((team) => ({ ...makeAI({ team, deck: ['vowblade', 'reedbow', 'gatewarden', 'thistle', 'emberacolyte', 'mossmender'] }), stock: team ? undefined : stock })), bases: [0, 1].map(() => ({ tier: 1, hp: 9e5, max: 9e5 })), weather: D.WEATHER[0] }); x.startRound(); x.next = () => { x.players[0].used = []; x.players[0].cp = 12; }; return x; };
    const x = mk({ vowblade: 2, reedbow: 0 }); x.next(); assert.equal(x.deploy(0, 'vowblade', 0, 0), null); x.next(); assert.equal(x.deploy(0, 'vowblade', 1, 0), null); x.next(); assert.match(x.deploy(0, 'vowblade', 2, 0), /All 2 of your free/); assert.match(x.deploy(0, 'reedbow', 2, 0), /stationed/); assert.equal(x.players[0].cp, 12, 'a refused order costs nothing'); x.at(0, 0).hp = 0; assert.equal(x.deploy(0, 'vowblade', 2, 0), null, 'a fallen soldier can be sent again');
    const y = mk({ vowblade: 1, thistle: 1 }); for (let i = 0; i < 8; i++) { while (y.nextTurn() !== 0); y.players[0].cp = 12; plan(y, 0); for (const u of ['vowblade', 'thistle']) assert.ok(y.fielded(0, u) <= 1, 'AI in a player seat obeys too'); assert.ok(y.units(0).every((e) => ['vowblade', 'thistle'].includes(e.unit))); y.ev = []; }
  });
  await check('16. Storage: goods pile up while the server and player are away, stop at a day\'s worth, and are paid out once', async () => {
    await a.act('terr_rename', { tile: k0, name: 'Far Mill' }); for (const c of [a, b]) c.close(); await sleep(100); await halt(S); const d = disk(S), e = d.empires.e_ana, t = d.world.terr, full = e.home; assert.equal(t[k0].lvl, 3); assert.deepEqual(t[k0].g, { p_ana: { vowblade: 20 } });
    for (const k in t) if (d.world.tiles[k] === e.id) { t[k].at = Date.now() - 2 * HOUR; t[k].store = {}; } t[full].at = Date.now() - 500 * HOUR; const late = Object.keys(t).find((k) => t[k].build && d.world.tiles[k] === e.id); t[late].build = { to: 2, at: 1, until: Date.now() - HOUR }; d.empires.e_old.incomeAt = 1; fs.writeFileSync(file(S), JSON.stringify(d));
    const S2 = await boot(PORT + 23, 'terr', env), c = await new Client('Ana').open(PORT + 23, { token: S.tokens.Ana }), rows = (await c.act('territories')).list, row = (k) => rows.find((r) => r.k === k), y = T.yields(k0), L3 = 1.5 * (1 + R.gatherBonus(20)); assert.equal(row(k0).name, 'Far Mill');
    for (const m in y) close(row(k0).store[m], y[m] * L3 * 2, `two hours of ${m}`, 0.2); for (const [m, n] of Object.entries(T.yields(full))) close(row(full).store[m], n * 24, 'a full storage stops', 0.02); assert.equal(row(late).level, 2, 'the build finished while the server was off'); for (const [m, n] of Object.entries(T.yields(late))) close(row(late).store[m], n * 1 + n * 1.25, 'an hour at each level', 0.1);
    const before = structuredClone(c.profile), want = {}; for (const r of rows) for (const [m, n] of Object.entries(r.store)) want[m] = (want[m] || 0) + Math.floor(n + 1e-9); const one = await c.act('terr_collect', { tile: k0, n: 99999, got: { wood: 1e6 } }); for (const m in y) assert.equal(one.got[m] || 0, Math.floor(row(k0).store[m] + 1e-9)); await c.no('terr_collect', { tile: k0 }, /nothing to collect/); const all = await c.act('terr_collect'); await sleep(60);
    for (const m of [...D.MATS, 'gold', 'shards']) { const got = (one.got[m] || 0) + (all.got[m] || 0), now = D.MATS.includes(m) ? c.profile.mats[m] - before.mats[m] : c.profile[m] - before[m]; assert.equal(got, now, `${m} arrives once`); assert.ok(Math.abs(got - (want[m] || 0)) <= 1, `${m}: ${got} of ${want[m]}`); } await c.no('terr_collect', {}, /nothing to collect/);
    const save = c.save, was = (await c.act('territories')).list; c.close(); await halt(S2);
    const S3 = await boot(PORT + 23, 'terr-wiped', { ...env, WORLD_SEED: '4242' }), r = await new Client('Ana').open(PORT + 23, { token: S.tokens.Ana, save }), back = (await r.act('territories')).list; assert.deepEqual(back.map((t) => [t.k, t.level, t.name, t.mine]).sort(), was.map((t) => [t.k, t.level, t.name, t.mine]).sort(), 'the signed save brings levels, names, and garrisons back after a lost disk'); r.close(); await halt(S3);
  });
  await check('16. Old saves: land earned under the old rules is paid out once, then every territory starts at level 1', async () => {
    const people = { Oli: { flag: 'Oli Land', land: 4, army: { vowblade: 30 }, mats: mats(0) } }, { db, tokens } = seedDB(people, seed), dir = path.join(TMP, 'terr-old'), e = db.empires.e_oli; e.incomeAt = Date.now() - 10 * HOUR; fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'db.json'), JSON.stringify(db));
    const s = await boot(PORT + 24, 'terr-old', env), c = await new Client('Oli').open(PORT + 24, { token: tokens.Oli }), held = [c.profile.flag.home, ...c.profile.flag.land], due = {}; for (const k of held) for (const [m, n] of Object.entries(T.yields(k))) due[m] = (due[m] || 0) + n * 10; for (const m of D.MATS) close(c.profile.mats[m], due[m] || 0, `old income of ${m}`, 1.01);
    const rows = (await c.act('territories')).list; assert.equal(rows.length, 5); for (const t of rows) { assert.deepEqual([t.level, t.soldiers, t.build, t.name], [1, 0, null, W.tileName(t.k)]); assert.ok(Object.values(t.store).every((n) => n < 0.1)); } assert.equal(c.profile.army.vowblade, 30); assert.ok(c.profile.deck.every((u) => c.profile.army[u] >= 1)); assert.ok(fs.existsSync(path.join(dir, 'db.before-territories.json')), 'the old save is kept'); const had = { ...c.profile.mats }; c.close(); await halt(s);
    const s2 = await boot(PORT + 24, 'terr-old', env), c2 = await new Client('Oli').open(PORT + 24, { token: tokens.Oli }); assert.deepEqual(c2.profile.mats, had, 'and never again'); c2.close(); await halt(s2);
  });
};
const landwar = async () => {
  const army = { vowblade: 200, reedbow: 60 }; let S = await boot(PORT + 25, 'landwar', { FAST_BATTLE: '1', SAVE_SECRET: 'terr-test' }, { Atk: { flag: 'Atk Land', army, land: 2, units: ['vowblade'], gold: 9000, mats: mats(9000) }, Def: { flag: 'Def Land', army, land: 3, xp: 900, gold: 90000, earnedGems: 9000, mats: mats(90000) }, Cap: { flag: 'Cap Land', open: true, army, land: 2 }, Mem: { flag: 'Mem Land', army, land: 2 } }, { worldSeed: 4242 }), T = W.worldFor(4242);
  S = await linkBorders(S, PORT + 25, 'landwar', { FAST_BATTLE: '1', SAVE_SECRET: 'terr-test' }, [['e_atk', 'e_def']]);
  const a = await S.as('Atk'), d = await S.as('Def'); let tile, end1;
  await check('17. Defence: the land at stake, its level, and its garrison make the base harder to break', async () => {
    const plain = d.profile.flag.base.max; tile = [...d.profile.flag.land].sort((x, y) => W.tileDist(x, a.profile.flag.home) - W.tileDist(y, a.profile.flag.home))[0];
    for (const l of [2, 3, 4, 5]) { await d.act('terr_upgrade', { tile, to: l }); await d.act('terr_speedup', { tile }); } await d.act('terr_assign', { tile, unit: 'vowblade', n: 40 }); await d.act('terr_assign', { tile, unit: 'reedbow', n: 10 }); const row = (await d.act('territories')).list.find((t) => t.k === tile), bonus = R.defence(5, 50); close(bonus, 0.12 + 0.25, 'level 5 and 50 soldiers', 1e-9); close(row.defence.hp, bonus, 'as the screen shows', 1e-9); assert.equal(row.defence.guards, 2);
    d.close(); await sleep(150); await a.act('war_declare', { target: d.profile.flag.id, wager: { type: 'land', amount: 1 } }); const m = await a.wait('match_start'); assert.equal(m.st.bases[1].max, plain + Math.round(plain * bonus)); assert.equal(m.st.bases[1].hp, m.st.bases[1].max); assert.deepEqual([m.bases[1].land.level, m.bases[1].land.soldiers, m.bases[1].land.guards], [5, 50, 2]); assert.equal(m.st.bases[0].max, a.profile.flag.base.max, 'the attacker staked plain level 1 land, which adds nothing');
    const t = await a.wait('turn'), guards = t.st.ents.filter((e) => e.t === 1 && e.k === 'u'); assert.deepEqual(guards.map((e) => e.u).sort(), ['reedbow', 'vowblade'], 'stationed soldiers stand on the field before anyone deploys'); await a.act('surrender'); const end = await a.wait('match_end'); assert.equal(end.win, false); end1 = end.result.stake.land; await a.until((p) => p.flag.tiles === 3, 'the attacker lost a territory instead');
    // The engine itself: the same attack against the same fort, with and without the garrisoned land.
    const fight = async (d) => { let won = 0; for (let i = 0; i < 60; i++) { if (i % 8 === 0) await sleep(0); const b = { tier: 1, lvl: 1, hp: 1200, max: 1200 }, deep = d ? { ...b, hp: 1200 + Math.round(1200 * R.defence(8, 60)), max: 1200 + Math.round(1200 * R.defence(8, 60)), troops: ['vowblade', 'reedbow', 'gatewarden'].map((unit) => ({ unit, lvl: 4 })) } : { ...b }, deck = ['vowblade', 'reedbow', 'gatewarden', 'thistle', 'emberacolyte', 'mossmender'], s = new Tactics({ players: [0, 1].map((team) => makeAI({ team, level: 4, deck })), bases: [b, deep], weather: D.WEATHER[0], seed: i }); playOut(s); if (s.over.winner === 0) won++; } return won; }, bare = await fight(false), held = await fight(true); assert.ok(held < bare - 8, `attackers win ${bare} of 60 against bare land and ${held} against a garrisoned one`);
  });
  await check('17. Defence: a lost territory sends its garrison home, hands over its goods, and drops a level. The outer works absorb damage first', async () => {
    a.close(); await sleep(120); await halt(S); const file = path.join(S.dir, 'db.json'), db = JSON.parse(fs.readFileSync(file, 'utf8')); db.empires.e_def.shields = {}; for (const k of a.profile.flag.land.concat(end1)) if (db.world.tiles[k] === 'e_def') db.world.tiles[k] = 'e_atk'; db.empires.e_def.base.dmg = { walls: 100 }; db.world.terr[tile].store = { wood: 77.5 }; db.world.terr[tile].at = Date.now(); db.world.terr[tile].build = { to: 6, at: Date.now(), until: Date.now() + HOUR }; fs.writeFileSync(file, JSON.stringify(db));
    const S2 = await boot(PORT + 25, 'landwar', { FAST_BATTLE: '1', SAVE_SECRET: 'terr-test' }), on = (n) => new Client(n).open(PORT + 25, { token: S.tokens[n] }), x = await on('Atk'), y = await on('Def'), wood = y.profile.mats.wood, hp = y.profile.flag.base.hp; await x.act('war_declare', { target: y.profile.flag.id, wager: { type: 'land', amount: 1 } }); const ms = await y.wait('match_start'); const [e, ye] = await Promise.all([x.play(), y.play({ passive: true })]); assert.ok(e.win); const last = x.log.findLast((m) => m.st)?.st.bases[1], works = ms.bases[1].land.hp, lost = Math.max(0, last.max - 100 - last.hp - works); assert.ok(works > 400 && last.hp < last.max - 100, `the base was hit: ${JSON.stringify([works, last, e.reason, e.rounds, ms.st.bases])}`); assert.equal(ye.result.base.lost, last.hp > 0 ? lost : hp, 'the outer works take the first blows'); assert.deepEqual(e.result.stake.land, [tile], 'the land that was fought over is the land that changes hands');
    await y.until((p) => !p.stationed.vowblade && !p.stationed.reedbow, 'the garrison retreats to its owner'); assert.equal(y.profile.army.vowblade, 200, 'and nobody is lost'); assert.ok(y.profile.mats.wood >= wood + 77); if (last.hp > 0) assert.equal(y.profile.flag.base.hp, hp - lost); const row = (await x.act('territories')).list.find((t) => t.k === tile); assert.deepEqual([row.level, row.soldiers, row.build, row.name], [4, 0, null, W.tileName(tile)]); await y.no('terr_recall', { tile }, /does not own/); x.close(); y.close();
    S.two = S2; S.on = on;
  });
  await check('17. Shared Flags: members station their own soldiers, goods go to the treasury, and leaving takes only your own soldiers along', async () => {
    const c = await S.on('Cap'), m = await S.on('Mem'), mine = m.profile.flag.home, fid = c.profile.flag.id; await m.act('terr_assign', { tile: mine, unit: 'vowblade', n: 5 }); await m.act('flag_join', { id: fid }); await m.until((p) => p.flag.id === fid && !p.stationed.vowblade, 'the old garrison marches along'); await m.no('terr_assign', { tile: mine, unit: 'vowblade', n: 1 }, /does not own/);
    const tile = m.profile.flag.land[0]; await c.act('terr_assign', { tile, unit: 'vowblade', n: 6 }); await m.no('terr_assign', { tile, unit: 'vowblade', n: 5 }, /room for 4/); await m.act('terr_assign', { tile, unit: 'vowblade', n: 4 }); const row = (await m.act('territories')).list.find((t) => t.k === tile); assert.deepEqual([row.soldiers, row.mine, row.all], [10, { vowblade: 4 }, { vowblade: 10 }]); await m.no('terr_recall', { tile, unit: 'vowblade', n: 5 }, /Only 4/); await m.no('terr_upgrade', { tile }, /rank/); await m.no('terr_rename', { tile, name: 'Not Yours' }, /rank/);
    await m.act('flag_leave'); await m.until((p) => p.flag.id !== fid && !p.stationed.vowblade, 'left'); const left = (await c.act('territories')).list.find((t) => t.k === tile); assert.deepEqual([left.soldiers, left.mine], [6, { vowblade: 6 }]); await m.act('flag_join', { id: fid }); c.close(); m.close(); await sleep(120); await halt(S.two);
    const file = path.join(S.dir, 'db.json'), db = JSON.parse(fs.readFileSync(file, 'utf8')); for (const r of Object.values(db.world.terr)) r.at = Date.now() - 5 * HOUR; fs.writeFileSync(file, JSON.stringify(db)); const S3 = await boot(PORT + 25, 'landwar', { SAVE_SECRET: 'terr-test' }), q = await S.on('Mem'), had = { ...q.profile.mats }, r = await q.act('terr_collect'); assert.ok(r.treasury); await sleep(60); assert.deepEqual(q.profile.mats, had); for (const [g, n] of Object.entries(r.got)) assert.ok(q.profile.flag.treasury[g] >= n, g);
    await q.act('flag_leave'); await q.until((p) => p.flag.id !== fid, 'home again'); await q.no('terr_collect', {}, /nothing to collect/); q.close(); await halt(S3);
  });
};


const bordering = async () => {
  let S = await boot(PORT + 26, 'bordering', { FAST_BATTLE: '1' }, {
    FarA: { ...strong, flag: 'Far Alpha', gold: 500, mats: mats(600), earnedGems: 100 },
    FarB: { ...strong, flag: 'Far Beta', xp: 900, mats: mats(600) },
    AllyC: { ...strong, flag: 'Ally Gamma', mats: mats(600) },
  });
  await check('18. Bordering wars: non-bordering war and alliance target are refused, while bosses and Find Match wagers still work', async () => {
    const [a, b, c] = await Promise.all(['FarA', 'FarB', 'AllyC'].map(S.as));
    const wager = { type: 'mats', mat: 'stone', amount: 25 };
    assert.ok(!a.profile.flag.bordering.includes('e_farb'), 'not bordering initially');
    await a.no('war_declare', { target: 'e_farb', wager }, /Not bordering your or your allies' land/);
    const info = await a.act('war_info', { id: 'e_farb' });
    assert.match(info.why, /Not bordering your or your allies' land/);
    const { id: alId } = await a.act('al_create', { name: 'Border Watch', tag: 'BDRW', emblem: 'shield' });
    await c.act('al_join', { id: alId });
    await a.no('al_target', { id: 'e_farb' }, /Not bordering your or your allies' land/);
    await a.act('boss_solo', { boss: 'grubnok' }); await a.wait('match_start'); await a.act('surrender'); await a.wait('match_end');
    await a.act('queue', { mode: '1v1', wager: { type: 'gems', amount: 10 } }); await a.act('queue_cancel');
    for (const x of [a, b, c]) x.close();
  });
  await check('18. Bordering wars: an alliance member bordering the target at huge infinite coordinates unlocks Declare War', async () => {
    await halt(S);
    const file = path.join(S.dir, 'db.json'), db = JSON.parse(fs.readFileSync(file, 'utf8'));
    db.world.tiles['-50000,50000'] = 'e_allyc';
    db.world.tiles['-49999,50000'] = 'e_farb';
    fs.writeFileSync(file, JSON.stringify(db));
    const S2 = await boot(PORT + 26, 'bordering', { FAST_BATTLE: '1' });
    const a = await new Client('FarA').open(PORT + 26, { token: S.tokens.FarA });
    assert.ok(a.profile.flag.bordering.includes('e_farb'), 'ally bordering tile at -50000,50000 counts');
    await a.act('war_declare', { target: 'e_farb', wager: { type: 'mats', mat: 'stone', amount: 25 } });
    const ms = await a.wait('match_start'); assert.equal(ms.kind, 'war');
    await a.act('surrender'); await a.wait('match_end');
    a.close(); await halt(S2);
  });
};

const warlevels = async () => {
  let S = await boot(PORT + 27, 'warlevels', { FAST_BATTLE: '1' }, {
    High: { ...strong, flag: 'High Crown', xp: 900, mats: mats(600) },
    EqA: { ...strong, flag: 'Equal One', xp: 900, mats: mats(600) },
    Low: { ...strong, flag: 'Low Shire', mats: mats(600) },
  });
  S = await linkBorders(S, PORT + 27, 'warlevels', { FAST_BATTLE: '1' }, [['e_high', 'e_low'], ['e_high', 'e_eqa']]);
  await check('19. War level rules: higher defender cannot decline; higher/equal declarer allows Accept or Decline with no penalty', async () => {
    const [hi, eq, lo] = await Promise.all(['High', 'EqA', 'Low'].map(S.as));
    const wager = { type: 'mats', mat: 'stone', amount: 25 };
    // A) Declarer higher level than defender -> defender gets Accept/Decline; declining cancels with no penalty
    const infoLow = await hi.act('war_info', { id: 'e_low' });
    assert.equal(infoLow.canDecline, true, 'lower-level defender can decline');
    hi.mark(); lo.mark();
    const res1 = await hi.act('war_declare', { target: 'e_low', wager });
    assert.equal(res1.started, false); assert.equal(res1.canDecline, true);
    const call1 = await lo.wait('war_call');
    assert.equal(call1.canDecline, true); assert.equal(call1.side, 1); assert.equal(call1.lead, true);
    await hi.no('war_now', { id: res1.id }, /Waiting for the defender/);
    await lo.act('war_decline', { id: call1.id });
    await hi.wait('war_off');
    assert.equal(lo.profile.mats.stone, 600, 'no penalty on decline');
    assert.equal(hi.profile.mats.stone, 600, 'attacker keeps stake on decline');
    // B) Equal levels -> defender gets Accept/Decline, can decline (no penalty) OR accept
    const infoEq = await hi.act('war_info', { id: 'e_eqa' });
    assert.equal(infoEq.canDecline, true, 'equal-level defender can decline');
    hi.mark(); eq.mark();
    const res2 = await hi.act('war_declare', { target: 'e_eqa', wager });
    const call2 = await eq.wait('war_call');
    assert.equal(call2.canDecline, true);
    await eq.act('war_decline', { id: call2.id });
    await hi.wait('war_off');
    hi.mark(); eq.mark();
    const res3 = await hi.act('war_declare', { target: 'e_eqa', wager });
    const call3 = await eq.wait('war_call');
    await eq.act('war_accept', { id: call3.id });
    const [mHi, mEq] = await Promise.all([hi.wait('match_start'), eq.wait('match_start')]);
    assert.equal(mHi.kind, 'war'); assert.equal(mEq.war.defending, true);
    await eq.act('surrender'); await hi.wait('match_end'); await sleep(50);
    // C) Defender higher level than declarer -> defender CANNOT decline
    const infoHi = await lo.act('war_info', { id: 'e_high' });
    assert.equal(infoHi.canDecline, false, 'higher-level defender cannot decline');
    lo.mark(); hi.mark();
    const res4 = await lo.act('war_declare', { target: 'e_high', wager, rally: true });
    assert.equal(res4.canDecline, false);
    const call4 = await hi.wait('war_call');
    assert.equal(call4.canDecline, false);
    await hi.no('war_decline', { id: call4.id }, /cannot decline/);
    await lo.act('war_now', { id: res4.id });
    await Promise.all([lo.wait('match_start'), hi.wait('match_start')]);
    await lo.act('surrender'); await hi.wait('match_end');
    for (const x of [hi, eq, lo]) x.close();
  });
  await halt(S);
};

/* ------------------------------------------------- 18. the Wild Horde */
const hunt = async () => {
  const beast = (u) => !!D.UNITS[u]?.monster, LAND = (amount) => ({ mode: '1v1', wager: { type: 'land', amount } });
  await check('18. Wild Horde: six beasts exist only as monsters, never in packs, rosters, perks, or ordinary AI decks', async () => {
    assert.deepEqual([...D.MONSTERS].sort(), ['ashdrake', 'cragwurm', 'galehawk', 'mirefang', 'stonegolem', 'thornbeast']); assert.equal(D.ROSTER.length, 75); assert.ok(D.ROSTER.every((u) => !beast(u))); assert.ok(D.STARTERS.every((u) => !beast(u)));
    for (const r of D.RARITY_KEYS) assert.ok(D.packPool(r).length && D.packPool(r).every((u) => !beast(u)), r);
    for (const m of D.MONSTERS) { const u = D.UNITS[m], b = fs.readFileSync(path.join(ROOT, 'public/assets/monsters', m + '.png')); assert.ok(u.monster && !u.token && !D.PERKS[m] && u.hp > 0 && u.dmg > 0, m); assert.equal(b.toString('latin1', 1, 4), 'PNG'); assert.equal(b[25], 6, m + ' is transparent'); }
    assert.ok(D.UNITS.ashdrake.fly && D.UNITS.galehawk.fly && D.UNITS.ashdrake.proj === 'fire'); assert.ok([1, 5, 10, 15].every((l) => Array.from({ length: 20 }, () => makeAI({ team: 1, level: l })).every((p) => p.deck.every((u) => !beast(u))))); assert.ok(D.GUARDS.every((u) => !beast(u)) && D.DEN_GUARDS.every(beast));
  });
  await check('18. Wild Horde: it grows smoothly with the deck level and with the land at stake', async () => {
    const pow = (l, n) => { const h = makeHorde({ team: 1, level: l, land: n, fort: 1 }); assert.ok(h.deck.length && h.deck.every(beast)); assert.equal(h.crafts, 0); return D.MONSTERS.reduce((a, m) => a + D.unitStats(m, h.levels[m]).hp, 0) * h.cpMul; };
    for (const n of [1, 2, 3]) for (let l = 1; l < 15; l += 0.5) { const k = pow(l + 0.5, n) / pow(l, n); assert.ok(k > 1.02 && k < 1.07, `level ${l}: ${k}`); } for (const l of [1, 8, 15]) assert.ok(pow(l, 1) < pow(l, 2) && pow(l, 2) < pow(l, 3));
    const fort = 50, base = () => ({ tier: 10, lvl: 5, max: D.fortMax(fort), hp: D.fortMax(fort) }), s = new Tactics({ players: [makeAI({ team: 0, level: 15, fort }), makeHorde({ team: 1, level: 15, land: 3, fort })], bases: [base(), { ...base(), den: true }], weather: D.WEATHER[0] }); s.nextTurn();
    assert.ok(s.units(1).length && s.units(1).every((e) => beast(e.unit)), 'even the highest fort is guarded by beasts'); assert.ok(s.units(0).every((e) => !beast(e.unit))); assert.ok(s.bases[1].def.every((g) => g.proj === 'stone') && s.bases[0].def.some((g) => g.proj !== 'stone'), 'a den throws boulders, a fort keeps its guns'); playOut(s); assert.ok(s.over);
    const met = new Set(); for (let i = 0; i < 24; i++) { const b = () => ({ tier: 2, lvl: 1, max: D.baseMax(2), hp: D.baseMax(2) }), x = new Tactics({ players: [makeAI({ team: 0, level: 5, tier: 2 }), makeHorde({ team: 1, level: 5, land: 1, fort: 6 })], bases: [b(), { ...b(), den: true }], weather: D.WEATHER[i % 7], seed: i }), born = x.born.bind(x); x.born = (e) => { if (e.team === 1) met.add(e.unit || e.kind); return born(e); }; playOut(x); } assert.deepEqual([...met].sort(), [...D.MONSTERS].sort(), 'all six take the field, and nothing else does');
  });
  const elite = { ...strong, lvl: 2, army: Object.fromEntries(D.ROSTER.map((u) => [u, 900])), deck: ['vowblade', 'reedbow', 'duskblade', 'emberacolyte', 'gatewarden', 'dawnwing'], fac: { forge: 1, spire: 20, walls: 1 }, tier: 4, xp: 9000, land: 6, mats: mats(90000) };
  const S = await boot(PORT + 40, 'hunt', { FAST_BATTLE: '1' }, { Ada: { ...elite, flag: 'Ada Flag' }, Bo: { ...strong, flag: 'Bo Flag', land: 3, mats: mats(500) }, Cid: { flag: 'Cid Flag', land: 0 }, Dee: { flag: 'Dee Flag', land: 3, earnedGems: 100 } }), [a, b, c, d] = await Promise.all(['Ada', 'Bo', 'Cid', 'Dee'].map(S.as)), owned = async (x) => { const m = await x.act('map'); return Object.keys(m.tiles).filter((k) => m.tiles[k] === x.profile.flag.id); };
  await check('18. Wager Land: starts at once without a queue, even with two players asking, against beasts alone', async () => {
    await a.no('queue', LAND(4), /1 to 3/); await c.no('queue', LAND(1), /do not hold that much land/);
    const t = Date.now(); await Promise.all([a.act('queue', LAND(1)), b.act('queue', LAND(1))]); const [x, y] = await Promise.all([a.wait('match_start'), b.wait('match_start')]); assert.ok(Date.now() - t < 1000, `took ${Date.now() - t}ms`); assert.notEqual(x.room, y.room, 'they are not paired with each other');
    for (const [p, m] of [[a, x], [b, y]]) { assert.ok(!p.log.some((z) => z.t === 'queue'), 'never queued'); assert.ok(m.wild && m.players[1].ai && m.players[1].name === 'Wild Horde' && m.bases[1].den && !m.human); assert.deepEqual([m.stake.type, m.stake.amount], ['land', 1]); await assert.rejects(p.act('queue_now'), /not searching/); }
  });
  await check('18. Wager Land: losing costs exactly the stake and never the home tile', async () => {
    const before = await owned(b), home = b.profile.flag.home; await b.act('surrender'); let e = await b.wait('match_end'); assert.ok(!e.win && e.result.stake.land.length === 1); let now = await owned(b); assert.equal(now.length, before.length - 1); assert.ok(now.includes(home));
    b.mark(); await b.until((p) => p.flag.tiles === now.length, 'land updated'); await b.act('queue', LAND(now.length - 1)); await b.wait('match_start'); await b.act('surrender'); e = await b.wait('match_end'); now = await owned(b); assert.deepEqual(now, [home]); b.mark(); await b.no('queue', LAND(1), /do not hold that much land/);
  });
  await check('18. Wager Land: every foe that takes the field is a beast, and a win claims the staked unclaimed land', async () => {
    const seen = new Set(); let won = null, games = 0;
    for (const n of [1, 3, 2, 1, 3, 2, 1, 1]) {
      if (games) { const b = a.profile.flag.base; if (b.hp < b.max) { await a.act('base_repair', { part: 'all', pay: 'mats' }); await a.until((p) => p.flag.base.hp === p.flag.base.max, 'repaired'); } a.mark(); await a.act('queue', LAND(n)); } const stake = games ? n : 1, before = await owned(a), map = (await a.act('map')).tiles, e = await a.play(); games++; if (process.env.HUNT_LOG) console.log('   hunt', stake, e.win, e.rounds, e.reason);
      for (const m of a.log) { for (const u of m.st?.ents || []) if (u.t === 1 && u.k === 'u') seen.add(u.u); assert.ok(!(m.st?.ents || []).some((u) => u.t === 1 && u.k === 's'), 'beasts build nothing'); }
      const after = await owned(a), got = after.filter((k) => !before.includes(k)); if (e.win) { assert.equal(got.length, stake); assert.deepEqual([...e.result.stake.land].sort(), got.sort()); assert.ok(got.every((k) => !map[k]), 'it was nobody\'s land'); assert.ok(e.result.stake.won); won = Math.max(won || 0, stake); if (won > 1) break; } else if (!e.draw) assert.equal(after.length, before.length - stake);
      await a.until((p) => p.flag.tiles === after.length, 'land updated');
    }
    assert.ok(won, `a strong army beats the horde within ${games} battles`); assert.ok(seen.size); for (const u of seen) assert.ok(beast(u), u);
    assert.ok(Object.keys(a.profile.units).every((u) => !beast(u)) && Object.keys(a.profile.army).every((u) => !beast(u))); a.mark(); await a.no('setDeck', { deck: ['thornbeast', ...a.profile.deck.slice(1)] }, /locked/);
  });
  await check('18. Other wagers still search: gems and friendly matches queue and pair people as before', async () => {
    d.mark(); a.mark(); await d.act('queue', { mode: '1v1', wager: { type: 'gems', amount: 10 } }); await d.wait('queue'); await sleep(250); assert.ok(!d.log.some((m) => m.t === 'match_start')); d.mark(); await d.act('queue', { mode: '1v1', wager: { type: 'friendly' } }); await d.wait('queue'); await a.act('queue', { mode: '1v1', wager: { type: 'friendly' } });
    const [x, y] = await Promise.all([d.wait('match_start'), a.wait('match_start')]); assert.equal(x.room, y.room); assert.ok(!x.wild && x.human && !x.bases.some((q) => q.den)); await d.act('surrender'); await a.wait('match_end');
    d.mark(); await d.act('queue', { mode: '1v1', wager: { type: 'gems', amount: 10 } }); await d.act('queue_now'); const z = await d.wait('match_start'); assert.ok(!z.wild && z.players[1].ai); await d.act('surrender'); await d.wait('match_end');
    d.mark(); await d.act('queue', { mode: '1v1', wager: { type: 'gems', amount: 10 } }); await d.wait('queue'); await d.act('queue', LAND(1)); assert.ok((await d.wait('match_start')).wild, 'a land wager replaces a search that was running'); await d.act('surrender'); await d.wait('match_end'); await sleep(150); assert.ok(!d.log.slice(d.log.findLastIndex((m) => m.t === 'match_end')).some((m) => m.t === 'queue'), 'and the search is gone');
  });
  for (const x of [a, b, c, d]) x.close(); await halt(S);
};
const moves = () => check('19. Animation: poses breathe, stride, strike on time, flinch, and fall, for soldiers, beasts, and bosses', async () => {
  const at = (e, now) => A.pose({ id: 3, k: 'u', born: -1e5, ...e }, now), fine = (p) => { for (const [k, v] of Object.entries({ ...p, ...p.bend, bend: 0 })) assert.ok(Number.isFinite(v), k); return p; };
  const breaths = Array.from({ length: 60 }, (_, i) => fine(at({}, i * 50)).bend.breath); assert.ok(Math.max(...breaths) > 0.02 && Math.min(...breaths) < -0.02); assert.notEqual(at({ id: 1 }, 500).bend.breath, at({ id: 2 }, 500).bend.breath, 'never in step');
  assert.ok(Array.from({ length: 60 }, (_, i) => at({ fly: true }, i * 50)).every((p) => p.lift > 0.15 && p.bend.flap > 0), 'flyers hover'); const hops = Array.from({ length: 21 }, (_, i) => fine(at({ walk: i / 20 }, 500))); assert.ok(Math.max(...hops.map((p) => p.lift)) > 0.08 && hops.every((p) => p.rot > 0)); assert.ok(hops[0].lift < 0.01);
  const swing = (ms) => fine(at({ clip: { kind: 'melee', x: 1, y: 0, t0: 0 } }, ms)).x; assert.ok(swing(120) < -0.1, 'pulls back first'); assert.ok(swing(A.MELEE_HIT) > 0.4, 'the lunge arrives with the blow'); assert.equal(swing(2000), 0); assert.ok(fine(at({ clip: { kind: 'ranged', x: 1, y: 0, t0: 0 } }, A.RELEASE + 20)).x < -0.05, 'recoil'); for (const kind of ['cast', 'heal', 'special']) assert.ok(fine(at({ clip: { kind, x: 0, y: 0, t0: 0 } }, 300)).glow > 0.5, kind);
  const f = fine(at({ hit: 1, hitX: 1, hitY: 0 }, 20)), r = at({ hit: 1, hitX: 1, hitY: 0 }, 130); assert.ok(f.flash > 0.5 && f.x > 0.05 && r.flash === 0 && r.hurt > 0.2, 'white, then red'); for (const boss of [0, 1]) { const T = boss ? A.BOSS_DYING : A.DYING, go = (q) => fine(at({ boss, dying: 1, hitX: 1, hitY: 0 }, 1 + T * q)); assert.ok(go(0.1).alpha === 1 && go(0.55).alpha === 1 && Math.abs(go(0.7).rot) > 1 && go(1).alpha === 0, 'it collapses before it fades'); }
  assert.equal(A.pose({ id: 3, k: 'u', born: -1e5 }, 500, true).bend, null, 'calm for players who ask for less motion');
  assert.deepEqual([A.styleOf('vowblade', null), A.styleOf('reedbow', 'arrow'), A.styleOf('emberacolyte', 'fire'), A.styleOf('ashdrake', 'fire'), A.styleOf('mirefang', null)], ['melee', 'ranged', 'cast', 'ranged', 'melee']);
});

const sections = async () => {
  const total = (o) => Object.values(o).reduce((a, n) => a + n, 0), seeded = (n) => () => (n = (n * 16807) % 2147483647) / 2147483647;
  await check('20. Fort sections: each hit breaks a random section still standing, and nothing is lost or counted twice', async () => {
    const max = D.fortMax(11), roll = seeded(7), seen = new Set(); let base = { tier: 3, lvl: 1, dmg: {} }, lost = 0; assert.deepEqual(Object.keys(D.PARTS), D.PART_KEYS); assert.equal(D.scars(base, max), null);
    while (D.standing(base, max).length) { const up = D.standing(base, max), n = 37, h = D.strikeBase(base, n, max, roll); assert.ok(up.includes(h.part), 'only a section that still stands is struck'); assert.ok(total(h.hit) === n || !D.standing(h, max).length); base = { ...base, dmg: h.dmg }; lost += total(h.hit); seen.add(h.part); assert.equal(total(base.dmg), lost); for (const k of D.PART_KEYS) assert.ok((base.dmg[k] || 0) <= D.partMax(k, max)); }
    assert.equal(seen.size, D.PART_KEYS.length, 'every section gets hit'); assert.ok(D.baseHp(base, max) <= 1); assert.deepEqual(D.scars(base, max), [1, 1, 1]); assert.equal(D.strikeBase(base, 50, max, roll).part, null);
    const firsts = new Set(Array.from({ length: 40 }, () => D.strikeBase({ dmg: {} }, 10, max).part)); assert.equal(firsts.size, D.PART_KEYS.length, 'and no section always goes first');
    for (const k of D.PART_KEYS) { const hurt = { tier: 3, lvl: 1, dmg: { [k]: 100 } }, c = D.repairCost(hurt, max, k); assert.equal(c.hp, 100); assert.deepEqual(Object.keys(c.mats).sort(), Object.keys(D.PARTS[k].per100).sort(), `${k} has its own materials`); assert.ok(Object.values(c.mats).every((n) => n > 0) && c.gems > 0, `${k} can be paid in gems`); for (const o of D.PART_KEYS) if (o !== k) assert.equal(D.repairCost(hurt, max, o).hp, 0); }
    assert.equal(new Set(D.PART_KEYS.map((k) => JSON.stringify(D.PARTS[k].per100))).size, D.PART_KEYS.length, 'no two lists are alike');
  });
  await check('20. Fort sections in battle: every blow names its section, outer works soak first, and a seed replays exactly', () => {
    const fight = (seed, extra = {}) => { const sim = new Tactics({ players: [makeAI({ team: 0, level: 4 }), makeAI({ team: 1, level: 4 })], bases: [0, 1].map(() => ({ tier: 3, lvl: 1, max: 3600, hp: 3600, castle: null, ...extra })), weather: D.WEATHER[1], seed }); for (let i = 0; i < 30; i++) sim.hurt({ base: true, team: 1 }, 60); return { sim, b: sim.bases[1], ev: sim.takeEvents().filter((e) => e[0] === 'hb') }; };
    const { sim, b, ev } = fight(5); assert.equal(ev.length, 30); assert.ok(ev.every((e) => D.PART_KEYS.includes(e[4]) && e[5].length === 3)); assert.equal(new Set(ev.map((e) => e[4])).size, 3); assert.equal(total(b.struck), b.start - b.hp); assert.deepEqual(b.struck, b.dmg); assert.deepEqual(sim.state().bases[1].scars, ev.at(-1)[5]); assert.deepEqual(sim.state().bases[0].scars, [0, 0, 0]);
    const parts = (s) => fight(s).ev.map((e) => e[4]).join(); assert.equal(parts(5), parts(5)); assert.notEqual(parts(5), parts(6)); const old = { walls: 1440 }, worn = fight(5, { hp: 2160, dmg: old }); assert.ok(worn.ev.every((e) => e[4] !== 'walls'), 'a wall already down is never hit'); assert.deepEqual(old, { walls: 1440 }, 'the saved fort is only changed when the battle is settled');
    const w = fight(5, { works: 600, max: 4200, hp: 4200 }); assert.equal(total(w.b.struck), w.b.start - w.b.hp - 600); sim.hurt({ base: true, team: 1 }, 1e6); const end = sim.takeEvents().find((e) => e[0] === 'hb'); assert.equal(end[3], 0); assert.deepEqual(end[5], [1, 1, 1]); assert.equal(sim.over.reason, 'base');
  });
  const S = await boot(PORT + 70, 'sections', { FAST_BATTLE: '1' }, { sam: { flag: 'Sam Walls', tier: 2, xp: 900, gold: 9000, earnedGems: 9000, mats: { wood: 4000, stone: 5000, iron: 3000, food: 3000 }, dmg: { walls: 200 } } });
  await check('20. Fort sections are saved: battle damage stays where it landed, and each section is repaired with its own materials or gems', async () => {
    const k = await S.as('sam'), before = k.profile.flag.base; assert.equal(before.hp, before.max - 200); const hits = [], wounds = () => D.PART_KEYS.filter((p) => k.profile.flag.base.dmg[p] > 0); let sum = 200;
    for (let i = 0; i < 12 && (!hits.length || wounds().length < 2); i++) { // the blows are random, so keep fighting until a second section is hurt
      k.mark(); const took = () => k.log.filter((m) => m.t === 'resolve').flatMap((m) => m.ev.filter((e) => e[0] === 'hb' && e[1] === 0)); await k.act('practice', { mode: '1v1', difficulty: 'hard' }); const end = await k.play({ passive: true, stopWhen: () => took().length > 0 });
      for (const e of took()) { assert.ok(D.PART_KEYS.includes(e[4])); hits.push(e); sum += e[2]; } await k.until((p) => p.flag.base.hp === end.result.base.hp, 'damage saved');
      if (k.profile.flag.base.destroyed) { await k.act('base_repair', { part: 'all', pay: 'gems' }); await k.until((p) => !p.flag.base.destroyed, 'rebuilt'); hits.length = sum = 0; } // it fell in a single round: start over with a whole fort
    }
    assert.ok(hits.length);
    let b = k.profile.flag.base; assert.ok(!b.destroyed); assert.equal(total(b.dmg), sum); for (const e of hits) assert.ok(b.dmg[e[4]] > 0, e[4]); const scars = D.scars(b, b.max), m = await k.act('map', { lite: true }); assert.deepEqual(m.empires[k.profile.flag.id].scars, scars, 'the world map shows the same scars');
    const db = () => JSON.parse(fs.readFileSync(path.join(S.dir, 'db.json'), 'utf8')); const hurt = D.PART_KEYS.filter((p) => b.dmg[p] > 0); assert.ok(hurt.length >= 2);
    const [one, two] = hurt, cost = b.costs[one], had = { ...k.profile.mats }; await k.act('base_repair', { part: one, pay: 'mats' }); await k.until((p) => !p.flag.base.dmg[one], `${one} repaired`); for (const [x, n] of Object.entries(cost.mats)) assert.equal(k.profile.mats[x], had[x] - n, x); assert.ok(k.profile.flag.base.dmg[two] > 0, 'the other section still waits');
    const gems = k.profile.gems; await k.act('base_repair', { part: two, pay: 'gems' }); await k.until((p) => !p.flag.base.dmg[two], `${two} repaired`); assert.ok(k.profile.gems < gems); b = { ...k.profile.flag.base.dmg }; const id = k.profile.flag.id; k.close(); await halt(S); const saved = db().empires[id].base.dmg; for (const p of D.PART_KEYS) assert.equal(saved[p] || 0, b[p] || 0, `${p} on disk`);
  });
};
const sounds = () => check('21. Sound manifest: every cue is listed, and every file it names is there', () => {
  const dir = path.join(ROOT, 'public/assets/audio'), m = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')), cues = ['menu_theme', 'battle_theme', 'boss_theme', 'victory', 'defeat', 'impact', 'impact_heavy', 'slash', 'tag_drop', 'whoosh', 'hit_melee', 'hit_ranged', 'cast', 'cannon', 'fort_hit', 'fort_collapse', 'deploy', 'walk', 'coin', 'horn'];
  assert.deepEqual(Object.keys(m).sort(), [...cues].sort()); for (const [k, f] of Object.entries(m)) { assert.ok(f === null || (typeof f === 'string' && !f.includes('..')), k); if (f) assert.ok(fs.statSync(path.join(dir, f)).size > 1000, `${k}: ${f}`); } for (const k of ['menu_theme', 'impact', 'impact_heavy', 'slash', 'tag_drop', 'whoosh']) assert.equal(m[k], `${k}.mp3`);
  const code = fs.readFileSync(path.join(ROOT, 'public/js/audio.js'), 'utf8'); assert.ok(code.includes('/assets/audio/manifest.json')); for (const k of cues) assert.ok(new RegExp(`\\b${k}\\b`).test(code), `audio.js knows ${k}`);
});
const facing = () => check('22. Facing: pieces look where they go and strike, and turn through a narrow profile', () => {
  const e = A.face({ facingX: 1, facingY: 0 }, -60, 0); assert.deepEqual([e.facingX, e.facingY], [-1, 0]); A.face(e, 0, -50); assert.deepEqual([e.facingX, e.facingY], [-1, -1], 'straight up keeps the side'); A.face(e, 40, 40); assert.deepEqual([e.facingX, e.facingY], [1, 1]); A.face(e, 0, 0); assert.deepEqual([e.facingX, e.facingY], [1, 1]);
  const t = A.turn({ facingX: 1, facingY: 0 }, 0.016); assert.equal(t.yaw, 1); A.face(t, -1, 0); const path_ = Array.from({ length: 60 }, () => A.turn(t, 0.016).yaw); assert.ok(path_.some((y) => Math.abs(y) < 0.35) && path_.at(-1) === -1 && path_.every((y, i) => !i || y <= path_[i - 1])); A.face(t, 1, 0); assert.equal(A.turn(t, 0.016, true).yaw, 1, 'at once for players who ask for less motion');
  assert.ok(A.hitDelay({ k: 'u', boss: 1 }, null) > A.hitDelay({ k: 'u' }, null) && A.hitDelay({ k: 'u', boss: 1 }, 'fire') > A.hitDelay({ k: 'u' }, 'fire'), 'bosses wind up for longer'); const p = A.pose({ id: 1, k: 'u', born: -1e5 }, 100); assert.equal(A.pose({ id: 1, k: 'u', born: -1e5 }, 200, false, p), p, 'poses are reused');
  const blow = { id: 1, k: 'u', born: -1e5, clip: { kind: 'melee', x: 1, y: 0, t0: 0 } }, low = A.pose(blow, 130), hit = A.pose(blow, A.MELEE_HIT + 20); assert.ok(low.sy < 0.95 && low.sx > 1.02 && hit.sy < 0.95, 'squash on the wind-up and on the blow'); assert.ok(A.COLLAPSE >= 1300 && A.COLLAPSE <= 1500);
});

const multiview = async () => {
  await check('22. 3D multi-view: facing maps to front, side (and mirrored side), and back with smooth turns', async () => {
    assert.deepEqual(facingToView(1, 0), { view: 'side', mirror: false });
    assert.deepEqual(facingToView(-1, 0), { view: 'side', mirror: true });
    assert.deepEqual(facingToView(0, -1), { view: 'back', mirror: false });
    assert.deepEqual(facingToView(0, 1), { view: 'front', mirror: false });
    assert.deepEqual(facingToView(1, -1), { view: 'back', mirror: false });
    assert.deepEqual(facingToView(-1, 1), { view: 'front', mirror: false });
    assert.deepEqual(facingToView(2, 1), { view: 'side', mirror: false });
    assert.deepEqual(facingToView(-2, -1), { view: 'side', mirror: true });
    assert.deepEqual(facingToView(0, 0), { view: 'front', mirror: false });
    assert.equal(viewSrc('/assets/units/vowblade.png', 'side'), '/assets/units/vowblade_side.png');
    assert.equal(viewSrc('/assets/units/vowblade.png', 'back'), '/assets/units/vowblade_back.png');
    assert.equal(viewSrc('/assets/units/vowblade.png', 'front'), '/assets/units/vowblade.png');
    const st = {};
    assert.equal(stepTurn(st, { view: 'side', mirror: false }, 0).sx, 1);
    const mid = stepTurn(st, { view: 'back', mirror: false }, 100);
    assert.equal(mid.view, 'side');
    const mid2 = stepTurn(st, { view: 'back', mirror: false }, 170);
    assert.ok(mid2.sx < 0.5 && mid2.view === 'back', 'squeezes and swaps at midpoint');
    const done = stepTurn(st, { view: 'back', mirror: false }, 300);
    assert.deepEqual(done, { view: 'back', mirror: false, sx: 1 });
  });
  await check('22. 3D multi-view: generated side and back PNGs are paired and match their front dimensions', async () => {
    const pngDim = (p) => {
      const b = fs.readFileSync(p);
      assert.ok(b.length > 24 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), `valid PNG: ${p}`);
      return [b.readUInt32BE(16), b.readUInt32BE(20)];
    };
    let pairs = 0;
    for (const dir of ['units', 'monsters', 'bosses']) {
      const full = path.join(ROOT, 'public', 'assets', dir);
      const files = fs.readdirSync(full);
      const sides = files.filter((f) => f.endsWith('_side.png'));
      const backs = files.filter((f) => f.endsWith('_back.png'));
      assert.equal(sides.length, backs.length, `${dir} side/back count match`);
      for (const s of sides) {
        const base = s.slice(0, -9);
        const frontPath = path.join(full, `${base}.png`);
        const sidePath = path.join(full, s);
        const backPath = path.join(full, `${base}_back.png`);
        assert.ok(fs.existsSync(frontPath), `front exists for ${base}`);
        assert.ok(fs.existsSync(backPath), `back exists for ${base}`);
        const [fw, fh] = pngDim(frontPath);
        assert.deepEqual(pngDim(sidePath), [fw, fh], `${dir}/${base}_side dimensions`);
        assert.deepEqual(pngDim(backPath), [fw, fh], `${dir}/${base}_back dimensions`);
        assert.ok(hasMultiView(`/assets/${dir}/${base}.png`), `MULTI_VIEWS lists ${dir}/${base}`);
        pairs++;
      }
    }
    assert.equal(MULTI_VIEWS.size, pairs, 'MULTI_VIEWS matches disk pairs');
    assert.ok(pairs >= 18, `expected at least 18 multi-view character pairs, got ${pairs}`);
  });
};

const fortDesigns = async () => {
  await check('23. Fifty forts: every level has its own named design, art, and icon', async () => {
    const designs = FORT_DESIGNS.slice(1);
    assert.equal(designs.length, 50, '50 fort designs');
    assert.equal(new Set(designs.map((d) => d.name)).size, 50, 'fort names are unique');
    const eras = [];
    let prevW = 0;
    for (let level = 1; level <= 50; level++) {
      const d = fortDesign(level);
      assert.equal(d.level, level, 'level maps to its own fort');
      assert.equal(D.stageOf(level), Math.ceil(level / 5), 'era stays the old stage');
      assert.equal(d.era, D.TIERS[D.stageOf(level)].name.replace('Wooden Palisade Fort', 'Wooden Palisade'), 'era name matches the stage grouping');
      if (!eras.length || eras[eras.length - 1] !== d.era) eras.push(d.era);
      const file = path.join(ROOT, 'public/assets/forts', d.file);
      const icon = path.join(ROOT, 'public/assets/forts', d.icon);
      assert.ok(fs.existsSync(file), d.file + ' exists');
      assert.ok(fs.existsSync(icon), d.icon + ' exists');
      const buf = fs.readFileSync(file);
      assert.equal(buf.readUInt32BE(16), 860, d.file + ' width');
      assert.equal(buf.readUInt32BE(20), 760, d.file + ' height');
      const ib = fs.readFileSync(icon);
      assert.equal(ib.readUInt32BE(16), 128, d.icon + ' width');
      assert.equal(ib.readUInt32BE(20), 128, d.icon + ' height');
      const w = d.box[2] - d.box[0];
      assert.ok(w > prevW, 'fort ' + level + ' is wider than the one before');
      prevW = w;
    }
    assert.equal(eras.length, 10, 'ten eras');
    assert.equal(D.fort(7).cost.gold, D.fortCost(7).gold, 'costs stay tied to the level');
  });
};


const mapBattles = async () => {
  await check('24. Map battles: location, live markers, read-only spectating, and bordering alliance helper joins', async () => {
    let S = await boot(PORT + 75, 'mapbattles', { FAST_BATTLE: '1' }, {
      Att: { ...strong, flag: 'Red Banner', xp: 400, gold: 1000, mats: mats(800), deck: ['vowblade', 'reedbow'], army: { vowblade: 20, reedbow: 20 } },
      Def: { ...strong, flag: 'Blue Keep', xp: 900, mats: mats(800), deck: ['vowblade', 'reedbow'], army: { vowblade: 20, reedbow: 20 } },
      Near: { ...strong, flag: 'Border Guard', xp: 400, mats: mats(800), deck: ['vowblade', 'reedbow'], army: { vowblade: 20, reedbow: 20 } },
      Far: { ...strong, flag: 'Distant Ally', xp: 400, mats: mats(800), deck: ['vowblade', 'reedbow'], army: { vowblade: 20, reedbow: 20 } },
      Spec: { ...strong, flag: 'Watchtower', xp: 400, mats: mats(800) },
    });
    // Att borders Def; Near borders Def (so Near borders the fight); Far does NOT border Def or the fight tile
    S = await linkBorders(S, PORT + 75, 'mapbattles', { FAST_BATTLE: '1' }, [['e_att', 'e_def'], ['e_near', 'e_def']]);
    const [att, def, near, far, spec] = await Promise.all(['Att', 'Def', 'Near', 'Far', 'Spec'].map(S.as));
    // Put Att, Near, Far in the same alliance
    const al = await att.act('al_create', { name: 'Iron Pact', tag: 'IRON' });
    await near.act('al_join', { id: al.id });
    await far.act('al_join', { id: al.id });
    // Start a war (Def is higher level so war starts right away)
    att.mark(); def.mark();
    await att.act('war_declare', { target: 'e_def', wager: { type: 'mats', mat: 'stone', amount: 25 } });
    const [mAtt, mDef] = await Promise.all([att.wait('match_start'), def.wait('match_start')]);
    assert.ok(mAtt.location && mAtt.location.tile && W.BIOMES[mAtt.location.biome], 'battle carries world-map tile and biome');
    assert.equal(mAtt.location.tile, mDef.location.tile, 'both sides share the exact map location');
    // Live battle marker appears on the map and in live_battles
    const live = await spec.act('live_battles');
    assert.ok(live.battles.some((b) => b.id === mAtt.room && b.tile === mAtt.location.tile), 'live_battles lists the fight at its tile');
    const mapData = await spec.act('map', { lite: true });
    assert.ok(mapData.battles.some((b) => b.id === mAtt.room && b.tile === mAtt.location.tile), 'map includes live battle marker');
    // Read-only spectating
    spec.mark();
    await spec.act('spectate', { room: mAtt.room });
    const mSpec = await spec.wait('match_start');
    assert.equal(mSpec.spectator, true);
    assert.equal(mSpec.location.tile, mAtt.location.tile);
    await spec.no('deploy', { unit: 'vowblade', c: 1, r: 2 }, /No battle/);
    await spec.no('end_turn', {}, /No battle/);
    // Border rule for alliance helpers: Far cannot join, Near can join
    await far.no('join_help', { room: mAtt.room }, /border/i);
    spec.mark(); near.mark();
    const joined = await near.act('join_help', { room: mAtt.room });
    assert.equal(joined.team, 0, 'Near joins ally Att on team 0');
    const mNear = await near.wait('match_start');
    assert.equal(mNear.spectator, false);
    assert.equal(mNear.seat, joined.seat);
    assert.ok(mNear.deck.includes('vowblade'), 'helper brings their own deck');
    const hj = await spec.wait('helper_joined');
    assert.equal(hj.seat, joined.seat);
    // Advance turns until Near's turn, then Near deploys from their own deck (chess one-action turn)
    let deployed = false;
    let curSeat = mNear.phase?.phase === 'plan' ? mNear.phase.seat : (await att.wait('turn')).seat;
    for (let step = 0; step < 8 && !deployed; step++) {
      att.mark(); spec.mark();
      if (curSeat === mAtt.seat) await att.act('end_turn');
      else if (curSeat === mDef.seat) await def.act('end_turn');
      else if (curSeat === joined.seat) {
        await near.act('deploy', { unit: 'vowblade', c: 1, r: 2 });
        deployed = true;
      }
      const res = await spec.wait('resolve');
      assert.equal(res.spectator, true, 'spectator receives live resolve frames');
      if (!deployed) curSeat = (await att.wait('turn')).seat;
    }
    assert.ok(deployed, 'helper took a chess one-action turn and deployed from their own deck');
    // Helper leaving does not end the main war
    await near.act('surrender');
    await near.wait('match_end');
    const stillLive = await spec.act('live_battles');
    assert.ok(stillLive.battles.some((b) => b.id === mAtt.room), 'main battle continues when helper leaves');
    // Main attacker surrenders -> battle ends, spectator notified, marker removed
    spec.mark();
    await att.act('surrender');
    const specEnd = await spec.wait('match_end');
    assert.equal(specEnd.spectator, true);
    const after = await spec.act('live_battles');
    assert.ok(!after.battles.some((b) => b.id === mAtt.room), 'live battle marker cleared after match ends');
    for (const c of [att, def, near, far, spec]) c.close();
    await halt(S);
  });
};

let code = 0;
console.log('Scars Of War verification');
// Every group has its own server and data folder, so they run side by side. Name some groups to run only those: node test/verify.js world setup
const only = process.argv.slice(2);
for (const r of await Promise.allSettled([content, setup, rules, war, engine, chess, battle, seasons, terrain, world, filter, chat, shop, stripe, saves, migrate, timing, allies, dev, slots, perks, forts, roster, territories, landwar, bordering, warlevels, hunt, moves, sections, sounds, facing, multiview, fortDesigns, mapBattles].filter((f) => !only.length || only.includes(f.name)).map((f) => f()))) if (r.status === 'rejected') { code = 1; console.error('\nFAILED', r.reason.stack || r.reason); }
const errs = procs.map((p) => p.log).join('').split('\n').filter((l) => /^\[(ws|room|http|db|queue|world)\]|Error/.test(l)); if (errs.length) { code = 1; console.error('\nServer errors:', errs.slice(0, 12).join('\n')); }
for (const c of clients) c.ws?.terminate();
await Promise.all(procs.map(halt)); fs.rmSync(TMP, { recursive: true, force: true });
console.log(code ? `\n${passed} checks passed, but something failed` : `\nAll ${passed} checks passed`);
process.exit(code);
