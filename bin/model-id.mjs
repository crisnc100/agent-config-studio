#!/usr/bin/env node
/**
 * model-id — which id is current <family>?
 *
 *   model-id <family>        claude-fable-5-1          (from the registry)
 *   model-id <raw-id>        passes through unchanged  (gpt-5.6-sol → gpt-5.6-sol)
 *   model-id --table         family → id
 *   model-id --json          the merged registry
 *   model-id --lint [paths]  raw ids / versioned names in the skill scope; exit 1 on any
 *   model-id --sidecars      ids in CLI-owned files that are not current registry values
 *   model-id --install       copy this resolver (and ask-model) out of the checkout and link them in ~/.local/bin
 *   model-id --role <name>   family=… id=… effort=… alt=…  (add --json for the whole role)
 *   model-id --pick builder --json [--design] [--exclude <family>]… [--task-file <path>]
 *   model-id --pick <role> --json [--author <family>] [--exclude <family>]…
 *                            any other role: the first usable member, on a vendor other than the author's when one is
 *                            usable (lib/roles.js pickRole)
 *   model-id --flavor <fam>  how to brief that family, as plain text, ending with the roles to avoid it for
 *   model-id --roles         every role → family, id, effort, alt (--table is families only)
 *   model-id --effort <fam> [--role <role>[,<role>…]] [--no-alt]
 *                            that family's effort: from the first listed role that gives it one, else its flavor;
 *                            nothing when none is set (lib/roles.js familyEffort, the rule ask-model uses).
 *                            --no-alt counts a role's members only, never its alt (a builder's effort)
 *
 * A failed resolution NEVER prints an empty string. It exits 1, says why on
 * stderr, and prints MODEL-ID-UNRESOLVED-<name> — an id every CLI rejects
 * loudly — so an unchecked `-m "$(model-id x)"` cannot fall through to a CLI's
 * own default model.
 *
 * The role flags (lib/roles.js) exit 2 on any failure instead, so a caller can
 * tell "no such role" from the old resolver's usage error; --role still prints
 * the unresolved id in place of every value.
 *
 * Imports lib/models.js, and lib/roles.js only when a role flag asks for it,
 * so a family lookup never depends on roles. Never lib/harness.js: that
 * module sweeps temp files at import, and this runs from every skill.
 */
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  DEFAULTS_PATH, homeDir, lint, loadRegistry, resolveModel, sidecars, userPath,
} from '../lib/models.js';

const args = process.argv.slice(2);
const SELF_ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const USAGE_SOURCE_FILE = path.join(SELF_ROOT, 'usage-source.json');
const USAGE_REFRESH_TIMEOUT_MS = 20_000;
/** The whole interface, said when a role flag is misused (the bare usage line below stays as it was). */
const FULL_USAGE = 'usage: model-id <family|raw-id> | --table | --json | --lint [paths] | --sidecars | --install | --role <name> [--json] | --flavor <family> [--json] | --roles [--json] | --effort <family> [--role <role>[,<role>…]] [--no-alt] [--json]';
const PICK_USAGE = 'usage: model-id --pick builder --json [--design] [--exclude <family>]… [--task-file <path>] | --pick <role> --json [--author <family>] [--exclude <family>]…';
const tilde = (p) => (p.startsWith(homeDir() + path.sep) ? '~' + p.slice(homeDir().length) : p);

function unresolved(name, why) {
  process.stderr.write(`model-id: ${why}\n`);
  process.stdout.write(`MODEL-ID-UNRESOLVED-${String(name).replace(/[^A-Za-z0-9._-]/g, '_') || 'missing'}\n`);
  process.exit(1);
}

function registryOrDie() {
  const r = loadRegistry();
  if (r.error) {
    process.stderr.write(`model-id: model registry is invalid — ${r.error}\n`);
    process.exit(1);
  }
  return r;
}

/**
 * Copies, not a symlink into a checkout: the resolver every skill calls must
 * not change or vanish when a worktree is removed or a branch is checked out.
 * The launcher pins the node that ran the install, because a skill's
 * non-interactive `sh -c` may not have node on PATH at all.
 */
