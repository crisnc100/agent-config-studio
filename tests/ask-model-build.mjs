import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const repo = fileURLToPath(new URL('..', import.meta.url));
const installer = path.join(repo, 'bin', 'model-id.mjs');
const neon = JSON.parse(fs.readFileSync(path.join(repo, 'models.default.json'), 'utf8')).models.neon;
const helperNames = ['agy-builder.mjs', 'agy-builder-source.mjs'];
const diagnostic = 'auth-diagnostic-canary';
const REPO_HOOKS = path.join(repo, 'packs', 'review-gate', 'runtime', 'hooks');

// An agy build refuses to start without the agent guard in ~/.gemini/config/hooks.json: the fixture home gets the
// review-gate runtime (a link to this checkout's) and the guard's entry, as the installer writes it.
function installAgyGuard(home) {
  const runtime = path.join(home, '.agent-config-studio', 'review-gate', 'hooks');
  fs.mkdirSync(path.dirname(runtime), { recursive: true });
  fs.symlinkSync(REPO_HOOKS, runtime);
  const r = spawnSync(process.execPath, [path.join(runtime, 'install-agent-guard.mjs'), 'install', '--no-claude', '--no-codex',
    '--gemini-hooks', path.join(home, '.gemini', 'config', 'hooks.json')],
  { env: { HOME: home, PATH: '/usr/bin:/bin', ACS_PACKS_CURSOR_GUARD: '0' }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
}


const SHA_OR_NULL = (v) => v === null || (typeof v === 'string' && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(v));
/**
 * A build record: these keys and no others, `native`, and a git report with exactly its fields, each of its type
 * (`dirty` matching `uncommitted`); `git`, when given, is the report the test knows the builder left.
 */
function assertBuild(build, { completed, answerMissing = false, git }, label = 'build record') {
  assert.deepEqual(Object.keys(build).sort(), ['completed', 'execution', 'git', ...(answerMissing ? ['answerMissing'] : [])].sort(), label);
  assert.equal(build.execution, 'native', label);
  assert.equal(build.completed, completed, label);
  if (answerMissing) assert.equal(build.answerMissing, true, label);
  const report = build.git;
  assert.ok(report !== null && typeof report === 'object' && !Array.isArray(report), label);
  assert.deepEqual(Object.keys(report).filter((k) => k !== 'truncated').sort(), ['commits', 'dirty', 'files', 'headAfter', 'headBefore', 'uncommitted'], label);
  assert.ok(SHA_OR_NULL(report.headBefore) && SHA_OR_NULL(report.headAfter), label);
  assert.ok(Array.isArray(report.commits) && report.commits.every((c) => SHA_OR_NULL(c?.sha) && c.sha !== null && typeof c.subject === 'string'), label);
  assert.ok(Array.isArray(report.files) && report.files.every((f) => typeof f === 'string'), label);
  assert.ok(Array.isArray(report.uncommitted) && report.uncommitted.every((f) => typeof f === 'string'), label);
  assert.equal(report.dirty, report.uncommitted.length > 0, label);
  if (git !== undefined) assert.deepEqual(report, git, label);
}

const KNOWN_GIT = { headBefore: null, headAfter: null, commits: [], files: [], dirty: true, uncommitted: ['?? source.txt'] };

function fixture(t) {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'acs-ask-build-')));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const home = path.join(base, 'home');
  const root = path.join(base, 'work');
  const stubs = path.join(base, 'stubs');
  for (const dir of [home, root, stubs]) fs.mkdirSync(dir);
  installAgyGuard(home);
  const bin = path.join(stubs, 'agy');
  const vendorCalled = path.join(base, 'vendor-called');
  for (const executable of [bin, path.join(stubs, 'claude'), path.join(stubs, 'codex')]) {
    fs.writeFileSync(executable, `#!/bin/sh\ntouch "${vendorCalled}"\nexit 93\n`, { mode: 0o700 });
  }
  const prompt = path.join(base, 'prompt.txt');
  fs.writeFileSync(prompt, '-literal prompt\n');
  const studio = path.join(home, '.agent-config-studio');
  const resolverBin = path.join(studio, 'resolver', 'bin');
  const sessionTmp = path.join(base, 'session-tmp');
  fs.mkdirSync(sessionTmp);
  const env = { HOME: home, PATH: `${stubs}:/usr/bin:/bin`, TMPDIR: sessionTmp, GIT_CONFIG_NOSYSTEM: '1' };
  const git = spawnSync('/usr/bin/git', ['init', '-q'], { env, cwd: root, encoding: 'utf8' });
  assert.equal(git.status, 0, git.stderr);
  fs.writeFileSync(path.join(root, 'source.txt'), 'original');
  const install = (entry = installer) => spawnSync(process.execPath, [entry, '--install'], { env, encoding: 'utf8' });
  const installed = install();
  assert.equal(installed.status, 0, installed.stderr);
  const launch = path.join(home, '.local', 'bin', 'ask-model');
  const called = path.join(base, 'agy-called');
  const versionCalled = path.join(base, 'agy-version-called');
  const ready = path.join(base, 'agy-ready');
  const builderEnv = path.join(base, 'agy-builder-env');
  const token = path.join(home, '.gemini', 'antigravity-cli', 'antigravity-oauth-token');
  const fakeAgy = (kind = 'success') => {
    fs.writeFileSync(bin, `#!${process.execPath}
${`
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const kind = ${JSON.stringify(kind)};
const diagnostic = ${JSON.stringify(diagnostic)};
const token = ${JSON.stringify(token)};
const writeToken = () => {
  fs.mkdirSync(path.dirname(token), { recursive: true });
  fs.writeFileSync(token, diagnostic);
};
const argv = process.argv.slice(2);
const value = (flag) => argv.includes(flag) ? argv[argv.indexOf(flag) + 1] : undefined;
if (argv[0] === '--version') {
  fs.writeFileSync(${JSON.stringify(versionCalled)}, process.cwd());
  if (kind === 'version-token') writeToken();
  console.log(kind === 'wrong-version' ? diagnostic : kind.startsWith('version-is-') ? kind.slice('version-is-'.length) : '1.5.30');
  process.exit(0);
}
const log = value('--log-file');
const call = {
  argv, cwd: process.cwd(), home: process.env.HOME, tmp: process.env.TMPDIR,
  update: process.env.AGY_CLI_DISABLE_AUTO_UPDATE, hooks: process.env.CMUX_ANTIGRAVITY_HOOKS_DISABLED,
  logMode: fs.statSync(path.dirname(log)).mode & 0o777,
  nativeConfigPresent: fs.existsSync(path.join(process.env.HOME, '.gemini/config/plugins.json')),
};
fs.writeFileSync(${JSON.stringify(called)}, JSON.stringify(call));
if (kind === 'symlink-log') fs.symlinkSync(${JSON.stringify(prompt)}, log);
else if (kind === 'directory-log') fs.mkdirSync(log);
else if (kind === 'fifo-log') {
  if (spawnSync('/usr/bin/mkfifo', [log]).status) process.exit(88);
} else if (kind !== 'missing-log') {
  fs.writeFileSync(log, ['sign-in', 'nonzero-sign-in', 'cancel-sign-in'].includes(kind) ?
    'file-based token storage ' + diagnostic : 'fixture keychain log ' + diagnostic);
  if (kind === 'unreadable-log') fs.chmodSync(log, 0);
}
if (kind === 'left-token') writeToken();
fs.writeFileSync('source.txt', 'native fixture edit');
fs.writeFileSync(${JSON.stringify(builderEnv)}, process.env.ACS_BUILDER ?? '(unset)');
if (kind === 'commit-empty') {
  const git = (...a) => { if (spawnSync('/usr/bin/git', ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', ...a]).status) process.exit(91); };
  git('add', 'source.txt');
  git('commit', '-q', '-m', 'Neon fixture commit');
}
if (kind === 'print-timeout') {
  console.error('[agy] print timeout after ' + value('--print-timeout') + ' with turn in progress; returning partial output');
  console.error(diagnostic);
  process.exit(3);
}
if (kind === 'print-timeout-result') {
  console.log(JSON.stringify({ event: 'init', init: { model: value('--model') } }));
  console.log(JSON.stringify({ event: 'result', result: { status: 'ERROR', response: diagnostic, finished_reason: 'print_timeout' } }));
  process.exit(3);
}
if (kind === 'exit-three') {
  console.error('AGY_ERROR: {"short_error":"DEADLINE_EXCEEDED"}');
  process.exit(3);
}
if (kind === 'agy-error') {
  console.error(diagnostic);
  console.error('AGY_ERROR: {"short_error":"UNAVAILABLE","message":"' + diagnostic + '","error_id":"' + diagnostic + '"}');
  console.error('model said: AGY_ERROR: {"short_error":"PERMISSION_DENIED"}');
  console.error(diagnostic);
  process.exit(3);
}
// agy's quota error as the review gate's eval tests record it: free text in short_error, the code in its own fields.
if (kind === 'agy-error-quota') {
  console.error('error: Individual quota reached. ' + diagnostic);
  console.error('AGY_ERROR: {"short_error":"RESOURCE_EXHAUSTED (code 429): Individual quota reached. ' + diagnostic + '","status":"RESOURCE_EXHAUSTED","error_code":429}');
  process.exit(3);
}
// One AGY_ERROR line per kind with no bare status code to show, or one that is not agy's JSON line.
if (kind.startsWith('agy-error-bad-')) {
  console.error([
    'AGY_ERROR: {"short_error":"quota for ' + diagnostic + '","status":"' + diagnostic + '","error_code":"429 ' + diagnostic + '"}',
    'AGY_ERROR: {"status":"unavailable ' + diagnostic + '","error_code":4290000000}',
    'AGY_ERROR: {"short_error":' + JSON.stringify('X'.repeat(65)) + ',"status":' + JSON.stringify('Y'.repeat(65)) + '}',
    'AGY_ERROR UNAVAILABLE ' + diagnostic,
    'AGY_ERROR: not json ' + diagnostic,
    'model said: AGY_ERROR: {"status":"PERMISSION_DENIED"}',
  ][Number(kind.slice('agy-error-bad-'.length))]);
  console.error(diagnostic);
  process.exit(3);
}
if (kind === 'agy-error-status') {
  console.log(JSON.stringify({ event: 'init', init: { model: value('--model') } }));
  console.log(JSON.stringify({ event: 'result', result: { status: 'ERROR', response: diagnostic } }));
  console.error('AGY_ERROR: {"short_error":"RESOURCE_EXHAUSTED"}');
  process.exit(0);
}
const id = value('--model');
// Kinds not listed stream a clean build: one edit and no refusal.
const refused = ['denied', 'mismatch', 'empty', 'nonzero', 'bad-status', 'large-trace', 'complete-trace', 'ambiguous-trace', 'invalid-stream', 'unknown-event'].includes(kind);
  const events = [
    { event: 'init', init: { model: ['mismatch', 'clean-mismatch'].includes(kind) ? 'different-model' : id } },
    ...(!refused ? [
      { step_update: { step_index: 0, state: 'ACTIVE', tool_name: 'write_to_file', tool_info: {
        parameters: { TargetFile: './source.txt', CodeContent: diagnostic },
      } } },
      { step_update: { step_index: 0, state: 'DONE', tool_name: 'write_to_file' } },
    ] : [
    { step_update: { step_index: 0, state: 'ERROR', tool_name: 'run_command', tool_info: { error: { message: 'blocked by deny rule' } } } },
    { step_update: { step_index: 1, state: 'ACTIVE', tool_name: 'read_file', tool_info: {
      parameters: { AbsolutePath: '/fixture/other-project.txt', Content: diagnostic },
    } } },
    { step_update: { step_index: 1, state: 'ERROR', tool_info: {
      error: { message: 'Operation not permitted: ' + diagnostic },
    } } },
    { step_update: { step_index: 2, state: 'ERROR', tool_name: 'write_file', tool_info: {
      parameters: { TargetFile: '/fixture/outside.txt', ReplacementContent: diagnostic },
      error: { message: 'approval needed' },
    } } },
    { step_update: { step_index: 3, state: 'ERROR', tool_name: 'read_url', tool_info: {
      parameters: { Url: 'https://user:' + diagnostic + '@example.test/target?token=' + diagnostic + '#' + diagnostic },
      error: { message: 'blocked by deny rule: ' + diagnostic },
    } } },
    ]),
    ...(['denied', 'mismatch', 'empty', 'nonzero', 'bad-status', 'subagent'].includes(kind) ? [{ step_update: {
      subagent_info: { subagents: [{ type_name: 'fixture worker', log_uri: 'file:///no-such-fixture/transcript.jsonl' }] },
    } }] : []),
    ...(kind === 'many-subagents' ? [{ step_update: {
      subagent_info: { subagents: Array.from({ length: 70 }, (_, i) => ({ type_name: 'fixture worker', log_uri: 'file:///no-such-fixture/' + i + '/transcript.jsonl' })) },
    } }] : []),
    ...(kind === 'ambiguous-trace' ? [{ step_update: { step_index: 1, state: 'DONE', tool_name: 'read_file' } }] : []),
    ...(kind === 'unknown-event' ? [{ event: 'unclassified_update' }] : []),
    ...(kind === 'complete-trace' ? [
      { step_update: { step_index: 4, state: 'DONE', tool_name: 'write_to_file', tool_info: { parameters: { TargetFile: './source.txt' } } } },
      { step_update: { step_index: 5, state: 'DONE', tool_name: 'finish' } },
    ] : []),
    { event: 'result', result: {
      status: kind === 'bad-status' ? 'ERROR' : 'SUCCESS',
      response: kind === 'bad-status' ? diagnostic : kind === 'empty' || kind === 'commit-empty' ? '' : 'fixture answer',
      ...(refused ? { denied_actions: [{ action: 'outside read' }] } : {}),
    } },
  ];
  if (kind === 'large-trace') {
    const result = events.pop();
    for (let step_index = 10; step_index < 100; step_index++) events.push({ step_update: {
      step_index, tool_name: 'read_file', state: 'DONE', tool_info: { parameters: { AbsolutePath: '/fixture/' + 'x'.repeat(1024) } },
    } });
    events.push({ step_update: { step_index: 100, state: 'DONE', tool_name: 'view_file_outline', tool_info: {
      parameters: { AbsolutePath: '/fixture/other-project.txt' },
    } } }, result);
  }
const emit = () => {
  console.log((kind === 'invalid-stream' ? 'incomplete fixture line\\n' : '') +
    events.map((e) => JSON.stringify(e.step_update ? { event: 'step_update', ...e } : e)).join('\\n'));
  console.error(diagnostic);
  process.exitCode = ['nonzero', 'nonzero-sign-in'].includes(kind) ? 7 : 0;
};
if (kind === 'cancel-sign-in' || kind === 'cancel') {
  const wait = setInterval(() => {}, 1000);
  process.on('SIGTERM', () => {
    clearInterval(wait);
    fs.appendFileSync('source.txt', ' after SIGTERM');
    emit();
  });
  fs.writeFileSync(${JSON.stringify(ready)}, 'ready');
} else emit();
`}`, { mode: 0o700 });
  };
  const askFlags = (args, { target = root, family = ['--family', 'neon'], json = true, build = true } = {}) => [
    ...family, '--prompt-file', prompt, ...(build ? ['--build'] : []),
    ...(target === null ? [] : ['--cwd', target]), ...(json ? ['--json'] : []), ...args,
  ];
  const ask = (args, { invoked = launch, ...options } = {}) => {
    for (const file of [called, versionCalled, vendorCalled]) fs.rmSync(file, { force: true });
    const r = spawnSync(invoked, askFlags(args, options), { env, cwd: root, encoding: 'utf8', timeout: 15_000 });
    assert.ifError(r.error);
    return r;
  };
  const setRoles = (doc) => fs.writeFileSync(path.join(studio, 'roles.json'), JSON.stringify({ version: 1, ...doc }));
  const call = () => JSON.parse(fs.readFileSync(called, 'utf8'));
  const askAsync = (extraEnv = {}) => spawn(launch, askFlags([]), { cwd: root, env: { ...env, ...extraEnv }, stdio: ['ignore', 'pipe', 'pipe'] });
  return { ask, askAsync, home, root, base, stubs, launch, resolverBin, install, fakeAgy, called, call, versionCalled,
    ready, token, sessionTmp, vendorCalled, setRoles, builderEnv, env, prompt };
}

test('build requires an explicit canonical cwd and rejects other modes, roles and vendors before dispatch', (t) => {
  const f = fixture(t);
  f.fakeAgy();
  const alias = path.join(f.base, 'alias');
  fs.symlinkSync(f.root, alias);
  const cases = [
    [[], { target: null }, /explicit --cwd/],
    [[], { target: alias }, /canonical Git worktree root/],
    [[], { target: path.join(f.base, 'missing') }, /does not exist/],
    [[], { target: path.join(f.root, 'source.txt') }, /is not a directory/],
    [[], { family: ['--role', 'security'] }, /only accepts the builder role/],
    [[], { family: ['--family', 'fable'] }, /--build runs the agy or codex builder.*claude/],
    ...['--investigate', '--no-tools', '--min-tools', '--x-search', '--schema'].map((flag) => [
      flag === '--schema' ? [flag, '/not/read.json'] : [flag], {}, new RegExp(`--build and ${flag}`),
    ]),
  ];
  for (const [args, opts, message] of cases) {
    const r = f.ask(args, opts);
    assert.equal(r.status, 64, r.stderr);
    assert.match(r.stderr, message);
    assert.equal(r.stdout, '');
    assert.ok(!fs.existsSync(f.called));
    assert.ok(!fs.existsSync(f.versionCalled));
    assert.ok(!fs.existsSync(f.vendorCalled));
  }
  const help = spawnSync(f.launch, ['--help'], { encoding: 'utf8' });
  assert.equal(help.status, 0);
  assert.match(help.stdout, /--build: uses the tested agy version with normal Antigravity permissions/);
});

test('installed build makes a native edit using the exact argv, preferred builder effort and an unverified model record', (t) => {
  const f = fixture(t);
  f.fakeAgy();
  fs.mkdirSync(path.join(f.home, '.gemini/config'), { recursive: true });
  fs.writeFileSync(path.join(f.home, '.gemini/config/plugins.json'), '{}');
  fs.mkdirSync(path.join(f.root, '.agents'));
  fs.writeFileSync(path.join(f.root, '.agents/hooks.json'), '{}');
  f.setRoles({
    roles: {
      builder: { use: [{ family: 'neon', effort: 'high' }], effort: 'medium' },
      advisor: { use: 'neon', effort: 'low' },
    },
    flavor: { neon: { effort: 'medium' } },
  });
  const r = f.ask([]);
  assert.equal(r.status, 0, r.stderr);
  const doc = JSON.parse(r.stdout);
  assert.equal(doc.family, 'neon');
  assert.equal(doc.id, neon);
  assert.equal(doc.answer, 'fixture answer');
  assert.equal(doc.effort, 'high');
  assert.equal(doc.error, null);
  assert.equal(doc.mode, 'build');
  assert.deepEqual(doc.served, { requested: neon, id: neon, verified: false });
  assertBuild(doc.build, { completed: true, git: { ...KNOWN_GIT, uncommitted: ['?? .agents/hooks.json', '?? source.txt'] } });
  assert.ok(!Object.hasOwn(doc.build, 'published'));
  assert.ok(!Object.hasOwn(doc, 'brokerEvents'));
  assert.ok(!Object.hasOwn(doc, 'logFile'));
  assert.equal(doc.changed, null);
  assert.equal(fs.readFileSync(path.join(f.root, 'source.txt'), 'utf8'), 'native fixture edit');
  assert.ok(!Object.hasOwn(doc, 'denied'));
  assert.ok(!Object.hasOwn(doc, 'notes'));
  assert.deepEqual(doc.actions, [{ tool: 'write_to_file', state: 'DONE', target: './source.txt' }]);
  assert.equal(doc.actionsComplete, true);
  assert.equal(doc.actionsTruncated, false);
  assert.doesNotMatch(r.stderr + r.stdout, new RegExp(diagnostic));
  assert.doesNotMatch(r.stderr, /ask-model: agy: denied/);
  assert.match(r.stderr, /was requested \(unverified\)\./);
  assert.doesNotMatch(r.stderr, /agy\.log/);
  const { argv, ...call } = f.call();
  const log = argv.at(-1);
  assert.equal(path.basename(log), 'agy.log');
  assert.equal(path.dirname(path.dirname(log)), f.sessionTmp);
  assert.ok(!fs.existsSync(path.dirname(log)));
  assert.deepEqual(call, {
    cwd: f.root, home: f.home, tmp: f.sessionTmp, update: 'true', hooks: '1', logMode: 0o700, nativeConfigPresent: true,
  });
  const versionCwd = fs.readFileSync(f.versionCalled, 'utf8');
  assert.notEqual(versionCwd, f.root);
  assert.ok(!fs.existsSync(versionCwd));
  assert.deepEqual(argv, [
    '-p', argv[1], '--model', neon, '--effort', 'high', '--output-format', 'stream-json',
    '--print-timeout', '1800s', '--disable-slash-commands', '--mode', 'accept-edits', '--log-file', log,
  ]);
  assert.match(argv[1], /^You are the implementer/);
  assert.match(argv[1], /Do not invoke other models, delegate, or run reviews or grades/);
  assert.match(argv[1], /Do not push, open a pull request, or merge/);
  assert.ok(argv[1].endsWith('\n-literal prompt\n'));
  const calledFlag = (flag) => {
    const { argv } = f.call();
    return argv.includes(flag) ? argv[argv.indexOf(flag) + 1] : undefined;
  };
  assert.ok(!fs.existsSync(f.vendorCalled));
  const cases = [
    [[], { family: ['--role', 'builder'] }, 'high'],
    [['--effort-from', 'advisor'], {}, 'low'],
    [['--effort-from', 'advisor', '--effort', 'medium'], {}, 'medium'],
    [['--effort', ''], {}, null],
    [[], { target: '.' }, 'high'],
  ];
  for (const [args, opts, effort] of cases) {
    const r = f.ask(args, opts);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(JSON.parse(r.stdout).effort, effort);
    assert.equal(calledFlag('--effort'), effort ?? undefined);
    assert.equal(f.call().cwd, f.root);
  }
  f.setRoles({ roles: { builder: { use: 'sol', alt: { family: 'neon', effort: 'xhigh' } } }, flavor: { neon: { effort: 'low' } } });
  assert.equal(JSON.parse(f.ask([]).stdout).effort, 'low');
  assert.equal(JSON.parse(f.ask(['--effort-from', 'builder']).stdout).effort, 'xhigh');
  f.setRoles({});
  assert.equal(JSON.parse(f.ask([]).stdout).effort, null);
  assert.equal(calledFlag('--effort'), undefined);
  f.fakeAgy('subagent');
  const sub = f.ask([]);
  assert.equal(sub.status, 0, sub.stderr);
  const subDoc = JSON.parse(sub.stdout);
  assertBuild(subDoc.build, { completed: true, git: { ...KNOWN_GIT, uncommitted: ['?? .agents/hooks.json', '?? source.txt'] } });
  assert.equal(subDoc.answer, 'fixture answer');
  assert.deepEqual(subDoc.notes, ['neon tried to start a subagent (fixture worker); its denied calls are unknown']);
  assert.ok(!Object.hasOwn(subDoc, 'denied'));
  assert.equal(subDoc.actionsComplete, false, 'subagent activity is outside this trace');
  assert.match(sub.stderr, /ask-model: agy: neon tried to start a subagent \(fixture worker\)/);
});

test('build keeps denial evidence and claims no completion after unsuccessful model output', (t) => {
  const f = fixture(t);
  for (const [kind, status, error] of [
    ['denied', 4, /^agy refused 5 of the builder's action\(s\), so the build is not complete\. Inspect the worktree/],
    ['mismatch', 4, new RegExp(`^agy refused 5 of the builder's action\\(s\\), so the build is not complete; asked for ${neon.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}, but agy reports it was asked for different-model — not its answer\\. Inspect the worktree`)],
    ['empty', 4, /empty answer/],
    ['nonzero', 4, /agy builder failed \(exit 7\)/],
    ['bad-status', 4, /did not report a successful result/],
  ]) {
    f.fakeAgy(kind);
    const r = f.ask([]);
    assert.equal(r.status, status, r.stderr);
    const doc = JSON.parse(r.stdout);
    assert.match(doc.error, error);
    assert.equal(doc.answer, null);
    assert.equal(doc.changed, null);
    assert.ok(!Object.hasOwn(doc, 'brokerEvents'));
    assertBuild(doc.build, { completed: false, git: KNOWN_GIT }, kind);
    assert.deepEqual(doc.denied, [
      'run_command: blocked by deny rule', 'read_file: permission denied', 'write_file: needed an approval',
      'read_url: blocked by deny rule', 'outside read: needed an approval print mode cannot give',
    ], kind);
    assert.deepEqual(doc.notes, ['neon tried to start a subagent (fixture worker); its denied calls are unknown']);
    assert.deepEqual(doc.actions, [
      { tool: 'run_command', state: 'ERROR', refusal: 'deny-rule' },
      { tool: 'read_file', state: 'ERROR', target: '/fixture/other-project.txt', refusal: 'permission-denied' },
      { tool: 'write_file', state: 'ERROR', target: '/fixture/outside.txt', refusal: 'approval-required' },
      { tool: 'read_url', state: 'ERROR', target: 'https://example.test/target', refusal: 'deny-rule' },
    ]);
    assert.doesNotMatch(r.stderr + r.stdout, new RegExp(diagnostic));
    assert.match(r.stderr, /denied run_command: blocked by deny rule/);
    assert.match(r.stderr, /denied outside read/);
    assert.doesNotMatch(r.stderr, /was requested \(unverified\)/);
    assert.ok(!fs.existsSync(f.vendorCalled));
    assert.match(doc.error, /Inspect the worktree before retrying/);
    assert.equal(fs.readFileSync(path.join(f.root, 'source.txt'), 'utf8'), 'native fixture edit');
    assert.deepEqual(fs.readdirSync(f.sessionTmp), []);
  }
  f.fakeAgy('denied');
  const refusedPlain = f.ask([], { json: false });
  assert.equal(refusedPlain.status, 4, refusedPlain.stderr);
  assert.equal(refusedPlain.stdout, '');
  assert.match(refusedPlain.stderr, /agy refused 5 of the builder's action\(s\)/);
  f.fakeAgy();
  const plain = f.ask([], { json: false });
  assert.equal(plain.status, 0, plain.stderr);
  assert.equal(plain.stdout, 'fixture answer\n');
});

test('a model mismatch with no refusal still exits 2 and claims no completion', (t) => {
  const f = fixture(t);
  f.fakeAgy('clean-mismatch');
  const r = f.ask([]);
  assert.equal(r.status, 2, r.stderr);
  const doc = JSON.parse(r.stdout);
  assert.match(doc.error, /^asked for \S+, but agy reports it was asked for different-model — not its answer\. Inspect the worktree/);
  assert.equal(doc.answer, null);
  assertBuild(doc.build, { completed: false, git: KNOWN_GIT });
  assert.ok(!Object.hasOwn(doc, 'denied'));
  assert.ok(!Object.hasOwn(doc, 'notes'));
  assert.deepEqual(doc.actions, [{ tool: 'write_to_file', state: 'DONE', target: './source.txt' }]);
  assert.doesNotMatch(r.stderr, /ask-model: agy: denied/);
  assert.doesNotMatch(r.stderr, /was requested \(unverified\)/);
});

test('build notes stop at 64 in the receipt and on stderr', (t) => {
  const f = fixture(t);
  f.fakeAgy('many-subagents');
  const r = f.ask([]);
  assert.equal(r.status, 0, r.stderr);
  const doc = JSON.parse(r.stdout);
  assertBuild(doc.build, { completed: true, git: KNOWN_GIT });
  const note = 'neon tried to start a subagent (fixture worker); its denied calls are unknown';
  assert.deepEqual(doc.notes, [...Array(63).fill(note), '(7 more not listed)']);
  const lines = r.stderr.split('\n').filter((line) => line.startsWith('ask-model: agy: '));
  assert.deepEqual(lines, [...Array(63).fill(`ask-model: agy: ${note}`), 'ask-model: agy: (7 more not listed)']);
});

test('the build trace bounds the number of actions and target length', (t) => {
  const f = fixture(t);
  f.fakeAgy('large-trace');
  const r = f.ask([]);
  assert.equal(r.status, 4, r.stderr);
  const { actions, actionsComplete, actionsTruncated, build, error } = JSON.parse(r.stdout);
  assertBuild(build, { completed: false, git: KNOWN_GIT });
  assert.match(error, /^agy refused 5 of the builder's action\(s\)/);
  assert.equal(actions.length, 64);
  assert.equal(actions[1].target, '/fixture/other-project.txt');
  assert.deepEqual(actions.at(-1), { tool: 'read_file', state: 'DONE' });
  assert.equal(actionsComplete, false);
  assert.equal(actionsTruncated, true);
  assert.ok(!actions.some(({ tool }) => tool === 'view_file_outline'));
});

test('build completeness requires a fully parsed stream with unambiguous terminal tool updates', (t) => {
  const f = fixture(t);
  for (const [kind, expected] of [['complete-trace', true], ['ambiguous-trace', false], ['invalid-stream', false], ['unknown-event', false]]) {
    f.fakeAgy(kind);
    const r = f.ask([]);
    assert.equal(r.status, 4, r.stderr);
    const { actions, actionsComplete, actionsTruncated, build, denied, error } = JSON.parse(r.stdout);
    assertBuild(build, { completed: false, git: KNOWN_GIT }, kind);
    assert.match(error, /^agy refused 5 of the builder's action\(s\)/, kind);
    assert.ok(denied.includes('read_file: permission denied'), kind);
    assert.equal(actionsComplete, expected, kind);
    assert.equal(actionsTruncated, false, kind);
    if (expected) assert.deepEqual(actions.slice(-2), [
      { tool: 'write_to_file', state: 'DONE', target: './source.txt' },
      { tool: 'finish', state: 'DONE' },
    ]);
    // A later DONE for the refused read neither clears its refusal nor the failure.
    if (kind === 'ambiguous-trace') assert.deepEqual(actions[1], { tool: 'read_file', state: 'DONE', target: '/fixture/other-project.txt', refusal: 'permission-denied' });
  }
});

test('build rejects non-root directories, the home tree and noncanonical Git roots before probing agy', (t) => {
  const f = fixture(t);
  f.fakeAgy();
  const nested = path.join(f.root, 'nested');
  const notGit = path.join(f.base, 'not-git');
  for (const dir of [nested, notGit]) fs.mkdirSync(dir);
  const git = spawnSync('/usr/bin/git', ['init', '-q'], { cwd: f.home, encoding: 'utf8' });
  assert.equal(git.status, 0, git.stderr);
  for (const [target, error] of [
    [nested, /requires a canonical Git worktree root/], [notGit, /requires a canonical Git worktree root/],
    [f.home, /home folder/], [f.base, /folder holding it/], ['/', /filesystem root/],
  ]) {
    const r = f.ask([], { target });
    assert.equal(r.status, 4, r.stderr);
    assert.match(JSON.parse(r.stdout).error, error);
    assert.ok(!fs.existsSync(f.versionCalled));
    assert.ok(!fs.existsSync(f.called));
  }
});

test('an agy build refuses to start without the agent guard in ~/.gemini/config/hooks.json, and starts with it', (t) => {
  const f = fixture(t);
  f.fakeAgy();
  const file = path.join(f.home, '.gemini', 'config', 'hooks.json');
  const guarded = fs.readFileSync(file, 'utf8');
  const entry = JSON.parse(guarded)['acs-review-gate'];
  const refused = (label) => {
    const r = f.ask([]);
    assert.equal(r.status, 4, `${label}: ${r.stderr}`);
    const out = JSON.parse(r.stdout);
    assert.match(out.error, /agent guard is missing from .*\.gemini\/config\/hooks\.json, so the build was not started: install it with: ACS_PACKS_CURSOR_GUARD=0 .*install-agent-guard\.mjs install --no-claude --no-codex --gemini-hooks /, label);
    assert.ok(!Object.hasOwn(out, 'build'), label);
    assert.ok(!fs.existsSync(f.versionCalled), `${label}: agy --version ran`);
    assert.ok(!fs.existsSync(f.called), `${label}: agy ran`);
    assert.deepEqual(fs.readdirSync(f.sessionTmp), [], label);
  };
  fs.writeFileSync(file, JSON.stringify({ cmux: { PreToolUse: [] } }));
  refused('no guard key');
  fs.rmSync(file);
  refused('no hooks.json');
  fs.writeFileSync(file, JSON.stringify({ 'acs-review-gate': { ...entry, PreToolUse: [{ ...entry.PreToolUse[0], matcher: '*' }] } }));
  refused('an edited entry');
  fs.writeFileSync(file, '[]');
  const shape = f.ask([]);
  assert.equal(shape.status, 4, shape.stderr);
  assert.match(JSON.parse(shape.stdout).error, /hooks\.json must be a JSON object.*so the build was not started/);
  assert.ok(!fs.existsSync(f.versionCalled) && !fs.existsSync(f.called));
  fs.rmSync(path.join(f.home, '.agent-config-studio', 'review-gate'), { recursive: true, force: true });
  fs.writeFileSync(file, guarded);
  const noRuntime = f.ask([]);
  assert.equal(noRuntime.status, 4, noRuntime.stderr);
  assert.match(JSON.parse(noRuntime.stdout).error, /guard runtime is not installed, so the build was not started: install it with: acs packs install review-gate --part agent-guard/);
  assert.ok(!fs.existsSync(f.versionCalled) && !fs.existsSync(f.called));
  installAgyGuard(f.home);
  const started = f.ask([]);
  assert.equal(started.status, 0, started.stderr);
  assert.ok(fs.existsSync(f.called), 'agy ran with the guard present');
});

test('an agy build refuses to start when the launcher the guard entry names or its agent-guard.mjs is unusable', (t) => {
  const f = fixture(t);
  f.fakeAgy();
  // A copy of the runtime, not the link installAgyGuard makes, so the test can break its files.
  const runtime = path.join(f.home, '.agent-config-studio', 'review-gate', 'hooks');
  fs.unlinkSync(runtime);
  fs.cpSync(REPO_HOOKS, runtime, { recursive: true, verbatimSymlinks: true });
  fs.rmSync(path.join(f.home, '.gemini', 'config', 'hooks.json'));
  const r = spawnSync(process.execPath, [path.join(runtime, 'install-agent-guard.mjs'), 'install', '--no-claude', '--no-codex',
    '--gemini-hooks', path.join(f.home, '.gemini', 'config', 'hooks.json')],
  { env: { HOME: f.home, PATH: '/usr/bin:/bin', ACS_PACKS_CURSOR_GUARD: '0' }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const launcher = path.join(runtime, 'agent-guard');
  const script = path.join(runtime, 'agent-guard.mjs');
  const keep = { launcher: fs.readFileSync(launcher), script: fs.readFileSync(script) };
  const state = path.join(f.home, '.agent-config-studio', 'packs', 'state.json');
  const refused = (label, error) => {
    const out = f.ask([]);
    assert.equal(out.status, 4, `${label}: ${out.stderr}`);
    assert.match(JSON.parse(out.stdout).error, error, label);
    assert.ok(!fs.existsSync(f.versionCalled), `${label}: agy --version ran`);
    assert.ok(!fs.existsSync(f.called), `${label}: agy ran`);
  };
  const quoted = (file) => file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  fs.rmSync(launcher);
  refused('a missing launcher', new RegExp(`agent guard's ${quoted(launcher)} is missing, so the build was not started: repair it with: acs packs install review-gate --part agent-guard$`));
  fs.mkdirSync(path.dirname(state), { recursive: true });
  fs.writeFileSync(state, JSON.stringify({ packs: { 'review-gate': { parts: { 'agent-guard': { harnesses: ['agy'] } } } } }));
  refused('a missing launcher of a recorded install', new RegExp(`agent guard's ${quoted(launcher)} is missing, so the build was not started: repair it with: acs packs update review-gate --replace$`));
  fs.writeFileSync(launcher, keep.launcher, { mode: 0o644 });
  refused('a launcher that is not executable', new RegExp(`agent guard's ${quoted(launcher)} is not executable, so the build was not started: repair it with: chmod \\+x `));
  fs.chmodSync(launcher, 0o755);
  fs.rmSync(script);
  refused('a missing agent-guard.mjs', new RegExp(`agent guard's ${quoted(script)} is missing, so the build was not started: repair it with: acs packs update review-gate --replace$`));
  fs.writeFileSync(script, keep.script);
  fs.rmSync(path.join(runtime, 'gemini-hooks.mjs'));
  refused('a missing gemini-hooks.mjs of a recorded install', /guard runtime is damaged, so the build was not started: repair it with: acs packs update review-gate --replace$/);
  fs.cpSync(path.join(REPO_HOOKS, 'gemini-hooks.mjs'), path.join(runtime, 'gemini-hooks.mjs'));
  const started = f.ask([]);
  assert.equal(started.status, 0, started.stderr);
  assert.ok(fs.existsSync(f.called), 'agy ran with the runtime whole again');
});

test('build checks the token before probing agy and requires the tested version before opening a session', (t) => {
  const f = fixture(t);
  f.fakeAgy();
  fs.mkdirSync(path.dirname(f.token), { recursive: true });
  fs.writeFileSync(f.token, diagnostic);
  const blocked = f.ask([]);
  assert.equal(blocked.status, 4, blocked.stderr);
  assert.match(JSON.parse(blocked.stdout).error, /plain text/);
  assert.doesNotMatch(blocked.stderr + blocked.stdout, new RegExp(diagnostic));
  assert.ok(!fs.existsSync(f.versionCalled));
  assert.ok(!fs.existsSync(f.called));
  fs.unlinkSync(f.token);
  for (const [kind, why] of [['wrong-version', /requires the tested CLI version 1.5.30/], ['version-token', /plain text/]]) {
    f.fakeAgy(kind);
    const r = f.ask([]);
    assert.equal(r.status, 4, r.stderr);
    assert.match(JSON.parse(r.stdout).error, why);
    assert.ok(!Object.hasOwn(JSON.parse(r.stdout), 'build'));
    assert.ok(fs.existsSync(f.versionCalled));
    assert.ok(!fs.existsSync(f.called));
    assert.doesNotMatch(r.stderr + r.stdout, new RegExp(diagnostic));
    assert.deepEqual(fs.readdirSync(f.sessionTmp), []);
  }
});

test('a build runs on agy 1.5.30 alone: a version cleared for read-only calls, 1.6.1, opens no session', (t) => {
  const f = fixture(t);
  for (const version of ['1.6.1', '1.6.0', '1.5.31', '1.5.30-beta']) {
    f.fakeAgy(`version-is-${version}`);
    const r = f.ask([]);
    assert.equal(r.status, 4, `${version}: ${r.stderr}`);
    const doc = JSON.parse(r.stdout);
    assert.equal(doc.error, 'the native agy builder requires the tested CLI version 1.5.30, so the build was not started', version);
    assert.ok(!Object.hasOwn(doc, 'build'), version);
    assert.ok(fs.existsSync(f.versionCalled), version);
    assert.ok(!fs.existsSync(f.called), `${version}: agy ran no turn`);
    assert.deepEqual(fs.readdirSync(f.sessionTmp), [], version);
    assert.equal(fs.readFileSync(path.join(f.root, 'source.txt'), 'utf8'), 'original', version);
  }
  f.fakeAgy('version-is-1.5.30');
  const r = f.ask([]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(r.stdout).build.completed, true);
  assert.ok(fs.existsSync(f.called));
});

test('build needs a readable, owned regular log and refuses fallback evidence after success or failure', (t) => {
  const f = fixture(t);
  for (const [kind, why] of [
    ['sign-in', /file-based token storage/], ['nonzero-sign-in', /exit 7.*file-based token storage/],
    ['missing-log', /readable, owned regular log/], ['unreadable-log', /readable, owned regular log/],
    ['symlink-log', /readable, owned regular log/], ['directory-log', /readable, owned regular log/],
    ['fifo-log', /readable, owned regular log/], ['left-token', /plain text/],
  ]) {
    f.fakeAgy(kind);
    const r = f.ask([]);
    assert.equal(r.status, 4, r.stderr);
    const doc = JSON.parse(r.stdout);
    assert.match(doc.error, why);
    assert.match(doc.error, /Inspect the worktree before retrying/);
    assert.equal(doc.answer, null);
    assertBuild(doc.build, { completed: false, git: KNOWN_GIT }, kind);
    assert.doesNotMatch(r.stderr + r.stdout, new RegExp(diagnostic));
    assert.deepEqual(fs.readdirSync(f.sessionTmp), []);
  }
});

test('cancellation checks the log and fails even if agy catches SIGTERM and exits zero after editing', async (t) => {
  for (const kind of ['cancel', 'cancel-sign-in']) {
    const f = fixture(t);
    f.fakeAgy(kind);
    const child = f.askAsync();
    t.after(() => child.kill('SIGKILL'));
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    const finished = new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('close', (code, signal) => resolve({ code, signal }));
    });
    for (let attempt = 0; attempt < 200 && !fs.existsSync(f.ready); attempt++) await delay(10);
    assert.ok(fs.existsSync(f.ready), stderr);
    assert.ok(child.kill('SIGTERM'));
    assert.deepEqual(await finished, { code: 4, signal: null }, stderr);
    const doc = JSON.parse(stdout);
    assert.match(doc.error, /cancelled by SIGTERM/);
    assert.match(doc.error, /Inspect the worktree before retrying/);
    assert.equal(doc.answer, null);
    assertBuild(doc.build, { completed: false, git: KNOWN_GIT }, kind);
    if (kind === 'cancel-sign-in') assert.match(doc.error, /file-based token storage/);
    assert.doesNotMatch(stderr + stdout, new RegExp(diagnostic));
    assert.equal(fs.readFileSync(path.join(f.root, 'source.txt'), 'utf8'), 'native fixture edit after SIGTERM');
    assert.deepEqual(fs.readdirSync(f.sessionTmp), []);
  }
});

test('model-id reinstalls the native launcher from the installed copy without either retired helper', (t) => {
  const f = fixture(t);
  for (const name of helperNames) assert.ok(!fs.existsSync(path.join(f.resolverBin, name)));
  fs.unlinkSync(f.launch);
  const reinstall = f.install(path.join(f.resolverBin, 'model-id.mjs'));
  assert.equal(reinstall.status, 0, reinstall.stderr);
  assert.ok(fs.lstatSync(f.launch).isSymbolicLink());
  for (const name of helperNames) assert.ok(!fs.existsSync(path.join(f.resolverBin, name)));
  f.fakeAgy();
  const r = f.ask([]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(r.stdout).build.completed, true);
  assert.ok(!fs.existsSync(f.vendorCalled));
  const ro = f.ask([], { family: ['--family', 'fable'], build: false });
  assert.equal(JSON.parse(ro.stdout).mode, 'read-only');
  assert.ok(fs.existsSync(f.vendorCalled));
});

test('an npm launch ignores retired helper copies and reports a stale ask-model copy', (t) => {
  const f = fixture(t);
  const pkg = path.join(f.base, 'node_modules', 'agent-config-studio');
  const bin = path.join(pkg, 'bin');
  fs.mkdirSync(bin, { recursive: true });
  const acs = path.join(bin, 'acs');
  fs.copyFileSync(path.join(repo, 'bin', 'acs'), acs);
  for (const name of ['lib', 'tools', 'models.default.json', 'bin/model-id.mjs', 'bin/agent.mjs', 'bin/agent-install.mjs']) {
    fs.symlinkSync(path.join(repo, name), path.join(pkg, name));
  }
  fs.writeFileSync(path.join(pkg, 'server.js'), '');
  fs.writeFileSync(path.join(bin, 'acs-net.mjs'), "process.exitCode = process.argv[2] === 'wait' ? 0 : 1;\n");
  const start = () => spawnSync(acs, ['--no-open'], {
    env: { HOME: f.home, PATH: '/usr/bin:/bin', ACS_NODE: process.execPath }, encoding: 'utf8', timeout: 15_000,
  });
  const reminder = /installed model-id resolver is older than this package.*acs install-model-id/;
  const clean = start();
  assert.equal(clean.status, 0, clean.stderr);
  assert.match(clean.stdout, /npm package/);
  assert.doesNotMatch(clean.stdout, reminder);
  for (const name of helperNames) fs.writeFileSync(path.join(f.resolverBin, name), '// stale helper copy\n');
  assert.doesNotMatch(start().stdout, reminder);
  fs.appendFileSync(path.join(f.resolverBin, 'ask-model.mjs'), '// stale launcher copy\n');
  const stale = start();
  assert.equal(stale.status, 0, stale.stderr);
  assert.match(stale.stdout, reminder);
  const reinstall = f.install();
  assert.equal(reinstall.status, 0, reinstall.stderr);
  assert.doesNotMatch(start().stdout, reminder);
});

test('an agy build that commits and answers nothing exits 4 with answerMissing and a git report of its commit', (t) => {
  const f = fixture(t);
  f.fakeAgy('commit-empty');
  const r = f.ask([]);
  assert.equal(r.status, 4, r.stderr);
  const doc = JSON.parse(r.stdout);
  assert.match(doc.error, /^agy returned an empty answer\. Inspect the worktree/);
  assert.equal(doc.answer, null);
  const head = spawnSync('/usr/bin/git', ['rev-parse', 'HEAD'], { cwd: f.root, env: f.env, encoding: 'utf8' }).stdout.trim();
  assert.deepEqual(doc.build, {
    execution: 'native', completed: false, answerMissing: true,
    git: { headBefore: null, headAfter: head, commits: [{ sha: head, subject: 'Neon fixture commit' }], files: ['source.txt'], dirty: false, uncommitted: [] },
  });
  assert.equal(fs.readFileSync(f.builderEnv, 'utf8'), '1', 'the agy child runs with ACS_BUILDER set');
});

test('a successful agy build carries a git report', (t) => {
  const f = fixture(t);
  f.fakeAgy();
  const r = f.ask([]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).build, {
    execution: 'native', completed: true,
    git: { headBefore: null, headAfter: null, commits: [], files: [], dirty: true, uncommitted: ['?? source.txt'] },
  });
});

test('assertBuild rejects a build record whose git report is empty, a list or a string', () => {
  for (const git of [{}, [], 'placeholder', { headBefore: null, headAfter: null, commits: [], files: [], dirty: 'no', uncommitted: [] }]) {
    assert.throws(() => assertBuild({ execution: 'native', completed: true, git }, { completed: true }), assert.AssertionError, JSON.stringify(git));
  }
});

test('an agy build appends one build-log line with route agy on success and failure, and warns without failing when log is unwritable', (t) => {
  const f = fixture(t);
  const logFile = path.join(f.home, '.agent-config-studio', 'review-log', 'build-log.jsonl');
  const readLog = () => (fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : []);
  const briefHash = crypto.createHash('sha256').update(fs.readFileSync(f.prompt)).digest('hex');
  const branch = spawnSync('/usr/bin/git', ['symbolic-ref', '--short', 'HEAD'], { cwd: f.root, env: f.env, encoding: 'utf8' }).stdout.trim();

  // Preflight refusal before agy starts logs nothing.
  f.fakeAgy('wrong-version');
  assert.equal(f.ask([]).status, 4);
  assert.deepEqual(readLog(), []);

  // Successful agy build appends one line with route agy.
  f.fakeAgy();
  const ok = f.ask(['--effort', 'high']);
  assert.equal(ok.status, 0, ok.stderr);
  let lines = readLog();
  assert.equal(lines.length, 1);
  assert.equal(typeof lines[0].ts, 'string');
  assert.ok(!Number.isNaN(Date.parse(lines[0].ts)), lines[0].ts);
  assert.ok(Number.isSafeInteger(lines[0].durationMs) && lines[0].durationMs > 0);
  assert.deepEqual({ ...lines[0], ts: null }, {
    ts: null,
    durationMs: lines[0].durationMs,
    family: 'neon',
    model: neon,
    effort: 'high',
    route: 'agy',
    cwd: f.root,
    branch,
    briefHash,
    exitCode: 0,
    completed: true,
    answerMissing: false,
    git: KNOWN_GIT,
  });
  assert.ok(!Object.hasOwn(lines[0], 'threadId'));

  // Failed agy build (commit-empty) appends one line with answerMissing: true.
  f.fakeAgy('commit-empty');
  const failed = f.ask(['--effort', 'high']);
  assert.equal(failed.status, 4, failed.stderr);
  const head = spawnSync('/usr/bin/git', ['rev-parse', 'HEAD'], { cwd: f.root, env: f.env, encoding: 'utf8' }).stdout.trim();
  lines = readLog();
  assert.equal(lines.length, 2);
  assert.equal(lines[1].route, 'agy');
  assert.equal(lines[1].exitCode, 4);
  assert.equal(lines[1].completed, false);
  assert.equal(lines[1].answerMissing, true);
  assert.deepEqual(lines[1].git.commits, [{ sha: head, subject: 'Neon fixture commit' }]);

  // Unwritable log folder: exit code and stdout unchanged, warning on stderr.
  const logDir = path.dirname(logFile);
  fs.rmSync(logFile);
  fs.chmodSync(logDir, 0o500);
  let unwritable;
  try {
    f.fakeAgy();
    unwritable = f.ask(['--effort', 'high']);
  } finally {
    fs.chmodSync(logDir, 0o700);
  }
  assert.equal(unwritable.status, 0, unwritable.stderr);
  assert.equal(JSON.parse(unwritable.stdout).answer, 'fixture answer');
  assert.match(unwritable.stderr, /warning: could not append to build log/i);
});

test('an agy build interrupted during postflight git report or log write still appends one incomplete build-log line and exits with the interrupt status', async (t) => {
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    const f = fixture(t);
    f.fakeAgy();
    const logFile = path.join(f.home, '.agent-config-studio', 'review-log', 'build-log.jsonl');
    const gitReady = path.join(f.base, 'git-report-ready');
    fs.writeFileSync(path.join(f.stubs, 'git'), `#!${process.execPath}
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');
const argv = process.argv.slice(2);
if (process.env.PAUSE_GIT_ON_POSTFLIGHT && fs.existsSync(${JSON.stringify(f.called)}) && argv.includes('status')) {
  fs.writeFileSync(${JSON.stringify(gitReady)}, 'ready');
  setInterval(() => {}, 1000);
} else {
  const r = spawnSync('/usr/bin/git', argv, { stdio: 'inherit' });
  process.exit(r.status ?? 1);
}
`, { mode: 0o700 });
    const child = f.askAsync({ PAUSE_GIT_ON_POSTFLIGHT: '1' });
    t.after(() => child.kill('SIGKILL'));
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    const finished = new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('close', (code, signal) => resolve({ code, signal }));
    });
    for (let attempt = 0; attempt < 300 && !fs.existsSync(gitReady); attempt++) await delay(10);
    assert.ok(fs.existsSync(gitReady), `${sig}: git postflight never reached: ${stderr}`);
    assert.ok(child.kill(sig));
    const expectedCode = 128 + os.constants.signals[sig];
    assert.deepEqual(await finished, { code: expectedCode, signal: null }, `${sig}: ${stderr}`);
    const lines = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : [];
    assert.equal(lines.length, 1, `${sig}: exactly one build-log line`);
    assert.equal(lines[0].route, 'agy', sig);
    assert.equal(lines[0].completed, false, sig);
    assert.equal(lines[0].exitCode, expectedCode, sig);
    assert.match(lines[0].git.error, new RegExp(`interrupted by ${sig}`), sig);
    const doc = JSON.parse(stdout);
    assert.equal(doc.answer, null, sig);
    assert.equal(doc.build.completed, false, sig);
    assert.deepEqual(fs.readdirSync(f.sessionTmp), [], `${sig}: temp dir cleaned`);
  }

  // Interrupt during the log write phase (after git report completes) still leaves one incomplete line and exits 143.
  const f = fixture(t);
  f.fakeAgy();
  const logFile = path.join(f.home, '.agent-config-studio', 'review-log', 'build-log.jsonl');
  const preload = path.join(f.base, 'interrupt-log-write.cjs');
  fs.writeFileSync(preload, `const fs = require('node:fs');
if (process.argv[1] && process.argv[1].endsWith('ask-model.mjs')) {
  const orig = fs.promises.mkdir.bind(fs.promises);
  let sent = false;
  fs.promises.mkdir = async (p, opts) => {
    if (!sent && String(p).endsWith('review-log')) {
      sent = true;
      process.kill(process.pid, 'SIGTERM');
    }
    return orig(p, opts);
  };
}
`);
  const child = f.askAsync({ NODE_OPTIONS: `--require=${preload}` });
  t.after(() => child.kill('SIGKILL'));
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (chunk) => { stdout += chunk; });
  child.stderr.on('data', (chunk) => { stderr += chunk; });
  const finished = new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (code, signal) => resolve({ code, signal }));
  });
  const expectedCode = 128 + os.constants.signals.SIGTERM;
  assert.deepEqual(await finished, { code: expectedCode, signal: null }, stderr);
  const lines = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : [];
  assert.equal(lines.length, 1, 'exactly one build-log line on log-write interrupt');
  assert.equal(lines[0].route, 'agy');
  assert.equal(lines[0].completed, false);
  assert.equal(lines[0].exitCode, expectedCode);
  assert.deepEqual(lines[0].git, KNOWN_GIT);
  const doc = JSON.parse(stdout);
  assert.equal(doc.answer, null);
  assert.equal(doc.build.completed, false);
});

