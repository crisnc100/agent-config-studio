/**
 * The Harness page's Map tab (public/harness-map.js) in the fake DOM (tests/fixtures/shell-page.mjs), against each
 * graph in tests/fixtures/harness-map/ as a stubbed GET /api/harness/map, plus a generated 300-node graph:
 * the tab and its hash, cards, links and badges, the pure layout, drag, pan, zoom and fit, saved positions,
 * search and filters, keyboard use, theme tokens only, escaping, one read per page open, and the empty and
 * error states. Criteria C9-C14, C16 and C19-C23 of builds/harness-map/plan.md. No server, no HOME.
 */
import fs from 'node:fs';
import path from 'node:path';
import { bootPage, routesFor, settle, ROOT, PUB } from './fixtures/shell-page.mjs';
import { validateMap } from '../lib/harness-map-contract.js';

let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ok   ${name}`); }
  else { fail++; console.log(`  FAIL ${name}${detail ? ` — ${String(detail).slice(0, 1500)}` : ''}`); }
};
const FIX = path.join(ROOT, 'tests', 'fixtures', 'harness-map');
const fixture = (name) => JSON.parse(fs.readFileSync(path.join(FIX, `${name}.json`), 'utf8'));
const FIXTURES = ['custom', 'mixed', 'large', 'fresh'];

const now = new Date().toISOString();
const HARNESS = {
  generatedAt: now,
  roles: { roles: [], error: null },
  workflow: { packs: [], settings: {} },
  instructions: { files: [], skills: [] },
  sources: { checkout: { kind: 'installed package', packs: false, why: 'This copy of the studio has no pack sources' }, packs: [] },
  evidence: {
    window: { days: 14, since: now }, builds: { count: 0, timed: 0, totalMs: 0 }, reviews: { reviews: 0, fixChecks: 0, totalMs: 0 }, merges: { byAction: {} },
    fieldReports: { count: 0, byCause: {} }, reasks: 0, branches: [], reviewEvals: { records: 0, runs: 0, families: [] }, checkBack: { due: 0, headings: [] },
    logs: [], skippedLines: 0, transcripts: { read: false, why: 'never read here' },
  },
  scenarios: { folders: [], comparable: [], other: [], reviewEvalCases: { display: '~/x', present: false, count: 0, capped: false } },
  results: { comparisons: [], latestReviewEval: null },
};

/** A graph of 300 nodes: 250 Claude skills (one invalid), 4 hooks, 45 projects of their own repo, each with a CLAUDE.md. */
function bigGraph() {
  const base = fixture('fresh');
  const env = { ...base.environments[0], status: 'present', nodeId: 'env:claude' };
  const node = (id, kind, label, extra = {}) => ({ id, kind, label, sublabel: kind, environment: 'claude', scope: 'global', projectId: null, status: 'ok', reason: null,
    source: { display: `~/.claude/${label}`, path: null, line: null }, open: null, facts: {}, unresolved: [], ...extra });
  const hex = (i) => i.toString(16).padStart(16, '0');
  const nodes = [node('env:claude', 'environment', 'Claude Code', { sublabel: 'Harness', source: { display: null, path: null, line: null } })];
  const edges = [];
  const link = (kind, from, to, certainty) => edges.push({ id: `${kind}:${from}>${to}`, from, to, kind, certainty,
    evidence: { display: nodes.find((n) => n.id === to).source.display, line: null, note: 'n' } });
  for (let i = 0; i < 250; i++) {
    const id = `skill:${hex(i + 1)}`;
    nodes.push(node(id, 'skill', `gen-skill-${String(i).padStart(3, '0')}`, i === 117 ? { status: 'invalid', reason: 'bad' } : {}));
    link('offers', 'env:claude', id, 'conditional');
  }
  for (let i = 0; i < 4; i++) { const id = `hook:${hex(1000 + i)}`; nodes.push(node(id, 'hook', `hook-${i}`)); link('triggers', 'env:claude', id, 'conditional'); }
  const projects = [];
  for (let i = 0; i < 45; i++) {
    const pid = `project:${hex(2000 + i)}`;
    projects.push({ id: pid, label: `proj-${i}`, display: `~/code/proj-${i}`, repo: `repo:${hex(3000 + i)}` });
    const id = `instructions:${hex(4000 + i)}`;
    nodes.push(node(id, 'instructions', i === 7 ? 'AGENTS.md' : 'CLAUDE.md', { scope: 'project', projectId: pid }));
    link('loads', 'env:claude', id, 'conditional');
  }
  nodes.sort((a, b) => (a.id < b.id ? -1 : 1));
  edges.sort((a, b) => (a.id < b.id ? -1 : 1));
  return { ...base, environments: [env, ...base.environments.slice(1)], projects, nodes, edges };
}
const BIG = bigGraph();
const bigProblems = validateMap(BIG);
ok('the generated 300-node graph is a valid v1 map (validateMap)', bigProblems.length === 0, bigProblems.join('; '));
// Counts come from the loaded fixture, never written in: the fixtures follow the backend.
const CUSTOM = fixture('custom');
const N = CUSTOM.nodes.length;
const needsLook = (n) => (n.unresolved?.length || 0) > 0 || !['ok', 'not-read'].includes(n.status);
/** What an environment filter should keep: that environment's nodes, and shared nodes linked to one of them. */
const envKeep = (g, env) => {
  const by = new Map(g.nodes.map((n) => [n.id, n]));
  const own = new Set(g.nodes.filter((n) => n.environment === env).map((n) => n.id));
  const shared = g.nodes.filter((n) => n.environment == null && g.edges.some((e) => (e.from === n.id && own.has(e.to)) || (e.to === n.id && own.has(e.from)))).map((n) => n.id);
  return [...own, ...shared].filter((id) => by.has(id));
};

const pages = [];
const boot = async ({ graph, hash = '#harness/map', carry, mapRoute, harnessRoute } = {}) => {
  const routes = routesFor({
    'GET /api/harness/map': mapRoute || (() => JSON.parse(JSON.stringify(graph))),
    'GET /api/harness': harnessRoute || HARNESS,
  });
  const p = await bootPage({ routes, hash, carry });
  pages.push(p);
  await settle(20);
  return p;
};
const ev = (type, o = {}) => ({ type, bubbles: true, defaultPrevented: false, cancelBubble: false,
  preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.cancelBubble = true; }, ...o });
const map = (p) => p.$('content').querySelector('[data-part="map"]');
const cards = (p) => map(p)?.querySelectorAll('.hm-node') || [];
const card = (p, id) => cards(p).find((b) => b.dataset.id === id);
const vp = (p) => map(p).querySelector('.hm-viewport');
const edgesOf = (p) => map(p).querySelector('svg.hm-edges');
const tabBtn = (p, id) => p.$('content').querySelector(`[role="tablist"] [data-tab="${id}"]`);
const showTab = async (p, id) => { tabBtn(p, id).click(); await settle(10); };
const gets = (p, route) => p.requests.filter((r) => r.method === 'GET' && r.path === route).length;
const btnByLabel = (p, label) => map(p).querySelectorAll('button').find((b) => b.getAttribute('aria-label') === label || p.text(b) === label);
const J = (v) => JSON.stringify(v);
// Where a card is drawn, from what the page applied: the board's CSS transform, the card's left and top, the 196 × 60
// card and the 960 × 520 default viewport (the fake DOM has no layout).
const drawnAt = (p, id) => {
  const t = /translate\((-?[\d.]+)px, (-?[\d.]+)px\) scale\(([\d.]+)\)/.exec(map(p).querySelector('.hm-board').style.transform || '');
  const b = card(p, id);
  if (!t || !b) return null;
  const z = Number(t[3]);
  return { x: Number(t[1]) + parseFloat(b.style.left) * z, y: Number(t[2]) + parseFloat(b.style.top) * z, w: 196 * z, h: 60 * z };
};
const fullyIn = (r) => !!r && r.x >= 0 && r.y >= 0 && r.x + r.w <= 960 && r.y + r.h <= 520;
// The board's applied transform as numbers, and whether it shows the view `v` (translate rounded to 0.1, zoom to 0.001).
const boardT = (p) => {
  const t = /translate\((-?[\d.]+)px, (-?[\d.]+)px\) scale\(([\d.]+)\)/.exec(map(p).querySelector('.hm-board').style.transform || '');
  return t ? { x: Number(t[1]), y: Number(t[2]), zoom: Number(t[3]) } : null;
};
const showsView = (p, v) => { const t = boardT(p); return !!t && Math.abs(t.x - v.x) < 0.06 && Math.abs(t.y - v.y) < 0.06 && Math.abs(t.zoom - v.zoom) < 0.0006
  && p.text(map(p).querySelector('.hm-pct')) === `${Math.round(v.zoom * 100)}%`; };
// Every visible card drawn inside the viewport with `pad` around it, from the transform and the buttons' styles.
const allDrawnIn = (p, pad = 0) => cards(p).every((b) => { const r = drawnAt(p, b.dataset.id); return r.x >= pad - 0.15 && r.y >= pad - 0.15 && r.x + r.w <= 960 - pad + 0.15 && r.y + r.h <= 520 - pad + 0.15; });
// Rendered links as "from>to" card pairs.
const linkPairs = (p) => edgesOf(p).querySelectorAll('g.hm-edge').map((e) => `${e.getAttribute('data-from')}>${e.getAttribute('data-to')}`).sort();
// The kind as a card names it, written here rather than read from the page.
const KIND_WORD = { environment: 'environment', instructions: 'instruction file', skill: 'skill', subagent: 'subagent', command: 'command', hook: 'hook',
  'mcp-server': 'MCP server', rule: 'rule', settings: 'settings file', role: 'role', pack: 'pack' };
const STATUS_WORD = { ok: 'ok', missing: 'missing', unreadable: 'unreadable', 'not-read': 'not read', invalid: 'invalid' };
const nameOf = (n) => [n.label, KIND_WORD[n.kind], STATUS_WORD[n.status]].join(', ')
  + (n.unresolved?.length ? `, ${n.unresolved.length} unresolved ${n.unresolved.length === 1 ? 'reference' : 'references'}` : '');
/** Card boxes as [id, {x, y}] from the pure layout, and whether any two of them overlap. */
const overlaps = (pos) => {
  const list = Object.entries(pos);
  const W = 196, H = 60;
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const [, a] = list[i], [, b] = list[j];
    if (a.x < b.x + W && b.x < a.x + W && a.y < b.y + H && b.y < a.y + H) return `${list[i][0]} and ${list[j][0]}`;
  }
  return null;
};

console.log('\nharness map: the tab, its hash, and the other tabs unchanged (C9)');
{
  const p = await boot({ graph: fixture('custom') });
  const tabs = p.$('content').querySelectorAll('[role="tablist"] [role="tab"]');
  ok('#harness/map opens Harness on the Map tab at its link #harness, first of four, the sidebar marked', p.eval('S.view') === 'harness' && p.eval('location.hash') === '#harness'
    && J(tabs.map((b) => p.text(b))) === '["Map","Overview","Configuration","Experiments"]' && J(tabs.map((b) => b.getAttribute('aria-selected'))) === '["true","false","false","false"]'
    && p.$('btn-harness').classList.contains('active'), `${p.eval('location.hash')} ${tabs.map((b) => p.text(b))}`);
  ok('…the map panel is drawn in the tab panel', !!map(p) && p.$('content').querySelector('[role="tabpanel"]').dataset.panel === 'map');
  await showTab(p, 'overview');
  ok('Overview moves to #harness/overview with its content', p.eval('location.hash') === '#harness/overview' && !!p.$('content').querySelector('[data-part="roles"]') && !map(p));
  await showTab(p, 'configuration');
  ok('Configuration keeps #harness/configuration', p.eval('location.hash') === '#harness/configuration' && !!p.$('content').querySelector('[data-part="told"]'));
  await showTab(p, 'experiments');
  ok('Experiments keeps #harness/experiments', p.eval('location.hash') === '#harness/experiments' && !!p.$('content').querySelector('[data-part="scenarios"]'));
  await showTab(p, 'map');
  ok('back on Map: #harness', p.eval('location.hash') === '#harness' && !!map(p));
  ok('compare keeps its own view, #harness and #harness/map are the Map, #harness/overview is Overview, an unknown path is no tab', p.eval("viewForHash('#harness/compare').id") === 'harness-compare'
    && p.eval("viewForHash('#harness/map').id") === 'harness' && p.eval("viewForHash('#harness/overview').id") === 'harness' && p.eval("hvTabOf('#harness')") === 'map'
    && p.eval("hvTabOf('#harness/map')") === 'map' && p.eval("hvTabOf('#harness/overview')") === 'overview'
    && p.eval("hvTabOf('#harness/mapx')") === 'map' && !p.eval("viewForHash('#harness/mapx')"));
  p.navigate('#harness/map');
  await settle(5);
  ok('no page errors', p.errors.length === 0, p.errors.join(' | '));
}
{
  const p = await boot({ graph: fixture('custom'), hash: '#harness/overview' });
  p.navigate('#harness/map');
  await settle(20);
  ok('a link to #harness/map while on Overview opens the Map tab at #harness', p.eval('location.hash') === '#harness' && tabBtn(p, 'map').getAttribute('aria-selected') === 'true' && cards(p).length > 0);
  ok('…no page errors', p.errors.length === 0, p.errors.join(' | '));
}

console.log('\nharness map: one read per page open (C21)');
{
  const p = await boot({ graph: fixture('custom') });
  ok('opening the Map makes exactly one GET /api/harness/map, and no GET /api/harness yet', gets(p, '/api/harness/map') === 1 && gets(p, '/api/harness') === 0,
    `${gets(p, '/api/harness/map')} ${gets(p, '/api/harness')}`);
  await showTab(p, 'overview');
  await showTab(p, 'configuration');
  await showTab(p, 'experiments');
  ok('…the other tabs read /api/harness once between them, never the map', gets(p, '/api/harness') === 1 && gets(p, '/api/harness/map') === 1);
  await showTab(p, 'map');
  await showTab(p, 'overview');
  await showTab(p, 'map');
  ok('…switching back to Map does not read it again', gets(p, '/api/harness/map') === 1 && gets(p, '/api/harness') === 1 && cards(p).length === N);
  p.$('btn-harness').click();
  await settle(20);
  ok('…opening the page again from the sidebar is a new page open: the Map it was on reads once more', gets(p, '/api/harness/map') === 2 && gets(p, '/api/harness') === 1
    && tabBtn(p, 'map').getAttribute('aria-selected') === 'true' && cards(p).length === N);
  ok('…no page errors', p.errors.length === 0, p.errors.join(' | '));
}
{
  const p = await boot({ graph: fixture('custom'), hash: '#harness/overview' });
  for (const t of ['configuration', 'experiments', 'overview']) await showTab(p, t);
  ok('opened on Overview, Overview, Configuration and Experiments never read the map', gets(p, '/api/harness/map') === 0 && gets(p, '/api/harness') === 1);
  await showTab(p, 'map');
  ok('…the Map reads it when first shown', gets(p, '/api/harness/map') === 1 && cards(p).length === N);
  ok('…no page errors', p.errors.length === 0, p.errors.join(' | '));
}

console.log('\nharness map: cards, links, legend and badges (C10, C20, C22)');
{
  const g = fixture('custom');
  const p = await boot({ graph: g });
  ok('one card per node of the pack-free setup, each a button', cards(p).length === g.nodes.length && cards(p).every((b) => b.localName === 'button' && b.type === 'button'),
    `${cards(p).length} of ${g.nodes.length}`);
  ok('…no role or pack cards (C22)', !cards(p).some((b) => /^(role|pack):/.test(b.dataset.id)));
  const markup = edgesOf(p).innerHTML;
  const edges = edgesOf(p).querySelectorAll('g.hm-edge');
  ok('one link per edge', edges.length === g.edges.length, `${edges.length} of ${g.edges.length}`);
  const byId = new Map(edges.map((e) => [e.getAttribute('data-edge'), e]));
  const dashed = (e) => e.querySelector('path.hm-line').getAttribute('stroke-dasharray') !== null;
  ok('explicit links are solid, conditional ones dashed, each with an end dot and an arrowhead', g.edges.every((e) => {
    const n = byId.get(`${e.from}>${e.to}`);
    return n && n.classList.contains(e.certainty) && dashed(n) === (e.certainty === 'conditional') && !!n.querySelector('circle.hm-dot') && !!n.querySelector('path.hm-arrow');
  }), markup.slice(0, 600));
  ok('the SVG names no colour: the stylesheet colours links by class', !/(stroke|fill)="[^"]*"/.test(markup.replace(/stroke-dasharray="[^"]*"/g, '')));
  const c = card(p, 'skill:0cc85a67adcb215d');
  ok('a card has an icon, its label and sublabel, and an accessible name with label, kind and status', !!c.querySelector('.hm-icon svg') && p.text(c.querySelector('.hm-label')) === 'test-helper'
    && p.text(c.querySelector('.hm-sub')) === 'Custom skill' && c.getAttribute('aria-label') === 'test-helper, skill, ok', c.getAttribute('aria-label'));
  ok('…a badge exactly on the cards that need a look', cards(p).every((b) => !!b.querySelector('.hm-badge') === needsLook(g.nodes.find((n) => n.id === b.dataset.id))));
  const legend = p.text(map(p).querySelector('.hm-legend'));
  ok('the legend explains solid, dashed and the badge', /Solid: stated in a file/.test(legend) && /Dashed: conditional/.test(legend) && /needs attention/.test(legend) && !!map(p).querySelector('.hm-legend .hm-badge'), legend);
  ok('environments not set up and not read are named', /Not set up on this machine: Antigravity, Grok\./.test(p.text(map(p))) && /Not read: T3 Code — ACS has no reader/.test(p.text(map(p))));
  const envSel = map(p).querySelector('select[aria-label="Environment"]');
  const opts = envSel.querySelectorAll('option');
  ok('…and listed in the environment filter as not set up or not read, not choosable', opts.find((o) => o.value === 'grok')?.disabled && /not set up/.test(p.text(opts.find((o) => o.value === 'grok')))
    && opts.find((o) => o.value === 't3')?.disabled && /not read/.test(p.text(opts.find((o) => o.value === 't3'))) && !opts.find((o) => o.value === 'claude').disabled);
  ok('the status chip counts items and links', new RegExp(`${N} items, ${g.edges.length} links`).test(p.text(map(p).querySelector('.hm-chip'))), p.text(map(p).querySelector('.hm-chip')));
  ok('no page errors', p.errors.length === 0, p.errors.join(' | '));
}
{
  const g = fixture('mixed');
  const p = await boot({ graph: g });
  const badge = (id) => !!card(p, id)?.querySelector('.hm-badge');
  ok('mixed: missing, unreadable, invalid and unresolved get a badge', ['instructions:8dd53eabed91ae77', 'instructions:ccc6a8661d8872df', 'subagent:c273e5446b5e366e',
    'skill:debbcc7826775018', 'instructions:b6895f9590f030d7'].every(badge));
  ok('…the instruction file with unresolved references says how many in its name', new RegExp(`${g.nodes.find((n) => n.id === 'instructions:b6895f9590f030d7').unresolved.length} unresolved references`)
    .test(card(p, 'instructions:b6895f9590f030d7').getAttribute('aria-label')), card(p, 'instructions:b6895f9590f030d7').getAttribute('aria-label'));
  ok('…a badge exactly on the cards that need a look', cards(p).every((b) => !!b.querySelector('.hm-badge') === needsLook(g.nodes.find((n) => n.id === b.dataset.id))));
  ok('…a not-read file shows no warning badge, and says “not read”', !badge('settings:2f82d0e24b09e154') && /not read/.test(card(p, 'settings:2f82d0e24b09e154').getAttribute('aria-label')));
  ok('…ok cards have none', !badge('skill:1c2dcc1ef02d9ed6') && !badge('role:builder') && !badge('pack:review-gate'));
  ok('…roles and packs sit in the shared lane; the worktree and its repo share one project lane', map(p).querySelectorAll('.hm-lane').some((l) => p.text(l).startsWith('Shared'))
    && map(p).querySelectorAll('.hm-lane').filter((l) => /checkouts/.test(p.text(l))).length === 1, map(p).querySelectorAll('.hm-lane').map((l) => p.text(l)).join(' | '));
  ok('…every node a card (two project groups stay open)', cards(p).length === g.nodes.length, `${cards(p).length}`);
  ok('no page errors', p.errors.length === 0, p.errors.join(' | '));
}
{
  const g = fixture('large');
  const p = await boot({ graph: g });
  ok('large: 30 skills of one environment fold into one group card with a count', cards(p).length === 3 && p.text(card(p, 'group:kind:skill:claude:global').querySelector('.hm-label')) === '30 skills'
    && p.text(card(p, 'group:kind:skill:claude:global').querySelector('.hm-count')) === '30', cards(p).map((b) => b.dataset.id).join(','));
  ok('…its links fold into one', edgesOf(p).querySelectorAll('g.hm-edge').length === 2);
  ok('…the partial answer is said, with its warning', /Only part of your setup is shown/.test(p.text(map(p))) && /Stopped walking ~\/code after 3 s/.test(p.text(map(p))));
  card(p, 'group:kind:skill:claude:global').click();
  await settle(5);
  ok('…a click opens the group: every skill a card, focus on the first', cards(p).length === 32 && p.eval('document.activeElement?.dataset?.id')?.startsWith('skill:'));
  ok('no page errors', p.errors.length === 0, p.errors.join(' | '));
}
{
  const p = await boot({ graph: BIG });
  const ids = cards(p).map((b) => b.dataset.id);
  ok('300 nodes: the 250 skills are one group, more than 6 project groups start collapsed, one card each', ids.includes('group:kind:skill:claude:global')
    && ids.filter((i) => i.startsWith('group:project:')).length === 45 && ids.length === 1 + 1 + 4 + 45, `${ids.length}`);
  ok('…a group with a member that needs a look has a badge; one without has none', !!card(p, 'group:kind:skill:claude:global').querySelector('.hm-badge')
    && !card(p, `group:project:${BIG.projects[0].repo}`).querySelector('.hm-badge'));
  ok('…a project group card counts its items', p.text(card(p, `group:project:${BIG.projects[0].repo}`).querySelector('.hm-sub')) === '1 item');
  ok('…links to collapsed members go to their group card', edgesOf(p).querySelectorAll('g.hm-edge').length === 1 + 4 + 45);
  ok('no page errors', p.errors.length === 0, p.errors.join(' | '));
}
{
  const p = await boot({ graph: fixture('fresh') });
  const empty = map(p).querySelector('[data-part="map-empty"]');
  const t = p.text(empty);
  ok('fresh HOME: the empty state says what was looked for and which environments are not set up (C22)', !!empty && /Nothing to map yet/.test(t)
    && /Looked for instruction files, skills, subagents/.test(t) && /Not set up on this machine: Claude Code, Codex, Cursor, Antigravity, Grok\./.test(t) && /Not read: T3 Code/.test(t) && cards(p).length === 0, t);
  ok('…no canvas is drawn', !map(p).querySelector('.hm-viewport'));
  ok('no page errors', p.errors.length === 0, p.errors.join(' | '));
}

console.log('\nharness map: the pure layout, on every fixture and on 300 nodes (C10)');
{
  const p = await boot({ graph: fixture('custom') });
  for (const [name, g] of [...FIXTURES.map((n) => [n, fixture(n)]), ['300 nodes', BIG]]) {
    p.ctx.__g = g;
    const collapsed = p.eval('hmLayout(hmModel(__g, {})).pos');
    const all = p.eval('(() => { const ids = hmIds(__g); return hmLayout(hmModel(__g, { expanded: ids })).pos; })()');
    const visible = p.eval('[...hmModel(__g, {}).cards.keys()]');
    ok(`${name}: every visible card placed, none overlapping, collapsed and with every group open`, overlaps(collapsed) === null && overlaps(all) === null
      && visible.every((id) => collapsed[id]) && Object.keys(all).length === g.nodes.length, overlaps(collapsed) || overlaps(all) || `${Object.keys(all).length}`);
    ok(`${name}: the same graph lays out the same way twice`, J(p.eval('hmLayout(hmModel(__g, {})).pos')) === J(collapsed));
  }
  p.ctx.__g = fixture('custom');
  const lanes = p.eval('hmModel(__g, {}).lanes.map((l) => l.label)');
  ok('lanes: one per environment with items, in the contract’s order, then the projects', J(lanes) === '["Claude Code","Codex","Cursor","web-app"]', J(lanes));
  p.ctx.__g = fixture('mixed');
  ok('mixed: environments, then Shared, then one lane for the repo’s two checkouts', J(p.eval('hmModel(__g, {}).lanes.map((l) => l.label)')) === '["Claude Code","Codex","Antigravity","mycli","Shared","api"]',
    J(p.eval('hmModel(__g, {}).lanes.map((l) => l.label)')));
  ok('…projects sharing a repo form one group', J(p.eval('hmProjectGroups(__g).map((g) => [g.label, g.projectIds.length])')) === '[["api",2]]');
}

console.log('\nharness map: pure view maths, search, filters and saved positions');
{
  const p = await boot({ graph: fixture('custom') });
  const near = (a, b) => Math.abs(a - b) < 1e-6;
  const v = { zoom: 0.8, x: 40, y: -12 };
  p.ctx.__v = v;
  const b = p.eval('hmToBoard(__v, 300, 200)');
  const s = p.eval('hmToScreen(__v, ' + b.x + ', ' + b.y + ')');
  ok('screen to board and back is the same point', near(s.x, 300) && near(s.y, 200));
  const z = p.eval('hmZoomAt(__v, 300, 200, 1.7)');
  p.ctx.__z = z;
  const b2 = p.eval('hmToBoard(__z, 300, 200)');
  ok('zoom at a point keeps that board point under it', near(b2.x, b.x) && near(b2.y, b.y) && z.zoom === 1.7);
  ok('…and zoom is held between 25% and 250%', p.eval('hmZoomAt(__v, 0, 0, 99).zoom') === 2.5 && p.eval('hmZoomAt(__v, 0, 0, 0.01).zoom') === 0.25);
  const fit = p.eval('hmFit({ x: 100, y: 50, w: 2000, h: 400 }, 960, 520)');
  p.ctx.__f = fit;
  const tl = p.eval('hmToScreen(__f, 100, 50)'), br = p.eval('hmToScreen(__f, 2100, 450)');
  ok('fit frames the box inside the viewport, centred', tl.x >= 31.9 && tl.y >= 31.9 && br.x <= 928.1 && br.y <= 488.1 && near(tl.x + br.x, 960), J([tl, br]));

  p.ctx.__g = fixture('custom');
  const node = (id) => `__g.nodes.find((n) => n.id === '${id}')`;
  ok('search matches label, kind, path and description, every word', p.eval(`hmMatches(${node('skill:0cc85a67adcb215d')}, 'helper zebra')`) === false
    && p.eval(`hmMatches(${node('skill:0cc85a67adcb215d')}, 'test-helper skill')`) && p.eval(`hmMatches(${node('mcp-server:29cbafd6ecfa0f6d')}, 'MCP')`)
    && p.eval(`hmMatches(${node('skill:0cc85a67adcb215d')}, '~/.claude/skills')`) && !p.eval(`hmMatches(${node('skill:0cc85a67adcb215d')}, '')`));
  const codex = p.eval("[...hmFilter(__g, { env: 'codex' })]");
  ok('the environment filter keeps that environment’s items only', codex.length > 0 && codex.every((id) => p.eval(`${node(id)}.environment`) === 'codex' || p.eval(`${node(id)}.environment`) === null)
    && codex.includes('instructions:c09018e9cf9d933d') && !codex.includes('env:claude'), J(codex));
  p.ctx.__m = fixture('mixed');
  const claude = p.eval("[...hmFilter(__m, { env: 'claude' })]");
  ok('…a shared item stays when it links to that environment’s items, goes when it does not', claude.includes('role:reviewer') && claude.includes('pack:review-gate') && !claude.includes('skill:308603a9e0669f06'), J(claude));
  const none = p.eval("[...hmFilter(__g, { project: 'none' })]");
  const proj = p.eval("[...hmFilter(__g, { project: hmProjectGroups(__g)[0].id })]");
  ok('the project filter: global only, or global plus that project', none.length === CUSTOM.nodes.filter((n) => !n.projectId).length && !none.includes('rule:a396aade60f28ec4') && proj.length === N, `${none.length} ${proj.length}`);

  p.ctx.__ids = new Set(['a', 'b', 'c']);
  const loaded = p.eval(`hmLoadPositions('${J({ a: { x: 1, y: 2 }, gone: { x: 3, y: 4 }, b: { x: 'x', y: 1 }, c: { x: 5, y: 6 } })}', __ids)`);
  ok('saved positions: unknown ids and bad numbers dropped', J(loaded) === J({ a: { x: 1, y: 2 }, c: { x: 5, y: 6 } }), J(loaded));
  ok('…bad JSON is no positions', J(p.eval("hmLoadPositions('{nope', __ids)")) === '{}' && J(p.eval("hmLoadPositions('[1]', __ids)")) === '{}');
  const many = p.eval('(() => { const o = {}; const ids = new Set(); for (let i = 0; i < 2100; i++) { o[`n${i}`] = { x: i, y: i }; ids.add(`n${i}`); } return { saved: Object.keys(JSON.parse(hmSavePositions(o))), loaded: Object.keys(hmLoadPositions(JSON.stringify(o), ids)) }; })()');
  ok('…at most 2000 kept, the newest', many.saved.length === 2000 && many.saved[0] === 'n100' && many.loaded.length === 2000 && many.loaded.at(-1) === 'n2099');
  const from = { x: 0, y: 0 };
  p.ctx.__pts = { r: { x: 300, y: 10 }, d: { x: 0, y: 200 }, far: { x: 900, y: 0 }, l: { x: -300, y: 0 } };
  ok('nearest card in an arrow’s direction', p.eval(`hmNearest(${J(from)}, __pts, 'ArrowRight')`) === 'r' && p.eval(`hmNearest(${J(from)}, __pts, 'ArrowDown')`) === 'd'
    && p.eval(`hmNearest(${J(from)}, __pts, 'ArrowLeft')`) === 'l' && p.eval(`hmNearest(${J(from)}, __pts, 'ArrowUp')`) === null);
}

console.log('\nharness map: drag, pan, zoom, fit, saved and reset (C11)');
{
  const g = fixture('custom');
  const p = await boot({ graph: g });
  const id = 'skill:0cc85a67adcb215d';
  const drag = async (target, dx, dy) => {
    target.dispatchEvent(ev('pointerdown', { clientX: 100, clientY: 100, button: 0, pointerId: 1 }));
    vp(p).dispatchEvent(ev('pointermove', { clientX: 100 + dx / 2, clientY: 100 + dy / 2, pointerId: 1 }));
    vp(p).dispatchEvent(ev('pointermove', { clientX: 100 + dx, clientY: 100 + dy, pointerId: 1 }));
    vp(p).dispatchEvent(ev('pointerup', { clientX: 100 + dx, clientY: 100 + dy, pointerId: 1 }));
    // A browser sends a click right after pointerup when the pointer went down and up on the same element.
    target.dispatchEvent(ev('click', { detail: 1 }));
    await settle(2);
  };
  ok('the map is framed when first shown: every card inside the viewport', p.eval('Object.values(HM.at).every((a) => { const s = hmToScreen(HM.view, a.x, a.y), e = hmToScreen(HM.view, a.x + 196, a.y + 60); return s.x >= 0 && s.y >= 0 && e.x <= 960 && e.y <= 520; })')
    && showsView(p, p.eval('HM.view')) && allDrawnIn(p), J([p.eval('HM.view'), boardT(p)]));
  const pathOf = () => edgesOf(p).querySelectorAll('g.hm-edge').find((e) => e.getAttribute('data-to') === id).querySelector('path.hm-line').getAttribute('d');
  p.eval('HM.view = { zoom: 1, x: 0, y: 0 }; hmApplyView()');
  const start = p.eval(`({ ...HM.at['${id}'] })`);
  const before = pathOf();
  await drag(card(p, id), 50, 30);
  const at1 = p.eval(`HM.at['${id}']`);
  ok('drag at zoom 1 moves the card by the pointer’s distance', at1.x === start.x + 50 && at1.y === start.y + 30 && card(p, id).style.left === `${start.x + 50}px` && card(p, id).style.top === `${start.y + 30}px`, J([start, at1]));
  ok('…and its links follow', pathOf() !== before);
  ok('…a drag is not a selection', !card(p, id).classList.contains('hm-sel') && p.eval('HM.selected') === null);
  p.eval('HM.view = { zoom: 2, x: 10, y: 10 }; hmApplyView()');
  const before2 = pathOf();
  await drag(card(p, id), 50, 30);
  const at2 = p.eval(`HM.at['${id}']`);
  ok('drag at zoom 2 moves it half as far on the board, the button with it', at2.x === at1.x + 25 && at2.y === at1.y + 15
    && card(p, id).style.left === `${at1.x + 25}px` && card(p, id).style.top === `${at1.y + 15}px`, J([at1, at2, card(p, id).style.left, card(p, id).style.top]));
  ok('…and its links follow at zoom 2 too', pathOf() !== before2);
  ok('…the board shows the zoom', /scale\(2\)/.test(map(p).querySelector('.hm-board').style.transform) && p.text(map(p).querySelector('.hm-pct')) === '200%');
  const v0 = p.eval('({ ...HM.view })');
  await drag(vp(p), -40, 25);
  ok('dragging the background pans', J(p.eval('HM.view')) === J({ zoom: 2, x: v0.x - 40, y: v0.y + 25 }) && showsView(p, { zoom: 2, x: v0.x - 40, y: v0.y + 25 }), J([p.eval('HM.view'), boardT(p)]));
  const bp = p.eval('hmToBoard(HM.view, 320, 180)');
  vp(p).dispatchEvent(ev('wheel', { deltaY: -300, clientX: 320, clientY: 180 }));
  const bp2 = p.eval('hmToBoard(HM.view, 320, 180)');
  ok('the wheel zooms at the point under the cursor', p.eval('HM.view.zoom') > 2 && Math.abs(bp.x - bp2.x) < 1e-6 && Math.abs(bp.y - bp2.y) < 1e-6
    && showsView(p, p.eval('HM.view')) && boardT(p).zoom > 2, J([p.eval('HM.view'), boardT(p)]));
  const zb = p.eval('HM.view.zoom');
  btnByLabel(p, 'Zoom out').click();
  ok('Zoom out and Zoom in step the zoom', Math.abs(p.eval('HM.view.zoom') - zb / 1.2) < 1e-9 && showsView(p, { ...p.eval('HM.view'), zoom: zb / 1.2 }), J(boardT(p)));
  btnByLabel(p, 'Zoom in').click();
  ok('…back again', Math.abs(p.eval('HM.view.zoom') - zb) < 1e-9 && showsView(p, { ...p.eval('HM.view'), zoom: zb }), J(boardT(p)));
  btnByLabel(p, 'Fit to view').click();
  ok('Fit frames every visible card, the dragged one too', p.eval('Object.values(HM.at).every((a) => { const s = hmToScreen(HM.view, a.x, a.y), e = hmToScreen(HM.view, a.x + 196, a.y + 60); return s.x >= 31.9 && s.y >= 31.9 && e.x <= 928.1 && e.y <= 488.1; })')
    && showsView(p, p.eval('HM.view')) && allDrawnIn(p, 32), J(boardT(p)));
  const fitZoom = p.eval('HM.view.zoom');
  btnByLabel(p, 'Zoom in').click();
  btnByLabel(p, 'Zoom in').click();
  const chosen = p.eval('HM.view.zoom');
  ok('T-f3: the zoom saved before the reload is a chosen one, not what Fit gives', Math.abs(chosen - fitZoom * 1.44) < 1e-9 && JSON.parse(p.store.get('acs.harnessMap.view')).zoom === chosen);
  const saved = JSON.parse(p.store.get('acs.harnessMap.positions'));
  ok('the moved card’s position and the zoom are saved through store, under acs.harnessMap', J(saved[id]) === J(at2) && Object.keys(saved).length === 1 && !!JSON.parse(p.store.get('acs.harnessMap.view')).zoom);

  const carry = [...p.store, ['acs.harnessMap.positions', JSON.stringify({ ...saved, 'skill:gone0000000000000': { x: 1, y: 1 } })]];
  const q = await boot({ graph: g, carry });
  ok('after a reload the card is where it was left, at the saved zoom', J(q.eval(`HM.at['${id}']`)) === J(at2) && q.eval('HM.view.zoom') === p.eval('HM.view.zoom') && card(q, id).style.left === `${at2.x}px`,
    J([q.eval(`HM.at['${id}']`), q.eval('HM.view')]));
  ok('T-f3: …the reload restores that chosen zoom, not a fresh Fit', q.eval('HM.view.zoom') === chosen && chosen !== fitZoom, J([q.eval('HM.view'), chosen, fitZoom]));
  ok('…a saved id the graph no longer has is pruned from storage', !('skill:gone0000000000000' in JSON.parse(q.store.get('acs.harnessMap.positions'))) && id in JSON.parse(q.store.get('acs.harnessMap.positions')));
  btnByLabel(q, 'Reset layout').click();
  ok('Reset layout puts every card back where the layout puts it, and clears what was saved', J(q.eval(`HM.at['${id}']`)) === J(q.eval(`HM.layout.pos['${id}']`))
    && q.store.get('acs.harnessMap.positions') === '{}' && !q.store.get('acs.harnessMap.view') && q.eval('HM.view') !== null);
  const r = await boot({ graph: g, carry: [...q.store] });
  ok('…and a reload after it shows the auto layout, framed', J(r.eval(`HM.at['${id}']`)) === J(r.eval(`HM.layout.pos['${id}']`)) && r.eval('HM.view') !== null);
  ok('no page errors', [p, q, r].every((x) => x.errors.length === 0), [p, q, r].flatMap((x) => x.errors).join(' | '));
}
{
  const p = await boot({ graph: fixture('custom'), carry: [['acs.harnessMap.positions', 'not json'], ['acs.harnessMap.view', '{"zoom":"x"}']] });
  ok('broken saved values are ignored: the auto layout, framed', cards(p).length === N && p.eval('HM.view') !== null && p.errors.length === 0, p.errors.join(' | '));
}

console.log('\nharness map: search and filters (C12)');
{
  const p = await boot({ graph: fixture('custom') });
  const search = map(p).querySelector('input.hm-search');
  p.input(search, 'helper');
  await settle(2);
  ok('search highlights the matching card and dims the rest', card(p, 'skill:0cc85a67adcb215d').classList.contains('hm-hit')
    && cards(p).filter((b) => b.classList.contains('hm-hit')).length === 1 && cards(p).filter((b) => b.classList.contains('hm-dim')).length === N - 1);
  ok('…links that touch no match are dimmed', edgesOf(p).querySelectorAll('g.hm-edge').filter((e) => !e.classList.contains('hm-dim')).every((e) => [e.getAttribute('data-from'), e.getAttribute('data-to')].includes('skill:0cc85a67adcb215d')));
  {
    const hit = 'skill:0cc85a67adcb215d';
    const all = [...new Set(CUSTOM.edges.map((e) => `${e.from}>${e.to}`))].sort();
    const touching = all.filter((k) => k.split('>').includes(hit));
    const dimRight = edgesOf(p).querySelectorAll('g.hm-edge').every((e) => e.classList.contains('hm-dim') === ![e.getAttribute('data-from'), e.getAttribute('data-to')].includes(hit));
    ok('bf45ec f2: …every fixture link is still drawn, each dimmed exactly when neither end matches, the two touching test-helper not', J(linkPairs(p)) === J(all) && dimRight && touching.length === 2
      && edgesOf(p).querySelectorAll('g.hm-edge').filter((e) => !e.classList.contains('hm-dim')).length === touching.length, J([linkPairs(p).length, all.length, touching]));
  }
  ok('…the chip counts matches', /1 match for “helper” on the whole map/.test(p.text(map(p).querySelector('.hm-chip'))), p.text(map(p).querySelector('.hm-chip')));
  ok('…the search box keeps focus-free typing: no card stole focus', p.eval('document.activeElement?.localName') !== 'button');
  p.input(search, 'zzz-nothing');
  await settle(2);
  const msg = map(p).querySelector('.hm-msg');
  ok('no match: the map says what was searched and where', !msg.hidden && /No card matches “zzz-nothing” on the whole map/.test(p.text(msg)), p.text(msg));
  p.input(search, '');
  await settle(2);
  ok('clearing search undims every card', !cards(p).some((b) => b.classList.contains('hm-dim') || b.classList.contains('hm-hit')) && msg.hidden);

  const envSel = map(p).querySelector('select[aria-label="Environment"]');
  envSel.value = 'codex';
  envSel.onchange();
  await settle(2);
  const shown = cards(p).map((b) => b.dataset.id);
  ok('the environment filter hides other environments’ cards and their links', J([...shown].sort()) === J(envKeep(CUSTOM, 'codex').sort()) && !shown.includes('env:claude') && shown.includes('env:codex')
    && edgesOf(p).querySelectorAll('g.hm-edge').every((e) => shown.includes(e.getAttribute('data-from')) && shown.includes(e.getAttribute('data-to'))), J(shown));
  {
    const keep = new Set(envKeep(CUSTOM, 'codex'));
    const want = [...new Set(CUSTOM.edges.filter((e) => keep.has(e.from) && keep.has(e.to)).map((e) => `${e.from}>${e.to}`))].sort();
    ok('bf45ec f2: …the links left are exactly the fixture’s links among the Codex cards, five of them', J(linkPairs(p)) === J(want) && want.length === 5, J([linkPairs(p), want]));
  }
  ok('…the chip says how many of the items are shown, and where', new RegExp(`${envKeep(CUSTOM, 'codex').length} of ${N} items`).test(p.text(map(p).querySelector('.hm-chip'))) && /Codex/.test(p.text(map(p).querySelector('.hm-chip'))));
  p.input(search, 'helper');
  await settle(2);
  ok('…search inside a filter that hides the match says where it looked', /No card matches “helper” in Codex/.test(p.text(map(p).querySelector('.hm-msg'))), p.text(map(p).querySelector('.hm-msg')));
  p.input(search, '');
  envSel.value = '';
  envSel.onchange();
  const projSel = map(p).querySelector('select[aria-label="Project"]');
  projSel.value = 'none';
  projSel.onchange();
  await settle(2);
  ok('the project filter “global only” hides project items', cards(p).length === CUSTOM.nodes.filter((n) => !n.projectId).length && !card(p, 'rule:a396aade60f28ec4'));
  ok('no page errors', p.errors.length === 0, p.errors.join(' | '));
}
{
  const p = await boot({ graph: BIG });
  const search = map(p).querySelector('input.hm-search');
  p.input(search, 'gen-skill-042');
  await settle(2);
  ok('search finds a collapsed member and opens its group', !!card(p, 'skill:000000000000002b') && card(p, 'skill:000000000000002b').classList.contains('hm-hit') && !card(p, 'group:kind:skill:claude:global'));
  p.input(search, 'AGENTS.md');
  await settle(2);
  ok('…and a collapsed project group with a match', !!card(p, `group:project:${BIG.projects[0].repo}`) && !card(p, `group:project:${BIG.projects[7].repo}`)
    && map(p).querySelectorAll('.hm-lane').some((l) => /proj-7/.test(p.text(l))) && !!card(p, 'group:kind:skill:claude:global'));
  p.input(search, '');
  await settle(2);
  ok('…clearing search folds them again', !!card(p, 'group:kind:skill:claude:global') && !!card(p, `group:project:${BIG.projects[7].repo}`));
  card(p, `group:project:${BIG.projects[3].repo}`).click();
  await settle(2);
  ok('a click opens one project group into its own lane', !card(p, `group:project:${BIG.projects[3].repo}`) && !!card(p, 'instructions:0000000000000fa3'));
  ok('no page errors', p.errors.length === 0, p.errors.join(' | '));
}

console.log('\nharness map: keyboard and labels (C13)');
{
  const p = await boot({ graph: fixture('custom') });
  const stops = () => cards(p).filter((b) => b.getAttribute('tabindex') === '0');
  ok('one tab stop for the canvas: exactly one card has tabindex 0, the rest -1', stops().length === 1 && cards(p).filter((b) => b.getAttribute('tabindex') === '-1').length === N - 1);
  ok('every card is a button named by label, kind and status', cards(p).every((b) => /^[^,]+, [a-zA-Z ]+, (ok|missing|unreadable|not read|invalid)/.test(b.getAttribute('aria-label') || ''))
    && cards(p).every((b) => b.getAttribute('aria-label') === nameOf(CUSTOM.nodes.find((n) => n.id === b.dataset.id))),
    cards(p).filter((b) => b.getAttribute('aria-label') !== nameOf(CUSTOM.nodes.find((n) => n.id === b.dataset.id) || {})).map((b) => b.getAttribute('aria-label')).join(' | '));
  {
    const mixed = fixture('mixed');
    const m = await boot({ graph: mixed });
    const nodeCards = cards(m).filter((b) => !b.classList.contains('hm-group'));
    const wrong = nodeCards.filter((b) => b.getAttribute('aria-label') !== nameOf(mixed.nodes.find((n) => n.id === b.dataset.id)));
    const problems = mixed.nodes.filter((n) => ['missing', 'unreadable', 'invalid'].includes(n.status));
    ok('bf45ec f5: on mixed too, each card is named by its own label, kind and actual status, missing, unreadable and invalid included',
      nodeCards.length === mixed.nodes.length && wrong.length === 0 && ['missing', 'unreadable', 'invalid'].every((st) => problems.some((n) => n.status === st)),
      wrong.map((b) => `${b.getAttribute('aria-label')} ≠ ${nameOf(mixed.nodes.find((n) => n.id === b.dataset.id))}`).join(' | '));
  }
  const controls = map(p).querySelectorAll('button, input, select').filter((b) => !b.classList.contains('hm-node'));
  ok('every control has a label', controls.every((c) => (c.getAttribute('aria-label') || p.text(c)).trim().length > 1), controls.map((c) => c.outerHTML.slice(0, 80)).join(' | '));
  const env = card(p, 'env:claude');
  env.focus();
  ok('focusing a card makes it the tab stop', stops().length === 1 && stops()[0] === env);
  p.key('ArrowRight');
  const right = p.eval('document.activeElement?.dataset?.id');
  ok('ArrowRight moves focus to the nearest card to the right, and the tab stop with it', right && right !== 'env:claude' && stops().length === 1 && stops()[0].dataset.id === right
    && p.eval(`HM.at['${right}'].x`) > p.eval("HM.at['env:claude'].x"), right);
  p.key('ArrowLeft');
  ok('ArrowLeft comes back', p.eval('document.activeElement?.dataset?.id') === 'env:claude');
  p.key('ArrowDown');
  ok('ArrowDown goes to the lane below', p.eval('document.activeElement?.dataset?.id') === 'env:codex', p.eval('document.activeElement?.dataset?.id'));
  p.key('ArrowUp');
  const x0 = p.eval("HM.at['env:claude'].x"), y0 = p.eval("HM.at['env:claude'].y");
  const k = p.key('ArrowRight', { shift: true });
  ok('Shift+arrow moves the focused card, keeps focus and saves it', p.eval("HM.at['env:claude'].x") === x0 + 20 && p.eval("HM.at['env:claude'].y") === y0 && k.defaultPrevented
    && p.eval('document.activeElement?.dataset?.id') === 'env:claude' && 'env:claude' in JSON.parse(p.store.get('acs.harnessMap.positions')));
  p.eval("HM.onSelect = (n) => { window.__picked = n ? n.id : 'none'; }");
  p.key('Enter');
  ok('Enter selects: the card and its links are highlighted, and the selection hook hears it', card(p, 'env:claude').classList.contains('hm-sel') && card(p, 'env:claude').getAttribute('aria-current') === 'true'
    && edgesOf(p).querySelectorAll('g.hm-on').length === fixture('custom').edges.filter((e) => e.from === 'env:claude' || e.to === 'env:claude').length && p.eval('window.__picked') === 'env:claude', `${edgesOf(p).querySelectorAll('g.hm-on').length}`);
  p.key('ArrowDown');
  p.key(' ');
  ok('Space selects too, and one card at a time', card(p, 'env:codex').classList.contains('hm-sel') && !card(p, 'env:claude').classList.contains('hm-sel') && p.eval('window.__picked') === 'env:codex');
  p.key('Escape');
  ok('Escape clears the selection', p.eval('HM.selected') === null && p.eval('window.__picked') === 'none' && !cards(p).some((b) => b.classList.contains('hm-sel')));
  card(p, 'skill:0cc85a67adcb215d').click();
  ok('a click selects', p.eval('HM.selected') === 'skill:0cc85a67adcb215d' && p.eval('document.activeElement?.dataset?.id') === 'skill:0cc85a67adcb215d');
  vp(p).click();
  ok('a click on the background clears it', p.eval('HM.selected') === null);

  card(p, 'env:claude').focus();
  const z = p.eval('HM.view.zoom');
  p.key('+');
  const z1 = p.eval('HM.view.zoom');
  p.key('-');
  const z2 = p.eval('HM.view.zoom');
  ok('+ and - zoom while a card has focus', Math.abs(z1 - z * 1.2) < 1e-9 && Math.abs(z2 - z) < 1e-9, `${z} ${z1} ${z2}`);
  p.eval('HM.view = { zoom: 2, x: -500, y: -500 }; hmApplyView()');
  p.key('0');
  ok('0 fits', p.eval('HM.view.zoom') < 2 && p.eval('HM.view.x') > -500);
  const search = map(p).querySelector('input.hm-search');
  search.focus();
  const zs = p.eval('HM.view.zoom');
  const e1 = p.key('+'), e2 = p.key('-'), e3 = p.key('0');
  ok('+, - and 0 do nothing while typing in search', p.eval('HM.view.zoom') === zs && !e1.defaultPrevented && !e2.defaultPrevented && !e3.defaultPrevented);
  ok('no page errors', p.errors.length === 0, p.errors.join(' | '));
}

console.log('\nharness map: markup in the data is text (C19)');
{
  const bad = '<img src=x onerror=alert(1)>';
  const g = fixture('mixed');
  g.nodes = g.nodes.map((n) => (n.id === 'skill:abf3d022d23c26a6' ? { ...n, label: bad, sublabel: bad, source: { ...n.source, display: bad }, facts: { description: bad } }
    : n.id === 'subagent:c273e5446b5e366e' ? { ...n, reason: bad } : n));
  g.environments = g.environments.map((e) => (e.id === 't3' ? { ...e, reason: bad } : e.id === 'custom:mycli' ? { ...e, label: bad } : e));
  g.projects = g.projects.map((p) => ({ ...p, label: bad }));
  g.partial = true;
  g.warnings = [bad];
  const p = await boot({ graph: g });
  const search = map(p).querySelector('input.hm-search');
  p.input(search, '<img');
  await settle(2);
  // The fake DOM writes attribute values back unescaped, so only markup outside attributes counts.
  const html = p.$('content').innerHTML.replace(/="[^"]*"/g, '=""');
  ok('no element is made from a label, sublabel, path, reason, environment, project, warning or search', !p.$('content').querySelector('img') && !/<img/.test(html), html.match(/.{60}<img.{40}/)?.[0]);
  const c = card(p, 'skill:abf3d022d23c26a6');
  ok('…the card shows the markup as text, its name too', p.text(c.querySelector('.hm-label')) === bad && c.getAttribute('aria-label').startsWith(bad));
  ok('…the lane, the chip, the note and the warning do too', map(p).querySelectorAll('.hm-lane').some((l) => p.text(l).includes(bad)) && p.text(map(p).querySelector('.hm-chip')).includes('<img')
    && p.text(map(p).querySelector('.hm-envs')).includes(bad) && p.text(map(p).querySelector('.hm-partial')).includes(bad));
  ok('…the environment filter lists it as text', map(p).querySelector('select[aria-label="Environment"]').querySelectorAll('option').some((o) => p.text(o) === bad));
  ok('no page errors', p.errors.length === 0, p.errors.join(' | '));
}
{
  const p = await boot({ graph: fixture('custom') });
  p.ctx.__e = { id: 'x"><img src=x>', from: '"><img>', to: 'b', certainty: 'explicit' };
  const m = p.eval('hmEdgeMarkup(__e, { x: 0, y: 0 }, { x: 400, y: 0 })');
  ok('link markup escapes the ids it carries', !/<img/.test(m) && /&quot;&gt;&lt;img/.test(m), m);
}

console.log('\nharness map: a failed read (C23)');
{
  const p = await boot({ mapRoute: () => { throw { status: 500, body: { error: 'disk unreadable' } }; } });
  const n = map(p)?.querySelector('.notice.error');
  ok('the Map shows the error, and draws no canvas', !!n && /Could not read the map of your setup: disk unreadable/.test(p.text(n)) && !map(p).querySelector('.hm-viewport'), p.text(p.$('content')));
  ok('…the tabs stay', p.$('content').querySelectorAll('[role="tablist"] [role="tab"]').length === 4);
  await showTab(p, 'overview');
  ok('…and Overview still works', !!p.$('content').querySelector('[data-part="roles"]') && gets(p, '/api/harness') === 1);
  await showTab(p, 'map');
  ok('…back on Map the error stays, not read again', /disk unreadable/.test(p.text(map(p))) && gets(p, '/api/harness/map') === 1);
  ok('no page errors', p.errors.length === 0, p.errors.join(' | '));
}
{
  const p = await boot({ graph: fixture('custom'), harnessRoute: () => { throw { status: 500, body: { error: 'roles unreadable' } }; } });
  await showTab(p, 'overview');
  ok('opened on Map, a failed /api/harness keeps the tabs and shows its error in the panel', p.$('content').querySelectorAll('[role="tablist"] [role="tab"]').length === 4
    && /Could not read your setup: roles unreadable/.test(p.text(p.$('content').querySelector('[role="tabpanel"]'))));
  await showTab(p, 'map');
  ok('…and the Map is still there', cards(p).length === N);
  ok('no page errors', p.errors.length === 0, p.errors.join(' | '));
}
{
  const p = await boot({ mapRoute: () => ({ version: 1 }) });
  ok('an answer that is not a map is an error, not a crash', /Could not read the map of your setup/.test(p.text(map(p))) && p.errors.length === 0, p.errors.join(' | '));
}

console.log('\nharness map: review fixes (P-f1 to P-f8, T-f1 to T-f5)');
/** What a browser's querySelectorAll returns: indexable, length, item, forEach and iteration, no Array methods. */
class BrowserNodeList {
  constructor(items) { items.forEach((n, i) => { this[i] = n; }); Object.defineProperty(this, 'length', { value: items.length }); }
  item(i) { return this[i] ?? null; }
  forEach(fn, self) { for (let i = 0; i < this.length; i++) fn.call(self, this[i], i, this); }
  *[Symbol.iterator]() { for (let i = 0; i < this.length; i++) yield this[i]; }
}
/** Makes every element's querySelectorAll answer like a browser's until the returned function is called. */
const browserLists = (p) => {
  let proto = Object.getPrototypeOf(p.doc.body);
  while (proto && !Object.prototype.hasOwnProperty.call(proto, 'querySelectorAll')) proto = Object.getPrototypeOf(proto);
  const orig = proto.querySelectorAll;
  proto.querySelectorAll = function (sel) { return new BrowserNodeList(orig.call(this, sel)); };
  return () => { proto.querySelectorAll = orig; };
};
const all = (root, sel) => [...root.querySelectorAll(sel)];
/** Whether every visible card lies inside the 960 × 520 viewport at the page's view. */
const allInView = (p) => p.eval('Object.values(HM.at).every((a) => { const s = hmToScreen(HM.view, a.x, a.y), e = hmToScreen(HM.view, a.x + 196, a.y + 60); return s.x >= -0.01 && s.y >= -0.01 && e.x <= 960.01 && e.y <= 520.01; })');
/** Whether any of `ids` (default: every visible card) is at least partly inside the 960 × 520 viewport. */
const anyInView = (p, ids) => {
  const at = p.eval('HM.at'), v = p.eval('HM.view');
  return (ids || Object.keys(at)).some((id) => {
    const a = at[id];
    if (!a) return false;
    const x = a.x * v.zoom + v.x, y = a.y * v.zoom + v.y;
    return x < 960 && y < 520 && x + 196 * v.zoom > 0 && y + 60 * v.zoom > 0;
  });
};
const noOverlap = (p) => overlaps(p.eval('HM.at'));
{
  const g = fixture('custom');
  const p = await boot({ graph: g });
  const restore = browserLists(p);
  const errs = [];
  const tryIt = (f) => { try { f(); } catch (e) { errs.push(e.message); } };
  const id = 'skill:0cc85a67adcb215d';
  const el = () => all(map(p), '.hm-node').find((b) => b.dataset.id === id);
  p.eval('HM.view = { zoom: 1, x: 0, y: 0 }; hmApplyView()');
  const start = p.eval(`({ ...HM.at['${id}'] })`);
  tryIt(() => {
    el().dispatchEvent(ev('pointerdown', { clientX: 100, clientY: 100, button: 0, pointerId: 1 }));
    vp(p).dispatchEvent(ev('pointermove', { clientX: 140, clientY: 120, pointerId: 1 }));
    vp(p).dispatchEvent(ev('pointerup', { clientX: 140, clientY: 120, pointerId: 1 }));
  });
  await settle(2);
  ok('P-f1/T-f1: with browser NodeLists a drag moves the card’s button and saves it', errs.length === 0 && el().style.left === `${start.x + 40}px` && el().style.top === `${start.y + 20}px`
    && J(JSON.parse(p.store.get('acs.harnessMap.positions'))[id]) === J({ x: start.x + 40, y: start.y + 20 }), errs.join(' | ') || el().style.left);
  const envCard = all(map(p), '.hm-node').find((b) => b.dataset.id === 'env:claude');
  envCard.focus();
  tryIt(() => p.key('ArrowRight'));
  const moved = p.eval('document.activeElement?.dataset?.id');
  ok('P-f1/T-f1: …ArrowRight moves focus to the next card', errs.length === 0 && moved && moved !== 'env:claude', errs.join(' | ') || moved);
  tryIt(() => p.key('Enter'));
  ok('P-f1/T-f1: …Enter selects it and focus stays on it', errs.length === 0 && p.eval('HM.selected') === moved && p.eval('document.activeElement?.dataset?.id') === moved, errs.join(' | '));
  tryIt(() => el().click());
  ok('P-f1/T-f1: …a click selects', errs.length === 0 && p.eval('HM.selected') === id && el().classList.contains('hm-sel'), errs.join(' | '));
  restore();
  ok('P-f1/T-f1: no page errors', p.errors.length === 0, p.errors.join(' | '));
}
{
  const p = await boot({ graph: fixture('large') });
  const restore = browserLists(p);
  let err = null;
  const group = all(map(p), '.hm-node').find((b) => b.dataset.id === 'group:kind:skill:claude:global');
  group.focus();
  try { p.key('Enter'); } catch (e) { err = e.message; }
  await settle(2);
  ok('P-f1/T-f1: with browser NodeLists Enter on a group opens it and focuses its first member', !err && all(map(p), '.hm-node').length === 32 && p.eval('document.activeElement?.dataset?.id')?.startsWith('skill:'), err);
  restore();
}
{
  const p = await boot({ graph: BIG });
  const fitZoom = (w, h) => p.eval(`hmFit({ x: 0, y: 0, w: ${w}, h: ${h} }, 960, 520).zoom`);
  ok('P-f2: Fit of a board wider than the manual floor allows goes below 25%, never below 5%', fitZoom(12232, 600) < 0.25 && fitZoom(12232, 600) >= 0.05 && fitZoom(1e7, 1e7) === 0.05,
    `${fitZoom(12232, 600)} ${fitZoom(1e7, 1e7)}`);
  p.ctx.__v = { zoom: 0.08, x: 0, y: 0 };
  ok('P-f2: from below the floor, zooming out holds and zooming in works', p.eval('hmZoomAt(__v, 0, 0, 0.08 / 1.2).zoom') === 0.08 && Math.abs(p.eval('hmZoomAt(__v, 0, 0, 0.08 * 1.2).zoom') - 0.096) < 1e-12);
  p.input(map(p).querySelector('input.hm-search'), 'gen-skill-042');
  await settle(2);
  btnByLabel(p, 'Fit to view').click();
  ok('T-f2: on 300 nodes, after search opens the skills, Fit frames every visible card, the match too', p.eval('Object.keys(HM.at).length') > 250 && allInView(p) && anyInView(p, ['skill:000000000000002b']), J(p.eval('HM.view')));
  p.input(map(p).querySelector('input.hm-search'), '');
  await settle(2);
  p.eval('HM.expanded = hmIds(HM.graph); hmDraw()');
  btnByLabel(p, 'Fit to view').click();
  ok('T-f2: …with every group open, Fit still frames every card', p.eval('Object.keys(HM.at).length') === BIG.nodes.length && allInView(p), J(p.eval('HM.view')));
  btnByLabel(p, 'Zoom out').click();
  ok('P-f2: …and Zoom out from there does not jump back up to 25%', p.eval('HM.view.zoom') < 0.25);
  ok('no page errors', p.errors.length === 0, p.errors.join(' | '));
}
{
  const p = await boot({ graph: BIG });
  const search = map(p).querySelector('input.hm-search');
  p.input(search, 'gen-skill-249');
  await settle(2);
  ok('P-f3: a search whose match is off screen frames it, and focus stays in the search box', anyInView(p, ['skill:00000000000000fa']) && p.eval('document.activeElement?.localName') !== 'button', J(p.eval('HM.view')));
  btnByLabel(p, 'Fit to view').click();
  p.input(search, '');
  await settle(2);
  ok('P-f3: …after Fit and clearing the search, the folded map is not blank', anyInView(p), J(p.eval('HM.view')));
  const q = await boot({ graph: BIG, carry: [...p.store] });
  ok('P-f3: …nor after a reload with the view Fit saved', anyInView(q), J(q.eval('HM.view')));
  const c = await boot({ graph: fixture('custom') });
  c.eval('HM.view = { zoom: 1, x: -50000, y: -50000 }; hmApplyView()');
  const envSel = map(c).querySelector('select[aria-label="Environment"]');
  envSel.value = 'codex';
  envSel.onchange();
  await settle(2);
  ok('P-f3: a filter change that leaves no card on screen fits the map', anyInView(c) && allInView(c), J(c.eval('HM.view')));
  ok('no page errors', [p, q, c].every((x) => x.errors.length === 0), [p, q, c].flatMap((x) => x.errors).join(' | '));
}
{
  const g = fixture('custom');
  const p = await boot({ graph: g });
  const envSel = map(p).querySelector('select[aria-label="Environment"]');
  envSel.value = 'codex';
  envSel.onchange();
  await settle(2);
  const startAt = p.eval("({ ...HM.at['env:codex'] })");
  card(p, 'env:codex').focus();
  p.key('ArrowRight', { shift: true });
  const movedTo = p.eval("({ ...HM.at['env:codex'] })");
  ok('bf45ec f3: Shift+ArrowRight under the filter moves the card 20 right, same height, button too', movedTo.x === startAt.x + 20 && movedTo.y === startAt.y
    && card(p, 'env:codex').style.left === `${startAt.x + 20}px`, J([startAt, movedTo]));
  envSel.value = '';
  envSel.onchange();
  await settle(2);
  ok('P-f4: a card moved under a filter does not land on other cards once the filter is cleared', noOverlap(p) === null && cards(p).length === N, noOverlap(p));
  const q = await boot({ graph: g, carry: [...p.store] });
  ok('P-f4: …nor after a reload', noOverlap(q) === null, noOverlap(q));
  const qSel = map(q).querySelector('select[aria-label="Environment"]');
  qSel.value = 'codex';
  qSel.onchange();
  await settle(2);
  ok('P-f4: …and back under that filter the card is where it was moved', J(q.eval("HM.at['env:codex']")) === J(movedTo) && movedTo.x === startAt.x + 20
    && card(q, 'env:codex').style.left === `${movedTo.x}px`, J([q.eval("HM.at['env:codex']"), movedTo, startAt]));
  ok('no page errors', [p, q].every((x) => x.errors.length === 0), [p, q].flatMap((x) => x.errors).join(' | '));
}
{
  const g = { ...fixture('custom'), partial: false, warnings: ['Could not read ~/.agent-config-studio/packs/state.json: permission denied'] };
  const p = await boot({ graph: g });
  const t = p.text(map(p));
  ok('P-f5: warnings show on a complete answer too, without saying discovery stopped early', /Could not read ~\/\.agent-config-studio\/packs\/state\.json: permission denied/.test(t)
    && /Some of your setup could not be read/.test(t) && !/Only part of your setup is shown/.test(t), t.slice(0, 300));
  ok('no page errors', p.errors.length === 0, p.errors.join(' | '));
}
{
  const p = await boot({ graph: fixture('custom') });
  const lines = map(p).querySelectorAll('.hm-coverage-line').map((l) => p.text(l));
  ok('P-f6: each present environment says which kinds ACS reads partly or not at all', lines.includes('Codex: subagents not read; MCP servers partly read.') && lines.includes('Cursor: MCP servers not read.')
    && /Not looked at, so nothing shown is not proof there is none/.test(p.text(map(p))), J(lines));
  ok('P-f6: …only for present environments: none for Antigravity, which is not set up, or T3 Code, which is not read', !lines.some((l) => /^(Antigravity|T3 Code):/.test(l)), J(lines));
  ok('P-f6: …with the reader’s note kept on the line', map(p).querySelectorAll('.hm-coverage-line').find((l) => p.text(l).startsWith('Codex:'))?.title?.includes('server names from config.toml only') === true);
  ok('no page errors', p.errors.length === 0, p.errors.join(' | '));
}
{
  const g = fixture('large');
  const real = g.nodes.find((n) => n.kind === 'environment').id;
  const carry = [['acs.harnessMap.positions', JSON.stringify({ 'skill:notreached0000000': { x: 7, y: 8 }, [real]: { x: 3, y: 4 } })]];
  const p = await boot({ graph: g, carry });
  ok('P-f7: a partial answer keeps saved positions for ids it did not reach', 'skill:notreached0000000' in JSON.parse(p.store.get('acs.harnessMap.positions'))
    && J(p.eval(`HM.at['${real}']`)) === J({ x: 3, y: 4 }));
  card(p, real).focus();
  p.key('ArrowDown', { shift: true });
  const after = JSON.parse(p.store.get('acs.harnessMap.positions'));
  ok('P-f7: …and moving a card then keeps them too', 'skill:notreached0000000' in after && J(after[real]) === J({ x: 3, y: 24 }), J(after));
  const q = await boot({ graph: { ...fixture('custom') }, carry: [['acs.harnessMap.positions', JSON.stringify({ 'skill:notreached0000000': { x: 7, y: 8 } })]] });
  ok('P-f7: …while a complete answer still prunes them', !('skill:notreached0000000' in JSON.parse(q.store.get('acs.harnessMap.positions') || '{}')));
  ok('no page errors', [p, q].every((x) => x.errors.length === 0), [p, q].flatMap((x) => x.errors).join(' | '));
}
{
  const g = fixture('custom');
  const p = await boot({ graph: g, hash: '#harness/overview', mapRoute: () => new Promise((r) => setTimeout(() => r(JSON.parse(JSON.stringify(g))), 40)) });
  tabBtn(p, 'map').focus();
  tabBtn(p, 'map').click();
  await settle(5);
  ok('P-f8: while the map loads, focus is on the Map tab', p.eval('document.activeElement?.dataset?.tab') === 'map' && cards(p).length === 0);
  await settle(80);
  ok('P-f8: …when it arrives and the page repaints, focus is back on the new Map tab button', cards(p).length === N && p.eval('document.activeElement') === tabBtn(p, 'map'),
    `${p.eval('document.activeElement?.localName')} ${p.eval('document.activeElement?.dataset?.tab')} ${p.eval('document.activeElement') === tabBtn(p, 'map')}`);
  const q = await boot({ graph: g, hash: '#harness/overview', mapRoute: () => new Promise((r) => setTimeout(() => r(JSON.parse(JSON.stringify(g))), 40)) });
  tabBtn(q, 'map').click();
  q.$('content').querySelector('[role="tabpanel"]')?.focus?.();
  q.doc.activeElement = q.doc.body;
  await settle(80);
  ok('P-f8: …and it takes no focus when the user had moved elsewhere', q.eval('document.activeElement') === q.doc.body);
  ok('no page errors', [p, q].every((x) => x.errors.length === 0), [p, q].flatMap((x) => x.errors).join(' | '));
}
{
  const p = await boot({ graph: BIG });
  const target = BIG.projects[3];
  const group = p.eval('hmProjectGroups(HM.graph)').find((x) => x.projectIds.includes(target.id));
  const projSel = map(p).querySelector('select[aria-label="Project"]');
  projSel.value = group.id;
  projSel.onchange();
  await settle(2);
  const shown = cards(p).map((b) => b.dataset.id);
  const own = BIG.nodes.filter((n) => n.projectId === target.id).map((n) => n.id);
  const others = BIG.nodes.filter((n) => n.projectId && n.projectId !== target.id).map((n) => n.id);
  ok('T-f4: a named project keeps its own items and the global ones, and drops every other project’s', own.length === 1 && own.every((id) => shown.includes(id))
    && !others.some((id) => shown.includes(id)) && !shown.some((id) => id.startsWith('group:project:')) && shown.includes('group:kind:skill:claude:global') && shown.includes('env:claude'), J(shown.slice(0, 10)));
  ok('T-f4: …and the links to other projects’ items go with them', edgesOf(p).querySelectorAll('g.hm-edge').every((e) => shown.includes(e.getAttribute('data-from')) && shown.includes(e.getAttribute('data-to')))
    && edgesOf(p).querySelectorAll('g.hm-edge').length === 1 + 4 + 1);
  p.ctx.__m = fixture('mixed');
  const api = p.eval("hmProjectGroups(__m).find((g) => g.label === 'api')");
  const kept = p.eval(`[...hmFilter(__m, { project: '${api.id}' })]`);
  const mixed = fixture('mixed');
  ok('T-f4: on mixed, the repo’s group keeps both checkouts’ items', api.projectIds.length === 2 && mixed.nodes.filter((n) => n.projectId).every((n) => kept.includes(n.id))
    && api.projectIds.every((pid) => mixed.nodes.some((n) => n.projectId === pid)), J(api));
  ok('no page errors', p.errors.length === 0, p.errors.join(' | '));
}
{
  const g = fixture('custom');
  const p = await boot({ graph: g });
  const a = 'skill:0cc85a67adcb215d', b = 'mcp-server:29cbafd6ecfa0f6d';
  card(p, a).click();
  const dragWithClick = async (target, dx, dy) => {
    target.dispatchEvent(ev('pointerdown', { clientX: 100, clientY: 100, button: 0, pointerId: 1 }));
    vp(p).dispatchEvent(ev('pointermove', { clientX: 100 + dx, clientY: 100 + dy, pointerId: 1 }));
    vp(p).dispatchEvent(ev('pointerup', { clientX: 100 + dx, clientY: 100 + dy, pointerId: 1 }));
    target.dispatchEvent(ev('click', { detail: 1 }));
    await settle(2);
  };
  await dragWithClick(card(p, b), 30, 10);
  ok('T-f5: the click after dragging another card leaves the selection as it was', p.eval('HM.selected') === a && card(p, a).classList.contains('hm-sel') && !card(p, b).classList.contains('hm-sel'));
  await dragWithClick(vp(p), 30, 10);
  ok('T-f5: …so does the click after panning the background', p.eval('HM.selected') === a);
  card(p, b).dispatchEvent(ev('click', { detail: 1 }));
  ok('T-f5: …and an ordinary click afterwards still selects', p.eval('HM.selected') === b && card(p, b).classList.contains('hm-sel'));
  ok('no page errors', p.errors.length === 0, p.errors.join(' | '));
}

console.log('\nharness map: #193 fix round (c654cf f1, f2; 0966ad f1)');
{
  const complete = { ...BIG, partial: false, warnings: [] };
  const omitted = BIG.nodes.find((n) => n.projectId === BIG.projects[0].id).id;
  const partial = { ...BIG, partial: true, projects: BIG.projects.slice(1), nodes: BIG.nodes.filter((n) => n.id !== omitted),
    edges: BIG.edges.filter((e) => e.from !== omitted && e.to !== omitted) };
  const a = 'env:claude', b = BIG.nodes.find((n) => n.kind === 'hook').id;
  const drawn = (p, id) => ({ x: parseFloat(card(p, id).style.left), y: parseFloat(card(p, id).style.top) });
  const positions = (p) => JSON.parse(p.store.get('acs.harnessMap.positions') || '{}');
  const p = await boot({ graph: complete });
  const first = drawn(p, a);
  first.x += 20;
  card(p, a).focus();
  p.key('ArrowRight', { shift: true });
  const base = p.store.get('acs.harnessMap.base');
  const q = await boot({ graph: partial, carry: [...p.store] });
  const second = drawn(q, b);
  second.y += 20;
  card(q, b).focus();
  q.key('ArrowDown', { shift: true });
  const layouts = JSON.parse(q.store.get('acs.harnessMap.layouts') || '{}');
  ok('x1: moving a hook on a partial map saves both defaults', base !== q.store.get('acs.harnessMap.base')
    && J(positions(p)[a]) === J(first) && J(layouts[base]?.[a]) === J(first) && J(positions(q)[b]) === J(second));
  const r = await boot({ graph: complete, carry: [...q.store] });
  ok('x1: the complete map restores the environment button', J(positions(r)[a]) === J(first) && J(drawn(r, a)) === J(first), J([first, drawn(r, a)]));
  const t = await boot({ graph: partial, carry: [...r.store] });
  ok('x1: the partial map restores the hook button', J(drawn(t, b)) === J(second), J([second, drawn(t, b)]));
}
{
  // c654cf f1: positions saved with a group open survive the group crossing its 12/13 collapse threshold, both ways.
  const L = fixture('large');
  const skills = L.nodes.filter((n) => n.kind === 'skill').sort((a, b) => (a.label < b.label ? -1 : 1));
  const cut = (n) => {
    const keep = new Set([...L.nodes.filter((x) => x.kind !== 'skill').map((x) => x.id), ...skills.slice(0, n).map((x) => x.id)]);
    // Complete answers: a partial one never rewrites storage on load, which is the path this guards.
    return { ...L, partial: false, warnings: [], nodes: L.nodes.filter((x) => keep.has(x.id)), edges: L.edges.filter((e) => keep.has(e.from) && keep.has(e.to)) };
  };
  const g13 = cut(13), g12 = cut(12);
  const [a, b] = [skills[2].id, skills[5].id];
  const nudge = (p, id) => { card(p, id).focus(); p.key('ArrowRight', { shift: true }); return { ...p.eval(`HM.at['${id}']`) }; };
  const groupOpen = (p) => { const gc = map(p).querySelector('.hm-group'); if (gc) { gc.click(); } };

  {
    const start = await boot({ graph: g12 });
    const saved = nudge(start, a);
    const legacy = [...start.store].filter(([k]) => k !== 'acs.harnessMap.base');
    const closed = await boot({ graph: g13, carry: legacy });
    const reload = await boot({ graph: g13, carry: [...closed.store] });
    const layouts = JSON.parse(reload.store.get('acs.harnessMap.layouts') || '{}');
    ok('x2: a legacy skill position survives a collapsed reload under the expanded key',
      !card(reload, a) && J(layouts[start.store.get('acs.harnessMap.base')]?.[a]) === J(saved)
      && !JSON.parse(reload.store.get('acs.harnessMap.positions') || '{}')[a], J(layouts));
    const back = await boot({ graph: g12, carry: [...reload.store] });
    ok('x2: back at 12 the skill is saved and drawn at its legacy coordinates',
      J(JSON.parse(back.store.get('acs.harnessMap.positions') || '{}')[a]) === J(saved)
      && card(back, a).style.left === `${saved.x}px` && card(back, a).style.top === `${saved.y}px`, J([saved, back.eval(`HM.at['${a}']`)]));
  }

  const p = await boot({ graph: g13 });
  ok('c654cf f1: 13 skills start as one group card', !card(p, a) && !!map(p).querySelector('.hm-group'));
  groupOpen(p);
  const pa = nudge(p, a), pb = nudge(p, b);
  const q = await boot({ graph: g12, carry: [...p.store] });
  ok('c654cf f1: down to 12 skills (no group), the two cards moved with the 13-skill group open keep their places',
    J(q.eval(`HM.at['${a}']`)) === J(pa) && J(q.eval(`HM.at['${b}']`)) === J(pb), J([pa, pb, q.eval(`HM.at['${a}']`), q.eval(`HM.at['${b}']`)]));
  {
    const saved = JSON.parse(q.store.get('acs.harnessMap.positions') || '{}');
    ok('1b744d f1: …that load writes them to storage as the new default, with its base entry', J(saved[a]) === J(pa) && J(saved[b]) === J(pb)
      && q.store.get('acs.harnessMap.base') === q.eval('HM.baseKey'), J([saved[a], saved[b], q.store.get('acs.harnessMap.base')]));
  }
  const r = await boot({ graph: g13, carry: [...q.store] });
  groupOpen(r);
  ok('c654cf f1: …and back at 13, opening the group shows them there again', J(r.eval(`HM.at['${a}']`)) === J(pa) && J(r.eval(`HM.at['${b}']`)) === J(pb),
    J([r.eval(`HM.at['${a}']`), r.eval(`HM.at['${b}']`), r.store.get('acs.harnessMap.layouts')]));

  const s1 = await boot({ graph: g12 });
  const sa = nudge(s1, a), sb = nudge(s1, b);
  const s2 = await boot({ graph: g13, carry: [...s1.store] });
  groupOpen(s2);
  ok('c654cf f1: the other way, cards moved at 12 skills keep their places once 13 are shown and the group is opened',
    J(s2.eval(`HM.at['${a}']`)) === J(sa) && J(s2.eval(`HM.at['${b}']`)) === J(sb), J([sa, sb, s2.eval(`HM.at['${a}']`), s2.eval(`HM.at['${b}']`)]));
  {
    const kept = Object.values(JSON.parse(s2.store.get('acs.harnessMap.layouts') || '{}'));
    ok('1b744d f1: …the 13-skill load filed them in storage under their own layout, with its base entry', kept.some((l) => J(l[a]) === J(sa) && J(l[b]) === J(sb))
      && s2.store.get('acs.harnessMap.base') === s2.eval('HM.baseKey'), J([s2.store.get('acs.harnessMap.layouts'), s2.store.get('acs.harnessMap.base')]));
  }
  const s3 = await boot({ graph: g12, carry: [...s2.store] });
  ok('c654cf f1: …and back at 12, they are still there', J(s3.eval(`HM.at['${a}']`)) === J(sa) && J(s3.eval(`HM.at['${b}']`)) === J(sb));
  ok('no page errors', [p, q, r, s1, s2, s3].every((x) => x.errors.length === 0), [p, q, r, s1, s2, s3].flatMap((x) => x.errors).join(' | '));
}
{
  // c654cf f2 / 0966ad f1: focus moved by the keyboard lands on a card the board has panned into view.
  const L = fixture('large');
  const far = L.nodes.find((n) => n.label === 'skill-30');
  const p = await boot({ graph: L });
  card(p, 'env:claude').click();
  map(p).querySelector('.hm-inspector').querySelectorAll('.hm-related').find((x) => p.text(x) === 'skill-30').click();
  ok('c654cf f2: following Claude Code’s link to skill-30 focuses it, drawn fully in view', p.eval('document.activeElement?.dataset?.id') === far.id && fullyIn(drawnAt(p, far.id)),
    J(drawnAt(p, far.id)));
  const seen = [];
  for (let i = 0; i < 3; i++) {
    p.key('ArrowLeft');
    const id = p.eval('document.activeElement?.dataset?.id');
    seen.push([id, drawnAt(p, id)]);
  }
  ok('c654cf f2: …each of three ArrowLefts focuses another card, each drawn fully in view', new Set(seen.map(([id]) => id)).size === 3 && seen.every(([id, r]) => id !== far.id && fullyIn(r)), J(seen));
  const zoom = p.eval('HM.view.zoom');
  p.key('+');
  ok('0966ad f1: …and the zoom that follows applies to the board as drawn', p.eval('HM.view.zoom') > zoom && new RegExp(`scale\\(${Math.round(p.eval('HM.view.zoom') * 1000) / 1000}\\)`).test(map(p).querySelector('.hm-board').style.transform));

  const q = await boot({ graph: BIG });
  const groups = map(q).querySelectorAll('.hm-group').filter((x) => x.dataset.id.startsWith('group:project:'));
  const last = groups.at(-1);
  const at = q.eval(`HM.at['${last.dataset.id}']`);
  q.eval(`HM.view = { zoom: 2, x: 480 - (${at.x} + 98) * 2, y: 260 - (${at.y} + 30) * 2 }; hmApplyView()`);
  ok('c654cf f2: the rightmost project group is drawn in view at 200%', fullyIn(drawnAt(q, last.dataset.id)), J(drawnAt(q, last.dataset.id)));
  last.focus();
  q.key('Enter');
  const first = q.eval('document.activeElement?.dataset?.id');
  ok('c654cf f2: opening it focuses its first member, drawn fully in view', !!first && first !== last.dataset.id && fullyIn(drawnAt(q, first)), `${first} ${J(drawnAt(q, first))}`);
  const css = fs.readFileSync(path.join(PUB, 'styles.css'), 'utf8');
  ok('0966ad f1: the viewport clips its overflow, so focus cannot scroll it outside HM.view', /\.hm-viewport \{[^}]*overflow: clip;/.test(css) && !/\.hm-viewport \{[^}]*overflow: hidden/.test(css));
  ok('no page errors', [p, q].every((x) => x.errors.length === 0), [p, q].flatMap((x) => x.errors).join(' | '));
}

console.log('\nharness map: follow-up fix round (1b744d f2, f3)');
{
  // 1b744d f3: storage saved by #193 (no base entry) keeps a layout saved under what is now the default key.
  const L = fixture('large');
  const skills = L.nodes.filter((n) => n.kind === 'skill').sort((a, b) => (a.label < b.label ? -1 : 1));
  const cut = (n) => {
    const keep = new Set([...L.nodes.filter((x) => x.kind !== 'skill').map((x) => x.id), ...skills.slice(0, n).map((x) => x.id)]);
    return { ...L, partial: false, warnings: [], nodes: L.nodes.filter((x) => keep.has(x.id)), edges: L.edges.filter((e) => keep.has(e.from) && keep.has(e.to)) };
  };
  const a = skills[2].id;
  const p = await boot({ graph: cut(13) });
  map(p).querySelector('.hm-group').click();
  card(p, a).focus();
  p.key('ArrowRight', { shift: true });
  const pa = { ...p.eval(`HM.at['${a}']`) };
  const legacy = [...p.store].filter(([k]) => k !== 'acs.harnessMap.base');
  ok('1b744d f3: the #193-format storage holds the open layout under its own key and no base entry',
    !legacy.some(([k]) => k === 'acs.harnessMap.base') && Object.values(JSON.parse(legacy.find(([k]) => k === 'acs.harnessMap.layouts')[1])).some((l) => J(l[a]) === J(pa)));
  const q = await boot({ graph: cut(12), carry: legacy });
  ok('1b744d f3: the first complete load at 12 skills keeps the moved card where it was', J(q.eval(`HM.at['${a}']`)) === J(pa), J([q.eval(`HM.at['${a}']`), pa]));
  ok('1b744d f3: …and writes it to storage as the default, with the base entry', J(JSON.parse(q.store.get('acs.harnessMap.positions') || '{}')[a]) === J(pa) && !!q.store.get('acs.harnessMap.base'),
    J([q.store.get('acs.harnessMap.positions'), q.store.get('acs.harnessMap.layouts')]));
  const r = await boot({ graph: cut(12), carry: [...q.store] });
  ok('1b744d f3: …and the next load still has it', J(r.eval(`HM.at['${a}']`)) === J(pa));
  ok('no page errors', [p, q, r].every((x) => x.errors.length === 0), [p, q, r].flatMap((x) => x.errors).join(' | '));
}
{
  // 1b744d f2: focus moved by the map lets the page reveal the card, after the board has panned to it.
  const L = fixture('large');
  const far = L.nodes.find((n) => n.label === 'skill-30');
  const p = await boot({ graph: L });
  p.input(map(p).querySelector('input.hm-search'), 'skill-30');
  card(p, far.id).click();
  const calls = [];
  card(p, 'env:claude').scrollIntoView = (o) => calls.push({ o, drawn: drawnAt(p, 'env:claude'), focused: p.eval('document.activeElement?.dataset?.id') });
  map(p).querySelector('.hm-inspector').querySelectorAll('.hm-related').find((x) => p.text(x) === 'Claude Code').click();
  ok('1b744d f2: following a link asks the page to reveal the focused card once, nearest edge only, after the board shows it',
    calls.length === 1 && J(calls[0].o) === J({ block: 'nearest', inline: 'nearest' }) && calls[0].focused === 'env:claude' && fullyIn(calls[0].drawn), J(calls));
  const css = fs.readFileSync(path.join(PUB, 'styles.css'), 'utf8');
  ok('1b744d f2: …while the viewport itself still clips, so only the page around the map can scroll', /\.hm-viewport \{[^}]*overflow: clip;/.test(css));
  ok('no page errors', p.errors.length === 0, p.errors.join(' | '));
}

console.log('\nharness map: theme tokens only, no shipped examples (C14, C16)');
{
  const css = fs.readFileSync(path.join(PUB, 'styles.css'), 'utf8');
  const at = css.indexOf('/* ── Harness map');
  const block = at === -1 ? '' : css.slice(at);
  const js = fs.readFileSync(path.join(PUB, 'harness-map.js'), 'utf8');
  const literal = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/;
  ok('the map’s CSS block exists and names no hex, rgb() or hsl() colour', block.length > 500 && !literal.test(block), block.match(literal)?.[0]);
  ok('harness-map.js names none either, SVG strings included', !literal.test(js), js.match(literal)?.[0]);
  ok('the CSS block is the stylesheet’s last, so it holds every map rule', !/\/\* ── (?!Harness map)/.test(block));
  const vars = [...new Set([...block.matchAll(/var\((--[\w-]+)\)/g)].map((m) => m[1]))];
  const allowed = /^--(bg|panel(-\d)?|border(-soft)?|text(-dim)?|muted|accent(-dim)?|claude|codex|green|red|amber|[\w]+-ink|shadow|radius|mono|sans|s\d|t-[\w]+)$/;
  ok('…it uses theme tokens and spacing only, each defined for light and dark', vars.every((v) => allowed.test(v)), vars.filter((v) => !allowed.test(v)).join(','));
  ok('…and respects reduced motion and phone width', /prefers-reduced-motion: reduce[^}]*\.hm-node/.test(block) && /@media \(max-width: 700px\)[\s\S]*\.hm-viewport/.test(block));

  const files = fs.readdirSync(PUB, { recursive: true }).filter((f) => fs.statSync(path.join(PUB, f)).isFile() && /\.(js|html|css|json)$/.test(f) && !f.startsWith('vendor'));
  const texts = files.map((f) => [f, fs.readFileSync(path.join(PUB, f), 'utf8')]);
  const ids = FIXTURES.flatMap((n) => fixture(n).nodes.map((x) => x.id)).filter((id) => /:[0-9a-f]{16}$/.test(id));
  ok('no fixture graph ships in public/: none of its node ids appear', ids.length > 50 && texts.every(([, t]) => !ids.some((id) => t.includes(id))),
    texts.filter(([, t]) => ids.some((id) => t.includes(id))).map(([f]) => f).join(','));
  ok('…no sample run and no example environments', texts.every(([, t]) => !/Sample run|Example environment|Used in sample/i.test(t)));
}

for (const p of pages) p.done();
console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail === 0 ? 0 : 1);
