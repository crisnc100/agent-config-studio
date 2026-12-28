/* Agent Config Studio — the Harness page's Map tab: the setup on this machine as cards and links */

/**
 * Loaded before harness-view.js and app.js; uses their helpers (el, api, store, S, HV, hvPaint) at call time only.
 * Everything drawn comes from one GET /api/harness/map per page open (builds/harness-map/contract.md); the map
 * writes nothing but card positions and zoom, kept per browser in localStorage.
 *
 * The hm* functions above the "page" line are pure: they take plain data and return plain data, so tests reach
 * them without a page. Card positions are in board units; the board is drawn at `translate(x, y) scale(zoom)`
 * inside the viewport, so a screen point s maps to the board point (s - pan) / zoom.
 */

const HM_CARD = { w: 196, h: 60 };
const HM_GAP = { x: 40, y: 14, lane: 44, head: 30 };
// Cards per column in a lane before the lane wraps into another column.
const HM_ROWS = 5;
// A6: a kind group collapses above 12 cards; project groups start collapsed above 6.
const HM_KIND_GROUP_MAX = 12;
const HM_PROJECT_GROUP_MAX = 6;
const HM_MAX_SAVED = 2000;
// The buttons and wheel stop at `min`; Fit may go down to `fitMin` so a large expanded map still fits in view.
const HM_ZOOM = { min: 0.25, max: 2.5, step: 1.2, fitMax: 1.25, fitMin: 0.05 };
// Layouts other than the unfiltered default keep their own dragged positions; only the newest few are kept.
const HM_MAX_LAYOUTS = 20;
// `base` names the layout the `positions` entry belongs to, so a graph whose default layout changes (a group crossing
// its collapse threshold) can file those positions under their own layout instead of losing them.
const HM_KEYS = { positions: 'acs.harnessMap.positions', layouts: 'acs.harnessMap.layouts', base: 'acs.harnessMap.base', view: 'acs.harnessMap.view' };
const HM_KINDS = ['environment', 'instructions', 'skill', 'subagent', 'command', 'hook', 'mcp-server', 'rule', 'settings', 'role', 'pack'];
const HM_WORDS = {
  environment: ['environment', 'environments'], instructions: ['instruction file', 'instruction files'], skill: ['skill', 'skills'],
  subagent: ['subagent', 'subagents'], command: ['command', 'commands'], hook: ['hook', 'hooks'], 'mcp-server': ['MCP server', 'MCP servers'],
  rule: ['rule', 'rules'], settings: ['settings file', 'settings files'], role: ['role', 'roles'], pack: ['pack', 'packs'],
};
const HM_STATUS = { ok: 'ok', missing: 'missing', unreadable: 'unreadable', 'not-read': 'not read', invalid: 'invalid' };
// Icon outlines on a 24-unit grid. Constant markup only: no value from the graph is ever put into it.
const HM_ICONS = {
  environment: 'M4 5h16v11H4z M8 20h8 M12 16v4 M7 9l2.5 2L7 13 M11.5 13h4',
  instructions: 'M6 3h8l4 4v14H6z M14 3v4h4 M9 12h6 M9 16h5',
  skill: 'M12 3l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.3 6.8 19.1l1-5.8L3.5 9.2l5.9-.8z',
  subagent: 'M9 8a3 3 0 1 0 6 0 3 3 0 1 0-6 0 M5 20c.8-3.5 3.6-5.5 7-5.5s6.2 2 7 5.5',
  command: 'M4 5h16v14H4z M7.5 10l2.5 2-2.5 2 M12 14.5h4.5',
  hook: 'M13 3L6 13h5l-1 8 7-10h-5z',
  'mcp-server': 'M9 3v5 M15 3v5 M6 8h12 M7.5 8v3.5a4.5 4.5 0 0 0 9 0V8 M12 16v5',
  rule: 'M4 6h16 M4 12h16 M4 18h10',
  settings: 'M4 7h9 M17 7h3 M4 17h3 M11 17h9 M13 7a2 2 0 1 0 4 0 2 2 0 1 0-4 0 M7 17a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
  role: 'M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z M9 12l2 2 4-4',
  pack: 'M12 3l8 4.5v9L12 21l-8-4.5v-9z M4 7.5l8 4.5 8-4.5 M12 12v9',
  group: 'M4 6h12v10H4z M8 3h12v10',
  project: 'M3 7h7l2 2h9v10H3z',
};
const hmIcon = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${HM_ICONS[k] || HM_ICONS.group}"/></svg>`;
const hmEsc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hmCmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const hmKindIndex = (k) => { const i = HM_KINDS.indexOf(k); return i === -1 ? HM_KINDS.length : i; };
const hmWord = (kind, n = 1) => (HM_WORDS[kind] || [kind, `${kind}s`])[n === 1 ? 0 : 1];
/** A card needs a look when a reference points at nothing, or its status is a problem; `not-read` is a choice, not a problem. */
const hmAttention = (n) => (n.unresolved?.length || 0) > 0 || !(n.status === 'ok' || n.status === 'not-read');

/** Projects that share a `repo` (worktrees and checkouts of one repository) form one group, in the graph's order. */
function hmProjectGroups(graph) {
  const groups = new Map();
  for (const p of graph.projects || []) {
    const key = p.repo || p.id;
    if (!groups.has(key)) groups.set(key, { id: `group:project:${key}`, key, projects: [] });
    groups.get(key).projects.push(p);
  }
  return [...groups.values()].map((g) => {
    const main = [...g.projects].sort((a, b) => (a.display || '').length - (b.display || '').length || hmCmp(a.display || '', b.display || ''))[0];
    return { id: g.id, key: g.key, label: main.label, display: main.display, projectIds: g.projects.map((p) => p.id) };
  });
}

const hmKindGroupId = (n) => `group:kind:${n.kind}:${n.environment ?? 'shared'}:${n.projectId ?? 'global'}`;

/** Every id a saved position may name: each node and each group card the graph can produce, collapsed or not. */
function hmIds(graph) {
  const ids = new Set();
  for (const n of graph.nodes || []) { ids.add(n.id); ids.add(hmKindGroupId(n)); }
  for (const g of hmProjectGroups(graph)) ids.add(g.id);
  return ids;
}

/**
 * The node ids left after the environment and project filters. `env` keeps that environment's items, and a shared
 * item (no environment: roles, packs, a shared skill) only when it links to one of them. `project` is '' for all,
 * 'none' for no project, or a project group id: global and shared items stay, other projects' items go.
 */
function hmFilter(graph, { env = '', project = '' } = {}) {
  const nodes = graph.nodes || [];
  let inProject = null;
  if (project === 'none') inProject = new Set();
  else if (project) inProject = new Set(hmProjectGroups(graph).find((g) => g.id === project)?.projectIds || []);
  const keep = new Set();
  for (const n of nodes) {
    if (inProject && n.projectId && !inProject.has(n.projectId)) continue;
    if (env && n.environment !== env && n.environment != null) continue;
    keep.add(n.id);
  }
  if (env) {
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const linked = new Set();
    for (const e of graph.edges || []) {
      const a = byId.get(e.from), b = byId.get(e.to);
      if (!a || !b || !keep.has(a.id) || !keep.has(b.id)) continue;
      if (a.environment == null && b.environment === env) linked.add(a.id);
      if (b.environment == null && a.environment === env) linked.add(b.id);
    }
    for (const n of nodes) if (n.environment == null && keep.has(n.id) && !linked.has(n.id)) keep.delete(n.id);
  }
  return keep;
}

/** Search: every word of the query appears in the card's label, sublabel, kind, status, path or description. */
function hmMatches(node, query) {
  const words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return false;
  const hay = [node.label, node.sublabel, hmWord(node.kind), node.kind, HM_STATUS[node.status], node.source?.display, node.facts?.description]
    .filter(Boolean).join(' ').toLowerCase();
  return words.every((w) => hay.includes(w));
}

/**
 * What the map shows for a graph and the page's state ({ env, project, query, expanded }): the lanes and their
 * cards (a node, a collapsed kind group or a collapsed project group), and the links between visible cards. A link
 * to a collapsed member goes to its group's card; links folded together are solid only when every one is explicit.
 */
