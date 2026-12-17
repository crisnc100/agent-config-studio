import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tempDir } from './fixtures/cleanup.mjs';

const home = fs.realpathSync(tempDir('acs-skill-trash-'));
process.env.HOME = home;
process.env.ACS_SUITE = 'offline';
delete process.env.CODEX_HOME;

const H = (...parts) => path.join(home, ...parts);
const put = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};
const skill = (dir, name) => {
  put(path.join(dir, 'SKILL.md'), `---\nname: ${name}\n---\n\nFixture\n`);
  return dir;
};
const work = H('work');
const read = H('client');
const rootTarget = H('redirected', 'work');
const configuredLink = H('linked-work');
const roots = [
  { id: 'work', path: work, label: 'Work', access: 'edit' },
  { id: 'client', path: read, label: 'Client', access: 'read' },
  { id: 'linked', path: configuredLink, label: 'Linked', access: 'edit' },
];
put(H('.agent-config-studio', 'roots.json'), JSON.stringify({ version: 1, roots }));
const c = (...parts) => H('.claude', 'skills', ...parts);
const direct = skill(c('synced', 'one', 'same'), 'Selected');
const identical = skill(H('work', 'app', '.claude', 'skills', 'copy'), 'Selected');
const readOnly = skill(H('client', 'app', '.claude', 'skills', 'copy'), 'Selected');
const linkedTarget = skill(c('linked-source', 'same'), 'Selected');
const sameName = skill(c('same'), 'Distinct bundle');
const broken = c('broken');
fs.symlinkSync(c('missing'), broken);
const directAlias = H('.agents', 'skills', 'selected-link');
fs.mkdirSync(path.dirname(directAlias), { recursive: true });
fs.symlinkSync(linkedTarget, directAlias);
const linkedSubtree = H('.agents', 'skills', 'selected-tree');
const linkedSubtreeCopy = path.join(linkedSubtree, 'same');
fs.symlinkSync(path.dirname(linkedTarget), linkedSubtree);
const readTarget = skill(c('read-target'), 'Selected');
const readAlias = H('client', 'app', '.claude', 'skills', 'read-link');
fs.symlinkSync(readTarget, readAlias);
const linkedRootTarget = skill(c('shared', 'copy'), 'Linked root target');
fs.mkdirSync(H('work', 'app', '.codex'));
const linkedRoot = H('work', 'app', '.codex', 'skills');
fs.symlinkSync(path.dirname(linkedRootTarget), linkedRoot);
const configuredTarget = skill(path.join(rootTarget, 'app', '.claude', 'skills', 'copy'), 'Configured root link only');
fs.symlinkSync(rootTarget, configuredLink);
const parent = skill(c('parent'), 'Parent');
const child = skill(path.join(parent, 'child'), 'Child');
fs.mkdirSync(H('.codex'));
fs.symlinkSync(parent, H('.codex', 'skills'));
const linkedParent = skill(H('work', 'app', 'linked-parent'), 'Linked parent');
const directChild = skill(path.join(linkedParent, '.claude', 'skills', 'inner'), 'Direct child');
const linkedParentAlias = H('.agents', 'skills', 'parent-link');
fs.symlinkSync(linkedParent, linkedParentAlias);
const protectedDir = skill(c('protected'), 'Protected fixture');
put(path.join(protectedDir, 'auth.json'), 'credential fixture');
const linkedContents = skill(c('linked-contents'), 'Linked contents');
fs.symlinkSync(path.join(sameName, 'SKILL.md'), path.join(linkedContents, 'reference.md'));

const mutate = await import('../lib/mutate.js');
const history = await import('../lib/history.js');
await history.ensureRepo();
const { createApp } = await import('../server.js');
const { server } = createApp();
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = `http://localhost:${server.address().port}`;
const api = async (url, body, headers) => {
  const res = await fetch(base + url, body === undefined ? undefined : {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => null) };
};
const listed = async () => (await api('/api/skills')).body.skills;
const select = (rows, ...names) => names.map((name) => {
  const row = rows.find((r) => r.displayName === name);
  assert.ok(row, name);
  return { id: row.id, revision: row.trashRevision };
});
const preview = (skills, headers) => api('/api/skills/trash/preview', { skills }, headers);
const move = (skills, receipt, headers) => api('/api/skills/trash', { skills, receipt }, headers);
const label = (p) => `~${p.slice(home.length)}`;
const markdown = (dir) => path.join(dir, 'SKILL.md');
let passed = 0;
async function check(name, fn) {
  await fn();
  passed++;
  console.log(`  ok   ${name}`);
}

