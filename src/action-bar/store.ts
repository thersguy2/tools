import { useSyncExternalStore } from 'react'
import { toast } from 'sonner'
import { abilities, abilityFor, pictureFor } from './abilities'
import { exportPng } from './draw'
import { download, readIcons, readImage, type Added } from './files'
import { bestFor, fresh, GRID, labelOf, loadImage, N, readProject, type Icons, type Images, type State } from './state'

type Snapshot = { st: State; icons: Icons; images: Images; selected: number; canUndo: boolean; canRedo: boolean }

let st = fresh()
let icons: Icons = {}
let images: Images = {}
let selected = 0
let past: State[] = []
let next: State[] = []
let lastTag = ''
let lastTime = 0
let snapshot: Snapshot = { st, icons, images, selected, canUndo: false, canRedo: false }
const listeners = new Set<() => void>()

// Built-in pictures on the bar load when first needed. They stay out of `icons`, so they are never saved.
const pictures = new Map<string, Promise<void>>()
function loadPictures() {
  for (const { i } of st.slots) {
    if (i[0] !== '*' || pictures.has(i)) continue
    pictures.set(i, loadImage(pictureFor(i)).then((image) => { images = { ...images, [i]: image }; emit() }, () => { /* the lettered tile stays */ }))
  }
}

function emit() {
  if (selected >= st.bars * N) selected = 0
  loadPictures()
  snapshot = { st, icons, images, selected, canUndo: past.length > 0, canRedo: next.length > 0 }
  for (const listener of listeners) listener()
}
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
export const useBuilder = () => useSyncExternalStore(subscribe, () => snapshot)

/** Applies a change to a copy of the state. Quick edits with the same tag share one undo step. */
export function edit(change: (draft: State) => void, tag = '') {
  const now = Date.now()
  if (!tag || tag !== lastTag || now - lastTime > 900) past = [...past.slice(-79), st]
  lastTag = tag
  lastTime = now
  next = []
  st = structuredClone(st)
  change(st)
  emit()
  save()
}
export function undo() {
  const previous = past.at(-1)
  if (!previous) return
  past = past.slice(0, -1)
  next = [...next, st]
  st = previous
  lastTag = ''
  emit()
  save()
}
export function redo() {
  const following = next.at(-1)
  if (!following) return
  next = next.slice(0, -1)
  past = [...past, st]
  st = following
  lastTag = ''
  emit()
  save()
}
export function select(slot: number) {
  selected = slot
  emit()
}

const best = (id: string) => bestFor(id, st.shelf, icons)

export function place(id: string, slot = selected, advance = true) {
  const icon = best(id)
  edit((d) => Object.assign(d.slots[slot], { i: icon, z: 100 }))
  toast(`Placed ${labelOf(icon, icons)} in slot ${(slot % N) + 1}.`)
  select(advance ? (slot + 1) % (st.bars * N) : slot)
}
export function swap(from: number, to: number) {
  edit(({ slots }) => {
    const [a, b] = [slots[from], slots[to]]
    ;[a.i, b.i, a.z, b.z] = [b.i, a.i, b.z, a.z]
  })
  select(to)
}
export const emptySlot = () => edit((d) => Object.assign(d.slots[selected], { i: '', z: 100 }))
export function clearBar() {
  edit((d) => d.slots.forEach((slot) => Object.assign(slot, { i: '', z: 100 })))
  toast('Bar cleared. Undo brings it back.')
}
export function forgetIcon() {
  const id = st.slots[selected].i
  edit((d) => {
    d.shelf = d.shelf.filter((i) => i !== id)
    for (const slot of d.slots) if (slot.i === id) slot.i = ''
  })
}

const remember = (added: Added[]) => {
  icons = { ...icons, ...Object.fromEntries(added.map(({ id, name, src }) => [id, { name, src }])) }
  images = { ...images, ...Object.fromEntries(added.map(({ id, image }) => [id, image])) }
}

