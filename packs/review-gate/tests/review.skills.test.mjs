#!/usr/bin/env node
/**
 * review.skills.test.mjs — the shipped skills' model commands, run as written. Code blocks are taken from each
 * SKILL.md, their placeholders filled in, and run in bash (and zsh when the machine has it). The skills ask through
 * this package's own ask-model, which runs stub CLIs that record their arguments, so what is checked is the argv
 * the model CLI finally gets. model-id is this package's own resolver on a temp HOME, so its output has the real
 * shapes, fresh defaults included. jq is the system's, as the skills' commands use it. No real model is called.
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { after, beforeEach, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const PACKS = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const PACKAGE = resolve(PACKS, '..')
const ROOT = mkdtempSync(join(tmpdir(), 'review-skills-test-'))
const HOME = join(ROOT, 'home'), BIN = join(ROOT, 'bin'), ARGV = join(ROOT, 'argv'), WORK = join(ROOT, 'work')
const J = JSON.stringify
after(() => rmSync(ROOT, { recursive: true, force: true }))

const put = (path, body, mode) => {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, body)
  if (mode) chmodSync(path, mode)
}
put(join(BIN, 'model-id'), `#!/bin/sh\nexec ${J(process.execPath)} ${J(join(PACKAGE, 'bin/model-id.mjs'))} "$@"\n`, 0o755)
put(join(BIN, 'ask-model'), `#!/bin/sh\nexec ${J(process.execPath)} ${J(join(PACKAGE, 'tools/ask-model.mjs'))} "$@"\n`, 0o755)
// ask-model's MCP checks (codex mcp list, grok inspect) find no server and are not recorded; every other call is,
// and answers the way ask-model accepts, naming the model it was given.
for (const name of ['claude', 'codex', 'grok'])
  put(join(BIN, name), `#!${process.execPath}
const fs = require('node:fs'), path = require('node:path')
const a = process.argv.slice(2)
if (${J(name)} === 'codex' && a[0] === 'mcp') { console.log('[]'); process.exit(0) }
if (${J(name)} === 'grok' && a[0] === 'inspect') { console.log(JSON.stringify({ mcpServers: [], plugins: [] })); process.exit(0) }
const seq = fs.readdirSync(${J(ARGV)}).length
const stdin = ${J(name)} === 'claude' ? fs.readFileSync(0, 'utf8') : ''
if (${J(name)} === 'claude' && (!a.includes('-p') || (a[a.indexOf('-p') + 1] !== undefined && !a[a.indexOf('-p') + 1].startsWith('-')) || !stdin)) { console.error('claude stub: expected -p and non-empty stdin'); process.exit(2) }
fs.writeFileSync(path.join(${J(ARGV)}, '${name}-' + String(seq).padStart(3, '0') + '.json'), JSON.stringify({ argv: a, stdin }))
const model = a[a.indexOf(${J(name)} === 'claude' ? '--model' : '-m') + 1]
console.log(${J(name)} === 'codex' ? 'stub answer' : JSON.stringify({ type: 'result', is_error: false, result: 'stub answer', text: 'stub answer', modelUsage: { [model]: {} } }))
`, 0o755)
// jq is linked in by itself, never its folder, which may hold real model CLIs.
const jq = String(process.env.PATH || '').split(':').filter((dir) => dir.startsWith('/')).map((dir) => join(dir, 'jq')).find((path) => existsSync(path))
if (jq) symlinkSync(jq, join(BIN, 'jq'))
const PATH = [BIN, '/usr/bin', '/bin'].join(':')
const SHELLS = ['/bin/bash', '/bin/zsh'].filter((shell) => existsSync(shell))
const { models } = JSON.parse(readFileSync(join(PACKAGE, 'models.default.json'), 'utf8'))

beforeEach(() => {
  for (const path of [HOME, WORK]) rmSync(path, { recursive: true, force: true })
  mkdirSync(HOME, { recursive: true }); mkdirSync(WORK, { recursive: true })
  put(join(HOME, '.claude/skills/advisor/advisor-contract.md'), 'THE CONTRACT')
  put(join(HOME, '.codex/skills/advisor/advisor-contract.md'), 'THE CONTRACT')
  for (const harness of ['claude', 'codex']) put(join(HOME, `.${harness}/skills/build/grade.schema.json`), readFileSync(join(PACKS, 'build/skills', harness, 'build/grade.schema.json'), 'utf8'))
  // A roles.json from before roles were chosen at install: the shipped roles fill every role it leaves out.
  put(join(HOME, '.agent-config-studio/roles.json'), J({ version: 1 }))
})

const skill = (path) => ({ path, text: readFileSync(join(PACKS, path), 'utf8') })
const references = (path) => {
  const folder = dirname(path)
  return readdirSync(join(PACKS, folder)).filter(file => file.endsWith('.md'))
    .map(file => join(folder, file)).filter(other => other !== path)
}
/** Every fenced code block of a markdown file, its fence indentation removed. */
function blocks(markdown) {
  return [...markdown.matchAll(/^([ \t]*)```[a-z]*\n([\s\S]*?)\n\1```$/gm)]
    .map(([, indent, body]) => body.split('\n').map((line) => (line.startsWith(indent) ? line.slice(indent.length) : line)).join('\n'))
}
function block({ path, text }, pattern) {
  const matches = markdown => blocks(markdown).filter(body => pattern.test(body))
  const found = matches(text)
  assert.equal(found.length, 1, `exactly one code block matches ${pattern}`)
  for (const other of references(path))
    assert.equal(matches(skill(other).text).length, 0, `${other}: duplicate block matching ${pattern} from ${path}`)
  return found[0]
}
const fill = (code, values = {}) =>
  Object.entries({ '<slug>': 's', '<N>': '2', '<thread_id>': 'thread-1', '<absolute path>': WORK, '<absolute path of the folder holding advisor-brief.md>': WORK, ...values })
    .reduce((text, [placeholder, value]) => text.split(placeholder).join(value), code)
const roles = (doc) => {
  rmSync(join(HOME, '.agent-config-studio'), { recursive: true, force: true })
  put(join(HOME, '.agent-config-studio/roles.json'), J({ version: 1, ...doc }))
}

/** Runs the snippet in a shell; returns each stub CLI's recorded argv, in call order. */
function run(shell, script) {
  rmSync(ARGV, { recursive: true, force: true }); mkdirSync(ARGV)
  const file = join(ROOT, 'snippet.sh')
  writeFileSync(file, script)
  const r = spawnSync(shell, [file], { cwd: WORK, env: { HOME, PATH, TMPDIR: ROOT }, encoding: 'utf8', timeout: 30_000 })
  assert.equal(r.error, undefined, String(r.error))
  assert.doesNotMatch(r.stderr, /jq: error|command not found|bad substitution|parse error|unknown (role|model family)/, `${shell}:\n${r.stderr}`)
  const calls = { claude: [], codex: [], grok: [] }
  for (const name of readdirSync(ARGV).sort()) {
    const { argv, stdin } = JSON.parse(readFileSync(join(ARGV, name), 'utf8'))
    argv.stdin = stdin
    calls[name.split('-')[0]].push(argv)
  }
  return calls
}
/** The effort an argv passes: its value, null when the flag is left out. An empty value is returned as ''. */
function effortIn(cli, argv) {
  if (cli === 'codex') {
    const setting = argv.find((a) => a.startsWith('model_reasoning_effort'))
    if (setting !== undefined) assert.equal(argv[argv.indexOf(setting) - 1], '-c', argv.join(' '))
    return setting === undefined ? null : setting.replace(/^model_reasoning_effort=?/, '')
  }
  const flag = cli === 'claude' ? '--effort' : '--reasoning-effort'
  return argv.includes(flag) ? argv[argv.indexOf(flag) + 1] ?? '' : null
}
const modelIn = (cli, argv) => argv[argv.indexOf(cli === 'claude' ? '--model' : '-m') + 1]
const promptOf = (cli, argv) => (cli === 'claude' ? argv.stdin : cli === 'codex' ? argv.at(-1) : argv[argv.indexOf('-p') + 1])
function assertPromptSent(cli, argv, text, label) {
  assert.equal(promptOf(cli, argv), text, `${label}: prompt equals ${J(text)}`)
  if (cli === 'claude') {
    assert.ok(argv.includes('-p'), `${label}: claude has -p`)
    assert.ok(!argv.some((a) => a.includes(text)), `${label}: claude prompt stays off argv`)
  }
}
/** The CLI an id runs on, stated here rather than read from the router under test. */
const cliOf = (id) => ({ claude: 'claude', gpt: 'codex', grok: 'grok', gemini: 'agy' })[id.split('-')[0]]
/** The one model call a snippet made: on `cli`, and on no other CLI. */
function onlyCall(calls, cli, label) {
  for (const name of ['claude', 'codex', 'grok']) assert.equal(calls[name].length, name === cli ? 1 : 0, `${label}: ${name} calls`)
  return calls[cli][0]
}

