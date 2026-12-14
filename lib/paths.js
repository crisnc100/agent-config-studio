import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { derive, unsafeLocation } from './roots.js';

export const HOME = os.homedir();
export const CLAUDE_HOME = path.join(HOME, '.claude');
export const CODEX_HOME = path.join(HOME, '.codex');
export const CURSOR_HOME = path.join(HOME, '.cursor');
export const AGENTS_HOME = path.join(HOME, '.agents');
export const GROK_HOME = path.join(HOME, '.grok');
export const GEMINI_HOME = path.join(HOME, '.gemini');
export const WORKTREE_HOME = path.join(HOME, '.config', 'worktree');
export const STUDIO_HOME = path.join(HOME, '.agent-config-studio');
export const HISTORY_REPO = path.join(STUDIO_HOME, 'history');

/**
 * The project folders, as roots.json says right now (lib/roots.js). Read per
 * call, never bound at load, so `acs roots add` applies without a restart.
 * Edit roots are realpath'd and active; read roots appear only in `readRoots`.
 */
export const currentRoots = () => derive({ home: HOME });

/**
 * Only paths under these roots are ever readable or writable: the agents'
 * homes plus the edit roots. ~/.agents is included because ~/.claude/skills
 * symlinks into it. A read root is never here — the editor, the writer and
 * the history mirror have no business touching it.
 */
export const safeRoots = () => currentRoots().safeRoots;

/**
 * Where skill discovery is allowed to look, and NOTHING else: the skills
 * trees plus every root, read ones included. lib/skills.js passes this list to
 * resolveSafe() as its own roots, so the widening to read roots stops at that
 * one caller — and a test asserts GET /api/file still 403s on a read-root path.
 */
export function skillRoots() {
  const d = currentRoots();
  const skipped = new Set(d.builtinInvalid.map((b) => b.name));
  const real = (p) => { try { return fs.realpathSync.native(p); } catch { return p; } };
  // A skills tree counts only if its home is safe and it, too, really sits
  // somewhere safe — never ~/.ssh, HOME or above, or the studio's folder.
  const global = [['~/.claude', CLAUDE_HOME], ['~/.codex', CODEX_HOME], ['~/.agents', AGENTS_HOME]]
    .filter(([name]) => !skipped.has(name))
    .map(([, dir]) => real(path.join(dir, 'skills')))
    .filter((p) => !unsafeLocation(p, { home: HOME }));
  return [...global, ...d.allRoots];
}

/** HOME as it really is; paths come back from realpath in this spelling. */
let realHomeCache = null;
export function realHome() {
  if (realHomeCache === null) { try { realHomeCache = fs.realpathSync.native(HOME); } catch { realHomeCache = HOME; } }
  return realHomeCache;
}

/**
 * Never read, never write, never list. Secrets and machine state that would be
 * actively harmful to surface in a browser tab.
 */
const DENY_EXACT = new Set([
  path.join(CLAUDE_HOME, '.credentials.json'),
  path.join(CODEX_HOME, 'auth.json'),
  path.join(GROK_HOME, 'auth.json'),
  path.join(CURSOR_HOME, 'mcp.json'),
  path.join(GEMINI_HOME, 'config', 'mcp_config.json'),
].map((p) => p.toLowerCase()));

// `antigravity-cli` blocks agy's OAuth token, private history, conversations, brain,
// summaries DB and settings under ~/.gemini/antigravity-cli/. Trade-off: a project
// folder literally named `antigravity-cli` is also refused.
const DENY_SEGMENTS = [
  '.git',
  'node_modules',
  '.credentials.json',
  'auth.json',
  'antigravity-cli',
];

// Other Google tools keep OAuth tokens, .env and MCP settings in ~/.gemini too, so inside it
// ACS opens only these, plus the folders on the way to them (resolveSafe checks every prefix).
// A trailing slash allows a subtree.
const GEMINI_ALLOW = ['gemini.md', 'agents.md', 'config/skills.json', 'config/skills/', 'config/hooks.json'];

/**
 * The lowercased path below ~/.gemini ('' for the folder itself), or null when
 * `abs` is not inside it. Three spellings count: under HOME as typed, under
 * the real HOME, and under ~/.gemini's own real location (a home linked into a
 * dotfiles repo), resolved fresh each call since the link can be re-pointed. A
 * real location that is unsafe (HOME itself, say) is ignored, as roots.js does.
 */
