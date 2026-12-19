/**
 * The Harness overview's harder cases, each against its own fixture home: a capped log keeps its newest records
 * and says when they do not reach back the whole window, the capped reader closes its file, field reports are
 * bounded, an unreadable eval log leaves the rest of the overview standing, skills and instruction files follow
 * the installer's homes (CODEX_HOME, Antigravity), and Cursor's row says what its session hook delivers.
 * HOME is a temp folder before lib/paths.js loads.
 */
import fs from 'node:fs';
import path from 'node:path';
import { snapshotRealHomes, assertRealHomesUnchanged } from './real-home.mjs';
import { tempDir } from './fixtures/cleanup.mjs';

const realBefore = snapshotRealHomes();
const home = fs.realpathSync(tempDir('acs-harness-fix-'));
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
const NOW = Date.parse('2026-06-15T12:00:00Z');
const ago = (days) => new Date(NOW - days * 86400000).toISOString();
const writeIn = (base, rel, data) => {
  const file = path.join(base, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof data === 'string' ? data : data.map((r) => J(r)).join('\n') + '\n');
  return file;
};
const freshHome = (prefix) => fs.realpathSync(tempDir(prefix));
const logs = '.agent-config-studio/review-log';

const { harnessOverview } = await import('../lib/harness-overview.js');
const { records, loopReport } = await import('../tools/loop-report.mjs');
const { shellCommand } = await import('../packs/review-gate/runtime/hooks/cursor-hooks.mjs');

console.log('\ncapped logs keep the newest records');
{
  const h = freshHome('acs-harness-cap-');
  writeIn(h, `${logs}/build-log.jsonl`, [{ ts: ago(40), branch: 'old' }, { ts: ago(30), branch: 'old' }, { ts: ago(1), branch: 'recent' }]);
  writeIn(h, `${logs}/eval-log.jsonl`, [
    { type: 'eval', ts: ago(40), runId: 'obsolete', family: 'opus', totals: { bugs: 1, caught: 0, missed: 1, clean: 0, falseAlarms: 0, errored: 0 } },
    { type: 'eval', ts: ago(2), runId: 'latest', family: 'sol', totals: { bugs: 2, caught: 2, missed: 0, clean: 0, falseAlarms: 0, errored: 0 } },
  ]);
  const o = await harnessOverview({ home: h, now: NOW, maxRecords: 1 });
  ok('recent activity is counted even when older records fill the cap', o.evidence.builds.count === 1 && J(o.evidence.branches.map((b) => b.branch)) === '["recent"]', J(o.evidence.builds));
  ok('the latest eval run is the newest one, not an obsolete one', o.results.latestReviewEval?.families?.[0]?.family === 'sol', J(o.results.latestReviewEval));
  const row = Object.fromEntries(o.evidence.logs.map((l) => [l.key, l]));
  ok('a capped log whose kept records start inside the window is marked incomplete', row['build-log'].capped && row['build-log'].incomplete === true
    && o.evidence.incomplete.includes('build-log') && o.evidence.incomplete.includes('eval-log'), J({ row: row['build-log'], inc: o.evidence.incomplete }));
  const all = await harnessOverview({ home: h, now: NOW });
  ok('without a cap nothing is marked incomplete', J(all.evidence.incomplete) === '[]' && all.evidence.logs.every((l) => !l.incomplete), J(all.evidence.incomplete));
}
{
  const h = freshHome('acs-harness-cover-');
  writeIn(h, `${logs}/build-log.jsonl`, [{ ts: ago(40), branch: 'old' }, { ts: ago(20), branch: 'old' }, { ts: ago(1), branch: 'recent' }]);
  const o = await harnessOverview({ home: h, now: NOW, maxRecords: 2 });
  ok('a capped log whose kept records reach before the window start is complete for the window', o.evidence.logs.find((l) => l.key === 'build-log').incomplete === false
    && o.evidence.builds.count === 1, J(o.evidence.logs[0]));
}

