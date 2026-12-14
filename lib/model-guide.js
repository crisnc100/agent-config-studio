import fs from 'node:fs';
import path from 'node:path';
import * as history from './history.js';
import { HARNESSES, addHarness, agreementTarget, instructionPath, limitHarnessFor, loadHarnesses, removeHarness, resolveInstruction } from './harnesses.js';
import { STUDIO_HOME, existsNoFollow, openUserFile, readContained, resolveSafe, tilde } from './paths.js';
import { readCursorConfig, shellCommand } from '../packs/review-gate/runtime/hooks/cursor-hooks.mjs';
import { bad, baseOf, createProposals, sha256 } from './proposals.js';
import { guideText, loadRoles } from './roles.js';
import { AGREEMENT_MARK, GUIDE_MARK, blockMarkers, largestSections, spreadAgreement } from './spread.js';

/**
 * The model guide block: one generated, marked block in each CLI's
 * global instruction file, rendered from the roles (lib/roles.js guideText).
 * The CLIs are the targets of lib/harnesses.js: those ACS ships and any the
 * user added.
 *
 *   <!-- acs:model-guide v1 sep=<0-2> sha256:<hex of body> -->
 *   …body…
 *   <!-- /acs:model-guide -->
 *
 * `sep` is how many newlines ACS added before the block, so removing it gives
 * back the original bytes. Every change is a proposal first — the full file
 * before and after — and Accept writes exactly the reviewed bytes, in place
 * (a symlinked file keeps its link and inode), only while the file is still
 * the one proposed against: the same real path, the same (dev, ino), the
 * same raw bytes (lib/proposals.js). Bytes outside the block are copied
 * from the file's buffer.
 *
 * Cursor's guide is CLAUDE.md's block, delivered by its session hook. Its row
 * reports Claude's guide status and manages only a separate note file, which
 * is created from a template and never holds a block.
 */

export const GUIDE_LIMITS = Object.freeze({ fileBytes: 1024 * 1024, proposalTtlMs: 10 * 60_000, proposalsPerTarget: 3 });

/* ── the text: markers, status, edits ──────────────────────────────────── */

/** Each line's content (no terminator) and where it starts and ends in `text`. */
function linesOf(text) {
  const out = [];
  let at = 0;
  while (at <= text.length) {
    const nl = text.indexOf('\n', at);
    const stop = nl === -1 ? text.length : nl;
    const end = stop > at && text[stop - 1] === '\r' ? stop - 1 : stop;
    if (nl === -1 && at === text.length) break;
    out.push({ n: out.length + 1, start: at, end, content: text.slice(at, end) });
    if (nl === -1) break;
    at = nl + 1;
  }
  return out;
}

/** The file's line ending: CRLF if its first line ends that way, else LF. */
export const eolOf = (text) => { const nl = text.indexOf('\n'); return nl > 0 && text[nl - 1] === '\r' ? '\r\n' : '\n'; };

/** The model guide uses the file's line ending. An agreement keeps its source line endings. */
export function renderBlock(body, sep, eol = '\n', mark = GUIDE_MARK) {
  const start = `<!-- ${mark} v1 sep=${sep} sha256:${sha256(body)} -->`;
  const end = `<!-- /${mark} -->`;
  if (mark === AGREEMENT_MARK) return `${start}${eol}${body}${eol}${end}`;
  const lines = body.replace(/\n$/, '').split('\n');
  return [start, ...lines, end].join(eol);
}

/**
 * The file's block and its status against `body`, what guideText renders now
 * (null when the roles are invalid):
 *   absent | current | stale | edited | malformed, or `roles-invalid` for an
 *   intact block that cannot be compared. Any line naming acs:model-guide is
 *   a marker and must match the grammar exactly.
 */
