/**
 * The Harness page in the fake DOM (tests/fixtures/shell-page.mjs) against a stubbed GET /api/harness:
 * the sidebar item, the Overview, Configuration and Experiments tabs with their links, roles and scenarios
 * opening on demand, one pack's steps at a time, Open shown only for files the studio's file list has,
 * warnings kept in view, the empty and not-found states, and a failed read. No server, no HOME.
 */
import fs from 'node:fs';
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
const tabBtn = (p, id) => p.$('content').querySelector(`[role="tablist"] [data-tab="${id}"]`);
const showTab = async (p, id) => { tabBtn(p, id).click(); await settle(5); };
const btn = (root, p, label) => root.querySelectorAll('button').find((b) => p.text(b) === label);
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
const gets = (p) => p.requests.filter((r) => r.method === 'GET' && r.path === '/api/harness').length;
// The Map tab's own read, stubbed with a real fixture so the default tab is shown loaded, not as a read error.
const MAP = JSON.parse(fs.readFileSync(new URL('./fixtures/harness-map/custom.json', import.meta.url), 'utf8'));
const mapGets = (p) => p.requests.filter((r) => r.method === 'GET' && r.path === '/api/harness/map').length;
const mapCard = (p, id) => p.$('content').querySelectorAll('.hm-node').find((b) => b.dataset.id === id);
const mapLoaded = (p) => mapGets(p) === 1 && !!mapCard(p, 'env:claude') && p.$('content').querySelectorAll('.hm-node').length === MAP.nodes.length
  && !p.$('content').querySelector('.notice.error');

