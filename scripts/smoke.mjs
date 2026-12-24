// Opens the built site in a real browser and walks through the main jobs. Run "npm run build" first.
import assert from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
import { deflateRawSync } from 'node:zlib'
import { chromium } from 'playwright'
import { preview } from 'vite'
import { checkCuts, checkPanel, checkPauses } from './premiere.mjs'
import { checkAudio, checkTakes, say, tones } from './voiceover.mjs'

checkTakes()
await checkAudio()
checkPauses()
checkCuts()

const server = await preview({ preview: { port: 4173, strictPort: true } })
const site = 'http://localhost:4173/'
// CHROMIUM can name a browser that is already installed, instead of Playwright's own download.
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined })
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
await mkdir('test-results', { recursive: true })
const shot = (name) => page.screenshot({ path: `test-results/${name}.png`, fullPage: true })

try {
  const png = async (name, width, height = width) => ({
    name, mimeType: 'image/png',
    buffer: Buffer.from(await page.evaluate(([w, h]) => {
      const c = Object.assign(document.createElement('canvas'), { width: w, height: h })
      const x = c.getContext('2d')
      x.fillStyle = '#30a0e0'
      x.fillRect(0, 0, w, h)
      return c.toDataURL('image/png').split(',')[1]
    }, [width, height]), 'base64'),
  })
  const slot = (n) => page.locator(`[data-slot-index="${n - 1}"]`).getAttribute('aria-label')
  const choose = (name, files) => page.locator(`[data-file="${name}"]`).setInputFiles(files)

  // Homepage: private links stay hidden until #mine.
  await page.goto(site)
  assert.equal(await page.locator('main a').count(), 1)
  await shot('home')
  await page.goto(`${site}#mine`)
  await page.locator('main a').nth(2).waitFor()
  assert.equal(await page.locator('main a').count(), 3)
  await page.locator('main a').first().hover()
  await page.waitForTimeout(400)
  await shot('home-mine-hover')
  await page.locator('main a').first().click()
  await page.getByRole('heading', { name: 'Action bar builder' }).waitFor()

  // Dark mode is remembered on every page.
  const mode = () => page.evaluate(() => document.documentElement.dataset.mode)
  assert.equal(await mode(), 'light')
  await page.getByRole('button', { name: 'Dark mode' }).click()
  await page.getByRole('link', { name: 'All tools' }).click()
  await page.getByRole('button', { name: 'Light mode' }).waitFor()
  assert.equal(await mode(), 'dark')
  await shot('home-dark')
  await page.getByRole('button', { name: 'Light mode' }).click()
  await page.locator('main a').first().click()
  await page.getByRole('heading', { name: 'Action bar builder' }).waitFor()
  assert.equal(await mode(), 'light')

  // Work saved by the first version of the builder still loads.
  const old = await png('x', 64)
  await page.evaluate((src) => new Promise((resolve) => {
    const open = indexedDB.open('action-bar-builder', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('s')
    open.onsuccess = () => {
      const slots = Array.from({ length: 70 }, () => ({ i: '', k: '', z: 100 }))
      slots[0] = { i: 'iold1', k: 'Q', z: 100 }
      slots[1] = { i: '*26', k: '', z: 100 }
      const st = { v: 2, bars: 1, layout: 14, frame: 'plum', col: 'red', revo: true, bar: { id: '' }, gap: 10, round: 12, keys: true, smooth: true, size: 128, shelf: ['iold1'], slots }
      const write = open.result.transaction('s', 'readwrite')
      write.objectStore('s').put(JSON.stringify({ st, icons: { iold1: { name: 'Soul Sap', src } } }), 'now')
      write.oncomplete = () => { open.result.close(); resolve() }
    }
  }), `data:image/png;base64,${old.buffer.toString('base64')}`)
  await page.reload()
  await page.locator('[data-slot-index="0"][aria-label*="Soul Sap"]').waitFor()
  assert.match(await slot(2), /Conjure Phantom Guardian/)
  assert.ok(await page.getByLabel('Revolution').isChecked())
  assert.equal(await page.locator('#key').inputValue(), 'Q')
  await shot('builder-old-save')

  // A new picture for an ability replaces its tile on the bar, and undo reverses it.
  await choose('icons', [await png('30px-Conjure_Phantom_Guardian_icon.png', 90), await png('Soul_Sap.png', 80)])
  await page.getByText('Added 2 icons, 2 matched to abilities.').waitFor()
  assert.match(await slot(2), /Conjure Phantom Guardian/)
  assert.ok(await page.getByRole('button', { name: 'Place Soul Sap' }).first().isVisible())
  await page.locator('[data-slot-index="2"]').click()
  await page.getByRole('button', { name: 'Place Living Death' }).click()
  assert.match(await slot(3), /Living Death/)
  await page.getByRole('button', { name: 'Undo' }).click()
  assert.match(await slot(3), /empty/)
  await page.getByRole('button', { name: 'Redo' }).click()
  await page.locator('[data-slot-index="2"]').dragTo(page.locator('[data-slot-index="5"]'))
  assert.match(await slot(6), /Living Death/)

  // The last category opens and its abilities can be placed.
  await page.getByRole('button', { name: /^Constitution/ }).click()
  await page.locator('[data-slot-index="3"]').click()
  await page.getByRole('button', { name: 'Place Onslaught' }).click()
  assert.match(await slot(4), /Onslaught/)

  // Every ability has a picture on this site, and none come from anywhere else.
  for (const name of ['Melee', 'Ranged', 'Magic', 'Defensive']) await page.getByRole('button', { name: new RegExp(`^${name}`) }).click()
  const pictures = await page.evaluate(async () => {
    const all = [...document.querySelectorAll('main img')].map((i) => i.src).filter((src) => !src.startsWith('data:'))
    const ok = await Promise.all(all.map(async (src) => (await fetch(src)).headers.get('content-type') === 'image/png'))
    return { count: new Set(all).size, bad: all.filter((src, n) => !ok[n] || !src.startsWith(`${location.origin}/images/`)) }
  })
  assert.deepEqual(pictures, { count: 135, bad: [] })

  // Bar image, sizes and layout controls.
  await page.getByRole('combobox', { name: 'Frame' }).click()
  await page.getByRole('option', { name: 'My own bar image' }).click()
  await choose('bar', await png('bar.png', 1288, 95))
  await page.getByText('First slot, left').waitFor()
  await page.getByRole('combobox', { name: 'Slot size' }).click()
  await page.getByRole('option', { name: '256 px' }).click()
  await page.getByText('4227 × 312 px').waitFor()

  // Layout file, then PNG and project downloads.
  await choose('project', { name: 'layout.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ layout: [{ key: 'W', ability: 'Soul Sap' }, { ability: 'Necromancy basic attack' }] })) })
  await page.locator('[data-slot-index="1"][aria-label*="Basic Attack (Necromancy)"]').waitFor()
  assert.match(await slot(1), /Soul Sap/)
  assert.match(await slot(6), /empty/)
  const save = async (button) => {
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: button }).click()])
    return { name: download.suggestedFilename(), data: await readFile(await download.path()) }
  }
  const image = await save('Export bar PNG')
  assert.equal(image.name, 'action-bar-256px.png')
  assert.deepEqual([image.data.readUInt32BE(16), image.data.readUInt32BE(20)], [4227, 312])
  const project = await save('Save project file')
  assert.ok(Object.keys(JSON.parse(project.data).icons).length >= 3)

  // It survives a reload, clears, and reopens from the project file.
  await page.waitForTimeout(500)
  await page.reload()
  await page.locator('[data-slot-index="0"][aria-label*="Soul Sap"]').waitFor()
  await page.getByRole('button', { name: 'Clear bar' }).click()
  assert.match(await slot(1), /empty/)
  await choose('project', { name: project.name, mimeType: 'application/json', buffer: project.data })
  await page.locator('[data-slot-index="0"][aria-label*="Soul Sap"]').waitFor()
  await shot('builder')

  // Voiceover trimmer: gaps go as soon as a recording opens, and the export is a shorter WAV.
  await page.goto(`${site}voiceover-trimmer/`)
  await shot('voiceover-empty')
  const recording = { name: 'Ep 4.wav', mimeType: 'audio/wav', buffer: tones([false, false, true, true, false, false, false, false, true, false, false, true, true, false], 44100, 24) }
  await choose('audio', recording)
  await page.getByText('0:07 down to 0:04').waitFor()
  const cut = await save('Finished WAV')
  assert.equal(cut.name, 'Ep 4 trimmed.wav')
  assert.ok(cut.data.length < recording.buffer.length * 0.7)
  await page.getByRole('button', { name: 'Play the result' }).click()
  await page.getByRole('button', { name: 'Stop' }).waitFor()
  await page.getByRole('button', { name: 'Play the result' }).waitFor({ timeout: 10000 })

  // A finished transcript is remembered for the same recording, and every cut can be changed back.
  await page.evaluate(([key, phrases]) => new Promise((resolve) => {
    const open = indexedDB.open('voiceover-trimmer', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('s')
    open.onsuccess = () => {
      const write = open.result.transaction('s', 'readwrite')
      const pieces = phrases.map((p, i) => ({ ...p, cut: i === 0, reason: i ? undefined : 'retake', check: i === 2 ? 'off' : undefined, section: -1 }))
      write.objectStore('s').put({ v: 1, at: 1, script: '# Ep 4\n\n## 4:10 | Mining\nScript:\nThe Heralds of Crimson quest. A line never said.', phrases, pieces, missing: [], pause: 0.4, quiet: 0 }, key)
      write.oncomplete = () => { open.result.close(); resolve() }
    }
  }), [`Ep 4.wav|${recording.buffer.length}`, say('The Heralds of', 'The Heralds of Crimson quest.', 'Something else').map((p) => ({ ...p }))])
  await page.reload()
  await choose('audio', recording)
  const parts = page.locator('[data-piece]')
  await parts.nth(2).waitFor()
  assert.equal(await page.locator('[data-piece][data-cut=true]').count(), 1)
  await page.getByRole('switch', { name: 'Keep The Heralds of', exact: true }).click()
  assert.equal(await page.locator('[data-piece][data-cut=true]').count(), 0)
  await page.getByRole('button', { name: 'Undo' }).click()
  assert.equal(await page.locator('[data-piece][data-cut=true]').count(), 1)
  await parts.nth(1).getByRole('button', { name: 'Crimson', exact: true }).click()
  assert.equal(await parts.count(), 4)
  await page.getByRole('button', { name: 'Suggest cuts again' }).click()
  await page.getByText('A line never said.', { exact: true }).waitFor()
  assert.equal(await parts.count(), 3)
  const session = await save('Audition session (XML)')
  assert.equal(session.name, 'Ep 4 for Audition.xml')
  assert.equal(await page.evaluate((x) => new DOMParser().parseFromString(x, 'application/xml').querySelectorAll('clipitem').length, session.data.toString()), 2)
  await page.waitForTimeout(4500)
  await shot('voiceover')
  await page.getByRole('button', { name: 'Dark mode' }).click()
  await shot('voiceover-dark')
  await page.getByRole('button', { name: 'Light mode' }).click()

  // Script desk hands a script over in the link, which then leaves the address bar.
  const packed = deflateRawSync('# Ep 5 “café”\n\n## 4:10 | Mining\nScript:\nHello there.\n').toString('base64url')
  await page.goto('about:blank')
  await page.goto(`${site}voiceover-trimmer/#script=${packed}`)
  await page.locator('main').getByText('Script ready: Ep 5 “café”').waitFor()
  assert.equal(new URL(page.url()).hash, '')
  await choose('audio', recording)
  await parts.first().waitFor()
  assert.match(await page.locator('#script').inputValue(), /Hello there/)

  // Nothing pushes a phone screen sideways.
  await page.setViewportSize({ width: 360, height: 740 })
  for (const path of ['', 'action-bar-builder/', 'voiceover-trimmer/']) {
    await page.goto(site + path)
    await page.waitForTimeout(500)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `/${path} is too wide for a phone`)
  }
  await choose('audio', recording)
  await parts.first().waitFor()
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'The voiceover trimmer is too wide for a phone')
  await shot('voiceover-phone')

  // It can be installed as an app, and then opens without the internet.
  await page.goto(`${site}action-bar-builder/`)
  const app = await page.evaluate(async () => {
    const link = document.querySelector('link[rel=manifest]').href
    const manifest = await (await fetch(link)).json()
    const icons = await Promise.all(manifest.icons.map(async (icon) => (await fetch(new URL(icon.src, link))).headers.get('content-type')))
    await navigator.serviceWorker.ready
    return { start: new URL(manifest.start_url, link).href, scope: new URL(manifest.scope, link).href, icons }
  })
  assert.deepEqual(app, { start: `${site}action-bar-builder/`, scope: site, icons: Array(3).fill('image/png') })
  await page.waitForFunction(() => navigator.serviceWorker.controller)
  await page.context().setOffline(true)
  await page.reload()
  await page.getByRole('button', { name: 'Place Soul Sap', exact: true }).waitFor()
  await page.waitForFunction(() => { const i = document.querySelector('main img'); return i?.complete && i.naturalWidth > 0 })
  await page.getByRole('link', { name: 'All tools' }).click()
  await page.getByRole('heading', { name: 'Tool shelf' }).waitFor()
  await page.context().setOffline(false)
  assert.deepEqual(errors, [])

  // The Premiere plugin.
  await checkPanel(browser)
  console.log('Smoke test passed')
} catch (e) {
  await shot('failure').catch(() => {})
  console.error('Page errors:', errors)
  throw e
} finally {
  await browser.close()
  await server.close()
}
