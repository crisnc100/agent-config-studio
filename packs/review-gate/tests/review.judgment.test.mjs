import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, beforeEach, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '../runtime/review.mjs')
const ROOT = mkdtempSync(join(tmpdir(), 'review-judgment-'))
const HOME = join(ROOT, 'home')
const REPO = join(ROOT, 'repo')
const BIN = join(ROOT, 'bin')
const CALLS = join(ROOT, 'calls')
const CONFIG = join(HOME, '.agent-config-studio/review-gate/config.json')
const LEGACY = join(HOME, '.claude/review-config.json')
const LOG = join(HOME, '.agent-config-studio/review-log/review-log.jsonl')
const TEST_SENTINEL = join(ROOT, 'close-tests-ran')
const BAR = [
  { id: 'C1', criterion: 'Preserve the total', expected: 'Total is 10', evidence: 'account total proof' },
  { id: 'C2', criterion: 'Preserve retry', expected: 'Retry leaves one entry', evidence: 'retry proof' },
]

mkdirSync(BIN)
function stub(name, body) {
  writeFileSync(join(BIN, name), `#!${process.execPath}\n${body}`, { mode: 0o755 })
}
stub('model-id', `
const ids = { sol: 'gpt-stub-sol', opus: 'claude-stub-opus' }
const [flag, value] = process.argv.slice(2)
console.log(flag === '--role' ? JSON.stringify({ use: Object.keys(ids), ids: Object.values(ids) })
  : flag === '--flavor' ? JSON.stringify({ flavor: { effort: 'medium' } }) : ids[flag] || ids[value] || 'stub')
`)
const model = `
const fs = require('node:fs')
const path = require('node:path')
const args = process.argv.slice(2)
if (args[0] === 'mcp') { console.log('[]'); process.exit(0) }
const schema = args.includes('--output-schema') ? fs.readFileSync(args[args.indexOf('--output-schema') + 1], 'utf8')
  : args[args.indexOf('--json-schema') + 1]
const prompt = args.includes('--output-schema') ? args.at(-1) : fs.readFileSync(0, 'utf8')
fs.writeFileSync(path.join(${JSON.stringify(CALLS)}, String(process.pid)), prompt)
const output = schema.includes('"verdicts"') ? '{"verdicts":[]}' : (process.env.STUB_FINDINGS || '{"findings":[]}')
if (args.includes('-o')) fs.writeFileSync(args[args.indexOf('-o') + 1], output)
else console.log(JSON.stringify({ structured_output: JSON.parse(output) }))
`
stub('codex', model)
stub('claude', model)
after(() => rmSync(ROOT, { recursive: true, force: true }))

