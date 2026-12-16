/**
 * The pack installer: reads packs/<id>/pack.json, works out exactly what an
 * install, update or uninstall will change, shows that as a preview, and then
 * changes exactly that — backups first, atomic writes, and a record in
 * ~/.agent-config-studio/packs/state.json taken under a lock.
 *
 * The rules (builds/skill-packs/plan.md "Behavior rules"):
 *  - a file the pack wrote and nobody touched since is updated in place, or on
 *    uninstall gets its exact pre-install bytes back (or goes, if it was new);
 *  - a file someone edited keeps the edit: an update reports it (--replace
 *    backs it up and takes the new one), an uninstall removes only the pack's
 *    own block or entry;
 *  - the shared review runtime is installed once and goes with its last part;
 *  - the agent guard and the push gate are installed and removed by their own
 *    installers in the runtime (one source of truth), the worktree tools by
 *    bin/install-worktree.mjs; this module snapshots and backs up around them.
 *
 * Every child process here is one of: process.execPath running a script this
 * package ships, git, or /bin/sh running the push gate's installer. No model
 * CLI is ever run from this module (tests/guards.mjs guard b).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { homeDir, loadRegistry, resolveName } from './models.js';
import { loadRoles, readUserRoles, ROLE_FIELDS, rolesUserPath } from './roles.js';
import { adoptShippedRoles, pendingAdoption, hashOf as rolesBase, resolverStale, setRole } from './roles-panel.js';
import { vendorOf } from './models-catalog.js';
import { HARNESSES as HARNESS_INFO, instructionPath, limitHarnessFor } from './harnesses.js';
import { readUserText } from './paths.js';
import {
  CURSOR_SHELL_EVENT, cursorCommand, cursorGuardActive, isCursorGuardEntry, readCursorConfig, shellCommand,
} from '../packs/review-gate/runtime/hooks/cursor-hooks.mjs';
import { AGY_GUARD_KEY, agyCommand, agyGuardActive, readGeminiHooks } from '../packs/review-gate/runtime/hooks/gemini-hooks.mjs';
import {
  addRoot, emptyState, findBlock, hashSnap, hasRoot, hasStanza, missingDirs, readBackup, readState, realFile,
  removeBlock, removeRoot, removeStanza, restoreSnap, saveBackup, sha, snapshot, upsertBlock, withStateLock,
  writeAtomic, writeLink, writeState,
} from './packs-files.js';

export const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const PACKS_DIR = path.join(ROOT, 'packs');
const RUNTIME_SRC = path.join(PACKS_DIR, 'review-gate', 'runtime');
const ORDER = ['review-gate', 'build', 'advisor', 'second-opinion', 'handoff', 'flag', 'pr', 'worktree', 'cursor', 'orca'];
const HARNESSES = ['claude', 'codex', 'grok', 'agy'];
const KINDS = new Set(['skill', 'instructions', 'guard', 'push-gate', 'codex-log-access', 'worktree', 'cursor-session', 'cursor-turns']);
/** The roles each pack's skills run models from: the role fix-up checks these. */
const ROLE_NEEDS = { 'review-gate': ['reviewer'], build: ['reviewer', 'advisor', 'judge', 'builder'], advisor: ['advisor'], 'second-opinion': ['advisor', 'reviewer'] };
const SKILL_PATH = /^packs\/[^/]+\/skills\/(claude|codex)\/(.+)$/;

/* ── the catalog ─────────────────────────────────────────────────────── */

const nonEmpty = (v) => typeof v === 'string' && v.trim().length > 0;

/**
 * A manifest's explanations, checked: a summary, a full explain on the pack,
 * and every part with its own non-empty changes — what install shows before
 * it writes anything. Throws naming the first gap.
 */
export function validatePack(pack) {
  const where = `packs/${pack?.id}/pack.json`;
  if (!pack || !nonEmpty(pack.id) || !nonEmpty(pack.title) || !nonEmpty(pack.version)) throw new Error(`${where}: id, title and version are required`);
  if (!nonEmpty(pack.summary)) throw new Error(`${where}: summary is missing or empty`);
  for (const k of ['what', 'does', 'undo']) if (!nonEmpty(pack.explain?.[k])) throw new Error(`${where}: explain.${k} is missing or empty`);
  if (!Array.isArray(pack.explain.changes) || !pack.explain.changes.length || !pack.explain.changes.every(nonEmpty)) throw new Error(`${where}: explain.changes must list what the pack changes`);
  if (!Array.isArray(pack.parts) || !pack.parts.length) throw new Error(`${where}: no parts`);
  for (const part of pack.parts) {
    if (!KINDS.has(part.kind)) throw new Error(`${where}: part ${part.id}: unknown kind ${part.kind}`);
    if (part.kind === 'codex-log-access' && !(nonEmpty(part.writableRoot) && /^~\/[^\s]/.test(part.writableRoot) && !part.writableRoot.split('/').includes('..'))) throw new Error(`${where}: part ${part.id}: writableRoot must be a folder under ~/, like ~/.agent-config-studio/review-log`);
    const e = explainOf(pack, part);
    for (const k of ['what', 'does', 'undo']) if (!nonEmpty(e[k])) throw new Error(`${where}: part ${part.id}: explain.${k} is empty`);
    if (!Array.isArray(e.changes) || !e.changes.length || !e.changes.every(nonEmpty)) throw new Error(`${where}: part ${part.id}: explain.changes is missing or empty`);
  }
  if (pack.workflow !== undefined) validateWorkflow(pack, where);
  return pack;
}

const WHO = new Set(['role', 'you', 'agent', 'script']);
const SETTINGS = new Set(['security', 'merge']);
const STEP_KEYS = new Set(['id', 'label', 'what', 'who', 'role', 'part', 'setting', 'tool', 'note', 'noteMany', 'pool', 'swap', 'also', 'alsoNote', 'use', 'beside', 'variants']);
const OVERRIDE_KEYS = new Set(['what', 'role', 'also', 'alsoNote', 'pool', 'vendor', 'use', 'note']);

/**
 * A pack's `workflow` (catalog metadata for the Packs diagram, never installed):
 * { command, note?, variants?: [{ id, label, hint?, twins? }], steps: [step] } or
 * { command, strip, stripWho: agent|you|script }. A step is { id, label, what?, who: role|you|agent|script,
 * role? (required for who "role"), part? (one of the pack's parts), setting?
 * ("security"), tool?, note?, pool?, swap? ("grade"), also?, alsoNote?, beside? (the id of the step
 * just before, which runs at the same time; never a chain),
 * variants?: { <variant id>: override } }. Throws naming the first gap.
 */
function validateWorkflow(pack, where) {
  const w = pack.workflow;
  const at = `${where}: workflow`;
  if (!w || typeof w !== 'object' || Array.isArray(w)) throw new Error(`${at} must be an object`);
  if (!nonEmpty(w.command)) throw new Error(`${at}.command is missing`);
  if (w.note !== undefined && !nonEmpty(w.note)) throw new Error(`${at}.note must be text`);
  if (w.strip !== undefined) {
    if (!nonEmpty(w.strip)) throw new Error(`${at}.strip must be text`);
    if (w.steps !== undefined || w.variants !== undefined) throw new Error(`${at}: a strip has no steps or variants`);
    if (!['agent', 'you', 'script'].includes(w.stripWho)) throw new Error(`${at}.stripWho must be agent, you or script`);
    return;
  }
  if (!Array.isArray(w.steps) || !w.steps.length) throw new Error(`${at}: needs steps, or a one-line strip`);
  const variants = w.variants ?? [];
  if (!Array.isArray(variants)) throw new Error(`${at}.variants must be a list`);
  const vids = new Set();
  for (const v of variants) {
    if (!nonEmpty(v?.id) || !nonEmpty(v?.label) || vids.has(v.id)) throw new Error(`${at}: each variant needs a unique id and a label`);
    if (v.twins !== undefined && !(Array.isArray(v.twins) && v.twins.length && v.twins.every((h) => HARNESSES.includes(h)))) throw new Error(`${at}: variant ${v.id}: twins must list harness ids`);
    vids.add(v.id);
  }
  const parts = new Set(pack.parts.map((p) => p.id));
  const ids = new Set();
  const checkRole = (sid, key, value) => { if (value !== undefined && !nonEmpty(value)) throw new Error(`${at}: step ${sid}: ${key} must be a role name`); };
  for (const s of w.steps) {
    if (!nonEmpty(s?.id) || ids.has(s.id)) throw new Error(`${at}: each step needs a unique id`);
    ids.add(s.id);
    if (!nonEmpty(s.label)) throw new Error(`${at}: step ${s.id}: label is missing`);
    for (const k of Object.keys(s)) if (!STEP_KEYS.has(k)) throw new Error(`${at}: step ${s.id}: unknown field ${k}`);
    if (!WHO.has(s.who)) throw new Error(`${at}: step ${s.id}: who must be role, you, agent or script`);
    if (s.who === 'role' && !nonEmpty(s.role)) throw new Error(`${at}: step ${s.id}: a role step names its role`);
    if (s.who !== 'role' && s.role !== undefined) throw new Error(`${at}: step ${s.id}: only a role step names a role`);
    checkRole(s.id, 'also', s.also);
    if (s.part !== undefined && !parts.has(s.part)) throw new Error(`${at}: step ${s.id}: part ${s.part} is not one of this pack's parts`);
    if (s.setting !== undefined && !SETTINGS.has(s.setting)) throw new Error(`${at}: step ${s.id}: setting ${s.setting} is not one the studio reads`);
    if (s.swap !== undefined && s.swap !== 'grade') throw new Error(`${at}: step ${s.id}: swap must be "grade"`);
    for (const k of ['what', 'tool', 'note', 'noteMany', 'pool', 'alsoNote']) if (s[k] !== undefined && !nonEmpty(s[k])) throw new Error(`${at}: step ${s.id}: ${k} must be text`);
    if (s.use !== undefined && !['alt', 'both'].includes(s.use)) throw new Error(`${at}: step ${s.id}: use must be alt or both`);
    if (s.beside !== undefined) {
      const i = w.steps.indexOf(s), prev = w.steps[i - 1];
      if (!prev || s.beside !== prev.id || prev.beside !== undefined) throw new Error(`${at}: step ${s.id}: beside must name the step just before it, which is not beside another`);
    }
    for (const [vid, o] of Object.entries(s.variants || {})) {
      if (!vids.has(vid)) throw new Error(`${at}: step ${s.id}: variant ${vid} is not one of the workflow's variants`);
      for (const k of Object.keys(o || {})) if (!OVERRIDE_KEYS.has(k)) throw new Error(`${at}: step ${s.id}: variant ${vid}: unknown field ${k}`);
      checkRole(s.id, `variant ${vid} role`, o.role);
      checkRole(s.id, `variant ${vid} also`, o.also);
      if (o.use !== undefined && !['alt', 'both'].includes(o.use)) throw new Error(`${at}: step ${s.id}: variant ${vid}: use must be alt or both`);
      if (o.vendor !== undefined && !HARNESSES.includes(o.vendor)) throw new Error(`${at}: step ${s.id}: variant ${vid}: vendor must be a harness id`);
    }
  }
}

export function loadCatalog() {
  const ids = fs.readdirSync(PACKS_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(PACKS_DIR, d.name, 'pack.json'))).map((d) => d.name);
  ids.sort((a, b) => (ORDER.indexOf(a) + 1 || 99) - (ORDER.indexOf(b) + 1 || 99) || a.localeCompare(b));
  return ids.map((id) => {
    return validatePack(JSON.parse(fs.readFileSync(path.join(PACKS_DIR, id, 'pack.json'), 'utf8')));
  });
}

export function getPack(id, catalog = loadCatalog()) {
  const pack = catalog.find((p) => p.id === id);
  if (!pack) throw Object.assign(new Error(`no pack "${id}" (packs: ${catalog.map((p) => p.id).join(', ')})`), { status: 404 });
  return pack;
}

/** A part's explanation: the pack's, with the part's own fields over it; `changes` is always the part's. */
export const explainOf = (pack, part) => ({ ...pack.explain, ...(part.explain || {}), changes: part.explain?.changes || [] });

/* ── this machine ────────────────────────────────────────────────────── */

const isExec = (p) => { try { return fs.statSync(p).isFile() && (fs.accessSync(p, fs.constants.X_OK), true); } catch { return false; } };
/** The way review.mjs looks a CLI up (its onPath): PATH only, nothing run. */
export const onPath = (name, env = process.env) => String(env.PATH || '').split(':').map((d) => d && path.join(d, name)).find((p) => p && isExec(p)) || null;

