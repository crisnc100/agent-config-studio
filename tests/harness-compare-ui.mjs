/**
 * The comparison pages in the fake DOM (tests/fixtures/shell-page.mjs) against stubbed routes: four steps shown
 * one at a time with Back and Next, choosing what to change with its diff, at most five scenarios (the sixth disabled with the reason, a not-ready one with its
 * reason), the model, the review before anything runs and Start only after it, then the results with both sides,
 * the verdict, the older checks labeled, and both briefs as text. Empty states too. No server, no HOME.
 */
import { bootPage, routesFor, settle } from './fixtures/shell-page.mjs';

let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ok   ${name}`); }
  else { fail++; console.log(`  FAIL ${name}${detail ? ` — ${String(detail).slice(0, 1500)}` : ''}`); }
};
const J = JSON.stringify;
const pages = [];
const boot = async (o) => { const p = await bootPage(o); pages.push(p); await settle(20); return p; };
const recent = new Date(Date.now() - 3600_000).toISOString();
const navBtn = (p, label) => p.$('content').querySelector('.hc-nav').querySelectorAll('button').find((b) => p.text(b) === label);
// A fold's toggle is a plain ghost button wired to the body it shows: aria-controls names the body, aria-expanded matches it.
const fold = (box) => {
  const b = box?.querySelector('.hv-more-head .hv-more-btn');
  const body = box?.querySelector('.hv-more-body');
  const wired = !!b && !!body && b.localName === 'button' && b.type === 'button' && b.classList.contains('btn') && b.classList.contains('ghost')
    && !!body.id && b.getAttribute('aria-controls') === body.id && b.getAttribute('aria-expanded') === String(!body.hidden);
  return { b, body, wired, open: wired && !body.hidden, closed: wired && body.hidden };
};
// In view: no ancestor is hidden.
const inView = (n) => { for (let x = n; x && x.nodeType === 1; x = x.parentNode) if (x.hidden) return false; return !!n; };
const noFoldElements = (root) => !root.querySelector('details') && !root.querySelector('summary');
const go = async (p, label, times = 1) => { for (let i = 0; i < times; i++) { navBtn(p, label).click(); await settle(5); } };
/** The steps on view: the numbers of the step sections that are not hidden. */
const shown = (p) => p.$('content').querySelectorAll('section[data-step]').filter((s) => !s.hidden).map((s) => s.dataset.step).join();
const scenario = (n, over = {}) => ({ id: `s-00000000000${n}`, folder: '~/scenarios', caseId: `case-${n}`, title: `Add widget ${n}`, request: `Add widget ${n}`, baseSha: 'abc1234',
  contextFiles: ['src/app.js'], keyLines: { script: 3, judge: 2, expected: 2, checkedHere: 2 }, ready: true, why: null, ...over });
const SCENARIOS = {
  folders: [{ path: '~/scenarios', removable: true, present: true, scenarios: 7, other: 1, capped: false }],
  scenarios: [1, 2, 3, 4, 5, 6].map((n) => scenario(n)).concat(scenario(7, { ready: false, why: 'Its base commit is not in that project.' })),
};
const SOURCES = {
  sources: [{ id: 'claude-global', label: 'Claude’s global instructions', path: '~/.claude/CLAUDE.md', exists: true, bytes: 20, sha256: 'a'.repeat(64) }],
  models: { families: ['sonnet', 'opus', 'haiku'], efforts: { sonnet: ['low', 'medium', 'high'], opus: ['low', 'high'], haiku: [] }, why: null }, running: null, limits: { scenarios: 5, candidateBytes: 204800 },
};
const PLAN = {
  source: { id: 'claude-global', label: 'Claude’s global instructions', path: '~/.claude/CLAUDE.md' },
  current: { sha256: 'a'.repeat(64), bytes: 20 }, candidate: { sha256: 'b'.repeat(64), bytes: 30 },
  writer: { family: 'sonnet', id: 'claude-sonnet-5', effort: 'medium' }, judge: { family: 'opus', id: 'claude-opus-5-5', effort: 'high', why: 'the first model in your judge role that this machine can run and that is not the writer' },
  scenarios: [{ id: 's-000000000001', caseId: 'case-1', title: 'Add widget 1', folder: '~/scenarios', baseSha: 'abc1234def', context: { bytes: 10, files: 1, truncated: ['src/app.js'], missing: [] } }],
  calls: [{ label: 'writer · current · Add widget 1', kind: 'writer', side: 'current', scenarioId: 's-000000000001', chars: 500, roughTokens: 125 },
    { label: 'writer · your edit · Add widget 1', kind: 'writer', side: 'candidate', scenarioId: 's-000000000001', chars: 510, roughTokens: 128 },
    { label: 'judge · Add widget 1', kind: 'judge', scenarioId: 's-000000000001', chars: 900, roughTokens: 225, plusBriefs: true }],
  callsNote: 'Calls are listed by situation. Two run at a time, so a later situation’s brief can start before an earlier judge; each judge runs once both of its briefs are written.',
  totals: { calls: 3, chars: 1910, roughTokens: 478 }, token: 'f'.repeat(32), expiresAt: Date.now() + 900_000,
};
const ID = 'c-1765000000000-abcdef12';
const RESULT = {
  id: ID, createdAt: recent, status: 'done', source: PLAN.source, writer: PLAN.writer, judge: PLAN.judge,
  howDecided: 'Better when at least one part favors your edit and none favors the current text; worse the other way round; mixed when parts disagree.',
  summary: { counts: { better: 1, worse: 0, mixed: 0, 'no clear difference': 0, error: 1 }, note: 'One run per side, so a difference of one check can be chance.' },
  scenarios: [
    { id: 's-000000000001', title: 'Add widget 1', folder: '~/scenarios', caseId: 'case-1', baseSha: 'abc1234def', status: 'done', blind: { X: 'candidate', Y: 'current' },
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
  const strip = c.querySelector('.hc-steps');
  ok('a strip names the four steps, the first marked current', JSON.stringify(strip.querySelectorAll('li').map((l) => p.text(l))) === '["Choose instructions","Edit","Choose situations","Preview and run"]'
    && strip.querySelectorAll('[aria-current="step"]').map((l) => p.text(l)).join() === 'Choose instructions', p.text(strip));
  ok('…only step 1 is on view, with Next and no Back', shown(p) === '1' && /1\. Choose instructions/.test(p.text(c.querySelector('[data-step="1"]'))) && navBtn(p, 'Back').hidden && !navBtn(p, 'Next').hidden, shown(p));
  const ta = c.querySelector('textarea');
  ok('the only source is loaded into the box, so Next is ready at once', ta && ta.value === 'Rule one.\nRule two.\n' && navBtn(p, 'Next').disabled === false, ta?.value);
  await go(p, 'Next');
  ok('Next shows step 2 alone, focus on its heading, Back now offered', shown(p) === '2' && p.eval('document.activeElement?.textContent') === '2. Edit'
    && !navBtn(p, 'Back').hidden && c.querySelector('.hc-steps [aria-current="step"]').textContent === 'Edit', `${shown(p)} ${p.eval('document.activeElement?.textContent')}`);
  ok('…Next waits for an edit', navBtn(p, 'Next').disabled === true);
  ta.value = 'Rule one.\nRule two, changed.\n';
  ta.dispatchEvent({ type: 'input', bubbles: true });
  await settle(200);
  ok('…and the edit shows as a diff against the current text, Next ready', /1 added, 1 removed/.test(p.text(c.querySelector('.hc-diff'))) && /Rule two, changed/.test(p.text(c.querySelector('.hc-diff')))
    && navBtn(p, 'Next').disabled === false, p.text(c.querySelector('.hc-diff')));
  await go(p, 'Next');
  ok('step 3 alone; Next waits for a situation', shown(p) === '3' && navBtn(p, 'Next').disabled === true, shown(p));
  const box = (n) => c.querySelector(`[data-scenario="s-00000000000${n}"]`);
  ok('a scenario that is not ready cannot be chosen and says why', box(7).disabled === true && /base commit is not in that project/.test(p.text(box(7).parentNode)));
  for (const n of [1, 2, 3, 4, 5]) box(n).click();
  await settle(5);
  ok('after five, the sixth is disabled with the reason', box(6).disabled === true && /5 are chosen/.test(p.text(box(6).parentNode)) && box(5).disabled === false, p.text(box(6).parentNode));
  box(5).click();
  await settle(5);
  ok('…and enabled again when one is unchecked', box(6).disabled === false);
  box(5).click();
  ok('…with a situation chosen, Next is ready', navBtn(p, 'Next').disabled === false);
  await go(p, 'Next');
  const four = c.querySelector('[data-step="4"]');
  ok('step 4 alone, no Next: the choices so far and the default model in one line, before any Review', shown(p) === '4' && navBtn(p, 'Next').hidden
    && p.text(four.querySelector('.hc-choices')) === 'Claude’s global instructions · 5 situations' && p.text(four.querySelector('.hc-model')) === 'Written by Sonnet · medium (the same for both versions)', p.text(four).slice(0, 500));
  const change = four.querySelector('.hv-more.hc-change');
  ok('…the model and effort under a closed Change, the runnable ones offered, the judge note beside them', fold(change).closed && p.text(fold(change).b) === 'Change'
    && !!fold(change).body.querySelector('.hc-family') && !!fold(change).body.querySelector('.hc-effort')
    && c.querySelector('.hc-family').querySelectorAll('option').map((o) => o.value).join() === 'sonnet,opus,haiku' && c.querySelector('.hc-effort').value === 'medium' && /judges both answers without knowing which is which/.test(p.text(fold(change).body)));
  ok('…and the compare page draws no <details> or <summary>', noFoldElements(c));
  fold(change).b.focus();
  fold(change).b.click();
  await settle(5);
  ok('…Change opens it: aria-expanded true, the selects shown, the button says Done and keeps focus', fold(change).open && p.text(fold(change).b) === 'Done'
    && p.eval('document.activeElement?.getAttribute("aria-controls")') === fold(change).body.id);
  fold(change).b.click();
  await settle(5);
  ok('…Done closes it again', fold(change).closed && p.text(fold(change).b) === 'Change');
  const fam = c.querySelector('.hc-family');
  const efforts = () => c.querySelector('.hc-effort').querySelectorAll('option').map((o) => o.value).join();
  fam.value = 'opus'; fam.onchange();
  ok('each model offers only the efforts it takes, and the line follows', efforts() === 'low,high' && c.querySelector('.hc-effort').value === 'low' && p.text(four.querySelector('.hc-model')) === 'Written by Opus · low (the same for both versions)', efforts());
  await go(p, 'Back', 2);
  ok('Back twice: step 2 with the edit kept', shown(p) === '2' && c.querySelector('textarea').value === 'Rule one.\nRule two, changed.\n');
  await go(p, 'Next');
  ok('…step 3 with the five picks kept', shown(p) === '3' && [1, 2, 3, 4, 5].every((n) => box(n).checked) && !box(6).checked);
  await go(p, 'Next');
  ok('…step 4 with the model and effort kept', shown(p) === '4' && fam.value === 'opus' && c.querySelector('.hc-effort').value === 'low' && /Opus · low/.test(p.text(four.querySelector('.hc-model'))));
  fam.value = 'haiku'; fam.onchange();
  ok('…a model with no effort setting offers its default only, and Review stays possible', efforts() === '' && /its default/.test(p.text(c.querySelector('.hc-effort'))) && c.querySelector('.hc-review').disabled === false
    && /Written by Haiku · its default/.test(p.text(four.querySelector('.hc-model'))), efforts());
  fam.value = 'sonnet'; fam.onchange();
  c.querySelector('.hc-effort').value = 'medium'; c.querySelector('.hc-effort').onchange();
  ok('nothing was previewed or started yet', calls.length === 0 && !c.querySelector('.hc-start'));
  c.querySelector('.hc-review').click();
  await settle(20);
  ok('Review sends the choices and shows every call, the judge and the sizes', calls.length === 1 && calls[0][0] === 'preview' && calls[0][1].scenarioIds.length === 5
    && calls[0][1].candidateText === 'Rule one.\nRule two, changed.\n' && calls[0][1].family === 'sonnet' && calls[0][1].effort === 'medium', JSON.stringify(calls[0]));
  const plan = c.querySelector('.hc-plan-view');
  ok('…the plan: calls by situation with where each comes from, how they run, judge with why, rough tokens labeled, truncation, and that nothing is changed',
    /writer · current · Add widget 1 \(~\/scenarios · case-1 · abc1234\)/.test(p.text(plan)) && /judge · Add widget 1/.test(p.text(plan)) && /Two run at a time/.test(p.text(plan))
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
  const manage = fold(p.$('content').querySelector('[data-step="3"] .hv-more[data-part="folders"]'));
  ok('…the folder controls under Manage scenarios, open with no folder', manage.open && p.text(manage.b) === 'Hide scenario folders' && /Add folder/.test(p.text(manage.body)));
  manage.b.click();
  await settle(5);
  ok('…Hide scenario folders closes it: aria-expanded false, the body hidden', fold(p.$('content').querySelector('[data-step="3"] .hv-more[data-part="folders"]')).closed
    && p.text(manage.b) === 'Manage scenarios');
  ok('…and no <details> or <summary> on the page', noFoldElements(p.$('content')));
  p.$('content').querySelectorAll('button').find((b) => p.text(b) === 'Back to Harness').click();
  ok('Back to Harness from the setup goes to the Experiments tab', p.eval('location.hash') === '#harness/experiments', p.eval('location.hash'));
  ok('no page errors', p.errors.length === 0, p.errors.join(' | '));
}
{
  const H = (await import('./fixtures/shell-page.mjs'));
  const base = { roles: { roles: [], error: null }, workflow: { packs: [], settings: {} }, instructions: { files: [], skills: [] }, sources: { checkout: {}, packs: [] },
    evidence: { window: { days: 14 }, logs: [], builds: {}, reviews: {}, merges: {}, fieldReports: {}, reviewEvals: {}, checkBack: {} } };
  const withHistory = { ...base, scenarios: { folders: SCENARIOS.folders, comparable: SCENARIOS.scenarios, other: [] },
    results: { comparisons: [{ id: ID, createdAt: recent, status: 'done', source: PLAN.source, scenarios: 2, summary: RESULT.summary }] } };
  const p = await boot({ routes: H.routesFor({ 'GET /api/harness': withHistory, 'GET /api/harness/comparison': RESULT }), hash: '#harness/experiments' });
  const sc = p.$('content').querySelector('[data-part="scenarios"]');
  ok('the Experiments tab lists the scenarios, the folder with Remove, and past comparisons', /Add widget 1/.test(p.text(sc)) && /~\/scenarios/.test(p.text(sc)) && sc.querySelectorAll('button').some((b) => p.text(b) === 'Remove')
    && /better 1 · could not compare 1/.test(p.text(sc)), p.text(sc).slice(0, 800));
  sc.querySelectorAll('button').find((b) => p.text(b) === 'Open').click();
  ok('…a past comparison’s Open points at its results', p.eval('location.hash') === `#harness/compare/${ID}`, p.eval('location.hash'));
  p.navigate(`#harness/compare/${ID}`);
  await settle(30);
  ok('…and that link opens the results view', p.eval('S.view') === 'harness-compare' && !!p.$('content').querySelector('[data-part="summary"]'), p.eval('S.view'));
  p.$('content').querySelectorAll('button').find((b) => p.text(b) === 'Back to Harness').click();
  ok('Back to Harness from the results points at the Experiments tab', p.eval('location.hash') === '#harness/experiments', p.eval('location.hash'));
  p.navigate('#harness/experiments');
  await settle(30);
  ok('…which opens Harness on Experiments, with its past comparisons', p.eval('S.view') === 'harness' && p.$('content').querySelector('[data-tab="experiments"]').getAttribute('aria-selected') === 'true'
    && /better 1 · could not compare 1/.test(p.text(p.$('content').querySelector('[data-part="scenarios"]'))), p.eval('S.view'));
  ok('no page errors', p.errors.length === 0, p.errors.join(' | '));
}

