import { isLabel, labelsOf, nameLabel, splitLabels, timeLabel } from './labels'
import { plain, type Script } from './script'
import { FPS, quietest } from './speech'
import type { Marker, Range } from './wav'

export type Word = { t: string; s: number; e: number }
export type Phrase = Range & { words: Word[] }
export type Reason = 'retake' | 'repeat' | 'remark' | 'noise'
/** One row of the transcript. `check` says why a kept piece deserves a listen. */
export type Piece = Range & { words: Word[]; cut: boolean; reason?: Reason; check?: 'off' | 'join' | 'unclear'; section: number }
export type Result = { pieces: Piece[]; missing: string[] }

/** `parts` are the words heard. A spoken timestamp such as "four ten" is one Spoken with two parts. */
type Spoken = Word & { n: string; parts: Word[]; phrase: number; first: boolean; last: boolean; at: number; match: boolean }

const REMARK = /\b(try (that|this|it) again|(do|say|start|redo|read) (that|this|it)( line| part| one)? (again|over)|start(ing)? over|one more time|from the top|let me (redo|restart|retry|start)|take (two|three|four|\d+)|scratch that|messed (that|it) up|screwed (that|it) up|cut that)\b/i
const SLIP = /^\W*(sorry|oops|whoops|ugh|argh|damn( it)?|shit|fuck|crap|god|no|nope|okay|ok|um+|uh+|er+|again)\W*$/i

/** 0 for the same word, 1 for a different one. Near misses count, because names are often misheard. */
function apart(a: string, b: string) {
  if (a === b) return 0
  if (isLabel(a) || isLabel(b)) return 1
  const A = a.length
  const B = b.length
  if (A < 4 || B < 4 || Math.abs(A - B) > 3) return 1
  // Misheard names nearly always keep their first letter or their ending. Checking that first keeps long recordings quick.
  if (a.charCodeAt(0) !== b.charCodeAt(0) && (a.charCodeAt(A - 1) !== b.charCodeAt(B - 1) || a.charCodeAt(A - 2) !== b.charCodeAt(B - 2))) return 1
  if (/^\d+$/.test(a) || /^\d+$/.test(b)) return 1
  const most = Math.max(A, B) * 0.36
  let row = ROWS[0]
  let next = ROWS[1]
  if (B >= row.length) return 1
  for (let j = 0; j <= B; j++) row[j] = j
  for (let i = 1; i <= A; i++) {
    let low = next[0] = i
    const x = a.charCodeAt(i - 1)
    for (let j = 1; j <= B; j++) {
      const n = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (x === b.charCodeAt(j - 1) ? 0 : 1))
      next[j] = n
      if (n < low) low = n
    }
    if (low > most) return 1
    ;[row, next] = [next, row]
  }
  return row[B] <= most ? 0.3 : 1
}
const ROWS = [new Uint8Array(64), new Uint8Array(64)]

/** Finds each spoken word's place in the script. Going back to say a line again is allowed, at a price. */
function follow(words: Spoken[], script: string[]) {
  const M = script.length
  const N = words.length
  const seen = new Map<string, Float32Array>()
  const cost = (n: string) => {
    let row = seen.get(n)
    if (!row) seen.set(n, row = Float32Array.from(script, (t) => apart(n, t) * 1.2))
    return row
  }
  const from = new Uint8Array(N * M) // 0 stay, 1 to 3 step on, 4 jump
  const jumps = new Int32Array(N)
  let was = new Float32Array(M)
  let now = new Float32Array(M)
  for (let i = 0; i < N; i++) {
    const row = cost(words[i].n)
    let low = 0
    for (let p = 1; p < M; p++) if (was[p] < was[low]) low = p
    jumps[i] = low
    const jump = was[low] + (words[i].first ? 1.5 : 2.8)
    for (let p = 0; p < M; p++) {
      if (!i) { now[p] = row[p] + p * 0.0005; from[p] = 4; continue }
      let best = jump + Math.abs(p - low) * 0.0005
      let how = 4
      for (let k = 1; k <= 3 && k <= p; k++) if (was[p - k] + (k - 1) * 0.7 < best) { best = was[p - k] + (k - 1) * 0.7; how = k }
      best += row[p]
      if (was[p] + 1 < best) { best = was[p] + 1; how = 0 }
      now[p] = best
      from[i * M + p] = how
    }
    ;[was, now] = [now, was]
  }
  let p = 0
  for (let q = 1; q < M; q++) if (was[q] < was[p]) p = q
  for (let i = N - 1; i >= 0; i--) {
    const how = from[i * M + p]
    words[i].at = p
    words[i].match = how > 0 && cost(words[i].n)[p] < 0.6
    p = how === 4 ? jumps[i] : p - how
  }
}

