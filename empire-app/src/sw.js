/* Keeps a copy of the app on the device, so it opens without a connection, and shows reminders. */
const VERSION = '__VERSION__'
const SHELL = __FILES__
const KEEP = 'empire-files'

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))))
})
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== VERSION && k !== KEEP) await caches.delete(k)
    await self.clients.claim()
  })())
})
self.addEventListener('message', (e) => e.data === 'go' && self.skipWaiting())

self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url)
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/') || u.pathname.startsWith('/cal/')) return
  e.respondWith((async () => {
    const c = await caches.open(VERSION)
    const hit = (await c.match(e.request.mode === 'navigate' ? '/' : u.pathname)) ?? (await (await caches.open(KEEP)).match(u.pathname))
    if (hit) return hit
    const r = await fetch(e.request)
    // The painting in use and the barcode reader are kept the first time they are needed.
    if (r.ok && /^\/(paintings|assets)\//.test(u.pathname)) await (await caches.open(KEEP)).put(u.pathname, r.clone())
    return r
  })())
})

self.addEventListener('push', (e) => {
  let m = { title: 'Empire', body: '', tag: 'empire', url: '/' }
  try { m = { ...m, ...e.data.json() } } catch { /* shown as it is */ }
  e.waitUntil(self.registration.showNotification(m.title, { body: m.body, tag: m.tag, icon: '/icons/192.png', badge: '/icons/badge.png', data: { url: m.url } }))
})
self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  const url = new URL(e.notification.data?.url ?? '/', location.origin).href
  e.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    if (!open) return self.clients.openWindow(url)
    await open.navigate(url).catch(() => {})
    return open.focus()
  })())
})
