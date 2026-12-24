// Everything that talks to Premiere or the disk.
import type { premierepro, Project, Sequence } from '@adobe/premierepro'
import { parseWav, type Wav } from '../../src/voiceover/wav'

declare const require: (name: string) => any
const ppro = require('premierepro') as premierepro
const uxp = require('uxp')
const fs = require('fs')
const disk = uxp.storage.localFileSystem

export type Open = { project: Project; sequence: Sequence }
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
const join = (folder: string, ...names: string[]) => [folder.replace(/[\\/]+$/, ''), ...names].join(folder.includes('\\') ? '\\' : '/')
const workFolder = async () => (await disk.getTemporaryFolder()).nativePath as string

/** Problems that the "Use my own WAV" and "Choose a WAV preset" buttons can get around. */
export class AudioProblem extends Error {}

export async function current(): Promise<Open | null> {
  const project = await ppro.Project.getActiveProject()
  const sequence = project && (await project.getActiveSequence())
  return sequence ? { project, sequence } : null
}

async function sizeOf(path: string): Promise<number> {
  try { return Number((await fs.lstat(path)).size) || 0 } catch { return 0 }
}

/** Reads parts of a file from disk as they are needed, because a long podcast is over a gigabyte. */
async function openWav(path: string): Promise<{ wav: Wav | null; close: () => Promise<unknown> }> {
  const size = await sizeOf(path)
  const fd = await fs.open(path, 'r')
  const slice = (from: number, to: number) => ({
    async arrayBuffer() {
      const length = Math.max(0, Math.min(size, to) - from)
      const buffer = new ArrayBuffer(length)
      let at = 0
      while (at < length) {
        const { bytesRead } = await fs.read(fd, buffer, at, length - at, from + at)
        if (!bytesRead) break
        at += bytesRead
      }
      return at < length ? buffer.slice(0, at) : buffer
    },
  })
  const close = async () => fs.close(fd)
  try {
    return { wav: await parseWav({ size, slice } as unknown as Blob), close }
  } catch (e) {
    await close()
    throw e
  }
}

const PRESET = 'wav-preset'

/** Premiere's own "WAV 48 kHz 16-bit" preset, from inside the app. */
async function findPreset(): Promise<string | null> {
  const chosen = localStorage.getItem(PRESET)
  if (chosen && (await sizeOf(chosen))) return chosen
  const { applicationPath, version } = uxp.host as { applicationPath?: string; version: string }
  const roots: string[] = []
  // The path can name the app itself, a file deep inside it, or its folder.
  for (let at = applicationPath ?? ''; at; at = at.replace(/[\\/]*[^\\/]*$/, '')) roots.push(at)
  const year = 2000 + parseInt(version, 10)
  for (const name of [`Adobe Premiere Pro ${year}`, `Adobe Premiere ${year}`]) roots.push(`/Applications/${name}/${name}.app`, `C:\\Program Files\\Adobe\\${name}`)
  for (const root of roots) for (const inside of [['Contents', 'MediaIO', 'systempresets'], ['MediaIO', 'systempresets']]) {
    const folder = join(root, ...inside)
    let kinds: string[]
    try { kinds = await fs.readdir(folder) } catch { continue }
    const found: string[] = []
    for (const kind of kinds) {
      let files: string[]
      try { files = await fs.readdir(join(folder, kind)) } catch { continue }
      // Folders are named after the format's code in hexadecimal: 57415645 is "WAVE".
      for (const f of files) if (/\.epr$/i.test(f) && (/57415645$/.test(kind) || /\bwave?\b/i.test(f))) found.push(join(folder, kind, f))
    }
    const best = (f: string) => (/48/.test(f) ? 2 : 0) + (/16/.test(f) ? 1 : 0)
    if (found.length) return found.sort((a, b) => best(b) - best(a))[0]
  }
  return null
}

export async function choosePreset(): Promise<boolean> {
  const file = await disk.getFileForOpening({ types: ['epr'] })
  if (file) localStorage.setItem(PRESET, file.nativePath)
  return !!file
}

export async function chooseWav(): Promise<string | null> {
  return (await disk.getFileForOpening({ types: ['wav'] }))?.nativePath ?? null
}

