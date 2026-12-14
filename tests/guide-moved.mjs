/**
 * Verifies that docs/guide.md moved bae00dd:README.md from "## Get started"
 * to the end word for word, allowing only its opening pointer line back to
 * README.md and the listed relative-link rewrites, and that links in
 * docs/guide.md and README.md resolve.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE_COMMIT = 'bae00dd';
const REWRITES = [
  ['[packs/README.md](packs/README.md)', '[packs/README.md](../packs/README.md)'],
  ['[LICENSE](LICENSE)', '[LICENSE](../LICENSE)'],
];

let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ok   ${name}`); }
  else { fail++; console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`); }
};

const slugify = (heading) => heading
  .trim()
  .toLowerCase()
  .replace(/`/g, '')
  .replace(/[^\w\s-]/g, '')
  .replace(/\s/g, '-');

const headingSlugs = (md) => new Set(
  [...md.replace(/^```[\s\S]*?^```$/gm, '').matchAll(/^#{1,6}\s+(.+)$/gm)].map((m) => slugify(m[1])),
);

const firstDiff = (a, b) => {
  const al = a.split('\n');
  const bl = b.split('\n');
  const n = Math.max(al.length, bl.length);
  for (let i = 0; i < n; i++) {
    if (al[i] !== bl[i]) return `line ${i + 1}:\n    got:  ${JSON.stringify(al[i])}\n    want: ${JSON.stringify(bl[i])}`;
  }
  return '';
};

console.log('\nguide-moved: word-for-word move from bae00dd:README.md');
const oldReadme = execFileSync('git', ['show', `${BASE_COMMIT}:README.md`], { cwd: ROOT, encoding: 'utf8' });
const guide = fs.readFileSync(path.join(ROOT, 'docs', 'guide.md'), 'utf8');
const newReadme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');

const splitAt = oldReadme.indexOf('## Get started\n');
ok('bae00dd:README.md contains "## Get started"', splitAt > 0);

const guideLines = guide.split('\n');
ok('docs/guide.md opens with one pointer line to ../README.md followed by a blank line and "## Get started"',
  guideLines[0].includes('(../README.md)') && guideLines[1] === '' && guideLines[2] === '## Get started',
  JSON.stringify(guideLines.slice(0, 3)));

let expected = oldReadme.slice(splitAt);
for (const [from, to] of REWRITES) {
  const count = expected.split(from).length - 1;
  ok(`listed rewrite ${from} -> ${to} matches in bae00dd:README.md (${count}x)`, count > 0);
  expected = expected.split(from).join(to);
}

const guideBody = guideLines.slice(2).join('\n');
ok('docs/guide.md (minus opening pointer line) equals bae00dd:README.md from "## Get started" to end with only the listed link rewrites',
  guideBody === expected, firstDiff(guideBody, expected));

const slugs = headingSlugs(guide);
const guideNoCode = guide.replace(/^```[\s\S]*?^```$/gm, '');
const guideAnchors = [...guideNoCode.matchAll(/\[[^\]]+\]\(#([^)]+)\)/g)].map((m) => m[1]);
const brokenGuideAnchors = guideAnchors.filter((a) => !slugs.has(a));
ok(`every internal anchor in docs/guide.md (${guideAnchors.length}) resolves`,
  guideAnchors.length >= 3 && brokenGuideAnchors.length === 0, brokenGuideAnchors.join(', '));

const guideRelLinks = [...guideNoCode.matchAll(/\[[^\]]+\]\(([^)#][^)]*)\)/g)]
  .map((m) => m[1])
  .filter((u) => !/^https?:\/\//.test(u));
const brokenGuideRel = guideRelLinks.filter((rel) => !fs.existsSync(path.resolve(ROOT, 'docs', rel)));
ok(`every relative file link in docs/guide.md (${guideRelLinks.length}) exists`,
  guideRelLinks.length >= 5 && brokenGuideRel.length === 0, brokenGuideRel.join(', '));

const oldIntro = oldReadme.slice(0, oldReadme.indexOf('\nWhat it reads, writes and sends')).trimEnd();
ok('README.md keeps the title, license/npx line, opening paragraph and "With it you can" list from bae00dd verbatim',
  newReadme.startsWith(oldIntro + '\n'), firstDiff(newReadme.slice(0, oldIntro.length + 1), oldIntro + '\n'));

const ghPrefix = 'https://github.com/crisnc100/agent-config-studio/blob/main/';
const readmeGhLinks = [...newReadme.matchAll(/\[[^\]]+\]\((https:\/\/github\.com\/crisnc100\/agent-config-studio\/blob\/main\/[^)]+)\)/g)]
  .map((m) => m[1].slice(ghPrefix.length));
const brokenReadmeLinks = [];
for (const target of readmeGhLinks) {
  const [relPath, anchor] = target.split('#');
  const abs = path.join(ROOT, relPath);
  if (!fs.existsSync(abs)) { brokenReadmeLinks.push(`${target} (missing file)`); continue; }
  if (anchor) {
    const targetSlugs = headingSlugs(fs.readFileSync(abs, 'utf8'));
    if (!targetSlugs.has(anchor)) brokenReadmeLinks.push(`${target} (missing anchor)`);
  }
}
ok(`every GitHub guide/doc link in README.md (${readmeGhLinks.length}) resolves to an existing file and heading`,
  readmeGhLinks.length >= 8 && brokenReadmeLinks.length === 0, brokenReadmeLinks.join(', '));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
