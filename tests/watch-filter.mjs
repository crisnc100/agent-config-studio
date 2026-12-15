/**
 * The file watcher (lib/watch.js) on a temp HOME with one edit folder. Events
 * are handed to the listeners fs.watch was given, so the run does not depend
 * on how fast or whether the OS delivers them; the folders and files they
 * name are real.
 *
 *   - under an edit folder only registry files pass, plus a rename whose path
 *     is now a directory or is gone, and an event with no filename
 *   - skill, hook and auto-memory watches keep the noise filter they had
 *   - a watch that errors is closed alone; the others keep working
 *   - a change still in the debounce when the watcher closes is carried over
 *   - reviews/ is never walked for registry files
 */
import fs from 'node:fs';
import path from 'node:path';
import { snapshotRealHomes, assertRealHomesUnchanged } from './real-home.mjs';
import { tempDir } from './fixtures/cleanup.mjs';

const realBefore = snapshotRealHomes();
const home = fs.realpathSync(tempDir('acs-watch-filter-'));
process.env.HOME = home;
process.env.ACS_SUITE = 'offline';
delete process.env.CODEX_HOME;

let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ok   ${name}`); }
  else { fail++; console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`); }
};
console.log('\nwatch-filter');

const put = (p, body = 'x\n') => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, body); };
const proj = path.join(home, 'code', 'proj');
put(path.join(proj, 'app', 'CLAUDE.md'), '# app\n');
put(path.join(proj, 'app', 'src', 'index.js'));
put(path.join(proj, 'app', 'package-lock.json'));
put(path.join(proj, 'reviews', 'x', 'report.md'));
put(path.join(proj, 'reviews', 'x', 'CLAUDE.md'), '# not a project\n');
fs.mkdirSync(path.join(proj, 'app', 'dist'), { recursive: true });
fs.mkdirSync(path.join(proj, 'app', 'tmp'), { recursive: true });
const skills = path.join(home, '.claude', 'skills');
put(path.join(skills, 'demo', 'SKILL.md'), '---\nname: demo\ndescription: d\n---\n');
const hooks = path.join(home, '.claude', 'hooks');
put(path.join(hooks, 'guard.sh'), '#!/bin/sh\n');
const memory = path.join(home, '.claude', 'projects', '-code-proj', 'memory');
put(path.join(memory, 'MEMORY.md'), '- fact\n');
fs.mkdirSync(path.join(home, '.agent-config-studio'), { recursive: true });
fs.writeFileSync(path.join(home, '.agent-config-studio', 'roots.json'), JSON.stringify({
  version: 1, roots: [{ id: 'proj', path: proj, label: 'proj', access: 'edit' }],
}));

// Every fs.watch the watcher makes, with the listener it was given. lib/watch.js
// calls fs.watch on the same module object, so this sees them all.
const made = [];
const realWatch = fs.watch;
fs.watch = (dir, opts, listener) => {
  const handle = realWatch(dir, opts, () => {});
  made.push({ dir, handle, listener, closed: false });
  const close = handle.close.bind(handle);
  handle.close = () => { made.find((m) => m.handle === handle).closed = true; close(); };
  return handle;
};

const { createWatcher, isEditFolderChange } = await import('../lib/watch.js');
const reg = await import('../lib/registry.js');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const DEBOUNCE = 30;
const SETTLE = DEBOUNCE * 4;

let fired = 0;
const watcher = createWatcher(() => { fired++; }, { debounceMs: DEBOUNCE });
const at = (dir) => made.find((m) => m.dir === dir && !m.closed);
// Fires one event at the listener on `dir` and reports whether a change came through.
const passes = async (dir, event, filename) => {
  const before = fired;
  at(dir).listener(event, filename);
  await wait(SETTLE);
  return fired > before;
};

ok('the edit folder, a skill tree, the hooks dir and an auto-memory dir are watched',
   [proj, skills, hooks, memory].every((d) => at(d)), made.map((m) => m.dir).join(', '));