export function inspect(text, body, mark = GUIDE_MARK) {
  const { start, end, unknownVersion } = blockMarkers(mark);
  const lines = linesOf(text);
  const marks = lines.filter((l) => l.content.includes(mark));
  if (!marks.length) return { status: 'absent' };
  const malformed = (reason, lines) => ({ status: 'malformed', reason, lines });
  const broken = marks.filter((l) => !start.test(l.content) && l.content !== end);
  if (broken.length) {
    return malformed(broken.some((l) => unknownVersion.test(l.content)) ? 'a marker names a version this studio does not know' : 'a marker line is damaged', broken.map((l) => l.n));
  }
  const starts = marks.filter((l) => start.test(l.content));
  const ends = marks.filter((l) => l.content === end);
  if (starts.length > 1) return malformed('there is more than one start marker', starts.map((l) => l.n));
  if (ends.length > 1) return malformed('there is more than one end marker', ends.map((l) => l.n));
  if (!starts.length) return malformed('there is an end marker without a start', ends.map((l) => l.n));
  if (!ends.length) return malformed('there is a start marker without an end', starts.map((l) => l.n));
  const [s] = starts, [e] = ends;
  if (e.n < s.n) return malformed('the end marker comes before the start', [s.n, e.n]);
  const [, sep, hash] = start.exec(s.content);
  let found;
  if (mark === AGREEMENT_MARK) {
    const bodyStart = lines[s.n].start;
    const raw = text.slice(bodyStart, e.start);
    const frame = text.slice(s.end, bodyStart);
    // The last marker separator is framing, even when the source has its own final newline.
    found = raw.endsWith(frame) ? raw.slice(0, -frame.length) : raw.replace(/\r?\n$/, '');
  } else {
    const inner = lines.slice(s.n, e.n - 1).map((l) => l.content);
    found = inner.length ? `${inner.join('\n')}\n` : '';
  }
  const block = { start: s.start, end: e.end, sep: Number(sep), body: found, lines: [s.n, e.n] };
  if (sha256(found) !== hash) return { status: 'edited', block };
  if (body === null) return { status: mark === AGREEMENT_MARK ? 'source-invalid' : 'roles-invalid', block };
  return { status: found === body ? 'current' : 'stale', block };
}

/** Which statuses each action accepts. */
export const ACTIONS = Object.freeze({
  install: ['absent'],
  update: ['stale', 'edited'],
  remove: ['current', 'stale', 'edited', 'roles-invalid'],
});

const BLOCK_PRESENT = new Set(ACTIONS.remove);

const ACTION_REFUSAL = {
  current: 'The model guide is already up to date.',
  absent: 'This file has no model guide block.',
  stale: 'This file already has a model guide block.',
  edited: 'This file already has a model guide block.',
  'roles-invalid': 'The roles are invalid, so the model guide cannot be rendered — fix them in Models → Roles.',
};

/** Trailing `eol`s at the end of `text`, counted up to `max`. */
function trailing(text, eol, max = Infinity) {
  let n = 0;
  for (let at = text.length; n < max && at >= eol.length && text.slice(at - eol.length, at) === eol; at -= eol.length) n++;
  return n;
}

/**
 * The file's bytes after `action`, from the original buffer: everything
 * outside the block is copied byte for byte. `body` is guideText now (null
 * when it cannot be rendered). Throws a status error when the action does
 * not apply.
 */