function run(command, args, extra = {}) {
  const result = spawnSync(command, args, {
    cwd: REPO, encoding: 'utf8', timeout: 30_000,
    env: {
      HOME, CODEX_HOME: join(HOME, '.codex'), TMPDIR: ROOT, PATH: [BIN, '/usr/bin', '/bin'].join(':'),
      GIT_CONFIG_GLOBAL: join(HOME, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1',
      REVIEW_BASE: 'main', REVIEW_REVIEWER: 'sol', REVIEW_WATCH: 'off', ...extra,
    },
  })
  return { ...result, out: `${result.stdout}\n${result.stderr}${result.error || ''}` }
}
const script = (args, extra) => run(process.execPath, [SCRIPT, ...args], extra)
function allowed(result) {
  assert.equal(result.status, 0, result.out)
  return result.stdout
}
function refused(result, pattern) {
  assert.notEqual(result.status, 0, result.out)
  assert.match(result.out, pattern)
}
const git = (...args) => allowed(run('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.test', ...args])).trim()
const head = () => git('rev-parse', 'HEAD')
function commit(files) {
  for (const [name, content] of Object.entries(files)) writeFileSync(join(REPO, name), content)
  git('add', ...Object.keys(files))
  git('commit', '-qm', 'fixture')
  return head()
}
function json(path, value) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, JSON.stringify(value))
  return path
}
const input = (name, value) => json(join(ROOT, name), value)
const records = () => existsSync(LOG) ? readFileSync(LOG, 'utf8').trim().split('\n').map(JSON.parse) : []
const prompts = () => readdirSync(CALLS).map((name) => readFileSync(join(CALLS, name), 'utf8'))
const mode = (value) => json(CONFIG, { buildJudgment: value })
const declaration = (over = {}) => ({ head: head(), kind: 'full', triggers: {}, criteria: BAR, ...over })
function reviewed(over = {}, extra = [], env) {
  allowed(script(['--build-review', input('declaration.json', declaration(over)), ...extra], env))
  return records().at(-1)
}
const evidence = (over = {}) => ({
  head: head(), triggers: {}, criteria: BAR.map((row) => ({
    ...row, observed: row.expected, verdict: 'PASS', verified: true,
  })), ...over,
})
function close(id, proof, statuses = {}, command = 'true') {
  return script(['--close', id, '--status', input('statuses.json', statuses), '--test-cmd', command,
    ...(proof === undefined ? [] : ['--build-evidence', input('evidence.json', proof)])])
}
function closed(id, proof, statuses) {
  allowed(close(id, proof, statuses))
  return records().at(-1)
}
function refuseClose(id, proof, pattern, statuses) {
  const previous = records()
  refused(close(id, proof, statuses, `touch '${TEST_SENTINEL}'`), pattern)
  assert.deepEqual(records(), previous)
  assert.equal(existsSync(TEST_SENTINEL), false)
}
function decision(kind, triggers = {}, env) {
  return JSON.parse(allowed(script(['--build-judgment', input('decision.json', { kind, triggers })], env)))
}
function gradeInput(verdict = 'PASS', criteria = BAR, findings = []) {
  return input('grade.json', {
    family: 'opus', model: 'claude-stub-opus', vendor: 'claude',
    criteria: criteria.map(({ id, criterion, evidence }) => ({ id, criterion, evidence, verdict })), findings,
  })
}
function graded(verdict, criteria, recheckOf, findings) {
  allowed(script(['--log-grade', gradeInput(verdict, criteria, findings), ...(recheckOf ? ['--recheck-of', recheckOf] : [])]))
  return records().at(-1)
}

beforeEach(() => {
  for (const path of [HOME, REPO, CALLS, TEST_SENTINEL]) rmSync(path, { recursive: true, force: true })
  mkdirSync(REPO)
  mkdirSync(CALLS)
  git('init', '-qb', 'main')
  commit({ 'total.js': 'export const total = 0\n', 'retry.js': 'export const retries = 0\n' })
  git('checkout', '-qb', 'feature')
  commit({ 'total.js': 'export const total = 10\n', 'retry.js': 'export const retries = 1\n' })
})

test('unset and Always grade full builds and retain the lightweight exception', () => {
  for (const configured of [undefined, 'always']) {
    if (configured) mode(configured)
    const full = decision('full')
    assert.equal(full.mode, 'always')
    assert.equal(full.modeSource, configured ? 'home' : 'default')
    assert.equal(full.required, true)
    assert.equal(full.selective, false)
    assert.equal(decision('lightweight').required, false)
  }
  const full = reviewed()
  refuseClose(full.id, evidence(), /requires a logged Grade/)
  const light = reviewed({ kind: 'lightweight' })
  assert.equal(closed(light.id, evidence()).buildAcceptance.invocation, null)
})

test('Selective uses each approved trigger for both build kinds, and Off honors direct requests', () => {
  const reasons = {
    'operator-request': 'Operator explicitly asked',
    'irreversible-action': 'Deletion cannot be recovered',
    'migration-integrity': 'Interruption leaves an unreconciled balance',
    'critical-inference': 'Checks cannot establish that the consent text is legible',
    'material-disagreement': 'Targeted check left a material acceptance dispute',
  }
  for (const setting of ['selective', 'off']) {
    mode(setting)
    for (const kind of ['full', 'lightweight']) {
      assert.equal(decision(kind).required, false, 'no trigger, including rehearsed migration or resolved disagreement')
      for (const [trigger, reason] of Object.entries(reasons)) {
        const result = decision(kind, { [trigger]: reason })
        assert.equal(result.selective, true)
        assert.equal(result.required, setting === 'selective' || trigger === 'operator-request')
        assert.deepEqual(result.triggers, { [trigger]: reason })
      }
    }
  }
  const request = reviewed({ triggers: { 'operator-request': reasons['operator-request'] } })
  refuseClose(request.id, evidence(), /requires a logged Grade/)
  mode('selective')
  const high = reviewed({}, ['--lane', 'high'])
  assert.equal(high.lane, 'high')
  assert.equal(closed(high.id, evidence()).buildAcceptance.decision.required, false)
})

