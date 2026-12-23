import { abilityFor } from './abilities'
import { loadImage } from './state'

export type Added = { id: string; name: string; src: string; image: HTMLImageElement }

const cleanName = (name: string) => {
  try { name = decodeURIComponent(name) } catch { /* a stray % in the name */ }
  return name.replace(/\.(png|gif|jpe?g|webp|svg|bmp|avif)\b.*$/i, '').replace(/_/g, ' ').slice(0, 80)
}

/** Works out the image type from the file's first bytes, since saved pages often drop the extension. */
async function imageType(file: File) {
  const bytes = new Uint8Array(await file.slice(0, 300).arrayBuffer())
  const text = String.fromCharCode(...bytes)
  if (text.startsWith('\x89PNG')) return 'image/png'
  if (text.startsWith('GIF8')) return 'image/gif'
  if (bytes[0] === 255 && bytes[1] === 216) return 'image/jpeg'
  if (text.startsWith('RIFF') && text.slice(8, 12) === 'WEBP') return 'image/webp'
  if (/^\s*(<\?xml[^>]*>\s*)?(<!--.*?-->\s*)?<svg[\s>]/is.test(text) || /\.svg$/i.test(file.name)) return 'image/svg+xml'
  return file.type.startsWith('image/') ? file.type : ''
}

const dataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = reject
    reader.readAsDataURL(blob)
  })

/** Returns null when the file isn't an image; throws when it can't be decoded. */
export async function readImage(file: File): Promise<Added | null> {
  const type = await imageType(file)
  if (!type) return null
  const src = await dataUrl(new Blob([file], { type }))
  const image = await loadImage(src)
  return { id: 'i' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), name: cleanName(file.name), src, image }
}

/** Images inside a Safari .webarchive, which is a binary property list. */
async function unpackWebArchive(file: File) {
  const u = new Uint8Array(await file.arrayBuffer())
  const int = (at: number, length: number) => {
    let value = 0
    for (let i = 0; i < length; i++) value = value * 256 + u[at + i]
    return value
  }
  if (String.fromCharCode(...u.slice(0, 6)) !== 'bplist') throw new Error('Not a web archive')
  const end = u.length - 32
  const [offsetSize, refSize, top, table] = [u[end + 6], u[end + 7], int(end + 16, 8), int(end + 24, 8)]
  const read = (index: number, depth = 0): unknown => {
    if (depth > 12) throw new Error('Nested too deeply')
    let at = int(table + index * offsetSize, offsetSize)
    const type = u[at] >> 4
    let count = u[at] & 15
    at++
    if (type < 4) return null
    if (count === 15 && type !== 8) {
      const length = 1 << (u[at] & 15)
      count = int(at + 1, length)
      at += 1 + length
    }
    const ref = (k: number) => read(int(at + k * refSize, refSize), depth + 1)
    if (type === 4) return u.slice(at, at + count)
    if (type === 5) return new TextDecoder('latin1').decode(u.subarray(at, at + count))
    if (type === 6) return new TextDecoder('utf-16be').decode(u.subarray(at, at + 2 * count))
    if (type === 10) return Array.from({ length: count }, (_, k) => ref(k))
    if (type === 13) return Object.fromEntries(Array.from({ length: count }, (_, k) => [ref(k), ref(count + k)]))
    return null
  }
  type Archive = { WebSubresources?: { WebResourceData?: Uint8Array<ArrayBuffer>; WebResourceMIMEType?: string; WebResourceURL?: string }[]; WebSubframeArchives?: Archive[] }
  const files: File[] = []
  const walk = (archive: Archive | null) => {
    for (const r of archive?.WebSubresources ?? [])
      if (r?.WebResourceData && r.WebResourceMIMEType?.startsWith('image/'))
        files.push(new File([r.WebResourceData], String(r.WebResourceURL).split(/[?#]/)[0].split('/').pop() || 'image', { type: r.WebResourceMIMEType }))
    for (const frame of archive?.WebSubframeArchives ?? []) walk(frame)
  }
  walk(read(top) as Archive)
  return files
}

/**
 * Reads dropped or chosen files. From a folder or archive, only images named after an ability are kept
 * (the largest of each); if none match, every image is.
 */
export async function readIcons(files: File[], fromFolder: boolean): Promise<{ added: Added[]; message: string }> {
  const list: File[] = []
  for (const file of files) {
    if (!/\.webarchive$/i.test(file.name)) { list.push(file); continue }
    try {
      list.push(...(await unpackWebArchive(file)))
      fromFolder = true
    } catch {
      return { added: [], message: 'That web archive could not be read. Try saving the page again.' }
    }
  }
  let added: Added[] = []
  const saysAbility = new Set<string>()
  let bad = 0
  let page = false
  for (const file of list) {
    const icon = await readImage(file).catch(() => null)
    if (icon) {
      added.push(icon)
      if (/ability/i.test(file.name)) saysAbility.add(icon.id)
    } else {
      bad++
      page ||= /\.(html?|mhtml?)$/i.test(file.name)
    }
  }
  let skipped = 0
  const named = added.filter((icon) => abilityFor(icon.name) >= 0)
  if (fromFolder && named.length) {
    const best = new Map<number, Added>()
    const rank = (icon: Added) => (saysAbility.has(icon.id) ? 1e6 : 0) + icon.image.naturalWidth
    for (const icon of named) {
      const key = abilityFor(icon.name)
      const other = best.get(key)
      if (!other || rank(icon) > rank(other)) best.set(key, icon)
    }
    skipped = added.length - best.size
    added = [...best.values()]
  }
  if (!added.length) return { added, message: page ? 'That is the page itself, not its images. Use “Add a folder” and choose the folder saved beside it.' : 'No images found in there.' }
  const matched = added.filter((icon) => abilityFor(icon.name) >= 0).length
  const s = (n: number) => (n === 1 ? '' : 's')
  return {
    added,
    message: `Added ${added.length} icon${s(added.length)}, ${matched} matched to abilities.` + (skipped ? ` Skipped ${skipped} other image${s(skipped)}.` : '') + (!fromFolder && bad ? ` ${bad} file${bad === 1 ? ' was' : 's were'} not an image.` : ''),
  }
}

/** Files from a drop, looking inside folders. Entries must be read before the first await. */
export async function droppedFiles(data: DataTransfer): Promise<{ files: File[]; folder: boolean }> {
  const files = [...data.files]
  const entries = [...data.items].map((item) => item.webkitGetAsEntry?.()).filter((e) => !!e)
  if (!entries.some((e) => e.isDirectory)) return { files, folder: false }
  const all: File[] = []
  const walk = async (entry: FileSystemEntry) => {
    if (entry.isFile) { all.push(await new Promise<File>((ok, no) => (entry as FileSystemFileEntry).file(ok, no))); return }
    const reader = (entry as FileSystemDirectoryEntry).createReader()
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((ok, no) => reader.readEntries(ok, no))
      if (!batch.length) break
      for (const child of batch) await walk(child)
    }
  }
  for (const entry of entries) await walk(entry)
  return { files: all, folder: true }
}

export function download(filename: string, data: Blob) {
  const url = URL.createObjectURL(data)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}