console.log('\nharness page: the sidebar, three tabs, and the Overview');
{
  const p = await boot({ routes: routesFor({ 'GET /api/harness': FULL, 'GET /api/harness/map': MAP }) });
  ok('the sidebar has a Harness button, last in the main list', !!p.$('btn-harness')
    && p.$('nav').querySelectorAll('.nav-item').map((b) => b.getAttribute('id')).at(-1) === 'btn-harness');
  p.$('btn-harness').click();
  await settle(20);
  ok('clicking it opens #harness', p.eval('S.view') === 'harness' && p.eval('location.hash') === '#harness', p.eval('S.view'));
  const c = p.$('content');
  const bar = c.querySelector('[role="tablist"]');
  const tabs = bar ? bar.querySelectorAll('[role="tab"]') : [];
  ok('the page has its heading, then four tabs in a tablist, Map first, as buttons, Map selected', p.text(c.querySelector('h2')) === 'Harness'
    && JSON.stringify(tabs.map((b) => p.text(b))) === '["Map","Overview","Configuration","Experiments"]' && tabs.every((b) => b.localName === 'button')
    && JSON.stringify(tabs.map((b) => b.getAttribute('aria-selected'))) === '["true","false","false","false"]', p.errors.join(' | ') || tabs.map((b) => p.text(b)).join(','));
  ok('…the Map does not read /api/harness', gets(p) === 0, `gets=${gets(p)}`);
  ok('…the Map loads: one GET /api/harness/map, the Claude Code card and every other card drawn, no read error', mapLoaded(p),
    `mapGets=${mapGets(p)} cards=${p.$('content').querySelectorAll('.hm-node').length} ${p.text(p.$('content').querySelector('.notice') || p.$('content')).slice(0, 200)}`);
  ok('…and a Try a change button beside the tabs, before any section', !!c.querySelector('.hv-head .hv-try') && p.text(c.querySelector('.hv-head .hv-try')) === 'Try a change');
  await showTab(p, 'overview');
  ok('Overview: #harness/overview, its tab selected, read once when first shown', p.eval('location.hash') === '#harness/overview'
    && JSON.stringify(c.querySelectorAll('[role="tablist"] [role="tab"]').map((b) => b.getAttribute('aria-selected'))) === '["false","true","false","false"]' && gets(p) === 1,
    `${p.eval('location.hash')} gets=${gets(p)}`);
  ok('Overview holds the roles, the steps and recent activity, in that order', JSON.stringify(c.querySelectorAll('section').map((s) => s.getAttribute('data-part'))) === '["roles","workflow","recent"]',
    c.querySelectorAll('section').map((s) => s.getAttribute('data-part')).join(','));

  const roles = part(p, 'roles');
  const role = (name) => roles.querySelector(`.hv-role[data-role="${name}"]`);
  const line = (name) => p.text(role(name)?.querySelector('.hv-role-line'));
  ok('roles: one line per job, each model with its own effort', line('builder') === 'builder — Opus · medium, Astra · low' && line('reviewer') === 'reviewer — Fable · high, Opus · xhigh', `${line('builder')} | ${line('reviewer')}`);
  ok('…a second opinion with its own effort, and an unset role marked', line('advisor') === 'advisor — Fable · high · second opinion Astra · xhigh' && line('judge') === 'judge — not set', `${line('advisor')} | ${line('judge')}`);
  ok('…each closed, and opening one shows how one is chosen and what it is for', ['advisor', 'builder', 'judge', 'reviewer'].every((n) => fold(role(n)).closed && inView(role(n).querySelector('.hv-role-line')) && p.text(fold(role(n)).b) === 'Details')
    && /How one is chosenpicks one at randomWhat it is forimplements from a brief/.test(p.text(role('builder')))
    && /How one is chosenits only modelWhat it is forscope calls/.test(p.text(role('advisor'))) && /How one is chosenfirst in orderWhat it is forreviews code/.test(p.text(role('reviewer')))
    && /grades finished work/.test(p.text(role('judge'))) && !/How one is chosen/.test(p.text(role('judge'))), p.text(roles).slice(0, 600));
  ok('…with Change on Models', !!btn(roles, p, 'Change on Models'));
  ok('Overview draws no <details> or <summary>', noFoldElements(p.$('content')));
  const bf = fold(role('builder'));
  bf.b.focus();
  bf.b.click();
  await settle(5);
  ok('…Details opens a role: aria-expanded true, its body shown, the button says Hide details and keeps focus', fold(role('builder')).open && p.text(fold(role('builder')).b) === 'Hide details'
    && p.eval('document.activeElement?.getAttribute("aria-controls")') === fold(role('builder')).body.id && fold(role('reviewer')).closed);
  fold(role('builder')).b.click();
  await settle(5);
  ok('…and Hide details closes it again', fold(role('builder')).closed && p.text(fold(role('builder')).b) === 'Details');
  fold(role('advisor')).b.click();
  await settle(5);

  const wf = part(p, 'workflow');
  const pill = (id) => wf.querySelector(`[data-flow="${id}"]`);
  const pressed = () => wf.querySelectorAll('[data-flow]').filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.dataset.flow);
  ok('the steps: one pill per installed pack with steps, one-step packs too; the first selected', JSON.stringify(wf.querySelectorAll('[data-flow]').map((b) => p.text(b))) === '["/build","/advisor","/flag"]'
    && JSON.stringify(pressed()) === '["build"]', wf.querySelectorAll('[data-flow]').map((b) => p.text(b)).join(','));
  ok('…only the selected pack is drawn, its steps with who runs them', wf.querySelectorAll('[data-pack]').length === 1 && !!wf.querySelector('[data-pack="build"] .pk-flow')
    && wf.querySelector('[data-pack="build"]').querySelectorAll('.step').length === 2 && /Opus/.test(p.text(wf.querySelector('[data-pack="build"]'))), p.text(wf).slice(0, 600));
  pill('flag').click();
  await settle(5);
  ok('…choosing another pack draws it in place of the first', JSON.stringify(pressed()) === '["flag"]' && wf.querySelectorAll('[data-pack]').length === 1
    && /files the report/.test(p.text(wf.querySelector('[data-pack="flag"]'))), p.text(wf).slice(0, 400));
  ok('…the packs that are not installed named, not drawn, one-step ones included', !wf.querySelector('[data-flow="pr"]') && !wf.querySelector('[data-pack="pr"]')
    && /Not installed: \/handoff, \/pr/.test(p.text(wf)) && !!btn(wf, p, 'See Packs'), p.text(wf).slice(-200));
  pill('advisor').click();
  await settle(5);
  const adv = () => wf.querySelector('[data-pack="advisor"]');
  const tab = (label) => adv().querySelectorAll('button').find((b) => p.text(b) === label);
  ok('Advisor starts on its own model', tab('Advisor').getAttribute('aria-pressed') === 'true' && /Fable/.test(p.text(adv())) && !/Astra/.test(p.text(adv().querySelector('.step'))), p.text(adv()));
  tab('Both').click();
  await settle(5);
  ok('…clicking Both selects it and shows both models', tab('Both').getAttribute('aria-pressed') === 'true' && tab('Advisor').getAttribute('aria-pressed') === 'false'
    && /Fable/.test(p.text(adv().querySelector('.step'))) && /Astra/.test(p.text(adv().querySelector('.step'))), p.text(adv()));
  tab('Second').click();
  await settle(5);
  ok('…and Second shows the second opinion only', tab('Second').getAttribute('aria-pressed') === 'true' && /Astra/.test(p.text(adv().querySelector('.step'))) && !/Fable/.test(p.text(adv().querySelector('.step'))), p.text(adv()));

  const rec = part(p, 'recent');
  const counts = rec.querySelector('.hv-counts');
  ok('recent activity: builds, reviews, merges and problems reported as counts in view', !!counts && inView(counts) && !counts.closest('.hv-more') && /3 builds · 2 timed · 1 h 30 min/.test(p.text(counts))
    && /2 reviews · 1 fix check/.test(p.text(counts)) && /merged 1/.test(p.text(counts)) && /rule gap 1/.test(p.text(counts)), p.text(rec).slice(0, 600));
  const more = rec.querySelector('.hv-more[data-part="recent-more"]');
  const moreText = p.text(fold(more).body);
  ok('…the rest under a closed Details: asked twice, practice runs, check-backs, where the numbers come from, transcripts left out', fold(more).closed && p.text(fold(more).b) === 'Details'
    && /1 report where you had to ask again/.test(moreText) && /Opus caught 3\/4, missed 1, false alarms 1/.test(moreText) && /1 change past the 14-day check/.test(moreText)
    && /tighten a rule/.test(moreText) && /3 records/.test(moreText) && /never read here/.test(moreText), moreText);
  fold(more).b.click();
  await settle(5);
  ok('…Details opens it: aria-expanded true, the body shown, the button says Hide details', fold(more).open && p.text(fold(more).b) === 'Hide details');
  ok('…and no warning when nothing is short', !rec.querySelector('.notice'));

  await showTab(p, 'configuration');
  ok('Configuration: its link, its tab selected, Harness still marked, nothing read again', p.eval('location.hash') === '#harness/configuration' && p.eval('S.view') === 'harness'
    && tabBtn(p, 'configuration').getAttribute('aria-selected') === 'true' && tabBtn(p, 'overview').getAttribute('aria-selected') === 'false'
    && p.$('btn-harness').classList.contains('active') && gets(p) === 1, `${p.eval('location.hash')} gets=${gets(p)}`);
  ok('…focus stays on the tab just chosen', p.eval('document.activeElement?.dataset?.tab') === 'configuration', p.eval('document.activeElement?.tagName'));
  ok('…the Overview is no longer drawn; Try a change still is', !part(p, 'roles') && !part(p, 'recent') && !!p.$('content').querySelector('.hv-head .hv-try'));
  const told = part(p, 'told');
  ok('What agents are told: each file with its size and age, a missing one marked', /2\.0 KB/.test(p.text(told)) && /2 days ago/.test(p.text(told)) && /~\/\.codex\/AGENTS\.mdnot found/.test(p.text(told)), p.text(told).slice(0, 400));
  const rows = told.querySelectorAll('tr');
  const openIn = (display) => rows.find((r) => p.text(r).includes(display))?.querySelectorAll('button').some((b) => p.text(b) === 'Open');
  ok('…Open only where the studio lists the file (Grok’s is listed, Claude’s fixture file is not)', openIn('~/.grok/AGENTS.md') === true && openIn('~/.claude/CLAUDE.md') === false);
  ok('…Cursor says it reads Claude’s file with the installed note, and its own override is “no local note”', /Cursor \(reads Claude’s file, with the note the Cursor pack installed at ~\/\.agent-config-studio\/cursor\/hooks\/cursor-note\.md\)/.test(p.text(told))
    && /acs-note\.mdno local note/.test(p.text(told)), p.text(told).slice(0, 900));
  ok('…Antigravity’s working agreement listed beside its guide', /Antigravity \(working agreement\)~\/\.gemini\/AGENTS\.md/.test(p.text(told)), p.text(told).slice(0, 900));
  ok('…the loop skills', /\/buildClaude~\/\.claude\/skills\/build\/SKILL\.md/.test(p.text(told)), p.text(told).slice(0, 1200));
  ok('…pack versions in plain words', /Newer version here/.test(p.text(told)) && /Up to date/.test(p.text(told)) && /Not installed/.test(p.text(told)));
  ok('…Models and Packs are linked, not edited here', ['Change on Models', 'Manage on Packs'].every((t) => !!btn(told, p, t)));

  await showTab(p, 'experiments');
  ok('Experiments: its link and its tab selected, nothing read again', p.eval('location.hash') === '#harness/experiments' && tabBtn(p, 'experiments').getAttribute('aria-selected') === 'true' && gets(p) === 1);
  ok('…with Try a change on hand', p.text(p.$('content').querySelector('.hv-head .hv-try')) === 'Try a change');
  const sc = part(p, 'scenarios');
  ok('…no scenarios yet, no comparisons yet, the practice cases and the latest run', /No scenarios yet/.test(p.text(sc)) && /No comparisons yet/.test(p.text(sc)) && /5 cases/.test(p.text(sc)) && /3\/4/.test(p.text(sc)), p.text(sc));
  const manage = sc.querySelector('.hv-more[data-part="folders"]');
  ok('…with no folder, Manage scenarios is open and shows the way to add one', fold(manage).open && p.text(fold(manage).b) === 'Hide scenario folders'
    && /No scenario folders yet/.test(p.text(fold(manage).body)) && inView(btn(manage, p, 'Add folder')) && inView(manage.querySelector('input')), p.text(manage));
  ok('Experiments draws no <details> or <summary>', noFoldElements(p.$('content')));
  fold(manage).b.click();
  await settle(5);
  ok('…Hide scenario folders closes it: aria-expanded false, the body hidden, the button says Manage scenarios', fold(manage).closed && p.text(fold(manage).b) === 'Manage scenarios');
  fold(manage).b.click();
  await settle(5);

  await showTab(p, 'overview');
  ok('back on Overview: #harness/overview, the pack and its way to run it kept, nothing read again', p.eval('location.hash') === '#harness/overview' && gets(p) === 1
    && part(p, 'workflow').querySelector('[data-flow="advisor"]').getAttribute('aria-pressed') === 'true'
    && part(p, 'workflow').querySelector('[data-pack="advisor"]').querySelectorAll('button').find((b) => p.text(b) === 'Second').getAttribute('aria-pressed') === 'true');
  {
    const r = (n) => fold(part(p, 'roles').querySelector(`.hv-role[data-role="${n}"]`));
    ok('…folds opened by hand are still open after the tab switch, the rest still closed', r('advisor').open && r('builder').closed && r('reviewer').closed
      && fold(part(p, 'recent').querySelector('.hv-more[data-part="recent-more"]')).open);
  }
  p.$('content').querySelector('.hv-head .hv-try').click();
  ok('Try a change points at #harness/compare', p.eval('location.hash') === '#harness/compare', p.eval('location.hash'));
  ok('no page errors', p.errors.length === 0, p.errors.join(' | '));
}