export function planEdit(buf, action, body, bodyError = null, mark = GUIDE_MARK) {
  if (!Object.hasOwn(ACTIONS, action)) throw bad(400, `unknown action ${JSON.stringify(action)} (install, update or remove)`);
  const text = buf ? decode(buf) : '';
  const seen = inspect(text, body, mark);
  const agreement = mark === AGREEMENT_MARK;
  const name = agreement ? 'agreement' : 'model guide';
  if (seen.status === 'malformed') {
    throw bad(409, `The ${name} markers are broken (${seen.reason}, line${seen.lines.length > 1 ? 's' : ''} ${seen.lines.join(', ')}). Fix or delete those lines by hand; ACS won't edit this file until then.`, { lines: seen.lines, guideStatus: 'malformed' });
  }
  if (action !== 'remove' && body === null) throw bad(409, `The ${name} cannot be rendered: ${bodyError}.${agreement ? '' : ' Fix it in Models → Roles.'}`, { guideStatus: seen.status });
  if (!ACTIONS[action].includes(seen.status) && !(action === 'remove' && seen.status === 'source-invalid')) {
    throw bad(409, ACTION_REFUSAL[seen.status]?.replace('model guide', name) || `Cannot ${action} here (${seen.status}).`, { guideStatus: seen.status });
  }
  const src = buf || Buffer.alloc(0);
  const eol = eolOf(agreement && seen.block ? text.slice(seen.block.start) : text);
  const at = (i) => Buffer.byteLength(text.slice(0, i));
  let bytes;
  if (action === 'install') {
    const sep = text === '' ? 0 : Math.max(0, 2 - trailing(text, eol, 2));
    bytes = Buffer.concat([src, Buffer.from(eol.repeat(sep) + renderBlock(body, sep, eol, mark) + eol)]);
  } else if (action === 'update') {
    const { block } = seen;
    bytes = Buffer.concat([src.subarray(0, at(block.start)), Buffer.from(renderBlock(body, block.sep, eol, mark)), src.subarray(at(block.end))]);
  } else {
    const { block } = seen;
    const before = text.slice(0, block.start);
    const cut = block.start - trailing(before, eol, block.sep) * eol.length;
    // The end marker's own line ending goes with it; what follows stays.
    let after = block.end;
    if (text.startsWith('\r\n', after)) after += 2; else if (text[after] === '\n') after += 1;
    bytes = Buffer.concat([src.subarray(0, at(cut)), src.subarray(at(after))]);
  }
  return { bytes, status: seen.status, overwritesEdits: seen.status === 'edited' };
}

const UTF8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
function decode(buf) {
  try { return UTF8.decode(buf); }
  catch { throw bad(409, "This file is not valid UTF-8, so ACS won't edit it.", { guideStatus: 'not-utf8' }); }
}

/* ── the files ─────────────────────────────────────────────────────────── */

const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };

/** Why a target cannot be used, as a short reason code from a read or resolve failure. */
function reasonOf(e, file) {
  if (e.payload?.reason === 'linked-agreement') return 'linked-agreement';
  if (e.status === 413) return 'too-large';
  if (/hard links/.test(e.message)) return 'hard-link';
  if (e.message === 'path is protected' || /resolves outside|outside allowed roots/.test(e.message)) return 'unsafe-path';
  if (e.message.startsWith('The local session note')) return 'linked-note';
  if (e.message === 'not a file') return isDir(file) ? 'directory' : 'not-a-file';
  if (e.code === 'EACCES' || e.code === 'EPERM') return 'permission';
  return 'unreadable';
}

const REASON_TEXT = {
  'too-large': `the file is over ${GUIDE_LIMITS.fileBytes / 1024 / 1024} MB`,
  'hard-link': "the file has hard links; ACS won't edit it",
  'unsafe-path': 'the file resolves outside the folders ACS may edit',
  directory: 'a folder is where the file should be',
  'not-a-file': 'that path is not a regular file',
  permission: 'permission denied',
  unreadable: 'the file could not be read',
};

/**
 * One target as it is now: its real path and identity, its bytes, and why
 * it cannot be used when it cannot. Never throws.
 */
function readTarget(t, resolve = resolveInstruction) {
  const file = instructionPath(t);
  const out = { key: t.key, label: t.label, file, display: tilde(file), harnessInstalled: isDir(t.home) };
  if (!out.harnessInstalled) return { ...out, state: 'not-installed' };
  let real;
  try { real = resolve(t); } catch (e) { return { ...out, state: 'error', reason: reasonOf(e, file), message: e.message }; }
  out.real = real;
  try {
    const { buf, stat } = openUserFile(real, { maxBytes: GUIDE_LIMITS.fileBytes });
    return { ...out, state: 'file', buf, id: `${stat.dev}:${stat.ino}` };
  } catch (e) {
    if (e.status === 404) return { ...out, state: 'missing', buf: null, id: 'absent' };
    return { ...out, state: 'error', reason: reasonOf(e, real), message: e.message };
  }
}

/** The guide as it renders now, or why it cannot. */
function currentGuide(home) {
  try { return { body: guideText(loadRoles({ home })), error: null }; }
  catch (e) { return { body: null, error: e.message }; }
}

