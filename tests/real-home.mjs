/**
 * THE tripwire: the suite never touches the real config trees.
 *
 *   node tests/real-home.mjs save <file>    (first thing verify.sh does)
 *   node tests/real-home.mjs check <file>   (last thing)
 *
 * Also imported by the skill suites, which snapshot before redirecting HOME and
 * assert at their end, so a leak is pinned to the suite that caused it. It is
 * one file because it used to be two (this and tests/real-homes.mjs) and before
 * that four inlined copies, and copies drift.
 *
 * Three kinds of evidence, and each assertion says which one it is:
 *
 *  - CONTENT, by sha256, for every tree ACS reads or writes that nothing else
 *    churns: every file and directory under ~/.agent-config-studio but its
 *    runs/ and agents/ (LIVE_STATE below), the skills
 *    trees, ~/.claude/{hooks,agents,commands,skills_retired}, ~/.codex/rules
 *    and ~/.agents (symlinks by target, not followed); every project skill tree
 *    the skills feature walks under every project folder (each path in the
 *    real roots.json, plus the folders ACS used to hardcode), found the way
 *    discovery finds them; and the
 *    single files ACS edits inside the live homes (see EXACT: ~/.zshrc is
 *    read through a link, and the link's target pinned too). ~/.config/worktree
 *    is walked THROUGH its links, since `acs install-worktree` writes there and
 *    a dotfiles-managed wt.zsh is a link to the bytes that matter. Also every
 *    ~/.claude/projects/<slug>/memory tree, with each slug directory recorded
 *    by presence — the Memory view trashes empty slugs, indexes and facts —
 *    and every CLAUDE.md / AGENTS.md / .cursor/rules/*.mdc, .mcp.json and
 *    .worktrees.conf under those folders, found the way lib/context-map.js
 *    finds them, a symlinked one hashed through to its target.
 *    Transcripts beside the memory trees are not hashed: live sessions append
 *    to them. Anything that appears, disappears or changes there fails — with
 *    ONE exemption: a new slug named exactly like the two temp directories
 *    tests/phase1.mjs starts live Claude sessions in (`acs-contain-claude-`
 *    at its line 670, `acs-claude-writeprobe-` at 738, both mkdtemp'd in
 *    os.tmpdir()), and within it only the slug folder and an EMPTY memory/ —
 *    what Claude Code creates for every session's cwd. A file under that
 *    memory/ fails, and so does any other new slug or new context file.
 *  - ENTRY NAMES ONLY for the live agent homes ~/.claude, ~/.codex, ~/.grok, ~/.gemini and
 *    the top two levels of every project folder (plus a hash of the loose
 *    files at their top). Running agents write inside those all
 *    the time (a codex sqlite WAL moved in 3 of 5 idle 3-second windows, a
 *    Claude Code session appends to history.jsonl throughout), so comparing
 *    their bytes tests the machine, not the suite. What a suite could do wrong
 *    there — create a seat, write a registry, drop a file — adds or removes a
 *    name, and the in-place-edit case is the pinned files above.
 *  - The CLI CATALOGS, compared with only their own freshness stamp blanked:
 *    the CLI that owns one re-stamps it whenever it runs, and a stamp-only
 *    refresh is reported by name, not hidden. The Codex and Grok catalogs may
 *    go further. Two Codex clients on this machine take turns rewriting
 *    ~/.codex/models_cache.json with different model lists, so a change there
 *    is accepted only as a CLI rewrite: still valid JSON of that CLI's shape,
 *    and with a freshness stamp newer than at the start of the run. Anything
 *    else fails. That exception is only safe because no ACS source can write a
 *    catalog, which guard g in tests/guards.mjs enforces.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { scan } from '../lib/jsontext.js';
import { CLIENT_FOLDER } from './fixtures/private-names.mjs';

const HOME = os.homedir();
const tilde = (p) => p.replace(HOME, '~');
// Every tree ACS reads or writes that no live agent churns: the studio's own
// home, the skills trees, and the Claude/Codex config trees the registry lists
// and the editor can write (lib/registry.js, lib/mutate.js).
const ROOTS = [
  '.agent-config-studio', '.claude/skills', '.codex/skills', '.agents',
  '.claude/hooks', '.claude/agents', '.claude/commands', '.claude/skills_retired', '.codex/rules',
  // The worktree conventions and registry: listed and edited by the registry
  // (lib/registry.js), and a SAFE_ROOT the file editor can write.
  '.config/worktree',
].map((r) => path.join(HOME, r));
/**
 * Live runtime state inside ROOTS, never walked: `acs-agent watch` (lib/agent.js
 * runsDir, and the review gate's review.mjs) writes and prunes runs/, and
 * `acs-agent open` writes worker records, prompts and launchers to agents/, for
 * every review or model call any session on the machine makes, so they change
 * mid-run without this suite. The suites that drive acs-agent run it under a
 * temp HOME. Full paths, so a runs/ or agents/ anywhere else still counts.
 */
