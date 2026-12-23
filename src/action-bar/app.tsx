import { Download, FolderOpen, FolderPlus, ImagePlus, Redo2, Save, Trash2, Undo2 } from 'lucide-react'
import { useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react'
import { Toaster } from 'sonner'
import { Page, WIDE } from '@/components/page'
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useInstall } from '@/install'
import { cn } from '@/lib/utils'
import { pictureFor, styles } from './abilities'
import { COLOURS, drawTile, FONT, geometry, ownBar, paint } from './draw'
import { droppedFiles } from './files'
import { bestFor, FRAMES, labelOf, LAYOUTS, N, SIZES, type Colour, type Frame, type Grid } from './state'
import * as builder from './store'
import { useBuilder } from './store'

type Drag = { id: string } | { from: number }
let drag: Drag | null = null

async function dropFiles(data: DataTransfer, slot = -1) {
  const { files, folder } = await droppedFiles(data)
  await builder.addIcons(files, { folder, slot: folder ? -1 : slot })
}

function FileButton({ children, onFiles, variant, folder, accept, multiple, name }: { children: ReactNode; onFiles: (files: File[]) => void; variant?: 'default'; folder?: boolean; accept?: string; multiple?: boolean; name: string }) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <Button variant={variant} onClick={() => input.current?.click()}>{children}</Button>
      <input
        ref={input} type="file" hidden data-file={name} accept={accept} multiple={multiple} {...(folder ? { webkitdirectory: '' } : {})}
        onChange={(e) => {
          const files = [...(e.target.files ?? [])]
          e.target.value = ''
          if (files.length) onFiles(files)
        }}
      />
    </>
  )
}

function Field({ label, htmlFor, children }: { label: string; htmlFor?: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[125px_minmax(0,1fr)] items-center gap-3">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
    </div>
  )
}
function Range({ label, value, onChange, ...rest }: { label: string; value: number; min: number; max: number; step?: number; disabled?: boolean; onChange: (value: number) => void }) {
  return <Field label={label}><Slider aria-label={label} value={[value]} onValueChange={([v]) => onChange(v)} {...rest} /></Field>
}
function Choice({ label, value, options, onChange, disabled }: { label: string; value: string; options: [string, string][]; onChange: (value: string) => void; disabled?: boolean }) {
  return (
    <Field label={label}>
      <Select value={value} onValueChange={onChange} disabled={disabled}>
        <SelectTrigger aria-label={label}><SelectValue /></SelectTrigger>
        <SelectContent>{options.map(([v, text]) => <SelectItem key={v} value={v}>{text}</SelectItem>)}</SelectContent>
      </Select>
    </Field>
  )
}
function Toggle({ id, label, note, checked, onChange }: { id: string; label: string; note?: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <Field label={label} htmlFor={id}>
      <div className="flex min-h-11 items-center gap-3"><Switch id={id} checked={checked} onCheckedChange={onChange} />{note && <span className="text-[15px] text-muted-foreground">{note}</span>}</div>
    </Field>
  )
}

