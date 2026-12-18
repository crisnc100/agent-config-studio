import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

test('plan headings with qualifiers reach PR facts and a missing review plan only warns', (t) => {
  const home = mkdtempSync(join(tmpdir(), 'plan-test-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const cwd = join(home, 'repo')
  mkdirSync(join(cwd, 'builds/feat'), { recursive: true })
  const run = (cmd, ...args) => {
    const result = spawnSync(cmd, args, { cwd, encoding: 'utf8', env: { HOME: home, PATH: '/usr/bin:/bin', REVIEW_BASE: 'main', GIT_CONFIG_NOSYSTEM: '1' } })
    assert.equal(result.status, 0, result.stderr)
    return result
  }
  const git = (...args) => run('git', '-c', 'user.name=test', '-c', 'user.email=t@test', ...args)
  git('init', '-b', 'main')
  const path = 'builds/feat/plan.md'
  writeFileSync(join(cwd, path), '## Outcome (Frame)\nShow it\n## Decisions (owner)\nD1: blur\n## Not in scope (Bar)\nAnimation\n')
  git('add', '.')
  git('commit', '-m', 'plan')
  git('switch', '-c', 'feat')
  const node = (file, ...args) => run(process.execPath, fileURLToPath(new URL(file, import.meta.url)), ...args)
  const review = '../../review-gate/runtime/review.mjs'
  const warning = node(review)
  assert.match(warning.stdout, /Nothing to review/)
  assert.deepEqual(warning.stderr.split('\n').filter(l => l.includes('--plan')), ['Warning: review without --plan found ' + path])
  assert.doesNotMatch(node(review, '--plan', path, 'Show it').stderr, /without --plan/)
  for (const harness of ['claude', 'codex']) {
    const facts = node(`../skills/${harness}/pr/pr-facts.mjs`, '--base', 'main')
    assert.deepEqual(JSON.parse(facts.stdout).plan, { path, outcome: 'Show it', decisions: 'D1: blur', outOfScope: 'Animation' })
  }
})
