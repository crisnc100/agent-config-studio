import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import { request } from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { guideText, loadRoles, mergeRoles } from '../lib/roles.js';
import { renderBlock } from '../lib/model-guide.js';
import { describeCli } from './fixtures/describe-cli.mjs';
import { tempDir, track } from './fixtures/cleanup.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const API = '/api/models/roles';
const builder = { use: [{ family: 'sol', effort: 'high' }, 'opus'], alt: { family: 'neon', effort: 'low' }, effort: 'medium', note: 'Implements from a brief.' };
const advisor = { use: [{ family: 'astra', effort: 'max' }], alt: { family: 'fable', effort: 'high' } };
const flavor = { sol: { likes: ['Builds'], quirks: ['Needs a scope'], brief: 'Name the checks.', effort: 'xhigh', avoid: ['advisor'] } };
const configured = { version: 2, roles: { builder, advisor }, flavor };
const random = { mode: 'random', design: 'opus', reservePercent: 0 };
const write = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
const json = (doc) => `${JSON.stringify(doc, null, 2)}\n`;

async function sandbox(t, seed = configured) {
  const home = fs.realpathSync(tempDir('acs-builder-settings-'));
  const studio = path.join(home, '.agent-config-studio');
  const roles = path.join(studio, 'roles.json');
  write(roles, json(seed));
  const fake = describeCli(path.join(home, '.local', 'bin', 'claude'));
  const listener = net.createServer();
  listener.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const { port } = listener.address();
  listener.close();
  await once(listener, 'close');
  const env = { HOME: home, PORT: String(port), PATH: `${path.dirname(process.execPath)}:/usr/bin:/bin`, TMPDIR: os.tmpdir() };
  const child = track(spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] }));
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (data) => { output += data; });
  const stopped = once(child, 'exit');
  t.after(async () => { child.kill(); await stopped; });
  const base = `http://localhost:${port}`;
  const call = (route, body) => new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const options = body === undefined ? {} : {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload ?? '') },
    };
    const req = request(`${base}${route}`, options, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.once('error', reject);
      res.once('end', () => {
        try {
          const text = new TextDecoder().decode(Buffer.concat(chunks));
          resolve({ status: res.statusCode, body: JSON.parse(text) });
        } catch (error) {
          reject(error);
        }
      });
    });
    req.once('error', reject);
    req.end(payload);
  });
  let ready = false;
  for (let i = 0; i < 100 && child.exitCode === null; i++) {
    try { if ((await call('/api/health')).status === 200) { ready = true; break; } } catch {}
    await sleep(100);
  }
  assert.ok(ready, output);
  const view = async () => { const res = await call(API); assert.equal(res.status, 200, json(res.body)); return res.body; };
  const set = async (name, fields) => call(`${API}/set`, { name, fields, base: (await view()).base });
  const describe = (description, reply) => {
    write(path.join(path.dirname(fake), 'mode.json'), json({ reply: json(reply) }));
    return call(`${API}/describe`, { description });
  };
  return { home, studio, roles, env, view, call, set, describe, read: () => fs.readFileSync(roles, 'utf8') };
}