console.log('\nthe capped reader closes its file');
{
  const h = freshHome('acs-harness-fd-');
  const big = writeIn(h, 'big.jsonl', Array.from({ length: 20000 }, (_, i) => ({ ts: ago(1), i, pad: 'x'.repeat(40) })));
  const fds = () => fs.readdirSync('/dev/fd').length;
  const before = fds();
  for (let n = 0; n < 5; n++) {
    for await (const { record } of records(big, { onSkip: () => {} })) { if (record.i === 3) break; }
  }
  const meta = {};
  let seen = 0;
  for await (const _ of records(big, { max: 2, meta, onSkip: () => {} })) seen++;
  await new Promise((r) => setTimeout(r, 50));
  ok('stopping early and reading capped leave no file open', fds() <= before, `${before} → ${fds()}`);
  ok('…and a capped read yields the newest records only', seen === 2 && meta.capped === true && meta.records === 2, J(meta));
  const dir = path.join(h, 'not-a-file.jsonl');
  fs.mkdirSync(dir);
  let threw = false;
  try { for await (const _ of records(dir, { max: 5, onSkip: () => {} })) { /* none */ } } catch { threw = true; }
  await new Promise((r) => setTimeout(r, 50));
  ok('a failed read throws and leaves no file open', threw && fds() <= before, `${threw} ${fds()}`);
}

console.log('\nfield reports are bounded');
{
  const h = freshHome('acs-harness-reports-');
  const dir = path.join(h, '.agent-config-studio', 'field-reports');
  const report = (date, id, cause) => writeIn(h, `.agent-config-studio/field-reports/${date}-${id}.json`, J({ id: `${date}-${id}`, ts: `${date}T10:00:00.000Z`, what: 'x', cause, reask: false, branch: 'b' }));
  report('2026-06-10', 'a', 'rule-gap');
  report('2026-06-12', 'b', 'tool-bug');
  report('2026-06-14', 'c', 'rule-conflict');
  // A file dated long before the window is never opened: a directory under that name would fail any open.
  fs.mkdirSync(path.join(dir, '2025-01-01-old.json'));
  const r = await loopReport({ since: new Date(NOW - 14 * 86400000), now: NOW, home: h, scanTranscripts: false, max: 1 });
  ok('a limit of one opens the newest report only and says more were left', r.logs['field-reports'].records === 1 && r.logs['field-reports'].capped === true
    && J(Object.keys(r.branches[0]?.causes || {})) === '["rule-conflict"]', J({ logs: r.logs['field-reports'], b: r.branches }));
  const all = await loopReport({ since: new Date(NOW - 14 * 86400000), now: NOW, home: h, scanTranscripts: false, max: 50 });
  ok('…a limit above the count reads all of them, not capped', all.logs['field-reports'].records === 3 && all.logs['field-reports'].capped === false, J(all.logs['field-reports']));
  const o = await harnessOverview({ home: h, now: NOW, maxRecords: 1 });
  ok('the overview marks capped field reports', o.evidence.logs.find((l) => l.key === 'field-reports').capped === true && o.evidence.incomplete.includes('field-reports'), J(o.evidence.logs));
}

console.log('\nan unreadable eval log');
{
  const h = freshHome('acs-harness-evaldir-');
  writeIn(h, `${logs}/build-log.jsonl`, [{ ts: ago(1), branch: 'b' }]);
  fs.mkdirSync(path.join(h, logs, 'eval-log.jsonl'));
  let o = null, err = null;
  try { o = await harnessOverview({ home: h, now: NOW }); } catch (e) { err = e; }
  ok('the overview still answers', o && !err, err?.message);
  ok('…with roles, instructions, packs and the other counts intact', Array.isArray(o?.roles?.roles) && o.instructions.files.length > 0 && Array.isArray(o.sources.packs)
    && o.evidence.builds.count === 1, J(o?.evidence?.builds));
  ok('…and eval counts and the latest run marked unavailable with the reason', o?.evidence.reviewEvals.unavailable === true && /could not be read/.test(o.evidence.reviewEvals.why)
    && o.results.latestReviewEval?.unavailable === true && o.evidence.logs.find((l) => l.key === 'eval-log').why, J({ e: o?.evidence.reviewEvals, l: o?.results.latestReviewEval }));
}

