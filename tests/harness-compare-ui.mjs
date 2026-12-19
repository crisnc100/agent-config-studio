/**
 * The comparison pages in the fake DOM (tests/fixtures/shell-page.mjs) against stubbed routes: choosing what to
 * change with its diff, at most five scenarios (the sixth disabled with the reason, a not-ready one with its
 * reason), the model, the review before anything runs and Start only after it, then the results with both sides,
 * the verdict, the older checks labeled, and both briefs as text. Empty states too. No server, no HOME.
 */
import { bootPage, routesFor, settle } from './fixtures/shell-page.mjs';

let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ok   ${name}`); }
  else { fail++; console.log(`  FAIL ${name}${detail ? ` — ${String(detail).slice(0, 1500)}` : ''}`); }
};
const pages = [];
const boot = async (o) => { const p = await bootPage(o); pages.push(p); await settle(20); return p; };
const recent = new Date(Date.now() - 3600_000).toISOString();
const scenario = (n, over = {}) => ({ id: `s-00000000000${n}`, folder: '~/scenarios', caseId: `case-${n}`, title: `Add widget ${n}`, request: `Add widget ${n}`, baseSha: 'abc1234',
  contextFiles: ['src/app.js'], keyLines: { script: 3, judge: 2, checkedHere: 2 }, ready: true, why: null, ...over });
const SCENARIOS = {
  folders: [{ path: '~/scenarios', removable: true, present: true, scenarios: 7, other: 1, capped: false }],
  scenarios: [1, 2, 3, 4, 5, 6].map((n) => scenario(n)).concat(scenario(7, { ready: false, why: 'Its base commit is not in that project.' })),
};
const SOURCES = {
  sources: [{ id: 'claude-global', label: 'Claude’s global instructions', path: '~/.claude/CLAUDE.md', exists: true, bytes: 20, sha256: 'a'.repeat(64) }],
  models: { families: ['sonnet', 'opus'], efforts: ['low', 'medium', 'high'], why: null }, running: null, limits: { scenarios: 5, candidateBytes: 204800 },
};
const PLAN = {
  source: { id: 'claude-global', label: 'Claude’s global instructions', path: '~/.claude/CLAUDE.md' },
  current: { sha256: 'a'.repeat(64), bytes: 20 }, candidate: { sha256: 'b'.repeat(64), bytes: 30 },
  writer: { family: 'sonnet', id: 'claude-sonnet-5', effort: 'medium' }, judge: { family: 'opus', id: 'claude-opus-5-5', effort: 'high', why: 'the first model in your judge role that this machine can run and that is not the writer' },
  scenarios: [{ id: 's-000000000001', title: 'Add widget 1', context: { bytes: 10, files: 1, truncated: ['src/app.js'], missing: [] } }],
  calls: [{ label: 'writer · current · Add widget 1', chars: 500, roughTokens: 125 }, { label: 'writer · your edit · Add widget 1', chars: 510, roughTokens: 128 }, { label: 'judge · Add widget 1', chars: 900, roughTokens: 225, plusBriefs: true }],
  totals: { calls: 3, chars: 1910, roughTokens: 478 }, token: 'f'.repeat(32), expiresAt: Date.now() + 900_000,
};
const ID = 'c-1765000000000-abcdef12';
const RESULT = {
  id: ID, createdAt: recent, status: 'done', source: PLAN.source, writer: PLAN.writer, judge: PLAN.judge,
  howDecided: 'Better when at least one part favors your edit and none favors the current text; worse the other way round; mixed when parts disagree.',
  summary: { counts: { better: 1, worse: 0, mixed: 0, 'no clear difference': 0, error: 1 }, note: 'One run per side, so a difference of one check can be chance.' },
  scenarios: [
    { id: 's-000000000001', title: 'Add widget 1', status: 'done', blind: { X: 'candidate', Y: 'current' },
      calls: [{ kind: 'writer', side: 'current', status: 'done' }, { kind: 'writer', side: 'candidate', status: 'done' }, { kind: 'judge', status: 'done' }],
      checks: { current: [{ id: 'p1', text: 'names the checks', type: 'patterns', status: 'not met', note: null }], candidate: [{ id: 'p1', text: 'names the checks', type: 'patterns', status: 'met', note: null }] },
      judge: { sides: { current: { followsInstructions: 'partly', missed: ['Name the checks.'] }, candidate: { followsInstructions: 'yes', missed: [] } },
        lines: [{ id: 'j1', text: 'keeps it small', current: { met: 'no', quote: '' }, candidate: { met: 'yes', quote: 'small widget' } }],
        better: 'candidate', why: 'The edit names the checks.', confidence: 'medium', notes: [] },
      verdict: { verdict: 'better', parts: { checks: 'candidate', expected: 'candidate', instructions: 'candidate', preference: 'candidate' } }, error: null },
    { id: 's-000000000002', title: 'Add widget 2', status: 'error', blind: { X: 'current', Y: 'candidate' },
      calls: [{ kind: 'writer', side: 'current', status: 'failed' }, { kind: 'writer', side: 'candidate', status: 'skipped' }, { kind: 'judge', status: 'skipped' }],
      checks: null, judge: null, verdict: { verdict: 'error', parts: null }, error: 'the CLI exited 1' },
  ],
  briefs: { 's-000000000001': { current: '<b>old</b> brief', candidate: '# New brief\n<script>alert(1)</script>' }, 's-000000000002': { current: null, candidate: null } },
};

console.log('\nharness compare: the setup');
{
  const calls = [];
  const routes = routesFor({
    'GET /api/harness/sources': SOURCES,
    'GET /api/harness/scenarios': SCENARIOS,
    'GET /api/harness/source': () => ({ id: 'claude-global', text: 'Rule one.\nRule two.\n', sha256: 'a'.repeat(64) }),
    'POST /api/harness/comparisons/preview': (b) => { calls.push(['preview', b]); return PLAN; },
    'POST /api/harness/comparisons/start': (b) => { calls.push(['start', b]); return { id: ID }; },
    'GET /api/harness/comparison': () => RESULT,
  });
  const p = await boot({ routes, hash: '#harness/compare' });
  const c = p.$('content');
  ok('the page opens on its own link, Harness still marked in the sidebar', p.eval('S.view') === 'harness-compare' && /Try a change/.test(p.text(c.querySelector('h2'))), p.eval('S.view'));
  ok('the four steps in plain words', ['1. Choose what to change', '2. Choose past situations', '3. Choose the model', '4. Review before running'].every((t) => p.text(c).includes(t)), p.text(c).slice(0, 400));
  const ta = c.querySelector('textarea');
  ok('the only source is loaded into the box', ta && ta.value === 'Rule one.\nRule two.\n', ta?.value);
  ta.value = 'Rule one.\nRule two, changed.\n';
  ta.dispatchEvent({ type: 'input', bubbles: true });
  await settle(200);
  ok('…and the edit shows as a diff against the current text', /1 added, 1 removed/.test(p.text(c.querySelector('.hc-diff'))) && /Rule two, changed/.test(p.text(c.querySelector('.hc-diff'))), p.text(c.querySelector('.hc-diff')));
  const box = (n) => c.querySelector(`[data-scenario="s-00000000000${n}"]`);
  ok('a scenario that is not ready cannot be chosen and says why', box(7).disabled === true && /base commit is not in that project/.test(p.text(box(7).parentNode)));
  for (const n of [1, 2, 3, 4, 5]) box(n).click();
  await settle(5);
  ok('after five, the sixth is disabled with the reason', box(6).disabled === true && /5 are chosen/.test(p.text(box(6).parentNode)) && box(5).disabled === false, p.text(box(6).parentNode));
  box(5).click();
  await settle(5);
  ok('…and enabled again when one is unchecked', box(6).disabled === false);
  box(5).click();
  ok('the model and effort offered are the runnable ones, both versions the same', c.querySelector('.hc-family').querySelectorAll('option').map((o) => o.value).join() === 'sonnet,opus'
    && c.querySelector('.hc-effort').value === 'medium' && /same model at the same effort/.test(p.text(c)));
  ok('nothing was previewed or started yet', calls.length === 0 && !c.querySelector('.hc-start'));
  c.querySelector('.hc-review').click();
  await settle(20);
  ok('Review sends the choices and shows every call, the judge and the sizes', calls.length === 1 && calls[0][0] === 'preview' && calls[0][1].scenarioIds.length === 5
    && calls[0][1].candidateText === 'Rule one.\nRule two, changed.\n' && calls[0][1].family === 'sonnet' && calls[0][1].effort === 'medium', JSON.stringify(calls[0]));
  const plan = c.querySelector('.hc-plan-view');
  ok('…the plan: calls in order, judge with why, rough tokens labeled, truncation, and that nothing is changed', /writer · current · Add widget 1/.test(p.text(plan)) && /judge · Add widget 1/.test(p.text(plan))
    && /Opus · high — the first model in your judge role/.test(p.text(plan)) && /rough guess/.test(p.text(plan)) && /src\/app\.js was cut short/.test(p.text(plan))
    && /Nothing is installed and no project is changed/.test(p.text(plan)), p.text(plan));
  ok('Start is its own button, still not called', !!c.querySelector('.hc-start') && calls.length === 1);
  c.querySelector('.hc-start').click();
  await settle(40);
  ok('Start sends only the token, then opens the results', calls[1]?.[0] === 'start' && JSON.stringify(calls[1][1]) === JSON.stringify({ token: PLAN.token }) && p.eval('location.hash') === `#harness/compare/${ID}`, JSON.stringify(calls[1]));
  ok('no page errors', p.errors.length === 0, p.errors.join(' | '));
}

