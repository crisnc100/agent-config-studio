import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { snapshotRealHomes, assertRealHomesUnchanged } from './real-home.mjs';
import { tempDir } from './fixtures/cleanup.mjs';

const before = snapshotRealHomes();
const home = fs.realpathSync(tempDir('acs-map-inspector-'));
process.env.HOME = home;
process.env.ACS_SUITE = 'offline';
delete process.env.CODEX_HOME;
delete process.env.GROK_HOME;
const { harnessMap } = await import('../lib/harness-map.js');
const { bootPage, routesFor, settle } = await import('./fixtures/shell-page.mjs');

const fixture = (name) => JSON.parse(fs.readFileSync(new URL('./fixtures/harness-map/' + name + '.json', import.meta.url)));
async function inspect(graph) {
  const p = await bootPage({ hash: '#harness/map', routes: routesFor({ 'GET /api/harness/map': graph }) });
  await settle(20);
  const stage = p.$('content').querySelector('.hm-stage');
  const box = stage.querySelector('.hm-inspector');
  const card = (id) => stage.querySelectorAll('.hm-node').find((b) => b.dataset.id === id);
  const select = (node) => card(node.id).click();
  const shows = (...values) => {
    for (const v of values) assert.ok(p.text(box).includes(v), v + ' missing in ' + p.text(box));
  };
  const open = (hash) => {
    box.querySelector('.hv-go').click();
    assert.equal(p.eval('location.hash'), hash);
  };
  const related = (label) => box.querySelectorAll('.hm-related').find((b) => p.text(b) === label);
  return { p, stage, box, card, select, shows, open, related };
}

{
  const g = fixture('mixed');
  const { p, stage, box, card, select, shows, related } = await inspect(g);
  shows('Select a card');
  const file = g.nodes.find((n) => n.unresolved.length);
  card(file.id).focus();
  p.key('Enter');
  shows('instruction file', file.label, file.sublabel, 'Claude Code', 'global, from the tool’s home folder', file.source.display, 'Unresolved references');
  for (const r of file.unresolved) shows(r.label, r.kind === 'instructions' ? 'instruction file' : r.kind, r.evidence.display + ':' + r.evidence.line);
  const edges = g.edges.filter((e) => e.from === file.id || e.to === file.id);
  const rows = box.querySelectorAll('.hm-connection');
  assert.equal(rows.length, edges.length);
  const verbs = p.eval('HM_LINKS');
  for (const [i, e] of edges.entries()) {
    const out = e.from === file.id;
    const other = g.nodes.find((n) => n.id === (out ? e.to : e.from));
    const verb = verbs[e.kind];
    assert.ok(verb, e.kind);
    const line = p.text(rows[i]);
    if (out) assert.ok(line.startsWith(verb[0].toUpperCase() + verb.slice(1) + ' ' + other.label), line);
    else assert.ok(line.startsWith(other.label + ' ' + verb + ' this'), line);
    for (const v of [e.certainty, e.evidence.note, e.evidence.display + (e.evidence.line ? ':' + e.evidence.line : '')]) assert.ok(line.includes(v), v);
    assert.ok(rows[i].querySelector('.hm-key-' + e.certainty));
    assert.equal(rows[i].querySelector('.hm-related').disabled, false);
  }
  const stops = stage.querySelectorAll('button').filter((b) => !b.disabled && b.getAttribute('tabindex') !== '-1');
  const next = stops[stops.indexOf(card(file.id)) + 1];
  assert.ok(box.contains(next));
  next.focus();
  assert.equal(p.eval('document.activeElement'), next);
  card(file.id).focus();
  p.key('Escape');
  shows('Select a card');
  assert.equal(box.querySelector('button'), null);
  const projectNode = g.nodes.find((n) => n.projectId);
  const project = g.projects.find((x) => x.id === projectNode.projectId);
  select(projectNode);
  shows('this project only', project.label, project.display);
  const projects = stage.querySelector('select[aria-label="Project"]');
  projects.value = 'none';
  projects.onchange();
  shows('Select a card');
  assert.equal(p.eval('HM.selected'), null);
  for (const n of g.nodes.filter((n) => n.status !== 'ok')) {
    select(n);
    shows(n.status.replace('-', ' '), n.reason);
    assert.equal(!!box.querySelector('.hm-problem'), n.status !== 'not-read');
  }
  const same = g.edges.find((e) => e.kind === 'same-as');
  card(same.from).click();
  shows('Is the same skill as build');
  related('build').click();
  assert.equal(p.eval('HM.selected'), same.to);
  const env = stage.querySelector('select[aria-label="Environment"]');
  env.value = 'claude';
  env.onchange();
  shows('Select a card');
  assert.equal(p.eval('HM.selected'), null);
  card(same.from).click();
  assert.ok(related('build (hidden by the current filter)').disabled);
  card('env:claude').click();
  assert.equal(box.querySelector('.hv-go'), null);
  p.done();
}