console.log('\nharness page: each tab’s link opens cold');
for (const [hash, id, partId] of [['#harness/overview', 'overview', 'roles'], ['#harness/configuration', 'configuration', 'told'], ['#harness/experiments', 'experiments', 'scenarios']]) {
  const p = await boot({ routes: routesFor({ 'GET /api/harness': FULL }), hash });
  ok(`${hash} opens Harness on ${id}, the sidebar marked`, p.eval('S.view') === 'harness' && p.eval('location.hash') === hash && tabBtn(p, id)?.getAttribute('aria-selected') === 'true'
    && !!part(p, partId) && p.$('btn-harness').classList.contains('active') && gets(p) === 1, `${p.eval('S.view')} ${p.eval('location.hash')}`);
  ok('…no page errors', p.errors.length === 0, p.errors.join(' | '));
}
{
  const p = await boot({ routes: routesFor({ 'GET /api/harness': FULL, 'GET /api/harness/map': MAP }), hash: '#harness' });
  ok('#harness opens Harness on Map, the sidebar marked, nothing read from /api/harness', p.eval('S.view') === 'harness' && p.eval('location.hash') === '#harness'
    && tabBtn(p, 'map')?.getAttribute('aria-selected') === 'true' && tabBtn(p, 'overview')?.getAttribute('aria-selected') === 'false' && !part(p, 'roles')
    && p.$('btn-harness').classList.contains('active') && gets(p) === 0, `${p.eval('S.view')} ${p.eval('location.hash')} gets=${gets(p)}`);
  ok('…the Map loads: one GET /api/harness/map, the Claude Code card and every other card drawn, no read error', mapLoaded(p) && gets(p) === 0,
    `mapGets=${mapGets(p)} cards=${p.$('content').querySelectorAll('.hm-node').length} gets=${gets(p)}`);
  ok('…no page errors', p.errors.length === 0, p.errors.join(' | '));
}
{
  const p = await boot({ routes: routesFor({ 'GET /api/harness': FULL }), hash: '#harness/experiments' });
  p.navigate('#harness/configuration');
  await settle(20);
  ok('a link to another tab while on the page opens that tab', p.eval('location.hash') === '#harness/configuration' && tabBtn(p, 'configuration').getAttribute('aria-selected') === 'true' && !!part(p, 'told'));
  p.navigate('#harness/elsewhere');
  await settle(20);
  ok('an unknown harness path is not taken for a tab: it lands on Home as any unknown link does', p.eval('S.view') === 'home', `${p.eval('S.view')} ${p.eval('location.hash')}`);
  ok('…no page errors', p.errors.length === 0, p.errors.join(' | '));
}

