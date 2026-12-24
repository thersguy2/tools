import { plain, type Script } from './script'
import type { Word } from './takes'

// Timestamps and section names said out loud ("4:10", "intro") tell the editor where a line goes, so they are always kept.

const UNITS = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ')
const TENS = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ')
const ALIKE: Record<string, string> = { oh: '0', o: '0', for: '4', fore: '4', to: '2', too: '2', won: '1', ate: '8' }
/** Names short enough to be said on their own, or straight before the line. */
const STANDARD = /^(intro|outro|coldopen|lastsection)$/

const tidy = (digits: string) => digits.replace(/^0+(?=\d{3})/, '')
const joined = (text: string) => text.split(/\s+/).map(plain).join('')

type Labels = { times: Set<string>; names: Map<string, number>; body: Set<string> }

export function labelsOf(script: Script | null): Labels {
  const times = new Set<string>()
  const names = new Map<string, number>()
  for (const { time, name } of script?.sections ?? []) {
    if (time) times.add(tidy(plain(time)))
    const n = joined(name)
    if (n && !/^\d+$/.test(n)) names.set(n, name.split(/\s+/).filter(plain).length)
  }
  names.set('intro', 1).set('outro', 1)
  return { times, names, body: new Set(script?.tokens.filter((t) => t.line >= 0).map((t) => t.n)) }
}

export const timeLabel = (time: string) => `#t${tidy(plain(time))}`
export const nameLabel = (name: string) => `#n${joined(name)}`
export const isLabel = (n: string) => n.startsWith('#')

/** "four ten", "4 10", "twenty-seven forty-two" and "4 minutes and 10 seconds" as the digits of a timestamp. */
function digits(words: Word[], from: number, start: boolean) {
  const out: { end: number; key: string; sure: boolean }[] = []
  let all = ''
  let tens = false
  let [h, m, s] = ['', '', '']
  let last = ''
  let units = false
  for (let i = from; i < Math.min(words.length, from + 9); i++) {
    const raw = words[i].t
    if (i === from) {
      const exact = raw.match(/^\W*(\d{1,2}(?::\d\d){1,2})\W*$/)
      if (exact) { out.push({ end: i + 1, key: tidy(plain(exact[1])), sure: true }); break }
    }
    let known = true
    for (const part of raw.split(/[-–]/).map((x) => x.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')).filter(Boolean)) {
      let n = /^\d+$/.test(part) ? part : ''
      const unit = UNITS.indexOf(part)
      const ten = TENS.indexOf(part)
      if (unit >= 0) n = String(unit)
      if (ten >= 0) n = String((ten + 2) * 10)
      if (!n && part in ALIKE && (part === 'oh' || part === 'o' ? all : start && i === from)) n = ALIKE[part]
      if (n) {
        // "twenty" then "seven" is 27.
        if (tens && unit > 0 && unit < 10) { all = all.slice(0, -1) + n; last = last.slice(0, -1) + n } else { all += n; last = n }
        tens = ten >= 0
        continue
      }
      tens = false
      if ((part === 'hundred' || part === 'oclock') && all) all += '00'
      else if (/^hours?$/.test(part) && last) { h = last; last = ''; units = true }
      else if (/^minutes?$/.test(part) && last) { m = last; last = ''; units = true }
      else if (/^seconds?$/.test(part) && last) { s = last; last = ''; units = true }
      else if (part !== 'and' || !units) known = false
    }
    if (!known) break
    if (units) { if (!last && plain(raw) !== 'and') out.push({ end: i + 1, key: tidy(`${h}${h ? m.padStart(2, '0') : m || '0'}${s.padStart(2, '0')}`), sure: false }) }
    else if (all.length >= 3) out.push({ end: i + 1, key: tidy(all), sure: false })
  }
  return out
}

/** The label that starts at a word, if there is one. */
function labelAt(words: Word[], i: number, { times, names, body }: Labels): { end: number; n: string } | null {
  const start = !i || /[.!?,:;]["”')]*$/.test(words[i - 1].t)
  const found = digits(words, i, start).filter((d) => (d.sure ? !body.has(d.key) || (times.has(d.key) && !i) : start && times.has(d.key) && (!body.has(d.key) || !i))).at(-1)
  if (found) return { end: found.end, n: `#t${found.key}` }
  // The speech model sometimes splits a name: "in tro".
  for (const [name, length] of names) for (const end of [i + length, i + length + 1]) {
    if (end > words.length || words.slice(i, end).map((w) => plain(w.t)).join('') !== name) continue
    // An ordinary name could be part of a sentence, so it has to be all that was said.
    if ((!i && end === words.length) || (STANDARD.test(name) && start && (/[.!?,:;]["”')]*$/.test(words[end - 1].t) || end === words.length))) return { end, n: `#n${name}` }
  }
  return null
}

/** Cuts a phrase's words into runs, with every label in a run of its own. */
export function splitLabels(words: Word[], labels: Labels): { words: Word[]; label: string }[] {
  const out: { words: Word[]; label: string }[] = []
  let rest: Word[] = []
  const flush = () => { if (rest.length) out.push({ words: rest, label: '' }); rest = [] }
  for (let i = 0; i < words.length;) {
    // What follows a label starts afresh: "4:10 Mining".
    const from = i - rest.length
    const found = labelAt(words.slice(from), i - from, labels)
    if (found) {
      flush()
      out.push({ words: words.slice(i, from + found.end), label: found.n })
      i = from + found.end
    } else rest.push(words[i++])
  }
  flush()
  return out
}
