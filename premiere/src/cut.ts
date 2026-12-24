// Takes a sequence as Final Cut Pro XML and removes stretches of time from every track at once, so nothing drifts out of sync.
import type { Range } from '../../src/voiceover/wav'
import { attr, child, clone, els, escape, isEl, parse, set, text, write, type El, type Node } from './xmeml'

type Span = { a: number; b: number }
type Clip = { el: El; id: string; start: number; end: number; lo: number; hi: number; from: number; to: number }
type Fade = { el: El; start: number; end: number; edit: number; lives: boolean }
type Piece = { clip: Clip; part: number; s: number; e: number; id: string; index: number }

const num = (el: El, name: string) => Number(text(el, name) ?? NaN)
const isClip = (el: El) => el.name === 'clipitem' || el.name === 'generatoritem'

function sequenceOf(root: El) {
  const seq = child(child(root, 'xmeml'), 'sequence')
  if (!seq) throw new Error("Premiere's XML has no sequence in it.")
  return seq
}

function tracksOf(seq: El) {
  const media = child(seq, 'media')
  return ['video', 'audio'].flatMap((kind) => els(child(media, kind) ?? { name: '', attrs: '', kids: [] }).filter((t) => t.name === 'track'))
}

function rateOf(seq: El) {
  const rate = child(seq, 'rate')
  const base = Number(text(rate, 'timebase'))
  if (!(base > 0)) throw new Error("Premiere's XML doesn't say the frame rate.")
  return text(rate, 'ntsc')?.toUpperCase() === 'TRUE' ? (base * 1000) / 1001 : base
}

/** Where every clip sits. Two exports with the same layout can use the same pauses. */
export function layout(xml: string): string {
  const seq = sequenceOf(parse(xml))
  return tracksOf(seq).map((t) => els(t).filter((x) => isClip(x) || x.name === 'transitionitem')
    .map((x) => ['start', 'end', 'in', 'out', 'enabled'].map((k) => text(x, k)).join()).join(';')).join('|')
}

/** Whole frames inside each stretch, so a cut never takes more than was asked. */
function toFrames(pauses: Range[], fps: number): Span[] {
  const out: Span[] = []
  for (const p of [...pauses].sort((x, y) => x.s - y.s)) {
    const a = Math.max(0, Math.ceil(p.s * fps - 1e-6))
    const b = Math.floor(p.e * fps + 1e-6)
    const last = out[out.length - 1]
    if (b <= a) continue
    if (last && a <= last.b) last.b = Math.max(last.b, b)
    else out.push({ a, b })
  }
  return out
}

/** A clip beside a transition has -1 for that edge. Its in and out points show whether it runs under the whole transition or stops at the edit. */
function readTrack(track: El, parts: Span[]) {
  const items = els(track).filter((x) => isClip(x) || x.name === 'transitionitem')
  const fades = new Map<El, Fade>()
  for (const el of items) {
    if (isClip(el)) continue
    const start = num(el, 'start')
    const end = num(el, 'end')
    const side = text(el, 'alignment') ?? 'center'
    const edit = side.startsWith('start') ? start : side.startsWith('end') ? end : Math.round((start + end) / 2)
    fades.set(el, { el, start, end, edit, lives: parts.some((p) => p.a <= start && end <= p.b) })
  }
  const clips: Clip[] = []
  items.forEach((el, i) => {
    if (!isClip(el)) return
    const start = num(el, 'start')
    const end = num(el, 'end')
    const before = i > 0 ? fades.get(items[i - 1]) : undefined
    const after = i + 1 < items.length ? fades.get(items[i + 1]) : undefined
    const starts = start >= 0 ? [start] : before ? [before.start, before.edit] : []
    const ends = end >= 0 ? [end] : after ? [after.end, after.edit] : []
    const length = num(el, 'out') - num(el, 'in')
    let best: [number, number] | undefined
    for (const s of starts) for (const e of ends) {
      if (e > s && (!best || Math.abs(e - s - length) < Math.abs(best[1] - best[0] - length))) best = [s, e]
    }
    if (!best) throw new Error(`Couldn't tell where the clip “${text(el, 'name') ?? ''}” sits.`)
    const [from, to] = best
    clips.push({
      el, id: attr(el, 'id') ?? '', start, end, from, to,
      // Without its transition, the clip goes back to a plain cut at the edit.
      lo: start < 0 && before && !before.lives ? Math.max(from, before.edit) : from,
      hi: end < 0 && after && !after.lives ? Math.min(to, after.edit) : to,
    })
  })
  return { clips, fades }
}

export type Cut = { xml: string; before: number; after: number }

