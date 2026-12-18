/**
 * ask-model --build on a codex family: the workspace-write argv, the thread id from the JSONL stream, --resume, the
 * completed signal and every failure, cancellation, and the refusals before codex starts. Offline only: ask-model from
 * this checkout against a fake codex on PATH with a temp HOME. No model CLI is started.
 */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { tempDir } from './fixtures/cleanup.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const ASK = path.join(ROOT, 'tools', 'ask-model.mjs');
const MODELS = JSON.parse(fs.readFileSync(path.join(ROOT, 'models.default.json'), 'utf8')).models;
const SOL = MODELS.sol;
const PREAMBLE = 'You are the implementer for this task. Do not invoke other models, delegate, or run reviews or grades. '
  + 'Do not push, open a pull request, or merge. Follow the task and report what you changed and checked.\n\n';
const BRIEF = '-Fixture brief.\nSecond line.\n';
const THREAD = '0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
const OTHER_THREAD = '0199a1b2-c3d4-7e5f-8a9b-ffffffffffff';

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
  const dir = fs.realpathSync.native(tempDir('acs-build-codex-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const home = path.join(dir, 'home');
  const work = path.join(dir, 'work');
  const stubs = path.join(dir, 'stubs');
  const tmp = path.join(dir, 'tmp');
  for (const d of [home, work, stubs, tmp]) fs.mkdirSync(d);
  const env = { HOME: home, PATH: `${stubs}:/usr/bin:/bin`, TMPDIR: tmp, GIT_CONFIG_NOSYSTEM: '1' };
  assert.equal(spawnSync('/usr/bin/git', ['init', '-q'], { cwd: work, env }).status, 0);
  fs.writeFileSync(path.join(work, 'source.txt'), 'original');
  // A default that differs from workspace-write: every build argv must pin its own sandbox.
  fs.mkdirSync(path.join(home, '.codex'));
  fs.writeFileSync(path.join(home, '.codex', 'config.toml'), 'sandbox_mode = "danger-full-access"\n');
  const prompt = path.join(dir, 'brief.md');
  fs.writeFileSync(prompt, BRIEF);
  const marks = { call: path.join(dir, 'codex-call.json'), mcp: path.join(dir, 'codex-mcp'), ready: path.join(dir, 'codex-ready'), other: path.join(dir, 'other-cli') };
  fs.writeFileSync(path.join(stubs, 'codex'), `#!${process.execPath}
const fs = require('node:fs');
const argv = process.argv.slice(2);
if (argv[0] === 'mcp') { fs.writeFileSync(${JSON.stringify(marks.mcp)}, JSON.stringify(argv)); console.log('[]'); process.exit(0); }
const kind = process.env.FAKE_CODEX || 'success';
const devNull = fs.statSync('/dev/null');
const stdin = fs.fstatSync(0);
fs.writeFileSync(${JSON.stringify(marks.call)}, JSON.stringify({ argv, cwd: process.cwd(), builder: process.env.ACS_BUILDER ?? null,
  stdinIsDevNull: stdin.rdev === devNull.rdev && stdin.isCharacterDevice() }));
if (argv.includes('read-only')) { console.log('fixture answer'); process.exit(0); }
const out = argv[argv.indexOf('-o') + 1];
const ev = (e) => console.log(JSON.stringify(e));
if (!kind.startsWith('sub-')) fs.writeFileSync('source.txt', 'codex fixture edit');
if (kind === 'sub-edit' || kind === 'sub-commit' || kind === 'sub-init' || kind === 'sub-broken') {
  const { spawnSync } = require('node:child_process');
  if (kind === 'sub-init' && spawnSync('/usr/bin/git', ['-c', 'protocol.file.allow=always', 'submodule', 'update', '-q', '--init']).status) process.exit(92);
  fs.writeFileSync('sub/inner.txt', 'edited inside the submodule');
  if (kind === 'sub-commit' && spawnSync('/usr/bin/git', ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-q', '-am', 'Inside'], { cwd: 'sub' }).status) process.exit(91);
}
if (kind.startsWith('commit')) {
  const { spawnSync } = require('node:child_process');
  fs.writeFileSync('added.txt', 'new file');
  const git = (...a) => { if (spawnSync('/usr/bin/git', ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', ...a]).status) process.exit(91); };
  git('add', 'source.txt', 'added.txt');
  git('commit', '-q', '-m', 'Builder fixture commit');
  fs.writeFileSync('scratch.txt', 'left uncommitted');
}
const thread = kind === 'bad-thread' ? 'not a thread id!' : kind === 'name-thread' ? 'missing-thread'
  : kind === 'upper-thread' ? ${JSON.stringify(THREAD.toUpperCase())} : kind === 'other-thread' ? ${JSON.stringify(OTHER_THREAD)} : ${JSON.stringify(THREAD)};
if (kind !== 'no-thread') ev({ type: 'thread.started', thread_id: thread });
ev({ type: 'turn.started' });
console.log('a line that is not JSON');
ev({ type: 'item.completed', item: { id: 'item_0', type: 'file_change', changes: [{ path: 'source.txt', kind: 'update' }], status: 'completed' } });
if (kind === 'declined') ev({ type: 'item.completed', item: { id: 'item_1', type: 'command_execution', command: 'git push secret-canary', status: 'declined' } });
const emit = () => {
  if (kind === 'turn-failed' || kind === 'turn-failed-zero') {
    ev({ type: 'turn.failed', error: { message: 'fixture turn failure' } });
    process.exitCode = kind === 'turn-failed' ? 1 : 0;
    return;
  }
  if (kind === 'nonzero') { console.error('fixture stderr'); process.exitCode = 3; return; }
  if (kind !== 'empty' && kind !== 'commit-empty' && kind !== 'no-output-file') fs.writeFileSync(out, 'fixture answer\\n');
  if (kind === 'empty' || kind === 'commit-empty') fs.writeFileSync(out, '  \\n');
  ev({ type: 'item.completed', item: { id: 'item_2', type: 'agent_message', text: 'fixture answer' } });
  if (kind !== 'no-turn-completed') ev({ type: 'turn.completed', usage: { input_tokens: 1, output_tokens: 1 } });
};
if (kind === 'cancel') {
  const wait = setInterval(() => {}, 1000);
  process.on('SIGTERM', () => {
    clearInterval(wait);
    fs.appendFileSync('source.txt', ' after SIGTERM');
    emit();
  });
  fs.writeFileSync(${JSON.stringify(marks.ready)}, 'ready');
} else emit();
`, { mode: 0o700 });
  for (const cli of ['agy', 'claude', 'grok']) fs.writeFileSync(path.join(stubs, cli), `#!/bin/sh\ntouch "${marks.other}"\nexit 93\n`, { mode: 0o700 });
  const flags = (args, { family = ['--family', 'sol'], build = true, cwd = work }) =>
    [...family, '--prompt-file', prompt, ...(build ? ['--build'] : []), ...(cwd ? ['--cwd', cwd] : []), '--json', ...args];
  const ask = (args, { kind = 'success', ...opts } = {}) => {
    for (const m of Object.values(marks)) fs.rmSync(m, { force: true });
    const r = spawnSync(process.execPath, [ASK, ...flags(args, opts)], { cwd: work, env: { ...env, FAKE_CODEX: kind }, encoding: 'utf8', timeout: 15_000 });
    assert.ifError(r.error);
    return r;
  };
  const askAsync = (kind, extraEnv = {}) => {
    for (const m of Object.values(marks)) fs.rmSync(m, { force: true });
    return spawn(process.execPath, [ASK, ...flags(['--effort', 'medium'], {})], { cwd: work, env: { ...env, FAKE_CODEX: kind, ...extraEnv }, stdio: ['ignore', 'pipe', 'pipe'] });
  };
  const started = () => Object.entries(marks).filter(([k, m]) => k !== 'ready' && fs.existsSync(m)).map(([k]) => k);
  const call = () => JSON.parse(fs.readFileSync(marks.call, 'utf8'));
  const setRoles = (doc) => {
    fs.mkdirSync(path.join(home, '.agent-config-studio'), { recursive: true });
    fs.writeFileSync(path.join(home, '.agent-config-studio', 'roles.json'), JSON.stringify({ version: 1, ...doc }));
  };
  const gitIn = (...a) => {
    const r = spawnSync('/usr/bin/git', ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', ...a], { cwd: work, env, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  return { ask, askAsync, started, call, setRoles, work, home, tmp, stubs, dir, marks, prompt, env, gitIn };
}

test('a codex family builds with workspace-write from the worktree root, stdin closed, and reports its thread', (t) => {
  const f = fixture(t);
  const r = f.ask(['--effort', 'high']);
  assert.equal(r.status, 0, r.stderr);
  const doc = JSON.parse(r.stdout);
  assert.equal(doc.family, 'sol');
  assert.equal(doc.id, SOL);
  assert.equal(doc.effort, 'high');
  assert.equal(doc.mode, 'build');
  assert.equal(doc.error, null);
  assert.equal(doc.answer, 'fixture answer');
  assertBuild(doc.build, { completed: true, git: KNOWN_GIT });
  assert.equal(doc.threadId, THREAD);
  assert.deepEqual(doc.served, { requested: SOL, id: SOL, verified: false });
  assert.ok(!Object.hasOwn(doc, 'denied'));
  assert.equal(fs.readFileSync(path.join(f.work, 'source.txt'), 'utf8'), 'codex fixture edit');
  const { argv, cwd, stdinIsDevNull } = f.call();
  assert.equal(cwd, f.work);
  assert.equal(stdinIsDevNull, true);
  const out = argv[argv.indexOf('-o') + 1];
  assert.deepEqual(argv, ['exec', '--skip-git-repo-check', '--sandbox', 'workspace-write', '-m', SOL, '-c', 'model_reasoning_effort=high',
    '--json', '-o', out, PREAMBLE + '\n' + BRIEF]);
  assert.equal(path.dirname(path.dirname(out)), f.tmp, 'the result file sits in a private folder under TMPDIR');
  assert.deepEqual(fs.readdirSync(f.tmp), [], 'the result folder is removed after the call');
  assert.match(r.stderr, /codex does not report which model answered; .* was requested \(unverified\)/);
  assert.ok(!f.started().includes('other'));
  const medium = f.ask(['--effort', 'medium']);
  assert.equal(medium.status, 0, medium.stderr);
  const mediumArgv = f.call().argv;
  assert.deepEqual(mediumArgv, ['exec', '--skip-git-repo-check', '--sandbox', 'workspace-write', '-m', SOL, '-c', 'model_reasoning_effort=medium',
    '--json', '-o', mediumArgv[mediumArgv.indexOf('-o') + 1], PREAMBLE + '\n' + BRIEF]);
});

test('an empty effort passes no effort flag, and --role builder resolves a codex builder', (t) => {
  const f = fixture(t);
  const r = f.ask(['--effort', '']);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(!f.call().argv.includes('-c'));
  assert.equal(JSON.parse(r.stdout).effort, null);
  f.setRoles({ roles: { builder: { use: [{ family: 'sol', effort: 'xhigh' }] } } });
  const role = f.ask([], { family: ['--role', 'builder'] });
  assert.equal(role.status, 0, role.stderr);
  const doc = JSON.parse(role.stdout);
  assert.equal(doc.family, 'sol');
  assert.equal(doc.effort, 'xhigh');
  assert.equal(f.call().argv[f.call().argv.indexOf('-c') + 1], 'model_reasoning_effort=xhigh');
});

test('--resume continues the saved thread and pins workspace-write on the resumed run', (t) => {
  const f = fixture(t);
  for (const effort of ['medium', 'high', '']) {
    const r = f.ask(['--effort', effort, '--resume', THREAD]);
    assert.equal(r.status, 0, r.stderr);
    const doc = JSON.parse(r.stdout);
    assertBuild(doc.build, { completed: true, git: KNOWN_GIT });
    assert.equal(doc.threadId, THREAD);
    const { argv, stdinIsDevNull } = f.call();
    assert.equal(stdinIsDevNull, true);
    const out = argv[argv.indexOf('-o') + 1];
    assert.deepEqual(argv, ['exec', '--skip-git-repo-check', '--sandbox', 'workspace-write', 'resume', THREAD, '-m', SOL,
      ...(effort ? ['-c', `model_reasoning_effort=${effort}`] : []), '--json', '-o', out, PREAMBLE + '\n' + BRIEF], `effort ${JSON.stringify(effort)}`);
    assert.ok(!argv.some((a) => a.startsWith('model_reasoning_effort=') && !effort), 'no empty effort override on resume');
  }
});

test('a resume whose stream reports another thread or none fails with an incomplete build record', (t) => {
  const f = fixture(t);
  for (const [kind, threadId] of [['other-thread', OTHER_THREAD], ['no-thread', null]]) {
    const r = f.ask(['--effort', 'medium', '--resume', THREAD], { kind });
    assert.equal(r.status, 4, `${kind}: ${r.stderr}`);
    const doc = JSON.parse(r.stdout);
    assert.match(doc.error, new RegExp(`^codex resumed thread ${threadId ?? '\\(none\\)'}, not the requested ${THREAD}\\. Inspect the worktree before retrying`), kind);
    assert.equal(doc.answer, null, kind);
    assertBuild(doc.build, { completed: false, git: KNOWN_GIT }, kind);
    assert.equal(doc.threadId, threadId, kind);
    assert.deepEqual(fs.readdirSync(f.tmp), [], kind);
  }
  const fresh = f.ask(['--effort', 'medium'], { kind: 'other-thread' });
  assert.equal(fresh.status, 0, `a fresh build takes whatever thread codex starts: ${fresh.stderr}`);
  assert.equal(JSON.parse(fresh.stdout).threadId, OTHER_THREAD);
});

test('every unsuccessful run fails with an incomplete build record and says to inspect the worktree', (t) => {
  const f = fixture(t);
  for (const [kind, error] of [
    ['turn-failed', /^codex builder failed \(exit 1\): fixture turn failure\. Inspect the worktree before retrying/],
    ['turn-failed-zero', /^codex builder's turn failed: fixture turn failure\. Inspect the worktree/],
    ['nonzero', /^codex builder failed \(exit 3\)\. Inspect the worktree/],
    ['no-turn-completed', /^codex builder did not report a completed turn\. Inspect the worktree/],
    ['empty', /^codex returned an empty answer\. Inspect the worktree/],
    ['no-output-file', /^codex returned an empty answer\. Inspect the worktree/],
  ]) {
    const r = f.ask(['--effort', 'medium'], { kind });
    assert.equal(r.status, 4, `${kind}: ${r.stderr}`);
    const doc = JSON.parse(r.stdout);
    assert.match(doc.error, error, kind);
    assert.equal(doc.answer, null, kind);
    assertBuild(doc.build, { completed: false, answerMissing: kind === 'empty' || kind === 'no-output-file', git: KNOWN_GIT }, kind);
    assert.equal(doc.threadId, THREAD, `${kind}: the thread is kept so the caller can resume or inspect it`);
    assert.deepEqual(fs.readdirSync(f.tmp), [], kind);
  }
});

test('a missing or malformed thread id is reported as null, never passed through', (t) => {
  const f = fixture(t);
  for (const kind of ['no-thread', 'bad-thread', 'name-thread', 'upper-thread']) {
    const r = f.ask(['--effort', 'medium'], { kind });
    assert.equal(r.status, 0, r.stderr);
    const doc = JSON.parse(r.stdout);
    assert.equal(doc.threadId, null, kind);
    assert.ok(!r.stdout.includes('not a thread id') && !r.stdout.includes('missing-thread'), kind);
  }
});

test('a declined command is listed as denied without its command text', (t) => {
  const f = fixture(t);
  const r = f.ask(['--effort', 'medium'], { kind: 'declined' });
  assert.equal(r.status, 0, r.stderr);
  const doc = JSON.parse(r.stdout);
  assert.deepEqual(doc.denied, ['command_execution: declined']);
  assertBuild(doc.build, { completed: true, git: KNOWN_GIT });
  assert.doesNotMatch(r.stdout + r.stderr, /secret-canary/);
  assert.match(r.stderr, /ask-model: codex: denied command_execution: declined/);
});

test('cancellation stops the codex process group and fails even if it exits zero after editing', async (t) => {
  const f = fixture(t);
  const child = f.askAsync('cancel');
  t.after(() => child.kill('SIGKILL'));
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (chunk) => { stdout += chunk; });
  child.stderr.on('data', (chunk) => { stderr += chunk; });
  const finished = new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (code, signal) => resolve({ code, signal }));
  });
  for (let attempt = 0; attempt < 300 && !fs.existsSync(f.marks.ready); attempt++) await delay(10);
  assert.ok(fs.existsSync(f.marks.ready), stderr);
  assert.ok(child.kill('SIGTERM'));
  assert.deepEqual(await finished, { code: 4, signal: null }, stderr);
  const doc = JSON.parse(stdout);
  assert.match(doc.error, /^codex builder cancelled by SIGTERM\. Inspect the worktree before retrying/);
  assert.equal(doc.answer, null);
  assertBuild(doc.build, { completed: false, git: KNOWN_GIT });
  assert.equal(fs.readFileSync(path.join(f.work, 'source.txt'), 'utf8'), 'codex fixture edit after SIGTERM');
  assert.deepEqual(fs.readdirSync(f.tmp), []);
});

