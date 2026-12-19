/**
 * The Harness page's data (GET /api/harness): who does each job, the steps each pack runs, the instruction
 * files each CLI reads, installed packs against this checkout's sources, the last 14 days of the logs, and
 * the scenarios and comparisons for trying an instruction change. Read-only: nothing here writes or walks a tree,
 * and the only spawn is git proving each scenario's base commit (lib/harness-scenarios.js).
 * Anything it cannot know is null or a status with a `why`, never a guess.
 *
 * The logs are counted by tools/loop-report.mjs's loopReport with transcript scanning off, so the app never
 * opens a session transcript; only that CLI does.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HOME, readUserText } from './paths.js';
import { HARNESSES, agreementTarget } from './harnesses.js';
import { createModelGuide } from './model-guide.js';
import { rolesView } from './roles-panel.js';
import { loadCatalog, machine } from './packs.js';
import { readState } from './packs-files.js';
import { securitySetting } from './packs-routes.js';
import { reviewSettings } from './review-settings.js';
import { loopReport, records } from '../tools/loop-report.mjs';
import { listScenarios } from './harness-scenarios.js';

const APP_ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const WINDOW_DAYS = 14;
/** Records read from any one log before it stops and says so. */
export const MAX_RECORDS = 20_000;
/** Entries counted in the review eval cases folder before it stops and says so. */
const MAX_CASES = 10_000;
/** The skills that run the loop: which pack ships each. */
const LOOP_SKILLS = [['build', 'build'], ['code-review', 'review-gate'], ['pr-review', 'review-gate']];

const tildeIn = (home) => (p) => (p === home || p.startsWith(home + path.sep) ? `~${p.slice(home.length)}` : p);
const statOf = (p) => { try { return fs.statSync(p); } catch { return null; } };
/** The Context editor's deep link; the page shows it only when the studio's file list has that file. */
const openLink = (p) => ({ path: p, hash: `#file=${encodeURIComponent(p)}` });

/** A file as the page shows it: where, whether it is there, its size and when it last changed. */
function fileFacts(p, tilde) {
  const st = statOf(p);
  const exists = !!st && st.isFile();
  return {
    path: p, display: tilde(p), exists,
    bytes: exists ? st.size : null,
    modified: exists ? new Date(st.mtimeMs).toISOString() : null,
    open: exists ? openLink(p) : null,
    ...(exists ? {} : { why: st ? 'Not a file' : 'Not found' }),
  };
}

/** "1.4.0" against "1.3.2": 1, 0 or -1; null when either is not a dotted number. */
function compareVersions(a, b) {
  const parse = (v) => (typeof v === 'string' && /^\d+(\.\d+)*$/.test(v) ? v.split('.').map(Number) : null);
  const x = parse(a), y = parse(b);
  if (!x || !y) return null;
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d) return Math.sign(d);
  }
  return 0;
}

function rolesSection(home) {
  let view;
  try { view = rolesView({ home }); } catch (e) { return { roles: null, why: `Roles could not be read: ${e.message}` }; }
  const member = (m) => (m ? { family: m.family, effort: m.effort || '' } : null);
  return {
    roles: view.roles.map((r) => ({
      name: r.name, unset: !!r.unset, members: (r.members || []).map(member),
      alt: r.alt || '', altMember: member(r.altMember), note: r.note || '',
      // How a job with several models picks one: only the builder's pick has a mode; every other role walks in order.
      selection: r.pick?.mode || 'ordered',
    })),
    error: view.error || null,
  };
}

function workflowSection(m) {
  let catalog, state;
  try { catalog = loadCatalog(); } catch (e) { return { packs: [], why: `The packs could not be read: ${e.message}` }; }
  try { state = readState(m.statePath); } catch (e) { state = null; }
  const settings = (() => {
    try {
      const r = reviewSettings(m);
      return { security: securitySetting(m), merge: { policy: r.merge.policy }, crossFamily: r.crossFamily };
    } catch { return null; }
  })();
  return {
    packs: catalog.filter((p) => p.workflow).map((p) => {
      const st = state?.packs?.[p.id];
      return {
        id: p.id, title: p.title, command: p.workflow.command || null, workflow: p.workflow,
        installed: state ? !!st : null,
        installedParts: st ? Object.keys(st.parts || {}) : [],
      };
    }),
    settings,
    ...(state ? {} : { why: 'The installed packs list could not be read, so installed is unknown' }),
  };
}

