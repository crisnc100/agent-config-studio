#!/usr/bin/env node
/**
 * flag.mjs — write and list workflow field reports.
 *
 * When an agent hits a problem with its own workflow (a skill that says the wrong thing, a rule
 * misread, a gate that asks the user to do something by hand), the /flag skill files a report here
 * so a later session can group the reports and fix the rules with evidence instead of memory.
 *
 * USAGE
 *   node flag.mjs write < report.json        # one report from JSON on stdin; prints its id and path
 *   node flag.mjs find --transcript <path|auto> --text <s> [--harness claude|codex]
 *   node flag.mjs list [--since 2026-11-01|7d|24h] [--project <name|path>] [--json]
 *   node flag.mjs review [--project <name|path>] [--json]
 *   node flag.mjs show <id> [--refs-only]
 *
 * The input is JSON, never argv, so nothing in it sits in a process list or shell history:
 *   { "what", "cause", "reask", "severity": "low|medium|high", "expected", "rulesInForce": [], "toolCalls": [],
 *     "agentTake", "harness", "model", "transcript": "<path>|auto",
 *     "excerpts": { "lines": ["120-140"], "toolIds": ["toolu_…", "call_…"] } }
 * Excerpts are stored as references, never as text: the transcript's real path, the line numbers (a tool id
 * brings the lines of its call and its result), the tool ids and each line's sha256, plus a line's `mask` (offsets
 * and kind, never text) where a secret learned only from elsewhere sits in it. `show` reads those lines from the
 * transcript when it runs, masked and redacted, and says when a line changed or the transcript is gone.
 *
 * Every string the agent writes is redacted before anything is written (redact() below). Reports land in
 * ~/.agent-config-studio/field-reports/<date>-<slug>-<rand>.json, 0600, in a 0700 folder.
 * The only files read are the reports and the one transcript named; never a credential file.
 *
 * Exit: 0 done · 1 bad input or not found · 3 the sandbox refused the write (rerun with permission)
 */
import { spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { chmodSync, closeSync, existsSync, lstatSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HOME = process.env.HOME || ''
const REPORTS = join(HOME, '.agent-config-studio', 'field-reports')
const SEVERITIES = ['low', 'medium', 'high']
const HARNESSES = ['claude', 'codex', 'grok', 'agy', 'cursor']
const CAUSES = ['rule-gap', 'rule-conflict', 'agent-ignored-rule', 'tool-bug', 'dropped-intent', 'added-intent']
const INPUT_KEYS = ['what', 'severity', 'cause', 'reask', 'expected', 'rulesInForce', 'toolCalls', 'agentTake', 'harness', 'model', 'transcript', 'excerpts']
const MAX_STRING = 20000
const MAX_SCAN = 1 << 20
const SCAN_PER_CHAR = 32
const MAX_EXCERPT = 200
const CREDENTIAL_FILE = /^(?:\.credentials\.json|auth\.json|credentials(?:\.json)?)$|keychain/i

class Refusal extends Error {}
const refuse = (msg) => { throw new Refusal(msg) }

/* ── redaction ───────────────────────────────────────────────────────── */

const SECRET_NAME = /key|token|secret|passw(?:or)?d/i
// Names whose value is a secret even when it reads as a number or a boolean ("PASSWORD=123456").
const ALWAYS_SECRET = /secret|passw(?:or)?d/i
const mark = (kind) => `[REDACTED:${kind}]`
const NOT_ALNUM = '(?<![A-Za-z0-9])'
const TOKENS = [
  ['anthropic-key', new RegExp(`${NOT_ALNUM}sk-ant-[A-Za-z0-9_-]{10,}`, 'g')],
  ['openai-key', new RegExp(`${NOT_ALNUM}sk-[A-Za-z0-9_-]{16,}`, 'g')],
  ['github-token', new RegExp(`${NOT_ALNUM}(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})`, 'g')],
  ['slack-token', new RegExp(`${NOT_ALNUM}xox[a-z]-[A-Za-z0-9-]{10,}`, 'g')],
  ['aws-key', new RegExp(`${NOT_ALNUM}(?:AKIA|ASIA)[0-9A-Z]{16}(?![A-Za-z0-9])`, 'g')],
  ['render-key', new RegExp(`${NOT_ALNUM}rnd_[A-Za-z0-9]{16,}`, 'g')],
  ['google-key', new RegExp(`${NOT_ALNUM}AIza[0-9A-Za-z_-]{30,}`, 'g')],
  ['gitlab-token', new RegExp(`${NOT_ALNUM}glpat-[A-Za-z0-9_-]{20,}`, 'g')],
  ['npm-token', new RegExp(`${NOT_ALNUM}npm_[A-Za-z0-9]{30,}`, 'g')],
]
// A whole run of name characters holding a secret word, taken at once (a lookahead and its backreference act as an
// atomic group), so a long run is never retried from each position or each word inside it (quadratic).
const NAME = String.raw`(?=[A-Za-z0-9_.-]*?(?:key|token|secret|passw(?:or)?d))(?=(?<run>[A-Za-z0-9_.-]+))\k<run>`
// A value: quoted with escaped quotes (\"v\", as inside JSON-encoded text), "v", 'v', or bare.
const VALUE = String.raw`(?:(?<eq>\\+)"(?<ev>(?:(?!\k<eq>").)*)\k<eq>"|"(?<dq>(?:[^"\\]|\\.)*)"|'(?<sq>[^']*)'|(?<bare>(?:\\.|[^\s"'\x60,;&|(){}[\]<>\\])+))`
// NAME=value, "name": "value", \"name\": \"value\", name: value — the name holding key, token, secret or password.
const ASSIGNED = new RegExp(String.raw`(?<q>\\*["']?)(?<![A-Za-z0-9_.-])(?<name>${NAME})\k<q>(?<sp1>\s*)(?<sep>[=:])(?<sp2>\s*)${VALUE}`, 'gi')
// --api-key value, -token value (the = form is ASSIGNED's).
const FLAG = new RegExp(String.raw`(?<lead>\s|^)(?<name>--?${NAME})(?<sp1>\s+)${VALUE}`, 'gi')

const marked = (v) => v === '' || v.startsWith('[REDACTED')
const looksPlain = (v) => /^-?\d+(?:\.\d+)?$/.test(v) || /^(?:true|false|null|undefined|none)$/i.test(v)
// A count or a flag (max_tokens=4096) stays; under a secret or password name nothing does.
const harmless = (name, v) => marked(v) || (!ALWAYS_SECRET.test(name) && looksPlain(v))

// After a ':' the text may be prose ("token: the agent…"), so a value redacts only when it looks like one.
function secretAfterColon(name, value, quoted) {
  return (/^[A-Z0-9_.-]+$/.test(name) && /[A-Z]/.test(name)) || quoted || /\d/.test(value) || value.length >= 8
}

// Basic credentials are base64 of user:password; the header name may be in another field.
function basicCredential(b64) {
  let text
  try { text = Buffer.from(b64, 'base64').toString('utf8') } catch { return false }
  return text.includes(':') && /^[\x20-\x7e]+$/.test(text)
}

class Unscannable extends Error {}

// The end (exclusive) of the bracket opened at `at`, skipping JSON strings; -1 when it never closes. At level 1
// the text is JSON-encoded once more (inside a JSON string): a quote is \" and an escape inside a string is \\.
// `budget` bounds the work over one string (many brackets that never close would make it quadratic).
function closing(s, at, level, budget) {
  const stack = []
  let inString = false
  for (let i = at; i < s.length; i++) {
    if (--budget.left < 0) throw new Unscannable()
    const c = s[i]
    if (level === 0) {
      if (inString) { if (c === '\\') i++; else if (c === '"') inString = false; continue }
      if (c === '"') { inString = true; continue }
    } else {
      if (c === '\\' && s[i + 1] === '"') { inString = !inString; i++; continue }
      // An escape at level 1 is \\ and then one level-1 character (itself \x or a plain one); outside a string, \n and the like.
      if (c === '\\') { i += inString && s[i + 1] === '\\' ? (s[i + 2] === '\\' ? 3 : 2) : 1; continue }
      if (inString) continue
    }
    if (c === '{' || c === '[') stack.push(c === '{' ? '}' : ']')
    else if (c === '}' || c === ']') { if (stack.pop() !== c) return -1; if (!stack.length) return i + 1 }
  }
  return -1
}

/**
 * A strict JSON parse of `src` that keeps where each string sits: { type, start, end, value, members | items }.
 * Numbers and literals are only stepped over, so nothing but a replaced string ever changes in the source.
 * Throws when `src` is not exactly one JSON object or array.
 */
const STRING_AT = /"(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"/y
const SCALAR_AT = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null/y
function parseSpans(src) {
  let i = 0
  const ws = () => { while (i < src.length && ' \t\n\r'.includes(src[i])) i++ }
  const fail = () => { throw new SyntaxError(`not JSON at ${i}`) }
  const at = (re) => { re.lastIndex = i; return re.exec(src) }
  function str() {
    const m = at(STRING_AT)
    if (!m) fail()
    const node = { type: 'string', start: i, end: i + m[0].length, value: JSON.parse(m[0]) }
    i = node.end
    return node
  }
  function value() {
    ws()
    const c = src[i]
    if (c === '"') return str()
    if (c === '{') {
      i++; ws()
      const members = []
      if (src[i] === '}') { i++; return { type: 'object', members } }
      for (;;) {
        ws(); if (src[i] !== '"') fail()
        const key = str(); ws(); if (src[i++] !== ':') fail()
        members.push([key, value()]); ws()
        if (src[i] === ',') { i++; continue }
        if (src[i++] === '}') return { type: 'object', members }
        fail()
      }
    }
    if (c === '[') {
      i++; ws()
      const items = []
      if (src[i] === ']') { i++; return { type: 'array', items } }
      for (;;) {
        items.push(value()); ws()
        if (src[i] === ',') { i++; continue }
        if (src[i++] === ']') return { type: 'array', items }
        fail()
      }
    }
    const m = at(SCALAR_AT)
    if (!m) fail()
    i += m[0].length
    return { type: 'scalar' }
  }
  const root = value(); ws()
  if (i !== src.length || root.type === 'string' || root.type === 'scalar') fail()
  return root
}

/**
 * One redaction run. Two passes: find — every secret the patterns, the secret-named keys (through every
 * container below them) and any JSON embedded anywhere in a string (walked, its redacted form put back) turn
 * up, each replaced where found and its literal remembered; then scrub — every remaining occurrence of a remembered literal, raw or JSON-escaped, anywhere
 * in the value. A secret seen once in a structured place is therefore gone from the free text too.
 */
function redactor() {
  const found = new Map()
  // Only a literal that cannot be an ordinary word is scrubbed everywhere; a short or plain one is redacted where found.
  const note = (literal, kind) => {
    if (literal && !marked(literal) && literal.length >= 6 && (/[^A-Za-z]/.test(literal) || literal.length >= 12)) found.set(literal, kind)
  }
  const sub = (kind) => (all) => { note(all, kind); return mark(kind) }

  // JSON anywhere inside a string (a tool result, Codex's function arguments, "config: {…}"), also JSON-encoded
  // once more: each piece is redacted like any value, and only its changed strings are rewritten in place.
  function embedded(s) {
    if (!/[[{]/.test(s)) return s
    const budget = { left: SCAN_PER_CHAR * s.length + 100000 }
    let out = '', from = 0
    for (let i = 0; i < s.length; i++) {
      if (s[i] !== '{' && s[i] !== '[') continue
      const level = /^[{[]\s*\\"/.test(s.slice(i, i + 64)) ? 1 : 0
      const end = closing(s, i, level, budget)
      if (end < 0) continue
      const clean = jsonPiece(s.slice(i, end), level)
      if (clean === null) continue
      out += s.slice(from, i) + clean
      from = end
      i = end - 1
    }
    return out + s.slice(from)
  }

  // A piece that is JSON (level 0) or JSON-encoded JSON (level 1), redacted; null when it is not JSON.
  function jsonPiece(piece, level) {
    let src = piece
    if (level === 1) { try { src = JSON.parse(`"${piece}"`) } catch { return null } }
    let root
    try { root = parseSpans(src) } catch { return null }
    const edits = []
    const visit = (node, secret) => {
      if (node.type === 'string') {
        const v = node.value
        const red = secret ? (marked(v) ? v : (note(v, 'named-secret'), mark('named-secret'))) : text(v)
        if (red !== v) edits.push([node.start, node.end, JSON.stringify(red)])
      } else if (node.type === 'object') for (const [k, v] of node.members) visit(v, secret || SECRET_NAME.test(k.value))
      else if (node.type === 'array') for (const v of node.items) visit(v, secret)
    }
    visit(root, false)
    if (!edits.length) return piece
    let out = src
    for (const [start, end, repl] of edits.sort((x, y) => y[0] - x[0])) out = out.slice(0, start) + repl + out.slice(end)
    return level === 1 ? JSON.stringify(out).slice(1, -1) : out
  }

  function text(s) {
    // Too long to scan for structure: kept out whole rather than let a secret through unread.
    if (s.length > MAX_SCAN) return mark('oversize')
    let out
    try { out = embedded(s) } catch (e) { if (e instanceof Unscannable) return mark('unscannable'); throw e }
    out = out
      .replace(/-----BEGIN ((?:[A-Z0-9]+ )*)PRIVATE KEY-----[\s\S]*?(?:-----END \1PRIVATE KEY-----|$)/g, sub('private-key'))
      .replace(/(?<![A-Za-z0-9_-])eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, sub('jwt'))
      .replace(/\b(Bearer)(\s+)([A-Za-z0-9._~+/=-]{8,})/gi, (_, w, sp, v) => { note(v, 'bearer'); return `${w}${sp}${mark('bearer')}` })
      .replace(/\b(Basic)(\s+)([A-Za-z0-9+/]{8,}={0,2})(?![A-Za-z0-9+/=])/gi, (all, w, sp, v, at, whole) => {
        if (!basicCredential(v) && !/authorization["']?\s*[:=]?\s*["']?$/i.test(whole.slice(Math.max(0, at - 24), at))) return all
        note(v, 'basic-auth')
        return `${w}${sp}${mark('basic-auth')}`
      })
    for (const [kind, re] of TOKENS) out = out.replace(re, sub(kind))
    out = out.replace(/\b([a-z][a-z0-9+.-]*:\/\/[^\s:/@]+:)([^\s@/]+)@/gi, (_, head, v) => { note(v, 'url-password'); return `${head}${mark('url-password')}@` })
    const valueOf = (g) => g.ev ?? g.dq ?? g.sq ?? g.bare ?? ''
    const quoteAround = (g, v) => (g.eq !== undefined ? `${g.eq}"${v}${g.eq}"` : g.dq !== undefined ? `"${v}"` : g.sq !== undefined ? `'${v}'` : v)
    out = out.replace(ASSIGNED, (...m) => {
      const g = m.at(-1), all = m[0], value = valueOf(g)
      if (harmless(g.name, value)) return all
      if (g.sep === ':' && !secretAfterColon(g.name, value, g.bare === undefined)) return all
      note(value, 'named-secret')
      return `${g.q}${g.name}${g.q}${g.sp1}${g.sep}${g.sp2}${quoteAround(g, mark('named-secret'))}`
    })
    out = out.replace(FLAG, (...m) => {
      const g = m.at(-1), all = m[0], value = valueOf(g)
      if (harmless(g.name, value) || value.startsWith('-')) return all
      note(value, 'named-secret')
      return `${g.lead}${g.name}${g.sp1}${quoteAround(g, mark('named-secret'))}`
    })
    return out
  }

  // `secret`: a key above this value is named like a secret, so every string under it is one.
  function walk(value, secret) {
    if (typeof value === 'string') {
      if (secret && !marked(value)) { note(value, 'named-secret'); return mark('named-secret') }
      return text(value)
    }
    if (Array.isArray(value)) return value.map((v) => walk(v, secret))
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, walk(v, secret || SECRET_NAME.test(k))]))
    return value
  }

  function scrub(value, literals) {
    if (typeof value === 'string') {
      let out = value
      for (const [lit, kind] of literals) if (out.includes(lit)) out = out.split(lit).join(mark(kind))
      return out
    }
    if (Array.isArray(value)) return value.map((v) => scrub(v, literals))
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, scrub(v, literals)]))
    return value
  }

  return (value) => {
    const out = walk(value, false)
    // Each literal also in its JSON-escaped forms (once and twice), longest first so no secret is left half-cut.
    const literals = new Map()
    for (const [lit, kind] of found) {
      const once = JSON.stringify(lit).slice(1, -1), twice = JSON.stringify(once).slice(1, -1)
      for (const form of [lit, once, twice]) literals.set(form, kind)
    }
    const sorted = [...literals].sort((a, b) => b[0].length - a[0].length)
    return { out: scrub(out, sorted), literals: sorted }
  }
}

/** One redaction run: { out, literals }, the literals being every secret it remembered, in each form, with its kind. */
const redactRun = (value) => redactor()(value)

/** One string with every secret it holds replaced by [REDACTED:<kind>]. */
export const redactText = (s) => redactRun(s).out

/** Any JSON value, redacted: every string, and every string under a key named like a secret, whole. */
export const redact = (value) => redactRun(value).out

/** Strings over MAX_STRING cut, with the cut said. Runs after redact(), so a cut never splits a secret open. */
function truncate(value) {
  if (typeof value === 'string') return value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}[TRUNCATED ${value.length - MAX_STRING} chars]` : value
  if (Array.isArray(value)) return value.map(truncate)
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, truncate(v)]))
  return value
}

/* ── transcripts ─────────────────────────────────────────────────────── */

const claudeHome = () => join(HOME, '.claude')
const codexHome = () => (process.env.CODEX_HOME ? resolve(process.env.CODEX_HOME) : join(HOME, '.codex'))

function detectHarness() {
  if (process.env.CLAUDECODE === '1') return 'claude'
  if (process.env.CODEX_THREAD_ID) return 'codex'
  return null
}

function walkJsonl(dir, out = []) {
  let entries
  try { entries = readdirSync(dir, { withFileTypes: true }) } catch { return out }
  for (const e of entries) {
    const p = join(dir, e.name)
    if (e.isDirectory()) walkJsonl(p, out)
    else if (e.isFile() && e.name.endsWith('.jsonl')) out.push(p)
  }
  return out
}

function firstLine(file) {
  const fd = openSync(file, 'r')
  try {
    const buf = Buffer.alloc(1 << 20)
    const n = readSync(fd, buf, 0, buf.length, 0)
    const text = buf.subarray(0, n).toString('utf8')
    const at = text.indexOf('\n')
    return at < 0 ? text : text.slice(0, at)
  } finally { closeSync(fd) }
}

/** This session's transcript: { path, how } or { path: null, how: null }. */
function autoTranscript(harness) {
  if (harness === 'claude' && process.env.CLAUDE_CODE_SESSION_ID) {
    const id = process.env.CLAUDE_CODE_SESSION_ID
    let dirs = []
    try { dirs = readdirSync(join(claudeHome(), 'projects')) } catch {}
    for (const d of dirs) {
      const p = join(claudeHome(), 'projects', d, `${id}.jsonl`)
      if (existsSync(p)) return { path: p, how: 'session-id' }
    }
  }
  if (harness === 'codex') {
    const files = walkJsonl(join(codexHome(), 'sessions')).filter((f) => basename(f).startsWith('rollout-'))
    const id = process.env.CODEX_THREAD_ID
    if (id) {
      const hit = files.find((f) => basename(f).endsWith(`-${id}.jsonl`))
      if (hit) return { path: hit, how: 'session-id' }
    }
    const cwd = process.cwd()
    const newest = files.map((f) => ({ f, t: statSync(f).mtimeMs })).sort((a, b) => b.t - a.t).slice(0, 50)
    for (const { f } of newest) {
      try {
        const meta = JSON.parse(firstLine(f))
        if (meta.type === 'session_meta' && meta.payload?.cwd === cwd) return { path: f, how: 'newest-in-cwd' }
      } catch {}
    }
  }
  return { path: null, how: null }
}

// The real path of a transcript that may be read: a .jsonl file, never a credential file under any name.
function transcriptPath(p) {
  let real
  try { real = realpathSync(p) } catch { refuse(`transcript ${p} does not exist`) }
  if (!real.endsWith('.jsonl') || CREDENTIAL_FILE.test(basename(real)) || CREDENTIAL_FILE.test(basename(p))) refuse(`transcript ${p} is not a session .jsonl file; only a session transcript is read`)
  return real
}

function resolveTranscript(given, harness) {
  if (!given) return { path: null, how: null }
  const t = given === 'auto' ? autoTranscript(harness) : { path: resolve(given), how: 'given' }
  if (!t.path) return t
  return { path: transcriptPath(t.path), how: t.how }
}

function readTranscript(file) {
  const lines = readFileSync(file, 'utf8').split('\n')
  if (lines.at(-1) === '') lines.pop()
  return lines.map((text, i) => {
    let entry = null
    try { entry = text.trim() ? JSON.parse(text) : null } catch {}
    return { line: i + 1, text, entry }
  })
}

/** The tool ids a transcript line carries: Claude tool_use / tool_result, Codex call_id. */
function toolIdsOf(entry) {
  const ids = []
  const content = entry?.message?.content
  if (Array.isArray(content)) for (const c of content) {
    if (c?.type === 'tool_use' && c.id) ids.push(c.id)
    if (c?.type === 'tool_result' && c.tool_use_id) ids.push(c.tool_use_id)
  }
  if (entry?.payload?.call_id) ids.push(entry.payload.call_id)
  return ids
}

function toolNameOf(entry) {
  const use = Array.isArray(entry?.message?.content) && entry.message.content.find((c) => c?.type === 'tool_use')
  if (use) return use.name
  const p = entry?.payload
  if (p && /(?:^|_)call$/.test(p.type || '')) return p.name || null
  return null
}

function modelOf(lines) {
  let model = null
  for (const { entry } of lines) {
    const m = entry?.message?.role === 'assistant' ? entry.message.model
      : entry?.type === 'turn_context' ? entry.payload?.model || entry.payload?.collaboration_mode?.model
      : entry?.type === 'world_state' ? entry.payload?.state?.collaboration_mode?.model : null
    if (typeof m === 'string' && m && !m.startsWith('<')) model = m
  }
  return model
}

function parseRanges(list, max) {
  const out = new Set()
  for (const raw of list) {
    const m = /^\s*(\d+)\s*(?:-\s*(\d+))?\s*$/.exec(String(raw))
    if (!m) refuse(`excerpts.lines: "${raw}" is not a line or a range like 120-140`)
    const a = Number(m[1]), b = Number(m[2] ?? m[1])
    if (a < 1 || b < a) refuse(`excerpts.lines: "${raw}" is not a valid range`)
    if (b > max) refuse(`excerpts.lines: "${raw}" is past the end of the transcript (${max} lines)`)
    for (let i = a; i <= b; i++) out.add(i)
  }
  return out
}

const entryOf = (l) => l.entry ?? l.text
const agentFields = (r) => ({ what: r.what, expected: r.expected, rulesInForce: r.rulesInForce, toolCalls: r.toolCalls, agentTake: r.agentTake })

/** Line numbers: `nums`, plus the call and result lines of every tool named in `toolIds` or carried by those lines. */
function contextOf(lines, nums, toolIds = []) {
  const ids = new Set(toolIds)
  for (const n of nums) for (const id of toolIdsOf(lines[n - 1]?.entry)) ids.add(id)
  const out = new Set(nums.filter((n) => lines[n - 1]))
  if (ids.size) for (const l of lines) if (toolIdsOf(l.entry).some((id) => ids.has(id))) out.add(l.line)
  return [...out].sort((a, b) => a - b)
}

/** Where each literal sits in `text`: [start, end, kind], overlaps merged. */
function spansOf(text, literals) {
  const spans = []
  for (const [lit, kind] of literals) for (let i = text.indexOf(lit); i >= 0; i = text.indexOf(lit, i + 1)) spans.push([i, i + lit.length, kind])
  const merged = []
  for (const sp of spans.sort((a, b) => a[0] - b[0] || b[1] - a[1])) {
    const last = merged.at(-1)
    if (last && sp[0] <= last[1]) last[1] = Math.max(last[1], sp[1]); else merged.push(sp)
  }
  return merged
}

function applyMask(text, mask) {
  let out = text
  for (const [start, end, kind] of [...mask].sort((a, b) => b[0] - a[0])) out = out.slice(0, start) + mark(/^[a-z-]+$/.test(kind) ? kind : 'masked') + out.slice(end)
  return out
}

const sha256 = (text) => createHash('sha256').update(text, 'utf8').digest('hex')

/** A reference to transcript lines: where they are and what they hashed to, never their text. */
function excerptRef(path, lines, { lines: ranges = [], toolIds = [] } = {}) {
  if (!Array.isArray(ranges) || !Array.isArray(toolIds)) refuse('excerpts.lines and excerpts.toolIds must be lists')
  const want = parseRanges(ranges, lines.length)
  for (const id of toolIds) {
    const hits = lines.filter((l) => toolIdsOf(l.entry).includes(id))
    if (!hits.length) refuse(`excerpts.toolIds: ${id} is not in the transcript`)
    for (const h of hits) want.add(h.line)
  }
  if (want.size > MAX_EXCERPT) refuse(`the excerpts come to ${want.size} lines; keep it to ${MAX_EXCERPT} — narrow the ranges`)
  return { transcript: path, toolIds: [...toolIds], lines: [...want].sort((a, b) => a - b).map((n) => ({ line: n, sha256: sha256(lines[n - 1].text) })) }
}

/* ── the report ──────────────────────────────────────────────────────── */

function git(args) {
  const r = spawnSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  return r.status === 0 ? r.stdout.trim() : ''
}

function project() {
  const root = git(['rev-parse', '--show-toplevel']) || process.cwd()
  return { path: root, name: basename(root) }
}

const pad = (n) => String(n).padStart(2, '0')
const localDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

function slugOf(what) {
  const words = what.toLowerCase().replace(/\[redacted:[a-z-]+\]/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim().split(/\s+/).filter(Boolean)
  return words.slice(0, 6).join('-').slice(0, 40).replace(/-+$/, '') || 'report'
}

const asList = (v) => (v === undefined || v === null ? [] : Array.isArray(v) ? v : [v])
const optText = (v, name) => {
  if (v === undefined || v === null) return null
  if (typeof v !== 'string') refuse(`${name} must be text`)
  return v
}

/** The report for `input`, redacted, not yet written. */
export function buildReport(input, now = new Date()) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) refuse('the input must be one JSON object')
  const unknown = Object.keys(input).filter((k) => !INPUT_KEYS.includes(k))
  if (unknown.length) refuse(`unknown field${unknown.length > 1 ? 's' : ''}: ${unknown.join(', ')} (fields: ${INPUT_KEYS.join(', ')})`)
  if (typeof input.what !== 'string' || !input.what.trim()) refuse('what is required: what happened')
  if (!SEVERITIES.includes(input.severity)) refuse(`severity must be one of ${SEVERITIES.join(', ')}`)
  const harness = input.harness ?? detectHarness()
  if (!HARNESSES.includes(harness)) refuse(`harness must be one of ${HARNESSES.join(', ')}`)
  if (!CAUSES.includes(input.cause)) refuse(`cause must be one of ${CAUSES.join(', ')}`)
  if (typeof input.reask !== 'boolean') refuse('reask must be a boolean')
  const transcript = resolveTranscript(optText(input.transcript, 'transcript'), harness)
  const lines = transcript.path ? readTranscript(transcript.path) : null
  if (input.excerpts !== undefined && !lines) refuse('excerpts need a transcript (a path, or "auto")')
  const quoted = asList(input.toolCalls).map((c) => (typeof c === 'string' ? { source: 'agent', quote: c } : { source: 'agent', ...c }))
  const report = {
    id: null,
    ts: now.toISOString(),
    project: project(),
    branch: git(['branch', '--show-current']) || null,
    harness,
    model: optText(input.model, 'model') || (lines && modelOf(lines)) || null,
    severity: input.severity,
    cause: input.cause,
    reask: input.reask,
    what: input.what,
    expected: optText(input.expected, 'expected'),
    rulesInForce: asList(input.rulesInForce),
    toolCalls: quoted,
    agentTake: optText(input.agentTake, 'agentTake'),
    transcript: transcript.path,
    transcriptHow: !transcript.path && !['claude', 'codex'].includes(harness)
      ? 'Transcript optional for this harness (no automatic path)' : transcript.how,
  }
  const ref = input.excerpts !== undefined ? excerptRef(transcript.path, lines, input.excerpts) : null
  // The referenced lines and their tools' calls and results go through the redactor only so a secret found there is
  // scrubbed from the agent's own text too; they are dropped before anything is written.
  const context = ref ? contextOf(lines, ref.lines.map((l) => l.line), ref.toolIds).map((n) => entryOf(lines[n - 1])) : []
  const { out, literals } = redactRun({ report, context })
  const clean = truncate(out.report)
  clean.id = `${localDate(now)}-${slugOf(clean.what)}-${randomBytes(3).toString('hex')}`
  // Added after redaction: a path, ids and hashes, exact so `show` can find and check the lines.
  if (ref) {
    // A secret learned here (the agent's fields, the context) that the referenced lines alone would not give show:
    // where it sits in each line is kept, offsets and kind only, so show masks it before redacting.
    const own = new Set(redactRun(ref.lines.map(({ line }) => entryOf(lines[line - 1]))).literals.map(([lit]) => lit))
    const extra = literals.filter(([lit]) => !own.has(lit))
    for (const l of ref.lines) {
      const mask = spansOf(lines[l.line - 1].text, extra)
      if (mask.length) l.mask = mask
    }
    clean.excerpts = ref
  }
  return clean
}

export function writeReport(report, dir = REPORTS) {
  try {
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    chmodSync(dir, 0o700)
    const file = join(dir, `${report.id}.json`)
    writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600, flag: 'wx' })
    chmodSync(file, 0o600)
    return file
  } catch (e) {
    if (['EPERM', 'EACCES', 'EROFS'].includes(e.code)) {
      const err = new Refusal(`the sandbox refused writing ${dir} (${e.code}) — rerun this same command with permission to write there`)
      err.exit = 3
      throw err
    }
    throw e
  }
}

/* ── reading reports back ────────────────────────────────────────────── */

export function parseSince(s, now = Date.now()) {
  const rel = /^(\d+)([dh])$/.exec(s)
  if (rel) return new Date(now - Number(rel[1]) * (rel[2] === 'd' ? 86400000 : 3600000))
  const t = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T00:00:00` : s)
  if (Number.isNaN(t)) refuse(`--since ${s}: give a date (2026-11-01), a time, or 7d / 24h`)
  return new Date(t)
}

