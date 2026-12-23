import { abilities } from './abilities'
import { N, type Images, type Slot, type State } from './state'

type Ctx = CanvasRenderingContext2D
type Point = [number, number]
export const FONT = '"Alegreya Sans", sans-serif'

const FRAME: Record<string, string[]> = {
  plum: ['#6d4456', '#3a1f2c', '#1a0c13', '#2d1822'],
  chalk: ['#efe6dc', '#c3b5aa', '#8c7c74', '#b3a49a'],
  ink: ['#1d1a20', '#1d1a20', '#0d0b0f', '#0d0b0f'],
}
export const COLOURS = {
  red: { trim: '#ff0000', frame: '#b30f16', slot: '#2a0709', glass: ['#ffdcdc8c', '#f0606080'], water: ['#e8484899', '#c41a20b3', '#8a0b12cc'], glassSlot: ['#4a0a0e', '#6e1015'] },
  cyan: { trim: '#00d5ff', frame: '#0b7f9c', slot: '#06212b', glass: ['#d9feff8c', '#4fd3e080'], water: ['#35c3d699', '#0f8ea6b3', '#086a82cc'], glassSlot: ['#0b4654', '#0e6374'] },
}
const mix = (hex: string, to: number, amount: number) =>
  '#' + [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - amount) + to * amount).toString(16).padStart(2, '0')).join('')

/** Body gradient (absent for bare slots), slot gradient and outer edge for the chosen frame. */
function palette(st: State) {
  const c = COLOURS[st.col]
  if (st.frame === 'tide') return { slot: c.glassSlot }
  if (st.frame === 'custom') return { body: [mix(c.frame, 255, 0.22), mix(c.frame, 0, 0.3)], slot: [mix(c.slot, 0, 0.35), c.slot], edge: mix(c.frame, 0, 0.65) }
  const f = FRAME[st.frame]
  return f ? { body: f.slice(0, 2), slot: f.slice(2), edge: f[2] } : { slot: ['#1a0c13', '#2d1822'] }
}
export const ownBar = (st: State, images: Images) => (st.frame === 'own' ? images[st.bar.id] : undefined)

/** Positions in slot widths, so one layout serves the preview and every export size. */
export function geometry(st: State, images: Images) {
  const boxes: [number, number, number, number][] = []
  const at: Point[] = []
  const image = ownBar(st, images)
  if (image) {
    const w = image.naturalWidth || 1000
    const h = image.naturalHeight || 100
    const { x, y, s, p } = st.bar
    const W = 1 / s
    const H = h / (s * w)
    for (let b = 0; b < st.bars; b++) {
      boxes.push([0, b * H, W, H])
      for (let i = 0; i < N; i++) at.push([(x + i * p) / s, b * H + y * H])
    }
    return { W, H: H * st.bars, boxes, at, columns: N }
  }
  const columns = st.layout
  const rows = N / columns
  const gap = st.gap / 100
  const pad = st.frame === 'none' || st.frame === 'own' ? 0.04 : 0.22
  const w = columns + (columns - 1) * gap + 2 * pad
  const h = rows + (rows - 1) * gap + 2 * pad
  const tall = rows > columns
  const between = 0.16
  for (let b = 0; b < st.bars; b++) {
    const x = tall ? b * (w + between) : 0
    const y = tall ? 0 : b * (h + between)
    boxes.push([x, y, w, h])
    for (let i = 0; i < N; i++) at.push([x + pad + (i % columns) * (1 + gap), y + pad + Math.floor(i / columns) * (1 + gap)])
  }
  const extra = (st.bars - 1) * between
  return { W: tall ? st.bars * w + extra : w, H: tall ? h : st.bars * h + extra, boxes, at, columns }
}
type Geometry = ReturnType<typeof geometry>

const gradient = (x: Ctx, top: number, height: number, colours: string[]) => {
  const g = x.createLinearGradient(0, top, 0, top + height)
  colours.forEach((c, i) => g.addColorStop(i, c))
  return g
}
const rounded = (x: Ctx, X: number, Y: number, w: number, h: number, r: number) => {
  x.beginPath()
  x.roundRect(X, Y, w, h, Math.max(0, r))
}
const polygon = (x: Ctx, points: Point[]) => {
  x.beginPath()
  for (const [a, b] of points) x.lineTo(a, b)
  x.closePath()
}
const chamfered = (x: Ctx, X: number, Y: number, w: number, h: number, c: number) =>
  polygon(x, [[X + c, Y], [X + w - c, Y], [X + w, Y + c], [X + w, Y + h - c], [X + w - c, Y + h], [X + c, Y + h], [X, Y + h - c], [X, Y + c]])