/**
 * Cursor's delivery as the model guide checks it: whether its session hook is there and current, and which note
 * the hook serves, the local override when present, else the copy the Cursor pack installed.
 */
function cursorDelivery(m, overrideExists, tilde) {
  let target = null;
  try { target = createModelGuide().status().targets.find((t) => t.key === 'cursor') || null; } catch { target = null; }
  const hook = target?.hookUpdate ? 'update' : target?.hookInstalled ? 'current' : 'missing';
  const installedNote = path.join(m.studio, 'cursor', 'hooks', 'cursor-note.md');
  const note = hook !== 'current' ? 'none' : overrideExists ? 'local' : statOf(installedNote)?.isFile() ? 'installed' : 'none';
  return { hook, note, ...(note === 'installed' ? { notePath: tilde(installedNote) } : {}) };
}

function instructionsSection(m, tilde, root) {
  // Each CLI's home as the pack installer resolves it (machine()), so a CODEX_HOME is followed here too.
  const homeOf = (h) => m.homes[h.key] || h.home;
  const files = [];
  for (const h of Object.values(HARNESSES)) {
    const viaClaude = h.delivery === 'via-claude';
    const row = {
      harness: h.key, label: h.label,
      kind: viaClaude ? 'note' : 'instructions',
      source: 'edited directly',
      ...fileFacts(path.join(homeOf(h), h.file), tilde),
    };
    if (viaClaude) row.delivery = cursorDelivery(m, row.exists, tilde);
    files.push(row);
    const agreement = agreementTarget(h);
    if (agreement && agreement.file !== h.file) {
      files.push({ harness: h.key, label: h.label, kind: 'agreement', source: 'edited directly', ...fileFacts(path.join(homeOf(h), agreement.file), tilde) });
    }
  }
  // Where lib/packs.js shippedSkills installs each loop skill: Claude and Codex from their own sources, and
  // Antigravity from Claude's, under its config/skills folder.
  const places = [
    ['claude', 'claude', path.join(m.homes.claude, 'skills')],
    ['codex', 'codex', path.join(m.homes.codex, 'skills')],
    ['agy', 'claude', path.join(m.geminiHome, 'config', 'skills')],
  ];
  const skills = [];
  for (const [name, pack] of LOOP_SKILLS) {
    for (const [harness, variant, dir] of places) {
      const installed = fileFacts(path.join(dir, name, 'SKILL.md'), tilde);
      if (harness === 'agy' && !installed.exists && !statOf(m.geminiHome)) continue;
      const sourcePath = path.join(root, 'packs', pack, 'skills', variant, name, 'SKILL.md');
      // Relative only: no route hands back a path inside the studio's own folder (tests/fresh-home.mjs).
      const source = statOf(sourcePath)?.isFile()
        ? { display: path.relative(root, sourcePath), exists: true }
        : { display: null, exists: false, why: 'No source for it in this copy of the studio' };
      skills.push({ name, pack, harness, installed, source });
    }
  }
  return { files, skills };
}

function sourcesSection(m, root) {
  let state = null, why = null;
  try { state = readState(m.statePath); } catch (e) { why = `The installed packs list could not be read: ${e.message}`; }
  const packsDir = path.join(root, 'packs');
  const checkoutIds = (() => {
    try { return fs.readdirSync(packsDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name); } catch { return []; }
  })();
  const ids = [...new Set([...checkoutIds.filter((id) => statOf(path.join(packsDir, id, 'pack.json'))), ...Object.keys(state?.packs || {})])].sort();
  const packs = ids.map((id) => {
    let checkout = null;
    try { checkout = JSON.parse(readUserText(path.join(packsDir, id, 'pack.json'), { maxBytes: 1024 * 1024 })).version ?? null; } catch { checkout = null; }
    const installed = state ? state.packs[id]?.version ?? null : null;
    let status;
    if (!state) status = 'unknown';
    else if (checkout === null) status = 'no checkout source';
    else if (installed === null) status = 'not installed';
    else if (installed === checkout) status = 'same';
    else status = compareVersions(checkout, installed) === 1 ? 'checkout is newer' : 'installed differs';
    return { id, installed, checkout, status };
  });
  const git = statOf(path.join(root, '.git'));
  return {
    checkout: {
      kind: git ? 'git checkout' : 'installed package',
      packs: checkoutIds.length > 0,
      why: !checkoutIds.length ? 'This copy of the studio has no pack sources'
        : git ? null : 'The studio runs from an installed package, so its pack sources are not meant to be edited here',
    },
    packs,
    ...(why ? { why } : {}),
  };
}

