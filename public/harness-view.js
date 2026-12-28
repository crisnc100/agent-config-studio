/* Agent Config Studio — the Harness page: its Map, Overview, Configuration and Experiments tabs, and trying a change */

/**
 * Loaded after harness-map.js and before app.js; uses their helpers (el, api, pageHeading, introLine, scrollBox,
 * entryForFile, hmOpen, hmPanel, hmMounted) and workflow.js's wfDiagram at call time only. The Overview,
 * Configuration and Experiments tabs draw from one GET /api/harness, read the first time one of them is shown;
 * the Map reads its own GET /api/harness/map the first time it is shown. The page writes nothing and links to
 * Models, Packs and the file editor for changes.
 */
const HV = { gen: 0, variants: {}, tab: 'map', pack: null, data: null, error: null, loaded: false, loading: false, mapShown: false };
const HV_TABS = [['map', 'Map'], ['overview', 'Overview'], ['configuration', 'Configuration'], ['experiments', 'Experiments']];
// The Map is the default: #harness and #harness/map open it, and Overview lives at #harness/overview.
const hvTabOf = (h) => /^#harness\/(map|overview|configuration|experiments)(&|$)/.exec(h || '')?.[1] || 'map';
const hvHash = (tab) => (tab === 'map' ? '#harness' : `#harness/${tab}`);

async function openHarness() {
  if (!confirmDiscard()) return;
  S.view = 'harness';
  HV.tab = hvTabOf(location.hash);
  leaveEditor();
  window.history.replaceState(null, '', hvHash(HV.tab));
  renderSidebar(); renderTopbar(); renderTabs(); renderStatus();
  $('filebar').hidden = true;

  const gen = ++HV.gen;
  Object.assign(HV, { data: null, error: null, loaded: false, loading: false, mapShown: false });
  hmOpen(gen);
  if (HV.tab === 'map') { hvPaint(); return; }
  $('content').innerHTML = '<div class="scope"><div class="scope-sub"><span class="spinner"></span> reading your setup…</div></div>';
  await hvLoad(gen);
}
/** Reads GET /api/harness once per page open; paints when a tab that uses it is showing. */
async function hvLoad(gen) {
  HV.loading = true;
  let data = null, error = null;
  try { data = await api('GET', '/api/harness'); } catch (e) { error = e.message; }
  if (gen !== HV.gen || S.view !== 'harness') return;
  Object.assign(HV, { data, error, loaded: true, loading: false });
  if (HV.tab === 'map') return;
  const tab = document.activeElement?.dataset?.tab;
  hvPaint();
  if (tab) $('content').querySelector(`[data-tab="${tab}"]`)?.focus();
}
/** Draws the current tab from what was already read: a tab switch reads nothing a tab already has. */
function hvPaint() {
  const c = $('content');
  c.innerHTML = '';
  if (HV.tab === 'map') HV.mapShown = true;
  c.appendChild(hvPage(HV.data, HV.error));
  if (HV.tab === 'map') hmMounted();
}
function hvShowTab(id) {
  if (HV.tab === id || S.view !== 'harness') return;
  HV.tab = id;
  window.history.replaceState(null, '', hvHash(id));
  hvPaint();
  $('content').querySelector(`[data-tab="${id}"]`)?.focus();
  if (id !== 'map' && !HV.loaded && !HV.loading) hvLoad(HV.gen);
}

