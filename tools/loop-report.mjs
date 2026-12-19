#!/usr/bin/env node
import { createReadStream, existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { listReports, parseSince } from '../packs/flag/skills/claude/flag/flag.mjs'

const logNames = ['build-log', 'review-log', 'merge-log']

/**
 * Where each source lives: an explicit path wins, then ~/.agent-config-studio/review-log, then
 * ~/.claude/review-log. `home` is read at call time so a caller with its own HOME gets its own logs.
 */
export function loopPaths(paths = {}, home = homedir()) {
  const acs = join(home, '.agent-config-studio')
  const claude = join(home, '.claude')
  const logDir = paths['log-dir'] ?? [join(acs, 'review-log'), join(claude, 'review-log')].find(d => existsSync(d)) ?? claude
  return {
    logDir,
    ...Object.fromEntries(logNames.map(name => [name, paths[name] ?? join(logDir, name + '.jsonl')])),
    'field-reports': paths['field-reports'] ?? join(acs, 'field-reports'),
    projects: paths.projects ?? join(claude, 'projects'),
    changelog: paths.changelog ?? join(acs, 'instructions-changelog.md')
  }
}

/**
 * Valid JSON objects from a .jsonl file, line by line; `meta` counts what was read. With a finite `max` the
 * whole file is still read, but only the newest `max` records are kept and yielded once it ends, so a long log
 * never shows its oldest records in place of recent ones; `meta.capped` says older ones were dropped and
 * `meta.firstTs` is the `ts` of the oldest record kept. The file stream is destroyed however iteration ends.
 */
export async function *records(file, { max = Infinity, meta = {}, onSkip = (f, line) => console.error(`Skipping invalid JSON at ${f}:${line}`) } = {}) {
  meta.present = existsSync(file)
  meta.records ??= 0
  meta.skipped ??= 0
  meta.capped = false
  if (!meta.present) return
  const input = createReadStream(file)
  const lines = createInterface({ input, crlfDelay: Infinity })
  const bounded = Number.isFinite(max)
  const kept = []
  try {
    let line = 0
    for await (const text of lines) {
      line++
      if (!text.trim()) continue
      let record
      try { record = JSON.parse(text) } catch { meta.skipped++; onSkip(file, line); continue }
      if (!record || typeof record !== 'object') continue
      if (!bounded) { meta.records++; yield { record, line }; continue }
      if (max <= 0) { meta.capped = true; continue }
      kept.push({ record, line })
      // Trimmed in batches so a long log costs linear time, not a shift per line.
      if (kept.length >= 2 * max) { kept.splice(0, kept.length - max); meta.capped = true }
    }
  } finally {
    lines.close()
    input.destroy()
  }
  if (!bounded) return
  if (kept.length > max) { kept.splice(0, kept.length - max); meta.capped = true }
  meta.records = kept.length
  meta.firstTs = kept[0]?.record.ts ?? null
  yield * kept
}

/**
 * Field reports for a bounded read: at most `max` files are opened, newest first by the date their names start
 * with, and names dated more than a day before `since` are never opened. `meta.capped` says files in the window
 * were left unread. Each file is checked the way flag.mjs reads one: a plain file holding id, ts and what.
 */
function recentReports(dir, since, max, meta) {
  let names = []
  try { names = readdirSync(dir).filter(n => n.endsWith('.json')) } catch (e) { if (e.code !== 'ENOENT') throw e }
  const floor = new Date(since.getTime() - 86400000).toISOString().slice(0, 10)
  const dated = names.filter(n => !/^\d{4}-\d{2}-\d{2}/.test(n) || n.slice(0, 10) >= floor).sort().reverse()
  meta.capped = dated.length > max
  const out = []
  for (const n of dated.slice(0, Math.max(0, max))) {
    try {
      const file = join(dir, n)
      if (!lstatSync(file).isFile()) continue
      const r = JSON.parse(readFileSync(file, 'utf8'))
      if (!r || typeof r !== 'object' || ['id', 'ts', 'what'].some(k => typeof r[k] !== 'string')) continue
      if (typeof r.cause !== 'string' || !/^[a-z][a-z-]{0,40}$/.test(r.cause)) r.cause = 'unknown'
      if (Date.parse(r.ts) >= since.getTime()) out.push(r)
    } catch {}
  }
  return out
}
function *transcripts(dir) {
  if (!existsSync(dir)) return
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const file = join(dir, entry.name)
    if (entry.isDirectory() && entry.name !== 'subagents') yield *transcripts(file)
    if (entry.isFile() && entry.name.endsWith('.jsonl') && !entry.name.startsWith('agent-')) yield file
  }
}