async function install() {
  const home = homeDir();
  const studio = path.join(home, '.agent-config-studio');
  const resolver = path.join(studio, 'resolver');
  const src = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
  const put = (rel, body, mode = 0o644) => {
    const dest = path.join(resolver, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    // A fresh random name, created exclusively: a link planted at a guessable name is never written through.
    const tmp = `${dest}.tmp-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
    try {
      fs.writeFileSync(tmp, body, { mode, flag: 'wx' });
      fs.renameSync(tmp, dest);
    } finally { fs.rmSync(tmp, { force: true }); }
  };
  // The roles pair before the entry point that loads it. A source without
  // them installs a copy that resolves families and refuses role flags.
  const rolesSrc = path.join(src, 'lib', 'roles.js');
  const rolesDefaults = path.join(src, 'lib', 'roles.default.json');
  if (fs.existsSync(rolesSrc)) put('lib/roles.js', fs.readFileSync(rolesSrc));
  else fs.rmSync(path.join(resolver, 'lib', 'roles.js'), { force: true });
  if (fs.existsSync(rolesDefaults)) put('lib/roles.default.json', fs.readFileSync(rolesDefaults));
  else fs.rmSync(path.join(resolver, 'lib', 'roles.default.json'), { force: true });
  put('bin/model-id.mjs', fs.readFileSync(path.join(src, 'bin', 'model-id.mjs')));
  put('lib/models.js', fs.readFileSync(path.join(src, 'lib', 'models.js')));
  put('models.default.json', fs.readFileSync(DEFAULTS_PATH));
  put('package.json', '{ "type": "module", "private": true }\n');
  // Record the source checkout so the installed resolver can still locate bin/usage.mjs without copying lib/usage/*.
  // Re-running --install from the installed resolver itself keeps the recorded checkout intact.
  const hasUsageCli = (() => { try { return fs.statSync(path.join(src, 'bin', 'usage.mjs')).isFile(); } catch { return false; } })();
  const realSrc = fs.realpathSync(src);
  const realResolver = (() => { try { return fs.realpathSync(resolver); } catch { return path.resolve(resolver); } })();
  if (hasUsageCli) put('usage-source.json', `${JSON.stringify({ checkout: realSrc }, null, 2)}\n`);
  else if (realSrc !== realResolver) fs.rmSync(path.join(resolver, 'usage-source.json'), { force: true });

  const launcher = path.join(studio, 'bin', 'model-id');
  const entry = path.join(resolver, 'bin', 'model-id.mjs');
  const q = (s) => `'${s.replace(/'/g, `'\\''`)}'`;
  fs.mkdirSync(path.dirname(launcher), { recursive: true });
  const body = [
    '#!/bin/sh',
    '# Installed by `model-id --install` from Agent Config Studio. Re-run that to update.',
    `NODE=${q(process.execPath)}`,
    '# Pinned path first, then node on PATH, then Homebrew\'s default; otherwise fail loudly.',
    '[ -x "$NODE" ] || NODE=$(command -v node 2>/dev/null) || NODE=',
    '[ -n "$NODE" ] || { [ -x "${MODEL_ID_BREW_NODE:-/opt/homebrew/bin/node}" ] && NODE=${MODEL_ID_BREW_NODE:-/opt/homebrew/bin/node}; }',
    'if [ -z "$NODE" ]; then',
    '  echo "model-id: node not found" >&2',
    '  echo "MODEL-ID-UNRESOLVED-${1:-missing}"',
    '  exit 1',
    'fi',
    `exec "$NODE" ${q(entry)} "$@"`,
    '',
  ].join('\n');
  fs.writeFileSync(`${launcher}.tmp-${process.pid}`, body, { mode: 0o755 });
  fs.renameSync(`${launcher}.tmp-${process.pid}`, launcher);

  const link = path.join(home, '.local', 'bin', 'model-id');
  fs.mkdirSync(path.dirname(link), { recursive: true });
  let existing = null;
  try { existing = fs.lstatSync(link); } catch {}
  if (existing && !existing.isSymbolicLink()) {
    process.stderr.write(`model-id: ${tilde(link)} exists and is not a symlink — not replacing it.\n`);
    process.exit(1);
  }
  if (existing) fs.unlinkSync(link);
  fs.symlinkSync(launcher, link);
  process.stdout.write(`installed ${tilde(resolver)}\nlauncher  ${tilde(launcher)}\nlinked    ${tilde(link)} → ${tilde(launcher)}\n`);

  // ask-model imports this resolver's lib/, so it is installed beside it, by its own
  // install(). A checkout keeps it in tools/, apart from bin/, because it runs model
  // CLIs; the installed copy keeps it in bin/, so a re-run from there restores it too.
  const agentInstaller = path.join(src, 'bin', 'agent-install.mjs');
  if (fs.existsSync(agentInstaller)) {
    const { install: installAgent } = await import(pathToFileURL(agentInstaller).href);
    process.stdout.write(installAgent({ home, studio, resolver }));
  }
  const askModel = [path.join(src, 'tools', 'ask-model.mjs'), path.join(src, 'bin', 'ask-model.mjs')].find((p) => fs.existsSync(p));
  if (!askModel) return;
  let r;
  try { r = (await import(pathToFileURL(askModel).href)).install({ home, studio, resolver }); }
  catch (e) { r = { lines: '', error: `ask-model was not installed: ${e.message}` }; }
  process.stdout.write(r.lines);
  if (r.error) {
    process.stderr.write(`model-id: ${r.error}\n`);
    process.exit(1);
  }
}

