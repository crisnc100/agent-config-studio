/**
 * POST /api/delete — single delete refuses editable roots (or folders holding
 * one), plugin-managed folders, and any file or folder holding a denied,
 * credential or hard-linked file, with nothing moved; ordinary files, folders
 * and protected singletons still delete and restore cleanly.
 *
 * HOME is redirected to a temp directory before anything from lib/ loads.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { snapshotRealHomes, assertRealHomesUnchanged } from './real-home.mjs';
import { tempDir } from './fixtures/cleanup.mjs';

const realHome = os.homedir();
const realBefore = snapshotRealHomes();
const home = fs.realpathSync(tempDir('acs-single-del-'));
process.env.HOME = home;
process.env.ACS_SUITE = 'offline';
delete process.env.CODEX_HOME;

let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ok   ${name}`); }
  else { fail++; console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`); }
};
const put = (f, body) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, body); };
const sha = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const treeHash = (root) => {
  const out = {};
  const walk = (p) => {
    let st;
    try { st = fs.lstatSync(p); } catch { return; }
    if (st.isSymbolicLink()) { out[p] = `link:${fs.readlinkSync(p)}`; return; }
    if (st.isFile()) { out[p] = sha(p); return; }
    if (!st.isDirectory()) return;
    let names;
    try { names = fs.readdirSync(p); } catch { out[p] = 'dir (unreadable)'; return; }
    out[p] = 'dir';
    for (const n of names.sort()) walk(path.join(p, n));
  };
  walk(root);
  return JSON.stringify(out);
};
const userTree = () => [
  path.join(home, 'code'),
  path.join(home, '.claude'),
  path.join(home, '.codex'),
  path.join(home, '.gemini'),
].map(treeHash).join('\n');

console.log('\nsingle delete');
ok('HOME is redirected away from the real one', os.homedir() === home && home !== realHome);

const work = path.join(home, 'code', 'work');
const gemini = path.join(home, '.gemini');
const geminiConfig = path.join(gemini, 'config');
const codex = path.join(home, '.codex');
const claude = path.join(home, '.claude');

put(path.join(gemini, 'GEMINI.md'), '# agy\n');
put(path.join(geminiConfig, 'mcp_config.json'), '{"mcpServers":{"s":{"env":{"KEY":"SECRET"}}}}\n');
put(path.join(geminiConfig, 'skills.json'), '{"skills":[]}\n');
put(path.join(gemini, 'antigravity-cli', 'antigravity-oauth-token'), 'SECRET_TOKEN\n');
put(path.join(gemini, 'antigravity-cli', 'conversations', 'c1.json'), '{"messages":[]}\n');
put(path.join(codex, 'auth.json'), '{"token":"SECRET_CODEX"}\n');
put(path.join(codex, 'AGENTS.md'), '# codex\n');
put(path.join(claude, 'CLAUDE.md'), '# claude\n');
put(path.join(claude, 'plugins', 'cache', 'p', 'SKILL.md'), '# plugin\n');
put(path.join(work, 'scratch', 'note.md'), '# note\n');
put(path.join(work, 'scratch', 'folder', 'a.md'), '# a\n');
put(path.join(work, 'scratch', 'folder', 'sub', 'b.md'), '# b\n');

const roots = await import('../lib/roots.js');
const history = await import('../lib/history.js');
roots.addRoot({ path: work, access: 'edit', label: 'Work', id: 'work' }, { home });
await history.ensureRepo();

const { createApp } = await import('../server.js');
const { server } = createApp();
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://localhost:${server.address().port}`;
const call = async (p, method = 'POST', body) => {
  const r = await fetch(base + p, {
    method,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch {}
  return { status: r.status, json, text };
};

async function refused(name, target) {
  const before = userTree();
  const r = await call('/api/delete', 'POST', { path: target });
  ok(`${name} returns 4xx with { error }`,
    r.status >= 400 && r.status < 500 && JSON.stringify(Object.keys(r.json || {})) === '["error"]',
    `${r.status} ${r.text.slice(0, 200)}`);
  ok(`${name} — leaves all files in place`, userTree() === before);
  return r;
}

// Built-in editable roots and folders holding private/credential files.
await refused('POST /api/delete on ~/.gemini', gemini);
await refused('POST /api/delete on ~/.gemini (tilde spelling)', '~/.gemini');
await refused('POST /api/delete on ~/.gemini/config (with mcp_config.json)', geminiConfig);
// The ~/.gemini allow list: config/ holding any entry but skills.json is refused,
// and a link named like a private file is judged by its name, not skipped.
{
  const mcp = path.join(geminiConfig, 'mcp_config.json');
  const parked = path.join(home, 'parked-mcp.json');
  fs.renameSync(mcp, parked);
  fs.renameSync(path.join(geminiConfig, 'skills.json'), path.join(home, 'parked-skills.json'));
  put(path.join(geminiConfig, 'config.json'), '{"x":1}\n');
  await refused('POST /api/delete on ~/.gemini/config holding only config.json', geminiConfig);
  ok('…config.json is still there', fs.readFileSync(path.join(geminiConfig, 'config.json'), 'utf8') === '{"x":1}\n');
  fs.rmSync(path.join(geminiConfig, 'config.json'));
  fs.renameSync(path.join(home, 'parked-skills.json'), path.join(geminiConfig, 'skills.json'));

  fs.symlinkSync(parked, mcp);
  await refused('POST /api/delete on ~/.gemini/config holding skills.json and a symlinked mcp_config.json', geminiConfig);
  ok('…the link and its target are still there', fs.lstatSync(mcp).isSymbolicLink() && fs.existsSync(parked));
  fs.rmSync(mcp);
  fs.renameSync(parked, mcp);
}
// ~/.gemini/config linked to a folder in an edit root: the ~/.gemini rules still hold, by either spelling.
{
  const parkedConfig = path.join(home, 'parked-config');
  fs.renameSync(geminiConfig, parkedConfig);
  const target = path.join(work, 'scratch', 'gemini-config');
  put(path.join(target, 'config.json'), '{"x":1}\n');
  fs.symlinkSync(target, geminiConfig);
  await refused('POST /api/delete on a linked ~/.gemini/config holding config.json', geminiConfig);
  fs.rmSync(path.join(target, 'config.json'));
  put(path.join(target, 'skills.json'), '{}\n');
  await refused('POST /api/delete on a linked ~/.gemini/config holding only skills.json', '~/.gemini/config');
  const add = await call('/api/create-file', 'POST', { dir: geminiConfig, name: 'settings.json' });
  ok('POST /api/create-file of settings.json in a linked ~/.gemini/config is refused (403)',
    add.status === 403 && !fs.existsSync(path.join(target, 'settings.json')), `${add.status} ${add.text.slice(0, 200)}`);
  const addTilde = await call('/api/create-file', 'POST', { dir: '~/.gemini/config', name: 'config.json' });
  ok('…and by its ~ spelling', addTilde.status === 403 && !fs.existsSync(path.join(target, 'config.json')), `${addTilde.status} ${addTilde.text.slice(0, 200)}`);
  const hooks = await call('/api/create-file', 'POST', { dir: geminiConfig, name: 'hooks.json' });
  ok('POST /api/create-file of hooks.json in a linked ~/.gemini/config is allowed (200)',
    hooks.status === 200 && fs.existsSync(path.join(target, 'hooks.json')), `${hooks.status} ${hooks.text.slice(0, 200)}`);
  fs.unlinkSync(geminiConfig);
  fs.rmSync(target, { recursive: true });
  fs.renameSync(parkedConfig, geminiConfig);
}

// A folder in the trash that holds an entry the deny rules now refuse is never restored.
{
  const parkedConfig = path.join(home, 'parked-config');
  fs.renameSync(geminiConfig, parkedConfig);
  put(path.join(geminiConfig, 'skills.json'), '{"skills":[]}\n');
  const del = await call('/api/delete', 'POST', { path: geminiConfig });
  ok('POST /api/delete on ~/.gemini/config holding only skills.json succeeds', del.status === 200 && !fs.existsSync(geminiConfig), del.text);
  const payload = path.join(home, '.agent-config-studio', 'trash', del.json.id, 'data', 'config');
  put(path.join(payload, 'settings.json'), '{"x":1}\n');
  const res = await call('/api/trash/restore', 'POST', { id: del.json.id });
  ok('restoring it with a settings.json inside is refused whole',
    res.status === 403 && !fs.existsSync(geminiConfig), `${res.status} ${res.text.slice(0, 200)}`);
  ok('…and the trash entry keeps its payload', fs.existsSync(path.join(payload, 'settings.json')) && fs.existsSync(path.join(payload, 'skills.json')));
  fs.renameSync(parkedConfig, geminiConfig);
}
await refused('POST /api/delete on ~/.codex (holding auth.json)', codex);
await refused('POST /api/delete on edit root ~/code/work', work);
await refused('POST /api/delete on ~/.claude/plugins', path.join(claude, 'plugins'));

// Folders inside an edit root holding denied, credential, or hard-linked files.
{
  const withDenied = path.join(work, 'scratch', 'has-denied');
  put(path.join(withDenied, 'antigravity-cli', 'history.jsonl'), '{}\n');
  await refused('POST /api/delete on a folder holding a denied descendant', withDenied);
  fs.rmSync(withDenied, { recursive: true });

  const withCredLink = path.join(work, 'scratch', 'has-cred-link');
  fs.mkdirSync(withCredLink, { recursive: true });
  fs.linkSync(path.join(codex, 'auth.json'), path.join(withCredLink, 'innocent.md'));
  await refused('POST /api/delete on a folder holding a hard-linked credential', withCredLink);
  fs.rmSync(withCredLink, { recursive: true });

  const withHardLink = path.join(work, 'scratch', 'has-hardlink');
  const twin = path.join(work, 'scratch', 'twin.md');
  put(twin, 'shared inode\n');
  fs.mkdirSync(withHardLink, { recursive: true });
  fs.linkSync(twin, path.join(withHardLink, 'linked.md'));
  await refused('POST /api/delete on a folder holding a hard-linked file', withHardLink);
  await refused('POST /api/delete on a hard-linked file directly', twin);
  fs.rmSync(withHardLink, { recursive: true });
  fs.rmSync(twin);

  const sealedParent = path.join(work, 'scratch', 'has-sealed');
  const sealed = path.join(sealedParent, 'sealed');
  put(path.join(sealed, 'x.md'), 'x\n');
  fs.chmodSync(sealed, 0o000);
  try { await refused('POST /api/delete on a folder holding an unreadable folder', sealedParent); }
  finally { fs.chmodSync(sealed, 0o755); fs.rmSync(sealedParent, { recursive: true }); }
}

// Ordinary file delete and restore still work.
{
  const note = path.join(work, 'scratch', 'note.md');
  const del = await call('/api/delete', 'POST', { path: note });
  ok('POST /api/delete on an ordinary file succeeds and moves it to Trash',
    del.status === 200 && del.json?.deleted === true && !fs.existsSync(note), del.text);
  const res = await call('/api/trash/restore', 'POST', { id: del.json.id });
  ok('…and restoring it puts the file back', res.status === 200 && fs.readFileSync(note, 'utf8') === '# note\n', res.text);
}

// Ordinary folder delete and restore still work.
{
  const dir = path.join(work, 'scratch', 'folder');
  const del = await call('/api/delete', 'POST', { path: dir });
  ok('POST /api/delete on an ordinary folder succeeds and moves it to Trash',
    del.status === 200 && del.json?.deleted === true && !fs.existsSync(dir), del.text);
  const res = await call('/api/trash/restore', 'POST', { id: del.json.id });
  ok('…and restoring it puts the folder and nested files back',
    res.status === 200 && fs.readFileSync(path.join(dir, 'sub', 'b.md'), 'utf8') === '# b\n', res.text);
}

// Protected singletons (guarded by typed confirm in UI) still delete on single delete.
{
  const globalClaude = path.join(claude, 'CLAUDE.md');
  const del = await call('/api/delete', 'POST', { path: globalClaude });
  ok('POST /api/delete on a protected singleton (~/.claude/CLAUDE.md) still works',
    del.status === 200 && del.json?.deleted === true && !fs.existsSync(globalClaude), del.text);
  const res = await call('/api/trash/restore', 'POST', { id: del.json.id });
  ok('…and restores cleanly', res.status === 200 && fs.readFileSync(globalClaude, 'utf8') === '# claude\n', res.text);
}

await new Promise((r) => server.close(r));
fs.rmSync(home, { recursive: true, force: true });
assertRealHomesUnchanged(realBefore, ok);
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
