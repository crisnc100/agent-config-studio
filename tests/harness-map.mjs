/**
 * Backend tests for the Harness map discovery and contract validator (PR1, P1a).
 * Covers: validateMap on all fixtures + negative cases, C2 (custom.json projection),
 * C3 (mixed.json setup), C4 (statuses, unresolved, negative reference cases),
 * C5 (privacy/secret redaction, no child_process spawn with positive control, read-only HOME),
 * C6 (id uniqueness and stability), C8 (live graphs pass validateMap & open.view:file in registry).
 */
import childProcess from 'node:child_process';
import fs from 'node:fs';
import module from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { snapshotRealHomes, assertRealHomesUnchanged } from './real-home.mjs';
import { tempDir } from './fixtures/cleanup.mjs';

const realBefore = snapshotRealHomes();
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURES_DIR = path.join(ROOT, 'tests', 'fixtures', 'harness-map');

// Temp HOME set before dynamic imports so lib/paths.js binds to it.
const home = fs.realpathSync(tempDir('acs-hmap-'));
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

const writeRoots = (base, roots) => {
  write(base, '.agent-config-studio/roots.json', { version: 1, roots });
};

function project(graph) {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const nodes = graph.nodes
    .map((n) => {
      const unres = (n.unresolved || []).map((u) => `${u.kind}:${u.label}`).sort().join(',');
      return [n.kind, n.label, n.environment ?? '', n.scope, n.status, unres].join('|');
    })
    .sort();
  const edges = graph.edges
    .map((e) => {
      const f = byId.get(e.from);
      const t = byId.get(e.to);
      return [e.kind, e.certainty, f?.kind ?? '', f?.label ?? '', t?.kind ?? '', t?.label ?? ''].join('|');
    })
    .sort();
  return { nodes, edges };
}

function diffLists(actual, expected) {
  const aCounts = new Map();
  const eCounts = new Map();
  for (const x of actual) aCounts.set(x, (aCounts.get(x) || 0) + 1);
  for (const x of expected) eCounts.set(x, (eCounts.get(x) || 0) + 1);
  const extra = [];
  const missing = [];
  for (const [k, n] of aCounts) {
    const d = n - (eCounts.get(k) || 0);
    for (let i = 0; i < d; i++) extra.push(k);
  }
  for (const [k, n] of eCounts) {
    const d = n - (aCounts.get(k) || 0);
    for (let i = 0; i < d; i++) missing.push(k);
  }
  return { extra: extra.sort(), missing: missing.sort() };
}

function listTree(dir) {
  const out = [];
  const walk = (d) => {
    let entries;
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { out.push(`${d}:unreadable`); return; }
    for (const e of entries) {
      const p = path.join(d, e.name);
      const lst = fs.lstatSync(p);
      if (lst.isSymbolicLink()) {
        out.push(`${p}:link->${fs.readlinkSync(p)}`);
      } else if (lst.isDirectory()) {
        out.push(`${p}:dir:${lst.mode}`);
        walk(p);
      } else {
        out.push(`${p}:file:${lst.size}:${lst.mtimeMs}`);
      }
    }
  };
  walk(dir);
  return out.sort().join('\n');
}

const { validateMap } = await import('../lib/harness-map-contract.js');
const { harnessMap } = await import('../lib/harness-map.js');
const { buildRegistry } = await import('../lib/registry.js');

function registryFileSet() {
  const set = new Set();
  for (const g of buildRegistry().groups) {
    for (const e of g.entries) {
      for (const f of e.files) {
        set.add(f.path);
        try { set.add(fs.realpathSync.native(f.path)); } catch {}
      }
    }
  }
  return set;
}

function assertOpenFilesInRegistry(label, graph) {
  const regFiles = registryFileSet();
  const bad = graph.nodes
    .filter((n) => n.open?.view === 'file')
    .filter((n) => {
      if (regFiles.has(n.open.path)) return false;
      try { return !regFiles.has(fs.realpathSync.native(n.open.path)); } catch { return true; }
    })
    .map((n) => `${n.id} -> ${n.open.path}`);
  ok(`C8 (${label}): every open.view=file path is listed by buildRegistry()`, bad.length === 0, bad.join(', '));
}