/** An original lettered placeholder: a tinted tile, a shape for its type, and initials. */
export function drawTile(x: Ctx, index: number, X: number, Y: number, w: number, zoom = 1) {
  const a = abilities[index]
  if (!a) return
  const g = x.createRadialGradient(X + w * 0.35, Y + w * 0.25, 0, X + w / 2, Y + w / 2, w * 0.8)
  g.addColorStop(0, a.light)
  g.addColorStop(1, a.dark)
  x.fillStyle = g
  x.fillRect(X, Y, w, w)
  const [cx, cy, r] = [X + w / 2, Y + w / 2, w * 0.4 * zoom]
  polygon(x, Array.from({ length: a.sides }, (_, i): Point => {
    const t = (i / a.sides) * 2 * Math.PI - Math.PI / 2
    return [cx + r * Math.cos(t), cy + r * Math.sin(t)]
  }))
  x.lineJoin = 'round'
  x.lineWidth = w * 0.03
  x.fillStyle = '#0003'
  x.fill()
  x.strokeStyle = '#fff6'
  x.stroke()
  x.font = `700 ${w * (a.short.length > 2 ? 0.34 : 0.42) * zoom}px ${FONT}`
  x.textAlign = 'center'
  x.textBaseline = 'middle'
  x.fillStyle = '#fff3e6'
  x.fillText(a.short, cx, cy + w * 0.03)
}

function drawSlot(x: Ctx, st: State, images: Images, slot: Slot, X: number, Y: number, S: number) {
  const bare = !!ownBar(st, images)
  const r = (bare ? 0.04 : st.round / 100) * S
  const e = S * (bare ? 0.02 : 0.045)
  if (!bare) {
    rounded(x, X, Y, S, S, r)
    x.fillStyle = COLOURS[st.col].trim
    x.fill()
    rounded(x, X + e * 0.6, Y + e * 0.6, S - e * 1.2, S - e * 1.2, r - e * 0.6)
    x.fillStyle = gradient(x, Y, S, palette(st).slot)
    x.fill()
  }
  if (slot.i) {
    const w = S - 2 * e
    x.save()
    rounded(x, X + e, Y + e, w, w, r - e)
    x.clip()
    const image = images[slot.i]
    if (!image && slot.i[0] === '*') drawTile(x, +slot.i.slice(1), X + e, Y + e, w, slot.z / 100)
    else if (image) {
      const [a, b] = [image.naturalWidth || 512, image.naturalHeight || 512]
      const k = (w * slot.z) / 100 / Math.max(a, b)
      x.imageSmoothingEnabled = st.smooth
      x.imageSmoothingQuality = 'high'
      x.drawImage(image, X + e + (w - a * k) / 2, Y + e + (w - b * k) / 2, a * k, b * k)
    }
    x.restore()
  }
  if (st.keys && slot.k) {
    x.font = `700 ${S * 0.25}px ${FONT}`
    x.textAlign = 'left'
    x.textBaseline = 'alphabetic'
    x.lineJoin = 'round'
    x.lineWidth = S * 0.07
    x.strokeStyle = '#14070c'
    x.fillStyle = '#fff'
    x.strokeText(slot.k, X + S * 0.11, Y + S * 0.29, S * 0.78)
    x.fillText(slot.k, X + S * 0.11, Y + S * 0.29, S * 0.78)
  }
}

