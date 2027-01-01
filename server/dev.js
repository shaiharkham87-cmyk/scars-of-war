// Owner-only dev tools. Open to a page on this very computer, or to a connection that has given the admin key.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import * as D from '../public/shared/data.js';
import { DIR, data, saveNow } from './db.js';
import { GameError, enlist } from './game.js';
import * as WO from './world.js';
import * as TR from './territory.js';

const fail = (m) => { throw new GameError(m); };
const KEY = path.join(DIR, 'admin_key.txt'), GRANTS = path.join(DIR, 'dev-accounts.json'), MIN = 16, TRIES = 5, WINDOW = 10 * 60000;

/* ----------------------------------------------------------------- access */
const LOOP = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']), HOSTS = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;
// The public tunnel also connects from this computer, so the address alone proves nothing. Anything relayed carries one of these.
const RELAYED = ['forwarded', 'via', 'x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto', 'x-real-ip', 'cf-connecting-ip', 'cf-ray', 'cf-visitor', 'cf-ipcountry', 'cf-warp-tag-id', 'cdn-loop', 'true-client-ip'];
/** True only for a page opened at localhost on the computer that runs the server. */
export function isLocal(req) {
  if (process.env.NODE_ENV === 'production' || process.env.RENDER) return false;
  const h = req.headers, o = h.origin;
  if (!LOOP.has(req.socket.remoteAddress) || !HOSTS.test(h.host || '') || RELAYED.some((k) => k in h)) return false;
  if (o == null) return true;
  try { return new URL(o).host === h.host; } catch { return false; } // another website open in the same browser is not this page
}
const digest = (s) => crypto.createHash('sha256').update(s).digest();
function keyMatches(k) {
  if (typeof k !== 'string') return false;
  const candidates = [];
  try { const f = fs.readFileSync(KEY, 'utf8').trim(); if (f.length >= MIN) candidates.push(f); } catch {}
  const envKey = (process.env.ADMIN_KEY || '').trim();
  if (envKey.length >= MIN) candidates.push(envKey);
  return candidates.some((want) => crypto.timingSafeEqual(digest(k.trim()), digest(want)));
}
const wrong = new Map(); // pid -> times of wrong keys
function unlock(p, ctx, key) {
  const now = Date.now(), t = (wrong.get(p.pid) || []).filter((x) => now - x < WINDOW);
  if (t.length >= TRIES) fail('Too many wrong keys. Try again in a few minutes.');
  if (!keyMatches(key)) { wrong.set(p.pid, [...t, now]); fail('That key is not right'); }
  wrong.delete(p.pid); ctx.dev = true;
}
const open = (ctx) => !!(ctx?.local || ctx?.dev);
const guard = (p, ctx) => { if (!open(ctx)) fail('Dev tools are locked'); WO.ready(p); };

/* ------------------------------------------------------------------ tools */
const mark = (p) => { p.devMode = true; const e = WO.ownOf(p); if (e) e.devMode = true; };
const FILL = { earnedGems: (p) => { p.earnedGems = D.DEV_AMOUNT; }, gold: (p) => { p.gold = D.DEV_AMOUNT; }, shards: (p) => { p.shards = D.DEV_AMOUNT; }, mats: (p) => { for (const m of D.MATS) p.mats[m] = D.DEV_AMOUNT; } };
function fill(p, what = 'all') { if (what !== 'all' && !Object.hasOwn(FILL, String(what))) fail('Unknown resource'); for (const k of what === 'all' ? Object.keys(FILL) : [what]) FILL[k](p); }
function infinite(p, on) { mark(p); p.devInfinite = !!on; if (on) fill(p); }
const status = (p, ctx) => ({ open: open(ctx), local: !!ctx?.local, devMode: !!p.devMode, infinite: !!p.devInfinite });

export const actions = {
  dev_status: (p, _, ctx) => status(p, ctx),
  dev_unlock(p, { key }, ctx) { if (!open(ctx)) unlock(p, ctx, key); return status(p, ctx); },
  dev_fill(p, { what }, ctx) { guard(p, ctx); fill(p, what); mark(p); },
  dev_infinite(p, { on }, ctx) { guard(p, ctx); infinite(p, on); },
  dev_fort(p, _, ctx) {
    guard(p, ctx); const e = WO.ownOf(p);
    if (WO.busy(p, e)) fail('Finish the battle first');
    mark(p); TR.settleAll(e); e.base = { tier: D.FORT_STAGES, lvl: D.STAGE_LEVELS, dmg: {}, destroyed: false }; p.bestTier = D.FORT_STAGES; p.bestFort = D.MAX_FORT_LEVEL; WO.note(e, 'The fort was raised with dev tools'); WO.touch(e, true);
  },
  dev_unlock_all(p, _, ctx) {
    guard(p, ctx); mark(p); for (const id of D.ROSTER) p.units[id] ||= { lvl: 1 }; enlist(p);
    p.skins = [...new Set([...p.skins, ...Object.keys(D.SKINS)])]; p.castles = [...new Set([...p.castles, ...Object.keys(D.CASTLES)])];
  },
};

/** One-time list of accounts to switch to infinite mode, written by the server owner beside the save file: {"pids": [...]}. */
export function applyGrants() {
  if (!fs.existsSync(GRANTS)) return 0;
  let pids = []; try { pids = JSON.parse(fs.readFileSync(GRANTS, 'utf8')).pids || []; } catch (e) { console.error(`[db] dev-accounts.json is unreadable: ${e.message}`); return 0; }
  const list = pids.filter((k) => Object.hasOwn(data().players, k)).map((k) => data().players[k]);
  for (const p of list) infinite(p, true);
  saveNow(); fs.renameSync(GRANTS, `${GRANTS}.applied`); console.log(`Dev mode switched on for ${list.length} accounts`);
  return list.length;
}
