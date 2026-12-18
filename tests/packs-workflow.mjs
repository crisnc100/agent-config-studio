/**
 * Workflow diagrams (builds/ui-clarity PR B): each pack's `workflow` in
 * pack.json — its shape, checked by validatePack; a drift guard against the
 * pack's SKILL.md twins; the catalog route passing it through with the home
 * review config's security setting; and each pack's page drawing it as a
 * list of steps (fake DOM, stubbed routes): who does each step, resolved live
 * from the studio's roles; pools, the Grade's judge walk, unset roles; dimmed steps
 * for a part or setting that is off; the variant switch; the one-line strips;
 * the grid's legend; and the
 * Models role rows' "Steps:" line. No browser: tests/ui-words.mjs and the QA
 * run cover how it looks.
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, sandbox, tests } from './fixtures/packs-sandbox.mjs';
import { bootPage, routesFor, settle } from './fixtures/shell-page.mjs';
import { loadCatalog, validatePack, machine } from '../lib/packs.js';
import { catalogView, securitySetting } from '../lib/packs-routes.js';

const { ok, done } = tests();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clone = (x) => JSON.parse(JSON.stringify(x));

/* ── the data: every pack, its shape, and what its skills say ────────── */
console.log('\nworkflow data in pack.json');
const catalog = loadCatalog();
const rolesIn = (wf) => {
  const out = new Set();
  const add = (s) => { if (s?.role) out.add(s.role); if (s?.also) out.add(s.also); };
  for (const s of wf.steps || []) { add(s); for (const o of Object.values(s.variants || {})) add(o); }
  return out;
};
{
  ok('every pack has a workflow', catalog.every((p) => p.workflow && typeof p.workflow === 'object'), catalog.filter((p) => !p.workflow).map((p) => p.id).join(', '));
  const strips = catalog.filter((p) => p.workflow?.strip).map((p) => p.id).sort();
  ok('handoff, flag, worktree, cursor and orca are one-line strips; every other pack is a diagram of steps', JSON.stringify(strips) === '["cursor","flag","handoff","orca","worktree"]'
    && catalog.filter((p) => !p.workflow?.strip).every((p) => p.workflow.steps.length >= 3), JSON.stringify(strips));
  const rg = catalog.find((p) => p.id === 'review-gate').workflow;
  ok('review-gate: the /pr-review flow, with no variant tabs (the reviewer tiers are /code-review\'s)', rg.command === '/pr-review' && !rg.variants?.length, JSON.stringify(rg.variants));
  ok('review-gate: the steps /pr-review names, in order', JSON.stringify(rg.steps.map((s) => s.id)) === '["context","review","security","fix","dispute","check","close","gate","merge"]',
    JSON.stringify(rg.steps.map((s) => s.id)));
  ok('…the code review and the security check run side by side, and the note says each runs alone too', rg.steps.find((s) => s.id === 'security').beside === 'review'
    && rg.steps.filter((s) => s.beside).length === 1 && /\/code-review/.test(rg.note || '') && /\/security-check/.test(rg.note || ''), JSON.stringify(rg.note));
  ok('…the optional context pass comes first, before the code review and never right before the fix check, run by the writer role, and the note says /pr writes the description after the push',
    rg.steps.findIndex((s) => s.id === 'context') === 0 && rg.steps.findIndex((s) => s.id === 'context') < rg.steps.findIndex((s) => s.id === 'review')
    && rg.steps.findIndex((s) => s.id === 'context') !== rg.steps.findIndex((s) => s.id === 'check') - 1
    && /before the review/.test(rg.steps.find((s) => s.id === 'context').note) && !/fix check/.test(rg.steps.find((s) => s.id === 'context').note)
    && rg.steps.find((s) => s.id === 'context').role === 'writer'
    && /\/context-pass/.test(rg.steps.find((s) => s.id === 'context').what) && /After the push, \/pr writes the description/.test(rg.note || ''), JSON.stringify(rg.note));
  // PR C: eight steps share one row, so each says what it does in one short line.
  const whats = rg.steps.flatMap((st) => [st.what, ...Object.values(st.variants || {}).map((o) => o.what)]).filter(Boolean);
  ok('review-gate: every step\'s description is one short line (36 characters at most)', whats.every((w) => w.length <= 36), whats.filter((w) => w.length > 36).join(' | '));
  ok('…the security pass follows the security setting, the push gate its part', rg.steps.find((s) => s.id === 'security').setting === 'security'
    && rg.steps.find((s) => s.id === 'gate').part === 'push-gate');
  ok('…and Merge, last, is merge.mjs in the code-review part, following the merge setting', JSON.stringify((({ id, who, tool, part, setting }) => ({ id, who, tool, part, setting }))(rg.steps.at(-1)))
    === '{"id":"merge","who":"script","tool":"merge.mjs","part":"code-review","setting":"merge"}', JSON.stringify(rg.steps.at(-1)));
  const build = catalog.find((p) => p.id === 'build').workflow;
  ok('build: Understand, Shape, Bounce, you approve, Build, Grade, you judge — and a lightweight note',
    JSON.stringify(build.steps.map((s) => [s.id, s.who, s.role || null])) === JSON.stringify([['understand', 'agent', null], ['shape', 'agent', null], ['bounce', 'role', 'advisor'], ['approve', 'you', null], ['build', 'role', 'builder'], ['grade', 'role', 'judge'], ['judge', 'you', null]])
      && /lightweight/i.test(build.note || '') && /then \/pr-review when the branch is ready for its PR\.$/.test(build.note || ''), JSON.stringify(build.steps.map((s) => s.id)));
  ok('build: the Grade step carries the grader-pick note', build.steps.find((s) => s.id === 'grade').swap === 'grade');
  const pr = catalog.find((p) => p.id === 'pr').workflow;
  ok('pr: facts script, your agent writes, --check, gh — and "no extra model is called"', pr.steps.map((s) => s.who).join() === 'script,agent,script,script'
    && /no extra model is called/i.test(pr.note || ''));
  const adv = catalog.find((p) => p.id === 'advisor').workflow;
  ok('advisor: Advisor, Second and Both tabs', JSON.stringify(adv.variants.map((v) => v.id)) === '["advisor","second","both"]');
  ok('review-gate: the two reviewers are named by their skills', /\/code-review/.test(rg.steps.find((s) => s.id === 'review').what) && /\/security-check/.test(rg.steps.find((s) => s.id === 'security').what),
    JSON.stringify(rg.steps.slice(0, 2).map((s) => s.what)));
  const so = catalog.find((p) => p.id === 'second-opinion').workflow.steps.find((s) => s.id === 'ask');
  ok('second-opinion "Its take": the advisor and its second opinion, plus the reviewer pool (f1)', so.role === 'advisor' && so.use === 'both' && so.also === 'reviewer', JSON.stringify(so));
  ok('every summary in plain words: no "ACS", no "Frame, Bar and Judge", no "role" jargon', catalog.every((p) => !/\bACS\b|Frame, Bar|\brole\b/.test(p.summary)),
    catalog.filter((p) => /\bACS\b|Frame, Bar|\brole\b/.test(p.summary)).map((p) => `${p.id}: ${p.summary}`).join(' | '));
  ok('the strips say who does them: handoff and flag your session agent, worktree you, Cursor a script', ['handoff', 'flag'].every((id) => catalog.find((p) => p.id === id).workflow.stripWho === 'agent')
    && catalog.find((p) => p.id === 'worktree').workflow.stripWho === 'you'
    && catalog.find((p) => p.id === 'cursor').workflow.stripWho === 'script');
  for (const id of ['handoff', 'flag', 'worktree']) {
    const s = catalog.find((p) => p.id === id).workflow.strip;
    ok(`${id}: its strip names who does it and that no extra model is called`, typeof s === 'string' && /no extra model/i.test(s), s);
  }
}

