/**
 * Saved versions in the Models panel, in the fake DOM against stubbed routes: the save form under a family's id row
 * and what it sends, how a saved version's row reads, its label wherever a role shows it, and switching a role's
 * model to a version in place and back (builder settings included), with the payload each Save sends. No server, no HOME.
 */
import { bootPage, routesFor, settle } from './fixtures/shell-page.mjs';

let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ok   ${name}`); }
  else { fail++; console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`); }
};
const J = JSON.stringify;
console.log('\nmodels versions ui');

const OPUS_VERSIONS = [
  { id: 'opus-id-6', displayName: 'Opus Six', savedAs: null },
  { id: 'opus-id-5', displayName: 'Opus Five', savedAs: null },
  { id: 'opus-id-4', displayName: null, savedAs: null },
];
const base = (family, extra = {}) => ({
  family, id: `${family}-id-5`, vendor: family === 'astra' ? 'codex' : 'claude', track: true, source: 'default', defaultId: `${family}-id-5`,
  displayName: `${family[0].toUpperCase()}${family.slice(1)} Five`, versionOf: null, alerts: [], ...extra,
});
// mythos: a synced family repointed at opus's id. Its list still offers it, so it is no saved version.
const models = ({ saved = false, mythos = false } = {}) => ({
  pending: 0, checkedAt: Date.now(), catalogs: [{ vendor: 'claude', label: 'Claude', ok: true, count: 3, fetchedAt: Date.now() }], claudeVersion: null,
  rows: [
    base('opus', { versions: saved ? OPUS_VERSIONS.map((v) => (v.id === 'opus-id-6' ? { ...v, savedAs: 'opuspinned' } : v)) : OPUS_VERSIONS, suggestedName: saved ? 'opuspinnedb' : 'opuspinned' }),
    base('astra', { versions: [{ id: 'astra-id-5', displayName: 'Astra Five', savedAs: null }], suggestedName: 'astrapinned' }),
    base('fable-prev', { id: 'fable-id-4', track: false, versionOf: 'fable', displayName: 'Fable Four' }),
    ...(saved ? [base('opuspinned', {
      id: 'opus-id-6', track: false, source: 'synced', defaultId: null, versionOf: 'opus', savedVersion: true, displayName: 'Opus Six', efforts: ['medium', 'high'], offered: false, heldBy: [],
    })] : []),
    ...(mythos ? [base('mythos', { id: 'opus-id-5', track: false, source: 'synced', defaultId: null, versionOf: 'opus', savedVersion: false, displayName: 'Opus Five', offered: true, heldBy: [] })] : []),
  ],
});
const prov = (fields) => Object.fromEntries(fields.map((f) => [f, 'default']));
const view = ({ saved = false, use = [{ family: 'opus', own: 'xhigh' }, { family: 'astra', own: '' }], effort = 'high', alt = null, flavor = [] } = {}) => ({
  roles: [
    { name: 'reviewer', use: use.map((m) => m.family), ids: use.map((m) => (m.family === 'opuspinned' ? 'opus-id-6' : `${m.family}-id-5`)), effort, resolvedEffort: 'xhigh',
      members: use.map((m) => ({ family: m.family, own: m.own, effort: m.own || effort, source: m.own ? 'member' : 'role' })),
      alt: alt ? alt.family : '', altId: '', altMember: alt ? { family: alt.family, own: alt.own, effort: alt.own || effort } : null,
      note: 'reads diffs', custom: true, provenance: prov(['use', 'effort', 'note']), defaults: null, warnings: [] },
  ],
  flavor,
  families: ['opus', 'astra', 'fable-prev', ...(saved ? ['opuspinned'] : [])],
  efforts: ['low', 'medium', 'high', 'xhigh', 'max'],
  limits: { brief: 600, item: 160, items: 12, note: 160, use: 8 },
  base: 'sha256:base-1', userText: '{}\n', error: null, userFile: '~/.agent-config-studio/roles.json',
  describe: { harness: 'claude', label: 'Claude', installed: true, model: 'm', modelLabel: 'M', ready: true, why: null, running: false, limits: { description: 4000 } },
});