console.log('\nharness compare: the results');
{
  const p = await boot({ routes: routesFor({ 'GET /api/harness/comparison': RESULT }), hash: `#harness/compare/${ID}` });
  const c = p.$('content');
  const t = p.text(c);
  ok('summary counts per verdict, the chance note and how it is decided, no single score', /Better: 1/.test(t) && /Could not compare: 1/.test(t) && /can be chance/.test(t) && /How this is decided/.test(t) && !/score/i.test(t), t.slice(0, 600));
  const one = c.querySelector('[data-scenario="s-000000000001"]');
  const o = p.text(one);
  ok('a scenario: its verdict, then each part side by side', /Better/.test(o) && /Follows its instructionsCurrentYour edit/.test(o) && /partly — missed: Name the checks\./.test(o)
    && /Expected points covered/.test(o) && /yes — “small widget”/.test(o) && /Which brief serves the request better/.test(o) && /The edit names the checks/.test(o), o.slice(0, 900));
  ok('the older checks are labeled as written for an older version', /Older answer-key checks/.test(o) && /older version of the instructions/.test(o) && /not met/.test(o) && /met/.test(o));
  const two = p.text(c.querySelector('[data-scenario="s-000000000002"]'));
  ok('a failed scenario shows its error', /Could not compare/.test(two) && /the CLI exited 1/.test(two), two);
  ok('both briefs are hidden until asked', !one.querySelector('pre'));
  one.querySelector('.hc-read').click();
  await settle(5);
  const pres = one.querySelectorAll('pre');
  ok('Read both briefs shows the two full answers side by side, as text', pres.length === 2 && p.text(pres[0]) === '<b>old</b> brief' && /<script>alert\(1\)<\/script>/.test(p.text(pres[1]))
    && !one.querySelector('script') && !one.querySelector('b'), pres.map((x) => p.text(x)).join(' | '));
  ok('no page errors', p.errors.length === 0, p.errors.join(' | '));
}

