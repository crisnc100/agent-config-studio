import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, beforeEach, test } from 'node:test'
import { fileURLToPath } from 'node:url'

// The merge tier: computed at close, logged on the close record, printed by --summary with what the merge policy would
// do. Report only. Stub CLIs, a stub tier classifier, temporary HOME and Git config; no real model.
const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'runtime', 'review.mjs')
const ROOT = mkdtempSync(join(tmpdir(), 'review-tier-test-'))
const HOME = join(ROOT, 'home'), REPO = join(ROOT, 'repo'), BIN = join(ROOT, 'bin'), TIER_CALLS = join(ROOT, 'tier-calls.jsonl')
const LOG = join(HOME, '.agent-config-studio/review-log/review-log.jsonl')
const HOME_CONFIG = join(HOME, '.agent-config-studio/review-gate/config.json')
const ZERO = '0'.repeat(40)
mkdirSync(BIN)
const stub = (name, body) => {
  writeFileSync(join(BIN, name), `#!${process.execPath}\n${body}`)
  chmodSync(join(BIN, name), 0o755)
}
stub('model-id', `const a=process.argv.slice(2), ids={sol:'gpt-stub-sol',opus:'claude-stub-opus',grok:'grok-stub'}; console.log(a[0]==='--role' ? JSON.stringify({use:['sol','opus','grok'],ids:['gpt-stub-sol','claude-stub-opus','grok-stub']}) : a[0]==='--flavor' ? JSON.stringify({flavor:{effort:'high'}}) : ids[a[0]] || 'stub-'+a[0])`)
const modelBody = `
const fs = require('node:fs')
const a = process.argv.slice(2)
if (a[0] === 'mcp') { console.log('[]'); process.exit(0) }
const schema = a.includes('--output-schema') ? fs.readFileSync(a[a.indexOf('--output-schema')+1],'utf8') : a[a.indexOf('--json-schema')+1]
const reply = schema.includes('"scores"') ? '{"scores":[]}'
  : schema.includes('"verdicts"') ? '{"verdicts":[]}'
  : (process.env.STUB_FINDINGS || '{"findings":[]}')
if (a.includes('-o')) fs.writeFileSync(a[a.indexOf('-o')+1], reply)
else console.log(JSON.stringify({structured_output:JSON.parse(reply),structuredOutput:JSON.parse(reply),modelUsage:{'stub-grok':{}}}))
`
for (const name of ['codex', 'claude', 'grok']) stub(name, modelBody)
// The tier classifier: logs its argv and stdin, then answers STUB_TIER ("fail" exits 3, anything else is printed as is).
stub('tierjev', `
const fs = require('node:fs')
const input = fs.readFileSync(0, 'utf8')
fs.appendFileSync(${JSON.stringify(TIER_CALLS)}, JSON.stringify({ args: process.argv.slice(2), input }) + '\\n')
const mode = process.env.STUB_TIER || ''
if (mode === 'fail') { console.error('tierjev broke'); process.exit(3) }
// "hang": start a child in the same process group, note its pid, and never answer.
if (mode === 'hang') {
  const child = require('node:child_process').spawn('sleep', ['30'], { stdio: 'ignore' })
  fs.writeFileSync(process.env.STUB_TIER_CHILD, String(child.pid))
  setInterval(() => {}, 1000)
} else console.log(mode)
`)
after(() => rmSync(ROOT, { recursive: true, force: true }))

