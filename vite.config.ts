import { existsSync, readdirSync } from 'node:fs'
import { fileURLToPath, URL } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url))

// pages/index.html is the homepage; every pages/<name>/index.html is served at /<name>/.
const input: Record<string, string> = { home: at('./pages/index.html') }
for (const entry of readdirSync(at('./pages'), { withFileTypes: true })) {
  const html = at(`./pages/${entry.name}/index.html`)
  if (entry.isDirectory() && existsSync(html)) input[entry.name] = html
}

// Runs in every page's <head>, so a dark page never flashes light first.
const setMode = `{let m;try{m=localStorage.getItem('shelf-mode')}catch{}document.documentElement.dataset.mode=m||(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light')}`

export default defineConfig({
  root: at('./pages'),
  publicDir: at('./public'),
  // Relative asset paths, because GitHub Pages serves the site under /<repo>/.
  base: './',
  plugins: [react(), tailwindcss(), { name: 'mode', transformIndexHtml: () => [{ tag: 'script', children: setMode, injectTo: 'head-prepend' }] }],
  resolve: { alias: { '@': at('./src') } },
  server: { fs: { allow: [at('.')] } },
  build: { outDir: at('./dist'), emptyOutDir: true, rollupOptions: { input } },
})