test('home policy ignores project and environment config, falls back to legacy home, and rejects invalid input', () => {
  const external = input('external-config.json', { buildJudgment: 'off' })
  json(join(REPO, '.claude/review-config.json'), { buildJudgment: 'off' })
  const env = { REVIEW_CONFIG: external, REVIEW_BUILD_JUDGMENT: 'off' }
  assert.equal(decision('full', {}, env).mode, 'always')
  json(LEGACY, { buildJudgment: 'selective' })
  assert.equal(decision('full', {}, env).mode, 'selective')
  mode('always')
  assert.equal(decision('full', {}, env).mode, 'always')
  for (const invalid of ['sometimes', null, true]) {
    mode(invalid)
    refused(script(['--build-judgment', input('decision.json', { kind: 'full', triggers: {} })]), /Home buildJudgment must/)
  }
  mode('selective')
  for (const triggers of [{ high: 'HIGH alone' }, { 'operator-request': ' ' }]) {
    refused(script(['--build-judgment', input('decision.json', { kind: 'full', triggers })]), /Build trigger/)
  }
  assert.equal(prompts().length, 0)
  assert.equal(records().length, 0)
})

test('the declaration reaches code and security prompts and every review slice', () => {
  json(CONFIG, { buildJudgment: 'off', security: { run: 'always' } })
  const file = input('declaration.json', declaration())
  allowed(script(['--supports', '--build-judgment']))
  allowed(script(['--supports', '--slices --build-review']))
  allowed(script(['--supports', '--close --build-evidence']))
  refused(script(['--build-review', file, '--summary']), /cannot be combined/)
  refused(script(['--build-review', file, '--supports', '--lane']), /cannot be combined/)
  refused(script(['--build-evidence', file]), /requires --close/)
  refused(script(['--build-review', file], { REVIEW_EVAL: '1' }), /refuses to run in eval mode/)
  refused(script(['--build-review', input('stale.json', declaration({ head: git('rev-parse', 'main') }))]), /exact reviewed HEAD/)
  assert.equal(prompts().length, 0)
  const out = allowed(script(['--slices', 'total.js;retry.js', '--jobs', '2', '--build-review', file]))
  const slices = JSON.parse(out.split('===SLICES_JSON===')[1])
  assert.equal(slices.length, 2)
  for (const record of records()) {
    assert.equal(record.kind, 'review')
    assert.equal(record.build.head, head())
    assert.deepEqual(record.build.criteria, BAR)
    assert.equal(record.security.status, 'ran')
  }
  assert.equal(prompts().length, 4)
  for (const prompt of prompts()) {
    assert.match(prompt, /Preserve the total.*account total proof/)
    assert.match(prompt, /Preserve retry.*retry proof/)
  }
  for (const { reviewId, result } of slices) {
    assert.deepEqual(result.build.criteria, BAR)
    refuseClose(reviewId, undefined, /Declared build requires --build-evidence/)
    assert.equal(closed(reviewId, evidence()).status, 'complete')
  }
})

test('ordinary plans and legacy Grade shapes keep their existing paths', () => {
  const plan = join(ROOT, 'ordinary.md')
  writeFileSync(plan, 'Ordinary plan text')
  allowed(script(['--plan', plan]))
  const review = records().at(-1)
  assert.equal(review.plan, plan)
  assert.equal(Object.hasOwn(review, 'build'), false)
  assert.match(prompts()[0], /Ordinary plan text/)
  refuseClose(review.id, evidence(), /requires a review declared/)
  assert.equal(Object.hasOwn(closed(review.id), 'buildAcceptance'), false)
  const grade = graded()
  assert.equal(grade.kind, 'grade')
  assert.equal(grade.family, 'opus')
  assert.equal(closed(grade.id).status, 'partial')
})

