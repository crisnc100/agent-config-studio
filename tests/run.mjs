/**
 * Runs the test files tests/SUITE puts in one group, or (--local) everything
 * ./verify.sh owns, in list order, one process per file.
 *
 *   node tests/run.mjs <group> | --local  [--list] [--jobs N] [--file-timeout S] [--root <dir>]
 *
 * --list prints the files it would run, in order, and runs nothing. --root
 * points at another tree holding tests/SUITE (tests/suite-coverage.mjs and
 * tests/run-jobs.mjs run this against fixture trees).
 *
 * It stops at the first file that fails and exits with that file's code, as
 * `set -e` did. Each file's output goes straight to the terminal as it runs.
 *
 * --jobs N (N > 1) runs up to N files at once. Each file's stdout and stderr
 * go to one temp file (so their interleaving survives and a chatty test
 * costs disk, not memory) and are printed whole when that file's turn comes
 * in run order, so the log reads like a serial run. Files marked `serial`
 * run one at a time before the rest, and print first. A failure starts no
 * new file; the files already running finish and print, the files not run
 * are named, and the exit code is the first failing file's in list order.
 * A failed run sets the exit code and returns rather than calling
 * process.exit(), which would drop output still queued for a slow stdout.
 *
 * Each file runs as its own process group with stdin from /dev/null (a
 * test that reads stdin finishes rather than waiting on the terminal), and
 * has --file-timeout S seconds (or ACS_TEST_FILE_TIMEOUT; default 600) to
 * finish. A file past its limit is stopped with every process it started and
 * fails the run like any failing file. Ctrl-C on the runner stops them too.
 *
 * A selection that names no file is refused, never a pass: a
 * typo in a group name in ci.yml must turn the job red, not green with zero
 * tests. So is a malformed list or a listed file that is missing, before any
 * file runs.
 *
 * Group runs (`<group>`) give each child its own empty decoy HOME (and unset
 * CODEX_HOME, GROK_HOME, CLAUDE_CONFIG_DIR, ZDOTDIR, WT_HOME) so outside
 * writers in the real home cannot break the run while any test that writes to
 * its home still fails by name. The runner snapshots the real home before and
 * after a group run and prints any differences as notes without failing.
 * Only the offline group defaults an unset or empty ACS_SUITE to offline
 * so live containment checks stay out of the decoy HOME. Nonempty values
 * pass through. `--local` keeps HOME and ACS_SUITE for verify.sh's live checks.
 * Every run unsets ACS_BUILDER in each child.
 *
 * Node 20.0.0 runs this in CI: no API newer than that.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compareRealHomes, snapshotRealHomes } from './real-home.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const LANES = ['local', 'manual', 'helper'];
const GROUP = /^[a-z0-9][a-z0-9-]*$/;
const HOME_OVERRIDE_VARS = ['CODEX_HOME', 'GROK_HOME', 'CLAUDE_CONFIG_DIR', 'ZDOTDIR', 'WT_HOME'];

const DEFAULT_FILE_TIMEOUT_SECS = 600;

// Each running file's process group, stopped when the runner exits: a detached group no longer gets the terminal's Ctrl-C.
const activeGroups = new Set();
function groupAlive(pid) {
  try { process.kill(-pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}
const settle = (ms) => new Promise((res) => setTimeout(res, ms));
async function stopGroup(pid, graceMs = 5000) {
  try { process.kill(-pid, 'SIGTERM'); } catch {}
  for (const t = Date.now(); groupAlive(pid) && Date.now() - t < graceMs;) await settle(50);
  if (!groupAlive(pid)) return;
  try { process.kill(-pid, 'SIGKILL'); } catch {}
  for (const t = Date.now(); groupAlive(pid) && Date.now() - t < 2000;) await settle(50);
}
let groupSweepInstalled = false;
function ensureGroupSweep() {
  if (groupSweepInstalled) return;
  groupSweepInstalled = true;
  // Reached with groups still running only on an exit no signal led to; nothing can be awaited here, so no grace.
  process.on('exit', () => { for (const pid of activeGroups) { try { process.kill(-pid, 'SIGKILL'); } catch {} } });
  installSignalExit();
}
// A stopped runner stops its groups before it exits, escalating to SIGKILL, since nothing else can reach a detached
// group. The grace is shorter than review.mjs's 5 s, so a close that stops this runner on its deadline sees it finish
// before the close's own SIGKILL lands on it.
const SIGNAL_GRACE_MS = 2000;
const stopAllGroups = () => Promise.all([...activeGroups].map((pid) => stopGroup(pid, SIGNAL_GRACE_MS)));

/**
 * Runs one test file to completion or to its limit. Resolves { status, signal,
 * timedOut } or { error }; a timed-out file resolves only once its whole group
 * is gone.
 */