const LIVE_STATE = new Set(['runs', 'agents'].map((d) => path.join(HOME, '.agent-config-studio', d)));
/**
 * Every project folder ACS reads: each path in the real roots.json — parsed
 * here with plain fs, never through lib/roots.js, so a bug there cannot also
 * blind this check — plus the two folders it used to hardcode, so the checks
 * never go silent before migration writes the file, or after a bad edit to
 * it. An entry that is not an absolute path, or that is HOME or above it, is
 * skipped: walking it would be walking the machine.
 */
const LEGACY_ROOTS = [path.join(HOME, 'Documents', 'Projects'), path.join(HOME, 'Documents', CLIENT_FOLDER)];
const PROJECT_ROOTS = (() => {
  let listed = [];
  try {
    const j = JSON.parse(fs.readFileSync(path.join(HOME, '.agent-config-studio', 'roots.json'), 'utf8'));
    listed = (Array.isArray(j?.roots) ? j.roots : []).map((r) => r?.path)
      .filter((p) => typeof p === 'string' && path.isAbsolute(p))
      .map((p) => path.resolve(p))
      .filter((p) => p !== path.parse(p).root && !(HOME === p || HOME.startsWith(p + path.sep)));
  } catch { /* absent or unreadable: the legacy folders still count */ }
  return [...new Set([...listed, ...LEGACY_ROOTS])];
})();
/** The per-project config files the registry lists and the editor writes. */
const PROJECT_CONFIG_NAMES = new Set(['.mcp.json', '.worktrees.conf']);
const LIVE_HOMES = ['.claude', '.codex', '.grok', '.gemini'].map((r) => path.join(HOME, r));
const CATALOG_DIR = path.join(HOME, '.claude', 'cache', 'model-catalog');
const MEMORY_PROJECTS = path.join(HOME, '.claude', 'projects');
// lib/context-map.js's walk, written out again for the same reason as
// projectSkillTrees: a bug there must not also blind this check.
const CONTEXT_SKIP = new Set(['node_modules', '.git', 'dist', 'build', '.next', '.venv', 'venv', '__pycache__', '.cache', 'target', 'coverage', 'Pods', 'DerivedData', '.turbo', '.pnpm-store']);
const EXACT = [
  ...['settings.json', 'settings.local.json', 'CLAUDE.md', 'advisor-config.json', 'investigate-config.json', 'review-config.json']
    .map((f) => path.join(HOME, '.claude', f)),
  path.join(HOME, '.codex', 'config.toml'),
  path.join(HOME, '.codex', 'AGENTS.md'),
  path.join(HOME, '.grok', 'AGENTS.md'),
  path.join(HOME, '.gemini', 'GEMINI.md'),
  path.join(HOME, '.gemini', 'AGENTS.md'),
  // The one human-owned file ACS appends to (lib/usage/shell.js install/uninstall).
  path.join(HOME, '.zshenv'),
  // The other: `acs install-worktree` appends its source stanza here. Read
  // through a link, so a dotfiles-managed .zshrc is compared by the bytes the
  // shell loads; the link itself is pinned by ZSHRC_LINKS below.
  path.join(HOME, '.zshrc'),
  ...(process.env.ZDOTDIR ? [path.join(process.env.ZDOTDIR, '.zshrc')] : []),
];
/** A symlinked .zshrc: its target, so re-pointing the link is a change too. */
const ZSHRC_LINKS = EXACT.filter((f) => path.basename(f) === '.zshrc');
/**
 * Trees walked THROUGH their links. `acs install-worktree` writes here, and a
 * dotfiles checkout often links wt.zsh or the whole directory elsewhere — a
 * walk that records only the link target would miss a write to the file the
 * shell actually sources.
 */