function cleanHome(base) {
  for (const e of fs.readdirSync(base)) {
    const p = path.join(base, e);
    try { fs.chmodSync(p, 0o700); } catch {}
    // Restore permissions inside before removing.
    const fix = (d) => {
      try { fs.chmodSync(d, 0o700); } catch {}
      try {
        for (const x of fs.readdirSync(d, { withFileTypes: true })) {
          const xp = path.join(d, x.name);
          if (x.isDirectory()) fix(xp);
          else { try { fs.chmodSync(xp, 0o600); } catch {} }
        }
      } catch {}
    };
    fix(p);
    fs.rmSync(p, { recursive: true, force: true });
  }
}

console.log('harness-map (P1a)\n');

/* ── 1. Contract validation of all fixtures + negative tests ────────── */
{
  for (const file of ['fresh.json', 'custom.json', 'mixed.json', 'large.json']) {
    const g = JSON.parse(fs.readFileSync(path.join(FIXTURES_DIR, file), 'utf8'));
    const probs = validateMap(g);
    ok(`C8 fixture ${file} passes validateMap`, probs.length === 0, probs.join('; '));
  }

  const base = JSON.parse(fs.readFileSync(path.join(FIXTURES_DIR, 'fresh.json'), 'utf8'));
  ok('validateMap rejects bad version', validateMap({ ...base, version: 2 }).length > 0);
  ok('validateMap rejects partial=true with empty warnings', validateMap({ ...base, partial: true, warnings: [] }).length > 0);

  const custom = JSON.parse(fs.readFileSync(path.join(FIXTURES_DIR, 'custom.json'), 'utf8'));
  const badFacts = structuredClone(custom);
  badFacts.nodes[0].facts.secretToken = 'nope';
  ok('validateMap rejects disallowed facts key', validateMap(badFacts).some((p) => p.includes('disallowed key')));

  const badReason = structuredClone(custom);
  badReason.nodes[0].status = 'unreadable';
  badReason.nodes[0].reason = null;
  ok('validateMap rejects non-ok node without reason', validateMap(badReason).some((p) => p.includes('reason is required')));

  const badOrder = structuredClone(custom);
  [badOrder.nodes[0], badOrder.nodes[1]] = [badOrder.nodes[1], badOrder.nodes[0]];
  ok('validateMap rejects unsorted nodes', validateMap(badOrder).some((p) => p.includes('not sorted')));

  const badEdge = structuredClone(custom);
  badEdge.edges[0].certainty = 'explicit';
  badEdge.edges[0].kind = 'offers';
  badEdge.edges[0].id = `offers:${badEdge.edges[0].from}>${badEdge.edges[0].to}`;
  ok('validateMap rejects invalid certainty for edge kind', validateMap(badEdge).some((p) => p.includes('certainty')));
}

