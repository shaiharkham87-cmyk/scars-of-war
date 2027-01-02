// HTTP + WebSocket entry point.
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import * as DB from './db.js';
import * as G from './game.js';
import * as AL from './alliances.js';
import * as M from './match.js';
import * as WO from './world.js';
import * as TR from './territory.js';
import * as CH from './chat.js';
import * as DP from './diplomacy.js';
import * as DEV from './dev.js';
import * as Stripe from './stripe.js';
import { FLAG_IMG_MAX } from '../public/shared/data.js';

const FLAG_MAX = FLAG_IMG_MAX;
const PORT = Number(process.env.PORT) || 4500;
const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
await DB.load();

const socks = new Map(); // pid -> ws
const online = new Set();
const send = (pid, m) => { const ws = socks.get(pid); if (ws?.readyState === 1) ws.send(typeof m === 'string' ? m : JSON.stringify(m)); };
const profileMsg = (p) => ({ t: 'profile', profile: G.view(p), save: DB.signSave(G.saveOf(p)) });
const changed = (p) => { DB.saveSoon(); send(p.pid, profileMsg(p)); };
const all = (m) => { const s = JSON.stringify(m); for (const pid of online) send(pid, s); };
for (const p of Object.values(DB.data().players)) G.migrate(p);
WO.init({ send, online, changed, all, inBattle: M.inBattle, baseBusy: M.baseBusy });
DP.init({ send, online, changed });
DEV.applyGrants();
CH.init({ send, online, mates: M.mates });
AL.init({ send, online, notify: (p, m) => { send(p.pid, m); changed(p); } });
M.init({ send, online, all, changed: (p) => { changed(p); const a = AL.of(p); if (a) AL.push(a); } });