function Stage({ fontReady }: { fontReady: boolean }) {
  const { st, icons, images, selected } = useBuilder()
  const stage = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [room, setRoom] = useState(900)
  const [over, setOver] = useState(-1)
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setRoom(entry.contentRect.width))
    observer.observe(stage.current!)
    return () => observer.disconnect()
  }, [])
  const g = geometry(st, images)
  const unit = Math.max(44, Math.min(96, room / g.W))
  useEffect(() => {
    paint(canvas.current!, st, images, unit * Math.min(3, devicePixelRatio || 1))
  }, [st, images, unit, fontReady])

  const drop = (e: DragEvent, slot: number) => {
    e.preventDefault()
    e.stopPropagation()
    setOver(-1)
    const dragged = drag
    drag = null
    if (e.dataTransfer.files.length) void dropFiles(e.dataTransfer, slot)
    else if (dragged && 'id' in dragged) builder.place(dragged.id, slot, false)
    else if (dragged && dragged.from !== slot) builder.swap(dragged.from, slot)
  }
  return (
    <div className="checker overflow-x-auto rounded-lg border-8 border-card px-4 py-8 shadow-[0_1px_2px_var(--shade),0_10px_24px_var(--shade)]">
      <div ref={stage} className="min-w-0">
        <div data-testid="bar" className="relative mx-auto" style={{ width: g.W * unit, height: g.H * unit }}>
          <canvas ref={canvas} aria-hidden className="block size-full" />
          {g.at.map(([x, y], i) => (
            <button
              key={i} type="button" data-slot-index={i} draggable={!!st.slots[i].i} aria-pressed={i === selected}
              aria-label={`Bar ${Math.floor(i / N) + 1} slot ${(i % N) + 1}: ${labelOf(st.slots[i].i, icons)}`}
              className={cn('absolute rounded-md border-2 border-transparent outline-none hover:border-gold focus-visible:outline-3 focus-visible:outline-ring', over === i && 'border-gold bg-gold/25', i === selected && 'border-white ring-2 ring-primary')}
              style={{ left: x * unit, top: y * unit, width: unit, height: unit }}
              onClick={() => builder.select(i)}
              onDragStart={(e) => { drag = { from: i }; e.dataTransfer.setData('text/plain', 'slot') }}
              onDragEnd={() => { drag = null }}
              onDragOver={(e) => { e.preventDefault(); setOver(i) }}
              onDragLeave={() => setOver(-1)}
              onDrop={(e) => drop(e, i)}
            />
          ))}
        </div>
      </div>
    </div>
  )
}

function Lettered({ index, fontReady }: { index: number; fontReady: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => { drawTile(canvas.current!.getContext('2d')!, index, 0, 0, 120) }, [index, fontReady])
  return <canvas ref={canvas} width={120} height={120} className="size-11 shrink-0 rounded-sm" />
}

function Picture({ index, fontReady }: { index: number; fontReady: boolean }) {
  const [missing, setMissing] = useState(false)
  if (missing) return <Lettered index={index} fontReady={fontReady} />
  return <img src={pictureFor(`*${index}`)} alt="" loading="lazy" draggable={false} onError={() => setMissing(true)} className="size-11 shrink-0 object-contain" />
}

function IconButton({ id, label, className, children }: { id: string; label: string; className?: string; children: ReactNode }) {
  return (
    <Button
      draggable title={label} aria-label={`Place ${label}`} className={cn('justify-start p-1 text-left leading-tight font-normal', className)}
      onClick={() => builder.place(id)}
      onDragStart={(e) => { drag = { id }; e.dataTransfer.setData('text/plain', 'icon') }}
      onDragEnd={() => { drag = null }}
    >
      {children}
    </Button>
  )
}