/** lib/roles.js, or why this copy has none. */
async function rolesLib() {
  try { return await import('../lib/roles.js'); }
  catch (e) { return { missing: `this resolver has no roles support (${e.code || e.message}) — run: acs install-model-id` }; }
}

/** Every role, one row each, or the reason there are none. */
function rolesRows(R) {
  if (R.missing) return { error: R.missing };
  const { loadRoles, resolveRole } = R;
  const loaded = loadRoles();
  if (loaded.error) return { error: loaded.error };
  const names = [...new Set([...Object.keys(loaded.roles), ...(loaded.unset || [])])].sort();
  const results = [];
  const rows = names.map((name) => {
    if (loaded.unset?.includes(name)) return [name, '-', '(not set)', '-', '-'];
    const r = resolveRole(name);
    results.push(r);
    return r.error ? [name, '?', `(${r.error})`, '', ''] : [name, r.family, r.id, r.effort || '-', r.alt || '-'];
  });
  pauseNotes(R, results);
  return { rows, failed: rows.some((r) => r[1] === '?'), unset: loaded.unset || [], source: loaded.source };
}

function rolesSection(R) {
  const { rows, error, failed, unset, source } = rolesRows(R);
  if (error) return { error };
  const all = [['role', 'family', 'id', 'effort', 'alt'], ...rows];
  const w = all[0].map((_, i) => Math.max(...all.map((r) => r[i].length)));
  const lines = all.map((r) => r.map((c, i) => (i === r.length - 1 ? c : c.padEnd(w[i]))).join('  ').trimEnd());
  const note = source === R.ROLES_DEFAULTS_PATH ? ` (no ${tilde(R.rolesUserPath())})` : '';
  const choose = unset.length ? `not set: ${unset.join(', ')} — choose their models: acs packs install <pack> --set-role <role>=<family>[,<family>…], or in ACS → Models → Roles\n` : '';
  return { text: `${lines.join('\n')}\nroles source: ${tilde(source)}${note}\n${choose}`, failed };
}

/** An unchecked `eval "$(model-id --role x)"` still gets ids every CLI rejects. */
function unresolvedRole(name) {
  const u = `MODEL-ID-UNRESOLVED-${name.replace(/[^A-Za-z0-9._-]/g, '_') || 'missing'}`;
  return `family=${u} id=${u} effort= alt=\n`;
}

/**
 * A resolution that skipped a paused family says so on stderr, one line per
 * role, so a pause is never a silent change of model; an unreadable
 * paused.json is named once.
 */
function pauseNotes(R, results) {
  const bad = results.find((r) => r.pauseError)?.pauseError;
  if (bad) process.stderr.write(`model-id: ${bad} — nothing is paused until it is fixed\n`);
  for (const r of results) {
    const line = r.error ? '' : R.pauseLine(r);
    if (line) process.stderr.write(`model-id: ${line}\n`);
  }
}

