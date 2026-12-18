#!/usr/bin/env node
/**
 * review.packs.test.mjs — the content of packs/: every manifest explains itself, every listed file exists,
 * and nothing personal or model-specific ships. Offline; reads files only.
 */
import assert from 'node:assert/strict'
import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const PACKS = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const PACKAGE = resolve(PACKS, '..')
const IDS = ['review-gate', 'build', 'advisor', 'second-opinion', 'handoff', 'flag', 'pr', 'worktree', 'cursor']
const KINDS = ['skill', 'instructions', 'guard', 'push-gate', 'codex-log-access', 'worktree']
const HARNESSES = ['claude', 'codex']
const manifest = (id) => JSON.parse(readFileSync(join(PACKS, id, 'pack.json'), 'utf8'))
const text = (value) => typeof value === 'string' && value.trim().length > 0
const list = (value) => Array.isArray(value) && value.length > 0 && value.every(text)

// Every file that ships: everything under packs/ except each pack's tests/ folder.
function shipped(dir = PACKS) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (lstatSync(path).isDirectory()) return name === 'tests' && dirname(dir) === PACKS ? [] : shipped(path)
    return [path]
  })
}

test('the nine packs exist, each with a pack.json whose id matches its folder', () => {
  const folders = readdirSync(PACKS).filter((name) => existsSync(join(PACKS, name, 'pack.json'))).sort()
  assert.deepEqual(folders, [...IDS].sort())
  for (const id of IDS) assert.equal(manifest(id).id, id)
})

test('every pack.json has exactly the plan fields, a non-empty summary and a full explain', () => {
  for (const id of IDS) {
    const pack = manifest(id)
    assert.deepEqual(Object.keys(pack).sort(), ['explain', 'id', 'parts', 'requires', 'summary', 'title', 'version', 'workflow'], id)
    assert.ok(pack.workflow && typeof pack.workflow === 'object' && !Array.isArray(pack.workflow), `${id}: workflow`)
    assert.ok(text(pack.title), `${id}: title`)
    assert.equal(pack.version, '1.0.0', `${id}: version`)
    assert.ok(text(pack.summary), `${id}: summary`)
    assert.deepEqual(Object.keys(pack.explain).sort(), ['changes', 'does', 'undo', 'what'], `${id}: explain fields`)
    for (const key of ['what', 'does', 'undo']) assert.ok(text(pack.explain[key]), `${id}: explain.${key}`)
    assert.ok(list(pack.explain.changes), `${id}: explain.changes`)
  }
})

test('every pack.json requires {node, git, modelId, askModel, clis: {anyOf}, packs}; build requires review-gate', () => {
  for (const id of IDS) {
    const { requires } = manifest(id)
    assert.deepEqual(Object.keys(requires).sort(), ['askModel', 'clis', 'git', 'modelId', 'node', 'packs'], id)
    assert.equal(requires.node, '>=20', id)
    assert.equal(typeof requires.git, 'boolean', id)
    assert.equal(typeof requires.modelId, 'boolean', id)
    assert.equal(typeof requires.askModel, 'boolean', id)
    assert.deepEqual(Object.keys(requires.clis), ['anyOf'], id)
    assert.ok(requires.clis.anyOf.every((cli) => ['claude', 'codex', 'grok'].includes(cli)), id)
    assert.ok(Array.isArray(requires.packs) && requires.packs.every((p) => IDS.includes(p) && p !== id), id)
  }
  assert.deepEqual(manifest('build').requires.packs, ['review-gate'])
  for (const id of ['review-gate', 'build', 'advisor', 'second-opinion']) assert.equal(manifest(id).requires.modelId, true, id)
})

test('the packs whose skills call ask-model require it: advisor, build and second-opinion', () => {
  for (const id of IDS) assert.equal(manifest(id).requires.askModel, ['advisor', 'build', 'second-opinion'].includes(id), id)
})

test('every part has its fields, a known kind, existing files and its own non-empty changes', () => {
  for (const id of IDS) {
    const { parts } = manifest(id)
    assert.ok(Array.isArray(parts) && parts.length > 0, id)
    assert.equal(new Set(parts.map((p) => p.id)).size, parts.length, `${id}: part ids are unique`)
    for (const part of parts) {
      const where = `${id}/${part.id}`
      assert.deepEqual(Object.keys(part).sort(), ['default', 'explain', 'files', 'harnesses', 'id', 'kind', 'title', ...(part.kind === 'codex-log-access' ? ['writableRoot'] : [])].sort(), where)
      if (part.kind === 'codex-log-access') assert.match(part.writableRoot, /^~\/\.agent-config-studio\/[a-z-]+$/, `${where}: writableRoot`)
      assert.ok(text(part.id) && text(part.title), where)
      assert.equal(typeof part.default, 'boolean', where)
      assert.ok((id === 'cursor' ? ['cursor-session', 'cursor-turns'] : KINDS).includes(part.kind), `${where}: kind ${part.kind}`)
      assert.ok(Array.isArray(part.harnesses) && part.harnesses.every((h) => (part.kind === 'guard' ? [...HARNESSES, 'cursor'] : HARNESSES).includes(h)), where)
      assert.ok(Array.isArray(part.files), where)
      for (const file of part.files) assert.ok(existsSync(join(PACKAGE, file)) || lstatSync(join(PACKAGE, file)).isSymbolicLink(), `${where}: ${file}`)
      assert.ok(Object.keys(part.explain).every((key) => ['what', 'does', 'changes', 'undo'].includes(key)), where)
      for (const key of ['what', 'does', 'undo']) if (Object.hasOwn(part.explain, key)) assert.ok(text(part.explain[key]), `${where}: explain.${key}`)
      assert.ok(list(part.explain.changes), `${where}: explain.changes`)
    }
  }
})