function hmModel(graph, { env = '', project = '', query = '', expanded = new Set() } = {}) {
  const keep = hmFilter(graph, { env, project });
  const nodes = (graph.nodes || []).filter((n) => keep.has(n.id));
  const hitNodes = new Set(query ? nodes.filter((n) => hmMatches(n, query)).map((n) => n.id) : []);
  const envOrder = new Map((graph.environments || []).map((e, i) => [e.id, i]));
  const envLabel = new Map((graph.environments || []).map((e) => [e.id, e.label]));

  const projectGroups = hmProjectGroups(graph);
  const groupOfProject = new Map();
  for (const g of projectGroups) for (const id of g.projectIds) groupOfProject.set(id, g);
  const projectMembers = new Map();
  for (const n of nodes) if (n.projectId) {
    const g = groupOfProject.get(n.projectId) || { id: `group:project:${n.projectId}`, key: n.projectId, label: n.projectId, display: null, projectIds: [n.projectId] };
    if (!groupOfProject.has(n.projectId)) { groupOfProject.set(n.projectId, g); projectGroups.push(g); }
    if (!projectMembers.has(g.id)) projectMembers.set(g.id, []);
    projectMembers.get(g.id).push(n);
  }
  const shownGroups = projectGroups.filter((g) => projectMembers.has(g.id));
  const collapseProjects = shownGroups.length > HM_PROJECT_GROUP_MAX;
  const projectOpen = (g) => !collapseProjects || expanded.has(g.id) || projectMembers.get(g.id).some((n) => hitNodes.has(n.id));

  const kindMembers = new Map();
  for (const n of nodes) { const k = hmKindGroupId(n); if (!kindMembers.has(k)) kindMembers.set(k, []); kindMembers.get(k).push(n); }
  const kindClosed = (k) => kindMembers.get(k).length > HM_KIND_GROUP_MAX && !expanded.has(k) && !kindMembers.get(k).some((n) => hitNodes.has(n.id));

  const cards = new Map();
  const cardOf = new Map();
  const where = (n) => {
    const e = n.environment == null ? 'Shared' : (envLabel.get(n.environment) || n.environment);
    const g = n.projectId ? groupOfProject.get(n.projectId) : null;
    return g ? `${e} · ${g.label}` : e;
  };
  const nodeCard = (n) => ({ id: n.id, type: 'node', kind: n.kind, label: n.label, sublabel: n.sublabel || '', node: n, members: [n.id], attention: hmAttention(n), hit: hitNodes.has(n.id) });
  const groupCard = (id, members, fields) => ({ id, members: members.map((n) => n.id), attention: members.some(hmAttention), hit: false, ...fields });

  const laneItems = (list) => {
    const items = [];
    for (const n of list) {
      const k = hmKindGroupId(n);
      if (kindClosed(k)) {
        cardOf.set(n.id, k);
        if (cards.has(k)) continue;
        const members = kindMembers.get(k);
        const c = groupCard(k, members, { type: 'kind-group', kind: n.kind, label: `${members.length} ${hmWord(n.kind, members.length)}`, sublabel: where(n) });
        cards.set(k, c);
        items.push(c);
      } else {
        const c = nodeCard(n);
        cards.set(n.id, c);
        cardOf.set(n.id, n.id);
        items.push(c);
      }
    }
    return items;
  };
  const byKind = (a, b) => hmKindIndex(a.kind) - hmKindIndex(b.kind) || hmCmp(a.label, b.label) || hmCmp(a.id, b.id);
  const byEnvKind = (a, b) => (envOrder.get(a.environment) ?? 999) - (envOrder.get(b.environment) ?? 999) || hmCmp(a.environment ?? '', b.environment ?? '') || byKind(a, b);

  const lanes = [];
  const envIds = [...(graph.environments || []).map((e) => e.id)];
  for (const n of nodes) if (n.environment != null && !envIds.includes(n.environment)) envIds.push(n.environment);
  for (const id of envIds) {
    const list = nodes.filter((n) => n.environment === id && !n.projectId).sort(byKind);
    if (list.length) lanes.push({ id: `lane:env:${id}`, label: envLabel.get(id) || id, sub: '', root: list[0].kind === 'environment', items: laneItems(list) });
  }
  const shared = nodes.filter((n) => n.environment == null && !n.projectId).sort(byKind);
  if (shared.length) lanes.push({ id: 'lane:shared', label: 'Shared', sub: 'used by more than one tool, or by ACS itself', root: false, items: laneItems(shared) });
  const closedProjects = [];
  for (const g of shownGroups) {
    const members = projectMembers.get(g.id);
    if (projectOpen(g)) {
      const n = g.projectIds.length;
      lanes.push({ id: `lane:${g.id}`, label: g.label, sub: [g.display, n > 1 ? `${n} checkouts` : ''].filter(Boolean).join(' · '), root: false, items: laneItems([...members].sort(byEnvKind)) });
    } else {
      for (const m of members) cardOf.set(m.id, g.id);
      const n = g.projectIds.length;
      const c = groupCard(g.id, members, { type: 'project-group', kind: 'project', label: g.label,
        sublabel: [`${members.length} ${members.length === 1 ? 'item' : 'items'}`, n > 1 ? `${n} checkouts` : ''].filter(Boolean).join(' · ') });
      cards.set(g.id, c);
      closedProjects.push(c);
    }
  }
  if (closedProjects.length) lanes.push({ id: 'lane:projects', label: 'Projects', sub: 'select one to open it', root: false, items: closedProjects });

  const edges = new Map();
  for (const e of graph.edges || []) {
    const a = cardOf.get(e.from), b = cardOf.get(e.to);
    if (!a || !b || a === b) continue;
    const key = `${a}>${b}`;
    const prev = edges.get(key);
    if (prev) { prev.ids.push(e.id); if (e.certainty !== 'explicit') prev.certainty = 'conditional'; continue; }
    edges.set(key, { id: key, from: a, to: b, certainty: e.certainty === 'explicit' ? 'explicit' : 'conditional', ids: [e.id] });
  }
  return { lanes, cards, cardOf, edges: [...edges.values()], hits: new Set([...hitNodes].filter((id) => cards.has(id))), query: String(query || '').trim() };
}

/**
 * Where each card sits, before anything was dragged: lanes stacked top to bottom, a lane's root (its environment)
 * in column 0, the rest in columns of HM_ROWS from column 1. Every card gets its own cell, so no two overlap.
 */
function hmLayout(model) {
  const pos = {};
  const lanes = [];
  const colW = HM_CARD.w + HM_GAP.x, rowH = HM_CARD.h + HM_GAP.y;
  let y = 0, width = 0;
  for (const lane of model.lanes) {
    const top = y + HM_GAP.head;
    lanes.push({ id: lane.id, label: lane.label, sub: lane.sub, x: 0, y });
    let rest = 0;
    lane.items.forEach((card, i) => {
      if (i === 0 && lane.root) { pos[card.id] = { x: 0, y: top }; return; }
      const col = 1 + Math.floor(rest / HM_ROWS), row = rest % HM_ROWS;
      rest++;
      pos[card.id] = { x: col * colW, y: top + row * rowH };
      width = Math.max(width, col * colW + HM_CARD.w);
    });
    width = Math.max(width, HM_CARD.w);
    const rows = Math.max(1, Math.min(HM_ROWS, rest));
    y = top + rows * rowH - HM_GAP.y + HM_GAP.lane;
  }
  return { pos, lanes, width, height: Math.max(0, y - HM_GAP.lane) };
}

