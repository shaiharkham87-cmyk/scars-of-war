// JSON-file persistence with atomic writes, plus signed save snapshots that let a player
// restore their profile if the host wipes its disk (common on free tiers).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const FILE = path.join(DIR, 'db.json');
const WORDS = path.join(DIR, 'blocked-words.txt'), WORDS_DEFAULT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'blocked-words.default.txt');
const REPORTS = path.join(DIR, 'reports.json');
export const FLAG_DIR = path.join(DIR, 'flags');
export const ID = /^[a-z]{1,2}_[a-z0-9_]{1,40}$/;

const empty = () => ({ v: 2, secret: crypto.randomBytes(32).toString('hex'), players: {}, alliances: {}, payments: {}, pendingGems: {}, empires: {}, world: null, escrow: {}, allyRequests: {} });
let db = empty();
let pgPool = null;
let pgWrite = Promise.resolve();

export async function load() {
  fs.mkdirSync(FLAG_DIR, { recursive: true });
  if (!fs.existsSync(WORDS)) fs.copyFileSync(WORDS_DEFAULT, WORDS);
  loadWords(fs.readFileSync(WORDS, 'utf8'));
  if (process.env.DATABASE_URL) {
    const { Pool } = await import('pg');
    const url = process.env.DATABASE_URL;
    const local = /localhost|127\.0\.0\.1/.test(url);
    pgPool = new Pool({ connectionString: url, ssl: local ? false : { rejectUnauthorized: false }, max: 4 });
    await pgPool.query('CREATE TABLE IF NOT EXISTS game_state (id TEXT PRIMARY KEY, data JSONB NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())');
    const res = await pgPool.query("SELECT data FROM game_state WHERE id = 'main'");
    if (res.rows.length && res.rows[0].data) {
      db = { ...empty(), ...res.rows[0].data };
      console.log('[db] loaded state from Postgres');
    } else if (fs.existsSync(FILE)) {
      try { db = { ...empty(), ...JSON.parse(fs.readFileSync(FILE, 'utf8')) }; } catch {}
      await savePgNow();
      console.log('[db] seeded Postgres from local db.json');
    } else {
      await savePgNow();
      console.log('[db] initialized fresh state in Postgres');
    }
    return db;
  }
  if (fs.existsSync(FILE)) {
    try { db = { ...empty(), ...JSON.parse(fs.readFileSync(FILE, 'utf8')) }; } catch (e) {
      const bad = `${FILE}.corrupt-${Date.now()}`;
      fs.renameSync(FILE, bad);
      console.error(`[db] db.json was unreadable (${e.message}); moved to ${bad} and starting fresh`);
    }
  }
  return db;
}
export const data = () => db;

/** Copy the save file as it is on disk, once per label. */
export function backup(label) {
  if (pgPool) return;
  const to = path.join(DIR, `db.${label}.json`);
  if (fs.existsSync(FILE) && !fs.existsSync(to)) fs.copyFileSync(FILE, to);
}

function savePgNow() {
  if (!pgPool) return Promise.resolve();
  const payload = JSON.stringify(db);
  pgWrite = pgWrite.then(() =>
    pgPool.query("INSERT INTO game_state (id, data, updated_at) VALUES ('main', $1::jsonb, NOW()) ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()", [payload])
  ).catch((e) => console.error('[db] Postgres save error:', e.message));
  return pgWrite;
}

let timer = null;
export function saveSoon() { timer ??= setTimeout(saveNow, 1500); }
export function saveNow() {
  clearTimeout(timer); timer = null;
  if (pgPool) { savePgNow(); return; }
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db));
  fs.renameSync(tmp, FILE);
}
export async function replaceData(next) {
  db = { ...empty(), ...next };
  if (pgPool) { await savePgNow(); return; }
  saveNow();
}
export async function flush() {
  clearTimeout(timer); timer = null;
  if (pgPool) { await savePgNow(); await pgPool.end().catch(() => {}); return; }
  saveNow();
}

export const hashToken = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');
export const newToken = () => crypto.randomBytes(24).toString('base64url');
export const newId = (p) => p + crypto.randomBytes(6).toString('hex');

const mac = (s) => crypto.createHmac('sha256', process.env.SAVE_SECRET || db.secret).update(s).digest('base64url');
export function signSave(profile) {
  const body = Buffer.from(JSON.stringify(profile)).toString('base64url');
  return `${body}.${mac(body)}`;
}
export function openSave(save) {
  if (typeof save !== 'string') return null;
  const [body, sig] = save.split('.');
  if (!body || !sig) return null;
  const a = Buffer.from(sig), b = Buffer.from(mac(body));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try { return JSON.parse(Buffer.from(body, 'base64url').toString()); } catch { return null; }
}