export function machine(env = process.env) {
  const home = env.HOME || homeDir() || os.homedir();
  const studio = path.join(home, '.agent-config-studio');
  const codexHome = env.CODEX_HOME ? path.resolve(env.CODEX_HOME) : path.join(home, '.codex');
  const grokHome = env.GROK_HOME ? path.resolve(env.GROK_HOME) : path.join(home, '.grok');
  const claudeHome = path.join(home, '.claude');
  const geminiHome = path.join(home, '.gemini');
  const clis = { ...Object.fromEntries(HARNESSES.map((h) => [h, onPath(h, env)])), cursor: onPath('cursor-agent', env) };
  const homes = { claude: claudeHome, codex: codexHome, grok: grokHome, cursor: path.join(home, '.cursor'), agy: geminiHome };
  const present = Object.fromEntries(Object.entries(homes).map(([h, dir]) => [h, !!clis[h] || fs.existsSync(dir)]));
  return {
    env, home, studio, claudeHome, codexHome, grokHome, geminiHome, clis, present, homes,
    statePath: path.join(studio, 'packs', 'state.json'),
    runtime: path.join(studio, 'review-gate'),
    backups: path.join(studio, 'backups'),
    node: process.execPath,
    git: onPath('git', env),
    gh: onPath('gh', env),
    modelId: onPath('model-id', env),
    askModel: onPath('ask-model', env),
  };
}

const tilde = (m, p) => (p === m.home || p.startsWith(m.home + path.sep) ? `~${p.slice(m.home.length)}` : p);

/**
 * The Codex homes the guard and the log-access part edit: ~/.codex when it
 * exists, $CODEX_HOME, and codexHomes[] from the first review-gate config
 * that exists — the same list install-agent-guard.mjs builds.
 */
export function codexHomes(m) {
  const out = [];
  if (fs.existsSync(path.join(m.home, '.codex'))) out.push(path.join(m.home, '.codex'));
  // A $CODEX_HOME that does not exist is not a Codex install: skipped, like an absent ~/.codex.
  if (m.env.CODEX_HOME && fs.existsSync(m.env.CODEX_HOME)) out.push(path.resolve(m.env.CODEX_HOME));
  for (const file of [path.join(m.runtime, 'config.json'), path.join(m.claudeHome, 'review-config.json')]) {
    if (!fs.existsSync(file)) continue;
    let doc;
    // A user file, and a parse error quotes it: read the way every user file is (lib/paths.js).
    try { doc = JSON.parse(readUserText(file)); } catch (e) { throw new Error(`Malformed review config at ${file}: ${e.message}`); }
    const list = doc?.codexHomes ?? [];
    if (!Array.isArray(list) || list.some((p) => typeof p !== 'string' || !p.trim())) throw new Error(`codexHomes in ${file} must be a list of folder paths`);
    for (const p of list) out.push(path.resolve(m.home, p.replace(/^~(?=\/|$)/, m.home)));
    break;
  }
  return [...new Set(out)];
}

/** The global git config file git writes for --global, the way install-global.sh resolves it. */
export function globalGitConfig(m) {
  if (m.env.GIT_CONFIG_GLOBAL) return path.resolve(m.env.GIT_CONFIG_GLOBAL);
  const xdg = path.join(m.env.XDG_CONFIG_HOME || path.join(m.home, '.config'), 'git', 'config');
  return !fs.existsSync(path.join(m.home, '.gitconfig')) && fs.existsSync(xdg) ? xdg : path.join(m.home, '.gitconfig');
}

function git(m, args, { allowed = [0], cwd } = {}) {
  const r = spawnSync('git', args, { encoding: 'utf8', env: m.env, cwd });
  if (r.error || !allowed.includes(r.status)) throw new Error(`git ${args.join(' ')}: ${r.error?.message || r.stderr.trim() || `exit ${r.status}`}`);
  return r;
}

const globalHooksPath = (m) => {
  const r = git(m, ['config', '--global', '--includes', '--null', '--get-all', 'core.hooksPath'], { allowed: [0, 1] });
  return r.status === 1 ? [] : r.stdout.split('\0').slice(0, -1);
};

/** A setting the pack set in the global git config: its values now, and whether that is still just the pack's value. */
function gitSetting(m, rec) {
  const r = git(m, ['config', '--global', '--null', '--get-all', rec.key], { allowed: [0, 1] });
  const values = r.status === 1 ? [] : r.stdout.split('\0').slice(0, -1);
  return { values, ours: rec.value !== undefined && values.length === 1 && values[0] === rec.value };
}

/** An earlier install made from the review-gate working copy, before packs existed. */
export function legacyReviewGate(m) {
  return [path.join(m.studio, 'review-gate-installed'), path.join(m.claudeHome, 'review-log')].filter((p) => fs.existsSync(p));
}

/* ── requirements and roles ──────────────────────────────────────────── */

/** Each requirement of `pack`: met or not, and the fix when not. */
export function requirements(pack, m, { satisfiedPacks = new Set() } = {}) {
  const req = pack.requires || {};
  const out = [];
  const want = Number(/^>=\s*(\d+)/.exec(req.node || '')?.[1] || 0);
  const major = Number(process.versions.node.split('.')[0]);
  out.push({ id: 'node', ok: major >= want, what: `node ${process.versions.node} (needs ${req.node || 'any'})`, fix: `install Node.js ${want} or newer from https://nodejs.org` });
  if (req.git) out.push({ id: 'git', ok: !!m.git, what: m.git ? `git (${m.git})` : 'git is not on PATH', fix: 'install git from https://git-scm.com/downloads' });
  if (req.modelId) {
    out.push({ id: 'model-id', ok: !!m.modelId, what: m.modelId ? `model-id (${tilde(m, m.modelId)})` : 'model-id is not on PATH', fix: 'run: acs install-model-id (it links ~/.local/bin/model-id; put ~/.local/bin on your PATH)' });
    const loaded = loadRoles({ home: m.home });
    out.push({ id: 'roles', ok: !loaded.error, what: loaded.error ? `your ACS roles cannot be read: ${loaded.error}` : 'ACS roles', fix: 'fix roles.json in ACS → Models → Roles' });
  }
  // ask-model is installed beside model-id, by the same command.
  if (req.askModel) {
    out.push({ id: 'ask-model', ok: !!m.askModel, what: m.askModel ? `ask-model (${tilde(m, m.askModel)})` : 'ask-model is not on PATH', fix: 'run: acs install-model-id (it links ~/.local/bin/ask-model beside model-id; put ~/.local/bin on your PATH)' });
  }
  const any = req.clis?.anyOf || [];
  if (any.length) {
    const have = any.filter((c) => m.clis[c]);
    out.push({ id: 'cli', ok: have.length > 0, what: have.length ? `agent CLI: ${have.join(', ')}` : `no agent CLI on PATH (needs one of ${any.join(', ')})`, fix: `install one of: ${any.join(', ')}` });
  }
  for (const dep of req.packs || []) {
    out.push({ id: `pack:${dep}`, ok: satisfiedPacks.has(dep), what: `the ${dep} pack's skill`, fix: `install it first (acs packs install ${dep}), or add --with-deps`, dep });
  }
  return out;
}

/** A family's CLI, from its id's prefix (lib/models-catalog.js vendorOf). */
function familyVendor(family, registry) {
  const id = resolveName(family, registry.models);
  return id ? vendorOf(id) : null;
}

/** The families a CLI here can run, in registry order, each with its one-line flavor. */
export function installedFamilies(m) {
  const loaded = loadRoles({ home: m.home });
  const { registry, error } = loadRegistry({ home: m.home });
  if (error) return [];
  return Object.keys(registry.models).filter((f) => registry.families?.[f]?.track !== false && m.clis[familyVendor(f, registry)])
    .map((family) => ({ family, likes: (loaded.flavor[family]?.likes || []).join(', ') }));
}

/**
 * The roles `packIds` run models from that would stop at run time: unset
 * (`missing`), or every family needs a CLI this machine lacks. Each comes
 * with a suggested fix of installed families: the shipped suggestion for an
 * unset role when a CLI here runs it, else those the roles already use, else
 * the first of each installed vendor in the registry.
 */
export function roleProblems(packIds, m) {
  const names = [...new Set(packIds.flatMap((id) => ROLE_NEEDS[id] || []))];
  if (!names.length) return [];
  const loaded = loadRoles({ home: m.home });
  const { registry, error } = loadRegistry({ home: m.home });
  if (loaded.error || error) return [];
  const installed = (f) => { const v = familyVendor(f, registry); return !!(v && m.clis[v]); };
  const used = [...new Set(Object.values(loaded.roles).flatMap((r) => r.use || []))].filter(installed);
  const fallback = [];
  for (const [family] of Object.entries(registry.models)) {
    if (registry.families?.[family]?.track === false) continue;
    const v = familyVendor(family, registry);
    if (v && m.clis[v] && !fallback.some((f) => familyVendor(f, registry) === v)) fallback.push(family);
  }
  const suggestion = used.length ? used : fallback;
  // What the user chooses from: every family a CLI here runs. No family is put forward.
  const here = installedFamilies(m).map((f) => f.family);
  const out = [];
  for (const name of names) {
    const role = loaded.roles[name];
    const use = role?.use || [];
    if (use.some(installed)) continue;
    const shipped = role ? [] : [].concat(loaded.defaults.roles[name]?.use || []).map((x) => x.family || x).filter(installed);
    out.push({ role: name, use, missing: !role, suggestion: shipped.length ? shipped : suggestion, families: here, note: loaded.defaults.roles[name]?.note || '', vendors: use.map((f) => familyVendor(f, registry) || 'unknown') });
  }
  return out;
}

/* ── per-kind targets ────────────────────────────────────────────────── */

/** The harnesses a part installs into, from what is here (or was named and forced). */
function chooseHarnesses(part, m, opts) {
  const named = opts.harnesses;
  if (!part.harnesses.length) return { use: [], refused: [] };
  const want = named ? part.harnesses.filter((h) => named.includes(h) || (h === 'claude' && named.includes('grok'))) : part.harnesses;
  const here = (h) => m.present[h] || (h === 'claude' && m.present.grok);
  const use = want.filter((h) => here(h) || opts.force);
  const refused = named ? want.filter((h) => !here(h) && !opts.force) : [];
  return { use, refused };
}

function agySkillSource(src, rel) {
  if (path.basename(rel) !== 'SKILL.md') return { src };
  const { bytes, mode } = sourceSnap({ src });
  return { content: bytes.toString('utf8').replaceAll('$HOME/.claude/skills/', '$HOME/.gemini/config/skills/'), mode };
}

function* shippedSkills(m, part, harnesses) {
  for (const f of part.files) {
    const match = SKILL_PATH.exec(f);
    if (!match) continue;
    const [, variant, rel] = match;
    const skill = path.dirname(rel);
    const files = [[rel, f]];
    if (path.basename(rel) === 'SKILL.md') {
      for (const reference of part.skillReferences?.[skill] ?? []) {
        files.push([path.join(skill, path.basename(reference)), reference]);
      }
    }
    for (const [target, file] of files) {
      const src = path.join(ROOT, file);
      if (harnesses.includes(variant)) yield [path.join(m.homes[variant], 'skills', target), { src }];
      if (variant === 'claude' && harnesses.includes('agy')) {
        yield [path.join(m.geminiHome, 'config', 'skills', target), agySkillSource(src, target)];
      }
    }
  }
}
const instructionsDest = (m, h) => {
  if (h === 'claude') return path.join(m.claudeHome, 'CLAUDE.md');
  if (h === 'codex') return path.join(m.codexHome, 'AGENTS.md');
  if (h === 'agy') return path.join(m.geminiHome, 'GEMINI.md');
  throw new Error(`no global instruction file for harness "${h}"`);
};
const blockLimit = (m, op, real = realFile(op.dest)) => {
  const linked = limitHarnessFor(real, {
    homes: m.homes,
    resolve: (entry) => realFile(instructionPath(entry)),
  });
  const own = op.harness && HARNESS_INFO[op.harness]?.limitBytes ? HARNESS_INFO[op.harness] : null;
  return own && (!linked || own.limitBytes < linked.limitBytes) ? own : linked;
};
function blockSizeRefusal(m, op, next, limit = blockLimit(m, op)) {
  if (!limit?.limitBytes) return null;
  const size = Buffer.byteLength(next, 'utf8');
  if (size <= limit.limitBytes) return null;
  return `${tilde(m, op.dest)} would be ${size} bytes; ${limit.label} limits ${limit.file} to ${limit.limitBytes} bytes.`;
}
const needsRuntime = (part) => part.kind === 'guard' || part.kind === 'push-gate' || part.files.some((f) => /\/runtime\//.test(f));
const isWorktreeOption = (part) => part.kind === 'push-gate' && !part.files.length;
const unitKey = (packId, partId) => `${packId}/${partId}`;
/** A codex-log-access part's folder, from its manifest's writableRoot (~/…), under this machine's home. */
const writableRoot = (m, part) => path.join(m.home, part.writableRoot.slice(2));

/**
 * Every runtime file, with where it lands: what is on disk under the runtime
 * (links kept as links), plus each hook entry the push-gate part lists under
 * hooks/global/ that is not on disk. Those entries are links to run-hook in
 * the source tree, and npm pack leaves links out of the package, so here they
 * are made as links to run-hook (tests/packs-catalog.mjs checks that every
 * such link in the source points there).
 */
function runtimeFiles(m) {
  const out = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const src = path.join(dir, e.name);
      if (e.isDirectory()) walk(src);
      else out.push({ src, dest: path.join(m.runtime, path.relative(RUNTIME_SRC, src)), link: e.isSymbolicLink() });
    }
  };
  walk(RUNTIME_SRC);
  const listed = JSON.parse(fs.readFileSync(path.join(PACKS_DIR, 'review-gate', 'pack.json'), 'utf8')).parts.flatMap((p) => p.files);
  const prefix = 'packs/review-gate/runtime/';
  for (const f of listed) {
    if (!f.startsWith(prefix) || fs.lstatSync(path.join(ROOT, f), { throwIfNoEntry: false })) continue;
    if (path.dirname(f) !== `${prefix}hooks/global`) throw new Error(`the review-gate runtime is missing ${f} — reinstall agent-config-studio`);
    out.push({ src: null, target: 'run-hook', dest: path.join(m.runtime, f.slice(prefix.length)), link: true });
  }
  return out;
}

