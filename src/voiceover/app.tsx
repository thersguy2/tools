import { AudioLines, Download, FolderOpen, Pause, Play, Scissors, Sparkles, Undo2 } from 'lucide-react'
import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { toast, Toaster } from 'sonner'
import { Page, WIDE } from '@/components/page'
import { Button } from '@/components/ui/button'
import { Card, CardTitle } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { cn } from '@/lib/utils'
import { transcribe } from './listen'
import { Player } from './player'
import { keyOf, readSaved, writeSaved } from './saved'
import { readBackup, readLink, readScript } from './script'
import { findSpeech, measure } from './speech'
import { between, findTakes, keptRanges, lengthOf, sectionMarkers, type Phrase, type Piece } from './takes'
import { buildWav, openAudio, type Range, type Wav } from './wav'
import { sessionXml } from './xml'

type Take = { file: File; wav: Wav; level: Float32Array; seconds: number }
type Busy = { text: string; done: number; stop?: () => void }

const MODELS: [string, string][] = [['onnx-community/whisper-base.en_timestamped', 'Faster'], ['onnx-community/whisper-small.en_timestamped', 'More accurate, slower']]
const WHY = { retake: 'Retake', repeat: 'Said again', remark: 'Not for the video', noise: 'No words' }
const CHECK = { off: 'Not in the script', join: 'Listen to the join', unclear: 'Differs from the script', twice: 'May be said twice', once: 'Not said again later' }

const clock = (s: number, fine = false) => {
  const t = fine ? Math.floor(s * 10) / 10 : Math.round(s)
  const rest = t % 60
  return `${Math.floor(t / 60)}:${fine ? rest.toFixed(1).padStart(4, '0') : String(rest).padStart(2, '0')}`
}
const stored = (k: string, or: string) => { try { return localStorage.getItem(k) ?? or } catch { return or } }
const store = (k: string, v: string) => { try { localStorage.setItem(k, v) } catch { /* only a convenience */ } }
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
const gapsOnly = (speech: Range[]): Piece[] => speech.map((r) => ({ ...r, words: [], cut: false, section: -1 }))

function save(data: Blob, name: string) {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(data), download: name })
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 60000)
}

function Wave({ take, ranges, at, seek }: { take: Take; ranges: Range[]; at: number | null; seek: (s: number) => void }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current!
    const draw = () => {
      const w = canvas.clientWidth
      const h = canvas.clientHeight
      const scale = devicePixelRatio
      canvas.width = w * scale
      canvas.height = h * scale
      const x = canvas.getContext('2d')!
      x.scale(scale, scale)
      const css = getComputedStyle(canvas)
      const on = css.getPropertyValue('--primary')
      const off = css.getPropertyValue('--border')
      const { level, seconds } = take
      let r = 0
      for (let i = 0; i < w; i += 3) {
        const s = (i / w) * seconds
        const e = ((i + 3) / w) * seconds
        let top = -90
        for (let k = Math.floor(s * 100); k < Math.max(s * 100 + 1, e * 100) && k < level.length; k++) top = Math.max(top, level[k])
        while (r < ranges.length - 1 && ranges[r].e <= s) r++
        x.fillStyle = ranges[r] && ranges[r].s < e && ranges[r].e > s ? on : off
        const tall = Math.max(2, ((top + 65) / 60) * h)
        x.fillRect(i, (h - tall) / 2, 2, tall)
      }
    }
    draw()
    const size = new ResizeObserver(draw)
    const mode = new MutationObserver(draw)
    size.observe(canvas)
    mode.observe(document.documentElement, { attributes: true, attributeFilter: ['data-mode'] })
    return () => { size.disconnect(); mode.disconnect() }
  }, [take, ranges])
  return (
    <div className="relative cursor-pointer" title="Play from here" onClick={(e) => { const b = e.currentTarget.getBoundingClientRect(); seek(((e.clientX - b.left) / b.width) * take.seconds) }}>
      <canvas ref={ref} role="img" aria-label="The recording. Kept parts are coloured, cut parts are pale." className="block h-28 w-full" />
      {at !== null && <div className="pointer-events-none absolute inset-y-0 w-0.5 bg-gold-ink" style={{ left: `${(at / take.seconds) * 100}%` }} />}
    </div>
  )
}

