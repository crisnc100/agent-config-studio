/* Agent Config Studio — front end */

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};
/** The few terms the studio keeps, each explained in one sentence behind an (i). */
const GLOSSARY = {
  worktree: 'A worktree is a second checkout of the same repo on its own branch, so work can run side by side.',
  trunk: 'The trunk is a project’s main checkout: worktrees branch from it, and nobody works in it.',
  account: 'An account is one signed-in subscription the studio tracks — two Codex plans are two accounts.',
  env: 'How a worktree gets its env files: linked to the trunk’s, or its own copy.',
  trust: 'The Codex trust check starts Codex once per settings folder to confirm it runs the review gate’s hooks. It makes the status check slower.',
  done: 'Done means the exact commit was merged, nothing is uncommitted, and no env file holds anything the trunk lacks (as of the last fetch).',
  effort: 'Effort is how hard a model thinks on each turn: higher is slower and more thorough.',
};
const TIP_ICON = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><circle cx="8" cy="8" r="6.2"/><path d="M8 7.2v4M8 4.9v.2"/></svg>';
/** A term with its (i): the word, then a button that opens its one-line meaning in place (click, tap or keyboard). */
function glossTip(term, word = term) {
  const wrap = el('span', 'tip');
  wrap.appendChild(el('span', 'tip-term', word));
  const b = el('button', 'tip-btn');
  b.type = 'button';
  b.innerHTML = TIP_ICON;
  b.setAttribute('aria-label', `What “${word}” means`);
  b.setAttribute('aria-expanded', 'false');
  b.title = GLOSSARY[term];
  const body = el('span', 'tip-body', GLOSSARY[term]);
  body.hidden = true;
  b.onclick = () => { body.hidden = !body.hidden; b.setAttribute('aria-expanded', String(!body.hidden)); };
  wrap.append(b, body);
  return wrap;
}
/** A sentence built from text and { tip: term, word? } parts: each term is in the sentence, with its (i). */
function introLine(parts) {
  const d = el('div', 'scope-sub');
  for (const x of parts) d.appendChild(typeof x === 'string' ? document.createTextNode(x) : glossTip(x.tip, x.word));
  return d;
}
/** The toolkit's notes in plain words: "not fetched — merge status is against the local origin/main (stale)". */
function worktreeNoteWords(n) {
  const m = /^(not fetched|fetch failed) — merge status is against the local (\S+) \(stale\)$/.exec(String(n));
  if (!m) return n;
  return `${m[1] === 'not fetched' ? 'Not fetched lately' : 'The fetch failed'}: “done” is checked against your local copy of ${m[2]}, which may be out of date.`;
}
/** A worktree's env summary from wls ("copy:1,missing:2", "linked", "trunk", "-") in plain words. */
const ENV_WORDS = { copy: 'copied', detached: 'kept separate', stale: 'different from the trunk', missing: 'missing',
  broken: 'broken links', foreign: 'linked elsewhere', other: 'not files', refused: 'refused' };
function envWords(env) {
  if (env === 'linked') return 'env files linked to the trunk';
  if (env === 'trunk') return 'the trunk’s own env files';
  if (!env || env === '-') return 'no env files';
  const parts = String(env).split(',').map((p) => p.split(':')).map(([k, n]) => [ENV_WORDS[k] || k, Number(n) || 0]);
  return parts.map(([w, n], i) => (i ? `${n} ${w}` : `${plural(n, 'env file')} ${w}`)).join(', ');
}
/** A heading the top bar already shows: kept for screen readers, not drawn twice. */
const pageHeading = (text) => el('h2', 'vh', text);
/** A wide table scrolls inside its own box, never the page; the box takes keyboard focus so it can be scrolled. */
function scrollBox(child, label) {
  const box = el('div', 'table-scroll');
  box.tabIndex = 0;
  box.setAttribute('role', 'region');
  box.setAttribute('aria-label', label);
  box.appendChild(child);
  return box;
}
const esc = (s) => s.replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/**
 * Render markdown, then strip anything executable from the result.
 * The preview shows third-party plugin skills and model-generated assist
 * output, and marked passes raw HTML straight through — an `onerror` handler
 * in a skill file would otherwise run with same-origin access to the write API.
 */
const DANGEROUS_TAGS = 'script,style,iframe,object,embed,link,meta,form,base';
/**
 * Nothing rendered may load from anywhere but this page: a model that read a
 * secret could otherwise put it in an image URL, and the browser would send
 * it the moment the reply rendered — no click needed. So every attribute that
 * fetches is kept only for a same-origin path or a data: image, srcset is
 * dropped, and so is any style that could fetch. The page's CSP is the
 * second layer (server.js PAGE_CSP).
 */
const LOADING_ATTRS = /^(src|poster|background|lowsrc|dynsrc|data|xlink:href)$/;
const SVG_HREF_TAGS = new Set(['image', 'use', 'feimage']);
function localResource(raw) {
  const v = raw.replace(/[\s\u0000-\u001f]+/g, '').toLowerCase();
  if (/^data:image\/(png|gif|jpeg|jpg|webp|avif|bmp);/.test(v)) return true;
  // A scheme, a protocol-relative //host, or a backslash a browser reads as one, is remote.
  return !/^[a-z][a-z0-9+.-]*:/.test(v) && !v.startsWith('//') && !v.includes('\\');
}
function renderMarkdown(src) {
  const host = document.createElement('div');
  host.innerHTML = marked.parse(src);
  host.querySelectorAll(DANGEROUS_TAGS).forEach((n) => n.remove());
  host.querySelectorAll('*').forEach((n) => {
    const tag = n.tagName.toLowerCase();
    for (const attr of [...n.attributes]) {
      const name = attr.name.toLowerCase();
      const value = attr.value.replace(/\s+/g, '').toLowerCase();
      if (name.startsWith('on')) n.removeAttribute(attr.name);
      else if (/^(href|src|xlink:href|action|formaction)$/.test(name) &&
               /^(javascript|vbscript|data:text\/html)/.test(value)) {
        n.removeAttribute(attr.name);
      } else if (name === 'srcset' || name === 'imagesrcset') n.removeAttribute(attr.name);
      else if ((LOADING_ATTRS.test(name) || (name === 'href' && SVG_HREF_TAGS.has(tag))) && !localResource(attr.value)) {
        n.removeAttribute(attr.name);
      } else if (name === 'style' && /url\(|image-set|@import|expression\(/.test(value)) n.removeAttribute(attr.name);
    }
  });
  return host.innerHTML;
}

/**
 * localStorage, fail-soft. A private window or blocked site data makes the
 * accessor itself throw, and every value kept here is a convenience the page
 * must still start without.
 */
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* quota, private mode, blocked */ } },
};

const S = {
  registry: null,
  view: 'home',         // 'entry', or a content view's id in VIEWS
  entry: null,
  file: null,           // { path, kind, content, mtime, display }
  original: '',
  draft: '',
  tab: 'preview',
  badges: { models: 0 },
  navs: 0,              // navigations (and view changes) since load; first run's redirect yields to any
};

/**
 * Every place the sidebar can take you, in one table: boot's deep links, the
 * runtime hash router, the topbar title, renderContent and the sidebar itself
 * all read it. `kind: 'action'` rows (Theme) act in place rather than switch
 * the view; `group: null` rows are views with no sidebar item.
 */
const VIEWS = [
  { id: 'home', label: 'Home', group: 'main', icon: 'home', hash: '#home',
    title: 'Home', sub: 'What is connected, what is left, and what needs you', open: openHome, render: renderHome,
    titleExtra: homeNeedsChip },
  { id: 'context', label: 'Context', group: 'main', icon: 'context', hash: '#context',
    title: 'Context', sub: 'What every session is told, then what each project adds', open: openContext },
  { id: 'tools', label: 'Tools', group: 'main', icon: 'skills', hash: '#tools', match: (h) => /^#tools(\/(skills|agents|mcp))?(&|$)/.test(h),
    title: 'Tools', sub: 'What your agents can do, and how to add to it', open: () => openTools(toolsSectionOf(location.hash)),
    moved: (h) => toolsSectionOf(h) !== TL.section },
  // No sidebar item: the Skills section's New skill button (public/skill-wizard.js).
  { id: 'skill-new', label: 'New skill', group: null, parent: 'tools', icon: 'skills', hash: '#skills/new',
    title: 'New skill', sub: 'Describe it, answer a few questions, review the SKILL.md', open: openSkillWizard },
  { id: 'models', label: 'Models', group: 'main', icon: 'models', hash: '#models',
    title: 'Models', sub: 'Every model family, its current id, and what the CLIs offer', open: openModels,
    badge: () => S.badges.models },
  { id: 'usage', label: 'Usage', group: 'main', icon: 'usage', hash: '#usage',
    title: 'Usage', sub: 'Room left on each account — where the next task should go', open: openUsage },
  { id: 'memory', label: 'Memory', group: 'main', icon: 'memory', hash: '#memory',
    title: 'Memory', sub: 'Claude auto-memory by project — review, and clean up with a preview first', open: openMemory },
  { id: 'packs', label: 'Packs', group: 'main', icon: 'packs', hash: '#packs',
    title: 'Skill packs', sub: 'Nothing is written until you preview a change and confirm it', open: openPacks },
  { id: 'harness', label: 'Harness', group: 'main', icon: 'harness', hash: '#harness', match: (h) => /^#harness(\/(map|overview|configuration|experiments))?(&|$)/.test(h),
    title: 'Harness', sub: 'Who does each job, what agents are told, and what happened lately', open: openHarness,
    moved: (h) => hvTabOf(h) !== HV.tab },
  // No sidebar item: trying an instruction change (#harness/compare) and one comparison's results (#harness/compare/<id>).
  { id: 'harness-compare', label: 'Try a change', group: null, parent: 'harness', icon: 'harness', hash: '#harness/compare',
    match: (h) => /^#harness\/compare(\/c-\d{13}-[0-9a-f]{8})?(&|$)/.test(h),
    title: 'Harness', sub: 'Try one instruction change on past situations', open: openHarnessCompare, moved: (h) => hcMoved(h) },
  // No sidebar item: a pack's own page (#packs/<id>, through `match`) and the shared fixes (#packs/setup); Packs stays marked.
  { id: 'pack', label: 'Pack', group: null, parent: 'packs', icon: 'packs', hash: '#packs/setup', match: (h) => /^#packs\/[^&/]/.test(h),
    title: 'Skill packs', sub: 'Nothing is written until you preview a change and confirm it', open: openPackPage, moved: pkMoved },
  // No sidebar item: reached from the Worktree setup pack's page, so Packs stays marked.
  { id: 'worktrees', label: 'Worktrees', group: null, parent: 'packs', icon: 'worktrees', hash: '#worktrees',
    title: 'Worktrees', sub: 'Every registered project’s worktrees, and which are done', open: openWorktrees },
  // No sidebar item: ⌘K opens it from anywhere.
  { id: 'search', label: 'Search', group: null, icon: 'files', hash: '#search',
    title: 'Search', sub: 'Every config file the studio reads — search by what is in it', open: () => openSearch(), render: renderSearch },
  // First run lands here; afterwards it sits in the sidebar footer, with Trash and Theme.
  { id: 'setup', label: 'Setup', group: 'footer', icon: 'setup', hash: '#setup',
    title: 'Setup', sub: 'CLIs, accounts, project folders, and settings files — each step optional', open: openSetup,
    moved: (h) => setupStepOf(h) !== SETUP.step },
  { id: 'trash', label: 'Trash', group: 'footer', icon: 'trash', hash: '#trash',
    title: 'Trash', sub: 'Trashed items — restore any of them', open: openTrash },
  { id: 'theme', label: 'Theme', group: 'footer', icon: 'theme', kind: 'action', open: toggleTheme },
];
const viewById = (id) => VIEWS.find((v) => v.id === id) || null;
/** The sidebar: one list, in this order. Setup sits in the footer with Trash and Theme. */
const NAV_GROUPS = [
  ['main', null, ['home', 'context', 'tools', 'models', 'usage', 'memory', 'packs', 'harness']],
];
/**
 * Pages that were merged or moved, and where their bookmarks land now. Any
 * &-parameters on the old hash are dropped: none of them mean anything on
 * the page it moved to.
 */
const MOVED_HASHES = [
  ['#files', '#search'],
  ['#scope', '#context'],
  ['#audit', '#home'],
  ['#folders', '#setup&step=folders'],
  ['#skills', '#tools/skills'],
  ['#mcp', '#tools/mcp'],
];
/**
 * Which page owns a registry group's files: the one a file opened from a
 * bare link is marked under, and the one the reachability test checks lists it.
 */
const GROUP_HOME = {
  memory: 'context', 'claude-skills': 'tools', 'codex-skills': 'tools', 'plugin-skills': 'tools', retired: 'tools',
  skills: 'tools', agents: 'tools', commands: 'tools', mcp: 'tools', 'auto-memory': 'memory',
  hooks: 'setup', settings: 'setup', worktrees: 'worktrees',
};

/* Stroke icons, 16px, drawn in currentColor so both themes colour them. */
const svg = (d) => `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICONS = {
  home: svg('<path d="M2.5 7.2 8 2.8l5.5 4.4V13a.5.5 0 0 1-.5.5H9.5V10h-3v3.5H3a.5.5 0 0 1-.5-.5z"/>'),
  files: svg('<path d="M2.5 4a1 1 0 0 1 1-1h3l1.5 1.5h4.5a1 1 0 0 1 1 1V12a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1z"/>'),
  skills: svg('<path d="M8 2.2l1.6 3.3 3.6.5-2.6 2.5.6 3.6L8 10.4l-3.2 1.7.6-3.6-2.6-2.5 3.6-.5z"/>'),
  mcp: svg('<path d="M6 2.5v3M10 2.5v3M4.5 5.5h7v2.5a3.5 3.5 0 0 1-7 0zM8 11.5v2"/>'),
  packs: svg('<path d="M2.5 5 8 2.5 13.5 5v6L8 13.5 2.5 11z"/><path d="M2.5 5 8 7.5 13.5 5M8 7.5v6"/>'),
  models: svg('<rect x="4" y="4" width="8" height="8" rx="1.5"/><path d="M6.5 1.8v2.2M9.5 1.8v2.2M6.5 12v2.2M9.5 12v2.2M1.8 6.5H4M1.8 9.5H4M12 6.5h2.2M12 9.5h2.2"/>'),
  memory: svg('<path d="M3 3.5A1.5 1.5 0 0 1 4.5 2h8v10.5h-8A1.5 1.5 0 0 0 3 14zM3 14V3.5M6 5h4"/>'),
  context: svg('<path d="M8 2 2.5 5 8 8l5.5-3zM2.5 8 8 11l5.5-3M2.5 11 8 14l5.5-3"/>'),
  worktrees: svg('<circle cx="4.5" cy="3.5" r="1.5"/><circle cx="4.5" cy="12.5" r="1.5"/><circle cx="11.5" cy="5.5" r="1.5"/><path d="M4.5 5v6M11.5 7c0 2.5-3 2.5-5.5 4"/>'),
  usage: svg('<path d="M2.5 11.5a5.5 5.5 0 1 1 11 0"/><path d="M8 11.5 10.5 7"/>'),
  harness: svg('<circle cx="3.5" cy="8" r="1.5"/><circle cx="12.5" cy="3.5" r="1.5"/><circle cx="12.5" cy="12.5" r="1.5"/><path d="M5 8h3.5M8.5 3.5v9M8.5 3.5H11M8.5 12.5H11"/>'),
  setup: svg('<circle cx="8" cy="8" r="2.2"/><path d="M8 1.8v1.8M8 12.4v1.8M1.8 8h1.8M12.4 8h1.8M3.6 3.6l1.3 1.3M11.1 11.1l1.3 1.3M3.6 12.4l1.3-1.3M11.1 4.9l1.3-1.3"/>'),
  trash: svg('<path d="M2.5 4.5h11M6 4.5V3h4v1.5M4 4.5l.6 8.6a1 1 0 0 0 1 .9h4.8a1 1 0 0 0 1-.9l.6-8.6"/>'),
  sun: svg('<circle cx="8" cy="8" r="3"/><path d="M8 1.5v1.5M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1 1M11.6 11.6l1 1M3.4 12.6l1-1M11.6 4.4l1-1"/>'),
  moon: svg('<path d="M13.2 9.6A5.5 5.5 0 0 1 6.4 2.8a5.5 5.5 0 1 0 6.8 6.8z"/>'),
  chevron: svg('<path d="M6 3.5 10.5 8 6 12.5"/>'),
  rail: svg('<rect x="2" y="2.5" width="12" height="11" rx="1.5"/><path d="M6 2.5v11"/>'),
  menu: svg('<path d="M2.5 4h11M2.5 8h11M2.5 12h11"/>'),
};

/* ── api ─────────────────────────────────────────────────────────────── */
async function api(method, path, body) {
  const res = await fetch(path, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  // The body rides along: a partial failure's error carries what did happen.
  if (!res.ok) throw Object.assign(new Error(data.error || `HTTP ${res.status}`), { status: res.status, body: data });
  return data;
}

/* ── notices ─────────────────────────────────────────────────────────── */
let noticeTimer;
function notice(kind, text, list, sticky, action) {
  clearTimeout(noticeTimer);
  const slot = $('notice-slot');
  slot.innerHTML = '';
  const n = el('div', `notice ${kind}`);
  // The slot is a polite live region; an error interrupts.
  if (kind === 'error') n.setAttribute('role', 'alert');
  n.appendChild(el('div', null, text));
  if (list?.length) {
    const ul = el('ul');
    list.forEach((x) => ul.appendChild(el('li', null, x)));
    n.appendChild(ul);
  }
  // One follow-up the notice offers (e.g. "Review and update" after a save left the model guide behind).
  if (action) {
    const b = el('button', 'btn primary notice-action', action.label);
    b.onclick = () => { clearNotice(); action.run(); };
    n.appendChild(b);
  }
  slot.appendChild(n);
  if (!sticky) noticeTimer = setTimeout(() => { slot.innerHTML = ''; }, 6000);
}
const clearNotice = () => { clearTimeout(noticeTimer); $('notice-slot').innerHTML = ''; };

/* ── boot ────────────────────────────────────────────────────────────── */
/** Resolves true once the registry is in, false if it could not be read. */
let registryReady = Promise.resolve(false);

async function boot() {
  marked.setOptions({ gfm: true, breaks: false, mangle: false, headerIds: false });
  renderNav();
  wireGlobalKeys();
  restoreSessions();
  // The shell paints before the registry resolves: the registry waits on model
  // inspection, and Home's cards fetch their own sources. Every other deep
  // link needs the registry, so it routes once that is in.
  const hash = location.hash;
  // Setup fetches its own sources, so it opens before the registry like Home.
  const early = landsOnHome(hash) || hashIs(hash, '#setup');
  registryReady = loadRegistry();
  if (early) routeHash(hash, { cold: true });
  firstRunCheck(hash);
  if (!(await registryReady)) { if (!early) goHome(); return; }
  connectEvents();
  resolveHarness();
  // Assist may have been opened while detection was still out: repaint it with the harnesses.
  if ($('drawer').classList.contains('open')) renderChat();
  paintModelsBadge(S.registry.modelAlerts || 0);
  if (S.registry.registryError) {
    notice('warn', 'The model registry has a problem — Assist is using what it could:',
      S.registry.registryError.split('\n'), true);
  }
  // The newest navigation asked for while the registry was out — a sidebar
  // click or a hash change, whichever came last — and only that one.
  const want = S.pendingNav;
  S.pendingNav = null;
  if (want != null) routeHash(want);
  else if (!early) routeHash(location.hash, { cold: true });
}

async function loadRegistry() {
  try {
    S.registry = await api('GET', '/api/registry');
  } catch (e) {
    S.registryFailed = e.message;
    renderSidebar();
    $('brand-sub').textContent = 'registry unavailable';
    notice('error', `Could not load the config registry: ${e.message}. Reload to try again.`, null, true);
    if (S.view === 'home') paintHome(['recent']);
    return false;
  }
  renderSidebar();
  const total = S.registry.groups.reduce(
    (n, g) => n + g.entries.reduce((m, e) => m + e.files.length, 0), 0);
  $('brand-sub').textContent = `${total} files · ${S.registry.history.commits} versions`;
  renderStatus();
  if (S.view === 'home') paintHome(['recent']);
  // Setup opens before the registry: its settings list fills in now.
  if (S.view === 'setup') paintSetup();
  return true;
}

/**
 * First run: with no setup.json, the default landing is #setup. Only the
 * default — a deep link is honoured — and only if nobody has navigated since
 * the page loaded, so a slow answer never yanks someone out of a view they
 * chose. A setup.json that cannot be read is said on Home, never a redirect
 * loop: setup offers to rewrite it.
 */
function firstRunCheck(hash) {
  const navs = S.navs;
  api('GET', '/api/setup/status').then((st) => {
    S.setupState = st.state;
    if (st.state === 'error') {
      notice('warn', `${st.error}. Open setup from Home to rewrite it.`, null, true);
      return;
    }
    if (st.state === 'none' && S.navs === navs && S.view === 'home' && landsOnHome(hash)) openSetup();
  }, () => { /* no answer: stay where we are */ });
}

/** Whether routeHash would land this hash on Home: no file, no drawer, no view. */
function landsOnHome(hash) {
  hash = movedHash(hash);
  if (hashIs(hash, '#assist') || /^#file=/.test(hash)) return false;
  const v = viewForHash(hash);
  return !v || v.id === 'home';
}

/**
 * Deep links. `#file=<encoded path>` opens a file, `#assist` opens the drawer
 * over Home, and every VIEWS row with a hash opens its view. Anything else
 * lands on Home. On a cold load the Files panel stays shut even for a file
 * link: it is collapsed on every load.
 */
/** A hash names a view exactly, optionally followed by &-parameters: #models-x is not #models. */
const hashIs = (hash, h) => hash === h || hash.startsWith(`${h}&`);
/** The view a hash opens: its exact hash, or a row's own `match` for a hash that carries a path (#packs/<id>). */
const viewForHash = (hash) => VIEWS.find((x) => x.hash && (x.match ? x.match(hash) : hashIs(hash, x.hash)));

/** The hash an old bookmark stands for now, or the hash itself. */
function movedHash(hash) {
  const m = MOVED_HASHES.find(([old]) => hashIs(hash, old));
  return m ? m[1] : hash;
}

function routeHash(hash, { cold = false } = {}) {
  const now = movedHash(hash);
  if (now !== hash) {
    window.history.replaceState(null, '', now === '#home' ? location.pathname + location.search : now);
    hash = now;
  }
  if (hashIs(hash, '#assist')) {
    if (cold) goHome();
    return openDrawer();
  }
  const m = hash.match(/^#file=([^&]+)/);
  if (m) {
    let p = null;
    try { p = decodeURIComponent(m[1]); } catch { /* a malformed escape is an unknown link */ }
    const entry = p && entryForFile(p);
    if (entry) {
      if (!cold && S.view === 'entry' && S.file?.path === p) return;
      return openEntry(entry, p, homeOf(entry));
    }
    return cold ? goHome() : openHome();
  }
  const v = viewForHash(hash);
  if (v) {
    // `moved` lets a view whose hash carries a parameter (a pack's page) reopen when only that parameter changed.
    if (!cold && S.view === v.id && !v.moved?.(hash)) return;
    return v.open();
  }
  if (cold) return goHome();
  if (S.view !== 'home') openHome(); else window.history.replaceState(null, '', location.pathname + location.search);
}

/** The page a registry entry's files are listed on (GROUP_HOME), or Search for one no page lists. */
function homeOf(entry) {
  const g = (S.registry?.groups || []).find((x) => x.entries.includes(entry));
  return GROUP_HOME[g?.id] || 'search';
}

function entryForFile(p) {
  for (const g of S.registry?.groups || []) {
    const e = g.entries.find((x) => x.files.some((f) => f.path === p));
    if (e) return e;
  }
  return null;
}

/* ── navigation ──────────────────────────────────────────────────────── */
/** The sidebar is navigation only: built once from VIEWS, then only re-marked. */
const UI = {
  rail: store.get('acs.rail') === 'collapsed' ? 'collapsed' : 'expanded',
};
const narrow = () => !!window.matchMedia?.('(max-width: 900px)').matches;

function renderNav() {
  const nav = $('nav');
  nav.innerHTML = '';
  for (const [group, title, order] of NAV_GROUPS) {
    const sec = el('div', 'nav-group');
    if (title) sec.appendChild(el('div', 'nav-group-title', title));
    for (const id of order) { const v = viewById(id); if (v?.group === group) sec.appendChild(navButton(v)); }
    nav.appendChild(sec);
  }
  const foot = $('nav-foot');
  foot.innerHTML = '';
  for (const v of VIEWS.filter((x) => x.group === 'footer')) foot.appendChild(navButton(v));

  $('rail-toggle').onclick = () => setRail(UI.rail === 'collapsed' ? 'expanded' : 'collapsed');
  $('nav-menu').innerHTML = ICONS.menu;
  $('nav-menu').onclick = () => setNavOverlay(!$('app').classList.contains('nav-open'));
  $('nav-scrim').onclick = () => setNavOverlay(false);
  setRail(UI.rail, { save: false });
  syncNav();
}

function navButton(v) {
  const b = el('button', 'nav-item');
  b.id = `btn-${v.id}`;
  b.dataset.view = v.id;
  b.title = v.label;
  const icon = el('span', 'nav-icon');
  icon.innerHTML = ICONS[v.icon] || '';
  b.appendChild(icon);
  b.appendChild(el('span', 'nav-label', v.label));
  if (v.badge) {
    const badge = el('span', 'nav-badge');
    badge.hidden = true;
    b.appendChild(badge);
  }
  b.onclick = () => {
    if (v.kind !== 'action') setNavOverlay(false);
    if (navNow(v)) v.open();
  };
  return b;
}

/**
 * The gate every navigation passes — sidebar clicks and ⌘K alike. Other
 * views need the registry: before it lands a request only takes the one
 * pending-navigation slot (see boot), so a newer one replaces it. Views that
 * open at once (Home, Files) supersede whatever was pending.
 */
function navNow(v) {
  S.navs++;
  if (!S.registry && v.kind !== 'action' && v.id !== 'home' && v.id !== 'search' && v.id !== 'setup') { S.pendingNav = v.hash; return false; }
  if (v.kind !== 'action') S.pendingNav = null;
  return true;
}

/** Re-mark the sidebar: the current view, badges, and the theme toggle. */
function syncNav() {
  for (const v of VIEWS) {
    const b = $(`btn-${v.id}`);
    if (!b) continue;
    const page = v.kind !== 'action' && S.view === v.id;
    // Inside a file, the view it came from stays marked: "you are here, under it", not the page itself.
    const at = S.view === 'entry' ? S.fromView : S.view;
    const under = v.kind !== 'action' && S.view !== v.id && (at === v.id || viewById(at)?.parent === v.id);
    const here = page || under;
    b.classList.toggle('active', here);
    if (page) b.setAttribute('aria-current', 'page'); else if (under) b.setAttribute('aria-current', 'location'); else b.removeAttribute('aria-current');
    // A short window: the active item is never left below the sidebar's fold.
    if (here) b.scrollIntoView?.({ block: 'nearest' });
    if (v.badge) {
      const n = v.badge() || 0;
      const badge = b.querySelector('.nav-badge');
      badge.hidden = n <= 0;
      badge.textContent = n > 0 ? String(n) : '';
      b.title = n > 0 ? `${v.label} — ${n} alert${n === 1 ? '' : 's'}` : v.label;
    }
  }
  const theme = $('btn-theme');
  if (theme) {
    const dark = document.documentElement.dataset.theme !== 'light';
    theme.querySelector('.nav-icon').innerHTML = dark ? ICONS.sun : ICONS.moon;
    theme.querySelector('.nav-label').textContent = dark ? 'Light theme' : 'Dark theme';
    theme.title = dark ? 'Switch to the light theme' : 'Switch to the dark theme';
  }
}

function setRail(mode, { save = true } = {}) {
  UI.rail = mode;
  const collapsedRail = mode === 'collapsed';
  $('app').classList.toggle('rail-collapsed', collapsedRail);
  const t = $('rail-toggle');
  t.innerHTML = ICONS.rail;
  t.setAttribute('aria-label', collapsedRail ? 'Expand sidebar' : 'Collapse sidebar');
  t.title = collapsedRail ? 'Expand sidebar' : 'Collapse sidebar';
  t.setAttribute('aria-pressed', String(collapsedRail));
  if (save) store.set('acs.rail', mode);
}

function setNavOverlay(open, { focusNav = true } = {}) {
  $('app').classList.toggle('nav-open', open);
  $('nav-menu').setAttribute('aria-expanded', String(open));
  $('nav-menu').setAttribute('aria-label', open ? 'Close navigation' : 'Open navigation');
  // Only while it is still open: closing it before the timer runs must not steal focus back.
  if (open && focusNav) setTimeout(() => { if ($('app').classList.contains('nav-open')) $('sidebar').querySelector('.nav-item')?.focus(); }, 0);
}

/** ⌘K: the Search page, its box focused. */
function focusSearch() {
  setNavOverlay(false);
  if (navNow(viewById('search'))) openSearch({ focus: true });
}

function toggleTheme() {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  store.set('acs.theme', next);
  syncNav();
}

/* ── Search page ─────────────────────────────────────────────────────── */
/**
 * ⌘K from anywhere: one box over every config file the registry lists, and
 * what you opened lately. Each file also has a page that lists it (GROUP_HOME);
 * this is the way in for someone who knows what is in the file, not where.
 */
const RECENT_KEY = 'acs.recentFiles';
/** Recently opened, kept in this browser only. It records opens, never edits. */
function recentFiles() {
  try { const v = JSON.parse(store.get(RECENT_KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}
function rememberOpened(f, entry) {
  store.set(RECENT_KEY, JSON.stringify(pushRecent(recentFiles(), {
    path: f.path, display: f.display, label: entry?.label ?? f.display.split('/').pop(),
    synthetic: !!entry?.id?.startsWith('adhoc:'),
  })));
}

const FILES = { query: '', timer: null };

function openSearch({ focus = false } = {}) {
  if (S.view !== 'search') {
    if (!confirmDiscard()) return;
    S.view = 'search';
    leaveEditor();
    FILES.query = '';
    window.history.replaceState(null, '', '#search');
    renderSidebar();
    renderAll();
  }
  if (focus) { $('search')?.focus(); $('search')?.select(); }
}

function renderSearch(c) {
  const page = el('div', 'files');
  const top = el('div', 'files-search-wrap');
  const input = el('input', 'search files-search');
  input.id = 'search';
  input.placeholder = 'Search all config…  ⌘K';
  input.setAttribute('aria-label', 'Search all config');
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.value = FILES.query;
  input.addEventListener('input', () => {
    clearTimeout(FILES.timer);
    FILES.query = input.value.trim();
    if (FILES.query.length < 2) return paintSearchBody();
    FILES.timer = setTimeout(paintSearchBody, 220);
  });
  top.appendChild(input);
  page.appendChild(top);
  const body = el('div', 'files-body');
  body.id = 'files-body';
  page.appendChild(body);
  c.appendChild(page);
  paintSearchBody();
}

/** The part below the search box: results while searching, else what was opened lately. */
function paintSearchBody() {
  const body = $('files-body');
  if (!body || S.view !== 'search') return;
  body.innerHTML = '';
  if (FILES.query.length >= 2) return paintSearch(body, FILES.query);
  body.appendChild(recentCard());
  body.appendChild(el('div', 'scope-sub files-where',
    'Files also open from the pages that list them: instruction files on Context, skills, subagents, commands and MCP on Tools, settings and hooks on Setup.'));
}

function recentCard() {
  const card = el('section', 'home-card files-recent');
  const head = el('div', 'home-card-head');
  head.appendChild(el('h2', 'home-card-title', 'Recently opened'));
  card.appendChild(head);
  const row = el('div', 'files-recent-row');
  const items = recentFiles().filter((r) => r.synthetic || entryForFile(r.path));
  if (!items.length) row.appendChild(el('div', 'home-muted', 'Files you open appear here — in this browser only.'));
  for (const r of items) {
    const b = el('button', 'files-recent-item');
    const entry = entryForFile(r.path);
    b.appendChild(el('span', `item-dot ${entry?.harness || 'claude'}`));
    b.appendChild(el('span', 'files-item-label', r.synthetic ? r.display.split('/').pop() : (entry?.label ?? r.label)));
    b.title = r.display;
    b.onclick = () => (entry ? openEntry(entry, r.path) : openInEditor(r.path, r.display));
    row.appendChild(b);
  }
  card.appendChild(row);
  return card;
}

/**
 * A page's list of registry files: one row per entry, its name (told apart
 * from look-alikes by shownLabels), where it is, and Open. `create` adds the
 * group's New button, even before the group has its first file.
 */
function entryList(groupIds, { create = null, empty = 'None yet.' } = {}) {
  const wrap = el('div', 'entry-list');
  const groups = (S.registry?.groups || []).filter((g) => groupIds.includes(g.id));
  const entries = groups.flatMap((g) => g.entries);
  const labels = shownLabels(entries);
  if (!S.registry) wrap.appendChild(el('div', 'scope-sub', S.registryFailed ? `The file list is unavailable: ${S.registryFailed}. Reload to try again.` : 'Loading files…'));
  else if (!entries.length) wrap.appendChild(el('div', 'scope-sub', empty));
  for (const e of entries) {
    const row = el('div', 'scope-item entry-row');
    row.dataset.entry = e.id;
    const body = el('div', 'scope-body');
    const name = el('div', 'scope-path');
    name.appendChild(el('span', `item-dot ${e.harness}`));
    name.append(labels[e.id]);
    if (e.extraFiles > 0) name.appendChild(el('span', 'entry-count', plural(e.extraFiles + 1, 'file')));
    body.appendChild(name);
    body.appendChild(el('div', 'scope-note', e.description ? `${e.display} · ${e.description}` : e.display));
    row.appendChild(body);
    const open = el('button', 'btn ghost scope-open', 'Open');
    open.dataset.path = e.primary || e.files[0]?.path || '';
    open.setAttribute('aria-label', `Open ${labels[e.id]}`);
    open.onclick = () => openEntry(e);
    row.appendChild(open);
    wrap.appendChild(row);
  }
  if (create) {
    const add = el('button', 'btn entry-new', create.label);
    add.onclick = () => createInGroup(groups.find((g) => g.createKind) || { createKind: create.kind, title: create.title });
    wrap.appendChild(add);
  }
  return wrap;
}

async function paintSearch(body, q) {
  body.appendChild(el('div', 'scope-sub', '')).innerHTML = '<span class="spinner"></span> searching…';
  let data;
  try { data = await api('GET', `/api/search?q=${encodeURIComponent(q)}`); }
  catch (e) { if (FILES.query === q) { body.innerHTML = ''; body.appendChild(el('div', 'scope-sub', e.message)); } return; }
  // Typed on since, or left the page: this answer is for a query nobody holds.
  if (FILES.query !== q || S.view !== 'search') return;
  body.innerHTML = '';
  const box = el('div', 'results');
  box.appendChild(el('div', 'scope-sub',
    !data.hits.length ? `Nothing matches “${q}”.`
      : data.total > data.hits.length ? `The first ${data.hits.length} of ${data.total} files that match “${q}”, by name or by what is in them — type more to narrow it`
        : `${plural(data.hits.length, 'file')} ${data.hits.length === 1 ? 'matches' : 'match'} “${q}”, by name or by what is in ${data.hits.length === 1 ? 'it' : 'them'}`));
  const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'ig');

  for (const h of data.hits) {
    const b = el('button', 'result');
    const head = el('div', 'result-head');
    head.appendChild(el('span', `item-dot ${h.harness}`));
    head.appendChild(el('span', 'result-name', `${h.entryLabel}${h.file !== 'SKILL.md' ? ' · ' + h.file : ''}`));
    head.appendChild(el('span', 'item-badge', h.group));
    head.appendChild(el('span', 'result-path', h.display));
    b.appendChild(head);
    for (const m of h.matches) {
      const line = el('div', 'result-line');
      line.innerHTML = `<span class="result-ln">${m.line}</span>` +
        esc(m.text).replace(rx, (x) => `<b>${x}</b>`);
      b.appendChild(line);
    }
    if (h.total > h.matches.length) {
      b.appendChild(el('div', 'result-line', `  +${h.total - h.matches.length} more`));
    }
    b.onclick = () => {
      const entry = findEntry(h.entryId);
      if (entry) openEntry(entry, h.path);
    };
    box.appendChild(b);
  }
  body.appendChild(box);
}

/** Every opener calls this: re-mark the sidebar. */
function renderSidebar() {
  syncNav();
}

function findEntry(id) {
  for (const g of S.registry?.groups || []) {
    const e = g.entries.find((x) => x.id === id);
    if (e) return e;
  }
  return null;
}

/* ── opening files ───────────────────────────────────────────────────── */
function confirmDiscard() {
  if (!isDirty()) return true;
  return confirm('You have unsaved changes. Discard them?');
}
const isDirty = () => S.file && S.draft !== S.original;

async function openEntry(entry, filePath, from) {
  if (!confirmDiscard()) return;
  S.navs++;
  // The view this file was opened from stays marked in the sidebar, so you keep your place (a bare link: the page that lists it).
  if (from) S.fromView = from;
  else if (S.view !== 'entry') S.fromView = VIEWS.some((v) => v.id === S.view && v.kind !== 'action') ? S.view : homeOf(entry);
  S.entry = entry;
  S.view = 'entry';
  clearNotice();
  renderSidebar();
  await loadFile(filePath || entry.primary || entry.files[0]?.path);
}

async function loadFile(p) {
  if (!p) return;
  try {
    const f = await api('GET', `/api/file?path=${encodeURIComponent(p)}`);
    S.file = f;
    S.original = f.content;
    S.draft = f.content;
    S.revoked = false;
    S.tab = S.tab === 'history' || S.tab === 'compare' ? 'preview' : S.tab;
    window.history.replaceState(null, '', `#file=${encodeURIComponent(f.path)}`);
    rememberOpened(f, S.entry);
    renderAll();
  } catch (e) {
    notice('error', e.message, null, true);
  }
}

/* ── chrome ──────────────────────────────────────────────────────────── */
function renderAll() {
  renderTopbar();
  renderFilebar();
  renderTabs();
  renderContent();
  renderStatus();
}

function renderTopbar() {
  const t = $('title');
  t.innerHTML = '';
  if (S.view === 'entry' && S.entry) {
    t.appendChild(el('span', 'title-text', S.entry.label));
    const tag = el('span', `harness-tag ${S.entry.harness}`,
      S.entry.harness === 'both' ? 'shared' : S.entry.harness);
    t.appendChild(tag);
    $('title-path').textContent = S.file?.display || S.entry.display;
    $('title-path').classList.add('is-path');
  } else {
    const v = viewById(S.view) || viewById('home');
    t.textContent = v.title;
    $('title-path').textContent = v.sub;
    $('title-path').classList.remove('is-path');
    const extra = v.titleExtra?.();
    if (extra) t.appendChild(extra);
  }
  const onEntry = S.view === 'entry' && !!S.file;
  // Assist is a chat over the whole corpus — reachable with nothing open.
  $('btn-assist').disabled = false;

  const del = $('btn-delete');
  del.hidden = !onEntry;
  del.disabled = !onEntry || !S.entry?.deletable;
  del.title = S.entry?.deletable === false
    ? (S.entry.undeletableReason || 'This cannot be moved to Trash')
    : 'Move to Trash (you can restore it)';

  // Copying a skill across harnesses is only meaningful for skills.
  const copy = $('btn-copy');
  const isSkill = S.entry?.kindLabel === 'skill' && /SKILL\.md$/.test(S.file?.path || '');
  copy.hidden = !(onEntry && isSkill);
  if (!copy.hidden) {
    copy.textContent = S.entry.harness === 'claude' ? 'Copy to Codex' : 'Copy to Claude';
  }
}

function renderFilebar() {
  const bar = $('filebar');
  const files = S.entry?.files || [];
  const group = S.entry ? S.registry.groups.find((g) => g.entries.includes(S.entry)) : null;
  const canAdd = !!group?.canAddFiles && S.entry?.kindLabel === 'skill';

  if (S.view !== 'entry' || (files.length < 2 && !canAdd)) { bar.hidden = true; return; }
  bar.hidden = false;
  bar.innerHTML = '';
  for (const f of files) {
    const c = el('button', 'filechip' + (S.file?.path === f.path ? ' active' : ''), f.name);
    c.onclick = () => { if (confirmDiscard()) loadFile(f.path); };
    bar.appendChild(c);
  }
  if (canAdd) {
    const add = el('button', 'filechip', '+ file');
    add.title = 'Add a reference file to this skill';
    add.onclick = addFileToEntry;
    bar.appendChild(add);
  }
}

function renderTabs() {
  const tabs = $('tabs');
  tabs.innerHTML = '';
  tabs.style.display = (S.view === 'entry' && S.file) ? 'flex' : 'none';
  if (S.view !== 'entry' || !S.file) return;
  const list = [['preview', 'Preview'], ['edit', 'Edit'], ['history', 'History']];
  if (S.entry.pairedWith && /SKILL\.md$/.test(S.file.path)) list.push(['compare', 'Compare']);
  for (const [id, label] of list) {
    const b = el('button', 'tab' + (S.tab === id ? ' active' : ''), label);
    b.onclick = () => { S.tab = id; renderContent(); renderTabs(); renderStatus(); };
    tabs.appendChild(b);
  }
}

function renderStatus() {
  const L = $('status-left'), R = $('status-right');
  if (S.view === 'entry' && S.file) {
    const lines = S.draft.split('\n').length;
    L.textContent = `${lines} lines · ${S.draft.length.toLocaleString()} chars · ${S.file.kind}`
      + (S.tab === 'edit' ? ' · Esc leaves the editor' : '');
    R.innerHTML = '';
    if (isDirty()) {
      R.appendChild(el('span', 'dot-dirty', '● unsaved'));
    } else {
      R.appendChild(el('span', null, 'saved'));
    }
  } else {
    L.textContent = S.registry ? `history: ${S.registry.history.path}` : '';
    R.textContent = '';
  }
  // Save only ever acts on the open file — never leave it live on a view that
  // isn't showing one.
  $('btn-save').disabled = S.view !== 'entry' || !isDirty() || !!S.revoked;
  $('btn-save').title = S.revoked ? 'This folder is no longer editable' : !isDirty() ? 'No changes to save' : 'Save';
  $('btn-save').hidden = S.view !== 'entry' || !S.file;
}

/* ── content panes ───────────────────────────────────────────────────── */
function renderContent() {
  const c = $('content');
  c.innerHTML = '';
  // Every other view either renders here (Home) or is painted by its own
  // open function (search by doSearch), which owns its loading state.
  if (S.view !== 'entry') return viewById(S.view)?.render?.(c);
  if (!S.file) return;

  if (S.tab === 'preview') return renderPreview(c);
  if (S.tab === 'edit') return renderEditor(c);
  if (S.tab === 'history') return renderHistory(c);
  if (S.tab === 'compare') return renderCompare(c);
}

/**
 * Every accepted navigation away from a file leaves the editor this way:
 * nothing stays open behind another view, so the discard prompt cannot
 * repeat and Assist cannot attach a file that is no longer on screen.
 */
function leaveEditor() {
  S.navs++;          // every view change passes here: first run's redirect yields to it
  S.entry = null; S.file = null; S.original = ''; S.draft = ''; S.revoked = false;
}

/** Home, without the confirm: for transitions whose file is already gone. */
function goHome() {
  S.view = 'home';
  leaveEditor();
  window.history.replaceState(null, '', location.pathname + location.search);
  renderSidebar();
  renderAll();
}
function openHome() {
  if (!confirmDiscard()) return;
  goHome();
}

/**
 * Split a leading YAML frontmatter block off the body. Markdown would otherwise
 * render `---\nname: x\n---` as a setext heading, which swallows the top of
 * every SKILL.md.
 */
function splitFrontmatter(text) {
  if (!text.startsWith('---')) return { fields: null, body: text };
  const end = text.indexOf('\n---', 3);
  if (end === -1) return { fields: null, body: text };
  const block = text.slice(3, end);
  // The closing `---` may be the last line with no trailing newline; treating a
  // missing newline as index 0 would hand the whole file back as the body and
  // render the frontmatter as a heading all over again.
  const nl = text.indexOf('\n', end + 1);
  const body = nl === -1 ? '' : text.slice(nl + 1);
  const fields = [];
  for (const line of block.split('\n')) {
    const m = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (m) fields.push([m[1], m[2].trim()]);
    else if (fields.length && line.trim()) fields[fields.length - 1][1] += ' ' + line.trim();
  }
  return { fields: fields.length ? fields : null, body };
}

function renderPreview(c) {
  if (S.file.kind !== 'markdown') {
    c.appendChild(el('pre', 'raw', S.draft));
    return;
  }
  const { fields, body } = splitFrontmatter(S.draft);
  const d = el('div', 'md');
  if (fields) {
    const card = el('div', 'fm-card');
    for (const [k, v] of fields) {
      const row = el('div', 'fm-row');
      row.appendChild(el('div', 'fm-key', k));
      row.appendChild(el('div', 'fm-val', v));
      card.appendChild(row);
    }
    d.appendChild(card);
  }
  const bodyEl = el('div');
  bodyEl.innerHTML = renderMarkdown(body);
  d.appendChild(bodyEl);
  c.appendChild(d);
}

function renderEditor(c) {
  const wrap = el('div', 'editor-wrap');
  const ta = el('textarea', 'editor');
  ta.value = S.draft;
  ta.spellcheck = false;
  // A revoked folder: the draft can still be selected and copied, not edited.
  // readOnly stops typing, not code — so every path that changes the text
  // checks it too, and an input that got through anyway is put back.
  ta.readOnly = !!S.revoked;
  // Tab types two spaces; Esc leaves the editor (below), so the keyboard is never stuck in it.
  ta.setAttribute('aria-keyshortcuts', 'Escape');
  ta.oninput = () => {
    if (S.revoked) { ta.value = S.draft; return; }
    S.draft = ta.value; renderStatus();
  };
  ta.onkeydown = (ev) => {
    if (ev.key === 'Tab') {
      ev.preventDefault();
      if (S.revoked) return;
      const s = ta.selectionStart, e = ta.selectionEnd;
      ta.value = ta.value.slice(0, s) + '  ' + ta.value.slice(e);
      ta.selectionStart = ta.selectionEnd = s + 2;
      S.draft = ta.value;
      renderStatus();
    } else if (ev.key === 'Escape') {
      // Leave the editor without touching the draft: to Save when there is
      // something to save, else to the active tab.
      ev.preventDefault();
      const save = $('btn-save');
      if (!save.hidden && !save.disabled) save.focus();
      else $('tabs').querySelector('.tab.active')?.focus();
    }
  };
  wrap.appendChild(ta);
  c.appendChild(wrap);
  setTimeout(() => ta.focus(), 0);
}

async function renderHistory(c) {
  const box = el('div', 'hist');
  box.appendChild(el('div', 'scope-sub', 'Every save the studio has made to this file.'));
  c.appendChild(box);
  let data;
  try { data = await api('GET', `/api/history?path=${encodeURIComponent(S.file.path)}`); }
  catch (e) { box.appendChild(el('div', 'scope-sub', e.message)); return; }

  if (!data.commits.length) {
    box.appendChild(el('div', 'scope-sub', 'No versions recorded yet — the first save will create one.'));
    return;
  }
  data.commits.forEach((cm, i) => {
    const row = el('div', 'hist-row');
    row.appendChild(el('span', 'hist-sha', cm.sha.slice(0, 8)));
    row.appendChild(el('span', 'hist-when', new Date(cm.at).toLocaleString()));
    row.appendChild(el('span', 'hist-msg', cm.subject));
    if (i === 0) row.appendChild(el('span', 'item-badge', 'current'));

    const view = el('button', 'btn ghost', 'Compare');
    view.style.padding = '3px 10px';
    view.onclick = () => showVersionDiff(cm.sha);
    row.appendChild(view);

    if (i > 0) {
      const rest = el('button', 'btn danger', 'Restore');
      rest.style.padding = '3px 10px';
      rest.onclick = () => restoreVersion(cm.sha);
      row.appendChild(rest);
    }
    box.appendChild(row);
  });
}

async function showVersionDiff(sha) {
  const c = $('content');
  c.innerHTML = '';
  const back = el('button', 'btn ghost', '← back to history');
  back.style.margin = '16px 0 0 20px';
  back.onclick = () => renderContent();
  c.appendChild(back);
  try {
    const { content } = await api('GET',
      `/api/history/version?path=${encodeURIComponent(S.file.path)}&sha=${sha}`);
    c.appendChild(diffView(content, S.draft, `${sha.slice(0, 8)}`, 'now'));
  } catch (e) {
    c.appendChild(el('div', 'scope-sub', e.message));
  }
}

async function restoreVersion(sha) {
  if (S.revoked) return notice('warn', 'This folder is no longer editable — copy your changes first.', null, true);
  if (isDirty() && !confirm('You have unsaved changes in the editor. Restoring will discard them.\n\nContinue?')) return;
  if (!confirm(`Restore this file to version ${sha.slice(0, 8)}?\n\nThe current contents are recorded first, so this is reversible.`)) return;
  try {
    const r = await api('POST', '/api/history/restore', {
      path: S.file.path, sha, mtime: S.file.mtime,
    });
    S.file.content = r.content;
    S.file.mtime = r.mtime;
    S.original = r.content;
    S.draft = r.content;
    S.tab = 'preview';
    renderAll();
    notice('ok', `Restored to ${sha.slice(0, 8)}.`);
  } catch (e) {
    notice('error', e.message, null, true);
  }
}

async function renderCompare(c) {
  const other = findEntry(S.entry.pairedWith);
  if (!other) { c.appendChild(el('div', 'scope-sub', 'Paired skill not found.')); return; }
  const grid = el('div', 'compare');

  for (const [entry, content] of [[S.entry, S.draft], [other, null]]) {
    const col = el('div', 'compare-col');
    const head = el('div', 'compare-head');
    head.appendChild(el('span', `harness-tag ${entry.harness}`, entry.harness));
    head.appendChild(el('span', null, `${entry.label}/SKILL.md`));
    col.appendChild(head);
    const body = el('div', 'md');
    body.innerHTML = '<p style="color:var(--muted)">loading…</p>';
    col.appendChild(body);
    grid.appendChild(col);

    if (content != null) {
      body.innerHTML = renderMarkdown(content);
    } else {
      const p = entry.primary;
      api('GET', `/api/file?path=${encodeURIComponent(p)}`)
        .then((f) => { body.innerHTML = renderMarkdown(f.content); })
        .catch((e) => { body.innerHTML = `<p style="color:var(--red)">${esc(e.message)}</p>`; });
      const open = el('button', 'btn ghost', 'Open →');
      open.style.cssText = 'padding:2px 9px;margin-left:auto';
      open.onclick = () => openEntry(entry);
      head.appendChild(open);
    }
  }
  c.appendChild(grid);
}

/* ── diff ────────────────────────────────────────────────────────────── */
function lineDiff(a, b) {
  const A = a.split('\n'), B = b.split('\n');
  // Guard: full LCS is O(n*m); fall back to a blunt replace on huge files.
  if (A.length * B.length > 4_000_000) {
    return [...A.map((t) => ({ type: 'del', text: t })), ...B.map((t) => ({ type: 'add', text: t }))];
  }
  const m = A.length, n = B.length;
  const dp = Array.from({ length: m + 1 }, () => new Uint32Array(n + 1));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const out = [];
  let i = 0, j = 0;
  while (i < m && j < n) {
    if (A[i] === B[j]) { out.push({ type: 'ctx', text: A[i], na: i + 1, nb: j + 1 }); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { out.push({ type: 'del', text: A[i], na: i + 1 }); i++; }
    else { out.push({ type: 'add', text: B[j], nb: j + 1 }); j++; }
  }
  while (i < m) out.push({ type: 'del', text: A[i], na: ++i });
  while (j < n) out.push({ type: 'add', text: B[j], nb: ++j });
  return out;
}

function diffView(oldText, newText, oldLabel = 'before', newLabel = 'after') {
  const rows = lineDiff(oldText, newText);
  const wrap = el('div', 'diff');
  const changes = rows.filter((r) => r.type !== 'ctx').length;
  const head = el('div', 'scope-sub');
  head.style.padding = '0 8px 10px';
  head.textContent = changes === 0
    ? 'Identical.'
    : `${rows.filter(r => r.type === 'add').length} added, ${rows.filter(r => r.type === 'del').length} removed  ·  ${oldLabel} → ${newLabel}`;
  wrap.appendChild(head);

  // Collapse long unchanged runs to 3 lines of context on each side.
  const keep = new Array(rows.length).fill(false);
  rows.forEach((r, i) => {
    if (r.type === 'ctx') return;
    for (let k = Math.max(0, i - 3); k <= Math.min(rows.length - 1, i + 3); k++) keep[k] = true;
  });
  let skipped = 0;
  rows.forEach((r, i) => {
    if (!keep[i]) { skipped++; return; }
    if (skipped) { wrap.appendChild(el('div', 'diff-skip', `⋯ ${skipped} unchanged line${skipped === 1 ? '' : 's'}`)); skipped = 0; }
    const line = el('div', `diff-line ${r.type}`);
    line.appendChild(el('span', 'n', r.type === 'add' ? String(r.nb ?? '') : String(r.na ?? '')));
    const t = el('span', 't', (r.type === 'add' ? '+ ' : r.type === 'del' ? '- ' : '  ') + r.text);
    line.appendChild(t);
    wrap.appendChild(line);
  });
  if (skipped) wrap.appendChild(el('div', 'diff-skip', `⋯ ${skipped} unchanged line${skipped === 1 ? '' : 's'}`));
  return wrap;
}

/* ── save ────────────────────────────────────────────────────────────── */
async function save() {
  if (!isDirty() || S.revoked) return;
  // Snapshot exactly what is being sent. Anything typed during the round trip
  // must stay dirty — assigning from the live draft afterwards would mark
  // unwritten edits as saved.
  const file = S.file;
  const content = S.draft;

  const btn = $('btn-save');
  btn.disabled = true;
  btn.textContent = 'Saving…';
  try {
    const r = await api('PUT', '/api/file', {
      path: file.path, content, mtime: file.mtime,
    });
    const stillOpen = S.file && S.file.path === file.path;

    if (!r.saved && r.errors?.length) {
      notice('error', 'Not saved — this would break the file:', r.errors, true);
    } else if (r.unchanged) {
      notice('ok', 'No changes to save.');
    } else {
      if (stillOpen) {
        S.original = content;
        S.file.mtime = r.mtime;
      }
      const notes = [...(r.warnings || [])];
      if (r.historyError) notes.push(`File written, but not versioned: ${r.historyError}`);
      if (notes.length) notice('warn', 'Saved, with notes:', notes, true);
      else notice('ok', `Saved · version ${r.sha?.slice(0, 8) ?? ''}`);
      S.registry.history.commits++;
      if (stillOpen && S.draft !== content) {
        notice('warn', 'Saved what was sent — you typed more since, so there are still unsaved changes.', null, true);
      }
    }
  } catch (e) {
    notice('error', e.message, null, true);
  } finally {
    btn.textContent = 'Save';
    renderStatus();
  }
}

/* ── create / delete ─────────────────────────────────────────────────── */

/** The page on screen, repainted when it lists registry files (entryList), so a file added or removed elsewhere shows. */
function repaintEntryLists() {
  if (S.view === 'setup' && SETUP.step === 'settings') paintSetup();
  else if (S.view === 'tools' && TL.section === 'agents') paintAgents();
  else if (S.view === 'tools' && TL.section === 'skills' && SK.rows) paintSkills();
  else if (S.view === 'worktrees') document.querySelector('.wt-rules')?.replaceWith(worktreeRules());
}

async function refreshRegistry(selectPath) {
  S.registry = await api('GET', '/api/registry');
  // The rebuild produces fresh entry objects; re-point at the equivalent one so
  // identity checks (active row, "can add files") keep working.
  if (S.file) S.entry = entryForFile(S.file.path) ?? S.entry;
  resolveHarness();       // detection is re-run server-side on every rebuild
  paintModelsBadge(S.registry.modelAlerts || 0);
  renderSidebar();
  const total = S.registry.groups.reduce(
    (n, g) => n + g.entries.reduce((m, e) => m + e.files.length, 0), 0);
  $('brand-sub').textContent = `${total} files · ${S.registry.history.commits} versions`;
  repaintEntryLists();
  if (selectPath) {
    const entry = entryForFile(selectPath);
    if (entry) await openEntry(entry, selectPath);
  }
}

/* ── live file events ────────────────────────────────────────────────── */
/**
 * The corpus is edited by other things — Claude Code writing auto-memory, a
 * skill installed from the terminal, an agent touching a CLAUDE.md. Without
 * this the sidebar silently goes stale until a reload.
 */
function connectEvents() {
  const es = new EventSource('/api/events');

  es.onmessage = (ev) => {
    let d;
    try { d = JSON.parse(ev.data); } catch { return; }
    if (d.type === 'roots') return void handleRootsEvent(d);
    if (d.type !== 'files') return;
    handleFileEvent(d);
  };

  es.onerror = () => setLive(false);
  es.onopen = () => setLive(true);
}

async function handleFileEvent(d) {
  await refreshRegistry().catch(() => {});
  if (isSkillsView() && !SK.moving && [d.addedPaths, d.removedPaths, d.changedPaths, d.revokedPaths]
    .some((paths) => paths?.some((p) => p.includes('/skills/')))) void reloadSkills().catch(() => {});
  const openPath = S.file?.path;
  const plan = fileEventPlan(d, { openPath, dirty: isDirty() });

  if (plan.open === 'revoked') {
    // Not a deletion: the file is still there, the studio may no longer save
    // it. Closing would throw the draft away, so it stays, read-only.
    S.revoked = true;
    renderAll();
    notice('warn', plan.dirty
      ? 'This folder is no longer editable — copy your changes. They are still here, but the studio can no longer save this file.'
      : 'This folder is no longer editable — the file is shown read-only.', null, true);
    return;
  }

  if (plan.open === 'closed') {
    S.entry = null; S.file = null; S.original = ''; S.draft = '';
    goHome();
    notice('warn', plan.studio
      ? 'The file you had open was moved to the studio trash.'
      : 'The file you had open was deleted outside the studio.', null, true);
    return;
  }

  const conflict = () => notice('warn',
    // Never silently discard their edits — the save will 409 anyway.
    'This file changed on disk while you were editing it. Your unsaved changes are still here, but saving will be refused until you reload.',
    null, true);
  if (plan.open === 'conflict' && !plan.studio) { conflict(); return; }

  if (plan.open === 'conflict' || plan.open === 'reload') {
    // A studio write may be this tab's own save, with more typed since; and
    // anything may have been typed while this fetch was in flight — so the
    // decision is made after it, from the editor's state then.
    const f = await api('GET', `/api/file?path=${encodeURIComponent(openPath)}`).catch(() => null);
    const what = reloadDecision({ sameFile: S.file?.path === openPath, dirty: isDirty(), fetched: f?.content ?? null, original: S.original });
    if (what === 'meta') {
      S.file.mtime = f.mtime; S.file.size = f.size; S.file.lines = f.lines;
      renderStatus();
    } else if (what === 'replace') {
      S.file = f; S.original = f.content; S.draft = f.content;
      renderAll();
      if (!plan.studio) notice('ok', 'Reloaded — this file changed on disk.');
    } else if (what === 'conflict') {
      conflict();
    }
    return;
  }

  // Only announce structural changes made outside the studio.
  const added = plan.announce ? d.added || [] : [];
  const removed = plan.announce ? d.removed || [] : [];
  const parts = [];
  if (added.length) parts.push(`${added.length} added`);
  if (removed.length) parts.push(`${removed.length} removed`);
  if (parts.length) {
    // The paths, in display form: two CLAUDE.md files are two different places.
    const names = [...added, ...removed].slice(0, 3).join(', ');
    notice('ok', `${parts.join(', ')} outside the studio — ${names}${(added.length + removed.length) > 3 ? '…' : ''}`);
  }
  setLive(true);
}

function setLive(on) {
  const dot = $('live-dot');
  if (dot) {
    dot.classList.toggle('on', !!on);
    dot.title = on ? 'Watching for changes made outside the studio' : 'Live updates disconnected — reconnecting';
  }
}

async function createInGroup(group) {
  // Worktrees are not a file scaffold — registering a project runs `wtinit`.
  if (group.createKind === 'worktree-project') return openWorktreeForm();
  const name = prompt(`New ${group.title.replace(/s$/, '').toLowerCase()} name\n\nLowercase letters, numbers and hyphens.`);
  if (!name) return;
  try {
    const r = await api('POST', '/api/create', { kind: group.createKind, name });
    await refreshRegistry(r.path);
    S.tab = 'edit';
    renderAll();
    notice('ok', `Created ${r.display} — fill in the description, then Save.`);
  } catch (e) {
    notice('error', e.message, null, true);
  }
}


/* ── register a worktree project ─────────────────────────────────────── */

/**
 * The + on Worktrees runs `wtinit` for a repo, so a new project gets its trunk,
 * its layout and its own commands without dropping to a terminal.
 */
async function openWorktreeForm() {
  let data;
  try {
    data = await api('GET', '/api/worktree?status=0');
  } catch (e) {
    return notice('error', e.message, null, true);
  }
  if (!data.candidates.length) {
    return notice('ok', 'Every git repo found is already registered.');
  }

  const wrap = el('div', 'wt-overlay');
  const card = el('div', 'wt-card');
  wrap.appendChild(card);
  card.appendChild(el('h2', 'wt-title', 'Register a project'));
  card.appendChild(el('p', 'wt-sub',
    'Creates the trunk, sets where worktrees go, and defines this project’s commands. Runs once per project.'));

  const field = (label, control, hint) => {
    const f = el('div', 'wt-field');
    f.appendChild(el('label', null, label));
    f.appendChild(control);
    const h = el('div', 'wt-hint', hint || '');
    f.appendChild(h);
    card.appendChild(f);
    return h;
  };

  const repo = el('select');
  for (const c of data.candidates) {
    const o = el('option', null, c.display);
    o.value = c.path;
    repo.appendChild(o);
  }
  field('Repository', repo);

  const key = el('input');
  key.type = 'text';
  field('Project name', key,
    'Names the trunk and the worktrees — myapp gives myapp-trunk and myapp-<name>.');

  const cmd = el('input');
  cmd.type = 'text';
  const cmdHint = field('Command prefix', cmd, '');

  const base = el('select');
  field('Branch from', base, 'New worktrees are always cut from the latest of this branch.');

  const layout = el('select');
  for (const [v, t] of [
    ['flat', 'Beside the trunk (myapp/myapp-alpha)'],
    ['sub', 'In a subfolder (projects/myapp-wt/myapp-alpha)'],
  ]) {
    const o = el('option', null, t);
    o.value = v;
    layout.appendChild(o);
  }
  field('Where worktrees go', layout,
    'Use a subfolder when the containing directory also holds other projects.');

  const out = el('pre', 'wt-out');
  out.hidden = true;
  card.appendChild(out);

  const row = el('div', 'wt-actions');
  const cancel = el('button', 'btn ghost', 'Cancel');
  const go = el('button', 'btn primary', 'Register');
  row.appendChild(cancel);
  row.appendChild(go);
  card.appendChild(row);

  const guessKey = (p) => p.split('/').pop().toLowerCase().replace(/[^a-z0-9-]/g, '');
  const syncCmd = () => {
    cmdHint.textContent = cmd.value
      ? `Gives you ${cmd.value}new, ${cmd.value}ls, ${cmd.value}go — and ${cmd.value} to jump to the trunk.`
      : 'Optional. Without one you use the generic wnew/wls inside the repo.';
  };

  const loadBases = async () => {
    base.innerHTML = '';
    try {
      const b = await api('GET', `/api/worktree/bases?repo=${encodeURIComponent(repo.value)}`);
      for (const name of b.bases) {
        const o = el('option', null, name);
        o.value = name;
        if (name === b.suggested) o.selected = true;
        base.appendChild(o);
      }
      if (!b.bases.length) base.appendChild(el('option', null, '(no origin branches found)'));
    } catch {
      base.appendChild(el('option', null, '(could not read branches)'));
    }
  };

  const onRepo = () => {
    key.value = guessKey(repo.value);
    cmd.value = key.value;
    syncCmd();
    loadBases();
  };
  repo.onchange = onRepo;
  cmd.oninput = syncCmd;
  onRepo();

  const close = () => {
    document.removeEventListener('keydown', onKey);
    wrap.remove();
  };
  const onKey = (ev) => { if (ev.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  cancel.onclick = close;
  wrap.onclick = (ev) => { if (ev.target === wrap) close(); };

  go.onclick = async () => {
    go.disabled = true;
    go.textContent = 'Running…';
    out.hidden = false;
    out.textContent = 'wtinit…';
    const body = {
      repoPath: repo.value,
      key: key.value.trim(),
      cmd: cmd.value.trim(),
      base: base.value.startsWith('origin/') ? base.value : '',
    };
    if (layout.value === 'sub') {
      const parent = repo.value.split('/').slice(0, -1).join('/');
      body.root = `${parent}/${body.key}-wt`;
    }
    try {
      const r = await api('POST', '/api/worktree/init', body);
      out.textContent = r.output;
      go.textContent = 'Done';
      await refreshRegistry();
      renderAll();
      notice('ok', `${body.key} registered — open a new terminal to use ${body.cmd || 'wnew'}.`);
      setTimeout(close, 2500);
    } catch (e) {
      out.textContent = e.message;
      go.disabled = false;
      go.textContent = 'Register';
    }
  };

  document.body.appendChild(wrap);
  key.focus();
}

/** Seed a new skill in the other harness from the open one. */
async function copyToOtherHarness() {
  const from = S.entry.harness;
  const kind = from === 'claude' ? 'codex-skill' : 'claude-skill';
  const name = prompt(`Copy "${S.entry.label}" into ${from === 'claude' ? 'Codex' : 'Claude'} skills as:`, S.entry.label);
  if (!name) return;
  try {
    const r = await api('POST', '/api/create', { kind, name, sourcePath: S.file.path });
    await refreshRegistry(r.path);
    notice('ok', `Created ${r.display} as a copy — edit it freely, the two are expected to diverge.`);
  } catch (e) {
    notice('error', e.message, null, true);
  }
}

async function addFileToEntry() {
  const name = prompt('New file name inside this skill\n\ne.g. reference.md, config.example.json');
  if (!name) return;
  try {
    const r = await api('POST', '/api/create-file', { dir: S.entry.dir, name });
    await refreshRegistry(r.path);
    notice('ok', `Created ${r.display}.`);
  } catch (e) {
    notice('error', e.message, null, true);
  }
}

async function deleteTarget({ path: p, label, isWhole, protectedEntry }) {
  if (protectedEntry) {
    const typed = prompt(
      `"${label}" is loaded by your CLI on every session.\n\n` +
      `Type its name to move it to Trash:`);
    if (typed !== label) {
      if (typed !== null) notice('warn', 'Name did not match — nothing was moved.');
      return;
    }
  } else if (!confirm(
    `Move ${label} to Trash?\n\n` +
    `It is saved to history first, so you can restore it from Trash or from history.`)) {
    return;
  }

  try {
    const r = await api('POST', '/api/delete', { path: p });
    const wasOpen = S.file && (S.file.path === p || S.file.path.startsWith(p + '/'));
    await refreshRegistry();
    if (wasOpen || isWhole) {
      S.entry = null; S.file = null; S.original = ''; S.draft = '';
      goHome();
    } else {
      renderAll();
    }
    notice('ok', `Moved ${r.display} (${plural(r.files, 'file')}) to Trash. Restore it from there.`, null, true);
  } catch (e) {
    notice('error', e.message, null, true);
  }
}

function deleteOpenEntry() {
  const e = S.entry;
  if (!e) return;
  if (!e.deletable) { notice('warn', e.undeletableReason || 'This cannot be moved to Trash.', null, true); return; }

  const multi = e.files.length > 1;
  // For a multi-file skill, make "this file" vs "the whole skill" an explicit choice.
  if (multi && S.file) {
    const whole = confirm(
      `Move the whole "${e.label}" skill (${e.files.length} files) to Trash?\n\n` +
      `OK = the entire skill\nCancel = only ${S.file.display.split('/').pop()}`);
    if (whole) {
      return deleteTarget({ path: e.dir, label: e.label, isWhole: true, protectedEntry: e.protected });
    }
    return deleteTarget({ path: S.file.path, label: S.file.display.split('/').pop(), isWhole: false });
  }
  const target = e.files.length === 1 && !e.dir.endsWith(e.label) ? e.files[0].path : (e.primary || e.files[0]?.path);
  return deleteTarget({
    path: e.kindLabel === 'skill' ? e.dir : target,
    label: e.label, isWhole: true, protectedEntry: e.protected,
  });
}

/* ── multi-select (Memory facts, Context rows) ───────────────────────── */

/**
 * One selection per view. Only rows painted right now count: `shown` is
 * rebuilt on every paint and pruneSelection drops anything not in it, so a
 * row hidden by a filter, a tab or a closed card is never sent — the count
 * on the bar is always exactly what Delete sends.
 */
const SELECT_CAP = 200;
const newSelection = () => ({ ids: new Set(), labels: new Map(), shown: new Map(), busy: false, bar: null });

/** A row's checkbox; `why` makes it a disabled one that says why. */
function selectBox(sel, id, label, why = null) {
  const wrap = el('span', 'sel-box');
  const cb = el('input', 'sk-check sel-check');
  cb.type = 'checkbox';
  cb.setAttribute('aria-label', `Select ${label}`);
  wrap.appendChild(cb);
  if (why) {
    cb.disabled = true;
    // On the wrapper too: a disabled input gets no hover in some browsers.
    cb.title = why; wrap.title = why;
    return wrap;
  }
  sel.labels.set(id, label);
  sel.shown.set(id, cb);
  cb.checked = sel.ids.has(id);
  cb.disabled = sel.busy;
  cb.onchange = () => { if (cb.checked) sel.ids.add(id); else sel.ids.delete(id); paintSelectBar(sel); };
  return wrap;
}

/** The sticky "N selected · Move to Trash · Clear" bar. */
function selectBar(sel, onDelete) {
  const bar = el('div', 'sel-bar');
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', 'Selection');
  const count = el('span', 'sel-count');
  // Focusable by script only: where focus lands once the button that had it is gone.
  count.setAttribute('tabindex', '-1');
  const all = el('button', 'btn ghost', 'Select all (visible)');
  all.onclick = () => {
    const ids = [...sel.shown.keys()];
    sel.ids = new Set(ids.slice(0, SELECT_CAP));
    if (ids.length > SELECT_CAP) notice('warn', `Selected the first ${SELECT_CAP} of ${ids.length} — the most Trash takes at once.`);
    paintSelectBar(sel);
  };
  const del = el('button', 'btn danger', 'Move to Trash…');
  del.onclick = () => onDelete([...sel.ids]);
  const clear = el('button', 'btn ghost', 'Clear');
  clear.onclick = () => { sel.ids.clear(); paintSelectBar(sel); focusBar(sel); };
  bar.append(count, all, del, clear);
  sel.bar = { bar, count, all, del, clear };
  paintSelectBar(sel);
  return bar;
}

function paintSelectBar(sel) {
  for (const [id, cb] of sel.shown) { cb.checked = sel.ids.has(id); cb.disabled = sel.busy; }
  const b = sel.bar;
  if (!b) return;
  const n = sel.ids.size;
  b.count.textContent = n > SELECT_CAP ? `${n} selected — at most ${SELECT_CAP} at once` : `${n} selected`;
  b.all.disabled = sel.busy || !sel.shown.size;
  b.del.disabled = sel.busy || !n || n > SELECT_CAP;
  b.clear.disabled = sel.busy || !n;
  // A disabled button says why (the count beside it says the rest).
  const why = sel.busy ? 'Working — wait for it to finish' : !n ? 'Tick at least one row first' : n > SELECT_CAP ? `At most ${SELECT_CAP} at once` : '';
  for (const x of [b.all, b.del, b.clear]) x.title = x.disabled ? (x === b.all && !sel.busy ? 'Nothing here to select' : why) : '';
  // Not `.empty`: that is the global empty-state rule, and it would restyle the bar.
  b.bar.classList.toggle('is-empty', !n);
}

/** After a repaint or a self-disabling click: Select all, or the count when nothing is left to select. */
function focusBar(sel) {
  const b = sel.bar;
  if (!b || !document.body.contains(b.bar)) return;
  (b.all.disabled ? b.count : b.all).focus();
}

/** Call at the start of a paint, then pruneSelection at its end. */
function resetShown(sel) { sel.shown = new Map(); sel.bar = null; }
function pruneSelection(sel) {
  for (const id of [...sel.ids]) if (!sel.shown.has(id)) sel.ids.delete(id);
  paintSelectBar(sel);
}

/** The editor showing a file a batch just removed closes, as single delete's does; any other draft stays. */
function closeEditorOn(gone) {
  const f = S.file;
  if (!f) return;
  const hit = gone.some((g) => (g.path && (f.path === g.path || f.path.startsWith(g.path + '/')))
    || (g.display && (f.display === g.display || f.display?.startsWith(g.display + '/'))));
  if (!hit) return;
  S.entry = null; S.file = null; S.original = ''; S.draft = '';
  if (S.view === 'entry') goHome();
}

/* ── worktrees view ──────────────────────────────────────────────────── */

/**
 * Read-only on purpose. The verdicts come from the toolkit's own `wclean
 * --json`, and removal stays in the terminal: a done row shows the command
 * to run, never a button. `wclean --remove` re-checks every worktree right
 * before removing it, which a click here could not promise.
 */
async function openWorktrees() {
  if (!confirmDiscard()) return;
  S.view = 'worktrees';
  leaveEditor();
  window.history.replaceState(null, '', '#worktrees');
  renderSidebar(); renderTopbar(); renderTabs(); renderStatus();
  $('filebar').hidden = true;

  const c = $('content');
  c.innerHTML = '<div class="scope"><div class="scope-sub"><span class="spinner"></span> Checking worktrees…</div></div>';
  let data;
  try {
    data = await api('GET', '/api/worktree');
  } catch (e) {
    c.innerHTML = '';
    return notice('error', e.message, null, true);
  }
  if (S.view !== 'worktrees') return;
  c.innerHTML = '';
  const box = el('div', 'scope');
  box.appendChild(pageHeading('Worktrees'));
  // The words this page uses, each with its (i): no fold of definitions.
  const terms = el('div', 'wt-terms');
  [['worktree', 'worktree'], ['trunk', 'trunk'], ['env', 'env'], ['done', 'done']].forEach(([t, w], i) => { if (i) terms.append(' · '); terms.appendChild(glossTip(t, w)); });
  box.appendChild(terms);
  c.appendChild(box);
  // The rules files and Register a project: below the worktrees, and there even with no project registered.
  c.appendChild(worktreeRules());
  if (!data.projects?.length) {
    box.appendChild(el('div', 'scope-sub', 'No registered projects. Register one with Register a project below.'));
    return;
  }
  for (const p of data.projects) {
    const head = el('div', 'wt-proj');
    head.appendChild(el('h3', null, p.key));
    head.appendChild(el('span', 'scope-note', `${p.display}${p.base ? ` · off ${p.base}` : ''}${p.cmd ? ` · ${p.cmd}new / ${p.cmd}ls` : ''}`));
    box.appendChild(head);
    if (p.status !== 'ok') {
      box.appendChild(el('div', 'scope-note wt-unknown', `unknown — ${p.error}`));
      continue;
    }
    for (const n of p.notes) box.appendChild(el('div', 'scope-note', worktreeNoteWords(n)));
    for (const w of p.worktrees) {
      const row = el('div', 'scope-item');
      const done = w.verdict.status === 'done';
      row.appendChild(el('div', `scope-rank wt-${w.trunk ? 'trunk' : w.verdict.status}`,
        w.trunk ? 'TRUNK' : done ? 'DONE' : w.verdict.status === 'unknown' ? '?' : '—'));
      const body = el('div', 'scope-body');
      body.appendChild(el('div', 'scope-path', `${w.name}  [${w.branch || 'detached'}]`));
      const bits = [envWords(w.env)];
      if (w.envrc === 'blocked') bits.push('envrc: blocked');
      if (w.dirty) bits.push(`${w.dirty} uncommitted`);
      if (w.port) bits.push(`port ${w.port}`);
      if (w.offBook) bits.push('off-book');
      body.appendChild(el('div', 'scope-note', bits.join(' · ')));
      if (!w.trunk) body.appendChild(el('div', 'scope-note', done ? `done — ${w.verdict.via}` : w.verdict.reason));
      if (w.removeCmd) {
        const cmd = el('code', 'wt-cmd', w.removeCmd);
        cmd.title = 'Run this in a terminal — it asks once, and re-checks each worktree before removing it';
        body.appendChild(cmd);
      }
      row.appendChild(body);
      box.appendChild(row);
    }
  }
}

function worktreeRules() {
  const rules = el('div', 'scope wt-rules');
  rules.appendChild(el('h3', 'mem-h3', 'Worktree rules'));
  rules.appendChild(el('div', 'scope-sub', 'Where agents may branch, and off what: the defaults template and each project’s .worktrees.conf.'));
  rules.appendChild(entryList(['worktrees'], { create: { kind: 'worktree-project', title: 'Worktrees', label: 'Register a project' } }));
  return rules;
}

/* ── trash view ──────────────────────────────────────────────────────── */
async function openTrash() {
  if (!confirmDiscard()) return;
  S.view = 'trash';
  leaveEditor();
  window.history.replaceState(null, '', '#trash');
  renderSidebar(); renderTopbar(); renderTabs(); renderStatus();
  $('filebar').hidden = true;

  const c = $('content');
  c.innerHTML = '<div class="scope"><div class="scope-sub"><span class="spinner"></span></div></div>';
  const { items } = await api('GET', '/api/trash');
  c.innerHTML = '';
  const box = el('div', 'scope');
  box.appendChild(pageHeading('Trash'));

  if (!items.length) {
    box.appendChild(el('div', 'scope-sub', 'Trash is empty.'));
    c.appendChild(box);
    return;
  }
  for (const it of items) {
    const row = el('div', 'scope-item');
    row.appendChild(el('div', 'trash-kind', it.isDir ? 'folder' : 'file'));
    const body = el('div', 'scope-body');
    body.appendChild(el('div', 'scope-path', it.display));
    body.appendChild(el('div', 'scope-note',
      `${new Date(it.deletedAt).toLocaleString()} · ${it.fileCount} file${it.fileCount === 1 ? '' : 's'}` +
      (it.restorable ? '' : ' · something now exists at that path')));
    row.appendChild(body);
    const btn = el('button', 'btn ghost scope-open', 'Restore');
    btn.disabled = !it.restorable;
    btn.onclick = async () => {
      try {
        const r = await api('POST', '/api/trash/restore', { id: it.id });
        await refreshRegistry();
        notice('ok', `Restored ${r.display}.`);
        openTrash();
      } catch (e) { notice('error', e.message, null, true); }
    };
    row.appendChild(btn);
    box.appendChild(row);
  }
  c.appendChild(box);
}

/* ── Skills view ─────────────────────────────────────────────────────── */

/**
 * Browse every skill on the machine and download a selection.
 *
 * The honesty rules below are load-bearing, not decoration. The usage number is
 * name-level, Claude-Code-only and bounded by retained transcripts, so a row
 * with no observations means UNKNOWN. Rendering that as "0 uses" would invite
 * exactly the deletion the data cannot justify — hence the wording branch in
 * usageLine(), the shared-count note, and the caveat printed in the panel body
 * rather than parked in a title attribute nobody hovers.
 */
const SK = {
  rows: [],
  usage: null,
  selected: new Set(),
  load: 0,
  loading: false,
  selection: 0,
  preview: null,
  previewing: false,
  moving: false,
};
const isSkillsView = () => S.view === 'tools' && TL.section === 'skills';

const SOURCE_LABELS = {
  'global-claude': 'Claude — global',
  'global-codex': 'Codex — global',
};

/**
 * The project folders, from roots.json via /api/roots: the only place the page
 * learns a folder's name. Every edit folder's skills are source 'project'; a
 * read folder's are its own id (lib/skills.js sources()).
 */
const FOLDERS = { data: null };
async function loadFolders() {
  try { FOLDERS.data = await api('GET', '/api/roots'); } catch { /* labels fall back to ids */ }
  return FOLDERS.data;
}
const folderRows = () => FOLDERS.data?.roots || [];
function sourceLabel(source) {
  if (SOURCE_LABELS[source]) return SOURCE_LABELS[source];
  if (source === 'project') {
    const edit = folderRows().filter((r) => r.access === 'edit');
    return edit.length === 1 ? edit[0].label : 'Edit folders';
  }
  const root = folderRows().find((r) => r.access === 'read' && r.id === source);
  return root ? root.label : source;
}
const sourceOrder = () => ['global-claude', 'global-codex', 'project',
  ...folderRows().filter((r) => r.access === 'read').map((r) => r.id)];

/**
 * roots.json changed (B6). The event carries the new list; everything that
 * shows folders reloads its data. The editor itself is handled by the files
 * event that precedes this one (a revoked file stays open, read-only).
 */
async function handleRootsEvent(d) {
  FOLDERS.data = { state: d.state, error: d.error, file: d.file, roots: d.roots, invalid: d.invalid, addHint: d.addHint };
  await refreshRegistry().catch(() => {});
  if (S.view === 'setup') paintSetup();
  else if (S.view === 'home') { HOME.settledAt = 0; renderContent(); }
  else if (S.view === 'context') {
    try { CX.data = await api('GET', '/api/context'); } catch { return; }
    paintContext();
  } else if (isSkillsView()) await reloadSkills().catch(() => {});
}

const fmtSize = (n) => (n >= 1024 * 1024
  ? `${(n / (1024 * 1024)).toFixed(1)} MB`
  : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n} B`);

/* ── Tools view ──────────────────────────────────────────────────────── */
/**
 * What your agents can do, in three sections: Skills, Agents and commands
 * (subagents and slash commands), and MCP servers. Each section has its own
 * hash (#tools/skills …), and the sidebar's Tools reopens the last one.
 */
const TL = { section: 'skills' };
const TOOLS_SECTIONS = [['skills', 'Skills'], ['agents', 'Agents and commands'], ['mcp', 'MCP servers']];
function toolsSectionOf(hash) {
  const m = /^#tools\/(skills|agents|mcp)/.exec(hash || '');
  return m ? m[1] : TL.section;
}

function openTools(section = 'skills') {
  if (section === 'mcp') return openMcp();
  if (section === 'agents') return openAgents();
  return openSkills();
}

/** Enter the Tools view on one section: the shared steps every section's opener takes. */
function enterTools(section) {
  if (!confirmDiscard()) return false;
  S.view = 'tools';
  TL.section = section;
  leaveEditor();
  window.history.replaceState(null, '', `#tools/${section}`);
  renderSidebar(); renderTopbar(); renderTabs(); renderStatus();
  $('filebar').hidden = true;
  return true;
}

/** The page heading and the section tabs, on top of every section. */
function toolsHead() {
  const wrap = el('div', 'tools-head');
  wrap.appendChild(pageHeading('Tools'));
  const bar = el('div', 'mem-tabs tools-tabs');
  bar.setAttribute('role', 'tablist');
  bar.setAttribute('aria-label', 'Tools sections');
  for (const [id, label] of TOOLS_SECTIONS) {
    const b = el('button', 'tab' + (TL.section === id ? ' active' : ''), label);
    b.dataset.section = id;
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-selected', String(TL.section === id));
    b.onclick = () => { if (TL.section !== id) openTools(id); };
    bar.appendChild(b);
  }
  wrap.appendChild(bar);
  return wrap;
}

/** Subagents and slash commands: Claude Code's files in ~/.claude/agents and ~/.claude/commands. */
function openAgents() {
  if (!enterTools('agents')) return;
  paintAgents();
}

function paintAgents() {
  const c = $('content');
  c.innerHTML = '';
  c.appendChild(toolsHead());
  const box = el('div', 'scope');
  box.appendChild(el('h3', 'mem-h3', 'Subagents'));
  box.appendChild(el('div', 'scope-sub', 'Agents Claude Code can hand a task to, each with its own instructions and tools.'));
  box.appendChild(entryList(['agents'], { create: { kind: 'agent', title: 'Subagents', label: 'New subagent' } }));
  box.appendChild(el('h3', 'mem-h3', 'Slash commands'));
  box.appendChild(el('div', 'scope-sub', 'Prompts you run by name, as /name, in Claude Code.'));
  box.appendChild(entryList(['commands'], { create: { kind: 'command', title: 'Slash commands', label: 'New slash command' } }));
  c.appendChild(box);
}

async function openSkills() {
  if (!enterTools('skills')) return;
  const c = $('content');
  c.innerHTML = '<div class="scope"><div class="scope-sub"><span class="spinner"></span></div></div>';
  try { await reloadSkills(true); }
  catch (e) {
    c.innerHTML = '';
    c.appendChild(toolsHead());
    const box = el('div', 'scope');
    box.appendChild(el('div', 'notice error', e.message));
    c.appendChild(box);
  }
}

async function reloadSkills(withFolders = false) {
  const load = ++SK.load;
  const nav = S.navs;
  const current = () => isSkillsView() && SK.load === load && S.navs === nav;
  SK.loading = true;
  SK.preview = null;
  paintSkillTrashPreview();
  syncSkillSelectionUI();
  try {
    const [data] = await Promise.all([api('GET', '/api/skills'), withFolders ? loadFolders() : null]);
    if (!current()) return;
    const live = new Map(data.skills.filter((row) => !row.broken).map((row) => [row.id, row]));
    for (const row of SK.rows) {
      if (!live.has(row.id) || live.get(row.id).trashRevision !== row.trashRevision) SK.selected.delete(row.id);
    }
    SK.rows = data.skills;
    SK.usage = data.usage;
    paintSkills();
  } catch (e) {
    if (current()) throw e;
  } finally {
    if (SK.load === load) {
      SK.loading = false;
      syncSkillSelectionUI();
    }
  }
}

function paintSkills() {
  const c = $('content');
  c.innerHTML = '';
  c.appendChild(toolsHead());
  const box = el('div', 'scope');

  const head = el('div', 'sw-head');
  head.appendChild(el('h3', 'mem-h3', 'Skills'));
  const add = el('button', 'btn primary sk-new', 'New skill');
  add.onclick = () => { location.hash = '#skills/new'; };
  head.appendChild(add);
  box.appendChild(head);
  // One muted line is all a user needs about the counts; each row still says "unknown, not unused" beside its own.
  box.appendChild(el('div', 'scope-note sk-note', 'Counts come from Claude Code only.'));
  // An error reading usage is not fine print: it stays in view.
  if (SK.usage?.available === false) {
    box.appendChild(el('div', 'notice warn sk-usage-error', `Usage could not be read (${SK.usage.reason || 'unknown error'}), so no row below carries a count.`));
  }
  const all = el('button', 'btn ghost sk-all', 'Select all');
  all.id = 'sk-select-all';
  all.setAttribute('aria-label', 'Select all skills');
  all.onclick = () => changeSkillSelection(() => {
    for (const row of SK.rows) if (!row.broken) SK.selected.add(row.id);
  });
  box.appendChild(all);
  box.appendChild(selectionBar());
  const preview = el('div', 'sk-trash-preview');
  preview.id = 'sk-trash-preview';
  preview.hidden = true;
  box.appendChild(preview);

  const groups = new Map();
  for (const r of SK.rows) {
    if (!groups.has(r.source)) groups.set(r.source, []);
    groups.get(r.source).push(r);
  }
  const known = sourceOrder();
  const order = [...known.filter((s) => groups.has(s)),
    ...[...groups.keys()].filter((s) => !known.includes(s))];

  for (const source of order) {
    const rows = groups.get(source).slice().sort((a, b) =>
      a.displayName.localeCompare(b.displayName));
    box.appendChild(skillGroup(source, rows));
  }
  // Skills no CLI loads from a skills folder: they open for editing, and are not part of a download.
  for (const [id, title, sub] of [['plugin-skills', 'Plugin skills', 'From enabled plugins — edits are lost when the plugin updates.'],
    ['retired', 'Retired skills', 'In ~/.claude/skills_retired — no CLI loads them.']]) {
    if (!S.registry?.groups.some((g) => g.id === id && g.entries.length)) continue;
    const wrap = el('div', 'sk-group');
    const h = el('div', 'sk-group-head');
    h.appendChild(el('div', 'sk-group-name', title));
    wrap.appendChild(h);
    wrap.appendChild(el('div', 'scope-sub', sub));
    wrap.appendChild(entryList([id]));
    box.appendChild(wrap);
  }

  c.appendChild(box);
  syncSkillSelectionUI();
  paintSkillTrashPreview();
}

function selectionBar() {
  const bar = el('div', 'sk-bar');
  bar.id = 'sk-bar';
  bar.hidden = true;

  const summary = el('div', 'sk-bar-summary');
  summary.id = 'sk-summary';
  bar.appendChild(summary);

  const clear = el('button', 'btn ghost sk-bar-clear', 'Clear');
  clear.id = 'sk-clear';
  clear.onclick = () => changeSkillSelection(() => SK.selected.clear());
  bar.appendChild(clear);

  const dl = el('button', 'btn primary', 'Download');
  dl.id = 'sk-download';
  dl.onclick = downloadSelectedSkills;
  bar.appendChild(dl);
  const trash = el('button', 'btn danger', 'Move to Trash…');
  trash.id = 'sk-trash';
  trash.onclick = previewSelectedSkillTrash;
  bar.appendChild(trash);
  return bar;
}

/** Which registry skill group holds a /api/skills source's skills. */
const SKILL_GROUP_OF = { 'global-claude': 'claude-skills', 'global-codex': 'codex-skills' };
/**
 * The registry entry for a /api/skills row. The route sends no path, so the
 * match is by source and folder name — a global skill's name is its folder's
 * (lib/skills.js) — under the row's own source, then under its identical copies'.
 */
function skillEntryOf(r) {
  for (const src of [r.source, ...(r.aliasSources || [])]) {
    const g = S.registry?.groups.find((x) => x.id === SKILL_GROUP_OF[src]);
    const e = g?.entries.find((x) => x.dir?.split('/').pop() === r.name);
    if (e) return e;
  }
  return null;
}

function skillGroup(source, rows) {
  const wrap = el('div', 'sk-group');
  const head = el('div', 'sk-group-head');
  head.appendChild(el('div', 'sk-group-name', sourceLabel(source)));

  const selectable = rows.filter((r) => !r.broken);
  head.appendChild(el('div', 'sk-group-count',
    `${rows.length} skill${rows.length === 1 ? '' : 's'}`));

  const all = el('button', 'btn ghost sk-group-act', 'Select all');
  all.disabled = !selectable.length;
  all.onclick = () => changeSkillSelection(() => selectable.forEach((r) => SK.selected.add(r.id)));
  head.appendChild(all);

  const none = el('button', 'btn ghost sk-group-act', 'None');
  none.disabled = !selectable.length;
  none.onclick = () => changeSkillSelection(() => selectable.forEach((r) => SK.selected.delete(r.id)));
  head.appendChild(none);

  wrap.appendChild(head);
  for (const r of rows) {
    const line = el('div', 'sk-line');
    line.appendChild(skillRow(r));
    // The registry lists the skills the editor can open; a project or read-only folder's skill has no Open.
    const entry = skillEntryOf(r);
    if (entry) {
      const open = el('button', 'btn ghost sk-open', 'Open');
      const file = entry.primary || entry.files[0]?.path;
      open.dataset.path = file;
      open.setAttribute('aria-label', `Open ${r.displayName}`);
      open.onclick = () => openEntry(entry, file);
      line.appendChild(open);
    }
    wrap.appendChild(line);
  }
  return wrap;
}

function skillRow(r) {
  const row = el('label', 'sk-row' + (r.broken ? ' broken' : ''));
  row.dataset.id = r.id;

  const cb = el('input', 'sk-check');
  cb.type = 'checkbox';
  cb.checked = SK.selected.has(r.id);
  // A broken row has no readable bundle, so it is not a thing that can be
  // exported — disabled rather than hidden, with the reason attached, because
  // "where did find-skills go" is a worse question than a greyed-out row.
  cb.disabled = !!r.broken;
  cb.onchange = () => changeSkillSelection(() => {
    if (cb.checked) SK.selected.add(r.id); else SK.selected.delete(r.id);
  });
  row.appendChild(cb);

  const body = el('div', 'sk-body');
  const head = el('div', 'sk-head');
  head.appendChild(el('span', 'sk-name', r.displayName));
  // No source chip: every row sits under its source's heading already.
  body.appendChild(head);

  const fileCount = r.files.length;
  body.appendChild(el('div', 'sk-meta',
    `${fileCount} file${fileCount === 1 ? '' : 's'} · ${fmtSize(r.totalBytes)}`));

  if (r.description) body.appendChild(el('div', 'sk-desc', r.description));

  if (r.broken) {
    body.appendChild(el('div', 'sk-broken',
      `Unavailable — ${r.reason || 'this skill could not be read'}`));
  }

  // Collapsed copies: say how many other places hold the identical bundle
  // rather than printing the same skill four times.
  if (r.aliasCount) {
    const where = r.aliasSources.map(sourceLabel).join(', ');
    body.appendChild(el('div', 'sk-note',
      `also in ${r.aliasCount} other place${r.aliasCount === 1 ? '' : 's'}`
      + (where ? ` (${where})` : '') + ' — identical, downloaded once'));
  }

  const usage = usageLine(r);
  if (usage) body.appendChild(usage);

  row.appendChild(body);
  return row;
}

/**
 * The usage line for one row.
 *
 * Two branches, and the distinction between them is the whole point: an
 * observed row gets a number, an unobserved row gets "no recorded use" and an
 * explicit statement that this is not evidence of disuse. Never "0 uses".
 */
function usageLine(r) {
  const u = r.usage;
  if (!u) return null;
  const line = el('div', 'sk-usage');

  if (u.observed) {
    const when = u.lastUsedAt ? new Date(u.lastUsedAt).toLocaleDateString() : 'unknown date';
    line.appendChild(el('span', 'sk-usage-count',
      `${u.count} use${u.count === 1 ? '' : 's'}`));
    line.appendChild(el('span', 'sk-usage-when', `last seen ${when}`));
  } else {
    line.appendChild(el('span', 'sk-usage-none', 'no recorded use'));
  }

  // A shared name means the count covers every copy of it, so it cannot speak
  // for this row alone. Stated on the row, not only in the panel caveat.
  if (u.nameShared) {
    line.appendChild(el('span', 'sk-usage-shared',
      `count is shared across ${u.nameSharedWith} skills named "${r.name}"`));
  }
  return line;
}

function changeSkillSelection(change) {
  change();
  SK.selection++;
  SK.preview = null;
  syncSkillSelectionUI();
  paintSkillTrashPreview();
}

const selectedSkillRows = () => SK.rows.filter((row) => !row.broken && SK.selected.has(row.id));

/** Repaint the selection controls without rebuilding the list. */
function syncSkillSelectionUI() {
  const chosen = selectedSkillRows();
  const ids = new Set(chosen.map((r) => r.id));
  for (const cb of document.querySelectorAll('.sk-row .sk-check')) {
    cb.checked = ids.has(cb.parentElement.dataset.id);
  }
  const bytes = chosen.reduce((n, r) => n + r.totalBytes, 0);
  const bar = $('sk-bar');
  if (bar) bar.hidden = !chosen.length;
  const all = $('sk-select-all');
  if (all) all.disabled = !SK.rows.some((r) => !r.broken && !ids.has(r.id));

  const summary = $('sk-summary');
  if (summary) {
    summary.textContent = chosen.length
      ? `${chosen.length} selected · ${fmtSize(bytes)} · downloads as `
        + (chosen.length === 1 ? `${chosen[0].displayName}.md` : 'a .zip')
      : 'Nothing selected';
  }
  const dl = $('sk-download');
  if (dl) { dl.disabled = chosen.length === 0; dl.title = dl.disabled ? 'Select a skill to download first' : ''; }
  const clear = $('sk-clear');
  if (clear) { clear.disabled = chosen.length === 0; clear.title = clear.disabled ? 'Nothing selected to clear' : ''; }
  const trash = $('sk-trash');
  if (trash) {
    trash.disabled = !chosen.length || SK.loading || SK.previewing || SK.moving || !!SK.preview;
    trash.title = !chosen.length ? 'Select a skill to move to Trash' : '';
  }
}

async function previewSelectedSkillTrash() {
  const rows = selectedSkillRows();
  if (!rows.length || SK.loading || SK.previewing || SK.moving || SK.preview) return;
  const nav = S.navs, load = SK.load, selection = SK.selection;
  const current = () => isSkillsView() && S.navs === nav && SK.load === load && SK.selection === selection;
  const skills = rows.map(({ id, trashRevision: revision }) => ({ id, revision }));
  SK.previewing = true;
  syncSkillSelectionUI();
  try {
    const plan = await api('POST', '/api/skills/trash/preview', { skills });
    if (current()) {
      SK.preview = { ...plan, skills, current };
      paintSkillTrashPreview(true);
    }
  } catch (e) {
    if (current()) {
      if (e.status === 409) await reloadSkills().catch(() => {});
      if (isSkillsView() && S.navs === nav) notice('error', e.message, null, true);
    }
  } finally {
    SK.previewing = false;
    syncSkillSelectionUI();
  }
}

function paintSkillTrashPreview(focus = false) {
  const box = $('sk-trash-preview');
  if (!box) return;
  const preview = SK.preview;
  box.innerHTML = '';
  box.hidden = !preview?.current();
  if (box.hidden) return;
  const { moves, skipped } = preview;
  box.appendChild(el('h3', 'mem-h3', moves.length ? `Move ${plural(moves.length, 'skill folder')} to Trash?` : 'No skill folders can be moved'));
  const details = el('div', 'sk-trash-locations');
  for (const [title, locations] of [['Will move to Trash', moves], ['Will stay in place', skipped]]) {
    if (!locations.length) continue;
    details.appendChild(el('h4', '', title));
    const list = el('ul');
    for (const { name, display, reason } of locations) {
      list.appendChild(el('li', '', `${name} · ${display}${reason ? ` — ${reason}` : ''}`));
    }
    details.appendChild(list);
  }
  box.appendChild(details);
  const actions = el('div', 'sk-trash-actions');
  const cancel = el('button', 'btn ghost', moves.length ? 'Cancel' : 'Close');
  cancel.onclick = () => {
    SK.preview = null;
    paintSkillTrashPreview();
    syncSkillSelectionUI();
    $('sk-trash')?.focus();
  };
  actions.appendChild(cancel);
  if (moves.length) {
    const move = el('button', 'btn danger sk-trash-confirm', 'Move to Trash');
    move.onclick = () => moveSelectedSkills(preview);
    actions.appendChild(move);
  }
  box.appendChild(actions);
  if (focus) cancel.focus();
}

async function moveSelectedSkills(preview) {
  if (SK.moving || SK.preview !== preview || !preview.current()) return;
  SK.moving = true;
  SK.preview = null;
  paintSkillTrashPreview();
  syncSkillSelectionUI();
  const extra = [];
  let result, failure;
  try {
    result = await api('POST', '/api/skills/trash', { skills: preview.skills, receipt: preview.receipt });
    for (const { id } of preview.skills) SK.selected.delete(id);
    closeEditorOn(result.results.filter((x) => x.status === 'trashed' || x.status === 'moved-but-unfinished'));
  } catch (e) {
    failure = e;
  } finally {
    await refreshRegistry().catch((e) => extra.push(`The file list could not be refreshed (${e.message}).`));
    if (isSkillsView()) await reloadSkills().catch((e) => extra.push(`Skills could not be refreshed (${e.message}).`));
    SK.moving = false;
    syncSkillSelectionUI();
  }
  if (result) batchNotice(result, extra, 'skill folder');
  else if (failure) notice('error', failure.message, extra, true);
}

/**
 * Start the download.
 *
 * NOT through api(): that helper calls res.json() on every response and would
 * turn an archive into a parse error. A browser only saves a response straight
 * to disk from a navigation, so this is an anchor click — which is also why the
 * export endpoint tolerates a request with no Origin header. The filename comes
 * from the server's content-disposition; `download` is only the save hint.
 */
function downloadSelectedSkills() {
  const live = new Set(selectedSkillRows().map((r) => r.id));
  const ids = [...SK.selected].filter((id) => live.has(id));
  if (!ids.length) return;
  const a = el('a');
  a.href = `/api/skills/export?ids=${ids.map(encodeURIComponent).join(',')}`;
  a.download = '';
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  notice('ok', ids.length === 1
    ? 'Downloading one skill as a .md file.'
    : `Downloading ${ids.length} skills as a .zip.`);
}

/* ── Memory view ─────────────────────────────────────────────────────── */

/**
 * Claude auto-memory, grouped by repository, with the rot around it.
 *
 * Wording is load-bearing here the same way it is in the Skills view: the only
 * activity signal is a successful write found in retained transcripts, so a
 * fact with none shows "last written: unknown" — never a word that implies
 * nobody reads it. Every cleanup is previewed as a diff or a list and applied
 * only on Accept, and every applied one can be restored from Operations.
 *
 * The client holds ids, never paths: `openPath` is only ever handed to the
 * existing editor, and every memory action names an id.
 */
const MV = {
  data: null,
  ops: [],
  tab: 'review',
  age: 0,                  // days; 0 = any age
  picked: {},              // finding kind -> Set of ids
  preview: null,           // { opId, summary, diffs, items }
  compare: null,           // { orphan, rows }
  diff: null,              // { key, before, after, labels }
  restoreRefusal: null,    // { opId, reason, diffs }
  sel: newSelection(),     // fact row ids, for Delete selected (trash-fact)
  shownAll: new Set(),     // Projects cards showing every file (the rest show the first few)
  outdated: null,          // why the last re-read failed, while the old rows stay shown
  gen: 0,                  // bumped by every load: an answer from an older one is dropped
  accepting: false,        // an Accept is in flight
};

const DAY_MS = 24 * 60 * 60 * 1000;
const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString() : null);
const daysAgo = (iso) => (iso ? Math.floor((Date.now() - Date.parse(iso)) / DAY_MS) : null);
const picked = (kind) => (MV.picked[kind] ||= new Set());

/** Each state's count as words, singular or plural: "1 git repository", "5 project folders not found". */
const SLUG_STATE_LABELS = {
  resolved: ['git repository', 'git repositories'],
  'non-git': ['folder, not a repository', 'folders, not repositories'],
  ambiguous: ['ambiguous — more than one folder fits', 'ambiguous — more than one folder fits'],
  inaccessible: ['inaccessible — could not look', 'inaccessible — could not look'],
  missing: ['project folder not found', 'project folders not found'],
  'temp-probe': ['temporary session folder', 'temporary session folders'],
};

async function openMemory() {
  if (!confirmDiscard()) return;
  if (S.view !== 'memory') MV.sel = newSelection();
  S.view = 'memory';
  leaveEditor();
  // Nothing stays open behind this view, or a cleanup that trashes the file
  // last opened would make the live-change handler leave the view.
  S.file = null; S.original = ''; S.draft = '';
  window.history.replaceState(null, '', '#memory');
  renderSidebar(); renderTopbar(); renderTabs(); renderStatus();
  $('filebar').hidden = true;

  const c = $('content');
  c.innerHTML = '<div class="scope"><div class="scope-sub"><span class="spinner"></span> Reading memory and transcripts…</div></div>';
  const gen = ++MV.gen;
  try {
    const got = await Promise.all([api('GET', '/api/memory'), api('GET', '/api/memory/ops')]);
    if (gen !== MV.gen) return;
    takeMemory(...got);
  } catch (e) {
    if (gen !== MV.gen) return;
    c.innerHTML = '';
    const box = el('div', 'scope');
    box.appendChild(pageHeading('Memory'));
    box.appendChild(el('div', 'notice error', e.message));
    c.appendChild(box);
    return;
  }
  paintMemory();
}

function takeMemory(data, ops) {
  MV.data = data;
  MV.ops = ops.ops;
  MV.outdated = null;
  // A finding id survives a reload only while its finding does.
  const live = new Set([
    ...data.findings.emptySlugs, ...data.findings.dangling, ...data.findings.unindexed,
  ].map((f) => f.id));
  for (const set of Object.values(MV.picked)) for (const id of [...set]) if (!live.has(id)) set.delete(id);
}

/**
 * Re-read the view after a change, staying on it: a failed read keeps the
 * rows already shown, marked as from before the change, rather than
 * replacing the view with an error.
 */
async function reloadMemory() {
  // Left meanwhile: the next openMemory reads it fresh.
  if (S.view !== 'memory') return;
  const gen = ++MV.gen;
  try {
    const got = await Promise.all([api('GET', '/api/memory'), api('GET', '/api/memory/ops')]);
    if (gen !== MV.gen) return;
    takeMemory(...got);
  } catch (e) {
    if (gen !== MV.gen) return;
    MV.outdated = e.message;
  }
  paintMemory();
}

/** Where focus goes once Accept's repaint has removed the button that had it. */
function focusMemory() {
  if (S.view !== 'memory') return;
  if (MV.sel.bar) focusBar(MV.sel);
  else $('content').querySelector('.mem-tabs .tab.active')?.focus();
}

function paintMemory() {
  if (S.view !== 'memory' || !MV.data) return;
  const d = MV.data;
  const c = $('content');
  const scroll = c.scrollTop;
  c.innerHTML = '';
  const box = el('div', 'scope mem');

  box.appendChild(pageHeading('Memory'));
  const memCount = `${plural(d.rows.length, 'memory file')} in ${plural(d.groups.length, 'project')}, grouped by repository.`;

  if (MV.outdated) {
    box.appendChild(el('div', 'notice warn', `Showing Memory as it was before the last change — reading it again failed (${MV.outdated}). Reopen Memory to try again.`));
  }

  // One muted line: the count, and what "last written: unknown" means on the rows below.
  box.appendChild(el('div', 'scope-note mem-count', `${memCount} “Last written: unknown” means no transcript record is left.`));

  const f = d.findings;
  const queue = d.rows.filter((r) => r.inQueue);
  const cleanups = f.emptySlugs.length + f.dangling.length + f.unindexed.length + f.oversized.length;
  const tabs = [
    ['review', `Review (${queue.length})`],
    ['cleanups', `Cleanups (${cleanups})`],
    ['orphans', `Unlinked & duplicates (${f.orphans.length + f.duplicates.length})`],
    ['projects', `Projects (${d.groups.length})`],
    ['ops', `Recent cleanups (${MV.ops.length})`],
  ];
  const bar = el('div', 'mem-tabs');
  for (const [id, label] of tabs) {
    const b = el('button', 'tab' + (MV.tab === id ? ' active' : ''), label);
    b.onclick = () => { MV.tab = id; MV.compare = null; MV.diff = null; MV.sel.ids.clear(); paintMemory(); };
    bar.appendChild(b);
  }
  box.appendChild(bar);

  resetShown(MV.sel);
  if (['review', 'orphans', 'projects'].includes(MV.tab)) box.appendChild(selectBar(MV.sel, trashSelectedFacts));
  if (MV.preview) box.appendChild(previewPanel());

  if (MV.tab === 'review') box.appendChild(reviewTab());
  else if (MV.tab === 'cleanups') box.appendChild(cleanupsTab());
  else if (MV.tab === 'orphans') box.appendChild(orphansTab());
  else if (MV.tab === 'projects') box.appendChild(projectsTab());
  else if (MV.tab === 'ops') box.appendChild(opsTab());

  pruneSelection(MV.sel);
  c.appendChild(box);
  c.scrollTop = scroll;
}

/**
 * Delete selected, in Memory: the trash-fact operation over every id,
 * previewed like any other. The selection stays frozen from here until the
 * preview is cancelled or its Accept has settled.
 */
async function trashSelectedFacts(ids) {
  MV.sel.busy = true;
  paintSelectBar(MV.sel);
  await startPreview('trash-fact', ids);
  if (!MV.preview) { MV.sel.busy = false; paintSelectBar(MV.sel); }
}

/**
 * A Claude Code project folder name ("-Users-me-Documents-Projects-my-app") as a person reads it: the part
 * after the last Projects/Documents/home folder ("my-app"). The full name stays in the element's title.
 */
function readableSlug(name) {
  const s = String(name || '');
  if (s.includes('/')) return s;
  const parts = s.split('-').filter(Boolean);
  const at = Math.max(parts.lastIndexOf('Projects'), parts.lastIndexOf('Documents'), parts.lastIndexOf('home'));
  if (at >= 0 && at < parts.length - 1) return parts.slice(at + 1).join('-');
  return s.startsWith('-') ? parts.slice(-2).join('-') : s;
}
const groupLabel = (id) => readableSlug(MV.data.groups.find((g) => g.id === id)?.label ?? '(project)');
const rowById = (id) => MV.data.rows.find((r) => r.id === id);

/** "modified …" and "last written …" — the two dates, each with where it came from. */
function factDates(r) {
  const line = el('div', 'mem-dates');
  const mod = el('span', null, `modified ${fmtDate(r.modified)}`
    + (r.modifiedSource === 'mtime' ? ' (file time)' : ''));
  line.appendChild(mod);
  if (r.modifiedFlag) {
    line.appendChild(el('span', 'mem-flag',
      r.modifiedFlag === 'future' ? 'the date in the file is in the future' : 'the date in the file can’t be read'));
  }
  if (r.lastWrite) {
    line.appendChild(el('span', 'mem-written',
      `last written ${fmtDate(r.lastWrite)}${r.writeCount > 1 ? ` · ${r.writeCount} recorded writes` : ''}`));
  } else {
    line.appendChild(el('span', 'mem-unknown', 'last written: unknown'));
  }
  return line;
}

function openInEditor(p, display) {
  const entry = entryForFile(p) || {
    id: `adhoc:${p}`, label: display.split('/').pop(), kindLabel: 'instructions', harness: 'claude',
    dir: p.slice(0, p.lastIndexOf('/')), display, files: [{ name: display.split('/').pop(), path: p, display }],
    primary: p, deletable: false, undeletableReason: 'Trash memory from the Memory view, where it is restorable with its index link.',
  };
  openEntry(entry, p);
}

function reviewTab() {
  const wrap = el('div');
  const d = MV.data;
  const head = el('div', 'mem-row-head');
  head.appendChild(el('div', 'scope-sub', `Oldest first. Keep hides a fact for ${d.keepDays} days, or until it changes.`));
  const sel = el('select', 'scope-select');
  for (const [v, label] of [[0, 'Any age'], [30, 'Older than 30 days'], [90, 'Older than 90 days'], [180, 'Older than 180 days'], [365, 'Older than a year']]) {
    const opt = el('option', null, label);
    opt.value = String(v);
    if (MV.age === v) opt.selected = true;
    sel.appendChild(opt);
  }
  sel.onchange = () => { MV.age = Number(sel.value); paintMemory(); };
  sel.disabled = MV.sel.busy;
  head.appendChild(sel);
  wrap.appendChild(head);

  const kept = d.rows.filter((r) => !r.archived && !r.inQueue).length;
  const rows = d.rows.filter((r) => r.inQueue && (!MV.age || daysAgo(r.activity) >= MV.age))
    .sort((a, b) => (a.activity < b.activity ? -1 : a.activity > b.activity ? 1 : 0));
  if (kept) wrap.appendChild(el('div', 'mem-note', `${kept} kept fact${kept === 1 ? '' : 's'} hidden.`));
  if (!rows.length) { wrap.appendChild(el('div', 'scope-sub', 'Nothing to review at this age.')); return wrap; }
  for (const r of rows) wrap.appendChild(factRow(r, { review: true }));
  return wrap;
}

function factRow(r, { review = false, trash = true } = {}) {
  const row = el('div', 'mem-fact');
  row.dataset.id = r.id;
  row.appendChild(selectBox(MV.sel, r.id, r.display));
  const body = el('div', 'sk-body');
  const top = el('div', 'sk-head');
  top.appendChild(el('span', 'sk-name', r.name));
  if (r.type) top.appendChild(el('span', 'sk-source', r.type));
  top.appendChild(el('span', 'mem-where', `${groupLabel(r.group)} · ${r.rel}`));
  if (r.archived) top.appendChild(el('span', 'mem-badge', 'archived'));
  if (r.kept?.contentChanged) top.appendChild(el('span', 'mem-badge warn', 'changed since kept'));
  body.appendChild(top);
  if (r.description) body.appendChild(el('div', 'sk-desc', r.description));
  body.appendChild(factDates(r));
  row.appendChild(body);

  const acts = el('div', 'mem-acts');
  const open = el('button', 'btn ghost', 'Open');
  open.dataset.path = r.openPath;
  open.onclick = () => openInEditor(r.openPath, r.display);
  acts.appendChild(open);
  if (review) {
    const keep = el('button', 'btn', 'Keep');
    keep.onclick = async () => {
      try {
        const k = await api('POST', '/api/memory/keep', { id: r.id });
        notice('ok', `Kept ${r.name} until ${fmtDate(k.until)} (sooner if it changes).`);
        await openMemory();
      } catch (e) { notice('error', e.message, null, true); }
    };
    acts.appendChild(keep);
  }
  if (trash) {
    const t = el('button', 'btn danger', 'Trash…');
    t.onclick = () => startPreview('trash-fact', [r.id]);
    acts.appendChild(t);
  }
  row.appendChild(acts);
  return row;
}

/* Cleanups: each finding kind is a checklist that previews as one operation. */
function findingList(kind, title, sub, items, render, action, actLabel) {
  const wrap = el('div', 'sk-group');
  const head = el('div', 'sk-group-head');
  head.appendChild(el('div', 'sk-group-name', title));
  head.appendChild(el('div', 'sk-group-count', `${items.length}`));
  const set = picked(kind);
  const all = el('button', 'btn ghost sk-group-act', 'Select all');
  all.disabled = !items.length;
  all.onclick = () => { items.forEach((x) => set.add(x.id)); paintMemory(); };
  head.appendChild(all);
  const none = el('button', 'btn ghost sk-group-act', 'None');
  none.disabled = !items.length;
  none.onclick = () => { set.clear(); paintMemory(); };
  head.appendChild(none);
  const go = el('button', 'btn primary sk-group-act', actLabel);
  go.disabled = ![...set].length;
  go.onclick = () => startPreview(action, [...set]);
  head.appendChild(go);
  wrap.appendChild(head);
  if (sub) wrap.appendChild(el('div', 'mem-note', sub));
  if (!items.length) wrap.appendChild(el('div', 'mem-note', 'None found.'));
  for (const x of items) {
    const row = el('label', 'sk-row');
    const cb = el('input', 'sk-check');
    cb.type = 'checkbox';
    cb.checked = set.has(x.id);
    cb.onchange = () => { if (cb.checked) set.add(x.id); else set.delete(x.id); paintMemory(); };
    row.appendChild(cb);
    row.appendChild(render(x));
    wrap.appendChild(row);
  }
  return wrap;
}

function cleanupsTab() {
  const f = MV.data.findings;
  const wrap = el('div');
  wrap.appendChild(findingList('empty', 'Empty project folders',
    'Only folders holding nothing but an empty memory/ are listed — never one with a transcript in it. Each moves to the ACS trash.',
    f.emptySlugs, (x) => {
      const b = el('div', 'sk-body');
      // The real folder when it was found; else the slug's readable tail. The encoded name stays in the tooltip.
      const name = el('div', 'scope-path', x.where || readableSlug(x.slug));
      name.title = x.slug;
      b.appendChild(name);
      b.appendChild(el('div', 'mem-note', x.probe ? 'temporary session folder' : (SLUG_STATE_LABELS[x.state]?.[0] || x.state)));
      return b;
    }, 'trash-empty-slugs', 'Preview trash'));

  wrap.appendChild(findingList('dangling', 'Index links to missing files',
    'Only the broken link is removed; the rest of the line stays. If the file was archived, the link points there instead.',
    f.dangling, (x) => {
      const b = el('div', 'sk-body');
      const h = el('div', 'sk-head');
      // Just the broken link: its text and the file it points at, not the whole index line.
      h.appendChild(el('span', 'sk-name', `“${x.label || x.target}” → ${x.target} (missing)`));
      h.appendChild(el('span', 'mem-where', `${groupLabel(x.group)} · MEMORY.md line ${x.line}`));
      h.appendChild(el('span', 'mem-badge', x.offer === 'archive' ? 'point at the archived file' : 'remove link'));
      b.appendChild(h);
      return b;
    }, 'fix-links', 'Preview repair'));

  wrap.appendChild(findingList('unindexed', 'Files missing from their index',
    'Each gets one index entry built from its own name and description. A folder with no MEMORY.md gets one created. Archived files are never offered.',
    f.unindexed, (x) => {
      const b = el('div', 'sk-body');
      const r = rowById(x.row);
      const h = el('div', 'sk-head');
      h.appendChild(el('span', 'sk-name', r?.name || x.rel));
      h.appendChild(el('span', 'mem-where', `${groupLabel(x.group)} · ${x.rel}`));
      if (x.createsIndex) h.appendChild(el('span', 'mem-badge', 'creates MEMORY.md'));
      b.appendChild(h);
      return b;
    }, 'add-to-index', 'Preview entries'));

  if (f.oversized.length) {
    const warn = el('div', 'notice warn');
    warn.appendChild(el('div', null, `Index files over ${f.oversized[0].threshold} lines — Claude Code may cut the rest off:`));
    const ul = el('ul');
    for (const o of f.oversized) ul.appendChild(el('li', null, `${groupLabel(o.group)}: ${o.lines} lines`));
    warn.appendChild(ul);
    wrap.appendChild(warn);
  }
  return wrap;
}

function orphansTab() {
  const f = MV.data.findings;
  const wrap = el('div');
  wrap.appendChild(el('div', 'scope-sub',
    'Memory whose project folder could not be found, each with how sure that is. Review only: moving memory '
    + 'between folders is not offered yet. The one action is trashing a single file, with its index link.'));
  if (!f.orphans.length) wrap.appendChild(el('div', 'mem-note', 'No unlinked memory.'));
  for (const o of f.orphans) {
    const card = el('div', 'mem-card');
    const h = el('div', 'sk-head');
    h.appendChild(el('span', 'sk-name', groupLabel(o.group)));
    h.appendChild(el('span', `mem-badge state-${o.state}`, SLUG_STATE_LABELS[o.state]?.[0] || o.state));
    card.appendChild(h);
    card.appendChild(el('div', 'scope-path', o.slug));
    if (o.nearest) card.appendChild(el('div', 'mem-note', `Deepest folder that still exists on that path: ${o.nearest}`));
    if (o.candidates.length) card.appendChild(el('div', 'mem-note', `Could be: ${o.candidates.join(' · ')}`));
    const acts = el('div', 'mem-acts');
    for (const cp of o.counterparts) {
      const b = el('button', 'btn', `Compare with ${groupLabel(cp)}`);
      b.onclick = () => { MV.compare = { orphan: o.group, other: cp }; MV.diff = null; paintMemory(); };
      acts.appendChild(b);
    }
    const solo = el('button', 'btn ghost', 'Show files');
    solo.onclick = () => { MV.compare = { orphan: o.group, other: null }; MV.diff = null; paintMemory(); };
    acts.appendChild(solo);
    card.appendChild(acts);
    if (MV.compare?.orphan === o.group) card.appendChild(sideBySide(MV.compare.orphan, MV.compare.other));
    wrap.appendChild(card);
  }

  const dh = el('h3', 'mem-h3', `Same name in more than one project (${f.duplicates.length})`);
  wrap.appendChild(dh);
  if (!f.duplicates.length) wrap.appendChild(el('div', 'mem-note', 'None.'));
  for (const dup of f.duplicates) {
    const card = el('div', 'mem-card');
    card.appendChild(el('div', 'sk-name', dup.name));
    const rows = dup.rows.map(rowById).filter(Boolean);
    for (const r of rows) card.appendChild(factRow(r));
    if (rows.length >= 2) {
      const key = `dup:${dup.name}`;
      const b = el('button', 'btn ghost', 'Compare the first two');
      b.onclick = () => showMemoryDiff(key, rows[0], rows[1]);
      card.appendChild(b);
      if (MV.diff?.key === key) card.appendChild(diffBlock());
    }
    wrap.appendChild(card);
  }
  return wrap;
}

/** The orphan's files beside its counterpart's, matched by relative path. */
function sideBySide(orphanGroup, otherGroup) {
  const rows = MV.data.rows;
  const mine = rows.filter((r) => r.group === orphanGroup);
  const theirs = otherGroup ? rows.filter((r) => r.group === otherGroup) : [];
  const rels = [...new Set([...mine, ...theirs].map((r) => r.rel))].sort();
  const t = el('table', 'mem-table');
  const hr = el('tr');
  for (const h of ['File', groupLabel(orphanGroup) + ' (unlinked)', otherGroup ? groupLabel(otherGroup) : '', '']) hr.appendChild(el('th', null, h));
  t.appendChild(hr);
  for (const rel of rels) {
    const a = mine.find((r) => r.rel === rel);
    const b = theirs.find((r) => r.rel === rel);
    const tr = el('tr');
    tr.appendChild(el('td', 'scope-path', rel));
    tr.appendChild(el('td', null, a ? `${fmtDate(a.modified)} · ${a.size} B` : '—'));
    tr.appendChild(el('td', null, otherGroup ? (b ? `${fmtDate(b.modified)} · ${b.size} B` : '—') : ''));
    const acts = el('td', 'mem-acts');
    if (a && b) {
      const d = el('button', 'btn ghost', 'Compare');
      d.onclick = () => showMemoryDiff(`side:${rel}`, a, b);
      acts.appendChild(d);
    }
    if (a) {
      const x = el('button', 'btn danger', 'Trash…');
      x.onclick = () => startPreview('trash-fact', [a.id]);
      acts.appendChild(x);
    }
    tr.appendChild(acts);
    t.appendChild(tr);
  }
  const wrap = el('div', 'mem-compare');
  wrap.appendChild(scrollBox(t, 'Files side by side'));
  if (MV.diff?.key?.startsWith('side:')) wrap.appendChild(diffBlock());
  return wrap;
}

async function showMemoryDiff(key, a, b) {
  try {
    const [fa, fb] = await Promise.all([
      api('GET', `/api/memory/file?id=${encodeURIComponent(a.id)}`),
      api('GET', `/api/memory/file?id=${encodeURIComponent(b.id)}`),
    ]);
    MV.diff = { key, before: fa.content, after: fb.content, labels: [fa.display, fb.display] };
    paintMemory();
    document.querySelector('.mem-diff')?.scrollIntoView({ block: 'start' });
  } catch (e) { notice('error', e.message, null, true); }
}

function diffBlock() {
  const w = el('div', 'mem-diff');
  w.appendChild(diffView(MV.diff.before, MV.diff.after, MV.diff.labels[0], MV.diff.labels[1]));
  return w;
}

/** A project card shows its first few files; "Show all N files" lists the rest in place (no folds). */
const MEM_CARD_CAP = 3;
function projectsTab() {
  const wrap = el('div');
  for (const g of MV.data.groups) {
    const card = el('div', 'mem-card');
    card.dataset.group = g.id;
    const head = el('div', 'sk-head mem-card-head');
    const name = el('span', 'sk-name', readableSlug(g.label));
    if (name.textContent !== g.label) name.title = g.label;
    head.appendChild(name);
    head.appendChild(el('span', `mem-badge state-${g.state}`, SLUG_STATE_LABELS[g.state]?.[0] || g.state));
    const where = el('span', 'mem-where', `${plural(g.rowCount, 'file')} · ${readableSlug(g.display)}`);
    where.title = g.display;
    head.appendChild(where);
    card.appendChild(head);
    for (const s of g.slugs) {
      const line = el('div', 'mem-note', `${s.worktree ? 'worktree' : 'folder'} ${readableSlug(s.display || s.slug)}`
        + (s.memoryFiles ? ` · memory/ holds ${s.memoryFiles}` : ''));
      line.title = s.display || s.slug;
      card.appendChild(line);
      for (const x of s.excluded) card.appendChild(el('div', 'mem-flag', `not read: ${x.rel} (${x.reason})`));
    }
    for (const ix of g.indexes) {
      const line = el('div', `${ix.oversized ? 'mem-flag' : 'mem-note'} mem-index`, `MEMORY.md: ${ix.lines} lines${ix.oversized ? ' — over the limit' : ''} `);
      if (ix.openPath) {
        const open = el('button', 'btn ghost', 'Open');
        open.dataset.path = ix.openPath;
        open.setAttribute('aria-label', `Open ${ix.display}`);
        open.onclick = () => openInEditor(ix.openPath, ix.display);
        line.appendChild(open);
      }
      card.appendChild(line);
    }
    // Only shown rows are selectable: a file past the cap joins the selection once "Show all" lists it.
    const rows = MV.data.rows.filter((x) => x.group === g.id);
    const all = MV.shownAll.has(g.id) || rows.length <= MEM_CARD_CAP;
    for (const r of all ? rows : rows.slice(0, MEM_CARD_CAP)) card.appendChild(factRow(r));
    if (!all) {
      const more = el('button', 'btn mem-more', `Show all ${rows.length} files`);
      more.onclick = () => {
        MV.shownAll.add(g.id);
        paintMemory();
        // Keep your place: focus the first file the button revealed (its checkbox), not the detached button.
        const card = [...document.querySelectorAll('.mem-card')].find((k) => k.dataset.group === g.id);
        card?.querySelectorAll('.mem-fact')[MEM_CARD_CAP]?.querySelector('input, button')?.focus();
      };
      card.appendChild(more);
    }
    wrap.appendChild(card);
  }
  return wrap;
}

function opsTab() {
  const wrap = el('div');
  wrap.appendChild(el('div', 'scope-sub',
    'Every cleanup Accepted here, newest first. Restore puts back everything the operation changed — '
    + 'unless a file was edited since, in which case it shows what changed and restores nothing.'));
  if (!MV.ops.length) wrap.appendChild(el('div', 'mem-note', 'No cleanups yet.'));
  for (const op of MV.ops) {
    const row = el('div', 'scope-item');
    row.appendChild(el('div', 'mem-badge mem-status', op.status));
    const body = el('div', 'scope-body');
    body.appendChild(el('div', 'scope-path', op.summary));
    body.appendChild(el('div', 'scope-note',
      `${new Date(op.acceptedAt).toLocaleString()} · ${op.steps.filter((s) => s.done).length}/${op.steps.length} steps`
      + (op.restoredAt ? ` · restored ${new Date(op.restoredAt).toLocaleString()}` : '')
      + (op.skipped.length ? ` · skipped: ${op.skipped.join('; ')}` : '')
      + (op.historyError ? ` · history: ${op.historyError}` : '')));
    for (const s of op.steps) body.appendChild(el('div', 'mem-note', `${s.restored ? '↺' : s.done ? '✓' : '·'} ${s.type} ${s.label}`));
    if (op.error) body.appendChild(el('div', 'mem-flag', op.error));
    if (MV.restoreRefusal?.opId === op.id) {
      const r = MV.restoreRefusal;
      body.appendChild(el('div', 'notice error', r.reason));
      for (const dff of r.diffs) body.appendChild(diffView(dff.before, dff.after, `${dff.label} as the cleanup left it`, 'now'));
    }
    row.appendChild(body);
    const btn = el('button', 'btn ghost scope-open', 'Restore');
    btn.disabled = ['restored', 'refused', 'unrecognised'].includes(op.status);
    btn.onclick = async () => {
      try {
        const r = await api('POST', '/api/memory/restore', { opId: op.id });
        if (!r.restored) {
          MV.restoreRefusal = { opId: op.id, reason: r.reason, diffs: r.diffs };
          paintMemory();
          return;
        }
        MV.restoreRefusal = null;
        notice('ok', `Restored: ${op.summary}.` + (r.historyError ? ` (history: ${r.historyError})` : ''));
        await refreshRegistry();
        await openMemory();
      } catch (e) { notice('error', e.message, null, true); }
    };
    row.appendChild(btn);
    wrap.appendChild(row);
  }
  return wrap;
}

async function startPreview(action, ids) {
  const gen = MV.gen;
  try {
    const preview = await api('POST', '/api/memory/preview', { action, ids });
    if (gen !== MV.gen || S.view !== 'memory') return;
    MV.preview = preview;
    MV.restoreRefusal = null;
    paintMemory();
    $('content').scrollTop = 0;
  } catch (e) { notice('error', e.message, null, true); }
}

function previewPanel() {
  const p = MV.preview;
  const panel = el('div', 'mem-preview');
  panel.appendChild(el('h3', 'mem-h3', `Preview — ${p.summary}`));
  panel.appendChild(el('div', 'mem-note',
    'Nothing has changed yet. Accept re-checks every file first and refuses if any changed since this preview. '
    + 'Anything trashed goes to the ACS trash, and the whole cleanup can be restored from Recent cleanups.'));
  if (p.items.length) {
    const ul = el('ul', 'mem-items');
    for (const it of p.items) ul.appendChild(el('li', null, it));
    panel.appendChild(ul);
  }
  for (const d of p.diffs) {
    panel.appendChild(el('div', 'scope-path', d.label));
    panel.appendChild(diffView(d.before, d.after, 'now', 'after Accept'));
  }
  const acts = el('div', 'mem-acts');
  const accept = el('button', 'btn primary', 'Accept');
  // Disabled from the state, not the click, so a repaint mid-Accept keeps it so.
  accept.disabled = MV.accepting;
  accept.onclick = async () => {
    MV.accepting = true;
    MV.sel.busy = true;
    paintMemory();
    const trashed = (op) => op.steps.filter((s) => s.type === 'trash' && s.done);
    try {
      const r = await api('POST', '/api/memory/accept', { opId: p.opId });
      MV.preview = null;
      for (const set of Object.values(MV.picked)) set.clear();
      MV.sel.ids.clear();
      closeEditorOn(trashed(r).map((s) => ({ display: s.path })));
      const extra = [...r.skipped.map((s) => `Skipped ${s}`), ...(r.historyError ? [`History: ${r.historyError}`] : [])];
      notice(extra.length ? 'warn' : 'ok', `${r.summary} — done. Restorable from Recent cleanups.`, extra, extra.length > 0);
    } catch (e) {
      // A late answer never takes the screen back: it is reported, and the
      // view — if it is still the one showing — is read again in place.
      MV.preview = null;
      const moved = e.body?.op ? trashed(e.body.op) : [];
      closeEditorOn(moved.map((s) => ({ display: s.path })));
      notice('error', e.message, moved.length
        ? [...moved.map((s) => `${s.path}: moved to the ACS trash`), 'Restore puts them back, under Recent cleanups.']
        : null, true);
    } finally {
      MV.accepting = false;
      MV.sel.busy = false;
    }
    try { await refreshRegistry(); } catch { /* the notice above already says what happened */ }
    await reloadMemory();
    focusMemory();
  };
  acts.appendChild(accept);
  const cancel = el('button', 'btn ghost', 'Cancel');
  cancel.disabled = MV.accepting;
  cancel.onclick = () => { MV.preview = null; MV.sel.busy = false; paintMemory(); };
  acts.appendChild(cancel);
  panel.appendChild(acts);
  return panel;
}

/* ── Context view ────────────────────────────────────────────────────── */

/**
 * What your agents are told. First the main instruction files — the global
 * CLAUDE.md and AGENTS.md every session loads — each with its size and the
 * outline of its headings. Then one project at a time: what an agent loads in
 * a folder there, in order (the main files first), and every CLAUDE.md /
 * AGENTS.md / .cursor rule in it. Identical copies (worktrees, AGENTS.md
 * links) are one entry that still lists every path; a worktree copy that
 * differs from trunk is flagged and diffs.
 */
// `gen` is bumped by every load: an answer from an older one is dropped. `main` holds each main file's
// numbers by path; `project` and `dir` are the picks; `chain` is the load order for `dir`.
const CX = { data: null, diff: null, view: null, sel: newSelection(), outdated: null, gen: 0,
  main: {}, dirs: null, project: null, dir: null, chain: null, chainGen: 0 };

/** The registry's instruction files that are not in a project: the global ones every session loads. */
const mainEntries = () => (S.registry?.groups.find((g) => g.id === 'memory')?.entries || []).filter((e) => e.scope !== 'project');

async function openContext() {
  if (!confirmDiscard()) return;
  if (S.view !== 'context') CX.sel = newSelection();
  S.view = 'context';
  leaveEditor();
  // Nothing stays open behind this view, or a cleanup that trashes the file
  // last opened would make the live-change handler leave the view.
  S.file = null; S.original = ''; S.draft = '';
  window.history.replaceState(null, '', '#context');
  renderSidebar(); renderTopbar(); renderTabs(); renderStatus();
  $('filebar').hidden = true;
  const c = $('content');
  c.innerHTML = '<div class="scope"><div class="scope-sub"><span class="spinner"></span></div></div>';
  const gen = ++CX.gen;
  let data;
  try {
    [data] = await Promise.all([api('GET', '/api/context'), loadContextMain(),
      api('GET', '/api/scope/dirs').then((d) => { CX.dirs = d.dirs; }, () => { CX.dirs = []; })]);
  } catch (e) {
    if (gen !== CX.gen) return;
    c.innerHTML = '';
    const box = el('div', 'scope');
    box.appendChild(pageHeading('Context'));
    box.appendChild(el('div', 'notice error', e.message));
    c.appendChild(box);
    return;
  }
  if (gen !== CX.gen) return;
  CX.data = data;
  CX.outdated = null;
  if (CX.project !== ALL_PROJECTS && !data.groups.some((g) => g.display === CX.project)) { CX.project = data.groups[0]?.display ?? null; CX.dir = CX.project; }
  paintContext();
  loadContextChain();
}

/** Each main file's size and heading outline, read the way the editor reads it. */
async function loadContextMain() {
  const main = {};
  await Promise.all(mainEntries().map(async (e) => {
    const p = e.primary || e.files[0]?.path;
    try {
      const f = await api('GET', `/api/file?path=${encodeURIComponent(p)}`);
      main[p] = { lines: f.content.split('\n').length - (f.content.endsWith('\n') ? 1 : 0), bytes: f.size, outline: mdOutline(f.content) };
    } catch (e2) { main[p] = { error: e2.message }; }
  }));
  CX.main = main;
}

/** The load order for the folder picked in Projects. */
async function loadContextChain() {
  if (!CX.dir) { CX.chain = null; return; }
  const gen = ++CX.chainGen;
  const dir = CX.dir;
  CX.chain = { dir, loading: true };
  paintContext();
  let chain;
  try { chain = (await api('GET', `/api/scope?dir=${encodeURIComponent(dir)}`)).chain; }
  catch (e) { if (gen === CX.chainGen) { CX.chain = { dir, error: e.message }; paintContext(); } return; }
  if (gen !== CX.chainGen) return;
  CX.chain = { dir, chain };
  paintContext();
}

/**
 * Headings, each with the lines its section runs to the next heading of the
 * same or a higher level; frontmatter and fenced code are not headings. The
 * same rule as lib/context-map.js outlineOf, so a main file and a project
 * file outline alike.
 */
function mdOutline(text) {
  const lines = text.split('\n');
  const heads = [];
  let i = 0, fence = null;
  if (lines[0] === '---') { const end = lines.indexOf('---', 1); if (end > 0) i = end + 1; }
  for (; i < lines.length; i++) {
    const f = /^\s*(```|~~~)/.exec(lines[i]);
    if (f) { fence = fence === f[1] ? null : fence ?? f[1]; continue; }
    if (fence) continue;
    const m = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(lines[i]);
    if (m) heads.push({ level: m[1].length, text: m[2], line: i + 1 });
  }
  const total = lines.length - (text.endsWith('\n') ? 1 : 0);
  return heads.map((h, k) => {
    const next = heads.slice(k + 1).find((x) => x.level <= h.level);
    return { ...h, lines: (next ? next.line : total + 1) - h.line };
  });
}

function outlineBox(outline) {
  if (!outline.length) return el('div', 'mem-note', 'No headings.');
  const ol = el('div', 'cx-outline');
  for (const o of outline) {
    const line = el('div', 'cx-head', `${'  '.repeat(o.level - 1)}${o.text}`);
    line.appendChild(el('span', 'cx-lines', `${o.lines} line${o.lines === 1 ? '' : 's'}`));
    ol.appendChild(line);
  }
  return ol;
}

function paintContext() {
  if (S.view !== 'context' || !CX.data) return;
  const d = CX.data;
  const c = $('content');
  const scroll = c.scrollTop;
  c.innerHTML = '';
  const box = el('div', 'scope mem');
  box.appendChild(pageHeading('Context'));

  box.appendChild(el('h3', 'mem-h3', 'Your main instruction files'));
  box.appendChild(el('div', 'scope-sub', 'Every session of that CLI loads its file, in every project.'));
  const main = mainEntries();
  if (!main.length) box.appendChild(el('div', 'scope-sub', 'None yet. Claude Code reads ~/.claude/CLAUDE.md, Codex ~/.codex/AGENTS.md and Grok ~/.grok/AGENTS.md when they exist.'));
  for (const e of main) box.appendChild(contextMainCard(e));

  box.appendChild(el('h3', 'mem-h3 cx-projects-h', 'Projects'));
  const roots = Object.values(d.roots || {});
  // One folder's line would only say the totals again.
  const perRoot = roots.length > 1
    ? roots.map((r) => `${r.label}: ${plural(r.files, 'file')} as ${plural(r.entries, 'entry', 'entries')}, ${r.drifted} different`).join(' · ') : null;
  if (d.groups.length) {
    box.appendChild(el('div', 'scope-note cx-count', `${plural(d.totals.files, 'instruction file')}, shown as ${plural(d.totals.entries, 'entry', 'entries')}`
      + (d.totals.drifted ? ` — ${d.totals.drifted} ${d.totals.drifted === 1 ? 'differs' : 'differ'} from the main checkout.` : '.') + (perRoot ? ` ${perRoot}.` : '')));
  }
  if (!d.groups.length) {
    box.appendChild(el('div', 'scope-sub', 'No project instruction files found. Add project folders on Setup, and their CLAUDE.md and AGENTS.md files show here.'));
  } else box.appendChild(contextProjectPicker());
  for (const u of d.unreadable) box.appendChild(el('div', 'mem-flag', `not read: ${u.display} (${u.reason})`));
  if (CX.outdated) {
    box.appendChild(el('div', 'notice warn', `Showing Context as it was before the move to Trash — reading it again failed (${CX.outdated}). Reopen Context to try again.`));
  }
  if (CX.project && CX.project !== ALL_PROJECTS) box.appendChild(contextChain());

  resetShown(CX.sel);
  const groups = d.groups.filter((g) => CX.project === ALL_PROJECTS || g.display === CX.project);
  if (groups.length) {
    box.appendChild(el('h4', 'cx-files-h', CX.project === ALL_PROJECTS ? 'Every project instruction file' : 'Every instruction file in this project'));
    box.appendChild(selectBar(CX.sel, deleteContextSelection));
  }
  for (const g of groups) {
    const card = el('div', 'mem-card');
    const h = el('div', 'sk-head');
    h.appendChild(el('span', 'sk-name', g.label));
    h.appendChild(el('span', 'mem-where', g.readOnly ? `${g.display} · ${g.rootLabel}, read-only` : `${g.display} · ${g.rootLabel}`));
    if (g.checkouts.length > 1) h.appendChild(el('span', 'mem-badge', `${g.checkouts.length} checkouts`));
    card.appendChild(h);
    for (const s of g.scopes) card.appendChild(contextScope(s));
    box.appendChild(card);
  }
  pruneSelection(CX.sel);
  c.appendChild(box);
  c.scrollTop = scroll;
}

function contextMainCard(e) {
  const p = e.primary || e.files[0]?.path;
  const info = CX.main[p];
  const card = el('div', 'mem-card cx-main');
  const h = el('div', 'sk-head');
  h.appendChild(el('span', `item-dot ${e.harness}`));
  h.appendChild(el('span', 'sk-name', e.label));
  h.appendChild(el('span', 'mem-where', e.display));
  const open = el('button', 'btn scope-open', 'Open');
  open.dataset.path = p;
  open.setAttribute('aria-label', `Open ${e.display}`);
  open.onclick = () => openEntry(e, p);
  h.appendChild(open);
  card.appendChild(h);
  if (!info) card.appendChild(el('div', 'mem-note', 'Reading…'));
  else if (info.error) card.appendChild(el('div', 'mem-flag', `Could not read it: ${info.error}`));
  else {
    card.appendChild(el('div', 'mem-note cx-size', `${plural(info.lines, 'line')} · ${fmtSize(info.bytes)}`));
    card.appendChild(outlineBox(info.outline));
  }
  return card;
}

/** The project picker's choice that lists every project's files at once, for a selection across them. */
const ALL_PROJECTS = '*';

/** Which project, then which folder in it: an agent started there loads what contextChain lists. */
function contextProjectPicker() {
  const row = el('div', 'cx-picker');
  const proj = el('select', 'scope-select cx-project');
  proj.setAttribute('aria-label', 'Project');
  const all = el('option', null, 'All projects — every instruction file');
  all.value = ALL_PROJECTS;
  if (CX.project === ALL_PROJECTS) all.selected = true;
  proj.appendChild(all);
  for (const g of CX.data.groups) {
    const o = el('option', null, `${g.label} — ${g.display}`);
    o.value = g.display;
    if (g.display === CX.project) o.selected = true;
    proj.appendChild(o);
  }
  proj.onchange = () => {
    CX.project = proj.value; CX.dir = proj.value === ALL_PROJECTS ? null : proj.value; CX.sel = newSelection();
    paintContext(); loadContextChain();
  };
  row.appendChild(proj);
  if (CX.project === ALL_PROJECTS) return row;
  // Every checkout of the project (its worktrees sit beside the trunk, not under it), each with the folders below it.
  const group = CX.data.groups.find((g) => g.display === CX.project);
  const tops = [CX.project, ...(group?.checkouts || []).map((k) => k.display).filter((x) => x && x !== CX.project)];
  const inTop = (x, t) => x === t || x.startsWith(`${t}/`);
  const dirs = tops.flatMap((t) => [t, ...(CX.dirs || []).map((x) => x.display).filter((x) => x !== t && inTop(x, t))]);
  const dir = el('select', 'scope-select cx-dir');
  dir.setAttribute('aria-label', 'Folder in this project');
  for (const x of dirs) {
    const o = el('option', null, x === CX.project ? 'Project folder' : inTop(x, CX.project) ? x.slice(CX.project.length + 1) : x);
    o.value = x;
    if (x === CX.dir) o.selected = true;
    dir.appendChild(o);
  }
  dir.onchange = () => { CX.dir = dir.value; loadContextChain(); };
  row.appendChild(dir);
  return row;
}

/** What an agent started in the picked folder loads, in order. */
function contextChain() {
  const wrap = el('div', 'cx-chain');
  wrap.appendChild(el('h4', null, 'What an agent loads here, in order'));
  const ch = CX.chain;
  if (!ch || ch.loading) { wrap.appendChild(el('div', 'scope-sub', 'Reading…')); return wrap; }
  if (ch.error) { wrap.appendChild(el('div', 'notice error', ch.error)); return wrap; }
  if (!ch.chain.length) { wrap.appendChild(el('div', 'scope-sub', 'No instruction files apply here.')); return wrap; }
  ch.chain.forEach((f, i) => {
    const row = el('div', 'scope-item');
    row.appendChild(el('div', 'scope-rank', String(i + 1)));
    const body = el('div', 'scope-body');
    body.appendChild(el('div', 'scope-path', f.display));
    body.appendChild(el('div', 'scope-note',
      `${f.scope === 'global' ? 'Main file' : 'This project'} · ${f.note} · ${(f.size / 1024).toFixed(1)} KB`));
    row.appendChild(body);
    // A read folder's file comes with no path: it is shown, never opened in the editor.
    if (f.readOnly) {
      row.appendChild(el('span', 'mem-badge', 'read-only'));
      wrap.appendChild(row);
      return;
    }
    const open = el('button', 'btn ghost scope-open', 'Open');
    open.onclick = () => {
      const e = entryForFile(f.path);
      if (e) return openEntry(e, f.path);
      notice('warn', 'That file is not in the registry yet — reload to pick it up.');
    };
    row.appendChild(open);
    wrap.appendChild(row);
  });
  return wrap;
}

/**
 * Why a Context row has no checkbox to tick. A row stands for every copy it
 * collapsed, but selecting it selects only what single delete would remove:
 * its editable representative, `open.path`.
 */
function contextUnselectable(v) {
  if (v.readOnly || !v.open.path) return 'In a read-only folder: it can be viewed here, not moved to Trash.';
  if (v.protected) return 'Loaded on every session. Move it to Trash on its own from the editor, where you type its name to confirm.';
  return null;
}

/** Delete selected, in Context: one confirm, one POST /api/delete/batch, then per-item outcomes. */
async function deleteContextSelection(paths) {
  const sel = CX.sel;
  if (!paths.length || sel.busy) return;
  const shown = paths.map((p) => sel.labels.get(p) || p);
  const list = shown.slice(0, 10).join('\n') + (shown.length > 10 ? `\n+${shown.length - 10} more` : '');
  const n = paths.length;
  if (!confirm(`Move ${plural(n, 'file')} to Trash?\n\n${list}\n\n`
    + `${n === 1 ? 'It is' : 'They are'} saved to history first, so you can restore ${n === 1 ? 'it' : 'them'} from Trash.`)) return;

  sel.busy = true;
  paintSelectBar(sel);
  let r;
  try {
    r = await api('POST', '/api/delete/batch', { paths });
  } catch (e) {
    sel.busy = false;
    paintSelectBar(sel);
    return notice('error', e.message, null, true);
  }
  sel.busy = false;
  sel.ids.clear();
  closeEditorOn(r.results.filter((x) => x.status === 'trashed' || x.status === 'moved-but-unfinished'));

  const extra = [];
  try { await refreshRegistry(); } catch (e) { extra.push(`The file list could not be refreshed (${e.message}).`); }
  // Read again only if Context is still showing, and keep the answer only if
  // no later open or delete has asked since.
  if (S.view === 'context') {
    const gen = ++CX.gen;
    let data = null;
    try { data = await api('GET', '/api/context'); }
    catch (e) {
      if (gen === CX.gen) {
        CX.outdated = e.message;
        extra.push(`Context could not be read again (${e.message}) — it shows the files as they were before.`);
      }
    }
    if (gen === CX.gen) {
      if (data) { CX.data = data; CX.outdated = null; }
      paintContext();
      if (S.view === 'context') focusBar(CX.sel);
    }
  }
  batchNotice(r, extra);
}

function batchNotice(r, extra, noun = 'file') {
  const done = r.results.filter((x) => x.status === 'trashed').length;
  const lines = [];
  for (const x of r.results) {
    if (x.status === 'moved-but-unfinished') lines.push(`${x.display}: moved to Trash, but the move did not finish (${x.error}). It can be restored from Trash.`);
    else if (x.status === 'failed') lines.push(`${x.display}: not moved — ${x.error}`);
    else if (x.status === 'not-attempted') lines.push(`${x.display}: not attempted — the move stopped at the failure above.`);
  }
  for (const w of r.historyWarnings) lines.push(`${w.display}: history not recorded — ${w.error}`);
  lines.push(...extra);
  notice(lines.length ? 'warn' : 'ok',
    `Moved ${plural(done, noun)} to Trash. Restore ${done === 1 ? 'it' : 'them'} from there.`, lines, true);
}

function contextScope(s) {
  const wrap = el('div', 'cx-scope');
  const h = el('div', 'sk-head');
  h.appendChild(el('span', 'scope-path', s.scope));
  h.appendChild(el('span', 'sk-source', s.kind === 'cursor-rule' ? 'cursor rule' : s.kind === 'agents' ? 'AGENTS.md' : 'CLAUDE.md'));
  if (s.drift) h.appendChild(el('span', 'mem-badge warn', 'copies differ'));
  wrap.appendChild(h);

  for (const v of s.variants) {
    const box = el('div', 'cx-variant' + (v.drift ? ' drift' : ''));
    const top = el('div', 'sk-head');
    top.appendChild(selectBox(CX.sel, v.open.path, v.open.display, contextUnselectable(v)));
    top.appendChild(el('span', 'mem-where',
      `${v.trunk ? 'main checkout' : v.drift ? 'differs from the main checkout' : 'worktree copy'} · ${v.lines} lines`
      + (v.copies > 1 ? ` · ${v.copies - 1} identical cop${v.copies === 2 ? 'y' : 'ies'} collapsed` : '')));
    const open = el('button', 'btn ghost', v.readOnly ? (CX.view?.id === v.id ? 'Close' : 'View') : 'Open');
    if (v.open.path) open.dataset.path = v.open.path;
    open.onclick = () => (v.readOnly ? toggleContextView(v.id) : openInEditor(v.open.path, v.open.display));
    top.appendChild(open);
    if (v.readOnly) top.appendChild(el('span', 'mem-badge', 'read-only'));
    if (v.drift && s.trunkId) {
      const diffBtn = el('button', 'btn', 'Compare with main checkout');
      diffBtn.onclick = () => showContextDiff(s.trunkId, v.id);
      top.appendChild(diffBtn);
    }
    box.appendChild(top);
    const paths = el('div', 'cx-paths');
    for (const p of v.paths) {
      paths.appendChild(el('div', 'mem-note', `${p.display}${p.trunk ? ' (main checkout)' : ''}${p.readOnly && !v.readOnly ? ' (read-only)' : ''}${p.alias ? ` — link ${p.alias}` : ''}`));
    }
    box.appendChild(paths);
    box.appendChild(outlineBox(v.outline));
    if (CX.view?.id === v.id) {
      const view = el('div', 'cx-read md');
      view.innerHTML = renderMarkdown(CX.view.content);
      box.appendChild(view);
    }
    if (CX.diff?.id === v.id) {
      box.appendChild(diffView(CX.diff.before, CX.diff.after, CX.diff.labels[0], CX.diff.labels[1]));
    }
    wrap.appendChild(box);
  }
  return wrap;
}

/** A read-only root's file, shown in place by id — it never goes to the editor. */
async function toggleContextView(id) {
  if (CX.view?.id === id) { CX.view = null; paintContext(); return; }
  try {
    const f = await api('GET', `/api/context/file?id=${encodeURIComponent(id)}`);
    CX.view = { id, content: f.content };
    paintContext();
  } catch (e) { notice('error', e.message, null, true); }
}

async function showContextDiff(trunkId, id) {
  try {
    const [a, b] = await Promise.all([
      api('GET', `/api/context/file?id=${encodeURIComponent(trunkId)}`),
      api('GET', `/api/context/file?id=${encodeURIComponent(id)}`),
    ]);
    CX.diff = { id, before: a.content, after: b.content, labels: [a.display, b.display] };
    paintContext();
  } catch (e) { notice('error', e.message, null, true); }
}

/* ── Usage view ──────────────────────────────────────────────────────── */

/**
 * Subscription headroom per seat.
 *
 * This is a routing gauge, not a dashboard: the question it answers is "which
 * subscription should the next task go to", so seats sort by the headroom of
 * their tightest window and the answer is the first line.
 *
 * The studio reads no credential of its own. Codex seats are read live from
 * their own logs; Claude's reading is taken by a separate process and shown
 * with its age rather than implied to be current.
 */

let usageTimer = null;

/**
 * A command the user has to run in their own terminal.
 *
 * The studio never performs a login: the OAuth flow needs a browser, and the
 * credential must not pass through here. So the honest affordance is the exact
 * command, ready to copy.
 */
/**
 * Sign a Codex seat in without leaving the browser.
 *
 * `codex login` prints an OAuth URL and runs a local callback server, so the
 * studio starts it, opens the URL, and polls until the seat has credentials.
 * The token lands in the seat's own auth.json — the studio never sees it.
 */
/**
 * `view` is the view that owns the row: polling stops once it is left (Usage,
 * or the setup screen, which runs the same flow). `onSignedIn` repaints it.
 */
/** One login poller per seat, owned by the row on screen that shows it. */
const LOGIN_POLLS = new Map();
/** Seats whose finished sign-in has been reconciled (one refresh), until the next sign-in starts. */
const LOGIN_RECONCILED = new Set();

function connectRow(seat, { reauth = false, view = 'usage', onSignedIn = () => paintUsage() } = {}) {
  const row = el('div', 'usage-hint');
  const btn = el('button', 'btn', reauth ? 'Sign in as a different account' : 'Sign in with ChatGPT');
  const status = el('span', 'usage-hint-label', '');
  // Every answer that arrives after an await must prove this row is still
  // the one on screen — the view may have changed, or repainted it away.
  const onScreen = () => S.view === view && document.body.contains(row);

  /** The sign-in page link, and the lsof warning when the check could not run. */
  const showWaiting = ({ url, unchecked }, opened) => {
    // The conflict check could not run here (no lsof): sign-in goes ahead,
    // and the person is told what that check would have caught.
    if (unchecked) row.appendChild(el('div', 'usage-conflict-why connect-unchecked', unchecked));
    const link = el('a', 'usage-hint-link', 'Open the sign-in page');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener';
    row.appendChild(link);
    status.textContent = opened
      ? 'waiting for you to finish in the other tab…'
      : 'your browser blocked the popup — use the link';
  };

  // Poll rather than hold a request open for the whole OAuth round trip. A
  // new row for the same seat takes the poller over; the old one stops.
  const poll = () => {
    const prev = LOGIN_POLLS.get(seat.seatId);
    // A poller owned by another row still on screen is that row's: never taken.
    if (prev && prev.row !== row && document.body.contains(prev.row)) return;
    if (prev) clearInterval(prev.timer);
    const mine = { row, timer: null };
    LOGIN_POLLS.set(seat.seatId, mine);
    const owns = () => LOGIN_POLLS.get(seat.seatId) === mine && onScreen();
    const stop = () => { clearInterval(mine.timer); if (LOGIN_POLLS.get(seat.seatId) === mine) LOGIN_POLLS.delete(seat.seatId); };
    const started = Date.now();
    mine.timer = setInterval(async () => {
      if (!owns()) return stop();
      let st;
      try { st = await api('POST', '/api/usage/connect/state', { id: seat.seatId }); }
      catch { return; }
      if (!owns()) return stop();
      if (st.signedIn) {
        stop();
        LOGIN_RECONCILED.add(seat.seatId);
        // Reconcile through the CLI before repainting. It is the only process
        // that can read account identity, so until it has run, the studio
        // cannot know this seat changed account — and would keep filtering
        // against the previous login.
        status.textContent = 'signed in — checking this account…';
        try { await api('POST', '/api/usage/refresh'); } catch { /* the repaint still shows state */ }
        if (!onScreen()) return;
        notice('info', `${seat.label} is signed in. Its usage appears after it runs once.`);
        onSignedIn();
      } else if (!st.running && Date.now() - started > 5000) {
        stop();
        btn.disabled = false;
        status.textContent = 'sign-in was cancelled or did not complete';
      }
    }, 2000);
  };

  btn.onclick = async () => {
    btn.disabled = true; status.textContent = 'starting sign-in…';
    LOGIN_RECONCILED.delete(seat.seatId);
    let res;
    try { res = await api('POST', '/api/usage/connect', { id: seat.seatId, reauth }); }
    catch (e) { if (onScreen()) { btn.disabled = false; status.textContent = ''; notice('error', e.message); } return; }
    // Answered after this row left the screen: the row now showing this seat
    // picks the login up from connect/state; this one must not touch it.
    if (!onScreen()) return;
    // Something is holding this seat's home open. Signing in now would be
    // undone the next time that process refreshes its token, so offer to stop
    // it here rather than sending the user to a terminal to find pids.
    if (res.conflicts?.length) {
      btn.disabled = false;
      status.textContent = '';
      row.appendChild(conflictRow(seat, res.conflicts, res.error, () => btn.click()));
      return;
    }
    if (res.error) { btn.disabled = false; status.textContent = ''; return notice('error', res.error); }

    // The window.open happens after an await, so the browser's user-activation
    // window may have expired and the popup be blocked silently. Always render
    // the link too, so a blocked tab is a visible next step rather than a UI
    // that claims to be waiting for something that never opened.
    // No 'noopener' feature: with it, window.open returns null even when the
    // tab opened, and the page would wrongly say the popup was blocked. The
    // opener is cut by hand instead. Blocked means null, or closed at once.
    const w = window.open(res.url, '_blank');
    if (w) { try { w.opener = null; } catch { /* cross-origin already */ } }
    showWaiting(res, Boolean(w) && !w.closed);
    poll();
  };

  // Coming back to a seat whose sign-in is still waiting in the browser: show
  // that one — its link and warning — rather than a fresh button that would
  // start a second.
  api('POST', '/api/usage/connect/state', { id: seat.seatId }).then(async (st) => {
    if (!onScreen() || btn.disabled) return;
    // Finished while nobody was watching (the person was on another step):
    // show it as signed in and reconcile once — never a fresh sign-in over it.
    if (!reauth && st?.signedIn && !st.running) {
      btn.remove();
      status.textContent = 'signed in';
      if (LOGIN_RECONCILED.has(seat.seatId)) return;
      LOGIN_RECONCILED.add(seat.seatId);
      status.textContent = 'signed in — checking this account…';
      try { await api('POST', '/api/usage/refresh'); } catch { /* the repaint still shows state */ }
      // The view, not this row: entering the step repaints rows meanwhile, and
      // the reconcile is this seat's, done once — so the repaint must follow it.
      if (S.view !== view) return;
      notice('info', `${seat.label} is signed in. Its usage appears after it runs once.`);
      onSignedIn();
      return;
    }
    if (!st?.running || !st.url) return;
    btn.disabled = true;
    showWaiting(st, true);
    poll();
  }, () => {});

  row.appendChild(btn);
  row.appendChild(status);
  return row;
}

/**
 * A seat is busy: running Codex processes hold its home open.
 *
 * This is the UI for a failure that used to be a runbook instruction. A Codex
 * process refreshes its credentials back into its home on its own schedule, so
 * one left running across a sign-in silently undoes it minutes later. "Quit
 * your session first" is not actionable — nobody can see which sessions those
 * are. So: name them, and offer one button.
 */
function conflictRow(seat, conflicts, message, retry) {
  const box = el('div', 'usage-conflict');
  box.appendChild(el('div', 'usage-conflict-why', message
    || 'Something is using this account right now. Signing in would be undone when it next refreshes.'));

  const list = el('div', 'usage-conflict-list');
  for (const c of conflicts) {
    list.appendChild(el('div', 'usage-conflict-item', `${c.command} · pid ${c.pid}`));
  }
  box.appendChild(list);

  const stop = el('button', 'btn', conflicts.length === 1 ? 'Quit it and sign in' : 'Quit them and sign in');
  stop.onclick = async () => {
    stop.disabled = true;
    stop.textContent = 'stopping…';
    let r;
    try { r = await api('POST', '/api/usage/seats/conflicts/stop', { id: seat.seatId, pids: conflicts.map((c) => c.pid) }); }
    catch (e) { stop.disabled = false; stop.textContent = 'Quit them and sign in'; return notice('error', e.message); }
    if (r.remaining?.length) {
      stop.disabled = false;
      stop.textContent = 'Try again';
      return notice('error',
        `${r.remaining.length} still running (${r.remaining.map((x) => x.pid).join(', ')}). ` +
        'Some processes need to be closed from their own window.');
    }
    box.remove();
    retry();
  };
  box.appendChild(stop);
  box.appendChild(el('div', 'usage-conflict-note',
    'They are asked to stop, not force-killed, so anything in progress gets to save.'));
  return box;
}

/**
 * A seat is still parked in the shared ~/.codex.
 *
 * Not an error — it usually reads fine — which is why this is offered on a
 * healthy card too. The point is that its ACCOUNT can be changed by things the
 * user never sees: the ChatGPT desktop app, a bare `codex login`, any
 * long-lived process refreshing a token back into that folder.
 */
function sharedHomeNotice(s) {
  const warn = el('div', 'usage-conflict');
  warn.appendChild(el('div', 'usage-conflict-why',
    'This account shares the default Codex folder with the ChatGPT app and with Codex run without a chosen account. Anything that signs in there changes which login it uses. ' +
    'Moving it to its own folder means only you decide what it is signed in to.'));
  const move = el('button', 'btn', 'Move to its own folder');
  move.onclick = async () => {
    move.disabled = true; move.textContent = 'moving…';
    try {
      await api('POST', '/api/usage/seats/move', { id: s.seatId });
      notice('info', `${s.label} now has its own folder. Sign it in to finish.`);
    } catch (e) {
      move.disabled = false; move.textContent = 'Move to its own folder';
      return notice('error', e.message);
    }
    await paintUsage();
  };
  warn.appendChild(move);
  warn.appendChild(el('div', 'usage-conflict-note',
    'Your settings stay shared. Only the sign-in and session history become private, ' +
    'so you will sign in once more after this.'));
  return warn;
}

/** The seat's account changed since we last looked — deliberate, or not. */
function accountChangedNotice() {
  return el('div', 'usage-offline-why',
    'This entry is signed in to a different account than last time. If you did not just ' +
    're-authenticate it, something else is writing to this folder — earlier readings have ' +
    'been discarded because they belong to the previous account.');
}

/** Signed in, but Codex has not recorded a quota reading yet. */
function waitingHint() {
  const row = el('div', 'usage-hint');
  row.appendChild(el('span', 'usage-hint-label',
    'Connected. This fills in the first time you use this account.'));
  return row;
}

/**
 * Shell shortcuts panel.
 *
 * The point of the whole feature: switching subscriptions should be a word you
 * type, not a path you remember. Everything here is one screen of plain choices;
 * the validation that makes it safe lives on the server, because this output is
 * executed by every terminal the user opens.
 */
function shortcutsPanel(state) {
  const form = el('div', 'usage-add');
  form.appendChild(el('div', 'usage-add-title', 'Terminal shortcuts'));

  if (!state.shortcuts.length) {
    form.appendChild(el('div', 'usage-add-note',
      'Shortcuts apply to Codex accounts — they are the only ones chosen by ' +
      'the terminal. Add a second Codex account and it will appear here.'));
    return form;
  }

  const edits = { words: {}, flags: {}, defaultId: (state.shortcuts.find((s) => s.isDefault) || {}).id };
  for (const sc of state.shortcuts) {
    const row = el('div', 'usage-add-row');
    row.appendChild(el('span', 'usage-shortcut-seat', sc.label));

    const word = document.createElement('input');
    word.className = 'usage-add-label';
    word.value = sc.word;
    word.maxLength = 24;
    word.placeholder = 'word to type';
    word.oninput = () => { edits.words[sc.id] = word.value.trim(); };

    const flags = document.createElement('input');
    flags.className = 'usage-add-label';
    flags.value = sc.flags || '';
    flags.maxLength = 120;
    flags.placeholder = 'always-on flags (e.g. --yolo)';
    flags.oninput = () => { edits.flags[sc.id] = flags.value.trim(); };

    // Which seat a bare `codex` spends is an explicit choice — otherwise it
    // would follow registry order, and reordering seats would quietly move a
    // subscription's spend.
    const def = document.createElement('label');
    def.className = 'usage-shortcut-default';
    const radio = document.createElement('input');
    radio.type = 'radio'; radio.name = 'acs-default-seat';
    radio.checked = !!sc.isDefault;
    radio.onchange = () => { edits.defaultId = sc.id; };
    def.appendChild(radio);
    def.appendChild(document.createTextNode(' default'));

    row.appendChild(word); row.appendChild(flags); row.appendChild(def);
    form.appendChild(row);
    form.appendChild(el('div', 'usage-add-note',
      `Type “${sc.word}”, “codex ${sc.word}”, or “codex-${sc.word}” — each runs Codex on this account.` +
      (sc.isDefault ? ' A plain “codex” runs this one.' : '')));
  }

  const controls = el('div', 'usage-add-row');
  const save = el('button', 'btn', state.installed ? 'Save' : 'Turn on shortcuts');
  save.onclick = async () => {
    save.disabled = true;
    const words = { ...Object.fromEntries(state.shortcuts.map((s) => [s.id, s.word])), ...edits.words };
    const flags = { ...Object.fromEntries(state.shortcuts.map((s) => [s.id, s.flags || ''])), ...edits.flags };
    try {
      const r = await api('POST', '/api/usage/shortcuts',
        { words, flags, defaultId: edits.defaultId, install: true });
      notice('info', `Shortcuts saved: ${r.shortcuts.map((s) => s.word).join(', ')}. ` +
        'Open a new terminal tab to use them.');
    } catch (e) { notice('error', e.message); }
    save.disabled = false;
    await paintUsage();
  };
  controls.appendChild(save);

  if (state.installed) {
    const off = el('button', 'btn ghost', 'Turn off');
    off.onclick = async () => {
      off.disabled = true;
      try {
        await api('POST', '/api/usage/shortcuts', { words: {}, flags: {}, install: false });
        notice('info', 'Shortcuts removed from your shell. Existing tabs keep them until reopened.');
      } catch (e) { notice('error', e.message); }
      await paintUsage();
    };
    controls.appendChild(off);
  }
  form.appendChild(controls);

  form.appendChild(el('div', 'usage-add-note',
    state.installed
      ? `Active in every terminal. Installed as one line in ${state.zshenv}, which zsh reads for ` +
        'every shell — new tabs, scripts and all. Switching accounts never asks you to sign in again.'
      : 'Turning these on adds a single line to your shell profile. Nothing else on your machine changes.'));
  form.appendChild(el('div', 'usage-add-note',
    'Quit a running Codex session before switching — the account is fixed when it starts.'));
  return form;
}

function addSeatForm() {
  const form = el('div', 'usage-add');
  form.appendChild(el('div', 'usage-add-title', 'Track another subscription'));

  const row = el('div', 'usage-add-row');
  const { vendor, harness } = seatVendorPicker();
  const label = document.createElement('input');
  label.className = 'usage-add-label';
  label.placeholder = 'Name it — e.g. "Codex (work)"';
  label.maxLength = 60;

  const save = el('button', 'btn', 'Add');
  const submit = async () => {
    if (!label.value.trim()) return label.focus();
    save.disabled = true;
    let res;
    try { res = await api('POST', '/api/usage/seats', seatBody(vendor, harness, label.value.trim())); }
    catch (e) { save.disabled = false; return notice('error', e.message); }
    S.usageAdding = false;
    await paintUsage();
    const message = res.loginCommand
      ? `Account added. Run the login command shown on "${res.seat.label}" to connect it.`
      : res.note || 'Account added.';
    const offer = guideTemplateAction(res);
    if (offer || res.loginCommand || res.note) notice('info', message, null, !!offer, offer);
  };
  save.onclick = submit;
  label.onkeydown = (e) => { if (e.key === 'Enter') submit(); };

  row.appendChild(vendor); row.appendChild(harness); row.appendChild(label); row.appendChild(save);
  form.appendChild(row);
  form.appendChild(el('div', 'usage-add-note',
    'A second Codex account gets its own folder, sharing your config by symlink — only the login and ' +
    'session history differ. You sign in from here; no terminal needed. ' +
    'A Grok account reads its weekly quota through the Grok CLI, so sign in with `grok login` first. ' +
    'A Gemini subscription runs through Antigravity: sign in inside `agy` first; its limits are read through agy.'));
  return form;
}

/**
 * The subscription picker and, beside it, the harness picker for a
 * subscription reached through a CLI of another name. The harness picker is
 * hidden for the others, and carries the only harness each allows today.
 */
function seatVendorPicker() {
  const vendor = document.createElement('select');
  vendor.className = 'usage-add-vendor';
  vendor.setAttribute('aria-label', 'Subscription');
  for (const [value, text] of SEAT_VENDORS) {
    const o = document.createElement('option');
    o.value = value; o.textContent = text;
    vendor.appendChild(o);
  }
  const harness = document.createElement('select');
  harness.className = 'usage-add-vendor usage-add-harness';
  harness.setAttribute('aria-label', 'Runs through');
  const sync = () => {
    const opts = SEAT_HARNESSES[vendor.value] || [];
    while (harness.firstChild) harness.removeChild(harness.firstChild);
    for (const [value, text] of opts) {
      const o = document.createElement('option');
      o.value = value; o.textContent = `through ${text}`;
      harness.appendChild(o);
    }
    harness.hidden = opts.length === 0;
  };
  vendor.addEventListener('change', sync);
  sync();
  return { vendor, harness };
}

/** The POST body for a new seat: the harness only when the subscription has one. */
const seatBody = (vendor, harness, label) => ({
  vendor: vendor.value, label, ...(harness.hidden || !harness.value ? {} : { harness: harness.value }),
});


// seatHeadroom, rankSeats, routeSeat, seatState, seatConnect, windowLeft,
// pressure and untilText live in usage-view.js: Home reads seats the same way.

const fmtTokens = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n));
const agoText = (ms) => (ms == null ? '' : ms < 60000 ? 'just now' : `${untilText(Date.now() + ms)} ago`);

async function openUsage() {
  if (!confirmDiscard()) return;
  S.view = 'usage';
  leaveEditor();
  window.history.replaceState(null, '', '#usage');
  renderSidebar(); renderTopbar(); renderTabs(); renderStatus();
  $('filebar').hidden = true;

  const c = $('content');
  c.innerHTML = '<div class="scope"><div class="scope-sub"><span class="spinner"></span> reading usage…</div></div>';
  await paintUsage();

  // Meant to be left open, so it keeps itself current. Cleared whenever the
  // view changes so a closed panel is not polling forever.
  clearInterval(usageTimer);
  usageTimer = setInterval(() => {
    if (S.view !== 'usage') { clearInterval(usageTimer); usageTimer = null; return; }
    paintUsage();
  }, 60_000);
}

/**
 * POST /api/usage/refresh, shared: Home and Usage call this, and a click while
 * one is in flight joins it rather than sending another (the server coalesces
 * too, across tabs). It never hangs: past its timeoutMs it settles as a
 * timeout. Resolves `{ ok, data?, error? }` — ok only when the server says the
 * reading is fresh — and bumps USAGE_REFRESH.gen when it lands, so a GET that
 * started before it is known to be older.
 */
const USAGE_REFRESH = { inflight: null, gen: 0, timeoutMs: 45_000 };
function refreshUsage() {
  if (USAGE_REFRESH.inflight) return USAGE_REFRESH.inflight;
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve({ ok: false, error: `the refresh did not answer within ${USAGE_REFRESH.timeoutMs / 1000}s` }), USAGE_REFRESH.timeoutMs);
  });
  const req = api('POST', '/api/usage/refresh').then(
    (data) => ({ ok: data.fresh !== false && !data.error, data, error: data.error || (data.fresh === false ? 'the reading was not refreshed' : null) }),
    (e) => ({ ok: false, error: e.message }),
  );
  const run = Promise.race([req, timeout]).then((r) => {
    clearTimeout(timer);
    USAGE_REFRESH.gen++;
    // Home's cached reading follows every refresh, whichever view asked for it.
    HOME.inflight.usage = null;
    if (r.data) {
      // The stored reading is still a reading; whether it is fresh is the caller's to say.
      const { fresh, error, at, ...reading } = r.data;
      HOME.src.usage = homeSource(reading);
    }
    return r;
  });
  USAGE_REFRESH.inflight = run;
  run.finally(() => { if (USAGE_REFRESH.inflight === run) USAGE_REFRESH.inflight = null; });
  return run;
}

/** One pause write from the Usage page, then a repaint; a refusal (a stale model-id, say) is shown as given. */
async function pauseWrite(route, body, done) {
  try { await api('POST', route, body); }
  catch (e) { notice('error', e.message); return; }
  S.usagePausing = null;
  notice('ok', done);
  paintUsage();
}

/**
 * A seat's Pause switch. Pausing names the seat's vendor, so every account of
 * that vendor shows it; a family paused by name (acs pause fable) shows on its
 * vendor's rows with its own Resume.
 */
function pauseRow(s, P) {
  const row = el('div', 'usage-pause');
  const { vendor, families } = seatPauses(s, P);
  if (vendor) {
    row.classList.add('paused');
    row.appendChild(el('span', 'usage-pause-text', `Paused ${pausedUntilText(vendor.until)} — roles skip ${s.vendor} models`));
    const b = el('button', 'btn', 'Resume');
    b.onclick = () => pauseWrite('/api/pause/resume', { name: vendor.name }, `${vendor.name} resumed. Roles use its models again.`);
    row.appendChild(b);
  } else if (S.usagePausing === s.seatId) {
    row.appendChild(el('span', 'usage-pause-text', `Pause ${s.vendor}: roles skip its models`));
    const reset = seatReset(s);
    if (reset) {
      const at = el('button', 'btn primary', `Until it resets (${pausedUntilText(reset).replace(/^until /, '')})`);
      at.onclick = () => pauseWrite('/api/pause', { name: s.vendor, until: new Date(reset).toISOString() }, `${s.vendor} paused ${pausedUntilText(reset)}.`);
      row.appendChild(at);
    }
    const open = el('button', reset ? 'btn' : 'btn primary', 'Until I resume');
    open.onclick = () => pauseWrite('/api/pause', { name: s.vendor, until: null }, `${s.vendor} paused until you resume.`);
    row.appendChild(open);
    const cancel = el('button', 'btn ghost', 'Cancel');
    cancel.onclick = () => { S.usagePausing = null; paintUsage(); };
    row.appendChild(cancel);
  } else {
    const b = el('button', 'btn', 'Pause');
    b.title = `Roles skip ${s.vendor} models until it resets or you resume`;
    b.disabled = Boolean(P.resolverStale || P.error);
    b.onclick = () => { S.usagePausing = s.seatId; paintUsage(); };
    row.appendChild(b);
    if (P.resolverStale) row.appendChild(el('span', 'usage-pause-note', P.staleFix));
  }
  for (const f of families) {
    const line = el('div', 'usage-pause-family');
    line.appendChild(el('span', 'usage-pause-text', `${f.name} paused ${pausedUntilText(f.until)}`));
    const b = el('button', 'btn ghost', `Resume ${f.name}`);
    b.onclick = () => pauseWrite('/api/pause/resume', { name: f.name }, `${f.name} resumed.`);
    line.appendChild(b);
    row.appendChild(line);
  }
  return row;
}

function cursorUsageCard(usage) {
  const card = el('section', 'usage-seat');
  card.setAttribute('aria-label', 'Cursor');
  const title = el('div', 'usage-seat-head');
  title.appendChild(el('span', 'usage-seat-name', 'Cursor'));
  card.appendChild(title);
  card.appendChild(el('p', 'usage-note', "Completed turns counted on this Mac; not Cursor's plan usage."));
  if (!usage.installed) {
    const hint = el('p', 'usage-offline-why');
    hint.append('Turn on counting with ', el('code', null, 'acs packs install cursor'), '.');
    card.appendChild(hint);
  } else if (!usage.total.days30) {
    card.appendChild(el('p', 'usage-offline-why', 'No completed turns counted yet.'));
  } else {
    const table = el('table', 'usage-turns');
    const head = el('thead');
    const labels = el('tr');
    for (const label of ['Selected model', 'Today', 'Last 7 days', 'Last 30 days']) {
      const cell = el('th', null, label);
      cell.setAttribute('scope', 'col');
      labels.appendChild(cell);
    }
    head.appendChild(labels);
    table.appendChild(head);
    const body = el('tbody');
    for (const { model, today, days7, days30 } of [...usage.models, { ...usage.total, model: 'Total' }]) {
      const row = el('tr');
      const modelCell = el('th', null, model);
      modelCell.setAttribute('scope', 'row');
      row.appendChild(modelCell);
      for (const count of [today, days7, days30]) row.appendChild(el('td', null, String(count)));
      body.appendChild(row);
    }
    table.appendChild(body);
    card.appendChild(table);
  }
  return card;
}

let usagePaintGen = 0;
async function paintUsage() {
  const c = $('content');
  // Only the newest paint may land: the 60 s timer and a Refresh can overlap.
  const gen = ++usagePaintGen;
  let u, paused;
  try {
    // The pauses are read beside the usage, never instead of it: without them each row just offers no switch.
    [u, paused] = await Promise.all([api('GET', '/api/usage'), api('GET', '/api/pause').catch(() => null)]);
  }
  catch (e) { if (gen === usagePaintGen) c.innerHTML = `<div class="scope"><div class="scope-sub">${esc(e.message)}</div></div>`; return; }
  if (S.view !== 'usage' || gen !== usagePaintGen) return;   // the view changed, or a newer paint started

  const seats = rankSeats(u.seats);

  c.innerHTML = '';
  const box = el('div', 'scope');

  const panelHead = el('div', 'usage-head');
  panelHead.appendChild(pageHeading('Subscription usage'));
  const lead = el('div', 'usage-lead');
  lead.append('Your ', glossTip('account', 'accounts'), ' — most room left first.');
  panelHead.appendChild(lead);
  const actions = el('div', 'usage-actions');

  const refresh = el('button', 'btn ghost', 'Refresh');
  refresh.onclick = async () => {
    refresh.disabled = true; refresh.textContent = 'Refreshing…';
    // The reading Claude needs a token for is taken by a child process, so the
    // credential never enters the studio. It can take a second.
    const r = await refreshUsage();
    if (!r.ok) notice('error', `Usage was not refreshed: ${r.error}. Showing the last stored reading.`);
    await paintUsage();
  };
  actions.appendChild(refresh);

  const addBtn = el('button', 'btn ghost', '+ Add account');
  addBtn.onclick = () => { S.usageAdding = !S.usageAdding; paintUsage(); };
  actions.appendChild(addBtn);

  const scBtn = el('button', 'btn ghost', 'Shortcuts');
  scBtn.onclick = () => { S.usageShortcuts = !S.usageShortcuts; paintUsage(); };
  actions.appendChild(scBtn);
  panelHead.appendChild(actions);
  box.appendChild(panelHead);

  if (S.usageAdding) box.appendChild(addSeatForm());
  if (S.usageShortcuts) {
    let sc = null;
    try { sc = await api('GET', '/api/usage/shortcuts'); } catch (e) { notice('error', e.message); }
    if (sc) box.appendChild(shortcutsPanel(sc));
  }

  if (!seats.length) {
    box.appendChild(el('div', 'scope-sub',
      'No subscriptions tracked yet — use + Add account above.'));
    if (u.cursor) box.appendChild(cursorUsageCard(u.cursor));
    c.appendChild(box);
    revealUsageFocus(box);
    return;
  }

  const route = routeSeat(seats);
  const head = el('div', 'usage-route');
  if (route) {
    head.appendChild(el('span', 'usage-route-label', 'Next task goes to'));
    head.appendChild(el('span', 'usage-route-seat', route.seat.label));
    head.appendChild(el('span', 'usage-route-pct', `${route.left}% left`));
  } else {
    head.appendChild(el('span', 'usage-route-label', 'No account reports room left'));
  }
  box.appendChild(head);
  if (paused?.error) {
    const n = el('div', 'notice error usage-pause-error');
    n.appendChild(el('div', null, 'paused.json is invalid, so nothing is paused. Fix or delete it to pause again:'));
    n.appendChild(el('div', 'models-error-text', paused.error));
    box.appendChild(n);
  }
  // A row may say the codex CLI is missing while other Codex accounts read fine: say once why both are true.
  const codexRows = seats.filter((s) => s.vendor === 'codex');
  if (codexRows.some((s) => /codex CLI is not installed/.test(`${s.reason || ''} ${s.staleReason || ''}`)) && codexRows.some((s) => s.ok)) {
    box.appendChild(el('div', 'usage-note', 'Codex isn’t installed here, but these accounts still report usage from their Codex folders.'));
  }

  for (const s of seats) {
    const card = el('div', 'usage-seat');
    card.dataset.seat = s.seatId;
    const title = el('div', 'usage-seat-head');
    title.appendChild(el('span', 'usage-seat-name', s.label));
    title.appendChild(el('span', 'usage-seat-meta', seatMeta(s)));
    card.appendChild(title);

    const drop = el('button', 'usage-drop', '×');
    drop.title = 'Stop tracking this account';
    drop.onclick = async () => {
      // Unregisters only. The seat's home holds a real login and its history,
      // so removing a row from a list must never destroy credentials.
      if (!confirm(`Stop tracking "${s.label}"?\n\nIts login and history stay on disk.`)) return;
      try { await api('POST', '/api/usage/seats/remove', { id: s.seatId }); }
      catch (e) { return notice('error', e.message); }
      paintUsage();
    };
    title.appendChild(drop);

    if (!s.ok) {
      // A signed-in seat with no turns yet is a different state from one that
      // was never connected, and telling someone to re-run a login that already
      // worked is the worst thing this panel could do. seatState() holds the
      // distinctions; they are shared with Home.
      const st = seatState(s);
      const noQuota = st.kind === 'noQuota';
      const why = el('div', 'usage-offline');
      const tag = el('span', 'usage-offline-tag', st.tag);
      if (st.tone) tag.classList.add(st.tone);
      why.appendChild(tag);
      why.appendChild(el('span', 'usage-offline-why', s.reason || ''));
      card.appendChild(why);

      if (noQuota && s.activity) {
        const bits = [];
        if (s.activity.turns) {
          bits.push(`${s.activity.turns} turn${s.activity.turns === 1 ? '' : 's'} in the last 24h`);
          bits.push(`${fmtTokens(s.activity.inputTokens + s.activity.outputTokens)} tokens`);
        }
        if (s.lastActiveAt) bits.push(`last used ${agoText(Date.now() - s.lastActiveAt)}`);
        // Deliberately no dollar figure: the cost field is in "ticks" whose
        // scale is unverified, and a wrong one would be a confident wrong number.
        if (bits.length) card.appendChild(el('div', 'usage-note', bits.join(' · ')));
      }
      if (s.vendor === 'codex' && s.home) {
        // A duplicate is signed in — it just needs a DIFFERENT account, so the
        // affordance is re-auth, not sign-in.
        const connect = seatConnect(s);
        card.appendChild(connect ? connectRow(s, { reauth: connect === 'reauth' }) : waitingHint());
      }
    } else {
      for (const w of s.windows) {
        const row = el('div', 'usage-row');
        const track = el('div', 'usage-track');
        const fill = el('div', 'usage-fill');
        // Everything in this panel measures what is LEFT, never what is spent.
        // Both directions used to appear here at once — an unlabelled "72%" on
        // the bar meaning spent, and "97% headroom" in the summary meaning
        // left — which put the conversion in the reader's head and got a seat
        // read as empty when it was untouched. One direction, stated in words.
        const left = windowLeft(w);
        fill.style.width = `${left}%`;
        // Tinting is by pressure, not by vendor: the colour has to mean the
        // same thing on every gauge or it stops being readable at a glance.
        fill.dataset.level = pressure(left);
        track.appendChild(fill);
        row.appendChild(el('span', 'usage-pct', `${Math.round(left)}% left`));
        row.appendChild(track);
        const lbl = el('span', 'usage-label', w.label);
        if (w.resetsAt) lbl.appendChild(el('span', 'usage-reset', ` resets in ${untilText(w.resetsAt)}`));
        row.appendChild(lbl);
        card.appendChild(row);
      }
      // Argon's weekly limit is its own pool on Pro plans: shown, but no gauge,
      // since it neither ranks the seat nor times its pause.
      for (const w of s.extraWindows || []) {
        const line = el('div', 'usage-note usage-extra-window', `${w.label}: ${Math.round(windowLeft(w))}% left`);
        if (w.resetsAt) line.appendChild(el('span', 'usage-reset', ` · resets in ${untilText(w.resetsAt)}`));
        card.appendChild(line);
      }
      const notes = [];
      if (s.credits?.hasCredits) {
        notes.push(`credits ${s.credits.unlimited ? 'unlimited'
          : (s.credits.balance == null ? 'available' : s.credits.balance)}`);
      }
      if (s.extraUsage?.enabled) {
        notes.push(`extra usage ${s.extraUsage.usedCredits}/${s.extraUsage.monthlyLimit} ${s.extraUsage.currency}`);
      }
      // A reading is only as good as its age. Codex readings come from the last
      // turn that ran, so an idle seat's number can be hours old and still true.
      // A held-over reading must say so, or a stale number looks current.
      if (s.staleReason) notes.push(`${s.staleReason} — showing the last good reading`);
      if (s.stale && s.observedAt) {
        const stale = el('div', 'usage-stale',
          `as of ${agoText(Date.now() - s.observedAt)} — not current. Run a turn on this account to refresh it.`);
        card.appendChild(stale);
      }
      if (s.expiredWindows) notes.push(`${s.expiredWindows} window(s) hidden — already reset`);
      if (s.readingAge != null && s.readingAge > 5 * 60_000) notes.push(`read ${agoText(s.readingAge)}`);
      else if (s.observedAt && Date.now() - s.observedAt > 30 * 60_000) {
        notes.push(`last recorded turn ${agoText(Date.now() - s.observedAt)}`);
      }
      if (notes.length) card.appendChild(el('div', 'usage-note', notes.join(' · ')));
    }
    // Both notices live at CARD level, not inside the not-ok branch. A seat
    // parked in the shared folder is usually reading perfectly well — that is
    // exactly the state the offer is for — and an account change that already
    // has a reading would otherwise be invisible.
    if (s.sharedHome) card.appendChild(sharedHomeNotice(s));
    if (s.accountChanged) card.appendChild(accountChangedNotice());
    if (paused) card.appendChild(pauseRow(s, paused));

    box.appendChild(card);
  }
  if (u.cursor) box.appendChild(cursorUsageCard(u.cursor));
  box.appendChild(el('div', 'scope-sub',
    'Pause an account when it runs low: every role skips its models and uses its next one, until the account resets or you resume it.'));

  box.appendChild(el('div', 'scope-sub',
    'Codex usage is read live from its logs. Refresh reads Claude’s usage in a separate process, so the studio never touches your sign-in.'));
  c.appendChild(box);
  revealUsageFocus(box);
}

/**
 * Arriving from Home's Connect or Add account: show that seat, or the Add
 * form, and put focus on its first control. The flow itself runs here —
 * connectRow polls only while this view is open.
 */
function revealUsageFocus(box) {
  const want = S.usageFocus;
  S.usageFocus = null;
  if (!want) return;
  if (want.add) {
    const input = box.querySelector('.usage-add-label');
    input?.scrollIntoView?.({ block: 'center' });
    return input?.focus();
  }
  const card = [...box.querySelectorAll('.usage-seat')].find((x) => x.dataset.seat === want.seat);
  if (!card) return;
  card.classList.add('usage-seat-focus');
  card.scrollIntoView?.({ block: 'center' });
  card.querySelector('.usage-hint .btn')?.focus();
}

/* ── Home view ───────────────────────────────────────────────────────── */

/**
 * Where to start: what is connected, how much is left, and what needs you.
 *
 * Each card calls the existing route it needs and paints on its own — a slow
 * or failing source shows a spinner or "unavailable" on its card and nowhere
 * else. There is no aggregate endpoint. The memory index and `wclean` are the
 * slow ones, so they start after first paint. What the cards say is decided
 * in home.js; this paints it.
 */
const HOME = {
  src: {},             // source id -> { state, data, error }
  inflight: {},        // source id -> its pending request, shared by re-renders
  refreshing: false,   // Refresh usage is in flight (the button shows it, across re-renders)
  refreshNote: null,   // why the last Refresh usage did not refresh, shown in the card
  refreshBtn: null,
  settledAt: 0,        // when every source of the last full load answered
  gen: 0,              // bumped by every render and by setup's Finish: an answer for an older one is dropped
  body: {},            // card id -> its body element, for the current render
  timing: null,        // { painted, settled } ms since page start, first load only
};
const HOME_ROUTES = {
  usage: '/api/usage', models: '/api/models', context: '/api/context',
  trash: '/api/trash', clis: '/api/setup/clis', roots: '/api/roots',
  memory: '/api/memory', worktrees: '/api/worktree',
};
const HOME_SLOW = new Set(['memory', 'worktrees']);
const HOME_CARDS_OF = {
  usage: ['accounts', 'clis'], clis: ['clis', 'attention'], roots: ['folders'], trash: ['recent'],
  models: ['attention'], memory: ['attention'], worktrees: ['attention'], context: ['attention'],
};
/** Revisiting Home within this long repaints what it has rather than asking again. */
const HOME_FRESH_MS = 30_000;

function renderHome(c) {
  HOME.gen++;
  const box = el('div', 'home');

  const accounts = homeCard('accounts', 'Accounts & usage');
  const addBtn = el('button', 'btn ghost', 'Add account');
  addBtn.onclick = () => goUsage({ add: true });
  const usageBtn = el('button', 'btn ghost', 'Open Usage');
  usageBtn.onclick = () => goUsage(null);
  const refreshUsageBtn = el('button', 'btn ghost home-refresh-usage');
  HOME.refreshBtn = refreshUsageBtn;
  paintRefreshButton();
  refreshUsageBtn.onclick = homeRefreshUsage;
  accounts.tools.append(refreshUsageBtn, addBtn, usageBtn);

  const attention = homeCard('attention', 'Needs attention');
  const refresh = el('button', 'btn ghost', 'Refresh');
  refresh.onclick = () => { HOME.settledAt = 0; renderContent(); };
  attention.tools.appendChild(refresh);

  const clis = homeCard('clis', 'CLIs');
  const recent = homeCard('recent', 'Recent');
  const trashBtn = el('button', 'btn ghost', 'Open Trash');
  trashBtn.onclick = () => openTrash();
  recent.tools.appendChild(trashBtn);

  // One line for the folders, and the way back into setup.
  const folders = el('div', 'home-folders');
  folders.setAttribute('aria-live', 'polite');
  box.appendChild(folders);
  box.appendChild(accounts.card);
  const grid = el('div', 'home-grid');
  const side = el('div', 'home-col');
  side.append(clis.card, recent.card);
  grid.append(attention.card, side);
  box.appendChild(grid);
  c.appendChild(box);

  HOME.body = { folders, accounts: accounts.body, attention: attention.body, clis: clis.body, recent: recent.body };
  paintHome(Object.keys(HOME.body));
  if (!HOME.timing) HOME.timing = { painted: Math.round(performance.now()), settled: null };

  if (HOME.settledAt && Date.now() - HOME.settledAt < HOME_FRESH_MS) return;
  loadHome();
}

/** "Needs you: N" beside the Home title — what Needs attention lists, hidden at zero. */
function homeNeedsChip() {
  const n = attentionModel(HOME.src).items.length;
  return n ? el('span', 'home-needs', `Needs you: ${n}`) : null;
}

function homeCard(id, title) {
  const card = el('section', `home-card home-${id}`);
  card.setAttribute('aria-labelledby', `home-${id}-title`);
  const head = el('div', 'home-card-head');
  const h = el('h2', 'home-card-title', title);
  h.id = `home-${id}-title`;
  const tools = el('div', 'home-card-tools');
  head.append(h, tools);
  const body = el('div', 'home-card-body');
  body.setAttribute('aria-live', 'polite');
  card.append(head, body);
  return { card, tools, body };
}

/**
 * Ask every source, fast ones now and slow ones once the page has painted.
 * A source keeps its last answer on screen until the new one lands, and an
 * answer that lands after you left Home is dropped rather than painted — as
 * is one for an earlier visit (HOME.gen): a request from before setup's
 * Finish must never paint over what Finish made true.
 */
function loadHome() {
  const gen = HOME.gen;
  const mine = () => S.view === 'home' && HOME.gen === gen;
  // After first paint — or after 50 ms if no frame comes, since a background
  // tab runs none. Whichever is first; the promise settles once either way.
  const afterPaint = new Promise((r) => {
    requestAnimationFrame(() => setTimeout(r, 0));
    setTimeout(r, 50);
  });
  const ask = (id) => {
    if (!HOME.src[id]) HOME.src[id] = { state: 'loading' };
    const start = HOME_SLOW.has(id) ? afterPaint : Promise.resolve();
    return start.then(() => {
      if (!mine()) return false;
      if (!HOME.inflight[id]) {
        const req = api('GET', HOME_ROUTES[id])
          .then(homeSource, (e) => ({ state: 'error', error: e.message }))
          .finally(() => { if (HOME.inflight[id] === req) HOME.inflight[id] = null; });
        req.refreshGen = USAGE_REFRESH.gen;
        HOME.inflight[id] = req;
      }
      const req = HOME.inflight[id];
      return req.then((res) => {
        if (!mine()) return false;
        // A usage reading asked for before the last Refresh landed is older than what it painted.
        if (id === 'usage' && req.refreshGen !== USAGE_REFRESH.gen) return true;
        HOME.src[id] = res;
        if (id === 'models' && res.state === 'ok') paintModelsBadge(res.data.pending || 0);
        paintHome(HOME_CARDS_OF[id]);
        return true;
      });
    });
  };
  // Recent's history line is the registry's, so "all loaded" waits for it too.
  const history = registryReady.then(() => mine());
  Promise.all([...Object.keys(HOME_ROUTES).map(ask), history]).then((stored) => {
    if (!stored.every(Boolean)) return;
    HOME.settledAt = Date.now();
    if (HOME.timing && HOME.timing.settled == null) HOME.timing.settled = Math.round(performance.now());
  });
}

function paintHome(cards) {
  if (S.view !== 'home') return;
  const painters = { folders: paintFolderLine, accounts: paintAccounts, attention: paintAttention, clis: paintClis, recent: paintRecent };
  for (const id of new Set(cards)) {
    const body = HOME.body[id];
    if (!body) continue;
    body.innerHTML = '';
    painters[id](body);
  }
}

const homeLoading = (text) => {
  const row = el('div', 'home-state');
  row.appendChild(el('span', 'spinner'));
  row.appendChild(el('span', null, text));
  return row;
};
const homeFailed = (label, error) => {
  const row = el('div', 'home-state home-failed');
  row.appendChild(el('span', 'home-dash', '—'));
  row.appendChild(el('span', null, `${label} unavailable${error ? `: ${error}` : ''}`));
  return row;
};

/** Home's Connect and Add account go to Usage, which runs the flow. */
function goUsage(focus) {
  if (!confirmDiscard()) return;
  S.usageFocus = focus;
  if (focus?.add) S.usageAdding = true;
  openUsage();
}

function homeAction(action) {
  if (!confirmDiscard()) return;
  if (action.view === 'memory' && action.tab) MV.tab = action.tab;
  // Setup opens on the step its hash names.
  if (action.view === 'setup') window.history.replaceState(null, '', `#setup&step=${action.step || 'clis'}`);
  viewById(action.view).open();
}

function paintRefreshButton() {
  const b = HOME.refreshBtn;
  if (!b) return;
  b.innerHTML = '';
  if (HOME.refreshing) b.appendChild(el('span', 'spinner'));
  b.appendChild(document.createTextNode(HOME.refreshing ? 'Refreshing…' : 'Refresh usage'));
  b.disabled = HOME.refreshing;
  b.setAttribute('aria-busy', HOME.refreshing ? 'true' : 'false');
}

/**
 * Home's Refresh usage: one request per click (a click while busy does
 * nothing), the card repainted from the answer, and any failure — the
 * server's "not fresh", an HTTP error, or the client timeout — said in the
 * card, never a spinner left turning.
 */
async function homeRefreshUsage() {
  if (HOME.refreshing) return;
  HOME.refreshing = true;
  HOME.refreshNote = null;
  paintRefreshButton();
  paintHome(['accounts']);
  const r = await refreshUsage();
  HOME.refreshing = false;
  HOME.refreshNote = r.ok ? null : `Not refreshed: ${r.error}.${r.data ? ' Showing the last stored reading.' : ''}`;
  paintRefreshButton();
  paintHome(HOME_CARDS_OF.usage);
}

function paintAccounts(body) {
  if (HOME.refreshNote) {
    const n = el('div', 'home-state home-failed home-refresh-note');
    n.setAttribute('role', 'alert');
    n.appendChild(el('span', null, HOME.refreshNote));
    body.appendChild(n);
  }
  const src = HOME.src.usage;
  if (!src || src.state === 'loading') return body.appendChild(homeLoading('Reading usage…'));
  if (src.state === 'error') return body.appendChild(homeFailed('Usage', src.error));
  const { route, rows } = accountsModel(src.data);
  if (!rows.length) {
    const empty = el('div', 'home-state');
    empty.appendChild(el('span', null, 'No subscriptions tracked yet.'));
    const add = el('button', 'btn', 'Add account');
    add.onclick = () => goUsage({ add: true });
    empty.appendChild(add);
    return body.appendChild(empty);
  }

  const head = el('div', 'home-route');
  if (route) {
    head.appendChild(el('span', 'usage-route-label', 'Next task goes to'));
    head.appendChild(el('span', 'home-route-seat', route.seat.label));
    head.appendChild(el('span', 'usage-route-pct', `${route.left}% left`));
  } else {
    head.appendChild(el('span', 'usage-route-label', 'No account reports room left'));
  }
  body.appendChild(head);

  for (const r of rows) {
    const row = el('div', 'home-seat');
    row.dataset.seat = r.id;
    const who = el('div', 'home-seat-who');
    who.appendChild(el('div', 'home-seat-name', r.label));
    if (r.meta) who.appendChild(el('div', 'home-seat-meta', r.meta));
    row.appendChild(who);

    const read = el('div', 'home-seat-read');
    if (r.state.kind === 'reading') {
      if (!r.windows.length) read.appendChild(el('span', 'home-muted', 'connected · no quota windows reported'));
      // Every window, one compact row each: % left, a thin bar, its label and reset (Usage has the full page).
      for (const w of r.windows) {
        const win = el('div', 'home-win');
        const pct = el('span', 'usage-pct', `${w.left}% left`);
        pct.dataset.level = w.level;
        win.appendChild(pct);
        const track = el('div', 'usage-track home-track');
        const fill = el('div', 'usage-fill');
        fill.style.width = `${w.left}%`;
        fill.dataset.level = w.level;
        track.appendChild(fill);
        win.appendChild(track);
        const lbl = el('span', 'usage-label', w.label);
        if (w.resetsAt) lbl.appendChild(el('span', 'usage-reset', ` · resets in ${untilText(w.resetsAt)}`));
        win.appendChild(lbl);
        read.appendChild(win);
      }
      if (r.stale) {
        read.appendChild(el('div', 'usage-stale',
          `as of ${r.observedAt ? agoText(Date.now() - r.observedAt) : 'an earlier reading'} — not current`));
      }
    } else {
      const line = el('div', 'home-seat-state');
      const tag = el('span', 'usage-offline-tag', r.state.tag);
      if (r.state.tone) tag.classList.add(r.state.tone);
      line.appendChild(tag);
      if (r.reason) line.appendChild(el('span', 'home-muted', r.reason));
      read.appendChild(line);
    }
    row.appendChild(read);

    const act = el('div', 'home-seat-act');
    if (r.connect) {
      const b = el('button', 'btn', r.connect === 'reauth' ? 'Sign in again' : 'Connect');
      b.title = 'Opens this account in Usage, where the sign-in runs';
      b.onclick = () => goUsage({ seat: r.id });
      act.appendChild(b);
    }
    row.appendChild(act);
    body.appendChild(row);
  }
}

function paintAttention(body) {
  const m = attentionModel(HOME.src);
  // The top few by consequence, then the rest behind "Show all N" (C2).
  const all = rankAttention(m.items);
  const shown = HOME.attentionAll ? all : all.slice(0, ATTENTION_TOP);
  for (const it of shown) {
    const row = el('div', `home-item ${it.kind}`);
    row.appendChild(el('span', 'home-item-dot'));
    row.appendChild(el('span', 'home-item-text', it.text));
    const b = el('button', 'btn ghost home-item-btn', it.action.label);
    b.onclick = () => homeAction(it.action);
    row.appendChild(b);
    body.appendChild(row);
  }
  if (all.length > ATTENTION_TOP) {
    const more = el('button', 'btn ghost home-attn-more', HOME.attentionAll ? 'Show fewer' : `Show all ${all.length}`);
    more.setAttribute('aria-expanded', String(!!HOME.attentionAll));
    more.onclick = () => { HOME.attentionAll = !HOME.attentionAll; paintHome(['attention']); HOME.body.attention?.querySelector('.home-attn-more')?.focus(); };
    body.appendChild(more);
  }
  for (const p of m.partial) {
    const row = el('div', 'home-state home-failed');
    row.appendChild(el('span', 'home-dash', '—'));
    row.appendChild(el('span', null, `${p.label}: ${p.text}`));
    body.appendChild(row);
  }
  for (const f of m.failed) body.appendChild(homeFailed(f.label, f.error));
  if (m.loading.length) body.appendChild(homeLoading(`Checking ${m.loading.map((x) => x.label.toLowerCase()).join(', ')}…`));
  if (m.clear) {
    const ok = el('div', 'home-clear');
    ok.appendChild(el('div', 'home-clear-title', 'Nothing needs you.'));
    ok.appendChild(el('div', 'home-muted', m.quiet.length
      ? 'Everything installed was checked: models, memory, worktrees and context.'
      : 'Models, memory, worktrees and context all checked.'));
    body.appendChild(ok);
  }
  for (const q of m.quiet) body.appendChild(el('div', 'home-muted home-pad home-quiet', q.text));
  renderTopbar();
}

function paintFolderLine(body) {
  const r = HOME.src.roots;
  if (!r || r.state === 'loading') body.appendChild(el('span', 'home-muted', 'Project folders: …'));
  else if (r.state === 'error') body.appendChild(el('span', 'home-muted', `Project folders unavailable: ${r.error}`));
  else body.appendChild(el('span', 'home-folders-count', folderCountText(r.data)));
  const open = el('button', 'btn ghost', 'Project folders');
  open.onclick = () => homeAction({ view: 'setup', step: 'folders' });
  const again = el('button', 'btn ghost', 'Run setup again');
  again.onclick = () => homeAction({ view: 'setup' });
  body.append(open, again);
}

function paintClis(body) {
  const src = HOME.src.clis;
  const rows = clisCardModel(src?.state === 'ok' ? src.data : null);
  if (!src || src.state === 'loading') body.appendChild(homeLoading('Detecting CLIs…'));
  else if (src.state === 'error') body.appendChild(homeFailed('Detection', src.error));
  for (const r of rows) {
    const row = el('div', 'home-cli');
    row.dataset.cli = r.id;
    const top = el('div', 'home-cli-top');
    top.appendChild(el('span', 'home-cli-name', r.label));
    top.appendChild(el('span', `home-chip ${r.installed ? 'ok' : 'warn'}`, r.installed ? 'installed' : 'not installed'));
    row.appendChild(top);
    row.appendChild(el('div', 'home-muted', r.installed ? `${r.version} · sign-in: ${r.signIn}` : 'install it from setup'));
    body.appendChild(row);
  }

  const { codex } = cliModel(null, HOME.src.usage);
  const row = el('div', 'home-cli');
  const top = el('div', 'home-cli-top');
  top.appendChild(el('span', 'home-cli-name', 'Codex accounts'));
  row.appendChild(top);
  if (codex.state === 'loading') row.appendChild(homeLoading('from Usage…'));
  else if (codex.state === 'error') row.appendChild(homeFailed('Usage', codex.error));
  else if (!codex.seats) row.appendChild(el('div', 'home-muted', 'no Codex account tracked in Usage'));
  else {
    top.appendChild(el('span', `home-chip ${codex.signIn ? 'warn' : 'ok'}`, codex.signIn ? 'needs sign-in' : 'signed in'));
    row.appendChild(el('div', 'home-muted',
      `${plural(codex.seats, 'account')} in Usage · ${codex.reading} reading` +
      (codex.signIn ? ` · ${codex.signIn} to sign in` : '')));
    if (codex.signIn) {
      const fix = el('button', 'btn ghost home-item-btn', 'Sign in from Usage');
      fix.onclick = () => goUsage(null);
      top.appendChild(fix);
    }
  }
  body.appendChild(row);
  // Codex's accounts read their own folders' logs: they report usage with or without the CLI.
  const codexCli = rows.find((r) => r.id === 'codex');
  if (codexCli && !codexCli.installed && codex.reading) {
    body.appendChild(el('div', 'home-muted home-pad', 'Codex isn’t installed here, but these accounts still report usage from their Codex folders.'));
  }
  const again = el('button', 'btn ghost home-item-btn', 'Check in setup');
  again.onclick = () => homeAction({ view: 'setup' });
  const foot = el('div', 'home-foot', 'Installed CLIs, their versions and sign-in, as setup checks them. ');
  foot.appendChild(again);
  body.appendChild(foot);
}

function paintRecent(body) {
  const t = HOME.src.trash;
  const hist = S.registry?.history ?? null;
  const m = recentModel(t?.state === 'ok' ? t.data : null, hist);

  const last = el('div', 'home-recent-last');
  if (!S.registry && S.registryFailed) last.appendChild(homeFailed('History', S.registryFailed));
  else if (!S.registry) last.appendChild(homeLoading('Reading history…'));
  else if (!m.last) last.appendChild(el('span', 'home-muted', 'No versions recorded yet.'));
  else {
    last.appendChild(el('div', 'home-recent-subject', m.last.subject || '(no message)'));
    last.appendChild(el('div', 'home-muted',
      `last version ${m.last.at ? agoText(Date.now() - m.last.at) : ''} · ${m.last.commits} kept`));
  }
  body.appendChild(last);

  body.appendChild(el('div', 'home-sub', 'Recently trashed'));
  if (!t || t.state === 'loading') return body.appendChild(homeLoading('Reading trash…'));
  if (t.state === 'error') return body.appendChild(homeFailed('Trash', t.error));
  if (!m.trash.length) return body.appendChild(el('div', 'home-muted home-pad', 'Trash is empty.'));
  for (const it of m.trash) {
    const row = el('div', 'home-trash');
    row.appendChild(el('span', 'home-trash-path', it.display));
    row.appendChild(el('span', 'home-muted', agoText(Date.now() - new Date(it.deletedAt).getTime())));
    body.appendChild(row);
  }
  if (m.more) body.appendChild(el('div', 'home-muted home-pad', `and ${m.more} more in Trash`));
}

/* ── MCP view ────────────────────────────────────────────────────────── */
async function openMcp() {
  if (!enterTools('mcp')) return;

  const c = $('content');
  c.innerHTML = '<div class="scope"><div class="scope-sub"><span class="spinner"></span> reading MCP config…</div></div>';
  let m;
  try { m = await api('GET', '/api/mcp'); }
  catch (e) {
    if (S.view !== 'tools' || TL.section !== 'mcp') return;
    c.innerHTML = '';
    c.appendChild(toolsHead());
    c.appendChild(el('div', 'scope')).appendChild(el('div', 'scope-sub', e.message));
    return;
  }
  if (S.view !== 'tools' || TL.section !== 'mcp') return;

  c.innerHTML = '';
  c.appendChild(toolsHead());
  const box = el('div', 'scope');
  const editable = S.registry.groups.find((g) => g.id === 'mcp');
  // The route could not read ~/.claude.json: that is what to say — never "none are configured" (f1).
  const unreadable = /^Could not read/.test(m.note || '');
  // Nothing anywhere: one empty state, said once — what MCP servers are, and where to add one (C3).
  if (!unreadable && !m.global.length && !m.codex.length && !editable?.entries?.length) {
    const empty = el('div', 'mcp-empty');
    empty.appendChild(el('p', null, 'MCP servers give your CLIs extra tools, such as a database or a browser. None are configured yet.'));
    const how = el('p', 'scope-note');
    how.append('Add one with ', el('code', null, 'claude mcp add'), ' or ', el('code', null, 'codex mcp add'), ', or in a project’s ', el('code', null, '.mcp.json'), '.');
    empty.appendChild(how);
    box.appendChild(empty);
    c.appendChild(box);
    return;
  }
  if (unreadable) box.appendChild(el('div', 'notice error mcp-read-error', m.note));
  else if (m.note && !/^No MCP servers/.test(m.note)) box.appendChild(el('div', 'scope-sub', m.note));

  const section = (title, rows, empty) => {
    box.appendChild(el('p', 'assist-label', title));
    if (!rows.length) { box.appendChild(el('div', 'scope-sub', empty)); return; }
    for (const s of rows) {
      const row = el('div', 'scope-item');
      row.appendChild(el('div', 'scope-rank', s.name.slice(0, 2).toUpperCase()));
      const body = el('div', 'scope-body');
      body.appendChild(el('div', 'scope-path', s.name));
      const bits = [s.scope, s.transport, s.target].filter(Boolean);
      body.appendChild(el('div', 'scope-note', bits.join(' · ')));
      row.appendChild(body);
      box.appendChild(row);
    }
  };

  section('Claude Code — read-only', m.global, unreadable ? 'Not read — see the error above.' : 'None configured.');
  section('Codex', m.codex, 'None configured.');

  if (editable) {
    box.appendChild(el('p', 'assist-label', 'Project .mcp.json — editable'));
    for (const e of editable.entries) {
      const row = el('div', 'scope-item');
      row.appendChild(el('div', 'scope-rank', '{ }'));
      const body = el('div', 'scope-body');
      body.appendChild(el('div', 'scope-path', e.display));
      body.appendChild(el('div', 'scope-note', e.description || ''));
      row.appendChild(body);
      const open = el('button', 'btn ghost scope-open', 'Open');
      open.dataset.path = e.primary || e.files[0]?.path || '';
      open.onclick = () => openEntry(e);
      row.appendChild(open);
      box.appendChild(row);
    }
  }
  c.appendChild(box);
}

/* ── Models view ─────────────────────────────────────────────────────── */
/**
 * Every registry family, where its id comes from and where it is used, and
 * what the CLIs' own catalogs say about it. The studio proposes; nothing is
 * applied until you press a button.
 */
const M = {
  open: new Set(), where: {}, drafts: {}, sidecars: [], data: null,
  // Roles, flavor and Describe (GET /api/models/roles). Drafts survive repaints.
  roles: null, rolesError: null, roleOpen: new Set(), roleDrafts: {}, flavorDrafts: {}, adding: false,
  // Model ids: null follows the alerts (open while any wait); a click pins it. Cards being edited, and cards showing Used by.
  flavorOpen: new Set(),
  // A failed save's message, by the form that sent it (a family, or a role's draft key).
  writeErrors: {},
  describe: { text: '', busy: false, error: null, proposal: null },
  // The model guide block per target (GET /api/model-guide), and any open proposal by target key.
  guide: null, guideError: null, guideProposals: Object.create(null), guideAdding: false,
  agreement: null, agreementProposals: Object.create(null),
  // Targets whose update is under review at the top of Models (the banner's "Review and update").
  guideTop: new Set(),
};

function paintModelsBadge(n) {
  S.badges.models = n || 0;
  syncNav();
}

async function openModels() {
  if (!confirmDiscard()) return;
  S.view = 'models';
  leaveEditor();
  // #models&role=<name> (Packs' "not set — choose" line) lands on that role's row with its editor open.
  let want = null;
  try { want = decodeURIComponent(/[&]role=([^&]+)/.exec(location.hash)?.[1] || '') || null; } catch { /* a malformed link opens Models plainly */ }
  const template = new URLSearchParams(location.hash.split('&').slice(1).join('&')).get('template');
  window.history.replaceState(null, '', '#models');
  renderSidebar(); renderTopbar(); renderTabs(); renderStatus();
  $('filebar').hidden = true;
  $('content').innerHTML = '<div class="scope"><div class="scope-sub"><span class="spinner"></span> reading model catalogs…</div></div>';
  M.roles = null;
  await paintModels(() => api('GET', '/api/models'));
  await loadRoles();
  if (want && S.view === 'models' && M.roles?.roles?.some((r) => r.name === want)) {
    M.roleOpen.add(want);
    paintModels();
    const row = [...$('content').querySelectorAll('.roles-row')].find((r) => r.dataset.role === want);
    row?.scrollIntoView?.({ block: 'center' });
    row?.focus();
  }
  if (template && S.view === 'models') {
    const target = guideByKey(template);
    if (target?.canTemplate && (!M.guide.rolesError || target.viaClaude) && !M.guideProposals[template]) {
      await proposeGuide(template, 'template');
    }
    if (S.view !== 'models') return;
    const row = [...$('content').querySelectorAll('.guide-row')].find((r) => r.dataset.target === template);
    row?.scrollIntoView?.({ block: 'center' });
    row?.querySelector('.guide-accept, .guide-template')?.focus();
  }
}

/**
 * Roles and flavor, read on their own: a slow catalog never holds them up, nor
 * they it. The model guide's status comes with them — every roles write ends
 * here, and a write can leave a guide out of date.
 */
async function loadRoles() {
  const [roles, guide, packs, agreement] = await Promise.allSettled([
    api('GET', '/api/models/roles'), api('GET', '/api/model-guide'), api('GET', '/api/packs'), api('GET', '/api/agreement'),
  ]);
  if (roles.status === 'fulfilled') { M.roles = roles.value; M.rolesError = null; } else M.rolesError = roles.reason.message;
  setGuide(guide);
  M.agreement = agreement.status === 'fulfilled' ? agreement.value : null;
  // The packs' workflows, for each role row's "Steps:" line; without them the line is simply left out.
  M.packs = packs.status === 'fulfilled' ? packs.value : null;
  if (S.view === 'models' && M.data) paintModels();
}

/** Model ids say which role, flavor or pause holds a family: read them again after a roles write. Painted by loadRoles. */
async function reloadModelRows() {
  try { M.data = await api('GET', '/api/models'); paintModelsBadge(M.data.pending); } catch { /* the rows keep their last read */ }
}

function setGuide(r) {
  if (r.status === 'fulfilled') { M.guide = r.value; M.guideError = null; } else M.guideError = r.reason.message;
}

async function loadGuide() {
  const [guide, agreement] = await Promise.allSettled([api('GET', '/api/model-guide'), api('GET', '/api/agreement')]);
  setGuide(guide);
  M.agreement = agreement.status === 'fulfilled' ? agreement.value : null;
  if (S.view === 'models' && M.data) paintModels();
}

async function paintModels(load) {
  const c = $('content');
  let m;
  try { m = load ? await load() : M.data; }
  catch (e) { c.innerHTML = `<div class="scope"><div class="scope-sub">${esc(e.message)}</div></div>`; return; }
  if (S.view !== 'models') return;
  M.data = m;
  paintModelsBadge(m.pending);

  c.innerHTML = '';
  const box = el('div', 'scope models');
  const head = el('div', 'usage-head');
  head.appendChild(pageHeading('Models'));
  box.appendChild(head);

  if (m.registryError) {
    const n = el('div', 'notice error models-error');
    n.appendChild(el('div', null, 'The model registry file is invalid. Defaults are in use, and edits are refused until it is fixed:'));
    n.appendChild(el('div', 'models-error-text', m.registryError));
    box.appendChild(n);
  }
  if (m.familiesError) {
    const n = el('div', 'notice error models-error');
    n.appendChild(el('div', null, 'families.json is invalid. The families synced from the model lists are left out, and syncing, changing or removing one is refused until it is fixed:'));
    n.appendChild(el('div', 'models-error-text', m.familiesError));
    box.appendChild(n);
  }
  const hidden = Object.entries(m.familiesHidden || {});
  if (hidden.length) {
    const n = el('div', 'notice warn models-error');
    n.appendChild(el('div', null, 'families.json has entries this ACS cannot use; a role, flavor or pause naming one is refused:'));
    for (const [name, why] of hidden) n.appendChild(el('div', 'models-error-text', `${name}: ${why}`));
    box.appendChild(n);
  }
  // The out-of-date guide leads the page: one banner, and the review right under it (no scrolling down).
  const stale = guideStrip();
  if (stale) box.appendChild(stale);
  const review = guideReviewTop();
  if (review) box.appendChild(review);
  if (M.roles?.resolverStale) {
    const b = el('div', 'models-resolver-stale', 'Your installed model-id is older than this version of ACS. Run: acs install-model-id');
    b.setAttribute('role', 'status');
    box.appendChild(b);
  }

  box.appendChild(rolesSection());
  box.appendChild(describeSection());
  box.appendChild(familiesSection());
  box.appendChild(idsSection(m));
  box.appendChild(guideSection());
  box.appendChild(scriptsNote());
  c.appendChild(box);
}

/** Alerts not yet dismissed, across every family. */
const liveAlerts = (m) => m.rows.reduce((n, r) => n + r.alerts.filter((a) => !a.dismissed).length, 0);

/**
 * The family → id table, always shown (no folds): it is short, and its header counts the alerts so one is
 * never missed.
 */
function idsSection(m) {
  const sec = el('div', 'models-ids');
  const alerts = liveAlerts(m);
  const head = el('div', 'models-section-head');
  const title = el('h3', 'models-subhead ids-title');
  title.appendChild(el('span', 'models-subhead-text', 'Model ids'));
  if (alerts) title.appendChild(el('span', 'ids-count', `${alerts} alert${alerts === 1 ? '' : 's'}`));
  head.appendChild(title);
  const check = el('button', 'btn ghost ids-check', 'Check now');
  check.onclick = async () => {
    check.disabled = true; check.textContent = 'Checking…';
    await paintModels(() => api('POST', '/api/models/check'));
    // A sync can add a family: the Assist picker, the role editor and Your models read the registry too.
    await refreshRegistry().catch(() => {});
    await loadRoles();
  };
  head.appendChild(check);
  sec.appendChild(head);
  sec.appendChild(el('div', 'scope-sub models-roles-sub',
    `The exact model id each name points to, from each CLI's own model list. Check now asks Codex to refresh its list and Antigravity for its models first; it uses no tokens. Checked ${agoText(Date.now() - m.checkedAt)}` +
    (m.claudeVersion ? ` · Claude Code ${m.claudeVersion.split(' ')[0]}` : '') + '.'));

  const cats = el('div', 'models-catalogs');
  for (const cat of m.catalogs) {
    const line = el('div', `models-catalog${cat.note ? (cat.ok ? ' stale' : ' missing') : ''}`);
    line.appendChild(el('span', 'models-catalog-name', cat.label));
    line.appendChild(el('span', null, cat.note ||
      `${cat.count} models${cat.names?.length ? `: ${cat.names.join(', ')}` : ''} · fetched ${agoText(Date.now() - cat.fetchedAt)}`));
    cats.appendChild(line);
    if (cat.disagree) cats.appendChild(el('div', 'models-catalog stale', cat.disagree));
    if (cat.refreshNote) cats.appendChild(el('div', 'models-catalog stale', cat.refreshNote));
  }
  for (const line of syncLines(m)) cats.appendChild(line);
  sec.appendChild(cats);
  if (M.sidecars.length) sec.appendChild(sidecarStrip());

  const table = el('table', 'models-table');
  const thead = el('thead');
  const hr = el('tr');
  for (const h of ['Name', 'Current id', 'Vendor’s name', 'Set by', 'Alerts']) hr.appendChild(el('th', null, h));
  thead.appendChild(hr);
  table.appendChild(thead);
  const tbody = el('tbody');
  for (const r of m.rows) {
    const tr = el('tr', `models-row${M.open.has(r.family) ? ' open' : ''}`);
    tr.dataset.family = r.family;
    tr.onclick = (e) => {
      if (e.target.closest('button')) return;
      if (M.open.has(r.family)) M.open.delete(r.family); else M.open.add(r.family);
      paintModels();
    };
    const fam = el('td', 'models-family');
    fam.appendChild(el('span', `item-dot ${vendorDot(r.vendor)}`));
    fam.appendChild(document.createTextNode(r.family));
    if (!r.track) { fam.appendChild(document.createTextNode(' ')); fam.appendChild(el('span', 'item-badge', 'pinned')); }
    tr.appendChild(fam);
    tr.appendChild(el('td', 'models-id', r.id));
    tr.appendChild(el('td', 'models-name', r.displayName || '—'));
    tr.appendChild(el('td', `models-source ${r.source}`, r.source === 'synced' ? (r.savedVersion ? `saved version of ${r.versionOf}` : `synced from ${listLabel(m, r.vendor)}`)
      : r.source === 'override' ? 'your override' : 'default'));
    const al = el('td', 'models-alerts');
    const live = r.alerts.filter((a) => !a.dismissed);
    if (!live.length) al.appendChild(el('span', 'models-none', r.alerts.length ? 'dismissed' : '—'));
    for (const a of live) al.appendChild(alertChip(r, a));
    tr.appendChild(al);
    tbody.appendChild(tr);
    if (M.open.has(r.family)) tbody.appendChild(modelDetail(r, m));
  }
  table.appendChild(tbody);
  sec.appendChild(scrollBox(table, 'Model ids'));
  return sec;
}

const vendorDot = (v) => (['claude', 'codex', 'grok', 'agy'].includes(v) ? v : 'unknown');

/** The catalog's own name for a vendor (Antigravity, Codex…), as the catalog lines above show it. */
const listLabel = (m, vendor) => m.catalogs.find((c) => c.vendor === vendor)?.label || vendor || 'its list';

/**
 * What the last check's sync did, under the catalog lines: the families it added or moved, and each word it left
 * out with why. Nothing when it did nothing.
 */
function syncLines(m) {
  const s = m.sync;
  if (!s) return [];
  const line = (cls, text) => {
    const l = el('div', `models-catalog${cls}`);
    l.appendChild(el('span', 'models-catalog-name', 'Sync'));
    l.appendChild(el('span', null, text));
    return l;
  };
  const out = [];
  if (s.error) out.push(line(' stale', s.error));
  const done = [
    ...s.added.map((a) => `added ${a.family} (${a.id}, from ${listLabel(m, a.vendor)})`),
    ...s.moved.map((x) => `moved ${x.family} to ${x.to}`),
  ];
  if (done.length) out.push(line(s.historyError ? ' stale' : '', `${done.join('; ')}.${s.historyError ? ` (history: ${s.historyError})` : ''}`));
  if (s.skipped.length) out.push(line('', `Not synced: ${s.skipped.map((x) => `${x.family} from ${listLabel(m, x.vendor)} (${x.why})`).join('; ')}.`));
  return out;
}

/** The one place the CLI is named: what skills and scripts call to read all of this. */
function scriptsNote() {
  const n = el('div', 'models-scripts');
  n.appendChild(el('p', 'assist-label', 'For skills and scripts'));
  n.appendChild(el('div', 'scope-note',
    `model-id --role <role> prints a role's model, id and effort; model-id --flavor <model> prints its briefing notes; model-id <model> prints its id.` +
    (M.roles?.userFile ? ` Roles and model notes are saved in ${M.roles.userFile}.` : '')));
  return n;
}

function alertChip(row, a) {
  const chip = el('div', `models-alert ${a.kind}`);
  const text = a.kind === 'update'
    ? `Newer: ${a.candidate}${a.displayName ? ` (${a.displayName})` : ''}`
    : a.kind === 'retiring'
      ? `Retiring${a.date ? ` ${new Date(a.date).toLocaleDateString()}` : ''}${a.candidate ? ` → ${a.candidate}` : ''}`
      : 'No longer offered by the CLI';
  chip.appendChild(el('span', 'models-alert-text', text));
  if (a.message) chip.title = a.message;
  if (a.reason) chip.appendChild(el('span', 'models-alert-why', a.reason));
  if (a.kind === 'update' && row.heldBy?.length) chip.appendChild(el('span', 'models-alert-why', `held by ${row.heldBy.join(', ')}, so it was not moved`));
  if (a.candidate) {
    const acc = el('button', 'btn ghost models-alert-btn', 'Accept');
    // A synced family's id lives in families.json, which a broken models.json does not touch.
    acc.disabled = !a.acceptable || (row.source !== 'synced' && !!M.data.registryError);
    acc.title = a.reason || `Set ${row.family} to ${a.candidate}`;
    acc.onclick = () => modelWrite('/api/models/accept', { family: row.family, key: a.key },
      `${row.family} is now ${a.candidate}.`);
    chip.appendChild(acc);
  }
  const dis = el('button', 'btn ghost models-alert-btn', 'Dismiss');
  dis.onclick = async () => {
    try { await api('POST', '/api/models/dismiss', { family: row.family, key: a.key }); }
    catch (e) { return notice('error', e.message, null, true); }
    await paintModels(() => api('GET', '/api/models'));
  };
  chip.appendChild(dis);
  return chip;
}

function modelDetail(r, m) {
  const tr = el('tr', 'models-detail');
  tr.dataset.family = r.family;
  const td = el('td');
  td.colSpan = 5;

  const edit = el('div', 'models-edit');
  const input = el('input', 'models-input');
  // Kept across repaints: where-used arriving mid-typing must not wipe the draft.
  input.value = M.drafts[r.family] ?? r.id;
  input.oninput = () => { M.drafts[r.family] = input.value; };
  input.spellcheck = false;
  input.setAttribute('aria-label', `${r.family} model id`);
  const save = el('button', 'btn primary', 'Save');
  const synced = r.source === 'synced';
  const list = listLabel(m, r.vendor);
  const refused = !synced && !!m.registryError;
  save.disabled = refused;
  const submit = () => {
    const id = input.value.trim();
    if (!ID_SHAPE.test(id)) return notice('error', `${id || '(empty)'} is not a valid model id — lowercase letters, digits, "." and "-", up to 64 characters.`);
    // A typed id pins a synced family (the server does it), or the next check could move it on.
    modelWrite('/api/models/set', { family: r.family, id }, synced ? `${r.family} is now ${id}, pinned. Unpin to follow ${list} again.` : `${r.family} is now ${id}.`);
  };
  save.onclick = submit;
  input.onkeydown = (e) => { if (e.key === 'Enter') submit(); };
  // A saved version keeps the version it was saved at: no typed id, and its name is on no list, so no Pin or Unpin.
  if (!r.savedVersion) {
    edit.appendChild(input);
    edit.appendChild(save);
  }
  if (r.savedVersion) {
    if (r.offered === false) {
      const remove = el('button', 'btn', 'Remove');
      remove.title = `Remove this saved version of ${r.versionOf} from families.json, the only file that changes. A role still using it must let go first`;
      remove.onclick = () => modelWrite('/api/models/remove', { family: r.family }, `${r.family} removed.`);
      edit.appendChild(remove);
    }
  } else if (synced) {
    const pinned = r.track === false;
    const pin = el('button', 'btn', pinned ? 'Unpin' : 'Pin');
    pin.title = pinned ? `Follow ${list}: the next check moves ${r.family} to its newest id when nothing holds it` : `Keep ${r.family} on ${r.id}`;
    pin.onclick = () => modelWrite('/api/models/pin', { family: r.family, pinned: !pinned },
      pinned ? `${r.family} follows ${list} again from the next check.` : `${r.family} is pinned to ${r.id}.`);
    edit.appendChild(pin);
    // Only once its list stops offering it: while it is offered, the next sync would add it straight back.
    if (r.offered === false) {
      const remove = el('button', 'btn', 'Remove');
      remove.title = `${list} no longer offers ${r.family}. Remove it from families.json, the only file that changes`;
      remove.onclick = () => modelWrite('/api/models/remove', { family: r.family }, `${r.family} removed.`);
      edit.appendChild(remove);
    }
  } else {
    const reset = el('button', 'btn', 'Reset to default');
    reset.disabled = refused || r.source !== 'override';
    reset.title = r.source === 'override' ? `Remove your override; the default is ${r.defaultId}` : 'Already the default';
    reset.onclick = () => modelWrite('/api/models/reset', { family: r.family }, `${r.family} is back to the default, ${r.defaultId}.`);
    edit.appendChild(reset);
  }
  td.appendChild(edit);
  if (refused) td.appendChild(el('div', 'scope-note', 'Edits are refused while the registry file is invalid.'));
  if (r.savedVersion) td.appendChild(el('div', 'scope-note models-version-hint', `For another version, save it from ${r.versionOf}'s row.`));
  if (r.versions?.length) td.appendChild(versionForm(r));

  for (const a of r.alerts.filter((x) => x.message)) td.appendChild(el('div', 'models-message', a.message));
  tr.appendChild(td);
  return tr;
}

/**
 * Save one known version of a family as its own entry, for a role to use; the family keeps its id. Offers the list's
 * versions with the default and current ids, defaulting to one that is neither current nor saved.
 */
function versionForm(r) {
  const box = el('div', 'models-edit models-version');
  const vKey = `version:${r.family}`, nKey = `name:${r.family}`;
  const sel = el('select', 'models-input roles-select models-version-id');
  sel.setAttribute('aria-label', `Version of ${r.family} to save`);
  for (const v of r.versions) {
    const marks = [v.id === r.id ? 'current' : '', v.id === r.defaultId ? 'default' : '', v.savedAs ? `saved as ${v.savedAs}` : ''].filter(Boolean);
    const opt = el('option', null, `${v.displayName || v.id} — ${v.id}${marks.length ? ` (${marks.join(', ')})` : ''}`);
    opt.value = v.id;
    opt.disabled = !!v.savedAs;
    sel.appendChild(opt);
  }
  const fresh = r.versions.find((v) => v.id !== r.id && !v.savedAs) || r.versions.find((v) => !v.savedAs);
  sel.value = M.drafts[vKey] ?? fresh?.id ?? '';
  sel.onchange = () => { M.drafts[vKey] = sel.value; };
  const name = el('input', 'models-input models-version-name');
  name.value = M.drafts[nKey] ?? r.suggestedName ?? '';
  name.placeholder = `${r.family}pinned`;
  name.spellcheck = false;
  name.setAttribute('aria-label', 'Name for the saved version');
  name.oninput = () => { M.drafts[nKey] = name.value; };
  const save = el('button', 'btn', 'Save as separate version');
  save.disabled = !fresh;
  save.onclick = () => {
    const id = sel.value, n = name.value.trim();
    modelWrite('/api/models/version', { family: r.family, id, name: n }, `${n} saved as ${id}. Pick it in Roles; ${r.family} stays on ${r.id}.`);
  };
  box.appendChild(sel);
  box.appendChild(name);
  box.appendChild(save);
  const wrap = el('div', 'models-version-wrap');
  wrap.appendChild(box);
  wrap.appendChild(el('div', 'scope-note', `${r.family} keeps its own id; the saved version is picked in Roles.`));
  return wrap;
}

const ID_SHAPE = /^[a-z0-9][a-z0-9.\-]{0,63}$/;

/** Set, reset or accept: one write path, with the server's confirm round-trip. */
async function modelWrite(path, body, okText) {
  let r;
  try {
    r = await api('POST', path, body);
    if (r.needsConfirm) {
      if (!confirm(`${r.warnings.join('\n')}\n\nSave ${r.family} = ${r.id} anyway?`)) return;
      r = await api('POST', path, { ...body, confirm: true });
    }
  } catch (e) { return notice('error', e.message, null, true); }
  if (r.unchanged) { notice('ok', 'Nothing to change.'); return; }
  if (!r.saved) return notice('error', 'Not saved.', null, true);
  notice('ok', okText + (r.historyError ? ` (history: ${r.historyError})` : ''));
  M.sidecars = r.sidecars || [];
  M.where = {};
  M.drafts = {};
  // The Assist picker reads the registry; refresh it so the change shows there too.
  await refreshRegistry().catch(() => {});
  await paintModels(() => api('GET', '/api/models'));
  // Roles resolve through the registry: their ids moved with it.
  await loadRoles();
}

function sidecarStrip() {
  const strip = el('div', 'models-sidecars');
  const head = el('div', 'models-sidecars-head');
  head.appendChild(el('span', null, 'Files the CLIs own still name the old id. Each edit changes only the part it names:'));
  const close = el('button', 'btn ghost models-alert-btn', 'Done');
  close.onclick = () => { M.sidecars = []; paintModels(); };
  head.appendChild(close);
  strip.appendChild(head);
  for (const s of M.sidecars) {
    const row = el('div', 'models-sidecar');
    row.appendChild(el('span', 'models-where-file', s.file));
    row.appendChild(el('span', 'models-sidecar-what', s.what));
    const acc = el('button', 'btn ghost models-alert-btn', 'Accept');
    acc.onclick = async () => {
      let res;
      try { res = await api('POST', '/api/models/sidecar', { kind: s.kind, from: s.from, to: s.to, mtime: s.mtime }); }
      catch (e) { return notice('error', e.message, null, true); }
      notice('ok', `Updated ${s.file}.`);
      // This write is the only change since the others in the same file were
      // proposed, so they carry its mtime forward rather than reading as a conflict.
      M.sidecars = M.sidecars.filter((x) => x !== s).map((x) => (x.file === s.file ? { ...x, mtime: res.mtime } : x));
      paintModels();
    };
    row.appendChild(acc);
    const skip = el('button', 'btn ghost models-alert-btn', 'Skip');
    skip.onclick = () => { M.sidecars = M.sidecars.filter((x) => x !== s); paintModels(); };
    row.appendChild(skip);
    strip.appendChild(row);
  }
  return strip;
}

/* ── roles and flavor (lib/roles-panel.js) ────────────────────────────── */

/** Your file sets or clears the field: what Reset to default removes. */
const isYours = (prov, k) => prov?.[k] === 'user' || prov?.[k] === 'cleared';
const normField = (k, v) => (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length) ? null
  : k === 'use' && typeof v === 'string' ? [v] : v);
/** Yours, and to something other than the default — a value set equal to it is not a change. */
const differs = (prov, k, value, dflt) => isYours(prov, k) && JSON.stringify(normField(k, value)) !== JSON.stringify(normField(k, dflt));
const changedMark = () => {
  const m = el('span', 'changed-mark', 'changed from default');
  m.title = 'Differs from the shipped default; Reset to default brings it back';
  return m;
};
const famLabel = (f) => (f ? f[0].toUpperCase() + f.slice(1) : '');
const modelRow = (f) => M.data?.rows?.find((r) => r.family === f) || null;
/** A version saved in families.json, whose name alone does not say which version it runs; null for any other model. */
const savedVersion = (f) => { const r = modelRow(f); return r?.savedVersion ? r : null; };
/** "Opuspinned (<its display name>)" for a saved version, so a role shows the version it really runs; the plain name otherwise. */
const modelLabel = (f) => { const r = savedVersion(f); return r ? `${famLabel(f)} (${r.displayName || r.id})` : famLabel(f); };
/** The family a model follows and its versions, when there is more than one to choose between; else null. */
const isVersionChoice = (r) => !!r?.versionOf && (r.source !== 'synced' || r.savedVersion);
/** The family a model belongs to for switching versions: its parent when it is a version offered as one, else itself. */
const versionGroup = (f) => { const r = modelRow(f); return isVersionChoice(r) ? r.versionOf : f; };
function versionChoices(f) {
  const base = versionGroup(f);
  // A shipped -prev entry or a saved version; a synced family repointed at this one's id is not offered as one.
  const versions = (M.data?.rows || []).filter((r) => r.versionOf === base && isVersionChoice(r)).map((r) => r.family);
  return versions.length ? [base, ...versions] : null;
}
const flavorOf = (family) => M.roles?.flavor.find((x) => x.family === family);
/** The effort a model runs at in a job: its own there, else the job's, else that model's default — the resolver's rule. */
const effortIn = (role, family, own = '') => own || role.effort || flavorOf(family)?.flavor.effort || '';
/** A job's models as the view sends them, `{family, own, effort}`; worked out here for a view without them. */
const membersOf = (role) => role.members || role.use.map((f) => ({ family: f, own: '', effort: effortIn(role, f) }));
const altMemberOf = (role) => (role.alt ? role.altMember || { family: role.alt, own: '', effort: effortIn(role, role.alt) } : null);
/** A member as roles.json holds it: the family name, or `{family, effort}` when it has an effort of its own. */
const memberSpec = (m) => (m.own ? { family: m.family, effort: m.own } : m.family);
/** A role's `use` and `alt` in the file's form, for comparing against the default's. */
const roleValue = (role, k) => (k === 'use' ? membersOf(role).map(memberSpec) : k === 'alt' ? (role.alt ? memberSpec(altMemberOf(role)) : role.alt) : role[k]);
/** A default role's own effort for one family in `use` or `alt`, or ''. */
const defaultOwn = (dflt, k, family) => {
  const m = [].concat(dflt?.[k] ?? []).find((x) => (typeof x === 'string' ? x : x.family) === family);
  return m && typeof m === 'object' ? m.effort : '';
};

/** A model as it runs in a job: "Opus · high". */
function lineupChip(family, effort, id, cls = '') {
  const chip = el('span', `job-chip${cls}`);
  chip.dataset.family = family;
  chip.appendChild(el('span', 'job-chip-name', modelLabel(family)));
  if (effort) chip.appendChild(el('span', 'job-chip-effort', ` · ${effort}`));
  chip.title = `${id || '(no id)'}${effort ? `, ${effort} effort` : ', no effort set'}`;
  return chip;
}

/**
 * One write to roles.json, against the base the panel last read; a 409 reloads
 * it. `done` runs on success BEFORE the repaint — a draft it clears must not
 * be painted back into the editor, or the next Save resubmits it.
 */
async function rolesWrite(path, body, okText, done, errKey) {
  let r;
  if (errKey) delete M.writeErrors[errKey];
  try { r = await api('POST', path, { ...body, base: M.roles?.base }); }
  catch (e) {
    // A refused value is said beside the form that sent it (which stays open with its draft), in plain words;
    // a stale file, or a write with no form, is also a notice.
    if (!errKey || e.status === 409) notice('error', e.message, null, true);
    if (errKey) M.writeErrors[errKey] = plainRoleError(e.message);
    if (e.status === 409) await loadRoles();
    else if (errKey) paintModels();
    return false;
  }
  if (r.unchanged) notice('ok', 'Nothing to change.');
  else notice('ok', okText + (r.warnings?.length ? ` (${r.warnings.join(' ')})` : ''));
  M.where = {};
  done?.();
  const before = new Set((M.roles?.conflicts || []).map(conflictKey));
  await reloadModelRows();
  await loadRoles();
  // Saved either way: a conflict is a warning, never a refusal.
  const added = (M.roles?.conflicts || []).filter((c) => !before.has(conflictKey(c)));
  // A roles write can leave the model guide behind: the final notice says so with the button that fixes it,
  // and keeps whatever the save already had to say (its warnings, a new conflict) in its list.
  const stale = path.startsWith('/api/models/roles') ? staleGuides().length : 0;
  const reminder = stale ? ` The model guide in ${plural(stale, 'file')} needs updating.` : '';
  const action = stale ? { label: 'Review and update', run: reviewGuide } : undefined;
  if (added.length) notice('warn', `${okText} It saved, but now:`, [...added.map(conflictText), ...(reminder ? [reminder.trim()] : [])], true, action);
  else if (stale) notice('ok', `${okText.replace(/\.$/, '')}.${reminder}`, r.warnings?.length ? r.warnings : null, true, action);
  return true;
}

/** A roles.json refusal in plain words: no file path or field address, and an unknown model named as such. */
function plainRoleError(msg) {
  const m = String(msg || '');
  const unknown = m.match(/unknown family "([^"]+)"/);
  if (unknown) return `No model called “${unknown[1]}” — pick one from the list.`;
  return m.replace(/^roles\.json: (?:roles|flavor)\.[\w.\[\]-]+: /, '');
}

const conflictKey = (c) => `${c.role}\0${c.family}\0${c.slot}`;
const conflictText = (c) => `⚠ ${modelLabel(c.family)}${c.slot === 'alt' ? ' (second opinion)' : ''} is marked 'avoid for ${c.role}' on its card`;

function rolesSection() {
  const sec = el('div', 'models-roles');
  sec.appendChild(el('h3', 'models-subhead', 'Roles'));
  const R = M.roles;
  if (!R) {
    sec.appendChild(el('div', 'scope-note', M.rolesError || 'reading roles…'));
    return sec;
  }
  const rolesSub = introLine(['Pick which model fills each role, and its ', { tip: 'effort' }, ' — how hard it thinks.']);
  rolesSub.classList.add('models-roles-sub');
  sec.appendChild(rolesSub);
  const paused = rolesPauseNotice(R.pause);
  if (paused) sec.appendChild(paused);
  if (R.error) {
    const n = el('div', 'notice error models-error');
    n.appendChild(el('div', null, 'roles.json is invalid. Defaults are in use, and edits are refused until it is fixed (or a Describe proposal replaces it):'));
    n.appendChild(el('div', 'models-error-text', R.error));
    sec.appendChild(n);
  }
  const list = el('div', 'roles-list');
  for (const role of R.roles) {
    list.appendChild(roleRow(role));
    if (M.roleOpen.has(role.name)) list.appendChild(roleEditor(role));
  }
  if (M.adding) list.appendChild(roleEditor(null));
  sec.appendChild(list);
  const add = el('button', 'btn ghost roles-add', 'Add a role');
  add.disabled = !!R.error || M.adding;
  if (add.disabled) add.title = R.error ? 'Fix roles.json first (see the error above)' : 'Finish the role you are adding first';
  add.onclick = () => { M.adding = true; paintModels(); };
  sec.appendChild(add);
  return sec;
}

/**
 * While anything is paused: what each role answers now, which would refuse,
 * and when builder and reviewer now come from one vendor. The roles as
 * written below are unchanged; this is only what they resolve to today.
 */
function rolesPauseNotice(P) {
  if (!P?.active?.length) return null;
  const box = el('div', 'roles-pause');
  box.setAttribute('role', 'status');
  const live = P.entries.filter((e) => e.active);
  box.appendChild(el('div', 'roles-pause-head', `Paused: ${live.map((e) => `${e.name} ${pausedUntilText(e.until)}`).join('; ')}`));
  const list = el('ul', 'roles-pause-list');
  for (const r of P.roles) {
    if (r.refuses) {
      list.appendChild(el('li', 'roles-pause-refuses', `${r.name}: refuses — every model for it is paused. Resume one, or add a fallback to this role.`));
    } else if (r.skipped.length || r.altSkipped) {
      const bits = [];
      if (r.skipped.length) bits.push(`skips ${r.skipped.map((x) => x.family).join(', ')}`);
      if (r.altSkipped) bits.push(`no second opinion (${r.altSkipped.family} is paused)`);
      list.appendChild(el('li', null, `${r.name} → ${r.family} (${bits.join('; ')})`));
    } else if (r.family) {
      list.appendChild(el('li', null, `${r.name} → ${r.family}`));
    }
  }
  box.appendChild(list);
  if (P.sameVendor) box.appendChild(el('div', 'roles-pause-same', `Builder and reviewer both run on ${P.sameVendor} now, so ${P.sameVendor} checks its own work.`));
  const go = el('button', 'btn ghost', 'Pause or resume on Usage');
  go.onclick = () => openUsage();
  box.appendChild(go);
  return box;
}

const BUILDER_SELECTION_LABELS = { ordered: 'First available', random: 'Random per task', jev: 'Jev task fit' };

/** One job: what it is for, its lineup with the effort that applies, its second opinion. */
function roleRow(role) {
  const open = M.roleOpen.has(role.name);
  const row = el('div', `roles-row${open ? ' open' : ''}`);
  row.dataset.role = role.name;
  row.setAttribute('tabindex', '0');
  row.setAttribute('aria-expanded', String(open));
  const toggle = () => {
    if (M.roleOpen.has(role.name)) M.roleOpen.delete(role.name); else M.roleOpen.add(role.name);
    paintModels();
  };
  row.onclick = (e) => { if (!e.target.closest('button, input, select')) toggle(); };
  row.onkeydown = (e) => { if (e.target === row && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); toggle(); } };
  // A custom role is all yours: one badge says so, rather than a mark on every field.
  // Marks only where a shipped role still fills this one (a roles.json from before roles were chosen at install).
  const marked = (k) => !role.custom && role.defaults && differs(role.provenance, k, roleValue(role, k), role.defaults[k]);

  const top = el('div', 'roles-top');
  top.appendChild(el('span', 'roles-name-text', role.name));
  if (role.custom) top.appendChild(el('span', 'item-badge', 'your role'));
  const note = el('span', 'roles-note-text', role.note || 'No description.');
  top.appendChild(note);
  if (marked('note')) top.appendChild(changedMark());
  // A real button, not a label: the row opens too, but Edit is where the eye and the keyboard look.
  const edit = el('button', 'btn roles-open-hint', open ? 'Close' : 'Edit');
  edit.setAttribute('aria-expanded', String(open));
  edit.onclick = toggle;
  top.appendChild(edit);
  row.appendChild(top);

  if (role.unset) {
    row.appendChild(el('div', 'roles-lineup roles-unset', 'Not set — choose its model. Skills that use this role stop until it is set.'));
    appendRoleSteps(row, role.name);
    return row;
  }
  const lineup = el('div', 'roles-lineup');
  const builder = role.name === 'builder';
  const mode = role.pick?.mode || 'ordered';
  membersOf(role).forEach((m, i) => lineup.appendChild(lineupChip(m.family, m.effort, role.ids[i], !i && mode === 'ordered' ? ' first' : '')));
  if (marked('use') || marked('effort')) lineup.appendChild(changedMark());
  row.appendChild(lineup);
  // Without the skipped names, a lineup chip reads as a family automatic picks can choose.
  const skips = builder && role.pick?.exclude?.length ? ` · skips ${role.pick.exclude.map(modelLabel).join(', ')}` : '';
  if (builder) row.appendChild(el('div', 'scope-note roles-hint', BUILDER_SELECTION_LABELS[mode] + skips));
  else if (role.use.length > 1) row.appendChild(el('div', 'scope-note roles-hint', 'First is the default; the rest are alternatives.'));
  if (role.alt || marked('alt')) {
    const alt = el('div', 'roles-second');
    alt.appendChild(el('span', 'roles-second-label', role.alt ? 'Second opinion: ' : 'No second opinion'));
    if (role.alt) alt.appendChild(lineupChip(role.alt, altMemberOf(role).effort, role.altId));
    if (marked('alt')) alt.appendChild(changedMark());
    row.appendChild(alt);
  }
  appendRoleSteps(row, role.name);
  for (const w of role.warnings) row.appendChild(el('div', 'models-alert retiring roles-warning', w));
  for (const c of (M.roles.conflicts || []).filter((x) => x.role === role.name)) row.appendChild(el('div', 'roles-conflict', conflictText(c)));
  return row;
}

/** "Steps: /code-review · Review, Fix check; /build · Grade" — the pack steps this role does (public/workflow.js). */
function appendRoleSteps(row, name) {
  if (!M.packs?.packs) return;
  const groups = wfRoleSteps(M.packs.packs, name, M.packs.settings || {});
  const line = el('div', 'roles-steps');
  line.appendChild(el('b', null, 'Steps:'));
  line.appendChild(document.createTextNode(' '));
  line.appendChild(el('span', groups.length ? null : 'none', groups.length ? groups.join('; ') : 'no pack uses it yet'));
  row.appendChild(line);
}

const familySelect = (families, value, blank) => {
  const sel = el('select', 'models-input roles-select');
  if (blank) sel.appendChild(el('option', null, blank)).value = '';
  for (const f of families) sel.appendChild(el('option', null, savedVersion(f) ? modelLabel(f) : f)).value = f;
  sel.value = value || '';
  return sel;
};

/** The efforts a family's catalog lists for its current id, or null when it lists none. */
const listedEfforts = (family) => M.data?.rows?.find((r) => r.family === family)?.efforts || null;

/**
 * Effort options for `families`: only what every one of them accepts where its catalog lists efforts (agy refuses
 * any other), the full list where none does. The `saved` value outside them stays, marked, so a save never changes
 * it without being asked; an unsaved pick outside them gives way to the saved value when that is offered, else to
 * none. Returns the value the select shows, which the caller keeps as its draft.
 */
function effortOptions(sel, families, value, saved) {
  const lists = families.map((f) => [f, listedEfforts(f)]).filter(([, l]) => l);
  const offered = M.roles.efforts.filter((x) => lists.every(([, l]) => l.includes(x)));
  for (const e of offered) sel.appendChild(el('option', null, e)).value = e;
  const lacking = value ? lists.filter(([, l]) => !l.includes(value)).map(([f]) => famLabel(f)) : [];
  if (!lacking.length) return value || '';
  if (value === saved) {
    sel.appendChild(el('option', null, `${value} (not offered for ${lacking.join(', ')})`)).value = value;
    return value;
  }
  return saved && offered.includes(saved) ? saved : '';
}

function builderPickFields(pick, field, families, form) {
  const mode = field('Builder selection', el('select', 'models-input roles-select roles-builder-mode'), 'pick');
  for (const [value, label] of Object.entries(BUILDER_SELECTION_LABELS)) mode.appendChild(el('option', null, label)).value = value;
  mode.value = pick.mode;
  mode.onchange = () => { pick.mode = mode.value; };

  const design = field('New frontend visual design preference', el('select', 'models-input roles-select roles-builder-design'));
  const paintDesign = () => {
    design.textContent = '';
    design.appendChild(el('option', null, 'None')).value = '';
    const choices = families();
    for (const family of choices) design.appendChild(el('option', null, modelLabel(family))).value = family;
    if (pick.design && !choices.includes(pick.design)) {
      const option = el('option', null, `${modelLabel(pick.design)} (outside builder lineup)`);
      option.value = pick.design;
      design.appendChild(option);
    }
    design.value = pick.design;
  };
  paintDesign();
  design.onchange = () => { pick.design = design.value; paintDesign(); };

  // The avoidPicker pattern: lineup families plus any saved name outside the lineup, so a save never drops one.
  const exclude = el('fieldset', 'avoid-picker roles-builder-exclude');
  exclude.appendChild(el('legend', 'roles-label', 'Skip in automatic picks (still available by name)'));
  form.appendChild(exclude);
  const paintExclude = () => {
    exclude.querySelectorAll('label').forEach((x) => x.remove());
    const lineup = families();
    const names = [...new Set([...lineup, ...pick.exclude])];
    for (const name of names) {
      const lab = el('label', 'avoid-option');
      const cb = el('input');
      cb.type = 'checkbox';
      cb.value = name;
      cb.checked = pick.exclude.includes(name);
      cb.onchange = () => { pick.exclude = names.filter((n) => (n === name ? cb.checked : pick.exclude.includes(n))); };
      lab.appendChild(cb);
      lab.appendChild(el('span', null, lineup.includes(name) ? modelLabel(name) : `${modelLabel(name)} (outside builder lineup)`));
      exclude.appendChild(lab);
    }
  };
  paintExclude();

  const usage = field('Check cached usage when picking a builder', el('input', 'roles-builder-usage'));
  usage.parentNode.classList.add('roles-usage-check');
  usage.type = 'checkbox';
  usage.checked = pick.checkUsage;
  const reserve = field('Reserve (%)', el('input', 'models-input roles-builder-reserve'));
  reserve.type = 'number';
  reserve.min = '0';
  reserve.max = '100';
  reserve.step = 'any';
  reserve.value = pick.reserve;
  reserve.parentNode.hidden = !pick.checkUsage;
  reserve.oninput = () => { pick.reserve = reserve.value; };
  usage.onchange = () => {
    pick.checkUsage = usage.checked;
    pick.reserve = usage.checked ? '0' : '';
    reserve.value = pick.reserve;
    reserve.parentNode.hidden = !usage.checked;
  };
  return () => { paintDesign(); paintExclude(); };
}

/** One role's edit form, right under its row; `role` null is a new role. Drafts are kept in M.roleDrafts. */
function roleEditor(role) {
  const R = M.roles;
  const key = role ? role.name : '+new';
  const d = M.roleDrafts[key] ??= role
    ? {
      use: role.use.join(', '),
      own: Object.fromEntries(membersOf(role).filter((m) => m.own).map((m) => [m.family, m.own])),
      effort: role.effort, alt: role.alt, altOwn: altMemberOf(role)?.own ? { [role.alt]: altMemberOf(role).own } : {}, note: role.note,
      pick: role.name === 'builder' ? {
        mode: role.pick?.mode || 'ordered', design: role.pick?.design || '',
        checkUsage: role.pick?.reservePercent !== undefined, reserve: String(role.pick?.reservePercent ?? ''), saved: !!role.pick,
        exclude: [...(role.pick?.exclude || [])],
        // Set in roles.json only; the editor has no control for it, so a save carries it through.
        reserveResetDays: role.pick?.reserveResetDays,
      } : null,
    }
    : { name: '', use: '', own: {}, effort: '', alt: '', altOwn: {}, note: '' };
  const families = () => d.use.split(',').map((x) => x.trim()).filter(Boolean);
  // Per model swapped in place: where it came from and the effort the swap gave it, so swapping back restores the original.
  d.carry ??= {};
  d.altCarry ??= {};
  /**
   * Move `from`'s effort to `to`, which took its place. An effort of its own goes along, offered or not; with none,
   * `to` gets the effort `from` ran at only when it would otherwise run at another (a saved version has no default
   * effort). Swapping straight back, untouched, restores what `from` had.
   */
  const carryEffort = (own, memo, from, to) => {
    const back = memo[from];
    delete memo[from];
    if (back?.family === to && (own[from] || '') === back.set) {
      if (back.own) own[to] = back.own; else delete own[to];
      delete own[from];
      return;
    }
    const origin = back ? { family: back.family, own: back.own } : { family: from, own: own[from] || '' };
    const was = own[from] || d.effort || flavorOf(from)?.flavor.effort || '';
    if (own[from]) own[to] = own[from];
    else if (was && (d.effort || flavorOf(to)?.flavor.effort || '') !== was) own[to] = was;
    else delete own[to];
    delete own[from];
    memo[to] = { ...origin, set: own[to] || '' };
  };
  const box = el('div', 'models-detail roles-detail');
  const form = el('div', 'roles-form');
  const marked = (k) => role && !role.custom && role.defaults && differs(role.provenance, k, roleValue(role, k), role.defaults[k]);
  /** A model's effort in this job: "job default" (none of its own) or one value. Marked where it differs from the default role's. */
  const ownSelect = (family, value, k, onchange) => {
    const f = el('label', 'roles-member');
    f.dataset.family = family;
    const l = el('span', 'roles-label', modelLabel(family));
    if (role && !role.custom && role.defaults && value && value !== defaultOwn(role.defaults, k, family)) l.appendChild(changedMark());
    f.appendChild(l);
    const sel = el('select', 'models-input roles-select roles-member-effort');
    sel.appendChild(el('option', null, 'role default')).value = '';
    // An effort a swap carried here is kept like a saved one, shown as not offered where its list lacks it.
    const carried = (k === 'alt' ? d.altCarry : d.carry)[family] ? value : '';
    const saved = carried || (role ? (k === 'alt' ? (role.alt === family ? altMemberOf(role)?.own : '') : membersOf(role).find((m) => m.family === family)?.own) : '');
    const shown = effortOptions(sel, [family], value, saved || '');
    sel.value = shown;
    if (shown !== (value || '')) onchange(shown);
    sel.onchange = () => onchange(sel.value);
    f.appendChild(sel);
    return f;
  };
  const field = (label, input, k) => {
    const f = el('label', 'roles-field');
    const l = el('span', 'roles-label', label);
    if (k && marked(k)) l.appendChild(changedMark());
    f.appendChild(l);
    f.appendChild(input);
    form.appendChild(f);
    return input;
  };
  if (!role) {
    const name = field('Name', el('input', 'models-input roles-name'));
    name.value = d.name; name.placeholder = 'e.g. scout'; name.spellcheck = false;
    name.oninput = () => { d.name = name.value; };
  }
  // Picked from the known models, never typed: each press adds it to the end of the order, a second press takes it out.
  // A div, not field()'s label: a label would pass every click inside it to its first button.
  const useField = el('div', 'roles-field roles-use-field');
  const useLabel = el('span', 'roles-label', d.pick ? 'Builder lineup, in order' : 'Models, in order (first is the default)');
  if (marked('use')) useLabel.appendChild(changedMark());
  useField.appendChild(useLabel);
  const use = el('div', 'roles-use roles-picks');
  use.setAttribute('role', 'group');
  use.setAttribute('aria-label', 'Models, in order');
  useField.appendChild(use);
  form.appendChild(useField);
  const paintPicks = () => {
    use.textContent = '';
    const chosen = families();
    // A family the role names that is no longer known still shows, so it can be taken out.
    for (const f of [...new Set([...R.families, ...chosen])]) {
      const at = chosen.indexOf(f);
      const b = el('button', `btn roles-pick${at >= 0 ? ' on' : ''}`);
      b.type = 'button';
      b.dataset.family = f;
      if (at >= 0) { b.dataset.order = String(at + 1); b.appendChild(el('span', 'roles-pick-n', String(at + 1))); }
      b.appendChild(document.createTextNode(modelLabel(f)));
      b.setAttribute('aria-pressed', String(at >= 0));
      b.title = at === 0 && !d.pick ? 'The default — press to take it out' : at >= 0 ? `Choice ${at + 1} — press to take it out` : 'Press to add it to the end of the order';
      b.onclick = (e) => {
        e.preventDefault();
        const now = families();
        d.use = (now.includes(f) ? now.filter((x) => x !== f) : [...now, f]).join(', ');
        delete M.writeErrors[key];
        box.querySelector('.models-write-error')?.remove();
        paintPicks();
        paintMembers();
        paintEffort();
        paintDesign?.();
        // The repaint replaced the pressed button: keep keyboard focus on the same model's new one.
        [...use.querySelectorAll('.roles-pick')].find((x) => x.dataset.family === f)?.focus();
      };
      use.appendChild(b);
    }
  };
  const members = el('div', 'roles-members');
  const paintMembers = () => {
    members.textContent = '';
    members.appendChild(el('span', 'roles-label', 'Effort per model (role default: the role’s effort, else the model’s default)'));
    const row = el('div', 'roles-members-row');
    for (const f of [...new Set(families())]) {
      const member = ownSelect(f, d.own[f], 'use', (v) => { if (v) d.own[f] = v; else delete d.own[f]; });
      const choices = versionChoices(f);
      if (choices) member.appendChild(versionSelect(f, choices));
      row.appendChild(member);
    }
    members.appendChild(row);
    if (!(M.data?.rows || []).some((r) => savedVersion(r.family))) {
      members.appendChild(el('div', 'scope-note roles-version-hint', 'To run one exact version of a model here, save it under Model ids with Save as separate version, then pick it.'));
    }
    // Efforts stay keyed by family while editing: one taken out of the list is dropped on Save, said here, and back if it returns.
    const listed = new Set(families());
    for (const [f, e] of Object.entries(d.own)) {
      if (!listed.has(f)) members.appendChild(el('div', 'scope-note roles-member-dropped', `${famLabel(f)}’s own effort (${e}) will be dropped`));
    }
  };
  /** Follow the family or one of its versions, swapped in place: same position, its own effort carried across. */
  const versionSelect = (f, choices) => {
    const sel = el('select', 'models-input roles-select roles-member-version');
    sel.setAttribute('aria-label', `Version of ${famLabel(f)}`);
    const taken = families();
    const [base] = choices;
    for (const c of choices) {
      const r = modelRow(c);
      const text = c === base ? `follow ${base} (${r?.displayName || r?.id || 'its current id'})` : `${c} (${r?.displayName || r?.id || 'no id'})`;
      const opt = el('option', null, text);
      opt.value = c;
      opt.disabled = c !== f && taken.includes(c);
      sel.appendChild(opt);
    }
    sel.value = f;
    sel.onchange = () => {
      const to = sel.value;
      const now = families();
      if (to === f || now.includes(to)) { sel.value = f; return; }
      d.use = now.map((x) => (x === f ? to : x)).join(', ');
      carryEffort(d.own, d.carry, f, to);
      // The builder settings name the model too. The two names trade places, so the one that took the place has the
      // replaced one's design preference and skip, and swapping back undoes it exactly.
      if (d.pick) {
        const trade = (x) => (x === f ? to : x === to ? f : x);
        d.pick.design = trade(d.pick.design);
        d.pick.exclude = d.pick.exclude.map(trade);
      }
      delete M.writeErrors[key];
      paintPicks();
      paintMembers();
      paintEffort();
      paintDesign?.();
      [...members.querySelectorAll('.roles-member-version')].find((x) => x.value === to)?.focus();
    };
    return sel;
  };
  const effort = field('Effort', el('select', 'models-input roles-select roles-effort-input'), 'effort');
  // The role's effort reaches every model in it and the second opinion, unless one has its own: offer what they all take.
  const paintEffort = () => {
    effort.textContent = '';
    effort.appendChild(el('option', null, role?.defaults?.effort && !d.effort ? '(each model’s default — cleared)' : '(each model’s default)')).value = '';
    d.effort = effortOptions(effort, [...new Set([...families(), ...(d.alt ? [d.alt] : [])])], d.effort, role?.effort || '');
    effort.value = d.effort;
  };
  paintEffort();
  effort.onchange = () => { d.effort = effort.value; };
  const alt = field('Second opinion (optional, never automatic)', familySelect(R.families, d.alt, '(none)'), 'alt');
  alt.classList.add('roles-alt-input');
  const altOwn = el('div', 'roles-alt-own');
  const paintAltOwn = () => {
    altOwn.textContent = '';
    if (d.alt) altOwn.appendChild(ownSelect(d.alt, d.altOwn[d.alt], 'alt', (v) => { if (v) d.altOwn[d.alt] = v; else delete d.altOwn[d.alt]; }));
  };
  alt.onchange = () => {
    const prev = d.alt;
    d.alt = alt.value;
    // Between entries of one family (opus and a saved version of it) its effort comes along, as in the lineup.
    if (prev && d.alt && prev !== d.alt && versionGroup(prev) === versionGroup(d.alt)) carryEffort(d.altOwn, d.altCarry, prev, d.alt);
    paintAltOwn();
    paintEffort();
  };
  form.appendChild(altOwn);
  paintAltOwn();
  const note = field('What this role does', el('input', 'models-input roles-note'), 'note');
  note.value = d.note; note.maxLength = R.limits.note;
  note.oninput = () => { d.note = note.value; };
  paintPicks();
  paintMembers();
  form.appendChild(members);
  const paintDesign = d.pick ? builderPickFields(d.pick, field, families, form) : null;
  box.appendChild(form);
  if (d.pick) {
    box.appendChild(el('p', 'scope-note',
      'The build skill picks one builder per big task and keeps it through phases, fixes and resumes. The design preference applies only when the task needs new frontend visual direction. Frontend logic, implementation of an existing design, backend work and database changes use the selected strategy.'));
  }

  const bar = el('div', 'models-edit roles-buttons');
  const save = el('button', 'btn primary', 'Save');
  save.disabled = !!R.error;
  save.onclick = async () => {
    const name = role ? role.name : d.name.trim();
    // Said by the field, before anything is sent.
    if (!families().length) { M.writeErrors[key] = 'Pick at least one model.'; paintModels(); return; }
    // The object form only where a model has an effort of its own: the rest stay family names.
    const withOwn = (f, own) => (own ? { family: f, effort: own } : f);
    const fields = {
      use: families().map((f) => withOwn(f, d.own[f])), effort: d.effort, alt: d.alt ? withOwn(d.alt, d.altOwn[d.alt]) : '', note: d.note.trim(),
    };
    const pick = d.pick;
    if (pick && (pick.saved || pick.mode !== 'ordered' || pick.design || pick.checkUsage || pick.exclude.length)) {
      const { mode, design, checkUsage, reserve, exclude, reserveResetDays } = pick;
      const reservePercent = Number(reserve);
      if (checkUsage && (!reserve.trim() || !Number.isFinite(reservePercent) || reservePercent < 0 || reservePercent > 100)) {
        M.writeErrors[key] = 'Enter a reserve between 0 and 100%.';
        paintModels();
        return;
      }
      fields.pick = { mode, ...(design ? { design } : {}), ...(checkUsage ? { reservePercent } : {}), ...(exclude.length ? { exclude } : {}),
        ...(reserveResetDays !== undefined ? { reserveResetDays } : {}) };
    }
    await rolesWrite('/api/models/roles/set', { name, fields }, `Role ${name} saved.`, () => {
      delete M.roleDrafts[key];
      if (!role) M.adding = false;
    }, key);
  };
  bar.appendChild(save);
  if (role && !role.custom && !role.unset && !role.defaults) {
    const unset = el('button', 'btn ghost', 'Unset');
    unset.disabled = !!R.error;
    unset.title = 'Remove your choice; skills that use this role stop until you choose again';
    unset.onclick = () => rolesWrite('/api/models/roles/reset', { name: role.name }, `Role ${role.name} is unset.`, () => { delete M.roleDrafts[key]; });
    bar.appendChild(unset);
  } else if (role && !role.custom && !role.unset) {
    const reset = el('button', 'btn', 'Reset to default');
    const yours = Object.values(role.provenance || {}).some((p) => p !== 'default');
    reset.disabled = !!R.error || !yours;
    reset.title = yours ? 'Remove your fields; the default role comes back' : 'Already the default';
    reset.onclick = () => rolesWrite('/api/models/roles/reset', { name: role.name }, `Role ${role.name} is back to its default.`, () => { delete M.roleDrafts[key]; });
    bar.appendChild(reset);
  }
  if (role?.custom) {
    const del = el('button', 'btn ghost danger', 'Delete role');
    del.disabled = !!R.error;
    del.onclick = async () => {
      if (!confirm(`Delete the role ${role.name}? Skills that call model-id --role ${role.name} will fail until it exists again.`)) return;
      await rolesWrite('/api/models/roles/delete', { name: role.name }, `Role ${role.name} deleted.`, () => { delete M.roleDrafts[key]; M.roleOpen.delete(role.name); });
    };
    bar.appendChild(del);
  }
  if (!role) {
    const cancel = el('button', 'btn ghost', 'Cancel');
    cancel.onclick = () => { M.adding = false; delete M.roleDrafts[key]; paintModels(); };
    bar.appendChild(cancel);
  }
  box.appendChild(bar);
  if (M.writeErrors[key]) box.appendChild(writeError(M.writeErrors[key]));
  if (role && !role.custom && role.defaults) {
    const dd = role.defaults;
    const spec = (m) => (typeof m === 'string' ? m : `${m.family} (${m.effort})`);
    box.appendChild(el('div', 'scope-note roles-default', `Default: ${[].concat(dd.use).map(spec).join(', ')}${dd.effort ? ` · ${dd.effort}` : ''}${dd.alt ? ` · second opinion ${spec(dd.alt)}` : ''}`));
  }
  return box;
}

const writeError = (text) => {
  const n = el('div', 'notice error models-write-error', text);
  n.setAttribute('role', 'alert');
  return n;
};

/* ── Your models: one card per family (its flavor) ───────────────────── */

function familiesSection() {
  const sec = el('div', 'models-families');
  sec.appendChild(el('h3', 'models-subhead', 'Your models'));
  const R = M.roles;
  if (!R) { sec.appendChild(el('div', 'scope-note', M.rolesError || 'reading…')); return sec; }
  sec.appendChild(el('div', 'scope-sub models-roles-sub',
    'What each model is good at, what to watch for, and how to brief it. Agents read this when you hand them work — write it the way you’d brief them.'));
  const grid = el('div', 'model-cards');
  for (const f of R.flavor) grid.appendChild(familyCard(f));
  sec.appendChild(grid);
  return sec;
}

const FLAVOR_SHOWN = [['Strengths', 'likes'], ['Weaknesses', 'quirks'], ['Briefing tips', 'brief'], ['Default effort', 'effort'], ['Avoid for', 'avoid']];
/** An avoid entry no role has any more is shown as such, never dropped. */
const avoidLabel = (name) => (M.roles.roles.some((r) => r.name === name) ? name : `${name} (not a role)`);

function familyCard(f) {
  const R = M.roles;
  const { family } = f;
  const row = M.data?.rows.find((r) => r.family === family);
  const editing = M.flavorOpen.has(family);
  const card = el('div', `model-card${editing ? ' editing' : ''}`);
  card.dataset.family = family;
  const head = el('div', 'model-card-head');
  if (row) head.appendChild(el('span', `item-dot ${vendorDot(row.vendor)}`));
  head.appendChild(el('span', 'model-card-name', famLabel(family)));
  if (row) head.appendChild(el('span', 'model-card-id', row.id));
  card.appendChild(head);
  const marked = (k) => differs(f.provenance, k, f.flavor[k], f.defaults?.[k]);

  if (editing) card.appendChild(flavorForm(f, marked));
  else {
    const dl = el('div', 'model-card-fields');
    for (const [label, k] of FLAVOR_SHOWN) {
      const w = el('div', `model-field model-field-${k}`);
      const l = el('div', 'model-field-label', label);
      if (marked(k)) l.appendChild(changedMark());
      w.appendChild(l);
      const v = f.flavor[k];
      if (k === 'avoid') w.appendChild(el('div', `model-field-text${v?.length ? '' : ' none'}`, v?.length ? v.map(avoidLabel).join(', ') : 'No role'));
      else if (Array.isArray(v) && v.length) {
        const ul = el('ul', 'model-field-list');
        for (const x of v) ul.appendChild(el('li', null, x));
        w.appendChild(ul);
      } else if (v && !Array.isArray(v)) w.appendChild(el('div', 'model-field-text', v));
      else w.appendChild(el('div', 'model-field-text none', k === 'effort' ? 'None set — the role decides' : 'Nothing noted'));
      dl.appendChild(w);
    }
    card.appendChild(dl);
    const bar = el('div', 'models-edit model-card-buttons');
    const edit = el('button', 'btn', 'Edit');
    edit.disabled = !!R.error;
    edit.onclick = () => { M.flavorOpen.add(family); paintModels(); };
    bar.appendChild(edit);
    bar.appendChild(flavorReset(f));
    card.appendChild(bar);
  }
  card.appendChild(usedBy(family));
  return card;
}

const flavorYours = (f) => Object.keys(f.provenance || {}).some((k) => isYours(f.provenance, k));

function flavorReset(f) {
  const reset = el('button', 'btn', 'Reset to default');
  reset.disabled = !!M.roles.error || !flavorYours(f);
  reset.title = flavorYours(f) ? 'Remove your notes for this model; the defaults come back' : 'Already the default';
  reset.onclick = () => rolesWrite('/api/models/flavor/reset', { family: f.family }, `${f.family} notes are back to their default.`, () => { delete M.flavorDrafts[f.family]; });
  return reset;
}

/** A card's edit form: likes, quirks, how to brief it, its effort. Drafts are kept in M.flavorDrafts. */
function flavorForm(f, marked) {
  const R = M.roles;
  const { family } = f;
  const box = el('div', 'models-flavor');
  const d = M.flavorDrafts[family] ??= {
    likes: (f.flavor.likes || []).join('\n'), quirks: (f.flavor.quirks || []).join('\n'), brief: f.flavor.brief || '', effort: f.flavor.effort || '',
    avoid: [...(f.flavor.avoid || [])],
  };
  const grid = el('div', 'roles-form flavor-form');
  const field = (label, input, k) => {
    const w = el('label', 'roles-field');
    const l = el('span', 'roles-label', label);
    if (marked(k)) l.appendChild(changedMark());
    w.appendChild(l);
    w.appendChild(input);
    grid.appendChild(w);
    return input;
  };
  const likes = field('Strengths (one per line)', el('textarea', 'models-input flavor-likes'), 'likes');
  likes.value = d.likes; likes.rows = 3; likes.oninput = () => { d.likes = likes.value; };
  const quirks = field('Weaknesses (one per line)', el('textarea', 'models-input flavor-quirks'), 'quirks');
  quirks.value = d.quirks; quirks.rows = 3; quirks.oninput = () => { d.quirks = quirks.value; };
  const brief = field(`Briefing tips (up to ${R.limits.brief} characters)`, el('textarea', 'models-input flavor-brief'), 'brief');
  brief.value = d.brief; brief.rows = 3; brief.maxLength = R.limits.brief; brief.oninput = () => { d.brief = brief.value; };
  const effort = field('Default effort (when a role sets none)', el('select', 'models-input roles-select flavor-effort'), 'effort');
  effort.appendChild(el('option', null, '(none)')).value = '';
  d.effort = effortOptions(effort, [family], d.effort, f.flavor.effort || '');
  effort.value = d.effort; effort.onchange = () => { d.effort = effort.value; };
  box.appendChild(grid);
  box.appendChild(avoidPicker(d, marked('avoid')));
  const bar = el('div', 'models-edit model-card-buttons');
  const lines = (t) => t.split('\n').map((x) => x.trim()).filter(Boolean);
  const save = el('button', 'btn primary', 'Save');
  save.disabled = !!R.error;
  save.onclick = async () => {
    const fields = { likes: lines(d.likes), quirks: lines(d.quirks), brief: d.brief.trim(), effort: d.effort, avoid: d.avoid };
    await rolesWrite('/api/models/flavor/set', { family, fields }, `${family} notes saved.`, () => { delete M.flavorDrafts[family]; M.flavorOpen.delete(family); }, family);
  };
  const cancel = el('button', 'btn ghost', 'Cancel');
  cancel.onclick = () => { delete M.flavorDrafts[family]; delete M.writeErrors[family]; M.flavorOpen.delete(family); paintModels(); };
  bar.appendChild(save);
  bar.appendChild(cancel);
  bar.appendChild(flavorReset(f));
  box.appendChild(bar);
  if (M.writeErrors[family]) box.appendChild(writeError(M.writeErrors[family]));
  return box;
}

/** "Avoid for": one checkbox per role, plus any name already listed that no role has, so saving never drops it. */
function avoidPicker(d, changed) {
  const R = M.roles;
  const box = el('fieldset', 'avoid-picker');
  const legend = el('legend', 'roles-label', 'Avoid for (roles this model should not be given)');
  if (changed) legend.appendChild(changedMark());
  box.appendChild(legend);
  const names = [...R.roles.map((r) => r.name), ...d.avoid.filter((n) => !R.roles.some((r) => r.name === n))];
  for (const name of names) {
    const lab = el('label', 'avoid-option');
    const cb = el('input');
    cb.type = 'checkbox';
    cb.value = name;
    cb.checked = d.avoid.includes(name);
    cb.onchange = () => { d.avoid = names.filter((n) => (n === name ? cb.checked : d.avoid.includes(n))); };
    lab.appendChild(cb);
    lab.appendChild(el('span', null, avoidLabel(name)));
    box.appendChild(lab);
  }
  return box;
}

/** Which roles lean on a model, and which files call model-id for it: a quiet button to a dialog (no folds). */
let usedByAsk = 0;
function usedBy(family) {
  const R = M.roles;
  const jobs = R.roles.filter((r) => r.use.includes(family) || r.alt === family)
    .map((r) => (r.use[0] === family ? r.name : r.use.includes(family) ? `${r.name} (alternative)` : `${r.name} (second opinion)`));
  const box = el('div', 'models-where model-used');
  // Nothing to open when no role uses it: one plain line.
  if (!jobs.length) { box.appendChild(el('div', 'scope-note model-used-none', 'Not used by any role')); return box; }
  const b = el('button', 'btn ghost model-used-toggle', `Used by ${plural(jobs.length, 'role')}`);
  b.setAttribute('aria-haspopup', 'dialog');
  b.onclick = async () => {
    const ask = ++usedByAsk;
    if (!M.where[family]) {
      let w;
      try { w = await api('GET', `/api/models/where?family=${encodeURIComponent(family)}`); }
      catch (e) { w = { hits: [], error: e.message }; }
      M.where[family] = w;
      // A late answer: the user left Models, or pressed another "Used by" since. Keep the result, open nothing.
      if (S.view !== 'models' || ask !== usedByAsk) return;
    }
    const w = M.where[family];
    const body = el('div', 'pk-dialog-body models-where');
    body.appendChild(el('div', 'scope-note model-used-jobs', `Roles: ${jobs.join(', ')}`));
    if (w.error) body.appendChild(el('div', 'scope-note', w.error));
    else if (!w.hits.length) body.appendChild(el('div', 'scope-note', 'No skill, config or CLAUDE.md calls it.'));
    else {
      body.appendChild(el('div', 'scope-note', 'Files that call it:'));
      for (const h of w.hits) {
        const line = el('div', 'models-where-hit');
        line.appendChild(el('span', 'models-where-file', `${h.file}:${h.line}`));
        line.appendChild(el('span', 'models-where-text', h.text));
        body.appendChild(line);
      }
      if (w.truncated) body.appendChild(el('div', 'scope-note', 'Showing the first matches only.'));
    }
    pkDialog(`${famLabel(family)}: used by`, body, b,
      () => [...document.querySelectorAll('.model-card')].find((k) => k.dataset.family === family)?.querySelector('.model-used-toggle'));
  };
  box.appendChild(b);
  return box;
}

/* ── Describe your models (lib/describe.js) ──────────────────────────── */

function describeSection() {
  const D = M.describe;
  const sec = el('div', 'models-describe model-describe-card');
  sec.appendChild(el('h3', 'models-subhead', 'Describe your models'));
  const info = M.roles?.describe;
  if (!info) { sec.appendChild(el('div', 'scope-note', M.rolesError || 'reading…')); return sec; }
  sec.appendChild(el('div', 'scope-sub models-roles-sub',
    'Say in plain words what each model is good at, what to watch for, and who should advise, review or build. An AI turns that into roles and model notes, shown as a change to roles.json; nothing is written until you accept it.'));
  if (!info.ready) sec.appendChild(el('div', 'scope-note describe-backend', `Describe is unavailable: ${info.why}`));
  const ta = el('textarea', 'models-input describe-text');
  ta.rows = 5;
  ta.maxLength = info.limits.description;
  ta.placeholder = 'e.g. Sol is my main builder but over-builds without limits. Astra reviews every diff. Fable only advises, at high effort.';
  ta.value = D.text;
  ta.disabled = D.busy;
  const count = el('div', 'scope-note describe-count', `${D.text.length} / ${info.limits.description}`);
  ta.oninput = () => { D.text = ta.value; count.textContent = `${D.text.length} / ${info.limits.description}`; };
  sec.appendChild(ta);
  sec.appendChild(count);
  const bar = el('div', 'models-edit');
  const go = el('button', 'btn primary describe-go');
  if (D.busy) go.appendChild(el('span', 'spinner'));
  go.appendChild(document.createTextNode(D.busy ? 'Reading your description…' : 'Describe'));
  go.disabled = D.busy || !info.ready || !!D.proposal;
  go.onclick = runDescribe;
  bar.appendChild(go);
  if (D.busy) {
    const cancel = el('button', 'btn ghost describe-cancel', 'Cancel');
    cancel.onclick = async () => {
      cancel.disabled = true;
      try { await api('POST', '/api/models/roles/describe/cancel'); } catch (e) { notice('error', e.message, null, true); }
    };
    bar.appendChild(cancel);
  }
  sec.appendChild(bar);
  if (D.error) {
    const n = el('div', 'notice error describe-error');
    n.setAttribute('role', 'alert');
    n.appendChild(el('div', null, D.error));
    sec.appendChild(n);
  }
  if (D.proposal) sec.appendChild(proposalView(D.proposal));
  return sec;
}

async function runDescribe() {
  const D = M.describe;
  D.busy = true; D.error = null; D.proposal = null;
  paintModels();
  try {
    const r = await api('POST', '/api/models/roles/describe', { description: D.text });
    if (r.unchanged) notice('ok', 'The AI read your description as no change to roles.json.');
    else D.proposal = r;
  } catch (e) {
    D.error = e.message;
  }
  D.busy = false;
  if (S.view === 'models') paintModels();
}

function proposalView(p) {
  const box = el('div', 'describe-proposal');
  box.appendChild(el('div', 'describe-caveat', 'This is the AI’s reading of your description, not a check of it. Review every line before accepting: flavor text becomes part of other agents’ instructions.'));
  box.appendChild(el('div', 'scope-note', `roles.json, before → after (${p.backend.modelLabel || p.backend.model}):`));
  const pre = el('pre', 'describe-diff');
  for (const l of p.diff) {
    const line = el('div', `diff-line${l.op === '+' ? ' add' : l.op === '-' ? ' del' : ''}`, `${l.op} ${l.line}`);
    pre.appendChild(line);
  }
  box.appendChild(pre);
  if (p.conflicts?.length) {
    const w = el('div', 'describe-conflicts');
    w.appendChild(el('div', null, 'Accepting this would create these conflicts (it still saves):'));
    for (const c of p.conflicts) w.appendChild(el('div', 'roles-conflict', conflictText(c)));
    box.appendChild(w);
  }
  const bar = el('div', 'models-edit');
  const acc = el('button', 'btn primary describe-accept', 'Accept');
  acc.onclick = async () => {
    acc.disabled = true;
    let r;
    try { r = await api('POST', '/api/models/roles/proposal/accept', { id: p.id }); }
    catch (e) {
      M.describe.proposal = null;
      M.describe.error = e.message;
      await loadRoles();
      return;
    }
    M.describe.proposal = null;
    M.describe.text = '';
    M.roleDrafts = {}; M.flavorDrafts = {};
    notice('ok', 'roles.json updated from your description.' + (r.warnings?.length ? ` (${r.warnings.join(' ')})` : ''));
    await reloadModelRows();
    await loadRoles();
  };
  const rej = el('button', 'btn ghost describe-reject', 'Reject');
  rej.onclick = async () => {
    try { await api('POST', '/api/models/roles/proposal/reject', { id: p.id }); } catch {}
    M.describe.proposal = null;
    paintModels();
  };
  bar.appendChild(acc);
  bar.appendChild(rej);
  box.appendChild(bar);
  return box;
}

/* ── the model guide block (lib/model-guide.js) ─────────────────────── */

const GUIDE_CHIPS = {
  absent: 'Not added', current: 'Up to date', stale: 'Out of date', edited: 'Edited by hand',
  malformed: 'Markers broken', 'not-installed': 'Not installed', 'roles-invalid': 'Roles invalid',
  'source-invalid': 'Source unavailable', 'not-utf8': 'Not UTF-8', error: 'Can’t use',
};
const guideChip = (t) => (t.status === 'error' && t.reason === 'too-large' ? 'Too large' : GUIDE_CHIPS[t.status] || t.status);
const guideByKey = (key) => M.guide?.targets.find((t) => t.key === key);

/** Out of date in N files: one per real file, so two targets sharing one count once. */
function staleGuides() {
  const out = [];
  for (const t of M.guide?.targets || []) {
    if (!t.viaClaude && t.status === 'stale' && !out.some((o) => t.sharedWith?.includes(o.key))) out.push(t);
  }
  return out;
}

function guideStrip() {
  const stale = staleGuides();
  if (!stale.length) return null;
  const strip = el('div', 'guide-stale');
  strip.setAttribute('role', 'status');
  strip.appendChild(el('span', 'guide-stale-text', `Your model guide in ${plural(stale.length, 'file')} is out of date`));
  const go = el('button', 'btn primary guide-review', 'Review and update');
  go.disabled = stale.every((t) => M.guideTop.has(t.key) && M.guideProposals[t.key]);
  go.onclick = () => { go.disabled = true; reviewGuide(); };
  strip.appendChild(go);
  return strip;
}

/** Propose an update for every out-of-date file and show the diffs at the top of Models, Accept and Cancel beside each. */
async function reviewGuide() {
  // The save's "needs updating" notice has done its job once the review is open.
  if ($('notice-slot').querySelector('.notice-action')) clearNotice();
  if (S.view !== 'models') { openModels?.(); }
  for (const t of staleGuides()) {
    M.guideTop.add(t.key);
    if (!M.guideProposals[t.key]) await proposeGuide(t.key, 'update', false);
  }
  if (S.view !== 'models' || !M.data) return;
  paintModels();
  $('content').scrollTop = 0;
  $('content').querySelector('.guide-review-top .guide-accept')?.focus();
}

/** The proposals opened from the banner, right under it. */
function guideReviewTop() {
  const keys = [...M.guideTop].filter((k) => M.guideProposals[k]);
  if (!keys.length) return null;
  const box = el('div', 'guide-review-top');
  for (const k of keys) box.appendChild(guideProposalView(M.guideProposals[k]));
  return box;
}

/** One proposal, shown as a diff; nothing is written until Accept. */
async function proposeGuide(key, action, repaint = true) {
  try { M.guideProposals[key] = await api('POST', '/api/model-guide/propose', { target: key, action }); }
  catch (e) {
    notice('error', e.message, null, true);
    if (e.status === 409) await loadGuide();
    return;
  }
  if (repaint) paintModels();
}

function guideSection() {
  const sec = el('div', 'models-guide');
  sec.appendChild(el('h3', 'models-subhead', 'Model guide'));
  sec.appendChild(el('div', 'scope-sub models-roles-sub',
    'Agents read this file at the start of every session. The block tells them which model does each role.'));
  if (!M.guide) { sec.appendChild(el('div', 'scope-note', M.guideError || 'reading…')); return sec; }
  const add = el('button', 'btn', M.guideAdding ? 'Cancel' : 'Add a CLI');
  add.onclick = () => {
    M.guideAdding = !M.guideAdding;
    paintModels();
    if (M.guideAdding) $('content').querySelector('.guide-add input')?.focus();
  };
  sec.appendChild(add);
  if (M.guideAdding) sec.appendChild(guideTargetForm());
  for (const warning of M.guide.registryWarnings || []) sec.appendChild(el('div', 'scope-note guide-warn', warning));
  if (M.guide.rolesError) {
    const n = el('div', 'notice error guide-roles-error');
    n.appendChild(el('div', null, 'Roles invalid — fix in Models → Roles. The guide can’t be added or updated until then; removing it still works.'));
    n.appendChild(el('div', 'models-error-text', M.guide.rolesError));
    sec.appendChild(n);
  }
  const list = el('div', 'guide-list');
  for (const t of M.guide.targets) list.appendChild(guideRow(t));
  sec.appendChild(list);
  return sec;
}

function guideTargetForm() {
  const form = el('form', 'guide-add');
  const fields = {};
  for (const [key, label] of [['label', 'CLI name'], ['home', 'Home folder'], ['file', 'Instruction file name']]) {
    const field = el('label', null, label);
    const input = el('input', 'models-input');
    input.required = true;
    field.appendChild(input);
    form.appendChild(field);
    fields[key] = input;
  }
  fields.label.maxLength = 60;
  const save = el('button', 'btn primary', 'Add');
  form.appendChild(save);
  form.onsubmit = async (event) => {
    event.preventDefault();
    save.disabled = true;
    try {
      await api('POST', '/api/model-guide/targets', Object.fromEntries(Object.entries(fields).map(([key, input]) => [key, input.value])));
    } catch (e) {
      save.disabled = false;
      notice('error', e.message, null, true);
      return;
    }
    M.guideAdding = false;
    clearNotice();
    await loadGuide();
  };
  return form;
}

function guideRow(t) {
  const row = el('div', `guide-row ${t.status}`);
  row.dataset.target = t.key;
  const line = el('div', 'guide-line');
  const where = el('span', 'guide-path', t.path);
  if (t.custom || t.viaClaude) line.appendChild(el('span', 'guide-label', t.label));
  line.appendChild(where);
  if (t.linkedTo) line.appendChild(el('span', 'guide-link', `→ ${t.linkedTo}`));
  line.appendChild(el('span', `guide-chip ${t.status}${t.reason ? ` ${t.reason}` : ''}`, guideChip(t)));
  const acts = el('span', 'guide-actions');
  const busy = !!M.guideProposals[t.key];
  const blocked = !!M.guide.rolesError;
  const button = (text, action, enabled) => {
    const b = el('button', `btn ghost models-alert-btn guide-${action}`, text);
    b.disabled = busy || !enabled;
    b.onclick = () => proposeGuide(t.key, action);
    acts.appendChild(b);
  };
  if (t.canTemplate) {
    button('Create from template', 'template', !blocked || t.viaClaude);
  } else if (!t.viaClaude && t.status === 'absent' && (!t.newFile || t.key === 'claude')) {
    button('Add', 'install', !blocked);
  }
  if (!t.viaClaude && (t.status === 'stale' || t.status === 'edited')) button('Update', 'update', !blocked);
  if (!t.viaClaude && ['current', 'stale', 'edited', 'roles-invalid'].includes(t.status)) button('Remove', 'remove', true);
  if (t.custom) {
    const remove = el('button', 'btn ghost', 'Remove CLI');
    remove.title = 'Remove this CLI from the list and keep its file';
    remove.disabled = busy;
    remove.onclick = async () => {
      remove.disabled = true;
      try { await api('POST', '/api/model-guide/targets/remove', { key: t.key }); }
      catch (e) { remove.disabled = false; notice('error', e.message, null, true); return; }
      await loadGuide();
    };
    acts.appendChild(remove);
  }
  line.appendChild(acts);
  row.appendChild(line);

  const note = (text, cls = '') => row.appendChild(el('div', `scope-note guide-note${cls ? ` ${cls}` : ''}`, text));
  if (t.viaClaude) {
    note('The model guide comes from Claude’s file.');
    if (t.hookUpdate) note(t.hookUpdate, 'guide-warn');
    else note(t.hookInstalled ? 'Session hook installed.' : 'Session hook is not installed. Cursor can’t read this note without it.');
  }
  const fileStatus = t.viaClaude ? t.noteStatus : t.status;
  if (fileStatus === 'not-installed') note(`${t.label} isn’t installed here. ACS never creates its folder.`);
  if (t.key === 'claude' && t.newFile) note('Add proposes a new file holding only the block.');
  if (t.newFile && t.key !== 'claude' && !t.canTemplate && t.linkedTo) note('Create from template needs an unused file name. This link already uses that name.', 'guide-warn');
  if (!t.viaClaude && fileStatus === 'malformed') note(`The markers are broken (${t.reason}, line${t.lines.length > 1 ? 's' : ''} ${t.lines.join(', ')}). Fix or delete those lines by hand.`, 'guide-warn');
  if (!t.viaClaude && fileStatus === 'edited') note('Someone edited the block by hand. Update or Remove replaces those edits.', 'guide-warn');
  if (fileStatus === 'error' || fileStatus === 'not-utf8') note(t.message || 'This file can’t be used.', 'guide-warn');
  if (t.sharedWith?.length) {
    const others = t.sharedWith.map((k) => guideByKey(k)?.path || k).join(', ');
    note(`Shared with ${others}: it is the same file, so a change here changes every target sharing it.`, 'guide-shared');
  }
  // An update opened from the banner is shown at the top, not twice.
  if (M.guideProposals[t.key] && M.guideTop.has(t.key)) note('Its update is open at the top of the page.', 'guide-at-top');
  else if (M.guideProposals[t.key]) row.appendChild(guideProposalView(M.guideProposals[t.key]));
  const agreement = M.agreement?.targets?.find((target) => target.key === t.key);
  if (agreement) row.appendChild(agreementRow(agreement, t));
  return row;
}

function agreementRow(t, guide) {
  const section = el('div', 'guide-agreement');
  const line = el('div', 'guide-line');
  const label = {
    'via-claude': "reads Claude's file — nothing to carry", source: 'Source file', unsupported: 'No agreement target',
  }[t.status] || guideChip(t);
  line.appendChild(el('span', 'guide-label', 'Agreement'));
  if (t.path && t.path !== guide.path) line.appendChild(el('span', 'guide-path', t.path));
  line.appendChild(el('span', `guide-chip ${t.status}`, label));

  const acts = el('span', 'guide-actions');
  const proposal = M.agreementProposals[t.key];
  const sourceError = M.agreement.sourceError;
  const button = (label, action) => {
    const b = el('button', `btn ghost models-alert-btn agreement-${action}`, label);
    b.disabled = !!proposal || (action !== 'remove' && !!sourceError);
    b.onclick = async () => {
      b.disabled = true;
      try { M.agreementProposals[t.key] = await api('POST', '/api/agreement/propose', { target: t.key, action }); }
      catch (e) {
        notice('error', e.message, null, true);
        if (e.status === 409) await loadGuide();
        else b.disabled = false;
        return;
      }
      paintModels();
    };
    acts.appendChild(b);
  };
  if (t.status === 'absent') button('Add agreement', 'install');
  if (t.status === 'stale' || t.status === 'edited') button('Update agreement', 'update');
  if (['current', 'stale', 'edited', 'source-invalid'].includes(t.status)) button('Remove agreement', 'remove');
  line.appendChild(acts);
  section.appendChild(line);
  if (t.status === 'source' && sourceError) section.appendChild(el('div', 'scope-note guide-note guide-warn', sourceError));
  if (t.status === 'malformed') section.appendChild(el('div', 'scope-note guide-note guide-warn', `Agreement markers are broken (${t.reason}, lines ${t.lines.join(', ')}).`));
  if (t.message) section.appendChild(el('div', 'scope-note guide-note guide-warn', t.message));
  if (proposal) section.appendChild(guideProposalView(proposal, true));
  return section;
}

function guideProposalView(p, agreement = false) {
  const box = el('div', 'describe-proposal guide-proposal');
  box.dataset.target = p.target;
  const name = agreement ? 'agreement' : 'model guide';
  const route = agreement ? '/api/agreement' : '/api/model-guide';
  const verb = { template: 'Create', install: `Add the ${name} to`, update: `Update the ${name} in`, remove: `Remove the ${name} from` }[p.action];
  const clearProposal = () => {
    if (agreement) delete M.agreementProposals[p.target];
    else {
      delete M.guideProposals[p.target];
      M.guideTop.delete(p.target);
    }
  };
  if (p.overwritesEdits) {
    const w = el('div', 'notice error guide-overwrites');
    w.setAttribute('role', 'alert');
    w.appendChild(el('div', null, 'This block was edited by hand. Accepting replaces those edits with what ACS generates.'));
    box.appendChild(w);
  }
  box.appendChild(el('div', 'scope-note', `${verb} ${p.path}${p.newFile ? ' (new file)' : ''}, before → after:`));
  if (p.note) box.appendChild(el('div', 'scope-note', p.note));
  if (p.sharedWith?.length) box.appendChild(el('div', 'scope-note guide-shared', `This also changes ${p.sharedWith.map((k) => guideByKey(k)?.path || k).join(', ')}: the same file.`));
  if (/\r\n/.test(p.current) || /\r\n/.test(p.proposed)) box.appendChild(el('div', 'scope-note guide-eol', 'This file uses CRLF line endings; they are kept.'));
  const endsNl = (s) => s === '' || /\n$/.test(s);
  if (p.current !== '' && endsNl(p.current) !== endsNl(p.proposed)) {
    box.appendChild(el('div', 'scope-note guide-eol', `The file’s last line changes: before it ${endsNl(p.current) ? 'ends' : 'doesn’t end'} with a newline, after it ${endsNl(p.proposed) ? 'does' : 'doesn’t'}.`));
  }
  box.appendChild(diffView(p.current, p.proposed, p.newFile ? 'no file' : 'now', 'after'));
  const bar = el('div', 'models-edit');
  const acc = el('button', 'btn primary guide-accept', 'Accept');
  acc.onclick = async () => {
    acc.disabled = true;
    let r;
    try { r = await api('POST', `${route}/accept`, { id: p.id }); }
    catch (e) {
      clearProposal();
      notice('error', e.message, null, true);
      await loadGuide();
      return;
    }
    clearProposal();
    for (const k of p.sharedWith || []) { delete M.guideProposals[k]; M.guideTop.delete(k); }
    const subject = agreement ? 'Agreement' : 'Model guide';
    const done = { template: 'Created', install: `${subject} added to`, update: `${subject} updated in`, remove: `${subject} removed from` }[p.action];
    if (r.warnings?.length) notice('error', `${done} ${p.path}, with a warning:`, r.warnings, true);
    else notice('ok', `${done} ${p.path}.`);
    await loadGuide();
  };
  const cancel = el('button', 'btn ghost guide-cancel', 'Cancel');
  cancel.onclick = async () => {
    clearProposal();
    try { await api('POST', `${route}/reject`, { id: p.id }); } catch {}
    paintModels();
  };
  bar.appendChild(acc);
  bar.appendChild(cancel);
  box.appendChild(bar);
  return box;
}

/* ── assist chat ─────────────────────────────────────────────────────── */
/**
 * Sessions are the unit of work: one thread about one topic, kept across drawer
 * open/close and page reloads. Up to MAX_SESSIONS are retained; the CLI session
 * behind a thread is an implementation detail that changes when you compact,
 * while the thread itself keeps its identity.
 */
const MAX_SESSIONS = 5;
const CONTEXT_LIMIT = 200_000;
const SESSIONS_KEY = 'acs.sessions.v2';

const C = {
  sessions: [],
  activeId: null,
  busy: false,
  stream: '',
  startedAt: 0,
  running: null,        // {harness, model} captured at submit — see sendTurn
  phase: null,          // 'finding' while Assist is loading the files it asked for
  progress: 0,          // characters of a reply still being classified (request rounds are not shown)
  turnId: null,         // the running turn, so a removal can reach it (POST /api/chat/block)
  batch: false,         // an Accept all is in flight: every Accept waits for it
  abort: null,
  draft: '',
  picker: null,
  harness: null,        // reconciled against the server's detected list at boot
  model: null,          // ...and so is this: the default is the harness's, from the registry
};

/* ── harness ─────────────────────────────────────────────────────────── */
/**
 * Which CLI runs Assist. The choice is explicit and sticky: it never follows
 * the file you have open. A model that changes underneath you as you move
 * between files produces "why did this answer get worse" reports that nobody
 * can reproduce.
 */
const harnesses = () => S.registry?.harnesses ?? [];
const harnessOf = (id) => harnesses().find((h) => h.id === id) || null;
const harnessLabel = (id) => harnessOf(id)?.label ?? id ?? 'no CLI';
/** The server sends each harness's models as [{id,label}] — its own allowlist. */
const modelsOf = (h) => h?.models ?? [];

/**
 * Reconcile the stored choice with what the server actually detected. A harness
 * that has gone away is reported, not swapped out from under you — the whole
 * point of the picker is that you know what answered.
 */
function resolveHarness() {
  const list = harnesses();
  if (!list.length) { C.harness = null; return; }
  const want = C.harness;
  const h = harnessOf(want) ?? harnessOf(S.registry.defaultHarness) ?? list[0];
  if (want && h.id !== want) {
    notice('warn', `${want} is no longer available here — Assist switched to ${h.label}.`, null, true);
  }
  if (h.id !== C.harness) {
    C.harness = h.id;
    // Moved off a harness you had chosen — its model means nothing here. With
    // nothing stored (first run, or a session written before the picker) the
    // model below is still valid and worth keeping.
    if (want) C.model = h.defaultModel;
  }
  // A stored id the registry has since replaced follows its family forward,
  // rather than silently resetting to the default.
  if (!modelsOf(h).some((m) => m.id === C.model) && Object.hasOwn(h.retired ?? {}, C.model)) {
    C.model = h.retired[C.model];
  }
  // A stored model may belong to a harness you have since left.
  if (!modelsOf(h).some((m) => m.id === C.model)) C.model = h.defaultModel;
  saveSessions();
}

const PRESETS = [
  ['Tighten', 'Tighten the attached file. Cut filler and hedging. Preserve every rule, path, command and threshold exactly. Do not add rules.'],
  ['Critique', 'Review the attached file and give me the three most important problems — ambiguous rules, contradictions, or anything stale. Be specific and quote the text. Do not rewrite it.'],
  ['Improve description', 'Improve only the `description` field in the frontmatter so the model loads this skill at the right moment. Leave everything else byte-identical.'],
];

const COMPACT_PROMPT =
  'Summarise this conversation so it can continue in a fresh context. Cover: what we are working on, ' +
  'decisions made, edits already applied, and anything still pending. Be dense and specific — file paths, ' +
  'exact wording we settled on, open questions. No preamble. This summary is the only thing that survives.';

function newSession(mentions = []) {
  return {
    id: 's' + Math.random().toString(36).slice(2, 10),
    title: 'New session',
    mentions: [...mentions],
    loaded: [],           // files Assist pulled in: [{display, readOnly, cls, kind}]
    blocked: [],          // paths the user removed: never sent or pulled in again
    messages: [],
    slots: {},            // harness id -> its CLI session, seed and stats
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

/**
 * Per-harness CLI state inside one thread. The transcript is yours, but the CLI
 * session under it belongs to whichever harness produced it: switching harness
 * parks that slot and opens a fresh one, and switching back resumes where you
 * were. A Claude session id is never offered to grok — the server refuses the
 * pair, and the client has no business asking.
 */
function newSlot() {
  return {
    cliSessionId: null,
    seed: null,
    compactions: 0,
    stats: { turns: 0, contextTokens: 0, costUsd: 0, baselineTokens: 0 },
  };
}
const slotOf = (s, harness = C.harness) => s?.slots?.[harness || 'none'] ?? null;
function slotFor(s, harness = C.harness) {
  const key = harness || 'none';
  s.slots ||= {};
  return (s.slots[key] ||= newSlot());
}

function active() {
  return C.sessions.find((s) => s.id === C.activeId) || null;
}

function ensureSession() {
  let s = active();
  if (!s) {
    if (!C.sessions.length) {
      s = newSession(S.file ? [S.file.path] : []);
      C.sessions.unshift(s);
    } else {
      s = C.sessions[0];
    }
    C.activeId = s.id;
  }
  return s;
}

function saveSessions() {
  try {
    localStorage.setItem(SESSIONS_KEY, JSON.stringify({
      activeId: C.activeId,
      harness: C.harness,
      model: C.model,
      sessions: C.sessions.map((s) => ({
        ...s,
        // Proposals are dropped: by next load the file may have moved on, and a
        // stale diff must never remain applyable.
        messages: s.messages.map((m) => ({
          role: m.role, text: m.text, error: m.error, note: m.note,
          mentions: m.mentions, harness: m.harness, pulled: m.pulled, scope: m.scope,
        })),
      })),
    }));
  } catch { /* quota or private mode */ }
}

function restoreSessions() {
  try {
    const raw = localStorage.getItem(SESSIONS_KEY);
    if (!raw) return;
    const t = JSON.parse(raw);
    C.sessions = (t.sessions || []).slice(0, MAX_SESSIONS).map((s) => {
      // Sessions written before the picker have one flat CLI session, and it
      // can only have come from Claude.
      const { cliSessionId, seed, stats, compactions, ...rest } = s;
      return {
        ...rest,
        loaded: Array.isArray(s.loaded) ? s.loaded : [],
        blocked: Array.isArray(s.blocked) ? s.blocked : [],
        slots: s.slots ?? {
          claude: {
            cliSessionId: cliSessionId ?? null,
            seed: seed ?? null,
            compactions: compactions ?? 0,
            stats: { ...newSlot().stats, ...(stats || {}) },
          },
        },
        messages: (s.messages || []).map((m) => ({ ...m, proposals: [] })),
      };
    });
    C.activeId = t.activeId && C.sessions.some((s) => s.id === t.activeId) ? t.activeId : (C.sessions[0]?.id ?? null);
    if (t.harness) C.harness = t.harness;
    if (t.model) C.model = t.model;
  } catch { /* corrupt store — start clean */ }
}

/** Context is a property of the CLI session, so it is read per harness slot. */
function contextPct(s) {
  return Math.min(100, Math.round(((slotOf(s)?.stats.contextTokens || 0) / CONTEXT_LIMIT) * 100));
}
const contextLeft = (s) => 100 - contextPct(s);

/** Tokens attributable to this conversation, excluding fixed harness overhead. */
function conversationTokens(s) {
  const st = slotOf(s)?.stats;
  if (!st?.baselineTokens) return 0;
  return Math.max(0, (st.contextTokens || 0) - st.baselineTokens);
}
/** Below this, compaction frees less than it costs to run. */
const COMPACT_WORTH_IT = 15_000;

function titleFor(s) {
  if (s.title && s.title !== 'New session') return s.title;
  const firstUser = s.messages.find((m) => m.role === 'user');
  if (firstUser) return firstUser.text.replace(/\s+/g, ' ').slice(0, 42);
  if (s.mentions.length) return s.mentions[0].split('/').pop();
  return 'New session';
}

/* ── drawer ──────────────────────────────────────────────────────────── */
/**
 * Notices float top-right — exactly where the open drawer keeps its session
 * row, so a sticky one sat over "+" and ×. While the drawer is open the slot
 * lives in it, below that row, still floating over the conversation.
 */
function placeNotices() {
  const slot = $('notice-slot');
  if ($('drawer').classList.contains('open')) $('drawer').insertBefore(slot, $('drawer-body'));
  else $('content').parentNode.insertBefore(slot, $('content'));
}

function openDrawer() {
  const d = $('drawer');
  if (!d.classList.contains('open') && !d.contains(document.activeElement)) C.opener = document.activeElement;
  d.classList.add('open');
  placeNotices();
  d.inert = false;
  d.removeAttribute('aria-hidden');
  $('scrim').classList.add('open');
  const s = ensureSession();
  // Default the target to whatever is open — still you pointing at it, just
  // without retyping what you are already looking at.
  if (!s.mentions.length && S.file) s.mentions = [S.file.path];
  renderChat();
  setTimeout(() => $('chat-input')?.focus(), 60);
}
/** Closed, the drawer leaves the tab order, and focus goes back to what opened it. */
function closeDrawer() {
  const d = $('drawer');
  if (!d.classList.contains('open')) return;
  d.classList.remove('open');
  placeNotices();
  d.inert = true;
  d.setAttribute('aria-hidden', 'true');
  $('scrim').classList.remove('open');
  const back = C.opener && document.body.contains(C.opener) && C.opener !== document.body ? C.opener : $('btn-assist');
  C.opener = null;
  back.focus();
}

function allFiles() {
  const out = [];
  for (const g of S.registry?.groups || []) {
    for (const e of g.entries) {
      for (const f of e.files) out.push({ ...f, group: g.title, entry: e.label, harness: e.harness });
    }
  }
  return out;
}

function renderChat() {
  renderSessionBar();
  renderChatBody();
  renderCompose();
}

/* ── session bar ─────────────────────────────────────────────────────── */
function renderSessionBar() {
  const bar = $('session-bar');
  const s = active();
  bar.innerHTML = '';
  if (!s) { bar.hidden = true; return; }
  bar.hidden = false;

  // Switcher
  const row = el('div', 'sess-row');
  const sel = el('select', 'sess-select');
  C.sessions.forEach((x) => {
    const comp = slotOf(x)?.compactions ?? 0;
    const o = el('option', null,
      `${titleFor(x)}  ·  ${contextLeft(x)}% left${comp ? ` · compacted ×${comp}` : ''}`);
    o.value = x.id;
    if (x.id === C.activeId) o.selected = true;
    sel.appendChild(o);
  });
  sel.onchange = () => { C.activeId = sel.value; C.draft = ''; saveSessions(); renderChat(); };
  row.appendChild(sel);

  const add = el('button', 'btn ghost sess-btn', '+');
  add.title = `New session (${C.sessions.length}/${MAX_SESSIONS})`;
  add.onclick = createSession;
  row.appendChild(add);

  // Words, not a second ×: the drawer's close × sits just above.
  const del = el('button', 'btn ghost danger sess-del', 'Delete session');
  del.setAttribute('aria-label', 'Delete this session');
  del.title = 'Delete this session';
  del.onclick = deleteSession;
  row.appendChild(del);
  bar.appendChild(row);

  // Context meter — how much room is LEFT, which is the number that matters.
  // It describes the CURRENT harness's slot; switching harness shows that one.
  const sl = slotFor(s);
  const left = contextLeft(s);
  const label = el('div', 'sess-label');
  const big = el('span', 'sess-left', `${left}% context left`);
  if (left <= 15) big.classList.add('hot');
  else if (left <= 35) big.classList.add('warm');
  label.appendChild(big);
  const conv = conversationTokens(s);
  label.appendChild(el('span', 'sess-dim',
    `${sl.stats.turns} turn${sl.stats.turns === 1 ? '' : 's'}` +
    (sl.stats.baselineTokens
      ? ` · ${(conv / 1000).toFixed(1)}k conversation + ${(sl.stats.baselineTokens / 1000).toFixed(0)}k overhead`
      : ` · ${(sl.stats.contextTokens / 1000).toFixed(1)}k / 200k`)));
  if (sl.stats.costUsd) label.appendChild(el('span', 'sess-dim', `$${sl.stats.costUsd.toFixed(2)}`));

  const convo = conversationTokens(s);
  const compact = el('button', 'btn ghost sess-compact', 'Compact');
  compact.disabled = C.busy || !sl.cliSessionId || convo < COMPACT_WORTH_IT;
  compact.title = convo < COMPACT_WORTH_IT
    ? `Not worth it yet — only ${(convo / 1000).toFixed(1)}k of this context is the conversation. ` +
      `The other ${(sl.stats.baselineTokens / 1000).toFixed(0)}k is ${harnessLabel(C.harness)}'s own overhead and compaction cannot reclaim it.`
    : `Summarise ${(convo / 1000).toFixed(1)}k of conversation and continue in a fresh context. Same session.`;
  compact.onclick = compactSession;
  label.appendChild(compact);
  bar.appendChild(label);

  const meter = el('div', 'sess-meter');
  const fill = el('div', 'sess-fill');
  fill.style.width = `${Math.max(2, 100 - left)}%`;
  if (left <= 15) fill.classList.add('hot');
  else if (left <= 35) fill.classList.add('warm');
  meter.appendChild(fill);
  bar.appendChild(meter);

  if (left <= 15) {
    bar.appendChild(el('div', 'sess-warn',
      'Nearly full. Auto-compaction is off in your settings, so compact this thread or start a new one before the next turn.'));
  }
}

function createSession() {
  if (C.sessions.length >= MAX_SESSIONS) {
    notice('warn',
      `You're at the ${MAX_SESSIONS}-session cap. Delete one with × before starting another.`, null, true);
    return;
  }
  const s = newSession(S.file ? [S.file.path] : []);
  C.sessions.unshift(s);
  C.activeId = s.id;
  C.draft = '';
  saveSessions();
  renderChat();
}

function deleteSession() {
  const s = active();
  if (!s) return;
  if (s.messages.length && !confirm(`Delete "${titleFor(s)}"?\n\nThe conversation is discarded. Files and edits you already accepted are untouched.`)) return;
  C.sessions = C.sessions.filter((x) => x.id !== s.id);
  C.activeId = C.sessions[0]?.id ?? null;
  if (!C.sessions.length) ensureSession();
  saveSessions();
  renderChat();
}

/**
 * Manual compaction. Claude Code's own /compact does not work through
 * `-p --resume` — it reports success but the history is gone, verified. So we
 * ask for a summary, then continue the same thread on a fresh CLI session
 * seeded with it. Same session to you; new session id underneath.
 */
async function compactSession() {
  const s = active();
  const req = { harness: C.harness, model: C.model };
  const sl = slotFor(s ?? {}, req.harness);
  if (!s || C.busy || !sl.cliSessionId) return;

  C.busy = true;
  C.stream = '';
  C.startedAt = Date.now();
  C.running = req;
  C.abort = new AbortController();
  renderChat();
  clearInterval(tickTimer);
  tickTimer = setInterval(renderChatBody, 1000);

  try {
    const final = await streamChat({
      message: COMPACT_PROMPT,
      mentions: [],
      sessionId: sl.cliSessionId,
      harness: req.harness,
      model: req.model,
      onDelta: () => renderChatBody(),
    });
    // Fail closed: only an explicit ok:true is a success. The server has exactly one
    // `done` sender and it always sets `ok`, so a missing field means a malformed or
    // truncated stream — which must not persist a session id or render as a reply.
    if (final?.ok !== true) throw new Error(final?.error || 'The turn failed.');
    const summary = (C.stream || final?.text || '').trim();
    if (!summary) throw new Error('Compaction returned nothing — thread left as it was.');

    const turnsBefore = sl.stats.turns;
    sl.seed = summary;
    sl.cliSessionId = null;                // next turn starts fresh, seeded
    sl.compactions += 1;
    sl.stats.contextTokens = 0;
    sl.stats.baselineTokens = 0;
    s.messages = [{
      role: 'assistant',
      harness: req.harness,
      note: `Compacted ${turnsBefore} turn${turnsBefore === 1 ? '' : 's'} into a summary. The thread continues from here.`,
      text: summary,
    }];
    saveSessions();
    notice('ok', `Compacted — ${contextLeft(s)}% context free again.`);
  } catch (e) {
    if (e.name !== 'AbortError') notice('error', `Compaction failed: ${e.message}`, null, true);
  } finally {
    clearInterval(tickTimer);
    C.busy = false;
    C.stream = '';
    C.running = null;
    C.abort = null;
    renderChat();
  }
}

/* ── transcript ──────────────────────────────────────────────────────── */
function renderChatBody() {
  const body = $('drawer-body');
  const s = active();
  const atBottom = body.scrollHeight - body.scrollTop - body.clientHeight < 80;
  body.innerHTML = '';

  if (s && !s.messages.length && !C.busy) {
    const intro = el('div', 'chat-intro');
    intro.appendChild(el('p', 'assist-label', 'Ask for a change'));
    intro.appendChild(el('div', 'scope-sub',
      'Say what you want in plain words — "change X in all my review skills", "which files mention Astra?". Assist finds the files it needs; attaching one with @ is optional. Edits come back as diffs you accept per file — nothing is written until you do.'));
    const row = el('div', 'assist-actions');
    for (const [label, text] of PRESETS) {
      const chip = el('button', 'assist-chip', label);
      chip.onclick = () => { C.draft = text; renderCompose(); $('chat-input')?.focus(); };
      row.appendChild(chip);
    }
    intro.appendChild(row);
    body.appendChild(intro);
  }

  for (const m of s?.messages || []) body.appendChild(renderMessage(m));

  if (C.busy) {
    // Named for the harness that is actually running, not the one now picked —
    // you may have switched the dropdown while this turn was in flight.
    const run = C.running || { harness: C.harness };
    const secs = (Date.now() - C.startedAt) / 1000;
    const live = el('div', 'msg assistant');
    const meta = el('div', 'msg-meta');
    meta.appendChild(el('span', 'spinner'));
    meta.appendChild(el('span', null, `${harnessLabel(run.harness)} · ${secs.toFixed(0)}s`));
    live.appendChild(meta);
    const prose = stripEditBlocks(C.stream);
    live.appendChild(prose
      ? el('div', 'msg-text', prose)
      : el('div', 'msg-wait', C.phase === 'finding' ? 'Finding the files…'
        : C.progress ? `Writing… ${C.progress} characters` : waitingLine(run.harness, secs)));
    body.appendChild(live);
  }
  if (atBottom) body.scrollTop = body.scrollHeight;
}

/**
 * The silence before the first token is harness-sized — Claude's is ~5s, grok's
 * has been measured at 37s — and a harness with streams:false has no first
 * token at all, only the finished reply. Say which of those you are waiting on;
 * an unexplained spinner reads as a hang.
 */
function waitingLine(harness, secs) {
  if (harnessOf(harness)?.streams === false) {
    return 'Working — this CLI returns the whole reply at once, so nothing appears until it is done.';
  }
  return secs < 12 ? 'Working…' : 'Working — still waiting on the first token.';
}

/** Edit blocks are rendered as diffs below, so keep them out of the prose. */
function stripEditBlocks(text) {
  return text
    .replace(/^@@(EDIT|APPEND)[ \t]+.*$[\s\S]*?^@@END[ \t]*$/gm, '')
    .replace(/^@@(EDIT|APPEND)[ \t]+.*$[\s\S]*/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function renderMessage(m) {
  const wrap = el('div', `msg ${m.role}`);
  if (m.note) wrap.appendChild(el('div', 'msg-note', m.note));

  if (m.role === 'user') {
    wrap.appendChild(el('div', 'msg-text', m.text));
    if (m.mentions?.length) {
      const chips = el('div', 'msg-chips');
      for (const p of m.mentions) chips.appendChild(el('span', 'chip-mini', p.split('/').pop()));
      wrap.appendChild(chips);
    }
    return wrap;
  }
  // Threads can mix harnesses, so each reply says who wrote it.
  if (m.harness) wrap.appendChild(el('div', 'msg-meta', harnessLabel(m.harness)));
  if (m.pulled?.length) wrap.appendChild(pulledLine(m.pulled));
  // Computed by ACS from what it actually searched and loaded — never the model's claim.
  if (m.scope?.line) wrap.appendChild(el('div', 'msg-scope', m.scope.line));
  if (m.error) { wrap.appendChild(el('div', 'notice error', m.error)); return wrap; }

  const prose = stripEditBlocks(m.text);
  if (prose) {
    const t = el('div', 'msg-text md');
    t.innerHTML = renderMarkdown(prose);
    wrap.appendChild(t);
  }
  for (const p of m.proposals || []) wrap.appendChild(renderProposal(p));
  const all = renderAcceptAll(m);
  if (all) wrap.appendChild(all);
  return wrap;
}

/** "Assist pulled in N files", with a chip per file — what it read on its own. */
function pulledLine(list) {
  const box = el('div', 'pulled');
  box.appendChild(el('span', 'pulled-label', `Assist pulled in ${list.length} file${list.length === 1 ? '' : 's'}`));
  for (const f of list) {
    const chip = el('span', 'chip-mini pulled-chip', f.display.split('/').pop() === 'SKILL.md' ? f.display.split('/').slice(-2).join('/') : f.display.split('/').pop());
    chip.title = `${f.display} — pulled in by Assist${f.readOnly ? ' (read-only)' : ''}`;
    box.appendChild(chip);
  }
  return box;
}

/** Proposals Accept all may still act on: each has an id and no outcome yet. */
const pendingOf = (m) => (m.proposals || []).filter((p) => p.id && !p.error && !p.state && !p.busy);
/** An individual Accept in flight anywhere: Accept all waits for it, as it waits for Accept all. */
const anyBusy = () => C.sessions.some((s) => s.messages.some((m) => (m.proposals || []).some((p) => p.busy)));

/**
 * Accept all: shown for two or more pending proposals. It first lists exactly
 * which files it will write — full paths, the count — and applies only on
 * that confirmation; one batch at a time, every other Accept waiting for it.
 */
function renderAcceptAll(m) {
  const list = pendingOf(m);
  if (m.batchResult) {
    const r = m.batchResult;
    const box = el('div', 'accept-all-result', r.line);
    return box;
  }
  if (list.length < 2) return null;
  const box = el('div', 'accept-all');
  if (!m.confirmAll) {
    const b = el('button', 'btn primary', `Accept all (${list.length})`);
    b.disabled = C.batch || anyBusy();
    b.onclick = () => { m.confirmAll = list.map((p) => p.id); renderChatBody(); };
    box.appendChild(b);
    return box;
  }
  const chosen = list.filter((p) => m.confirmAll.includes(p.id));
  box.appendChild(el('div', 'accept-all-title', `Apply these ${chosen.length} files?`));
  const ul = el('ul', 'accept-all-list');
  for (const p of chosen) {
    const li = el('li', null, p.display);
    if (p.originLabel === 'pulled in by Assist') li.appendChild(el('span', 'item-badge', 'pulled in by Assist'));
    if (p.synced) li.appendChild(el('span', 'item-badge warn', 'synced'));
    ul.appendChild(li);
  }
  box.appendChild(ul);
  const synced = chosen.filter((p) => p.synced).length;
  if (synced) box.appendChild(el('div', 'prop-error', `${synced} of these ${synced === 1 ? 'is a synced skill' : 'are synced skills'}: the next sync overwrites ${synced === 1 ? 'it' : 'them'}. Applying confirms that.`));
  const row = el('div', 'prop-foot');
  const go = el('button', 'btn primary', `Apply ${chosen.length} file${chosen.length === 1 ? '' : 's'}`);
  go.disabled = C.batch || anyBusy();
  go.onclick = () => acceptAll(m, chosen);
  const no = el('button', 'btn ghost', 'Cancel');
  no.disabled = C.batch;
  no.onclick = () => { m.confirmAll = null; renderChatBody(); };
  row.append(go, no);
  box.appendChild(row);
  return box;
}

const OUTCOME_STATE = { applied: 'accepted', stale: 'stale', refused: 'refused', gone: 'gone', failed: 'failed' };

async function acceptAll(m, chosen) {
  if (C.batch || anyBusy()) return;
  // Only what is still pending now: a card accepted, rejected or withdrawn since the list was shown is left out.
  chosen = chosen.filter((p) => p.id && !p.error && !p.state && !p.busy);
  if (!chosen.length) { m.confirmAll = null; renderChatBody(); return; }
  C.batch = true;
  renderChatBody();
  try {
    const r = await api('POST', '/api/chat/accept-all', { ids: chosen.map((p) => p.id), ackSync: chosen.some((p) => p.synced) });
    const byId = new Map(r.results.map((x) => [x.id, x]));
    const counts = {};
    for (const p of chosen) {
      const x = byId.get(p.id);
      if (!x) continue;
      p.state = OUTCOME_STATE[x.outcome] || 'failed';
      p.result = x.message || null;
      counts[x.outcome] = (counts[x.outcome] || 0) + 1;
      if (x.outcome === 'applied') afterApplied(p, x);
    }
    const parts = Object.entries(counts).filter(([k]) => k !== 'applied').map(([k, n]) => `${n} ${k}`);
    m.batchResult = { line: `Applied ${counts.applied || 0} of ${chosen.length}${parts.length ? ` · ${parts.join(' · ')}` : ''}.` };
  } catch (e) {
    // The batch may have written some files before the reply was lost: say so, and keep each card as it was.
    notice('error', `Accept all did not report back (${e.message}). Some files may have been written; check History before retrying.`, null, true);
  } finally {
    C.batch = false;
    m.confirmAll = null;
    renderChatBody();
  }
}

/** A written proposal: the open editor follows it, and history counts it. */
function afterApplied(p, r) {
  if (S.file?.path === p.path && !S.revoked) {
    if (r.mtime) S.file.mtime = r.mtime;
    S.original = p.proposed;
    S.draft = p.proposed;
    renderAll();
  }
  if (S.registry?.history) S.registry.history.commits++;
}

const STATE_LINE = {
  accepted: ['prop-ok', 'Applied and versioned.'],
  rejected: ['prop-error', 'Rejected — nothing written.'],
  withdrawn: ['prop-error', 'Withdrawn — you removed this file from the session. Nothing written.'],
  stale: ['prop-error', 'The file changed since this was proposed — nothing written. Ask again.'],
  refused: ['prop-error', 'Refused — nothing written.'],
  gone: ['prop-error', 'This proposal expired or was already used — nothing written by it.'],
  failed: ['prop-error', 'Not applied.'],
};

function renderProposal(p) {
  const card = el('div', 'prop');
  const head = el('div', 'prop-head');
  head.appendChild(el('span', 'prop-path', p.display));
  if (p.originLabel === 'pulled in by Assist') head.appendChild(el('span', 'item-badge', 'pulled in by Assist'));
  if (!p.error) head.appendChild(el('span', 'item-badge', `${p.edits} edit${p.edits === 1 ? '' : 's'}`));
  card.appendChild(head);

  if (p.error) { card.appendChild(el('div', 'prop-error', p.error)); return card; }
  if (p.state && STATE_LINE[p.state]) {
    const [cls, text] = STATE_LINE[p.state];
    card.appendChild(el('div', cls, p.result && p.state !== 'accepted' ? `${text} ${p.result}` : text));
    return card;
  }

  const d = diffView(p.current, p.proposed, 'now', 'proposed');
  d.style.padding = '0';
  card.appendChild(d);
  if (p.synced) card.appendChild(el('div', 'prop-error', 'This skill is synced: the next sync overwrites this change.'));

  const foot = el('div', 'prop-foot');
  const accept = el('button', 'btn primary', p.needsAck ? 'Accept anyway' : 'Accept');
  accept.disabled = C.batch || p.busy === true;
  accept.onclick = () => acceptProposal(p);
  const reject = el('button', 'btn ghost', 'Reject');
  reject.disabled = C.batch || p.busy === true;
  reject.onclick = () => {
    p.state = 'rejected';
    if (p.id) api('POST', '/api/chat/reject', { ids: [p.id] }).catch(() => {});
    renderChatBody();
  };
  const open = el('button', 'btn ghost', 'Open file');
  open.onclick = () => {
    const entry = entryForFile(p.path);
    if (entry) { closeDrawer(); openEntry(entry, p.path); }
  };
  foot.append(accept, reject, open);
  card.appendChild(foot);
  return card;
}

async function acceptProposal(p) {
  if (C.batch || p.busy) return;
  p.busy = true;
  renderChatBody();
  try {
    const r = await api('POST', '/api/chat/accept', { id: p.id, ackSync: p.needsAck === true });
    p.state = 'accepted';
    afterApplied(p, r);
    notice('ok', `Applied to ${p.display} · version ${r.sha?.slice(0, 8) ?? ''}`);
  } catch (e) {
    const why = e.body?.reason;
    if (e.status === 409 && why === 'synced') { p.needsAck = true; notice('warn', e.message, null, true); }
    else if (e.status === 422) notice('error', e.message, e.body?.errors, true);
    else if (e.status === 409) { p.state = 'stale'; }
    else if (e.status === 403) { p.state = 'refused'; p.result = e.message; }
    else if (e.status === 410) { p.state = 'gone'; }
    else notice('error', e.message, null, true);
  } finally {
    p.busy = false;
    renderChatBody();
  }
}

/* ── compose ─────────────────────────────────────────────────────────── */
function renderCompose() {
  const box = $('drawer-compose');
  const s = ensureSession();
  box.innerHTML = '';

  const chips = el('div', 'mention-row');
  for (const p of s.mentions) {
    const chip = el('span', 'mention-chip');
    chip.appendChild(el('span', null, p.split('/').pop()));
    const x = el('button', 'mention-x', '×');
    x.title = `${p} — remove: it won't be read or edited again in this session`;
    x.setAttribute('aria-label', `Remove ${p.split('/').pop()}`);
    x.onclick = () => removeFromSession(s, { path: p });
    chip.appendChild(x);
    chips.appendChild(chip);
  }
  const add = el('button', 'mention-add', s.mentions.length ? '+ file' : '@ attach a file');
  add.onclick = () => { C.draft += (C.draft.endsWith(' ') || !C.draft ? '' : ' ') + '@'; openPicker(''); };
  chips.appendChild(add);
  box.appendChild(chips);

  if (s.loaded?.length) {
    const row = el('div', 'mention-row pulled-row');
    row.appendChild(el('span', 'pulled-label', `Assist pulled in ${s.loaded.length} file${s.loaded.length === 1 ? '' : 's'}`));
    for (const f of s.loaded) {
      const chip = el('span', 'mention-chip pulled-chip');
      const name = f.display.split('/').pop() === 'SKILL.md' ? f.display.split('/').slice(-2).join('/') : f.display.split('/').pop();
      const label = el('span', null, name);
      label.title = `${f.display} — pulled in by Assist${f.readOnly ? ' (read-only)' : ''}`;
      chip.appendChild(label);
      const x = el('button', 'mention-x', '×');
      x.title = `Remove ${f.display}: it won't be read or edited again in this session`;
      x.setAttribute('aria-label', `Remove ${name}`);
      x.onclick = () => removeFromSession(s, { display: f.display });
      chip.appendChild(x);
      row.appendChild(chip);
    }
    box.appendChild(row);
  }

  if (C.picker) box.appendChild(renderPicker());

  const input = el('textarea', 'chat-input');
  input.id = 'chat-input';
  input.placeholder = s.mentions.length
    ? 'What should change? Assist can pull in other files too.'
    : 'Ask or ask for a change in plain words — Assist finds the files. @ to attach one yourself.';
  input.value = C.draft;
  input.rows = 3;
  input.oninput = () => {
    C.draft = input.value;
    const m = input.value.slice(0, input.selectionStart).match(/@([^\s@]*)$/);
    if (m) openPicker(m[1], true); else if (C.picker) { C.picker = null; renderCompose(); }
  };
  input.onkeydown = (ev) => {
    if (C.picker) {
      const list = pickerMatches();
      if (ev.key === 'ArrowDown') { ev.preventDefault(); C.picker.index = Math.min(C.picker.index + 1, list.length - 1); renderCompose(); return; }
      if (ev.key === 'ArrowUp') { ev.preventDefault(); C.picker.index = Math.max(C.picker.index - 1, 0); renderCompose(); return; }
      if (ev.key === 'Enter' || ev.key === 'Tab') { ev.preventDefault(); choosePicker(list[C.picker.index]); return; }
      if (ev.key === 'Escape') { ev.preventDefault(); C.picker = null; renderCompose(); return; }
    }
    if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); sendTurn(); }
  };
  box.appendChild(input);

  const row = el('div', 'compose-row');

  // Harness first, then that harness's models. Only detected harnesses are
  // offered — the server refuses the rest anyway.
  const list = harnesses();
  const harness = el('select', 'assist-harness');
  harness.title = 'Which CLI answers. Sticky — it never changes with the file you open.';
  if (!list.length) {
    harness.appendChild(el('option', null, S.registry ? 'No CLI found' : 'Detecting…'));
    harness.disabled = true;
  } else {
    for (const h of list) {
      const o = el('option', null, h.label); o.value = h.id;
      if (h.id === C.harness) o.selected = true;
      harness.appendChild(o);
    }
  }
  harness.onchange = () => {
    C.harness = harness.value;
    C.model = harnessOf(C.harness)?.defaultModel ?? C.model;
    saveSessions();
    // The whole chat re-renders: context, cost and turns all belong to the new
    // harness's slot, not the one you just left.
    renderChat();
  };
  row.appendChild(harness);

  const current = harnessOf(C.harness);
  const model = el('select', 'assist-model');
  // The server owns the list — it is the same object used as the allowlist.
  const choices = current ? modelsOf(current) : [{ id: C.model ?? '', label: C.model ?? 'no model' }];
  // A saved session may name a model that is no longer offered; don't let the
  // dropdown show one thing while the server silently runs another.
  if (!choices.some((c) => c.id === C.model)) C.model = choices[0].id;
  for (const { id, label } of choices) {
    const o = el('option', null, label); o.value = id;
    if (id === C.model) o.selected = true;
    model.appendChild(o);
  }
  model.disabled = !current;
  model.onchange = () => { C.model = model.value; saveSessions(); };
  row.appendChild(model);
  row.appendChild(el('span', 'spacer'));

  if (C.busy) {
    const cancel = el('button', 'btn danger', 'Cancel');
    cancel.onclick = () => C.abort?.abort();
    row.appendChild(cancel);
  } else {
    const send = el('button', 'btn primary', 'Send');
    send.disabled = !C.harness;
    if (!C.harness) send.title = 'No supported CLI was found on this machine.';
    send.onclick = sendTurn;
    row.appendChild(send);
  }
  box.appendChild(row);
}

/* ── @ file picker ───────────────────────────────────────────────────── */
function openPicker(query, keepIndex) {
  C.picker = { query, index: keepIndex && C.picker ? Math.min(C.picker.index, 20) : 0 };
  renderCompose();
  $('chat-input')?.focus();
}

function pickerMatches() {
  const s = active();
  const q = (C.picker?.query || '').toLowerCase();
  const files = allFiles().filter((f) => !s?.mentions.includes(f.path));
  if (!q) return files.slice(0, 12);
  return files
    .map((f) => {
      const i = `${f.entry} ${f.name} ${f.display}`.toLowerCase().indexOf(q);
      return i === -1 ? null : { f, score: i };
    })
    .filter(Boolean)
    .sort((a, b) => a.score - b.score)
    .slice(0, 12)
    .map((x) => x.f);
}

function renderPicker() {
  const list = pickerMatches();
  const box = el('div', 'picker');
  if (!S.registry) { box.appendChild(el('div', 'picker-empty', 'Loading files…')); return box; }
  if (!list.length) { box.appendChild(el('div', 'picker-empty', 'No file matches that.')); return box; }
  list.forEach((f, i) => {
    const row = el('button', 'picker-row' + (i === C.picker.index ? ' active' : ''));
    row.appendChild(el('span', `item-dot ${f.harness}`));
    row.appendChild(el('span', 'picker-name', f.entry === f.name ? f.name : `${f.entry} · ${f.name}`));
    row.appendChild(el('span', 'picker-path', f.display));
    row.onmousedown = (ev) => { ev.preventDefault(); choosePicker(f); };
    box.appendChild(row);
  });
  return box;
}

/**
 * A removed file leaves the session: it is not sent on later turns, Assist
 * may not pull it back in (only attaching it again does), and its open
 * proposals are withdrawn. The model may still remember what it read — the
 * wording says it won't be read or edited again, not that it is forgotten.
 */
function removeFromSession(s, { path: abs, display }) {
  if (abs) s.mentions = s.mentions.filter((q) => q !== abs);
  if (display) s.loaded = (s.loaded || []).filter((f) => f.display !== display);
  s.blocked = [...new Set([...(s.blocked || []), abs || display])];
  const ids = [];
  for (const m of s.messages) {
    for (const p of m.proposals || []) {
      if (p.state || p.error || !p.id) continue;
      if ((abs && p.path === abs) || (display && p.display === display)) { p.state = 'withdrawn'; ids.push(p.id); }
    }
  }
  if (ids.length) api('POST', '/api/chat/reject', { ids }).catch(() => {});
  // A turn in flight hears of it too: from now on it neither reads nor proposes for this file.
  if (C.busy && C.turnId) api('POST', '/api/chat/block', { turnId: C.turnId, paths: [abs || display] }).catch(() => {});
  saveSessions();
  notice('ok', `${(abs || display).split('/').pop()} won't be read or edited again in this session.`);
  renderChat();
}

function choosePicker(f) {
  if (!f) return;
  const s = ensureSession();
  if (!s.mentions.includes(f.path)) s.mentions.push(f.path);
  // Attaching is the user's own choice: it lifts a removal.
  s.blocked = (s.blocked || []).filter((b) => b !== f.path && b !== f.display);
  C.draft = C.draft.replace(/@([^\s@]*)$/, '').replace(/\s+$/, '');
  C.picker = null;
  saveSessions();
  renderCompose();
  $('chat-input')?.focus();
}

/* ── sending ─────────────────────────────────────────────────────────── */
let tickTimer;

/** Shared streaming reader for both normal turns and compaction. */
async function streamChat({ message, mentions, loaded = [], blocked = [], turnId = null, sessionId, seed, harness, model, onDelta, onEvent }) {
  const res = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    // harness and model are passed in, never read from C: the picker may move
    // while this request is open and the turn must stay what it was at submit.
    body: JSON.stringify({ message, mentions, loaded, blocked, turnId, sessionId, seed, model, harness }),
    signal: C.abort.signal,
  });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `HTTP ${res.status}`);

  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '', final = null;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let nl;
    while ((nl = buf.indexOf('\n')) !== -1) {
      const line = buf.slice(0, nl);
      buf = buf.slice(nl + 1);
      if (!line.trim()) continue;
      let ev;
      try { ev = JSON.parse(line); } catch { continue; }
      if (ev.t === 'delta') { C.phase = null; C.progress = 0; C.stream += ev.text; onDelta?.(); }
      else if (ev.t === 'progress') { C.phase = null; C.progress = ev.chars; onDelta?.(); }
      else if (ev.t === 'done') final = ev;
      // A request round's text is not the reply: what streamed of it is dropped.
      else if (ev.t === 'round') { C.stream = ''; C.progress = 0; onDelta?.(); }
      else if (ev.t === 'status' || ev.t === 'loaded' || ev.t === 'searched') {
        if (ev.t === 'status') C.phase = ev.phase;
        onEvent?.(ev);
        onDelta?.();
      } else if (ev.t === 'error') {
        if (ev.loaded) onEvent?.({ t: 'loaded', files: ev.loaded });
        throw new Error(ev.message);
      }
    }
  }
  return final;
}

async function sendTurn() {
  const text = C.draft.trim();
  if (!text || C.busy) return;
  if (!C.harness) { notice('error', 'No supported CLI was found on this machine.', null, true); return; }
  const s = ensureSession();
  // Bound at submit: everything below writes back through these, so moving the
  // picker mid-turn cannot land a reply or a session id in another harness.
  const run = { harness: C.harness, model: C.model };
  const sl = slotFor(s, run.harness);

  s.messages.push({ role: 'user', text, mentions: [...s.mentions] });
  if (s.title === 'New session') s.title = titleFor(s);
  const before = new Set((s.loaded || []).map((f) => f.display));
  // A file removed while this turn runs stays removed, whatever the turn reports back.
  const kept = (list) => (list || []).filter((f) => !(s.blocked || []).includes(f.display));
  // What was pulled in survives a failed round: the chips stay, honestly.
  const onEvent = (ev) => { if (ev.t === 'loaded') { s.loaded = kept(ev.files); renderCompose(); } };
  C.draft = '';
  C.picker = null;
  C.busy = true;
  C.stream = '';
  C.progress = 0;
  C.turnId = `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  C.startedAt = Date.now();
  C.running = run;
  C.abort = new AbortController();
  // The running state goes up NOW, not on the first delta: grok has taken 37s
  // to say anything at all, and half a minute of dead UI reads as a crash.
  renderChat();
  clearInterval(tickTimer);
  tickTimer = setInterval(renderChatBody, 1000);

  try {
    const final = await streamChat({
      message: text,
      mentions: s.mentions,
      loaded: (s.loaded || []).map((f) => f.display),
      blocked: s.blocked || [],
      onEvent,
      turnId: C.turnId,
      sessionId: sl.cliSessionId,
      seed: sl.cliSessionId ? null : sl.seed,
      harness: run.harness,
      model: run.model,
      onDelta: renderChatBody,
    });

    // A turn the server calls failed is a failure here too: no reply text, no
    // session id kept. The server refuses to bind an id from a failed turn, so
    // storing one would only guarantee the next turn is rejected.
    // Fail closed: only an explicit ok:true is a success. The server has exactly one
    // `done` sender and it always sets `ok`, so a missing field means a malformed or
    // truncated stream — which must not persist a session id or render as a reply.
    if (final?.ok !== true) throw new Error(final?.error || 'The turn failed.');

    sl.cliSessionId = final?.sessionId ?? sl.cliSessionId;
    if (final?.stats) {
      sl.stats.turns += 1;
      sl.stats.contextTokens = final.stats.contextTokens || sl.stats.contextTokens;
      sl.stats.costUsd = (sl.stats.costUsd || 0) + (final.stats.costUsd || 0);
      // The first turn is almost entirely the harness's own overhead — system
      // prompt, tool definitions, CLAUDE.md, skills index. Recording it lets us
      // report how much of the context is actually *this conversation*.
      if (!sl.stats.baselineTokens) sl.stats.baselineTokens = final.stats.contextTokens || 0;
    }
    s.updatedAt = Date.now();
    if (Array.isArray(final.loaded)) s.loaded = kept(final.loaded);
    const gone = new Set(s.blocked || []);
    const late = [];
    for (const p of final?.proposals ?? []) {
      if (p.id && !p.error && (gone.has(p.display) || gone.has(p.path))) { p.state = 'withdrawn'; late.push(p.id); }
    }
    if (late.length) api('POST', '/api/chat/reject', { ids: late }).catch(() => {});
    s.messages.push({
      role: 'assistant', harness: run.harness,
      // The final round's text, from the server: deltas may include a request
      // round's, and a harness with streams:false sends none at all.
      text: final?.text ?? C.stream ?? '',
      note: final?.note || (final?.dropped?.length ? final.dropped.join(' ') : undefined),
      pulled: (s.loaded || []).filter((f) => !before.has(f.display)),
      scope: final?.scope ?? null,
      proposals: final?.proposals ?? [],
    });

    if (final?.rateLimit?.status && final.rateLimit.status !== 'allowed') {
      notice('warn', `Usage limit: ${final.rateLimit.status}` +
        (final.rateLimit.resetsAt ? ` — resets ${new Date(final.rateLimit.resetsAt).toLocaleTimeString()}` : ''), null, true);
    }
  } catch (e) {
    // The server binds each session id to the harness that issued it. If it
    // refuses ours the slot is dead — drop it so the next turn starts clean
    // instead of re-offering an id that can only be rejected again.
    if (/session is bound/i.test(e.message)) sl.cliSessionId = null;
    s.messages.push({
      role: 'assistant', harness: run.harness, text: '',
      error: e.name === 'AbortError' ? 'Cancelled.' : e.message,
    });
  } finally {
    clearInterval(tickTimer);
    C.busy = false;
    C.stream = '';
    C.phase = null;
    C.progress = 0;
    C.turnId = null;
    C.running = null;
    C.abort = null;
    saveSessions();
    renderChat();
  }
}

/* ── wiring ──────────────────────────────────────────────────────────── */
$('btn-save').onclick = save;
$('btn-assist').onclick = openDrawer;
$('drawer-close').onclick = closeDrawer;
$('scrim').onclick = closeDrawer;
$('btn-delete').onclick = deleteOpenEntry;
$('btn-copy').onclick = copyToOtherHarness;
document.documentElement.dataset.theme = store.get('acs.theme') === 'light' ? 'light' : 'dark';

function wireGlobalKeys() {
  window.addEventListener('keydown', (e) => {
    const meta = e.metaKey || e.ctrlKey;
    if (meta && e.key === 's') { e.preventDefault(); if (S.view === 'entry') save(); }
    else if (meta && e.key === 'k') { e.preventDefault(); focusSearch(); }
    else if (meta && e.key === 'e' && S.file) {
      e.preventDefault();
      S.tab = S.tab === 'edit' ? 'preview' : 'edit';
      renderContent(); renderTabs();
    } else if (e.key === 'Escape') {
      closeDrawer();
      if ($('app').classList.contains('nav-open')) { setNavOverlay(false); $('nav-menu').focus(); }
      if (document.activeElement === $('search')) $('search').blur();
    }
  });
  window.addEventListener('beforeunload', (e) => {
    if (isDirty()) { e.preventDefault(); e.returnValue = ''; }
  });
}

// Following a link or typing a hash switches the view, not only a reload. A
// cancelled discard puts the old hash back, so the URL keeps naming what is shown.
window.addEventListener('hashchange', (e) => {
  S.navs++;
  // Before the registry is in, only remember it: boot routes it once it lands.
  if (!S.registry && !hashIs(location.hash, '#setup')) { S.pendingNav = location.hash; return; }
  if (isDirty() && !hashIs(location.hash, '#assist')) {
    if (!confirmDiscard()) {
      const old = e.oldURL ? new URL(e.oldURL).hash : '';
      window.history.replaceState(null, '', old || location.pathname + location.search);
      return;
    }
    S.draft = S.original;   // discarded: the opener below must not ask again
  }
  routeHash(location.hash);
});

boot().catch((e) => {
  document.body.innerHTML =
    `<div class="empty"><div class="empty-title">Could not start</div><div>${esc(e.message)}</div></div>`;
});
