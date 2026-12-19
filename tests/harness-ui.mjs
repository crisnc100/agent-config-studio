/**
 * The Harness page in the fake DOM (tests/fixtures/shell-page.mjs) against a stubbed GET /api/harness:
 * the sidebar item, the four parts with their tables and workflow diagram, Open shown only for files the
 * studio's file list has, the empty and not-found states, and a failed read. No server, no HOME.
 */
import { bootPage, routesFor, PATHS, settle } from './fixtures/shell-page.mjs';

let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ok   ${name}`); }
  else { fail++; console.log(`  FAIL ${name}${detail ? ` — ${String(detail).slice(0, 1500)}` : ''}`); }
};
const pages = [];
const boot = async (o) => { const p = await bootPage(o); pages.push(p); await settle(20); return p; };
const recent = new Date(Date.now() - 2 * 86400000).toISOString();
const file = (harness, label, display, path, exists = true, kind = 'instructions') => ({ harness, label, kind, source: 'edited directly', path, display, exists,
  bytes: exists ? 2048 : null, modified: exists ? recent : null, open: exists ? { path, hash: `#file=${encodeURIComponent(path)}` } : null, ...(exists ? {} : { why: 'Not found' }) });
const logRow = (key, label, present, records) => ({ key, label, display: `~/.agent-config-studio/review-log/${key}.jsonl`, present, records, capped: false });

const FULL = {
  generatedAt: recent,
  roles: { roles: [
    { name: 'builder', unset: false, members: [{ family: 'opus', effort: 'medium' }, { family: 'astra', effort: 'medium' }], alt: '', altMember: null, note: 'implements from a brief' },
    { name: 'judge', unset: true, members: [], alt: '', altMember: null, note: 'grades finished work' },
  ], error: null },
  workflow: {
    packs: [
      { id: 'build', title: 'Build', command: '/build', installed: true, installedParts: ['skill'],
        workflow: { command: '/build', steps: [{ id: 'shape', label: 'Shape', what: 'Plans it.', who: 'agent' }, { id: 'build', label: 'Build', what: 'Writes it.', who: 'role', role: 'builder' }] } },
      { id: 'pr', title: 'PR', command: '/pr', installed: false, installedParts: [],
        workflow: { command: '/pr', steps: [{ id: 'facts', label: 'Facts', what: 'Reads.', who: 'script', tool: 'facts' }] } },
    ],
    settings: { security: 'off', merge: { policy: 'off' }, crossFamily: 'prefer' },
  },
  instructions: {
    files: [file('claude', 'Claude', '~/.claude/CLAUDE.md', '/h/.claude/CLAUDE.md'), file('grok', 'Grok', '~/.grok/AGENTS.md', PATHS.grokAgents),
      file('codex', 'Codex', '~/.codex/AGENTS.md', '/h/.codex/AGENTS.md', false)],
    skills: [{ name: 'build', pack: 'build', harness: 'claude', installed: { display: '~/.claude/skills/build/SKILL.md', exists: true, modified: recent, open: null },
      source: { display: 'packs/build/skills/claude/build/SKILL.md', exists: true, open: null } }],
  },
  sources: { checkout: { kind: 'git checkout', packs: true, why: null }, packs: [
    { id: 'build', installed: '1.0.0', checkout: '1.1.0', status: 'checkout is newer' },
    { id: 'review-gate', installed: '2.0.0', checkout: '2.0.0', status: 'same' },
    { id: 'pr', installed: null, checkout: '1.0.0', status: 'not installed' },
  ] },
  evidence: {
    window: { days: 14, since: recent },
    builds: { count: 3, timed: 2, totalMs: 5_400_000 }, reviews: { reviews: 2, fixChecks: 1, totalMs: 100 },
    merges: { byAction: { merged: 1 } }, fieldReports: { count: 1, byCause: { 'rule-gap': 1 } }, reasks: 1,
    branches: [], reviewEvals: { records: 1, runs: 1, families: [{ family: 'opus', records: 1, bugs: 4, caught: 3, missed: 1, clean: 2, falseAlarms: 1, errored: 0 }] },
    checkBack: { due: 1, headings: ['2026-01-02 · tighten a rule'] },
    logs: [logRow('build-log', 'Build log', true, 3), logRow('review-log', 'Review log', true, 3), logRow('merge-log', 'Merge log', true, 1),
      logRow('eval-log', 'Review eval log', true, 1), logRow('field-reports', 'Field reports', true, 1), logRow('changelog', 'Instruction changes', true, null)],
    skippedLines: 0, transcripts: { read: false, why: 'Session transcripts are never read here; tools/loop-report.mjs counts re-asks in them from the command line' },
  },
  scenarios: { folders: [], comparable: [], why: 'Scenario folders arrive in the comparison step', other: [{ kind: 'review-eval-case', count: 5 }],
    reviewEvalCases: { display: '~/.agent-config-studio/review-gate/eval/cases', present: true, count: 5, capped: false } },
  results: { comparisons: [], why: 'Comparisons arrive in the comparison step',
    latestReviewEval: { ts: recent, families: [{ family: 'opus', model: 'm', effort: 'high', totals: { bugs: 4, caught: 3, missed: 1, clean: 2, falseAlarms: 1, errored: 0 } }] } },
};

