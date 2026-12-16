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
const sameName = skill(c('same'), 'Distinct bundle');
const broken = c('broken');
fs.symlinkSync(c('missing'), broken);
const directAlias = H('.agents', 'skills', 'selected-link');
fs.mkdirSync(path.dirname(directAlias), { recursive: true });
fs.symlinkSync(direct, directAlias);
const linkedSubtree = H('.agents', 'skills', 'selected-tree');
fs.symlinkSync(path.dirname(direct), linkedSubtree);
const linkedRootTarget = skill(H('work', 'shared', 'copy'), 'Root link only');
fs.mkdirSync(H('work', 'app', '.codex'));
fs.symlinkSync(path.dirname(linkedRootTarget), H('work', 'app', '.codex', 'skills'));
const configuredTarget = skill(path.join(rootTarget, 'app', '.claude', 'skills', 'copy'), 'Configured root link only');
fs.symlinkSync(rootTarget, configuredLink);
const parent = skill(c('parent'), 'Parent');
const child = skill(path.join(parent, 'child'), 'Child');
fs.mkdirSync(H('.codex'));
fs.symlinkSync(parent, H('.codex', 'skills'));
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
  await check('preview names every real copy once, including skips for a read copy and both ways of following a link', async () => {
    const { status, body } = await preview(selected);
    assert.equal(status, 200);
    assert.deepEqual(body.moves.map((copy) => copy.display).sort(), [direct, identical].map(label).sort());
    const skipped = new Map(body.skipped.map((copy) => [copy.display, copy.reason]));
    assert.equal(skipped.size, 3);
    assert.match(skipped.get(label(readOnly)), /read-only/i);
    assert.match(skipped.get(label(directAlias)), /linked/);
    assert.match(skipped.get(label(path.join(linkedSubtree, 'same'))), /linked/);
    assert.deepEqual(await preview(selected), { status, body });
    assert.equal((await mutate.listTrash()).length, 0);
    for (const dir of [direct, identical, readOnly, sameName]) assert.ok(fs.existsSync(markdown(dir)));
  });
  await check('linked roots, protected content, internal links, and a parent containing another discovered skill are skipped', async () => {
    const { status, body } = await preview(select(rows, 'Parent', 'Child', 'Root link only', 'Configured root link only', 'Protected fixture', 'Linked contents'));
    assert.equal(status, 200);
    assert.deepEqual(body.moves, []);
    const byName = new Map(body.skipped.map((copy) => [copy.name, copy]));
    assert.match(byName.get('Parent').reason, /contains another skill/i);
    assert.match(byName.get('Child').reason, /linked/);
    assert.match(byName.get('Root link only').display, /\/app\/\.codex\/skills\/copy$/);
    assert.match(byName.get('Configured root link only').display, /linked-work/);
    assert.match(byName.get('Configured root link only').reason, /linked/);
    assert.match(byName.get('Protected fixture').reason, /credential/i);
    assert.match(byName.get('Linked contents').reason, /link/i);
    const parentAlone = await preview(select(rows, 'Parent'));
    assert.equal(parentAlone.body.moves.length, 0);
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
    const before = fs.readFileSync(markdown(direct), 'utf8');
    const result = await api('/api/skills/trash', { skills: selected, receipt: body.receipt, paths: [sameName] });
    assert.equal(result.status, 200);
    assert.deepEqual(result.body.results.map((x) => x.status), ['trashed', 'trashed']);
    for (const dir of [direct, identical]) assert.equal(fs.existsSync(dir), false);
    for (const dir of [readOnly, sameName, child, linkedRootTarget, configuredTarget, protectedDir, linkedContents]) {
      assert.ok(fs.existsSync(markdown(dir)), dir);
    }
    for (const link of [directAlias, linkedSubtree, broken]) assert.ok(fs.lstatSync(link).isSymbolicLink());
    assert.equal((await move(selected, body.receipt)).status, 409);
    const log = await history.logFor(markdown(direct));
    const baseline = log.find((entry) => /before delete/.test(entry.subject));
    assert.equal(await history.contentAt(markdown(direct), baseline.sha), before);
    for (const entry of result.body.results) await mutate.restoreTrash({ id: entry.trashId });
    assert.equal(fs.readFileSync(markdown(direct), 'utf8'), before);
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
