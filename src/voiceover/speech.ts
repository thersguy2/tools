import { readFrames, type Range, type Wav } from './wav'

/** Loudness readings a second. */
export const FPS = 100

/** How loud the recording is, in decibels, every hundredth of a second. */
export async function measure(wav: Wav, progress: (done: number) => void) {
  const hop = wav.rate / FPS
  const out = new Float32Array(Math.floor(wav.frames / hop))
  const step = 1000
  // A gentle low cut, so desk rumble and mains hum don't count as speech.
  const keep = Math.exp((-2 * Math.PI * 90) / wav.rate)
  let was = 0
  let low = 0
  for (let f = 0; f < out.length; f += step) {
    const from = Math.round(f * hop)
    const to = Math.min(wav.frames, Math.round((f + step) * hop))
    const data = await readFrames(wav, from, to)
    for (let k = 0; k < step && f + k < out.length; k++) {
      const a = Math.round((f + k) * hop) - from
      const b = Math.min(to - from, Math.round((f + k + 1) * hop) - from)
      let sum = 0
      for (let i = a; i < b; i++) {
        let x = 0
        for (const c of data) x += c[i]
        x /= data.length
        low = keep * (low + x - was)
        was = x
        sum += low * low
      }
      out[f + k] = Math.max(-90, 10 * Math.log10(sum / Math.max(1, b - a) + 1e-9))
    }
    progress(Math.min(1, (f + step) / out.length))
  }
  return out
}

/** `quiet` moves the line between speech and silence: higher treats more as silence. */
export function findSpeech(level: Float32Array, quiet = 0): Range[] {
  if (!level.length) return []
  const sorted = Float32Array.from(level).sort()
  const at = (q: number) => sorted[Math.floor((sorted.length - 1) * q)]
  const floor = Math.max(-80, at(0.1))
  const loud = at(0.95)
  if (loud < -75) return []
  const line = floor + Math.max(4, (loud - floor) * 0.35) + quiet
  const runs: [number, number][] = []
  for (let i = 0; i < level.length; i++) {
    if (level[i] < line) continue
    let e = i
    while (e < level.length && level[e] >= line) e++
    // Quiet starts and endings of words sit below the line, so follow the sound out a little.
    let s = i
    const end = e
    while (s > 0 && i - s < 15 && level[s - 1] >= line - 7) s--
    while (e < level.length && e - end < 25 && level[e] >= line - 7) e++
    const last = runs.at(-1)
    if (last && s - last[1] < 30) last[1] = e
    else runs.push([s, e])
    i = Math.max(i, end)
  }
  return runs.filter(([s, e]) => e - s >= 12).flatMap(([s, e]) => shorten(level, s, e)).map(([s, e]) => ({ s: s / FPS, e: e / FPS }))
}

/** The speech model hears at most 30 seconds at once, so split longer stretches at their quietest moment. */
function shorten(level: Float32Array, s: number, e: number): [number, number][] {
  if (e - s <= 26 * FPS) return [[s, e]]
  const cut = quietest(level, s + 12 * FPS, Math.min(s + 25 * FPS, e - 50))
  return [[s, cut], ...shorten(level, cut, e)]
}

export function quietest(level: Float32Array, from: number, to: number) {
  let best = Math.max(0, Math.round((from + to) / 2))
  let low = Infinity
  for (let i = Math.max(1, Math.round(from)); i <= Math.min(level.length - 2, Math.round(to)); i++) {
    const x = level[i - 1] + level[i] * 2 + level[i + 1]
    if (x < low) { low = x; best = i }
  }
  return best
}

const lines = new WeakMap<Float32Array, number>()
/** Where speech starts, in decibels, worked out from the whole recording. */
export function speechLine(level: Float32Array): number {
  let line = lines.get(level)
  if (line === undefined) {
    const sorted = Float32Array.from(level).sort()
    const floor = Math.max(-80, sorted[Math.floor((sorted.length - 1) * 0.1)])
    line = floor + Math.max(4, (sorted[Math.floor((sorted.length - 1) * 0.95)] - floor) * 0.35)
    lines.set(level, line)
  }
  return line
}