function runFile(root, file, { stdout, stderr, env, limitSecs }) {
  ensureGroupSweep();
  return new Promise((resolve) => {
    let child;
    // ask-model --build sets ACS_BUILDER, under which review.mjs and ask-model refuse to run; many tests run both, so a
    // builder running this suite gets a test env without it.
    const opts = { cwd: root, stdio: ['ignore', stdout, stderr], detached: true, env: { ...(env ?? process.env) } };
    delete opts.env.ACS_BUILDER;
    try {
      child = spawn(process.execPath, [path.join(root, file)], opts);
    } catch (error) {
      resolve({ error });
      return;
    }
    let settled = false;
    let stopping = null;
    const pid = child.pid;
    if (pid) activeGroups.add(pid);
    // setTimeout fires at once past 2^31-1 ms (about 24 days), so a huge limit is held there.
    const timer = setTimeout(() => { stopping = stopGroup(pid); }, Math.min(limitSecs * 1000, 2 ** 31 - 1));
    const done = async (r) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (stopping) await stopping;
      activeGroups.delete(pid);
      resolve({ ...r, timedOut: !!stopping });
    };
    child.once('error', (error) => done({ error }));
    child.once('close', (status, signal) => done({ status, signal }));
  });
}
// 124 is timeout(1)'s exit code for a command it stopped.
const TIMED_OUT = 124;
const secsText = (s) => (s >= 60 && s % 60 === 0 ? `${s / 60} min` : `${s} s`);
const timeoutWhy = (limitSecs, secs) => `timed out after ${secsText(limitSecs)} (ran ${secs}s); stopped it and every process it started (--file-timeout or ACS_TEST_FILE_TIMEOUT changes the limit)`;

const activeDecoys = new Set();
function removeDecoy(dir) {
  if (!dir) return;
  activeDecoys.delete(dir);
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
}
function sweepDecoys() {
  for (const dir of [...activeDecoys]) removeDecoy(dir);
}
let signalExitInstalled = false;
let signalStopping = false;
function installSignalExit() {
  if (signalExitInstalled) return;
  signalExitInstalled = true;
  for (const [sig, n] of [['SIGINT', 2], ['SIGTERM', 15]]) {
    process.on(sig, () => {
      if (signalStopping) return;
      signalStopping = true;
      stopAllGroups().then(() => process.exit(128 + n));
    });
  }
}

let sweepInstalled = false;
function ensureSweepInstalled() {
  if (sweepInstalled) return;
  sweepInstalled = true;
  process.on('exit', sweepDecoys);
  installSignalExit();
}

function createDecoyHome() {
  ensureSweepInstalled();
  const raw = fs.mkdtempSync(path.join(os.tmpdir(), 'acs-decoy-home-'));
  let dir = raw;
  try { dir = fs.realpathSync(raw); } catch {}
  activeDecoys.add(dir);
  return dir;
}

function childEnv(decoy, group) {
  const env = { ...process.env, HOME: decoy };
  if (group === 'offline' && !env.ACS_SUITE) env.ACS_SUITE = 'offline';
  for (const k of HOME_OVERRIDE_VARS) delete env[k];
  return env;
}

/** Relative paths left in a decoy HOME: files, links, empty dirs, and unreadable entries. */
function listDecoyLeaks(root, limit = 20) {
  const found = [];
  let total = 0;
  const walk = (dir, prefix) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); }
    catch (e) {
      total++;
      if (found.length < limit) found.push(prefix ? `${prefix}/ (${e.code || 'unreadable'})` : `(decoy HOME unreadable: ${e.code || e.message})`);
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    if (prefix && entries.length === 0) {
      total++;
      if (found.length < limit) found.push(`${prefix}/`);
      return;
    }
    for (const d of entries) {
      const rel = prefix ? `${prefix}/${d.name}` : d.name;
      if (d.isDirectory()) {
        if (d.name === '.git') {
          total++;
          if (found.length < limit) found.push(`${rel}/`);
        } else {
          walk(path.join(dir, d.name), rel);
        }
      } else {
        total++;
        if (found.length < limit) found.push(rel);
      }
    }
  };
  walk(root, '');
  return { found, total };
}

function formatLeaks({ found, total }) {
  return total > found.length
    ? `${found.join(', ')} (+${total - found.length} more)`
    : found.join(', ');
}