/* ── 2. C2: pack-free custom setup matches custom.json projection ───── */
{
  cleanHome(home);
  const codeDir = path.join(home, 'code');
  const webApp = path.join(codeDir, 'web-app');
  fs.mkdirSync(path.join(webApp, '.git'), { recursive: true });
  writeRoots(home, [{ id: 'code', path: codeDir, label: 'code', access: 'edit' }]);

  // Claude Code
  write(home, '.claude/style.md', '# Style\nUse clean code.\n');
  write(home, '.claude/CLAUDE.md', '# Instructions\n\n@style.md\n\nRun `/test-helper` when needed.\n');
  write(home, '.claude/commands/format.md', '# Format\nFormat code.\n');
  write(home, '.claude/agents/research.md', '---\nname: research\ndescription: Reads project files and reports findings.\n---\nBody.\n');
  write(home, '.claude/skills/test-helper/SKILL.md', '---\nname: test-helper\ndescription: Runs the project\'s focused checks.\n---\nBody.\n');
  write(home, '.claude/skills/release-notes/SKILL.md', '---\nname: release-notes\ndescription: Drafts a summary of the changes when asked.\n---\nBody.\n');
  write(home, '.claude/hooks/format.sh', '#!/bin/sh\necho ok\n');
  write(home, '.claude/settings.json', {
    hooks: {
      PostToolUse: [
        {
          matcher: 'Edit|Write',
          hooks: [{ type: 'command', command: '~/.claude/hooks/format.sh', description: 'After edit' }],
        },
      ],
    },
  });
  write(home, '.claude.json', {
    mcpServers: { docs: { type: 'http', url: 'https://example.invalid/mcp' } },
  });

  // Codex
  write(home, '.codex/AGENTS.md', '# Codex instructions\n');
  write(home, '.codex/skills/lint-fix/SKILL.md', '---\nname: lint-fix\ndescription: Fixes lint errors in changed files.\n---\nBody.\n');
  write(home, '.codex/config.toml', 'model = "gpt-5"\n\n[mcp_servers.search]\ncommand = "search-mcp"\n');

  // Cursor
  fs.mkdirSync(path.join(home, '.cursor'), { recursive: true });
  write(home, 'code/web-app/.cursor/rules/tests.mdc', 'Always write tests.\n');

  // Project instructions
  write(home, 'code/web-app/CLAUDE.md', '# Web app Claude\n');
  write(home, 'code/web-app/AGENTS.md', '# Web app Agents\n');

  const actual = harnessMap({ home });
  const probs = validateMap(actual);
  ok('C2: live custom graph passes validateMap', probs.length === 0, probs.join('; '));
  assertOpenFilesInRegistry('C2', actual);

  const expected = JSON.parse(fs.readFileSync(path.join(FIXTURES_DIR, 'custom.json'), 'utf8'));
  const ap = project(actual);
  const ep = project(expected);
  const nd = diffLists(ap.nodes, ep.nodes);
  const ed = diffLists(ap.edges, ep.edges);
  ok('C2: custom setup matches custom.json node projection', nd.extra.length === 0 && nd.missing.length === 0, JSON.stringify(nd));
  ok('C2: custom setup matches custom.json edge projection', ed.extra.length === 0 && ed.missing.length === 0, JSON.stringify(ed));
  ok('C2: pack-free custom setup has zero role and pack nodes',
    actual.nodes.filter((n) => n.kind === 'role' || n.kind === 'pack').length === 0);
}

