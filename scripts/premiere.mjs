// Checks the Premiere plugin without Premiere: how it finds pauses, how it cuts a sequence, and the built panel against a stand-in for Premiere.
// "npm run smoke" builds the plugin and runs it.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath, URL } from 'node:url'
import { runnerImport } from 'vite'
import { tones } from './voiceover.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const load = async (name) => (await runnerImport(`${root}premiere/src/${name}.ts`, { root, configFile: false })).module
const { findPauses, usual } = await load('pauses')
const { cutSequence, layout } = await load('cut')
const { parse, write, child, els, text, attr } = await load('xmeml')

const near = (a, b, by = 0.03) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`)
/** Loudness readings from [seconds, decibels] pairs. */
const levels = (...parts) => Float32Array.from(parts.flatMap(([s, db]) => Array(Math.round(s * 100)).fill(db)))

export function checkPauses() {
  const talk = levels([2, -60], [3, -20], [0.5, -60], [3, -20], [2, -60], [3, -20], [4, -60])
  const found = findPauses(talk, usual)
  // The half-second breath stays. Each cut leaves 0.35 s behind.
  assert.equal(found.length, 3)
  near(found[0].s, 0); near(found[0].e, 2 - 0.14)
  near(found[1].s, 8.5 + 0.21); near(found[1].e, 10.5 - 0.14)
  near(found[2].e, 17.5)
  assert.equal(findPauses(talk, { ...usual, ends: false }).length, 1)
  assert.equal(findPauses(talk, { ...usual, shortest: 0.4 }).length, 4)
  assert.equal(findPauses(levels([5, -90]), usual).length, 0)
  // Empty timeline is silent, and mustn't stop pauses in a noisy recording being found.
  const gap = findPauses(levels([4, -20], [2, -52], [4, -20], [30, -90], [4, -20], [2, -52], [4, -20]), usual)
  assert.equal(gap.length, 3)
  // A quieter guest is still speech.
  assert.equal(findPauses(levels([4, -18], [4, -34], [4, -18], [2, -60], [4, -34]), usual).length, 1)
}

const TICKS = 254016000000
const F = 30
/** One clip, the way Premiere writes it. */
const clip = (id, kind, track, [start, end, a, b], { file = '<file id="file-1"/>', links = [], extra = '' } = {}) => `
<clipitem id="${id}" premiereChannelType="mono"><masterclipid>masterclip-1</masterclipid><name>Cam &amp; mic</name><enabled>TRUE</enabled><duration>9000</duration><rate><timebase>${F}</timebase><ntsc>FALSE</ntsc></rate>
<start>${start}</start><end>${end}</end><in>${a}</in><out>${b}</out><pproTicksIn>${(BigInt(a) * BigInt(TICKS)) / BigInt(F)}</pproTicksIn><pproTicksOut>${(BigInt(b) * BigInt(TICKS)) / BigInt(F)}</pproTicksOut>${file}${extra}
${links.map(([ref, type, t]) => `<link><linkclipref>${ref}</linkclipref><mediatype>${type}</mediatype><trackindex>${t}</trackindex><clipindex>1</clipindex></link>`).join('')}</clipitem>`
const FILE = '<file id="file-1"><name>ep 1.mov</name><pathurl>file://localhost/ep%201.mov</pathurl><media><video/><audio/></media></file>'
const wrap = (video, audio, more = '') => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE xmeml>
<xmeml version="4"><sequence id="sequence-1" MZ.WorkOutPoint="123" explodedTracks="true"><uuid>abc</uuid><duration>900</duration><rate><timebase>${F}</timebase><ntsc>FALSE</ntsc></rate><name>Ep 1</name>
<media><video><format><samplecharacteristics><width>1920</width></samplecharacteristics></format>${video.map((t) => `<track>${t}<enabled>TRUE</enabled><locked>FALSE</locked></track>`).join('')}</video>
<audio><numOutputChannels>2</numOutputChannels>${audio.map((t) => `<track>${t}<enabled>TRUE</enabled><outputchannelindex>1</outputchannelindex></track>`).join('')}</audio></media>${more}</sequence></xmeml>`

const LINKS = [['clipitem-1', 'video', 1], ['clipitem-2', 'audio', 1]]
/** Thirty seconds of one camera with its sound. */
export const simple = () => wrap([clip('clipitem-1', 'video', 1, [0, 900, 300, 1200], { file: FILE, links: LINKS })], [clip('clipitem-2', 'audio', 1, [0, 900, 300, 1200], { links: LINKS })],
  '<marker><name>Topic</name><in>600</in><out>-1</out></marker><marker><name>Cut away</name><in>330</in><out>-1</out></marker>')