console.log('\nharness page: empty and missing');
{
  const p = await boot({ routes: routesFor({ 'GET /api/harness': EMPTY }), hash: '#harness/overview' });
  ok('a cold #harness/overview link opens the page', p.eval('S.view') === 'harness');
  const t = (id) => p.text(part(p, id));
  ok('no roles and no installed steps say so', /No roles are set yet/.test(t('roles')) && /No installed skill pack has steps/.test(t('workflow')) && !part(p, 'workflow').querySelector('[data-flow]'), t('workflow'));
  ok('missing logs say "not found"; present but empty logs say none in the window', /Build log not found/.test(t('recent')) && /No reviews logged in the last 14 days/.test(t('recent'))
    && /No merges logged/.test(t('recent')) && /Review eval log not found/.test(t('recent')) && /Instruction changelog not found/.test(t('recent')), t('recent'));
  await showTab(p, 'configuration');
  ok('no pack sources: said once, no table', /no pack sources/.test(t('told')) && /No packs found/.test(t('told')), t('told'));
  await showTab(p, 'experiments');
  ok('no scenarios and no practice cases folder', /No scenarios yet/.test(t('scenarios')) && /No scenario folders yet/.test(t('scenarios')) && /Folder not found/.test(t('scenarios')) && !/Latest reviewer practice run/.test(t('scenarios')), t('scenarios'));
  ok('no page errors', p.errors.length === 0, p.errors.join(' | '));
}