// A fresh, empty usage snapshot: a pick reads it (every member usable) instead of running the real usage reader.
const freshUsage = () => put(join(HOME, '.agent-config-studio/usage-snapshot.json'), J({ takenAt: Date.now(), seats: [] }))
// A builder on another CLI than this id's, so the Grade's cross-vendor pick keeps the judge role's first member.
const otherBuilder = (id) => (cliOf(id) === 'claude' ? 'sol' : 'opus')
const judgeId = () => models[JSON.parse(spawnSync(join(BIN, 'model-id'), ['--role', 'judge', '--json'], { env: { HOME, PATH }, encoding: 'utf8' }).stdout).family]
/**
 * The build skill's Grade: its pick, prompt and ask, run with the builder, the cross-vendor setting and the
 * orchestrator given. haiku, the default orchestrator, is in no judge role these tests set.
 */
const gradeScript = (body, builder, cross = 'prefer', orchestrator = 'haiku') =>
  `BUILDER=${builder}\nCROSS_FAMILY=${cross}\n${orchestrator === null ? '' : `ORCHESTRATOR=${orchestrator}\n`}${fill(block(body, /^PICK_ARGS=\(--pick judge --json\)/m))}\n`
// ask-model's own argv for each call, as the skill passed it, in call order: an empty --effort and no --effort look the same to the CLI.
const ASKED = join(ROOT, 'asked')
const recordAsks = (failFirst = 0) =>
  `ask-model() { n=$(( \${n:-0} + 1 )); printf '%s\\0' "$@" > ${J(ASKED)}.$n; [ "$n" = 1 ] && [ ${failFirst} != 0 ] && return ${failFirst}; command ask-model "$@"; }\n`
// Records each ask like recordAsks, but never runs the real ask-model: call n returns codes[n - 1], so a success is a
// stand-in exit 0 rather than a stub CLI's answer, which the Grade's --schema check would refuse.
const scriptAsks = (...codes) =>
  `ask-model() { n=$(( \${n:-0} + 1 )); printf '%s\\0' "$@" > ${J(ASKED)}.$n; case $n in ${codes.map((code, i) => `${i + 1}) return ${code} ;;`).join(' ')} esac; return 99; }\n`
const asks = () => readdirSync(ROOT).filter((f) => f.startsWith('asked.')).sort().map((f) => readFileSync(join(ROOT, f), 'utf8').split('\0').slice(0, -1))
const clearAsks = () => { for (const f of readdirSync(ROOT)) if (f.startsWith('asked.')) rmSync(join(ROOT, f)) }
const flagValue = (argv, flag) => (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] : null)

test('fixture: bash, the stub CLIs, model-id and jq are on the test PATH', () => {
  assert.ok(SHELLS.includes('/bin/bash'), 'bash runs the skills\' snippets')
  assert.ok(jq, 'jq is on PATH: the skills\' commands use it')
  const r = spawnSync('/bin/sh', ['-c', 'model-id --role builder --json | jq -r .role'], { env: { HOME, PATH }, encoding: 'utf8' })
  assert.equal(r.stdout.trim(), 'builder', r.stderr)
})

// ── build: each gate reads its own prompt; the builder's effort is never empty ──
function checkPromptReads(path) {
  for (const file of [path, ...references(path)]) {
    const text = skill(file).text
    assert.doesNotMatch(text, /cat builds\/<slug>\/grade-prompt\.md/, `${file}: no gate reads the Grade prompt by a fixed name`)
    assert.doesNotMatch(text, /\$\(cat [^)]*-prompt\.md/, file)
  }
}