function observeRealHomes() {
  try {
    return { snap: snapshotRealHomes(), error: null };
  } catch (e) {
    return { snap: null, error: e };
  }
}

function printRealHomeNotes(diffs) {
  if (!diffs.length) return;
  console.log('\n=== real-home note (not attributable to a test; each file ran in its own decoy HOME):');
  for (const d of diffs.slice(0, 20)) console.log(`  note ${d}`);
  if (diffs.length > 20) console.log(`  note ... and ${diffs.length - 20} more`);
}

function reportRealHomeNotes(before) {
  if (!before) return;
  if (before.error) {
    printRealHomeNotes([`real-home observation skipped (before-snapshot error: ${before.error.code || before.error.message || before.error})`]);
    return;
  }
  try {
    const { content, names, notes } = compareRealHomes(before.snap, snapshotRealHomes());
    printRealHomeNotes([...content, ...names, ...notes]);
  } catch (e) {
    printRealHomeNotes([`real-home observation incomplete (after-snapshot error: ${e.code || e.message || e})`]);
  }
}

/**
 * Each entry: { file, line, groups, ciOnly, serial, lane, reason }. lane is 'ci' for
 * a line with ci:<group> tokens, else one of LANES. Errors carry the line
 * number; a caller must refuse the list when there are any.
 */