/** Picks the words that read the script once, start to finish: the cleanest takes, and the later one when it's close. */
function choose(words: Spoken[], script: string[]) {
  const length = script.length
  const N = words.length
  const keep = new Set<Spoken>()
  if (!N) return keep
  const final = new Map<number, number>()
  words.forEach((w, i) => { if (w.match) final.set(w.at, i) })
  const best = new Float64Array(N)
  const back = new Int32Array(N).fill(-1)
  // Going without a timestamp costs more than any awkward join, so it stays even when the line after it was fluffed.
  const upTo = new Float64Array(length + 1)
  script.forEach((n, i) => { upTo[i + 1] = upTo[i] + (isLabel(n) ? 4 : 1) })
  const missed = (a: number, b: number) => (b > a + 1 ? upTo[b] - upTo[a + 1] : 0)
  for (let i = 0; i < N; i++) {
    const w = words[i]
    const own = w.match ? (final.get(w.at)! > i ? 0.12 : 0) : 0.6
    const entry = w.first ? 0 : 0.8
    let low = missed(-1, w.at) + entry
    let how = -1
    if (i) {
      const b = words[i - 1]
      const again = w.match && w.at <= b.at ? b.at - w.at + 2 : 0
      const next = best[i - 1] + missed(b.at, w.at) + again
      if (next <= low) { low = next; how = i - 1 }
    }
    if (w.match) {
      for (let j = i - 2; j >= 0; j--) {
        const b = words[j]
        if (b.at >= w.at) continue
        const total = best[j] + missed(b.at, w.at) + 0.3 + entry + (b.last ? 0 : 0.8)
        if (total < low) { low = total; how = j }
      }
    }
    best[i] = low + own
    back[i] = how
  }
  let end = 0
  let low = Infinity
  for (let i = 0; i < N; i++) {
    const total = best[i] + missed(words[i].at, length) + (words[i].last ? 0 : 0.8)
    if (total <= low) { low = total; end = i }
  }
  for (let i = end; i >= 0; i = back[i]) keep.add(words[i])
  return keep
}

/** With no script: words that are said again straight afterwards. Returns the earlier attempts. */
function repeats(words: Spoken[]) {
  const out = new Set<Spoken>()
  const same = (a?: Spoken, b?: Spoken) => !!a && !!b && apart(a.n, b.n) < 0.6
  for (let i = 0; i < words.length;) {
    let next = 0
    for (let j = Math.min(words.length - 1, i + 120); j > i; j--) {
      const len = j - i
      if (!same(words[i], words[j]) || (len > 1 && !same(words[i + 1], words[j + 1]))) continue
      // "...for you. Ask what you. Ask what you can": the repeat starts at "Ask", not at the first "you".
      if (!words[j].first && words.slice(i + 1, j).some((w) => w.first)) continue
      let k = 0
      while (k < len && same(words[i + k], words[j + k])) k++
      const pause = words[j].first
      if (len <= 2) {
        if (k === len && pause && words[i].first) next = j
      } else if ((k >= 3 && len - k <= 2) || shared(words.slice(i, j), words.slice(j, j + len + 3)) >= len * 0.75) next = j
      if (next) break
    }
    if (next) {
      for (let k = i; k < next; k++) out.add(words[k])
      i = next
    } else i++
  }
  return out
}

