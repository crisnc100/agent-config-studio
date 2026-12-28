/**
 * The Map tab against the real backend: harnessMap() (lib/harness-map.js) runs on a temp HOME and its answer is
 * served as GET /api/harness/map to the page in the fake DOM (tests/fixtures/shell-page.mjs). Three setups: the
 * mixed one of tests/harness-map.mjs (roles, a pack, a worktree, a plugin skill, a custom CLI, every status), a
 * crowded one (one environment with more than 12 skills, more than 6 project groups) and an empty HOME. Each map
 * must render one card per visible node or group, with no two cards overlapping, one link per folded edge in the
 * right style, badges that follow status and unresolved references, and no error. Phase P2b of
 * builds/harness-map/plan.md. The expected cards are worked out here from the contract and A6, not by the page.
 */
import fs from 'node:fs';
import path from 'node:path';
import { snapshotRealHomes, assertRealHomesUnchanged } from './real-home.mjs';
import { tempDir } from './fixtures/cleanup.mjs';

const realBefore = snapshotRealHomes();
// Temp HOME set before the dynamic imports so lib/paths.js binds to it.
const base = fs.realpathSync(tempDir('acs-hmap-int-'));
process.env.HOME = base;
process.env.ACS_SUITE = 'offline';
delete process.env.CODEX_HOME;
delete process.env.GROK_HOME;

const { harnessMap } = await import('../lib/harness-map.js');
const { validateMap } = await import('../lib/harness-map-contract.js');
const { bootPage, routesFor, settle } = await import('./fixtures/shell-page.mjs');

let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ok   ${name}`); }
  else { fail++; console.log(`  FAIL ${name}${detail ? ` — ${String(detail).slice(0, 1500)}` : ''}`); }
};
const J = (v) => JSON.stringify(v);

const write = (dir, rel, data) => {
  const file = path.join(dir, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof data === 'string' ? data : JSON.stringify(data, null, 2) + '\n');
  return file;
};
const roots = (home, codeDir) => write(home, '.agent-config-studio/roots.json', { version: 1, roots: [{ id: 'code', path: codeDir, label: 'code', access: 'edit' }] });
const skill = (name, body = 'Body.') => `---\nname: ${name}\ndescription: The ${name} skill.\n---\n${body}\n`;

/** Each setup starts from an empty HOME: the one lib/paths.js bound at import, so every path helper agrees on it. */
const newHome = () => {
  for (const e of fs.readdirSync(base)) fs.rmSync(path.join(base, e), { recursive: true, force: true });
  return base;
};

/** The mixed setup of tests/harness-map.mjs (C3): roles, a pack, a project and its worktree, a plugin skill, same-as, a custom CLI. */
function mixedHome() {
  const home = newHome();
  const codeDir = path.join(home, 'code');
  const apiDir = path.join(codeDir, 'api');
  const wtDir = path.join(codeDir, 'api-wt', 'fix-login');
  fs.mkdirSync(path.join(apiDir, '.git', 'worktrees', 'fix-login'), { recursive: true });
  write(apiDir, '.git/worktrees/fix-login/commondir', '../..\n');
  write(wtDir, '.git', `gitdir: ${path.join(apiDir, '.git', 'worktrees', 'fix-login')}\n`);
  roots(home, codeDir);
  const mycliHome = path.join(home, '.mycli');
  fs.mkdirSync(mycliHome, { recursive: true });
  write(home, '.agent-config-studio/harnesses.json', { version: 1, harnesses: [{ key: 'mycli', label: 'mycli', home: mycliHome, file: 'AGENTS.md' }] });
  write(home, '.agent-config-studio/roles.json', { version: 1, roles: { builder: { use: ['opus', 'astra'], effort: 'medium' }, reviewer: { use: ['fable'], effort: 'high' } } });
  write(home, '.claude/CLAUDE.md', '# Claude\n\n@missing-notes.md\n\nUse /code-review.\n\nmodel-id --role nosuch\n');
  write(home, '.claude/skills/build/SKILL.md', skill('build', 'model-id --role builder'));
  const reviewSkill = write(home, '.claude/skills/code-review/SKILL.md', skill('code-review', 'model-id --role reviewer'));
  write(home, '.claude/skills/broken-fm/SKILL.md', '---\nname: [unclosed\n---\nBody\n');
  write(home, '.claude/settings.json', { enabledPlugins: { 'tools@acme': true } });
  write(home, '.claude/plugins/cache/acme/tools/skills/pdf/SKILL.md', skill('pdf'));
  write(home, '.codex/AGENTS.md', '# Codex\n');
  write(home, '.codex/skills/build/SKILL.md', skill('build'));
  write(home, '.agents/skills/notes/SKILL.md', skill('notes'));
  write(home, '.gemini/config/mcp_config.json', '{"secret": "never-read"}');
  write(apiDir, 'CLAUDE.md', '# API\n');
  write(apiDir, '.claude/skills/migrate/SKILL.md', '---\nname: migrate\n---\nBody\n');
  write(wtDir, 'CLAUDE.md', '# Fix login\n');
  write(home, '.agent-config-studio/packs/state.json', {
    version: 1,
    packs: { 'review-gate': { version: '0.1.0', parts: { 'code-review': { files: { [reviewSkill]: { hash: 'abc' } } } } } },
  });
  return home;
}

/** Crowded: 15 Claude skills (one with bad frontmatter), a settings hook, an MCP server, and 8 projects of their own repo. */
function crowdedHome() {
  const home = newHome();
  const codeDir = path.join(home, 'code');
  roots(home, codeDir);
  write(home, '.claude/CLAUDE.md', '# Claude\n\nRun `/skill-03` first.\n\n@absent.md\n');
  for (let i = 0; i < 14; i++) write(home, `.claude/skills/skill-${String(i).padStart(2, '0')}/SKILL.md`, skill(`skill-${String(i).padStart(2, '0')}`));
  write(home, '.claude/skills/skill-bad/SKILL.md', '---\nname: [unclosed\n---\nBody\n');
  write(home, '.claude/hooks/format.sh', '#!/bin/sh\necho ok\n');
  write(home, '.claude/settings.json', { hooks: { PostToolUse: [{ matcher: 'Edit', hooks: [{ type: 'command', command: '~/.claude/hooks/format.sh' }] }] } });
  write(home, '.claude.json', { mcpServers: { docs: { type: 'http', url: 'https://example.invalid/mcp' } } });
  write(home, '.codex/AGENTS.md', '# Codex\n');
  for (let i = 0; i < 8; i++) {
    const dir = path.join(codeDir, `proj-${i}`);
    fs.mkdirSync(path.join(dir, '.git'), { recursive: true });
    write(dir, 'CLAUDE.md', `# Project ${i}\n`);
  }
  return home;
}