function currentAgreement() {
  const source = readTarget(HARNESSES.claude);
  if (source.state === 'error') return { body: null, error: `${source.display}: ${REASON_TEXT[source.reason] || source.message}` };
  if (!source.buf) return { body: null, error: `${source.display} does not exist` };
  try {
    const { body, error } = spreadAgreement(decode(source.buf));
    return error ? { body: null, error: `${source.display}: ${error}` } : { body, error: null };
  } catch (e) { return { body: null, error: `${source.display}: ${e.message}` }; }
}

function resolveAgreement(entry) {
  const real = resolveInstruction(entry);
  for (const other of [HARNESSES.claude, HARNESSES.agy]) {
    let reserved;
    try { reserved = resolveInstruction(other); } catch { continue; }
    if (real === reserved) throw bad(409, `The agreement target links to ${tilde(instructionPath(other))}, which needs its own file`, { reason: 'linked-agreement' });
  }
  return real;
}

function statusOf(t, guide, mark = GUIDE_MARK) {
  if (t.state === 'not-installed') return { status: 'not-installed' };
  if (t.state === 'error') return { status: 'error', reason: t.reason, message: REASON_TEXT[t.reason] || t.message };
  if (t.state === 'missing') return { status: 'absent', newFile: true };
  let text;
  try { text = decode(t.buf); } catch (e) { return { status: 'not-utf8', message: e.message }; }
  const seen = inspect(text, guide.body, mark);
  return seen.status === 'malformed' ? { status: 'malformed', reason: seen.reason, lines: seen.lines } : { status: seen.status };
}

/** Targets that resolve to the same file, by real path: key -> [other keys]. */
function sharing(all) {
  const out = Object.create(null);
  for (const t of all) {
    if (!t.real) continue;
    const others = all.filter((o) => o !== t && o.real === t.real).map((o) => o.key);
    if (others.length) out[t.key] = others;
  }
  return out;
}

const cursorRuntime = path.join(STUDIO_HOME, 'cursor', 'hooks');
const installedCursorNote = path.join(cursorRuntime, 'cursor-note.md');
const cursorUpdateMessage = 'The Cursor pack needs an update to read the local session note. Run acs packs update cursor.';

// 'update': the installed script predates the local note (no acs:cursor-local-note marker). 'missing': anything
// short of a launcher, a sessionStart entry and a note that can be proved to be there.
function cursorHookState() {
  try {
    const launcher = path.join(cursorRuntime, 'session-context');
    fs.accessSync(launcher, fs.constants.X_OK);
    if (!fs.statSync(launcher).isFile()) return 'missing';
    const file = path.join(HARNESSES.cursor.home, 'hooks.json');
    const real = resolveSafe(file);
    const { buf } = openUserFile(real, { maxBytes: GUIDE_LIMITS.fileBytes });
    const config = readCursorConfig(file, buf, 'sessionStart');
    if (!config.hooks?.sessionStart?.some((entry) => entry?.command === shellCommand(launcher))) return 'missing';
    const runtime = path.join(fs.realpathSync.native(STUDIO_HOME), 'cursor', 'hooks');
    const script = readContained(path.join(cursorRuntime, 'session-context.mjs'), [runtime], { maxBytes: GUIDE_LIMITS.fileBytes });
    if (!/^\/\/ acs:cursor-local-note$/m.test(script.buf.toString('utf8'))) return 'update';
    return fs.statSync(installedCursorNote).isFile() ? 'current' : 'missing';
  } catch { return 'missing'; }
}

// The note is seeded from the installed copy, which is what the hook served before, or the shipped one when
// that copy is missing.
function cursorTemplate(entry) {
  let buf;
  try {
    const studio = fs.realpathSync.native(STUDIO_HOME);
    const runtime = path.join(studio, 'cursor', 'hooks');
    ({ buf } = readContained(installedCursorNote, [runtime], { maxBytes: GUIDE_LIMITS.fileBytes }));
  } catch (e) {
    if (e.status !== 404 && e.code !== 'ENOENT') throw bad(409, `The installed session note could not be read. ${e.message}`);
    buf = fs.readFileSync(entry.note);
  }
  if (inspect(decode(buf), null).status !== 'absent') {
    throw bad(409, 'The session note contains model guide markers. Remove those markers before creating the note.');
  }
  return { bytes: buf, status: 'absent', overwritesEdits: false };
}

