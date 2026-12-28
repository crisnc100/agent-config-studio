import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { CLAUDE_HOME, CODEX_HOME, AGENTS_HOME, currentRoots, openUserFile } from './paths.js';
import { walkedDirs, ROOT_FILES } from './registry.js';

/**
 * A recursive fs.watch is native only on macOS and Windows. On Linux, Node
 * emulates it by listing and stat-ing every file, synchronously, and setting
 * a watch on each: for a folder of 200,000 files that holds the server for
 * seconds and runs out of inotify watches. There, an edit folder is watched
 * flat, plus the folders its registry files sit in (from the last walk).
 */
export const NATIVE_RECURSIVE = process.platform === 'darwin' || process.platform === 'win32';
const MAX_FLAT_DIRS = 2000;

/**
 * Watches only the directories the registry actually cares about.
 *
 * A recursive watch on ~/.claude would be a firehose — session transcripts,
 * file-history and the plugin cache churn constantly and account for nearly all
 * of its ~2GB. So targets are curated, and obvious churn is filtered before it
 * ever reaches the debounce.
 */

// The dotfiles the registry lists; every other one is churn.
const WATCHED_DOTFILES = new Set(['.mcp.json', '.worktrees.conf']);
const IGNORED_EXT = new Set(['.jsonl', '.log', '.lock', '.tmp', '.swp', '.bak']);
const IGNORED_SEG = ['node_modules', '.git', 'shell-snapshots', 'paste-cache', 'telemetry', 'file-history'];

function isNoise(file) {
  if (!file) return false;
  const base = path.basename(file);
  if (base.startsWith('.') && !WATCHED_DOTFILES.has(base)) return true;
  if (IGNORED_EXT.has(path.extname(base))) return true;
  if (/\.sqlite(-wal|-shm)?$/.test(base)) return true;
  return IGNORED_SEG.some((seg) => file.split(path.sep).includes(seg));
}

/**
 * An edit folder can be a whole projects tree where builds, tests and reviews
 * write constantly, and each event that passes costs a registry rebuild plus a
 * walk of the tree. The registry lists only ROOT_FILES there, so only those
 * names pass, plus a `rename` whose path is now a directory or is gone: a
 * folder holding a CLAUDE.md moved or deleted as a whole arrives as one event
 * named for the folder; stat follows links, as the walks do, so a link to a
 * folder counts. `known` is the set of paths the registry last published:
 * a registry file linked to a differently named target is published under the
 * target's path, and an edit there passes too. macOS can drop the filename;
 * with none there is no telling, so it passes.
 */
export function isEditFolderChange(dir, event, filename, known = null) {
  if (!filename) return true;
  const file = String(filename);
  if (known?.has(path.join(dir, file))) return true;
  if (isNoise(file)) return false;
  if (ROOT_FILES.includes(path.basename(file))) return true;
  if (event !== 'rename') return false;
  try { return fs.statSync(path.join(dir, file)).isDirectory(); } catch { return true; }
}

/**
 * What a watcher made now would watch: each directory that exists, whether
 * recursively, and whether it is an edit folder (isEditFolderChange applies).
 */
function watchPlan(nativeRecursive) {
  const plan = [];
  const add = (dir, recursive, edit = false) => { if (fs.existsSync(dir)) plan.push({ dir, recursive, edit }); };

  // Skill trees and their reference files.
  add(path.join(CLAUDE_HOME, 'skills'), true);
  add(path.join(CLAUDE_HOME, 'skills_retired'), true);
  add(path.join(CODEX_HOME, 'skills'), true);
  add(path.join(AGENTS_HOME, 'skills'), true);

  // Flat directories — these also catch the dir being created later.
  add(path.join(CLAUDE_HOME, 'hooks'), false);
  add(path.join(CLAUDE_HOME, 'agents'), false);
  add(path.join(CLAUDE_HOME, 'commands'), false);
  add(path.join(CODEX_HOME, 'rules'), false);

  // Top level: CLAUDE.md, AGENTS.md, settings.json, config.toml, and the
  // appearance of agents/ or commands/ for the first time.
  add(CLAUDE_HOME, false);
  add(CODEX_HOME, false);

  // Repo memory, .mcp.json and .worktrees.conf in every edit folder: the
  // registry lists only those, and only those pass (isEditFolderChange). The
  // list is read when the watcher is made; a roots.json change makes a new one.
  for (const dir of currentRoots().editRoots) {
    if (nativeRecursive) { add(dir, true, true); continue; }
    add(dir, false, true);
    for (const d of walkedDirs(dir).slice(0, MAX_FLAT_DIRS)) if (d !== dir) add(d, false, true);
  }

  // Auto-memory: one watch per project scope rather than a recursive watch on
  // ~/.claude/projects, which is where the session churn lives.
  const projectsDir = path.join(CLAUDE_HOME, 'projects');
  try {
    for (const slug of fs.readdirSync(projectsDir)) add(path.join(projectsDir, slug, 'memory'), false);
  } catch { /* no auto-memory yet */ }
  return plan;
}