/** What a put op will write: source bytes or link, and their hash. */
function sourceSnap(op) {
  if (op.content !== undefined) return { type: 'file', bytes: Buffer.from(op.content), mode: op.mode ?? 0o644 };
  if (op.target !== undefined) return { type: 'link', target: op.target };
  const st = fs.lstatSync(op.src);
  if (st.isSymbolicLink()) return { type: 'link', target: fs.readlinkSync(op.src) };
  return { type: 'file', bytes: fs.readFileSync(op.src), mode: st.mode & 0o777 };
}

function runtimeOps(m) {
  const ops = runtimeFiles(m).map((f) => ({ type: 'put', dest: f.dest, src: f.src, link: f.link, ...(f.target ? { target: f.target } : {}), scope: 'runtime' }));
  ops.push({ type: 'put', dest: path.join(m.runtime, 'hooks', 'node-path'), content: `${m.node}\n`, mode: 0o644, scope: 'runtime' });
  return ops;
}

/* ── planning ────────────────────────────────────────────────────────── */

const installedParts = (state, packId) => Object.keys(state.packs[packId]?.parts || {});
/** Whether `packId` has a skill part installed: what a pack that requires it needs. */
export const hasSkill = (state, packId, pack) => installedParts(state, packId).some((id) => pack.parts.find((p) => p.id === id)?.kind === 'skill');

const cursorHooksPath = (m) => path.join(m.homes.cursor, 'hooks.json');
const agyHooksPath = (m) => path.join(m.homes.agy, 'config', 'hooks.json');
const guardLauncher = (m) => path.join(m.runtime, 'hooks', 'agent-guard');
const guardInstaller = (m) => path.join(m.runtime, 'hooks', 'install-agent-guard.mjs');
// The installer uses its module URL, which Node resolves through symlinks.
const cursorGuardLauncherCommand = (m) => shellCommand(path.join(path.dirname(realFile(guardInstaller(m))), 'agent-guard'));
/**
 * What the guard installer is pointed at for the selected harnesses: Claude's settings, the Codex
 * homes, Cursor's hooks.json and agy's config/hooks.json.
 */
const guardTarget = (m, harnesses) => ({
  claude: harnesses.includes('claude'),
  homes: harnesses.includes('codex') ? codexHomes(m) : [],
  cursor: harnesses.includes('cursor') ? cursorHooksPath(m) : null,
  agy: harnesses.includes('agy') ? agyHooksPath(m) : null,
});
// --gemini-hooks only when agy is selected: an older installed runtime refuses the flag, and adding agy refreshes it first.
const guardArgs = (t) => [...(t.claude ? [] : ['--no-claude']), ...(t.homes.length ? t.homes.flatMap((h) => ['--codex-home', h]) : ['--no-codex']),
  ...(t.agy ? ['--gemini-hooks', t.agy] : [])];
// Older installed guards ignore the selection variables, so legacy targets can still be removed.
const guardEnv = (t) => ({ ACS_PACKS_CURSOR_GUARD: t.cursor ? '1' : '0', ACS_PACKS_AGY_GUARD: t.agy ? '1' : '0' });

/** The delegated installers' touch lists: the files they may write, for the preview and the backup. */
function guardTouches(m, t) {
  const files = [];
  // The installer's own default: Claude's settings only when ~/.claude is here.
  if (t.claude && fs.existsSync(m.claudeHome)) files.push(path.join(m.claudeHome, 'settings.json'));
  for (const h of t.homes) files.push(path.join(h, 'hooks.json'), path.join(h, 'config.toml'));
  if (t.cursor) files.push(t.cursor);
  if (t.agy) files.push(t.agy);
  files.push(path.join(m.studio, 'review-gate-agent-guard.json'));
  return files;
}
function guardOp(m, target, { uninstall } = {}) {
  return { type: 'delegate', what: 'guard', touches: guardTouches(m, target), args: guardArgs(target), cursor: target.cursor, agy: target.agy, uninstall };
}
const cursorGuardPresent = (m, dest) => cursorGuardActive(cursorConfig(dest, snapshot(dest), CURSOR_SHELL_EVENT), cursorGuardLauncherCommand(m));
const agyGuardPresent = (m, dest) => agyGuardActive(readGeminiHooks(dest, snapshot(dest)?.bytes), cursorGuardLauncherCommand(m));
const cursorGuardRepair = 'acs packs update review-gate --replace';
const pushGateTouches = (m) => [globalGitConfig(m), path.join(m.studio, 'review-gate-global-hook.json')];
function worktreeTouches(m) {
  const wt = m.env.WT_HOME || path.join(m.home, '.config', 'worktree');
  const src = path.join(m.studio, 'worktree-source');
  return [path.join(wt, 'wt.zsh'), path.join(wt, 'defaults.conf'), path.join(m.env.ZDOTDIR || m.home, '.zshrc'), path.join(src, 'wt.zsh'), path.join(src, 'defaults.conf')];
}

// The launcher is run directly by Cursor, so it must be executable; the source file in the package need not be.
const CURSOR_LAUNCHER_MODE = 0o755;
const cursorLauncherNotExecutable = (snap) => snap?.type === 'file' && !(snap.mode & 0o100);

const cursorPart = (part) => part.kind === 'cursor-session' || part.kind === 'cursor-turns';
const cursorDir = (m, part) => path.join(m.studio, 'cursor', 'hooks', ...(part.kind === 'cursor-turns' ? ['turns'] : []));

function cursorFiles(m, part) {
  const dir = cursorDir(m, part);
  return [
    ...part.files.map((f) => ({
      type: 'put', dest: path.join(dir, path.basename(f)),
      ...(path.basename(f) === part.id
        ? { content: sourceSnap({ src: path.join(ROOT, f) }).bytes, mode: CURSOR_LAUNCHER_MODE }
        : { src: path.join(ROOT, f) }),
    })),
    { type: 'put', dest: path.join(dir, 'node-path'), content: `${m.node}\n` },
  ];
}

// hooks.json holds a shell command line: a path with unusual characters is single-quoted.
function cursorHook(m, part) {
  const launcher = path.join(cursorDir(m, part), part.id);
  const events = part.kind === 'cursor-turns' ? ['stop', 'sessionEnd'] : ['sessionStart'];
  return { type: 'cursor-hook', dest: cursorHooksPath(m), command: shellCommand(launcher), events };
}

const cursorConfig = (dest, snap, event) => readCursorConfig(dest, snap?.bytes, event);
const cursorEvents = (op) => op.events ?? ['sessionStart'];
const cursorHookEvents = (op, snap) => cursorEvents(op).map((event) => [event, cursorConfig(op.dest, snap, event).hooks?.[event] ?? []]);
const missingCursorHooks = (op, snap) => cursorHookEvents(op, snap)
  .filter(([, entries]) => !entries.some((entry) => entry?.command === op.command))
  .map(([event]) => event);

// Only an entry that is exactly { command } is ours to remove.
const cursorHookIndex = (entries, command) => entries?.findIndex((entry) =>
  entry?.command === command && Object.keys(entry).length === 1) ?? -1;

function removeCursorHooks(dest, snap, rec) {
  const events = cursorHookEvents({ ...rec, dest }, snap);
  const doc = cursorConfig(dest, snap, events[0][0]);
  let removed = false;
  for (const [event, entries] of events) {
    const at = cursorHookIndex(entries, rec.command);
    if (at === -1) continue;
    doc.hooks[event].splice(at, 1);
    removed = true;
  }
  return removed ? `${JSON.stringify(doc, null, 2)}\n` : null;
}

function planCursorHook(plan, op, { repair = false } = {}) {
  try {
    const missing = missingCursorHooks(op, snapshot(op.dest));
    if (!missing.length) return [];
    if (repair && !plan.opts.replace) {
      plan.kept.push({ path: op.dest, why: `the Cursor ${missing.join(', ')} hook is gone (--replace puts it back)` });
      return [];
    }
    return [{ ...op, pendingEvents: missing }];
  } catch (e) { plan.refusals.push(e.message); return []; }
}

/**
 * Everything an install of `packId` would do, without doing any of it.
 * opts: { parts, harnesses, force, withDeps, fixRoles, setRoles: {role: [families]} }.
 * `refusals` non-empty means nothing may be written.
 */
