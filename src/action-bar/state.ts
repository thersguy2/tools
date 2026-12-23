import { abilities, abilityFor } from './abilities'

export const N = 14
export const FRAMES = { own: 'My own bar image', plum: 'Plum steel', chalk: 'Chalk', ink: 'Flat ink', tide: 'Tideglass', custom: 'Solid colour', none: 'No frame, slots only' }
export type Frame = keyof typeof FRAMES
export type Colour = 'red' | 'cyan'
/** i: '' (empty), '*12' (an ability's built-in picture, or its lettered tile until that loads) or the id of an added icon. k: keybind. z: zoom %. */
export type Slot = { i: string; k: string; z: number }
/** Where the slots sit on an uploaded bar image, as fractions of its width (y: of its height). */
export type Grid = { x: number; y: number; s: number; p: number }
export type State = {
  v: 2; bars: number; layout: number; frame: Frame; col: Colour; revo: boolean; bar: Grid & { id: string }
  gap: number; round: number; keys: boolean; smooth: boolean; size: number; shelf: string[]; slots: Slot[]
}
export type Icon = { name: string; src: string }
export type Icons = Record<string, Icon>
export type Images = Record<string, HTMLImageElement>

export const GRID: Grid = { x: 0.00567, y: 0.0842, s: 0.06056, p: 0.07127 }
export const SIZES = [64, 128, 256, 512]
export const LAYOUTS = { 14: '14 across', 7: '7 across, 2 rows', 2: '2 across, 7 rows', 1: '14 down' }

export const fresh = (): State => ({
  v: 2, bars: 1, layout: 14, frame: 'own', col: 'cyan', revo: false, bar: { id: '', ...GRID }, gap: 10, round: 12,
  keys: true, smooth: true, size: 256, shelf: [], slots: Array.from({ length: 70 }, () => ({ i: '', k: '', z: 100 })),
})

export const labelOf = (id: string, icons: Icons) => (!id ? 'empty' : id[0] === '*' ? (abilities[+id.slice(1)]?.label ?? 'unknown') : (icons[id]?.name ?? 'missing icon'))

/** The newest added icon for an ability, or its built-in one. */
export function bestFor(id: string, shelf: string[], icons: Icons) {
  if (id[0] !== '*') return id
  const index = +id.slice(1)
  return shelf.findLast((icon) => icons[icon] && abilityFor(icons[icon].name) === index) ?? id
}

export const loadImage = (src: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = reject
    image.src = src
  })

/** Checks a saved project field by field, since it can come from any file. Throws if it isn't one. */
export async function readProject(data: unknown) {
  const project = data as { st?: Record<string, unknown>; icons?: Record<string, Partial<Icon>> } | null
  const old = project?.st
  if (!old || !Array.isArray(old.slots)) throw new Error('Not a project')
  const icons: Icons = {}
  const images: Images = {}
  for (const [id, icon] of Object.entries(project.icons ?? {})) {
    if (!/^i[\w-]+$/.test(id) || typeof icon?.src !== 'string' || !icon.src.startsWith('data:image/')) continue
    try {
      images[id] = await loadImage(icon.src)
      icons[id] = { name: String(icon.name).slice(0, 80), src: icon.src }
    } catch { /* skip an image this browser can't read */ }
  }
  const st = fresh()
  const has = (id: unknown): id is string => typeof id === 'string' && Object.hasOwn(icons, id)
  const within = (value: unknown, min: number, max: number, fallback: number) => (Number(value) >= min && Number(value) <= max ? Number(value) : fallback)
  st.bars = Math.round(within(old.bars, 1, 5, 1))
  st.gap = within(old.gap, 0, 30, st.gap)
  st.round = within(old.round, 0, 50, st.round)
  if (Object.hasOwn(LAYOUTS, String(old.layout))) st.layout = Number(old.layout)
  if (SIZES.includes(Number(old.size))) st.size = Number(old.size)
  else if (Number(old.size) > 512) st.size = 512
  if (Object.hasOwn(FRAMES, String(old.frame))) st.frame = old.frame as Frame
  if (old.col === 'red' || old.col === 'cyan') st.col = old.col
  st.keys = !!old.keys
  st.revo = !!old.revo
  st.smooth = !!old.smooth
  const bar = old.bar as Record<string, unknown> | undefined
  if (has(bar?.id)) {
    st.bar.id = bar.id
    for (const key of ['x', 'y', 's', 'p'] as const) st.bar[key] = within(bar[key], 0, 0.999, st.bar[key])
    st.bar.s = Math.max(0.02, st.bar.s)
  }
  if (Array.isArray(old.shelf)) st.shelf = old.shelf.filter(has)
  const slots = old.slots as (Partial<Slot> | undefined)[]
  st.slots = st.slots.map((_, n) => {
    const slot = slots[n] ?? {}
    const id = String(slot.i ?? '')
    const known = (/^\*\d+$/.test(id) && !!abilities[+id.slice(1)]) || has(id)
    return { i: known ? id : '', k: old.v === 2 ? String(slot.k ?? '').slice(0, 5) : '', z: Math.min(200, Math.max(50, Number(slot.z) || 100)) }
  })
  return { st, icons, images }
}