test('refusals exit 64 before codex starts', (t) => {
  const f = fixture(t);
  const alias = path.join(path.dirname(f.work), 'alias');
  fs.symlinkSync(f.work, alias);
  const cases = [
    ['--allow-command with a codex family', ['--allow-command', 'node test.cjs'], {},
      /--allow-command is only for an agy build; sol resolves to "gpt-[^"]+" \(codex\), whose workspace-write sandbox governs commands/],
    ['--resume without --build', ['--resume', THREAD], { build: false }, /--resume is only for --build/],
    ['--resume with an agy family', ['--resume', THREAD], { family: ['--family', 'neon'] }, /--resume continues a codex builder's thread; neon resolves to "gemini-[^"]+" \(agy\)/],
    ['--resume with a malformed id', ['--resume', 'bad id!'], {}, /--resume takes a codex thread id/],
    ['--resume with an uppercase id', ['--resume', THREAD.toUpperCase()], {}, /--resume takes a codex thread id/],
    ['--resume with a thread name', ['--resume', 'missing-thread'], {}, /--resume takes a codex thread id/],
    ['--resume with a truncated id', ['--resume', THREAD.slice(0, 13)], {}, /--resume takes a codex thread id/],
    ['--resume with an id that has an extra group', ['--resume', `${THREAD}-0000`], {}, /--resume takes a codex thread id/],
    ['--resume with no value', ['--resume'], {}, /--resume needs a value/],
    ['--resume twice', ['--resume', THREAD, '--resume', THREAD], {}, /--resume given twice/],
    ['a claude family', [], { family: ['--family', 'fable'] }, /--build runs the agy or codex builder; fable resolves to "claude-[^"]+" \(claude\)/],
    ['no --cwd', [], { cwd: null }, /explicit --cwd/],
    ['an alias --cwd', [], { cwd: alias }, /canonical Git worktree root/],
  ];
  for (const [label, args, opts, message] of cases) {
    const r = f.ask(args, opts);
    assert.equal(r.status, 64, `${label}: ${r.stderr}`);
    assert.match(r.stderr, message, label);
    assert.equal(r.stdout, '', label);
    assert.deepEqual(f.started(), [], `${label}: no CLI was started`);
  }
});

test('a --cwd below the worktree root is refused before codex runs', (t) => {
  const f = fixture(t);
  const nested = path.join(f.work, 'nested');
  fs.mkdirSync(nested);
  const r = f.ask(['--effort', 'medium'], { cwd: nested });
  assert.equal(r.status, 4, r.stderr);
  assert.match(JSON.parse(r.stdout).error, /--build requires a canonical Git worktree root in --cwd, so codex was not run/);
  assert.deepEqual(f.started(), []);
});

test('a build that commits and answers nothing exits 4 with answerMissing and a git report of its commit', (t) => {
  const f = fixture(t);
  f.gitIn('add', 'source.txt');
  f.gitIn('commit', '-q', '-m', 'Base');
  const base = f.gitIn('rev-parse', 'HEAD');
  const r = f.ask(['--effort', 'medium'], { kind: 'commit-empty' });
  assert.equal(r.status, 4, r.stderr);
  const doc = JSON.parse(r.stdout);
  assert.match(doc.error, /^codex returned an empty answer\. Inspect the worktree/);
  assert.equal(doc.answer, null);
  const head = f.gitIn('rev-parse', 'HEAD');
  assert.notEqual(head, base);
  assert.deepEqual(doc.build, {
    execution: 'native', completed: false, answerMissing: true,
    git: { headBefore: base, headAfter: head, commits: [{ sha: head, subject: 'Builder fixture commit' }],
      files: ['added.txt', 'source.txt'], dirty: true, uncommitted: ['?? scratch.txt'] },
  });
});

test('a successful build carries the same git report, and an unborn branch counts every committed file', (t) => {
  const f = fixture(t);
  const r = f.ask(['--effort', 'medium'], { kind: 'commit' });
  assert.equal(r.status, 0, r.stderr);
  const doc = JSON.parse(r.stdout);
  assert.equal(doc.answer, 'fixture answer');
  const head = f.gitIn('rev-parse', 'HEAD');
  assert.deepEqual(doc.build, {
    execution: 'native', completed: true,
    git: { headBefore: null, headAfter: head, commits: [{ sha: head, subject: 'Builder fixture commit' }],
      files: ['added.txt', 'source.txt'], dirty: true, uncommitted: ['?? scratch.txt'] },
  });
  assert.equal(f.call().builder, '1', 'the codex child runs with ACS_BUILDER set');
});

test('a build that commits nothing reports an unmoved HEAD and its uncommitted edits', (t) => {
  const f = fixture(t);
  f.gitIn('add', 'source.txt');
  f.gitIn('commit', '-q', '-m', 'Base');
  const base = f.gitIn('rev-parse', 'HEAD');
  const r = f.ask(['--effort', 'medium']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).build.git,
    { headBefore: base, headAfter: base, commits: [], files: [], dirty: true, uncommitted: ['M source.txt'] });
});

