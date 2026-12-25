try { importScripts("https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.sw.js"); } catch (e) {}
var CACHE_NAME = 'rabanut-kfir-v5-cache-495';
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
      return Promise.all(
        ASSETS_TO_CACHE.map(function(url) {
          return fetch(new Request(url, { cache: 'reload' })).then(function(resp) {
            if (resp && resp.status === 200) return cache.put(url, resp);
          }).catch(function() {});
        })
      );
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
    }).then(function() {
      return self.clients.claim();
    })
  );
});

self.addEventListener('fetch', function(event) {
  if (event.request.method !== 'GET') return;
  var url = event.request.url || '';
  if (url.indexOf('script.google.com') !== -1 || url.indexOf('onesignal.com') !== -1 || url.indexOf('open-meteo.com') !== -1 || url.indexOf('hebcal.com') !== -1 || url.indexOf('sefaria.org') !== -1 || url.indexOf('firebaseio.com') !== -1 || url.indexOf('firebasedatabase.app') !== -1) {
    return;
  }
  var isAppShell = (
    event.request.mode === 'navigate' ||
    url.indexOf('.html') !== -1 ||
    url.indexOf('firebase-live.js') !== -1 ||
    url.indexOf('manifest.json') !== -1 ||
    url.endsWith('/')
  );
  if (isAppShell) {
    event.respondWith(
      fetch(event.request, { cache: 'no-store' }).then(function(networkResp) {
        if (networkResp && networkResp.status === 200) {
          var clone = networkResp.clone();
          caches.open(CACHE_NAME).then(function(cache) {
            try { cache.put(event.request, clone); } catch (e) {}
          });
        }
        return networkResp;
      }).catch(function() {
        return caches.open(CACHE_NAME).then(function(cache) {
          return cache.match(event.request).then(function(cached) {
            return cached || cache.match('./index.html');
          });
        });
      })
    );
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
