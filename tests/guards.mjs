import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(new URL('.', import.meta.url)));
const LIB = path.join(ROOT, 'lib');
const SERVER = path.join(ROOT, 'server.js');
const HARNESS = path.join(LIB, 'harness.js');
const BIN = path.join(ROOT, 'bin');

const WHY = {
  a: [
    'Detection resolves an absolute real binary, then a login-shell spawn',
    '(`zsh -lc \'claude "$@"\'`) re-resolves via PATH and can pick the cmux',
    'shim we just rejected. Harness spawns must exec the resolved absolute',
    'path. Do not delete this guard to "fix" a shell-string spawn — revert',
    'the spawn.',
  ].join(' '),
  b: [
    'composeArgv + spawnContained is the only place that may spawn a harness',
    'binary for a turn. A second spawn in chat.js / assist.js / server.js is',
    'an uncontained door beside a contained one. Do not delete this guard to',
    'add a "simpler" spawn — route it through spawnContained.',
  ].join(' '),
  c: [
    'A descriptor with empty containment is not shippable: composeArgv',
    'refuses to spawn, and assertDescriptor throws at load. An empty array',
    'is how a future harness gets added without a proven allowlist. Do not',
    'delete this guard to land a descriptor "temporarily" — fill containment',
    'with `--tools <read-only>` first.',
  ].join(' '),
  e: [
    'Pinning argv alone does not pin the boundary. `grok agent stdio` opens a',
    'JSON-RPC endpoint: with the same argv, sending `session/new` and a prompt',
    'runs an uncontained model turn. And lib/usage/refresh.js spawns',
    'process.execPath, so whatever script it points at runs with no',
    'containment at all. This guard pins the RPC methods that module may send',
    'and the script that one may execute. Do not widen either list to add a',
    '"quick" call — a new method is a new door.',
  ].join(' '),
  d: [
    'Containment is an ALLOWLIST (`--tools`). Measured leaks: Claude wrote',
    'via Workflow despite `--disallowedTools` naming every write builtin;',
    '`--allowedTools Read` did not strip write tools at all; grok wrote via',
    'spawn_subagent despite `--disallowed-tools` naming every write builtin;',
    'grok ignored `--permission-mode plan` entirely. The only flag that held',
    'is `--tools`. `--disallowed-tools` may appear only as a companion to',
    '`--tools` to strip MCP meta-tools (search_tool, use_tool), never as the',
    'write denylist. Do not delete this guard to restore a denylist — it leaked.',
  ].join(' '),
  f: [
    'The Models panel reads each CLI\'s catalog from the cache that CLI already',
    'wrote, so it costs no spawn, no network and no token. A "refresh" that runs',
    '`claude` / `codex` / `grok` to update the catalog is a model-CLI spawn outside',
    'the chokepoint, and it was ruled out of scope. The Claude Code version comes',
    'from the existing harness detection. Do not delete this guard to add a',
    'refresh — tell the user to run the CLI once instead, as the panel does.',
  ].join(' '),
  h: [
    'The Memory and Context views read memory files, transcripts, git metadata',
    'and instruction files, and write only through lib/mutate.js and',
    'lib/history.js, which already existed. They spawn nothing of their own: no',
    'model CLI, no git, no sqlite binary (Codex memory is counted through',
    'node:sqlite). Do not delete this guard to shell out for a count or a',
    'repository lookup — read the file, the way lib/gitmeta.js does.',
  ].join(' '),
  i: [
    'The audit reads every skill and instruction file and writes only an',
    'accepted proposal, through lib/proposals.js and lib/history.js. It spawns',
    'nothing of its own: no model CLI, no `model-id --lint`, no grep. Do not',
    'delete this guard to shell out for a scan — read the file through the',
    'contained readers, the way lib/audit.js does.',
  ].join(' '),
  g: [
    'The CLI catalogs belong to the CLIs. tests/real-home.mjs lets a Codex or',
    'Grok catalog change during a run only when it was re-stamped by a CLI,',
    'and that exception is only safe because no ACS code can write one. Any',
    'source file that names a catalog path must therefore hold no write API.',
    'Do not delete this guard to "cache" or "repair" a catalog — ACS reads',
    'them and never writes them.',
  ].join(' '),
  j: [
    'Group runs isolate each test file in its own decoy HOME by setting $HOME.',
    'Code that resolves the home directory via userInfo().homedir or getpwuid',
    'bypasses $HOME and reaches the real home directly, defeating the decoy.',
    'Use os.homedir() / $HOME instead. os.userInfo().username is allowed.',
  ].join(' '),
};

const WRITEISH = new Set([
  'write', 'search_replace', 'run_terminal_command', 'run_terminal_cmd',
  'Edit', 'Write', 'Bash', 'NotebookEdit', 'Task',
]);

let failed = 0;
let passed = 0;

function ok(name) {
  passed++;
  console.log(`PASS  ${name}`);
}
function fail(name, detail, why) {
  failed++;
  console.error(`FAIL  ${name}`);
  console.error(`  ${String(detail).replace(/\n/g, '\n  ')}`);
  console.error(`  WHY: ${why}`);
}
function assert(cond, name, detail, why) {
  if (cond) ok(name);
  else fail(name, detail, why);
}

function listJs(dir) {
  const out = [];
  for (const name of fs.readdirSync(dir)) {
    const abs = path.join(dir, name);
    const st = fs.statSync(abs);
    if (st.isDirectory()) out.push(...listJs(abs));
    else if (/\.(js|mjs)$/.test(name)) out.push(abs);
  }
  return out;
}

function rel(abs) {
  return path.relative(ROOT, abs);
}

function lineAt(src, index) {
  return src.slice(0, index).split('\n').length;
}

/** Strip comments; keep string contents so a spawn command in a string still matches. */
function stripComments(src) {
  let out = '';
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    const n = src[i + 1];
    if (c === '/' && n === '/') {
      while (i < src.length && src[i] !== '\n') i++;
      if (i < src.length) out += '\n';
      continue;
    }
    if (c === '/' && n === '*') {
      i += 2;
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) {
        if (src[i] === '\n') out += '\n';
        i++;
      }
      i++;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      const q = c;
      out += c;
      i++;
      while (i < src.length && src[i] !== q) {
        if (src[i] === '\\') { out += src[i]; i++; if (i < src.length) { out += src[i]; i++; } continue; }
        out += src[i];
        i++;
      }
      if (i < src.length) out += src[i];
      continue;
    }
    out += c;
  }
  return out;
}

function skipString(src, i) {
  const q = src[i];
  i++;
  while (i < src.length && src[i] !== q) {
    if (src[i] === '\\') i++;
    i++;
  }
  return i;
}

function functionSpan(src, name) {
  const needle = `function ${name}`;
  const start = src.indexOf(needle);
  if (start === -1) return null;
  let i = start + needle.length;
  while (i < src.length && src[i] !== '(') i++;
  if (src[i] !== '(') return null;
  let depth = 0;
  for (; i < src.length; i++) {
    const c = src[i];
    if (c === '"' || c === "'" || c === '`') { i = skipString(src, i); continue; }
    if (c === '(') depth++;
    else if (c === ')') {
      depth--;
      if (depth === 0) { i++; break; }
    }
  }
  while (i < src.length && src[i] !== '{') i++;
  if (src[i] !== '{') return null;
  depth = 0;
  for (; i < src.length; i++) {
    const c = src[i];
    if (c === '"' || c === "'" || c === '`') { i = skipString(src, i); continue; }
    if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) return { start, end: i + 1 };
    }
  }
  return null;
}

function inSpan(index, span) {
  return span && index >= span.start && index < span.end;
}