type RowProps = { piece: Piece; index: number; on: boolean; toggle: (i: number) => void; play: (i: number) => void; split: (i: number, word: number) => void }
const Row = memo(function Row({ piece, index, on, toggle, play, split }: RowProps) {
  const text = piece.words.map((w) => w.t).join(' ')
  const note = piece.cut ? (piece.reason ? WHY[piece.reason] : 'Cut') : piece.check && CHECK[piece.check]
  const name = text.slice(0, 40) || `sound at ${clock(piece.s, true)}`
  return (
    <li data-piece data-cut={piece.cut} className={cn('grid grid-cols-[2.75rem_minmax(0,1fr)_auto] items-start gap-x-3 border-t py-3 [contain-intrinsic-size:auto_72px] [content-visibility:auto]', on && 'bg-accent')}>
      <Button variant="ghost" className="size-11 px-0" aria-label={`Play ${name}`} onClick={() => play(index)}><Play /></Button>
      <div className="min-w-0 pt-0.5">
        <p className="flex flex-wrap gap-x-3 text-[15px] text-muted-foreground tabular-nums"><span>{clock(piece.s, true)}</span>{note && <span className={cn(!piece.cut && 'font-medium text-gold-ink')}>{note}</span>}</p>
        <p className={cn('break-words', piece.cut && 'text-muted-foreground line-through decoration-1')}>
          {piece.words.length ? piece.words.map((w, i) => i
            ? <span key={i}> <button type="button" tabIndex={-1} title="Split here" className="rounded-sm text-left [text-decoration:inherit] hover:bg-muted hover:text-gold-ink" onClick={() => split(index, i)}>{w.t}</button></span>
            : <span key={i}>{w.t}</span>) : 'No words heard'}
        </p>
      </div>
      <label className="flex min-h-11 items-center gap-2 text-[15px]"><span className="w-9 text-right" aria-hidden>{piece.cut ? 'Cut' : 'Keep'}</span><Switch aria-label={`Keep ${name}`} checked={!piece.cut} onCheckedChange={() => toggle(index)} /></label>
    </li>
  )
})

