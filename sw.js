// Cache do app e dos modelos de IA, para abrir rápido e funcionar offline depois do 1º uso.
const VERSION = 'goat-v1';
const SHELL = [
  './',
  'index.html',
  'manifest.webmanifest',
  'assets/css/app.css',
  'assets/js/app.js',
  'assets/js/analyzer.js',
  'assets/js/landmarks.js',
  'assets/js/vision.js',
  'assets/js/share.js',
  'assets/js/history.js',
  'assets/icons/icon.svg',
  'assets/icons/icon-192.png',
];
const RUNTIME = /^https:\/\/(cdn\.jsdelivr\.net|unpkg\.com|storage\.googleapis\.com|fonts\.(googleapis|gstatic)\.com)\//;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET') return;
  const url = request.url;

  // Modelos e bibliotecas versionadas: cache primeiro.
  if (RUNTIME.test(url)) {
    e.respondWith(
      caches.open(VERSION).then(async (c) => {
        const hit = await c.match(request);
        if (hit) return hit;
        const res = await fetch(request);
        if (res.ok || res.type === 'opaque') c.put(request, res.clone());
        return res;
      }),
    );
    return;
  }

  // Arquivos do app: rede primeiro (pega atualizações), cache se offline.
  if (new URL(url).origin === self.location.origin) {
    e.respondWith(
      fetch(request)
        .then((res) => {
          const copy = res.clone();
          caches.open(VERSION).then((c) => c.put(request, copy));
          return res;
        })
        .catch(() => caches.match(request).then((r) => r || caches.match('index.html'))),
    );
  }
});
