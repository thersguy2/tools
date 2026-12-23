// Lets the installed app open with no internet. vite.config.ts adds VERSION, FILES and FONTS above this when it builds.
// It only keeps copies of the site's own files. Saved bars are in IndexedDB, which this never touches.
/* global VERSION, FILES, FONTS */
const SITE = `shelf-site-${VERSION}`
const TYPE = 'shelf-fonts'

async function keepFonts() {
  const cache = await caches.open(TYPE)
  for (const url of FONTS) {
    const css = await fetch(url)
    if (!css.ok) continue
    await cache.put(url, css.clone())
    const files = [...(await css.text()).matchAll(/url\((https:[^)]+)\)/g)].map((m) => m[1])
    await Promise.all(files.map(async (file) => { if (!(await cache.match(file))) await cache.add(file) }))
  }
}

self.addEventListener('install', (event) => {
  self.skipWaiting()
  event.waitUntil((async () => {
    await (await caches.open(SITE)).addAll(FILES.map((file) => new Request(file, { cache: 'no-cache' })))
    await keepFonts().catch(() => { /* the page still works in a fallback font */ })
  })())
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith('shelf-site-') && key !== SITE) await caches.delete(key)
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  const ours = url.href.startsWith(self.registration.scope)
  const font = url.host === 'fonts.googleapis.com' || url.host === 'fonts.gstatic.com'
  if (request.method !== 'GET' || !(ours || font)) return
  event.respondWith((async () => {
    const kept = () => caches.match(request, { ignoreVary: true })
    // These names change whenever their contents do, so a kept copy is always right.
    if (url.host === 'fonts.gstatic.com' || url.pathname.includes('/assets/')) return (await kept()) ?? fetch(request)
    // Everything else asks the site first, so an update shows straight away.
    try { return await fetch(request) } catch (error) {
      const copy = await kept()
      if (copy) return copy
      throw error
    }
  })())
})