export function planInstall(packId, opts = {}, m = machine(), state = readState(m.statePath), catalog = loadCatalog()) {
  const pack = getPack(packId, catalog);
  const plan = { action: 'install', packs: [packId], units: [], ops: [], refusals: [], warnings: [], notes: [], requirements: [], roles: [], kept: [], opts };
  const chosen = opts.parts?.length ? opts.parts : pack.parts.filter((p) => p.default).map((p) => p.id);
  for (const id of chosen) if (!pack.parts.some((p) => p.id === id)) plan.refusals.push(`${packId} has no part "${id}" (parts: ${pack.parts.map((p) => p.id).join(', ')})`);
  if (plan.refusals.length) return finish(plan, m);
  const units = chosen.map((id) => ({ pack, part: pack.parts.find((p) => p.id === id) }));

  // Pack dependencies: present already, added with consent, or refused with the reason.
  const satisfied = new Set();
  for (const dep of pack.requires?.packs || []) {
    const depPack = getPack(dep, catalog);
    if (hasSkill(state, dep, depPack)) { satisfied.add(dep); continue; }
    if (opts.withDeps) {
      satisfied.add(dep);
      for (const part of depPack.parts.filter((p) => p.default && p.kind === 'skill')) units.unshift({ pack: depPack, part, dependency: true });
      plan.packs.unshift(dep);
      plan.notes.push(`adds the ${dep} pack's ${depPack.parts.filter((p) => p.default && p.kind === 'skill').map((p) => p.id).join(', ')} skill: ${pack.title} needs it (${pack.id} requires ${dep})`);
    }
  }
  const cursorGuardOnly = units.length === 1 && units[0].part.kind === 'guard'
    && chooseHarnesses(units[0].part, m, opts).use.includes('cursor');
  for (const p of plan.packs) {
    const reqs = requirements(getPack(p, catalog), m, { satisfiedPacks: satisfied }).filter((r) => r.id !== 'cli' || !cursorGuardOnly);
    plan.requirements.push(...reqs.map((r) => ({ ...r, pack: p })));
    for (const r of reqs) if (!r.ok) {
      plan.refusals.push(r.dep
        ? `${pack.title} needs the ${r.dep} pack: its Grade and close run the review gate's review.mjs, so a build skill without it could not run its gate commands. Install ${r.dep} first (acs packs install ${r.dep}), or add --with-deps to install its skill now.`
        : `${r.what} — fix: ${r.fix}`);
    }
  }

  const wantPushGate = units.some((u) => u.part.kind === 'push-gate' && !isWorktreeOption(u.part)) || installedParts(state, 'review-gate').includes('push-gate');
  let runtimeNeeded = false, guardRuntimeFiles, guardRuntimeFor = [];
  for (const { pack: pk, part, dependency } of units) {
    const key = unitKey(pk.id, part.id);
    const rec = state.packs[pk.id]?.parts?.[part.id];
    const { use, refused } = chooseHarnesses(part, m, opts);
    for (const h of refused) plan.refusals.push(`${key}: ${h} is not installed here (no ${h} CLI on PATH and no ${tilde(m, m.homes[h])}) — install it, or pass --force to install for it anyway`);
    const unit = { key, pack: pk.id, part: part.id, kind: part.kind, title: part.title, harnesses: use, dependency: !!dependency, already: !!rec };
    const newHarnesses = use.filter((h) => !(rec?.harnesses || []).includes(h));
    if (rec && part.harnesses.length && !newHarnesses.length) { plan.notes.push(`${key} is already installed — nothing to do (acs packs update updates it)`); continue; }
    if (rec && !part.harnesses.length) { plan.notes.push(`${key} is already installed — nothing to do`); continue; }
    if (part.harnesses.length && !use.length) { plan.notes.push(`${key}: none of its harnesses (${part.harnesses.join(', ')}) is installed here — skipped`); continue; }
    if (needsRuntime(part)) runtimeNeeded = true;
    const ops = [];
    if (part.kind === 'skill') {
      for (const [dest, source] of shippedSkills(m, part, newHarnesses)) {
        ops.push({ type: 'put', dest, ...source });
      }
    } else if (part.kind === 'instructions') {
      const body = fs.readFileSync(path.join(ROOT, part.files[0]), 'utf8');
      for (const h of newHarnesses) if (h !== 'grok') ops.push({ type: 'block', dest: instructionsDest(m, h), harness: h, block: key, body });
    } else if (part.kind === 'guard') {
      const t = guardTarget(m, newHarnesses);
      if (t.cursor) {
        try { cursorGuardPresent(m, t.cursor); } catch (error) { plan.refusals.push(error.message); }
        guardRuntimeFiles = part.files; guardRuntimeFor.push('Cursor');
      }
      if (t.agy) {
        try { agyGuardPresent(m, t.agy); } catch (error) { plan.refusals.push(error.message); }
        guardRuntimeFiles = part.files; guardRuntimeFor.push('agy');
      }
      const op = guardOp(m, t);
      ops.push(op);
      if (op.touches.length === 1) plan.warnings.push(`${key}: no settings folder for the selected harnesses, so the guard has nothing to protect yet`);
    } else if (part.kind === 'push-gate' && isWorktreeOption(part)) {
      if (!wantPushGate) plan.refusals.push(`${key} needs the push gate: add --part push-gate (or install it first)`);
      ops.push({ type: 'git-set', key: 'reviewgate.worktreeProjects', value: 'true', dest: globalGitConfig(m) });
    } else if (part.kind === 'push-gate') {
      const hooks = path.join(m.runtime, 'hooks', 'global');
      const real = fs.existsSync(hooks) ? realFile(hooks) : null;
      const current = m.git ? globalHooksPath(m) : [];
      const foreign = current.filter((v) => v !== hooks && v !== real);
      if (foreign.length) {
        plan.refusals.push(`${key}: your global git config already sets core.hooksPath = ${foreign.join(', ')} (another hook manager). The push gate needs that setting for itself, and replacing it would switch off the hooks it points at. To use the push gate, remove it (git config --global --unset core.hooksPath), move those hooks into each repo's own .git/hooks — the pass-through still runs them — and install again.`);
      }
      ops.push({ type: 'delegate', what: 'push-gate', touches: pushGateTouches(m) });
      ops.push({ type: 'setting', setting: `git config --global core.hooksPath = ${tilde(m, hooks)}` });
    } else if (part.kind === 'codex-log-access') {
      const homes = codexHomes(m);
      if (!homes.length) { plan.notes.push(`${key}: no Codex home here — skipped`); continue; }
      for (const h of homes) ops.push({ type: 'toml-add', dest: path.join(h, 'config.toml'), value: writableRoot(m, part) });
    } else if (part.kind === 'worktree') {
      ops.push({ type: 'delegate', what: 'worktree', touches: worktreeTouches(m) });
      if (path.basename(m.env.SHELL || '') !== 'zsh') plan.warnings.push(`${key}: your shell is ${m.env.SHELL || 'unknown'}, not zsh — the worktree commands load only in zsh`);
    } else if (cursorPart(part)) {
      ops.push(...cursorFiles(m, part), ...planCursorHook(plan, cursorHook(m, part)));
    }
    for (const op of ops) op.unit = key;
    unit.newHarnesses = newHarnesses;
    plan.units.push(unit);
    plan.ops.push(...ops);
  }
  if (runtimeNeeded && !state.runtime) plan.ops.unshift(...runtimeOps(m).map((op) => ({ ...op, unit: 'runtime' })));
  if (state.runtime && guardRuntimeFiles) {
    const sources = new Set(guardRuntimeFiles.map((file) => path.join(ROOT, file)));
    const shipped = new Map(runtimeOps(m).filter((op) => sources.has(op.src)).map((op) => [op.dest, op]));
    const recorded = Object.fromEntries([...shipped.keys()].filter((dest) => state.runtime.files[dest]).map((dest) => [dest, state.runtime.files[dest]]));
    const ops = updateFiles(recorded, shipped, opts, plan);
    if (plan.kept.some(({ path }) => shipped.has(path))) plan.refusals.push(`${guardRuntimeFor.join(' and ')} need${guardRuntimeFor.length > 1 ? '' : 's'} the current guard runtime — repair it with: ${cursorGuardRepair}`);
    plan.ops.unshift(...ops.map((op) => ({ ...op, unit: 'runtime' })));
  }
  if (runtimeNeeded) plan.runtimeRefs = plan.units.filter((u) => needsRuntime(getPack(u.pack, catalog).parts.find((p) => p.id === u.part))).map((u) => u.key);

  // The role fix-up: roles unset, or whose every family lacks a CLI here. The pack named is checked
  // even when it is already installed, so a re-run with --set-role fixes them. --fix-roles (kept
  // for compatibility, no longer offered) still takes prob.suggestion.
  adoptRoles(plan, m);
  plan.roles = roleProblems(plan.packs.filter((p) => p === packId || plan.units.some((u) => u.pack === p)), m);
  for (const prob of plan.roles) {
    const set = opts.setRoles?.[prob.role] || (opts.fixRoles ? prob.suggestion : null);
    if (set?.length) {
      prob.set = set;
      plan.ops.push({ type: 'role', role: prob.role, use: set, dest: rolesUserPath(m.home), unit: 'roles' });
    } else {
      const why = prob.missing ? 'is not set' : `(${prob.use.join(', ')}) has no family whose CLI is installed here`;
      const choose = prob.families.length
        ? `choose its model: acs packs install ${packId} --set-role ${prob.role}=<family>[,<family>…] (installed here: ${prob.families.join(', ')}); or later in ACS → Models → Roles.`
        : 'install the CLI of a family you want to run it (no installed CLI can run any family).';
      plan.warnings.push(`the ${prob.role} role ${why}, so ${prob.role === 'reviewer' ? 'every review' : `the ${prob.role} step`} will stop until you ${choose}`);
    }
  }
  for (const name of Object.keys(opts.setRoles || {})) {
    if (!plan.roles.some((r) => r.role === name)) plan.ops.push({ type: 'role', role: name, use: opts.setRoles[name], dest: rolesUserPath(m.home), unit: 'roles' });
  }
  if (plan.packs.includes('review-gate')) {
    const legacy = legacyReviewGate(m);
    if (legacy.length) plan.warnings.push(`an earlier review-gate install is here (${legacy.map((p) => tilde(m, p)).join(', ')}). This installer does not migrate it; the review script still reads the older log and config locations.`);
  }
  return finish(plan, m);
}

/**
 * A roles.json from before roles were chosen at install leans on the shipped
 * roles: write those out, unchanged, before anything else touches the file.
 * Skipped (it keeps working as it is) while the installed resolver is too old
 * to read the result.
 */
function adoptRoles(plan, m) {
  const pending = pendingAdoption(m.home);
  if (!pending) return;
  if (resolverStale(m.home)) {
    plan.notes.push('your roles.json still takes the roles you never set from ACS\'s shipped suggestions; run acs install-model-id, then acs packs update, to write them into it');
    return;
  }
  plan.ops.unshift({ type: 'adopt-roles', roles: pending.roles, dest: rolesUserPath(m.home), unit: 'roles' });
}

/** Everything update would do for the installed packs (all, or `packIds`). */
export function planUpdate(packIds, opts = {}, m = machine(), state = readState(m.statePath), catalog = loadCatalog()) {
  const ids = packIds?.length ? packIds : Object.keys(state.packs);
  const plan = { action: 'update', packs: ids, units: [], ops: [], refusals: [], warnings: [], notes: [], requirements: [], roles: [], kept: [], opts };
  adoptRoles(plan, m);
  const newSkills = new Set();
  for (const id of ids) {
    const pack = getPack(id, catalog);
    const st = state.packs[id];
    if (!st) { plan.refusals.push(`${id} is not installed`); continue; }
    for (const [partId, rec] of Object.entries(st.parts)) {
      const part = pack.parts.find((p) => p.id === partId);
      const key = unitKey(id, partId);
      if (!part) { plan.notes.push(`${key} is no longer in the pack; uninstall removes it`); continue; }
      const ops = [];
      if (part.kind === 'skill') {
        const shipped = new Map(shippedSkills(m, part, rec.harnesses));
        ops.push(...updateFiles(rec.files, shipped, opts, plan));
        if (ops.some((op) => op.type === 'put' && !op.recordOnly)) newSkills.add(id);
      } else if (part.kind === 'instructions') {
        const body = fs.readFileSync(path.join(ROOT, part.files[0]), 'utf8');
        for (const [dest, frec] of Object.entries(rec.files)) {
          if (frec.body === sha(body)) continue;
          const text = snapshot(dest)?.bytes.toString('utf8') ?? '';
          const found = findBlock(text, key);
          const harness = (rec.harnesses || []).find((h) => h !== 'grok' && instructionsDest(m, h) === dest);
          if (found && sha(found.body) === frec.body) ops.push({ type: 'block', dest, harness, block: key, body });
          else if (opts.replace) ops.push({ type: 'block', dest, harness, block: key, body, replacing: true });
          else plan.kept.push({ path: dest, why: found ? 'you edited the block' : 'the block is gone from the file' });
        }
      } else if (part.kind === 'guard' && rec.harnesses.some((h) => h === 'cursor' || h === 'agy')) {
        const missing = [];
        for (const [h, present, label] of [['cursor', cursorGuardPresent, 'Cursor'], ['agy', agyGuardPresent, 'agy']]) {
          if (!rec.harnesses.includes(h)) continue;
          const dest = guardTarget(m, [h])[h];
          try {
            if (!present(m, dest)) {
              if (opts.replace) missing.push(h);
              else plan.kept.push({ path: dest, why: `the ${label} shell guard is missing (--replace puts it back)` });
            }
          } catch (error) { plan.refusals.push(error.message); }
        }
        if (missing.length) ops.push(guardOp(m, guardTarget(m, missing)));
      } else if (cursorPart(part)) {
        const hook = cursorHook(m, part);
        const assets = Object.fromEntries(Object.entries(rec.files).filter(([dest]) => dest !== hook.dest));
        const shipped = new Map();
        for (const op of cursorFiles(m, part)) {
          if (op.mode === CURSOR_LAUNCHER_MODE && cursorLauncherNotExecutable(snapshot(op.dest))) {
            // A recorded file omitted from shipped would be treated as a removal.
            delete assets[op.dest];
            if (opts.replace) ops.push({ ...op, replacing: true });
            else plan.kept.push({ path: op.dest, why: 'the Cursor launcher is not executable (--replace repairs it)' });
          } else shipped.set(op.dest, op);
        }
        ops.push(...updateFiles(assets, shipped, opts, plan), ...planCursorHook(plan, hook, { repair: true }));
      } else if (part.kind === 'worktree') {
        const tools = path.join(ROOT, 'tools', 'worktree');
        const [wtz, dflt] = worktreeTouches(m);
        const shippedDefaults = sha(fs.readFileSync(path.join(tools, 'defaults.conf')));
        const changed = ['wt.zsh', 'defaults.conf'].some((n) => sha(fs.readFileSync(path.join(tools, n))) !== rec.data?.source?.[n]);
        if (changed) {
          const edited = hashSnap(snapshot(wtz)) !== rec.files[wtz]?.hash;
          // defaults.conf untouched since install (what the pack wrote, or the copy it installed from) takes the new one;
          // only a customised one is kept.
          const curDefaults = hashSnap(snapshot(dflt));
          const takeDefaults = opts.replace || curDefaults === rec.files[dflt]?.hash || curDefaults === rec.data?.source?.['defaults.conf'];
          if (edited && !opts.replace) {
            plan.kept.push({ path: wtz, why: 'you edited it' });
            // install-worktree would overwrite the edited wt.zsh, so an untouched defaults.conf is replaced here directly.
            if (takeDefaults && curDefaults !== shippedDefaults) ops.push({ type: 'put', dest: dflt, src: path.join(tools, 'defaults.conf'), source: 'defaults.conf' });
          } else ops.push({ type: 'delegate', what: 'worktree', touches: worktreeTouches(m), args: takeDefaults ? ['--replace-defaults'] : [] });
          if (!takeDefaults && curDefaults !== 'absent' && curDefaults !== shippedDefaults) plan.kept.push({ path: dflt, why: 'you customised it (--replace takes the new one)' });
        }
      }
      if (!ops.length) continue;
      for (const op of ops) op.unit = key;
      plan.units.push({ key, pack: id, part: partId, kind: part.kind, harnesses: rec.harnesses });
      plan.ops.push(...ops);
    }
  }
  // A skill an update puts in place must be able to run: its pack's requirements are checked as install checks them
  // (a newer skill may need something the installed one did not, such as ask-model), and an unmet one refuses the update.
  const satisfied = new Set(Object.keys(state.packs).filter((p) => { const pk = catalog.find((c) => c.id === p); return pk && hasSkill(state, p, pk); }));
  for (const id of newSkills) {
    const pack = getPack(id, catalog);
    const reqs = requirements(pack, m, { satisfiedPacks: satisfied });
    plan.requirements.push(...reqs.map((r) => ({ ...r, pack: id })));
    for (const r of reqs) if (!r.ok) plan.refusals.push(r.dep ? `${pack.title} needs the ${r.dep} pack: install it first (acs packs install ${r.dep})` : `${r.what} — fix: ${r.fix}`);
  }
  if (state.runtime && ids.some((id) => (state.runtime.refs || []).some((r) => r.startsWith(`${id}/`)))) {
    const shipped = new Map(runtimeOps(m).map((op) => [op.dest, op]));
    const ops = updateFiles(state.runtime.files, shipped, opts, plan);
    for (const op of ops) op.unit = 'runtime';
    plan.ops.unshift(...ops);
  }
  for (const id of ids) {
    const pack = catalog.find((p) => p.id === id);
    if (pack && state.packs[id] && state.packs[id].version !== pack.version) plan.notes.push(`${id}: ${state.packs[id].version} → ${pack.version}`);
  }
  return finish(plan, m);
}

