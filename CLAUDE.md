# Tool shelf

A public site of one-off tools: Vite, React, TypeScript, Tailwind and a restyled shadcn/ui.
Live at https://thersguy2.github.io/tools/. README.md covers setup, folder layout and how to add a tool.

## Before pushing

Run `npm run check`, `npm run build` and `npm run smoke` (once per computer: `npx playwright install chromium`).
A push to `main` goes live if the same checks pass on GitHub. GitHub Pages can serve the old page for about 10 minutes.

## Don't break saved work

The action bar builder (`src/action-bar/`) keeps people's bars in their own browser, with no copy anywhere else.

- Keep the IndexedDB names: database `action-bar-builder`, store `s`, key `now`.
- Keep reading the current save format (`readProject` in `state.ts`). Project files use it too. New fields need a default.
- Saved bars store an ability's index (`*26`). Never reorder, insert or remove abilities in `abilities.ts`; add new ones at the very end of the last style. A new category goes after the last style.
- Keep the `/action-bar-builder/` address. The homepage also uses the localStorage key `shelf-mine`.

- The builder can be installed as an app (`public/app/action-bar-builder.webmanifest`). Never change its `id`, `start_url` or `scope`: installed copies would stop matching.
- `src/sw.js` lets it open offline. It may only delete its own `shelf-site-` caches, and must never touch IndexedDB. Pages ask the site first, so updates show straight away.

The voiceover trimmer (`src/voiceover/`) remembers each recording's transcript and cuts, never its audio.

- The owner wants it unlisted: keep `hidden: true` in `src/tools.ts` and `noindex` on its page.
- Keep its IndexedDB names: database `voiceover-trimmer`, store `s`, key `file name|size`. `Saved` in `saved.ts` is the format; new fields need a default.
- `readScript` reads what Script desk's "Copy as text" gives (`## 4:10 | Name`, `Notes:`, `Script:`), and `readBackup` its backup file. Its "Trim the voiceover" link opens this page with `#script=` (`readLink`), so keep that and the page's address working. Script desk is a private Claude artifact: never copy its code or scripts here.
- Timestamps and section names said out loud ("3:20", "intro", "outro") are always kept (`labels.ts`): the owner reads them out for their editor.
- The owner improvises and rewords, and their last complete take is usually the best, so that one is kept over a more word-for-word one (`lastTakes`). Being off script is never a reason to cut.
- They often stop mid-sentence and pick it up from the middle. Only the part said again may be cut; the beginning always stays (`rejoin`).
- Recordings must never be uploaded. Only the speech model is downloaded.
- Its speech engine and worker are left out of `sw.js` (`HEAVY` in `vite.config.ts`), so installing the builder stays small.
- Never commit anyone's recordings. The checks make their own tones and made-up transcripts.

The Premiere plugin (`premiere/`) cuts pauses for the owner's podcast. It isn't part of the site.

- It must never edit the open sequence. It exports it as Final Cut Pro XML, cuts that and imports it as a new one, because Premiere's plugin API has no razor.
- Only pauses are cut, never words. Cutting filler with Script desk's channel insights is a possible later step.
- `cut.ts`, `pauses.ts` and `xmeml.ts` never touch Premiere, so `scripts/premiere.mjs` can check them. `premiere.ts` holds every call to Premiere or the disk.
- It shares `src/voiceover/speech.ts` and `wav.ts` with the trimmer, so changes there affect both.
- Its runtime isn't a browser: no DOMParser, Web Audio, CSS grid or `hidden` attribute. Adobe's docs are at github.com/AdobeDocs/uxp-premiere-pro.
- Never change the `id` in its manifest: an installed copy would stop updating.

## This repository is public

- The ability icons in `public/images/` are the one exception to the next rule: the owner chose to include them. One PNG per ability, named after it (`deaths-swiftness.png`, `basic-attack-melee.png`), at the wiki's original size. Never link to pictures on the wiki or any other site.
- Never commit other game images, screenshots of the game's interface, or exported project files (they contain images). People add their own images in the browser.
- The built-in frames and lettered tiles (shown if a picture can't load) are original designs. Keep them that way: don't redraw the game's own bar or icons.
- Polaris (once called The RS Planner) is a private Claude artifact. Only link to it from `src/tools.ts` with `hidden: true`; never copy its code or data here. Its desktop app is installed from the Claude desktop app, not from this repository.

## Conventions

- Use relative links and asset paths, because the site is served under `/tools/`.
- Every page looks like part of the homepage: light blue pegboard, white cards, the same font and shelf header (`src/components/page.tsx`). Colours, fonts and corners come from the tokens in `src/styles/globals.css`.
- Every page has light and dark mode: `data-mode` on `<html>`, localStorage key `shelf-mode`, first visit follows the device. Use the tokens instead of fixed colours so both work, and check both. Exports must not change with the mode.
- A tool may have one muted accent of its own (`--primary`, set by `data-theme` on `<html>`). The action bar builder's is a soft wine. Don't bring back full dark wine pages.
- The builder still loads Alegreya Sans because exported tiles and keybinds are drawn with it. Changing it changes people's exports.
- Clickable things get a quiet highlight on hover: a thin soft gold edge (`--gold`) and at most a faint cream fill, no thick rings or glow. Use `--gold-ink` for gold text. They also need a visible keyboard focus.
- The components in `src/components/ui/` are customised. Don't let the shadcn CLI overwrite them.
- Homepage cards are text only, with no preview images.
- Exports are always transparent. New slots have blank keybinds.
- An ability on a bar is saved as its index and drawn from `public/images/`. Pictures people add themselves win over the built-in ones. A new ability needs its PNG too.
- When behaviour changes, update `scripts/smoke.mjs` to match.

## Known gaps

- One ability from the owner's Necromancy bar (slot 10, key G, an orange icon) was never identified, so it isn't in the list.
- The Constitution list leaves out the 15 Barbarian Assault abilities (stances and shouts). If they're wanted, add them at the end of Constitution.
