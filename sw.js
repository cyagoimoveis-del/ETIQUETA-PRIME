const CACHE_NAME = "etiqueta-pro-shell-v7-prime";
const APP_SHELL = [
  "./",
  "./index.html",
  "./manifest.webmanifest?v=prime1",
  "./prime-tab.png",
  "./prime-192.png",
  "./prime-512.png",
  "./prime-mask.png"
];

// Instala e guarda somente os arquivos estáticos do próprio app.
// APIs do Supabase e bibliotecas externas não são armazenadas em cache.
self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(key => key.startsWith("etiqueta-pro-shell-") && key !== CACHE_NAME).map(key => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);

  // Não intercepta POST, chamadas ao Supabase ou outros domínios.
  if (request.method !== "GET" || url.origin !== self.location.origin) return;

  // Navegação: tenta a versão atual online; usa a cópia local se estiver sem internet.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request, {cache:"no-cache"})
        .then(response => {
          if (!response.ok) return response;
          const copy = response.clone();
          caches.open(CACHE_NAME).then(cache => cache.put("./index.html", copy));
          return response;
        })
        .catch(() => caches.match("./index.html"))
    );
    return;
  }

  // Arquivos estáticos do app: cache primeiro, rede como alternativa.
  event.respondWith(
    caches.match(request).then(cached => {
      if (cached) return cached;
      return fetch(request).then(response => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
        }
        return response;
      });
    })
  );
});