console.log('\nskills and instruction files follow the installer’s homes');
{
  const h = freshHome('acs-harness-codex-');
  const codex = path.join(h, 'elsewhere', 'codex-home');
  writeIn(codex, 'skills/build/SKILL.md', '---\nname: build\n---\n');
  writeIn(codex, 'AGENTS.md', 'codex agreement');
  process.env.CODEX_HOME = codex;
  const o = await harnessOverview({ home: h, now: NOW });
  delete process.env.CODEX_HOME;
  const codexSkill = o.instructions.skills.find((s) => s.name === 'build' && s.harness === 'codex');
  ok('a Codex skill under a nondefault CODEX_HOME is found there', codexSkill?.installed.exists === true && codexSkill.installed.path === path.join(codex, 'skills', 'build', 'SKILL.md'), J(codexSkill));
  const codexFiles = o.instructions.files.filter((f) => f.harness === 'codex');
  ok('…Codex’s instruction file is read from that home, listed once', codexFiles.length === 1 && codexFiles[0].exists && codexFiles[0].path === path.join(codex, 'AGENTS.md'), J(codexFiles));
  ok('no Antigravity skill rows on a machine without Antigravity', !o.instructions.skills.some((s) => s.harness === 'agy'));
}
{
  const h = freshHome('acs-harness-agy-');
  writeIn(h, '.gemini/config/skills/build/SKILL.md', '---\nname: build\n---\n');
  writeIn(h, '.gemini/AGENTS.md', 'agreement only');
  const o = await harnessOverview({ home: h, now: NOW });
  const agySkill = o.instructions.skills.find((s) => s.name === 'build' && s.harness === 'agy');
  ok('an Antigravity-only install lists its loop skill, sourced from Claude’s', agySkill?.installed.exists === true && agySkill.source.display === 'packs/build/skills/claude/build/SKILL.md', J(agySkill));
  const agyFiles = o.instructions.files.filter((f) => f.harness === 'agy');
  ok('Antigravity shows its guide and its working agreement; only the agreement is there', agyFiles.length === 2 && agyFiles.find((f) => f.kind === 'agreement')?.exists === true
    && agyFiles.find((f) => f.kind === 'instructions')?.exists === false && agyFiles.find((f) => f.kind === 'agreement').display === '~/.gemini/AGENTS.md', J(agyFiles));
}

