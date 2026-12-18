import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { ROOT, sandbox } from './fixtures/packs-sandbox.mjs'

test('build and review references ship beside both skill entry points', t => {
  const box = sandbox('loop-references', { clis: ['claude', 'codex'] })
  t.after(() => box.cleanup())
  const install = box.packs(['install', 'build', '--yes', '--with-deps'])
  assert.equal(install.code, 0, install.out)
  for (const [variant, home] of [['claude', join(box.home, '.claude')], ['codex', box.env.CODEX_HOME]]) {
    for (const [pack, skill, files] of [
      ['build', 'build', ['selection.md', 'launch.md', 'gates.md']],
      ['review-gate', 'code-review', ['cli.md', 'merge.md']],
    ]) {
      const folder = join(home, 'skills', skill)
      const entry = readFileSync(join(folder, 'SKILL.md'), 'utf8')
      for (const file of files) {
        assert.ok(entry.includes('read `' + file + '`'), variant + '/' + file)
        assert.equal(readFileSync(join(folder, file), 'utf8'), readFileSync(join(ROOT, 'packs', pack, 'skills', variant, skill, file), 'utf8'))
      }
    }
  }
})

test('the Claude builder guard ends before the orchestrator records the outcome', () => {
  const launch = readFileSync(join(ROOT, 'packs/build/skills/codex/build/launch.md'), 'utf8')
  const section = launch.split('**Claude CLI builder.**')[1].split('**Antigravity builder.**')[0]
  const commands = Array.from(section.matchAll(/^```bash\n([\s\S]*?)\n```$/gm), m => m[1]).join('\n')
  const stubs = `
    claude() { echo "builder $ACS_BUILDER"; return "$RESULT"; }
    ask-model() { echo "record \${ACS_BUILDER-unset} $1 \${!#}"; }
    HEAD_BEFORE=1234567
    BUILDER=test BUILDER_ID=fixture EFFORT=medium BRIEF_FILE=/dev/null
  `
  for (const [status, outcome] of [[0, 'completed'], [4, 'failed'], [130, 'interrupted']]) {
    const result = spawnSync('/bin/bash', ['-euc', stubs + commands], {
      cwd: ROOT, env: { PATH: '/usr/bin:/bin', RESULT: String(status) }, encoding: 'utf8',
    })
    assert.equal(result.status, status, result.stderr)
    assert.equal(result.stdout, `builder 1\nrecord unset --record-build ${outcome}\n`)
  }
})
