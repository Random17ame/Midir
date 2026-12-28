// Release documentation layout and local-link regression. Run from any directory.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const excluded = new Set(['.git', 'node_modules', 'dist', 'build', 'coverage', '__pycache__']);
const required = [
  'README.md', 'CHANGELOG.md',
  'docs/SKILL-AND-EXPORT-REFERENCE.md', 'docs/DATABASE-REFERENCE.md',
  'docs/ICON-ATLAS.md', 'docs/SESSION-BUNDLE-SPEC.md',
  'docs/SESSION-BUNDLE-VERIFICATION.md', 'docs/SESSION-BUNDLE-MANIFEST.schema.json',
  'docs/PACKET-DIAGNOSTICS.md', 'docs/REPORT-SHARING-SETUP.md', 'docs/README-macOS.md',
  'docs/reference/COMPANION-ICON-ATLAS-HANDOFF.md',
];
for (const file of required) assert(fs.statSync(path.join(root, file)).isFile(), `Missing ${file}`);
function* walk(dir) {
  for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory() && !excluded.has(entry.name)) yield* walk(full);
    else if (entry.isFile()) yield full;
  }
}
const relative = full => path.relative(root, full).split(path.sep).join('/');
const documents = [...walk(root)].filter(full => /\.(md|markdown|mdown|rst|adoc|asciidoc)$/i.test(full));
const errors = [];
if (fs.existsSync(path.join(root, 'docs/COMPANION-HANDOFF.md'))) errors.push('Consumer handoff belongs outside the parser documentation');
let links = 0;
for (const full of documents) {
  const file = relative(full);
  if (!['README.md', 'CHANGELOG.md'].includes(file) && !file.startsWith('docs/')) {
    errors.push(`Misplaced documentation: ${file}`);
  }
  // Imported reference documents remain unmodified; their original toolkit paths
  // are historical, not a contract for this source layout.
  if (file.startsWith('docs/reference/')) continue;
  const text = fs.readFileSync(full, 'utf8').replace(/^```[^\n]*\n[\s\S]*?^```[^\n]*$/gm, '');
  for (const m of text.matchAll(/\]\(([^\s)]+)\)/g)) {
    const href = m[1];
    if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(href)) continue;
    const [target, fragment] = href.split('#', 2);
    const resolved = target ? path.resolve(path.dirname(full), decodeURIComponent(target)) : full;
    links++;
    if (!fs.existsSync(resolved)) { errors.push(`${file}: missing link ${href}`); continue; }
    if (fragment && /\.md$/i.test(resolved)) {
      const headings = [...fs.readFileSync(resolved, 'utf8').matchAll(/^#{1,6} +(.+?)\s*#*$/gm)]
        .map(h => h[1].toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/ /g, '-'));
      if (!headings.includes(decodeURIComponent(fragment))) errors.push(`${file}: missing heading ${href}`);
    }
  }
}
const changelog = fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8');
const refs = [...changelog.matchAll(/^\[\^(\d+)\]:/gm)].map(m => m[1]);
const used = [...changelog.matchAll(/\[\^(\d+)\](?!:)/g)].map(m => m[1]);
assert.equal(new Set(refs).size, refs.length, 'Duplicate changelog source note');
for (const ref of used) if (!refs.includes(ref)) errors.push(`Missing changelog source note ${ref}`);
for (const ref of refs) if (!used.includes(ref)) errors.push(`Unused changelog source note ${ref}`);
const features = changelog.split(/^## Source references\s*$/m)[0];
for (const line of features.split('\n')) {
  if (/^## .*\(\d+\.[a-z]\)\s*$/i.test(line)) errors.push(`Release checkpoint heading in cumulative changelog: ${line}`);
  if (/^- \*\*/.test(line) && !/\[\^\d+\]/.test(line)) errors.push(`Feature missing numbered source note: ${line}`);
}
assert(!errors.length, errors.join('\n'));
console.log(`Documentation layout OK: ${documents.length} documents, ${links} local links, ${refs.length} numbered source notes.`);
