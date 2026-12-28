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
 *   - a registry file linked to a differently named target: edits to the
 *     target pass; a link to a folder counts as a folder
 *   - the roots.json watch survives its own error
 *   - reviews/ is never walked for registry files
 *   - a large root's off-path walks start at most once per cooldown: a change
 *     inside it gets exactly one trailing walk, on a timer that does not keep
 *     the process alive, and a roots.json change lets the next walk start at once;
 *     the trailing walk's file list, deletions and indexing flag match an
 *     immediate walk's
 *   - a finished walk remakes the watches only where edit folders are watched
 *     flat (a pending change carried over); with native recursive watches it
 *     closes and opens nothing unless a folder to watch appeared or went, and
 *     a roots.json change re-aims both kinds
 */
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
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
// A registry file linked to a target under another name (tests/roots-routes.mjs builds the same shape).
put(path.join(proj, 'deep', 't.md'), '# linked target\n');
fs.mkdirSync(path.join(proj, 'linked'), { recursive: true });
fs.symlinkSync(path.join(proj, 'deep', 't.md'), path.join(proj, 'linked', 'CLAUDE.md'));
fs.mkdirSync(path.join(proj, 'app', 'dist'), { recursive: true });
fs.mkdirSync(path.join(proj, 'app', 'tmp'), { recursive: true });
const skills = path.join(home, '.claude', 'skills');
put(path.join(skills, 'demo', 'SKILL.md'), '---\nname: demo\ndescription: d\n---\n');
const hooks = path.join(home, '.claude', 'hooks');
put(path.join(hooks, 'guard.sh'), '#!/bin/sh\n');
const memory = path.join(home, '.claude', 'projects', '-code-proj', 'memory');
put(path.join(memory, 'MEMORY.md'), '- fact\n');
// 30 repos with a CLAUDE.md each: large once the entry cap is set below that.
const big = path.join(home, 'code', 'big');
for (let i = 0; i < 30; i++) put(path.join(big, `r${String(i).padStart(2, '0')}`, 'CLAUDE.md'), `# ${i}\n`);
const writeRoots = (dirs) => {
  fs.mkdirSync(path.join(home, '.agent-config-studio'), { recursive: true });
  fs.writeFileSync(path.join(home, '.agent-config-studio', 'roots.json'), JSON.stringify({
    version: 1, roots: dirs.map((p) => ({ id: path.basename(p), path: p, label: path.basename(p), access: 'edit' })),
  }));
};
writeRoots([proj]);

