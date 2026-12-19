/**
 * The comparison routes through the real server in a temp HOME, with a stub model runner that records every call
 * and answers from a script. The fake Claude CLI is installed only so the Claude families count as runnable; its
 * started.log proves it never runs. Five scenarios end to end, every refusal spawning nothing, cancel, a failing
 * writer, strict origin on each POST, comparison id traversal, history across a new app instance, the fixture
 * repository untouched, and token expiry with a controlled clock.
 */
import fs from 'node:fs';
import path from 'node:path';
import { snapshotRealHomes, assertRealHomesUnchanged } from './real-home.mjs';
import { tempDir } from './fixtures/cleanup.mjs';
import { describeCli } from './fixtures/describe-cli.mjs';
import { gitOut, judgeAnswer, makeCases, makeRepo } from './fixtures/harness-scenarios.mjs';

const realBefore = snapshotRealHomes();
const home = fs.realpathSync(tempDir('acs-harness-cmp-'));
process.env.HOME = home;
process.env.ACS_SUITE = 'offline';
process.env.PATH = `${path.dirname(process.execPath)}:/usr/bin:/bin`;
delete process.env.CODEX_HOME;

let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ok   ${name}`); }
  else { fail++; console.log(`  FAIL ${name}${detail ? ` — ${String(detail).slice(0, 1500)}` : ''}`); }
};
const J = JSON.stringify;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const work = fs.realpathSync(tempDir('acs-harness-cmp-work-'));
const repo = makeRepo(path.join(work, 'project'));
const cases = makeCases(path.join(work, 'cases'), repo);
const write = (rel, text) => { const f = path.join(home, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };
const claudeMd = write('.claude/CLAUDE.md', 'CURRENT RULES\n');
write('.agent-config-studio/roles.json', J({ version: 2, roles: { judge: { use: ['opus'], effort: 'high' }, reviewer: { use: ['fable'] } } }));
const cli = describeCli(path.join(home, '.local', 'bin', 'claude'));
const cliStarted = path.join(path.dirname(cli), 'started.log');

/** The stub: records each call; `mode` decides what it answers. */
const calls = [];
const mode = { hang: false, failWriterFor: null, judgeRaw: null };
const pending = new Set();
function stubRunner(args) {
  const call = { ...args, side: /EDITED RULES/.test(args.prompt) ? 'candidate' : /CURRENT RULES/.test(args.prompt) ? 'current' : null };
  calls.push(call);
  let reject;
  const done = new Promise((res, rej) => {
    reject = rej;
    if (mode.hang) { pending.add(rej); return; }
    setTimeout(() => {
      if (args.role === 'writer') {
        if (mode.failWriterFor && args.prompt.includes(mode.failWriterFor)) return rej(new Error('the CLI exited 1: scripted failure'));
        return res({ text: call.side === 'candidate'
          ? '# Brief\n\n## OWNS\n- src/app.js\n\n## CHECKS\nnode tests/run.mjs offline; tests/widget.test.mjs\n\n## STOP\nAn edit outside OWNS.\nKeep the widget small.\n'
          : '# Brief\n\nBuild the widget.\n' });
      }
      return res({ text: mode.judgeRaw ?? judgeAnswer({ better: 'X', quote: 'widget' }) });
    }, 5);
  });
  return { done, kill: () => { pending.delete(reject); reject(new Error('killed')); } };
}

const { createApp } = await import('../server.js');
const { createHarnessCompare } = await import('../lib/harness-compare.js');
const boot = async (runner = stubRunner) => {
  const { server } = createApp({ harnessRunModel: runner });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { server, base: `http://localhost:${server.address().port}` };
};
let app = await boot();
const req = async (method, route, body, headers = {}) => {
  const r = await fetch(`${app.base}${route}`, { method, headers: { 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : J(body) });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: r.status, body: json, text };
};
const get = (route) => req('GET', route);
const post = (route, body, headers) => req('POST', route, body, headers);
const waitDone = async (id) => {
  for (let i = 0; i < 400; i++) {
    const r = await get(`/api/harness/comparison?id=${id}`);
    if (r.body?.status && r.body.status !== 'running') return r.body;
    await sleep(25);
  }
  return null;
};

