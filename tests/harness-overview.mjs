/**
 * lib/harness-overview.js against a fixture home: each section's shape, the counts from the logs, honest
 * unknown and missing states, the record cap, and that nothing from a session transcript or an eval case's
 * content reaches the answer. HOME is a temp folder before lib/paths.js loads; nothing is written.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { snapshotRealHomes, assertRealHomesUnchanged } from './real-home.mjs';
import { tempDir } from './fixtures/cleanup.mjs';

const realBefore = snapshotRealHomes();
const home = fs.realpathSync(tempDir('acs-harness-'));
process.env.HOME = home;
process.env.ACS_SUITE = 'offline';
delete process.env.CODEX_HOME;
delete process.env.GROK_HOME;

let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ok   ${name}`); }
  else { fail++; console.log(`  FAIL ${name}${detail ? ` — ${String(detail).slice(0, 1500)}` : ''}`); }
};
const J = JSON.stringify;
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const packVersion = (id) => JSON.parse(fs.readFileSync(path.join(ROOT, 'packs', id, 'pack.json'), 'utf8')).version;

const NOW = Date.parse('2026-06-15T12:00:00Z');
const ago = (days) => new Date(NOW - days * 86400000).toISOString();
const write = (rel, data) => {
  const file = path.join(home, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof data === 'string' ? data : data.map((r) => (typeof r === 'string' ? r : J(r))).join('\n') + '\n');
  return file;
};
const logs = '.agent-config-studio/review-log';
write(`${logs}/build-log.jsonl`, [
  { ts: ago(1), branch: 'feature-a', goal: 'g', durationMs: 60_000, git: { headAfter: 'h1' } },
  { ts: ago(2), branch: 'feature-a' },
  'not json',
  { ts: ago(20), branch: 'old-branch', durationMs: 5 },
]);
write(`${logs}/review-log.jsonl`, [
  { type: 'review', kind: 'review', id: 'r1', ts: ago(1), branch: 'feature-a', durationMs: 10 },
  { type: 'review', kind: 'fix-check', ts: ago(1), branch: 'feature-a', durationMs: 5 },
  { type: 'close', review: 'r1', closeHead: 'c1' },
]);
write(`${logs}/merge-log.jsonl`, [{ ts: ago(1), tip: 'c1', phase: 'outcome', action: 'merged' }]);
write(`${logs}/eval-log.jsonl`, [
  { type: 'eval', ts: ago(30), runId: 'old', family: 'opus', totals: { bugs: 1, caught: 0, missed: 1, clean: 0, falseAlarms: 0, errored: 0 } },
  { type: 'eval', ts: ago(3), runId: 'run2', family: 'opus', model: 'm-1', effort: 'high', totals: { bugs: 4, caught: 3, missed: 1, clean: 2, falseAlarms: 1, errored: 0 },
    cases: [{ id: 'c', finding: 'EVAL-CASE-TEXT' }] },
  { type: 'eval', ts: ago(3), runId: 'run2', family: 'sol', model: 'm-2', effort: 'xhigh', totals: { bugs: 4, caught: 4, missed: 0, clean: 2, falseAlarms: 0, errored: 1 } },
]);
write('.agent-config-studio/field-reports/r1.json', J({ id: 'r1', ts: ago(1), what: 'FIELD-REPORT-WHAT', cause: 'rule-gap', reask: true, branch: 'feature-a' }));
write('.agent-config-studio/instructions-changelog.md', '# Changes\n\n## 2026-01-02 · tighten a rule\n**Problem**: x\n\n## 2026-06-14 · recent\n');
write('.claude/projects/p/session.jsonl', [{ type: 'user', timestamp: ago(1), message: { role: 'user', content: 'put it back. PRIVATE-TRANSCRIPT-TEXT' } }]);
write('.claude/CLAUDE.md', 'hello');
write('.claude/skills/build/SKILL.md', '---\nname: build\n---\n');
write('.agent-config-studio/review-gate/eval/cases/a/case.json', '{}');
write('.agent-config-studio/review-gate/eval/cases/b/case.json', '{}');
write('.agent-config-studio/review-gate/eval/cases/README.md', 'not a case');
const statePath = write('.agent-config-studio/packs/state.json', J({ version: 1, packs: {
  build: { version: '0.0.1', parts: { skill: { harnesses: ['claude'] } } },
  'review-gate': { version: packVersion('review-gate'), parts: { 'code-review': { harnesses: ['claude'] } } },
  advisor: { version: '999.0.0', parts: {} },
  ghost: { version: '1.0.0', parts: {} },
} }));

const listTree = (dir) => {
  const out = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); out.push(`${p}:${e.isFile() ? fs.statSync(p).size : 'd'}`); if (e.isDirectory()) walk(p); } };
  walk(dir);
  return out.sort().join('\n');
};
const before = listTree(home);

const { harnessOverview } = await import('../lib/harness-overview.js');
const o = await harnessOverview({ now: NOW });
const text = J(o);

console.log('\nharness overview: sections');
ok('the answer has exactly the seven sections and a time', J(Object.keys(o).sort()) === J(['evidence', 'generatedAt', 'instructions', 'results', 'roles', 'scenarios', 'sources', 'workflow']), J(Object.keys(o)));
ok('roles: each role with its models in order, effort, note and how one is chosen, nothing else from the roles file', Array.isArray(o.roles.roles) && o.roles.roles.length > 0
  && o.roles.roles.every((r) => J(Object.keys(r).sort()) === J(['alt', 'altMember', 'members', 'name', 'note', 'selection', 'unset']) && ['ordered', 'random', 'jev'].includes(r.selection))
  && !('userText' in o.roles), J(o.roles.roles[0]));
const wf = Object.fromEntries(o.workflow.packs.map((p) => [p.id, p]));
ok('workflow: every pack with a workflow, its steps and whether it is installed', wf.build?.workflow?.steps?.length > 0 && wf.build.installed === true
  && wf['review-gate'].installed === true && wf.pr.installed === false && J(wf.build.installedParts) === '["skill"]', J(o.workflow.packs.map((p) => [p.id, p.installed])));
ok('workflow: the review settings the diagram reads (security, merge policy, cross-vendor)', o.workflow.settings?.security === 'off' && o.workflow.settings.merge.policy === 'off' && o.workflow.settings.crossFamily === 'prefer', J(o.workflow.settings));

console.log('\nharness overview: instruction files and skills');
const files = Object.fromEntries(o.instructions.files.map((f) => [f.harness, f]));
ok('one row per built-in CLI', J(Object.keys(files).sort()) === J(['agy', 'claude', 'codex', 'cursor', 'grok']), J(Object.keys(files)));
ok('a file that is there: shown with ~, its size, when it changed, and the editor link', files.claude.display === '~/.claude/CLAUDE.md' && files.claude.exists === true
  && files.claude.bytes === 5 && !Number.isNaN(Date.parse(files.claude.modified)) && files.claude.open.hash === `#file=${encodeURIComponent(path.join(home, '.claude/CLAUDE.md'))}`, J(files.claude));
ok('a file that is not: exists false, no size or time, no link, and says "Not found"', files.codex.exists === false && files.codex.bytes === null && files.codex.modified === null
  && files.codex.open === null && files.codex.why === 'Not found', J(files.codex));
ok('Cursor is a note that points to Claude’s file', files.cursor.kind === 'note' && files.claude.kind === 'instructions');
const skill = (name, harness) => o.instructions.skills.find((s) => s.name === name && s.harness === harness);
ok('loop skills: installed copy and the source in this checkout', skill('build', 'claude').installed.exists === true && skill('build', 'claude').source.exists === true
  && skill('build', 'claude').source.display === 'packs/build/skills/claude/build/SKILL.md' && skill('build', 'codex').installed.exists === false
  && skill('pr-review', 'claude').installed.why === 'Not found', J(skill('build', 'claude')));

console.log('\nharness overview: pack sources');
const src = Object.fromEntries(o.sources.packs.map((p) => [p.id, p]));
ok('same version installed and here: same', src['review-gate'].status === 'same' && src['review-gate'].installed === packVersion('review-gate'), J(src['review-gate']));
ok('an older installed version: checkout is newer', src.build.status === 'checkout is newer', J(src.build));
ok('a newer installed version: installed differs', src.advisor.status === 'installed differs', J(src.advisor));
ok('a pack this checkout does not ship: no checkout source', src.ghost.status === 'no checkout source' && src.ghost.checkout === null, J(src.ghost));
ok('a pack never installed: not installed', src.pr.status === 'not installed' && src.pr.installed === null, J(src.pr));
ok('this checkout is a git checkout with pack sources', o.sources.checkout.kind === 'git checkout' && o.sources.checkout.packs === true && o.sources.checkout.why === null, J(o.sources.checkout));

console.log('\nharness overview: evidence from the logs');
const ev = o.evidence;
ok('the window is the last 14 days', ev.window.days === 14 && ev.window.since === ago(14), J(ev.window));
ok('builds in the window: count, timed, total time (the 20-day-old one left out)', J(ev.builds) === J({ count: 2, timed: 1, totalMs: 60_000 }), J(ev.builds));
ok('reviews and fix checks', ev.reviews.reviews === 1 && ev.reviews.fixChecks === 1 && ev.reviews.totalMs === 15, J(ev.reviews));
ok('merges by action, joined to the branch through the close', J(ev.merges.byAction) === J({ merged: 1 }), J(ev.merges));
ok('field reports by cause, and re-asks', J(ev.fieldReports) === J({ count: 1, byCause: { 'rule-gap': 1 } }) && ev.reasks === 1, J(ev.fieldReports));
ok('branch rows carry names and counts only', J(ev.branches) === J([{ branch: 'feature-a', builds: 2, reviews: 1, fixChecks: 1, merge: 'merged' }]), J(ev.branches));
ok('review evals in the window: records, runs and per-family caught, missed and false alarms', ev.reviewEvals.records === 2 && ev.reviewEvals.runs === 1
  && J(ev.reviewEvals.families.find((f) => f.family === 'opus')) === J({ family: 'opus', records: 1, bugs: 4, caught: 3, missed: 1, clean: 2, falseAlarms: 1, errored: 0 }), J(ev.reviewEvals));
ok('instruction changes past their 14-day check-back', ev.checkBack.due === 1 && J(ev.checkBack.headings) === J(['2026-01-02 · tighten a rule']), J(ev.checkBack));
const logRow = Object.fromEntries(ev.logs.map((l) => [l.key, l]));
ok('every log listed with present and its record count', logRow['build-log'].present && logRow['build-log'].records === 3 && logRow['review-log'].records === 3
  && logRow['merge-log'].records === 1 && logRow['eval-log'].records === 3 && logRow['field-reports'].records === 1 && logRow.changelog.present === true
  && ev.logs.every((l) => l.capped === false), J(ev.logs));
ok('the invalid line is counted, not shown', ev.skippedLines === 1 && !text.includes('not json'));

console.log('\nharness overview: no transcript and no log content beyond names');
ok('no transcript text, no transcript path, no scan result', !text.includes('PRIVATE-TRANSCRIPT-TEXT') && !text.includes('.claude/projects') && !/"scan"|"examples"/.test(text));
ok('…and it says transcripts are read only by the command line report', ev.transcripts.read === false && /tools\/loop-report\.mjs/.test(ev.transcripts.why), J(ev.transcripts));
ok('no eval case content and no field report text', !text.includes('EVAL-CASE-TEXT') && !text.includes('FIELD-REPORT-WHAT'));

console.log('\nharness overview: scenarios and results');
ok('scenarios: the phase 2 shape, empty, with why, and the review eval cases counted', J(o.scenarios.folders) === '[]' && J(o.scenarios.comparable) === '[]'
  && o.scenarios.why === 'Scenario folders arrive in the comparison step' && J(o.scenarios.other) === J([{ kind: 'review-eval-case', count: 2 }])
  && o.scenarios.reviewEvalCases.present === true && o.scenarios.reviewEvalCases.count === 2, J(o.scenarios));
ok('results: no comparisons yet, and the latest review eval run by family', J(o.results.comparisons) === '[]'
  && J(o.results.latestReviewEval.families.map((f) => [f.family, f.effort, f.totals.caught])) === J([['opus', 'high', 3], ['sol', 'xhigh', 4]]), J(o.results));

console.log('\nharness overview: limits and unknowns');
{
  const capped = await harnessOverview({ now: NOW, maxRecords: 1 });
  const row = Object.fromEntries(capped.evidence.logs.map((l) => [l.key, l]));
  ok('a log over the cap stops there and says so', row['build-log'].capped === true && row['build-log'].records === 1 && row['merge-log'].capped === false, J(row['build-log']));
}
{
  const empty = fs.realpathSync(tempDir('acs-harness-empty-'));
  const e = await harnessOverview({ home: empty, now: NOW });
  ok('an empty home: every log missing, counts zero', e.evidence.logs.every((l) => l.present === false) && e.evidence.builds.count === 0 && e.evidence.reviews.reviews === 0, J(e.evidence.logs));
  ok('…every instruction file not found, with paths under that home', e.instructions.files.every((f) => !f.exists && f.why === 'Not found' && f.path.startsWith(empty)), J(e.instructions.files.map((f) => f.path)));
  ok('…every pack not installed, no review eval cases, no latest run', e.sources.packs.every((p) => p.status === 'not installed') && e.scenarios.reviewEvalCases.present === false
    && e.results.latestReviewEval === null, J(e.sources.packs));
  ok('…and nothing was created there', fs.readdirSync(empty).length === 0, fs.readdirSync(empty).join(' '));
}
{
  const bare = fs.realpathSync(tempDir('acs-harness-root-'));
  const e = await harnessOverview({ root: bare, now: NOW });
  ok('a copy of the studio without pack sources says so instead of failing', e.sources.checkout.packs === false && e.sources.checkout.kind === 'installed package'
    && /no pack sources/.test(e.sources.checkout.why) && e.sources.packs.every((p) => p.status === 'no checkout source'), J(e.sources));
  ok('…and the loop skills have no source here', e.instructions.skills.every((s) => s.source.exists === false && s.source.why), J(e.instructions.skills[0]));
}
{
  const saved = fs.readFileSync(statePath, 'utf8');
  fs.writeFileSync(statePath, '{ broken');
  const e = await harnessOverview({ now: NOW });
  fs.writeFileSync(statePath, saved);
  ok('an unreadable packs list: status unknown with why, installed unknown', e.sources.packs.every((p) => p.status === 'unknown') && /could not be read/.test(e.sources.why)
    && e.workflow.packs.every((p) => p.installed === null) && /unknown/.test(e.workflow.why), J({ s: e.sources.why, w: e.workflow.why }));
}
ok('nothing in the fixture home was written or added', listTree(home) === before);

assertRealHomesUnchanged(realBefore, ok);
console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail === 0 ? 0 : 1);
