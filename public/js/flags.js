// Flags: uploaded pictures, or a designed flag drawn as SVG. Both are 3:2.
import { esc } from './dom.js';
import { GLYPHS } from './icons.js';

const shape = { // painted in the second colour over a 60x40 field
  solid: () => '', halves: () => '<path d="M0 20h60v20H0z"/>', bars: () => '<path d="M0 0h20v40H0zM40 0h20v40H40z"/>', stripes: () => '<path d="M0 0h60v8H0zM0 16h60v8H0zM0 32h60v8H0z"/>',
  cross: () => '<path d="M0 15h60v10H0z"/><path d="M15 0h10v40H15z"/>', saltire: () => '<path d="M0 0h8l52 35v5h-8L0 5zM60 0h-8L0 35v5h8L60 5z"/>', chevron: () => '<path d="M0 0l30 20L0 40z"/>',
  quarters: () => '<path d="M0 0h30v20H0zM30 20h30v20H30z"/>', disc: () => '<circle cx="30" cy="20" r="14.5"/>', diagonal: () => '<path d="M60 0v40H0z"/>',
};
const light = (c) => { const n = parseInt(c.slice(1), 16); return ((n >> 16) * 3 + ((n >> 8) & 255) * 6 + (n & 255)) / 10 > 150; };
export function flagSVG(f) {
  const c1 = /^#[0-9a-f]{6}$/i.test(f?.c1) ? f.c1 : '#5b6575', c2 = /^#[0-9a-f]{6}$/i.test(f?.c2) ? f.c2 : '#f4efe2', g = f?.e && f.e !== 'none' && GLYPHS[f.e];
  const ink = light(c1) && light(c2) ? '#1b1a20' : !light(c1) && !light(c2) ? '#fff6dc' : f.p === 'disc' ? c1 : '#fff6dc', edge = ink === '#1b1a20' ? '#fff6dc' : '#1b1a20';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 40" width="300" height="200" preserveAspectRatio="none"><defs><linearGradient id="s" x2="1" y2=".25"><stop offset="0" stop-color="#fff" stop-opacity=".26"/><stop offset=".3" stop-color="#000" stop-opacity=".2"/><stop offset=".55" stop-color="#fff" stop-opacity=".16"/><stop offset=".8" stop-color="#000" stop-opacity=".18"/><stop offset="1" stop-color="#fff" stop-opacity=".1"/></linearGradient></defs><path fill="${c1}" d="M0 0h60v40H0z"/><g fill="${c2}">${(shape[f?.p] || shape.solid)()}</g>${g ? `<g transform="translate(18.5 8.5) scale(.96)"><path d="${g}" fill="${ink}" stroke="${edge}" stroke-width="2.2" stroke-linejoin="round" paint-order="stroke"/></g>` : ''}<path fill="url(#s)" d="M0 0h60v40H0z"/></svg>`;
}
export const flagSrc = (f) => (f?.v ? `/api/flags/${encodeURIComponent(f.id)}?v=${f.v}` : 'data:image/svg+xml,' + encodeURIComponent(flagSVG(f)));
/** Flag for HTML. If an uploaded picture fails to load, the designed flag takes its place. */
export const flagEl = (f, cls = '') => (f ? `<img class="flag ${cls}" src="${esc(flagSrc(f))}" alt="" draggable="false" ${f.v ? `data-alt="${esc(flagSrc({ ...f, v: 0 }))}"` : ''}>` : `<span class="flag none ${cls}"></span>`);
document.addEventListener('error', (e) => { const i = e.target; if (i instanceof HTMLImageElement && i.dataset.alt) { i.src = i.dataset.alt; delete i.dataset.alt; } }, true);

/** Crop the middle of any picture to 3:2 and shrink it. Re-encoding also drops hidden photo data such as location. */
export async function cropFlag(file, max) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) throw new Error('Choose a PNG, JPG, or WebP image');
  if (file.size > max) throw new Error('That image is over 1 MB. Choose a smaller one.');
  let bmp; try { bmp = await createImageBitmap(file); } catch { throw new Error('That image could not be opened'); }
  const w = Math.min(bmp.width, bmp.height * 1.5), h = w / 1.5, c = document.createElement('canvas'); c.width = 600; c.height = 400;
  const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(bmp, (bmp.width - w) / 2, (bmp.height - h) / 2, w, h, 0, 0, 600, 400);
  const blob = (type, q) => new Promise((r) => c.toBlob(r, type, q));
  let b = await blob('image/png'); if (!b || b.size > max) b = await blob('image/jpeg', 0.88);
  return { blob: b, url: URL.createObjectURL(b) };
}
