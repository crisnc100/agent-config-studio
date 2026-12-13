/**
 * Inside ~/.gemini, isDenied() refuses everything but GEMINI.md, config/skills.json
 * and the folders on the way to them, by any letter case, under a plain HOME, a
 * symlinked HOME and a ~/.gemini that is itself a link. Each layout runs in its
 * own child process, since lib/paths.js reads HOME once at load.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { snapshotRealHomes, assertRealHomesUnchanged } from './real-home.mjs';
import { tempDir } from './fixtures/cleanup.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const realBefore = snapshotRealHomes();
let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ok   ${name}`); }
  else { fail++; console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`); }
};
const put = (f, body = 'x\n') => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, body); };

const DENIED = ['oauth_creds.json', '.env', 'settings.json', 'mcp-oauth-tokens.json', 'google_accounts.json',
  'antigravity/x', 'config/config.json', 'config/hooks.json', 'config/rules/a.md', 'CONFIG/new.json',
  'config/skills', 'config/skills/s/SKILL.md', 'GEMINI.md.bak', 'config/skills.json/x'];
const ALLOWED = ['GEMINI.md', 'gemini.md', 'config/skills.json', 'CONFIG/SKILLS.JSON'];
const ANCESTORS = ['', 'config', 'CONFIG'];

// Child: print isDenied for every path asked, and resolveSafe's verdict for each.
const CHILD = `
const P = await import(process.argv[1]);
const out = {};
for (const p of JSON.parse(process.argv[2])) {
  let safe;
  try { P.resolveSafe(p); safe = 'ok'; } catch (e) { safe = e.status || e.message; }
  out[p] = { denied: P.isDenied(p), safe };
}
console.log(JSON.stringify(out));
`;
function judge(home, paths) {
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', CHILD, path.join(ROOT, 'lib', 'paths.js'), JSON.stringify(paths)],
    { env: { ...process.env, HOME: home, ACS_SUITE: 'offline', CODEX_HOME: '' }, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stderr);
  return JSON.parse(r.stdout);
}
const seed = (gem) => {
  for (const f of ['GEMINI.md', 'oauth_creds.json', '.env', 'settings.json', 'antigravity/x', 'config/skills.json', 'config/config.json', 'config/hooks.json', 'config/rules/a.md']) put(path.join(gem, f));
};

function table(label, home, bases) {
  console.log(`\n${label}`);
  const paths = [];
  const rows = [];
  for (const base of bases) {
    for (const rel of DENIED) rows.push([base, rel, 'denied']);
    for (const rel of ALLOWED) rows.push([base, rel, 'allowed']);
    for (const rel of ANCESTORS) rows.push([base, rel, 'ancestor']);
  }
  for (const [base, rel] of rows) paths.push(rel ? path.join(base, rel) : base);
  const got = judge(home, paths);
  for (const [base, rel, want] of rows) {
    const p = rel ? path.join(base, rel) : base;
    const g = got[p];
    const shown = `${base === bases[0] ? '' : `[${base}] `}~/.gemini${rel ? `/${rel}` : ''}`;
    if (want === 'denied') ok(`${shown} is denied`, g.denied === true && g.safe === 403, JSON.stringify(g));
    else ok(`${shown} is ${want}`, g.denied === false, JSON.stringify(g));
  }
  return got;
}

// Plain HOME.
{
  const home = fs.realpathSync(tempDir('acs-gemini-allow-'));
  seed(path.join(home, '.gemini'));
  put(path.join(home, '.claude', 'CLAUDE.md'));
  const got = table('plain HOME', home, [path.join(home, '.gemini')]);
  ok('GEMINI.md resolves as safe', got[path.join(home, '.gemini', 'GEMINI.md')].safe === 'ok');
  ok('config/skills.json resolves as safe', got[path.join(home, '.gemini', 'config', 'skills.json')].safe === 'ok');
  const other = judge(home, [path.join(home, '.claude', 'CLAUDE.md'), path.join(home, '.geminix', 'a.md')]);
  ok('a path outside ~/.gemini is untouched by the allow list (~/.claude/CLAUDE.md)', other[path.join(home, '.claude', 'CLAUDE.md')].denied === false);
  ok('a sibling folder whose name starts with .gemini is not inside it', other[path.join(home, '.geminix', 'a.md')].denied === false);
  fs.rmSync(home, { recursive: true, force: true });
}

// Symlinked HOME: both the typed and the real spelling are inside ~/.gemini.
{
  const root = fs.realpathSync(tempDir('acs-gemini-allow-link-'));
  const real = path.join(root, 'real-home');
  const linked = path.join(root, 'home-link');
  seed(path.join(real, '.gemini'));
  fs.symlinkSync(real, linked);
  table('symlinked HOME (typed and real spellings)', linked, [path.join(linked, '.gemini'), path.join(real, '.gemini')]);
  fs.rmSync(root, { recursive: true, force: true });
}

// ~/.gemini is itself a link into a dotfiles folder: its real location counts too.
{
  const root = fs.realpathSync(tempDir('acs-gemini-allow-dot-'));
  const home = path.join(root, 'home');
  const dot = path.join(root, 'dotfiles', 'gemini');
  seed(dot);
  fs.mkdirSync(home, { recursive: true });
  fs.symlinkSync(dot, path.join(home, '.gemini'));
  const got = table('~/.gemini linked into a dotfiles folder', home, [path.join(home, '.gemini'), dot]);
  ok('GEMINI.md through the link resolves as safe', got[path.join(home, '.gemini', 'GEMINI.md')].safe === 'ok');
  ok('settings.json through the link is refused', got[path.join(home, '.gemini', 'settings.json')].safe === 403);
  fs.rmSync(root, { recursive: true, force: true });
}

// A ~/.gemini linked to HOME is unsafe; its real location must not put all of HOME on the allow list's terms.
{
  const home = fs.realpathSync(tempDir('acs-gemini-allow-unsafe-'));
  put(path.join(home, '.claude', 'CLAUDE.md'));
  fs.symlinkSync(home, path.join(home, '.gemini'));
  const got = judge(home, [path.join(home, '.claude', 'CLAUDE.md')]);
  console.log('\n~/.gemini linked to HOME');
  ok('~/.claude/CLAUDE.md is not denied by the allow list', got[path.join(home, '.claude', 'CLAUDE.md')].denied === false, JSON.stringify(got));
  fs.rmSync(home, { recursive: true, force: true });
}

assertRealHomesUnchanged(realBefore, ok);
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