test('under ACS_BUILDER, ask-model refuses every call with a message to the builder and starts no CLI', (t) => {
  const f = fixture(t);
  for (const [label, args, opts] of [['a build', ['--effort', 'medium'], {}], ['a plain ask', [], { build: false, cwd: null }]]) {
    const r = spawnSync(process.execPath, [ASK, ...(opts.build === false ? ['--family', 'sol', '--prompt-file', path.join(path.dirname(f.work), 'brief.md'), '--json']
      : ['--family', 'sol', '--prompt-file', path.join(path.dirname(f.work), 'brief.md'), '--build', '--cwd', f.work, '--json', ...args])],
    { cwd: f.work, env: { HOME: path.join(path.dirname(f.work), 'home'), PATH: `${path.join(path.dirname(f.work), 'stubs')}:/usr/bin:/bin`, TMPDIR: f.tmp, ACS_BUILDER: '1' }, encoding: 'utf8' });
    assert.equal(r.status, 4, `${label}: ${r.stderr}`);
    assert.equal(r.stdout, '', label);
    assert.match(r.stderr, /^ask-model: you are running as a builder \(ACS_BUILDER is set\), and builders do not ask other models or run reviews: the orchestrator does that after you finish\. Finish your task, commit your work, and report what you changed and checked\.\n$/, label);
    assert.deepEqual(f.started(), [], `${label}: no CLI was started`);
  }
});