console.log('\nvalidatePack checks the workflow shape (R6)');
{
  const base = catalog.find((p) => p.id === 'review-gate');
  const bad = (name, mutate, re) => {
    const p = clone(base);
    mutate(p.workflow, p);
    let msg = null;
    try { validatePack(p); } catch (e) { msg = e.message; }
    ok(`refuses ${name}`, !!msg && re.test(msg), msg);
  };
  ok('accepts every shipped workflow', catalog.every((p) => { try { validatePack(clone(p)); return true; } catch { return false; } }));
  bad('a step with an unknown "who"', (w) => { w.steps[0].who = 'robot'; }, /who/);
  bad('a role step without a role', (w) => { delete w.steps[0].role; }, /role/);
  bad('a step linked to a part the pack does not have', (w) => { w.steps.at(-1).part = 'no-such-part'; }, /part/);
  bad('a setting the studio does not read', (w) => { w.steps[1].setting = 'colour'; }, /setting/);
  bad('a step override for a variant that does not exist', (w) => { (w.steps[0].variants ??= {}).nope = { what: 'x' }; }, /variant/);
  // Steps by id, so each shape breaks exactly one of the beside rules: the review-gate order is context, review,
  // security (beside review), fix, dispute, …
  const step = (w, id) => w.steps.find((s) => s.id === id);
  const besideMsg = (id) => new RegExp(`step ${id}: beside must name the step just before it, which is not beside another`);
  bad('a step beside a step that is not the one before it', (w) => { step(w, 'dispute').beside = 'review'; }, besideMsg('dispute'));
  bad('a step beside one that is itself beside another', (w) => { step(w, 'security').beside = 'review'; step(w, 'fix').beside = 'security'; }, besideMsg('fix'));
  bad('the first step beside anything', (w) => { w.steps[0].beside = 'review'; }, besideMsg('context'));
  bad('two steps with one id', (w) => { w.steps[2].id = w.steps[1].id; }, /id/);
  bad('a step without a label', (w) => { w.steps[0].label = ''; }, /label/);
  bad('neither steps nor a strip', (w) => { delete w.steps; }, /steps|strip/);
}

