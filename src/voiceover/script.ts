export type Section = { time: string; name: string }
export type Script = { title: string; sections: Section[]; tokens: { n: string; section: number; line: number }[]; lines: { text: string; section: number }[] }

const SMALL = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'.split(' ')

/** A word as it is compared: no capitals, accents or punctuation, and small numbers as digits. "4:10" becomes "410". */
export function plain(word: string) {
  const n = word.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
  const digit = SMALL.indexOf(n)
  return digit < 0 ? n : String(digit)
}

/**
 * Reads plain text, or what Script desk copies ("## 4:10 | Mining", then "Notes:", then "Script:").
 * Notes, headings and [cues] are never spoken, so they are left out.
 */
export function readScript(text: string): Script {
  const out: Script = { title: '', sections: [], tokens: [], lines: [] }
  let notes = false
  let section = -1
  const say = (line: string) => {
    const spoken = line.replace(/\[[^\]]*\]/g, ' ').replace(/^\s*\/\/+/, ' ').replace(/[*_#]+/g, '').trim()
    for (const part of spoken.match(/.+?(?:[.!?]+["”')]*(?=\s|$)|$)/g) ?? []) {
      const words = part.split(/\s+|—|–/).map(plain).filter(Boolean)
      if (!words.length) continue
      out.lines.push({ text: part.trim(), section })
      for (const n of words) out.tokens.push({ n, section, line: out.lines.length - 1 })
    }
  }
  for (const line of text.replace(/\r/g, '').split('\n')) {
    let m = line.match(/^#\s+(.+)/)
    if (m) { out.title ||= m[1].trim(); continue }
    if ((m = line.match(/^#{2,}\s+(.+)/))) {
      const t = m[1].match(/^(\d{1,2}:\d\d(?::\d\d)?)\s*[|–-]?\s*(.*)$/)
      section = out.sections.push({ time: t?.[1] ?? '', name: (t ? t[2] : m[1]).trim() }) - 1
      notes = false
      // The prompter shows the timestamp to say out loud. It has no line of its own, so it's never reported as missing.
      if (t) out.tokens.push({ n: plain(t[1]), section, line: -1 })
      continue
    }
    if (/^\s*Notes:/i.test(line)) { notes = true; continue }
    if ((m = line.match(/^\s*Script:\s*(.*)$/i))) { notes = false; say(m[1]); continue }
    if (!notes) say(line)
  }
  return out
}

/** Script desk opens this page with the script packed after "#script=" (deflated, then base64url). It never reaches a server. */
export async function readLink(hash: string): Promise<string | null> {
  const packed = hash.match(/^#script=([\w-]+)$/)?.[1]
  if (!packed) return null
  const bytes = Uint8Array.from(atob(packed.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text()
}

/** Script desk's backup file holds every script. Turns each one into the text that "Copy as text" gives. */
export function readBackup(json: string): { title: string; text: string }[] {
  const data = JSON.parse(json) as { scripts?: { title?: string; sections?: { t?: string; h?: string; x?: string }[] }[] }
  if (!Array.isArray(data.scripts)) return []
  return data.scripts.map((s) => {
    const title = String(s.title || 'Untitled')
    return { title, text: `# ${title}\n\n${(s.sections ?? []).map((a) => `## ${a.t ? `${a.t} | ` : ''}${a.h || a.t || 'Untitled section'}\nScript:\n${a.x ?? ''}\n`).join('\n')}` }
  })
}
