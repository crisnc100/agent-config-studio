import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, beforeEach, test } from 'node:test'
import { fileURLToPath } from 'node:url'

// Findings that mean something: the pre-existing tag (with inDiff on the review diff), grouped instances, response
// labels at close with --noise-report, and the fixCheck option. Stub CLIs, temporary HOME and Git config; no real model.
const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'runtime', 'review.mjs')
const ROOT = mkdtempSync(join(tmpdir(), 'review-findings-test-'))
const HOME = join(ROOT, 'home'), REPO = join(ROOT, 'repo'), BIN = join(ROOT, 'bin'), CALLS = join(ROOT, 'calls')
const LOG = join(HOME, '.agent-config-studio/review-log/review-log.jsonl')
const HOME_CONFIG = join(HOME, '.agent-config-studio/review-gate/config.json')
mkdirSync(BIN)
const stub = (name, body) => {
  writeFileSync(join(BIN, name), `#!${process.execPath}\n${body}`)
  chmodSync(join(BIN, name), 0o755)
}
stub('model-id', `const a=process.argv.slice(2), ids={sol:'gpt-stub-sol',opus:'claude-stub-opus',grok:'grok-stub'}; console.log(a[0]==='--role' ? JSON.stringify({use:['sol','opus','grok'],ids:['gpt-stub-sol','claude-stub-opus','grok-stub']}) : a[0]==='--flavor' ? JSON.stringify({flavor:{effort:'high'}}) : ids[a[0]] || 'stub-'+a[0])`)
const modelBody = `
const fs = require('node:fs'), path = require('node:path')
const a = process.argv.slice(2)
if (a[0] === 'mcp') { console.log('[]'); process.exit(0) }
const schema = a.includes('--output-schema') ? fs.readFileSync(a[a.indexOf('--output-schema')+1],'utf8') : a[a.indexOf('--json-schema')+1]
const cli = path.basename(process.argv[1])
const prompt = a.includes('--output-schema') ? a.at(-1) : cli === 'claude' ? fs.readFileSync(0, 'utf8') : a[1]
if (cli === 'claude' && (!a.includes('-p') || (a[a.indexOf('-p')+1] !== undefined && !a[a.indexOf('-p')+1].startsWith('-')) || !prompt)) { console.error('claude stub: expected -p and non-empty stdin'); process.exit(2) }
fs.writeFileSync(path.join(${JSON.stringify(CALLS)}, process.pid+'-'+Date.now()+'.json'), JSON.stringify({prompt, schema}))
const reply = schema.includes('"scores"') ? '{"scores":[]}'
  : schema.includes('"verdicts"') ? '{"verdicts":[]}'
  : (process.env.STUB_FINDINGS || '{"findings":[]}')
if (a.includes('-o')) fs.writeFileSync(a[a.indexOf('-o')+1], reply)
else console.log(JSON.stringify({structured_output:JSON.parse(reply),structuredOutput:JSON.parse(reply),modelUsage:{'stub-grok':{}}}))
`
for (const name of ['codex', 'claude', 'grok']) stub(name, modelBody)
stub('jev', 'process.exit(1)')
after(() => rmSync(ROOT, { recursive: true, force: true }))

const env = (extra = {}) => ({ HOME, CODEX_HOME: join(HOME, '.codex'), GROK_HOME: join(HOME, '.grok'), GIT_CONFIG_GLOBAL: join(HOME, 'isolated.gitconfig'),
  GIT_CONFIG_NOSYSTEM: '1', PATH: [BIN, dirname(process.execPath), '/usr/bin', '/bin'].join(':'), TMPDIR: ROOT, REVIEW_BASE: 'main', REVIEW_REVIEWER: 'sol', REVIEW_CLASSIFIER: 'jev', ...extra })
