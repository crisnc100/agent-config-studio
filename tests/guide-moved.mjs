/**
 * Verifies that c11ea69:docs/guide.md moved b451a70:README.md from "## Get started"
 * to the end word for word, allowing only its opening pointer line back to
 * README.md and the listed relative-link rewrites, and that links in
 * docs/guide.md and README.md resolve.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { section } from './fixtures/readme.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE_COMMIT = 'b451a70';
const MOVE_COMMIT = 'c11ea69';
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

console.log('\nguide-moved: word-for-word move from b451a70:README.md');
const oldReadme = execFileSync('git', ['show', `${BASE_COMMIT}:README.md`], { cwd: ROOT, encoding: 'utf8' });
const movedGuide = execFileSync('git', ['show', `${MOVE_COMMIT}:docs/guide.md`], { cwd: ROOT, encoding: 'utf8' });
const guide = fs.readFileSync(path.join(ROOT, 'docs', 'guide.md'), 'utf8');
const newReadme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');

const splitAt = oldReadme.indexOf('## Get started\n');
ok('b451a70:README.md contains "## Get started"', splitAt > 0);

const guideLines = guide.split('\n');
ok('docs/guide.md opens with one pointer line to ../README.md followed by a blank line and "## Get started"',
  guideLines[0].includes('(../README.md)') && guideLines[1] === '' && guideLines[2] === '## Get started',
  JSON.stringify(guideLines.slice(0, 3)));

let expected = oldReadme.slice(splitAt);
for (const [from, to] of REWRITES) {
  const count = expected.split(from).length - 1;
  ok(`listed rewrite ${from} -> ${to} matches in b451a70:README.md (${count}x)`, count > 0);
  expected = expected.split(from).join(to);
}

const guideBody = movedGuide.split('\n').slice(2).join('\n');
ok('c11ea69:docs/guide.md (minus opening pointer line) equals b451a70:README.md from "## Get started" to end with only the listed link rewrites',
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
ok('README.md keeps the title, license/npx line, opening paragraph and "With it you can" list from b451a70 verbatim',
  newReadme.startsWith(oldIntro + '\n'), firstDiff(newReadme.slice(0, oldIntro.length + 1), oldIntro + '\n'));

const GH_PREFIX = 'https://github.com/crisnc100/agent-config-studio/blob/main/';
const LEARN_MORE_TARGETS = [
  'docs/guide.md#put-acs-on-your-path',
  'docs/guide.md#from-a-git-clone',
  'docs/guide.md#troubleshooting',
  'docs/guide.md#what-the-studio-reads-writes-and-sends',
  'docs/guide.md#linux',
  'packs/README.md',
  'docs/guide.md#model-registry',
  'docs/guide.md#roles-and-flavor',
  'docs/guide.md#review-gate-settings',
  'docs/guide.md#optional-worktree-tools',
];
const ALLOWED_EXTERNAL_URLS = new Set([
  'https://github.com/user-attachments/assets/5af592f0-0129-40a2-9e77-7dbcd76f2706',
  'http://localhost:8787',
]);
const isExternal = (url) => /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(url) || url.startsWith('//');

function extractLinks(md) {
  const noCode = md.replace(/^```[\s\S]*?^```$/gm, '');
  const links = [];
  const mdLinkRe = /\[[^\]]+\]\(([^)]*)\)/g;
  for (const m of noCode.matchAll(mdLinkRe)) {
    links.push(m[1].trim().split(/\s+/)[0] || '');
  }
  const rest = noCode.replace(mdLinkRe, ' ').replace(/`[^`]+`/g, ' ');
  for (const m of rest.matchAll(/^[ \t]*\[[^\]]+\]:[ \t]*(\S+)/gm)) {
    links.push(m[1].replace(/^<|>$/g, ''));
  }
  const withoutRefs = rest.replace(/^[ \t]*\[[^\]]+\]:[ \t]*\S+/gm, ' ');
  for (const m of withoutRefs.matchAll(/<(https?:\/\/[^>]+)>/g)) {
    links.push(m[1]);
  }
  const withoutAngles = withoutRefs.replace(/<https?:\/\/[^>]+>/g, ' ');
  for (const m of withoutAngles.matchAll(/\bhttps?:\/\/[^\s<>()]+/g)) {
    links.push(m[0].replace(/[.,;:!?]+$/, ''));
  }
  return links;
}

function checkFileTarget(abs, anchor, hasAnchor, label) {
  const relFromRoot = path.relative(ROOT, abs);
  if (relFromRoot.startsWith('..') || path.isAbsolute(relFromRoot) || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
    return `${label} (missing file)`;
  }
  if (hasAnchor) {
    if (!anchor) return `${label} (empty anchor)`;
    const targetSlugs = headingSlugs(fs.readFileSync(abs, 'utf8'));
    if (!targetSlugs.has(anchor)) return `${label} (missing anchor)`;
  }
  return null;
}

function checkReadmeLinks(md) {
  const errors = [];
  const allLinks = extractLinks(md);
  const selfSlugs = headingSlugs(md);
  let ghCount = 0;

  for (const url of allLinks) {
    if (!url) {
      errors.push('(empty link)');
    } else if (url.startsWith(GH_PREFIX)) {
      ghCount++;
      const target = url.slice(GH_PREFIX.length);
      const hashIdx = target.indexOf('#');
      const relPath = hashIdx === -1 ? target : target.slice(0, hashIdx);
      const anchor = hashIdx === -1 ? '' : target.slice(hashIdx + 1);
      if (!relPath) { errors.push(`${url} (missing path)`); continue; }
      const err = checkFileTarget(path.resolve(ROOT, relPath), anchor, hashIdx !== -1, target);
      if (err) errors.push(err);
    } else if (isExternal(url)) {
      if (!ALLOWED_EXTERNAL_URLS.has(url)) errors.push(`${url} (unlisted external URL)`);
    } else {
      const hashIdx = url.indexOf('#');
      const relPath = hashIdx === -1 ? url : url.slice(0, hashIdx);
      const anchor = hashIdx === -1 ? '' : url.slice(hashIdx + 1);
      if (!relPath) {
        if (!anchor || !selfSlugs.has(anchor)) errors.push(`${url} (missing anchor)`);
      } else {
        const err = checkFileTarget(path.resolve(ROOT, relPath), anchor, hashIdx !== -1, url);
        if (err) errors.push(err);
      }
    }
  }

  // npm renders README.md without docs/, so every "Learn more" link must keep the full GitHub URL.
  const learnMore = section('Learn more', md);
  const learnMoreLinks = extractLinks(learnMore);
  const destinations = [];
  for (const url of learnMoreLinks) {
    const full = url.startsWith(GH_PREFIX);
    if (!full) errors.push(`Learn more link must use full GitHub URL: ${url}`);
    if (!full && isExternal(url)) continue;
    const destination = full ? url.slice(GH_PREFIX.length) : url;
    const [file, anchor, extraFragment] = destination.split('#');
    const malformedPath = /[?%\\\s]/.test(file) ||
      file.split('/').some((segment) => !segment || segment === '.' || segment === '..');
    if (malformedPath || (!full && !/^(docs|packs)\//.test(file)) || anchor === '' || extraFragment !== undefined) {
      errors.push(`Learn more link has malformed destination: ${url}`);
      continue;
    }
    destinations.push(destination);
  }
  for (const target of LEARN_MORE_TARGETS) {
    const count = destinations.filter((destination) => destination === target).length;
    if (count !== 1) errors.push(`Learn more must link to ${target} exactly once (found ${count})`);
  }

  return { allLinks, ghCount, errors };
}

const readmeCheck = checkReadmeLinks(newReadme);
ok(`every link in README.md (${readmeCheck.allLinks.length} total, ${readmeCheck.ghCount} GitHub) resolves and Learn more links to each required destination exactly once`,
  readmeCheck.errors.length === 0,
  readmeCheck.errors.join(', '));

const troubleshootingGh = `${GH_PREFIX}docs/guide.md#troubleshooting`;
const linuxGh = `${GH_PREFIX}docs/guide.md#linux`;
const linuxLink = `[Linux](${linuxGh})`;
const withoutLinux = checkReadmeLinks(newReadme.replace(`- ${linuxLink}\n`, ''));
ok('README link audit rejects a missing Linux destination in Learn more',
  withoutLinux.errors.includes('Learn more must link to docs/guide.md#linux exactly once (found 0)'));
const withDuplicate = checkReadmeLinks(newReadme.replace(linuxLink, `${linuxLink}\n- ${linuxLink}`));
ok('README link audit rejects a duplicate Linux destination even when all required destinations are present',
  withDuplicate.errors.includes('Learn more must link to docs/guide.md#linux exactly once (found 2)'));
const withReplacement = checkReadmeLinks(newReadme.replace(linuxGh, troubleshootingGh));
ok('README link audit rejects replacing the Linux destination with Troubleshooting',
  withReplacement.errors.includes('Learn more must link to docs/guide.md#linux exactly once (found 0)') &&
  withReplacement.errors.includes('Learn more must link to docs/guide.md#troubleshooting exactly once (found 2)'));
const relativeTroubleshooting = 'docs/guide.md#troubleshooting';
const relativeErrors = checkReadmeLinks(newReadme.replace(troubleshootingGh, relativeTroubleshooting)).errors;
ok('README link audit reports only the full-URL error for a valid relative Learn more link',
  relativeErrors.length === 1 && relativeErrors[0] === `Learn more link must use full GitHub URL: ${relativeTroubleshooting}`,
  relativeErrors.join(', '));
ok('README link audit rejects a broken relative link in Learn more',
  checkReadmeLinks(newReadme.replace(troubleshootingGh, 'docs/guide.md#missing')).errors.includes('docs/guide.md#missing (missing anchor)'));
const mixedDuplicate = checkReadmeLinks(newReadme.replace(linuxLink, `${linuxLink}\n- [Linux](docs/guide.md#linux)`));
ok('README link audit counts full and relative Learn more links to the same destination together',
  mixedDuplicate.errors.includes('Learn more must link to docs/guide.md#linux exactly once (found 2)'));
const modelRegistryGh = `${GH_PREFIX}docs/guide.md#model-registry`;
const malformedModelRegistry = `${GH_PREFIX}docs//../docs/guide.md#model-registry`;
const malformedFullErrors = checkReadmeLinks(newReadme.replace(modelRegistryGh, malformedModelRegistry)).errors;
ok('README link audit rejects a Learn more GitHub URL with empty and parent path segments',
  malformedFullErrors.includes(`Learn more link has malformed destination: ${malformedModelRegistry}`) &&
  malformedFullErrors.includes('Learn more must link to docs/guide.md#model-registry exactly once (found 0)'),
  malformedFullErrors.join(', '));
const dotRelativeLinux = './docs/guide.md#linux';
const malformedRelativeErrors = checkReadmeLinks(newReadme.replace(linuxGh, dotRelativeLinux)).errors;
ok('README link audit rejects a relative Learn more link with a leading dot segment',
  malformedRelativeErrors.includes(`Learn more link must use full GitHub URL: ${dotRelativeLinux}`) &&
  malformedRelativeErrors.includes(`Learn more link has malformed destination: ${dotRelativeLinux}`) &&
  malformedRelativeErrors.includes('Learn more must link to docs/guide.md#linux exactly once (found 0)'),
  malformedRelativeErrors.join(', '));
ok('README link audit checks relative links, anchors, and external URLs outside Learn more',
  checkReadmeLinks(newReadme.replace('[LICENSE](LICENSE)', '[LICENSE](NO-SUCH-FILE)')).errors.length > 0 &&
  checkReadmeLinks(newReadme.replace('[LICENSE](LICENSE)', '[LICENSE](docs/guide.md#missing)')).errors.length > 0 &&
  checkReadmeLinks(newReadme.replace('[LICENSE](LICENSE)', '[Other](https://example.com)')).errors.length > 0 &&
  checkReadmeLinks(newReadme.replace('[LICENSE](LICENSE)', '[Guide](docs/guide.md#troubleshooting)')).errors.length === 0);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
