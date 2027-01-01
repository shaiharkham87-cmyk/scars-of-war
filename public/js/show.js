// Set pieces: the living home town, pack opening, the prize wheel, confetti.
import * as D from '../shared/data.js';
import { drawUnit, look, img } from './art.js';
import { TOWN, drawTownArt, smoke, flames, waveFlag, puff } from './bases.js';
import { Sky } from './weather.js';
import { $, $$, esc, num, icon, hydrate, calm } from './ui.js';
import { sfx } from './audio.js';

const TAU = Math.PI * 2;
function fit(cv) { const d = Math.min(2, devicePixelRatio || 1), w = cv.clientWidth, h = cv.clientHeight; if (cv.width !== Math.round(w * d) || cv.height !== Math.round(h * d)) { cv.width = Math.round(w * d); cv.height = Math.round(h * d); } const g = cv.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0); return [g, w, h]; }

/* ------------------------------------------------------------------- town */
let townAt = null; // sideways scroll on narrow screens, kept between repaints
/** The home scene: the painted town for your tier, with smoke, banners, weather, and a parade that grows with your army. */
export function paintTown(box, p, weather) {
  if (!box) return; const still = $('#town', box), cv = $('#muster', box), pan = $('.town-pan', box), f = p.flag, tier = f.base.tier, T = TOWN[tier], src = `/assets/bases/tier${tier}.webp`, sky = new Sky(weather.id, 0.72), hurt = f.base.destroyed ? 1 : 1 - f.base.hp / f.base.max, n = Math.min(21, Math.max(4, Math.round(Math.sqrt(p.armySize) * 0.9))), kinds = Object.entries(p.army).filter(([, c]) => c > 0).sort((a, b) => b[1] - a[1]), troops = [];
  for (const [id, c] of kinds) for (let i = Math.max(1, Math.round((c / p.armySize) * n)); i > 0 && troops.length < n; i--) troops.push(id);
  const centre = () => { const m = pan.scrollWidth - pan.clientWidth; if (m > 4) pan.scrollLeft = townAt ?? Math.max(0, Math.min(m, (T.pins.keep[0] * 0.65 + T.pins.barracks[0] * 0.35) / 1280 * pan.scrollWidth - pan.clientWidth / 2)); }; centre(); pan.addEventListener('scroll', () => { if (pan.isConnected && pan.scrollWidth > pan.clientWidth + 4) townAt = pan.scrollLeft; }, { passive: true });
  let done = '', last = 0;
  const ground = () => { // the painting itself, repainted only when its size or pictures change
    const art = { tier, castle: p.castle, ruin: f.base.destroyed }, key = [still.clientWidth, still.clientHeight].join(); if (key === done || !img(src).ok) return;
    const [g, w] = fit(still); if (drawTownArt(g, art, 0, 0, w)) done = key;
  };
  const draw = (ts) => {
    ground(); const t = ts / 1000, [g, w, h] = fit(cv), k = w / 1280; if (!w) return; g.clearRect(0, 0, w, h);
    g.save(); g.scale(k, k); g.globalCompositeOperation = 'lighter'; const [kx, ky] = T.pins.keep, r = 330; g.globalAlpha = 0.13 + Math.sin(t * 0.9) * 0.035; g.drawImage(puff('255,190,96'), kx - r, ky - r * 0.5, r * 2, r * 2); for (const [x, y] of T.fires) { const q = 46 + Math.sin(t * 7 + x) * 5; g.globalAlpha = 0.5 + Math.sin(t * 11) * 0.08; g.drawImage(puff('255,140,50'), x - q, y - q, q * 2, q * 2); } g.restore();
    g.save(); g.scale(k, k); for (const [x, y, s] of T.smoke) smoke(g, x, y, 22 * s, t + x, { a: 0.24 * Math.min(1, s + 0.3) });
    for (const [x, y, s] of T.poles) waveFlag(g, f, x, y, s, t + x * 0.01);
    const [tx, ty, tw, th, size] = T.troops, rows = Math.ceil(troops.length / 7); troops.forEach((id, i) => { const row = Math.floor(i / 7), m = Math.min(7, troops.length - row * 7), x = tx + tw / 2 + ((i % 7) - (m - 1) / 2) * (tw / 7), y = ty + (rows > 1 ? (row / (rows - 1)) * th : th / 2), s = size * look(id).scale; g.globalAlpha = 0.6; g.drawImage(puff('10,8,6'), x - s * 0.34, y - s * 0.1, s * 0.68, s * 0.2); g.globalAlpha = 1; drawUnit(g, id, x, y - Math.abs(Math.sin(t * 2 + i * 1.3)) * 1.6, s, { t: t + i * 0.13, skin: p.equip[id] }); });
    if (hurt > 0.02) { const spots = [T.pins.gate, T.pins.keep, T.pins.barracks, T.pins.forge, T.pins.market]; for (let i = 0; i < Math.ceil(hurt * 5); i++) { const [x, y] = spots[i], s = 20 + hurt * 22; if (hurt > 0.25) flames(g, x + 44, y + 12, s, t + i); smoke(g, x + 44, y, s * 1.4, t + i * 2, { dark: true, a: 0.3 + hurt * 0.25 }); } }
    g.restore(); sky.draw(g, w, h, t);
  };
  const loop = (ts) => { if (!cv.isConnected) return; requestAnimationFrame(loop); if (ts - last < 32) return; last = ts; draw(calm.matches ? 600 : ts); };
  draw(600); requestAnimationFrame(loop);
}