test('build (codex): the Bounce runs on bounce-prompt.md and the Grade on grade-prompt.md, each on its role\'s model', () => {
  const codexSkill = skill('build/skills/codex/build/gates.md')
  const setup = block(codexSkill, /^GATE=bounce/m)
  const bounce = block(codexSkill, /^ask-model --role advisor/m).split('\n').find((line) => line.startsWith('ask-model --role advisor '))
  assert.match(bounce, /# GATE=bounce$/, 'the advisor line is the bounce')
  checkPromptReads(codexSkill.path)
  // Fresh defaults, then roles that put the two gates on the other two CLIs.
  for (const doc of [null, { roles: { advisor: { use: ['sol'] }, judge: { use: ['grok'] } } }]) {
    roles(doc)
    freshUsage()
    for (const shell of SHELLS) {
      for (const [gate, role, own, other] of [['bounce', 'advisor', 'THE BOUNCE PROMPT', 'THE GRADE PROMPT'], ['grade', 'judge', 'THE GRADE PROMPT', 'THE BOUNCE PROMPT']]) {
        put(join(WORK, 'builds/s/bounce-prompt.md'), 'THE BOUNCE PROMPT')
        put(join(WORK, 'builds/s/grade-prompt.md'), 'THE GRADE PROMPT')
        const id = models[JSON.parse(spawnSync(join(BIN, 'model-id'), ['--role', role, '--json'], { env: { HOME, PATH }, encoding: 'utf8' }).stdout).family]
        const ask = gate === 'bounce' ? `${fill(bounce)}\n` : gradeScript(codexSkill, otherBuilder(id))
        const cli = cliOf(id)
        const argv = onlyCall(run(shell, `${fill(setup.replace(/^GATE=bounce/m, `GATE=${gate}`))}\n${ask}`), cli, `${shell} ${gate} ${J(doc)}`)
        assertPromptSent(cli, argv, own, `${shell} ${gate}`)
        assert.ok(!promptOf(cli, argv).includes(other) && !argv.includes(other), `${shell} ${gate} never sends the other gate's prompt`)
        assert.equal(modelIn(cli, argv), id, `${shell} ${gate} runs the ${role} role's model`)
      }
    }
  }
})

test('build (claude): its gates send their own prompt files through ask-model, so the Bounce cannot get the Grade\'s', () => {
  const claudeSkill = skill('build/skills/claude/build/gates.md')
  checkPromptReads(claudeSkill.path)
  const bounce = block(claudeSkill, /^ask-model --role advisor/m).split('\n').find((line) => line.startsWith('ask-model --role advisor '))
  assert.match(bounce, /# Bounce$/, 'the advisor line is the Bounce')
  for (const doc of [null, { roles: { advisor: { use: ['sol'] }, judge: { use: ['grok'] } } }]) {
    roles(doc)
    freshUsage()
    for (const shell of SHELLS) {
      for (const [gate, role, own, other] of [['Bounce', 'advisor', 'THE BOUNCE PROMPT', 'THE GRADE PROMPT'], ['Grade', 'judge', 'THE GRADE PROMPT', 'THE BOUNCE PROMPT']]) {
        put(join(WORK, 'builds/s/bounce-prompt.md'), 'THE BOUNCE PROMPT')
        put(join(WORK, 'builds/s/grade-prompt.md'), 'THE GRADE PROMPT')
        const id = models[JSON.parse(spawnSync(join(BIN, 'model-id'), ['--role', role, '--json'], { env: { HOME, PATH }, encoding: 'utf8' }).stdout).family]
        const ask = gate === 'Bounce' ? `${fill(bounce)}\n` : gradeScript(claudeSkill, otherBuilder(id))
        const cli = cliOf(id)
        const argv = onlyCall(run(shell, ask), cli, `${shell} ${gate} ${J(doc)}`)
        assertPromptSent(cli, argv, own, `${shell} ${gate}`)
        assert.ok(!promptOf(cli, argv).includes(other) && !argv.includes(other), `${shell} ${gate} sends its own prompt only: ${argv.join(' ')}`)
        assert.equal(modelIn(cli, argv), id, `${shell} ${gate} runs the ${role} role's model`)
      }
    }
  }
})

test('build (claude): both cross-vendor calls use the named owner’s effort from its role or flavor and omit an empty effort', () => {
  const claudeSkill = skill('build/skills/claude/build/selection.md')
  const select = block(claudeSkill, /^if \[ -z "\$\{BUILDER_RECORD:-\}" \]/m)
  const restore = block(claudeSkill, /^BUILDER=\$\(jq -er/m)
  const launch = skill('build/skills/claude/build/launch.md')
  const effort = block(launch, /^EFFORT_FLAG=\(\)/m)
  const phase1 = block(launch, /^codex exec .*--sandbox workspace-write/m)
  const resume = block(launch, /^codex exec resume/m)
  const memberEffort = { roles: { builder: { use: [{ family: 'opus', effort: 'xhigh' }, 'sol'] } } }
  const cases = [
    ['fresh defaults: the first builder family takes the role effort', null, 'opus', '', 'medium'],
    ['fresh defaults: the second builder family takes the role effort too', null, 'sol', '', 'medium'],
    ['a member effort in the role wins', memberEffort, 'opus', '', 'xhigh'],
    ['the other member keeps the role effort', memberEffort, 'sol', '', 'medium'],
    ['a role effort beats the flavor effort', { flavor: { sol: { effort: 'low' } } }, 'sol', '', 'medium'],
    ['no role effort: a later member takes its flavor effort', { roles: { builder: { effort: null } }, flavor: { sol: { effort: 'high' } } }, 'sol', '', 'high'],
    ['no role effort and no flavor effort: the flag is left out', { roles: { builder: { effort: null } } }, 'sol', '', null],
    ['an effort the user named wins', null, 'sol', 'max', 'max'],
  ]
  for (const shell of SHELLS) {
    for (const [label, doc, family, named, expected] of cases) {
      roles(doc)
      const script = `NAMED_BUILDER=${family}\nNAMED_EFFORT=${named}\nEXCLUDED=()\n${select}\n${restore}\n`
      const selected = spawnSync(shell, ['-ec', `${script}printf '%s\\n' "$BUILDER_RECORD"`], { env: { HOME, PATH }, encoding: 'utf8' })
      assert.equal(selected.status, 0, `${shell} ${label}: ${selected.stderr}`)
      const owner = JSON.parse(selected.stdout)
      assert.equal(owner.family, family, `${shell} ${label}`)
      assert.equal(owner.id, models[family], `${shell} ${label}`)
      assert.equal(owner.effort, expected ?? '', `${shell} ${label}`)
      if (cliOf(owner.id) !== 'codex') continue  // The native Claude route does not start a Codex worker.
      const worker = `BRIEF_FILE=brief.md\nPHASE_RESULT=result.md\nTHREAD_ID=thread-1\n`
      put(join(WORK, 'brief.md'), 'Test brief')
      const { codex } = run(shell, [script, worker, effort, phase1, resume].join('\n'))
      assert.equal(codex.length, 2, `${shell} ${label}: phase 1 and the resume`)
      for (const argv of codex) {
        assert.equal(effortIn('codex', argv), expected, `${shell} ${label}: ${argv.join(' ')}`)
        assert.equal(modelIn('codex', argv), models[family], `${shell} ${label}`)
      }
    }
  }
})

// ── second-opinion and advisor: a role member's effort from its role, any other family's from its flavor ──
/** The family's one model call, on its id's CLI, at the expected effort (null: no effort flag). Returns its argv. */
function expectEfforts(shell, label, calls, family, expected) {
  const cli = cliOf(models[family])
  const argv = onlyCall(calls, cli, `${shell} ${label}`)
  assert.equal(effortIn(cli, argv), expected, `${shell} ${label}: ${cli} ${argv.join(' ')}`)
  assert.equal(modelIn(cli, argv), models[family], `${shell} ${label}: ${cli} model`)
  return argv
}

for (const harness of ['claude', 'codex']) {
  test(`second-opinion (${harness}): each family's effort comes from its role, else its flavor; none set leaves the flag out`, () => {
    const body = skill(`second-opinion/skills/${harness}/second-opinion/SKILL.md`)
    assert.doesNotMatch(body.text, /effort with `model-id --flavor <family>`/)
    // The block resolves the effort and asks; the test writes the prompt into the file it names, as the skill says.
    const ask = block(body, /^family=<family>/m).replace(/^ask-model /m, `printf 'THE PROMPT' > "$PROMPT_FILE"\nask-model `)
    const cases = [
      ['fresh defaults: the advisor role family', null, 'fable', 'high'],
      ['fresh defaults: the advisor role second opinion', null, 'astra', 'high'],
      ['fresh defaults: a family in no role, with no flavor effort', null, 'opus', null],
      ['a reviewer member effort', { roles: { reviewer: { use: ['astra', { family: 'grok', effort: 'xhigh' }] } } }, 'grok', 'xhigh'],
      ['a later reviewer family takes the role effort over its flavor', { roles: { reviewer: { use: ['astra', 'sol'], effort: 'medium' } }, flavor: { sol: { effort: 'low' } } }, 'sol', 'medium'],
      ['a later reviewer family with no role effort takes its flavor', { roles: { reviewer: { use: ['astra', 'sol'], effort: null } }, flavor: { sol: { effort: 'low' } } }, 'sol', 'low'],
      ['the second opinion\'s own effort', { roles: { advisor: { alt: { family: 'astra', effort: 'xhigh' } } } }, 'astra', 'xhigh'],
      ['a family in no role takes its flavor effort', { flavor: { terra: { effort: 'max' } } }, 'terra', 'max'],
      ['no effort anywhere: the flag is left out', { roles: { advisor: { effort: null } } }, 'fable', null],
    ]
    for (const shell of SHELLS) {
      for (const [label, doc, family, expected] of cases) {
        roles(doc)
        const argv = expectEfforts(shell, label, run(shell, `${fill(ask, { '<family>': family })}\n`), family, expected)
        assertPromptSent(cliOf(models[family]), argv, 'THE PROMPT', `${shell} ${label}`)
      }
    }
  })

  test(`advisor (${harness}): advisor, second and a named family each get their own effort; none set leaves the flag out`, () => {
    const body = skill(`advisor/skills/${harness}/advisor/SKILL.md`)
    assert.doesNotMatch(body.text, /effort from `model-id --flavor <family>`\)/)
    const invoke = block(body, /^METHOD=advisor/m)
    const own = { roles: { advisor: { use: [{ family: 'fable', effort: 'max' }], alt: { family: 'astra', effort: 'medium' } } } }
    const cases = [
      ['fresh defaults: advisor', null, 'advisor', 'fable', 'high'],
      ['fresh defaults: second', null, 'second', 'astra', 'high'],
      ['fresh defaults: a named family with no flavor effort', null, 'opus', 'opus', null],
      ['a named family with a flavor effort', { flavor: { opus: { effort: 'low' } } }, 'opus', 'opus', 'low'],
      ['advisor with its own member effort', own, 'advisor', 'fable', 'max'],
      ['second with its own effort', own, 'second', 'astra', 'medium'],
      ['no effort anywhere: the flag is left out', { roles: { advisor: { effort: null } } }, 'advisor', 'fable', null],
    ]
    for (const shell of SHELLS) {
      for (const [label, doc, method, family, expected] of cases) {
        roles(doc)
        const calls = run(shell, `${fill(invoke).replace(/^METHOD=advisor/m, `METHOD=${method}`)}\n`)
        const argv = expectEfforts(shell, label, calls, family, expected)
        const cli = cliOf(models[family])
        const expectedPrompt = readFileSync(join(WORK, 'advisor-prompt.md'), 'utf8')
        assert.ok(expectedPrompt.includes('THE CONTRACT'), `${shell} ${label}: advisor prompt carries the contract`)
        assertPromptSent(cli, argv, expectedPrompt, `${shell} ${label}`)
        if (cli === 'claude') assert.ok(!argv.some((a) => a.includes('THE CONTRACT')), `${shell} ${label}: claude contract stays off argv`)
      }
    }
  })
}

// ── build: the Grade runs the grader its pick chose, at that grader's effort in the judge role ──
for (const harness of ['claude', 'codex']) {
  test(`build (${harness}): the Grade runs the picked grader at its judge-role effort, and with none set passes no --effort`, () => {
    const body = skill(`build/skills/${harness}/build/gates.md`)
    // The codex copy's command reads $PROMPT_FILE, which its gate setup sets for GATE=grade.
    const setup = harness === 'codex' ? `${fill(block(body, /^GATE=bounce/m).replace(/^GATE=bounce/m, 'GATE=grade'))}\n` : ''
    // [label, roles, builder (null: one on another CLI than the role's first member), the graded family (null: the role's first), CLI effort]
    const distinct = { roles: { judge: { use: [{ family: 'fable', effort: 'low' }, { family: 'sol', effort: 'xhigh' }] } } }
    const cases = [
      ['fresh defaults: the judge role\'s effort', null, null, null, 'high'],
      ['a member effort in the judge role', { roles: { judge: { use: [{ family: 'sol', effort: 'xhigh' }] } } }, null, null, 'xhigh'],
      ['the first member, at its own effort', distinct, 'sol', 'fable', 'low'],
      ['the second member, picked past the builder\'s vendor, at its own effort, not the first\'s', distinct, 'opus', 'sol', 'xhigh'],
      ['no effort set for the grader: no --effort at all', { roles: { judge: { use: ['sol'], effort: null } }, flavor: { sol: { effort: null } } }, null, null, null],
    ]
    for (const shell of SHELLS) {
      for (const [label, doc, builder, graded, expected] of cases) {
        roles(doc)
        freshUsage()
        put(join(WORK, 'builds/s/bounce-prompt.md'), 'THE BOUNCE PROMPT')
        put(join(WORK, 'builds/s/grade-prompt.md'), 'THE GRADE PROMPT')
        const id = graded ? models[graded] : judgeId()
        const cli = cliOf(id)
        clearAsks()
        const argv = onlyCall(run(shell, `${setup}${recordAsks()}${gradeScript(body, builder ?? otherBuilder(id))}`), cli, `${shell} ${label}`)
        assert.equal(effortIn(cli, argv), expected, `${shell} ${label}: ${argv.join(' ')}`)
        assert.equal(modelIn(cli, argv), id, `${shell} ${label}: the picked grader's model`)
        const [asked, ...more] = asks()
        assert.equal(more.length, 0, `${shell} ${label}: one ask`)
        assert.equal(flagValue(asked, '--effort'), null, `${shell} ${label}: the skill passes ask-model no --effort; --effort-from judge decides`)
        assert.equal(flagValue(asked, '--effort-from'), 'judge', `${shell} ${label}`)
        assert.equal(flagValue(asked, '--family'), graded ?? JSON.parse(spawnSync(join(BIN, 'model-id'), ['--role', 'judge', '--json'], { env: { HOME, PATH }, encoding: 'utf8' }).stdout).family, `${shell} ${label}`)
        assertPromptSent(cli, argv, 'THE GRADE PROMPT', `${shell} ${label}`)
        assert.ok(!promptOf(cli, argv).includes('THE BOUNCE PROMPT') && !argv.includes('THE BOUNCE PROMPT'), `${shell} ${label}: the Grade's prompt only`)
      }
    }
  })
}

// ── build: under prefer the Grade skips the builder's vendor; with cross-vendor checks off it takes role order ──
for (const harness of ['claude', 'codex']) {
  test(`build (${harness}): the Grade's pick skips the builder's vendor under prefer and keeps role order under off`, () => {
    const body = skill(`build/skills/${harness}/build/gates.md`)
    const setup = harness === 'codex' ? `${fill(block(body, /^GATE=bounce/m).replace(/^GATE=bounce/m, 'GATE=grade'))}\n` : ''
    roles({ roles: { judge: { use: ['fable', 'sol'] } } })
    freshUsage()
    put(join(WORK, 'builds/s/grade-prompt.md'), 'THE GRADE PROMPT')
    for (const shell of SHELLS) {
      const prefer = onlyCall(run(shell, `${setup}${gradeScript(body, 'opus')}`), 'codex', `${shell} prefer`)
      assert.equal(modelIn('codex', prefer), models.sol, `${shell}: an opus builder is graded on another vendor`)
      const off = onlyCall(run(shell, `${setup}${gradeScript(body, 'opus', 'off')}`), 'claude', `${shell} off`)
      assert.equal(modelIn('claude', off), models.fable, `${shell}: with off, the judge role's first member`)
    }
  })
}

// ── build: the Grade picks, then writes the grader's identity into its prompt, then asks; a replacement re-writes it ──
const CONTRACT = '{"family":"<resolved grader family>","model":"<resolved model id>","criteria":[]}'
const contractFor = (family) => `THE GRADE PROMPT\n{"family":"${family}","model":"${models[family]}","criteria":[]}`
for (const harness of ['claude', 'codex']) {
  test(`build (${harness}): the Grade prompt carries the picked grader's family and id, and a replacement pick's own`, () => {
    const body = skill(`build/skills/${harness}/build/gates.md`)
    const code = block(body, /^PICK_ARGS=\(--pick judge --json\)/m).split('\n')
    const at = (pattern) => code.findIndex((line) => pattern.test(line))
    assert.ok(at(/^pick_grader \|\| exit 2$/) > 0 && at(/^pick_grader \|\| exit 2$/) < at(/^ask-model /), 'the pick and its prompt come before the ask')
    assert.ok(at(/^  pick_grader --exclude "\$family"/) < code.findIndex((line, i) => i > at(/^  pick_grader --exclude/) && /^  ask-model /.test(line)), 'the replacement pick and its prompt come before its ask')
    const setup = harness === 'codex' ? `${fill(block(body, /^GATE=bounce/m).replace(/^GATE=bounce/m, 'GATE=grade'))}\n` : ''
    roles({ roles: { judge: { use: ['fable', 'sol'] } } })
    freshUsage()
    for (const shell of SHELLS) {
      put(join(WORK, 'builds/s/grade-prompt.md'), `THE GRADE PROMPT\n${CONTRACT}`)
      const first = onlyCall(run(shell, `${setup}${gradeScript(body, 'sol')}`), 'claude', `${shell} first pick`)
      assertPromptSent('claude', first, contractFor('fable'), `${shell} first pick`)
      assert.equal(readFileSync(join(WORK, 'builds/s/grade-prompt.md'), 'utf8'), `THE GRADE PROMPT\n${CONTRACT}`, `${shell}: the written prompt keeps its placeholders`)
      // The first grader's call fails (4): the replacement pick skips it and its prompt names the replacement.
      for (const failure of [3, 4]) {
        clearAsks()
        const calls = run(shell, `${setup}${recordAsks(failure)}${gradeScript(body, 'sol')}`)
        const [failed, replaced, ...more] = asks()
        assert.equal(more.length, 0, `${shell} ${failure}: one replacement`)
        assert.deepEqual([flagValue(failed, '--family'), flagValue(replaced, '--family')], ['fable', 'sol'], `${shell} ${failure}`)
        assert.equal(readFileSync(join(WORK, flagValue(failed, '--prompt-file')), 'utf8'), contractFor('fable'), `${shell} ${failure}: the first prompt`)
        const again = onlyCall(calls, 'codex', `${shell} ${failure}: the replacement`)
        assert.equal(modelIn('codex', again), models.sol)
        assertPromptSent('codex', again, contractFor('sol'), `${shell} ${failure}: the replacement's prompt names it`)
      }
    }
  })
}

// ── build: the Grade block's exit status is the last ask's, so a caller in a later shell call can branch on it ──
for (const harness of ['claude', 'codex']) {
  test(`build (${harness}): the Grade block exits with the last ask's code, the replacement's when the first fails with 3 or 4`, () => {
    const body = skill(`build/skills/${harness}/build/gates.md`)
    const setup = harness === 'codex' ? `${fill(block(body, /^GATE=bounce/m).replace(/^GATE=bounce/m, 'GATE=grade'))}\n` : ''
    roles({ roles: { judge: { use: ['fable', 'sol'] } } })
    freshUsage()
    put(join(WORK, 'builds/s/grade-prompt.md'), `THE GRADE PROMPT\n${CONTRACT}`)
    // [label, each ask's code in call order, the block's exit status, the families asked]
    const cases = [
      ['the first ask answers', [0], 0, ['fable']],
      ['the first fails with 4, the replacement answers', [4, 0], 0, ['fable', 'sol']],
      ['the first fails with 3, the replacement fails with 4', [3, 4], 4, ['fable', 'sol']],
      ['both asks fail with 4', [4, 4], 4, ['fable', 'sol']],
      ['the first fails with 2: no replacement', [2], 2, ['fable']],
    ]
    for (const shell of SHELLS) {
      for (const [label, codes, status, families] of cases) {
        clearAsks()
        const r = runSnippet(shell, `${setup}${scriptAsks(...codes)}${gradeScript(body, 'sol')}`)
        assert.equal(r.error, undefined, String(r.error))
        assert.equal(r.status, status, `${shell} ${label}:\n${r.stderr}`)
        assert.deepEqual(asks().map((a) => flagValue(a, '--family')), families, `${shell} ${label}: the asks made`)
      }
    }
  })
}

// ── build: the Grade never picks the family that orchestrated the build, whatever the judge role's notes say ──
for (const harness of ['claude', 'codex']) {
  test(`build (${harness}): the Grade's pick excludes the orchestrator's family, the replacement pick too`, () => {
    const body = skill(`build/skills/${harness}/build/gates.md`)
    const setup = harness === 'codex' ? `${fill(block(body, /^GATE=bounce/m).replace(/^GATE=bounce/m, 'GATE=grade'))}\n` : ''
    roles({ roles: { judge: { use: ['fable', 'sol', 'grok'] } } })
    freshUsage()
    put(join(WORK, 'builds/s/grade-prompt.md'), 'THE GRADE PROMPT')
    for (const shell of SHELLS) {
      const off = onlyCall(run(shell, `${setup}${gradeScript(body, 'opus', 'off', 'fable')}`), 'codex', `${shell} off`)
      assert.equal(modelIn('codex', off), models.sol, `${shell}: the orchestrator, first in role order, is skipped`)
      clearAsks()
      run(shell, `${setup}${recordAsks(4)}${gradeScript(body, 'opus', 'off', 'fable')}`)
      assert.deepEqual(asks().map((a) => flagValue(a, '--family')), ['sol', 'grok'], `${shell}: the replacement skips the orchestrator too`)
      // No orchestrator named: no pick and no model call.
      clearAsks()
      const none = run(shell, `${setup}${recordAsks()}${gradeScript(body, 'opus', 'off', null)}`)
      assert.deepEqual([none.claude.length, none.codex.length, none.grok.length, asks().length], [0, 0, 0, 0], `${shell}: no ORCHESTRATOR, no Grade`)
    }
  })
}

// ── the advisor's second opinion with no effort set passes no effort flag at all ──
for (const harness of ['claude', 'codex']) {
  test(`advisor (${harness}): the second opinion with no effort set passes no --effort`, () => {
    const advisor = fill(block(skill(`advisor/skills/${harness}/advisor/SKILL.md`), /^METHOD=advisor/m).replace(/^METHOD=advisor/m, 'METHOD=second'))
    // ask-model's own argv, as the skill passed it: an empty --effort and no --effort look the same to the CLI.
    const asked = join(ROOT, 'ask-model.argv')
    const record = `ask-model() { printf '%s\\0' "$@" > ${J(asked)}; command ask-model "$@"; }\n`
    roles({ roles: { advisor: { effort: null } } })
    const role = JSON.parse(spawnSync(join(BIN, 'model-id'), ['--role', 'advisor', '--json'], { env: { HOME, PATH }, encoding: 'utf8' }).stdout)
    assert.equal(role.altEffort, '', 'no own, role or flavor effort: the resolver gives an empty altEffort')
    for (const shell of SHELLS) {
      const result = {}
      for (const [name, script] of [['advisor', advisor]]) {
        put(join(WORK, 'builds/s/bounce-prompt.md'), 'THE BOUNCE PROMPT')
        put(join(WORK, 'builds/s/grade-prompt.md'), 'THE GRADE PROMPT')
        rmSync(asked, { force: true })
        const argv = expectEfforts(shell, `${name}: no effort set for the second opinion`, run(shell, `${record}${script}\n`), role.alt, null)
        const askArgv = readFileSync(asked, 'utf8').split('\0').slice(0, -1)
        result[name] = { askModelEffort: askArgv.includes('--effort') ? askArgv[askArgv.indexOf('--effort') + 1] : null, cliEffort: effortIn(cliOf(models[role.alt]), argv) }
      }
      assert.deepEqual(result.advisor, { askModelEffort: null, cliEffort: null }, `${shell}: the advisor passes no --effort at all, not an empty one`)
    }
  })
}

// ── the shared effort rule gives the answers the skills' own jq gave before it (39fc63d) ──
// The second-opinion skill's lookup as it was, the oracle: the family's effort in the advisor role, else the reviewer
// role, else (ask-model with no --effort) its flavor effort.
const OLD_SECOND_OPINION_EFFORT = `role_effort() {
  model-id --role "$1" --json | jq -r --arg f "$2" '
    [(.members // [])[] | select(.family == $f) | .effort][0]
    // (if .alt == $f then .altEffort
        elif .family == $f or ((.provenance.effort == "default" or .provenance.effort == "user") and any(.use[]; . == $f))
        then .effort else null end) // empty'
}
effort=$(role_effort advisor "$family"); [ -n "$effort" ] || effort=$(role_effort reviewer "$family")
[ -n "$effort" ] || effort=$(model-id --flavor "$family" --json | jq -r '.flavor.effort // empty')
printf '%s' "$effort"`
for (const harness of ['claude', 'codex']) {
  test(`second-opinion (${harness}): --effort-from gives the effort the old jq gave, a cleared advisor effort included`, () => {
    const ask = block(skill(`second-opinion/skills/${harness}/second-opinion/SKILL.md`), /^family=<family>/m).replace(/^ask-model /m, `printf 'THE PROMPT' > "$PROMPT_FILE"\nask-model `)
    const cases = [
      [null, ['fable', 'astra', 'opus', 'sol', 'terra']],
      [{ roles: { reviewer: { use: ['astra', { family: 'grok', effort: 'xhigh' }] } } }, ['grok', 'astra']],
      [{ roles: { reviewer: { use: ['astra', 'sol'], effort: 'medium' } }, flavor: { sol: { effort: 'low' } } }, ['sol', 'astra']],
      [{ roles: { reviewer: { use: ['astra', 'sol'], effort: null } }, flavor: { sol: { effort: 'low' } } }, ['sol', 'astra']],
      [{ roles: { advisor: { alt: { family: 'astra', effort: 'xhigh' } } } }, ['astra', 'fable']],
      [{ flavor: { terra: { effort: 'max' } } }, ['terra']],
      [{ roles: { advisor: { effort: null } } }, ['fable', 'astra']],
      // The overlap: advisor's effort cleared, so its alt astra has none there, and the reviewer role's applies.
      [{ roles: { advisor: { effort: null }, reviewer: { use: ['astra', 'sol'], effort: 'low' } } }, ['astra', 'sol', 'fable']],
    ]
    for (const shell of SHELLS) {
      for (const [doc, families] of cases) {
        roles(doc)
        for (const family of families) {
          const old = spawnSync(shell, ['-c', OLD_SECOND_OPINION_EFFORT], { env: { HOME, PATH, family }, encoding: 'utf8' })
          assert.equal(old.status, 0, old.stderr)
          const label = `${J(doc)} ${family}`
          expectEfforts(shell, label, run(shell, `${fill(ask, { '<family>': family })}\n`), family, old.stdout || null)
        }
      }
    }
    roles({ roles: { advisor: { effort: null } } })
    expectEfforts(SHELLS[0], 'the cleared-advisor overlap', run(SHELLS[0], `${fill(ask, { '<family>': 'astra' })}\n`), 'astra', 'high')
  })
}

test('the build skill’s direct effort lookup ignores the builder alt and retains flavor fallback outside the lineup', () => {
  const claudeSkill = skill('build/skills/claude/build/selection.md')
  const select = block(claudeSkill, /^if \[ -z "\$\{BUILDER_RECORD:-\}" \]/m)
  const lookup = select.split('\n').find((line) => line.includes('model-id --effort'))
  assert.match(lookup, /--role builder --no-alt/)
  for (const shell of SHELLS) {
    for (const [doc, expected] of [
      [{ flavor: { terra: { effort: 'low' } } }, 'low'],
      [null, ''],
      [{ roles: { builder: { alt: { family: 'terra', effort: 'xhigh' } } }, flavor: { terra: { effort: 'low' } } }, 'low'],
    ]) {
      roles(doc)
      const result = spawnSync(shell, ['-ec', `BUILDER=terra\nEFFORT=\n${lookup}\nprintf '%s\\n' "$EFFORT"`], { env: { HOME, PATH }, encoding: 'utf8' })
      assert.equal(result.status, 0, result.stderr)
      assert.equal(result.stdout.trim(), expected, `${shell}: a family outside use takes its flavor effort`)
    }
  }
})

// ── build: both Grade calls ask for the shipped verdict schema, through each CLI's own structured-output flag ──
for (const harness of ['claude', 'codex']) {
  test(`build (${harness}): the Grade asks with --schema, the grade.schema.json installed beside the skill`, () => {
    const body = skill(`build/skills/${harness}/build/gates.md`)
    const shipped = readFileSync(join(PACKS, 'build/skills', harness, 'build/grade.schema.json'), 'utf8')
    assert.equal(shipped, readFileSync(join(PACKS, 'build/skills', harness === 'claude' ? 'codex' : 'claude', 'build/grade.schema.json'), 'utf8'), 'both twins ship the same schema')
    const schema = JSON.parse(shipped)
    // The shape --log-grade accepts: these keys and no others; vendor, effort and severity are left to it.
    assert.deepEqual(Object.keys(schema.properties).sort(), ['criteria', 'family', 'findings', 'model'])
    assert.deepEqual(Object.keys(schema.properties.criteria.items.properties).sort(), ['criterion', 'evidence', 'id', 'verdict'])
    assert.deepEqual(schema.properties.criteria.items.properties.verdict.enum, ['PASS', 'FAIL'])
    assert.deepEqual(Object.keys(schema.properties.findings.items.properties).sort(), ['evidence', 'file', 'impact', 'issue', 'likelihood', 'line', 'protected', 'trigger'])
    const installed = join(HOME, harness === 'claude' ? '.claude' : '.codex', 'skills/build/grade.schema.json')
    const setup = harness === 'codex' ? `${fill(block(body, /^GATE=bounce/m).replace(/^GATE=bounce/m, 'GATE=grade'))}\n` : ''
    // Fresh defaults put the judge on claude; these roles put it on codex and grok.
    for (const doc of [null, { roles: { judge: { use: ['sol'] } } }, { roles: { judge: { use: ['grok'] } } }]) {
      roles(doc)
      freshUsage()
      put(installed, shipped)
      put(join(WORK, 'builds/s/grade-prompt.md'), 'THE GRADE PROMPT')
      {
        const id = judgeId()
        for (const shell of SHELLS) {
          const label = `${shell} the Grade ${J(doc)}`
          const argv = onlyCall(run(shell, `${setup}${gradeScript(body, otherBuilder(id))}`), cliOf(id), label)
          assert.equal(modelIn(cliOf(id), argv), id, `${label}: the role's model`)
          assertPromptSent(cliOf(id), argv, 'THE GRADE PROMPT', label)
          if (cliOf(id) === 'codex') assert.equal(argv[argv.indexOf('--output-schema') + 1], installed, `${label}: codex gets the file`)
          else assert.deepEqual(JSON.parse(argv[argv.indexOf('--json-schema') + 1]), schema, `${label}: the schema's JSON`)
        }
      }
    }
  })
}

// ── the merge and cross-vendor settings, said one way in every shipped text ──
const MERGE_RULE = "Agents merge only through merge.mjs, which follows the review gate's merge policy (default off: the operator merges). Never gh pr merge, auto-merge or the merge button."
const CROSS_RULE = "Cross-vendor checks follow the review gate's crossFamily setting (default prefer: another vendor when available, never a blocker; the run names who checked and why)."
const shipped = (path) => readFileSync(join(PACKAGE, path), 'utf8')
const shippedFiles = (entry) => entry.endsWith('/SKILL.md')
  ? [entry, ...references(entry.slice('packs/'.length)).map(file => join('packs', file))]
  : [entry]
const SKILLS = (name, pack = 'review-gate') => ['claude', 'codex'].map((h) => `packs/${pack}/skills/${h}/${name}/SKILL.md`)

test('text: every shipped text that speaks of merging or cross-vendor checks says it the one way, and none forbids what the settings allow', () => {
  const mergeFiles = [...SKILLS('code-review'), ...SKILLS('pr-review'), ...SKILLS('build', 'build'), 'packs/review-gate/instructions/review-gate.md']
  const crossFiles = [...SKILLS('code-review'), ...SKILLS('build', 'build'), 'packs/review-gate/instructions/review-gate.md']
  for (const f of mergeFiles) assert.ok(shipped(f).includes(MERGE_RULE), `${f}: the merge wording`)
  for (const f of crossFiles) assert.ok(shipped(f).includes(CROSS_RULE), `${f}: the cross-vendor wording`)
  for (const f of new Set([...mergeFiles, ...crossFiles].flatMap(shippedFiles))) {
    const text = shipped(f).split(MERGE_RULE).join('')
    for (const banned of [/driver alone merges/i, /only the operator merges/i, /never merge, never push/i, /the operator merges/i, /operator's merge is the approval/i,
      /must .{0,40}another vendor/i, /different family always/i])
      assert.doesNotMatch(text, banned, `${f}: ${banned}`)
  }
  // The codex pr-review runs the agent merge step, as the claude one does.
  for (const f of SKILLS('pr-review')) assert.match(shipped(f), /node ~\/\.agent-config-studio\/review-gate\/merge\.mjs/, f)
  // Rule 5 is this exact line in both code-review skills.
  const RULE5 = '5. The PR body (`--summary`) lists, in order: "Acceptance criteria not met", deferred HIGHs, then all other deferred findings; `--deferred` lists them too. Agents merge only through merge.mjs, which follows the review gate\'s merge policy (default off: the operator merges). Never gh pr merge, auto-merge or the merge button. The merge is the approval, and the operator can send the branch back.'
  const rule5 = (text) => text.split('\n').find((l) => l.startsWith('5. The PR body'))
  for (const f of SKILLS('code-review')) assert.equal(rule5(shipped(f)), RULE5, f)
})

test('build: the Grade reads the review gate\'s crossFamily, prefer when no review gate answers', () => {
  if (!existsSync(join(BIN, 'node'))) symlinkSync(process.execPath, join(BIN, 'node'))
  for (const harness of ['claude', 'codex']) {
    const code = block(skill(`build/skills/${harness}/build/gates.md`), /--cross-family/)
    const probe = `${fill(code)}\necho "CROSS=$CROSS_FAMILY" >&2\n`
    const cross = (shell) => {
      writeFileSync(join(ROOT, 'snippet.sh'), probe)
      const r = spawnSync(shell, [join(ROOT, 'snippet.sh')], { cwd: WORK, env: { HOME, PATH, TMPDIR: ROOT }, encoding: 'utf8', timeout: 30_000 })
      return /CROSS=(\S*)/.exec(r.stderr)?.[1]
    }
    for (const shell of SHELLS) {
      rmSync(join(HOME, '.agent-config-studio/review-gate'), { recursive: true, force: true })
      assert.equal(cross(shell), 'prefer', `${harness} ${shell}: no review gate installed`)
      put(join(HOME, '.agent-config-studio/review-gate/review.mjs'), readFileSync(join(PACKS, 'review-gate/runtime/review.mjs'), 'utf8'))
      put(join(HOME, '.agent-config-studio/review-gate/context-pass.mjs'), readFileSync(join(PACKS, 'review-gate/runtime/context-pass.mjs'), 'utf8'))
      put(join(HOME, '.agent-config-studio/review-gate/config.json'), J({ crossFamily: 'off' }))
      assert.equal(cross(shell), 'off', `${harness} ${shell}: the home config's off`)
      put(join(HOME, '.agent-config-studio/review-gate/config.json'), J({}))
      assert.equal(cross(shell), 'prefer', `${harness} ${shell}: the default`)
    }
  }
})

// A stand-in runtime: an older copy that ignores unknown flags and runs a review, or one that answers.
const fakeRuntime = (path, body) => put(path, `const a = process.argv.slice(2)\n${body}\n`)
const runSnippet = (shell, code) => {
  writeFileSync(join(ROOT, 'snippet.sh'), code)
  return spawnSync(shell, [join(ROOT, 'snippet.sh')], { cwd: WORK, env: { HOME, PATH, TMPDIR: ROOT }, encoding: 'utf8', timeout: 30_000 })
}

test('build: CROSS_FAMILY is prefer unless the runtime supports --cross-family and answers prefer or off', () => {
  if (!existsSync(join(BIN, 'node'))) symlinkSync(process.execPath, join(BIN, 'node'))
  const runtime = join(HOME, '.agent-config-studio/review-gate/review.mjs')
  const cases = [
    ['an older copy that ignores the flag and reviews', "console.log('▶ reviewer · sol — pick=first'); console.log('off')", 'prefer'],
    ['a copy that supports it but answers something else', "if (a[0] === '--supports') process.exit(0); console.log('maybe')", 'prefer'],
    ['a copy that supports it and answers off', "if (a[0] === '--supports') process.exit(a[1] === '--cross-family' ? 0 : 1); console.log('off')", 'off'],
    ['a copy that does not support it', "if (a[0] === '--supports') process.exit(1); console.log('off')", 'prefer'],
  ]
  for (const harness of ['claude', 'codex']) {
    const code = block(skill(`build/skills/${harness}/build/gates.md`), /--cross-family/)
    for (const shell of SHELLS)
      for (const [what, body, want] of cases) {
        fakeRuntime(runtime, body)
        const r = runSnippet(shell, `${fill(code)}\necho "CROSS=$CROSS_FAMILY" >&2\n`)
        assert.equal(/CROSS=(.*)/.exec(r.stderr)?.[1], want, `${harness} ${shell}: ${what}\n${r.stderr}`)
      }
  }
})

test('pr-review: the agent merge step runs merge.mjs unless --tier-json says the policy is off, older runtimes included', () => {
  if (!existsSync(join(BIN, 'node'))) symlinkSync(process.execPath, join(BIN, 'node'))
  const runtime = join(ROOT, 'runtime.mjs'), marker = join(ROOT, 'merge-ran')
  put(join(HOME, '.agent-config-studio/review-gate/merge.mjs'), `import { writeFileSync } from 'node:fs'\nwriteFileSync(${J(marker)}, 'ran'); console.log('none')\n`)
  const cases = [
    ['policy off', { covered: true, tier: 'low', policy: 'off' }, false],
    ['policy standard', { covered: true, tier: 'low', policy: 'standard' }, true],
    ['an older runtime with no policy field', { covered: true, tier: 'low' }, true],
  ]
  for (const harness of ['claude', 'codex']) {
    const code = block(skill(`review-gate/skills/${harness}/pr-review/SKILL.md`), /review-gate\/merge\.mjs/)
    for (const shell of SHELLS)
      for (const [what, tier, ran] of cases) {
        rmSync(marker, { force: true })
        fakeRuntime(runtime, `if (a[0] === '--tier-json') console.log(${J(J(tier))})`)
        const r = runSnippet(shell, `SCRIPT=${J(runtime)}\n${fill(code)}\n`)
        assert.equal(existsSync(marker), ran, `${harness} ${shell}: ${what}\n${r.stderr}`)
      }
  }
})

for (const harness of ['claude', 'codex']) {
  test(`code-review (${harness}): the standalone lane lookup runs the installed script`, () => {
    const markdown = skill(`review-gate/skills/${harness}/code-review/SKILL.md`)
    const setup = block(markdown, /--code-only/).split('\n')[0]
    const command = markdown.text.match(/`(node [^`]+ --lane-json)`/)?.[1]
    assert.ok(command, 'the skill has a lane lookup command')
    put(join(HOME, '.agent-config-studio/review-gate/review.mjs'), 'console.log(JSON.stringify(process.argv.slice(2)))\n')
    for (const shell of SHELLS) {
      const r = spawnSync(shell, ['-c', `${setup}\n${command}`], {
        cwd: WORK, env: { HOME, PATH: `${dirname(process.execPath)}:${PATH}` }, encoding: 'utf8', timeout: 30_000,
      })
      assert.equal(r.status, 0, r.stderr)
      assert.equal(r.stdout.trim(), J(['--lane-json']), `${shell}: the installed script receives --lane-json`)
    }
  })
}

test('close once: pr-review runs the optional context pass before review and closes once, at the tip, in both harnesses', () => {
  for (const f of SKILLS('pr-review')) {
    const text = shipped(f)
    const order = text.slice(text.indexOf('```\n', text.indexOf('This skill owns the order')) + 4)
    const steps = order.slice(0, order.indexOf('```')).split('\n').map((l) => l.split(/\s+/)[0]).filter(Boolean)
    const required = ['CONTEXT', 'REVIEW', 'FIX', 'CHECK', 'CLOSE']
    assert.deepEqual(steps.filter((step) => required.includes(step)), required, f)
    assert.equal(steps.filter((s) => s === 'CLOSE').length, 1, f)
    assert.match(text, /^CONTEXT .*optional/im, f)
    assert.match(text, /--fix-check <review-id> --focus docs --context-commit/, f)
    assert.doesNotMatch(text, /docs-focus slice|--since-close "\$CLOSE_HEAD"/, f)
  }
  for (const f of [...SKILLS('code-review'), ...SKILLS('build', 'build'), ...SKILLS('pr-review'), 'packs/review-gate/instructions/review-gate.md'])
    assert.match(shipped(f), /close once, at the tip/i, f)
})

test('manifests: a /build tip gets the same single review, and the last Grade\'s criteria close after it marks its findings carried', () => {
  for (const f of SKILLS('pr-review')) {
    assert.match(shipped(f), /tip gets the same single review as any branch, run at the tip in this step: it reads the phase reviews' and Grades' open findings itself/, f)
    assert.match(shipped(f), /except the last Grade's criteria close, which marks its findings `carried`: run it after this review is recorded/, f)
  }
  for (const f of SKILLS('build', 'build')) assert.match(shipped(f), /The last phase's Grade gets a criteria close at the tip, after the tip review is recorded: its findings are `carried`/, f)
})

test('manifests: the skills state the coverage rule, the fix check\'s reads, its deferral policy and the unseen slice', () => {
  for (const f of SKILLS('code-review')) {
    const text = shipped(f)
    for (const phrase of ['in the read list of a prompt manifest', 'a record from before manifests covers nothing', 'What no pass read is unseen: a close lists it (`unseen`) and is partial',
      'Binary, oversize and submodule changes are named as not read and make the tier HIGH; they never block the push.',
      "A blocking or protected finding marked fixed needs the review's one fix check",
      'or whose files are back at their base state (the fix landed in another file, or restored them), needs only the asking',
      "A cited file too big for the fix check's prompt stays unread: run a fresh review at the tip without --code-only (as /pr-review runs it; rule 8), which is handed the unclosed review's open findings, or have the operator waive that finding."]) assert.ok(text.includes(phrase), `${f}: ${phrase}`)
  }
  for (const f of SKILLS('pr-review')) {
    const text = shipped(f)
    for (const phrase of ['--open-findings', 'a close lists what no pass read (`unseen`): slice exactly those files at the tip (`REVIEW_PATHS=…`) and close the slice.',
      'It reads the full change from the base of every file changed since the review that the review did not read, and of every file a finding cites; its security pass reads the owed ones'])
      assert.ok(text.includes(phrase), `${f}: ${phrase}`)
  }
  for (const f of [...SKILLS('pr-review'), ...SKILLS('code-review')]) {
    const text = shipped(f)
    assert.match(text, /defer every fix-check finding with a reason/i, f)
    assert.match(text, /only a HIGH introduced by the fix .* gets one more look/i, f)
    assert.match(text, /whatever that (?:look|slice)'s .* finds is deferred/i, f)
    for (const file of shippedFiles(f))
      assert.doesNotMatch(shipped(file), /fix it, defer it, and slice its files at the tip/i, file)
  }
})

test('close once: pr-review runs the fix check with the context commit; build and code-review name the last phase\'s review', () => {
  for (const f of SKILLS('pr-review')) assert.match(shipped(f), /--context-commit/, f)
  for (const f of [...SKILLS('build', 'build'), ...SKILLS('code-review')]) assert.match(shipped(f), /the last phase's review/, f)
})

test('x1: every review skill and the pack instructions run only the installed runtime, never a scripts/review.mjs in the checkout', () => {
  const files = [...SKILLS('code-review'), ...SKILLS('pr-review'), ...SKILLS('security-check'), ...SKILLS('build', 'build')]
  for (const f of files) {
    const entry = f.slice('packs/'.length)
    for (const file of [entry, ...references(entry)]) {
      const text = skill(file).text
      const sets = text.split('\n').filter((l) => /^\s*(REVIEW_)?SCRIPT=/.test(l))
      if (file === entry) assert.ok(sets.length >= 1, `${file}: sets the script`)
      for (const l of sets) assert.match(l, /^(REVIEW_)?SCRIPT="\$HOME\/\.agent-config-studio\/review-gate\/review\.mjs"$/, `${file}: ${l}`)
      assert.doesNotMatch(text, /scripts\/review\.mjs/, `${file}: names no checkout copy`)
      assert.doesNotMatch(text, /\[ -f "\$(REVIEW_)?SCRIPT" \]/, `${file}: no fallback probe`)
    }
  }
  const instructions = shipped('packs/review-gate/instructions/review-gate.md')
  assert.doesNotMatch(instructions, /scripts\/review\.mjs/)
  assert.match(instructions, /~\/\.agent-config-studio\/review-gate\/review\.mjs/)
})

test('build: both harness copies tell the orchestrator to run ask-model --record-build after a native subagent phase', () => {
  for (const harness of ['claude', 'codex']) {
    const body = skill(`build/skills/${harness}/build/SKILL.md`)
    const launch = skill(`build/skills/${harness}/build/launch.md`)
    // Codex also logs the headless Claude CLI outcome inside its exit handler.
    const recordBlock = block(launch, /^ask-model --record-build .*--outcome "\$OUTCOME"$/m)
    const commands = [launch.path, ...references(launch.path)].flatMap(file =>
      blocks(skill(file).text).flatMap(code => code.match(/ask-model --record-build/g) ?? []))
    assert.equal(commands.length, harness === 'codex' ? 2 : 1)
    const handler = harness === 'codex' ? block(launch, /^ask-model --record-build .* \|\| exit 2$/m) : null
    assert.match(body.text, /native .*subagent/i, `${harness}: names native subagent`)
    assert.match(recordBlock, /--outcome\b/, `${harness}: passes --outcome`)
    for (const shell of SHELLS) {
      rmSync(WORK, { recursive: true, force: true }); mkdirSync(WORK, { recursive: true })
      rmSync(join(HOME, '.agent-config-studio/review-log'), { recursive: true, force: true })
      const git = (...a) => {
        const g = spawnSync('/usr/bin/git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: WORK, env: { HOME, PATH, TMPDIR: ROOT }, encoding: 'utf8' })
        assert.equal(g.status, 0, g.stderr)
        return g.stdout.trim()
      }
      git('init', '-q', '-b', 'feat')
      put(join(WORK, 'file.txt'), 'base\n')
      git('add', 'file.txt'); git('commit', '-qm', 'base')
      const headBefore = git('rev-parse', 'HEAD')
      put(join(WORK, 'file.txt'), 'phase 1\n')
      git('add', 'file.txt'); git('commit', '-qm', 'phase 1')
      const headAfter = git('rev-parse', 'HEAD')
      put(join(WORK, 'brief.md'), 'Implement phase 1\n')
      const logFile = join(HOME, '.agent-config-studio/review-log/build-log.jsonl')
      for (const [outcome, expectedCompleted] of [['completed', true], ['failed', false], ['interrupted', false]]) {
        rmSync(logFile, { force: true })
        const calls = run(shell, `BUILDER=opus\nEFFORT=xhigh\nHEAD_BEFORE=${headBefore}\nBRIEF_FILE=brief.md\nOUTCOME=${outcome}\n${recordBlock}\n`)
        assert.deepEqual(calls, { claude: [], codex: [], grok: [] }, `${harness} ${shell} ${outcome}: no model CLI runs`)
        assert.ok(existsSync(logFile), `${harness} ${shell} ${outcome}: build-log.jsonl written`)
        const entries = readFileSync(logFile, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse)
        assert.equal(entries.length, 1, `${harness} ${shell} ${outcome}: one entry`)
        assert.equal(entries[0].route, 'native-subagent')
        assert.equal(entries[0].family, 'opus')
        assert.equal(entries[0].effort, 'xhigh')
        assert.equal(entries[0].outcome, outcome)
        assert.equal(entries[0].completed, expectedCompleted)
        assert.equal(entries[0].exitCode, null)
        assert.ok(!Object.hasOwn(entries[0], 'answerMissing'))
        assert.equal(entries[0].git.headBefore, headBefore)
        assert.equal(entries[0].git.headAfter, headAfter)
        assert.deepEqual(entries[0].git.commits, [{ sha: headAfter, subject: 'phase 1' }])
      }
      if (handler) {
        for (const [rc, expected] of [[0, 'completed'], [1, 'failed'], [130, 'interrupted'], [143, 'interrupted']]) {
          rmSync(logFile, { force: true })
          const result = runSnippet(shell, `BUILDER=opus\nEFFORT=xhigh\nHEAD_BEFORE=${headBefore}\nBRIEF_FILE=brief.md\nrc=${rc}\n${handler}\n`)
          assert.equal(result.status, rc, result.stderr)
          const entry = JSON.parse(readFileSync(logFile, 'utf8'))
          assert.equal(entry.outcome, expected)
          assert.equal(entry.completed, rc === 0)
          assert.equal(entry.git.headBefore, headBefore)
          assert.equal(entry.git.headAfter, headAfter)
        }
      }
      // Missing OUTCOME refuses rather than silently recording a completed build.
      rmSync(logFile, { force: true })
      const missing = runSnippet(shell, `BUILDER=opus\nEFFORT=xhigh\nHEAD_BEFORE=${headBefore}\nBRIEF_FILE=brief.md\n${recordBlock}\n`)
      assert.equal(missing.status, 64, `${harness} ${shell}: unset OUTCOME exits 64`)
      assert.ok(!existsSync(logFile), `${harness} ${shell}: unset OUTCOME writes no build log`)
    }
  }
})