test('a build that changes only a submodule is reported dirty, naming the submodule, checked out before or not', (t) => {
  for (const kind of ['sub-edit', 'sub-commit', 'sub-init', 'sub-broken']) {
    const f = fixture(t);
    const inner = path.join(path.dirname(f.work), 'inner');
    fs.mkdirSync(inner);
    const gitAt = (cwd, ...a) => {
      const r = spawnSync('/usr/bin/git', ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', '-c', 'protocol.file.allow=always', ...a],
        { cwd, env: { HOME: path.join(path.dirname(f.work), 'home'), PATH: '/usr/bin:/bin', GIT_CONFIG_NOSYSTEM: '1' }, encoding: 'utf8' });
      assert.equal(r.status, 0, r.stderr);
      return r.stdout.trim();
    };
    gitAt(inner, 'init', '-q');
    fs.writeFileSync(path.join(inner, 'inner.txt'), 'inner');
    gitAt(inner, 'add', 'inner.txt');
    gitAt(inner, 'commit', '-q', '-m', 'Inner');
    gitAt(f.work, 'submodule', 'add', '-q', inner, 'sub');
    gitAt(f.work, 'add', 'source.txt');
    gitAt(f.work, 'commit', '-q', '-m', 'Base');
    if (kind === 'sub-init') {
      gitAt(f.work, 'submodule', 'deinit', '-q', '-f', 'sub');
      assert.deepEqual(fs.readdirSync(path.join(f.work, 'sub')), [], 'the submodule starts not checked out');
    }
    // A checkout whose repository cannot be found: its .git names a gitdir that does not exist.
    if (kind === 'sub-broken') fs.writeFileSync(path.join(f.work, 'sub', '.git'), `gitdir: ${path.join(path.dirname(f.work), 'no-such-gitdir')}\n`);
    const base = gitAt(f.work, 'rev-parse', 'HEAD');
    const r = f.ask(['--effort', 'medium'], { kind });
    assert.equal(r.status, 0, `${kind}: ${r.stderr}`);
    assert.deepEqual(JSON.parse(r.stdout).build.git,
      { headBefore: base, headAfter: base, commits: [], files: [], dirty: true, uncommitted: ['M sub'] }, kind);
  }
});

test('assertBuild rejects a build record whose git report is empty, a list or a string', () => {
  for (const git of [{}, [], 'placeholder', { headBefore: null, headAfter: null, commits: [], files: [], dirty: 'no', uncommitted: [] }]) {
    assert.throws(() => assertBuild({ execution: 'native', completed: true, git }, { completed: true }), assert.AssertionError, JSON.stringify(git));
  }
});

const readBuildLog = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : []);
const sha256File = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