function findJev() {
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (!path.isAbsolute(dir)) continue;
    const candidate = path.join(dir, 'jev');
    try {
      if (!fs.statSync(candidate).isFile()) continue;
      fs.accessSync(candidate, fs.constants.X_OK);
      return candidate;
    } catch {}
  }
  return null;
}

function readTaskSummary(file) {
  const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK);
  try {
    if (!fs.fstatSync(fd).isFile()) return '';
    const buffer = Buffer.alloc(4096);
    const n = fs.readSync(fd, buffer);
    return buffer.toString('utf8', 0, n).trim();
  } finally { fs.closeSync(fd); }
}

function chooseWithJev(file, profiles, escape) {
  if (!file) return { error: 'Jev needs a task summary from --task-file' };
  let summary;
  try { summary = readTaskSummary(file); } catch { return { error: 'Jev could not read the task summary' }; }
  if (!summary) return { error: 'Jev needs a nonempty task summary from a regular file' };
  const jev = findJev();
  if (!jev) return { error: 'Jev CLI was not found on PATH' };
  const criteria = Object.fromEntries(profiles.map(({ family, ...profile }) => [family, JSON.stringify(profile)]));
  criteria[escape] = 'The task or profiles do not establish a clear fit.';
  const request = {
    state: { task: summary },
    questions: { builder: {
      type: 'choice',
      instructions: 'Choose the builder whose saved strengths fit this task, taking its cautions and roles to avoid into account.',
      criteria,
    } },
  };
  const result = spawnSync(jev, ['--json-out', '--timeout', '4'], {
    input: JSON.stringify(request), stdio: ['pipe', 'pipe', 'pipe'], encoding: 'utf8',
    timeout: 5_000, maxBuffer: 64 * 1024, killSignal: 'SIGKILL',
  });
  if (result.error?.code === 'ETIMEDOUT') return { error: 'Jev timed out' };
  if (result.error?.code === 'ENOBUFS') return { error: 'Jev output exceeded the limit' };
  if (result.error || result.status !== 0) return { error: 'Jev CLI failed' };
  try { return { answer: JSON.parse(result.stdout)?.answers?.builder }; }
  catch { return { error: 'Jev returned invalid JSON' }; }
}

function usageRefreshTimeoutMs() {
  const raw = Number(process.env.MODEL_ID_USAGE_REFRESH_TIMEOUT_MS);
  return Number.isFinite(raw) && raw > 0 && raw <= USAGE_REFRESH_TIMEOUT_MS ? Math.floor(raw) : USAGE_REFRESH_TIMEOUT_MS;
}

function findUsageReader() {
  const local = path.join(SELF_ROOT, 'bin', 'usage.mjs');
  try { if (fs.statSync(local).isFile()) return { cli: local }; } catch {}
  let raw;
  try { raw = fs.readFileSync(USAGE_SOURCE_FILE, 'utf8'); } catch (e) {
    if (e.code === 'ENOENT') return { error: 'no usage reader checkout is recorded for this installed resolver — run: acs install-model-id' };
    return { error: `could not read recorded usage reader checkout (${e.message})` };
  }
  let checkout;
  try { checkout = JSON.parse(raw)?.checkout; } catch {
    return { error: 'recorded usage reader checkout metadata is not valid JSON — run: acs install-model-id' };
  }
  if (typeof checkout !== 'string' || !path.isAbsolute(checkout) || path.resolve(checkout) !== checkout) {
    return { error: 'recorded usage reader checkout path is invalid — run: acs install-model-id' };
  }
  const cli = path.join(checkout, 'bin', 'usage.mjs');
  let st;
  try { st = fs.statSync(cli); } catch {
    return { error: `usage reader not found at ${cli} (the recorded checkout may have moved or been removed — run: acs install-model-id)` };
  }
  if (!st.isFile()) return { error: `usage reader at ${cli} is not a file — run: acs install-model-id` };
  return { cli };
}