console.log('\nharness page: a roles file that does not load, and counts that may be low');
{
  const broken = { ...FULL, roles: { roles: FULL.roles.roles.map((r) => ({ ...r, unset: true, members: [] })), error: 'roles.json line 3: unexpected token' },
    instructions: { ...FULL.instructions, files: [{ ...file('cursor', 'Cursor', '~/.cursor/acs-note.md', '/h/.cursor/acs-note.md', true, 'note'), delivery: { hook: 'missing', note: 'none' } },
      { ...file('cursor', 'Cursor', '~/.cursor/acs-note.md', '/h/.cursor/acs-note.md', true, 'note'), delivery: { hook: 'update', note: 'none' } }] },
    evidence: { ...FULL.evidence, incomplete: ['build-log'], logs: FULL.evidence.logs.map((l) => (l.key === 'build-log' ? { ...l, capped: true, incomplete: true } : l.key === 'merge-log' ? { ...l, why: 'EACCES' } : l)) },
    results: { ...FULL.results, latestReviewEval: { unavailable: true, why: 'The review eval log could not be read: EISDIR' } } };
  const p = await boot({ routes: routesFor({ 'GET /api/harness': broken }), hash: '#harness/overview' });
  const roles = part(p, 'roles');
  ok('the read error is shown, and no job is drawn, none called “not set”', /roles file could not be read/.test(p.text(roles)) && /unexpected token/.test(p.text(roles)) && !/not set/.test(p.text(roles))
    && !roles.querySelector('.hv-more') && noFoldElements(roles), p.text(roles).slice(0, 500));
  ok('…the steps say roles are unavailable', /roles unavailable/.test(p.text(part(p, 'workflow').querySelector('[data-pack="build"]'))), p.text(part(p, 'workflow')));
  const rec = part(p, 'recent');
  const warns = rec.querySelectorAll('.notice.warn');
  ok('a log read only in part says the counts may be low, outside Details', warns.some((n) => /Some counts may be low: Build log/.test(p.text(n))) && warns.every((n) => inView(n) && !n.closest('.hv-more'))
    && /newest records kept/.test(p.text(fold(rec.querySelector('.hv-more[data-part="recent-more"]')).body)), p.text(rec).slice(0, 900));
  ok('…and a log that could not be read is named outside Details too', warns.some((n) => /Could not be read: Merge log/.test(p.text(n))), warns.map((n) => p.text(n)).join(' | '));
  await showTab(p, 'configuration');
  const told = part(p, 'told');
  ok('Cursor without its hook does not claim to read Claude’s file; an old hook says it needs an update', /no session hook installed, so it does not get Claude’s file/.test(p.text(told))
    && /needs an update/.test(p.text(told)), p.text(told).slice(0, 600));
  await showTab(p, 'experiments');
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
  const p = await boot({ routes: routesFor({ 'GET /api/harness': data }), hash: '#harness/overview' });
  const fitter = p.text(part(p, 'roles').querySelector('.hv-role[data-role="fitter"]'));
  ok('the task-fit builder mode is shown in plain words, naming no tool', /picks the one that best fits the task, else the first in order/.test(fitter) && !/jev/i.test(p.text(part(p, 'roles'))), fitter);
  const evalWarn = part(p, 'recent').querySelectorAll('.notice.warn').find((n) => /Reviewer practice runs may be missing a record/.test(p.text(n)));
  ok('a damaged eval log says the practice runs may be missing a record, outside Details', !!evalWarn && inView(evalWarn) && !evalWarn.closest('.hv-more'));
  await showTab(p, 'configuration');
  const told = p.text(part(p, 'told'));
  ok('Cursor with its hook but no readable CLAUDE.md says it gets nothing', /Claude’s file cannot be read, so it gets nothing/.test(told), told.slice(0, 600));
  ok('…a refused local note is named beside the note it falls back to', /installed at ~\/n\.md; this local note is skipped because it is a symbolic link/.test(told), told.slice(0, 800));
  ok('an unreadable list of added CLIs says so', /added on Models are unknown/.test(told));
  await showTab(p, 'experiments');
  ok('…and the latest run may be missing a record', /latest reviewer practice run may be missing a record/.test(p.text(part(p, 'scenarios'))));
  ok('no page errors', p.errors.length === 0, p.errors.join(' | '));
}