const planKey = (t) => `${t.recursive ? 'r' : 'f'}${t.edit ? 'e' : '-'}:${t.dir}`;

/**
 * `pending`: a change the previous watcher saw but had not yet passed on
 * (its close() returned true). The new watcher starts with it armed, so a
 * re-aim never drops it. `known()` returns the registry's published paths
 * (anything with has()), read at each event: see isEditFolderChange.
 */
export function createWatcher(onChange, { debounceMs = 400, pending = false, known = () => null, nativeRecursive = NATIVE_RECURSIVE } = {}) {
  const watchers = [];
  const live = new Map();   // handle -> planKey, for the watches still open
  let timer = null;

  const fire = () => { timer = null; onChange(); };
  const arm = () => {
    clearTimeout(timer);
    timer = setTimeout(fire, debounceMs);
  };
  const trigger = (_event, filename) => { if (!isNoise(filename)) arm(); };

  const watch = (t) => {
    const { dir, recursive } = t;
    const listener = t.edit
      ? (event, filename) => { if (isEditFolderChange(dir, event, filename, known())) arm(); }
      : trigger;
    try {
      const w = fs.watch(dir, { recursive, persistent: false }, listener);
      // An unhandled 'error' would crash the server; the other watches carry on.
      w.on('error', () => {
        try { w.close(); } catch {}
        const i = watchers.indexOf(w);
        if (i !== -1) watchers.splice(i, 1);
        live.delete(w);
      });
      watchers.push(w);
      live.set(w, planKey(t));
    } catch { /* a directory we cannot watch simply stays static */ }
  };
  for (const t of watchPlan(nativeRecursive)) watch(t);

  if (pending) arm();

  return {
    count: watchers.length,
    /** Whether a watcher made now would watch exactly what this one still does. */
    current() {
      const plan = watchPlan(nativeRecursive).map(planKey).sort();
      const have = [...live.values()].sort();
      return plan.length === have.length && plan.every((k, i) => k === have[i]);
    },
    /** Stops watching. Returns true when a change was still waiting out the debounce. */
    close() {
      const wasPending = timer !== null;
      clearTimeout(timer);
      timer = null;
      for (const w of watchers) { try { w.close(); } catch {} }
      watchers.length = 0;
      live.clear();
      return wasPending;
    },
  };
}

/**
 * The server's watcher across re-aims. Where edit folders are watched flat,
 * a finished off-path walk always re-aims at what it found. With native
 * recursive watches the walk changes nothing, and remaking every watch on
 * every walk churned the macOS FSEvents streams until the process held 12 GB;
 * there a walk re-aims only when a watched folder appeared, went or lost its
 * watch (a restored edit folder, a new auto-memory folder). A roots.json
 * change re-aims on every platform: the edit folders themselves changed.
 * After close() nothing is watched again, so a walk or roots change that
 * lands during shutdown cannot open new handles.
 */
export function liveWatcher(onChange, { nativeRecursive = NATIVE_RECURSIVE, ...opts } = {}) {
  let stopped = false;
  let w = null;
  const open = (pending = false) => {
    if (stopped) return;
    w?.close();
    w = createWatcher(onChange, { ...opts, pending, nativeRecursive });
  };
  open();
  return {
    get count() { return w?.count ?? 0; },
    /** An off-path walk finished. Returns whether the watches were remade. */
    afterWalk() {
      if (!w || (nativeRecursive && w.current())) return false;
      const pending = w.close();
      w = null;
      open(pending);
      return !stopped;
    },
    /** roots.json changed: nothing is watched while `rebuild` walks the new folders, then the watches follow them. */
    async reaim(rebuild) {
      w?.close();
      w = null;
      try { await rebuild(); } finally { open(); }
    },
    close() {
      stopped = true;
      const pending = w?.close() ?? false;
      w = null;
      return pending;
    },
  };
}