/**
 * The cards the map should show with nothing expanded, worked out from A6: a kind of one environment and project with
 * more than 12 nodes is one group card; with more than 6 project groups (projects sharing a repo are one) each group is
 * one card. Returns each node's card id.
 */
function expectedCards(g) {
  const repoOf = new Map(g.projects.map((p) => [p.id, p.repo || p.id]));
  const projectKeys = new Set(g.nodes.filter((n) => n.projectId).map((n) => repoOf.get(n.projectId) || n.projectId));
  const collapseProjects = projectKeys.size > 6;
  const kindKey = (n) => `group:kind:${n.kind}:${n.environment ?? 'shared'}:${n.projectId ?? 'global'}`;
  const kindCount = new Map();
  for (const n of g.nodes) kindCount.set(kindKey(n), (kindCount.get(kindKey(n)) || 0) + 1);
  const cardOf = new Map();
  for (const n of g.nodes) {
    if (n.projectId && collapseProjects) cardOf.set(n.id, `group:project:${repoOf.get(n.projectId) || n.projectId}`);
    else if (kindCount.get(kindKey(n)) > 12) cardOf.set(n.id, kindKey(n));
    else cardOf.set(n.id, n.id);
  }
  return cardOf;
}

const needsLook = (n) => (n.unresolved?.length || 0) > 0 || !['ok', 'not-read'].includes(n.status);
const W = 196, H = 60;
const overlap = (list) => {
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const a = list[i], b = list[j];
    if (a.x < b.x + W && b.x < a.x + W && a.y < b.y + H && b.y < a.y + H) return `${a.id} and ${b.id}`;
  }
  return null;
};

const HARNESS_ROUTE = () => { throw Object.assign(new Error('the Map tab does not read /api/harness'), { status: 500 }); };

async function openMap(graph) {
  const routes = routesFor({ 'GET /api/harness/map': () => JSON.parse(JSON.stringify(graph)), 'GET /api/harness': HARNESS_ROUTE });
  const p = await bootPage({ routes, hash: '#harness/map' });
  await settle(20);
  return p;
}