const hvPlural = (n, word, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;
const hvName = (f) => (f ? f[0].toUpperCase() + f.slice(1) : '');
const HV_TOOL = { claude: 'Claude', codex: 'Codex', agy: 'Antigravity' };
function hvBytes(n) {
  if (n == null) return '';
  return n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;
}
function hvWhen(iso) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const days = Math.floor((Date.now() - t) / 86400000);
  return days <= 0 ? 'today' : days === 1 ? 'yesterday' : days < 60 ? `${days} days ago` : new Date(t).toLocaleDateString();
}
function hvDuration(ms) {
  if (!ms) return 'no time recorded';
  const min = Math.round(ms / 60000);
  return min < 1 ? 'under a minute' : min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`;
}
/** A status word with its dot, the Packs page's badge. */
function hvBadge(word, tone) {
  const s = el('span', `pk-st ${tone}`);
  s.appendChild(el('span', 'pk-dot'));
  s.appendChild(el('span', null, word));
  return s;
}
function hvSection(title, sub) {
  const sec = el('section', 'hv-sec');
  sec.appendChild(el('h3', 'mem-h3', title));
  if (sub) sec.appendChild(el('div', 'scope-sub hv-sub', sub));
  return sec;
}
function hvTable(heads, label) {
  const t = el('table', 'models-table hv-table');
  const tr = el('tr');
  for (const h of heads) tr.appendChild(el('th', null, h));
  const thead = el('thead');
  thead.appendChild(tr);
  t.appendChild(thead);
  const body = el('tbody');
  t.appendChild(body);
  return { box: scrollBox(t, label), body };
}
function hvRow(body, cells) {
  const tr = el('tr', 'hv-row');
  for (const x of cells) {
    const td = el('td');
    if (x && typeof x === 'object' && x.nodeType) td.appendChild(x); else td.textContent = x ?? '';
    tr.appendChild(td);
  }
  body.appendChild(tr);
  return tr;
}
function hvGo(text, hash) {
  const b = el('button', 'btn ghost hv-go', text);
  b.type = 'button';
  b.onclick = () => { location.hash = hash; };
  return b;
}
/** A file's path, with an Open button when the studio's file list has it; otherwise the path alone. */
function hvFile(display, open) {
  const box = el('span', 'hv-file');
  box.appendChild(el('span', 'scope-path', display || ''));
  if (open?.path && typeof entryForFile === 'function' && entryForFile(open.path)) box.appendChild(hvGo('Open', open.hash));
  return box;
}
function hvEmpty(text) { return el('div', 'hv-empty', text); }
/** Label and value pairs, one per line. */
function hvFacts(rows) {
  const dl = el('dl', 'hv-facts');
  for (const [k, v] of rows) {
    dl.appendChild(el('dt', null, k));
    const dd = el('dd');
    if (v && typeof v === 'object' && v.nodeType) dd.appendChild(v); else dd.textContent = v;
    dl.appendChild(dd);
  }
  return dl;
}

// A fold opened or closed by hand stays that way across a repaint while the page is open (tabs repaint, so do folder edits).
const HV_FOLDS = new Map();
let hvFoldId = 0;
/**
 * A head that stays in view and a body shown on demand, toggled by a plain button (no <details>: the app has no
 * triangles or summary toggles anywhere). `labels` is [closed, open]. Returns { box, body }; add content to `body`.
 */
function hvMore(head, labels, { cls = 'hv-more', key = null, open = false } = {}) {
  const box = el('div', cls);
  const top = el('div', 'hv-more-head');
  if (head && typeof head === 'object' && head.nodeType) top.appendChild(head);
  const btn = el('button', 'btn ghost hv-more-btn');
  btn.type = 'button';
  const body = el('div', 'hv-more-body');
  body.id = `hv-fold-${++hvFoldId}`;
  btn.setAttribute('aria-controls', body.id);
  const set = (on) => { body.hidden = !on; btn.textContent = labels[on ? 1 : 0]; btn.setAttribute('aria-expanded', String(on)); };
  set(key != null && HV_FOLDS.has(key) ? HV_FOLDS.get(key) : open);
  btn.onclick = () => { const on = body.hidden; set(on); if (key != null) HV_FOLDS.set(key, on); };
  top.appendChild(btn);
  box.append(top, body);
  return { box, body };
}

function hvPage(data, error) {
  const box = el('div', 'scope hv');
  box.appendChild(pageHeading('Harness'));
  box.appendChild(introLine(['How your agents are set up and what they did lately. Nothing here changes a file.']));
  const failed = HV.tab !== 'map' && HV.loaded && (error || !data);
  // Opened on another tab, a failed read leaves nothing to switch between; once the Map was shown, its tab stays reachable.
  if (failed && !HV.mapShown) {
    const n = el('div', 'notice error', `Could not read your setup: ${error || 'no answer'}`);
    box.appendChild(n);
    return box;
  }
  const head = el('div', 'hv-head');
  const bar = el('div', 'mem-tabs hv-tabs');
  bar.setAttribute('role', 'tablist');
  bar.setAttribute('aria-label', 'Harness sections');
  for (const [id, label] of HV_TABS) {
    const b = el('button', 'tab' + (HV.tab === id ? ' active' : ''), label);
    b.type = 'button';
    b.dataset.tab = id;
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-selected', String(HV.tab === id));
    b.onclick = () => hvShowTab(id);
    bar.appendChild(b);
  }
  head.appendChild(bar);
  const tryIt = el('button', 'btn primary hv-try', 'Try a change');
  tryIt.type = 'button';
  tryIt.onclick = () => { location.hash = '#harness/compare'; };
  head.appendChild(tryIt);
  box.appendChild(head);
  const panel = el('div', 'hv-panel');
  panel.setAttribute('role', 'tabpanel');
  panel.dataset.panel = HV.tab;
  if (HV.tab === 'map') panel.appendChild(hmPanel());
  else if (!HV.loaded) panel.appendChild(el('div', 'scope-sub', 'reading your setup…'));
  else if (failed) panel.appendChild(el('div', 'notice error', `Could not read your setup: ${error || 'no answer'}`));
  else if (HV.tab === 'configuration') panel.appendChild(hvTold(data));
  else if (HV.tab === 'experiments') panel.appendChild(hvScenarios(data));
  else {
    panel.appendChild(hvRoles(data));
    panel.appendChild(hvWorkflow(data));
    panel.appendChild(hvRecent(data.evidence || {}));
  }
  box.appendChild(panel);
  return box;
}

/* ── Overview: roles and the steps ───────────────────────────────────── */
function hvRoles(data) {
  const sec = hvSection('Who does each job', 'Which models take each job. Open one for how it is chosen.');
  sec.dataset.part = 'roles';
  // A roles file that does not load leaves the jobs unknown, not unset: the reason is shown and nothing is drawn as chosen.
  const rolesError = data.roles?.error || null;
  const roles = rolesError ? null : data.roles?.roles;
  if (rolesError) sec.appendChild(el('div', 'notice error', `Your roles file could not be read, so who does each job is unknown: ${rolesError}`));
  else if (!roles) sec.appendChild(hvEmpty(data.roles?.why || 'Your roles could not be read.'));
  else if (!roles.length) sec.appendChild(hvEmpty('No roles are set yet.'));
  else {
    const list = el('div', 'hv-roles');
    for (const r of roles) {
      const line = el('span', 'hv-role-line');
      line.appendChild(el('span', 'hv-role-name', r.name));
      line.appendChild(document.createTextNode(' — '));
      line.appendChild(r.unset ? hvBadge('not set', 'off') : el('span', null, hvMembers(r)));
      const { box: d, body } = hvMore(line, ['Details', 'Hide details'], { cls: 'hv-more hv-role', key: `role:${r.name}` });
      d.dataset.role = r.name;
      body.appendChild(hvFacts([...(r.unset ? [] : [['How one is chosen', hvSelection(r)]]), ['What it is for', r.note || '']]));
      list.appendChild(d);
    }
    sec.appendChild(list);
  }
  sec.appendChild(hvGo('Change on Models', '#models'));
  return sec;
}

function hvWorkflow(data) {
  const sec = hvSection('The steps', 'Pick an installed pack to see the steps it follows and who runs each.');
  sec.dataset.part = 'workflow';
  const rolesError = data.roles?.error || null;
  const roles = rolesError ? null : data.roles?.roles;
  const packs = data.workflow?.packs || [];
  const hasSteps = (p) => !!(p.workflow?.strip || p.workflow?.steps?.length);
  const flows = packs.filter((p) => p.installed && hasSteps(p));
  const ctx = { roles, rolesError: roles ? null : 'unavailable', settings: data.workflow?.settings || {},
    installedParts: null, pickedParts: new Set() };
  if (data.workflow?.why) sec.appendChild(el('div', 'scope-note', data.workflow.why));
  if (!flows.length) sec.appendChild(hvEmpty('No installed skill pack has steps to show. Install the build or review packs from Packs.'));
  else {
    // The chosen pack and its way to run it (Advisor's Second, Both) are kept while the page is open.
    if (!flows.some((p) => p.id === HV.pack)) HV.pack = flows[0].id;
    const pick = el('div', 'pk-tabs hv-packs');
    pick.setAttribute('role', 'group');
    pick.setAttribute('aria-label', 'Installed packs');
    const slot = el('div', 'hv-flow-slot');
    const draw = () => {
      for (const b of pick.querySelectorAll('[data-flow]')) b.setAttribute('aria-pressed', String(b.dataset.flow === HV.pack));
      const p = flows.find((x) => x.id === HV.pack);
      slot.innerHTML = '';
      const card = el('div', 'hv-flow');
      card.dataset.pack = p.id;
      card.appendChild(el('div', 'hv-flow-title', `${p.command || p.title} · ${p.title}`));
      card.appendChild(wfDiagram(p.workflow, {
        ...ctx, installedParts: new Set(p.installedParts), variant: HV.variants[p.id],
        onVariant: (id) => { HV.variants[p.id] = id; draw(); },
      }));
      slot.appendChild(card);
    };
    for (const p of flows) {
      const b = el('button', 'pk-tab', p.command || p.title);
      b.type = 'button';
      b.dataset.flow = p.id;
      b.onclick = () => { HV.pack = p.id; draw(); };
      pick.appendChild(b);
    }
    sec.appendChild(pick);
    sec.appendChild(slot);
    draw();
  }
  const rest = packs.filter((p) => p.installed === false && hasSteps(p)).map((p) => p.command || p.title);
  if (rest.length) {
    const line = el('div', 'scope-note hv-line', `Not installed: ${rest.join(', ')}. `);
    line.appendChild(hvGo('See Packs', '#packs'));
    sec.appendChild(line);
  }
  return sec;
}

/** Each model of a job with its own effort, then the second opinion with its own: "Opus · medium, Astra · high". */
function hvMembers(r) {
  const one = (m) => (m.effort ? `${hvName(m.family)} · ${m.effort}` : hvName(m.family));
  const alt = r.alt ? ` · second opinion ${one(r.altMember || { family: r.alt })}` : '';
  return r.members.map(one).join(', ') + alt;
}
/** How a job with several models picks one, in plain words: every builder mode lib/roles.js supports. */
const HV_SELECTION = {
  ordered: 'first in order',
  random: 'picks one at random',
  jev: 'picks the one that best fits the task, else the first in order',
};
function hvSelection(r) {
  if (r.members.length < 2) return 'its only model';
  return HV_SELECTION[r.selection] || 'first in order';
}

/* ── What agents are told ────────────────────────────────────────────── */
const HV_SOURCE = {
  same: ['Up to date', 'ok'],
  'checkout is newer': ['Newer version here', 'warn'],
  'installed differs': ['Installed copy differs', 'warn'],
  'not installed': ['Not installed', 'off'],
  'no checkout source': ['No source here', 'off'],
  unknown: ['Unknown', 'off'],
};
function hvTold(data) {
  const sec = hvSection('What agents are told', 'What each tool reads at the start of a session, and the skills that run the loop.');
  sec.dataset.part = 'told';
  const files = data.instructions?.files || [];
  const { box, body } = hvTable(['Tool', 'File', 'Size', 'Last changed'], 'Instruction files');
  for (const f of files) {
    const tool = f.kind === 'note' ? hvCursorLabel(f) : f.kind === 'agreement' ? `${f.label} (working agreement)` : f.label;
    const size = f.exists ? hvBytes(f.bytes) : hvBadge(f.kind === 'note' ? 'no local note' : 'not found', 'off');
    hvRow(body, [tool, hvFile(f.display, f.open), size, f.exists ? hvWhen(f.modified) : '']);
  }
  sec.appendChild(box);
  if (data.instructions?.addedWhy) sec.appendChild(el('div', 'notice warn', data.instructions.addedWhy));
  sec.appendChild(el('div', 'scope-note hv-line', 'These files are edited directly; there is no other copy.'));

  const skills = data.instructions?.skills || [];
  if (skills.length) {
    sec.appendChild(el('h4', 'hv-h4', 'Loop skills'));
    const t = hvTable(['Skill', 'Tool', 'Installed copy', 'Source in this copy of the studio'], 'Loop skills');
    for (const s of skills) {
      const inst = s.installed.exists ? hvFile(`${s.installed.display} · ${hvWhen(s.installed.modified)}`, s.installed.open) : hvBadge('not installed', 'off');
      const src = s.source.exists ? hvFile(s.source.display, s.source.open) : hvBadge('none', 'off');
      hvRow(t.body, [`/${s.name}`, HV_TOOL[s.harness] || hvName(s.harness), inst, src]);
    }
    sec.appendChild(t.box);
  }

  const src = data.sources || {};
  sec.appendChild(el('h4', 'hv-h4', 'Packs: installed against this copy'));
  if (src.checkout?.why) sec.appendChild(el('div', 'scope-note hv-line', src.checkout.why + '.'));
  if (src.why) sec.appendChild(el('div', 'scope-note hv-line', src.why));
  if (!src.packs?.length) sec.appendChild(hvEmpty('No packs found.'));
  else {
    const t = hvTable(['Pack', 'Installed', 'Here', 'Status'], 'Pack versions');
    for (const p of src.packs) {
      const [word, tone] = HV_SOURCE[p.status] || [p.status, 'off'];
      hvRow(t.body, [p.id, p.installed || '—', p.checkout || '—', hvBadge(word, tone)]);
    }
    sec.appendChild(t.box);
  }
  const links = el('div', 'hv-links');
  links.appendChild(hvGo('Manage on Packs', '#packs'));
  links.appendChild(hvGo('Change on Models', '#models'));
  sec.appendChild(links);
  return sec;
}

/** Cursor's row: what its session hook actually delivers, from the model guide's own hook check. */
function hvCursorLabel(f) {
  const d = f.delivery || {};
  if (d.hook === 'update') return `${f.label} (its session hook needs an update before it reads Claude’s file)`;
  if (d.hook !== 'current') return `${f.label} (no session hook installed, so it does not get Claude’s file)`;
  if (d.agreement === 'missing') return `${f.label} (its session hook is installed, but Claude’s file cannot be read, so it gets nothing)`;
  const refused = d.localRefused ? `; this local note is skipped because ${d.localRefused}` : '';
  if (d.note === 'local') return `${f.label} (reads Claude’s file, with this local note)`;
  if (d.note === 'installed') return `${f.label} (reads Claude’s file, with the note the Cursor pack installed at ${d.notePath}${refused})`;
  return `${f.label} (reads Claude’s file${refused})`;
}

/* ── Overview: what happened recently ────────────────────────────────── */
function hvRecent(ev) {
  const sec = hvSection('What happened recently', `The last ${ev.window?.days || 14} days, from the logs the build and review skills write.`);
  sec.dataset.part = 'recent';
  if (ev.why) { sec.appendChild(hvEmpty(ev.why)); return sec; }
  const logs = Object.fromEntries((ev.logs || []).map((l) => [l.key, l]));
  const missing = (key, what) => (logs[key] && !logs[key].present ? `${what} not found` : null);
  const b = ev.builds || {}, r = ev.reviews || {};
  const merges = Object.entries(ev.merges?.byAction || {});
  const causes = Object.entries(ev.fieldReports?.byCause || {});
  const evals = ev.reviewEvals || {};
  const counts = el('div', 'hv-counts');
  for (const [k, v] of [
    ['Builds', missing('build-log', 'Build log') || (b.count ? `${hvPlural(b.count, 'build')} · ${b.timed} timed · ${hvDuration(b.totalMs)}` : `No builds logged in the last ${ev.window.days} days`)],
    ['Reviews', missing('review-log', 'Review log') || (r.reviews || r.fixChecks ? `${hvPlural(r.reviews, 'review')} · ${hvPlural(r.fixChecks, 'fix check')}` : `No reviews logged in the last ${ev.window.days} days`)],
    ['Merges', missing('merge-log', 'Merge log') || (merges.length ? merges.map(([a, n]) => `${a} ${n}`).join(' · ') : 'No merges logged')],
    ['Problems reported', missing('field-reports', 'Field reports folder') || (causes.length ? causes.map(([c, n]) => `${c.replace(/-/g, ' ')} ${n}`).join(' · ') : 'None reported')],
  ]) {
    const item = el('div', 'hv-count');
    item.dataset.count = k;
    item.appendChild(el('div', 'hv-count-k', k));
    item.appendChild(el('div', 'hv-count-v', v));
    counts.appendChild(item);
  }
  sec.appendChild(counts);
  // Warnings stay outside the disclosure: a count that may be wrong must be seen without opening anything.
  const short = (ev.incomplete || []).map((k) => logs[k]?.label || k);
  if (short.length) sec.appendChild(el('div', 'notice warn', `Some counts may be low: ${short.join(', ')} ${short.length === 1 ? 'is' : 'are'} long enough that only the newest records were read, and they do not reach back the whole ${ev.window.days} days.`));
  if (evals.incomplete) sec.appendChild(el('div', 'notice warn', `Reviewer practice runs may be missing a record: ${evals.why}.`));
  const unread = (ev.logs || []).filter((l) => l.why).map((l) => l.label || l.display);
  if (unread.length) sec.appendChild(el('div', 'notice warn', `Could not be read: ${unread.join(', ')}.`));

  const { box: more, body: moreBody } = hvMore(null, ['Details', 'Hide details'], { key: 'recent' });
  more.dataset.part = 'recent-more';
  moreBody.appendChild(hvFacts([
    ['Asked twice', ev.reasks ? `${hvPlural(ev.reasks, 'report')} where you had to ask again` : 'None reported'],
    ['Reviewer practice runs', missing('eval-log', 'Review eval log') || (evals.unavailable ? evals.why : evals.records ? `${hvPlural(evals.runs || evals.records, 'run')} · ${(evals.families || []).map((f) => f.caught != null ? `${hvName(f.family)} caught ${f.caught}/${f.bugs}, missed ${f.missed}, false alarms ${f.falseAlarms}` : `${hvName(f.family)} ${hvPlural(f.records, 'run')}`).join(' · ')}` : 'None in this window')],
    ['Rule changes to check', missing('changelog', 'Instruction changelog') || (ev.checkBack?.due ? `${hvPlural(ev.checkBack.due, 'change')} past the 14-day check with no result yet` : 'None waiting')],
  ]));
  if (ev.checkBack?.headings?.length) {
    const ul = el('ul', 'hv-list');
    for (const h of ev.checkBack.headings) ul.appendChild(el('li', null, h));
    moreBody.appendChild(ul);
  }
  moreBody.appendChild(el('h4', 'hv-h4', 'Where these numbers come from'));
  const ul = el('ul', 'hv-list');
  for (const l of ev.logs || []) {
    const li = el('li');
    li.appendChild(el('span', 'scope-path', l.display));
    li.appendChild(document.createTextNode(' '));
    const kept = l.key === 'field-reports' ? 'the newest reports read' : 'the newest records kept';
    li.appendChild(l.why ? hvBadge('could not be read', 'err') : l.present ? hvBadge(l.records != null ? hvPlural(l.records, l.key === 'field-reports' ? 'report' : 'record') + (l.capped ? `, ${kept}` : '') : 'found', l.capped ? 'warn' : 'ok') : hvBadge('not found', 'off'));
    ul.appendChild(li);
  }
  moreBody.appendChild(ul);
  if (ev.transcripts?.why) moreBody.appendChild(el('div', 'scope-note hv-line', ev.transcripts.why + '.'));
  sec.appendChild(more);
  return sec;
}

/* ── Experiments ─────────────────────────────────────────────────────── */
function hvScenarios(data) {
  const sec = hvSection('Past situations', 'Replay these with a changed instruction and compare the answers.');
  sec.dataset.part = 'scenarios';
  const sc = data.scenarios || {};
  const res = data.results || {};
  if (sc.why) sec.appendChild(el('div', 'notice warn', sc.why));
  if (!sc.comparable?.length) sec.appendChild(hvEmpty('No scenarios yet. Add a folder under Manage scenarios: each situation is a folder holding situation.json and key.json.'));
  else sec.appendChild(hcScenarioList(sc.comparable));

  sec.appendChild(el('h4', 'hv-h4', 'Past comparisons'));
  if (!res.comparisons?.length) sec.appendChild(hvEmpty('No comparisons yet.'));
  else sec.appendChild(hcHistory(res.comparisons));

  const cases = sc.reviewEvalCases;
  if (cases) {
    sec.appendChild(hvFacts([['Code review practice cases', cases.present ? (cases.count ? hvPlural(cases.count, 'case') : 'Folder is empty') : 'Folder not found']]));
  }
  const latest = res.latestReviewEval;
  if (latest?.unavailable) sec.appendChild(el('div', 'scope-note hv-line', latest.why));
  if (latest?.incomplete) sec.appendChild(el('div', 'notice warn', `The latest reviewer practice run may be missing a record: ${latest.why}.`));
  if (latest?.families?.length) {
    sec.appendChild(el('h4', 'hv-h4', `Latest reviewer practice run · ${hvWhen(latest.ts)}`));
    const t = hvTable(['Model', 'Bugs caught', 'Missed', 'False alarms', 'Errors'], 'Latest reviewer practice run');
    for (const f of latest.families) {
      const x = f.totals || {};
      hvRow(t.body, [hvName(f.family) + (f.effort ? ` · ${f.effort}` : ''), x.caught != null ? `${x.caught}/${x.bugs}` : '—', x.missed ?? '—', x.falseAlarms ?? '—', x.errored ?? '—']);
    }
    sec.appendChild(t.box);
  }

  const folders = sc.folders || [];
  // With no folder yet, the way to add one is shown open.
  const { box: manage, body: manageBody } = hvMore(null, ['Manage scenarios', 'Hide scenario folders'], { key: 'folders', open: !folders.length });
  manage.dataset.part = 'folders';
  manageBody.appendChild(hcFolders(folders, () => openHarness()));
  sec.appendChild(manage);
  return sec;
}

/* ── Trying a change: shared parts ───────────────────────────────────── */
// `rev` counts changes to the choices: a preview answer for older choices is dropped. `drafts` keeps each source's
// edit (and the text it was made against) while the page is open, so switching sources loses nothing.
const HC = { gen: 0, rev: 0, timer: null, picked: new Set(), text: null, sourceId: null, current: null, currentSha: null, drafts: {}, family: null, effort: null, plan: null, briefsOpen: new Set(), step: 1 };
const HC_VERDICT = {
  better: ['Better', 'ok'], worse: ['Worse', 'err'], mixed: ['Mixed', 'warn'], 'no clear difference': ['No clear difference', 'off'], error: ['Could not compare', 'err'],
};
const HC_STATUS = { running: 'Running', done: 'Finished', cancelled: 'Cancelled', failed: 'Failed', interrupted: 'Stopped when the studio restarted' };
const HC_SIDE = { current: 'Current', candidate: 'Your edit' };
const hcShort = (sha) => (typeof sha === 'string' ? sha.slice(0, 7) : '');
/** Where a situation comes from: its folder, its case and its commit. Two folders can hold the same case. */
const hcWhere = (s) => [s.folder, s.caseId, hcShort(s.baseSha)].filter(Boolean).join(' · ');
const hcEffort = (e) => e || 'its default';
/** Short names for the local cases; any other shows its request cut to a line, else its case id in words. */
const HC_NAMES = {
  'covering-close': 'Partial close and a text-only follow-up',
  'pr-facts-folds': 'Deferred findings hidden in a fold',
  'projectvista-roof': 'ProjectVista porch roof fit',
  'proportionate-review': 'Lighter review for low-risk PRs',
  'revert-tests-stop': 'Stop when a fix conflicts with tests',
  'tier-early-return': 'Merge tier misses text-only follow-ups',
};
function hcName(s) {
  if (Object.hasOwn(HC_NAMES, s?.caseId || '')) return HC_NAMES[s.caseId];
  const t = String(s?.title || '').replace(/\s+/g, ' ').trim();
  if (t) {
    if (t.length <= 70) return t;
    const cut = t.slice(0, 71);
    const at = cut.lastIndexOf(' ');
    return `${(at > 0 ? cut.slice(0, at) : t.slice(0, 70)).replace(/[\s,;:.\-–—]+$/, '')}…`;
  }
  const w = String(s?.caseId || '').replace(/-/g, ' ').trim();
  return w ? w[0].toUpperCase() + w.slice(1) : '';
}
function hcSummaryText(sum) {
  const c = sum?.counts || {};
  const parts = Object.keys(HC_VERDICT).filter((k) => c[k]).map((k) => `${HC_VERDICT[k][0].toLowerCase()} ${c[k]}`);
  return parts.length ? parts.join(' · ') : 'no results yet';
}

/** The scenario folders with Remove, and a box to add one. `after` runs once the list changed. */
function hcFolders(folders, after) {
  const box = el('div', 'hc-folders');
  if (!folders.length) box.appendChild(hvEmpty('No scenario folders yet.'));
  for (const f of folders) {
    const row = el('div', 'hc-folder');
    row.appendChild(el('span', 'scope-path', f.path));
    row.appendChild(el('span', 'scope-sub', ` ${hvPlural(f.scenarios || 0, 'scenario')}${f.other ? `, ${f.other} other ${f.other === 1 ? 'folder' : 'folders'} skipped` : ''}${f.why ? ` · ${f.why}` : ''}`));
    if (f.removable) {
      const rm = el('button', 'btn ghost hv-go', 'Remove');
      rm.type = 'button';
      rm.onclick = async () => {
        try { await api('POST', '/api/harness/scenario-folders', { action: 'remove', path: f.path }); after(); }
        catch (e) { notice('error', e.message); }
      };
      row.appendChild(rm);
    }
    box.appendChild(row);
  }
  const add = el('div', 'hc-add');
  const input = el('input', 'models-input hc-path');
  input.type = 'text';
  input.placeholder = '/full/path/to/scenarios or ~/scenarios';
  input.setAttribute('aria-label', 'Scenario folder to add');
  const go = el('button', 'btn', 'Add folder');
  go.type = 'button';
  go.onclick = async () => {
    try { await api('POST', '/api/harness/scenario-folders', { action: 'add', path: input.value }); after(); }
    catch (e) { notice('error', e.message); }
  };
  add.appendChild(input);
  add.appendChild(go);
  box.appendChild(add);
  return box;
}

/** Each scenario by its short name and where it comes from; its request and the rest open on demand. */
function hcScenarioList(list) {
  const box = el('div', 'hc-list');
  for (const s of list) {
    const head = el('span', 'hc-list-head');
    head.appendChild(el('span', 'hc-scenario-title', hcName(s)));
    head.appendChild(s.ready ? hvBadge('ready', 'ok') : hvBadge(s.why || 'not ready', 'off'));
    head.appendChild(el('span', 'scope-sub hc-where', hcWhere(s)));
    const { box: d, body } = hvMore(head, ['Details', 'Hide details'], { cls: 'hv-more hc-item', key: `scenario:${s.id}` });
    d.dataset.scenario = s.id;
    body.appendChild(hvFacts([
      ['Request', el('span', 'hc-request', s.request || s.title || '')],
      ['Folder', s.folder || ''],
      ['Case', s.caseId || ''],
      ['Commit', s.baseSha || ''],
      ['Files given', String(s.contextFiles?.length ?? 0)],
      ['Answer key', `${hvPlural(s.keyLines?.expected || 0, 'expected point')} · ${s.keyLines?.checkedHere || 0} of ${s.keyLines?.script || 0} older checks run here`],
    ]));
    box.appendChild(d);
  }
  return box;
}

function hcHistory(list) {
  const t = hvTable(['When', 'What changed', 'Situations', 'Result', ''], 'Past comparisons');
  for (const c of list) {
    const open = hvGo('Open', `#harness/compare/${c.id}`);
    hvRow(t.body, [hvWhen(c.createdAt), c.source?.label || '', String(c.scenarios), c.status === 'done' ? hcSummaryText(c.summary) : HC_STATUS[c.status] || c.status, open]);
  }
  return t.box;
}

