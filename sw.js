// Réseau d'abord : avec du réseau, toujours la dernière version (et les dernières sorties) ;
// sans réseau, l'appli s'ouvre avec la copie gardée en mémoire.
// À modifier seulement pour ajouter un fichier à FILES (indispensable au mode hors ligne).
const CACHE = 'sorties-1';
const FILES = [
  './', 'index.html', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png',
  'css/style.css', 'js/main.js', 'js/config.js', 'js/util.js', 'js/platforms.js', 'js/calendar.js',
  'data/releases.json',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  // Affiches TMDB : cache d'abord (elles ne changent pas), pour les revoir hors ligne.
  if (url.hostname === 'image.tmdb.org') {
    e.respondWith(caches.open(CACHE + '-img').then(async c => {
      const hit = await c.match(e.request);
      if (hit) return hit;
      const res = await fetch(e.request);
      if (res.ok || res.type === 'opaque') c.put(e.request, res.clone());
      return res;
    }));
    return;
  }
  if (url.origin !== location.origin) return; // Google, etc. : sans intervention
  e.respondWith(fetch(e.request).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return res;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
