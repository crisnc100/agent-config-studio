/**
 * Validator for the Harness map v1 graph contract (builds/harness-map/contract.md).
 * Pure, dependency-free, and read-only.
 */

export const CONTRACT_VERSION = 1;

export const BUILTIN_ENV_ORDER = Object.freeze(['claude', 'codex', 'cursor', 'agy', 'grok', 't3']);
const BUILTIN_ENV_SET = new Set(BUILTIN_ENV_ORDER);

export const ENV_STATUSES = new Set(['present', 'absent', 'unreadable', 'not-read']);
export const NODE_KINDS = new Set([
  'environment', 'instructions', 'skill', 'subagent', 'command',
  'hook', 'mcp-server', 'rule', 'settings', 'role', 'pack',
]);
export const NODE_SCOPES = new Set(['global', 'project', 'plugin', 'shared']);
export const NODE_STATUSES = new Set(['ok', 'missing', 'unreadable', 'not-read', 'invalid']);
export const FACTS_KEYS = new Set([
  'description', 'members', 'version', 'installedVersion',
  'transport', 'event', 'matcher', 'script', 'count', 'harnessLabel',
]);
export const TRANSPORTS = new Set(['stdio', 'http', 'sse']);
export const UNRESOLVED_KINDS = new Set(['skill', 'instructions', 'role', 'script']);
export const OPEN_TOOLS_TABS = new Set(['skills', 'agents', 'mcp']);
export const COVERAGE_LEVELS = new Set(['read', 'partial', 'not-read']);

export const EDGE_RULES = Object.freeze({
  loads: { from: new Set(['environment']), to: new Set(['instructions']), certainty: new Set(['explicit', 'conditional']) },
  imports: { from: new Set(['instructions']), to: new Set(['instructions']), certainty: new Set(['explicit']) },
  offers: { from: new Set(['environment']), to: new Set(['skill', 'command']), certainty: new Set(['conditional']) },
  delegates: { from: new Set(['environment']), to: new Set(['subagent']), certainty: new Set(['conditional']) },
  triggers: { from: new Set(['environment']), to: new Set(['hook']), certainty: new Set(['conditional']) },
  connects: { from: new Set(['environment']), to: new Set(['mcp-server']), certainty: new Set(['explicit']) },
  configures: { from: new Set(['environment']), to: new Set(['settings', 'rule']), certainty: new Set(['explicit', 'conditional']) },
  references: {
    from: new Set(['instructions', 'skill', 'subagent', 'command']),
    to: new Set(['skill', 'subagent', 'command', 'instructions']),
    certainty: new Set(['conditional']),
  },
  'uses-role': { from: new Set(['instructions', 'skill', 'pack']), to: new Set(['role']), certainty: new Set(['explicit']) },
  installs: { from: new Set(['pack']), to: new Set(['skill', 'instructions', 'hook', 'settings']), certainty: new Set(['explicit']) },
  'same-as': { from: new Set(['skill']), to: new Set(['skill']), certainty: new Set(['explicit']) },
});

const HASH16 = '[0-9a-f]{16}';
const PROJECT_ID_RE = new RegExp(`^project:${HASH16}$`);
const REPO_ID_RE = new RegExp(`^repo:${HASH16}$`);
const CUSTOM_ENV_RE = /^custom:[^\s:]+$/;
const ROLE_ID_RE = /^role:[a-z0-9][a-z0-9_-]*$/;
const PACK_ID_RE = /^pack:[a-z0-9][a-z0-9_-]*$/;
const HOOK_ID_RE = new RegExp(`^hook:${HASH16}(-[2-9]|-[1-9]\\d+)?$`);

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNonEmptyString = (v) => typeof v === 'string' && v.length > 0;
const isNullOrPosInt = (v) => v === null || (Number.isInteger(v) && v >= 1);
const asciiCompare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function validNodeId(kind, id) {
  if (typeof id !== 'string') return false;
  if (kind === 'environment') {
    if (!id.startsWith('env:')) return false;
    const envId = id.slice(4);
    return BUILTIN_ENV_SET.has(envId) || CUSTOM_ENV_RE.test(envId);
  }
  if (kind === 'role') return ROLE_ID_RE.test(id);
  if (kind === 'pack') return PACK_ID_RE.test(id);
  if (kind === 'hook') return HOOK_ID_RE.test(id);
  return new RegExp(`^${kind}:${HASH16}$`).test(id);
}

