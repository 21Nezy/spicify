const cacheName = 'ma-musique-mobile-v761.1';
const assets = ['./desktop-design.css?v=761.0', './desktop-design.js?v=760.16', './ultimate.js?v=761.0', './ultimate-panels.css?v=1', './studio-preferences.js?v=4', './studio-layout.js?v=6', './studio-shortcuts.js?v=1', './studio-widgets.js?v=1', './studio-design.js?v=5', './studio-design.css?v=5', './index.html', './navigation.js?v=730.1', './navigation.css?v=1', './audio-recovery.js?v=640.1', './audio-diagnostics.js?v=761.1', './ios-audio.js?v=1', './mobile.js?v=761.0', './mobile.css?v=761.0', './player.js?v=760.11', './immersive.css?v=3', './immersive.js?v=760.1', './player.css?v=2', './desktop.js?v=760.4', './desktop.css?v=1', './track-window.js?v=2', './ultimate.css?v=750.1', './intelligence.css?v=4', './music-radio.js?v=4', './intelligence.js?v=750.1', './intelligence-worker.js?v=3', './connect.css?v=760.16', './connect.js?v=760.15', './social.js?v=760.16', './social-playlists.js?v=3', './social-jam.js?v=1', './social-notifications.js?v=1', './social-share.js?v=3', './social-recaps.js?v=2', './social.css?v=2', './library-manager.css?v=740.1', './library-loader.js?v=760.16', './profile-backup.js?v=8', './playlist-studio.js?v=2', './audio-loudness.js?v=1', './audio-lab.js?v=730.1', './audio-lab.css?v=730.1', './audio-meter-worklet.js?v=1', './experience.css?v=760.15', './command-center.js?v=750.1', './audio-settings.css?v=1', './audio-settings.js?v=761.0', './premium.css?v=760.15', './premium.js?v=761.1', './style.css?v=51', './language.js?v=7', './smart-search.js?v=4', './smart-rules.js?v=2', './smart-search-ui.js?v=3', './smart-search.css?v=1', './app.js?v=761.1', './playlist-tools.js?v=13', './mini-player.js?v=760.11', './playlist-import.js?v=4', './listening-recap.js?v=760.10', './sound-preferences.js?v=761.1', './lyrics.js?v=730.1', './lyrics-editor.js?v=1', './manifest.webmanifest', './spicify-black-180.png', './spicify-black-192.png', './spicify-black-512.png'];
const assetUrls = new Set(assets.map(asset => new URL(asset,self.registration.scope).href));
self.addEventListener('install', event => {
  event.waitUntil((async()=>{
    const cache=await caches.open(cacheName);
    for(let start=0;start<assets.length;start+=8){
      const batch=assets.slice(start,start+8).map(url=>new Request(url,{cache:'reload'}));
      await Promise.all(batch.map(async request=>{
        const versioned=new URL(request.url).searchParams.has('v');
        const previous=versioned&&await caches.match(request);
        if(previous){await cache.put(request,previous);return;}
        await cache.add(request).catch(()=>cache.add(request));
      }));
    }
    await self.skipWaiting();
  })());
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