/* ------------------------------------------------------------------- HTTP */
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg' };
const ADMIN = process.env.ADMIN_KEY || '';
const isAdmin = (req) => { const a = Buffer.from(String(req.headers.authorization || '').replace(/^Bearer /, '')), b = Buffer.from(ADMIN); return b.length >= 8 && a.length === b.length && crypto.timingSafeEqual(a, b); };
const bearer = (req) => { const t = String(req.headers.authorization || '').replace(/^Bearer /, ''); return t ? G.byToken(t) : null; };
const HEAD = {
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'SAMEORIGIN',
  'Content-Security-Policy': "default-src 'self'; connect-src 'self' ws: wss:; img-src 'self' data: blob:; media-src 'none'; style-src 'self' 'unsafe-inline'; base-uri 'none'; object-src 'none'",
};
const json = (res, code, body) => { res.writeHead(code, { ...HEAD, 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store' }); res.end(JSON.stringify(body)); };
const readBody = (req, max = 262144) => new Promise((ok, no) => {
  const c = []; let n = 0;
  req.on('data', (d) => { n += d.length; if (n > max) { no(new Error('too large')); req.destroy(); } else c.push(d); });
  req.on('end', () => ok(Buffer.concat(c))); req.on('error', no);
});
const originOf = (req) => {
  if (process.env.PUBLIC_URL) return process.env.PUBLIC_URL.replace(/\/+$/, '');
  const proto = String(req.headers['x-forwarded-proto'] || 'http').split(',')[0].trim() === 'https' ? 'https' : 'http';
  return `${proto}://${req.headers.host}`;
};

const gz = new Map();
function serve(req, res, url) {
  let rel;
  try { rel = decodeURIComponent(url.pathname); } catch { res.writeHead(400, HEAD); return res.end('Bad request'); }
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.join(PUBLIC, path.normalize(rel));
  if (!file.startsWith(PUBLIC + path.sep) || rel.includes('\0')) { res.writeHead(403, HEAD); return res.end('Forbidden'); }
  fs.stat(file, (e, st) => {
    if (e || !st.isFile()) { res.writeHead(404, { ...HEAD, 'Content-Type': 'text/plain' }); return res.end('Not found'); }
    const ext = path.extname(file), tag = `"${st.size.toString(36)}-${Math.round(st.mtimeMs).toString(36)}"`;
    const h = { ...HEAD, 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache', ETag: tag, Vary: 'Accept-Encoding' };
    if (req.headers['if-none-match'] === tag) { res.writeHead(304, h); return res.end(); }
    if (req.method === 'HEAD') { res.writeHead(200, h); return res.end(); }
    if (ext !== '.png' && ext !== '.mp3' && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
      let c = gz.get(file);
      if (c?.tag !== tag) { c = { tag, buf: zlib.gzipSync(fs.readFileSync(file)) }; gz.set(file, c); }
      res.writeHead(200, { ...h, 'Content-Encoding': 'gzip', 'Content-Length': c.buf.length }); return res.end(c.buf);
    }
    res.writeHead(200, { ...h, 'Content-Length': st.size });
    fs.createReadStream(file).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x'), route = `${req.method} ${url.pathname}`;
    switch (route) {
      case 'GET /api/health': return json(res, 200, { ok: true, online: online.size, ...M.counts() });
      case 'GET /api/leaderboard': return json(res, 200, G.leaderboard(null, online));
      case 'GET /api/flags/top': return json(res, 200, { rows: WO.topFlags(), season: WO.seasonView() });
      // The Conquest Map streams claimed land by chunk: ?chunks=cx:cy,cx:cy (any whole numbers, negative too).
      case 'GET /api/world/chunks': case 'GET /api/world/search': { const q = url.searchParams; try { return json(res, 200, route.endsWith('chunks') ? WO.chunkView(q.get('chunks')) : { list: WO.searchFlags(q.get('q')) }); } catch (e) { if (e instanceof G.GameError) return json(res, 400, { error: e.message }); throw e; } }
      case 'GET /api/season': return json(res, 200, WO.seasonView());
      case 'POST /api/flags': {
        const p = bearer(req);
        if (!p) { req.resume(); return json(res, 401, { error: 'Sign in again, then retry' }); }
        if (Number(req.headers['content-length']) > FLAG_MAX) { req.resume(); return json(res, 413, { error: 'Flag images can be up to 1 MB' }); }
        let buf; try { buf = await readBody(req, FLAG_MAX); } catch { return json(res, 413, { error: 'Flag images can be up to 1 MB' }); }
        return json(res, ...WO.saveFlagImage(p, buf));
      }
      // Server-owner tools. Off unless ADMIN_KEY (8+ characters) is set.
      case 'POST /api/admin/season': if (!isAdmin(req)) { req.resume(); return json(res, 404, { error: 'Not found' }); } req.resume(); return json(res, 200, WO.advanceSeason());
      case 'POST /api/admin/clear-flag': if (!isAdmin(req)) { req.resume(); return json(res, 404, { error: 'Not found' }); } req.resume(); return json(res, 200, { ok: WO.clearFlagImage(url.searchParams.get('id')) });
      case 'POST /api/admin/import-db': {
        if (!isAdmin(req)) { req.resume(); return json(res, 404, { error: 'Not found' }); }
        let body; try { body = JSON.parse((await readBody(req, 16 * 1024 * 1024)).toString('utf8')); } catch { return json(res, 400, { error: 'Invalid JSON' }); }
        if (!body || typeof body !== 'object' || !body.players || !body.empires) return json(res, 400, { error: 'Missing players/empires' });
        await DB.replaceData(body);
        for (const p of Object.values(DB.data().players)) G.migrate(p);
        return json(res, 200, { ok: true, players: Object.keys(DB.data().players).length, empires: Object.keys(DB.data().empires).length });
      }
      case 'GET /api/stripe/status': return json(res, 200, Stripe.status());
      case 'POST /api/stripe/checkout': {
        if (!Stripe.status().ready) { req.resume(); return json(res, 503, { error: 'Payments not enabled' }); }
        let body; try { body = JSON.parse((await readBody(req, 4096)).toString() || '{}'); } catch { return json(res, 400, { error: 'Bad request' }); }
        return json(res, ...(await Stripe.checkout(bearer(req), body?.bundle, originOf(req))));
      }
      case 'POST /api/stripe/webhook': {
        const [code, body, pid, gems] = Stripe.webhook(await readBody(req), req.headers['stripe-signature']);
        json(res, code, body);
        const p = pid && DB.data().players[pid];
        if (p) { changed(p); send(pid, { t: 'gems_bought', gems }); }
        return;
      }
    }
    const fm = req.method === 'GET' && /^\/api\/flags\/([a-z0-9_]{3,40})$/.exec(url.pathname);
    if (fm) {
      const f = WO.flagFile(fm[1]);
      if (!f) return json(res, 404, { error: 'No custom flag' });
      // Player content: fixed image type, no sniffing, and a policy that lets nothing inside it run.
      res.writeHead(200, { ...HEAD, 'Content-Type': f.type, 'Content-Security-Policy': "default-src 'none'; sandbox", 'Cache-Control': url.searchParams.has('v') ? 'public, max-age=86400' : 'no-cache' });
      return fs.createReadStream(f.file).on('error', () => res.destroy()).pipe(res);
    }
    if (url.pathname.startsWith('/api/')) return json(res, 404, { error: 'Not found' });
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, HEAD); return res.end(); }
    serve(req, res, url);
  } catch (e) {
    console.error('[http]', e.message);
    if (!res.headersSent) json(res, 500, { error: 'Server error' }); else res.destroy();
  }
});

/* -------------------------------------------------------------- WebSocket */
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 65536 });
const ACTIONS = { ...G.actions, ...WO.actions, ...TR.actions, ...AL.actions, ...CH.actions, ...M.actions, ...DP.actions, ...DEV.actions, leaderboard: (p) => G.leaderboard(p.pid, online) };
const QUIET = new Set(['deploy', 'unit_action', 'craft', 'end_turn', 'leaderboard', 'top_flags', 'map', 'map_chunks', 'flag_search', 'flag_list', 'flag_report', 'territories', 'al_list', 'al_rivals', 'chat', 'chat_report', 'queue', 'queue_cancel', 'queue_now', 'practice', 'boss_solo', 'strike_solo', 'war_info', 'war_declare', 'war_join', 'war_now', 'war_accept', 'war_decline', 'surrender', 'live_battles', 'spectate', 'spectate_leave', 'join_help', 'dev_status', 'dev_unlock']);
// Nothing but the setup itself is open to players who have not raised a flag yet.
const OPEN = new Set(['setup_globe', 'setup_flag', 'rename', 'map', 'map_chunks', 'flag_search', 'top_flags', 'leaderboard']);