function geminiRel(abs) {
  const bases = [GEMINI_HOME, path.join(realHome(), '.gemini')];
  let own = null;
  try { own = fs.realpathSync.native(GEMINI_HOME); } catch {}
  if (own && !bases.includes(own) && !unsafeLocation(own, { home: HOME })) bases.push(own);
  const low = String(abs).toLowerCase();
  for (const base of bases) {
    const b = base.toLowerCase();
    if (low === b) return '';
    if (low.startsWith(b + path.sep)) return low.slice(b.length + 1).split(path.sep).filter(Boolean).join('/');
  }
  return null;
}

const geminiAllowed = (rel) => !rel.split('/').includes('..')
  && (rel === '' || GEMINI_ALLOW.some((entry) => entry === rel || entry.startsWith(`${rel}/`)
    || (entry.endsWith('/') && rel.startsWith(entry))));

/** Is `abs` inside ~/.gemini, by any of its spellings? */
export const insideGemini = (abs) => geminiRel(abs) !== null;

/**
 * A custom harness can use only the exact instruction file entries in ~/.gemini.
 */
export function geminiFileAllowed(abs) {
  const rel = geminiRel(abs);
  return rel === null || GEMINI_ALLOW.includes(rel);
}

/** By name, case-insensitively: on macOS AUTH.JSON opens auth.json. */
export function isDenied(abs) {
  const low = String(abs).toLowerCase();
  if (DENY_EXACT.has(low)) return true;
  const segs = low.split(path.sep);
  if (DENY_SEGMENTS.some((d) => segs.includes(d))) return true;
  const rel = geminiRel(abs);
  return rel !== null && !geminiAllowed(rel);
}

/**
 * Every credential file's identity, (dev, ino), by stat only — never opened:
 * auth.json in ~/.codex, $CODEX_HOME and every seat home, ~/.claude's
 * .credentials.json, Grok's auth.json, ~/.cursor's mcp.json, auth.json and
 * .credentials.json, and ~/.gemini's config/mcp_config.json and
 * antigravity-cli/antigravity-oauth-token. Read fresh per call: a login made
 * a minute ago is a new inode.
 */
function credentialIds() {
  const files = [
    path.join(CODEX_HOME, 'auth.json'), path.join(CLAUDE_HOME, '.credentials.json'), path.join(GROK_HOME, 'auth.json'),
    ...['mcp.json', 'auth.json', '.credentials.json'].map((f) => path.join(CURSOR_HOME, f)),
    path.join(GEMINI_HOME, 'config', 'mcp_config.json'),
    path.join(GEMINI_HOME, 'antigravity-cli', 'antigravity-oauth-token'),
    process.env.CODEX_HOME && path.join(process.env.CODEX_HOME, 'auth.json'),
    process.env.GROK_HOME && path.join(process.env.GROK_HOME, 'auth.json'),
  ];
  // The seat registry is the studio's own file; it names the other homes.
  try {
    for (const s of JSON.parse(fs.readFileSync(path.join(STUDIO_HOME, 'seats.json'), 'utf8')).seats || []) {
      if (typeof s?.home === 'string') files.push(path.join(s.home, 'auth.json'), path.join(s.home, '.credentials.json'));
    }
  } catch {}
  try { for (const d of fs.readdirSync(path.join(HOME, '.codex-seats'))) files.push(path.join(HOME, '.codex-seats', d, 'auth.json')); } catch {}
  const ids = new Set();
  for (const f of files) {
    if (!f) continue;
    try { const st = fs.statSync(f); ids.add(`${st.dev}:${st.ino}`); } catch {}
  }
  return ids;
}

/**
 * THE read of a user file's content — every route that hands content out
 * comes through here (tests/setup-guards.mjs). The file is opened first and
 * judged by its descriptor, so nothing can change between the check and the
 * read: it must be a regular file, have one name (another hard link may be a
 * credential's), and not BE a credential — by (dev, ino), which settles
 * every question of names, aliases, case and `..` at once. Then the bytes
 * come from that same descriptor. Returns { buf, stat }.
 */