/* ── Trying a change: the setup ──────────────────────────────────────── */
async function openHarnessCompare() {
  if (!confirmDiscard()) return;
  const m = /^#harness\/compare\/(c-\d{13}-[0-9a-f]{8})(&|$)/.exec(location.hash);
  S.view = 'harness-compare';
  leaveEditor();
  clearTimeout(HC.timer);
  HC.hash = m ? `#harness/compare/${m[1]}` : '#harness/compare';
  window.history.replaceState(null, '', HC.hash);
  renderSidebar(); renderTopbar(); renderTabs(); renderStatus();
  $('filebar').hidden = true;
  const c = $('content');
  c.innerHTML = '<div class="scope"><div class="scope-sub"><span class="spinner"></span> reading…</div></div>';
  const gen = ++HC.gen;
  if (m) return hcShowResult(m[1], gen);
  let sources = null, scenarios = null, error = null;
  try { [sources, scenarios] = await Promise.all([api('GET', '/api/harness/sources'), api('GET', '/api/harness/scenarios')]); } catch (e) { error = e.message; }
  if (gen !== HC.gen || S.view !== 'harness-compare') return;
  c.innerHTML = '';
  c.appendChild(hcSetup(sources, scenarios, error, gen));
}
const hcMoved = (h) => h !== HC.hash;