test('a codex build appends one build-log line on success and on failure, and skips logging when the child never starts', (t) => {
  const f = fixture(t);
  const logFile = path.join(f.home, '.agent-config-studio', 'review-log', 'build-log.jsonl');
  f.gitIn('add', 'source.txt');
  f.gitIn('commit', '-q', '-m', 'Base');
  const base = f.gitIn('rev-parse', 'HEAD');
  const branch = f.gitIn('symbolic-ref', '--short', 'HEAD');
  const expectedHash = sha256File(f.prompt);

  // Preflight refusal before codex starts logs nothing.
  const nested = path.join(f.work, 'nested');
  fs.mkdirSync(nested);
  const refused = f.ask(['--effort', 'medium'], { cwd: nested });
  assert.equal(refused.status, 4, refused.stderr);
  assert.deepEqual(readBuildLog(logFile), []);

  // Clean build appends exactly one line with all plan fields.
  fs.rmSync(nested, { recursive: true, force: true });
  const ok = f.ask(['--effort', 'high', '--goal', 'keep changes', '--stage', 'fix'], { kind: 'commit' });
  assert.equal(ok.status, 0, ok.stderr);
  const head1 = f.gitIn('rev-parse', 'HEAD');
  let lines = readBuildLog(logFile);
  assert.equal(lines.length, 1);
  assert.equal(typeof lines[0].ts, 'string');
  assert.ok(!Number.isNaN(Date.parse(lines[0].ts)), lines[0].ts);
  assert.ok(Number.isSafeInteger(lines[0].durationMs) && lines[0].durationMs > 0);
  assert.deepEqual({ ...lines[0], ts: null }, {
    ts: null,
    durationMs: lines[0].durationMs,
    goal: 'keep changes', stage: 'fix',
    family: 'sol',
    model: SOL,
    effort: 'high',
    route: 'codex',
    cwd: f.work,
    branch,
    briefHash: expectedHash,
    threadId: THREAD,
    exitCode: 0,
    completed: true,
    answerMissing: false,
    git: {
      headBefore: base,
      headAfter: head1,
      commits: [{ sha: head1, subject: 'Builder fixture commit' }],
      files: ['added.txt', 'source.txt'],
      dirty: true,
      uncommitted: ['?? scratch.txt'],
    },
  });

  // Failed builds also append one line each (nonzero and answerMissing).
  const failed = f.ask(['--effort', 'medium'], { kind: 'nonzero' });
  assert.equal(failed.status, 4, failed.stderr);
  const empty = f.ask(['--effort', 'medium'], { kind: 'empty' });
  assert.equal(empty.status, 4, empty.stderr);
  lines = readBuildLog(logFile);
  assert.equal(lines.length, 3);
  assert.equal(lines[1].exitCode, 4);
  assert.equal(lines[1].completed, false);
  assert.equal(lines[1].answerMissing, false);
  assert.equal(lines[1].route, 'codex');
  assert.equal(lines[1].threadId, THREAD);
  assert.equal(lines[2].exitCode, 4);
  assert.equal(lines[2].completed, false);
  assert.equal(lines[2].answerMissing, true);
  assert.equal(lines[2].route, 'codex');
});

