import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('../runtime/review.mjs', import.meta.url))
const cwd = mkdtempSync(join(tmpdir(), 'review-lanes-'))
after(() => rmSync(cwd, { recursive: true, force: true }))
const env = { HOME: cwd, PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1', REVIEW_BASE: 'main' }
const run = (cmd, ...args) => execFileSync(cmd, args, { cwd, env, encoding: 'utf8' })
const git = (...args) => run('git', '-c', 'user.name=t', '-c', 'user.email=t@t', ...args)
git('init', '-qb', 'main')
git('commit', '--allow-empty', '-qm', 'base')
git('checkout', '-qb', 'feature')
mkdirSync(join(cwd, '.claude'))
writeFileSync(join(cwd, '.claude/review-config.json'), JSON.stringify({
  riskPaths: ['sensitive/**'], merge: { alwaysHuman: ['legal/**'] },
  lanePaths: ['apps/**', 'tools/*', 'internal', '**/policy.md', 'apps/required.test.js'],
}))

for (const [lane, paths] of Object.entries({
  low: ['cleanup-utils.css', 'apps/a/guide.md', 'apps/logo.svg', 'internal/help.txt', 'tools/style.css'],
  medium: ['delete-button.tsx', 'src/author.js', 'apps/a/authentication.test.ts', 'apps/tests/login.js'],
  high: ['src/auth/index.js', 'src/payments.ts', 'billing/client.js', 'db/migrations/add.sql', 'cleanup.js',
    'apps/a/run.ts', 'internal/run.js', 'apps/required.test.js', 'docs/policy.md', 'sensitive/help.md',
    'legal/a.test.ts', '.github/icon.svg', 'packs/review-gate/runtime/helper.txt', 'apps/AGENTS.md'],
})) for (const path of paths) test(`${path} is ${lane}`, () => {
  git('reset', '-q', '--hard', 'main')
  mkdirSync(dirname(join(cwd, path)), { recursive: true })
  writeFileSync(join(cwd, path), 'content\n')
  git('add', '--', path)
  git('commit', '-qm', 'change')
  const result = JSON.parse(run(process.execPath, script, '--lane-json'))
  assert.equal(result.lane, lane, JSON.stringify(result))
})