const pages = [];
async function boot({ m = models(), v = view(), over = {} } = {}) {
  const state = { m, v };
  const routes = routesFor({
    'GET /api/models': () => state.m,
    'GET /api/models/roles': () => state.v,
    'GET /api/model-guide': () => ({ targets: [], rolesError: null }),
    'GET /api/models/where': () => ({ hits: [], roles: [] }),
    'POST /api/models/roles/set': () => ({ saved: true, base: 'sha256:base-2', warnings: [] }),
    ...over,
  });
  const p = await bootPage({ routes, hash: '#models' });
  await settle(20);
  p.state = state;
  pages.push(p);
  return p;
}
const content = (p) => p.$('content');
const txt = (b) => b.textContent.replace(/\s+/g, ' ').trim();
const button = (root, text) => root?.querySelectorAll('button').find((b) => txt(b) === text);
const posts = (p, path) => p.requests.filter((r) => r.method === 'POST' && r.path === path);
const idRow = (p, family) => content(p).querySelectorAll('.models-row').find((r) => r.dataset.family === family);
const detailOf = (p, family) => content(p).querySelectorAll('tr.models-detail').find((d) => d.dataset.family === family);
const openRow = async (p, family) => { idRow(p, family).click(); await settle(10); return detailOf(p, family); };
const change = async (sel, value) => { sel.value = value; sel.dispatchEvent({ type: 'change', bubbles: false }); await settle(5); };

