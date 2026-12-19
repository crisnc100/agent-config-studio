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
    { name: 'advisor', unset: false, members: [{ family: 'fable', effort: 'high' }], alt: 'astra', altMember: { family: 'astra', effort: 'xhigh' }, note: 'scope calls', selection: 'ordered' },
    { name: 'builder', unset: false, members: [{ family: 'opus', effort: 'medium' }, { family: 'astra', effort: 'low' }], alt: '', altMember: null, note: 'implements from a brief', selection: 'random' },
    { name: 'judge', unset: true, members: [], alt: '', altMember: null, note: 'grades finished work', selection: 'ordered' },
    { name: 'reviewer', unset: false, members: [{ family: 'fable', effort: 'high' }, { family: 'opus', effort: 'xhigh' }], alt: '', altMember: null, note: 'reviews code', selection: 'ordered' },
  ], error: null },
  workflow: {
    packs: [
      { id: 'build', title: 'Build', command: '/build', installed: true, installedParts: ['skill'],
        workflow: { command: '/build', steps: [{ id: 'shape', label: 'Shape', what: 'Plans it.', who: 'agent' }, { id: 'build', label: 'Build', what: 'Writes it.', who: 'role', role: 'builder' }] } },
      { id: 'advisor', title: 'Advisor', command: '/advisor', installed: true, installedParts: ['skill'],
        workflow: { command: '/advisor', variants: [{ id: 'advisor', label: 'Advisor' }, { id: 'second', label: 'Second' }, { id: 'both', label: 'Both' }],
          steps: [{ id: 'ask', label: 'Advise', what: 'A verdict.', who: 'role', role: 'advisor', variants: { second: { use: 'alt' }, both: { use: 'both' } } }] } },
      { id: 'flag', title: 'Flag', command: '/flag', installed: true, installedParts: ['skill'], workflow: { command: '/flag', strip: 'files the report, no extra model.', stripWho: 'agent' } },
      { id: 'handoff', title: 'Handoff', command: '/handoff', installed: false, installedParts: [], workflow: { command: '/handoff', strip: 'writes a handoff file.' } },
      { id: 'pr', title: 'PR', command: '/pr', installed: false, installedParts: [],
        workflow: { command: '/pr', steps: [{ id: 'facts', label: 'Facts', what: 'Reads.', who: 'script', tool: 'facts' }] } },
    ],
    settings: { security: 'off', merge: { policy: 'off' }, crossFamily: 'prefer' },
  },
  instructions: {
    files: [file('claude', 'Claude', '~/.claude/CLAUDE.md', '/h/.claude/CLAUDE.md'), file('grok', 'Grok', '~/.grok/AGENTS.md', PATHS.grokAgents),
      file('codex', 'Codex', '~/.codex/AGENTS.md', '/h/.codex/AGENTS.md', false),
      { ...file('cursor', 'Cursor', '~/.cursor/acs-note.md', '/h/.cursor/acs-note.md', false, 'note'), delivery: { hook: 'current', note: 'installed', notePath: '~/.agent-config-studio/cursor/hooks/cursor-note.md' } },
      file('agy', 'Antigravity', '~/.gemini/GEMINI.md', '/h/.gemini/GEMINI.md', false), file('agy', 'Antigravity', '~/.gemini/AGENTS.md', '/h/.gemini/AGENTS.md', true, 'agreement')],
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
  scenarios: { folders: [], comparable: [], other: [{ kind: 'review-eval-case', count: 5 }],
    reviewEvalCases: { display: '~/.agent-config-studio/review-gate/eval/cases', present: true, count: 5, capped: false } },
  results: { comparisons: [],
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
  results: { comparisons: [], latestReviewEval: null },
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
  const roleRow = (name) => { const r = who.querySelectorAll('tr').find((tr) => tr.querySelector('td') && p.text(tr.querySelector('td')) === name); return r ? p.text(r) : null; };
  ok('Who does what: each model with its own effort, and how one is chosen', roleRow('builder') === 'builderOpus · medium, Astra · lowpicks one at randomimplements from a brief'
    && roleRow('reviewer') === 'reviewerFable · high, Opus · xhighfirst in orderreviews code', `${roleRow('builder')} | ${roleRow('reviewer')}`);
  ok('…a second opinion with its own effort, a one-model job, and an unset role marked', roleRow('advisor') === 'advisorFable · high · second opinion Astra · xhighits only modelscope calls'
    && /judgenot set/.test(p.text(who)), roleRow('advisor'));
  ok('…the installed packs drawn as their steps with who runs them, one-step packs too', !!who.querySelector('[data-pack="build"] .pk-flow') && who.querySelector('[data-pack="build"]').querySelectorAll('.step').length === 2
    && /Opus/.test(p.text(who.querySelector('[data-pack="build"]'))) && /files the report/.test(p.text(who.querySelector('[data-pack="flag"]'))), p.text(who).slice(0, 600));
  ok('…the packs that are not installed named, not drawn, one-step ones included', !who.querySelector('[data-pack="pr"]') && /Not installed: \/handoff, \/pr/.test(p.text(who)), p.text(who).slice(-200));
  const adv = () => who.querySelector('[data-pack="advisor"]');
  const tab = (label) => adv().querySelectorAll('button').find((b) => p.text(b) === label);
  ok('Advisor starts on its own model', tab('Advisor').getAttribute('aria-pressed') === 'true' && /Fable/.test(p.text(adv())) && !/Astra/.test(p.text(adv().querySelector('.step'))), p.text(adv()));
  tab('Both').click();
  await settle(5);
  ok('…clicking Both selects it and shows both models', tab('Both').getAttribute('aria-pressed') === 'true' && tab('Advisor').getAttribute('aria-pressed') === 'false'
    && /Fable/.test(p.text(adv().querySelector('.step'))) && /Astra/.test(p.text(adv().querySelector('.step'))), p.text(adv()));
  tab('Second').click();
  await settle(5);
  ok('…and Second shows the second opinion only', tab('Second').getAttribute('aria-pressed') === 'true' && /Astra/.test(p.text(adv().querySelector('.step'))) && !/Fable/.test(p.text(adv().querySelector('.step'))), p.text(adv()));
  const told = part(p, 'told');
  ok('What agents are told: each file with its size and age, a missing one marked', /2\.0 KB/.test(p.text(told)) && /2 days ago/.test(p.text(told)) && /~\/\.codex\/AGENTS\.mdnot found/.test(p.text(told)), p.text(told).slice(0, 400));
  const rows = told.querySelectorAll('tr');
  const openIn = (display) => rows.find((r) => p.text(r).includes(display))?.querySelectorAll('button').some((b) => p.text(b) === 'Open');
  ok('…Open only where the studio lists the file (Grok’s is listed, Claude’s fixture file is not)', openIn('~/.grok/AGENTS.md') === true && openIn('~/.claude/CLAUDE.md') === false);
  ok('…Cursor says it reads Claude’s file with the installed note, and its own override is “no local note”', /Cursor \(reads Claude’s file, with the note the Cursor pack installed at ~\/\.agent-config-studio\/cursor\/hooks\/cursor-note\.md\)/.test(p.text(told))
    && /acs-note\.mdno local note/.test(p.text(told)), p.text(told).slice(0, 900));
  ok('…Antigravity’s working agreement listed beside its guide', /Antigravity \(working agreement\)~\/\.gemini\/AGENTS\.md/.test(p.text(told)), p.text(told).slice(0, 900));
  ok('…pack versions in plain words', /Newer version here/.test(p.text(told)) && /Up to date/.test(p.text(told)) && /Not installed/.test(p.text(told)));
  const recentPart = part(p, 'recent');
  ok('What happened recently: builds, reviews, merges, reports, practice runs and check-backs', /3 builds · 2 timed · 1 h 30 min/.test(p.text(recentPart))
    && /2 reviews · 1 fix check/.test(p.text(recentPart)) && /merged 1/.test(p.text(recentPart)) && /rule gap 1/.test(p.text(recentPart))
    && /Opus caught 3\/4, missed 1, false alarms 1/.test(p.text(recentPart)) && /tighten a rule/.test(p.text(recentPart)), p.text(recentPart).slice(0, 600));
  ok('…and where the numbers come from, transcripts said to be left out', /3 records/.test(p.text(recentPart)) && /never read here/.test(p.text(recentPart)));
  const sc = part(p, 'scenarios');
  ok('Scenarios and results: the way to try a change, no scenarios yet, the practice cases and the latest run', /Try a change/.test(p.text(sc)) && /No scenarios yet/.test(p.text(sc)) && /5 cases/.test(p.text(sc))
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
  ok('no scenarios and no practice cases folder', /No scenarios yet/.test(t('scenarios')) && /No scenario folders yet/.test(t('scenarios')) && /Folder not found/.test(t('scenarios')) && !/Latest reviewer practice run/.test(t('scenarios')), t('scenarios'));
  ok('no page errors', p.errors.length === 0, p.errors.join(' | '));
}

console.log('\nharness page: a roles file that does not load, and counts that may be low');
{
  const broken = { ...FULL, roles: { roles: FULL.roles.roles.map((r) => ({ ...r, unset: true, members: [] })), error: 'roles.json line 3: unexpected token' },
    instructions: { ...FULL.instructions, files: [{ ...file('cursor', 'Cursor', '~/.cursor/acs-note.md', '/h/.cursor/acs-note.md', true, 'note'), delivery: { hook: 'missing', note: 'none' } },
      { ...file('cursor', 'Cursor', '~/.cursor/acs-note.md', '/h/.cursor/acs-note.md', true, 'note'), delivery: { hook: 'update', note: 'none' } }] },
    evidence: { ...FULL.evidence, incomplete: ['build-log'], logs: FULL.evidence.logs.map((l) => (l.key === 'build-log' ? { ...l, capped: true, incomplete: true } : l)) },
    results: { ...FULL.results, latestReviewEval: { unavailable: true, why: 'The review eval log could not be read: EISDIR' } } };
  const p = await boot({ routes: routesFor({ 'GET /api/harness': broken }), hash: '#harness' });
  const who = part(p, 'who');
  ok('the read error is shown, and no job is called “not set”', /roles file could not be read/.test(p.text(who)) && /unexpected token/.test(p.text(who)) && !/not set/.test(p.text(who)), p.text(who).slice(0, 500));
  ok('…the steps say roles are unavailable', /roles unavailable/.test(p.text(who.querySelector('[data-pack="build"]'))), p.text(who.querySelector('[data-pack="build"]')));
  const told = part(p, 'told');
  ok('Cursor without its hook does not claim to read Claude’s file; an old hook says it needs an update', /no session hook installed, so it does not get Claude’s file/.test(p.text(told))
    && /needs an update/.test(p.text(told)), p.text(told).slice(0, 600));
  const rec = part(p, 'recent');
  ok('a log read only in part says the counts may be low', /Some counts may be low: Build log/.test(p.text(rec)) && /newest records kept/.test(p.text(rec)), p.text(rec).slice(0, 900));
  ok('an unreadable eval log says so where the latest run would be', /could not be read: EISDIR/.test(p.text(part(p, 'scenarios'))), p.text(part(p, 'scenarios')));
  ok('no page errors', p.errors.length === 0, p.errors.join(' | '));
}

console.log('\nharness page: every selection mode, Cursor without an agreement, added CLIs, a damaged eval log');
{
  const roles = { roles: [...FULL.roles.roles, { name: 'fitter', unset: false, members: [{ family: 'opus', effort: 'medium' }, { family: 'astra', effort: 'medium' }], alt: '', altMember: null, note: 'task fit', selection: 'jev' }], error: null };
  const cursor = (delivery) => ({ ...file('cursor', 'Cursor', '~/.cursor/acs-note.md', '/h/.cursor/acs-note.md', false, 'note'), delivery });
  const data = { ...FULL, roles,
    instructions: { ...FULL.instructions, addedWhy: 'The CLIs added on Models are unknown: The CLI list contains invalid JSON.',
      files: [cursor({ hook: 'current', agreement: 'missing', note: 'none' }), cursor({ hook: 'current', agreement: 'ok', note: 'installed', notePath: '~/n.md', localRefused: 'it is a symbolic link' })] },
    evidence: { ...FULL.evidence, reviewEvals: { ...FULL.evidence.reviewEvals, incomplete: true, why: '1 line of the review eval log could not be read, so these results may be missing a record' } },
    results: { ...FULL.results, latestReviewEval: { ...FULL.results.latestReviewEval, incomplete: true, why: '1 line of the review eval log could not be read, so these results may be missing a record' } } };
  const p = await boot({ routes: routesFor({ 'GET /api/harness': data }), hash: '#harness' });
  const row = part(p, 'who').querySelectorAll('tr').map((r) => p.text(r)).find((t) => t.startsWith('fitter'));
  ok('the task-fit builder mode is shown in plain words, naming no tool', /picks the one that best fits the task, else the first in order/.test(row || '') && !/jev/i.test(p.text(part(p, 'who'))), row);
  const told = p.text(part(p, 'told'));
  ok('Cursor with its hook but no readable CLAUDE.md says it gets nothing', /Claude’s file cannot be read, so it gets nothing/.test(told), told.slice(0, 600));
  ok('…a refused local note is named beside the note it falls back to', /installed at ~\/n\.md; this local note is skipped because it is a symbolic link/.test(told), told.slice(0, 800));
  ok('an unreadable list of added CLIs says so', /added on Models are unknown/.test(told));
  ok('a damaged eval log says the practice runs and the latest run may be missing a record', /Reviewer practice runs may be missing a record/.test(p.text(part(p, 'recent'))) && /latest reviewer practice run may be missing a record/.test(p.text(part(p, 'scenarios'))));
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