console.log('\ndrift guard: every role a workflow names is in its SKILL.md twins');
{
  for (const pack of catalog) {
    const roles = rolesIn(pack.workflow);
    if (!roles.size) continue;
    const skill = pack.parts.find((p) => p.kind === 'skill');
    // The skill the card's command runs (/pr-review in the review gate's part of three skills), else the part's first.
    const own = (h) => skill.files.map((f) => path.join(ROOT, f.from || f)).filter((f) => f.includes(`/skills/${h}/`) && f.endsWith('SKILL.md'))
    const twins = ['claude', 'codex'].map((h) => ({ h, file: own(h).find((f) => f.endsWith(`/${pack.workflow.command.replace(/^\//, '')}/SKILL.md`)) || own(h)[0] }));
    for (const { h, file } of twins) {
      ok(`${pack.id}: its ${h} SKILL.md exists`, !!file && fs.existsSync(file), JSON.stringify(skill.files).slice(0, 200));
      if (!file) continue;
      const text = fs.readFileSync(file, 'utf8');
      // A variant documented only in some twins says so (`twins`); its roles are checked there only.
      const only = (pack.workflow.variants || []).filter((v) => v.twins && !v.twins.includes(h)).map((v) => v.id);
      const need = new Set();
      for (const s of pack.workflow.steps) {
        if (s.role) need.add(s.role);
        for (const [v, o] of Object.entries(s.variants || {})) if (!only.includes(v)) { if (o.role) need.add(o.role); if (o.also) need.add(o.also); }
      }
      const missing = [...need].filter((r) => !new RegExp(`\\b${r}\\b`).test(text));
      ok(`${pack.id}: every role its workflow names is in the ${h} SKILL.md`, missing.length === 0, missing.join(', '));
    }
  }
}

/* ── the route: workflow passed through, the security setting read (R2a, R2d) ── */
console.log('\nthe catalog route: workflow and the review gate\'s security setting');
const sb = sandbox('wf', { clis: ['claude', 'codex'] });
const m = machine(sb.env);
{
  const view = catalogView(m, { installedOf: () => true });
  ok('every pack carries its workflow through the route', view.packs.every((p) => p.workflow && JSON.stringify(p.workflow) === JSON.stringify(catalog.find((c) => c.id === p.id).workflow)));
  ok('no home review config: security is "off"', view.settings?.security === 'off' && securitySetting(m) === 'off', JSON.stringify(view.settings));
  const cfg = path.join(sb.home, '.agent-config-studio', 'review-gate', 'config.json');
  fs.mkdirSync(path.dirname(cfg), { recursive: true });
  for (const level of ['required', 'always', 'off']) {
    fs.writeFileSync(cfg, JSON.stringify({ security: { run: level } }));
    ok(`security.run "${level}" in the home config reads as "${level}"`, securitySetting(m) === level);
  }
  fs.writeFileSync(cfg, JSON.stringify({ security: { run: 'sometimes' } }));
  ok('an unknown level reads as "off"', securitySetting(m) === 'off');
  fs.writeFileSync(cfg, '{ not json');
  ok('a malformed config reads as "off", never throws', securitySetting(m) === 'off');
  fs.writeFileSync(cfg, JSON.stringify({ security: { run: 'required' } }));
}

