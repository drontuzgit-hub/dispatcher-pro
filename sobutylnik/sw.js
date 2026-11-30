// Service worker «Собутыльника»: кэш оболочки приложения и баз, работа без интернета.
// Офлайн-пакет (модели Vosk/Piper) будет храниться в отдельном кэше 'sob-pack-*'.
const VERSION = 'sob-lite-v1';
const SHELL = [
  './', './index.html', './style.css', './manifest.webmanifest',
  './icons/icon.svg', './icons/icon-192.png', './icons/icon-512.png',
  './vendor/dexie.min.js',
  './src/app.js', './src/avatar.js', './src/characters.js', './src/memory.js', './src/names.js',
  './src/safety.js', './src/sound.js', './src/speech.js', './src/stages.js',
  './src/brain/engine.js', './src/brain/cloud.js',
  './data/lite/toasts.json', './data/lite/jokes.json', './data/lite/snacks.json', './data/lite/cocktails.json',
  './data/lite/games.json', './data/lite/songs.json', './data/lite/law.json',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(
    keys.filter((k) => k.startsWith('sob-lite-') && k !== VERSION).map((k) => caches.delete(k))
  )).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return; // ИИ-прокси и прочее — напрямую в сеть
  // Сначала сеть (чтобы обновления приходили сразу), без сети — кэш
  e.respondWith(
    fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match('./index.html')))
  );
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then((list) => {
    for (const c of list) if ('focus' in c) return c.focus();
    return self.clients.openWindow('./');
  }));
});