console.log('\nharness page: scenarios by short name, the rest on demand');
{
  const sc = (n, caseId, title, over = {}) => ({ id: `s-00000000000${n}`, folder: '~/scenarios', caseId, title, request: title, baseSha: `abc1234${n}ef`,
    contextFiles: ['a.js', 'b.js'], keyLines: { script: 3, judge: 2, expected: 2, checkedHere: 2 }, ready: true, why: null, ...over });
  const long = 'When the reviewer finds a medium issue in a stacked branch the builder should fix it before the close runs again';
  const list = [
    sc(1, 'covering-close', 'Close the review that covers only part of the branch', { request: 'Close the review that covers only part of the branch\nThen post a text-only follow-up.' }), sc(2, 'pr-facts-folds', 'raw 2'), sc(3, 'projectvista-roof', 'raw 3'),
    sc(4, 'proportionate-review', 'raw 4'), sc(5, 'revert-tests-stop', 'raw 5'), sc(6, 'tier-early-return', 'raw 6'),
    sc(7, 'other-case', long), sc(8, 'no-title-here', ''), sc(9, 'covering-close', 'Close the review that covers only part of the branch', { folder: '~/snapshot-b', baseSha: 'fed9876aa', ready: false, why: 'Its base commit is not in that project.' }),
  ];
  const data = { ...FULL, scenarios: { ...FULL.scenarios, folders: [{ path: '~/scenarios', removable: true, present: true, scenarios: 8, other: 0 }], comparable: list } };
  const p = await boot({ routes: routesFor({ 'GET /api/harness': data }), hash: '#harness/experiments' });
  const item = (n) => part(p, 'scenarios').querySelector(`.hc-item[data-scenario="s-00000000000${n}"]`);
  const name = (n) => p.text(item(n)?.querySelector('.hc-scenario-title'));
  ok('the six local cases show their short names', JSON.stringify([1, 2, 3, 4, 5, 6].map(name)) === JSON.stringify(['Partial close and a text-only follow-up', 'Deferred findings hidden in a fold',
    'ProjectVista porch roof fit', 'Lighter review for low-risk PRs', 'Stop when a fix conflicts with tests', 'Merge tier misses text-only follow-ups']), [1, 2, 3, 4, 5, 6].map(name).join(' | '));
  ok('another case shows its request, cut at a word to about 70 characters', name(7) === 'When the reviewer finds a medium issue in a stacked branch the builder…' && name(7).length <= 71, name(7));
  ok('…and one with no request shows its case id in words', name(8) === 'No title here', name(8));
  ok('each is closed; its request, folder, case, commit, files and answer key open on demand', [1, 7, 8].every((n) => fold(item(n)).closed && p.text(fold(item(n)).b) === 'Details')
    && /^RequestClose the review that covers only part of the branch Then post a text-only follow-up\.Folder~\/scenariosCasecovering-closeCommitabc12341efFiles given2Answer key2 expected points · 2 of 3 older checks run here$/.test(p.text(fold(item(1)).body)), p.text(item(1)));
  const head = (n) => item(n).querySelector('.hv-more-head');
  ok('…while closed, its name, ready state and where-line stay in view', [1, 9].every((n) => inView(head(n)) && !head(n).closest('.hv-more-body')
    && inView(head(n).querySelector('.hc-scenario-title')) && inView(head(n).querySelector('.hc-where'))));
  ok('the same case in two folders is told apart by folder and commit, each with its ready state', /~\/scenarios · covering-close · abc1234/.test(p.text(head(1)))
    && /~\/snapshot-b · covering-close · fed9876/.test(p.text(head(9))) && /ready/.test(p.text(head(1)))
    && /Its base commit is not in that project/.test(p.text(head(9))), p.text(item(9)));
  fold(item(7)).b.click();
  await settle(5);
  ok('Details opens one scenario: aria-expanded true, its facts shown, Hide details on the button; the others stay closed', fold(item(7)).open && p.text(fold(item(7)).b) === 'Hide details'
    && /RequestWhen the reviewer finds/.test(p.text(fold(item(7)).body)) && fold(item(1)).closed);
  ok('no <details> or <summary> on the scenario list', noFoldElements(p.$('content')));
  const manage = part(p, 'scenarios').querySelector('.hv-more[data-part="folders"]');
  ok('with a folder, Manage scenarios is closed and holds the folder with Remove', fold(manage).closed && p.text(fold(manage).b) === 'Manage scenarios'
    && /~\/scenarios/.test(p.text(fold(manage).body)) && !!btn(fold(manage).body, p, 'Remove') && !!btn(fold(manage).body, p, 'Add folder'));
  fold(manage).b.click();
  await settle(5);
  ok('…Manage scenarios opens it: aria-expanded true, the folder and Remove shown', fold(manage).open && inView(btn(manage, p, 'Remove')) && p.text(fold(manage).b) === 'Hide scenario folders');
  ok('no page errors', p.errors.length === 0, p.errors.join(' | '));
}

console.log('\nharness page: a failed read');
{
  const p = await boot({ routes: routesFor({ 'GET /api/harness': () => { throw { status: 500, body: { error: 'disk unreadable' } }; } }), hash: '#harness/overview' });
  const n = p.$('content').querySelector('.notice');
  ok('the error is shown on the page, nothing else drawn', !!n && /disk unreadable/.test(p.text(n)) && !p.$('content').querySelector('section') && !p.$('content').querySelector('[role="tablist"]'), p.text(p.$('content')));
  ok('no page errors', p.errors.length === 0, p.errors.join(' | '));
}

for (const p of pages) p.done();
console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail === 0 ? 0 : 1);