const HC_STEPS = ['Choose instructions', 'Edit', 'Choose situations', 'Preview and run'];
function hcStep(n, sub) {
  const sec = hvSection(`${n}. ${HC_STEPS[n - 1]}`, sub);
  sec.dataset.step = String(n);
  sec.querySelector('h3').setAttribute('tabindex', '-1');
  return sec;
}

function hcSetup(sources, scenarios, error, gen) {
  const box = el('div', 'scope hv hc');
  box.appendChild(pageHeading('Try a change'));
  box.appendChild(introLine(['Edit one instruction, replay up to five past situations with both versions, and compare. Nothing is installed or changed.']));
  box.appendChild(hvGo('Back to Harness', '#harness/experiments'));
  if (error) { box.appendChild(el('div', 'notice error', `Could not read what can be compared: ${error}`)); return box; }
  const limit = sources.limits?.scenarios || 5;
  const planSlot = el('div', 'hc-plan');
  const forget = () => { HC.rev++; HC.plan = null; planSlot.innerHTML = ''; reviewBtn.disabled = !ready(); nav(); };

  const strip = el('ol', 'hc-steps');
  strip.setAttribute('aria-label', 'Steps');
  for (const [i, name] of HC_STEPS.entries()) {
    const li = el('li', null, name);
    li.dataset.stepName = String(i + 1);
    strip.appendChild(li);
  }
  box.appendChild(strip);

  // 1. Which instructions
  const one = hcStep(1, 'The file itself never changes.');
  box.appendChild(one);
  const avail = (sources.sources || []).filter((s) => s.exists);
  const editor = el('div', 'hc-editor');
  if (!avail.length) one.appendChild(hvEmpty('No instruction file to change: Claude’s global instructions file is not there.'));
  else {
    const pick = el('div', 'pk-tabs hc-sources');
    pick.setAttribute('role', 'group');
    pick.setAttribute('aria-label', 'Instructions to change');
    for (const s of avail) {
      const b = el('button', 'pk-tab', s.label);
      b.type = 'button';
      b.dataset.source = s.id;
      b.setAttribute('aria-pressed', String(s.id === HC.sourceId));
      b.onclick = () => loadSource(s.id);
      pick.appendChild(b);
    }
    one.appendChild(pick);
  }

  // 2. The edit
  const two = hcStep(2, 'Your changes show under the box.');
  box.appendChild(two);
  two.appendChild(editor);
  // Step 1 is met only once the source last chosen on this page has loaded; while one loads, or after it failed, it is not.
  let loading = null, loaded = false;
  /**
   * Load a source's current text. An edit made earlier is kept; when the file changed under it, that is said.
   * Resolves to { moved } once loaded, or null when it failed or a newer choice replaced it.
   */
  async function loadSource(id) {
    loading = id; loaded = false;
    for (const b of one.querySelectorAll('[data-source]')) b.setAttribute('aria-pressed', String(b.dataset.source === id));
    nav();
    let src;
    try { src = await api('GET', `/api/harness/source?id=${encodeURIComponent(id)}`); } catch (e) {
      if (gen !== HC.gen || loading !== id) return null;
      loading = null;
      nav();
      notice('error', e.message);
      return null;
    }
    if (gen !== HC.gen || loading !== id) return null;
    loading = null; loaded = true;
    if (HC.sourceId && HC.text != null) HC.drafts[HC.sourceId] = { text: HC.text, sha: HC.currentSha, base: HC.current };
    const kept = HC.drafts[id];
    const edited = kept && kept.text !== kept.base;
    const moved = edited && kept.sha !== src.sha256;
    HC.text = edited ? kept.text : src.text;
    HC.sourceId = id; HC.current = src.text; HC.currentSha = src.sha256;
    HC.drafts[id] = { text: HC.text, sha: src.sha256, base: src.text };
    drawEditor(moved ? 'This file changed since your edit was started. Your edit is kept; the changes below are now against the file as it is.' : null);
    forget();
    return { moved };
  }
  function drawEditor(moved) {
    editor.innerHTML = '';
    if (HC.current == null) return;
    if (moved) editor.appendChild(el('div', 'notice warn hc-moved', moved));
    const ta = el('textarea', 'models-input hc-text');
    ta.setAttribute('aria-label', 'Your edited instructions');
    ta.rows = 14;
    ta.value = HC.text;
    const diff = el('div', 'hc-diff');
    const redraw = () => { diff.innerHTML = ''; diff.appendChild(diffView(HC.current, HC.text, 'current', 'your edit')); };
    let t = null;
    ta.oninput = () => { HC.text = ta.value; HC.drafts[HC.sourceId] = { text: HC.text, sha: HC.currentSha, base: HC.current }; forget(); clearTimeout(t); t = setTimeout(redraw, 150); };
    editor.appendChild(ta);
    editor.appendChild(diff);
    redraw();
  }

  // 3. Scenarios
  const three = hcStep(3, `Up to ${limit}, each replayed once with each version.`);
  box.appendChild(three);
  const list = scenarios.scenarios || [];
  const known = new Set(list.filter((s) => s.ready).map((s) => s.id));
  for (const id of [...HC.picked]) if (!known.has(id)) HC.picked.delete(id);
  const rows = el('div', 'hc-scenarios');
  const boxes = [];
  const sync = () => {
    for (const { cb, s, why } of boxes) {
      const full = !HC.picked.has(s.id) && HC.picked.size >= limit;
      cb.disabled = !s.ready || full;
      why.textContent = !s.ready ? s.why : full ? `${limit} are chosen, the most one comparison takes.` : '';
    }
  };
  if (!list.length) rows.appendChild(hvEmpty('No scenarios yet. Add a folder under Manage scenarios.'));
  for (const s of list) {
    const row = el('label', 'hc-scenario');
    const cb = el('input');
    cb.type = 'checkbox';
    cb.dataset.scenario = s.id;
    cb.checked = HC.picked.has(s.id);
    cb.onchange = () => { if (cb.checked) HC.picked.add(s.id); else HC.picked.delete(s.id); sync(); forget(); };
    row.appendChild(cb);
    const txt = el('span', 'hc-scenario-text');
    const name = el('span', 'hc-scenario-title', hcName(s));
    if (s.request || s.title) name.title = s.request || s.title;
    txt.appendChild(name);
    txt.appendChild(el('span', 'scope-sub', ` ${hcWhere(s)} · ${hvPlural(s.contextFiles?.length || 0, 'file')} given · ${hvPlural(s.keyLines?.expected || 0, 'expected point')}`));
    const why = el('span', 'hc-why');
    txt.appendChild(why);
    row.appendChild(txt);
    rows.appendChild(row);
    boxes.push({ cb, s, why });
  }
  three.appendChild(rows);
  const folders = scenarios.folders || [];
  const { box: manage, body: manageBody } = hvMore(null, ['Manage scenarios', 'Hide scenario folders'], { key: 'compare-folders', open: !folders.length });
  manage.dataset.part = 'folders';
  manageBody.appendChild(hcFolders(folders, () => openHarnessCompare()));
  three.appendChild(manage);
  sync();

  // 4. Model, plan and start
  const four = hcStep(4, 'See every call before anything runs.');
  box.appendChild(four);
  const summary = el('div', 'scope-note hc-choices');
  four.appendChild(summary);
  const fams = sources.models?.families || [];
  if (!fams.length) four.appendChild(el('div', 'notice warn', sources.models?.why || 'No model can run a comparison on this machine.'));
  const fam = el('select', 'scope-select hc-family');
  fam.setAttribute('aria-label', 'Model');
  for (const f of fams) { const o = el('option', null, hvName(f)); o.value = f; fam.appendChild(o); }
  if (!fams.includes(HC.family)) HC.family = fams[0] || null;
  if (HC.family) fam.value = HC.family;
  const eff = el('select', 'scope-select hc-effort');
  eff.setAttribute('aria-label', 'Effort');
  const modelLine = el('div', 'hc-model');
  const drawModel = () => { modelLine.textContent = `Written by ${hvName(HC.family)} · ${hcEffort(HC.effort)} (the same for both versions)`; };
  // Only the efforts the chosen model takes; a model with none runs at its default.
  const fillEfforts = () => {
    eff.innerHTML = '';
    const list = sources.models?.efforts?.[HC.family] || [];
    if (!list.length) {
      const o = el('option', null, 'its default (this model has no effort setting)');
      o.value = '';
      eff.appendChild(o);
      HC.effort = HC.family ? '' : null;
    } else {
      for (const x of list) { const o = el('option', null, x); o.value = x; eff.appendChild(o); }
      if (!list.includes(HC.effort)) HC.effort = list.includes('medium') ? 'medium' : list[0];
    }
    if (HC.effort != null) eff.value = HC.effort;
  };
  fillEfforts();
  fam.onchange = () => { HC.family = fam.value; fillEfforts(); drawModel(); forget(); };
  eff.onchange = () => { HC.effort = eff.value; drawModel(); forget(); };
  if (fams.length) {
    drawModel();
    four.appendChild(modelLine);
    const { box: change, body: changeBody } = hvMore(null, ['Change', 'Done'], { cls: 'hv-more hc-change', key: 'change' });
    const pair = el('div', 'hc-pair');
    pair.appendChild(fam);
    pair.appendChild(eff);
    changeBody.appendChild(pair);
    changeBody.appendChild(el('div', 'scope-note', 'A second model judges both answers without knowing which is which; it is chosen for you and shown in the plan.'));
    four.appendChild(change);
  }
  const ready = () => !!(HC.sourceId && HC.text != null && HC.text !== HC.current && HC.picked.size && HC.family && HC.effort != null);
  const reviewBtn = el('button', 'btn hc-review', 'Review the plan');
  reviewBtn.type = 'button';
  reviewBtn.disabled = !ready();
  reviewBtn.onclick = async () => {
    reviewBtn.disabled = true;
    const rev = ++HC.rev;
    const asked = { sourceId: HC.sourceId, sha: HC.currentSha };
    let plan = null, error = null;
    try {
      plan = await api('POST', '/api/harness/comparisons/preview', { scenarioIds: [...HC.picked], sourceId: HC.sourceId, candidateText: HC.text, family: HC.family, effort: HC.effort });
    } catch (e) { error = e; }
    // Anything changed while it was asked: this answer is for choices no longer on the page.
    if (gen !== HC.gen || rev !== HC.rev) return;
    if (error) { HC.plan = null; planSlot.innerHTML = ''; planSlot.appendChild(el('div', 'notice error', error.message)); reviewBtn.disabled = !ready(); return; }
    if (plan.current.sha256 !== asked.sha) {
      // The file changed after the diff was drawn: show the edit against the file as it is now, then review again.
      // Whatever step is on view when the reload lands, go to step 2, so the way back to Review passes the new diff.
      const reloaded = await loadSource(asked.sourceId);
      if (gen !== HC.gen) return;
      if (reloaded) show(2, true);
      const warn = el('div', 'notice warn', 'The file changed since it was loaded, so this plan was not kept. Check your edit in step 2, then review the plan again. ');
      const back = el('button', 'btn ghost hv-go', 'Back to edit');
      back.type = 'button';
      back.onclick = () => show(2, true);
      warn.appendChild(back);
      planSlot.appendChild(warn);
      return;
    }
    HC.plan = plan;
    planSlot.innerHTML = '';
    planSlot.appendChild(hcPlanView(HC.plan));
    reviewBtn.disabled = !ready();
  };
  four.appendChild(reviewBtn);
  four.appendChild(planSlot);
  // Edits to the box must also re-check whether Review can run.
  box.addEventListener('input', () => { reviewBtn.disabled = !ready(); });

  // Steps: all four are built once and only shown or hidden, so every choice and guard above stays wired.
  const steps = [one, two, three, four];
  const met = (n) => (n === 1 ? !!(loaded && !loading && HC.sourceId && HC.text != null && avail.some((s) => s.id === HC.sourceId))
    : n === 2 ? met(1) && HC.text !== HC.current
      : n === 3 ? HC.picked.size > 0 : true);
  const bar = el('div', 'hc-nav');
  const back = el('button', 'btn', 'Back');
  back.type = 'button';
  back.onclick = () => show(HC.step - 1, true);
  const next = el('button', 'btn primary', 'Next');
  next.type = 'button';
  next.onclick = () => { if (met(HC.step)) show(HC.step + 1, true); };
  bar.appendChild(back);
  bar.appendChild(next);
  box.appendChild(bar);
  function nav() {
    back.hidden = HC.step === 1;
    next.hidden = HC.step === 4;
    next.disabled = !met(HC.step);
  }
  function show(n, focus) {
    HC.step = n;
    steps.forEach((sec, i) => { sec.hidden = i + 1 !== n; });
    for (const li of strip.querySelectorAll('li')) {
      if (li.dataset.stepName === String(n)) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
    }
    const src = avail.find((x) => x.id === HC.sourceId);
    summary.textContent = `${src ? src.label : 'No instructions chosen'} · ${hvPlural(HC.picked.size, 'situation')}`;
    nav();
    if (focus) steps[n - 1].querySelector('h3').focus();
  }
  // Reopened: the saved step is restored only once the source has loaded again, and to no later than the first
  // step whose choice is gone. A file that changed under the edit lands on step 2, where that is said.
  const resume = HC.step || 1;
  show(1, false);
  const first = HC.sourceId && avail.some((s) => s.id === HC.sourceId) ? HC.sourceId : avail.length === 1 ? avail[0].id : null;
  if (first) {
    loadSource(first).then((r) => {
      if (!r || gen !== HC.gen || HC.step !== 1) return;
      let to = 1;
      while (to < 4 && to < resume && met(to)) to++;
      if (r.moved && to > 2) to = 2;
      if (to !== 1) show(to, false);
    });
  }
  return box;
}

