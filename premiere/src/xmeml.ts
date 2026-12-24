// A tiny XML reader and writer: Premiere's plugin runtime has no DOMParser. Anything not touched is written back exactly as it came.

export type El = { name: string; attrs: string; kids: Node[] }
export type Node = El | string

export const isEl = (n: Node): n is El => typeof n !== 'string'
export const els = (el: El) => el.kids.filter(isEl)
export const child = (el: El | undefined, name: string) => el?.kids.find((k): k is El => isEl(k) && k.name === name)
export const text = (el: El | undefined, name: string) => child(el, name)?.kids.filter((k) => !isEl(k)).join('').trim()
export const attr = (el: El, name: string) => new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(el.attrs)?.slice(1).find((x) => x !== undefined)
export const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const clone = (n: El): El => ({ ...n, kids: n.kids.map((k) => (isEl(k) ? clone(k) : k)) })

/** Changes a value that is there; never adds one. */
export function set(el: El, name: string, value: string | number | bigint) {
  const at = child(el, name)
  if (at) at.kids = [String(value)]
}

export function parse(xml: string): El {
  const root: El = { name: '', attrs: '', kids: [] }
  const open = [root]
  // Comments, CDATA, <?...?> and <!DOCTYPE> are kept as text.
  const tag = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<![^>]*>|<\/([^\s>]+)\s*>|<([^\s/>]+)((?:"[^"]*"|'[^']*'|[^>"'])*?)(\/?)>/g
  let at = 0
  for (let m = tag.exec(xml); m; m = tag.exec(xml)) {
    const here = open[open.length - 1]
    if (m.index > at) here.kids.push(xml.slice(at, m.index))
    at = tag.lastIndex
    if (m[1]) {
      if (here.name !== m[1]) throw new Error(`Premiere's XML is damaged near </${m[1]}>.`)
      open.pop()
    } else if (m[2]) {
      const el: El = { name: m[2], attrs: m[3].trim(), kids: [] }
      here.kids.push(el)
      if (!m[4]) open.push(el)
    } else here.kids.push(m[0])
  }
  if (open.length > 1) throw new Error("Premiere's XML is incomplete.")
  if (at < xml.length) root.kids.push(xml.slice(at))
  return root
}

export function write(root: El): string {
  const out: string[] = []
  const go = (n: Node) => {
    if (!isEl(n)) { out.push(n); return }
    const head = n.attrs ? `${n.name} ${n.attrs}` : n.name
    if (!n.kids.length) { out.push(`<${head}/>`); return }
    out.push(`<${head}>`)
    n.kids.forEach(go)
    out.push(`</${n.name}>`)
  }
  root.kids.forEach(go)
  return out.join('')
}
