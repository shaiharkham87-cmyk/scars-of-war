// Embers that drift up behind the menus. They stop during battles, in hidden tabs, and for players who prefer less motion.
import { calm } from './dom.js';

export function embers(cv) {
  const g = cv.getContext('2d'), dot = document.createElement('canvas'), d = dot.getContext('2d'), G = d.createRadialGradient(16, 16, 0, 16, 16, 16); dot.width = dot.height = 32;
  G.addColorStop(0, '#ffe2a8'); G.addColorStop(0.2, '#ff9a3ccc'); G.addColorStop(1, '#ff5a1400'); d.fillStyle = G; d.fillRect(0, 0, 32, 32);
  const fit = () => { cv.width = innerWidth; cv.height = innerHeight; }, r = Math.random; fit(); addEventListener('resize', fit);
  const all = Array.from({ length: Math.round(Math.min(34, 10 + innerWidth / 50)) }, () => ({ x: r(), y: r(), v: 0.018 + r() * 0.05, s: 2.5 + r() * 6, f: r() * 9 })); let was = 0;
  const draw = (t) => {
    requestAnimationFrame(draw); if (t - was < 32) return; const dt = Math.min(0.1, (t - was) / 1000); was = t; if (calm.matches || document.body.classList.contains('in-battle')) { cv.hidden = true; return; } cv.hidden = false;
    g.clearRect(0, 0, cv.width, cv.height); g.globalCompositeOperation = 'lighter'; const T = t / 1000;
    for (const p of all) { p.y -= p.v * dt; p.x += Math.sin(T * 0.6 + p.f) * 0.012 * dt; if (p.y < -0.03) { p.y = 1.03; p.x = r(); } g.globalAlpha = (0.35 + 0.3 * Math.sin(T * 3 + p.f * 5)) * Math.min(1, p.y * 2.4); g.drawImage(dot, p.x * cv.width - p.s, p.y * cv.height - p.s, p.s * 2, p.s * 2); }
  }; requestAnimationFrame(draw);
}
