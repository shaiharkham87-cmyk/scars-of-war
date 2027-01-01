// Smallest shared helpers, free of other imports.
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const num = (n) => Math.round(n || 0).toLocaleString('en-US');
/** Short form for very large stores, so 999,999,999 still fits on a plate. */
export const short = (n) => (n >= 1e10 ? `${Math.floor(n / 1e9)}B` : n >= 1e7 ? `${Math.floor(n / 1e5) / 10}M` : num(n));
export const clock = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)), h = Math.floor(s / 3600), p = (x) => String(x).padStart(2, '0'); return `${p(h)}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`; };
export const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export const calm = matchMedia('(prefers-reduced-motion: reduce)');