export function cutSequence(xml: string, pauses: Range[], name: string): Cut {
  const root = parse(xml)
  const seq = sequenceOf(root)
  const fps = rateOf(seq)
  const tracks = tracksOf(seq)
  const total = Math.max(0, ...tracks.flatMap((t) => els(t).filter((x) => isClip(x) || x.name === 'transitionitem').map((x) => num(x, 'end') || 0)))
  if (!total) throw new Error('This sequence has no clips.')

  const gone = toFrames(pauses, fps).map(({ a, b }) => ({ a, b: Math.min(b, total) })).filter(({ a, b }) => b > a)
  const parts: Span[] = []
  let at = 0
  for (const g of gone) {
    if (g.a > at) parts.push({ a: at, b: g.a })
    at = g.b
  }
  if (at < total) parts.push({ a: at, b: total })
  if (!parts.length) throw new Error('Nothing would be left.')
  /** Where a moment ends up. One inside a removed stretch lands on the cut. */
  const move = (t: number) => gone.reduce((n, g) => n - Math.max(0, Math.min(t, g.b) - g.a), t)

  // Media is described in full the first time and by id after that. The first mention may be cut, so collect them all.
  const full = new Map<string, El>()
  let top = 0
  const shared = (el: El) => (el.name === 'file' || el.name === 'sequence') && el !== seq ? attr(el, 'id') : undefined
  const collect = (el: El) => {
    const id = shared(el)
    if (id && els(el).length && !full.has(`${el.name} ${id}`)) full.set(`${el.name} ${id}`, el)
    top = Math.max(top, Number(/(\d+)$/.exec(isClip(el) ? attr(el, 'id') ?? '' : '')?.[1] ?? 0))
    els(el).forEach(collect)
  }
  collect(seq)

  const made = new Map<string, Piece>()
  const plan = tracks.map((track) => {
    const { clips, fades } = readTrack(track, parts)
    let index = 0
    const pieces = new Map<El, Piece[]>()
    for (const clip of clips) {
      const list: Piece[] = []
      // Both lists run in time order, but a clip can span many parts.
      parts.forEach((p, part) => {
        const s = Math.max(p.a, clip.lo)
        const e = Math.min(p.b, clip.hi)
        if (e <= s) return
        const piece = { clip, part, s, e, id: `clipitem-${++top}`, index: ++index }
        list.push(piece)
        if (clip.id) made.set(`${clip.id} ${part}`, piece)
      })
      pieces.set(clip.el, list)
    }
    return { track, pieces, fades }
  })

  const build = (p: Piece): El => {
    const { clip, s, e } = p
    const el = clone(clip.el)
    el.attrs = attr(el, 'id') === undefined ? `id="${p.id}" ${el.attrs}`.trim() : el.attrs.replace(/(^|\s)id\s*=\s*("[^"]*"|'[^']*')/, `$1id="${p.id}"`)
    const span = clip.to - clip.from
    set(el, 'start', clip.start < 0 && s === clip.from && clip.lo === clip.from ? -1 : move(s))
    set(el, 'end', clip.end < 0 && e === clip.to && clip.hi === clip.to ? -1 : move(e))
    // In proportion, so sped-up clips and clips with another frame rate stay right.
    const a = num(el, 'in')
    const b = num(el, 'out')
    set(el, 'in', Math.round(a + ((s - clip.from) * (b - a)) / span))
    set(el, 'out', Math.round(a + ((e - clip.from) * (b - a)) / span))
    const ticks = [text(el, 'pproTicksIn'), text(el, 'pproTicksOut')]
    if (ticks.every((t) => t && /^-?\d+$/.test(t))) {
      // Too big for ordinary numbers after about ten hours.
      const [x, y] = ticks.map((t) => BigInt(t!))
      set(el, 'pproTicksIn', x + (BigInt(s - clip.from) * (y - x)) / BigInt(span))
      set(el, 'pproTicksOut', x + (BigInt(e - clip.from) * (y - x)) / BigInt(span))
    }
    // Video and audio stay linked, piece by piece.
    el.kids = el.kids.filter((k) => {
      if (!isEl(k) || k.name !== 'link') return true
      const other = made.get(`${text(k, 'linkclipref')} ${p.part}`)
      if (!other) return false
      set(k, 'linkclipref', other.id)
      set(k, 'clipindex', other.index)
      return true
    })
    return el
  }

  for (const { track, pieces, fades } of plan) {
    track.kids = track.kids.flatMap((k): Node[] => {
      if (!isEl(k)) return [k]
      const list = pieces.get(k)
      if (list) return list.map(build)
      const fade = fades.get(k)
      if (!fade) return [k]
      if (!fade.lives) return []
      set(k, 'start', move(fade.start))
      set(k, 'end', move(fade.end))
      return [k]
    })
  }

  for (const m of els(seq).filter((x) => x.name === 'marker')) {
    for (const edge of ['in', 'out']) if (num(m, edge) >= 0) set(m, edge, move(num(m, edge)))
  }
  for (const edge of ['in', 'out']) if (num(seq, edge) >= 0) set(seq, edge, move(num(seq, edge)))
  set(seq, 'duration', move(total))
  set(seq, 'name', escape(name))
  // With the same uuid, Premiere could take it for the original sequence.
  seq.kids = seq.kids.filter((k) => !isEl(k) || k.name !== 'uuid')
  seq.attrs = seq.attrs.replace(/(^|\s)MZ\.(EditLine|WorkInPoint|WorkOutPoint)\s*=\s*("[^"]*"|'[^']*')/g, '')

  const seen = new Set<string>()
  const define = (el: El) => {
    const id = shared(el)
    if (id) {
      const key = `${el.name} ${id}`
      if (seen.has(key)) { el.kids = []; el.attrs = `id="${id}"`; return }
      seen.add(key)
      const whole = full.get(key)
      if (whole && !els(el).length) { const copy = clone(whole); el.attrs = copy.attrs; el.kids = copy.kids }
    }
    els(el).forEach(define)
  }
  define(seq)
  return { xml: write(root), before: total / fps, after: move(total) / fps }
}