export function parseSuite(text) {
  const entries = [];
  const errors = [];
  text.split('\n').forEach((raw, i) => {
    const line = i + 1;
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('#')) return;
    const hash = trimmed.search(/\s#/);
    const body = hash === -1 ? trimmed : trimmed.slice(0, hash);
    const reason = hash === -1 ? '' : trimmed.slice(hash).replace(/^\s*#\s*/, '').trim();
    const [file, ...tokens] = body.trim().split(/\s+/);
    const groups = [];
    const lanes = [];
    let ciOnly = false;
    let serial = false;
    for (const t of tokens) {
      if (t.startsWith('ci:')) {
        const g = t.slice(3);
        if (!GROUP.test(g)) errors.push(`line ${line}: "${t}" is not a group name (lowercase, digits, dashes)`);
        else if (groups.includes(g)) errors.push(`line ${line}: ${t} twice`);
        else groups.push(g);
      } else if (t === 'ci-only') ciOnly = true;
      else if (t === 'serial') serial = true;
      else if (LANES.includes(t)) lanes.push(t);
      else errors.push(`line ${line}: unknown lane "${t}"`);
    }
    const kinds = (groups.length ? 1 : 0) + lanes.length;
    if (kinds === 0) errors.push(`line ${line}: ${file} has no lane`);
    if (kinds > 1) errors.push(`line ${line}: ${file} has more than one lane (${tokens.join(' ')})`);
    if (ciOnly && !groups.length) errors.push(`line ${line}: ci-only needs a ci:<group>`);
    // Only a gate runs files side by side, so serial means nothing on a line no gate runs.
    if (serial && !groups.length && !lanes.includes('local')) errors.push(`line ${line}: serial needs a ci:<group> or local`);
    const lane = groups.length ? 'ci' : lanes[0];
    if (lanes.length && !reason) errors.push(`line ${line}: ${file} is ${lanes[0]} and needs a reason after #`);
    entries.push({ file, line, groups, ciOnly, serial, lane, reason });
  });
  return { entries, errors };
}

/** What `--local` runs: every ci line verify.sh shares, and every local line. */
export const isLocal = (e) => (e.lane === 'ci' && !e.ciOnly) || e.lane === 'local';

function refuse(msg) {
  console.error(`run.mjs: ${msg}`);
  process.exit(2);
}

// A child killed by a signal has no status; 128+n is the shell's convention for it.
const exitCode = (status, signal) => status ?? 128 + (os.constants.signals[signal] || 0);

async function main(argv) {
  let root = path.join(HERE, '..');
  let list = false;
  let jobs = 1;
  let limitSecs = DEFAULT_FILE_TIMEOUT_SECS;
  const parseLimit = (v, from) => {
    if (!/^[0-9]*\.?[0-9]+$/.test(v || '') || !(Number(v) > 0)) refuse(`${from} needs a positive number of seconds, got ${v === undefined ? 'nothing' : `"${v}"`}`);
    return Number(v);
  };
  if (process.env.ACS_TEST_FILE_TIMEOUT != null && process.env.ACS_TEST_FILE_TIMEOUT !== '') limitSecs = parseLimit(process.env.ACS_TEST_FILE_TIMEOUT, 'ACS_TEST_FILE_TIMEOUT');
  const picks = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--list') list = true;
    else if (a === '--jobs') {
      const n = argv[++i];
      if (!/^[1-9][0-9]*$/.test(n || '')) refuse(`--jobs needs a positive whole number, got ${n === undefined ? 'nothing' : `"${n}"`}`);
      jobs = Number(n);
    } else if (a === '--file-timeout') {
      limitSecs = parseLimit(argv[++i], '--file-timeout');
    } else if (a === '--root') {
      if (!argv[i + 1]) refuse('--root needs a folder');
      root = path.resolve(argv[++i]);
    } else if (a === '--local' || !a.startsWith('-')) picks.push(a);
    else refuse(`unknown option ${a}`);
  }
  if (picks.length !== 1) refuse('usage: node tests/run.mjs <group> | --local  [--list] [--jobs N] [--file-timeout S] [--root <dir>]');
  const pick = picks[0];

  const suitePath = path.join(root, 'tests', 'SUITE');
  let text;
  try { text = fs.readFileSync(suitePath, 'utf8'); } catch (e) { refuse(`cannot read ${suitePath}: ${e.code || e.message}`); }
  const { entries, errors } = parseSuite(text);
  if (errors.length) refuse(`tests/SUITE is malformed:\n  ${errors.join('\n  ')}`);

  const chosen = pick === '--local' ? entries.filter(isLocal) : entries.filter((e) => e.groups.includes(pick));
  if (!chosen.length) {
    const known = [...new Set(entries.flatMap((e) => e.groups))].sort();
    refuse(pick === '--local'
      ? 'no file in tests/SUITE is ci (without ci-only) or local: nothing for verify.sh to run'
      : `no file in tests/SUITE is in group "${pick}" (groups: ${known.join(', ') || 'none'})`);
  }
  const missing = chosen.filter((e) => !fs.existsSync(path.join(root, e.file)));
  if (missing.length) refuse(`tests/SUITE lists files that do not exist: ${missing.map((e) => e.file).join(', ')}`);

  if (list) {
    for (const e of chosen) console.log(e.file);
    return;
  }

  const label = pick === '--local' ? 'local' : pick;
  const isolated = pick !== '--local';
  const realBefore = isolated ? observeRealHomes() : null;
  if (jobs > 1) return runSideBySide(chosen, jobs, root, label, { isolated, realBefore, limitSecs });
  const start = performance.now();
  for (const [i, e] of chosen.entries()) {
    console.log(`\n=== ${e.file} (${i + 1}/${chosen.length})`);
    const decoy = isolated ? createDecoyHome() : null;
    const t0 = performance.now();
    let r, leaks;
    try {
      r = await runFile(root, e.file, { stdout: 'inherit', stderr: 'inherit', env: decoy ? childEnv(decoy, label) : null, limitSecs });
      leaks = decoy && !r.error ? listDecoyLeaks(decoy) : { found: [], total: 0 };
    } finally {
      removeDecoy(decoy);
    }
    const secs = ((performance.now() - t0) / 1000).toFixed(1);
    if (r.error) refuse(`could not start ${e.file}: ${r.error.message}`);
    const code = r.timedOut ? TIMED_OUT : exitCode(r.status, r.signal);
    if (code !== 0 || leaks.total > 0) {
      const why = r.timedOut
        ? `${timeoutWhy(limitSecs, secs)}${leaks.total > 0 ? `; wrote to decoy HOME: ${formatLeaks(leaks)}` : ''}`
        : code !== 0 && leaks.total > 0
        ? `exit ${r.status ?? r.signal} after ${secs}s; wrote to decoy HOME: ${formatLeaks(leaks)}`
        : code !== 0
          ? `exit ${r.status ?? r.signal} after ${secs}s`
          : `wrote to decoy HOME after ${secs}s: ${formatLeaks(leaks)}`;
      console.log(`=== FAIL ${e.file}: ${why}; ${chosen.length - i - 1} file(s) not run`);
      reportRealHomeNotes(realBefore);
      process.exitCode = code || 1;
      return;
    }
    console.log(`=== ok   ${e.file}: ${secs}s`);
  }
  reportRealHomeNotes(realBefore);
  console.log(`\n=== ${label}: ${chosen.length} file(s) passed in ${((performance.now() - start) / 1000).toFixed(1)}s`);
}

function deferred() {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
}