test('all builder modes round-trip through the roles API, history and installed CLI', async (t) => {
  const s = await sandbox(t);
  const install = spawnSync(process.execPath, ['bin/model-id.mjs', '--install'], { cwd: ROOT, env: s.env, encoding: 'utf8' });
  assert.equal(install.status, 0, install.stderr);
  const cli = path.join(s.home, '.local', 'bin', 'model-id');
  for (const pick of [{ mode: 'ordered' }, random, { mode: 'jev', reservePercent: 100 }]) {
    const saved = await s.set('builder', { ...builder, pick });
    assert.equal(saved.status, 200, json(saved.body));
    assert.ok(saved.body.sha, json(saved.body));
    const view = await s.view();
    const role = view.roles.find((r) => r.name === 'builder');
    assert.deepEqual(role.pick, pick);
    assert.equal(role.members[0].own, 'high');
    assert.equal(role.altMember.own, 'low');
    assert.deepEqual(JSON.parse(s.read()), { ...configured, roles: { builder: { ...builder, pick }, advisor } });
    const backup = path.join(s.studio, 'history', 'home', '.agent-config-studio', 'roles.json');
    assert.equal(fs.readFileSync(backup, 'utf8'), s.read());
    const result = spawnSync(cli, ['--pick', 'builder', '--json', '--exclude', 'opus'], { env: s.env, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(JSON.parse(result.stdout).mode, pick.mode);
    assert.equal(JSON.parse(result.stdout).effort, 'high');
  }
  const revised = await s.set('builder', { ...builder, note: 'Uses the agreed brief.' });
  assert.equal(revised.status, 200, json(revised.body));
  assert.deepEqual(JSON.parse(s.read()).roles.builder.pick, { mode: 'jev', reservePercent: 100 });
  assert.equal((await s.set('advisor', { ...advisor, pick: random })).status, 400);
  const before = s.read();
  for (const pick of [null, { mode: 'random', reservePercent: 101 }, { mode: 'random', reservePercent: '0' }]) {
    assert.equal((await s.set('builder', { ...builder, pick })).status, 400);
    assert.equal(s.read(), before);
  }
});

test('a stale installed reader refuses both direct save and Describe acceptance before history or roles writes', async (t) => {
  const s = await sandbox(t, { version: 1 });
  const resolverRoles = path.join(s.studio, 'resolver', 'lib', 'roles.js');
  write(resolverRoles, '// old resolver\n');
  assert.equal((await s.view()).resolverStale, true);
  const before = s.read();
  const entries = fs.readdirSync(s.studio);
  const direct = await s.set('builder', { use: ['sol'], pick: random });
  assert.equal(direct.status, 409);
  assert.match(direct.body.error, /builder selection settings.*acs install-model-id/);
  assert.equal(s.read(), before);
  assert.deepEqual(fs.readdirSync(s.studio), entries);
  const proposal = await s.describe('Pick randomly for new tasks.', { roles: { builder: { use: 'sol', pick: random } } });
  assert.equal(proposal.status, 200, json(proposal.body));
  const rejected = await s.call(`${API}/proposal/accept`, { id: proposal.body.id });
  assert.equal(rejected.status, 409);
  assert.match(rejected.body.error, /builder selection settings.*acs install-model-id/);
  assert.equal(s.read(), before);
  assert.deepEqual(fs.readdirSync(s.studio), entries);
  const legacy = await s.set('builder', { use: ['sol'] });
  assert.equal(legacy.status, 200, json(legacy.body));
  assert.equal(JSON.parse(s.read()).roles.builder.pick, undefined);
});

test('Describe preserves an omitted builder policy in the preview and writes those bytes on accept', async (t) => {
  const s = await sandbox(t, { ...configured, roles: { builder: { ...builder, pick: random }, advisor } });
  const proposedAdvisor = { ...advisor, note: 'Checks the plan.' };
  for (const proposedBuilder of [undefined, builder]) {
    const before = s.read();
    const reply = { ...configured, roles: { advisor: proposedAdvisor, ...(proposedBuilder ? { builder: proposedBuilder } : {}) } };
    const proposal = await s.describe('Change only the advisor note.', reply);
    assert.equal(proposal.status, 200, json(proposal.body));
    const prompt = fs.readFileSync(path.join(s.home, '.local', 'bin', 'prompt.txt'), 'utf8');
    assert.match(prompt, /"mode": "ordered" \| "random" \| "jev"/);
    assert.equal(proposal.body.current, before);
    assert.equal(s.read(), before);
    assert.deepEqual(JSON.parse(proposal.body.proposed), { ...configured, roles: { advisor: proposedAdvisor, builder: { ...builder, pick: random } } });
    const accepted = await s.call(`${API}/proposal/accept`, { id: proposal.body.id });
    assert.equal(accepted.status, 200, json(accepted.body));
    assert.equal(s.read(), proposal.body.proposed);
    assert.equal(s.read(), accepted.body.written);
    write(s.roles, before);
  }
  const pick = { mode: 'ordered' };
  const changed = await s.describe('Pick the first available, with no preference or usage check.', { ...configured, roles: { builder: { ...builder, pick }, advisor } });
  assert.deepEqual(JSON.parse(changed.body.proposed).roles.builder.pick, pick);
});

test('the design preference holds a synced family outside the lineup and on an unset role', async (t) => {
  const pick = { mode: 'random', design: 'visual' };
  const s = await sandbox(t, { ...configured, roles: { builder: { ...builder, pick }, advisor } });
  const families = path.join(s.studio, 'families.json');
  const text = json({ version: 1, families: { visual: { id: 'gpt-6-visual' } } });
  write(families, text);
  for (const current of [{ ...builder, pick }, { pick }]) {
    write(s.roles, json({ ...configured, roles: { builder: current, advisor } }));
    const removal = await s.call('/api/models/remove', { family: 'visual' });
    assert.equal(removal.status, 409);
    assert.match(removal.body.error, /the builder's new visual design preference/);
    assert.equal(fs.readFileSync(families, 'utf8'), text);
  }
});

test('saving a policy makes the installed guide stale and its update describes task ownership', async (t) => {
  const s = await sandbox(t);
  const file = path.join(s.home, '.claude', 'CLAUDE.md');
  write(file, `# Instructions\n\n${renderBlock(guideText(loadRoles({ home: s.home })), 0)}\n`);
  const guideStatus = async () => (await s.call('/api/model-guide')).body.targets.find((x) => x.key === 'claude').status;
  assert.equal(await guideStatus(), 'current');
  const saved = await s.set('builder', { ...builder, pick: random });
  assert.equal(saved.status, 200, json(saved.body));
  assert.equal(await guideStatus(), 'stale');
  const update = await s.call('/api/model-guide/propose', { target: 'claude', action: 'update' });
  assert.equal(update.status, 200, json(update.body));
  assert.match(update.body.proposed, /Give every eligible builder an equal chance/);
  assert.match(update.body.proposed, /once per meaningful task.*use it for the task’s phases, fixes and resumes/);
  assert.match(update.body.proposed, /new frontend visual design.*prefer opus when eligible/);
  assert.match(update.body.proposed, /Cached usage filters out builders known to be exhausted\./);
  const applied = await s.call('/api/model-guide/accept', { id: update.body.id });
  assert.equal(applied.status, 200, json(applied.body));
  assert.equal(await guideStatus(), 'current');
});

test('a role without a policy keeps the original guide bytes', () => {
  const roles = mergeRoles({ roles: {}, flavor: {} }, { version: 2, roles: { builder } });
  assert.equal(guideText({ ...roles, families: [] }), [
    '## Model guide', '',
    'Generated by Agent Config Studio from your model roles. Edit roles in ACS, not here. Edits inside this block are overwritten.', '',
    '**Roles.** The first family is the answer; the rest are fallbacks, in order. A role’s configured second opinion is an alternate that role lookups never pick on their own. It doesn’t limit when an agent may consult another model.', '',
    'Roles skip paused accounts (ACS → Usage → Pause); `model-id --role <name>` gives the current answer.', '',
    '- **builder**: sol at high effort; fallbacks: opus at medium effort; second opinion: neon at low effort — Implements from a brief.', '',
    'Run `model-id --flavor <family>` before briefing or choosing a family; `model-id --role <name>` prints a role, `model-id <family>` its current id.', '',
  ].join('\n'));
});

test('a saved exclude list round-trips through the roles API and the installed CLI, and bad lists never write', async (t) => {
  const s = await sandbox(t);
  const install = spawnSync(process.execPath, ['bin/model-id.mjs', '--install'], { cwd: ROOT, env: s.env, encoding: 'utf8' });
  assert.equal(install.status, 0, install.stderr);
  const cli = path.join(s.home, '.local', 'bin', 'model-id');
  const pick = { ...random, exclude: ['sol', 'terra'] };
  const saved = await s.set('builder', { ...builder, pick });
  assert.equal(saved.status, 200, json(saved.body));
  assert.deepEqual((await s.view()).roles.find((r) => r.name === 'builder').pick, pick);
  assert.deepEqual(JSON.parse(s.read()), { ...configured, roles: { builder: { ...builder, pick }, advisor } });
  const result = spawnSync(cli, ['--pick', 'builder', '--json'], { env: s.env, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  const out = JSON.parse(result.stdout);
  assert.equal(out.family, 'opus');
  assert.deepEqual(out.eligible, ['opus']);
  const none = spawnSync(cli, ['--pick', 'builder', '--json', '--exclude', 'opus'], { env: s.env, encoding: 'utf8' });
  assert.equal(none.status, 2, none.stderr);
  assert.equal(JSON.parse(none.stdout).error, 'no eligible builder');
  const all = await s.set('builder', { ...builder, pick: { mode: 'ordered', exclude: ['sol', 'opus'] } });
  assert.equal(all.status, 200, json(all.body));
  const before = s.read();
  for (const exclude of [null, 'sol', ['sol', 'sol'], ['unknown-family'], [3]]) {
    assert.equal((await s.set('builder', { ...builder, pick: { mode: 'ordered', exclude } })).status, 400);
    assert.equal(s.read(), before);
  }
  const reset = await s.set('builder', { ...builder, pick: { mode: 'ordered' } });
  assert.equal(reset.status, 200, json(reset.body));
  assert.equal(Object.hasOwn(JSON.parse(s.read()).roles.builder.pick, 'exclude'), false);
});

test('a stale installed reader refuses a saved exclude list before any write', async (t) => {
  const s = await sandbox(t, { version: 1 });
  write(path.join(s.studio, 'resolver', 'lib', 'roles.js'), '// old resolver\n');
  const before = s.read();
  const entries = fs.readdirSync(s.studio);
  const direct = await s.set('builder', { use: ['sol', 'opus'], pick: { mode: 'ordered', exclude: ['sol'] } });
  assert.equal(direct.status, 409);
  assert.match(direct.body.error, /builder selection settings.*acs install-model-id/);
  assert.equal(s.read(), before);
  assert.deepEqual(fs.readdirSync(s.studio), entries);
});

test('a saved exclusion holds a synced family outside the lineup and on an unset role', async (t) => {
  const pick = { mode: 'random', exclude: ['visual'] };
  const s = await sandbox(t, { ...configured, roles: { builder: { ...builder, pick }, advisor } });
  const families = path.join(s.studio, 'families.json');
  const text = json({ version: 1, families: { visual: { id: 'gpt-6-visual' } } });
  write(families, text);
  for (const current of [{ ...builder, pick }, { pick }]) {
    write(s.roles, json({ ...configured, roles: { builder: current, advisor } }));
    const removal = await s.call('/api/models/remove', { family: 'visual' });
    assert.equal(removal.status, 409);
    assert.match(removal.body.error, /the builder's automatic pick exclusions/);
    assert.equal(fs.readFileSync(families, 'utf8'), text);
    assert.equal(loadRoles({ home: s.home }).error, null);
  }
});

test('Describe knows the exclude list and keeps it when the builder policy is omitted', async (t) => {
  const pick = { ...random, exclude: ['sol'] };
  const s = await sandbox(t, { ...configured, roles: { builder: { ...builder, pick }, advisor } });
  const proposedAdvisor = { ...advisor, note: 'Checks the plan.' };
  const proposal = await s.describe('Change only the advisor note.', { ...configured, roles: { advisor: proposedAdvisor } });
  assert.equal(proposal.status, 200, json(proposal.body));
  const prompt = fs.readFileSync(path.join(s.home, '.local', 'bin', 'prompt.txt'), 'utf8');
  assert.match(prompt, /"exclude": \["<family>", \.\.\.\]/);
  assert.match(prompt, /copy the others, "exclude" included, unchanged/);
  assert.deepEqual(JSON.parse(proposal.body.proposed).roles.builder.pick, pick);
});

test('the guide names saved exclusions only when the list is non-empty', () => {
  const guide = (pick) => {
    const roles = mergeRoles({ roles: {}, flavor: {} }, { version: 2, roles: { builder: { ...builder, pick } } });
    return guideText({ ...roles, families: [] });
  };
  const plain = guide(random);
  assert.equal(guide({ ...random, exclude: [] }), plain);
  const named = guide({ ...random, exclude: ['sol', 'terra'] });
  const line = 'Automatic picks skip sol, terra (saved in ACS → Models → Roles). Role and family lookups ignore this list.';
  assert.ok(named.includes(`${line}\n\n`));
  assert.equal(named.replace(`${line}\n\n`, ''), plain);
  assert.equal(plain.includes('Automatic picks skip'), false);
});