// Every fs.watch the watcher makes, with the listener it was given. lib/watch.js
// calls fs.watch on the same module object, so this sees them all.
const made = [];
const realWatch = fs.watch;
fs.watch = (dir, opts, listener) => {
  const handle = realWatch(dir, opts, () => {});
  made.push({ dir, opts, handle, listener, closed: false });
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
let published = null;
const watcher = createWatcher(() => { fired++; }, { debounceMs: DEBOUNCE, known: () => published });
published = (await import('../lib/watch.js')).snapshotOf(reg.buildRegistry());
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
const target = path.join(proj, 'deep', 't.md');
ok('f1 the registry publishes a linked CLAUDE.md under its target\'s path', published.has(target), [...published.keys()].join(', '));
ok('f1 an in-place edit of that target passes', await passes(proj, 'change', rel('deep', 't.md')));
ok('f1 …through the published paths, not the name', !isEditFolderChange(proj, 'change', rel('deep', 't.md'))
   && isEditFolderChange(proj, 'change', rel('deep', 't.md'), published));
ok('f1 another .md beside it still triggers nothing', !(await passes(proj, 'change', rel('deep', 'notes.md'))));
fs.symlinkSync(path.join(proj, 'app'), path.join(proj, 'dirlink'));
ok('f3 installing a link to a folder passes', await passes(proj, 'rename', 'dirlink'));
fs.symlinkSync(path.join(proj, 'app', 'package-lock.json'), path.join(proj, 'filelink'));
ok('f3 …a link to a non-registry file does not', !(await passes(proj, 'rename', 'filelink')));
fs.unlinkSync(path.join(proj, 'dirlink'));
fs.unlinkSync(path.join(proj, 'filelink'));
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
{
  const { watchRoots } = await import('../server.js');
  const studio = path.join(home, '.agent-config-studio');
  const rootsWatch = watchRoots(() => {});
  const w = at(studio);
  let threw2 = null;
  try { w.handle.emit('error', new Error('EMFILE')); } catch (e) { threw2 = e; }
  ok('f2 an error on the roots.json watch does not throw', w && threw2 === null, threw2?.message || String(Boolean(w)));
  ok('f2 …the roots.json watch closes only its own handle', w?.closed && at(proj) && at(memory));
  rootsWatch.close();
}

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

// 4. Off-path walks of a large root, under a 1 s cooldown.
const { WALK_LIMITS } = await import('../lib/walk-budget.js');
const { snapshotOf, diffSnapshots } = await import('../lib/watch.js');
const ENTRY_CAP = WALK_LIMITS.maxEntries;
const COOLDOWN = 1000;
reg.WALK_COOLDOWN.ms = COOLDOWN;
WALK_LIMITS.maxEntries = 10;
writeRoots([proj, big]);
const walksDone = [];
const walkInfo = [];
reg.onWalkDone((root, info) => { if (root === big) { walksDone.push(Date.now()); walkInfo.push(info); } });
const until = async (cond, ms) => { const t = Date.now(); while (!cond() && Date.now() - t < ms) await wait(20); return cond(); };
const change = () => { reg.staleLargeWalks(); reg.buildRegistry(); };

const t0 = Date.now();
reg.buildRegistry();
ok('4 the first walk of a large root is not delayed', await until(() => walksDone.length === 1, COOLDOWN / 2) && walksDone[0] - t0 < COOLDOWN / 2,
   String(walksDone.map((t) => t - t0)));
change();
change();
change();
await wait(COOLDOWN / 4);
ok('4 a change inside the cooldown starts no walk yet', walksDone.length === 1, String(walksDone.length));
await until(() => walksDone.length >= 2, COOLDOWN * 2);
ok('4 …it gets a walk when the cooldown ends', walksDone.length === 2 && walksDone[1] - t0 >= COOLDOWN, String(walksDone.map((t) => t - t0)));
await wait(COOLDOWN * 1.5);
ok('4 …exactly one, for three changes', walksDone.length === 2, String(walksDone.length));

change();
ok('4 a change after the cooldown has run out walks at once', await until(() => walksDone.length === 3, COOLDOWN / 2), String(walksDone.length));
change();
await wait(COOLDOWN / 4);
ok('4 the next change waits out the cooldown again', walksDone.length === 3, String(walksDone.length));
const t1 = Date.now();
reg.resetWalkCooldown();
reg.buildRegistry();
ok('4 after a roots reset the walk starts at once', await until(() => walksDone.length === 4, COOLDOWN / 2) && walksDone[3] - t1 < COOLDOWN / 2,
   String(walksDone.map((t) => t - t1)));
await wait(COOLDOWN * 1.5);
ok('4 …and the cancelled trailing walk does not run as well', walksDone.length === 4, String(walksDone.length));
WALK_LIMITS.maxEntries = ENTRY_CAP;

// The trailing walk does the same work as an immediate one. The root stays
// large; with the cap back, its walks are complete.
const onDisk = () => {
  const out = [];
  const visit = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) visit(p); else if (e.name === 'CLAUDE.md') out.push(p);
  } };
  visit(big);
  return out.sort();
};
const underBig = () => [...(snapshotOf(reg.buildRegistry())).keys()].filter((p) => p.startsWith(big + path.sep)).sort();
reg.resetWalkCooldown();
let n = walksDone.length;
change();
await until(() => walksDone.length === n + 1, COOLDOWN * 3);
const before = underBig();
ok('4 an immediate complete walk lists exactly what is on disk, as the first full index', walksDone.length === n + 1
   && JSON.stringify(before) === JSON.stringify(onDisk()) && walkInfo.at(-1).indexing === true,
   `${walksDone.length - n} ${walkInfo.at(-1)?.indexing} ${before.length}/${onDisk().length}`);
const added = path.join(big, 'extra', 'CLAUDE.md');
const deleted = path.join(big, 'r05', 'CLAUDE.md');
put(added, '# extra\n');
fs.rmSync(deleted);
n = walksDone.length;
change();
await wait(COOLDOWN / 4);
ok('4 an add and a delete inside the cooldown start no walk yet', walksDone.length === n, String(walksDone.length - n));
await until(() => walksDone.length === n + 1, COOLDOWN * 3);
const after = underBig();
const d = diffSnapshots(new Map(before.map((p) => [p, 0])), new Map(after.map((p) => [p, 0])));
ok('4 the trailing walk lists exactly what is on disk', walksDone.length === n + 1 && JSON.stringify(after) === JSON.stringify(onDisk()),
   `${walksDone.length - n} ${after.length}/${onDisk().length}`);