/** A report file as write leaves it: a plain file (never a link), one object with id, ts and what. */
function readReport(file) {
  if (!lstatSync(file).isFile()) refuse('not a plain file (a link is never followed)')
  const r = JSON.parse(readFileSync(file, 'utf8'))
  if (!r || typeof r !== 'object' || ['id', 'ts', 'what'].some((k) => typeof r[k] !== 'string')) refuse('not a field report')
  if (!CAUSES.includes(r.cause)) r.cause = 'unknown'
  if (typeof r.reask !== 'boolean') r.reask = 'unknown'
  return r
}

export function listReports({ since, project: proj } = {}, dir = REPORTS) {
  let names = []
  try { names = readdirSync(dir).filter((n) => n.endsWith('.json')) } catch (e) { if (e.code !== 'ENOENT') throw e }
  const out = []
  for (const n of names) {
    try { out.push(readReport(join(dir, n))) } catch (e) { process.stderr.write(`flag: skipped ${n}: ${e.message}\n`) }
  }
  return out
    .filter((r) => !since || Date.parse(r.ts) >= since.getTime())
    .filter((r) => !proj || r.project?.name === proj || r.project?.path === proj || r.project?.path === resolve(proj))
    .sort((a, b) => String(b.ts).localeCompare(String(a.ts)) || String(b.id).localeCompare(String(a.id)))
}

