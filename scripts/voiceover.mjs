// Checks how the voiceover trimmer picks takes and cuts audio, without a browser or the speech model.
import assert from 'node:assert/strict'
import { fileURLToPath, URL } from 'node:url'
import { runnerImport } from 'vite'

const root = fileURLToPath(new URL('..', import.meta.url))
const load = async (name) => (await runnerImport(`${root}src/voiceover/${name}.ts`, { root, configFile: false })).module
const { findTakes, rejoin, keptRanges, sectionMarkers, lengthOf } = await load('takes')
const { readScript, readBackup } = await load('script')
const { findSpeech, measure } = await load('speech')
const { buildWav, parseWav, readFrames } = await load('wav')
const { sessionXml } = await load('xml')

/** Phrases said one after another, half a second apart, three words a second. */
export function say(...lines) {
  let at = 1
  return lines.map((line) => {
    const words = line.split(' ').filter(Boolean).map((t, i) => ({ t, s: at + i / 3, e: at + (i + 0.9) / 3 }))
    const p = { s: at, e: words.at(-1)?.e ?? at + 0.3, words }
    at = p.e + 0.5
    return p
  })
}
const level = new Float32Array(100000).fill(-20)
const kept = (r) => r.pieces.filter((p) => !p.cut).map((p) => p.words.map((w) => w.t).join(' '))
const run = (script, ...lines) => findTakes(say(...lines), level, script ? readScript(script) : null)

const SCRIPT = `# Ep 4

## Intro
Notes: do not say this
Script:
I made a brand new main account. Welcome back to the series.

## 4:10 | Mining
Script:
The Heralds of Crimson quest requires 65 mining, which is quite a hefty requirement. [show quest] There's a website called Star Find.
`

