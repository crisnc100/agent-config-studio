/**
 * Read-only local discovery backend for the Harness map (v1 graph contract).
 * Never writes, never spawns processes, never calls models, never reads credentials.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  HOME, isCredential, isDenied, readUserText, resolveSafe,
} from './paths.js';
import { derive } from './roots.js';
import { HARNESSES, loadHarnesses } from './harnesses.js';
import { repoOf } from './gitmeta.js';
import { buildRegistry } from './registry.js';
import { loadRegistry } from './models.js';
import { loadRoles } from './roles.js';
import { rolesView } from './roles-panel.js';
import { loadCatalog } from './packs.js';
import { readState } from './packs-files.js';
import { BUILTIN_ENV_ORDER, CONTRACT_VERSION } from './harness-map-contract.js';

export const MAX_FILE_BYTES = 256 * 1024;
export const MAX_CLAUDE_JSON_BYTES = 32 * 1024 * 1024;
export const DEFAULT_MAX_NODES = 4000;
export const DEFAULT_MAX_WALK_MS = 3000;

const BUILTIN_LABELS = Object.freeze({
  claude: 'Claude Code',
  codex: 'Codex',
  cursor: 'Cursor',
  agy: 'Antigravity',
  grok: 'Grok',
  t3: 'T3 Code',
});

const SKIP_DIRS = new Set([
  'node_modules', '.git', 'dist', 'build', '.next', 'venv', '.venv',
  '__pycache__', 'worktrees', 'target', 'coverage', 'out', 'tmp',
  'Pods', 'DerivedData', '.cache', 'vendor', 'reviews',
]);

const PROJECT_SCAN_DEPTH = 6;
const PROJECT_LIMIT = 500;
const CUSTOM_KEY_RE = /^[^\s:]+$/;
const LITERAL_ROLE_RE = /^[a-z][a-z0-9-]*$/;

const asciiCompare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const sha256Full = (s) => crypto.createHash('sha256').update(s).digest('hex');
const sha16 = (s) => sha256Full(s).slice(0, 16);

function cap(str, max) {
  if (typeof str !== 'string') return '';
  if (str.length <= max) return str;
  return str.slice(0, max - 1) + '…';
}

function realOr(p) {
  try { return fs.realpathSync.native(p); } catch { return null; }
}

function reasonForError(e) {
  if (!e) return 'Could not be read';
  if (e.code === 'EACCES' || e.code === 'EPERM') return 'Permission denied';
  if (e.code === 'ELOOP') return 'Too many symbolic links';
  if (e.code === 'EISDIR') return 'Expected a file, found a folder';
  if (e.code === 'ENOTDIR') return 'Expected a folder, found a file';
  return cap(e.message || 'Could not be read', 200);
}

function statStatus(abs) {
  try {
    return { ok: true, stat: fs.statSync(abs) };
  } catch (e) {
    if (e.code === 'ENOENT' || e.code === 'ENOTDIR') return { ok: false, kind: 'missing', code: e.code };
    return { ok: false, kind: 'unreadable', code: e.code, reason: reasonForError(e) };
  }
}

function listDirStatus(dir) {
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true })
      .sort((a, b) => asciiCompare(a.name, b.name));
    return { ok: true, entries };
  } catch (e) {
    if (e.code === 'ENOENT' || e.code === 'ENOTDIR') return { ok: false, kind: 'missing', code: e.code };
    return { ok: false, kind: 'unreadable', code: e.code, reason: reasonForError(e) };
  }
}

function lstatExists(abs) {
  try { return fs.lstatSync(abs); } catch { return null; }
}

function isSymlink(abs) {
  try { return fs.lstatSync(abs).isSymbolicLink(); } catch { return false; }
}

function lineOfIndex(text, idx) {
  let line = 1;
  for (let i = 0; i < idx && i < text.length; i++) {
    if (text.charCodeAt(i) === 10) line++;
  }
  return line;
}

/**
 * Parse YAML frontmatter tolerantly (matching lib/skills.js & lib/registry.js).
 * Accepts block lists (`- item` at column 0 or indented), multi-line quoted scalars,
 * flow lists/maps, block scalars (`|`/`>`), and trailing `# comments`.
 * Marks `invalid` only on an unterminated `---` block or unclosed quote/bracket at block end.
 */
function stripInlineComment(s) {
  let quote = null;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quote) {
      if (ch === '\\' && quote === '"') { i++; continue; }
      if (ch === quote) quote = null;
    } else {
      if (ch === '"' || ch === "'") quote = ch;
      else if (ch === '#' && (i === 0 || /\s/.test(s[i - 1]))) return s.slice(0, i).trimEnd();
    }
  }
  return s;
}

