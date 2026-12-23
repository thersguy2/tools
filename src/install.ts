import { useSyncExternalStore } from 'react'

/** Chrome and Edge offer this when the page can be installed as an app. Safari has File > Add to Dock instead. */
type Offer = Event & { prompt: () => Promise<unknown> }

let offer: Offer | null = null
const listeners = new Set<() => void>()
const set = (next: Offer | null) => { offer = next; listeners.forEach((run) => run()) }

addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); set(e as Offer) })
addEventListener('appinstalled', () => set(null))

/** Keeps a copy of the site so the app opens offline. Built site only, so it never gets in the way of development. */
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register(new URL('../sw.js', location.href), { scope: '../' }).catch(() => { /* only offline use is lost */ })
}

/** A function that opens the browser's install question, or null when there is nothing to offer. */
export function useInstall() {
  const now = useSyncExternalStore((run) => { listeners.add(run); return () => listeners.delete(run) }, () => offer)
  return now && (() => { set(null); void now.prompt() })
}
