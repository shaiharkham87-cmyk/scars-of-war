// App-shell cache. Network first, so players always get the newest build; cache is the fallback.
const CACHE = 'oathmarch-v12';
const SHELL = ['/', '/manifest.json', '/css/style.css', '/shared/data.js', '/shared/worldgen.js', '/shared/territory.js', '/icons/icon-192.png', '/icons/icon-512.png', '/assets/fonts/grenze-700.woff2', '/assets/ui/backdrop.webp', '/assets/ui/steel.png',
  ...['main', 'net', 'ui', 'dom', 'icons', 'screens', 'fort', 'territory', 'outpost', 'battle', 'board', 'anim', 'vfx', 'art', 'bases', 'flags', 'weather', 'globe', 'worldmap', 'terrain', 'atlas', 'chat', 'audio', 'show', 'opening', 'embers'].map((f) => `/js/${f}.js`)];

// Painted art. Fetched after the shell, so one slow or missing picture never blocks an update. Soldiers are cached as they appear.
const ART = [...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].flatMap((t) => [`bases/tier${t}.webp`, `bases/keep${t}.webp`]), ...['impact', 'impact_heavy', 'tag_drop', 'slash', 'whoosh', 'menu_theme'].map((f) => `audio/${f}.mp3`), 'maps/battle_arena.webp', 'ui/pack_chest.png', 'ui/season_crown.png',
  ...['grass', 'forest', 'hills', 'mountain', 'snow', 'desert', 'swamp', 'ocean', 'coast'].map((f) => `biomes/${f}.webp`), 'biomes/village.png',
  ...['bridge', 'cannon', 'wall', 'tower', 'bulwark', 'steamgun', 'turret', 'radar', 'aegis'].map((f) => `structs/${f}.png`), ...['gold', 'gem_earned', 'gem_bought', 'shards', 'recruits', 'wood', 'stone', 'iron', 'food'].map((f) => `icons/${f}.png`),
  ...['grubnok', 'vesska', 'kaelvhorr', 'madrigal', 'oruvaal'].map((f) => `bosses/${f}.png`)].map((f) => `/assets/${f}`);

self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); caches.open(CACHE).then((c) => Promise.allSettled(ART.map((f) => c.add(f)))); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  // Never touch the live socket, the API, other origins, or anything that is not a plain GET.
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/ws') || u.pathname.startsWith('/api/')) return;
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(u.pathname, copy)); }
    return r;
  }).catch(async () => (await caches.match(u.pathname)) || (e.request.mode === 'navigate' ? caches.match('/') : Response.error())));
});