async function runSideBySide(chosen, jobs, root, label, { isolated = false, realBefore = null, limitSecs = DEFAULT_FILE_TIMEOUT_SECS } = {}) {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acs-run-'));
  const sweep = () => { try { fs.rmSync(outDir, { recursive: true, force: true }); } catch {} };
  process.on('exit', sweep);
  installSignalExit();

  const position = new Map(chosen.map((e, i) => [e, i + 1]));
  const shared = chosen.filter((e) => !e.serial);
  const alone = chosen.filter((e) => e.serial);
  // Serial files assert wall-clock windows or change what files beside them
  // check. They run first, while the machine is quiet: after the shared
  // files, macOS's FSEvents backlog from their temp-folder churn delayed
  // tests/roots-live.mjs's watcher events past its fixed settle time.
  const order = [...alone, ...shared];
  const slots = order.map(() => deferred());
  let stopped = false;
  let fileSecs = 0;

  function runOne(k) {
    const e = order[k];
    const log = path.join(outDir, `${k}.log`);
    const fd = fs.openSync(log, 'w');
    const decoy = isolated ? createDecoyHome() : null;
    const t0 = performance.now();
    const running = runFile(root, e.file, { stdout: fd, stderr: fd, env: decoy ? childEnv(decoy, label) : null, limitSecs });
    fs.closeSync(fd);
    return running.then((r) => {
      let leaks = { found: [], total: 0 };
      try { if (decoy && !r.error) leaks = listDecoyLeaks(decoy); }
      finally { removeDecoy(decoy); }
      const secs = (performance.now() - t0) / 1000;
      fileSecs += secs;
      return { e, log, secs, leaks, ...r };
    });
  }

  async function pool(from, to, width) {
    let next = from;
    const worker = async () => {
      while (!stopped && next < to) {
        const k = next++;
        const r = await runOne(k);
        if (r.error || r.timedOut || exitCode(r.status, r.signal) !== 0 || r.leaks.total > 0) stopped = true;
        slots[k].resolve(r);
      }
    };
    await Promise.all(Array.from({ length: Math.min(width, to - from) }, worker));
  }

  const failures = [];
  const notRun = [];
  const printer = (async () => {
    for (const [k, slot] of slots.entries()) {
      const r = await slot.promise;
      if (!r) { notRun.push(order[k].file); continue; }
      console.log(`\n=== ${r.e.file} (${position.get(r.e)}/${chosen.length})`);
      await new Promise((res, rej) => {
        const s = fs.createReadStream(r.log);
        s.once('error', rej);
        s.once('end', res);
        s.pipe(process.stdout, { end: false });
      });
      fs.rmSync(r.log, { force: true });
      const secs = r.secs.toFixed(1);
      if (r.error) {
        console.log(`=== FAIL ${r.e.file}: could not start: ${r.error.message}`);
        failures.push({ e: r.e, code: 2 });
      } else if (r.timedOut || exitCode(r.status, r.signal) !== 0 || r.leaks.total > 0) {
        const code = r.timedOut ? TIMED_OUT : exitCode(r.status, r.signal);
        const why = r.timedOut
          ? `${timeoutWhy(limitSecs, secs)}${r.leaks.total > 0 ? `; wrote to decoy HOME: ${formatLeaks(r.leaks)}` : ''}`
          : code !== 0 && r.leaks.total > 0
          ? `exit ${r.status ?? r.signal} after ${secs}s; wrote to decoy HOME: ${formatLeaks(r.leaks)}`
          : code !== 0
            ? `exit ${r.status ?? r.signal} after ${secs}s`
            : `wrote to decoy HOME after ${secs}s: ${formatLeaks(r.leaks)}`;
        console.log(`=== FAIL ${r.e.file}: ${why}`);
        failures.push({ e: r.e, code: code || 1 });
      } else console.log(`=== ok   ${r.e.file}: ${secs}s`);
    }
  })();

  const start = performance.now();
  await pool(0, alone.length, 1);
  await pool(alone.length, order.length, jobs);
  for (const slot of slots) slot.resolve(null);
  await printer;
  const wall = ((performance.now() - start) / 1000).toFixed(1);

  if (failures.length) {
    const first = failures.sort((a, b) => position.get(a.e) - position.get(b.e))[0];
    if (notRun.length) console.log(`\n=== ${notRun.length} file(s) not run: ${notRun.join(', ')}`);
    reportRealHomeNotes(realBefore);
    console.log(`=== ${label}: failed after ${wall}s; first failing file in list order: ${first.e.file} (exit ${first.code})`);
    process.exitCode = first.code;
    return;
  }
  reportRealHomeNotes(realBefore);
  console.log(`\n=== ${label}: ${chosen.length} file(s) passed in ${wall}s (--jobs ${jobs}, ${alone.length} serial; ${fileSecs.toFixed(1)}s of file time)`);
}

const invoked = process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
if (invoked) await main(process.argv.slice(2));