const BURST = process.env.FAST_BATTLE === '1' ? 4000 : 40; // messages a client may burst; refills over two seconds
let lastOnline = -1;
setInterval(() => {
  if (online.size === lastOnline) return;
  lastOnline = online.size;
  for (const pid of online) send(pid, { t: 'online', n: lastOnline });
}, 1000).unref();

wss.on('connection', (ws, req) => {
  const ctx = { local: DEV.isLocal(req), dev: false }; // who may use dev tools is decided per connection
  let p = null, budget = BURST, last = Date.now();
  ws.alive = true;
  ws.on('pong', () => { ws.alive = true; });
  ws.on('error', () => {});
  const hello = setTimeout(() => { if (!p) ws.close(4000, 'no hello'); }, 15000);

  ws.on('message', (raw) => {
    const now = Date.now();
    budget = Math.min(BURST, budget + ((now - last) / 1000) * BURST / 2); last = now;
    if (--budget < -BURST) return ws.close(4008, 'flooding');
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== 'object') return;
    if (budget < 0) { if (m.id) ws.send(JSON.stringify({ t: 'res', id: m.id, ok: false, error: 'Too many actions at once. Wait a second.' })); return; }
    try {
      if (m.t === 'ping') return ws.send('{"t":"pong"}');
      if (m.t === 'hello' && !p) {
        clearTimeout(hello);
        const r = G.login(m); p = r.p;
        const old = socks.get(p.pid);
        socks.set(p.pid, ws); online.add(p.pid);
        if (old && old !== ws) old.close(4001, 'opened elsewhere');
        ws.send(JSON.stringify({ t: 'welcome', token: r.token, profile: G.view(p), save: DB.signSave(G.saveOf(p)), alliance: AL.view(AL.of(p)), online: online.size, season: WO.seasonView(), chat: CH.history(p) }));
        const a = AL.of(p); if (a) AL.push(a);
        M.connected(p);
        return;
      }
      if (m.t !== 'act' || !p || socks.get(p.pid) !== ws) return;
      const fn = Object.prototype.hasOwnProperty.call(ACTIONS, String(m.a)) ? ACTIONS[m.a] : null;
      if (!fn) return ws.send(JSON.stringify({ t: 'res', id: m.id, ok: false, error: 'Unknown action' }));
      if (!p.setup && !OPEN.has(m.a)) throw new G.GameError('Raise your flag first');
      const d = fn(p, m.p && typeof m.p === 'object' ? m.p : {}, ctx);
      if (!QUIET.has(m.a)) changed(p);
      ws.send(JSON.stringify({ t: 'res', id: m.id, ok: true, data: d ?? null }));
    } catch (e) {
      if (!(e instanceof G.GameError)) console.error('[ws]', e);
      ws.send(JSON.stringify({ t: 'res', id: m.id, ok: false, error: e instanceof G.GameError ? e.message : 'Something went wrong on the server' }));
    }
  });

  ws.on('close', () => {
    clearTimeout(hello);
    if (!p || socks.get(p.pid) !== ws) return;
    socks.delete(p.pid); online.delete(p.pid);
    p.seen = Date.now();
    M.disconnected(p.pid);
    const a = AL.of(p); if (a) AL.push(a);
    DB.saveSoon();
  });
});
setInterval(() => { for (const ws of wss.clients) { if (!ws.alive) { ws.terminate(); continue; } ws.alive = false; ws.ping(); } }, 25000).unref();

server.listen(PORT, '0.0.0.0', () => console.log(`Scars Of War is running at http://localhost:${PORT}`));
const stop = async () => { await DB.flush(); process.exit(0); };
process.on('SIGINT', stop); process.on('SIGTERM', stop);