console.log('\nharness compare: a plan answered after the choices changed is dropped');
{
  let answer;
  const asked = [];
  const routes = routesFor({
    'GET /api/harness/sources': SOURCES, 'GET /api/harness/scenarios': SCENARIOS,
    'GET /api/harness/source': () => ({ id: 'claude-global', text: 'Rule one.\n', sha256: 'a'.repeat(64) }),
    'POST /api/harness/comparisons/preview': (b) => { asked.push(b); return new Promise((res, rej) => { answer = { res, rej }; }); },
    'POST /api/harness/comparisons/start': () => { throw new Error('Start must not be reachable'); },
  });
  const p = await boot({ routes, hash: '#harness/compare' });
  const c = p.$('content');
  const ta = c.querySelector('textarea');
  await go(p, 'Next');
  ta.value = 'Rule one, changed.\n'; ta.dispatchEvent({ type: 'input', bubbles: true });
  await go(p, 'Next');
  c.querySelector('[data-scenario="s-000000000001"]').click();
  await settle(5);
  await go(p, 'Next');
  c.querySelector('.hc-review').click();
  await settle(5);
  await go(p, 'Back', 2);
  ta.value = 'Rule one, changed again.\n'; ta.dispatchEvent({ type: 'input', bubbles: true });
  await settle(5);
  await go(p, 'Next', 2);
  answer.res(PLAN);
  await settle(20);
  ok('an edit while the plan was asked for: the late plan is not shown and there is no Start', asked.length === 1 && !c.querySelector('.hc-plan-view') && !c.querySelector('.hc-start'), p.text(c.querySelector('.hc-plan')));
  c.querySelector('.hc-review').click();
  await settle(5);
  await go(p, 'Back');
  c.querySelector('[data-scenario="s-000000000001"]').click();
  await settle(5);
  answer.res(PLAN);
  await settle(20);
  ok('…the same when the situations change, every one left unchosen, and Next waits', !c.querySelector('.hc-start') && c.querySelector('.hc-review').disabled === true && navBtn(p, 'Next').disabled === true);
  c.querySelector('[data-scenario="s-000000000001"]').click();
  await settle(5);
  await go(p, 'Next');
  c.querySelector('.hc-review').click();
  await settle(5);
  c.querySelector('.hc-family').value = 'opus'; c.querySelector('.hc-family').onchange();
  answer.rej({ status: 400, body: { error: 'late failure' } });
  await settle(20);
  ok('…and a late refusal for older choices is not shown either', !/late failure/.test(p.text(c)) && !c.querySelector('.hc-start'));
  ok('no page errors', p.errors.length === 0, p.errors.join(' | '));
}

