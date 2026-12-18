import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('../tools/loop-report.mjs', import.meta.url))
function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'loop-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const write = (name, data) => {
    const file = join(home, name)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, typeof data === 'string' ? data : data.map(r => JSON.stringify(r)).join('\n'))
    return file
  }
  const run = (...args) => {
    const r = spawnSync(process.execPath, [script, ...args], { env: { HOME: home }, encoding: 'utf8' })
    assert.equal(r.status, 0, r.stderr)
    return args.includes('--json') ? JSON.parse(r.stdout) : r.stdout
  }
  return { home, write, run }
}
const ago = days => new Date(Date.now() - days * 86400000).toISOString()
const ts = ago(1)
const branch = 'feature'

test('joins latest real merge by close tip and groups timed and legacy builds without duplicating totals', t => {
  const { home, write, run } = fixture(t)
  const flags = ['--since', '7d', '--build-log', write('build', [
    { ts, branch }, { ts, branch, goal: 'keep', durationMs: 400 }, { ts, branch, goal: 'keep', durationMs: 50 },
    { ts: ago(8), branch: 'outside' }
  ]), '--review-log', write('review', [
    { type: 'review', kind: 'review', id: 'r', ts, branch, durationMs: 80 },
    { type: 'review', kind: 'fix-check', ts, branch, durationMs: 30 },
    { type: 'review', kind: 'grade', ts, branch, durationMs: 100 },
    { type: 'close', ts, review: 'r', closeHead: 'abc' }
  ]), '--merge-log', write('merge', [
    { ts, tip: 'abc', phase: 'outcome', action: 'merged' },
    { ts: ago(2), tip: 'abc', phase: 'outcome', action: 'refused' },
    { ts, phase: 'intent' }, { ts, phase: 'outcome', dryRun: true, action: 'refused' }
  ]), '--field-reports', join(home, 'reports')]
  write('reports/legacy.json', [{ id: 'legacy', ts, branch, what: 'x' }])
  write('reports/lost.json', [{ id: 'lost', ts, branch, what: 'x', cause: 'dropped-intent', reask: true }])
  assert.deepEqual(run(...flags, '--json').branches, [{
    branch, builds: 3, buildMs: 450, untimedBuilds: 1, goals: { keep: { builds: 2, buildMs: 450, untimedBuilds: 0 } },
    reviews: 1, reviewMs: 110, fixChecks: 1, merge: 'merged', causes: { unknown: 1, 'dropped-intent': 1 }, reasks: 1
  }])
  assert.match(run(...flags), /feature.*3 builds.*450 ms.*1 reviews.*1 fix checks.*110 ms.*merged/)
})

test('counts each owner message once, omits automation and limits examples to five file and line references', t => {
  const { home, write, run } = fixture(t)
  const user = content => ({ type: 'user', timestamp: ts, message: { role: 'user', content } })
  const r = user('put it back')
  const file = write('logs/a/b/session.jsonl', [
    user('I never said that, put it back. Private detail'), user([{ type: 'text', text: 'I didn’t say that' }]),
    ...['did I ever say', 'put it back', 're-add', 'I told you', 'why did you remove', 'not what I asked'].map(user),
    { ...r, isMachineSent: true }, { ...r, isMeta: true }, { ...r, isSidechain: true }, { ...r, timestamp: ago(15) }, { ...r, type: 'assistant' },
    user([{ type: 'tool_result', content: 'put it back' }]), user('<task-notification>put it back'),
    user('[T3 Code: sent this message, not the user.] put it back'), { ...r, isCompactSummary: true }
  ])
  write('logs/a/subagents/other.jsonl', [r])
  write('logs/a/agent-side.jsonl', [r])
  const flags = ['--projects', join(home, 'logs')]
  const { scan } = run(...flags, '--json')
  assert.equal(scan.count, 8)
  assert.equal(scan.examples.length, 5)
  assert.deepEqual(scan.examples[0], { file, line: 1, phrase: 'never said' })
  const text = run(...flags)
  assert.match(text, /8.*Phrase match.*undercounts/)
  assert.ok(text.includes(file + ':1'))
  assert.doesNotMatch(text, /Private detail/)
})

test('check-back is independent of the log window and missing sources count as empty', t => {
  const { write, run } = fixture(t)
  assert.deepEqual(run('--json').branches, [])
  const file = write('instructions.md', [
    '# Changes', '- **Result** added later', '## 2020-02-01 09:05 · missing', '**Problem**: lost',
    '## 2020-02-02 · done', '- **Result**: kept', '## 2020-02-03 · empty', '**Result**: ',
    '## ' + ts.slice(0, 10) + ' · recent'
  ].join('\n'))
  assert.deepEqual(run('--changelog', file, '--since', '1d', '--json').checkBack,
    ['2020-02-01 09:05 · missing', '2020-02-03 · empty'])
})

test('a machine opener excludes the whole transcript even before the window or over the cap', t => {
  const { write, run } = fixture(t)
  const user = content => ({ type: 'user', isSidechain: false, timestamp: ts, message: { role: 'user', content } })
  write('.claude/projects/a/review.jsonl', [
    { type: 'summary' },
    user('Review the branch diff below for CODE CORRECTNESS only — bugs, regressions, broken edge cases, never said'),
    user('put it back')
  ])
  assert.equal(run('--json').scan.count, 0)
  for (const [i, prefix] of [
    'SECURITY REVIEW ONLY. Review the branch diff below for security defects',
    'Another reviewer reported the findings below on this branch',
    'Fix check: review abc was followed by a fix round.',
    'Supply scores only for these findings, keyed by their index.',
    'Judge this dispute against the reviewed snapshot abc',
    'You are the implementer for this task.',
    'Read /tmp/my task/advisor-brief.md, then the READ FIRST files it names.',
    'You are an outside consultant advising the team running this session.',
    'You are an independent investigator.',
    'Read plan.md and context.md in this folder. You are an adversarial reviewer'
  ].entries()) {
    write(`.claude/projects/a/headless-${i}.jsonl`, [
      { ...user([{ type: 'text', text: prefix + ' never said ' + 'x'.repeat(600) }]), timestamp: ago(30) },
      user('I told you')
    ])
  }
  const file = write('.claude/projects/a/owner.jsonl', [user('Did I ever say to remove that?')])
  const { scan } = run('--json')
  assert.equal(scan.count, 1)
  assert.deepEqual(scan.examples, [{ file, line: 1, phrase: 'Did I ever say' }])
})

test('the stated correction limit applies to raw strings and combined text blocks', t => {
  const { write, run } = fixture(t)
  const user = content => ({ type: 'user', timestamp: ts, message: { role: 'user', content } })
  write('.claude/projects/a/limit.jsonl', [
    user('never said'.padEnd(501)),
    user([{ type: 'text', text: 'put it back' }, { type: 'text', text: 'x'.repeat(490) }]),
    user('re-add'.padEnd(500))
  ])
  const { scan } = run('--json')
  assert.equal(scan.count, 1)
  assert.equal(scan.examples[0].line, 3)
  assert.match(scan.note, /500 characters/)
  assert.match(run(), /500 characters/)
})
