import { isLabel, labelsOf, nameLabel, splitLabels, timeLabel } from './labels'
import { plain, type Script } from './script'
import { FPS, quietest, speechLine } from './speech'
import type { Marker, Range } from './wav'

export type Word = { t: string; s: number; e: number }
export type Phrase = Range & { words: Word[] }
export type Reason = 'retake' | 'repeat' | 'remark' | 'noise'
/** One row of the transcript. `check` says why a kept piece deserves a listen. */
export type Piece = Range & { words: Word[]; cut: boolean; reason?: Reason; check?: 'off' | 'join' | 'unclear' | 'twice' | 'once'; section: number }
export type Result = { pieces: Piece[]; missing: string[] }

/** `parts` are the words heard. A spoken timestamp such as "four ten" is one Spoken with two parts. */
type Spoken = Word & { n: string; parts: Word[]; phrase: number; first: boolean; last: boolean; at: number; match: boolean }

const REMARK = /\b(try (that|this|it) again|(do|say|start|redo|read) (that|this|it)( line| part| one)? (again|over)|start(ing)? over|one more time|from the top|let me (redo|restart|retry|start)|take (two|three|four|\d+)|scratch that|messed (that|it) up|screwed (that|it) up|cut that)\b/i
const SLIP = /^\W*(sorry|oops|whoops|ugh|argh|damn( it)?|shit|fuck|crap|god|no|nope|wait|hang on|hold on|okay|ok|um+|uh+|er+|again)(\W+(sorry|no|wait|okay|ok|um+|uh+|er+|again))*\W*$/i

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

const SMALL = new Set('a an the and or but so then to of in on at for with from by as is are was were be been am im its it that this these those there here i you we he she they me my our your us them his her their do does did have has had will would can could just really very actually basically like well now okay if not what which who how when gonna going get got one also about out up into all some more'.split(' '))
const weight = (n: string) => (SMALL.has(n) ? 0.2 : 1)
const heavy = (words: Spoken[]) => words.reduce((n, w) => n + weight(w.n), 0)

/**
 * How much of a line is said in the stretch that starts at each later word, from 0 to 1. Half of it is which words come back,
 * half is whether they come back in order, so a reworded take scores high and a new line about the same thing scores lower.
 */
function saidIn(line: string[], later: string[], from: number, size: number) {
  let total = 0
  let found = 0
  let row = new Array<number>(size + 1).fill(0)
  const used = new Uint8Array(size)
  const long = Math.min(size, later.length - from)
  for (const n of line) {
    const w = weight(n)
    total += w
    const next = [0]
    let spot = -1
    for (let j = 0; j < long; j++) {
      const same = apart(n, later[from + j]) < 0.6
      if (same && spot < 0 && !used[j]) spot = j
      next.push(Math.max(same ? row[j] + w : 0, row[j + 1], next[j]))
    }
    if (spot >= 0) { used[spot] = 1; found += w }
    row = next
  }
  return total ? (found + row[long]) / 2 / total : 0
}

/** True when two stretches are clearly different lines of the script, however alike they sound. */
function differ(a: Spoken[], b: Spoken[]) {
  const A = a.filter((w) => w.match)
  const B = b.filter((w) => w.match)
  if (A.length < Math.max(2, a.length * 0.6) || B.length < Math.max(2, b.length * 0.6)) return false
  const at = new Set(B.map((w) => w.at))
  return A.filter((w) => at.has(w.at)).length < A.length * 0.2
}

/**
 * The last complete take wins, however it was worded. `units` are sentences, or parts of one with a pause around them.
 * Gives the reason to cut each word, and the units that may have been said again.
 */
