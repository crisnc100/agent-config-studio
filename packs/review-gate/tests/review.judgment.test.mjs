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

function run(command, args, extra = {}, input) {
  const result = spawnSync(command, args, {
    cwd: REPO, encoding: 'utf8', timeout: 30_000,
    input,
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

function fixtureRecord(entry) {
  writeFileSync(LOG, `${JSON.stringify(entry)}\n`, { flag: 'a' })
}

test('an ordinary tip slice cannot borrow stale declared coverage, but an identical tree can', () => {
  mode('off')
  const declared = reviewed({}, [], { REVIEW_PATHS: 'total.js' })
  closed(declared.id, evidence())
  git('commit', '--allow-empty', '-qm', 'identical tree')
  allowed(script([], { REVIEW_PATHS: 'retry.js' }))
  closed(records().at(-1).id)
  assert.match(allowed(script(['--summary'])), /Content coverage: 2 record/)
  commit({ 'retry.js': 'export const retries = 2\n' })
  allowed(script([], { REVIEW_PATHS: 'retry.js' }))
  closed(records().at(-1).id)
  refused(script(['--summary']), /uncovered: total\.js/)
  refused(script(['--tier-json']), /uncovered: total\.js/)
  closed(declared.id, evidence())
  allowed(script(['--summary']))
})

test('omitting an earlier applicable Grade requires declaring its ID', () => {
  mode('off')
  const earlier = graded('FAIL', BAR)
  const review = reviewed()
  refuseClose(review.id, evidence(), /logged before review must be selected/)
  const selected = reviewed({ gradeId: earlier.id })
  refuseClose(selected.id, evidence(), /Close the Build Grade criteria/)
})

test('a matching later FAIL invalidates participant coverage and is discovered without an ID', () => {
  mode('off')
  const review = reviewed()
  closed(review.id, evidence())
  allowed(script(['--summary']))
  const late = graded('FAIL', BAR)
  refused(script(['--summary']), /No complete close covers HEAD/)
  refuseClose(review.id, evidence(), /Close the Build Grade criteria/)
  const recheck = graded('PASS', BAR, late.id)
  const fixed = { c1: { status: 'fixed', response: 'real' }, c2: { status: 'fixed', response: 'real' } }
  closed(late.id, undefined, fixed)
  assert.deepEqual(closed(review.id, evidence()).buildAcceptance.invocation, { gradeId: late.id, recheckId: recheck.id })
  allowed(script(['--summary']))
})

test('a competing unresolved Grade FAIL cannot hide behind the selected Grade PASS', () => {
  const selected = graded('PASS', BAR)
  const review = reviewed({ gradeId: selected.id })
  closed(selected.id)
  closed(review.id, evidence())
  const other = graded('FAIL', BAR)
  refused(script(['--summary']), /No complete close covers HEAD/)
  refuseClose(review.id, evidence(), new RegExp(`Competing Build Grade ${other.id} has unresolved failed criteria`))
  graded('PASS', BAR, other.id)
  closed(other.id, undefined, { c1: { status: 'fixed', response: 'real' }, c2: { status: 'fixed', response: 'real' } })
  assert.deepEqual(closed(review.id, evidence()).buildAcceptance.invocation, { gradeId: selected.id })
  allowed(script(['--summary']))
})

test('an operator-waived FAIL stays visible and a dispute after its close cannot turn it into PASS', () => {
  const grade = graded('FAIL', BAR)
  const review = reviewed({ gradeId: grade.id })
  graded('FAIL', BAR, grade.id)
  const statuses = Object.fromEntries(['c1', 'c2'].map((id) => [id, {
    status: 'rejected', response: 'intentional', reason: 'operator accepted the gap', evidence: 'known failing check',
  }]))
  refused(close(grade.id, undefined, statuses), /REFUTED verdict or an operator waiver/)
  for (const finding of Object.keys(statuses)) {
    fixtureRecord({ type: 'override', action: 'waive', review: grade.id, finding, reason: 'accepted criterion failure' })
  }
  closed(grade.id, undefined, statuses)
  fixtureRecord({ type: 'dispute', review: grade.id, finding: 'c1', verdict: 'REFUTED', verifier: 'sol' })
  refuseClose(review.id, evidence(), /closed Grade verdict \(FAIL\)/)
  const proof = evidence()
  proof.criteria = proof.criteria.map((row) => ({ ...row, observed: 'Contract still fails', verdict: 'FAIL' }))
  assert.equal(closed(review.id, proof).status, 'complete')
  const summary = allowed(script(['--summary']))
  assert.match(summary, /Acceptance criteria not met\nc1 criterion C1 not met: Preserve the total; Waived: operator accepted the gap/)
  assert.match(summary, /c2 criterion C2 not met/)
})

test('an independent refutation referenced in the Grade close can support fresh PASS evidence', () => {
  const grade = graded('FAIL', BAR)
  const review = reviewed({ gradeId: grade.id })
  const other = graded('FAIL', [BAR[0]])
  fixtureRecord({ type: 'dispute', review: other.id, finding: 'c1', verdict: 'REFUTED', verifier: 'sol' })
  fixtureRecord({ type: 'dispute', review: grade.id, finding: 'c2', verdict: 'REFUTED', verifier: 'sol' })
  const rejected = { status: 'rejected', response: 'wrong', reason: 'reviewer refuted the failure', evidence: 'independent result' }
  closed(grade.id, undefined, { c1: { ...rejected, refutedBy: { review: other.id, finding: 'c1' } }, c2: rejected })
  assert.equal(closed(review.id, evidence()).status, 'complete')
  assert.doesNotMatch(allowed(script(['--summary'])), /Acceptance criteria not met/)
})

const carryFinding = (file, issue) => ({
  file, line: 1, issue, evidence: 'targeted check needs independent scrutiny',
  likelihood: 6, impact: 5, protected: false, trigger: 'loading the changed behavior',
})

test('an open carrier with a blocking finding cannot lend coverage to an earlier build review', () => {
  mode('off')
  const initial = reviewed()
  const grade = graded('PASS', BAR, undefined, [carryFinding('total.js', 'Grade flags total')])
  const finding = { ...carryFinding('total.js', 'Total is still blocking'), quote: 'export const total = 10' }
  const carrier = reviewed({ gradeId: grade.id }, [], {
    REVIEW_PATHS: 'total.js', STUB_FINDINGS: JSON.stringify({ findings: [finding] }),
  })
  assert.deepEqual(carrier.openFindings, [{ record: grade.id, id: 'f1' }])
  closed(grade.id, undefined, { f1: { status: 'carried' } })
  closed(initial.id, evidence())
  refused(close(carrier.id, evidence()), /needs a fixed or rejected status/)
  refused(script(['--summary']), /No complete close covers HEAD/)
})

test('a closed ordinary carrier must be fresh to discharge a declared build dependency', () => {
  mode('off')
  const initial = reviewed()
  const grade = graded('PASS', BAR, undefined, [carryFinding('total.js', 'Grade flags total')])
  allowed(script([], { REVIEW_PATHS: 'total.js' }))
  closed(records().at(-1).id)
  closed(grade.id, undefined, { f1: { status: 'carried' } })
  closed(initial.id, evidence())
  allowed(script(['--summary']))
  commit({ 'total.js': 'export const total = [7, 3].reduce((sum, item) => sum + item, 0)\n' })
  allowed(script(['--fix-check', initial.id]))
  allowed(script([], { REVIEW_PATHS: 'retry.js' }))
  const fresh = records().at(-1)
  closed(fresh.id)
  closed(grade.id, undefined, { f1: { status: 'carried' } })
  assert.equal(closed(initial.id, evidence()).status, 'complete')
  refused(script(['--summary']), /uncovered: total\.js/)
})

for (const paths of [['total.js', 'retry.js'], ['retry.js', 'total.js']]) {
  test(`declared slices carry the Grade's split findings with ${paths[0]} closed first`, () => {
    const grade = graded('PASS', BAR, undefined, [
      carryFinding('total.js', 'Grade flags total'), carryFinding('retry.js', 'Grade flags retry'),
    ])
    const reviews = paths.map((path) => reviewed({ gradeId: grade.id }, [], { REVIEW_PATHS: path }))
    assert.deepEqual(reviews.map(({ openFindings }) => openFindings), paths.map((path) => [
      { record: grade.id, id: path === 'total.js' ? 'f1' : 'f2' },
    ]))
    closed(grade.id, undefined, { f1: { status: 'carried' }, f2: { status: 'carried' } })
    assert.equal(closed(reviews[0].id, evidence()).status, 'complete')
    refused(script(['--summary']), /No complete close covers HEAD/)
    assert.equal(closed(reviews[1].id, evidence()).status, 'complete')
    const summary = allowed(script(['--summary']))
    for (const path of paths) assert.ok(summary.includes(`for paths ${path}; covers 1 file(s)`), summary)
  })
}

test('a fresh partial declared slice contributes the files its manifest covered', () => {
  mode('off')
  const review = reviewed({}, [], { REVIEW_PATHS: 'total.js,retry.js' })
  commit({ 'retry.js': 'export const retries = 2\n' })
  const partial = closed(review.id, evidence())
  assert.equal(partial.status, 'partial')
  assert.deepEqual(partial.unseen, ['retry.js'])
  allowed(script([], { REVIEW_PATHS: 'retry.js' }))
  closed(records().at(-1).id)
  assert.match(allowed(script(['--summary'])), /Sliced review: 2 slice/)
})

test('a selected Grade can carry via its recheck on an identical-tree rewrite', () => {
  const grade = graded('FAIL', BAR)
  const review = reviewed({ gradeId: grade.id })
  commit({ 'total.js': 'export const total = [7, 3].reduce((sum, item) => sum + item, 0)\n' })
  const recheck = graded('PASS', BAR, grade.id)
  allowed(script(['--fix-check', review.id]))
  git('reset', '--soft', 'main')
  git('commit', '-qm', 'squashed fixed tree')
  const fixed = { c1: { status: 'fixed', response: 'real' }, c2: { status: 'fixed', response: 'real' } }
  assert.equal(closed(grade.id, undefined, fixed).carried.from, recheck.head)
  assert.equal(closed(review.id, evidence()).buildAcceptance.invocation.recheckId, recheck.id)
  allowed(script(['--summary']))
})

test('a second matching PASS Grade with a blocking finding needs its carrier closed', () => {
  const selected = graded('PASS', BAR)
  const build = reviewed({ gradeId: selected.id })
  closed(selected.id)
  const second = graded('PASS', BAR, undefined, [carryFinding('total.js', 'Second Grade flags total')])
  const finding = { ...carryFinding('total.js', 'Second Grade issue still stands'), quote: 'export const total = 10' }
  const carrier = reviewed({ gradeId: selected.id }, [], { STUB_FINDINGS: JSON.stringify({ findings: [finding] }) })
  assert.deepEqual(carrier.openFindings, [{ record: second.id, id: 'f1' }])
  const blocking = carrier.findingDetails[0]
  assert.equal(blocking.severity, 'medium')
  closed(second.id, undefined, { f1: { status: 'carried' } })
  const result = closed(build.id, evidence())
  assert.deepEqual(result.buildAcceptance.invocation, { gradeId: selected.id })
  refused(close(carrier.id, evidence()), /needs a fixed or rejected status/)
  const openCarrier = script(['--tier-json'])
  assert.equal(openCarrier.status, 3, openCarrier.out)
  assert.equal(JSON.parse(openCarrier.stdout).covered, false)

  fixtureRecord({ type: 'dispute', review: carrier.id, finding: blocking.id, verdict: 'REFUTED', verifier: 'opus' })
  closed(carrier.id, evidence(), {
    [blocking.id]: { status: 'rejected', response: 'wrong', reason: 'Independent check refuted this finding', evidence: 'total check' },
  })
  const resolved = JSON.parse(allowed(script(['--tier-json'])))
  assert.equal(resolved.covered, true)
})

test('a second matching Grade also needs a closed carrier for its recheck findings', () => {
  const selected = graded('PASS', BAR)
  const build = reviewed({ gradeId: selected.id })
  closed(selected.id)
  const second = graded('FAIL', BAR)
  const recheck = graded('PASS', BAR, second.id, [carryFinding('retry.js', 'Second Grade recheck flags retry')])
  const carrier = reviewed({ gradeId: selected.id })
  assert.deepEqual(carrier.openFindings, [{ record: recheck.id, id: 'r1' }])
  closed(second.id, undefined, {
    c1: { status: 'fixed', response: 'real' },
    c2: { status: 'fixed', response: 'real' },
    r1: { status: 'carried' },
  })
  assert.deepEqual(closed(build.id, evidence()).buildAcceptance.invocation, { gradeId: selected.id })
  const openCarrier = script(['--tier-json'])
  assert.equal(openCarrier.status, 3, openCarrier.out)
  assert.equal(JSON.parse(openCarrier.stdout).covered, false)
  closed(carrier.id, evidence())
  assert.equal(JSON.parse(allowed(script(['--tier-json']))).covered, true)
})

test('explicit UNVERIFIED status cannot certify participant or Grade evidence', () => {
  mode('off')
  for (const kind of ['participant', 'grade']) {
    const grade = kind === 'grade' ? graded('PASS', BAR) : null
    const review = reviewed(grade ? { gradeId: grade.id } : {})
    if (grade) closed(grade.id)
    const [first, second] = evidence().criteria
    for (const invalid of [
      { observed: '  unverified  ' },
      { evidence: 'UNVERIFIED — targeted check never ran' },
      { evidence: 'Unverified:check never ran' },
      { observed: 'UNVERIFIED - no result' },
      { observed: '[UNVERIFIED] targeted check never ran' },
      { evidence: '(Unverified) no result' },
      { observed: '**UNVERIFIED** pending' },
      { evidence: '_UNVERIFIED_ pending' },
      { evidence: '[UNVERIFIED] targeted check never ran' },
      { observed: 'UNVERIFIED (not run)' },
      { evidence: 'Unverified. Check never ran' },
      { observed: 'UNVERIFIED, no result' },
      { evidence: 'UNVERIFIED\nNo result' },
      { observed: '**UNVERIFIED:** check never ran' },
      { evidence: '__UNVERIFIED:__ check never ran' },
      { observed: '`UNVERIFIED` check never ran' },
      { evidence: '`UNVERIFIED:` check never ran' },
      { observed: 'UNVERIFIED\u00a0— no result' },
      { evidence: 'UNVERIFIED\u202f- no result' },
    ]) {
      refuseClose(review.id, evidence({ criteria: [{ ...first, ...invalid }, second] }), /requires verified evidence/)
    }
    for (const marker of ['**[UNVERIFIED]** — checks never ran', '[**UNVERIFIED**] pending', '**_UNVERIFIED_**', '[UNVERIFIED\n] pending', '[[UNVERIFIED]]', '( (UNVERIFIED) )']) {
      for (const field of ['observed', 'evidence'])
        refuseClose(review.id, evidence({ criteria: [{ ...first, [field]: marker }, second] }), /requires verified evidence/)
    }
    const negativeProof = {
      ...first, observed: 'UNVERIFIED inputs were rejected as expected', evidence: 'Negative test logs unverified inputs and confirms rejection',
    }
    assert.equal(closed(review.id, evidence({ criteria: [negativeProof, second] })).buildAcceptance.criteria[0].verified, true)
    const formattedProof = { ...negativeProof, observed: '**UNVERIFIED inputs were rejected as expected**' }
    assert.equal(closed(review.id, evidence({ criteria: [formattedProof, second] })).buildAcceptance.criteria[0].verdict, 'PASS')
  }
})

function gate(source = 'refs/heads/feature', destination = 'refs/heads/feature', tip = head(), remote) {
  return run(process.execPath, [SCRIPT, '--gate', ...(remote ? ['--remote', remote] : [])], {},
    `${source} ${tip} ${destination} ${'0'.repeat(tip.length)}\n`)
}
function outstandingGrade(grade, ...pushArgs) {
  const pattern = new RegExp(`declared Build Grade ${grade.id} has outstanding findings or carrier closes`)
  refused(script(['--summary']), pattern)
  const tier = script(['--tier-json'])
  assert.equal(tier.status, 3, tier.out)
  const decision = JSON.parse(tier.stdout)
  assert.equal(decision.covered, false)
  assert.match(decision.reason, pattern)
  refused(gate(...pushArgs), pattern)
}
function coveredGrade(...pushArgs) {
  allowed(script(['--summary']))
  assert.equal(JSON.parse(allowed(script(['--tier-json']))).covered, true)
  allowed(gate(...pushArgs))
}

for (const source of ['Grade', 'recheck']) {
  test(`prior ordinary coverage cannot hide an open ${source} carrier on a declared build`, () => {
    allowed(script([]))
    closed(records().at(-1).id)
    coveredGrade()

    const selected = graded('PASS', BAR)
    const build = reviewed({ gradeId: selected.id })
    closed(selected.id)
    const finding = carryFinding('total.js', 'Second Grade flags total')
    const second = source === 'Grade' ? graded('PASS', BAR, undefined, [finding]) : graded('FAIL', BAR)
    const recheck = source === 'recheck' ? graded('PASS', BAR, second.id, [finding]) : null
    const confirmed = { ...finding, quote: 'export const total = 10', issue: 'Carrier confirms total issue' }
    allowed(script([], { REVIEW_PATHS: 'total.js', STUB_FINDINGS: JSON.stringify({ findings: [confirmed] }) }))
    const carrier = records().at(-1)
    assert.deepEqual(carrier.openFindings, [{ record: (recheck ?? second).id, id: recheck ? 'r1' : 'f1' }])
    const fixed = { status: 'fixed', response: 'real' }
    closed(second.id, undefined, recheck ? { c1: fixed, c2: fixed, r1: { status: 'carried' } } : { f1: { status: 'carried' } })
    outstandingGrade(second)
    closed(build.id, evidence())
    outstandingGrade(second, 'HEAD')

    const original = head()
    git('checkout', '-qb', 'unrelated')
    allowed(script([]))
    closed(records().at(-1).id)
    coveredGrade('refs/heads/unrelated', 'refs/heads/feature')
    allowed(gate('HEAD', 'refs/heads/feature'))
    refused(gate('refs/heads/feature', 'refs/heads/renamed', original), /outstanding findings or carrier closes/)
    refused(gate(original, 'refs/heads/feature', original), /outstanding findings or carrier closes/)
    git('checkout', '-q', 'feature')
    git('commit', '--amend', '-qm', 'identical reviewed tree')
    assert.notEqual(head(), original)
    assert.equal(git('rev-parse', 'HEAD^{tree}'), git('rev-parse', `${original}^{tree}`))
    outstandingGrade(second)
    if (source === 'Grade') {
      allowed(script([], { REVIEW_PATHS: 'retry.js' }))
      closed(records().at(-1).id)
      outstandingGrade(second)
    }

    const blocking = carrier.findingDetails[0]
    fixtureRecord({ type: 'dispute', review: carrier.id, finding: blocking.id, verdict: 'REFUTED', verifier: 'opus' })
    closed(carrier.id, undefined, {
      [blocking.id]: { status: 'rejected', response: 'wrong', reason: 'Independent check refuted the issue', evidence: 'total check' },
    })
    coveredGrade()
  })
}

function missingAcceptance(review, ...pushArgs) {
  const pattern = new RegExp(`declared build ${review.id} needs a fresh acceptance close`)
  refused(script(['--summary']), pattern)
  const tier = script(['--tier-json'])
  assert.equal(tier.status, 3, tier.out)
  assert.match(JSON.parse(tier.stdout).reason, pattern)
  refused(gate(...pushArgs), pattern)
}

for (const judgeRequested of [false, true]) {
  test(`ordinary coverage cannot replace ${judgeRequested ? 'a directly requested Grade and its' : 'participant'} acceptance`, () => {
    mode('off')
    allowed(script([]))
    closed(records().at(-1).id)
    coveredGrade()
    const triggers = judgeRequested ? { 'operator-request': 'Driver requested Grade' } : {}
    const build = reviewed({ triggers })
    missingAcceptance(build)
    const proof = evidence()
    if (judgeRequested) {
      refuseClose(build.id, proof, /requires a logged Grade/)
      // An equally scoped replacement with participant evidence cannot discard the earlier direct request.
      const replacement = reviewed()
      closed(replacement.id, evidence())
      missingAcceptance(build)
    } else {
      proof.criteria[0].verdict = 'FAIL'
      refuseClose(build.id, proof, /Participant verification has an unmet build criterion/)
    }
    missingAcceptance(build)
    git('commit', '--amend', '-qm', 'same tree without accepted proof')
    missingAcceptance(build)

    let grade
    if (judgeRequested) {
      grade = graded('PASS', BAR)
      closed(grade.id)
      // Both declarations may be satisfied by a later accepted review with the same bar and scope.
      const corrected = reviewed({ triggers, gradeId: grade.id })
      closed(corrected.id, evidence({ triggers }))
    } else {
      closed(build.id, evidence())
    }
    coveredGrade()
  })
}

test('a successfully closed correction can replace an omitted pre-existing Grade declaration', () => {
  const grade = graded('PASS', BAR)
  const original = reviewed()
  closed(grade.id)
  refuseClose(original.id, evidence({ gradeId: grade.id }), /logged before review must be selected/)
  allowed(script([]))
  closed(records().at(-1).id)
  missingAcceptance(original)

  const corrected = reviewed({ gradeId: grade.id })
  missingAcceptance(original)
  assert.deepEqual(closed(corrected.id, evidence()).buildAcceptance.invocation, { gradeId: grade.id })
  coveredGrade()
})

for (const source of ['Grade', 'recheck']) {
  test(`a changed descendant with full ordinary coverage still owes evidence and its second ${source} carrier`, () => {
    const selected = graded('PASS', BAR)
    const build = reviewed({ gradeId: selected.id })
    closed(selected.id)
    const finding = carryFinding('total.js', 'Second Grade flags total')
    const second = source === 'Grade' ? graded('PASS', BAR, undefined, [finding]) : graded('FAIL', BAR)
    const recheck = source === 'recheck' ? graded('PASS', BAR, second.id, [finding]) : null
    allowed(script([], { REVIEW_PATHS: 'total.js' }))
    const carrier = records().at(-1)
    assert.deepEqual(carrier.openFindings, [{ record: (recheck ?? second).id, id: recheck ? 'r1' : 'f1' }])
    const fixed = { status: 'fixed', response: 'real' }
    const carried = recheck ? { c1: fixed, c2: fixed, r1: { status: 'carried' } } : { f1: { status: 'carried' } }
    closed(second.id, undefined, carried)
    const stale = evidence()
    closed(build.id, stale)
    outstandingGrade(second)

    commit({ 'retry.js': 'export const retries = 2\n' })
    allowed(script([]))
    closed(records().at(-1).id)
    outstandingGrade(second)
    missingAcceptance(build)
    refuseClose(build.id, stale, /exact closing HEAD/)

    closed(selected.id)
    closed(second.id, undefined, carried)
    closed(carrier.id)
    missingAcceptance(build)
    allowed(script(['--fix-check', build.id]))
    closed(build.id, evidence())
    coveredGrade()
  })
}

test('an incorporated declaration and acceptance retire on a reused source branch', () => {
  mode('off')
  const build = reviewed()
  closed(build.id, evidence())
  const accepted = head()
  commit({ 'retry.js': 'export const retries = 2\n' })
  allowed(script([]))
  closed(records().at(-1).id)
  missingAcceptance(build)

  git('update-ref', 'refs/remotes/origin/main', accepted)
  git('symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main')
  git('update-ref', 'refs/heads/main', accepted)
  allowed(script([]))
  closed(records().at(-1).id)
  allowed(script(['--summary']))
  assert.equal(JSON.parse(allowed(script(['--tier-json']))).covered, true)
  refused(gate(), /needs a fresh acceptance close/)
  allowed(gate('refs/heads/feature', 'refs/heads/feature', head(), 'origin'))
})

test('a reused source branch with unrelated history has no obligation from an abandoned declaration', () => {
  mode('off')
  const old = reviewed()
  missingAcceptance(old)
  git('reset', '--hard', 'main')
  commit({ 'retry.js': 'export const retries = 3\n' })
  allowed(script([]))
  closed(records().at(-1).id)
  coveredGrade()
})

test('a linked fix check keeps declared obligations through a squash before acceptance', () => {
  mode('off')
  const triggers = { 'operator-request': 'Driver requested a Grade' }
  const build = reviewed({ triggers })
  const fixedTip = commit({ 'retry.js': 'export const retries = 2\n' })
  git('checkout', '-qb', 'fix-check-checkout')
  allowed(script(['--fix-check', build.id]))
  const check = records().at(-1)
  assert.equal(check.review, build.id)
  assert.equal(check.head, fixedTip)
  assert.notEqual(check.branch, build.branch)
  git('checkout', '-q', 'feature')

  allowed(script([]))
  closed(records().at(-1).id)
  missingAcceptance(build)
  const grade = graded('PASS', BAR, undefined, [carryFinding('total.js', 'Grade flags total')])
  allowed(script([], { REVIEW_PATHS: 'total.js' }))
  const carrier = records().at(-1)
  assert.deepEqual(carrier.openFindings, [{ record: grade.id, id: 'f1' }])
  const carried = { f1: { status: 'carried' } }
  closed(grade.id, undefined, carried)
  outstandingGrade(grade)

  git('reset', '--soft', 'main')
  git('commit', '-qm', 'squashed checked fix')
  assert.notEqual(head(), fixedTip)
  assert.equal(git('rev-parse', 'HEAD^{tree}'), git('rev-parse', `${fixedTip}^{tree}`))
  missingAcceptance(build)
  outstandingGrade(grade)

  closed(grade.id, undefined, carried)
  const replacement = reviewed({ gradeId: grade.id })
  closed(replacement.id, evidence())
  outstandingGrade(grade)
  closed(carrier.id)
  missingAcceptance(build)

  const correct = reviewed({ triggers, gradeId: grade.id })
  missingAcceptance(build)
  const accepted = closed(correct.id, evidence({ triggers }))
  assert.deepEqual(accepted.buildAcceptance.invocation, { gradeId: grade.id })
  assert.deepEqual(accepted.buildAcceptance.decision.triggers, triggers)
  coveredGrade()
})

test('an ordinary review and its fix check cannot bypass a declaration in carried ancestry', () => {
  mode('off')
  const build = reviewed({ triggers: { 'operator-request': 'Driver requested a Grade' } })
  allowed(script([]))
  const ordinary = records().at(-1)
  const fixedTip = commit({ 'retry.js': 'export const retries = 2\n' })
  allowed(script(['--fix-check', ordinary.id]))
  assert.equal(records().at(-1).review, ordinary.id)
  closed(ordinary.id)
  missingAcceptance(build)

  git('reset', '--soft', 'main')
  git('commit', '-qm', 'squashed unrelated check')
  assert.notEqual(head(), fixedTip)
  assert.equal(git('rev-parse', 'HEAD^{tree}'), git('rev-parse', `${fixedTip}^{tree}`))
  missingAcceptance(build)
})

test('ordinary coverage carries across a squash of history unrelated to the declaration', () => {
  mode('off')
  reviewed({ triggers: { 'operator-request': 'Driver requested a Grade' } })
  git('reset', '--hard', 'main')
  commit({ 'retry.js': 'export const retries = 7\n' })
  allowed(script([]))
  const ordinary = records().at(-1)
  const fixedTip = commit({ 'retry.js': 'export const retries = 8\n' })
  allowed(script(['--fix-check', ordinary.id]))
  closed(ordinary.id)
  git('reset', '--soft', 'main')
  git('commit', '-qm', 'squashed unrelated history')
  assert.equal(git('rev-parse', 'HEAD^{tree}'), git('rev-parse', `${fixedTip}^{tree}`))
  coveredGrade()
})

test('a late Grade with a deferred FAIL still governs evidence after a checked squash', () => {
  mode('off')
  const build = reviewed()
  const grade = graded('FAIL', BAR)
  commit({ 'retry.js': 'export const retries = 2\n' })
  allowed(script(['--fix-check', build.id]))
  const recheck = graded('FAIL', BAR, grade.id)
  const deferred = { status: 'deferred', reason: 'Criterion remains unmet' }
  closed(grade.id, undefined, { c1: deferred, c2: deferred })
  refuseClose(build.id, evidence(), /closed Grade verdict \(FAIL\)/)

  git('reset', '--soft', 'main')
  git('commit', '-qm', 'squash before acceptance')
  refuseClose(build.id, evidence(), /Close the Build Grade criteria at the exact closing HEAD first/)
  assert.equal(closed(grade.id, undefined, { c1: deferred, c2: deferred }).carried.from, recheck.head)
  refuseClose(build.id, evidence(), /closed Grade verdict \(FAIL\)/)
  const proof = evidence()
  proof.criteria = proof.criteria.map((row) => ({ ...row, verdict: 'FAIL', observed: 'Targeted check returned a failing result' }))
  const accepted = closed(build.id, proof)
  assert.deepEqual(accepted.buildAcceptance.invocation, { gradeId: grade.id, recheckId: recheck.id })
  assert.match(allowed(script(['--summary'])), /Acceptance criteria not met\nc1 criterion C1 not met/)
  assert.equal(JSON.parse(allowed(script(['--tier-json']))).covered, true)
  const pushed = gate()
  allowed(pushed)
  assert.match(pushed.out, /criterion C1 not met/)
})

test('a declaration can be corrected using a Grade closed through its recheck at the squash', () => {
  const grade = graded('FAIL', BAR)
  const original = reviewed()
  commit({ 'retry.js': 'export const retries = 2\n' })
  allowed(script(['--fix-check', original.id]))
  const recheck = graded('PASS', BAR, grade.id)
  const fixed = { status: 'fixed', response: 'real' }

  git('reset', '--soft', 'main')
  git('commit', '-qm', 'squash rechecked fix')
  assert.equal(closed(grade.id, undefined, { c1: fixed, c2: fixed }).carried.from, recheck.head)
  refuseClose(original.id, evidence({ gradeId: grade.id }), /logged before review must be selected/)
  const corrected = reviewed({ gradeId: grade.id })
  missingAcceptance(original)
  const accepted = closed(corrected.id, evidence())
  assert.deepEqual(accepted.buildAcceptance.invocation, { gradeId: grade.id, recheckId: recheck.id })
  coveredGrade()
})

test('a logged equivalent squash keeps acceptance and carriers owed on a changed descendant', () => {
  mode('off')
  const triggers = { 'operator-request': 'Driver requested a Grade' }
  const build = reviewed({ triggers })
  const fixedTip = commit({ 'retry.js': 'export const retries = 2\n' })
  allowed(script(['--fix-check', build.id]))
  git('reset', '--soft', 'main')
  git('commit', '-qm', 'squash with ordinary review')
  assert.equal(git('rev-parse', 'HEAD^{tree}'), git('rev-parse', `${fixedTip}^{tree}`))
  allowed(script([]))
  closed(records().at(-1).id)
  missingAcceptance(build)

  const grade = graded('PASS', BAR, undefined, [carryFinding('total.js', 'Grade flags total')])
  allowed(script([], { REVIEW_PATHS: 'total.js' }))
  const carrier = records().at(-1)
  const carried = { f1: { status: 'carried' } }
  closed(grade.id, undefined, carried)
  commit({ 'retry.js': 'export const retries = 3\n' })
  allowed(script([]))
  closed(records().at(-1).id)
  outstandingGrade(grade)
  missingAcceptance(build)

  closed(grade.id, undefined, carried)
  const corrected = reviewed({ triggers, gradeId: grade.id })
  closed(corrected.id, evidence({ triggers }))
  outstandingGrade(grade)
  closed(carrier.id)
  coveredGrade()
})

test('a carried manifest from another checkout retains the declared branch’s acceptance diagnostic', () => {
  mode('off')
  const build = reviewed({ triggers: { 'operator-request': 'Driver requested a Grade' } })
  git('checkout', '-qb', 'ordinary-checkout')
  const ordinaryTip = commit({ 'retry.js': 'export const retries = 2\n' })
  allowed(script([]))
  closed(records().at(-1).id)
  coveredGrade('refs/heads/ordinary-checkout', 'refs/heads/ordinary-checkout')

  git('checkout', '-q', 'feature')
  git('merge', '--ff-only', 'ordinary-checkout')
  missingAcceptance(build)
  git('reset', '--soft', 'main')
  git('commit', '-qm', 'squash carried descendant from another checkout')
  assert.equal(git('rev-parse', 'HEAD^{tree}'), git('rev-parse', `${ordinaryTip}^{tree}`))
  missingAcceptance(build)
})
