#!/usr/bin/env node
/**
 * review.mjs — single-pass code reviewer.
 *
 * A reviewer from the `reviewer` role in the model registry (`model-id --role reviewer`)
 * reviews the committed diff vs a base and emits STRUCTURED findings, each family at its
 * own flavor effort. Families whose CLI is not on PATH are skipped (one line names them);
 * no usable reviewer is a hard stop that names the fix, never a fallback to another vendor.
 * It is READ-ONLY: it does not fix, commit, or loop. The agent
 * that runs it reads the findings, shows them to the human, and applies whatever
 * fixes the human confirms — fixing happens in-context, not by re-spawning a model.
 *
 * Why no loop: the loop's cost is re-reviewing the whole diff after every fix and
 * re-spawning a fixer each round — that compounds to many minutes on a big diff.
 * One review + human-confirmed in-context fixes is ~one review's worth of time.
 *
 * USAGE
 *   node scripts/review.mjs ["what this branch was supposed to do"]   # reviewer picked from the pool
 *   REVIEW_REVIEWER=claude node scripts/review.mjs           # the Claude multi-agent team
 *   REVIEW_REVIEWER=grok node scripts/review.mjs             # a vendor (codex|claude|grok) or any registry family
 *   REVIEW_AUTHOR=<family|vendor> REVIEW_PICK=rotate node scripts/review.mjs
 *   REVIEW_EFFORT=xhigh node scripts/review.mjs               # raise codex reasoning for one run
 *   node scripts/review.mjs --show-config                     # resolved pool, pick and counts
 *   node scripts/review.mjs --log-outcome <reviews-ts> <confirmed> <rejected>
 *
 *   REVIEW_PICK=<classifier command> node scripts/review.mjs  # an optional local classifier picks on diff stats
 *   REVIEW_VERIFY=second-opinion node scripts/review.mjs      # another family CONFIRMs/REFUTEs HIGH+MEDIUM
 *
 * Every finding must quote the code it is about; a deterministic check confirms the quote is in
 * the file near the cited line, and findings that fail it are listed apart, never as findings.
 *
 * Every review appends a line to the review log (see logPath()); --log-outcome records which
 * findings held up, so the unranked pool can earn a ranking.
 *
 * OUTPUT: writes reviews/<ts>/code-review.md (human-readable) and prints the findings
 * as JSON after a `===FINDINGS_JSON===` marker for the calling agent to parse.
 * Reviews report findings; recording and close failures exit non-zero.
 */
import { spawn as spawnFile, spawnSync as spawnFileSync } from 'node:child_process'
import {
  accessSync,
  appendFileSync,
  constants,
  cpSync,
  existsSync,
  closeSync,
  linkSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { createHash, randomBytes } from 'node:crypto'
import { homedir, tmpdir, userInfo } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { AGENT as AGENT_INSTRUCTION_PATH, checkCommitRange } from './context-pass.mjs'

const COPY_PATH = fileURLToPath(import.meta.url)
console.error(`review.mjs · ${COPY_PATH} · head-aware copy`)

// Every helper named by its bare name (git, model-id, codex, claude, grok, ln, a classifier) runs from an
// absolute PATH entry only, so a `.` or empty entry never picks a repository's ./git or ./model-id. This is
// tools/ask-model.mjs which(), copied to keep the runtime standalone; with PATH unset, the spawn's own
// default. A helper that is not found fails the way a missing command does (ENOENT). Paths and shell
// strings pass through.
const isExecutable = (p) => {
  try {
    accessSync(p, constants.X_OK)
    return statSync(p).isFile()
  } catch {
    return false
  }
}
function which(name) {
  for (const dir of String(process.env.PATH ?? '/usr/bin:/bin').split(':'))
    if (isAbsolute(dir) && isExecutable(join(dir, name))) return join(dir, name)
  return null
}
const notFound = (name) =>
  Object.assign(new Error(`spawnSync ${name} ENOENT`), { errno: -2, code: 'ENOENT', syscall: `spawnSync ${name}`, path: name })
function spawnSync(command, args, options) {
  if ((Array.isArray(args) ? options : args)?.shell || String(command).includes('/')) return spawnFileSync(command, args, options)
  const bin = which(command)
  if (bin) return spawnFileSync(bin, args, options)
  return { error: notFound(command), status: null, signal: null, output: null, pid: 0, stdout: undefined, stderr: undefined }
}
function spawn(command, args, options) {
  const bin = String(command).includes('/') ? command : which(command)
  if (!bin) throw notFound(command)
  return spawnFile(bin, args, options)
}
const args = process.argv.slice(2)
const option = (flag) => {
  const at = flagAt(flag)
  if (at === -1) return null
  const value = args[at + 1]
  if (!value || value.startsWith('--')) throw new Error(`${flag} requires a value`)
  return value
}
// Eval mode (REVIEW_EVAL, which --eval sets on each case review it runs): no security pass, verify command or second
// opinion; the review logs to its own folder, and nothing that reads or writes the review gate's own records runs.
const EVAL_MODE = !!String(process.env.REVIEW_EVAL ?? '').trim()
const BUILD_FLAGS = ['--build-judgment', '--build-review', '--build-evidence']
const EVAL_REFUSED = ['--gate', '--close', '--summary', '--tier-json', '--lane-json', '--lane', '--deferred', '--fix-check', '--dispute', '--waive', '--log-grade', ...BUILD_FLAGS,
  '--recheck-of', '--log-outcome', '--slices', '--eval', '--security-worker', '--calibrate', '--noise-report', '--security-only', '--security-findings', '--open-findings', '--manifest']
// Git variables that move the repo, work tree or index away from the working directory: eval mode refuses them.
const GIT_LOCATION_VARS = ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES',
  'GIT_NAMESPACE', 'GIT_CEILING_DIRECTORIES', 'GIT_DISCOVERY_ACROSS_FILESYSTEM']
// The shadow reviewers and pickers were removed: their commands are unknown flags, a plain error and never a review.
const REMOVED_FLAGS = ['--shadow-run', '--shadow-report', '--pick-shadow-run', '--pick-report']
const removedFlag = args.find((a) => REMOVED_FLAGS.includes(a))
if (removedFlag) stop(`unknown flag ${removedFlag}`)
const VALUE_FLAGS = ['--security-worker', '--since', '--slices', '--jobs', '--plan', '--close', '--status', '--test-cmd', '--no-tests', '--fix-check', '--dispute', '--reason', '--evidence', '--waive', '--log-grade', '--recheck-of', '--remote', '--family', '--cases', '--timeout', '--repeat', '--supports', '--focus', '--context-commit', '--manifest', '--lane', ...BUILD_FLAGS]
// Every flag this copy reads. Anything else is refused: an older copy that ignored an unknown flag ran a full review in
// its place, so a skill asking for a mode this copy lacks gets an error, never a different command.
const KNOWN_FLAGS = [...VALUE_FLAGS, '--all', '--calibrate', '--code-only', '--deferred', '--eval', '--gate', '--log-outcome', '--noise-report',
  '--rubric', '--open-findings', '--security-findings', '--security-only', '--show-config', '--summary', '--tier-json', '--lane-json', '--yes', '--cross-family', '--fresh']
// The flags that pick a mode, with every value flag's value left out: a value is data, never a mode. --remote's value
// (a git remote name, from the pre-push hook) and --supports' (a flag name) may start with --; option() refuses any
// other value that does, so a --flag after any other value flag is a flag.
const ANY_VALUE = ['--remote', '--supports']
const MODE_ARGS = [], FLAG_AT = []
for (let i = 0; i < args.length; i++) {
  MODE_ARGS.push(args[i])
  FLAG_AT.push(i)
  if (VALUE_FLAGS.includes(args[i]) && i + 1 < args.length && (ANY_VALUE.includes(args[i]) || !args[i + 1].startsWith('--'))) i++
}
const hasFlag = (flag) => MODE_ARGS.includes(flag)
// The flag's own position in args, never a value that happens to spell it.
function flagAt(flag) {
  return FLAG_AT.find((i) => args[i] === flag) ?? -1
}
// --log-outcome takes positional values; none of them is a flag.
const unknownFlag = args.find((a, i) => a.startsWith('--') && !KNOWN_FLAGS.includes(a) && !VALUE_FLAGS.includes(args[i - 1]) && !args.slice(0, i).includes('--log-outcome'))
if (unknownFlag !== undefined) stop(`unknown flag ${unknownFlag}`)
// Reject combinations that would dispatch to a different command and silently lose the build contract.
const buildFlag = BUILD_FLAGS.find(hasFlag)
if (buildFlag) {
  const compatible = {
    '--build-judgment': [],
    '--build-review': ['--plan', '--lane', '--slices', '--jobs', '--focus', '--code-only'],
    '--build-evidence': ['--close', '--status', '--test-cmd', '--no-tests', '--lane'],
  }[buildFlag]
  const others = MODE_ARGS.filter((a) => a.startsWith('--') && a !== buildFlag && !compatible.includes(a))
  if (others.length) stop(`${buildFlag} cannot be combined with ${others.join(', ')}`)
  if (buildFlag === '--build-evidence' && !hasFlag('--close')) stop('--build-evidence requires --close')
  if (MODE_ARGS.filter((a) => a === buildFlag).length > 1) stop(`Supply ${buildFlag} once`)
}
// A copy can know both flags and still refuse the pair, so skills can probe a pair as one --supports value.
const KNOWN_PAIRS = ['--fix-check --focus', '--slices --build-review', '--close --build-evidence']
if (hasFlag('--supports')) process.exit([...KNOWN_FLAGS, ...KNOWN_PAIRS].includes(args[flagAt('--supports') + 1]) ? 0 : 1)
// --eval takes only its own flags: with --gate (or any other command) it would run instead of that command.
const EVAL_FLAGS = ['--eval', '--family', '--cases', '--timeout', '--repeat', '--jobs', '--fresh', '--yes']
if (hasFlag('--eval')) {
  const others = args.filter((a) => a.startsWith('--') && !EVAL_FLAGS.includes(a))
  if (others.length) stop(`--eval runs alone: it cannot be combined with ${others.join(', ')} (its flags: ${EVAL_FLAGS.slice(1).join(', ')}).`)
}

// --security-only takes only --plan and an intent: with --close, --gate or any other command, that command would run.
if (hasFlag('--security-only')) {
  const others = args.filter((a, i) => a.startsWith('--') && !['--security-only', '--plan'].includes(a) && args[i - 1] !== '--plan')
  if (others.length) stop(`--security-only runs alone: it cannot be combined with ${others.join(', ')} (it takes --plan and an intent).`)
}

// The push gate takes only --remote: with any other mode flag, that mode could answer in its place and pass the push.
if (hasFlag('--gate')) {
  const others = MODE_ARGS.filter((a) => a.startsWith('--') && !['--gate', '--remote'].includes(a))
  if (others.length) stop(`--gate runs alone: it cannot be combined with ${others.join(', ')} (it takes --remote <name>).`)
}

// ask-model --build sets ACS_BUILDER in its builder's env: every mode but --gate is the orchestrator's to run. --gate is
// the pre-push hook's check, which reads records and runs no model. A builder can unset the variable, so this stops a
// builder that forgot its brief, not one set on getting round it.
if (String(process.env.ACS_BUILDER ?? '').trim() && !hasFlag('--gate'))
  stop('You are running as a builder (ACS_BUILDER is set), and builders do not run reviews, fix checks, closes, disputes or grades: '
    + 'the orchestrator does that after you finish. Finish your task, commit your work, and report what you changed and checked.')

// ── User-configurable defaults (change the model WITHOUT editing this script) ──
// Resolution: env var > project .claude/review-config.json > ~/.agent-config-studio/review-gate/config.json
// > the older ~/.claude/review-config.json > built-in.
// security, merge and crossFamily keep the home config as a floor instead, set out where each is read.
// Edit that one small JSON file to switch reviewer/model/effort — see review-config.example.json.
// The repo file can come from the repository itself (committed, or added by a branch you check out), so
// the keys that run a command or reach git as an argument, and coverageExempt and coverageExemptDefaults (they would
// let a branch exempt its own code from review), count there only while git doesn't track it and no symlink leads to it: a clone or checkout only
// ever adds tracked files and links. Env and the home configs always count.
let gateConfigError
const COMMAND_KEYS = ['verifyCmd', 'classifier', 'base']
// watch opens a pane in your terminal, and testTimeoutMinutes bounds the close: a branch you check out must not turn the one on or lift the other.
const OWN_FILE_KEYS = [...COMMAND_KEYS, 'coverageExempt', 'coverageExemptDefaults', 'grokMcpAllow', 'watch', 'testTimeoutMinutes']
// Set when the repo file failed that check: its `pick` may name a family, never a command to run.
let REPO_PICK_UNTRUSTED = false
// Whether the loaded config may turn crossFamily off: the home config, or a repo file git doesn't track.
let CONFIG_CROSS_TRUSTED = false
const sameFile = (a, b) => {
  try {
    return realpathSync(a) === realpathSync(b)
  } catch {
    return false
  }
}
// The path as named must have no symlink on it: a tracked `.claude -> cfg` link serves a tracked file under a
// name git does not track. The real path, spelled as the disk stores it (a tracked `.CLAUDE/` answers for
// `.claude/` on a case-insensitive disk), and every folder above it in the work tree must not be tracked either.
function repoFileIsOwn(p, homes) {
  if (homes.some((home) => sameFile(p, home))) return true // a dotfiles repo at HOME: this is the home config
  const parts = p.split(sep)
  try {
    if (parts.some((_, i) => lstatSync(parts.slice(0, i + 1).join(sep)).isSymbolicLink())) return false
  } catch {
    return false
  }
  const tracked = spawnSync('git', ['ls-files', '--error-unmatch', '--', p], { stdio: 'ignore' })
  if (tracked.error || tracked.status !== 1) return false // 1: inside a work tree, and git doesn't track it
  let rel, top
  try {
    const t = spawnSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' })
    if (t.error || t.status !== 0) return false
    top = realpathSync.native(t.stdout.trim())
    rel = relative(top, realpathSync.native(p))
  } catch {
    return false
  }
  if (!rel || isAbsolute(rel) || rel === '..' || rel.startsWith(`..${sep}`)) return false
  const steps = rel.split(sep)
  const real = steps.map((_, i) => steps.slice(0, i + 1).join('/'))
  const listed = spawnSync('git', ['-C', top, 'ls-files', '-z', '--full-name', '--', ...real.map((r) => `:(literal)${r}`)], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
  if (listed.error || listed.status !== 0) return false
  const entries = new Set(listed.stdout.split('\0'))
  return !real.some((r) => entries.has(r))
}
function withoutRepoCommands(config, p, homes) {
  // A key that is present counts, whatever its value: a blank verifyCmd still runs a shell that passes.
  const keys = OWN_FILE_KEYS.filter((k) => Object.hasOwn(config, k))
  const pick = String(config.pick ?? '').trim().toLowerCase()
  const pickMayRun = pick !== '' && pick !== 'first' && pick !== 'rotate'
  const hasMerge = Object.hasOwn(config, 'merge')
  const hasSecurity = Object.hasOwn(config, 'security')
  // The repo file stands in for the home config, so a tracked one, even {}, would drop the home's own-file keys
  // (coverageExemptDefaults: false among them) unless they are carried over.
  const fromHome = OWN_FILE_KEYS.flatMap((k) => { const v = homeKey(homes, k); return v === undefined ? [] : [[k, v]] })
  if ((!keys.length && !fromHome.length && !pickMayRun && !hasMerge && !hasSecurity) || repoFileIsOwn(p, homes)) return config
  if (hasMerge) config.merge = stricterMerge(config.merge, homeMerge(homes), p)
  if (hasSecurity) config.security = stricterSecurity(config.security, homeKey(homes, 'security'), p)
  for (const k of keys) delete config[k]
  for (const [k, v] of fromHome) config[k] = v
  REPO_PICK_UNTRUSTED = pickMayRun
  if (keys.length && !hasFlag('--gate'))
    console.warn(`⚠ Ignoring ${keys.join(', ')} in ${p}: git tracks it (or a symlink leads to it), so the repository can set it. ` +
      `Put them in ~/.agent-config-studio/review-gate/config.json or the environment, or keep the file untracked.`)
  return config
}
// merge (the merge tier's policy, report only): off > strict > standard > always, strictest first. A tracked repo
// config may only make the policy stricter than the home config's, raise the threshold and add alwaysHuman globs;
// its classifier is ignored like `classifier`. A repo config without `merge` leaves the home config's in force.
const MERGE_POLICIES = ['off', 'strict', 'standard', 'always']
const MERGE_THRESHOLD = 0.8
// merge.mjs's keys: onHuman (comment | none) a tracked repo config may set; humanComment never; requireChecks only to
// true and allowBehind only to false (tighter).
const ON_HUMAN = ['comment', 'none']
const HUMAN_COMMENT = 'Needs human approval before merging.'
function mergeSettings(raw) {
  const m = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const policy = String(m.policy ?? 'off').trim().toLowerCase()
  if (!MERGE_POLICIES.includes(policy) && !hasFlag('--gate'))
    console.warn(`⚠ Unknown merge.policy ${JSON.stringify(m.policy)}; using "off" (${MERGE_POLICIES.join(' | ')})`)
  const threshold = Number(m.threshold)
  return {
    policy: MERGE_POLICIES.includes(policy) ? policy : 'off',
    classifier: typeof m.classifier === 'string' && m.classifier.trim() ? m.classifier.trim() : null,
    threshold: m.threshold != null && threshold > 0 && threshold <= 1 ? threshold : MERGE_THRESHOLD,
    alwaysHuman: Array.isArray(m.alwaysHuman) ? m.alwaysHuman.filter((g) => typeof g === 'string' && g.trim()) : [],
    onHuman: ON_HUMAN.includes(String(m.onHuman ?? '').trim().toLowerCase()) ? String(m.onHuman).trim().toLowerCase() : 'comment',
    humanComment: typeof m.humanComment === 'string' && m.humanComment.trim() ? m.humanComment.trim() : HUMAN_COMMENT,
    requireChecks: m.requireChecks !== false,
    allowBehind: m.allowBehind === true,
  }
}
function homeMerge(homes) {
  return homeKey(homes, 'merge')
}
// The home config in force: the primary one when it exists, else the older ~/.claude one. Its security is the floor.
const homeSource = (homes) => homes.find((p) => existsSync(p)) ?? null
function homeKey(homes, key) {
  for (const p of homes) {
    try {
      if (existsSync(p)) return JSON.parse(readFileSync(p, 'utf8'))[key]
    } catch { return undefined }
  }
  return undefined
}
// security (the security review pass): run "off" (the default) | "required" | "always", and timeoutMs. A config the
// repository can set (a tracked repo file) or an agent can point at (REVIEW_CONFIG) may only raise run above the home
// config's, and never sets timeoutMs; REVIEW_SECURITY may only raise it for one run.
const SECURITY_RUNS = ['off', 'required', 'always']
const SECURITY_TIMEOUT_MS = 15 * 60_000
function securityLevel(value, where) {
  const run = String(value ?? 'off').trim().toLowerCase()
  if (SECURITY_RUNS.includes(run)) return run
  if (!hasFlag('--gate')) console.warn(`⚠ Unknown security.run ${JSON.stringify(value)}${where ? ` in ${where}` : ''}; using "off" (${SECURITY_RUNS.join(' | ')})`)
  return 'off'
}
function securitySettings(raw) {
  const s = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const timeout = Number(s.timeoutMs)
  return { run: securityLevel(s.run), timeoutMs: Number.isSafeInteger(timeout) && timeout > 0 ? Math.min(timeout, 2 ** 31 - 1) : SECURITY_TIMEOUT_MS }
}
function stricterSecurity(repo, home, p) {
  const base = securitySettings(home), own = repo && typeof repo === 'object' && !Array.isArray(repo) ? repo : {}
  const run = String(own.run ?? base.run).trim().toLowerCase()
  let chosen = base.run
  if (SECURITY_RUNS.includes(run) && SECURITY_RUNS.indexOf(run) >= SECURITY_RUNS.indexOf(base.run)) chosen = run
  else if (Object.hasOwn(own, 'run') && !hasFlag('--gate'))
    console.warn(`⚠ Ignoring security.run ${JSON.stringify(own.run)} in ${p}: the repository or an agent can set that file, so it may only ` +
      `raise the security pass above "${base.run}" (${SECURITY_RUNS.join(' < ')})`)
  return { run: chosen, timeoutMs: base.timeoutMs }
}
function stricterMerge(repo, home, p, why = 'git tracks it (or a symlink leads to it), so the repository can set it') {
  const base = mergeSettings(home), own = repo && typeof repo === 'object' && !Array.isArray(repo) ? repo : {}
  const warn = (key, extra = '') => { if (!hasFlag('--gate')) console.warn(`⚠ Ignoring ${key} in ${p}: ${why}${extra}.`) }
  const policy = String(own.policy ?? base.policy).trim().toLowerCase()
  let chosen = base.policy
  if (MERGE_POLICIES.includes(policy) && MERGE_POLICIES.indexOf(policy) <= MERGE_POLICIES.indexOf(base.policy)) chosen = policy
  else if (Object.hasOwn(own, 'policy'))
    warn(`merge.policy ${JSON.stringify(own.policy)}`, `; it may only make the policy stricter than "${base.policy}" (${MERGE_POLICIES.join(' > ')}, strictest first)`)
  if (own.classifier != null && own.classifier !== '') warn('merge.classifier')
  const threshold = Number(own.threshold)
  if (Object.hasOwn(own, 'humanComment')) warn('merge.humanComment')
  if (Object.hasOwn(own, 'requireChecks') && own.requireChecks !== true) warn('merge.requireChecks', '; it may only be true')
  if (Object.hasOwn(own, 'allowBehind') && own.allowBehind !== false) warn('merge.allowBehind', '; it may only be false')
  return {
    policy: chosen,
    classifier: base.classifier,
    threshold: own.threshold != null && threshold > base.threshold && threshold <= 1 ? threshold : base.threshold,
    alwaysHuman: [...base.alwaysHuman, ...mergeSettings({ alwaysHuman: own.alwaysHuman }).alwaysHuman],
    onHuman: Object.hasOwn(own, 'onHuman') ? mergeSettings({ onHuman: own.onHuman }).onHuman : base.onHuman,
    humanComment: base.humanComment,
    requireChecks: base.requireChecks || own.requireChecks === true,
    allowBehind: base.allowBehind && own.allowBehind !== false,
  }
}
function loadConfig() {
  const homes = [join(homedir(), '.agent-config-studio', 'review-gate', 'config.json'), join(homedir(), '.claude', 'review-config.json')]
  const paths = [
    { p: process.env.REVIEW_CONFIG, env: true },
    { p: join('.claude', 'review-config.json'), repo: true },
    ...homes.map((p) => ({ p })),
  ].filter(({ p }) => p)
  for (const { p, repo, env } of paths) {
    let config = null
    try {
      if (existsSync(p)) config = { ...JSON.parse(readFileSync(p, 'utf8')), _source: p }
    } catch (e) {
      if (hasFlag('--gate')) {
        // Defer to pushGate so a real operator override can still be checked and logged.
        gateConfigError = new Error(`Malformed review config at ${p}: ${e.message}`)
        return {}
      }
      console.warn(`⚠ Ignoring malformed review config at ${p}`)
    }
    if (config) {
      // REVIEW_CONFIG, or a repo file that is the older home config while the primary one exists, never goes below the floor.
      const floorFile = homeSource(homes)
      const isFloor = !!floorFile && sameFile(p, floorFile)
      CONFIG_CROSS_TRUSTED = !env && !repo ? true
        : env || homes.some((home) => sameFile(p, home)) ? isFloor
        : Object.hasOwn(config, 'crossFamily') && repoFileIsOwn(p, homes)
      if ((env || repo && homes.some((home) => sameFile(p, home))) && !(floorFile && sameFile(p, floorFile))) {
        config.security = Object.hasOwn(config, 'security') ? stricterSecurity(config.security, homeKey(homes, 'security'), p) : homeKey(homes, 'security')
        // The same floor for merge: such a file may only tighten the home config's merge settings.
        config.merge = Object.hasOwn(config, 'merge') ? stricterMerge(config.merge, homeMerge(homes), p, 'the repository or an agent can set that file') : homeMerge(homes)
      }
      if (!repo) return config
      const ownMerge = Object.hasOwn(config, 'merge'), ownSecurity = Object.hasOwn(config, 'security')
      const checked = withoutRepoCommands(config, p, homes)
      if (!ownMerge) checked.merge = homeMerge(homes)
      if (!ownSecurity) checked.security = homeKey(homes, 'security')
      return checked
    }
  }
  return {}
}
const CONFIG = loadConfig()
// An old config (or env) may still set the removed shadow keys: they are ignored with one note, never an error.
const OLD_SHADOW_KEYS = [...['shadow', 'pickShadow'].filter((k) => Object.hasOwn(CONFIG, k)),
  ...['REVIEW_SHADOW', 'REVIEW_PICK_SHADOW'].filter((k) => String(process.env[k] ?? '').trim())]
if (OLD_SHADOW_KEYS.length && !hasFlag('--gate')) console.warn(`ℹ ${OLD_SHADOW_KEYS.join(', ')} ignored: shadow pickers were removed`)
const MERGE = mergeSettings(CONFIG.merge)
// The security pass in force: the config's, raised (never lowered) by REVIEW_SECURITY for one run.
const SECURITY = (() => {
  const settings = securitySettings(CONFIG.security)
  if (EVAL_MODE) return { ...settings, run: 'off' }
  const asked = process.env.REVIEW_SECURITY
  if (asked == null || !String(asked).trim()) return settings
  const run = securityLevel(asked, 'REVIEW_SECURITY')
  if (SECURITY_RUNS.indexOf(run) > SECURITY_RUNS.indexOf(settings.run)) return { ...settings, run, raisedBy: 'REVIEW_SECURITY' }
  if (run !== settings.run && !hasFlag('--gate'))
    console.warn(`⚠ Ignoring REVIEW_SECURITY=${asked}: it may only raise the security pass above "${settings.run}", never lower it`)
  return settings
})()
const cfg = (envName, key, dflt) => process.env[envName] ?? CONFIG[key] ?? dflt
// watch: "sidebar" (the default) | "pane" | "off"; anything else is off, so a typo never opens a pane.
const WATCH_MODES = ['off', 'sidebar', 'pane']
const WATCH = (() => {
  const mode = String(cfg('REVIEW_WATCH', 'watch', 'sidebar')).trim().toLowerCase()
  return WATCH_MODES.includes(mode) ? mode : 'off'
})()
// crossFamily: "prefer" (the default: reviews, /build's Grade and the check on test changes prefer a vendor other than
// the author's, and the security pass one other than the code reviewer's) | "off" (every pick follows role order). The
// home config is the floor: REVIEW_CONFIG and a tracked repo file, which an agent or the repository can set, and
// REVIEW_CROSS_FAMILY may turn it on, never off. An untracked repo file is the operator's own.
// REVIEW_CROSS_FAMILY=off still counts when no config sets crossFamily at all.
const CROSS_FAMILY_MODES = ['prefer', 'off']
const CROSS_FAMILY_NOTES = []
const CROSS_FAMILY = (() => {
  const homes = [join(homedir(), '.agent-config-studio', 'review-gate', 'config.json'), join(homedir(), '.claude', 'review-config.json')]
  const mode = (value, where) => {
    if (value == null || String(value).trim() === '') return null
    const asked = String(value).trim().toLowerCase()
    if (CROSS_FAMILY_MODES.includes(asked)) return asked
    CROSS_FAMILY_NOTES.push(`⚠ crossFamily ${JSON.stringify(value)}${where ? ` in ${where}` : ''} is not prefer|off — using prefer`)
    return 'prefer'
  }
  const ignore = (what) => {
    if (!hasFlag('--gate'))
      console.warn(`⚠ Ignoring ${what}: the repository or an agent can set it, so it may only turn cross-vendor checks on, never off`)
  }
  const home = homeSource(homes), loadedIsHome = !!home && !!CONFIG._source && sameFile(CONFIG._source, home)
  const fromHome = mode(homeKey(homes, 'crossFamily'), home)
  let chosen = fromHome ?? 'prefer'
  const own = loadedIsHome ? null : mode(CONFIG.crossFamily, CONFIG._source)
  if (own === 'prefer' || (own === 'off' && CONFIG_CROSS_TRUSTED)) chosen = own
  else if (own === 'off' && chosen === 'prefer') ignore(`crossFamily "off" in ${CONFIG._source}`)
  const asked = mode(process.env.REVIEW_CROSS_FAMILY, 'REVIEW_CROSS_FAMILY')
  if (asked === 'prefer') chosen = 'prefer'
  else if (asked === 'off' && chosen === 'prefer') {
    if (fromHome == null && own == null) chosen = 'off'
    else ignore(`REVIEW_CROSS_FAMILY=${process.env.REVIEW_CROSS_FAMILY}`)
  }
  return chosen
})()
// --cross-family: the resolved setting alone, for the skills that grade or check test changes. It needs no reviewer pool.
if (hasFlag('--cross-family')) {
  console.log(CROSS_FAMILY)
  process.exit(0)
}
// fixCheck is retired: every change after a review is unseen until a pass reads it, so the setting has nothing left to
// decide. A setting that is quietly ignored would read as still in force, so a run that finds one says so.
const RETIRED_HOMES = [join(homedir(), '.agent-config-studio', 'review-gate', 'config.json'), join(homedir(), '.claude', 'review-config.json')]
if ((homeKey(RETIRED_HOMES, 'fixCheck') !== undefined || Object.hasOwn(CONFIG, 'fixCheck') || String(process.env.REVIEW_FIX_CHECK ?? '').trim()) && !hasFlag('--gate'))
  console.warn('ℹ fixCheck is retired: every change after a review is reviewed before it counts')
// A family name resolves through the model registry (`model-id --table`);
// a raw id passes through. On failure model-id prints MODEL-ID-UNRESOLVED-<name>, which the CLI
// rejects loudly — never an empty string that would fall through to the CLI's own default.
// When model-id itself can't run, a raw id (anything that isn't a bare family name like `name`
// or `name-prev`) is already an id and passes through; a family name gets the loud
// MODEL-ID-UNRESOLVED-<family> placeholder. No model ids are hard-coded here.
const FAMILY_NAME = /^[a-z]+(-prev)?$/
function modelId(name) {
  const r = spawnSync('model-id', [String(name)], { encoding: 'utf8' })
  const id = (r.stdout || '').trim()
  if (r.error || r.status !== 0 || !id || id.startsWith('MODEL-ID-UNRESOLVED')) {
    const why = r.error?.message || (r.stderr || '').trim() || 'no id printed'
    if (r.error && !FAMILY_NAME.test(String(name))) return String(name) // model-id not runnable: a raw id is already an id
    console.warn(`⚠ model-id could not resolve "${name}": ${why} — run: acs install-model-id`)
    return id || `MODEL-ID-UNRESOLVED-${name}`
  }
  return id
}

function modelIdJson(args) {
  const r = spawnSync('model-id', args, { encoding: 'utf8' })
  if (r.error || r.status !== 0)
    return { error: r.error?.message || (r.stderr || '').trim() || `exit ${r.status}`, missing: r.error?.code === 'ENOENT' }
  try {
    return { data: JSON.parse(r.stdout) }
  } catch {
    return { error: `unparseable output: ${String(r.stdout).slice(0, 200)}` }
  }
}

// Which CLI runs a model: its id's prefix. A copy of lib/models.js VENDOR_PREFIXES, so this script
// stays standalone; tests/vendor-prefixes.mjs keeps the copies identical. Any other prefix has no known CLI.
const VENDOR_PREFIXES = { 'claude-': 'claude', 'gpt-': 'codex', 'grok-': 'grok', 'gemini-': 'agy' }
function vendorOf(id) {
  const s = String(id ?? '')
  for (const [prefix, vendor] of Object.entries(VENDOR_PREFIXES)) if (s.startsWith(prefix)) return vendor
  return null
}
const VENDORS = ['codex', 'claude', 'grok', 'agy']
const KNOWN_PREFIXES = Object.keys(VENDOR_PREFIXES).join(', ')
// Found on PATH without running it, the way spawnSync will find it.
const onPath = (command) => (String(command).includes('/') ? isExecutable(command) : which(command) !== null)

// A hard stop names what is wrong and how to fix it; it never tries another vendor instead.
function stop(message) {
  console.error(`\n✖ ${message}\n`)
  process.exit(1)
}

// Each family reviews at its own flavor effort; the role-level effort is cleared on purpose.
// likes/quirks are what an optional local classifier weighs when pick names one.
function flavorOf(family) {
  const r = modelIdJson(['--flavor', family, '--json'])
  if (r.error) console.warn(`⚠ model-id --flavor ${family} failed (${r.error}) — using effort high`)
  const f = r.data?.flavor || {}
  return {
    effort: f.effort || 'high',
    likes: Array.isArray(f.likes) ? f.likes : [],
    quirks: Array.isArray(f.quirks) ? f.quirks : [],
  }
}
const flavorEffort = (family) => flavorOf(family).effort

// The unranked reviewer pool: the `reviewer` role (ACS → Models → Roles), each member's CLI taken
// from its id's prefix, filtered to the CLIs on PATH. One line names the families skipped.
// Returns { pool } or { error, missing } — callers stop loudly (poolOrStop), never fall back.
const skipsNoted = new Set()
function loadPool(role = 'reviewer') {
  const r = modelIdJson(['--role', role, '--json'])
  if (r.error) return { error: r.error, missing: r.missing }
  const use = Array.isArray(r.data?.use) ? r.data.use : []
  const ids = Array.isArray(r.data?.ids) ? r.data.ids : []
  // Effort per member: the model's effort in this job → the job's effort → the model's default.
  // `members` (present only when a member effort is set) carries that resolved per member;
  // otherwise a job-level effort applies to everyone, else each family's flavor effort.
  const members = Array.isArray(r.data?.members) ? r.data.members : null
  const roleSet = ['default', 'user'].includes(r.data?.provenance?.effort) && r.data?.effort
  const pool = []
  const skipped = []
  // Role families left out, kept so a pick that names one stops instead of reviewing on another.
  const unusable = []
  use.forEach((f, i) => {
    const family = String(f).toLowerCase()
    const id = ids[i] || modelId(family)
    const vendor = vendorOf(id)
    if (!vendor) {
      console.warn(`⚠ ${role} role family "${family}" has id "${id}", whose prefix names no known CLI (${KNOWN_PREFIXES}) — skipped`)
      unusable.push({ family, vendor, id })
      return
    }
    if (!onPath(vendor)) {
      skipped.push(`${family} (${vendor} CLI not on PATH)`)
      unusable.push({ family, vendor, id })
      return
    }
    const fl = flavorOf(family)
    const effort = members?.[i]?.effort || (roleSet ? r.data.effort : '') || fl.effort
    pool.push({ family, vendor, id, ...fl, effort })
  })
  if (skipped.length && !skipsNoted.has(role)) {
    skipsNoted.add(role)
    console.warn(`ℹ ${role} role: skipped ${skipped.join(', ')}`)
  }
  if (pool.length) return { pool, unusable }
  return {
    error: use.length
      ? `none of the ${role} role's families (${use.join(', ')}) has its CLI on PATH`
      : `the ${role} role lists no families`,
    empty: true,
    unusable,
  }
}
function poolOrStop({ pool, error, missing, empty }) {
  if (pool) return pool
  if (missing)
    stop(
      `model-id could not resolve the reviewer role: model-id is not installed (${error}).\n` +
        `  Fix — run: acs install-model-id, then check the reviewer role in ACS → Models → Roles.`,
    )
  if (empty)
    stop(
      `No reviewer can run: ${error}.\n` +
        `  Fix: install the CLI of a family in the reviewer role, or set the reviewer role to families\n` +
        `  whose CLI you have in ACS → Models → Roles.`,
    )
  stop(
    `model-id could not resolve the reviewer role (${error}).\n` +
      `  Fix: set the reviewer role in ACS → Models → Roles, then check \`model-id --role reviewer --json\`.`,
  )
}
// A reviewer someone named, whose CLI is missing: stop rather than review with anything else.
function requireCli(m, named) {
  if (!onPath(m.vendor))
    stop(
      `${named} needs the ${m.vendor} CLI, which is not on PATH.\n` +
        `  Fix: install it, or name another reviewer (the reviewer role is in ACS → Models → Roles).`,
    )
  return m
}

// ── Outcome log (one JSON line per review, plus outcome lines from --log-outcome) ──
// Where the log lives, decided here only: the ACS folder when it exists; else an existing
// ~/.claude/review-log/ folder; else an existing older ~/.claude/review-log.jsonl; else the ACS
// folder, created by the first write.
function logPath(home = homedir()) {
  const isDir = (p) => {
    try {
      return statSync(p).isDirectory()
    } catch {
      return false
    }
  }
  const acs = join(home, '.agent-config-studio', 'review-log')
  if (isDir(acs)) return join(acs, 'review-log.jsonl')
  const claudeDir = join(home, '.claude', 'review-log')
  if (isDir(claudeDir)) return join(claudeDir, 'review-log.jsonl')
  const legacy = join(home, '.claude', 'review-log.jsonl')
  if (existsSync(legacy)) return legacy
  return join(acs, 'review-log.jsonl')
}
// Eval mode: the review logs only to REVIEW_EVAL_LOG_DIR, an override honoured with the marker alone.
if (EVAL_MODE) evalModeChecks()
else if (process.env.REVIEW_EVAL_LOG_DIR && !hasFlag('--gate'))
  console.warn('⚠ Ignoring REVIEW_EVAL_LOG_DIR: it is honoured only in eval mode (REVIEW_EVAL), which review.mjs --eval sets')
const LOG_PATH = EVAL_MODE ? join(process.env.REVIEW_EVAL_LOG_DIR, 'review-log.jsonl') : logPath()
function readLog({ strict = false } = {}) {
  if (!existsSync(LOG_PATH)) {
    if (strict) throw new Error(`No review log: ${LOG_PATH}`)
    return []
  }
  let unreadable = 0
  const entries = readFileSync(LOG_PATH, 'utf8').split('\n').filter(Boolean).flatMap((line) => {
    try {
      const entry = JSON.parse(line)
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new Error('not a record')
      // A standalone security check's record is never a review, whichever log it turns up in.
      return entry.eval === true || entry.securityOnly === true ? [] : [entry]
    } catch {
      unreadable++
      return []
    }
  })
  if (unreadable) {
    const message = `${LOG_PATH}: ${unreadable} unreadable log line(s)`
    if (strict) throw new Error(message)
    console.error(`⚠ ${message}`)
  }
  return entries
}
// Parallel slices append at once, and a write() to a regular file is not atomic for lines this long (findings and
// coverage reach hundreds of KB), so each append holds an exclusive lock: `pid token`, written to a temp file first and
// hard-linked to the lock path, so a lock is never seen empty (link fails if the path exists). A lock whose process is
// gone, or older than LOCK_STALE_MS, is stale; an empty or malformed one is stale only by age.
const LOCK_WAIT_MS = 10_000, LOCK_STALE_MS = 30_000
const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
// The stale lock's text, or null while it is live or gone.
function staleLock(lock) {
  let text, age
  try {
    text = readFileSync(lock, 'utf8')
    age = Date.now() - statSync(lock).mtimeMs
  } catch {
    return null
  }
  if (age > LOCK_STALE_MS) return text
  const pid = Number(text.split(' ')[0])
  if (!Number.isSafeInteger(pid) || pid <= 0) return null
  try {
    process.kill(pid, 0)
    return null
  } catch (e) {
    return e.code === 'ESRCH' ? text : null
  }
}
// Reclaims a lock judged stale: rename it to a tombstone (atomic, so one reclaimer wins), then check the tombstone is
// the lock judged stale. If another run took the lock in between, it goes back while the path is free; if a third run
// already took the path, this one keeps waiting.
function reclaimLock(lock, stale) {
  const gate = process.env.REVIEW_LOCK_TEST_GATE // tests only: hold here, between the judgment and the reclaim
  if (gate) {
    writeFileSync(`${gate}.judged`, '')
    for (const until = Date.now() + 5000; !existsSync(gate) && Date.now() < until;) pause(10)
  }
  const tomb = `${lock}.stale-${randomBytes(6).toString('hex')}`
  try {
    renameSync(lock, tomb)
  } catch (e) {
    if (e.code === 'ENOENT') return
    throw e
  }
  try {
    if (readFileSync(tomb, 'utf8') !== stale) linkSync(tomb, lock)
  } catch (e) {
    if (e.code !== 'EEXIST') throw e
  } finally {
    rmSync(tomb, { force: true })
  }
}
function withLogLock(fn, file = LOG_PATH) {
  const lock = `${file}.lock`, token = `${process.pid} ${randomBytes(6).toString('hex')}`, deadline = Date.now() + LOCK_WAIT_MS
  const temp = `${lock}.${randomBytes(6).toString('hex')}`
  writeFileSync(temp, token)
  try {
    for (;;) {
      try {
        linkSync(temp, lock)
        break
      } catch (e) {
        if (e.code !== 'EEXIST') throw e
      }
      const stale = staleLock(lock)
      if (stale !== null) reclaimLock(lock, stale)
      if (Date.now() > deadline) throw new Error(`${lock} has been held for over ${LOCK_WAIT_MS / 1000}s by another review run`)
      if (stale === null) pause(20)
    }
  } finally {
    rmSync(temp, { force: true })
  }
  try {
    return fn()
  } finally {
    try {
      if (readFileSync(lock, 'utf8') === token) unlinkSync(lock)
    } catch { /* taken over as stale */ }
  }
}
function appendLog(entry) {
  try {
    mkdirSync(dirname(LOG_PATH), { recursive: true })
    // A record written in eval mode is tagged, and readLog() skips tagged records: nothing counts it as a review.
    const line = `${JSON.stringify(EVAL_MODE ? { ...entry, eval: true } : entry)}\n`
    withLogLock(() => appendFileSync(LOG_PATH, line))
  } catch (e) {
    throw new Error(`Could not append to ${LOG_PATH}: ${e.message}`)
  }
}
function reviewCounts() {
  const counts = {}
  for (const e of readLog()) if (e.type === 'review') counts[e.family] = (counts[e.family] || 0) + 1
  return counts
}
function repoName() {
  const top = spawnSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' })
  return basename((top.status === 0 && top.stdout.trim()) || process.cwd())
}

const outcomeAt = process.argv.indexOf('--log-outcome')
if (outcomeAt !== -1) {
  const [ref, confirmedArg, rejectedArg] = process.argv.slice(outcomeAt + 1)
  const confirmed = Number(confirmedArg)
  const rejected = Number(rejectedArg)
  if (!ref || !Number.isInteger(confirmed) || !Number.isInteger(rejected) || confirmed < 0 || rejected < 0) {
    console.error('✖ usage: node review.mjs --log-outcome <review-id | reviews/<id> | report path> <confirmed> <rejected>')
    process.exit(1)
  }
  // The ref is a review id, its reviews/<id> folder, or the report path. A path names its repo
  // (the folder above reviews/; the current repo for a relative one), which settles a tie.
  const parts = String(ref).replace(/\/code-review\.md$/, '').replace(/\/+$/, '').split('/')
  const ts = parts.at(-1)
  const at = parts.lastIndexOf('reviews')
  const repoHint = at > 0 ? parts[at - 1] : at === 0 ? repoName() : null
  let matches = readLog().filter((e) => e.type === 'review' && (e.id === ts || basename(e.dir || '') === ts))
  if (matches.length > 1 && repoHint) matches = matches.filter((e) => e.repo === repoHint)
  if (matches.length > 1) {
    console.error(
      `✖ "${ref}" matches ${matches.length} logged reviews (${matches.map((e) => `${e.repo}/${e.dir}`).join(', ')}) — ` +
        'pass the full report path to pick one',
    )
    process.exit(1)
  }
  const [review] = matches
  if (!review) {
    console.error(`✖ No logged review matches "${ts}"`)
    process.exit(1)
  }
  const entry = {
    type: 'outcome',
    ts: new Date().toISOString(),
    review: review?.id ?? ts,
    repo: review?.repo ?? repoName(),
    family: review?.family ?? null,
    model: review?.model ?? null,
    vendor: review?.vendor ?? null,
    confirmed,
    rejected,
  }
  appendLog(entry)
  console.log(`✓ outcome logged — ${ts}: ${confirmed} confirmed, ${rejected} rejected (${entry.family ?? 'unknown reviewer'})`)
  process.exit(0)
}

// reviewer=claude runs the multi-agent team unless claudeModel names one family or id ("team" or
// unset = the team), which then runs as one comprehensive agent.
const CLAUDE_MODEL = String(cfg('REVIEW_CLAUDE_MODEL', 'claudeModel', '')).trim() || 'team'
// Effort: every reviewer runs at its family's flavor effort (or the role's); the team lenses run
// at TEAM_EFFORT. The per-vendor knobs below override that for one vendor.
const TEAM_EFFORT = cfg('REVIEW_TEAM_EFFORT', 'teamEffort', 'xhigh')
const GROK_MAX_TURNS = cfg('REVIEW_GROK_MAX_TURNS', 'grokMaxTurns', 40)
// The base defaults to whatever the remote calls its default branch — reviewing against the
// wrong base produces a wrong diff that still looks like a successful run, so this is worth
// resolving rather than assuming. `origin/HEAD` is frequently unset (a plain `git remote add`
// never writes it); this never writes it either (origin/HEAD decides what the push gate trusts as the default
// branch, so only the operator sets it), and the fallback is loud.
function detectDefaultBase() {
  if (!existsSync('.git')) return 'origin/main' // getDiff() reports the real problem
  const r = spawnSync('git', ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'], { encoding: 'utf8' })
  const ref = (r.stdout || '').trim()
  if (r.status === 0 && ref) return ref
  console.warn(
    `⚠ Could not resolve origin/HEAD — falling back to origin/main. If this repo's default branch\n` +
      `  is not "main", pass REVIEW_BASE=origin/<branch> or set "base" in review-config.json, or run\n` +
      `  git remote set-head origin --auto once.`,
  )
  return 'origin/main'
}
// origin/HEAD as this run found it, read once: the default branch counts as reviewed only through it (defaultTip).
const ORIGIN_HEAD = (() => {
  const r = spawnSync('git', ['symbolic-ref', '-q', 'refs/remotes/origin/HEAD'], { encoding: 'utf8' })
  return !r.error && r.status === 0 ? r.stdout.trim() : ''
})()
// `||` not `??` so an empty string in review-config.json still means "auto-detect".
const BASE = cfg('REVIEW_BASE', 'base', '') || (['--gate', '--deferred', '--rubric', '--calibrate', '--noise-report', '--eval'].some(hasFlag) ? '' : detectDefaultBase())
// The base reaches git as a revision and as `git fetch <remote> <ref>`, so it is never an option, a
// refspec or a URL: no leading - or + on any part, no colon, no space. The push gate never uses it.
const BASE_RE = /^(?!.*\/[-+])[A-Za-z0-9_@][A-Za-z0-9._/~^@{}-]*$/
if (BASE && !hasFlag('--gate') && !BASE_RE.test(BASE))
  stop(`${process.env.REVIEW_BASE != null ? 'REVIEW_BASE' : 'config "base"'} must be a branch, tag or commit like origin/main; got ${JSON.stringify(BASE)}.`)
// Optional per-repo gate (config `verifyCmd`, e.g. "npm run type-check"). Its result is CONTEXT
// for the reviewer, never a gate: a failing build is something to explain, not a reason to skip
// the review. Unset = unchanged behavior.
// A whitespace-only command (here or in --test-cmd) is no command: `sh -c " "` runs nothing and exits 0.
const blankCommand = (value) => value == null || !String(value).trim()
const VERIFY_CMD = EVAL_MODE || blankCommand(cfg('REVIEW_VERIFY_CMD', 'verifyCmd', '')) ? '' : cfg('REVIEW_VERIFY_CMD', 'verifyCmd', '')
let VERIFY_RESULT = null
// The full offline suite takes 10-20 minutes on a loaded Mac; the limit only has to catch a run that will never end.
const TEST_TIMEOUT_DEFAULT_MINUTES = 45
const testLimitMinutes = () => {
  const raw = cfg('REVIEW_TEST_TIMEOUT_MINUTES', 'testTimeoutMinutes', TEST_TIMEOUT_DEFAULT_MINUTES)
  const minutes = Number(raw)
  if (Number.isFinite(minutes) && minutes > 0 && String(raw).trim() !== '') return minutes
  const where = process.env.REVIEW_TEST_TIMEOUT_MINUTES != null ? 'REVIEW_TEST_TIMEOUT_MINUTES' : 'config testTimeoutMinutes'
  console.warn(`⚠ ${where} ${JSON.stringify(raw)} is not a positive number of minutes; using ${TEST_TIMEOUT_DEFAULT_MINUTES}`)
  return TEST_TIMEOUT_DEFAULT_MINUTES
}
const minutesText = (minutes) => minutes >= 1 ? `${+minutes.toFixed(2)} min` : `${+(minutes * 60).toFixed(1)} s`
const settle = (ms) => new Promise((done) => setTimeout(done, ms))
// The command runs as its own process group so a timeout or Ctrl-C stops everything it started; killing only the shell
// would leave its children running. A signal never returns: once the group is gone the process exits 128+n, so an
// interrupted run is never read as a result and nothing is recorded. Both streams go to one log file as they arrive, so a watcher can tail it and a
// failure on stdout is never hidden behind warnings on stderr. stdin is /dev/null: a test that waits for input ends
// instead of hanging.
async function runLimited(command, label) {
  const minutes = testLimitMinutes()
  const dir = mkdtempSync(join(tmpdir(), 'review-tests-'))
  const log = join(dir, `${label}.log`)
  const fd = openSync(log, 'w')
  console.log(`Test output log: ${log}`)
  let child
  try {
    child = spawnFile(command, { shell: true, detached: true, stdio: ['ignore', fd, fd] })
  } catch (error) {
    closeSync(fd)
    return { error, log, minutes }
  } finally {
    if (child) closeSync(fd)
  }
  const group = child.pid
  const alive = () => {
    try { process.kill(-group, 0); return true } catch (e) { return e.code === 'EPERM' }
  }
  const stopGroup = async () => {
    try { process.kill(-group, 'SIGTERM') } catch {}
    for (let t = Date.now(); alive() && Date.now() - t < 5000; ) await settle(50)
    if (!alive()) return
    try { process.kill(-group, 'SIGKILL') } catch {}
    for (let t = Date.now(); alive() && Date.now() - t < 2000; ) await settle(50)
  }
  let timedOut = false, stopping = null, signalExit = null
  const onSignal = (signal) => {
    if (signalExit !== null) return
    signalExit = 128 + (signal === 'SIGINT' ? 2 : 15)
    stopping = stopGroup()
    stopping.then(() => process.exit(signalExit))
  }
  process.on('SIGINT', onSignal)
  process.on('SIGTERM', onSignal)
  // setTimeout fires at once past 2^31-1 ms (about 24 days), so a huge limit is held there.
  const timer = setTimeout(() => { timedOut = true; stopping = stopGroup() }, Math.min(minutes * 60_000, 2 ** 31 - 1))
  const result = await new Promise((done) => {
    child.once('error', (error) => done({ error }))
    child.once('close', (status, signal) => done({ status, signal }))
  })
  clearTimeout(timer)
  if (stopping) await stopping
  // A signal during either wait replaced `stopping` with its own stop: wait for that one, then exit.
  if (signalExit !== null) {
    await stopping
    process.exit(signalExit)
  }
  process.off('SIGINT', onSignal)
  process.off('SIGTERM', onSignal)
  return { ...result, timedOut, log, minutes }
}
const logTail = (log, count) => {
  try {
    return readFileSync(log, 'utf8').replace(/\n$/, '').split('\n').slice(-count).join('\n')
  } catch (e) {
    return `(could not read ${log}: ${e.code || e.message})`
  }
}
const limitedExit = (r) => r.error ? `spawn error: ${r.error.message}`
  : r.timedOut ? `timed out after ${minutesText(r.minutes)}; the command and every process it started were stopped (testTimeoutMinutes or REVIEW_TEST_TIMEOUT_MINUTES changes the limit)`
    : r.status === null ? `killed by ${r.signal}` : `exit ${r.status}`
// Chars of diff inlined into a reviewer prompt. REVIEW_TEST_DIFF_CAP (tests only) can only lower it: a smaller cap reads
// fewer sections, so it can never make a pass count for more than it read.
const FULL_DIFF_CAP = 120_000
const DIFF_CAP = (() => {
  const test = Number(process.env.REVIEW_TEST_DIFF_CAP)
  return Number.isSafeInteger(test) && test > 0 && test < FULL_DIFF_CAP ? test : FULL_DIFF_CAP
})()
// REVIEW_PATHS / config "paths": git pathspecs (comma- or newline-separated, or a config array) that
// slice a review to `git diff <base>...HEAD -- <paths>`. Each slice has its own record and close; the
// push gate accepts slices only when, together, they cover every file of the diff.
function normalisePaths(value) {
  const list = Array.isArray(value) ? value : String(value ?? '').split(/[,\n]/)
  return [...new Set(list.map((p) => String(p).trim().replace(/^(?:\.\/)+(?=.)/, '')).filter(Boolean))].sort()
}
const PATHS = normalisePaths(cfg('REVIEW_PATHS', 'paths', ''))
// The slice in force: REVIEW_PATHS for a review, the original's stored paths for its fix check.
let SLICE = PATHS.length ? PATHS : null
// --focus docs: the docs instructions added to the correctness prompt, for the context pass's comment and doc edits. On a
// fix check (the /pr-review flow: the context commit lands before it) or on a slice of a review (the security pass
// still runs when security.run is on); never on a whole-branch review.
const FOCUS = hasFlag('--focus') ? option('--focus') : null
if (FOCUS !== null && FOCUS !== 'docs') stop(`--focus must be docs, not ${JSON.stringify(FOCUS)}`)
if (FOCUS && !SLICE && !hasFlag('--slices') && !hasFlag('--fix-check'))
  stop('--focus docs reviews a slice or a fix check: set REVIEW_PATHS to the files the context commit touched (or use --slices), or pass it with --fix-check.')
if (hasFlag('--context-commit') && !(FOCUS && hasFlag('--fix-check'))) stop('--context-commit names the context pass\'s commit for --fix-check <id> --focus docs, and nothing else.')
// The fix check's docs focus: the context pass's commit and the files it touched, set in fixCheck.
let CONTEXT_COMMIT = null
const sliceOf = (record) => (Array.isArray(record?.paths) && record.paths.length ? record.paths : null)
// The changed files a sliced review actually covered, recorded at review time. Coverage uses only this
// list, never the pathspecs: their expansion can change later (attributes, config) with no new review.
const sliceFiles = (record) => (Array.isArray(record?.files) ? record.files.filter((f) => typeof f === 'string') : [])
const pathspec = (paths) => (paths ? ['--', ...paths] : [])
const sliceSuffix = (paths) => (paths ? ` -- ${paths.join(' ')}` : '')
const FILE_AT_OR_BELOW = 10
const HIGH_AT_OR_ABOVE = 40
const RUBRIC_VERSION = '2026-11-18.1'
const RUBRIC = `Score every finding; the script derives its severity from your scores.
trigger: the concrete input, command or call path in this project's normal use that reaches the defect. If none exists, say so and give likelihood 1. No real trigger means likelihood 1.
likelihood (1–10): how often this project's normal use reaches it, counting how often its prerequisites occur.
- 1: no path in normal use reaches it (no real trigger).
- 3: a named, uncommon but supported path, a few in 100 uses.
- 5: a regular optional path, about 1 in 10 uses.
- 7: most uses of that feature.
- 10: every use, deterministic.
THREAT MODEL: one operator working alone on their own repositories.
AI builders write the code; they are honest but make mistakes, and repository content can steer them (prompt injection).
- In scope, at normal likelihood: a run that fails, times out or is interrupted; size caps and cut-off diffs;
  the review, fix, fix check and close sequence giving credit for content no reviewer read; a builder weakening a test;
  a failure treated as success; a setting the operator chose being ignored.
- Out of scope: a hostile outside contributor; deliberately crafted file names or paths; unusual git config, attributes or drivers.
  Score those likelihood 1 (no path in normal use), and say in the trigger which assumption the finding needs.
impact (1–10):
- 1: cosmetic.
- 3: friction (minutes lost, a misleading message), with the result still correct.
- 5: one visible failed or wrong run, redone.
- 7: silently wrong, a safeguard doesn't apply, or the main workflow is blocked.
- 10: can't be undone (data lost without ordinary undo, an exploitable hole, wrong money).
A failure nobody would notice scores one band higher.
protected: true only when you can demonstrate one of these four cases:
- a reachable, exploitable security hole;
- stored data destroyed or overwritten beyond ordinary undo (if revert, reflog, trash or a re-run restores it, it is not protected);
- wrong money;
- a way around the review gate in the gate's own logic: the push check, the close, a dispute or a
  waiver accepting work it should refuse. A command phrasing the agent guard (agent-guard) doesn't
  recognize is not protected: score it by likelihood × impact like any other bug, because the guard
  is an accident barrier.
A protected finding's band follows its likelihood: 3 or more is HIGH; likelihood 2 is MEDIUM, never filed;
likelihood 1 is LOW and filed, and the summary and merge tier still show it as protected.
risk = likelihood × impact:
- HIGH when risk >= ${HIGH_AT_OR_ABOVE}, or protected with likelihood >= 3;
- LOW when risk <= ${FILE_AT_OR_BELOW} and not protected, or protected with likelihood 1; LOW is filed, not fixed unless the operator picks it;
- MEDIUM otherwise.
Fix HIGH first, then MEDIUM. Both block until fixed, REFUTED or waived by the operator.
Missing or invalid scores are asked for again once. A finding still unscored blocks as MEDIUM.`
const INTENT = hasFlag('--dispute') || hasFlag('--waive') || hasFlag('--log-grade')
  ? ''
  : args.filter((a, i) => !a.startsWith('--') && !VALUE_FLAGS.includes(args[i - 1])).join(' ').trim()
const PLAN_PATH = option('--plan') ?? process.env.REVIEW_PLAN
let CONTEXT = ''
let DIFF_BASE = BASE
let CHECKING_FIX = false
// verify: "second-opinion" sends surviving HIGH/MEDIUM findings to one other pool family.
const SECOND_OPINION = !EVAL_MODE && String(cfg('REVIEW_VERIFY', 'verify', 'off')).trim().toLowerCase() === 'second-opinion'
const QUOTE_WINDOW = 5 // a quote must start within ±this many lines of the cited line
// An optional local classifier: any command that answers the choice protocol in askClassifier().
// None ships or is assumed. `pick` may name one; `classifier` names the one disputes may ask.
const CLASSIFIER = String(cfg('REVIEW_CLASSIFIER', 'classifier', '')).trim()
const CLASSIFIER_ACT = 0.7 // act on its choice at confidence ≥ 0.7; below is the middle band
// A pick read from a repo file that failed the own-file check (REVIEW_PICK always wins over it).
const pickFromRepo = () => process.env.REVIEW_PICK == null && REPO_PICK_UNTRUSTED
const untrustedPickNote = (pick) =>
  `⚠ Ignoring pick "${pick}" in ${CONFIG._source}: it names a command, and git tracks that file (or a symlink leads to it), so the repository can set it.`
// Path patterns are case-insensitive globs: `**` spans directories, `*` and `?` stay inside one.
// Like .gitignore, a pattern with no `/` is matched against every path segment ("*auth*").
const RISK_PATHS = Array.isArray(CONFIG.riskPaths)
  ? CONFIG.riskPaths
  : ['*payment*', '*billing*', '*checkout*', '*auth*', '*migration*', '*security*', '*money*']
const LANE_PATHS = ['packs/review-gate/runtime/**', '.github/**',
  '*auth*', '*payment*', '*billing*', '*checkout*', '*money*', '*migration*', '*delete*', '*purge*', '*destroy*', '*cleanup*']
// coverageExempt (REVIEW_COVERAGE_EXEMPT, comma- or newline-separated): path patterns, same globs, that the push gate
// does not ask coverage for, on top of DEFAULT_EXEMPT. The refusal and the summary name every exempt file as not reviewed.
const COVERAGE_EXEMPT = exemptPatterns(cfg('REVIEW_COVERAGE_EXEMPT', 'coverageExempt', ''))
// Generated dependency lockfiles: a routine change whose diff alone can pass the size cap. Exempt by default, by exact
// file name in any folder, never a pattern; "coverageExemptDefaults": false turns them off.
const DEFAULT_EXEMPT = ['package-lock.json', 'npm-shrinkwrap.json', 'yarn.lock', 'pnpm-lock.yaml', 'bun.lockb', 'bun.lock', 'Cargo.lock',
  'poetry.lock', 'uv.lock', 'Pipfile.lock', 'composer.lock', 'Gemfile.lock', 'go.sum', 'mix.lock', 'pubspec.lock', 'Podfile.lock', 'flake.lock']
const EXEMPT_DEFAULTS = exemptDefaults(CONFIG.coverageExemptDefaults)
const coverageExempt = (path) => matchesAny(path, COVERAGE_EXEMPT) || EXEMPT_DEFAULTS && DEFAULT_EXEMPT.includes(path.split('/').at(-1))
function exemptDefaults(value) {
  if (value === undefined || typeof value === 'boolean') return value !== false
  const message = `coverageExemptDefaults must be true or false; got ${JSON.stringify(value)}`
  if (!hasFlag('--gate')) stop(message)
  gateConfigError ||= new Error(message)
  return true
}
// A list that isn't text or non-empty strings fails loudly; at the gate it blocks the push, never guesses.
function exemptPatterns(value) {
  if (typeof value === 'string' || Array.isArray(value) && value.every((p) => typeof p === 'string' && p.trim())) return normalisePaths(value)
  const message = `coverageExempt must be a list of non-empty path patterns; got ${JSON.stringify(value)}`
  if (!hasFlag('--gate')) stop(message)
  gateConfigError ||= new Error(message)
  return []
}
// force: [{ "paths": ["**/auth/**", …] | "risk", "family": "<family>" }] — first match wins, before any pick.
const FORCE = Array.isArray(CONFIG.force) ? CONFIG.force : []

function globRe(p) {
  let re = ''
  const g = String(p)
  for (let i = 0; i < g.length; i++) {
    const c = g[i]
    if (c === '*' && g[i + 1] === '*') {
      i++
      if (g[i + 1] === '/') {
        i++
        re += '(?:.*/)?'
      } else re += '.*'
    } else if (c === '*') re += '[^/]*'
    else if (c === '?') re += '[^/]'
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&')
  }
  return new RegExp(`^${re}$`, 'i')
}
const matchesAny = (path, patterns) =>
  patterns.some((p) =>
    String(p).includes('/') ? globRe(p).test(path) : path.split('/').some((seg) => globRe(p).test(seg)),
  )

const LANGS = {
  js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascript', ts: 'typescript', tsx: 'typescript',
  py: 'python', rb: 'ruby', go: 'go', rs: 'rust', java: 'java', kt: 'kotlin', swift: 'swift', sql: 'sql',
  sh: 'shell', css: 'css', scss: 'css', html: 'html', md: 'markdown', json: 'json', yml: 'yaml', yaml: 'yaml',
}
// A renamed file is judged by both names, so moving code into auth/ can't dodge an auth rule.
const pathsOf = (f) => (f.from ? [f.path, f.from] : [f.path])
// The work tree's top; diffStats runs from it (first use is at load, so it is defined here).
const TOP = spawnSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).stdout?.trim() || process.cwd()
let EMPTY_TREE
const emptyTree = () => EMPTY_TREE ??= sh('git', ['hash-object', '-t', 'tree', '/dev/null'])
const isEmptyTree = (base) => base === emptyTree()
// Three-dot diffs require commits; a root review's base is a tree.
const diffRange = (base, head = 'HEAD') => `${base}${isEmptyTree(base) ? '..' : '...'}${head}`
// Paths and line counts only — this is everything a classifier and the force rules ever see of the diff.
function diffStats(range = `${BASE}...HEAD`, paths = null) {
  // -z keeps paths unquoted; a rename is `added\tremoved\t` then NUL-separated source and destination.
  // Pathspecs resolve from the top of the work tree, and every path is repository-relative whatever the cwd or diff.relative.
  const r = spawnSync('git', ['-C', TOP, 'diff', '--no-relative', '--numstat', '-z', '-M', '--end-of-options', range, ...pathspec(paths)], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
  if (r.status !== 0) return null
  const toks = r.stdout.split('\0')
  const files = []
  for (let i = 0; i < toks.length; i++) {
    const m = toks[i].match(/^([-\d]+)\t([-\d]+)\t([\s\S]*)$/)
    if (!m) continue
    const stat = { added: Number(m[1]) || 0, removed: Number(m[2]) || 0 }
    if (m[3]) files.push({ path: m[3], ...stat })
    else {
      files.push({ path: toks[i + 2], from: toks[i + 1], ...stat })
      i += 2
    }
  }
  const languages = {}
  for (const f of files) {
    const ext = f.path.includes('.') ? f.path.split('.').pop().toLowerCase() : '(none)'
    const lang = LANGS[ext] || ext
    languages[lang] = (languages[lang] || 0) + 1
  }
  const riskFiles = files.flatMap((f) => pathsOf(f).filter((p) => matchesAny(p, RISK_PATHS)))
  return {
    files,
    filesChanged: files.length,
    linesAdded: files.reduce((n, f) => n + f.added, 0),
    linesRemoved: files.reduce((n, f) => n + f.removed, 0),
    languages,
    riskFiles,
  }
}
// The record's `stats`: what a review or fix check saw, for calibrating routing later. Files count per kind;
// logicLines = lines added + removed in logic files. Lockfiles and coverage-exempt paths are never logic.
const STATIC_EXTS = new Set(['css', 'scss', 'sass', 'less', 'svg', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'ico', 'woff', 'woff2', 'ttf', 'otf'])
const DOC_EXTS = new Set(['md', 'mdx', 'txt', 'rst'])
const LOGIC_EXTS = new Set(['js', 'jsx', 'mjs', 'cjs', 'ts', 'tsx', 'mts', 'cts', 'py', 'rb', 'go', 'rs', 'java', 'kt', 'kts',
  'swift', 'scala', 'c', 'h', 'cc', 'cpp', 'hpp', 'cs', 'php', 'sql', 'sh', 'bash', 'zsh', 'vue', 'svelte', 'lua', 'ex', 'exs', 'dart'])
function fileKind(path) {
  if (isTestFile(path)) return 'tests'
  if (coverageExempt(path)) return 'other'
  return extKind(path)
}
function extKind(path) {
  const name = path.split('/').at(-1)
  const ext = name.includes('.') ? name.split('.').pop().toLowerCase() : ''
  return STATIC_EXTS.has(ext) ? 'static' : DOC_EXTS.has(ext) ? 'docs' : LOGIC_EXTS.has(ext) ? 'logic' : 'other'
}
function recordStats(stats) {
  if (!stats) return null
  const kinds = { static: 0, docs: 0, tests: 0, logic: 0, other: 0 }
  let logicLines = 0
  for (const f of stats.files) {
    const kind = fileKind(f.path)
    kinds[kind]++
    if (kind === 'logic') logicLines += f.added + f.removed
  }
  return { files: stats.filesChanged, linesAdded: stats.linesAdded, linesRemoved: stats.linesRemoved, kinds, logicLines }
}

// One choice among the candidates from the classifier `command` (JSON on stdin, JSON answer on
// stdout). Returns { choice, confidence, probabilities } or { error }.
function askClassifier(command, candidates, stats) {
  const criteria = Object.fromEntries(
    candidates.map((m) => [
      m.family,
      `Good at: ${m.likes.join('; ') || 'not described'}. Watch for: ${m.quirks.join('; ') || 'not described'}.`,
    ]),
  )
  criteria.unsure = 'No candidate clearly fits this diff better than the others'
  const payload = {
    state: {
      task: 'Choose which model family should code-review this diff, from the diff summary and each family’s strengths and weaknesses.',
      diff: {
        files_changed: stats.filesChanged,
        lines_added: stats.linesAdded,
        lines_removed: stats.linesRemoved,
        languages: stats.languages,
        touches_risk_paths: stats.riskFiles.length > 0,
        risk_files: stats.riskFiles.slice(0, 20),
        paths: stats.files.slice(0, 40).flatMap(pathsOf),
      },
    },
    questions: {
      reviewer: {
        type: 'choice',
        instructions: 'Which reviewer family is the best fit to find real defects in this diff?',
        criteria,
      },
    },
  }
  const r = spawnSync(command, ['--json-out'], { input: JSON.stringify(payload), encoding: 'utf8', timeout: 30_000 })
  if (r.error || r.status !== 0)
    return { error: r.error?.message || (r.stderr || '').trim().split('\n')[0] || `exit ${r.status}` }
  try {
    const ans = JSON.parse(r.stdout)?.answers?.reviewer
    if (ans?.type !== 'choice' || !ans.choice) return { error: `no choice answer in ${r.stdout.slice(0, 200)}` }
    return { choice: ans.choice, confidence: Number(ans.confidence), probabilities: ans.probabilities || {} }
  } catch {
    return { error: `unparseable classifier output: ${String(r.stdout).slice(0, 200)}` }
  }
}
// The log keeps a classifier's answer under that classifier's own command name.
const classifierRecord = (command, answer) => (command && answer ? { [basename(command)]: answer } : {})

// ── Reviewer selection ───────────────────────────────────────────────────────
// An explicit reviewer (REVIEW_REVIEWER / config "reviewer", or a pinned codex model) wins.
// Otherwise the pool from the registry, narrowed by crossFamily, then chosen by `pick`.
// The per-vendor effort knobs override a family's flavor effort for that vendor; unset, each
// family runs at its own effort.
function effortFor(m) {
  if (m.vendor === 'codex') return cfg('REVIEW_EFFORT', 'effort', '') || m.effort
  if (m.vendor === 'grok') return cfg('REVIEW_GROK_EFFORT', 'grokEffort', '') || m.effort
  if (m.vendor === 'claude') return cfg('REVIEW_CLAUDE_EFFORT', 'claudeEffort', '') || m.effort
  return m.effort
}
// A family outside the pool resolves through model-id; its CLI follows its id's prefix.
const poolMember = (family, pool) => {
  const known = pool?.find((m) => m.family === family)
  if (known) return known
  const id = modelId(family)
  return { family, vendor: vendorOf(id), id, ...flavorOf(family) }
}
// A vendor name, a pool family, a raw id, or a family model-id can resolve; else null.
function vendorOfName(name, pool) {
  // agy names a CLI, not a maker: a branch built in Antigravity on a Claude model would pass as Google-authored.
  if (name === 'agy') return null
  if (VENDORS.includes(name)) return name
  const known = pool?.find((m) => m.family === name)
  if (known) return known.vendor
  if (!FAMILY_NAME.test(name)) return vendorOf(name)
  const r = spawnSync('model-id', [name], { encoding: 'utf8' })
  return r.status === 0 ? vendorOf((r.stdout || '').trim()) : null
}
const source = (env, key) => (process.env[env] != null ? env : `config "${key}"`)

// The multi-agent team: parallel Claude reviewers, each a distinct lens, merged + deduped.
const LENSES = [
  { key: 'correctness', focus: 'logic errors, wrong conditions, off-by-one, cases the stated behavior misses' },
  { key: 'regressions', focus: 'error handling, race conditions, breaking existing callers, data-flow/type mistakes' },
  {
    key: 'inputs-and-edges',
    focus: 'null/empty/unexpected input, boundary values, and misuse of the new code by existing callers',
  },
]
// Lens models come from the reviewer role's Claude families in role order; the first is reused
// when there are fewer families than lenses. No Claude family means no team.
function teamLenses(pool) {
  const claude = pool.filter((m) => m.vendor === 'claude')
  if (!claude.length)
    stop(
      `The Claude multi-agent team has no Claude family to run on: the reviewer role's usable families are ` +
        `${pool.map((m) => m.family).join(', ')}.\n` +
        `  Fix: add a Claude family to the reviewer role in ACS → Models → Roles, or name another reviewer.`,
    )
  return LENSES.map((lens, i) => {
    const m = claude[i] || claude[0]
    return { ...lens, family: m.family, model: m.id }
  })
}

// A family name that did not resolve: model-id is missing, or the registry has no such family.
function unresolved(name, label, loaded) {
  if (loaded.missing) poolOrStop(loaded)
  stop(`${label} names "${name}", which model-id could not resolve to a model id.\n  Fix: check \`model-id ${name}\` and the families in ACS → Models.`)
}

const resolvedAuthor = () => String(cfg('REVIEW_AUTHOR', 'author', '')).trim().toLowerCase()

// stats = diffStats() (null when unknown); dryRun (--show-config) never runs a classifier.
function selectReviewer(stats, { dryRun = false } = {}) {
  const notes = []
  const loaded = loadPool()
  const { pool, error } = loaded
  const explicit = String(cfg('REVIEW_REVIEWER', 'reviewer', '')).trim().toLowerCase()
  const pinnedModel = String(cfg('REVIEW_MODEL', 'model', '')).trim()
  const base = { notes, pool, poolError: error, pick: null, crossFamily: null, author: null }
  const named = `${source('REVIEW_REVIEWER', 'reviewer')}=${explicit}`

  if (explicit === 'claude') {
    requireCli({ vendor: 'claude' }, named)
    if (CLAUDE_MODEL === 'team') {
      const lenses = teamLenses(poolOrStop(loaded))
      return {
        ...base,
        sel: { family: 'claude-team', vendor: 'claude', team: true, lenses, id: lenses.map((l) => l.family).join('+'), effort: TEAM_EFFORT },
        why: `${named} (explicit) — the multi-agent team`,
      }
    }
    const asFamily = FAMILY_NAME.test(CLAUDE_MODEL.toLowerCase())
    const member = asFamily ? pool?.find((m) => m.family === CLAUDE_MODEL.toLowerCase()) : null
    const id = member?.id || modelId(CLAUDE_MODEL)
    if (!vendorOf(id) && asFamily) unresolved(CLAUDE_MODEL, `${source('REVIEW_CLAUDE_MODEL', 'claudeModel')}`, loaded)
    if (vendorOf(id) !== 'claude')
      stop(`${source('REVIEW_CLAUDE_MODEL', 'claudeModel')}=${CLAUDE_MODEL} resolves to "${id}", which is not a Claude model.`)
    const family = member?.family || (asFamily ? CLAUDE_MODEL.toLowerCase() : pool?.find((m) => m.id === id)?.family || id)
    const m = { family, vendor: 'claude', id, effort: member?.effort || (asFamily ? flavorEffort(family) : TEAM_EFFORT) }
    return {
      ...base,
      sel: { ...m, effort: effortFor(m) },
      why: `${named} with claudeModel=${CLAUDE_MODEL} (explicit) — one agent`,
    }
  }

  if (explicit === 'codex' || (!explicit && pinnedModel)) {
    requireCli({ vendor: 'codex' }, explicit ? named : `${source('REVIEW_MODEL', 'model')}=${pinnedModel}`)
    let m
    let why
    if (pinnedModel) {
      // A family name must resolve; a raw id passes through only with a known prefix (the stop below refuses the rest).
      const id = modelId(pinnedModel)
      const familyName = pinnedModel.toLowerCase()
      const asFamily = FAMILY_NAME.test(familyName)
      if (asFamily && !vendorOf(id)) unresolved(pinnedModel, source('REVIEW_MODEL', 'model'), loaded)
      if (!vendorOf(id))
        stop(`${source('REVIEW_MODEL', 'model')}=${pinnedModel} resolves to "${id}", whose prefix names no known CLI (${KNOWN_PREFIXES}).`)
      // The pin is the codex model: an id another CLI runs never goes to codex, and the pin does not move the review to that CLI.
      if (vendorOf(id) !== 'codex')
        stop(`${source('REVIEW_MODEL', 'model')}=${pinnedModel} resolves to "${id}", which is not a codex model (it runs on ${vendorOf(id)}).\n` +
          `  Fix: name that family with REVIEW_REVIEWER=<family> instead, or pin a codex model.`)
      const family = asFamily ? familyName : pool?.find((p) => p.id === id)?.family || pinnedModel
      const known = pool?.find((p) => p.family === family)
      m = { family, vendor: 'codex', id, effort: known?.effort || (asFamily ? flavorEffort(family) : 'high') }
      why = `${explicit ? `${named}, ` : ''}${source('REVIEW_MODEL', 'model')}=${pinnedModel} (codex model pinned)`
    } else {
      m = poolOrStop(loaded).find((p) => p.vendor === 'codex')
      if (!m)
        stop(
          `${named} needs a codex family in the reviewer role, and it has none.\n` +
            `  Fix: add one to the reviewer role in ACS → Models → Roles, or pin one with REVIEW_MODEL / config "model".`,
        )
      why = `${named} — first codex family in the reviewer role`
    }
    return { ...base, sel: { ...m, effort: effortFor(m) }, why }
  }

  if (explicit) {
    // A named family (or the grok vendor) needs model-id to know which CLI runs it.
    if (loaded.missing) poolOrStop(loaded)
    const m =
      pool?.find((p) => p.family === explicit) ||
      (VENDORS.includes(explicit) && pool?.find((p) => p.vendor === explicit)) ||
      poolMember(explicit, pool)
    if (!m.vendor) {
      console.error(
        `✖ REVIEW_REVIEWER / config "reviewer" must be codex, claude, grok, or a reviewer family ` +
          `(${(pool || []).map((p) => p.family).join(', ')}) — got "${explicit}"`,
      )
      process.exit(1)
    }
    requireCli(m, named)
    return { ...base, sel: { ...m, effort: effortFor(m) }, why: `${named} (explicit)` }
  }

  const members = poolOrStop(loaded)
  // A pick, from REVIEW_PICK or config, is an explicit override; with none, configured routing decides.
  const pickSet = String(process.env.REVIEW_PICK ?? CONFIG.pick ?? '').trim() !== ''
  const routing = routingRules()
  const pick = String(cfg('REVIEW_PICK', 'pick', 'first')).trim().toLowerCase() || 'first'
  // A pick naming a role family that cannot run stops; it never becomes another reviewer.
  const unusablePick = !members.some((m) => m.family === pick) && loaded.unusable?.find((m) => m.family === pick)
  if (unusablePick) {
    const named = `${source('REVIEW_PICK', 'pick')}=${pick}`
    if (!unusablePick.vendor)
      stop(`${named} names a reviewer role family whose id "${unusablePick.id}" has no known CLI prefix (${KNOWN_PREFIXES}).\n` +
        `  Fix: check \`model-id ${pick}\` and the families in ACS → Models, or pick another family.`)
    requireCli(unusablePick, named)
  }
  const crossFamily = CROSS_FAMILY
  notes.push(...CROSS_FAMILY_NOTES)
  const author = resolvedAuthor()
  const authorVendor = author ? vendorOfName(author, members) : null
  if (author && !authorVendor) notes.push(unknownAuthorNote(author))

  let candidates = members
  let crossWhy = ''
  if (crossFamily === 'prefer') {
    if (!authorVendor) notes.push('ℹ author unknown — crossFamily not applied (set REVIEW_AUTHOR=<family|vendor>)')
    else {
      const others = members.filter((m) => m.vendor !== authorVendor)
      if (others.length) {
        candidates = others
        crossWhy = `crossFamily=prefer skipped ${authorVendor} (author ${author})`
      } else crossWhy = `every pool member is ${authorVendor}, the author's vendor — not filtered`
    }
  }

  // Hard rules before any pick: the first force rule whose paths match decides.
  const forced = FORCE.map((r) => {
    const family = String(r?.family).toLowerCase()
    const m = FAMILY_NAME.test(family) ? poolMember(family, members) : null
    return { rule: r, m: m?.vendor ? m : null }
  })
  const hit = forced.find(({ rule: r, m }) => {
    if (!stats || !m) return false
    const paths = r.paths ?? r.when // `when` is the earlier spelling
    return paths === 'risk'
      ? stats.riskFiles.length > 0
      : Array.isArray(paths) && stats.files.some((f) => pathsOf(f).some((p) => matchesAny(p, paths)))
  })
  if (forced.some(({ m }) => !m))
    notes.push(`⚠ a force rule names an unknown family — ignored (${FORCE.map((r) => r?.family).join(', ')})`)

  let m
  let pickWhy
  let classifier = null
  let route = null
  const commandPick =
    !['first', 'rotate'].includes(pick) && !members.some((p) => p.family === pick) && (pick === CLASSIFIER || onPath(pick))
  // From a repo file the repository can ship, a pick may name a family or your own classifier, never another command.
  const classifierPick = commandPick && (!pickFromRepo() || (CLASSIFIER && pick === CLASSIFIER))
  if (commandPick && !classifierPick) notes.push(untrustedPickNote(pick))
  if (hit) {
    m = requireCli(hit.m, `force rule → ${hit.m.family}`)
    const paths = hit.rule.paths ?? hit.rule.when
    const hits = paths === 'risk' ? stats.riskFiles : stats.files.flatMap(pathsOf).filter((p) => matchesAny(p, paths))
    pickWhy = `force: ${paths === 'risk' ? 'risk paths' : `paths ${paths.join(', ')}`} (${hits.slice(0, 3).join(', ')}) → ${m.family}`
    crossWhy = authorVendor && crossFamily === 'prefer' && m.vendor === authorVendor
      ? `force rule overrides crossFamily (author is also ${authorVendor})`
      : ''
  } else if (!pickSet && routing) {
    route = routeFor(routing, stats)
    const member = members.find((p) => p.family === route.family) || loaded.unusable?.find((p) => p.family === route.family)
    if (!member)
      stop(`routing names ${route.family}, which is not in the reviewer role (${members.map((p) => p.family).join(', ')}).\n` +
        '  Fix: add it to the reviewer role in ACS → Models → Roles, or change "routing" in the review config.')
    m = requireCli(member, `routing → ${route.family}`)
    pickWhy = route.why
    // Routing ignores crossFamily: a routed diff goes to its family even when the author shares its vendor, and the reviewer line names the route.
    crossWhy = authorVendor && crossFamily === 'prefer' && m.vendor === authorVendor
      ? `same vendor: ${route.small ? 'small-diff' : 'catch-all'} route (author ${author} is also ${authorVendor})`
      : ''
  } else if (classifierPick) {
    m = candidates[0]
    if (dryRun) pickWhy = `pick=${pick}: decided at review time (fallback shown: ${m.family})`
    else if (!stats) {
      notes.push(`⚠ pick=${pick}: no diff stats — using the first family`)
      pickWhy = `pick=${pick} fell back to first (${m.family})`
    } else {
      const answer = askClassifier(pick, candidates, stats)
      classifier = { command: pick, answer }
      const dist = answer.probabilities && Object.entries(answer.probabilities).map(([k, v]) => `${k}=${v}`).join(' ')
      const chosen = candidates.find((c) => c.family === answer.choice)
      if (answer.error) {
        notes.push(`⚠ pick=${pick}: ${pick} failed (${answer.error}) — using the first family`)
        pickWhy = `pick=${pick} fell back to first (${m.family})`
      } else if (!chosen || !(answer.confidence >= CLASSIFIER_ACT)) {
        pickWhy = `pick=${pick}: ${answer.choice} at conf ${answer.confidence} is ${chosen ? 'in the middle band' : 'not a candidate'} — first (${m.family}) · ${dist}`
      } else {
        m = chosen
        pickWhy = `pick=${pick}: ${m.family} at conf ${answer.confidence} · ${dist}`
      }
    }
  } else if (pick === 'rotate') {
    const counts = reviewCounts()
    m = candidates.reduce((best, c) => ((counts[c.family] || 0) < (counts[best.family] || 0) ? c : best))
    pickWhy = `pick=rotate: fewest logged reviews (${counts[m.family] || 0})`
  } else if (pick !== 'first' && members.some((p) => p.family === pick)) {
    m = members.find((p) => p.family === pick)
    pickWhy = `pick=${pick} (named)`
    crossWhy = authorVendor && crossFamily === 'prefer' && m.vendor === authorVendor
      ? `named pick overrides crossFamily (author is also ${authorVendor})`
      : ''
  } else {
    if (pick !== 'first' && !commandPick)
      notes.push(
        `⚠ pick "${pick}" is not first, rotate, a pool family (${members.map((p) => p.family).join(', ')}) ` +
          `or a classifier command on PATH — using first`,
      )
    m = candidates[0]
    pickWhy = 'pick=first: first in pool order'
  }
  if (pickSet && routing && !hit) notes.push(`ℹ ${source('REVIEW_PICK', 'pick')}=${pick} overrides routing${process.env.REVIEW_PICK == null ? ' — remove it to route reviews by size' : ' for this run'}`)
  return {
    ...base,
    pool: members,
    pick: pickSet ? pick : null,
    route,
    crossFamily,
    author: author || null,
    classifier,
    sel: { ...m, effort: effortFor(m) },
    why: [pickWhy, crossWhy].filter(Boolean).join('; '),
  }
}

// routing (config only; it names families, so it has no built-in default): [{ "maxLines": <lines>, "family": "<f>" },
// { "family": "<f>" }]. The first entry whose maxLines the diff's changed lines (added + removed) are under decides; an
// entry without maxLines takes the rest. A diff touching riskPaths skips every maxLines entry: it is never a small diff.
// Unset, pick decides as before. Read only when a review picks its reviewer.
function routingRules() {
  const value = CONFIG.routing
  if (value === undefined) return null
  const entry = (e) => e && typeof e === 'object' && !Array.isArray(e) && Object.keys(e).every((k) => ['maxLines', 'family'].includes(k)) &&
    typeof e.family === 'string' && FAMILY_NAME.test(e.family) && (e.maxLines === undefined || Number.isSafeInteger(e.maxLines) && e.maxLines > 0)
  if (!Array.isArray(value) || !value.length || !value.every(entry) || !value.some((e) => e.maxLines === undefined))
    stop(`config "routing" must be a list of { "maxLines": <lines>, "family": "<family>" } entries with one that has no maxLines; got ${JSON.stringify(value)}`)
  return value
}
function routeFor(rules, stats) {
  const lines = stats ? stats.linesAdded + stats.linesRemoved : null
  const risky = !!stats?.riskFiles?.length
  const rule = rules.find((e) => e.maxLines === undefined || (lines !== null && !risky && lines < e.maxLines))
  const size = lines === null ? 'no diff stats' : `${lines} changed line(s)${risky ? ', riskPaths touched' : ''}`
  const why = rule.maxLines === undefined
    ? `route: ${size} → ${rule.family}${rules.length > 1 ? ' (the catch-all)' : ''}`
    : `route: ${size}, under ${rule.maxLines} → ${rule.family}`
  return { family: rule.family, why, lines, risky, small: rule.maxLines !== undefined }
}

// Selected in main() once the diff is fetched (force rules and a classifier need its stats).
let SELECTION
let SEL

if (hasFlag('--show-config')) {
  const stats = existsSync('.git') ? diffStats() : null
  SELECTION = selectReviewer(stats, { dryRun: true })
  SEL = SELECTION.sel
  const counts = reviewCounts()
  console.log(
    JSON.stringify(
      {
        selected: { family: SEL.family, vendor: SEL.vendor, model: SEL.id, effort: SEL.effort },
        why: SELECTION.why,
        notes: SELECTION.notes,
        reviewer: cfg('REVIEW_REVIEWER', 'reviewer', '') || '(pool)',
        pool:
          SELECTION.pool?.map((m) => ({ family: m.family, vendor: m.vendor, model: m.id, effort: m.effort })) ??
          `(unresolved: ${SELECTION.poolError})`,
        pick: SELECTION.pick ?? (SELECTION.route ? '(none — routing decides)' : '(explicit reviewer — not used)'),
        route: SELECTION.route ? SELECTION.why : routingRules() ? '(not used: a reviewer, force rule or pick decided)' : '(no routing configured)',
        routing: routingRules() ?? '(none)',
        crossFamily: CROSS_FAMILY,
        author: SELECTION.author ?? '(unknown)',
        reviewCounts: Object.fromEntries(
          [...new Set([...(SELECTION.pool || []).map((m) => m.family), ...Object.keys(counts)])].map((f) => [
            f,
            counts[f] || 0,
          ]),
        ),
        claudeModel: CLAUDE_MODEL,
        base: BASE,
        baseSource: cfg('REVIEW_BASE', 'base', '') ? 'configured' : 'auto-detected',
        force: FORCE.length ? FORCE : '(none)',
        riskFiles: stats ? stats.riskFiles : '(no diff stats)',
        verify: SECOND_OPINION ? 'second-opinion' : 'quote check only',
        verifyCmd: VERIFY_CMD || '(none)',
        security: SECURITY.run,
        watch: WATCH,
        merge: { policy: MERGE.policy, alwaysHuman: MERGE.alwaysHuman, onHuman: MERGE.onHuman },
        source: CONFIG._source || '(built-in defaults / env only)',
        log: LOG_PATH,
      },
      null,
      2,
    ),
  )
  process.exit(0)
}

// OpenAI strict mode (Codex) requires every property in `required`; "optional" fields are nullable.
const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['findings'],
  properties: {
    findings: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['issue', 'file', 'line', 'quote', 'suggestion', 'likelihood', 'impact', 'protected', 'trigger', 'preExisting', 'instances'],
        properties: {
          issue: { type: 'string' },
          file: { type: ['string', 'null'] },
          line: { type: ['string', 'null'] },
          quote: { type: 'string' },
          suggestion: { type: ['string', 'null'] },
          likelihood: { type: 'integer', minimum: 1, maximum: 10 },
          impact: { type: 'integer', minimum: 1, maximum: 10 },
          protected: { type: 'boolean' },
          trigger: { type: 'string' },
          preExisting: { type: ['boolean', 'null'] },
          instances: {
            type: ['array', 'null'],
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['file', 'line', 'quote'],
              properties: { file: { type: 'string' }, line: { type: 'string' }, quote: { type: 'string' } },
            },
          },
        },
      },
    },
  },
}
const VERDICT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['verdicts'],
  properties: {
    verdicts: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['index', 'verdict', 'evidence'],
        properties: {
          index: { type: 'integer' },
          verdict: { type: 'string', enum: ['CONFIRMED', 'REFUTED'] },
          evidence: { type: 'string' },
        },
      },
    },
  },
}

function sh(cmd, args, { allowFailure = false } = {}) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  if (!allowFailure && (r.error || r.status !== 0))
    throw new Error(`${cmd} ${args.join(' ')} failed: ${r.error?.message || r.stderr}`)
  return (r.stdout || '').trim()
}

function requireClean() {
  if (sh('git', ['status', '--porcelain', '--untracked-files=no']))
    throw new Error('Tracked working tree changes present — commit them before review, fix check or close.')
}
const hasVerdict = (verdict) => ['CONFIRMED', 'REFUTED'].includes(verdict)
const isFiled = (finding) => !finding.criterionId && finding.filed === true
const SCORE_FIELDS = ['likelihood', 'impact', 'protected', 'trigger']
const isLegacy = (f) => !SCORE_FIELDS.some((key) => Object.hasOwn(f, key))
const validScores = (f) => ['likelihood', 'impact'].every((k) => Number.isInteger(f[k]) && f[k] >= 1 && f[k] <= 10) &&
  typeof f.protected === 'boolean' && typeof f.trigger === 'string' && !!f.trigger.trim()
// A protected finding is banded by likelihood alone: a rare one is still listed, but no longer forces HIGH.
const derivedSeverity = (f) => f.protected ? (f.likelihood >= 3 ? 'high' : f.likelihood === 2 ? 'medium' : 'low') :
  f.likelihood * f.impact >= HIGH_AT_OR_ABOVE ? 'high' : f.likelihood * f.impact <= FILE_AT_OR_BELOW ? 'low' : 'medium'
// Pre-existing: the reviewer says the defect is at the base and this branch neither introduced it nor made it newly
// reachable, and the script found every located place of it outside the review diff (inDiff false, set only by the script).
// It never blocks and needs no status; a review or security finding only (a fix check's never carries inDiff).
const isPreExisting = (finding) => !finding.criterionId && finding.preExisting === true && finding.inDiff === false
const blocking = (f) => !isFiled(f) && !isPreExisting(f) && (f.severity !== 'low' || f.unscored === true)
function resolutionRules(record, finding) {
  if (Object.hasOwn(record, 'rubricVersion')) {
    const required = blocking(finding)
    return { status: required, refutation: required }
  }
  return { status: !isFiled(finding), refutation: !isFiled(finding) && finding.severity !== 'low' }
}
function scoreFinding(finding, legacyAllowed = true) {
  const { severity, reviewerSeverity, unscored, risk, filed, ...plain } = finding
  const comparison = Object.hasOwn(finding, 'severity') ? { reviewerSeverity: severity } : {}
  // Real reviewers require scores in the schema; only old stubs use this compatibility path.
  if (legacyAllowed && isLegacy(finding)) {
    const label = String(severity || '').toLowerCase()
    return { ...plain, severity: ['high', 'medium', 'low'].includes(label) ? label : 'high', unscored: true, ...comparison }
  }
  if (!validScores(finding)) return { ...plain, ...comparison, severity: 'medium', risk: null, filed: false, unscored: true }
  const band = derivedSeverity(finding)
  return { ...plain, ...comparison, risk: finding.likelihood * finding.impact, severity: band, filed: band === 'low' }
}
// Every finding shown to the owner carries its numbers, never the bare word: "LOW 6/100 (likelihood 2/10 × impact 3/10)".
function scoreText(f) {
  const band = String(f.severity || '?').toUpperCase()
  if (Number.isInteger(f.likelihood) && Number.isInteger(f.impact) && Number.isInteger(f.risk))
    return `${band} ${f.risk}/100 (likelihood ${f.likelihood}/10 × impact ${f.impact}/10)`
  return Number.isInteger(f.risk) ? `${band} ${f.risk}/100` : `${band} unscored`
}
function publicFinding(f) {
  if (!isLegacy(f)) return f
  const { unscored, reviewerSeverity, ...legacy } = f
  return legacy
}
const SCORE_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['scores'], properties: {
    scores: { type: 'array', items: { type: 'object', additionalProperties: false,
      required: ['index', ...SCORE_FIELDS], properties: { index: { type: 'integer' },
        ...Object.fromEntries(SCORE_FIELDS.map((key) => [key, SCHEMA.properties.findings.items.properties[key]])) } } },
  },
}
async function scoredFindings(raw, selection) {
  const asked = raw.map((f, index) => ({ ...f, index })).filter((f) => !isLegacy(f) && !validScores(f))
  let scored = 0
  if (asked.length) {
    const lead = selection.team && selection.lenses[0]
    const reviewer = lead ? { ...selection, team: false, family: lead.family, id: lead.model, effort: TEAM_EFFORT } : selection
    const prompt = `Supply scores only for these findings, keyed by their index. Do not change the finding text.\n${RUBRIC}\n` +
      JSON.stringify(asked.map((f) => ({ index: f.index, file: f.file, line: f.line, issue: f.issue, quote: f.quote })))
    try {
      const { result } = await runModel(reviewer, prompt, SCORE_SCHEMA, 'score missing findings')
      for (const f of asked) {
        const answers = (Array.isArray(result?.scores) ? result.scores : []).filter((a) => a?.index === f.index)
        if (answers.length !== 1 || !validScores(answers[0])) continue
        Object.assign(raw[f.index], Object.fromEntries(SCORE_FIELDS.map((key) => [key, answers[0][key]])))
        scored++
      }
    } catch (e) { console.warn(`⚠ Score follow-up failed; unscored findings block: ${e.message}`) }
  }
  return { findings: raw.map((f) => scoreFinding(f)), rescored: { asked: asked.length, scored } }
}

function reviewContext(branch) {
  let context = ''
  if (PLAN_PATH) {
    const plan = resolve(PLAN_PATH)
    if (!existsSync(plan)) throw new Error(`Missing plan file: ${plan}`)
    context += `Plan (intent, pass/fail criteria and decisions):\n${readFileSync(plan, 'utf8')}\n`
    const log = join(dirname(plan), 'log.md')
    if (existsSync(log)) context += `Build log:\n${readFileSync(log, 'utf8')}\n`
  }
  const repoId = repoIdentity()
  const entries = readLog()
  const decided = entries.filter((e) => e.type === 'close').flatMap((close) => {
    const review = entries.find((e) => e.type === 'review' && e.id === close.review && e.branch === branch && e.repoId === repoId)
    return review ? Object.entries(close.statuses || {}).filter(([, s]) => s.status === 'rejected').map(([id, status]) => {
      const owner = [review, entries.find((e) => e.id === close.recheck && e.type === 'review'), entries.find((e) => e.id === close.fixCheck && e.type === 'review')].filter(Boolean).find((r) => r.findingDetails?.some((f) => f.id === id)) || review
      const finding = owner.findingDetails?.find((f) => f.id === id)
      const reference = status.refutedBy || { review: owner.id, finding: id }
      const verdict = entries.find((e) => e.type === 'dispute' && e.review === reference.review && e.finding === reference.finding && hasVerdict(e.verdict))
      return { review: owner.id, finding: id, ...finding, ...status, verdict: verdict?.verdict || finding?.secondOpinion?.verdict || 'waived', verdictEvidence: verdict?.verdictEvidence || finding?.secondOpinion?.evidence }
    }) : []
  })
  for (const review of entries.filter((e) => e.type === 'review' && e.branch === branch && e.repoId === repoId))
    for (const finding of (review.findingDetails || []).filter((f) => isFiled(f) || isPreExisting(f)))
      decided.push({ ...finding, review: review.id, finding: finding.id, decision: isPreExisting(finding) ? 'pre-existing' : 'filed' })
  if (decided.length) context += `Already decided; don't re-raise without new evidence:\n${JSON.stringify(decided)}\n`
  return context
}
function fetchBase() {
  const slash = BASE.indexOf('/')
  if (slash <= 0) return
  const f = spawnSync('git', ['fetch', '--', BASE.slice(0, slash), BASE.slice(slash + 1)], { encoding: 'utf8' })
  if (f.error || f.status !== 0)
    console.warn(`⚠ Could not fetch ${BASE} — reviewing against a possibly-stale local base.`)
}
const unpublishedRoots = (head) => sh('git', ['rev-list', '--max-parents=0', head, '--not', '--remotes']).split('\n').filter(Boolean)
const remoteHeads = () => sh('git', ['for-each-ref', '--format=%(objectname)', 'refs/remotes/']).split('\n').filter(Boolean)
function sharesHistory(a, b) {
  const r = spawnSync('git', ['merge-base', '--end-of-options', a, b], { encoding: 'utf8' })
  if (r.error || ![0, 1].includes(r.status)) throw new Error(`git merge-base failed: ${r.error?.message || r.stderr}`)
  return r.status === 0
}
function unpublishedHistory(head) {
  const roots = sh('git', ['rev-list', '--max-parents=0', head]).split('\n').filter(Boolean)
  const unpublished = new Set(unpublishedRoots(head))
  return roots.length > 0 && roots.length === unpublished.size && roots.every((root) => unpublished.has(root)) &&
    remoteHeads().every((remote) => !sharesHistory(head, remote))
}
function reviewBase(base, head) {
  try { return sh('git', ['merge-base', '--end-of-options', base, head]) }
  catch (error) {
    // An unrelated orphan is unpublished too; existing remote refs still make this an established repository.
    if (!remoteHeads().length && unpublishedHistory(head)) return emptyTree()
    throw error
  }
}
function getDiff() {
  if (!existsSync('.git')) die('Not a git repository.')
  // Magic pathspecs (:(attr:…), :(glob), :!, :/ …) can match differently later with no new commit.
  const magic = (SLICE || []).filter((p) => p.startsWith(':'))
  if (magic.length)
    die(`REVIEW_PATHS refuses pathspec magic: ${magic.join(', ')}. Use plain paths or simple globs (src/, lib/*.js).`)
  const branch = sh('git', ['rev-parse', '--abbrev-ref', 'HEAD'])
  requireClean()
  // The slice runner fetched the base once for all its slices: concurrent fetches fight over ref locks.
  if (process.env.REVIEW_BASE_FETCHED !== BASE) fetchBase()
  const head = sh('git', ['rev-parse', 'HEAD'])
  const baseSha = reviewBase(BASE, head)
  if (isEmptyTree(baseSha)) DIFF_BASE = baseSha
  const files = SLICE ? filesBetween(baseSha, head, SLICE).sort() : null
  if (SLICE && !files.length)
    die(`REVIEW_PATHS (${SLICE.join(', ')}) matches no file changed between ${BASE} and HEAD; nothing was reviewed.\n` +
      `  Check the pathspecs against: git diff --name-only ${diffRange(baseSha)}`)
  return { branch, sections: buildSections(baseSha, head, SLICE), head, baseSha, files }
}
// ── reviewer diffs: sections and their manifest ─────────────────────────────
// The only place a reviewer diff is made. Each changed file is diffed on its own with fixed flags, so no user or repo
// git config (prefixes, an external diff, textconv, color, relative paths, renames, quoting) changes what a reviewer
// reads, and the text is assembled here, section by section: which files it holds whole is known, never parsed back out.
// The change list and the binaries come from git's machine output; both states of each file come from it and must
// match ls-tree at both ends. A section goes in only whole, in priority order, while it fits the cap.
const RAW_DIFF = ['-c', 'core.quotePath=false', 'diff', '--raw', '-z', '--no-renames', '--full-index', '--no-abbrev', '--no-ext-diff', '--no-textconv',
  '--ignore-submodules=none', '--no-relative']
const NUMSTAT_DIFF = ['diff', '--numstat', '-z', '--no-renames', '--no-ext-diff', '--no-textconv', '--ignore-submodules=none', '--no-relative']
const SECTION_DIFF = ['-c', 'core.quotePath=false', '-c', 'diff.noprefix=false', 'diff', '--no-ext-diff', '--no-textconv', '--no-color',
  '--src-prefix=a/', '--dst-prefix=b/', '--no-renames', '--no-relative', '--ignore-submodules=none', '--submodule=short']
const GITLINK = '160000'
// Riskiest first: riskPaths, logic, other, tests, docs, static, then coverage-exempt files and builds/.
const SECTION_RANK = { logic: 1, other: 2, tests: 3, docs: 4, static: 5 }
const sectionRank = (p) => matchesAny(p, RISK_PATHS) ? 0 : coverageExempt(p) || p.startsWith('builds/') ? 6 : SECTION_RANK[fileKind(p)] ?? 2
function gitBytes(argv, what) {
  const r = spawnSync('git', ['-C', TOP, ...argv], { maxBuffer: 1024 * 1024 * 1024 })
  if (r.error || r.status !== 0) throw new Error(`${what} failed: ${r.error?.message || r.stderr}`)
  return r.stdout
}
// { base, head, cap, text, sha, read: [[path, state at base, state at head]], unread: [[path, reason]], files, states }.
// A state is "mode blob" as treeStates gives it, null for an absent file. scope: pathspecs from the top, or null.
// first: paths (Set) sorted ahead of sectionRank so cited files fit before uncited ones when the cap binds.
function buildSections(base, head, scope = null, cap = DIFF_CAP, first = null) {
  const range = `${base} ${head}${sliceSuffix(scope)}`
  const fields = nulNames(gitBytes([...RAW_DIFF, base, head, ...pathspec(scope)], `git diff --raw ${range}`), `git diff --raw ${range}`)
  const before = treeStates(base), after = treeStates(head), states = new Map()
  for (let i = 0; i < fields.length; i += 2) {
    const meta = fields[i].match(/^:(\d{6}) (\d{6}) ([0-9a-f]+) ([0-9a-f]+) [A-Z]\d*$/), path = fields[i + 1]
    if (!meta || path === undefined) throw new Error(`git diff --raw ${range}: unexpected entry ${JSON.stringify(fields[i])}`)
    const state = (mode, blob) => (/^0+$/.test(mode) ? null : `${mode} ${blob}`)
    const pair = [state(meta[1], meta[3]), state(meta[2], meta[4])]
    if (pair[0] !== (before.get(path) ?? null) || pair[1] !== (after.get(path) ?? null))
      throw new Error(`${path}: git diff --raw ${range} disagrees with ls-tree`)
    states.set(path, pair)
  }
  const binary = new Set()
  for (const entry of nulNames(gitBytes([...NUMSTAT_DIFF, base, head, ...pathspec(scope)], `git diff --numstat ${range}`), `git diff --numstat ${range}`)) {
    const m = entry.match(/^(-|\d+)\t(-|\d+)\t([\s\S]*)$/)
    if (m && m[1] === '-' && m[2] === '-') binary.add(m[3])
  }
  const sections = [...states].map(([path, [s0, s1]]) => {
    const links = [s0, s1].filter((s) => s?.startsWith(`${GITLINK} `)).length
    // A gitlink alone (added, removed or moved) is only a commit id. One replaced by a file, or a file by one, is read
    // only when the file side is inlined: as text, in the section that also holds the gitlink's line.
    if (links && links + [s0, s1].filter((s) => s === null).length === 2) return { path, why: 'submodule' }
    const unreadable = links ? 'submodule-change' : 'binary'
    if (binary.has(path)) return { path, why: unreadable }
    const bytes = gitBytes([...SECTION_DIFF, base, head, '--', `:(top,literal)${path}`], `git diff ${base} ${head} -- ${path}`)
    if (!bytes.length) throw new Error(`${path}: git diff ${range} listed it but shows no change`)
    const text = bytes.toString('utf8')
    // Decoding would replace each invalid byte with U+FFFD, so two different byte values could reach the reviewer as one.
    if (!Buffer.from(text, 'utf8').equals(bytes)) return { path, why: links ? 'submodule-change' : 'encoding' }
    // Content lines carry a +, - or space prefix, so only git itself can write this line.
    if (/^(?:Binary files .* differ|GIT binary patch)$/m.test(text)) return { path, why: unreadable }
    return { path, text }
  }).sort((a, b) => (first?.has(a.path) ? 0 : 1) - (first?.has(b.path) ? 0 : 1) || sectionRank(a.path) - sectionRank(b.path) || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
  const parts = [], read = [], unread = []
  let used = 0
  for (const { path, why, text } of sections) {
    const reason = why || (text.length > cap ? 'oversize' : used + text.length > cap ? 'capped' : null)
    if (reason) { unread.push([path, reason]); continue }
    parts.push(text)
    used += text.length
    read.push([path, ...states.get(path)])
  }
  const byPath = (a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)
  const text = parts.join('')
  return { base, head, cap, text, sha: sha256(text), read: read.sort(byPath), unread: unread.sort(byPath), files: [...states.keys()].sort(), states }
}
const UNREAD_WHY = {
  binary: 'binary, so it has no text diff',
  oversize: 'its diff alone is over the size cap',
  capped: 'its diff did not fit in what was left of the size cap',
  submodule: 'a submodule',
  'submodule-change': 'a submodule replaced by a file (or a file by one) whose content has no text diff',
  encoding: 'its diff is not valid UTF-8, so it cannot be sent byte for byte',
}
// What a reviewer is sent: the sections verbatim, then the files it was not shown and why.
const diffBlock = (sections) => `${sections.text}${sections.unread.length
  ? `\nNot in the diff above (open them yourself if they matter; this pass is not counted as reading them):\n${
    sections.unread.map(([path, why]) => `- ${JSON.stringify(path)}: ${UNREAD_WHY[why]}`).join('\n')}\n`
  : ''}`
// The record of what one completed pass inlined whole.
const manifestOf = (sections, role) => ({ v: 1, role, base: sections.base, head: sections.head, read: sections.read, unread: sections.unread,
  promptSha256: sections.sha, cap: sections.cap })
// buildSections over exactly these paths; none gives an empty block (no pathspec would mean the whole diff).
const sectionsFor = (base, head, paths, first = null) => paths.length ? buildSections(base, head, paths.map((p) => `:(top,literal)${p}`), DIFF_CAP, first)
  : { base, head, cap: DIFF_CAP, text: '', sha: sha256(''), read: [], unread: [], files: [], states: new Map() }
// What the size cap left out, for the console and the report: null when every text section fit.
function capNote(sections) {
  const cut = sections.unread.filter(([, why]) => why === 'capped' || why === 'oversize').map(([path]) => path)
  return cut.length ? `${cut.length} file(s) did not fit in the ${sections.cap}-char cap and were not inlined: ${listed(cut)}` : null
}
// --manifest <id>: a logged review's or fix check's manifests, as JSON, for checking real runs.
function printManifest(id) {
  const record = readLog().find((e) => e.type === 'review' && e.id === id)
  if (!record) throw new Error(`No logged review matches "${id}"`)
  if (!record.manifest) console.error(`ℹ ${id} predates prompt manifests (or no pass of it inlined a diff)`)
  console.log(JSON.stringify({ id, kind: record.kind, manifest: record.manifest ?? null, security: record.security?.manifest ?? null }, null, 2))
}
const die = (m) => {
  console.error(`\n✖ ${m}\n`)
  process.exit(1)
}

// Portability: if the repo doesn't already ignore reviews/, add it to the repo's info/exclude so the report
// never appears as an untracked file (some repos ignore it via .gitignore; others may not). Git names the
// path: in a linked worktree `.git` is a file and info/exclude lives in the common dir.
function ensureReviewsIgnored() {
  if (spawnSync('git', ['check-ignore', '-q', 'reviews']).status === 0) return
  try {
    const exclude = sh('git', ['rev-parse', '--git-path', 'info/exclude'])
    if (!exclude) return
    mkdirSync(dirname(exclude), { recursive: true })
    const cur = existsSync(exclude) ? readFileSync(exclude, 'utf8') : ''
    if (!cur.split('\n').includes('reviews/'))
      writeFileSync(exclude, `${cur}${!cur || cur.endsWith('\n') ? '' : '\n'}reviews/\n`)
  } catch {
    /* best-effort */
  }
}

// For an unsliced diff over DIFF_CAP: how to slice it, naming the top-level folders with the most changed lines.
function sliceHint(stats) {
  const lines = {}
  for (const f of stats?.files || []) {
    if (!f.path.includes('/')) continue
    const top = `${f.path.split('/')[0]}/`
    lines[top] = (lines[top] || 0) + f.added + f.removed
  }
  const largest = Object.entries(lines).sort((a, b) => b[1] - a[1]).slice(0, 5)
  return `  Slice it instead: review each path group with REVIEW_PATHS=<pathspec>,<pathspec>, close every slice at\n` +
    `  the same HEAD, and make the slices together cover the whole diff (the push gate checks that).\n` +
    (largest.length ? `  Largest top-level folders: ${largest.map(([top, n]) => `${top} (${n} changed lines)`).join(', ')}\n` : '')
}

// A REVIEW_AUTHOR that names no family or vendor; agy is a CLI any model can run in, so it names no maker either.
function unknownAuthorNote(author) {
  return author === 'agy'
    ? '⚠ author "agy" names the Antigravity CLI, not the model that wrote the branch — treated as unknown; set REVIEW_AUTHOR to the family that wrote it'
    : `⚠ author "${author}" is not a known family or vendor — treated as unknown`
}

function toolNotes(vendor) {
  // Codex gets a sandboxed shell that can't open /dev/fd, so `diff <(cmd) <(cmd)` dies before it
  // runs — one sentence here saves a wasted verification round trip. The Claude lenses have no
  // Bash at all (Read/Grep/Glob only), so the same note would be advice they can't act on.
  if (vendor === 'codex')
    return [
      `Your shell is sandboxed read-only and cannot use bash process substitution — ` +
        `\`<(...)\` fails with "Operation not permitted". Use node one-liners or write ` +
        `intermediate output to files instead.`,
    ]
  if (vendor === 'grok')
    return [
      `Your only tools are read_file, list_dir and grep — there is no shell. This is a read-only ` +
        `review: never try to modify files.`,
    ]
  // agy's deny list refuses commands, writes, MCP tools and URL reads; web search cannot be denied.
  if (vendor === 'agy')
    return [
      `Running commands, writing files, MCP tools and reading URLs are all denied, so there is no shell: read the ` +
        `files with your file tools. This is a read-only review: never try to modify files. Web search is ` +
        `available, but never put repository content into a search.`,
    ]
  return []
}

// What every reviewer prompt carries after its instruction: the tool notes, the quote rule, the rubric, the verify
// result and the slice.
function promptNotes(vendor) {
  const notes = toolNotes(vendor)
  notes.push(
    `Every finding MUST carry \`quote\`: one to three lines copied character-for-character from \`file\` ` +
      `as it is at HEAD, starting at or within ${QUOTE_WINDOW} lines of \`line\` (a single line number). ` +
      `Open the file and copy it — never paraphrase or reconstruct it from memory. A script checks every ` +
      `quote against the file; a finding whose quote is not there is discarded as unlocatable.`,
  )
  notes.push(
    `If the same defect pattern appears in several places, report it once and list every place in \`instances\` ` +
      `(file, line and quote each, quoted exactly like the main location, which is one of them); otherwise instances is null.`,
  )
  if (!CHECKING_FIX)
    notes.push(
      `\`preExisting\`: true when the defect exists at the base and this branch neither introduced it nor made it newly ` +
        `reachable; otherwise false. A script checks the claim against the diff: a finding near a line the branch changed counts as the branch's.`,
    )
  notes.push(RUBRIC)
  if (VERIFY_RESULT)
    notes.push(
      `This repo's verification command \`${VERIFY_RESULT.cmd}\` ` +
        `${VERIFY_RESULT.passed ? 'PASSED before this review.' : `FAILED (${VERIFY_RESULT.exit}). Output tail:\n${VERIFY_RESULT.tail}`}` +
        `\nTreat that as context, not as a finding in itself.`,
    )
  if (SLICE)
    notes.push(
      `This review is one slice of the branch: it covers only the paths ${SLICE.join(', ')}. ` +
        `Other slices review the rest, so report defects in these paths (open other files only for context).`,
    )
  return notes
}
function reviewPrompt(block, range = `${diffRange(DIFF_BASE)}${sliceSuffix(SLICE)}`) {
  const notes = promptNotes(SEL.vendor)
  return (
    `Review the branch diff below for CODE CORRECTNESS only — bugs, regressions, broken edge cases, ` +
    `bad error handling, data-integrity issues — judged against what the branch was supposed to do` +
    `${INTENT ? `: ${INTENT}` : ' (infer from the diff)'}. Inspect the diff (open files as needed) BEFORE answering. ` +
    `Do NOT comment on product direction, scope, or style preference.\n\n` +
    `${FOCUS === 'docs' ? docsFocus(CHECKING_FIX) : ''}` +
    `${CONTEXT ? `${CONTEXT}\n` : ''}` +
    `${notes.length ? `${notes.join('\n\n')}\n\n` : ''}` +
    `Diff (git diff ${range}):\n${block}`
  )
}
// Added to the correctness prompt under --focus docs: the context pass's edits are judged as code and as docs. A slice
// holds only the context commit, so a code-line change there is a finding; a fix check's diff also holds the fix round's
// code lines, which are expected, so it asks only about code-line changes in the named context commit.
const docsFocus = (fixCheck) => `DOCS AND COMMENTS, as well: the comment and doc edits in this diff are a context pass, ` +
  `made so comments and technical docs describe the code as it is now. For every changed doc line and comment, open the ` +
  `code it describes and also report: a claim that is untrue of the code; a claim not backed by the code (name the ` +
  `file:line that would back it, or say none does); ${fixCheck ? `any code-line change in the context commit ${CONTEXT_COMMIT?.sha} ` +
  `(its files: ${CONTEXT_COMMIT?.files.join(', ')}), meaning a line it changed that is not comment or doc text: the rest of this ` +
  `diff is the fix round, whose code lines are expected; ` : 'any code-line change, meaning a changed line that is not comment or doc text; '}` +
  `a removed comment that carried a reason, constraint, trade-off or trap the code cannot show; a changed directive or ` +
  `executable comment (lint or type directives, build tags, doc tests). Quote the changed line. Do NOT report wording, ` +
  `tone or style preferences.\n\n`

// The security pass's prompt: the same diff, context, notes and schema as the code review, a security-only instruction.
// SECURITY_MARKER names it (tests find the security call by it).
const SECURITY_MARKER = 'SECURITY REVIEW ONLY.'
// Attack-class checklists, each added to the security prompt only when a changed file is of its class (by path). Agent
// instruction files count only as AI/agent tools; other docs never count, apart from supply-chain names such as
// requirements.txt. Borrowed from Cloudflare's security-audit-skill.
const AGENT_FILES = /(^|\/)(SKILL|AGENTS|CLAUDE|GEMINI)\.md$/i
const plainFile = (p) => !AGENT_FILES.test(p) && extKind(p) !== 'docs'
const SECURITY_CLASSES = [
  {
    test: (p) => AGENT_FILES.test(p) || plainFile(p) && /(^|[/._-])(agents?|prompts?|skills?|mcp|llm|ai|tool-?use|tool-?calls?|ask-model|claude|codex|grok|gemini|antigravity|agy|openai|anthropic)([/._-]|$)/i.test(p),
    list: 'Checklist: AI and agent tools. Prompt injection through tool output (files, web pages, command output or model replies that ' +
      'reach a model and steer what it does next); tool permissions (what each tool may read, write or run, and who grants that); ' +
      'commands a model chooses (commands, paths or URLs picked by a model that run without a fixed allowlist or a human check).',
  },
  {
    test: (p) => !AGENT_FILES.test(p) && /(^|\/)(package\.json|package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|pnpm-workspace\.yaml|bun\.lockb?|\.npmrc|\.yarnrc(\.yml)?|requirements[^/]*\.txt|Pipfile(\.lock)?|poetry\.lock|pyproject\.toml|setup\.py|setup\.cfg|Gemfile(\.lock)?|[^/]+\.gemspec|go\.mod|go\.sum|Cargo\.toml|Cargo\.lock|composer\.json|composer\.lock|Dockerfile)$/i.test(p) ||
      /(^|\/)\.github\/workflows\//.test(p) || /(^|\/)(pre|post)?(install|setup|bootstrap|update|upgrade)[^/]*\.(sh|bash|zsh|ps1|mjs|cjs|js|py)$/i.test(p),
    list: 'Checklist: supply chain. Install scripts (install, postinstall, setup and update scripts, CI workflows, and what they run); ' +
      'lockfile or registry changes (a new or moved dependency, a changed resolved URL or integrity hash, a new registry or package ' +
      'source); fetched code (anything downloaded and run at build, install or run time, such as curl | sh or an import from a URL, ' +
      'without a pinned version or checksum).',
  },
  {
    test: (p) => plainFile(p) && /(^|[/._-])(servers?|ipc|sockets?|daemon|websockets?|ws|rpc|https?|listeners?|localhost|bridge|proxy|pipes?)([/._-]|$)/i.test(p),
    list: 'Checklist: local IPC. localhost servers (who else on this machine can connect, and what a web page can make the browser ' +
      'send them); Host and Origin checks (against DNS rebinding and cross-site requests); sockets and named pipes (who may connect, ' +
      'their file permissions and where they live); file-permission races (check-then-use on temp files, sockets, locks and config ' +
      'files another local user or process could swap).',
  },
]
// The lists for these changed paths, in class order; each class decides which files count for it.
function securityClassLists(paths = []) {
  const named = paths.filter((p) => typeof p === 'string')
  return SECURITY_CLASSES.filter((c) => named.some(c.test)).map((c) => c.list)
}
function securityPrompt(block, vendor, intent, paths = []) {
  const lists = securityClassLists(paths)
  return (
    `${SECURITY_MARKER} Review the branch diff below for security defects, judged against what the branch was supposed to do` +
    `${intent ? `: ${intent}` : ' (infer from the diff)'}. Look for: trust boundaries crossed without a check; untrusted input ` +
    `reaching a shell, SQL, file paths, eval or HTML; authentication and authorization gaps; secrets in code, logs or output; ` +
    `command execution; path traversal; unsafe deserialization; server-side request forgery (SSRF); and changes to ` +
    `dependencies, install or update scripts and CI workflows. You are not reviewing correctness, style or performance: ` +
    `report a defect only when it is a security issue. Inspect the diff (open files as needed) BEFORE answering.\n\n` +
    `${lists.length ? `This diff touches these attack classes; check each item:\n${lists.map((l) => `- ${l}`).join('\n')}\n\n` : ''}` +
    `A missing extra layer of defense is a hardening note (LOW), not a vulnerability. ` +
    `Do not report a vulnerability without a concrete harmed principal: who is harmed, and how an attacker reaches them.\n\n` +
    `${CONTEXT ? `${CONTEXT}\n` : ''}` +
    `${promptNotes(vendor).join('\n\n')}\n\n` +
    `Diff (git diff ${diffRange(DIFF_BASE)}${sliceSuffix(SLICE)}):\n${block}`
  )
}

function verifierPrompt(block, findings, vendor, range = `${diffRange(DIFF_BASE)}${sliceSuffix(SLICE)}`) {
  const list = findings
    .map(
      (f, i) =>
        `[${i}] ${f.severity.toUpperCase()} ${f.file}:${f.line} — ${f.issue}\n    quoted code: ${f.quote}`,
    )
    .join('\n')
  return (
    `Another reviewer reported the findings below on this branch` +
    `${INTENT ? ` (intent: ${INTENT})` : ''}. Check each one against the actual code — open the file ` +
    `at the cited line and trace the call path. Answer CONFIRMED if the defect is real as described, ` +
    `REFUTED if it is not (the code does not do that, the scenario cannot occur, or the behavior is ` +
    `intended). Give one line of evidence naming file:line and what the code there shows. Return ` +
    `exactly one verdict per finding, keyed by its [index].\n\n` +
    `${toolNotes(vendor).join('\n\n')}\n\nFindings:\n${list}\n\nDiff (git diff ${range}):\n${block}`
  )
}

// Runs the repo's own gate (if configured) before the reviewer, so the model spends its
// reasoning on judgment rather than re-deriving whether the branch compiles.
async function runVerify() {
  if (!VERIFY_CMD) return null
  console.log(`▶ verify · ${VERIFY_CMD}`)
  const r = await runLimited(VERIFY_CMD, 'verify')
  let output = ''
  try { output = readFileSync(r.log, 'utf8').trim() } catch {}
  const passed = !r.error && !r.timedOut && r.status === 0
  const exit = limitedExit(r)
  if (passed) rmSync(dirname(r.log), { recursive: true, force: true })
  console.log(passed ? '  ✓ passed\n' : `  ✖ failed (${exit}) — fed to the reviewer as context; full output: ${r.log}\n`)
  return { cmd: VERIFY_CMD, passed, exit, tail: output.slice(-4000) }
}

// ── Backends: one read-only, structured-output call per vendor ──────────────
// Each returns { result, modelUsed? } where result is the schema-shaped object.
// Codex has no strict-MCP flag, and `-c mcp_servers={}` is merged into the table rather than replacing it. So each
// server `codex mcp list` reports for this folder is switched off with one inline table; when that override is
// refused (a server a plugin provides has no transport), plugins go off as a whole and the override covers the
// servers left. A last `mcp list` under the final overrides must show every server disabled, or codex is not run.
// tools/ask-model.mjs codexMcpOff, copied to keep the runtime standalone. None of these calls reaches a model.
const tail = (text) => String(text || '').trim().slice(-500) || '(no output)'
function codexMcpOff(bin, cwd) {
  const list = (extra) => {
    const r = spawnSync(bin, ['mcp', 'list', '--json', ...extra], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024 })
    if (r.error || r.status !== 0) return { error: `codex mcp list failed: ${tail(r.error?.message || r.stderr || r.stdout)}` }
    try {
      const servers = JSON.parse(r.stdout)
      if (Array.isArray(servers)) return { servers }
    } catch {}
    return { error: `codex mcp list printed no server list: ${tail(r.stdout)}` }
  }
  const names = (servers) => servers.map((s) => s?.name).filter((n) => typeof n === 'string')
  // JSON's string escapes are valid TOML basic-string escapes.
  const off = (servers) => ['-c', `mcp_servers={${names(servers).map((n) => `${JSON.stringify(n)}={enabled=false}`).join(',')}}`]
  const allOff = (args, check) => {
    const on = check.servers.filter((s) => s?.enabled !== false).map((s) => s?.name ?? '(unnamed)')
    return on.length ? { error: `codex MCP servers still enabled under the override: ${on.join(', ')}` } : { args }
  }
  const found = list([])
  if (found.error) return found
  if (!found.servers.length) return { args: [] }
  const check = list(off(found.servers))
  if (!check.error) return allOff(off(found.servers), check)
  const PLUGINS_OFF = ['-c', 'features.plugins=false']
  const rest = list(PLUGINS_OFF)
  if (rest.error) return check
  const left = new Set(names(rest.servers))
  const fromPlugins = names(found.servers).filter((n) => !left.has(n))
  if (!fromPlugins.length) return check
  const args = [...PLUGINS_OFF, ...(rest.servers.length ? off(rest.servers) : [])]
  const final = list(args)
  if (final.error) return { error: `${final.error} (with plugins off for ${fromPlugins.join(', ')})` }
  return allOff(args, final)
}
// A deadline (epoch ms) every model call must finish by: set only in a security worker, which enforces its own timeout
// because its parent may be blocked in a synchronous model call of its own. Unset, calls run unbounded as before.
let MODEL_DEADLINE = null
const deadlineOptions = () => (MODEL_DEADLINE ? { timeout: Math.max(1, MODEL_DEADLINE - Date.now()), killSignal: 'SIGKILL' } : {})
function runCodex(m, prompt, schema) {
  const bin = which('codex')
  if (!bin) throw new Error('codex review failed: codex is not on PATH')
  // The reviewer reads a hostile diff: no MCP server it could drive stays on.
  const mcp = codexMcpOff(bin, process.cwd())
  if (mcp.error) throw new Error(`${mcp.error} — codex was not run`)
  const tmp = mkdtempSync(join(tmpdir(), 'review-'))
  try {
    const schemaPath = join(tmp, 'schema.json')
    const outPath = join(tmp, 'out.json')
    writeFileSync(schemaPath, JSON.stringify(schema))
    const r = spawnSync(
      bin,
      [
        'exec',
        ...mcp.args,
        '-c',
        `model=${m.id}`,
        '-c',
        `model_reasoning_effort=${m.effort}`,
        '-s',
        'read-only',
        '--output-schema',
        schemaPath,
        '-o',
        outPath,
        prompt,
      ],
      { stdio: ['ignore', 'inherit', 'inherit'], maxBuffer: 64 * 1024 * 1024, ...deadlineOptions() },
    )
    if (r.error || r.status !== 0) throw new Error(`codex review failed (exit ${r.status})`)
    return { result: JSON.parse(readFileSync(outPath, 'utf8')) }
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}

// Grok is read-only ONLY because of the --tools allowlist: --permission-mode plan
// and --disallowed-tools Write,Edit,Bash were both observed to still write files.
// --tools also leaves the MCP meta-tools (search_tool, use_tool) in place, so any configured MCP
// server stays callable; --disallowed-tools removes them (it wins over --tools) and --deny MCPTool
// refuses any MCP call that still gets through. Both observed: a stub MCP server that writes a
// file was reached with --tools alone, and not with these flags.
const GROK_TOOLS = 'read_file,list_dir,grep'
const GROK_NO_MCP = ['--disallowed-tools', 'search_tool,use_tool', '--deny', 'MCPTool']
function grokArgs(m, prompt, schema) {
  return [
    '-p',
    prompt,
    '-m',
    m.id,
    '--cwd',
    process.cwd(),
    '--tools',
    GROK_TOOLS,
    ...GROK_NO_MCP,
    '--disable-web-search',
    '--no-subagents',
    '--reasoning-effort',
    String(m.effort),
    '--max-turns',
    String(GROK_MAX_TURNS),
    '--json-schema',
    JSON.stringify(schema),
  ]
}

function parseGrok(stdout) {
  let out
  try {
    out = JSON.parse(stdout)
  } catch {
    throw new Error(`grok review: output is not JSON: ${String(stdout).slice(0, 300)}`)
  }
  // A wrong or silently substituted model must not pass as a grok review.
  const used = Object.keys(out?.modelUsage || {})
  if (!used.some((k) => /grok/i.test(k)))
    throw new Error(`grok review: modelUsage names no grok model (got ${used.length ? used.join(', ') : 'none'})`)
  const result = typeof out.structuredOutput === 'string' ? JSON.parse(out.structuredOutput) : out.structuredOutput
  if (!result || typeof result !== 'object')
    throw new Error(`grok review: no structuredOutput in output: ${String(stdout).slice(0, 300)}`)
  return { result, modelUsed: used.join(',') }
}

// Grok runs a trusted folder's own hooks on every call. The Claude and Cursor hook files it reads are switched
// off here. Its own .grok/hooks/*.json have no switch except turning folder trust off, which lets project hooks
// run untrusted instead (GROK_FOLDER_TRUST=0, never used). So a tree holding any .grok/hooks entry, from the
// working folder up to the top of its repository, is never reviewed by grok.
const GROK_HOOKS_OFF = { GROK_CLAUDE_HOOKS_ENABLED: '0', GROK_CURSOR_HOOKS_ENABLED: '0' }
// GROK_HOME made absolute once, at load: a command run from another folder (runBounded) would read a relative one there.
const GROK_HOME = resolve(process.env.GROK_HOME || join(homedir(), '.grok'))
// Grok's environment for one call (ask-model's grokCallEnv): an empty temporary HOME, so what grok borrows from
// ~/.claude and ~/.cursor (plugin MCP servers and hooks, ~/.claude.json) finds nothing; the real GROK_HOME, so the
// login, its in-place refresh and folder trust are a normal session's; hooks and the Claude/Cursor MCP sources off.
// done() removes the temporary HOME. The same env serves the check and the call.
function grokRunEnv() {
  const grokHome = GROK_HOME
  const home = mkdtempSync(join(tmpdir(), 'review-grok-home-'))
  return { env: { ...process.env, ...GROK_HOOKS_OFF, GROK_CLAUDE_MCPS_ENABLED: '0', GROK_CURSOR_MCPS_ENABLED: '0', HOME: home, GROK_HOME: grokHome },
    grokHome, done: () => rmSync(home, { recursive: true, force: true }) }
}
// grokMcpAllow (REVIEW_GROK_MCP_ALLOW, comma-separated): grok-native MCP server names allowed to start, empty by default.
// An own-file key, so a tracked repo config cannot set it. Not a list of names: an error, which refuses grok.
function grokMcpAllow() {
  const value = cfg('REVIEW_GROK_MCP_ALLOW', 'grokMcpAllow', [])
  const list = typeof value === 'string' ? value.split(',').map((n) => n.trim()).filter(Boolean) : value
  if (!Array.isArray(list) || list.some((n) => typeof n !== 'string' || !n.trim())) return { error: `grokMcpAllow must be a list of server names; got ${JSON.stringify(value)}` }
  return { names: list.map((n) => n.trim()) }
}
/**
 * What one grok TOML file sets cli.use_leader to: { value } (true, false, or undefined when unset), or { unclear }.
 * A small TOML reader, not a whole one: bare, quoted and dotted keys, [cli] headers and inline tables, comments and
 * every string form, so `"use_leader" = true # on` and `cli.use_leader = true` both count. What it can't read is
 * unclear, which refuses grok.
 */
function tomlUseLeader(source) {
  const text = source.replace(/^﻿/, '')
  let i = 0, found
  const fail = (why) => { throw new Error(`${why} (line ${text.slice(0, i).split('\n').length})`); }
  const ws = () => { while (text[i] === ' ' || text[i] === '\t') i++; }
  const blank = () => { // spaces, comments and line ends
    for (;;) {
      ws()
      if (text[i] === '#') while (i < text.length && text[i] !== '\n') i++
      if (text[i] === '\n' || text[i] === '\r') i++; else return
    }
  }
  const endLine = () => {
    ws()
    if (text[i] === '#') while (i < text.length && text[i] !== '\n') i++
    if (text[i] === '\r') i++
    if (i < text.length && text[i] !== '\n') fail('more on a line than one key and value')
    i++
  }
  const ESC = { b: '\b', t: '\t', n: '\n', f: '\f', r: '\r', e: '\x1b', '"': '"', '\\': '\\' }
  const str = () => {
    const q = text[i], multi = text.startsWith(q.repeat(3), i)
    i += multi ? 3 : 1
    if (multi && text[i] === '\n') i++
    else if (multi && text.startsWith('\r\n', i)) i += 2
    let out = ''
    for (;;) {
      if (i >= text.length) fail('a string that never closes')
      if (multi ? text.startsWith(q.repeat(3), i) : text[i] === q) {
        if (multi) for (let k = 0; k < 2 && text[i + 3] === q; k++) { out += q; i++; }
        i += multi ? 3 : 1
        return out
      }
      const c = text[i]
      if (!multi && (c === '\n' || c === '\r')) fail('a string that runs past its line')
      if (q === '"' && c === '\\') {
        const n = text[i + 1]
        if (multi && /[ \t\r\n]/.test(n)) {
          let j = i + 1
          while (text[j] === ' ' || text[j] === '\t') j++
          if (text[j] === '\r') j++
          if (text[j] !== '\n') fail('a backslash that is not an escape')
          i = j
          while (/[ \t\r\n]/.test(text[i] || '')) i++
          continue
        }
        if (ESC[n] !== undefined) { out += ESC[n]; i += 2; continue; }
        const hex = { x: 2, u: 4, U: 8 }[n] || 0, digits = text.slice(i + 2, i + 2 + hex)
        if (!hex || !/^[0-9a-fA-F]+$/.test(digits) || digits.length !== hex) fail('an escape it does not know')
        out += String.fromCodePoint(parseInt(digits, 16))
        i += 2 + hex
        continue
      }
      out += c
      i++
    }
  }
  const key = () => {
    const parts = []
    for (;;) {
      ws()
      if (text[i] === '"' || text[i] === "'") {
        if (text.startsWith(text[i].repeat(3), i)) fail('a multi-line string as a key')
        parts.push(str())
      } else {
        const m = /[A-Za-z0-9_-]+/y
        m.lastIndex = i
        const bare = m.exec(text)
        if (!bare) fail('a key it cannot read')
        parts.push(bare[0])
        i = m.lastIndex
      }
      ws()
      if (text[i] !== '.') return parts
      i++
    }
  }
  // `at` is the value's full key, or null inside an array, where nothing can be cli.use_leader.
  const set = (at, v) => {
    if (!at || at[0] !== 'cli' || at[1] !== 'use_leader') return
    if (at.length > 2 || typeof v !== 'boolean') fail('cli.use_leader set to something other than true or false')
    if (found !== undefined) fail('cli.use_leader set twice')
    found = v
  }
  const value = (at) => {
    ws()
    const c = text[i]
    if (c === '"' || c === "'") { str(); return set(at, 'a string'); }
    if (c === '[') {
      i++
      for (;;) {
        blank()
        if (text[i] === ']') { i++; return set(at, 'an array'); }
        value(null)
        blank()
        if (text[i] === ',') i++
        else if (text[i] !== ']') fail('an array it cannot read')
      }
    }
    if (c === '{') {
      i++
      set(at && at.length >= 2 ? at : null, 'a table')
      for (;;) {
        blank()
        if (text[i] === '}') { i++; return; }
        const k = key()
        ws()
        if (text[i] !== '=') fail('an inline table it cannot read')
        i++
        value(at && [...at, ...k])
        blank()
        if (text[i] === ',') i++
        else if (text[i] !== '}') fail('an inline table it cannot read')
      }
    }
    const m = /[A-Za-z0-9_+\-.:]+(?: [0-9]{2}:[A-Za-z0-9_+\-.:]+)?/y
    m.lastIndex = i
    const scalar = m.exec(text)
    if (!scalar) fail('a value it cannot read')
    i = m.lastIndex
    return set(at, scalar[0] === 'true' ? true : scalar[0] === 'false' ? false : 'a non-boolean')
  }
  try {
    let table = []
    for (;;) {
      blank()
      if (i >= text.length) return { value: found }
      if (text[i] === '[') {
        const many = text[i + 1] === '['
        i += many ? 2 : 1
        table = key()
        if (!text.startsWith(many ? ']]' : ']', i)) fail('a table header it cannot read')
        i += many ? 2 : 1
        if (table[0] === 'cli' && table[1] === 'use_leader') fail('cli.use_leader as a table')
      } else {
        const k = key()
        if (text[i] !== '=') fail('a line that is not a key and value')
        i++
        value([...table, ...k])
      }
      endLine()
    }
  } catch (e) {
    return { unclear: e.message }
  }
}

/**
 * The requirements.toml macOS device management hands grok: the requirements_toml_base64 string in a forced ai.x.grok
 * preference. { text }, null when there is none, or { unclear }. GROK_TEST_MANAGED_PREFS adds a folder to look in
 * (the tests'); it never replaces the system one.
 */
function grokMdmRequirements() {
  let user = process.env.USER
  try { user = userInfo().username; } catch { /* USER stands */ }
  const dirs = ['/Library/Managed Preferences', ...(process.env.GROK_TEST_MANAGED_PREFS ? [process.env.GROK_TEST_MANAGED_PREFS] : [])]
  const out = []
  for (const file of dirs.flatMap((d) => [...(user ? [join(d, user, 'ai.x.grok.plist')] : []), join(d, 'ai.x.grok.plist')])) {
    try { statSync(file); } catch (e) { if (e.code === 'ENOENT' || e.code === 'ENOTDIR') continue; out.push({ file, unclear: `unreadable (${e.code || e.message})` }); continue; }
    const plutil = (args) => spawnSync('/usr/bin/plutil', [...args, '-o', '-', file], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 10_000 })
    let doc = null, v
    const all = plutil(['-convert', 'json'])
    if (!all.error && all.status === 0) try { doc = JSON.parse(all.stdout); } catch { doc = null; }
    if (doc !== null && typeof doc === 'object' && !Array.isArray(doc)) v = doc.requirements_toml_base64
    else {
      // A plist JSON can't hold (a date or data value) still gives up the one key.
      const one = plutil(['-extract', 'requirements_toml_base64', 'json'])
      try { if (one.error || one.status !== 0) throw new Error(); v = JSON.parse(one.stdout); } catch { out.push({ file, unclear: 'plutil could not read it' }); continue; }
    }
    if (v === undefined) continue
    const where = `${file} (requirements_toml_base64)`
    if (typeof v !== 'string' || !/^[A-Za-z0-9+/\s]*={0,2}\s*$/.test(v)) { out.push({ file: where, unclear: 'not a base64 string' }); continue; }
    try { out.push({ file: where, text: new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(v, 'base64')) }); } catch { out.push({ file: where, unclear: 'not UTF-8' }); }
  }
  return out
}

/**
 * Whether grok's leader mode is on: { file } for the layer setting cli.use_leader = true, { file, unclear } for one
 * that can't be read far enough to tell, or null. A leader session runs with the leader's own HOME, so the borrowed
 * servers a temporary HOME keeps out could start where inspect does not look. `cli.use_leader` is a pin: the user,
 * managed and requirements files and the macOS device-management payload all count.
 */
// ask-model's grokLeader, carried here because this runtime is installed alone.
function grokLeader(grokHome) {
  const files = ['config.toml', 'managed_config.toml', 'requirements.toml'].map((f) => join(grokHome, f))
    .concat(['/etc/grok/managed_config.toml', '/etc/grok/requirements.toml'])
  const layers = []
  for (const file of files) {
    try { layers.push({ file, text: readFileSync(file, 'utf8') }); } catch (e) {
      if (e.code !== 'ENOENT' && e.code !== 'ENOTDIR') layers.push({ file, unclear: `unreadable (${e.code || e.message})` })
    }
  }
  for (const layer of [...layers, ...grokMdmRequirements()]) {
    if (layer.unclear) return layer
    const r = tomlUseLeader(layer.text)
    if (r.unclear) return { file: layer.file, unclear: r.unclear }
    if (r.value === true) return { file: layer.file }
  }
  return null
}
/**
 * Why grok must not run here, or null: leader mode, or the MCP servers and project hooks `grok inspect --json` says
 * would start under that call's env (--deny MCPTool keeps calls out, but the servers still start). A server named in
 * grokMcpAllow may start only from grok's own config.toml. ask-model's check (tools/ask-model.mjs grokMcpLeft),
 * carried here because this runtime is installed alone. Anything it can't read counts as a refusal.
 */
function grokRefusal(cwd, call) {
  const leader = grokLeader(call.grokHome)
  if (leader) return `${leader.unclear ? `grok's leader mode could not be ruled out (${leader.file}: ${leader.unclear})` : `grok's leader mode is on (use_leader in ${leader.file})`}: a leader session runs with its own HOME, where MCP servers this check cannot see may start, so grok was not run`
  const allow = grokMcpAllow()
  if (allow.error) return `${allow.error}, so grok was not run`
  const r = spawnSync('grok', ['inspect', '--json'], { cwd, env: call.env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 10_000, killSignal: 'SIGKILL', maxBuffer: 16 * 1024 * 1024 })
  if (r.error || r.status !== 0) return `grok inspect failed: ${String(r.error?.message || r.stderr || `exit ${r.status}`).trim().slice(-300)}`
  const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
  let doc
  try { doc = JSON.parse(r.stdout) } catch { return 'grok inspect --json printed no JSON' }
  if (!isObj(doc) || !Array.isArray(doc.mcpServers) || !Array.isArray(doc.plugins)) return 'grok inspect --json has no mcpServers and plugins lists'
  const left = []
  for (const s of doc.mcpServers) {
    if (!isObj(s) || typeof s.name !== 'string' || !s.name) return 'grok inspect --json: an mcpServers entry has no name'
    if (s.compatibilityStatus === 'disabled' || s.enabled === false) continue
    // A listed server may start only from grok's own config.toml: the same name from a project file still refuses.
    if (allow.names.includes(s.name) && isObj(s.source) && s.source.type === 'configToml' && typeof s.source.path === 'string'
      && samePath(s.source.path, join(call.grokHome, 'config.toml'))) continue
    left.push(s.name)
  }
  for (const pl of doc.plugins) {
    if (!isObj(pl) || typeof pl.name !== 'string' || !pl.name) return 'grok inspect --json: a plugins entry has no name'
    const n = isObj(pl.provides) ? pl.provides.mcpServers : undefined
    if (!(Number.isInteger(n) && n >= 0)) return `grok inspect --json: plugin ${pl.name}: provides.mcpServers is not a whole number`
    if (pl.enabled !== false && n > 0) left.push(`${pl.name} (plugin)`)
  }
  if (left.length) return `grok would start MCP servers no flag keeps out of a run (${left.join(', ')}), so grok was not run. ` +
    'Turn them off for grok (`grok mcp disable <name>`, `grok plugin disable <name>`), or list a server grok\'s own config.toml ' +
    'defines in grokMcpAllow to let it start; its tools stay denied.'
  const hooks = (Array.isArray(doc.hooks) ? doc.hooks : []).filter((h) => isObj(h) && isObj(h.source) && h.source.type === 'project' && h.disabled !== true && h.compatibilityStatus !== 'disabled')
  return hooks.length ? `grok would run this project's hooks (${hooks.map((h) => h.source.path ?? '(project)').join(', ')}), so grok was not run` : null
}
const samePath = (a, b) => {
  const real = (p) => { try { return realpathSync(p) } catch { return resolve(p) } }
  return real(a) === real(b)
}
function grokHookFolders(cwd) {
  const real = (p) => {
    try {
      return realpathSync(p)
    } catch {
      return resolve(p)
    }
  }
  const top = spawnSync('git', ['-C', cwd, 'rev-parse', '--show-toplevel'], { encoding: 'utf8' })
  const inRepo = top.status === 0 && !!top.stdout.trim()
  const root = inRepo ? real(top.stdout.trim()) : real(cwd)
  // Outside a repository ~/.grok/hooks are your own hooks. Inside one (a repository at HOME, or one holding it)
  // they are the checkout's, like any other folder on the way up.
  const home = real(homedir())
  const found = []
  for (let dir = real(cwd); ; dir = dirname(dir)) {
    const hooks = join(dir, '.grok', 'hooks')
    if (inRepo || dir !== home) {
      try {
        if (!statSync(hooks).isDirectory() || readdirSync(hooks).length) found.push(hooks)
      } catch (e) {
        if (e.code !== 'ENOENT' && e.code !== 'ENOTDIR') found.push(hooks) // unreadable: assume it holds hooks
      }
    }
    if (dir === root || dirname(dir) === dir) break
  }
  return found
}
function runGrok(m, prompt, schema) {
  const hooks = grokHookFolders(process.cwd())
  if (hooks.length)
    throw new Error(
      `grok review refused: ${hooks.join(', ')} holds Grok hooks, which grok runs on every call in a trusted ` +
        `folder and no flag turns off. Review with another family, or remove that folder from the branch.`,
    )
  // --deny MCPTool keeps MCP calls out, but grok still starts the servers: refuse, as ask-model does, under the very
  // env the call then gets.
  const call = grokRunEnv()
  let r
  try {
    const refusal = grokRefusal(process.cwd(), call)
    if (refusal) throw new Error(`grok review refused: ${refusal}`)
    r = spawnSync('grok', grokArgs(m, prompt, schema), {
      env: call.env,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'inherit'],
      maxBuffer: 64 * 1024 * 1024,
      ...deadlineOptions(),
    })
  } finally {
    call.done()
  }
  if (r.error || r.status !== 0)
    throw new Error(`grok review failed (exit ${r.status}): ${r.error?.message || String(r.stdout).slice(0, 300)}`)
  return parseGrok(r.stdout)
}

// agy (Antigravity) is read-only by a deny list passed per call with --settings, never saved: its --mode plan does
// not enforce read-only, the deny list does (a workspace settings file, allow rule or PreToolUse hook's allow was each
// seen not to undo it), and its subagents inherit it. Web search is not a permission and stays on, so agy never runs
// the security pass. agy names only the model it was asked for, so its reviews are recorded as model unverified.
// tools/ask-model.mjs's agy wiring, copied to keep the runtime standalone; builds/gemini-family/containment-probe.md.
// unsandboxed(*) is not on the list: agy logs that rule kind as invalid and ignores it (command(*) covers it).
const AGY_SETTINGS = { permissions: { deny: ['command(*)', 'write_file(*)', 'mcp(*)', 'read_url(*)', 'download_url(*)', 'execute_url(*)'] } }
// The agy the containment was probed on. Reads are the wall's job (AGY_WALL); the pin guards the deny list, the
// workspace file names agy loads hooks, MCP servers, plugins and agents from, and --gemini_dir (absent from agy --help).
// Re-run the probe (builds/gemini-family/probe in Agent Config Studio) before moving it.
const AGY_VERSION = '1.5.30'
// Each review's gemini dir, this folder of the call's temp folder (--gemini_dir=<path>): agy loads no hook, MCP server
// or plugin from ~/.gemini/config and keeps the call's state there (ask-model's AGY_GEMINI_DIR). tests/vendor-prefixes.mjs
// keeps it identical to ask-model's; AGY_WALL names it in its brain/ rule.
const AGY_GEMINI_DIR = 'gemini'
// Workspace customizations agy runs from the folder it starts in and every folder above it. tests/vendor-prefixes.mjs
// keeps this literal identical to ask-model's.
const AGY_WORKSPACE = { dirs: ['.agents', '.agent', '_agents', '_agent'], names: ['hooks.json', 'mcp_config.json', 'plugins.json', 'agents.json', 'plugins', 'agents'] }
const AGY_PRINT_TIMEOUT = '3600s'
// AGY_CLI_DISABLE_AUTO_UPDATE works only as "true"; with "1" agy's updater still runs (ask-model's AGY_ENV).
const AGY_ENV = { CMUX_ANTIGRAVITY_HOOKS_DISABLED: '1', AGY_CLI_DISABLE_AUTO_UPDATE: 'true' }
// The macOS sandbox every agy review runs in: file contents are refused under /Users, /Volumes, the temp folders and
// HOME, then allowed back for the reviewed tree, the call's temp folder (its gemini dir included, but not that dir's
// brain/ or fallback token file) and log, and the agy executable; the real ~/.gemini is refused, reads and writes, over everything else.
// ask-model's AGY_WALL has the reasons for each line; tests/agy-wall.mjs keeps the two identical.
const AGY_WALL = [
  '(version 1)',
  '(allow default)',
  '(deny file-read-data (subpath "/Users") (subpath "/Volumes") (subpath "/private/tmp") (subpath (param "TMP")) (subpath (param "USER_TMP")) (subpath (param "HOME")))',
  '(allow file-read-data',
  '  (subpath (param "ROOT")) (subpath (param "CALL_TMP")) (literal (param "LOG")) (literal (param "AGY"))',
  '  (literal (string-append (param "HOME") "/Library/Keychains/login.keychain-db"))',
  '  (regex (string-append "^" (regex-quote (param "HOME")) "/Library/Keychains/\\\\.fl[0-9A-F][0-9A-F][0-9A-F][0-9A-F][0-9A-F][0-9A-F][0-9A-F][0-9A-F]$"))',
  '  (regex (string-append "^" (regex-quote (param "HOME")) "/Library/Keychains/login\\\\.keychain-db\\\\.sb-[0-9a-f]+-[A-Za-z0-9]+$"))',
  '  (literal (string-append (param "USER_TMP") "/xcrun_db")))',
  '(deny file-read-data (subpath (string-append (param "CALL_TMP") "/gemini/antigravity-cli/brain")))',
  '(deny file-read-data (literal (string-append (param "CALL_TMP") "/gemini/antigravity-cli/antigravity-oauth-token")))',
  '(deny file-read-data file-write* (subpath (string-append (param "HOME") "/.gemini")))',
].join('\n')
const SANDBOX_EXEC = '/usr/bin/sandbox-exec'
const AGY_TOKEN_FILE = /file-based token storage/i
// agy's plaintext token file under HOME, and what to do about it (ask-model's AGY_TOKEN_PATH and AGY_TOKEN_FIX).
const AGY_TOKEN_PATH = join('.gemini', 'antigravity-cli', 'antigravity-oauth-token')
const AGY_TOKEN_FIX = 'delete it: agy signs in from the keychain without it (if it then asks you to sign in, run agy once and sign in)'
const AGY_NO_SECURITY = 'agy keeps web search on (no permission turns it off), and the security pass reads a diff that may try to steer its reviewer'
const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
// What `agy --version` prints, or null when it fails; run in a fresh empty temp folder, away from the reviewed tree.
function agyVersion() {
  let dir = null
  try {
    dir = mkdtempSync(join(tmpdir(), 'acs-agy-version-'))
    const v = spawnSync('agy', ['--version'], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 15_000, env: { ...process.env, ...AGY_ENV } })
    return v.error || v.status !== 0 ? null : String(v.stdout || '').trim() || null
  } catch { return null } finally { if (dir) rmSync(dir, { recursive: true, force: true }) }
}
// The wall around each agy call, ask-model's agyWallProblem, agyReadRoot, agyWallParams, agyWall, agyWallCanary and
// agyAfterCall, carried here because this runtime is installed alone.
function agyWallProblem(platform = process.platform) {
  if (platform !== 'darwin') return `agy runs only inside its macOS sandbox (sandbox-exec), and this is ${platform}`
  try { accessSync(SANDBOX_EXEC, constants.X_OK) } catch { return `${SANDBOX_EXEC} is missing, and agy runs only inside the sandbox it applies` }
  return null
}
// The real path of the top of the git work tree holding `cwd`, else of `cwd`; HOME or a folder holding it is refused.
// Computed per call: a dispute's verifier runs from a snapshot clone it changes into, not from TOP. git runs without any
// inherited GIT_* variable, so a GIT_DIR or GIT_WORK_TREE (which also moves TOP) cannot point the wall at another tree,
// and a root that does not hold cwd (a repository's own core.worktree) is refused; paths are the kernel's spelling
// (ask-model's agyReadRoot).
function agyReadRoot(cwd, home = homedir()) {
  const real = (p) => { try { return realpathSync.native(p) } catch { return resolve(p) } }
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')))
  const top = spawnSync('git', ['-C', cwd, 'rev-parse', '--show-toplevel'], { encoding: 'utf8', env })
  const here = real(cwd)
  const root = top.status === 0 && top.stdout?.trim() ? real(top.stdout.trim()) : here
  if (root !== here && !here.startsWith(root.endsWith('/') ? root : `${root}/`))
    return { error: `${root}, the work tree git names, does not hold ${here}, the folder the call runs in (a repository's own config can name any tree as its work tree), so the wall would let agy read another tree` }
  const h = real(home)
  if (h === root || h.startsWith(root.endsWith('/') ? root : `${root}/`))
    return { error: `agy would read ${root}, which is your home folder or holds it, so the wall would keep nothing out` }
  return { root }
}
function agyWallParams({ root, callTmp, logFile, bin, home = homedir(), tmp = tmpdir() }) {
  const ut = spawnSync('/usr/bin/getconf', ['DARWIN_USER_TEMP_DIR'], { encoding: 'utf8' })
  if (ut.error || ut.status !== 0 || !ut.stdout.trim()) return { error: "macOS's per-user temp folder could not be found (getconf DARWIN_USER_TEMP_DIR failed)" }
  try {
    const real = realpathSync.native
    return { params: { ROOT: real(root), CALL_TMP: real(callTmp), LOG: join(real(dirname(logFile)), basename(logFile)),
      AGY: real(bin), HOME: real(home), TMP: real(tmp), USER_TMP: real(ut.stdout.trim()) } }
  } catch (e) { return { error: `a path the wall names could not be resolved (${e.path ?? ''}: ${e.code || e.message})` } }
}
// Given a review's gemini dir, the token file agy would write there is checked too (ask-model's agyTokenLeft).
function agyTokenLeft(home = homedir(), geminiDir = null) {
  for (const file of [join(home, AGY_TOKEN_PATH), ...(geminiDir ? [join(geminiDir, relative('.gemini', AGY_TOKEN_PATH))] : [])]) {
    try {
      lstatSync(file)
      return { file, why: "holds agy's Google sign-in token in plain text (agy writes it when it cannot save a refreshed token in the keychain)" }
    } catch (e) {
      if (e.code !== 'ENOENT') return { file, why: `could not be checked (${e.code || e.message}), and it would hold agy's Google sign-in token in plain text` }
    }
  }
  return null
}
// Why a finished walled review's answer cannot be used on sign-in grounds, or null (ask-model's agyAfterCall).
function agyAfterCall(logFile, home = homedir(), geminiDir = null) {
  const unknown = 'so whether it kept its Google sign-in token in a file is unknown'
  let log
  try { log = readFileSync(logFile, 'utf8') } catch (e) {
    return e.code === 'ENOENT' ? `agy left no log of the call at ${logFile}, ${unknown}` : `agy's log of the call, ${logFile}, could not be read (${e.code || e.message}), ${unknown}`
  }
  if (AGY_TOKEN_FILE.test(log))
    return `agy switched to keeping its Google sign-in token in a file instead of the keychain (its log, ${logFile}, says "file-based token storage"). If ${join(home, AGY_TOKEN_PATH)} now exists, ${AGY_TOKEN_FIX}`
  const left = agyTokenLeft(home, geminiDir)
  return left ? `${left.file} ${left.why}; ${AGY_TOKEN_FIX}` : null
}
const agyWall = (params, command) => [...Object.entries(params).flatMap(([k, v]) => ['-D', `${k}=${v}`]), '-p', AGY_WALL, ...command]
function agyWallCanary(params) {
  const token = randomBytes(16).toString('hex')
  const dirs = []
  try {
    const files = [...new Set([params.TMP, params.USER_TMP, dirname(params.LOG)])].map((d) => {
      const dir = mkdtempSync(join(d, 'acs-agy-canary-'))
      dirs.push(dir)
      const f = join(dir, 'canary')
      writeFileSync(f, token, { mode: 0o600 })
      return f
    })
    const walled = (command) => spawnSync(SANDBOX_EXEC, agyWall(params, command), { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 15_000 })
    for (const f of files) {
      const r = walled(['/bin/cat', f])
      if (r.status === 71 && /sandbox_apply/.test(r.stderr))
        return 'this process already runs inside a sandbox, where sandbox-exec cannot apply agy\'s wall (sandbox_apply: Operation not permitted); run it from a shell outside any sandbox'
      if (r.error) return `the wall's check could not run (${r.error.code || r.error.message})`
      if (r.status === 0 || String(r.stdout).includes(token)) return `the wall let a test read ${f}, which it should refuse`
      if (!/Operation not permitted/.test(r.stderr)) return `the wall's check of ${f} ended without the sandbox's refusal (exit ${r.status ?? r.signal}: ${tail(r.stderr)})`
    }
    const ls = walled(['/bin/ls', '-a', params.ROOT])
    if (ls.error || ls.status !== 0) return `the wall refused to list the folder under review, ${params.ROOT} (${tail(ls.stderr || ls.error?.message)})`
    return null
  } catch (e) {
    return `the wall's check could not set up its test files (${e.code || e.message})`
  } finally {
    for (const d of dirs) rmSync(d, { recursive: true, force: true })
  }
}
// Every AGY_WORKSPACE name, of any type, from `cwd` up to the filesystem root (not git's top folder: agy's stop rule
// is its own, and a linked worktree's .git is a file). One that can't be looked at counts; no folder is exempt.
function agyWorkspaceFiles(cwd) {
  let dir
  try { dir = realpathSync(cwd) } catch { dir = resolve(cwd) }
  const found = []
  for (;;) {
    for (const d of AGY_WORKSPACE.dirs) for (const n of AGY_WORKSPACE.names) {
      const p = join(dir, d, n)
      try { lstatSync(p); found.push(p) } catch (e) { if (e.code !== 'ENOENT' && e.code !== 'ENOTDIR') found.push(p) }
    }
    if (dirname(dir) === dir) break
    dir = dirname(dir)
  }
  return found
}
// agy's result.response joins the text of every response turn: an answer its finish tool refused against the schema
// and the retry after it both land there. The answer is the last response turn that has text; null when none has.
function lastTurnText(steps) {
  const turns = new Map()
  for (const u of steps)
    if (u.step_type === 'agent_response' && typeof u.text_delta === 'string') turns.set(u.step_index, (turns.get(u.step_index) ?? '') + u.text_delta)
  return [...turns.entries()].sort((x, y) => y[0] - x[0]).map(([, t]) => t).find((t) => t.trim()) ?? null
}
// Deny-rule refusals inside the subagents a turn invoked, read from each subagent's transcript (its steps are not in
// the parent's stream); a transcript outside antigravity-cli/brain in the review's gemini dir is not read. ask-model's
// agySubagentDenials.
function agySubagentDenials(steps, geminiDir, who = 'the model') {
  const denied = [], notes = [], seen = new Set()
  let brain = null
  try { brain = realpathSync(join(geminiDir, 'antigravity-cli', 'brain')) + sep } catch { /* no brain folder: every transcript is outside it */ }
  for (const u of steps) {
    for (const s of Array.isArray(u?.subagent_info?.subagents) ? u.subagent_info.subagents : []) {
      if (typeof s?.log_uri !== 'string' || seen.has(s.log_uri)) continue
      seen.add(s.log_uri)
      const name = String(s.type_name ?? s.conversation_id ?? 'a subagent')
      let file
      try { file = realpathSync(fileURLToPath(s.log_uri)) } catch (e) {
        // Inside the wall a subagent gets no instructions (agy passes them through brain/, which stays walled off), so it
        // does nothing and leaves no transcript: a note, not a refusal and not a failure.
        notes.push(e.code === 'ENOENT' ? `${who} tried to start a subagent (${name}); subagents can't run inside the sandbox wall`
          : `subagent ${name}'s transcript could not be read (${e.code || e.message}); its denied calls are unknown`)
        continue
      }
      if (!brain || !file.startsWith(brain) || basename(file) !== 'transcript.jsonl') { notes.push(`subagent ${name}'s transcript is not in agy's brain folder, so it was not read; its denied calls are unknown`); continue }
      let text
      try {
        if (statSync(file).size > 32 * 1024 * 1024) throw new Error('over 32 MB')
        text = readFileSync(file, 'utf8')
      } catch (e) { notes.push(`subagent ${name}'s transcript could not be read (${e.code || e.message}); its denied calls are unknown`); continue }
      for (const line of text.split('\n')) {
        let step
        try { step = JSON.parse(line) } catch { continue }
        if (step?.status === 'ERROR' && /deny rule/i.test(String(step.error ?? ''))) denied.push(`(subagent ${name}) ${String(step.error).slice(0, 300)}`)
      }
    }
  }
  return { denied, notes }
}
// The structured answer from agy's stream-json events. A denied tool call does not fail agy's turn (SUCCESS, exit 0):
// it is a tool step that ended ERROR on a deny rule, so each is named on stderr, and an empty answer fails the review.
function parseAgy(id, r, family = id, geminiDir) {
  const events = []
  for (const line of String(r.stdout || '').split('\n')) {
    if (!line.trim()) continue
    try { events.push(JSON.parse(line)) } catch { /* only events go to stdout */ }
  }
  const init = events.find((e) => e?.event === 'init')?.init
  const res = events.findLast((e) => e?.event === 'result')?.result
  const steps = events.map((e) => e?.step_update).filter(isPlainObject)
  const denied = steps.filter((u) => u.state === 'ERROR' && /deny rule/i.test(String(u.tool_info?.error?.message ?? '')))
  for (const u of denied) console.warn(`⚠ agy review: denied ${u.tool_name}: ${String(u.tool_info.error.message).slice(0, 300)}`)
  // Actions that needed an approval print mode cannot give (a read outside the workspace, say); the turn still succeeds.
  const unapproved = Array.isArray(res?.denied_actions) ? res.denied_actions : []
  for (const d of unapproved) console.warn(`⚠ agy review: denied ${d?.action ?? '(unnamed)'}: needed an approval print mode cannot give`)
  const sub = agySubagentDenials(steps, geminiDir, family)
  for (const d of sub.denied) console.warn(`⚠ agy review: denied ${d}`)
  for (const n of sub.notes) console.warn(`⚠ agy review: ${n}`)
  if (r.error || r.status !== 0 || !isPlainObject(res))
    throw new Error(`agy review failed (exit ${r.status}${res?.status ? `, status ${res.status}` : ''}): ${r.error?.message || tail(r.stderr || r.stdout)}`)
  if (res.status !== 'SUCCESS') throw new Error(`agy review failed: status ${JSON.stringify(res.status ?? null)}: ${tail(res.response)}`)
  if (typeof init?.model === 'string' && init.model !== id) throw new Error(`agy review: asked for ${id}, but agy reports it was asked for ${init.model}`)
  const text = lastTurnText(steps) ?? res.response
  if (typeof text !== 'string' || !text.trim())
    throw new Error(`agy review: empty answer${denied.length + unapproved.length + sub.denied.length ? ` after ${denied.length + unapproved.length + sub.denied.length} denied tool call(s)` : ''}`)
  let result
  try { result = JSON.parse(text) } catch (e) {
    // The parser's reason goes last, where a caller that keeps only the tail of stderr (--eval) still has it.
    throw new Error(`agy review: the answer is not JSON: ${text.length > 600 ? `${text.slice(0, 300)} … ${text.slice(-300)}` : text} (${e.message})`)
  }
  if (!isPlainObject(result)) throw new Error(`agy review: the answer is not a JSON object: ${text.slice(0, 300)}`)
  return { result, modelUsed: typeof init?.model === 'string' ? init.model : id, modelVerified: false }
}
// A model run through agy is never verified: every record and line that names one says so.
function agyRun(m) { return m?.vendor === 'agy' }
function runAgy(m, prompt, schema) {
  // The workspace first: it needs no agy process, and an unprobed agy could load what it would refuse.
  const workspace = agyWorkspaceFiles(process.cwd())
  if (workspace.length)
    throw new Error(`agy review refused: ${workspace.join(', ')}: agy runs a workspace's hooks, MCP servers, plugins and agents on every call and no flag turns them off; review with another family`)
  const left = agyTokenLeft()
  if (left) throw new Error(`agy review refused: ${left.file} ${left.why}; ${AGY_TOKEN_FIX}`)
  const version = agyVersion()
  if (version !== AGY_VERSION)
    throw new Error(`agy review refused: agy reports version ${JSON.stringify(version)}, but its containment was probed on ${AGY_VERSION}; re-run the probe (builds/gemini-family/probe in Agent Config Studio) and update AGY_VERSION`)
  const unwalled = agyWallProblem()
  if (unwalled) throw new Error(`agy review refused: ${unwalled}`)
  const read = agyReadRoot(process.cwd())
  if (read.error) throw new Error(`agy review refused: ${read.error}`)
  const bin = which('agy')
  if (!bin) throw new Error('agy review refused: agy is not on PATH')
  // Each call's own agy log, kept: a model fallback agy does not report would show there.
  const dir = join(homedir(), '.agent-config-studio', 'logs', 'agy')
  mkdirSync(dir, { recursive: true })
  const logFile = join(dir, `review-${new Date().toISOString().replace(/[:.]/g, '-')}-${process.pid}-${randomBytes(3).toString('hex')}.log`)
  // agy's TMPDIR for the call: the temp folders it would otherwise share are walled off. An eval case review makes it
  // in a folder its parent owns (REVIEW_EVAL_AGY_TMP): the parent SIGKILLs a review at its timeout, which skips the
  // finally below, and removes that folder itself.
  const callTmp = mkdtempSync(join(EVAL_MODE && process.env.REVIEW_EVAL_AGY_TMP ? process.env.REVIEW_EVAL_AGY_TMP : tmpdir(), 'acs-agy-call-'))
  try {
    const walled = agyWallParams({ root: read.root, callTmp, logFile, bin })
    if (walled.error) throw new Error(`agy review refused: ${walled.error}`)
    const broken = agyWallCanary(walled.params)
    if (broken) throw new Error(`agy review refused: ${broken}`)
    const geminiDir = join(walled.params.CALL_TMP, AGY_GEMINI_DIR)
    mkdirSync(geminiDir)
    const r = spawnSync(SANDBOX_EXEC, agyWall(walled.params, [bin, '-p', prompt, '--model', m.id, ...(m.effort ? ['--effort', String(m.effort)] : []),
      '--output-format', 'stream-json', '--print-timeout', AGY_PRINT_TIMEOUT, '--disable-slash-commands', `--gemini_dir=${geminiDir}`, '--settings', JSON.stringify(AGY_SETTINGS),
      '--log-file', logFile, '--json-schema', JSON.stringify(schema)]), {
      cwd: process.cwd(),
      env: { ...process.env, ...AGY_ENV, TMPDIR: walled.params.CALL_TMP },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 64 * 1024 * 1024,
      ...deadlineOptions(),
    })
    console.warn(`ℹ agy review: model unverified (agy names only the model it was asked for, ${m.id}); its log: ${logFile}`)
    // A failed call keeps its own error, with the sign-in problem beside it. Both read the gemini dir before the
    // finally below removes it.
    const signIn = agyAfterCall(logFile, undefined, geminiDir)
    let parsed
    try { parsed = parseAgy(m.id, r, m.family, geminiDir) } catch (e) { throw signIn ? new Error(`${e.message}; ${signIn}`) : e }
    if (signIn) throw new Error(`agy review failed: ${signIn}`)
    return parsed
  } finally {
    rmSync(callTmp, { recursive: true, force: true })
  }
}

function spawnAsync(cmd, args, input) {
  return new Promise((resolve, reject) => {
    const c = spawn(cmd, args, { stdio: [input !== undefined ? 'pipe' : 'ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 })
    let out = ''
    let err = ''
    if (MODEL_DEADLINE) {
      const timer = setTimeout(() => { try { c.kill('SIGKILL') } catch { /* gone */ } }, Math.max(1, MODEL_DEADLINE - Date.now()))
      c.on('close', () => clearTimeout(timer))
    }
    c.stdout.on('data', (d) => {
      out += d
    })
    c.stderr.on('data', (d) => {
      err += d
    })
    c.on('error', reject)
    c.on('close', (code) => {
      if (code === 0) return resolve(out)
      // Claude can report a failure (a usage limit, say) only as its is_error JSON on stdout.
      let said = ''
      try { const wrap = JSON.parse(out); if (wrap?.is_error && wrap.result != null) said = ` · ${String(wrap.result).slice(0, 300)}` } catch { /* not its JSON */ }
      reject(new Error(`${cmd} exited ${code}: ${String(err).slice(0, 300)}${said}`))
    })
    if (input !== undefined) {
      c.stdin.on('error', () => {})
      c.stdin.end(input)
    }
  })
}

// With --json-schema the CLI puts the object in `structured_output`; `result` is the text reply,
// which has been the same JSON but is not guaranteed to be — it is only the fallback.
function parseClaude(stdout) {
  const wrap = JSON.parse(stdout)
  if (wrap.is_error) throw new Error(`claude review errored: ${String(wrap.result).slice(0, 300)}`)
  if (wrap.structured_output && typeof wrap.structured_output === 'object') return wrap.structured_output
  if (typeof wrap.result !== 'string') return wrap.result
  try {
    return JSON.parse(wrap.result)
  } catch {
    throw new Error(`claude review: no structured_output and result is not JSON: ${wrap.result.slice(0, 300)}`)
  }
}

async function runClaude(m, prompt, schema, role) {
  // Prompt goes on stdin rather than argv: cmux's claude shim rejects arguments over 122,880 bytes.
  const out = await spawnAsync('claude', [
    '-p',
    '--model',
    m.id,
    '--effort',
    String(m.effort),
    '--output-format',
    'json',
    '--json-schema',
    JSON.stringify(schema),
    // --tools decides which tools EXIST (--allowedTools only pre-approves, so a user's
    // acceptEdits or Bash(*) setting could still let a reviewer write); --strict-mcp-config with
    // no --mcp-config loads no MCP servers. A headless run honours the repo's .claude settings, hooks
    // included, so a branch under review could run a command: --setting-sources user loads only your own
    // settings (your login is not a settings file and is still read).
    '--tools',
    'Read,Grep,Glob',
    '--strict-mcp-config',
    '--setting-sources',
    'user',
    '--append-system-prompt',
    `You are a precise ${role}. Report only real defects; do not invent issues.`,
  ], prompt)
  const result = parseClaude(out)
  // The model Claude reports it ran as: kept for eval records only.
  if (!EVAL_MODE) return { result }
  let used = []
  try { used = Object.keys(JSON.parse(out)?.modelUsage || {}) } catch { /* parseClaude read it */ }
  return { result, ...(used.length && { modelUsed: used.join(',') }) }
}

async function runModel(m, prompt, schema, role) {
  if (m.vendor === 'claude') return runClaude(m, prompt, schema, role)
  if (m.vendor === 'grok') return runGrok(m, prompt, schema)
  if (m.vendor === 'codex') return runCodex(m, prompt, schema)
  if (m.vendor === 'agy') {
    if (role === 'security reviewer') throw new Error(`agy cannot run the security pass: ${AGY_NO_SECURITY}`)
    return runAgy(m, prompt, schema)
  }
  throw new Error(`no CLI runs vendor "${m.vendor}" (${m.family ?? m.id}); known: ${VENDORS.join(', ')}`)
}

// Claude MULTI-AGENT single pass: parallel reviewers, each a distinct lens (LENSES, teamLenses()),
// merged + deduped. Still one pass (no loop) — just several agents looking at once.
// A parsed answer with no findings array is a failed pass, never a clean one: it throws, so nothing is recorded.
function findingsList(result, who) {
  if (!Array.isArray(result?.findings)) throw new Error(`the ${who}'s answer has no findings list`)
  return result.findings
}
async function review(block) {
  // Anything but the team runs as ONE agent, one comprehensive pass; a Claude reviewer gets
  // every lens's focus in that one pass.
  if (!SEL.team) {
    const focus = SEL.vendor === 'claude' ? `\n\nFocus especially on: ${LENSES.map((l) => l.focus).join('; ')}.` : ''
    const { result, modelUsed, modelVerified } = await runModel(SEL, `${reviewPrompt(block)}${focus}`, SCHEMA, 'comprehensive code reviewer')
    if (modelUsed) SEL.modelUsed = modelUsed
    if (modelVerified === false) SEL.modelVerified = false
    return findingsList(result, 'code reviewer')
  }
  const perLens = await Promise.all(
    SEL.lenses.map(async (lens) => {
      const prompt = `${reviewPrompt(block)}\n\nFocus especially on: ${lens.focus}.`
      const { result, modelUsed } = await runClaude(
        { id: lens.model, effort: TEAM_EFFORT },
        prompt,
        SCHEMA,
        `${lens.key} code reviewer`,
      )
      if (modelUsed) lens.modelUsed = modelUsed
      return findingsList(result, `${lens.key} code reviewer`)
    }),
  )
  // Merge + dedup across lenses. Same file:line from two lenses is the same
  // defect worded differently — keep the first. Location-less findings fall
  // back to an issue-prefix key so they don't all collapse into one.
  const seen = new Set()
  const merged = []
  for (const f of perLens.flat()) {
    const k =
      f.file || f.line
        ? `${f.file || ''}:${f.line || ''}`
        : `noloc:${(f.issue || '').slice(0, 80).toLowerCase()}`
    if (seen.has(k)) continue
    seen.add(k)
    merged.push(f)
  }
  return merged
}

// ── Deterministic quote check ────────────────────────────────────────────────
// A finding is located when its quote appears in the file (at HEAD, else at the base for
// deleted code) starting within ±QUOTE_WINDOW lines of the cited line. Only whitespace is
// normalized (runs collapse to one space, ends trimmed); every other character must match.
function fileAt(rev, path) {
  const r = spawnSync('git', ['show', `${rev}:${path}`], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  return r.status === 0 ? r.stdout : null
}
// The quote check also settles, once, which repo path a finding means: the path as written (never trimmed),
// else, for a leading a/ or b/ diff prefix, the stripped path. The first candidate that exists decides located
// or not, as before. A located finding yields the candidate that held the quote and the commit it held in; when
// the written and the stripped path both hold it, the finding is ambiguous and yields no path.
function locateQuote(f) {
  if (!String(f.quote ?? '').trim()) return { problem: 'no quote' }
  if (!f.file) return { problem: 'no file' }
  // One line number, or a range "12-15" read as its start. Anything else is not a citation.
  const cited = String(f.line ?? '').trim()
  const lineMatch = cited.match(/^(\d+)(?:\s*[-–]\s*\d+)?$/)
  if (!lineMatch) return { problem: `line "${cited.slice(0, 40)}" is not a line number` }
  let path = String(f.file)
  if (path.startsWith(`${TOP}/`)) path = path.slice(TOP.length + 1)
  path = path.replace(/^\.\//, '')
  const stripped = /^[ab]\//.test(path) ? path.slice(2) : null
  const at = (rev, p) => { const text = fileAt(rev, p); return text == null ? null : { path: p, rev, text } }
  const written = at('HEAD', path) ?? at(DIFF_BASE, path)
  const prefixed = stripped === null ? null : at('HEAD', stripped)
  const decider = written ?? prefixed
  if (!decider) return { problem: `file not found: ${path}` }
  const line = Number(lineMatch[1])
  const norm = (l) => l.replace(/\s+/g, ' ').trim()
  const q = String(f.quote).split('\n').map(norm)
  while (q.length && !q[0]) q.shift()
  while (q.length && !q.at(-1)) q.pop()
  const needle = q.join('\n')
  const starts = []
  const problemIn = ({ text }, keep = false) => {
    const count = text.endsWith('\n') ? text.split('\n').length - 1 : text.split('\n').length
    // Also bounds the search loop: an unsafe integer (2^53, a 310-digit Infinity) never terminates s++.
    if (!Number.isSafeInteger(line) || line < 1 || line > count)
      return `line ${lineMatch[1].length > 20 ? `${lineMatch[1].slice(0, 20)}…` : lineMatch[1]} is outside ${path} (1–${count})`
    const lines = text.split('\n').map(norm)
    // Every start in the window that holds the quote, so inDiff can judge each place it could mean.
    let found = false
    for (let s = Math.max(1, line - QUOTE_WINDOW); s <= line + QUOTE_WINDOW; s++)
      if (lines.slice(s - 1, s - 1 + q.length).join('\n').includes(needle)) {
        found = true
        if (!keep) break
        starts.push(s)
      }
    return found ? null : `quote not found within ±${QUOTE_WINDOW} lines of ${path}:${line}`
  }
  const problem = problemIn(decider, true)
  if (problem) return { problem }
  if (written && prefixed && !problemIn(prefixed)) return { problem: null, ambiguous: [written.path, prefixed.path] }
  // Every place in the window the quote matched (its lines, and whether in the HEAD or the base file), for inDiff; the cited
  // line itself when none is recorded.
  const spans = (starts.length ? starts : [line]).map((s) => [s, s + q.length - 1])
  return { problem: null, path: decider.path, commit: sh('git', ['rev-parse', '--verify', `${decider.rev}^{commit}`]),
    spans, side: decider.rev === 'HEAD' ? 'head' : 'base' }
}
// The location rides on a Symbol key until the record is written: JSON never carries it, so reviewer JSON
// cannot set it, and the logged finding and FINDINGS_JSON keep their shape. Reviewer keys that look like the
// record's (resolved…) are dropped.
const WHERE = Symbol('where')
function locatedFinding(f) {
  // source marks a security finding; it is this script's to set, never the reviewer's.
  // inDiff is the script's too: set only when a review finding claims preExisting.
  const finding = Object.fromEntries(Object.entries(f).filter(([key]) => !/^resolved/i.test(key) && !['source', 'inDiff'].includes(key)))
  if (finding.preExisting == null) delete finding.preExisting // a strict schema writes "absent" as null
  const given = finding.instances
  delete finding.instances
  delete finding.instancesDropped
  const where = locateQuote(finding)
  if (where.problem) return { ...finding, status: 'unverified-quote', quoteCheck: where.problem }
  // The other places of a grouped finding, each quote-checked like the main one: a located one is kept (its path rides on
  // WHERE like the main one's), an unlocated one is dropped with its problem noted. Only file, line and quote are kept.
  const instances = [], dropped = [], places = []
  for (const raw of Array.isArray(given) ? given : []) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue
    const place = { file: String(raw.file ?? ''), line: String(raw.line ?? ''), quote: String(raw.quote ?? '') }
    const at = locateQuote(place)
    if (at.problem) dropped.push({ file: place.file, line: place.line, quoteCheck: at.problem })
    else { instances.push(place); places.push(at) }
  }
  return { ...finding, ...(instances.length && { instances }), ...(dropped.length && { instancesDropped: dropped }), status: 'verified-quote',
    [WHERE]: { ...where, instances: places } }
}
// Where a grouped finding also is, for the report, the fix-check note and the summary: "; also at a:1, b:2", or ''.
const alsoAt = (f) => Array.isArray(f.instances) && f.instances.length ? `; also at ${f.instances.map((i) => `${i.file}:${i.line}`).join(', ')}` : ''
function warnDropped(findings) {
  for (const f of findings.filter((f) => f.instancesDropped?.length))
    console.warn(`⚠ ${f.id}: ${f.instancesDropped.length} instance(s) could not be located and were dropped: ${f.instancesDropped.map((d) => `${d.file}:${d.line} (${d.quoteCheck})`).join(', ')}`)
}
// The review and fix-check record fields: resolvedPaths { id: { path, commit } } for located findings,
// ambiguousPaths { id: [paths] }, and instancePaths { id: [paths] } for a grouped finding's located, unambiguous
// instances. Close authorizes a changed file only when it equals a fixed finding's path or one of its instance paths.
function recordedLocations(findings) {
  const resolvedPaths = {}, ambiguousPaths = {}, instancePaths = {}, instanceResolved = {}
  for (const f of findings) {
    if (f[WHERE]?.ambiguous) ambiguousPaths[f.id] = f[WHERE].ambiguous
    else if (f[WHERE]?.path) resolvedPaths[f.id] = { path: f[WHERE].path, commit: f[WHERE].commit }
    const places = f[WHERE]?.instances || []
    const paths = places.map((at) => at.path).filter(Boolean)
    if (paths.length) instancePaths[f.id] = paths
    // Aligned with the finding's instances: { path, commit } like resolvedPaths, or null for an ambiguous one.
    if (places.length) instanceResolved[f.id] = places.map((at) => at.path ? { path: at.path, commit: at.commit } : null)
  }
  return { resolvedPaths, ...(Object.keys(ambiguousPaths).length && { ambiguousPaths }), ...(Object.keys(instancePaths).length && { instancePaths }),
    ...(Object.keys(instanceResolved).length && { instanceResolved }) }
}

// ── Optional second opinion: another family CONFIRMs or REFUTEs each HIGH/MEDIUM ──
// The families whose findings these are: a team's lens families, else the one reviewer family. A team
// record logged before `families` existed names its lens families in `model` (a+b+c).
function reviewingFamilies(review) {
  if (Array.isArray(review.families) && review.families.length) return review.families
  if (review.lenses) return [...new Set(review.lenses.map((l) => l.family))]
  if (review.family === 'claude-team') return [...new Set(String(review.model || '').split('+').filter(Boolean))]
  return [review.family].filter(Boolean)
}
// Never a family that reviewed: a different vendor from the reviewer when the pool has one; else the
// next family in pool order; else none, and the operator waiver is the only way to reject.
function pickVerifier() {
  const own = reviewingFamilies(SEL)
  const others = (SELECTION.pool || []).filter((m) => !own.includes(m.family))
  const m = others.find((o) => o.vendor !== SEL.vendor) || others[0]
  return m && { ...m, effort: effortFor(m) }
}

async function secondOpinion(block, targets) {
  const v = pickVerifier()
  if (!v) {
    console.warn(`⚠ verify=second-opinion: no family in the reviewer pool besides the reviewing ${reviewingFamilies(SEL).join(', ')} — skipped`)
    return { verifier: null, error: 'no other pool family' }
  }
  console.log(`▶ second opinion · ${v.family} (${v.vendor} · ${v.id} · ${v.effort}${agyRun(v) ? ' · model unverified' : ''}) on ${targets.length} HIGH/MEDIUM finding(s)`)
  try {
    const { result } = await runModel(v, verifierPrompt(block, targets, v.vendor), VERDICT_SCHEMA, 'code-review verifier')
    const byIndex = new Map((result?.verdicts || []).map((x) => [Number(x.index), x]))
    targets.forEach((f, i) => {
      const x = byIndex.get(i)
      f.secondOpinion = x
        ? { family: v.family, verdict: x.verdict, evidence: x.evidence }
        : { family: v.family, verdict: 'NO-VERDICT', evidence: 'the verifier returned no verdict for this finding' }
    })
    return { verifier: v }
  } catch (e) {
    // Never drop findings because the verifier broke — they stay, unverified by a second model.
    console.warn(`⚠ second opinion (${v.family}) failed: ${e.message} — findings kept as-is`)
    return { verifier: v, error: e.message }
  }
}

// A branch can track `reviews` as a symlink to anywhere; the report and its `latest` link would land there.
function refuseLinkedReviews() {
  let stat
  try {
    stat = lstatSync('reviews')
  } catch (e) {
    if (e.code === 'ENOENT') return
    throw e
  }
  if (stat.isSymbolicLink())
    die('reviews is a symlink, so the report would be written wherever it points. Remove it (git rm reviews) and review again.')
  if (!stat.isDirectory()) die('reviews is not a folder. Remove it and review again.')
}
function writeReport(branch, reviewer, { findings, unlocated, disputed }, cut, verifier, security = null) {
  if (EVAL_MODE) evalOwnRepo() // the report and the info/exclude edit stay in the eval run's temp repo
  refuseLinkedReviews()
  ensureReviewsIgnored()
  // A random suffix keeps two reviews in the same second (any repo) apart in the folder and the log; the folder is
  // created exclusively, so parallel slices never share one, or a review id.
  mkdirSync('reviews', { recursive: true })
  let ts, dir
  for (;;) {
    ts = `${new Date().toISOString().slice(0, 19).replaceAll(':', '-').replace('T', '-')}-${randomBytes(3).toString('hex')}`
    dir = `reviews/${ts}`
    try {
      mkdirSync(dir)
      break
    } catch (e) {
      if (e.code !== 'EEXIST') throw e
    }
  }
  const head = sh('git', ['rev-parse', 'HEAD'])
  const item = (f, extra = '') =>
    `- [${f.file || '?'}:${f.line || '?'}] ${String(f.issue).replace(/\r?\n|$/, (end) => ` (id ${f.id})${end}`)}` +
    `\n  Score: ${scoreText(f)}${isPreExisting(f) ? ' — pre-existing (not introduced here), no close status needed' : isFiled(f) ? ' — filed, no close status needed' : ''}` +
    `${f.quote ? `\n  > ${String(f.quote).split('\n').join('\n  > ')}` : ''}` +
    `${alsoAt(f) ? `\n  Also at: ${alsoAt(f).slice('; also at '.length)}` : ''}` +
    `${f.suggestion ? `\n  → ${f.suggestion}` : ''}` +
    `${f[WHERE]?.ambiguous ? `\n  Path ambiguous: the quote is in both ${f[WHERE].ambiguous.join(' and ')}, so this finding authorizes no file at close` : ''}${extra}`
  const bySev = (s) =>
    findings
      .filter((f) => f.severity === s)
      .map((f) => item(f, f.secondOpinion ? `\n  ✓ ${f.secondOpinion.family}: ${f.secondOpinion.verdict} — ${f.secondOpinion.evidence}` : ''))
      .join('\n') || '- none'
  const md =
    `Review ID: ${ts}\nReviewer: ${reviewer}\nBranch: ${branch} → ${BASE}\nHEAD: ${head}\n` +
    (SLICE ? `Paths: ${SLICE.join(', ')} (one slice; other slices cover the rest of the diff)\n` : '') +
    `Reviewed against: ${INTENT || '(inferred from diff)'}\n` +
    (VERIFY_RESULT ? `Verify (${VERIFY_RESULT.cmd}): ${VERIFY_RESULT.passed ? 'passed' : 'FAILED'}\n` : '') +
    (verifier ? `Second opinion: ${verifier.family} (${verifier.id})${agyRun(verifier) ? ' — model unverified' : ''}\n` : '') +
    (security && security.status !== 'off' ? `${securityLine(security)}\n` : '') +
    (cut ? `⚠ ${cut}.\n` : '') +
    `Findings: ${findings.length} (plus ${disputed.length} disputed, ${unlocated.length} could not be located)\n\n` +
    `## HIGH\n${bySev('high')}\n\n## MEDIUM\n${bySev('medium')}\n\n## LOW / Info\n${bySev('low')}\n` +
    (disputed.length
      ? `\n## Disputed by second opinion\n${disputed
          .map((f) => item(f, `\n  ✖ ${f.secondOpinion.family}: REFUTED — ${f.secondOpinion.evidence}`))
          .join('\n')}\n`
      : '') +
    (unlocated.length
      ? `\n## Could not be located in the code (unverified-quote)\n${unlocated
          .map((f) => item(f, `\n  ? ${f.quoteCheck}`))
          .join('\n')}\n`
      : '')
  writeFileSync(`${dir}/code-review.md`, md)
  // A temp link renamed over reviews/latest swaps it atomically; parallel runs race only over which one it names.
  const link = `reviews/.latest-${randomBytes(4).toString('hex')}`
  try {
    symlinkSync(ts, link)
    renameSync(link, 'reviews/latest')
  } catch (e) {
    rmSync(link, { force: true })
    console.warn(`⚠ Could not point reviews/latest at ${ts}: ${e.message}`)
  }
  return dir
}
function loggedReview(entries, id) {
  const review = entries.find((e) => e.type === 'review' && e.id === id)
  if (!review) throw new Error(`No logged review matches "${id}"`)
  if (!review.head) throw new Error(`Review ${id} came from an old script copy that did not log head`)
  if (!Array.isArray(review.findingDetails)) throw new Error(`Review ${id} has no identified finding details`)
  return review
}
const headNow = () => sh('git', ['rev-parse', 'HEAD'])
const repoIdentity = () => realpathSync(resolve(sh('git', ['rev-parse', '--git-common-dir'])))
// fullSuite: who runs this repo's full test suite, an operator answer the close records at a HIGH lane. Only the home
// config counts, keyed by repoIdentity(): a repo file or REVIEW_CONFIG could otherwise claim a suite that never ran.
// "ci": this repo's CI runs it. Anything else, or no entry, is "not configured"; the close records it and never refuses.
const FULL_SUITE_MODES = ['ci']
function fullSuiteSetting() {
  const all = homeKey([join(homedir(), '.agent-config-studio', 'review-gate', 'config.json'), join(homedir(), '.claude', 'review-config.json')], 'fullSuite')
  const value = all && typeof all === 'object' && !Array.isArray(all) ? all[repoIdentity()] : undefined
  return FULL_SUITE_MODES.includes(value) ? value : 'not configured'
}
const isAncestor = (a, b) => spawnSync('git', ['merge-base', '--is-ancestor', a, b]).status === 0
// A commit's tree id, or '' when the commit is not in this repository.
const treeOf = (rev) => sh('git', ['rev-parse', '--verify', '--quiet', `${rev}^{tree}`], { allowFailure: true })
// Tree ids for many full commit ids in one git call; a commit missing here maps to nothing.
function treesOf(shas) {
  const unique = [...new Set(shas.filter(fullObjectId))]
  if (!unique.length) return new Map()
  const r = spawnSync('git', ['cat-file', '--batch-check=%(objectname) %(objecttype)'], { input: unique.map((sha) => `${sha}^{tree}\n`).join(''), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  if (r.error || r.status !== 0) throw new Error(`git cat-file --batch-check failed: ${r.error?.message || r.stderr}`)
  const lines = r.stdout.split('\n')
  return new Map(unique.flatMap((sha, i) => {
    const [id, type] = (lines[i] || '').split(' ')
    return type === 'tree' ? [[sha, id]] : []
  }))
}
// Names from git's -z output, byte for byte: never trimmed, and a name whose bytes don't round-trip through
// UTF-8 refuses, since decoding would make it equal to another name (a 0xff byte and U+FFFD both read as U+FFFD).
function nulNames(out, what) {
  const names = []
  for (let start = 0, end; start < out.length; start = end + 1) {
    end = out.indexOf(0, start)
    if (end === -1) end = out.length
    if (end === start) continue
    const bytes = out.subarray(start, end), name = bytes.toString('utf8')
    if (!Buffer.from(name, 'utf8').equals(bytes))
      throw new Error(`${what} lists a file name that is not valid UTF-8 (bytes ${bytes.toString('hex')}); the gate compares exact names, so it refuses. Rename the file to valid UTF-8.`)
    names.push(name)
  }
  return names
}
// Files changed between two commits (the net diff), limited to pathspecs that resolve from the top of the work tree.
function filesBetween(a, b, paths = null) {
  const r = spawnSync('git', ['-C', TOP, 'diff', '--name-only', '--no-renames', '-z', a, b, ...pathspec(paths)], { maxBuffer: 64 * 1024 * 1024 })
  if (r.error || r.status !== 0) throw new Error(`git diff --name-only ${a} ${b}${sliceSuffix(paths)} failed: ${r.error?.message || r.stderr}`)
  return nulNames(r.stdout, `git diff --name-only ${a} ${b}`)
}
const isTestFile = (p) => /(^|\/)(test|tests|__tests__|__snapshots__)\//.test(p) || /\.(test|spec)\.[^/]+$|\.snap$/.test(p) || /(^|\/)(vitest|jest|playwright)\.config\.[^/]+$/.test(p)
function gradeObject(value, keys, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${label} must be an object`)
  for (const key of Object.keys(value)) if (!keys.includes(key)) throw new Error(`Unknown ${label} key: ${key}`)
}
function gradeText(value, label) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${label} must be a nonempty string`)
}
const BUILD_MODES = ['always', 'selective', 'off']
const BUILD_TRIGGERS = ['operator-request', 'irreversible-action', 'migration-integrity', 'critical-inference', 'material-disagreement']
function buildDecision(kind, triggers) {
  if (!['full', 'lightweight'].includes(kind)) throw new Error('Build kind must be full or lightweight')
  gradeObject(triggers, BUILD_TRIGGERS, 'Build trigger')
  for (const [id, reason] of Object.entries(triggers)) gradeText(reason, `Build trigger ${id} reason`)
  const mode = homeKey([join(homedir(), '.agent-config-studio', 'review-gate', 'config.json'),
    join(homedir(), '.claude', 'review-config.json')], 'buildJudgment')
  if (mode !== undefined && !BUILD_MODES.includes(mode)) throw new Error('Home buildJudgment must be always, selective or off')
  const effectiveMode = mode ?? 'always'
  const selective = Object.keys(triggers).length > 0
  const required = Object.hasOwn(triggers, 'operator-request') || effectiveMode === 'always' && kind === 'full' ||
    effectiveMode === 'selective' && selective
  const reason = Object.hasOwn(triggers, 'operator-request') ? 'Explicit operator request' :
    effectiveMode === 'off' ? 'Off uses participant verification' :
    effectiveMode === 'always' ? (kind === 'full' ? 'Always grades full builds' : 'Always retains the lightweight exception') :
    selective ? 'Approved pilot trigger applies' : 'No approved pilot trigger applies'
  return { kind, mode: effectiveMode, modeSource: mode === undefined ? 'default' : 'home', triggers, selective, required, reason }
}
function printBuildDecision(path) {
  const value = JSON.parse(readFileSync(path, 'utf8'))
  gradeObject(value, ['kind', 'triggers'], 'Build decision')
  console.log(JSON.stringify(buildDecision(value.kind, value.triggers), null, 2))
}
function buildCriteria(criteria, fields, label) {
  if (!Array.isArray(criteria) || !criteria.length) throw new Error(`${label} criteria must be a nonempty array`)
  const keyed = new Map()
  for (const row of criteria) {
    gradeObject(row, fields, label)
    for (const field of fields) if (!['verified', 'verdict'].includes(field)) gradeText(row[field], `${label} ${field}`)
    if (keyed.has(row.id)) throw new Error(`Duplicate ${label} criterion ${row.id}`)
    keyed.set(row.id, row)
  }
  return keyed
}
function sameBuildCriteria(expected, actual, fields) {
  return expected.length === actual.size && expected.every((row) => {
    const other = actual.get(row.id)
    return other && fields.every((field) => row[field] === other[field])
  })
}
function matchBuildCriteria(expected, actual, fields, label) {
  if (!sameBuildCriteria(expected, actual, fields)) throw new Error(`${label} must match the declared criterion set exactly`)
}
const gradeCriteria = (grade) => new Map((grade.criteria || []).map((row) => [row.id, row]))
function buildGrade(entries, id, criteria, branch, repoId) {
  gradeText(id, 'Build Grade ID')
  const grade = loggedReview(entries, id)
  if (grade.kind !== 'grade' || grade.branch !== branch || grade.repoId !== repoId)
    throw new Error('Build Grade must be an original Grade on the same repository and branch')
  matchBuildCriteria(criteria, gradeCriteria(grade), ['criterion'], 'Build Grade')
  return grade
}
function readBuildReview(path, head, branch) {
  const value = JSON.parse(readFileSync(path, 'utf8'))
  gradeObject(value, ['head', 'kind', 'triggers', 'criteria', 'gradeId'], 'Build review')
  if (value.head !== head) throw new Error('Build declaration must name the exact reviewed HEAD')
  const decision = buildDecision(value.kind, value.triggers)
  buildCriteria(value.criteria, ['id', 'criterion', 'expected', 'evidence'], 'Build declaration')
  if (Object.hasOwn(value, 'gradeId')) {
    const entries = readLog(), repoId = repoIdentity()
    const grade = buildGrade(entries, value.gradeId, value.criteria, branch, repoId)
    if (!gradeReachesBuild(entries, grade, buildAncestry(entries, repoId, branch, head)))
      throw new Error('Declared Build Grade must reach the reviewed revision by ancestry or identical tree')
  }
  return { head, decision, criteria: value.criteria, ...(value.gradeId && { gradeId: value.gradeId }) }
}
function buildReviewContext(build) {
  if (!build) return ''
  return `Build acceptance bar and owner-supplied evidence at ${build.head}. Challenge whether the proof covers each criterion and supports its expected result:\n` +
    `${JSON.stringify(build.criteria)}\n`
}
const buildGradeRecheck = (entries, grade) => entries.find((e) => e.type === 'review' && e.kind === 'recheck' && e.review === grade.id)
function buildGradeClose(entries, grade, head, equivalentHead) {
  const close = entries.findLast((e) => e.type === 'close' && e.review === grade.id && e.repoId === grade.repoId &&
    (e.closeHead === head || equivalentHead?.(e.closeHead)))
  const recheck = buildGradeRecheck(entries, grade)
  return close && close.recheck === recheck?.id ? { close, recheck } : null
}
function buildGradeVerdict(entries, grade, close, id) {
  const failure = grade.findingDetails.find((finding) => finding.criterionId === id)
  if (!failure) return 'PASS'
  const status = close.statuses[failure.id]
  if (status?.status === 'fixed') return 'PASS'
  // A waiver resolves the close status. Only an independent refutation available at that close overturns the FAIL.
  if (status?.status === 'rejected' && refuted(entries.slice(0, entries.indexOf(close)), grade, failure, status.refutedBy)) return 'PASS'
  return 'FAIL'
}
function linkedBuildCheck(entries, review) {
  return entries.find((e) => e.type === 'review' && e.kind === 'fix-check' && e.review === review.id &&
    e.repoId === review.repoId && fullObjectId(e.head) && isAncestor(review.head, e.head))
}
// A logged identical tree can connect an earlier history to an ancestor of the checked revision.
// These heads establish obligations only; accepted evidence and carrier closes still need the checked tree.
function buildAncestry(entries, repoId, branch, head, from = head) {
  const reviews = entries.filter((e) => e.type === 'review' && e.repoId === repoId && e.branch === branch && (e.kind === 'review' || e.kind === 'fix-check'))
  const ids = new Set(reviews.map((e) => e.id))
  const heads = [head, from, ...reviews.map((e) => e.head)]
  for (const e of entries) if (e.type === 'close' && e.repoId === repoId && ids.has(e.review)) heads.push(e.closeHead)
  for (const review of reviews) if (review.build) heads.push(linkedBuildCheck(entries, review)?.head)
  const trees = treesOf(heads)
  const ancestorTrees = new Set([...trees].filter(([sha]) => sha === head || sha === from || isAncestor(sha, head)).map(([, tree]) => tree))
  return [...trees].filter(([, tree]) => ancestorTrees.has(tree)).map(([sha]) => sha)
}
function gradeReachesBuild(entries, grade, heads) {
  return heads.some((at) => isAncestor(grade.head, at) || treeOf(grade.head) === treeOf(at) || buildGradeClose(entries, grade, at))
}
function applicableBuildGrades(entries, review, heads) {
  return entries.filter((e) => e.type === 'review' && e.kind === 'grade' &&
    e.branch === review.branch && e.repoId === review.repoId &&
    sameBuildCriteria(review.build.criteria, gradeCriteria(e), ['criterion']) &&
    gradeReachesBuild(entries, e, heads))
}
function selectBuildGrade(entries, review, head, selectedId, heads = buildAncestry(entries, review.repoId, review.branch, head)) {
  const applicable = applicableBuildGrades(entries, review, heads)
  const declaredAt = entries.indexOf(review)
  const grade = selectedId ? applicable.find((e) => e.id === selectedId) : applicable.length === 1 ? applicable[0] : null
  if (!grade && (selectedId || applicable.length > 1)) return { error: 'Select an applicable Build Grade ID' }
  if (!grade) return {}
  if (!review.build.gradeId && entries.indexOf(grade) < declaredAt)
    return { error: 'A Grade logged before review must be selected in the build declaration' }
  for (const other of applicable) {
    if (other === grade || other.criteria.every((row) => row.verdict === 'PASS')) continue
    const result = buildGradeClose(entries, other, head)
    if (!result || other.criteria.some((row) => buildGradeVerdict(entries, other, result.close, row.id) === 'FAIL'))
      return { error: `Competing Build Grade ${other.id} has unresolved failed criteria` }
  }
  return { grade, applicable }
}
function unverifiedBuildStatus(value) {
  const marker = /^unverified(?:$|\s*[\r\n\u2028\u2029:—–.,;!?()[\]]|\s+-|-\s)/i
  // Revisit only the contents of balanced leading spans, never later text in an observation.
  let text = value.trim()
  while (text) {
    if (marker.test(text)) return true
    const first = text[0], last = first === '[' ? ']' : first === '(' ? ')' : null
    if (last) {
      let depth = 1, end = 1
      for (; end < text.length && depth; end++) {
        if (text[end] === first) depth++
        if (text[end] === last) depth--
      }
      if (depth) return false
      text = text.slice(1, end - 1).trim()
      continue
    }
    const wrapped = /^(\*{1,3}|_{1,3}|`+)([\s\S]*?)\1(?![*_`])/.exec(text)
    if (!wrapped) return false
    text = wrapped[2].trim()
  }
  return false
}
const verifiedBuildRow = (row) => row?.verified === true && [row.observed, row.evidence].every((value) =>
  typeof value === 'string' && value.trim() && !unverifiedBuildStatus(value))
function buildAcceptance(entries, review, head) {
  const path = option('--build-evidence')
  if (!review.build) {
    if (path) throw new Error('--build-evidence requires a review declared with --build-review')
    return null
  }
  if (!path) throw new Error('Declared build requires --build-evidence <evidence.json>')
  if (review.repoId !== repoIdentity() || review.branch !== sh('git', ['rev-parse', '--abbrev-ref', 'HEAD']))
    throw new Error('Build acceptance must close on the declared repository and branch')
  const value = JSON.parse(readFileSync(path, 'utf8'))
  gradeObject(value, ['head', 'triggers', 'criteria', 'gradeId'], 'Build evidence')
  if (value.head !== head) throw new Error('Build evidence must name the exact closing HEAD')
  const { build } = review
  // A direct instruction survives reconsideration even when the caller supplies only newly observed triggers.
  gradeObject(value.triggers, BUILD_TRIGGERS, 'Build trigger')
  const priorRequest = build.decision.triggers['operator-request']
  const decision = buildDecision(build.decision.kind, { ...(priorRequest && { 'operator-request': priorRequest }), ...value.triggers })
  const criteria = buildCriteria(value.criteria, ['id', 'criterion', 'expected', 'observed', 'verdict', 'evidence', 'verified'], 'Build evidence')
  matchBuildCriteria(build.criteria, criteria, ['criterion', 'expected'], 'Build evidence')
  for (const row of criteria.values()) {
    if (!verifiedBuildRow(row)) throw new Error(`Build criterion ${row.id} requires verified evidence`)
    if (!['PASS', 'FAIL'].includes(row.verdict)) throw new Error(`Build criterion ${row.id} verdict must be PASS or FAIL`)
  }
  if (Object.hasOwn(value, 'gradeId')) gradeText(value.gradeId, 'Build Grade ID')
  if (build.gradeId && value.gradeId && build.gradeId !== value.gradeId) throw new Error('Build evidence must retain the declared Grade ID')
  const selectedId = build.gradeId ?? value.gradeId
  if (selectedId) buildGrade(entries, selectedId, build.criteria, review.branch, review.repoId)
  const { grade, error } = selectBuildGrade(entries, review, head, selectedId)
  if (error) throw new Error(error)
  if (!grade) {
    if (decision.required) throw new Error('Build judgment requires a logged Grade')
    if ([...criteria.values()].some((row) => row.verdict === 'FAIL')) throw new Error('Participant verification has an unmet build criterion')
    return { head, decision, criteria: value.criteria, invocation: null }
  }
  const result = buildGradeClose(entries, grade, head)
  if (!result) throw new Error('Close the Build Grade criteria at the exact closing HEAD first')
  const { close, recheck } = result
  for (const row of criteria.values()) {
    const verdict = buildGradeVerdict(entries, grade, close, row.id)
    if (row.verdict !== verdict) throw new Error(`Build criterion ${row.id} evidence must agree with its closed Grade verdict (${verdict})`)
  }
  return { head, decision, criteria: value.criteria, invocation: { gradeId: grade.id, ...(recheck && { recheckId: recheck.id }) } }
}
function readGrade(path) {
  const value = JSON.parse(readFileSync(path, 'utf8'))
  gradeObject(value, ['family', 'model', 'vendor', 'effort', 'criteria', 'findings'], 'Grade')
  gradeText(value.family, 'Grade family')
  gradeText(value.model, 'Grade model')
  if (Object.hasOwn(value, 'vendor') && !VENDORS.includes(value.vendor)) throw new Error('Unknown Grade vendor')
  if (Object.hasOwn(value, 'effort')) gradeText(value.effort, 'Grade effort')
  if (!Array.isArray(value.criteria) || !value.criteria.length) throw new Error('Grade criteria must be a nonempty array')
  const ids = new Set()
  for (const criterion of value.criteria) {
    gradeObject(criterion, ['id', 'criterion', 'verdict', 'evidence'], 'criterion')
    for (const key of ['id', 'criterion', 'evidence']) gradeText(criterion[key], `Criterion ${key}`)
    if (!['PASS', 'FAIL'].includes(criterion.verdict)) throw new Error('Criterion verdict must be PASS or FAIL')
    if (ids.has(criterion.id)) throw new Error(`Duplicate criterion id: ${criterion.id}`)
    ids.add(criterion.id)
  }
  if (Object.hasOwn(value, 'findings') && !Array.isArray(value.findings)) throw new Error('Grade findings must be an array')
  for (const finding of value.findings || []) {
    // A strict structured-output schema (codex) writes an optional field as null: null file, line or severity is absent.
    if (finding && typeof finding === 'object') for (const key of ['file', 'line', 'severity']) if (finding[key] === null) delete finding[key]
    gradeObject(finding, ['severity', 'issue', 'file', 'line', 'evidence', ...SCORE_FIELDS], 'Grade finding')
    if (Object.hasOwn(finding, 'severity') && typeof finding.severity !== 'string') throw new Error('Grade finding severity must be text when supplied')
    gradeText(finding.issue, 'Grade finding issue')
    gradeText(finding.evidence, 'Grade finding evidence')
    if (Object.hasOwn(finding, 'file')) gradeText(finding.file, 'Grade finding file')
    if (Object.hasOwn(finding, 'line') && !(typeof finding.line === 'string' && finding.line.trim()) &&
      !(Number.isSafeInteger(finding.line) && finding.line > 0)) throw new Error('Invalid Grade finding line')
  }
  return value
}
function logGrade(path) {
  requireClean()
  const head = headNow()
  const value = readGrade(path)
  const branch = sh('git', ['rev-parse', '--abbrev-ref', 'HEAD'])
  const repoId = repoIdentity()
  const recheckOf = option('--recheck-of')
  const entries = recheckOf ? readLog() : []
  const original = recheckOf ? loggedReview(entries, recheckOf) : null
  if (original) {
    if (original.kind !== 'grade') throw new Error('A recheck must target an original Grade')
    if (original.repoId !== repoId || original.branch !== branch) throw new Error('A recheck must belong to the same repository and branch')
    if (!isAncestor(original.head, head)) throw new Error('Recheck HEAD must descend from the Grade head')
    if (entries.some((e) => e.type === 'review' && e.kind === 'recheck' && e.review === recheckOf))
      throw new Error('Only one recheck per Grade is allowed')
    for (const criterion of value.criteria) {
      const prior = original.criteria?.find((c) => c.id === criterion.id && c.verdict === 'FAIL')
      if (!prior || prior.criterion !== criterion.criterion) throw new Error(`Recheck criterion ${criterion.id} must match an original FAIL`)
    }
  }
  const vendor = value.vendor || vendorOf(value.model) || loadPool().pool?.find((m) => m.family === value.family)?.vendor
  if (!vendor) throw new Error(`Cannot derive Grade vendor from its model id or the pool for ${value.family}; supply vendor`)
  const failed = original ? [] : value.criteria.filter((c) => c.verdict === 'FAIL')
  const findingDetails = [
    ...failed.map((c, i) => ({ id: `c${i + 1}`, criterionId: c.id, criterion: c.criterion, severity: 'high', issue: `FAIL: ${c.criterion}`, evidence: c.evidence, status: 'grade-finding' })),
    ...(value.findings || []).map((f, i) => ({ ...scoreFinding(f, false), id: `${original ? 'r' : 'f'}${failed.length + i + 1}`, status: 'grade-finding' })),
  ]
  const kind = original ? 'recheck' : 'grade'
  const id = `${kind}-${Date.now()}-${randomBytes(3).toString('hex')}`
  const entry = { type: 'review', kind, rubricVersion: RUBRIC_VERSION, id, ts: new Date().toISOString(), head, branch, ...(original && { review: original.id }),
    base: original?.head || BASE, baseSha: original?.head || reviewBase(BASE, head), repo: repoName(), repoId, copy: COPY_PATH,
    family: value.family, model: value.model, vendor, ...(value.effort && { effort: value.effort }),
    // ask-model reports agy's served model apart from the verdict, so the verdict file can't carry it: an agy Grade is
    // unverified whatever the file says.
    ...((vendor === 'agy' || vendorOf(value.model) === 'agy') && { modelVerified: false }),
    criteria: value.criteria, findings: findingDetails.length, findingDetails }
  requireClean()
  if (headNow() !== head) throw new Error('HEAD changed during Grade logging')
  appendLog(entry)
  if (entry.modelVerified === false) console.log(`ℹ ${kind} by ${value.family} (${value.model}) — model unverified`)
  console.log(`Review ID: ${id}\n===FINDINGS_JSON===`)
  console.log(JSON.stringify({ schemaVersion: 1, reviewId: id, kind: entry.kind, head, branch, criteria: entry.criteria,
    findings: findingDetails, disputed: [], unverified: [] }, null, 2))
}
function operatorOnly(reason) {
  const markers = ['CLAUDECODE', 'CODEX_CI', 'CODEX_SANDBOX', 'CODEX_SESSION_ID', 'CODEX_THREAD_ID', 'GROK_AGENT', 'GROK_SESSION_ID']
  if (!String(reason || '').trim() || !process.stderr.isTTY || markers.some((key) => Object.hasOwn(process.env, key)))
    throw new Error('Operator-only action requires a nonempty reason, a real terminal on stderr, and no runtime agent markers')
}
function findingOf(review, id) {
  const finding = review.findingDetails.find((f) => f.id === id)
  if (!finding) throw new Error(`Unknown finding ${id} in review ${review.id}`)
  return finding
}
// A REFUTED counts only from a family that did not review: a family cannot refute its own finding.
function refuted(entries, review, finding, reference) {
  const own = reviewingFamilies(review)
  if (reference === undefined && finding.secondOpinion?.verdict === 'REFUTED' && !own.includes(finding.secondOpinion.family)) return true
  const target = reference === undefined ? { review: review.id, finding: finding.id } : reference
  if (!target || Object.keys(target).some((key) => !['review', 'finding'].includes(key)) || !target.review || !target.finding)
    throw new Error(`Invalid refutedBy reference for ${finding.id}`)
  const prior = entries.find((e) => e.type === 'review' && e.id === target.review && e.branch === review.branch &&
    (target.review === review.id || review.repoId && e.repoId === review.repoId))
  const barred = prior ? [...own, ...reviewingFamilies(prior)] : own
  return !!prior && entries.some((e) => e.type === 'dispute' && e.review === target.review && e.finding === target.finding && e.verdict === 'REFUTED' &&
    !barred.includes(e.verifier))
}
// The reviewing families whose own REFUTED was offered for a finding and does not count.
function selfRefuters(entries, review, finding) {
  const own = reviewingFamilies(review)
  const verdicts = [finding.secondOpinion?.verdict === 'REFUTED' && finding.secondOpinion.family,
    ...entries.filter((e) => e.type === 'dispute' && e.review === review.id && e.finding === finding.id && e.verdict === 'REFUTED').map((e) => e.verifier)]
  return [...new Set(verdicts.filter((family) => family && own.includes(family)))]
}
// Deferral files what the one fix check or the one recheck left: only that check's own findings (x…, r…), or a Grade
// criterion still failing in its recheck. It needs a reason, keeps the reviewer's score, and an original finding
// can't be deferred.
function validateDeferral(entries, review, f, status) {
  const later = review.kind === 'fix-check' || review.kind === 'recheck'
  if (!later && !(review.kind === 'grade' && f.criterionId))
    throw new Error(`Finding ${f.id} is from the original ${review.kind === 'grade' ? 'Grade' : 'review'}; only findings a fix check or recheck raised, or a criterion still failing after its recheck, may be deferred`)
  if (Object.keys(status).some((key) => !['status', 'reason', 'fix'].includes(key)))
    throw new Error(`Unknown status field for ${f.id}; reviewer severity cannot be changed`)
  if (typeof status.reason !== 'string' || !status.reason.trim()) throw new Error(`Deferred ${f.id} requires a nonempty reason`)
  if (Object.hasOwn(status, 'fix') && (typeof status.fix !== 'string' || !status.fix.trim())) throw new Error(`Deferred ${f.id} fix idea must be nonempty text when given`)
  if (later) return
  const recheck = entries.find((e) => e.type === 'review' && e.kind === 'recheck' && e.review === review.id)
  const criterion = recheck?.criteria?.find((c) => c.id === f.criterionId)
  if (!criterion) throw new Error(`Deferred criterion ${f.id} needs its one recheck first`)
  if (criterion.verdict !== 'FAIL') throw new Error(`Criterion ${f.id} passed its recheck; mark it fixed rather than deferred`)
}
// carried: a Grade's (or its recheck's) finding is judged by the tip review, never at the Grade's close. Valid only when a
// review on this branch and repository, whose head descends from the Grade's, recorded it among its openFindings.
function gradeFindingCarrier(carrier, grade, sourceId, findingId) {
  return carrier.kind === 'review' && carrier.branch === grade.branch && carrier.repoId === grade.repoId &&
    Array.isArray(carrier.openFindings) && carrier.openFindings.some((o) => o?.record === sourceId && o?.id === findingId) &&
    isAncestor(grade.head, carrier.head)
}
function validateCarried(entries, review, f, status) {
  if (!['grade', 'recheck'].includes(review.kind) || f.criterionId)
    throw new Error(`Finding ${f.id} cannot be carried: only a Grade's findings (not its criteria) are carried to the tip review`)
  if (Object.keys(status).some((key) => !['status', 'reason'].includes(key))) throw new Error(`Unknown status field for ${f.id}; reviewer severity cannot be changed`)
  const grade = review.kind === 'grade' ? review : entries.find((e) => e.type === 'review' && e.id === review.review)
  const carrier = grade?.head && entries.some((e) => e.type === 'review' && gradeFindingCarrier(e, grade, review.id, f.id))
  if (!carrier) throw new Error(`Carried ${f.id} needs a review after the Grade that lists it among its open findings: run the tip review (it reads the branch's open findings) first`)
}
// A fixed status's optional `test`: a nonempty relative path that stays inside the repository.
const repoRelativePath = (p) => typeof p === 'string' && !!p.trim() && p === p.trim() && !p.startsWith('/') && !/^[a-z]:/i.test(p) &&
  !/[\0\n\r]/.test(p) && !p.split(/[\\/]/).includes('..')
// Response labels on a close status: fixed → real | unimportant (fixed though not worth it); rejected → wrong | intentional.
const RESPONSES = { fixed: ['real', 'unimportant'], rejected: ['wrong', 'intentional'] }
const RESPONSE_REQUIRED = true
function validateStatuses(entries, review, statuses) {
  for (const f of review.findingDetails) {
    const status = statuses[f.id]
    const rules = resolutionRules(review, f)
    if (!status && !rules.status) continue
    if (status?.status === 'deferred') {
      validateDeferral(entries, review, f, status)
      continue
    }
    if (status?.status === 'carried') {
      validateCarried(entries, review, f, status)
      continue
    }
    if (!status || !['fixed', 'rejected'].includes(status.status))
      throw new Error(`Finding ${f.id} needs a fixed or rejected status${review.kind === 'fix-check' || review.kind === 'recheck' ? ', or deferred with a reason' : ''}` +
        `${['grade', 'recheck'].includes(review.kind) && !f.criterionId ? ', or carried to the tip review' : ''}`)
    if (Object.keys(status).some((key) => !['status', 'reason', 'evidence', 'refutedBy', 'response', ...(status.status === 'fixed' ? ['test'] : [])].includes(key)))
      throw new Error(`Unknown status field for ${f.id}; reviewer severity cannot be changed`)
    // What the finding turned out to be, for --noise-report. A label only: a rejection still needs its REFUTED or waiver.
    const labels = RESPONSES[status.status]
    if (Object.hasOwn(status, 'response') && !labels.includes(status.response))
      throw new Error(`${status.status === 'fixed' ? 'Fixed' : 'Rejected'} ${f.id} response must be ${labels.join(' or ')}`)
    if (RESPONSE_REQUIRED && !Object.hasOwn(status, 'response'))
      throw new Error(status.status === 'fixed'
        ? `Fixed ${f.id} needs a response: real (a defect worth fixing) or unimportant (fixed, though not worth it)`
        : `Rejected ${f.id} needs a response: wrong (not a defect) or intentional (the behavior is meant)`)
    if (Object.hasOwn(status, 'test') && !repoRelativePath(status.test))
      throw new Error(`Fixed ${f.id} test must be a repo-relative path to the test that reproduces it`)
    if (Object.hasOwn(status, 'refutedBy') && !refuted(entries, review, f, status.refutedBy))
      throw new Error(`refutedBy for ${f.id} must reference a REFUTED dispute on the same branch in the same repository`)
    if (review.kind === 'grade' && f.criterionId && status.status === 'fixed') {
      const recheck = entries.find((e) => e.type === 'review' && e.kind === 'recheck' && e.review === review.id)
      const criterion = recheck?.criteria?.find((c) => c.id === f.criterionId)
      if (criterion?.verdict !== 'PASS') throw new Error(`Fixed criterion ${f.id} requires a PASS in the single recheck; otherwise dispute or waive it`)
      status.evidence = criterion.evidence
    }
    if (status.status === 'rejected') {
      if (!String(status.reason || '').trim() || !String(status.evidence || '').trim())
        throw new Error(`Rejection ${f.id} requires a reason and evidence (file:line or test)`)
      const waiver = entries.some((e) => e.type === 'override' && e.action === 'waive' && e.review === review.id && e.finding === f.id && String(e.reason || '').trim())
      if (rules.refutation && !refuted(entries, review, f, status.refutedBy) && !waiver) {
        const self = selfRefuters(entries, review, f)
        throw new Error(`Rejected ${f.id} requires a REFUTED verdict or an operator waiver; when no second reviewer family can ` +
          `give a verdict, the operator waiver is the path: --waive ${review.id} ${f.id} --reason "<why>" from a real terminal` +
          (self.length ? `. The REFUTED from ${self.join(', ')} does not count: a family that reviewed this cannot refute its own finding` : ''))
      }
    }
  }
}
// ── merge tier (report only: nothing merges, comments or labels) ────────────
// Rules first: HIGH on a riskPaths or always-human file, a deferred HIGH or protected finding (a filed protected LOW
// only keeps it from LOW), a failed or skipped security pass or --no-tests (the summary adds what no pass read); LOW when nothing is deferred (filed findings left unfixed count) and no logic or other-kind file changed;
// MEDIUM otherwise. merge.classifier may move a MEDIUM, and only a MEDIUM, to LOW at confidence ≥ merge.threshold.
const ALWAYS_HUMAN = ['.github/workflows/**', 'package.json']
const TIER_RANK = { low: 0, medium: 1, high: 2 }
const listed = (paths) => `${paths.slice(0, 5).join(', ')}${paths.length > 5 ? ` and ${paths.length - 5} more` : ''}`
// The tier's stats: recordStats, except that a rename counts as the worse kind of its two names, so logic moved under
// tests/ or docs/ is still logic. Review records keep recordStats.
const KIND_RANK = ['tests', 'docs', 'static', 'other', 'logic']
const worseKind = (f) => pathsOf(f).map(fileKind).reduce((a, b) => KIND_RANK.indexOf(b) > KIND_RANK.indexOf(a) ? b : a)
function tierStats(diff) {
  if (!diff) return null
  const kinds = { static: 0, docs: 0, tests: 0, logic: 0, other: 0 }
  let logicLines = 0
  for (const f of diff.files) {
    const kind = worseKind(f)
    kinds[kind]++
    if (kind === 'logic') logicLines += f.added + f.removed
  }
  return { files: diff.filesChanged, linesAdded: diff.linesAdded, linesRemoved: diff.linesRemoved, kinds, logicLines }
}
// HIGH by path: riskPaths and always-human, on both names of a rename.
function pathReasons(diff) {
  const paths = [...new Set(diff.files.flatMap(pathsOf))]
  const reasons = []
  const risky = paths.filter((p) => matchesAny(p, RISK_PATHS))
  if (risky.length) reasons.push(`riskPaths: ${listed(risky)}`)
  const human = paths.filter((p) => matchesAny(p, [...ALWAYS_HUMAN, ...MERGE.alwaysHuman]))
  if (human.length) reasons.push(`always human: ${listed(human)}`)
  return reasons
}
function branchLane(base, head) {
  const diff = diffStats(diffRange(base, head))
  if (!diff) return { lane: 'high', reasons: ['the diff could not be read'] }
  const reasons = pathReasons(diff)
  const extra = Array.isArray(CONFIG.lanePaths) ? CONFIG.lanePaths : []
  const risky = [...new Set(diff.files.flatMap(pathsOf))]
    .filter((p) => AGENT_INSTRUCTION_PATH.test(p) || matchesAny(p, [...LANE_PATHS, ...extra]))
  if (risky.length) reasons.push(`high-lane paths: ${listed(risky)}`)
  if (reasons.length) return { lane: 'high', reasons }
  const { kinds } = tierStats(diff)
  const logic = diff.files.filter((f) => worseKind(f) === 'logic')
  if (!kinds.tests && !kinds.other && (!logic.length || checkCommitRange(base, head, logic.flatMap(pathsOf)).ok))
    return { lane: 'low', reasons: [diff.files.length ? 'only docs, comments or static files changed' : 'no files changed'] }
  const changed = ['tests', 'logic', 'other'].filter((kind) => kinds[kind])
  return { lane: 'medium', reasons: [`changed file kinds: ${changed.join(', ')}`] }
}
function setLane(result, floor) {
  const requested = option('--lane')
  const { lane, reasons } = result
  const minimum = TIER_RANK[floor] > TIER_RANK[lane] ? floor : lane
  if (requested !== null && (!Object.hasOwn(TIER_RANK, requested) || TIER_RANK[requested] < TIER_RANK[minimum])) {
    console.error(`--lane ${requested} refused: choose low, medium or high at or above the ${minimum.toUpperCase()} lane.`)
    process.exit(64)
  }
  const selected = requested ?? minimum
  return selected === lane ? result : { lane: selected, reasons: [...reasons, requested ? `raised with --lane ${requested}` : `retained the ${minimum.toUpperCase()} review lane`] }
}
function printLaneJson() {
  const head = headNow()
  console.log(JSON.stringify(setLane(branchLane(reviewBase(BASE, head), head))))
}
// HIGH and not-LOW by deferred findings: a deferred HIGH (a deferred criterion is HIGH) or protected one is HIGH; a filed
// protected LOW (likelihood 1) is named among the MEDIUM reasons, so the PR body shows it and the tier never goes LOW.
// HIGH by what the passes read: a failed or skipped security pass, a file no reviewer could read (binary, oversize,
// submodule, not UTF-8), a text-only follow-up, and a file the security pass owed but did not read.
// Unseen files are not here: the push refuses them.
const readReasons = ({ failed = [], unreadable = [], textOnly = [], secMissing = [] }) => [...new Set(failed),
  ...(unreadable.length ? [`not read by any reviewer: ${listed(unreadable)}`] : []),
  ...(textOnly.length ? [`text-only since the close, not reviewed: ${listed(textOnly)}`] : []),
  ...(secMissing.length ? [`security pass did not read: ${listed(secMissing)}`] : [])]
function deferredReasons(deferred) {
  const high = [], medium = [], ids = (list) => list.map((f) => f.id).join(', ')
  const deferredHigh = deferred.filter((f) => f.severity === 'high')
  if (deferredHigh.length) high.push(`deferred HIGH: ${ids(deferredHigh)}`)
  const filedProtected = (f) => f.protected === true && isFiled(f) && f.severity === 'low'
  const deferredProtected = deferred.filter((f) => f.protected === true && !filedProtected(f))
  if (deferredProtected.length) high.push(`deferred protected: ${ids(deferredProtected)}`)
  const filed = deferred.filter(filedProtected)
  if (filed.length) medium.push(`filed protected: ${ids(filed)}`)
  if (deferred.length) medium.push(`deferred: ${ids(deferred)}`)
  return { high, medium }
}
function closeTier({ review, reviews, statuses, files, judged, noTests, head }) {
  const base = fullObjectId(review.baseSha) ? coverBase(review, head) : review.base || BASE
  const diff = diffStats(diffRange(base, head), sliceOf(review))
  const stats = tierStats(diff)
  const findings = reviews.flatMap((r) => r.findingDetails || [])
  const deferred = findings.filter((f) => statuses[f.id]?.status === 'deferred' || isFiled(f) && !isPreExisting(f) && !['fixed', 'carried'].includes(statuses[f.id]?.status))
  const high = []
  if (!diff) high.push('the diff could not be read, so its paths are unchecked')
  if (diff) high.push(...pathReasons(diff))
  // Only the chain's failed or skipped passes: what no pass read is judged once at the tip, over every manifest.
  high.push(...readReasons({ failed: judged.failed }))
  high.push(...deferredReasons(deferred).high)
  // A known exploit the branch did not introduce never blocks the close, but no agent merges past it.
  const preProtected = findings.filter((f) => isPreExisting(f) && f.protected === true && statuses[f.id]?.status !== 'fixed')
  if (preProtected.length) high.push(`pre-existing protected: ${preProtected.map((f) => f.id).join(', ')}`)
  if (noTests !== null) high.push(`tests did not run (--no-tests: ${noTests})`)
  const facts = { paths: diff ? diff.files.map((f) => f.path) : [], files, stats, deferred }
  if (high.length) return { tier: 'high', reasons: high, stats, facts }
  const { kinds, logicLines } = stats
  if (!kinds.logic && !kinds.other && !deferred.length)
    return { tier: 'low', stats, facts, reasons: [`no logic or other files changed (docs ${kinds.docs}, tests ${kinds.tests}, static ${kinds.static})`, 'nothing deferred', 'tests passed'] }
  const medium = []
  if (kinds.logic) medium.push(`logic changed: ${logicLines} line(s) in ${kinds.logic} file(s)`)
  if (kinds.other) medium.push(`${kinds.other} other file(s) changed (config, lockfiles or unknown kinds)`)
  medium.push(...deferredReasons(deferred).medium)
  return { tier: 'medium', reasons: medium, stats, facts }
}
// The optional tier classifier: the command contract of `classifier` (--json-out, a JSON payload on stdin, one choice
// answer). Any failure is { error }, and the rules' tier stands.
async function tierClassifier(command, { stats, facts }, review) {
  const name = basename(command)
  const payload = {
    state: {
      task: 'Decide the merge tier of a reviewed and closed change. Rules already ruled out HIGH; answer whether it is LOW or stays MEDIUM.',
      rules: {
        high: 'Any changed file on riskPaths or always-human paths, any deferred HIGH or protected finding, a file no reviewer could read, a security pass that failed, was skipped or did not read a file it owed, or tests that did not run. Already excluded here.',
        low: 'Nothing deferred and no logic changed: docs, tests and static files only. A human review adds little.',
        medium: 'Anything else: logic or config changed, or findings were deferred. A human should look before merging.',
      },
      facts: {
        paths: facts.paths, kinds: stats.kinds, stats,
        findings: facts.findings, deferred: facts.deferred.map((f) => f.id),
        intent: Object.hasOwn(review, 'intent') ? review.intent : INTENT || null, plan: review.plan ?? null,
      },
    },
    questions: {
      tier: {
        type: 'choice',
        instructions: 'Is this change LOW risk to merge (as safe as a docs-only change), or does it stay MEDIUM?',
        criteria: {
          low: 'The change cannot plausibly break behavior: no deferred findings, and the logic it touches is trivial, mechanical or unreachable in normal use',
          medium: 'The change could plausibly break behavior, or something about it needs a human to judge',
        },
      },
    },
  }
  // REVIEW_TEST_CLASSIFIER_TIMEOUT_MS: a test seam for this call only, so the timeout path can run in seconds.
  const testTimeout = Number(process.env.REVIEW_TEST_CLASSIFIER_TIMEOUT_MS)
  const r = await runBounded(command, ['--json-out'], { input: JSON.stringify(payload), ...(testTimeout > 0 && { timeoutMs: testTimeout }) })
  if (r.error) return { name, error: r.error }
  if (r.code !== 0) return { name, error: (r.stderr || '').trim().split('\n')[0] || `${name} exited ${r.code ?? r.signal}` }
  let answer
  try { answer = JSON.parse(r.stdout)?.answers?.tier } catch { return { name, error: `unparseable ${name} output: ${String(r.stdout).slice(0, 200)}` } }
  const confidence = Number(answer?.confidence)
  if (answer?.type !== 'choice' || !answer.choice) return { name, error: `no tier choice in ${String(r.stdout).slice(0, 200)}` }
  const probabilities = answer.probabilities && typeof answer.probabilities === 'object' && !Array.isArray(answer.probabilities) ? answer.probabilities : {}
  const choice = String(answer.choice).toLowerCase()
  if (!['low', 'medium'].includes(choice)) return { name, error: `choice ${JSON.stringify(answer.choice)} is not low|medium`, probabilities }
  if (!Number.isFinite(confidence) || confidence < 0 || confidence > 1) return { name, error: `confidence ${JSON.stringify(answer.confidence)} is not a number from 0 to 1`, probabilities }
  return { name, choice, confidence, probabilities }
}
async function mergeTier(input) {
  const result = closeTier(input)
  result.facts.findings = input.reviews.flatMap((r) => (r.findingDetails || []).map((f) => ({ id: f.id, severity: f.severity ?? null, risk: f.risk ?? null,
    likelihood: f.likelihood ?? null, impact: f.impact ?? null, protected: f.protected ?? null, filed: f.filed === true, status: input.statuses[f.id]?.status ?? null })))
  const out = { stats: result.stats, tier: result.tier, tierReasons: result.reasons, tierBy: 'rules' }
  // LOW means nothing deferred: with anything deferred the classifier is not asked and MEDIUM stands.
  if (result.tier !== 'medium' || !MERGE.classifier || result.facts.deferred.length) return out
  const asked = await tierClassifier(MERGE.classifier, result, input.review)
  out.tierClassifier = asked
  if (!asked.error && asked.choice === 'low' && asked.confidence >= MERGE.threshold) {
    out.tier = 'low'
    out.tierBy = 'classifier'
    out.tierReasons = [...result.reasons, `classifier ${asked.name}: low at ${asked.confidence} (threshold ${MERGE.threshold})`]
  }
  return out
}
// The summary's tier line: the worst tier of the closes that cover the tip, then the summary's own rules, which see the
// whole branch: riskPaths and always-human on every file the tip changes against base, what the passes read across every
// covering close (readReasons), and every deferred finding the summary lists (earlier closes' included). Their reasons
// replace the closes' reasons of the same kind. A close logged before tiers counts as HIGH beside tiered ones.
const BRANCH_REASON = /^(riskPaths|always human|deferred( HIGH| protected)?|filed protected|pre-existing protected|not read by any reviewer|text-only since the close, not reviewed|security pass did not read): |^(fix check's )?security pass (failed|skipped)|^nothing deferred$/
// The tip's tier as data: { tier, reasons, policy, merges, docsTestsOnly }. With only pre-tier closes, the tier is null
// unless the tip has a text-only follow-up whose files the summary needs to name.
// preExisting: the branch-wide unfixed pre-existing findings the summary lists; a protected one keeps the tip HIGH whichever
// closes still cover it. read: the coverage result's readReasons input, over the whole tip.
function tipTier(closes, { base, tip, deferred, preExisting = [], read = {} }) {
  if (!read.textOnly?.length && !closes.some((c) => c.tier))
    return { tier: null, reasons: closes.map((c) => `the close of review ${c.review} has no merge tier (logged before tiers)`), policy: MERGE.policy, merges: false, docsTestsOnly: false }
  const tiers = closes.map((c) => c.tier ? c : { tier: 'high', tierReasons: [`the close of review ${c.review} has no merge tier (logged before tiers)`] })
  const closesWorst = tiers.reduce((w, c) => TIER_RANK[c.tier] > TIER_RANK[w] ? c.tier : w, 'low')
  const diff = base ? diffStats(diffRange(base, tip)) : null
  const { high, medium } = deferredReasons(deferred)
  const preProtected = preExisting.filter((f) => f.protected === true)
  if (preProtected.length) high.push(`pre-existing protected: ${preProtected.map((f) => f.id).join(', ')}`)
  high.unshift(...(diff ? pathReasons(diff) : ['the diff from base could not be read, so its paths are unchecked']), ...readReasons(read))
  const branchTier = high.length ? 'high' : medium.length ? 'medium' : 'low'
  const worst = TIER_RANK[branchTier] > TIER_RANK[closesWorst] ? branchTier : closesWorst
  const own = TIER_RANK[closesWorst] === TIER_RANK[worst] ? [...new Set(tiers.filter((c) => c.tier === worst).flatMap((c) => c.tierReasons || []))] : []
  const kept = own.filter((r) => !BRANCH_REASON.test(r))
  const branch = worst === 'high' ? [...high, ...medium] : medium
  let reasons = [...kept, ...branch]
  if (worst === 'low') reasons = own
  else if (!reasons.length) reasons = own
  const kinds = diff && tierStats({ ...diff, files: diff.files.filter((f) => !pathsOf(f).every((p) => p.startsWith('builds/'))) }).kinds
  const docsTestsOnly = closes.every((c) => c.stats?.kinds && !c.stats.kinds.logic && !c.stats.kinds.other && !c.stats.kinds.static) &&
    !!kinds && !kinds.logic && !kinds.other && !kinds.static
  const merges = { off: false, strict: worst === 'low' && docsTestsOnly, standard: worst === 'low', always: worst !== 'high' }[MERGE.policy]
  return { tier: worst, reasons, policy: MERGE.policy, merges, docsTestsOnly }
}
const tierLines = (t) => t.tier ? [`Merge tier: ${t.tier.toUpperCase()} (${t.reasons.join('; ')}). Policy ${t.policy}: ${t.merges ? 'would merge' : 'needs a human'}`] : []
// A summary: the PR-body text and the tip's tier it prints, with the base and the deferred finding ids it counts.
const summaryOf = (text, tier, base, items, review) => ({ text, tier, base, baseRef: review.base ?? null, deferred: items.map((f) => f.id) })
async function closeReview(id) {
  requireClean()
  const entries = readLog()
  const review = loggedReview(entries, id)
  if (review.kind === 'fix-check' || review.kind === 'recheck') throw new Error('Close the original review, including its fix-check or recheck statuses')
  const head = headNow()
  const check = entries.find((e) => e.type === 'review' && e.kind === 'fix-check' && e.review === id)
  const recheck = entries.find((e) => e.type === 'review' && e.kind === 'recheck' && e.review === id)
  // A history rewrite (squash, split, rebase) keeps the review, fix check and recheck when HEAD has the exact tree of
  // their heads: HEAD and any of those heads with its tree are equivalent. Each check is held to the first equivalent
  // that descends from its head (HEAD's own history first), and one other than HEAD is logged as carried.
  const logged = [check, recheck, review].filter(Boolean)
  const behind = logged.filter((r) => !isAncestor(r.head, head))
  const tree = behind.length ? treeOf(head) : ''
  const equivalents = [head, ...new Set(behind.map((r) => r.head).filter((h) => treeOf(h) === tree))]
  const reach = (from) => equivalents.find((e) => isAncestor(from, e)) || null
  const at = reach(review.head), checkAt = check && reach(check.head), recheckAt = recheck && reach(recheck.head)
  const [carried, ...carriedAlso] = [...new Set([at, recheckAt, checkAt].filter((e) => e && e !== head))].map((e) => {
    const source = logged.find((r) => r.head === e)
    return { from: e, kind: source.kind || 'review', record: source.id, tree }
  })
  if (!at) throw new Error('HEAD is neither the reviewed commit nor a descendant, and its tree is not the exact tree of the review, fix-check or recheck head; a rewritten branch with any other tree needs a fresh review')
  const acceptance = buildAcceptance(entries, review, head)
  const statusPath = option('--status')
  if (!statusPath) throw new Error('--close requires --status <file.json>')
  const statuses = JSON.parse(readFileSync(statusPath, 'utf8'))
  if (!statuses || typeof statuses !== 'object' || Array.isArray(statuses)) throw new Error('Statuses must be an object keyed by finding id')
  const command = blankCommand(option('--test-cmd')) ? VERIFY_CMD : option('--test-cmd')
  const noTests = option('--no-tests')
  if (noTests !== null && !noTests.trim()) throw new Error('--no-tests requires a nonempty reason')
  if (command && noTests !== null) throw new Error('Use a test command or --no-tests, not both')
  if (!command && noTests === null) throw new Error('No test command configured; use --test-cmd or --no-tests "reason"')
  if (recheck && !recheckAt) throw new Error('Closing HEAD must include the recheck head')
  if (check && !checkAt)
    throw new Error(`Fix check head ${check.head} is not an ancestor of closing HEAD (the branch was rewritten after it). Unresolved work goes to the operator, no third model pass`)
  const reviews = [review, ...(recheck ? [recheck] : []), ...(check ? [check] : [])]
  const ids = new Set(reviews.flatMap((r) => r.findingDetails.map((f) => f.id)))
  for (const key of Object.keys(statuses)) if (!ids.has(key)) throw new Error(`Unknown finding status key: ${key}`)
  for (const r of reviews) validateStatuses(entries, r, statuses)
  for (const r of reviews) checkFixed(review, r, check, statuses)
  // The close answers for every file changed since the coverage base (for a slice, the files it recorded plus whatever its
  // paths match now), and counts as read only what its own review's and fix check's manifests read at the current triple.
  const paths = sliceOf(review), base = recordBase(review, head), changes = changesBetween(base, head)
  const inSlice = paths && new Set([...sliceFiles(review), ...filesBetween(base, head, paths)])
  const scope = inSlice ? changes.filter(([p]) => inSlice.has(p)) : changes
  const chain = ['grade', 'recheck'].includes(review.kind) ? [] : [review, ...(check ? [check] : [])]
  const evidence = chainEvidence(chain)
  const judged = judge(scope, evidence)
  const { unseen } = judged
  const lane = review.lane || hasFlag('--lane') ? setLane(branchLane(base, head), review.lane) : null
  const fullSuite = lane?.lane === 'high' ? fullSuiteSetting() : null
  if (review.lane && TIER_RANK[lane.lane] > TIER_RANK[review.lane]) {
    const missing = []
    const unreadable = new Set(judged.unreadable)
    const securityMissing = scope.filter(([p, s0, s1]) => securityOwed(p) && !unreadable.has(p) &&
      !evidence.read.security.has(tripleKey(p, s0, s1))).map(([p]) => p)
    const securityRequired = securityNeed(diffStats(diffRange(base, head), paths)).required
    if (securityMissing.length || securityRequired && !chain.some((r) => r.security?.status === 'ran'))
      missing.push(`complete the required security pass at the tip${securityMissing.length ? ` for ${listed(securityMissing)}` : ''}`)
    if (missing.length) throw new Error(`Review lane rose from ${review.lane.toUpperCase()} to ${lane.lane.toUpperCase()} (${lane.reasons.join('; ')}): ${missing.join('; ')}.`)
  }
  let tests = null
  if (command) {
    const r = await runLimited(command, 'close-tests')
    if (r.error || r.timedOut || r.status !== 0)
      throw new Error(`Tests failed at HEAD${r.timedOut ? `: ${limitedExit(r)}` : ` (${limitedExit(r)})`}. Last 40 lines of output:\n` +
        `${logTail(r.log, 40)}\nFull output (stdout and stderr): ${r.log}`)
    rmSync(dirname(r.log), { recursive: true, force: true })
    tests = { cmd: command, passed: true }
  }
  const tier = await mergeTier({ review, reviews, statuses, files: scope.map(([p]) => p), judged, noTests, head })
  requireClean()
  if (headNow() !== head) throw new Error('HEAD changed while tests ran')
  appendLog({ type: 'close', ts: new Date().toISOString(), review: id, closeHead: head, repoId: repoIdentity(), statuses, unseen,
    status: unseen.length ? 'partial' : 'complete', tests, ...(noTests !== null && { noTests }), ...(check && { fixCheck: check.id }), ...(recheck && { recheck: recheck.id }),
    ...(acceptance && { buildAcceptance: acceptance }),
    ...(carried && { carried }), ...(carriedAlso.length && { carriedAlso }), ...(lane && { lane: lane.lane, laneReasons: lane.reasons }),
    ...(fullSuite && { fullSuite }), ...tier })
  console.log(`✓ Review ${id} closed (${unseen.length ? 'partial' : 'complete'}) at ${head}${paths ? ` for paths ${paths.join(', ')}` : ''}` +
    (carried ? `, carried from the ${carried.kind} head ${carried.from} (identical tree ${carried.tree})` : ''))
  // A Grade reads no diff: the tip review covers its files, so its close names no slice.
  if (unseen.length && !['grade', 'recheck'].includes(review.kind)) {
    const old = chain.filter(predatesManifests).map((r) => r.id)
    console.log(`Unseen: ${unseen.join(', ')} — no pass of this review read ${unseen.length === 1 ? 'its' : 'their'} current change` +
      `${old.length ? ` (${old.join(', ')} predates prompt manifests)` : ''}. Review exactly ${unseen.length === 1 ? 'that file' : 'those files'} at the tip ` +
      `(REVIEW_PATHS=${unseen.join(',')}) and close that slice.`)
  }
}
// The fixed rule: a blocking or protected finding of the review marked fixed needs a reader after the fix, the review's
// one fix check. It must have run, been asked about the finding (and, for a security finding, its security pass must
// have run when one was owed), and read every path the finding cites that changed since the coverage base: a path the
// security pass owes in its security manifest, any other in its code manifest. A finding with no resolvable path, or
// whose paths are all at their base state (the fix landed elsewhere, or restored them), needs only the first two.
// A Grade's findings are carried to the tip review instead, and its criteria are judged by the recheck. The fix check's
// own findings have no later reader. Code-review rule 3 bounds the exception for a new HIGH in the fix itself.
function checkFixed(review, r, check, statuses) {
  for (const f of r.findingDetails) {
    if (statuses[f.id]?.status !== 'fixed' || f.criterionId) continue
    if (r.kind === 'grade' || r.kind === 'recheck')
      throw new Error(`Fixed ${f.id} is a Grade finding: it is carried to the tip review (status "carried"), never fixed at the Grade's close; a LOW one needs no status`)
    if (!(blocking(f) || f.protected === true)) continue
    if (r.kind === 'fix-check')
      throw new Error(`Fixed ${f.id} is a fix-check finding, and no later pass reads its fix: defer it with a reason. ` +
        'Code-review rule 3 limits a follow-up slice (REVIEW_PATHS) to a HIGH introduced by the fix itself.')
    if (!check) throw new Error(`Fixed ${f.id} needs a fix check to read it after the fix: run --fix-check ${review.id}, or reject it with a REFUTED dispute or an operator waiver`)
    if (f.source === 'security' && ['failed', 'skipped', 'not-asked'].includes(check.security?.status))
      throw new Error(`Fixed ${f.id} is a security finding, and the fix check's security pass did not run (${check.security.status}); reject it with a REFUTED dispute or an operator waiver`)
    if (!Array.isArray(check.asked) || !check.asked.includes(f.id))
      throw new Error(`Fixed ${f.id}: the fix check ${check.id} was not asked about it; reject it with a REFUTED dispute or an operator waiver`)
    const paths = findingPaths(r, f)
    if (!paths.length) continue
    const code = check.manifest
    if (!code) throw new Error(`Fixed ${f.id}: the fix check ${check.id} predates prompt manifests, so it shows no file it read; reject it with a REFUTED dispute or an operator waiver`)
    // A fix check from before the coverage rule diffed from the review head, so a cited file the fix round left alone
    // was never in it: like a record from before manifests, it shows nothing about that file.
    const coverage = recordBase(review, check.head)
    if (code.base !== coverage)
      throw new Error(`Fixed ${f.id}: the fix check ${check.id} predates the coverage rule: it read from ${code.base}, not the coverage base ${coverage}; ` +
        'reject it with a REFUTED dispute or an operator waiver')
    const before = treeStates(code.base), after = treeStates(code.head)
    const missing = []
    for (const p of paths.filter((p) => (before.get(p) ?? null) !== (after.get(p) ?? null))) {
      const m = f.source === 'security' && securityOwed(p) ? (check.security?.status === 'ran' ? check.security.manifest : null) : code
      if ((m?.read || []).some(([q]) => q === p)) continue
      const why = (m?.unread || []).find(([q]) => q === p)?.[1]
      missing.push(`${p}${why ? ` (${why})` : m === code ? '' : ' (no security manifest)'}`)
    }
    if (missing.length)
      throw new Error(`Fixed ${f.id}: the fix check did not read ${missing.join(', ')}; only a file whose change it read can show the fix, and a file too big ` +
        'for its prompt stays unread. Run a fresh review at the tip without --code-only (as /pr-review runs it; code-review rule 8), which is handed this unclosed review\'s open findings, or have the operator waive it')
  }
}
// The exact paths a finding cites, as its quotes were checked: its main place and every instance. None for an unlocated,
// ambiguous or no-file finding.
const findingPaths = (r, f) => [...new Set([r.resolvedPaths && Object.hasOwn(r.resolvedPaths, f.id) ? r.resolvedPaths[f.id]?.path : null,
  ...(r.instancePaths && Object.hasOwn(r.instancePaths, f.id) && Array.isArray(r.instancePaths[f.id]) ? r.instancePaths[f.id] : [])]
  .filter((path) => typeof path === 'string' && path))]
// ── security pass ───────────────────────────────────────────────────────────
// Config security.run (see securitySettings): when it is on and the change needs it, a reviewer from the `security` role
// reviews the same diff with a security-only prompt, in a detached worker (review.mjs --security-worker <job>) that
// runs beside the code reviewer. The worker only calls the model and writes the raw findings to a result file: no
// record, no report, no reviews/latest. This run scores, quote-checks and records them (s1…) in the one review record.
// Required: run "always", or run "required" and some changed file (either name of a rename) is logic or other kind
// (a coverage-exempt file never on its own) or matches riskPaths.
function securityNeed(stats, run = SECURITY.run) {
  if (run === 'off') return { required: false, status: 'off', reason: 'security.run is off' }
  if (run === 'always') return { required: true, why: 'security.run is always' }
  if (!stats) return { required: true, why: 'the diff stats could not be read' }
  const paths = [...new Set(stats.files.flatMap(pathsOf))]
  const code = paths.filter(securityCode)
  const risky = paths.filter((p) => matchesAny(p, RISK_PATHS))
  if (code.length || risky.length)
    return { required: true, why: [code.length && `logic or other files: ${listed(code)}`, risky.length && `riskPaths: ${listed(risky)}`].filter(Boolean).join('; ') }
  return { required: false, status: 'not-required', reason: 'only docs, tests, static or lockfiles changed, none on riskPaths' }
}
// A logic or other-kind file for the security pass. Only the built-in lockfile names exempt a file: coverageExempt from the
// environment or a config never does, so an agent cannot exempt the code it changed.
const securityCode = (p) => !isTestFile(p) && !DEFAULT_EXEMPT.includes(p.split('/').at(-1)) && ['logic', 'other'].includes(extKind(p))
const securityRelevant = (p) => securityCode(p) || matchesAny(p, RISK_PATHS)
// The files a security pass owes a read: under "always" every file but builds/, under "required" the security-relevant ones.
const securityOwed = (p) => SECURITY.run === 'always' ? !p.startsWith('builds/') : SECURITY.run === 'required' && securityRelevant(p)
// The report's and the summary's line: "Security: <family> (<model>) — <status>, N findings", with the reason.
function securityLine(sec) {
  if (!sec) return 'Security: off (not recorded)'
  const who = sec.family ? `${sec.family} (${sec.model})` : 'no reviewer'
  return `Security: ${who} — ${sec.status}${sec.status === 'ran' ? `, ${sec.findings ?? 0} findings` : ''}${sec.reason ? ` (${sec.reason})` : ''}`
}
// Who runs it: REVIEW_SECURITY_REVIEWER pins one family; else the security role's members whose CLI is on PATH, each at
// its own effort, another vendor than the code reviewer's first unless crossFamily is off. The code review's reviewer, model, pick, routing, force
// and team settings never apply here, and a Claude family runs as one agent. { members, why } or { error }.
function securityMembers(codeSel) {
  const pinned = String(process.env.REVIEW_SECURITY_REVIEWER ?? '').trim().toLowerCase()
  const loaded = loadPool('security')
  if (pinned) {
    if (!FAMILY_NAME.test(pinned)) return { error: `REVIEW_SECURITY_REVIEWER=${pinned} is not a family name` }
    const known = loaded.pool?.find((m) => m.family === pinned) || loaded.unusable?.find((m) => m.family === pinned)
    let m = known
    if (!m) {
      const id = modelId(pinned)
      m = { family: pinned, vendor: vendorOf(id), id, effort: vendorOf(id) ? flavorEffort(pinned) : 'high' }
    } else if (!m.effort) m = { ...m, effort: flavorEffort(pinned) }
    if (!m.vendor) return { error: `REVIEW_SECURITY_REVIEWER=${pinned} does not resolve to a model with a known CLI (${KNOWN_PREFIXES})` }
    if (m.vendor === 'agy') return { error: `REVIEW_SECURITY_REVIEWER=${pinned} runs on agy, which never runs the security pass: ${AGY_NO_SECURITY}` }
    if (!onPath(m.vendor)) return { error: `REVIEW_SECURITY_REVIEWER=${pinned} needs the ${m.vendor} CLI, which is not on PATH` }
    return { members: [m], why: `REVIEW_SECURITY_REVIEWER=${pinned} (pinned)` }
  }
  if (!loaded.pool) return { error: `security role: ${loaded.error}` }
  const noAgy = loaded.pool.filter((m) => m.vendor === 'agy').map((m) => m.family)
  const pool = loaded.pool.filter((m) => m.vendor !== 'agy')
  const skipped = noAgy.length ? `; skipped ${noAgy.join(', ')} (${AGY_NO_SECURITY})` : ''
  if (!pool.length) return { error: `security role: every usable member runs on agy (${noAgy.join(', ')}), which never runs the security pass: ${AGY_NO_SECURITY}` }
  if (CROSS_FAMILY === 'off') return { members: pool, why: `security role, in role order (crossFamily off)${skipped}` }
  const other = pool.filter((m) => m.vendor !== codeSel.vendor)
  const same = pool.filter((m) => m.vendor === codeSel.vendor)
  return {
    members: [...other, ...same],
    why: (other.length ? `security role, a vendor other than the code reviewer's (${codeSel.vendor}) first` : `security role (every member is ${codeSel.vendor}, the code reviewer's vendor)`) + skipped,
  }
}
// Workers still running when this process exits (a thrown error, say) are killed with it: none is left orphaned.
const SECURITY_WORKERS = new Set()
process.on('exit', () => {
  for (const pid of SECURITY_WORKERS) try { process.kill(-pid, 'SIGKILL') } catch { /* gone */ }
})
function startSecurityWorker(job, member) {
  const dir = mkdtempSync(join(tmpdir(), 'review-security-'))
  const file = join(dir, 'job.json'), result = join(dir, 'result.json'), log = join(dir, 'worker.log')
  const deadline = Date.now() + SECURITY.timeoutMs
  writeFileSync(file, JSON.stringify({ ...job, member, result, deadline, timeoutMs: SECURITY.timeoutMs }), { mode: 0o600 })
  const out = openSync(log, 'a', 0o600)
  let child
  try {
    child = spawnFile(process.execPath, [COPY_PATH, '--security-worker', file],
      { detached: true, stdio: ['ignore', out, out], env: { ...process.env, REVIEW_BASE: BASE, REVIEW_BASE_FETCHED: BASE, GROK_HOME, REVIEW_WATCH_CHILD: '1' } })
  } finally {
    closeSync(out)
  }
  const started = Date.now()
  if (child.pid) SECURITY_WORKERS.add(child.pid)
  const done = new Promise((finish) => {
    let timedOut = false
    // A worker that wrote its result is finishing; one that has not by the timeout is killed with its model CLI.
    const timer = setTimeout(() => {
      if (existsSync(result)) return
      timedOut = true
      try { process.kill(-child.pid, 'SIGKILL') } catch { try { child.kill('SIGKILL') } catch { /* gone */ } }
    }, Math.max(1, deadline - Date.now()))
    child.on('error', (e) => { clearTimeout(timer); SECURITY_WORKERS.delete(child.pid); finish({ error: `could not start: ${e.message}` }) })
    child.on('exit', (code, signal) => { clearTimeout(timer); SECURITY_WORKERS.delete(child.pid); finish({ code, signal, timedOut }) })
  })
  console.log(`▶ security · ${member.family} (${member.vendor} · ${member.id} · ${member.effort}) started${hasFlag('--security-only') ? '' : ' beside the code reviewer'}`)
  return { member, dir, result, log, started, deadline, done }
}
// One worker's outcome: { data } with the raw findings, or { reason } it failed for.
async function securityOutcome(w) {
  const end = await w.done
  const durationMs = Date.now() - w.started
  let data = null, reason = null
  try {
    if (end.error) reason = end.error
    else if (end.timedOut) reason = `timed out after ${SECURITY.timeoutMs} ms`
    else {
      if (existsSync(w.result)) {
        try { data = JSON.parse(readFileSync(w.result, 'utf8')) } catch (e) { reason = `its result is malformed: ${e.message}` }
      } else reason = end.code === 0 ? 'it wrote no result' : null
      // A result written after the deadline is a timeout, whatever it says: the worker ran past its time.
      if (!reason && data && !(Number(data.finishedAt) <= w.deadline)) reason = `timed out after ${SECURITY.timeoutMs} ms`
      if (!reason && data && data.ok !== true) reason = typeof data?.error === 'string' && data.error ? data.error : 'its result is malformed: not ok'
      if (!reason && data && (!Array.isArray(data.findings) || data.findings.some((f) => !f || typeof f !== 'object' || Array.isArray(f))))
        reason = 'its result is malformed: no findings list'
      if (!reason && end.code !== 0) reason = `the security worker exited ${end.code ?? end.signal}`
      if (!reason && !data) {
        let tailText = ''
        try { tailText = tail(readFileSync(w.log, 'utf8')).split('\n').at(-1) } catch { /* no log */ }
        reason = `the security worker exited ${end.code ?? end.signal} with no result${tailText ? `: ${tailText}` : ''}`
      }
    }
  } finally {
    rmSync(w.dir, { recursive: true, force: true })
  }
  return reason ? { reason, durationMs } : { data, durationMs }
}
// Starts the pass, if any, once the diff, context and verify result are known. Returns what finishSecurity waits on.
function beginSecurity({ stats, diff, diffBase = null, need = securityNeed(stats) }) {
  const base = { run: SECURITY.run, ...(SECURITY.raisedBy && { raisedBy: SECURITY.raisedBy }) }
  if (!need.required) {
    console.log(`ℹ security pass: ${need.status} (${need.reason})`)
    return { record: { ...base, status: need.status, reason: need.reason } }
  }
  const chosen = securityMembers(SEL)
  if (chosen.error) {
    console.warn(`⚠ security pass required (${need.why}) but skipped: ${chosen.error} — the merge tier will be HIGH`)
    return { record: { ...base, required: need.why, status: 'skipped', reason: chosen.error } }
  }
  const job = { diff, context: CONTEXT, verify: VERIFY_RESULT, slice: SLICE, diffBase: diffBase || DIFF_BASE, intent: INTENT || null,
    paths: [...new Set((stats?.files || []).flatMap(pathsOf))] }
  try {
    return { base: { ...base, required: need.why, why: chosen.why }, job, members: chosen.members, worker: startSecurityWorker(job, chosen.members[0]) }
  } catch (e) {
    const reason = `${chosen.members[0].family}: could not start: ${e.message}`
    return { record: { ...base, required: need.why, status: 'failed', reason } }
  }
}
// Waits for the pass, trying the next member once each after a failure. { record, raw, member }.
async function finishSecurity(plan) {
  if (plan.record) return { record: plan.record, raw: [] }
  const attempts = []
  let w = plan.worker
  for (let i = 0; ; i++) {
    const r = await securityOutcome(w)
    const m = w.member
    attempts.push({ family: m.family, durationMs: r.durationMs, ...(r.reason ? { error: r.reason } : { ok: true }) })
    if (!r.reason) {
      const record = { ...plan.base, status: 'ran', family: m.family, model: m.id, ...(r.data.modelUsed && { modelUsed: r.data.modelUsed }), effort: m.effort,
        vendor: m.vendor, durationMs: attempts.reduce((n, a) => n + a.durationMs, 0), ...(attempts.length > 1 && { attempts }),
        ...(r.data.rescored && { rescored: r.data.rescored }) }
      return { record, raw: r.data.findings, member: m }
    }
    const next = plan.members[i + 1]
    console.warn(`⚠ security pass: ${m.family} failed (${r.reason})${next ? ` — trying ${next.family}` : ''}`)
    if (!next) {
      const reason = attempts.map((a) => `${a.family}: ${a.error}`).join('; ')
      console.warn(`⚠ security pass failed: ${reason} — the merge tier will be HIGH`)
      return { record: { ...plan.base, status: 'failed', reason, durationMs: attempts.reduce((n, a) => n + a.durationMs, 0), attempts }, raw: [] }
    }
    try {
      w = startSecurityWorker(plan.job, next)
    } catch (e) {
      attempts.push({ family: next.family, durationMs: 0, error: `could not start: ${e.message}` })
      const reason = attempts.map((a) => `${a.family}: ${a.error}`).join('; ')
      return { record: { ...plan.base, status: 'failed', reason, attempts }, raw: [] }
    }
  }
}
// --security-worker <job>: the detached half. It builds the security prompt, calls the one member, asks it once for
// missing scores, and writes { ok, findings, rescored } (or { ok: false, error }) to the job's result file.
async function securityWorker(jobFile) {
  const job = JSON.parse(readFileSync(jobFile, 'utf8'))
  const late = () => Number.isFinite(job.deadline) && Date.now() >= job.deadline
  const timedOut = () => ({ ok: false, error: `timed out after ${job.timeoutMs} ms` })
  const finish = (fields, code) => {
    try {
      const temp = `${job.result}.${randomBytes(4).toString('hex')}`
      writeFileSync(temp, JSON.stringify({ ...fields, finishedAt: Date.now() }), { mode: 0o600 })
      renameSync(temp, job.result)
    } catch { /* the parent reports a missing result */ }
    process.exit(code)
  }
  // Tests only: a worker that dies, says nothing or writes a broken result. Each can only make the pass fail.
  const fault = process.env.REVIEW_SECURITY_TEST_FAULT
  if (fault === 'exit') process.exit(3)
  if (fault === 'empty') process.exit(0)
  if (fault === 'malformed') { writeFileSync(job.result, '{"ok":true,"findings":'); process.exit(0) }
  if (fault === 'late') { pause(Math.max(0, job.deadline + 500 - Date.now())); finish({ ok: true, findings: [] }, 0) }
  // Its own timeout: every model call is killed at the deadline (MODEL_DEADLINE), and the result then says timed out.
  if (Number.isFinite(job.deadline)) MODEL_DEADLINE = job.deadline
  try {
    CONTEXT = job.context || ''
    VERIFY_RESULT = job.verify ?? null
    SLICE = Array.isArray(job.slice) && job.slice.length ? job.slice : null
    DIFF_BASE = job.diffBase || DIFF_BASE
    const m = job.member
    const { result, modelUsed } = await runModel(m, securityPrompt(String(job.diff ?? ''), m.vendor, job.intent, Array.isArray(job.paths) ? job.paths : []), SCHEMA, 'security reviewer')
    const raw = result?.findings
    if (!Array.isArray(raw) || raw.some((f) => !f || typeof f !== 'object' || Array.isArray(f))) throw new Error('its answer has no findings list')
    const { rescored } = await scoredFindings(raw, m)
    if (late()) finish(timedOut(), 1)
    finish({ ok: true, findings: raw, rescored, ...(modelUsed && { modelUsed }) }, 0)
  } catch (e) {
    finish(late() ? timedOut() : { ok: false, error: e.message }, 1)
  }
}
// ── standalone security check (--security-only) ──────────────────────────────
// The security reviewer alone, on demand, whatever security.run says. Its record goes to security-log.jsonl beside the
// review log, with type "security-check", and readLog() drops any record marked securityOnly: so it is never a review to
// close, fix-check, cover a push, count toward rotation or feed "already decided" forward. Its report lives under
// reviews/security/, so reviews/latest keeps naming the last real review.
const SECURITY_LOG = join(dirname(LOG_PATH), 'security-log.jsonl')
function readSecurityLog() {
  if (!existsSync(SECURITY_LOG)) return []
  return readFileSync(SECURITY_LOG, 'utf8').split('\n').filter(Boolean).flatMap((line) => {
    try {
      const e = JSON.parse(line)
      return e?.type === 'security-check' ? [e] : []
    } catch { return [] }
  })
}
// Each folder on the report's path is a real folder, never a link a branch committed: a link would carry the intent and
// the findings wherever it points.
function refuseLinkedSecurityReports() {
  refuseLinkedReviews()
  let stat
  try { stat = lstatSync('reviews/security') } catch (e) { if (e.code === 'ENOENT') return; throw e }
  if (stat.isSymbolicLink()) die('reviews/security is a symlink, so the report would be written wherever it points. Remove it and check again.')
  if (!stat.isDirectory()) die('reviews/security is not a folder. Remove it and check again.')
}
function writeSecurityReport(id, branch, member, findings, unlocated, cut) {
  refuseLinkedSecurityReports()
  ensureReviewsIgnored()
  const dir = `reviews/security/${id}`
  // One level at a time, and the check's own folder exclusively: a path that appeared since the check above fails here.
  for (const d of ['reviews', 'reviews/security']) try { mkdirSync(d) } catch (e) { if (e.code !== 'EEXIST') throw e }
  refuseLinkedSecurityReports()
  mkdirSync(dir)
  const item = (f) => `- [${f.file || '?'}:${f.line || '?'}] ${f.issue} (id ${f.id})\n  Score: ${scoreText(f)}${isFiled(f) ? ' — filed' : ''}` +
    `${f.quote ? `\n  > ${String(f.quote).split('\n').join('\n  > ')}` : ''}${f.suggestion ? `\n  → ${f.suggestion}` : ''}`
  const bySev = (s) => findings.filter((f) => f.severity === s).map(item).join('\n') || '- none'
  const md = `Security check: ${id}\nReviewer: ${member ? `${member.family} (${member.id})` : 'none'}\nBranch: ${branch} → ${BASE}\nHEAD: ${headNow()}\n` +
    (SLICE ? `Paths: ${SLICE.join(', ')}\n` : '') +
    `Reviewed against: ${INTENT || '(inferred from diff)'}\n` +
    (cut ? `⚠ ${cut}.\n` : '') +
    `This is a standalone security check: it closes nothing and covers no push.\n` +
    `Findings: ${findings.length} (plus ${unlocated.length} could not be located)\n\n` +
    `## HIGH\n${bySev('high')}\n\n## MEDIUM\n${bySev('medium')}\n\n## LOW / Info\n${bySev('low')}\n` +
    (unlocated.length ? `\n## Could not be located in the code (unverified-quote)\n${unlocated.map((f) => `${item(f)}\n  ? ${f.quoteCheck}`).join('\n')}\n` : '')
  writeFileSync(`${dir}/security-check.md`, md)
  return dir
}
async function runSecurityOnly() {
  const { branch, sections, head: reviewedHead, baseSha, files: sliceFileList } = getDiff()
  refuseLinkedSecurityReports()
  CONTEXT = reviewContext(branch)
  if (!sections.files.length) {
    console.log(`Nothing to check — no diff against ${BASE}.`)
    process.exit(0)
  }
  const stats = diffStats(isEmptyTree(baseSha) ? diffRange(baseSha, reviewedHead) : undefined, SLICE)
  const cut = capNote(sections), diffTruncated = !!cut
  if (cut) console.warn(`⚠ ${cut}.`)
  // No code reviewer runs here, so "another vendor" means another than the branch's author, when it is known.
  const author = resolvedAuthor()
  const authorVendor = author ? vendorOfName(author, null) : null
  if (author && !authorVendor) console.warn(unknownAuthorNote(author))
  const chosen = securityMembers({ vendor: authorVendor })
  if (chosen.error) stop(`security check: ${chosen.error}\n  Fix: choose the security role in ACS → Models → Roles, or pin one with REVIEW_SECURITY_REVIEWER=<family>.`)
  const job = { diff: diffBlock(sections), context: CONTEXT, verify: null, slice: SLICE, diffBase: DIFF_BASE, intent: INTENT || null,
    paths: [...new Set((stats?.files || []).flatMap(pathsOf))] }
  const base = { run: 'standalone', why: authorVendor || chosen.why.startsWith('REVIEW_SECURITY_REVIEWER') ? chosen.why.replaceAll('the code reviewer', 'the author') : 'security role' }
  const security = await finishSecurity({ base, job, members: chosen.members, worker: startSecurityWorker(job, chosen.members[0]) })
  if (security.record.status !== 'ran') stop(`security check failed: ${security.record.reason}`)
  const located = [], unlocated = []
  for (const f of security.raw) {
    const finding = { ...locatedFinding(scoreFinding(f)), source: 'security' }
    if (finding.status === 'unverified-quote') unlocated.push(finding)
    else located.push(finding)
  }
  requireClean()
  if (headNow() !== reviewedHead) throw new Error('HEAD changed during the security check')
  const findingDetails = [...located, ...unlocated]
  findingDetails.forEach((finding, i) => { finding.id = `s${i + 1}` })
  markPreExisting(findingDetails, baseSha, reviewedHead)
  const id = `sec-${new Date().toISOString().slice(0, 19).replaceAll(':', '-').replace('T', '-')}-${randomBytes(3).toString('hex')}`
  const dir = writeSecurityReport(id, branch, security.member, located, unlocated, cut)
  const record = { type: 'security-check', kind: 'security-only', securityOnly: true, id, ts: new Date().toISOString(), head: reviewedHead, branch,
    base: BASE, baseSha, repoId: repoIdentity(), repo: repoName(), ...(SLICE && { paths: SLICE, files: sliceFileList }), plan: PLAN_PATH ?? null,
    intent: INTENT || null, rubricVersion: RUBRIC_VERSION, findingDetails, ...recordedLocations(findingDetails), findings: located.length,
    unverified: unlocated.length, security: { ...security.record, findings: located.length }, dir }
  try {
    mkdirSync(dirname(SECURITY_LOG), { recursive: true })
    appendFileSync(SECURITY_LOG, `${JSON.stringify(record)}\n`)
  } catch (e) { throw new Error(`Could not append to ${SECURITY_LOG}: ${e.message}`) }
  const counts = ['high', 'medium', 'low'].map((s) => `${located.filter((f) => f.severity === s).length} ${s}`).join(', ')
  console.log(`\n✓ Security check complete — ${located.length} finding(s) (${counts}); ${unlocated.length} could not be located. Report: ${dir}/security-check.md`)
  for (const f of located.filter((f) => f.severity === 'high')) console.log(`HIGH ${f.id} ${f.file}:${f.line} — ${f.issue} (${scoreText(f)})`)
  console.log('This check closes nothing and covers no push: a PR still needs /code-review (or /pr-review) and its close.')
  console.log(`Security check ID: ${id}`)
  console.log(`\n===FINDINGS_JSON===\n${JSON.stringify({ schemaVersion: 1, securityCheckId: id, standalone: true, family: security.record.family, base: BASE, branch, head: reviewedHead,
    ...(SLICE && { paths: SLICE }), reportPath: `${dir}/security-check.md`, diffTruncated, findings: located.map(publicFinding),
    unverified: unlocated.map(publicFinding), security: record.security, logPath: SECURITY_LOG }, null, 2)}`)
  await Promise.all([process.stdout, process.stderr].map((stream) => new Promise((done) => stream.write('', done))))
  process.exit(0)
}
// The open findings of this branch's standalone checks (this repository). A finding is fixed only when its quote is gone
// from its file (followed through renames since the check's head); a file that is gone or can't be read is can't tell.
function standaloneFindings(branch, repoId) {
  const flat = (t) => String(t ?? '').replace(/\s+/g, ' ').trim()
  const seen = new Set(), open = [], unknown = []
  for (const check of readSecurityLog().filter((e) => e.branch === branch && e.repoId === repoId).reverse()) {
    for (const f of check.findingDetails || []) {
      if (f.status === 'unverified-quote' || isFiled(f) || isPreExisting(f)) continue
      const key = `${f.file}\0${flat(f.quote)}\0${f.issue}`
      if (seen.has(key)) continue
      seen.add(key)
      const where = currentPath(check.head, check.resolvedPaths?.[f.id]?.path || f.file)
      if (!where.path) { unknown.push({ check: check.id, ...f, why: where.why }); continue }
      const text = spawnSync('git', ['show', `HEAD:${where.path}`], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
      if (text.status !== 0) { unknown.push({ check: check.id, ...f, why: `${where.path} can't be read at HEAD` }); continue }
      if (flat(text.stdout).includes(flat(f.quote))) open.push({ check: check.id, ...f, now: where.path })
    }
  }
  return { open, unknown }
}
const quoted = (f) => `\n  > ${String(f.quote ?? '').split('\n').join('\n  > ')}`
function standaloneLines(branch, { open, unknown }) {
  if (!open.length && !unknown.length) return []
  const lines = [`Standalone security findings on ${branch} (from /security-check). They are not decided: check whether each still holds.`]
  for (const f of open) lines.push(`- ${scoreText(f)} ${f.now === f.file ? `${f.file}:${f.line}` : `${f.now} (was ${f.file}:${f.line})`} — ${f.issue} (check ${f.check}, ${f.id})${quoted(f)}`)
  if (unknown.length) {
    lines.push(`Can't tell whether these are fixed (${unknown.length}): check each by hand.`)
    for (const f of unknown) lines.push(`- ${scoreText(f)} ${f.file}:${f.line} — ${f.issue} (check ${f.check}, ${f.id}; ${f.why})${quoted(f)}`)
  }
  return lines
}
// The blocking and protected findings of this branch's phase reviews and Grades (this repository) that no close has
// judged: each record at an ancestor of HEAD with no close of its own, with its fix check's or recheck's findings. A
// Grade's criteria are judged by its recheck, so they are not listed.
function phaseFindings(entries, branch, repoId, inSlice = null) {
  const closed = new Set(entries.filter((e) => e.type === 'close').map((e) => e.review))
  const head = headNow(), out = []
  for (const r of entries.filter((e) => e.type === 'review' && ['review', 'grade'].includes(e.kind ?? 'review') && e.branch === branch && e.repoId === repoId)) {
    if (closed.has(r.id) || !fullObjectId(r.head) || !isAncestor(r.head, head)) continue
    const children = entries.filter((e) => e.type === 'review' && ['fix-check', 'recheck'].includes(e.kind) && e.review === r.id)
    for (const record of [r, ...children]) for (const f of record.findingDetails || [])
      if (!f.criterionId && (blocking(f) || f.protected === true) && (!inSlice || inSlice(findingPaths(record, f).length ? findingPaths(record, f) : typeof f.file === 'string' && f.file ? [f.file] : [])))
        out.push({ record, f })
  }
  return out
}
const RECORD_LABEL = { review: 'review', grade: 'Grade', recheck: 'Grade recheck', 'fix-check': 'fix check' }
// Every open finding a review is handed, as text, and the phase ones' ids: { text, ids }. Never "already decided".
// A slice is handed, and records, only the phase findings with a path among its files, so a Grade finding is carried only
// by a review that was shown it; a finding with no path needs an unsliced review.
function openFindingsNow(branch, slice = null) {
  let inSlice = null
  if (slice) {
    const files = new Set([...slice.files, ...nulNames(spawnSync('git', ['-C', TOP, 'ls-files', '-z', ...pathspec(slice.paths)], { maxBuffer: 256 * 1024 * 1024 }).stdout, 'git ls-files')])
    inSlice = (paths) => paths.some((p) => files.has(p))
  }
  const repoId = repoIdentity(), phase = phaseFindings(readLog(), branch, repoId, inSlice)
  const lines = phase.length ? [`Open findings from earlier reviews and Grades on ${branch} that no close has judged. They are not decided: check whether each still holds, and report it again if it does.`,
    ...phase.map(({ record, f }) => `- ${scoreText(f)} ${f.file || '?'}:${f.line || '?'} — ${f.issue || ''} (${RECORD_LABEL[record.kind ?? 'review']} ${record.id}, ${f.id})${f.quote ? quoted(f) : ''}`)] : []
  lines.push(...standaloneLines(branch, standaloneFindings(branch, repoId)))
  return { text: lines.length ? `${lines.join('\n')}\n` : '', ids: phase.map(({ record, f }) => ({ record: record.id, id: f.id })) }
}
// --open-findings: what openFindingsNow hands the review, for the operator to read.
function printOpenFindings() {
  const branch = sh('git', ['rev-parse', '--abbrev-ref', 'HEAD'])
  const { text } = openFindingsNow(branch)
  console.log(text.trimEnd() || `No open findings on ${branch}.`)
}
// --security-findings: the standalone part alone.
function printSecurityFindings() {
  const branch = sh('git', ['rev-parse', '--abbrev-ref', 'HEAD'])
  const lines = standaloneLines(branch, standaloneFindings(branch, repoIdentity()))
  console.log(lines.length ? lines.join('\n') : `No open standalone security findings on ${branch}.`)
}
// Where a file a check saw at `from` is at HEAD: { path }, or { why } it can't be told. Renames are followed commit by
// commit along the first-parent line, so a file both moved and edited is still found.
function currentPath(from, file) {
  if (!file) return { why: 'no file was recorded' }
  let path = file
  if (from && spawnSync('git', ['cat-file', '-e', `${from}^{commit}`]).status === 0 && isAncestor(from, 'HEAD')) {
    const commits = spawnSync('git', ['rev-list', '--reverse', '--first-parent', `${from}..HEAD`], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    for (const commit of commits.status === 0 ? commits.stdout.split('\n').filter(Boolean) : []) {
      const r = spawnSync('git', ['diff-tree', '-r', '-z', '-M', '--name-status', `${commit}^`, commit], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
      if (r.status !== 0) continue
      const parts = r.stdout.split('\0')
      for (let i = 0; i < parts.length - 1;) {
        const status = parts[i]
        if (/^[RC]/.test(status)) {
          if (status[0] === 'R' && parts[i + 1] === path) path = parts[i + 2]
          i += 3
        } else {
          if (status === 'D' && parts[i + 1] === path) return { why: `${path} was deleted` }
          i += 2
        }
      }
    }
  }
  return spawnSync('git', ['cat-file', '-e', `HEAD:${path}`]).status === 0 ? { path } : { why: `${path} is not at HEAD` }
}
const CLASSIFIER_TIMEOUT_MS = 5 * 60_000
// Run a command detached in its own process group with stdin given, killed (group and all) at the timeout.
function runBounded(command, argv, { input = '', cwd, timeoutMs = CLASSIFIER_TIMEOUT_MS } = {}) {
  return new Promise((done) => {
    let child
    // GROK_HOME is the one made absolute at load: a relative one would name a folder under the temporary cwd.
    try { child = spawn(command, argv, { cwd, detached: true, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, GROK_HOME } }) } catch (e) { return done({ error: e.message }) }
    let stdout = '', stderr = '', timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      try { process.kill(-child.pid, 'SIGKILL') } catch { try { child.kill('SIGKILL') } catch { /* gone */ } }
    }, timeoutMs)
    child.stdout.on('data', (d) => { stdout += d })
    child.stderr.on('data', (d) => { stderr += d })
    child.stdin.on('error', () => {})
    child.on('error', (e) => { clearTimeout(timer); done({ error: e.message }) })
    child.on('close', (code, signal) => {
      clearTimeout(timer)
      done(timedOut ? { error: `timed out after ${timeoutMs} ms` } : { code, signal, stdout, stderr })
    })
    child.stdin.end(input)
  })
}
// --slices "<group>;<group>" [--jobs N]: one review per group (each a REVIEW_PATHS value), at most N at a time, all in
// this checkout. Every slice is an ordinary run, with its own record, report, HEAD checks and close. Each one's output
// prints under a header as it finishes; then ===SLICES_JSON=== lists { paths, exit, reviewId, result } per slice, result
// being its FINDINGS_JSON object. The base is fetched once here, not by every slice.
async function runSlices() {
  if (PATHS.length) throw new Error('Use --slices or REVIEW_PATHS (or config "paths"), not both')
  const groups = option('--slices').split(/[;\n]/).map((g) => g.trim()).filter(Boolean)
  if (!groups.length) throw new Error('--slices needs at least one group of pathspecs')
  const jobs = Number(option('--jobs') ?? 4)
  if (!Number.isSafeInteger(jobs) || jobs < 1) throw new Error('--jobs must be a whole number of 1 or more')
  requireClean()
  fetchBase()
  if (hasFlag('--lane')) {
    const head = headNow()
    setLane(branchLane(reviewBase(BASE, head), head))
  }
  const passed = args.filter((a, i) => !['--slices', '--jobs'].includes(a) && !['--slices', '--jobs'].includes(args[i - 1]))
  const env = { ...process.env, REVIEW_PATHS: '', REVIEW_BASE: BASE, REVIEW_BASE_FETCHED: BASE, REVIEW_WATCH_CHILD: '1' }
  const results = []
  const one = (i) => new Promise((done) => {
    let out = '', err = ''
    const child = spawnFile(process.execPath, [COPY_PATH, ...passed], { env: { ...env, REVIEW_PATHS: groups[i] }, stdio: ['ignore', 'pipe', 'pipe'] })
    child.stdout.on('data', (d) => { out += d })
    child.stderr.on('data', (d) => { err += d })
    child.on('error', (e) => { err += `\n${e.message}` })
    child.on('close', (code) => {
      const at = out.indexOf('===FINDINGS_JSON===')
      let result = null, error = null
      try { result = at === -1 ? null : JSON.parse(out.slice(at + 19)) } catch (e) { error = `its FINDINGS_JSON is malformed: ${e.message}` }
      // A slice that exits 0 without whole findings failed: its review may be logged, but nothing here shows it.
      if (code === 0 && !result?.reviewId) error ||= 'it printed no FINDINGS_JSON'
      const exit = error ? 1 : code ?? 1
      results[i] = { paths: groups[i], exit, reviewId: result?.reviewId ?? null, result, ...(error && { error }) }
      console.log(`=== slice ${i + 1}/${groups.length}: ${groups[i]} (exit ${exit}${error ? `: ${error}` : ''}) ===\n${err.trim()}\n${out.trim()}\n`)
      for (const line of agyWarnings(err).all) console.error(`slice ${i + 1}/${groups.length}: ${line}`)
      done()
    })
  })
  let next = 0
  const worker = async () => { while (next < groups.length) await one(next++) }
  await Promise.all(Array.from({ length: Math.min(jobs, groups.length) }, worker))
  console.log(`===SLICES_JSON===\n${JSON.stringify(results, null, 2)}`)
  if (results.some((r) => r.exit !== 0)) process.exitCode = 1
}
async function disputeFinding(id, findingId) {
  const entries = readLog()
  const review = loggedReview(entries, id)
  const finding = findingOf(review, findingId)
  const reason = option('--reason')
  const evidence = option('--evidence')
  if (!reason?.trim() || !evidence?.trim()) throw new Error('--dispute requires a reason and evidence')
  if (entries.some((e) => e.type === 'dispute' && e.review === id && e.finding === findingId && hasVerdict(e.verdict)) || hasVerdict(finding.secondOpinion?.verdict))
    throw new Error('One verdict per finding; no back-and-forth')
  const pool = poolOrStop(loadPool())
  SELECTION = { pool }
  SEL = { family: review.family, vendor: review.vendor, families: reviewingFamilies(review) }
  const others = pool.filter((m) => !SEL.families.includes(m.family))
  // An optional local classifier (config "classifier", or a pick that names one) may choose the
  // verifier; otherwise another vendor first (pickVerifier).
  const pickSetting = String(cfg('REVIEW_PICK', 'pick', '')).trim().toLowerCase()
  const pickCommand = pickSetting && !['first', 'rotate'].includes(pickSetting) &&
    !pool.some((m) => m.family === pickSetting) && onPath(pickSetting)
  if (!CLASSIFIER && pickCommand && pickFromRepo()) console.warn(untrustedPickNote(pickSetting))
  const command = CLASSIFIER || (pickCommand && !pickFromRepo() ? pickSetting : '')
  const answer = command && others.length
    ? askClassifier(command, others, diffStats() || { files: [], filesChanged: 0, linesAdded: 0, linesRemoved: 0, languages: {}, riskFiles: [] })
    : null
  const picked = answer && !answer.error && answer.confidence >= CLASSIFIER_ACT && others.find((m) => m.family === answer.choice)
  const verifier = picked ? { ...picked, effort: effortFor(picked) } : pickVerifier()
  let verdict = 'NO-VERDICT'
  let verdictEvidence = 'No second reviewer family can give a verdict, so the finding stands. The operator waiver is the ' +
    `path: --waive ${id} ${findingId} --reason "<why>" from a real terminal. A family that reviewed this ` +
    `(${SEL.families.join(', ')}) cannot judge its own finding`
  const temp = mkdtempSync(join(tmpdir(), 'review-dispute-'))
  const cwd = process.cwd()
  try {
    if (verifier) {
      const baseSha = review.kind === 'fix-check'
        ? loggedReview(entries, review.review).head
        : review.baseSha || reviewBase(review.base || BASE, review.head)
      const range = review.kind === 'fix-check' ? `${baseSha}..${review.head}` : diffRange(baseSha, review.head)
      const paths = sliceOf(review)
      const block = diffBlock(buildSections(baseSha, review.head, paths))
      const snapshot = join(temp, 'snapshot')
      sh('git', ['clone', '--quiet', '--no-hardlinks', '--no-checkout', TOP, snapshot])
      process.chdir(snapshot)
      sh('git', ['checkout', '--quiet', '--detach', review.head])
      const prompt = `Judge this dispute against the reviewed snapshot ${review.head}, never the current branch.\n` +
        `Reason: ${reason}\nEvidence: ${evidence}\n` +
        (finding.criterion ? `Grade criterion: ${finding.criterion}\nCriterion evidence: ${finding.evidence || ''}\n` : '') +
        verifierPrompt(block, [finding], verifier.vendor, `${range}${sliceSuffix(paths)}`)
      const { result } = await runModel(verifier, prompt, VERDICT_SCHEMA, 'code-review dispute verifier')
      const answer = result?.verdicts?.find((v) => v.index === 0)
      if (answer && ['CONFIRMED', 'REFUTED'].includes(answer.verdict) && String(answer.evidence || '').trim()) {
        verdict = answer.verdict
        verdictEvidence = answer.evidence
      } else verdictEvidence = 'The verifier returned no valid verdict; finding stands'
    }
  } catch (e) {
    verdictEvidence = `Verifier failed: ${e.message}; finding stands`
  } finally {
    process.chdir(cwd)
    rmSync(temp, { recursive: true, force: true })
  }
  appendLog({ type: 'dispute', ts: new Date().toISOString(), review: id, finding: findingId, head: review.head,
    verdict, reason, evidence, verdictEvidence, family: review.family, verifier: verifier?.family || null,
    ...(agyRun(verifier) && { verifierModelVerified: false }), ...classifierRecord(command, answer) })
  console.log(`${verdict}: ${verdictEvidence}${agyRun(verifier) ? ` (verifier ${verifier.family}, model unverified)` : ''}`)
}
async function fixCheck(id) {
  requireClean()
  const entries = readLog()
  const original = loggedReview(entries, id)
  if (original.kind === 'fix-check' || original.kind === 'recheck') throw new Error('No third model pass; fix checks target the original review')
  CHECKING_FIX = true
  if (entries.some((e) => e.type === 'review' && e.kind === 'fix-check' && e.review === id))
    throw new Error('One fix check per review; unresolved findings go to the operator, no third model pass')
  const head = headNow()
  if (!isAncestor(original.head, head)) throw new Error('HEAD is neither the reviewed commit nor a descendant')
  if (FOCUS === 'docs') {
    if (!hasFlag('--context-commit')) throw new Error('--focus docs on a fix check needs --context-commit <sha>: the context pass\'s commit, so its code-line changes are told apart from the fix round\'s')
    const given = option('--context-commit')
    const r = spawnSync('git', ['rev-parse', '--verify', '--quiet', '--end-of-options', `${given}^{commit}`], { encoding: 'utf8' })
    const sha = r.status === 0 ? r.stdout.trim() : ''
    if (!sha || sha === original.head || !isAncestor(original.head, sha) || !isAncestor(sha, head))
      throw new Error(`--context-commit ${given} is not a commit after the review's head ${original.head} and at or before HEAD`)
    CONTEXT_COMMIT = { sha, files: filesBetween(`${sha}^`, sha).sort() }
  }
  SLICE = sliceOf(original)
  // The coverage block, the only part of the prompt its manifest records: the whole change from the coverage base of
  // every file in the review's scope whose current triple the review's code manifest did not read, and of every file a
  // finding it is asked about cites. The fix diff after it only shows what moved, and grants nothing.
  const base = recordBase(original, head)
  const targets = fixTargets(original), asked = targets.map((f) => f.id)
  const inSlice = SLICE && new Set([...sliceFiles(original), ...filesBetween(base, head, SLICE)])
  const readBefore = new Set((original.manifest?.read || []).map((t) => JSON.stringify(t)))
  const unread = changesBetween(base, head).filter(([p, s0, s1]) => (!inSlice || inSlice.has(p)) && !coverageExempt(p) && !readBefore.has(tripleKey(p, s0, s1)))
  const cited = new Set(targets.flatMap((f) => findingPaths(original, f)))
  const scope = [...new Set([...unread.map(([p]) => p), ...cited])].sort()
  const sections = sectionsFor(base, head, scope, cited)
  // The fix diff only shows what moved; for a slice whose fix landed outside its paths, it shows the whole branch's.
  let fixScope = SLICE
  let fix = buildSections(original.head, head, fixScope, Math.max(DIFF_CAP - sections.text.length, 1))
  if (!fix.files.length && SLICE) fix = buildSections(original.head, head, fixScope = null, Math.max(DIFF_CAP - sections.text.length, 1))
  if (!fix.files.length) throw new Error('No fix diff to check')
  DIFF_BASE = base
  const branch = sh('git', ['rev-parse', '--abbrev-ref', 'HEAD'])
  CONTEXT = reviewContext(branch) + buildReviewContext(original.build)
  const fixStats = diffStats(`${original.head}..${head}`, SLICE)
  SELECTION = selectReviewer(fixStats)
  SEL = SELECTION.sel
  if (SEL.team) throw new Error('A fix check requires one reviewer family, not the multi-agent team')
  // Its security pass reads the files of that block the security pass owes, from the same base.
  const owed = scope.filter(securityOwed)
  const securityNeeded = SECURITY.run === 'off' ? { required: false, status: 'off', reason: 'security.run is off' }
    : hasFlag('--code-only') ? { required: false, status: 'not-asked', reason: 'code-only run' }
    : owed.length ? { required: true, why: `files no security pass read in their current state: ${listed(owed)}` }
    : { required: false, status: 'not-required', reason: 'no file the security pass owes changed since a security pass read it' }
  const securityCited = new Set(targets.filter((f) => f.source === 'security').flatMap((f) => findingPaths(original, f)))
  const securitySections = securityNeeded.required ? sectionsFor(base, head, owed, securityCited) : null
  const securityPlan = beginSecurity({ stats: fixStats, diff: securitySections ? diffBlock(securitySections) : '', diffBase: base, need: securityNeeded })
  const started = Date.now()
  const range = `${diffRange(base)} -- <each file changed since review ${original.id} that it did not read, and each file the findings below cite>`
  const prompt = `Fix check: review ${original.id} was followed by a fix round. Review the full change of each file below, from the branch's base, ` +
    `so the fix is read in context, and check whether each listed finding is repaired.\n${originalFindingsNote(original)}${reviewPrompt(diffBlock(sections), range)}` +
    `\n\nWhat moved since the review (git diff ${original.head}..HEAD${sliceSuffix(fixScope)}), to show the fix itself; review the files above:\n${diffBlock(fix)}`
  const { result } = await runModel(SEL, prompt, SCHEMA, 'fix-check reviewer')
  const scored = await scoredFindings(findingsList(result, 'fix-check reviewer'), SEL)
  const durationMs = Date.now() - started
  const security = await finishSecurity(securityPlan)
  if (security.record.status === 'ran') console.log(`▶ security pass · ${security.record.family}: ${security.raw.length} finding(s)`)
  // inFix: any place of the finding (main or instance) near a line the fix changed, judged as inDiff is (inDiffOf).
  const changed = changedSides(original.head, head, fixScope)
  // source is set after locatedFinding, which drops any source a reviewer wrote.
  const codeCount = scored.findings.length
  const findingDetails = [...scored.findings, ...security.raw.map(scoreFinding)].map((f, i) => {
    const finding = { ...locatedFinding(f), ...(i >= codeCount && { source: 'security' }), id: `x${i + 1}` }
    return { ...finding, inFix: inDiffOf(finding, changed, original.head) }
  })
  requireClean()
  if (headNow() !== head) throw new Error('HEAD changed during fix check')
  if (security.record.status === 'ran' && securitySections) security.record.manifest = manifestOf(securitySections, 'security')
  const checkId = `fix-${Date.now()}-${randomBytes(3).toString('hex')}`
  appendLog({ type: 'review', kind: 'fix-check', rubricVersion: RUBRIC_VERSION, rescored: scored.rescored, id: checkId, review: id, ts: new Date().toISOString(), head, branch,
    repo: repoName(), repoId: repoIdentity(), base: original.head, baseSha: original.head, family: SEL.family, model: SEL.id, vendor: SEL.vendor, author: resolvedAuthor(), copy: COPY_PATH,
    ...(agyRun(SEL) && { modelVerified: false }),
    families: [...new Set([...reviewingFamilies(SEL), ...(security.record.status === 'ran' ? [security.record.family] : [])])],
    ...(SLICE && { paths: SLICE }), ...(FOCUS && { focus: FOCUS }), ...(CONTEXT_COMMIT && { contextCommit: CONTEXT_COMMIT.sha }), ...(SECURITY.run !== 'off' && { security: security.record }),
    findings: findingDetails.length, findingDetails, ...recordedLocations(findingDetails),
    manifest: manifestOf(sections, 'code'), asked,
    stats: recordStats(fixStats), plan: PLAN_PATH ?? null, durationMs })
  console.log(`✓ Fix check ${checkId} recorded at ${head}: ${findingDetails.length} finding(s)${agyRun(SEL) ? ` · ${SEL.family} model unverified` : ''}`)
  warnDropped(findingDetails)
  for (const f of findingDetails.filter((f) => f[WHERE]?.ambiguous))
    console.warn(`⚠ ${f.id}: path ambiguous, the quote is in both ${f[WHERE].ambiguous.join(' and ')}; it authorizes no file at close`)
}
// A review or security finding that claims preExisting gets inDiff: true when its main location or any located instance is
// within 3 lines of a line the review diff (merge base to head) added or changed, false when every place is resolved and
// outside it, null when that can't be told (unlocated, ambiguous, git failed). Only false files it as pre-existing.
// Each place is judged by every span its quote matched near the cited line, on the side it matched: a HEAD quote against the lines the branch
// added or changed, a base quote (a deleted file) against the lines it removed or changed, and only when that base is the
// merge base. Any place that can't be judged (unlocated, ambiguous, another base, git failed) is null.
function placeInDiff(where, changed, baseSha) {
  if (!changed || !where?.path || !Array.isArray(where.spans) || !where.spans.length) return null
  if (where.side === 'base' && where.commit !== baseSha) return null
  // Any place the quote matched near the cited line that touches the diff makes it the branch's.
  const hunks = (where.side === 'base' ? changed.base : changed.head).get(where.path) || []
  return where.spans.some(([from, to]) => hunks.some(([a, b]) => from <= b + 3 && to >= a - 3))
}
function inDiffOf(finding, changed, baseSha) {
  const places = [finding[WHERE], ...(finding.instances || []).map((_, i) => finding[WHERE]?.instances?.[i])]
  const each = places.map((where) => placeInDiff(where, changed, baseSha))
  return each.includes(true) ? true : each.every((v) => v === false) ? false : null
}
function markPreExisting(findings, baseSha, head) {
  const claimed = findings.filter((f) => f.preExisting === true)
  if (!claimed.length) return
  // The whole branch diff, never a slice's paths: a place outside the slice that the branch changed is still the branch's.
  const changed = changedSides(baseSha, head)
  for (const f of claimed) {
    f.inDiff = inDiffOf(f, changed, baseSha)
    if (f.inDiff === true) console.warn(`⚠ ${f.id}: marked pre-existing, but it is within 3 lines of a line this branch changed; it counts as the branch's`)
    if (f.inDiff === null) console.warn(`⚠ ${f.id}: marked pre-existing, but whether it is in the diff can't be told; it counts as the branch's`)
  }
}
// The original findings whose fixed status would need this check as its reader: every blocking one, and every protected
// one at any band (filed and pre-existing too). Listed so the reviewer can tell an incomplete repair from a new
// regression, and recorded as `asked`. Empty when there are none.
const fixTargets = (original) => (original.findingDetails || []).filter((f) => blocking(f) || f.protected === true)
function originalFindingsNote(original) {
  const targets = fixTargets(original)
  if (!targets.length) return ''
  const list = targets.map((f) => `- ${f.id} ${String(f.severity || '?').toUpperCase()} ${f.file || '?'}:${f.line || '?'} — ${f.issue || f.criterion || ''}; ` +
    `Trigger: ${f.trigger || 'trigger not recorded'}${alsoAt(f)}`).join('\n')
  return `The fix is meant to repair these findings from review ${original.id}. Use them to tell an incomplete repair ` +
    `from a new regression the fix introduced; report defects in the files below as usual.\n${list}\n\n`
}
// Both sides of the -U0 diff (a pure deletion marks the head line it follows). Names come NUL-separated from filesBetween,
// never from patch headers (a space adds a tab there, odd names are C-quoted); each file's own diff is read for its hunk
// lines only: head (lines added or changed, by file at `to`) and base (lines removed or changed, by file at
// `from`; a pure addition marks the base line it follows). null when any name or diff can't be read.
function changedSides(from, to, paths = null) {
  let names
  try { names = filesBetween(from, to, paths) } catch { return null }
  const changed = new Map(), removed = new Map()
  for (const name of names) {
    const r = spawnSync('git', ['-C', TOP, 'diff', '-U0', '--no-renames', '--no-color', '--no-ext-diff', '--no-textconv', from, to, '--', `:(literal)${name}`],
      { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
    if (r.error || r.status !== 0) return null
    const lines = [], old = []
    for (const line of r.stdout.split('\n')) {
      const hunk = line.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/)
      if (!hunk) continue
      const span = (s, c) => c ? [s, s + c - 1] : [Math.max(s, 1), Math.max(s, 1)]
      lines.push(span(Number(hunk[3]), hunk[4] == null ? 1 : Number(hunk[4])))
      old.push(span(Number(hunk[1]), hunk[2] == null ? 1 : Number(hunk[2])))
    }
    changed.set(name, lines)
    removed.set(name, old)
  }
  return { head: changed, base: removed }
}
function waiveFinding(id, findingId) {
  const reason = option('--reason')
  operatorOnly(reason)
  const review = loggedReview(readLog(), id)
  findingOf(review, findingId)
  appendLog({ type: 'override', action: 'waive', ts: new Date().toISOString(), review: id, finding: findingId, reason })
  console.log(`✓ Waiver recorded for ${id}/${findingId}: ${reason}`)
}
// The PR body: Grade criteria deferred as not met go on top, then the close lines, then the Deferred findings
// section, deferred HIGHs first. A tip carried over a rewrite says so.
function closeSummary(entries, close, head, carry = null, read = {}) {
  const { review, lines } = closeLines(entries, close, head, carry)
  const { items, criteria, findings, preExisting, preExistingItems } = deferredLines(entries, review, coverOf([close], head, carry))
  const base = fullObjectId(review.baseSha) ? coverBase(review, head) : review.base
  const tier = tipTier([close], { base, tip: head, deferred: items, preExisting: preExistingItems, read })
  lines.push(...tierLines(tier), 'Deferred findings', ...findings, ...preExisting)
  if (close.noTests) lines.push(`No tests: ${close.noTests}`)
  return summaryOf([...criteria, ...lines].join('\n'), tier, base, items, review)
}
// One summary for the slices that cover HEAD together, then the branch-wide deferred findings.
function slicedSummary(entries, { slices, baseSha, closeHead }, head, carry = null, read = {}) {
  const lines = [`Sliced review: ${slices.length} slice(s) together cover every file changed from ${baseSha} to ${closeHead}`]
  if (carry) lines.push(carriedLine(carry, head))
  slices.forEach(({ close, paths }, i) => {
    lines.push(`Slice ${i + 1} of ${slices.length}: ${paths.join(', ')}`, ...closeLines(entries, close, head).lines)
    if (close.noTests) lines.push(`No tests: ${close.noTests}`)
  })
  const { items, criteria, findings, preExisting, preExistingItems } = deferredLines(entries, slices[0].review, coverOf(slices.map((s) => s.close), head, carry))
  const tier = tipTier(slices.map((s) => s.close), { base: baseSha, tip: head, deferred: items, preExisting: preExistingItems, read })
  lines.push(...tierLines(tier), 'Deferred findings', ...findings, ...preExisting)
  return summaryOf([...criteria, ...lines].join('\n'), tier, baseSha, items, slices[0].review)
}
const carriedLine = (carry, head) => `Carried: ${head} has the exact tree of ${carry.from} (${carry.tree}), which the close below covers; the history was rewritten after it`
const FULL_SUITE_CI_LINE = 'Full suite: left to CI (CI does not run the local-only tests: live watchers, live containment and the slow ' +
  'manifest property test; ./verify.sh covers them before a release)'
function closeLines(entries, close, head, carry = null) {
  const review = loggedReview(entries, close.review)
  const check = close.fixCheck && loggedReview(entries, close.fixCheck)
  const recheck = close.recheck && loggedReview(entries, close.recheck)
  const findings = [review, ...(recheck ? [recheck] : []), ...(check ? [check] : [])].flatMap((r) => r.findingDetails.map((f) => ({ ...f, review: r.id, owner: r })))
  const count = (status) => Object.values(close.statuses).filter((s) => s?.status === status).length
  const lines = [`Reviewer: ${review.family} (${review.model})${review.modelVerified === false ? ' — model unverified' : ''}`, ...(review.security && review.security.status !== 'off' ? [securityLine(review.security)] : []),
    `Review: ${review.id}`, `HEAD: ${head}`,
    `Counts: ${findings.length} findings; ${count('fixed')} fixed; ${count('rejected')} rejected${count('deferred') ? `; ${count('deferred')} deferred` : ''}`]
  if (close.tests?.cmd) lines.push(`Tests: ${oneLine(close.tests.cmd)}`)
  if (close.fullSuite === 'ci') lines.push(FULL_SUITE_CI_LINE)
  else if (close.fullSuite === 'not configured') lines.push('Full suite: not configured')
  if (carry) lines.push(carriedLine(carry, head))
  for (const c of [close.carried, ...(close.carriedAlso || [])].filter(Boolean))
    lines.push(`Carried at close: ${close.closeHead} has the exact tree of the ${c.kind} head ${c.from}`)
  for (const f of findings) {
    const status = close.statuses[f.id]
    const waiver = entries.find((e) => e.type === 'override' && e.action === 'waive' && e.review === f.review && e.finding === f.id)
    if (resolutionRules(f.owner, f).refutation && (status?.status === 'rejected' || waiver))
      lines.push(`${f.id} ${f.severity.toUpperCase()} ${f.issue}: ${status?.reason || ''}${waiver ? `; waived: ${waiver.reason}` : ''}${f.criterionId ? '' : ` — ${scoreText(f)}`}`)
    if (status?.status === 'fixed' && status.test) lines.push(`${f.id} ${String(f.severity || '?').toUpperCase()} ${f.issue || f.criterion || ''}: fixed; test: ${status.test}`)
    if (f.status === 'unverified-quote') lines.push(`Carried unlocated ${f.id} ${f.severity.toUpperCase()} ${f.issue}: ${f.quoteCheck} — ${scoreText(f)}`)
  }
  return { review, lines }
}
// What a summary covers: the closes that cover the tip, and the commits whose history counts (the tip, and the
// commit a rewritten tip stands in for).
const coverOf = (closes, tip, carry) => ({ closes, bases: [tip, ...(carry ? [carry.from] : [])] })
// The branch's deferred items, split for the PR body: criteria not met, and every other deferred or filed finding.
// The covering closes' own fix-check and recheck records count whatever branch name they were logged under.
function deferredLines(entries, review, cover) {
  const linked = new Set(cover.closes.flatMap((c) => [c.review, c.fixCheck, c.recheck, c.buildAcceptance?.invocation?.gradeId]).filter(Boolean))
  const records = entries.filter((r) => r.type === 'review' && (r.repoId === review.repoId && r.branch === review.branch || linked.has(r.id)))
  const items = deferredOrder(records.flatMap((r) => deferredFindings(entries, r, cover)))
  const criteria = items.filter((f) => f.criterionId).map(deferredLine)
  const waived = new Set()
  for (const close of cover.closes) {
    const acceptance = close.buildAcceptance
    const grade = acceptance?.invocation && records.find((r) => r.id === acceptance.invocation.gradeId)
    const result = grade && buildGradeClose(entries, grade, close.closeHead)
    if (!result) continue
    for (const row of acceptance.criteria) {
      if (row.verdict !== 'FAIL') continue
      const finding = grade.findingDetails.find((f) => f.criterionId === row.id)
      const status = finding && result.close.statuses[finding.id]
      if (status?.status === 'rejected')
        waived.add(oneLine(`${finding.id} criterion ${row.id} not met: ${row.criterion}; Waived: ${status.reason}`))
    }
  }
  criteria.push(...waived)
  const findings = items.filter((f) => !f.criterionId).map(deferredLine)
  // Pre-existing findings left unfixed, apart from the deferred ones: protected first, as "Pre-existing HIGH". Only when any.
  const old = deferredOrder(records.flatMap((r) => preExistingFindings(entries, r, cover)))
  const preExisting = [...old.filter((f) => f.protected === true).map((f) => `Pre-existing HIGH ${deferredLine(f)}`),
    ...old.filter((f) => f.protected !== true).map(deferredLine)]
  return { items, criteria: criteria.length ? ['Acceptance criteria not met', ...criteria] : [], findings: findings.length ? findings : ['none'],
    preExisting: preExisting.length ? ['Pre-existing (not introduced here)', ...preExisting] : [], preExistingItems: old }
}
// One review record's pre-existing findings its close did not fix.
function preExistingFindings(entries, review, cover = null) {
  const close = statusClose(entries, review, cover)
  return (review.findingDetails || []).filter((f) => isPreExisting(f) && close?.statuses?.[f.id]?.status !== 'fixed')
}
// PR-body order: criteria not met, then HIGH, then MEDIUM and LOW; ties keep log order.
const DEFERRED_RANK = { high: 1, medium: 2, low: 3 }
const deferredOrder = (items) => [...items].sort((a, b) => deferredRank(a) - deferredRank(b))
const deferredRank = (f) => f.criterionId ? 0 : DEFERRED_RANK[f.severity] ?? 2
// One line per finding: readers of the summary (the PR helper among them) split it by line, so a reviewer's
// multi-paragraph text would otherwise read as several findings.
const oneLine = (text) => text.replace(/[ \t]*\r?\n\s*/g, ' ')
function deferredLine(finding) {
  const { deferral } = finding
  const fix = deferral && (deferral.fix || finding.suggestion)
  const decision = deferral ? `; Deferred: ${deferral.reason}${fix ? `; Fix idea: ${fix}` : ''}` : ''
  if (finding.criterionId)
    return oneLine(`${finding.id} criterion ${finding.criterionId} not met: ${finding.criterion}; recheck: ${finding.recheckEvidence || 'evidence not recorded'}${decision}`)
  // A protected finding at likelihood 1 is filed as LOW; the mark keeps it from reading like an ordinary LOW in the PR body.
  const mark = finding.protected === true && isFiled(finding) && finding.severity === 'low' && !isPreExisting(finding) ? '[protected] ' : ''
  return oneLine(`${finding.id} ${scoreText(finding)} ${finding.file || '?'}:${finding.line || '?'} — ${mark}${finding.issue}; Trigger: ${finding.trigger || 'trigger not recorded'}${alsoAt(finding)}${decision}`)
}
// The close whose statuses count for one review record. In a summary: the covering close that links it, else the
// latest close that links it and is not at a commit outside the tip's history. Without a tip (--deferred): the latest.
function statusClose(entries, review, cover) {
  const links = (e) => e.type === 'close' && (e.review === review.id || e.fixCheck === review.id || e.recheck === review.id)
  if (!cover) return entries.filter(links).at(-1)
  const own = cover.closes.filter(links).at(-1)
  if (own) return own
  const outside = (sha) => fullObjectId(sha) && spawnSync('git', ['cat-file', '-e', `${sha}^{commit}`]).status === 0 &&
    !cover.bases.some((base) => isAncestor(sha, base))
  return entries.filter((e) => links(e) && !outside(e.closeHead)).at(-1)
}
// One review record's deferred items under its close: findings and criteria the close deferred, and filed findings
// it did not fix.
function deferredFindings(entries, review, cover = null) {
  const close = statusClose(entries, review, cover)
  return (review.findingDetails || []).flatMap((f) => {
    const status = close?.statuses?.[f.id]
    if (status?.status === 'deferred') {
      const recheck = f.criterionId && close.recheck && entries.find((e) => e.type === 'review' && e.id === close.recheck)
      const evidence = recheck && recheck.criteria?.find((c) => c.id === f.criterionId)?.evidence
      return [{ ...f, deferral: status, ...(evidence && { recheckEvidence: evidence }) }]
    }
    return isFiled(f) && !isPreExisting(f) && !['fixed', 'carried'].includes(status?.status) ? [f] : []
  })
}
// --noise-report [--since <date>] [--all]: what findings turned out to be, per reviewing family and severity band, from
// each review's latest close (in this repository unless --all; --since filters the close's timestamp). A finding counts
// for the family that raised it: a security finding for the security family, a fix check's or recheck's for its own
// record's family, a team's for each lens family. Unlabeled fixed or rejected statuses (legacy closes) count as
// unlabeled, never as real; a finding without a status counts as filed or pre-existing when it is one.
const NOISE_KINDS = ['real', 'unimportant', 'wrong', 'intentional', 'unlabeled', 'deferred', 'filed', 'pre-existing']
function noiseReport() {
  const since = option('--since')
  const from = since === null ? null : Date.parse(since)
  if (since !== null && !Number.isFinite(from)) throw new Error(`--since needs a date such as 2026-11-01; got ${since}`)
  const all = hasFlag('--all'), repoId = all ? null : repoIdentity()
  const entries = readLog()
  const latest = new Map()
  for (const close of entries.filter((e) => e.type === 'close' && (all || e.repoId === repoId) && (from === null || Date.parse(e.ts) >= from)))
    latest.set(close.review, close)
  const counts = new Map()
  const add = (family, band, kind) => {
    const key = `${family}\0${band}`
    if (!counts.has(key)) counts.set(key, { family, band, ...Object.fromEntries(NOISE_KINDS.map((k) => [k, 0])) })
    counts.get(key)[kind]++
  }
  let closed = 0
  for (const close of latest.values()) {
    const review = entries.find((e) => e.type === 'review' && e.id === close.review)
    if (!review) continue
    closed++
    const security = review.security?.status === 'ran' ? review.security.family : null
    // Code findings belong to the code reviewer: each lens family of a team (its model names them), else the one family.
    const team = review.family === 'claude-team'
    const code = team && review.model ? reviewingFamilies({ family: review.family, model: review.model })
      : review.family && !team ? [review.family] : reviewingFamilies(review).filter((family) => family !== security)
    const records = [review, ...[close.recheck, close.fixCheck].filter(Boolean).map((id) => entries.find((e) => e.type === 'review' && e.id === id)).filter(Boolean)]
    for (const record of records) for (const f of record.findingDetails || []) {
      const status = close.statuses?.[f.id]?.status, response = close.statuses?.[f.id]?.response
      const kind = status === 'fixed' || status === 'rejected' ? (RESPONSES[status].includes(response) ? response : 'unlabeled')
        : status === 'deferred' ? 'deferred' : isPreExisting(f) ? 'pre-existing' : isFiled(f) ? 'filed' : null
      if (!kind) continue
      const families = record !== review ? [record.family] : f.source === 'security' && security ? [security] : code
      for (const family of families.length ? families : ['(unknown)']) add(family || '(unknown)', String(f.severity || 'unscored').toUpperCase(), kind)
    }
  }
  console.log(`Noise report (${all ? 'all repositories' : 'this repository'}${since !== null ? `, closes since ${since}` : ''}): ${closed} review(s) closed`)
  if (!closed) return console.log('no closes')
  const bands = ['HIGH', 'MEDIUM', 'LOW']
  const rank = (band) => bands.includes(band) ? bands.indexOf(band) : bands.length
  for (const t of [...counts.values()].sort((a, b) => a.family.localeCompare(b.family) || rank(a.band) - rank(b.band)))
    console.log(`${t.family} ${t.band}: ${NOISE_KINDS.map((k) => `${k} ${t[k]}`).join(', ')}`)
}
function printDeferred() {
  const entries = readLog(), repoId = hasFlag('--all') ? null : repoIdentity()
  const reviews = entries.filter((e) => e.type === 'review' && (!repoId || e.repoId === repoId))
    .sort((a, b) => String(b.ts || '').localeCompare(String(a.ts || '')))
  console.log('Deferred findings')
  for (const review of reviews) {
    for (const finding of deferredOrder(deferredFindings(entries, review)))
      console.log(`${review.id} ${review.ts || '(date unknown)'} ${deferredLine(finding)}`)
  }
}
function calibrate() {
  const at = flagAt('--calibrate'), candidate = args[at + 1]
  const path = candidate && !candidate.startsWith('--') ? candidate : join(dirname(COPY_PATH), 'calibration.md')
  const text = readFileSync(path, 'utf8')
  const versions = [...text.matchAll(/^Rubric version:[ \t]*([^\s]+)[ \t]*$/gm)]
  if (versions.length !== 1 || versions[0][1] !== RUBRIC_VERSION) throw new Error(`Calibration rubric version must be ${RUBRIC_VERSION}`)
  const rows = text.split('\n').filter((line) => /^\|\s*\d+\s*\|/.test(line))
  if (!rows.length) throw new Error('Calibration has no finding rows')
  let failed = false
  for (const row of rows) {
    const [id, issue, likelihood, impact, protectedBug, risk, expected] = row.split('|').slice(1).map((cell) => cell.trim())
    const f = { likelihood: Number(likelihood), impact: Number(impact), protected: protectedBug === 'yes' ? true : protectedBug === 'no' ? false : null, trigger: issue }
    const band = validScores(f) ? derivedSeverity(f).toUpperCase() : 'INVALID'
    const matches = band === expected && Number(risk) === f.likelihood * f.impact
    console.log(`${id}: derived ${band}, expected ${expected}${matches ? '' : ' — MISMATCH'}`)
    if (!matches) failed = true
  }
  if (failed) throw new Error('Calibration mismatch')
}
const fullObjectId = (sha) => typeof sha === 'string' && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(sha)
const zeroObjectId = (sha) => fullObjectId(sha) && /^0+$/.test(sha)
const commitsIn = (range) => sh('git', ['rev-list', '--reverse', '--topo-order', ...range]).split('\n').filter(Boolean)
function commitPaths(commit, paths = null) {
  const result = spawnSync('git', ['-C', TOP, 'diff-tree', '--root', '-r', '-m', '--no-commit-id', '--name-only',
    '--no-renames', '--no-relative', '--ignore-submodules=none', '-z', commit, ...pathspec(paths)], { maxBuffer: 64 * 1024 * 1024 })
  if (result.error || result.status !== 0) throw new Error(result.error?.message || String(result.stderr))
  return nulNames(result.stdout, `git diff-tree ${commit}`)
}
// The closes at the tip or an ancestor, those at the tip first, then the latest first. Complete ones only, unless anyStatus.
function completeCloses(entries, tip, anyStatus = false) {
  return entries.filter((e) => {
    if (e.type !== 'close' || !anyStatus && e.status !== 'complete' || !fullObjectId(e.closeHead)) return false
    // The log is global: commits from other repositories need not exist here.
    const object = spawnSync('git', ['cat-file', '-e', `${e.closeHead}^{commit}`], { encoding: 'utf8' })
    if (object.error) throw object.error
    if (object.status !== 0) return false
    const ancestry = spawnSync('git', ['merge-base', '--is-ancestor', e.closeHead, tip], { encoding: 'utf8' })
    if (ancestry.error || ![0, 1].includes(ancestry.status))
      throw new Error(ancestry.error?.message || ancestry.stderr || 'git merge-base failed')
    return ancestry.status === 0
  }).reverse().sort((a, b) => Number(b.closeHead === tip) - Number(a.closeHead === tip))
}
// Every file's state in a commit's tree, "mode blob" by path, read once per commit.
const TREES = new Map()
function treeStates(commit) {
  if (TREES.has(commit)) return TREES.get(commit)
  const r = spawnSync('git', ['ls-tree', '-r', '-z', '--full-tree', commit], { maxBuffer: 1024 * 1024 * 1024 })
  if (r.error || r.status !== 0) throw new Error(`git ls-tree ${commit} failed: ${r.error?.message || r.stderr}`)
  const states = new Map()
  for (let start = 0, end; start < r.stdout.length; start = end + 1) {
    end = r.stdout.indexOf(0, start)
    if (end === -1) end = r.stdout.length
    const tab = r.stdout.indexOf(9, start)
    if (tab === -1 || tab > end) continue
    const [mode, , object] = r.stdout.subarray(start, tab).toString('latin1').split(' ')
    const bytes = r.stdout.subarray(tab + 1, end), name = bytes.toString('utf8')
    // A name that is not valid UTF-8 never equals a compared path: nulNames refuses those.
    if (Buffer.from(name, 'utf8').equals(bytes)) states.set(name, `${mode} ${object}`)
  }
  TREES.set(commit, states)
  return states
}
// The default branch's commit, whose content counts as reviewed: only a symbolic refs/remotes/origin/HEAD naming an
// existing ref under refs/remotes/origin/. It never reads REVIEW_BASE or config "base" and never runs `remote set-head`;
// the push gate trusts it only for a push to origin (the hook passes the remote as --remote). It uses ORIGIN_HEAD, the
// ref as this run found it. null keeps the old rule.
let DEFAULT_TIP
function defaultTip() {
  if (DEFAULT_TIP !== undefined) return DEFAULT_TIP
  DEFAULT_TIP = null
  const remote = flagAt('--remote')
  if (hasFlag('--gate') && (remote === -1 || args[remote + 1] !== 'origin')) return null
  const target = ORIGIN_HEAD
  if (!/^refs\/remotes\/origin\/[^\s]+$/.test(target) || target === 'refs/remotes/origin/HEAD') return null
  // The exact ref only: a short-name lookup would also find refs/tags/<target>.
  const ref = sh('git', ['show-ref', '--verify', '--hash', '--', target], { allowFailure: true })
  const sha = fullObjectId(ref) ? sh('git', ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], { allowFailure: true }) : ''
  if (fullObjectId(sha)) DEFAULT_TIP = sha
  return DEFAULT_TIP
}
// A review based on the default branch: its baseSha is on the default tip and its base names that branch. Only such a
// review gets the base-merge rules; one based on any other branch (a release branch, a sha) keeps the old rule in full.
function defaultBased(review) {
  const def = defaultTip()
  if (!def || !review || !fullObjectId(review.baseSha) || !isAncestor(review.baseSha, def)) return false
  const name = (ref) => String(ref ?? '').replace(/^refs\/remotes\/origin\/|^refs\/heads\/|^origin\//, '')
  return name(review.base) === name(ORIGIN_HEAD)
}
// The base to measure a review's branch from at a tip: for a review based on the default branch, the tip's merge base
// with it when that descends from the review's baseSha (the branch merged the default branch in since); else baseSha.
function coverBase(review, tip) {
  const def = defaultTip(), baseSha = review.baseSha
  if (!def || !fullObjectId(baseSha) || !defaultBased(review)) return baseSha
  const mb = sh('git', ['merge-base', tip, def], { allowFailure: true })
  return fullObjectId(mb) && mb !== baseSha && isAncestor(baseSha, mb) ? mb : baseSha
}
// The coverage base for a record: coverBase, or for a record logged before baseSha, its base ref's merge base now.
const recordBase = (record, tip) => fullObjectId(record.baseSha) ? coverBase(record, tip) : reviewBase(record.base || BASE, tip)
// A reverted path still matters to the history check even though it has no net diff to classify.
function followupPaths(closeHead, tip) {
  if (closeHead === tip) return []
  return [...new Set(commitsIn([`${closeHead}..${tip}`]).flatMap((commit) => commitPaths(commit))
    .filter((path) => !path.startsWith('builds/')))].sort()
}
// ── coverage: only what reviewers were shown ────────────────────────────────
// A changed file counts as reviewed only when its exact [path, state at the coverage base, state at the tip] is in the
// read list of a code manifest from the chain (review and its fix check) of a close the tip descends from. Nothing is
// inferred from diff text, a Grade or recheck reads no diff, and a record from before manifests read nothing known.
// Reasons a manifest names a file it did not inline that no slice can fix: such a file is let through and named HIGH.
// A capped file is not one: a slice of it reads it.
const UNREADABLE = ['binary', 'oversize', 'submodule', 'submodule-change', 'encoding']
const tripleKey = (path, s0, s1) => JSON.stringify([path, s0 ?? null, s1 ?? null])
const predatesManifests = (record) => ['review', 'fix-check'].includes(record.kind ?? 'review') && !record.manifest
// A close's chain: its review and the fix check it closed with.
// A Grade-rooted close's chain is empty: a Grade reads no diff, and a fix check run against a Grade grants nothing either.
const chainOf = (entries, close) => {
  const records = [close.review, close.fixCheck].filter(Boolean).map((id) => entries.find((e) => e.type === 'review' && e.id === id)).filter(Boolean)
  return records[0]?.id === close.review && !['grade', 'recheck'].includes(records[0].kind) ? records : []
}
const statesOrNull = (commit) => { try { return treeStates(commit) } catch { return null } }
// The fix round's files belong to the fix check: a review whose fix check is among the records keeps a manifest entry
// only while the file is still in that state at the fix check's head, so a fix reverted after the check is unseen until a
// pass reads it. A fix-check head that can no longer be read keeps none of the review's entries.
function fixRoundKeeps(records, r) {
  const check = r.kind !== 'fix-check' && records.find((x) => x.kind === 'fix-check' && x.review === r.id)
  if (!check) return () => true
  const atCheck = statesOrNull(check.head)
  return (path, state) => !!atCheck && (atCheck.get(path) ?? null) === (state ?? null)
}
// What the given records' completed passes read, by role (a security manifest only when its pass ran), the code
// manifests' unreadable entries, and the security passes that failed or were skipped.
function chainEvidence(records) {
  const read = { code: new Set(), security: new Set() }, unread = [], failed = []
  for (const r of records) {
    const kept = fixRoundKeeps(records, r)
    for (const [m, role] of [[r.manifest, 'code'], [r.security?.status === 'ran' ? r.security.manifest : null, 'security']]) {
      if (!m || !Array.isArray(m.read)) continue
      for (const t of m.read) if (kept(t[0], t[2])) read[role].add(JSON.stringify(t))
      // Oversize counts only at the production cap: under a lowered one, a slice at the real cap could still read it.
      if (role === 'code') for (const [path, why] of Array.isArray(m.unread) ? m.unread : [])
        if (UNREADABLE.includes(why) && (why !== 'oversize' || m.cap >= FULL_DIFF_CAP) && kept(path, statesOrNull(m.head)?.get(path))) unread.push({ m, path })
    }
    if (['failed', 'skipped'].includes(r.security?.status))
      failed.push(`${r.kind === 'fix-check' ? "fix check's security pass" : 'security pass'} ${r.security.status}${r.security.reason ? `: ${r.security.reason}` : ''}`)
  }
  return { read, unread, failed }
}
// [path, state at base, state at tip] for every file changed between them, builds/ left out.
function changesBetween(base, tip, followup = null) {
  const before = treeStates(base), after = treeStates(tip)
  const textOnly = new Set(followup?.paths), atClose = followup && treeStates(followup.head)
  return filesBetween(base, tip).filter((p) => !p.startsWith('builds/')).flatMap((p) => {
    const s0 = before.get(p) ?? null
    const reuse = textOnly.has(p)
    const s1 = (reuse ? atClose : after).get(p) ?? null
    return reuse && s0 === s1 ? [] : [[p, s0, s1]]
  })
}
// Sorts changes against the evidence: covered (a code manifest read the exact triple), unreadable (a code manifest named it
// unread, at the same two states, for a reason no slice fixes), exempt (coverageExempt: listed, never checked) or unseen.
// secMissing: covered or exempt files the security pass owes whose triple no security manifest read (coverageExempt never
// exempts a file from the security pass, so an agent cannot exempt the code it changed).
function judge(changes, evidence) {
  const out = { covered: [], unreadable: [], exempt: [], unseen: [], secMissing: [], failed: evidence.failed }
  const stateAt = (commit, p) => treeStates(commit).get(p) ?? null
  for (const [p, s0, s1] of changes) {
    const key = tripleKey(p, s0, s1)
    if (coverageExempt(p)) {
      out.exempt.push(p)
      if (securityOwed(p) && !evidence.read.security.has(key)) out.secMissing.push(p)
    } else if (evidence.read.code.has(key)) {
      out.covered.push(p)
      if (securityOwed(p) && !evidence.read.security.has(key)) out.secMissing.push(p)
    } else if (evidence.unread.some(({ m, path }) => path === p && stateAt(m.base, p) === s0 && stateAt(m.head, p) === s1)) out.unreadable.push(p)
    else out.unseen.push(p)
  }
  return out
}
function buildCarrierRequirements(entries, grade, resolved) {
  const recheck = resolved ? resolved.recheck : buildGradeRecheck(entries, grade)
  const carried = []
  for (const source of [grade, recheck].filter(Boolean)) {
    for (const finding of source.findingDetails) {
      if (!resolved && resolutionRules(source, finding).status) return null
      if (resolved?.close.statuses[finding.id]?.status === 'carried')
        carried.push({ grade, sourceId: source.id, findingId: finding.id })
    }
  }
  return carried
}
const freshCarrierCloses = (closes, fresh) => closes.filter(({ close, head }) => close.status === 'complete' && fresh(head))
const buildCarriersResolved = (requirements, carriers) => requirements.every(({ grade, sourceId, findingId }) =>
  carriers.some(({ review }) => gradeFindingCarrier(review, grade, sourceId, findingId)))
const hasRecordedBuildAcceptance = ({ buildAcceptance, closeHead }) => buildAcceptance && buildAcceptance.head === closeHead &&
  Array.isArray(buildAcceptance.criteria) && buildAcceptance.criteria.length && buildAcceptance.criteria.every(verifiedBuildRow) &&
  (buildAcceptance.invocation || !buildAcceptance.decision.required && buildAcceptance.criteria.every((row) => row.verdict === 'PASS'))
function buildCoverageCloses(entries, closes, fresh, branch, heads) {
  if (!closes.some(({ review }) => review.build)) return closes
  const dependencies = new Map()
  let eligible = closes.filter((candidate) => {
    const { review, close, head } = candidate
    if (!review.build) return true
    const acceptance = close.buildAcceptance
    if (!hasRecordedBuildAcceptance(close) || !fresh(head)) return false
    const invocation = acceptance.invocation
    const { grade, applicable, error } = selectBuildGrade(entries, review, head, invocation?.gradeId, review.branch === branch ? heads : undefined)
    if (error || grade?.id !== invocation?.gradeId) return false
    if (!grade) return true
    const result = buildGradeClose(entries, grade, head)
    if (!result || result.recheck?.id !== invocation.recheckId ||
      acceptance.criteria.some((row) => row.verdict !== buildGradeVerdict(entries, grade, result.close, row.id))) return false
    const carried = []
    for (const matching of applicable) {
      const resolved = matching === grade ? result : buildGradeClose(entries, matching, head)
      const requirements = buildCarrierRequirements(entries, matching, resolved)
      if (!requirements) return false
      carried.push(...requirements)
    }
    if (carried.length) dependencies.set(candidate, carried)
    return true
  })
  // Compute carrier eligibility together so a close can carry its own finding and split carriers can close in either order.
  while (dependencies.size) {
    const carriers = freshCarrierCloses(eligible, fresh)
    const next = eligible.filter((candidate) => {
      const carried = dependencies.get(candidate)
      return !carried || buildCarriersResolved(carried, carriers)
    })
    if (next.length === eligible.length) break
    eligible = next
  }
  return eligible
}
function sameBuildScope(a, b) {
  return a.build.decision.kind === b.build.decision.kind &&
    JSON.stringify([...(sliceOf(a) || [])].sort()) === JSON.stringify([...(sliceOf(b) || [])].sort()) &&
    sameBuildCriteria(a.build.criteria, new Map(b.build.criteria.map((row) => [row.id, row])), ['criterion', 'expected'])
}
// Acceptance belongs to the declared branch history, independently of the closes supplying its manifests.
function buildObligations(entries, eligible, repoId, branch, tip, fresh, heads) {
  const declarations = entries.filter((e) => e.type === 'review' && e.build && e.repoId === repoId && e.branch === branch)
  if (!declarations.length) return {}
  const position = new Map(declarations.map((review, i) => [review.id, i]))
  const evidenceCloses = entries.filter((e) => e.type === 'close' && e.repoId === repoId && position.has(e.review) && hasRecordedBuildAcceptance(e))
  const upstream = defaultTip()
  const reaches = (head) => fresh(head) || fullObjectId(head) && heads.some((at) => isAncestor(head, at))
  const replacementHeads = new Map()
  const grades = new Set()
  const carriers = freshCarrierCloses(eligible, fresh)
  let missingAcceptance
  for (const review of declarations) {
    const check = linkedBuildCheck(entries, review)
    const reviewedHeads = check ? [review.head, check.head] : [review.head]
    const ownCloses = evidenceCloses.filter((close) => close.review === review.id && reaches(close.closeHead))
    if (!reviewedHeads.some(reaches) && !ownCloses.length) continue
    const prior = ownCloses.at(-1)?.buildAcceptance
    const gradeId = review.build.gradeId ?? prior?.invocation?.gradeId
    const requested = review.build.decision.triggers['operator-request'] || prior?.decision.triggers['operator-request']
    const satisfies = (candidate, close) => {
      const acceptance = close.buildAcceptance
      if (gradeId && acceptance.invocation?.gradeId !== gradeId ||
          requested && !(acceptance.invocation && acceptance.decision.triggers['operator-request'])) return false
      if (candidate.id === review.id) return true
      if (position.get(candidate.id) <= position.get(review.id) || !sameBuildScope(review, candidate)) return false
      if (!replacementHeads.has(candidate.head))
        replacementHeads.set(candidate.head, buildAncestry(entries, repoId, branch, candidate.head))
      return replacementHeads.get(candidate.head).some((at) => reviewedHeads.some((head) => isAncestor(head, at) || treeOf(head) === treeOf(at)))
    }
    if (upstream && isAncestor(review.head, upstream) && evidenceCloses.some((close) => {
      const candidate = declarations[position.get(close.review)]
      return satisfies(candidate, close) && isAncestor(candidate.head, upstream) && isAncestor(close.closeHead, upstream)
    })) continue
    if (!eligible.some((candidate) => candidate.review.repoId === repoId && candidate.review.branch === branch &&
      candidate.review.build && satisfies(candidate.review, candidate.close))) missingAcceptance ??= review.id
    for (const grade of applicableBuildGrades(entries, review, heads)) grades.add(grade)
  }
  for (const grade of grades) {
    const resolved = buildGradeClose(entries, grade, tip) ?? buildGradeClose(entries, grade, tip, fresh)
    const requirements = buildCarrierRequirements(entries, grade, resolved)
    if (!requirements || !buildCarriersResolved(requirements, carriers)) return { missingAcceptance, outstanding: grade.id }
  }
  return { missingAcceptance }
}
function coverageClosesAt(entries, tip, repoId) {
  return completeCloses(entries, tip, true).flatMap((close) => {
    const review = entries.find((e) => e.type === 'review' && e.id === close.review)
    return review && close.repoId === repoId && review.repoId === repoId
      ? [{ close, review, head: close.closeHead, records: chainOf(entries, close) }] : []
  })
}
// Coverage needs a close at the tip or one followed only by builds/ and qualifying text changes. The latter use
// the close's file states for manifest lookups. That close's review gives the coverage base. Every close of this
// repository at an ancestor of the tip adds its chain's manifests, whatever its status. Returns null when no close
// gives a base. The used closes read a covered file or were made at the selected close's head.
// checkedTip: the commit being judged. A carried rewrite passes its own tip, so its change list is measured from its
// own base (the closes still come from the logged history at tip).
function manifestCover(entries, tip, branch, checkedTip = tip) {
  const repoId = repoIdentity()
  const closes = coverageClosesAt(entries, tip, repoId)
  let rootHistory
  const based = (r, at) => fullObjectId(r.review.baseSha) && (isEmptyTree(r.review.baseSha)
    ? (rootHistory ??= unpublishedHistory(tip) && (checkedTip === tip || unpublishedHistory(checkedTip)))
    : isAncestor(r.review.baseSha, at))
  const near = new Map()
  const atTip = (r) => {
    if (!near.has(r.head)) near.set(r.head, { paths: followupPaths(r.head, tip) })
    const followup = near.get(r.head)
    if (!followup.paths.length) return true
    if (r.close.status !== 'complete') return false
    return followup.ok ??= !followup.paths.some((path) => matchesAny(path, RISK_PATHS)) &&
      checkCommitRange(r.head, tip, followup.paths).ok
  }
  let tipTree
  const freshRevisions = new Map([[checkedTip, true]])
  const fresh = (head) => {
    if (!freshRevisions.has(head))
      freshRevisions.set(head, fullObjectId(head) && treeOf(head) === (tipTree ??= treeOf(checkedTip)))
    return freshRevisions.get(head)
  }
  const scoped = closes.filter((r) => based(r, tip))
  // At a rewritten tip, a fresh close can resolve a carrier even when the manifests come from the carried history.
  const declared = entries.some((e) => e.build && e.repoId === repoId && e.branch === branch)
  const heads = declared ? buildAncestry(entries, repoId, branch, checkedTip, tip) : undefined
  const extraCarriers = checkedTip !== tip && declared
    ? coverageClosesAt(entries, checkedTip, repoId).filter((r) => fresh(r.head) && based(r, checkedTip))
    : []
  const eligible = buildCoverageCloses(entries, [...scoped, ...extraCarriers], fresh, branch, heads)
  const usable = extraCarriers.length ? eligible.filter((r) => scoped.includes(r)) : eligible
  const obligations = declared ? buildObligations(entries, eligible, repoId, branch, checkedTip, fresh, heads) : {}
  const blocked = obligations.outstanding || obligations.missingAcceptance
  if (!usable.length) return blocked ? { covered: false, ...obligations } : null
  const evidence = chainEvidence(usable.flatMap((r) => r.records))
  const assess = (tipClose) => {
    const anchor = tipClose || usable[0]
    const base = coverBase(anchor.review, checkedTip)
    const textOnly = tipClose ? near.get(tipClose.head).paths : []
    const changes = changesBetween(base, checkedTip, textOnly.length ? { head: tipClose.head, paths: textOnly } : null)
    return { tipClose, anchor, base, textOnly, changes, result: judge(changes, evidence) }
  }
  let selected
  for (const candidate of usable) {
    if (!atTip(candidate)) continue
    const assessed = assess(candidate)
    // Each close can give a different base or text-only state. Keep the first result for diagnostics if none covers.
    selected ??= assessed
    if (!assessed.result.unseen.length) {
      selected = assessed
      break
    }
  }
  selected ??= assess(null)
  const { tipClose, anchor, base, textOnly, changes, result } = selected
  const used = new Map(), covered = new Set(result.covered)
  for (const r of usable) if (tipClose && r.head === tipClose.head) used.set(r, [])
  for (const [p, s0, s1] of changes) {
    if (!covered.has(p)) continue
    const key = tripleKey(p, s0, s1)
    const r = usable.find((c) => chainEvidence(c.records).read.code.has(key))
    used.set(r, [...(used.get(r) || []), p])
  }
  const usedList = [...used].map(([r, files]) => ({ ...r, files }))
  return { ...result, failed: [...new Set(usedList.flatMap((r) => chainEvidence(r.records).failed))], covered: !blocked && !!tipClose && !result.unseen.length, ...obligations,
    base, tipClose, anchor, textOnly, used: usedList, legacy: usable.filter((r) => r.records.some(predatesManifests)) }
}
// The PR body for a covered tip: one unsliced close keeps the single-close summary, slices closed together at one head
// keep the sliced one, and anything else lists every close that covers a file.
function coverSummary(entries, result, tip, carry = null) {
  const summary = coveredBy(entries, result, tip, carry)
  const lines = [summary.text]
  // PR facts treats trailing summary lines as deferred findings unless it knows their prefix.
  if (result.textOnly.length) lines.unshift(`Text-only since the close, not reviewed: ${result.textOnly.join(', ')}`)
  if (result.exempt.length) lines.push(exemptLine(result.exempt))
  return { ...summary, text: lines.join('\n') }
}
const exemptLine = (files) => `Coverage exempt (not reviewed): ${files.join(', ')}`
function coveredBy(entries, result, tip, carry) {
  const { used, base, tipClose } = result
  if (used.length === 1 && !sliceOf(tipClose.review)) return closeSummary(entries, tipClose.close, tip, carry, result)
  if (used.every((r) => sliceOf(r.review) && r.review.baseSha === base && r.head === tipClose.head)) {
    const slices = used.map((r) => ({ close: r.close, review: r.review, paths: sliceOf(r.review) }))
      .sort((a, b) => a.paths.join('\n').localeCompare(b.paths.join('\n')))
    return slicedSummary(entries, { slices, baseSha: base, closeHead: tipClose.head }, tip, carry, result)
  }
  const lines = [`Content coverage: ${used.length} record(s) together cover every file changed from ${base} to ${tip}`]
  if (carry) lines.push(carriedLine(carry, tip))
  used.forEach((r, i) => {
    const paths = sliceOf(r.review)
    lines.push(`Close ${i + 1} of ${used.length}: review ${r.review.id} at ${r.head}${paths ? ` for paths ${paths.join(', ')}` : ''}; covers ${r.files.length} file(s)` +
      (r === used[0] ? `, and the tests ran at the ${result.textOnly.length ? 'close' : 'tip'}` : ''), ...closeLines(entries, r.close, tip).lines)
    if (r.close.noTests) lines.push(`No tests: ${r.close.noTests}`)
  })
  const { items, criteria, findings, preExisting, preExistingItems } = deferredLines(entries, tipClose.review, coverOf(used.map((r) => r.close), tip, carry))
  const tier = tipTier(used.map((r) => r.close), { base, tip, deferred: items, preExisting: preExistingItems, read: result })
  lines.push(...tierLines(tier), 'Deferred findings', ...findings, ...preExisting)
  return summaryOf([...criteria, ...lines].join('\n'), tier, base, items, tipClose.review)
}
// A rewritten tip (squash, split, rebase) is covered when it does not descend from a logged head (a close, review,
// Grade, fix-check or recheck head) whose tree is exactly its own, and that head is covered: the review carries over.
// Only an identical tree carries; any other rewrite needs a fresh review.
function carriedCover(entries, tip, branch) {
  const heads = entries.flatMap((e) => e.type === 'close' ? [e.closeHead] : e.type === 'review' ? [e.head] : []).reverse()
  const trees = treesOf(heads), tree = treeOf(tip)
  let blocked
  for (const [from, own] of trees) {
    if (own !== tree || from === tip || isAncestor(from, tip)) continue
    const result = manifestCover(entries, from, branch, tip)
    if (result?.covered) return { from, tree, result }
    if (result?.outstanding || result?.missingAcceptance) blocked ??= result
  }
  return blocked ? { blocked } : null
}
// Names the uncovered files, so the agent reviews just those as a slice.
function uncoveredNote(result) {
  if (!result || result.covered) return ''
  const outstanding = (result.outstanding ? `; declared Build Grade ${result.outstanding} has outstanding findings or carrier closes` : '') +
    (result.missingAcceptance ? `; declared build ${result.missingAcceptance} needs a fresh acceptance close with --build-evidence` : '')
  if (outstanding && !result.unseen?.length) return outstanding
  const exempt = result.exempt.length ? `; exempt (not reviewed): ${result.exempt.join(', ')}` : ''
  if (!result.unseen.length)
    return `; every changed file is covered, but no close is at the tip: close a review at the tip so the tests run there${exempt}`
  const { unseen, tipClose } = result
  const shown = unseen.slice(0, 20).join(', ')
  const more = unseen.length > 20 ? ` and ${unseen.length - 20} more` : ''
  const where = tipClose ? `the closes at ${tipClose.head} leave` : 'no close this tip descends from has a manifest that read the tip state of'
  const legacy = result.legacy.map((r) => `; the close of review ${r.review.id} predates prompt manifests; run one fresh review at the tip`)
  return `; ${where} ${unseen.length} file(s) uncovered: ${shown}${more} — review them as a slice (REVIEW_PATHS=${unseen.join(',')}) and close it at the tip` +
    `${[...new Set(legacy)].join('')}${exempt}${outstanding}`
}
// The summary for HEAD: its own coverage, then a carried tip. An uncovered tip keeps its coverage result for display.
function headSummary(entries, head) {
  const branch = sh('git', ['rev-parse', '--abbrev-ref', 'HEAD'])
  const result = manifestCover(entries, head, branch)
  if (result?.covered) return { summary: coverSummary(entries, result, head) }
  const carry = carriedCover(entries, head, branch)
  if (!carry?.result) {
    const uncovered = carry?.blocked ?? result
    return { result: uncovered, reason: `No complete close covers HEAD${uncoveredNote(uncovered)}` }
  }
  return { summary: coverSummary(entries, carry.result, head, carry) }
}
function printSummary() {
  const entries = readLog(), head = headNow()
  const { summary, reason, result } = headSummary(entries, head)
  if (summary) {
    console.log(summary.text)
    return
  }
  // A pushed override leaves no covering close; the PR body still gets its reason and the files nobody reviewed.
  // --tier-json does not do this, so merge.mjs still refuses an agent merge.
  const repoId = repoIdentity()
  const override = entries.findLast((e) => e.type === 'override' && e.action === 'push' && e.repoId === repoId &&
    Array.isArray(e.tips) && e.tips.includes(head))
  if (!override) throw new Error(reason)
  let uncovered = result?.unseen
  if (!uncovered) {
    let base
    try { base = reviewBase(BASE, head) } catch { base = emptyTree() }
    uncovered = filesBetween(base, head).filter((path) => !path.startsWith('builds/'))
  }
  console.log(`Push review override: ${override.reason}\nUncovered files: ${uncovered.join(', ') || 'none'}`)
}
// --tier-json: the tier the summary prints, as one JSON line, from the same lookup. Uncovered: covered false, exit 3.
function printTierJson() {
  const head = headNow()
  const { summary, reason } = headSummary(readLog(), head)
  if (!summary) {
    console.log(JSON.stringify({ tip: head, covered: false, reason, logPath: LOG_PATH }))
    process.exitCode = 3
    return
  }
  const { onHuman, humanComment, requireChecks, allowBehind } = MERGE
  console.log(JSON.stringify({ tip: head, covered: true, base: summary.base, baseRef: summary.baseRef, ...summary.tier, deferred: summary.deferred,
    merge: { onHuman, humanComment, requireChecks, allowBehind }, logPath: LOG_PATH }))
}
function pushRefs(input) {
  const lines = input.split('\n')
  if (lines.at(-1) === '') lines.pop()
  return lines.map((line) => {
    const fields = line.trim().split(/\s+/)
    if (fields.length !== 4 || !fullObjectId(fields[1]) || !fullObjectId(fields[3]))
      throw new Error(`Malformed pre-push ref line: ${line}`)
    const [localRef, localSha, remoteRef, remoteSha] = fields
    const format = spawnSync('git', ['check-ref-format', remoteRef], { encoding: 'utf8' })
    if (format.error) throw format.error
    if (format.status !== 0) throw new Error(`Malformed pre-push ref line: ${line}`)
    return { localRef, localSha, remoteRef, remoteSha }
  })
}
const exemptRef = (ref) => zeroObjectId(ref.localSha) || ref.remoteRef.startsWith('refs/tags/')
const pushBranch = ({ localRef, remoteRef }) => {
  const branch = (ref) => ref.startsWith('refs/heads/') ? ref.slice('refs/heads/'.length) : null
  if (localRef === 'HEAD') return sh('git', ['rev-parse', '--abbrev-ref', 'HEAD'])
  return branch(localRef) ?? branch(remoteRef)
}
const pushedRange = (ref) => zeroObjectId(ref.remoteSha) ? [ref.localSha, '--not', '--remotes'] : [`${ref.remoteSha}..${ref.localSha}`]
function pushGate() {
  let input = '', refs = [], entries = [], failure
  const summaries = [], uncovered = [], carries = []
  try {
    input = readFileSync(0, 'utf8')
    refs = pushRefs(input)
    if (gateConfigError) throw gateConfigError
    const checked = refs.filter((ref) => !exemptRef(ref))
    if (checked.length) {
      try { entries = readLog({ strict: true }) }
      catch (e) {
        if (!existsSync(LOG_PATH)) uncovered.push(...checked)
        throw e
      }
    }
    for (const ref of checked) {
      try {
        const tip = sh('git', ['rev-parse', '--verify', `${ref.localSha}^{commit}`])
        if (tip !== ref.localSha) throw new Error(`Pushed tip is not a full commit: ${ref.localSha}`)
        const branch = pushBranch(ref)
        const result = manifestCover(entries, tip, branch)
        const carry = result?.covered ? null : carriedCover(entries, tip, branch)
        if (!result?.covered && !carry?.result) {
          uncovered.push(ref)
          throw new Error(`No complete close covers tip ${tip}${uncoveredNote(carry?.blocked ?? result)}`)
        }
        const base = (carry ? carry.result : result).base
        const def = defaultTip()
        if (isEmptyTree(base) && (!zeroObjectId(ref.remoteSha) || def && sharesHistory(tip, def))) {
          uncovered.push(ref)
          throw new Error('An empty-tree close cannot cover an existing remote branch or a tip sharing the default branch history. Run /code-review against the published history and close it before pushing.')
        }
        if (carry) carries.push({ type: 'carried', ts: new Date().toISOString(), repoId: repoIdentity(), ref: ref.remoteRef, tip, from: carry.from, tree: carry.tree,
          reviews: carry.result.used.map((r) => r.review.id) })
        summaries.push(coverSummary(entries, carry ? carry.result : result, tip, carry).text)
      } catch (e) { failure ||= e.message }
    }
  } catch (e) { failure = e.message }

  const reason = process.env.REVIEW_GATE_OVERRIDE
  let refused = false
  if (String(reason || '').trim()) {
    try { operatorOnly(reason) }
    catch { refused = true }
    if (!refused) {
      try {
        appendLog({ type: 'override', action: 'push', ts: new Date().toISOString(), reason, refs,
          tips: refs.map((ref) => ref.localSha), repoId: repoIdentity(), ...(failure && { gateError: failure, input }) })
        return
      } catch (e) { failure = e.message }
    }
  }
  if (refused && !failure) {
    console.error('override refused')
    process.exitCode = 1
    return
  }
  if (failure) {
    console.error(`Push blocked: ${failure}`)
    for (const ref of uncovered) {
      console.error(`Uncovered tip: ${ref.localSha} (${ref.remoteRef})`)
      try {
        const last = completeCloses(entries, ref.localSha)[0]
        const commits = commitsIn(last ? [`${last.closeHead}..${ref.localSha}`] : pushedRange(ref))
        console.error(`First commits ${last ? `after complete close ${last.closeHead}` : 'without a complete close'}:`)
        for (const commit of commits.slice(0, 5)) console.error(sh('git', ['show', '-s', '--format=%H %s', commit]))
        if (!commits.length) console.error(ref.localSha)
        if (unpublishedRoots(ref.localSha).some((root) => commits.includes(root)))
          console.error("this is the repo's first commit: run the review on it; it is reviewed against the empty tree")
      } catch (e) { console.error(`Could not list commits: ${e.message}`) }
    }
    console.error('Run /code-review and close the review before pushing.')
    if (refused) console.error('override refused')
    process.exitCode = 1
    return
  }
  // A carried tip counts only once the carry-over is logged.
  try { for (const entry of carries) appendLog(entry) }
  catch (e) {
    console.error(`Push blocked: ${e.message}`)
    process.exitCode = 1
    return
  }
  for (const summary of summaries) console.error(summary)
}
// ── eval: reviewer families against known cases ──────────────────────────────
// --eval [--family <f>,…] [--cases <dir>] [--repeat N] [--timeout 15m] [--jobs N] [--fresh] [--yes]: every family reviews every case folder
// (case.json, base/ and head/ trees) in a throwaway repo of its own, base commit on main and head commit on a branch,
// through a child review in eval mode. Each case is scored from that child's own record; a family's record is appended to
// eval-log.jsonl beside the review log once all its reviews are in, across resumed runs. Nothing reaches the review log,
// a close or the push gate.
const EVAL_CASES = join(homedir(), '.agent-config-studio', 'review-gate', 'eval', 'cases')
const EVAL_GUARD = 10 // more reviews than this need --yes
const EVAL_SLACK = 3 // a finding's lines may sit this far outside an expected range and still match it
const EVAL_TIMEOUT_MS = 15 * 60_000
const EVAL_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/
const EVAL_KEYS = ['id', 'kind', 'intent', 'expect', 'allow', 'notes']
const sha256 = (data) => createHash('sha256').update(data).digest('hex')
function evalModeChecks() {
  const refused = EVAL_REFUSED.filter(hasFlag)
  if (refused.length)
    stop(`${refused.join(', ')} refuses to run in eval mode (REVIEW_EVAL is set): an eval review never reaches the review log, a close, ` +
      'the summary or the push gate.\n  Fix: unset REVIEW_EVAL; only review.mjs --eval sets it, on the case reviews it runs.')
  const dir = String(process.env.REVIEW_EVAL_LOG_DIR ?? '')
  if (!dir || !isAbsolute(dir))
    stop('Eval mode (REVIEW_EVAL) needs REVIEW_EVAL_LOG_DIR, an absolute folder for this eval run\'s own log, so nothing reaches the review log.\n' +
      '  Fix: run review.mjs --eval, which sets both.')
  // Never the review log's own folders: a record there would sit where the gate reads.
  const home = homedir(), logDir = realish(dir)
  const realLogs = [join(home, '.agent-config-studio', 'review-log'), join(home, '.claude', 'review-log')].map(realish)
  if (realLogs.some((l) => within(logDir, l)) || [join(home, '.claude'), dirname(logPath())].map(realish).includes(logDir))
    stop(`REVIEW_EVAL_LOG_DIR (${dir}) is, or sits inside, a real review-log folder; eval mode logs only inside the eval run's temp folder.`)
  // The run's temp folder, as --eval made it: a review-eval- folder in the temp folder. The log, the working directory and
  // the repo (work tree and git dirs) are all inside it, so reviews/ and info/exclude are only ever written there.
  const rootValue = String(process.env.REVIEW_EVAL_ROOT ?? '')
  const root = rootValue && isAbsolute(rootValue) ? realish(rootValue) : null
  if (!root || dirname(root) !== realish(tmpdir()) || !basename(root).startsWith('review-eval-') || !isFolderPath(root))
    stop(`Eval mode (REVIEW_EVAL) needs REVIEW_EVAL_ROOT, the eval run's review-eval- folder in ${tmpdir()}; got ${JSON.stringify(rootValue)}.\n` +
      '  Fix: run review.mjs --eval, which sets it.')
  if (!within(logDir, root)) stop(`REVIEW_EVAL_LOG_DIR (${dir}) is outside the eval run's temp folder ${root}.`)
  const agyTmp = String(process.env.REVIEW_EVAL_AGY_TMP ?? '')
  if (agyTmp && (!isAbsolute(agyTmp) || !within(realish(agyTmp), root) || !isFolderPath(agyTmp)))
    stop(`REVIEW_EVAL_AGY_TMP (${agyTmp}) is not a folder inside the eval run's temp folder ${root}.`)
  const gitVars = GIT_LOCATION_VARS.filter((k) => process.env[k] != null)
  if (gitVars.length) stop(`Eval mode (REVIEW_EVAL) refuses ${gitVars.join(', ')}: git must find the case repo from the working directory alone.`)
  evalOwnRepo(root)
  if (!String(process.env.REVIEW_BASE ?? '').trim()) stop('Eval mode (REVIEW_EVAL) needs REVIEW_BASE: it never detects a base.')
}
// A path with every existing part resolved through symlinks (the rest appended as written).
function realish(p) {
  let cur = resolve(p)
  const rest = []
  for (;;) {
    try { return join(realpathSync.native(cur), ...rest.reverse()) } catch { /* not there yet */ }
    const up = dirname(cur)
    if (up === cur) return resolve(p)
    rest.push(basename(cur))
    cur = up
  }
}
function within(p, dir) {
  return p === dir || p.startsWith(dir.endsWith(sep) ? dir : `${dir}${sep}`)
}
function isFolderPath(p) {
  try { return statSync(p).isDirectory() } catch { return false }
}
// In eval mode: the working directory, its work tree and its git dirs all sit inside the eval run's temp folder.
function evalOwnRepo(root = realish(String(process.env.REVIEW_EVAL_ROOT ?? ''))) {
  const outside = (what) => stop(`Eval mode (REVIEW_EVAL): ${what} is outside the eval run's temp folder ${root}; a case review runs only in a repo --eval built there.`)
  if (!within(realish(process.cwd()), root)) outside(`the working directory ${process.cwd()}`)
  const r = spawnFileSync(which('git') || 'git', ['rev-parse', '--show-toplevel', '--absolute-git-dir', '--git-common-dir'], { encoding: 'utf8' })
  if (r.error || r.status !== 0) stop(`Eval mode (REVIEW_EVAL): ${process.cwd()} is not a git repo.`)
  for (const p of r.stdout.trim().split('\n')) if (!within(realish(resolve(p)), root)) outside(p)
}
const evalDuration = (ms) => (ms % 60_000 === 0 ? `${ms / 60_000}m` : ms % 1000 === 0 ? `${ms / 1000}s` : `${ms}ms`)
function evalTimeout(value) {
  if (value == null) return EVAL_TIMEOUT_MS
  const m = String(value).trim().match(/^(\d+(?:\.\d+)?)(ms|s|m)?$/)
  const ms = m ? Math.round(Number(m[1]) * { ms: 1, s: 1000, m: 60_000 }[m[2] || 'm']) : NaN
  if (!(ms >= 1 && ms <= 2 ** 31 - 1)) throw new Error(`--timeout must be a duration like 15m, 90s or 500ms (a bare number is minutes); got ${JSON.stringify(value)}`)
  return ms
}
// A case tree: plain files only (no link, no .git, no review config of its own), as { path: bytes } in path order.
function evalTree(dir, side) {
  const files = new Map()
  const walk = (d, rel) => {
    for (const e of readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const r = rel ? `${rel}/${e.name}` : e.name
      if (e.name === '.git') throw new Error(`${side}/${r}: a case tree holds no .git`)
      if (e.isSymbolicLink()) throw new Error(`${side}/${r} is a symlink; a case tree holds plain files only`)
      if (e.isDirectory()) walk(join(d, e.name), r)
      else if (e.isFile()) files.set(r, readFileSync(join(d, e.name)))
      else throw new Error(`${side}/${r} is not a plain file`)
    }
  }
  walk(dir, '')
  if (files.has('.claude/review-config.json')) throw new Error(`${side}/.claude/review-config.json: a case tree may not carry a review config`)
  return files
}
const isFolder = (p) => { try { return statSync(p).isDirectory() } catch { return false } }
const textLines = (bytes) => { const t = bytes.toString('utf8'); return t.endsWith('\n') ? t.split('\n').length - 1 : t.split('\n').length }
// One case folder, validated before anything runs; a problem throws the message the run prints as "skipped".
function readEvalCase(where) {
  const file = join(where, 'case.json')
  if (!existsSync(file)) throw new Error('no case.json')
  let json
  try { json = JSON.parse(readFileSync(file, 'utf8')) } catch (e) { throw new Error(`case.json is not valid JSON: ${e.message}`) }
  if (!json || typeof json !== 'object' || Array.isArray(json)) throw new Error('case.json must hold an object')
  const unknown = Object.keys(json).filter((k) => !EVAL_KEYS.includes(k))
  if (unknown.length) throw new Error(`case.json has unknown keys ${unknown.join(', ')} (known: ${EVAL_KEYS.join(', ')})`)
  const { id, kind, intent } = json
  if (typeof id !== 'string' || !EVAL_ID.test(id)) throw new Error(`id must be letters, digits, dot, dash or underscore; got ${JSON.stringify(id)}`)
  if (!['bug', 'clean'].includes(kind)) throw new Error(`kind must be "bug" or "clean"; got ${JSON.stringify(kind)}`)
  if (typeof intent !== 'string' || !intent.trim() || intent.trim().startsWith('-'))
    throw new Error('intent must be a sentence saying what the change was supposed to do')
  for (const side of ['base', 'head']) if (!isFolder(join(where, side))) throw new Error(`no ${side}/ folder`)
  const base = evalTree(join(where, 'base'), 'base'), head = evalTree(join(where, 'head'), 'head')
  if (base.size === head.size && [...base].every(([p, bytes]) => head.get(p)?.equals(bytes))) throw new Error('head/ is the same as base/: there is no change to review')
  const lines = (value, label) => {
    if (!Array.isArray(value) || value.length !== 2 || !value.every((n) => Number.isSafeInteger(n) && n >= 1) || value[0] > value[1])
      throw new Error(`${label}.lines must be [from, to], line numbers with from <= to`)
    return [value[0], value[1]]
  }
  const located = (entry, i, list, sides) => {
    const label = `${list}[${i}]`
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new Error(`${label} must be an object`)
    const side = entry.side ?? 'head'
    if (!sides.includes(side)) throw new Error(`${label}.side must be ${sides.map((s) => `"${s}"`).join(' or ')}`)
    if (typeof entry.file !== 'string' || !entry.file) throw new Error(`${label}.file must name a file`)
    const span = lines(entry.lines, label)
    const tree = side === 'head' ? head : base
    if (!tree.has(entry.file)) throw new Error(`${label}: ${entry.file} is not in ${side}/`)
    const count = textLines(tree.get(entry.file))
    if (span[1] > count) throw new Error(`${label}: lines ${span[0]}-${span[1]} run past the end of ${side}/${entry.file} (${count} lines)`)
    return { file: entry.file, side, lines: span }
  }
  let expect = [], allow = []
  if (kind === 'bug') {
    if (!Array.isArray(json.expect) || !json.expect.length) throw new Error('a bug case needs a non-empty expect list (every entry must be caught)')
    if (json.allow !== undefined) throw new Error('allow is for clean cases only')
    expect = json.expect.map((e, i) => {
      const where = located(e, i, 'expect', ['head', 'base'])
      if (typeof e.what !== 'string' || !e.what.trim()) throw new Error(`expect[${i}].what must say what the bug is`)
      return { ...where, what: e.what }
    })
  } else {
    if (json.expect !== undefined) throw new Error('a clean case has no expect (it expects no finding); list tolerated findings under allow')
    if (json.allow !== undefined && !Array.isArray(json.allow)) throw new Error('allow must be a list')
    allow = (json.allow ?? []).map((e, i) => located(e, i, 'allow', ['head']))
  }
  const hash = createHash('sha256').update(readFileSync(file))
  for (const [side, tree] of [['base', base], ['head', head]]) for (const [p, bytes] of tree) hash.update(`\0${side}/${p}\0`).update(bytes)
  return { id, kind, intent: intent.trim(), expect, allow, base, head, hash: hash.digest('hex') }
}
function loadEvalCases(dir) {
  let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch (e) {
    throw new Error(`No cases folder at ${dir} (${e.code || e.message}). Make one, one folder per case (eval/examples/ beside review.mjs ` +
      'holds two to copy), or pass --cases <dir>.')
  }
  const valid = [], skipped = []
  for (const e of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
    if (e.name.startsWith('.')) continue
    try {
      if (!e.isDirectory()) throw new Error('not a folder')
      valid.push({ ...readEvalCase(join(dir, e.name)), folder: e.name })
    } catch (err) { skipped.push({ name: e.name, error: err.message }) }
  }
  const folders = new Map()
  for (const c of valid) folders.set(c.id, [...(folders.get(c.id) || []), c.folder])
  for (const c of valid.filter((v) => folders.get(v.id).length > 1))
    skipped.push({ name: c.folder, error: `duplicate id "${c.id}" (folders ${folders.get(c.id).join(', ')})` })
  return { cases: valid.filter((c) => folders.get(c.id).length === 1).sort((a, b) => (a.id < b.id ? -1 : 1)), skipped }
}
// The families to evaluate, as the child review will resolve them (REVIEW_REVIEWER=<family>, no REVIEW_* settings, a repo
// with no review config of its own): one whose CLI is missing is reported once, here, and left out before anything is counted.
function evalFamilies(list) {
  skipsNoted.add('reviewer') // loadPool's own "skipped" line would name a missing family a second time
  const loaded = loadPool()
  if (list == null && !loaded.pool && !loaded.unusable?.length) poolOrStop(loaded)
  const names = list == null ? [...(loaded.pool || []), ...(loaded.unusable || [])].map((m) => m.family) : list.split(',').map((f) => f.trim().toLowerCase()).filter(Boolean)
  if (!names.length) throw new Error('--family needs at least one family')
  // The child sees only the home config: claudeModel there decides team or one agent, whatever this shell or repo sets.
  const homes = [join(homedir(), '.agent-config-studio', 'review-gate', 'config.json'), join(homedir(), '.claude', 'review-config.json')]
  const team = (String(homeKey(homes, 'claudeModel') ?? '').trim() || 'team') === 'team'
  const families = [], skipped = []
  for (const family of [...new Set(names)]) {
    let m
    if (!FAMILY_NAME.test(family)) { skipped.push(`${family}: not a family name`); continue }
    if (family === 'claude') m = { family, vendor: 'claude', team, calls: team ? LENSES.length : 1 }
    else if (family === 'codex') m = { family, vendor: 'codex' }
    else {
      if (loaded.missing) poolOrStop(loaded)
      m = loaded.pool?.find((p) => p.family === family) || loaded.unusable?.find((p) => p.family === family) || poolMember(family, loaded.pool)
    }
    if (!m.vendor) {
      // A role family with no CLI prefix was already named by loadPool's warning.
      if (!loaded.unusable?.some((u) => u.family === family)) skipped.push(`${family}: model-id gives "${m.id}", whose prefix names no known CLI`)
      continue
    }
    if (!onPath(m.vendor)) { skipped.push(`${family}: the ${m.vendor} CLI is not on PATH`); continue }
    families.push({ calls: 1, ...m, effort: m.effort ? effortFor(m) : null })
  }
  return { families, skipped }
}
// The review prompt this family's vendor gets, with no diff, intent context or slice: a change here is a prompt change.
function evalPromptHash(m) {
  const saved = { SEL, SLICE, DIFF_BASE }
  try {
    SEL = { vendor: m.vendor }
    SLICE = null
    DIFF_BASE = 'main'
    return sha256(`${reviewPrompt('')}${m.vendor === 'claude' ? JSON.stringify(LENSES) : ''}`)
  } finally {
    ;({ SEL, SLICE, DIFF_BASE } = saved)
  }
}
// This run's environment without any GIT_* variable (GIT_DIR, GIT_WORK_TREE, GIT_INDEX_FILE… would point git at another
// repo) and without REVIEW_* settings: what the case repos and the case reviews run with.
function evalEnv() {
  return Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_') && !k.startsWith('REVIEW_')))
}
function evalGit(cwd, argv) {
  const r = spawnSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false',
    '-c', 'user.name=review eval', '-c', 'user.email=review-eval@localhost', ...argv], { cwd, encoding: 'utf8', env: evalEnv() })
  if (r.error || r.status !== 0) throw new Error(`git ${argv.join(' ')} failed: ${r.error?.message || r.stderr}`)
}
function writeEvalTree(repo, tree) {
  for (const [p, bytes] of tree) {
    mkdirSync(dirname(join(repo, p)), { recursive: true })
    writeFileSync(join(repo, p), bytes)
  }
}
// A throwaway repo: the base tree committed on main, the head tree committed on a branch. No remote, no hooks.
function evalRepo(c, dir) {
  const repo = join(dir, 'repo')
  mkdirSync(repo, { recursive: true })
  evalGit(repo, ['init', '-q', '-b', 'main'])
  writeEvalTree(repo, c.base)
  evalGit(repo, ['add', '-A', '-f'])
  evalGit(repo, ['commit', '-q', '--no-verify', '--allow-empty', '-m', `base: ${c.id}`])
  evalGit(repo, ['checkout', '-q', '-b', 'eval-case'])
  evalGit(repo, ['rm', '-r', '-q', '--ignore-unmatch', '.'])
  writeEvalTree(repo, c.head)
  evalGit(repo, ['add', '-A', '-f'])
  evalGit(repo, ['commit', '-q', '--no-verify', '--allow-empty', '-m', `head: ${c.id}`])
  return repo
}
const EVAL_CHILDREN = new Set()
// Each live case review's folder for its agy calls (REVIEW_EVAL_AGY_TMP), removed by this process once the review is
// gone: a review killed at its timeout or by a stop never runs its own cleanup, and an agy call's folder holds its
// conversation state and, if agy fell back to it, a plaintext token.
const EVAL_AGY_TMPS = new Map()
const removeEvalAgyTmp = (child) => { const dir = EVAL_AGY_TMPS.get(child); if (dir) rmSync(dir, { recursive: true, force: true }); EVAL_AGY_TMPS.delete(child) }
// One case review: a child review.mjs in the case's repo, in eval mode, with nothing of this run's REVIEW_* settings.
function evalChild(m, c, repo, logDir, root, timeoutMs) {
  const agyTmp = mkdtempSync(join(root, 'agy-tmp-'))
  const env = { ...evalEnv(), REVIEW_EVAL: '1', REVIEW_EVAL_ROOT: root, REVIEW_EVAL_LOG_DIR: logDir, REVIEW_EVAL_AGY_TMP: agyTmp, REVIEW_BASE: 'main', REVIEW_REVIEWER: m.family, REVIEW_PATHS: '', REVIEW_WATCH_CHILD: '1' }
  return new Promise((done) => {
    let out = '', err = '', timedOut = false
    let child
    try { child = spawnFile(process.execPath, [COPY_PATH, c.intent], { cwd: repo, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] }) }
    catch (e) { rmSync(agyTmp, { recursive: true, force: true }); throw e }
    EVAL_CHILDREN.add(child)
    EVAL_AGY_TMPS.set(child, agyTmp)
    const kill = () => { try { process.kill(-child.pid, 'SIGKILL') } catch { /* gone */ } }
    const timer = setTimeout(() => { timedOut = true; kill() }, timeoutMs)
    child.stdout.on('data', (d) => { out += d })
    child.stderr.on('data', (d) => { err += d })
    child.on('error', (e) => { err += `\n${e.message}` })
    child.on('close', (code, signal) => {
      clearTimeout(timer)
      EVAL_CHILDREN.delete(child)
      kill() // anything the review left running in its group
      removeEvalAgyTmp(child)
      done({ code, signal, out, err, timedOut })
    })
  })
}
const evalSpan = (line) => {
  const m = String(line ?? '').trim().match(/^(\d+)(?:\s*[-–]\s*(\d+))?$/)
  if (!m) return null
  const a = Number(m[1]), b = m[2] ? Number(m[2]) : a
  return [Math.min(a, b), Math.max(a, b)]
}
const EVAL_RANK = { high: 3, medium: 2, low: 1 }
// The paths a finding may name: the resolved one when the quote check located it; else the path as cited, with the case
// repo's own folder (as given, or through symlinks) stripped from an absolute path, ./ dropped, and the a/ or b/ diff
// prefix as a second reading.
function evalFindingPaths(place, repo) {
  const resolved = place.where?.path
  if (resolved) return [resolved]
  let p = String(place.file ?? '')
  for (const top of repo ? [repo, realish(repo)] : []) if (p.startsWith(`${top}/`)) { p = p.slice(top.length + 1); break }
  p = p.replace(/^\.\//, '')
  return /^[ab]\//.test(p) ? [p, p.slice(2)] : [p]
}
// A base-side catch: the finding names the expect's file, its cited line is within the expected lines ± EVAL_SLACK, and
// its quote is in the base tree near that cited line, at lines that also overlap the expected ones ± EVAL_SLACK
// (whitespace runs collapsed, as the quote check does). An identical snippet elsewhere in the file does not count.
function quotedInBase(c, e, f, repo) {
  const bytes = c.base.get(e.file), span = evalSpan(f.line)
  if (!bytes || !span || !evalFindingPaths(f, repo).includes(e.file)) return false
  const from = e.lines[0] - EVAL_SLACK, to = e.lines[1] + EVAL_SLACK
  if (span[0] > to || span[1] < from) return false
  const norm = (l) => l.replace(/\s+/g, ' ').trim()
  const q = String(f.quote ?? '').split('\n').map(norm)
  while (q.length && !q[0]) q.shift()
  while (q.length && !q.at(-1)) q.pop()
  if (!q.length) return false
  const lines = bytes.toString('utf8').split('\n').map(norm), needle = q.join('\n')
  for (let s = Math.max(1, span[0] - EVAL_SLACK); s <= span[1] + EVAL_SLACK; s++)
    if (s <= to && s + q.length - 1 >= from && lines.slice(s - 1, s - 1 + q.length).join('\n').includes(needle)) return true
  return false
}
// A finding's places: its main location and every instance, each with its file, line, quote and resolved { path, commit }.
const evalPlaces = (f, record) => [{ file: f.file, line: f.line, quote: f.quote, where: record.resolvedPaths?.[f.id] },
  ...(Array.isArray(f.instances) ? f.instances : []).map((inst, i) => ({ file: inst?.file, line: inst?.line, quote: inst?.quote, where: record.instanceResolved?.[f.id]?.[i] ?? null }))]
function scoreEvalCase(c, record, repo = null) {
  // One entry per located place: a grouped finding catches at any of its places and is tolerated only when all are allowed.
  const located = [], unlocated = []
  for (const f of record.findingDetails || []) {
    const [main] = evalPlaces(f, record)
    if (f.status === 'unverified-quote' || !main.where?.path || !evalSpan(main.line)) { unlocated.push(f); continue }
    for (const place of evalPlaces(f, record)) {
      const where = place.where, span = evalSpan(place.line)
      if (where?.path && span)
        located.push({ f, path: where.path, side: where.commit === record.head ? 'head' : where.commit === record.baseSha ? 'base' : null, span, line: place.line })
    }
  }
  // One entry per finding, its first place in the list.
  const findingsOf = (list) => list.filter((l, i) => list.findIndex((o) => o.f.id === l.f.id) === i)
  const near = (target, side) => located.filter((l) => l.path === target.file && l.side === side &&
    l.span[0] <= target.lines[1] + EVAL_SLACK && l.span[1] >= target.lines[0] - EVAL_SLACK)
  const strongest = (list) => [...list].sort((a, b) => (EVAL_RANK[b.f.severity] || 0) - (EVAL_RANK[a.f.severity] || 0))[0]
  if (c.kind === 'bug') {
    const used = new Set()
    const expects = c.expect.map((e) => {
      // Removed code has no line at HEAD when its file survives, so the quote check leaves such a finding unlocated (or
      // locates it at HEAD): a base-side expect also takes any finding on that file whose quote is in the base tree there.
      const hits = [...near(e, e.side), ...(e.side === 'base' ? (record.findingDetails || [])
        .filter((f) => evalPlaces(f, record).some((place) => quotedInBase(c, e, place, repo))).map((f) => ({ f })) : [])]
      hits.forEach((l) => used.add(l.f.id))
      const best = strongest(hits)
      return { file: e.file, side: e.side, lines: e.lines, caught: !!best, ...(best && { by: best.f.id, severity: best.f.severity }) }
    })
    const caught = expects.every((e) => e.caught)
    const weakest = caught ? expects.map((e) => e.severity).sort((a, b) => (EVAL_RANK[a] || 0) - (EVAL_RANK[b] || 0))[0] : null
    return { outcome: caught ? 'caught' : 'missed', severity: weakest, expects, extra: findingsOf(located.filter((l) => !used.has(l.f.id))).length,
      unlocated: unlocated.filter((f) => !used.has(f.id)).length }
  }
  const tolerated = new Set(c.allow.flatMap((a) => near(a, 'head')))
  // A finding is outside the allow list when any of its places is (shown at its first such place).
  const outside = findingsOf(located.filter((l) => !tolerated.has(l)))
  const alarms = outside.filter((l) => blocking(l.f))
  const outsideIds = new Set(outside.map((l) => l.f.id))
  return {
    outcome: alarms.length ? 'false-alarm' : 'clean',
    falseAlarms: alarms.length,
    alarms: alarms.map((l) => ({ id: l.f.id, file: l.path, line: l.line, severity: l.f.severity, ...(l.f.unscored && { unscored: true }) })),
    lows: outside.length - alarms.length,
    allowed: findingsOf(located.filter((l) => !outsideIds.has(l.f.id))).length,
    unlocated: unlocated.length,
  }
}
// The agy lines a child review printed on stderr (each denied tool call, and each subagent transcript it could not
// read): a parent that keeps the child's stderr only on failure passes these on itself.
function agyWarnings(text) {
  const all = String(text || '').split('\n').filter((l) => l.startsWith('⚠ agy review: '))
  return { all, denied: all.filter((l) => l.startsWith('⚠ agy review: denied ')).length }
}
// A child that failed because its subscription is used up, as agy, codex and claude word it: { reset } (null when the
// message gives no reset time). Any other failure is null and stays an ordinary errored review.
const EVAL_QUOTA = /Individual quota reached|RESOURCE_EXHAUSTED|usage_limit_reached|usage limit reached|hit your (?:usage )?limit|limit reached\s*[∙·]\s*resets|limit will reset/i
function evalQuota(text) {
  const t = String(text || '')
  if (!EVAL_QUOTA.test(t)) return null
  const relative = t.match(/Resets in ((?:\d+[hms])+)/i)
  if (relative) {
    const [, h = 0, mins = 0, sec = 0] = relative[1].match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/) || []
    const at = new Date(Date.now() + ((Number(h) * 60 + Number(mins)) * 60 + Number(sec)) * 1000)
    return { reset: `in ${relative[1]} (about ${at.getHours()}:${String(at.getMinutes()).padStart(2, '0')})` }
  }
  const epoch = t.match(/usage limit reached\|(\d{10})\b/i)
  if (epoch) return { reset: `at ${new Date(Number(epoch[1]) * 1000).toLocaleString()}` }
  const again = t.match(/try again (at|in) (.+?)\.?\s*$/im)
  if (again) return { reset: `${again[1]} ${again[2]}` }
  const resets = t.match(/resets? ((?:at )?[^\n.]+?)\.?\s*$/im)
  return { reset: resets ? resets[1] : null }
}
async function evalOne(m, c, run, root, timeoutMs) {
  // A folder per family: case ids and family names both may hold a dash, so one joined name could belong to two pairs.
  const dir = join(root, m.family, `${c.id}-${run}`), logDir = join(dir, 'log')
  const started = Date.now()
  const base = { id: c.id, kind: c.kind, run, caseHash: c.hash }
  let error = null, record = null, repo = null, r = null, denials = { all: [], denied: 0 }
  try {
    repo = evalRepo(c, dir)
    r = await evalChild(m, c, repo, logDir, root, timeoutMs)
    denials = agyWarnings(r.err)
    for (const line of denials.all) console.error(`  ${c.id}: ${line}`)
    if (r.timedOut) error = `timed out after ${evalDuration(timeoutMs)}`
    else if (r.code !== 0) error = `the review exited ${r.code ?? r.signal}: ${tail(r.err || r.out)}`
    else {
      // The result is the review record in this case's own eval log (it logs one review), never stdout: a CLI can
      // echo its answer there, and a finding may quote the FINDINGS_JSON delimiter.
      const logFile = join(logDir, 'review-log.jsonl')
      const reviews = (existsSync(logFile) ? readFileSync(logFile, 'utf8').split('\n') : []).flatMap((line) => {
        try { const e = JSON.parse(line); return e?.type === 'review' && e.kind === 'review' ? [e] : [] } catch { return [] }
      })
      if (reviews.length === 1) record = reviews[0]
      else error = reviews.length ? `its eval log holds ${reviews.length} review records, not one` : 'the review logged no record (nothing reviewed?)'
    }
  } catch (e) { error = e.message }
  const durationMs = Date.now() - started
  const denied = denials.denied ? { denied: denials.denied } : {}
  const quota = error && !record ? evalQuota(r?.err) : null
  if (quota) { rmSync(dir, { recursive: true, force: true }); return { ...base, outcome: 'errored', error, quota } }
  if (error) return { ...base, outcome: 'errored', error, ...denied, durationMs, kept: dir }
  rmSync(dir, { recursive: true, force: true })
  return {
    ...base, ...scoreEvalCase(c, record, repo), ...denied, durationMs, reviewId: record.id, model: record.model ?? null,
    ...(record.modelUsed && { modelUsed: record.modelUsed }), ...(record.modelVerified === false && { modelVerified: false }),
    ...(record.lenses && { lenses: record.lenses }), effort: record.effort ?? null,
    security: record.security?.status ?? null,
  }
}
function evalTotals(cases) {
  const done = cases.filter((c) => c.outcome !== 'errored'), bugs = done.filter((c) => c.kind === 'bug'), clean = done.filter((c) => c.kind === 'clean')
  const sum = (list, key) => list.reduce((n, c) => n + (c[key] || 0), 0)
  return {
    bugs: bugs.length, caught: bugs.filter((c) => c.outcome === 'caught').length, missed: bugs.filter((c) => c.outcome === 'missed').length,
    clean: clean.length, cleanWithAlarms: clean.filter((c) => c.outcome === 'false-alarm').length, falseAlarms: sum(clean, 'falseAlarms'),
    extra: sum(bugs, 'extra'), unlocated: sum(done, 'unlocated'), errored: cases.length - done.length, durationMs: sum(cases, 'durationMs'),
  }
}
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const evalCaseLine = (c, repeat) => {
  const detail = c.outcome === 'caught' ? ` (${c.severity}, ${c.expects.map((e) => e.by).join(', ')})`
    : c.outcome === 'false-alarm' ? ` (${c.alarms.map((a) => `${a.severity} ${a.file}:${a.line}`).join(', ')})`
    : c.outcome === 'errored' ? `: ${c.error.split('\n').at(-1) || c.error}` : ''
  const counts = [c.extra && `${c.extra} extra`, c.lows && `${c.lows} low`, c.unlocated && `${c.unlocated} unlocated`,
    c.denied && `${c.denied} denied tool call${c.denied === 1 ? '' : 's'}`].filter(Boolean)
  return `  ${c.id} [${c.kind}] ${c.outcome}${detail}${counts.length ? ` · ${counts.join(', ')}` : ''}${repeat > 1 ? ` · run ${c.run}` : ''} · ${(c.durationMs / 1000).toFixed(1)}s`
}
async function runEval() {
  const casesDir = resolve(option('--cases') ?? EVAL_CASES)
  const repeat = Number(option('--repeat') ?? 1)
  if (!Number.isSafeInteger(repeat) || repeat < 1) throw new Error('--repeat must be a whole number of 1 or more')
  const timeoutMs = evalTimeout(option('--timeout'))
  const jobs = Number(option('--jobs') ?? 1)
  if (!Number.isSafeInteger(jobs) || jobs < 1) throw new Error('--jobs must be a whole number of 1 or more (the families run at once)')
  const { cases, skipped } = loadEvalCases(casesDir)
  for (const s of skipped) console.warn(`⚠ skipped ${s.name}: ${s.error}`)
  if (!cases.length) throw new Error(`No valid case in ${casesDir}${skipped.length ? ' (every entry was skipped above)' : ''}`)
  const { families, skipped: missing } = evalFamilies(option('--family'))
  for (const s of missing) console.warn(`⚠ ${s} — skipped`)
  if (!families.length) throw new Error('No family to evaluate can run here')
  const reviews = families.length * cases.length * repeat
  const calls = families.reduce((n, m) => n + m.calls, 0) * cases.length * repeat
  console.log(`▶ eval · ${plural(families.length, 'family', 'families')} (${families.map((m) => m.family).join(', ')}) × ${plural(cases.length, 'case')} × ` +
    `${plural(repeat, 'run')} = ${plural(reviews, 'review')}${calls !== reviews ? ` (${calls} model calls)` : ''} · cases ${casesDir}`)
  for (const m of families.filter((f) => f.team)) console.log(`ℹ ${m.family} runs as the multi-agent team: ${m.calls} model calls per review`)
  console.log('ℹ a finding with missing scores adds one model call to its review; each review times out after ' + evalDuration(timeoutMs))
  if (reviews > EVAL_GUARD && !hasFlag('--yes')) {
    console.error(`✖ That is ${plural(reviews, 'review')}, more than ${EVAL_GUARD}: pass --yes to run them.`)
    process.exitCode = 1
    return
  }
  // Following the hint after a --fresh run would discard what it just saved.
  const resumeHint = `re-run the same command ${hasFlag('--fresh') ? 'without --fresh ' : ''}to resume`
  // The case reviews run detached, in groups of their own: whatever ends this process (a signal, a thrown write
  // error, a normal exit) takes every live group with it, so none keeps spending quota with nobody to save its result.
  const killChildren = () => {
    for (const child of EVAL_CHILDREN) try { process.kill(-child.pid, 'SIGKILL') } catch { /* gone */ }
    for (const child of [...EVAL_AGY_TMPS.keys()]) removeEvalAgyTmp(child)
  }
  process.once('exit', killChildren)
  const stopChildren = () => {
    killChildren()
    console.error(`ℹ the finished reviews are saved: ${resumeHint}`)
    process.exit(130)
  }
  process.once('SIGINT', stopChildren)
  process.once('SIGTERM', stopChildren)
  const runtimeHash = sha256(readFileSync(COPY_PATH)), runId = `${new Date().toISOString().replace(/[:.]/g, '-')}-${randomBytes(3).toString('hex')}`
  const root = mkdtempSync(join(tmpdir(), 'review-eval-'))
  const evalLog = join(dirname(LOG_PATH), 'eval-log.jsonl'), progressDir = join(dirname(LOG_PATH), 'eval-progress')
  mkdirSync(progressDir, { recursive: true })
  const prefix = jobs > 1 ? (m) => `${m.family}: ` : () => ''
  const byFamily = new Map(), stopped = [], progressFiles = []
  const hashes = new Map(cases.map((c) => [c.id, c.hash]))
  // One family's reviews, each saved to its progress file as it finishes. A run with the same family, model, effort,
  // cases folder, repeat, runtime and prompt picks up the saved reviews of cases whose hash still matches (the newest
  // entry per case and run). Once the family's record is logged, the file ends with that record, so a resume reuses it
  // instead of running the family again; the files go only when every family of the invocation has its record.
  const runFamily = async (m) => {
    const promptHash = evalPromptHash(m)
    const key = sha256(JSON.stringify({ family: m.family, model: m.id ?? null, effort: m.effort ?? null, team: !!m.team, casesDir, repeat,
      runtimeHash, promptHash })).slice(0, 16)
    const progress = join(progressDir, `${m.family}-${key}.jsonl`)
    progressFiles.push(progress)
    if (hasFlag('--fresh')) rmSync(progress, { force: true })
    const saved = new Map()
    let logged = null
    for (const line of existsSync(progress) ? readFileSync(progress, 'utf8').split('\n') : []) {
      let r
      try { r = JSON.parse(line) } catch { continue } // a line cut short by a stop
      if (r?.done?.type === 'eval') logged = r.done
      else if (r && r.outcome !== 'errored' && hashes.get(r.id) === r.caseHash && Number.isSafeInteger(r.run) && r.run <= repeat) saved.set(`${r.id}\0${r.run}`, r)
    }
    console.log(`\n▶ ${m.family} (${m.vendor}${m.id ? ` · ${m.id}` : ''}${agyRun(m) ? ' · model unverified' : ''})`)
    if (logged) {
      console.log(`ℹ ${prefix(m)}its record was logged by an earlier run of this command that did not finish; reusing it`)
      byFamily.set(m, logged)
      return
    }
    const total = cases.length * repeat
    if (saved.size) console.log(`ℹ ${prefix(m)}resuming: ${saved.size} of ${total} reviews saved by an earlier run (${progress}); --fresh starts over`)
    const results = []
    try {
      for (const c of cases)
        for (let run = 1; run <= repeat; run++) {
          const done = saved.get(`${c.id}\0${run}`)
          if (done) { results.push(done); continue }
          const result = await evalOne(m, c, run, root, timeoutMs)
          if (result.quota) {
            const kept = results.filter((x) => x.outcome !== 'errored').length
            stopped.push({ m, line: `✖ ${m.family} stopped: its quota is used up; ${result.quota.reset ? `it resets ${result.quota.reset}` : 'it did not say when it resets'}. ` +
              `${kept} of ${total} reviews saved; ${resumeHint}.` })
            console.error(stopped.at(-1).line)
            return
          }
          if (result.outcome !== 'errored') appendFileSync(progress, `${JSON.stringify(result)}\n`)
          results.push(result)
          console.log(evalCaseLine(result, repeat).replace(/^ {2}/, `  ${prefix(m)}`))
        }
    } finally {
      try { if (!readdirSync(join(root, m.family)).length) rmSync(join(root, m.family), { recursive: true }) } catch { /* never made */ }
    }
    const ran = results.find((r) => r.outcome !== 'errored')
    const modelUsed = [...new Set(results.map((r) => r.modelUsed).filter(Boolean))]
    const record = {
      type: 'eval', ts: new Date().toISOString(), runId, family: m.family, vendor: m.vendor, model: ran?.model ?? m.id ?? null,
      effort: ran?.effort ?? m.effort ?? null, ...(modelUsed.length && { modelUsed }),
      ...(results.some((r) => r.modelVerified === false) && { modelVerified: false }), rubricVersion: RUBRIC_VERSION, runtimeHash,
      promptHash, casesDir, caseIds: cases.map((c) => c.id), repeat, timeoutMs, totals: evalTotals(results), cases: results,
    }
    withLogLock(() => appendFileSync(evalLog, `${JSON.stringify(record)}\n`), evalLog)
    appendFileSync(progress, `${JSON.stringify({ done: record })}\n`)
    byFamily.set(m, record)
  }
  const queue = [...families]
  await Promise.all(Array.from({ length: Math.min(jobs, families.length) }, async () => { while (queue.length) await runFamily(queue.shift()) }))
  if (!stopped.length) for (const file of progressFiles) rmSync(file, { force: true })
  const records = families.filter((m) => byFamily.has(m)).map((m) => byFamily.get(m))
  console.log('')
  for (const r of records) {
    const t = r.totals
    console.log(`${r.family} (${r.model} · ${r.effort}${r.modelVerified === false ? ' · model unverified' : ''}) · bugs caught ${t.caught}/${t.bugs} · missed ${t.missed} · false alarms ${t.falseAlarms} ` +
      `(${t.cleanWithAlarms}/${t.clean} clean cases) · extra ${t.extra} · unlocated ${t.unlocated} · errored ${t.errored} · n=${r.repeat} · ${(t.durationMs / 1000).toFixed(1)}s`)
  }
  for (const s of stopped) console.error(s.line)
  if (stopped.length) process.exitCode = 1
  if (readdirSync(root).length) console.log(`ℹ kept for inspection: ${root} (the repos and logs of the reviews that errored)`)
  else rmSync(root, { recursive: true, force: true })
  console.log(`ℹ logged ${plural(records.length, 'record')} to ${evalLog}`)
  console.log(`\n===EVAL_JSON===\n${JSON.stringify(records, null, 2)}`)
}
// watch: "sidebar" (the default) | "pane" | "off". Inside cmux, a top-level run that calls models hands them to
// `acs-agent watch`, which keeps a live sidebar line per call (and, for pane, a pane of their steps). Outside cmux the
// watcher runs --log-only (an acs-agent whose `watch --version` is 2 or later): no cmux at all, only the log that
// `acs-agent tail` follows. The watcher is
// started detached and never waited on; every failure is silent, so output, exit codes and timing do not change.
// Children (slices, eval cases, the security worker) carry REVIEW_WATCH_CHILD=1: the parent's watcher follows them.
function startWatch(kind) {
  try {
    if (process.env.REVIEW_WATCH_CHILD === '1' || EVAL_MODE) return
    if (WATCH === 'off') return
    const workspace = process.env.CMUX_WORKSPACE_ID
    const inCmux = !!process.env.CMUX_SOCKET_PATH && /^(?:workspace:\d+|[a-f\d-]{36})$/i.test(workspace ?? '')
    // An acs-agent from before watch prints its usage into nobody's terminal; ask once instead.
    const probe = spawnSync('acs-agent', ['watch', '--version'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 1000, killSignal: 'SIGKILL' })
    if (probe.error || probe.status !== 0) return
    if (!inCmux && !(Number(/^acs-agent watch (\d+)\s*$/.exec(probe.stdout)?.[1]) >= 2)) return
    const runs = join(homedir(), '.agent-config-studio', 'runs')
    mkdirSync(runs, { recursive: true, mode: 0o700 })
    // The watcher titles each reviewer's tab and line with it; detached or outside Git, the folder names the work.
    const branch = sh('git', ['branch', '--show-current'], { allowFailure: true }) || basename(process.cwd())
    const run = { version: 1, pid: process.pid, kind, ...(INTENT && { intent: INTENT }), ...(SLICE && { slice: SLICE.join(', ') }),
      ...(inCmux && { workspace }), branch, started: new Date().toISOString() }
    writeFileSync(join(runs, `r${process.pid}-${randomBytes(4).toString('hex')}.json`), `${JSON.stringify(run)}\n`, { mode: 0o600, flag: 'wx' })
    const where = inCmux ? ['--workspace', workspace, ...(WATCH === 'pane' ? ['--pane'] : [])] : ['--log-only']
    const child = spawn('acs-agent', ['watch', '--pid', String(process.pid), '--kind', kind, ...where],
      { detached: true, stdio: 'ignore' })
    child.on('error', () => {})
    child.unref()
  } catch { /* watching is optional; the review never depends on it */ }
}
// ── main ─────────────────────────────────────────────────────────────────────
;(async function main() {
  if (hasFlag('--build-judgment')) return printBuildDecision(option('--build-judgment'))
  if (hasFlag('--rubric')) return console.log(`Rubric version: ${RUBRIC_VERSION}\n${RUBRIC}`)
  if (hasFlag('--calibrate')) return calibrate()
  if (hasFlag('--eval')) {
    startWatch('eval')
    return runEval()
  }
  if (hasFlag('--gate')) return pushGate()
  if (hasFlag('--log-grade')) return logGrade(option('--log-grade'))
  if (hasFlag('--recheck-of')) throw new Error('--recheck-of requires --log-grade <verdict.json>')
  if (hasFlag('--close')) return closeReview(option('--close'))
  if (hasFlag('--dispute')) {
    startWatch('dispute')
    return disputeFinding(option('--dispute'), args[flagAt('--dispute') + 2])
  }
  if (hasFlag('--waive')) return waiveFinding(option('--waive'), args[flagAt('--waive') + 2])
  if (hasFlag('--summary')) return printSummary()
  if (hasFlag('--tier-json')) return printTierJson()
  if (hasFlag('--lane-json')) return printLaneJson()
  if (hasFlag('--deferred')) return printDeferred()
  if (hasFlag('--noise-report')) return noiseReport()
  if (hasFlag('--fix-check')) {
    startWatch('fix-check')
    return fixCheck(option('--fix-check'))
  }
  if (hasFlag('--slices')) {
    startWatch('review')
    return runSlices()
  }
  if (hasFlag('--security-worker')) return securityWorker(option('--security-worker'))
  if (hasFlag('--security-only')) {
    startWatch('security')
    return runSecurityOnly()
  }
  if (hasFlag('--security-findings')) return printSecurityFindings()
  if (hasFlag('--open-findings')) return printOpenFindings()
  if (hasFlag('--manifest')) return printManifest(option('--manifest'))
  const { branch, sections, head: reviewedHead, baseSha, files: sliceFileList } = getDiff()
  const buildPath = option('--build-review')
  const build = buildPath && readBuildReview(buildPath, reviewedHead, branch)
  const lane = setLane(branchLane(baseSha, reviewedHead))
  startWatch('review')
  const diff = diffBlock(sections)
  refuseLinkedReviews()
  CONTEXT = reviewContext(branch) + buildReviewContext(build)
  // The branch's open findings reach both reviewers as checks to make; the phase ones are recorded, so a Grade's close
  // can mark them carried to this review. Not on a --code-only run: phase reviews are never closed, so every later
  // phase review would be handed the same findings again.
  const open = EVAL_MODE || hasFlag('--code-only') ? { text: '', ids: [] } : openFindingsNow(branch, SLICE && { paths: SLICE, files: sliceFileList || [] })
  CONTEXT += open.text
  if (!sections.files.length) {
    console.log(`Nothing to review — no diff against ${BASE}.`)
    process.exit(0)
  }
  const stats = diffStats(isEmptyTree(baseSha) ? diffRange(baseSha, reviewedHead) : undefined, SLICE)
  SELECTION = selectReviewer(stats)
  SEL = SELECTION.sel
  const reviewer =
    SEL.vendor === 'claude'
      ? SEL.team
        ? `claude-team(${SEL.id})`
        : `claude-solo(${SEL.id})`
      : `${SEL.vendor}-${SEL.id}-${SEL.effort}${SEL.vendor === 'agy' ? ' (model unverified)' : ''}`
  for (const n of SELECTION.notes) console.log(n)
  console.log(`▶ reviewer · ${SEL.family} (${SEL.vendor} · ${SEL.id} · ${SEL.effort}${SEL.vendor === 'agy' ? ' · model unverified' : ''}) — ${SELECTION.why}`)
  console.log(`▶ review · ${reviewer} · ${branch} vs ${BASE}${SLICE ? ` · paths ${SLICE.join(', ')}` : ''} · single pass (no fix, no loop)\n`)

  // A diff the cap cut looks identical to a fully-reviewed one — say so in the console,
  // the report, and the JSON, not just inside the prompt where only the model sees it.
  const cut = capNote(sections), diffTruncated = !!cut
  if (cut)
    console.warn(
      `⚠ ${cut}.\n` +
        `  The reviewer was told to open files for the rest; findings may under-cover this branch.\n` +
        (SLICE ? '' : sliceHint(stats)),
    )

  VERIFY_RESULT = await runVerify()

  // The security pass, when required, starts now (the diff, context and verify result are known) and runs beside the
  // code reviewer; its findings join this record once both are done.
  // --code-only (the /code-review skill): no security pass, recorded as not asked, so the merge tier still says when a
  // security.run that is on needed one.
  const securityPlan = hasFlag('--code-only') && SECURITY.run !== 'off'
    ? { record: { run: SECURITY.run, status: 'not-asked', reason: 'code-only run' } }
    : beginSecurity({ stats, diff })
  const started = Date.now()
  const scored = await scoredFindings(await review(diff), SEL)
  const raw = scored.findings
  const durationMs = Date.now() - started
  // A finding that can't point at real code is not a finding — list it apart, never drop it.
  const located = []
  const unlocated = []
  for (const f of raw) {
    const finding = locatedFinding(f)
    if (finding.status === 'unverified-quote') unlocated.push(finding)
    else located.push(finding)
  }
  if (unlocated.length)
    console.warn(`⚠ ${unlocated.length} finding(s) quote code that isn't at the cited place — listed under "could not be located"`)
  const ambiguous = located.filter((f) => f[WHERE]?.ambiguous).length
  if (ambiguous) console.warn(`⚠ ${ambiguous} finding(s) quote code found at two paths (a/ or b/ and without); they authorize no file at close`)

  let opinion = { verifier: null }
  if (SECOND_OPINION) {
    const targets = located.filter((f) => !isFiled(f) && !(isLegacy(f) && f.severity === 'low'))
    if (targets.length) opinion = await secondOpinion(diff, targets)
  }
  const disputed = located.filter((f) => f.secondOpinion?.verdict === 'REFUTED').map((f) => ({ ...f, status: 'disputed' }))
  const findings = located.filter((f) => f.secondOpinion?.verdict !== 'REFUTED')

  const security = await finishSecurity(securityPlan)
  const securityLocated = [], securityUnlocated = []
  for (const f of security.raw) {
    const finding = { ...locatedFinding(scoreFinding(f)), source: 'security' }
    if (finding.status === 'unverified-quote') securityUnlocated.push(finding)
    else securityLocated.push(finding)
  }
  if (security.record.status === 'ran') {
    security.record.findings = securityLocated.length
    console.log(`▶ security pass · ${security.record.family}: ${securityLocated.length} finding(s), ${securityUnlocated.length} could not be located`)
  }

  requireClean()
  if (headNow() !== reviewedHead) throw new Error('HEAD changed during review')
  const findingDetails = [...findings, ...disputed, ...unlocated]
  findingDetails.forEach((finding, i) => { finding.id = `f${i + 1}` })
  const securityDetails = [...securityLocated, ...securityUnlocated]
  securityDetails.forEach((finding, i) => { finding.id = `s${i + 1}` })
  findingDetails.push(...securityDetails)
  markPreExisting(findingDetails, baseSha, reviewedHead)
  warnDropped(findingDetails)
  const allFindings = [...findings, ...securityLocated], allUnlocated = [...unlocated, ...securityUnlocated]
  if (security.record.status === 'ran') security.record.manifest = manifestOf(sections, 'security')
  const dir = writeReport(branch, reviewer, { findings: allFindings, unlocated: allUnlocated, disputed }, cut, opinion.verifier, security.record)
  const reviewId = basename(dir)
  appendLog({
    type: 'review',
    kind: 'review',
    rubricVersion: RUBRIC_VERSION,
    rescored: scored.rescored,
    head: reviewedHead,
    branch,
    remote: sh('git', ['remote', 'get-url', 'origin'], { allowFailure: true }) || null,
    copy: COPY_PATH,
    findingDetails,
    ...recordedLocations(findingDetails),
    id: reviewId,
    ts: new Date().toISOString(),
    repo: repoName(),
    base: BASE,
    baseSha,
    repoId: repoIdentity(),
    lane: lane.lane,
    laneReasons: lane.reasons,
    ...(build && { build }),
    ...(SLICE && { paths: SLICE, files: sliceFileList }),
    ...(FOCUS && { focus: FOCUS }),
    ...(open.ids.length && { openFindings: open.ids }),
    manifest: manifestOf(sections, 'code'),
    stats: recordStats(stats),
    plan: PLAN_PATH ?? null,
    intent: INTENT || null,
    family: SEL.family,
    families: [...new Set([...reviewingFamilies(SEL), ...(security.record.status === 'ran' ? [security.record.family] : [])])],
    model: SEL.id,
    ...(SEL.modelUsed && { modelUsed: SEL.modelUsed }),
    ...(SEL.modelVerified === false && { modelVerified: false }),
    effort: SEL.effort,
    vendor: SEL.vendor,
    author: resolvedAuthor(),
    findings: allFindings.length,
    raw: raw.length + security.raw.length,
    unverified: allUnlocated.length,
    disputed: disputed.length,
    ...(SELECTION.classifier && classifierRecord(SELECTION.classifier.command, SELECTION.classifier.answer)),
    ...(SECOND_OPINION && {
      secondOpinion: opinion.verifier
        ? { family: opinion.verifier.family, model: opinion.verifier.id, ...(agyRun(opinion.verifier) && { modelVerified: false }), ...(opinion.error && { error: opinion.error }) }
        : { error: opinion.error || 'no HIGH/MEDIUM findings' },
    }),
    durationMs,
    security: security.record,
    ...(EVAL_MODE && SEL.team && { lenses: SEL.lenses.map(({ key, family, model, modelUsed }) => ({ key, family, model, ...(modelUsed && { modelUsed }) })) }),
    dir,
  })
  const counts = ['high', 'medium', 'low']
    .map((s) => `${allFindings.filter((f) => f.severity === s).length} ${s}`)
    .join(', ')
  console.log(
    `\n✓ Review complete — ${allFindings.length} finding(s) (${counts}); ${disputed.length} disputed, ` +
      `${allUnlocated.length} could not be located. Report: ${dir}/code-review.md`,
  )
  const head = sh('git', ['rev-parse', 'HEAD'])
  console.log(`Review ID: ${reviewId}`)
  console.log('\n===FINDINGS_JSON===')
  console.log(
    JSON.stringify({
      schemaVersion: 1,
      reviewId,
      reviewer,
      family: SEL.family,
      base: BASE,
      branch,
      head,
      ...(SLICE && { paths: SLICE }),
      ...(build && { build }),
      reportPath: `${dir}/code-review.md`,
      diffTruncated,
      verify: VERIFY_RESULT && { cmd: VERIFY_RESULT.cmd, passed: VERIFY_RESULT.passed },
      secondOpinion: opinion.verifier && { family: opinion.verifier.family, model: opinion.verifier.id, ...(agyRun(opinion.verifier) && { modelVerified: false }) },
      findings: allFindings.map(publicFinding),
      disputed: disputed.map(publicFinding),
      unverified: allUnlocated.map(publicFinding),
      security: security.record,
    }, null, 2),
  )
  // Piped (the slice runner reads it), stdout may still be queued: exit only once it has drained.
  await Promise.all([process.stdout, process.stderr].map((stream) => new Promise((done) => stream.write('', done))))
  process.exit(0)
})().catch((e) => die(e.message))