/**
 * The referenced transcript lines as they read now, redacted, for display only (never written). A line whose
 * sha256 no longer matches is marked; a transcript that is gone or will not be read is said plainly.
 */
export function resolveExcerpts(ref, report = {}) {
  const head = `\n--- excerpts, read now from ${ref.transcript} (redacted, not stored) ---\n`
  if (typeof ref.transcript !== 'string' || !Array.isArray(ref.lines)) return `${head}the reference is malformed; nothing to show\n`
  if (!existsSync(ref.transcript)) return `${head}the transcript is gone (the harness may have cleaned it up); the report's own what and toolCalls are all that is left\n`
  let lines
  try { lines = readTranscript(transcriptPath(ref.transcript)) } catch (e) { return `${head}not read: ${e.message}\n` }
  // What each line shows before redaction: its spans masked first when unchanged; withheld (null) when it changed and
  // held a secret only write could see.
  const shownAs = new Map()
  const unmasked = []
  for (const { line, sha256: want, mask } of ref.lines) {
    const l = lines[line - 1]
    if (!l) continue
    const masks = Array.isArray(mask) && mask.length > 0
    if (sha256(l.text) !== want) { shownAs.set(line, masks ? null : entryOf(l)); continue }
    if (!masks) { shownAs.set(line, entryOf(l)); continue }
    unmasked.push(entryOf(l))
    const masked = applyMask(l.text, mask)
    let v
    try { v = JSON.parse(masked) } catch { v = masked }
    shownAs.set(line, v)
  }
  const printed = [...shownAs.keys()].filter((n) => shownAs.get(n) !== null)
  // Redacted in one run with what write learned from: the tools' calls and results, the report's own fields, and each
  // masked line as it was before its mask, so a mask covering more than the secret cannot hide it from the other lines.
  const context = contextOf(lines, ref.lines.map((l) => l.line), Array.isArray(ref.toolIds) ? ref.toolIds : [])
    .filter((n) => !printed.includes(n)).map((n) => entryOf(lines[n - 1])).concat(unmasked)
  const clean = redact({ shown: printed.map((n) => shownAs.get(n)), context, report: agentFields(report) }).shown
  let out = head
  for (const { line, sha256: want } of ref.lines) {
    const l = lines[line - 1]
    if (!l) { out += `${line}\t[MISSING: the transcript now has ${lines.length} lines]\n`; continue }
    if (shownAs.get(line) === null) { out += `${line}\t[CHANGED since the report: this line no longer matches its sha256; not shown, it held a secret learned elsewhere]\n`; continue }
    const changed = sha256(l.text) === want ? '' : '[CHANGED since the report: this line no longer matches its sha256] '
    const shown = clean[printed.indexOf(line)]
    out += `${line}\t${changed}${typeof shown === 'string' ? shown : JSON.stringify(shown)}\n`
  }
  return out
}

