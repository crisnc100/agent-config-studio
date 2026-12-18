import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

for (const harness of ['claude', 'codex']) {
  test(`${harness}: the context writer’s bare docs array has the same checks as wrapped rows`, t => {
    const home = mkdtempSync(join(tmpdir(), 'pr-docs-array-'))
    t.after(() => rmSync(home, { recursive: true, force: true }))
    const cwd = join(home, 'repo')
    const path = 'builds/neon-build-refusals/docs-table.json'
    mkdirSync(join(cwd, 'builds/neon-build-refusals'), { recursive: true })
    const run = (cmd, args, expected = 0) => {
      const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', env: { HOME: home, PATH: '/usr/bin:/bin', GIT_CONFIG_NOSYSTEM: '1' } })
      assert.equal(r.status, expected, r.stderr + r.stdout)
      return r.stdout
    }
    const git = (...args) => run('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.org', ...args])
    git('init', '-q', '-b', 'main')
    git('commit', '--allow-empty', '-qm', 'base')
    git('switch', '-c', 'neon-build-refusals')
    writeFileSync(join(cwd, 'build.js'), 'export const allowed = false\n')
    git('add', 'build.js')
    git('commit', '-qm', 'refuse build')
    const helper = fileURLToPath(new URL(`../skills/${harness}/pr/pr-facts.mjs`, import.meta.url))
    const body = join(home, 'body.md')
    writeFileSync(body, '## Deferred findings\nNo review record.\n')
    const rows = [{ behavior: 'Refuse the build', files: ['build.js'], none: 'Internal guard' }]
    for (const doc of [rows, { rows }]) {
      writeFileSync(join(cwd, path), JSON.stringify(doc))
      const facts = JSON.parse(run(process.execPath, [helper, '--base', 'main']))
      assert.deepEqual(facts.docsTable, { path, rows, problems: [], uncovered: [] })
      assert.deepEqual(JSON.parse(run(process.execPath, [helper, '--base', 'main', '--check', body])).problems, [])
    }
    for (const [doc, error] of [
      [{ rows: {} }, /docs-table\.json must be an array or/],
      [null, /docs-table\.json must be an array or/],
      [[null], /docs table row 1: must be/],
      [[], /build\.js changed, but no row covers it/],
    ]) {
      writeFileSync(join(cwd, path), JSON.stringify(doc))
      const check = JSON.parse(run(process.execPath, [helper, '--base', 'main', '--check', body, '--docs-table', path], 1))
      assert.match(check.problems.join('\n'), error)
    }
  })
}