export function checkTakes() {
  const s = readScript(SCRIPT)
  assert.deepEqual(s.sections, [{ time: '', name: 'Intro' }, { time: '4:10', name: 'Mining' }])
  assert.equal(s.lines.length, 4)
  assert.ok(!s.tokens.some((t) => ['notes', 'show'].includes(t.n)))
  assert.equal(readScript(readBackup(JSON.stringify({ scripts: [{ title: 'A', sections: [{ t: '4:10', h: 'Mining', x: 'Hello there.' }] }] }))[0].text).tokens.map((t) => t.n).join(' '), '410 hello there')

  // A clean read is left alone.
  const clean = ['I made a brand new main account.', 'Welcome back to the series.', '4:10.', 'The Heralds of Crimson quest requires 65 mining,', 'which is quite a hefty requirement.', "There's a website called Star Find."]
  assert.deepEqual(kept(run(SCRIPT, ...clean)), clean)
  assert.deepEqual(run(SCRIPT, ...clean).missing, [])

  // Whole retakes, an abandoned start, a remark, and misheard names.
  const r = run(SCRIPT,
    'I made a brand new', 'I made a brand new main account.', 'Welcome back to the serious', 'ugh', 'let me try that again', 'Welcome back to the series.', '4:10.',
    'The Heralds of Crimson quest requires 65 mining,', 'which is quite a', 'The Herald of Crimsun quest requires 65 mining,', 'which is quite a hefty requirement.', 'By the way this bit was never in the plan at all')
  assert.deepEqual(kept(r), ['I made a brand new main account.', 'Welcome back to the series.', '4:10.', 'The Herald of Crimsun quest requires 65 mining,', 'which is quite a hefty requirement.', 'By the way this bit was never in the plan at all'])
  assert.equal(r.pieces.at(-1).check, 'off')
  assert.deepEqual(r.missing, ["There's a website called Star Find."])

  // A restart in the middle of one breath is cut inside the phrase.
  assert.deepEqual(kept(run(SCRIPT, 'I made a I made a brand new main account.', 'Welcome back to the series.')), ['I made a brand new main account.', 'Welcome back to the series.'])
  // A retake that was given up on doesn't replace a complete one.
  assert.deepEqual(kept(run(SCRIPT, 'I made a brand new main account.', 'I made a', 'Welcome back to the series.')), ['I made a brand new main account.', 'Welcome back to the series.'])

  for (const start of ['I', 'I made', 'I made a brand']) assert.deepEqual(kept(run(SCRIPT, 'I made a brand new main account.', start, 'Welcome back to the series.')), ['I made a brand new main account.', 'Welcome back to the series.'])
  // Two complete takes: the later one wins, even when it was said in different chunks.
  const two = run(SCRIPT, 'I made a brand new main account. Welcome back to the series.', 'I made a brand new', 'main account.', 'Welcome back to the series.')
  assert.deepEqual(two.pieces.map((p) => p.cut), [true, false, false, false])
  // Going back only for the second sentence keeps the first one from the earlier take.
  assert.deepEqual(kept(run(SCRIPT, 'I made a brand new main account. Welcome back to the', 'Welcome back to the series.')), ['I made a brand new main account.', 'Welcome back to the series.'])

  // Without a script.
  assert.deepEqual(kept(run('', 'So today we are going to the', 'So today we are going to the Abyss.', "It's a very very good spot.", 'It has runes.', 'It has', 'It has good runes.')), ['So today we are going to the Abyss.', "It's a very very good spot.", 'It has good runes.'])
  assert.deepEqual(kept(run('', 'I want to see if I can solo the first boss.', 'I want to see if the quest is worth the time.')), ['I want to see if I can solo the first boss.', 'I want to see if the quest is worth the time.'])
  assert.deepEqual(kept(run('', 'what your country can do for you.', 'Ask what you', 'Ask what you can do.')), ['what your country can do for you.', 'Ask what you can do.'])
  assert.deepEqual(kept(run('', 'So today we are going, today we are going to the Abyss.')), ['So', 'today we are going to the Abyss.'])
  assert.deepEqual(kept(run('', 'Hello there everyone', '')), ['Hello there everyone'])
  assert.deepEqual(kept(run(SCRIPT, '')), [])

  // Timestamps and section names said out loud are kept, however they were said or written down.
  const LABELS = '## 0:00 | Intro\nScript:\nI made a brand new main account.\n\n## 3:20 | Mining\nScript:\nThe quest requires 65 mining to start.\n\n## 1:01:30 | Cape\nScript:\nNow we set up for the cape fight.\n\n## Outro\nScript:\nThanks for watching everyone.'
  const [one, mine, cape, bye] = ['I made a brand new main account.', 'The quest requires 65 mining to start.', 'Now we set up for the cape fight.', 'Thanks for watching everyone.']
  for (const time of ['3:20.', '3.20', '320', 'three twenty', 'Three-twenty.', '3 minutes and 20 seconds']) {
    const all = ['Intro.', one, time, mine, 'one hour one minute thirty seconds', cape, 'Outro.', bye]
    assert.deepEqual(kept(run(LABELS, ...all)), all)
    assert.deepEqual(run(LABELS, ...all).missing, [])
    // The line straight after it was fluffed and started again without saying the time.
    assert.deepEqual(kept(run(LABELS, `Intro. ${one}`, `${time} The quest requires`, mine, cape, `Outro, ${bye}`)), ['Intro.', one, time, mine, cape, 'Outro,', bye])
  }
  assert.deepEqual(run(LABELS, 'in Tro.', one, '3 -20', mine, '10130', cape, 'out row').pieces.map((p) => p.check), [undefined, undefined, undefined, undefined, undefined, undefined, 'off'])
  // Said twice, it is kept once, with the good take.
  assert.deepEqual(kept(run(LABELS, '3:20 The quest requires', `3:20 ${mine}`)), ['3:20', mine])
  assert.deepEqual(kept(run('', 'Intro', 'So today we are going to the', 'So today we are going to the Abyss.', '3:20', 'It has runes.', 'Outro')), ['Intro', 'So today we are going to the Abyss.', '3:20', 'It has runes.', 'Outro'])

  // The last complete take wins, however it was worded, and what was only said once stays.
  const quest = 'The quest requires 65 mining to start.'
  for (const [heard, wanted] of [
    [[quest, 'So the quest needs you to have 65 mining first.'], [1]],
    [['So the quest needs you to have 65 mining first.', quest], [1]],
    [[quest, 'The quest requires 65 mining to start, and that took me ages.'], [1]],
    [[quest, 'Which honestly is a pretty steep ask for a new account.', 'Which honestly is quite a steep ask for a brand new account.'], [0, 2]],
    [[quest, 'That is a lot of rocks.', 'Okay so this quest requires 65 mining.', 'And that is a whole lot of rocks to click.'], [2, 3]],
    [['Now the next big thing on the', 'Now the next big thing for us is fishing.'], [1]],
    [[quest, 'So while we train that, I went fishing for an hour.', 'The fish sold for more than I expected.'], [0, 1, 2]],
    // With no script to go by, a loosely reworded line is left in: losing a good line is worse than a spare take.
  ]) for (const text of heard.some((l) => l.startsWith('So the quest needs')) ? [LABELS] : [LABELS, '']) assert.deepEqual(kept(run(text, ...heard)), wanted.map((i) => heard[i]))
  assert.deepEqual(run(LABELS, 'So the quest needs you to have 65 mining first.').missing.includes(mine), false)

  // Stopping mid-sentence and picking it up from the middle keeps the beginning, and only cuts what was said again.
  const halves = [
    [['Next up, because everybody hates training agility, I\'m gonna go to the easy desert diary for the experience lamps.', "I'm going to do the easy desert diary for the lamps.", "I'm going to do the easy desert diary for some easy lamps."], ['Next up, because everybody hates training agility,', "I'm going to do the easy desert diary for some easy lamps."]],
    [['For three whole days I have been staring at this quest as the last thing I need to reach', 'as the last thing I needed to reach the next tier.'], ['For three whole days I have been staring at this quest', 'as the last thing I needed to reach the next tier.']],
    [['Overall the part that excites me is how many new players joined, asked questions, or left really kind', 'or left really kind.', 'or left really kind comments on these videos.'], ['Overall the part that excites me is how many new players joined, asked questions,', 'or left really kind comments on these videos.']],
  ]
  for (const [heard, wanted] of halves) for (const text of [LABELS, '']) assert.deepEqual(kept(run(text, ...heard)), wanted)
  // The same, when whole sentences were already cut: beginnings come back, a real retake stays cut.
  const cutAll = (...lines) => say(...lines).map((p, i) => ({ ...p, section: -1, cut: i < lines.length - 1, ...(i < lines.length - 1 && { reason: 'retake' }) }))
  for (const [heard, wanted] of halves) assert.deepEqual(rejoin(cutAll(...heard), level, null).filter((p) => !p.cut).map((p) => p.words.map((w) => w.t).join(' ')), wanted)
  assert.equal(rejoin(cutAll("I've packed runes for the shield, my puzzle box and a spare cape,", 'my trusty sword so that I hit harder, and some potions.'), level, null).filter((p) => p.cut).length, 0)
  assert.equal(rejoin(cutAll(quest, 'So the quest needs you to have 65 mining first.'), level, null).filter((p) => p.cut).length, 1)

  assert.equal(rejoin(cutAll('I need to get my mining level much higher for the next quest.', 'The quest requires 65 mining to start, so that is what we are training.'), level, null).filter((p) => p.cut).length, 1)

  // A sentence cut off mid-flow still gets a full pause after a full stop, taken from the silence on the other side.
  const flow = (end) => [{ s: 0, e: 2, words: [{ t: end, s: 0, e: 2 }], cut: false }, { s: 2, e: 4, words: [], cut: true }, { s: 5, e: 7, words: [{ t: 'Next', s: 5, e: 7 }], cut: false }]
  for (const [end, gap] of [['done.', 0.5], ['well,', 0.35], ['and', 0.2]]) {
    const [a, b] = keptRanges(flow(end), 0.5, 7)
    assert.ok(Math.abs(a.e - 2 + 5 - b.s - gap) < 0.001, `${end} has a ${a.e - 2 + 5 - b.s} s pause`)
    assert.ok(a.e <= 2 && b.s >= 4, 'cut speech leaked in')
  }

  // Quiet already inside a line counts towards the pause, so no extra dead air is added.
  const quietEnd = new Float32Array(700).fill(-20).fill(-70, 170, 200).fill(-70, 400, 500)
  const [before, after] = keptRanges(flow('done.'), 0.5, 7, quietEnd)
  assert.ok(Math.abs(before.e - 1.7 + 5 - after.s - 0.5) < 0.02, `the pause is ${before.e - 1.7 + 5 - after.s} s`)

  // An hour of speech is worked out quickly.
  const bits = ['ka', 'lo', 'mi', 'ten', 'ras', 'vo', 'shi', 'pul', 'ger', 'dan', 'fe']
  const word = (n) => bits[n % 11] + bits[Math.floor(n / 11) % 11] + bits[Math.floor(n / 121) % 11]
  const long = Array.from({ length: 700 }, (_, i) => Array.from({ length: 12 }, (_, k) => word((i * 389 + k * 97 + i * k * 31) % 1331)).join(' '))
  const began = Date.now()
  const big = findTakes(say(...long.flatMap((l, i) => (i % 5 ? [l] : [l.split(' ').slice(0, 5).join(' '), l]))), level, readScript(long.join('.\n')))
  assert.equal(kept(big).length, 700)
  assert.ok(Date.now() - began < 8000, `took ${Date.now() - began} ms`)
}