/** Flatten a registry into path -> mtime, for diffing one scan against the next. */
export function snapshotOf(registry) {
  const map = new Map();
  for (const g of registry.groups) {
    for (const e of g.entries) {
      for (const f of e.files) map.set(f.path, f.mtime);
    }
  }
  return map;
}

export function diffSnapshots(before, after) {
  const added = [], removed = [], changed = [];
  for (const [p, mtime] of after) {
    if (!before.has(p)) added.push(p);
    else if (before.get(p) !== mtime) changed.push(p);
  }
  for (const p of before.keys()) if (!after.has(p)) removed.push(p);
  return { added, removed, changed };
}

/**
 * Until a large root has had one complete walk, what a walk adds under it was
 * there all along: the index filling in, not files made outside. Those adds
 * are moved out of `delta` (in place) into the part returned.
 */
export function splitIndexed(delta, indexingRoot) {
  const index = { added: [], removed: [], changed: [] };
  if (!indexingRoot) return index;
  const under = (p) => p.startsWith(indexingRoot + path.sep);
  index.added = delta.added.filter(under);
  delta.added = delta.added.filter((p) => !under(p));
  return index;
}

/* ── which changes the studio made itself ─────────────────────────────── */

/**
 * The watcher cannot tell the studio's own writes from anyone else's, so the
 * code that performs one says so here, AT THE MOMENT it writes: the path, the
 * kind of change it makes, and the sha256 of the bytes it leaves (null for a
 * removal). tagOrigin() then splits a batch of changes in two. A change is
 * the studio's only if an expectation for that path and kind is still open
 * AND the file on disk is exactly what the studio wrote (a removal: the path
 * is gone). Each expectation is consumed by the first change it matches and
 * lapses after EXPECT_MS, so a later outside rewrite, a recreation with any
 * bytes, or a deletion is always announced as an outside change.
 */
const EXPECT_MS = 10_000;
// A bound on memory, not a working limit: a bulk trash of thousands of files
// registers one expectation each, and the oldest are the first to lapse anyway.
const MAX_EXPECTATIONS = 5_000;
const expectations = new Map();   // abs -> [{ kind, sha, until }], in insertion order
let count = 0;

/** Drop every lapsed expectation — each by its own expiry — then the oldest paths until under the cap. */
function prune(now) {
  for (const [abs, list] of expectations) {
    const live = list.filter((x) => x.until > now);
    if (live.length === list.length) continue;
    count -= list.length - live.length;
    if (live.length) expectations.set(abs, live); else expectations.delete(abs);
  }
  for (const [abs, list] of expectations) {
    if (count <= MAX_EXPECTATIONS) break;
    count -= list.length;
    expectations.delete(abs);
  }
}

export function expectWrite(abs, kind, sha = null, now = Date.now()) {
  prune(now);
  const list = expectations.get(abs) || [];
  if (list.some((x) => x.kind === kind && x.sha === sha)) return;   // one studio write, one expectation
  list.push({ kind, sha, until: now + EXPECT_MS });
  count++;
  // Re-inserted at the end, so the Map stays ordered oldest-first for eviction.
  expectations.delete(abs);
  expectations.set(abs, list);
  prune(now);
}

/** How many expectations are open — for the tests. */
export const _expectationCount = () => count;

function shaOf(abs) {
  try {
    const st = fs.lstatSync(abs);
    if (!st.isFile()) return null;
    return crypto.createHash('sha256').update(openUserFile(abs).buf).digest('hex');
  } catch { return null; }
}

/**
 * Is this change the studio's? Any event on a path settles every expectation
 * for it: a match is consumed, and a mismatch cancels them all — something
 * other than the studio touched the file, so a later return to the studio's
 * exact bytes is not the studio's either.
 */
function consume(abs, kind, now) {
  const list = expectations.get(abs);
  if (!list) return false;
  const hit = list.some((x) => x.until > now && x.kind === kind
    && (kind === 'removed' ? !fs.existsSync(abs) : x.sha !== null && x.sha === shaOf(abs)));
  count -= list.length;
  expectations.delete(abs);
  return hit;
}

/** Split `{ added, removed, changed }` (absolute paths) into what the studio did and everything else. */
export function tagOrigin(delta, now = Date.now()) {
  prune(now);
  const studio = { added: [], removed: [], changed: [] };
  const outside = { added: [], removed: [], changed: [] };
  for (const kind of ['added', 'removed', 'changed']) {
    for (const p of delta[kind] || []) (consume(p, kind, now) ? studio : outside)[kind].push(p);
  }
  return { studio, outside };
}
