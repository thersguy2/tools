// Turns speech into timed words with Whisper, on this computer. The recording never leaves the browser.
import { env, pipeline, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers'
import mjs from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url'
import wasm from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url'
import type { Word } from './takes'

export type Ask = { model: string } | { id: number; audio: Float32Array<ArrayBuffer> }
export type Answer = { type: 'loading'; done: number } | { type: 'ready'; gpu: boolean } | { type: 'words'; id: number; words: Word[] } | { type: 'error'; message: string }

env.allowLocalModels = false
env.backends.onnx.wasm!.wasmPaths = { mjs: new URL(mjs, import.meta.url).href, wasm: new URL(wasm, import.meta.url).href }

const say = (a: Answer) => postMessage(a)
let hear: AutomaticSpeechRecognitionPipeline

async function load(model: string) {
  const adapter = await (navigator as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu?.requestAdapter().catch(() => null)
  const start = (gpu: boolean) => {
    const files = new Map<string, [number, number]>()
    return pipeline('automatic-speech-recognition', model, {
      device: gpu ? 'webgpu' : 'wasm',
      dtype: gpu ? { encoder_model: 'fp32', decoder_model_merged: 'q4' } : 'q8',
      progress_callback: (p) => {
        if (p.status !== 'progress' || !p.total) return
        files.set(p.file, [p.loaded, p.total])
        const all = [...files.values()]
        say({ type: 'loading', done: all.reduce((n, x) => n + x[0], 0) / all.reduce((n, x) => n + x[1], 0) })
      },
    }) as Promise<AutomaticSpeechRecognitionPipeline>
  }
  let gpu = !!adapter
  try { hear = await start(gpu) } catch (e) {
    if (!gpu) throw e
    gpu = false
    hear = await start(false)
  }
  say({ type: 'ready', gpu })
}

async function listen(audio: Float32Array): Promise<Word[]> {
  const length = audio.length / 16000
  const out = await hear(audio, { return_timestamps: 'word' }) as { text: string; chunks?: { text: string; timestamp: [number, number | null] }[] }
  // "[BLANK_AUDIO]" and "(sighs)" are descriptions, not words.
  if (/^\W*[[(][^\])]*[\])]\W*$/.test(out.text)) return []
  const words: Word[] = []
  let at = 0
  for (const c of out.chunks ?? []) {
    const t = c.text.trim()
    if (!t) continue
    const s = Math.min(length, Math.max(at, c.timestamp[0] ?? at))
    at = Math.min(length, Math.max(s, c.timestamp[1] ?? s))
    words.push({ t, s, e: at })
  }
  // If the timings came out useless, spread the words evenly. Whole phrases can still be cut cleanly.
  if (words.length > 2 && words.filter((w) => w.e - w.s < 0.01).length > words.length / 2) {
    const letters = words.reduce((n, w) => n + w.t.length + 1, 0)
    let pos = 0
    for (const w of words) { w.s = (pos / letters) * length; pos += w.t.length + 1; w.e = (pos / letters) * length }
  }
  // A click or breath can be heard as a whole sentence.
  return length < 0.8 && words.length > 5 ? [] : words
}

let line = Promise.resolve()
addEventListener('message', ({ data }: MessageEvent<Ask>) => {
  line = line.then(async () => {
    if ('model' in data) await load(data.model)
    else say({ type: 'words', id: data.id, words: await listen(data.audio) })
  }).catch((e: unknown) => say({ type: 'error', message: e instanceof Error ? e.message : String(e) }))
})
