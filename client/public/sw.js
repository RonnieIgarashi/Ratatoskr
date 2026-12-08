// Service Worker（PWA としてホーム画面に追加できるようにするための最小限）。
// メッセージの中身はキャッシュしない。画面の部品だけを扱う。通知（Web Push）は第1段階で足す。
const SHELL = 'rata-shell-v6';

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(caches.open(SHELL).then((c) => c.addAll(['./', './index.html', './styles.css', './manifest.webmanifest', './js/app.js'])));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== SHELL).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

// 画面の部品はネット優先（開発中に古い画面が残らないように）。つながらないときだけキャッシュを使う。
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith(fetch(req).catch(() => caches.match(req)));
});