console.log('\nCursor’s row says what its hook delivers');
{
  // The model guide's hook check reads this process's home (lib/paths.js), so this case uses it.
  const runtime = path.join(home, '.agent-config-studio', 'cursor', 'hooks');
  const none = await harnessOverview({ now: NOW });
  const cursorOf = (o) => o.instructions.files.find((f) => f.harness === 'cursor');
  ok('no hook: not delivered, no note', J(cursorOf(none).delivery) === J({ hook: 'missing', note: 'none' }), J(cursorOf(none).delivery));
  const launcher = writeIn(runtime, 'session-context', '#!/bin/sh\n');
  fs.chmodSync(launcher, 0o755);
  writeIn(runtime, 'session-context.mjs', '// acs:cursor-local-note\n');
  writeIn(runtime, 'cursor-note.md', 'installed note');
  writeIn(home, '.cursor/hooks.json', J({ version: 1, hooks: { sessionStart: [{ command: shellCommand(launcher) }] } }));
  const noAgreement = await harnessOverview({ now: NOW });
  ok('a current hook but no Claude CLAUDE.md: it serves nothing, and says why', J(cursorOf(noAgreement).delivery) === J({ hook: 'current', agreement: 'missing', note: 'none' }), J(cursorOf(noAgreement).delivery));
  const agreement = writeIn(home, '.claude/CLAUDE.md', 'the agreement');
  const installed = await harnessOverview({ now: NOW });
  ok('a current hook with no local note: the installed note is what it serves', cursorOf(installed).delivery.hook === 'current' && cursorOf(installed).delivery.agreement === 'ok' && cursorOf(installed).delivery.note === 'installed'
    && cursorOf(installed).delivery.notePath === '~/.agent-config-studio/cursor/hooks/cursor-note.md' && !cursorOf(installed).delivery.localRefused && cursorOf(installed).exists === false, J(cursorOf(installed)));
  const elsewhere = writeIn(home, 'notes/elsewhere.md', 'linked');
  fs.mkdirSync(path.join(home, '.cursor'), { recursive: true });
  fs.symlinkSync(elsewhere, path.join(home, '.cursor', 'acs-note.md'));
  const linked = await harnessOverview({ now: NOW });
  ok('a linked local note is refused, as the hook refuses it: the installed note is served and the refusal named', cursorOf(linked).delivery.note === 'installed' && /symbolic link/.test(cursorOf(linked).delivery.localRefused || ''), J(cursorOf(linked).delivery));
  fs.rmSync(path.join(home, '.cursor', 'acs-note.md'));
  fs.linkSync(elsewhere, path.join(home, '.cursor', 'acs-note.md'));
  const hard = await harnessOverview({ now: NOW });
  ok('…and so is a local note with another hard link', cursorOf(hard).delivery.note === 'installed' && /hard links/.test(cursorOf(hard).delivery.localRefused || ''), J(cursorOf(hard).delivery));
  fs.rmSync(path.join(home, '.cursor', 'acs-note.md'));
  writeIn(home, '.cursor/acs-note.md', 'local');
  const local = await harnessOverview({ now: NOW });
  ok('…with a plain local note: that one', cursorOf(local).delivery.note === 'local' && cursorOf(local).exists === true, J(cursorOf(local).delivery));
  fs.rmSync(agreement);
  ok('removing CLAUDE.md again: nothing is claimed delivered, local note or not', (await harnessOverview({ now: NOW })).instructions.files.find((f) => f.harness === 'cursor').delivery.note === 'none');
  writeIn(runtime, 'session-context.mjs', '// older script\n');
  const old = await harnessOverview({ now: NOW });
  ok('an older hook script: needs an update, nothing claimed delivered', J(cursorOf(old).delivery) === J({ hook: 'update', note: 'none' }), J(cursorOf(old).delivery));
}

console.log('\na workflow is installed only when the part that runs it is');
{
  const h = freshHome('acs-harness-parts-');
  writeIn(h, '.agent-config-studio/packs/state.json', J({ version: 1, packs: {
    cursor: { version: '1.0.0', parts: { 'turn-count': {} } },
    'review-gate': { version: '1.0.0', parts: { 'agent-guard': {} } },
    flag: { version: '1.0.0', parts: { 'codex-report-access': {} } },
    pr: { version: '1.0.0', parts: { instructions: {} } },
    build: { version: '1.0.0', parts: { build: {} } },
    worktree: { version: '1.0.0', parts: { worktree: {} } },
    advisor: { version: '1.0.0', parts: {} },
  } }));
  const wf = Object.fromEntries((await harnessOverview({ home: h, now: NOW })).workflow.packs.map((p) => [p.id, p.installed]));
  ok('Cursor turn counting alone, the review gate’s agent guard alone, Flag’s report access alone, PR’s instructions alone: not installed',
    wf.cursor === false && wf['review-gate'] === false && wf.flag === false && wf.pr === false, J(wf));
  ok('…the skill part, or the worktree part, is', wf.build === true && wf.worktree === true && wf.advisor === false, J(wf));
  writeIn(h, '.agent-config-studio/packs/state.json', J({ version: 1, packs: { cursor: { version: '1.0.0', parts: { 'session-context': {}, 'turn-count': {} } } } }));
  ok('Cursor with its session part: installed', (await harnessOverview({ home: h, now: NOW })).workflow.packs.find((p) => p.id === 'cursor').installed === true);
}

