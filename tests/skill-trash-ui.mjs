import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { bootPage, PUB, routesFor, settle } from './fixtures/shell-page.mjs';

const row = (id, source, extra = {}) => ({
  id, trashRevision: `${id}-revision`, name: id, displayName: id, source,
  files: [{ rel: 'SKILL.md', size: 12 }], totalBytes: 12, ...extra,
});
const alpha = row('a', 'global-claude');
const beta = row('b', 'global-codex');
const broken = row('c', 'global-codex', { broken: true, reason: 'missing target', files: [] });
const plan = {
  receipt: 'plan',
  moves: [{ name: 'a', display: '~/.claude/skills/a' }, { name: 'a', display: '~/work/.claude/skills/a' }],
  skipped: [{ name: 'b', display: '~/client/.codex/skills/b', reason: 'Read-only folder.' }],
};
let rows = [alpha, beta, broken];
let preview = () => plan;
let move = () => ({ results: [], historyWarnings: [] });
const page = await bootPage({ hash: '#skills', routes: routesFor({
  'GET /api/skills': () => ({ skills: rows, usage: { available: true } }),
  'POST /api/skills/trash/preview': (body) => preview(body),
  'POST /api/skills/trash': (body) => move(body),
}) });
const $ = page.$;
const find = (sel) => $('content').querySelector(sel);
const checks = () => Object.fromEntries($('content').querySelectorAll('.sk-check').map((cb) => [cb.parentElement.dataset.id, cb]));
const selected = () => Object.keys(checks()).filter((id) => checks()[id].checked).sort();
const posts = () => page.requests.filter((r) => r.path === '/api/skills/trash');
const wait = () => settle(15);
let passed = 0;
async function check(name, fn) {
  await fn();
  passed++;
  console.log(`  ok   ${name}`);
}
function hidden() {
  assert.ok($('sk-bar').hidden);
  for (const id of ['sk-clear', 'sk-download', 'sk-trash']) {
    assert.ok($(id).disabled);
    assert.match($(id).title, /select/i);
  }
}

try {
  await wait();
  await check('zero selection hides the bar through HTML and CSS, with disabled actions and an unavailable broken row', () => {
    hidden();
    assert.match(fs.readFileSync(path.join(PUB, 'styles.css'), 'utf8'), /\[hidden\]\s*\{\s*display:\s*none\s*!important/);
    assert.ok(checks().c.disabled);
    assert.match(page.text(find('.sk-broken')), /missing target/);
    assert.equal(page.text($('sk-trash')), 'Move to Trash…');
  });
  await check('page-wide, group, individual and Clear controls share a live selection', () => {
    $('sk-select-all').click();
    assert.deepEqual(selected(), ['a', 'b']);
    assert.ok(!$('sk-bar').hidden);
    const group = checks().b.closest('.sk-group');
    group.querySelectorAll('.sk-group-act')[1].click();
    assert.deepEqual(selected(), ['a']);
    checks().a.click();
    hidden();
    group.querySelectorAll('.sk-group-act')[0].click();
    assert.deepEqual(selected(), ['b']);
    $('sk-clear').click();
    hidden();
  });
  await check('the download still starts a navigation with only checked IDs', () => {
    checks().b.click();
    page.eval(`const oldAppend = document.body.appendChild.bind(document.body);
      document.body.appendChild = (node) => {
        if (node.localName === 'a') node.onclick = () => { globalThis.downloadHref = node.href; };
        return oldAppend(node);
      };`);
    $('sk-download').click();
    assert.equal(page.eval('downloadHref'), '/api/skills/export?ids=b');
    $('sk-clear').click();
  });
  await check('preview lists each copy and skip and Cancel does not submit or clear the selection', async () => {
    $('sk-select-all').click();
    $('sk-trash').click();
    await wait();
    const panel = $('sk-trash-preview');
    assert.ok(!panel.hidden);
    for (const item of [...plan.moves, ...plan.skipped]) assert.ok(page.text(panel).includes(item.display));
    assert.match(page.text(panel), /Read-only folder/);
    assert.deepEqual(page.requests.find((r) => r.path === '/api/skills/trash/preview').body, {
      skills: [{ id: 'a', revision: 'a-revision' }, { id: 'b', revision: 'b-revision' }],
    });
    panel.querySelector('.sk-trash-actions button').click();
    assert.ok(panel.hidden);
    assert.deepEqual(selected(), ['a', 'b']);
    assert.equal(posts().length, 0);
  });
  await check('late previews are discarded after changing selection or leaving Skills', async () => {
    let resolve;
    preview = () => new Promise((done) => { resolve = done; });
    $('sk-trash').click();
    checks().b.click();
    resolve(plan);
    await wait();
    assert.ok($('sk-trash-preview').hidden);
    assert.deepEqual(selected(), ['a']);
    $('sk-trash').click();
    page.navigate('#tools/agents');
    resolve(plan);
    await wait();
    assert.equal($('sk-trash-preview'), null);
    assert.equal(posts().length, 0);
    page.navigate('#tools/skills');
    await wait();
    assert.ok($('sk-trash-preview').hidden);
  });
  await check('a plan of only unsupported copies explains the skip and offers no confirmation', async () => {
    preview = () => ({ ...plan, moves: [] });
    $('sk-trash').click();
    await wait();
    assert.match(page.text($('sk-trash-preview')), /No skill folders can be moved/);
    assert.equal(find('.sk-trash-confirm'), null);
    find('.sk-trash-actions button').click();
    assert.equal(posts().length, 0);
  });
  await check('a refresh clears selected rows that disappeared or changed revision', async () => {
    $('sk-select-all').click();
    rows = [{ ...beta, trashRevision: 'different' }, broken];
    await page.eval("reloadSkills()");
    assert.deepEqual(selected(), []);
    hidden();
    rows = [alpha, beta, broken];
    await page.eval("reloadSkills()");
    hidden();
  });
  await check('confirmation sends only the previewed rows once, refreshes, and reports partial outcomes', async () => {
    const lastCopy = { name: 'b', display: '~/.codex/skills/b' };
    preview = () => ({ ...plan, moves: [...plan.moves, lastCopy] });
    let resolve;
    move = () => new Promise((done) => { resolve = done; });
    $('sk-select-all').click();
    $('sk-trash').click();
    await wait();
    const confirmButton = find('.sk-trash-confirm');
    confirmButton.click();
    confirmButton.click();
    assert.equal(posts().length, 1);
    assert.deepEqual(posts()[0].body, {
      skills: [{ id: 'a', revision: 'a-revision' }, { id: 'b', revision: 'b-revision' }], receipt: 'plan',
    });
    assert.ok($('sk-trash').disabled);
    rows = [beta, broken];
    resolve({ results: [
      { display: plan.moves[0].display, status: 'trashed' },
      { display: plan.moves[1].display, status: 'failed', error: 'fixture failure' },
      { display: lastCopy.display, status: 'not-attempted' },
    ], historyWarnings: [{ display: plan.moves[0].display, error: 'git lock' }] });
    await wait();
    hidden();
    assert.deepEqual(Object.keys(checks()), ['b', 'c']);
    assert.match(page.text($('notice-slot')), /Moved 1 skill folder to Trash.*fixture failure.*not attempted.*git lock/);
  });
  assert.deepEqual(page.errors, []);
  console.log(`\n${passed} passed, 0 failed`);
} finally {
  page.done();
}