export function App() {
  const [take, setTake] = useState<Take | null>(null)
  const [pieces, setPieces] = useState<Piece[]>([])
  const [past, setPast] = useState<Piece[][]>([])
  const [phrases, setPhrases] = useState<Phrase[] | null>(null)
  const [missing, setMissing] = useState<string[]>([])
  const [script, setScript] = useState('')
  const [used, setUsed] = useState('')
  const [backup, setBackup] = useState<{ title: string; text: string }[]>([])
  const [model, setModel] = useState(() => { const m = stored('voiceover-model', MODELS[0][0]); return MODELS.some(([id]) => id === m) ? m : MODELS[0][0] })
  const [pause, setPause] = useState(() => +stored('voiceover-pause', '0.4') || 0.4)
  const [quiet, setQuiet] = useState(0)
  const [show, setShow] = useState('all')
  const [busy, setBusy] = useState<Busy | null>(null)
  const [at, setAt] = useState<number | null>(null)
  const [over, setOver] = useState(false)
  const [player] = useState(() => new Player())
  const handed = useRef(false)

  useEffect(() => {
    const take = async () => {
      const { hash } = location
      if (!hash.startsWith('#script=')) return
      // Out of the address bar and history straight away.
      history.replaceState(null, '', location.pathname)
      try {
        const text = await readLink(hash)
        if (!text) throw new Error()
        handed.current = true
        setScript(text)
        setBackup([])
        toast(`Script ready: ${readScript(text).title || 'Untitled'}`)
      } catch { toast('The script didn’t come through. Copy it in Script desk and paste it here.') }
    }
    void take()
    addEventListener('hashchange', take)
    return () => removeEventListener('hashchange', take)
  }, [])

  const read = useMemo(() => (used.trim() ? readScript(used) : null), [used])
  const slow = useDeferredValue(pause)
  const ranges = useMemo(() => (take ? keptRanges(pieces, slow, take.seconds, take.level) : []), [take, pieces, slow])
  const total = lengthOf(ranges)
  const cuts = pieces.filter((p) => p.cut).length
  const checks = pieces.filter((p) => !p.cut && p.check).length
  const playing = at !== null

  const stop = useCallback(() => { player.stop(); setAt(null) }, [player])
  const play = useCallback((list: Range[]) => {
    if (!take || !list.length) return
    setAt(list[0].s)
    player.play(take.wav, list, setAt).catch(() => { stop(); toast('That part could not be played.') })
  }, [player, take, stop])

  const openFile = async (file?: File) => {
    if (!file || busy) return
    stop()
    setBusy({ text: 'Opening the recording', done: 0 })
    try {
      const wav = await openAudio(file)
      const level = await measure(wav, (done) => setBusy({ text: 'Finding the gaps', done }))
      const next = { file, wav, level, seconds: wav.frames / wav.rate }
      const old = await readSaved(keyOf(file))
      const speech = findSpeech(level, old?.quiet ?? 0)
      if (!speech.length && !old) throw new Error('No speech was found in that recording.')
      setTake(next)
      setPast([])
      setShow('all')
      setPhrases(old?.phrases ?? null)
      setPieces(old?.pieces ?? gapsOnly(speech))
      setMissing(old?.missing ?? [])
      setQuiet(old?.quiet ?? 0)
      if (old) { if (!handed.current) setScript(old.script); setUsed(old.script); setPause(old.pause); toast('Picked up where you left off.') } else setUsed('')
      handed.current = false
    } catch (e) {
      toast(e instanceof Error && !(e instanceof DOMException) ? e.message : 'This browser can’t read that file. Try a WAV or MP3.')
    } finally { setBusy(null) }
  }

  // Remembers the finished transcript and every choice, for this recording only.
  useEffect(() => {
    if (!take || !phrases) return
    const t = setTimeout(() => {
      writeSaved(keyOf(take.file), { v: 1, at: Date.now(), script: used, phrases, pieces, missing, pause, quiet }).catch(() => toast('Your choices could not be saved in this browser.'))
    }, 400)
    return () => clearTimeout(t)
  }, [take, phrases, pieces, missing, pause, quiet, used])

  useEffect(() => {
    const allow = (e: DragEvent) => { e.preventDefault(); setOver(e.type === 'dragover') }
    addEventListener('dragover', allow)
    addEventListener('dragleave', allow)
    return () => { removeEventListener('dragover', allow); removeEventListener('dragleave', allow) }
  }, [])
  useEffect(() => {
    const drop = (e: DragEvent) => { e.preventDefault(); setOver(false); void openFile(e.dataTransfer?.files[0]) }
    const key = (e: KeyboardEvent) => {
      if (!(e.target instanceof Element) || e.target.closest('input,textarea,[role=slider],[role=combobox],[role=listbox]')) return
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); undo() }
      if (e.key === ' ' && !e.target.closest('button,a')) { e.preventDefault(); if (playing) stop(); else play(ranges) }
    }
    addEventListener('drop', drop)
    addEventListener('keydown', key)
    return () => { removeEventListener('drop', drop); removeEventListener('keydown', key) }
  })

  const edit = useCallback((change: (old: Piece[]) => Piece[]) => {
    setPieces((old) => { const next = change(old); setPast((p) => (p.at(-1) === old ? p : [...p.slice(-99), old])); return next })
  }, [])
  const undo = () => { const old = past.at(-1); if (old) { setPieces(old); setPast(past.slice(0, -1)) } }
  const toggle = useCallback((i: number) => edit((old) => old.map((p, k) => (k === i ? { ...p, cut: !p.cut, check: undefined } : p))), [edit])
  const level = take?.level
  const split = useCallback((i: number, w: number) => level && edit((old) => old.flatMap((p, k) => {
    if (k !== i) return [p]
    const cut = between(level, p.words[w - 1], p.words[w])
    return [{ ...p, e: cut, words: p.words.slice(0, w) }, { ...p, s: cut, words: p.words.slice(w) }]
  })), [edit, level])
  const list = useRef(pieces)
  list.current = pieces
  const playPiece = useCallback((i: number) => { const p = list.current[i]; if (p) play([p]) }, [play])

  const suggest = (heard: Phrase[]) => {
    const found = findTakes(heard, take!.level, script.trim() ? readScript(script) : null)
    edit(() => found.pieces)
    setMissing(found.missing)
    setUsed(script)
    const n = found.pieces.filter((p) => p.cut).length
    toast(n ? `${plural(n, 'part')} cut. Look through them before you export.` : 'No retakes found.')
  }
  const find = async () => {
    if (!take) return
    if (phrases) return suggest(phrases)
    stop()
    const control = new AbortController()
    const halt = () => control.abort()
    let began = 0
    try {
      const heard = await transcribe(take.wav, findSpeech(take.level, quiet), model, control.signal, (stage, done) => {
        if (stage === 'loading') return setBusy({ text: 'Downloading the speech model (first time only)', done, stop: halt })
        began ||= Date.now()
        const left = done > 0.03 ? ((Date.now() - began) / done) * (1 - done) / 1000 : 0
        setBusy({ text: `Listening for retakes${left > 5 ? `, about ${clock(left)} left` : ''}`, done, stop: halt })
      })
      setPhrases(heard)
      suggest(heard)
    } catch (e) {
      if (!control.signal.aborted) { console.error(e); toast('The speech model could not run. Check your internet connection, then try again.') }
    } finally { setBusy(null) }
  }

  const chooseScript = async (files: FileList | null) => {
    const file = files?.[0]
    if (!file) return
    const text = await file.text()
    if (!/\.json$/i.test(file.name)) { setScript(text); setBackup([]); return }
    try {
      const all = readBackup(text)
      if (!all.length) throw new Error()
      setBackup(all)
      setScript(all[0].text)
    } catch { toast('That isn’t a Script desk backup.') }
  }

  const base = take?.file.name.replace(/\.\w+$/, '') ?? ''
  const exportWav = async () => {
    if (!take) return
    setBusy({ text: 'Making the WAV', done: 0 })
    try { save(await buildWav(take.wav, ranges, sectionMarkers(pieces, ranges, read)), `${base} trimmed.wav`) } catch (e) { toast(e instanceof Error ? e.message : 'The WAV could not be made.') } finally { setBusy(null) }
  }
  const exportSession = () => {
    if (!take) return
    const names = ranges.map((r) => r.first.words.slice(0, 6).map((w) => w.t).join(' '))
    save(new Blob([sessionXml({ file: take.file.name, seconds: take.seconds, hz: take.wav.rate, channels: take.wav.channels, ranges, names, markers: sectionMarkers(pieces, ranges, read) })], { type: 'application/xml' }), `${base} for Audition.xml`)
  }

  const opener = (label: string, main: boolean) => (
    <Button variant={main ? 'default' : 'secondary'} disabled={!!busy} onClick={(e) => (e.currentTarget.nextElementSibling as HTMLInputElement).click()}><FolderOpen />{label}</Button>
  )
  const input = <input type="file" data-file="audio" hidden accept="audio/*,video/mp4,.wav,.mp3,.m4a,.flac" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void openFile(f) }} />
  const rows = pieces.map((piece, index) => ({ piece, index })).filter(({ piece: p }) => show === 'all' || (show === 'cut' ? p.cut : !p.cut && p.check))
  const status = busy && (
    <div className="space-y-2" role="status">
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-3"><span>{busy.text}</span>{busy.stop && <Button onClick={busy.stop}>Stop</Button>}</div>
      <div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full bg-primary" style={{ width: `${Math.round(busy.done * 100)}%` }} /></div>
    </div>
  )

  return (
    <Page
      back title="Voiceover trimmer" summary="Cuts the gaps and the takes you fluffed. Your recording stays on your computer."
      actions={take && <><Button disabled={!past.length || !!busy} onClick={undo}><Undo2 />Undo</Button><div>{opener('Open another', false)}{input}</div></>}
    >
      {!take ? (
        <main className={cn(WIDE, 'py-10')}>
          <Card>
            <div className={cn('grid justify-items-center gap-4 rounded-lg border-2 border-dashed px-4 py-16 text-center', over && 'border-gold bg-accent')}>
              <AudioLines className="size-10 text-primary" aria-hidden />
              <CardTitle>Drop your raw recording here</CardTitle>
              <p className="max-w-[46ch] text-muted-foreground">Gaps are trimmed straight away. Then it can listen for retakes and keep the good ones. WAV is best; MP3, M4A and FLAC work too.</p>
              {script.trim() && <p className="font-medium">Script ready: {readScript(script).title || 'Untitled'}</p>}
              {status ?? <div>{opener('Choose a recording', true)}{input}</div>}
            </div>
          </Card>
        </main>
      ) : (
        <main className={cn(WIDE, 'grid gap-6 pt-10 pb-10 md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]')}>
          <Card className="space-y-4 md:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
              <div className="min-w-0">
                <h2 className="truncate text-2xl leading-tight font-bold">{take.file.name}</h2>
                <p data-testid="lengths" className="text-muted-foreground tabular-nums">{clock(take.seconds)} down to {clock(total)}{cuts > 0 && `, ${plural(cuts, 'part')} cut`}</p>
              </div>
              <Button variant="default" disabled={!ranges.length || !!busy} onClick={() => (playing ? stop() : play(ranges))}>{playing ? <Pause /> : <Play />}{playing ? 'Stop' : 'Play the result'}</Button>
            </div>
            <Wave take={take} ranges={ranges} at={at} seek={(s) => play(ranges.filter((r) => r.e > s).map((r, i) => (i ? r : { ...r, s: Math.max(r.s, s) })))} />
            {status}
          </Card>

          <Card className="min-w-0 self-start">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <CardTitle>What you said</CardTitle>
              {phrases && (
                <ToggleGroup type="single" aria-label="Show" value={show} onValueChange={(v) => v && setShow(v)}>
                  <ToggleGroupItem value="all">All</ToggleGroupItem>
                  <ToggleGroupItem value="cut">Cut ({cuts})</ToggleGroupItem>
                  <ToggleGroupItem value="check">To check ({checks})</ToggleGroupItem>
                </ToggleGroup>
              )}
            </div>
            {phrases ? <>
              <p className="mb-3 text-[15px] text-muted-foreground">Flip a switch to keep or cut a part. Click a word to split the part there.</p>
              <ul>{rows.map(({ piece, index }) => <Row key={`${piece.s}-${piece.e}`} piece={piece} index={index} on={at !== null && at >= piece.s && at < piece.e} toggle={toggle} play={playPiece} split={split} />)}</ul>
              {!rows.length && <p className="border-t pt-3 text-muted-foreground">{show === 'cut' ? 'Nothing is cut.' : 'Nothing left to check.'}</p>}
            </> : <p className="text-muted-foreground">The gaps are already trimmed, so you can export now. Press Find retakes to see your words here and drop the takes you don’t need.</p>}
          </Card>

          <div className="min-w-0 space-y-6">
            <Card className="space-y-3">
              <CardTitle>Retakes</CardTitle>
              <Label htmlFor="script">Script (optional, but it finds far more)</Label>
              <textarea id="script" value={script} onChange={(e) => setScript(e.target.value)} rows={7} placeholder="Paste your script. In Script desk, use More, then Copy as text." className="block w-full resize-y rounded-lg border-2 border-input bg-secondary px-3 py-2 text-base text-secondary-foreground outline-none placeholder:text-muted-foreground hover:border-gold focus-visible:border-gold focus-visible:outline-2 focus-visible:outline-ring" />
              {backup.length > 1 && (
                <Select value={script} onValueChange={setScript}>
                  <SelectTrigger aria-label="Script from the backup"><SelectValue placeholder="Choose a script" /></SelectTrigger>
                  <SelectContent>{backup.map((b, i) => <SelectItem key={i} value={b.text}>{b.title}</SelectItem>)}</SelectContent>
                </Select>
              )}
              {!phrases && (
                <Select value={model} onValueChange={(m) => { setModel(m); store('voiceover-model', m) }}>
                  <SelectTrigger aria-label="Speech model"><SelectValue /></SelectTrigger>
                  <SelectContent>{MODELS.map(([id, name]) => <SelectItem key={id} value={id}>{name}</SelectItem>)}</SelectContent>
                </Select>
              )}
              <div className="flex flex-wrap gap-2.5">
                <Button variant="default" disabled={!!busy} onClick={() => void find()}><Sparkles />{phrases ? 'Suggest cuts again' : 'Find retakes'}</Button>
                <Button onClick={(e) => (e.currentTarget.nextElementSibling as HTMLInputElement).click()}>Script file</Button>
                <input type="file" data-file="script" hidden accept=".md,.txt,.json" onChange={(e) => { void chooseScript(e.target.files); e.target.value = '' }} />
              </div>
              {phrases && <p className="text-[15px] text-muted-foreground">Suggesting again replaces the cuts you changed. Undo brings them back.</p>}
            </Card>
            {missing.length > 0 && (
              <Card className="space-y-2">
                <CardTitle>Not in the result</CardTitle>
                <p className="text-[15px] text-muted-foreground">Script lines that weren’t heard, or whose take was cut.</p>
                <ul className="max-h-72 list-disc space-y-1.5 overflow-auto pl-5">{missing.map((m, i) => <li key={i}>{m}</li>)}</ul>
              </Card>
            )}
            <Card className="space-y-1">
              <CardTitle>Gaps</CardTitle>
              <div><div className="flex justify-between pt-2"><Label>Longest pause to leave</Label><span className="tabular-nums">{pause.toFixed(2)} s</span></div>
                <Slider aria-label="Longest pause to leave" min={0.1} max={1.5} step={0.05} value={[pause]} onValueChange={([v]) => { setPause(v); store('voiceover-pause', String(v)) }} /></div>
              {!phrases && <div><div className="flex justify-between"><Label>What counts as silence</Label><span>{quiet === 0 ? 'Automatic' : quiet > 0 ? `${quiet} dB louder` : `${-quiet} dB quieter`}</span></div>
                <Slider aria-label="What counts as silence" min={-12} max={12} step={1} disabled={!!busy} value={[quiet]} onValueChange={([v]) => { setQuiet(v); setPast([]); setPieces(gapsOnly(findSpeech(take.level, v))) }} />
                <p className="text-[15px] text-muted-foreground">Move it left if quiet words get clipped, right if breaths stay in.</p></div>}
            </Card>
            <Card className="space-y-3">
              <CardTitle>Export</CardTitle>
              <Button variant="default" className="w-full" disabled={!ranges.length || !!busy} onClick={() => void exportWav()}><Download />Finished WAV</Button>
              <p className="text-[15px] text-muted-foreground">Same quality as the recording, with a marker at each script section.</p>
              <Button className="w-full" disabled={!ranges.length} onClick={exportSession}><Scissors />Audition session (XML)</Button>
              <p className="text-[15px] text-muted-foreground">Every kept part as its own clip, so you can drag an edge to bring audio back. Keep it in the same folder as {take.file.name}, then open it in Audition or Premiere.</p>
            </Card>
          </div>
        </main>
      )}
      <Toaster position="bottom-center" theme="dark" toastOptions={{ style: { background: 'var(--foreground)', color: 'var(--background)', border: '1px solid var(--gold)', borderRadius: 'var(--radius)', fontFamily: 'var(--face)', fontSize: 16 } }} />
    </Page>
  )
}
