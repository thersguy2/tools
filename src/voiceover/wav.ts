// Reads and writes WAV without holding the whole recording in memory. Kept audio is copied byte for byte, so nothing is re-encoded.

export type Wav = { blob: Blob; fmt: Uint8Array<ArrayBuffer>; rate: number; channels: number; bits: number; float: boolean; block: number; start: number; frames: number }
export type Range = { s: number; e: number }
export type Marker = { at: number; name: string }

const FADE = 0.005
const text = (v: DataView, at: number) => String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3))

/** Null when it isn't a WAV this can cut directly. */
export async function parseWav(blob: Blob): Promise<Wav | null> {
  const look = async (at: number, size: number) => new DataView(await blob.slice(at, at + size).arrayBuffer())
  const head = await look(0, 12)
  if (head.byteLength < 12 || !['RIFF', 'RF64'].includes(text(head, 0)) || text(head, 8) !== 'WAVE') return null
  let fmt: DataView | null = null
  for (let at = 12; at + 8 <= blob.size;) {
    const chunk = await look(at, 8)
    const id = text(chunk, 0)
    let size = chunk.getUint32(4, true)
    if (id === 'fmt ') fmt = await look(at + 8, size)
    if (id === 'data') {
      if (!fmt || fmt.byteLength < 16) return null
      // Very long recordings, and ones cut off mid-save, don't say how long they are.
      size = Math.min(size, blob.size - at - 8)
      const kind = fmt.getUint16(0, true) === 0xfffe && fmt.byteLength >= 26 ? fmt.getUint16(24, true) : fmt.getUint16(0, true)
      const channels = fmt.getUint16(2, true)
      const bits = fmt.getUint16(14, true)
      const block = fmt.getUint16(12, true)
      if (!((kind === 1 && [16, 24, 32].includes(bits)) || (kind === 3 && bits === 32)) || !channels || block !== (channels * bits) / 8) return null
      return { blob, fmt: new Uint8Array(fmt.buffer as ArrayBuffer), rate: fmt.getUint32(4, true), channels, bits, float: kind === 3, block, start: at + 8, frames: Math.floor(size / block) }
    }
    at += 8 + size + (size % 2)
  }
  return null
}

/** Opens any recording the browser can play. Anything but a WAV is decoded to a 24-bit one first. */
export async function openAudio(file: Blob): Promise<Wav> {
  const wav = await parseWav(file)
  if (wav) return wav
  const audio = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(await file.arrayBuffer())
  const fmt = new Uint8Array(16)
  const v = new DataView(fmt.buffer)
  const block = audio.numberOfChannels * 3
  v.setUint16(0, 1, true)
  v.setUint16(2, audio.numberOfChannels, true)
  v.setUint32(4, audio.sampleRate, true)
  v.setUint32(8, audio.sampleRate * block, true)
  v.setUint16(12, block, true)
  v.setUint16(14, 24, true)
  const shape = { fmt, rate: audio.sampleRate, channels: audio.numberOfChannels, bits: 24, float: false, block, start: 0, frames: audio.length }
  const all = Array.from({ length: audio.numberOfChannels }, (_, c) => audio.getChannelData(c))
  const parts: BlobPart[] = []
  for (let at = 0; at < audio.length; at += 480000) parts.push(encode(shape, all.map((c) => c.subarray(at, at + 480000))))
  return { ...shape, blob: new Blob(parts) }
}

export async function readFrames(wav: Wav, from: number, to: number): Promise<Float32Array<ArrayBuffer>[]> {
  const v = new DataView(await wav.blob.slice(wav.start + from * wav.block, wav.start + to * wav.block).arrayBuffer())
  const n = Math.floor(v.byteLength / wav.block)
  const bytes = wav.bits / 8
  return Array.from({ length: wav.channels }, (_, c) => {
    const out = new Float32Array(n)
    for (let i = 0, at = c * bytes; i < n; i++, at += wav.block) {
      out[i] = wav.float ? v.getFloat32(at, true)
        : bytes === 2 ? v.getInt16(at, true) / 32768
        : bytes === 3 ? (v.getUint16(at, true) | (v.getInt8(at + 2) << 16)) / 8388608
        : v.getInt32(at, true) / 2147483648
    }
    return out
  })
}