/** Update ops for whole files: unchanged ones replaced, edited ones kept (or replaced with --replace), new ones added, dropped ones removed. */
function updateFiles(recs, shipped, opts, plan) {
  const ops = [];
  for (const [dest, source] of shipped) {
    const op = { type: 'put', dest, ...source };
    const want = hashSnap(sourceSnap(op));
    const rec = recs[dest];
    const cur = hashSnap(snapshot(dest, { link: !!op.link }));
    // The shipped copy is the one installed: only a file removed or edited since needs anything (below).
    if (rec && want === rec.hash && cur === rec.hash) continue;
    if (!rec || cur === rec.hash) { if (cur !== want) ops.push(op); else ops.push({ ...op, recordOnly: true }); continue; }
    if (cur === want) { ops.push({ ...op, recordOnly: true }); continue; }
    if (opts.replace) ops.push({ ...op, replacing: true });
    else plan.kept.push({ path: dest, why: cur === 'absent' ? 'you removed it (--replace puts it back)' : 'you edited it (--replace backs it up and takes the new one)' });
  }
  for (const [dest, rec] of Object.entries(recs)) {
    if (shipped.has(dest)) continue;
    ops.push({ type: 'restore', dest, rec, link: rec.link });
  }
  return ops;
}

/** Everything uninstall would do. `parts` empty means every installed part of the pack. */
export function planUninstall(packId, opts = {}, m = machine(), state = readState(m.statePath), catalog = loadCatalog()) {
  const pack = getPack(packId, catalog);
  const plan = { action: 'uninstall', packs: [packId], units: [], ops: [], refusals: [], warnings: [], notes: [], requirements: [], roles: [], kept: [], opts };
  const st = state.packs[packId];
  if (!st) { plan.refusals.push(`${packId} is not installed`); return finish(plan, m); }
  let chosen = opts.parts?.length ? opts.parts : Object.keys(st.parts);
  for (const id of chosen) if (!st.parts[id]) plan.refusals.push(`${packId}/${id} is not installed`);
  // The worktree-projects option goes with the push gate it rides on.
  const option = pack.parts.find((p) => isWorktreeOption(p));
  if (option && chosen.includes('push-gate') && st.parts[option.id] && !chosen.includes(option.id)) {
    chosen = [...chosen, option.id];
    plan.notes.push(`also removes ${unitKey(packId, option.id)}: it needs the push gate`);
  }
  // An untouched hooks.json can return to its exact original bytes when
  // writes to it are undone in reverse install order.
  if (packId === 'cursor') chosen = Object.keys(st.parts).filter((id) => chosen.includes(id)).reverse();
  // A pack that needs this one keeps it, unless forced.
  const leaving = new Set(chosen);
  const remainingSkill = Object.keys(st.parts).some((id) => !leaving.has(id) && pack.parts.find((p) => p.id === id)?.kind === 'skill');
  for (const other of catalog) {
    if (other.id === packId || !state.packs[other.id] || !(other.requires?.packs || []).includes(packId) || remainingSkill) continue;
    if (!opts.force) plan.refusals.push(`${other.title} is installed and needs ${pack.title} (its gate commands run review.mjs). Uninstall ${other.id} first, or pass --force.`);
  }
  for (const id of chosen) {
    const rec = st.parts[id];
    if (!rec) continue;
    const key = unitKey(packId, id);
    const ops = [];
    if (rec.kind === 'guard') {
      const t = guardTarget(m, rec.harnesses);
      if (t.cursor) {
        try { cursorGuardPresent(m, t.cursor); } catch (error) { plan.refusals.push(error.message); }
      }
      if (t.agy) {
        try { agyGuardPresent(m, t.agy); } catch (error) { plan.refusals.push(error.message); }
      }
      ops.push(guardOp(m, t, { uninstall: true }));
    }
    else if (rec.kind === 'push-gate' && rec.data?.setting !== 'reviewgate.worktreeProjects') {
      const hooks = path.join(m.runtime, 'hooks', 'global');
      const real = fs.existsSync(hooks) ? realFile(hooks) : hooks;
      const current = m.git ? globalHooksPath(m) : [];
      if (current.some((v) => v !== hooks && v !== real)) {
        // core.hooksPath is no longer the push gate's: it is kept, and only the gate's own record goes
        // (its installer refuses to uninstall over a changed core.hooksPath).
        const own = pushGateTouches(m)[1];
        if (rec.files[own]) ops.push({ type: 'restore', dest: own, rec: rec.files[own] });
        ops.push({ type: 'setting', setting: `git config --global core.hooksPath: kept (it is now ${current.join(', ')}, not the push gate's)` });
        plan.kept.push({ path: globalGitConfig(m), why: `core.hooksPath is now ${current.join(', ')}, not the push gate's ${tilde(m, hooks)}: kept` });
      } else {
        ops.push({ type: 'delegate', what: 'push-gate', touches: pushGateTouches(m), uninstall: true });
        ops.push({ type: 'setting', setting: 'git config --global core.hooksPath: restored to what it was before' });
      }
    } else {
      for (const [dest, frec] of Object.entries(rec.files)) ops.push({ type: 'restore', dest, rec: frec, link: frec.link });
    }
    for (const op of ops) op.unit = key;
    plan.units.push({ key, pack: packId, part: id, kind: rec.kind, harnesses: rec.harnesses });
    plan.ops.push(...ops);
  }
  // The runtime goes with its last reference.
  if (state.runtime) {
    const gone = new Set(plan.units.map((u) => u.key));
    const left = (state.runtime.refs || []).filter((r) => !gone.has(r));
    plan.runtimeRefs = left;
    const users = left.length ? [] : guardHooksLeft(m, plan.ops);
    if (users.length) {
      // A guard hook this uninstall leaves in place still runs the runtime's launcher: the runtime stays with it.
      plan.runtimeKept = true;
      plan.notes.push(`the shared review runtime stays: ${users.join(' and ')} still use${users.length === 1 ? 's' : ''} it`);
      plan.kept.push({ path: m.runtime, why: `the shared review runtime: ${users.join(' and ')} still use${users.length === 1 ? 's' : ''} it` });
    } else if (!left.length) plan.ops.push(...Object.entries(state.runtime.files).map(([dest, frec]) => ({ type: 'restore', dest, rec: frec, link: frec.link, unit: 'runtime' })));
    else if (left.length !== (state.runtime.refs || []).length) plan.notes.push(`the shared review runtime stays: ${left.join(', ')} still use${left.length === 1 ? 's' : ''} it`);
  }
  return finish(plan, m);
}

/**
 * The agent guard hooks that stay after `ops` run and still call the runtime's
 * launcher: Claude's settings, each Codex home's hooks.json, Cursor's hooks.json and agy's config/hooks.json, read the way
 * install-agent-guard.mjs writes them, less what a guard uninstall in `ops` removes.
 */