function Abilities({ fontReady }: { fontReady: boolean }) {
  const { st, icons } = useBuilder()
  const [open, setOpen] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem('abb-sections') ?? '') as string[] } catch { return ['Necromancy'] }
  })
  const change = (value: string[]) => {
    setOpen(value)
    try { localStorage.setItem('abb-sections', JSON.stringify(value)) } catch { /* only a convenience */ }
  }
  return (
    <Accordion type="multiple" value={open} onValueChange={change} className="border-b">
      {st.shelf.length > 0 && (
        <AccordionItem value="added">
          <AccordionTrigger note={st.shelf.length}>All added icons</AccordionTrigger>
          <AccordionContent className="grid grid-cols-[repeat(auto-fill,minmax(60px,1fr))] gap-2.5">
            {st.shelf.map((id) => <IconButton key={id} id={id} label={labelOf(id, icons)} className="aspect-square justify-center"><img src={icons[id]?.src} alt="" draggable={false} className="size-full object-contain" /></IconButton>)}
          </AccordionContent>
        </AccordionItem>
      )}
      {styles.map((style) => {
        const all = style.groups.flatMap((g) => g.abilities)
        return (
          <AccordionItem key={style.name} value={style.name}>
            <AccordionTrigger note={all.length}>{style.name}</AccordionTrigger>
            <AccordionContent>
              {style.groups.map((group) => (
                <div key={group.type}>
                  <h3 className="mt-3 mb-2 font-medium text-muted-foreground">{group.type}</h3>
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-2.5">
                    {group.abilities.map((a) => {
                      const icon = bestFor(`*${a.index}`, st.shelf, icons)
                      return (
                        <IconButton key={a.index} id={`*${a.index}`} label={a.label}>
                          {icon[0] === '*' ? <Picture index={a.index} fontReady={fontReady} /> : <img src={icons[icon].src} alt="" draggable={false} className="size-11 shrink-0 object-contain" />}
                          <span>{a.name}</span>
                        </IconButton>
                      )
                    })}
                  </div>
                </div>
              ))}
            </AccordionContent>
          </AccordionItem>
        )
      })}
    </Accordion>
  )
}

function ExportNote() {
  const { st, icons, images } = useBuilder()
  const g = geometry(st, images)
  const small = new Set(
    st.slots.slice(0, g.at.length).flatMap((slot) => {
      const image = images[slot.i]
      return image && !icons[slot.i]?.src.startsWith('data:image/svg') && Math.max(image.naturalWidth, image.naturalHeight) < (st.size * 0.9 * slot.z) / 100 ? [labelOf(slot.i, icons)] : []
    }),
  )
  const bar = ownBar(st, images)
  const barSlot = bar ? Math.round(bar.naturalWidth * st.bar.s) : Infinity
  return (
    <p data-testid="dims" className="text-[15px] text-muted-foreground">
      {Math.round(g.W * st.size)} × {Math.round(g.H * st.size)} px, transparent background.
      {small.size > 0 && ` These icons are smaller than that and will be enlarged: ${[...small].slice(0, 5).join(', ')}${small.size > 5 ? ` and ${small.size - 5} more` : ''}.`}
      {barSlot < st.size * 0.9 && ` Your bar image has slots about ${barSlot} px wide, so it will be enlarged too.`}
    </p>
  )
}

const ALIGN: [keyof Grid, string, number, number, number][] = [['x', 'First slot, left', 0, 20, 0.02], ['y', 'First slot, top', 0, 80, 0.2], ['s', 'Slot width', 2, 9, 0.01], ['p', 'Slot to slot', 3, 9, 0.005]]