test('close rejects missing, extra, duplicate, changed, withheld, unverified and failing evidence before running tests', () => {
  mode('off')
  const review = reviewed()
  const { criteria } = evidence()
  const [first, second] = criteria
  refuseClose(review.id, undefined, /requires --build-evidence/)
  for (const rows of [[first], [...criteria, { ...first, id: 'C3' }], [{ ...first, criterion: 'Changed' }, second],
    [first, { ...second, expected: 'Changed' }]]) {
    refuseClose(review.id, evidence({ criteria: rows }), /match the declared criterion set/)
  }
  refuseClose(review.id, evidence({ criteria: [first, first] }), /Duplicate/)
  for (const row of [{ ...first, evidence: '' }, { ...first, observed: '' }])
    refuseClose(review.id, evidence({ criteria: [row, second] }), /must be a nonempty string/)
  const { verified, ...withheld } = first
  for (const row of [withheld, { ...first, verified: false }, { ...first, verified: 'true' }])
    refuseClose(review.id, evidence({ criteria: [row, second] }), /requires verified evidence/)
  refuseClose(review.id, evidence({ criteria: [{ ...first, verdict: 'FAIL' }, second] }), /unmet build criterion/)
  refuseClose(review.id, evidence({ head: git('rev-parse', 'main') }), /exact closing HEAD/)
  refused(close(review.id, evidence(), {}, 'false'), /Tests failed at HEAD/)
  const result = closed(review.id, evidence())
  assert.equal(result.status, 'complete')
  assert.deepEqual(result.buildAcceptance.criteria, criteria)
  assert.equal(result.buildAcceptance.invocation, null)
  assert.equal(Object.hasOwn(result.buildAcceptance, 'manifest'), false)
  assert.equal(Object.hasOwn(result.buildAcceptance, 'family'), false)
  assert.equal(records().some((record) => record.kind === 'grade'), false)
})

test('fresh participant evidence cannot supply missing independent review coverage after a fix', () => {
  mode('off')
  const review = reviewed()
  const stale = evidence()
  commit({ 'total.js': 'export const total = 11\n' })
  refuseClose(review.id, stale, /exact closing HEAD/)
  const result = closed(review.id, evidence())
  assert.equal(result.status, 'partial')
  assert.deepEqual(result.unseen, ['total.js'])
  assert.equal(result.buildAcceptance.head, head())
})

test('a declared review with a fix check still needs evidence refreshed to the fixed revision', () => {
  mode('off')
  const finding = {
    issue: 'Total bypasses the calculation', file: 'total.js', line: 1, quote: 'export const total = 10',
    likelihood: 6, impact: 5, protected: false, trigger: 'changing the total inputs',
  }
  const review = reviewed({}, [], { STUB_FINDINGS: JSON.stringify({ findings: [finding] }) })
  const stale = evidence()
  commit({ 'total.js': 'export const total = [7, 3].reduce((sum, item) => sum + item, 0)\n' })
  const initialPrompts = new Set(prompts())
  allowed(script(['--fix-check', review.id]))
  assert.ok(prompts().some((prompt) => !initialPrompts.has(prompt) && prompt.includes('account total proof')))
  const statuses = { [review.findingDetails[0].id]: { status: 'fixed', response: 'real' } }
  refuseClose(review.id, stale, /exact closing HEAD/, statuses)
  const result = closed(review.id, evidence(), statuses)
  assert.equal(result.status, 'complete')
  assert.ok(result.fixCheck)
})

test('late decision requires a Grade, and a late Grade finding must be challenged before carry', () => {
  mode('selective')
  const review = reviewed({ kind: 'lightweight' })
  assert.equal(review.build.decision.required, false)
  const triggers = { 'material-disagreement': 'Targeted retry check leaves a material disagreement' }
  refuseClose(review.id, evidence({ triggers }), /requires a logged Grade/)
  const lateFinding = {
    issue: 'Independent inference remains uncertain', evidence: 'retry output omits the first operation',
    likelihood: 6, impact: 5, protected: false, trigger: 'first retry',
  }
  const grade = graded('PASS', BAR, undefined, [lateFinding])
  const proof = evidence({ triggers, gradeId: grade.id })
  refuseClose(review.id, proof, /Close the Build Grade criteria/)
  const statuses = { f1: { status: 'carried' } }
  refused(close(grade.id, undefined, statuses), /run the tip review/)
  const carrier = reviewed({ kind: 'lightweight', triggers, gradeId: grade.id })
  assert.deepEqual(carrier.openFindings, [{ record: grade.id, id: 'f1' }])
  assert.ok(prompts().some((prompt) => prompt.includes(lateFinding.issue)))
  assert.equal(closed(grade.id, undefined, statuses).status, 'partial')
  const result = closed(review.id, proof)
  assert.equal(result.buildAcceptance.decision.required, true)
  assert.deepEqual(result.buildAcceptance.invocation, { gradeId: grade.id })
  assert.equal(closed(carrier.id, evidence({ triggers })).buildAcceptance.invocation.gradeId, grade.id)
})