/* ------------------------------------------------------------------ chest */
/** The war-chest at the heart of a pack opening. `open` runs 0 to 1 as the light breaks out. */
export function drawChest(cv, color, open) {
  const [g, w, h] = fit(cv), i = img('/assets/ui/pack_chest.png'); if (!w) return; g.clearRect(0, 0, w, h); const s = Math.min(w, h) * 0.86, x = w / 2, y = h * 0.54, rgb = [1, 3, 5].map((k) => parseInt(color.slice(k, k + 2), 16)).join();
  g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.6 + open * 0.4; const r = s * (0.66 + open * 0.3); g.drawImage(puff(rgb), x - r, y - r, r * 2, r * 2); g.restore(); g.globalAlpha = 0.7; g.drawImage(puff('4,6,12'), x - s * 0.5, y + s * 0.28, s, s * 0.26); g.globalAlpha = 1;
  if (i.ok) g.drawImage(i, x - s / 2, y - s / 2, s, s); if (!open) return;
  g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = open; for (const [c, k] of [[rgb, 0.85], ['255,246,214', 0.5]]) { const q = s * k * open; g.drawImage(puff(c), x - q, y - s * 0.12 - q, q * 2, q * 2); } const L = g.createLinearGradient(0, 0, 0, y); L.addColorStop(0, `rgba(${rgb},0)`); L.addColorStop(1, `rgba(255,244,210,.8)`); g.fillStyle = L; g.beginPath(); g.moveTo(x - s * 0.24, y - s * 0.1); g.lineTo(x - s * 0.6, 0); g.lineTo(x + s * 0.6, 0); g.lineTo(x + s * 0.24, y - s * 0.1); g.fill(); g.restore();
}

