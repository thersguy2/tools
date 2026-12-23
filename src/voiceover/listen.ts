import type { Answer, Ask } from './worker'
import type { Phrase, Word } from './takes'
import { readFrames, type Range, type Wav } from './wav'

const EDGE = 0.2

/** One phrase as the model wants it: mono, 16,000 samples a second, with a little room at each end. */
async function forModel(wav: Wav, r: Range) {
  const s = Math.max(0, r.s - EDGE)
  const data = await readFrames(wav, Math.round(s * wav.rate), Math.min(wav.frames, Math.round((r.e + EDGE) * wav.rate)))
  const n = data[0].length
  const context = new OfflineAudioContext(1, Math.ceil((n / wav.rate) * 16000), 16000)
  const buffer = context.createBuffer(1, n, wav.rate)
  const mono = buffer.getChannelData(0)
  for (const c of data) for (let i = 0; i < n; i++) mono[i] += c[i] / data.length
  const source = new AudioBufferSourceNode(context, { buffer })
  source.connect(context.destination)
  source.start()
  const audio = (await context.startRendering()).getChannelData(0)
  // Quiet recordings are heard better when brought up to a normal level.
  let peak = 0
  for (const x of audio) peak = Math.max(peak, Math.abs(x))
  if (peak > 0.001) for (let i = 0; i < audio.length; i++) audio[i] *= 0.8 / peak
  return { audio: audio.slice(), s }
}

export async function transcribe(wav: Wav, ranges: Range[], model: string, signal: AbortSignal, progress: (stage: 'loading' | 'listening', done: number) => void): Promise<Phrase[]> {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
  let settle: { ok: (a: Answer) => void; no: (e: Error) => void } | null = null
  const stop = () => { worker.terminate(); settle?.no(new DOMException('Stopped', 'AbortError')) }
  worker.onmessage = ({ data }: MessageEvent<Answer>) => {
    if (data.type === 'loading') progress('loading', data.done)
    else if (data.type === 'error') settle?.no(new Error(data.message))
    else settle?.ok(data)
  }
  worker.onerror = (e) => settle?.no(new Error(e.message || 'The speech model could not start.'))
  const ask = (a: Ask, move: Transferable[] = []) => new Promise<Answer>((ok, no) => { settle = { ok, no }; worker.postMessage(a, move) })
  signal.addEventListener('abort', stop)
  try {
    signal.throwIfAborted()
    progress('loading', 0)
    await ask({ model })
    const out: Phrase[] = []
    for (const [id, r] of ranges.entries()) {
      signal.throwIfAborted()
      progress('listening', id / ranges.length)
      const { audio, s } = await forModel(wav, r)
      const answer = await ask({ id, audio }, [audio.buffer])
      const fit = (x: number) => Math.min(r.e, Math.max(r.s, x + s))
      const words: Word[] = answer.type === 'words' ? answer.words.map((w) => ({ t: w.t, s: fit(w.s), e: fit(w.e) })) : []
      out.push({ ...r, words })
    }
    return out
  } finally {
    signal.removeEventListener('abort', stop)
    worker.terminate()
  }
}
