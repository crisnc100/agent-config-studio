import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { appendFileSync, chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, beforeEach, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const SOURCE = join(dirname(fileURLToPath(import.meta.url)), '..', 'runtime')
const ROOT = mkdtempSync(join(tmpdir(), 'review-gate-test-'))
const HOME = join(ROOT, 'home'), REPO = join(ROOT, 'repo'), REMOTE = join(ROOT, 'remote.git')
const SKILL = join(HOME, '.agent-config-studio/review-gate'), SCRIPT = join(SKILL, 'review.mjs')
const LOG = join(HOME, '.agent-config-studio/review-log/review-log.jsonl'), BIN = join(ROOT, 'bin')
const ZERO = '0'.repeat(40)
mkdirSync(BIN)
for (const name of ['model-id', 'codex', 'claude', 'grok', 'jev']) {
  const path = join(BIN, name)
  writeFileSync(path, `#!${process.execPath}\nrequire('node:fs').writeFileSync(${JSON.stringify(join(ROOT, 'unexpected-model'))},process.argv.join(' '));process.exit(99)\n`)
  chmodSync(path, 0o755)
}
const env = (extra = {}) => ({ HOME, CODEX_HOME: join(HOME, '.codex'), GROK_HOME: join(HOME, '.grok'), GIT_CONFIG_GLOBAL: join(HOME, 'isolated.gitconfig'), PATH: [BIN, dirname(process.execPath), '/usr/bin', '/bin'].join(':'), TMPDIR: ROOT, GIT_CONFIG_NOSYSTEM: '1', ...extra })
function run(command, args, extra = {}, options = {}) {
  const r = spawnSync(command, args, { cwd: REPO, env: env(extra), encoding: 'utf8', timeout: 30000, ...options })
  return { ...r, out: `${r.stdout || ''}\n${r.stderr || ''}` }
}
function git(...args) {
  const r = run('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args])
  assert.equal(r.status, 0, r.out)
  return r.stdout.trim()
}
function commit(path, content) {
  mkdirSync(dirname(join(REPO, path)), { recursive: true })
  writeFileSync(join(REPO, path), content)
  git('add', path); git('commit', '-qm', `change ${path}`)
  return git('rev-parse', 'HEAD')
}
const records = () => existsSync(LOG) ? readFileSync(LOG, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : []
const seed = (...values) => appendFileSync(LOG, values.map(JSON.stringify).join('\n') + '\n')
// "mode blob" by path at a commit, as git ls-tree prints it.
function states(rev) {
  const map = new Map()
  for (const entry of git('ls-tree', '-r', '-z', '--full-tree', rev).split('\0').filter(Boolean)) {
    const tab = entry.indexOf('\t'), [mode, , object] = entry.slice(0, tab).split(' ')
    map.set(entry.slice(tab + 1), `${mode} ${object}`)
  }
  return map
}
// What a review of base..head reads when every changed file fits: each one's [path, base state, head state].
function manifestOf(base, head) {
  const before = states(base), after = states(head)
  const read = git('diff', '--name-only', '-z', '--no-renames', base, head).split('\0').filter(Boolean).sort()
    .map((p) => [p, before.get(p) ?? null, after.get(p) ?? null])
  return { v: 1, role: 'code', base, head, read, unread: [], promptSha256: 'fixture', cap: 120000 }
}
function review(kind = 'review', details = [], paths = null) {
  const head = git('rev-parse', 'HEAD'), baseSha = git('merge-base', 'main', 'HEAD')
  const record = { type: 'review', kind, id: `fixture-${records().length}`, head, repo: 'repo', base: 'main', baseSha,
    repoId: realpathSync(join(REPO, '.git')), branch: 'feat', family: 'fixture', model: 'fixture-only', findingDetails: details,
    ...(kind === 'review' && { manifest: manifestOf(baseSha, head) }) }
  if (paths) {
    record.paths = paths
    record.manifest.read = record.manifest.read.filter(([path]) => paths.includes(path))
    record.files = record.manifest.read.map(([path]) => path)
  }
  seed(record)
  return record
}
function close(record = review()) {
  const path = join(ROOT, 'statuses.json')
  writeFileSync(path, '{}')
  const r = run(process.execPath, [SCRIPT, '--close', record.id, '--status', path, '--test-cmd', 'true'], { REVIEW_BASE: 'main' })
  assert.equal(r.status, 0, r.out)
  assert.equal(records().at(-1).status, 'complete')
  return records().at(-1)
}
function push(args = ['HEAD:refs/heads/feat'], extra = {}, pty = false) {
  return pty
    ? run('/usr/bin/script', ['-q', '/dev/null', 'git', 'push', 'origin', ...args], extra, { stdio: ['ignore', 'pipe', 'pipe'] })
    : run('git', ['push', 'origin', ...args], extra)
}
function blocked(result, pattern = /Run \/code-review/) {
  assert.notEqual(result.status, 0, result.out)
  assert.match(result.out, pattern)
  assert.doesNotMatch(result.out, /REVIEW_GATE_OVERRIDE|override/i)
}
const allowed = (result) => assert.equal(result.status, 0, result.out)
beforeEach(() => {
  for (const path of [HOME, REPO, REMOTE]) rmSync(path, { recursive: true, force: true })
  mkdirSync(SKILL, { recursive: true }); mkdirSync(dirname(LOG), { recursive: true }); mkdirSync(REPO)
  copyFileSync(join(SOURCE, 'review.mjs'), SCRIPT)
  copyFileSync(join(SOURCE, 'context-pass.mjs'), join(SKILL, 'context-pass.mjs'))
  cpSync(join(SOURCE, 'hooks'), join(SKILL, 'hooks'), { recursive: true, verbatimSymlinks: true })
  git('init', '-q', '-b', 'main')
  commit('a.js', 'export const a = 1\n')
  git('checkout', '-qb', 'feat')
  commit('a.js', 'export const a = 2\n')
  git('init', '--bare', '-q', REMOTE)
  git('remote', 'add', 'origin', REMOTE)
  const installed = run('sh', [join(SKILL, 'hooks/install-hook.sh'), REPO])
  allowed(installed)
  assert.match(installed.out, /Installed .*\/\.git\/hooks\/pre-push/)
})
after(() => {
  const unexpected = existsSync(join(ROOT, 'unexpected-model'))
  rmSync(ROOT, { recursive: true, force: true })
  assert.equal(unexpected, false, 'gate must never invoke a model or registry')
})

test('3.1/3.4 actual hook blocks a missing log, naming the full tip and first commits', () => {
  const r = push()
  blocked(r, /No review log/)
  assert.match(r.out, new RegExp(git('rev-parse', 'HEAD')))
  assert.match(r.out, /First commits without a complete close/)
  assert.match(r.out, /change a.js/)
})
test('3.1 actual hook blocks a log with no review', () => { seed({ type: 'outcome' }); blocked(push()) })
test('3.1 actual hook blocks an open review with findings', () => { review('review', [{ id: 'f1', severity: 'high' }]); blocked(push()) })
test('3.1 actual hook blocks a clean review without a close', () => { review(); blocked(push()) })
test('3.1 actual hook blocks partial closes', () => {
  const r = review()
  seed({ type: 'close', review: r.id, closeHead: r.head, status: 'partial', statuses: {} })
  blocked(push())
})
test('3.1 actual hook permits a complete close and prints exactly the summary to stderr', () => {
  close()
  const summary = run(process.execPath, [SCRIPT, '--summary'], { REVIEW_BASE: 'main' })
  allowed(summary)
  const r = push(); allowed(r)
  assert.ok(r.stderr.includes(summary.stdout.trim()), r.out)
  assert.doesNotMatch(r.stdout, /Reviewer:/)
  assert.doesNotMatch(r.out, /Could not resolve origin\/HEAD/)
})
test('3.1 build-only descendants are covered and share summary content', () => {
  close(); commit('builds/demo/log.md', 'documented\n')
  const r = push(); allowed(r)
  const summary = run(process.execPath, [SCRIPT, '--summary'], { REVIEW_BASE: 'main' })
  allowed(summary); assert.ok(r.stderr.includes(summary.stdout.trim()), r.out)
})
const summary = () => run(process.execPath, [SCRIPT, '--summary'], { REVIEW_BASE: 'main' })
const tier = () => run(process.execPath, [SCRIPT, '--tier-json'], { REVIEW_BASE: 'main' })
function assertTextFollowup(path) {
  const shown = summary(), pushed = push(), json = tier()
  allowed(shown); allowed(pushed); allowed(json)
  assert.ok(shown.stdout.includes(`Text-only since the close, not reviewed: ${path}\n`), shown.out)
  assert.ok(pushed.stderr.includes(shown.stdout.trim()), pushed.out)
  assert.equal(JSON.parse(json.stdout).covered, true)
}

test('a docs-only follow-up uses the reviewed state of the doc at the close', () => {
  commit('guide.md', 'Initial reader instructions\n')
  close()
  commit('guide.md', 'Updated reader instructions\n')
  assertTextFollowup('guide.md')
})

for (const legacy of [false, true]) {
  test(`a docs follow-up needs a human under standard policy${legacy ? ' even when the close predates tiers' : ''}`, () => {
    git('reset', '--hard', 'main')
    writeFileSync(join(SKILL, 'config.json'), JSON.stringify({ merge: { policy: 'standard' } }))
    commit('guide.md', 'Initial reader instructions\n')
    const closed = close()
    assert.equal(closed.tier, 'low')
    if (legacy) {
      const log = records()
      delete log.at(-1).tier
      delete log.at(-1).tierReasons
      writeFileSync(LOG, log.map(JSON.stringify).join('\n') + '\n')
    }
    commit('guide.md', 'Updated reader instructions\n')

    const json = tier(), shown = summary()
    allowed(json); allowed(shown)
    const data = JSON.parse(json.stdout)
    assert.equal(data.covered, true)
    assert.equal(data.policy, 'standard')
    assert.equal(data.tier, 'high')
    assert.equal(data.merges, false)
    assert.ok(data.reasons.includes('text-only since the close, not reviewed: guide.md'), json.out)
    assert.ok(shown.stdout.includes(`Merge tier: HIGH (${data.reasons.join('; ')}). Policy standard: needs a human`), shown.out)
  })
}

test('a partial re-close keeps the previous coverage decision for both text-only and code follow-ups', () => {
  commit('docs/nested/guide.md', 'Initial reader instructions\n')
  const reviewRecord = review()
  close(reviewRecord)
  const reopen = (unseen) => {
    const head = git('rev-parse', 'HEAD')
    allowed(run(process.execPath, [SCRIPT, '--close', reviewRecord.id, '--status', join(ROOT, 'statuses.json'), '--test-cmd', 'true'], { REVIEW_BASE: 'main' }))
    const latest = records().at(-1)
    assert.equal(latest.status, 'partial')
    assert.equal(latest.closeHead, head)
    assert.deepEqual(latest.unseen, unseen)
  }

  commit('docs/nested/guide.md', 'Updated reader instructions\n')
  allowed(push(['HEAD:refs/heads/before-reclose']))
  reopen(['docs/nested/guide.md'])
  assertTextFollowup('docs/nested/guide.md')

  commit('a.js', 'export const a = 3\n')
  blocked(push())
  reopen(['a.js', 'docs/nested/guide.md'])
  blocked(push())
  assert.equal(JSON.parse(tier().stdout).covered, false)
})

for (const partial of [false, true]) {
  for (const textOnly of [false, true]) {
    test(`a ${textOnly ? 'doc' : 'code'} follow-up keeps its coverage decision after a complete slice${partial ? ' and a partial re-close' : ''}`, () => {
      const path = textOnly ? 'guide.md' : 'other.js'
      commit(path, textOnly ? 'Initial reader instructions\n' : 'export const other = 1\n')
      const original = review()
      close(original)
      commit(path, textOnly ? 'Updated reader instructions\n' : 'export const other = 2\n')
      const initialPush = push(['HEAD:refs/heads/before-slice'])
      if (textOnly) allowed(initialPush)
      else blocked(initialPush)

      const slice = close(review('review', [], ['a.js']))
      assert.equal(slice.closeHead, git('rev-parse', 'HEAD'))
      if (partial) {
        allowed(run(process.execPath, [SCRIPT, '--close', original.id, '--status', join(ROOT, 'statuses.json'), '--test-cmd', 'true'], { REVIEW_BASE: 'main' }))
        const latest = records().at(-1)
        assert.equal(latest.status, 'partial')
        assert.deepEqual(latest.unseen, [path])
      }

      if (textOnly) assertTextFollowup(path)
      else {
        blocked(push(), /1 file\(s\) uncovered: other\.js/)
        assert.equal(JSON.parse(tier().stdout).covered, false)
      }
    })
  }
}

for (const [path, from, to] of [
  ['docs/guide.md', 'Initial reader instructions\n', 'Updated reader instructions\n'],
  ['src/task.js', '// Initial explanation\nexport const task = 1\n', '// Updated explanation\nexport const task = 1\n'],
]) {
  test(`a text-only follow-up to ${path} needs review when it matches repo riskPaths`, () => {
    mkdirSync(join(REPO, '.claude'), { recursive: true })
    writeFileSync(join(REPO, '.claude/review-config.json'), JSON.stringify({ riskPaths: [path] }))
    commit(path, from)
    close()
    commit(path, to)
    blocked(push())
    assert.equal(JSON.parse(tier().stdout).covered, false)
  })
}

test('a JS comment-only follow-up qualifies after an intermediate code change on the same path', () => {
  close()
  commit('a.js', 'export const a = 3\n')
  commit('a.js', '// The exported value.\nexport const a = 2\n')
  assertTextFollowup('a.js')
})

test('a file touched and restored to its close state still needs a close even next to a qualifying doc edit', () => {
  commit('guide.md', 'Initial reader instructions\n')
  commit('manual.md', 'Initial reference text\n')
  close()
  commit('guide.md', 'Intermediate reader instructions\n')
  commit('guide.md', 'Initial reader instructions\n')
  blocked(push())
  commit('manual.md', 'Updated reference text\n')
  blocked(push())
})

for (const [label, path, from, to] of [
  ['JS string', 'module.mjs', 'export const message = "The old name"\n', 'export const message = "The new name"\n'],
  ['Python comment', 'app.py', '# Initial explanation\n', '# Updated explanation\n'],
  ['pack markdown', 'packs/example/nested/contract.md', '# Initial rule\n', '# Updated rule\n'],
  ['program input Markdown', 'lib/commands.md', '| Command |\n| --- |\n| before |\n', '| Command |\n| --- |\n| after |\n'],
  ['skill', 'example/SKILL.md', '# Initial rule\n', '# Updated rule\n'],
  ['agent instructions', 'CLAUDE.md', '# Initial rule\n', '# Updated rule\n'],
  ['test file', 'app.test.js', '// Initial explanation\n', '// Updated explanation\n'],
  ['test-pinned doc line', 'guide.md', 'The test pins this line.\n', 'The test pinned the old line.\n'],
  ['generated block', 'guide.md', '<!-- acs:example -->\nInitial generated text\n<!-- /acs:example -->\n', '<!-- acs:example -->\nUpdated generated text\n<!-- /acs:example -->\n'],
  ['plain text outside docs', 'guide.txt', 'Initial reader instructions\n', 'Updated reader instructions\n'],
]) {
  test(`a ${label} follow-up needs a new close`, () => {
    commit(path, from)
    if (label === 'test-pinned doc line') commit('tests/guide.test.js', 'assert(line === "The test pins this line.")\n')
    close()
    commit(path, to)
    blocked(push())
    assert.equal(JSON.parse(tier().stdout).covered, false)
  })
}

for (const change of ['symlink', 'executable mode']) {
  test(`a doc changed to ${change} needs a new close`, () => {
    commit('guide.md', 'Initial reader instructions\n')
    close()
    if (change === 'symlink') {
      rmSync(join(REPO, 'guide.md'))
      symlinkSync('a.js', join(REPO, 'guide.md'))
      git('add', '--', 'guide.md')
    } else {
      git('update-index', '--chmod=+x', 'guide.md')
    }
    git('commit', '-qm', change)
    blocked(push())
  })
}

test('a merge from main that brings code after the close needs a fresh close', () => {
  close()
  git('checkout', '-q', 'main')
  commit('main.js', 'export const main = true\n')
  git('checkout', '-q', 'feat')
  git('merge', '-qm', 'merge main', 'main')
  blocked(push())
})

test('a matching push override explains an uncovered tip in summary only', () => {
  const c = close()
  const tip = commit('a.js', 'export const a = 3\n')
  const override = { type: 'override', action: 'push', tips: [tip], repoId: c.repoId, reason: 'operator exception' }
  seed({ ...override, tips: [c.closeHead] }, { ...override, repoId: 'different repository' }, { ...override, action: 'waive' })
  assert.notEqual(summary().status, 0)
  seed(override)
  const shown = summary()
  allowed(shown)
  assert.match(shown.stdout, /Push review override: operator exception/)
  assert.match(shown.stdout, /Uncovered files: a\.js/)
  const json = tier()
  assert.equal(json.status, 3)
  assert.equal(JSON.parse(json.stdout).covered, false)
  commit('a.js', '// The exported value.\nexport const a = 3\n')
  blocked(push())
})

test('an override without a close names the branch files in the summary', () => {
  const tip = git('rev-parse', 'HEAD')
  seed({ type: 'override', action: 'push', tips: [tip], repoId: realpathSync(join(REPO, '.git')), reason: 'operator exception' })
  const shown = summary()
  allowed(shown)
  assert.match(shown.stdout, /Uncovered files: a\.js/)
  assert.equal(JSON.parse(tier().stdout).covered, false)
})

test('3.1 a code commit after close blocks and names that first uncovered commit', () => {
  const c = close(); const changed = commit('a.js', 'export const a = 3\n')
  const r = push(); blocked(r)
  assert.match(r.out, new RegExp(`after complete close ${c.closeHead}`))
  assert.match(r.out, new RegExp(changed))
})
test('3.1 a code change then revert cannot hide behind an unchanged net diff', () => {
  close(); commit('a.js', 'export const a = 3\n'); commit('a.js', 'export const a = 2\n')
  blocked(push())
})
test('3.1 merge ancestry is checked commit by commit', () => {
  close(); git('checkout', '-qb', 'side'); commit('other.js', 'code\n'); git('checkout', '-q', 'feat')
  commit('builds/log.md', 'docs\n'); git('merge', '--no-ff', '-qm', 'merge side', 'side')
  blocked(push())
})
test('3.1 a leading-space path outside builds is never treated as builds-only', () => {
  close(); commit(' builds/log.md', 'code\n'); blocked(push())
})
test('3.1 matching uses full commit alone, independent of branch and remote metadata', () => {
  const r = review(); r.branch = 'other'; r.remote = 'different'
  writeFileSync(LOG, JSON.stringify(r) + '\n'); close(r); allowed(push())
})
test('3.1 abbreviated close heads do not match; the pushed ref rather than HEAD is checked', () => {
  const c = close()
  const all = records(); all.at(-1).closeHead = git('rev-parse', '--short', 'HEAD')
  writeFileSync(LOG, all.map(JSON.stringify).join('\n') + '\n'); blocked(push())
  seed(c); git('branch', 'covered'); commit('a.js', 'new code\n')
  allowed(push(['covered:refs/heads/covered']))
})
test('3.1 tag pushes and branch deletions pass without a log', () => {
  git('tag', '-a', 'v1', '-m', 'tag')
  allowed(push(['refs/tags/v1']))
  close(); allowed(push()); rmSync(LOG)
  allowed(push([':refs/heads/feat']))
})
test('3.1 one uncovered ref blocks the entire multi-ref push', () => {
  close(); git('branch', 'covered'); commit('a.js', 'new code\n')
  blocked(push(['covered:refs/heads/covered', 'HEAD:refs/heads/feat']))
  assert.equal(git('ls-remote', 'origin'), '')
})
test('3.2 a Grade close covers nothing, risk paths or not: the push needs a review that read the files', () => {
  commit('auth/login.js', 'risk\n')
  const grade = review('grade')
  const path = join(ROOT, 'statuses.json'); writeFileSync(path, '{}')
  allowed(run(process.execPath, [SCRIPT, '--close', grade.id, '--status', path, '--test-cmd', 'true'], { REVIEW_BASE: 'main' }))
  assert.equal(records().at(-1).status, 'partial')
  assert.deepEqual(records().at(-1).unseen, ['a.js', 'auth/login.js'])
  blocked(push(), /uncovered: a\.js, auth\/login\.js/)
  close(review()); allowed(push())
})
test('3.4 any unreadable log line blocks even with a covering complete close', () => {
  close(); appendFileSync(LOG, 'broken\nnull\n'); blocked(push(), /2 unreadable log line/)
})
test('3.6 a dirty-tree close attempt leaves the actual push blocked', () => {
  const r = review(); writeFileSync(join(REPO, 'a.js'), 'dirty\n')
  const path = join(ROOT, 'statuses.json'); writeFileSync(path, '{}')
  const result = run(process.execPath, [SCRIPT, '--close', r.id, '--status', path, '--test-cmd', 'true'], { REVIEW_BASE: 'main' })
  assert.notEqual(result.status, 0); assert.match(result.out, /Tracked working tree changes/)
  blocked(push())
})
test('3.3 explicit push override is refused without a terminal, including for covered tips', () => {
  for (const covered of [false, true]) {
    if (covered) close()
    const r = push(undefined, { REVIEW_GATE_OVERRIDE: 'reason' })
    assert.notEqual(r.status, 0); assert.match(r.out, /override refused/)
    if (covered) assert.doesNotMatch(r.out, /Run \/code-review|Uncovered tip/)
    else assert.match(r.out, /Run \/code-review/)
    assert.equal(records().filter((e) => e.type === 'override').length, 0)
  }
})
test('3.3 real PTY push override succeeds and logs reason, refs, full tips and repoId', () => {
  const r = push(undefined, { REVIEW_GATE_OVERRIDE: 'rebase' }, true); allowed(r)
  const entry = records().at(-1)
  assert.equal(entry.type, 'override'); assert.equal(entry.action, 'push'); assert.equal(entry.reason, 'rebase')
  assert.equal(entry.repoId, realpathSync(join(REPO, '.git')))
  const tip = git('rev-parse', 'HEAD')
  assert.deepEqual(entry.tips, [tip])
  assert.deepEqual(entry.refs, [{ localRef: 'HEAD', localSha: tip, remoteRef: 'refs/heads/feat', remoteSha: ZERO }])
})
test('3.3 real PTY refuses CLAUDECODE and every existing Codex runtime marker, even empty', () => {
  for (const marker of ['CLAUDECODE', 'CODEX_CI', 'CODEX_SANDBOX', 'CODEX_SESSION_ID', 'CODEX_THREAD_ID']) {
    const r = push(undefined, { REVIEW_GATE_OVERRIDE: 'reason', [marker]: '' }, true)
    assert.notEqual(r.status, 0, r.out); assert.match(r.out, /override refused/)
  }
  assert.equal(existsSync(LOG), false)
})
test('3.3/3.4 PTY override still works for unreadable logs, but a failed append blocks', () => {
  writeFileSync(LOG, 'broken\n')
  allowed(push(undefined, { REVIEW_GATE_OVERRIDE: 'repair later' }, true))
  assert.equal(JSON.parse(readFileSync(LOG, 'utf8').trim().split('\n').at(-1)).action, 'push')
  rmSync(LOG); mkdirSync(LOG)
  const r = push(['HEAD:refs/heads/another'], { REVIEW_GATE_OVERRIDE: 'reason' }, true)
  assert.notEqual(r.status, 0, r.out); assert.match(r.out, /Could not append/)
})
test('3.4 malformed ref lines and gate git errors fail closed; a real PTY can override both', () => {
  const tip = git('rev-parse', 'HEAD')
  for (const input of [`refs/heads/feat ${tip}\n`, `HEAD ${tip} invalid-ref ${ZERO}\n`, `HEAD abbreviated refs/heads/feat ${ZERO}\n`])
    blocked(run(process.execPath, [SCRIPT, '--gate'], {}, { input }), /Malformed pre-push ref line/)
  close()
  const input = `HEAD ${'f'.repeat(40)} refs/heads/feat ${ZERO}\n`
  blocked(run(process.execPath, [SCRIPT, '--gate'], {}, { input }), /git rev-parse.*failed|fatal/)
  // script's command gets a file as stdin through a POSIX shell; stderr is a real PTY.
  const inputPath = join(ROOT, 'refs'), runner = join(ROOT, 'run-gate.sh')
  writeFileSync(runner, `#!/bin/sh\nexec "$1" "$2" --gate < "$3"\n`)
  for (const text of ['malformed\n', input]) {
    writeFileSync(inputPath, text)
    const r = run('/usr/bin/script', ['-q', '/dev/null', 'sh', runner, process.execPath, SCRIPT, inputPath],
      { REVIEW_GATE_OVERRIDE: 'repair' }, { stdio: ['ignore', 'pipe', 'pipe'] })
    allowed(r); assert.equal(records().at(-1).action, 'push')
  }
})
test('3.5 hook installer refuses existing hooks and any core.hooksPath without changing either', () => {
  const installer = join(SKILL, 'hooks/install-hook.sh'), hook = join(REPO, '.git/hooks/pre-push')
  const before = readFileSync(hook)
  const existing = run('sh', [installer, REPO]); assert.notEqual(existing.status, 0); assert.match(existing.out, /pre-push already exists/)
  assert.deepEqual(readFileSync(hook), before)
  rmSync(hook); git('config', 'core.hooksPath', '')
  const configured = run('sh', [installer, REPO]); assert.notEqual(configured.status, 0); assert.match(configured.out, /core.hooksPath is set/)
  assert.equal(existsSync(hook), false); assert.equal(git('config', '--get', 'core.hooksPath'), '')
})
test('3.5 hook installed from a worktree lives in the common hooks directory', () => {
  const hook = join(REPO, '.git/hooks/pre-push'), worktree = join(ROOT, 'worktree')
  rmSync(hook); rmSync(worktree, { recursive: true, force: true })
  git('worktree', 'add', '-q', '-b', 'linked', worktree)
  allowed(run('sh', [join(SKILL, 'hooks/install-hook.sh'), worktree]))
  assert.deepEqual(readFileSync(hook), readFileSync(join(SOURCE, 'hooks/pre-push')))
  const r = run('git', ['push', 'origin', 'HEAD:refs/heads/linked'], {}, { cwd: worktree })
  blocked(r, /No review log/)
})
test('3.1 shim refuses missing global script or missing node and never uses a project copy', () => {
  mkdirSync(join(REPO, 'scripts')); writeFileSync(join(REPO, 'scripts/review.mjs'), 'process.exit(0)\n')
  rmSync(SCRIPT); blocked(push(), /global .*review.mjs is missing/)
  const empty = join(ROOT, 'empty-bin'); mkdirSync(empty, { recursive: true })
  const r = run('/bin/sh', [join(SKILL, 'hooks/pre-push')], { PATH: empty })
  assert.notEqual(r.status, 0); assert.match(r.out, /node is missing/)
})

function criterionGrade(verdict, original) {
  const path = join(ROOT, 'criterion-grade.json')
  writeFileSync(path, JSON.stringify({ family: 'fixture', model: 'fixture-only', vendor: 'codex', criteria: [
    { id: 'criterion-1', criterion: 'Return the correct account', verdict, evidence: `account test ${verdict}` },
  ] }))
  allowed(run(process.execPath, [SCRIPT, '--log-grade', path, ...(original ? ['--recheck-of', original.id] : [])], { REVIEW_BASE: 'main' }))
  return records().at(-1)
}
function criterionClose(original, status = { status: 'fixed', response: 'real' }) {
  const path = join(ROOT, 'criterion-status.json')
  writeFileSync(path, JSON.stringify({ c1: status }))
  allowed(run(process.execPath, [SCRIPT, '--close', original.id, '--status', path, '--test-cmd', 'true'], { REVIEW_BASE: 'main' }))
  return records().at(-1)
}
test('H1 a FAIL criterion fixed with a recheck PASS closes, but a Grade covers nothing: its files stay unseen until a review reads them', () => {
  const original = criterionGrade('FAIL')
  commit('a.js', 'export const a = 3\n')
  criterionGrade('PASS', original)
  const result = criterionClose(original)
  assert.equal(result.status, 'partial')
  assert.deepEqual(result.unseen, ['a.js'])
  assert.equal(result.statuses.c1.status, 'fixed')
  blocked(push(), /uncovered: a\.js/)
  close(review()); allowed(push())
})
test('M1 a local tag pushed to a branch never exempts an unreviewed commit', () => {
  git('tag', 'unreviewed')
  blocked(push(['unreviewed:refs/heads/from-tag']), /No review log/)
  assert.equal(git('ls-remote', 'origin', 'refs/heads/from-tag'), '')
})
test('L1 mixed pushes name only truly uncovered refs in either input order', () => {
  const covered = close().closeHead; git('branch', 'covered'); const uncovered = commit('a.js', 'new code\n')
  for (const refs of [['covered:refs/heads/covered', 'HEAD:refs/heads/feat'], ['HEAD:refs/heads/feat', 'covered:refs/heads/covered']]) {
    const result = push(refs); blocked(result)
    const lines = result.stderr.split('\n').filter((line) => line.startsWith('Uncovered tip:'))
    assert.deepEqual(lines, [`Uncovered tip: ${uncovered} (refs/heads/feat)`])
    assert.ok(!lines.some((line) => line.includes(covered)))
  }
})
test('L1 a refused override for covered work reports only override refusal', () => {
  close()
  const result = push(undefined, { REVIEW_GATE_OVERRIDE: 'reason' })
  assert.notEqual(result.status, 0); assert.match(result.out, /override refused/)
  assert.doesNotMatch(result.out, /Uncovered tip|First commits|Run \/code-review|Operator-only action/)
})
test('L2 malformed repo or global config blocks the actual hook with its reason and permits a logged PTY override', () => {
  commit('private/data.js', 'custom risk\n'); close(review())
  for (const [place, path] of [['repo', join(REPO, '.claude/review-config.json')], ['global', join(SKILL, 'config.json')], ['legacy-global', join(HOME, '.claude/review-config.json')]]) {
    mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, '{"riskPaths":["private/**"]')
    const args = [`HEAD:refs/heads/bad-${place}`]
    const result = push(args); blocked(result, /Malformed review config/)
    assert.ok(result.out.includes(path) || result.out.includes('.claude/review-config.json') || result.out.includes('review-gate/config.json'), result.out)
    allowed(push(args, { REVIEW_GATE_OVERRIDE: 'repair config' }, true))
    assert.match(records().at(-1).gateError, /Malformed review config/)
    rmSync(path)
  }
})

test('6.8 Grok runtime markers refuse a real-terminal push override, including empty values', () => {
  for (const marker of ['GROK_AGENT', 'GROK_SESSION_ID']) for (const value of ['', '1']) {
    const r = push(undefined, { REVIEW_GATE_OVERRIDE: 'reason', [marker]: value }, true)
    assert.notEqual(r.status, 0, r.out); assert.match(r.out, /override refused/)
  }
  assert.equal(existsSync(LOG), false)
})

test('a remote whose name is a mode flag is data: the gate still runs and blocks, and --gate refuses any other mode', () => {
  const tip = git('rev-parse', 'HEAD')
  const refs = `refs/heads/feat ${tip} refs/heads/feat ${ZERO}\n`
  for (const name of ['--cross-family', '--rubric', '--show-config']) {
    const r = run(process.execPath, [SCRIPT, '--gate', '--remote', name], { REVIEW_BASE: 'main' }, { input: refs })
    blocked(r)
  }
  const mixed = run(process.execPath, [SCRIPT, '--gate', '--show-config'], { REVIEW_BASE: 'main' }, { input: refs })
  assert.notEqual(mixed.status, 0, mixed.out)
  assert.match(mixed.out, /--gate runs alone/)
})
const BUILDER_REFUSAL = /You are running as a builder \(ACS_BUILDER is set\), and builders do not run reviews, fix checks, closes, disputes or grades: the orchestrator does that after you finish\. Finish your task, commit your work, and report what you changed and checked\./
test('under ACS_BUILDER a review, close, fix check, dispute or grade is refused and runs no model, while the push gate still runs', () => {
  const record = review()
  const status = join(ROOT, 'statuses.json')
  writeFileSync(status, '{}')
  for (const [label, args] of [
    ['a review', ['what the branch does']],
    ['a close', ['--close', record.id, '--status', status, '--test-cmd', 'true']],
    ['a fix check', ['--fix-check', record.id]],
    ['a dispute', ['--dispute', 'f1', 'REFUTED', '--reason', 'r', '--evidence', 'e']],
    ['a grade', ['--log-grade', join(ROOT, 'verdict.json')]],
  ]) {
    const before = records().length
    const r = run(process.execPath, [SCRIPT, ...args], { REVIEW_BASE: 'main', ACS_BUILDER: '1' })
    assert.equal(r.status, 1, `${label}: ${r.out}`)
    assert.match(r.stderr, BUILDER_REFUSAL, label)
    assert.equal(records().length, before, `${label}: nothing is recorded`)
    assert.ok(!existsSync(join(ROOT, 'unexpected-model')), `${label}: no model CLI ran`)
  }
  blocked(push(undefined, { ACS_BUILDER: '1' }))
  close(record)
  allowed(push(undefined, { ACS_BUILDER: '1' }))
})