test('an agy build takes its print timeout from --timeout-min or ASK_MODEL_AGY_TIMEOUT_MIN, 30 minutes by default', (t) => {
  const f = fixture(t);
  f.fakeAgy();
  const printTimeout = () => { const { argv } = f.call(); return argv[argv.indexOf('--print-timeout') + 1]; };
  assert.equal(f.ask([]).status, 0);
  assert.equal(printTimeout(), '1800s');
  assert.equal(f.ask(['--timeout-min', '120']).status, 0);
  assert.equal(printTimeout(), '7200s');
  const viaEnv = spawnSync(f.launch, ['--family', 'neon', '--prompt-file', f.prompt, '--build', '--cwd', f.root, '--json'],
    { env: { ...f.env, ASK_MODEL_AGY_TIMEOUT_MIN: '75' }, cwd: f.root, encoding: 'utf8', timeout: 15_000 });
  assert.equal(viaEnv.status, 0, viaEnv.stderr);
  assert.equal(printTimeout(), '4500s');
  for (const bad of ['0', '2.5', 'ten']) {
    const r = f.ask(['--timeout-min', bad]);
    assert.equal(r.status, 64, r.stderr);
    assert.match(r.stderr, /--timeout-min/);
    assert.ok(!fs.existsSync(f.called));
  }
  const codex = f.ask(['--timeout-min', '45'], { family: ['--family', 'sol'] });
  assert.equal(codex.status, 64, codex.stderr);
  assert.match(codex.stderr, /--timeout-min sets agy's print timeout; sol resolves to/);
  assert.ok(!fs.existsSync(f.vendorCalled));
});

test('an agy build stopped by its print timeout says so in plain words and in --json; another exit 3 keeps its message', (t) => {
  const f = fixture(t);
  for (const [kind, args, minutes] of [['print-timeout', [], 30], ['print-timeout-result', ['--timeout-min', '45'], 45]]) {
    f.fakeAgy(kind);
    const r = f.ask(args);
    assert.equal(r.status, 4, r.stderr);
    const doc = JSON.parse(r.stdout);
    const said = `agy builder stopped at its ${minutes}-minute limit (--timeout-min to raise it). Inspect the worktree before retrying because edits may remain.`;
    assert.equal(doc.error, said, kind);
    assert.equal(doc.timedOut, true, kind);
    assert.equal(doc.answer, null, kind);
    assertBuild(doc.build, { completed: false }, kind);
    assert.ok(r.stderr.includes(`ask-model: ${said}\n`), r.stderr);
    assert.doesNotMatch(r.stderr + r.stdout, new RegExp(diagnostic));
  }
  f.fakeAgy('exit-three');
  const other = f.ask([]);
  assert.equal(other.status, 4, other.stderr);
  const doc = JSON.parse(other.stdout);
  assert.match(doc.error, /^agy builder failed \(exit 3\): AGY_ERROR DEADLINE_EXCEEDED\. Inspect the worktree/);
  assert.ok(!Object.hasOwn(doc, 'timedOut'));
  f.fakeAgy('nonzero');
  const seven = JSON.parse(f.ask([]).stdout);
  assert.match(seven.error, /^agy builder failed \(exit 7\)/);
  assert.ok(!Object.hasOwn(seven, 'timedOut'));
  f.fakeAgy();
  assert.ok(!Object.hasOwn(JSON.parse(f.ask([]).stdout), 'timedOut'));
});

test('a failed agy build names the status code on agy\'s own AGY_ERROR line and nothing else from its output', (t) => {
  const f = fixture(t);
  const inspect = 'Inspect the worktree before retrying because edits may remain.';
  for (const [kind, said] of [
    ['agy-error', `agy builder failed (exit 3): AGY_ERROR UNAVAILABLE. ${inspect}`],
    ['agy-error-status', `agy builder did not report a successful result: AGY_ERROR RESOURCE_EXHAUSTED. ${inspect}`],
    ['agy-error-quota', `agy builder failed (exit 3): AGY_ERROR RESOURCE_EXHAUSTED (code 429). ${inspect}`],
    ...[0, 1, 2, 3, 4, 5].map((i) => [`agy-error-bad-${i}`, `agy builder failed (exit 3). ${inspect}`]),
    ['nonzero', `agy builder failed (exit 7). ${inspect}`],
  ]) {
    f.fakeAgy(kind);
    const r = f.ask([]);
    assert.equal(r.status, 4, r.stderr);
    const doc = JSON.parse(r.stdout);
    assert.equal(doc.error, said, kind);
    assert.ok(r.stderr.includes(`ask-model: ${said}\n`), r.stderr);
    assert.ok(!Object.hasOwn(doc, 'timedOut'), kind);
    assertBuild(doc.build, { completed: false }, kind);
    assert.doesNotMatch(r.stderr + r.stdout, new RegExp(diagnostic, 'i'), kind);
    assert.doesNotMatch(r.stderr + r.stdout, /PERMISSION_DENIED|quota|XXXXX|YYYYY|4290000000/, kind);
  }
  f.fakeAgy('agy-error');
  const plain = f.ask([], { json: false });
  assert.equal(plain.status, 4, plain.stderr);
  assert.ok(plain.stderr.includes(`ask-model: agy builder failed (exit 3): AGY_ERROR UNAVAILABLE. ${inspect}\n`), plain.stderr);
  assert.doesNotMatch(plain.stderr + plain.stdout, new RegExp(diagnostic, 'i'));
});