/** Eval-log records: counts in the window, per-family totals for the window, and the latest run. */
async function readEvalLog(file, since, now, max) {
  const meta = {};
  const inWindow = (ts) => Date.parse(ts) >= since && Date.parse(ts) <= now;
  const runs = new Set();
  const families = new Map();
  let windowRecords = 0, latest = null;
  const totalsOf = (t) => {
    if (!t || typeof t !== 'object') return null;
    const n = (k) => (Number.isFinite(t[k]) ? t[k] : null);
    return { bugs: n('bugs'), caught: n('caught'), missed: n('missed'), clean: n('clean'), falseAlarms: n('falseAlarms'), errored: n('errored') };
  };
  // Each run appends one record per family as that family finishes, so a run's records share its runId.
  const byRun = new Map();
  for await (const { record: r } of records(file, { max, meta, onSkip: () => {} })) {
    if (r.type !== 'eval') continue;
    const key = r.runId ?? r.ts;
    const run = byRun.get(key) || { ts: r.ts, families: [] };
    if (String(r.ts) > String(run.ts)) run.ts = r.ts;
    run.families.push({ family: String(r.family ?? 'unknown'), model: r.model ?? null, effort: r.effort ?? null, totals: totalsOf(r.totals) });
    byRun.set(key, run);
    if (!latest || String(run.ts) >= String(latest.ts)) latest = run;
    if (!inWindow(r.ts)) continue;
    windowRecords++;
    if (r.runId) runs.add(r.runId);
    const f = families.get(r.family) || { family: String(r.family ?? 'unknown'), records: 0, bugs: 0, caught: 0, missed: 0, clean: 0, falseAlarms: 0, errored: 0, counted: false };
    f.records++;
    const t = totalsOf(r.totals);
    if (t) for (const k of ['bugs', 'caught', 'missed', 'clean', 'falseAlarms', 'errored']) if (t[k] !== null) { f[k] += t[k]; f.counted = true; }
    families.set(r.family, f);
  }
  return {
    log: { present: meta.present, records: meta.records, capped: meta.capped, firstTs: meta.firstTs ?? null },
    window: {
      records: windowRecords, runs: runs.size,
      families: [...families.values()].map(({ counted, ...f }) => (counted ? f : { family: f.family, records: f.records })),
    },
    latestRun: latest,
  };
}

