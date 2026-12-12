import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { appendFileSync, chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, beforeEach, test } from 'node:test'
import { fileURLToPath } from 'node:url'

// Sliced reviews (REVIEW_PATHS): the review, its close, the push gate and --summary, against stub CLIs
// in a temporary HOME. The push gate runs through the actual installed pre-push hook.
const SOURCE = join(dirname(fileURLToPath(import.meta.url)), '..', 'runtime')
const ROOT = mkdtempSync(join(tmpdir(), 'review-slices-test-'))
const HOME = join(ROOT, 'home'), REPO = join(ROOT, 'repo'), REMOTE = join(ROOT, 'remote.git')
const SKILL = join(HOME, '.agent-config-studio/review-gate'), SCRIPT = join(SKILL, 'review.mjs')
const LOG = join(HOME, '.agent-config-studio/review-log/review-log.jsonl'), BIN = join(ROOT, 'bin'), CALLS = join(ROOT, 'calls')
mkdirSync(BIN)
const stub = (name, body) => {
  writeFileSync(join(BIN, name), `#!${process.execPath}\n${body}`)
  chmodSync(join(BIN, name), 0o755)
}
stub('model-id', `const a=process.argv.slice(2), ids={sol:'gpt-stub-sol',opus:'claude-stub-opus',grok:'grok-stub'}; console.log(a[0]==='--role' ? JSON.stringify({use:['sol','opus','grok'],ids:['gpt-stub-sol','claude-stub-opus','grok-stub']}) : a[0]==='--flavor' ? JSON.stringify({flavor:{effort:'high'}}) : ids[a[0]] || 'stub-'+a[0])`)
const modelBody = `
const fs = require('node:fs'), path = require('node:path')
const a = process.argv.slice(2)
if (a[0] === 'mcp') { console.log('[]'); process.exit(0) } // codex mcp list: no MCP servers, never recorded
const schema = a.includes('--output-schema') ? fs.readFileSync(a[a.indexOf('--output-schema')+1],'utf8') : a[a.indexOf('--json-schema')+1]
const cli = path.basename(process.argv[1])
const prompt = a.includes('--output-schema') ? a.at(-1) : cli === 'claude' ? fs.readFileSync(0, 'utf8') : a[1]
if (cli === 'claude' && (!a.includes('-p') || (a[a.indexOf('-p')+1] !== undefined && !a[a.indexOf('-p')+1].startsWith('-')) || !prompt)) { console.error('claude stub: expected -p and non-empty stdin'); process.exit(2) }
fs.writeFileSync(path.join(${JSON.stringify(CALLS)}, process.pid+'-'+Date.now()+'.json'), JSON.stringify({prompt}))
const reply = schema.includes('"scores"') ? '{"scores":[]}' : (process.env.STUB_FINDINGS || '{"findings":[]}')
if (a.includes('-o')) fs.writeFileSync(a[a.indexOf('-o')+1], reply)
else console.log(JSON.stringify({structured_output:JSON.parse(reply),structuredOutput:JSON.parse(reply),modelUsage:{'stub-grok':{}}}))
`
for (const name of ['codex', 'claude', 'grok']) stub(name, modelBody)
stub('jev', `require('node:fs').writeFileSync(${JSON.stringify(join(ROOT, 'unexpected-jev'))},'jev');process.exit(99)`)
after(() => {
  const unexpected = existsSync(join(ROOT, 'unexpected-jev'))
  rmSync(ROOT, { recursive: true, force: true })
  assert.equal(unexpected, false, 'no test asks Jev')
})