/* ── 3. C3: mixed setup (roles, pack, worktree, plugin, same-as, custom CLI) ── */
{
  cleanHome(home);
  const codeDir = path.join(home, 'code');
  const apiDir = path.join(codeDir, 'api');
  const wtDir = path.join(codeDir, 'api-wt', 'fix-login');
  // Real git main checkout + linked worktree metadata (no git process needed).
  fs.mkdirSync(path.join(apiDir, '.git', 'worktrees', 'fix-login'), { recursive: true });
  write(apiDir, '.git/worktrees/fix-login/commondir', '../..\n');
  write(wtDir, '.git', `gitdir: ${path.join(apiDir, '.git', 'worktrees', 'fix-login')}\n`);
  writeRoots(home, [{ id: 'code', path: codeDir, label: 'code', access: 'edit' }]);

  // Custom CLI mycli with missing AGENTS.md
  const mycliHome = path.join(home, '.mycli');
  fs.mkdirSync(mycliHome, { recursive: true });
  write(home, '.agent-config-studio/harnesses.json', {
    version: 1,
    harnesses: [{ key: 'mycli', label: 'mycli', home: mycliHome, file: 'AGENTS.md' }],
  });

  // Roles
  write(home, '.agent-config-studio/roles.json', {
    version: 1,
    roles: {
      builder: { use: ['opus', 'astra'], effort: 'medium' },
      reviewer: { use: ['fable'], effort: 'high' },
    },
  });

  // Claude
  write(home, '.claude/CLAUDE.md', '# Claude\n\n@missing-notes.md\n\nUse /code-review.\n\nmodel-id --role nosuch\n');
  write(home, '.claude/skills/build/SKILL.md', '---\nname: build\ndescription: Build through Frame, Bar and Judge.\n---\nmodel-id --role builder\n');
  const reviewSkill = write(home, '.claude/skills/code-review/SKILL.md', '---\nname: code-review\ndescription: Single-pass code review.\n---\nmodel-id --role reviewer\n');
  write(home, '.claude/skills/broken-fm/SKILL.md', '---\nname: [unclosed\n---\nBody\n');
  const lockedAgent = write(home, '.claude/agents/locked.md', '# Locked\n');
  fs.chmodSync(lockedAgent, 0o000);
  write(home, '.claude/settings.json', { enabledPlugins: { 'tools@acme': true } });
  write(home, '.claude/plugins/cache/acme/tools/skills/pdf/SKILL.md', '---\nname: pdf\ndescription: Reads PDF files.\n---\nBody\n');

  // Codex + shared ~/.agents
  write(home, '.codex/AGENTS.md', '# Codex\n');
  write(home, '.codex/skills/build/SKILL.md', '---\nname: build\ndescription: Build through Frame, Bar and Judge.\n---\nBody\n');
  write(home, '.agents/skills/notes/SKILL.md', '---\nname: notes\ndescription: Keeps running notes.\n---\nBody\n');

  // Antigravity (missing GEMINI.md + denied mcp_config.json)
  write(home, '.gemini/config/mcp_config.json', '{"secret": "never-read"}');

  // Project files
  write(apiDir, 'CLAUDE.md', '# API\n');
  write(apiDir, '.claude/skills/migrate/SKILL.md', '---\nname: migrate\n---\nBody\n');
  write(wtDir, 'CLAUDE.md', '# Fix login\n');

  // Installed pack with older installed version
  write(home, '.agent-config-studio/packs/state.json', {
    version: 1,
    packs: {
      'review-gate': {
        version: '0.1.0',
        parts: { 'code-review': { files: { [reviewSkill]: { hash: 'abc' } } } },
      },
    },
  });

  const actual = harnessMap({ home });
  const probs = validateMap(actual);
  ok('C3: live mixed graph passes validateMap', probs.length === 0, probs.join('; '));
  assertOpenFilesInRegistry('C3', actual);

  // Verify shared repo between api and fix-login worktree
  const pApi = actual.projects.find((p) => p.label === 'api');
  const pWt = actual.projects.find((p) => p.label === 'fix-login');
  ok('C3: project and worktree share repo id', Boolean(pApi?.repo) && pApi.repo === pWt?.repo, JSON.stringify({ pApi, pWt }));

  // Check exact projection against mixed.json (including unresolved entries)
  const expected = JSON.parse(fs.readFileSync(path.join(FIXTURES_DIR, 'mixed.json'), 'utf8'));
  const ap = project(actual);
  const ep = project(expected);
  const nd = diffLists(ap.nodes, ep.nodes);
  const ed = diffLists(ap.edges, ep.edges);
  ok('C3: mixed setup matches mixed.json node projection', nd.extra.length === 0 && nd.missing.length === 0, JSON.stringify(nd));
  ok('C3: mixed setup matches mixed.json edge projection', ed.extra.length === 0 && ed.missing.length === 0, JSON.stringify(ed));

  fs.chmodSync(lockedAgent, 0o600);
}

