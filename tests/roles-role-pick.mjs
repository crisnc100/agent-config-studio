import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { tempDir } from './fixtures/cleanup.mjs';

// lib/paths.js reads HOME once, at load, and setRole records history under it whatever `home` it is given: point HOME
// at a temp dir before any lib module loads, or a save versions roles.json in the caller's real history repo.
process.env.HOME = fs.realpathSync(tempDir('acs-role-pick-home-'));
const { loadRegistry } = await import('../lib/models.js');
const { parseProposal } = await import('../lib/describe.js');
const { setRole, hashOf } = await import('../lib/roles-panel.js');
const { checkRoles, guideText, loadRoles, pickBuilder, pickRole } = await import('../lib/roles.js');
const { shapeUsage } = await import('../lib/usage/claude.js');

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const BIN = path.join(ROOT, 'bin', 'model-id.mjs');
const NOW = Date.parse('2026-11-24T15:00:00Z');
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const studio = (home, name) => path.join(home, '.agent-config-studio', name);
const writeJson = (file, json) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(json));
};
function makeHome(roles) {
  const home = fs.realpathSync(tempDir('acs-role-pick-'));
  writeJson(studio(home, 'roles.json'), { version: 2, roles });
  return home;
}
const window = (usedPercent, resetIn, extra = {}) => ({ usedPercent, resetsAt: NOW + resetIn, ...extra });
const claude = (windows) => ({ vendor: 'claude', windows, ok: true, observedAt: NOW - 20_000, home: null, credentialSource: 'keychain' });
const gemini = (windows) => ({ vendor: 'gemini', windows, ok: true, observedAt: NOW - 20_000, harness: 'agy' });
const snapshot = (home, seats) => writeJson(studio(home, 'usage-snapshot.json'), { takenAt: NOW - 1000, seats });
const pick = (home, name, opts = {}) => pickRole(name, { home, now: NOW, env: {}, ...opts });
const statusOf = (result, family) => result.usage.find((u) => u.family === family)?.status;
const cli = (home, ...args) => spawnSync(process.execPath, [BIN, ...args], {
  env: { HOME: home, PATH: '/usr/bin:/bin', MODEL_ID_USAGE_REFRESH_TIMEOUT_MS: '1' }, encoding: 'utf8', timeout: 9000,
});

test('every role takes a reserve pick; only the builder takes the rest of a pick policy', () => {
  const home = makeHome({ judge: { use: ['sol'] } });
  const families = Object.keys(loadRegistry({ home }).registry.models);
  const validate = (role, pickValue) => checkRoles({ version: 2, roles: { [role]: { use: ['sol'], pick: pickValue } } }, 'roles', { families });
  for (const ok of [{}, { reservePercent: 5 }, { reserveResetDays: 0 }, { reservePercent: 100, reserveResetDays: 3.5 }]) validate('judge', ok);
  validate('builder', { mode: 'ordered', reservePercent: 10, reserveResetDays: 1 });
  for (const key of ['mode', 'design', 'exclude']) {
    assert.throws(() => validate('security', { [key]: 'x' }), /roles\.security\.pick: unknown key .*only the builder role/);
  }
  assert.throws(() => validate('judge', { reserve: 5 }), /unknown key "reserve" \(allowed: reservePercent, reserveResetDays\)/);
  assert.throws(() => validate('judge', null), /roles\.judge\.pick: must be an object/);
  for (const bad of [-1, '2', null, Infinity, NaN, true]) {
    assert.throws(() => validate('judge', { reserveResetDays: bad }), /reserveResetDays/);
    assert.throws(() => validate('builder', { mode: 'ordered', reserveResetDays: bad }), /reserveResetDays/);
  }
  for (const bad of [-0.1, 100.1, '5']) assert.throws(() => validate('judge', { reservePercent: bad }), /reservePercent/);
});

