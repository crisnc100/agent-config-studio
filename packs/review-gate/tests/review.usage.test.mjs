#!/usr/bin/env node
// The automatic reviewer pick reads each member's usage from `model-id --pick <role> --json`, skips the author's
// vendor and members out of usage, falls back to the author's vendor when no other is usable, and refuses without an
// author under crossFamily prefer. The security pass runs in role order with members out of usage last.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, beforeEach, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'runtime', 'review.mjs')
const ROOT = mkdtempSync(join(tmpdir(), 'review-usage-test-'))
const BIN = join(ROOT, 'bin')
const HOME = join(ROOT, 'home')
const REPO = join(ROOT, 'repo')
const CALLS = join(ROOT, 'calls')
const PICKS = join(ROOT, 'picks.jsonl')
const LOG = join(HOME, '.agent-config-studio', 'review-log', 'review-log.jsonl')
const HOME_CONFIG = join(HOME, '.agent-config-studio', 'review-gate', 'config.json')
after(() => rmSync(ROOT, { recursive: true, force: true }))
mkdirSync(BIN)
const stub = (name, body) => {
  writeFileSync(join(BIN, name), `#!${process.execPath}\n${body}`)
  chmodSync(join(BIN, name), 0o755)
}
// Reviewer role: sol (codex), opus (claude), fable (claude). Security role: STUB_SECURITY_ROLE, fable then sol by default.
// `--pick <role>` answers with STUB_USAGE ({family: status}), STUB_PICK=fail exits 2, STUB_PICK=text prints no JSON.
stub('model-id', `
const fs = require('node:fs')
const a = process.argv.slice(2), ids = { sol: 'gpt-stub-sol', opus: 'claude-stub-opus', fable: 'claude-stub-fable', grok: 'grok-stub' }
const roleOf = (r) => (r === 'security' ? (process.env.STUB_SECURITY_ROLE || 'fable,sol') : 'sol,opus,fable').split(',')
if (a[0] === '--role') { const use = roleOf(a[1]); console.log(JSON.stringify({ use, ids: use.map((f) => ids[f]) })) }
else if (a[0] === '--pick') {
  fs.appendFileSync(${JSON.stringify(PICKS)}, JSON.stringify({ argv: a, timeout: process.env.MODEL_ID_USAGE_REFRESH_TIMEOUT_MS }) + '\\n')
  if (process.env.STUB_PICK === 'fail') { console.error('model-id: --pick only accepts builder'); process.exit(2) }
  if (process.env.STUB_PICK === 'text') { console.log('not json'); process.exit(0) }
  const usage = JSON.parse(process.env.STUB_USAGE || '{}')
  console.log(JSON.stringify({ role: a[1], usage: roleOf(a[1]).map((f) => ({ family: f, status: usage[f] || 'unknown', reason: usage[f] === 'limited' ? 'cached usage is exhausted' : 'no snapshot' })) }))
} else if (a[0] === '--flavor') console.log(JSON.stringify({ flavor: { effort: 'high' } }))
else console.log(ids[a[0]] || 'stub-' + a[0])
`)
const MODEL = `
const fs = require('node:fs'), path = require('node:path')
const a = process.argv.slice(2), cli = path.basename(process.argv[1])
if (a[0] === 'mcp') { console.log('[]'); process.exit(0) }
const schema = a.includes('--output-schema') ? fs.readFileSync(a[a.indexOf('--output-schema') + 1], 'utf8') : a[a.indexOf('--json-schema') + 1]
const prompt = cli === 'claude' ? fs.readFileSync(0, 'utf8') : a.at(-1)
const kind = prompt.includes('SECURITY REVIEW ONLY.') ? 'security' : 'code'
fs.writeFileSync(path.join(${JSON.stringify(CALLS)}, cli + '-' + process.pid + '.json'), JSON.stringify({ cli, kind }))
const reply = schema.includes('"scores"') ? '{"scores":[]}' : schema.includes('verdicts') ? '{"verdicts":[]}' : '{"findings":[]}'
if (a.includes('-o')) fs.writeFileSync(a[a.indexOf('-o') + 1], reply)
else console.log(JSON.stringify({ structured_output: JSON.parse(reply), structuredOutput: JSON.parse(reply) }))
`
for (const name of ['codex', 'claude', 'grok']) stub(name, MODEL)
stub('pick-helper', `console.log(JSON.stringify({ answers: { reviewer: { type: 'choice', choice: 'opus', confidence: 0.9, probabilities: { opus: 0.9 } } } }))`)