console.log('\nharness compare: the file changed after it was loaded');
{
  let text = 'Rule one.\n', sha = 'a'.repeat(64);
  const routes = routesFor({
    'GET /api/harness/sources': SOURCES, 'GET /api/harness/scenarios': SCENARIOS,
    'GET /api/harness/source': () => ({ id: 'claude-global', text, sha256: sha }),
    'POST /api/harness/comparisons/preview': () => ({ ...PLAN, current: { sha256: sha, bytes: text.length } }),
  });
  const p = await boot({ routes, hash: '#harness/compare' });
  const c = p.$('content');
  const ta = c.querySelector('textarea');
  await go(p, 'Next');
  ta.value = 'Rule one, edited.\n'; ta.dispatchEvent({ type: 'input', bubbles: true });
  await go(p, 'Next');
  c.querySelector('[data-scenario="s-000000000001"]').click();
  await settle(5);
  await go(p, 'Next');
  text = 'Rule zero.\nRule one.\n'; sha = 'c'.repeat(64);
  c.querySelector('.hc-review').click();
  await settle(40);
  ok('a plan for a different current text is not offered to start', !c.querySelector('.hc-start') && /changed since it was loaded/.test(p.text(c.querySelector('.hc-plan'))), p.text(c.querySelector('.hc-plan')));
  ok('…it points at step 2, not "above"', /Check your edit in step 2/.test(p.text(c.querySelector('.hc-plan'))) && !/above/.test(p.text(c.querySelector('.hc-plan'))));
  c.querySelector('.hc-plan').querySelectorAll('button').find((b) => p.text(b) === 'Back to edit').click();
  await settle(5);
  ok('…Back to edit opens step 2', shown(p) === '2');
  ok('…the edit is kept and the changes are now against the file as it is', c.querySelector('textarea').value === 'Rule one, edited.\n' && /Rule zero/.test(p.text(c.querySelector('.hc-diff'))) && /changed since your edit was started/.test(p.text(c)), p.text(c.querySelector('.hc-diff')));
  await go(p, 'Next', 2);
  c.querySelector('.hc-review').click();
  await settle(20);
  ok('…and reviewing again gives a plan to start', !!c.querySelector('.hc-start'));
  ok('no page errors', p.errors.length === 0, p.errors.join(' | '));
}