function run(command, args, extra = {}, input = undefined) {
  const r = spawnSync(command, args, { cwd: REPO, env: env(extra), encoding: 'utf8', timeout: 60000, maxBuffer: 64 * 1024 * 1024, ...(input !== undefined && { input }) })
  return { ...r, out: `${r.stdout || ''}\n${r.stderr || ''}` }
}
const script = (args, extra = {}, input = undefined) => run(process.execPath, [SCRIPT, ...args], extra, input)
function git(...args) {
  const r = run('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args])
  assert.equal(r.status, 0, r.out)
  return r.stdout.trim()
}
function write(files) {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(REPO, path)), { recursive: true })
    writeFileSync(join(REPO, path), text)
  }
}
function commit(files, message = `change ${Object.keys(files).join(' ')}`) {
  write(files)
  git('add', ...Object.keys(files)); git('commit', '-qm', message)
  return git('rev-parse', 'HEAD')
}
const records = () => existsSync(LOG) ? readFileSync(LOG, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : []
const allowed = (r) => assert.equal(r.status, 0, r.out)
const prompts = () => readdirSync(CALLS).sort().map((name) => JSON.parse(readFileSync(join(CALLS, name), 'utf8')))
const homeConfig = (value) => { mkdirSync(dirname(HOME_CONFIG), { recursive: true }); writeFileSync(HOME_CONFIG, JSON.stringify(value)) }
function close(id, statuses, extra = {}) {
  const path = join(ROOT, 'statuses.json')
  writeFileSync(path, JSON.stringify(statuses))
  const before = records().length
  const r = script(['--close', id, '--status', path, '--test-cmd', 'true'], extra)
  return { ...r, record: records().length > before ? records().at(-1) : null }
}
function closed(id, statuses, extra = {}) {
  const r = close(id, statuses, extra)
  allowed(r); assert.equal(r.record?.type, 'close', r.out); assert.equal(r.record.status, 'complete', r.out)
  return r.record
}
function refused(id, statuses, pattern, extra = {}) {
  const r = close(id, statuses, extra)
  assert.notEqual(r.status, 0, r.out); assert.equal(r.record, null, 'a refused close logs nothing')
  if (typeof pattern === 'string') assert.ok(r.stderr.includes(pattern), r.out)
  else assert.match(r.out, pattern)
  return r
}
const summary = () => { const r = script(['--summary']); allowed(r); return r.stdout }
// A REFUTED verdict from a family that did not review, appended as a dispute record: the refutation a rejection needs.
const refute = (review, finding) => appendFileSync(LOG, `${JSON.stringify({ type: 'dispute', ts: new Date().toISOString(), review, finding, verdict: 'REFUTED', verifier: 'opus', family: 'sol' })}\n`)

// src/one.js has 20 lines `export const vN = N`; the branch changes line 2 (so lines 1-5 are within 3 of the diff).
const lines = (over = {}, n = 20, name = 'v') => Array.from({ length: n }, (_, i) => over[i + 1] ?? `export const ${name}${i + 1} = ${i + 1}`).join('\n') + '\n'
const scored = (over = {}) => ({ issue: 'v2 is wrong', file: 'src/one.js', line: '2', quote: 'export const v2 = 20', suggestion: 'use 2',
  likelihood: 5, impact: 5, protected: false, trigger: 'importing v2 at startup', ...over })
// An old bug at src/one.js:18, which the branch never touched.
const OLD = scored({ issue: 'v18 overflows', line: '18', quote: 'export const v18 = 18', trigger: 'reading v18', preExisting: true })
function reviewed(findings = [], extra = {}, args = []) {
  const r = script(args, { STUB_FINDINGS: JSON.stringify({ findings }), ...extra })
  allowed(r)
  return Object.assign(records().filter((e) => e.type === 'review' && e.kind === 'review').at(-1), { out: r.out })
}
function fixChecked(review, findings = [], fix = { 'src/one.js': lines({ 2: 'export const v2 = 2' }), 'src/one.test.js': 'test v2\n' }) {
  commit(fix)
  allowed(script(['--fix-check', review.id], { STUB_FINDINGS: JSON.stringify({ findings }) }))
  const check = records().at(-1)
  assert.equal(check.kind, 'fix-check'); assert.equal(check.review, review.id)
  return check
}
const section = (text, title) => {
  const all = text.trimEnd().split('\n'), at = all.indexOf(title)
  if (at === -1) return null
  const end = all.findIndex((l, i) => i > at && /^(Deferred findings|Pre-existing \(not introduced here\)|Merge tier: )/.test(l))
  return all.slice(at + 1, end === -1 ? undefined : end)
}

beforeEach(() => {
  for (const path of [HOME, REPO, CALLS]) rmSync(path, { recursive: true, force: true })
  mkdirSync(dirname(LOG), { recursive: true }); mkdirSync(REPO); mkdirSync(CALLS)
  git('init', '-q', '-b', 'main')
  commit({ 'README.md': 'base\n', 'src/one.js': lines() })
  git('checkout', '-qb', 'feat')
  commit({ 'src/one.js': lines({ 2: 'export const v2 = 20' }) })
})

// ── 1. pre-existing ─────────────────────────────────────────────────────────
test('P1 a pre-existing finding outside the diff is recorded with inDiff false, needs no status, and is listed in --summary, not under Deferred findings', () => {
  const review = reviewed([OLD])
  const [f] = review.findingDetails
  assert.equal(f.preExisting, true); assert.equal(f.inDiff, false)
  assert.match(readFileSync(join(REPO, review.dir, 'code-review.md'), 'utf8'), /pre-existing \(not introduced here\), no close status needed/)
  const record = closed(review.id, {})
  assert.equal(record.tier, 'medium', JSON.stringify(record.tierReasons))
  assert.ok(!record.tierReasons.some((r) => /deferred/.test(r)), JSON.stringify(record.tierReasons))
  const text = summary()
  assert.deepEqual(section(text, 'Deferred findings'), ['none'])
  assert.deepEqual(section(text, 'Pre-existing (not introduced here)'),
    ['f1 MEDIUM 25/100 (likelihood 5/10 × impact 5/10) src/one.js:18 — v18 overflows; Trigger: reading v18'])
  // --deferred does not list it either.
  assert.ok(!script(['--deferred']).stdout.includes('v18 overflows'))
})
test('P1 a pre-existing claim inside the diff is ignored (logged as such) and still blocks', () => {
  const review = reviewed([scored({ preExisting: true })])
  const [f] = review.findingDetails
  assert.equal(f.preExisting, true); assert.equal(f.inDiff, true)
  assert.match(review.out, /f1: marked pre-existing, but it is within 3 lines of a line this branch changed; it counts as the branch's/)
  refused(review.id, {}, /Finding f1 needs a fixed or rejected status/)
})
test('P1 inDiff that cannot be computed (an unlocated finding) is null, and the finding is not pre-existing', () => {
  const review = reviewed([scored({ line: '18', quote: 'not in the file', preExisting: true })])
  const [f] = review.findingDetails
  assert.equal(f.status, 'unverified-quote'); assert.equal(f.inDiff, null)
  refused(review.id, {}, /Finding f1 needs a fixed or rejected status/)
})
test('P1 a protected pre-existing finding is listed first as Pre-existing HIGH, makes the merge tier HIGH, and never blocks the close', () => {
  const review = reviewed([OLD, scored({ issue: 'v17 leaks a secret', line: '17', quote: 'export const v17 = 17', likelihood: 2, impact: 3, protected: true, trigger: 'reading v17', preExisting: true })])
  const record = closed(review.id, {})
  assert.equal(record.tier, 'high')
  assert.ok(record.tierReasons.includes('pre-existing protected: f2'), JSON.stringify(record.tierReasons))
  assert.ok(!record.tierReasons.some((r) => /deferred/.test(r)), JSON.stringify(record.tierReasons))
  const text = summary()
  assert.deepEqual(section(text, 'Pre-existing (not introduced here)'), [
    'Pre-existing HIGH f2 MEDIUM 6/100 (likelihood 2/10 × impact 3/10) src/one.js:17 — v17 leaks a secret; Trigger: reading v17',
    'f1 MEDIUM 25/100 (likelihood 5/10 × impact 5/10) src/one.js:18 — v18 overflows; Trigger: reading v18',
  ])
  assert.match(text, /^Merge tier: HIGH \(.*pre-existing protected: f2.*\)/m)
  const tier = JSON.parse(script(['--tier-json']).stdout)
  assert.equal(tier.tier, 'high'); assert.deepEqual(tier.deferred, [])
})
test('P1 a pre-existing finding that was fixed anyway leaves the summary list and the tier', () => {
  const review = reviewed([scored({ ...OLD, protected: true })])
  commit({ 'src/one.js': lines({ 2: 'export const v2 = 20', 18: 'export const v18 = 0' }) })
  allowed(script(['--fix-check', review.id]))
  const record = closed(review.id, { f1: { status: 'fixed', response: 'real' } })
  assert.ok(!record.tierReasons.some((r) => /pre-existing/.test(r)), JSON.stringify(record.tierReasons))
  assert.equal(section(summary(), 'Pre-existing (not introduced here)'), null)
})
test('P1 the reviewer is asked for preExisting and instances; the schema lists both as required and nullable', () => {
  reviewed([])
  const call = prompts().find((c) => c.prompt.includes('CODE CORRECTNESS'))
  assert.match(call.prompt, /preExisting/); assert.match(call.prompt, /instances/)
  const schema = JSON.parse(call.schema).properties.findings.items
  for (const key of ['preExisting', 'instances']) {
    assert.ok(schema.required.includes(key), key)
    assert.ok(schema.properties[key].type.includes('null'), key)
  }
  const item = schema.properties.instances.items
  assert.deepEqual(item.required, ['file', 'line', 'quote']); assert.equal(item.additionalProperties, false)
})
test('P1 a fix-check finding marked preExisting is never pre-existing: it still needs a status', () => {
  const review = reviewed([scored()])
  const check = fixChecked(review, [{ ...OLD, line: '18' }])
  assert.equal(check.findingDetails[0].inDiff, undefined)
  refused(review.id, { f1: { status: 'fixed', response: 'real' } }, /Finding x1 needs a fixed or rejected status/)
  const prompt = prompts().find((c) => c.prompt.startsWith('Fix check:')).prompt
  assert.ok(!/preExisting/.test(prompt), 'the fix check is not asked for preExisting')
})
test('P1 reviewer JSON cannot set inDiff', () => {
  const review = reviewed([scored({ preExisting: true, inDiff: false })])
  assert.equal(review.findingDetails[0].inDiff, true)
  refused(review.id, {}, /Finding f1 needs a fixed or rejected status/)
})

// ── 2. grouped instances ────────────────────────────────────────────────────
// The branch also adds src/two.js (10 lines `export const wN = 20`), the same defect again at w1.
const two = (over = {}) => lines({ 1: 'export const w1 = 20', ...over }, 10, 'w')
const GROUPED = scored({ issue: 'constants set to 20', instances: [
  { file: 'src/two.js', line: '1', quote: 'export const w1 = 20' },
  { file: 'src/one.js', line: '2', quote: 'export const v2 = 20' },
] })
test('I1 two located instances: one finding, both places recorded, one fixed status once the fix check read the changed one; the file the fix restored to the base needs only the asking', () => {
  commit({ 'src/two.js': two() })
  const review = reviewed([GROUPED])
  assert.equal(review.findingDetails.length, 1)
  const [f] = review.findingDetails
  assert.deepEqual(f.instances, GROUPED.instances)
  assert.equal(f.instancesDropped, undefined)
  assert.deepEqual(review.instancePaths, { f1: ['src/two.js', 'src/one.js'] })
  assert.match(readFileSync(join(REPO, review.dir, 'code-review.md'), 'utf8'), /\n  Also at: src\/two\.js:1, src\/one\.js:2\n/)
  commit({ 'src/one.js': lines(), 'src/two.js': two({ 1: 'export const w1 = 1' }) })
  allowed(script(['--fix-check', review.id]))
  const check = records().at(-1)
  assert.deepEqual(check.manifest.read.map(([p]) => p), ['src/two.js'], 'src/one.js is back at its base state: no section to read')
  assert.deepEqual(check.asked, ['f1'])
  const record = closed(review.id, { f1: { status: 'fixed', response: 'real' } })
  assert.deepEqual(record.unseen, [])
})
test('I2 an unlocated instance is dropped with a note; the finding keeps its located places', () => {
  commit({ 'src/two.js': two() })
  const review = reviewed([scored({ instances: [{ file: 'src/two.js', line: '1', quote: 'not there' }, { file: 'src/one.js', line: '2', quote: 'export const v2 = 20' }] })])
  const [f] = review.findingDetails
  assert.deepEqual(f.instances, [{ file: 'src/one.js', line: '2', quote: 'export const v2 = 20' }])
  assert.deepEqual(f.instancesDropped, [{ file: 'src/two.js', line: '1', quoteCheck: 'quote not found within ±5 lines of src/two.js:1' }])
  assert.match(review.out, /f1: 1 instance\(s\) could not be located and were dropped: src\/two\.js:1/)
  assert.deepEqual(review.instancePaths, { f1: ['src/one.js'] })
})
test('I2 an unlocated main location makes the finding unlocated, whatever its instances; null instances are absent', () => {
  commit({ 'src/two.js': two() })
  const review = reviewed([scored({ quote: 'nowhere', instances: GROUPED.instances }), scored({ line: '3', quote: 'export const v3 = 3', instances: null, preExisting: null })])
  const [bad, plain] = review.findingDetails.sort((a, b) => a.line.localeCompare(b.line))
  assert.equal(bad.status, 'unverified-quote'); assert.equal(bad.instances, undefined)
  assert.equal(review.instancePaths, undefined)
  assert.ok(!Object.hasOwn(plain, 'instances') && !Object.hasOwn(plain, 'preExisting'), JSON.stringify(plain))
})
test('I3 the fix check is shown every instance of the original findings; a pre-existing finding with an instance in the diff is not pre-existing', () => {
  commit({ 'src/two.js': two() })
  const review = reviewed([GROUPED, { ...OLD, instances: [{ file: 'src/two.js', line: '1', quote: 'export const w1 = 20' }] }])
  assert.equal(review.findingDetails[1].inDiff, true)
  fixChecked(review)
  const prompt = prompts().find((c) => c.prompt.startsWith('Fix check:')).prompt
  assert.match(prompt, /- f1 MEDIUM src\/one\.js:2 — constants set to 20; Trigger: importing v2 at startup; also at src\/two\.js:1, src\/one\.js:2/)
})
test('I3 the summary lists a deferred or pre-existing finding\'s other places', () => {
  const review = reviewed([{ ...OLD, instances: [{ file: 'src/one.js', line: '19', quote: 'export const v19 = 19' }] }])
  assert.equal(review.findingDetails[0].inDiff, false)
  closed(review.id, {})
  assert.deepEqual(section(summary(), 'Pre-existing (not introduced here)'),
    ['f1 MEDIUM 25/100 (likelihood 5/10 × impact 5/10) src/one.js:18 — v18 overflows; Trigger: reading v18; also at src/one.js:19'])
})

// ── 3. response labels and --noise-report ───────────────────────────────────
test('R1 a fixed status may say real or unimportant; anything else is refused, and the label is logged on the close', () => {
  const review = reviewed([scored()])
  commit({ 'src/one.js': lines() })
  allowed(script(['--fix-check', review.id]))
  refused(review.id, { f1: { status: 'fixed', response: 'wrong' } }, 'Fixed f1 response must be real or unimportant')
  refused(review.id, { f1: { status: 'fixed', response: 'nice' } }, 'Fixed f1 response must be real or unimportant')
  const record = closed(review.id, { f1: { status: 'fixed', response: 'unimportant' } })
  assert.equal(record.statuses.f1.response, 'unimportant')
})
test('R1 a rejection may say wrong or intentional; an unknown one is refused; a label never replaces the REFUTED verdict or waiver', () => {
  const review = reviewed([scored(), scored({ issue: 'v3 is odd', line: '3', quote: 'export const v3 = 3' })])
  const both = (response) => ({ f1: { status: 'rejected', reason: 'not a bug', evidence: 'src/one.js:2', response }, f2: { status: 'rejected', reason: 'meant', evidence: 'src/one.js:3', response: 'intentional' } })
  refused(review.id, both('wrong'), /Rejected f1 requires a REFUTED verdict or an operator waiver/)
  refute(review.id, 'f1'); refute(review.id, 'f2')
  refused(review.id, both('unimportant'), 'Rejected f1 response must be wrong or intentional')
  const unlabeled = both('wrong'); delete unlabeled.f1.response
  refused(review.id, unlabeled, '✖ Rejected f1 needs a response: wrong (not a defect) or intentional (the behavior is meant)')
  const record = closed(review.id, both('wrong'))
  assert.deepEqual([record.statuses.f1.response, record.statuses.f2.response], ['wrong', 'intentional'])
})
test('R1 a deferral takes no response', () => {
  const review = reviewed([scored()])
  fixChecked(review, [scored({ issue: 'v18 off', line: '18', quote: 'export const v18 = 18' })])
  refused(review.id, { f1: { status: 'fixed', response: 'real' }, x1: { status: 'deferred', reason: 'later', response: 'real' } }, /Unknown status field for x1/)
})

// A fixture log: closes in this repository and another, a team review, a fix check, a security finding, a legacy close
// (no labels), a superseded partial close, a filed and a pre-existing finding, and one close before --since.
function noiseFixture() {
  const repoId = realpathSync(join(REPO, '.git')), other = '/elsewhere/.git'
  const f = (id, severity, extra = {}) => ({ id, severity, issue: id, ...extra })
  const review = (id, family, findingDetails, extra = {}) => ({ type: 'review', kind: 'review', id, family, findingDetails, branch: 'feat', ...extra })
  const closeOf = (reviewId, ts, statuses, extra = {}) => ({ type: 'close', review: reviewId, ts, statuses, status: 'complete', ...extra })
  const log = [
    review('A', 'sol', [f('f1', 'high'), f('f2', 'medium'), f('f3', 'low', { filed: true }), f('f4', 'medium', { preExisting: true, inDiff: false }),
      f('s1', 'medium', { source: 'security' })], { repoId, families: ['sol', 'grok'], security: { status: 'ran', family: 'grok' } }),
    { type: 'review', kind: 'fix-check', id: 'XA', review: 'A', family: 'grok', repoId, findingDetails: [f('x1', 'medium')] },
    closeOf('A', '2026-11-02T00:00:00Z', { f1: { status: 'rejected', response: 'wrong' } }, { repoId, status: 'partial' }),
    closeOf('A', '2026-11-03T00:00:00Z', { f1: { status: 'fixed', response: 'real' }, f2: { status: 'rejected', response: 'wrong' },
      s1: { status: 'fixed', response: 'unimportant' }, x1: { status: 'deferred', reason: 'later' } }, { repoId, fixCheck: 'XA' }),
    review('B', 'claude-team', [f('f1', 'medium')], { repoId, families: ['opus', 'fable'] }),
    closeOf('B', '2026-11-04T00:00:00Z', { f1: { status: 'rejected', response: 'intentional' } }, { repoId }),
    review('C', 'sol', [f('f1', 'medium'), f('f2', 'high')], { repoId }),
    closeOf('C', '2026-11-04T00:00:00Z', { f1: { status: 'fixed' }, f2: { status: 'rejected' } }, { repoId }),
    review('D', 'sol', [f('f1', 'medium')], { repoId: other }),
    closeOf('D', '2026-11-04T00:00:00Z', { f1: { status: 'fixed', response: 'real' } }, { repoId: other }),
    review('E', 'sol', [f('f1', 'high')], { repoId }),
    closeOf('E', '2026-10-01T00:00:00Z', { f1: { status: 'fixed', response: 'real' } }, { repoId }),
  ]
  writeFileSync(LOG, log.map((e) => JSON.stringify(e)).join('\n') + '\n')
}
const noise = (...args) => { const r = script(['--noise-report', ...args]); allowed(r); return r.stdout.trim().split('\n') }
const row = (family, band, counts = {}) => `${family} ${band}: ` +
  ['real', 'unimportant', 'wrong', 'intentional', 'unlabeled', 'deferred', 'filed', 'pre-existing'].map((k) => `${k} ${counts[k] || 0}`).join(', ')
test('R2 --noise-report counts per reviewing family and severity band, from each review\'s latest close in this repository', () => {
  noiseFixture()
  assert.deepEqual(noise('--since', '2026-11-01'), [
    'Noise report (this repository, closes since 2026-11-01): 3 review(s) closed',
    row('fable', 'MEDIUM', { intentional: 1 }),
    row('grok', 'MEDIUM', { unimportant: 1, deferred: 1 }),
    row('opus', 'MEDIUM', { intentional: 1 }),
    row('sol', 'HIGH', { real: 1, unlabeled: 1 }),
    row('sol', 'MEDIUM', { wrong: 1, unlabeled: 1, 'pre-existing': 1 }),
    row('sol', 'LOW', { filed: 1 }),
  ])
  const all = noise('--all')
  assert.equal(all[0], 'Noise report (all repositories): 5 review(s) closed')
  assert.ok(all.includes(row('sol', 'HIGH', { real: 2, unlabeled: 1 })), all.join('\n'))
  assert.ok(all.includes(row('sol', 'MEDIUM', { real: 1, wrong: 1, unlabeled: 1, 'pre-existing': 1 })), all.join('\n'))
  const bad = script(['--noise-report', '--since', 'soon'])
  assert.notEqual(bad.status, 0); assert.match(bad.out, /--since needs a date such as 2026-11-01; got soon/)
})
test('R2 --noise-report with nothing closed says so', () => {
  assert.deepEqual(noise(), ['Noise report (this repository): 0 review(s) closed', 'no closes'])
})

// ── 4. fixCheck, retired ────────────────────────────────────────────────────
// fixCheck is retired: a fixed finding always needs the fix check (coverrule x1), and every change after a pass is
// unseen until one reads it. Wherever the key is still set, a run says so instead of ignoring it.
test('F1 the retired fixCheck key, in the home config, a repo config or REVIEW_FIX_CHECK, prints the notice once and no longer shows in --show-config', () => {
  const NOTICE = 'ℹ fixCheck is retired: every change after a review is reviewed before it counts'
  const notices = (r) => r.out.split('\n').filter((l) => l === NOTICE).length
  const plain = script(['--show-config']); allowed(plain)
  assert.equal(notices(plain), 0)
  assert.doesNotMatch(plain.stdout, /fixCheck/)
  const configured = (r) => { assert.equal(notices(r), 1); assert.doesNotMatch(r.stdout, /fixCheck/, 'a configured value never shows') }
  homeConfig({ fixCheck: 'always' })
  configured(script(['--show-config']))
  homeConfig({})
  configured(script(['--show-config'], { REVIEW_FIX_CHECK: 'risk' }))
  mkdirSync(join(REPO, '.claude'), { recursive: true }); writeFileSync(join(REPO, '.claude/review-config.json'), JSON.stringify({ fixCheck: 'risk' }))
  configured(script(['--show-config']))
})

// ── 6. skill text (claude and codex twins) ──────────────────────────────────
test('K1 both code-review skills describe pre-existing, grouped findings, responses and --noise-report, the fixed rule, and the one-slice flow for a fix-check HIGH', () => {
  const skills = join(dirname(SCRIPT), '..', 'skills')
  for (const harness of ['claude', 'codex']) {
    const text = readFileSync(join(skills, harness, 'code-review', 'SKILL.md'), 'utf8')
    const merge = readFileSync(join(skills, harness, 'code-review', 'merge.md'), 'utf8')
    const has = (phrase) => assert.ok(text.includes(phrase), `${harness}: ${phrase}`)
    for (const phrase of ['**Pre-existing findings.**', '`preExisting: true`', '`inDiff`', 'Pre-existing (not introduced here)', '"Pre-existing HIGH"',
      'makes the merge tier HIGH', '**Grouped findings.**', '`instances`', 'one status covers them all',
      '`"real"` or `"unimportant"`', 'required on every fix', '`"wrong"` (not a defect) or `"intentional"`', 'required on every rejection', '--noise-report [--since <date>] [--all]',
      "A blocking or protected finding marked fixed needs the review's one fix check"]) has(phrase)
    assert.ok(merge.includes('a protected pre-existing finding'), harness)
    const cli = readFileSync(join(skills, harness, 'code-review', 'cli.md'), 'utf8')
    for (const file of [text, cli, merge]) assert.ok(!file.includes('logged as real'), `${harness}: an unlabelled fix is refused, never logged as real`)
    assert.match(text, /fix check raises a HIGH in the fix itself \(`inFix: true`\), defer it at close.*one more commit.*`REVIEW_PATHS=<those files>`.*close the slice at the tip; whatever that slice's own fix check finds is deferred\. Hard stop/, harness)
    assert.match(text, /When the rule 3 slice ran, that report comes after the slice's close/, harness)
  }
})

// ── end to end ──────────────────────────────────────────────────────────────
test('E1 one close with a pre-existing finding, a grouped finding, a labelled rejection and a fix check, then the summary, tier and noise report', () => {
  commit({ 'src/two.js': two() })
  const REJ = scored({ issue: 'v3 is odd', line: '3', quote: 'export const v3 = 3', trigger: 'reading v3' })
  const review = reviewed([GROUPED, OLD, REJ])
  assert.deepEqual(review.findingDetails.map((f) => [f.id, f.severity, f.inDiff ?? null]), [['f1', 'medium', null], ['f2', 'medium', false], ['f3', 'medium', null]])
  refute(review.id, 'f3')
  commit({ 'src/one.js': lines(), 'src/two.js': two({ 1: 'export const w1 = 1' }) })
  const statuses = { f1: { status: 'fixed', response: 'real' }, f3: { status: 'rejected', reason: 'v3 is meant', evidence: 'src/one.js:3', response: 'wrong' } }
  refused(review.id, statuses, `✖ Fixed f1 needs a fix check to read it after the fix: run --fix-check ${review.id}`)
  allowed(script(['--fix-check', review.id], { STUB_FINDINGS: JSON.stringify({ findings: [scored({ issue: 'w1 = 1 breaks callers', file: 'src/two.js', line: '1', quote: 'export const w1 = 1', likelihood: 8, impact: 8, trigger: 'importing w1' })] }) }))
  const check = records().at(-1)
  assert.deepEqual(check.findingDetails.map((f) => [f.id, f.severity, f.inFix]), [['x1', 'high', true]])
  refused(review.id, statuses, /Finding x1 needs a fixed or rejected status, or deferred with a reason/)
  const record = closed(review.id, { ...statuses, x1: { status: 'deferred', reason: 'next PR' } })
  assert.deepEqual(record.unseen, [])
  assert.equal(record.fixCheck, check.id)
  assert.deepEqual([record.statuses.f1.response, record.statuses.f3.response], ['real', 'wrong'])
  assert.equal(record.tier, 'high')
  assert.ok(record.tierReasons.includes('deferred HIGH: x1'), JSON.stringify(record.tierReasons))
  assert.ok(!record.tierReasons.some((r) => /f2|pre-existing/.test(r)), JSON.stringify(record.tierReasons))
  const text = summary()
  assert.match(text, /^Counts: 4 findings; 1 fixed; 1 rejected; 1 deferred$/m)
  assert.match(text, /^f3 MEDIUM v3 is odd: v3 is meant — MEDIUM 25\/100/m)
  assert.deepEqual(section(text, 'Deferred findings'),
    ['x1 HIGH 64/100 (likelihood 8/10 × impact 8/10) src/two.js:1 — w1 = 1 breaks callers; Trigger: importing w1; Deferred: next PR; Fix idea: use 2'])
  assert.deepEqual(section(text, 'Pre-existing (not introduced here)'),
    ['f2 MEDIUM 25/100 (likelihood 5/10 × impact 5/10) src/one.js:18 — v18 overflows; Trigger: reading v18'])
  const tier = JSON.parse(script(['--tier-json']).stdout)
  assert.deepEqual([tier.tier, tier.deferred], ['high', ['x1']])
  assert.deepEqual(noise(), ['Noise report (this repository): 1 review(s) closed',
    row('sol', 'HIGH', { deferred: 1 }), row('sol', 'MEDIUM', { real: 1, wrong: 1, 'pre-existing': 1 })])
})

// ── fix round (review 2026-11-05-20-54-41-9b339c, grade-1793912091569-781165) ──
// Files committed on main after the branch started, then merged into the branch: they exist at the merge base, so the
// branch diff does not touch them.
function onBase(files) {
  git('checkout', '-q', 'main'); commit(files); git('checkout', '-q', 'feat'); git('merge', '-q', '--no-edit', 'main')
}
test('Q1a inDiff is judged where the quote matched, not at the cited line: a quote of a changed line cited 5 lines off is the branch\'s', () => {
  const review = reviewed([scored({ line: '7', preExisting: true })])
  assert.equal(review.findingDetails[0].inDiff, true)
  refused(review.id, {}, /Finding f1 needs a fixed or rejected status/)
})
test('Q1b a quote from a file the branch deleted is judged on the base side: removed lines count as changed', () => {
  onBase({ 'src/old.js': lines({}, 20, 'o') })
  commit({ 'README.md': 'base\nmore\n' })
  git('rm', '-q', 'src/old.js'); git('commit', '-qm', 'delete old')
  const review = reviewed([scored({ issue: 'o15 overflows', file: 'src/old.js', line: '15', quote: 'export const o15 = 15', preExisting: true })])
  assert.equal(review.findingDetails[0].status, 'verified-quote')
  assert.equal(review.findingDetails[0].inDiff, true)
  refused(review.id, {}, /Finding f1 needs a fixed or rejected status/)
})
test('Q1c a slice judges inDiff on the whole branch diff: an instance outside REVIEW_PATHS that the branch changed is in the diff', () => {
  commit({ 'src/two.js': two() })
  const review = reviewed([{ ...OLD, instances: [{ file: 'src/two.js', line: '1', quote: 'export const w1 = 20' }] }], { REVIEW_PATHS: 'src/one.js' })
  assert.deepEqual(review.paths, ['src/one.js'])
  assert.equal(review.findingDetails[0].inDiff, true)
})
test('Q1d a place whose inDiff cannot be computed (an ambiguous a/ instance) keeps the finding from being pre-existing', () => {
  onBase({ 'a/src/x.js': 'export const x1 = 1\n', 'src/x.js': 'export const x1 = 1\n' })
  const review = reviewed([{ ...OLD, instances: [{ file: 'a/src/x.js', line: '1', quote: 'export const x1 = 1' }] }])
  assert.equal(review.findingDetails[0].inDiff, null)
  refused(review.id, {}, /Finding f1 needs a fixed or rejected status/)
})
test('Q2 the fix check is not asked to repair a pre-existing finding, as with a filed one', () => {
  const review = reviewed([scored(), OLD])
  assert.equal(review.findingDetails[1].inDiff, false)
  fixChecked(review)
  const prompt = prompts().find((c) => c.prompt.startsWith('Fix check:')).prompt
  // It still reaches the reviewer as already decided context, never as a finding the fix repairs.
  const note = prompt.slice(prompt.indexOf('The fix is meant to repair')).split('\n\n')[0]
  assert.deepEqual(note.split('\n').filter((l) => l.startsWith('- ')), ['- f1 MEDIUM src/one.js:2 — v2 is wrong; Trigger: importing v2 at startup'])
})
test('Q4 a new fixed status without a response is refused, naming real and unimportant; a legacy close without labels stays unlabeled', () => {
  const review = reviewed([scored()])
  commit({ 'src/one.js': lines() })
  allowed(script(['--fix-check', review.id]))
  refused(review.id, { f1: { status: 'fixed' } }, '✖ Fixed f1 needs a response: real (a defect worth fixing) or unimportant (fixed, though not worth it)')
  const record = closed(review.id, { f1: { status: 'fixed', response: 'real' } })
  assert.equal(record.statuses.f1.response, 'real')
  appendFileSync(LOG, [JSON.stringify({ type: 'review', kind: 'review', id: 'legacy', family: 'grok', repoId: realpathSync(join(REPO, '.git')), findingDetails: [{ id: 'f1', severity: 'medium' }] }),
    JSON.stringify({ type: 'close', review: 'legacy', ts: new Date().toISOString(), repoId: realpathSync(join(REPO, '.git')), statuses: { f1: { status: 'fixed' } } })].join('\n') + '\n')
  assert.deepEqual(noise(), ['Noise report (this repository): 2 review(s) closed', row('grok', 'MEDIUM', { unlabeled: 1 }), row('sol', 'MEDIUM', { real: 1 })])
})
test('Q5 a team lens family that also ran the security pass keeps its code findings', () => {
  const repoId = realpathSync(join(REPO, '.git'))
  writeFileSync(LOG, [
    { type: 'review', kind: 'review', id: 'T', family: 'claude-team', model: 'opus+fable', families: ['opus', 'fable'], repoId, security: { status: 'ran', family: 'opus' },
      findingDetails: [{ id: 'f1', severity: 'medium' }, { id: 's1', severity: 'low', source: 'security' }] },
    { type: 'review', kind: 'review', id: 'S', family: 'sol', model: 'gpt-stub-sol', families: ['sol', 'opus'], repoId, security: { status: 'ran', family: 'opus' },
      findingDetails: [{ id: 'f1', severity: 'medium' }, { id: 's1', severity: 'medium', source: 'security' }] },
    { type: 'close', review: 'T', ts: new Date().toISOString(), repoId, statuses: { f1: { status: 'fixed', response: 'real' }, s1: { status: 'fixed', response: 'unimportant' } } },
    { type: 'close', review: 'S', ts: new Date().toISOString(), repoId, statuses: { f1: { status: 'fixed', response: 'real' }, s1: { status: 'fixed', response: 'real' } } },
  ].map((e) => JSON.stringify(e)).join('\n') + '\n')
  assert.deepEqual(noise(), ['Noise report (this repository): 2 review(s) closed',
    row('fable', 'MEDIUM', { real: 1 }), row('opus', 'MEDIUM', { real: 2 }), row('opus', 'LOW', { unimportant: 1 }), row('sol', 'MEDIUM', { real: 1 })])
})
test('X1 inDiff checks every place the quote matches near the cited line: the same "return true;" unchanged at 10 and introduced at 15 is the branch\'s', () => {
  // public() returns true at line 10 on main; the branch makes admin() at line 15 return true as well.
  const auth = (admin) => Array.from({ length: 20 }, (_, i) => ({ 9: 'export function isPublic() {', 10: '  return true;', 11: '}',
    14: 'export function isAdmin() {', 15: `  return ${admin};`, 16: '}' })[i + 1] ?? `// line ${i + 1}`).join('\n') + '\n'
  onBase({ 'src/access.js': auth('false') })
  commit({ 'src/access.js': auth('true') })
  const review = reviewed([scored({ issue: 'everyone is admin', file: 'src/access.js', line: '15', quote: 'return true;', protected: true, trigger: 'any request', preExisting: true })])
  assert.equal(review.findingDetails[0].status, 'verified-quote')
  assert.equal(review.findingDetails[0].inDiff, true)
  refused(review.id, {}, /Finding f1 needs a fixed or rejected status/)
})
test('X2 a protected pre-existing finding keeps the tip HIGH after a later slice supersedes its close\'s coverage; --tier-json matches the summary', () => {
  homeConfig({ merge: { policy: 'always' } })
  const PROTECTED = scored({ issue: 'v17 leaks a secret', line: '17', quote: 'export const v17 = 17', likelihood: 2, impact: 3, protected: true, trigger: 'reading v17', preExisting: true })
  const first = reviewed([PROTECTED])
  assert.equal(first.findingDetails[0].inDiff, false)
  assert.equal(closed(first.id, {}).tier, 'high')
  commit({ 'src/one.js': lines({ 2: 'export const v2 = 20', 4: 'export const v4 = 40' }) })
  const slice = reviewed([], { REVIEW_PATHS: 'src/one.js' })
  closed(slice.id, {})
  const text = summary()
  assert.ok(text.includes('Sliced review: 1 slice(s)'), text)
  assert.deepEqual(section(text, 'Pre-existing (not introduced here)'),
    ['Pre-existing HIGH f1 MEDIUM 6/100 (likelihood 2/10 × impact 3/10) src/one.js:17 — v17 leaks a secret; Trigger: reading v17'])
  const line = text.split('\n').find((l) => l.startsWith('Merge tier: '))
  assert.match(line, /^Merge tier: HIGH \(.*pre-existing protected: f1.*\)\. Policy always: needs a human$/)
  const tier = JSON.parse(script(['--tier-json']).stdout)
  assert.deepEqual([tier.tier, tier.merges], ['high', false])
  assert.ok(tier.reasons.includes('pre-existing protected: f1'), JSON.stringify(tier.reasons))
  assert.equal(tier.reasons.filter((r) => r.startsWith('pre-existing protected')).length, 1)
})
test('X3 --noise-report refuses to run in eval mode, like every other command that reads the gate\'s records', () => {
  const r = script(['--noise-report'], { REVIEW_EVAL: '1' })
  assert.notEqual(r.status, 0, r.out)
  assert.ok(r.out.includes('--noise-report refuses to run in eval mode (REVIEW_EVAL is set)'), r.out)
})
test('X3 eval records in the review log never reach --noise-report or the tip\'s tier', () => {
  homeConfig({ merge: { policy: 'always' } })
  const review = reviewed([])
  closed(review.id, {})
  const repoId = realpathSync(join(REPO, '.git'))
  appendFileSync(LOG, [
    { type: 'review', kind: 'review', id: 'E', eval: true, family: 'grok', repoId, branch: 'feat', findingDetails: [
      { id: 'f1', severity: 'high', protected: true, preExisting: true, inDiff: false }] },
    { type: 'close', review: 'E', eval: true, ts: new Date().toISOString(), repoId, statuses: {} },
  ].map((e) => JSON.stringify(e)).join('\n') + '\n')
  assert.deepEqual(noise(), ['Noise report (this repository): 1 review(s) closed'])
  const tier = JSON.parse(script(['--tier-json']).stdout)
  assert.ok(!tier.reasons.some((r) => /pre-existing/.test(r)), JSON.stringify(tier.reasons))
  assert.equal(section(summary(), 'Pre-existing (not introduced here)'), null)
})
test('X4 a fix-check finding whose main place is unchanged but whose instance the fix changed is inFix', () => {
  const review = reviewed([scored()])
  const check = fixChecked(review, [scored({ issue: 'v10 and v2 both wrong', line: '10', quote: 'export const v10 = 10', likelihood: 8, impact: 8,
    instances: [{ file: 'src/one.js', line: '2', quote: 'export const v2 = 2' }] })])
  assert.deepEqual(check.findingDetails.map((f) => [f.id, f.severity, f.inFix]), [['x1', 'high', true]])
})
test('A1 review, fix-check and slice records carry author when REVIEW_AUTHOR is set, and empty when unset', () => {
  // Unset REVIEW_AUTHOR: empty string on review, fix-check, and slice records. The reviewer is named: an automatic
  // pick refuses to run without an author under crossFamily prefer.
  const unsetReview = reviewed([scored()], { REVIEW_REVIEWER: 'sol' })
  assert.equal(unsetReview.author, '')
  commit({ 'src/one.js': lines({ 2: 'export const v2 = 22' }) })
  allowed(script(['--fix-check', unsetReview.id], { REVIEW_REVIEWER: 'sol' }))
  const unsetCheck = records().at(-1)
  assert.equal(unsetCheck.kind, 'fix-check')
  assert.equal(unsetCheck.author, '')
  const unsetSlice = reviewed([], { REVIEW_PATHS: 'src/one.js', REVIEW_REVIEWER: 'sol' })
  assert.deepEqual(unsetSlice.paths, ['src/one.js'])
  assert.equal(unsetSlice.author, '')

  // Set REVIEW_AUTHOR: resolved value (trimmed, lowercased) on pool-selected review, explicit-reviewer review,
  // fix-check, and --slices child records.
  commit({ 'src/one.js': lines({ 2: 'export const v2 = 20' }), 'src/two.js': 'export const w1 = 1\n' })
  const poolReview = reviewed([scored()], { REVIEW_REVIEWER: '', REVIEW_AUTHOR: '  Opus  ' })
  assert.equal(poolReview.author, 'opus')
  const explicitReview = reviewed([], { REVIEW_REVIEWER: 'sol', REVIEW_AUTHOR: 'claude' })
  assert.equal(explicitReview.author, 'claude')
  commit({ 'src/one.js': lines({ 2: 'export const v2 = 24' }) })
  allowed(script(['--fix-check', poolReview.id], { REVIEW_REVIEWER: 'sol', REVIEW_AUTHOR: 'opus' }))
  const setCheck = records().at(-1)
  assert.equal(setCheck.kind, 'fix-check')
  assert.equal(setCheck.author, 'opus')
  const beforeSlices = records().length
  allowed(script(['--slices', 'src/one.js;src/two.js'], { REVIEW_REVIEWER: 'sol', REVIEW_AUTHOR: 'sol' }))
  const sliceRecords = records().slice(beforeSlices).filter((e) => e.type === 'review' && e.kind === 'review')
  assert.equal(sliceRecords.length, 2)
  assert.deepEqual(sliceRecords.map((r) => r.author), ['sol', 'sol'])
})
