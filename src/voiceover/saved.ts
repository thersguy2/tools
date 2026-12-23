import type { Phrase, Piece } from './takes'

/** What is remembered for each recording, so reopening the same file carries on. The audio itself is never stored. */
export type Saved = { v: 1; at: number; script: string; phrases: Phrase[]; pieces: Piece[]; missing: string[]; pause: number; quiet: number }

const open = () => new Promise<IDBDatabase>((ok, no) => {
  const r = indexedDB.open('voiceover-trimmer', 1)
  r.onupgradeneeded = () => r.result.createObjectStore('s')
  r.onsuccess = () => ok(r.result)
  r.onerror = () => no(r.error)
})
const wait = <T,>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error) })

export const keyOf = (file: File) => `${file.name}|${file.size}`

export async function readSaved(key: string): Promise<Saved | null> {
  try {
    const db = await open()
    const x = await wait<Saved | undefined>(db.transaction('s').objectStore('s').get(key))
    db.close()
    return x?.v === 1 ? x : null
  } catch { return null }
}

export async function writeSaved(key: string, x: Saved) {
  const db = await open()
  const s = db.transaction('s', 'readwrite').objectStore('s')
  await wait(s.put(x, key))
  // Keep the newest 20 recordings.
  const keys = await wait(s.getAllKeys())
  if (keys.length > 20) {
    const all = await wait(s.getAll()) as Saved[]
    keys.map((k, i) => [k, all[i].at] as const).sort((a, b) => b[1] - a[1]).slice(20).forEach(([k]) => s.delete(k))
  }
  db.close()
}