ok('4 …adding the new file and removing exactly the deleted one', JSON.stringify(d.added) === JSON.stringify([added])
   && JSON.stringify(d.removed) === JSON.stringify([deleted]), JSON.stringify(d));
ok('4 …and is not an index filling in', walkInfo.at(-1).indexing === false, String(walkInfo.at(-1)?.indexing));
reg.resetWalkCooldown();
n = walksDone.length;
change();
await until(() => walksDone.length === n + 1, COOLDOWN * 3);
ok('4 an immediate walk after it finds the same list and indexing flag', JSON.stringify(underBig()) === JSON.stringify(after)
   && walkInfo.at(-1).indexing === false);
// A trailing walk cut by the entry cap: what it did not reach is kept from
// the last walk, unless it is really gone (lib/registry.js keepUnreached).
const unreached = path.join(big, 'r29', 'CLAUDE.md');
fs.rmSync(unreached);
WALK_LIMITS.maxEntries = 10;
n = walksDone.length;
change();
await wait(COOLDOWN / 4);
ok('4 a deletion inside the cooldown starts no walk yet', walksDone.length === n, String(walksDone.length - n));
await until(() => walksDone.length === n + 1, COOLDOWN * 3);
const cut = underBig();
ok('4 a cut trailing walk keeps every file it did not reach and drops only the deleted one',
   walksDone.length === n + 1 && JSON.stringify(cut) === JSON.stringify(onDisk()) && !cut.includes(unreached),
   `${walksDone.length - n} ${cut.length}/${onDisk().length}`);
WALK_LIMITS.maxEntries = ENTRY_CAP;

// The trailing walk's timer must not keep a process alive: one that has
// nothing left but a 60 s deferral exits at once.
const child = spawnSync(process.execPath, ['--input-type=module', '-e', `
  const reg = await import(${JSON.stringify(new URL('../lib/registry.js', import.meta.url).href)});
  const { WALK_LIMITS } = await import(${JSON.stringify(new URL('../lib/walk-budget.js', import.meta.url).href)});
  reg.WALK_COOLDOWN.ms = 60_000;
  WALK_LIMITS.maxEntries = 10;
  const first = new Promise((r) => reg.onWalkDone(r));
  reg.buildRegistry();
  await first;
  reg.staleLargeWalks();
  reg.buildRegistry();
  console.log('deferred');
`], { env: { ...process.env, HOME: home }, encoding: 'utf8', timeout: 20_000 });
ok('4 a pending trailing walk does not keep the process alive', child.status === 0 && child.stdout.includes('deferred') && !child.error,
   `${child.status} ${child.error?.code || ''} ${child.stderr.slice(-300)}`);