console.log('\nharness compare: running');
{
  const cancels = [];
  const running = { ...RESULT, status: 'running', summary: { counts: {}, note: '' }, scenarios: [{ ...RESULT.scenarios[1], status: 'running', error: null, verdict: null,
    calls: [{ kind: 'writer', side: 'current', status: 'running' }, { kind: 'writer', side: 'candidate', status: 'waiting' }, { kind: 'judge', status: 'waiting' }] }] };
  const p = await boot({ routes: routesFor({ 'GET /api/harness/comparison': running, 'POST /api/harness/comparisons/cancel': (b) => { cancels.push(b); return { cancelled: true }; } }), hash: `#harness/compare/${ID}` });
  const c = p.$('content');
  ok('progress per scenario', /writer · current running…/.test(p.text(c)) && /judge waiting/.test(p.text(c)), p.text(c).slice(0, 500));
  c.querySelector('.hc-cancel').click();
  await settle(10);
  ok('Cancel asks the server to stop it', cancels.length === 1 && cancels[0].id === ID, JSON.stringify(cancels));
  p.eval("location.hash = '#harness'");
  await settle(20);
  ok('no page errors', p.errors.length === 0, p.errors.join(' | '));
}

console.log('\nharness compare: empty states');
{
  const p = await boot({ routes: routesFor({
    'GET /api/harness/sources': { ...SOURCES, models: { families: [], efforts: ['medium'], why: 'Comparisons run models through the Claude CLI, which is not installed (or not found).' } },
    'GET /api/harness/scenarios': { folders: [], scenarios: [] },
    'GET /api/harness/source': () => ({ id: 'claude-global', text: 'x\n', sha256: 'a'.repeat(64) }),
  }), hash: '#harness/compare' });
  const t = p.text(p.$('content'));
  ok('no folders and no scenarios say so, with the way to add one', /No scenario folders yet/.test(t) && /No scenarios yet/.test(t) && /Add folder/.test(t), t.slice(0, 600));
  ok('no runnable model says why, and Review stays off', /not installed/.test(t) && p.$('content').querySelector('.hc-review').disabled === true);
  ok('no page errors', p.errors.length === 0, p.errors.join(' | '));
}
{
  const H = (await import('./fixtures/shell-page.mjs'));
  const base = { roles: { roles: [], error: null }, workflow: { packs: [], settings: {} }, instructions: { files: [], skills: [] }, sources: { checkout: {}, packs: [] },
    evidence: { window: { days: 14 }, logs: [], builds: {}, reviews: {}, merges: {}, fieldReports: {}, reviewEvals: {}, checkBack: {} } };
  const withHistory = { ...base, scenarios: { folders: SCENARIOS.folders, comparable: SCENARIOS.scenarios, other: [] },
    results: { comparisons: [{ id: ID, createdAt: recent, status: 'done', source: PLAN.source, scenarios: 2, summary: RESULT.summary }] } };
  const p = await boot({ routes: H.routesFor({ 'GET /api/harness': withHistory, 'GET /api/harness/comparison': RESULT }), hash: '#harness' });
  const sc = p.$('content').querySelector('[data-part="scenarios"]');
  ok('the Harness page lists the scenarios, the folder with Remove, and past comparisons', /Add widget 1/.test(p.text(sc)) && /~\/scenarios/.test(p.text(sc)) && sc.querySelectorAll('button').some((b) => p.text(b) === 'Remove')
    && /better 1 · could not compare 1/.test(p.text(sc)), p.text(sc).slice(0, 800));
  sc.querySelectorAll('button').find((b) => p.text(b) === 'Open').click();
  ok('…a past comparison’s Open points at its results', p.eval('location.hash') === `#harness/compare/${ID}`, p.eval('location.hash'));
  p.navigate(`#harness/compare/${ID}`);
  await settle(30);
  ok('…and that link opens the results view', p.eval('S.view') === 'harness-compare' && !!p.$('content').querySelector('[data-part="summary"]'), p.eval('S.view'));
  ok('no page errors', p.errors.length === 0, p.errors.join(' | '));
}

for (const p of pages) p.done();
console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail === 0 ? 0 : 1);