/* ── 4. C4: status distinctions, unresolved & negative reference cases ─ */
{
  cleanHome(home);
  const codeDir = path.join(home, 'code');
  fs.mkdirSync(codeDir, { recursive: true });
  writeRoots(home, [{ id: 'code', path: codeDir, label: 'code', access: 'edit' }]);

  // Present Claude with missing CLAUDE.md, bad JSON settings.json, unreadable file, unlistable skills folder
  fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
  write(home, '.claude/settings.json', '{ bad json');
  const lockedCmd = write(home, '.claude/commands/secret.md', '# Locked\n');
  fs.chmodSync(lockedCmd, 0o000);
  const lockedSkillsDir = path.join(home, '.claude', 'skills');
  fs.mkdirSync(lockedSkillsDir, { recursive: true });
  fs.chmodSync(lockedSkillsDir, 0o000);

  // Cursor & Antigravity MCP configs -> not-read
  write(home, '.cursor/mcp.json', '{"token":"CURSOR_SECRET"}');
  write(home, '.gemini/config/mcp_config.json', '{"token":"AGY_SECRET"}');

  // Custom CLI whose home is gone -> environment absent
  write(home, '.agent-config-studio/harnesses.json', {
    version: 1,
    harnesses: [{ key: 'gonecli', label: 'gonecli', home: path.join(home, '.gonecli'), file: 'AGENTS.md' }],
  });

  // Codex with broken @import, out-of-root @~/.ssh/config, --role nosuch, and all negative cases
  write(home, '.codex/AGENTS.md', [
    '# Codex',
    '@missing-local.md',
    '@~/.ssh/config',
    'model-id --role nosuch',
    'Negative cases:',
    'Path a/build and URL https://x/build and ./build',
    'Placeholders: model-id --role <role> and model-id --role $ROLE and model-id --role ${ROLE}',
    'Directive: @ts-ignore and email dev@example.com',
  ].join('\n') + '\n');
  // Also create a real `build` skill in codex so negative cases would match if regex were loose!
  write(home, '.codex/skills/build/SKILL.md', '---\nname: build\n---\nBody\n');

  // Spy on fs.statSync / fs.lstatSync to prove ~/.ssh/config is NEVER stat'ed!
  const origStat = fs.statSync;
  const origLstat = fs.lstatSync;
  let sshStated = false;
  fs.statSync = function (...args) {
    if (String(args[0]).includes('.ssh')) sshStated = true;
    return origStat.apply(this, args);
  };
  fs.lstatSync = function (...args) {
    if (String(args[0]).includes('.ssh')) sshStated = true;
    return origLstat.apply(this, args);
  };

  let g;
  try { g = harnessMap({ home }); }
  finally { fs.statSync = origStat; fs.lstatSync = origLstat; }

  const probs = validateMap(g);
  ok('C4: graph passes validateMap', probs.length === 0, probs.join('; '));

  const claudeMd = g.nodes.find((n) => n.kind === 'instructions' && n.environment === 'claude' && n.label === 'CLAUDE.md');
  ok('C4: missing global CLAUDE.md -> status missing with reason', claudeMd?.status === 'missing' && Boolean(claudeMd.reason));

  const badSettings = g.nodes.find((n) => n.kind === 'settings' && n.environment === 'claude' && n.label === 'settings.json');
  ok('C4: bad JSON settings.json -> status invalid with reason', badSettings?.status === 'invalid' && Boolean(badSettings.reason));

  const lockedNode = g.nodes.find((n) => n.kind === 'command' && n.label === 'secret');
  ok('C4: chmod 000 command -> status unreadable with reason', lockedNode?.status === 'unreadable' && Boolean(lockedNode.reason));

  const lockedSkills = g.nodes.find((n) => n.kind === 'skill' && n.sublabel === 'Folder' && n.environment === 'claude');
  ok('C4: unlistable skills folder -> status unreadable with reason', lockedSkills?.status === 'unreadable' && Boolean(lockedSkills.reason));

  const cursorMcp = g.nodes.find((n) => n.kind === 'settings' && n.environment === 'cursor' && n.label === 'mcp.json');
  const agyMcp = g.nodes.find((n) => n.kind === 'settings' && n.environment === 'agy' && n.label === 'mcp_config.json');
  ok('C4: Cursor & Antigravity MCP configs -> status not-read', cursorMcp?.status === 'not-read' && agyMcp?.status === 'not-read');

  const goneEnv = g.environments.find((e) => e.id === 'custom:gonecli');
  const t3Env = g.environments.find((e) => e.id === 't3');
  ok('C4: custom CLI with gone home -> environment absent', goneEnv?.status === 'absent' && goneEnv?.nodeId === null);
  ok('C4: T3 -> environment not-read with reason', t3Env?.status === 'not-read' && Boolean(t3Env?.reason));

  const codexMd = g.nodes.find((n) => n.kind === 'instructions' && n.environment === 'codex' && n.label === 'AGENTS.md');
  const uLabels = (codexMd?.unresolved || []).map((u) => `${u.kind}:${u.label}`).sort();
  ok('C4: unresolved contains @missing-local.md, @~/.ssh/config and --role nosuch only',
    JSON.stringify(uLabels) === JSON.stringify(['instructions:@missing-local.md', 'instructions:@~/.ssh/config', 'role:--role nosuch']),
    JSON.stringify(uLabels));
  ok('C4: out-of-root @~/.ssh/config was never stat-ed', !sshStated);

  const codexRefs = g.edges.filter((e) => e.from === codexMd?.id && (e.kind === 'references' || e.kind === 'uses-role'));
  ok('C4: negative cases (/build in path/URL, --role <role>/$ROLE, @ts-ignore) produce zero edges', codexRefs.length === 0, JSON.stringify(codexRefs));

  fs.chmodSync(lockedCmd, 0o600);
  fs.chmodSync(lockedSkillsDir, 0o700);
}

