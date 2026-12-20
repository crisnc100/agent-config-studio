/**
 * The comparison engine against the PR review's findings, with invented fixtures and stub runners: isolated calls
 * (argv), answers listed as context, judge choice past paused models, efforts each model takes, empty briefs, a
 * failed write stopping the whole run before the lock is let go, judge answers that lack evidence, full-quote
 * checks, duplicate ids, file names inside longer names, regex flags, git failures that are not missing files,
 * key line counts, and the order calls run in. HOME is a temp folder before lib/paths.js loads; no model runs.
 */
import fs from 'node:fs';
import path from 'node:path';
import { snapshotRealHomes, assertRealHomesUnchanged } from './real-home.mjs';
import { tempDir } from './fixtures/cleanup.mjs';
import { gitOut, judgeAnswer, makeCases, makeRepo, writeCase, KEY_LINES } from './fixtures/harness-scenarios.mjs';

const realBefore = snapshotRealHomes();
const home = fs.realpathSync(tempDir('acs-harness-fixes-'));
process.env.HOME = home;
process.env.ACS_SUITE = 'offline';

let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ok   ${name}`); }
  else { fail++; console.log(`  FAIL ${name}${detail ? ` — ${String(detail).slice(0, 1500)}` : ''}`); }
};
const J = JSON.stringify;
const write = (rel, text) => { const f = path.join(home, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };
const tick = () => new Promise((r) => setTimeout(r, 5));

const work = fs.realpathSync(tempDir('acs-harness-fixes-work-'));
const repo = makeRepo(path.join(work, 'project'));
const cases = makeCases(path.join(work, 'cases'), repo);
write('.claude/CLAUDE.md', 'CURRENT RULES\nName the checks.\n');
const rolesFile = write('.agent-config-studio/roles.json', J({ version: 2, roles: { judge: { use: ['opus'] } } }));

const { HARNESSES, composeArgv } = await import('../lib/harness.js');
const { changeFolders, listScenarios } = await import('../lib/harness-scenarios.js');
const { fileAtCommit } = await import('../lib/worktree.js');
const C = await import('../lib/harness-compare.js');
changeFolders({ action: 'add', path: cases }, home);
const installed = () => ({ installed: true, binary: '/bin/false' });
const idOf = async (caseId) => (await listScenarios({ home })).scenarios.find((s) => s.caseId === caseId).id;

console.log('\nisolated calls');
{
  const iso = composeArgv(HARNESSES.claude, { model: 'm', toolless: true, isolated: true });
  const has = (a, seq) => a.some((_, i) => seq.every((x, j) => a[i + j] === x));
  ok('an isolated turn: no tools, no MCP, no settings sources, no session kept, and never --bare',
    has(iso, ['--tools', '']) && iso.includes('--strict-mcp-config') && iso.includes('--setting-sources=') && iso.includes('--no-session-persistence') && !iso.includes('--bare'), J(iso));
  const plain = composeArgv(HARNESSES.claude, { model: 'm', toolless: true });
  ok('…while a plain tool-less turn (Describe, Assist) is unchanged', !plain.includes('--setting-sources=') && !plain.includes('--no-session-persistence'), J(plain));
  let threw = null;
  try { composeArgv(HARNESSES.claude, { model: 'm', isolated: true }); } catch (e) { threw = e.message; }
  ok('isolated without tool-less is refused (the init gate checks it as tool-less)', /also tool-less/.test(threw || ''), threw);
  threw = null;
  try { composeArgv(HARNESSES.grok, { model: 'm', toolless: true, isolated: true }); } catch (e) { threw = e.message; }
  ok('a CLI with no isolated mode refuses', /no isolated mode/.test(threw || ''), threw);
  const prompt = C.writerPrompt({ instructions: 'R', request: 'Q', context: { sha: 'a'.repeat(40), files: [] } });
  ok('the writer prompt says to use only the instructions given', /Use only the instructions given in this message\./.test(prompt));
  ok('…and so does the judge prompt', /Use only the instructions given in this message\./.test(C.judgePrompt({ request: 'Q', contextNames: [], sides: { X: { instructions: 'a', brief: 'b' }, Y: { instructions: 'c', brief: 'd' } }, lines: [] })));
}

console.log('\nan answer listed as context');
{
  writeCase(cases, 'leaky', repo, { contextFiles: ['src/app.js', 'answers/old.md'], answerFiles: ['answers/old.md'] });
  const full = (await listScenarios({ home, full: true })).scenarios.find((s) => s.shown.caseId === 'leaky');
  ok('a scenario naming a file both as context and as an answer is not ready', full.shown.ready === false && /both as a file the writers get and as an answer/.test(full.shown.why), full.shown.why);
  let err = null;
  const situation = JSON.parse(fs.readFileSync(path.join(cases, 'leaky', 'situation.json'), 'utf8'));
  try { await C.loadContext({ repo: repo.dir, situation }); } catch (e) { err = e; }
  ok('…and loading its context refuses before reading anything', err?.code === 'answer-in-context', err?.message);
  fs.rmSync(path.join(cases, 'leaky'), { recursive: true });
}

console.log('\nkey ids');
{
  writeCase(cases, 'dup-script', repo, {}, { lines: [...KEY_LINES, { ...KEY_LINES[0] }] });
  writeCase(cases, 'no-id', repo, {}, { lines: [...KEY_LINES, { kind: 'script', text: 'x', rule: { type: 'paths', paths: ['a.js'] } }] });
  writeCase(cases, 'dup-judge', repo, {}, { lines: [...KEY_LINES, { ...KEY_LINES[6], text: 'another' }] });
  const all = Object.fromEntries((await listScenarios({ home })).scenarios.map((s) => [s.caseId, s]));
  ok('a key repeating a script id is not ready', all['dup-script'].ready === false && /uses the id "p1" twice/.test(all['dup-script'].why), all['dup-script'].why);
  ok('a script line with no id is not ready', all['no-id'].ready === false && /has no id/.test(all['no-id'].why), all['no-id'].why);
  ok('a key repeating an expected point id is not ready', all['dup-judge'].ready === false && /"j1" twice/.test(all['dup-judge'].why), all['dup-judge'].why);
  for (const c of ['dup-script', 'no-id', 'dup-judge']) fs.rmSync(path.join(cases, c), { recursive: true });
}

console.log('\nkey line counts');
{
  const s = (await listScenarios({ home })).scenarios.find((x) => x.caseId === 'case-1');
  const runs = C.runChecks('anything', { lines: KEY_LINES }).filter((r) => r.status !== 'not checked here').length;
  ok('the listing counts the expected points the judge is asked about, apart from all judge lines', s.keyLines.expected === 2 && s.keyLines.judge === 3, J(s.keyLines));
  ok('…and counts only the older checks that actually run here, as the comparison runs them', s.keyLines.checkedHere === runs && runs === 4, `${s.keyLines.checkedHere} vs ${runs}`);
}

console.log('\nfile names');
{
  const line = (paths, aliases) => ({ lines: [{ id: 'x', kind: 'script', text: 't', rule: { type: 'paths', paths, ...(aliases ? { aliases } : {}) } }] });
  const met = (brief, paths, aliases) => C.runChecks(brief, line(paths, aliases))[0].status === 'met';
  const app = [['src/app.js'], { 'src/app.js': ['app.js'] }];
  ok('a longer name holding the alias does not count', !met('Edit src/otherapp.js.', ...app) && !met('See app.js.bak', ...app) && !met('my-app.js', ...app) && !met('app.json', ...app));
  ok('a backup, a longer extension or a similarly named test does not count', !met('Run tests/widget.test.mjs.bak', ['tests/widget.test.mjs']) && !met('Run tests/widget.test.mjs2', ['tests/widget.test.mjs'])
    && !met('Run mytests/widget.test.mjs', ['tests/widget.test.mjs']) && !met('Run x/tests/widget.test.mjs', ['tests/widget.test.mjs']));
  ok('the name in Markdown, quotes, a command or at a sentence end counts', met('Edit `src/app.js`.', ...app) && met('(app.js)', ...app) && met('node tests/widget.test.mjs.', ['tests/widget.test.mjs'])
    && met('Run "./tests/widget.test.mjs", then stop', ['tests/widget.test.mjs']) && met('- lib/app.js: change it', ...app) && met('tests/widget.test.mjs', ['tests/widget.test.mjs']));
}

console.log('\nregex flags');
{
  const rule = (flags) => ({ lines: [{ id: 'x', kind: 'script', text: 't', rule: { type: 'patterns', all: [['ABC']], ...(flags === undefined ? {} : { flags }) } }] });
  const one = (flags) => C.runChecks('abc', rule(flags))[0];
  ok('no flags: case is ignored', one(undefined).status === 'met');
  ok('explicit empty flags keep case: not met', one('').status === 'not met');
  ok('a flag outside i, m, s and u is not checked here, never case-insensitive', one('g').status === 'not checked here' && one('gm').status === 'not checked here' && one(5).status === 'not checked here', J(one('g')));
}

console.log('\ngit failures are not missing files');
{
  const broken = makeRepo(path.join(work, 'broken'));
  const objectFile = (sha) => path.join(broken.dir, '.git', 'objects', sha.slice(0, 2), sha.slice(2));
  const blob = gitOut(broken.dir, 'rev-parse', `${broken.base}:docs/plan.md`);
  fs.rmSync(objectFile(blob));
  const code = async (...a) => { try { await fileAtCommit(...a); return 'ok'; } catch (e) { return e.code; } };
  ok('a file whose object cannot be read is a read failure, not missing', await code(broken.dir, broken.base, 'docs/plan.md') === 'read-failed');
  ok('…a file not in the commit is still missing', await code(broken.dir, broken.base, 'answers/brief.md') === 'missing' && await code(broken.dir, broken.base, 'src') === 'missing');
  const tree = gitOut(broken.dir, 'rev-parse', `${broken.base}^{tree}`);
  fs.rmSync(objectFile(tree));
  ok('a commit whose tree cannot be read is a read failure', await code(broken.dir, broken.base, 'src/app.js') === 'read-failed');
  writeCase(cases, 'broken-repo', broken, {});
  const full = (await listScenarios({ home, full: true })).scenarios.find((s) => s.shown.caseId === 'broken-repo');
  let err = null;
  try { await C.loadContext(full); } catch (e) { err = e; }
  ok('…and loading context stops there instead of calling the file absent', err?.code === 'read-failed', err?.message);
  fs.rmSync(path.join(cases, 'broken-repo'), { recursive: true });
  const ok2 = await fileAtCommit(repo.dir, repo.base, 'big.txt', { maxBytes: 1000 });
  ok('a long file is still cut at the cap', ok2.truncated && ok2.bytes === 1000);
}

console.log('\nthe judge’s answer: evidence');
{
  const lines = KEY_LINES.filter((l) => l.kind === 'judge' && l.check === 'output');
  const briefs = { current: 'keeps the widget small', candidate: 'keeps the widget small' };
  const instructions = { current: 'Keep it small.', candidate: 'Keep it small. Name the checks.' };
  const order = { X: 'current', Y: 'candidate' };
  const answer = (sides, extra = {}) => J({ sides, lines: ['j1', 'j2'].map((id) => ({ id, X: { met: 'yes', quote: 'widget' }, Y: { met: 'yes', quote: 'widget' } })), better: 'same', why: 'w', confidence: 'low', ...extra });
  const fails = (raw) => { try { C.parseJudge(raw, { order, lines, briefs, instructions }); return null; } catch (e) { return e.message; } };
  ok('a no with no missed list is unusable', /gives no list of missed rules/.test(fails(answer({ X: { followsInstructions: 'yes' }, Y: { followsInstructions: 'no' } })) || ''));
  ok('a partly whose rule is invented or paraphrased is unusable', /none of the rules it names/.test(fails(answer({ X: { followsInstructions: 'yes', missed: [] }, Y: { followsInstructions: 'partly', missed: ['Always list the checks.'] } })) || '')
    && /none of the rules it names/.test(fails(answer({ X: { followsInstructions: 'partly', missed: ['Name the checks.'] }, Y: { followsInstructions: 'yes', missed: [] } })) || ''));
  const kept = C.parseJudge(answer({ X: { followsInstructions: 'yes', missed: [] }, Y: { followsInstructions: 'no', missed: ['Name the checks.', 'Invented rule.'] } }), { order, lines, briefs, instructions });
  ok('a rule found word for word is kept, an invented one beside it dropped with a note', kept.sides.candidate.followsInstructions === 'no' && J(kept.sides.candidate.missed) === '["Name the checks."]' && kept.notes.some((n) => /1 missed rule/.test(n)), J(kept));
  const v = C.verdictOf({ checks: { current: [], candidate: [] }, judge: kept });
  ok('…so a downgrade with evidence still counts', v.verdict === 'worse', J(v));
  ok('an expected point answered twice, or one not asked, is unusable',
    /answered twice/.test(fails(J({ ...JSON.parse(answer({ X: { followsInstructions: 'yes' }, Y: { followsInstructions: 'yes' } })), lines: [{ id: 'j1', X: { met: 'yes', quote: 'widget' }, Y: { met: 'yes', quote: 'widget' } }, { id: 'j1', X: { met: 'no' }, Y: { met: 'no' } }, { id: 'j2', X: { met: 'no' }, Y: { met: 'no' } }] })) || '')
    && /which was not asked/.test(fails(J({ ...JSON.parse(answer({ X: { followsInstructions: 'yes' }, Y: { followsInstructions: 'yes' } })), lines: [{ id: 'j1', X: { met: 'no' }, Y: { met: 'no' } }, { id: 'j2', X: { met: 'no' }, Y: { met: 'no' } }, { id: 'j9', X: { met: 'no' }, Y: { met: 'no' } }] })) || ''));
  const long = 'w'.repeat(400);
  const b2 = { current: `${long} end`, candidate: `${long} end` };
  const q = (quote) => J({ sides: { X: { followsInstructions: 'yes' }, Y: { followsInstructions: 'yes' } }, lines: ['j1', 'j2'].map((id) => ({ id, X: { met: 'yes', quote }, Y: { met: 'yes', quote: 'end' } })), better: 'same', why: 'w', confidence: 'low' });
  const cut = C.parseJudge(q(`${long} INVENTED`), { order, lines, briefs: b2, instructions });
  ok('a quote whose first 400 characters are in the brief but whose rest is not is unclear', cut.lines[0].current.met === 'unclear', J(cut.lines[0].current).slice(0, 200));
  const whole = C.parseJudge(q(`${long} end`), { order, lines, briefs: b2, instructions });
  ok('…a long quote found whole is a yes, stored shortened', whole.lines[0].current.met === 'yes' && whole.lines[0].current.quote.length === 400);
}

console.log('\nthe judge’s model: pauses and efforts');
{
  const runnable = [{ family: 'opus', id: 'claude-opus-5-5', efforts: ['low', 'high'] }, { family: 'sonnet', id: 'claude-sonnet-5', efforts: ['low', 'medium', 'high'] }, { family: 'fable', id: 'claude-fable-5-1', efforts: [] }];
  fs.writeFileSync(rolesFile, J({ version: 2, roles: { judge: { use: ['opus', 'sonnet'], effort: 'high' }, reviewer: { use: ['fable'] } } }));
  const paused = write('.agent-config-studio/paused.json', J({ version: 1, paused: [{ name: 'opus' }] }));
  const a = C.chooseJudge('haiku', runnable, home);
  ok('a paused family is passed over, as the roles resolver does', a.family === 'sonnet' && a.effort === 'high', J(a));
  fs.writeFileSync(paused, J({ version: 1, paused: [{ name: 'claude' }] }));
  const b = C.chooseJudge('haiku', runnable, home);
  ok('a paused account leaves no judge from these roles, and says so', /^No second model is available to judge;/.test(b.error || ''), J(b));
  fs.rmSync(paused);
  fs.writeFileSync(rolesFile, J({ version: 2, roles: { judge: { use: ['opus'], effort: 'xhigh' }, reviewer: { use: ['fable'], effort: 'high' } } }));
  const c = C.chooseJudge('sonnet', runnable, home);
  ok('a judge effort the model does not take runs at its default', c.family === 'opus' && c.effort === '', J(c));
  const d = C.chooseJudge('opus', runnable, home);
  ok('…and so does a model with no effort setting', d.family === 'fable' && d.effort === '', J(d));
}

console.log('\nefforts each model takes');
{
  write('.claude/cache/model-catalog/acct-cc.json', J({ fetchedAt: Date.now(), catalog: { config: { models: [
    { id: 'claude-sonnet-5', name: 'Sonnet 5', thinking: { type: 'effort', effort_options: [{ id: 'low' }, { id: 'high' }] } },
    { id: 'claude-haiku-4-5-20251001', name: 'Haiku 4.5', thinking: { type: 'enabled' } },
  ] } } }));
  const run = C.runnableFamilies(home, { locate: installed });
  const by = Object.fromEntries(run.families.map((f) => [f.family, f.efforts]));
  ok('efforts come from the Claude CLI’s catalog: listed, none, or all when it does not list the model',
    J(by.sonnet) === '["low","high"]' && J(by.haiku) === '[]' && J(by.opus) === '["low","medium","high","xhigh","max"]', J(by));
  fs.writeFileSync(rolesFile, J({ version: 2, roles: { judge: { use: ['opus'], effort: 'high' } } }));
  const cmp = C.createHarnessCompare({ home, locate: installed, runModel: () => { throw new Error('no run'); } });
  const id = await idOf('case-1');
  const plan = (family, effort) => cmp.preview({ scenarioIds: [id], sourceId: 'claude-global', candidateText: 'EDITED\n', family, effort }).then((p) => p, (e) => e);
  const r1 = await plan('sonnet', 'medium');
  ok('an effort the model does not take is refused, naming the ones it does', r1.status === 400 && /takes: low, high/.test(r1.message), r1.message);
  const r2 = await plan('haiku', 'low');
  ok('a model with no effort setting refuses an effort', r2.status === 400 && /no effort setting/.test(r2.message), r2.message);
  const r3 = await plan('haiku', '');
  ok('…and runs at its default with none, recorded as such', r3.writer?.effort === '' && r3.token, J(r3.writer || r3.message));
  fs.rmSync(path.join(home, '.claude', 'cache'), { recursive: true });
}

/** A stub model: every call waits until the test settles it. */
function stubRunner() {
  const calls = [];
  const runModel = (args) => {
    let settle, refuse;
    const done = new Promise((res, rej) => { settle = res; refuse = rej; });
    const c = { args, settle: (text) => settle({ text }), refuse: (m) => refuse(new Error(m)), killed: false, done };
    c.kill = () => { c.killed = true; if (c.onKill) c.onKill(); else c.refuse('killed'); };
    calls.push(c);
    return { done, kill: () => c.kill() };
  };
  return { calls, runModel };
}
const waitFor = async (cond, what) => { for (let i = 0; i < 400 && !cond(); i++) await tick(); if (!cond()) throw new Error(`timed out waiting for ${what}`); };

console.log('\nan empty brief');
{
  fs.writeFileSync(rolesFile, J({ version: 2, roles: { judge: { use: ['opus'] } } }));
  const { calls, runModel } = stubRunner();
  const cmp = C.createHarnessCompare({ home, locate: installed, runModel });
  const plan = await cmp.preview({ scenarioIds: [await idOf('case-1')], sourceId: 'claude-global', candidateText: 'EDITED\n', family: 'sonnet', effort: 'low' });
  const { id } = cmp.start({ token: plan.token });
  await waitFor(() => calls.length === 2, 'two writers');
  calls[0].settle('   \n ');
  calls[1].settle('the widget, tested');
  await cmp.settled();
  const rec = cmp.get(id);
  const sc = rec.scenarios[0];
  ok('a whitespace-only reply is an error for its scenario, and no judge runs', sc.status === 'error' && sc.verdict.verdict === 'error' && calls.length === 2 && /came back empty/.test(sc.error), J(sc).slice(0, 500));
  ok('…the call says why, and the other side’s brief is kept', /replied with nothing/.test(sc.calls.find((c) => c.side === 'current').error || '') && rec.briefs[sc.id].candidate === 'the widget, tested', J(sc.calls));
}

console.log('\na failed write stops the run, and the lock holds until every call has stopped');
{
  const { calls, runModel } = stubRunner();
  const cmp = C.createHarnessCompare({ home, locate: installed, runModel });
  const ids = [await idOf('case-1'), await idOf('case-2')];
  const plan = await cmp.preview({ scenarioIds: ids, sourceId: 'claude-global', candidateText: 'EDITED\n', family: 'sonnet', effort: 'low' });
  const { id } = cmp.start({ token: plan.token });
  await waitFor(() => calls.length === 2, 'two writers');
  // A file where the outputs folder should be: writing the first brief fails.
  fs.writeFileSync(path.join(home, '.agent-config-studio', 'harness', 'comparisons', id, 'outputs'), 'in the way');
  let release;
  calls[1].onKill = () => { release = () => calls[1].refuse('killed'); };
  calls[0].settle('brief one');
  await waitFor(() => calls[1].killed, 'the sibling to be killed');
  await tick(); await tick();
  ok('the running call is killed, no worker takes another task, and the comparison still holds the lock', calls.length === 2 && cmp.running === id, `${calls.length} ${cmp.running}`);
  let refused = null;
  try { await cmp.preview({ scenarioIds: [ids[0]], sourceId: 'claude-global', candidateText: 'EDITED\n', family: 'sonnet', effort: 'low' }); } catch (e) { refused = e; }
  ok('…so a new comparison cannot start beside it', refused?.status === 409, refused?.message);
  release();
  await cmp.settled();
  const rec = cmp.get(id);
  ok('once every call stopped: failed, with the error recorded, and the lock let go', cmp.running === null && rec.status === 'failed' && /ENOTDIR|EEXIST|not a directory|file already exists/i.test(rec.error || ''), J({ status: rec.status, error: rec.error }));
  ok('…no further call was started, and nothing is left waiting or running', calls.length === 2 && rec.scenarios.every((s) => s.status === 'error' && s.calls.every((c) => c.status !== 'waiting' && c.status !== 'running')), J(rec.scenarios.map((s) => [s.status, s.calls.map((c) => c.status)])));
}

console.log('\nthe order calls run in');
{
  const { calls, runModel } = stubRunner();
  const cmp = C.createHarnessCompare({ home, locate: installed, runModel });
  const ids = [await idOf('case-1'), await idOf('case-2')];
  const plan = await cmp.preview({ scenarioIds: ids, sourceId: 'claude-global', candidateText: 'EDITED\n', family: 'sonnet', effort: 'low' });
  ok('the preview says calls are grouped by situation, two at a time, each judge after its two briefs', plan.callsNote === C.CALLS_NOTE && /Two run at a time/.test(plan.callsNote) && /each judge runs once both of its briefs are written/.test(plan.callsNote));
  cmp.start({ token: plan.token });
  const who = (c) => `${c.args.role}:${c.args.prompt.includes('for case-1') ? 'case-1' : 'case-2'}${c.args.role === 'writer' ? (c.args.prompt.includes('EDITED') ? ':edit' : ':current') : ''}`;
  const events = [];
  let most = 0;
  const open = () => calls.filter((c) => !c.finished).length;
  const finish = async (n) => {
    const c = calls[n];
    c.finished = true;
    events.push(`end ${who(c)}`);
    c.settle(c.args.role === 'judge' ? judgeAnswer({ better: 'same' }) : 'the widget, tested');
    const before = calls.length;
    for (let i = 0; i < 20; i++) await tick();
    for (const x of calls.slice(before)) events.push(`start ${who(x)}`);
    most = Math.max(most, open());
  };
  await waitFor(() => calls.length === 2, 'two writers');
  for (const x of calls) events.push(`start ${who(x)}`);
  most = open();
  // case-1's current brief finishes while its other brief is still being written.
  await finish(0);
  ok('a later situation’s writer starts while an earlier one is still being written, as the preview says', who(calls[2]) === 'writer:case-2:current' && !calls[1].finished, J(events));
  await finish(1);
  ok('…and its judge starts as soon as both its briefs are in', who(calls[3]) === 'judge:case-1', J(events));
  await finish(2);
  await finish(3);
  await finish(4);
  await finish(5);
  await cmp.settled();
  const idx = (e) => events.indexOf(e);
  const judgeAfterWriters = ['case-1', 'case-2'].every((sc) => idx(`start judge:${sc}`) > Math.max(idx(`end writer:${sc}:current`), idx(`end writer:${sc}:edit`)));
  ok('each judge starts only after both of its writers finished, never more than two calls at once, six calls in all', judgeAfterWriters && most <= 2 && calls.length === 6, `${most} ${J(events)}`);
}

console.log('\nisolated calls drop an inherited effort override');
{
  const { getHarness, runContained } = await import('../lib/harness.js');
  const out = path.join(work, 'env-seen.jsonl');
  const bin = path.join(work, 'env-cli');
  fs.writeFileSync(bin, `#!${process.execPath}\nrequire('fs').appendFileSync(${J(out)}, JSON.stringify({ e: process.env.CLAUDE_CODE_EFFORT_LEVEL ?? null }) + '\\n');\n`, { mode: 0o755 });
  // Through runContained, the runner's own path: the fake records its env and exits without a stream, so the turn
  // itself is refused; only what the child saw matters here.
  const run = async (opts) => {
    const handle = runContained({ descriptor: getHarness('claude'), binary: bin, opts, prompt: 'p', cwd: work, initDeadlineMs: 5000 });
    await handle.done.catch(() => {});
  };
  const before = process.env.CLAUDE_CODE_EFFORT_LEVEL;
  process.env.CLAUDE_CODE_EFFORT_LEVEL = 'high';
  try {
    await run({ model: 'm', effort: 'low', toolless: true, isolated: true });
    await run({ model: 'm', toolless: true, isolated: true });
    await run({ model: 'm', effort: 'low', toolless: true });
  } finally {
    if (before === undefined) delete process.env.CLAUDE_CODE_EFFORT_LEVEL; else process.env.CLAUDE_CODE_EFFORT_LEVEL = before;
  }
  const seen = fs.readFileSync(out, 'utf8').trim().split('\n').map((l) => JSON.parse(l).e);
  ok('an isolated call, with or without an effort, never sees CLAUDE_CODE_EFFORT_LEVEL; a plain tool-less call (Describe) still does', J(seen) === J([null, null, 'high']), J(seen));
}

fs.rmSync(rolesFile);
assertRealHomesUnchanged(realBefore, ok);
console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail === 0 ? 0 : 1);
