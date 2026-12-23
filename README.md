# Tooling

One repository for one-off tools. Each folder in `tools/` becomes a page on the site.

| Path | What it is |
|---|---|
| `home/index.html` | The homepage. Tool cards are added at build time. |
| `tools/<name>/` | One tool, served at `/<name>/`. |
| `scripts/build.mjs` | Checks every tool and builds the site into `dist/`. |
| `.github/workflows/site.yml` | Builds each pull request; builds and deploys `main`. |

## First-time setup

1. Create an empty repository on GitHub (no README, licence or .gitignore).
2. In **Settings > Pages**, set **Source** to **GitHub Actions**.
3. Push this folder to `main`:

   ```sh
   git remote add origin https://github.com/OWNER/REPO.git
   git push -u origin main
   ```

The address appears in the finished run under **Actions**. It is normally `https://OWNER.github.io/REPO/`.
If the first run started before step 2, open it and choose **Re-run all jobs**.

## Add a tool

1. Create `tools/my-tool/index.html`. The folder name is the address, so use lowercase letters, digits and hyphens.
2. Add `tools/my-tool/tool.json`:

   ```json
   { "name": "My tool", "summary": "What it does, in one sentence.", "added": "2026-12-22" }
   ```

3. Use relative paths (`./style.css`, `../`), because the site sits under `/REPO/`.

## Link to a private tool

This repository and its site are public, so never put a private tool's code or data here. Link to it instead: a `tool.json`
with a `url` needs no `index.html`. Add `"hidden": true` to leave its card off the homepage until you open the site once with
`#mine` at the end of the address (`#public` hides it again). Hiding only keeps the page tidy, because the link is still in
the source. The tool itself must require a sign-in.

## Preview locally

`npm run preview`, then open http://localhost:4173. It needs Node 22 or later and Python 3. There is nothing to install.