function refreshUsageSnapshot() {
  const found = findUsageReader();
  if (found.error) return { error: found.error };
  const usageCli = found.cli;
  const timeout = usageRefreshTimeoutMs();
  const result = spawnSync(process.execPath, [usageCli, '--json'], {
    stdio: 'ignore', timeout, killSignal: 'SIGKILL',
  });
  if (result.error?.code === 'ETIMEDOUT') {
    const label = timeout >= 1000 ? `${Math.round(timeout / 1000)}s` : `${timeout}ms`;
    return { error: `the usage reader timed out after ${label}` };
  }
  if (result.error) return { error: `the usage reader could not start (${result.error.message})` };
  if (result.status !== 0) return { error: `the usage reader exited ${result.status ?? result.signal}` };
  return { error: null };
}

function pickCli(argv, R) {
  const die = (why) => {
    process.stderr.write(`model-id: ${why}\n`);
    process.exit(2);
  };
  const jsonFirst = argv[0] === '--json';
  const roleAt = jsonFirst ? 2 : 1;
  const role = argv[roleAt];
  if (role === undefined || role.startsWith('-')) die(`--pick needs a role — ${PICK_USAGE}`);
  const builder = role === 'builder';
  const exclude = [];
  let json = jsonFirst, design = false, taskFile, author;
  for (let i = roleAt + 1; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--json' && !json) json = true;
    else if (builder && arg === '--design' && !design) design = true;
    else if (arg === '--exclude' || (builder && arg === '--task-file' && taskFile === undefined) || (!builder && arg === '--author' && author === undefined)) {
      const value = argv[++i];
      if (!value || value.startsWith('-')) die(`${arg} needs a value`);
      if (arg === '--exclude') exclude.push(value);
      else if (arg === '--author') author = value;
      else taskFile = value;
    } else die(`unexpected argument ${JSON.stringify(arg)} — ${PICK_USAGE}`);
  }
  if (!json) die(`--pick ${role} requires --json`);
  if (R.missing) die(R.missing);
  if (!builder) {
    if (typeof R.pickRole !== 'function') die('this resolver has no role picker — run: acs install-model-id');
    const result = R.pickRole(role, { author, exclude, refreshUsage: refreshUsageSnapshot });
    if (result.pauseError) process.stderr.write(`model-id: ${result.pauseError} — nothing is paused until it is fixed\n`);
    if (result.error) die(result.error);
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
    return;
  }
  if (typeof R.pickBuilder !== 'function') die('this resolver has no builder picker — run: acs install-model-id');
  const result = R.pickBuilder({
    design, exclude,
    choose: (profiles) => chooseWithJev(taskFile, profiles, R.BUILDER_PICK_ESCAPE),
    refreshUsage: refreshUsageSnapshot,
  });
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  if (result.pauseError) process.stderr.write(`model-id: ${result.pauseError} — nothing is paused until it is fixed\n`);
  if (result.error) die(result.error);
}