test('exhaustion always limits; a reserve limits only while its window resets more than the reset days away', () => {
  const home = makeHome({ judge: { use: ['opus', 'neon'], pick: { reservePercent: 10 } } });
  const cases = [
    [[window(100, 1 * HOUR)], 'limited', /exhausted/],
    [[window(95, 3 * DAY)], 'limited', /below the 10% reserve/],
    [[window(95, 1 * DAY)], 'available', /lifted because it resets within 2 days/],
    [[window(95, 1 * DAY), window(92, 5 * DAY)], 'limited', /below the 10% reserve/],
    [[window(50, 5 * DAY)], 'available', /meets the reserve/],
  ];
  for (const [windows, status, reason] of cases) {
    snapshot(home, [gemini(windows)]);
    const r = pick(home, 'judge');
    const neon = r.usage.find((u) => u.family === 'neon');
    assert.equal(neon.status, status, JSON.stringify(windows));
    assert.match(neon.reason, reason);
  }
  fs.unlinkSync(studio(home, 'usage-snapshot.json'));
  const unknown = pick(home, 'judge');
  assert.deepEqual(unknown.usage.map((u) => u.status), ['unknown', 'unknown']);
  assert.equal(unknown.family, 'opus');
});

test('reserveResetDays moves the lift; no reserve means exhaustion only', () => {
  const home = makeHome({ judge: { use: ['neon'], pick: { reservePercent: 10, reserveResetDays: 0 } } });
  snapshot(home, [gemini([window(95, 1 * HOUR)])]);
  assert.equal(statusOf(pick(home, 'judge'), 'neon'), 'limited');
  writeJson(studio(home, 'roles.json'), { version: 2, roles: { judge: { use: ['neon'], pick: { reservePercent: 10, reserveResetDays: 5 } } } });
  snapshot(home, [gemini([window(95, 4 * DAY)])]);
  assert.equal(statusOf(pick(home, 'judge'), 'neon'), 'available');
  writeJson(studio(home, 'roles.json'), { version: 2, roles: { judge: { use: ['neon'] } } });
  snapshot(home, [gemini([window(99, 30 * DAY)])]);
  assert.equal(statusOf(pick(home, 'judge'), 'neon'), 'available');
  snapshot(home, [gemini([window(100, 30 * DAY)])]);
  assert.equal(statusOf(pick(home, 'judge'), 'neon'), 'limited');
});

test('the builder pick takes the reset lift too, and keeps no usage check without a reserve', () => {
  const home = makeHome({ builder: { use: ['neon', 'opus'], pick: { mode: 'ordered', reservePercent: 10 } } });
  snapshot(home, [gemini([window(95, 1 * DAY)])]);
  assert.equal(pickBuilder({ home, now: NOW, env: {} }).family, 'neon');
  snapshot(home, [gemini([window(95, 3 * DAY)])]);
  assert.equal(pickBuilder({ home, now: NOW, env: {} }).family, 'opus');
  writeJson(studio(home, 'roles.json'), { version: 2, roles: { builder: { use: ['neon', 'opus'], pick: { mode: 'ordered' } } } });
  snapshot(home, [gemini([window(100, 3 * DAY)])]);
  const none = pickBuilder({ home, now: NOW, env: {} });
  assert.equal(none.family, 'neon');
  assert.deepEqual(none.usage, []);
});

test('a Claude scoped window counts for the family it names, and only that one', () => {
  const shaped = shapeUsage({ limits: [
    { kind: 'weekly_scoped', percent: 100, resets_at: '2026-11-30T00:00:00Z', scope: { model: { display_name: 'Opus' } } },
    { kind: 'weekly_all', percent: 10, resets_at: '2026-11-30T00:00:00Z' },
  ] });
  assert.equal(shaped.windows[0].model, 'Opus');
  assert.equal(Object.hasOwn(shaped.windows[1], 'model'), false);
  const home = makeHome({ judge: { use: ['opus', 'fable'] } });
  snapshot(home, [claude([
    window(100, 3 * DAY, { kind: 'weekly_scoped', model: 'Opus' }),
    window(10, 3 * DAY, { kind: 'weekly_all' }),
  ])]);
  const r = pick(home, 'judge');
  assert.equal(statusOf(r, 'opus'), 'limited');
  assert.equal(statusOf(r, 'fable'), 'available');
  assert.equal(r.family, 'fable');
  snapshot(home, [claude([window(100, 3 * DAY, { kind: 'weekly_scoped', label: 'Weekly (Opus)' }), window(10, 3 * DAY, { kind: 'session' })])]);
  assert.equal(statusOf(pick(home, 'judge'), 'opus'), 'available', 'a scoped window with no model field is not matched by its label');
});