function hcPlanView(plan) {
  const box = el('div', 'hc-plan-view');
  box.appendChild(hvFacts([
    ['Writes both briefs', `${hvName(plan.writer.family)} · ${hcEffort(plan.writer.effort)}`],
    ['Judges them', `${hvName(plan.judge.family)}${plan.judge.effort ? ` · ${plan.judge.effort}` : ''} — ${plan.judge.why}`],
    ['Instructions', `${plan.source.label}: current ${hvBytes(plan.current.bytes)}, your edit ${hvBytes(plan.candidate.bytes)}`],
    ['In all', `${hvPlural(plan.totals.calls, 'call')} · about ${plan.totals.chars.toLocaleString()} characters sent, roughly ${plan.totals.roughTokens.toLocaleString()} tokens (a rough guess), plus the briefs the judge reads`],
  ]));
  const byId = Object.fromEntries(plan.scenarios.map((s) => [s.id, s]));
  const named = (s) => (s ? `${hcName(s)} (${hcWhere(s)})` : '');
  const t = hvTable(['Call', 'Sent', 'Rough tokens'], 'Calls by situation');
  for (const c of plan.calls) {
    const who = c.kind === 'judge' ? 'judge' : `writer · ${HC_SIDE[c.side].toLowerCase()}`;
    hvRow(t.body, [`${who} · ${named(byId[c.scenarioId])}`, `${c.chars.toLocaleString()} characters${c.plusBriefs ? ' + both briefs' : ''}`, `~${c.roughTokens.toLocaleString()}`]);
  }
  box.appendChild(t.box);
  if (plan.callsNote) box.appendChild(el('div', 'scope-note hv-line', plan.callsNote));
  for (const s of plan.scenarios) {
    const cut = [...s.context.truncated.map((f) => `${f} was cut short`), ...s.context.missing.map((f) => `${f} is not in that commit`)];
    if (cut.length) box.appendChild(el('div', 'scope-note hv-line', `${named(s)}: ${cut.join('; ')}.`));
  }
  box.appendChild(el('div', 'scope-note hv-line', 'Nothing is installed and no project is changed. The plan holds for 15 minutes.'));
  const start = el('button', 'btn primary hc-start', 'Start comparison');
  start.type = 'button';
  start.onclick = async () => {
    start.disabled = true;
    try {
      const { id } = await api('POST', '/api/harness/comparisons/start', { token: plan.token });
      HC.plan = null;
      location.hash = `#harness/compare/${id}`;
    } catch (e) { start.disabled = false; notice('error', e.message); }
  };
  box.appendChild(start);
  return box;
}