/* ----------------------------------------------------------- pack opening */
export function openPackShow(pack, cards) {
  const el = $('#packfx'), best = cards.reduce((a, c) => (D.RARITIES[c.rarity].order > D.RARITIES[a.rarity].order ? c : a)), col = D.RARITIES[best.rarity].color; let t0 = performance.now(), stage = 'shake', timers = [], flipped = 0;
  el.style.setProperty('--r', col); el.hidden = false;
  el.innerHTML = `<canvas class="fx"></canvas><div class="pf-chest"><canvas></canvas><p>${esc(pack.name)}</p></div><div class="pf-cards" hidden>${cards.map((c, i) => { const R = D.RARITIES[c.rarity], u = D.UNITS[c.unit]; return `<button class="pf-card" data-i="${i}" style="--r:${R.color}" aria-label="Reveal card ${i + 1}"><span class="in"><span class="back">${icon('alliance')}</span><span class="front"><em>${R.name}</em><canvas class="pt" data-unit="${c.unit}"></canvas><b>${esc(u.name)}</b>${c.isNew ? `<span class="new">New soldier!</span><span class="conv">${icon('recruits')}+${c.recruits}</span>` : `<span class="dup">Duplicate converted</span><span class="conv">${icon('shards')}+${num(c.shards)} ${icon('gold')}+${num(c.gold)}</span>`}</span></span></button>`; }).join('')}</div><div class="pf-foot" hidden><button class="btn big gold" id="pf-done">Reveal all</button></div>`;
  const chest = $('.pf-chest canvas', el), fx = $('.fx', el), parts = [];
  const flip = (c) => { if (c.classList.contains('up')) return; c.classList.add('up'); flipped++; const k = cards[+c.dataset.i], o = D.RARITIES[k.rarity].order; sfx('flip'); if (o >= 2 || k.isNew) setTimeout(() => sfx('rare'), 180); const r = c.getBoundingClientRect(); burst(r.left + r.width / 2, r.top + r.height / 2, D.RARITIES[k.rarity].color, 8 + o * 14); if (flipped === cards.length) $('#pf-done', el).textContent = 'Continue'; };
  const burst = (x, y, color, n) => { if (calm.matches) return; for (let i = 0; i < n; i++) { const a = Math.random() * TAU, v = 60 + Math.random() * 380; parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, c: Math.random() < 0.3 ? '#fff' : color, r: 1.5 + Math.random() * 4, t: 0, l: 0.5 + Math.random() * 0.9 }); } };
  const pop = () => {
    if (stage !== 'shake') return; stage = 'open'; t0 = performance.now(); sfx('packopen'); el.classList.add('burst'); $('.pf-chest', el).classList.add('open'); const r = chest.getBoundingClientRect(); burst(r.left + r.width / 2, r.top + r.height / 2, col, 120);
    timers.push(setTimeout(() => { $('.pf-chest', el).hidden = true; $('.pf-cards', el).hidden = false; $('.pf-foot', el).hidden = false; hydrate(el); $('#pf-done', el).focus(); $$('.pf-card', el).forEach((c, i) => timers.push(setTimeout(() => flip(c), 700 + i * 520))); }, 800));
  };
  timers.push(setTimeout(pop, calm.matches ? 300 : 1500)); for (let i = 0; i < 5; i++) timers.push(setTimeout(() => stage === 'shake' && sfx('shake'), 150 + i * 260));
  const close = () => { timers.forEach(clearTimeout); el.hidden = true; el.innerHTML = ''; el.className = ''; el.onclick = null; };
  el.onclick = (e) => { if (stage === 'shake') return pop(); if (e.target.closest('#pf-done')) { if (flipped < cards.length) $$('.pf-card', el).forEach(flip); else close(); return; } const c = e.target.closest('.pf-card'); if (c) flip(c); };
  let last = performance.now();
  (function loop(now) { if (el.hidden || !fx.isConnected) return; requestAnimationFrame(loop); const dt = Math.min(0.05, (now - last) / 1000), q = (now - t0) / 1000; last = now; if (chest.offsetParent) { drawChest(chest, pack.color, stage === 'open' ? Math.min(1, q * 4) : 0); chest.style.transform = stage === 'shake' && !calm.matches ? `rotate(${Math.sin(q * 46) * Math.min(7, q * 5)}deg) scale(${1 + q * 0.07})` : ''; } const [g, w, h] = fit(fx); g.clearRect(0, 0, w, h); g.globalCompositeOperation = 'lighter'; for (const p of parts) { p.t += dt; p.vx *= 0.97; p.vy = p.vy * 0.97 + 160 * dt; p.x += p.vx * dt; p.y += p.vy * dt; g.globalAlpha = Math.max(0, 1 - p.t / p.l); g.fillStyle = p.c; g.beginPath(); g.arc(p.x, p.y, p.r, 0, TAU); g.fill(); } for (let i = parts.length; i--;) if (parts[i].t > parts[i].l) parts.splice(i, 1); })(last);
}

