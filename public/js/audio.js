// Sound. /assets/audio/manifest.json names a recording for each cue. Any cue without one (null, or a file that is missing or broken)
// is synthesized with WebAudio instead, so a new recording only needs its file and its line in the manifest.
const KEY = 'oathmarch.audio';
const S = { muted: false, music: 0.5, sfx: 0.8, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
let ac, out, sfxBus, musBus, noiseBuf, theme = null, timer = null, step = 0, nextAt = 0;
const last = {};

export const settings = S;
export function setAudio(p) { Object.assign(S, p); localStorage.setItem(KEY, JSON.stringify(S)); apply(); }
function apply() { if (!ac) return; const t = ac.currentTime; out.gain.setTargetAtTime(S.muted ? 0 : 1, t, 0.03); sfxBus.gain.setTargetAtTime(S.sfx * 0.55, t, 0.03); musBus.gain.setTargetAtTime(S.music * 0.3, t, 0.05); }

/** Build the sound graph. Browsers keep it silent until the first tap or key press. */
function build() {
  if (!ac) {
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    ac = new AC(); out = ac.createGain(); sfxBus = ac.createGain(); musBus = ac.createGain();
    const comp = ac.createDynamicsCompressor(); comp.threshold.value = -6; comp.knee.value = 6; comp.ratio.value = 12; comp.attack.value = 0.002; comp.release.value = 0.12; sfxBus.connect(out); musBus.connect(out); out.connect(comp); comp.connect(ac.destination);
    noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    apply(); if (theme) play(); manifest.then(warm);
  }
}
/** Call from a tap or key press. */
export function unlock() { build(); if (ac?.state === 'suspended') ac.resume(); }
/** Set sound up ahead of time. Resolves true if this browser lets it play without a tap. */
export async function prime() {
  build(); if (!ac) return false;
  for (const n of OPENING) sample(n);
  if (ac.state !== 'running') await Promise.race([ac.resume().catch(() => {}), new Promise((r) => setTimeout(r, 350))]);
  return ac.state === 'running';
}
export const silent = () => S.muted || (!S.music && !S.sfx);

/* ------------------------------------------------------------- recordings */
const OPENING = ['impact', 'impact_heavy', 'tag_drop', 'slash', 'whoosh', 'menu_theme'], THEMES = { menu: ['menu_theme'], battle: ['battle_theme'], boss: ['boss_theme', 'battle_theme'] }, bufs = new Map();
/** Cue name to file name, read once at startup. Without a manifest, the recordings the game shipped with still play. */
const manifest = fetch('/assets/audio/manifest.json').then((r) => (r.ok ? r.json() : Promise.reject(new Error('missing')))).then((m) => (m && typeof m === 'object' ? m : {})).catch(() => Object.fromEntries(OPENING.map((n) => [n, `${n}.mp3`])));
/** Load one recording. Resolves null if the manifest has none, or if it cannot be fetched or decoded, and then the synth plays that cue. */
function sample(name) {
  if (!bufs.has(name)) {
    const o = { buf: null, done: false }; bufs.set(name, o);
    o.p = manifest.then((m) => { const f = Object.hasOwn(m, name) && m[name]; return typeof f === 'string' && f ? fetch(`/assets/audio/${f.split('/').map(encodeURIComponent).join('/')}`) : Promise.reject(new Error('no recording')); })
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error('missing')))).then((b) => new Promise((ok, no) => ac.decodeAudioData(b, ok, no))).then((b) => (o.buf = b), () => null).then((b) => { o.done = true; return b; });
  }
  return bufs.get(name).p;
}
/** Fetch the short effects ahead of time. Battle music is long, so it loads when it is first needed. */
function warm(m) { const long = new Set(Object.values(THEMES).flat()); for (const n of Object.keys(m)) if (m[n] && !long.has(n)) sample(n); }
export const samplesReady = (ms) => Promise.race([Promise.all(OPENING.map(sample)), new Promise((r) => setTimeout(r, ms))]);
/** Play a recorded effect at the sound effects volume. */
const activeImpacts = [];
export function cue(name, vol = 1, rate = 1) {
  const b = bufs.get(name)?.buf; if (!b || !ac || ac.state !== 'running') return;
  const isImp = name === 'impact' || name === 'impact_heavy';
  if (isImp) {
    const now = ac.currentTime;
    while (activeImpacts.length) {
      const prev = activeImpacts.shift();
      try { prev.gain.setTargetAtTime(0.28, now, 0.035); } catch {}
    }
  }
  const s = ac.createBufferSource(), g = ac.createGain(); s.buffer = b; s.playbackRate.value = rate; g.gain.value = vol * (isImp ? 1.15 : 1.5); s.connect(g).connect(sfxBus); s.start();
  if (b.duration > 4) { stinger?.stop(); stinger = { stop: (t = 0.5) => { const now = ac.currentTime; g.gain.cancelScheduledValues(now); g.gain.setTargetAtTime(0.0001, now, t / 3); try { s.stop(now + t + 0.1); } catch { /* already over */ } } }; } // a fanfare makes way for the next piece of music
  if (isImp) { activeImpacts.push(g); s.onended = () => { const i = activeImpacts.indexOf(g); if (i >= 0) activeImpacts.splice(i, 1); }; }
}
let hushed = false, stinger = null;
/** Hold back the ordinary interface sounds while the opening plays. */
export const hush = (on) => { hushed = on; };
document.addEventListener('visibilitychange', () => { if (ac) document.hidden ? ac.suspend() : ac.resume(); });