const FOLLOWED = new Set([path.join(HOME, '.config', 'worktree')]);
/**
 * Seat homes ACS creates for extra Codex accounts (lib/usage/seats.js). Each is
 * a live CODEX_HOME once a seat runs, so like the harness homes they are held
 * to entry names — the root and each seat directory — which is what creating
 * or moving a seat, or linking its shared files, changes.
 */
const SEAT_HOMES = path.join(HOME, '.codex-seats');
const STAMP_KEYS = new Set(['fetched_at', 'renewed_at', 'fetchedAt', 'staleAt']);

/**
 * Entry names another process creates and deletes on its own, ignored in the
 * NAME-SET check and nowhere else. Two anchored whole-suffix shapes, not a
 * list of files and not a substring:
 *  - a SQLite database's `-wal`, `-shm` or `-journal` sibling, which SQLite
 *    creates and removes as connections open and close. Only on a database
 *    name (`.sqlite`, `.sqlite3`, `.db`) — the ~/.codex listing carries six,
 *    all `<name>.sqlite-wal|-shm` — so `notes-wal` is still a name that counts;
 *  - an atomic-write temp, `<name>.tmp` or `<name>.tmp.<token>`, which lives
 *    only until its rename. `important.tmpbackup` is not one.
 * Neither churned in a 20-second sample of all three homes on 2026-09-23; the
 * rule exists so that the day one does, this check does not cry wolf.
 */
const TRANSIENT = /\.(sqlite3?|db)-(wal|shm|journal)$|.\.tmp(\.[A-Za-z0-9]+)?$/;

/** The text with only TOP-LEVEL stamp values blanked; a stamp nested in a model entry still counts. */
function blankStamps(text) {
  let root;
  try { root = scan(text); } catch { return text; }
  if (root.type !== 'object') return text;
  let out = text;
  for (const m of [...root.members].reverse()) {
    if (STAMP_KEYS.has(m.key)) out = out.slice(0, m.value.start) + '*' + out.slice(m.value.end);
  }
  return out;
}
const REWRITABLE = {
  [path.join(HOME, '.codex', 'models_cache.json')]: (j) => Array.isArray(j.models) && Date.parse(j.fetched_at),
  [path.join(HOME, '.grok', 'models_cache.json')]: (j) => j.models && typeof j.models === 'object' && !Array.isArray(j.models) &&
    Math.max(Date.parse(j.renewed_at) || 0, Date.parse(j.fetched_at) || 0),
};
const catalogs = () => [
  ...Object.keys(REWRITABLE),
  ...(() => { try { return fs.readdirSync(CATALOG_DIR).filter((n) => n.endsWith('-cc.json')).map((n) => path.join(CATALOG_DIR, n)); } catch { return []; } })(),
];
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

/**
 * The skill trees under a project root, found the way lib/skills.js finds them:
 * a `.claude`, `.codex` or `.agents` directory holding `skills`, at most six
 * levels down, never descending into another dot-directory or node_modules.
 * Written out again rather than imported, so a bug in discovery cannot also
 * blind the check on what discovery touched.
 */
function projectSkillTrees(root) {
  const out = [];
  const walk = (dir, depth) => {
    if (depth > 6) return;
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const d of entries) {
      if (!d.isDirectory()) continue;
      const abs = path.join(dir, d.name);
      if (d.name === '.claude' || d.name === '.codex' || d.name === '.agents') {
        const skills = path.join(abs, 'skills');
        try { fs.lstatSync(skills); out.push(skills); } catch {}
        continue;
      }
      if (d.name.startsWith('.') || d.name === 'node_modules') continue;
      walk(abs, depth + 1);
    }
  };
  walk(root, 0);
  return out.sort();
}

/**
 * Every CLAUDE.md, AGENTS.md and .cursor/rules/*.mdc under `root` — or, with
 * `names`, every file of those names — links included. Directory links are
 * never descended; a file link is hashed through to its target by the caller.
 */
function contextFiles(root, names = null) {
  const out = [];
  const walk = (dir, depth) => {
    if (depth > 12) return;
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const d of entries) {
      const abs = path.join(dir, d.name);
      if (d.isDirectory()) { if (!CONTEXT_SKIP.has(d.name)) walk(abs, depth + 1); continue; }
      if (!d.isFile() && !d.isSymbolicLink()) continue;
      if (names) { if (names.has(d.name)) out.push(abs); continue; }
      const isRule = d.name.endsWith('.mdc') && path.basename(dir) === 'rules' && path.basename(path.dirname(dir)) === '.cursor';
      if (d.name === 'CLAUDE.md' || d.name === 'AGENTS.md' || isRule) out.push(abs);
    }
  };
  walk(root, 0);
  return out.sort();
}

