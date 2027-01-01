// WebSocket connection to the same origin the page was loaded from, with auto-reconnect.
const wsProto = location.protocol === 'https:' ? 'wss:' : 'ws:';
const wsUrl = wsProto + '//' + location.host + '/ws';
const TOKEN = 'oathmarch.token', SAVE = 'oathmarch.save', CACHE = 'oathmarch.profile';

const handlers = {}, waiting = new Map();
let ws = null, seq = 1, retry = 0, stopped = false, pingAt = 0;
export const net = { ready: false, token: localStorage.getItem(TOKEN) };
export const on = (t, f) => { handlers[t] = f; };
const emit = (t, m) => handlers[t]?.(m);

export const cached = () => { try { return JSON.parse(localStorage.getItem(CACHE)); } catch { return null; } };
/** Full progress lives in localStorage too: a readable copy, and a signed copy the server can restore from. */
function persist(m) {
  try {
    if (m.token) { net.token = m.token; localStorage.setItem(TOKEN, m.token); }
    if (m.save) localStorage.setItem(SAVE, m.save);
    if (m.profile) localStorage.setItem(CACHE, JSON.stringify(m.profile));
  } catch { /* storage full or blocked: the server copy still holds */ }
}

export function connect() {
  if (stopped) return;
  ws = new WebSocket(wsUrl);
  ws.onopen = () => ws.send(JSON.stringify({ t: 'hello', token: net.token, save: net.token ? localStorage.getItem(SAVE) : undefined }));
  ws.onmessage = (e) => {
    pingAt = Date.now();
    const m = JSON.parse(e.data);
    if (m.t === 'res') { const w = waiting.get(m.id); waiting.delete(m.id); if (w) { clearTimeout(w.timer); m.ok ? w.ok(m.data) : w.no(new Error(m.error)); } return; }
    if (m.t === 'welcome') { retry = 0; net.ready = true; persist(m); emit('status', true); } else if (m.t === 'profile') persist(m);
    emit(m.t, m);
  };
  ws.onclose = (e) => {
    net.ready = false;
    for (const w of waiting.values()) { clearTimeout(w.timer); w.no(new Error('Connection lost. Try again in a moment.')); } waiting.clear();
    if (e.code === 4001) { stopped = true; emit('replaced'); return; }
    emit('status', false);
    setTimeout(connect, Math.min(8000, 500 * 2 ** retry++) * (0.8 + Math.random() * 0.4));
  };
}
setInterval(() => { // notice dead connections (sleeping phones, dropped tunnels)
  if (!net.ready) return; if (Date.now() - pingAt > 35000) return ws.close(); ws.send('{"t":"ping"}');
}, 12000);

export function act(a, p = {}) {
  return new Promise((ok, no) => {
    if (!net.ready) return no(new Error('You are offline. Reconnecting…'));
    const id = seq++, timer = setTimeout(() => { waiting.delete(id); no(new Error('The server took too long to answer.')); }, 10000);
    waiting.set(id, { ok, no, timer }); ws.send(JSON.stringify({ t: 'act', id, a, p }));
  });
}
export const resume = () => { stopped = false; connect(); };