for (const view of ['role', 'pack', 'file', 'tools']) {
  const g = fixture(['role', 'pack'].includes(view) ? 'mixed' : 'custom');
  const n = g.nodes.find((x) => x.open?.view === view && (view !== 'file' || x.kind === 'hook'));
  if (view === 'file') n.open.path += ' #1';
  if (view === 'role') n.open.name += ' &1';
  if (view === 'pack') n.open.id += '/1';
  const { p, box, select, shows, open } = await inspect(g);
  select(n);
  if (view === 'role') {
    shows('Shared');
    for (const m of n.facts.members) shows([m.family, m.model, m.effort].join(' · '));
    open('#models&role=' + encodeURIComponent(n.open.name));
  } else if (view === 'pack') {
    shows(n.facts.description, n.facts.version, n.facts.installedVersion, 'differs');
    open('#packs/' + encodeURIComponent(n.open.id));
  } else if (view === 'tools') {
    shows('MCP server', n.facts.transport);
    open('#tools/' + n.open.tab);
  } else {
    shows(n.source.display + ':' + n.source.line, n.facts.event, n.facts.matcher, n.facts.script);
    assert.equal(box.querySelector('.hv-go'), null);
    p.ctx.__path = n.open.path;
    p.eval('S.registry = { groups: [{ entries: [{ files: [{ path: __path }] }] }] }');
    select(n);
    open('#file=' + encodeURIComponent(n.open.path));
  }
  p.done();
}

{
  const g = fixture('large');
  const n = g.nodes.find((x) => x.kind === 'skill');
  Object.assign(n, { status: 'invalid', reason: 'Bad description' });
  const { p, stage, box, card, shows, related } = await inspect(g);
  const search = stage.querySelector('.hm-search');
  p.eval('HM.view = { zoom: 1, x: -100000, y: -100000 }; hmApplyView()');
  p.input(search, n.label);
  assert.notEqual(p.eval('HM.view.x'), -100000, 'the search reframes onto the match');
  card(n.id).click();
  shows(n.label, 'Bad description');
  p.input(search, n.label.slice(0, -1));
  assert.equal(p.eval('HM.selected'), n.id, 'a search reframe that still shows the selection keeps it');
  shows(n.label, 'Bad description');
  p.eval('HM.view = { zoom: 1, x: -100000, y: -100000 }; hmApplyView()');
  p.input(search, '');
  shows('Select a card');
  assert.equal(p.eval('HM.selected'), null);
  card('env:claude').click();
  related(n.label).click();
  assert.equal(card(n.id).getAttribute('aria-current'), 'true');
  stage.querySelector('.hm-reset').click();
  stage.querySelector('.hm-group').click();
  shows('30 skills', 'skill group', '1 of 30 need a look', 'Bad description');
  assert.equal(box.querySelectorAll('.hm-member .hm-related').length, 30);
  related(n.label).click();
  assert.equal(p.eval('HM.selected'), n.id);
  p.done();
}