function encode(wav: Omit<Wav, 'blob'>, channels: Float32Array[]) {
  const n = channels[0].length
  const bytes = wav.bits / 8
  const v = new DataView(new ArrayBuffer(n * wav.block))
  const top = 2 ** (wav.bits - 1)
  channels.forEach((data, c) => {
    for (let i = 0, at = c * bytes; i < n; i++, at += wav.block) {
      if (wav.float) { v.setFloat32(at, data[i], true); continue }
      const x = Math.max(-top, Math.min(top - 1, Math.round(data[i] * top)))
      if (bytes === 2) v.setInt16(at, x, true)
      else if (bytes === 3) { v.setUint16(at, x & 0xffff, true); v.setInt8(at + 2, x >> 16) }
      else v.setInt32(at, x, true)
    }
  })
  return v.buffer
}

/** Softens the first or last few milliseconds, so a cut never clicks. */
function fade(channels: Float32Array[], n: number, out: boolean) {
  for (const data of channels) for (let i = 0; i < n; i++) data[out ? data.length - 1 - i : i] *= i / n
}

export const toFrames = (wav: Wav, r: Range) => ({ a: Math.max(0, Math.round(r.s * wav.rate)), b: Math.min(wav.frames, Math.round(r.e * wav.rate)) })

/** One piece of the result for playback, with the same soft edges as the export. `r` is the whole kept range. */
export async function readForPlay(wav: Wav, r: Range, from: number, to: number) {
  const { a, b } = toFrames(wav, r)
  const data = await readFrames(wav, from, to)
  const n = Math.min(Math.round(FADE * wav.rate), data[0].length)
  if (from === a && a > 0) fade(data, n, false)
  if (to === b && b < wav.frames) fade(data, n, true)
  return data
}

/** The kept ranges joined together, with named markers that Audition lists in its Markers panel. */
export async function buildWav(wav: Wav, ranges: Range[], markers: Marker[]): Promise<Blob> {
  const parts: BlobPart[] = []
  let frames = 0
  for (const r of ranges) {
    const { a, b } = toFrames(wav, r)
    if (b <= a) continue
    const n = Math.min(Math.round(FADE * wav.rate), Math.floor((b - a) / 2))
    const edge = async (from: number, to: number, out: boolean) => {
      const data = await readFrames(wav, from, to)
      fade(data, to - from, out)
      return encode(wav, data)
    }
    const body = [a > 0 ? a + n : a, b < wav.frames ? b - n : b]
    if (a > 0 && n) parts.push(await edge(a, a + n, false))
    parts.push(wav.blob.slice(wav.start + body[0] * wav.block, wav.start + body[1] * wav.block))
    if (b < wav.frames && n) parts.push(await edge(b - n, b, true))
    frames += b - a
  }
  const size = frames * wav.block
  const extra = markers.length ? cues(markers.map((m) => ({ at: Math.min(frames, Math.round(m.at * wav.rate)), name: m.name }))) : new Uint8Array(0)
  const pad = size % 2
  const total = 4 + 8 + wav.fmt.length + (wav.fmt.length % 2) + 8 + size + pad + extra.length
  if (total > 0xffffffff) throw new Error('The result is over 4 GB, which is too long for a WAV file.')
  return new Blob([tag('RIFF', total), 'WAVE', tag('fmt ', wav.fmt.length), wav.fmt, new Uint8Array(wav.fmt.length % 2), tag('data', size), ...parts, new Uint8Array(pad), extra], { type: 'audio/wav' })
}

function tag(id: string, size: number) {
  const out = new Uint8Array(8)
  out.set([...id].map((c) => c.charCodeAt(0)))
  new DataView(out.buffer).setUint32(4, size, true)
  return out
}

function cues(markers: Marker[]) {
  const names = markers.map((m) => new TextEncoder().encode(`${m.name}\0`))
  const list = 4 + names.reduce((n, x) => n + 12 + x.length + (x.length % 2), 0)
  const out = new Uint8Array(12 + markers.length * 24 + 8 + list)
  const v = new DataView(out.buffer)
  out.set(tag('cue ', 4 + markers.length * 24))
  v.setUint32(8, markers.length, true)
  markers.forEach((m, i) => {
    const at = 12 + i * 24
    v.setUint32(at, i + 1, true)
    v.setUint32(at + 4, m.at, true)
    out.set([100, 97, 116, 97], at + 8) // "data"
    v.setUint32(at + 20, m.at, true)
  })
  let at = 12 + markers.length * 24
  out.set(tag('LIST', list), at)
  out.set([97, 100, 116, 108], at + 8) // "adtl"
  at += 12
  names.forEach((name, i) => {
    out.set(tag('labl', 4 + name.length), at)
    v.setUint32(at + 8, i + 1, true)
    out.set(name, at + 12)
    at += 12 + name.length + (name.length % 2)
  })
  return out
}