const env = (extra = {}) => ({ HOME, CODEX_HOME: join(HOME, '.codex'), GROK_HOME: join(HOME, '.grok'), GIT_CONFIG_GLOBAL: join(HOME, 'isolated.gitconfig'),
  GIT_CONFIG_NOSYSTEM: '1', PATH: [BIN, dirname(process.execPath), '/usr/bin', '/bin'].join(':'), TMPDIR: ROOT, REVIEW_BASE: 'main', REVIEW_REVIEWER: 'sol', ...extra })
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
function commit(files) {
  write(files)
  git('add', ...Object.keys(files)); git('commit', '-qm', `change ${Object.keys(files).join(' ')}`)
  return git('rev-parse', 'HEAD')
}
const records = () => existsSync(LOG) ? readFileSync(LOG, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : []
const allowed = (r) => assert.equal(r.status, 0, r.out)
const homeConfig = (config) => { mkdirSync(dirname(HOME_CONFIG), { recursive: true }); writeFileSync(HOME_CONFIG, JSON.stringify(config)) }
const tierCalls = () => existsSync(TIER_CALLS) ? readFileSync(TIER_CALLS, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : []
function reviewed(findings = [], extra = {}) {
  allowed(script([], { STUB_FINDINGS: JSON.stringify({ findings }), ...extra }))
  return records().filter((e) => e.type === 'review' && e.kind === 'review').at(-1)
}
function close(id, statuses = {}, { tests = ['--test-cmd', 'true'], extra = {} } = {}) {
  const path = join(ROOT, 'statuses.json')
  writeFileSync(path, JSON.stringify(statuses))
  const before = records().length
  const r = script(['--close', id, '--status', path, ...tests], extra)
  return { ...r, record: records().length > before ? records().at(-1) : null }
}
function closed(id, statuses = {}, options = {}) {
  const r = close(id, statuses, options)
  allowed(r); assert.equal(r.record?.type, 'close', r.out)
  return r.record
}
// Review the branch as it stands and close it; returns the close record.
const reviewAndClose = (options = {}, findings = [], statuses = {}) => closed(reviewed(findings, options.extra).id, statuses, options)
const summary = (extra = {}) => { const r = script(['--summary'], extra); allowed(r); return r }
const tierLine = (text) => text.split('\n').filter((line) => line.startsWith('Merge tier: '))
// Every close's own tier set to LOW, so a HIGH can only come from the summary's own whole-diff rules.
const forgeLowCloses = () => writeFileSync(LOG, readFileSync(LOG, 'utf8').trim().split('\n').map((line) => {
  const e = JSON.parse(line)
  return JSON.stringify(e.type === 'close' ? { ...e, tier: 'low', tierReasons: ['forged LOW'], tierBy: 'rules' } : e)
}).join('\n') + '\n')
const gate = () => script(['--gate'], {}, `refs/heads/feat ${git('rev-parse', 'HEAD')} refs/heads/feat ${ZERO}\n`)
const TSX = 'export const A = 1\nexport const B = 2\n'
const scored = (over = {}) => ({ issue: 'a is wrong', file: 'web/App.tsx', line: '1', quote: 'export const A = 1', suggestion: 'fix a',
  likelihood: 5, impact: 5, protected: false, trigger: 'rendering App', ...over })

beforeEach(() => {
  for (const path of [HOME, REPO, TIER_CALLS]) rmSync(path, { recursive: true, force: true })
  mkdirSync(dirname(LOG), { recursive: true }); mkdirSync(REPO)
  git('init', '-q', '-b', 'main')
  commit({ 'README.md': 'base\n', 'src/one.js': 'export const one = 1\n' })
  git('checkout', '-qb', 'feat')
})

test('1 a docs-only change with a complete close, tests run and nothing deferred is LOW, with reasons', () => {
  commit({ 'docs/guide.md': '# Guide\ntext\n', 'README.md': 'base\nmore\n' })
  const record = reviewAndClose()
  assert.equal(record.status, 'complete')
  assert.equal(record.tier, 'low')
  assert.equal(record.tierBy, 'rules')
  assert.ok(Array.isArray(record.tierReasons) && record.tierReasons.length >= 2, JSON.stringify(record.tierReasons))
  assert.ok(record.tierReasons.some((r) => /no logic/i.test(r)), JSON.stringify(record.tierReasons))
  assert.ok(record.tierReasons.some((r) => /nothing deferred/i.test(r)), JSON.stringify(record.tierReasons))
  assert.equal(Object.hasOwn(record, 'tierClassifier'), false, 'no classifier configured: none logged')
  assert.deepEqual(record.stats.kinds, { static: 0, docs: 2, tests: 0, logic: 0, other: 0 })
})

test('2 a .tsx logic change is MEDIUM; adding a riskPaths file makes it HIGH', () => {
  commit({ 'web/App.tsx': TSX })
  const medium = reviewAndClose()
  assert.equal(medium.tier, 'medium')
  assert.ok(medium.tierReasons.some((r) => /logic/i.test(r) && r.includes('2')), JSON.stringify(medium.tierReasons))
  commit({ 'src/auth/login.ts': 'export const login = 1\n' })
  const high = reviewAndClose()
  assert.equal(high.tier, 'high')
  assert.ok(high.tierReasons.some((r) => /riskPaths/.test(r) && r.includes('src/auth/login.ts')), JSON.stringify(high.tierReasons))
})

test('2 a deferred HIGH, or a deferred finding marked protected, makes the tier HIGH', () => {
  commit({ 'web/App.tsx': TSX })
  const review = reviewed([scored()])
  commit({ 'web/App.tsx': 'export const A = 10\nexport const B = 2\n' })
  const check = script(['--fix-check', review.id], { STUB_FINDINGS: JSON.stringify({ findings: [
    scored({ issue: 'b leaks', line: '2', quote: 'export const B = 2', likelihood: 9, impact: 9 }),
  ] }) })
  allowed(check)
  const record = closed(review.id, { f1: { status: 'fixed', response: 'real' }, x1: { status: 'deferred', reason: 'later' } })
  assert.equal(record.tier, 'high')
  assert.ok(record.tierReasons.some((r) => /deferred HIGH/.test(r) && r.includes('x1')), JSON.stringify(record.tierReasons))
})

test('2 a deferred finding marked protected makes a docs-only change HIGH', () => {
  commit({ 'docs/guide.md': '# Guide\n' })
  const review = reviewed([scored({ file: 'docs/guide.md', quote: '# Guide' })])
  commit({ 'docs/guide.md': '# Guide\nfixed\n' })
  allowed(script(['--fix-check', review.id], { STUB_FINDINGS: JSON.stringify({ findings: [
    scored({ issue: 'guide is thin', file: 'docs/guide.md', quote: '# Guide' }),
    scored({ issue: 'guide wipes data', file: 'docs/guide.md', line: '2', quote: 'fixed', likelihood: 2, impact: 2, protected: true }),
  ] }) }))
  const record = closed(review.id, { f1: { status: 'fixed', response: 'real' }, x1: { status: 'deferred', reason: 'later' }, x2: { status: 'deferred', reason: 'later' } })
  assert.equal(record.tier, 'high')
  assert.ok(record.tierReasons.some((r) => /protected/.test(r) && r.includes('x2')), JSON.stringify(record.tierReasons))
})

test('2 --no-tests makes the tier HIGH; a partial close leaves its unseen file for the push to refuse', () => {
  commit({ 'docs/guide.md': '# Guide\n' })
  const record = reviewAndClose({ tests: ['--no-tests', 'no suite here'] })
  assert.equal(record.tier, 'high')
  assert.ok(record.tierReasons.some((r) => /tests did not run/i.test(r) && r.includes('no suite here')), JSON.stringify(record.tierReasons))
  commit({ 'docs/more.md': 'more\n' })
  const review = reviewed()
  commit({ 'docs/late.md': 'late\n' })
  const partial = closed(review.id)
  assert.equal(partial.status, 'partial')
  assert.deepEqual(partial.unseen, ['docs/late.md'])
  const refused = gate()
  assert.notEqual(refused.status, 0, refused.out)
  assert.match(refused.out, /uncovered: docs\/late\.md/)
})

test('2 alwaysHuman: .github/workflows and package.json by default, plus merge.alwaysHuman globs; lockfiles are not on it', () => {
  commit({ '.github/workflows/ci.yml': 'on: push\n' })
  const workflow = reviewAndClose()
  assert.equal(workflow.tier, 'high')
  assert.ok(workflow.tierReasons.some((r) => /always human/i.test(r) && r.includes('.github/workflows/ci.yml')), JSON.stringify(workflow.tierReasons))
  git('checkout', '-q', '-B', 'feat', 'main')
  commit({ 'package.json': '{}\n' })
  assert.equal(reviewAndClose().tier, 'high')
  git('checkout', '-q', '-B', 'feat', 'main')
  commit({ 'package-lock.json': '{}\n' })
  assert.notEqual(reviewAndClose().tier, 'high', 'a lockfile is not always-human')
  git('checkout', '-q', '-B', 'feat', 'main')
  homeConfig({ merge: { alwaysHuman: ['docs/legal/**'] } })
  commit({ 'docs/legal/terms.md': 'terms\n' })
  const legal = reviewAndClose()
  assert.equal(legal.tier, 'high')
  assert.ok(legal.tierReasons.some((r) => r.includes('docs/legal/terms.md')), JSON.stringify(legal.tierReasons))
})

test('3 --summary prints the tier line before Deferred findings; the policy defaults to off, and each policy says what it would do', () => {
  commit({ 'docs/guide.md': '# Guide\n' })
  reviewAndClose()
  const text = summary().stdout
  const lines = text.trim().split('\n')
  const [line] = tierLine(text)
  assert.match(line, /^Merge tier: LOW \(.+\)\. Policy off: needs a human$/)
  assert.equal(lines.indexOf(line), lines.indexOf('Deferred findings') - 1, text)
  assert.equal(tierLine(text).length, 1)
  const policy = (p) => { homeConfig({ merge: { policy: p } }); return tierLine(summary().stdout)[0] }
  assert.match(policy('strict'), /Policy strict: would merge$/)
  assert.match(policy('standard'), /Policy standard: would merge$/)
  assert.match(policy('always'), /Policy always: would merge$/)
  assert.match(policy('off'), /Policy off: needs a human$/)
  assert.match(policy('bogus'), /Policy off: needs a human$/, 'an unknown policy is off')
  // The push gate prints the same summary, tier line included; it still decides nothing by tier.
  homeConfig({})
  const pushed = gate(); allowed(pushed)
  assert.ok(pushed.stderr.includes(text.trim()), pushed.out)
})

test('3 strict merges a LOW only when every file is docs or tests; always merges MEDIUM but never HIGH', () => {
  commit({ 'docs/guide.md': '# Guide\n', 'web/app.css': 'a{}\n' })
  assert.equal(reviewAndClose().tier, 'low')
  homeConfig({ merge: { policy: 'strict' } })
  assert.match(tierLine(summary().stdout)[0], /^Merge tier: LOW .*Policy strict: needs a human$/)
  homeConfig({ merge: { policy: 'standard' } })
  assert.match(tierLine(summary().stdout)[0], /Policy standard: would merge$/)
  commit({ 'web/App.tsx': TSX })
  homeConfig({ merge: { policy: 'always' } })
  assert.equal(reviewAndClose().tier, 'medium')
  assert.match(tierLine(summary().stdout)[0], /^Merge tier: MEDIUM .*Policy always: would merge$/)
  homeConfig({ merge: { policy: 'standard' } })
  assert.match(tierLine(summary().stdout)[0], /Policy standard: needs a human$/)
  commit({ 'src/billing.js': 'export const bill = 1\n' })
  homeConfig({ merge: { policy: 'always' } })
  assert.equal(reviewAndClose().tier, 'high')
  assert.match(tierLine(summary().stdout)[0], /^Merge tier: HIGH .*Policy always: needs a human$/)
})

const answer = (choice, confidence, probabilities) => JSON.stringify({ answers: { tier: { type: 'choice', choice, confidence, probabilities } } })
test('4 the classifier moves a MEDIUM to LOW at or above the threshold, and is logged with its probabilities', () => {
  homeConfig({ merge: { classifier: 'tierjev', threshold: 0.8 } })
  commit({ 'web/App.tsx': TSX })
  const record = reviewAndClose({ extra: { STUB_TIER: answer('low', 0.8, { low: 0.8, medium: 0.2 }) } })
  assert.equal(record.tier, 'low')
  assert.equal(record.tierBy, 'classifier')
  assert.deepEqual(record.tierClassifier.probabilities, { low: 0.8, medium: 0.2 })
  assert.equal(record.tierClassifier.confidence, 0.8)
  assert.equal(record.tierClassifier.choice, 'low')
  const calls = tierCalls()
  assert.equal(calls.length, 1)
  assert.deepEqual(calls[0].args, ['--json-out'])
  const payload = JSON.parse(calls[0].input)
  assert.equal(payload.questions.tier.type, 'choice')
  assert.deepEqual(Object.keys(payload.questions.tier.criteria), ['low', 'medium'])
  assert.deepEqual(payload.state.facts.paths, ['web/App.tsx'])
  assert.equal(payload.state.facts.stats.logicLines, 2)
  assert.ok(Array.isArray(payload.state.facts.findings) && Array.isArray(payload.state.facts.deferred))
  assert.ok(typeof payload.state.facts.kinds === 'object')
  assert.match(tierLine(summary().stdout)[0], /^Merge tier: LOW \(.*classifier.*\)\. Policy off: needs a human$/)
})

test('4 below the threshold, on a failure, on garbage or a choice outside low|medium, the rules\' MEDIUM stands', () => {
  homeConfig({ merge: { classifier: 'tierjev' } })
  commit({ 'web/App.tsx': TSX })
  const below = reviewAndClose({ extra: { STUB_TIER: answer('low', 0.79, { low: 0.79, medium: 0.21 }) } })
  assert.deepEqual([below.tier, below.tierBy], ['medium', 'rules'])
  assert.deepEqual(below.tierClassifier.probabilities, { low: 0.79, medium: 0.21 }, 'probabilities are logged even when the rules stand')
  for (const [i, mode] of ['fail', 'not json at all', answer('high', 0.99, { high: 0.99 }), JSON.stringify({ answers: {} })].entries()) {
    commit({ 'web/App.tsx': `${TSX}export const C${i} = 3\n` })
    const record = reviewAndClose({ extra: { STUB_TIER: mode } })
    assert.deepEqual([record.tier, record.tierBy], ['medium', 'rules'], mode)
    assert.ok(typeof record.tierClassifier.error === 'string' && record.tierClassifier.error, `${mode}: ${JSON.stringify(record.tierClassifier)}`)
  }
  assert.equal(tierCalls().length, 5)
  // A threshold the config sets higher is honored.
  homeConfig({ merge: { classifier: 'tierjev', threshold: 0.95 } })
  commit({ 'web/App.tsx': `${TSX}export const D = 4\n` })
  assert.equal(reviewAndClose({ extra: { STUB_TIER: answer('low', 0.9, { low: 0.9, medium: 0.1 }) } }).tier, 'medium')
})

test('4 the classifier is never called for a HIGH or a LOW', () => {
  homeConfig({ merge: { classifier: 'tierjev' } })
  const extra = { STUB_TIER: answer('low', 0.99, { low: 0.99, medium: 0.01 }) }
  commit({ 'docs/guide.md': '# Guide\n' })
  const low = reviewAndClose({ extra })
  assert.deepEqual([low.tier, low.tierBy], ['low', 'rules'])
  commit({ 'src/auth.js': 'export const auth = 1\n' })
  const high = reviewAndClose({ extra })
  assert.deepEqual([high.tier, high.tierBy], ['high', 'rules'])
  assert.deepEqual(tierCalls(), [])
  assert.equal(Object.hasOwn(low, 'tierClassifier') || Object.hasOwn(high, 'tierClassifier'), false)
})

test('5 a tracked repo config may only make the policy stricter, and cannot set merge.classifier; an untracked one can loosen', () => {
  homeConfig({ merge: { policy: 'standard' } })
  commit({ 'docs/guide.md': '# Guide\n', '.claude/review-config.json': JSON.stringify({ merge: { policy: 'always', classifier: 'tierjev' } }) })
  const record = reviewAndClose({ extra: { REVIEW_CONFIG: '', STUB_TIER: answer('low', 0.99, {}) } })
  assert.equal(tierCalls().length, 0, 'the tracked classifier never ran')
  assert.ok(record.tier)
  const loose = script(['--summary'], { REVIEW_CONFIG: '' }); allowed(loose)
  assert.match(loose.stderr, /Ignoring merge\.policy "always" in \.claude\/review-config\.json/)
  assert.match(loose.stderr, /Ignoring merge\.classifier in \.claude\/review-config\.json/)
  assert.match(tierLine(loose.stdout)[0], /Policy standard: /)
  // Stricter than the home config: honored, no warning.
  write({ '.claude/review-config.json': JSON.stringify({ merge: { policy: 'off' } }) })
  const strict = script(['--summary'], { REVIEW_CONFIG: '' }); allowed(strict)
  assert.match(tierLine(strict.stdout)[0], /Policy off: needs a human$/)
  assert.doesNotMatch(strict.stderr, /Ignoring merge/)
  // Without a merge key the tracked file leaves the home policy alone.
  write({ '.claude/review-config.json': JSON.stringify({ pick: 'first' }) })
  assert.match(tierLine(script(['--summary'], { REVIEW_CONFIG: '' }).stdout)[0], /Policy standard: /)
  // An untracked repo config is the operator's own file: it may loosen.
  git('rm', '-q', '--cached', '.claude/review-config.json'); git('commit', '-qm', 'untrack config')
  write({ '.claude/review-config.json': JSON.stringify({ merge: { policy: 'always' } }) })
  reviewAndClose({ extra: { REVIEW_CONFIG: '' } })
  const own = script(['--summary'], { REVIEW_CONFIG: '' }); allowed(own)
  assert.doesNotMatch(own.stderr, /Ignoring merge/)
  assert.match(tierLine(own.stdout)[0], /Policy always: would merge$/)
})

test('6 legacy closes without a tier summarize exactly as before: the only difference is the tier line', () => {
  commit({ 'web/App.tsx': TSX })
  const record = reviewAndClose()
  assert.deepEqual([record.tier, record.tierBy], ['medium', 'rules'])
  for (const key of ['tier', 'tierReasons', 'tierBy', 'stats']) assert.ok(Object.hasOwn(record, key), key)
  const fresh = summary().stdout
  writeFileSync(LOG, records().map((e) => {
    if (e.type !== 'close') return JSON.stringify(e)
    const { tier, tierReasons, tierBy, tierClassifier, stats, ...rest } = e
    return JSON.stringify(rest)
  }).join('\n') + '\n')
  const legacy = summary().stdout
  assert.deepEqual(tierLine(legacy), [])
  assert.equal(legacy, fresh.split('\n').filter((line) => !line.startsWith('Merge tier: ')).join('\n'))
  allowed(gate())
})

test('6 sliced closes summarize the worst tier; a legacy slice among tiered ones counts as HIGH', () => {
  commit({ 'docs/guide.md': '# Guide\n', 'web/App.tsx': TSX })
  closed(reviewed([], { REVIEW_PATHS: 'docs/' }).id)
  closed(reviewed([], { REVIEW_PATHS: 'web/' }).id)
  const [line] = tierLine(summary().stdout)
  assert.match(line, /^Merge tier: MEDIUM \(/)
  const docsClose = records().find((e) => e.type === 'close' && e.tier === 'low')
  writeFileSync(LOG, records().map((e) => {
    if (!(e.type === 'close' && e.review === docsClose.review)) return JSON.stringify(e)
    const { tier, tierReasons, tierBy, stats, ...rest } = e
    return JSON.stringify(rest)
  }).join('\n') + '\n')
  assert.match(tierLine(summary().stdout)[0], /^Merge tier: HIGH \(.*no merge tier.*\)/)
})

test('8 the skills describe the tier and the policy keys; the example config carries the merge block', () => {
  const pack = join(dirname(SCRIPT), '..')
  for (const harness of ['claude', 'codex']) {
    const text = readFileSync(join(pack, 'skills', harness, 'code-review', 'SKILL.md'), 'utf8')
    for (const phrase of ['Merge tier', 'merge.policy', 'merge.classifier', 'merge.threshold', 'merge.alwaysHuman'])
      assert.ok(text.includes(phrase), `${harness}: ${phrase}`)
  }
  const example = JSON.parse(readFileSync(join(pack, 'runtime', 'review-config.example.json'), 'utf8'))
  assert.deepEqual(example.merge, { policy: 'off', classifier: null, threshold: 0.8, alwaysHuman: [] })
})

// Fix round (review 2026-11-05-16-43-13-bb1c0a and the orchestrator's o1).
test('f1 the summary judges every file the tip changes against base: a package.json read only by the fix check, closed at the tip, is HIGH', () => {
  commit({ 'docs/guide.md': '# Guide\n' })
  const first = reviewed()
  closed(first.id)
  commit({ 'package.json': '{"name":"x"}\n', 'docs/more.md': 'more\n' })
  allowed(script(['--fix-check', first.id], { STUB_FINDINGS: JSON.stringify({ findings: [] }) }))
  closed(first.id)
  forgeLowCloses()
  homeConfig({ merge: { policy: 'standard' } })
  const [line] = tierLine(summary().stdout)
  assert.match(line, /^Merge tier: HIGH \(.*always human: package\.json.*\)\. Policy standard: needs a human$/)
})

test('f2 the tier line counts every deferred finding the summary lists, including an earlier close\'s deferred HIGH', () => {
  commit({ 'docs/guide.md': '# Guide\n' })
  const review = reviewed([scored({ file: 'docs/guide.md', quote: '# Guide' })])
  commit({ 'docs/guide.md': '# Guide\nfixed\n' })
  allowed(script(['--fix-check', review.id], { STUB_FINDINGS: JSON.stringify({ findings: [
    scored({ issue: 'guide misleads', file: 'docs/guide.md', line: '2', quote: 'fixed', likelihood: 9, impact: 9 }),
  ] }) }))
  closed(review.id, { f1: { status: 'fixed', response: 'real' }, x1: { status: 'deferred', reason: 'later' } })
  commit({ 'docs/other.md': 'other\n' })
  const fresh = reviewAndClose()
  assert.equal(fresh.tier, 'low', 'the fresh close alone sees nothing deferred')
  homeConfig({ merge: { policy: 'standard' } })
  const text = summary().stdout
  assert.ok(text.includes('x1 HIGH'), text)
  const [line] = tierLine(text)
  assert.match(line, /^Merge tier: HIGH \(.*deferred HIGH: x1.*\)\. Policy standard: needs a human$/)
  assert.doesNotMatch(line, /nothing deferred/)
})

test('f2 a deferred MEDIUM from an earlier close keeps the summary from LOW', () => {
  commit({ 'docs/guide.md': '# Guide\n' })
  const review = reviewed([scored({ file: 'docs/guide.md', quote: '# Guide' })])
  commit({ 'docs/guide.md': '# Guide\nfixed\n' })
  allowed(script(['--fix-check', review.id], { STUB_FINDINGS: JSON.stringify({ findings: [
    scored({ issue: 'guide is thin', file: 'docs/guide.md', line: '2', quote: 'fixed' }),
  ] }) }))
  closed(review.id, { f1: { status: 'fixed', response: 'real' }, x1: { status: 'deferred', reason: 'later' } })
  commit({ 'docs/other.md': 'other\n' })
  assert.equal(reviewAndClose().tier, 'low')
  homeConfig({ merge: { policy: 'standard' } })
  assert.match(tierLine(summary().stdout)[0], /^Merge tier: MEDIUM \(.*deferred: x1.*\)\. Policy standard: needs a human$/)
})

test('f3 a rename is judged by its source and its destination: logic moved under tests/ is not LOW', () => {
  mkdirSync(join(REPO, 'tests')); git('mv', 'src/one.js', 'tests/one.js'); git('commit', '-qm', 'move one')
  const record = reviewAndClose()
  assert.notEqual(record.tier, 'low', JSON.stringify(record.tierReasons))
  assert.equal(record.stats.kinds.logic, 1)
  assert.match(tierLine(summary().stdout)[0], /^Merge tier: MEDIUM /)
})

test('f3 riskPaths and always-human apply to a rename\'s source too', () => {
  git('checkout', '-q', 'main'); commit({ '.github/workflows/ci.yml': 'on: push\n' }); git('checkout', '-q', '-B', 'feat', 'main')
  mkdirSync(join(REPO, 'docs')); git('mv', '.github/workflows/ci.yml', 'docs/ci.md'); git('commit', '-qm', 'move ci')
  const record = reviewAndClose()
  assert.equal(record.tier, 'high')
  assert.ok(record.tierReasons.some((r) => /always human/.test(r) && r.includes('.github/workflows/ci.yml')), JSON.stringify(record.tierReasons))
  assert.match(tierLine(summary().stdout)[0], /^Merge tier: HIGH \(.*always human: .*\.github\/workflows\/ci\.yml/)
})

test('f4 the review records its intent, and the tier classifier reads it at --close', () => {
  homeConfig({ merge: { classifier: 'tierjev' } })
  commit({ 'web/App.tsx': TSX })
  allowed(script(['make the button blue'], { STUB_FINDINGS: JSON.stringify({ findings: [] }) }))
  const review = records().filter((e) => e.type === 'review').at(-1)
  assert.equal(review.intent, 'make the button blue')
  closed(review.id, {}, { extra: { STUB_TIER: answer('medium', 0.9, {}) } })
  assert.equal(JSON.parse(tierCalls()[0].input).state.facts.intent, 'make the button blue')
  // A legacy review record without intent falls back to the intent given at --close.
  commit({ 'web/App.tsx': `${TSX}export const C = 3\n` })
  const legacy = reviewed()
  writeFileSync(LOG, records().map((e) => { if (e.id !== legacy.id) return JSON.stringify(e); const { intent, ...rest } = e; return JSON.stringify(rest) }).join('\n') + '\n')
  const path = join(ROOT, 'statuses.json'); writeFileSync(path, '{}')
  allowed(script(['--close', legacy.id, '--status', path, '--test-cmd', 'true', 'legacy intent'], { STUB_TIER: answer('medium', 0.9, {}) }))
  assert.equal(JSON.parse(tierCalls()[1].input).state.facts.intent, 'legacy intent')
})

test('o1 the classifier is never asked when anything is deferred, even one that would answer low at 0.99', () => {
  homeConfig({ merge: { classifier: 'tierjev' } })
  commit({ 'web/App.tsx': TSX })
  const record = reviewAndClose({ extra: { STUB_TIER: answer('low', 0.99, { low: 0.99, medium: 0.01 }) } },
    [scored({ issue: 'a name is vague', likelihood: 1, impact: 2 })])
  assert.deepEqual([record.tier, record.tierBy], ['medium', 'rules'])
  assert.ok(record.tierReasons.some((r) => /deferred: f1/.test(r)), JSON.stringify(record.tierReasons))
  assert.equal(Object.hasOwn(record, 'tierClassifier'), false)
  assert.deepEqual(tierCalls(), [])
})

// Same class as f1, for file kinds: a file only the fix check read still counts toward LOW and strict.
function fixCheckCovers(files) {
  commit({ 'docs/guide.md': '# Guide\n' })
  const first = reviewed()
  closed(first.id)
  commit({ ...files, 'docs/more.md': 'more\n' })
  allowed(script(['--fix-check', first.id], { STUB_FINDINGS: JSON.stringify({ findings: [] }) }))
  closed(first.id)
}
test('f1k a logic file only the fix check read keeps the summary from LOW', () => {
  fixCheckCovers({ 'src/two.js': 'export const two = 2\n' })
  homeConfig({ merge: { policy: 'standard' } })
  assert.match(tierLine(summary().stdout)[0], /^Merge tier: MEDIUM \(.*logic changed: 1 line\(s\) in 1 file\(s\).*\)\. Policy standard: needs a human$/)
})
test('f1k a static file only the fix check read leaves LOW but fails strict\'s docs-and-tests-only check', () => {
  fixCheckCovers({ 'web/app.css': 'a{}\n' })
  homeConfig({ merge: { policy: 'strict' } })
  assert.match(tierLine(summary().stdout)[0], /^Merge tier: LOW .*Policy strict: needs a human$/)
  homeConfig({ merge: { policy: 'standard' } })
  assert.match(tierLine(summary().stdout)[0], /^Merge tier: LOW .*Policy standard: would merge$/)
})
test('f1k a classifier LOW on a close\'s own logic file stands in the summary', () => {
  homeConfig({ merge: { classifier: 'tierjev' } })
  commit({ 'web/App.tsx': TSX })
  assert.equal(reviewAndClose({ extra: { STUB_TIER: answer('low', 0.9, { low: 0.9, medium: 0.1 }) } }).tier, 'low')
  assert.match(tierLine(summary().stdout)[0], /^Merge tier: LOW /)
})

// Agent merge, PR A: x1 and x2 from #40, and --tier-json, the tip's tier as data.
const tierJson = (extra = {}) => script(['--tier-json'], extra)
const tipTier = (extra = {}) => { const r = tierJson(extra); allowed(r); return JSON.parse(r.stdout) }
// --tier-json carries exactly what the summary's tier line says: tier, reasons, policy and the policy's decision.
function sameAsLine(json, text) {
  const [line] = tierLine(text)
  const m = line.match(/^Merge tier: (LOW|MEDIUM|HIGH) \((.*)\)\. Policy (\w+): (would merge|needs a human)$/)
  assert.ok(m, line)
  assert.equal(json.covered, true)
  assert.equal(json.tier, m[1].toLowerCase())
  assert.equal(json.reasons.join('; '), m[2])
  assert.equal(json.policy, m[3])
  assert.equal(json.merges, m[4] === 'would merge')
  assert.equal(typeof json.docsTestsOnly, 'boolean')
  assert.equal(json.tip, git('rev-parse', 'HEAD'))
  assert.equal(json.logPath, LOG)
}

test('A1 a classifier-LOW file edited after its close is judged again: read by the fix check and closed at the tip, it keeps the summary from LOW', () => {
  homeConfig({ merge: { classifier: 'tierjev' } })
  // docs/guide.md stays as the first close judged it, so that close still covers a file and counts in the summary.
  commit({ 'web/App.tsx': TSX, 'docs/guide.md': '# Guide\n' })
  const first = reviewed()
  assert.equal(closed(first.id, {}, { extra: { STUB_TIER: answer('low', 0.9, { low: 0.9, medium: 0.1 }) } }).tier, 'low')
  commit({ 'web/App.tsx': `${TSX}export const C = 3\n`, 'docs/more.md': 'more\n' })
  allowed(script(['--fix-check', first.id], { STUB_FINDINGS: JSON.stringify({ findings: [] }) }))
  closed(first.id)
  homeConfig({ merge: { classifier: 'tierjev', policy: 'standard' } })
  const text = summary().stdout
  assert.match(tierLine(text)[0], /^Merge tier: MEDIUM \(.*logic changed: 3 line\(s\) in 1 file\(s\).*\)\. Policy standard: needs a human$/)
})

test('A1 a builds/-only commit after a classifier-LOW close keeps LOW, a new builds/ file and an edited one alike', () => {
  homeConfig({ merge: { classifier: 'tierjev', policy: 'standard' } })
  commit({ 'web/App.tsx': TSX, 'builds/x/plan.md': 'plan\n' })
  assert.equal(reviewAndClose({ extra: { STUB_TIER: answer('low', 0.9, { low: 0.9, medium: 0.1 }) } }).tier, 'low')
  commit({ 'builds/x/grade.json': '{}\n', 'builds/x/run.mjs': 'export const r = 1\n', 'builds/x/plan.md': 'plan\nedited\n' })
  const text = summary().stdout
  assert.match(tierLine(text)[0], /^Merge tier: LOW \(.*\)\. Policy standard: would merge$/)
  sameAsLine(tipTier(), text)
})

test('A1 a file whose tip state is the state its close judged stays judged', () => {
  homeConfig({ merge: { classifier: 'tierjev', policy: 'standard' } })
  commit({ 'web/App.tsx': TSX })
  assert.equal(reviewAndClose({ extra: { STUB_TIER: answer('low', 0.9, { low: 0.9, medium: 0.1 }) } }).tier, 'low')
  commit({ 'docs/more.md': 'more\n' })
  closed(reviewed([], { REVIEW_PATHS: 'docs/more.md' }).id)
  assert.match(tierLine(summary().stdout)[0], /^Merge tier: LOW .*Policy standard: would merge$/)
})

test('A3 --tier-json for a single close: the summary line\'s tier and decision, the base, deferred ids and the log path', () => {
  commit({ 'docs/guide.md': '# Guide\n' })
  const record = reviewAndClose()
  for (const policy of ['off', 'strict', 'standard', 'always']) {
    homeConfig({ merge: { policy } })
    const json = tipTier()
    sameAsLine(json, summary().stdout)
    assert.equal(json.policy, policy)
  }
  const json = tipTier()
  assert.equal(json.base, records().find((e) => e.id === record.review).baseSha)
  assert.deepEqual(json.deferred, [])
  assert.equal(json.docsTestsOnly, true)
  assert.equal(tierJson().stdout.trim().split('\n').length, 1, 'one JSON line on stdout')
})

test('A3 --tier-json lists deferred ids and matches a MEDIUM line', () => {
  commit({ 'web/App.tsx': TSX })
  reviewAndClose({}, [scored({ issue: 'a name is vague', likelihood: 1, impact: 2 })]) // a LOW is filed, so deferred
  homeConfig({ merge: { policy: 'always' } })
  const json = tipTier()
  sameAsLine(json, summary().stdout)
  assert.equal(json.tier, 'medium')
  assert.deepEqual(json.deferred, ['f1'])
})

test('A3 --tier-json for sliced closes matches the sliced summary\'s line', () => {
  commit({ 'docs/guide.md': '# Guide\n', 'web/App.tsx': TSX })
  closed(reviewed([], { REVIEW_PATHS: 'docs/' }).id)
  closed(reviewed([], { REVIEW_PATHS: 'web/' }).id)
  homeConfig({ merge: { policy: 'always' } })
  const text = summary().stdout
  assert.match(text, /^Sliced review: 2 slice/m)
  const json = tipTier()
  sameAsLine(json, text)
  assert.equal(json.tier, 'medium')
})

test('A3 --tier-json for content coverage across two closes matches its line', () => {
  commit({ 'docs/guide.md': '# Guide\n' })
  const first = reviewed()
  closed(first.id)
  commit({ 'package.json': '{"name":"x"}\n', 'docs/more.md': 'more\n' })
  closed(reviewed([], { REVIEW_PATHS: 'package.json,docs/more.md' }).id)
  forgeLowCloses()
  homeConfig({ merge: { policy: 'standard' } })
  const text = summary().stdout
  assert.match(text, /^Content coverage: /m)
  const json = tipTier()
  sameAsLine(json, text)
  assert.equal(json.tier, 'high')
})

test('A3 --tier-json for a carried tip (history rewritten to the same tree) matches the carried summary', () => {
  commit({ 'docs/guide.md': '# Guide\n' })
  commit({ 'docs/more.md': 'more\n' })
  reviewAndClose()
  git('reset', '-q', '--soft', 'main'); git('commit', '-qm', 'squashed')
  homeConfig({ merge: { policy: 'standard' } })
  const text = summary().stdout
  assert.match(text, /^Carried: /m)
  sameAsLine(tipTier(), text)
})

test('A3 --tier-json with no tier on any covering close: tier null, merges false, a reason naming the close', () => {
  commit({ 'docs/guide.md': '# Guide\n' })
  const record = reviewAndClose()
  writeFileSync(LOG, records().map((e) => {
    if (e.type !== 'close') return JSON.stringify(e)
    const { tier, tierReasons, tierBy, tierClassifier, stats, ...rest } = e
    return JSON.stringify(rest)
  }).join('\n') + '\n')
  homeConfig({ merge: { policy: 'always' } })
  const json = tipTier()
  assert.deepEqual([json.covered, json.tier, json.merges, json.policy], [true, null, false, 'always'])
  assert.ok(json.reasons.length && json.reasons.every((r) => /no merge tier/.test(r)), JSON.stringify(json.reasons))
  assert.ok(json.reasons.some((r) => r.includes(record.review)), JSON.stringify(json.reasons))
})

test('A3 --tier-json on an uncovered tip exits 3 with covered false and the reason', () => {
  commit({ 'docs/guide.md': '# Guide\n' })
  reviewAndClose()
  commit({ 'web/App.tsx': TSX })
  const r = tierJson()
  assert.equal(r.status, 3, r.out)
  const json = JSON.parse(r.stdout)
  assert.deepEqual(Object.keys(json).sort(), ['covered', 'logPath', 'reason', 'tip'])
  assert.equal(json.covered, false)
  assert.equal(json.tip, git('rev-parse', 'HEAD'))
  assert.match(json.reason, /No complete close covers HEAD/)
  assert.equal(json.logPath, LOG)
})

// Fix round (review 2026-11-05-17-57-16-b13bed).
test('A1f1 from a subdirectory with diff.relative=true, an edited classifier-LOW file is still judged again', () => {
  homeConfig({ merge: { classifier: 'tierjev' } })
  commit({ 'web/App.tsx': TSX, 'docs/guide.md': '# Guide\n' })
  const first = reviewed()
  assert.equal(closed(first.id, {}, { extra: { STUB_TIER: answer('low', 0.9, { low: 0.9, medium: 0.1 }) } }).tier, 'low')
  commit({ 'web/App.tsx': `${TSX}export const C = 3\n`, 'docs/more.md': 'more\n' })
  allowed(script(['--fix-check', first.id], { STUB_FINDINGS: JSON.stringify({ findings: [] }) }))
  closed(first.id)
  homeConfig({ merge: { classifier: 'tierjev', policy: 'standard' } })
  git('config', 'diff.relative', 'true')
  const fromWeb = (args) => {
    const r = spawnSync(process.execPath, [SCRIPT, ...args], { cwd: join(REPO, 'web'), env: env(), encoding: 'utf8', timeout: 60000 })
    assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`)
    return r.stdout
  }
  const text = fromWeb(['--summary'])
  assert.match(tierLine(text)[0], /^Merge tier: MEDIUM \(.*logic changed: 3 line\(s\) in 1 file\(s\).*\)\. Policy standard: needs a human$/)
  const json = JSON.parse(fromWeb(['--tier-json']))
  assert.equal(json.tier, 'medium')
  assert.equal(json.merges, false)
  // Same answer as from the top of the repository.
  assert.equal(tierLine(summary().stdout)[0], tierLine(text)[0])
})

test('A1f1 a deletion its close judged stays judged: absent at the close and the tip, present at the base', () => {
  homeConfig({ merge: { classifier: 'tierjev' } })
  write({ 'docs/guide.md': '# Guide\n' }); git('rm', '-q', 'src/one.js'); git('add', 'docs/guide.md'); git('commit', '-qm', 'drop one')
  assert.equal(reviewAndClose({ extra: { STUB_TIER: answer('low', 0.9, { low: 0.9, medium: 0.1 }) } }).tier, 'low')
  commit({ 'docs/more.md': 'more\n' })
  closed(reviewed([], { REVIEW_PATHS: 'docs/more.md' }).id)
  homeConfig({ merge: { classifier: 'tierjev', policy: 'standard' } })
  assert.match(tierLine(summary().stdout)[0], /^Merge tier: LOW .*Policy standard: would merge$/)
})

test('t1 a merge-tier classifier that never answers is killed with its process group at the timeout; the rules\' MEDIUM stands', () => {
  homeConfig({ merge: { classifier: 'tierjev' } })
  commit({ 'web/App.tsx': TSX })
  const childFile = join(ROOT, 'tier-child.pid')
  rmSync(childFile, { force: true })
  const started = Date.now()
  const record = reviewAndClose({ extra: { STUB_TIER: 'hang', STUB_TIER_CHILD: childFile, REVIEW_TEST_CLASSIFIER_TIMEOUT_MS: '700' } })
  assert.ok(Date.now() - started < 25000, `the close waited ${Date.now() - started} ms`)
  assert.deepEqual([record.tier, record.tierBy], ['medium', 'rules'])
  assert.equal(record.tierClassifier.error, 'timed out after 700 ms')
  const pid = Number(readFileSync(childFile, 'utf8'))
  const alive = (() => { try { process.kill(pid, 0); return true } catch { return false } })()
  assert.equal(alive, false, `the classifier's own child ${pid} was killed with its group`)
})

test('2 a filed protected LOW keeps a docs-only tier at MEDIUM, names it "filed protected", and the summary marks it', () => {
  commit({ 'docs/guide.md': '# Guide\n' })
  const review = reviewed([scored({ issue: 'guide wipes data', file: 'docs/guide.md', quote: '# Guide', likelihood: 1, impact: 7, protected: true, trigger: 'a tag pushed to a branch' })])
  assert.deepEqual([review.findingDetails[0].severity, review.findingDetails[0].filed], ['low', true])
  const record = closed(review.id, {})
  assert.equal(record.tier, 'medium')
  assert.ok(record.tierReasons.includes('filed protected: f1'), JSON.stringify(record.tierReasons))
  assert.ok(!record.tierReasons.some((r) => /deferred protected/.test(r)), JSON.stringify(record.tierReasons))
  const text = summary().stdout
  assert.match(tierLine(text)[0], /^Merge tier: MEDIUM \(.*filed protected: f1.*\)\./)
  assert.ok(text.split('\n').includes('f1 LOW 7/100 (likelihood 1/10 × impact 7/10) docs/guide.md:1 — [protected] guide wipes data; Trigger: a tag pushed to a branch'), text)
  const tip = JSON.parse(script(['--tier-json']).stdout)
  assert.equal(tip.tier, 'medium'); assert.equal(tip.reasons.filter((r) => r === 'filed protected: f1').length, 1, JSON.stringify(tip.reasons))
})

test('the branch lane is available before review, checks kinds and both names of a rename, and only accepts raises', () => {
  git('checkout', '-q', 'main')
  commit({ 'src/legacy_auth.js': 'export const old = 1\n', 'src/comment.js': '// old\nexport const value = 1\n' })
  git('checkout', '-q', 'feat')
  git('merge', '-q', '--ff-only', 'main')
  const lane = (args = [], extra = {}) => {
    const r = script(['--lane-json', ...args], extra)
    allowed(r)
    const result = JSON.parse(r.stdout)
    assert.ok(result.reasons.length)
    return result.lane
  }
  commit({ 'README.md': 'base\nmore\n', 'src/comment.js': '// new\nexport const value = 1\n' })
  assert.equal(lane(), 'low')
  assert.equal(lane(['--lane', 'medium']), 'medium')
  commit({ 'tests/app.test.js': 'test\n' })
  assert.equal(lane(), 'medium')
  git('mv', 'src/legacy_auth.js', 'legacy.md')
  git('commit', '-qm', 'move auth')
  assert.equal(lane([], { REVIEW_PATHS: 'README.md' }), 'high')
  assert.equal(script(['--lane-json', '--lane', 'medium']).status, 64)
  assert.deepEqual(records(), [])
  git('reset', '--hard', 'main')
  commit({ 'docs/account-flow.md': 'rules\n' })
  assert.equal(lane(), 'low')
  homeConfig({ lanePaths: ['**/account-flow.md'], riskPaths: [] })
  assert.equal(lane(), 'high')
  for (const path of ['.github/settings.yml', 'packs/review-gate/runtime/helper.txt', 'packs/product/skills/codex/SKILL.md', 'AGENTS.md']) {
    git('reset', '--hard', 'main')
    commit({ [path]: 'rules\n' })
    assert.equal(lane(), 'high', path)
  }
})

for (const path of ['sub/claude.md', 'docs/Agents.md', 'CLAUDE.local.md', 'AGENTS.override.md',
  '.github/copilot-instructions.md', '.github/instructions/web.instructions.md', '.gemini/styleguide.md',
  '.windsurf/rules/x.md', '.cursor/rules/x.mdc', 'GEMINI.md', 'pkg/skill.md', 'packs/product/guide.md']) {
  test(`the lane is HIGH for agent instructions at ${path}`, () => {
    commit({ [path]: 'rules\n' })
    const result = script(['--lane-json'])
    allowed(result)
    const { lane, reasons } = JSON.parse(result.stdout)
    assert.equal(lane, 'high', result.out)
    assert.ok(reasons.some((reason) => reason.includes(path)), result.out)
  })
}

test('adding AGENTS.override.md after a LOW review closes at HIGH and records that no full suite is configured', () => {
  commit({ 'docs/guide.md': '# Guide\n' })
  const review = reviewed()
  assert.equal(review.lane, 'low')
  commit({ 'AGENTS.override.md': 'rules\n' })
  const record = closed(review.id)
  assert.equal(record.lane, 'high')
  assert.ok(record.laneReasons.some((reason) => reason.includes('AGENTS.override.md')), JSON.stringify(record.laneReasons))
  assert.equal(record.fullSuite, 'not configured')
  assert.deepEqual(record.tests, { cmd: 'true', passed: true })
})

test('the close recomputes the branch lane after a rise to HIGH and records the full suite from the operator setting', () => {
  commit({ 'docs/guide.md': '# Guide\n' })
  const review = reviewed()
  assert.equal(review.lane, 'low')
  commit({ '.github/CI.md': 'ci rules\n' })
  const record = closed(review.id)
  assert.equal(record.lane, 'high')
  assert.equal(record.fullSuite, 'not configured')
  assert.equal(record.status, 'partial', 'lane requirements do not grant coverage')
})

test('a close with a pinned higher review lane preserves it and detects a newly owed security pass', () => {
  commit({ 'docs/guide.md': '# Guide\n' })
  allowed(script(['--lane', 'medium'], { REVIEW_SECURITY: 'required' }))
  const review = records().at(-1)
  assert.equal(review.lane, 'medium')
  assert.equal(closed(review.id).lane, 'medium')
  commit({ 'src/cleanup.js': 'export const cleanup = () => null\n' })
  const refused = close(review.id, {}, { extra: { REVIEW_SECURITY: 'required' } })
  assert.notEqual(refused.status, 0, refused.out)
  assert.match(refused.out, /MEDIUM.*HIGH.*security/is)
})

// fullSuite: the operator's per-repo setting in the home config, keyed by the repo's git common dir. Only "ci" for now.
const repoId = () => realpathSync(join(REPO, '.git'))
const CI_LINE = /^Full suite: left to CI \(.*live watchers.*live containment.*manifest property test.*\.\/verify\.sh.*release.*\)$/m

test('a HIGH-at-first-review close with fullSuite "ci" runs the targeted command and records ci', () => {
  commit({ '.github/CI.md': 'ci rules\n' })
  homeConfig({ fullSuite: { [repoId()]: 'ci' } })
  const review = reviewed()
  assert.equal(review.lane, 'high')
  const record = closed(review.id, {}, { tests: ['--test-cmd', 'echo targeted'] })
  assert.equal(record.lane, 'high')
  assert.equal(record.fullSuite, 'ci')
  assert.deepEqual(record.tests, { cmd: 'echo targeted', passed: true })
  const text = summary().stdout
  assert.match(text, /^Tests: echo targeted$/m)
  assert.match(text, CI_LINE)
  assert.doesNotMatch(text, /^Full suite: not configured$/m)
})

test('a HIGH close with no fullSuite setting records "not configured", never refuses, and the summary says so', () => {
  commit({ '.github/CI.md': 'ci rules\n' })
  homeConfig({ fullSuite: { '/some/other/repo/.git': 'ci' } })
  const review = reviewed()
  assert.equal(review.lane, 'high')
  const record = closed(review.id)
  assert.equal(record.fullSuite, 'not configured')
  const text = summary().stdout
  assert.match(text, /^Tests: true$/m)
  assert.match(text, /^Full suite: not configured$/m)
  assert.doesNotMatch(text, /^Full suite: left to CI/m)
})

test('a fullSuite value other than "ci" counts as not configured', () => {
  commit({ '.github/CI.md': 'ci rules\n' })
  homeConfig({ fullSuite: { [repoId()]: 'npm test' } })
  const record = closed(reviewed().id)
  assert.equal(record.fullSuite, 'not configured')
})

test('a tracked repo config or REVIEW_CONFIG that sets fullSuite is ignored', () => {
  commit({ '.github/CI.md': 'ci rules\n', '.claude/review-config.json': JSON.stringify({ fullSuite: { [repoId()]: 'ci' } }) })
  const fromRepo = closed(reviewed().id)
  assert.equal(fromRepo.fullSuite, 'not configured')
  const envConfig = join(ROOT, 'agent-config.json')
  writeFileSync(envConfig, JSON.stringify({ fullSuite: { [repoId()]: 'ci' } }))
  const fromEnv = closed(reviewed([], { REVIEW_CONFIG: envConfig }).id, {}, { extra: { REVIEW_CONFIG: envConfig } })
  assert.equal(fromEnv.fullSuite, 'not configured')
  assert.match(summary({ REVIEW_CONFIG: envConfig }).stdout, /^Full suite: not configured$/m)
})

test('LOW and MEDIUM closes record no fullSuite and print no full-suite line, but still print the test command', () => {
  commit({ 'docs/guide.md': '# Guide\n' })
  homeConfig({ fullSuite: { [repoId()]: 'ci' } })
  const low = closed(reviewed().id)
  assert.equal(low.lane, 'low')
  assert.equal(Object.hasOwn(low, 'fullSuite'), false)
  commit({ 'src/two.js': 'export const two = 2\n' })
  const medium = closed(reviewed().id, {}, { tests: ['--test-cmd', 'echo medium'] })
  assert.equal(medium.lane, 'medium')
  assert.equal(Object.hasOwn(medium, 'fullSuite'), false)
  const text = summary().stdout
  assert.match(text, /^Tests: echo medium$/m)
  assert.doesNotMatch(text, /^Full suite:/m)
})

test('--full-suite is no longer a flag: the close refuses it as unknown', () => {
  commit({ '.github/CI.md': 'ci rules\n' })
  const review = reviewed()
  const refused = close(review.id, {}, { tests: ['--test-cmd', 'true', '--full-suite'] })
  assert.notEqual(refused.status, 0, refused.out)
  assert.equal(refused.record, null)
  assert.match(refused.out, /unknown flag.*--full-suite|--full-suite.*unknown/i)
})
