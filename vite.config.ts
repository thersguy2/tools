import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath, URL } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url))

// pages/index.html is the homepage; every pages/<name>/index.html is served at /<name>/.
const input: Record<string, string> = { home: at('./pages/index.html') }
for (const entry of readdirSync(at('./pages'), { withFileTypes: true })) {
  const html = at(`./pages/${entry.name}/index.html`)
  if (entry.isDirectory() && existsSync(html)) input[entry.name] = html
}

// Runs in every page's <head>, so a dark page never flashes light first.
const setMode = `{let m;try{m=localStorage.getItem('shelf-mode')}catch{}document.documentElement.dataset.mode=m||(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light')}`

// The voiceover trimmer's speech engine is over 25 MB, so nobody downloads it just by installing the action bar builder.
const HEAVY = /^(ort-wasm|worker)-/

// Writes dist/sw.js: src/sw.js plus the list of files to keep for offline use. A changed file makes a new version.
const offline: Plugin = {
  name: 'offline',
  apply: 'build',
  closeBundle() {
    const dist = at('./dist/')
    const files = readdirSync(dist, { recursive: true, withFileTypes: true })
      .filter((f) => f.isFile() && f.name !== 'sw.js' && !f.name.startsWith('.') && !HEAVY.test(f.name))
      .map((f) => `${f.parentPath}/${f.name}`.replaceAll('\\', '/').slice(dist.length).replace(/^\/+/, '')).sort()
    const hash = createHash('sha256').update(readFileSync(at('./src/sw.js')))
    const fonts = new Set<string>()
    for (const file of files) {
      const data = readFileSync(dist + file)
      hash.update(file).update(data)
      if (file.endsWith('.html')) for (const [, url] of data.toString().matchAll(/href="(https:\/\/fonts\.googleapis\.com[^"]+)"/g)) fonts.add(url.replaceAll('&amp;', '&'))
    }
    const list = files.map((file) => `./${file.replace(/(^|\/)index\.html$/, '$1')}`)
    const values = { VERSION: hash.digest('hex').slice(0, 12), FILES: list, FONTS: [...fonts] }
    writeFileSync(`${dist}sw.js`, Object.entries(values).map(([k, v]) => `const ${k} = ${JSON.stringify(v)}\n`).join('') + readFileSync(at('./src/sw.js'), 'utf8'))
  },
}

export default defineConfig({
  root: at('./pages'),
  publicDir: at('./public'),
  // Relative asset paths, because GitHub Pages serves the site under /<repo>/.
  base: './',
  plugins: [react(), tailwindcss(), { name: 'mode', transformIndexHtml: () => [{ tag: 'script', children: setMode, injectTo: 'head-prepend' }] }, offline],
  resolve: { alias: { '@': at('./src') } },
  server: { fs: { allow: [at('.')] } },
  worker: { format: 'es' },
  build: { outDir: at('./dist'), emptyOutDir: true, rollupOptions: { input } },
})