function guardHooksLeft(m, ops) {
  const launcher = guardLauncher(m);
  const cursorLauncher = cursorGuardLauncherCommand(m);
  const commands = new Set([shellCommand(launcher), shellCommand(realFile(launcher)), cursorLauncher]);
  const uninstalls = ops.filter((o) => o.type === 'delegate' && o.what === 'guard' && o.uninstall);
  const stripped = new Set(uninstalls.flatMap((o) => o.touches.filter((t) => t !== o.cursor && t !== o.agy).map(realFile)));
  let homes = [];
  try { homes = codexHomes(m); } catch {}
  try { homes.push(...Object.keys(JSON.parse(fs.readFileSync(path.join(m.studio, 'review-gate-agent-guard.json'), 'utf8')).homes || {})); } catch {}
  const files = [['the Claude agent guard', path.join(m.claudeHome, 'settings.json')], ...[...new Set(homes)].map((h) => [`the Codex agent guard (${tilde(m, h)})`, path.join(h, 'hooks.json')])];
  const out = [];
  for (const [who, file] of files) {
    if (stripped.has(realFile(file))) continue;
    let doc;
    try { doc = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { continue; }
    const groups = Array.isArray(doc?.hooks?.PreToolUse) ? doc.hooks.PreToolUse : [];
    if (groups.some((g) => Array.isArray(g?.hooks) && g.hooks.some((h) => h?.type === 'command' && commands.has(h.command)))) out.push(who);
  }
  try {
    const cursor = cursorHooksPath(m);
    const entries = cursorConfig(cursor, snapshot(cursor), CURSOR_SHELL_EVENT).hooks?.[CURSOR_SHELL_EVENT] || [];
    const remove = uninstalls.some((op) => op.cursor);
    const cursorCommands = new Set([...commands, ...[...commands].map(cursorCommand)]);
    if (entries.some((entry) => cursorCommands.has(entry?.command) && !(remove && isCursorGuardEntry(entry, cursorLauncher)))) {
      out.push('the Cursor agent guard');
    }
  } catch {}
  try {
    const agy = agyHooksPath(m);
    const groups = readGeminiHooks(agy, snapshot(agy)?.bytes)[AGY_GUARD_KEY]?.PreToolUse;
    const remove = uninstalls.some((op) => op.agy);
    const agyCommands = new Set([...commands].map(agyCommand));
    if (!remove && Array.isArray(groups) && groups.some((g) => Array.isArray(g?.hooks) && g.hooks.some((h) => agyCommands.has(h?.command)))) {
      out.push('the agy agent guard');
    }
  } catch {}
  return out;
}

/**
 * The preview: one row per file or setting, and the folders used for the
 * backups and the record. Uninstall rows say what each restore will do.
 */
function finish(plan, m) {
  const rows = [];
  const seen = new Set();
  const hookRestores = new Map();
  const blockTexts = new Map();
  const row = (r) => { const k = `${r.path || r.setting}`; if (seen.has(k)) return; seen.add(k); rows.push(r); };
  for (const op of plan.ops) {
    if (op.type === 'setting') { row({ setting: op.setting, unit: op.unit }); continue; }
    if (op.type === 'adopt-roles') { row({ path: op.dest, unit: op.unit, action: 'edit', note: `${op.roles.length ? `${op.roles.join(', ')} written out with the models they run today` : 'every role is already written out'} — shipped suggestions no longer fill roles (version 2)` }); row({ dir: path.join(m.studio, 'history'), path: path.join(m.studio, 'history') + path.sep, unit: 'roles', action: 'record', note: 'ACS history of roles.json' }); continue; }
    if (op.type === 'role') { row({ path: op.dest, unit: op.unit, action: snapshot(op.dest) ? 'edit' : 'create', note: `${op.role} role → ${op.use.join(', ')} (ACS's roles write path; kept after uninstall)` }); row({ dir: path.join(m.studio, 'history'), path: path.join(m.studio, 'history') + path.sep, unit: 'roles', action: 'record', note: 'ACS history of roles.json' }); continue; }
    if (op.type === 'delegate') {
      for (const t of op.touches) row({ path: t, unit: op.unit, action: op.uninstall ? 'restore-or-strip' : 'maybe', note: op.uninstall ? 'its own entries removed (exact earlier bytes back when unchanged)' : `${op.what} installer` });
      continue;
    }
    if (op.type === 'git-set') { row({ path: op.dest, unit: op.unit, action: 'edit' }); row({ setting: `git config --global ${op.key} = ${op.value}`, unit: op.unit }); continue; }
    if (op.type === 'restore') {
      const isCursorHook = op.rec.how === 'cursor-hook';
      const snap = hookRestores.has(op.dest) ? hookRestores.get(op.dest) : snapshot(op.dest, { link: !!op.link });
      const cur = hashSnap(snap);
      let action = cur === op.rec.hash && !op.rec.mixed ? (op.rec.before.absent ? 'remove' : 'restore') : cur === 'absent' ? 'gone' : surgical(op.rec) ? 'strip' : 'keep';
      let why = 'edited since install', note;
      // Unchanged, but the pre-install bytes cannot be read back: only the pack's own part comes out, or the file stays.
      const lost = action === 'restore' ? backupLost(op.rec.before) : null;
      if (lost) {
        action = surgical(op.rec) ? 'strip' : 'keep';
        note = action === 'strip' ? `unchanged since install, but ${lost}: only the pack's own part is removed` : `unchanged since install, but ${lost}: kept`;
        if (action === 'keep') why = note;
      }
      if (action === 'strip' && op.rec.how === 'git-set' && m.git) {
        // A git setting is unset only while it holds the value the pack set.
        const g = gitSetting(m, op.rec);
        if (!g.values.length) { action = 'gone'; note = `${op.rec.key} is already unset`; }
        else if (!g.ours) { action = 'keep'; why = note = `${op.rec.key} is now ${g.values.join(', ')}, not the ${op.rec.value ?? 'value'} the pack set: kept`; }
      }
      if (isCursorHook) {
        try {
          if (action === 'strip') {
            const next = removeCursorHooks(op.dest, snap, op.rec);
            if (next === null) { action = 'keep'; why = note = 'the Cursor hook entries were removed or edited'; }
            else hookRestores.set(op.dest, { ...snap, bytes: Buffer.from(next) });
          }
          if (action === 'remove' || action === 'restore') {
            hookRestores.set(op.dest, action === 'remove' ? null : readBackup(op.rec.before));
          }
        } catch (e) { plan.refusals.push(e.message); }
      }
      op.planned = action;
      if (action === 'keep') plan.kept.push({ path: op.dest, why });
      const details = note || { remove: 'unchanged since install', restore: 'unchanged since install: its exact earlier bytes come back', strip: 'edited since install: only the pack\'s own part is removed', keep: 'edited since install: kept', gone: 'already gone' }[action];
      const prior = isCursorHook && rows.find((r) => r.path === op.dest);
      if (prior && ['remove', 'restore', 'strip'].includes(action)) Object.assign(prior, { action, note: details });
      else row({ path: op.dest, unit: op.unit, action, note: details });
      continue;
    }
    const cur = snapshot(op.dest, { link: !!op.link });
    if (op.type === 'block') {
      const real = realFile(op.dest);
      const limit = blockLimit(m, op, real);
      if (limit) {
        const base = blockTexts.has(real) ? blockTexts.get(real) : (cur?.bytes.toString('utf8') ?? '');
        try {
          const next = upsertBlock(base, op.block, op.body);
          blockTexts.set(real, next);
          const over = blockSizeRefusal(m, op, next, limit);
          if (over) plan.refusals.push(over);
        } catch (e) { plan.refusals.push(e.message); }
      }
    }
    const action = op.recordOnly ? 'record' : !cur ? 'create' : op.type === 'put' ? (op.replacing ? 'replace-edited' : 'replace') : 'edit';
    row({ path: op.dest, unit: op.unit, action, note: op.type === 'block' ? 'one marked block; the rest of the file is untouched' : op.type === 'toml-add' ? `writable_roots += ${op.value}` : op.type === 'cursor-hook'
      ? `add Cursor hooks for ${[...new Set(plan.ops.filter((o) => o.type === 'cursor-hook' && o.dest === op.dest).flatMap((o) => o.pendingEvents))].join(', ')}`
      : undefined });
  }
  const writes = rows.some((r) => r.path && !['keep', 'gone', 'record'].includes(r.action)) || plan.ops.some((o) => o.type === 'role' || o.type === 'adopt-roles');
  if (writes || plan.ops.some((o) => o.recordOnly)) {
    rows.push({ dir: m.backups, path: m.backups + path.sep, action: 'backup', note: 'a new folder with a copy of every existing file before it changes' });
    rows.push({ path: m.statePath, action: 'record', note: 'what was installed, its hashes and backups' });
  }
  plan.preview = rows;
  return plan;
}

const surgical = (rec) => ['block', 'toml-add', 'git-set', 'zshrc', 'cursor-hook'].includes(rec.how);
/** Why a recorded pre-install file cannot be restored (its backup is gone or no longer verifies), or null. */
function backupLost(before) {
  try { readBackup(before); return null; } catch (e) { return backupWhy(before, e); }
}
const backupWhy = (before, e) => (e.code === 'ENOENT' ? `its pre-install backup ${before.backup} is missing` : `its pre-install backup ${e.code ? `cannot be read (${e.message})` : `${before.backup} changed since it was taken`}`);

/* ── applying ────────────────────────────────────────────────────────── */

const signature = (plan) => JSON.stringify([plan.preview.map((r) => [r.path, r.setting, r.action]), plan.refusals]);

/**
 * The preview's signature, as the page carries it back with an apply: the
 * server re-plans and refuses when it differs, the same check apply makes
 * again inside the lock.
 */
export const planSignature = (plan) => sha(signature(plan)).slice('sha256:'.length);

/** How a preview row reads: a mark and a few words per action, for the CLI and the Packs card alike. */
export const PREVIEW_SYMBOL = { create: '+', replace: '~', 'replace-edited': '~', edit: '~', remove: '-', restore: '<', strip: '~', keep: '=', gone: ' ', record: '·', backup: '·', maybe: '?', 'restore-or-strip': '<' };
export const PREVIEW_WHAT = {
  create: 'new file', replace: 'replaced (the file there now is backed up first)', 'replace-edited': 'your edit is backed up, then replaced', edit: 'edited (backed up first)',
  remove: 'removed', restore: 'restored', strip: 'only the pack\'s part removed', keep: 'kept', gone: 'already gone', record: 'record', backup: 'backups',
  maybe: 'may change', 'restore-or-strip': 'restored or stripped',
};

/**
 * Do what `plan` says, under the state lock. The plan is rebuilt inside the
 * lock; if it no longer matches the preview that was shown, nothing is
 * written. Every existing file is backed up and the backup read back before
 * the first write; a failure part-way puts every touched file back.
 */
export async function apply(plan, { m = machine(), log = () => {} } = {}) {
  if (plan.refusals.length) throw Object.assign(new Error(plan.refusals.join('\n')), { status: 409 });
  return withStateLock(m.statePath, async () => {
    const state = readState(m.statePath);
    const fresh = plan.action === 'install' ? planInstall(plan.packs.at(-1), plan.opts, m, state)
      : plan.action === 'update' ? planUpdate(plan.packs, plan.opts, m, state) : planUninstall(plan.packs[0], plan.opts, m, state);
    if (fresh.refusals.length) throw Object.assign(new Error(fresh.refusals.join('\n')), { status: 409 });
    if (signature(fresh) !== signature(plan)) throw Object.assign(new Error('what this would change is different from the preview (another install ran, or a file changed) — run it again to see the new preview'), { status: 409 });
    return run(fresh, state, m, log);
  });
}

function opPaths(op) {
  if (op.type === 'delegate') return op.touches;
  if (op.dest) return [op.dest];
  return [];
}

async function run(plan, state, m, log) {
  const catalog = loadCatalog();
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*$/, 'Z');
  let backupDir = null, nBackup = 0;
  const original = new Map();   // real path → {snap, link, dest}
  const realOf = (op, p) => (op.link ? path.join(realFile(path.dirname(p)), path.basename(p)) : realFile(p));
  for (const op of plan.ops) for (const p of opPaths(op)) {
    const real = realOf(op, p);
    if (!original.has(real)) original.set(real, { snap: snapshot(p, { link: !!op.link }), link: !!op.link, dest: p, dirs: missingDirs(real) });
  }
  const ensureBackupDir = () => {
    if (backupDir) return;
    let dir = path.join(m.backups, `${stamp}-packs-${plan.action}`), n = 0;
    while (fs.existsSync(dir)) dir = path.join(m.backups, `${stamp}-packs-${plan.action}-${++n}`);
    fs.mkdirSync(dir, { recursive: true });
    backupDir = dir;
  };
  const backup = (real, snap) => {
    if (!snap || snap.type === 'link') return null;
    ensureBackupDir();
    return saveBackup(backupDir, nBackup++, real, snap);
  };
  // 1. Every existing file, backed up and read back, before any write.
  const originalBackup = new Map();
  try {
    for (const [real, o] of original) originalBackup.set(real, backup(real, o.snap));
  } catch (e) {
    throw new Error(`backup failed (${e.message}) — nothing was changed`);
  }
  if (backupDir) log(`backup: ${tilde(m, backupDir)}`);

  const now = new Date().toISOString();
  const packState = (id) => {
    const pack = catalog.find((p) => p.id === id);
    state.packs[id] ??= { version: pack.version, installedAt: now, parts: {} };
    return state.packs[id];
  };
  const unitState = (key) => {
    if (key === 'runtime') { state.runtime ??= { refs: [], files: {}, dirs: [] }; return state.runtime; }
    if (key === 'roles') return null;
    const [id, part] = key.split('/');
    const u = plan.units.find((x) => x.key === key);
    const ps = packState(id);
    ps.parts[part] ??= { kind: u.kind, harnesses: [], installedAt: now, files: {}, dirs: [], data: {} };
    return ps.parts[part];
  };
  const record = (us, op, before, after, how, extra = {}) => {
    if (!us) return;
    const real = realOf(op, op.dest);
    const prior = us.files[op.dest];
    const o = original.get(real);
    // The bytes just before this op: the run's original backup, or (when an
    // earlier op in this run already changed the file) a copy taken now.
    const saved = () => (o && hashSnap(o.snap) === hashSnap(before) ? originalBackup.get(real) : backup(real, before));
    const beforeRec = prior?.before ?? (before ? (before.type === 'link'
      ? { type: 'link', target: before.target, hash: hashSnap(before) }
      : { type: 'file', backup: saved(), hash: hashSnap(before), mode: before.mode })
      : { absent: true });
    // A file holding more than the pack's own part (a block, an entry) that someone edited
    // before this write: its pre-install bytes no longer stand for "without the pack", so
    // uninstall takes out only the pack's part from then on.
    const mixed = !!prior && (prior.mixed || hashSnap(before) !== prior.hash) && how !== 'whole';
    us.files[op.dest] = { hash: hashSnap(after), before: beforeRec, how, ...(mixed ? { mixed: true } : {}), ...(op.link ? { link: true } : {}), ...extra };
    for (const d of o?.dirs || []) if (!us.dirs.includes(d)) us.dirs.push(d);
  };

  const done = [];
  try {
    for (const op of plan.ops) {
      const us = op.unit ? unitState(op.unit) : null;
      if (op.type === 'setting') continue;
      if (op.type === 'put') {
        const before = snapshot(op.dest, { link: !!op.link });
        const want = sourceSnap(op);
        if (!op.recordOnly) {
          if (want.type === 'link') writeLink(op.dest, want.target); else writeAtomic(op.dest, want.bytes, want.mode);
        }
        done.push(op);
        record(us, op, before, snapshot(op.dest, { link: !!op.link }), 'whole');
        if (op.source) us.data.source = { ...us.data.source, [op.source]: hashSnap(want) };
      } else if (op.type === 'block') {
        const before = snapshot(op.dest);
        const text = before?.bytes.toString('utf8') ?? '';
        const next = upsertBlock(text, op.block, op.body);
        const over = blockSizeRefusal(m, op, next);
        if (over) throw Object.assign(new Error(over), { status: 413 });
        writeAtomic(op.dest, next, before?.mode ?? 0o644);
        done.push(op);
        record(us, op, before, snapshot(op.dest), 'block', { body: sha(op.body) });
      } else if (op.type === 'toml-add') {
        const before = snapshot(op.dest);
        const r = addRoot(before?.bytes.toString('utf8') ?? '', op.value);
        if (r.how !== 'present') { writeAtomic(op.dest, r.text, before?.mode ?? 0o600); done.push(op); }
        record(us, op, before, snapshot(op.dest), 'toml-add', { value: op.value, added: r.how });
      } else if (op.type === 'cursor-hook') {
        const before = snapshot(op.dest);
        const missing = missingCursorHooks(op, before);
        if (!missing.length) continue;
        const doc = cursorConfig(op.dest, before, missing[0]);
        if (!Object.hasOwn(doc, 'version')) doc.version = 1;
        doc.hooks ??= {};
        for (const event of missing) {
          doc.hooks[event] ??= [];
          doc.hooks[event].push({ command: op.command });
        }
        writeAtomic(op.dest, `${JSON.stringify(doc, null, 2)}\n`, before?.mode ?? 0o644);
        const prior = us.files[op.dest];
        const events = [...new Set([...(prior ? cursorEvents(prior) : []), ...missing])];
        record(us, op, before, snapshot(op.dest), 'cursor-hook', { command: op.command, events });
      } else if (op.type === 'git-set') {
        const before = snapshot(op.dest);
        git(m, ['config', '--global', op.key, op.value]);
        done.push(op);
        record(us, op, before, snapshot(op.dest), 'git-set', { key: op.key, value: op.value });
        us.data.setting = op.key;
      } else if (op.type === 'adopt-roles') {
        const r = await adoptShippedRoles({ home: m.home });
        for (const w of r.warnings || []) log(`warning: ${w}`);
        done.push(op);
        log(`roles.json: ${r.roles.length ? `${r.roles.join(', ')} written out` : 'nothing to write out'}; now version 2`);
      } else if (op.type === 'role') {
        const loaded = loadRoles({ home: m.home });
        // An unset role takes only the shipped description of the job: the families are the ones chosen here.
        const cur = loaded.roles[op.role] || { note: loaded.defaults.roles[op.role]?.note };
        const fields = Object.fromEntries(ROLE_FIELDS.filter((k) => k !== 'use' && cur[k] !== undefined).map((k) => [k, k === 'alt' ? (cur.altMember?.effort ? cur.altMember : cur.alt) : cur[k]]));
        const r = await setRole({ name: op.role, fields: { ...fields, use: op.use }, base: rolesBase(readUserRoles(m.home)), home: m.home });
        for (const w of r.warnings || []) log(`warning: ${w}`);
        done.push(op);
        log(`${op.role} role set to ${op.use.join(', ')}`);
      } else if (op.type === 'delegate') {
        const befores = new Map(op.touches.map((p) => [p, snapshot(p)]));
        if (op.what === 'worktree' && !op.uninstall) {
          const r = node(m, path.join(ROOT, 'bin', 'install-worktree.mjs'), op.args || []);
          log(r.out.trim());
          if (r.status !== 0) throw new Error(`install-worktree failed: ${r.out.trim()}`);
          // The source a file was installed from advances only when that file now holds it (a kept
          // defaults.conf leaves the update showing); a first install records what it installed from.
          const [wtz, dflt] = worktreeTouches(m);
          const prior = us.data.source || {};
          us.data.source = Object.fromEntries([['wt.zsh', wtz], ['defaults.conf', dflt]].map(([n, dest]) => {
            const shipped = sha(fs.readFileSync(path.join(ROOT, 'tools', 'worktree', n)));
            return [n, !prior[n] || hashSnap(snapshot(dest)) === shipped ? shipped : prior[n]];
          }));
        } else if (op.what === 'guard') {
          const r = node(m, guardInstaller(m), [op.uninstall ? 'uninstall' : 'install', ...op.args], guardEnv(op));
          log(r.out.trim());
          if (r.status !== 0) throw new Error(`the agent guard installer failed: ${r.out.trim()}`);
        } else if (op.what === 'push-gate') {
          const r = shScript(m, path.join(m.runtime, 'hooks', 'install-global.sh'), [op.uninstall ? 'uninstall' : 'install']);
          log(r.out.trim());
          if (r.status !== 0) throw new Error(`the push gate installer failed: ${r.out.trim()}`);
        }
        done.push(op);
        if (!op.uninstall) {
          for (const p of op.touches) {
            const after = snapshot(p);
            if (hashSnap(after) !== hashSnap(befores.get(p))) record(us, { dest: p }, befores.get(p), after, op.what === 'worktree' ? (path.basename(p) === '.zshrc' ? 'zshrc' : 'whole') : 'delegate');
          }
        }
      } else if (op.type === 'restore') {
        restoreOne(m, op, log);
        done.push(op);
        if (plan.action === 'update' && us) delete us.files[op.dest];
      }
    }

    // The record, inside the rollback: files changed with no record of them would make a retry
    // take the pack's copy for the user's original.
    if (plan.action === 'install') {
      for (const u of plan.units) {
        const us = unitState(u.key);
        us.harnesses = [...new Set([...us.harnesses, ...(u.newHarnesses || [])])];
        packState(u.pack).version = catalog.find((p) => p.id === u.pack).version;
      }
      if (plan.runtimeRefs?.length) {
        const rt = unitState('runtime');
        rt.refs = [...new Set([...rt.refs, ...plan.runtimeRefs])];
        rt.version = catalog.find((p) => p.id === 'review-gate').version;
      }
    } else if (plan.action === 'update') {
      for (const id of plan.packs) if (state.packs[id]) state.packs[id].version = catalog.find((p) => p.id === id).version;
      if (state.runtime) state.runtime.version = catalog.find((p) => p.id === 'review-gate').version;
    } else {
      const id = plan.packs[0];
      for (const u of plan.units) {
        const rec = state.packs[id].parts[u.part];
        removeDirs(rec.dirs);
        delete state.packs[id].parts[u.part];
      }
      if (!Object.keys(state.packs[id].parts).length) delete state.packs[id];
      if (state.runtime) {
        state.runtime.refs = plan.runtimeRefs || state.runtime.refs;
        if (!state.runtime.refs.length && !plan.runtimeKept) { removeDirs(state.runtime.dirs); state.runtime = null; }
      }
    }
    writeState(m.statePath, state);
  } catch (e) {
    // Put every touched file back the way it was before this run.
    for (const [, o] of [...original].reverse()) { try { restoreSnap(o.dest, o.snap, { link: o.link }); } catch {} }
    throw new Error(`${e.message} — every file this run touched was put back${backupDir ? ` (backups: ${backupDir})` : ''}`);
  }
  return { backupDir, kept: plan.kept || [], state };
}