// 1. Only registry files pass under an edit folder.
const rel = (...p) => path.join(...p);
for (const name of ['CLAUDE.md', 'AGENTS.md', '.mcp.json', '.worktrees.conf']) {
  ok(`1 a write to ${name} under the edit folder passes`, await passes(proj, 'change', rel('app', name)));
}
for (const f of [rel('reviews', 'x', 'report.md'), rel('app', 'src', 'index.js'), rel('app', 'package-lock.json'),
  rel('app', 'dist', 'bundle.js'), rel('app', 'tmp', 'scratch.txt')]) {
  ok(`1 a write to ${f} under the edit folder triggers nothing`, !(await passes(proj, 'change', f)));
}
ok('1 …nor does creating a file that is still there (a rename event)',
   !(await passes(proj, 'rename', rel('app', 'src', 'index.js'))));
ok('1 a CLAUDE.md under node_modules is still noise', !(await passes(proj, 'change', rel('app', 'node_modules', 'x', 'CLAUDE.md'))));

// 2. Folder moves and deletions, and a missing filename.
ok('2 a rename whose path is now a directory passes', await passes(proj, 'rename', rel('app', 'src')));
ok('2 a rename whose path is gone passes', await passes(proj, 'rename', rel('moved-away')));
ok('2 a change event on a directory does not', !(await passes(proj, 'change', rel('app', 'src'))));
ok('2 a null filename passes', await passes(proj, 'rename', null));
ok('2 an empty filename passes', await passes(proj, 'change', ''));
ok('2 the helper agrees: a rename of an existing file does not pass',
   isEditFolderChange(proj, 'rename', rel('app', 'package-lock.json')) === false
   && isEditFolderChange(proj, 'rename', rel('app')) === true);

// 3. Other watches keep the noise filter: non-registry names still pass there.
ok('3 a SKILL.md reference file still triggers', await passes(skills, 'change', rel('demo', 'reference.md')));
ok('3 a hook script still triggers', await passes(hooks, 'change', 'guard.sh'));
ok('3 a memory file still triggers', await passes(memory, 'change', 'fact.md'));
ok('3 …and noise there is still filtered', !(await passes(skills, 'change', rel('demo', 'run.log'))));

// 5. An errored watch is closed alone, without crashing anything.
const errored = at(hooks);
let threw = null;
try { errored.handle.emit('error', new Error('EMFILE')); } catch (e) { threw = e; }
ok('5 a watch error does not throw', threw === null, threw?.message);
ok('5 …the errored watch is closed', errored.closed);
ok('5 …and the rest keep working', await passes(proj, 'change', rel('app', 'CLAUDE.md'))
   && await passes(memory, 'change', 'fact.md'));

// 6. A change still in the debounce at close() is carried to the next watcher.
ok('6 close() with nothing pending says so', watcher.close() === false);
let firedA = 0;
const a = createWatcher(() => { firedA++; }, { debounceMs: DEBOUNCE });
at(proj).listener('change', rel('app', 'CLAUDE.md'));
const pending = a.close();
ok('6 close() inside the debounce reports the pending change', pending === true);
let firedB = 0;
const b = createWatcher(() => { firedB++; }, { debounceMs: DEBOUNCE, pending });
await wait(SETTLE);
ok('6 …which the next watcher passes on, once', firedA === 0 && firedB === 1, `${firedA} ${firedB}`);
const c = createWatcher(() => { firedB++; }, { debounceMs: DEBOUNCE });
await wait(SETTLE);
ok('6 a watcher made with nothing pending fires nothing', firedB === 1, String(firedB));
b.close(); c.close();

// 7. reviews/ is never walked for registry files.
const listed = [...(await import('../lib/watch.js')).snapshotOf(reg.buildRegistry()).keys()];
ok('7 the project CLAUDE.md is listed', listed.includes(path.join(proj, 'app', 'CLAUDE.md')), listed.join(', '));
ok('7 a CLAUDE.md under reviews/ is not', !listed.some((p) => p.includes(`${path.sep}reviews${path.sep}`)), listed.join(', '));

fs.watch = realWatch;
for (const m of made) { try { m.handle.close(); } catch {} }
assertRealHomesUnchanged(realBefore, ok);
fs.rmSync(home, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
