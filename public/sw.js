// Service Worker za Native Web Push
self.addEventListener('install', function () {
  self.skipWaiting()
})

self.addEventListener('activate', function (event) {
  event.waitUntil(self.clients.claim())
})

self.addEventListener('push', function (event) {
  var data = {
    title: 'SalonPro',
    body: '',
    icon: '/favicon.ico',
    badge: '/favicon.ico',
    url: '/',
    tag: undefined,
  }

  if (event.data) {
    try {
      var parsed = event.data.json()
      for (var key in parsed) {
        if (Object.prototype.hasOwnProperty.call(parsed, key) && parsed[key] !== undefined && parsed[key] !== null) {
          data[key] = parsed[key]
        }
      }
    } catch {
      data.body = event.data.text()
    }
  }

  var options = {
    body: data.body || '',
    icon: data.icon || '/favicon.ico',
    badge: data.badge || '/favicon.ico',
    data: { url: typeof data.url === 'string' && data.url ? data.url : '/' },
  }

  if (typeof data.tag === 'string' && data.tag) {
    options.tag = data.tag
    options.renotify = true
  }

  event.waitUntil(self.registration.showNotification(data.title || 'SalonPro', options))
})

self.addEventListener('notificationclick', function (event) {
  event.notification.close()
  var rawUrl = (event.notification.data && event.notification.data.url) || '/'
  var targetUrl
  try {
    targetUrl = new URL(rawUrl, self.location.origin)
    if (targetUrl.origin !== self.location.origin) {
      targetUrl = new URL('/', self.location.origin)
    }
  } catch {
    targetUrl = new URL('/', self.location.origin)
  }

  var targetHref = targetUrl.href
  var targetPath = targetUrl.pathname + targetUrl.search

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (clientList) {
      for (var i = 0; i < clientList.length; i++) {
        var client = clientList[i]
        try {
          var clientUrl = new URL(client.url)
          if (clientUrl.origin === self.location.origin && clientUrl.pathname + clientUrl.search === targetPath && 'focus' in client) {
            return client.focus()
          }
        } catch {
          // ignore malformed client URL
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetHref)
      }
    }),
  )
})