/** Uninstall one file: exact earlier bytes when untouched since install, else only the pack's own part. */
function restoreOne(m, op, log) {
  const { dest, rec } = op;
  const cur = snapshot(dest, { link: !!rec.link });
  let lost = null;
  if (hashSnap(cur) === rec.hash && !rec.mixed) {
    if (rec.before.absent) { restoreSnap(dest, null, { link: !!rec.link }); return; }
    let before;
    try { before = readBackup(rec.before); } catch (e) { lost = backupWhy(rec.before, e); }
    if (before) { restoreSnap(dest, before, { link: !!rec.link }); return; }
    // The backup is gone or changed: the same fallback finish() previews, never a failed uninstall.
    if (!surgical(rec)) { log(`kept ${tilde(m, dest)}: unchanged since install, but ${lost}`); return; }
    log(`${tilde(m, dest)}: ${lost}; only the pack's own part removed`);
  }
  if (!cur) return;
  const text = cur.type === 'file' ? cur.bytes.toString('utf8') : '';
  let next = null;
  if (rec.how === 'block') next = removeBlock(text, op.unit);
  else if (rec.how === 'toml-add') next = rec.added === 'present' ? text : removeRoot(text, rec.value, rec.added);
  else if (rec.how === 'cursor-hook') next = removeCursorHooks(dest, cur, rec);
  else if (rec.how === 'zshrc') next = removeStanza(text);
  else if (rec.how === 'git-set') {
    // Only while it is still the value the pack set; a value changed since is the user's (finish reports it kept).
    if (gitSetting(m, rec).ours) git(m, ['config', '--global', '--unset-all', rec.key], { allowed: [0, 5] });
    return;
  } else { log(`kept ${tilde(m, dest)}: you edited it after it was installed`); return; }
  if (next !== null && next !== text) writeAtomic(dest, next, cur.mode);
}

function removeDirs(dirs = []) {
  for (const d of [...dirs].sort((a, b) => b.length - a.length)) {
    try { if (!fs.readdirSync(d).length) fs.rmdirSync(d); } catch {}
  }
}

/** The pinned node running a script this package (or its installed runtime) ships. */
function node(m, script, args, env = {}) {
  const r = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', env: { ...childEnv(m), ...env }, timeout: 300_000 });
  return { status: r.error ? 1 : r.status, out: `${r.stdout || ''}${r.stderr || ''}${r.error ? r.error.message : ''}` };
}
/**
 * The push gate's installer is a sh script that runs `node`: this process's
 * node, through a scratch folder holding only a `node` link ahead of PATH —
 * never node's own folder, which may hold real agent CLIs.
 */