const EMPTY = {
  ...FULL,
  roles: { roles: [], error: null },
  workflow: { packs: [], settings: {} },
  instructions: { files: [file('claude', 'Claude', '~/.claude/CLAUDE.md', '/h/.claude/CLAUDE.md', false)], skills: [] },
  sources: { checkout: { kind: 'installed package', packs: false, why: 'This copy of the studio has no pack sources' }, packs: [] },
  evidence: {
    window: { days: 14, since: recent },
    builds: { count: 0, timed: 0, totalMs: 0 }, reviews: { reviews: 0, fixChecks: 0, totalMs: 0 }, merges: { byAction: {} },
    fieldReports: { count: 0, byCause: {} }, reasks: 0, branches: [], reviewEvals: { records: 0, runs: 0, families: [] }, checkBack: { due: 0, headings: [] },
    logs: [logRow('build-log', 'Build log', false, 0), logRow('review-log', 'Review log', true, 0), logRow('merge-log', 'Merge log', true, 0),
      logRow('eval-log', 'Review eval log', false, 0), logRow('field-reports', 'Field reports', true, 0), logRow('changelog', 'Instruction changes', false, null)],
    skippedLines: 0, transcripts: { read: false, why: 'x' },
  },
  scenarios: { ...FULL.scenarios, other: [{ kind: 'review-eval-case', count: 0 }], reviewEvalCases: { display: '~/x', present: false, count: 0, capped: false } },
  results: { comparisons: [], why: 'x', latestReviewEval: null },
};

const part = (p, id) => p.$('content').querySelector(`[data-part="${id}"]`);