async function evidenceSection(home, tilde, now, max) {
  const since = new Date(now - WINDOW_DAYS * 86400000);
  let report;
  let skipped = 0;
  try {
    report = await loopReport({ since, now, home, scanTranscripts: false, max, onSkip: () => { skipped++; } });
  } catch (e) {
    return { window: { days: WINDOW_DAYS, since: since.toISOString() }, why: `The logs could not be read: ${e.message}` };
  }
  const sum = (k) => report.branches.reduce((n, b) => n + b[k], 0);
  const builds = sum('builds'), untimed = sum('untimedBuilds');
  const merges = {};
  for (const b of report.branches) if (b.merge) merges[b.merge] = (merges[b.merge] ?? 0) + 1;
  const causes = {};
  for (const b of report.branches) for (const [c, n] of Object.entries(b.causes)) causes[c] = (causes[c] ?? 0) + n;
  const evalFile = path.join(report.paths.logDir, 'eval-log.jsonl');
  let evals;
  try { evals = await readEvalLog(evalFile, since, now, max); }
  catch (e) {
    const why = `The review eval log could not be read: ${e.message}`;
    evals = { log: { present: true, records: null, capped: false, why }, window: { unavailable: true, why }, latestRun: null, why };
  }
  // A capped log kept only its newest records; when the oldest kept is newer than the window start, the window's
  // counts miss its older part, and the row says so.
  const incomplete = (meta) => !!meta.capped && !(Date.parse(meta.firstTs) <= since.getTime());
  const logRow = (key, label, file, meta) => ({
    key, label, display: tilde(file), present: !!meta.present, records: meta.records ?? null, capped: !!meta.capped,
    incomplete: incomplete(meta), ...(meta.why ? { why: meta.why } : {}),
  });
  return {
    window: { days: WINDOW_DAYS, since: since.toISOString() },
    builds: { count: builds, timed: builds - untimed, totalMs: sum('buildMs') },
    reviews: { reviews: sum('reviews'), fixChecks: sum('fixChecks'), totalMs: sum('reviewMs') },
    merges: { byAction: merges, note: 'The latest merge outcome of each branch' },
    fieldReports: { count: Object.values(causes).reduce((a, b) => a + b, 0), byCause: causes },
    reasks: sum('reasks'),
    branches: report.branches.map((b) => ({ branch: b.branch, builds: b.builds, reviews: b.reviews, fixChecks: b.fixChecks, merge: b.merge })),
    reviewEvals: evals.window,
    incomplete: ['build-log', 'review-log', 'merge-log'].filter((k) => incomplete(report.logs[k])).concat(incomplete(evals.log) ? ['eval-log'] : [], report.logs['field-reports']?.capped ? ['field-reports'] : []),
    checkBack: { due: report.checkBack.length, headings: report.checkBack },
    logs: [
      logRow('build-log', 'Build log', report.paths['build-log'], report.logs['build-log']),
      logRow('review-log', 'Review log', report.paths['review-log'], report.logs['review-log']),
      logRow('merge-log', 'Merge log', report.paths['merge-log'], report.logs['merge-log']),
      logRow('eval-log', 'Review eval log', path.join(report.paths.logDir, 'eval-log.jsonl'), evals.log),
      logRow('field-reports', 'Field reports', report.paths['field-reports'], report.logs['field-reports']),
      { key: 'changelog', label: 'Instruction changes', display: tilde(report.paths.changelog), present: report.logs.changelog.present, records: null, capped: false },
    ],
    skippedLines: skipped,
    transcripts: { read: false, why: 'Session transcripts are never read here; tools/loop-report.mjs counts re-asks in them from the command line' },
    latestReviewEval: evals.latestRun || (evals.why ? { unavailable: true, why: evals.why } : null),
  };
}

function reviewEvalCases(home, tilde) {
  const dir = path.join(home, '.agent-config-studio', 'review-gate', 'eval', 'cases');
  let names;
  try { names = fs.readdirSync(dir, { withFileTypes: true }); } catch { return { display: tilde(dir), present: false, count: 0, capped: false }; }
  const folders = names.slice(0, MAX_CASES).filter((d) => d.isDirectory());
  return { display: tilde(dir), present: true, count: folders.length, capped: names.length > MAX_CASES };
}

/**
 * The whole overview. `home` is the machine's home folder (tests pass a temp one); `root` the studio's own
 * folder, whose packs/ holds the editable sources.
 */
export async function harnessOverview({ home = HOME, root = APP_ROOT, now = Date.now(), maxRecords = MAX_RECORDS, comparisons = () => [] } = {}) {
  const tilde = tildeIn(home);
  const m = machine({ ...process.env, HOME: home });
  const evidence = await evidenceSection(home, tilde, now, maxRecords);
  const cases = reviewEvalCases(home, tilde);
  const { latestReviewEval = null, ...shownEvidence } = evidence;
  let inventory;
  try { inventory = await listScenarios({ home }); } catch (e) { inventory = { folders: [], scenarios: [], why: `The scenario folders could not be read: ${e.message}` }; }
  const notScenarios = inventory.folders.reduce((n, f) => n + f.other, 0);
  let recent;
  try { recent = comparisons(); } catch { recent = []; }
  return {
    generatedAt: new Date(now).toISOString(),
    roles: rolesSection(home),
    workflow: workflowSection(m),
    instructions: instructionsSection(m, tilde, root),
    sources: sourcesSection(m, root),
    evidence: shownEvidence,
    scenarios: {
      folders: inventory.folders, comparable: inventory.scenarios,
      other: [{ kind: 'review-eval-case', count: cases.count }, ...(notScenarios ? [{ kind: 'not-a-scenario', count: notScenarios }] : [])],
      reviewEvalCases: cases,
      ...(inventory.why ? { why: inventory.why } : {}),
    },
    results: { comparisons: recent, latestReviewEval },
  };
}