function shared(a: Spoken[], b: Spoken[]) {
  let row = new Array<number>(b.length + 1).fill(0)
  for (const x of a) {
    const next = [0]
    b.forEach((y, j) => next.push(apart(x.n, y.n) < 0.6 ? row[j] + 1 : Math.max(row[j + 1], next[j])))
    row = next
  }
  return row[b.length]
}

export function findTakes(heard: Phrase[], level: Float32Array, script: Script | null): Result {
  const labels = labelsOf(script)
  const label: string[] = []
  // Every spoken timestamp or section name becomes a part of its own.
  const phrases = heard.flatMap((p) => {
    const runs = splitLabels(p.words.filter((w) => plain(w.t)), labels)
    if (!runs.length) { label.push(''); return [p] }
    let s = p.s
    return runs.map((run, i) => {
      const e = i < runs.length - 1 ? between(level, run.words.at(-1)!, runs[i + 1].words[0]) : p.e
      const out = { s, e, words: run.words }
      s = e
      label.push(run.label)
      return out
    })
  })
  const spoken = phrases.map((p, phrase) => {
    if (label[phrase]) return [{ t: p.words.map((w) => w.t).join(' '), s: p.words[0].s, e: p.words.at(-1)!.e, n: label[phrase], parts: p.words, phrase, first: true, last: true, at: -1, match: false }]
    const words = p.words.filter((w) => plain(w.t))
    return words.map((w, i): Spoken => ({ ...w, n: plain(w.t), parts: [w], phrase, first: !i, last: i === words.length - 1, at: -1, match: false }))
  })
  const all = spoken.flat()
  const tokens = (script?.sections ?? []).flatMap(({ time, name }, section) => [
    ...(time ? [{ n: timeLabel(time), section, line: -1 }] : []),
    ...(labels.names.has(nameLabel(name).slice(2)) ? [{ n: nameLabel(name), section, line: -1 }] : []),
    ...script!.tokens.filter((t) => t.section === section && t.line >= 0),
  ])
  tokens.unshift(...(script?.tokens.filter((t) => t.section < 0) ?? []))
  const why = new Map<Spoken, Reason>()
  const off = new Set<number>()
  let kept = new Set<Spoken>()

  if (tokens.length && all.length) {
    follow(all, tokens.map((t) => t.n))
    spoken.forEach((words, i) => { if (words.length && words.filter((w) => w.match).length < words.length * 0.4) off.add(i) })
    const on = all.filter((w) => !off.has(w.phrase))
    kept = choose(on, tokens.map((t) => t.n))
    for (const w of on) if (!kept.has(w)) why.set(w, 'retake')
  } else spoken.forEach((words, i) => { if (words.length) off.add(i) })

  for (const w of repeats(all.filter((w) => off.has(w.phrase)))) why.set(w, 'repeat')
  for (const i of off) {
    if (label[i]) continue
    // A few words that only start a nearby line again are a false start, not something new.
    const near = [i - 2, i - 1, i + 1, i + 2].flatMap((k) => (spoken[k]?.length > spoken[i].length ? [spoken[k]] : []))
    if (spoken[i].length <= 6 && near.some((w) => spoken[i].every((x, k) => apart(x.n, w[k].n) < 0.6))) for (const w of spoken[i]) if (!why.has(w)) why.set(w, 'repeat')
    const line = phrases[i].words.map((w) => w.t).join(' ')
    const before = spoken.slice(0, i).findLast((w) => w.length)
    const dropped = !!before && why.has(before[before.length - 1])
    if ((spoken[i].length <= 14 && REMARK.test(line)) || (SLIP.test(line) && (dropped || tokens.length > 0)) || (tokens.length > 0 && dropped && spoken[i].length <= 8)) for (const w of spoken[i]) why.set(w, 'remark')
  }

  // Whatever happened around it, one reading of every timestamp and section name stays: the last one.
  const said = new Map<string, Spoken[]>()
  for (const w of all) if (isLabel(w.n)) said.set(w.n, [...(said.get(w.n) ?? []), w])
  for (const list of said.values()) if (list.every((w) => why.has(w))) why.delete(list.at(-1)!)

  const pieces: Piece[] = []
  phrases.forEach((p, i) => {
    const words = spoken[i]
    if (!words.length) { pieces.push({ s: p.s, e: p.e, words: [], cut: true, reason: 'noise', section: -1 }); return }
    for (let a = 0; a < words.length;) {
      let b = a + 1
      while (b < words.length && why.get(words[b]) === why.get(words[a])) b++
      const run = words.slice(a, b)
      const reason = why.get(run[0])
      const place = run.find((w) => w.match)
      const piece: Piece = {
        s: a ? pieces.at(-1)!.e : p.s, e: b < words.length ? between(level, words[b - 1], words[b]) : p.e,
        words: run.flatMap((w) => w.parts.map(({ t, s, e }) => ({ t, s, e }))), cut: !!reason, reason, section: place ? tokens[place.at].section : -1,
      }
      if (!reason && tokens.length) {
        if (off.has(i)) { if (!label[i] || label[i].startsWith('#t')) piece.check = 'off' }
        else if (run.filter((w) => !w.match).length > run.length * 0.4) piece.check = 'unclear'
      }
      if (!reason && !piece.check && (a > 0 || b < words.length)) piece.check = 'join'
      // The same goes for a cut right beside a timestamp.
      const was = pieces.at(-1)
      if (was && was.e === piece.s && was.cut !== piece.cut) { const stays = was.cut ? piece : was; stays.check ??= 'join' }
      pieces.push(piece)
      a = b
    }
  })

  const missing: string[] = []
  if (script && tokens.length && all.length) {
    const got = new Set([...kept].filter((w) => w.match).map((w) => w.at))
    script.lines.forEach((line, i) => {
      const mine = tokens.flatMap((t, at) => (t.line === i ? [at] : []))
      if (mine.filter((at) => got.has(at)).length < mine.length * 0.5) missing.push(line.text)
    })
  }
  return { pieces, missing }
}