/** A slug tests/phase1.mjs's live Claude runs create, and nothing else. */
const PROBE_SLUG = (() => {
  let tmp;
  try { tmp = fs.realpathSync(os.tmpdir()); } catch { tmp = os.tmpdir(); }
  const esc = tmp.replace(/[^A-Za-z0-9]/g, '-').replace(/[-]/g, '\\-');
  return new RegExp(`^${esc}-acs-(contain-claude|claude-writeprobe)-[A-Za-z0-9]{6}$`);
})();
export const isLiveSuiteProbeSlug = (slug) => PROBE_SLUG.test(slug);

export function snapshotRealHomes() {
  const out = {};
  const walk = (entry, follow = false, seen = new Set()) => {
    let st;
    try { st = fs.lstatSync(entry); } catch { return; }
    // Only as real directories: a link or file in their place is recorded below.
    if (LIVE_STATE.has(entry) && st.isDirectory()) return;
    if (st.isSymbolicLink()) {
      out[entry] = `link:${fs.readlinkSync(entry)}`;
      if (!follow) return;
      // Followed: the target's content under its own key, once per real path.
      let real;
      try { real = fs.realpathSync(entry); } catch { return; }
      if (seen.has(real)) return;
      seen.add(real);
      try { st = fs.statSync(real); } catch { return; }
      if (st.isFile()) { out[`via:${entry}`] = sha(fs.readFileSync(real)); return; }
      if (!st.isDirectory()) return;
      out[`via:${entry}`] = 'dir';
      let names;
      try { names = fs.readdirSync(real); } catch { return; }
      for (const name of names) walk(path.join(entry, name), follow, seen);
      return;
    }
    if (st.isFile()) { out[entry] = sha(fs.readFileSync(entry)); return; }
    if (!st.isDirectory()) return;
    // Directories are recorded too, so an EMPTY one added or removed shows.
    out[entry] = 'dir';
    let names;
    try { names = fs.readdirSync(entry); } catch { return; }
    for (const name of names) walk(path.join(entry, name), follow, seen);
  };
  for (const r of ROOTS) walk(r, FOLLOWED.has(r));
  for (const f of ZSHRC_LINKS) {
    try { if (fs.lstatSync(f).isSymbolicLink()) out[`link:${f}`] = fs.readlinkSync(f); } catch { /* absent */ }
  }
  for (const r of PROJECT_ROOTS) {
    const trees = projectSkillTrees(r);
    out[`trees:${r}`] = JSON.stringify(trees);
    for (const t of trees) walk(t);
  }
  // Each slug directory by presence (link by target), and its memory/ tree in
  // full. Walked per slug rather than from ~/.claude/projects, which would
  // hash every transcript.
  let slugs = [];
  try { slugs = fs.readdirSync(MEMORY_PROJECTS).sort(); } catch {}
  out[`slugs:${MEMORY_PROJECTS}`] = JSON.stringify(slugs);
  for (const slug of slugs) {
    const dir = path.join(MEMORY_PROJECTS, slug);
    let st;
    try { st = fs.lstatSync(dir); } catch { continue; }
    if (st.isSymbolicLink()) { out[dir] = `link:${fs.readlinkSync(dir)}`; continue; }
    if (!st.isDirectory()) continue;
    out[dir] = 'dir';
    walk(path.join(dir, 'memory'));
  }
  // Every root lib/context-map.js reads, edit and read folders alike. A
  // symlinked instruction file is hashed through to its target as well: an
  // edit to the target is an edit to what the agent reads. The same for the
  // per-project .mcp.json and .worktrees.conf the registry lists.
  for (const r of PROJECT_ROOTS) {
    const ctx = contextFiles(r);
    out[`context:${r}`] = JSON.stringify(ctx);
    for (const f of ctx) walk(f, true);
    const cfg = contextFiles(r, PROJECT_CONFIG_NAMES);
    out[`config:${r}`] = JSON.stringify(cfg);
    for (const f of cfg) walk(f, true);
  }
  const nameSet = (r) => {
    let names = null;
    try { names = fs.readdirSync(r).filter((n) => !TRANSIENT.test(n)).sort(); } catch {}
    out[`names:${r}`] = JSON.stringify(names);
  };
  for (const r of LIVE_HOMES) nameSet(r);
  nameSet(SEAT_HOMES);
  try {
    for (const d of fs.readdirSync(SEAT_HOMES, { withFileTypes: true })) if (d.isDirectory()) nameSet(path.join(SEAT_HOMES, d.name));
  } catch {}
  // A project root one level deeper, which is what its entries' mtimes used
  // to stand for: a directory's mtime moves exactly when a child is added,
  // removed or renamed. Its loose files (a CLAUDE.md, a playbook) are hashed.
  for (const r of PROJECT_ROOTS) {
    nameSet(r);
    let entries = [];
    try { entries = fs.readdirSync(r, { withFileTypes: true }); } catch {}
    for (const d of entries) {
      const abs = path.join(r, d.name);
      if (d.isDirectory()) nameSet(abs);
      else if (d.isFile()) walk(abs);
    }
  }
  for (const f of EXACT) {
    try { out[f] = sha(fs.readFileSync(f)); } catch { /* absent */ }
  }
  for (const f of catalogs()) {
    let text;
    try { text = fs.readFileSync(f, 'utf8'); } catch { continue; }
    out[f] = `catalog:${sha(blankStamps(text))}`;
    out[`raw:${f}`] = sha(text);
    if (REWRITABLE[f]) {
      let j = null;
      try { j = JSON.parse(text); } catch {}
      out[`meta:${f}`] = JSON.stringify({ stamp: (j && REWRITABLE[f](j)) || null, client: j?.client_version ?? j?.grok_version ?? null });
    }
  }
  return out;
}