test('skills are on by default; machine-wide parts and instruction files are opt-in', () => {
  for (const id of IDS) for (const part of manifest(id).parts) {
    if (part.kind === 'skill') assert.equal(part.default, true, `${id}/${part.id}`)
    if (['guard', 'push-gate', 'codex-log-access', 'instructions'].includes(part.kind)) assert.equal(part.default, false, `${id}/${part.id}`)
  }
})

test('every shipped file under packs/<id>/ is listed by a part, and every skill ships for both harnesses', () => {
  for (const id of IDS) {
    const listed = new Set(manifest(id).parts.flatMap((p) => p.files))
    for (const path of shipped(join(PACKS, id))) {
      const rel = relative(PACKAGE, path)
      if (rel === `packs/${id}/pack.json`) continue
      assert.ok(listed.has(rel), `${rel} ships but no part lists it`)
    }
    for (const part of manifest(id).parts.filter((p) => p.kind === 'skill'))
      for (const harness of part.harnesses)
        assert.ok(part.files.some((f) => f.startsWith(`packs/${id}/skills/${harness}/`) && f.endsWith('/SKILL.md')), `${id}/${part.id}: ${harness} SKILL.md`)
  }
})

test('the push-gate explain says what the global core.hooksPath does and that only opted-in repos are checked', () => {
  const part = manifest('review-gate').parts.find((p) => p.id === 'push-gate')
  const words = `${part.explain.what} ${part.explain.does}`
  assert.match(words, /global git core\.hooksPath/)
  assert.match(words, /every repo's git hooks go through a pass-through/)
  assert.match(words, /A repo's own \.git\/hooks still run/)
  assert.match(words, /its own core\.hooksPath \(Husky and similar tools\) bypasses the pass-through/)
  assert.match(words, /applies only to repos you opt in with git config reviewgate\.enabled true/)
  assert.ok(part.explain.changes.some((c) => /core\.hooksPath/.test(c)))
  assert.ok(part.explain.changes.some((c) => /reviewgate\.enabled/.test(c)))
  const worktreeProjects = manifest('review-gate').parts.find((p) => p.id === 'push-gate-worktree-projects')
  assert.ok(worktreeProjects.explain.changes.some((c) => /reviewgate\.worktreeProjects = true/.test(c)))
})

test('the push-gate explain discloses that a repo\'s own push-to-checkout hook does not run while the global hooks are on', () => {
  const part = manifest('review-gate').parts.find((p) => p.id === 'push-gate')
  assert.ok(!part.files.some((f) => f.endsWith('/push-to-checkout')), 'the pass-through has no push-to-checkout entry')
  assert.ok(part.explain.changes.some((c) => /own \.git\/hooks\/push-to-checkout: that hook will not run while the global hooks are on/.test(c)), part.explain.changes.join('\n'))
  assert.match(part.explain.what, /A repo's own \.git\/hooks still run, exactly as before, except a push-to-checkout hook/)
  assert.doesNotMatch(part.explain.what, /\.git\/hooks still run, exactly as before\./, 'no unqualified promise that every repo hook runs')
})

test('the worktree pack explains the trunk, the worktrees beside it, wnew/wls, env files, zsh only and the .zshrc stanza', () => {
  const pack = manifest('worktree')
  const words = `${pack.explain.what} ${pack.explain.does} ${pack.explain.changes.join(' ')} ${pack.explain.undo}`
  for (const re of [/trunk: a checkout parked on its base branch/, /beside the trunk/, /\bwnew\b/, /\bwls\b/,
    /env files/, /zsh only/, /\.zshrc/, /# >>> agent-config-studio worktree tools >>>/, /your shell is not zsh/])
    assert.match(words, re)
  assert.deepEqual(pack.parts[0].files, ['bin/install-worktree.mjs', 'tools/worktree/wt.zsh', 'tools/worktree/defaults.conf'])
  assert.ok(!existsSync(join(PACKS, 'worktree', 'tools')) && !existsSync(join(PACKS, 'worktree', 'bin')), 'points at the toolkit, does not copy it')
})

// A minimal YAML check of SKILL.md frontmatter, with no dependency: top-level `key: value` lines, each value a
// double- or single-quoted scalar, a block scalar (| or >) or a plain scalar. A plain scalar may not hold ": "
// or " #", nor start with an indicator — the rules a strict harness parser (Codex's) enforces.
function frontmatter(body) {
  const block = body.match(/^---\n([\s\S]*?)\n---\n/)
  if (!block) throw new Error('no --- frontmatter block at the top')
  const lines = block[1].split('\n')
  const out = {}
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].trim() || /^\s*#/.test(lines[i])) continue
    const kv = lines[i].match(/^([A-Za-z][\w-]*):(?:[ \t]+(.*))?$/)
    if (!kv) throw new Error(`line ${i + 2}: not a top-level "key: value" line`)
    const [, key, raw = ''] = kv
    if (Object.hasOwn(out, key)) throw new Error(`${key}: duplicate key`)
    const value = raw.trim()
    if (/^[|>][+-]?$/.test(value)) {
      const lines2 = []
      while (i + 1 < lines.length && (/^[ \t]+\S/.test(lines[i + 1]) || !lines[i + 1].trim())) lines2.push(lines[++i].trim())
      if (!lines2.some(Boolean)) throw new Error(`${key}: empty block scalar`)
      out[key] = lines2.join(value[0] === '>' ? ' ' : '\n').trim()
    } else if (value.startsWith('"')) {
      if (!/^"(?:[^"\\]|\\.)*"$/.test(value)) throw new Error(`${key}: a double-quoted scalar must close at the end of its line`)
      out[key] = JSON.parse(value)
    } else if (value.startsWith("'")) {
      if (!/^'(?:[^']|'')*'$/.test(value)) throw new Error(`${key}: a single-quoted scalar must close at the end of its line`)
      out[key] = value.slice(1, -1).replace(/''/g, "'")
    } else {
      if (/^[[\]{}&*!%@`,|>]|^[-?:](\s|$)/.test(value)) throw new Error(`${key}: a plain scalar cannot start with "${value[0]}"; quote it`)
      if (/:(\s|$)/.test(value)) throw new Error(`${key}: mapping values are not allowed here — a plain scalar cannot hold ": "; quote it or use a block scalar`)
      if (/\s#/.test(value)) throw new Error(`${key}: " #" starts a comment inside a plain scalar; quote it`)
      out[key] = value
    }
  }
  return out
}
test('the frontmatter check refuses an unquoted key: value inside a plain scalar (it cannot pass vacuously)', () => {
  for (const bad of ['description: use it; methods: advisor | second', 'description: Scales down: a lightweight mode', 'description: ends with a colon:',
    'description: "never closed', "description: 'never closed", 'description: [a list]', 'description: a # comment', '  description: indented'])
    assert.throws(() => frontmatter(`---\nname: x\n${bad}\n---\n`), Error, bad)
  assert.throws(() => frontmatter('---\nname: x\ndescription: use it; methods: advisor\n---\n'), /mapping values are not allowed here/)
  assert.deepEqual(frontmatter('---\nname: x\ndescription: "methods: advisor, \'the take\'"\n---\n'), { name: 'x', description: "methods: advisor, 'the take'" })
  assert.deepEqual(frontmatter("---\nname: x\ndescription: 'it''s: fine'\nallowed-tools: Bash, Read\n---\n"), { name: 'x', description: "it's: fine", 'allowed-tools': 'Bash, Read' })
  assert.deepEqual(frontmatter('---\nname: x\ndescription: >-\n  methods: advisor\n  and more\n---\n'), { name: 'x', description: 'methods: advisor and more' })
})
test('every shipped SKILL.md has frontmatter a strict YAML parser accepts, with its folder name and a description', () => {
  const skills = shipped().filter((path) => basename(path) === 'SKILL.md')
  assert.equal(skills.length, 20, 'ten skills, each for both harnesses')
  for (const path of skills) {
    const rel = relative(PACKS, path)
    let fields
    try {
      fields = frontmatter(readFileSync(path, 'utf8'))
    } catch (e) {
      assert.fail(`${rel}: ${e.message}`)
    }
    assert.equal(fields.name, basename(dirname(path)), `${rel}: name`)
    assert.ok(text(fields.description), `${rel}: description`)
  }
})

// The sweep. No exceptions: a hit anywhere outside packs/*/tests/ fails.
const PERSONAL = /cris|cristian|cortega|crisnc100|ortega|\/Users\/|Documents\/Projects|codex-seats|atlas|\bjev\b/i
test('the sweep finds planted personal text (it cannot pass vacuously)', () => {
  for (const planted of ['ask Cris', 'CRISTIAN', '/Users/someone', '~/Documents/Projects/x', '~/.codex-seats/a', 'the Atlas lane', 'run jev', 'Jev picks', 'crisnc100'])
    assert.match(planted, PERSONAL, planted)
  for (const clean of ['askClassifier', 'operator', 'Documents', 'Projects'])
    assert.doesNotMatch(clean, PERSONAL, clean)
})
test('nothing personal ships: a case-insensitive sweep of packs/ (except packs/*/tests/) finds nothing', () => {
  const files = shipped()
  assert.ok(files.length > 20, `${files.length} shipped files`)
  assert.ok(!files.some((f) => relative(PACKS, f).split('/')[1] === 'tests'), 'tests never ship')
  const hits = files.flatMap((path) =>
    readFileSync(path, 'utf8').split('\n').flatMap((line, i) => (PERSONAL.test(line) ? [`${relative(PACKS, path)}:${i + 1}: ${line.trim().slice(0, 120)}`] : [])))
  assert.deepEqual(hits, [])
})

test('no shipped file names a model: no registry family name and no model id', () => {
  const { models } = JSON.parse(readFileSync(join(PACKAGE, 'models.default.json'), 'utf8'))
  const families = Object.keys(models), ids = Object.values(models)
  assert.ok(families.length > 3, 'the registry lists families')
  const familyWord = new RegExp(`\\b(${families.map((f) => f.replace(/[-]/g, '\\-')).join('|')})\\b(?![-./])`, 'i')
  for (const family of families.filter((f) => f !== 'grok')) assert.match(`review with ${family} today`, familyWord, `planted ${family}`)
  const hits = []
  for (const path of shipped()) {
    const rel = relative(PACKS, path)
    readFileSync(path, 'utf8').split('\n').forEach((line, i) => {
      // `grok` is also a vendor and a CLI; only the bare family as a model choice would count, and ids are caught below.
      const scrubbed = line.replace(/\bgrok\b/gi, '')
      if (familyWord.test(scrubbed)) hits.push(`${rel}:${i + 1} names a family: ${line.trim().slice(0, 100)}`)
      for (const id of ids) if (line.includes(id)) hits.push(`${rel}:${i + 1} names ${id}`)
      if (/\b(?:claude|gpt|grok)-\d/.test(line)) hits.push(`${rel}:${i + 1} names a versioned id: ${line.trim().slice(0, 100)}`)
    })
  }
  assert.deepEqual(hits, [])
})

const buildFile = (harness, file) => readFileSync(join(PACKS, 'build/skills', harness, 'build', file), 'utf8')

test('skills that run models name roles through model-id, and point at the shared review runtime', () => {
  const skill = (id, harness, name) => readFileSync(join(PACKS, id, 'skills', harness, name, 'SKILL.md'), 'utf8')
  for (const harness of HARNESSES) {
    for (const [id, name, role, how = 'role'] of [['review-gate', 'code-review', 'reviewer'], ['build', 'build', 'advisor'], ['build', 'build', 'judge', 'pick'], ['advisor', 'advisor', 'advisor'], ['second-opinion', 'second-opinion', 'reviewer']])
      assert.match(id === 'build' && role === 'advisor' ? buildFile(harness, 'gates.md') : skill(id, harness, name), new RegExp(`model-id --${how} ${role}`), `${id}/${harness}: ${role}`)
    for (const [id, name] of [['review-gate', 'code-review'], ['build', 'build']]) {
      const body = skill(id, harness, name)
      if (id === 'build') {
        for (const file of ['selection.md', 'launch.md', 'gates.md']) {
          assert.ok(body.split('\n').some(line => line.startsWith('Before ') && line.includes('read `' + file + '` beside this SKILL.md')), file)
        }
        assert.match(buildFile(harness, 'gates.md'), /^REVIEW_SCRIPT="\$HOME\/\.agent-config-studio\/review-gate\/review\.mjs"$/m)
      }
      const references = id === 'build' ? ['selection.md', 'launch.md', 'gates.md'] : ['cli.md', 'merge.md']
      for (const file of references) {
        const ref = readFileSync(join(PACKS, id, 'skills', harness, name, file), 'utf8')
        assert.doesNotMatch(ref, /scripts\/review\.mjs|\.claude\/skills\/code-review\/review\.mjs/, `${name}/${harness}/${file}`)
      }
      assert.match(body, /\$HOME\/\.agent-config-studio\/review-gate\/review\.mjs/, `${id}/${harness}`)
      assert.match(body, /^[A-Z_]+="\$HOME\/\.agent-config-studio\/review-gate\/review\.mjs"$/m, `${id}/${harness}: the installed runtime`)
      assert.doesNotMatch(body, /scripts\/review\.mjs/, `${id}/${harness}: never a checkout copy`)
      assert.doesNotMatch(body, /\.claude\/skills\/code-review\/review\.mjs/, `${id}/${harness}`)
    }
  }
})

test('the runtime script names no reviewer family and keeps the vendor rule to the id prefix', () => {
  const script = readFileSync(join(PACKS, 'review-gate/runtime/review.mjs'), 'utf8')
  assert.doesNotMatch(script, /\bconst VENDOR = \{/)
  assert.match(script, /const VENDOR_PREFIXES = \{ 'claude-': 'claude', 'gpt-': 'codex', 'grok-': 'grok', 'gemini-': 'agy' \}\nfunction vendorOf\(id\) \{\n  const s = String\(id \?\? ''\)\n  for \(const \[prefix, vendor\] of Object\.entries\(VENDOR_PREFIXES\)\) if \(s\.startsWith\(prefix\)\) return vendor\n  return null\n\}/)
  assert.match(script, /function operatorOnly\(reason\)/)
  assert.doesNotMatch(script, /crisOnly/)
})

// Every `claude -p` command a shipped skill tells an agent to run, joined across `\` continuations.
function claudeCalls(source) {
  const lines = source.split('\n'), calls = []
  lines.forEach((line, i) => {
    if (!/^\s*claude -p\b/.test(line)) return
    let call = line, at = i
    while (/\\\s*$/.test(lines[at]) && at + 1 < lines.length) call = `${call.replace(/\\\s*$/, ' ')}${lines[++at]}`
    calls.push({ line: i + 1, call })
  })
  return calls
}
test('the claude -p command reader joins continuations (it cannot pass vacuously)', () => {
  const [one, two] = claudeCalls('x\nclaude -p "$P" --model m \\\n  --tools Read,Grep,Glob\n  claude -p --tools Read,Grep,Glob --strict-mcp-config\n')
  assert.match(one.call, /--model m\s+--tools Read,Grep,Glob$/)
  assert.ok(!one.call.includes('--strict-mcp-config') && two.call.includes('--strict-mcp-config'))
})
test('every read-only claude -p command in a shipped skill drops MCP tools with --strict-mcp-config', () => {
  const calls = shipped().filter((path) => relative(PACKS, path).split('/')[1] === 'skills')
    .flatMap((path) => claudeCalls(readFileSync(path, 'utf8')).map((c) => ({ ...c, rel: relative(PACKS, path) })))
  const readOnly = calls.filter((c) => /--tools Read,Grep,Glob\b/.test(c.call))
  const missing = readOnly.filter((c) => !/(^|\s)--strict-mcp-config(\s|$)/.test(c.call) || /--mcp-config\b/.test(c.call)).map((c) => `${c.rel}:${c.line}`)
  assert.deepEqual(missing, [])
})

// A raw model call: claude -p, codex exec or grok -p run as a command (at the start of a line, or after $( | & ; ( ),
// not named in prose. Two callers write, and ask-model only asks read-only, so they are the exceptions: the build
// skill's cross-vendor builder calls and the two exact writer calls in either copy of context-pass.
const RAW_CALL = /(?:^|\$\(|[|&;(])\s*(?:claude\s+-p|codex\s+exec|grok\s+-p)(?:\s|$)/
const CODEX_WRITER_CALL = 'codex exec --skip-git-repo-check --sandbox workspace-write -m "$id" ${effort:+-c} ${effort:+model_reasoning_effort=$effort} "$(cat builds/<slug>/context-prompt.md)" </dev/null'
const CLAUDE_WRITER_CALL = 'claude -p "$(cat builds/<slug>/context-prompt.md)" --model "$id" ${effort:+--effort} $effort --tools Read,Edit,Write,Grep,Glob --permission-mode acceptEdits --strict-mcp-config'
const WRITER_CALLS = [CODEX_WRITER_CALL, CLAUDE_WRITER_CALL]
const CONTEXT_PASS_SKILLS = [
  'review-gate/skills/claude/context-pass/SKILL.md',
  'review-gate/skills/codex/context-pass/SKILL.md',
]
const CODEX_BUILD_SKILL = 'build/skills/codex/build/launch.md'
const CLAUDE_BUILDER_CALL = 'claude -p "$(cat "$BRIEF_FILE")" --model "$BUILDER_ID" ${EFFORT_FLAG[@]+"${EFFORT_FLAG[@]}"} ${SESSION_FLAG[@]+"${SESSION_FLAG[@]}"} --allowedTools "${CLAUDE_BASH_RULES[@]}" --permission-mode acceptEdits --strict-mcp-config --mcp-config \'{"mcpServers":{}}\' --output-format json </dev/null'
const allowedModelCall = (rel, line) => rel.startsWith('build/') && (/^\s*codex\s+exec\s+resume\b/.test(line) || /^\s*codex\s+exec\b.*\s--sandbox\s+workspace-write\b/.test(line)) ||
  rel === CODEX_BUILD_SKILL && line === CLAUDE_BUILDER_CALL ||
  CONTEXT_PASS_SKILLS.includes(rel) && WRITER_CALLS.includes(line)
function rawModelCalls(rel, source) {
  return source.split('\n').flatMap((line, i) => (RAW_CALL.test(line) && !allowedModelCall(rel, line) ? [`${rel}:${i + 1}: ${line.trim().slice(0, 100)}`] : []))
}
test('the raw-call lint finds planted calls and allows build calls and the exact context-pass writer lines', () => {
  for (const planted of ['claude -p "$P" --model x', '  codex exec --skip-git-repo-check --sandbox read-only -m x "go"', 'grok -p "$P" -m x',
    '  claude -p --model "$id" \\', 'out=$(codex exec -m x "go")', 'cat p | grok -p "$P"', 'true && claude -p "$P"'])
    assert.equal(rawModelCalls('advisor/claude/advisor/SKILL.md', planted).length, 1, planted)
  for (const prose of ['use `codex exec` for it', 'a headless `claude -p` cannot prompt', '| `grok -p` | the CLI |', 'ask-model --role judge --prompt-file p'])
    assert.equal(rawModelCalls('advisor/claude/advisor/SKILL.md', prose).length, 0, prose)
  const write = 'codex exec --skip-git-repo-check --sandbox workspace-write -m x \\', resume = 'codex exec resume <thread_id> -m x'
  assert.equal(rawModelCalls('build/skills/claude/build/SKILL.md', `${write}\n${resume}`).length, 0, 'the builder\'s calls in build')
  assert.equal(rawModelCalls('advisor/skills/claude/advisor/SKILL.md', `${write}\n${resume}`).length, 2, 'the same lines anywhere else')
  assert.equal(rawModelCalls('build/skills/claude/build/SKILL.md', 'codex exec --skip-git-repo-check --sandbox read-only -m x "go"').length, 1, 'a read-only gate in build')
  assert.equal(rawModelCalls(CODEX_BUILD_SKILL, CLAUDE_BUILDER_CALL).length, 0)
  assert.ok(readFileSync(join(PACKS, CODEX_BUILD_SKILL), 'utf8').split('\n').includes(CLAUDE_BUILDER_CALL))
  assert.equal(rawModelCalls('build/skills/claude/build/SKILL.md', CLAUDE_BUILDER_CALL).length, 1)
  assert.equal(rawModelCalls(CODEX_BUILD_SKILL, CLAUDE_BUILDER_CALL.replace(' --strict-mcp-config', '')).length, 1)
  assert.equal(rawModelCalls(CODEX_BUILD_SKILL, CLAUDE_BUILDER_CALL.replace(' --allowedTools "${CLAUDE_BASH_RULES[@]}"', '')).length, 1)
  for (const cp of CONTEXT_PASS_SKILLS) {
    const shippedLines = readFileSync(join(PACKS, cp), 'utf8').split('\n')
    for (const call of WRITER_CALLS) {
      assert.equal(rawModelCalls(cp, call).length, 0, `the exact writer line passes in ${cp}: ${call}`)
      assert.ok(shippedLines.includes(call), `${cp} ships the exact writer line: ${call}`)
      for (const lookAlike of [`other-${cp}`, `x/${cp}`, `${cp}.bak`])
        assert.equal(rawModelCalls(lookAlike, call).length, 1, `the writer line in a look-alike path is still flagged: ${lookAlike}: ${call}`)
      for (const planted of [`  ${call}`, `${call} && rm -rf build`, call.replace('"$(cat builds/<slug>/context-prompt.md)"', '"go"')])
        assert.equal(rawModelCalls(cp, planted).length, 1, `still flagged in ${cp}: ${planted}`)
    }
    for (const planted of [
      'codex exec --skip-git-repo-check --sandbox workspace-write -m x "go"', 'codex exec --sandbox workspace-write --dangerously-bypass-approvals-and-sandbox -m x "go"',
      'codex exec --skip-git-repo-check --sandbox read-only -m x "go"', 'codex exec resume <thread_id> -m x', 'claude -p "$P" --permission-mode acceptEdits',
      'grok -p "$P" -m x', 'out=$(codex exec -m x "go")',
      CODEX_WRITER_CALL.replace('--sandbox workspace-write', '--sandbox read-only'),
      CLAUDE_WRITER_CALL.replace('--permission-mode acceptEdits', '--permission-mode default'),
      CLAUDE_WRITER_CALL.replace('Grep,Glob', 'Grep,Glob,Bash'),
      CLAUDE_WRITER_CALL.replace(' --strict-mcp-config', ''),
      CODEX_WRITER_CALL.replace('${effort:+-c} ${effort:+model_reasoning_effort=$effort}', '-c model_reasoning_effort="$effort"'),
      CLAUDE_WRITER_CALL.replace('${effort:+--effort} $effort', '--effort "$effort"'),
    ]) assert.equal(rawModelCalls(cp, planted).length, 1, `still flagged in ${cp}: ${planted}`)
  }
  for (const call of WRITER_CALLS)
    assert.equal(rawModelCalls('review-gate/skills/codex/code-review/SKILL.md', call).length, 1, `the writer line in another review-gate skill: ${call}`)
})
test('no shipped skill makes a raw claude -p, codex exec or grok -p model call: they ask through ask-model', () => {
  const files = shipped().filter((path) => relative(PACKS, path).split('/')[1] === 'skills')
  assert.equal(files.filter((path) => basename(path) === 'SKILL.md').length, 20, 'ten skills, each for both harnesses')
  assert.deepEqual(files.flatMap((path) => rawModelCalls(relative(PACKS, path), readFileSync(path, 'utf8'))), [])
})

test('both build references and the advice skills use the wrapper for model calls', () => {
  const skill = (id, harness) => readFileSync(join(PACKS, id, 'skills', harness, id, 'SKILL.md'), 'utf8')
  for (const harness of HARNESSES) {
    for (const id of ['advisor', 'second-opinion', 'build']) assert.match(id === 'build' ? buildFile(harness, 'gates.md') : skill(id, harness), /^(?:\s|\(\s*)*ask-model (?:--role|--family|"\$\{who\[@\]\}") /m, `${id}/${harness} calls ask-model`)
    assert.match(buildFile(harness, 'launch.md'), /^ask-model --family "\$BUILDER" --build /m)
    assert.match(skill('advisor', harness), /^ask-model "\$\{who\[@\]\}" --investigate --prompt-file /m, `advisor/${harness}: --investigate`)
    for (const file of ['SKILL.md', 'selection.md', 'launch.md', 'gates.md']) assert.doesNotMatch(buildFile(harness, file), /ask-model [^\n]*--investigate/, `build/${harness}: the gates never get a shell`)
  }
})

// A role or effort lookup hand-rolled with jq: jq reading a role's alt, members or effort or a flavor, or model-id's
// role or flavor JSON piped into jq. ask-model --second and --effort-from, and model-id --effort, are the one place
// that rule lives (C1 in the reusable-pieces sweep); two jq copies of it had already drifted apart.
const ROLE_JQ = /\bjq\b[^\n]*(?:\.alt(?:Effort)?\b|\.members\b|\.effort\b|\.flavor\b)|model-id\s+--(?:role|flavor)\b[^\n]*\|\s*jq\b/
const BUILD_SKILLS = HARNESSES.map((harness) => `build/skills/${harness}/build/selection.md`)
const RECORDED_BUILDER_EFFORT = 'if ! EFFORT=$(jq -er \'.effort | select(IN("", "low", "medium", "high", "xhigh", "max"))\' <<< "$BUILDER_RECORD"); then'
function roleLookups(rel, source) {
  return source.split('\n').flatMap((line, i) => (ROLE_JQ.test(line) && !(BUILD_SKILLS.includes(rel) && line === RECORDED_BUILDER_EFFORT) ? [`${rel}:${i + 1}: ${line.trim().slice(0, 100)}`] : []))
}
test('the role-lookup lint finds planted jq lookups and lets prose and other jq through (it cannot pass vacuously)', () => {
  for (const planted of [
    `alt=$(printf '%s' "$role" | jq -r .alt); altEffort=$(printf '%s' "$role" | jq -r .altEffort)`,
    `altEffort=$(printf '%s' "$role" | jq -r .altEffort)`,
    `[ -n "$EFFORT" ] || EFFORT=$(model-id --role builder --json | jq -r --arg f "$BUILDER" '`,
    `[ -n "$EFFORT" ] || EFFORT=$(model-id --flavor "$BUILDER" --json | jq -r '.flavor.effort // empty')`,
    `  model-id --role "$1" --json | jq -r --arg f "$2" '`,
    `fam=$(model-id --role advisor --json | jq -r .family)`,
    `jq -r '[(.members // [])[] | .effort][0]' role.json`,
    'model-id --role builder --json | jq -r .role',
  ]) assert.equal(roleLookups('advisor/skills/claude/advisor/SKILL.md', planted).length, 1, planted)
  assert.equal(roleLookups('build/skills/codex/build/selection.md', RECORDED_BUILDER_EFFORT).length, 0)
  assert.equal(roleLookups('build/skills/codex/build/selection.md', RECORDED_BUILDER_EFFORT.replace('$BUILDER_RECORD', '$ROLE_REPORT')).length, 1)
  assert.equal(roleLookups('advisor/skills/codex/advisor/SKILL.md', RECORDED_BUILDER_EFFORT).length, 1)
  for (const fine of [
    "Pipe through `head -1` or parse with `jq -r 'select(.type==\"thread.started\").thread_id'`.",
    '| `second` | the role\'s second opinion (`alt`, `altId`, `altEffort` from `model-id --role advisor --json`) | When the user names it. |',
    'ask-model --second --role advisor --prompt-file builds/<slug>/grade-prompt.md',
    '[ -n "$EFFORT" ] || EFFORT=$(model-id --effort "$BUILDER" --role builder)',
  ]) assert.equal(roleLookups('advisor/skills/claude/advisor/SKILL.md', fine).length, 0, fine)
})
test('no shipped skill looks up a role\'s alt or a family\'s effort with jq: ask-model --second, --effort-from and model-id --effort do', () => {
  const files = shipped().filter((path) => basename(path) === 'SKILL.md')
  assert.equal(files.length, 20, 'ten skills, each for both harnesses')
  files.push(...shipped().filter(path => path.includes('/skills/') && path.endsWith('.md') && basename(path) !== 'SKILL.md'))
  assert.deepEqual(files.flatMap((path) => roleLookups(relative(PACKS, path), readFileSync(path, 'utf8'))), [])
  const skill = (id, harness) => readFileSync(join(PACKS, id, 'skills', harness, id, 'SKILL.md'), 'utf8')
  for (const harness of HARNESSES) {
    assert.match(skill('advisor', harness), /^\s*second\)\s+who=\(--role advisor --second\)/m, `advisor/${harness}: second asks --second`)
    assert.match(readFileSync(join(PACKS, 'build/skills', harness, 'build/gates.md'), 'utf8'), /^ask-model --family "\$family" --effort-from judge --prompt-file /m, `build/${harness}: the Grade asks its picked grader's effort with --effort-from`)
    assert.equal(skill('second-opinion', harness).match(/^\s*\(?\s*ask-model --family "\$family" --effort-from "\$ROLES" --prompt-file /gm)?.length, 2, `second-opinion/${harness}: one call and the parallel one`)
    const rolesLine = 'ROLES=second-opinion,advisor,reviewer; case "$(model-id --role second-opinion --json 2>&1 || true)" in *\'unknown role "second-opinion"\'*) ROLES=advisor,reviewer ;; esac'
    const so = skill('second-opinion', harness).split('\n')
    assert.equal(so.filter((line) => /\bask-model\b.*--family/.test(line)).length, 2, `second-opinion/${harness}: no other ask-model call, so none skips the second-opinion effort`)
    const at = so.flatMap((line, i) => line === rolesLine ? [i] : [])
    assert.equal(at.length, 2, `second-opinion/${harness}: effort from second-opinion first, dropped only when model-id says that role is unknown`)
    assert.match(so[at[0] + 1], /^ask-model --family "\$family" --effort-from "\$ROLES" --prompt-file /, `second-opinion/${harness}: the single call comes right after its ROLES line`)
    assert.match(so[at[1] + 1], /^for family in .*; do$/, `second-opinion/${harness}: the parallel ROLES line comes right before the loop`)
    assert.match(so[at[1] + 2], /^\s*\(\s*ask-model --family "\$family" --effort-from "\$ROLES" --prompt-file /, `second-opinion/${harness}: the loop's call uses it`)
  }
  for (const harness of HARNESSES) {
    const build = readFileSync(join(PACKS, 'build/skills', harness, 'build/selection.md'), 'utf8')
    assert.match(build, /^    \[ -n "\$EFFORT" \] \|\| EFFORT=\$\(model-id --effort "\$BUILDER" --role builder --no-alt \|\| exit 2\) \|\| exit 2$/m, `build/${harness}: a named builder's effort, members only`)
    assert.ok(build.split('\n').includes(RECORDED_BUILDER_EFFORT), `build/${harness}: the selected packet's effort survives resume`)
  }
})

test('every shipped advisor contract tells the advisor it may verify but never change any file', () => {
  // The contract files, and any shipped copy of the contract (the SKILL.md blocks that embed it verbatim).
  const carriers = shipped().filter((path) => readFileSync(path, 'utf8').includes('You are an outside consultant advising the team'))
  const contracts = carriers.filter((path) => basename(path) === 'advisor-contract.md').map((path) => relative(PACKS, path)).sort()
  assert.deepEqual(contracts, HARNESSES.map((h) => `advisor/skills/${h}/advisor/advisor-contract.md`).sort(), 'one contract per harness')
  for (const path of carriers)
    assert.match(readFileSync(path, 'utf8'), /never change any file; if\nsomething should change, say so in ADVISORY\./, relative(PACKS, path))
})

test('the advisor skills say --investigate gives a sandboxed shell, and never call the advisor read-only', () => {
  for (const harness of HARNESSES) {
    const body = readFileSync(join(PACKS, 'advisor', 'skills', harness, 'advisor', 'SKILL.md'), 'utf8')
    assert.doesNotMatch(body, /read-only/i, `advisor/${harness}: a read-only claim`)
    assert.doesNotMatch(body, /advisor never edits|it never edits/i, `advisor/${harness}: a never-edits claim`)
    const flat = body.replace(/\s+/g, ' ')
    assert.match(flat, /`--investigate` gives the advisor a shell\*\* to verify things/, `advisor/${harness}`)
    assert.match(flat, /It is told never to change files, and ask-model reports any change to the work tree\. The shell runs inside its CLI's own sandbox/, `advisor/${harness}`)
    assert.doesNotMatch(flat, /isn't sandboxed/, `advisor/${harness}: an unsandboxed claim`)
  }
})