/** A mono WAV: half a second of tone for each true, half a second of near silence for each false. */
export function tones(pattern, rate = 44100, bits = 24, channels = 1) {
  const n = Math.round(rate / 2)
  const block = (bits / 8) * channels
  const data = Buffer.alloc(pattern.length * n * block)
  pattern.forEach((on, k) => {
    for (let i = 0; i < n; i++) for (let c = 0; c < channels; c++) {
      const x = on ? Math.sin((i / rate) * 440 * 2 * Math.PI) * 0.4 : (((i * 7919) % 101) / 101 - 0.5) * 0.002
      data.writeIntLE(Math.round(x * 2 ** (bits - 1)), (k * n + i) * block + c * (bits / 8), bits / 8)
    }
  })
  const head = Buffer.alloc(44)
  head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16)
  head.writeUInt16LE(1, 20); head.writeUInt16LE(channels, 22); head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate * block, 28)
  head.writeUInt16LE(block, 32); head.writeUInt16LE(bits, 34); head.write('data', 36); head.writeUInt32LE(data.length, 40)
  return Buffer.concat([head, data])
}

export async function checkAudio() {
  for (const [bits, channels] of [[24, 1], [16, 2], [32, 1]]) {
    const raw = tones([false, false, true, true, false, false, false, false, true, false, false], 44100, bits, channels)
    const wav = await parseWav(new Blob([raw]))
    assert.equal(wav.frames, 22050 * 11)
    const found = findSpeech(await measure(wav, () => {}))
    assert.equal(found.length, 2)
    ;[[found[0].s, 1], [found[0].e, 2], [found[1].s, 4], [found[1].e, 4.5]].forEach(([a, b]) => assert.ok(Math.abs(a - b) < 0.05, `${a} is not ${b}`))
    const pieces = found.map((r, i) => ({ ...r, words: [], cut: false, section: i }))
    const ranges = keptRanges(pieces, 0.4, 5.5)
    assert.ok(Math.abs(lengthOf(ranges) - 1.5 - 0.8) < 0.1)
    const markers = sectionMarkers(pieces, ranges, { sections: [{ time: '', name: 'Intro' }, { time: '4:10', name: 'Mining' }] })
    const out = await buildWav(wav, ranges, markers)
    const back = await parseWav(out)
    assert.deepEqual([back.rate, back.bits, back.channels], [44100, bits, channels])
    assert.ok(Math.abs(back.frames / 44100 - lengthOf(ranges)) < 0.001)
    const bytes = Buffer.from(await out.arrayBuffer())
    assert.equal(bytes.readUInt32LE(4), bytes.length - 8)
    assert.ok(bytes.includes('4:10 Mining') && bytes.includes('cue '))
    // Away from the soft edges, every sample is the recording's own.
    const a = Math.round(ranges[0].s * 44100)
    assert.deepEqual((await readFrames(back, 1000, 9000))[0], (await readFrames(wav, a + 1000, a + 9000))[0])
    const xml = sessionXml({ file: 'Ep 4 & more.wav', seconds: 5.5, hz: 44100, channels, ranges, names: ['One', '<Two>'], markers })
    assert.equal(xml.match(/<clipitem /g).length, 2 * channels)
    assert.ok(xml.includes('Ep 4 &#38; more.wav') && xml.includes('&#60;Two&#62;'))
  }
}
