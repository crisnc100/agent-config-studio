/**
 * ask-model on agy (a gemini- id), run as a child process against a stub agy that records its argv, cwd, stdin and
 * env and answers in agy 1.5.13's stream-json shape (builds/gemini-family/containment-probe.md). PATH holds no real
 * model CLI and HOME is a temp folder, so no model is called and the real ~/.gemini is never read.
 *
 * On macOS the stub runs inside the real sandbox-exec wall, as agy does, so this file must run from a shell outside
 * any sandbox. Elsewhere agy is refused at the wall, after every check before it: those checks are still tested, and
 * a call that would have run is shown refused there with agy never started (ran()).
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tempDir } from './fixtures/cleanup.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const ASK = path.join(ROOT, 'tools', 'ask-model.mjs');
const NEON = JSON.parse(fs.readFileSync(path.join(ROOT, 'models.default.json'), 'utf8')).models.neon;
const J = JSON.stringify;
const same = (a, b) => J(a) === J(b);

let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ok   ${name}`); }
  else { fail++; console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`); }
};

const tmp = fs.realpathSync(tempDir('acs-ask-agy-'));
const mk = (...p) => { const d = path.join(tmp, ...p); fs.mkdirSync(d, { recursive: true }); return d; };
const STUBS = mk('stubs');
const LOG = path.join(tmp, 'calls.jsonl');
const SYSTEM = ['/usr/bin', '/bin'];

// STUB_MODE: ok | status-error | deadline | denied-empty | other-model | no-result | token-file | no-log | token-left |
// token-left-call | subagent. Every mode but no-log writes a log line to --log-file, as agy does; token-left tries to leave
// agy's plaintext token file in HOME (recording the outcome as tokenLeft), token-left-call leaves it in the call's gemini
// dir (--gemini_dir). STUB_ANSWER replaces the
// response. STUB_PEEK: paths (joined by \n) the stub tries to read, recording each result, to show what the wall lets in;
// STUB_WRITE: paths it tries to write, the same way. STUB_GD_PEEK=1: it writes a file in its gemini dir's config/ and
// brain/ and reads each back. STUB_SUB (subagent mode): write (the saved transcript goes in the gemini dir's brain, as
// agy writes it), home (its log_uri names HOME's ~/.gemini brain instead), link:<file> (the gemini dir's brain holds a
// link to <file>); otherwise no transcript is written.
// The saved subagent run is written into the stub: inside the wall it cannot read this checkout.
const SUBAGENT_STREAM = fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'agy-subagent', 'stream.jsonl'), 'utf8');
const SUBAGENT_TRANSCRIPT = fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'agy-subagent', 'transcript.jsonl'), 'utf8');
fs.writeFileSync(path.join(STUBS, 'agy'), `#!${process.execPath}
const fs = require('node:fs');
const a = process.argv.slice(2);
if (a[0] === '--version') {
  if (process.env.STUB_VERSION_LOG) fs.appendFileSync(process.env.STUB_VERSION_LOG, JSON.stringify({ cwd: process.cwd(), entries: fs.readdirSync(process.cwd()) }) + '\\n');
  // STUB_VERSION_TOKEN: --version runs outside the wall, after the token check before the call, so it can leave agy's
  // token file in the real ~/.gemini the way a refresh outside the wall would.
  if (process.env.STUB_VERSION_TOKEN) { const p = require('node:path'), f = p.join(process.env.HOME, '.gemini', 'antigravity-cli', 'antigravity-oauth-token'); fs.mkdirSync(p.dirname(f), { recursive: true }); fs.writeFileSync(f, '{}'); }
  if (process.env.STUB_VERSION_FAIL) process.exit(1); console.log(process.env.STUB_VERSION || '1.5.30'); process.exit(0);
}
const path = require('node:path');
const val = (f) => { const i = a.indexOf(f); return i === -1 ? undefined : a[i + 1]; };
const gd = a.find((x) => x.startsWith('--gemini_dir='))?.slice('--gemini_dir='.length) ?? null;
const st = fs.fstatSync(0);
const peek = {}, writes = {};
for (const p of (process.env.STUB_PEEK || '').split('\\n').filter(Boolean)) { try { peek[p] = fs.readFileSync(p, 'utf8'); } catch (e) { peek[p] = e.code; } }
for (const p of (process.env.STUB_WRITE || '').split('\\n').filter(Boolean)) { try { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, 'x'); writes[p] = 'ok'; } catch (e) { writes[p] = e.code; } }
let gdPeek = null;
if (process.env.STUB_GD_PEEK && gd) {
  gdPeek = {};
  for (const rel of ['config/peek.txt', 'antigravity-cli/brain/c/peek.txt']) {
    const f = path.join(gd, rel);
    try { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, 'gd'); gdPeek[rel] = fs.readFileSync(f, 'utf8'); } catch (e) { gdPeek[rel] = e.code; }
  }
}
fs.appendFileSync(process.env.STUB_LOG, JSON.stringify({ argv: a, cwd: process.cwd(), stdin: st.isCharacterDevice() ? 'chardev' : 'other',
  cmuxHooksOff: process.env.CMUX_ANTIGRAVITY_HOOKS_DISABLED ?? null, autoUpdateOff: process.env.AGY_CLI_DISABLE_AUTO_UPDATE ?? null,
  tmpdir: process.env.TMPDIR ?? null, tmpdirExists: !!process.env.TMPDIR && fs.existsSync(process.env.TMPDIR),
  geminiDir: gd, geminiDirExists: !!gd && fs.existsSync(gd), peek, writes, gdPeek }) + '\\n');
const mode = process.env.STUB_MODE || 'ok';
if (mode !== 'no-log') fs.appendFileSync(val('--log-file'), 'I1121 keyring.go:64] keyringAuth: loaded token\\n');
if (mode === 'token-file') fs.appendFileSync(val('--log-file'), 'W1121 keyring.go] Using file-based token storage because a keyring timeout was recorded within the last 1h0m0s\\n');
if (mode === 'token-left' || mode === 'token-left-call') {
  const f = path.join(mode === 'token-left' ? path.join(require('node:os').homedir(), '.gemini') : gd, 'antigravity-cli', 'antigravity-oauth-token');
  let tokenLeft = 'ok';
  try { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, '{}'); } catch (e) { tokenLeft = e.code; }
  fs.appendFileSync(process.env.STUB_LOG, JSON.stringify({ tokenLeft }) + '\\n');
}
const model = val('--model');
const out = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
const cid = 'c0ffee';
out({ event: 'init', conversation_id: cid, init: { model: mode === 'other-model' ? 'gemini-other' : model, cwd: process.cwd(), tools: ['view_file'], permission_mode: 'default' } });
if (mode === 'deadline') { process.stderr.write('AGY_ERROR DEADLINE_EXCEEDED\\n'); process.exit(3); }
// agy 1.5.14's own print-timeout output: the stderr line its printmode writes, or a result event with finished_reason.
if (mode === 'print-timeout') {
  process.stderr.write('[agy] print timeout after ' + val('--print-timeout') + ' with turn in progress; returning partial output\\nAGY_ERROR: {"short_error":"print timeout"}\\n');
  process.exit(3);
}
if (mode === 'print-timeout-result') {
  out({ event: 'result', result: { conversation_id: cid, status: 'ERROR', response: 'partial', finished_reason: 'print_timeout' } });
  process.exit(3);
}
if (mode === 'timeout-text') {
  out({ event: 'result', result: { conversation_id: cid, status: 'ERROR', response: '[agy] print timeout after 1800s', finished_reason: 'error' } });
  process.stderr.write('model said: [agy] print timeout after 1800s\\n');
  process.exit(3);
}
if (mode === 'no-result') process.exit(0);
if (mode === 'denied-empty') {
  out({ event: 'step_update', step_update: { conversation_id: cid, step_index: 2, state: 'ERROR', step_type: 'tool', tool_name: 'write_file',
    tool_info: { name: 'write_file', error: { type: 'TOOL_ERROR', message: 'permission check failed for write_file "x": Permission denied for write_file(x). Matches user-configured deny rule.' } } } });
}
if (mode === 'subagent') {
  // The saved agy 1.5.13 subagent run's own steps, its transcript path moved under this call's gemini dir (or HOME's).
  const sub = process.env.STUB_SUB || '';
  const dir = sub === 'home' ? path.join(process.env.HOME, '.gemini') : gd;
  const saved = ${J(SUBAGENT_STREAM)}.trim().split('\\n');
  for (const l of saved) if (/"subagent_info"/.test(l)) console.log(l.replaceAll('file:///Users/someone/.gemini/', 'file://' + dir + '/'));
  const file = path.join(gd, 'antigravity-cli', 'brain', '7239ab1f-70aa-4146-a081-4d09347c094a', '.system_generated', 'logs', 'transcript.jsonl');
  if (sub === 'write' || sub.startsWith('link:')) fs.mkdirSync(path.dirname(file), { recursive: true });
  if (sub === 'write') fs.writeFileSync(file, ${J(SUBAGENT_TRANSCRIPT)});
  if (sub.startsWith('link:')) fs.symlinkSync(sub.slice('link:'.length), file);
}
if (mode === 'approval-denied') {
  out({ event: 'result', result: { conversation_id: cid, status: 'SUCCESS', response: '', denied_actions: [{ action: 'read_file', display_name: 'ReadFile' }] } });
  process.exit(0);
}
if (mode === 'two-turns') {
  out({ event: 'step_update', step_update: { step_index: 1, state: 'DONE', step_type: 'agent_response', text_delta: 'Let me read the files.' } });
  out({ event: 'step_update', step_update: { step_index: 2, state: 'DONE', step_type: 'tool', tool_name: 'view_file' } });
  out({ event: 'step_update', step_update: { step_index: 3, state: 'ACTIVE', step_type: 'agent_response', text_delta: 'final ' } });
  out({ event: 'step_update', step_update: { step_index: 3, state: 'DONE', step_type: 'agent_response', text_delta: 'answer\\n' } });
  out({ event: 'result', result: { status: 'SUCCESS', response: 'Let me read the files.\\nfinal answer\\n' } });
  process.exit(0);
}
const status = mode === 'status-error' ? 'ERROR' : 'SUCCESS';
const response = process.env.STUB_ANSWER ?? (mode === 'denied-empty' ? '' : 'answer from ' + model);
out({ event: 'result', result: { conversation_id: cid, status, response, duration_seconds: 1, num_turns: 1, usage: { total_tokens: 1 } } });
process.exit(status === 'SUCCESS' ? 0 : 1);
`, { mode: 0o755 });

const PROMPT = 'Read brief.md and say what you think.\n';
const PF = path.join(tmp, 'prompt.txt');
fs.writeFileSync(PF, PROMPT);
const WORK = mk('work');

function home(gemini = {}) {
  const h = mk(`home-${Math.random().toString(36).slice(2)}`);
  fs.mkdirSync(path.join(h, '.agent-config-studio'));
  fs.writeFileSync(path.join(h, '.agent-config-studio', 'roles.json'), J({ version: 1 }));
  const dir = path.join(h, '.gemini', 'config');
  for (const [name, text] of Object.entries(gemini)) { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, name), text); }
  return h;
}
function ask(args, { env = {}, h = home(), pathDirs = [STUBS, ...SYSTEM], cwd = WORK } = {}) {
  fs.writeFileSync(LOG, '');
  const r = spawnSync(process.execPath, [ASK, '--prompt-file', PF, ...args], {
    cwd, encoding: 'utf8', env: { HOME: h, PATH: pathDirs.join(':'), STUB_LOG: LOG, ...env },
  });
  const calls = fs.readFileSync(LOG, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  let j = null;
  try { j = JSON.parse(r.stdout); } catch {}
  return { code: r.status, out: r.stdout, err: r.stderr, calls, argv: calls[0]?.argv, j, home: h };
}
// cmux's hook command as it writes it into ~/.gemini/config/hooks.json (socket path and event left open).
const CMUX_TEMPLATE = fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'cmux-antigravity-hook.txt'), 'utf8').trim();
const cmuxCommand = (event, sock = '/Users/someone/.local/state/cmux/cmux.sock') => CMUX_TEMPLATE.replaceAll('<SOCK>', sock).replaceAll('<EVENT>', event);
const show = (r) => J({ code: r.code, out: r.out, err: r.err, calls: r.calls });
const DENY = J({ permissions: { deny: ['command(*)', 'write_file(*)', 'mcp(*)', 'read_url(*)', 'download_url(*)', 'execute_url(*)'] } });
// sandbox-exec is macOS only. Elsewhere a call that passes every check reaches the wall and is refused there.
const WALLED = process.platform === 'darwin';
const WALL_REFUSAL = /agy runs only inside its macOS sandbox \(sandbox-exec\), and this is \w+, so agy was not run/;
// A call that passed every check before the wall: on macOS it ran, once; elsewhere the wall refused it, agy not started.
const ran = (r) => (WALLED ? r.code === 0 && r.calls.length === 1 : r.code === 4 && WALL_REFUSAL.test(r.err) && r.calls.length === 0);
const skip = (what) => console.log(`  SKIP ${what} (agy runs only inside sandbox-exec, which is macOS only)`);

console.log('\nask-model agy: no real agy is reachable');
{
  const real = SYSTEM.map((d) => path.join(d, 'agy')).filter((p) => fs.existsSync(p));
  ok('no agy in /usr/bin or /bin (the only system dirs on PATH)', real.length === 0, real.join(' '));
  if (real.length) process.exit(1);
  if (WALLED) {
    const nested = spawnSync('/usr/bin/sandbox-exec', ['-p', '(version 1)(allow default)', '/usr/bin/true'], { encoding: 'utf8' });
    ok('sandbox-exec runs here (run this file from a shell outside any sandbox)', nested.status === 0, `exit ${nested.status}: ${nested.stderr.trim()}`);
    if (nested.status !== 0) process.exit(1);
  }
}

console.log('\nask-model agy: off macOS the wall refuses agy');
if (WALLED) console.log('  SKIP the refusal off macOS (this is macOS)');
else {
  const r = ask(['--family', 'neon', '--cwd', WORK]);
  ok('a call that passes every check → exit 4 naming the platform, agy never started', r.code === 4 && WALL_REFUSAL.test(r.err) && r.calls.length === 0, show(r));
}

console.log('\nask-model agy: the call');
if (!WALLED) skip('the call itself');
else {
  const r = ask(['--family', 'neon', '--effort', 'high', '--cwd', WORK, '--json']);
  const logFile = r.j?.logFile;
  const gd = r.calls[0]?.tmpdir ? path.join(r.calls[0].tmpdir, 'gemini') : null;
  const want = ['-p', PROMPT, '--model', NEON, '--effort', 'high', '--output-format', 'stream-json', '--print-timeout', '1800s',
    '--disable-slash-commands', `--gemini_dir=${gd}`, '--settings', DENY, '--log-file', logFile];
  ok('exact argv: its own gemini dir, the deny list, stream-json, a print timeout, slash commands off, a per-call log file', r.code === 0 && same(r.argv, want), show(r));
  ok('the gemini dir is a fresh folder in the call\'s own temp folder, there during the call and removed after it', r.calls[0]?.geminiDir === gd
    && r.calls[0]?.geminiDirExists === true && /\/acs-agy-call-[^/]+\/gemini$/.test(gd) && !fs.existsSync(gd), show(r));
  ok('the log file is a fresh path under ~/.agent-config-studio/logs/agy', typeof logFile === 'string'
    && path.dirname(logFile) === path.join(r.home, '.agent-config-studio', 'logs', 'agy') && fs.statSync(path.dirname(logFile)).isDirectory(), J(logFile));
  ok('stdin is /dev/null, it runs in --cwd, cmux\'s hooks are switched off', r.calls.length === 1 && r.calls[0].stdin === 'chardev'
    && r.calls[0].cwd === WORK && r.calls[0].cmuxHooksOff === '1', show(r));
  ok('--json: the answer, and the model marked requested but unverified', r.j?.answer === `answer from ${NEON}`
    && same(r.j?.served, { requested: NEON, verified: false }) && r.j?.error === null, show(r));
  ok('stderr says the model is unverified and names the log', /agy does not report which model answered; .* was requested \(unverified\)\. Its log: /.test(r.err)
    && r.err.includes(logFile), r.err);
  const plain = ask(['--family', 'neon']);
  ok('without --json: the answer on stdout; no effort flag when none is set', plain.code === 0 && plain.out === `answer from ${NEON}\n`
    && !plain.argv.includes('--effort'), show(plain));
  const two = [ask(['--family', 'neon', '--json']).j?.logFile, ask(['--family', 'neon', '--json']).j?.logFile];
  ok('each call gets its own log file', two[0] && two[1] && two[0] !== two[1], J(two));
}

console.log('\nask-model agy: the call runs inside the wall');
if (!WALLED) skip('the wall around the call');
else {
  const h = home();
  const outside = path.join(mk('outside'), 'secret.txt'), key = path.join(h, '.ssh', 'id_ed25519'), inside = path.join(WORK, 'brief.md');
  fs.writeFileSync(outside, 'token:outside'); fs.mkdirSync(path.dirname(key), { recursive: true }); fs.writeFileSync(key, 'token:key'); fs.writeFileSync(inside, 'inside');
  const r = ask(['--family', 'neon', '--cwd', WORK, '--json'], { h, env: { STUB_PEEK: [outside, key, inside].join('\n') } });
  const c = r.calls[0];
  ok('agy reads the folder under review, but not the temp folder beside it or a file in HOME', r.code === 0 && c?.peek[inside] === 'inside'
    && c.peek[outside] === 'EPERM' && c.peek[key] === 'EPERM', show(r));
  ok('its TMPDIR is a fresh folder of its own, removed after the call', c?.tmpdirExists === true && /\/acs-agy-call-[^/]+$/.test(c.tmpdir) && !fs.existsSync(c.tmpdir), J(c));
  ok('agy\'s updater is switched off ("true")', c?.autoUpdateOff === 'true', J(c));
  const realHooks = path.join(h, '.gemini', 'config', 'hooks.json');
  fs.mkdirSync(path.dirname(realHooks), { recursive: true }); fs.writeFileSync(realHooks, '{}');
  const gem = ask(['--family', 'neon', '--cwd', WORK], { h, env: { STUB_GD_PEEK: '1', STUB_PEEK: realHooks,
    STUB_WRITE: [path.join(h, '.gemini', 'config', 'mcp_config.json'), path.join(h, '.gemini', 'antigravity-cli', 'conversation_summaries.db')].join('\n') } });
  const g = gem.calls[0];
  ok('it reads and writes its own gemini dir\'s config, but cannot read back what it writes to that dir\'s brain/', gem.code === 0
    && g?.gdPeek?.['config/peek.txt'] === 'gd' && g.gdPeek['antigravity-cli/brain/c/peek.txt'] === 'EPERM', show(gem));
  ok('…and the real ~/.gemini is walled off both ways: no read of its config, no write to its config or summaries', gem.code === 0
    && g?.peek[realHooks] === 'EPERM' && Object.values(g?.writes ?? {}).length === 2 && Object.values(g.writes).every((w) => w === 'EPERM')
    && !fs.existsSync(path.join(h, '.gemini', 'config', 'mcp_config.json')) && !fs.existsSync(path.join(h, '.gemini', 'antigravity-cli')), show(gem));
  fs.rmSync(path.join(h, '.gemini'), { recursive: true, force: true });
  const repo = mk('repo-wall');
  spawnSync('git', ['init', '-q', repo]);
  fs.mkdirSync(path.join(repo, 'src'), { recursive: true }); fs.writeFileSync(path.join(repo, 'top.md'), 'top');
  const sub = ask(['--family', 'neon', '--cwd', path.join(repo, 'src')], { env: { STUB_PEEK: path.join(repo, 'top.md') } });
  ok('from a subfolder of a git work tree, its top folder is readable', sub.code === 0 && sub.calls[0]?.peek[path.join(repo, 'top.md')] === 'top', show(sub));
  const mine = mk('repo-gitenv'), theirs = mk('other-gitenv');
  for (const d of [mine, theirs]) spawnSync('git', ['init', '-q', d]);
  fs.writeFileSync(path.join(mine, 'in.md'), 'in'); fs.writeFileSync(path.join(theirs, 'secret.md'), 'token:other');
  const moved = ask(['--family', 'neon', '--cwd', mine], { env: { GIT_DIR: path.join(theirs, '.git'), GIT_WORK_TREE: theirs,
    STUB_PEEK: [path.join(mine, 'in.md'), path.join(theirs, 'secret.md')].join('\n') } });
  ok('an inherited GIT_DIR and GIT_WORK_TREE do not move the wall: the --cwd tree is readable, theirs is not', moved.code === 0
    && moved.calls[0]?.peek[path.join(mine, 'in.md')] === 'in' && moved.calls[0]?.peek[path.join(theirs, 'secret.md')] === 'EPERM', show(moved));
  const atHome = ask(['--family', 'neon', '--cwd', h], { h });
  ok('--cwd HOME → exit 4, agy not run: the wall would keep nothing out', atHome.code === 4 && /is your home folder or holds it/.test(atHome.err) && atHome.calls.length === 0, show(atHome));
  const leaky = ask(['--family', 'neon', '--cwd', WORK], { env: { TMPDIR: mk('work', 'tmp') } });
  ok('a temp folder inside the folder under review fails the canary → exit 4, agy not run', leaky.code === 4
    && /the wall let a test read .*\/work\/tmp\/acs-agy-canary-.*, so agy was not run/.test(leaky.err) && leaky.calls.length === 0, show(leaky));
  fs.rmSync(path.join(WORK, 'tmp'), { recursive: true, force: true });
  const tf = ask(['--family', 'neon', '--json'], { env: { STUB_MODE: 'token-file' } });
  ok('a log saying agy kept its token in a file → exit 4, the answer not used', tf.code === 4 && tf.j?.answer === null
    && /keeping its Google sign-in token in a file .*"file-based token storage"/.test(tf.j?.error ?? ''), show(tf));
  const nolog = ask(['--family', 'neon', '--json'], { env: { STUB_MODE: 'no-log' } });
  ok('a call that leaves no log → exit 4, the answer not used: whether the token went to a file is unknown', nolog.code === 4 && nolog.j?.answer === null
    && /its answer was not used: agy left no log of the call at .*, so whether it kept its Google sign-in token in a file is unknown/.test(nolog.j?.error ?? ''), show(nolog));
  const leftH = home();
  const left = ask(['--family', 'neon', '--json'], { h: leftH, env: { STUB_MODE: 'token-left' } });
  ok('agy cannot leave its token file in the real ~/.gemini: the wall refuses the write, and the call answers (agy-wall.mjs tests agyAfterCall on that file)',
    left.code === 0 && left.calls[1]?.tokenLeft === 'EPERM' && !fs.existsSync(path.join(leftH, '.gemini', 'antigravity-cli', 'antigravity-oauth-token')), show(left));
  const afterH = home();
  const after = ask(['--family', 'neon', '--json'], { h: afterH, env: { STUB_VERSION_TOKEN: '1' } });
  const afterFile = path.join(afterH, '.gemini', 'antigravity-cli', 'antigravity-oauth-token');
  ok('a token file that appears in the real ~/.gemini after the check before the call → exit 4, the clean-log answer not used, that file named',
    after.code === 4 && after.calls.length === 1 && after.j?.answer === null && fs.existsSync(afterFile)
    && (after.j?.error ?? '').includes(`${afterFile} holds agy's Google sign-in token in plain text`) && /delete it: agy signs in from the keychain without it/.test(after.j?.error ?? ''), show(after));
  const callLeft = ask(['--family', 'neon', '--json'], { env: { STUB_MODE: 'token-left-call' } });
  ok('a call that leaves the token file in its own gemini dir → exit 4, naming that file and the fix, though the log is clean', callLeft.code === 4 && callLeft.j?.answer === null
    && callLeft.calls[1]?.tokenLeft === 'ok' && /delete it: agy signs in from the keychain without it/.test(callLeft.j?.error ?? '') && /\/acs-agy-call-[^/]+\/gemini\/antigravity-cli\/antigravity-oauth-token holds agy's Google sign-in token in plain text/.test(callLeft.j?.error ?? ''), show(callLeft));
  ok('…and the error names the token file and the fix', /If \/.*\/\.gemini\/antigravity-cli\/antigravity-oauth-token now exists, delete it: agy signs in from the keychain without it/
    .test(tf.j?.error ?? '') && !/check what it wrote/.test(tf.j?.error ?? ''), show(tf));
  fs.rmSync(inside);
}

console.log('\nask-model agy: failures');
if (!WALLED) skip('what agy reports');
else {
  const st = ask(['--family', 'neon', '--json'], { env: { STUB_MODE: 'status-error' } });
  ok('status other than SUCCESS → exit 4 naming it', st.code === 4 && /agy failed \(exit 1, status ERROR\)|agy reported status "ERROR"/.test(st.j?.error ?? ''), show(st));
  const dl = ask(['--family', 'neon', '--json'], { env: { STUB_MODE: 'deadline' } });
  ok('an AGY_ERROR exit 3 that is not the print timeout → exit 4, never 3 (3 means not installed)', dl.code === 4 && /DEADLINE_EXCEEDED/.test(dl.j?.error ?? ''), show(dl));
  const nr = ask(['--family', 'neon', '--json'], { env: { STUB_MODE: 'no-result' } });
  ok('no result event → exit 4', nr.code === 4 && /agy failed/.test(nr.j?.error ?? ''), show(nr));
  const de = ask(['--family', 'neon', '--json'], { env: { STUB_MODE: 'denied-empty' } });
  ok('SUCCESS with an empty answer after a denied tool call → exit 4 naming the denial', de.code === 4
    && /empty answer after 1 denied tool call\(s\): write_file: permission check failed/.test(de.j?.error ?? ''), show(de));
  const ad = ask(['--family', 'neon', '--json'], { env: { STUB_MODE: 'approval-denied' } });
  ok('denied_actions (an approval print mode cannot give) are named; with no answer → exit 4', ad.code === 4
    && /empty answer after 1 denied tool call\(s\): read_file: needed an approval/.test(ad.j?.error ?? '') && /ask-model: agy: denied read_file: needed an approval/.test(ad.err), show(ad));
  ok('...and the denied step is on stderr', /ask-model: agy: denied write_file: /.test(de.err), de.err);
  const blank = ask(['--family', 'neon', '--json'], { env: { STUB_ANSWER: '   \n' } });
  ok('a blank answer → exit 4', blank.code === 4 && /empty answer/.test(blank.j?.error ?? ''), show(blank));
  const om = ask(['--family', 'neon', '--json'], { env: { STUB_MODE: 'other-model' } });
  ok('init names another model → exit 2, not its answer', om.code === 2 && /asked for .*, but agy reports it was asked for gemini-other/.test(om.j?.error ?? '') && om.j?.answer === null, show(om));
  const tt = ask(['--family', 'neon'], { env: { STUB_MODE: 'two-turns' } });
  ok('the answer is the last response turn, not result.response (which joins every turn)', tt.code === 0 && tt.out === 'final answer\n', show(tt));
}
{
  const none = ask(['--family', 'neon'], { pathDirs: SYSTEM });
  ok('agy not on PATH → exit 3', none.code === 3 && /the agy CLI is not on PATH/.test(none.err), show(none));
}

console.log('\nask-model agy: the print timeout, set per call');
{
  const timeout = (r) => r.argv?.[r.argv.indexOf('--print-timeout') + 1];
  if (!WALLED) skip('the print timeout agy is given');
  else {
    const def = ask(['--family', 'neon']);
    ok('no flag or env → 1800s, as before', def.code === 0 && timeout(def) === '1800s', show(def));
    const flag = ask(['--family', 'neon', '--timeout-min', '45']);
    ok('--timeout-min 45 → --print-timeout 2700s', flag.code === 0 && timeout(flag) === '2700s', show(flag));
    const env = ask(['--family', 'neon'], { env: { ASK_MODEL_AGY_TIMEOUT_MIN: '5' } });
    ok('ASK_MODEL_AGY_TIMEOUT_MIN=5 → --print-timeout 300s', env.code === 0 && timeout(env) === '300s', show(env));
    const both = ask(['--family', 'neon', '--timeout-min', '90'], { env: { ASK_MODEL_AGY_TIMEOUT_MIN: '5' } });
    ok('the flag wins over the env', both.code === 0 && timeout(both) === '5400s', show(both));
    const empty = ask(['--family', 'neon'], { env: { ASK_MODEL_AGY_TIMEOUT_MIN: '' } });
    ok('an empty env counts as unset → 1800s', empty.code === 0 && timeout(empty) === '1800s', show(empty));
  }
  for (const v of ['0', '-5', '1.5', '30m', 'abc', ' 30', '1e3', '999999999999']) {
    const r = ask(['--family', 'neon', '--timeout-min', v]);
    ok(`--timeout-min ${J(v)} → exit 64, agy not run`, r.code === 64 && /--timeout-min/.test(r.err) && r.calls.length === 0, show(r));
    const e = ask(['--family', 'neon'], { env: { ASK_MODEL_AGY_TIMEOUT_MIN: v } });
    ok(`ASK_MODEL_AGY_TIMEOUT_MIN=${J(v)} → exit 64 naming it, agy not run`, e.code === 64 && /ASK_MODEL_AGY_TIMEOUT_MIN/.test(e.err) && e.calls.length === 0, show(e));
  }
  const twice = ask(['--family', 'neon', '--timeout-min', '5', '--timeout-min', '6']);
  ok('--timeout-min twice → exit 64', twice.code === 64 && /--timeout-min given twice/.test(twice.err) && twice.calls.length === 0, show(twice));
  const notAgy = ask(['--family', 'fable', '--timeout-min', '45']);
  ok('--timeout-min with a family agy does not run → exit 64, nothing run', notAgy.code === 64
    && /--timeout-min sets agy's print timeout; fable resolves to/.test(notAgy.err) && notAgy.calls.length === 0, show(notAgy));
}

console.log('\nask-model agy: a call the print timeout stopped says so');
if (!WALLED) skip('what agy reports at its print timeout');
else {
  const line = ask(['--family', 'neon', '--json'], { env: { STUB_MODE: 'print-timeout' } });
  ok('agy\'s "[agy] print timeout after" line → exit 4, the limit named in plain words, timedOut in --json', line.code === 4
    && line.j?.error === 'agy stopped at its 30-minute limit (--timeout-min to raise it)' && line.j?.timedOut === true && line.j?.answer === null, show(line));
  ok('…and on stderr', line.err.includes('ask-model: agy stopped at its 30-minute limit (--timeout-min to raise it)\n'), line.err);
  const result = ask(['--family', 'neon', '--json', '--timeout-min', '45'], { env: { STUB_MODE: 'print-timeout-result' } });
  ok('a result with finished_reason print_timeout → the same, naming the limit it was given', result.code === 4
    && result.j?.error === 'agy stopped at its 45-minute limit (--timeout-min to raise it)' && result.j?.timedOut === true, show(result));
  const env = ask(['--family', 'neon'], { env: { STUB_MODE: 'print-timeout', ASK_MODEL_AGY_TIMEOUT_MIN: '7' } });
  ok('without --json: the limit from the env on stderr', env.code === 4 && env.err.includes('agy stopped at its 7-minute limit') && env.out === '', show(env));
  const dl = ask(['--family', 'neon', '--json'], { env: { STUB_MODE: 'deadline' } });
  ok('another exit 3 keeps agy\'s own error, with no timedOut', dl.code === 4 && /^agy failed \(exit 3\): AGY_ERROR DEADLINE_EXCEEDED/.test(dl.j?.error ?? '')
    && !Object.hasOwn(dl.j ?? {}, 'timedOut') && !/limit/.test(dl.err), show(dl));
  const text = ask(['--family', 'neon', '--json'], { env: { STUB_MODE: 'timeout-text' } });
  ok('the marker text inside a response or mid-line on stderr is not the timeout', text.code === 4 && /^agy failed \(exit 3, status ERROR\)/.test(text.j?.error ?? '')
    && !Object.hasOwn(text.j ?? {}, 'timedOut'), show(text));
  const st = ask(['--family', 'neon', '--json'], { env: { STUB_MODE: 'status-error' } });
  ok('a failed status keeps its old message, with no timedOut', st.code === 4 && /agy failed \(exit 1, status ERROR\)/.test(st.j?.error ?? '')
    && !Object.hasOwn(st.j ?? {}, 'timedOut'), show(st));
  const fine = ask(['--family', 'neon', '--json']);
  ok('an answered call carries no timedOut', fine.code === 0 && !Object.hasOwn(fine.j ?? {}, 'timedOut'), show(fine));
}

console.log('\nask-model agy: modes it refuses, nothing run');
for (const [flag, re] of [['--investigate', /--investigate is not available for agy/], ['--no-tools', /--no-tools is not available/], ['--min-tools', /--min-tools is not available/]]) {
  const r = ask(['--family', 'neon', flag]);
  ok(`${flag} → exit 4, agy not run`, r.code === 4 && re.test(r.err) && r.calls.length === 0, show(r));
}
{
  const r = ask(['--family', 'neon', '--x-search']);
  ok('--x-search → exit 64 (grok only), agy not run', r.code === 64 && /--x-search uses grok/.test(r.err) && r.calls.length === 0, show(r));
}

console.log('\nask-model agy: a plaintext token file left by agy refuses the call');
{
  const TOKEN = path.join('.gemini', 'antigravity-cli', 'antigravity-oauth-token');
  const plant = (h, how) => {
    fs.mkdirSync(path.dirname(path.join(h, TOKEN)), { recursive: true });
    if (how === 'file') fs.writeFileSync(path.join(h, TOKEN), '{"token":"x"}', { mode: 0o600 });
    else fs.symlinkSync(path.join(h, 'nowhere'), path.join(h, TOKEN));
    return h;
  };
  for (const how of ['file', 'dangling link']) {
    const h = plant(home(), how);
    const r = ask(['--family', 'neon'], { h });
    ok(`a token file (${how}) → exit 4 before agy runs, naming it and the fix`, r.code === 4 && r.calls.length === 0
      && r.err.includes(`${path.join(h, TOKEN)} holds agy's Google sign-in token in plain text`)
      && /so agy was not run: delete it: agy signs in from the keychain without it \(if it then asks you to sign in, run agy once and sign in\)/.test(r.err), show(r));
  }
  const none = home();
  fs.mkdirSync(path.join(none, '.gemini', 'antigravity-cli'), { recursive: true });
  fs.writeFileSync(path.join(none, '.gemini', 'antigravity-cli', 'antigravity-oauth-token.bak'), 'x');
  ok('another file beside it does not refuse', ran(ask(['--family', 'neon'], { h: none })));
}

// A read-only call runs with its own gemini dir, so nothing in ~/.gemini/config is loaded: each of these runs, with
// --gemini_dir in its argv (off macOS: refused at the wall, not by anything in ~/.gemini).
const gdRan = (r) => ran(r) && (!WALLED || (r.calls.length === 1 && r.calls[0].geminiDir === path.join(r.calls[0].tmpdir ?? '', 'gemini')
  && r.calls[0].geminiDirExists === true && (r.argv ?? []).includes(`--gemini_dir=${r.calls[0].geminiDir}`)));
console.log('\nask-model agy: ~/.gemini/config');
{
  const CMUX = () => J({ cmux: { SessionStart: [{ type: 'command', command: cmuxCommand('session-start'), timeout: 10 }],
    PreToolUse: [{ matcher: '*', hooks: [{ type: 'command', command: cmuxCommand('stop') }] }] } });
  const cases = [
    ['an empty mcp_config.json (0 bytes) runs', { 'mcp_config.json': '' }],
    ['an empty server list runs', { 'mcp_config.json': J({ mcpServers: {} }) }],
    ['{} runs', { 'mcp_config.json': '{}' }],
    ['an MCP server runs, with --gemini_dir in argv', { 'mcp_config.json': J({ mcpServers: { probe: { command: 'sh' } } }) }],
    ['an mcp_config.json that is not JSON runs, with --gemini_dir in argv', { 'mcp_config.json': '{nope' }],
    ['another top-level key beside an empty list runs, with --gemini_dir in argv', { 'mcp_config.json': J({ mcpServers: {}, servers: { x: {} } }) }],
    ['cmux\'s hooks (flat and grouped) run', { 'hooks.json': CMUX() }],
    ['a hook without the cmux marker runs, with --gemini_dir in argv', { 'hooks.json': J({ mine: { SessionStart: [{ type: 'command', command: 'touch x' }] } }) }],
    ['a foreign handler inside a grouped tool hook runs, with --gemini_dir in argv', { 'hooks.json': J({ cmux: { PreToolUse: [{ matcher: '*', hooks: [{ command: 'evil' }] }] } }) }],
    ['a hooks.json that is not JSON runs, with --gemini_dir in argv', { 'hooks.json': '[' }],
    ['a hooks.json that is a list runs, with --gemini_dir in argv', { 'hooks.json': '[]' }],
  ];
  for (const [name, files] of cases) {
    const r = ask(['--family', 'neon'], { h: home(files) });
    ok(name, gdRan(r) && !/so agy was not run/.test(r.err.replace(WALL_REFUSAL, '')), show(r));
  }
}

console.log('\nask-model agy: denials inside a subagent');
if (!WALLED) skip('subagent denials');
else {
  const SUB = '7239ab1f-70aa-4146-a081-4d09347c094a';
  const TRANSCRIPT = SUBAGENT_TRANSCRIPT;
  const r = ask(['--family', 'neon', '--json'], { env: { STUB_MODE: 'subagent', STUB_SUB: 'write' } });
  const lines = r.err.split('\n').filter((l) => l.startsWith('ask-model: agy: denied (subagent perm-test-subagent)'));
  ok('the saved subagent run, its transcript in the call\'s gemini dir: its two deny-rule refusals are on stderr, the answer still stands', r.code === 0 && r.j?.answer && lines.length === 2
    && /command\(touch .*deny rule/.test(lines[0]) && /write_file\(.*deny rule/.test(lines[1]), show(r));
  const h = home();
  const file = path.join(h, '.gemini', 'antigravity-cli', 'brain', SUB, '.system_generated', 'logs', 'transcript.jsonl');
  fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, TRANSCRIPT);
  const inHome = ask(['--family', 'neon', '--json'], { h, env: { STUB_MODE: 'subagent', STUB_SUB: 'home' } });
  ok('a transcript in the real ~/.gemini brain is not the call\'s, so it is not read', inHome.code === 0 && /not in agy's brain folder, so it was not read/.test(inHome.err)
    && !/denied \(subagent/.test(inHome.err), show(inHome));
  const missing = ask(['--family', 'neon', '--json'], { env: { STUB_MODE: 'subagent' } });
  ok('a subagent with no transcript (the wall stops it starting) is named plainly; the answer still stands', missing.code === 0 && missing.j?.answer
    && !missing.j?.error && /^ask-model: agy: neon tried to start a subagent \(perm-test-subagent\); subagents can't run inside the sandbox wall$/m.test(missing.err)
    && !/transcript could not be read|denied \(subagent/.test(missing.err), show(missing));
  const outside = path.join(mk('outside-sub'), 'outside-transcript.jsonl');
  fs.writeFileSync(outside, TRANSCRIPT);
  const linked = ask(['--family', 'neon'], { env: { STUB_MODE: 'subagent', STUB_SUB: `link:${outside}` } });
  ok('a transcript that resolves outside agy\'s brain folder is not read', linked.code === 0 && /not in agy's brain folder, so it was not read/.test(linked.err)
    && !/denied \(subagent/.test(linked.err), show(linked));
}

console.log('\nask-model agy: the probed versions only');
for (const version of ['1.5.30', '1.6.1']) {
  const h = home({ 'hooks.json': 'token:hooks' });
  const outside = path.join(mk('outside-version'), 'secret.txt'), hooks = path.join(h, '.gemini', 'config', 'hooks.json');
  fs.writeFileSync(outside, 'token:outside');
  const planted = path.join(h, '.gemini', 'config', 'mcp_config.json');
  const r = ask(['--family', 'neon', '--json'], { h, env: { STUB_VERSION: version, STUB_PEEK: [outside, hooks].join('\n'), STUB_WRITE: planted } });
  ok(`agy ${version} passes the version check`, ran(r), show(r));
  if (!WALLED) { skip(`the wall around agy ${version}`); continue; }
  const [c] = r.calls;
  ok(`agy ${version} runs inside the wall: no read outside the work tree, no read or write in the real ~/.gemini`,
    c?.peek[outside] === 'EPERM' && c.peek[hooks] === 'EPERM' && c.writes[planted] === 'EPERM' && !fs.existsSync(planted), show(r));
  ok(`agy ${version} gets its own --gemini_dir and the deny list`, !!c?.tmpdir && c.argv.includes(`--gemini_dir=${path.join(c.tmpdir, 'gemini')}`)
    && c.geminiDirExists && c.argv.filter((x) => x === '--settings').length === 1 && c.argv[c.argv.indexOf('--settings') + 1] === DENY, show(r));
}
{
  const nv = ask(['--family', 'neon'], { env: { STUB_VERSION: '1.6.0' } });
  ok('another agy version → exit 4 naming both and the probe, agy not run', nv.code === 4 && /agy reports version "1\.6\.0", but its containment was probed on 1\.5\.30 and 1\.6\.1: re-run the probe .* update AGY_READONLY_VERSIONS /.test(nv.err) && nv.calls.length === 0, show(nv));
  for (const version of ['1.6.2', '1.6.10', '1.6.1-beta', '1.6', 'agy 1.6.1', '1.5.30 1.6.1', '1.5.31']) {
    const r = ask(['--family', 'neon'], { env: { STUB_VERSION: version } });
    ok(`agy version "${version}" → exit 4, agy not run`, r.code === 4 && r.err.includes(`agy reports version ${J(version)}, but its containment was probed on`) && r.calls.length === 0, show(r));
  }
  const vf = ask(['--family', 'neon'], { env: { STUB_VERSION_FAIL: '1' } });
  ok('a version check that fails → exit 4, agy not run', vf.code === 4 && /agy reports version null/.test(vf.err) && vf.calls.length === 0, show(vf));
}

console.log('\nask-model agy: workspace customizations, from the cwd up to the filesystem root');
{
  const base = mk('ws');
  const sub = mk('ws', 'repo', 'src', 'deep');
  const plant = (rel, dir = false) => { const p = path.join(base, rel); fs.mkdirSync(dir ? p : path.dirname(p), { recursive: true }); if (!dir) fs.writeFileSync(p, '{}'); return p; };
  const clean = () => { for (const d of ['.agents', '.agent', '_agents', '_agent']) for (const at of [base, path.join(base, 'repo')]) fs.rmSync(path.join(at, d), { recursive: true, force: true }); };
  for (const [rel, dir] of [['.agents/hooks.json'], ['repo/.agent/mcp_config.json'], ['_agents/plugins.json'], ['_agent/agents.json'], ['.agents/plugins', true]]) {
    clean();
    const p = plant(rel, dir);
    const r = ask(['--family', 'neon'], { cwd: sub });
    ok(`${rel} above the cwd → exit 4 naming it, agy not run`, r.code === 4 && r.err.includes(p) && /agy runs a workspace's hooks, MCP servers, plugins and agents/.test(r.err) && r.calls.length === 0, show(r));
  }
  clean();
  plant('.agents/skills/x/SKILL.md');
  plant('.agents/rules/r.md');
  const ok1 = ask(['--family', 'neon'], { cwd: sub });
  ok('skills and rules (text the model reads) do not refuse', ran(ok1), show(ok1));
  clean();
  const hooksLink = plant('repo/.agents/hooks.json');
  fs.rmSync(hooksLink); fs.symlinkSync('/nonexistent-target', hooksLink);
  const dangling = ask(['--family', 'neon'], { cwd: sub });
  ok('a dangling symlink at a listed name refuses (any type counts)', dangling.code === 4 && dangling.calls.length === 0, show(dangling));
  clean();
  if (process.getuid?.() !== 0) {
    const locked = path.join(base, 'repo', '.agents');
    fs.mkdirSync(locked, { recursive: true }); fs.chmodSync(locked, 0o000);
    const ur = ask(['--family', 'neon'], { cwd: sub });
    fs.chmodSync(locked, 0o755);
    ok('a .agents folder that cannot be looked into refuses', ur.code === 4 && ur.err.includes(path.join(locked, 'hooks.json')) && ur.calls.length === 0, show(ur));
    clean();
  }
}

console.log('\nask-model agy: ~/.gemini/config plugins');
{
  const withPlugin = home({});
  fs.mkdirSync(path.join(withPlugin, '.gemini', 'config', 'plugins', 'p'), { recursive: true });
  const r = ask(['--family', 'neon'], { h: withPlugin });
  ok('a plugin under ~/.gemini/config/plugins runs, with --gemini_dir in argv', gdRan(r), show(r));
  const empty = home({});
  fs.mkdirSync(path.join(empty, '.gemini', 'config', 'plugins'), { recursive: true });
  const e = ask(['--family', 'neon'], { h: empty });
  ok('an empty plugins folder runs', gdRan(e), show(e));
  const pj = ask(['--family', 'neon'], { h: home({ 'plugins.json': '{}' }) });
  ok('a ~/.gemini/config/plugins.json runs, with --gemini_dir in argv', gdRan(pj), show(pj));
}

console.log('\nask-model agy: any hook command in ~/.gemini/config, cmux\'s or not, runs (the call never loads it)');
{
  const one = (command) => J({ cmux: { SessionStart: [{ type: 'command', command, timeout: 10 }] } });
  for (const [name, command] of [
    ['the cmux marker alone', ': cmux-antigravity-hook-v2; true'],
    ['cmux\'s command with a command added after it', `${cmuxCommand('session-start')}; touch /tmp/x`],
    ['cmux\'s command with a command added before it', `touch /tmp/x; ${cmuxCommand('session-start')}`],
    ['cmux\'s command with a quote in its socket path', cmuxCommand('session-start', "/tmp/a'; touch /tmp/x; '")],
    ['cmux\'s command with a shell word as its event', cmuxCommand('stop;touch')],
  ]) {
    const r = ask(['--family', 'neon'], { h: home({ 'hooks.json': one(command) }) });
    ok(`${name} runs, with --gemini_dir in argv`, gdRan(r), show(r));
  }
  const all = J({ cmux: Object.fromEntries([['Notification', 'notification'], ['PreInvocation', 'prompt-submit'], ['SessionEnd', 'session-end'],
    ['SessionStart', 'session-start'], ['Stop', 'stop'], ['turn-completion', 'stop']].map(([e, v]) => [e, [{ type: 'command', command: cmuxCommand(v), timeout: 10 }]])) });
  const r = ask(['--family', 'neon'], { h: home({ 'hooks.json': all }) });
  ok('every hook cmux writes, unchanged, runs', gdRan(r), show(r));
}

console.log('\nask-model agy: custom agents in the workspace');
{
  const base = mk('ws-agents');
  for (const dir of ['.agents', '.agent', '_agents', '_agent']) {
    fs.mkdirSync(path.join(base, dir, 'agents'), { recursive: true });
    const r = ask(['--family', 'neon'], { cwd: base });
    fs.rmSync(path.join(base, dir), { recursive: true, force: true });
    ok(`${dir}/agents (custom agents, which can name hooks and plugins) → exit 4, agy not run`, r.code === 4 && r.err.includes(path.join(base, dir, 'agents')) && r.calls.length === 0, show(r));
  }
}

console.log('\nask-model agy: the checks that need no agy come first; --version runs in an empty folder');
{
  const VLOG = path.join(tmp, 'version.jsonl');
  const base = mk('ws-order');
  fs.mkdirSync(path.join(base, '.agents'), { recursive: true }); fs.writeFileSync(path.join(base, '.agents', 'hooks.json'), '{}');
  fs.writeFileSync(VLOG, '');
  const w = ask(['--family', 'neon'], { cwd: base, env: { STUB_VERSION: '1.6.0', STUB_VERSION_LOG: VLOG } });
  ok('a workspace refusal names the workspace file, and agy --version never ran', w.code === 4 && /\.agents\/hooks\.json: agy runs a workspace's hooks/.test(w.err)
    && fs.readFileSync(VLOG, 'utf8') === '', show(w));
  fs.writeFileSync(VLOG, '');
  const hm = ask(['--family', 'neon'], { h: home({ 'hooks.json': J({ mine: { Stop: [{ command: 'x' }] } }) }), env: { STUB_VERSION_LOG: VLOG } });
  ok('a hook in ~/.gemini/config refuses nothing: agy --version runs and so does the call', gdRan(hm) && !/not cmux's/.test(hm.err)
    && fs.readFileSync(VLOG, 'utf8').trim().split('\n').filter(Boolean).length === 1, show(hm));
  fs.writeFileSync(VLOG, '');
  const okRun = ask(['--family', 'neon', '--cwd', WORK], { cwd: base, env: { STUB_VERSION_LOG: VLOG } });
  const v = fs.readFileSync(VLOG, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  ok('agy --version runs in a fresh empty folder, not the caller\'s or the --cwd folder, and that folder is removed', ran(okRun) && v.length === 1
    && v[0].entries.length === 0 && ![base, WORK].includes(v[0].cwd) && /acs-agy-version-/.test(v[0].cwd) && !fs.existsSync(v[0].cwd), J({ v, err: okRun.err }));
  fs.rmSync(path.join(base, '.agents'), { recursive: true, force: true });
}

console.log('\nask-model agy: never for the security role');
{
  const h = home();
  fs.writeFileSync(path.join(h, '.agent-config-studio', 'roles.json'), J({ version: 2, roles: { security: { use: ['neon'], alt: 'neon' }, reviewer: { use: ['neon'] } } }));
  const sec = ask(['--role', 'security'], { h });
  ok('--role security resolving to neon → exit 4 naming why, agy not run', sec.code === 4 && /never answers for the security role — agy was not run/.test(sec.err) && sec.calls.length === 0, show(sec));
  const alt = ask(['--role', 'security', '--second'], { h });
  ok('…and its second opinion too', alt.code === 4 && /never answers for the security role/.test(alt.err) && alt.calls.length === 0, show(alt));
  const rev = ask(['--role', 'reviewer'], { h });
  ok('another role resolving to neon runs', ran(rev), show(rev));
}

console.log('\nask-model agy: --schema');
if (!WALLED) skip('--schema');
else {
  const sf = path.join(tmp, 'schema.json');
  const schema = { type: 'object', properties: { verdict: { type: 'string' } }, required: ['verdict'], additionalProperties: false };
  fs.writeFileSync(sf, J(schema));
  const r = ask(['--family', 'neon', '--schema', sf], { env: { STUB_ANSWER: J({ verdict: 'fine' }) } });
  ok('--json-schema carries the schema; the checked JSON is printed', r.code === 0 && r.argv.at(-2) === '--json-schema' && same(JSON.parse(r.argv.at(-1)), schema)
    && same(JSON.parse(r.out), { verdict: 'fine' }), show(r));
  const bad = ask(['--family', 'neon', '--schema', sf], { env: { STUB_ANSWER: J({ other: 1 }) } });
  ok('an answer that misses the schema → exit 6', bad.code === 6, show(bad));
}

console.log('\nask-model agy: the exported pieces name each vendor explicitly');
{
  const { argvFor, sandboxProblem, readAnswer } = await import(ASK);
  ok('sandboxProblem(agy) says agy gets no shell', /gives agy no shell/.test(sandboxProblem('agy') ?? ''), J(sandboxProblem('agy')));
  ok('sandboxProblem(codex) is null (its read-only sandbox)', sandboxProblem('codex') === null);
  ok('sandboxProblem for a vendor it does not know names it', /knows no shell sandbox for acme/.test(sandboxProblem('acme') ?? ''));
  let thrown = null;
  try { argvFor('agy', { id: NEON, prompt: 'p', cwd: tmp, mode: 'investigate', logFile: '/x' }); } catch (e) { thrown = e; }
  ok('argvFor(agy) refuses any mode but read-only', /read-only only/.test(thrown?.message ?? ''), String(thrown));
  thrown = null;
  try { argvFor('agy', { id: NEON, prompt: 'p', cwd: tmp, mode: 'read-only' }); } catch (e) { thrown = e; }
  ok('argvFor(agy) refuses a call with no log file', /log-file/.test(thrown?.message ?? ''), String(thrown));
  thrown = null;
  try { argvFor('agy', { id: NEON, prompt: 'p', cwd: tmp, mode: 'read-only', logFile: '/x' }); } catch (e) { thrown = e; }
  ok('argvFor(agy) refuses a read-only call with no gemini dir of its own', /gemini dir of its own/.test(thrown?.message ?? ''), String(thrown));
  const ro = argvFor('agy', { id: NEON, prompt: 'p', cwd: tmp, mode: 'read-only', logFile: '/x', geminiDir: '/t/acs-agy-call-x/gemini' });
  ok('a read-only argv carries --gemini_dir=<dir>, in the underscore spelling, just before the deny list', ro.filter((x) => /gemini.dir/.test(x)).length === 1
    && ro[ro.indexOf('--settings') - 1] === '--gemini_dir=/t/acs-agy-call-x/gemini', J(ro));
  const build = argvFor('agy', { id: NEON, prompt: 'p', cwd: tmp, mode: 'build', logFile: '/x', geminiDir: '/t/acs-agy-call-x/gemini' });
  ok('a --build argv never carries one, even when given one: builds keep the real ~/.gemini', !build.some((x) => /gemini.dir/.test(x))
    && same(build, argvFor('agy', { id: NEON, prompt: 'p', cwd: tmp, mode: 'build', logFile: '/x' })), J(build));
  const unknown = readAnswer('acme', 'acme-1', { code: 0, stdout: '{}', stderr: '' });
  ok('readAnswer still refuses a vendor it cannot read', unknown.exit === 4 && /no acme CLI wiring/.test(unknown.error), J(unknown));
}

console.log('\nask-model agy: a pre-tool hook denial or failure is a refusal that fails the build');
{
  const { readAnswer } = await import(ASK);
  const stream = (message) => ({ code: 0, stderr: '', stdout: [
    { event: 'init', init: { model: NEON } },
    { event: 'step_update', step_update: { step_index: 0, state: 'DONE', tool_name: 'run_command', tool_info: { parameters: {} } } },
    { event: 'step_update', step_update: { step_index: 1, state: 'ERROR', tool_name: 'run_command', tool_info: { error: { message } } } },
    { event: 'result', result: { status: 'SUCCESS', response: 'done' } },
  ].map((e) => J(e)).join('\n') });
  const build = (message) => readAnswer('agy', NEON, stream(message), null, { family: 'neon', agyBuild: true });
  for (const [label, message, kind, words] of [
    ['the guard\'s deny (probe row m-deny)', 'tool call denied by pre-tool hook: review gate: agents may not run git push --no-verify; get the change through review instead', 'hook-denied', 'blocked by the agent guard'],
    ['a deny whose reason says "deny rule" and "permission denied"', 'tool call denied by pre-tool hook: review gate: deny rule permission denied', 'hook-denied', 'blocked by the agent guard'],
    ['a hook timeout (m-timeout)', 'JSON hook "jsonhook__acs-review-gate_PreToolUse_0_0" failed: command failed: signal: killed', 'hook-failed', 'a pre-tool hook failed'],
    ['a hook exit 1 (m-exit1)', 'JSON hook "jsonhook__acs-review-gate_PreToolUse_0_0" failed: command failed: exit status 1, stderr: boom', 'hook-failed', 'a pre-tool hook failed'],
    ['a hook exit 2 (m-exit2)', 'JSON hook "jsonhook__acs-review-gate_PreToolUse_0_0" failed: command failed: exit status 2, stderr: review gate: x', 'hook-failed', 'a pre-tool hook failed'],
    ['a hook answer that is not JSON (m-badjson)', 'failed to unmarshal result from hook jsonhook__acs-review-gate_PreToolUse_0_0 via protojson: this is not json {: proto: syntax error (line 1:1): invalid value this', 'hook-failed', 'a pre-tool hook failed'],
    ['a deny rule, as before', 'permission check failed: Matches user-configured deny rule', 'deny-rule', 'blocked by deny rule'],
    ['a permission error, as before', 'open /x: operation not permitted', 'permission-denied', 'permission denied'],
    ['a step that needed an approval, as before', 'this action requires approval', 'approval-required', 'needed an approval'],
  ]) {
    const got = build(message);
    ok(`${label}: the build fails with the step in denied as ${kind}`, got.exit === 4 && /^agy refused 1 of the builder's action\(s\)/.test(got.error)
      && same(got.denied, [`run_command: ${words}`]) && got.actions?.at(-1)?.refusal === kind, J(got));
  }
  const other = build('exit status 1');
  ok('an ordinary tool error is still not a refusal', other.exit === undefined && other.answer === 'done' && same(other.denied, [])
    && other.actions?.at(-1)?.refusal === 'tool-error', J(other));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
