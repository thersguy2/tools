import { readForPlay, toFrames, type Range, type Wav } from './wav'

/** Plays a list of ranges back to back, exactly as they will be exported. */
export class Player {
  private context: AudioContext | null = null
  private run = 0

  /** `tick` gets the place in the recording that is playing now, then null at the end. */
  async play(wav: Wav, ranges: Range[], tick: (at: number | null) => void) {
    this.stop()
    const run = this.run
    const context = this.context = new AudioContext()
    const live = () => run === this.run
    const queue: { from: number; to: number; at: number }[] = []
    let next = 0
    const show = () => {
      if (!live()) return
      const now = context.currentTime
      const on = queue.find((q) => now < q.from + (q.to - q.from))
      if (on && now >= on.from) tick(on.at + now - on.from)
      requestAnimationFrame(show)
    }
    requestAnimationFrame(show)
    for (const r of ranges) {
      const { a, b } = toFrames(wav, r)
      for (let from = a; from < b; from += wav.rate * 5) {
        const to = Math.min(b, from + wav.rate * 5)
        while (live() && next - context.currentTime > 4) await new Promise((ok) => setTimeout(ok, 200))
        const data = live() ? await readForPlay(wav, r, from, to) : []
        if (!live() || !data[0]?.length) return
        const buffer = context.createBuffer(data.length, data[0].length, wav.rate)
        data.forEach((c, i) => buffer.copyToChannel(c, i))
        const source = new AudioBufferSourceNode(context, { buffer })
        source.connect(context.destination)
        next = Math.max(next, context.currentTime + 0.05)
        source.start(next)
        queue.push({ from: next, to: next + buffer.duration, at: from / wav.rate })
        if (queue.length > 20) queue.shift()
        next += buffer.duration
      }
    }
    while (live() && context.currentTime < next) await new Promise((ok) => setTimeout(ok, 50))
    if (live()) { this.stop(); tick(null) }
  }

  stop() {
    this.run++
    void this.context?.close()
    this.context = null
  }
}
