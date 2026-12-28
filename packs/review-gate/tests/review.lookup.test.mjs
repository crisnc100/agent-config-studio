import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

const runtime = join(dirname(fileURLToPath(import.meta.url)), '..', 'runtime')
const home = realpathSync(mkdtempSync(join(tmpdir(), 'review-lookup-')))
after(() => rmSync(home, { recursive: true, force: true }))
const repo = join(home, 'repo'), shallow = join(home, 'shallow')
const log = join(home, '.claude', 'review-log', 'review-log.jsonl')
mkdirSync(dirname(log), { recursive: true })
mkdirSync(join(repo, 'builds'), { recursive: true })
const env = { HOME: home, PATH: [home, dirname(process.execPath), '/usr/bin', '/bin'].join(':'),
  GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(home, 'isolated'), REVIEW_BASE: 'main' }
writeFileSync(join(home, 'git'), `#!/bin/sh
case "$FAIL:$*" in
  skip:*diff-tree*--stdin*) read first; printf '%s\\n' "$first" | /usr/bin/git "$@"; exit $? ;;
esac
case "$FAIL:$1:$2" in
  batch:cat-file:--batch-check*) cat >/dev/null; echo simulated >&2; exit 128 ;;
  walk:rev-list:--parents|merge:merge-base:--is-ancestor) echo simulated >&2; exit 128 ;;
  short:rev-list:--parents) /usr/bin/git "$@" | head -1; exit 0 ;;
  empty:cat-file:--batch-check*) cat >/dev/null; exit 0 ;;
  blob:cat-file:--batch) /usr/bin/git "$@" | head -c 8; exit 0 ;;
esac
exec /usr/bin/git "$@"
`, { mode: 0o755 })
function run(cwd, cmd, args, FAIL = '') {
  return spawnSync(cmd, args, { cwd, env: { ...env, FAIL }, encoding: 'utf8' })
}
function git(...args) {
  const r = run(repo, 'git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args])
  assert.equal(r.status, 0, r.stderr)
  return r.stdout.trim()
}
function commit(name) {
  writeFileSync(join(repo, 'builds', 'note'), name)
  git('add', '.')
  git('commit', '-qm', name)
  return git('rev-parse', 'HEAD')
}
git('init', '-q', '-b', 'main')
mkdirSync(join(repo, 'tests'))
writeFileSync(join(repo, 'tests', 'pin'), 'ø\0\na line pinned by a test\n')
writeFileSync(join(repo, 'README.md'), 'a line pinned by a test\n')
const root = commit('root')
writeFileSync(join(repo, 'README.md'), 'edited\n')
const parent = commit('parent'), tip = commit('tip')
git('clone', '-q', '--depth=2', pathToFileURL(repo).href, shallow)
// Make the older object available without removing the shallow boundary.
writeFileSync(join(shallow, '.git/objects/info/alternates'), join(repo, '.git/objects') + '\n')
const missing = 'a'.repeat(40)
function close(cwd, head, id = head, baseSha = head) {
  const repoId = join(cwd, '.git')
  return [{ type: 'review', kind: 'review', id, head, repoId, baseSha, base: 'main', findingDetails: [], manifest: { read: [], unread: [] } },
    { type: 'close', status: 'complete', review: id, closeHead: head, repoId, statuses: {} }]
}
function lookup(cwd, records, flag = '--tier-json', fail = '') {
  writeFileSync(log, records.map((r) => JSON.stringify(r)).join('\n') + '\n')
  return run(cwd, process.execPath, [join(runtime, 'review.mjs'), flag], fail)
}

test('tip closes precede newer ancestor closes, latest first, skipping absent and unreachable heads', () => {
  const side = git('commit-tree', root + '^{tree}', '-m', 'side')
  const records = [tip, tip, parent, missing, side].flatMap((head, i) => close(repo, head, 'r' + i))
  const r = lookup(repo, records, '--summary')
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /^Review: r1$/m)
  assert.equal(lookup(repo, [...close(repo, missing), ...close(repo, side)]).status, 3)
})