console.log('\nharness compare: the file changed while the plan was asked, and the user went back to step 3');
{
  let text = 'Rule one.\n', sha = 'a'.repeat(64), answer;
  const routes = routesFor({
    'GET /api/harness/sources': SOURCES, 'GET /api/harness/scenarios': SCENARIOS,
    'GET /api/harness/source': () => ({ id: 'claude-global', text, sha256: sha }),
    'POST /api/harness/comparisons/preview': () => new Promise((res) => { answer = res; }),
  });
  const p = await boot({ routes, hash: '#harness/compare' });
  const c = p.$('content');
  const ta = c.querySelector('textarea');
  await go(p, 'Next');
  ta.value = 'Rule one, edited.\n'; ta.dispatchEvent({ type: 'input', bubbles: true });
  await go(p, 'Next');
  c.querySelector('[data-scenario="s-000000000001"]').click();
  await settle(5);
  await go(p, 'Next');
  c.querySelector('.hc-review').click();
  await settle(5);
  await go(p, 'Back');
  ok('(on step 3 while the plan is asked)', shown(p) === '3');
  text = 'Rule zero.\nRule one.\n'; sha = 'c'.repeat(64);
  answer({ ...PLAN, current: { sha256: sha, bytes: text.length } });
  await settle(40);
  const notice = c.querySelector('[data-step="2"] .hc-moved');
  ok('the reload lands on step 2, the changed-file notice and the new diff in view, no Start', shown(p) === '2' && inView(notice) && /changed since your edit was started/.test(p.text(notice))
    && inView(c.querySelector('.hc-diff')) && /Rule zero/.test(p.text(c.querySelector('.hc-diff'))) && !c.querySelector('.hc-start'), `${shown(p)} | ${p.text(c.querySelector('[data-step="2"]')).slice(0, 300)}`);
  ok('…the edit is kept, and focus is on step 2', ta.value === 'Rule one, edited.\n' && p.eval('document.activeElement?.closest?.("[data-step]")?.dataset?.step') === '2');
  ok('…the scenario picks are not reachable from here without Next', !inView(c.querySelector('[data-scenario="s-000000000002"]')) && !inView(c.querySelector('.hc-review')));
  await go(p, 'Next');
  c.querySelector('[data-scenario="s-000000000002"]').click();
  await settle(5);
  await go(p, 'Next');
  ok('changing the picks after passing step 2: step 4 offers no Start until the plan is reviewed again', shown(p) === '4' && !c.querySelector('.hc-start') && c.querySelector('.hc-review').disabled === false);
  c.querySelector('.hc-review').click();
  await settle(5);
  answer({ ...PLAN, current: { sha256: sha, bytes: text.length } });
  await settle(20);
  ok('…and the plan reviewed against the new file offers Start', !!c.querySelector('.hc-start'));
  ok('no page errors', p.errors.length === 0, p.errors.join(' | '));
}