/* ── Trying a change: progress and results ───────────────────────────── */
async function hcShowResult(id, gen) {
  let rec = null, error = null;
  try { rec = await api('GET', `/api/harness/comparison?id=${encodeURIComponent(id)}`); } catch (e) { error = e.message; }
  if (gen !== HC.gen || S.view !== 'harness-compare') return;
  const c = $('content');
  c.innerHTML = '';
  c.appendChild(hcResultPage(rec, error));
  if (rec?.status === 'running') HC.timer = setTimeout(() => { if (gen === HC.gen && S.view === 'harness-compare') hcShowResult(id, gen); }, 1500);
}

function hcResultPage(rec, error) {
  const box = el('div', 'scope hv hc');
  box.appendChild(pageHeading('Comparison'));
  box.appendChild(hvGo('Back to Harness', '#harness/experiments'));
  if (error || !rec) { box.appendChild(el('div', 'notice error', `Could not read this comparison: ${error || 'no answer'}`)); return box; }
  box.appendChild(hvFacts([
    ['Status', HC_STATUS[rec.status] || rec.status],
    ['What changed', rec.source?.label || ''],
    ['Written by', `${hvName(rec.writer?.family)} · ${hcEffort(rec.writer?.effort)}, the same for both versions`],
    ['Judged by', `${hvName(rec.judge?.family)}${rec.judge?.effort ? ` · ${rec.judge.effort}` : ''}, without knowing which is which`],
    ['Started', hvWhen(rec.createdAt)],
  ]));
  if (rec.error) box.appendChild(el('div', 'notice error', rec.error));
  if (rec.status === 'running') {
    const stop = el('button', 'btn danger hc-cancel', 'Cancel');
    stop.type = 'button';
    stop.onclick = async () => {
      stop.disabled = true;
      try { await api('POST', '/api/harness/comparisons/cancel', { id: rec.id }); } catch (e) { notice('error', e.message); }
    };
    box.appendChild(stop);
  }
  const sum = el('section', 'hv-sec hc-summary');
  sum.dataset.part = 'summary';
  sum.appendChild(el('h3', 'mem-h3', 'Summary'));
  const chips = el('div', 'hc-chips');
  for (const [k, [word, tone]] of Object.entries(HC_VERDICT)) chips.appendChild(hvBadge(`${word}: ${rec.summary?.counts?.[k] ?? 0}`, tone));
  sum.appendChild(chips);
  sum.appendChild(el('div', 'scope-note hv-line', rec.summary?.note || ''));
  sum.appendChild(el('div', 'scope-note hv-line', `How this is decided: ${rec.howDecided || ''}`));
  box.appendChild(sum);
  for (const sc of rec.scenarios || []) box.appendChild(hcScenarioResult(sc, rec.briefs?.[sc.id] || {}));
  return box;
}