/* ── the page: the diagrams, drawn from the roles the studio has now ─── */
const member = (family, effort) => ({ family, own: '', effort });
const role = (name, fams, effort, extra = {}) => ({ name, use: fams, ids: fams.map((f) => ID[f]), effort, resolvedEffort: effort, members: fams.map((f) => member(f, effort)),
  altMember: null, alt: '', altId: '', note: '', custom: false, provenance: {}, defaults: null, warnings: [], ...extra });
const ID = { fable: 'claude-fable-5-1', opus: 'claude-opus-5-5', sonnet: 'claude-sonnet-5-5', sol: 'gpt-6-sol', astra: 'gpt-6-astra', grok: 'grok-4.7' };
const rolesView = (over = {}) => ({
  roles: [
    role('advisor', ['fable'], 'high', { alt: 'astra', altId: ID.astra, altMember: member('astra', 'high') }),
    role('builder', ['opus', 'sol'], 'high'),
    role('investigator', ['fable'], 'high'),
    role('judge', ['fable'], 'high'),
    role('reviewer', ['opus', 'sol'], 'xhigh'),
    role('writer', ['opus', 'sonnet'], 'medium'),
    { name: 'security', unset: true, use: [], ids: [], effort: '', resolvedEffort: '', members: [], altMember: null, alt: '', altId: '', note: '', custom: false, provenance: {}, defaults: null, warnings: [] },
    ...(over.extra || []),
  ].map((r) => (over[r.name] ? { ...r, ...over[r.name] } : r)),
  flavor: [], families: Object.keys(ID), efforts: ['low', 'medium', 'high', 'xhigh', 'max'], limits: {}, base: 'b', userText: '{}', error: null, userFile: '~/x',
  describe: { harness: 'claude', label: 'Claude', installed: true, model: 'x', modelLabel: 'X', ready: true, why: null, running: false, limits: { description: 4000 } },
});
const status = () => ({ job: { running: false, result: { packs: [], legacy: [], checkedAt: Date.now(), trust: false } } });

const state = { catalog: catalogView(m, { installedOf: () => true }), roles: rolesView(), roleGets: 0 };
state.catalog.settings.security = 'off';
const routes = routesFor({
  'GET /api/packs': () => state.catalog,
  'GET /api/packs/status': status,
  'GET /api/models/roles': () => { state.roleGets++; return state.roles; },
  'GET /api/models': () => ({ pending: 0, checkedAt: Date.now(), catalogs: [], claudeVersion: null, rows: [] }),
  'GET /api/model-guide': () => ({ targets: [], rolesError: null }),
  'GET /api/models/where': () => ({ hits: [], roles: [] }),
  'POST /api/models/roles/set': () => ({ saved: true, base: 'b2', warnings: [] }),
  'POST /api/packs/plan': (b) => ({ packs: [b.pack], units: [], requirements: [], notes: [], preview: [{ path: '~/x/SKILL.md', symbol: '+', what: 'new file' }],
    warnings: [], kept: [], refusals: [], roles: [], changes: true, signature: 'sig' }),
  'POST /api/packs/apply': (b) => { state.applied.push(b); return { units: [b.pack], packs: [b.pack], backupDir: null, kept: [], notes: [], warnings: [], log: [] }; },
});
state.applied = [];