console.log('\nharness compare: no runnable model, with a ready scenario');
{
  const p = await boot({ routes: routesFor({
    'GET /api/harness/sources': { ...SOURCES, models: { families: [], efforts: {}, why: 'Comparisons run models through the Claude CLI, which is not installed (or not found).' } },
    'GET /api/harness/scenarios': SCENARIOS,
    'GET /api/harness/source': () => ({ id: 'claude-global', text: 'x\n', sha256: 'a'.repeat(64) }),
    'POST /api/harness/comparisons/preview': () => { throw new Error('Review must not be reachable'); },
  }), hash: '#harness/compare' });
  const c = p.$('content');
  await go(p, 'Next');
  const ta = c.querySelector('textarea');
  ta.value = 'y\n'; ta.dispatchEvent({ type: 'input', bubbles: true });
  await go(p, 'Next');
  c.querySelector('[data-scenario="s-000000000001"]').click();
  await settle(5);
  await go(p, 'Next');
  const warn = c.querySelector('[data-step="4"] .notice.warn');
  ok('on step 4 the no-model warning is in view and says why, with no model line or Change, and Review stays off', shown(p) === '4' && inView(warn) && /not installed/.test(p.text(warn))
    && !c.querySelector('.hc-model') && !c.querySelector('.hc-change') && c.querySelector('.hc-review').disabled === true, `${shown(p)} | ${p.text(c.querySelector('[data-step="4"]'))}`);
  ok('no page errors', p.errors.length === 0, p.errors.join(' | '));
}