const correction = /\b(?:never said|didn['’]t say|did i ever say|put it back|re-add|i told you|why did you remove|not what i asked)\b/i
const maxCorrectionLength = 500
// Headless Claude prompts have the same user envelope as typed messages. A quoted
// diff can contain a correction anywhere, so identify the session by its opener.
const machineOpeners = [
  'Review the branch diff below for CODE CORRECTNESS only',
  'SECURITY REVIEW ONLY.',
  'Another reviewer reported the findings below on this branch',
  'Supply scores only for these findings, keyed by their index.',
  'Judge this dispute against the reviewed snapshot ',
  'Fix check: review ',
  'You are the implementer for this task.',
  'You are an outside consultant advising the team running this session.',
  'Read plan.md and context.md in this folder. You are an adversarial reviewer'
]
function machinePrompt(text) {
  const start = text.trimStart()
  return machineOpeners.some(prefix => start.startsWith(prefix)) ||
    /^Read .+\/advisor-brief\.md, then the READ FIRST files it names\./.test(start) ||
    /^You are (?:an?|the) (?:(?:independent|outside|read-only|adversarial) )?(?:investigator|advisor)\b/i.test(start)
}

function ownerText(r) {
  if (r.message?.role !== 'user' || r.isSidechain || r.agentId || r.isMeta || r.isMachineGenerated ||
      r.isMachineSent || r.isApiErrorMessage || r.isVisibleInTranscriptOnly ||
      r.isCompactSummary || r.isSynthetic || r.toolUseResult || r.sourceToolAssistantUUID) return ''
  const body = r.message.content
  if (Array.isArray(body) && body.some(b => b?.type === 'tool_result')) return ''
  const text = typeof body === 'string' ? body : Array.isArray(body)
    ? body.filter(b => b?.type === 'text').map(b => b.text).join(' ') : ''
  if (/^\s*(?:<|\[T3 Code:|\[Request interrupted|This session is being continued|Caveat:)/i.test(text)) return ''
  return text
}

async function scan(dir, inWindow) {
  const result = { count: 0, examples: [], note: `Phrase match only. Skips machine sessions and messages over ${maxCorrectionLength} characters. This undercounts owner corrections.` }
  for (const file of transcripts(dir)) {
    let firstPrompt = true
    for await (const { record, line } of records(file)) {
      if (record.type !== 'user') continue
      const text = ownerText(record)
      if (!text) continue
      if (firstPrompt && machinePrompt(text)) break
      firstPrompt = false
      if (text.length > maxCorrectionLength || !inWindow(record.timestamp)) continue
      const match = correction.exec(text.replace(/\s+/g, ' '))
      if (!match) continue
      result.count++
      // The matched phrase is enough to locate the correction without printing private messages.
      if (result.examples.length < 5) result.examples.push({ file, line, phrase: match[0] })
    }
  }
  return result
}

function checkBack(file, now) {
  if (!existsSync(file)) return []
  const entries = readFileSync(file, 'utf8').split(/^## /m).slice(1)
  const due = []
  for (const entry of entries) {
    const heading = entry.split('\n', 1)[0].trim()
    const [, date, time = '00:00'] = heading.match(/^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}))?/) ?? []
    if (!date || !(Date.parse(date + 'T' + time) < now - 14 * 86400000)) continue
    if (!/^[ \t]*(?:[-*] )?\*\*Result:?\*\*[ \t]*:?[ \t]*[^\s:]/im.test(entry)) due.push(heading)
  }
  return due
}

function countBuild(totals, build) {
  totals.builds++
  if (Number.isFinite(build.durationMs)) totals.buildMs += build.durationMs
  else totals.untimedBuilds++
}

/**
 * Builds, reviews, merges and field reports per branch since `since` (a Date, or a string such as 14d), plus
 * instruction changes past their 14-day check-back. `scanTranscripts: false` never opens a session transcript and
 * returns `scan: null`. A finite `max` keeps each log's newest `max` records and opens at most `max` field reports;
 * `logs` says what each read found, whether the cap dropped older records, and the oldest kept record's `ts`.
 */
export async function loopReport({ since = '14d', now = Date.now(), paths = {}, home = homedir(), scanTranscripts = true, max = Infinity, onSkip } = {}) {
  since = since instanceof Date ? since : parseSince(since, now)
  const inWindow = ts => Date.parse(ts) >= since && Date.parse(ts) <= now
  const where = loopPaths(paths, home)
  const logs = Object.fromEntries(logNames.map(name => [name, {}]))
  const read = name => records(where[name], { max, meta: logs[name], ...(onSkip && { onSkip }) })

  const branches = new Map()
  function row(branch) {
    branch ||= '(unknown)'
    if (!branches.has(branch)) branches.set(branch, {
      branch, builds: 0, buildMs: 0, untimedBuilds: 0, goals: Object.create(null),
      reviews: 0, reviewMs: 0, fixChecks: 0, merge: null, causes: Object.create(null), reasks: 0
    })
    return branches.get(branch)
  }

  const heads = new Map()
  const reviewBranches = new Map()
  function index(head, branch) {
    if (!head || !branch) return
    heads.set(head, heads.has(head) && heads.get(head) !== branch ? null : branch)
  }
  for await (const { record: b } of read('build-log')) {
    index(b.git?.headAfter, b.branch)
    if (!inWindow(b.ts)) continue
    const branch = row(b.branch)
    countBuild(branch, b)
    if (b.goal) {
      const goal = branch.goals[b.goal] ??= { builds: 0, buildMs: 0, untimedBuilds: 0 }
      countBuild(goal, b)
    }
  }
  for await (const { record: r } of read('review-log')) {
    if (r.type === 'close') index(r.closeHead, reviewBranches.get(r.review))
    if (r.type !== 'review' || !['review', 'fix-check', undefined].includes(r.kind)) continue
    if (r.id) reviewBranches.set(r.id, r.branch)
    index(r.head, r.branch)
    if (!inWindow(r.ts)) continue
    const branch = row(r.branch)
    if (r.kind === 'fix-check') branch.fixChecks++
    else branch.reviews++
    if (Number.isFinite(r.durationMs)) branch.reviewMs += r.durationMs
  }
  const latest = new Map()
  for await (const { record: m } of read('merge-log')) {
    if (m.dryRun || m.phase !== 'outcome' || !inWindow(m.ts)) continue
    const branch = row(m.branch || heads.get(m.tip))
    if (Date.parse(m.ts) < latest.get(branch)) continue
    latest.set(branch, Date.parse(m.ts))
    branch.merge = m.action
  }
  logs['field-reports'] = { present: existsSync(where['field-reports']) }
  const reports = Number.isFinite(max) ? recentReports(where['field-reports'], since, max, logs['field-reports']) : listReports({ since }, where['field-reports'])
  logs['field-reports'].records = reports.length
  logs['field-reports'].capped ??= false
  for (const r of reports) {
    if (!inWindow(r.ts)) continue
    const branch = row(r.branch)
    branch.causes[r.cause] = (branch.causes[r.cause] ?? 0) + 1
    if (r.reask === true) branch.reasks++
  }

  const scanned = scanTranscripts ? await scan(where.projects, inWindow) : null
  logs.changelog = { present: existsSync(where.changelog) }
  return { since, branches: [...branches.values()], scan: scanned, checkBack: checkBack(where.changelog, now), logs, paths: where }
}

async function main() {
  const { values: args } = parseArgs({ options: {
    ...Object.fromEntries(['log-dir', ...logNames, 'field-reports', 'projects', 'changelog'].map(key => [key, { type: 'string' }])),
    since: { type: 'string', default: '14d' }, json: { type: 'boolean' }
  } })
  const { since, branches, scan: scanned, checkBack: due } = await loopReport({ since: args.since, paths: args })
  const report = { since: since.toISOString(), branches, scan: scanned, checkBack: due }
  if (args.json) console.log(JSON.stringify(report, null, 2))
  else {
    console.log(`Since ${report.since}`)
    const builds = b => `${b.builds} builds, ${b.buildMs} ms (${b.untimedBuilds} untimed)`
    for (const b of report.branches) {
      console.log(`${b.branch} — ${builds(b)}, ${b.reviews} reviews + ${b.fixChecks} fix checks, ${b.reviewMs} ms total, merge ${b.merge ?? '-'}`)
      for (const [goal, g] of Object.entries(b.goals)) console.log(`  ${goal} — ${builds(g)}`)
      console.log(`  Field reports ${JSON.stringify(b.causes)}, ${b.reasks} re-asks`)
    }
    console.log(`Transcript re-asks: ${report.scan.count}. ${report.scan.note}`)
    for (const e of report.scan.examples) console.log(`  ${e.file}:${e.line} — ${e.phrase}`)
    console.log(`Instruction changes over 14 days old without a result: ${report.checkBack.length}`)
    for (const heading of report.checkBack) console.log('  ' + heading)
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) await main()