console.log('\nharness page: sidebar and the four parts');
{
  const p = await boot({ routes: routesFor({ 'GET /api/harness': FULL }) });
  ok('the sidebar has a Harness button, last in the main list', !!p.$('btn-harness')
    && p.$('nav').querySelectorAll('.nav-item').map((b) => b.getAttribute('id')).at(-1) === 'btn-harness');
  p.$('btn-harness').click();
  await settle(20);
  ok('clicking it opens #harness', p.eval('S.view') === 'harness' && p.eval('location.hash') === '#harness', p.eval('S.view'));
  ok('the page has its heading and the four parts in order', p.text(p.$('content').querySelector('h2')) === 'Harness'
    && JSON.stringify(p.$('content').querySelectorAll('section').map((s) => s.getAttribute('data-part'))) === '["who","told","recent","scenarios"]', p.errors.join(' | '));
  const who = part(p, 'who');
  ok('Who does what: one row per role, its models in order, and an unset role marked', /builderOpus, Astramedium/.test(p.text(who)) && /judgenot set/.test(p.text(who)), p.text(who).slice(0, 300));
  ok('…the installed pack drawn as its steps with who runs them', !!who.querySelector('[data-pack="build"] .pk-flow') && who.querySelectorAll('.step').length === 2
    && /Opus/.test(p.text(who.querySelector('[data-pack="build"]'))));
  ok('…the pack that is not installed named, not drawn', !who.querySelector('[data-pack="pr"]') && /Not installed: \/pr/.test(p.text(who)));
  const told = part(p, 'told');
  ok('What agents are told: each file with its size and age, a missing one marked', /2\.0 KB/.test(p.text(told)) && /2 days ago/.test(p.text(told)) && /~\/\.codex\/AGENTS\.mdnot found/.test(p.text(told)), p.text(told).slice(0, 400));
  const rows = told.querySelectorAll('tr');
  const openIn = (display) => rows.find((r) => p.text(r).includes(display))?.querySelectorAll('button').some((b) => p.text(b) === 'Open');
  ok('…Open only where the studio lists the file (Grok’s is listed, Claude’s fixture file is not)', openIn('~/.grok/AGENTS.md') === true && openIn('~/.claude/CLAUDE.md') === false);
  ok('…pack versions in plain words', /Newer version here/.test(p.text(told)) && /Up to date/.test(p.text(told)) && /Not installed/.test(p.text(told)));
  const recentPart = part(p, 'recent');
  ok('What happened recently: builds, reviews, merges, reports, practice runs and check-backs', /3 builds · 2 timed · 1 h 30 min/.test(p.text(recentPart))
    && /2 reviews · 1 fix check/.test(p.text(recentPart)) && /merged 1/.test(p.text(recentPart)) && /rule gap 1/.test(p.text(recentPart))
    && /Opus caught 3\/4, missed 1, false alarms 1/.test(p.text(recentPart)) && /tighten a rule/.test(p.text(recentPart)), p.text(recentPart).slice(0, 600));
  ok('…and where the numbers come from, transcripts said to be left out', /3 records/.test(p.text(recentPart)) && /never read here/.test(p.text(recentPart)));
  const sc = part(p, 'scenarios');
  ok('Scenarios and results: comparisons come next, the practice cases and the latest run', /comes next/.test(p.text(sc)) && /5 cases/.test(p.text(sc))
    && /No comparisons yet/.test(p.text(sc)) && /3\/4/.test(p.text(sc)), p.text(sc));
  ok('Models and Packs are linked, not edited here', ['Change on Models', 'Manage on Packs'].every((t) => p.$('content').querySelectorAll('button').some((b) => p.text(b) === t)));
  ok('no page errors', p.errors.length === 0, p.errors.join(' | '));
}

console.log('\nharness page: empty and missing');
{
  const p = await boot({ routes: routesFor({ 'GET /api/harness': EMPTY }), hash: '#harness' });
  ok('a cold #harness link opens the page', p.eval('S.view') === 'harness');
  const t = (id) => p.text(part(p, id));
  ok('no roles and no installed steps say so', /No roles are set yet/.test(t('who')) && /No installed skill pack has steps/.test(t('who')), t('who'));
  ok('missing logs say "not found"; present but empty logs say none in the window', /Build log not found/.test(t('recent')) && /No reviews logged in the last 14 days/.test(t('recent'))
    && /No merges logged/.test(t('recent')) && /Review eval log not found/.test(t('recent')) && /Instruction changelog not found/.test(t('recent')), t('recent'));
  ok('no pack sources: said once, no table', /no pack sources/.test(t('told')) && /No packs found/.test(t('told')), t('told'));
  ok('no scenarios and no practice cases folder', /No scenarios to compare yet/.test(t('scenarios')) && /Folder not found/.test(t('scenarios')) && !/Latest reviewer practice run/.test(t('scenarios')), t('scenarios'));
  ok('no page errors', p.errors.length === 0, p.errors.join(' | '));
}

console.log('\nharness page: a failed read');
{
  const p = await boot({ routes: routesFor({ 'GET /api/harness': () => { throw { status: 500, body: { error: 'disk unreadable' } }; } }), hash: '#harness' });
  const n = p.$('content').querySelector('.notice');
  ok('the error is shown on the page, nothing else drawn', !!n && /disk unreadable/.test(p.text(n)) && !p.$('content').querySelector('section'), p.text(p.$('content')));
  ok('no page errors', p.errors.length === 0, p.errors.join(' | '));
}

for (const p of pages) p.done();
console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail === 0 ? 0 : 1);