function tone(f, dur, { type = 'sine', to, vol = 0.3, at = 0, a = 0.005, bus = sfxBus, detune = 0 } = {}) {
  const t = ac.currentTime + at, o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); o.detune.value = detune; if (to) o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); o.connect(g).connect(bus); o.start(t); o.stop(t + dur + 0.03);
}
function noise(dur, { f = 1000, to, q = 1, vol = 0.3, at = 0, type = 'bandpass', bus = sfxBus } = {}) {
  const t = ac.currentTime + at, s = ac.createBufferSource(), b = ac.createBiquadFilter(), g = ac.createGain(); s.buffer = noiseBuf; b.type = type; b.Q.value = q; b.frequency.setValueAtTime(f, t); if (to) b.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); s.connect(b).connect(g).connect(bus); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.03);
}
const arp = (fs, gap, dur, o) => fs.forEach((f, i) => tone(f, dur, { ...o, at: (o?.at || 0) + i * gap }));

const FX = {
  click: () => { tone(420, 0.06, { type: 'triangle', to: 260, vol: 0.18 }); noise(0.03, { f: 2600, vol: 0.06 }); },
  card: () => tone(520, 0.08, { type: 'triangle', to: 700, vol: 0.15 }),
  error: () => { tone(170, 0.14, { type: 'square', vol: 0.1 }); tone(130, 0.18, { type: 'square', vol: 0.1, at: 0.09 }); },
  deploy: () => { noise(0.2, { f: 380, to: 90, vol: 0.5, type: 'lowpass' }); tone(150, 0.2, { to: 60, vol: 0.4 }); tone(590, 0.12, { type: 'triangle', vol: 0.1, at: 0.04 }); },
  melee: () => { noise(0.08, { f: 3600 + Math.random() * 1400, q: 5, vol: 0.28 }); tone(900 + Math.random() * 400, 0.09, { type: 'triangle', vol: 0.07 }); },
  arrow: () => noise(0.13, { f: 2700, to: 900, q: 3, vol: 0.2 }),
  magic: () => { tone(620, 0.22, { type: 'sawtooth', to: 180, vol: 0.08 }); noise(0.24, { f: 900, to: 260, vol: 0.2 }); },
  storm: () => { noise(0.16, { f: 5200, to: 1200, q: 2, vol: 0.3 }); tone(1500, 0.1, { type: 'square', to: 200, vol: 0.06 }); },
  blast: () => { noise(0.35, { f: 500, to: 70, vol: 0.55, type: 'lowpass' }); tone(110, 0.3, { to: 38, vol: 0.4 }); },
  fort_hit: () => { noise(0.28, { f: 620, to: 90, vol: 0.55, type: 'lowpass' }); tone(120, 0.24, { to: 44, vol: 0.45 }); for (let i = 0; i < 3; i++) noise(0.06, { f: 900 + Math.random() * 1400, q: 3, vol: 0.16, at: 0.06 + Math.random() * 0.2 }); },
  fort_collapse: () => { noise(1.9, { f: 520, to: 38, vol: 1, type: 'lowpass' }); tone(88, 1.5, { to: 24, vol: 0.8 }); tone(61, 1.2, { type: 'sawtooth', to: 26, vol: 0.25, at: 0.25 }); for (let i = 0; i < 14; i++) noise(0.14, { f: 260 + Math.random() * 1100, q: 2, vol: 0.38, at: 0.1 + Math.random() * 1.2 }); noise(0.5, { f: 200, to: 50, vol: 0.9, type: 'lowpass', at: 0.95 }); },
  walk: () => { noise(0.05, { f: 240 + Math.random() * 120, q: 1.5, vol: 0.13 }); },
  heal: () => arp([660, 880, 1100], 0.06, 0.28, { vol: 0.07 }),
  death: () => { tone(240, 0.16, { type: 'triangle', to: 80, vol: 0.14 }); noise(0.1, { f: 700, vol: 0.12 }); },
  tower: () => { noise(1.3, { f: 420, to: 45, vol: 0.95, type: 'lowpass' }); tone(95, 1, { to: 28, vol: 0.7 }); for (let i = 0; i < 6; i++) noise(0.12, { f: 300 + Math.random() * 700, vol: 0.35, at: 0.15 + Math.random() * 0.7 }); },
  upgrade: () => { arp([523, 659, 784, 1047], 0.07, 0.4, { type: 'triangle', vol: 0.2 }); noise(0.1, { f: 4200, q: 6, vol: 0.2 }); tone(2093, 0.6, { vol: 0.07, at: 0.28 }); },
  coin: () => { tone(1320, 0.1, { type: 'triangle', vol: 0.15 }); tone(1760, 0.22, { type: 'triangle', vol: 0.15, at: 0.07 }); },
  roar: () => { tone(85, 1.3, { type: 'sawtooth', to: 42, vol: 0.45, a: 0.12 }); tone(121, 1.1, { type: 'sawtooth', to: 50, vol: 0.28, a: 0.1, detune: 20 }); noise(1.3, { f: 600, to: 130, vol: 0.5 }); },
  warn: () => { tone(330, 0.18, { type: 'square', vol: 0.08 }); tone(330, 0.18, { type: 'square', vol: 0.08, at: 0.24 }); },
  shake: () => noise(0.13, { f: 260, q: 2, vol: 0.4 }),
  packopen: () => { noise(0.7, { f: 300, to: 6500, vol: 0.4 }); arp([392, 523, 659, 784, 1047, 1319], 0.05, 0.6, { type: 'triangle', vol: 0.16, at: 0.12 }); tone(65, 0.5, { to: 35, vol: 0.6 }); },
  flip: () => { noise(0.07, { f: 1800, to: 3200, vol: 0.22 }); tone(700, 0.08, { type: 'triangle', vol: 0.09 }); },
  rare: () => arp([784, 988, 1175, 1568], 0.08, 0.5, { type: 'triangle', vol: 0.16 }),
  tick: () => { tone(1150, 0.035, { type: 'square', vol: 0.09 }); noise(0.02, { f: 3200, vol: 0.14 }); },
  prize: () => { arp([523, 659, 784, 1047, 784, 1047, 1319], 0.1, 0.4, { type: 'triangle', vol: 0.2 }); arp([262, 330, 392, 523], 0.17, 0.5, { type: 'sawtooth', vol: 0.05 }); },
  turn: () => arp([392, 587], 0.09, 0.35, { type: 'triangle', vol: 0.2 }),
  build: () => { for (const at of [0, 0.14, 0.28]) { noise(0.07, { f: 1500, q: 4, vol: 0.4, at }); tone(240, 0.07, { type: 'square', to: 150, vol: 0.1, at }); } },
  horn: () => { for (const [f, at, d] of [[220, 0, 0.35], [330, 0.32, 0.9]]) for (const k of [1, 1.005, 2]) tone(f * k, d, { type: 'sawtooth', vol: k === 2 ? 0.03 : 0.1, at, a: 0.07 }); },
  victory: () => { const m = [[392, 0], [392, 0.15], [392, 0.3], [523, 0.45], [659, 0.75], [587, 1.05], [659, 1.2], [784, 1.5]]; for (const [f, at] of m) { tone(f, at > 1.4 ? 1.3 : 0.32, { type: 'sawtooth', vol: 0.11, at, a: 0.02 }); tone(f / 2, at > 1.4 ? 1.3 : 0.3, { type: 'triangle', vol: 0.18, at }); tone(f * 1.25, at > 1.4 ? 1.3 : 0.2, { type: 'triangle', vol: 0.07, at }); } for (const at of [0, 0.45, 1.05, 1.5]) noise(0.4, { f: 110, type: 'lowpass', vol: 0.7, at }); },
  defeat: () => { for (const [f, at] of [[311, 0], [294, 0.4], [262, 0.8], [196, 1.2]]) { tone(f, at > 1 ? 1.5 : 0.5, { type: 'sawtooth', vol: 0.09, at, a: 0.05 }); tone(f / 2, at > 1 ? 1.5 : 0.5, { type: 'triangle', vol: 0.2, at }); } },
};
// Busy battles would stack dozens of identical hits, so each sound has a minimum gap.
const GAP = { melee: 0.07, arrow: 0.07, magic: 0.1, blast: 0.1, heal: 0.5, death: 0.08, deploy: 0.05, storm: 0.1, walk: 0.13, fort_hit: 0.1 };
// The manifest's name for an effect, where it differs from the name the game uses.
const CUE = { melee: 'hit_melee', arrow: 'hit_ranged', magic: 'cast', storm: 'cast', blast: 'cannon' };
export function sfx(name) {
  if (!ac || S.muted || hushed || ac.state !== 'running') return;
  if (ac.currentTime - (last[name] ?? -9) < (GAP[name] || 0)) return;
  last[name] = ac.currentTime; const c = CUE[name] || name; if (bufs.get(c)?.buf) cue(c, 0.9); else FX[name]?.();
}

