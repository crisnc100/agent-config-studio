/* Agent Config Studio — the Harness page: who does each job, what agents are told, what happened lately */

/**
 * Loaded before app.js; uses its helpers (el, api, pageHeading, introLine, scrollBox, entryForFile) and
 * workflow.js's wfDiagram at call time only. Everything shown comes from one GET /api/harness; the page
 * writes nothing and links to Models, Packs and the file editor for changes.
 */
const HV = { gen: 0, variants: {} };

async function openHarness() {
  if (!confirmDiscard()) return;
  S.view = 'harness';
  leaveEditor();
  window.history.replaceState(null, '', '#harness');
  renderSidebar(); renderTopbar(); renderTabs(); renderStatus();
  $('filebar').hidden = true;

  const c = $('content');
  c.innerHTML = '<div class="scope"><div class="scope-sub"><span class="spinner"></span> reading your setup…</div></div>';
  const gen = ++HV.gen;
  let data = null, error = null;
  try { data = await api('GET', '/api/harness'); } catch (e) { error = e.message; }
  if (gen !== HV.gen || S.view !== 'harness') return;
  c.innerHTML = '';
  c.appendChild(hvPage(data, error));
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

function hvPage(data, error) {
  const box = el('div', 'scope hv');
  box.appendChild(pageHeading('Harness'));
  box.appendChild(introLine(['How your agents are set up to work, and what they did in the last two weeks. Nothing on this page changes a file.']));
  if (error || !data) {
    const n = el('div', 'notice error', `Could not read your setup: ${error || 'no answer'}`);
    box.appendChild(n);
    return box;
  }
  box.appendChild(hvWho(data));
  box.appendChild(hvTold(data));
  box.appendChild(hvRecent(data.evidence || {}));
  box.appendChild(hvScenarios(data));
  return box;
}

/* ── Who does what ───────────────────────────────────────────────────── */
function hvWho(data) {
  const sec = hvSection('Who does what', 'Which models take each job, and the steps the installed skills follow. Change who does a job on Models.');
  sec.dataset.part = 'who';
  // A roles file that does not load leaves the jobs unknown, not unset: the reason is shown and nothing is drawn as chosen.
  const rolesError = data.roles?.error || null;
  const roles = rolesError ? null : data.roles?.roles;
  if (rolesError) sec.appendChild(el('div', 'notice error', `Your roles file could not be read, so who does each job is unknown: ${rolesError}`));
  else if (!roles) sec.appendChild(hvEmpty(data.roles?.why || 'Your roles could not be read.'));
  else if (!roles.length) sec.appendChild(hvEmpty('No roles are set yet.'));
  else {
    const { box, body } = hvTable(['Job', 'Models and effort', 'How one is chosen', 'What it is for'], 'Roles');
    for (const r of roles) {
      hvRow(body, [r.name, r.unset ? hvBadge('not set', 'off') : hvMembers(r), r.unset ? '' : hvSelection(r), r.note]);
    }
    sec.appendChild(box);
  }
  sec.appendChild(hvGo('Change on Models', '#models'));

  const packs = data.workflow?.packs || [];
  const hasSteps = (p) => !!(p.workflow?.strip || p.workflow?.steps?.length);
  const flows = packs.filter((p) => p.installed && hasSteps(p));
  const ctx = { roles, rolesError: roles ? null : 'unavailable', settings: data.workflow?.settings || {},
    installedParts: null, pickedParts: new Set() };
  sec.appendChild(el('h4', 'hv-h4', 'The steps'));
  if (data.workflow?.why) sec.appendChild(el('div', 'scope-note', data.workflow.why));
  if (!flows.length) sec.appendChild(hvEmpty('No installed skill pack has steps to show. Install the build or review packs from Packs.'));
  for (const p of flows) {
    const card = el('div', 'hv-flow');
    card.dataset.pack = p.id;
    card.appendChild(el('div', 'hv-flow-title', `${p.command || p.title} · ${p.title}`));
    // The chosen way to run it (Advisor's Second, Both) is kept per pack while the page is open.
    const draw = () => wfDiagram(p.workflow, {
      ...ctx, installedParts: new Set(p.installedParts), variant: HV.variants[p.id],
      onVariant: (id) => { HV.variants[p.id] = id; diagram.remove(); diagram = draw(); card.appendChild(diagram); },
    });
    let diagram = draw();
    card.appendChild(diagram);
    sec.appendChild(card);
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
/** How a job with several models picks one, in plain words. */
function hvSelection(r) {
  if (r.members.length < 2) return 'its only model';
  return r.selection === 'random' ? 'picks one at random' : 'first in order';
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
  const sec = hvSection('What agents are told', 'The instruction file each tool reads at the start of every session, and the skills that run the build and review loop.');
  sec.dataset.part = 'told';
  const files = data.instructions?.files || [];
  const { box, body } = hvTable(['Tool', 'File', 'Size', 'Last changed'], 'Instruction files');
  for (const f of files) {
    const tool = f.kind === 'note' ? hvCursorLabel(f) : f.kind === 'agreement' ? `${f.label} (working agreement)` : f.label;
    const size = f.exists ? hvBytes(f.bytes) : hvBadge(f.kind === 'note' ? 'no local note' : 'not found', 'off');
    hvRow(body, [tool, hvFile(f.display, f.open), size, f.exists ? hvWhen(f.modified) : '']);
  }
  sec.appendChild(box);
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
  sec.appendChild(hvGo('Manage on Packs', '#packs'));
  return sec;
}

/** Cursor's row: what its session hook actually delivers, from the model guide's own hook check. */
function hvCursorLabel(f) {
  const d = f.delivery || {};
  if (d.hook === 'update') return `${f.label} (its session hook needs an update before it reads Claude’s file)`;
  if (d.hook !== 'current') return `${f.label} (no session hook installed, so it does not get Claude’s file)`;
  if (d.note === 'local') return `${f.label} (reads Claude’s file, with this local note)`;
  if (d.note === 'installed') return `${f.label} (reads Claude’s file, with the note the Cursor pack installed at ${d.notePath})`;
  return `${f.label} (reads Claude’s file)`;
}

/* ── What happened recently ──────────────────────────────────────────── */
function hvRecent(ev) {
  const sec = hvSection('What happened recently', `The last ${ev.window?.days || 14} days, counted from the logs the build and review skills write.`);
  sec.dataset.part = 'recent';
  if (ev.why) { sec.appendChild(hvEmpty(ev.why)); return sec; }
  const logs = Object.fromEntries((ev.logs || []).map((l) => [l.key, l]));
  const missing = (key, what) => (logs[key] && !logs[key].present ? `${what} not found` : null);
  const b = ev.builds || {}, r = ev.reviews || {};
  const merges = Object.entries(ev.merges?.byAction || {});
  const causes = Object.entries(ev.fieldReports?.byCause || {});
  const evals = ev.reviewEvals || {};
  const rows = [
    ['Builds', missing('build-log', 'Build log') || (b.count ? `${hvPlural(b.count, 'build')} · ${b.timed} timed · ${hvDuration(b.totalMs)}` : `No builds logged in the last ${ev.window.days} days`)],
    ['Reviews', missing('review-log', 'Review log') || (r.reviews || r.fixChecks ? `${hvPlural(r.reviews, 'review')} · ${hvPlural(r.fixChecks, 'fix check')}` : `No reviews logged in the last ${ev.window.days} days`)],
    ['Merges', missing('merge-log', 'Merge log') || (merges.length ? merges.map(([a, n]) => `${a} ${n}`).join(' · ') : 'No merges logged')],
    ['Problems reported', missing('field-reports', 'Field reports folder') || (causes.length ? causes.map(([c, n]) => `${c.replace(/-/g, ' ')} ${n}`).join(' · ') : 'None reported')],
    ['Asked twice', ev.reasks ? `${hvPlural(ev.reasks, 'report')} where you had to ask again` : 'None reported'],
    ['Reviewer practice runs', missing('eval-log', 'Review eval log') || (evals.unavailable ? evals.why : evals.records ? `${hvPlural(evals.runs || evals.records, 'run')} · ${(evals.families || []).map((f) => f.caught != null ? `${hvName(f.family)} caught ${f.caught}/${f.bugs}, missed ${f.missed}, false alarms ${f.falseAlarms}` : `${hvName(f.family)} ${hvPlural(f.records, 'run')}`).join(' · ')}` : 'None in this window')],
    ['Rule changes to check', missing('changelog', 'Instruction changelog') || (ev.checkBack?.due ? `${hvPlural(ev.checkBack.due, 'change')} past the 14-day check with no result yet` : 'None waiting')],
  ];
  sec.appendChild(hvFacts(rows));
  const short = (ev.incomplete || []).map((k) => logs[k]?.label || k);
  if (short.length) sec.appendChild(el('div', 'notice warn', `Some counts may be low: ${short.join(', ')} ${short.length === 1 ? 'is' : 'are'} long enough that only the newest records were read, and they do not reach back the whole ${ev.window.days} days.`));
  if (ev.checkBack?.headings?.length) {
    const ul = el('ul', 'hv-list');
    for (const h of ev.checkBack.headings) ul.appendChild(el('li', null, h));
    sec.appendChild(ul);
  }
  sec.appendChild(el('h4', 'hv-h4', 'Where these numbers come from'));
  const ul = el('ul', 'hv-list');
  for (const l of ev.logs || []) {
    const li = el('li');
    li.appendChild(el('span', 'scope-path', l.display));
    li.appendChild(document.createTextNode(' '));
    const kept = l.key === 'field-reports' ? 'the newest reports read' : 'the newest records kept';
    li.appendChild(l.why ? hvBadge('could not be read', 'err') : l.present ? hvBadge(l.records != null ? hvPlural(l.records, l.key === 'field-reports' ? 'report' : 'record') + (l.capped ? `, ${kept}` : '') : 'found', l.capped ? 'warn' : 'ok') : hvBadge('not found', 'off'));
    ul.appendChild(li);
  }
  sec.appendChild(ul);
  if (ev.transcripts?.why) sec.appendChild(el('div', 'scope-note hv-line', ev.transcripts.why + '.'));
  return sec;
}

/* ── Scenarios and results ───────────────────────────────────────────── */
function hvScenarios(data) {
  const sec = hvSection('Scenarios and results', 'Past situations to replay against a changed instruction, and what earlier comparisons found.');
  sec.dataset.part = 'scenarios';
  const sc = data.scenarios || {};
  const res = data.results || {};
  if (!sc.comparable?.length) sec.appendChild(hvEmpty('No scenarios to compare yet. Comparing two versions of an instruction on past situations comes next.'));
  const cases = sc.reviewEvalCases;
  if (cases) {
    sec.appendChild(hvFacts([['Code review practice cases', cases.present ? (cases.count ? hvPlural(cases.count, 'case') : 'Folder is empty') : 'Folder not found']]));
  }
  if (!res.comparisons?.length) sec.appendChild(el('div', 'scope-note hv-line', 'No comparisons yet.'));
  const latest = res.latestReviewEval;
  if (latest?.unavailable) sec.appendChild(el('div', 'scope-note hv-line', latest.why));
  if (latest?.families?.length) {
    sec.appendChild(el('h4', 'hv-h4', `Latest reviewer practice run · ${hvWhen(latest.ts)}`));
    const t = hvTable(['Model', 'Bugs caught', 'Missed', 'False alarms', 'Errors'], 'Latest reviewer practice run');
    for (const f of latest.families) {
      const x = f.totals || {};
      hvRow(t.body, [hvName(f.family) + (f.effort ? ` · ${f.effort}` : ''), x.caught != null ? `${x.caught}/${x.bugs}` : '—', x.missed ?? '—', x.falseAlarms ?? '—', x.errored ?? '—']);
    }
    sec.appendChild(t.box);
  }
  return sec;
}