function shScript(m, script, args) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'acs-pack-node-'));
  try {
    fs.symlinkSync(process.execPath, path.join(dir, 'node'));
    const r = spawnSync('/bin/sh', [script, ...args], { encoding: 'utf8', env: { ...childEnv(m), PATH: [dir, m.env.PATH || ''].join(':') }, timeout: 300_000 });
    return { status: r.error ? 1 : r.status, out: `${r.stdout || ''}${r.stderr || ''}${r.error ? r.error.message : ''}` };
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
/** The env the shipped installers run with: a $CODEX_HOME that does not exist is left out, so no Codex home is created. */
const childEnv = (m) => {
  const env = { ...m.env };
  if (env.CODEX_HOME && !fs.existsSync(env.CODEX_HOME)) delete env.CODEX_HOME;
  return env;
};

/* ── status ──────────────────────────────────────────────────────────── */

export const STATUS = {
  installed: 'installed', edited: 'edited by you', update: 'update available', broken: 'installed but not working',
  newHarness: 'a new CLI is here, not installed for it', absent: 'not installed',
};

/**
 * Each pack and part: installed, edited by you, update available, installed
 * but not working (with why), or a new harness it is not installed for.
 * `trust: true` runs the guard's Codex trust check (it starts `codex
 * app-server` per home; slow), reporting progress through `onProgress`.
 */
export async function status({ m = machine(), trust = true, onProgress = () => {} } = {}) {
  const state = readState(m.statePath);
  const catalog = loadCatalog();
  const out = { packs: [], legacy: legacyReviewGate(m).map((p) => tilde(m, p)), runtime: null };
  if (state.runtime) {
    const rt = { refs: state.runtime.refs, edited: [], update: false, missing: [] };
    for (const op of runtimeOps(m)) {
      const rec = state.runtime.files[op.dest];
      const cur = hashSnap(snapshot(op.dest, { link: !!op.link }));
      if (!rec || hashSnap(sourceSnap(op)) !== rec.hash) rt.update = true;
      if (rec && cur !== rec.hash) (cur === 'absent' ? rt.missing : rt.edited).push(tilde(m, op.dest));
    }
    out.runtime = rt;
  }
  for (const pack of catalog) {
    const st = state.packs[pack.id];
    const p = { id: pack.id, title: pack.title, version: pack.version, installedVersion: st?.version || null, parts: [] };
    for (const part of pack.parts) {
      const rec = st?.parts?.[part.id];
      const row = { id: part.id, kind: part.kind, statuses: [], details: [], harnesses: rec?.harnesses || [] };
      if (!rec) { row.statuses.push(STATUS.absent); p.parts.push(row); continue; }
      row.statuses.push(STATUS.installed);
      await partStatus(m, pack, part, rec, row, { trust, onProgress, state });
      if (st.version !== pack.version && !row.statuses.includes(STATUS.update)) row.statuses.push(STATUS.update);
      const { use } = chooseHarnesses(part, m, {});
      const fresh = use.filter((h) => !rec.harnesses.includes(h));
      if (fresh.length && part.harnesses.length) { row.statuses.push(STATUS.newHarness); row.details.push(`${fresh.join(', ')} is here now; install for it with: acs packs install ${pack.id} --part ${part.id}`); }
      if (row.statuses.length > 1) row.statuses = row.statuses.filter((s) => s !== STATUS.installed);
      p.parts.push(row);
    }
    if (pack.id === 'review-gate' && out.runtime && st) {
      const shared = p.parts.find((r) => r.id === 'code-review');
      if (shared && out.runtime.update && !shared.statuses.includes(STATUS.update)) shared.statuses.push(STATUS.update);
      if (shared && out.runtime.edited.length) { shared.statuses.push(STATUS.edited); shared.details.push(`edited in the shared runtime: ${out.runtime.edited.join(', ')}`); }
      if (shared && out.runtime.missing.length) { shared.statuses.push(STATUS.broken); shared.details.push(`missing from the shared runtime: ${out.runtime.missing.join(', ')} — put it back with: acs packs update review-gate --replace`); }
      if (shared) shared.statuses = [...new Set(shared.statuses)].filter((s, _, all) => s !== STATUS.installed || all.length === 1);
    }
    out.packs.push(p);
  }
  return out;
}

async function partStatus(m, pack, part, rec, row, { trust, onProgress }) {
  const add = (s, d) => { if (!row.statuses.includes(s)) row.statuses.push(s); if (d) row.details.push(d); };
  const key = unitKey(pack.id, part.id);
  if (part.kind === 'skill') {
    for (const [dest, frec] of Object.entries(rec.files)) {
      const cur = hashSnap(snapshot(dest));
      if (cur === 'absent') add(STATUS.broken, `missing: ${tilde(m, dest)} — put it back with: acs packs update ${pack.id} --replace`);
      else if (cur !== frec.hash) add(STATUS.edited, `edited: ${tilde(m, dest)}`);
    }
    for (const [dest, source] of shippedSkills(m, part, rec.harnesses)) {
      if (!rec.files[dest] || hashSnap(sourceSnap(source)) !== rec.files[dest].hash) add(STATUS.update);
    }
    if (pack.requires?.modelId && !m.modelId) add(STATUS.broken, 'model-id is not on PATH — run: acs install-model-id');
    if (pack.requires?.askModel && !m.askModel) add(STATUS.broken, 'ask-model is not on PATH — run: acs install-model-id');
    for (const prob of roleProblems([pack.id], m)) {
      if (prob.missing) add(STATUS.broken, `the ${prob.role} role is not set — choose its model: acs packs install ${pack.id} --set-role ${prob.role}=<family>[,<family>…], or in ACS → Models → Roles`);
      else add(STATUS.broken, `the ${prob.role} role (${prob.use.join(', ')}) has no family whose CLI is installed — choose another: acs packs install ${pack.id} --set-role ${prob.role}=<family>[,<family>…], or in ACS → Models → Roles`);
    }
  } else if (part.kind === 'instructions') {
    const body = sha(fs.readFileSync(path.join(ROOT, part.files[0]), 'utf8'));
    for (const [dest, frec] of Object.entries(rec.files)) {
      let found = null;
      try { found = findBlock(snapshot(dest)?.bytes.toString('utf8') ?? '', key); } catch (e) { add(STATUS.broken, `${tilde(m, dest)}: ${e.message}`); continue; }
      if (!found) add(STATUS.broken, `the block is gone from ${tilde(m, dest)}`);
      else if (sha(found.body) !== frec.body) add(STATUS.edited, `edited block: ${tilde(m, dest)}`);
      if (frec.body !== body) add(STATUS.update);
    }
  } else if (part.kind === 'codex-log-access') {
    for (const [dest, frec] of Object.entries(rec.files)) {
      let present = false;
      try { present = hasRoot(snapshot(dest)?.bytes.toString('utf8') ?? '', frec.value); } catch (e) { add(STATUS.broken, `${tilde(m, dest)}: ${e.message}`); continue; }
      if (!present) add(STATUS.broken, `${tilde(m, dest)} no longer lists ${tilde(m, frec.value)} in writable_roots`);
    }
  } else if (cursorPart(part)) {
    const hook = cursorHook(m, part);
    try {
      for (const event of missingCursorHooks(hook, snapshot(hook.dest))) {
        add(STATUS.broken, `the ${event} hook is gone from ${tilde(m, hook.dest)} — put it back with: acs packs update ${pack.id} --replace`);
      }
    } catch (e) { add(STATUS.broken, e.message); }
    for (const op of cursorFiles(m, part)) {
      try {
        const snap = snapshot(op.dest);
        const cur = hashSnap(snap);
        if (cur === 'absent') add(STATUS.broken, `missing: ${tilde(m, op.dest)} — put it back with: acs packs update ${pack.id} --replace`);
        else if (cur !== rec.files[op.dest]?.hash) add(STATUS.edited, `edited: ${tilde(m, op.dest)}`);
        if (op.mode === CURSOR_LAUNCHER_MODE && cursorLauncherNotExecutable(snap)) {
          add(STATUS.broken, `not executable: ${tilde(m, op.dest)} — repair it with: acs packs update ${pack.id} --replace`);
        }
        if (hashSnap(sourceSnap(op)) !== rec.files[op.dest]?.hash) add(STATUS.update);
      } catch (e) { add(STATUS.broken, e.message); }
    }
  } else if (part.kind === 'worktree') {
    if (path.basename(m.env.SHELL || '') !== 'zsh') add(STATUS.broken, `your shell is not zsh (SHELL=${m.env.SHELL || 'unset'}); the worktree commands load only in zsh`);
    const [wtz, dflt, zshrc] = worktreeTouches(m);
    if (!hasStanza(snapshot(zshrc)?.bytes.toString('utf8') ?? '') && rec.files[zshrc]) add(STATUS.broken, `${tilde(m, zshrc)} no longer loads wt.zsh`);
    for (const p of [wtz, dflt]) if (rec.files[p] && hashSnap(snapshot(p)) !== rec.files[p].hash) add(STATUS.edited, `edited: ${tilde(m, p)}`);
    const tools = path.join(ROOT, 'tools', 'worktree');
    if (['wt.zsh', 'defaults.conf'].some((n) => sha(fs.readFileSync(path.join(tools, n))) !== rec.data?.source?.[n])) add(STATUS.update);
  } else if (part.kind === 'guard') {
    onProgress(`checking the agent guard${trust ? ' and each Codex home\'s trust (this starts codex app-server once per home)' : ''}…`);
    const legacy = rec.harnesses.filter((h) => h !== 'cursor' && h !== 'agy');
    const cursor = rec.harnesses.includes('cursor') ? cursorHooksPath(m) : null;
    const agy = rec.harnesses.includes('agy') ? agyHooksPath(m) : null;
    const r = trust && legacy.length ? node(m, guardInstaller(m), ['status', ...guardArgs(guardTarget(m, legacy))], guardEnv({})) : { status: 0, out: '' };
    if (!trust) row.details.push('Codex trust not checked (--no-trust-check)');
    row.harness = {};
    for (const line of r.out.split('\n')) {
      let mm = /^Claude (Bash|Monitor): (present|missing)/.exec(line);
      if (mm) { row.harness.claude = row.harness.claude === 'not installed' || mm[2] === 'missing' ? 'not installed' : 'active'; continue; }
      mm = /^Codex (.+): entry (present|missing), (trusted|untrusted)/.exec(line);
      if (mm) row.harness[`codex ${tilde(m, mm[1])}`] = mm[2] === 'missing' ? 'not installed' : mm[3] === 'trusted' ? 'active' : 'installed but not trusted';
      mm = /Warning: Grok (.+) has \[compat\.claude\] hooks = false/.exec(line);
      if (mm) add(STATUS.broken, `Grok ignores Claude hooks: ${tilde(m, mm[1])} sets [compat.claude] hooks = false, so the guard does not protect Grok sessions`);
    }
    for (const [h, s] of Object.entries(row.harness)) if (s !== 'active') add(STATUS.broken, `${h}: ${s}${s === 'installed but not trusted' ? ' — open Codex once and trust the hook, or run: acs packs uninstall review-gate --part agent-guard then install it again' : ''}`);
    if (cursor) {
      row.harness.cursor = 'not installed';
      try {
        if (cursorGuardPresent(m, cursor)) row.harness.cursor = 'active';
        else add(STATUS.broken, `cursor: shell guard missing from ${tilde(m, cursor)} — repair it with: ${cursorGuardRepair}`);
      } catch (error) { add(STATUS.broken, error.message); }
    }
    if (agy) {
      row.harness.agy = 'not installed';
      try {
        if (agyGuardPresent(m, agy)) row.harness.agy = 'active';
        else add(STATUS.broken, `agy: shell guard missing from ${tilde(m, agy)} — repair it with: ${cursorGuardRepair}`);
      } catch (error) { add(STATUS.broken, error.message); }
    }
    if (trust && r.status !== 0) add(STATUS.broken, r.out.trim());
  } else if (part.kind === 'push-gate' && rec.data?.setting === 'reviewgate.worktreeProjects') {
    const r = git(m, ['config', '--global', '--type=bool', '--get', 'reviewgate.worktreeProjects'], { allowed: [0, 1, 128] });
    if (r.stdout.trim() !== 'true') add(STATUS.broken, 'reviewgate.worktreeProjects is no longer true in your global git config');
  } else if (part.kind === 'push-gate') {
    onProgress('checking the push gate (a test push from a bare environment, and your project folders for repos with their own hooks)…');
    const hooks = path.join(m.runtime, 'hooks', 'global');
    const current = globalHooksPath(m);
    const real = fs.existsSync(hooks) ? realFile(hooks) : hooks;
    if (!current.length || current.some((v) => v !== real && v !== hooks)) add(STATUS.broken, `global core.hooksPath is ${current.join(', ') || 'unset'}, not ${tilde(m, hooks)}: no repo is gated`);
    const probe = envIProbe(m);
    if (!probe.ok) add(STATUS.broken, `the hook does not run from a bare environment (env -i): ${probe.why}`);
    const scan = shScript(m, path.join(m.runtime, 'hooks', 'install-global.sh'), ['status']);
    const lines = scan.out.split('\n');
    const at = lines.findIndex((l) => /^Repositories with their own local core\.hooksPath/.test(l));
    row.notGated = [];
    for (const l of at >= 0 ? lines.slice(at + 1) : []) {
      const mm = /^(\/.+?): (".*")$/.exec(l);
      if (mm) { row.notGated.push(mm[1]); row.details.push(`not gated: ${tilde(m, mm[1])} sets its own core.hooksPath (${JSON.parse(mm[2].split(', ')[0])})`); }
    }
  }
}

/**
 * Run the installed pre-push hook the way a bare `env -i git push` would: a
 * scratch repo pushing to a scratch remote, git by absolute path, and an
 * environment holding nothing but HOME (and the git config location, when
 * set). Ordinary repos pass through, so a clean push with no "node is
 * missing" warning means the hook found its node.
 */
export function envIProbe(m) {
  if (!m.git) return { ok: false, why: 'git is not on PATH' };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'acs-pack-probe-'));
  try {
    const repo = path.join(dir, 'repo'), remote = path.join(dir, 'remote.git');
    const g = (cwd, args, env = m.env) => spawnSync(m.git, args, { cwd, encoding: 'utf8', env, input: '' });
    g(dir, ['init', '-q', '--bare', remote]);
    g(dir, ['init', '-q', repo]);
    const ident = { ...m.env, GIT_AUTHOR_NAME: 'acs', GIT_AUTHOR_EMAIL: 'acs@localhost', GIT_COMMITTER_NAME: 'acs', GIT_COMMITTER_EMAIL: 'acs@localhost' };
    const tree = g(repo, ['hash-object', '-t', 'tree', '-w', '--stdin'], ident);
    const commit = spawnSync(m.git, ['commit-tree', tree.stdout.trim(), '-m', 'probe'], { cwd: repo, encoding: 'utf8', env: ident, input: '' });
    g(repo, ['update-ref', 'refs/heads/probe', commit.stdout.trim()]);
    const bare = { HOME: m.home };
    for (const k of ['GIT_CONFIG_GLOBAL', 'GIT_CONFIG_NOSYSTEM', 'XDG_CONFIG_HOME']) if (m.env[k]) bare[k] = m.env[k];
    const r = g(repo, ['push', '-q', remote, 'refs/heads/probe:refs/heads/probe'], bare);
    const err = `${r.stdout}${r.stderr}`;
    if (r.status !== 0) return { ok: false, why: err.trim() || `git push exited ${r.status}` };
    if (/node is missing|broken dispatcher|could not run/.test(err)) return { ok: false, why: err.trim() };
    return { ok: true };
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

export { emptyState };