/* ------------------------------------------------------------------ music */
// The menu theme is a recording. The battle march is played live from notes, and so is a slow court theme if the recording cannot load.
const hz = (n) => 440 * Math.pow(2, (n - 69) / 12);
const SONGS = {
  menu: { bpm: 74, chords: [[50, 57, 62, 65], [48, 55, 60, 64], [55, 59, 62, 67], [50, 57, 60, 65], [53, 57, 60, 65], [48, 55, 60, 67], [45, 52, 57, 60], [50, 57, 62, 65]],
    lead: [74, 0, 0, 72, 69, 0, 72, 0, 76, 0, 74, 72, 67, 0, 0, 0, 71, 0, 74, 0, 79, 0, 77, 76, 74, 0, 0, 72, 69, 0, 0, 0, 77, 0, 76, 74, 72, 0, 69, 0, 72, 0, 0, 76, 79, 0, 0, 0, 76, 0, 72, 0, 69, 0, 71, 72, 74, 0, 0, 0, 0, 0, 0, 0] },
  battle: { bpm: 132, chords: [[38, 50, 53, 57], [38, 50, 53, 57], [34, 46, 50, 53], [36, 48, 52, 55], [38, 50, 53, 57], [43, 50, 55, 58], [34, 46, 50, 53], [33, 45, 49, 52]],
    lead: [62, 0, 65, 0, 69, 0, 67, 65, 62, 0, 0, 62, 65, 67, 69, 0, 70, 0, 69, 0, 65, 0, 62, 0, 64, 0, 67, 0, 72, 0, 70, 67, 69, 0, 74, 0, 72, 0, 69, 65, 67, 0, 70, 0, 74, 0, 70, 67, 65, 0, 62, 0, 65, 0, 70, 0, 69, 0, 0, 64, 61, 0, 57, 0] },
};
function note(song, i, at) {
  const bar = Math.floor(i / 8) % 8, b = i % 8, ch = song.chords[bar], L = song.lead[i % 64], n = (m, d, o) => tone(hz(m), d, { bus: musBus, at, ...o });
  if (song === SONGS.menu) {
    if (b === 0) { for (const m of ch) n(m, 3.1, { type: 'triangle', vol: 0.12, a: 0.5 }); n(ch[0] - 12, 2.6, { vol: 0.25, a: 0.1 }); }
    n(ch[[0, 2, 1, 3, 2, 3, 1, 2][b]] + 12, 0.9, { type: 'triangle', vol: 0.09 }); // lute
    if (L && Math.floor(i / 64) % 2) { n(L, 1, { vol: 0.15, a: 0.05 }); n(L + 12, 0.6, { vol: 0.03, a: 0.05 }); }
  } else {
    n(ch[0], 0.2, { type: 'sawtooth', vol: b % 2 ? 0.08 : 0.15 });
    if (b === 0 || b === 3 || b === 6) { tone(95, 0.22, { to: 42, vol: 0.55, bus: musBus, at }); noise(0.09, { f: 220, type: 'lowpass', vol: 0.3, bus: musBus, at }); }
    if (b === 2 || b === 6) noise(0.11, { f: 1900, vol: 0.24, bus: musBus, at }); noise(0.03, { f: 7000, vol: 0.06, bus: musBus, at });
    if (b === 0 || b === 4) for (const m of ch.slice(1)) n(m, 0.42, { type: 'sawtooth', vol: 0.05, a: 0.02 });
    if (L && Math.floor(i / 64) % 3) { n(L, 0.34, { type: 'square', vol: 0.055, a: 0.01 }); n(L, 0.34, { type: 'triangle', vol: 0.15 }); }
  }
}
function play() {
  clearInterval(timer); const now = theme;
  for (const n of THEMES[now]) { const b = bufs.get(n); if (!b?.done) return void sample(n).then(() => { if (theme === now && !deck) play(); }); if (b.buf) return startTheme(b.buf); }
  step = 0; nextAt = ac.currentTime + 0.1; const song = SONGS[now] || SONGS.battle, dt = 30 / song.bpm;
  timer = setInterval(() => { if (ac.state !== 'running') return; if (nextAt < ac.currentTime) nextAt = ac.currentTime + 0.05; while (nextAt < ac.currentTime + 0.25) { if (!S.muted && S.music > 0) note(song, step, nextAt - ac.currentTime); step++; nextAt += dt; } }, 60);
}
/* The first theme is exactly 16 bars at 100 bpm. Each pass begins just before the last one ends and the two cross-fade. The overlap equals the
   short silence every mp3 starts with, so the beat never slips. Any other recording loops over its whole length with a longer cross-fade. */