/** Tideglass: a see-through rounded capsule, part filled with rolling water. */
function drawTideglass(x: Ctx, st: State, X: number, Y: number, W: number, H: number, S: number) {
  const c = COLOURS[st.col]
  const capsule = (inset: number) => rounded(x, X + inset, Y + inset, W - 2 * inset, H - 2 * inset, S * (0.22 + st.round / 100) - inset)
  x.save()
  capsule(0)
  x.clip()
  x.fillStyle = gradient(x, Y, H, c.glass)
  x.fillRect(X, Y, W, H)
  const waves = [[0.42, 0.09, 0], [0.62, 0.07, 2.1], [0.82, 0.05, 4]]
  waves.forEach(([level, height, phase], i) => {
    x.beginPath()
    x.moveTo(X, Y + H)
    for (let q = 0; q <= W + S * 0.05; q += S * 0.05) x.lineTo(X + q, Y + H * level + Math.sin((q / S) * 1.7 + phase) * height * S)
    x.lineTo(X + W, Y + H)
    x.closePath()
    x.fillStyle = c.water[i]
    x.fill()
  })
  x.restore()
  capsule(S * 0.02)
  x.lineWidth = S * 0.04
  x.strokeStyle = c.trim
  x.stroke()
  capsule(S * 0.055)
  x.lineWidth = S * 0.014
  x.strokeStyle = '#ffffffb3'
  x.stroke()
}

/** Gold outline round the run of filled slots at the start of bar 1. */
function drawRevolution(x: Ctx, st: State, { at, columns: c }: Geometry, S: number) {
  const empty = st.slots.slice(0, N).findIndex((slot) => !slot.i)
  const n = empty < 0 ? N : empty
  if (!st.revo || !n) return
  const out = 0.045
  const full = Math.floor(n / c)
  const rest = n % c
  const [L, T] = [at[0][0] - out, at[0][1] - out]
  const right = (i: number) => at[i][0] + 1 + out
  const bottom = (i: number) => at[i][1] + 1 + out
  const box = (col: number, last: number): Point[] => [[L, T], [right(col), T], [right(col), bottom(last)], [L, bottom(last)]]
  const points: Point[] = !full
    ? box(rest - 1, 0)
    : !rest
      ? box(c - 1, n - 1)
      : [[L, T], [right(c - 1), T], [right(c - 1), bottom(full * c - 1)], [right(rest - 1), bottom(full * c - 1)], [right(rest - 1), bottom(n - 1)], [L, bottom(n - 1)]]
  polygon(x, points.map(([a, b]): Point => [a * S, b * S]))
  x.lineJoin = 'miter'
  x.lineWidth = S * 0.06
  x.strokeStyle = '#d4af37'
  x.stroke()
}

export function paint(canvas: HTMLCanvasElement, st: State, images: Images, S: number) {
  const g = geometry(st, images)
  const x = canvas.getContext('2d')!
  canvas.width = Math.round(g.W * S)
  canvas.height = Math.round(g.H * S)
  const image = ownBar(st, images)
  const { body, edge } = palette(st)
  for (const box of g.boxes) {
    const [X, Y, W, H] = box.map((v) => v * S)
    if (image) {
      x.imageSmoothingEnabled = st.smooth
      x.imageSmoothingQuality = 'high'
      x.drawImage(image, X, Y, W, H)
    } else if (st.frame === 'tide') drawTideglass(x, st, X, Y, W, H, S)
    else if (body && edge) {
      const t = S * 0.03
      const i = S * 0.085
      chamfered(x, X, Y, W, H, S * 0.16)
      x.fillStyle = edge
      x.fill()
      chamfered(x, X + t, Y + t, W - 2 * t, H - 2 * t, S * 0.15)
      x.fillStyle = gradient(x, Y, H, body)
      x.fill()
      chamfered(x, X + i, Y + i, W - 2 * i, H - 2 * i, S * 0.11)
      x.strokeStyle = COLOURS[st.col].trim
      x.lineWidth = S * 0.018
      x.stroke()
    }
  }
  g.at.forEach(([a, b], i) => drawSlot(x, st, images, st.slots[i], a * S, b * S, S))
  drawRevolution(x, st, g, S)
}

export async function exportPng(st: State, images: Images) {
  const wait = (ms: number) => new Promise<undefined>((resolve) => setTimeout(resolve, ms))
  await Promise.race([document.fonts.load(`700 40px ${FONT}`), wait(1200)]).catch(() => {})
  const canvas = document.createElement('canvas')
  paint(canvas, st, images, st.size)
  // toBlob can sit idle for seconds in some browsers; toDataURL answers at once. Both fail on oversized canvases.
  const blob = await Promise.race([new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png')), wait(1000)])
  if (blob !== undefined) return blob
  const bytes = atob(canvas.toDataURL('image/png').split(',')[1] ?? '')
  return bytes ? new Blob([Uint8Array.from(bytes, (c) => c.charCodeAt(0))], { type: 'image/png' }) : null
}