export function openUserFile(p, { maxBytes = Infinity } = {}) {
  let fd;
  // O_NONBLOCK: a FIFO or a device must never hold the server in open() —
  // it opens at once and the fstat below refuses it. Reads of a regular file
  // are unaffected by the flag.
  try { fd = fs.openSync(p, fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK ?? 0)); }
  catch (e) { throw Object.assign(new Error(e.code === 'ENOENT' ? `no such file: ${tilde(String(p))}` : e.message), { status: e.code === 'ENOENT' ? 404 : 403, code: e.code }); }
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile()) throw Object.assign(new Error('not a file'), { status: 400 });
    if (stat.nlink !== 1) throw Object.assign(new Error("this file has hard links; ACS won't open it"), { status: 403 });
    if (credentialIds().has(`${stat.dev}:${stat.ino}`)) throw Object.assign(new Error('path is protected'), { status: 403 });
    if (stat.size > maxBytes) throw Object.assign(new Error('file too large'), { status: 413 });
    return { buf: fs.readFileSync(fd), stat };
  } finally { fs.closeSync(fd); }
}

/** openUserFile as text. */
export const readUserText = (p, opts) => openUserFile(p, opts).buf.toString('utf8');

const sameInode = (a, b) => a.dev === b.dev && a.ino === b.ino;

/**
 * A read that stays inside `roots` from resolution to the last byte, for a
 * path a model asked for (lib/assist-files.js). resolveSafe proves where the
 * path is; the file is then opened without following a final link and its
 * descriptor must be the very inode resolved; after the open the path must
 * still resolve to the same place, inside the roots, to that inode. A file or
 * a parent directory swapped for a link at any point in between changes an
 * inode one of those compares, and the read is refused. The same descriptor
 * checks as openUserFile apply. Bytes are counted as read: at most
 * `maxBytes` + 1 are ever buffered. Returns { buf, stat, real }.
 *
 * `afterResolve` is a test seam (the swap tests); nothing in the app passes it.
 */
export function readContained(input, roots, { maxBytes = Infinity, afterResolve = null } = {}) {
  const changed = () => Object.assign(new Error('the file changed underneath the read'), { status: 409 });
  const real = resolveSafe(input, roots);
  let pre;
  try { pre = fs.lstatSync(real); }
  catch (e) { throw Object.assign(new Error(e.code === 'ENOENT' ? `no such file: ${tilde(real)}` : e.message), { status: e.code === 'ENOENT' ? 404 : 403 }); }
  if (!pre.isFile()) throw Object.assign(new Error('not a file'), { status: 400 });
  if (afterResolve) afterResolve(real);
  let fd;
  try { fd = fs.openSync(real, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0)); }
  catch (e) { throw e.code === 'ELOOP' || e.code === 'EMLINK' ? changed() : Object.assign(new Error(e.message), { status: e.code === 'ENOENT' ? 409 : 403 }); }
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile()) throw Object.assign(new Error('not a file'), { status: 400 });
    if (stat.nlink !== 1) throw Object.assign(new Error("this file has hard links; ACS won't open it"), { status: 403 });
    if (credentialIds().has(`${stat.dev}:${stat.ino}`)) throw Object.assign(new Error('path is protected'), { status: 403 });
    if (!sameInode(stat, pre)) throw changed();
    let again;
    try { again = resolveSafe(real, roots); } catch { throw changed(); }
    let post;
    try { post = fs.lstatSync(real); } catch { throw changed(); }
    if (again !== real || !sameInode(post, stat)) throw changed();
    if (stat.size > maxBytes) throw Object.assign(new Error('file too large'), { status: 413 });
    const chunks = [];
    let total = 0;
    for (;;) {
      const want = Math.min(64 * 1024, (Number.isFinite(maxBytes) ? maxBytes + 1 : Infinity) - total);
      const buf = Buffer.allocUnsafe(want);
      const n = fs.readSync(fd, buf, 0, want, total);
      if (n <= 0) break;
      chunks.push(n === want ? buf : buf.subarray(0, n));
      total += n;
      if (total > maxBytes) throw Object.assign(new Error('file too large'), { status: 413 });
    }
    return { buf: Buffer.concat(chunks, total), stat, real };
  } finally { fs.closeSync(fd); }
}

/** Is this stat a credential's identity? For readers that judge their own descriptor. */
export const isCredentialStat = (st) => credentialIds().has(`${st.dev}:${st.ino}`);

/** Is this existing path a credential, by identity? (stat only) */
export function isCredential(p) {
  try { const st = fs.statSync(p); return credentialIds().has(`${st.dev}:${st.ino}`); } catch { return false; }
}