console.log('\nharness compare: switching sources keeps the edit');
{
  let globalText = 'Global.\n', globalSha = 'a'.repeat(64);
  const routes = routesFor({
    'GET /api/harness/sources': { ...SOURCES, sources: [...SOURCES.sources, { id: 'build-skill', label: 'The build skill (Claude)', path: '~/.claude/skills/build/SKILL.md', exists: true, bytes: 9, sha256: 'd'.repeat(64) }] },
    'GET /api/harness/scenarios': SCENARIOS,
    'GET /api/harness/source': (_b, u) => (u.searchParams.get('id') === 'build-skill' ? { id: 'build-skill', text: 'Build.\n', sha256: 'd'.repeat(64) } : { id: 'claude-global', text: globalText, sha256: globalSha }),
  });
  const p = await boot({ routes, hash: '#harness/compare' });
  const c = p.$('content');
  const tab = (id) => c.querySelector(`[data-source="${id}"]`);
  tab('claude-global').click();
  await settle(10);
  c.querySelector('textarea').value = 'Global, edited.\n'; c.querySelector('textarea').dispatchEvent({ type: 'input', bubbles: true });
  tab('build-skill').click();
  await settle(10);
  ok('the other source shows its own text', c.querySelector('textarea').value === 'Build.\n');
  ok('…two sources: step 1 is met once one is chosen', shown(p) === '1' && navBtn(p, 'Next').disabled === false);
  tab('claude-global').click();
  await settle(10);
  ok('going back finds the edit where it was left', c.querySelector('textarea').value === 'Global, edited.\n', c.querySelector('textarea').value);
  globalText = 'Global, changed on disk.\n'; globalSha = 'e'.repeat(64);
  tab('build-skill').click();
  await settle(10);
  tab('claude-global').click();
  await settle(10);
  ok('…and when the file changed on disk meanwhile, the edit is kept and that is said', c.querySelector('textarea').value === 'Global, edited.\n' && /changed since your edit was started/.test(p.text(c)) && /changed on disk/.test(p.text(c.querySelector('.hc-diff'))));
  ok('no page errors', p.errors.length === 0, p.errors.join(' | '));
}

console.log('\nharness compare: same case in two folders, X and Y, paired checks, older-check notes');
{
  const twin = { folders: SCENARIOS.folders, scenarios: [scenario(1), scenario(2, { folder: '~/snapshot-b', caseId: 'case-1', title: 'Add widget 1', baseSha: 'fed9876' })] };
  const routes = routesFor({ 'GET /api/harness/sources': SOURCES, 'GET /api/harness/scenarios': twin, 'GET /api/harness/source': () => ({ id: 'claude-global', text: 'x\n', sha256: 'a'.repeat(64) }) });
  const p = await boot({ routes, hash: '#harness/compare' });
  const label = (n) => p.text(p.$('content').querySelector(`[data-scenario="s-00000000000${n}"]`).parentNode);
  ok('two situations with the same case and request are told apart by folder and commit', label(1) !== label(2) && /~\/scenarios · case-1 · abc1234/.test(label(1)) && /~\/snapshot-b · case-1 · fed9876/.test(label(2)), `${label(1)} | ${label(2)}`);
  const dup = { ...RESULT.scenarios[0], judge: { ...RESULT.scenarios[0].judge, better: 'same', why: 'X covers testing better, Y handles migration.' },
    verdict: { ...RESULT.scenarios[0].verdict, note: 'The older answer-key checks point the other way.' },
    checks: { current: [{ id: 'p1', text: 'first', status: 'met', note: null }, { id: 'p1', text: 'second', status: 'not met', note: null }],
      candidate: [{ id: 'p1', text: 'first', status: 'not met', note: null }, { id: 'p1', text: 'second', status: 'met', note: null }] } };
  const q = await boot({ routes: routesFor({ 'GET /api/harness/comparison': { ...RESULT, scenarios: [dup, { ...dup, id: 's-000000000003', blind: { X: 'current', Y: 'candidate' } }] } }), hash: `#harness/compare/${ID}` });
  const one = q.$('content').querySelector('[data-scenario="s-000000000001"]');
  const other = q.$('content').querySelector('[data-scenario="s-000000000003"]');
  ok('the judge’s X and Y are named beside its explanation, in each recorded order', /X is your edit and Y is current/.test(q.text(one)) && /X is current and Y is your edit/.test(q.text(other)), q.text(one).slice(0, 900));
  ok('each result says where the situation comes from', /~\/scenarios · case-1 · abc1234/.test(q.text(one)));
  const rows = one.querySelectorAll('tr').map((r) => q.text(r)).filter((t) => t.startsWith('p1:'));
  ok('older checks pair by position, so a repeated id keeps each row’s own result', rows.length === 2 && rows[0] === 'p1: firstmetnot met' && rows[1] === 'p1: secondnot metmet', J(rows));
  ok('a note says when the older checks point the other way', /older answer-key checks point the other way/.test(q.text(one)) && /older checks \(never decide\)/.test(q.text(one)));
  ok('no page errors', p.errors.length === 0 && q.errors.length === 0, [...p.errors, ...q.errors].join(' | '));
}