/* ------------------------------------------------------------------ wheel */
// Slices are drawn in proportion to their real odds. Angles are measured clockwise from the top pointer.
const EDGE = D.WHEEL.reduce((a, w) => [...a, a.at(-1) + (w.w / 100) * TAU], [0]);
const PRIZE = { gold: '/assets/icons/gold.png', gems: '/assets/icons/gem_earned.png', shards: '/assets/icons/shards.png', supplies: '/assets/icons/wood.png', pack: '/assets/ui/pack_chest.png', skin: '/assets/ui/season_crown.png' };
let angle = 0;
export function drawWheel(cv, rot = angle, kick = 0) {
  if (!cv) return; const [g, w, h] = fit(cv), R = Math.min(w, h) / 2 - 16, cx = w / 2, cy = h / 2 + 6; g.clearRect(0, 0, w, h); g.save(); g.translate(cx, cy);
  g.fillStyle = '#12141d'; g.beginPath(); g.arc(0, 0, R + 12, 0, TAU); g.fill(); const rim = g.createLinearGradient(0, -R, 0, R); rim.addColorStop(0, '#f6d98a'); rim.addColorStop(1, '#8a5d1d'); g.strokeStyle = rim; g.lineWidth = 9; g.beginPath(); g.arc(0, 0, R + 5, 0, TAU); g.stroke();
  g.save(); g.rotate(rot - Math.PI / 2);
  D.WHEEL.forEach((s, i) => { const a = EDGE[i], b = EDGE[i + 1]; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, R, a, b); g.closePath(); g.fillStyle = s.color; g.fill(); const G = g.createRadialGradient(0, 0, R * 0.2, 0, 0, R); G.addColorStop(0, 'rgba(0,0,0,.35)'); G.addColorStop(0.7, 'rgba(0,0,0,0)'); G.addColorStop(1, 'rgba(255,255,255,.14)'); g.fillStyle = G; g.fill(); g.strokeStyle = '#f6d98a'; g.lineWidth = 1.6; g.stroke(); g.save(); g.rotate((a + b) / 2); g.fillStyle = '#fff7e2'; g.textAlign = 'right'; g.textBaseline = 'middle'; g.font = `700 ${Math.max(13, Math.min(19, R * 0.092))}px Grenze, Georgia, serif`; g.shadowColor = '#000'; g.shadowBlur = 3; g.shadowBlur = 5; const pic = img(PRIZE[s.kind]), z = Math.min(30, R * 0.15) * Math.min(1, (b - a) * 2.6), big = b - a > 0.3; if (pic.ok && big) g.drawImage(pic, R - 10 - z, -z / 2, z, z); g.fillText(s.label, R - (pic.ok && big ? z + 16 : 11), 0); g.restore(); });
  g.restore();
  for (let i = 0; i < 20; i++) { const a = (i / 20) * TAU; g.fillStyle = i % 2 ? '#fff2c4' : '#b3263a'; g.beginPath(); g.arc(Math.cos(a) * (R + 5), Math.sin(a) * (R + 5), 2.6, 0, TAU); g.fill(); }
  const H = g.createRadialGradient(-4, -6, 2, 0, 0, R * 0.17); H.addColorStop(0, '#ffe9ae'); H.addColorStop(1, '#9a6a22'); g.fillStyle = H; g.strokeStyle = '#12141d'; g.lineWidth = 3; g.beginPath(); g.arc(0, 0, R * 0.16, 0, TAU); g.fill(); g.stroke();
  g.translate(0, -R - 12); g.rotate(-kick); g.fillStyle = '#d4344a'; g.beginPath(); g.moveTo(-13, -5); g.lineTo(13, -5); g.lineTo(0, 27); g.closePath(); g.fill(); g.stroke(); g.fillStyle = '#f6d98a'; g.beginPath(); g.arc(0, 1, 4.5, 0, TAU); g.fill(); g.restore();
}
/** Spin with constant-friction deceleration and land exactly on the server's slice. */
export function spinWheel(cv, index) {
  return new Promise((done) => {
    const a = EDGE[index], b = EDGE[index + 1], pad = Math.min(0.03, (b - a) * 0.15), land = a + pad + Math.random() * (b - a - pad * 2), start = angle % TAU, target = TAU * 7 - land, dist = target - start, dur = calm.matches ? 1200 : 6200, t0 = performance.now(); let slice = -1, kick = 0;
    (function step(now) {
      if (!cv.isConnected) { angle = target % TAU; return done(); }
      const q = Math.max(0, Math.min(1, (now - t0) / dur)), e = 1 - (1 - q) ** 2.6; angle = start + dist * e;
      const at = (TAU - (angle % TAU)) % TAU, k = EDGE.findIndex((x, i) => at >= x && at < EDGE[i + 1]); if (k !== slice) { slice = k; kick = 0.5; sfx('tick'); } kick *= 0.86; drawWheel(cv, angle, kick);
      if (q < 1) requestAnimationFrame(step); else { angle %= TAU; setTimeout(done, 450); }
    })(t0);
  });
}

export function confetti(cv) {
  if (!cv || calm.matches) return; const P = Array.from({ length: 110 }, () => ({ x: Math.random(), y: -Math.random() * 0.6, v: 0.25 + Math.random() * 0.4, s: 4 + Math.random() * 6, a: Math.random() * TAU, c: ['#f6d98a', '#d4344a', '#3d7bf0', '#fff', '#3cc9bd'][(Math.random() * 5) | 0] })); let last = performance.now(); const end = last + 5000;
  (function loop(now) { if (!cv.isConnected || now > end) { if (cv.isConnected) fit(cv)[0].clearRect(0, 0, 9999, 9999); return; } requestAnimationFrame(loop); const dt = Math.min(0.05, (now - last) / 1000); last = now; const [g, w, h] = fit(cv); g.clearRect(0, 0, w, h); for (const p of P) { p.y += p.v * dt; p.a += dt * 5; g.save(); g.translate(p.x * w + Math.sin(p.a) * 12, p.y * h); g.rotate(p.a); g.fillStyle = p.c; g.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); g.restore(); } })(last);
}
