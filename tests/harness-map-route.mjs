/**
 * Route, scale/cap, and coverage/docs tests for GET /api/harness/map (PR1, P1b).
 * Covers: route shape, same-origin refusal, C1 (empty HOME), C7 (300 skills + 40 projects
 * speed, 4000-node cap, time cap, drop order), C18 (coverage from reader table matches
 * discovered kinds and docs/harness-map.md), and C22 (backend half).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { snapshotRealHomes, assertRealHomesUnchanged } from './real-home.mjs';
import { tempDir } from './fixtures/cleanup.mjs';

const realBefore = snapshotRealHomes();
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

const home = fs.realpathSync(tempDir('acs-hmap-route-'));
process.env.HOME = home;
process.env.ACS_SUITE = 'offline';
delete process.env.CODEX_HOME;
delete process.env.GROK_HOME;

let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ok   ${name}`); }
  else { fail++; console.error(`  FAIL ${name}${detail ? ` — ${String(detail).slice(0, 1500)}` : ''}`); }
};

const write = (base, rel, data) => {
  const file = path.join(base, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof data === 'string' ? data : JSON.stringify(data, null, 2) + '\n');
  return file;
};

const { createApp } = await import('../server.js');
const { harnessMap, READER_TABLE } = await import('../lib/harness-map.js');
const { validateMap } = await import('../lib/harness-map-contract.js');

const { server } = createApp();
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address();
const baseUrl = `http://127.0.0.1:${port}`;

console.log('harness-map route, scale, and coverage (P1b)\n');

try {
  /* ── 1. C1 & C22 (backend): empty HOME through GET /api/harness/map ─ */
  {
    const res = await fetch(`${baseUrl}/api/harness/map`);
    ok('C1: GET /api/harness/map returns 200 on empty HOME', res.status === 200, `status=${res.status}`);
    const body = await res.json();
    const probs = validateMap(body);
    ok('C1: empty HOME response passes validateMap', probs.length === 0, probs.join('; '));
    ok('C1/C22: empty HOME has zero nodes, zero projects, zero edges',
      body.nodes.length === 0 && body.projects.length === 0 && body.edges.length === 0);
    const builtins = body.environments.filter((e) => e.id !== 't3');
    ok('C1/C22: all built-in harnesses are absent and T3 is not-read',
      builtins.every((e) => e.status === 'absent' && e.nodeId === null)
      && body.environments.find((e) => e.id === 't3')?.status === 'not-read');
    ok('C1: empty HOME still includes coverage rows', body.coverage.length === READER_TABLE.length);
    ok('C1: empty HOME stays empty (nothing written)', fs.readdirSync(home).length === 0);

    // Same-origin refusal (requireStrict) & method check
    const cross = await fetch(`${baseUrl}/api/harness/map`, { headers: { Origin: 'https://evil.example' } });
    ok('route: cross-origin request is refused (403)', cross.status === 403, `status=${cross.status}`);
    const badMethod = await fetch(`${baseUrl}/api/harness/map`, { method: 'POST' });
    ok('route: POST /api/harness/map is refused', badMethod.status === 404 || badMethod.status === 405, `status=${badMethod.status}`);
  }

  /* ── 2. C18: coverage rows match discovered kinds and docs/harness-map.md ─ */
  {
    const codeDir = path.join(home, 'code');
    const appDir = path.join(codeDir, 'demo');
    fs.mkdirSync(path.join(appDir, '.git'), { recursive: true });
    write(home, '.agent-config-studio/roots.json', {
      version: 1,
      roots: [{ id: 'code', path: codeDir, label: 'code', access: 'edit' }],
    });
    const mycliHome = path.join(home, '.mycli');
    fs.mkdirSync(mycliHome, { recursive: true });
    write(home, '.agent-config-studio/harnesses.json', {
      version: 1,
      harnesses: [{ key: 'mycli', label: 'mycli', home: mycliHome, file: 'AGENTS.md' }],
    });
    write(home, '.claude/CLAUDE.md', '# Claude\n');
    write(home, '.claude/skills/s1/SKILL.md', '---\nname: s1\n---\n');
    write(home, '.claude/agents/a1.md', '# Agent\n');
    write(home, '.claude/commands/c1.md', '# Cmd\n');
    write(home, '.claude/hooks/h1.sh', '#!/bin/sh\n');
    write(home, '.claude/settings.json', '{}');
    write(home, '.claude.json', { mcpServers: { m1: { type: 'http', url: 'https://x.invalid' } } });
    write(home, '.codex/AGENTS.md', '# Codex\n');
    write(home, '.codex/skills/s2/SKILL.md', '---\nname: s2\n---\n');
    write(home, '.codex/rules/r1.rules', 'allow\n');
    write(home, '.codex/config.toml', '[mcp_servers.m2]\ncommand = "x"\n');
    write(home, '.cursor/hooks.json', { version: 1, hooks: { afterFileEdit: [{ command: 'echo hi' }] } });
    write(home, '.cursor/mcp.json', '{"secret":true}');
    write(appDir, '.cursor/rules/r2.mdc', 'rule\n');
    write(home, '.gemini/GEMINI.md', '# Agy\n');
    write(home, '.gemini/config/mcp_config.json', '{"secret":true}');
    write(home, '.grok/AGENTS.md', '# Grok\n');

    const res = await fetch(`${baseUrl}/api/harness/map`);
    ok('route: populated HOME returns 200', res.status === 200);
    const g = await res.json();
    const probs = validateMap(g);
    ok('route: populated HOME passes validateMap', probs.length === 0, probs.join('; '));

    // Every discovered non-environment node with an environment must have a read or partial coverage row.
    const covKey = new Map(g.coverage.map((c) => [`${c.environment}:${c.kind}`, c.level]));
    const uncovered = g.nodes
      .filter((n) => n.kind !== 'environment' && n.environment !== null)
      .filter((n) => {
        const level = covKey.get(`${n.environment}:${n.kind}`);
        return level !== 'read' && level !== 'partial';
      })
      .map((n) => `${n.environment}:${n.kind} (${covKey.get(`${n.environment}:${n.kind}`) ?? 'missing'})`);
    ok('C18: every discovered (environment, kind) has a read or partial coverage row',
      uncovered.length === 0, uncovered.join(', '));

    // docs/harness-map.md lists every exact row in READER_TABLE plus custom CLIs.
    const doc = fs.readFileSync(path.join(ROOT, 'docs', 'harness-map.md'), 'utf8');
    const missingRows = READER_TABLE.filter((r) => !doc.includes(`\`${r.environment}\` | \`${r.kind}\` | \`${r.level}\` | ${r.note}`));
    ok('C18: docs/harness-map.md lists every exact coverage row from READER_TABLE',
      missingRows.length === 0, JSON.stringify(missingRows));
    ok('C18: docs/harness-map.md names Claude Code, Codex, Cursor, Antigravity, Grok, T3 Code and Custom CLIs',
      ['Claude Code', 'Codex', 'Cursor', 'Antigravity', 'Grok', 'T3 Code', 'Custom CLIs'].every((name) => doc.includes(name)));
  }

  /* ── 3. C7: 300 skills + 40 projects speed, node cap, time cap, drop order ─ */
  {
    const scaleHome = fs.realpathSync(tempDir('acs-hmap-scale-'));
    const codeDir = path.join(scaleHome, 'code');
    fs.mkdirSync(codeDir, { recursive: true });
    write(scaleHome, '.agent-config-studio/roots.json', {
      version: 1,
      roots: [{ id: 'code', path: codeDir, label: 'code', access: 'edit' }],
    });
    write(scaleHome, '.claude/CLAUDE.md', '# Global\n');
    for (let i = 0; i < 300; i++) {
      const id = String(i).padStart(3, '0');
      write(scaleHome, `.claude/skills/sk-${id}/SKILL.md`, `---\nname: sk-${id}\ndescription: Skill ${id}.\n---\nBody\n`);
    }
    for (let i = 0; i < 40; i++) {
      const id = String(i).padStart(2, '0');
      const pDir = path.join(codeDir, `proj-${id}`);
      fs.mkdirSync(path.join(pDir, '.git'), { recursive: true });
      write(pDir, 'CLAUDE.md', `# Project ${id}\n`);
    }

    const t0 = Date.now();
    const g = harnessMap({ home: scaleHome });
    const elapsed = Date.now() - t0;
    ok(`C7: 300 skills + 40 projects returned in ${elapsed} ms (< 5000 ms)`, elapsed < 5000, `elapsed=${elapsed}ms`);
    ok('C7: 300 skills + 40 projects passes validateMap', validateMap(g).length === 0);
    ok('C7: discovered all 300 skills and 40 projects',
      g.nodes.filter((n) => n.kind === 'skill').length === 300 && g.projects.length === 40);

    // Node cap + drop order (global -> shared -> project by project path):
    // 1 env + 1 global CLAUDE.md + 300 global skills = 302 global nodes; cap at 310 keeps all global + first 8 projects.
    const capped = harnessMap({ home: scaleHome, maxNodes: 310 });
    ok('C7: past node cap sets partial=true with warning and passes validateMap',
      capped.partial === true && capped.warnings.some((w) => w.includes('node cap')) && validateMap(capped).length === 0,
      JSON.stringify(capped.warnings));
    ok('C7: node cap keeps global items first and drops later projects in path order',
      capped.nodes.length === 310
      && capped.nodes.filter((n) => n.kind === 'skill' && n.scope === 'global').length === 300
      && capped.projects.length < 40
      && capped.projects.some((p) => p.label === 'proj-00')
      && !capped.projects.some((p) => p.label === 'proj-39'));

    // Time cap: maxWalkMs = -1 forces immediate time-budget cut.
    const timedOut = harnessMap({ home: scaleHome, maxWalkMs: -1 });
    ok('C7: past time cap sets partial=true with warning and passes validateMap',
      timedOut.partial === true && timedOut.warnings.some((w) => w.includes('3 s')) && validateMap(timedOut).length === 0,
      JSON.stringify(timedOut.warnings));
  }

  /* ── 4. PR1 fix-round regression tests (A-f1..A-f18, B-f1) ──────────── */
  {
    const mkHome = (tag) => fs.realpathSync(tempDir(`acs-hmap-${tag}-`));

    // A-f1 + B-f1: ~/.claude.json > 256 KiB reads fine; over cap / unreadable / invalid visible + warning + docs
    {
      const h = mkHome('af1');
      fs.mkdirSync(path.join(h, '.claude'), { recursive: true });
      const bigPadding = 'x'.repeat(300 * 1024);
      write(h, '.claude.json', { mcpServers: { docs: { type: 'http', url: 'https://x.invalid' } }, history: bigPadding });
      const gOk = harnessMap({ home: h });
      ok('A-f1: ~/.claude.json over 256 KiB still discovers MCP servers',
        gOk.nodes.some((n) => n.kind === 'mcp-server' && n.label === 'docs') && validateMap(gOk).length === 0);

      const gOver = harnessMap({ home: h, maxClaudeJsonBytes: 1024 });
      const overNode = gOver.nodes.find((n) => n.kind === 'settings' && n.label === '.claude.json');
      ok('A-f1/B-f1: ~/.claude.json over cap emits not-read settings node and warning',
        overNode?.status === 'not-read' && gOver.warnings.some((w) => w.includes('.claude.json')) && validateMap(gOver).length === 0);

      write(h, '.claude.json', '{ broken json');
      const gBad = harnessMap({ home: h });
      const badNode = gBad.nodes.find((n) => n.kind === 'settings' && n.label === '.claude.json');
      ok('A-f1/B-f1: malformed ~/.claude.json emits invalid settings node and warning',
        badNode?.status === 'invalid' && gBad.warnings.some((w) => w.includes('.claude.json')) && validateMap(gBad).length === 0);

      fs.chmodSync(path.join(h, '.claude.json'), 0o000);
      const gLocked = harnessMap({ home: h });
      const lockedNode = gLocked.nodes.find((n) => n.kind === 'settings' && n.label === '.claude.json');
      ok('A-f1/B-f1: chmod 000 ~/.claude.json emits unreadable settings node and warning',
        lockedNode?.status === 'unreadable' && gLocked.warnings.some((w) => w.includes('.claude.json')) && validateMap(gLocked).length === 0);
      fs.chmodSync(path.join(h, '.claude.json'), 0o600);

      const doc = fs.readFileSync(path.join(ROOT, 'docs', 'harness-map.md'), 'utf8');
      ok('B-f1: docs/harness-map.md documents 32 MiB ~/.claude.json cap and visible failure',
        doc.includes('32 MiB') && doc.includes('~/.claude.json'));
    }

    // A-f2: valid YAML frontmatter (unindented block list, multi-line quoted scalar, flow list, trailing comment)
    {
      const h = mkHome('af2');
      write(h, '.claude/CLAUDE.md', '# Claude\n');
      write(h, '.claude/skills/helper/SKILL.md', '---\nname: helper\n---\n');
      write(h, '.claude/commands/yaml-ok.md', [
        '---',
        'name: yaml-ok # trailing comment',
        'description: "Multi-line',
        '  quoted description"',
        'allowed-tools:',
        '- Read',
        '- Grep',
        'tags: [',
        '  a,',
        '  b',
        ']',
        '---',
        'Run /helper now.',
      ].join('\n') + '\n');
      const g = harnessMap({ home: h });
      const cmd = g.nodes.find((n) => n.kind === 'command' && n.label === 'yaml-ok');
      const ref = g.edges.find((e) => e.kind === 'references' && e.from === cmd?.id);
      ok('A-f2: block list, multi-line quote, flow list and trailing comment frontmatter is ok and keeps refs',
        cmd?.status === 'ok' && Boolean(cmd?.facts?.description) && Boolean(ref) && validateMap(g).length === 0);
    }

    // A-f3: @AGENTS.md from CLAUDE.md reuses existing shared AGENTS.md node (no duplicate)
    {
      const h = mkHome('af3');
      const codeDir = path.join(h, 'code');
      const appDir = path.join(codeDir, 'app');
      fs.mkdirSync(path.join(appDir, '.git'), { recursive: true });
      write(h, '.agent-config-studio/roots.json', { version: 1, roots: [{ id: 'code', path: codeDir, label: 'code', access: 'edit' }] });
      write(h, '.claude/CLAUDE.md', '# G\n');
      write(h, '.codex/AGENTS.md', '# G\n');
      write(appDir, 'CLAUDE.md', '# App\n@AGENTS.md\n');
      write(appDir, 'AGENTS.md', '# Shared\n');
      const g = harnessMap({ home: h });
      const agentsNodes = g.nodes.filter((n) => n.kind === 'instructions' && n.scope === 'project' && n.label === 'AGENTS.md');
      const impEdge = g.edges.find((e) => e.kind === 'imports' && e.to === agentsNodes[0]?.id);
      ok('A-f3: @AGENTS.md from CLAUDE.md links to shared AGENTS.md with zero duplicate nodes',
        agentsNodes.length === 1 && agentsNodes[0].environment === null && Boolean(impEdge) && validateMap(g).length === 0);
    }

    // A-f4 + A-f5: depth-0 root markers and nested files inside a git monorepo
    {
      const h = mkHome('af45');
      const wsDir = path.join(h, 'workspace');
      const monoDir = path.join(wsDir, 'mono');
      fs.mkdirSync(path.join(monoDir, '.git'), { recursive: true });
      write(h, '.agent-config-studio/roots.json', { version: 1, roots: [{ id: 'ws', path: wsDir, label: 'workspace', access: 'edit' }] });
      write(h, '.claude/CLAUDE.md', '# G\n');
      fs.mkdirSync(path.join(h, '.cursor'), { recursive: true });
      // Depth-0 markers in wsDir (not a git repo)
      write(wsDir, 'CLAUDE.md', '# Workspace\n');
      write(wsDir, '.mcp.json', { mcpServers: { wsMcp: { command: 'x' } } });
      // Nested items inside mono/.git repo
      write(monoDir, 'packages/api/CLAUDE.md', '# Nested API\n');
      write(monoDir, 'packages/api/.mcp.json', { mcpServers: { nestedMcp: { command: 'y' } } });
      write(monoDir, 'packages/api/.cursor/rules/api.mdc', 'rule\n');
      write(monoDir, 'packages/api/.claude/skills/nested-sk/SKILL.md', '---\nname: nested-sk\n---\n');
      const g = harnessMap({ home: h });
      const wsProj = g.projects.find((p) => p.label === 'workspace');
      const monoProj = g.projects.find((p) => p.label === 'mono');
      ok('A-f4: depth-0 root with markers is discovered as a project with its files',
        Boolean(wsProj) && g.nodes.some((n) => n.projectId === wsProj.id && n.label === 'CLAUDE.md')
        && g.nodes.some((n) => n.projectId === wsProj.id && n.label === 'wsMcp'));
      ok('A-f5: nested CLAUDE.md, .mcp.json, .cursor/rules and skills inside git repo attach to containing project',
        Boolean(monoProj)
        && g.nodes.some((n) => n.projectId === monoProj.id && n.kind === 'instructions' && n.label === 'packages/api/CLAUDE.md')
        && g.nodes.some((n) => n.projectId === monoProj.id && n.kind === 'mcp-server' && n.label === 'nestedMcp')
        && g.nodes.some((n) => n.projectId === monoProj.id && n.kind === 'rule' && n.label === 'api.mdc')
        && g.nodes.some((n) => n.projectId === monoProj.id && n.kind === 'skill' && n.label === 'nested-sk')
        && validateMap(g).length === 0);
    }

    // A-f6 + A-f13: role refs inside fenced code blocks + default-but-unset role gets Default role node
    {
      const h = mkHome('af613');
      write(h, '.claude/CLAUDE.md', '# G\n');
      write(h, '.claude/skills/rev/SKILL.md', '---\nname: rev\n---\n```bash\nmodel-id --role reviewer --json\nmodel-id --role <role>\nmodel-id --role $ROLE\n```\n');
      const g = harnessMap({ home: h });
      const roleNode = g.nodes.find((n) => n.id === 'role:reviewer');
      const skNode = g.nodes.find((n) => n.kind === 'skill' && n.label === 'rev');
      const edge = g.edges.find((e) => e.kind === 'uses-role' && e.from === skNode?.id && e.to === 'role:reviewer');
      ok('A-f6/A-f13: fenced model-id --role creates Default role node with default members and uses-role edge (placeholders ignored)',
        roleNode?.sublabel === 'Default role' && roleNode.facts.members.length > 0 && Boolean(edge)
        && skNode.unresolved.length === 0 && validateMap(g).length === 0);
    }

    // A-f7 + A-f8: shared fallback never crosses projects; null-env gets same-project first; self-ref stops
    {
      const h = mkHome('af78');
      const codeDir = path.join(h, 'code');
      const pA = path.join(codeDir, 'proj-a');
      const pB = path.join(codeDir, 'proj-b');
      fs.mkdirSync(path.join(pA, '.git'), { recursive: true });
      fs.mkdirSync(path.join(pB, '.git'), { recursive: true });
      write(h, '.agent-config-studio/roots.json', { version: 1, roots: [{ id: 'code', path: codeDir, label: 'code', access: 'edit' }] });
      write(h, '.claude/CLAUDE.md', '# Global\nRun /deploy\n');
      write(h, '.claude/skills/build/SKILL.md', '---\nname: build\n---\nUsage: `/build <goal>`\n');
      write(h, '.agents/skills/build/SKILL.md', '---\nname: build\n---\nShared build\n');
      write(pA, 'AGENTS.md', '# A\nRun /deploy\n');
      write(pA, '.agents/skills/deploy/SKILL.md', '---\nname: deploy\n---\n');
      write(pB, 'AGENTS.md', '# B\nRun /deploy\n');
      write(pB, '.agents/skills/deploy/SKILL.md', '---\nname: deploy\n---\n');
      const g = harnessMap({ home: h });
      const idA = g.projects.find((p) => p.label === 'proj-a').id;
      const idB = g.projects.find((p) => p.label === 'proj-b').id;
      const agentsB = g.nodes.find((n) => n.kind === 'instructions' && n.projectId === idB && n.label === 'AGENTS.md');
      const deployB = g.nodes.find((n) => n.kind === 'skill' && n.projectId === idB && n.label === 'deploy');
      const globalClaude = g.nodes.find((n) => n.kind === 'instructions' && n.scope === 'global' && n.environment === 'claude');
      const claudeBuild = g.nodes.find((n) => n.kind === 'skill' && n.environment === 'claude' && n.label === 'build');
      ok('A-f7: project B AGENTS.md resolves /deploy to project B skill, and global CLAUDE.md does not link to project A skill',
        g.edges.some((e) => e.kind === 'references' && e.from === agentsB?.id && e.to === deployB?.id)
        && !g.edges.some((e) => e.kind === 'references' && e.from === globalClaude?.id)
        && idA !== idB);
      ok('A-f8: skill mentioning its own /build produces no reference edge to ~/.agents/skills/build',
        !g.edges.some((e) => e.kind === 'references' && e.from === claudeBuild?.id));
    }

    // A-f9 + A-f14 + A-f15: settings.local.json without settings.json, missing hook script -> unresolved, distinct hook lines
    {
      const h = mkHome('af91415');
      write(h, '.claude/CLAUDE.md', '# G\n');
      write(h, '.claude/settings.local.json', JSON.stringify({
        hooks: {
          PostToolUse: [
            {
              matcher: 'Bash',
              hooks: [
                { type: 'command', command: '~/.claude/hooks/deleted.sh' },
                { type: 'command', command: 'echo second' },
              ],
            },
            {
              matcher: 'Bash',
              hooks: [{ type: 'command', command: 'echo third' }],
            },
          ],
        },
      }, null, 2) + '\n');
      const g = harnessMap({ home: h });
      const hooks = g.nodes.filter((n) => n.kind === 'hook');
      const lines = hooks.map((n) => n.source.line);
      const missingHook = hooks.find((n) => n.unresolved.some((u) => u.kind === 'script' && u.label === '~/.claude/hooks/deleted.sh'));
      ok('A-f9: hooks in settings.local.json are read even when settings.json is absent', hooks.length === 3);
      ok('A-f14: missing hook script omits facts.script and adds unresolved kind=script',
        Boolean(missingHook) && missingHook.facts.script === undefined && validateMap(g).length === 0);
      ok('A-f15: multiple commands in one matcher group get distinct per-command line numbers',
        new Set(lines).size === 3 && lines.every((l) => Number.isInteger(l) && l > 0), JSON.stringify(lines));
    }

    // A-f10 + A-f11: nested @path imports (recursive + cycle guard) and symlinked ~/.claude home
    {
      const h = mkHome('af1011');
      const dotClaude = path.join(h, 'dotfiles', 'claude');
      fs.mkdirSync(dotClaude, { recursive: true });
      fs.symlinkSync(dotClaude, path.join(h, '.claude'));
      write(dotClaude, 'CLAUDE.md', '# Top\n@a.md\n');
      write(dotClaude, 'a.md', '# A\n@b.md\n');
      write(dotClaude, 'b.md', '# B\n@a.md\n@missing-nested.md\n');
      const g = harnessMap({ home: h });
      const nodeA = g.nodes.find((n) => n.kind === 'instructions' && n.label === 'a.md');
      const nodeB = g.nodes.find((n) => n.kind === 'instructions' && n.label === 'b.md');
      ok('A-f11: symlinked ~/.claude resolves @a.md import', Boolean(nodeA));
      ok('A-f10: nested imports follow recursively with cycle guard and put broken nested import on b.md',
        Boolean(nodeB)
        && g.edges.some((e) => e.kind === 'imports' && e.from === nodeA?.id && e.to === nodeB?.id)
        && nodeB.unresolved.some((u) => u.kind === 'instructions' && u.label === '@missing-nested.md')
        && validateMap(g).length === 0);
    }

    // A-f12: config.toml with multi-line string containing [link](url) is ok and extracts MCP servers
    {
      const h = mkHome('af12');
      write(h, '.codex/AGENTS.md', '# Codex\n');
      write(h, '.codex/config.toml', [
        'developer_instructions = """',
        '[link](https://example.invalid)',
        '"""',
        '[mcp_servers.search]',
        'command = "search-mcp"',
      ].join('\n') + '\n');
      const g = harnessMap({ home: h });
      const cfg = g.nodes.find((n) => n.kind === 'settings' && n.environment === 'codex' && n.label === 'config.toml');
      const mcp = g.nodes.find((n) => n.kind === 'mcp-server' && n.environment === 'codex' && n.label === 'search');
      ok('A-f12: config.toml with multi-line [link] string is ok and extracts Codex MCP server',
        cfg?.status === 'ok' && Boolean(mcp) && validateMap(g).length === 0);
    }

    // A-f16: plugin evidence note names plugin (tools), not only marketplace
    {
      const h = mkHome('af16');
      write(h, '.claude/CLAUDE.md', '# G\n');
      write(h, '.claude/settings.json', { enabledPlugins: { 'tools@acme': true } });
      write(h, '.claude/plugins/cache/acme/tools/skills/pdf/SKILL.md', '---\nname: pdf\n---\n');
      const g = harnessMap({ home: h });
      const pdfNode = g.nodes.find((n) => n.kind === 'skill' && n.label === 'pdf');
      const offer = g.edges.find((e) => e.kind === 'offers' && e.to === pdfNode?.id);
      ok('A-f16: plugin skill evidence note names the plugin (tools)',
        offer?.evidence?.note === 'From the enabled tools plugin (acme)', offer?.evidence?.note);
    }

    // A-f17: corrupt harnesses.json, roles.json, and packs/state.json each produce warnings
    {
      // harnesses.json is read from STUDIO_HOME (bound to `home` at import); write corrupt files in `home`.
      const prevHarnesses = path.join(home, '.agent-config-studio', 'harnesses.json');
      const savedHarnesses = fs.existsSync(prevHarnesses) ? fs.readFileSync(prevHarnesses, 'utf8') : null;
      write(home, '.agent-config-studio/harnesses.json', '{ bad');
      write(home, '.agent-config-studio/roles.json', '{ bad');
      write(home, '.agent-config-studio/packs/state.json', '{ bad');
      const g = harnessMap({ home });
      ok('A-f17: corrupt harnesses.json, roles.json and packs/state.json each produce a warning',
        g.warnings.some((w) => /CLI list|harnesses\.json/i.test(w))
        && g.warnings.some((w) => /roles\.json/i.test(w))
        && g.warnings.some((w) => /state\.json/i.test(w))
        && validateMap(g).length === 0,
        JSON.stringify(g.warnings));
      if (savedHarnesses !== null) fs.writeFileSync(prevHarnesses, savedHarnesses);
      else fs.rmSync(prevHarnesses, { force: true });
      fs.rmSync(path.join(home, '.agent-config-studio', 'roles.json'), { force: true });
      fs.rmSync(path.join(home, '.agent-config-studio', 'packs', 'state.json'), { force: true });
    }

    // A-f18: time budget expiring mid-walk keeps projects already reached
    {
      const h = mkHome('af18');
      const codeDir = path.join(h, 'code');
      fs.mkdirSync(codeDir, { recursive: true });
      write(h, '.agent-config-studio/roots.json', { version: 1, roots: [{ id: 'code', path: codeDir, label: 'code', access: 'edit' }] });
      write(h, '.claude/CLAUDE.md', '# G\n');
      for (let i = 0; i < 6; i++) {
        const pd = path.join(codeDir, `p-${i}`);
        fs.mkdirSync(path.join(pd, '.git'), { recursive: true });
        write(pd, 'CLAUDE.md', `# P ${i}\n`);
      }
      // Advance Date.now() by 5000ms mid-walk (after global readers + first few projects) so early projects stay.
      const origNow = Date.now;
      let calls = 0;
      const baseTime = origNow();
      Date.now = () => (++calls > 38 ? baseTime + 5000 : baseTime);
      let g;
      try { g = harnessMap({ home: h, maxWalkMs: 1000 }); }
      finally { Date.now = origNow; }
      ok('A-f18: time budget cut keeps already-discovered projects while setting partial=true and warning',
        g.partial === true && g.projects.length > 0 && g.projects.length < 6
        && g.warnings.length > 0 && validateMap(g).length === 0,
        JSON.stringify({ projects: g.projects.length, partial: g.partial, warnings: g.warnings }));
    }
  }
} finally {
  await new Promise((resolve) => server.close(resolve));
}

assertRealHomesUnchanged(realBefore, ok);
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
