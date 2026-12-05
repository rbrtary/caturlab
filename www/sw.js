// Service worker: menyimpan file aplikasi (termasuk engine) supaya bisa dibuka offline.
// Data chess.com TIDAK disimpan di sini; selalu diambil langsung dari jaringan.
// Naikkan VERSION setiap kali file aplikasi berubah supaya cache lama dibuang.

const VERSION = 'caturlab-v1';
const ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/app.css',
  './js/app.js',
  './js/board.js',
  './js/charts.js',
  './js/chesscom.js',
  './js/engine.js',
  './js/evalbar.js',
  './js/evaluation.js',
  './js/gameline.js',
  './js/lines.js',
  './js/scoresheet.js',
  './js/storage.js',
  './js/ui.js',
  './js/modes/analysis.js',
  './js/modes/bot.js',
  './js/modes/review.js',
  './js/modes/stats.js',
  './vendor/chess.js',
  './vendor/chessground.min.js',
  './vendor/chessground.base.css',
  './vendor/chessground.cburnett.css',
  './engine/stockfish-19-lite-single.js',
  './engine/stockfish-19-lite-single.wasm',
  './fonts/atkinson-hyperlegible-next-latin-wght-normal.woff2',
  './fonts/atkinson-hyperlegible-next-latin-ext-wght-normal.woff2',
  './icons/icon.svg',
  './icons/icon-192.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(VERSION)
      .then((cache) => cache.addAll(ASSETS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Stale-while-revalidate untuk file milik aplikasi sendiri.
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith(
    caches.open(VERSION).then(async (cache) => {
      const cached = await cache.match(request, { ignoreSearch: true });
      const network = fetch(request)
        .then((response) => {
          if (response.ok && response.type === 'basic') cache.put(request, response.clone());
          return response;
        })
        .catch(() => cached || Response.error());
      return cached || network;
    }),
  );
});
