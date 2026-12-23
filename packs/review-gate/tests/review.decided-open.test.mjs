import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, beforeEach, test } from 'node:test'
import { fileURLToPath } from 'node:url'

// One instruction per finding: a (record, finding) pair handed to a review as an open finding to check again is not also
// listed as "Already decided" in the same prompt, for the code reviewer and for the security pass. Every other decided
// entry stays. The records are made by real reviews through stub CLIs that record every prompt; temporary HOME and Git
// config; no real model.
const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'runtime', 'review.mjs')
const ROOT = mkdtempSync(join(tmpdir(), 'review-decided-open-test-'))
const HOME = join(ROOT, 'home'), REPO = join(ROOT, 'repo'), BIN = join(ROOT, 'bin'), CALLS = join(ROOT, 'calls.jsonl')
const LOG = join(HOME, '.agent-config-studio/review-log/review-log.jsonl')
const HOME_CONFIG = join(HOME, '.agent-config-studio/review-gate/config.json')
const MARKER = 'SECURITY REVIEW ONLY.'
const DECIDED = "Already decided; don't re-raise without new evidence:\n"
mkdirSync(BIN)
const stub = (name, body) => {
  writeFileSync(join(BIN, name), `#!${process.execPath}\n${body}`)
  chmodSync(join(BIN, name), 0o755)
}
stub('model-id', `
const a = process.argv.slice(2), ids = { sol: 'gpt-stub-sol', opus: 'claude-stub-opus', grok: 'grok-stub' }
if (a[0] === '--role') {
  const use = a[1] === 'security' ? ['opus', 'sol'] : ['sol', 'opus', 'grok']
  console.log(JSON.stringify({ use, ids: use.map((f) => ids[f]) }))
} else if (a[0] === '--flavor') console.log(JSON.stringify({ flavor: { effort: 'high' } }))
else console.log(ids[a[0]] || 'stub-' + a[0])
`)
const modelBody = `
const fs = require('node:fs')
const a = process.argv.slice(2), cli = require('node:path').basename(process.argv[1])
if (a[0] === 'mcp') { console.log('[]'); process.exit(0) }
if (a[0] === 'inspect') { console.log(JSON.stringify({ mcpServers: [], plugins: [] })); process.exit(0) }
const schema = a.includes('--output-schema') ? fs.readFileSync(a[a.indexOf('--output-schema')+1],'utf8') : a[a.indexOf('--json-schema')+1]
const prompt = cli === 'codex' ? a.at(-1) : cli === 'claude' ? fs.readFileSync(0, 'utf8') : a[a.indexOf('-p')+1]
const kind = schema.includes('"scores"') ? 'scores' : schema.includes('"verdicts"') ? 'verdicts' : prompt.includes(${JSON.stringify(MARKER)}) ? 'security' : 'code'
fs.appendFileSync(${JSON.stringify(CALLS)}, JSON.stringify({ cli, kind, prompt }) + '\\n')
const reply = kind === 'scores' ? '{"scores":[]}' : kind === 'verdicts' ? '{"verdicts":[]}'
  : kind === 'security' ? '{"findings":[]}' : (process.env.STUB_FINDINGS || '{"findings":[]}')
if (a.includes('-o')) fs.writeFileSync(a[a.indexOf('-o')+1], reply)
else console.log(JSON.stringify({ structured_output: JSON.parse(reply), structuredOutput: JSON.parse(reply), modelUsage: { 'stub-grok': {} } }))
`
for (const name of ['codex', 'claude', 'grok']) stub(name, modelBody)
after(() => rmSync(ROOT, { recursive: true, force: true }))

const env = (extra = {}) => ({ HOME, CODEX_HOME: join(HOME, '.codex'), GROK_HOME: join(HOME, '.grok'), GIT_CONFIG_GLOBAL: join(HOME, 'isolated.gitconfig'),
  GIT_CONFIG_NOSYSTEM: '1', PATH: [BIN, dirname(process.execPath), '/usr/bin', '/bin'].join(':'), TMPDIR: ROOT, REVIEW_BASE: 'main',
  REVIEW_REVIEWER: 'sol', REVIEW_AUTHOR: 'claude', ...extra })