/** What changed between two snapshots, split by the kind of evidence. */
export function compareRealHomes(before, after) {
  const content = [];
  const names = [];
  const restamped = [];
  const rewrites = [];
  const appeared = [];
  const list = (snap, key) => new Set(JSON.parse(snap[key] || '[]'));
  const slugKey = `slugs:${MEMORY_PROJECTS}`;
  const ctxKeys = new Set(PROJECT_ROOTS.flatMap((r) => [`context:${r}`, `config:${r}`]));
  const beforeSlugs = list(before, slugKey);
  const probes = new Set([...list(after, slugKey)].filter((x) => !beforeSlugs.has(x) && isLiveSuiteProbeSlug(x)));
  if (probes.size) appeared.push(`${probes.size} new phase1 probe slug${probes.size === 1 ? '' : 's'} (live Claude sessions in its temp dirs): ${[...probes].slice(0, 3).join(', ')}`);
  for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (k.startsWith('meta:')) continue;
    // The lists themselves: every entry in them is its own key, compared below.
    if (k === slugKey || ctxKeys.has(k)) continue;
    // A probe slug is exempt only as what the live run leaves: the slug
    // folder and an EMPTY memory/ inside it (its transcripts are never
    // walked). Any entry under memory/, or either one being anything but a
    // plain directory, still fails.
    if (before[k] === undefined && after[k] === 'dir' && k.startsWith(MEMORY_PROJECTS + path.sep)) {
      const [slug, ...rest] = k.slice(MEMORY_PROJECTS.length + 1).split(path.sep);
      if (probes.has(slug) && (rest.length === 0 || (rest.length === 1 && rest[0] === 'memory'))) continue;
    }
    if (k.startsWith('names:')) {
      if (before[k] !== after[k]) {
        const b = new Set(JSON.parse(before[k] || 'null') || []);
        const a = new Set(JSON.parse(after[k] || 'null') || []);
        const added = [...a].filter((n) => !b.has(n)).map((n) => `+${n}`);
        const removed = [...b].filter((n) => !a.has(n)).map((n) => `-${n}`);
        names.push(`${tilde(k.slice(6))}: ${[...added, ...removed].join(' ')}`);
      }
      continue;
    }
    if (REWRITABLE[k] && before[k] && after[k] && before[k] !== after[k]) {
      const b = JSON.parse(before[`meta:${k}`] || '{}'), a = JSON.parse(after[`meta:${k}`] || '{}');
      if (a.stamp && b.stamp && a.stamp > b.stamp) {
        rewrites.push(`${tilde(k)}: rewritten by its CLI during the run (client ${b.client ?? '?'} → ${a.client ?? '?'}, ` +
          `stamp ${new Date(b.stamp).toISOString()} → ${new Date(a.stamp).toISOString()})`);
      } else {
        content.push(`changed ${tilde(k)} — not a CLI rewrite (${a.stamp ? 'freshness stamp did not advance' : 'no longer a valid catalog'})`);
      }
      continue;
    }
    if (k.startsWith('raw:')) {
      if (before[k] && after[k] && before[k] !== after[k]) restamped.push(k.slice(4));
      continue;
    }
    if (before[k] !== after[k]) {
      content.push(`${before[k] === undefined ? 'added' : after[k] === undefined ? 'removed' : 'changed'} ${tilde(k)}`);
    }
  }
  const notes = [
    ...appeared,
    ...rewrites,
    ...restamped.filter((x) => !rewrites.some((r) => r.startsWith(tilde(x))))
      .map((f) => `${tilde(f)}: freshness stamp changed during the run; every other byte identical`),
  ];
  return { content, names, notes };
}