/* ── 5. C5: secret redaction, containment, zero child_process, read-only ─ */
{
  cleanHome(home);
  const codeDir = path.join(home, 'code');
  const projDir = path.join(codeDir, 'app');
  fs.mkdirSync(path.join(projDir, '.git'), { recursive: true });
  writeRoots(home, [{ id: 'code', path: codeDir, label: 'code', access: 'edit' }]);

  const secrets = [
    'SECRET_CLAUDE_JSON_CMD', 'SECRET_CLAUDE_JSON_URL', 'SECRET_CLAUDE_JSON_ARG', 'SECRET_CLAUDE_JSON_ENV', 'SECRET_CLAUDE_JSON_HDR',
    'SECRET_MCP_JSON_CMD', 'SECRET_MCP_JSON_ENV', 'SECRET_TOML_CMD', 'SECRET_TOML_TOKEN',
    'SECRET_HOOK_CMD_ARG', 'SECRET_SETTINGS_VAL', 'SECRET_SKILL_BODY', 'SECRET_INSTR_BODY',
  ];
  write(home, '.claude.json', {
    mcpServers: {
      s1: { type: 'stdio', command: 'SECRET_CLAUDE_JSON_CMD', args: ['SECRET_CLAUDE_JSON_ARG'], env: { K: 'SECRET_CLAUDE_JSON_ENV' } },
      s2: { type: 'http', url: 'https://x.invalid/SECRET_CLAUDE_JSON_URL', headers: { Authorization: 'SECRET_CLAUDE_JSON_HDR' } },
    },
  });
  write(projDir, '.mcp.json', {
    mcpServers: { p1: { command: 'SECRET_MCP_JSON_CMD', env: { K: 'SECRET_MCP_JSON_ENV' } } },
  });
  write(home, '.codex/config.toml', '[mcp_servers.cx]\ncommand = "SECRET_TOML_CMD"\ntoken = "SECRET_TOML_TOKEN"\n');
  write(home, '.claude/settings.json', {
    apiKeyHelper: 'SECRET_SETTINGS_VAL',
    hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'echo SECRET_HOOK_CMD_ARG' }] }] },
  });
  write(home, '.claude/CLAUDE.md', '# Global\nSECRET_INSTR_BODY\n');
  write(home, '.claude/skills/my-skill/SKILL.md', '---\nname: my-skill\ndescription: Safe description.\n---\nSECRET_SKILL_BODY\n');

  const treeBefore = listTree(home);

  // Stub child_process + syncBuiltinESMExports with positive control.
  const spawnFns = ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork'];
  const orig = {};
  let spawnCalls = 0;
  for (const fn of spawnFns) {
    orig[fn] = childProcess[fn];
    childProcess[fn] = (...args) => { spawnCalls++; throw new Error(`unexpected child_process.${fn}`); };
  }
  module.syncBuiltinESMExports();

  // Positive control: prove the stub intercepts a direct call.
  let intercepted = false;
  try { childProcess.execFileSync('true'); } catch { intercepted = true; }
  ok('C5: positive control proves child_process stub intercepts', intercepted && spawnCalls === 1);
  spawnCalls = 0;

  let g;
  try { g = harnessMap({ home }); }
  finally {
    for (const fn of spawnFns) childProcess[fn] = orig[fn];
    module.syncBuiltinESMExports();
  }

  ok('C5: harnessMap made zero child_process calls', spawnCalls === 0, `calls=${spawnCalls}`);
  const serialized = JSON.stringify(g);
  const leaked = secrets.filter((s) => serialized.includes(s));
  ok('C5: no planted secret appears anywhere in serialized response', leaked.length === 0, leaked.join(', '));

  const badIds = g.nodes.filter((n) => n.id.includes(home) || Buffer.from(n.id.split(':')[1] || '', 'base64url').toString('utf8').includes(home));
  ok('C5: no node id encodes a path', badIds.length === 0);

  const treeAfter = listTree(home);
  ok('C5: temp HOME is byte-identical before and after harnessMap()', treeBefore === treeAfter);
}