{
  // f1: a reframe that moves the selection out of view clears it; one that keeps it in view keeps it.
  const g = fixture('large');
  const far = g.nodes.find((x) => x.label === 'skill-30');
  const { p, stage, box, card, shows } = await inspect(g);
  const search = stage.querySelector('.hm-search');
  card('env:claude').click();
  shows('Claude Code');
  p.input(search, 'skill-30');
  assert.equal(p.eval('HM.selected'), null, 'the reframe onto skill-30 left Claude Code out of view');
  shows('Select a card');
  card(far.id).click();
  shows('skill-30');
  p.eval('HM.view = { zoom: 1, x: -100000, y: -100000 }; hmApplyView()');
  p.input(search, 'skill-30 ');
  assert.notEqual(p.eval('HM.view.x'), -100000, 'the search reframed');
  assert.equal(p.eval('HM.selected'), far.id, 'a reframe that shows the selected card keeps it');
  shows('skill-30');
  p.done();
}

{
  // Following a connection brings its card into view: from a distant search result, and into a collapsed group.
  const g = fixture('large');
  const far = g.nodes.find((x) => x.label === 'skill-30');
  const near = g.nodes.find((x) => x.label === 'skill-02');
  const { p, stage, card, related } = await inspect(g);
  const onScreen = () => p.eval('hmOnScreen([HM.model.cardOf.get(HM.selected)]).length') > 0;
  p.input(stage.querySelector('.hm-search'), 'skill-30');
  card(far.id).click();
  related('Claude Code').click();
  assert.equal(p.eval('HM.selected'), 'env:claude');
  assert.ok(onScreen(), 'Claude Code is in view after following the link: ' + JSON.stringify(p.eval('HM.view')));
  assert.equal(p.eval('document.activeElement?.dataset?.id'), 'env:claude');
  p.input(stage.querySelector('.hm-search'), '');
  stage.querySelector('.hm-reset').click();
  card('env:claude').click();
  p.eval('HM.view = { zoom: 1, x: -100000, y: -100000 }; hmApplyView()');
  related(near.label).click();
  assert.equal(p.eval('HM.selected'), near.id);
  assert.ok(onScreen(), 'a member of a collapsed group is in view after following the link');
  p.done();
}

{
  // f3: a group lists its members' connections, capped with a count, and each member's actual unresolved references.
  const g = fixture('large');
  const skills = g.nodes.filter((x) => x.kind === 'skill').sort((a, b) => (a.label < b.label ? -1 : 1));
  const odd = skills[4];
  odd.unresolved = [{ label: '/deploy-preview', kind: 'skill', evidence: { display: odd.source.display, line: 7 } }];
  for (let i = 0; i < 15; i++) {
    const a = skills[i], b = skills[i + 1];
    g.edges.push({ id: `references:${a.id}>${b.id}`, from: a.id, to: b.id, kind: 'references', certainty: 'conditional',
      evidence: { display: a.source.display, line: 3, note: 'The text names it' } });
  }
  const inGroup = new Set(skills.map((x) => x.id));
  const total = g.edges.filter((e) => inGroup.has(e.from) || inGroup.has(e.to)).length;
  assert.equal(total, 45);
  const { p, stage, box, shows } = await inspect(g);
  stage.querySelector('.hm-group').click();
  shows('30 skills', 'Connections (45)', '5 more not shown', '1 of 30 need a look');
  const rows = box.querySelectorAll('.hm-connection');
  assert.equal(rows.length, 40);
  const offers = rows.find((r) => p.text(r).startsWith('Claude Code offers skill-'));
  assert.ok(offers && offers.querySelector('.hm-key-conditional') && /~\/\.claude\/skills\/skill-\d+\/SKILL\.md/.test(p.text(offers)), offers && p.text(offers));
  const member = box.querySelectorAll('.hm-member').find((r) => p.text(r).startsWith(odd.label));
  for (const v of ['Claude Code · ok', 'Unresolved references', '/deploy-preview · skill · ' + odd.source.display + ':7']) assert.ok(p.text(member).includes(v), v + ' in ' + p.text(member));
  p.done();
}

