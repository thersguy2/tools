// Builds the site into dist/: the homepage at /, and each folder in tools/ at /<folder>/.
import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';

const esc = (t) => String(t).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const exists = (p) => stat(p).then(() => true, () => false);
const problems = [];
const tools = [];

for (const entry of await readdir('tools', { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;
  const slug = entry.name;
  const dir = `tools/${slug}`;
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) problems.push(`${dir}: use lowercase letters, digits and hyphens`);
  if (!(await exists(`${dir}/index.html`))) problems.push(`${dir}: index.html is missing`);
  let meta = {};
  try {
    meta = JSON.parse(await readFile(`${dir}/tool.json`, 'utf8'));
  } catch (e) {
    problems.push(`${dir}/tool.json: ${e.message}`);
  }
  for (const key of ['name', 'summary', 'added']) if (!meta[key]) problems.push(`${dir}/tool.json: "${key}" is missing`);
  // The site lives under /<repo>/, so a link starting with / would point outside it.
  const html = await readFile(`${dir}/index.html`, 'utf8').catch(() => '');
  const bad = html.match(/\s(?:href|src)="\/(?!\/)[^"]*"/);
  if (bad) problems.push(`${dir}/index.html: use a relative path instead of${bad[0]}`);
  tools.push({ slug, ...meta, preview: await exists(`${dir}/preview.svg`) });
}

if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}

tools.sort((a, b) => b.added.localeCompare(a.added) || a.name.localeCompare(b.name));
const cards = tools.map((t) => `<li><a class="tool" href="./${t.slug}/">${t.preview ? `<img src="./${t.slug}/preview.svg" alt="">` : ''}<div><h2>${esc(t.name)}</h2><p>${esc(t.summary)}</p></div></a></li>`);
cards.push('<li class="empty">Room for the next one</li>');

const page = await readFile('home/index.html', 'utf8');
if (!page.includes('<!-- TOOLS -->')) throw new Error('home/index.html needs the <!-- TOOLS --> marker');

await rm('dist', { recursive: true, force: true });
await mkdir('dist');
await cp('home', 'dist', { recursive: true });
for (const t of tools) await cp(`tools/${t.slug}`, `dist/${t.slug}`, { recursive: true });
await writeFile('dist/index.html', page.replace('<!-- TOOLS -->', () => cards.join('\n')));
console.log(`Built ${tools.length} tool(s): ${tools.map((t) => `/${t.slug}/`).join(' ')}`);
