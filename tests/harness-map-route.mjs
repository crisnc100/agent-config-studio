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
} finally {
  await new Promise((resolve) => server.close(resolve));
}

assertRealHomesUnchanged(realBefore, ok);
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