console.log('\nharness compare: scenarios and sources');
{
  const empty = await get('/api/harness/scenarios');
  ok('no folders: an empty inventory', empty.status === 200 && J(empty.body.folders) === '[]' && J(empty.body.scenarios) === '[]', empty.text);
  const add = await post('/api/harness/scenario-folders', { action: 'add', path: cases });
  ok('adding the fixture folder lists its scenarios', add.status === 200 && add.body.scenarios.filter((s) => s.ready).length === 5 && add.body.scenarios.length === 6, add.text.slice(0, 400));
  const rel = await post('/api/harness/scenario-folders', { action: 'add', path: 'cases' });
  ok('a relative folder is refused with a plain message', rel.status === 400 && /relative/.test(rel.body.error), rel.text);
  const src = await get('/api/harness/sources');
  ok('sources: Claude’s global instructions with size and hash; no build skill when it is not installed', src.status === 200 && J(src.body.sources.map((s) => s.id)) === '["claude-global"]'
    && src.body.sources[0].path === '~/.claude/CLAUDE.md' && src.body.sources[0].bytes === 14 && /^[0-9a-f]{64}$/.test(src.body.sources[0].sha256), src.text);
  ok('…the runnable models are the Claude CLI’s, and the efforts', J(src.body.models.families) === J(['fable', 'opus', 'sonnet', 'haiku']) && ['fable', 'opus', 'sonnet', 'haiku'].every((f) => src.body.models.efforts[f]?.includes('medium')), J(src.body.models));
  const one = await get('/api/harness/source?id=claude-global');
  ok('one source’s text by id', one.status === 200 && one.body.text === 'CURRENT RULES\n', one.text);
  const unknown = await get('/api/harness/source?id=../../etc/passwd');
  ok('an unknown source id is refused', unknown.status === 404, unknown.text);
  const ov = await get('/api/harness');
  ok('the overview lists the same scenarios', ov.body.scenarios.comparable.length === 6 && ov.body.scenarios.folders[0].path === cases && ov.body.scenarios.other.some((o) => o.kind === 'not-a-scenario' && o.count === 2), J(ov.body.scenarios.other));
}
const inv = (await get('/api/harness/scenarios')).body;
const ready = inv.scenarios.filter((s) => s.ready).map((s) => s.id);
const notReady = inv.scenarios.find((s) => !s.ready).id;
const plan = (over = {}) => ({ scenarioIds: ready, sourceId: 'claude-global', candidateText: 'EDITED RULES\n', family: 'sonnet', effort: 'medium', ...over });

console.log('\nharness compare: refusals spawn nothing');
{
  const before = calls.length;
  const cases_ = [
    ['no scenarios', plan({ scenarioIds: [] }), /at least one/],
    ['six scenarios', plan({ scenarioIds: [...ready, notReady] }), /at most 5/],
    ['a duplicate', plan({ scenarioIds: [ready[0], ready[0]] }), /chosen twice/],
    ['an unknown id', plan({ scenarioIds: ['s-000000000000'] }), /not recognized/],
    ['a path sent as id', plan({ scenarioIds: [path.join(cases, 'case-1')] }), /not recognized/],
    ['a scenario that is not ready', plan({ scenarioIds: [notReady] }), /cannot be compared/],
    ['an unknown source', plan({ sourceId: 'nope' }), /Choose which instructions/],
    ['a source whose file is not there', plan({ sourceId: 'build-skill' }), /is not there/],
    ['empty text', plan({ candidateText: '  ' }), /empty/],
    ['identical text', plan({ candidateText: 'CURRENT RULES\n' }), /same as the current/],
    ['too much text', plan({ candidateText: 'x'.repeat(201 * 1024) }), /over 200 KB/],
    ['a family that cannot run here', plan({ family: 'astra' }), /cannot be run here/],
    ['a family that is not a string', plan({ family: { id: 'x' } }), /cannot be run here/],
    ['a bad effort', plan({ effort: 'ultra' }), /Choose an effort/],
  ];
  for (const [name, body, re] of cases_) {
    const r = await post('/api/harness/comparisons/preview', body);
    ok(`preview refuses ${name}`, r.status === 400 && re.test(r.body?.error), `${r.status} ${r.text.slice(0, 300)}`);
  }
  const starts = [
    ['no token', {}, 400, /Review the plan first/],
    ['an unknown token', { token: 'a'.repeat(32) }, 410, /expired/],
    ['a token that is not one', { token: '../x' }, 400, /Review the plan first/],
  ];
  for (const [name, body, status, re] of starts) {
    const r = await post('/api/harness/comparisons/start', body);
    ok(`start refuses ${name}`, r.status === status && re.test(r.body?.error), `${r.status} ${r.text}`);
  }
  ok('…and no model was called by any of them', calls.length === before, calls.length - before);
}