const missingAgreement = 'The working agreement was left out because ~/.claude/CLAUDE.md does not exist.';
const blocksOnlyNote = (entry) => (entry.limitBytes
  ? `The working agreement was left out because ${entry.label}’s ${entry.file} has a ${entry.limitBytes}-byte limit.`
  : null);

// A created file is a one-time copy: the working agreement from ~/.claude/CLAUDE.md with its guide block cut,
// one fresh guide block, then the CLI's note. Only the block stays managed afterwards. A harness with
// `template: 'blocks-only'` uses its note as the base for the managed block.
function templateFor(entry, guide) {
  if (entry.template === 'blocks-only') {
    return { ...planEdit(Buffer.from(entry.note), 'install', guide.body, guide.error), note: blocksOnlyNote(entry) };
  }
  const agreement = readTarget(HARNESSES.claude);
  const note = agreement.state === 'missing' || agreement.state === 'not-installed' ? missingAgreement : null;
  if (entry.delivery === 'via-claude') return { ...cursorTemplate(entry), note };
  if (agreement.state === 'error') {
    throw bad(409, `The working agreement could not be read. ${REASON_TEXT[agreement.reason] || agreement.message}.`);
  }
  let source = agreement.buf;
  if (source && inspect(decode(source), guide.body).status !== 'absent') {
    source = planEdit(source, 'remove', guide.body).bytes;
  }
  const plan = planEdit(source, 'install', guide.body, guide.error);
  const eol = eolOf(decode(plan.bytes));
  const bytes = Buffer.concat([plan.bytes, Buffer.from(eol + entry.note.replaceAll('\n', eol))]);
  return { ...plan, bytes, note };
}

// Nothing may sit at the path, not even a dangling link. Claude's own row never offers a template.
const templateAvailable = (entry, t) => entry.key !== 'claude' && t.state === 'missing' && !existsNoFollow(t.file);

/* ── the service: status, propose, accept ─────────────────────────────── */

let acceptHook = null;
/** A test seam: runs after the baseline and before the last checks. Nothing in the app sets it. */
export function _setAcceptHook(fn) { acceptHook = fn; }

