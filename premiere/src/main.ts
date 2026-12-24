import { measure } from '../../src/voiceover/speech'
import type { Range } from '../../src/voiceover/wav'
import { cutSequence, layout } from './cut'
import { findPauses, usual, type Settings } from './pauses'
import { addSequence, AudioProblem, captions, choosePreset, chooseWav, clock, current, goTo, readXml, withAudio, type Open } from './premiere'

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const show = (id: string, on: boolean) => $(id).classList[on ? 'remove' : 'add']('off')
const sliders = ['shortest', 'leave', 'quiet'] as const
const PAGE = 100

let settings: Settings = { ...usual }
try { settings = { ...usual, ...JSON.parse(localStorage.getItem('settings') ?? '{}') } } catch { /* start from the usual ones */ }

/** What was listened to, and where its clips were at the time. */
let heard: { open: Open; level: Float32Array; layout: string } | null = null
let pauses: Range[] = []
/** The middles of pauses the person wants to keep. They stay kept when the sliders move. */
let keep: number[] = []
let shown = PAGE
let busy = false

const kept = (p: Range) => keep.some((t) => t > p.s && t < p.e)
const say = (text: string, bad = false) => {
  $('status').textContent = text
  $('status').className = bad ? 'status bad' : 'status'
}

function showSettings() {
  $('shortest-value').textContent = `${settings.shortest.toFixed(1)} s`
  $('leave-value').textContent = `${settings.leave.toFixed(2)} s`
  $('quiet-value').textContent = settings.quiet ? `${settings.quiet > 0 ? '+' : ''}${settings.quiet} dB` : 'Automatic'
}

function showButtons() {
  const chosen = pauses.filter((p) => !kept(p))
  for (const id of ['find', 'wav', 'preset']) $<HTMLButtonElement>(id).disabled = busy
  $<HTMLButtonElement>('cut').disabled = busy || !chosen.length
  if (!heard) return
  const saved = chosen.reduce((n, p) => n + p.e - p.s, 0)
  const total = heard.level.length / 100
  $('summary').textContent = pauses.length
    ? `${chosen.length} ${chosen.length === 1 ? 'pause' : 'pauses'} to cut. ${clock(total)} becomes ${clock(total - saved)}.`
    : 'No pauses found with these settings.'
}

function showList() {
  show('found', !!heard)
  const list = $('list')
  list.textContent = ''
  for (const p of pauses.slice(0, shown)) {
    const row = document.createElement('div')
    row.className = 'row'
    const box = document.createElement('input')
    box.type = 'checkbox'
    box.checked = !kept(p)
    box.addEventListener('change', () => {
      keep = box.checked ? keep.filter((t) => !(t > p.s && t < p.e)) : [...keep, (p.s + p.e) / 2]
      showButtons()
    })
    const go = document.createElement('div')
    go.className = 'go'
    go.tabIndex = 0
    go.textContent = `${clock(p.s)}   ${(p.e - p.s).toFixed(1)} s cut`
    const jump = () => { if (heard) goTo(heard.open, Math.max(0, p.s - 1)).catch(() => {}) }
    go.addEventListener('click', jump)
    go.addEventListener('keydown', (e) => { if (e.key === 'Enter') jump() })
    row.append(box, go)
    list.append(row)
  }
  show('more', pauses.length > shown)
  showButtons()
}

function refresh() {
  pauses = heard ? findPauses(heard.level, settings) : []
  showList()
}

async function work(job: () => Promise<void>) {
  if (busy) return
  busy = true
  showButtons()
  try {
    await job()
  } catch (e) {
    say(e instanceof Error ? e.message : String(e), true)
    if (e instanceof AudioProblem) show('help', true)
  } finally {
    busy = false
    showButtons()
  }
}

async function showSequence() {
  const open = await current().catch(() => null)
  $('sequence').textContent = open?.sequence.name ?? 'None open'
  return open
}

const find = (own: string | null) => work(async () => {
  heard = null
  keep = []
  shown = PAGE
  refresh()
  show('help', false)
  const open = await showSequence()
  if (!open) throw new Error('Open the sequence you want to cut, then try again.')
  say('Reading the sequence…')
  const before = layout(await readXml(open))
  const level = await withAudio(open, own, say, (wav) => measure(wav, (done) => say(`Listening for pauses… ${Math.round(done * 100)}%`)))
  heard = { open, level, layout: before }
  refresh()
  say(await captions(open) ? "This sequence has captions. They won't be in the cut version, so make them again afterwards." : '')
})

const cut = () => work(async () => {
  if (!heard) return
  const { open } = heard
  const chosen = pauses.filter((p) => !kept(p))
  say('Making the cuts…')
  const xml = await readXml(open)
  if (layout(xml) !== heard.layout) throw new Error('The sequence has changed since the pauses were found. Press Find pauses again.')
  const name = `${open.sequence.name} (pauses cut)`
  const done = cutSequence(xml, chosen, name)
  const left = await addSequence(open, done.xml)
  if (left === null) say(`Done. “${name}” is ${clock(done.before - done.after)} shorter. Your original sequence hasn't been changed.`)
  else if (left) say(`Premiere didn't bring the result in by itself. Choose File > Import and open:\n${left}`, true)
  else say(`Premiere imported the result. Look for “${name}” in the Project panel.`)
  await showSequence()
})

for (const id of sliders) {
  const el = $<HTMLInputElement>(id)
  el.value = String(settings[id])
  let timer: ReturnType<typeof setTimeout> | undefined
  const change = () => {
    settings[id] = Number(el.value)
    localStorage.setItem('settings', JSON.stringify(settings))
    showSettings()
    clearTimeout(timer)
    timer = setTimeout(() => { if (!busy) refresh() }, 150)
  }
  el.addEventListener('input', change)
  el.addEventListener('change', change)
}
const ends = $<HTMLInputElement>('ends')
ends.checked = settings.ends
ends.addEventListener('change', () => {
  settings.ends = ends.checked
  localStorage.setItem('settings', JSON.stringify(settings))
  if (!busy) refresh()
})
$('find').addEventListener('click', () => { find(null) })
$('cut').addEventListener('click', () => { cut() })
$('more').addEventListener('click', () => { shown += PAGE; showList() })
$('wav').addEventListener('click', async () => { const path = await chooseWav(); if (path) find(path) })
$('preset').addEventListener('click', async () => { if (await choosePreset()) find(null) })

const theme = (document as unknown as { theme?: { getCurrent(): string; onUpdated: { addListener(f: (name: string) => void): void } } }).theme
const paint = (name: string) => { document.body.className = name.includes('dark') ? '' : 'light' }
if (theme) { paint(theme.getCurrent()); theme.onUpdated.addListener(paint) }

showSettings()
showButtons()
showSequence()
setInterval(() => { if (!busy) showSequence() }, 2000)