function parseFrontmatterStrict(text) {
  if (!text.startsWith('---\n') && !text.startsWith('---\r\n')) {
    return { ok: true, data: {}, hasFrontmatter: false };
  }
  const rest = text.startsWith('---\r\n') ? text.slice(5) : text.slice(4);
  const closeMatch = rest.match(/(?:^|\r?\n)---(?:\r?\n|$)/);
  if (!closeMatch) {
    return { ok: false, reason: 'The frontmatter is not valid YAML' };
  }
  const block = rest.slice(0, closeMatch.index);

  // Check for unbalanced quotes or flow brackets across the whole block (skipping block scalars).
  let openQuote = null;
  let sqDepth = 0;
  let braceDepth = 0;
  let inBlockScalar = false;
  let blockIndent = 0;
  const data = {};
  let key = null;

  for (const rawLine of block.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    const indent = rawLine.length - rawLine.trimStart().length;

    if (inBlockScalar) {
      if (!trimmed || indent > blockIndent) {
        if (trimmed && key) data[key] = data[key] ? `${data[key]} ${trimmed}` : trimmed;
        continue;
      }
      inBlockScalar = false;
    }

    if (!openQuote && (!trimmed || trimmed.startsWith('#'))) continue;

    // Scan characters for quote and flow collection balance.
    const scanLine = openQuote ? rawLine : stripInlineComment(rawLine);
    for (let i = 0; i < scanLine.length; i++) {
      const ch = scanLine[i];
      if (openQuote) {
        if (ch === '\\' && openQuote === '"') { i++; continue; }
        if (ch === openQuote) openQuote = null;
      } else if (ch === '"' || ch === "'") {
        // Only treat `'` as a quote when it starts a scalar value (not an apostrophe in prose).
        if (ch === '"' || i === 0 || /[:[\s,{]/.test(scanLine[i - 1])) openQuote = ch;
      } else if (ch === '[') {
        sqDepth++;
      } else if (ch === ']') {
        if (sqDepth > 0) sqDepth--;
      } else if (ch === '{') {
        braceDepth++;
      } else if (ch === '}') {
        if (braceDepth > 0) braceDepth--;
      }
    }

    if (indent === 0 && !rawLine.startsWith('-')) {
      const m = scanLine.match(/^([A-Za-z0-9_.-]+):(?:\s+(.*)|\s*)$/);
      if (m) {
        key = m[1];
        const val = (m[2] ?? '').trim();
        if (val === '|' || val === '>' || val === '|-' || val === '>-') {
          data[key] = '';
          inBlockScalar = true;
          blockIndent = 0;
        } else {
          data[key] = val.replace(/^(['"])(.*)\1$/, '$2');
        }
        continue;
      }
    }
    if (key && trimmed && !trimmed.startsWith('-')) {
      const clean = stripInlineComment(trimmed).replace(/^['"]|['"]$/g, '');
      if (clean) data[key] = data[key] ? `${data[key]} ${clean}` : clean;
    }
  }

  if (openQuote || sqDepth !== 0 || braceDepth !== 0) {
    return { ok: false, reason: 'The frontmatter is not valid YAML' };
  }
  return { ok: true, data, hasFrontmatter: true };
}

function firstCommandWord(command) {
  if (typeof command !== 'string') return null;
  const s = command.trim();
  if (!s) return null;
  if (s[0] === '"' || s[0] === "'") {
    const end = s.indexOf(s[0], 1);
    return end > 1 ? s.slice(1, end) : null;
  }
  const m = s.match(/^(\S+)/);
  return m ? m[1] : null;
}

function normalizeTransport(cfg) {
  if (!cfg || typeof cfg !== 'object') return null;
  const t = typeof cfg.type === 'string' ? cfg.type.toLowerCase() : '';
  if (t === 'stdio' || t === 'http' || t === 'sse') return t;
  if (t === 'streamable-http' || t === 'streamablehttp') return 'http';
  if (cfg.command) return 'stdio';
  if (cfg.url) return 'http';
  return null;
}

function sortVersions(names) {
  return [...names].sort((a, b) => {
    const pa = a.split('.').map(Number), pb = b.split('.').map(Number);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const d = (pa[i] || 0) - (pb[i] || 0);
      if (d) return d;
    }
    return asciiCompare(a, b);
  });
}

function makeNodeId(kind, envId, absPath) {
  return `${kind}:${sha16(`${kind}\0${envId ?? ''}\0${absPath}`)}`;
}

function makeMcpId(envId, filePath, name) {
  return `mcp-server:${sha16(`${envId}\0${filePath}\0${name}`)}`;
}

function makeHookId(settingsPath, event, matcher, command, seenCounts) {
  const base = `hook:${sha16(`${settingsPath}\0${event}\0${matcher}\0${sha256Full(command)}`)}`;
  const n = (seenCounts.get(base) || 0) + 1;
  seenCounts.set(base, n);
  return n === 1 ? base : `${base}-${n}`;
}

function makeProjectId(absPath) {
  return `project:${sha16(`project\0${absPath}`)}`;
}

function makeRepoId(commonDir) {
  return `repo:${sha16(`repo\0${commonDir}`)}`;
}

/**
 * Strip fenced code blocks and inline code spans while preserving newlines so line numbers stay exact.
 */
function maskCode(text) {
  const lines = text.split('\n');
  let inFence = false;
  let fenceChar = '';
  const out = [];
  for (const line of lines) {
    const fence = line.match(/^\s*(`{3,}|~{3,})/);
    if (fence) {
      if (!inFence) { inFence = true; fenceChar = fence[1][0]; }
      else if (fence[1][0] === fenceChar) { inFence = false; fenceChar = ''; }
      out.push('');
      continue;
    }
    if (inFence) { out.push(''); continue; }
    out.push(line.replace(/`[^`\n]*`/g, (m) => ' '.repeat(m.length)));
  }
  return out.join('\n');
}

function stripFencesOnly(text) {
  const lines = text.split('\n');
  let inFence = false;
  let fenceChar = '';
  const out = [];
  for (const line of lines) {
    const fence = line.match(/^\s*(`{3,}|~{3,})/);
    if (fence) {
      if (!inFence) { inFence = true; fenceChar = fence[1][0]; }
      else if (fence[1][0] === fenceChar) { inFence = false; fenceChar = ''; }
      out.push('');
      continue;
    }
    out.push(inFence ? '' : line);
  }
  return out.join('\n');
}

/**
 * Single reader table driving both discovery and the `coverage` rows (A9).
 * Each entry with `run` executes during discovery; entries without `run` document
 * kinds that are intentionally not read or not yet supported.
 */
export const READER_TABLE = Object.freeze([
  {
    environment: 'claude', kind: 'instructions', level: 'read',
    note: 'CLAUDE.md in ~/.claude and in projects inside your folders',
    run: (ctx) => { readClaudeGlobalInstructions(ctx); },
  },
  {
    environment: 'claude', kind: 'skill', level: 'read',
    note: '~/.claude/skills, enabled plugin skills and project .claude/skills',
    run: (ctx) => { readClaudeSkills(ctx); },
  },
  {
    environment: 'claude', kind: 'subagent', level: 'read',
    note: '~/.claude/agents',
    run: (ctx) => { readClaudeSubagents(ctx); },
  },
  {
    environment: 'claude', kind: 'command', level: 'read',
    note: '~/.claude/commands',
    run: (ctx) => { readClaudeCommands(ctx); },
  },
  {
    environment: 'claude', kind: 'hook', level: 'read',
    note: 'hooks in settings.json and files in ~/.claude/hooks',
    run: (ctx) => { readClaudeHooks(ctx); },
  },
  {
    environment: 'claude', kind: 'mcp-server', level: 'read',
    note: 'names and transport from ~/.claude.json and project .mcp.json',
    run: (ctx) => { readClaudeGlobalMcp(ctx); },
  },
  {
    environment: 'claude', kind: 'settings', level: 'read',
    note: 'settings.json, settings.local.json and config files in ~/.claude',
    run: (ctx) => { readClaudeSettings(ctx); },
  },
  {
    environment: 'codex', kind: 'instructions', level: 'read',
    note: 'AGENTS.md in ~/.codex and in projects',
    run: (ctx) => { readCodexGlobalInstructions(ctx); },
  },
  {
    environment: 'codex', kind: 'skill', level: 'read',
    note: '~/.codex/skills and ~/.agents/skills',
    run: (ctx) => { readCodexSkills(ctx); },
  },
  {
    environment: 'codex', kind: 'subagent', level: 'not-read',
    note: 'ACS has no reader for Codex subagents yet',
  },
  {
    environment: 'codex', kind: 'mcp-server', level: 'partial',
    note: 'server names from config.toml only',
    run: (ctx) => { readCodexMcp(ctx); },
  },
  {
    environment: 'codex', kind: 'rule', level: 'read',
    note: 'rules files in ~/.codex/rules',
    run: (ctx) => { readCodexRules(ctx); },
  },
  {
    environment: 'codex', kind: 'settings', level: 'read',
    note: '~/.codex/config.toml',
    run: (ctx) => { readCodexSettings(ctx); },
  },
  {
    environment: 'cursor', kind: 'rule', level: 'read',
    note: '.cursor/rules in projects',
  },
  {
    environment: 'cursor', kind: 'hook', level: 'read',
    note: 'hooks in ~/.cursor/hooks.json',
    run: (ctx) => { readCursorHooks(ctx); },
  },
  {
    environment: 'cursor', kind: 'settings', level: 'read',
    note: '~/.cursor/hooks.json and ~/.cursor/cli-config.json',
    run: (ctx) => { readCursorSettings(ctx); },
  },
  {
    environment: 'cursor', kind: 'mcp-server', level: 'not-read',
    note: 'Not read: it may hold credentials',
    run: (ctx) => { checkDeniedMcpConfig(ctx, 'cursor', path.join(ctx.homes.cursor, 'mcp.json'), 'Cursor MCP config'); },
  },
  {
    environment: 'agy', kind: 'instructions', level: 'read',
    note: '~/.gemini/GEMINI.md and AGENTS.md',
    run: (ctx) => { readAgyGlobalInstructions(ctx); },
  },
  {
    environment: 'agy', kind: 'settings', level: 'read',
    note: '~/.gemini/config/mcp_config.json (presence only)',
  },
  {
    environment: 'agy', kind: 'mcp-server', level: 'not-read',
    note: 'Not read: it may hold credentials',
    run: (ctx) => { checkDeniedMcpConfig(ctx, 'agy', path.join(ctx.homes.agy, 'config', 'mcp_config.json'), 'Antigravity MCP config'); },
  },
  {
    environment: 'grok', kind: 'instructions', level: 'read',
    note: '~/.grok/AGENTS.md',
    run: (ctx) => { readGrokGlobalInstructions(ctx); },
  },
  {
    environment: 't3', kind: 'instructions', level: 'not-read',
    note: 'ACS has no reader for T3 Code settings; the agents it runs appear under their own harness',
  },
]);

/* ── context helpers ────────────────────────────────────────────────── */

function createContext({ home, env, now, maxNodes, maxWalkMs, maxClaudeJsonBytes = MAX_CLAUDE_JSON_BYTES }) {
  const realHomePath = realOr(home) || path.resolve(home);
  const typedHome = path.resolve(home);
  const roots = derive({ home });

  const displayPath = (abs) => {
    if (abs === typedHome || abs.startsWith(typedHome + path.sep)) return '~' + abs.slice(typedHome.length);
    if (realHomePath !== typedHome && (abs === realHomePath || abs.startsWith(realHomePath + path.sep))) {
      return '~' + abs.slice(realHomePath.length);
    }
    return abs;
  };

  const homes = {
    claude: path.join(home, '.claude'),
    codex: env.CODEX_HOME ? path.resolve(env.CODEX_HOME) : path.join(home, '.codex'),
    cursor: path.join(home, '.cursor'),
    agy: path.join(home, '.gemini'),
    grok: env.GROK_HOME ? path.resolve(env.GROK_HOME) : path.join(home, '.grok'),
    agents: path.join(home, '.agents'),
    studio: path.join(home, '.agent-config-studio'),
  };

  // Allowed skill roots (global skills dirs + allRoots including read roots).
  const skillRootsList = [
    ...[homes.claude, homes.codex, homes.agents].map((d) => realOr(path.join(d, 'skills')) || path.join(d, 'skills')),
    ...roots.allRoots,
  ];

  // Collect registry file paths so `open: { view: 'file', path }` is only emitted for files the registry lists (C8).
  const registryFiles = new Set();
  try {
    const reg = buildRegistry();
    for (const g of reg.groups || []) {
      for (const e of g.entries || []) {
        for (const f of e.files || []) {
          if (f.path) {
            registryFiles.add(f.path);
            const r = realOr(f.path);
            if (r) registryFiles.add(r);
          }
        }
      }
    }
  } catch { /* empty set if registry cannot build */ }

  // Lexical safe roots include both real paths and typed spellings of valid homes/edit roots
  // so symlinked homes (e.g. ~/.claude -> ~/dotfiles/claude) pass the pre-stat lexical check
  // before resolveSafe enforces real containment (A-f11).
  const safeSet = new Set(roots.safeRoots);
  const lexicalSafeRoots = [...new Set([
    ...roots.safeRoots,
    ...[homes.claude, homes.codex, homes.cursor, homes.agy, homes.grok, homes.agents, path.join(home, '.config', 'worktree')]
      .filter((d) => {
        const r = realOr(d);
        return r ? safeSet.has(r) : safeSet.has(path.resolve(d));
      }),
    ...roots.active.filter((r) => r.access === 'edit').map((r) => r.path),
  ])];

  const ctx = {
    home,
    typedHome,
    realHomePath,
    env,
    now,
    homes,
    roots,
    safeRoots: roots.safeRoots,
    lexicalSafeRoots,
    editRoots: roots.editRoots,
    allRoots: roots.allRoots,
    skillRoots: skillRootsList,
    registryFiles,
    displayPath,
    maxNodes,
    maxClaudeJsonBytes,
    walkDeadline: Date.now() + maxWalkMs,
    partial: false,
    warnings: [],
    warningSet: new Set(),
    environments: [],
    envMap: new Map(),
    projects: [],
    projectMap: new Map(),
    nodes: new Map(),
    edges: new Map(),
    // Track loaded file bodies for reference scanning (never returned).
    nodeTexts: new Map(),
    // Track path -> nodeId(s) for pack installs, symlinks, and import dedup.
    pathToNodes: new Map(),
    // Track hook script paths already referenced from settings files.
    wiredHookScripts: new Set(),
    // Track Claude settings read state once.
    claudeSettingsRead: false,
    claudeSettingsDoc: null,
    // Track Codex config.toml text read once.
    codexConfigText: null,
    // Custom CLIs (valid + absent).
    customClis: [],
    // Track roles info for reference resolution.
    rolesLoaded: null,
    rolesViewData: null,
    modelsRegistry: null,
    hasUserRoles: false,
  };

  ctx.addWarning = (msg) => {
    const capped = cap(msg, 200);
    if (!ctx.warningSet.has(capped)) {
      ctx.warningSet.add(capped);
      ctx.warnings.push(capped);
    }
  };

  ctx.checkCap = (where) => {
    if (ctx.nodes.size >= ctx.maxNodes) {
      ctx.partial = true;
      ctx.addWarning(`Stopped at the ${ctx.maxNodes}-node cap; some items are not shown`);
      return false;
    }
    if (Date.now() > ctx.walkDeadline) {
      ctx.partial = true;
      ctx.addWarning(where ? `Stopped walking ${where} after 3 s; some project items are not shown` : 'Stopped after 3 s walk budget; some items are not shown');
      return false;
    }
    return true;
  };

  ctx.isInsideSafeRoots = (abs) => {
    try { resolveSafe(abs, ctx.safeRoots); return true; } catch { return false; }
  };

  ctx.safeSourcePath = (abs, allowedRoots = ctx.safeRoots) => {
    try {
      resolveSafe(abs, allowedRoots);
      return abs;
    } catch {
      return null;
    }
  };

  ctx.openForFile = (abs, fallback = null) => {
    if (!abs) return fallback;
    const real = realOr(abs) || abs;
    if (ctx.registryFiles.has(abs)) return { view: 'file', path: abs };
    if (ctx.registryFiles.has(real)) return { view: 'file', path: real };
    return fallback;
  };

  ctx.readContainedText = (abs, allowedRoots = ctx.safeRoots) => {
    if (isDenied(abs) || isCredential(abs)) {
      return { status: 'not-read', reason: 'Not read: it may hold credentials', text: null };
    }
    try {
      resolveSafe(abs, allowedRoots);
    } catch (e) {
      if (e.message === 'path is protected') {
        return { status: 'not-read', reason: 'Not read: it may hold credentials', text: null };
      }
      if (e.message?.startsWith('path outside allowed roots')) {
        return { status: 'not-read', reason: 'Outside allowed roots', text: null };
      }
      return { status: 'unreadable', reason: cap(e.message || 'Could not be read', 200), text: null };
    }
    try {
      const text = readUserText(abs, { maxBytes: MAX_FILE_BYTES });
      return { status: 'ok', reason: null, text };
    } catch (e) {
      if (e.code === 'ENOENT') return { status: 'missing', reason: 'File does not exist', text: null };
      if (e.status === 413) return { status: 'not-read', reason: 'Over the 256 KiB size cap', text: null };
      if (e.status === 403 && e.message === 'path is protected') {
        return { status: 'not-read', reason: 'Not read: it may hold credentials', text: null };
      }
      if (e.status === 400) return { status: 'unreadable', reason: 'Not a regular file', text: null };
      return { status: 'unreadable', reason: reasonForError(e), text: null };
    }
  };

  ctx.addNode = (node, { absPath = null, text = null, ignoreWalkCap = false } = {}) => {
    if (ctx.nodes.has(node.id)) return ctx.nodes.get(node.id);
    if (ignoreWalkCap) {
      if (ctx.nodes.size >= ctx.maxNodes) {
        ctx.partial = true;
        ctx.addWarning(`Stopped at the ${ctx.maxNodes}-node cap; some items are not shown`);
        return null;
      }
    } else if (!ctx.checkCap()) {
      return null;
    }
    const clean = {
      id: node.id,
      kind: node.kind,
      label: cap(node.label, 120),
      sublabel: cap(node.sublabel ?? '', 120),
      environment: node.environment ?? null,
      scope: node.scope,
      projectId: node.projectId ?? null,
      status: node.status,
      reason: node.status === 'ok' ? null : cap(node.reason || 'Unavailable', 200),
      source: {
        display: node.source?.display ?? null,
        path: node.source?.path ?? null,
        line: node.source?.line ?? null,
      },
      open: node.open ?? null,
      facts: node.facts ?? {},
      unresolved: node.unresolved ?? [],
    };
    ctx.nodes.set(clean.id, clean);
    if (absPath) {
      const registerPath = (p) => {
        if (!ctx.pathToNodes.has(p)) ctx.pathToNodes.set(p, []);
        ctx.pathToNodes.get(p).push(clean.id);
      };
      registerPath(absPath);
      const r = realOr(absPath);
      if (r && r !== absPath) registerPath(r);
    }
    if (typeof text === 'string') {
      ctx.nodeTexts.set(clean.id, { text, absPath, display: clean.source.display });
    }
    return clean;
  };

  ctx.addEdge = ({ from, to, kind, certainty, evidence }) => {
    if (!ctx.nodes.has(from) || !ctx.nodes.has(to)) return null;
    const id = `${kind}:${from}>${to}`;
    if (ctx.edges.has(id)) return ctx.edges.get(id);
    const edge = {
      id,
      from,
      to,
      kind,
      certainty,
      evidence: {
        display: evidence.display,
        line: evidence.line ?? null,
        note: cap(evidence.note, 200),
      },
    };
    ctx.edges.set(id, edge);
    return edge;
  };

  ctx.isEnvPresent = (envId) => ctx.envMap.get(envId)?.status === 'present';

  return ctx;
}

/* ── environments ───────────────────────────────────────────────────── */

function discoverEnvironments(ctx) {
  for (const id of BUILTIN_ENV_ORDER) {
    const label = BUILTIN_LABELS[id];
    if (id === 't3') {
      const envObj = {
        id: 't3',
        label,
        status: 'not-read',
        reason: 'ACS has no reader for T3 Code; the agents it runs appear under their own harness',
        custom: false,
        nodeId: null,
      };
      ctx.environments.push(envObj);
      ctx.envMap.set(id, envObj);
      continue;
    }
    const dir = ctx.homes[id];
    const st = statStatus(dir);
    let status = 'absent';
    let reason = null;
    let nodeId = null;
    if (st.ok && st.stat.isDirectory()) {
      status = 'present';
      nodeId = `env:${id}`;
    } else if (!st.ok && st.kind === 'unreadable') {
      status = 'unreadable';
      reason = st.reason;
      nodeId = `env:${id}`;
    }
    const envObj = { id, label, status, reason, custom: false, nodeId: null };
    ctx.environments.push(envObj);
    ctx.envMap.set(id, envObj);
    if (nodeId) {
      const added = ctx.addNode({
        id: nodeId,
        kind: 'environment',
        label,
        sublabel: 'Harness',
        environment: id,
        scope: 'global',
        projectId: null,
        status: status === 'present' ? 'ok' : 'unreadable',
        reason,
        source: { display: null, path: null, line: null },
        open: null,
        facts: { harnessLabel: label },
      }, { ignoreWalkCap: true });
      if (added) envObj.nodeId = added.id;
    }
  }

  // Custom CLIs from harnesses.json — include absent ones whose home folder is gone.
  let loaded = { raw: [], entries: [], warnings: [] };
  try { loaded = loadHarnesses(); } catch (e) { ctx.addWarning(`harnesses.json could not be read: ${e.message}`); }
  if (loaded.error) ctx.addWarning(loaded.error);
  for (const w of loaded.warnings || []) {
    // Only warn for non-absent issues or report all harness registry warnings visibly (A-f17).
    if (!/The home must be an existing folder\./.test(w)) ctx.addWarning(w);
  }
  const seenCustom = new Set();
  const customList = [];
  for (const e of loaded.entries || []) {
    const id = `custom:${e.key}`;
    if (seenCustom.has(id)) continue;
    seenCustom.add(id);
    customList.push({ id, key: e.key, label: e.label, home: e.home, file: e.file, valid: true });
  }
  for (const raw of loaded.raw || []) {
    if (!raw || typeof raw !== 'object') continue;
    const { key, label, home: cHome, file } = raw;
    if (typeof key !== 'string' || !CUSTOM_KEY_RE.test(key) || Object.hasOwn(HARNESSES, key)) continue;
    if (typeof label !== 'string' || !label.trim() || typeof cHome !== 'string' || !path.isAbsolute(cHome)) continue;
    if (typeof file !== 'string' || !file.trim()) continue;
    const id = `custom:${key}`;
    if (seenCustom.has(id)) continue;
    seenCustom.add(id);
    customList.push({ id, key, label: label.trim(), home: cHome, file: file.trim(), valid: false });
  }
  customList.sort((a, b) => asciiCompare(a.id, b.id));
  ctx.customClis = customList;

  for (const c of customList) {
    const st = statStatus(c.home);
    let status = 'absent';
    let reason = null;
    let nodeId = null;
    if (st.ok && st.stat.isDirectory()) {
      status = 'present';
      nodeId = `env:${c.id}`;
    } else if (!st.ok && st.kind === 'unreadable') {
      status = 'unreadable';
      reason = st.reason;
      nodeId = `env:${c.id}`;
    }
    const envObj = { id: c.id, label: c.label, status, reason, custom: true, nodeId: null };
    ctx.environments.push(envObj);
    ctx.envMap.set(c.id, envObj);
    if (nodeId) {
      const added = ctx.addNode({
        id: nodeId,
        kind: 'environment',
        label: c.label,
        sublabel: 'Custom CLI',
        environment: c.id,
        scope: 'global',
        projectId: null,
        status: status === 'present' ? 'ok' : 'unreadable',
        reason,
        source: { display: ctx.displayPath(c.home), path: null, line: null },
        open: null,
        facts: { harnessLabel: c.label },
      }, { ignoreWalkCap: true });
      if (added) envObj.nodeId = added.id;
    }
  }
}

/* ── instructions ───────────────────────────────────────────────────── */

function readInstructionFile(ctx, {
  abs, envId, scope, projectId = null, expected = false, sublabel = 'Instructions',
  missingReason = null, loadNote = null, allowedRoots = ctx.safeRoots,
}) {
  const display = ctx.displayPath(abs);
  const st = statStatus(abs);
  const id = makeNodeId('instructions', envId, abs);

  if (!st.ok && st.kind === 'missing') {
    if (!expected) return null;
    const node = ctx.addNode({
      id,
      kind: 'instructions',
      label: path.basename(abs),
      sublabel,
      environment: envId,
      scope,
      projectId,
      status: 'missing',
      reason: missingReason || `${BUILTIN_LABELS[envId] || envId} looks for this file; it does not exist`,
      source: { display, path: ctx.safeSourcePath(abs, allowedRoots), line: null },
      open: null,
      facts: {},
    }, { absPath: abs });
    if (node && envId && ctx.nodes.has(`env:${envId}`)) {
      ctx.addEdge({
        from: `env:${envId}`,
        to: node.id,
        kind: 'loads',
        certainty: scope === 'project' ? 'conditional' : 'explicit',
        evidence: { display, line: null, note: loadNote || `${BUILTIN_LABELS[envId] || envId} reads this file when it exists` },
      });
    }
    return node;
  }

  const read = ctx.readContainedText(abs, allowedRoots);
  const srcPath = read.status === 'not-read' ? null : ctx.safeSourcePath(abs, allowedRoots);
  const open = read.status === 'ok' ? ctx.openForFile(abs) : null;
  const node = ctx.addNode({
    id,
    kind: 'instructions',
    label: path.basename(abs),
    sublabel,
    environment: envId,
    scope,
    projectId,
    status: read.status,
    reason: read.reason,
    source: { display, path: srcPath, line: null },
    open,
    facts: {},
  }, { absPath: abs, text: read.text });

  if (node && envId && ctx.nodes.has(`env:${envId}`)) {
    ctx.addEdge({
      from: `env:${envId}`,
      to: node.id,
      kind: 'loads',
      certainty: scope === 'project' ? 'conditional' : 'explicit',
      evidence: { display, line: null, note: loadNote || `${BUILTIN_LABELS[envId] || envId} reads this file into every session` },
    });
  }
  return node;
}

function readClaudeGlobalInstructions(ctx) {
  if (!ctx.isEnvPresent('claude')) return;
  readInstructionFile(ctx, {
    abs: path.join(ctx.homes.claude, 'CLAUDE.md'),
    envId: 'claude',
    scope: 'global',
    expected: true,
    missingReason: 'Claude Code looks for this file; it does not exist',
    loadNote: 'Claude Code reads this file into every session',
  });
}

function readCodexGlobalInstructions(ctx) {
  if (!ctx.isEnvPresent('codex')) return;
  readInstructionFile(ctx, {
    abs: path.join(ctx.homes.codex, 'AGENTS.md'),
    envId: 'codex',
    scope: 'global',
    expected: true,
    missingReason: 'Codex looks for this file; it does not exist',
    loadNote: 'Codex reads this file into every session',
  });
}

function readAgyGlobalInstructions(ctx) {
  if (!ctx.isEnvPresent('agy')) return;
  readInstructionFile(ctx, {
    abs: path.join(ctx.homes.agy, 'GEMINI.md'),
    envId: 'agy',
    scope: 'global',
    expected: true,
    missingReason: 'Antigravity looks for this file; it does not exist',
    loadNote: 'Antigravity reads this file when it exists',
  });
  // AGENTS.md is optional for Antigravity: only emit if it exists.
  const agyAgents = path.join(ctx.homes.agy, 'AGENTS.md');
  if (lstatExists(agyAgents)) {
    readInstructionFile(ctx, {
      abs: agyAgents,
      envId: 'agy',
      scope: 'global',
      expected: false,
      loadNote: 'Antigravity reads this file into every session',
    });
  }
}

function readGrokGlobalInstructions(ctx) {
  if (!ctx.isEnvPresent('grok')) return;
  readInstructionFile(ctx, {
    abs: path.join(ctx.homes.grok, 'AGENTS.md'),
    envId: 'grok',
    scope: 'global',
    expected: true,
    missingReason: 'Grok looks for this file; it does not exist',
    loadNote: 'Grok reads this file into every session',
  });
}

function readCustomCliInstructions(ctx) {
  for (const c of ctx.customClis) {
    if (!ctx.isEnvPresent(c.id)) continue;
    const abs = path.join(c.home, c.file);
    // Allow reading inside c.home if c.home is in safeRoots, else pass [c.home, ...ctx.safeRoots] for stat/display?
    // Contract: "source.path: absolute, and only when the path is inside the allowed roots".
    readInstructionFile(ctx, {
      abs,
      envId: c.id,
      scope: 'global',
      expected: true,
      missingReason: `${c.label} is set to read this file; it does not exist`,
      loadNote: `${c.label} is set to read this file`,
      allowedRoots: ctx.safeRoots,
    });
  }
}

/* ── skills ─────────────────────────────────────────────────────────── */

function readSkillDir(ctx, { dir, envId, scope, projectId = null, sublabel = 'Custom skill', offerNote = 'Loaded when it applies', allowedRoots = ctx.skillRoots }) {
  const skillFile = path.join(dir, 'SKILL.md');
  const name = path.basename(dir);
  const display = ctx.displayPath(skillFile);
  const st = statStatus(skillFile);
  if (!st.ok && st.kind === 'missing') return null;

  const read = ctx.readContainedText(skillFile, allowedRoots);
  let status = read.status;
  let reason = read.reason;
  const facts = {};
  if (status === 'ok' && read.text !== null) {
    const fm = parseFrontmatterStrict(read.text);
    if (!fm.ok) {
      status = 'invalid';
      reason = fm.reason;
    } else if (fm.data.description) {
      facts.description = cap(fm.data.description, 200);
    }
  }

  const srcPath = status === 'not-read' ? null : ctx.safeSourcePath(skillFile, allowedRoots);
  const open = (status === 'ok' || status === 'invalid')
    ? ctx.openForFile(skillFile, { view: 'tools', tab: 'skills' })
    : null;
  const id = makeNodeId('skill', envId, skillFile);
  const node = ctx.addNode({
    id,
    kind: 'skill',
    label: name,
    sublabel,
    environment: envId,
    scope,
    projectId,
    status,
    reason,
    source: { display, path: srcPath, line: null },
    open,
    facts,
  }, { absPath: skillFile, text: status === 'ok' ? read.text : null });

  if (node && envId && ctx.nodes.has(`env:${envId}`)) {
    ctx.addEdge({
      from: `env:${envId}`,
      to: node.id,
      kind: 'offers',
      certainty: 'conditional',
      evidence: { display, line: null, note: offerNote },
    });
  }
  return node;
}

function scanSkillsFolder(ctx, { dir, envId, scope, projectId = null, sublabel = 'Custom skill', offerNote = 'Loaded when it applies', allowedRoots = ctx.skillRoots }) {
  const listing = listDirStatus(dir);
  if (!listing.ok) {
    if (listing.kind === 'unreadable') {
      const display = ctx.displayPath(dir);
      const id = makeNodeId('skill', envId, dir);
      const node = ctx.addNode({
        id,
        kind: 'skill',
        label: display,
        sublabel: 'Folder',
        environment: envId,
        scope,
        projectId,
        status: 'unreadable',
        reason: listing.reason,
        source: { display, path: ctx.safeSourcePath(dir, allowedRoots), line: null },
        open: null,
        facts: {},
      });
      if (node && envId && ctx.nodes.has(`env:${envId}`)) {
        ctx.addEdge({
          from: `env:${envId}`,
          to: node.id,
          kind: 'offers',
          certainty: 'conditional',
          evidence: { display, line: null, note: 'Skills folder could not be listed' },
        });
      }
    }
    return;
  }
  for (const e of listing.entries) {
    if (e.name.startsWith('.')) continue;
    const sub = path.join(dir, e.name);
    const st = statStatus(sub);
    if (st.ok && st.stat.isDirectory()) {
      readSkillDir(ctx, { dir: sub, envId, scope, projectId, sublabel, offerNote, allowedRoots });
    } else if (!st.ok && st.kind === 'unreadable') {
      const display = ctx.displayPath(sub);
      const id = makeNodeId('skill', envId, sub);
      const node = ctx.addNode({
        id,
        kind: 'skill',
        label: e.name,
        sublabel,
        environment: envId,
        scope,
        projectId,
        status: 'unreadable',
        reason: st.reason,
        source: { display, path: ctx.safeSourcePath(sub, allowedRoots), line: null },
        open: null,
        facts: {},
      });
      if (node && envId && ctx.nodes.has(`env:${envId}`)) {
        ctx.addEdge({
          from: `env:${envId}`,
          to: node.id,
          kind: 'offers',
          certainty: 'conditional',
          evidence: { display, line: null, note: offerNote },
        });
      }
    }
  }
}

function readClaudePluginSkills(ctx) {
  readClaudeSettings(ctx);
  const settings = ctx.claudeSettingsDoc;
  if (!settings || typeof settings !== 'object') return;
  const enabled = settings.enabledPlugins;
  if (!enabled || typeof enabled !== 'object') return;
  for (const key of Object.keys(enabled).sort(asciiCompare)) {
    if (!enabled[key]) continue;
    const [plugin, marketplace] = key.split('@');
    if (!plugin || !marketplace) continue;
    const base = path.join(ctx.homes.claude, 'plugins', 'cache', marketplace, plugin);
    const listing = listDirStatus(base);
    if (!listing.ok) continue;

    // Support both `<marketplace>/<plugin>/<version>/(skills|.claude/skills)` and flat `<marketplace>/<plugin>/skills`.
    const candidateSkillParents = [];
    const directSkills = path.join(base, 'skills');
    if (statStatus(directSkills).ok) {
      candidateSkillParents.push(directSkills);
    }
    const versionDirs = listing.entries
      .filter((e) => !e.name.startsWith('.') && e.name !== 'skills' && statStatus(path.join(base, e.name)).stat?.isDirectory())
      .map((e) => e.name);
    if (versionDirs.length) {
      const latest = sortVersions(versionDirs)[versionDirs.length - 1];
      for (const rel of ['skills', path.join('.claude', 'skills')]) {
        const d = path.join(base, latest, rel);
        if (statStatus(d).ok) candidateSkillParents.push(d);
      }
    }
    for (const parent of candidateSkillParents) {
      scanSkillsFolder(ctx, {
        dir: parent,
        envId: 'claude',
        scope: 'plugin',
        sublabel: 'Plugin skill',
        offerNote: `From the enabled ${plugin} plugin (${marketplace})`,
        allowedRoots: ctx.safeRoots,
      });
    }
  }
}

function readClaudeSkills(ctx) {
  if (!ctx.isEnvPresent('claude')) return;
  scanSkillsFolder(ctx, {
    dir: path.join(ctx.homes.claude, 'skills'),
    envId: 'claude',
    scope: 'global',
    sublabel: 'Custom skill',
    offerNote: 'Loaded when it applies',
  });
  readClaudePluginSkills(ctx);
}

function readCodexSkills(ctx) {
  if (!ctx.isEnvPresent('codex')) return;
  scanSkillsFolder(ctx, {
    dir: path.join(ctx.homes.codex, 'skills'),
    envId: 'codex',
    scope: 'global',
    sublabel: 'Custom skill',
    offerNote: 'Loaded when it applies',
  });
}

function readSharedAgentsSkills(ctx) {
  const dir = path.join(ctx.homes.agents, 'skills');
  const listing = listDirStatus(dir);
  if (!listing.ok) {
    if (listing.kind === 'unreadable') {
      const display = ctx.displayPath(dir);
      const id = makeNodeId('skill', null, dir);
      const node = ctx.addNode({
        id,
        kind: 'skill',
        label: display,
        sublabel: 'Folder',
        environment: null,
        scope: 'global',
        projectId: null,
        status: 'unreadable',
        reason: listing.reason,
        source: { display, path: ctx.safeSourcePath(dir, ctx.skillRoots), line: null },
        open: null,
        facts: {},
      });
      if (node && ctx.isEnvPresent('codex')) {
        ctx.addEdge({
          from: 'env:codex',
          to: node.id,
          kind: 'offers',
          certainty: 'conditional',
          evidence: { display, line: null, note: 'Codex reads ~/.agents/skills' },
        });
      }
    }
    return;
  }
  for (const e of listing.entries) {
    if (e.name.startsWith('.')) continue;
    const sub = path.join(dir, e.name);
    const st = statStatus(sub);
    if (!st.ok || !st.stat.isDirectory()) continue;
    const node = readSkillDir(ctx, {
      dir: sub,
      envId: null,
      scope: 'global',
      sublabel: 'Shared skill',
    });
    if (node && ctx.isEnvPresent('codex')) {
      ctx.addEdge({
        from: 'env:codex',
        to: node.id,
        kind: 'offers',
        certainty: 'conditional',
        evidence: { display: node.source.display, line: null, note: 'Codex reads ~/.agents/skills' },
      });
    }
  }
}

function linkSameSkills(ctx) {
  const skills = [...ctx.nodes.values()].filter((n) => n.kind === 'skill' && n.scope === 'global');
  const byReal = new Map();
  const byName = new Map();
  for (const s of skills) {
    const abs = s.source.path;
    if (abs) {
      const r = realOr(abs);
      if (r) {
        if (!byReal.has(r)) byReal.set(r, []);
        byReal.get(r).push(s);
      }
    }
    if (s.environment && s.status === 'ok') {
      if (!byName.has(s.label)) byName.set(s.label, []);
      byName.get(s.label).push(s);
    }
  }
  const linkGroup = (group, note) => {
    const sorted = [...group].sort((a, b) => asciiCompare(a.id, b.id));
    for (let i = 0; i < sorted.length; i++) {
      for (let j = i + 1; j < sorted.length; j++) {
        if (sorted[i].id === sorted[j].id) continue;
        ctx.addEdge({
          from: sorted[i].id,
          to: sorted[j].id,
          kind: 'same-as',
          certainty: 'explicit',
          evidence: {
            display: sorted[j].source.display || sorted[i].source.display || '~',
            line: null,
            note,
          },
        });
      }
    }
  };
  for (const group of byReal.values()) {
    if (group.length > 1) linkGroup(group, 'Symlink to the same skill');
  }
  for (const group of byName.values()) {
    const envs = new Set(group.map((g) => g.environment));
    if (envs.size > 1) linkGroup(group, 'The same skill installed for both harnesses');
  }
}

/* ── Claude subagents & commands ────────────────────────────────────── */

function readClaudeMarkdownDir(ctx, { dirName, kind, sublabel, edgeKind, edgeNote }) {
  if (!ctx.isEnvPresent('claude')) return;
  const dir = path.join(ctx.homes.claude, dirName);
  const listing = listDirStatus(dir);
  if (!listing.ok) {
    if (listing.kind === 'unreadable') {
      const display = ctx.displayPath(dir);
      const id = makeNodeId(kind, 'claude', dir);
      const node = ctx.addNode({
        id,
        kind,
        label: display,
        sublabel: 'Folder',
        environment: 'claude',
        scope: 'global',
        projectId: null,
        status: 'unreadable',
        reason: listing.reason,
        source: { display, path: ctx.safeSourcePath(dir), line: null },
        open: null,
        facts: {},
      });
      if (node) {
        ctx.addEdge({
          from: 'env:claude',
          to: node.id,
          kind: edgeKind,
          certainty: 'conditional',
          evidence: { display, line: null, note: edgeNote },
        });
      }
    }
    return;
  }
  for (const e of listing.entries) {
    if (e.name.startsWith('.') || !e.name.endsWith('.md')) continue;
    const abs = path.join(dir, e.name);
    const label = e.name.replace(/\.md$/, '');
    const display = ctx.displayPath(abs);
    const read = ctx.readContainedText(abs);
    let status = read.status;
    let reason = read.reason;
    const facts = {};
    if (status === 'ok' && read.text !== null) {
      const fm = parseFrontmatterStrict(read.text);
      if (!fm.ok) {
        status = 'invalid';
        reason = fm.reason;
      } else if (fm.data.description) {
        facts.description = cap(fm.data.description, 200);
      }
    }
    const srcPath = status === 'not-read' ? null : ctx.safeSourcePath(abs);
    const open = (status === 'ok' || status === 'invalid') ? ctx.openForFile(abs) : null;
    const id = makeNodeId(kind, 'claude', abs);
    const node = ctx.addNode({
      id,
      kind,
      label,
      sublabel,
      environment: 'claude',
      scope: 'global',
      projectId: null,
      status,
      reason,
      source: { display, path: srcPath, line: null },
      open,
      facts,
    }, { absPath: abs, text: status === 'ok' ? read.text : null });
    if (node) {
      ctx.addEdge({
        from: 'env:claude',
        to: node.id,
        kind: edgeKind,
        certainty: 'conditional',
        evidence: {
          display,
          line: null,
          note: kind === 'command' ? `Run as /${label}` : edgeNote,
        },
      });
    }
  }
}

function readClaudeSubagents(ctx) {
  readClaudeMarkdownDir(ctx, {
    dirName: 'agents',
    kind: 'subagent',
    sublabel: 'Subagent',
    edgeKind: 'delegates',
    edgeNote: 'The main session can hand work to it',
  });
}

function readClaudeCommands(ctx) {
  readClaudeMarkdownDir(ctx, {
    dirName: 'commands',
    kind: 'command',
    sublabel: 'Command',
    edgeKind: 'offers',
    edgeNote: 'Available as a slash command',
  });
}

/* ── hooks & settings ───────────────────────────────────────────────── */

function resolveHookScript(ctx, command, settingsPath) {
  const word = firstCommandWord(command);
  if (!word) return { script: null, missing: false };
  if (!word.startsWith('/') && !word.startsWith('~/') && !word.startsWith('./')) return { script: null, missing: false };
  const expanded = word.startsWith('~/')
    ? path.join(ctx.home, word.slice(2))
    : word.startsWith('./')
      ? path.resolve(path.dirname(settingsPath), word)
      : word;
  if (!path.isAbsolute(expanded)) return { script: null, missing: false };
  let real;
  try {
    real = resolveSafe(expanded, ctx.safeRoots);
  } catch {
    return { script: null, missing: false };
  }
  const st = statStatus(real);
  if (st.ok && st.stat.isFile()) {
    ctx.wiredHookScripts.add(expanded);
    ctx.wiredHookScripts.add(real);
    return { script: ctx.displayPath(expanded), missing: false };
  }
  return { script: null, missing: true, label: ctx.displayPath(expanded) };
}

function extractHooksFromSettings(ctx, { envId, settingsPath, text, doc, scope = 'global', projectId = null }) {
  if (!doc || typeof doc !== 'object' || !doc.hooks || typeof doc.hooks !== 'object') return;
  const display = ctx.displayPath(settingsPath);
  const srcPath = ctx.safeSourcePath(settingsPath);
  const open = ctx.openForFile(settingsPath);
  const seenCounts = new Map();

  for (const event of Object.keys(doc.hooks).sort(asciiCompare)) {
    const entries = doc.hooks[event];
    if (!Array.isArray(entries)) continue;
    const eventIdx = text.indexOf(`"${event}"`);
    const eventLine = eventIdx >= 0 ? lineOfIndex(text, eventIdx) : null;
    let groupSearchFrom = eventIdx >= 0 ? eventIdx : 0;

    for (const group of entries) {
      if (!group || typeof group !== 'object') continue;
      const matcher = typeof group.matcher === 'string' ? group.matcher : '';
      let groupIdx = groupSearchFrom;
      let groupLine = eventLine;
      if (matcher) {
        const mIdx = text.indexOf(JSON.stringify(matcher), groupSearchFrom);
        if (mIdx >= 0) {
          groupIdx = mIdx;
          groupLine = lineOfIndex(text, mIdx);
          groupSearchFrom = mIdx + 1;
        }
      }
      let hookSearchFrom = groupIdx;
      const innerHooks = Array.isArray(group.hooks) ? group.hooks : [group];
      for (const h of innerHooks) {
        if (!h || typeof h !== 'object') continue;
        const command = typeof h.command === 'string' ? h.command : '';
        if (!command) continue;

        let line = groupLine;
        const cmdNeedle = JSON.stringify(command);
        const cIdx = text.indexOf(cmdNeedle, hookSearchFrom);
        if (cIdx >= 0) {
          line = lineOfIndex(text, cIdx);
          hookSearchFrom = cIdx + cmdNeedle.length;
          if (hookSearchFrom > groupSearchFrom) groupSearchFrom = hookSearchFrom;
        }

        const scriptRes = resolveHookScript(ctx, command, settingsPath);
        const explicitLabel = h.label || h.name || h.description || group.label || group.name || group.description;
        const label = typeof explicitLabel === 'string' && explicitLabel.trim()
          ? explicitLabel.trim()
          : (scriptRes.script ? path.basename(scriptRes.script) : (matcher ? `${event} · ${matcher}` : event));

        const facts = { event };
        if (matcher) facts.matcher = cap(matcher, 120);
        if (scriptRes.script) facts.script = scriptRes.script;
        const unresolved = scriptRes.missing
          ? [{ label: cap(scriptRes.label, 120), kind: 'script', evidence: { display, line } }]
          : [];

        const id = makeHookId(settingsPath, event, matcher, command, seenCounts);
        const node = ctx.addNode({
          id,
          kind: 'hook',
          label,
          sublabel: `Hook · ${event}`,
          environment: envId,
          scope,
          projectId,
          status: 'ok',
          reason: null,
          source: { display, path: srcPath, line },
          open,
          facts,
          unresolved,
        });
        if (node && ctx.nodes.has(`env:${envId}`)) {
          ctx.addEdge({
            from: `env:${envId}`,
            to: node.id,
            kind: 'triggers',
            certainty: 'conditional',
            evidence: {
              display,
              line,
              note: matcher ? `Runs on ${event} for ${matcher}` : `Runs on ${event}`,
            },
          });
        }
      }
    }
  }
}

function readSettingsFile(ctx, { abs, envId, label = path.basename(abs), format = 'json', note }) {
  if (!lstatExists(abs)) return null;
  const display = ctx.displayPath(abs);
  const read = ctx.readContainedText(abs);
  let status = read.status;
  let reason = read.reason;
  let parsed = null;

  if (status === 'ok' && read.text !== null && format === 'json') {
    try { parsed = JSON.parse(read.text); }
    catch { status = 'invalid'; reason = 'Invalid JSON'; }
  }

  const srcPath = status === 'not-read' ? null : ctx.safeSourcePath(abs);
  const open = (status === 'ok' || status === 'invalid') ? ctx.openForFile(abs) : null;
  const id = makeNodeId('settings', envId, abs);
  const node = ctx.addNode({
    id,
    kind: 'settings',
    label,
    sublabel: 'Settings',
    environment: envId,
    scope: 'global',
    projectId: null,
    status,
    reason,
    source: { display, path: srcPath, line: null },
    open,
    facts: {},
  }, { absPath: abs });
  if (node && ctx.nodes.has(`env:${envId}`)) {
    ctx.addEdge({
      from: `env:${envId}`,
      to: node.id,
      kind: 'configures',
      certainty: 'explicit',
      evidence: { display, line: null, note },
    });
  }
  return { node, text: read.text, parsed, status };
}

function readClaudeSettings(ctx) {
  if (!ctx.isEnvPresent('claude') || ctx.claudeSettingsRead) return;
  ctx.claudeSettingsRead = true;
  const files = [
    'settings.json',
    'settings.local.json',
    'advisor-config.json',
    'investigate-config.json',
    'review-config.json',
  ];
  for (const f of files) {
    const abs = path.join(ctx.homes.claude, f);
    const res = readSettingsFile(ctx, {
      abs,
      envId: 'claude',
      format: 'json',
      note: 'Claude Code reads its settings',
    });
    if (f === 'settings.json' && res?.parsed) {
      ctx.claudeSettingsDoc = res.parsed;
      ctx.claudeSettingsText = res.text;
    }
    if (f === 'settings.local.json' && res?.parsed) {
      ctx.claudeLocalSettingsDoc = res.parsed;
      ctx.claudeLocalSettingsText = res.text;
    }
  }
}

function readClaudeHooks(ctx) {
  if (!ctx.isEnvPresent('claude')) return;
  readClaudeSettings(ctx);
  if (ctx.claudeSettingsDoc) {
    extractHooksFromSettings(ctx, {
      envId: 'claude',
      settingsPath: path.join(ctx.homes.claude, 'settings.json'),
      text: ctx.claudeSettingsText || '',
      doc: ctx.claudeSettingsDoc,
    });
  }
  if (ctx.claudeLocalSettingsDoc) {
    extractHooksFromSettings(ctx, {
      envId: 'claude',
      settingsPath: path.join(ctx.homes.claude, 'settings.local.json'),
      text: ctx.claudeLocalSettingsText || '',
      doc: ctx.claudeLocalSettingsDoc,
    });
  }

  const hooksDir = path.join(ctx.homes.claude, 'hooks');
  const listing = listDirStatus(hooksDir);
  if (!listing.ok) {
    if (listing.kind === 'unreadable') {
      const display = ctx.displayPath(hooksDir);
      const id = makeNodeId('hook', 'claude', hooksDir);
      const node = ctx.addNode({
        id,
        kind: 'hook',
        label: display,
        sublabel: 'Folder',
        environment: 'claude',
        scope: 'global',
        projectId: null,
        status: 'unreadable',
        reason: listing.reason,
        source: { display, path: ctx.safeSourcePath(hooksDir), line: null },
        open: null,
        facts: {},
      });
      if (node) {
        ctx.addEdge({
          from: 'env:claude',
          to: node.id,
          kind: 'triggers',
          certainty: 'conditional',
          evidence: { display, line: null, note: 'Hooks folder could not be listed' },
        });
      }
    }
    return;
  }
  for (const e of listing.entries) {
    if (e.name.startsWith('.')) continue;
    const abs = path.join(hooksDir, e.name);
    const real = realOr(abs);
    // Avoid duplicating a hook script already represented by a settings.json hook entry.
    if (ctx.wiredHookScripts.has(abs) || (real && ctx.wiredHookScripts.has(real))) continue;
    const st = statStatus(abs);
    if (st.ok && !st.stat.isFile()) continue;
    const display = ctx.displayPath(abs);
    const read = ctx.readContainedText(abs);
    const srcPath = read.status === 'not-read' ? null : ctx.safeSourcePath(abs);
    const open = read.status === 'ok' ? ctx.openForFile(abs) : null;
    const id = makeNodeId('hook', 'claude', abs);
    const node = ctx.addNode({
      id,
      kind: 'hook',
      label: e.name,
      sublabel: 'Hook script',
      environment: 'claude',
      scope: 'global',
      projectId: null,
      status: read.status,
      reason: read.reason,
      source: { display, path: srcPath, line: null },
      open,
      facts: { script: display },
    }, { absPath: abs });
    if (node) {
      ctx.addEdge({
        from: 'env:claude',
        to: node.id,
        kind: 'triggers',
        certainty: 'conditional',
        evidence: { display, line: null, note: 'Hook script in ~/.claude/hooks' },
      });
    }
  }
}

function readCodexSettings(ctx) {
  if (!ctx.isEnvPresent('codex')) return;
  const abs = path.join(ctx.homes.codex, 'config.toml');
  const res = readSettingsFile(ctx, {
    abs,
    envId: 'codex',
    format: 'toml',
    note: 'Codex reads its config',
  });
  if (res?.status === 'ok') ctx.codexConfigText = res.text;
}

function readCodexRules(ctx) {
  if (!ctx.isEnvPresent('codex')) return;
  const dir = path.join(ctx.homes.codex, 'rules');
  const listing = listDirStatus(dir);
  if (!listing.ok) {
    if (listing.kind === 'unreadable') {
      const display = ctx.displayPath(dir);
      const id = makeNodeId('rule', 'codex', dir);
      const node = ctx.addNode({
        id,
        kind: 'rule',
        label: display,
        sublabel: 'Folder',
        environment: 'codex',
        scope: 'global',
        projectId: null,
        status: 'unreadable',
        reason: listing.reason,
        source: { display, path: ctx.safeSourcePath(dir), line: null },
        open: null,
        facts: {},
      });
      if (node) {
        ctx.addEdge({
          from: 'env:codex',
          to: node.id,
          kind: 'configures',
          certainty: 'explicit',
          evidence: { display, line: null, note: 'Codex rules folder could not be listed' },
        });
      }
    }
    return;
  }
  for (const e of listing.entries) {
    if (e.name.startsWith('.')) continue;
    const abs = path.join(dir, e.name);
    const st = statStatus(abs);
    if (st.ok && !st.stat.isFile()) continue;
    const display = ctx.displayPath(abs);
    const read = ctx.readContainedText(abs);
    const srcPath = read.status === 'not-read' ? null : ctx.safeSourcePath(abs);
    const open = read.status === 'ok' ? ctx.openForFile(abs) : null;
    const id = makeNodeId('rule', 'codex', abs);
    const node = ctx.addNode({
      id,
      kind: 'rule',
      label: e.name,
      sublabel: 'Codex rule',
      environment: 'codex',
      scope: 'global',
      projectId: null,
      status: read.status,
      reason: read.reason,
      source: { display, path: srcPath, line: null },
      open,
      facts: {},
    }, { absPath: abs });
    if (node) {
      ctx.addEdge({
        from: 'env:codex',
        to: node.id,
        kind: 'configures',
        certainty: 'explicit',
        evidence: { display, line: null, note: 'Codex reads this rules file' },
      });
    }
  }
}

function readCursorSettings(ctx) {
  if (!ctx.isEnvPresent('cursor')) return;
  for (const f of ['hooks.json', 'cli-config.json']) {
    const abs = path.join(ctx.homes.cursor, f);
    const res = readSettingsFile(ctx, {
      abs,
      envId: 'cursor',
      format: 'json',
      note: 'Cursor reads its config',
    });
    if (f === 'hooks.json' && res?.parsed) {
      ctx.cursorHooksDoc = res.parsed;
      ctx.cursorHooksText = res.text;
    }
  }
}

function readCursorHooks(ctx) {
  if (!ctx.isEnvPresent('cursor')) return;
  if (!ctx.cursorHooksDoc && lstatExists(path.join(ctx.homes.cursor, 'hooks.json'))) {
    readCursorSettings(ctx);
  }
  if (ctx.cursorHooksDoc) {
    extractHooksFromSettings(ctx, {
      envId: 'cursor',
      settingsPath: path.join(ctx.homes.cursor, 'hooks.json'),
      text: ctx.cursorHooksText || '',
      doc: ctx.cursorHooksDoc,
    });
  }
}

function checkDeniedMcpConfig(ctx, envId, abs, note) {
  if (!ctx.isEnvPresent(envId)) return;
  // Stat/lstat only: never open a denied credential-bearing MCP config.
  if (!lstatExists(abs)) return;
  const display = ctx.displayPath(abs);
  const id = makeNodeId('settings', envId, abs);
  const node = ctx.addNode({
    id,
    kind: 'settings',
    label: path.basename(abs),
    sublabel: 'MCP config',
    environment: envId,
    scope: 'global',
    projectId: null,
    status: 'not-read',
    reason: 'Not read: it may hold credentials',
    source: { display, path: null, line: null },
    open: null,
    facts: {},
  });
  if (node) {
    ctx.addEdge({
      from: `env:${envId}`,
      to: node.id,
      kind: 'configures',
      certainty: 'explicit',
      evidence: { display, line: null, note },
    });
  }
}

/* ── MCP servers ────────────────────────────────────────────────────── */

function readClaudeGlobalMcp(ctx) {
  if (!ctx.isEnvPresent('claude')) return;
  const file = path.join(ctx.home, '.claude.json');
  if (!lstatExists(file) || isCredential(file)) return;
  const display = ctx.displayPath(file);
  const emitClaudeJsonProblem = (status, reason, warning) => {
    const node = ctx.addNode({
      id: makeNodeId('settings', 'claude', file),
      kind: 'settings',
      label: '.claude.json',
      sublabel: 'MCP config',
      environment: 'claude',
      scope: 'global',
      projectId: null,
      status,
      reason,
      source: { display, path: null, line: null },
      open: null,
      facts: {},
    });
    if (node) {
      ctx.addEdge({
        from: 'env:claude',
        to: node.id,
        kind: 'configures',
        certainty: 'explicit',
        evidence: { display, line: null, note: 'Claude Code MCP configuration' },
      });
    }
    ctx.addWarning(warning);
  };

  let text;
  try {
    text = readUserText(file, { maxBytes: ctx.maxClaudeJsonBytes });
  } catch (e) {
    if (e.code === 'ENOENT') return;
    if (e.status === 413) {
      emitClaudeJsonProblem('not-read', 'Over the 32 MiB size cap', '~/.claude.json is over the 32 MiB size cap; Claude MCP servers were not read');
    } else {
      const reason = e.status === 400 ? 'Not a regular file' : reasonForError(e);
      emitClaudeJsonProblem('unreadable', reason, `~/.claude.json could not be read (${reason}); Claude MCP servers were not read`);
    }
    return;
  }
  let doc;
  try { doc = JSON.parse(text); } catch {
    emitClaudeJsonProblem('invalid', 'Invalid JSON', '~/.claude.json contains invalid JSON; Claude MCP servers were not read');
    return;
  }
  if (!doc || typeof doc !== 'object') {
    emitClaudeJsonProblem('invalid', 'Invalid JSON', '~/.claude.json is not a JSON object; Claude MCP servers were not read');
    return;
  }
  ctx.claudeJsonDoc = doc;
  for (const name of Object.keys(doc.mcpServers || {}).sort(asciiCompare)) {
    const cfg = doc.mcpServers[name];
    const transport = normalizeTransport(cfg);
    const id = makeMcpId('claude', file, name);
    const node = ctx.addNode({
      id,
      kind: 'mcp-server',
      label: name,
      sublabel: 'MCP server',
      environment: 'claude',
      scope: 'global',
      projectId: null,
      status: 'ok',
      reason: null,
      source: { display, path: null, line: null },
      open: { view: 'tools', tab: 'mcp' },
      facts: transport ? { transport } : {},
    });
    if (node) {
      ctx.addEdge({
        from: 'env:claude',
        to: node.id,
        kind: 'connects',
        certainty: 'explicit',
        evidence: { display, line: null, note: 'User-scope MCP server' },
      });
    }
  }
}

function readCodexMcp(ctx) {
  if (!ctx.isEnvPresent('codex')) return;
  const file = path.join(ctx.homes.codex, 'config.toml');
  if (ctx.codexConfigText === null && lstatExists(file)) {
    readCodexSettings(ctx);
  }
  if (!ctx.codexConfigText) return;
  const text = ctx.codexConfigText;
  const display = ctx.displayPath(file);
  const srcPath = ctx.safeSourcePath(file);
  const open = ctx.openForFile(file);
  for (const m of text.matchAll(/^\[mcp_servers\.([A-Za-z0-9_-]+)\]/gm)) {
    const name = m[1];
    const line = lineOfIndex(text, m.index);
    const id = makeMcpId('codex', file, name);
    const node = ctx.addNode({
      id,
      kind: 'mcp-server',
      label: name,
      sublabel: 'MCP server',
      environment: 'codex',
      scope: 'global',
      projectId: null,
      status: 'ok',
      reason: null,
      source: { display, path: srcPath, line },
      open,
      facts: {},
    });
    if (node) {
      ctx.addEdge({
        from: 'env:codex',
        to: node.id,
        kind: 'connects',
        certainty: 'explicit',
        evidence: { display, line, note: `[mcp_servers.${name}]` },
      });
    }
  }
}

/* ── roles & packs (shared items) ───────────────────────────────────── */

function initRoles(ctx) {
  const rolesFile = path.join(ctx.homes.studio, 'roles.json');
  ctx.hasUserRoles = Boolean(lstatExists(rolesFile));
  try {
    ctx.rolesLoaded = loadRoles({ home: ctx.home });
    ctx.rolesViewData = rolesView({ home: ctx.home });
    ctx.modelsRegistry = loadRegistry({ home: ctx.home }).registry?.models || {};
    if (ctx.rolesLoaded?.error) {
      ctx.addWarning(`roles.json could not be read: ${ctx.rolesLoaded.error}`);
    }
  } catch (e) {
    ctx.rolesLoaded = null;
    ctx.rolesViewData = null;
    ctx.modelsRegistry = {};
    ctx.addWarning(`roles.json could not be read: ${e.message}`);
  }
}

function ensureRoleNode(ctx, roleName, { isDefault = false } = {}) {
  const id = `role:${roleName}`;
  if (ctx.nodes.has(id)) return ctx.nodes.get(id);
  const viewRow = ctx.rolesViewData?.roles?.find((r) => r.name === roleName);
  let members = null;
  let resolvedDefault = isDefault;
  if (viewRow && !viewRow.unset) {
    members = (viewRow.members || []).map((m, idx) => ({
      family: m.family,
      model: viewRow.ids?.[idx] ?? null,
      effort: m.effort || '',
    }));
  } else {
    const def = ctx.rolesLoaded?.defaults?.roles?.[roleName];
    if (!def) return null;
    resolvedDefault = true;
    const flavor = ctx.rolesLoaded?.defaults?.flavor || {};
    const models = ctx.modelsRegistry || {};
    const useList = Array.isArray(def.use) ? def.use : def.use ? [def.use] : [];
    members = useList.map((entry) => {
      const family = typeof entry === 'string' ? entry : entry?.family;
      const effort = (typeof entry === 'object' && entry?.effort) || def.effort || flavor[family]?.effort || '';
      return { family, model: models[family] ?? null, effort };
    }).filter((m) => m.family);
  }
  return ctx.addNode({
    id,
    kind: 'role',
    label: roleName,
    sublabel: resolvedDefault ? 'Default role' : 'Role',
    environment: null,
    scope: 'shared',
    projectId: null,
    status: 'ok',
    reason: null,
    source: {
      display: ctx.hasUserRoles && !resolvedDefault ? ctx.displayPath(path.join(ctx.homes.studio, 'roles.json')) : null,
      path: null,
      line: null,
    },
    open: { view: 'role', name: roleName },
    facts: { members },
  });
}

function discoverUserRoles(ctx) {
  if (!ctx.hasUserRoles || !ctx.rolesLoaded?.user?.roles) return;
  for (const name of Object.keys(ctx.rolesLoaded.user.roles).sort(asciiCompare)) {
    ensureRoleNode(ctx, name, { isDefault: false });
  }
}

function discoverPacks(ctx) {
  const statePath = path.join(ctx.homes.studio, 'packs', 'state.json');
  if (!lstatExists(statePath)) return;
  let state;
  try { state = readState(statePath); } catch (e) {
    ctx.addWarning(`packs/state.json could not be read: ${e.message}`);
    return;
  }
  let catalog = [];
  try { catalog = loadCatalog(); } catch { catalog = []; }
  const catalogById = new Map(catalog.map((p) => [p.id, p]));
  const stateDisplay = ctx.displayPath(statePath);

  for (const packId of Object.keys(state.packs || {}).sort(asciiCompare)) {
    const st = state.packs[packId];
    if (!st || typeof st !== 'object') continue;
    const pack = catalogById.get(packId) || null;
    const label = pack?.title || pack?.name || packId;
    const facts = {};
    if (pack?.version) facts.version = pack.version;
    if (st.version) facts.installedVersion = st.version;
    const desc = pack?.summary || pack?.description || pack?.tagline;
    if (typeof desc === 'string' && desc.trim()) facts.description = cap(desc.trim(), 200);

    const node = ctx.addNode({
      id: `pack:${packId}`,
      kind: 'pack',
      label,
      sublabel: 'Installed pack',
      environment: null,
      scope: 'shared',
      projectId: null,
      status: 'ok',
      reason: null,
      source: { display: null, path: null, line: null },
      open: { view: 'pack', id: packId },
      facts,
    });
    if (!node) continue;

    // `installs` edges from state file keys.
    const installTargets = new Set();
    for (const part of Object.values(st.parts || {})) {
      for (const fileKey of Object.keys(part?.files || {})) {
        const candidates = [fileKey];
        const r = realOr(fileKey);
        if (r && r !== fileKey) candidates.push(r);
        for (const p of candidates) {
          for (const targetId of ctx.pathToNodes.get(p) || []) {
            installTargets.add(targetId);
          }
        }
      }
    }
    for (const targetId of [...installTargets].sort(asciiCompare)) {
      const target = ctx.nodes.get(targetId);
      if (!target || !['skill', 'instructions', 'hook', 'settings'].includes(target.kind)) continue;
      if (target.kind === 'skill' && target.sublabel === 'Custom skill') {
        target.sublabel = 'Pack skill';
      }
      ctx.addEdge({
        from: node.id,
        to: target.id,
        kind: 'installs',
        certainty: 'explicit',
        evidence: { display: stateDisplay, line: null, note: `Installed by the ${label} pack` },
      });
    }

    // `uses-role` edges from pack workflow steps.
    const steps = pack?.workflow?.steps || [];
    for (const step of steps) {
      const roleNames = [step.role, ...(Array.isArray(step.also) ? step.also : [])].filter(Boolean);
      for (const roleName of roleNames) {
        const isUserRole = Boolean(ctx.hasUserRoles && ctx.rolesLoaded?.user?.roles?.[roleName]);
        const roleNode = ensureRoleNode(ctx, roleName, { isDefault: !isUserRole });
        if (roleNode) {
          ctx.addEdge({
            from: node.id,
            to: roleNode.id,
            kind: 'uses-role',
            certainty: 'explicit',
            evidence: {
              display: `packs/${packId}/pack.json`,
              line: null,
              note: `Workflow step "${step.label || step.id}" uses the ${roleName} role`,
            },
          });
        }
      }
    }
  }
}

/* ── projects ───────────────────────────────────────────────────────── */

const HARNESS_PROJECT_DIRS = ['.claude', '.codex', '.cursor', '.agents'];
const PROJECT_MARKERS = ['CLAUDE.md', 'AGENTS.md', '.mcp.json'];

function scanProjectDirItems(ctx, { dir, project, access, isTopLevel }) {
  const projId = project.id;
  const isEdit = access === 'edit';
  const relDir = isTopLevel ? '' : path.relative(project.dir, dir);
  const labelFor = (base) => (relDir ? `${relDir}/${base}` : base);

  if (isEdit) {
    const claudeMd = path.join(dir, 'CLAUDE.md');
    const agentsMd = path.join(dir, 'AGENTS.md');
    let claudeNode = null;
    let agentsNode = null;

    if (lstatExists(claudeMd)) {
      claudeNode = readInstructionFile(ctx, {
        abs: claudeMd,
        envId: 'claude',
        scope: 'project',
        projectId: projId,
        sublabel: 'Project instructions',
        loadNote: `Read in sessions in ${project.label}`,
      });
      if (claudeNode && relDir) claudeNode.label = cap(labelFor('CLAUDE.md'), 120);
    }
    if (lstatExists(agentsMd)) {
      agentsNode = readInstructionFile(ctx, {
        abs: agentsMd,
        envId: null,
        scope: 'project',
        projectId: projId,
        sublabel: 'Project instructions',
      });
      if (agentsNode) {
        if (relDir) agentsNode.label = cap(labelFor('AGENTS.md'), 120);
        for (const envId of ['codex', 'agy', 'grok']) {
          if (ctx.isEnvPresent(envId)) {
            ctx.addEdge({
              from: `env:${envId}`,
              to: agentsNode.id,
              kind: 'loads',
              certainty: 'conditional',
              evidence: {
                display: agentsNode.source.display,
                line: null,
                note: `Read in sessions in ${project.label}`,
              },
            });
          }
        }
      }
    }

    if (claudeNode && agentsNode) {
      const realC = realOr(claudeMd);
      const realA = realOr(agentsMd);
      if (realC && realA && realC === realA) {
        if (isSymlink(agentsMd)) {
          ctx.addEdge({
            from: agentsNode.id,
            to: claudeNode.id,
            kind: 'imports',
            certainty: 'explicit',
            evidence: { display: agentsNode.source.display, line: null, note: 'Symlink to CLAUDE.md' },
          });
        } else if (isSymlink(claudeMd)) {
          ctx.addEdge({
            from: claudeNode.id,
            to: agentsNode.id,
            kind: 'imports',
            certainty: 'explicit',
            evidence: { display: claudeNode.source.display, line: null, note: 'Symlink to AGENTS.md' },
          });
        }
      }
    }

    const cursorRulesDir = path.join(dir, '.cursor', 'rules');
    if (lstatExists(cursorRulesDir)) {
      const listing = listDirStatus(cursorRulesDir);
      if (!listing.ok) {
        if (listing.kind === 'unreadable') {
          const display = ctx.displayPath(cursorRulesDir);
          const node = ctx.addNode({
            id: makeNodeId('rule', 'cursor', cursorRulesDir),
            kind: 'rule',
            label: display,
            sublabel: 'Folder',
            environment: 'cursor',
            scope: 'project',
            projectId: projId,
            status: 'unreadable',
            reason: listing.reason,
            source: { display, path: ctx.safeSourcePath(cursorRulesDir), line: null },
            open: null,
            facts: {},
          });
          if (node && ctx.isEnvPresent('cursor')) {
            ctx.addEdge({
              from: 'env:cursor',
              to: node.id,
              kind: 'configures',
              certainty: 'conditional',
              evidence: { display, line: null, note: `Rules folder in ${project.label} could not be listed` },
            });
          }
        }
      } else {
        for (const e of listing.entries) {
          if (e.name.startsWith('.')) continue;
          const abs = path.join(cursorRulesDir, e.name);
          const st = statStatus(abs);
          if (st.ok && !st.stat.isFile()) continue;
          const display = ctx.displayPath(abs);
          const read = ctx.readContainedText(abs);
          const srcPath = read.status === 'not-read' ? null : ctx.safeSourcePath(abs);
          const open = read.status === 'ok' ? ctx.openForFile(abs) : null;
          const node = ctx.addNode({
            id: makeNodeId('rule', 'cursor', abs),
            kind: 'rule',
            label: e.name,
            sublabel: 'Cursor rule',
            environment: 'cursor',
            scope: 'project',
            projectId: projId,
            status: read.status,
            reason: read.reason,
            source: { display, path: srcPath, line: null },
            open,
            facts: {},
          }, { absPath: abs });
          if (node && ctx.isEnvPresent('cursor')) {
            ctx.addEdge({
              from: 'env:cursor',
              to: node.id,
              kind: 'configures',
              certainty: 'conditional',
              evidence: { display, line: null, note: `Applied in ${project.label} when the rule matches` },
            });
          }
        }
      }
    }

    const mcpFile = path.join(dir, '.mcp.json');
    if (lstatExists(mcpFile)) {
      const display = ctx.displayPath(mcpFile);
      const read = ctx.readContainedText(mcpFile);
      if (read.status !== 'ok' && read.status !== 'missing') {
        const node = ctx.addNode({
          id: makeNodeId('settings', 'claude', mcpFile),
          kind: 'settings',
          label: '.mcp.json',
          sublabel: 'MCP config',
          environment: 'claude',
          scope: 'project',
          projectId: projId,
          status: read.status,
          reason: read.reason,
          source: { display, path: read.status === 'not-read' ? null : ctx.safeSourcePath(mcpFile), line: null },
          open: null,
          facts: {},
        }, { absPath: mcpFile });
        if (node && ctx.isEnvPresent('claude')) {
          ctx.addEdge({
            from: 'env:claude',
            to: node.id,
            kind: 'configures',
            certainty: 'conditional',
            evidence: { display, line: null, note: `MCP config in ${project.label}` },
          });
        }
      } else if (read.status === 'ok' && read.text !== null) {
        let doc = null;
        try { doc = JSON.parse(read.text); } catch {
          const node = ctx.addNode({
            id: makeNodeId('settings', 'claude', mcpFile),
            kind: 'settings',
            label: '.mcp.json',
            sublabel: 'MCP config',
            environment: 'claude',
            scope: 'project',
            projectId: projId,
            status: 'invalid',
            reason: 'Invalid JSON',
            source: { display, path: ctx.safeSourcePath(mcpFile), line: null },
            open: ctx.openForFile(mcpFile),
            facts: {},
          }, { absPath: mcpFile });
          if (node && ctx.isEnvPresent('claude')) {
            ctx.addEdge({
              from: 'env:claude',
              to: node.id,
              kind: 'configures',
              certainty: 'conditional',
              evidence: { display, line: null, note: `MCP config in ${project.label}` },
            });
          }
        }
        if (doc && typeof doc === 'object') {
          for (const name of Object.keys(doc.mcpServers || {}).sort(asciiCompare)) {
            const transport = normalizeTransport(doc.mcpServers[name]);
            const node = ctx.addNode({
              id: makeMcpId('claude', mcpFile, name),
              kind: 'mcp-server',
              label: name,
              sublabel: 'MCP server',
              environment: 'claude',
              scope: 'project',
              projectId: projId,
              status: 'ok',
              reason: null,
              source: { display, path: ctx.safeSourcePath(mcpFile), line: null },
              open: ctx.openForFile(mcpFile, { view: 'tools', tab: 'mcp' }),
              facts: transport ? { transport } : {},
            });
            if (node && ctx.isEnvPresent('claude')) {
              ctx.addEdge({
                from: 'env:claude',
                to: node.id,
                kind: 'connects',
                certainty: 'explicit',
                evidence: { display, line: null, note: `Project MCP server in ${project.label}` },
              });
            }
          }
        }
      }
    }
  }

  for (const [sub, envId] of [
    [path.join('.claude', 'skills'), 'claude'],
    [path.join('.codex', 'skills'), 'codex'],
    [path.join('.agents', 'skills'), null],
  ]) {
    const skillsDir = path.join(dir, sub);
    if (lstatExists(skillsDir)) {
      const beforeCount = ctx.nodes.size;
      scanSkillsFolder(ctx, {
        dir: skillsDir,
        envId,
        scope: 'project',
        projectId: projId,
        sublabel: 'Project skill',
        offerNote: `Available in sessions in ${project.label}`,
        allowedRoots: ctx.skillRoots,
      });
      if (envId === null && ctx.isEnvPresent('codex') && ctx.nodes.size > beforeCount) {
        for (const n of ctx.nodes.values()) {
          if (n.kind === 'skill' && n.scope === 'project' && n.projectId === projId && n.environment === null) {
            ctx.addEdge({
              from: 'env:codex',
              to: n.id,
              kind: 'offers',
              certainty: 'conditional',
              evidence: { display: n.source.display, line: null, note: `Available in sessions in ${project.label}` },
            });
          }
        }
      }
    }
  }
}

function discoverProjects(ctx) {
  const claudeProjects = ctx.claudeJsonDoc?.projects || {};
  const seenReal = new Set();
  let projectCount = 0;

  const registerProject = (real, access) => {
    const projId = makeProjectId(real);
    if (ctx.projectMap.has(projId)) return ctx.projectMap.get(projId);
    projectCount++;
    const repoInfo = repoOf(real);
    const project = {
      id: projId,
      label: cap(path.basename(real), 120),
      display: ctx.displayPath(real),
      repo: repoInfo ? makeRepoId(repoInfo.commonDir) : null,
    };
    ctx.projects.push(project);
    const entry = { ...project, dir: real, access };
    ctx.projectMap.set(projId, entry);

    if (ctx.isEnvPresent('claude')) {
      const claudeJsonFile = path.join(ctx.home, '.claude.json');
      const claudeJsonDisplay = ctx.displayPath(claudeJsonFile);
      for (const [projKey, cfg] of Object.entries(claudeProjects)) {
        const keyReal = realOr(projKey) || path.resolve(projKey);
        if (keyReal !== real) continue;
        for (const name of Object.keys(cfg?.mcpServers || {}).sort(asciiCompare)) {
          const transport = normalizeTransport(cfg.mcpServers[name]);
          const node = ctx.addNode({
            id: makeMcpId('claude', `${claudeJsonFile}#${real}`, name),
            kind: 'mcp-server',
            label: name,
            sublabel: 'MCP server',
            environment: 'claude',
            scope: 'project',
            projectId: projId,
            status: 'ok',
            reason: null,
            source: { display: claudeJsonDisplay, path: null, line: null },
            open: { view: 'tools', tab: 'mcp' },
            facts: transport ? { transport } : {},
          });
          if (node) {
            ctx.addEdge({
              from: 'env:claude',
              to: node.id,
              kind: 'connects',
              certainty: 'explicit',
              evidence: { display: claudeJsonDisplay, line: null, note: `Project-scope MCP server for ${project.label}` },
            });
          }
        }
      }
    }
    return entry;
  };

  // Walk in sorted path order, reading each project as it is found so a time-budget cut
  // keeps already-discovered projects and drops only later ones (A-f4, A-f5, A-f18).
  const walk = (rootReal, access, dir, depth, containingProject) => {
    if (depth > PROJECT_SCAN_DEPTH || projectCount >= PROJECT_LIMIT) return;
    if (!ctx.checkCap(ctx.displayPath(rootReal))) return;
    const real = realOr(dir) || dir;
    if (seenReal.has(real)) return;
    seenReal.add(real);

    const hasGit = Boolean(lstatExists(path.join(dir, '.git')));
    const hasHarnessDir = HARNESS_PROJECT_DIRS.some((h) => statStatus(path.join(dir, h)).stat?.isDirectory());
    const hasMarker = PROJECT_MARKERS.some((f) => lstatExists(path.join(dir, f)));

    let currentProject = containingProject;
    let isTopLevel = false;
    if (hasGit || (!containingProject && (hasHarnessDir || hasMarker))) {
      currentProject = registerProject(real, access);
      isTopLevel = true;
    }

    if (currentProject && (isTopLevel || hasHarnessDir || hasMarker)) {
      scanProjectDirItems(ctx, { dir: real, project: currentProject, access, isTopLevel });
    }

    const listing = listDirStatus(dir);
    if (!listing.ok) return;
    for (const e of listing.entries) {
      if (!ctx.checkCap(ctx.displayPath(rootReal))) break;
      if (!e.isDirectory() || e.isSymbolicLink() || e.name.startsWith('.') || SKIP_DIRS.has(e.name)) continue;
      const abs = path.join(dir, e.name);
      if (isDenied(abs)) continue;
      walk(rootReal, access, abs, depth + 1, currentProject);
    }
  };

  for (const r of [...ctx.roots.active].sort((a, b) => asciiCompare(a.real, b.real))) {
    if (!ctx.checkCap(ctx.displayPath(r.real))) break;
    walk(r.real, r.access, r.real, 0, null);
  }
}

/* ── references (@path imports, /name invocations, model-id --role) ── */

function isLexicallyInsideRoots(abs, roots, home, realHomePath) {
  const norm = path.resolve(abs);
  const sshTyped = path.join(path.resolve(home), '.ssh');
  const sshReal = path.join(realHomePath, '.ssh');
  if (norm === sshTyped || norm.startsWith(sshTyped + path.sep) || norm === sshReal || norm.startsWith(sshReal + path.sep)) {
    return false;
  }
  return roots.some((r) => {
    const nr = path.resolve(r);
    return norm === nr || norm.startsWith(nr + path.sep);
  });
}

const MAX_IMPORT_HOPS = 5;

function findExistingInstructionNode(ctx, absPath, resolvedPath) {
  for (const candidate of [absPath, resolvedPath]) {
    if (!candidate) continue;
    for (const id of ctx.pathToNodes.get(candidate) || []) {
      const n = ctx.nodes.get(id);
      if (n?.kind === 'instructions') return n;
    }
  }
  return null;
}

function scanReferences(ctx) {
  // 1. `@path` imports in instruction files (recursive up to MAX_IMPORT_HOPS with cycle guard).
  const queue = [...ctx.nodes.values()]
    .filter((n) => n.kind === 'instructions' && ctx.nodeTexts.has(n.id))
    .map((node) => ({ node, depth: 0 }));
  const visitedImports = new Set();

  while (queue.length) {
    const { node, depth } = queue.shift();
    if (visitedImports.has(node.id)) continue;
    visitedImports.add(node.id);
    if (depth >= MAX_IMPORT_HOPS) continue;

    const info = ctx.nodeTexts.get(node.id);
    if (!info?.text || !info.absPath) continue;
    const masked = maskCode(info.text);
    const lines = masked.split('\n');
    const seenUnresolved = new Set(node.unresolved.map((u) => `${u.kind}:${u.label}:${u.evidence.line}`));

    lines.forEach((lineText, idx) => {
      const lineNo = idx + 1;
      const re = /(?:^|[\s(])@([^\s`)\]"',;]+)/g;
      for (const m of lineText.matchAll(re)) {
        const rawTarget = m[1].replace(/[.,;:!?]+$/, '');
        // Must contain `/` or end in a file extension.
        if (!rawTarget.includes('/') && !/\.[A-Za-z0-9]{1,10}$/.test(rawTarget)) continue;

        const expanded = rawTarget.startsWith('~/')
          ? path.join(ctx.home, rawTarget.slice(2))
          : path.isAbsolute(rawTarget)
            ? rawTarget
            : path.resolve(path.dirname(info.absPath), rawTarget);

        // Lexical root check (accepting both real and typed root spellings) BEFORE any stat/realpath.
        const lexAllowed = isLexicallyInsideRoots(expanded, ctx.lexicalSafeRoots, ctx.home, ctx.realHomePath);
        if (!lexAllowed || isDenied(expanded)) {
          const uKey = `instructions:@${rawTarget}:${lineNo}`;
          if (!seenUnresolved.has(uKey)) {
            seenUnresolved.add(uKey);
            node.unresolved.push({
              label: cap(`@${rawTarget}`, 120),
              kind: 'instructions',
              evidence: { display: info.display || ctx.displayPath(info.absPath), line: lineNo },
            });
          }
          continue;
        }

        let resolved;
        try { resolved = resolveSafe(expanded, ctx.safeRoots); } catch {
          const uKey = `instructions:@${rawTarget}:${lineNo}`;
          if (!seenUnresolved.has(uKey)) {
            seenUnresolved.add(uKey);
            node.unresolved.push({
              label: cap(`@${rawTarget}`, 120),
              kind: 'instructions',
              evidence: { display: info.display || ctx.displayPath(info.absPath), line: lineNo },
            });
          }
          continue;
        }

        const st = statStatus(resolved);
        if (!st.ok && st.kind === 'missing') {
          const uKey = `instructions:@${rawTarget}:${lineNo}`;
          if (!seenUnresolved.has(uKey)) {
            seenUnresolved.add(uKey);
            node.unresolved.push({
              label: cap(`@${rawTarget}`, 120),
              kind: 'instructions',
              evidence: { display: info.display || ctx.displayPath(info.absPath), line: lineNo },
            });
          }
          continue;
        }

        // Reuse an already-discovered instructions node for this path (any environment, including null) (A-f3).
        let targetNode = findExistingInstructionNode(ctx, expanded, resolved);
        if (!targetNode) {
          const targetId = makeNodeId('instructions', node.environment, expanded);
          targetNode = ctx.nodes.get(targetId);
          if (!targetNode) {
            const read = ctx.readContainedText(expanded);
            const srcPath = read.status === 'not-read' ? null : ctx.safeSourcePath(expanded);
            targetNode = ctx.addNode({
              id: targetId,
              kind: 'instructions',
              label: path.basename(expanded),
              sublabel: 'Imported instructions',
              environment: node.environment,
              scope: node.scope,
              projectId: node.projectId,
              status: read.status,
              reason: read.reason,
              source: { display: ctx.displayPath(expanded), path: srcPath, line: null },
              open: read.status === 'ok' ? ctx.openForFile(expanded) : null,
              facts: {},
            }, { absPath: expanded, text: read.text });
          }
        }
        if (targetNode && targetNode.id !== node.id) {
          ctx.addEdge({
            from: node.id,
            to: targetNode.id,
            kind: 'imports',
            certainty: 'explicit',
            evidence: {
              display: info.display || ctx.displayPath(info.absPath),
              line: lineNo,
              note: `@${rawTarget} import`,
            },
          });
          if (!visitedImports.has(targetNode.id) && depth + 1 < MAX_IMPORT_HOPS) {
            queue.push({ node: targetNode, depth: depth + 1 });
          }
        }
      }
    });
  }

  // Index skills and commands for `/name` resolution.
  const targetsByName = new Map();
  for (const n of ctx.nodes.values()) {
    if (n.kind !== 'skill' && n.kind !== 'command') continue;
    if (!targetsByName.has(n.label)) targetsByName.set(n.label, []);
    targetsByName.get(n.label).push(n);
  }

  const resolveSlashTarget = (sourceNode, name) => {
    const candidates = targetsByName.get(name);
    if (!candidates || !candidates.length) return null;
    const envId = sourceNode.environment;
    let best = null;
    // 1. Same project first (same env preferred, then shared null in same project) (A-f7, A-f8).
    if (sourceNode.projectId) {
      if (envId) {
        best = candidates.find((c) => c.projectId === sourceNode.projectId && c.environment === envId) || null;
      }
      if (!best) {
        best = candidates.find((c) => c.projectId === sourceNode.projectId && c.environment === null) || null;
      }
    }
    // 2. Same environment, non-project (global/plugin).
    if (!best && envId) {
      best = candidates.find((c) => c.environment === envId && c.scope !== 'project') || null;
    }
    // 3. Shared non-project items (environment === null, scope !== 'project').
    if (!best) {
      best = candidates.find((c) => c.environment === null && c.scope !== 'project') || null;
    }
    // If the best match is the source node itself, stop resolution with no edge (A-f8).
    if (!best || best.id === sourceNode.id) return null;
    return best;
  };

  // 2. `/name` references (outside fences) and `model-id --role <name>` (including inside fences, A-f6).
  const defaultRoleNames = new Set(Object.keys(ctx.rolesLoaded?.defaults?.roles || {}));
  const userRoleNames = new Set(Object.keys(ctx.rolesLoaded?.user?.roles || {}));

  for (const node of [...ctx.nodes.values()]) {
    if (!['instructions', 'skill', 'subagent', 'command'].includes(node.kind)) continue;
    const info = ctx.nodeTexts.get(node.id);
    if (!info?.text) continue;

    const rawLines = info.text.split('\n');
    const noFenceLines = stripFencesOnly(info.text).split('\n');
    const seenUnresolved = new Set(node.unresolved.map((u) => `${u.kind}:${u.label}:${u.evidence.line}`));

    noFenceLines.forEach((lineText, idx) => {
      const lineNo = idx + 1;
      const slashRe = /(?:^|[\s(`])\/([a-zA-Z][a-zA-Z0-9_-]*)(?=$|[\s.,;:!?`)\]"'])/g;
      for (const m of lineText.matchAll(slashRe)) {
        const name = m[1];
        const target = resolveSlashTarget(node, name);
        if (target) {
          ctx.addEdge({
            from: node.id,
            to: target.id,
            kind: 'references',
            certainty: 'conditional',
            evidence: { display: info.display, line: lineNo, note: `/${name}` },
          });
        }
      }
    });

    // `model-id --role <name>` scanned on raw text with fences intact (A-f6).
    if (node.kind === 'instructions' || node.kind === 'skill') {
      rawLines.forEach((lineText, idx) => {
        const lineNo = idx + 1;
        const roleRe = /\bmodel-id\b[^\n]*?--role(?:=|\s+)([^\s'"`)\];,]+)/g;
        for (const m of lineText.matchAll(roleRe)) {
          const token = m[1];
          if (!LITERAL_ROLE_RE.test(token)) continue;
          const known = userRoleNames.has(token) || defaultRoleNames.has(token);
          if (known) {
            const roleNode = ensureRoleNode(ctx, token, { isDefault: !(ctx.hasUserRoles && userRoleNames.has(token)) });
            if (roleNode) {
              ctx.addEdge({
                from: node.id,
                to: roleNode.id,
                kind: 'uses-role',
                certainty: 'explicit',
                evidence: { display: info.display, line: lineNo, note: `model-id --role ${token}` },
              });
            }
          } else {
            const uKey = `role:--role ${token}:${lineNo}`;
            if (!seenUnresolved.has(uKey)) {
              seenUnresolved.add(uKey);
              node.unresolved.push({
                label: cap(`--role ${token}`, 120),
                kind: 'role',
                evidence: { display: info.display, line: lineNo },
              });
            }
          }
        }
      });
    }
  }
}

/* ── main entrypoint ────────────────────────────────────────────────── */

export function harnessMap({
  home = HOME,
  env = process.env,
  now = Date.now(),
  maxNodes = DEFAULT_MAX_NODES,
  maxWalkMs = DEFAULT_MAX_WALK_MS,
  maxClaudeJsonBytes = MAX_CLAUDE_JSON_BYTES,
} = {}) {
  const ctx = createContext({ home, env, now, maxNodes, maxWalkMs, maxClaudeJsonBytes });

  // 1. Environments (fixed built-in order + custom CLIs by id).
  discoverEnvironments(ctx);

  // 2. Global items, driven by READER_TABLE (A9).
  for (const reader of READER_TABLE) {
    if (!ctx.checkCap()) break;
    if (reader.run) reader.run(ctx);
  }
  if (ctx.checkCap()) readCustomCliInstructions(ctx);

  // 3. Shared items (roles, ~/.agents/skills, installed packs).
  if (ctx.checkCap()) {
    initRoles(ctx);
    discoverUserRoles(ctx);
    readSharedAgentsSkills(ctx);
    linkSameSkills(ctx);
    discoverPacks(ctx);
  }

  // 4. Project items (ordered by project path for deterministic drop order).
  if (ctx.checkCap()) {
    discoverProjects(ctx);
  }

  // 5. References (@path imports, /name invocations, model-id --role).
  scanReferences(ctx);

  // Coverage rows derived directly from READER_TABLE plus custom CLIs.
  const coverage = [
    ...READER_TABLE.map(({ environment, kind, level, note }) => ({ environment, kind, level, note })),
    ...ctx.customClis.map((c) => ({
      environment: c.id,
      kind: 'instructions',
      level: 'read',
      note: `${ctx.displayPath(path.join(c.home, c.file))} (from harnesses.json)`,
    })),
  ];

  const projects = [...ctx.projects].sort((a, b) => asciiCompare(a.id, b.id));
  const nodes = [...ctx.nodes.values()].sort((a, b) => asciiCompare(a.id, b.id));
  const edges = [...ctx.edges.values()].sort((a, b) => asciiCompare(a.id, b.id));
  const generatedAt = new Date(typeof now === 'number' ? now : Date.parse(now)).toISOString();

  return {
    version: CONTRACT_VERSION,
    generatedAt,
    partial: ctx.partial,
    environments: ctx.environments,
    projects,
    nodes,
    edges,
    coverage,
    warnings: ctx.warnings,
  };
}