/** The best moment to cut between two words said without a pause. */
export const between = (level: Float32Array, a: Word, b: Word) => quietest(level, ((a.s + a.e) / 2) * FPS, ((b.s + b.e) / 2) * FPS) / FPS

/** What stays, with every pause shortened to `pause` seconds. Cut pieces never leak in. */
export function keptRanges(pieces: Piece[], pause: number, length: number): (Range & { first: Piece })[] {
  const out: (Range & { first: Piece })[] = []
  pieces.forEach((p, i) => {
    if (p.cut) return
    const before = i ? p.s - pieces[i - 1].e : p.s * 2
    const after = i < pieces.length - 1 ? pieces[i + 1].s - p.e : (length - p.e) * 2
    const s = p.s - Math.min(before / 2, pause * 0.4)
    const e = p.e + Math.min(after / 2, pause * 0.6)
    const last = out.at(-1)
    if (last && s - last.e < 0.02) last.e = e
    else out.push({ s: Math.max(0, s), e: Math.min(length, e), first: p })
  })
  return out
}

export const lengthOf = (ranges: Range[]) => ranges.reduce((n, r) => n + r.e - r.s, 0)

/** One marker where each script section starts, timed for the trimmed file. */
export function sectionMarkers(pieces: Piece[], ranges: Range[], script: Script | null): Marker[] {
  const out: Marker[] = []
  const done = new Set<number>()
  for (const p of pieces) {
    if (p.cut || p.section < 0 || done.has(p.section) || !script?.sections[p.section]) continue
    done.add(p.section)
    let at = 0
    for (const r of ranges) {
      if (p.s < r.e) { at += Math.max(0, p.s - r.s); break }
      at += r.e - r.s
    }
    const { time, name } = script.sections[p.section]
    out.push({ at, name: [time, name].filter(Boolean).join(' ') || 'Section' })
  }
  return out
}