/* --------------------------------------------------------- blocked words */
const LEET = { '@': 'a', 4: 'a', 3: 'e', 1: 'i', '!': 'i', 0: 'o', $: 's', 5: 's', 7: 't' };
const plain = (w) => [...w.normalize('NFKD').toLowerCase()].map((c) => LEET[c] || c).join('').replace(/[^\p{L}\p{N}*]/gu, '');
// These are blocked anywhere inside a longer word, apart from the innocent words listed beside them.
const ANYWHERE = { fuck: null, bitch: null, whore: null, nigger: /snigger/g, nigga: /niggard/g, cunt: /scunthorpe/g, pussy: /octopussy|pussy(?=cat|foot|willow)/g, slut: /slutsk/g };
// Everything else is matched as a whole word, so grapes, document, and cocktail are safe. Clear compounds are spelled out.
const EXTRA = {
  shit: ['bullshit', 'horseshit', 'dogshit', 'batshit', 'apeshit', 'dipshit', 'holyshit', 'shithead', 'shithole', 'shitface', 'shitshow', 'shitbag', 'shitpost'],
  cock: ['cocksucker', 'cocksucking', 'cockhead'], dick: ['dickhead', 'dickface', 'dickwad', 'suckmydick'], cum: ['cumshot'],
  porn: ['porno', 'pornstar', 'pornhub', 'pornsite', 'pornography', 'pornographic'], rape: ['rapist'], tits: ['titty', 'titties'],
};
// Ordinary words that a blocked word plus an ending would otherwise spell.
const SAFE = new Set(['cocker', 'cockers', 'cocky', 'cocked', 'cocking', 'cumin', 'dicker', 'dickers', 'booby', 'hoey']);
function formsOf(w) {
  const out = [w], add = (stem, ends) => out.push(...ends.map((e) => stem + e));
  add(w, ['s', 'es', 'z', 'ed', 'er', 'ers', 'ing', 'in', 'y']);
  if (w.endsWith('e')) add(w.slice(0, -1), ['ed', 'er', 'ers', 'ing', 'in']);
  if (w.endsWith('y')) add(w.slice(0, -1), ['ies', 'ier', 'iest']);
  if (/[aeiou][bdgmnprt]$/.test(w)) add(w + w.at(-1), ['ed', 'er', 'ers', 'ing', 'in', 'y']);
  return out;
}
const squeeze = (w) => w.replace(/(.)\1+/gu, '$1'), lengths = (w) => (w.match(/(.)\1*/gu) || []).map((r) => r.length);
const runs = (w, f) => w.replace(/(.)\1*/gu, (r, c) => f(c, r.length));
let blocked = new Set(), forms = new Set(), bySkeleton = new Map(), inside = [];
export function loadWords(text) {
  blocked = new Set(text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).map((l) => plain(l).replaceAll('*', '')).filter(Boolean));
  const bases = [...blocked].flatMap((w) => [w, ...(EXTRA[w] || []), ...(w.length > 4 && /[^siu]s$/.test(w) ? [w.slice(0, -1)] : [])]);
  forms = new Set(bases.flatMap(formsOf).filter((f) => blocked.has(f) || !SAFE.has(f)));
  bySkeleton = new Map(); for (const f of forms) bySkeleton.set(squeeze(f), [...(bySkeleton.get(squeeze(f)) || []), f]);
  inside = [...blocked].filter((w) => Object.hasOwn(ANYWHERE, w)).map((w) => ({ safe: ANYWHERE[w], re: new RegExp(w[0] + runs(w.slice(1), (c, n) => `(?:${c}{${n},}|\\*+)`), 'gu') }));
}
// A letter held for three or more ("seeex") still counts, but a plain double does not, so "rapper" is not "raper".
const whole = (w) => { const n = lengths(w); return !!bySkeleton.get(squeeze(w))?.some((f) => lengths(f).every((x, i) => n[i] === x || n[i] >= Math.max(3, x))); };
const letters = (s) => s.replaceAll('*', '').length;
function hit(raw) {
  if (!/\p{L}/u.test(raw)) return false; // 7175 is a number, not a word
  const w = plain(raw);
  if (whole(w) || inside.some(({ re, safe }) => [...(safe ? w.replace(safe, ' ') : w).matchAll(re)].some(([m]) => letters(m) > 1))) return true;
  // Each run of * stands for up to that many hidden letters, if enough real letters are left to tell.
  if (!/^[^*].*\*/u.test(w) || letters(w) < (w.endsWith('*') ? 3 : 2)) return false;
  const re = new RegExp(`^${w.replace(/\*+/g, (r) => `\\p{L}{1,${r.length}}`)}$`, 'u');
  return [...forms].some((f) => re.test(f));
}
const bad = (w) => hit(w) || hit(w.replace(/^[@!*]+|[!*]+$/g, '')) || (w.includes('!') && w.split('!').some(hit));
export const censor = (text) => text.replace(/[\p{L}\p{N}\p{M}@$!*]+/gu, (w) => (bad(w) ? '####' : w));
/** Names use the same matcher, and a blocked word may not be spelled out with gaps ("S h i t"). "Who're" and plain numbers are fine. */
export const nameBlocked = (name) => censor(name) !== name || (/\p{L}/u.test(name) && !/['’]/.test(name) && blocked.has(plain(name)));

/* --------------------------------------------------------------- reports */
/** Append a report for the server owner to read. Kept to the newest 2,000. */
export function report(entry) {
  let list = [];
  try { list = JSON.parse(fs.readFileSync(REPORTS, 'utf8')); } catch { /* first report */ }
  if (!Array.isArray(list)) list = [];
  list.push({ id: newId('rp_'), at: new Date().toISOString(), ...entry });
  const tmp = REPORTS + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(list.slice(-2000), null, 2)); fs.renameSync(tmp, REPORTS);
}
