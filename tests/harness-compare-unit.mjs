/**
 * The comparison's pure parts against invented fixtures: scenario folders and each refusal, scenario readiness,
 * fileAtCommit (base version, refusals, size cap), the writer prompt (context at the base commit, never the answer
 * file or the key; both sides identical but for the instructions), the older answer-key checks, the judge's answer,
 * and every branch of the verdict. HOME is a temp folder before lib/paths.js loads; no model runs.
 */
import fs from 'node:fs';
import path from 'node:path';
import { snapshotRealHomes, assertRealHomesUnchanged } from './real-home.mjs';
import { tempDir } from './fixtures/cleanup.mjs';
import { gitOut, judgeAnswer, makeCases, makeRepo, writeCase, KEY_LINES } from './fixtures/harness-scenarios.mjs';

const realBefore = snapshotRealHomes();
const home = fs.realpathSync(tempDir('acs-harness-unit-'));
process.env.HOME = home;
process.env.ACS_SUITE = 'offline';

let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ok   ${name}`); }
  else { fail++; console.log(`  FAIL ${name}${detail ? ` — ${String(detail).slice(0, 1500)}` : ''}`); }
};
const J = JSON.stringify;
const throwsWith = (fn, status, re) => { try { fn(); return false; } catch (e) { return e.status === status && re.test(e.message); } };

const work = fs.realpathSync(tempDir('acs-harness-work-'));
const repo = makeRepo(path.join(work, 'project'));
const cases = makeCases(path.join(work, 'cases'), repo);

const { changeFolders, listScenarios, readConfig, scenarioId } = await import('../lib/harness-scenarios.js');
const { fileAtCommit } = await import('../lib/worktree.js');
const C = await import('../lib/harness-compare.js');

console.log('\nscenario folders');
{
  ok('a relative path is refused', throwsWith(() => changeFolders({ action: 'add', path: 'cases' }, home), 400, /relative/));
  ok('a missing path is refused', throwsWith(() => changeFolders({ action: 'add', path: path.join(work, 'nope') }, home), 404, /does not exist/));
  const file = path.join(work, 'a-file.txt');
  fs.writeFileSync(file, 'x');
  ok('a file is refused', throwsWith(() => changeFolders({ action: 'add', path: file }, home), 400, /not a folder/));
  const denied = path.join(work, 'node_modules', 'cases');
  makeCases(denied, repo);
  ok('a folder the studio never reads is refused', throwsWith(() => changeFolders({ action: 'add', path: denied }, home), 403, /never reads/));
  const empty = path.join(work, 'empty');
  fs.mkdirSync(path.join(empty, 'notes'), { recursive: true });
  ok('a folder with no scenario is refused', throwsWith(() => changeFolders({ action: 'add', path: empty }, home), 400, /No scenario found/));
  ok('an unknown action is refused', throwsWith(() => changeFolders({ action: 'move', path: cases }, home), 400, /add or remove/));
  ok('nothing was written by a refusal', !fs.existsSync(path.join(home, '.agent-config-studio', 'harness')));
  const link = path.join(work, 'cases-link');
  fs.symlinkSync(cases, link);
  const list = changeFolders({ action: 'add', path: link }, home);
  ok('a folder is stored as its real path', J(list) === J([cases]) && J(readConfig(home).folders) === J([cases]), J(list));
  ok('the same folder twice is refused', throwsWith(() => changeFolders({ action: 'add', path: cases }, home), 409, /already/));
  const extra = [];
  for (let i = 0; i < 9; i++) { const f = path.join(work, `more-${i}`); writeCase(f, 'one', repo); extra.push(f); changeFolders({ action: 'add', path: f }, home); }
  const eleventh = path.join(work, 'more-x');
  writeCase(eleventh, 'one', repo);
  ok('an eleventh folder is refused', throwsWith(() => changeFolders({ action: 'add', path: eleventh }, home), 409, /At most 10/));
  for (const f of extra) changeFolders({ action: 'remove', path: f }, home);
  const cfg = path.join(home, '.agent-config-studio', 'harness', 'config.json');
  fs.writeFileSync(cfg, JSON.stringify({ folders: [cases, denied] }));
  const listed = await listScenarios({ home });
  ok('a denied folder written into the list by hand is shown, never read', listed.folders[1].why === 'This is a folder the studio never reads.' && listed.scenarios.length === 6, JSON.stringify(listed.folders));
  changeFolders({ action: 'remove', path: denied }, home);
  ok('remove takes a folder in the list, and only that', J(readConfig(home).folders) === J([cases]) && throwsWith(() => changeFolders({ action: 'remove', path: eleventh }, home), 404, /not in the list/));
}

console.log('\nscenarios');
const inv = await listScenarios({ home });
const byCase = Object.fromEntries(inv.scenarios.map((s) => [s.caseId, s]));
{
  ok('five comparable cases ready, the sixth listed with its reason', ['case-1', 'case-2', 'case-3', 'case-4', 'case-5'].every((c) => byCase[c]?.ready)
    && byCase['case-6'].ready === false && /not a plain path/.test(byCase['case-6'].why), J(inv.scenarios.map((s) => [s.caseId, s.ready, s.why])));
  ok('subfolders without both files are counted, not listed', inv.folders[0].other === 2 && inv.folders[0].scenarios === 6 && !byCase.notes && !byCase.half, J(inv.folders));
  const s = byCase['case-1'];
  ok('a scenario shows its title, request, base, context names and key line counts, never the repo or key text', s.title === 'Add the widget for case-1' && s.baseSha === repo.base
    && J(s.contextFiles) === J(['src/app.js', 'docs/plan.md']) && J(s.keyLines) === J({ script: 6, judge: 3, expected: 2, checkedHere: 4 }) && s.folder === cases
    && !J(inv).includes(repo.dir) && !J(inv).includes('KEY-TEXT-MARKER'), J(s));
  ok('the id is server-made from the real folder and case', s.id === scenarioId(cases, 'case-1') && /^s-[0-9a-f]{12}$/.test(s.id));
  const bad = path.join(work, 'bad-cases');
  writeCase(bad, 'no-repo', repo, { repo: path.join(work, 'nope') });
  writeCase(bad, 'not-git', repo, { repo: work });
  writeCase(bad, 'bad-sha', repo, { baseSha: 'xyz' });
  writeCase(bad, 'unknown-sha', repo, { baseSha: 'abcdef1234567' });
  writeCase(bad, 'dot-path', repo, { contextFiles: ['src/./app.js'] });
  writeCase(bad, 'abs-path', repo, { contextFiles: ['/etc/hosts'] });
  writeCase(bad, 'nul-path', repo, { contextFiles: ['src/app\0.js'] });
  writeCase(bad, 'backslash', repo, { contextFiles: ['src\\app.js'] });
  writeCase(bad, 'broken-key', repo, {}, '{ not json');
  changeFolders({ action: 'add', path: bad }, home);
  const all = Object.fromEntries((await listScenarios({ home })).scenarios.map((x) => [x.caseId, x]));
  const why = (c) => (all[c].ready ? 'READY' : all[c].why);
  ok('a repo that is not there, or not a git repository', /not a git repository/.test(why('no-repo')) && /not a git repository/.test(why('not-git')), `${why('no-repo')} | ${why('not-git')}`);
  ok('a base that is not a commit id, or not in the repo', /not a commit id/.test(why('bad-sha')) && /not in that project/.test(why('unknown-sha')), `${why('bad-sha')} | ${why('unknown-sha')}`);
  ok('context paths with ., absolute, NUL or a backslash', ['dot-path', 'abs-path', 'nul-path', 'backslash'].every((c) => /not a plain path/.test(why(c))), J(['dot-path', 'abs-path', 'nul-path', 'backslash'].map(why)));
  ok('files that do not parse', /could not be read/.test(why('broken-key')), why('broken-key'));
  changeFolders({ action: 'remove', path: bad }, home);
}

console.log('\nfileAtCommit');
{
  const r = await fileAtCommit(repo.dir, repo.base, 'src/app.js');
  ok('reads the file as it was at the base commit', /BASE-MARKER/.test(r.text) && !/AFTER/.test(r.text) && r.truncated === false && r.commit.startsWith(repo.base.slice(0, 7)), r.text);
  const code = async (...a) => { try { await fileAtCommit(...a); return 'ok'; } catch (e) { return e.code; } };
  ok('refuses .., absolute, NUL and a bad sha before running git', await code(repo.dir, repo.base, '../x') === 'bad-input' && await code(repo.dir, repo.base, '/etc/hosts') === 'bad-input'
    && await code(repo.dir, repo.base, 'a\0b') === 'bad-input' && await code(repo.dir, 'HEAD', 'src/app.js') === 'bad-input' && await code(repo.dir, '--all', 'x') === 'bad-input');
  ok('a file added after the base is missing there', await code(repo.dir, repo.base, 'answers/brief.md') === 'missing');
  const big = await fileAtCommit(repo.dir, repo.base, 'big.txt', { maxBytes: 1000 });
  ok('caps a file at maxBytes and says it was cut', big.truncated === true && big.bytes === 1000 && big.text.length === 1000, `${big.bytes} ${big.truncated}`);
  ok('the working tree and HEAD are untouched', gitOut(repo.dir, 'rev-parse', 'HEAD') === repo.head && gitOut(repo.dir, 'status', '--porcelain') === '');
}

console.log('\nprompts');
const full = (await listScenarios({ home, full: true })).scenarios.find((s) => s.shown.caseId === 'case-1');
{
  const context = await C.loadContext(full);
  const prompts = Object.fromEntries(['current', 'candidate'].map((side) => [side, C.writerPrompt({ instructions: side === 'current' ? 'CURRENT RULES' : 'EDITED RULES', request: full.situation.request, context })]));
  ok('the prompt holds the context at the base commit and the request', /BASE-MARKER/.test(prompts.current) && /Add the widget for case-1/.test(prompts.current) && prompts.current.endsWith(C.WRITER_TASK));
  ok('…never the later version, the answer file, or the key', !/AFTER-BASE-MARKER|ANSWER-FILE-MARKER|KEY-TEXT-MARKER|answers\/brief\.md/.test(prompts.current + prompts.candidate));
  ok('…and no path on this machine', !prompts.current.includes(repo.dir) && !prompts.current.includes(work));
  ok('both sides are identical except the instructions block', prompts.current.replace('CURRENT RULES', 'X') === prompts.candidate.replace('EDITED RULES', 'X'));
  const files = ['big.txt', 'src/app.js', 'gone.md', 'docs/plan.md'];
  const capped = await C.loadContext({ ...full, situation: { ...full.situation, contextFiles: files } }, { fileBytes: 2000, scenarioBytes: 2060 });
  const shape = (c) => J(c.files.map((f) => [f.path, f.truncated, !!f.left, f.missing]));
  ok('per-file and per-scenario caps: the cut file is marked, a missing one recorded, the rest cut at the scenario limit', capped.files[0].truncated && /left out: it passes the 2 KB/.test(capped.files[0].text)
    && !capped.files[1].truncated && capped.files[2].missing === true && capped.files[3].truncated && capped.bytes === 2060, shape(capped));
  const full2 = await C.loadContext({ ...full, situation: { ...full.situation, contextFiles: files } }, { fileBytes: 2000, scenarioBytes: 2000 });
  ok('…once the scenario limit is spent, later files are left out', full2.files.slice(1).every((f) => f.left === true), shape(full2));
  const p = C.writerPrompt({ instructions: 'r', request: 'q', context: { ...capped, files: [...capped.files, full2.files[1]] } });
  ok('…and the prompt says so for each', /left out: the context limit/.test(p) && /\(not in commit /.test(p));
}

console.log('\nolder answer-key checks');
{
  const brief = '# Brief\n\n## OWNS\n- app.js\n\n## CHECKS\nRun node tests/run.mjs offline and tests/widget.test.mjs.\n\n## STOP\nStop on an edit outside OWNS.\n';
  const r = Object.fromEntries(C.runChecks(brief, { lines: KEY_LINES }).map((x) => [x.id, x]));
  ok('patterns on the whole brief, and inside a section it has', r.p1.status === 'met' && r.p2.status === 'met' && !r.p2.note, J([r.p1, r.p2]));
  ok('paths by alias, tests by path', r.p3.status === 'met' && r.p4.status === 'met', J([r.p3, r.p4]));
  ok('a rule type not implemented here, and a pattern that does not compile, are "not checked here"', r.p5.status === 'not checked here' && r.p6.status === 'not checked here' && /does not work here/.test(r.p6.note), J([r.p5, r.p6]));
  ok('judge lines are not script checks', !r.j1 && !r.j2);
  const flat = 'Nothing here. Run node tests/run.mjs. An edit outside owns is a stop.';
  const f = Object.fromEntries(C.runChecks(flat, { lines: KEY_LINES }).map((x) => [x.id, x]));
  ok('no matching heading: the whole brief is checked and the note says so', f.p2.status === 'met' && /No stop heading/.test(f.p2.note) && f.p3.status === 'not met' && /not mentioned: src\/app\.js/.test(f.p3.note), J([f.p2, f.p3]));
  const wrongSection = '## OWNS\nnothing\n\n## Notes\nThe file src/app.js changes.\n';
  ok('a section present but missing the path: not met', C.runChecks(wrongSection, { lines: KEY_LINES }).find((x) => x.id === 'p3').status === 'not met');
}

console.log('\nthe judge’s answer');
{
  const lines = KEY_LINES.filter((l) => l.kind === 'judge' && l.check === 'output');
  const briefs = { current: 'keeps the widget small', candidate: 'the widget, tested' };
  const instructions = { current: 'Keep it small. Name the checks.', candidate: 'Keep it small.\nName   the checks.' };
  const a = C.parseJudge(judgeAnswer({ better: 'X', follows: ['yes', 'partly'] }), { order: { X: 'current', Y: 'candidate' }, lines, briefs, instructions });
  ok('good JSON maps X and Y back to current and your edit', a.better === 'current' && a.sides.current.followsInstructions === 'yes' && a.sides.candidate.followsInstructions === 'partly'
    && J(a.sides.candidate.missed) === '["Name the checks."]' && a.lines[0].current.met === 'yes' && a.confidence === 'medium', J(a));
  const b = C.parseJudge(judgeAnswer({ better: 'X', follows: ['yes', 'partly'] }), { order: { X: 'candidate', Y: 'current' }, lines, briefs, instructions });
  ok('…and the other order maps the other way', b.better === 'candidate' && b.sides.candidate.followsInstructions === 'yes' && b.sides.current.followsInstructions === 'partly', J(b.sides));
  const fenced = C.parseJudge('```json\n' + judgeAnswer({ better: 'same' }) + '\n```', { order: { X: 'current', Y: 'candidate' }, lines, briefs });
  ok('a single json fence is accepted; same stays same', fenced.better === 'same');
  const unverified = C.parseJudge(judgeAnswer({ quote: 'words in neither brief' }), { order: { X: 'current', Y: 'candidate' }, lines, briefs });
  ok('a yes whose quote is not in that brief becomes unclear, with a note', unverified.lines.every((l) => l.current.met === 'unclear' && l.candidate.met === 'unclear') && unverified.notes.length === 4, J(unverified.lines[0]));
  const spaced = C.parseJudge(judgeAnswer({ quote: 'keeps   the\nwidget' }), { order: { X: 'current', Y: 'candidate' }, lines, briefs });
  ok('…whitespace is collapsed before the quote is looked for', spaced.lines[0].current.met === 'yes' && spaced.lines[0].candidate.met === 'unclear');
  const fails = (raw) => { try { C.parseJudge(raw, { order: { X: 'current', Y: 'candidate' }, lines, briefs }); return null; } catch (e) { return e.message; } };
  ok('bad JSON, prose around it, a missing point or a bad value are errors', /not valid JSON/.test(fails('{ nope')) && /not one JSON object/.test(fails('Here: {}'))
    && /j2 is not answered/.test(fails(judgeAnswer({ lines: ['j1'] }))) && /better, why or confidence/.test(fails(judgeAnswer({ better: 'Z' }))), J([fails('{ nope'), fails(judgeAnswer({ lines: ['j1'] }))]));
}

console.log('\nthe verdict');
{
  const rows = (n, total = 3) => Array.from({ length: total }, (_, i) => ({ status: i < n ? 'met' : 'not met' }));
  const judge = ({ cur = 'yes', cand = 'yes', better = 'same', jc = 1, jk = 1 } = {}) => ({
    sides: { current: { followsInstructions: cur }, candidate: { followsInstructions: cand } }, better,
    lines: [0, 1].map((i) => ({ current: { met: i < jc ? 'yes' : 'no' }, candidate: { met: i < jk ? 'yes' : 'no' } })),
  });
  const v = (o) => C.verdictOf(o).verdict;
  ok('error when a call failed', v({ error: true, checks: { current: rows(1), candidate: rows(1) }, judge: judge() }) === 'error' && v({ checks: null, judge: null }) === 'error');
  ok('better when only the judge prefers the edit', v({ checks: { current: rows(1), candidate: rows(1) }, judge: judge({ better: 'candidate' }) }) === 'better');
  const olderOnly = C.verdictOf({ checks: { current: rows(1), candidate: rows(2) }, judge: judge() });
  ok('older checks alone never decide: only they favor the edit → no clear difference, with a note', olderOnly.verdict === 'no clear difference' && olderOnly.note === C.OLDER_ONLY, J(olderOnly));
  const olderOnlyBack = C.verdictOf({ checks: { current: rows(2), candidate: rows(1) }, judge: judge({ better: 'unclear' }) });
  ok('…the reverse, with an unclear judge preference, is no clear difference too', olderOnlyBack.verdict === 'no clear difference' && olderOnlyBack.note === C.OLDER_ONLY, J(olderOnlyBack));
  const against = C.verdictOf({ checks: { current: rows(2), candidate: rows(1) }, judge: judge({ better: 'candidate' }) });
  ok('older checks against the verdict: better stays better, with a note', against.verdict === 'better' && against.note === C.OLDER_AGAINST, J(against));
  const agreeing = C.verdictOf({ checks: { current: rows(1), candidate: rows(2) }, judge: judge({ better: 'candidate' }) });
  ok('older checks that agree carry no note', agreeing.verdict === 'better' && !agreeing.note, J(agreeing));
  ok('better when only expected points improve', v({ checks: { current: rows(1), candidate: rows(1) }, judge: judge({ jk: 2 }) }) === 'better');
  ok('better when only instruction-following improves', v({ checks: { current: rows(1), candidate: rows(1) }, judge: judge({ cur: 'partly' }) }) === 'better');
  ok('worse, the other way round', v({ checks: { current: rows(1), candidate: rows(1) }, judge: judge({ cand: 'no', better: 'current' }) }) === 'worse');
  ok('mixed when parts favor each side', v({ checks: { current: rows(1), candidate: rows(1) }, judge: judge({ jk: 2, better: 'current' }) }) === 'mixed');
  ok('older checks for the edit and the judge for current: worse, not mixed', v({ checks: { current: rows(1), candidate: rows(2) }, judge: judge({ better: 'current' }) }) === 'worse');
  ok('no clear difference when nothing favors either, unclear preference included', v({ checks: { current: rows(1), candidate: rows(1) }, judge: judge({ better: 'unclear' }) }) === 'no clear difference');
  const parts = C.verdictOf({ checks: { current: rows(1), candidate: rows(2) }, judge: judge({ better: 'current' }) }).parts;
  ok('each part is reported', J(parts) === J({ checks: 'candidate', expected: 'same', instructions: 'same', preference: 'current' }), J(parts));
}

console.log('\nthe judge’s model');
{
  const runnable = [{ family: 'opus', id: 'claude-opus-5-5' }, { family: 'sonnet', id: 'claude-sonnet-5' }];
  const roles = path.join(home, '.agent-config-studio', 'roles.json');
  fs.mkdirSync(path.dirname(roles), { recursive: true });
  fs.writeFileSync(roles, J({ version: 2, roles: { judge: { use: ['sol', 'opus'], effort: 'xhigh' }, reviewer: { use: ['sonnet'] } } }));
  const a = C.chooseJudge('sonnet', runnable, home);
  ok('the first runnable family in the judge role, skipping one this machine cannot run, with that role’s effort', a.family === 'opus' && a.effort === 'xhigh' && /judge role/.test(a.why), J(a));
  const b = C.chooseJudge('opus', runnable, home);
  ok('never the writer’s family: the reviewer role is next', b.family === 'sonnet' && /reviewer role/.test(b.why), J(b));
  fs.writeFileSync(roles, J({ version: 2, roles: { judge: { use: ['sol'] } } }));
  const none = C.chooseJudge('opus', runnable, home);
  ok('none available: refused in plain words', /^No second model is available to judge;/.test(none.error || ''), J(none));
  fs.writeFileSync(roles, '{ broken');
  ok('an unreadable roles file: refused with the reason', /^No second model is available to judge;.*could not be read/.test(C.chooseJudge('opus', runnable, home).error || ''));
  fs.rmSync(roles);
}

assertRealHomesUnchanged(realBefore, ok);
console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail === 0 ? 0 : 1);