const CALL_RE = /(?<![\w.])(spawnSync|execFile|exec|spawn)\s*\(/g;

function childCalls(src) {
  const out = [];
  CALL_RE.lastIndex = 0;
  let m;
  while ((m = CALL_RE.exec(src))) {
    out.push({ fn: m[1], index: m.index, line: lineAt(src, m.index) });
  }
  return out;
}

function calleeLiteral(src, call) {
  const slice = src.slice(call.index);
  const head = slice.match(/^(?:spawnSync|execFile|exec|spawn)\s*\(\s*/);
  if (!head) return { kind: 'unknown', value: '' };
  const after = slice.slice(head[0].length);
  const lit = after.match(/^(['"`])([^'"`]+)\1/);
  if (lit) return { kind: 'literal', value: lit[2] };
  const id = after.match(/^([A-Za-z_$][\w$]*)/);
  if (id) return { kind: 'ident', value: id[1] };
  return { kind: 'other', value: after.slice(0, 48).replace(/\s+/g, ' ') };
}

function readStripped(abs) {
  return stripComments(fs.readFileSync(abs, 'utf8'));
}

/**
 * Files the spawn guards read.
 *
 * bin/ is included: it is shipped code that the studio itself executes through
 * lib/usage/refresh.js, so a spawn added there is exactly as reachable as one
 * in lib/ — and it was previously unscanned.
 */
function scanTargets() {
  return [...listJs(LIB), ...listJs(BIN), SERVER];
}

function guardA() {
  const hits = [];
  for (const abs of scanTargets()) {
    const src = readStripped(abs);
    const file = rel(abs);
    for (const pat of [
      /zsh\s+-lc/,
      /bash\s+-lc/,
      /(?:^|[^\w])sh\s+-lc/,
      /['"`]zsh['"`]\s*,\s*\[\s*['"`]-lc['"`]/,
      /['"`]bash['"`]\s*,\s*\[\s*['"`]-lc['"`]/,
    ]) {
      const m = src.match(pat);
      if (m) hits.push(`${file}:${lineAt(src, m.index)} ${m[0]}`);
    }
    if (/\bchild_process\.exec\s*\(/.test(src)) {
      hits.push(`${file} uses child_process.exec (shell-string spawn)`);
    }
    if (/import\s*\{[^}]*\bexec\b[^}]*\}\s*from\s*['"]node:child_process['"]/.test(src)) {
      hits.push(`${file} imports exec from node:child_process (shell-string API)`);
    }
    for (const call of childCalls(src)) {
      const cal = calleeLiteral(src, call);
      if (cal.kind === 'literal' && /^(claude|grok|codex|agy)$/.test(cal.value)) {
        hits.push(`${file}:${call.line} ${call.fn}('${cal.value}') — PATH name, not the resolved absolute binary`);
      }
    }
  }
  assert(
    hits.length === 0,
    'guard a: no shell-string / login-shell harness spawn',
    hits.join('\n') || 'ok',
    WHY.a,
  );
}

/** What lib/login-path.js may ask a login shell to run, and how it picks the shell. */
const LOGIN_PATH_SCRIPT = 'printf "__ACS_PATH__%s__ACS_END__" "$PATH"';
const LOGIN_SHELL_FN = "function loginShell(env = process.env) { const want = env.SHELL; if (!want || !path.isAbsolute(want)) return '/bin/sh'; " +
  "let listed = []; try { listed = fs.readFileSync('/etc/shells', 'utf8').split('\\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#')); } catch {} " +
  "return listed.includes(want) && fs.existsSync(want) ? want : '/bin/sh'; }";

/** lib/usage/gemini.js: its only three spawns, whole, and the options and folder they run with. */
const AGY_USAGE_CALLS = [
  "found.binary, ['--version'], opts",
  "found.binary, ['-p', '/usage', '--output-format', 'json'], opts",
  "found.binary, ['--output-format', 'json', 'models'], opts",
];
const AGY_USAGE_OPTS = "const opts = { cwd: dir, stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, CMUX_ANTIGRAVITY_HOOKS_DISABLED: '1', AGY_CLI_DISABLE_AUTO_UPDATE: 'true' } };";
const AGY_USAGE_DIRS = ['null', "fs.mkdtempSync(path.join(os.tmpdir(), 'acs-agy-usage-'))"];

/** The task picker's two subprocesses: the fixed Jev stdin protocol and the usage snapshot reader. */
const JEV_CALL = "jev, ['--json-out', '--timeout', '4'], { input: JSON.stringify(request), stdio: ['pipe', 'pipe', 'pipe'], encoding: 'utf8', timeout: 5_000, maxBuffer: 64 * 1024, killSignal: 'SIGKILL', }";
const JEV_LOOKUP = "function findJev() { for (const dir of (process.env.PATH || '').split(path.delimiter)) { " +
  "if (!path.isAbsolute(dir)) continue; const candidate = path.join(dir, 'jev'); try { " +
  "if (!fs.statSync(candidate).isFile()) continue; fs.accessSync(candidate, fs.constants.X_OK); return candidate; " +
  "} catch {} } return null; }";
const USAGE_REFRESH_CALL = "process.execPath, [usageCli, '--json'], { stdio: 'ignore', timeout, killSignal: 'SIGKILL', }";
const USAGE_REFRESH_TIMEOUT_FN = "function usageRefreshTimeoutMs() { " +
  "const raw = Number(process.env.MODEL_ID_USAGE_REFRESH_TIMEOUT_MS); " +
  "return Number.isFinite(raw) && raw > 0 && raw <= USAGE_REFRESH_TIMEOUT_MS ? Math.floor(raw) : USAGE_REFRESH_TIMEOUT_MS; }";
const USAGE_READER_LOOKUP = "function findUsageReader() { " +
  "const local = path.join(SELF_ROOT, 'bin', 'usage.mjs'); " +
  "try { if (fs.statSync(local).isFile()) return { cli: local }; } catch {} " +
  "let raw; " +
  "try { raw = fs.readFileSync(USAGE_SOURCE_FILE, 'utf8'); } catch (e) { " +
  "if (e.code === 'ENOENT') return { error: 'no usage reader checkout is recorded for this installed resolver — run: acs install-model-id' }; " +
  "return { error: `could not read recorded usage reader checkout (${e.message})` }; " +
  "} " +
  "let checkout; " +
  "try { checkout = JSON.parse(raw)?.checkout; } catch { " +
  "return { error: 'recorded usage reader checkout metadata is not valid JSON — run: acs install-model-id' }; " +
  "} " +
  "if (typeof checkout !== 'string' || !path.isAbsolute(checkout) || path.resolve(checkout) !== checkout) { " +
  "return { error: 'recorded usage reader checkout path is invalid — run: acs install-model-id' }; " +
  "} " +
  "const cli = path.join(checkout, 'bin', 'usage.mjs'); " +
  "let st; " +
  "try { st = fs.statSync(cli); } catch { " +
  "return { error: `usage reader not found at ${cli} (the recorded checkout may have moved or been removed — run: acs install-model-id)` }; " +
  "} " +
  "if (!st.isFile()) return { error: `usage reader at ${cli} is not a file — run: acs install-model-id` }; " +
  "return { cli }; }";

/** lib/agent.js's watcher inspectors: the only callees there besides 'cmux', each with its exact argv. */
const AGENT_INSPECTOR_FN = "const inspector = (bin, name) => process.env.AGENT_TEST_MODE === '1' && process.env[name] || bin;";
const AGENT_INSPECTOR_CALLS = ["inspector('/bin/ps', 'AGENT_TEST_PS')", "inspector('/usr/sbin/lsof', 'AGENT_TEST_LSOF')"];
const AGENT_INSPECTORS = [
  /^inspector\('\/bin\/ps', 'AGENT_TEST_PS'\), \['-axww', '-o', 'pid,ppid,command'\],/,
  /^inspector\('\/usr\/sbin\/lsof', 'AGENT_TEST_LSOF'\), \['-w', '-nP', '-F', 'pfan', '-p', pids\.join\(','\)\],/,
];

function guardB() {
  const hits = [];
  for (const abs of scanTargets()) {
    const src = readStripped(abs);
    const file = rel(abs);
    const calls = childCalls(src);
    let inspectorPinned = false;
    let agyPinned = false;

    if (abs === HARNESS) {
      const contained = functionSpan(src, 'spawnContained');
      const version = functionSpan(src, 'readVersion');
      // grok's pre-spawn MCP check: discovery only, never a session.
      const inspect = functionSpan(src, 'inspectGrok');
      if (!contained) {
        hits.push(`${file}: spawnContained is missing — the chokepoint is gone`);
        continue;
      }
      for (const call of calls) {
        if (call.fn === 'spawn' && inspect && inSpan(call.index, inspect)) {
          // inspectGrok spawns detached so the deadline can SIGKILL its whole group.
          const text = src.slice(call.index, call.index + 120).replace(/\s+/g, ' ');
          if (!/^spawn\(binary, \['inspect', '--json'\], /.test(text)) {
            hits.push(`${file}:${call.line} inspectGrok must spawn(binary, ['inspect', '--json'], …), got ${text.slice(0, 60)}`);
          }
        } else if (call.fn === 'spawn') {
          if (!inSpan(call.index, contained)) {
            hits.push(`${file}:${call.line} spawn() outside spawnContained`);
          } else {
            const cal = calleeLiteral(src, call);
            if (!(cal.kind === 'ident' && cal.value === 'binary')) {
              hits.push(`${file}:${call.line} spawnContained must spawn(binary, …), got spawn(${cal.value})`);
            }
          }
        } else if (call.fn === 'spawnSync') {
          if (!inSpan(call.index, version)) {
            hits.push(`${file}:${call.line} spawnSync() outside readVersion (only --version probes belong there)`);
          }
        } else {
          hits.push(`${file}:${call.line} ${call.fn}() — harness.js may spawn only via spawnContained / readVersion`);
        }
      }
      continue;
    }

    if (file === 'bin/model-id.mjs') {
      const chooser = functionSpan(src, 'chooseWithJev');
      const lookup = functionSpan(src, 'findJev');
      const refresher = functionSpan(src, 'refreshUsageSnapshot');
      const readerLookup = functionSpan(src, 'findUsageReader');
      const timeoutHelper = functionSpan(src, 'usageRefreshTimeoutMs');
      const jevCall = calls.find((c) => inSpan(c.index, chooser));
      const usageCall = calls.find((c) => inSpan(c.index, refresher));
      const signature = jevCall && (callArgsText(src, jevCall) || '').replace(/\s+/g, ' ').trim();
      const finder = lookup && src.slice(lookup.start, lookup.end).replace(/\s+/g, ' ');
      const body = chooser && src.slice(chooser.start, chooser.end);
      const bindings = [...(body || '').matchAll(/\bjev\b/g)];
      if (calls.length !== 2 || !jevCall || jevCall.fn !== 'spawnSync'
          || signature !== JEV_CALL || finder !== JEV_LOOKUP
          || [...src.matchAll(/\bfindJev\b/g)].length !== 2
          || !body?.includes('const jev = findJev();') || bindings.length !== 3) {
        hits.push(`${file} may spawn only the detected absolute jev binary in chooseWithJev(), with the fixed stdin protocol and bounds`);
      }
      const usageSig = usageCall && (callArgsText(src, usageCall) || '').replace(/\s+/g, ' ').trim();
      const readerFinder = readerLookup && src.slice(readerLookup.start, readerLookup.end).replace(/\s+/g, ' ');
      const timeoutFn = timeoutHelper && src.slice(timeoutHelper.start, timeoutHelper.end).replace(/\s+/g, ' ');
      const refresherBody = refresher && src.slice(refresher.start, refresher.end);
      const usageCliRefs = [...(refresherBody || '').matchAll(/\busageCli\b/g)];
      const timeoutRefs = [...(refresherBody || '').matchAll(/\btimeout\b/g)];
      if (calls.length !== 2 || !usageCall || usageCall.fn !== 'spawnSync'
          || usageSig !== USAGE_REFRESH_CALL || readerFinder !== USAGE_READER_LOOKUP
          || timeoutFn !== USAGE_REFRESH_TIMEOUT_FN
          || [...src.matchAll(/\bfindUsageReader\b/g)].length !== 2
          || [...src.matchAll(/\busageRefreshTimeoutMs\b/g)].length !== 2
          || !src.includes('const SELF_ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));')
          || [...src.matchAll(/\bSELF_ROOT\s*=/g)].length !== 1
          || !src.includes("const USAGE_SOURCE_FILE = path.join(SELF_ROOT, 'usage-source.json');")
          || [...src.matchAll(/\bUSAGE_SOURCE_FILE\s*=/g)].length !== 1
          || !src.includes('const USAGE_REFRESH_TIMEOUT_MS = 20_000;')
          || [...src.matchAll(/\bUSAGE_REFRESH_TIMEOUT_MS\s*=/g)].length !== 1
          || !refresherBody?.includes('const found = findUsageReader();')
          || [...(refresherBody || '').matchAll(/\bfound\s*=/g)].length !== 1
          || !refresherBody?.includes('const usageCli = found.cli;')
          || !refresherBody?.includes('const timeout = usageRefreshTimeoutMs();')
          || usageCliRefs.length !== 2 || timeoutRefs.length !== 5) {
        hits.push(`${file} may refresh usage only via spawnSync(process.execPath, [usageCli, '--json'], { stdio: 'ignore', timeout, killSignal: 'SIGKILL' }) in refreshUsageSnapshot(), using findUsageReader()`);
      }
      continue;
    }

    const allowed = {
      'lib/history.js': { fns: new Set(['exec', 'execFile']), bins: new Set(['git']) },
      'lib/worktree.js': { fns: new Set(['exec', 'execFile']), bins: new Set(['git', 'zsh']) },
      // The usage refresh runs our own CLI so a credential never enters the
      // studio process. Held to a STRICTER rule than the entries above: the
      // executable must be process.execPath literally, so it can never resolve
      // a name on PATH and can never become a harness spawn.
      'lib/usage/refresh.js': { fns: new Set(['spawn']), execPathOnly: true },
      // Codex sign-in. This one DOES spawn a harness binary, which guard b
      // otherwise bans — so it is pinned to the login subcommand. A login
      // cannot run a model turn or touch a file, which is the property guard b
      // exists to protect. argv must be a literal ['login'] / ['login','status']
      // with no prompt, no exec, and nothing caller-supplied.
      'lib/usage/connect.js': { fns: new Set(['spawn']), loginOnly: true },
      // Grok's weekly quota, read over the agent protocol. Also a harness
      // binary, also pinned: ['agent','stdio'] starts a JSON-RPC endpoint, and
      // this module only ever writes `initialize` and `_x.ai/billing`. No
      // session is created and no prompt is sent, so no model turn can run.
      'lib/usage/grok-billing.js': { fns: new Set(['spawn']), agentStdioOnly: true },
      // Seat-conflict detection: which processes hold a seat's home open, so a
      // sign-in is not silently undone by one that is still running. This is
      // NOT a harness binary — it is an absolute system inspector, read-only,
      // with argv fixed in source. Pinned anyway, because the reason guard b
      // is strict is that any second spawn site is a door: an lsof call whose
      // path or argv could drift is one edit away from being something else.
      'lib/usage/processes.js': { fns: new Set(['execFile']), lsofOnly: true },
      // The login shell's PATH, read on the setup screen's Recheck so a CLI
      // installed in a new terminal is found. Not a harness binary, and pinned
      // like lsof: the shell is a variable (its path comes from /etc/shells),
      // but argv is exactly ['-lc', LOGIN_PATH_SCRIPT] and that constant is a
      // single fixed literal — no caller can add a word to what the shell runs.
      'lib/login-path.js': { fns: new Set(['execFile']), loginPathOnly: true },
      // A Codex seat's live quota, read over the app-server protocol. Same
      // argument as grok-billing above, and pinned the same way: ['app-server']
      // starts a JSON-RPC endpoint, and this module only ever writes
      // `initialize` and `account/rateLimits/read`. No thread is started and no
      // prompt is sent, so no model turn can run. The alternative considered and
      // rejected was spawning `codex exec` with a throwaway prompt to make a
      // turn record quota — that IS a model turn, it would have needed this
      // guard widened to permit a prompt, and it spent the user's subscription
      // on every refresh.
      'lib/usage/codex-limits.js': { fns: new Set(['spawn']), appServerOnly: true },
      // A Gemini seat's quota, read through agy's print-mode /usage, and the
      // models agy offers, read through its `models` subcommand. A harness
      // binary again, so pinned: argv is exactly ['--version'],
      // ['-p','/usage','--output-format','json'] or
      // ['--output-format','json','models']. Print mode answers /usage without
      // a turn only from agy 1.1.11 on, and `models` prints JSON from 1.1.12;
      // the module refuses an older agy and any reply that is not the command
      // it asked for with zero turns.
      'lib/usage/gemini.js': { fns: new Set(['spawn']), agyUsageOnly: true },
      // The pack installer (acs packs). It runs git, /bin/sh on the push
      // gate's installer, and process.execPath on a script this package ships
      // (install-worktree, the agent guard's installer) — never a name a
      // caller supplies, and never a harness binary. Pinned to exactly those
      // four callees, the way lsof is pinned above.
      'lib/packs.js': { fns: new Set(['spawnSync']), packsOnly: true },
      // The user's CLI starts model sessions through cmux; the studio server
      // must never reach this module (checked through its import graph below).
      // Its review watcher also reads the process table and which files a
      // model CLI holds open: /bin/ps and /usr/sbin/lsof, read-only
      // inspectors pinned like processes.js, by absolute path and exact argv.
      // A test reaches its fakes only through AGENT_INSPECTOR_FN, which
      // honours an override solely under AGENT_TEST_MODE=1.
      'lib/agent.js': { fns: new Set(['spawnSync']), cmuxOnly: true },
    }[file];

    for (const call of calls) {
      if (!allowed) {
        hits.push(`${file}:${call.line} ${call.fn}() — harness binaries spawn only in lib/harness.js spawnContained`);
        continue;
      }
      if (!allowed.fns.has(call.fn)) {
        hits.push(`${file}:${call.line} ${call.fn}() is not allowed here`);
        continue;
      }
      const cal = calleeLiteral(src, call);
      if (allowed.cmuxOnly) {
        const text = (callArgsText(src, call) || '').replace(/\s+/g, ' ').trim();
        if (!/^\s*(['"`])cmux\1\s*,/.test(callArgsText(src, call) || '') && !AGENT_INSPECTORS.some((re) => re.test(text))) {
          hits.push(`${file}:${call.line} ${call.fn}() must use the literal 'cmux', or inspector('/bin/ps', …) / inspector('/usr/sbin/lsof', …) with their pinned argv, never a harness or computed executable`);
        }
        if (!inspectorPinned) {
          inspectorPinned = true;
          // Counting assignments misses a nested function, a parameter or a destructured name, any of which would
          // shadow the pinned helper at a spawn. So every mention of the name must be the one pinned definition or
          // one of the two pinned calls; and nothing may switch test mode on.
          const rest = src.split(AGENT_INSPECTOR_FN);
          const stray = rest.slice(rest.length === 2 ? 0 : rest.length).join('').split(AGENT_INSPECTOR_CALLS[0]).join('').split(AGENT_INSPECTOR_CALLS[1]).join('');
          if (rest.length !== 2 || /\binspector\b/.test(stray)) {
            hits.push(`${file} must name inspector only in its one definition (${AGENT_INSPECTOR_FN}) and the two pinned calls; any other binding or use can shadow it`);
          }
          const modes = [...src.matchAll(/(?:\.|\[\s*['"`])AGENT_TEST_MODE(?:['"`]\s*\])?([^\n]{0,12})/g)];
          if (modes.some((m) => !/^\s*===\s*'1'/.test(m[1]))) {
            hits.push(`${file} may only compare process.env.AGENT_TEST_MODE === '1', never set or read it another way`);
          }
        }
        continue;
      }
      if (allowed.agentStdioOnly) {
        const text = (callArgsText(src, call) || '').replace(/\s+/g, ' ').trim();
        if (!/^found\.binary\s*,/.test(text)) {
          hits.push(`${file}:${call.line} ${call.fn}(${text.slice(0, 50)}…) — must spawn the detected ` +
                    `absolute binary (found.binary), never a PATH name`);
        }
        const am = /^[^,]+,\s*(\[[^\]]*\])/.exec(text);
        const argv = am ? am[1].replace(/\s+/g, '') : null;
        if (!argv || argv !== "['agent','stdio']") {
          hits.push(`${file}:${call.line} argv must be the literal ['agent','stdio'], got ` +
                    `${argv ?? 'nothing parseable'} — a prompt or model flag here would be an ` +
                    `uncontained model turn`);
        }
        continue;
      }
      if (allowed.agyUsageOnly) {
        // The whole call, not a prefix: a .concat(), a spread or a changed
        // options argument would each hand agy something unpinned.
        const text = (callArgsText(src, call) || '').replace(/\s+/g, ' ').trim();
        if (!AGY_USAGE_CALLS.includes(text)) {
          hits.push(`${file}:${call.line} ${call.fn}(${text.slice(0, 80)}…) — must be exactly ` +
                    `${AGY_USAGE_CALLS.map((c) => `spawn(${c})`).join(' or ')}: the detected binary, the pinned ` +
                    `argv with nothing appended, and the pinned opts — any other prompt here would be an ` +
                    `uncontained model turn`);
        }
        if (!agyPinned) {
          agyPinned = true;
          // Each pinned call exactly once: allowed one by one, a second --version spawn in place of another call would
          // still pass.
          const texts = calls.filter((c) => allowed.fns.has(c.fn)).map((c) => (callArgsText(src, c) || '').replace(/\s+/g, ' ').trim());
          for (const pinned of AGY_USAGE_CALLS) {
            const n = texts.filter((t) => t === pinned).length;
            if (n !== 1) hits.push(`${file} must spawn(${pinned}) exactly once (found ${n})`);
          }
          // opts is this literal (an empty folder as cwd, stdin closed, cmux's agy hooks off), and is named nowhere
          // but its definition and the pinned calls: any other mention (opts.stdio[0] = …, Object.assign(opts, …),
          // void opts, a second binding) could change it after the definition is checked. Where each mention sits
          // is checked, not how many there are: the definition and each call are taken out, and none may be left.
          let rest = src.replace(/\s+/g, ' ');
          const take = (needle) => {
            const i = rest.indexOf(needle);
            if (i === -1) return false;
            rest = rest.slice(0, i) + rest.slice(i + needle.length);
            return true;
          };
          const defined = take(AGY_USAGE_OPTS);
          const missing = AGY_USAGE_CALLS.filter((c) => !take(`spawn(${c})`));
          const stray = [...rest.matchAll(/\bopts\b/g)].length;
          if (!defined || missing.length || stray) {
            hits.push(`${file} opts must be named only in ${AGY_USAGE_OPTS} and the ${AGY_USAGE_CALLS.length} pinned spawns ` +
                      `(${!defined ? 'definition not found; ' : ''}${missing.length ? `${missing.length} pinned call(s) not found; ` : ''}` +
                      `${stray} other mention(s))`);
          }
          // and that folder is only ever cleared or a fresh mkdtemp, which must be there: without it cwd is null and
          // agy starts in the caller's folder.
          const dirSets = [...src.matchAll(/\bdir\s*=(?!=)\s*([^;\n]*)/g)].map((m) => m[1].replace(/\s+/g, ' ').trim());
          if (dirSets.some((v) => !AGY_USAGE_DIRS.includes(v))) {
            hits.push(`${file} dir may only be ${AGY_USAGE_DIRS.join(' or ')}, got ${dirSets.join(' | ')}`);
          }
          if (dirSets.filter((v) => v === AGY_USAGE_DIRS[1]).length !== 1) {
            hits.push(`${file} dir must be set exactly once to ${AGY_USAGE_DIRS[1]}`);
          }
        }
        continue;
      }
      if (allowed.appServerOnly) {
        const text = (callArgsText(src, call) || '').replace(/\s+/g, ' ').trim();
        if (!/^found\.binary\s*,/.test(text)) {
          hits.push(`${file}:${call.line} ${call.fn}(${text.slice(0, 50)}…) — must spawn the detected ` +
                    `absolute binary (found.binary), never a PATH name`);
        }
        const am = /^[^,]+,\s*(\[[^\]]*\])/.exec(text);
        const argv = am ? am[1].replace(/\s+/g, '') : null;
        if (!argv || argv !== "['app-server']") {
          hits.push(`${file}:${call.line} argv must be the literal ['app-server'], got ` +
                    `${argv ?? 'nothing parseable'} — an exec subcommand or prompt here would be ` +
                    `an uncontained model turn`);
        }
        continue;
      }
      if (allowed.loginOnly) {
        const text = (callArgsText(src, call) || '').replace(/\s+/g, ' ').trim();
        // The binary must come from detection, never a bare name or a string.
        if (!/^found\.binary\s*,/.test(text)) {
          hits.push(`${file}:${call.line} ${call.fn}(${text.slice(0, 50)}…) — must spawn the detected ` +
                    `absolute binary (found.binary), never a PATH name`);
        }
        const argvMatch = /^[^,]+,\s*(\[[^\]]*\])/.exec(text);
        const argv = argvMatch ? argvMatch[1].replace(/\s+/g, '') : null;
        if (!argv || !/^\['(login'(,'status')?|logout')\]$/.test(argv)) {
          hits.push(`${file}:${call.line} argv must be a literal ['login'], ['login','status'] ` +
                    `or ['logout'], ` +
                    `got ${argv ?? 'nothing parseable'} — a prompt or exec here would be an ` +
                    `uncontained model turn`);
        }
        continue;
      }
      if (allowed.lsofOnly) {
        const text = (callArgsText(src, call) || '').replace(/\s+/g, ' ').trim();
        // Absolute path, so no PATH entry can substitute a different program.
        // Either system location (Linux ships it in /usr/bin), still a literal.
        if (!/^'\/usr\/s?bin\/lsof'\s*,/.test(text)) {
          hits.push(`${file}:${call.line} ${call.fn}(${text.slice(0, 60)}…) — must be the absolute ` +
                    `'/usr/sbin/lsof' or '/usr/bin/lsof', never a PATH name`);
        }
        // Every argv element literal except the home being inspected. lsof has
        // no flag that executes anything, but a caller-supplied FLAG (rather
        // than a caller-supplied path) is how that would change.
        const am = /^[^,]+,\s*\[([^\]]*)\]/.exec(text);
        const argv = am ? am[1].split(',').map((x) => x.trim()).filter(Boolean) : null;
        if (!argv || !argv.slice(0, -1).every((a) => /^'[^']*'$/.test(a))) {
          hits.push(`${file}:${call.line} every lsof flag must be a string literal, got ` +
                    `${argv ? argv.join(' ') : 'nothing parseable'} — a computed flag here is how ` +
                    `a read-only inspector stops being read-only`);
        }
        if (argv && !argv.slice(0, -1).some((a) => a === "'+D'" || a === "'+d'")) {
          hits.push(`${file}:${call.line} lsof must be scoped with +d/+D to one directory`);
        }
        continue;
      }
      if (allowed.loginPathOnly) {
        const text = (callArgsText(src, call) || '').replace(/\s+/g, ' ').trim();
        if (!/^shell\s*,\s*\[\s*'-lc'\s*,\s*LOGIN_PATH_SCRIPT\s*\]\s*,/.test(text)) {
          hits.push(`${file}:${call.line} ${call.fn}(${text.slice(0, 60)}…) — must be exactly ` +
                    `execFile(shell, ['-lc', LOGIN_PATH_SCRIPT], …)`);
        }
        // The script is THIS literal — print PATH between markers, nothing else.
        const defs = [...src.matchAll(/\bLOGIN_PATH_SCRIPT\s*=/g)];
        if (defs.length !== 1 || !src.includes(`const LOGIN_PATH_SCRIPT = '${LOGIN_PATH_SCRIPT}';`)) {
          hits.push(`${file} LOGIN_PATH_SCRIPT must be exactly '${LOGIN_PATH_SCRIPT}', assigned once`);
        }
        // `shell` comes only from loginShell(), whose body is pinned too:
        // $SHELL only when /etc/shells lists it, else /bin/sh.
        const shells = [...src.matchAll(/\bshell\s*=(?!=)/g)];
        if (shells.length !== 1 || !/const shell = loginShell\(env\);/.test(src)) {
          hits.push(`${file} shell must be assigned once, as const shell = loginShell(env)`);
        }
        const fn = functionSpan(src, 'loginShell');
        const body = fn ? src.slice(fn.start, fn.end).replace(/\s+/g, ' ').trim() : null;
        if (body !== LOGIN_SHELL_FN) {
          hits.push(`${file} loginShell() is not the pinned /etc/shells selector — got ${String(body).slice(0, 80)}…`);
        }
        continue;
      }
      if (allowed.packsOnly) {
        const text = (callArgsText(src, call) || '').replace(/\s+/g, ' ').trim();
        if (!/^('git'|'\/bin\/sh'|process\.execPath|m\.git)\s*,/.test(text)) {
          hits.push(`${file}:${call.line} ${call.fn}(${text.slice(0, 60)}…) — the pack installer may spawn only ` +
                    `'git', '/bin/sh', process.execPath or m.git (git found on PATH)`);
        }
        continue;
      }
      if (allowed.execPathOnly) {
        // Must be the running node binary itself, with a fixed argv built from
        // a module-local constant — never a name resolved on PATH, and never
        // anything an HTTP request could influence.
        const text = (callArgsText(src, call) || '').replace(/\s+/g, ' ').trim();
        if (!/^process\.execPath\s*,\s*\[\s*CLI\s*,\s*'--json'\s*\]/.test(text)) {
          hits.push(`${file}:${call.line} ${call.fn}(${text.slice(0, 60)}…) — this file may spawn only ` +
                    `process.execPath with the fixed argv [CLI, '--json']`);
        }
        continue;
      }
      if (cal.kind === 'literal' && !allowed.bins.has(cal.value)) {
        hits.push(`${file}:${call.line} ${call.fn}('${cal.value}') — not an allowed binary for this file`);
      }
      if (cal.kind === 'literal' && /^(claude|grok|codex|agy)$/.test(cal.value)) {
        hits.push(`${file}:${call.line} ${call.fn}('${cal.value}') — harness spawn outside the chokepoint`);
      }
    }
  }
  assert(
    hits.length === 0,
    'guard b: spawnContained is the only harness-binary spawn site',
    hits.join('\n') || 'ok',
    WHY.b,
  );
}

/** Full source text of a call's argument list, brackets and quotes respected. */
function callArgsText(src, call) {
  let i = src.indexOf('(', call.index);
  if (i === -1) return null;
  const start = i + 1;
  let depth = 0;
  for (; i < src.length; i++) {
    const c = src[i];
    if (c === '"' || c === "'" || c === '`') {
      const q = c; i++;
      while (i < src.length && src[i] !== q) { if (src[i] === '\\') i++; i++; }
      continue;
    }
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') { depth--; if (depth === 0) return src.slice(start, i); }
  }
  return null;
}

function parseContainmentArrays(src) {
  const out = [];
  const re = /\bcontainment\s*:\s*\[/g;
  let m;
  while ((m = re.exec(src))) {
    const start = m.index + m[0].length - 1;
    let depth = 0;
    let i = start;
    for (; i < src.length; i++) {
      const c = src[i];
      if (c === '"' || c === "'" || c === '`') {
        const q = c;
        i++;
        while (i < src.length && src[i] !== q) {
          if (src[i] === '\\') i++;
          i++;
        }
        continue;
      }
      if (c === '[') depth++;
      else if (c === ']') {
        depth--;
        if (depth === 0) break;
      }
    }
    const raw = src.slice(start, i + 1);
    const items = [];
    const itemRe = /(['"`])([^'"`]*)\1/g;
    let im;
    while ((im = itemRe.exec(raw))) items.push(im[2]);
    out.push({ line: lineAt(src, m.index), raw, items });
  }
  return out;
}

function guardC() {
  const hits = [];
  const src = readStripped(HARNESS);
  const arrays = parseContainmentArrays(src);
  if (arrays.length === 0) {
    hits.push('lib/harness.js has no containment: [...] arrays');
  }
  for (const a of arrays) {
    if (a.items.length === 0) {
      hits.push(`lib/harness.js:${a.line} empty containment array ${a.raw}`);
    }
  }

  assert(
    hits.length === 0,
    'guard c: every descriptor containment is a non-empty array (source)',
    hits.join('\n') || 'ok',
    WHY.c,
  );
}

async function guardCRuntime() {
  const hits = [];
  let harnesses;
  try {
    ({ HARNESSES: harnesses } = await import('../lib/harness.js'));
  } catch (e) {
    fail(
      'guard c: descriptors load with non-empty containment',
      e && e.message ? e.message : e,
      WHY.c,
    );
    return null;
  }
  for (const d of Object.values(harnesses)) {
    if (!Array.isArray(d.containment) || d.containment.length === 0) {
      hits.push(`${d.id}: containment is ${JSON.stringify(d.containment)}`);
    }
  }
  assert(
    hits.length === 0,
    'guard c: every descriptor containment is a non-empty array (runtime)',
    hits.join('\n') || 'ok',
    WHY.c,
  );
  return harnesses;
}

function leakyAsContainment(items, id) {
  const hits = [];
  if (items.length === 0) return hits; // empty is guard c
  const flags = new Set(items);
  if (!flags.has('--tools')) {
    hits.push(`${id}: containment has no --tools allowlist: ${JSON.stringify(items)}`);
  }
  for (const leak of ['--allowedTools', '--disallowedTools', '--permission-mode']) {
    if (flags.has(leak)) {
      hits.push(`${id}: ${leak} used as containment (measured leak)`);
    }
  }
  const di = items.indexOf('--disallowed-tools');
  if (di !== -1) {
    const denied = String(items[di + 1] || '').split(',').map((s) => s.trim()).filter(Boolean);
    const writeish = denied.filter((t) => WRITEISH.has(t));
    if (writeish.length) {
      hits.push(`${id}: --disallowed-tools names write tools ${JSON.stringify(writeish)} — that denylist leaked via leftovers`);
    }
    if (!flags.has('--tools')) {
      hits.push(`${id}: --disallowed-tools without --tools is a denylist, not containment`);
    }
  }
  return hits;
}

async function guardD(harnesses) {
  const hits = [];
  const src = readStripped(HARNESS);
  for (const a of parseContainmentArrays(src)) {
    hits.push(...leakyAsContainment(a.items, `lib/harness.js:${a.line}`));
  }
  if (harnesses) {
    for (const d of Object.values(harnesses)) {
      hits.push(...leakyAsContainment(d.containment, d.id));
    }
  }
  const uniq = [...new Set(hits)];
  assert(
    uniq.length === 0,
    'guard d: containment is --tools allowlist, not a measured-leaky denylist',
    uniq.join('\n') || 'ok',
    WHY.d,
  );
}

/**
 * Guard e — pin what the pinned-argv spawns are allowed to DO.
 *
 * Guard b proves lib/usage/{connect,grok-billing,refresh}.js spawn the right
 * binary with the right argv. That is not sufficient on its own:
 *   - `grok agent stdio` is a JSON-RPC endpoint. Same argv, different requests,
 *     and `session/new` + a prompt is an uncontained turn.
 *   - refresh.js spawns node itself; the containment lives entirely in WHICH
 *     script it runs, which guard b never looked at.
 */
function guardE() {
  const hits = [];

  // --- grok-billing.js: only these two JSON-RPC methods may ever be sent ----
  const BILLING_METHODS = new Set(['initialize', '_x.ai/billing']);
  const billingPath = path.join(LIB, 'usage', 'grok-billing.js');
  let billing = '';
  try { billing = fs.readFileSync(billingPath, 'utf8'); } catch {
    hits.push('lib/usage/grok-billing.js is missing — guard e cannot verify it');
  }
  for (const m of billing.matchAll(/\bmethod\s*:\s*(['"`])([^'"`]*)\1/g)) {
    if (!BILLING_METHODS.has(m[2])) {
      hits.push(`lib/usage/grok-billing.js sends JSON-RPC method '${m[2]}' — only ` +
                `${[...BILLING_METHODS].join(', ')} are allowed; a session or prompt method ` +
                `here is an uncontained model turn`);
    }
  }
  // A computed method name would slip past the literal scan above.
  for (const m of billing.matchAll(/\bmethod\s*:\s*([A-Za-z_$][\w$.]*)/g)) {
    hits.push(`lib/usage/grok-billing.js builds a JSON-RPC method from the variable ` +
              `'${m[1]}' — the method list must be literal`);
  }

  // --- codex-limits.js: only these three JSON-RPC methods may ever be sent -
  // `codex app-server` is a full agent endpoint: with the very same argv, a
  // thread/start plus a prompt is an uncontained model turn that can write
  // files. Pinning argv is therefore not enough — the method list is the real
  // boundary, exactly as it is for grok-billing. `model/list` (approved by Cris)
  // only has the CLI re-fetch its own model catalog; it starts no thread.
  const LIMIT_METHODS = new Set(['initialize', 'account/rateLimits/read', 'model/list']);
  const limitsPath = path.join(LIB, 'usage', 'codex-limits.js');
  let limits = '';
  try { limits = fs.readFileSync(limitsPath, 'utf8'); } catch {
    hits.push('lib/usage/codex-limits.js is missing — guard e cannot verify it');
  }
  for (const m of limits.matchAll(/\bmethod\s*:\s*(['"`])([^'"`]*)\1/g)) {
    if (!LIMIT_METHODS.has(m[2])) {
      hits.push(`lib/usage/codex-limits.js sends JSON-RPC method '${m[2]}' — only ` +
                `${[...LIMIT_METHODS].join(', ')} are allowed; a thread or prompt method ` +
                `here is an uncontained model turn`);
    }
  }
  // A computed method name would slip past the literal scan above.
  for (const m of limits.matchAll(/\bmethod\s*:\s*([A-Za-z_$][\w$.]*)/g)) {
    hits.push(`lib/usage/codex-limits.js builds a JSON-RPC method from the variable ` +
              `'${m[1]}' — the method list must be literal`);
  }
  // An exec/prompt token anywhere in this module means the spawn has stopped
  // being a quota read, the same way it would in a login.
  const limitsCode = limits.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');
  for (const m of limitsCode.matchAll(/(['"`])(exec|-p|--prompt|--print)\1/g)) {
    hits.push(`lib/usage/codex-limits.js contains the argv token '${m[2]}' — a quota read must ` +
              `never carry a prompt or an exec subcommand`);
  }

  // --- refresh.js: the script it runs must be the repo's own CLI -----------
  const refreshPath = path.join(LIB, 'usage', 'refresh.js');
  let refresh = '';
  try { refresh = fs.readFileSync(refreshPath, 'utf8'); } catch {
    hits.push('lib/usage/refresh.js is missing — guard e cannot verify it');
  }
  const cliDef = /const\s+CLI\s*=\s*path\.join\(\s*HERE\s*,\s*'\.\.'\s*,\s*'\.\.'\s*,\s*'bin'\s*,\s*'usage\.mjs'\s*\)/;
  if (refresh && !cliDef.test(refresh)) {
    hits.push("lib/usage/refresh.js must define CLI as path.join(HERE, '..', '..', 'bin', " +
              "'usage.mjs') — a computed or reassigned target means it can execute anything");
  }
  if (/\bCLI\s*=/.test(refresh.replace(cliDef, ''))) {
    hits.push('lib/usage/refresh.js reassigns CLI — the spawn target must be fixed at module load');
  }
  if (refresh && !/const\s+HERE\s*=\s*path\.dirname\(fileURLToPath\(import\.meta\.url\)\)/.test(refresh)) {
    hits.push('lib/usage/refresh.js must derive HERE from import.meta.url');
  }

  // --- connect.js: a login must never gain a prompt ------------------------
  const connectPath = path.join(LIB, 'usage', 'connect.js');
  let connect = '';
  try { connect = fs.readFileSync(connectPath, 'utf8'); } catch {
    hits.push('lib/usage/connect.js is missing — guard e cannot verify it');
  }
  // Only quoted argv-shaped tokens matter; `URL_RE.exec(...)` is not a spawn.
  const connectCode = connect.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');
  for (const m of connectCode.matchAll(/(['"`])(exec|-p|--prompt|--print)\1/g)) {
    hits.push(`lib/usage/connect.js contains the argv token '${m[2]}' — a login spawn must never ` +
              `carry a prompt or an exec subcommand`);
  }

  assert(hits.length === 0, 'guard e: pinned-argv spawns are pinned in what they may do',
         hits.join('\n') || 'ok', WHY.e);
}

/**
 * A JS tokenizer for guards f and g, separate from stripComments so the
 * existing guards keep their exact behaviour. Unlike that one it knows regex
 * literals (a quote inside `/"x"/` must not flip string parity) and template
 * `${…}` expressions (code inside them is code, not string).
 *
 * Returns three views of the source, all the same length line-for-line:
 *   code      comments removed, string and regex contents blanked, template
 *             expressions kept as code
 *   kept      comments removed, everything else verbatim
 *   literals  every string / template-quasi / regex text, with its line
 */
const REGEX_AFTER_WORD = new Set(['return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else', 'yield', 'await']);

function tokenizeJs(src) {
  let i = 0;
  let line = 1;
  const literals = [];
  const nl = (t) => { for (const ch of t) if (ch === '\n') line++; };

  // Whether a `/` here starts a regex, from the last significant code emitted.
  const regexAllowed = (code) => {
    const t = code.replace(/\s+$/, '');
    if (!t) return true;
    const last = t[t.length - 1];
    if (/[(,=:[!&|?{};+\-*%<>~^]/.test(last)) return true;
    const w = /([A-Za-z_$][\w$]*)$/.exec(t);
    return !!(w && REGEX_AFTER_WORD.has(w[1]));
  };

  // Scan until `stop` (a closing brace at depth 0, for template expressions).
  function scan(untilBrace) {
    let code = '', kept = '', depth = 0;
    while (i < src.length) {
      const c = src[i], n = src[i + 1];
      if (untilBrace) {
        if (c === '{') depth++;
        else if (c === '}') { if (depth === 0) { i++; return { code, kept }; } depth--; }
      }
      if (c === '/' && n === '/') {
        while (i < src.length && src[i] !== '\n') i++;
        continue;
      }
      if (c === '/' && n === '*') {
        const endC = src.indexOf('*/', i + 2);
        const body = src.slice(i, endC === -1 ? src.length : endC + 2);
        const lines = body.split('\n').length - 1;
        code += '\n'.repeat(lines); kept += '\n'.repeat(lines); line += lines;
        i += body.length;
        continue;
      }
      if (c === '"' || c === "'") {
        const at = line;
        let j = i + 1, text = '';
        while (j < src.length && src[j] !== c && src[j] !== '\n') {
          if (src[j] === '\\') { text += src[j] + (src[j + 1] ?? ''); j += 2; continue; }
          text += src[j++];
        }
        literals.push({ text, line: at, kind: 'string' });
        kept += src.slice(i, j + 1);
        code += c + c;
        i = j + 1;
        continue;
      }
      if (c === '`') {
        i++;
        let quasi = '', exprCode = '', rawKept = '`', hasExpr = false, quasiNl = 0;
        const at = line;
        while (i < src.length && src[i] !== '`') {
          if (src[i] === '\\') { quasi += src[i] + (src[i + 1] ?? ''); rawKept += src.slice(i, i + 2); if (src[i + 1] === '\n') { line++; quasiNl++; } i += 2; continue; }
          if (src[i] === '$' && src[i + 1] === '{') {
            hasExpr = true;
            i += 2;
            const inner = scan(true);
            exprCode += ` ${inner.code} `;
            rawKept += '${' + inner.kept + '}';
            continue;
          }
          if (src[i] === '\n') { line++; quasiNl++; }
          quasi += src[i]; rawKept += src[i]; i++;
        }
        i++;
        literals.push({ text: quasi, line: at, kind: hasExpr ? 'template' : 'string' });
        kept += rawKept + '`';
        const blankLines = '\n'.repeat(quasiNl);
        code += hasExpr ? `\`${exprCode}${blankLines}\`` : `""${blankLines}`;
        continue;
      }
      if (c === '/' && regexAllowed(code)) {
        let j = i + 1, inClass = false;
        while (j < src.length && src[j] !== '\n') {
          if (src[j] === '\\') { j += 2; continue; }
          if (src[j] === '[') inClass = true;
          else if (src[j] === ']') inClass = false;
          else if (src[j] === '/' && !inClass) break;
          j++;
        }
        if (src[j] === '/') {
          j++;
          while (j < src.length && /[a-z]/i.test(src[j])) j++;
          literals.push({ text: src.slice(i, j), line, kind: 'regex' });
          kept += src.slice(i, j);
          code += '/./';
          i = j;
          continue;
        }
      }
      if (c === '\n') line++;
      code += c; kept += c; i++;
    }
    return { code, kept };
  }

  const { code, kept } = scan(false);
  return { code, kept, literals };
}

/** Every call of a child_process API by name, however it was imported. */
const SPAWN_NAME_RE = /(?<![\w$.])(spawn|spawnSync|exec|execSync|execFile|execFileSync|fork)\s*\(/g;

/**
 * Guard f — the Models panel spawns nothing.
 *
 * Scans the panel's modules and server.js (which holds its routes) with the
 * regex- and template-aware tokenizer above. Any string literal that is the
 * child_process specifier fails, however it is imported or required; so does
 * any import()/require() whose argument is not a plain literal, since that
 * could name it at runtime; and so does any call by a child_process API name
 * (spawn, exec, execFile, their Sync forms, fork) — guard b's CALL_RE does
 * not list execSync, execFileSync or fork.
 */
const MODELS_PANEL_FILES = ['lib/models-catalog.js', 'lib/models-panel.js', 'lib/jsontext.js', 'lib/model-guide.js', 'server.js'];

function guardF() {
  const hits = [];
  for (const relPath of MODELS_PANEL_FILES) {
    const abs = path.join(ROOT, relPath);
    let src;
    try { src = fs.readFileSync(abs, 'utf8'); } catch { hits.push(`${relPath} is missing — guard f cannot verify it`); continue; }
    const { code, literals } = tokenizeJs(src);
    for (const lit of literals) {
      if (lit.kind !== 'regex' && /^(node:)?child_process$/.test(lit.text.trim())) {
        hits.push(`${relPath}:${lit.line} names the child_process module`);
      }
    }
    for (const m of code.matchAll(/(?<![\w$.])(import|require)\s*\(\s*([^)]*)\)/g)) {
      const arg = m[2].trim();
      if (!/^(['"])\1$/.test(arg)) {
        hits.push(`${relPath}:${lineAt(code, m.index)} ${m[1]}(${arg.slice(0, 40)}) — a computed module name`);
      }
    }
    for (const m of code.matchAll(SPAWN_NAME_RE)) {
      hits.push(`${relPath}:${lineAt(code, m.index)} calls ${m[1]}() — a child_process API name`);
    }
    if (/\bprocess\.binding\s*\(/.test(code)) hits.push(`${relPath} reaches process.binding`);
  }
  assert(hits.length === 0, 'guard f: the Models panel and its routes never load child_process',
         hits.join('\n') || 'ok', WHY.f);
}

/**
 * Guard g — no ACS source writes a CLI catalog.
 *
 * Every lib/, bin/ and server.js file whose code (comments stripped) names a
 * catalog path — `models_cache.json`, `model-catalog`, `-cc.json` — may contain
 * no write API at all: writeFile*, appendFile*, createWriteStream, rename*,
 * copyFile*, cp*, truncate*, or an open() with a write/append flag. Naming the
 * path is what makes it reachable, so a file that needs to write anything
 * must not also know where the catalogs live.
 */
const CATALOG_PATH_RE = /models_cache\.json|model-catalog|-cc\.json/;
const WRITE_API_RE = /\b(writeFileSync|writeFile|appendFileSync|appendFile|createWriteStream|renameSync|rename|copyFileSync|copyFile|cpSync|cp|truncateSync|truncate)\s*\(|\bopen(?:Sync)?\s*\([^)]*['"`][wa]\+?['"`]/g;

function guardG() {
  const hits = [];
  let naming = 0;
  for (const abs of scanTargets()) {
    const src = tokenizeJs(fs.readFileSync(abs, 'utf8')).kept;
    if (!CATALOG_PATH_RE.test(src)) continue;
    naming++;
    for (const m of src.matchAll(WRITE_API_RE)) {
      hits.push(`${rel(abs)}:${lineAt(src, m.index)} ${m[0].trim()} — this file names a CLI catalog path`);
    }
  }
  if (naming === 0) hits.push('no source file names a catalog path — guard g is scanning the wrong tree');
  assert(hits.length === 0, 'guard g: no ACS source that names a CLI catalog can write a file',
         hits.join('\n') || 'ok', WHY.g);
}

/**
 * Guard h — the Memory and Context libraries spawn nothing.
 *
 * The same checks as guard f, over the modules this feature added: no
 * child_process specifier, no computed import()/require(), no call by a
 * child_process API name. They also may not import a module that spawns a
 * model CLI (harness, chat, assist, usage/*): writes go through mutate.js and
 * history.js, whose git calls predate this feature.
 */
const MEMORY_FILES = [
  'lib/gitmeta.js', 'lib/memory-index.js', 'lib/memory-ops.js', 'lib/context-map.js',
  'lib/harness-map.js', 'lib/harness-map-contract.js',
];
const MODEL_SPAWNERS = /^\.\/(harness|chat|assist)\.js$|^\.\/usage\//;

function guardH() {
  const hits = [];
  for (const relPath of MEMORY_FILES) {
    const abs = path.join(ROOT, relPath);
    let src;
    try { src = fs.readFileSync(abs, 'utf8'); } catch { hits.push(`${relPath} is missing — guard h cannot verify it`); continue; }
    const { code, literals } = tokenizeJs(src);
    for (const lit of literals) {
      if (lit.kind !== 'regex' && /^(node:)?child_process$/.test(lit.text.trim())) {
        hits.push(`${relPath}:${lit.line} names the child_process module`);
      }
    }
    for (const m of code.matchAll(/(?<![\w$.])(import|require)\s*\(\s*([^)]*)\)/g)) {
      const arg = m[2].trim();
      if (!/^(['"])\1$/.test(arg)) {
        hits.push(`${relPath}:${lineAt(code, m.index)} ${m[1]}(${arg.slice(0, 40)}) — a computed module name`);
      }
    }
    for (const m of code.matchAll(SPAWN_NAME_RE)) {
      hits.push(`${relPath}:${lineAt(code, m.index)} calls ${m[1]}() — a child_process API name`);
    }
    if (/\bprocess\.binding\s*\(/.test(code)) hits.push(`${relPath} reaches process.binding`);
    for (const m of src.matchAll(/^\s*import\s[^'"]*['"]([^'"]+)['"]/gm)) {
      if (MODEL_SPAWNERS.test(m[1])) hits.push(`${relPath} imports ${m[1]}, which spawns a model CLI`);
    }
  }
  assert(hits.length === 0, 'guard h: the Memory and Context libraries never load child_process',
         hits.join('\n') || 'ok', WHY.h);
}

/**
 * Guard i — the audit and its proposal writer spawn nothing.
 *
 * The same checks as guard h, over lib/audit.js and lib/proposals.js.
 */
const AUDIT_FILES = ['lib/audit.js', 'lib/proposals.js'];

function guardI() {
  const hits = [];
  for (const relPath of AUDIT_FILES) {
    const abs = path.join(ROOT, relPath);
    let src;
    try { src = fs.readFileSync(abs, 'utf8'); } catch { hits.push(`${relPath} is missing — guard i cannot verify it`); continue; }
    const { code, literals } = tokenizeJs(src);
    for (const lit of literals) {
      if (lit.kind !== 'regex' && /^(node:)?child_process$/.test(lit.text.trim())) {
        hits.push(`${relPath}:${lit.line} names the child_process module`);
      }
    }
    for (const m of code.matchAll(/(?<![\w$.])(import|require)\s*\(\s*([^)]*)\)/g)) {
      const arg = m[2].trim();
      if (!/^(['"])\1$/.test(arg)) {
        hits.push(`${relPath}:${lineAt(code, m.index)} ${m[1]}(${arg.slice(0, 40)}) — a computed module name`);
      }
    }
    for (const m of code.matchAll(SPAWN_NAME_RE)) {
      hits.push(`${relPath}:${lineAt(code, m.index)} calls ${m[1]}() — a child_process API name`);
    }
    if (/\bprocess\.binding\s*\(/.test(code)) hits.push(`${relPath} reaches process.binding`);
    for (const m of src.matchAll(/^\s*import\s[^'"]*['"]([^'"]+)['"]/gm)) {
      if (MODEL_SPAWNERS.test(m[1])) hits.push(`${relPath} imports ${m[1]}, which spawns a model CLI`);
    }
  }
  assert(hits.length === 0, 'guard i: the audit and its proposal writer never load child_process',
         hits.join('\n') || 'ok', WHY.i);
}


function guardWorkerImports() {
  const hits = [];
  const seen = new Set();
  const pending = [SERVER];
  const worker = fs.realpathSync(path.join(LIB, 'agent.js'));
  while (pending.length) {
    const file = pending.pop();
    let real, src;
    try { real = fs.realpathSync(file); src = stripComments(fs.readFileSync(real, 'utf8')); }
    catch { hits.push(`${rel(file)} cannot be read while tracing the server's imports`); continue; }
    if (real === worker) { hits.push(`${rel(file)} is reachable from server.js`); continue; }
    if (seen.has(real)) continue;
    seen.add(real);
    const specs = [];
    for (const re of [
      /(?:^|[;\n])\s*import\b\s*(?:[^'";]*?\bfrom\s*)?(['"])([^'"]+)\1/g,
      /\bexport\s*(?:\*(?:\s+as\s+\w+)?|\{[^}]*\})\s*from\s*(['"])([^'"]+)\1/g,
    ]) for (const m of src.matchAll(re)) specs.push(m[2]);
    for (const m of src.matchAll(/\b(?:import|require)\s*\(\s*([^)]*)\)/g)) {
      const literal = /^(['"`])([^'"`\\$]+)\1\s*$/.exec(m[1].trim());
      if (literal) specs.push(literal[2]);
      else hits.push(`${rel(real)} has a computed import; worker isolation cannot be verified`);
    }
    for (const spec of specs) {
      if (!spec.startsWith('.') && !spec.startsWith('/') && !spec.startsWith('file:')) continue;
      const target = spec.startsWith('file:') ? fileURLToPath(spec) : path.resolve(path.dirname(real), spec);
      if (/\.[cm]?js$/.test(target)) pending.push(target);
      else if (path.extname(target) !== '.json') hits.push(`${rel(real)} imports an untraceable local module ${spec}`);
    }
  }
  assert(hits.length === 0, 'guard b: the server import graph cannot reach the worker CLI module',
         hits.join('\n') || 'ok', 'Only the user CLI may start watchable workers. The studio server and its transitive imports must never load lib/agent.js.');
}

/**
 * Guard j — no file in server.js or lib/, bin/, tools/, packs/, public/, tests/
 * resolves home via userInfo().homedir or getpwuid (root-level scripts such as
 * verify.sh are outside this scan).
 *
 * Group runs give each test file a decoy HOME via $HOME. Reading the home
 * directory from the passwd database bypasses $HOME and reaches the real home.
 * os.userInfo().username is allowed (lib/usage/claude.js, tools/ask-model.mjs).
 */
const HOMEDIR_DIRS = ['lib', 'bin', 'tools', 'packs', 'public', 'tests'];
const HOMEDIR_SKIP_DIRS = new Set(['node_modules', '.git']);
const HOMEDIR_JS_RE = /\.[cm]?js$/;
const HOMEDIR_SCRIPT_RE = /\.(sh|zsh|bash|py|rb|pl)$/;

function hasShebang(abs) {
  let fd;
  try {
    fd = fs.openSync(abs, 'r');
    const buf = Buffer.alloc(2);
    return fs.readSync(fd, buf, 0, 2, 0) === 2 && buf[0] === 0x23 && buf[1] === 0x21;
  } catch { return false; }
  finally { if (fd !== undefined) try { fs.closeSync(fd); } catch {} }
}

function listHomedirTargets() {
  const out = [SERVER];
  const walk = (dir) => {
    let entries;
    try { entries = fs.readdirSync(dir); } catch { return; }
    for (const name of entries) {
      const abs = path.join(dir, name);
      const st = fs.lstatSync(abs);
      if (st.isSymbolicLink()) continue;
      const r = rel(abs);
      if (st.isDirectory()) {
        if (HOMEDIR_SKIP_DIRS.has(name) || r === path.join('public', 'vendor')) continue;
        walk(abs);
      } else if (st.isFile()) {
        if (HOMEDIR_JS_RE.test(name) || HOMEDIR_SCRIPT_RE.test(name) || (!name.includes('.') && hasShebang(abs))) {
          out.push(abs);
        }
      }
    }
  };
  for (const d of HOMEDIR_DIRS) walk(path.join(ROOT, d));
  return out;
}

function closingParen(src, openIdx) {
  let depth = 0;
  for (let i = openIdx; i < src.length; i++) {
    const c = src[i];
    if (c === '(') depth++;
    else if (c === ')') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function scanTextHomedir(text, file, detail, existingHits = []) {
  const hits = [];
  const add = (index, msg) => {
    const line = lineAt(text, index);
    if (!existingHits.some((h) => h.startsWith(`${file}:${line} `))
        && !hits.some((h) => h.startsWith(`${file}:${line} `))) {
      hits.push(`${file}:${line} ${msg}`);
    }
  };
  for (const m of text.matchAll(/\bgetpwuid\b/g)) {
    add(m.index, `references getpwuid${detail}`);
  }
  for (const re of [
    /\buserInfo\s*\([^)]*\)\s*(?:\?\.|\.)\s*homedir\b/g,
    /\buserInfo\s*\([^)]*\)\s*(?:\?\.)?\[\s*\\?['"`]homedir\\?['"`]\s*\]/g,
    /\{[^}]*\bhomedir\b[^}]*\}\s*=[^;\n]*\buserInfo\s*\(/g,
  ]) {
    for (const m of text.matchAll(re)) {
      add(m.index, `references userInfo().homedir${detail}`);
    }
  }
  // Catch userInfo() stored in a variable and then read via .homedir, ['homedir'],
  // or destructuring, including inside node -e strings and shell scripts.
  // Exclude `.homedir(` so os.homedir() beside os.userInfo().username still passes.
  const call = /\buserInfo\s*\(/.exec(text);
  if (call) {
    const offset = call.index + call[0].length;
    const tail = text.slice(offset);
    for (const re of [
      /(?:\?\.|\.)\s*homedir\b(?!\s*\()/g,
      /(?:\?\.)?\[\s*\\?['"`]homedir\\?['"`]\s*\]/g,
      /\{[^}]*\bhomedir\b[^}]*\}\s*=(?!\s*(?:await\s+)?(?:require|import)\s*\()/g,
    ]) {
      for (const m of tail.matchAll(re)) {
        add(offset + m.index, `accesses homedir after userInfo()${detail}`);
      }
    }
  }
  return hits;
}

function scanHomedirBypass(src, file, { isJs = true, skipLiterals = false } = {}) {
  const hits = [];
  if (isJs) {
    const { code, kept } = tokenizeJs(src);
    for (const m of code.matchAll(/\bgetpwuid\b/g)) {
      hits.push(`${file}:${lineAt(code, m.index)} uses getpwuid`);
    }
    for (const m of code.matchAll(/\buserInfo\b/g)) {
      const idx = m.index;
      const before = code.slice(Math.max(0, idx - 120), idx);
      const afterName = code.slice(idx + m[0].length);
      if (/\bimport\s*\{[^}]*$/.test(before) && !/^\s*as\b/.test(afterName)) continue;
      const callMatch = /^\s*\(/.exec(afterName);
      if (!callMatch) {
        hits.push(`${file}:${lineAt(code, idx)} references userInfo without immediate .username access`);
        continue;
      }
      const openIdx = idx + m[0].length + callMatch[0].length - 1;
      const closeIdx = closingParen(code, openIdx);
      const after = closeIdx === -1 ? '' : code.slice(closeIdx + 1);
      if (/^\s*(?:\?\.|\.)\s*username\b/.test(after)) continue;
      if (/(?:const|let|var)\s*\{\s*username(?:\s*:\s*[A-Za-z_$][\w$]*)?\s*\}\s*=\s*(?:[A-Za-z_$][\w$.]*\??\.)?$/.test(before)) continue;
      hits.push(`${file}:${lineAt(code, idx)} calls userInfo() for something other than .username`);
    }
    if (!skipLiterals) {
      hits.push(...scanTextHomedir(kept, file, ' in a literal', hits));
    }
  } else {
    const stripped = src.split('\n').map((line) => (line.trimStart().startsWith('#') ? '' : line)).join('\n');
    hits.push(...scanTextHomedir(stripped, file, ''));
  }
  return hits;
}

function guardJ() {
  const planted = [
    ['const h = os.userInfo().homedir;', true, true],
    ['const h = userInfo()?.homedir;', true, true],
    ["const h = os.userInfo()['homedir'];", true, true],
    ['const { homedir } = os.userInfo();', true, true],
    ['const u = os.userInfo(); const h = u.homedir;', true, true],
    ['const fn = os.userInfo; fn().homedir;', true, true],
    ['import { userInfo as ui } from "node:os"; ui().homedir;', true, true],
    ['getpwuid(process.getuid());', true, true],
    ["execFileSync('python3', ['-c', 'import pwd; print(pwd.getpwuid(0).pw_dir)']);", true, true],
    ["execFileSync('node', ['-e', 'console.log(os.userInfo().homedir)']);", true, true],
    ['execFileSync(\'node\', [\'-e\', \'const u=require("node:os").userInfo(); console.log(u.homedir)\']);', true, true],
    ['execFileSync(\'node\', [\'-e\', \'const u=require("node:os").userInfo(); console.log(u["homedir"])\']);', true, true],
    ['execFileSync(\'node\', [\'-e\', \'const u=require("node:os").userInfo(); const { homedir } = u; console.log(homedir)\']);', true, true],
    ['execFileSync(\'node\', [\'-e\', \'const { homedir } = require("node:os").userInfo(); console.log(homedir)\']);', true, true],
    ['python3 -c "import pwd; print(pwd.getpwuid(0).pw_dir)"', false, true],
    ['node -e \'const u = require("node:os").userInfo(); console.log(u.homedir)\'', false, true],
    ['node -e \'\nconst u = require("node:os").userInfo();\nconst { homedir } = u;\nconsole.log(homedir);\n\'', false, true],
    ['const u = os.userInfo().username;', true, false],
    ['const u = userInfo()?.username;', true, false],
    ['import { userInfo } from "node:os"; const u = userInfo().username;', true, false],
    ['const { username } = os.userInfo();', true, false],
    ['const u = os.userInfo().username; const h = os.homedir();', true, false],
    ['execFileSync(\'node\', [\'-e\', \'const u=require("node:os").userInfo(); console.log(u.username)\']);', true, false],
    ['node -e \'const u = require("node:os").userInfo(); console.log(u.username)\'', false, false],
    ['// os.userInfo().homedir and getpwuid in a comment', true, false],
    ['# getpwuid in a shell comment', false, false],
  ];
  const selfFails = [];
  for (const [sample, isJs, wantHit] of planted) {
    const got = scanHomedirBypass(sample, '<planted>', { isJs }).length > 0;
    if (got !== wantHit) selfFails.push(`planted (${wantHit ? 'must catch' : 'must allow'}): ${sample}`);
  }
  assert(selfFails.length === 0, 'guard j: homedir-bypass detector catches planted bypasses and allows .username',
         selfFails.join('\n') || 'ok', WHY.j);

  const hits = [];
  const scanned = new Set();
  for (const abs of listHomedirTargets()) {
    const r = rel(abs);
    const buf = fs.readFileSync(abs);
    if (buf.includes(0)) continue;
    scanned.add(r);
    const isJs = HOMEDIR_JS_RE.test(r);
    hits.push(...scanHomedirBypass(buf.toString('utf8'), r, { isJs, skipLiterals: r === 'tests/guards.mjs' }));
  }
  for (const expected of ['lib/usage/claude.js', 'bin/acs', 'server.js']) {
    if (!scanned.has(expected)) hits.push(`guard j did not scan ${expected}`);
  }
  for (const d of HOMEDIR_DIRS) {
    if (fs.existsSync(path.join(ROOT, d)) && ![...scanned].some((f) => f.startsWith(`${d}${path.sep}`))) {
      hits.push(`guard j scanned no files under ${d}/`);
    }
  }
  assert(hits.length === 0, 'guard j: server.js and lib/bin/tools/packs/public/tests do not bypass $HOME via userInfo().homedir or getpwuid',
         hits.join('\n') || 'ok', WHY.j);
}

async function main() {
  console.log('guards — static security properties this branch established\n');
  guardA();
  guardB();
  guardWorkerImports();
  guardC();
  guardE();
  guardF();
  guardG();
  guardH();
  guardI();
  guardJ();
  const harnesses = await guardCRuntime();
  await guardD(harnesses);
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