/** Everything the brief asks of a rendered real map: cards, no overlap, links, badges, names, no error. */
async function checkMap(name, g) {
  const probs = validateMap(g);
  ok(`${name}: the backend's answer passes validateMap`, probs.length === 0, probs.join('; '));
  const p = await openMap(g);
  const map = p.$('content').querySelector('[data-part="map"]');
  ok(`${name}: the Map tab is drawn`, !!map);
  if (!map) return p;
  ok(`${name}: no error state`, !map.querySelector('.notice.error') && !/Could not read the map/.test(p.text(map)), p.text(map).slice(0, 300));
  ok(`${name}: one GET /api/harness/map, nothing else from the Harness routes`, p.requests.filter((r) => r.path === '/api/harness/map').length === 1
    && p.requests.filter((r) => r.path === '/api/harness').length === 0);

  const cardOf = expectedCards(g);
  const want = [...new Set(cardOf.values())].sort();
  const cards = map.querySelectorAll('.hm-node');
  const got = cards.map((b) => b.dataset.id).sort();
  ok(`${name}: one card per visible node or group (${want.length})`, J(got) === J(want), J({ extra: got.filter((x) => !want.includes(x)), missing: want.filter((x) => !got.includes(x)) }));
  ok(`${name}: every card is a button`, cards.every((b) => b.localName === 'button' && b.type === 'button'));

  const boxes = cards.map((b) => ({ id: b.dataset.id, x: parseFloat(b.style.left), y: parseFloat(b.style.top) }));
  ok(`${name}: every card has a position, and no two cards overlap`, boxes.every((b) => Number.isFinite(b.x) && Number.isFinite(b.y)) && overlap(boxes) === null, overlap(boxes) || J(boxes.slice(0, 3)));

  const byId = new Map(g.nodes.map((n) => [n.id, n]));
  const members = new Map();
  for (const [node, c] of cardOf) { if (!members.has(c)) members.set(c, []); members.get(c).push(byId.get(node)); }
  const badgeWrong = cards.filter((b) => !!b.querySelector('.hm-badge') !== members.get(b.dataset.id).some(needsLook)).map((b) => b.dataset.id);
  ok(`${name}: a badge exactly on the cards with a member that is not ok or not-read, or has unresolved references`, badgeWrong.length === 0, badgeWrong.join(', '));
  const nameWrong = cards.filter((b) => {
    const n = byId.get(b.dataset.id);
    if (!n) return !/collapsed/.test(b.getAttribute('aria-label'));
    const label = b.getAttribute('aria-label');
    const u = n.unresolved.length;
    const status = n.status === 'not-read' ? 'not read' : n.status;
    return !label.startsWith(`${n.label}, `) || !label.includes(`, ${status}`) || (u > 0) !== /unresolved reference/.test(label)
      || (u > 0 && !label.includes(`${u} unresolved reference${u === 1 ? '' : 's'}`));
  }).map((b) => `${b.dataset.id}: ${b.getAttribute('aria-label')}`);
  ok(`${name}: card names carry the label, the status and the count of unresolved references`, nameWrong.length === 0, nameWrong.join(' | '));

  const wantEdges = new Map();
  for (const e of g.edges) {
    const a = cardOf.get(e.from), b = cardOf.get(e.to);
    if (!a || !b || a === b) continue;
    const key = `${a}>${b}`;
    wantEdges.set(key, (wantEdges.get(key) ?? true) && e.certainty === 'explicit');
  }
  const svg = map.querySelector('svg.hm-edges');
  const drawn = svg ? svg.querySelectorAll('g.hm-edge') : [];
  const gotEdges = drawn.map((e) => e.getAttribute('data-edge')).sort();
  ok(`${name}: one link per edge between two different cards (${wantEdges.size})`, J(gotEdges) === J([...wantEdges.keys()].sort()),
    J({ extra: gotEdges.filter((x) => !wantEdges.has(x)), missing: [...wantEdges.keys()].filter((x) => !gotEdges.includes(x)) }));
  const styleWrong = drawn.filter((e) => {
    const explicit = wantEdges.get(e.getAttribute('data-edge'));
    const dashed = e.querySelector('path.hm-line')?.getAttribute('stroke-dasharray') != null;
    return e.classList.contains(explicit ? 'explicit' : 'conditional') === false || dashed === explicit;
  }).map((e) => e.getAttribute('data-edge'));
  ok(`${name}: explicit links solid, conditional or mixed ones dashed`, styleWrong.length === 0, styleWrong.join(', '));

  const text = p.text(map);
  const absent = g.environments.filter((e) => e.status === 'absent').map((e) => e.label);
  ok(`${name}: environments not set up are named`, !absent.length || text.includes(`Not set up on this machine: ${absent.join(', ')}.`), text.slice(-400));
  const notRead = g.environments.filter((e) => e.status === 'not-read');
  ok(`${name}: environments not read are named with their reason`, notRead.every((e) => text.includes(`Not read: ${e.label}`) && (!e.reason || text.includes(e.reason))));
  ok(`${name}: no page errors`, p.errors.length === 0, p.errors.join(' | '));
  return p;
}

