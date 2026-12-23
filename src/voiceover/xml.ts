import type { Marker, Range } from './wav'

const safe = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '')
// The format counts in video frames. 60 a second keeps every cut within a hundredth of a second.
const RATE = 60
const rate = `<rate><timebase>${RATE}</timebase><ntsc>FALSE</ntsc></rate>`

/** A Final Cut Pro XML sequence, which Audition's multitrack and Premiere both open. Each kept part is a clip of the untouched recording. */
export function sessionXml({ file, seconds, hz, channels, ranges, names, markers }: { file: string; seconds: number; hz: number; channels: number; ranges: Range[]; names: string[]; markers: Marker[] }) {
  const f = (s: number) => Math.round(s * RATE)
  const total = f(seconds)
  const tracks = Math.min(2, channels)
  const media = `<file id="file-1"><name>${safe(file)}</name><pathurl>${safe(encodeURIComponent(file))}</pathurl>${rate}<duration>${total}</duration><media><audio><samplecharacteristics><depth>16</depth><samplerate>${hz}</samplerate></samplecharacteristics><channelcount>${channels}</channelcount></audio></media></file>`
  let at = 0
  const clips = ranges.map((r, i) => {
    const a = f(r.s)
    const b = Math.max(a + 1, Math.min(total, f(r.e)))
    const start = at
    at += b - a
    return { i, a, b, start, end: at }
  })
  const track = (t: number) => `<track>${clips.map((c) => `
<clipitem id="clip-${t}-${c.i + 1}"><name>${safe(names[c.i] || file)}</name><enabled>TRUE</enabled><duration>${total}</duration>${rate}<start>${c.start}</start><end>${c.end}</end><in>${c.a}</in><out>${c.b}</out>${t === 1 && !c.i ? media : '<file id="file-1"/>'}<sourcetrack><mediatype>audio</mediatype><trackindex>${t}</trackindex></sourcetrack>${tracks > 1 ? [1, 2].map((n) => `<link><linkclipref>clip-${n}-${c.i + 1}</linkclipref><mediatype>audio</mediatype><trackindex>${n}</trackindex><clipindex>${c.i + 1}</clipindex></link>`).join('') : ''}</clipitem>`).join('')}
<enabled>TRUE</enabled><locked>FALSE</locked><outputchannelindex>${t}</outputchannelindex></track>`
  const title = safe(file.replace(/\.\w+$/, ''))
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE xmeml>
<xmeml version="4"><sequence id="sequence-1"><name>${title} trimmed</name><duration>${at}</duration>${rate}<media><audio><numOutputChannels>2</numOutputChannels><format><samplecharacteristics><depth>16</depth><samplerate>${hz}</samplerate></samplecharacteristics></format>
${Array.from({ length: tracks }, (_, t) => track(t + 1)).join('\n')}
</audio></media>${markers.map((m) => `<marker><name>${safe(m.name)}</name><comment></comment><in>${f(m.at)}</in><out>-1</out></marker>`).join('')}</sequence></xmeml>
`
}