export function read(xml) {
  const seq = child(child(parse(xml), 'xmeml'), 'sequence')
  const tracks = (kind) => els(child(child(seq, 'media'), kind)).filter((t) => t.name === 'track').map((t) => els(t).filter((c) => /item$/.test(c.name)))
  return { seq, video: tracks('video'), audio: tracks('audio') }
}
const spots = (list) => list.map((c) => ['start', 'end', 'in', 'out'].map((k) => Number(text(c, k))))

export function checkCuts() {
  const xml = simple()
  assert.equal(write(parse(xml)), xml, 'untouched XML is written back exactly')

  const { xml: out, before, after } = cutSequence(xml, [{ s: 10, e: 12 }, { s: 20, e: 21 }], 'Ep 1 <tight> & more')
  const { seq, video, audio } = read(out)
  near(before, 30, 0); near(after, 27, 0)
  const want = [[0, 300, 300, 600], [300, 540, 660, 900], [540, 810, 930, 1200]]
  assert.deepEqual(spots(video[0]), want)
  assert.deepEqual(spots(audio[0]), want)
  assert.equal(text(seq, 'duration'), '810')
  assert.equal(text(seq, 'name'), 'Ep 1 &lt;tight&gt; &amp; more')
  assert.equal(text(seq, 'uuid'), undefined)
  assert.ok(!seq.attrs.includes('MZ.WorkOutPoint') && seq.attrs.includes('explodedTracks'))
  // The exact in and out points agree with the frame ones.
  for (const c of [...video[0], ...audio[0]]) for (const [k, t] of [['in', 'pproTicksIn'], ['out', 'pproTicksOut']]) assert.equal(BigInt(text(c, t)), (BigInt(text(c, k)) * BigInt(TICKS)) / BigInt(F))
  // Each piece of video is linked to the sound that goes with it, and every id is used once.
  const all = [...video[0], ...audio[0]]
  assert.equal(new Set(all.map((c) => attr(c, 'id'))).size, 6)
  video[0].forEach((c, i) => assert.deepEqual(els(c).filter((k) => k.name === 'link').map((l) => [text(l, 'linkclipref'), text(l, 'clipindex')]),
    [[attr(c, 'id'), String(i + 1)], [attr(audio[0][i], 'id'), String(i + 1)]]))
  // The media is described once, at its first use.
  assert.equal(out.match(/<pathurl>/g).length, 1)
  assert.ok(out.indexOf('<pathurl>') < out.indexOf('<file id="file-1"/>'))
  // Markers follow the words. One inside a pause lands on the cut.
  assert.deepEqual(els(seq).filter((k) => k.name === 'marker').map((m) => text(m, 'in')), ['540', '300'])
  assert.equal(cutSequence(xml, [], 'x').after, 30)
  assert.notEqual(layout(xml), layout(out))

  // The clip that describes the media can be cut away whole. Clips after an empty stretch close up.
  const first = read(cutSequence(wrap([clip('clipitem-1', 'video', 1, [0, 30, 0, 30], { file: FILE }) + clip('clipitem-3', 'video', 1, [90, 300, 90, 300])], []), [{ s: 0, e: 3 }], 'x').xml)
  assert.deepEqual(spots(first.video[0]), [[0, 210, 90, 300]])
  assert.ok(text(child(first.video[0][0], 'file'), 'pathurl'))

  // Double speed: the media moves two frames for each one on the timeline.
  assert.deepEqual(spots(read(cutSequence(wrap([clip('clipitem-1', 'video', 1, [0, 300, 0, 600], { file: FILE })], []), [{ s: 2, e: 4 }], 'x').xml).video[0]), [[0, 60, 0, 120], [60, 240, 240, 600]])

  // A transition away from any pause survives. One that a pause touches becomes a plain cut.
  const fade = '<transitionitem><start>285</start><end>315</end><alignment>center</alignment></transitionitem>'
  const faded = wrap([clip('clipitem-1', 'video', 1, [0, -1, 0, 315], { file: FILE }) + fade + clip('clipitem-3', 'video', 1, [-1, 900, 1000, 1615])], [])
  assert.deepEqual(spots(read(cutSequence(faded, [{ s: 2, e: 3 }], 'x').xml).video[0]).map((x) => x.slice(0, 2)), [[0, 60], [60, -1], [255, 285], [-1, 870]])
  const broken = spots(read(cutSequence(faded, [{ s: 9.6, e: 9.8 }], 'x').xml).video[0])
  assert.deepEqual(broken, [[0, 288, 0, 288], [288, 294, 294, 300], [294, 894, 1015, 1615]])

  // Nested sequences are used whole; only this sequence is cut.
  const nest = `<sequence id="sequence-2"><rate><timebase>${F}</timebase><ntsc>FALSE</ntsc></rate><name>Cams</name><media><video><track>${clip('clipitem-9', 'video', 1, [0, 900, 0, 900], { file: FILE })}</track></video></media></sequence>`
  const nested = cutSequence(wrap([clip('clipitem-1', 'video', 1, [0, 900, 0, 900], { file: nest })], []), [{ s: 1, e: 2 }], 'x').xml
  const outer = read(nested).video[0]
  assert.deepEqual(spots(outer), [[0, 30, 0, 30], [30, 870, 60, 900]])
  assert.equal(text(child(outer[0], 'sequence'), 'name'), 'Cams')
  assert.equal(els(child(outer[1], 'sequence')).length, 0)
  assert.ok(!outer.some((c) => attr(c, 'id') === 'clipitem-9'))

  // 29.97: cuts land on whole frames and never take more than asked.
  const ntsc = cutSequence(simple().replaceAll('<ntsc>FALSE', '<ntsc>TRUE'), [{ s: 10, e: 12 }], 'x')
  assert.ok(ntsc.before - ntsc.after <= 2 && ntsc.before - ntsc.after > 1.9)

  // Two hours, two cameras, three microphones and 1,500 pauses, with nothing lost or out of step.
  const long = [0, 216000, 0, 216000]
  const big = wrap([clip('clipitem-1', 'video', 1, long, { file: FILE }), clip('clipitem-2', 'video', 2, long)], [3, 4, 5].map((n) => clip(`clipitem-${n}`, 'audio', n - 2, long)))
  const began = Date.now()
  const done = cutSequence(big, Array.from({ length: 1500 }, (_, i) => ({ s: i * 4.7 + 2.013, e: i * 4.7 + 3.1 })), 'x')
  assert.ok(Date.now() - began < 5000, `took ${Date.now() - began} ms`)
  const r = read(done.xml)
  const same = spots(r.video[0])
  assert.equal(same.length, 1501)
  for (const t of [...r.video, ...r.audio]) assert.deepEqual(spots(t), same)
  same.forEach(([s, e, a, b], i) => { assert.equal(e - s, b - a); if (i) assert.equal(s, same[i - 1][1]) })
  assert.equal(same.at(-1)[1], Math.round(done.after * F))
}