console.log('\nharness compare: display names in the picker and the plan, reopening');
{
  let list = [scenario(1, { caseId: 'tier-early-return', title: 'When the merge tier returns early on a text-only follow-up', request: 'When the merge tier returns early on a text-only follow-up\nKeep the review that covered it.' }), scenario(2)];
  const named = { ...PLAN, scenarios: [{ ...PLAN.scenarios[0], caseId: 'tier-early-return', title: 'When the merge tier returns early on a text-only follow-up' }] };
  const routes = routesFor({
    'GET /api/harness/sources': SOURCES, 'GET /api/harness/scenarios': () => ({ folders: SCENARIOS.folders, scenarios: list }),
    'GET /api/harness/source': () => ({ id: 'claude-global', text: 'x\n', sha256: 'a'.repeat(64) }),
    'POST /api/harness/comparisons/preview': () => named,
  });
  const p = await boot({ routes, hash: '#harness/compare' });
  const c = p.$('content');
  const title = (n) => c.querySelector(`[data-scenario="s-00000000000${n}"]`).parentNode.querySelector('.hc-scenario-title');
  ok('the picker shows the short name, the request on demand, the folder line kept', p.text(title(1)) === 'Merge tier misses text-only follow-ups' && title(1).title === 'When the merge tier returns early on a text-only follow-up\nKeep the review that covered it.'
    && /~\/scenarios · tier-early-return · abc1234/.test(p.text(title(1).parentNode)) && p.text(title(2)) === 'Add widget 2', p.text(title(1).parentNode));
  const manage = () => fold(c.querySelector('[data-step="3"] .hv-more[data-part="folders"]'));
  ok('…with a folder, Manage scenarios is closed', manage().closed && p.text(manage().b) === 'Manage scenarios');
  manage().b.click();
  await settle(5);
  ok('…Manage scenarios opens it: aria-expanded true, the folder shown', manage().open && /~\/scenarios/.test(p.text(manage().body)) && p.text(manage().b) === 'Hide scenario folders');
  manage().b.click();
  await settle(5);
  await go(p, 'Next');
  p.input(c.querySelector('textarea'), 'y\n');
  await go(p, 'Next');
  c.querySelector('[data-scenario="s-000000000001"]').click();
  await settle(5);
  await go(p, 'Next');
  c.querySelector('.hc-review').click();
  await settle(20);
  ok('the plan names each call’s situation by its short name and where it comes from', /writer · current · Merge tier misses text-only follow-ups \(~\/scenarios · tier-early-return · abc1234\)/.test(p.text(c.querySelector('.hc-plan-view'))), p.text(c.querySelector('.hc-plan-view')).slice(0, 600));
  p.navigate('#harness/experiments');
  await settle(20);
  p.navigate('#harness/compare');
  await settle(30);
  ok('reopened while the page is open: back on step 4 with the edit and the pick', shown(p) === '4' && p.$('content').querySelector('textarea').value === 'y\n'
    && p.$('content').querySelector('[data-scenario="s-000000000001"]').checked, shown(p));
  list = [scenario(2)];
  p.navigate('#harness/experiments');
  await settle(20);
  p.navigate('#harness/compare');
  await settle(30);
  ok('…and when the picked situation is gone, it opens on step 3, the first not met', shown(p) === '3' && navBtn(p, 'Next').disabled === true, shown(p));
  ok('no page errors', p.errors.length === 0, p.errors.join(' | '));
}
{
  const p = await boot({ routes: routesFor({ 'GET /api/harness/comparison': { ...RESULT, scenarios: [{ ...RESULT.scenarios[0], caseId: 'covering-close' }, RESULT.scenarios[1]] } }), hash: `#harness/compare/${ID}` });
  const head = (id) => p.text(p.$('content').querySelector(`[data-scenario="${id}"] h3`));
  ok('result headings use the short name, a record without a case id its title', head('s-000000000001') === 'Partial close and a text-only follow-up' && head('s-000000000002') === 'Add widget 2'
    && /~\/scenarios · covering-close · abc1234/.test(p.text(p.$('content').querySelector('[data-scenario="s-000000000001"]'))), `${head('s-000000000001')} | ${head('s-000000000002')}`);
  const recorded = (id) => p.$('content').querySelector(`[data-scenario="${id}"] .hc-recorded`);
  ok('…the recorded title kept beside a short name that differs, not repeated when they match', p.text(recorded('s-000000000001')) === 'Recorded as: Add widget 1' && !recorded('s-000000000002'));
  ok('no page errors', p.errors.length === 0, p.errors.join(' | '));
}

