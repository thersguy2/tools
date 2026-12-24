import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath, URL } from 'node:url'
import { crc32, deflateRawSync } from 'node:zlib'
import { defineConfig, type Plugin } from 'vite'

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url))
const out = at('../dist-premiere/')

/** A .ccx, the file Creative Cloud installs, is an ordinary zip with manifest.json at the top. */
function zip(folder: string) {
  const parts: Buffer[] = []
  const index: Buffer[] = []
  let offset = 0
  const files = readdirSync(folder, { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && !f.name.startsWith('.'))
    .map((f) => `${f.parentPath}/${f.name}`.replaceAll('\\', '/').slice(folder.length).replace(/^\/+/, '')).sort()
  for (const file of files) {
    const data = readFileSync(folder + file)
    const packed = deflateRawSync(data)
    const name = Buffer.from(file)
    const info = Buffer.alloc(26)
    info.writeUInt16LE(20, 0)
    info.writeUInt16LE(8, 4)
    info.writeUInt16LE(0x21, 8) // 1 January 1980, so the same files always make the same package.
    info.writeUInt32LE(crc32(data), 10)
    info.writeUInt32LE(packed.length, 14)
    info.writeUInt32LE(data.length, 18)
    info.writeUInt16LE(name.length, 22)
    const tail = Buffer.alloc(14)
    tail.writeUInt32LE(offset, 10)
    parts.push(Buffer.from('PK\x03\x04'), info, name, packed)
    index.push(Buffer.from('PK\x01\x02'), Buffer.from([20, 0]), info, tail, name)
    offset += 30 + name.length + packed.length
  }
  const list = Buffer.concat(index)
  const end = Buffer.alloc(22)
  end.write('PK\x05\x06')
  end.writeUInt16LE(files.length, 8)
  end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(list.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...parts, list, end])
}

const pack: Plugin = {
  name: 'ccx',
  closeBundle() {
    mkdirSync(out, { recursive: true })
    writeFileSync(`${out}pause-cutter.ccx`, zip(`${out}plugin/`))
  },
}

export default defineConfig({
  root: at('.'),
  publicDir: at('./public'),
  plugins: [pack],
  build: {
    outDir: `${out}plugin`,
    emptyOutDir: true,
    minify: false,
    target: 'es2022',
    lib: { entry: at('./src/main.ts'), formats: ['cjs'], fileName: () => 'index.js' },
    rollupOptions: { external: ['premierepro', 'uxp', 'fs'] },
  },
})