test('a shallow clone agrees with merge-base even with objects beyond the boundary', () => {
  for (const head of [root, parent, tip]) {
    const expected = run(shallow, 'git', ['merge-base', '--is-ancestor', head, tip])
    assert.equal(expected.status, head === root ? 1 : 0, expected.stderr)
    const r = lookup(shallow, close(shallow, head))
    assert.equal(r.status, expected.status ? 3 : 0, r.stderr)
    assert.equal(JSON.parse(r.stdout).covered, !expected.status)
  }
})

test('a rewritten tip carries only an identical tree and a push override never grants a tier', () => {
  const rewrite = git('commit-tree', tip + '^{tree}', '-p', parent, '-m', 'rewrite')
  const r = lookup(repo, close(repo, rewrite, 'carry', parent), '--summary')
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /^Carried: /m)
  const records = [{ type: 'override', action: 'push', tips: [tip], reason: 'fixture', repoId: join(repo, '.git') }]
  assert.equal(lookup(repo, records, '--summary').stdout, 'Push review override: fixture\nUncovered files: none\n')
  assert.equal(lookup(repo, records).status, 3)
})

test('errors and partial successful reads cannot grant coverage', () => {
  for (const fail of ['batch', 'empty', 'walk', 'short', 'merge']) {
    const r = lookup(repo, close(repo, tip, 'r', parent), '--tier-json', fail)
    assert.equal(r.status, 1, fail + r.stderr)
    assert.match(r.stderr, /simulated|Incomplete git/, fail)
    assert.equal(r.stdout, '')
  }
})

test('an oversized walk falls back to merge-base and propagates its errors', () => {
  // Force the real spawnSync buffer error without materializing a huge history in CI.
  const preload = join(home, 'small-buffer.cjs')
  writeFileSync(preload, `
    const child = require('node:child_process')
    const spawn = child.spawnSync
    child.spawnSync = (cmd, args, opts) => spawn(cmd, args,
      require('node:path').basename(cmd) === 'git' && args[0] === 'rev-list' && args[1] === '--parents' ? { ...opts, maxBuffer: 1 } : opts)
    require('node:module').syncBuiltinESMExports()
  `)
  writeFileSync(log, close(repo, parent).map((r) => JSON.stringify(r)).join('\n') + '\n')
  const check = (fail) => run(repo, process.execPath, ['--require', preload, join(runtime, 'review.mjs'), '--tier-json'], fail)
  const r = check()
  assert.equal(r.status, 0, r.stderr)
  assert.equal(JSON.parse(r.stdout).covered, true)
  const broken = check('merge')
  assert.equal(broken.status, 1)
  assert.match(broken.stderr, /simulated/)
})

test('pinned lines survive byte-counted test reads and incomplete blobs refuse the check', () => {
  const code = `import { checkCommitRange } from '${pathToFileURL(join(runtime, 'context-pass.mjs'))}'
    console.log(JSON.stringify(checkCommitRange('${root}', '${parent}', ['README.md'])))`
  const check = (fail) => run(repo, process.execPath, ['--input-type=module', '-e', code], fail)
  const r = check()
  assert.equal(r.status, 0, r.stderr)
  assert.match(JSON.parse(r.stdout).problems[0], /line a test pins/)
  const broken = check('blob')
  assert.equal(broken.status, 1)
  assert.match(broken.stderr, /git cat-file --batch failed/)
})

test('a reverted path still disqualifies a follow-up when diff-tree skips an input', () => {
  commit('builds only')
  const path = join(repo, '\nleading newline')
  writeFileSync(path, 'change')
  commit('added')
  rmSync(path)
  commit('removed')
  for (const fail of ['', 'skip']) {
    const r = lookup(repo, close(repo, tip), '--tier-json', fail)
    assert.equal(r.status, 3, r.stderr)
    assert.equal(JSON.parse(r.stdout).covered, false)
  }
})