test('build-log path resolves beside the review log and an unwritable log folder warns without changing exit or stdout', (t) => {
  // ~/.claude/review-log/ when ACS review-log/ does not exist.
  const f1 = fixture(t);
  const claudeDir = path.join(f1.home, '.claude', 'review-log');
  fs.mkdirSync(claudeDir, { recursive: true });
  assert.equal(f1.ask(['--effort', 'medium']).status, 0);
  assert.equal(readBuildLog(path.join(claudeDir, 'build-log.jsonl')).length, 1);

  // Legacy ~/.claude/review-log.jsonl when neither review-log/ folder exists.
  const f2 = fixture(t);
  fs.mkdirSync(path.join(f2.home, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(f2.home, '.claude', 'review-log.jsonl'), '');
  assert.equal(f2.ask(['--effort', 'medium']).status, 0);
  assert.equal(readBuildLog(path.join(f2.home, '.claude', 'build-log.jsonl')).length, 1);

  // Unwritable log folder: exit code and stdout unchanged, warning on stderr.
  const f3 = fixture(t);
  const logDir = path.join(f3.home, '.agent-config-studio', 'review-log');
  fs.mkdirSync(logDir, { recursive: true });
  fs.chmodSync(logDir, 0o500);
  let r;
  try {
    r = f3.ask(['--effort', 'medium']);
  } finally {
    fs.chmodSync(logDir, 0o700);
  }
  assert.equal(r.status, 0, r.stderr);
  const doc = JSON.parse(r.stdout);
  assert.equal(doc.answer, 'fixture answer');
  assertBuild(doc.build, { completed: true, git: KNOWN_GIT });
  assert.match(r.stderr, /warning: could not append to build log/i);
});

test('--record-build appends a native-subagent line from head-before to HEAD without running a model, and refuses under ACS_BUILDER', (t) => {
  const f = fixture(t);
  const logFile = path.join(f.home, '.agent-config-studio', 'review-log', 'build-log.jsonl');
  f.gitIn('add', 'source.txt');
  f.gitIn('commit', '-q', '-m', 'Base');
  const base = f.gitIn('rev-parse', 'HEAD');
  fs.writeFileSync(path.join(f.work, 'feature.txt'), 'implemented\n');
  f.gitIn('add', 'feature.txt');
  f.gitIn('commit', '-q', '-m', 'Phase 1 commit');
  const head = f.gitIn('rev-parse', 'HEAD');
  const branch = f.gitIn('symbolic-ref', '--short', 'HEAD');

  // Refuses under ACS_BUILDER without logging.
  const blocked = spawnSync(process.execPath, [
    ASK, '--record-build', '--family', 'opus', '--cwd', f.work, '--head-before', base, '--prompt-file', f.prompt, '--effort', 'xhigh',
  ], { cwd: f.work, env: { ...f.env, ACS_BUILDER: '1' }, encoding: 'utf8', timeout: 15_000 });
  assert.equal(blocked.status, 4, blocked.stderr);
  assert.equal(blocked.stdout, '');
  assert.match(blocked.stderr, /ACS_BUILDER is set/);
  assert.deepEqual(readBuildLog(logFile), []);
  assert.deepEqual(f.started(), []);

  // Without --outcome, --record-build never claims an outcome: completed and exitCode are null, answerMissing and outcome omitted.
  const rec = spawnSync(process.execPath, [
    ASK, '--record-build', '--goal', 'keep changes', '--stage', 'resume', '--duration-ms', '0', '--family', 'opus', '--cwd', f.work, '--head-before', base, '--prompt-file', f.prompt, '--effort', 'xhigh',
  ], { cwd: f.work, env: f.env, encoding: 'utf8', timeout: 15_000 });
  assert.equal(rec.status, 0, rec.stderr);
  assert.deepEqual(f.started(), [], 'no model CLI is started');
  const lines = readBuildLog(logFile);
  assert.equal(lines.length, 1);
  assert.equal(typeof lines[0].ts, 'string');
  assert.ok(!Number.isNaN(Date.parse(lines[0].ts)), lines[0].ts);
  assert.deepEqual({ ...lines[0], ts: null }, {
    ts: null,
    goal: 'keep changes', stage: 'resume', durationMs: 0,
    family: 'opus',
    model: MODELS.opus,
    effort: 'xhigh',
    route: 'native-subagent',
    cwd: f.work,
    branch,
    briefHash: sha256File(f.prompt),
    exitCode: null,
    completed: null,
    git: {
      headBefore: base,
      headAfter: head,
      commits: [{ sha: head, subject: 'Phase 1 commit' }],
      files: ['feature.txt'],
      dirty: false,
      uncommitted: [],
    },
  });
  assert.ok(!Object.hasOwn(lines[0], 'threadId'));
  assert.ok(!Object.hasOwn(lines[0], 'answerMissing'));
  assert.ok(!Object.hasOwn(lines[0], 'outcome'));

  // Explicit --outcome completed|failed|interrupted records the stated outcome without inventing exitCode or answerMissing.
  for (const [outcome, expectedCompleted] of [['completed', true], ['failed', false], ['interrupted', false]]) {
    const out = spawnSync(process.execPath, [
      ASK, '--record-build', '--family', 'opus', '--cwd', f.work, '--head-before', base, '--prompt-file', f.prompt, '--effort', 'xhigh', '--outcome', outcome, '--json',
    ], { cwd: f.work, env: f.env, encoding: 'utf8', timeout: 15_000 });
    assert.equal(out.status, 0, `${outcome}: ${out.stderr}`);
    const parsed = JSON.parse(out.stdout);
    assert.equal(parsed.outcome, outcome, outcome);
    assert.equal(parsed.completed, expectedCompleted, outcome);
    assert.equal(parsed.exitCode, null, outcome);
    assert.ok(!Object.hasOwn(parsed, 'answerMissing'), outcome);
  }
  assert.equal(readBuildLog(logFile).length, 4);

  // Optional --effort omitted, empty --effort "", short sha, and --json all work; unwritable log exits 4.
  const noEffort = spawnSync(process.execPath, [
    ASK, '--record-build', '--family', 'opus', '--cwd', f.work, '--head-before', base.slice(0, 7), '--prompt-file', f.prompt, '--effort', '', '--json',
  ], { cwd: f.work, env: f.env, encoding: 'utf8', timeout: 15_000 });
  assert.equal(noEffort.status, 0, noEffort.stderr);
  const jsonRec = JSON.parse(noEffort.stdout);
  assert.equal(jsonRec.effort, null);
  assert.equal(jsonRec.route, 'native-subagent');
  assert.equal(jsonRec.completed, null);
  assert.equal(jsonRec.exitCode, null);
  assert.ok(!Object.hasOwn(jsonRec, 'answerMissing'));
  assert.ok(!Object.hasOwn(jsonRec, 'goal'));
  assert.ok(!Object.hasOwn(jsonRec, 'stage'));
  assert.ok(!Object.hasOwn(jsonRec, 'durationMs'));
  assert.equal(jsonRec.git.headBefore, base, 'short sha resolves to full commit sha');
  assert.equal(readBuildLog(logFile).length, 5);

  const logDir = path.dirname(logFile);
  fs.rmSync(logFile);
  fs.chmodSync(logDir, 0o500);
  let unwritable;
  try {
    unwritable = spawnSync(process.execPath, [
      ASK, '--record-build', '--family', 'opus', '--cwd', f.work, '--head-before', base, '--prompt-file', f.prompt,
    ], { cwd: f.work, env: f.env, encoding: 'utf8', timeout: 15_000 });
  } finally {
    fs.chmodSync(logDir, 0o700);
  }
  assert.equal(unwritable.status, 4, unwritable.stderr);
  assert.match(unwritable.stderr, /could not append to build log/i);

  // Missing or invalid flags exit 64; nonexistent commit sha exits 4.
  for (const [label, args, status, pattern] of [
    ['invalid stage', ['--build', '--stage', 'bogus', '--family', 'sol', '--cwd', f.work, '--prompt-file', f.prompt], 64, /--stage takes/],
    ['invalid duration', ['--record-build', '--duration-ms', '1.5', '--family', 'opus', '--cwd', f.work, '--head-before', base, '--prompt-file', f.prompt], 64, /--duration-ms takes/],
    ['duration override', ['--build', '--duration-ms', '2', '--family', 'sol', '--cwd', f.work, '--prompt-file', f.prompt], 64, /--duration-ms is only/],
    ['missing --head-before', ['--record-build', '--family', 'opus', '--cwd', f.work, '--prompt-file', f.prompt], 64, /--record-build requires --head-before/],
    ['--head-before without --record-build', ['--family', 'opus', '--head-before', base, '--prompt-file', f.prompt], 64, /--head-before is only for --record-build/],
    ['--outcome without --record-build', ['--family', 'opus', '--outcome', 'completed', '--prompt-file', f.prompt], 64, /--outcome is only for --record-build/],
    ['invalid --outcome', ['--record-build', '--family', 'opus', '--cwd', f.work, '--head-before', base, '--prompt-file', f.prompt, '--outcome', 'bogus'], 64, /--outcome takes completed, failed or interrupted/],
    ['empty --outcome', ['--record-build', '--family', 'opus', '--cwd', f.work, '--head-before', base, '--prompt-file', f.prompt, '--outcome', ''], 64, /--outcome needs a value/],
    ['duplicate --outcome', ['--record-build', '--family', 'opus', '--cwd', f.work, '--head-before', base, '--prompt-file', f.prompt, '--outcome', 'completed', '--outcome', 'failed'], 64, /--outcome given twice/],
    ['malformed --head-before', ['--record-build', '--family', 'opus', '--cwd', f.work, '--head-before', 'not-a-sha!', '--prompt-file', f.prompt], 64, /--head-before takes a commit sha/],
    ['--record-build with --build', ['--record-build', '--build', '--family', 'sol', '--cwd', f.work, '--head-before', base, '--prompt-file', f.prompt], 64, /--record-build and --build cannot both be given/],
    ['unknown commit sha', ['--record-build', '--family', 'opus', '--cwd', f.work, '--head-before', '0'.repeat(40), '--prompt-file', f.prompt], 4, /is not a commit in/],
  ]) {
    const r = spawnSync(process.execPath, [ASK, ...args], { cwd: f.work, env: f.env, encoding: 'utf8', timeout: 15_000 });
    assert.equal(r.status, status, `${label}: ${r.stderr}`);
    assert.match(r.stderr, pattern, label);
  }
  assert.equal(readBuildLog(logFile).length, 0, 'refused --record-build calls append nothing');
});

test('a codex build interrupted during postflight git report or log write still appends one incomplete build-log line and exits with the interrupt status', async (t) => {
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    const f = fixture(t);
    const logFile = path.join(f.home, '.agent-config-studio', 'review-log', 'build-log.jsonl');
    const gitReady = path.join(f.dir, 'git-report-ready');
    fs.writeFileSync(path.join(f.stubs, 'git'), `#!${process.execPath}
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');
const argv = process.argv.slice(2);
if (process.env.PAUSE_GIT_ON_POSTFLIGHT && fs.existsSync(${JSON.stringify(f.marks.call)}) && argv.includes('status')) {
  fs.writeFileSync(${JSON.stringify(gitReady)}, 'ready');
  setInterval(() => {}, 1000);
} else {
  const r = spawnSync('/usr/bin/git', argv, { stdio: 'inherit' });
  process.exit(r.status ?? 1);
}
`, { mode: 0o700 });
    const child = f.askAsync('success', { PAUSE_GIT_ON_POSTFLIGHT: '1' });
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
    const lines = readBuildLog(logFile);
    assert.equal(lines.length, 1, `${sig}: exactly one build-log line`);
    assert.equal(lines[0].route, 'codex', sig);
    assert.equal(lines[0].completed, false, sig);
    assert.equal(lines[0].exitCode, expectedCode, sig);
    assert.match(lines[0].git.error, new RegExp(`interrupted by ${sig}`), sig);
    const doc = JSON.parse(stdout);
    assert.equal(doc.answer, null, sig);
    assert.equal(doc.build.completed, false, sig);
    assert.deepEqual(fs.readdirSync(f.tmp), [], `${sig}: temp dir cleaned`);
  }

  // Interrupt during the log write phase (after git report completes) still leaves one incomplete line and exits 143.
  const f = fixture(t);
  const logFile = path.join(f.home, '.agent-config-studio', 'review-log', 'build-log.jsonl');
  const preload = path.join(f.dir, 'interrupt-log-write.cjs');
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
  const child = f.askAsync('success', { NODE_OPTIONS: `--require=${preload}` });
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
  const lines = readBuildLog(logFile);
  assert.equal(lines.length, 1, 'exactly one build-log line on log-write interrupt');
  assert.equal(lines[0].route, 'codex');
  assert.equal(lines[0].completed, false);
  assert.equal(lines[0].exitCode, expectedCode);
  assert.deepEqual(lines[0].git, KNOWN_GIT);
  const doc = JSON.parse(stdout);
  assert.equal(doc.answer, null);
  assert.equal(doc.build.completed, false);
});