{
  // f2: a filter that widens an open group's membership rebuilds its list and summary.
  const envs = [['claude', 'Claude Code'], ['codex', 'Codex']];
  const g = { version: 1, generatedAt: '2026-12-28T12:00:00.000Z', partial: false, coverage: [], warnings: [],
    environments: envs.map(([id, label]) => ({ id, label, status: 'present', reason: null, custom: false, nodeId: 'env:' + id })),
    projects: [], nodes: [], edges: [] };
  const node = (o) => ({ sublabel: '', scope: 'global', projectId: null, status: 'ok', reason: null, source: { display: null, path: null, line: null }, open: null, facts: {}, unresolved: [], ...o });
  for (const [id, label] of envs) g.nodes.push(node({ id: 'env:' + id, kind: 'environment', label, environment: id }));
  for (let i = 0; i < 7; i++) {
    const pid = 'project:' + String(i).padStart(16, '0');
    g.projects.push({ id: pid, label: 'proj-' + i, display: '~/code/proj-' + i, repo: null });
    for (const [env] of envs) {
      const file = env === 'claude' ? 'CLAUDE.md' : 'AGENTS.md';
      g.nodes.push(node({ id: `instructions:${env}${i}`, kind: 'instructions', label: file, environment: env, scope: 'project', projectId: pid,
        source: { display: `~/code/proj-${i}/${file}`, path: null, line: null },
        ...(env === 'codex' ? { status: 'invalid', reason: 'Bad import line' } : {}) }));
    }
  }
  g.nodes.sort((a, b) => (a.id < b.id ? -1 : 1));
  const { p, stage, box, shows } = await inspect(g);
  const env = stage.querySelector('select[aria-label="Environment"]');
  env.value = 'claude';
  env.onchange();
  const group = stage.querySelectorAll('.hm-group').find((b) => p.text(b).includes('proj-0'));
  group.click();
  shows('Members (1)', 'CLAUDE.md');
  assert.ok(!p.text(box).includes('need a look'));
  env.value = '';
  env.onchange();
  shows('Members (2)', 'CLAUDE.md', 'AGENTS.md', 'Codex · invalid', 'Bad import line', '1 of 2 need a look');
  assert.equal(box.querySelectorAll('.hm-member').length, 2);
  env.value = 'codex';
  env.onchange();
  shows('Members (1)', 'AGENTS.md', '1 of 1 need a look');
  p.done();
}

{
  // f5: shared scope says where it comes from, not who uses it.
  const g = fixture('mixed');
  const { p, box, select, shows } = await inspect(g);
  select(g.nodes.find((x) => x.id === 'role:writer'));
  shows('Shared · shared, from ACS');
  assert.ok(!/more than one|several tools|used by/i.test(p.text(box)), p.text(box));
  p.done();
}

{
  const g = fixture('custom');
  const bad = '<img src=x onerror=alert(1)>';
  const edge = g.edges[0];
  const n = g.nodes.find((x) => x.id === edge.to);
  Object.assign(n, { label: bad, reason: bad, status: 'invalid', facts: { description: bad, count: 0 } });
  n.source.display = edge.evidence.note = edge.evidence.display = bad;
  const { p, box, select, shows } = await inspect(g);
  select(n);
  shows('Items: 0');
  assert.equal(p.text(box).split(bad).length - 1, 6);
  assert.equal(box.querySelector('img'), null);
  assert.doesNotMatch(box.innerHTML, /<img/);
  p.done();
}

{
  fs.mkdirSync(path.join(home, '.claude'));
  fs.writeFileSync(path.join(home, '.claude/CLAUDE.md'), '# Local\n\nmodel-id --role absentrole\n');
  const g = harnessMap({ home });
  const { p, select, shows } = await inspect(g);
  select(g.nodes.find((n) => n.kind === 'instructions' && n.environment === 'claude'));
  shows('CLAUDE.md', 'Claude Code', 'loads', 'absentrole', '~/.claude/CLAUDE.md:3');
  p.done();
}
assertRealHomesUnchanged(before, (name, ok, detail) => assert.ok(ok, name + ' ' + detail));
console.log('Harness map inspector passed for mixed, custom, grouped and temp-HOME maps.');
