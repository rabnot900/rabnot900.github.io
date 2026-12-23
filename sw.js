try { importScripts("https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.sw.js"); } catch (e) {}
var CACHE_NAME = 'rabanut-kfir-v5-cache-463';
var ASSETS_TO_CACHE = [
  './',
  './index.html',
  './manifest.json',
  './badge-96.png',
  './rabatzar_kashrut_data.js'
];

self.addEventListener('install', function(event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function(cache) {
      return cache.addAll(ASSETS_TO_CACHE);
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', function(event) {
  event.waitUntil(
    caches.keys().then(function(keys) {
      return Promise.all(
        keys.filter(function(k) { return k !== CACHE_NAME; })
            .map(function(k) { return caches.delete(k); })
      );
    })
  );
  self.clients.claim();
});

self.addEventListener('fetch', function(event) {
  if (event.request.method !== 'GET') return;
  var url = event.request.url || '';
  if (url.indexOf('script.google.com') !== -1 || url.indexOf('onesignal.com') !== -1 || url.indexOf('open-meteo.com') !== -1 || url.indexOf('hebcal.com') !== -1 || url.indexOf('sefaria.org') !== -1) {
    return;
  }
  event.respondWith(
    caches.open(CACHE_NAME).then(function(cache) {
      return cache.match(event.request).then(function(cached) {
        var fetchPromise = fetch(event.request).then(function(networkResp) {
          if (networkResp && (networkResp.status === 200 || networkResp.type === 'opaque')) {
            try { cache.put(event.request, networkResp.clone()); } catch (e) {}
          }
          return networkResp;
        }).catch(function() { return cached; });
        return cached || fetchPromise;
      });
    })
  );
});

self.addEventListener('notificationclick', function(event) {
  event.notification.close();
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function(clientList) {
      for (var i = 0; i < clientList.length; i++) {
        var client = clientList[i];
        if ('focus' in client) return client.focus();
      }
      if (clients.openWindow) return clients.openWindow('./');
    })
  );
});