const env = (extra = {}) => ({ HOME, PATH: [BIN, dirname(process.execPath), '/usr/bin', '/bin'].join(':'), TMPDIR: ROOT, REVIEW_BASE: 'main',
  GIT_CONFIG_GLOBAL: join(HOME, 'isolated.gitconfig'), GIT_CONFIG_NOSYSTEM: '1', CODEX_HOME: join(HOME, '.codex'), ...extra })
function run(args = [], extra = {}) {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { cwd: REPO, env: env(extra), encoding: 'utf8', timeout: 30_000 })
  return { ...r, out: `${r.stdout}\n${r.stderr}` }
}
const git = (...args) => {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: REPO, env: env(), encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
}
const lines = () => (existsSync(LOG) ? readFileSync(LOG, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : [])
const reviews = () => lines().filter((e) => e.type === 'review')
const calls = () => readdirSync(CALLS).map((f) => JSON.parse(readFileSync(join(CALLS, f), 'utf8')))
const picks = () => (existsSync(PICKS) ? readFileSync(PICKS, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : [])
const shown = (extra) => {
  const r = run(['--show-config'], extra)
  assert.equal(r.status, 0, r.out)
  return JSON.parse(r.stdout)
}
const usage = (map) => ({ STUB_USAGE: JSON.stringify(map) })
const config = (value) => { mkdirSync(dirname(HOME_CONFIG), { recursive: true }); writeFileSync(HOME_CONFIG, JSON.stringify(value)) }

beforeEach(() => {
  for (const p of [HOME, REPO, CALLS]) { rmSync(p, { recursive: true, force: true }); mkdirSync(p, { recursive: true }) }
  rmSync(PICKS, { force: true })
  git('init', '-q', '-b', 'main')
  writeFileSync(join(REPO, 'a.js'), 'export const a = 1\n')
  git('add', '.'); git('commit', '-qm', 'base'); git('checkout', '-qb', 'feat')
  writeFileSync(join(REPO, 'a.js'), 'export const a = 2\n')
  git('add', '.'); git('commit', '-qm', 'change')
})

test('an automatic pick without a known author refuses in one line before any reviewer runs', () => {
  for (const extra of [{}, { REVIEW_AUTHOR: 'nobody-known' }, { REVIEW_PICK: 'rotate' }, { REVIEW_AUTHOR: 'agy' }]) {
    const r = run([], extra)
    assert.notEqual(r.status, 0, r.out)
    const line = r.stderr.split('\n').filter((l) => l.includes('REVIEW_AUTHOR'))
    assert.equal(line.length, 1, r.stderr)
    assert.match(line[0], /set REVIEW_AUTHOR=<builder family>/)
    assert.equal(calls().length, 0, 'no reviewer CLI ran')
    assert.equal(reviews().length, 0)
  }
  assert.match(shown({}).notes.join('\n'), /author unknown — crossFamily not applied/)
  // Named picks, classifiers, explicit reviewers and crossFamily off never need the author.
  for (const extra of [{ REVIEW_PICK: 'opus' }, { REVIEW_PICK: 'pick-helper' }, { REVIEW_REVIEWER: 'sol' }, { REVIEW_CROSS_FAMILY: 'off' }]) {
    const r = run(['--code-only'], extra)
    assert.equal(r.status, 0, `${JSON.stringify(extra)}: ${r.out}`)
  }
})

test('a misspelled pick or a command pick ignored from a tracked repo config falls back to an automatic pick', () => {
  const r = run([], { REVIEW_PICK: 'frist' })
  assert.notEqual(r.status, 0, r.out)
  assert.match(r.stderr, /REVIEW_AUTHOR is not set.*set REVIEW_AUTHOR=<builder family>/)
  assert.equal(calls().length, 0, 'no reviewer CLI ran')
  const typo = shown({ REVIEW_PICK: 'frist', REVIEW_AUTHOR: 'grok', ...usage({ sol: 'limited' }) })
  assert.equal(typo.selected.family, 'opus', 'the out-of-usage first member is skipped')
  assert.deepEqual(picks().map((p) => p.argv.join(' ')), ['--pick reviewer --json'])
  // A repo config may name a family, never a command: its pick-helper is ignored and the walk runs.
  mkdirSync(join(REPO, '.claude'), { recursive: true })
  writeFileSync(join(REPO, '.claude', 'review-config.json'), JSON.stringify({ pick: 'pick-helper' }))
  git('add', '.'); git('commit', '-qm', 'repo config')
  const ignored = run(['--code-only'])
  assert.notEqual(ignored.status, 0, ignored.out)
  assert.match(ignored.stderr, /set REVIEW_AUTHOR=<builder family>/)
  assert.equal(shown({ REVIEW_AUTHOR: 'grok', ...usage({ sol: 'limited' }) }).selected.family, 'opus')
})

test('prefer: the first usable member on another vendor; usage read once, with a 5 s refresh timeout', () => {
  const cfg = shown({ REVIEW_AUTHOR: 'sol', ...usage({ opus: 'limited' }) })
  assert.equal(cfg.selected.family, 'fable')
  assert.match(cfg.why, /crossFamily=prefer skipped codex/)
  assert.match(cfg.notes.join('\n'), /reviewer role out of usage: opus \(cached usage is exhausted\)/)
  assert.deepEqual(picks().map((p) => [p.argv.join(' '), p.timeout]), [['--pick reviewer --json', '5000']])
  assert.equal(shown({ REVIEW_AUTHOR: 'opus' }).selected.family, 'sol')
  assert.equal(shown({ REVIEW_AUTHOR: 'opus', REVIEW_CROSS_FAMILY: 'prefer', ...usage({ sol: 'available' }) }).selected.family, 'sol')
})

test('prefer: no other vendor usable takes the author\'s vendor at once, says so, and records it', () => {
  const r = run(['--code-only'], { REVIEW_AUTHOR: 'opus', ...usage({ sol: 'limited' }) })
  assert.equal(r.status, 0, r.out)
  assert.match(r.stdout, /▶ reviewer · opus .*same vendor: other vendors out of usage \(author opus is claude\)/)
  const record = reviews().at(-1)
  assert.equal(record.family, 'opus')
  assert.equal(record.sameVendor, 'other vendors out of usage')
  // The fix check walks the same way and records it too.
  writeFileSync(join(REPO, 'a.js'), 'export const a = 3\n')
  git('add', '.'); git('commit', '-qm', 'fix')
  const check = run(['--fix-check', record.id], { REVIEW_AUTHOR: 'opus', ...usage({ sol: 'limited' }) })
  assert.equal(check.status, 0, check.out)
  const fix = reviews().at(-1)
  assert.equal(fix.kind, 'fix-check')
  assert.equal(fix.sameVendor, 'other vendors out of usage')
  // A usable other vendor records nothing.
  assert.equal(run(['--code-only'], { REVIEW_AUTHOR: 'opus' }).status, 0)
  assert.equal(Object.hasOwn(reviews().at(-1), 'sameVendor'), false)
})

test('the close summary names a same-vendor review', () => {
  const r = run(['--code-only'], { REVIEW_AUTHOR: 'opus', ...usage({ sol: 'limited' }) })
  assert.equal(r.status, 0, r.out)
  const id = reviews().at(-1).id
  const statusFile = join(ROOT, 'status.json')
  writeFileSync(statusFile, '{}')
  const closed = run(['--close', id, '--status', statusFile, '--test-cmd', 'true'])
  assert.equal(closed.status, 0, closed.out)
  const summary = run(['--summary'])
  assert.equal(summary.status, 0, summary.out)
  assert.match(summary.stdout, /^Reviewer: opus \(claude-stub-opus\) — same vendor: other vendors out of usage$/m)
})

test('every member out of usage: role order with a note; never a stop', () => {
  const cfg = shown({ REVIEW_AUTHOR: 'opus', ...usage({ sol: 'limited', opus: 'limited', fable: 'limited' }) })
  assert.equal(cfg.selected.family, 'sol')
  assert.match(cfg.notes.join('\n'), /every reviewer role member is out of usage — using role order/)
  const off = shown({ REVIEW_CROSS_FAMILY: 'off', ...usage({ sol: 'limited' }) })
  assert.equal(off.selected.family, 'opus', 'crossFamily off: the first usable member')
})

test('rotate turns over the usable candidates only', () => {
  mkdirSync(dirname(LOG), { recursive: true })
  writeFileSync(LOG, `${JSON.stringify({ type: 'review', family: 'sol' })}\n`)
  assert.equal(shown({ REVIEW_PICK: 'rotate', REVIEW_AUTHOR: 'grok', ...usage({ opus: 'limited' }) }).selected.family, 'fable')
})

test('usage that cannot be read counts every member usable, said once', () => {
  for (const STUB_PICK of ['fail', 'text']) {
    const cfg = shown({ REVIEW_AUTHOR: 'sol', STUB_PICK })
    assert.equal(cfg.selected.family, 'opus')
    const notes = cfg.notes.filter((n) => /usage unknown/.test(n))
    assert.equal(notes.length, 1, cfg.notes.join('\n'))
  }
})

test('named picks, classifiers, force rules, routing and explicit reviewers never read usage', () => {
  for (const extra of [{ REVIEW_PICK: 'opus' }, { REVIEW_PICK: 'pick-helper' }, { REVIEW_REVIEWER: 'sol' }]) {
    rmSync(PICKS, { force: true })
    assert.equal(run(['--code-only'], { REVIEW_AUTHOR: 'opus', ...extra, ...usage({ opus: 'limited', sol: 'limited' }) }).status, 0)
    assert.deepEqual(picks(), [], JSON.stringify(extra))
  }
  config({ routing: [{ family: 'opus' }] })
  rmSync(PICKS, { force: true })
  assert.equal(shown({ ...usage({ opus: 'limited' }) }).selected.family, 'opus')
  assert.deepEqual(picks(), [])
  config({ force: [{ paths: ['a.js'], family: 'fable' }] })
  assert.equal(shown({ REVIEW_AUTHOR: 'opus', ...usage({ fable: 'limited' }) }).selected.family, 'fable')
  assert.deepEqual(picks(), [])
})

test('security: role order with members out of usage last; no vendor ordering; --security-only needs no author', () => {
  config({ security: { run: 'always' } })
  const r = run([], { REVIEW_AUTHOR: 'sol', ...usage({ fable: 'limited' }) })
  assert.equal(r.status, 0, r.out)
  const sec = reviews().at(-1).security
  assert.equal(sec.family, 'sol', 'fable is out of usage, so sol runs first even on the code reviewer\'s vendor')
  assert.equal(sec.why, 'security role, in role order, fable last (out of usage); exempt from crossFamily')
  const usable = run([], { REVIEW_AUTHOR: 'sol' })
  assert.equal(usable.status, 0, usable.out)
  assert.equal(reviews().at(-1).security.family, 'fable', 'claude code reviewer and claude security member: role order wins')
  const only = run(['--security-only'], usage({ fable: 'limited' }))
  assert.equal(only.status, 0, only.out)
  assert.match(only.stdout, /▶ security · sol /)
  assert.deepEqual(picks().filter((p) => p.argv[1] === 'security').map((p) => p.timeout), ['5000', '5000', '5000'])
})
