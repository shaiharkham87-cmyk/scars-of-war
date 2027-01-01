// A tiny driver for headless Chrome over its debugging protocol. Used by ui-smoke.js.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import WebSocket from 'ws';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const CHROME = process.env.CHROME || ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => fs.existsSync(p));
export class Page {
  constructor({ key, w, h, touch = false, tmp, shots }) { Object.assign(this, { key, w, h, touch, tmp, shots, seq: 1, cb: new Map(), errors: [] }); }
  async open(url) {
    const dir = path.join(this.tmp, this.key); this.proc = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--no-first-run', '--mute-audio', `--window-size=${this.w},${this.h}`, 'about:blank'], { stdio: 'ignore' });
    let port; for (let i = 0; i < 100 && !port; i++) { await sleep(100); try { port = fs.readFileSync(path.join(dir, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch { /* starting */ } }
    const t = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((x) => x.type === 'page'); this.ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => this.ws.once('open', r));
    this.ws.on('message', (raw) => { const m = JSON.parse(raw); if (m.id) { this.cb.get(m.id)?.(m); this.cb.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') this.errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') this.errors.push(m.params.args.map((a) => a.value || a.description).join(' ')); if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') this.errors.push(`${m.params.entry.text} ${m.params.entry.url || ''}`); });
    for (const d of ['Runtime', 'Page', 'Log']) await this.cdp(`${d}.enable`);
    await this.cdp('Emulation.setDeviceMetricsOverride', { width: this.w, height: this.h, deviceScaleFactor: 1, mobile: this.touch }); if (this.touch) await this.cdp('Emulation.setTouchEmulationEnabled', { enabled: true });
    await this.cdp('Page.navigate', { url });
  }
  cdp(method, params = {}) { return new Promise((ok, no) => { const id = this.seq++; this.cb.set(id, (m) => (m.error ? no(new Error(`${method}: ${m.error.message}`)) : ok(m.result))); this.ws.send(JSON.stringify({ id, method, params })); }); }
  async js(expression) { const r = await this.cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(`${this.key}: ${r.exceptionDetails.exception?.description || r.exceptionDetails.text} in ${expression.slice(0, 90)}`); return r.result.value; }
  async until(x, label = x, ms = 12000) { for (const t = Date.now(); Date.now() - t < ms;) { if (await this.js(`!!(${x})`)) return; await sleep(60); } await this.shot('FAILED'); throw new Error(`${this.key}: timed out on ${label}. ${this.errors.join('\n')}`); }
  async tap(x, y) { if (this.touch) { await this.cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await this.cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); } else for (const type of ['mousePressed', 'mouseReleased']) await this.cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 }); }
  async click(sel) { const q = JSON.stringify(sel); await this.until(`document.querySelector(${q})&&!document.querySelector(${q}).disabled`, `clickable ${sel}`); const [x, y] = await this.js(`(()=>{const e=document.querySelector(${q});if(!e.closest('#battle'))e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()`); await this.tap(x, y); await sleep(60); }
  async key_(k, code) { await this.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, text: k.length === 1 ? k : undefined }); await this.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code }); }
  async type(sel, text) { await this.js(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});e.focus();e.value='';})()`); await this.cdp('Input.insertText', { text }); }
  async shot(name) { if (!this.shots) return; const r = await this.cdp('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(this.shots, `${this.key}-${name}.png`), Buffer.from(r.data, 'base64')); }
  close() { this.proc?.kill(); }
}
