#!/usr/bin/env node
import { createReadStream, existsSync, readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { parseArgs } from 'node:util'
import { listReports, parseSince } from '../packs/flag/skills/claude/flag/flag.mjs'

const acs = join(homedir(), '.agent-config-studio')
const claude = join(homedir(), '.claude')
const paths = ['log-dir', 'build-log', 'review-log', 'merge-log', 'field-reports', 'projects', 'changelog']
const { values: args } = parseArgs({ options: {
  ...Object.fromEntries(paths.map(key => [key, { type: 'string' }])),
  since: { type: 'string', default: '14d' }, json: { type: 'boolean' }
} })
const now = Date.now()
const since = parseSince(args.since, now)
const inWindow = ts => Date.parse(ts) >= since && Date.parse(ts) <= now
const logDir = args['log-dir'] ?? [join(acs, 'review-log'), join(claude, 'review-log')].find(d => existsSync(d)) ?? claude
const log = name => args[name] ?? join(logDir, name + '.jsonl')

async function *records(file) {
  if (!existsSync(file)) return
  const lines = createInterface({ input: createReadStream(file), crlfDelay: Infinity })
  let line = 0
  for await (const text of lines) {
    line++
    if (!text.trim()) continue
    try {
      const record = JSON.parse(text)
      if (record && typeof record === 'object') yield { record, line }
    } catch { console.error(`Skipping invalid JSON at ${file}:${line}`) }
  }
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

async function scan(dir) {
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

function checkBack(file) {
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
for await (const { record: b } of records(log('build-log'))) {
  index(b.git?.headAfter, b.branch)
  if (!inWindow(b.ts)) continue
  const branch = row(b.branch)
  countBuild(branch, b)
  if (b.goal) {
    const goal = branch.goals[b.goal] ??= { builds: 0, buildMs: 0, untimedBuilds: 0 }
    countBuild(goal, b)
  }
}
for await (const { record: r } of records(log('review-log'))) {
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
for await (const { record: m } of records(log('merge-log'))) {
  if (m.dryRun || m.phase !== 'outcome' || !inWindow(m.ts)) continue
  const branch = row(m.branch || heads.get(m.tip))
  if (Date.parse(m.ts) < latest.get(branch)) continue
  latest.set(branch, Date.parse(m.ts))
  branch.merge = m.action
}
for (const r of listReports({ since }, args['field-reports'] ?? join(acs, 'field-reports'))) {
  if (!inWindow(r.ts)) continue
  const branch = row(r.branch)
  branch.causes[r.cause] = (branch.causes[r.cause] ?? 0) + 1
  if (r.reask === true) branch.reasks++
}

const report = {
  since: since.toISOString(), branches: [...branches.values()],
  scan: await scan(args.projects ?? join(claude, 'projects')),
  checkBack: checkBack(args.changelog ?? join(acs, 'instructions-changelog.md'))
}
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
