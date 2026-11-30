// 노스포 앱: 항상 최신 데이터를 먼저 받고, 인터넷이 끊기면 마지막으로 본 화면을 보여줌
const C = 'nospo-v1';
self.addEventListener('install', e => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(C).then(c => c.put(e.request.url.split('?')[0], copy)); }
    return r;
  }).catch(() => caches.match(e.request.url.split('?')[0])));
});