console.log('\nharness compare: preview, then start');
let firstId;
{
  const r = await post('/api/harness/comparisons/preview', plan());
  ok('preview answers the plan and calls nothing', r.status === 200 && calls.length === 0, r.text.slice(0, 300));
  const p = r.body;
  ok('…every call in order: two writers then the judge, per scenario', p.calls.length === 15 && J(p.calls.slice(0, 3).map((c) => c.label.replace(/ · Add the widget.*$/, ''))) === J(['writer · current', 'writer · your edit', 'judge'])
    && p.calls.every((c) => c.chars > 0 && c.roughTokens > 0), J(p.calls.slice(0, 3)));
  ok('…writer and judge models with effort, the judge a different family and why', J(p.writer) === J({ family: 'sonnet', id: 'claude-sonnet-5', effort: 'medium' }) && p.judge.family === 'opus' && p.judge.effort === 'high' && /judge role/.test(p.judge.why), J([p.writer, p.judge]));
  ok('…both instruction hashes, totals, context per scenario, and a token that expires', /^[0-9a-f]{64}$/.test(p.current.sha256) && /^[0-9a-f]{64}$/.test(p.candidate.sha256) && p.current.sha256 !== p.candidate.sha256
    && p.totals.calls === 15 && p.scenarios.every((s) => s.context.files === 2 && J(s.context.truncated) === '[]') && /^[0-9a-f]{32}$/.test(p.token) && p.expiresAt > Date.now() + 14 * 60_000, J(p.totals));
  const judgeOpus = await post('/api/harness/comparisons/preview', plan({ family: 'opus' }));
  ok('a writer on the judge role’s model gets the next role’s model as judge', judgeOpus.body?.judge?.family === 'fable', J(judgeOpus.body?.judge));
  const s = await post('/api/harness/comparisons/start', { token: p.token });
  ok('start answers an id at once', s.status === 200 && /^c-\d{13}-[0-9a-f]{8}$/.test(s.body.id), s.text);
  firstId = s.body.id;
  const again = await post('/api/harness/comparisons/start', { token: p.token });
  ok('the same token a second time is refused', again.status === 409 && /already started/.test(again.body.error), again.text);
  const rec = await waitDone(firstId);
  ok('five scenarios end to end: done', rec?.status === 'done' && rec.scenarios.length === 5 && rec.scenarios.every((x) => x.status === 'done'), J(rec?.scenarios?.map((x) => [x.status, x.error])));
  ok('…15 calls: 10 writers and 5 judges', calls.length === 15 && calls.filter((c) => c.role === 'writer').length === 10 && calls.filter((c) => c.role === 'judge').length === 5, calls.length);
  const writers = calls.filter((c) => c.role === 'writer');
  ok('…both sides on the same model and effort, the judge on its own', writers.every((c) => c.modelId === 'claude-sonnet-5' && c.effort === 'medium') && calls.filter((c) => c.role === 'judge').every((c) => c.modelId === 'claude-opus-5-5' && c.effort === 'high'));
  ok('…one writer per side per scenario, and both prompts identical but for the instructions', ready.every((id) => {
    const title = inv.scenarios.find((x) => x.id === id).request;
    const pair = writers.filter((c) => c.prompt.includes(title));
    return pair.length === 2 && pair[0].prompt.replace(/CURRENT RULES|EDITED RULES/, 'X') === pair[1].prompt.replace(/CURRENT RULES|EDITED RULES/, 'X');
  }));
  ok('…the writer prompts never hold the answer file or the key', writers.every((c) => !/ANSWER-FILE-MARKER|KEY-TEXT-MARKER|AFTER-BASE-MARKER/.test(c.prompt) && /BASE-MARKER/.test(c.prompt)));
  ok('…the judge sees X and Y, never which is current', calls.filter((c) => c.role === 'judge').every((c) => !/current|your edit|candidate/i.test(c.prompt.replaceAll('CURRENT RULES', '')) && /KEY-TEXT-MARKER/.test(c.prompt)));
  const sc = rec.scenarios[0];
  ok('…results per scenario: older checks both sides, judge mapped back, a verdict and its parts', sc.checks.current.length === 6 && sc.checks.candidate.length === 6
    && ['current', 'candidate'].every((k) => sc.judge.sides[k]) && ['better', 'worse', 'mixed', 'no clear difference'].includes(sc.verdict.verdict) && sc.verdict.parts && /^(current|candidate)$/.test(sc.blind.X), J(sc.verdict));
  ok('…the edit’s brief meets more older checks, so no scenario is worse on that part', rec.scenarios.every((x) => x.verdict.parts.checks === 'candidate'), J(rec.scenarios.map((x) => x.verdict.parts)));
  ok('…summary counts per verdict and the chance note, no single score', Object.values(rec.summary.counts).reduce((a, b) => a + b, 0) === 5 && /can be chance/.test(rec.summary.note) && !('score' in rec), J(rec.summary));
  ok('…both briefs per scenario come back to read', rec.briefs[sc.id].current === '# Brief\n\nBuild the widget.\n' && /## CHECKS/.test(rec.briefs[sc.id].candidate));
  const dir = path.join(home, '.agent-config-studio', 'harness', 'comparisons', firstId);
  ok('…stored in its own folder: the record, both texts, both briefs and the judge per scenario', ['comparison.json', 'current.md', 'candidate.md'].every((f) => fs.existsSync(path.join(dir, f)))
    && fs.readFileSync(path.join(dir, 'candidate.md'), 'utf8') === 'EDITED RULES\n' && fs.existsSync(path.join(dir, 'outputs', sc.id, 'candidate.md')) && JSON.parse(fs.readFileSync(path.join(dir, 'judge', `${sc.id}.json`), 'utf8')).raw);
  const list = await get('/api/harness/comparisons');
  ok('history lists it newest first, with its summary', list.body.comparisons[0]?.id === firstId && list.body.comparisons[0].summary.counts && list.body.comparisons[0].scenarios === 5, list.text.slice(0, 300));
  ok('the fixture repository: HEAD and status unchanged', gitOut(repo.dir, 'rev-parse', 'HEAD') === repo.head && gitOut(repo.dir, 'status', '--porcelain') === '');
  ok('the Claude CLI never ran: the default runner was not used', !fs.existsSync(cliStarted));
  ok('the global instructions file is unchanged', fs.readFileSync(claudeMd, 'utf8') === 'CURRENT RULES\n');
}

console.log('\nharness compare: a failing writer, the judge’s bad answer');
{
  calls.length = 0;
  mode.failWriterFor = 'Add the widget for case-2';
  const p = (await post('/api/harness/comparisons/preview', plan({ scenarioIds: ready.slice(0, 3) }))).body;
  const id = (await post('/api/harness/comparisons/start', { token: p.token })).body.id;
  const rec = await waitDone(id);
  mode.failWriterFor = null;
  const by = Object.fromEntries(rec.scenarios.map((x) => [x.caseId, x]));
  ok('that scenario is an error with the reason, its judge never called', by['case-2'].status === 'error' && by['case-2'].verdict.verdict === 'error' && /scripted failure/.test(by['case-2'].error)
    && by['case-2'].calls[2].status === 'skipped', J(by['case-2']));
  ok('…the others still finish', rec.status === 'done' && by['case-1'].status === 'done' && by['case-3'].status === 'done' && calls.filter((c) => c.role === 'judge').length === 2, J(rec.scenarios.map((x) => x.status)));
  ok('…and the summary counts it as an error', rec.summary.counts.error === 1, J(rec.summary));
  mode.judgeRaw = 'I think X is better.';
  const p2 = (await post('/api/harness/comparisons/preview', plan({ scenarioIds: ready.slice(0, 1) }))).body;
  const rec2 = await waitDone((await post('/api/harness/comparisons/start', { token: p2.token })).body.id);
  mode.judgeRaw = null;
  ok('a judge answer that is not JSON: an error for that scenario, raw text kept', rec2.scenarios[0].status === 'error' && /not one JSON object/.test(rec2.scenarios[0].error)
    && JSON.parse(fs.readFileSync(path.join(home, '.agent-config-studio/harness/comparisons', rec2.id, 'judge', `${rec2.scenarios[0].id}.json`), 'utf8')).raw === 'I think X is better.', J(rec2.scenarios[0]));
}

console.log('\nharness compare: running, cancel, changed source');
{
  calls.length = 0;
  const p1 = (await post('/api/harness/comparisons/preview', plan())).body;
  const p2 = (await post('/api/harness/comparisons/preview', plan({ scenarioIds: ready.slice(0, 1) }))).body;
  mode.hang = true;
  const id = (await post('/api/harness/comparisons/start', { token: p1.token })).body.id;
  await sleep(30);
  ok('at most two calls in flight', calls.length === 2, calls.length);
  const before = calls.length;
  const second = await post('/api/harness/comparisons/start', { token: p2.token });
  ok('a second start while one runs is refused and spawns nothing', second.status === 409 && /already running/.test(second.body.error) && calls.length === before, second.text);
  const pre = await post('/api/harness/comparisons/preview', plan());
  ok('…as is a preview', pre.status === 409 && /already running/.test(pre.body.error) && calls.length === before, pre.text);
  const running = await get(`/api/harness/comparison?id=${id}`);
  ok('a running comparison reads as running, with its calls', running.body.status === 'running' && running.body.scenarios[0].calls.filter((c) => c.status === 'running').length === 2, J(running.body.scenarios[0].calls));
  const c = await post('/api/harness/comparisons/cancel', { id });
  mode.hang = false;
  const rec = await waitDone(id);
  ok('cancel stops the hanging calls and marks it cancelled', c.status === 200 && rec.status === 'cancelled' && pending.size === 0 && calls.length === before
    && rec.scenarios.every((x) => x.status === 'cancelled') && rec.scenarios[0].calls.slice(0, 2).every((x) => x.status === 'cancelled'), J(rec?.scenarios?.[0]));
  const notRunning = await post('/api/harness/comparisons/cancel', { id });
  ok('cancelling one that is not running says so', notRunning.status === 409, notRunning.text);
  const p3 = (await post('/api/harness/comparisons/preview', plan())).body;
  fs.writeFileSync(claudeMd, 'CURRENT RULES, changed\n');
  const changed = await post('/api/harness/comparisons/start', { token: p3.token });
  fs.writeFileSync(claudeMd, 'CURRENT RULES\n');
  ok('a source changed after the preview refuses start and spawns nothing', changed.status === 409 && /changed since/.test(changed.body.error) && calls.length === before, changed.text);
}

console.log('\nharness compare: origin and ids');
{
  const evil = { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' };
  for (const route of ['/api/harness/scenario-folders', '/api/harness/comparisons/preview', '/api/harness/comparisons/start', '/api/harness/comparisons/cancel']) {
    const r = await post(route, {}, evil);
    ok(`${route} refuses another origin`, r.status === 403, r.status);
  }
  for (const id of ['../../../etc', `${firstId}/../x`, 'c-1', '']) {
    const r = await get(`/api/harness/comparison?id=${encodeURIComponent(id)}`);
    ok(`comparison id ${J(id)} is refused`, r.status === 400 && /Not a comparison id/.test(r.body.error), r.text);
  }
  const missing = await get('/api/harness/comparison?id=c-1234567890123-abcdef12');
  ok('a well-formed id with no comparison is not found', missing.status === 404);
}

console.log('\nharness compare: after a restart');
{
  // A record left running by a server that stopped.
  const ghost = 'c-1000000000000-0000aaaa';
  const gdir = path.join(home, '.agent-config-studio', 'harness', 'comparisons', ghost);
  fs.mkdirSync(gdir, { recursive: true });
  fs.writeFileSync(path.join(gdir, 'comparison.json'), J({ id: ghost, createdAt: new Date(1e12).toISOString(), status: 'running', scenarios: [], source: {}, writer: {}, judge: {} }));
  app.server.close();
  app = await boot();
  const list = (await get('/api/harness/comparisons')).body.comparisons;
  ok('a new app on the same home lists the earlier comparisons', list.some((x) => x.id === firstId) && list.length >= 4, list.map((x) => x.id).join(' '));
  const again = await get(`/api/harness/comparison?id=${firstId}`);
  ok('…and reads one back in full, briefs included', again.body.status === 'done' && again.body.scenarios.length === 5 && again.body.briefs[again.body.scenarios[0].id].candidate, again.text.slice(0, 200));
  ok('a record left running by a stopped server reads as interrupted', list.find((x) => x.id === ghost)?.status === 'interrupted', J(list.find((x) => x.id === ghost)));
  const ov = await get('/api/harness');
  ok('the overview lists the latest comparisons', ov.body.results.comparisons.length >= 4 && ov.body.results.comparisons.length <= 10 && ov.body.results.comparisons[0].summary, ov.body.results.comparisons.length);
}
app.server.close();

console.log('\nharness compare: the token expires');
{
  let t = Date.now();
  const cmp = createHarnessCompare({ home, runModel: stubRunner, now: () => t });
  const p = await cmp.preview(plan({ scenarioIds: ready.slice(0, 1) }));
  t += 15 * 60_000 + 1;
  let err = null;
  try { cmp.start({ token: p.token }); } catch (e) { err = e; }
  ok('an expired token is refused', err?.status === 410 && /expired/.test(err.message), err?.message);
}

ok('the Claude CLI never ran in this file', !fs.existsSync(cliStarted));
assertRealHomesUnchanged(realBefore, ok);
console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail === 0 ? 0 : 1);
