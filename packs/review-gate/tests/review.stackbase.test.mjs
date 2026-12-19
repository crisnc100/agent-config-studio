import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, beforeEach, test } from 'node:test'
import { fileURLToPath } from 'node:url'

// The slice a close or refusal suggests must run as printed. A slice measures from its REVIEW_BASE's merge base with
// HEAD; a review based on a non-default branch keeps its recorded baseSha as the coverage base. Once that base branch
// moves (main merged into it, then it into the feature branch), the two differ, so the printed slice names the coverage
// base. A default-branch review prints the slice without REVIEW_BASE, as it always has.
const SOURCE = join(dirname(fileURLToPath(import.meta.url)), '..', 'runtime')
const ROOT = mkdtempSync(join(tmpdir(), 'review-stackbase-test-'))
const HOME = join(ROOT, 'home'), REPO = join(ROOT, 'repo'), REMOTE = join(ROOT, 'remote.git')
const SKILL = join(HOME, '.agent-config-studio/review-gate'), SCRIPT = join(SKILL, 'review.mjs')
const LOG = join(HOME, '.agent-config-studio/review-log/review-log.jsonl'), BIN = join(ROOT, 'bin')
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
if (cli === 'claude') fs.readFileSync(0, 'utf8')
const reply = schema.includes('"scores"') ? '{"scores":[]}' : '{"findings":[]}'
if (a.includes('-o')) fs.writeFileSync(a[a.indexOf('-o')+1], reply)
else console.log(JSON.stringify({structured_output:JSON.parse(reply),structuredOutput:JSON.parse(reply),modelUsage:{'stub-grok':{}}}))
`
for (const name of ['codex', 'claude', 'grok']) stub(name, modelBody)
stub('jev', 'process.exit(1)')
after(() => rmSync(ROOT, { recursive: true, force: true }))

function env(extra = {}) {
  const all = { HOME, CODEX_HOME: join(HOME, '.codex'), GROK_HOME: join(HOME, '.grok'), GIT_CONFIG_GLOBAL: join(HOME, 'isolated.gitconfig'),
    GIT_CONFIG_NOSYSTEM: '1', PATH: [BIN, dirname(process.execPath), '/usr/bin', '/bin'].join(':'), TMPDIR: ROOT, REVIEW_BASE: 'main', REVIEW_REVIEWER: 'sol', ...extra }
  for (const key of Object.keys(all)) if (all[key] == null) delete all[key]
  return all
}
function run(command, args, extra = {}) {
  const r = spawnSync(command, args, { cwd: REPO, env: env(extra), encoding: 'utf8', timeout: 60000, maxBuffer: 64 * 1024 * 1024 })
  return { ...r, out: `${r.stdout || ''}\n${r.stderr || ''}` }
}
const script = (args, extra = {}) => run(process.execPath, [SCRIPT, ...args], extra)
function git(...args) {
  const r = run('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args])
  assert.equal(r.status, 0, r.out)
  return r.stdout.trim()
}
function commit(files) {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(REPO, path)), { recursive: true })
    writeFileSync(join(REPO, path), text)
    git('add', path)
  }
  git('commit', '-qm', `change ${Object.keys(files).join(' ')}`)
  return git('rev-parse', 'HEAD')
}
const records = () => existsSync(LOG) ? readFileSync(LOG, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : []
const allowed = (r) => assert.equal(r.status, 0, r.out)
function review(extra = {}) {
  allowed(script([], extra))
  return records().filter((e) => e.type === 'review' && e.kind === 'review').at(-1)
}
function close(id, extra = {}) {
  const path = join(ROOT, 'statuses.json')
  writeFileSync(path, '{}')
  const r = script(['--close', id, '--status', path, '--test-cmd', 'true'], extra)
  allowed(r)
  return { ...r, record: records().at(-1) }
}
// The env a printed suggestion names, parsed from its `(KEY=value KEY=value)` group.
function suggested(out) {
  const m = out.match(/\(((?:REVIEW_BASE=\S+ )?REVIEW_PATHS=[^)\s]+)\)/)
  assert.ok(m, out)
  return Object.fromEntries(m[1].split(' ').map((pair) => pair.split(/=(.*)/s).slice(0, 2)))
}

beforeEach(() => {
  for (const path of [HOME, REPO, REMOTE]) rmSync(path, { recursive: true, force: true })
  mkdirSync(SKILL, { recursive: true }); mkdirSync(dirname(LOG), { recursive: true }); mkdirSync(REPO)
  copyFileSync(join(SOURCE, 'review.mjs'), SCRIPT)
  copyFileSync(join(SOURCE, 'context-pass.mjs'), join(SKILL, 'context-pass.mjs'))
  cpSync(join(SOURCE, 'hooks'), join(SKILL, 'hooks'), { recursive: true, verbatimSymlinks: true })
  git('init', '-q', '-b', 'main')
  commit({ 'README.md': 'base\n', 'src/one.js': 'export const one = 1\n', 'lib/two.js': 'export const two = 1\n', 'docs/three.md': 'three\n' })
  git('init', '--bare', '-q', REMOTE)
  git('remote', 'add', 'origin', REMOTE)
  git('push', '-q', '--no-verify', 'origin', 'main')
  git('fetch', '-q', 'origin')
  git('symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main')
  allowed(run('sh', [join(SKILL, 'hooks/install-hook.sh'), REPO]))
})
// The gate runs with REVIEW_BASE unset.
const push = () => run('git', ['push', 'origin', 'HEAD:refs/heads/feat'], { REVIEW_BASE: null })

test('SB1 a review stacked on a base branch that later merged main prints a slice with the coverage base, and that slice covers the tip', () => {
  git('checkout', '-qb', 'stack')
  commit({ 'stack.js': 'export const stack = 1\n' })
  git('push', '-q', '--no-verify', 'origin', 'stack')
  git('checkout', '-qb', 'feat')
  commit({ 'src/one.js': 'export const one = 2\n', 'docs/three.md': 'three, edited\n' })
  const STACKED = { REVIEW_BASE: 'origin/stack' }
  const r = review(STACKED)
  assert.equal(close(r.id, STACKED).record.status, 'complete')
  // main moves, the base branch merges it, and the feature branch merges the base branch.
  git('checkout', '-q', 'main')
  commit({ 'lib/two.js': 'export const two = 2\n' })
  git('push', '-q', '--no-verify', 'origin', 'main')
  git('checkout', '-q', 'stack')
  git('merge', '--no-edit', '-q', 'main')
  git('push', '-q', '--no-verify', 'origin', 'stack')
  git('checkout', '-q', 'feat')
  git('fetch', '-q', 'origin')
  git('merge', '--no-edit', '-q', 'origin/stack')

  const partial = close(r.id, STACKED)
  assert.equal(partial.record.status, 'partial'); assert.deepEqual(partial.record.unseen, ['lib/two.js'])
  const slice = suggested(partial.out)
  assert.deepEqual(slice, { REVIEW_BASE: r.baseSha, REVIEW_PATHS: 'lib/two.js' })
  const summary = script(['--summary'], STACKED)
  assert.notEqual(summary.status, 0, summary.out)
  assert.deepEqual(suggested(summary.out), slice)
  const refused = push()
  assert.notEqual(refused.status, 0, refused.out)
  assert.deepEqual(suggested(refused.out), slice)
  // The current base alone measures from the moved base branch, where lib/two.js has no change: the slice is refused.
  const old = script([], { ...STACKED, REVIEW_PATHS: slice.REVIEW_PATHS })
  assert.notEqual(old.status, 0, old.out)
  assert.match(old.out, /matches no file changed between origin\/stack and HEAD/)
  // Exactly as printed, it reviews lib/two.js and its close at the tip covers it.
  const sliced = review(slice)
  assert.deepEqual(sliced.files, ['lib/two.js'])
  assert.equal(close(sliced.id, slice).record.status, 'complete')
  allowed(script(['--summary'], STACKED))
  // The merge check compares baseRef with the PR's base branch: it stays the stacked branch, not the slice's sha.
  const tier = script(['--tier-json'], STACKED)
  allowed(tier)
  const json = JSON.parse(tier.stdout.trim().split('\n').at(-1))
  assert.equal(json.covered, true); assert.equal(json.baseRef, 'origin/stack')
  allowed(push())
})

test('SB2 a default-branch review left partially unseen prints the slice without REVIEW_BASE, and that slice covers the tip', () => {
  git('checkout', '-qb', 'feat')
  commit({ 'src/one.js': 'export const one = 2\n' })
  const r = review()
  assert.equal(close(r.id).record.status, 'complete')
  commit({ 'lib/two.js': 'export const two = 2\n' })
  const partial = close(r.id)
  assert.equal(partial.record.status, 'partial'); assert.deepEqual(partial.record.unseen, ['lib/two.js'])
  assert.match(partial.out, /^Unseen: lib\/two\.js — no pass of this review read its current change\. Review exactly that file at the tip \(REVIEW_PATHS=lib\/two\.js\) and close that slice\.$/m)
  const summary = script(['--summary'])
  assert.notEqual(summary.status, 0, summary.out)
  assert.doesNotMatch(`${partial.out}${summary.out}`, /REVIEW_BASE=/)
  assert.deepEqual(suggested(summary.out), { REVIEW_PATHS: 'lib/two.js' })
  const sliced = review({ REVIEW_PATHS: 'lib/two.js' })
  assert.equal(close(sliced.id).record.status, 'complete')
  allowed(script(['--summary']))
})

test('SB3 a slice reviewed from a commit on the feature branch keeps its sha as baseRef beside a review based on main, so the merge check refuses', () => {
  git('checkout', '-qb', 'feat')
  commit({ 'src/one.js': 'export const one = 2\n' })
  const r = review()
  assert.equal(close(r.id).record.status, 'complete')
  const mid = commit({ 'lib/two.js': 'export const two = 2\n' })
  commit({ 'docs/three.md': 'three, edited\n' })
  // The original review closed again at the tip leaves lib/two.js unseen; a slice measured from `mid` never reads it.
  assert.deepEqual(close(r.id).record.unseen, ['docs/three.md', 'lib/two.js'])
  const fromMid = { REVIEW_BASE: mid, REVIEW_PATHS: 'docs/three.md' }
  const sliced = review(fromMid)
  assert.equal(sliced.baseSha, mid)
  assert.equal(close(sliced.id, fromMid).record.status, 'complete')
  const tier = script(['--tier-json'])
  allowed(tier)
  const json = JSON.parse(tier.stdout.trim().split('\n').at(-1))
  assert.equal(json.covered, true); assert.equal(json.base, mid)
  assert.equal(json.baseRef, mid)
})
