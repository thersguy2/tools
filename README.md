# Tools

One repository for one-off tools, built with Vite, React, Tailwind and a customised shadcn/ui.
Live at https://thersguy2.github.io/tools/

## Run it on your computer

You need [Node.js](https://nodejs.org) 22 or later and Git.

```sh
git clone https://github.com/thersguy2/tools.git
cd tools
npm install
npm run dev
```

Open the address it prints. The page updates as you save files.

| Command | What it does |
|---|---|
| `npm run dev` | Starts the development server |
| `npm run check` | Checks the types |
| `npm run build` | Builds the site into `dist/` |
| `npm run preview` | Serves the built site |
| `npm run premiere` | Builds the Premiere plugin into `dist-premiere/` |
| `npm run smoke` | Tests the built site and the Premiere plugin in a browser (run `npx playwright install chromium` once first) |

Every push to `main` runs all of these on GitHub and goes live only if they pass. Pull requests are checked but not deployed.

## Where things are

| Path | What it is |
|---|---|
| `src/tools.ts` | The list of tools on the homepage |
| `pages/index.html`, `pages/main.tsx` | The homepage |
| `pages/<name>/` | One tool, served at `/<name>/` |
| `src/action-bar/` | The action bar builder |
| `src/voiceover/` | The voiceover trimmer |
| `scripts/voiceover.mjs` | Checks how the trimmer picks takes and cuts audio. `npm run smoke` runs it |
| `premiere/` | Pause Cutter, the Premiere plugin. Not part of the site |
| `scripts/premiere.mjs` | Checks the plugin against a stand-in for Premiere. `npm run smoke` runs it |
| `src/components/ui/` | The shadcn components, restyled |
| `src/styles/globals.css` | Colours, fonts and corners for every page, plus each tool's accent |
| `src/components/page.tsx` | The pegboard and shelf header that every page uses |
| `public/` | Files copied to the site as they are |
| `public/app/`, `src/sw.js`, `src/install.ts` | What makes the builder installable and able to open offline |
| `public/images/` | One picture per ability, named after it. They belong to Jagex and come from the [RuneScape Wiki](https://runescape.wiki) |

## Install the builder as a desktop app

Open https://thersguy2.github.io/tools/action-bar-builder/ first.

- Chrome or Edge: press **Install app** at the top of the page.
- Safari on a Mac: choose **File > Add to Dock**.

Chrome and Edge apps share the bar saved in that browser. A Safari app starts empty, so press **Save project file** in Safari
first, then **Open project or layout** in the app. The app updates itself when the site changes.

## Voiceover trimmer

Unlisted: its card shows only after opening the site once with `#mine`, but anyone with the address can use it.

Open a raw recording and its gaps are trimmed straight away. **Find retakes** then turns the speech into words, compares them with the script and keeps the last complete take of each line, even if it was reworded. Anything added on the fly stays.

- The recording never leaves the computer. The speech model (Whisper) comes from huggingface.co the first time and runs in the browser. Chrome or Edge is much faster, because they can use the graphics card.
- For a script from Script desk, use **More**, then **Trim the voiceover**, which opens this page with the script filled in. **Copy as text** and pasting works too. Its notes and [cues] are ignored, and its sections become markers.
- **Finished WAV** copies the kept audio unchanged. **Audition session** is Final Cut Pro XML, which Audition and Premiere open. Keep it in the same folder as the recording.

## Pause Cutter for Premiere

A Premiere panel that cuts the pauses out of a podcast, on every video and audio track at once. It needs Premiere 25.6 or later.

**Install:** run `npm run premiere`, then double-click `dist-premiere/pause-cutter.ccx`. Creative Cloud warns that it isn't from Adobe's marketplace; choose **Install**. Open it in Premiere from **Window > UXP Plugins > Pause Cutter**.
If it won't install, add `dist-premiere/plugin/manifest.json` in Adobe's UXP Developer Tool and press **Load** (turn on Developer Mode in Premiere's Plugins settings first).

**Use:** open the sequence, press **Find pauses**, move the sliders until the list looks right, then **Make the cuts**. The result is a new sequence called "… (pauses cut)". The original is never changed.

- It listens to the sequence's mix, so a pause is only cut when everyone is quiet. Mute tracks it should ignore, such as a camera's scratch sound.
- Do this before adding music, titles, effects or captions. Every track is cut, and the copy goes through Final Cut Pro XML, which drops captions and some effects.
- Premiere adds its own copies of the clips to the project along with the new sequence. They point at the same files.
- If it can't get the audio itself, export the whole sequence as a WAV and press **Use my own WAV**.

## Add a tool

1. Create `pages/my-tool/index.html` and `pages/my-tool/main.tsx`, using `pages/action-bar-builder/` as a guide. A plain HTML tool can go in `public/my-tool/index.html` instead.
2. Add it to `src/tools.ts`.

Use relative links (`../`, `./my-tool/`), because the site sits under `/tools/`.

To add another shadcn component, run `npx shadcn@latest add dialog`. It picks up the theme colours; compare it with `button.tsx` for the edge and gold hover. Say no if it offers to overwrite a component that is already here.

## Private tools

This repository and its site are public, so never put private code, private data or game images here (the ability icons in `public/images/` are the only exception). Link to a private tool from
`src/tools.ts` with its full address and `hidden: true`. Its card appears only after you open the site once with `#mine` at
the end of the address (`#public` hides it again). That only keeps the page tidy, so the tool itself must require a sign-in.