function linkedCheckout(t) {
  const f = fixture(t);
  f.gitIn('add', 'source.txt');
  f.gitIn('commit', '-qm', 'Base');
  const cwd = path.join(f.dir, 'linked checkout');
  f.gitIn('worktree', 'add', '-q', '-b', 'linked', cwd);
  const common = path.join(f.work, '.git');
  const admin = f.gitIn('-C', cwd, 'rev-parse', '--absolute-git-dir');
  const files = ['index', 'index.lock', 'HEAD', 'HEAD.lock', 'COMMIT_EDITMSG'].map(name => path.join(admin, name));
  const roots = ['objects', 'refs', 'logs'].map(name => path.join(common, name)).concat(files, path.join(admin, 'logs'));
  const redirects = ['commondir', 'gitdir', 'config.worktree'].map(name => path.join(admin, name));
  return { f, cwd, common, admin, roots, files, redirects };
}

test('only linked Codex builds and resumes receive the exact commit paths', t => {
  const { f, cwd, common, admin, roots, redirects } = linkedCheckout(t);
  for (const flags of [[], ['--resume', THREAD]]) {
    const run = f.ask(flags, { cwd });
    assert.equal(run.status, 0, run.stderr);
    const { argv } = f.call();
    const granted = argv.flatMap((arg, i) => arg === '--add-dir' ? [argv[i + 1]] : []);
    assert.deepEqual(granted, roots);
    const prompt = argv.at(-1);
    assert.ok(prompt.startsWith(PREAMBLE) && prompt.endsWith(BRIEF));
    assert.match(prompt, /git add <paths>.*then git commit -m "<msg>" with no pathspec/);
    assert.match(prompt, /stash, merge, rebase and cherry-pick are unavailable/);
    for (const denied of [common, path.join(common, 'config'), path.join(common, 'hooks'), admin, ...redirects]) {
      assert.ok(!granted.includes(denied), denied);
    }
    const prefix = ['exec', '--skip-git-repo-check', '--sandbox', 'workspace-write', ...roots.flatMap(dir => ['--add-dir', dir])];
    assert.deepEqual(argv.slice(0, prefix.length), prefix);
    if (flags.length) assert.deepEqual(argv.slice(prefix.length, prefix.length + 2), ['resume', THREAD]);
  }
  const plain = f.ask([]);
  assert.equal(plain.status, 0, plain.stderr);
  assert.ok(!f.call().argv.includes('--add-dir'));
  for (const flags of [[], ['--investigate'], ['--min-tools']]) {
    const read = f.ask(flags, { cwd, build: false });
    assert.equal(read.status, 0, read.stderr);
    assert.ok(f.call().argv.includes('read-only'));
    assert.ok(!f.call().argv.includes('--add-dir'));
  }
});