/** --role / --flavor / --roles, with --json anywhere among them. */
function rolesCli(argv, R) {
  const die = (why, stdout = '') => {
    process.stderr.write(`model-id: ${why}\n`);
    process.stdout.write(stdout);
    process.exit(2);
  };
  const opts = { json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') opts.json = true;
    else if (a === '--no-alt') opts.noAlt = true;
    else if (a === '--roles') opts.roles = true;
    else if (a === '--role' || a === '--flavor' || a === '--effort') {
      const v = argv[++i];
      if (v === undefined || v.startsWith('-')) die(`${a} needs a name`);
      opts[a.slice(2)] = v;
    } else die(`unexpected argument ${JSON.stringify(a)} — ${FULL_USAGE}`);
  }
  // With --effort, --role names the roles to look in, not a role to print.
  const asked = opts.effort !== undefined ? [opts.effort, opts.flavor, opts.roles] : [opts.role, opts.flavor, opts.roles];
  if (asked.filter((v) => v !== undefined).length !== 1) {
    die(`ask one thing at a time — ${FULL_USAGE}`);
  }
  if (R.missing) die(R.missing, opts.role !== undefined && opts.effort === undefined && !opts.json ? unresolvedRole(opts.role) : '');
  if (opts.noAlt && opts.effort === undefined) die('--no-alt goes with --effort');
  const { familyEffort, loadRoles, resolveFlavor, resolveRole } = R;
  if (opts.effort !== undefined) {
    const roles = opts.role === undefined ? [] : opts.role.split(',').map((n) => n.trim());
    if (roles.some((n) => !n)) die('--role takes role names separated by commas');
    const e = familyEffort(opts.effort, roles, { alt: !opts.noAlt });
    if (e.error) die(e.error);
    if (opts.json) process.stdout.write(JSON.stringify(e, null, 2) + '\n');
    else if (e.effort) process.stdout.write(`${e.effort}\n`);
  } else if (opts.role !== undefined) {
    const r = resolveRole(opts.role);
    pauseNotes(R, [r]);
    if (r.error) die(r.error, opts.json ? '' : unresolvedRole(opts.role));
    if (opts.json) process.stdout.write(JSON.stringify(r, null, 2) + '\n');
    else process.stdout.write(`family=${r.family} id=${r.id} effort=${r.effort} alt=${r.alt}\n`);
  } else if (opts.flavor !== undefined) {
    const f = resolveFlavor(opts.flavor);
    if (f.error) die(f.error);
    if (opts.json) process.stdout.write(JSON.stringify(f, null, 2) + '\n');
    else process.stdout.write(f.text + (f.flavor.avoid?.length ? `Avoid for: ${f.flavor.avoid.join(', ')}\n` : ''));
  } else if (opts.json) {
    const loaded = loadRoles();
    if (loaded.error) die(`roles are invalid — ${loaded.error}`);
    const roles = Object.fromEntries(Object.keys(loaded.roles).sort().map((n) => [n, resolveRole(n)]));
    pauseNotes(R, Object.values(roles));
    const unset = loaded.unset?.length ? { unset: loaded.unset } : {};
    process.stdout.write(JSON.stringify({ roles, ...unset, flavor: loaded.flavor, provenance: loaded.provenance, source: loaded.source }, null, 2) + '\n');
    if (Object.values(roles).some((r) => r.error)) process.exit(2);
  } else {
    const s = rolesSection(R);
    if (s.error) die(R.missing || `roles are invalid — ${s.error}`);
    process.stdout.write(s.text);
    if (s.failed) process.exit(2);
  }
}

const [first, ...rest] = args;
const ROLE_FLAGS = new Set(['--role', '--flavor', '--roles', '--effort']);

if (first === '--pick' || (first === '--json' && rest[0] === '--pick')) {
  pickCli(args, await rolesLib());
} else if (ROLE_FLAGS.has(first) || (first === '--json' && rest.some((a) => ROLE_FLAGS.has(a)))) {
  rolesCli(args, await rolesLib());
} else if (first === '--install') {
  await install();
} else if (first === '--json') {
  const r = registryOrDie();
  process.stdout.write(JSON.stringify({ ...r.registry, source: r.source }, null, 2) + '\n');
} else if (first === '--table') {
  const r = registryOrDie();
  const w = Math.max(...Object.keys(r.registry.models).map((k) => k.length));
  for (const [k, v] of Object.entries(r.registry.models)) process.stdout.write(`${k.padEnd(w)}  ${v}\n`);
  process.stdout.write(`\nsource: ${tilde(r.source)}${r.source === DEFAULTS_PATH ? ` (no ${tilde(userPath())})` : ''}\n`);
} else if (first === '--lint') {
  const { files, hits } = lint(rest);
  for (const h of hits) process.stdout.write(`${tilde(h.file)}:${h.line}: ${h.match}  — ${h.text ?? ''}\n`);
  process.stderr.write(`model-id --lint: ${hits.length} hit(s) in ${files} file(s)\n`);
  process.exit(hits.length ? 1 : 0);
} else if (first === '--sidecars') {
  const r = registryOrDie();
  const found = sidecars();
  for (const s of found) {
    process.stdout.write(`${tilde(s.file)} ${s.where}: ${s.value} is not a current registry id\n`);
  }
  process.stderr.write(`model-id --sidecars: ${found.length} stale id(s) against ${tilde(r.source)}\n`);
} else if (first === undefined || first.startsWith('-') || rest.length) {
  unresolved(first ?? '', 'usage: model-id <family|raw-id> | --table | --json | --lint [paths] | --sidecars | --install');
} else {
  const r = resolveModel(first);
  if (r.error) unresolved(first, r.error);
  process.stdout.write(`${r.id}\n`);
}
