// Icon set: painted currency icons, a few coloured vectors, and single-colour glyphs.
const I = {
  power: '<path d="M3 3l10.5 10.5M21 3 10.5 13.5" stroke="#dfe5ee" stroke-width="2.6" stroke-linecap="round"/><path d="m11 16-3 3m-3-6 6 6m2-3 3 3m3-6-6 6M6 18l-3 3m15-3 3 3" stroke="#e7b04a" stroke-width="2.2" stroke-linecap="round"/>',
  energy: '<path d="M6 2v20" stroke="#dfe5ee" stroke-width="2.2" stroke-linecap="round"/><path d="M7 3.5c5-2 7 2 13 0l-3.5 5L20 14c-6 2-8-2-13 0z" fill="#ffc14d" stroke="#7c5516" stroke-width="1.3"/>',
};
export const GLYPHS = { // single-colour glyphs
  battle: 'M2 2l2 5 9 9-2 2 2 2 2.5-2.5L19 21l2-2-3.5-3.5L20 13l-2-2-2 2L7 4zM22 2l-5 2-4 4 2.5 2.5 4-4zM8.5 12.5 6 15l-2-2-2 2 2.5 2.5L2 20l2 2 3-3 2.5 2.5 2-2-2-2 1.5-2z',
  bosses: 'M3 2c-1 5 1 7 3 8-1 5 1 7 2 8v4h8v-4c1-1 3-3 2-8 2-1 4-3 3-8-1 3-3 4-5 4-2-2-6-2-8 0-2 0-4-1-5-4zm5.5 9 3 2-1 2-2.5-1zm7 0 .5 3-2.5 1-1-2zM10.5 18h3v2h-3z',
  quests: 'M5 2h12c2 0 3 1 3 3v3h-4v11c0 2-1 3-3 3H5c-2 0-3-1-3-3v-2h9v2c0 1 1 1 1 0V5c0-1 0-2 1-3H7c-1 0-1 1-1 2v10H4V5c0-2 0-3 1-3zm9 4v2M8 7h3v1.5H8zm0 3.5h3V12H8z',
  armory: 'M12 1.5 21 4c.5 9-2.5 15-9 18.5C5.5 19 2.5 13 3 4zm0 3L6 6c0 6 2 10 6 13z',
  shop: 'M7 8V6a5 5 0 0 1 10 0v2h3l1.5 14h-19L4 8zm2 0h6V6a3 3 0 0 0-6 0zm3 4-3 3.5 3 3.5 3-3.5z',
  spin: 'M12 1a11 11 0 1 0 0 22 11 11 0 0 0 0-22zm1 3a8 8 0 0 1 6 5l-5 2-1-.8zm-2 0v6l-1 .8-5-2a8 8 0 0 1 6-4.8zM4 12l5.5.3.5 1.2-4 4A8 8 0 0 1 4 12zm8 8a8 8 0 0 1-4.5-1.4l3.7-4.1h1.6l3.7 4.1A8 8 0 0 1 12 20zm6-2.5-4-4 .5-1.2L20 12a8 8 0 0 1-2 5.5z',
  alliance: 'M1.5 4h11v7c0 4.5-2 7.5-5.5 10-3.500-2.500-5.500-5.500-5.500-10zM14.500 4h8v7c0 4.500-2 7.500-5.500 10-1-.7-1.900-1.500-2.600-2.300C14 16.500 14.500 14 14.500 11z',
  ranks: 'M6 2h12v2h4c0 5-2 7-5 8-1 2-2 3-3.5 3.5V18H17v4H7v-4h3.5v-2.5C9 15 8 14 7 12 4 11 2 9 2 4h4zm0 4H4c.2 2 1 3 2.3 3.7zm12 0-.3 3.7C19 9 19.8 8 20 6z',
  mail: 'M2 4h20v16H2zm2.500 2.500 7.500 5.500 7.500-5.500zM4.500 9.500v8h15v-8L12 15z',
  lock: 'M7 10V7a5 5 0 0 1 10 0v3h2v12H5V10zm2 0h6V7a3 3 0 0 0-6 0zm3 4a1.5 1.5 0 0 0-.8 2.8V19h1.6v-2.2A1.5 1.5 0 0 0 12 14z',
  gear: 'm10 1-.5 3-2 1L4.5 4 2.5 7.5 5 9.5v3l-2.5 2L4.5 18l3-1 2 1 .5 3h4l.5-3 2-1 3 1 2-3.5-2.5-2v-3l2.5-2L19.5 4l-3 1-2-1L14 1zm2 6.5a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7z',
  clock: 'M12 1a11 11 0 1 0 0 22 11 11 0 0 0 0-22zm0 3a8 8 0 1 1 0 16 8 8 0 0 1 0-16zm-1.2 3v6l4.5 3 1.2-1.8-3.3-2.2V7z',
  close: 'm5 3-2 2 7 7-7 7 2 2 7-7 7 7 2-2-7-7 7-7-2-2-7 7z', check: 'm9 20-7-7 3-3 4 4L19 4l3 3z',
  globe: 'M12 1a11 11 0 1 0 0 22 11 11 0 0 0 0-22zM4 12c0-1.500.4-3 1.100-4.200L9 11l3 1-1 3 1 4.900A8 8 0 0 1 4 12zm9-8 4.500 2.200L16 9l-3 1-2.500-3zm3 9 3.800-1A8 8 0 0 1 16 18.800z', search: 'M10 2a8 8 0 1 0 4.700 14.500L20.500 22l2-2-5.600-5.600A8 8 0 0 0 10 2zm0 3a5 5 0 1 1 0 10 5 5 0 0 1 0-10z',
  hp: 'M12 21C5 15 2 12 2 8c0-5 7-7 10-2 3-5 10-3 10 2 0 4-3 7-10 13z', dmg: 'M21 2 9 11l-4-1-2 2 4 2-5 6 2 2 6-5 2 4 2-2-1-4z',
  speed: 'M6 2h7v9c3 2 8 2 8 6v3H4v-4c2-3 2-8 2-14z', range: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 3a7 7 0 1 1 0 14 7 7 0 0 1 0-14zm0 4a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  rate: 'M4 12a8 8 0 0 1 13-6l2-3 2 8-8-1 2.5-2A5 5 0 1 0 17 14h3A8 8 0 0 1 4 12z', star: 'm12 1 3.3 7.3 7.7.8-5.8 5.3L19 22l-7-4-7 4 1.8-7.6L1 9.1l7.7-.8z',
  tower: 'M4 2h4v3h2V2h4v3h2V2h4v8l-2 2v10h-4v-5a2 2 0 0 0-4 0v5H6V12l-2-2z', sword: 'M12 1 9.5 5v10h5V5zM6 16v2.5h4.5V23h3v-4.5H18V16z',
  wolf: 'M3 2l5 4h8l5-4-1 10-3 3-2 7h-6l-2-7-3-3zm5 8 1 3 2 .5zm8 0-3 3.5 2-.5zm-5.5 7 1.5 2 1.5-2z', flame: 'M12 1c1 5 7 8 7 14a7 7 0 0 1-14 0c0-3 2-5 3-7 1 2 2 3 3 3 1-3 0-6 1-10zm0 13c-2 2-3 3-3 4.5a3 3 0 0 0 6 0c0-1.5-1-2.5-3-4.5z',
  tree: 'M12 1 5 9h3l-4 6h3l-4 5h7.5v3h3v-3H21l-4-5h3l-4-6h3z', moon: 'M15 2a10 10 0 1 0 7 14A9 9 0 0 1 15 2z', hammer: 'M4 3h13l4 4-4 4h-3v11h-4V11H4z', boot: 'M6 2h7v9c3 2 8 2 8 6v3H4v-4c2-3 2-8 2-14z',
  sound: 'M3 8h4l6-5v18l-6-5H3zm13 0c2 2 2 6 0 8l1.5 1.5c3-3 3-8 0-11z', mute: 'M3 8h4l6-5v18l-6-5H3zm12 1 2.5 2.5L20 9l1.5 1.5L19 13l2.5 2.5L20 17l-2.5-2.5L15 17l-1.5-1.5L16 13l-2.5-2.5z', flag: 'M4 1.5h2V22H4zM7 3h13l-3 4 3 4H7z', plus: 'M10 3h4v7h7v4h-7v7h-4v-7H3v-4h7z',
  home: 'M2 11 12 2l10 9-1.500 2L20 12v10h-6v-6h-4v6H4V12l-.5 1z', map: 'M2 5l6-3 8 3 6-3v17l-6 3-8-3-6 3zm7 0v12l6 2.200V7.200z', wars: 'M2 2l2 5 9 9-2 2 2 2 2.500-2.500L19 21l2-2-3.500-3.500L20 13l-2-2-2 2L7 4zM22 2l-5 2-4 4 2.500 2.500 4-4zM8.500 12.500 6 15l-2-2-2 2 2.500 2.500L2 20l2 2 3-3 2.500 2.500 2-2-2-2 1.500-2z',
  fog: 'M3 6h13v2H3zm4 4h14v2H7zm-4 4h12v2H3zm5 4h12v2H8z', rain: 'M7 3a5 5 0 0 1 9 1 4 4 0 0 1 1 9H6A5 5 0 0 1 7 3zm0 12-2 6h2l2-6zm5 0-2 6h2l2-6zm5 0-2 6h2l2-6z', wind: 'M2 8h12a2.500 2.500 0 1 0-2.500-2.500H9A5 5 0 1 1 14 10.500H2zm0 4h16a4 4 0 1 1-4 4h2.500a1.500 1.500 0 1 0 1.500-1.500H2zm0 5h9v2.500H2z', sun: 'M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM11 1h2v4h-2zm0 18h2v4h-2zM1 11h4v2H1zm18 0h4v2h-4zM4 5.500 5.500 4l3 3L7 8.500zM15.500 17l1.500-1.500 3 3-1.500 1.500zM18.500 4 20 5.500l-3 3L15.500 7zM7 15.500 8.500 17l-3 3L4 18.500z',
  chat: 'M3 3h18v13H11l-6 5v-5H3zm4 4v2h10V7zm0 4v2h7v-2z', report: 'M4 2h2v20H4zm3 1h13l-4 5 4 5H7zm5 1.500v4h2v-4zm0 5v2h2v-2z', block: 'M12 1a11 11 0 1 0 0 22 11 11 0 0 0 0-22zm0 3c2 0 3.500.5 5 1.500L5.500 17A8 8 0 0 1 12 4zm0 16c-2 0-3.500-.5-5-1.500L18.500 7A8 8 0 0 1 12 20z', crown: 'M2 6l5 5 5-8 5 8 5-5-2 14H4zm3 15h14v2H5z', undo: 'M9 3v5h5a6 6 0 0 1 0 13H6v-3h8a3.500 3.500 0 0 0 0-7H9v5L2 9.500z', gate: 'M3 22V8a9 7 0 0 1 18 0v14h-4v-9h-2v9h-2v-9h-2v9H9v-9H7v9z', pin: 'M12 1a8 8 0 0 0-8 8c0 6 8 14 8 14s8-8 8-14a8 8 0 0 0-8-8zm0 5a3 3 0 1 1 0 6 3 3 0 0 1 0-6z',
};
const ART = { gold: 'gold', gems: 'gem_earned', bought: 'gem_bought', shards: 'shards', recruits: 'recruits', wood: 'wood', stone: 'stone', iron: 'iron', food: 'food' };
GLYPHS.fort = GLYPHS.tower; GLYPHS.territories = 'M11 1h2v1l7 2.800L13 7.500V11l3.200 3.800L18 13l5 9H1L9 11.500l2-.8z';
export const icon = (k, cls = '') => ART[k] ? `<img class="ic art ${cls}" src="/assets/icons/${ART[k]}.png" alt="" draggable="false">` : I[k] ? `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true" fill="none">${I[k]}</svg>` : `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="${GLYPHS[k] || GLYPHS.star}"/></svg>`;