test('a selected Grade is retained after policy changes and does not replace fresh evidence', () => {
  const grade = graded('PASS', BAR)
  const review = reviewed({ gradeId: grade.id })
  assert.equal(closed(grade.id).status, 'partial')
  const other = graded('PASS', BAR)
  mode('off')
  refuseClose(review.id, evidence({ gradeId: other.id }), /retain the declared Grade ID/)
  commit({ 'total.js': 'export const total = 12\n' })
  refuseClose(review.id, evidence(), /exact closing HEAD first/)
  closed(grade.id)
  const { criteria } = evidence()
  refuseClose(review.id, evidence({ criteria: [criteria[0]] }), /match the declared criterion set/)
  refuseClose(review.id, evidence({ criteria: [{ ...criteria[0], verified: false }, criteria[1]] }), /requires verified evidence/)
  const result = closed(review.id, evidence())
  assert.equal(result.buildAcceptance.decision.required, false)
  assert.deepEqual(result.buildAcceptance.invocation, { gradeId: grade.id })
})

test('identical-tree carry still requires evidence at the exact rewritten HEAD', () => {
  const grade = graded('PASS', BAR)
  const review = reviewed({ gradeId: grade.id })
  const stale = evidence()
  git('commit', '--amend', '-qm', 'same tree, rewritten commit')
  assert.notEqual(head(), stale.head)
  assert.equal(git('rev-parse', 'HEAD^{tree}'), git('rev-parse', `${stale.head}^{tree}`))
  refuseClose(review.id, stale, /exact closing HEAD/)
  assert.equal(closed(grade.id).carried.from, grade.head)
  const result = closed(review.id, evidence())
  assert.equal(result.status, 'complete')
  assert.equal(result.carried.from, review.head)
  assert.equal(result.buildAcceptance.head, head())
})

test('an earlier matching Grade must be selected before review and a mismatched Grade is refused', () => {
  const earlier = graded('PASS', BAR)
  const review = reviewed()
  closed(earlier.id)
  refuseClose(review.id, evidence({ gradeId: earlier.id }), /logged before review must be selected/)
  const wrong = graded('PASS', [BAR[0]])
  const path = input('wrong-grade.json', declaration({ gradeId: wrong.id }))
  refused(script(['--build-review', path]), /Build Grade must match the declared criterion set/)
  refuseClose(review.id, evidence({ gradeId: wrong.id }), /Build Grade must match the declared criterion set/)
})

test('only one real recheck can resolve original Grade failures', () => {
  const grade = graded('FAIL', BAR)
  const review = reviewed({ gradeId: grade.id })
  const fixed = { c1: { status: 'fixed', response: 'real' }, c2: { status: 'fixed', response: 'real' } }
  refused(close(grade.id, undefined, fixed), /requires a PASS/)
  const recheck = graded('PASS', BAR, grade.id)
  refused(script(['--log-grade', gradeInput('PASS'), '--recheck-of', grade.id]), /Only one recheck per Grade/)
  assert.equal(closed(grade.id, undefined, fixed).recheck, recheck.id)
  assert.equal(closed(review.id, evidence()).buildAcceptance.invocation.recheckId, recheck.id)
})

test('a verified deferred Grade failure stays unmet even when the code review is complete', () => {
  const path = input('mixed-grade.json', {
    family: 'opus', model: 'claude-stub-opus',
    criteria: BAR.map(({ id, criterion, evidence }, index) => ({ id, criterion, evidence, verdict: index === 0 ? 'FAIL' : 'PASS' })),
  })
  allowed(script(['--log-grade', path]))
  const grade = records().at(-1)
  const review = reviewed({ gradeId: grade.id })
  const recheck = graded('FAIL', [BAR[0]], grade.id)
  const gradeClose = closed(grade.id, undefined, { c1: { status: 'deferred', reason: 'Outstanding behavior goes in follow-up' } })
  assert.equal(gradeClose.status, 'partial')
  refuseClose(review.id, evidence(), /closed Grade verdict \(FAIL\)/)
  const proof = evidence()
  proof.criteria[0] = { ...proof.criteria[0], observed: 'Total equals 9', verdict: 'FAIL' }
  const result = closed(review.id, proof)
  assert.equal(result.status, 'complete')
  assert.deepEqual(result.buildAcceptance.invocation, { gradeId: grade.id, recheckId: recheck.id })
  assert.equal(result.buildAcceptance.criteria[0].verdict, 'FAIL')
  assert.match(allowed(script(['--summary'])), /Acceptance criteria not met\nc1 criterion C1 not met/)
})