/** Opens the sequence's sound for `use`: a WAV the person picked, or one Premiere exports now and that is deleted afterwards. */
export async function withAudio<T>({ sequence }: Open, own: string | null, say: (text: string) => void, use: (wav: Wav) => Promise<T>): Promise<T> {
  const seconds = (await sequence.getEndTime()).seconds
  const path = own ?? join(await workFolder(), `pause-cutter-${Date.now()}.wav`)
  try {
    if (!own) await exportWav(sequence, path, say)
    const { wav, close } = await openWav(path)
    try {
      if (!wav) throw new AudioProblem("That isn't a WAV this can read. Use an ordinary 16, 24 or 32-bit one.")
      const found = wav.frames / wav.rate
      // Audio that doesn't line up would put every cut in the wrong place.
      if (Math.abs(found - seconds) > 1) {
        throw new AudioProblem(`The audio is ${clock(found)} long but the sequence is ${clock(seconds)}, so they don't line up. ${own ? 'Export the whole sequence as a WAV.' : 'If the Work Area Bar is showing, turn it off in the timeline menu and try again.'}`)
      }
      return await use(wav)
    } finally {
      await close()
    }
  } finally {
    if (!own) await fs.unlink(path).catch(() => {})
  }
}

async function exportWav(sequence: Sequence, path: string, say: (text: string) => void) {
  const preset = await findPreset()
  if (!preset) throw new AudioProblem("Couldn't find Premiere's WAV export preset.")
  say('Premiere is exporting the audio…')
  let answer: boolean | undefined
  let problem: unknown
  ppro.EncoderManager.getManager().exportSequence(sequence, ppro.Constants.ExportType.IMMEDIATELY, path, preset, true)
    .then((ok) => { answer = ok }, (e) => { answer = false; problem = e })
  // Adobe doesn't say whether the answer comes at the start or the end of the export, so watch the file too.
  let size = 0
  let still = 0
  for (;;) {
    await wait(500)
    const now = await sizeOf(path)
    still = now === size ? still + 1 : 0
    size = now
    if (answer === false && still >= 4) throw new AudioProblem(`Premiere couldn't export the audio${problem ? ` (${problem instanceof Error ? problem.message : problem})` : ''}.`)
    if (answer && size > 44 && still >= 4) return
    if (still >= 240) throw new AudioProblem('The audio export stopped before it finished.')
    if (size > 44) say(`Premiere is exporting the audio… ${Math.round(size / 1e6)} MB`)
  }
}

/** The sequence as Final Cut Pro XML. */
export async function readXml({ sequence }: Open): Promise<string> {
  const path = join(await workFolder(), `pause-cutter-${Date.now()}.xml`)
  try {
    const ok = await ppro.ProjectConverter.exportAsFinalCutProXML(sequence, path, true)
    if (!ok || !(await sizeOf(path))) throw new Error("Premiere couldn't write this sequence as XML.")
    return await fs.readFile(path, { encoding: 'utf-8' })
  } finally {
    await fs.unlink(path).catch(() => {})
  }
}

/** Brings the cut version in as a new sequence and opens it. Gives back where the XML is if Premiere didn't take it. */
export async function addSequence({ project }: Open, xml: string): Promise<string | null> {
  // The temporary folder is emptied when the panel closes, and this may be needed after that.
  const path = join((await disk.getDataFolder()).nativePath, 'pause-cutter-result.xml')
  await fs.writeFile(path, xml, { encoding: 'utf-8' })
  const ids = async () => (await project.getSequences()).map((s) => ({ s, id: s.guid.toString() }))
  const before = new Set((await ids()).map((x) => x.id))
  // Null means the project's top level. Adobe's own sample passes it, though the types don't allow it.
  const ok = await project.importFiles([path], true, null as never, false).catch(() => false)
  const name = /<sequence\b[\s\S]*?<name>([^<]*)<\/name>/.exec(xml)?.[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
  const added = (await ids()).filter((x) => !before.has(x.id)).map((x) => x.s)
  if (!added.length) return ok ? '' : path
  // Sequences nested inside this one can arrive too.
  const made = added.find((s) => s.name === name) ?? added[added.length - 1]
  await project.openSequence(made)
  await project.setActiveSequence(made)
  return null
}

export const captions = ({ sequence }: Open) => sequence.getCaptionTrackCount().catch(() => 0)
export const goTo = ({ sequence }: Open, seconds: number) => sequence.setPlayerPosition(ppro.TickTime.createWithSeconds(seconds))

export function clock(seconds: number): string {
  const s = Math.round(seconds)
  const two = (n: number) => String(n).padStart(2, '0')
  return s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`
}