console.log('\nharness map integration: the mixed setup through harnessMap()');
{
  const home = mixedHome();
  const g = harnessMap({ home });
  ok('mixed: the setup has roles, a pack, two checkouts of one repo, a custom CLI and every status', g.nodes.some((n) => n.kind === 'role') && g.nodes.some((n) => n.kind === 'pack')
    && new Set(g.projects.map((p) => p.repo)).size === 1 && g.projects.length === 2 && g.environments.some((e) => e.custom)
    && ['missing', 'invalid', 'not-read'].every((s) => g.nodes.some((n) => n.status === s)) && g.nodes.some((n) => n.unresolved.length),
  J([...new Set(g.nodes.map((n) => n.status))]));
  const p = await checkMap('mixed', g);
  const map = p.$('content').querySelector('[data-part="map"]');
  const lanes = map.querySelectorAll('.hm-lane').map((l) => p.text(l));
  ok('mixed: roles and packs sit in the Shared lane, the two checkouts in one project lane', lanes.some((l) => l.startsWith('Shared')) && lanes.filter((l) => /2 checkouts/.test(l)).length === 1, lanes.join(' | '));
  const custom = g.environments.find((e) => e.custom);
  const envOpts = map.querySelector('select[aria-label="Environment"]').querySelectorAll('option');
  ok('mixed: the custom CLI is an environment to filter by, under its own id', envOpts.some((o) => o.value === custom.id && !o.disabled), envOpts.map((o) => o.value).join(','));
}

console.log('\nharness map integration: a crowded setup through harnessMap()');
{
  const home = crowdedHome();
  const g = harnessMap({ home });
  const skills = g.nodes.filter((n) => n.kind === 'skill' && n.environment === 'claude' && !n.projectId);
  ok('crowded: more than 12 Claude skills, one invalid, and more than 6 projects', skills.length > 12 && skills.some((n) => n.status === 'invalid') && g.projects.length > 6,
    `${skills.length} skills, ${g.projects.length} projects`);
  const p = await checkMap('crowded', g);
  const map = p.$('content').querySelector('[data-part="map"]');
  const group = map.querySelectorAll('.hm-node').find((b) => b.dataset.id === 'group:kind:skill:claude:global');
  ok('crowded: the skills group counts its members and carries the invalid one’s badge', !!group && p.text(group.querySelector('.hm-count')) === String(skills.length) && !!group.querySelector('.hm-badge'));
  group.click();
  await settle(5);
  const after = map.isConnected === false ? p.$('content').querySelector('[data-part="map"]') : map;
  const ids = after.querySelectorAll('.hm-node').map((b) => b.dataset.id);
  ok('crowded: a click opens the group, one card per skill', skills.every((n) => ids.includes(n.id)) && !ids.includes('group:kind:skill:claude:global'));
  ok('crowded: no page errors after opening it', p.errors.length === 0, p.errors.join(' | '));
}

console.log('\nharness map integration: an empty HOME through harnessMap()');
{
  const home = newHome();
  const g = harnessMap({ home });
  ok('empty: the backend returns a valid graph with no nodes', validateMap(g).length === 0 && g.nodes.length === 0, validateMap(g).join('; '));
  const p = await openMap(g);
  const map = p.$('content').querySelector('[data-part="map"]');
  const empty = map?.querySelector('[data-part="map-empty"]');
  const text = empty ? p.text(empty) : '';
  const absent = g.environments.filter((e) => e.status === 'absent').map((e) => e.label);
  ok('empty: the empty state, not an error, naming the environments not set up', !!empty && !map.querySelector('.notice.error') && /Nothing to map yet/.test(text)
    && text.includes(`Not set up on this machine: ${absent.join(', ')}.`) && map.querySelectorAll('.hm-node').length === 0, text);
  ok('empty: no page errors', p.errors.length === 0, p.errors.join(' | '));
}

assertRealHomesUnchanged(realBefore, ok);
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
