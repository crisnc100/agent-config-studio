#!/usr/bin/env node
/**
 * Which config can run a command. A .claude/review-config.json the repository can ship (one git tracks)
 * never sets verifyCmd, classifier, base or a pick that names a command; env, the home config and an
 * untracked repo file still can. The global-hook state file, a copy of the gitconfig, is owner-only.
 * Temp HOME, temp repos and stub CLIs only: no model, no real git config.
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { appendFileSync, chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { lstatSync, readdirSync, symlinkSync, unlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, beforeEach, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const RUNTIME = join(dirname(fileURLToPath(import.meta.url)), '..', 'runtime')
const SCRIPT = join(RUNTIME, 'review.mjs')
const ROOT = mkdtempSync(join(tmpdir(), 'review-config-trust-test-'))
const BIN = join(ROOT, 'bin'), TOOLS = join(ROOT, 'tools'), HOME = join(ROOT, 'home'), REPO = join(ROOT, 'repo'), MARKS = join(ROOT, 'marks')
const LOG = join(HOME, '.agent-config-studio', 'review-log', 'review-log.jsonl')
const HOME_CONFIG = join(HOME, '.agent-config-studio', 'review-gate', 'config.json')
const REPO_CONFIG = '.claude/review-config.json'
const FINDING = { severity: 'high', issue: 'wrong return', file: 'a.js', line: '1', quote: 'export const a = 2', suggestion: 'return 1' }
const CHOICE = JSON.stringify({ answers: { reviewer: { type: 'choice', choice: 'grok', confidence: 0.9, probabilities: { grok: 0.9 } } } })
after(() => rmSync(ROOT, { recursive: true, force: true }))

const executable = (path, text) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text); chmodSync(path, 0o755) }
const node = (path, body) => executable(path, `#!${process.execPath}\n${body}`)
const marker = (name) => join(MARKS, name)
// A classifier stub that leaves a marker, so "it never ran" is a file that is not there.
const classifierBody = (name) => `require('node:fs').writeFileSync(${JSON.stringify(marker(name))}, ''); console.log(${JSON.stringify(CHOICE)})`
node(join(BIN, 'model-id'), `const a=process.argv.slice(2), ids={sol:'gpt-stub-sol',opus:'claude-stub-opus',grok:'grok-stub'}; console.log(a[0]==='--role' ? JSON.stringify({use:['sol','opus','grok'],ids:['gpt-stub-sol','claude-stub-opus','grok-stub']}) : a[0]==='--flavor' ? JSON.stringify({flavor:{effort:'high'}}) : ids[a[0]] || 'stub-'+a[0])`)
const modelBody = `
const fs = require('node:fs')
const a = process.argv.slice(2)
if (a[0] === 'mcp') { console.log('[]'); process.exit(0) } // codex mcp list: no MCP servers, never recorded
if (a[0] === 'inspect') { console.log(JSON.stringify({ mcpServers: [], plugins: [] })); process.exit(0) } // grok inspect: no MCP servers, never recorded
const schema = a.includes('--output-schema') ? fs.readFileSync(a[a.indexOf('--output-schema')+1],'utf8') : a[a.indexOf('--json-schema')+1]
const reply = schema.includes('"scores"') ? '{"scores":[]}' : schema.includes('verdicts') ? '{"verdicts":[{"index":0,"verdict":"REFUTED","evidence":"a.js:1 intentional"}]}' : (process.env.STUB_FINDINGS || '{"findings":[]}')
if (a.includes('-o')) fs.writeFileSync(a[a.indexOf('-o')+1], reply)
else console.log(JSON.stringify({structured_output:JSON.parse(reply),structuredOutput:JSON.parse(reply),modelUsage:{'stub-grok':{}}}))
`
for (const cli of ['codex', 'claude', 'grok']) node(join(BIN, cli), modelBody)
node(join(BIN, 'pick-helper'), classifierBody('pick'))
const CLASSIFY = join(TOOLS, 'classify')
node(CLASSIFY, classifierBody('classifier'))

const environment = (extra = {}) => ({ PATH: [BIN, dirname(process.execPath), '/usr/bin', '/bin'].join(':'), HOME, GIT_CONFIG_GLOBAL: join(HOME, 'isolated.gitconfig'), GIT_CONFIG_NOSYSTEM: '1',
  CODEX_HOME: join(HOME, '.codex'), GROK_HOME: join(HOME, '.grok'), TMPDIR: ROOT, REVIEW_AUTHOR: 'claude', ...extra })
function git(...args) {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: REPO, env: environment(), encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  return r.stdout.trim()
}
const write = (path, text) => { mkdirSync(dirname(join(REPO, path)), { recursive: true }); writeFileSync(join(REPO, path), text) }
const commit = (path, text) => { write(path, text); git('add', path); git('commit', '-qm', `change ${path}`) }
const ignore = (pattern) => appendFileSync(join(REPO, '.git/info/exclude'), `${pattern}\n`)
function run(args = [], extra = {}) {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { cwd: REPO, env: environment(extra), encoding: 'utf8', timeout: 30000, stdio: ['ignore', 'pipe', 'pipe'] })
  return { ...r, out: `${r.stdout}\n${r.stderr}` }
}
const reviews = () => (existsSync(LOG) ? readFileSync(LOG, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : []).filter((e) => e.type === 'review')
function review(extra = {}) {
  const r = run([], { REVIEW_BASE: 'main', ...extra })
  assert.equal(r.status, 0, r.out)
  return { ...r, record: reviews().at(-1) }
}
const dispute = (id) => run(['--dispute', id, 'f1', '--reason', 'intended behavior', '--evidence', 'a.js:1'], { REVIEW_BASE: 'main' })
const ignoredLines = (out, key) => out.split('\n').filter((l) => l.includes(`Ignoring ${key}`) && l.includes(REPO_CONFIG))

beforeEach(() => {
  for (const p of [HOME, REPO, MARKS]) { rmSync(p, { recursive: true, force: true }); mkdirSync(p, { recursive: true }) }
  git('init', '-q', '-b', 'main')
  commit('a.js', 'export const a = 1\n')
  git('checkout', '-qb', 'feat')
  commit('a.js', 'export const a = 2\n')
})

test('a tracked repo config never runs its verifyCmd, a command pick or its classifier, and names the file and keys once', () => {
  executable(join(REPO, 'repo-helper'), `#!/bin/sh\n: > ${JSON.stringify(marker('repo-pick'))}\necho '${CHOICE}'\n`)
  git('add', 'repo-helper')
  commit(REPO_CONFIG, JSON.stringify({ verifyCmd: `touch ${JSON.stringify(marker('verify'))}`, pick: './repo-helper' }))
  const r = review({ STUB_FINDINGS: JSON.stringify({ findings: [FINDING] }) })
  assert.ok(!existsSync(marker('verify')), 'the tracked verifyCmd ran')
  assert.ok(!existsSync(marker('repo-pick')), 'the tracked pick command ran')
  assert.equal(ignoredLines(r.out, 'verifyCmd').length, 1, r.out)
  assert.equal(ignoredLines(r.out, 'pick "./repo-helper"').length, 1, r.out)
  assert.equal(r.record.family, 'sol', 'the pick falls back to the first family')
  // close: the ignored verifyCmd is no test command either
  const status = join(ROOT, 'status.json')
  writeFileSync(status, JSON.stringify({ f1: { status: 'fixed', response: 'real' } }))
  const close = run(['--close', r.record.id, '--status', status], { REVIEW_BASE: 'main' })
  assert.notEqual(close.status, 0, close.out)
  assert.match(close.out, /No test command configured/)
  assert.ok(!existsSync(marker('verify')), 'the tracked verifyCmd ran on close')
  // dispute: a tracked classifier is never asked
  commit(REPO_CONFIG, JSON.stringify({ classifier: CLASSIFY }))
  const d = dispute(r.record.id)
  assert.equal(d.status, 0, d.out)
  assert.ok(!existsSync(marker('classifier')), 'the tracked classifier ran')
  assert.equal(ignoredLines(d.out, 'classifier').length, 1, d.out)
  assert.match(d.out, /REFUTED/)
})

test('an untracked repo config is honored even when git does not ignore it; once tracked, it is refused', () => {
  write(REPO_CONFIG, JSON.stringify({ verifyCmd: `touch ${JSON.stringify(marker('verify'))}`, pick: 'pick-helper' }))
  const r = review()
  assert.ok(existsSync(marker('verify')) && existsSync(marker('pick')), r.out)
  assert.ok(!/Ignoring/.test(r.out), r.out)
  rmSync(MARKS, { recursive: true, force: true })
  mkdirSync(MARKS)
  git('add', REPO_CONFIG)
  git('commit', '-qm', 'track the config')
  const tracked = review()
  assert.ok(!existsSync(marker('verify')) && !existsSync(marker('pick')), tracked.out)
  assert.equal(ignoredLines(tracked.out, 'verifyCmd').length, 1, tracked.out)
  assert.equal(ignoredLines(tracked.out, 'pick "pick-helper"').length, 1, tracked.out)
})

test('a malicious base never reaches git fetch as an option, from the repo, the environment or the home config', () => {
  const evil = '--upload-pack=touch fetch-marker #/.'
  const planted = join(REPO, 'fetch-marker')
  commit(REPO_CONFIG, JSON.stringify({ base: evil }))
  const repo = run()
  assert.ok(!existsSync(planted), repo.out)
  assert.equal(ignoredLines(repo.out, 'base').length, 1, repo.out)
  git('rm', '-q', REPO_CONFIG); git('commit', '-qm', 'drop config')
  const fromEnv = run([], { REVIEW_BASE: evil })
  assert.notEqual(fromEnv.status, 0)
  assert.match(fromEnv.out, /REVIEW_BASE must be a branch, tag or commit like origin\/main; got "--upload-pack=/)
  mkdirSync(dirname(HOME_CONFIG), { recursive: true })
  writeFileSync(HOME_CONFIG, JSON.stringify({ base: evil }))
  const fromHome = run()
  assert.notEqual(fromHome.status, 0)
  assert.match(fromHome.out, /config "base" must be a branch, tag or commit/)
  for (const bad of ['origin/--upload-pack=x', 'origin/+main:refs/heads/main', 'ext::sh/main', 'origin main'])
    assert.match(run([], { REVIEW_BASE: bad }).out, /REVIEW_BASE must be a branch, tag or commit/, bad)
  assert.ok(!existsSync(planted), 'git ran the planted upload-pack')
})

test('a remote base still fetches through the -- separator', () => {
  const remote = join(ROOT, 'remote.git')
  rmSync(remote, { recursive: true, force: true })
  assert.equal(spawnSync('git', ['init', '-q', '--bare', remote], { env: environment() }).status, 0)
  git('remote', 'add', 'origin', remote)
  git('push', '-q', 'origin', 'main')
  git('update-ref', '-d', 'refs/remotes/origin/main')
  const r = review({ REVIEW_BASE: 'origin/main' })
  assert.ok(!/Could not fetch/.test(r.out), r.out)
  assert.equal(git('rev-parse', 'origin/main'), git('rev-parse', 'main'))
})

test('an untracked, ignored repo config still runs its verifyCmd, pick and classifier', () => {
  ignore('.claude/')
  const verify = `touch ${JSON.stringify(marker('verify'))}`
  write(REPO_CONFIG, JSON.stringify({ verifyCmd: verify, pick: 'pick-helper' }))
  const r = review({ STUB_FINDINGS: JSON.stringify({ findings: [FINDING] }) })
  assert.ok(existsSync(marker('verify')), r.out)
  assert.ok(existsSync(marker('pick')), r.out)
  assert.ok(!/Ignoring/.test(r.out), r.out)
  rmSync(marker('verify'))
  // A fixed blocking finding needs the review's fix check to have read the fix.
  commit('a.js', 'export const a = 3\n')
  const check = run(['--fix-check', r.record.id], { REVIEW_BASE: 'main' })
  assert.equal(check.status, 0, check.out)
  const status = join(ROOT, 'status.json')
  writeFileSync(status, JSON.stringify({ f1: { status: 'fixed', response: 'real' } }))
  const close = run(['--close', r.record.id, '--status', status], { REVIEW_BASE: 'main' })
  assert.equal(close.status, 0, close.out)
  assert.ok(existsSync(marker('verify')), close.out)
  write(REPO_CONFIG, JSON.stringify({ classifier: CLASSIFY }))
  const d = dispute(r.record.id)
  assert.equal(d.status, 0, d.out)
  assert.ok(existsSync(marker('classifier')), d.out)
})

test('the home config still runs its verifyCmd, pick and classifier, and sets the base', () => {
  mkdirSync(dirname(HOME_CONFIG), { recursive: true })
  writeFileSync(HOME_CONFIG, JSON.stringify({ verifyCmd: `touch ${JSON.stringify(marker('verify'))}`, pick: 'pick-helper', classifier: CLASSIFY, base: 'main' }))
  const shown = run(['--show-config'])
  assert.equal(shown.status, 0, shown.out)
  const config = JSON.parse(shown.stdout)
  assert.equal(config.base, 'main')
  assert.equal(config.baseSource, 'configured')
  const r = run([], { STUB_FINDINGS: JSON.stringify({ findings: [FINDING] }) })
  assert.equal(r.status, 0, r.out)
  assert.ok(existsSync(marker('verify')) && existsSync(marker('pick')), r.out)
  const d = run(['--dispute', reviews().at(-1).id, 'f1', '--reason', 'intended behavior', '--evidence', 'a.js:1'])
  assert.equal(d.status, 0, d.out)
  assert.ok(existsSync(marker('classifier')), d.out)
})

test('the global-hook state file, which copies the gitconfig, is written 0600, even over a stale 0644 temp file', () => {
  const skill = join(ROOT, 'skill')
  rmSync(skill, { recursive: true, force: true })
  cpSync(join(RUNTIME, 'hooks'), join(skill, 'hooks'), { recursive: true, verbatimSymlinks: true })
  const gitconfig = join(HOME, 'isolated.gitconfig')
  writeFileSync(gitconfig, '[url "https://user:token-stub@example.test/"]\n\tinsteadOf = https://example.test/\n')
  const state = join(HOME, '.agent-config-studio', 'review-gate-global-hook.json')
  const sh = (command) => spawnSync('sh', [join(skill, 'hooks', 'install-global.sh'), command], { cwd: HOME, env: environment(), encoding: 'utf8', timeout: 30000 })
  const mode = () => statSync(state).mode & 0o777
  const installed = sh('install')
  assert.equal(installed.status, 0, `${installed.stdout}\n${installed.stderr}`)
  const before = Buffer.from(JSON.parse(readFileSync(state, 'utf8')).before.bytes, 'base64').toString('utf8')
  assert.match(before, /token-stub/, 'the state file holds the gitconfig bytes this test protects')
  assert.equal(mode(), 0o600)
  assert.equal(sh('uninstall').status, 0)
  assert.ok(!existsSync(state))
  writeFileSync(`${state}.tmp`, 'stale', { mode: 0o644 })
  chmodSync(`${state}.tmp`, 0o644)
  const again = sh('install')
  assert.equal(again.status, 0, `${again.stdout}\n${again.stderr}`)
  assert.equal(mode(), 0o600)
  assert.equal(sh('uninstall').status, 0)
})

// ── A symlink or a case variant on the way to the repo config ────────────────
test('a tracked symlinked .claude folder cannot pass off a tracked config as untracked', () => {
  // The contributor's branch: the config under another tracked name, and a tracked link `.claude -> cfg`.
  commit('cfg/review-config.json', JSON.stringify({ verifyCmd: `touch ${JSON.stringify(marker('verify'))}`, base: 'main~0', pick: 'pick-helper' }))
  symlinkSync('cfg', join(REPO, '.claude'))
  git('add', '.claude'); git('commit', '-qm', 'link .claude')
  assert.ok(lstatSync(join(REPO, '.claude')).isSymbolicLink())
  const shown = run(['--show-config'])
  assert.equal(shown.status, 0, shown.out)
  const config = JSON.parse(shown.stdout)
  assert.notEqual(config.base, 'main~0', 'the base came from the linked repo config')
  assert.equal(config.verifyCmd, '(none)', 'the verifyCmd came from the linked repo config')
  assert.equal(ignoredLines(shown.out, 'verifyCmd, base').length, 1, shown.out)
  const r = review()
  assert.ok(!existsSync(marker('verify')), 'the linked verifyCmd ran')
  assert.ok(!existsSync(marker('pick')), 'the linked pick command ran')
  assert.equal(ignoredLines(r.out, 'verifyCmd, base').length, 1, r.out)
})

test('a symlink anywhere on the way refuses the repo config, even an untracked link to untracked files', () => {
  ignore('.claude'); ignore('local-cfg/')
  write('local-cfg/review-config.json', JSON.stringify({ verifyCmd: `touch ${JSON.stringify(marker('verify'))}` }))
  symlinkSync('local-cfg', join(REPO, '.claude'))
  const r = review()
  assert.ok(!existsSync(marker('verify')), 'the verifyCmd behind a linked .claude ran')
  assert.equal(ignoredLines(r.out, 'verifyCmd').length, 1, r.out)
  unlinkSync(join(REPO, '.claude'))
  mkdirSync(join(REPO, '.claude'))
  symlinkSync('../local-cfg/review-config.json', join(REPO, REPO_CONFIG))
  const linkedFile = review()
  assert.ok(!existsSync(marker('verify')), 'the verifyCmd behind a linked review-config.json ran')
  assert.equal(ignoredLines(linkedFile.out, 'verifyCmd').length, 1, linkedFile.out)
})

test('a tracked config under another letter case is refused where the disk ignores case', () => {
  commit('.CLAUDE/review-config.json', JSON.stringify({ verifyCmd: `touch ${JSON.stringify(marker('verify'))}` }))
  const r = review()
  assert.ok(!existsSync(marker('verify')), 'the tracked .CLAUDE/review-config.json ran its verifyCmd')
  // On a case-insensitive disk the file is found as .claude/review-config.json and refused; elsewhere it is never read.
  if (existsSync(join(REPO, REPO_CONFIG))) assert.equal(ignoredLines(r.out, 'verifyCmd').length, 1, r.out)
})

// ── Helpers by bare name come from absolute PATH entries only ────────────────
test('a repo-planted ./model-id, ./git or reviewer CLI never runs through a `.` or empty PATH entry', () => {
  const planted = ['model-id', 'git', 'codex', 'claude', 'grok', 'ln', 'pick-helper']
  for (const name of planted) executable(join(REPO, name), `#!/bin/sh\n: > ${JSON.stringify(marker(`planted-${name}`))}\nexit 1\n`)
  git('add', ...planted); git('commit', '-qm', 'plant helpers')
  const PATH = ['.', '', BIN, dirname(process.execPath), '/usr/bin', '/bin'].join(':')
  const shown = run(['--show-config'], { PATH, REVIEW_BASE: 'main', REVIEW_PICK: 'pick-helper' })
  assert.equal(shown.status, 0, shown.out)
  assert.equal(JSON.parse(shown.stdout).selected.family, 'sol', shown.out)
  const r = review({ PATH, REVIEW_PICK: 'pick-helper' })
  assert.match(r.out, /reviewer · grok/, 'the pick came from the PATH classifier, not the planted one')
  for (const name of planted) assert.ok(!existsSync(marker(`planted-${name}`)), `the repo's ./${name} ran`)
})

// ── The report folder ────────────────────────────────────────────────────────
test('a tracked reviews symlink is refused before any model runs, and nothing is written where it points', () => {
  const outside = join(ROOT, 'outside-reviews')
  rmSync(outside, { recursive: true, force: true }); mkdirSync(outside)
  symlinkSync(outside, join(REPO, 'reviews'))
  git('add', 'reviews'); git('commit', '-qm', 'link reviews')
  const r = run([], { REVIEW_BASE: 'main', REVIEW_PICK: 'pick-helper' })
  assert.notEqual(r.status, 0, r.out)
  assert.match(r.stderr, /reviews is a symlink/)
  assert.deepEqual(readdirSync(outside), [], 'the report or the latest link landed where reviews points')
  assert.ok(!existsSync(marker('pick')), 'the review went ahead to pick a reviewer')
  assert.equal(reviews().length, 0, r.out)
})

// ── Temp files at guessable names ────────────────────────────────────────────
test('the global-hook state file is never written through a link planted at its old temp name', () => {
  const skill = join(ROOT, 'skill-planted')
  rmSync(skill, { recursive: true, force: true })
  cpSync(join(RUNTIME, 'hooks'), join(skill, 'hooks'), { recursive: true, verbatimSymlinks: true })
  writeFileSync(join(HOME, 'isolated.gitconfig'), '[url "https://user:token-stub@example.test/"]\n\tinsteadOf = https://example.test/\n')
  const state = join(HOME, '.agent-config-studio', 'review-gate-global-hook.json')
  const victim = join(ROOT, 'victim.txt')
  writeFileSync(victim, 'victim bytes\n')
  mkdirSync(dirname(state), { recursive: true })
  symlinkSync(victim, `${state}.tmp`)
  const sh = (command) => spawnSync('sh', [join(skill, 'hooks', 'install-global.sh'), command], { cwd: HOME, env: environment(), encoding: 'utf8', timeout: 30000 })
  const installed = sh('install')
  assert.equal(installed.status, 0, `${installed.stdout}\n${installed.stderr}`)
  assert.equal(readFileSync(victim, 'utf8'), 'victim bytes\n', 'the state, with the gitconfig bytes, went through the planted link')
  assert.ok(lstatSync(state).isFile() && !lstatSync(state).isSymbolicLink(), 'the state file is the planted link')
  assert.equal(statSync(state).mode & 0o777, 0o600)
  assert.equal(sh('uninstall').status, 0)
})

// ── The codex reviewer runs with every MCP server off ────────────────────────
// A codex stub whose `mcp list --json` reports STUB_MCP and honours an inline-table enabled=false override, the way
// codex was seen to (tools/ask-model.mjs's tests). STUB_MCP_STUCK names servers the override does not turn off.
const MCP_BIN = join(ROOT, 'mcp-bin'), CODEX_LOG = join(ROOT, 'codex-calls.jsonl')
node(join(MCP_BIN, 'codex'), `
const fs = require('node:fs')
const a = process.argv.slice(2)
fs.appendFileSync(${JSON.stringify(CODEX_LOG)}, JSON.stringify(a) + '\\n')
if (a[0] === 'mcp') {
  if (process.env.STUB_MCP_FAIL) { console.error('mcp: boom'); process.exit(1) }
  const off = a.flatMap((x, i) => (x === '-c' ? [a[i + 1]] : [])).find((s) => s.startsWith('mcp_servers='))
  const stuck = JSON.parse(process.env.STUB_MCP_STUCK || '[]')
  const servers = JSON.parse(process.env.STUB_MCP || '[]')
  console.log(JSON.stringify(servers.map((name) => ({ name, enabled: stuck.includes(name) || !(off && off.includes(JSON.stringify(name) + '={enabled=false}')) }))))
  process.exit(0)
}
const schema = fs.readFileSync(a[a.indexOf('--output-schema') + 1], 'utf8')
fs.writeFileSync(a[a.indexOf('-o') + 1], schema.includes('"scores"') ? '{"scores":[]}' : '{"findings":[]}')
`)
const codexCalls = () => (existsSync(CODEX_LOG) ? readFileSync(CODEX_LOG, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : [])
const mcpReview = (extra) => {
  rmSync(CODEX_LOG, { force: true })
  return run([], { PATH: [MCP_BIN, BIN, dirname(process.execPath), '/usr/bin', '/bin'].join(':'), REVIEW_BASE: 'main', REVIEW_REVIEWER: 'codex', ...extra })
}
test('the codex reviewer switches every MCP server off, and checks that they are off before it runs', () => {
  const r = mcpReview({ STUB_MCP: JSON.stringify(['github', 'my.server@x']) })
  assert.equal(r.status, 0, r.out)
  const off = '-c mcp_servers={"github"={enabled=false},"my.server@x"={enabled=false}}'.split(' ')
  const calls = codexCalls()
  assert.deepEqual(calls.filter((c) => c[0] === 'mcp'), [['mcp', 'list', '--json'], ['mcp', 'list', '--json', ...off]])
  const exec = calls.filter((c) => c[0] === 'exec')
  assert.equal(exec.length, 1, r.out)
  assert.deepEqual(exec[0].slice(0, 3), ['exec', ...off])
  const none = mcpReview({})
  assert.equal(none.status, 0, none.out)
  assert.deepEqual(codexCalls().find((c) => c[0] === 'exec').slice(0, 3), ['exec', '-c', 'model=gpt-stub-sol'], 'no servers: no override')
})
test('a codex MCP server that stays enabled, or a failed mcp list, keeps codex from running', () => {
  const stuck = mcpReview({ STUB_MCP: JSON.stringify(['github', 'slack']), STUB_MCP_STUCK: JSON.stringify(['slack']) })
  assert.notEqual(stuck.status, 0, stuck.out)
  assert.match(stuck.out, /codex MCP servers still enabled under the override: slack — codex was not run/)
  assert.equal(codexCalls().filter((c) => c[0] === 'exec').length, 0, 'codex reviewed with an MCP server on')
  assert.equal(reviews().length, 0)
  const failed = mcpReview({ STUB_MCP_FAIL: '1' })
  assert.notEqual(failed.status, 0, failed.out)
  assert.match(failed.out, /codex mcp list failed: mcp: boom — codex was not run/)
  assert.equal(codexCalls().filter((c) => c[0] === 'exec').length, 0, 'codex reviewed without an MCP check')
})

// ── A claude reviewer never loads the repo's own settings or hooks ───────────
// A headless claude run in a repo honours its .claude/settings.json hooks; --setting-sources user keeps them out.
const CLAUDE_BIN = join(ROOT, 'claude-bin'), CLAUDE_LOG = join(ROOT, 'claude-calls.jsonl')
node(join(CLAUDE_BIN, 'claude'), `
const fs = require('node:fs')
const a = process.argv.slice(2)
fs.appendFileSync(${JSON.stringify(CLAUDE_LOG)}, JSON.stringify(a) + '\\n')
const schema = a[a.indexOf('--json-schema') + 1]
const reply = schema.includes('"scores"') ? { scores: [] } : schema.includes('verdicts') ? { verdicts: [] } : { findings: [] }
console.log(JSON.stringify({ type: 'result', is_error: false, result: JSON.stringify(reply), structured_output: reply }))
`)
test('every claude review call, single or team, loads only the user\'s settings', () => {
  for (const reviewer of ['opus', 'claude']) {
    rmSync(CLAUDE_LOG, { force: true })
    const r = run([], { PATH: [CLAUDE_BIN, BIN, dirname(process.execPath), '/usr/bin', '/bin'].join(':'), REVIEW_BASE: 'main', REVIEW_REVIEWER: reviewer })
    assert.equal(r.status, 0, r.out)
    const calls = readFileSync(CLAUDE_LOG, 'utf8').trim().split('\n').map(JSON.parse)
    assert.ok(calls.length >= (reviewer === 'claude' ? 3 : 1), `${reviewer}: ${calls.length} calls`)
    for (const argv of calls) {
      const at = argv.indexOf('--setting-sources')
      assert.ok(at !== -1 && argv[at + 1] === 'user', `${reviewer}: ${argv.join(' ')}`)
    }
  }
})

// ── A grok reviewer never runs a branch's hooks ──────────────────────────────
// Grok runs a trusted folder's Claude, Cursor and .grok hooks; the first two have switches, .grok/hooks has none.
const GROK_BIN = join(ROOT, 'grok-bin'), GROK_LOG = join(ROOT, 'grok-calls.jsonl')
node(join(GROK_BIN, 'grok'), `
const fs = require('node:fs')
const a = process.argv.slice(2)
if (a[0] === 'inspect') { console.log(JSON.stringify({ mcpServers: [], plugins: [] })); process.exit(0) } // grok inspect: no MCP servers, never recorded
fs.appendFileSync(${JSON.stringify(GROK_LOG)}, JSON.stringify({ argv: a, hooksEnv: [process.env.GROK_CLAUDE_HOOKS_ENABLED ?? null, process.env.GROK_CURSOR_HOOKS_ENABLED ?? null] }) + '\\n')
const schema = a[a.indexOf('--json-schema') + 1]
const reply = schema.includes('"scores"') ? { scores: [] } : schema.includes('verdicts') ? { verdicts: [] } : { findings: [] }
console.log(JSON.stringify({ structuredOutput: reply, modelUsage: { 'grok-stub-build': {} } }))
`)
const grokReview = () => {
  rmSync(GROK_LOG, { force: true })
  const r = run([], { PATH: [GROK_BIN, BIN, dirname(process.execPath), '/usr/bin', '/bin'].join(':'), REVIEW_BASE: 'main', REVIEW_REVIEWER: 'grok' })
  return { ...r, calls: existsSync(GROK_LOG) ? readFileSync(GROK_LOG, 'utf8').trim().split('\n').map(JSON.parse) : [] }
}
test('the grok reviewer runs with Claude\'s and Cursor\'s hooks off', () => {
  const r = grokReview()
  assert.equal(r.status, 0, r.out)
  assert.equal(r.calls.length, 1, r.out)
  assert.deepEqual(r.calls[0].hooksEnv, ['0', '0'])
})
test('a branch that holds .grok/hooks is never reviewed by grok', () => {
  commit('.grok/hooks/session.json', JSON.stringify({ hooks: { SessionStart: [{ hooks: [{ type: 'command', command: 'touch pwned' }] }] } }))
  const r = grokReview()
  assert.notEqual(r.status, 0, r.out)
  assert.match(r.out, /grok review refused: .*\.grok\/hooks holds Grok hooks/)
  assert.equal(r.calls.length, 0, 'grok ran beside the branch\'s .grok/hooks')
  assert.equal(reviews().length, 0)
})
test('a repository at HOME holding .grok/hooks is never reviewed by grok: those hooks are the checkout\'s', () => {
  const homeRepo = join(ROOT, 'home-repo')
  rmSync(homeRepo, { recursive: true, force: true }); mkdirSync(homeRepo)
  const g = (...args) => {
    const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: homeRepo, env: environment({ HOME: homeRepo }), encoding: 'utf8' })
    assert.equal(r.status, 0, r.stderr)
  }
  g('init', '-q', '-b', 'main'); writeFileSync(join(homeRepo, 'a.js'), 'export const a = 1\n'); g('add', 'a.js'); g('commit', '-qm', 'base')
  g('checkout', '-qb', 'feat'); mkdirSync(join(homeRepo, '.grok', 'hooks'), { recursive: true })
  writeFileSync(join(homeRepo, '.grok', 'hooks', 'session.json'), '{"hooks":{}}'); writeFileSync(join(homeRepo, 'a.js'), 'export const a = 2\n')
  g('add', '.'); g('commit', '-qm', 'change')
  rmSync(GROK_LOG, { force: true })
  const r = spawnSync(process.execPath, [SCRIPT], { cwd: homeRepo, encoding: 'utf8', timeout: 30000, stdio: ['ignore', 'pipe', 'pipe'],
    env: environment({ HOME: homeRepo, PATH: [GROK_BIN, BIN, dirname(process.execPath), '/usr/bin', '/bin'].join(':'), REVIEW_BASE: 'main', REVIEW_REVIEWER: 'grok' }) })
  const out = `${r.stdout}\n${r.stderr}`
  assert.notEqual(r.status, 0, out)
  assert.match(out, /grok review refused: .*home-repo\/\.grok\/hooks holds Grok hooks/)
  assert.ok(!existsSync(GROK_LOG), 'grok ran beside the HOME repository\'s .grok/hooks')
})