test('pickRole walks the role: another vendor first, then the same vendor, then role order', () => {
  const home = makeHome({ judge: { use: ['sol', 'opus', 'neon'] } });
  const cross = pick(home, 'judge', { author: 'astra' });
  assert.equal(cross.family, 'opus');
  assert.equal(cross.sameVendor, false);
  assert.match(cross.why, /vendor other than the author's/);
  assert.equal(pick(home, 'judge', { author: 'opus' }).family, 'sol');
  snapshot(home, [claude([window(100, 3 * DAY, { kind: 'session' })]), gemini([window(100, 3 * DAY)])]);
  const same = pick(home, 'judge', { author: 'astra' });
  assert.equal(same.family, 'sol');
  assert.equal(same.sameVendor, true);
  assert.match(same.why, /same vendor: other vendors out of usage/);
  const noAuthor = pick(home, 'judge');
  assert.equal(noAuthor.family, 'sol');
  assert.equal(noAuthor.sameVendor, false);
  assert.equal(noAuthor.usage.length, 3);
  for (const u of noAuthor.usage) assert.equal(typeof u.reason, 'string');
  const all = makeHome({ judge: { use: ['opus', 'neon'] } });
  snapshot(all, [claude([window(100, 3 * DAY, { kind: 'session' })]), gemini([window(100, 3 * DAY)])]);
  const out = pick(all, 'judge', { author: 'sol' });
  assert.equal(out.family, 'opus');
  assert.equal(out.error, undefined);
  assert.match(out.why, /every member is out of usage/);
});

test('pickRole: exclusions, pauses, unknown authors and the builder', () => {
  const home = makeHome({ judge: { use: ['sol', 'opus', 'neon'] }, builder: { use: ['sol'] } });
  const excluded = pick(home, 'judge', { author: 'opus', exclude: ['sol'] });
  assert.equal(excluded.family, 'neon');
  assert.deepEqual(excluded.skipped, [{ family: 'sol', reason: 'explicitly excluded' }]);
  assert.match(pick(home, 'judge', { exclude: ['sol', 'opus', 'neon'] }).error, /paused or excluded/);
  assert.match(pick(home, 'judge', { exclude: ['nope'] }).error, /known model family/);
  assert.match(pick(home, 'judge', { author: 'codex' }).error, /unknown author family "codex"/);
  assert.match(pick(home, 'builder').error, /pickBuilder/);
  writeJson(studio(home, 'paused.json'), { paused: [{ name: 'codex' }] });
  const paused = pick(home, 'judge', { author: 'opus' });
  assert.equal(paused.family, 'neon');
  assert.deepEqual(paused.skipped, [{ family: 'sol', reason: 'paused by codex' }]);
});

test('model-id --pick <role> prints the pick as JSON; bad input exits 2 with one line', () => {
  const home = makeHome({ judge: { use: ['sol', 'opus', 'neon'], pick: { reservePercent: 5 } } });
  const r = cli(home, '--pick', 'judge', '--json', '--author', 'sol', '--exclude', 'opus');
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.equal(out.role, 'judge');
  assert.equal(out.family, 'neon');
  assert.equal(out.id, loadRegistry({ home }).registry.models.neon);
  assert.equal(out.sameVendor, false);
  assert.equal(typeof out.effort, 'string');
  assert.deepEqual(out.usage.map((u) => u.family), ['sol', 'neon']);
  assert.ok(Array.isArray(out.skipped));
  assert.equal(JSON.parse(cli(home, '--json', '--pick', 'judge').stdout).family, 'sol');
  for (const args of [
    ['--pick', 'judge', '--json', '--author', 'gpt'],
    ['--pick', 'judge', '--json', '--author'],
    ['--pick', 'judge', '--json', '--design'],
    ['--pick', 'judge', '--json', '--task-file', 'x'],
    ['--pick', 'judge'],
    ['--pick', 'advisor', '--json'],
    ['--pick', '--json'],
  ]) {
    const bad = cli(home, ...args);
    assert.equal(bad.status, 2, `${args.join(' ')}: ${bad.stderr}`);
    assert.equal(bad.stdout, '');
    assert.equal(bad.stderr.trim().split('\n').length, 1, bad.stderr);
  }
});

test('an ACS save and a Describe proposal keep a role\'s stored reserve', async () => {
  const home = makeHome({ judge: { use: ['sol', 'opus'], pick: { reservePercent: 5, reserveResetDays: 1 } }, advisor: { use: ['fable'] } });
  const base = hashOf(fs.readFileSync(studio(home, 'roles.json'), 'utf8'));
  await setRole({ name: 'judge', fields: { use: ['opus', 'sol'] }, base, home });
  assert.deepEqual(loadRoles({ home }).roles.judge.pick, { reservePercent: 5, reserveResetDays: 1 });
  const base2 = hashOf(fs.readFileSync(studio(home, 'roles.json'), 'utf8'));
  await setRole({ name: 'advisor', fields: { use: ['fable'], pick: { reservePercent: 3 } }, base: base2, home });
  assert.deepEqual(loadRoles({ home }).roles.advisor.pick, { reservePercent: 3 });
  const loaded = loadRoles({ home });
  const proposed = parseProposal(JSON.stringify({ version: 2, roles: { judge: { use: ['sol'] }, advisor: { use: ['fable'] } } }), {
    families: loaded.families, defaults: loaded.defaults, user: loaded.user, legacy: false,
  });
  const doc = JSON.parse(proposed);
  assert.deepEqual(doc.roles.judge.pick, { reservePercent: 5, reserveResetDays: 1 });
  assert.deepEqual(doc.roles.advisor.pick, { reservePercent: 3 });
  const dropped = JSON.parse(parseProposal(JSON.stringify({ version: 2, roles: { advisor: { use: ['fable'] } } }), {
    families: loaded.families, defaults: loaded.defaults, user: loaded.user, legacy: false,
  }));
  assert.equal(Object.hasOwn(dropped.roles, 'judge'), false);
});

test('a legacy Describe proposal that leaves out a role the shipped defaults keep keeps its stored reserve', () => {
  const home = fs.realpathSync(tempDir('acs-role-pick-'));
  writeJson(studio(home, 'roles.json'), { version: 1, roles: { judge: { pick: { reservePercent: 10, reserveResetDays: 4 } } } });
  const loaded = loadRoles({ home });
  assert.equal(loaded.legacy, true);
  const doc = JSON.parse(parseProposal(JSON.stringify({ version: 1, flavor: { sol: { effort: 'high' } } }), {
    families: loaded.families, defaults: loaded.defaults, user: loaded.user, legacy: loaded.legacy,
  }));
  assert.deepEqual(doc.roles.judge, { pick: { reservePercent: 10, reserveResetDays: 4 } }, 'the shipped lineup stays, with the stored reserve');
  assert.deepEqual(doc.flavor, { sol: { effort: 'high' } });
});

test('the model guide names the reserve and its reset lift', () => {
  const home = makeHome({
    builder: { use: ['sol'], pick: { mode: 'ordered', reservePercent: 10 } },
    security: { use: ['fable', 'astra'], pick: { reservePercent: 5, reserveResetDays: 1 } },
    judge: { use: ['sol'], pick: { reservePercent: 0 } },
  });
  const text = guideText(loadRoles({ home }));
  assert.match(text, /below a 10% reserve \(lifted within 2 days of a reset\)/);
  assert.match(text, /- \*\*security\*\*: .*; keeps a 5% usage reserve \(lifted within 1 day of a reset\)/);
  assert.doesNotMatch(text, /- \*\*judge\*\*: .*reserve/);
});