try {
  const rows = await listed();
  const selected = select(rows, 'Selected');
  await check('the list exposes an opaque revision for available rows without any filesystem paths', () => {
    assert.match(selected[0].revision, /^[a-f0-9]{64}$/);
    assert.ok(!JSON.stringify(rows).includes(home));
    assert.equal(rows.find((row) => row.name === 'broken').trashRevision, undefined);
  });
  await check('the endpoints require Skill identities, confirmation, and same origin', async () => {
    assert.equal((await preview([{ id: direct, revision: selected[0].revision }])).status, 400);
    assert.equal((await move(selected)).status, 400);
    assert.equal((await preview(selected, { 'sec-fetch-site': 'cross-site' })).status, 403);
    assert.equal((await move(selected, '0'.repeat(64), { origin: 'https://other.example' })).status, 403);
    assert.equal((await move(selected, '0'.repeat(64))).status, 409);
  });
  await check('preview moves independent copies and explains skips for read-only and linked locations and their direct spellings', async () => {
    const { status, body } = await preview(selected);
    assert.equal(status, 200);
    assert.deepEqual(body.moves.map((copy) => copy.display).sort(), [direct, identical].map(label).sort());
    const skipped = new Map(body.skipped.map((copy) => [copy.display, copy.reason]));
    assert.equal(body.skipped.length, 6);
    assert.equal(skipped.size, body.skipped.length);
    assert.match(skipped.get(label(readOnly)), /read-only/i);
    assert.match(skipped.get(label(readAlias)), /read-only/i);
    assert.match(skipped.get(label(readTarget)), /also reached.*read-link.*read-only/i);
    assert.match(skipped.get(label(directAlias)), /linked/);
    assert.match(skipped.get(label(linkedSubtreeCopy)), /linked/);
    assert.match(skipped.get(label(linkedTarget)), /also reached.*linked/i);
    assert.deepEqual(await preview(selected), { status, body });
    assert.equal((await mutate.listTrash()).length, 0);
    for (const dir of [direct, identical, readOnly, readAlias, readTarget, sameName, linkedTarget, directAlias, linkedSubtreeCopy]) {
      assert.ok(fs.existsSync(markdown(dir)), dir);
    }
  });
  await check('linked roots, protected content, internal links, and a parent containing another discovered skill are skipped', async () => {
    const selection = select(rows, 'Parent', 'Child', 'Linked root target', 'Configured root link only', 'Protected fixture', 'Linked contents');
    const { status, body } = await preview(selection);
    assert.equal(status, 200);
    assert.deepEqual(body.moves, []);
    const byName = new Map(body.skipped.map((copy) => [copy.name, copy]));
    assert.match(byName.get('Parent').reason, /contains another skill/i);
    assert.match(byName.get('Child').reason, /linked/);
    const rootSkips = new Map(body.skipped.filter((copy) => copy.name === 'Linked root target').map((copy) => [copy.display, copy.reason]));
    assert.match(rootSkips.get(label(path.join(linkedRoot, 'copy'))), /linked/);
    assert.match(rootSkips.get(label(linkedRootTarget)), /also reached.*\/app\/\.codex\/skills\/copy.*linked/i);
    assert.match(byName.get('Configured root link only').display, /linked-work/);
    assert.match(byName.get('Configured root link only').reason, /linked/);
    assert.match(byName.get('Protected fixture').reason, /credential/i);
    assert.match(byName.get('Linked contents').reason, /link/i);
    const parentAlone = await preview(select(rows, 'Parent'));
    assert.equal(parentAlone.body.moves.length, 0);
    assert.equal((await move(selection, body.receipt)).status, 400);
    assert.equal((await mutate.listTrash()).length, 0);
  });
  await check('an unselected linked parent protects its directly discovered child', async () => {
    const picks = select(rows, 'Direct child');
    const { status, body } = await preview(picks);
    assert.equal(status, 200);
    assert.deepEqual(body.moves, []);
    assert.deepEqual(body.skipped.map((copy) => copy.display), [label(directChild)]);
    assert.match(body.skipped[0].reason, /inside the skill at .*parent-link.*linked/i);
    assert.equal((await move(picks, body.receipt)).status, 400);
    assert.ok(fs.existsSync(markdown(directChild)));
    assert.ok(fs.existsSync(markdown(path.join(linkedParentAlias, '.claude', 'skills', 'inner'))));
  });
  await check('a new link to an unselected parent invalidates confirmation even when the selected row revision still matches', async () => {
    const picks = select(rows, 'Direct child');
    fs.unlinkSync(linkedParentAlias);
    let pending;
    try {
      pending = await preview(picks);
      assert.equal(pending.status, 200);
      assert.deepEqual(pending.body.moves.map((copy) => copy.display), [label(directChild)]);
    } finally {
      fs.symlinkSync(linkedParent, linkedParentAlias);
    }
    assert.deepEqual(select(await listed(), 'Direct child'), picks);
    assert.equal((await move(picks, pending.body.receipt)).status, 409);
    assert.ok(fs.existsSync(markdown(directChild)));
    assert.equal((await mutate.listTrash()).length, 0);
  });
  await check('a changed alias membership or bundle invalidates the listed revision and pending receipt', async () => {
    const { body } = await preview(selected);
    const newCopy = skill(c('new-copy'), 'Selected');
    assert.equal((await preview(selected)).status, 409);
    assert.equal((await move(selected, body.receipt)).status, 409);
    fs.rmSync(newCopy, { recursive: true });
    const old = fs.readFileSync(markdown(direct));
    fs.appendFileSync(markdown(direct), 'edited\n');
    assert.equal((await move(selected, body.receipt)).status, 409);
    fs.writeFileSync(markdown(direct), old);
    assert.equal((await move(selected, body.receipt)).status, 409, 'the receipt also covers the previewed on-disk state');
    assert.equal((await mutate.listTrash()).length, 0);
  });
  await check('confirmation moves only the two eligible copies and preserves history and restore', async () => {
    const { body } = await preview(selected);
    const moving = [direct, identical];
    const before = moving.map((dir) => fs.readFileSync(markdown(dir), 'utf8'));
    const kept = [readOnly, sameName, child, linkedRootTarget, path.join(linkedRoot, 'copy'), configuredTarget, protectedDir,
      linkedContents, linkedTarget, directAlias, linkedSubtreeCopy, readTarget, readAlias, directChild];
    const unchanged = kept.map((dir) => fs.readFileSync(markdown(dir), 'utf8'));
    const result = await api('/api/skills/trash', { skills: selected, receipt: body.receipt, paths: [sameName, linkedTarget, readTarget] });
    assert.equal(result.status, 200);
    assert.deepEqual(result.body.results.map((x) => x.status), ['trashed', 'trashed']);
    for (const dir of moving) assert.equal(fs.existsSync(dir), false);
    assert.deepEqual(kept.map((dir) => fs.readFileSync(markdown(dir), 'utf8')), unchanged);
    for (const link of [directAlias, linkedSubtree, readAlias, linkedRoot, linkedParentAlias, broken]) assert.ok(fs.lstatSync(link).isSymbolicLink());
    assert.equal((await move(selected, body.receipt)).status, 409);
    for (const [i, dir] of moving.entries()) {
      const log = await history.logFor(markdown(dir));
      const baseline = log.find((entry) => /before delete/.test(entry.subject));
      assert.equal(await history.contentAt(markdown(dir), baseline.sha), before[i]);
    }
    for (const entry of result.body.results) await mutate.restoreTrash({ id: entry.trashId });
    assert.deepEqual(moving.map((dir) => fs.readFileSync(markdown(dir), 'utf8')), before);
  });
  await check('an item swapped during the batch is refused before its history or its move', async () => {
    const first = skill(c('race-1'), 'Race first');
    const later = skill(c('race-2'), 'Race later');
    const remaining = skill(c('race-3'), 'Race remaining');
    const picks = select(await listed(), 'Race first', 'Race later', 'Race remaining');
    const { body } = await preview(picks);
    const [earliest, laterMove, finalMove] = body.moves.map((x) => home + x.display.slice(1));
    const original = `${laterMove}.old`;
    mutate._setTrashFault((step) => {
      if (step !== 'after-move') return;
      fs.renameSync(laterMove, original);
      skill(laterMove, 'Replacement');
    });
    let result;
    try { result = await move(picks, body.receipt); }
    finally { mutate._setTrashFault(null); }
    assert.deepEqual(result.body.results.map((x) => x.status), ['trashed', 'failed', 'not-attempted']);
    assert.equal((await history.logFor(markdown(laterMove))).filter((x) => /before delete/.test(x.subject)).length, 0);
    assert.ok(!fs.existsSync(earliest));
    for (const dir of [original, laterMove, finalMove]) assert.ok(fs.existsSync(markdown(dir)));
    assert.ok([first, later, remaining].includes(earliest));
  });
  await check('a symlink or same-name replacement just before rename stays put, and EXDEV never copies then removes', async () => {
    for (const mode of ['link', 'replacement', 'EXDEV']) {
      const dir = skill(c(`last-${mode}`), `Last ${mode}`);
      const picks = select(await listed(), `Last ${mode}`);
      const { body } = await preview(picks);
      if (mode === 'EXDEV') {
        mutate._setTrashIo({ renameSync() { throw Object.assign(new Error('fixture cross-device'), { code: 'EXDEV' }); } });
      } else {
        mutate._setTrashFault((step) => {
          if (step !== 'after-pending-meta') return;
          fs.renameSync(dir, `${dir}.old`);
          if (mode === 'link') fs.symlinkSync(sameName, dir);
          else skill(dir, `Last ${mode}`);
        });
      }
      let result;
      try { result = await move(picks, body.receipt); }
      finally { mutate._setTrashFault(null); mutate._setTrashIo(null); }
      assert.equal(result.body.results[0].status, 'failed');
      assert.match(result.body.results[0].error, mode === 'EXDEV' ? /different volume/ : /changed/);
      assert.ok(fs.existsSync(markdown(dir)));
      assert.ok(fs.existsSync(markdown(sameName)));
      if (mode === 'link') assert.ok(fs.lstatSync(dir).isSymbolicLink());
    }
  });
  console.log(`\n${passed} passed, 0 failed`);
} finally {
  await new Promise((resolve) => server.close(resolve));
}
