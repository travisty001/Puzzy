const cacheName = 'piecework-offline-v4';
const assets = ['index.html', 'style.css', 'app.js', 'table.js', 'geometry.js', 'images.js',
  'art/coast.webp', 'art/garden.webp', 'art/market.webp'];
const urls = assets.map(asset => new URL(asset, self.registration.scope).href);
const home = urls[0];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(
    urls.map(url => new Request(url, { cache: 'reload' }))
  )));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys
    .filter(key => key.startsWith('piecework-offline-') && key !== cacheName)
    .map(key => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const {request} = event;
  if (request.method !== 'GET') return;
  const navigation = request.mode === 'navigate' &&
    [self.registration.scope, home].includes(request.url);
  const url = navigation ? home : request.url;
  if (!urls.includes(url)) return;
  // Keep each app release together, including its modules and artwork.
  event.respondWith(caches.open(cacheName).then(async cache =>
    (await cache.match(url)) ?? fetch(request)));
});