const env = (extra = {}) => ({ HOME, CODEX_HOME: join(HOME, '.codex'), GROK_HOME: join(HOME, '.grok'), GIT_CONFIG_GLOBAL: join(HOME, 'isolated.gitconfig'),
  GIT_CONFIG_NOSYSTEM: '1', PATH: [BIN, dirname(process.execPath), '/usr/bin', '/bin'].join(':'), TMPDIR: ROOT, REVIEW_BASE: 'main', REVIEW_REVIEWER: 'sol', ...extra })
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
function commit(files, message = `change ${Object.keys(files).join(' ')}`) {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(REPO, path)), { recursive: true })
    writeFileSync(join(REPO, path), text)
  }
  git('add', ...Object.keys(files)); git('commit', '-qm', message)
  return git('rev-parse', 'HEAD')
}
const records = () => existsSync(LOG) ? readFileSync(LOG, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : []
const seed = (...values) => { mkdirSync(dirname(LOG), { recursive: true }); appendFileSync(LOG, values.map(JSON.stringify).join('\n') + '\n') }
const rewrite = (change) => writeFileSync(LOG, records().map((e) => JSON.stringify(change(e) || e)).join('\n') + '\n')
const calls = () => readdirSync(CALLS).map((p) => JSON.parse(readFileSync(join(CALLS, p), 'utf8')))
const allowed = (r) => assert.equal(r.status, 0, r.out)
function blocked(r, pattern) {
  assert.notEqual(r.status, 0, r.out)
  assert.match(r.out, /Run \/code-review/)
  if (pattern) assert.match(r.out, pattern)
}
const push = (refs = ['HEAD:refs/heads/feat']) => run('git', ['push', 'origin', ...refs])
// A real review through the stub reviewer; paths go in REVIEW_PATHS.
function review(paths, extra = {}) {
  const r = script([], { ...(paths !== undefined && { REVIEW_PATHS: paths }), ...extra })
  allowed(r)
  return { ...records().filter((e) => e.type === 'review').at(-1), out: r.out, stdout: r.stdout }
}
function close(id, statuses = {}, extra = {}) {
  const path = join(ROOT, 'statuses.json')
  writeFileSync(path, JSON.stringify(statuses))
  const r = script(['--close', id, '--status', path, '--test-cmd', 'true'], extra)
  return { ...r, record: records().at(-1) }
}
function closed(id, statuses) {
  const r = close(id, statuses)
  allowed(r); assert.equal(r.record.type, 'close'); assert.equal(r.record.status, 'complete', r.out)
  return r.record
}
// "mode blob" of a path at a commit, as ls-tree prints it; null when absent.
const stateAt = (rev, path) => { const [mode, , blob] = git('ls-tree', rev, '--', path).split(/\s+/); return blob ? `${mode} ${blob}` : null }
// A sliced review record logged as the script logs one, for gate cases a real run can't set up: its code manifest read
// every file of the slice whole. A Grade reads no diff, so it has none; manifest: undefined logs one from before manifests.
function slice(paths, extra = {}) {
  const record = { type: 'review', kind: 'review', id: `slice-${records().length}`, head: git('rev-parse', 'HEAD'), repo: 'repo',
    repoId: realpathSync(join(REPO, '.git')), branch: 'feat', baseSha: git('merge-base', 'main', 'HEAD'), paths,
    family: 'fixture', model: 'fixture-only', findingDetails: [], ...extra }
  if (!Object.hasOwn(extra, 'files')) record.files = git('diff', '--name-only', record.baseSha, record.head, '--', ...paths).split('\n').filter(Boolean).sort()
  if (record.kind === 'review' && !Object.hasOwn(extra, 'manifest'))
    record.manifest = { v: 1, role: 'code', base: record.baseSha, head: record.head, unread: [], promptSha256: 'fixture', cap: 120000,
      read: record.files.map((p) => [p, stateAt(record.baseSha, p), stateAt(record.head, p)]) }
  else if (extra.manifest === undefined) delete record.manifest
  seed(record)
  return record
}
const scored = (extra) => ({ issue: 'one is wrong', file: 'src/one.js', line: '1', quote: 'export const one = 2', suggestion: 'fix it',
  likelihood: 5, impact: 5, protected: false, trigger: 'importing one', ...extra })

beforeEach(() => {
  for (const path of [HOME, REPO, REMOTE, CALLS]) rmSync(path, { recursive: true, force: true })
  mkdirSync(SKILL, { recursive: true }); mkdirSync(dirname(LOG), { recursive: true }); mkdirSync(REPO); mkdirSync(CALLS)
  copyFileSync(join(SOURCE, 'review.mjs'), SCRIPT)
  copyFileSync(join(SOURCE, 'context-pass.mjs'), join(SKILL, 'context-pass.mjs'))
  cpSync(join(SOURCE, 'hooks'), join(SKILL, 'hooks'), { recursive: true, verbatimSymlinks: true })
  git('init', '-q', '-b', 'main')
  commit({ 'README.md': 'base\n' })
  commit({ 'src/one.js': 'export const one = 1\n', 'lib/two.js': 'export const two = 1\n', 'docs/three.md': 'three\n' })
  git('checkout', '-qb', 'feat')
  commit({ 'src/one.js': 'export const one = 2\n' })
  commit({ 'lib/two.js': 'export const two = 2\n' })
  commit({ 'docs/three.md': 'three, edited\n' })
  git('init', '--bare', '-q', REMOTE)
  git('remote', 'add', 'origin', REMOTE)
  allowed(run('sh', [join(SKILL, 'hooks/install-hook.sh'), REPO]))
})

test('S1 REVIEW_PATHS limits the review diff to its paths, stores them normalised and sorted, and the banner and report name them', () => {
  const r = review(' src/ , ./lib/two.js\nsrc/,')
  assert.deepEqual(r.paths, ['lib/two.js', 'src/'])
  const [call] = calls()
  assert.match(call.prompt, /Diff \(git diff main\.\.\.HEAD -- lib\/two\.js src\/\):/)
  assert.match(call.prompt, /export const one = 2/); assert.match(call.prompt, /export const two = 2/)
  assert.doesNotMatch(call.prompt, /docs\/three\.md|three, edited/)
  assert.match(call.prompt, /one slice of the branch: it covers only the paths lib\/two\.js, src\//)
  assert.match(r.out, /▶ review · .* · feat vs main · paths lib\/two\.js, src\/ · single pass/)
  assert.match(readFileSync(join(REPO, r.dir, 'code-review.md'), 'utf8'), /\nPaths: lib\/two\.js, src\/ \(one slice/)
  const json = JSON.parse(r.stdout.slice(r.stdout.indexOf('===FINDINGS_JSON===') + 19))
  assert.deepEqual(json.paths, ['lib/two.js', 'src/'])
})
test('S1 config "paths" slices a review too, and REVIEW_PATHS wins over it', () => {
  mkdirSync(join(REPO, '.claude')); writeFileSync(join(REPO, '.claude/review-config.json'), JSON.stringify({ paths: ['docs/', './lib/'] }))
  assert.deepEqual(review().paths, ['docs/', 'lib/'])
  assert.doesNotMatch(calls()[0].prompt, /export const one = 2/)
  assert.deepEqual(review('src/').paths, ['src/'])
})
test('S1 a pathspec list that matches no changed file is refused with a clear message, before any model runs or log line', () => {
  for (const paths of ['missing/, nothing.js', 'README.md']) {
    const r = script([], { REVIEW_PATHS: paths })
    assert.notEqual(r.status, 0, r.out)
    assert.match(r.out, /REVIEW_PATHS \(.*\) matches no file changed between main and HEAD; nothing was reviewed/)
    assert.match(r.out, /git diff --name-only [0-9a-f]{40}\.\.\.HEAD/)
  }
  assert.deepEqual(calls(), []); assert.deepEqual(records(), [])
})
test('S4 an unsliced review stores no paths, and its prompt, banner and report carry no slice', () => {
  const r = review()
  assert.equal(Object.hasOwn(r, 'paths'), false)
  const [call] = calls()
  assert.match(call.prompt, /Diff \(git diff main\.\.\.HEAD\):/)
  assert.doesNotMatch(call.prompt, /one slice/)
  for (const text of ['export const one = 2', 'export const two = 2', 'three, edited']) assert.ok(call.prompt.includes(text), text)
  assert.match(r.out, /· feat vs main · single pass/)
  assert.doesNotMatch(readFileSync(join(REPO, r.dir, 'code-review.md'), 'utf8'), /Paths:/)
})

test('S2 a sliced close ignores post-review changes outside its paths and lists what no pass read inside them as unseen', () => {
  const r = review('src/')
  commit({ 'lib/two.js': 'export const two = 3\n' })
  const outside = closed(r.id)
  assert.deepEqual(outside.unseen, [])
  assert.match(close(r.id).out, /closed \(complete\) at [0-9a-f]{40} for paths src\//)
  commit({ 'src/extra.js': 'export const extra = 1\n' })
  const inside = close(r.id)
  allowed(inside)
  assert.equal(inside.record.status, 'partial'); assert.deepEqual(inside.record.unseen, ['src/extra.js'])
  // The same post-review changes make an unsliced close partial for both files.
  const whole = review(undefined, { REVIEW_PATHS: '' })
  commit({ 'lib/two.js': 'export const two = 4\n', 'src/extra.js': 'export const extra = 2\n' })
  assert.deepEqual(close(whole.id).record.unseen, ['lib/two.js', 'src/extra.js'])
})
test('S2 a sliced review\'s fix check reads only its slice: a test change inside it is read, one outside it is not and needs none', () => {
  const r = review('src/', { STUB_FINDINGS: JSON.stringify({ findings: [scored()] }) })
  assert.deepEqual(r.findingDetails.map((f) => [f.id, f.severity]), [['f1', 'medium']])
  commit({ 'src/one.js': 'export const one = 3\n', 'lib/two.test.js': 'test outside\n', 'src/one.test.js': 'test inside\n' })
  const needs = close(r.id, { f1: { status: 'fixed', response: 'real' } })
  assert.notEqual(needs.status, 0); assert.match(needs.out, /Fixed f1 needs a fix check/)
  rmSync(CALLS, { recursive: true }); mkdirSync(CALLS)
  allowed(script(['--fix-check', r.id]))
  const check = records().at(-1)
  assert.equal(check.kind, 'fix-check'); assert.deepEqual(check.paths, ['src/'])
  assert.deepEqual(check.manifest.read.map(([p]) => p), ['src/one.js', 'src/one.test.js'])
  const [call] = calls()
  assert.match(call.prompt, /test inside/); assert.doesNotMatch(call.prompt, /test outside/)
  assert.match(call.prompt, /-- src\/\)/)
  closed(r.id, { f1: { status: 'fixed', response: 'real' } })
  commit({ 'src/one.test.js': 'test inside, later\n' })
  const later = close(r.id, { f1: { status: 'fixed', response: 'real' } })
  allowed(later); assert.deepEqual(later.record.unseen, ['src/one.test.js'])
})

test('S3 two complete slices with one baseSha and closeHead pass the actual push gate, which runs no model', () => {
  const first = review('src/'), second = review('lib/,docs/')
  closed(first.id); closed(second.id)
  const before = calls().length
  const r = push(); allowed(r)
  assert.match(r.stderr, /Sliced review: 2 slice\(s\) together cover every file changed from [0-9a-f]{40} to [0-9a-f]{40}/)
  assert.equal(calls().length, before)
  assert.equal(git('ls-remote', 'origin', 'refs/heads/feat').split('\t')[0], git('rev-parse', 'HEAD'))
})
test('S3 a missing slice blocks the push and the message names the uncovered files', () => {
  closed(review('src/').id)
  const r = push()
  blocked(r, /No complete close covers tip [0-9a-f]{40}; the closes at [0-9a-f]{40} leave 2 file\(s\) uncovered: docs\/three\.md, lib\/two\.js/)
  assert.equal(git('ls-remote', 'origin'), '')
  const summary = script(['--summary'])
  assert.notEqual(summary.status, 0); assert.match(summary.out, /No complete close covers HEAD; .*uncovered: docs\/three\.md, lib\/two\.js/)
})
test('S3 slices count together only with the same repoId; the branch name does not matter', () => {
  const first = slice(['src/']), second = slice(['docs/', 'lib/'])
  closed(first.id); closed(second.id)
  allowed(push(['HEAD:refs/heads/control']))
  rewrite((e) => e.id === second.id ? { ...e, repoId: '/elsewhere/.git' } : null)
  blocked(push(['HEAD:refs/heads/repoId']), /uncovered: docs\/three\.md, lib\/two\.js —/)
  rewrite((e) => e.id === second.id ? second : null)
  // Coverage is by content: the branch name a slice was logged under does not matter.
  for (const [field, value] of [['branch', 'other']]) {
    rewrite((e) => e.id === second.id ? { ...e, [field]: value } : null)
    allowed(push([`HEAD:refs/heads/${field}`]))
    rewrite((e) => e.id === second.id ? second : null)
  }
  allowed(push(['HEAD:refs/heads/restored']))
})
test('S3 slices count together only at the same closeHead', () => {
  const first = slice(['src/'])
  closed(first.id)
  commit({ 'builds/demo/log.md': 'notes\n' })
  closed(slice(['builds/', 'docs/', 'lib/']).id)
  // Content coverage: the earlier slice still covers src/one.js, whose state is unchanged at the tip.
  const mixed = push(['HEAD:refs/heads/mixed']); allowed(mixed)
  assert.match(mixed.stderr, /Content coverage: 2 record\(s\) together cover every file changed from [0-9a-f]{40} to [0-9a-f]{40}/)
  closed(first.id)
  const same = push(); allowed(same)
  assert.match(same.stderr, /Sliced review: 2 slice\(s\)/)
})
test('S3 the tip may descend from the shared closeHead through builds/ commits only', () => {
  closed(slice(['src/']).id); closed(slice(['docs/', 'lib/']).id)
  commit({ 'builds/demo/log.md': 'documented\n' })
  const r = push(['HEAD:refs/heads/documented']); allowed(r)
  assert.match(r.stderr, /Sliced review: 2 slice\(s\)/)
  commit({ 'lib/two.js': 'export const two = 3\n' })
  blocked(push())
})
test('S3 a Grade grants no coverage: a file a Grade slice names still needs a review\'s manifest to read it', () => {
  commit({ 'auth/login.js': 'export const login = 1\n' })
  closed(slice(['docs/', 'lib/', 'src/']).id)
  const grade = close(slice(['auth/'], { kind: 'grade' }).id)
  allowed(grade); assert.equal(grade.record.status, 'partial')
  blocked(push(), /1 file\(s\) uncovered: auth\/login\.js —/)
  closed(slice(['auth/']).id)
  allowed(push())
})

test('S5 --summary lists every slice covering HEAD with reviewer, paths and counts, then the branch-wide deferred findings', () => {
  const first = review('src/', { STUB_FINDINGS: JSON.stringify({ findings: [scored(), scored({ issue: 'one is a little odd', likelihood: 1 })] }) })
  assert.deepEqual(first.findingDetails.map((f) => [f.id, f.severity, f.filed]), [['f1', 'medium', false], ['f2', 'low', true]])
  const second = review('lib/,docs/')
  commit({ 'src/one.js': 'export const one = 3\n' })
  allowed(script(['--fix-check', first.id]))
  closed(first.id, { f1: { status: 'fixed', response: 'real' } }); closed(second.id)
  const r = script(['--summary']); allowed(r)
  const head = git('rev-parse', 'HEAD')
  const lines = r.stdout.trim().split('\n')
  assert.match(lines[0], /^Sliced review: 2 slice\(s\) together cover every file changed from [0-9a-f]{40} to /)
  const slices = lines.filter((line) => line.startsWith('Slice '))
  assert.deepEqual(slices, ['Slice 1 of 2: docs/, lib/', 'Slice 2 of 2: src/'])
  assert.deepEqual(lines.filter((line) => line.startsWith('Reviewer: ')), ['Reviewer: sol (gpt-stub-sol)', 'Reviewer: sol (gpt-stub-sol)'])
  assert.deepEqual(lines.filter((line) => line.startsWith('Review: ')), [`Review: ${second.id}`, `Review: ${first.id}`])
  assert.deepEqual(lines.filter((line) => line.startsWith('HEAD: ')), [`HEAD: ${head}`, `HEAD: ${head}`])
  assert.deepEqual(lines.filter((line) => line.startsWith('Counts: ')), ['Counts: 0 findings; 0 fixed; 0 rejected', 'Counts: 2 findings; 1 fixed; 0 rejected'])
  assert.equal(lines.filter((line) => line === 'Deferred findings').length, 1)
  assert.deepEqual(lines.slice(lines.indexOf('Deferred findings') + 1), ['f2 LOW 5/100 (likelihood 1/10 × impact 5/10) src/one.js:1 — one is a little odd; Trigger: importing one'])
  const pushed = push(); allowed(pushed)
  assert.ok(pushed.stderr.includes(r.stdout.trim()), pushed.out)
})

test('S6 slices may overlap, and a file is covered when any slice close\'s manifest read it, a partial close\'s included', () => {
  const reviewed = git('rev-parse', 'HEAD')
  commit({ 'docs/four.md': 'added after one slice was reviewed\n' })
  closed(slice(['lib/', 'src/']).id)
  const partial = slice(['docs/', 'lib/'], { head: reviewed })
  assert.equal(close(partial.id).record.status, 'partial')
  // The partial close's manifest still read docs/three.md and lib/two.js at their tip states; only the later file is unseen.
  blocked(push(), /1 file\(s\) uncovered: docs\/four\.md —/)
  closed(slice(['docs/', 'src/']).id)
  const r = push(); allowed(r)
  assert.match(r.stderr, /Sliced review: 3 slice\(s\)/, 'every close at the tip is listed, the partial one too')
})

test('S7 an unsliced diff over DIFF_CAP suggests REVIEW_PATHS and names the largest top-level folders; a sliced one does not', () => {
  const big = Array.from({ length: 3000 }, (_, i) => `export const value${i} = '${'x'.repeat(40)}'`).join('\n')
  commit({ 'src/big.js': `${big}\n`, 'lib/more.js': 'export const more = [\n' + '  1,\n'.repeat(200) + ']\n' })
  const whole = review()
  assert.match(whole.out, /⚠ 1 file\(s\) did not fit in the 120000-char cap and were not inlined: src\/big\.js/)
  assert.match(whole.out, /Slice it instead: review each path group with REVIEW_PATHS=<pathspec>,<pathspec>, close every slice at\n {2}the same HEAD, and make the slices together cover the whole diff/)
  assert.match(whole.out, /Largest top-level folders: src\/ \(3002 changed lines\), lib\/ \(204 changed lines\), docs\/ \(2 changed lines\)\n/)
  const sliced = review('src/')
  assert.match(sliced.out, /⚠ 1 file\(s\) did not fit in the 120000-char cap/)
  assert.doesNotMatch(sliced.out, /Slice it instead|Largest top-level folders/)
})

test('S8 both code-review skills say when and how to slice, and that the slices together must cover the diff', () => {
  for (const harness of ['claude', 'codex']) {
    const path = join(SOURCE, '..', 'skills', harness, 'code-review', 'SKILL.md'), text = readFileSync(path, 'utf8')
    for (const part of ['Big diffs: review in slices', 'REVIEW_PATHS=<pathspec>,<pathspec>', 'close every slice at the same HEAD', 'The slices together must cover every file of the diff'])
      assert.ok(text.includes(part), `${harness}: ${part}`)
  }
})

test('S9 a sliced review records the files it covered, and an attributes edit after the close cannot widen that slice at the gate', () => {
  writeFileSync(join(REPO, '.gitattributes'), 'docs/** reviewed\n')
  git('add', '.gitattributes'); git('commit', '-qm', 'attributes')
  // Magic pathspecs are refused at review time, so log the attack as an old copy would have.
  const docs = slice([':(attr:reviewed)**'])
  assert.deepEqual(docs.files, ['docs/three.md'])
  closed(docs.id)
  blocked(push(), /uncovered: \.gitattributes, lib\/two\.js, src\/one\.js/)
  // Every file now carries the attribute, with no new commit or review.
  writeFileSync(join(REPO, '.git/info/attributes'), '* reviewed\n')
  assert.equal(git('diff', '--name-only', 'main', 'HEAD', '--', ':(attr:reviewed)**').split('\n').length, 4)
  blocked(push(), /uncovered: \.gitattributes, lib\/two\.js, src\/one\.js/)
  assert.equal(git('ls-remote', 'origin'), '')
})
test('S9 a real sliced review logs the sorted files it covered; a sliced record from before manifests covers nothing', () => {
  const r = review('src/,lib/')
  assert.deepEqual(r.files, ['lib/two.js', 'src/one.js'])
  closed(r.id)
  const old = close(slice(['docs/'], { manifest: undefined }).id)
  allowed(old); assert.equal(old.record.status, 'partial')
  blocked(push(), /1 file\(s\) uncovered: docs\/three\.md/)
  closed(slice(['docs/']).id)
  allowed(push())
})
test('S9 pathspec magic in REVIEW_PATHS is refused before any model runs or log line; plain globs still work', () => {
  for (const paths of [':(attr:reviewed)**', 'src/, :(glob)lib/**', ':(icase)SRC/', ':!docs/', ':/src', ':^docs/', ':(exclude)docs/']) {
    const r = script([], { REVIEW_PATHS: paths })
    assert.notEqual(r.status, 0, r.out)
    assert.match(r.out, /REVIEW_PATHS refuses pathspec magic: :/)
  }
  assert.deepEqual(calls(), []); assert.deepEqual(records(), [])
  assert.deepEqual(review('lib/*.js,src/').files, ['lib/two.js', 'src/one.js'])
})
test('S9 a file added after the slices were reviewed blocks the gate, naming it, and is unseen in the close whose paths match it', () => {
  const first = review('src/'), second = review('lib/,docs/')
  commit({ 'extra/new.js': 'export const added = 1\n' })
  closed(first.id); closed(second.id)
  blocked(push(), /1 file\(s\) uncovered: extra\/new\.js —/)
  const summary = script(['--summary'])
  assert.notEqual(summary.status, 0); assert.match(summary.out, /uncovered: extra\/new\.js/)
  // A new file inside a slice's paths makes that slice's close partial instead.
  commit({ 'src/later.js': 'export const later = 1\n' })
  const inside = close(first.id)
  allowed(inside); assert.equal(inside.record.status, 'partial'); assert.deepEqual(inside.record.unseen, ['src/later.js'])
})