/* ── the command line ────────────────────────────────────────────────── */

function args(argv) {
  const out = { _: [] }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--json') out.json = true
    else if (a === '--refs-only') out.refsOnly = true
    else if (/^--(since|project|transcript|text|harness)$/.test(a)) {
      if (i + 1 >= argv.length) refuse(`${a} needs a value`)
      out[a.slice(2)] = argv[++i]
    } else if (a.startsWith('-')) refuse(`unknown option ${a}`)
    else out._.push(a)
  }
  return out
}

const oneLine = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n)

function main(argv) {
  const [cmd, ...rest] = argv
  if (!cmd || cmd === '--help' || cmd === 'help') {
    process.stdout.write(readFileSync(new URL(import.meta.url), 'utf8').split('*/')[0].replace(/^#!.*\n\/\*\*\n/, '').replace(/^ \* ?/gm, ''))
    return 0
  }
  const opt = args(rest)
  if (cmd === 'write') {
    let input
    try { input = JSON.parse(readFileSync(0, 'utf8')) } catch (e) { refuse(`stdin is not JSON: ${e.message}`) }
    const report = buildReport(input)
    let file
    try { file = writeReport(report) } catch (e) {
      // Not written: the redacted report goes to stdout, so the evidence is not lost with it.
      if (e.exit === 3) process.stdout.write(`${JSON.stringify(report, null, 2)}\n`)
      throw e
    }
    process.stdout.write(`flagged ${report.id}\n${file}\n`)
    return 0
  }
  if (cmd === 'find') {
    if (!opt.text) refuse('find needs --text <what to look for>')
    const harness = opt.harness ?? detectHarness()
    if ((opt.transcript || 'auto') === 'auto' && !HARNESSES.includes(harness)) refuse('which harness is this? pass --harness claude or --harness codex')
    const t = resolveTranscript(opt.transcript || 'auto', harness)
    if (!t.path) refuse('no transcript found for this session; pass --transcript <path>')
    process.stdout.write(`${t.path} (${t.how})\n`)
    for (const l of readTranscript(t.path)) {
      if (!l.text.includes(opt.text)) continue
      const ids = toolIdsOf(l.entry), name = toolNameOf(l.entry)
      // The whole line is redacted before a window is cut from it, so a secret is never seen half outside it.
      const shown = l.entry ? JSON.stringify(redact(l.entry)) : redactText(l.text)
      const at = shown.indexOf(opt.text)
      const preview = at < 0 ? `(the match is inside redacted text) ${oneLine(shown, 120)}` : oneLine(shown.slice(Math.max(0, at - 60), at + 100), 160)
      process.stdout.write(`${l.line}\t${ids.join(',') || '-'}\t${name || '-'}\t${preview}\n`)
    }
    return 0
  }
  if (cmd === 'review') {
    const reports = listReports({ since: parseSince('30d'), project: opt.project })
    const rows = [...CAUSES, 'unknown'].map(cause => {
      const group = reports.filter(r => r.cause === cause)
      return { cause, count: group.length, reasks: group.filter(r => r.reask === true).length }
    })
    if (opt.json) console.log(JSON.stringify(rows, null, 2))
    else {
      console.log('Cause\tReports (30 days)\tRe-asks')
      for (const r of rows) console.log([r.cause, r.count, r.reasks].join('\t'))
    }
    return 0
  }
  if (cmd === 'list') {
    const reports = listReports({ since: opt.since ? parseSince(opt.since) : null, project: opt.project })
    if (opt.json) process.stdout.write(`${JSON.stringify(reports, null, 2)}\n`)
    else if (!reports.length) process.stdout.write('no field reports\n')
    else for (const r of reports) process.stdout.write(`${r.id}\t${r.ts}\t${r.severity}\t${r.project?.name || '-'}\t${r.branch || '-'}\t${oneLine(r.what, 100)}\n`)
    return 0
  }
  if (cmd === 'show') {
    const id = opt._[0]
    if (!id || !/^[\w.-]+$/.test(id)) refuse('show needs a report id')
    const file = join(REPORTS, `${id}.json`)
    if (!existsSync(file) && !lstatSync(file, { throwIfNoEntry: false })) refuse(`no report ${id}`)
    let report
    try { report = readReport(file) } catch (e) { refuse(`${id}: ${e.message}`) }
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`)
    if (report.excerpts && !opt.refsOnly) process.stdout.write(resolveExcerpts(report.excerpts, report))
    return 0
  }
  refuse(`unknown command ${cmd} (write | find | list | review | show)`)
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  try {
    process.exitCode = main(process.argv.slice(2))
  } catch (e) {
    if (!(e instanceof Refusal)) throw e
    process.stderr.write(`flag: ${e.message}\n`)
    process.exitCode = e.exit || 1
  }
}