export function App() {
  const { st, icons, images, selected, canUndo, canRedo } = useBuilder()
  const [fontReady, setFontReady] = useState(false)
  const [over, setOver] = useState(false)
  const install = useInstall()
  const slot = st.slots[selected]
  const own = !!ownBar(st, images)

  useEffect(() => {
    document.fonts.load(`700 40px ${FONT}`).then(() => setFontReady(true), () => {})
    const allow = (e: globalThis.DragEvent) => e.preventDefault()
    const drop = (e: globalThis.DragEvent) => {
      e.preventDefault()
      setOver(false)
      if (e.dataTransfer?.files.length) void dropFiles(e.dataTransfer)
    }
    const paste = (e: ClipboardEvent) => {
      if (!e.clipboardData?.files.length) return
      e.preventDefault()
      void builder.addIcons([...e.clipboardData.files])
    }
    const key = (e: KeyboardEvent) => {
      if (e.target instanceof Element && e.target.closest('input,[role=slider],[role=combobox],[role=listbox]')) return
      const k = e.key.toLowerCase()
      if ((e.ctrlKey || e.metaKey) && (k === 'z' || k === 'y')) {
        e.preventDefault()
        if (k === 'y' || e.shiftKey) builder.redo()
        else builder.undo()
      } else if (k === 'delete' || k === 'backspace') {
        e.preventDefault()
        builder.emptySlot()
      }
    }
    addEventListener('dragover', allow)
    addEventListener('drop', drop)
    addEventListener('paste', paste)
    addEventListener('keydown', key)
    return () => {
      removeEventListener('dragover', allow)
      removeEventListener('drop', drop)
      removeEventListener('paste', paste)
      removeEventListener('keydown', key)
    }
  }, [])

  return (
    <Page
      back title="Action bar builder" summary="Pick a slot, then pick an icon. Or drag icons straight in."
      actions={<>
        <Button disabled={!canUndo} onClick={builder.undo}><Undo2 />Undo</Button>
        <Button disabled={!canRedo} onClick={builder.redo}><Redo2 />Redo</Button>
        <Button onClick={builder.clearBar}><Trash2 />Clear bar</Button>
        {install && <Button onClick={install}>Install app</Button>}
      </>}
    >
      <div className={cn(WIDE, 'pt-10')}><Stage fontReady={fontReady} /></div>
      <main className={cn(WIDE, 'grid gap-6 pt-6 pb-8 md:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]')}>
        <div className="min-w-0 space-y-6">
          <Card>
            <h2 className="mb-3 text-2xl leading-tight font-bold">Your icons</h2>
            <div
              className={cn('space-y-3 rounded-lg border-2 border-dashed p-4', over && 'border-gold bg-accent')}
              onDragOver={() => setOver(true)} onDragLeave={() => setOver(false)}
            >
              <div className="flex flex-wrap gap-2.5">
                <FileButton name="icons" variant="default" multiple onFiles={(files) => void builder.addIcons(files)}><ImagePlus />Add icon files</FileButton>
                <FileButton name="folder" folder onFiles={(files) => void builder.addIcons(files, { folder: true })}><FolderPlus />Add a folder</FileButton>
              </div>
              <p className="text-[15px] text-muted-foreground">You can also drop images, a folder or a Safari .webarchive here. From a folder or archive, only images named after an ability are added; if none match, all are.</p>
            </div>
          </Card>
          <Card>
            <h2 className="text-2xl leading-tight font-bold">Abilities</h2>
            <p className="mb-3 text-[15px] text-muted-foreground">An icon file named after an ability, such as Soul Sap.png, replaces its picture here and on the bar.</p>
            <Abilities fontReady={fontReady} />
          </Card>
        </div>
        <div className="min-w-0 space-y-6">
          <Card className="space-y-2">
            <h2 data-testid="slot-title" className="mb-3 text-2xl leading-tight font-bold">
              {st.bars > 1 ? `Bar ${Math.floor(selected / N) + 1}, slot ` : 'Slot '}{(selected % N) + 1}{slot.i && `: ${labelOf(slot.i, icons)}`}
            </h2>
            <Field label="Keybind" htmlFor="key"><Input id="key" maxLength={5} autoComplete="off" value={slot.k} onChange={(e) => { const k = e.target.value; builder.edit((d) => { d.slots[selected].k = k }, `k${selected}`) }} /></Field>
            <Range label="Icon zoom" min={50} max={200} step={5} disabled={!slot.i} value={slot.z} onChange={(z) => builder.edit((d) => { d.slots[selected].z = z }, `z${selected}`)} />
            <div className="flex flex-wrap gap-2.5 pt-1">
              <Button disabled={!slot.i} onClick={builder.emptySlot}>Empty slot</Button>
              {slot.i && slot.i[0] !== '*' && <Button onClick={builder.forgetIcon}>Remove icon from list</Button>}
            </div>
          </Card>
          <Card className="space-y-3">
            <h2 className="text-2xl leading-tight font-bold">Export</h2>
            <Choice label="Slot size" value={String(st.size)} options={SIZES.map((s) => [String(s), `${s} px`])} onChange={(v) => builder.edit((d) => { d.size = +v })} />
            <ExportNote />
            <div className="flex flex-wrap gap-2.5">
              <Button variant="default" onClick={() => void builder.exportBar()}><Download />Export bar PNG</Button>
              <Button onClick={builder.saveProject}><Save />Save project file</Button>
              <FileButton name="project" accept=".json,application/json" onFiles={([file]) => void builder.openProject(file)}><FolderOpen />Open project or layout</FileButton>
            </div>
          </Card>
          <Card className="space-y-2">
            <h2 className="mb-3 text-2xl leading-tight font-bold">Bar style</h2>
            <Choice label="Bars" value={String(st.bars)} options={[1, 2, 3, 4, 5].map((n) => [String(n), String(n)])} onChange={(v) => builder.edit((d) => { d.bars = +v })} />
            <Choice label="Layout" disabled={own} value={String(st.layout)} options={Object.entries(LAYOUTS).reverse()} onChange={(v) => builder.edit((d) => { d.layout = +v })} />
            <Choice label="Frame" value={st.frame} options={Object.entries(FRAMES)} onChange={(v) => builder.edit((d) => { d.frame = v as Frame; if (v === 'tide') Object.assign(d, { round: 32, gap: 12 }) })} />
            {st.frame === 'own' && (
              <div className="space-y-2 py-2">
                <FileButton name="bar" accept="image/*" onFiles={([file]) => void builder.setBarImage(file)}><ImagePlus />Choose bar image</FileButton>
                <p className="text-[15px] text-muted-foreground">Use an empty 14-slot bar, cropped to just the slots.</p>
                {own && ALIGN.map(([k, label, min, max, step]) => <Range key={k} label={label} min={min} max={max} step={step} value={st.bar[k] * 100} onChange={(v) => builder.edit((d) => { d.bar[k] = v / 100 }, `g${k}`)} />)}
              </div>
            )}
            <Field label="Colour">
              <ToggleGroup type="single" aria-label="Colour" value={st.col} onValueChange={(v) => v && builder.edit((d) => { d.col = v as Colour })}>
                {(['red', 'cyan'] as const).map((c) => <ToggleGroupItem key={c} value={c} className="capitalize"><span className="size-4 rounded-full" style={{ background: COLOURS[c].trim }} />{c}</ToggleGroupItem>)}
              </ToggleGroup>
            </Field>
            <Range label="Slot spacing" min={0} max={30} disabled={own} value={st.gap} onChange={(v) => builder.edit((d) => { d.gap = v }, 'gap')} />
            <Range label="Slot corners" min={0} max={50} disabled={own} value={st.round} onChange={(v) => builder.edit((d) => { d.round = v }, 'round')} />
            <Toggle id="revo" label="Revolution" note="Gold outline on the filled slots" checked={st.revo} onChange={(on) => builder.edit((d) => { d.revo = on })} />
            <Toggle id="keys" label="Show keybinds" checked={st.keys} onChange={(on) => builder.edit((d) => { d.keys = on })} />
            <Toggle id="smooth" label="Smooth scaling" note="Turn off for crisp pixel art" checked={st.smooth} onChange={(on) => builder.edit((d) => { d.smooth = on })} />
          </Card>
        </div>
      </main>
      <footer className={cn(WIDE, 'pb-10')}><p className="rounded-lg bg-secondary px-5 py-3 text-[15px] text-muted-foreground">Unofficial fan tool, not affiliated with Jagex. Ability icons belong to Jagex and come from the RuneScape Wiki. The frames are original designs. Your work is kept in this browser; save a project file to back it up.</p></footer>
      <Toaster position="bottom-center" theme="dark" toastOptions={{ style: { background: 'var(--foreground)', color: 'var(--primary-foreground)', border: '1px solid var(--gold)', borderRadius: 'var(--radius)', fontFamily: 'var(--face)', fontSize: 16 } }} />
    </Page>
  )
}