const HC_CALL = { waiting: 'waiting', running: 'running…', done: 'done', failed: 'failed', cancelled: 'cancelled', skipped: 'skipped' };
function hcScenarioResult(sc, briefs) {
  const sec = el('section', 'hv-sec hc-result');
  sec.dataset.scenario = sc.id;
  const head = el('div', 'hc-result-head');
  head.appendChild(el('h3', 'mem-h3', hcName(sc)));
  const [word, tone] = sc.verdict ? HC_VERDICT[sc.verdict.verdict] : [HC_CALL[sc.status] || sc.status, 'off'];
  head.appendChild(hvBadge(word, tone));
  sec.appendChild(head);
  sec.appendChild(el('div', 'scope-sub hc-where', hcWhere(sc)));
  if (sc.title && sc.title !== hcName(sc)) sec.appendChild(el('div', 'scope-sub hc-recorded', `Recorded as: ${sc.title}`));
  sec.appendChild(el('div', 'scope-sub', sc.calls.map((c) => `${c.kind === 'judge' ? 'judge' : `writer · ${HC_SIDE[c.side].toLowerCase()}`} ${HC_CALL[c.status] || c.status}`).join(' · ')));
  if (sc.error) sec.appendChild(el('div', 'notice error', sc.error));
  if (sc.verdict?.parts) {
    const p = sc.verdict.parts;
    const word2 = (v) => (v === 'candidate' ? 'your edit' : v === 'current' ? 'current' : 'neither');
    sec.appendChild(el('div', 'scope-note hv-line', `Favors — expected points: ${word2(p.expected)} · follows its instructions: ${word2(p.instructions)} · judge prefers: ${word2(p.preference)} · older checks (never decide): ${word2(p.checks)}.`));
    if (sc.verdict.note) sec.appendChild(el('div', 'notice warn hc-older-note', sc.verdict.note));
  }
  const j = sc.judge;
  if (j) {
    const t = hvTable(['', HC_SIDE.current, HC_SIDE.candidate], 'Side by side');
    const follows = (side) => `${j.sides[side].followsInstructions}${j.sides[side].missed.length ? ` — missed: ${j.sides[side].missed.join('; ')}` : ''}`;
    hvRow(t.body, ['Follows its instructions', follows('current'), follows('candidate')]);
    sec.appendChild(el('h4', 'hv-h4', 'Follows its instructions'));
    sec.appendChild(t.box);
    sec.appendChild(el('h4', 'hv-h4', 'Expected points covered'));
    const e = hvTable(['Point', HC_SIDE.current, HC_SIDE.candidate], 'Expected points covered');
    const met = (m) => (m ? `${m.met}${m.quote && m.met === 'yes' ? ` — “${m.quote}”` : ''}${m.note ? ` (${m.note})` : ''}` : '');
    for (const l of j.lines) hvRow(e.body, [`${l.id}: ${l.text}`, met(l.current), met(l.candidate)]);
    sec.appendChild(e.box);
  }
  if (sc.checks) {
    sec.appendChild(el('h4', 'hv-h4', 'Older answer-key checks'));
    sec.appendChild(el('div', 'scope-note', 'Written for an older version of the instructions: a hint, never the answer on its own.'));
    const o = hvTable(['Check', HC_SIDE.current, HC_SIDE.candidate], 'Older answer-key checks');
    // Both sides ran the same key lines in the same order, so rows pair by position, never by id.
    const cell = (r) => (r ? `${r.status}${r.note ? ` — ${r.note}` : ''}` : '');
    sc.checks.current.forEach((r, i) => hvRow(o.body, [`${r.id}: ${r.text}`, cell(r), cell(sc.checks.candidate[i])]));
    sec.appendChild(o.box);
  }
  if (j) {
    sec.appendChild(el('h4', 'hv-h4', 'Which brief serves the request better'));
    const pref = j.better === 'current' || j.better === 'candidate' ? HC_SIDE[j.better] : j.better === 'same' ? 'About the same' : 'Unclear';
    // The judge saw the two briefs as X and Y; its own words may use those names.
    const blind = sc.blind ? `In the judge’s words, X is ${HC_SIDE[sc.blind.X].toLowerCase()} and Y is ${HC_SIDE[sc.blind.Y].toLowerCase()}.` : '';
    sec.appendChild(hvFacts([['Judge’s choice', pref], ['Why', j.why], ...(blind ? [['X and Y', blind]] : []), ['Confidence', j.confidence]]));
    if (j.notes?.length) sec.appendChild(el('div', 'scope-note hv-line', `What the judge gave that could not be found in the text was not counted: ${j.notes.join('; ')}.`));
  }
  if (briefs.current != null || briefs.candidate != null) {
    const slot = el('div', 'hc-briefs');
    const toggle = el('button', 'btn ghost hv-go hc-read', HC.briefsOpen.has(sc.id) ? 'Hide both briefs' : 'Read both briefs');
    toggle.type = 'button';
    const draw = () => {
      slot.innerHTML = '';
      if (!HC.briefsOpen.has(sc.id)) return;
      for (const side of ['current', 'candidate']) {
        const col = el('div', 'hc-brief');
        col.appendChild(el('div', 'hv-h4', HC_SIDE[side]));
        // Model output is shown as text, never rendered.
        col.appendChild(el('pre', 'hc-brief-text', briefs[side] ?? '(no answer)'));
        slot.appendChild(col);
      }
    };
    toggle.onclick = () => {
      if (HC.briefsOpen.has(sc.id)) HC.briefsOpen.delete(sc.id); else HC.briefsOpen.add(sc.id);
      toggle.textContent = HC.briefsOpen.has(sc.id) ? 'Hide both briefs' : 'Read both briefs';
      draw();
    };
    sec.appendChild(toggle);
    sec.appendChild(slot);
    draw();
  }
  return sec;
}