// 8. Across re-aims (liveWatcher): a finished walk remakes the watches only
// where edit folders are watched flat; a roots.json change always does.
{
  const { liveWatcher } = await import('../lib/watch.js');
  const start = (nativeRecursive) => {
    const from = made.length;
    const state = { fired: 0, rebuilt: 0 };
    state.lw = liveWatcher(() => { state.fired++; }, { debounceMs: DEBOUNCE, nativeRecursive });
    state.first = made.slice(from);
    // What startStudio does when a walk finishes: afterWalk, then the rebuild.
    state.off = reg.onWalkDone((root) => { if (root === big) { state.lw.afterWalk(); state.rebuilt++; } });
    return state;
  };
  const walkBig = async (state) => {
    reg.resetWalkCooldown();
    const n = state.rebuilt;
    change();
    return until(() => state.rebuilt === n + 1, COOLDOWN * 3);
  };

  const nat = start(true);
  ok('8 native: each edit folder is one recursive watch', nat.first.some((m) => m.dir === big && m.opts?.recursive)
     && !nat.first.some((m) => m.dir.startsWith(big + path.sep)), nat.first.map((m) => m.dir).join(', '));
  const madeBefore = made.length;
  nat.first.find((m) => m.dir === big).listener('change', rel('r00', 'CLAUDE.md'));
  ok('8 native: a walk finishes and the rebuild runs', await walkBig(nat), String(nat.rebuilt));
  ok('8 native: …without closing or making any watch', made.length === madeBefore && nat.first.every((m) => !m.closed)
     && nat.lw.count === nat.first.length, `${made.length - madeBefore} made, ${nat.first.filter((m) => m.closed).length} closed`);
  await wait(SETTLE);
  ok('8 native: …and a change already in the debounce still fires, once', nat.fired === 1, String(nat.fired));
  ok('8 native: afterWalk says it remade nothing', nat.lw.afterWalk() === false && made.length === madeBefore);
  // A folder the watcher would watch appears mid-session: the next walk re-aims, once.
  const agents = path.join(home, '.claude', 'agents');
  const newMemory = path.join(home, '.claude', 'projects', '-code-late', 'memory');
  fs.mkdirSync(agents, { recursive: true });
  fs.mkdirSync(newMemory, { recursive: true });
  const appearBefore = made.length;
  const beforeAppear = made.filter((m) => !m.closed);
  beforeAppear.find((m) => m.dir === big).listener('change', rel('r01', 'CLAUDE.md'));
  ok('8 native: a walk after a watched folder appears re-aims', await walkBig(nat), String(nat.rebuilt));
  const appeared = made.slice(appearBefore);
  ok('8 native: …the new folders are watched and the old watches closed', [agents, newMemory].every((d) => appeared.some((m) => m.dir === d && !m.closed))
     && beforeAppear.every((m) => m.closed) && appeared.length === nat.lw.count, appeared.map((m) => m.dir).join(', '));
  await wait(SETTLE);
  ok('8 native: …carrying the pending change, which fires once', nat.fired === 2, String(nat.fired));
  ok('8 native: …and the walk after that remakes nothing', nat.lw.afterWalk() === false && made.length === appearBefore + appeared.length);
  nat.off();
  nat.lw.close();

  const flat = start(false);
  ok('8 flat: walked folders under a large root are watched flat', flat.first.some((m) => m.dir === path.join(big, 'r00') && !m.opts?.recursive)
     && !flat.first.some((m) => m.opts?.recursive && m.dir === big), flat.first.map((m) => m.dir).join(', '));
  flat.first.find((m) => m.dir === proj).listener('change', rel('app', 'CLAUDE.md'));
  const flatBefore = made.length;
  ok('8 flat: a walk finishes and the rebuild runs', await walkBig(flat), String(flat.rebuilt));
  const remade = made.slice(flatBefore);
  ok('8 flat: …every old watch is closed and new ones made', flat.first.every((m) => m.closed) && remade.length === flat.lw.count
     && remade.length > 0 && remade.every((m) => !m.closed), `${remade.length} made, count ${flat.lw.count}`);
  await wait(SETTLE);
  ok('8 flat: …and the change pending at the re-aim fires once, from the new watcher', flat.fired === 1, String(flat.fired));
  flat.off();

  // roots.json drops the large root: both kinds of watcher re-aim at the new list.
  for (const kind of ['flat', 'native']) {
    const state = kind === 'flat' ? flat : start(true);
    state.off();
    // The only watcher open now is this one.
    const old = made.filter((m) => !m.closed);
    writeRoots([proj]);
    const from = made.length;
    let walkedMidRebuild = null;
    await state.lw.reaim(async () => {
      walkedMidRebuild = state.lw.afterWalk();
      ok(`8 ${kind}: nothing is watched while the rebuild runs`, state.lw.count === 0 && old.every((m) => m.closed), String(state.lw.count));
      reg.resetWalkCooldown();
      reg.buildRegistry();
    });
    const now = made.slice(from);
    ok(`8 ${kind}: a roots.json change closes the old watches and makes new ones`, now.length === state.lw.count && now.length > 0
       && now.every((m) => !m.closed), `${now.length} made, count ${state.lw.count}`);
    ok(`8 ${kind}: …aimed at the new folder list`, now.some((m) => m.dir === proj) && !now.some((m) => m.dir === big || m.dir.startsWith(big + path.sep)),
       now.map((m) => m.dir).join(', '));
    ok(`8 ${kind}: …and a walk landing mid-rebuild opened nothing of its own`, walkedMidRebuild === false);
    state.lw.close();
    ok(`8 ${kind}: after close(), a walk or a re-aim opens nothing`, state.lw.afterWalk() === false
       && (await state.lw.reaim(async () => {}), state.lw.count === 0) && made.length === from + now.length);
    writeRoots([proj, big]);
  }
}

fs.watch = realWatch;
for (const m of made) { try { m.handle.close(); } catch {} }
assertRealHomesUnchanged(realBefore, ok);
fs.rmSync(home, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