export function createModelGuide({ home, hist = history, now = Date.now, limits = GUIDE_LIMITS } = {}) {
  const store = createProposals({ hist, now, ttlMs: limits.proposalTtlMs, perTarget: limits.proposalsPerTarget, maxBytes: limits.fileBytes });

  const targetsOf = (entries) => [...Object.values(HARNESSES), ...entries];
  const agreementRead = (entry) => readTarget(entry, resolveAgreement);

  function status() {
    const guide = currentGuide(home);
    const { entries, warnings } = loadHarnesses();
    const all = targetsOf(entries).map((entry) => ({ entry, ...readTarget(entry) }));
    const shared = sharing(all);
    const sourceStatus = statusOf(all.find((t) => t.key === 'claude'), guide).status;
    const targets = all.map((t) => {
      const { entry } = t;
      const viaClaude = entry.delivery === 'via-claude';
      const hookState = viaClaude ? cursorHookState() : null;
      const fileStatus = statusOf(t, guide);
      const guideStatus = viaClaude ? sourceStatus : fileStatus.status;
      return {
        key: t.key,
        label: t.label,
        path: t.display,
        ...(t.real && tilde(t.real) !== t.display ? { linkedTo: tilde(t.real) } : {}),
        harnessInstalled: t.harnessInstalled,
        exists: t.state === 'file',
        ...fileStatus,
        status: guideStatus,
        installed: BLOCK_PRESENT.has(guideStatus),
        ...(entry.custom ? { custom: true } : {}),
        canTemplate: hookState !== 'update' && templateAvailable(entry, t),
        ...(viaClaude ? { viaClaude: true, noteStatus: fileStatus.status, hookInstalled: hookState === 'current' } : {}),
        ...(hookState === 'update' ? { hookUpdate: cursorUpdateMessage } : {}),
        ...(shared[t.key] ? { sharedWith: shared[t.key] } : {}),
      };
    });
    return { targets, rolesError: guide.error, registryWarnings: warnings };
  }

  function templateOffer(key) {
    const entry = Object.hasOwn(HARNESSES, key) ? HARNESSES[key] : null;
    return entry && templateAvailable(entry, readTarget(entry))
      && (entry.delivery !== 'via-claude' || cursorHookState() !== 'update') ? key : null;
  }

  function propose({ target: key, action }) {
    const { entries } = loadHarnesses();
    const all = targetsOf(entries);
    const entry = all.find((t) => t.key === key);
    if (!entry) throw bad(400, 'Unknown model guide target.');
    const t = readTarget(entry);
    if (t.state === 'not-installed') throw bad(409, `${entry.label} is not installed here (${tilde(entry.home)} does not exist); ACS never creates it.`);
    if (t.state === 'error') throw bad(409, `${t.display}: ${REASON_TEXT[t.reason] || t.message}.`, { reason: t.reason });
    const guide = currentGuide(home);
    let plan;
    if (action === 'template') {
      if (key === 'claude') throw bad(409, 'Use Add to put the model guide in this file.');
      if (!templateAvailable(entry, t)) throw bad(409, 'An instruction file already exists at this path.');
      if (entry.delivery === 'via-claude' && cursorHookState() === 'update') throw bad(409, cursorUpdateMessage);
      plan = templateFor(entry, guide);
    } else {
      if (!Object.hasOwn(ACTIONS, action)) throw bad(400, 'Unknown model guide action.');
      if (entry.delivery === 'via-claude') throw bad(409, 'Update the guide in the Claude row. The session note is a separate file.');
      plan = planEdit(t.buf, action, guide.body, guide.error);
    }
    // The result must stay editable: over the cap, a later update or remove could not read it.
    if (plan.bytes.length > limits.fileBytes) {
      throw bad(413, `${t.display} would be ${plan.bytes.length} bytes with the model guide; ACS edits files of at most ${limits.fileBytes / 1024 / 1024} MB.`, { reason: 'too-large' });
    }
    const limit = limitHarnessFor(t.real);
    if (limit && plan.bytes.length > limit.limitBytes) {
      throw bad(413, `${t.display} would be ${plan.bytes.length} bytes; ${limit.label} limits ${limit.file} to ${limit.limitBytes} bytes.`, { reason: 'too-large' });
    }
    const current = t.buf ? t.buf.toString('utf8') : '';
    const base = baseOf(t.buf);
    const { id, expires } = store.add(key, { key, action, file: t.file, real: t.real, ident: t.id, base, bytes: plan.bytes });
    const shared = sharing(all.map((entry) => readTarget(entry)))[key];
    return {
      id, target: key, action, path: t.display, status: plan.status, base,
      current, proposed: plan.bytes.toString('utf8'), newFile: t.state === 'missing',
      overwritesEdits: plan.overwritesEdits, expiresAt: expires, ...(plan.note ? { note: plan.note } : {}), ...(shared ? { sharedWith: shared } : {}),
    };
  }

  const STALE = 'The file changed since this was proposed (an editor, another tab, or another target sharing it). Nothing was written; propose again.';

  function take(id, mark) {
    const proposal = store.peek(id);
    if ((proposal.mark || GUIDE_MARK) !== mark) throw bad(410, 'This proposal belongs to a different block.');
    return store.take(id);
  }

  async function accept({ id }, mark = GUIDE_MARK) {
    const p = take(id, mark);
    const agreement = mark === AGREEMENT_MARK;
    const name = agreement ? 'agreement' : 'model guide';
    const where = tilde(p.real);
    const { sha, warnings } = await store.commit(p, {
      locate: () => {
        const harness = Object.hasOwn(HARNESSES, p.key) ? HARNESSES[p.key] : loadHarnesses().entries.find((t) => t.key === p.key);
        const entry = agreement ? agreementTarget(harness) : harness;
        if (!entry || instructionPath(entry) !== p.file || !isDir(entry.home)) throw bad(409, STALE);
        if (p.action === 'template' && existsNoFollow(p.file)) throw bad(409, STALE);
        return agreement ? resolveAgreement(entry) : resolveInstruction(entry);
      },
      stale: STALE,
      hook: async (q) => { if (acceptHook) await acceptHook(q); },
      recheck: (q) => {
        const limit = limitHarnessFor(q.real);
        if (agreement) checkAgreementSize(where, q.bytes, q.body, limit);
        else if (limit && q.bytes.length > limit.limitBytes) {
          throw bad(413, `${where} would be ${q.bytes.length} bytes; ${limit.label} limits ${limit.file} to ${limit.limitBytes} bytes.`, { reason: 'too-large' });
        }
      },
      baselineMessage: `state of ${where} before ${name} ${p.action}`,
      recordMessage: `${name}: ${p.action} in ${where}`,
    });
    return { saved: true, target: p.key, action: p.action, sha, warnings, historyError: warnings.length ? warnings.join(' ') : null };
  }

  function reject({ id }, mark = GUIDE_MARK) {
    take(id, mark);
    return { rejected: true };
  }

  function agreementStatus() {
    const source = currentAgreement();
    const { entries } = loadHarnesses();
    const targets = targetsOf(entries).map((entry) => {
      const target = agreementTarget(entry);
      if (!target) {
        const status = entry.key === 'claude' ? 'source' : ['grok', 'cursor'].includes(entry.key) ? 'via-claude' : 'unsupported';
        return { key: entry.key, status };
      }
      const t = agreementRead(target);
      return { key: t.key, path: t.display, ...statusOf(t, source, AGREEMENT_MARK) };
    });
    return { targets, sourceError: source.error };
  }

  function checkAgreementSize(where, bytes, body, harnessLimit) {
    const limit = Math.min(limits.fileBytes, harnessLimit?.limitBytes ?? Infinity);
    if (bytes.length <= limit) return;
    const sections = largestSections(body);
    const sizes = sections.map(({ heading, bytes }) => `${heading} (${bytes} bytes)`).join(', ');
    throw bad(413, `${where} would be ${bytes.length} bytes; the limit is ${limit} bytes.${sizes ? ` Largest agreement sections: ${sizes}.` : ''}`,
      { reason: 'too-large', bytes: bytes.length, limitBytes: limit, sections });
  }

  function proposeAgreement({ target: key, action }) {
    const entry = Object.hasOwn(HARNESSES, key) ? agreementTarget(HARNESSES[key]) : null;
    if (!entry) throw bad(400, 'Unknown agreement target.');
    if (!Object.hasOwn(ACTIONS, action)) throw bad(400, 'Unknown agreement action.');
    const t = agreementRead(entry);
    if (t.state === 'not-installed') throw bad(409, `${entry.label} is not installed here (${tilde(entry.home)} does not exist); ACS never creates it.`);
    if (t.state === 'error') throw bad(409, `${t.display}: ${t.message}.`, { reason: t.reason });
    const source = currentAgreement();
    const plan = planEdit(t.buf, action, source.body, source.error, AGREEMENT_MARK);
    const body = action === 'remove' ? inspect(decode(t.buf), null, AGREEMENT_MARK).block.body : source.body;
    checkAgreementSize(t.display, plan.bytes, body, limitHarnessFor(t.real));
    const base = baseOf(t.buf);
    const { id, expires } = store.add(AGREEMENT_MARK + key, {
      mark: AGREEMENT_MARK, key, action, file: t.file, real: t.real, ident: t.id, base, bytes: plan.bytes, body,
    });
    return {
      id, target: key, action, path: t.display, status: plan.status, base,
      current: t.buf ? decode(t.buf) : '', proposed: decode(plan.bytes), newFile: t.state === 'missing',
      overwritesEdits: plan.overwritesEdits, expiresAt: expires,
    };
  }

  return {
    status, templateOffer, addHarness, removeHarness, propose, accept, reject,
    agreement: {
      status: agreementStatus, propose: proposeAgreement,
      accept: (payload) => accept(payload, AGREEMENT_MARK), reject: (payload) => reject(payload, AGREEMENT_MARK),
    },
  };
}