/**
 * Where a path really is, even if it does not exist yet — resolved the way
 * the kernel resolves it for an open or a mkdir. Components are walked left
 * to right; a link met on the way is replaced by its target, read relative to
 * the link's own (already real) directory, and the target's components are
 * walked in turn. `..` always steps up from where the walk REALLY is, never
 * lexically across a link not yet followed: `/edit/jump/../new.conf` with
 * `/edit/jump -> /read/sub` is `/read/new.conf`. A link that dangles is
 * followed just the same, since writing through it creates its target. What
 * does not exist is appended as named.
 */
const MAX_LINK_HOPS = 40;
/**
 * A path made absolute WITHOUT normalising it: `path.resolve` would fold
 * `jump/..` away before `jump` — perhaps a link — is ever followed. The walk
 * applies each `..` where the kernel would, after the links before it.
 */
const unresolved = (p) => (path.isAbsolute(p) ? String(p) : `${process.cwd()}${path.sep}${p}`);

export function realpathNearest(p) {
  const abs = unresolved(p);
  // An existing path: the kernel's own answer. `.native` (libc realpath),
  // not Node's JavaScript realpath, which joins a link's target lexically
  // and gets `link/../x` wrong in exactly the way the walk below avoids.
  try { return fs.realpathSync.native(abs); } catch {}
  const queue = abs.split(path.sep).filter(Boolean);
  let cur = path.parse(abs).root;
  let hops = 0;
  while (queue.length) {
    const seg = queue.shift();
    if (seg === '.') continue;
    if (seg === '..') { cur = path.dirname(cur); continue; }
    const next = path.join(cur, seg);
    let lst = null;
    try { lst = fs.lstatSync(next); } catch {}
    if (lst?.isSymbolicLink()) {
      if (++hops > MAX_LINK_HOPS) throw Object.assign(new Error(`too many symbolic links: ${p}`), { status: 400 });
      const target = fs.readlinkSync(next);
      if (path.isAbsolute(target)) cur = path.parse(target).root;
      queue.unshift(...target.split(path.sep).filter(Boolean));
      continue;
    }
    cur = next;
  }
  return cur;
}

/**
 * Every path a resolution of `p` passes through: each component as named,
 * and each link's target as it is followed, in order. A secret can be reached
 * by name and then renamed by a link (auth.json -> tokens-store), or reached
 * through a link named innocently whose chain passes a secret's name; the
 * realpath alone sees neither, so the deny check looks at all of these.
 */
export function resolutionTrail(p) {
  const abs = unresolved(p);
  const trail = [abs];
  const queue = abs.split(path.sep).filter(Boolean);
  let cur = path.parse(abs).root;
  let hops = 0;
  while (queue.length) {
    const seg = queue.shift();
    if (seg === '.') continue;
    if (seg === '..') { cur = path.dirname(cur); continue; }
    const next = path.join(cur, seg);
    trail.push(next);
    let lst = null;
    try { lst = fs.lstatSync(next); } catch {}
    if (lst?.isSymbolicLink()) {
      if (++hops > MAX_LINK_HOPS) throw Object.assign(new Error(`too many symbolic links: ${p}`), { status: 400 });
      const target = fs.readlinkSync(next);
      trail.push(path.resolve(cur, target));
      if (path.isAbsolute(target)) cur = path.parse(target).root;
      queue.unshift(...target.split(path.sep).filter(Boolean));
      continue;
    }
    cur = next;
  }
  return trail;
}

/** `~` and `~/…` under HOME; concatenated, not path.join, since joining would fold a `..` lexically. */
export const expandHome = (input) => (input === '~' ? HOME : input.startsWith('~/') ? `${HOME}${input.slice(1)}` : input);

/**
 * Resolve a caller-supplied path and prove it lands inside an allowed root.
 * Uses realpath on the nearest existing ancestor so symlinks cannot escape.
 *
 * Refused as protected, by class: a denied name anywhere on the way there —
 * the path as typed, every component and link target along the resolution
 * (resolutionTrail), or the real path. Content is a second gate:
 * assertNotHardLinked before a write, openUserFile for every read.
 */
export function resolveSafe(input, roots = safeRoots()) {
  if (typeof input !== 'string' || !input.trim()) {
    throw Object.assign(new Error('path required'), { status: 400 });
  }
  const expanded = expandHome(input);
  const real = realpathNearest(expanded);

  const ok = roots.some((r) => real === r || real.startsWith(r + path.sep));
  if (!ok) throw Object.assign(new Error(`path outside allowed roots: ${input}`), { status: 403 });
  if (isDenied(real) || resolutionTrail(expanded).some(isDenied)) throw Object.assign(new Error('path is protected'), { status: 403 });
  return real;
}