/** Opens the built panel with a stand-in for Premiere that keeps its files in memory, and does the whole job. */
export async function checkPanel(browser) {
  const folder = `${root}dist-premiere/plugin/`
  const page = await browser.newPage({ viewport: { width: 340, height: 640 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('http://panel.test/**', async (route) => {
    const name = new URL(route.request().url()).pathname.slice(1)
    await route.fulfill({ body: await readFile(folder + name), contentType: { html: 'text/html', css: 'text/css', js: 'text/javascript' }[name.split('.').pop()] })
  })
  // Talking for 3 s, quiet for 2, and so on for 30 s. From 18 to 25 s it is one long quiet stretch.
  const on = Array.from({ length: 60 }, (_, i) => (i >= 40 && i < 48 ? false : i % 10 < 6))
  await page.addInitScript(({ xml, wav }) => {
    const enc = new TextEncoder()
    const bytes = Uint8Array.from(atob(wav), (c) => c.charCodeAt(0))
    const app = '/Applications/Adobe Premiere 2027/Adobe Premiere 2027.app'
    const preset = `${app}/Contents/MediaIO/systempresets/3F3F3F3F_57415645/WAV 48 kHz 16-bit.epr`
    const files = new Map([[preset, enc.encode('x')], [preset.replace('48 kHz 16', '96 kHz 24'), enc.encode('x')]])
    const seq = (name, id) => ({ name, guid: { toString: () => id }, getEndTime: async () => ({ seconds: 30 }), getCaptionTrackCount: async () => 0, setPlayerPosition: async (t) => { fake.playhead = t.seconds } })
    const fake = (window.fake = { files, preset, xml, sequences: [seq('Ep 1', 'one')], used: null, imported: null, active: null, playhead: 0, refuse: false })
    fake.active = fake.sequences[0]
    const project = {
      getActiveSequence: async () => fake.active,
      getSequences: async () => [...fake.sequences],
      importFiles: async ([path]) => {
        if (fake.refuse) return false
        fake.imported = new TextDecoder().decode(files.get(path))
        fake.sequences.push(seq('Ep 1 (pauses cut)', 'two'))
        return true
      },
      openSequence: async () => true,
      setActiveSequence: async (s) => { fake.active = s; return true },
    }
    const missing = () => { throw new Error('ENOENT') }
    const mods = {
      premierepro: {
        Project: { getActiveProject: async () => project },
        Constants: { ExportType: { IMMEDIATELY: 2 } },
        TickTime: { createWithSeconds: (seconds) => ({ seconds }) },
        ProjectConverter: { exportAsFinalCutProXML: async (_, path) => { files.set(path, enc.encode(fake.xml)); return true } },
        // Answers straight away and writes the file in two goes, the awkward case.
        EncoderManager: { getManager: () => ({ exportSequence: async (_, type, path, used) => {
          fake.used = used
          files.set(path, bytes.slice(0, 100000))
          setTimeout(() => files.set(path, bytes), 700)
          return true
        } }) },
      },
      uxp: { host: { applicationPath: app, version: '27.0.0' }, storage: { localFileSystem: { getTemporaryFolder: async () => ({ nativePath: '/tmp/panel' }), getDataFolder: async () => ({ nativePath: '/data' }) } } },
      fs: {
        lstat: async (p) => ({ size: (files.get(p) ?? missing()).length }),
        readdir: async (dir) => {
          const names = new Set([...files.keys()].filter((f) => f.startsWith(`${dir}/`)).map((f) => f.slice(dir.length + 1).split('/')[0]))
          return names.size ? [...names] : missing()
        },
        open: async (p) => p,
        close: async () => 0,
        read: async (p, buffer, offset, length, position) => {
          const part = files.get(p).subarray(position, position + Math.min(length, 65536))
          new Uint8Array(buffer).set(part, offset)
          return { bytesRead: part.length, buffer }
        },
        readFile: async (p) => new TextDecoder().decode(files.get(p)),
        writeFile: async (p, s) => { files.set(p, enc.encode(s)) },
        unlink: async (p) => { files.delete(p) },
      },
    }
    window.require = (name) => mods[name] ?? missing()
  }, { xml: simple(), wav: tones(on, 8000, 16, 2).toString('base64') })

  try {
    await page.goto('http://panel.test/index.html')
    const button = (name) => page.getByRole('button', { name, exact: true })
    const status = page.locator('#status')
    const says = async (what) => { await page.waitForFunction((t) => document.getElementById('status').textContent.includes(t), what, { timeout: 15000 }) }
    await page.waitForFunction(() => document.getElementById('sequence').textContent === 'Ep 1')
    assert.ok(await button('Make the cuts').isDisabled())
    await button('Find pauses').click()
    await page.locator('.row').first().waitFor({ timeout: 15000 })
    assert.equal(await page.evaluate(() => fake.used === fake.preset), true)
    assert.equal(await page.locator('.row').count(), 5)
    assert.match(await page.locator('#summary').textContent(), /^5 pauses to cut\. 0:30 becomes 0:17\.$/)
    await page.screenshot({ path: `${root}test-results/premiere.png` })
    await page.locator('.go').nth(1).click()
    near(await page.evaluate(() => fake.playhead), 7.2, 0.1)

    // An unticked pause stays, even after the sliders move.
    await page.locator('.row input').nth(1).uncheck()
    assert.match(await page.locator('#summary').textContent(), /^4 pauses/)
    await page.locator('#leave').fill('0.5')
    await page.waitForTimeout(250)
    assert.match(await page.locator('#summary').textContent(), /^4 pauses/)

    // Edits made since listening would put the cuts in the wrong place, so it stops.
    await page.evaluate(() => { fake.was = fake.xml; fake.xml = fake.xml.replaceAll('<end>900</end>', '<end>890</end>') })
    await button('Make the cuts').click()
    await says('has changed')
    await page.evaluate(() => { fake.xml = fake.was })
    await button('Make the cuts').click()
    await says('Done.')
    const made = read(await page.evaluate(() => fake.imported))
    // Four of the five pauses went, and the last one was the end, so four pieces are left.
    assert.equal(made.video[0].length, 4)
    assert.deepEqual(spots(made.video[0]), spots(made.audio[0]))
    assert.equal(await page.locator('#sequence').textContent(), 'Ep 1 (pauses cut)')
    // The exported audio is gone. Only the preset files and the last result are left.
    assert.deepEqual(await page.evaluate(() => [...fake.files.keys()].filter((f) => !f.endsWith('.epr'))), ['/data/pause-cutter-result.xml'])

    // If Premiere won't import it, it says where the file is.
    await page.evaluate(() => { fake.refuse = true })
    await button('Make the cuts').click()
    await says('/data/pause-cutter-result.xml')
    // No preset: the other ways in appear.
    await page.evaluate(() => { for (const f of [...fake.files.keys()]) if (f.endsWith('.epr')) fake.files.delete(f) })
    await button('Find pauses').click()
    await says('WAV export preset')
    assert.ok(await button('Use my own WAV').isVisible())
    assert.ok((await status.getAttribute('class')).includes('bad'))
    assert.deepEqual(errors, [])
  } finally {
    await page.close()
  }
}