function run(command, args, extra = {}) {
  const r = spawnSync(command, args, { cwd: REPO, env: env(extra), encoding: 'utf8', timeout: 90000, maxBuffer: 64 * 1024 * 1024 })
  return { ...r, out: `${r.stdout || ''}\n${r.stderr || ''}` }
}
function git(...args) {
  const r = run('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args])
  assert.equal(r.status, 0, r.out)
  return r.stdout.trim()
}
function commit(files) {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(REPO, path)), { recursive: true })
    writeFileSync(join(REPO, path), text)
  }
  git('add', ...Object.keys(files)); git('commit', '-qm', `change ${Object.keys(files).join(' ')}`)
}
const records = () => existsSync(LOG) ? readFileSync(LOG, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : []
const seed = (...entries) => appendFileSync(LOG, entries.map((e) => JSON.stringify(e)).join('\n') + '\n')
const calls = () => existsSync(CALLS) ? readFileSync(CALLS, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : []
function review(findings, extra = {}, args = []) {
  rmSync(CALLS, { force: true })
  const r = run(process.execPath, [SCRIPT, ...args], { STUB_FINDINGS: JSON.stringify({ findings }), ...extra })
  assert.equal(r.status, 0, r.out)
  return { record: records().filter((e) => e.type === 'review' && e.kind === 'review').at(-1), calls: calls() }
}
// The (review, finding) pairs a prompt lists as already decided.
function decided(prompt) {
  const at = prompt.indexOf(DECIDED)
  if (at < 0) return []
  const line = prompt.slice(at + DECIDED.length).split('\n')[0]
  return JSON.parse(line).map((d) => `${d.review} ${d.finding}`)
}
const openListed = (prompt, record, id) => prompt.includes(`(review ${record.id}, ${id})`)

const APP = 'export const one = 1\nexport const two = 2\nexport const three = 3\n'
const scored = (over) => ({ issue: 'one is wrong', file: 'src/app.ts', line: '1', quote: 'export const one = 1', suggestion: 'fix it',
  likelihood: 5, impact: 5, protected: false, trigger: 'importing app', ...over })
// Likelihood 1 bands both LOW, so both are filed; only the protected one is open to later reviews.
const PROTECTED_FILED = scored({ issue: 'one leaks a token', likelihood: 1, impact: 9, protected: true })
const PLAIN_FILED = scored({ issue: 'two is oddly named', line: '2', quote: 'export const two = 2', likelihood: 1, impact: 2 })

beforeEach(() => {
  for (const path of [HOME, REPO, CALLS]) rmSync(path, { recursive: true, force: true })
  mkdirSync(dirname(LOG), { recursive: true }); mkdirSync(REPO)
  mkdirSync(dirname(HOME_CONFIG), { recursive: true }); writeFileSync(HOME_CONFIG, JSON.stringify({ security: { run: 'required' } }))
  git('init', '-q', '-b', 'main')
  commit({ 'README.md': 'base\n' })
  git('checkout', '-qb', 'feat')
  commit({ 'src/app.ts': APP, 'src/other.ts': 'export const other = 1\n' })
})

test('1 a protected filed finding is open, not decided, for the code reviewer and the security pass; a plain filed one stays decided', () => {
  const { record: a } = review([PROTECTED_FILED, PLAIN_FILED])
  assert.deepEqual(a.findingDetails.map((f) => [f.id, f.filed, f.protected]), [['f1', true, true], ['f2', true, false]])
  const { calls: next } = review([])
  const code = next.filter((c) => c.kind === 'code'), security = next.filter((c) => c.kind === 'security')
  assert.equal(code.length, 1, JSON.stringify(next.map((c) => c.kind)))
  assert.equal(security.length, 1, JSON.stringify(next.map((c) => c.kind)))
  for (const { prompt } of [...code, ...security]) {
    assert.ok(openListed(prompt, a, 'f1'), 'f1 is handed as an open finding')
    assert.ok(!decided(prompt).includes(`${a.id} f1`), 'f1 is not also already decided')
    assert.ok(decided(prompt).includes(`${a.id} f2`), 'the unprotected filed f2 stays decided')
    assert.ok(!openListed(prompt, a, 'f2'))
  }
})

test('2 the same finding id on another, closed record stays decided', () => {
  const { record: b } = review([scored({ issue: 'b one is odd', likelihood: 1, impact: 2 })])
  seed({ type: 'close', review: b.id, statuses: {} })
  const { record: a } = review([PROTECTED_FILED])
  assert.equal(a.findingDetails[0].id, 'f1')
  const { calls: next } = review([])
  const code = next.find((c) => c.kind === 'code')
  assert.ok(openListed(code.prompt, a, 'f1'))
  assert.ok(!openListed(code.prompt, b, 'f1'))
  assert.ok(!decided(code.prompt).includes(`${a.id} f1`))
  assert.ok(decided(code.prompt).includes(`${b.id} f1`))
})

test('3 a rejected decision from a close stays decided', () => {
  const { record: c } = review([scored({ issue: 'three is wrong', line: '3', quote: 'export const three = 3' })])
  seed({ type: 'close', review: c.id, statuses: { f1: { status: 'rejected', reason: 'intended' } } })
  const { record: a } = review([PROTECTED_FILED])
  const { calls: next } = review([])
  const code = next.find((c) => c.kind === 'code')
  assert.ok(decided(code.prompt).includes(`${c.id} f1`))
  assert.ok(!decided(code.prompt).includes(`${a.id} f1`))
})

test('4 a --code-only run, handed no open findings, still lists the protected filed pair as decided', () => {
  const { record: a } = review([PROTECTED_FILED])
  const { calls: next } = review([], {}, ['--code-only'])
  const code = next.find((c) => c.kind === 'code')
  assert.ok(!openListed(code.prompt, a, 'f1'))
  assert.ok(decided(code.prompt).includes(`${a.id} f1`))
})

test('5 a slice that leaves the protected finding out keeps it decided there', () => {
  const { record: a } = review([PROTECTED_FILED])
  const { calls: next } = review([], { REVIEW_PATHS: 'src/other.ts' })
  const code = next.find((c) => c.kind === 'code')
  assert.ok(!openListed(code.prompt, a, 'f1'))
  assert.ok(decided(code.prompt).includes(`${a.id} f1`))
})