/** Adds icons. A newer picture for an ability also replaces the old one wherever it sits on a bar. */
export async function addIcons(files: File[], { folder = false, slot = -1 } = {}) {
  const reading = toast.loading('Reading files…')
  const { added, message } = await readIcons(files, folder)
  if (added.length) {
    const tiles = abilities.flatMap((a) => (a ? [`*${a.index}`] : []))
    remember(added)
    edit((d) => {
      const before = tiles.map((tile) => bestFor(tile, d.shelf, icons))
      d.shelf.push(...added.map((icon) => icon.id))
      const swaps = new Map<string, string>()
      tiles.forEach((tile, n) => {
        const now = bestFor(tile, d.shelf, icons)
        swaps.set(tile, now)
        swaps.set(before[n], now)
      })
      for (const s of d.slots) s.i = swaps.get(s.i) ?? s.i
      if (slot >= 0) added.forEach((icon, n) => { if (slot + n < d.bars * N) Object.assign(d.slots[slot + n], { i: icon.id, z: 100 }) })
    })
  }
  toast(message, { id: reading, duration: 6000 })
}
export async function setBarImage(file: File) {
  const added = await readImage(file).catch(() => null)
  if (!added) return void toast('That file could not be read as an image.')
  remember([added])
  edit((d) => { d.bar = { id: added.id, ...GRID }; d.frame = 'own' })
  toast('Bar image added.')
}

export async function exportBar() {
  const working = toast.loading('Rendering…')
  const { size } = st
  await Promise.all(pictures.values())
  const blob = await exportPng(st, images).catch(() => null)
  if (!blob) return void toast('This browser could not render an image that large. Choose a smaller slot size.', { id: working })
  download(`action-bar-${size}px.png`, blob)
  toast(`Exported action-bar-${size}px.png.`, { id: working })
}
export function saveProject() {
  const used = new Set([st.bar.id, ...st.shelf, ...st.slots.map((slot) => slot.i)])
  const kept = Object.fromEntries(Object.entries(icons).filter(([id]) => used.has(id)))
  download('action-bar-project.json', new Blob([JSON.stringify({ st, icons: kept })], { type: 'application/json' }))
  toast('Saved action-bar-project.json.')
}
async function adopt(data: unknown) {
  const project = await readProject(data)
  // Keep the current bar image when the project has none.
  if (!project.st.bar.id && st.bar.id) project.st.bar = st.bar
  icons = { ...icons, ...project.icons }
  images = { ...images, ...project.images }
  st = project.st
}
export async function openProject(file: File) {
  try {
    const data = JSON.parse(await file.text())
    if (Array.isArray(data?.layout)) {
      // A layout file only names abilities and keybinds for bar 1; icons, frame and other bars stay.
      edit((d) => {
        for (let i = 0; i < N; i++) {
          const entry = data.layout[i] ?? {}
          const index = abilityFor(String(entry.ability ?? ''))
          d.slots[i] = { i: index < 0 ? '' : best(`*${index}`), k: String(entry.key ?? '').slice(0, 5), z: 100 }
        }
      })
      select(0)
      return void toast('Layout placed on bar 1. Undo brings the old one back.')
    }
    const before = st
    await adopt(data)
    past = [...past, before]
    next = []
    emit()
    save()
    toast('Project opened.')
  } catch {
    toast('That file is not an action bar project.')
  }
}

// Browser storage. The names and format match the first version of the builder, so earlier work still loads.
let db: IDBDatabase | undefined
let timer: ReturnType<typeof setTimeout> | undefined
function save() {
  clearTimeout(timer)
  timer = setTimeout(() => {
    try {
      db?.transaction('s', 'readwrite').objectStore('s').put(JSON.stringify({ st, icons }), 'now')
    } catch { /* storage is full or blocked; the page still works */ }
  }, 250)
}
try {
  const request = indexedDB.open('action-bar-builder', 1)
  request.onupgradeneeded = () => request.result.createObjectStore('s')
  request.onsuccess = () => {
    db = request.result
    const read = db.transaction('s').objectStore('s').get('now')
    read.onsuccess = async () => {
      if (!read.result || past.length) return
      try {
        await adopt(JSON.parse(read.result))
        emit()
      } catch { /* unreadable save: start fresh */ }
    }
  }
} catch { /* private browsing without storage */ }