function lastTakes(units: Spoken[][]) {
  const why = new Map<Spoken, Reason>()
  const twice = new Set<Spoken>()
  const open = (u: Spoken[]) => !isLabel(u[0].n)
  const flat = units.flat()
  const place = new Map(flat.map((w, i) => [w, i]))
  // A start that was given up on, straight after a take that has the whole line.
  units.forEach((u, i) => {
    if (!open(u) || why.has(u[0])) return
    for (const k of [i - 1, i - 2]) {
      const full = units[k]
      if (!full || !open(full) || full.length <= u.length || why.has(full[0]) || differ(full, u)) continue
      if (k < i - 1 && u.length < 3) continue
      if (!u.every((w, j) => apart(w.n, full[j].n) < 0.6)) continue
      const after = flat[place.get(u.at(-1)!)! + 1]
      if (after && [0, 1].some((d) => full[u.length + d] && apart(after.n, full[u.length + d].n) < 0.6)) continue
      u.forEach((w) => why.set(w, 'repeat'))
      break
    }
  })
  for (const w of repeats(flat.filter((w) => !why.has(w)))) why.set(w, 'retake')
  const gone = (u: Spoken[]) => u.every((w) => why.has(w))
  // From the end backwards: what is said again later goes. Starts that were given up on never count as a later take.
  const later = flat.filter((w) => !isLabel(w.n) && why.get(w) !== 'repeat')
  const names = later.map((w) => w.n)
  const index = new Map(later.map((w, i) => [w, i]))
  const starts = later.flatMap((w, i) => (w.first || (i && /[.!?,;:]["”')]*$/.test(later[i - 1].t)) ? [i] : []))
  for (const u of units) {
    if (!open(u) || gone(u) || heavy(u) < 1.4) continue
    const line = u.map((w) => w.n)
    const end = index.get(u.at(-1)!)! + 1
    const size = Math.ceil(line.length * 1.5) + 4
    const mine = new Set(u.filter((w) => w.match).map((w) => w.at))
    // Enough of the words that matter are on the script to know which line this is.
    const sure = mine.size > 1 && heavy(u.filter((w) => w.match)) >= heavy(u) * 0.5
    let near = 0
    for (const from of starts) {
      if (from < end) continue
      const away = from - end
      const again = later.slice(from, from + size)
      const same = sure && again.filter((w) => w.match && mine.has(w.at)).length >= mine.size * 0.5
      if (away > 250 && !same) { if (!mine.size) break; continue }
      if (differ(u, later.slice(from, from + line.length))) continue
      const score = saidIn(line, names, from, size)
      if (score >= (same ? 0.5 : away < 40 ? 0.64 : 0.78)) { u.forEach((w) => { if (!why.has(w)) why.set(w, 'retake') }); break }
      if (away < 40) near = Math.max(near, score)
    }
    if (!why.has(u[0]) && near >= 0.4 && heavy(u) >= 2) twice.add(u[0])
  }
  return { why, twice }
}

/** Words that are said again straight afterwards. Returns the earlier attempts. */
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
      if (differ(words.slice(i, j), words.slice(j, j + len))) continue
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
  const off = new Set<number>()
  if (tokens.length && all.length) {
    follow(all, tokens.map((t) => t.n))
    spoken.forEach((words, i) => { if (words.length && words.filter((w) => w.match).length < words.length * 0.4) off.add(i) })
  } else spoken.forEach((words, i) => { if (words.length) off.add(i) })

  // Remarks go first, so they never come between two takes.
  const remarks = new Set<Spoken>()
  spoken.forEach((words, i) => {
    const line = phrases[i].words.map((w) => w.t).join(' ')
    if (words.length && !label[i] && off.has(i) && ((words.length <= 14 && REMARK.test(line)) || (tokens.length > 0 && SLIP.test(line)))) words.forEach((w) => remarks.add(w))
  })
  const units = spoken.flatMap((words) => {
    const out: Spoken[][] = []
    let unit: Spoken[] = []
    for (const w of words) if (!remarks.has(w)) { unit.push(w); if (w.last || /[.!?]["”')]*$/.test(w.t)) { out.push(unit); unit = [] } }
    return unit.length ? [...out, unit] : out
  })
  const { why, twice } = lastTakes(units)
  for (const w of remarks) why.set(w, 'remark')

  // One reading of every timestamp and section name always stays. An earlier one goes if nothing between the two is kept.
  const said = new Map<string, number>()
  all.forEach((w, i) => {
    if (!isLabel(w.n)) return
    why.delete(w)
    const before = said.get(w.n)
    if (before !== undefined && all.slice(before + 1, i).every((x) => why.has(x))) why.set(all[before], 'retake')
    said.set(w.n, i)
  })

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
        if (run.some((w) => twice.has(w))) piece.check = 'twice'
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
    const kept = all.filter((w) => !why.has(w) && !isLabel(w.n))
    const names = kept.map((w) => w.n)
    const got = new Set(kept.filter((w) => w.match).map((w) => w.at))
    script.lines.forEach((line, i) => {
      const mine = tokens.flatMap((t, at) => (t.line === i ? [at] : []))
      if (mine.filter((at) => got.has(at)).length >= mine.length * 0.5) return
      // Said in other words still counts as said.
      const words = mine.map((at) => tokens[at].n)
      const size = Math.ceil(words.length * 1.5) + 4
      if (!names.some((_, from) => from % 3 === 0 && saidIn(words, names, from, size) >= 0.5)) missing.push(line.text)
    })
  }
  return { pieces: rejoin(pieces, level, script), missing }
}

const plainly = (words: Word[]): string[] => words.map((w) => plain(w.t))
const load = (words: string[]) => words.reduce((n, w) => n + weight(w), 0)
const alike = (a?: string, b?: string) => !!a && !!b && apart(a, b) < 0.6

/** Where in a line the next kept words pick it up again: 0 for a restart from the top, -1 if they don't. */
function pickup(line: string[], next: string[]) {
  let best = -1
  let most = 0
  for (let i = 0; i < line.length - 1; i++) {
    for (let r = 0; r <= 2 && r < next.length; r++) {
      if (!alike(line[i], next[r])) continue
      let run = 1
      while (alike(line[i + run], next[r + run])) run++
      // The same few words, or nearly the same ones in the same order.
      const start = next.slice(r, r + 6)
      let row = new Array<number>(start.length + 1).fill(0)
      for (const x of line.slice(i, i + 9)) {
        const now = [0]
        start.forEach((n, j) => now.push(Math.max(alike(x, n) ? row[j] + weight(n) : 0, row[j + 1], now[j])))
        row = now
      }
      const same = row[start.length]
      const near = start.length >= 4 && same >= 1.4 && same / load(start) >= 0.6
      if (run < 3 && !(run === 2 && load(line.slice(i, i + 2)) >= 1.2) && !near) continue
      const score = run + (near ? same / load(start) * 3 : 0) - r * 0.5
      if (i <= 2 && score >= 2) return 0
      // "it's good to unlock", then "it's gonna unlock": the restart began a little before the words that match.
      const early = r ? line.slice(Math.max(0, i - r - 3), i).findIndex((x) => alike(x, next[0])) : -1
      if (score > most) { most = score; best = early < 0 ? i : Math.max(0, i - r - 3) + early }
    }
  }
  return best
}

/** The most of a line that is said in one stretch of the words given. */
const heardIn = (line: string[], words: string[]) => {
  const size = Math.ceil(line.length * 1.5) + 4
  let most = 0
  for (let from = 0; from < words.length; from++) most = Math.max(most, saidIn(line, words, from, size))
  return most
}

/**
 * Makes sure no words are lost. People often stop mid-sentence and pick it up from the middle, so only the part that was said
 * again may go. With `trim`, a kept line also loses an ending that was said again straight after: "Because everyone hates agility, I'll do the diary. I'll do the easy diary." keeps its first half.
 */
export function rejoin(pieces: Piece[], level: Float32Array, script: Script | null, trim = true): Piece[] {
  const labels = labelsOf(script)
  const units = pieces.flatMap((p) => {
    const runs = splitLabels(p.words, labels)
    if (!p.words.length || (runs.length === 1 && runs[0].label)) return [{ p, words: p.words, fixed: true }]
    const out: { p: Piece; words: Word[]; fixed: boolean }[] = []
    let from = 0
    p.words.forEach((w, i) => { if (i === p.words.length - 1 || /[.!?]["”')]*$/.test(w.t)) { out.push({ p, words: p.words.slice(from, i + 1), fixed: false }); from = i + 1 } })
    return out
  })
  type Part = { words: Word[]; cut: boolean; reason?: Reason; check?: Piece['check'] }
  const parts: Part[][] = []
  let next: string[] = []
  for (let i = units.length - 1; i >= 0; i--) {
    const { p, words, fixed } = units[i]
    const as = (cut: boolean, reason = p.reason, check = p.check): Part => ({ words, cut, reason: cut ? reason : undefined, check: cut ? undefined : check })
    let out = [as(p.cut)]
    const line = plainly(words)
    if (!fixed && line.length >= 4) {
      const ahead = next.slice(0, 90)
      const k = pickup(line, next)
      const lead = line.slice(0, Math.max(0, k))
      const whole = lead.length >= 4 && load(lead) >= 2.5 && heardIn(lead, ahead) < 0.5
      if (p.cut && p.reason === 'retake' && load(line) >= 1.4) {
        // Without trimming, a beginning that repeats the line kept before it would be heard twice.
        const last = units.slice(0, i).findLast((u) => !u.p.cut && !u.fixed)
        if (whole && !trim && last && pickup(plainly(last.words), lead) >= 0) { /* stays cut */ }
        else if (whole) out = [{ ...as(false), words: words.slice(0, k) }, { ...as(true), words: words.slice(k) }]
        else if (k < 0 && load(line) >= 2.5 && heardIn(line, ahead) < 0.18) {
          const before = units.slice(Math.max(0, i - 4), i).flatMap((u) => (u.p.cut || u.fixed ? [] : plainly(u.words)))
          if (heardIn(line, before) < 0.5) out = [as(false, undefined, 'once')]
        }
      } else if (trim && !p.cut && whole && line.length - k >= 4 && saidIn(line.slice(k), next, 0, Math.ceil((line.length - k) * 1.5) + 4) >= 0.5) {
        out = [{ ...as(false), words: words.slice(0, k) }, { ...as(true, 'retake'), words: words.slice(k) }]
      }
    }
    if (!fixed) next = [...out.filter((x) => !x.cut).flatMap((x) => plainly(x.words)), ...next].slice(0, 200)
    parts[i] = out
  }
  // Back to pieces: parts of one piece that ended up the same stay together.
  const out: Piece[] = []
  let i = 0
  for (const p of pieces) {
    const mine: Part[] = []
    for (; i < units.length && units[i].p === p; i++) for (const x of parts[i]) {
      const was = mine.at(-1)
      if (was && was.cut === x.cut && was.reason === x.reason && was.check === x.check) was.words = [...was.words, ...x.words]
      else mine.push({ ...x })
    }
    let s = p.s
    mine.forEach((x, k) => {
      const e = k < mine.length - 1 ? between(level, x.words.at(-1)!, mine[k + 1].words[0]) : p.e
      const { reason: _, check: __, ...rest } = p
      const check = x.check ?? (!x.cut && mine.length > 1 ? 'join' : undefined)
      out.push({ ...rest, s, e, words: x.words, cut: x.cut, ...(x.reason && { reason: x.reason }), ...(check && { check }) })
      s = e
    })
  }
  return out
}

/** The best moment to cut between two words said without a pause. */
export const between = (level: Float32Array, a: Word, b: Word) => quietest(level, ((a.s + a.e) / 2) * FPS, ((b.s + b.e) / 2) * FPS) / FPS

/** What stays, with every pause shortened to `pause` seconds. Cut pieces never leak in. */
export function keptRanges(pieces: Piece[], pause: number, length: number, level?: Float32Array): (Range & { first: Piece })[] {
  const before = pieces.map((p, i) => (i ? p.s - pieces[i - 1].e : p.s * 2))
  const after = pieces.map((p, i) => (i < pieces.length - 1 ? pieces[i + 1].s - p.e : (length - p.e) * 2))
  const lead = before.map((x) => Math.min(x / 2, pause * 0.4))
  const tail = after.map((x) => Math.min(x / 2, pause * 0.6))
  // Quiet that is already inside a line, from its edge at `at` inwards. It is part of the pause that will be heard.
  const line = level?.length ? speechLine(level) : 0
  const inside = (at: number, step: 1 | -1, end: number) => {
    if (!level?.length) return 0
    let i = Math.round(at * FPS) - (step < 0 ? 1 : 0)
    const from = i
    while (i >= 0 && i < level.length && (end * FPS - i) * step > 0 && level[i] < line) i += step
    return Math.abs(i - from) / FPS
  }
  // A cut made mid-flow has no silence beside it, so the next line would come in too soon. The silence on the other side makes up for it.
  let a = -1
  pieces.forEach((p, b) => {
    if (p.cut) return
    if (a >= 0 && b > a + 1) {
      const end = pieces[a].words.at(-1)?.t ?? ''
      const want = pause * (/[.!?]["”')]*$/.test(end) ? 1 : /[,;:]["”')]*$/.test(end) ? 0.7 : 0.4)
      const have = inside(pieces[a].e, -1, pieces[a].s) + inside(p.s, 1, p.e)
      const spare = (x: number, used: number) => Math.max(0, Math.min(want - have - tail[a] - lead[b], x - 0.08 - used))
      lead[b] += spare(before[b], lead[b])
      tail[a] += spare(after[a], tail[a])
    }
    a = b
  })
  const out: (Range & { first: Piece })[] = []
  pieces.forEach((p, i) => {
    if (p.cut) return
    const s = p.s - lead[i]
    const e = p.e + tail[i]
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