/**
 * The write-time half of resolveSafe. Every mutation calls this immediately
 * before it touches the filesystem, against the roots as they are NOW: the
 * request was authorized before history and other awaits ran, and a folder
 * removed (or made read-only) in between must stop the write. A write already
 * past this point may finish.
 */
let beforeWriteCheck = null;
/** A test seam: runs first, so a test can revoke a root at exactly this point. Nothing in the app sets it. */
export function _setBeforeWriteCheck(fn) { beforeWriteCheck = fn; }
export function assertWritable(abs) {
  if (beforeWriteCheck) beforeWriteCheck(abs);
  const real = resolveSafe(abs);
  if (isCredential(real)) throw Object.assign(new Error('path is protected'), { status: 403 });
  return real;
}

/**
 * For a write that rewrites a file IN PLACE (the editor's save and a version
 * restore truncate and write the same inode): a file with other hard links
 * would change under every one of its names, and one may sit in a read root
 * or outside every root. There is no cheap way to find the other names, so
 * any second link refuses.
 */
export function assertNotHardLinked(abs) {
  let st;
  try { st = fs.lstatSync(abs); } catch { return; }
  if (st.isFile() && st.nlink > 1) {
    throw Object.assign(new Error("this file has hard links; ACS won't edit it"), { status: 403 });
  }
}

/**
 * ~/.claude/CLAUDE.md -> "~/.claude/CLAUDE.md" for display. Either spelling of
 * HOME counts: resolved paths carry the real one (macOS /var -> /private/var).
 */
export function tilde(abs) {
  if (abs.startsWith(HOME)) return '~' + abs.slice(HOME.length);
  const real = realHome();
  return real !== HOME && abs.startsWith(real) ? '~' + abs.slice(real.length) : abs;
}

/**
 * Map a live path into its mirrored location inside the shadow history repo.
 * Measured from whichever spelling of HOME the path is under, so a save
 * under a symlinked HOME still lands in history.
 */
export function historyRelPath(abs) {
  let rel = path.relative(HOME, abs);
  if (rel.startsWith('..')) rel = path.relative(realHome(), abs);
  if (rel.startsWith('..') || path.isAbsolute(rel)) throw new Error('outside home');
  return path.join('home', rel);
}

export function kindOf(filePath) {
  const base = path.basename(filePath);
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.md' || ext === '.markdown') return 'markdown';
  if (ext === '.json' || base.endsWith('.json')) return 'json';
  if (ext === '.toml') return 'toml';
  if (ext === '.sh' || ext === '.bash' || ext === '.zsh') return 'shell';
  // .worktrees.conf and friends are sourced by the shell, not ini files.
  if (ext === '.conf') return 'shell';
  if (ext === '.rules') return 'text';
  if (ext === '.jsonl') return 'text';
  return 'text';
}

/**
 * An empty private folder for a tool-less model turn to run in, and its
 * removal. Only a folder this made — directly under the temp dir, named with
 * the `acs-` prefix — is ever removed.
 */
export function makeScratchDir(prefix) {
  if (!/^acs-[a-z-]+-$/.test(prefix)) throw new Error(`bad scratch prefix: ${prefix}`);
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}
export function removeScratchDir(dir) {
  if (typeof dir !== 'string' || path.dirname(dir) !== os.tmpdir() || !/^acs-[a-z-]+-[A-Za-z0-9]{6}$/.test(path.basename(dir))) return;
  fs.rmSync(dir, { recursive: true, force: true });
}

/**
 * Metadata only, never content: whether a name exists (no link followed),
 * whether it is a real directory (not a link to one), and a directory's
 * entries ([] when it cannot be listed). For the skill wizard's discovery
 * and target checks.
 */
export function existsNoFollow(p) {
  try { fs.lstatSync(p); return true; } catch { return false; }
}
export function isRealDir(p) {
  try { const st = fs.lstatSync(p); return st.isDirectory() && !st.isSymbolicLink(); } catch { return false; }
}
export function dirEntries(p) {
  try { return fs.readdirSync(p, { withFileTypes: true }); } catch { return []; }
}