const BARS = 38.4, LEVEL = 1.9; let deck = null;
const loopOf = (b) => (Math.abs(b.duration - BARS) < 0.1 ? [BARS, 0.028] : [b.duration, Math.min(1.2, b.duration / 4)]);
function pass(at, fade) {
  const s = ac.createBufferSource(), g = ac.createGain(), d = deck, [loop, join] = loopOf(d.buf); s.buffer = d.buf; s.connect(g).connect(d.out);
  g.gain.setValueAtTime(0.0001, at); g.gain.linearRampToValueAtTime(1, at + fade); g.gain.setValueAtTime(1, at + loop - join); g.gain.linearRampToValueAtTime(0.0001, at + loop); s.start(at); s.stop(at + loop + 0.05); d.srcs = [...d.srcs.slice(-1), s]; d.next = at + loop - join;
}
function stopTheme(fade = 0.9) { const d = deck; if (!d) return; deck = null; const t = ac.currentTime; d.out.gain.cancelScheduledValues(t); d.out.gain.setValueAtTime(d.out.gain.value, t); d.out.gain.linearRampToValueAtTime(0.0001, t + fade); for (const s of d.srcs) try { s.stop(t + fade + 0.05); } catch { /* already over */ } }
function startTheme(buf) {
  stopTheme(); const t = ac.currentTime; deck = { buf, out: ac.createGain(), srcs: [], next: 0 }; deck.out.gain.setValueAtTime(0.0001, t); deck.out.gain.linearRampToValueAtTime(LEVEL, t + 1.1); deck.out.connect(musBus); pass(t + 0.05, 0.02);
  timer = setInterval(() => { if (deck && ac.state === 'running' && ac.currentTime > deck.next - 1) pass(Math.max(ac.currentTime, deck.next), loopOf(deck.buf)[1]); }, 300);
}
/** 'menu', 'battle', 'boss', or null. The old piece fades out as the new one comes in. */
export function music(name) { if (theme === name) return; theme = name; if (!ac) return; clearInterval(timer); stopTheme(); if (name) { stinger?.stop(); stinger = null; play(); } }
/** For tests: what is playing right now. */
export const nowPlaying = () => ({ theme, recorded: !!deck, state: ac?.state || 'none' });