function checkSortedById(items, label, problems) {
  for (let i = 1; i < items.length; i++) {
    const prev = items[i - 1]?.id;
    const cur = items[i]?.id;
    if (typeof prev === 'string' && typeof cur === 'string' && asciiCompare(prev, cur) > 0) {
      problems.push(`${label} not sorted by id at index ${i}: "${prev}" before "${cur}"`);
      break;
    }
  }
}

export function validateMap(graph) {
  const problems = [];
  if (!isPlainObject(graph)) return ['graph must be a plain object'];

  if (graph.version !== CONTRACT_VERSION) {
    problems.push(`version must be ${CONTRACT_VERSION}, got ${JSON.stringify(graph.version)}`);
  }
  if (!isNonEmptyString(graph.generatedAt) || Number.isNaN(Date.parse(graph.generatedAt))) {
    problems.push('generatedAt must be a valid ISO timestamp string');
  }
  if (typeof graph.partial !== 'boolean') {
    problems.push('partial must be a boolean');
  }
  for (const key of ['environments', 'projects', 'nodes', 'edges', 'coverage', 'warnings']) {
    if (!Array.isArray(graph[key])) problems.push(`${key} must be an array`);
  }
  if (problems.length > 0 && !Array.isArray(graph.environments)) return problems;

  // Warnings
  if (Array.isArray(graph.warnings)) {
    if (graph.partial === true && graph.warnings.length === 0) {
      problems.push('warnings must be non-empty when partial is true');
    }
    graph.warnings.forEach((w, i) => {
      if (!isNonEmptyString(w)) problems.push(`warnings[${i}] must be a non-empty string`);
      else if (w.length > 200) problems.push(`warnings[${i}] exceeds 200 characters (${w.length})`);
    });
  }

  // Environments
  const envMap = new Map();
  const envIds = [];
  if (Array.isArray(graph.environments)) {
    let seenCustom = false;
    let lastCustomId = null;
    let lastBuiltinIdx = -1;
    graph.environments.forEach((env, i) => {
      const pfx = `environments[${i}]`;
      if (!isPlainObject(env)) { problems.push(`${pfx} must be an object`); return; }
      const isBuiltin = BUILTIN_ENV_SET.has(env.id);
      const isCustom = typeof env.id === 'string' && CUSTOM_ENV_RE.test(env.id);
      if (!isBuiltin && !isCustom) {
        problems.push(`${pfx}.id "${env.id}" is invalid`);
      } else if (envMap.has(env.id)) {
        problems.push(`${pfx}.id "${env.id}" is duplicated`);
      } else {
        envMap.set(env.id, env);
        envIds.push(env.id);
      }

      if (isBuiltin) {
        const idx = BUILTIN_ENV_ORDER.indexOf(env.id);
        if (seenCustom) problems.push(`${pfx} built-in "${env.id}" appears after custom environments`);
        else if (idx <= lastBuiltinIdx) problems.push(`${pfx} built-in "${env.id}" is out of fixed order`);
        lastBuiltinIdx = idx;
      } else if (isCustom) {
        seenCustom = true;
        if (lastCustomId !== null && asciiCompare(lastCustomId, env.id) > 0) {
          problems.push(`${pfx} custom environment "${env.id}" is out of sorted order after "${lastCustomId}"`);
        }
        lastCustomId = env.id;
      }

      if (!isNonEmptyString(env.label)) problems.push(`${pfx}.label must be a non-empty string`);
      else if (env.label.length > 120) problems.push(`${pfx}.label exceeds 120 characters`);

      if (!ENV_STATUSES.has(env.status)) {
        problems.push(`${pfx}.status "${env.status}" is invalid`);
      } else {
        if (env.status === 'unreadable' || env.status === 'not-read') {
          if (!isNonEmptyString(env.reason)) problems.push(`${pfx}.reason is required for status "${env.status}"`);
          else if (env.reason.length > 200) problems.push(`${pfx}.reason exceeds 200 characters`);
        } else if (env.reason !== null) {
          if (!isNonEmptyString(env.reason) || env.reason.length > 200) {
            problems.push(`${pfx}.reason must be null or a string <= 200 chars`);
          }
        }
      }

      if (typeof env.custom !== 'boolean') {
        problems.push(`${pfx}.custom must be a boolean`);
      } else if (env.custom !== isCustom) {
        problems.push(`${pfx}.custom (${env.custom}) disagrees with id "${env.id}"`);
      }

      if (env.status === 'absent' || env.status === 'not-read') {
        if (env.nodeId !== null) problems.push(`${pfx}.nodeId must be null when status is "${env.status}"`);
      } else if (env.status === 'present' || env.status === 'unreadable') {
        if (env.nodeId !== `env:${env.id}`) {
          problems.push(`${pfx}.nodeId must be "env:${env.id}", got ${JSON.stringify(env.nodeId)}`);
        }
      }
    });
  }

  // Projects
  const projectIds = new Set();
  if (Array.isArray(graph.projects)) {
    graph.projects.forEach((proj, i) => {
      const pfx = `projects[${i}]`;
      if (!isPlainObject(proj)) { problems.push(`${pfx} must be an object`); return; }
      if (!PROJECT_ID_RE.test(proj.id || '')) problems.push(`${pfx}.id "${proj.id}" is invalid`);
      else if (projectIds.has(proj.id)) problems.push(`${pfx}.id "${proj.id}" is duplicated`);
      else projectIds.add(proj.id);

      if (!isNonEmptyString(proj.label)) problems.push(`${pfx}.label must be a non-empty string`);
      else if (proj.label.length > 120) problems.push(`${pfx}.label exceeds 120 characters`);

      if (!isNonEmptyString(proj.display)) problems.push(`${pfx}.display must be a non-empty string`);
      if (proj.repo !== null && !REPO_ID_RE.test(proj.repo || '')) {
        problems.push(`${pfx}.repo "${proj.repo}" must be null or repo:<16 hex>`);
      }
    });
    checkSortedById(graph.projects, 'projects', problems);
  }

  // Nodes
  const nodeMap = new Map();
  if (Array.isArray(graph.nodes)) {
    graph.nodes.forEach((node, i) => {
      const pfx = `nodes[${i}]`;
      if (!isPlainObject(node)) { problems.push(`${pfx} must be an object`); return; }

      if (!NODE_KINDS.has(node.kind)) {
        problems.push(`${pfx}.kind "${node.kind}" is invalid`);
      }
      if (!isNonEmptyString(node.id)) {
        problems.push(`${pfx}.id must be a non-empty string`);
      } else {
        if (NODE_KINDS.has(node.kind) && !validNodeId(node.kind, node.id)) {
          problems.push(`${pfx}.id "${node.id}" does not match format for kind "${node.kind}"`);
        }
        if (nodeMap.has(node.id)) problems.push(`${pfx}.id "${node.id}" is duplicated`);
        else nodeMap.set(node.id, node);
      }

      if (!isNonEmptyString(node.label)) problems.push(`${pfx}.label must be a non-empty string`);
      else if (node.label.length > 120) problems.push(`${pfx}.label exceeds 120 characters`);

      if (typeof node.sublabel !== 'string') problems.push(`${pfx}.sublabel must be a string`);
      else if (node.sublabel.length > 120) problems.push(`${pfx}.sublabel exceeds 120 characters`);

      if (node.environment !== null && !envMap.has(node.environment)) {
        problems.push(`${pfx}.environment "${node.environment}" is not in environments`);
      }

      if (!NODE_SCOPES.has(node.scope)) {
        problems.push(`${pfx}.scope "${node.scope}" is invalid`);
      } else if (node.scope === 'project') {
        if (!projectIds.has(node.projectId)) {
          problems.push(`${pfx}.projectId "${node.projectId}" must reference a project when scope is "project"`);
        }
      } else if (node.projectId !== null) {
        problems.push(`${pfx}.projectId must be null when scope is "${node.scope}"`);
      }

      if (!NODE_STATUSES.has(node.status)) {
        problems.push(`${pfx}.status "${node.status}" is invalid`);
      } else if (node.status === 'ok') {
        if (node.reason !== null) problems.push(`${pfx}.reason must be null when status is "ok"`);
      } else {
        if (!isNonEmptyString(node.reason)) problems.push(`${pfx}.reason is required when status is "${node.status}"`);
        else if (node.reason.length > 200) problems.push(`${pfx}.reason exceeds 200 characters`);
      }

      // source
      if (!isPlainObject(node.source)) {
        problems.push(`${pfx}.source must be an object`);
      } else {
        if (node.source.display !== null && !isNonEmptyString(node.source.display)) {
          problems.push(`${pfx}.source.display must be null or a non-empty string`);
        }
        if (node.source.path !== null && (!isNonEmptyString(node.source.path) || !node.source.path.startsWith('/'))) {
          problems.push(`${pfx}.source.path must be null or an absolute path`);
        }
        if (!isNullOrPosInt(node.source.line)) {
          problems.push(`${pfx}.source.line must be null or a positive integer`);
        }
      }

      // open
      if (node.open !== null) {
        if (!isPlainObject(node.open)) {
          problems.push(`${pfx}.open must be null or an object`);
        } else if (node.open.view === 'file') {
          if (!isNonEmptyString(node.open.path) || Object.keys(node.open).length !== 2) {
            problems.push(`${pfx}.open for view "file" must have only view and path`);
          }
        } else if (node.open.view === 'role') {
          if (!isNonEmptyString(node.open.name) || Object.keys(node.open).length !== 2) {
            problems.push(`${pfx}.open for view "role" must have only view and name`);
          }
        } else if (node.open.view === 'pack') {
          if (!isNonEmptyString(node.open.id) || Object.keys(node.open).length !== 2) {
            problems.push(`${pfx}.open for view "pack" must have only view and id`);
          }
        } else if (node.open.view === 'tools') {
          if (!OPEN_TOOLS_TABS.has(node.open.tab) || Object.keys(node.open).length !== 2) {
            problems.push(`${pfx}.open for view "tools" must have only view and valid tab`);
          }
        } else {
          problems.push(`${pfx}.open.view "${node.open.view}" is invalid`);
        }
      }

      // facts
      if (!isPlainObject(node.facts)) {
        problems.push(`${pfx}.facts must be a plain object`);
      } else {
        for (const [k, v] of Object.entries(node.facts)) {
          if (!FACTS_KEYS.has(k)) {
            problems.push(`${pfx}.facts has disallowed key "${k}"`);
            continue;
          }
          if (k === 'description') {
            if (typeof v !== 'string' || v.length > 200) problems.push(`${pfx}.facts.description must be a string <= 200 chars`);
          } else if (k === 'matcher') {
            if (typeof v !== 'string' || v.length > 120) problems.push(`${pfx}.facts.matcher must be a string <= 120 chars`);
          } else if (k === 'harnessLabel') {
            if (!isNonEmptyString(v) || v.length > 120) problems.push(`${pfx}.facts.harnessLabel must be a non-empty string <= 120 chars`);
          } else if (k === 'transport') {
            if (!TRANSPORTS.has(v)) problems.push(`${pfx}.facts.transport "${v}" is invalid`);
          } else if (k === 'event' || k === 'script') {
            if (!isNonEmptyString(v)) problems.push(`${pfx}.facts.${k} must be a non-empty string`);
          } else if (k === 'version' || k === 'installedVersion') {
            if (v !== null && !isNonEmptyString(v)) problems.push(`${pfx}.facts.${k} must be null or a non-empty string`);
          } else if (k === 'count') {
            if (!Number.isInteger(v) || v < 0) problems.push(`${pfx}.facts.count must be a non-negative integer`);
          } else if (k === 'members') {
            if (!Array.isArray(v)) {
              problems.push(`${pfx}.facts.members must be an array`);
            } else {
              v.forEach((m, mi) => {
                if (!isPlainObject(m) || !isNonEmptyString(m.family)
                  || (m.model !== null && typeof m.model !== 'string')
                  || typeof m.effort !== 'string') {
                  problems.push(`${pfx}.facts.members[${mi}] must have family, model and effort`);
                }
              });
            }
          }
        }
      }

      // unresolved
      if (!Array.isArray(node.unresolved)) {
        problems.push(`${pfx}.unresolved must be an array`);
      } else {
        node.unresolved.forEach((u, ui) => {
          const upfx = `${pfx}.unresolved[${ui}]`;
          if (!isPlainObject(u)) { problems.push(`${upfx} must be an object`); return; }
          if (!isNonEmptyString(u.label) || u.label.length > 120) {
            problems.push(`${upfx}.label must be a non-empty string <= 120 chars`);
          }
          if (!UNRESOLVED_KINDS.has(u.kind)) {
            problems.push(`${upfx}.kind "${u.kind}" is invalid`);
          }
          if (!isPlainObject(u.evidence) || !isNonEmptyString(u.evidence.display) || !isNullOrPosInt(u.evidence.line)) {
            problems.push(`${upfx}.evidence must have display and null/positive-int line`);
          }
        });
      }
    });
    checkSortedById(graph.nodes, 'nodes', problems);
  }

  // Environment <-> nodeId consistency
  for (const env of envMap.values()) {
    if (env.nodeId !== null) {
      const node = nodeMap.get(env.nodeId);
      if (!node) problems.push(`environment "${env.id}" nodeId "${env.nodeId}" has no matching node`);
      else if (node.kind !== 'environment') problems.push(`environment "${env.id}" nodeId "${env.nodeId}" points to kind "${node.kind}"`);
      else if (node.environment !== env.id) problems.push(`environment node "${node.id}" has environment "${node.environment}"`);
    }
  }
  for (const node of nodeMap.values()) {
    if (node.kind === 'environment') {
      const env = envMap.get(node.environment);
      if (!env || env.nodeId !== node.id) {
        problems.push(`environment node "${node.id}" is not referenced by environments`);
      }
    }
  }

  // Edges
  const edgeIds = new Set();
  if (Array.isArray(graph.edges)) {
    graph.edges.forEach((edge, i) => {
      const pfx = `edges[${i}]`;
      if (!isPlainObject(edge)) { problems.push(`${pfx} must be an object`); return; }

      const rule = EDGE_RULES[edge.kind];
      if (!rule) problems.push(`${pfx}.kind "${edge.kind}" is invalid`);

      const expectedId = `${edge.kind}:${edge.from}>${edge.to}`;
      if (edge.id !== expectedId) {
        problems.push(`${pfx}.id "${edge.id}" must equal "${expectedId}"`);
      }
      if (edgeIds.has(edge.id)) problems.push(`${pfx}.id "${edge.id}" is duplicated`);
      else edgeIds.add(edge.id);

      const fromNode = nodeMap.get(edge.from);
      const toNode = nodeMap.get(edge.to);
      if (!fromNode) problems.push(`${pfx}.from "${edge.from}" does not exist in nodes`);
      if (!toNode) problems.push(`${pfx}.to "${edge.to}" does not exist in nodes`);

      if (rule) {
        if (!rule.certainty.has(edge.certainty)) {
          problems.push(`${pfx}.certainty "${edge.certainty}" is invalid for kind "${edge.kind}"`);
        }
        if (fromNode && !rule.from.has(fromNode.kind)) {
          problems.push(`${pfx}.from kind "${fromNode.kind}" is invalid for edge kind "${edge.kind}"`);
        }
        if (toNode && !rule.to.has(toNode.kind)) {
          problems.push(`${pfx}.to kind "${toNode.kind}" is invalid for edge kind "${edge.kind}"`);
        }
      }

      if (!isPlainObject(edge.evidence)) {
        problems.push(`${pfx}.evidence must be an object`);
      } else {
        if (!isNonEmptyString(edge.evidence.display)) problems.push(`${pfx}.evidence.display must be a non-empty string`);
        if (!isNullOrPosInt(edge.evidence.line)) problems.push(`${pfx}.evidence.line must be null or a positive integer`);
        if (!isNonEmptyString(edge.evidence.note)) problems.push(`${pfx}.evidence.note must be a non-empty string`);
        else if (edge.evidence.note.length > 200) problems.push(`${pfx}.evidence.note exceeds 200 characters`);
      }
    });
    checkSortedById(graph.edges, 'edges', problems);
  }

  // Coverage
  if (Array.isArray(graph.coverage)) {
    graph.coverage.forEach((row, i) => {
      const pfx = `coverage[${i}]`;
      if (!isPlainObject(row)) { problems.push(`${pfx} must be an object`); return; }
      if (!envMap.has(row.environment)) problems.push(`${pfx}.environment "${row.environment}" is not in environments`);
      if (!NODE_KINDS.has(row.kind) || row.kind === 'environment') problems.push(`${pfx}.kind "${row.kind}" is invalid`);
      if (!COVERAGE_LEVELS.has(row.level)) problems.push(`${pfx}.level "${row.level}" is invalid`);
      if (!isNonEmptyString(row.note)) problems.push(`${pfx}.note must be a non-empty string`);
      else if (row.note.length > 200) problems.push(`${pfx}.note exceeds 200 characters`);
    });
  }

  return problems;
}