console.log('\nharness compare: reopening after the file changed under the edit');
{
  let text = 'Rule one.\n', sha = 'a'.repeat(64);
  const routes = routesFor({
    'GET /api/harness/sources': SOURCES, 'GET /api/harness/scenarios': SCENARIOS,
    'GET /api/harness/source': () => ({ id: 'claude-global', text, sha256: sha }),
    'POST /api/harness/comparisons/preview': () => ({ ...PLAN, current: { sha256: sha, bytes: text.length } }),
  });
  const p = await boot({ routes, hash: '#harness/compare' });
  const reach4 = async (edit) => {
    await go(p, 'Next');
    p.input(p.$('content').querySelector('textarea'), edit);
    await go(p, 'Next');
    p.$('content').querySelector('[data-scenario="s-000000000001"]').click();
    await settle(5);
    await go(p, 'Next');
  };
  await reach4('Rule one, edited.\n');
  ok('on step 4 before leaving', shown(p) === '4');
  const reopen = async () => { p.navigate('#harness/experiments'); await settle(20); p.navigate('#harness/compare'); await settle(40); };
  text = 'Rule zero.\nRule one.\n'; sha = 'c'.repeat(64);
  await reopen();
  const c = p.$('content');
  ok('the file changed under the edit: reopening lands on step 2 with the notice on view, no Start', shown(p) === '2' && /changed since your edit was started/.test(p.text(c.querySelector('[data-step="2"]')))
    && c.querySelector('textarea').value === 'Rule one, edited.\n' && !c.querySelector('.hc-start'), shown(p));
  await go(p, 'Next', 2);
  p.$('content').querySelector('.hc-review').click();
  await settle(20);
  ok('…stepping on and reviewing gives a plan to start', shown(p) === '4' && !!p.$('content').querySelector('.hc-start'));
  text = 'Rule one, edited.\n'; sha = 'e'.repeat(64);
  await reopen();
  ok('the file now equals the edit: reopening lands on step 2, Next waiting for a change, no Start', shown(p) === '2' && navBtn(p, 'Next').disabled === true && !p.$('content').querySelector('.hc-start'), shown(p));
  ok('no page errors', p.errors.length === 0, p.errors.join(' | '));
}

console.log('\nharness compare: a source still loading or failed does not meet step 1');
{
  let release = null, fail = false;
  const routes = routesFor({
    'GET /api/harness/sources': { ...SOURCES, sources: [...SOURCES.sources, { id: 'build-skill', label: 'The build skill (Claude)', path: '~/.claude/skills/build/SKILL.md', exists: true, bytes: 9, sha256: 'd'.repeat(64) }] },
    'GET /api/harness/scenarios': SCENARIOS,
    'GET /api/harness/source': (_b, u) => {
      if (u.searchParams.get('id') !== 'build-skill') return { id: 'claude-global', text: 'Global.\n', sha256: 'a'.repeat(64) };
      if (fail) throw { status: 500, body: { error: 'source unreadable' } };
      return new Promise((res) => { release = () => res({ id: 'build-skill', text: 'Build.\n', sha256: 'd'.repeat(64) }); });
    },
  });
  const p = await boot({ routes, hash: '#harness/compare' });
  const c = p.$('content');
  const tab = (id) => c.querySelector(`[data-source="${id}"]`);
  ok('two sources, none chosen: Next waits', navBtn(p, 'Next').disabled === true);
  tab('claude-global').click();
  await settle(10);
  ok('…one loaded: Next ready', navBtn(p, 'Next').disabled === false);
  tab('build-skill').click();
  await settle(10);
  ok('another chosen while it loads: that pill pressed, Next waits', tab('build-skill').getAttribute('aria-pressed') === 'true' && tab('claude-global').getAttribute('aria-pressed') === 'false'
    && navBtn(p, 'Next').disabled === true);
  release();
  await settle(10);
  ok('…once it lands, its text is in the box and Next is ready', c.querySelector('textarea').value === 'Build.\n' && navBtn(p, 'Next').disabled === false);
  tab('claude-global').click();
  await settle(10);
  tab('build-skill').click();
  await settle(2);
  tab('claude-global').click();
  await settle(10);
  release();
  await settle(10);
  ok('a late answer for a source no longer chosen is ignored', tab('claude-global').getAttribute('aria-pressed') === 'true' && c.querySelector('textarea').value === 'Global.\n' && navBtn(p, 'Next').disabled === false,
    c.querySelector('textarea').value);
  fail = true;
  tab('build-skill').click();
  await settle(10);
  ok('a failed load leaves Next off for that choice, the pressed pill and Next in agreement', tab('build-skill').getAttribute('aria-pressed') === 'true' && navBtn(p, 'Next').disabled === true, String(navBtn(p, 'Next').disabled));
  ok('no page errors', p.errors.length === 0, p.errors.join(' | '));
}

for (const p of pages) p.done();
console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail === 0 ? 0 : 1);