try {
  console.log('\neach pack\'s page draws its workflow (B1)');
  const page = await bootPage({ routes, hash: '#packs' });
  const c = () => page.$('content');
  for (let i = 0; i < 100 && !c().querySelector('.pk-card'); i++) await sleep(30);
  await settle(10);
  const t = (n) => (n ? page.text(n) : '');
  // A pack's page, opened through its route when another one is shown (the diagrams live on the pack pages now).
  const card = (id) => {
    if (page.eval('S.view') !== 'pack' || page.eval('PK.page') !== id) page.navigate(`#packs/${id}`);
    return c().querySelector(`.pk-page[data-pack="${id}"]`);
  };
  const step = (pack, id) => card(pack)?.querySelector(`.step[data-step="${id}"]`);
  const who = (pack, id) => t(step(pack, id)?.querySelector('.who'));

  ok('the grid names each pack\'s command: /pr-review, /build, /pr, /advisor, /second-opinion, /handoff, /flag, wnew',
    catalog.every((p) => t(c().querySelector(`.pk-card[data-pack="${p.id}"] .pk-card-cmd`)) === p.workflow.command), catalog.map((p) => t(c().querySelector(`.pk-card[data-pack="${p.id}"] .pk-card-cmd`))).join(' '));
  ok('every pack draws a diagram or a one-line strip', catalog.every((p) => (p.workflow.strip ? !!card(p.id)?.querySelector('.pk-strip') : card(p.id)?.querySelectorAll('.step').length === p.workflow.steps.length)),
    catalog.map((p) => `${p.id}:${card(p.id)?.querySelectorAll('.step').length}`).join(' '));
  const runs = card('review-gate').querySelector('#pk-sec-runs').children;
  ok('the steps sit in How it runs, right after its lead line', t(runs[0]) === 'How it runs' && runs[1]?.classList.contains('pk-sec-lead') && runs[2]?.classList.contains('pk-flow'), runs.map((k) => k.className || k.localName).join(' '));
  ok('Packs asked for the roles itself when it opened (R3)', state.roleGets === 1, state.roleGets);
  ok('a pool step lists its members by family, efforts left to Models: "reviewer Opus or Sol · picked per review"', /^reviewer/.test(who('review-gate', 'review'))
    && /Opus or Sol/.test(who('review-gate', 'review')) && /picked per review/.test(who('review-gate', 'review')) && !/xhigh/.test(who('review-gate', 'review')), who('review-gate', 'review'));
  ok('…each model name in its own unbreakable span, so a line never breaks mid-name', step('review-gate', 'review').querySelectorAll('.w-m').map(t).join('|') === 'Opus|Sol',
    step('review-gate', 'review').querySelectorAll('.w-m').map(t).join('|'));
  ok('a single-model role shows the model: "advisor Fable"', /advisor/.test(who('build', 'bounce')) && /Fable/.test(who('build', 'bounce')) && !/high/.test(who('build', 'bounce')), who('build', 'bounce'));
  ok('the Grade step names the judge walk: "the first on a vendor other than the builder\'s with usage left"',
    /judge/.test(who('build', 'grade')) && /Fable/.test(who('build', 'grade')) && /the first on a vendor other than the builder.s with usage left; the builder.s vendor when no other has any/.test(who('build', 'grade'))
    && !/instead when the builder/.test(who('build', 'grade')), who('build', 'grade'));
  // An unset role: the chip says "not set" quietly; one line per page links to the first unset role's row (design 3, f2).
  const quiet = step('review-gate', 'security')?.querySelector('.w-unset');
  ok('an unset role\'s chip says "not set", quietly, with no link of its own', t(quiet) === 'not set' && quiet.localName !== 'a', who('review-gate', 'security'));
  const line = card('review-gate').querySelector('.pk-unset');
  const go = line?.querySelector('a');
  ok('…and one line per page: "1 role not set — choose it on Models", linked to that role\'s row', /^1 role not set — choose it on Models$/.test(t(line))
    && go?.getAttribute('href') === '#models&role=security', `${t(line)} ${go?.getAttribute('href')}`);
  ok('…a page whose roles are all set has no such line', !card('build').querySelector('.pk-unset'));
  ok('…and every page names its command in a pill', catalog.every((p) => t(card(p.id).querySelector('.pk-pill')) === p.workflow.command));
  ok('the handoff strip carries its who-chip, "your session agent", coloured like the diagrams', t(card('handoff').querySelector('.pk-strip .w.agent')) === 'your session agent'
    && t(card('worktree').querySelector('.pk-strip .w.you')) === 'you');
  ok('…and its page head shows the Ready state', !!card('handoff').querySelector('.pk-page-meta .pk-ready'));
  ok('the Grade walk: always shown', /the first on a vendor other than the builder.s with usage left/.test(who('build', 'grade')), who('build', 'grade'));
  ok('Dispute, with two reviewers in the pool: "another model from the pool than the one that found it"', /another model from the pool than the one that found it/.test(who('review-gate', 'dispute')), who('review-gate', 'dispute'));
  ok('second-opinion "Its take": Fable and Astra, plus the reviewer pool (f1)', /Fable and Astra/.test(who('second-opinion', 'ask'))
    && /reviewer/.test(who('second-opinion', 'ask')) && /Opus or Sol/.test(who('second-opinion', 'ask')), who('second-opinion', 'ask'));
  ok('each step\'s mark is coloured by who does it: a role, a script', step('review-gate', 'review').querySelector('.step-mark')?.classList.contains('role')
    && step('review-gate', 'close').querySelector('.step-mark')?.classList.contains('script') && step('build', 'judge').querySelector('.step-mark')?.classList.contains('you'));
  ok('who is you, your session agent, or a script with no model', /^you\b/.test(who('build', 'judge')) && /your session agent/.test(who('build', 'understand'))
    && who('review-gate', 'close') === 'script' && who('review-gate', 'gate') === 'git hook',
    `${who('build', 'judge')} | ${who('build', 'understand')} | ${who('review-gate', 'close')} | ${who('review-gate', 'gate')}`);
  ok('the context pass names the writer role, Opus or Sonnet, and that it runs before the review, which reads it', /^writer/.test(who('review-gate', 'context')) && /Opus or Sonnet/.test(who('review-gate', 'context'))
    && /optional, before the review, which reads it/.test(who('review-gate', 'context')) && !/before the fix check/.test(who('review-gate', 'context')), who('review-gate', 'context'));
  const flowKids = card('review-gate').querySelector('.flow').children;
  const at2 = flowKids.indexOf(step('review-gate', 'review'));
  ok('the security check is the row after the code review, shaded, saying it runs at the same time', at2 !== -1
    && flowKids[at2 + 1] === step('review-gate', 'security') && step('review-gate', 'security').classList.contains('beside')
    && /^At the same time as the code review\.$/.test(t(step('review-gate', 'security').querySelector('.pair-note')))
    && flowKids.length === 9, `${at2} ${flowKids.map((k) => k.className).join(' | ')}`);
  ok('…and the steps are one list, in the pack\'s order', JSON.stringify(flowKids.map((k) => k.dataset.step)) === JSON.stringify(catalog.find((p) => p.id === 'review-gate').workflow.steps.map((s) => s.id)));
  ok('pr says no extra model is called', /No extra model is called/.test(t(card('pr').querySelector('.pk-flow-note'))));
  ok('build notes its lightweight mode', /lightweight/i.test(t(card('build').querySelector('.pk-flow-note'))));
  ok('the strips: handoff says your session agent writes it, with no extra model', /your session agent/.test(t(card('handoff').querySelector('.pk-strip'))) && /no extra model/i.test(t(card('handoff').querySelector('.pk-strip'))));
  ok('models come from the roles, said once under the steps', /^Models come from your roles on the Models page\.$/.test(t(card('review-gate').querySelector('.pk-rail-note'))));
  // One legend, on the grid: what each colour means, for every pack (direction.md).
  page.navigate('#packs');
  await settle(5);
  ok('the grid\'s legend says what each colour means: a model from your roles, your session agent, you, a script', JSON.stringify(c().querySelectorAll('.pk-legend li').map(t)) === '["a model from your roles","your session agent","you","a script"]'
    && c().querySelectorAll('.pk-legend li .pk-strip-seg').map((s) => s.className).join('|') === 'pk-strip-seg role|pk-strip-seg agent|pk-strip-seg you|pk-strip-seg script', c().querySelectorAll('.pk-legend li').map(t).join(' | '));
  ok('…and no page repeats a legend', !card('review-gate').querySelector('.legend, .pk-legend'));
  // No folds on Packs (Cris): a part's one line is on its row; what the pack changes is under Files and undo.
  ok('a part has no fold: one row each with its one line, and the changes under Files and undo', card('review-gate').querySelectorAll('.pk-part summary, .pk-part details').length === 0
    && card('review-gate').querySelectorAll('.pk-part').length === catalog.find((p) => p.id === 'review-gate').parts.length
    && card('review-gate').querySelectorAll('.pk-part').every((r) => t(r.querySelector('.pk-part-what')).length > 0)
    && card('review-gate').querySelectorAll('#pk-sec-files .pk-paths li').length === catalog.find((p) => p.id === 'review-gate').explain.changes.length);
  // The parts as the catalog route serves them: a skill part's what comes from its SKILL.md there.
  const rgParts = (state.catalog.packs || state.catalog).find((p) => p.id === 'review-gate').parts;
  const partRow = (id) => card('review-gate').querySelector(`.pk-part[data-part="${id}"]`);
  ok('…each part\'s row is titled with its own part\'s name, and says what that part is', rgParts.length > 0
    && rgParts.every((p) => t(partRow(p.id)?.querySelector('.pk-part-name')) === p.title && t(partRow(p.id)?.querySelector('.pk-part-what')).length > 0 && String(p.explain?.what || '').replace(/\s+/g, ' ').trim().startsWith(t(partRow(p.id)?.querySelector('.pk-part-what')))),
    rgParts.map((p) => `${p.id}: ${t(partRow(p.id)?.querySelector('.pk-part-name'))}`).join(' | '));

  console.log('\nsteps dim when their part or setting is off (R5)');
  ok('security off in the home config: the security pass is dimmed and marked "off"', step('review-gate', 'security').classList.contains('off') && t(step('review-gate', 'security').querySelector('.step-off')) === 'off');
  ok('a step with neither is always on', !step('review-gate', 'close').classList.contains('off') && !step('review-gate', 'review').classList.contains('off'));
  ok('the push gate part is not installed: its step is dimmed', step('review-gate', 'gate').classList.contains('off'));
  const partBtn = (part, label) => card('review-gate').querySelector(`.pk-part[data-part="${part}"]`)?.querySelectorAll('button').find((b) => t(b) === label);
  partBtn('push-gate', 'Add…').click();
  await settle(5);
  ok('Add… on the push gate (its install preview open): its step comes on', !step('review-gate', 'gate').classList.contains('off'));
  card('review-gate').querySelector('.pk-part[data-part="push-gate"] .pk-preview').querySelectorAll('button').find((b) => t(b) === 'Cancel').click();
  await settle(5);
  ok('Cancel: the step dims again', step('review-gate', 'gate').classList.contains('off'));

  console.log('\nvariant switch (R4)');
  ok('review-gate has no variant switch', card('review-gate').querySelectorAll('.pk-tab').length === 0);
  const tabs = card('advisor').querySelectorAll('.pk-tab');
  ok('advisor: a segmented control of three, the first pressed', tabs.length === 3 && tabs[0].getAttribute('aria-pressed') === 'true' && tabs.slice(1).every((b) => b.getAttribute('aria-pressed') === 'false')
    && card('advisor').querySelector('.pk-tabs')?.getAttribute('role') === 'group');
  card('advisor').querySelectorAll('.pk-tab').find((b) => t(b) === 'Second').click();
  await settle(5);
  ok('advisor Second: the role\'s second opinion, Astra', /Astra/.test(who('advisor', 'ask')) && !/Fable/.test(who('advisor', 'ask')), who('advisor', 'ask'));
  ok('…the selected choice\'s hint renders beside the switch: "/advisor second — the role’s second opinion"', /^\/advisor second — the role’s second opinion$/.test(t(card('advisor').querySelector('.pk-flow-hint'))), t(card('advisor').querySelector('.pk-flow-hint')));
  card('advisor').querySelectorAll('.pk-tab').find((b) => t(b) === 'Both').click();
  await settle(5);
  ok('advisor Both: "Fable and Astra", blind, in parallel (design 4)', /Fable and Astra/.test(who('advisor', 'ask')) && /blind, in parallel/.test(who('advisor', 'ask')), who('advisor', 'ask'));

  console.log('\nf3: an install refreshes the roles the diagrams show');
  const before = state.roleGets;
  card('handoff').querySelector('.pk-page-actions').querySelectorAll('button').find((b) => t(b) === 'Install').click();
  for (let i = 0; i < 100 && !card('handoff').querySelector('.pk-apply'); i++) await sleep(20);
  card('handoff').querySelector('.pk-apply').click();
  for (let i = 0; i < 100 && !state.applied.length; i++) await sleep(20);
  for (let i = 0; i < 100 && state.roleGets === before; i++) await sleep(20);
  ok('after Install, Packs asks for the roles again (a role the install set shows at once)', state.applied.length === 1 && state.roleGets > before, `${state.applied.length} ${before}→${state.roleGets}`);

  console.log('\nlive roles: change one on Models, open Packs, the diagram follows (R3)');
  state.roles = rolesView({ reviewer: { use: ['grok'], ids: [ID.grok], members: [member('grok', 'high')], resolvedEffort: 'high', effort: 'high' } });
  page.$('btn-models')?.click() ?? page.eval("location.hash = '#models'");
  for (let i = 0; i < 100 && page.eval('S.view') !== 'models'; i++) await sleep(20);
  page.$('btn-packs').click();
  for (let i = 0; i < 100 && !/Grok/.test(who('review-gate', 'fix') + who('review-gate', 'check') + who('review-gate', 'review')); i++) await sleep(30);
  ok('Packs asks for the roles again on open, and the review now names Grok', state.roleGets >= 2 && /Grok/.test(who('review-gate', 'check')), `${state.roleGets} ${who('review-gate', 'check')}`);
  ok('no page errors', page.errors.length === 0, page.errors.join(' | '));
  page.done();

  console.log('\nModels: each role row says which steps use it (R10)');
  state.roles = rolesView();
  const mp = await bootPage({ routes, hash: '#models' });
  for (let i = 0; i < 100 && !mp.$('content').querySelector('.roles-steps'); i++) await sleep(30);
  await settle(10);
  const steps = (name) => mp.text(mp.$('content').querySelectorAll('.roles-row').find((r) => r.dataset.role === name)?.querySelector('.roles-steps') || { textContent: '' });
  ok('reviewer: "Steps: /pr-review · Code review, Dispute, Fix check …"', /^Steps:/.test(steps('reviewer')) && /\/pr-review · Code review/.test(steps('reviewer')) && /Fix check/.test(steps('reviewer')), steps('reviewer'));
  ok('judge: the Grade in /build, and no /pr-review step', /\/build · Grade/.test(steps('judge')) && !/\/pr-review/.test(steps('judge')), steps('judge'));
  ok('security: its step says it is off', /\/pr-review · Security check \(off\)/.test(steps('security')), steps('security'));
  ok('investigator: no pack uses it', /no pack uses it/.test(steps('investigator')), steps('investigator'));
  ok('family cards keep "Used by N roles"', !mp.$('content').querySelector('.model-card') || mp.$('content').querySelectorAll('.model-used-toggle').every((b) => /Used by/.test(mp.text(b))));
  ok('no page errors on Models', mp.errors.length === 0, mp.errors.join(' | '));
  mp.done();

  console.log('\nf2: "choose it on Models" lands on that role\'s row, editor open');
  const dl = await bootPage({ routes, hash: '#models&role=security' });
  for (let i = 0; i < 100 && !dl.$('content').querySelector('.roles-row[data-role="security"]'); i++) await sleep(30);
  await settle(20);
  const row = dl.$('content').querySelectorAll('.roles-row').find((r) => r.dataset.role === 'security');
  ok('#models&role=security opens the security role\'s editor and focuses its row', row?.getAttribute('aria-expanded') === 'true' && dl.eval('document.activeElement') === row,
    `${row?.getAttribute('aria-expanded')} ${dl.eval('document.activeElement')?.className}`);
  ok('…with no page errors', dl.errors.length === 0, dl.errors.join(' | '));
  dl.done();

  console.log('\nA: the Grade walk does not depend on the advisor\'s second opinion; Dispute with one reviewer');
  state.roles = rolesView({ advisor: { alt: '', altId: '', altMember: null }, reviewer: { use: ['opus'], ids: [ID.opus], members: [member('opus', 'xhigh')] } });
  const np = await bootPage({ routes, hash: '#packs/build' });
  for (let i = 0; i < 100 && !np.$('content').querySelector('.pk-page .flow'); i++) await sleep(30);
  await settle(10);
  const nwho = (pack, id) => {
    if (np.eval('PK.page') !== pack) np.navigate(`#packs/${pack}`);
    return np.text(np.$('content').querySelector(`[data-pack="${pack}"] .step[data-step="${id}"] .who`) || { textContent: '' });
  };
  ok('no advisor second opinion: the Grade still names the judge walk, and never the advisor', /the first on a vendor other than the builder.s with usage left/.test(nwho('build', 'grade'))
    && !/advisor/.test(nwho('build', 'grade')), nwho('build', 'grade'));
  ok('one reviewer: Dispute says "a different model than the reviewer"', /a different model than the reviewer/.test(nwho('review-gate', 'dispute')) && !/from the pool/.test(nwho('review-gate', 'dispute')), nwho('review-gate', 'dispute'));
  ok('…with no page errors', np.errors.length === 0, np.errors.join(' | '));
  np.done();
  state.roles = rolesView();

  // Models without the packs route answering (an older server, a failure): no Steps line, no error.
  const bare = await bootPage({ routes: routesFor({ 'GET /api/models/roles': () => rolesView(), 'GET /api/models': () => ({ pending: 0, checkedAt: Date.now(), catalogs: [], rows: [] }) }), hash: '#models' });
  await settle(30);
  ok('Models still renders when /api/packs fails, with no Steps line and no page error', !!bare.$('content').querySelector('.roles-row') && bare.errors.length === 0, bare.errors.join(' | '));
  bare.done();
} catch (e) {
  ok(`no test block threw (${e?.message || e})`, false, e?.stack || String(e));
} finally {
  done();
}