/* ── 6. C6: id uniqueness, determinism, and stability ────────────────── */
{
  cleanHome(home);
  const codeDir = path.join(home, 'code');
  const p1 = path.join(codeDir, 'p1');
  const p2 = path.join(codeDir, 'p2');
  fs.mkdirSync(path.join(p1, '.git'), { recursive: true });
  fs.mkdirSync(path.join(p2, '.git'), { recursive: true });
  writeRoots(home, [{ id: 'code', path: codeDir, label: 'code', access: 'edit' }]);

  write(home, '.claude/CLAUDE.md', '# Global\n');
  write(home, '.claude/settings.json', {
    hooks: {
      PostToolUse: [
        { matcher: 'Edit', hooks: [{ type: 'command', command: 'echo one' }, { type: 'command', command: 'echo one' }] },
      ],
    },
  });
  const s1Dir = path.dirname(write(home, '.claude/skills/alpha/SKILL.md', '---\nname: alpha\n---\n'));
  fs.symlinkSync(s1Dir, path.join(home, '.claude/skills/alpha-link'));
  write(p1, '.mcp.json', { mcpServers: { shared: { command: 'x' } } });
  write(p2, '.mcp.json', { mcpServers: { shared: { command: 'y' } } });

  const now = Date.parse('2026-12-28T12:00:00.000Z');
  const g1 = harnessMap({ home, now });
  const g2 = harnessMap({ home, now });
  ok('C6: identical ids and order across two runs', JSON.stringify(g1) === JSON.stringify(g2));

  const hooks = g1.nodes.filter((n) => n.kind === 'hook');
  ok('C6: two identical hooks on one event get distinct ids', hooks.length === 2 && hooks[0].id !== hooks[1].id);
  const mcps = g1.nodes.filter((n) => n.kind === 'mcp-server' && n.label === 'shared');
  ok('C6: two projects with same MCP server name get distinct ids', mcps.length === 2 && mcps[0].id !== mcps[1].id);
  const alphas = g1.nodes.filter((n) => n.kind === 'skill' && n.label.startsWith('alpha'));
  ok('C6: symlinked skill gets distinct id and same-as edge',
    alphas.length === 2 && alphas[0].id !== alphas[1].id
    && g1.edges.some((e) => e.kind === 'same-as' && ((e.from === alphas[0].id && e.to === alphas[1].id) || (e.from === alphas[1].id && e.to === alphas[0].id))));

  // Add unrelated skill and project: all existing ids remain unchanged.
  write(home, '.claude/skills/unrelated/SKILL.md', '---\nname: unrelated\n---\n');
  const p3 = path.join(codeDir, 'p3');
  fs.mkdirSync(path.join(p3, '.git'), { recursive: true });
  write(p3, 'CLAUDE.md', '# P3\n');

  const g3 = harnessMap({ home, now });
  const g3Ids = new Set(g3.nodes.map((n) => n.id));
  const missingOld = g1.nodes.map((n) => n.id).filter((id) => !g3Ids.has(id));
  ok('C6: adding unrelated skill & project leaves every existing id unchanged', missingOld.length === 0, missingOld.join(', '));
}

assertRealHomesUnchanged(realBefore, ok);
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
