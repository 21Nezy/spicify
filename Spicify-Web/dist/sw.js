const cacheName = 'ma-musique-v631-navigation';
const assets = ['./navigation.js?v=1', './navigation.css?v=1', './index.html', './audio-recovery.js?v=1', './audio-diagnostics.js?v=1', './ios-audio.js?v=1', './mobile.js?v=1', './mobile.css?v=1', './player.js?v=4', './player.css?v=2', './desktop.js?v=3', './desktop.css?v=2', './track-window.js?v=1', './ultimate.css?v=1', './intelligence.css?v=1', './intelligence.js?v=1', './intelligence-worker.js?v=1', './connect.css?v=1', './connect.js?v=11', './library-manager.css?v=1', './library-manager.js?v=1', './profile-backup.js?v=3', './playlist-studio.js?v=1', './audio-lab.js?v=1', './audio-lab.css?v=1', './audio-meter-worklet.js?v=1', './experience.css?v=3', './command-center.js?v=3', './audio-settings.css?v=1', './audio-settings.js?v=6', './premium.css?v=2', './premium.js?v=3', './style.css?v=51', './language.js?v=7', './app.js?v=631.1', './playlist-tools.js?v=12', './mini-player.js?v=7', './playlist-import.js?v=4', './listening-recap.js?v=5', './sound-preferences.js?v=11', './lyrics.js?v=13', './manifest.webmanifest', './spicify-black-180.png', './spicify-black-192.png', './spicify-black-512.png'];
const assetUrls = new Set(assets.map(asset => new URL(asset,self.registration.scope).href));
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
  if (!assetUrls.has(event.request.url)) return;
  event.respondWith(caches.match(event.request).then(response => response || fetch(event.request)));
});
