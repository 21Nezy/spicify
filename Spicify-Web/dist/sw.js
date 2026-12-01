const cacheName = 'ma-musique-v80-connect';
const assets = ['./', './index.html', './connect.css?v=1', './connect.js?v=3', './library-manager.css?v=1', './library-manager.js?v=1', './profile-backup.js?v=1', './playlist-studio.js?v=1', './audio-lab.js?v=1', './audio-lab.css?v=1', './audio-meter-worklet.js?v=1', './experience.css?v=1', './command-center.js?v=3', './audio-settings.css?v=1', './audio-settings.js?v=4', './premium.css?v=2', './premium.js?v=2', './style.css?v=50', './language.js?v=6', './app.js?v=80.1', './playlist-tools.js?v=10', './mini-player.js?v=5', './playlist-import.js?v=3', './listening-recap.js?v=3', './sound-preferences.js?v=7', './lyrics.js?v=10', './manifest.webmanifest', './spicify-black-180.png', './spicify-black-192.png', './spicify-black-512.png', './catalogue.json'];
self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(assets.map(url => new Request(url, {cache:'reload'})))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('ma-musique-') && key !== cacheName).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || event.request.headers.has('range')) return;
  if (event.request.mode === 'navigate') {
    const url = new URL(event.request.url);
    if (url.origin !== self.location.origin || !['/', '/index.html'].includes(url.pathname)) return;
    event.respondWith(fetch(event.request, {cache:'no-cache'}).catch(() => caches.match('./index.html')));
    return;
  }
  if (!assets.some(asset => new URL(asset, self.registration.scope).href === event.request.url)) return;
  event.respondWith(caches.match(event.request).then(response => response || fetch(event.request)));
});