const hashedCount = (snap) => Object.keys(snap).filter((k) => !/^(raw|meta|names|trees|slugs|context|config):/.test(k)).length;
const CONTENT_LABEL = (n) => `${n} entries (files by sha256, directories by presence) under ~/.agent-config-studio (but its live runs/ and agents/), ` +
  '~/.claude/{skills,hooks,agents,commands,skills_retired}, ~/.codex/{skills,rules}, ~/.agents, ~/.config/worktree (links followed), every project skill ' +
  'tree and the loose files atop every project folder, every ~/.claude/projects slug directory and its memory/ tree, every CLAUDE.md / AGENTS.md / ' +
  `.cursor rule, .mcp.json and .worktrees.conf (links followed) under ${PROJECT_ROOTS.map(tilde).join(', ')}, ` +
  'plus the files ACS edits (~/.claude settings, CLAUDE.md, *-config.json; ~/.codex ' +
  'config.toml, AGENTS.md; ~/.grok AGENTS.md; ~/.gemini GEMINI.md and AGENTS.md; ~/.zshenv; ~/.zshrc, through a link) and the CLI catalogs, are byte-identical (sha256)';
const NAMES_LABEL = `~/.claude, ~/.codex, ~/.grok, ~/.gemini, and ~/.codex-seats, ${PROJECT_ROOTS.map(tilde).join(', ')} two levels deep: ` +
  'entry names unchanged (contents not compared)';

/** For the suites: call snapshotRealHomes() BEFORE redirecting HOME, this at the very end. */
export function assertRealHomesUnchanged(before, ok) {
  const after = snapshotRealHomes();
  const { content, names } = compareRealHomes(before, after);
  ok(CONTENT_LABEL(hashedCount(after)), content.length === 0, content.slice(0, 20).join('; '));
  ok(NAMES_LABEL, names.length === 0, names.join('; '));
}

// Compared by realpath: import.meta.url is resolved and argv[1] is not, so a
// run through a linked path (/var -> /private/var) would otherwise skip the
// whole check and exit 0 — a tripwire that silently passes.
const launchedDirectly = (() => {
  try { return Boolean(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url); }
  catch { return false; }
})();
if (launchedDirectly) {
  const [cmd, file] = process.argv.slice(2);
  if (cmd === 'save') {
    fs.writeFileSync(file, JSON.stringify(snapshotRealHomes()));
  } else if (cmd === 'check') {
    const before = JSON.parse(fs.readFileSync(file, 'utf8'));
    const after = snapshotRealHomes();
    const { content, names, notes } = compareRealHomes(before, after);
    console.log('\nreal-home');
    for (const n of notes) console.log(`  note ${n}`);
    let failed = 0;
    if (content.length) { failed++; console.log(`  FAIL the real config trees changed during the run:\n    ${content.slice(0, 20).join('\n    ')}`); }
    else console.log(`  ok   ${CONTENT_LABEL(hashedCount(after))}`);
    if (names.length) { failed++; console.log(`  FAIL entry names changed:\n    ${names.join('\n    ')}`); }
    else console.log(`  ok   ${NAMES_LABEL}`);
    console.log(`\n${2 - failed} passed, ${failed} failed\n`);
    process.exit(failed ? 1 : 0);
  } else {
    console.error('usage: real-home.mjs save|check <file>');
    process.exit(2);
  }
}