test('plain Git commits a packed linked branch with config redirects read-only', t => {
  const { f, cwd, common, admin, roots, files, redirects } = linkedCheckout(t);
  fs.writeFileSync(path.join(admin, 'config.worktree'), '');
  // chmod cannot allow individual lockfile creations. On macOS constrain Git to the same
  // paths as the launcher. On every platform also compare the ungranted admin files.
  const profile = ['(version 1)', '(allow default)', `(deny file-write* (subpath ${JSON.stringify(common)}))`,
    ...roots.map(file => `(allow file-write* (${files.includes(file) ? 'literal' : 'subpath'} ${JSON.stringify(file)}))`)].join('\n');
  if (process.platform === 'darwin') {
    // Reapplying an identical outer profile can succeed even when a different one cannot start.
    for (const policy of ['(version 1)(allow default)', profile]) {
      const probe = spawnSync('/usr/bin/sandbox-exec', ['-p', policy, '/usr/bin/true'], { encoding: 'utf8' });
      assert.equal(probe.status, 0, `sandbox-exec runs here (run this file from a shell outside any sandbox): ${probe.error || probe.stderr}`);
    }
    // Probe before chmod so only the sandbox can be responsible for denying the write.
    const commondir = path.join(admin, 'commondir');
    fs.accessSync(commondir, fs.constants.W_OK);
    const denied = spawnSync('/usr/bin/sandbox-exec', ['-p', profile, '/bin/sh', '-c', 'printf x >> "$1"', 'probe', commondir],
      { cwd, env: { ...f.env, LC_ALL: 'C' }, encoding: 'utf8' });
    assert.notEqual(denied.status, 0);
    assert.match(denied.stderr, /commondir: Operation not permitted/);
  }
  function git(...args) {
    if (process.platform !== 'darwin') return f.gitIn('-C', cwd, ...args);
    const r = spawnSync('/usr/bin/sandbox-exec', ['-p', profile, '/usr/bin/git',
      '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', ...args], { cwd, env: f.env, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
  }
  function protectedFiles(dir = admin) {
    const entries = [];
    for (const name of fs.readdirSync(dir).sort()) {
      const file = path.join(dir, name);
      if (roots.includes(file)) continue;
      entries.push([file, fs.lstatSync(file).isDirectory() ? protectedFiles(file) : fs.readFileSync(file)]);
    }
    return entries;
  }
  f.gitIn('pack-refs', '--all');
  const modes = new Map();
  function protect(file) {
    if (roots.includes(file)) return;
    const stat = fs.lstatSync(file);
    if (stat.isSymbolicLink()) return;
    modes.set(file, stat.mode & 0o777);
    if (file !== admin) fs.chmodSync(file, stat.mode & 0o555);
    if (stat.isDirectory()) for (const name of fs.readdirSync(file)) protect(path.join(file, name));
  }
  try {
    protect(common);
    for (const file of [common, path.join(common, 'config'), path.join(common, 'hooks'), path.join(common, 'packed-refs'), ...redirects]) {
      assert.throws(() => fs.accessSync(file, fs.constants.W_OK), { code: 'EACCES' }, file);
    }
    fs.writeFileSync(path.join(cwd, 'source.txt'), 'linked change');
    const before = protectedFiles();
    git('add', 'source.txt');
    git('commit', '-qm', 'Linked change');
    assert.deepEqual(protectedFiles(), before);
    assert.equal(f.gitIn('show', 'linked:source.txt'), 'linked change');
    fs.writeFileSync(path.join(cwd, 'source.txt'), 'tracked change');
    git('commit', '-am', 'Commit tracked changes');
    assert.equal(f.gitIn('show', 'linked:source.txt'), 'tracked change');
    assert.deepEqual(protectedFiles(), before);
    assert.equal(f.gitIn('show', 'HEAD:source.txt'), 'original');
  } finally {
    for (const [file, mode] of modes) fs.chmodSync(file, mode);
  }
});

test('a redirected logs directory cannot grant write access to hooks', t => {
  const { f, cwd, common, roots } = linkedCheckout(t);
  const logs = path.join(common, 'logs');
  fs.renameSync(logs, path.join(common, 'saved-logs'));
  fs.symlinkSync('hooks', logs);
  const run = f.ask([], { cwd });
  assert.equal(run.status, 0, run.stderr);
  const { argv } = f.call();
  const grants = argv.flatMap((arg, i) => arg === '--add-dir' ? [argv[i + 1]] : []);
  assert.deepEqual(grants, roots.filter(file => file !== logs));
  const physical = grants.filter(file => fs.existsSync(file)).map(file => fs.realpathSync.native(file));
  assert.ok(!physical.includes(path.join(common, 'hooks')));
  assert.ok(!physical.includes(common));
});

test('a mismatched or missing admin backlink grants nothing', t => {
  const { f, cwd, admin } = linkedCheckout(t);
  const link = path.join(admin, 'gitdir');
  for (const back of [path.join(f.work, '.git'), path.relative(admin, path.join(cwd, '.git')), null]) {
    if (back === null) fs.unlinkSync(link);
    else fs.writeFileSync(link, back + '\n');
    const run = f.ask([], { cwd });
    assert.equal(run.status, 0, run.stderr);
    assert.ok(!f.call().argv.includes('--add-dir'));
  }
});

test('unsafe admin targets are omitted individually and missing locks and logs can be created', t => {
  const { f, cwd, common, admin, roots } = linkedCheckout(t);
  const logs = path.join(admin, 'logs');
  fs.rmSync(logs, { recursive: true, force: true });
  const check = omitted => {
    const run = f.ask([], { cwd });
    assert.equal(run.status, 0, run.stderr);
    const { argv } = f.call();
    assert.deepEqual(argv.flatMap((arg, i) => arg === '--add-dir' ? [argv[i + 1]] : []),
      roots.filter(file => !omitted.includes(file)));
  };
  check([]);
  const lock = path.join(admin, 'index.lock');
  const msg = path.join(admin, 'COMMIT_EDITMSG');
  fs.mkdirSync(lock);
  fs.symlinkSync(path.join(common, 'config'), msg);
  fs.symlinkSync(path.join(common, 'hooks'), logs);
  check([lock, msg, logs]);
  fs.unlinkSync(logs);
  fs.writeFileSync(logs, '');
  check([lock, msg, logs]);
});

test('index, HEAD and HEAD.lock grants reject directories, symlinks and dangling links individually', t => {
  const { f, cwd, common, admin, roots } = linkedCheckout(t);
  // Git itself rejects a malformed HEAD before the path checks run. Pin only
  // the discovery result so each unsafe target still reaches the grant filter.
  fs.writeFileSync(path.join(f.stubs, 'git'), '#!/bin/sh\nprintf "%s\\n" "$ADMIN" "$COMMON"\n', { mode: 0o700 });
  const script = `
    const { argvFor } = await import(process.env.ASK);
    const argv = argvFor('codex', { cwd: process.cwd(), mode: 'build', resultFile: 'out', prompt: 'brief', id: 'fixture' });
    console.log(JSON.stringify(argv.flatMap((arg, i) => arg === '--add-dir' ? [argv[i + 1]] : [])));
  `;
  for (const name of ['index', 'HEAD', 'HEAD.lock']) {
    const target = path.join(admin, name);
    if (fs.existsSync(target)) fs.renameSync(target, target + '.saved');
    for (const kind of ['directory', 'link', 'dangling']) {
      if (kind === 'directory') fs.mkdirSync(target);
      else fs.symlinkSync(path.join(common, kind === 'link' ? 'config' : 'missing'), target);
      const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
        cwd, env: { ...f.env, ASK, ADMIN: admin, COMMON: common }, encoding: 'utf8',
      });
      assert.equal(result.status, 0, result.stderr);
      assert.deepEqual(JSON.parse(result.stdout), roots.filter(file => file !== target), name + ' ' + kind);
      fs.rmSync(target, { recursive: true });
    }
    if (fs.existsSync(target + '.saved')) fs.renameSync(target + '.saved', target);
  }
});