console.log('\nthe save form');
{
  let asked = 0;
  const p = await boot({ over: {
    'POST /api/models/version': (b) => {
      if (!b.confirm) { asked++; return { saved: false, needsConfirm: true, warnings: ['opus-id-6 needs Claude Code ≥ 9.0.0.'], family: b.name, id: b.id }; }
      return { saved: true, family: 'opus', name: b.name, id: b.id, sidecars: [] };
    },
  } });
  const detail = await openRow(p, 'opus');
  const form = detail?.querySelector('.models-version');
  ok('an open family row has the version form under its id row', !!form && !!detail.querySelector('.models-edit .models-input'));
  const sel = form.querySelector('.models-version-id');
  const opts = sel.querySelectorAll('option').map(txt);
  ok('versions are listed by name and id, the current and default marked', J(opts) === J(['Opus Six — opus-id-6', 'Opus Five — opus-id-5 (current, default)', 'opus-id-4 — opus-id-4']), J(opts));
  ok('it defaults to a version that is neither current nor saved', sel.value === 'opus-id-6', sel.value);
  ok('the name is prefilled with the suggested free name', form.querySelector('.models-version-name').value === 'opuspinned');
  ok('one sentence says the family keeps its id and the version is picked in Roles', /opus keeps its own id; the saved version is picked in Roles\./.test(txt(detail)));
  const name = form.querySelector('.models-version-name');
  name.value = 'opusnext';
  name.dispatchEvent({ type: 'input', bubbles: false });
  await change(sel, 'opus-id-4');
  // A repaint (another row opening) must not drop the drafts.
  idRow(p, 'astra').click();
  await settle(10);
  const again = detailOf(p, 'opus').querySelector('.models-version');
  ok('drafts survive a repaint', again.querySelector('.models-version-id').value === 'opus-id-4' && again.querySelector('.models-version-name').value === 'opusnext',
    J([again.querySelector('.models-version-id').value, again.querySelector('.models-version-name').value]));
  let confirmText = '';
  p.confirm = (t) => { confirmText = t; return true; };
  button(again, 'Save as separate version').click();
  await settle(20);
  const sent = posts(p, '/api/models/version');
  ok('Save sends family, id and name; the confirm round-trip resends with confirm', asked === 1 && sent.length === 2
    && J(sent[0].body) === J({ family: 'opus', id: 'opus-id-4', name: 'opusnext' }) && sent[1].body.confirm === true && /needs Claude Code/.test(confirmText), J(sent.map((r) => r.body)));
  ok('...and says where to pick it', /opusnext saved as opus-id-4\. Pick it in Roles; opus stays on opus-id-5\./.test(p.text(p.$('notice-slot'))), p.text(p.$('notice-slot')));
}
{
  const p = await boot({ m: models({ saved: true }), v: view({ saved: true }) });
  const detail = await openRow(p, 'opus');
  const sel = detail.querySelector('.models-version-id');
  const saved = sel.querySelectorAll('option').find((o) => o.value === 'opus-id-6');
  ok('a version already saved is marked and cannot be chosen again', /saved as opuspinned/.test(txt(saved)) && saved.disabled === true, txt(saved));
  ok('...so the form defaults to the next free one', sel.value === 'opus-id-4', sel.value);

  console.log('\nhow a saved version reads under Model ids');
  const row = idRow(p, 'opuspinned');
  ok('its Set by says it is a saved version of opus', txt(row.querySelector('.models-source')) === 'saved version of opus');
  ok('the shipped fable-prev keeps "default"', txt(idRow(p, 'fable-prev').querySelector('.models-source')) === 'default');
  const vd = await openRow(p, 'opuspinned');
  ok('it has no save form and no Pin or Unpin', !vd.querySelector('.models-version') && !button(vd, 'Pin') && !button(vd, 'Unpin'));
  ok('...and no typed id or Save; one line says where to save another version', !vd.querySelector('.models-input') && !button(vd, 'Save')
    && /For another version, save it from opus's row\./.test(txt(vd)), txt(vd));
  const remove = button(vd, 'Remove');
  ok('Remove is offered, and its title says what it does to a saved version', !!remove && /saved version of opus/.test(remove.title) && !/no longer offers/.test(remove.title), remove?.title);
  const fp = await openRow(p, 'fable-prev');
  ok('a shipped version has no save form either', !fp.querySelector('.models-version'));
}

console.log('\nroles: labels and switching a model to a version in place');
{
  const p = await boot({ m: models({ saved: true }), v: view({ saved: true }) });
  const row = () => content(p).querySelectorAll('.roles-row').find((r) => r.dataset.role === 'reviewer');
  button(row(), 'Edit').click();
  await settle(10);
  const ed = () => content(p).querySelector('.roles-detail');
  const picks = ed().querySelectorAll('.roles-pick').map(txt);
  ok('the picks label the saved version with the version it runs', picks.some((t) => /Opuspinned \(Opus Six\)$/.test(t)), J(picks));
  const member = (f) => ed().querySelectorAll('.roles-member').find((x) => x.dataset.family === f);
  const vsel = () => member('opus')?.querySelector('.roles-member-version') || member('opuspinned')?.querySelector('.roles-member-version');
  ok('opus has a version select: follow opus, or the saved version', J(vsel()?.querySelectorAll('option').map(txt)) === J(['follow opus (Opus Five)', 'opuspinned (Opus Six)']), J(vsel()?.querySelectorAll('option').map(txt)));
  ok('a model with no other entry has none', !member('astra').querySelector('.roles-member-version'));
  ok('no "where to save" note once a version is saved', !ed().querySelector('.roles-version-hint'));
  await change(vsel(), 'opuspinned');
  const order = () => ed().querySelectorAll('.roles-pick.on').sort((x, y) => Number(x.dataset.order) - Number(y.dataset.order)).map((x) => x.dataset.family).join();
  ok('switching keeps the position: the saved version is now first', order() === 'opuspinned,astra', order());
  ok('...and carries its own effort across', member('opuspinned')?.querySelector('.roles-member-effort').value === 'xhigh', member('opuspinned')?.querySelector('.roles-member-effort').value);
  ok('...kept and marked where the version\'s list lacks it, never cleared', member('opuspinned').querySelector('.roles-member-effort').querySelectorAll('option').some((o) => o.value === 'xhigh' && /xhigh \(not offered for Opuspinned/.test(txt(o))),
    J(member('opuspinned').querySelector('.roles-member-effort').querySelectorAll('option').map(txt)));
  // What the server would answer after this save, so the reload shows it.
  p.state.v = view({ saved: true, use: [{ family: 'opuspinned', own: 'xhigh' }, { family: 'astra', own: '' }] });
  button(ed(), 'Save').click();
  await settle(20);
  let sent = posts(p, '/api/models/roles/set').at(-1)?.body;
  ok('Save sends the version in place with its effort', J(sent?.fields?.use) === J([{ family: 'opuspinned', effort: 'xhigh' }, 'astra']), J(sent));

  const chips = content(p).querySelectorAll('.roles-row .job-chip');
  const chip = chips.find((c) => c.dataset.family === 'opuspinned');
  ok('the lineup chip carries the real version; its title keeps the id', !!chip && /^Opuspinned \(Opus Six\)/.test(txt(chip)) && /^opus-id-6/.test(chip.title), J(chips.map(txt)));
  if (!content(p).querySelector('.roles-detail')) { button(row(), 'Edit').click(); await settle(10); }
  ok('the version select now shows the saved version chosen', vsel()?.value === 'opuspinned', vsel()?.value);
  await change(vsel(), 'opus');
  button(ed(), 'Save').click();
  await settle(20);
  sent = posts(p, '/api/models/roles/set').at(-1)?.body;
  ok('switching back sends opus in the same place with the same effort', J(sent?.fields?.use) === J([{ family: 'opus', effort: 'xhigh' }, 'astra']), J(sent));
}
{
  const p = await boot({ m: models({ saved: true }), v: view({ saved: true, use: [{ family: 'opus', own: '' }, { family: 'opuspinned', own: 'max' }] }) });
  button(content(p).querySelectorAll('.roles-row').find((r) => r.dataset.role === 'reviewer'), 'Edit').click();
  await settle(10);
  const ed = content(p).querySelector('.roles-detail');
  const sel = ed.querySelectorAll('.roles-member').find((x) => x.dataset.family === 'opus').querySelector('.roles-member-version');
  ok('an entry already in the lineup cannot be chosen twice', sel.querySelectorAll('option').find((o) => o.value === 'opuspinned').disabled === true);
}
console.log('\nroles: the builder settings follow a model swapped in place');
{
  const builder = (use, pick) => {
    const v = view({ saved: true, use });
    v.roles = [{ ...v.roles[0], name: 'builder', custom: false, defaults: null, pick }];
    return v;
  };
  const v = builder([{ family: 'opus', own: 'medium' }, { family: 'astra', own: '' }], { mode: 'ordered', design: 'opus', exclude: ['opus', 'fable-prev'] });
  const p = await boot({ m: models({ saved: true }), v });
  const open = async () => {
    if (!content(p).querySelector('.roles-detail')) {
      button(content(p).querySelectorAll('.roles-row').find((r) => r.dataset.role === 'builder'), 'Edit').click();
      await settle(10);
    }
    return content(p).querySelector('.roles-detail');
  };
  let ed = await open();
  const vsel = () => ed.querySelectorAll('.roles-member .roles-member-version')[0];
  const design = () => ed.querySelector('.roles-builder-design');
  const skipped = () => ed.querySelectorAll('.roles-builder-exclude input').filter((c) => c.checked).map((c) => c.value).sort().join();
  ok('(builder starts with opus as design preference and skipped)', design().value === 'opus' && skipped() === 'fable-prev,opus', J([design().value, skipped()]));
  await change(vsel(), 'opuspinned');
  ok('after the swap the design preference names the version, inside the lineup', design().value === 'opuspinned'
    && !/outside builder lineup/.test(txt(design().querySelectorAll('option').find((o) => o.value === 'opuspinned'))), J([design().value, design().querySelectorAll('option').map(txt)]));
  ok('...and the skip moves to it, once', skipped() === 'fable-prev,opuspinned', skipped());
  p.state.v = builder([{ family: 'opuspinned', own: 'medium' }, { family: 'astra', own: '' }], { mode: 'ordered', design: 'opuspinned', exclude: ['opuspinned', 'fable-prev'] });
  button(ed, 'Save').click();
  await settle(20);
  let sent = posts(p, '/api/models/roles/set').at(-1)?.body;
  ok('Save sends the version in place with the design preference and skip on it', J(sent?.fields?.use) === J([{ family: 'opuspinned', effort: 'medium' }, 'astra'])
    && sent.fields.pick.design === 'opuspinned' && J(sent.fields.pick.exclude) === J(['opuspinned', 'fable-prev']), J(sent));
  ed = await open();
  await change(vsel(), 'opus');
  button(ed, 'Save').click();
  await settle(20);
  sent = posts(p, '/api/models/roles/set').at(-1)?.body;
  ok('swapping back restores both', J(sent?.fields?.use) === J([{ family: 'opus', effort: 'medium' }, 'astra'])
    && sent.fields.pick.design === 'opus' && J(sent.fields.pick.exclude) === J(['opus', 'fable-prev']), J(sent));
}
const builderEditor = async (pick, use = [{ family: 'opus', own: '' }, { family: 'astra', own: '' }]) => {
  const v = view({ saved: true, use });
  v.roles = [{ ...v.roles[0], name: 'builder', custom: false, defaults: null, pick }];
  const p = await boot({ m: models({ saved: true }), v });
  button(content(p).querySelectorAll('.roles-row').find((r) => r.dataset.role === 'builder'), 'Edit').click();
  await settle(10);
  const ed = content(p).querySelector('.roles-detail');
  const swap = (to) => change(ed.querySelectorAll('.roles-member .roles-member-version')[0], to);
  const save = async () => { button(ed, 'Save').click(); await settle(20); return posts(p, '/api/models/roles/set').at(-1)?.body?.fields?.pick; };
  return { swap, save };
};
{
  // The version already carries the settings, outside the lineup: the member taking opus's place takes opus's (none).
  const b = await builderEditor({ mode: 'ordered', design: 'opuspinned', exclude: ['opuspinned'] });
  await b.swap('opuspinned');
  let pick = await b.save();
  ok('a swap trades the names: opuspinned takes opus\'s settings (none), and opus keeps the ones the version had', pick?.design === 'opus' && J(pick.exclude) === J(['opus']), J(pick));
  await b.swap('opus');
  pick = await b.save();
  ok('...and swapping back leaves the builder settings as they were', pick?.design === 'opuspinned' && J(pick.exclude) === J(['opuspinned']), J(pick));
}
{
  const b = await builderEditor({ mode: 'ordered', exclude: ['opus', 'opuspinned'] });
  await b.swap('opuspinned');
  let pick = await b.save();
  ok('both skipped: still both, once each', J([...pick.exclude].sort()) === J(['opus', 'opuspinned']) && pick.exclude.length === 2, J(pick));
  await b.swap('opus');
  pick = await b.save();
  ok('...and back to the same list', J(pick.exclude) === J(['opus', 'opuspinned']), J(pick));
}
{
  // The pick buttons keep their behavior: taking opus out leaves its saved design preference and skip as they were.
  const v = view({ saved: true, use: [{ family: 'opus', own: '' }, { family: 'astra', own: '' }] });
  v.roles = [{ ...v.roles[0], name: 'builder', custom: false, defaults: null, pick: { mode: 'ordered', design: 'opus', exclude: ['opus'] } }];
  const p = await boot({ m: models({ saved: true }), v });
  button(content(p).querySelectorAll('.roles-row').find((r) => r.dataset.role === 'builder'), 'Edit').click();
  await settle(10);
  const ed = content(p).querySelector('.roles-detail');
  ed.querySelectorAll('.roles-pick').find((b) => b.dataset.family === 'opus').click();
  await settle(5);
  ed.querySelectorAll('.roles-pick').find((b) => b.dataset.family === 'opuspinned').click();
  await settle(5);
  button(ed, 'Save').click();
  await settle(20);
  const sent = posts(p, '/api/models/roles/set').at(-1)?.body;
  ok('remove and add by the pick buttons leave the builder settings on opus', J(sent?.fields?.use) === J(['astra', 'opuspinned'])
    && sent.fields.pick.design === 'opus' && J(sent.fields.pick.exclude) === J(['opus']), J(sent));
}
{
  const p = await boot();
  button(content(p).querySelectorAll('.roles-row').find((r) => r.dataset.role === 'reviewer'), 'Edit').click();
  await settle(10);
  const hint = content(p).querySelector('.roles-detail .roles-version-hint');
  ok('with no version saved, a note says where to save one', !!hint && /save it under Model ids with Save as separate version/.test(txt(hint)), hint && txt(hint));
}

console.log('\nf1, f2, f7: effort round trips');
{
  // f1: xhigh, which the version's list lacks, survives the swap and the swap back.
  const p = await boot({ m: models({ saved: true }), v: view({ saved: true }) });
  button(content(p).querySelectorAll('.roles-row').find((r) => r.dataset.role === 'reviewer'), 'Edit').click();
  await settle(10);
  const ed = content(p).querySelector('.roles-detail');
  const vsel = () => ed.querySelectorAll('.roles-member .roles-member-version')[0];
  await change(vsel(), 'opuspinned');
  await change(vsel(), 'opus');
  button(ed, 'Save').click();
  await settle(20);
  const sent = posts(p, '/api/models/roles/set').at(-1)?.body;
  ok('f1: an effort the version does not offer survives the round trip', J(sent?.fields?.use) === J([{ family: 'opus', effort: 'xhigh' }, 'astra']), J(sent));
}
{
  // f2: no effort of its own and none on the role: opus runs at its default (high); the version has none.
  const flavor = [{ family: 'opus', flavor: { effort: 'high' }, provenance: {}, defaults: null }];
  const p = await boot({ m: models({ saved: true }), v: view({ saved: true, effort: '', flavor, use: [{ family: 'opus', own: '' }, { family: 'astra', own: '' }] }) });
  button(content(p).querySelectorAll('.roles-row').find((r) => r.dataset.role === 'reviewer'), 'Edit').click();
  await settle(10);
  const ed = content(p).querySelector('.roles-detail');
  const vsel = () => ed.querySelectorAll('.roles-member .roles-member-version')[0];
  await change(vsel(), 'opuspinned');
  button(ed, 'Save').click();
  await settle(20);
  let sent = posts(p, '/api/models/roles/set').at(-1)?.body;
  ok('f2: the version gets the effort opus ran at, set on the member', J(sent?.fields?.use) === J([{ family: 'opuspinned', effort: 'high' }, 'astra']) && sent.fields.effort === '', J(sent));
}
{
  // f2 round trip in one draft: back on opus, no effort of its own again.
  const flavor = [{ family: 'opus', flavor: { effort: 'high' }, provenance: {}, defaults: null }];
  const p = await boot({ m: models({ saved: true }), v: view({ saved: true, effort: '', flavor, use: [{ family: 'opus', own: '' }, { family: 'astra', own: '' }] }) });
  button(content(p).querySelectorAll('.roles-row').find((r) => r.dataset.role === 'reviewer'), 'Edit').click();
  await settle(10);
  const ed = content(p).querySelector('.roles-detail');
  const vsel = () => ed.querySelectorAll('.roles-member .roles-member-version')[0];
  await change(vsel(), 'opuspinned');
  await change(vsel(), 'opus');
  button(ed, 'Save').click();
  await settle(20);
  const sent = posts(p, '/api/models/roles/set').at(-1)?.body;
  ok('f2: swapping back leaves opus on its default, with no effort of its own', J(sent?.fields?.use) === J(['opus', 'astra']), J(sent));
}
{
  // f2: with a role effort both resolve to, nothing is set on the member.
  const p = await boot({ m: models({ saved: true }), v: view({ saved: true, effort: 'medium', use: [{ family: 'opus', own: '' }, { family: 'astra', own: '' }] }) });
  button(content(p).querySelectorAll('.roles-row').find((r) => r.dataset.role === 'reviewer'), 'Edit').click();
  await settle(10);
  const ed = content(p).querySelector('.roles-detail');
  await change(ed.querySelectorAll('.roles-member .roles-member-version')[0], 'opuspinned');
  button(ed, 'Save').click();
  await settle(20);
  const sent = posts(p, '/api/models/roles/set').at(-1)?.body;
  ok('f2: a role effort covers both, so the member stays without one', J(sent?.fields?.use) === J(['opuspinned', 'astra']), J(sent));
}
{
  // f7: the second opinion moves between opus and its version with its effort, and back.
  const p = await boot({ m: models({ saved: true }), v: view({ saved: true, use: [{ family: 'astra', own: '' }], alt: { family: 'opus', own: 'xhigh' } }) });
  button(content(p).querySelectorAll('.roles-row').find((r) => r.dataset.role === 'reviewer'), 'Edit').click();
  await settle(10);
  const ed = content(p).querySelector('.roles-detail');
  const altSel = () => ed.querySelector('.roles-alt-input');
  const altEffort = () => ed.querySelector('.roles-alt-own .roles-member-effort');
  await change(altSel(), 'opuspinned');
  ok('f7: the second opinion\'s effort comes along to the version, kept though its list lacks it', altEffort()?.value === 'xhigh', altEffort()?.value);
  p.state.v = view({ saved: true, use: [{ family: 'astra', own: '' }], alt: { family: 'opuspinned', own: 'xhigh' } });
  button(ed, 'Save').click();
  await settle(20);
  let sent = posts(p, '/api/models/roles/set').at(-1)?.body;
  ok('f7: Save sends the version as second opinion at xhigh', J(sent?.fields?.alt) === J({ family: 'opuspinned', effort: 'xhigh' }), J(sent));
  const ed2 = content(p).querySelector('.roles-detail');
  await change(ed2.querySelector('.roles-alt-input'), 'opus');
  button(ed2, 'Save').click();
  await settle(20);
  sent = posts(p, '/api/models/roles/set').at(-1)?.body;
  ok('f7: and back to opus at xhigh', J(sent?.fields?.alt) === J({ family: 'opus', effort: 'xhigh' }), J(sent));
  p.state.v = view({ saved: true, use: [{ family: 'astra', own: '' }], alt: { family: 'opus', own: 'xhigh' } });
  const ed3 = content(p).querySelector('.roles-detail');
  await change(ed3.querySelector('.roles-alt-input'), 'astra');
  button(ed3, 'Save').click();
  await settle(20);
  sent = posts(p, '/api/models/roles/set').at(-1)?.body;
  ok('f7: a different family keeps today\'s behavior (no effort carried)', sent?.fields?.alt === 'astra', J(sent));
}

console.log('\nf4: a synced family repointed at opus\'s id is not a saved version');
{
  const v = view({ saved: true });
  v.families.push('mythos');
  const p = await boot({ m: models({ saved: true, mythos: true }), v });
  ok('its Set by still says synced from its list', /^synced from/.test(txt(idRow(p, 'mythos').querySelector('.models-source'))), txt(idRow(p, 'mythos').querySelector('.models-source')));
  const d = await openRow(p, 'mythos');
  ok('it keeps the id input, Save and Unpin', !!d.querySelector('.models-input') && !!button(d, 'Save') && !!button(d, 'Unpin') && !d.querySelector('.models-version-hint'));
  button(content(p).querySelectorAll('.roles-row').find((r) => r.dataset.role === 'reviewer'), 'Edit').click();
  await settle(10);
  const opts = content(p).querySelector('.roles-detail .roles-member-version')?.querySelectorAll('option').map((o) => o.value);
  ok('it is not offered as a version of opus, and its label is plain', J(opts) === J(['opus', 'opuspinned'])
    && content(p).querySelectorAll('.roles-detail .roles-pick').some((b) => txt(b) === 'Mythos'), J(opts));
}

for (const p of pages) {
  if (p.errors.length) { fail++; console.log(`  FAIL page errors — ${p.errors.join('; ')}`); }
  p.done();
}
console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail === 0 ? 0 : 1);
