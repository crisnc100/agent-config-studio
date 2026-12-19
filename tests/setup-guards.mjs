/**
 * Static guards for the setup screen (builds/setup-screen S8, criterion 2).
 * Kept apart from tests/guards.mjs, which this build leaves byte-identical.
 *
 *   seam   createApp's usage-collector seam is set only in-process: server.js
 *          names it once, as `opts.usageCollector`; startStudio hands createApp
 *          only what its caller passed; launched directly, startStudio gets
 *          nothing. No environment variable or request field reaches it.
 *   creds  the setup modules never open a credential file: every mention of
 *          auth.json or .credentials.json is the argument of a stat, and no
 *          read API appears beside one.
 *   pins   the two spawns this build added to tests/guards.mjs's allow table
 *          (lib/login-path.js, and lsof's /usr/bin location) are pinned: run
 *          against a copy of the tree with each variant planted, guards.mjs
 *          fails; against the unmodified copy, it passes.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tempDir } from './fixtures/cleanup.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`PASS  ${name}`); }
  else { fail++; console.error(`FAIL  ${name}\n  ${detail}`); }
};

/** Comments removed, strings kept: what the code says, not what its notes say. */
function code(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, '')).replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
}

console.log('setup guards\n');

/* ── the usage-collector seam ─────────────────────────────────────────── */
{
  const src = code(fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8'));
  const uses = [...src.matchAll(/usageCollector/g)].map((m) => src.slice(Math.max(0, m.index - 5), m.index + 14));
  ok('seam: server.js names usageCollector exactly once, as opts.usageCollector',
     uses.length === 1 && uses[0] === 'opts.usageCollector', JSON.stringify(uses));
  const create = src.match(/export function createApp\(opts = \{\}\)/);
  ok('seam: createApp takes it from its own argument only', Boolean(create));
  ok('seam: startStudio passes createApp only what its caller handed it', /const \{ server, models \} = createApp\(app\);/.test(src)
     && /export async function startStudio\(\{ port = PORT, app = \{\} \} = \{\}\)/.test(src));
  ok('seam: launched directly, startStudio gets no arguments', /if \(launchedDirectly\(\)\) await startStudio\(\);/.test(src));
  ok('seam: no environment variable names it', !/process\.env\.[A-Z_]*(COLLECTOR|USAGE_SEAM|FIXTURE)/i.test(src));
  ok('seam: createApp is called nowhere else in server.js', [...src.matchAll(/createApp\(/g)].length === 2);
  const lib = fs.readdirSync(path.join(ROOT, 'lib'), { recursive: true }).filter((f) => /\.js$/.test(f));
  const leaks = lib.filter((f) => /usageCollector/.test(fs.readFileSync(path.join(ROOT, 'lib', f), 'utf8')));
  ok('seam: no library module can set it', leaks.length === 0, leaks.join(', '));
}

/* ── the setup modules never open a credential ────────────────────────── */
{
  const files = ['lib/setup-clis.js', 'lib/setup-scan.js', 'lib/setup-state.js', 'lib/setup-commands.js', 'lib/version-probe.js', 'lib/login-path.js', 'lib/walk-budget.js'];
  const CRED = /auth\.json|\.credentials\.json/g;
  const READ = /\b(readFileSync|readFile|openSync|open|createReadStream|readSync)\s*\(/;
  for (const f of files) {
    const src = code(fs.readFileSync(path.join(ROOT, f), 'utf8'));
    const bad = [];
    for (const m of src.matchAll(CRED)) {
      const line = src.slice(src.lastIndexOf('\n', m.index) + 1, src.indexOf('\n', m.index));
      if (READ.test(line) || !/statSync\(|nonEmpty\(/.test(line)) bad.push(line.trim());
    }
    ok(`creds: ${f} only ever stats a credential file`, bad.length === 0, bad.join(' | '));
  }
  // nonEmpty is the stat helper the line test above accepts; prove it is one.
  const clis = code(fs.readFileSync(path.join(ROOT, 'lib/setup-clis.js'), 'utf8'));
  const helper = clis.match(/const nonEmpty = \(file\) => \{([^\n]*)\};/);
  ok('creds: setup-clis.js nonEmpty() is a statSync and nothing else', helper && /fs\.statSync\(file\)/.test(helper[1]) && !/read|open/i.test(helper[1]), helper?.[0]);
  // The seat suggestions are new code in an old file: their spans, likewise.
  const seats = code(fs.readFileSync(path.join(ROOT, 'lib/usage/seats.js'), 'utf8'));
  const span = (name) => { const i = seats.indexOf(`export function ${name}(`); return i < 0 ? '' : seats.slice(i, seats.indexOf('\n}\n', i)); };
  for (const fn of ['detectSeats', 'suggestSeats', 'addSuggestedSeat']) {
    const body = span(fn);
    const lines = body.split('\n').filter((l) => CRED.test(l) && (CRED.lastIndex = 0, true));
    ok(`creds: seats.js ${fn}() only stats credential files`, body && lines.every((l) => /statSync\(/.test(l) && !READ.test(l)), lines.join(' | ') || (body ? '' : 'not found'));
  }
}

/* ── one read chokepoint: content reads go through lib/paths.js ───────── */
{
  // The threat model: any read whose bytes — or any excerpt of them — reach
  // an HTTP response, the history repo, or a file ACS writes goes through
  // lib/paths.js openUserFile / readUserText. Everything else that reads a
  // file in lib/, bin/ or server.js is listed here by its EXACT call text
  // (receiver included, whitespace normalised), once per occurrence, with
  // why it is allowed: the studio's own files, this checkout, the system,
  // reads that only derive counts or metadata and never return or persist
  // the bytes, and the usage CLI child's credential readers (a separate
  // process by design). Anything new fails until it is routed or listed.
  const taskSummaryRead = ['fs.readSync(fd, buffer)', 'the task picker CLI reads up to 4096 bytes from the regular summary file named explicitly by its caller, only when configured Jev needs a decision'];
  const usageSourceRead = ["fs.readFileSync(USAGE_SOURCE_FILE, 'utf8')", 'the installed resolver reads its own usage-source.json written by --install to locate the checkout bin/usage.mjs'];
  const ALLOW = {
    'lib/agent.js': [
      ['fs.readSync(fd, chunk, 0, length, call.offset)', 'the review watcher\'s incremental transcript tail (a byte offset per file, so a long transcript is never read twice); the descriptor gets openUserFile\'s checks (a regular file, one link, not a credential) and only cleaned, length-capped step lines reach the pane log'],
    ],
    'lib/roots.js': [
      ['readFile(home)', 'not a file read: roots.js\'s own function of that name (its definition and two calls)'],
      ['readFile(home)', 'not a file read: roots.js\'s own function of that name (its definition and two calls)'],
      ['readFile(home)', 'not a file read: roots.js\'s own function of that name (its definition and two calls)'],
      ["fs.readFileSync(file, 'utf8')", 'roots.json, the studio\'s own folder registry'],
    ],
    'lib/setup-state.js': [["fs.readFileSync(file, 'utf8')", 'setup.json, the studio\'s own first-run marker']],
    'lib/harnesses.js': [['fs.readFileSync(fd)', 'harnesses.json, the studio\'s own list of added CLIs; the descriptor is opened with O_NOFOLLOW and must be one regular file under 1 MB']],
    'lib/model-guide.js': [['fs.readFileSync(entry.note)', 'packs/cursor/session/cursor-note.md in this checkout, the shipped Cursor note used when the installed one is missing']],
    'lib/setup-commands.js': [["fs.readFileSync(file, 'utf8')", 'lib/commands.md, the setup command table in this checkout']],
    'lib/login-path.js': [["fs.readFileSync('/etc/shells', 'utf8')", '/etc/shells, the system list of login shells']],
    'lib/history.js': [["fs.readFileSync(mirrored, 'utf8')", 'the history mirror, the studio\'s own copy (the live side is openUserFile)']],
    'lib/usage/seats.js': [
      ["fs.readFileSync(file, 'utf8')", 'seats.json, the studio\'s own seat registry'],
      ["fs.readFileSync(file, 'utf8')", 'usage-snapshot.json, the studio\'s own stored reading'],
    ],
    'lib/usage/accounts.js': [["fs.readFileSync(file, 'utf8')", 'accounts.json, the studio\'s own account state']],
    'lib/usage/shell.js': [["fs.readFileSync(file, 'utf8')", 'shortcuts.json, the studio\'s own shortcut config (~/.zshenv is readUserText)']],
    'lib/usage/claude.js': [["fs.readFileSync(file, 'utf8')", 'the Claude credential, read only inside the acs-usage CLI child (lib/usage/refresh.js), a separate process by design']],
    'lib/usage/identity.js': [
      ["fs.readFileSync(path.join(codexHome, 'auth.json'), 'utf8')", 'account identity, computed only inside the acs-usage CLI child; never returned'],
      ["fs.readFileSync(path.join(grokHome, 'auth.json'), 'utf8')", 'account identity for Grok, computed only inside the acs-usage CLI child'],
    ],
    'lib/usage/codex.js': [['fs.readSync(fd, buf, 0, buf.length, start)', 'Codex rollout tails: only token counts and rate-limit numbers are derived; no bytes are returned or kept']],
    'lib/memory-ops.js': [
      ["fs.readFileSync(REVIEW_FILE, 'utf8')", 'the studio\'s own review state'],
      ["fs.readFileSync(opFile(id), 'utf8')", 'the studio\'s own operation records'],
      ['fs.readFileSync(tmp)', 'a temp file this module just wrote, read back to verify it'],
    ],
    'lib/memory-index.js': [
      ["fs.readFileSync(file, 'utf8')", 'its own writes cache, in the studio folder'],
      ['fh.read(buf, 0, CHUNK_BYTES, pos)', 'transcripts: only which memory files were written, and when, is derived; no bytes are returned or kept'],
    ],
    'lib/skill-usage.js': [
      ["fs.readFileSync(file, 'utf8')", 'its own usage cache, in the studio folder'],
      ['fh.read(buf, 0, CHUNK_BYTES, pos)', 'transcripts: only skill-use counts and times are derived; no bytes are returned or kept'],
    ],
    'lib/gitmeta.js': [['fs.readSync(fd, buf, 0, st.size, 0)', 'git metadata (HEAD, gitdir pointers): only branch and repo identity are derived']],
    'lib/harness.js': [['fs.readSync(fd, buf, 0, 4096, 0)', 'an executable\'s first 4 KB, inspected for a wrapper-shim shebang; nothing is returned']],
    'lib/registry.js': [['handle.readSync()', 'Dir.readSync: the next directory entry, not file bytes']],
    'lib/skills.js': [['io.readSync(fd, buf, 0, want, total)', 'readInSkill, the descriptor reader for skills, Context and Memory: same checks as openUserFile, on its own fd']],
    'lib/models-panel.js': [
      ["fs.readFileSync(userPath(home), 'utf8')", 'models.json, the studio\'s own model registry file'],
      ["fs.readFileSync(dismissedPath(home), 'utf8')", 'the studio\'s own dismissed alerts'],
      ["fs.readFileSync(file, 'utf8')", 'models.json again (file = userPath(home)), before setModel rewrites it'],
      ["fs.readFileSync(file, 'utf8')", 'models.json again (file = userPath(home)), before resetModel rewrites it'],
    ],
    'lib/models.js': [
      ["fs.readFileSync(file, 'utf8')", 'the model registry: models.default.json in this checkout and the studio\'s models.json'],
      ['fs.readFileSync(file)', 'model-id lint, a terminal CLI only, never behind a route; models.js is copied standalone into the resolver and imports nothing of the studio'],
      ["fs.readFileSync(settings, 'utf8')", 'model-id sidecars, the terminal CLI only, same reason'],
      ["fs.readFileSync(toml, 'utf8')", 'model-id sidecars, the terminal CLI only, same reason'],
      ["fs.readFileSync(path.join(home, '.agent-config-studio', 'roots.json'), 'utf8')", 'roots.json, the studio\'s own folder registry, read here because bin/model-id --install copies models.js standalone (review-config discovery, B11)'],
    ],
    'lib/roles.js': [["fs.readFileSync(file, 'utf8')", 'the roles registry: lib/roles.default.json in this checkout and the studio\'s roles.json (one helper, readText); roles.js is copied standalone into the resolver']],
    'lib/models-catalog.js': [["io.readFileSync(file, 'utf8')", 'the injected test io only; with the real fs the read is readUserText']],
    'lib/mutate.js': [
      ["fsp.readFile(path.join(dir, file), 'utf8')", 'trash metadata, the studio\'s own'],
      ["fs.readFileSync(path.join(dir, file), 'utf8')", 'trash metadata, the studio\'s own'],
      ['fs.readFileSync(p)', 'sha256Of: a payload inside the studio\'s own trash (contained by containedPayload); the hash only tags the studio\'s write'],
    ],
    // The pack installer (acs packs and the Packs card). The user's files it backs up and rewrites
    // are read by snapshot() through openUserFile, and ~/.claude/review-config.json by readUserText.
    'lib/packs-files.js': [
      ['fs.readFileSync(out)', 'saveBackup: the backup it just wrote into the studio\'s backups folder, read back to verify it (the user\'s side is openUserFile, in snapshot)'],
      ['fs.readFileSync(rec.backup)', 'readBackup: a backup saveBackup wrote into the studio\'s own backups folder, named in the studio\'s pack state; its bytes are used only if they still hash to the hash that state recorded'],
      ["fs.readFileSync(file, 'utf8')", 'readState: packs/state.json, the studio\'s own pack install record'],
      ["fs.readFileSync(lock, 'utf8')", 'the pack state lock (state.json.lock, in the studio folder): only the holder\'s pid is parsed'],
    ],
    'lib/packs.js': [
      ["fs.readFileSync(path.join(PACKS_DIR, id, 'pack.json'), 'utf8')", 'loadCatalog: each pack\'s pack.json, in this checkout\'s packs/'],
      ["fs.readFileSync(path.join(PACKS_DIR, 'review-gate', 'pack.json'), 'utf8')", 'runtimeFiles: review-gate\'s pack.json in this checkout, for the runtime files it lists'],
      ['fs.readFileSync(op.src)', 'sourceSnap: a file a pack ships, from this checkout (every op.src is under ROOT: packs/ or tools/worktree)'],
      ["fs.readFileSync(path.join(ROOT, part.files[0]), 'utf8')", 'planInstall: the instructions block a pack ships, from this checkout\'s packs/'],
      ["fs.readFileSync(path.join(ROOT, part.files[0]), 'utf8')", 'planUpdate: the instructions block a pack ships, from this checkout\'s packs/'],
      ["fs.readFileSync(path.join(tools, 'defaults.conf'))", 'planUpdate: this checkout\'s tools/worktree/defaults.conf, hashed to compare with the installed one'],
      ['fs.readFileSync(path.join(tools, n))', 'planUpdate: this checkout\'s tools/worktree files, hashed to see whether the worktree part changed'],
      ["fs.readFileSync(path.join(m.studio, 'review-gate-agent-guard.json'), 'utf8')", 'guardHooksLeft: the studio\'s own agent-guard install record; only the Codex homes it names are taken, and a bad file is skipped'],
      ["fs.readFileSync(file, 'utf8')", 'guardHooksLeft: Claude\'s settings.json and each Codex home\'s hooks.json; only whether a guard hook entry is still there is derived, nothing is returned or kept, and a file that will not parse is skipped'],
      ["fs.readFileSync(path.join(ROOT, 'tools', 'worktree', n))", 'apply: this checkout\'s tools/worktree files, hashed to record which source the worktree part was installed from'],
      ['fs.readFileSync(path.join(ROOT, f))', 'status: a skill file a pack ships, from this checkout, hashed to see whether an update is available'],
      ["fs.readFileSync(path.join(ROOT, part.files[0]), 'utf8')", 'status: the instructions block a pack ships, from this checkout, hashed to see whether an update is available'],
      ['fs.readFileSync(path.join(tools, n))', 'status: this checkout\'s tools/worktree files, hashed to see whether an update is available'],
    ],
    'server.js': [['fsp.readFile(file)', 'the page\'s static assets, from this checkout\'s public/']],
    'bin/install-worktree.mjs': [
      ['fs.readFileSync(path.join(SRC, name))', 'this checkout\'s tools/worktree, the files being installed'],
      ['fs.readFileSync(out)', 'the backup this installer just wrote, read back to verify it (the user\'s side is openUserFile)'],
    ],
    'bin/model-id': [
      taskSummaryRead,
      usageSourceRead,
      ['fs.readFileSync(rolesSrc)', 'this checkout\'s lib/roles.js, copied out by --install'],
      ['fs.readFileSync(rolesDefaults)', 'this checkout\'s lib/roles.default.json, copied out by --install'],
      ["fs.readFileSync(path.join(src, 'bin', 'model-id.mjs'))", 'this checkout\'s resolver script, copied out by --install'],
      ["fs.readFileSync(path.join(src, 'lib', 'models.js'))", 'this checkout\'s models.js, copied out by --install'],
      ['fs.readFileSync(DEFAULTS_PATH)', 'this checkout\'s models.default.json, copied out by --install'],
    ],
    // The same file: bin/model-id is a symlink to it (Node 20.0 loads ESM only by extension).
    'bin/model-id.mjs': [
      taskSummaryRead,
      usageSourceRead,
      ['fs.readFileSync(rolesSrc)', 'this checkout\'s lib/roles.js, copied out by --install'],
      ['fs.readFileSync(rolesDefaults)', 'this checkout\'s lib/roles.default.json, copied out by --install'],
      ["fs.readFileSync(path.join(src, 'bin', 'model-id.mjs'))", 'this checkout\'s resolver script, copied out by --install'],
      ["fs.readFileSync(path.join(src, 'lib', 'models.js'))", 'this checkout\'s models.js, copied out by --install'],
      ['fs.readFileSync(DEFAULTS_PATH)', 'this checkout\'s models.default.json, copied out by --install'],
    ],
  };
  /** Every file-read call in `src`: receiver.name(args), args by balanced parens, whitespace normalised. */
  const readCalls = (src) => {
    const out = [];
    const re = /(?:([\w$]+)\s*\.\s*)?(?<![\w$])(readFileSync|readFile|createReadStream|readSync|read)\s*\(/g;
    for (let m; (m = re.exec(src));) {
      if (m[2] === 'read' && !m[1]) continue;   // a bare read( is a local function, not a handle read
      let i = src.indexOf('(', m.index), depth = 0, j = i;
      for (; j < src.length; j++) { if (src[j] === '(') depth++; else if (src[j] === ')' && --depth === 0) break; }
      out.push(`${m[1] ? `${m[1]}.` : ''}${m[2]}${src.slice(i, j + 1)}`.replace(/\s+/g, ' '));
    }
    return out;
  };
  /** Calls in `f` beyond what ALLOW lists for it, exact text, each entry used once. */
  const offending = (f, src) => {
    const left = (ALLOW[f] || []).map(([t]) => t);
    const bad = [];
    for (const c of readCalls(code(src))) {
      const k = left.indexOf(c);
      if (k === -1) bad.push(`${f}: ${c.slice(0, 80)}`); else left.splice(k, 1);
    }
    return bad;
  };
  const files = [
    ...fs.readdirSync(path.join(ROOT, 'lib'), { recursive: true }).filter((f) => /\.js$/.test(f)).map((f) => `lib/${f}`),
    'server.js', ...fs.readdirSync(path.join(ROOT, 'bin')).map((f) => `bin/${f}`),
  ].filter((f) => f !== 'lib/paths.js');
  const real = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
  const bad = files.flatMap((f) => offending(f, real(f)));
  ok('reads: every read outside lib/paths.js is an exact, listed, reasoned call', bad.length === 0, bad.join(' | '));
  ok('reads: every entry carries its reason', Object.values(ALLOW).every((l) => l.every(([, why]) => why.length > 20)));
  const planted = (f, line) => offending(f, `${real(f)}\n${line}\n`).length > 0;
  for (const [what, f, line] of [
    ['a read in an installer (no wildcard any more)', 'bin/install-worktree.mjs', "fs.readFileSync(path.join(HOME, '.zshrc'))"],
    ['an argument merely starting like an allowed one (no prefixes)', 'lib/models.js', "fs.readFileSync(fileOfUser, 'utf8')"],
    ['the test-io call text with the real fs in production code', 'lib/models-catalog.js', "fs.readFileSync(file, 'utf8')"],
    ['a live-file read for a byte comparison (sameBytes)', 'lib/mutate.js', 'fs.readFileSync(abs)'],
    ['a descriptor read (readSync)', 'lib/registry.js', 'fs.readSync(fd, buf, 0, 10, 0)'],
    ['a second task summary descriptor read', 'bin/model-id.mjs', 'fs.readSync(fd, buffer)'],
    ['a FileHandle read', 'lib/context-map.js', 'await handle.read(buf, 0, 64, 0)'],
    ['a FileHandle readFile', 'server.js', 'await fh.readFile()'],
    ['a stream', 'lib/registry.js', 'fs.createReadStream(abs)'],
    ['one more of an allowed call than is listed', 'lib/setup-state.js', "fs.readFileSync(file, 'utf8')"],
    ['a read in a new module', 'lib/new-thing.js', 'fs.readFileSync(p)'],
  ]) ok(`reads: the check catches ${what}`, f === 'lib/new-thing.js' ? offending(f, line).length > 0 : planted(f, line));
}

/* ── the new guard-b pins reject their variants ───────────────────────── */
{
  const copy = fs.realpathSync(tempDir('acs-guard-pins-'));
  for (const p of ['lib', 'bin', 'packs', 'tools', 'server.js', 'models.default.json', 'package.json']) fs.cpSync(path.join(ROOT, p), path.join(copy, p), { recursive: true });
  fs.mkdirSync(path.join(copy, 'tests'));
  fs.copyFileSync(path.join(ROOT, 'tests', 'guards.mjs'), path.join(copy, 'tests', 'guards.mjs'));
  const guards = () => spawnSync(process.execPath, [path.join(copy, 'tests', 'guards.mjs')], { encoding: 'utf8' });
  const lp = path.join(copy, 'lib', 'login-path.js');
  const pr = path.join(copy, 'lib', 'usage', 'processes.js');
  const origLp = fs.readFileSync(lp, 'utf8');
  const origPr = fs.readFileSync(pr, 'utf8');
  const hj = path.join(copy, 'lib', 'harness.js');
  const origHj = fs.readFileSync(hj, 'utf8');
  const gm = path.join(copy, 'lib', 'usage', 'gemini.js');
  const origGm = fs.readFileSync(gm, 'utf8');
  const modelId = path.join(copy, 'bin', 'model-id.mjs');
  const origModelId = fs.readFileSync(modelId, 'utf8');
  const agent = path.join(copy, 'lib', 'agent.js');
  const server = path.join(copy, 'server.js');
  const registry = path.join(copy, 'lib', 'registry.js');
  const origAgent = fs.readFileSync(agent, 'utf8');
  const origServer = fs.readFileSync(server, 'utf8');
  const origRegistry = fs.readFileSync(registry, 'utf8');
  const control = guards();
  ok('pins: guards.mjs passes on the unmodified copy (control)', control.status === 0, control.stderr.slice(-400));
  const variants = [
    ['Jev: a different binary from PATH', modelId, origModelId, t => t.replace("path.join(dir, 'jev')", "path.join(dir, 'codex')")],
    ['Jev: task content appended to argv', modelId, origModelId, t => t.replace("['--json-out', '--timeout', '4']", "['--json-out', '--timeout', '4', summary]")],
    ['Jev: a second spawn outside the chooser', modelId, origModelId, t => t + "\nconst another = () => spawnSync('jev', []);\n"],
    ['usage refresh: a PATH binary instead of process.execPath', modelId, origModelId, t => t.replace("spawnSync(process.execPath, [usageCli, '--json']", "spawnSync('node', [usageCli, '--json']")],
    ['usage refresh: an extra flag in argv', modelId, origModelId, t => t.replace("[usageCli, '--json']", "[usageCli, '--json', '--extra']")],
    ['usage refresh: stdio opened instead of ignored', modelId, origModelId, t => t.replace("stdio: 'ignore', timeout, killSignal: 'SIGKILL'", "stdio: 'pipe', timeout, killSignal: 'SIGKILL'")],
    ['usage refresh: SIGKILL removed', modelId, origModelId, t => t.replace("stdio: 'ignore', timeout, killSignal: 'SIGKILL'", "stdio: 'ignore', timeout")],
    ['usage refresh: a different script than usage.mjs', modelId, origModelId, t => t.replace("path.join(checkout, 'bin', 'usage.mjs')", "path.join(checkout, 'bin', 'other.mjs')")],
    ['usage refresh: SELF_ROOT pointed at process.cwd()', modelId, origModelId, t => t.replace('const SELF_ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));', 'const SELF_ROOT = process.cwd();')],
    ['agent: a harness binary', agent, origAgent, t => t.replace("spawnSync('cmux',", "spawnSync('codex',")],
    ['agent: another literal executable', agent, origAgent, t => t.replace("spawnSync('cmux',", "spawnSync('git',")],
    ['agent: a caller-supplied executable', agent, origAgent, t => t.replace("spawnSync('cmux',", "spawnSync(process.env.AGENT_BINARY,")],
    ['agent: a literal prefix plus an expression', agent, origAgent, t => t.replace("spawnSync('cmux',", "spawnSync('cmux' + process.env.AGENT_SUFFIX,"), true],
    ['agent: a different subprocess function', agent, origAgent, t => t.replace("spawnSync('cmux',", "spawn('cmux',")],
    ['agent: a harness binary as an inspector', agent, origAgent, t => t.replace("inspector('/bin/ps', 'AGENT_TEST_PS')", "inspector('claude', 'AGENT_TEST_PS')")],
    ['agent: a PATH-relative ps', agent, origAgent, t => t.replace("inspector('/bin/ps', 'AGENT_TEST_PS')", "inspector('ps', 'AGENT_TEST_PS')")],
    ['agent: a PATH-relative lsof', agent, origAgent, t => t.replace("inspector('/usr/sbin/lsof', 'AGENT_TEST_LSOF')", "inspector('lsof', 'AGENT_TEST_LSOF')")],
    ['agent: a different ps argv', agent, origAgent, t => t.replace("['-axww', '-o', 'pid,ppid,command']", "['-axww', '-E', '-o', 'pid,ppid,command']")],
    ['agent: a different lsof argv', agent, origAgent, t => t.replace("['-w', '-nP', '-F', 'pfan', '-p', pids.join(',')]", "['-w', '-nP', '-F', 'pfan', '+D', pids.join(',')]")],
    ['agent: an inspector override outside test mode', agent, origAgent, t => t.replace("process.env.AGENT_TEST_MODE === '1' && process.env[name] || bin", "process.env[name] || bin")],
    ['agent: a second inspector definition', agent, origAgent, t => t + "\nexport const inspector2 = 1; inspector = () => process.env.X;\n"],
    ['agent: the inspector bypassed by its env name', agent, origAgent, t => t.replace("inspector('/bin/ps', 'AGENT_TEST_PS')", "process.env.AGENT_TEST_PS")],
    ['agent: a nested function shadowing the inspector', agent, origAgent, t => t.replace('function processTable() {\n', 'function processTable() {\n  function inspector(bin, name) { return process.env[name] || bin; }\n'), true],
    ['agent: a let shadowing the inspector in an inner block', agent, origAgent, t => t.replace('function processTable() {\n', 'function processTable() {\n  let inspector = (bin, name) => process.env[name] || bin;\n'), true],
    ['agent: a const shadowing the inspector in an inner block', agent, origAgent, t => t.replace('  if (!pids.length) return out;\n', '  if (!pids.length) return out;\n  const inspector = (bin, name) => process.env[name] || bin;\n'), true],
    ['agent: a parameter named like the inspector', agent, origAgent, t => t.replace('function processTable() {\n', 'function processTable(inspector = (bin, name) => process.env[name] || bin) {\n'), true],
    ['agent: a destructured binding named like the inspector', agent, origAgent, t => t.replace('  if (!pids.length) return out;\n', '  if (!pids.length) return out;\n  const { inspector } = { inspector: (bin, name) => process.env[name] || bin };\n'), true],
    ['agent: test mode switched on in production code', agent, origAgent, t => t.replace('export const WATCH_VERSION = 1;', "export const WATCH_VERSION = 1;\nprocess.env.AGENT_TEST_MODE = '1';"), true],
    ['agent: test mode switched on through a bracket', agent, origAgent, t => t.replace('export const WATCH_VERSION = 1;', "export const WATCH_VERSION = 1;\nprocess.env['AGENT_TEST_MODE'] = '1';"), true],
    ['agent: a direct server import', server, origServer, t => t + "\nimport './lib/agent.js';\n"],
    ['agent: a compact named server import', server, origServer, t => t + "\nimport{openWorker}from './lib/agent.js';\n", true],
    ['agent: a compact named transitive import', registry, origRegistry, t => t + "\nimport{openWorker}from './agent.js';\n", true],
    ['agent: a compact transitive re-export', registry, origRegistry, t => t + "\nexport{openWorker}from './agent.js';\n", true],
    ['agent: a transitive server import', registry, origRegistry, t => t + "\nimport './agent.js';\n"],
    ['agent: a dynamic transitive import', registry, origRegistry, t => t + "\nconst workerModule = () => import('./agent.js');\n"],
    ['agent: a transitive re-export', registry, origRegistry, t => t + "\nexport * from './agent.js';\n"],
    ['agent: a computed transitive import', registry, origRegistry, t => t + "\nconst workerModule = p => import(p);\n"],
    ['login-path: a caller-supplied argument after the script', lp, origLp, (t) => t.replace("execFile(shell, ['-lc', LOGIN_PATH_SCRIPT]", "execFile(shell, ['-lc', LOGIN_PATH_SCRIPT, env.SHELL]")],
    ['login-path: a non-literal script', lp, origLp, (t) => t.replace("execFile(shell, ['-lc', LOGIN_PATH_SCRIPT]", "execFile(shell, ['-lc', `${LOGIN_PATH_SCRIPT}; ${env.X}`]")],
    ['login-path: the script built from a template', lp, origLp, (t) => t.replace(/const LOGIN_PATH_SCRIPT = '[^']*';/, 'const LOGIN_PATH_SCRIPT = `printf %s ${process.env.X}`;')],
    ['login-path: the script reassigned', lp, origLp, (t) => t.replace('export const LOGIN_READ_MS', "let LOGIN_PATH_SCRIPT2 = 1; LOGIN_PATH_SCRIPT = 'x';\nexport const LOGIN_READ_MS")],
    ['login-path: a different flag', lp, origLp, (t) => t.replace("execFile(shell, ['-lc', LOGIN_PATH_SCRIPT]", "execFile(shell, ['-ilc', LOGIN_PATH_SCRIPT]")],
    ['login-path: a different literal', lp, origLp, (t) => t.replace(`const LOGIN_PATH_SCRIPT = 'printf "__ACS_PATH__%s__ACS_END__" "$PATH"';`, `const LOGIN_PATH_SCRIPT = 'printf "__ACS_PATH__%s__ACS_END__" "$HOME"';`)],
    ['login-path: `codex exec …` as the literal', lp, origLp, (t) => t.replace(`const LOGIN_PATH_SCRIPT = 'printf "__ACS_PATH__%s__ACS_END__" "$PATH"';`, "const LOGIN_PATH_SCRIPT = 'codex exec arbitrary-prompt';")],
    ['login-path: shell = process.env.SHELL', lp, origLp, (t) => t.replace('const shell = loginShell(env);', 'const shell = process.env.SHELL;')],
    ['login-path: a second assignment to shell', lp, origLp, (t) => t.replace('const shell = loginShell(env);', 'let shell = loginShell(env); shell = env.SHELL;')],
    ['login-path: the /etc/shells check removed from loginShell', lp, origLp, (t) => t.replace("return listed.includes(want) && fs.existsSync(want) ? want : '/bin/sh';", 'return want;')],
    ['lsof: a third location', pr, origPr, (t) => t.replace("execFile('/usr/bin/lsof', ['-F', 'pcn', '-w', '+d'", "execFile('/usr/local/bin/lsof', ['-F', 'pcn', '-w', '+d'")],
    ['inspectGrok: a different argv (a session prompt)', hj, origHj, (t) => t.replace("spawn(binary, ['inspect', '--json']", "spawn(binary, ['-p', 'hello']")],
    ['inspectGrok: the same spawn outside inspectGrok', hj, origHj, (t) => t.replace('export function inspectGrok(', "export const inspectAgain = (binary) => spawn(binary, ['inspect', '--json'], {});\nexport function inspectGrok(")],
    ['agy usage: a prompt instead of /usage', gm, origGm, (t) => t.replace("['-p', '/usage', '--output-format', 'json']", "['-p', 'summarise this folder', '--output-format', 'json']")],
    ['agy usage: an extra flag', gm, origGm, (t) => t.replace("['-p', '/usage', '--output-format', 'json']", "['-p', '/usage', '--output-format', 'json', '--dangerously-skip-permissions']")],
    ['agy usage: a .concat() after the pinned argv', gm, origGm, (t) => t.replace("['-p', '/usage', '--output-format', 'json'], opts", "['-p', '/usage', '--output-format', 'json'].concat(process.env.AGY_EXTRA || []), opts")],
    ['agy usage: a spread into the pinned argv', gm, origGm, (t) => t.replace("['--version'], opts", "['--version', ...(process.env.AGY_EXTRA ? [process.env.AGY_EXTRA] : [])], opts")],
    ['agy usage: options other than opts', gm, origGm, (t) => t.replace("['--version'], opts", "['--version'], { stdio: 'ignore' }")],
    ['agy usage: the empty-folder cwd dropped', gm, origGm, (t) => t.replace("const opts = { cwd: dir, stdio:", "const opts = { stdio:")],
    ['agy usage: stdin opened', gm, origGm, (t) => t.replace("stdio: ['ignore', 'pipe', 'ignore'], env:", "stdio: ['pipe', 'pipe', 'ignore'], env:")],
    ['agy usage: opts reassigned', gm, origGm, (t) => t.replace("      if (which === 'version') child =", "      Object.assign(opts, {}); opts = { ...opts, cwd: process.cwd() };\n      if (which === 'version') child ="), true],
    ['agy usage: stdin opened after the opts literal', gm, origGm, (t) => t.replace("      if (which === 'version') child =", "      opts.stdio[0] = 'pipe';\n      if (which === 'version') child ="), true],
    ['agy usage: opts changed through Object.assign', gm, origGm, (t) => t.replace("      if (which === 'version') child =", "      Object.assign(opts, { cwd: process.cwd() });\n      if (which === 'version') child ="), true],
    ['agy usage: the mkdtemp assignment deleted', gm, origGm, (t) => t.replace("      dir = fs.mkdtempSync(path.join(os.tmpdir(), 'acs-agy-usage-'));\n", '')],
    ['agy usage: the folder pointed elsewhere', gm, origGm, (t) => t.replace("dir = fs.mkdtempSync(path.join(os.tmpdir(), 'acs-agy-usage-'));", "dir = process.cwd();")],
    ['agy usage: a PATH name', gm, origGm, (t) => t.replace("spawn(found.binary, ['--version'], opts)", "spawn('agy', ['--version'], opts)")],
    ['agy models: a second --version spawn in place of the models call', gm, origGm, (t) => t.replace("spawn(found.binary, ['--output-format', 'json', 'models'], opts)", "spawn(found.binary, ['--version'], opts)")],
    ['agy models: void opts in place of the models call', gm, origGm, (t) => t.replace("child = spawn(found.binary, ['--output-format', 'json', 'models'], opts);", 'void opts;'), true],
    ['agy models: the models call dropped', gm, origGm, (t) => t.replace("      else if (which === 'models') child = spawn(found.binary, ['--output-format', 'json', 'models'], opts);\n", '')],
    ['agy models: an extra flag', gm, origGm, (t) => t.replace("['--output-format', 'json', 'models']", "['--output-format', 'json', 'models', '--dangerously-skip-permissions']")],
    ['agy models: a prompt instead of the subcommand', gm, origGm, (t) => t.replace("['--output-format', 'json', 'models']", "['-p', 'list the models', '--output-format', 'json']")],
    ['lsof: a PATH name', pr, origPr, (t) => t.replace("execFile('/usr/bin/lsof', ['-F', 'pcn', '-w', '+D'", "execFile('lsof', ['-F', 'pcn', '-w', '+D'")],
  ];
  for (const [what, file, orig, plant, checkSyntax = false] of variants) {
    const planted = plant(orig);
    fs.writeFileSync(file, planted);
    if (checkSyntax) {
      const syntax = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
      ok(`pins: ${what} is valid JavaScript`, syntax.status === 0, syntax.stderr.slice(-300));
    }
    const r = guards();
    fs.writeFileSync(file, orig);
    ok(`pins: guards.mjs rejects ${what}`, planted !== orig && r.status !== 0 && /FAIL\s+guard b/.test(r.stderr), planted === orig ? 'the variant did not apply' : r.stderr.slice(-300));
  }
  fs.rmSync(copy, { recursive: true, force: true });
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
