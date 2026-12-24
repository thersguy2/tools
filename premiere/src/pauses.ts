import { findSpeech, FPS, speechLine } from '../../src/voiceover/speech'
import type { Range } from '../../src/voiceover/wav'

export type Settings = {
  /** Only pauses at least this long are cut, in seconds. */
  shortest: number
  /** How much of each pause stays, in seconds. */
  leave: number
  /** Decibels. Higher counts more as quiet. */
  quiet: number
  /** Also trim before the first word and after the last. */
  ends: boolean
}
export const usual: Settings = { shortest: 0.8, leave: 0.35, quiet: 0, ends: true }

/** Empty timeline is perfectly silent. Counting it would hide a microphone's own background noise, so long stretches are left out. */
function heard(level: Float32Array) {
  const out = new Float32Array(level.length)
  let n = 0
  for (let i = 0; i < level.length;) {
    let e = i
    while (e < level.length && level[e] <= -85) e++
    if (e - i < 5 * FPS) { while (i < e) out[n++] = level[i++] }
    i = e
    while (i < level.length && level[i] > -85) out[n++] = level[i++]
  }
  return out.subarray(0, n)
}

/** The stretches to remove. Words keep a little more room after them than before, because endings fade out. */
export function findPauses(level: Float32Array, s: Settings): Range[] {
  const real = heard(level)
  if (!real.length) return []
  const speech = findSpeech(level, speechLine(real) - speechLine(level) + s.quiet)
  if (!speech.length) return []
  const total = level.length / FPS
  const after = s.leave * 0.6
  const before = s.leave * 0.4
  const out: Range[] = []
  const add = (from: number, to: number, a: number, b: number) => {
    if (to - from >= s.shortest - 1e-9 && b - a >= 0.1) out.push({ s: a, e: b })
  }
  const first = speech[0].s
  const last = speech[speech.length - 1].e
  if (s.ends) add(0, first, 0, first - before)
  for (let i = 1; i < speech.length; i++) add(speech[i - 1].e, speech[i].s, speech[i - 1].e + after, speech[i].s - before)
  if (s.ends) add(last, total, last + after, total)
  return out
}