console.log('\nCLIs added on Models are listed');
{
  // As Models → Add a CLI leaves it: the CLI's home is an edit root, and the list names it.
  const kiroHome = path.join(home, 'kiro');
  writeIn(home, 'kiro/RULES.md', 'kiro rules');
  writeIn(home, '.agent-config-studio/roots.json', J({ version: 1, roots: [{ id: 'kiro', label: 'Kiro', path: kiroHome, access: 'edit' }] }));
  writeIn(home, '.agent-config-studio/harnesses.json', J({ version: 1, harnesses: [{ key: 'kiro', label: 'Kiro', home: kiroHome, file: 'RULES.md' }] }));
  const o = await harnessOverview({ now: NOW });
  const kiro = o.instructions.files.find((f) => f.label === 'Kiro');
  ok('an added CLI shows its file at the home and name given, with its size', kiro?.exists === true && kiro.display === '~/kiro/RULES.md' && kiro.bytes === 10 && kiro.source === 'added on Models' && !o.instructions.addedWhy, J(kiro));
  const list = path.join(home, '.agent-config-studio', 'harnesses.json');
  const saved = fs.readFileSync(list, 'utf8');
  fs.writeFileSync(list, '{ broken');
  const broken = await harnessOverview({ now: NOW });
  ok('an unreadable list of added CLIs is unknown, with the reason, and the built-in rows stay', /added on Models are unknown/.test(broken.instructions.addedWhy || '') && broken.instructions.files.some((f) => f.harness === 'claude')
    && !broken.instructions.files.some((f) => f.label === 'Kiro'), J(broken.instructions.addedWhy));
  fs.writeFileSync(list, saved);
}

console.log('\na damaged eval record is not silently dropped');
{
  const h = freshHome('acs-harness-evalcut-');
  writeIn(h, `${logs}/eval-log.jsonl`, `${J({ type: 'eval', ts: ago(3), runId: 'older', family: 'opus', totals: { bugs: 1, caught: 1, missed: 0, clean: 0, falseAlarms: 0, errored: 0 } })}\n{"type":"eval","ts":"${ago(1)}","runId":"new`);
  const o = await harnessOverview({ home: h, now: NOW });
  const row = o.evidence.logs.find((l) => l.key === 'eval-log');
  ok('the skipped line is counted and the log is flagged', o.evidence.skippedLines === 1 && row.skipped === 1 && row.incomplete === true && J(o.evidence.damaged) === '["eval-log"]', J({ row, skipped: o.evidence.skippedLines, damaged: o.evidence.damaged }));
  ok('…and the latest run and the window say they may be missing a record', o.results.latestReviewEval.incomplete === true && /could not be read/.test(o.results.latestReviewEval.why) && o.evidence.reviewEvals.incomplete === true, J(o.results.latestReviewEval));
  const clean = freshHome('acs-harness-evalok-');
  writeIn(clean, `${logs}/eval-log.jsonl`, [{ type: 'eval', ts: ago(1), runId: 'r', family: 'opus' }]);
  const c = await harnessOverview({ home: clean, now: NOW });
  ok('a clean log carries no such flag', !c.results.latestReviewEval.incomplete && J(c.evidence.damaged) === '[]' && !c.evidence.logs.find((l) => l.key === 'eval-log').incomplete);
}

assertRealHomesUnchanged(realBefore, ok);
console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail === 0 ? 0 : 1);