/** The box around cards at the given positions, or null when there are none. */
function hmBounds(points) {
  const list = Object.values(points);
  if (!list.length) return null;
  const x0 = Math.min(...list.map((p) => p.x)), y0 = Math.min(...list.map((p) => p.y));
  const x1 = Math.max(...list.map((p) => p.x + HM_CARD.w)), y1 = Math.max(...list.map((p) => p.y + HM_CARD.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** A point on the viewport (relative to its top-left corner) as a point on the board. */
const hmToBoard = (view, sx, sy) => ({ x: (sx - view.x) / view.zoom, y: (sy - view.y) / view.zoom });
const hmToScreen = (view, bx, by) => ({ x: bx * view.zoom + view.x, y: by * view.zoom + view.y });
/** Zoom to `zoom`, keeping the board point under the viewport point (sx, sy) where it is. */
function hmZoomAt(view, sx, sy, zoom) {
  // Below the manual floor (after a Fit), zooming out holds where it is and zooming in still works.
  const floor = Math.max(HM_ZOOM.fitMin, Math.min(HM_ZOOM.min, view.zoom));
  const z = Math.min(HM_ZOOM.max, Math.max(floor, Number.isFinite(zoom) ? zoom : 1));
  const b = hmToBoard(view, sx, sy);
  return { zoom: z, x: sx - b.x * z, y: sy - b.y * z };
}
/** The view that frames `bounds` in a viewport of w × h with `pad` around it, between HM_ZOOM.fitMin and HM_ZOOM.fitMax. */
function hmFit(bounds, w, h, pad = 32) {
  if (!bounds) return { zoom: 1, x: pad, y: pad };
  const z = Math.max(HM_ZOOM.fitMin, Math.min((w - 2 * pad) / Math.max(1, bounds.w), (h - 2 * pad) / Math.max(1, bounds.h), HM_ZOOM.fitMax));
  return { zoom: z, x: (w - bounds.w * z) / 2 - bounds.x * z, y: (h - bounds.h * z) / 2 - bounds.y * z };
}

/** Saved positions from storage: only ids the graph can still show, only finite numbers, at most `max`, newest kept. */
function hmLoadPositions(raw, validIds, max = HM_MAX_SAVED) {
  let saved;
  try { saved = JSON.parse(raw || '{}'); } catch { return {}; }
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return {};
  const out = {};
  const ok = Object.entries(saved).filter(([id, p]) => validIds.has(id) && p && Number.isFinite(p.x) && Number.isFinite(p.y));
  for (const [id, p] of ok.slice(-max)) out[id] = { x: p.x, y: p.y };
  return out;
}
/** Positions as stored: the last `max` moved, rounded to a tenth of a unit. */
function hmSavePositions(positions, max = HM_MAX_SAVED) {
  const out = {};
  for (const [id, p] of Object.entries(positions).slice(-max)) out[id] = { x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 };
  return JSON.stringify(out);
}
function hmLoadView(raw) {
  let v;
  try { v = JSON.parse(raw || 'null'); } catch { return null; }
  if (!v || !Number.isFinite(v.zoom) || !Number.isFinite(v.x) || !Number.isFinite(v.y)) return null;
  return { zoom: Math.min(HM_ZOOM.max, Math.max(HM_ZOOM.fitMin, v.zoom)), x: v.x, y: v.y };
}

/**
 * Which layout dragged positions belong to: the filters and the groups left closed. A position dragged in one layout
 * is never applied in another, where the auto layout puts different cards around it.
 */
function hmLayoutKey(model, env = '', project = '') {
  const closed = [...model.cards.values()].filter((c) => c.type !== 'node').map((c) => c.id).sort();
  return JSON.stringify([env || '', project || '', closed]);
}

const HM_DIRS = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] };
/** The card nearest `from` in an arrow's direction, by card centres; off-axis distance counts double. Null when none lies that way. */
function hmNearest(from, points, key) {
  const d = HM_DIRS[key];
  if (!d || !from) return null;
  const cx = from.x + HM_CARD.w / 2, cy = from.y + HM_CARD.h / 2;
  let best = null, score = Infinity;
  for (const [id, p] of Object.entries(points)) {
    const dx = p.x + HM_CARD.w / 2 - cx, dy = p.y + HM_CARD.h / 2 - cy;
    const along = dx * d[0] + dy * d[1];
    if (along <= 0.5) continue;
    const s = along + 2 * Math.abs(dx * d[1] - dy * d[0]);
    if (s < score) { score = s; best = id; }
  }
  return best;
}

const hmN = (v) => String(Math.round(v * 10) / 10);
/** A link from card a to card b: out of a's side or bottom, into b's, with where its end dot and arrowhead go. */
function hmEdgePath(a, b) {
  const ax = a.x + HM_CARD.w / 2, ay = a.y + HM_CARD.h / 2, bx = b.x + HM_CARD.w / 2, by = b.y + HM_CARD.h / 2;
  const dx = bx - ax, dy = by - ay;
  if (Math.abs(dx) > HM_CARD.w) {
    const sg = Math.sign(dx);
    const s = { x: ax + sg * HM_CARD.w / 2, y: ay }, e = { x: bx - sg * HM_CARD.w / 2, y: by }, m = (s.x + e.x) / 2;
    return { d: `M${hmN(s.x)} ${hmN(s.y)}C${hmN(m)} ${hmN(s.y)} ${hmN(m)} ${hmN(e.y)} ${hmN(e.x)} ${hmN(e.y)}`, start: s, end: e, angle: sg > 0 ? 0 : 180 };
  }
  const sg = dy < 0 ? -1 : 1;
  const s = { x: ax, y: ay + sg * HM_CARD.h / 2 }, e = { x: bx, y: by - sg * HM_CARD.h / 2 }, m = (s.y + e.y) / 2;
  return { d: `M${hmN(s.x)} ${hmN(s.y)}C${hmN(s.x)} ${hmN(m)} ${hmN(e.x)} ${hmN(m)} ${hmN(e.x)} ${hmN(e.y)}`, start: s, end: e, angle: sg > 0 ? 90 : -90 };
}
/** One link as SVG markup. Colours come from the stylesheet's classes; every value is escaped. */
function hmEdgeMarkup(edge, a, b, cls = '') {
  const p = hmEdgePath(a, b);
  const dash = edge.certainty === 'explicit' ? '' : ' stroke-dasharray="5 4"';
  return `<g class="hm-edge ${edge.certainty}${cls ? ` ${cls}` : ''}" data-edge="${hmEsc(edge.id)}" data-from="${hmEsc(edge.from)}" data-to="${hmEsc(edge.to)}">`
    + `<path class="hm-line" d="${p.d}"${dash}/>`
    + `<circle class="hm-dot" cx="${hmN(p.start.x)}" cy="${hmN(p.start.y)}" r="2.6"/>`
    + `<path class="hm-arrow" transform="translate(${hmN(p.end.x)} ${hmN(p.end.y)}) rotate(${p.angle})" d="M-7 -4L-1 0L-7 4"/></g>`;
}

/** A card's accessible name: label, kind and status, then what needs a look. */
function hmName(card) {
  if (card.type === 'node') {
    const n = card.node;
    const u = n.unresolved?.length || 0;
    return [card.label, hmWord(n.kind), HM_STATUS[n.status] || n.status, u ? `${u} unresolved ${u === 1 ? 'reference' : 'references'}` : ''].filter(Boolean).join(', ');
  }
  const what = card.type === 'project-group' ? `project, ${card.sublabel}` : `group in ${card.sublabel}`;
  return [card.label, what, card.attention ? 'needs attention' : 'ok', 'collapsed'].join(', ');
}

/* ── page ────────────────────────────────────────────────────────────── */

/**
 * The Map tab's state for one page open. `layouts` holds dragged positions (saved) per layout key, `baseKey` is the
 * unfiltered default layout's, and `pos` is the current layout's entry in `layouts`; `at` is where every visible card
 * is drawn now, and `els` its button by card id. `view` is the pan and zoom, null until the map is first framed.
 * `onSelect(node | null)` is the hook a panel that explains the selected card attaches to.
 */
const HM = {
  gen: 0, requested: false, graph: null, error: null, model: null, layout: null,
  env: '', project: '', query: '', expanded: new Set(), layouts: {}, baseKey: null, pos: {}, at: {}, els: new Map(), view: null,
  selected: null, current: null, drag: null, suppressClick: false, keyed: false, refs: null, group: null, onSelect: hmInspect,
};

/** A new page open: forget the last graph so the tab reads it once more when shown. */
function hmOpen(gen) {
  Object.assign(HM, { gen, requested: false, graph: null, error: null, model: null, layout: null, env: '', project: '', query: '',
    expanded: new Set(), layouts: {}, baseKey: null, pos: {}, at: {}, els: new Map(), view: null, selected: null, group: null, current: null, drag: null, refs: null });
}

async function hmFetch() {
  HM.requested = true;
  const gen = HM.gen;
  let graph = null, error = null;
  try { graph = await api('GET', '/api/harness/map'); } catch (e) { error = e.message || 'no answer'; }
  if (gen !== HM.gen) return;
  if (!error && (!graph || !Array.isArray(graph.nodes) || !Array.isArray(graph.edges))) error = 'the answer was not a map';
  HM.graph = error ? null : graph;
  HM.error = error;
  if (HM.graph) hmRestore();
  if (S.view !== 'harness' || HV.tab !== 'map') return;
  // The repaint replaces the tab buttons; the one that had focus while the map loaded gets it back.
  const tab = document.activeElement?.dataset?.tab;
  hvPaint();
  if (tab) document.getElementById('content')?.querySelector(`[data-tab="${tab}"]`)?.focus();
}

/**
 * Saved positions and zoom for this graph. Ids the graph no longer has are pruned, except from a partial answer:
 * there a missing id may only be one discovery did not reach, and a later complete answer shows it again.
 */
function hmRestore() {
  const ids = HM.graph.partial ? { has: () => true } : hmIds(HM.graph);
  const model = hmModel(HM.graph, {});
  HM.baseKey = hmLayoutKey(model);
  const raw = store.get(HM_KEYS.positions);
  const stored = store.get(HM_KEYS.base);
  HM.layouts = {};
  let others = null;
  try { others = JSON.parse(store.get(HM_KEYS.layouts) || 'null'); } catch { others = null; }
  if (others && typeof others === 'object' && !Array.isArray(others)) {
    for (const [key, list] of Object.entries(others)) {
      if (key === stored || !list || typeof list !== 'object') continue;
      const pos = hmLoadPositions(JSON.stringify(list), ids);
      if (Object.keys(pos).length) HM.layouts[key] = pos;
    }
  }
  const defaults = hmLoadPositions(raw, ids);
  // Legacy positions have no layout key. A saved member hidden by a group tells us that group was open.
  const expanded = new Set();
  if (!stored) {
    for (const n of HM.graph.nodes) {
      const group = model.cardOf.get(n.id);
      if (defaults[n.id] && group && group !== n.id) {
        expanded.add(group);
        expanded.add(hmKindGroupId(n));
      }
    }
  }
  let mine, moved = true;
  if (stored && stored !== HM.baseKey) {
    // The old default layout becomes one of the others; the new default takes what was saved under its key, if anything.
    if (Object.keys(defaults).length) HM.layouts[stored] = defaults;
    mine = HM.layouts[HM.baseKey] || {};
  } else if (expanded.size) {
    const key = hmLayoutKey(hmModel(HM.graph, { expanded }));
    HM.layouts[key] = { ...defaults, ...HM.layouts[key] };
    mine = HM.layouts[HM.baseKey] || {};
  } else if (!stored && HM.layouts[HM.baseKey]) {
    // Storage from before the base key was kept, with a layout saved under today's default key: that layout was not the
    // default when it was saved, so the default positions belonged to another layout, which can no longer be named.
    // The explicitly saved layout is the one kept.
    mine = HM.layouts[HM.baseKey];
  } else {
    // Positions saved before the base key was kept, with nothing saved under today's key, belong to today's default.
    mine = defaults;
    moved = false;
  }
  delete HM.layouts[HM.baseKey];
  HM.layouts = { [HM.baseKey]: mine, ...HM.layouts };
  HM.pos = HM.layouts[HM.baseKey];
  if (!HM.graph.partial) {
    const kept = hmSavePositions(HM.pos);
    if ((raw && raw !== kept) || moved) store.set(HM_KEYS.positions, kept);
    store.set(HM_KEYS.base, HM.baseKey);
    if (store.get(HM_KEYS.layouts) || moved) hmSaveLayouts();
  }
  HM.view = hmLoadView(store.get(HM_KEYS.view));
}

function hmSaveLayouts() {
  const out = {};
  for (const [key, pos] of Object.entries(HM.layouts).filter(([k, pos]) => k !== HM.baseKey && Object.keys(pos).length).slice(-HM_MAX_LAYOUTS)) {
    out[key] = JSON.parse(hmSavePositions(pos));
  }
  store.set(HM_KEYS.layouts, Object.keys(out).length ? JSON.stringify(out) : '');
}
/** Saves the current layout's positions: the default layout under its own key, as before; any other with the rest. */
function hmSavePos() {
  // A partial load defers the default swap until the first edit, which may be in a filtered layout.
  const swap = HM.graph.partial && store.get(HM_KEYS.base) !== HM.baseKey;
  const other = HM.key != null && HM.key !== HM.baseKey;
  if (other) {
    // Kept newest last, so the cap drops the layout used longest ago.
    const pos = HM.layouts[HM.key];
    delete HM.layouts[HM.key];
    HM.layouts[HM.key] = pos;
  }
  if (other || swap) hmSaveLayouts();
  if (!other || swap) store.set(HM_KEYS.positions, hmSavePositions(HM.layouts[HM.baseKey] || {}));
  store.set(HM_KEYS.base, HM.baseKey);
}
const hmSaveView = () => { if (HM.view) store.set(HM_KEYS.view, JSON.stringify({ zoom: HM.view.zoom, x: Math.round(HM.view.x), y: Math.round(HM.view.y) })); };

/** The Map tab's panel. Asks the server the first time it is shown in a page open; later shows draw from what came back. */
function hmPanel() {
  const sec = el('section', 'hm');
  sec.dataset.part = 'map';
  HM.refs = null;
  if (!HM.requested) hmFetch();
  if (HM.error) {
    sec.appendChild(el('div', 'notice error', `Could not read the map of your setup: ${HM.error}. The other tabs still work.`));
    return sec;
  }
  if (!HM.graph) {
    const wait = el('div', 'scope-sub hm-wait');
    wait.appendChild(el('span', 'spinner'));
    wait.appendChild(document.createTextNode(' finding what is set up on this machine…'));
    sec.appendChild(wait);
    return sec;
  }
  const g = HM.graph;
  if (g.partial || g.warnings?.length) {
    const n = el('div', `notice warn ${g.partial ? 'hm-partial' : 'hm-warnings'}`,
      g.partial ? 'Only part of your setup is shown: discovery stopped early.' : 'Some of your setup could not be read, so it may be missing here:');
    if (g.warnings?.length) { const ul = el('ul', 'hv-list'); for (const w of g.warnings) ul.appendChild(el('li', null, w)); n.appendChild(ul); }
    sec.appendChild(n);
  }
  if (!g.nodes.length) {
    sec.appendChild(hmEmptyState(g));
    return sec;
  }
  sec.appendChild(hmStage(g));
  sec.appendChild(hmLegend());
  const envs = hmEnvNote(g);
  if (envs) sec.appendChild(envs);
  sec.addEventListener('keydown', hmShortcut);
  return sec;
}

/** Environments the map has nothing from, said so instead of drawn empty. */
function hmEnvNote(g) {
  const absent = (g.environments || []).filter((e) => e.status === 'absent').map((e) => e.label);
  const notRead = (g.environments || []).filter((e) => e.status === 'not-read');
  const unreadable = (g.environments || []).filter((e) => e.status === 'unreadable');
  const coverage = hmCoverageLines(g);
  if (!absent.length && !notRead.length && !unreadable.length && !coverage.length) return null;
  const box = el('div', 'hm-envs');
  if (absent.length) box.appendChild(el('div', null, `Not set up on this machine: ${absent.join(', ')}.`));
  for (const e of notRead) box.appendChild(el('div', null, `Not read: ${e.label}${e.reason ? ` — ${e.reason}` : ''}.`));
  for (const e of unreadable) box.appendChild(el('div', null, `Could not be read: ${e.label}${e.reason ? ` — ${e.reason}` : ''}.`));
  if (coverage.length) {
    const cov = el('div', 'hm-coverage');
    cov.appendChild(el('div', null, 'Not looked at, so nothing shown is not proof there is none:'));
    for (const c of coverage) {
      const line = el('div', 'hm-coverage-line', c.text);
      line.title = c.notes;
      cov.appendChild(line);
    }
    box.appendChild(cov);
  }
  return box;
}

/** Per present environment, the kinds ACS reads only partly or not at all, e.g. "Codex: subagents not read; MCP servers partly read". */
function hmCoverageLines(g) {
  const out = [];
  for (const e of (g.environments || []).filter((x) => x.status === 'present')) {
    const rows = (g.coverage || []).filter((c) => c.environment === e.id && (c.level === 'not-read' || c.level === 'partial'))
      .sort((a, b) => hmKindIndex(a.kind) - hmKindIndex(b.kind));
    if (!rows.length) continue;
    const parts = rows.map((c) => `${hmWord(c.kind, 2)} ${c.level === 'partial' ? 'partly read' : 'not read'}`);
    out.push({ env: e.id, text: `${e.label}: ${parts.join('; ')}.`, notes: rows.map((c) => c.note).filter(Boolean).join(' · ') });
  }
  return out;
}

function hmEmptyState(g) {
  const box = el('div', 'hm-empty');
  box.dataset.part = 'map-empty';
  box.appendChild(el('div', 'hm-empty-title', 'Nothing to map yet'));
  const kinds = [...new Set((g.coverage || []).filter((c) => c.level !== 'not-read').map((c) => c.kind))].sort((a, b) => hmKindIndex(a) - hmKindIndex(b));
  const looked = (g.environments || []).filter((e) => e.status === 'present' || e.status === 'unreadable').map((e) => e.label);
  box.appendChild(el('div', 'hv-empty', `Looked for ${kinds.length ? kinds.map((k) => hmWord(k, 2)).join(', ') : 'instructions, skills and settings'}`
    + ` ${looked.length ? `in ${looked.join(', ')}` : 'in every supported tool’s home folder'} and in the projects inside your folders, and found none.`));
  const envs = hmEnvNote(g);
  if (envs) box.appendChild(envs);
  return box;
}

function hmLegend() {
  const box = el('div', 'hm-legend');
  box.setAttribute('aria-label', 'Map legend');
  box.appendChild(el('span', 'hm-key hm-key-explicit', 'Solid: stated in a file, always in effect'));
  box.appendChild(el('span', 'hm-key hm-key-conditional', 'Dashed: conditional, on demand, on an event or in one project'));
  const badge = el('span', 'hm-key-badge');
  badge.appendChild(el('span', 'hm-badge', '!'));
  badge.appendChild(document.createTextNode(' needs attention: missing, unreadable, invalid, or a reference that points at nothing'));
  box.appendChild(badge);
  box.appendChild(el('span', 'hm-hint', 'Drag to arrange · arrow keys move between cards, Shift+arrow moves one · + − 0 zoom and fit'));
  return box;
}

function hmSelect(label, value, options, onChange) {
  const s = el('select', 'scope-select hm-select');
  s.setAttribute('aria-label', label);
  for (const o of options) {
    const opt = el('option', null, o.label);
    opt.value = o.value;
    if (o.disabled) opt.disabled = true;
    if (o.value === value) opt.selected = true;
    s.appendChild(opt);
  }
  s.onchange = () => onChange(s.value);
  return s;
}

function hmButton(cls, text, label, onClick) {
  const b = el('button', cls, text);
  b.type = 'button';
  if (label) { b.setAttribute('aria-label', label); b.title = label; }
  b.onclick = onClick;
  return b;
}

function hmOpenHash(open) {
  switch (open?.view) {
    case 'file': return open.path && typeof entryForFile === 'function' && entryForFile(open.path) ? '#file=' + encodeURIComponent(open.path) : null;
    case 'role': return '#models&role=' + encodeURIComponent(open.name);
    case 'pack': return '#packs/' + encodeURIComponent(open.id);
    case 'tools': return '#tools/' + open.tab;
    default: return null;
  }
}

function hmRelated(id) {
  const target = HM.model.cardOf.get(id);
  if (!target) return;
  if (target !== id) {
    HM.expanded.add(target);
    // A project can itself contain a collapsed kind.
    HM.expanded.add(hmKindGroupId(HM.graph.nodes.find((n) => n.id === id)));
    hmDraw();
  }
  hmActivate(id);
}

/** Pans a card that is out of view to the middle of the viewport, at the current zoom. The view is not saved. */
function hmShow(id) {
  const a = id && HM.at[id];
  if (!a) return;
  const { w, h } = hmViewSize();
  const v = HM.view || { zoom: 1, x: 0, y: 0 };
  const s = hmToScreen(v, a.x, a.y);
  if (s.x >= 0 && s.y >= 0 && s.x + HM_CARD.w * v.zoom <= w && s.y + HM_CARD.h * v.zoom <= h) return;
  HM.view = { zoom: v.zoom, x: w / 2 - (a.x + HM_CARD.w / 2) * v.zoom, y: h / 2 - (a.y + HM_CARD.h / 2) * v.zoom };
  hmApplyView();
}

/**
 * Moves keyboard focus to a card: the board pans to show it first, so focus never lands out of view, and the browser
 * is told not to scroll the viewport itself, which would move the board outside HM.view.
 */
function hmFocus(id) {
  if (!id) return;
  hmShow(id);
  hmRove(id);
  const b = hmCardEl(id);
  b?.focus({ preventScroll: true });
  // The viewport clips rather than scrolls, so this only scrolls the page around the map, and only when the card is
  // outside what the page shows (after following a link from far down the inspector, say).
  b?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
}

// A group's inspector lists at most this many connections; the rest are counted.
const HM_INSPECT_MAX = 40;
const HM_SCOPES = { global: 'global, from the tool’s home folder', project: 'this project only', plugin: 'from an enabled plugin', shared: 'shared, from ACS' };
// Each link kind as a verb, so a row reads "Claude Code loads this" or "Uses the role reviewer".
const HM_LINKS = {
  loads: 'loads', imports: 'imports', offers: 'offers', delegates: 'can hand work to', triggers: 'runs the hook', connects: 'connects to',
  configures: 'reads', references: 'names', 'uses-role': 'uses the role', installs: 'installs', 'same-as': 'is the same skill as',
};

/** The inspector under the canvas: what the selected card is, where it lives and why it is connected. */
function hmInspect(node) {
  const box = HM.refs?.inspector;
  if (!box) return;
  const group = HM.group;
  box.textContent = '';
  if (!node && !group) {
    box.textContent = 'Select a card to see what it is, where it lives and why it is connected.';
    return;
  }
  const item = node || group;
  const icon = el('span', 'hm-icon');
  icon.innerHTML = hmIcon(item.kind);
  const intro = el('div', 'hm-intro hm-k-' + item.kind);
  intro.appendChild(icon);
  const info = el('div');
  info.appendChild(el('strong', null, item.label));
  info.appendChild(el('div', null, [hmWord(item.kind) + (group ? ' group' : ''), item.sublabel].filter(Boolean).join(' · ')));
  intro.appendChild(info);
  box.appendChild(intro);
  const details = el('div', 'hm-details');
  box.appendChild(details);
  const byId = new Map(HM.graph.nodes.map((n) => [n.id, n]));
  const link = (id) => {
    const hidden = !HM.model.cardOf.has(id);
    const b = hmButton('hm-related', byId.get(id).label + (hidden ? ' (hidden by the current filter)' : ''), null, () => hmRelated(id));
    b.disabled = hidden;
    return b;
  };
  const source = (s) => s?.display ? s.display + (s.line == null ? '' : ':' + s.line) : '';
  const envName = (n) => (n.environment == null ? 'Shared' : HM.graph.environments.find((e) => e.id === n.environment)?.label || n.environment);
  const unresolved = (n, into) => {
    for (const ref of n.unresolved || []) into.appendChild(el('div', null, [ref.label, hmWord(ref.kind), source(ref.evidence)].filter(Boolean).join(' · ')));
  };
  // `self` is the selected node's id: a row then reads from its side ("Uses the role x", "Claude Code loads this").
  // For a group, both ends are named.
  const connection = (edge, self) => {
    const row = el('div', 'hm-connection');
    const verb = HM_LINKS[edge.kind] || edge.kind.replaceAll('-', ' ');
    const line = el('div');
    if (self === edge.from) {
      line.appendChild(document.createTextNode(verb[0].toUpperCase() + verb.slice(1) + ' '));
      line.appendChild(link(edge.to));
    } else if (self === edge.to) {
      line.appendChild(link(edge.from));
      line.appendChild(document.createTextNode(' ' + verb + ' this'));
    } else {
      line.appendChild(link(edge.from));
      line.appendChild(document.createTextNode(' ' + verb + ' '));
      line.appendChild(link(edge.to));
    }
    line.appendChild(document.createTextNode(' · '));
    line.appendChild(el('span', 'hm-key hm-key-' + edge.certainty, edge.certainty === 'explicit' ? 'explicit' : 'conditional'));
    row.appendChild(line);
    if (edge.evidence?.note) row.appendChild(el('div', null, edge.evidence.note));
    if (source(edge.evidence)) row.appendChild(el('div', 'hm-source', source(edge.evidence)));
    return row;
  };

  if (group) {
    const members = group.members.map((id) => byId.get(id)).filter(Boolean);
    const needs = members.filter(hmAttention).length;
    if (needs) info.appendChild(el('div', 'hm-problem', `${needs} of ${members.length} need a look: missing, unreadable, invalid, or a reference that points at nothing.`));
    details.appendChild(el('strong', null, 'Members (' + members.length + ')'));
    // Checkouts of one repository hold items of the same name. The source path tells them apart, unless they are
    // declared in one shared file (project MCP servers in ~/.claude.json): then the project's path does.
    const projectOf = (m) => HM.graph.projects?.find((x) => x.id === m.projectId)?.display || '';
    const sourceOf = (m) => m.source?.display || projectOf(m);
    const same = (m) => members.filter((o) => o.label === m.label);
    for (const member of members) {
      const row = el('div', 'hm-member');
      const twins = same(member);
      const shared = twins.some((o) => o !== member && sourceOf(o) === sourceOf(member) && o.projectId !== member.projectId);
      const where = shared && projectOf(member) ? projectOf(member) : sourceOf(member);
      const b = link(member.id);
      if (where && twins.length > 1) b.setAttribute('aria-label', `${b.textContent}, ${where}`);
      row.appendChild(b);
      row.appendChild(el('div', null, [envName(member), HM_STATUS[member.status] || member.status].join(' · ')));
      row.appendChild(el('div', 'hm-source', [HM_SCOPES[member.scope] || member.scope, where, where !== sourceOf(member) ? sourceOf(member) : ''].filter(Boolean).join(' · ')));
      if (member.status !== 'ok' && member.reason) row.appendChild(el('div', member.status === 'not-read' ? null : 'hm-problem', member.reason));
      if (member.unresolved?.length) {
        const refs = el('div', 'hm-problem', 'Unresolved references:');
        row.appendChild(refs);
        unresolved(member, row);
      }
      details.appendChild(row);
    }
    const inGroup = new Set(group.members);
    const edges = HM.graph.edges.filter((e) => inGroup.has(e.from) || inGroup.has(e.to));
    if (edges.length) details.appendChild(el('strong', null, 'Connections (' + edges.length + ')'));
    for (const edge of edges.slice(0, HM_INSPECT_MAX)) details.appendChild(connection(edge, null));
    if (edges.length > HM_INSPECT_MAX) details.appendChild(el('div', null, `${edges.length - HM_INSPECT_MAX} more not shown; select a member to see its own.`));
    return;
  }

  const facts = node.facts || {};
  if (facts.description) info.appendChild(el('p', null, facts.description));
  if (node.status !== 'ok') info.appendChild(el('div', node.status === 'not-read' ? null : 'hm-problem', [HM_STATUS[node.status] || node.status, node.reason].filter(Boolean).join(' — ')));
  const project = HM.graph.projects?.find((p) => p.id === node.projectId);
  info.appendChild(el('div', null, envName(node) + ' · ' + (HM_SCOPES[node.scope] || node.scope)));
  if (project) info.appendChild(el('div', null, project.label + ' · ' + project.display));
  if (source(node.source)) info.appendChild(el('div', 'hm-source', source(node.source)));
  const hash = hmOpenHash(node.open);
  if (hash) info.appendChild(hvGo('Open', hash));

  for (const m of facts.members || []) details.appendChild(el('div', null, [m.family, m.model, m.effort].filter(Boolean).join(' · ')));
  const fields = { version: 'Checkout version', installedVersion: 'Installed version', transport: 'Transport', event: 'Event', matcher: 'Matcher', script: 'Script', count: 'Items' };
  for (const [key, label] of Object.entries(fields)) {
    if (facts[key] != null) details.appendChild(el('div', null, label + ': ' + facts[key]));
  }
  if (facts.version && facts.installedVersion && facts.version !== facts.installedVersion) {
    details.appendChild(el('div', null, 'The installed version differs from the checkout.'));
  }
  if (node.unresolved?.length) {
    details.appendChild(el('strong', 'hm-problem', 'Unresolved references'));
    unresolved(node, details);
  }
  const edges = HM.graph.edges.filter((e) => e.from === node.id || e.to === node.id);
  if (edges.length) details.appendChild(el('strong', null, 'Connections'));
  for (const edge of edges) details.appendChild(connection(edge, node.id));
}

function hmStage(g) {
  const stage = el('div', 'hm-stage');
  const tools = el('div', 'hm-tools');
  const chip = el('div', 'hm-chip');
  chip.setAttribute('role', 'status');
  chip.setAttribute('aria-live', 'polite');
  chip.appendChild(el('span', 'hm-chip-dot'));
  const chipText = el('span', 'hm-chip-text');
  chip.appendChild(chipText);
  tools.appendChild(chip);

  const find = el('div', 'hm-find');
  const search = el('input', 'hm-search');
  search.type = 'search';
  search.setAttribute('aria-label', 'Search the map');
  search.placeholder = 'Search cards';
  search.value = HM.query;
  search.addEventListener('input', () => { HM.query = search.value; hmDraw(); hmReveal(); });
  find.appendChild(search);
  const envOpts = [{ value: '', label: 'All environments' }];
  for (const e of g.environments || []) {
    const has = g.nodes.some((n) => n.environment === e.id);
    const note = e.status === 'absent' ? ' — not set up' : e.status === 'not-read' ? ' — not read' : e.status === 'unreadable' ? ' — could not be read' : '';
    envOpts.push({ value: e.id, label: `${e.label}${note}`, disabled: !has });
  }
  find.appendChild(hmSelect('Environment', HM.env, envOpts, (v) => { HM.env = v; hmDraw(); hmReveal(); }));
  const groups = hmProjectGroups(g);
  if (groups.length) {
    const projOpts = [{ value: '', label: 'All projects' }, { value: 'none', label: 'No project: global only' }];
    for (const p of groups) projOpts.push({ value: p.id, label: p.projectIds.length > 1 ? `${p.label} (${p.projectIds.length} checkouts)` : p.label });
    find.appendChild(hmSelect('Project', HM.project, projOpts, (v) => { HM.project = v; hmDraw(); hmReveal(); }));
  }
  tools.appendChild(find);

  const right = el('div', 'hm-right');
  const zoom = el('div', 'hm-zoom');
  zoom.appendChild(hmButton('hm-zbtn', '−', 'Zoom out', () => hmZoomBy(1 / HM_ZOOM.step)));
  const pct = el('span', 'hm-pct');
  zoom.appendChild(pct);
  zoom.appendChild(hmButton('hm-zbtn', '+', 'Zoom in', () => hmZoomBy(HM_ZOOM.step)));
  const fit = hmButton('hm-zbtn hm-fit', null, 'Fit to view', () => hmFitNow(true));
  fit.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M9 4H4v5 M15 4h5v5 M4 15v5h5 M20 15v5h-5"/></svg>';
  zoom.appendChild(fit);
  right.appendChild(zoom);
  right.appendChild(hmButton('btn ghost hm-reset', 'Reset layout', null, hmResetLayout));
  tools.appendChild(right);
  stage.appendChild(tools);

  const vp = el('div', 'hm-viewport');
  vp.setAttribute('role', 'group');
  vp.setAttribute('aria-label', 'Map of your setup');
  const board = el('div', 'hm-board');
  vp.appendChild(board);
  stage.appendChild(vp);
  const msg = el('div', 'hm-msg');
  msg.hidden = true;
  vp.appendChild(msg);
  const inspector = el('div', 'hm-inspector');
  inspector.setAttribute('role', 'region');
  inspector.setAttribute('aria-label', 'Selected card');
  stage.appendChild(inspector);
  vp.addEventListener('pointerdown', hmPointerDown);
  vp.addEventListener('pointermove', hmPointerMove);
  vp.addEventListener('pointerup', hmPointerUp);
  vp.addEventListener('pointercancel', hmPointerUp);
  vp.addEventListener('wheel', hmWheel, { passive: false });
  vp.addEventListener('keydown', hmCardKey);
  vp.addEventListener('click', (e) => { if (!HM.suppressClick && !e.target.closest?.('.hm-node')) hmSelectCard(null); });

  HM.refs = { stage, vp, board, chipText, pct, msg, search, inspector };
  hmDraw();
  return stage;
}

const hmViewSize = () => {
  const vp = HM.refs?.vp;
  return { w: vp?.clientWidth || 960, h: vp?.clientHeight || 520 };
};
const hmCardEl = (id) => HM.els.get(id) || null;

/** Redraws the cards and links from the graph and the page's state; keeps focus on the same card when it had it. */
function hmDraw() {
  const r = HM.refs;
  if (!r || !HM.graph) return;
  const active = document.activeElement;
  const focusId = active && r.board.contains(active) ? active.dataset?.id : null;
  const model = hmModel(HM.graph, { env: HM.env, project: HM.project, query: HM.query, expanded: HM.expanded });
  const layout = hmLayout(model);
  HM.model = model; HM.layout = layout;
  HM.key = hmLayoutKey(model, HM.env, HM.project);
  HM.pos = HM.layouts[HM.key] ||= {};
  HM.at = {};
  HM.els = new Map();
  for (const id of Object.keys(layout.pos)) HM.at[id] = HM.pos[id] ? { ...HM.pos[id] } : layout.pos[id];

  r.board.textContent = '';
  const wrap = el('div', 'hm-edges-wrap');
  wrap.innerHTML = '<svg class="hm-edges" aria-hidden="true" focusable="false"></svg>';
  r.board.appendChild(wrap);
  r.edges = wrap.querySelector('svg');
  for (const lane of layout.lanes) {
    const t = el('div', 'hm-lane');
    t.style.left = `${lane.x}px`;
    t.style.top = `${lane.y}px`;
    t.appendChild(el('span', 'hm-lane-label', lane.label));
    if (lane.sub) t.appendChild(el('span', 'hm-lane-sub', lane.sub));
    r.board.appendChild(t);
  }
  const ids = [];
  for (const lane of model.lanes) for (const card of lane.items) {
    const b = hmCardButton(card);
    r.board.appendChild(b);
    HM.els.set(card.id, b);
    ids.push(card.id);
  }

  const sel = HM.selected && model.cards.has(HM.selected) ? HM.selected : null;
  if (HM.group) HM.group = HM.expanded.has(HM.group.id) ? hmGroupNow(HM.group, model) : null;
  HM.selected = HM.group?.id || sel;
  HM.onSelect?.(model.cards.get(sel)?.node || null);
  const want = focusId && model.cardOf.get(focusId) ? model.cardOf.get(focusId) : focusId;
  HM.current = [want, HM.current, sel].find((id) => id && model.cards.has(id)) || ids[0] || null;
  hmRove(HM.current);
  hmEdges();
  hmApplyView();
  hmStatus();
  if (focusId && HM.current) hmCardEl(HM.current)?.focus({ preventScroll: true });
}

function hmCardButton(card) {
  const b = el('button', `hm-node hm-k-${card.kind}${card.type !== 'node' ? ' hm-group' : ''}`);
  b.type = 'button';
  b.dataset.id = card.id;
  b.setAttribute('tabindex', '-1');
  b.setAttribute('aria-label', hmName(card));
  if (card.type !== 'node') b.setAttribute('aria-expanded', 'false');
  if (card.id === HM.selected) { b.classList.add('hm-sel'); b.setAttribute('aria-current', 'true'); }
  if (HM.model?.query) b.classList.add(card.hit ? 'hm-hit' : 'hm-dim');
  const icon = el('span', 'hm-icon');
  icon.innerHTML = hmIcon(card.kind);
  b.appendChild(icon);
  const text = el('span', 'hm-text');
  text.appendChild(el('span', 'hm-label', card.label));
  if (card.sublabel) text.appendChild(el('span', 'hm-sub', card.sublabel));
  b.appendChild(text);
  if (card.type !== 'node') b.appendChild(el('span', 'hm-count', String(card.members.length)));
  if (card.attention) {
    const badge = el('span', 'hm-badge', '!');
    badge.setAttribute('aria-hidden', 'true');
    b.appendChild(badge);
  }
  const p = HM.at[card.id];
  b.style.left = `${p.x}px`;
  b.style.top = `${p.y}px`;
  b.onclick = (e) => {
    // Enter and Space were handled on keydown; the click a browser makes from the same key (detail 0) is not a second press.
    if (HM.keyed && e?.detail === 0) { HM.keyed = false; return; }
    if (!HM.suppressClick) hmActivate(card.id);
  };
  b.onfocus = () => hmRove(card.id);
  return b;
}

/** Roving focus: the current card is the canvas's one tab stop. */
function hmRove(id) {
  if (!HM.refs) return;
  HM.current = id;
  for (const [cid, b] of HM.els) b.setAttribute('tabindex', cid === id ? '0' : '-1');
}

function hmEdges() {
  const r = HM.refs;
  if (!r?.edges || !HM.model) return;
  const q = !!HM.model.query;
  let out = '';
  for (const e of HM.model.edges) {
    const a = HM.at[e.from], b = HM.at[e.to];
    if (!a || !b) continue;
    const on = HM.selected && (e.from === HM.selected || e.to === HM.selected);
    const dim = q && !HM.model.hits.has(e.from) && !HM.model.hits.has(e.to);
    out += hmEdgeMarkup(e, a, b, [on ? 'hm-on' : '', dim ? 'hm-dim' : ''].filter(Boolean).join(' '));
  }
  const box = hmBounds(HM.at) || { x: 0, y: 0, w: 1, h: 1 };
  r.edges.setAttribute('width', hmN(box.x + box.w + 40));
  r.edges.setAttribute('height', hmN(box.y + box.h + 40));
  r.edges.innerHTML = out;
}

function hmApplyView() {
  const r = HM.refs;
  if (!r) return;
  const v = HM.view || { zoom: 1, x: 0, y: 0 };
  r.board.style.transform = `translate(${hmN(v.x)}px, ${hmN(v.y)}px) scale(${Math.round(v.zoom * 1000) / 1000})`;
  r.pct.textContent = `${Math.round(v.zoom * 100)}%`;
}

function hmStatus() {
  const r = HM.refs, m = HM.model;
  if (!r || !m) return;
  const shown = [...m.cards.values()].reduce((n, c) => n + c.members.length, 0);
  const total = HM.graph.nodes.length;
  const where = [HM.env ? (HM.graph.environments.find((e) => e.id === HM.env)?.label || HM.env) : '',
    HM.project === 'none' ? 'no project' : HM.project ? hmProjectGroups(HM.graph).find((p) => p.id === HM.project)?.label : ''].filter(Boolean).join(', ');
  const scope = where ? `in ${where}` : 'on the whole map';
  if (m.query) {
    const n = m.hits.size;
    r.chipText.textContent = n ? `${n} ${n === 1 ? 'match' : 'matches'} for “${m.query}” ${scope}` : `No match for “${m.query}”`;
    r.msg.hidden = n > 0;
    r.msg.textContent = n ? '' : `No card matches “${m.query}” ${scope}. Search looks at names, kinds, status, paths and descriptions.`;
  } else {
    r.chipText.textContent = `${shown === total ? `${total} ${total === 1 ? 'item' : 'items'}` : `${shown} of ${total} items`}, ${m.edges.length} ${m.edges.length === 1 ? 'link' : 'links'}${where ? ` · ${where}` : ''}`;
    r.msg.hidden = true;
    r.msg.textContent = '';
  }
  if (!m.cards.size && !m.query) {
    r.msg.hidden = false;
    r.msg.textContent = `Nothing ${scope} after these filters.`;
  }
}

/**
 * The selected group as the current filters show it: its members rebuilt from the visible nodes, so a filter that
 * widens or narrows it changes the list and the summary. Null when no member is left.
 */
function hmGroupNow(group, model) {
  let belongs;
  if (group.type === 'kind-group') belongs = (n) => hmKindGroupId(n) === group.id;
  else {
    const ids = new Set(hmProjectGroups(HM.graph).find((g) => g.id === group.id)?.projectIds || []);
    belongs = (n) => !!n.projectId && (ids.has(n.projectId) || `group:project:${n.projectId}` === group.id);
  }
  const members = HM.graph.nodes.filter((n) => model.cardOf.has(n.id) && belongs(n));
  if (!members.length) return null;
  const n = members.length;
  if (group.type === 'kind-group') return { ...group, members: members.map((m) => m.id), label: `${n} ${hmWord(group.kind, n)}` };
  return { ...group, members: members.map((m) => m.id), sublabel: group.sublabel.replace(/^\d+ items?/, `${n} ${n === 1 ? 'item' : 'items'}`) };
}

/** Selecting a card highlights it and its links; a group card opens instead. */
function hmActivate(id) {
  const card = HM.model?.cards.get(id);
  if (!card) return;
  if (card.type === 'node') { hmSelectCard(id); hmFocus(id); return; }
  HM.group = card;
  HM.selected = id;
  HM.expanded.add(id);
  HM.current = null;
  hmDraw();
  const first = card.members.map((m) => HM.model.cardOf.get(m)).find((c) => c && HM.model.cards.has(c));
  if (first) hmFocus(first);
}

function hmSelectCard(id) {
  HM.group = null;
  HM.selected = id;
  for (const [cid, b] of HM.els) {
    const on = cid === id;
    b.classList.toggle('hm-sel', on);
    if (on) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
  }
  hmEdges();
  if (typeof HM.onSelect === 'function') HM.onSelect(id ? HM.model?.cards.get(id)?.node || null : null);
}

function hmFitNow(save) {
  if (!HM.refs || !HM.model) return;
  const { w, h } = hmViewSize();
  HM.view = hmFit(hmBounds(HM.at), w, h);
  hmApplyView();
  if (save) hmSaveView();
}
/** After the panel is in the page: frame the map the first time, or when the saved view shows none of its cards. */
function hmMounted() {
  if (!HM.refs || !HM.model) return;
  if (!HM.view || !hmOnScreen(Object.keys(HM.at)).length) hmFitNow(false);
  else hmApplyView();
}

/** The card ids at least partly inside the viewport at the current view. */
function hmOnScreen(ids) {
  const { w, h } = hmViewSize();
  const v = HM.view || { zoom: 1, x: 0, y: 0 };
  return ids.filter((id) => {
    const a = HM.at[id];
    if (!a) return false;
    const s = hmToScreen(v, a.x, a.y);
    return s.x < w && s.y < h && s.x + HM_CARD.w * v.zoom > 0 && s.y + HM_CARD.h * v.zoom > 0;
  });
}
/**
 * After a search or filter redraw: frame the matches when none is in view, or every card when none is in view.
 * Focus stays where it is (in the search box), and the reframed view is not saved. A selection the new view does not
 * show is cleared.
 */
function hmReveal() {
  if (!HM.refs || !HM.model) return;
  const hits = [...HM.model.hits];
  const want = hits.length ? hits : Object.keys(HM.at);
  if (!want.length || hmOnScreen(want).length) return;
  const { w, h } = hmViewSize();
  HM.view = hmFit(hmBounds(Object.fromEntries(want.map((id) => [id, HM.at[id]]))), w, h);
  hmApplyView();
  // The inspector never explains a card the reframe moved out of view.
  const shown = HM.group ? HM.group.members.map((id) => HM.model.cardOf.get(id)) : HM.selected ? [HM.selected] : [];
  if (shown.length && !hmOnScreen(shown).length) hmSelectCard(null);
}

function hmZoomBy(f, sx, sy) {
  const { w, h } = hmViewSize();
  const v = HM.view || { zoom: 1, x: 0, y: 0 };
  HM.view = hmZoomAt(v, sx ?? w / 2, sy ?? h / 2, v.zoom * f);
  hmApplyView();
  hmSaveView();
}

function hmResetLayout() {
  HM.layouts = {};
  HM.pos = {};
  HM.expanded = new Set();
  HM.view = null;
  store.set(HM_KEYS.positions, '{}');
  store.set(HM_KEYS.layouts, '');
  store.set(HM_KEYS.base, '');
  store.set(HM_KEYS.view, '');
  hmDraw();
  hmFitNow(false);
}

const hmPoint = (e) => {
  const r = HM.refs.vp.getBoundingClientRect?.() || { left: 0, top: 0 };
  return { x: (e.clientX ?? 0) - r.left, y: (e.clientY ?? 0) - r.top };
};

function hmPointerDown(e) {
  if (!HM.refs || (e.button != null && e.button !== 0)) return;
  const card = e.target?.closest?.('.hm-node');
  const id = card?.dataset.id || null;
  const p = hmPoint(e);
  const v = HM.view || { zoom: 1, x: 0, y: 0 };
  HM.drag = { id, start: p, view: { ...v }, from: id ? { ...HM.at[id] } : null, moved: false };
}

function hmPointerMove(e) {
  const d = HM.drag;
  if (!d) return;
  const p = hmPoint(e);
  if (!d.moved && Math.hypot(p.x - d.start.x, p.y - d.start.y) < 3) return;
  // Captured only once it is a drag: a capture from pointerdown would send a plain click to the viewport, not the card.
  if (!d.moved) HM.refs.vp.setPointerCapture?.(e.pointerId);
  d.moved = true;
  if (d.id) {
    const b0 = hmToBoard(d.view, d.start.x, d.start.y), b1 = hmToBoard(d.view, p.x, p.y);
    HM.at[d.id] = { x: d.from.x + b1.x - b0.x, y: d.from.y + b1.y - b0.y };
    const b = hmCardEl(d.id);
    if (b) { b.style.left = `${hmN(HM.at[d.id].x)}px`; b.style.top = `${hmN(HM.at[d.id].y)}px`; }
    hmEdges();
  } else {
    HM.view = { zoom: d.view.zoom, x: d.view.x + p.x - d.start.x, y: d.view.y + p.y - d.start.y };
    hmApplyView();
  }
}

function hmPointerUp() {
  const d = HM.drag;
  HM.drag = null;
  if (!d?.moved) return;
  if (d.id) { HM.pos[d.id] = HM.at[d.id]; hmSavePos(); } else hmSaveView();
  // The click a browser fires after a drag is not a selection.
  HM.suppressClick = true;
  setTimeout(() => { HM.suppressClick = false; }, 0);
}

function hmWheel(e) {
  if (!HM.refs) return;
  e.preventDefault();
  const p = hmPoint(e);
  hmZoomBy(Math.exp(-(e.deltaY || 0) * 0.0015), p.x, p.y);
}

/** Keys on a focused card: arrows move focus, Shift+arrow moves the card, Enter or Space selects, Escape clears. */
function hmCardKey(e) {
  const card = e.target?.closest?.('.hm-node');
  if (!card || e.metaKey || e.ctrlKey || e.altKey) return;
  const id = card.dataset.id;
  HM.keyed = false;
  if (HM_DIRS[e.key]) {
    e.preventDefault();
    if (e.shiftKey) {
      const [dx, dy] = HM_DIRS[e.key];
      HM.at[id] = { x: HM.at[id].x + dx * 20, y: HM.at[id].y + dy * 20 };
      HM.pos[id] = HM.at[id];
      card.style.left = `${hmN(HM.at[id].x)}px`;
      card.style.top = `${hmN(HM.at[id].y)}px`;
      hmEdges();
      hmSavePos();
      return;
    }
    const others = { ...HM.at };
    delete others[id];
    const next = hmNearest(HM.at[id], others, e.key);
    if (next) hmFocus(next);
  } else if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    HM.keyed = true;
    hmActivate(id);
  } else if (e.key === 'Escape' && HM.selected) {
    hmSelectCard(null);
  }
}

/** + − and 0 zoom and fit from anywhere in the map, except while typing. */
function hmShortcut(e) {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const t = e.target;
  if (t && (['input', 'textarea', 'select'].includes(t.localName) || t.isContentEditable)) return;
  if (e.key === '+' || e.key === '=') { e.preventDefault(); hmZoomBy(HM_ZOOM.step); }
  else if (e.key === '-' || e.key === '_') { e.preventDefault(); hmZoomBy(1 / HM_ZOOM.step); }
  else if (e.key === '0') { e.preventDefault(); hmFitNow(true); }
}
