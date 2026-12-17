import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { tempDir } from './fixtures/cleanup.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const studio = (home, name) => path.join(home, '.agent-config-studio', name);
const write = (file, body) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body);
};
const writeJson = (file, doc) => write(file, JSON.stringify(doc));

const FAKE_USAGE_READER = `#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const home = process.env.HOME;
const mode = process.env.FAKE_USAGE_MODE || 'fresh';
const logFile = process.env.FAKE_USAGE_LOG;
if (logFile) {
  fs.appendFileSync(logFile, JSON.stringify({ argv: process.argv.slice(2), pid: process.pid }) + '\\n');
}
process.stdout.write('FAKE_READER_STDOUT_NOISE\\n');
process.stderr.write('FAKE_READER_STDERR_NOISE\\n');

if (mode === 'fail') process.exit(7);
if (mode === 'noop') process.exit(0);
if (mode === 'hang') {
  process.on('SIGTERM', () => {});
  setInterval(() => {}, 1000);
} else {
  const now = Date.now();
  const payload = process.env.FAKE_USAGE_SEATS ? JSON.parse(process.env.FAKE_USAGE_SEATS) : [];
  const seats = payload.map((s) => ({
    ...s,
    observedAt: s.observedAt ?? now,
    windows: (s.windows || []).map((w) => ({ ...w, resetsAt: w.resetsAt ?? now + 7 * 86_400_000 })),
  }));
  const dest = path.join(home, '.agent-config-studio', 'usage-snapshot.json');
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, JSON.stringify({ takenAt: now, seats }));
}
`;

function makeCheckout() {
  const dir = fs.realpathSync(tempDir('acs-pick-refresh-checkout-'));
  for (const rel of ['bin/model-id.mjs', 'lib/roles.js', 'lib/roles.default.json', 'lib/models.js', 'models.default.json', 'package.json']) {
    write(path.join(dir, rel), fs.readFileSync(path.join(ROOT, rel)));
  }
  const usageBin = path.join(dir, 'bin', 'usage.mjs');
  write(usageBin, FAKE_USAGE_READER);
  fs.chmodSync(usageBin, 0o755);
  return dir;
}

function makeHome(builder) {
  const home = fs.realpathSync(tempDir('acs-pick-refresh-home-'));
  writeJson(studio(home, 'roles.json'), { version: 2, roles: { builder } });
  return home;
}

const claudeSeat = (usedPercent, extra = {}) => ({
  vendor: 'claude',
  home: null,
  credentialSource: 'keychain',
  ok: true,
  windows: [{ kind: 'session', usedPercent }],
  ...extra,
});

const geminiSeat = (usedPercent, extra = {}) => ({
  vendor: 'gemini',
  harness: 'agy',
  ok: true,
  windows: [{ usedPercent }],
  ...extra,
});

const writeSnapshot = (home, takenAt, seats) => {
  const normalized = seats.map((s) => ({
    ...s,
    observedAt: s.observedAt ?? takenAt,
    windows: (s.windows || []).map((w) => ({ ...w, resetsAt: w.resetsAt ?? Date.now() + 7 * 86_400_000 })),
  }));
  writeJson(studio(home, 'usage-snapshot.json'), { takenAt, seats: normalized });
};

const readLog = (file) => (
  fs.existsSync(file)
    ? fs.readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line))
    : []
);

function runNode(home, argv, env = {}) {
  return spawnSync(process.execPath, argv, {
    env: { HOME: home, PATH: '/usr/bin:/bin', ...env },
    encoding: 'utf8',
    timeout: 9000,
  });
}

function runInstalled(home, argv, env = {}) {
  return spawnSync(path.join(home, '.local', 'bin', 'model-id'), argv, {
    env: { HOME: home, PATH: '/usr/bin:/bin', ...env },
    encoding: 'utf8',
    timeout: 9000,
  });
}

test('stale snapshot triggers a single refresh and applies the reserve from the fresh snapshot', () => {
  const checkout = makeCheckout();
  const home = makeHome({ use: ['opus', 'neon'], pick: { mode: 'ordered', reservePercent: 25 } });
  const log = path.join(home, 'reader.jsonl');
  const staleAt = Date.now() - 2 * 60 * 60 * 1000;
  // Stale snapshot had opus healthy; fresh reading shows opus below the 25% reserve (85% used) and neon available (20% used).
  writeSnapshot(home, staleAt, [claudeSeat(10), geminiSeat(20)]);

  const freshSeats = [claudeSeat(85), geminiSeat(20)];
  const result = runNode(home, [path.join(checkout, 'bin', 'model-id.mjs'), '--pick', 'builder', '--json'], {
    FAKE_USAGE_LOG: log,
    FAKE_USAGE_SEATS: JSON.stringify(freshSeats),
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, '');
  const out = JSON.parse(result.stdout);
  assert.equal(out.family, 'neon');
  assert.deepEqual(out.usageRefresh, { attempted: true, fresh: true });
  assert.equal(out.usage[0].family, 'opus');
  assert.equal(out.usage[0].status, 'limited');
  assert.equal(out.usage[1].family, 'neon');
  assert.equal(out.usage[1].status, 'available');
  assert.equal(out.usage[1].remainingPercent, 80);

  const calls = readLog(log);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].argv, ['--json']);
});

test('fresh snapshot skips refresh completely and omits usageRefresh', () => {
  const checkout = makeCheckout();
  const home = makeHome({ use: ['opus', 'neon'], pick: { mode: 'ordered', reservePercent: 25 } });
  const log = path.join(home, 'reader.jsonl');
  writeSnapshot(home, Date.now() - 60_000, [claudeSeat(85), geminiSeat(20)]);

  const result = runNode(home, [path.join(checkout, 'bin', 'model-id.mjs'), '--pick', 'builder', '--json'], {
    FAKE_USAGE_LOG: log,
    FAKE_USAGE_MODE: 'fail',
  });
  assert.equal(result.status, 0, result.stderr);
  const out = JSON.parse(result.stdout);
  assert.equal(out.family, 'neon');
  assert.equal(Object.hasOwn(out, 'usageRefresh'), false);
  assert.deepEqual(readLog(log), []);
});

test('missing snapshot triggers refresh and applies the reserve from the new snapshot', () => {
  const checkout = makeCheckout();
  const home = makeHome({ use: ['opus', 'neon'], pick: { mode: 'ordered', reservePercent: 25 } });
  const log = path.join(home, 'reader.jsonl');
  assert.equal(fs.existsSync(studio(home, 'usage-snapshot.json')), false);

  const freshSeats = [claudeSeat(90), geminiSeat(10)];
  const result = runNode(home, [path.join(checkout, 'bin', 'model-id.mjs'), '--pick', 'builder', '--json'], {
    FAKE_USAGE_LOG: log,
    FAKE_USAGE_SEATS: JSON.stringify(freshSeats),
  });
  assert.equal(result.status, 0, result.stderr);
  const out = JSON.parse(result.stdout);
  assert.equal(out.family, 'neon');
  assert.deepEqual(out.usageRefresh, { attempted: true, fresh: true });
  assert.equal(readLog(log).length, 1);
  assert.equal(fs.existsSync(studio(home, 'usage-snapshot.json')), true);
});

test('pick without reservePercent or with all builders excluded never triggers refresh', () => {
  const checkout = makeCheckout();
  const home = makeHome({ use: ['opus', 'neon'], pick: { mode: 'ordered' } });
  const log = path.join(home, 'reader.jsonl');

  const noReserve = runNode(home, [path.join(checkout, 'bin', 'model-id.mjs'), '--pick', 'builder', '--json'], {
    FAKE_USAGE_LOG: log,
    FAKE_USAGE_MODE: 'fail',
  });
  assert.equal(noReserve.status, 0, noReserve.stderr);
  const out1 = JSON.parse(noReserve.stdout);
  assert.equal(out1.family, 'opus');
  assert.equal(Object.hasOwn(out1, 'usageRefresh'), false);
  assert.deepEqual(readLog(log), []);

  writeJson(studio(home, 'roles.json'), {
    version: 2,
    roles: { builder: { use: ['opus'], pick: { mode: 'ordered', reservePercent: 25 } } },
  });
  const allExcluded = runNode(home, [path.join(checkout, 'bin', 'model-id.mjs'), '--pick', 'builder', '--json', '--exclude', 'opus'], {
    FAKE_USAGE_LOG: log,
    FAKE_USAGE_MODE: 'fail',
  });
  assert.equal(allExcluded.status, 2);
  const out2 = JSON.parse(allExcluded.stdout);
  assert.equal(out2.error, 'no eligible builder');
  assert.equal(Object.hasOwn(out2, 'usageRefresh'), false);
  assert.deepEqual(readLog(log), []);
});

test('reader failure still completes the pick with unknown usage and reports the failure in JSON', () => {
  const checkout = makeCheckout();
  const home = makeHome({ use: ['opus', 'neon'], pick: { mode: 'ordered', reservePercent: 25 } });
  const log = path.join(home, 'reader.jsonl');
  writeSnapshot(home, Date.now() - 2 * 60 * 60 * 1000, [claudeSeat(95), geminiSeat(10)]);

  const result = runNode(home, [path.join(checkout, 'bin', 'model-id.mjs'), '--pick', 'builder', '--json'], {
    FAKE_USAGE_LOG: log,
    FAKE_USAGE_MODE: 'fail',
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, '');
  const out = JSON.parse(result.stdout);
  assert.equal(out.family, 'opus');
  assert.deepEqual(out.usage.map((u) => u.status), ['unknown', 'unknown']);
  assert.equal(out.usageRefresh?.attempted, true);
  assert.equal(out.usageRefresh?.fresh, false);
  assert.match(out.usageRefresh?.error || '', /exited 7/);
  assert.equal(readLog(log).length, 1);
});

test('reader exiting 0 without writing a fresh snapshot reports refresh failure honestly', () => {
  const checkout = makeCheckout();
  const home = makeHome({ use: ['opus', 'neon'], pick: { mode: 'ordered', reservePercent: 25 } });
  const log = path.join(home, 'reader.jsonl');

  const result = runNode(home, [path.join(checkout, 'bin', 'model-id.mjs'), '--pick', 'builder', '--json'], {
    FAKE_USAGE_LOG: log,
    FAKE_USAGE_MODE: 'noop',
  });
  assert.equal(result.status, 0, result.stderr);
  const out = JSON.parse(result.stdout);
  assert.equal(out.family, 'opus');
  assert.deepEqual(out.usage.map((u) => u.status), ['unknown', 'unknown']);
  assert.equal(out.usageRefresh?.attempted, true);
  assert.equal(out.usageRefresh?.fresh, false);
  assert.match(out.usageRefresh?.error || '', /without writing a fresh/);
});

test('hanging reader is SIGKILLed at the timeout, pick completes, and JSON reports the timeout', () => {
  const checkout = makeCheckout();
  const home = makeHome({ use: ['opus', 'neon'], pick: { mode: 'ordered', reservePercent: 25 } });
  const log = path.join(home, 'reader.jsonl');

  const start = Date.now();
  const result = runNode(home, [path.join(checkout, 'bin', 'model-id.mjs'), '--pick', 'builder', '--json'], {
    FAKE_USAGE_LOG: log,
    FAKE_USAGE_MODE: 'hang',
    MODEL_ID_USAGE_REFRESH_TIMEOUT_MS: '400',
  });
  const elapsed = Date.now() - start;
  assert.equal(result.status, 0, result.error?.message || result.stderr);
  assert.ok(elapsed < 5000, `expected timeout promptly, took ${elapsed}ms`);

  const out = JSON.parse(result.stdout);
  assert.equal(out.family, 'opus');
  assert.deepEqual(out.usage.map((u) => u.status), ['unknown', 'unknown']);
  assert.equal(out.usageRefresh?.attempted, true);
  assert.equal(out.usageRefresh?.fresh, false);
  assert.match(out.usageRefresh?.error || '', /timed out after/);

  const calls = readLog(log);
  assert.equal(calls.length, 1);
  assert.throws(() => process.kill(calls[0].pid, 0), { code: 'ESRCH' });
});

test('installed resolver refreshes through the recorded checkout, survives re-install, and reports cleanly when the checkout is gone', () => {
  const checkout = makeCheckout();
  const home = makeHome({ use: ['opus', 'neon'], pick: { mode: 'ordered', reservePercent: 25 } });
  const log = path.join(home, 'reader.jsonl');

  const install = runNode(home, [path.join(checkout, 'bin', 'model-id.mjs'), '--install']);
  assert.equal(install.status, 0, install.stderr);
  const sourceMeta = JSON.parse(fs.readFileSync(studio(home, path.join('resolver', 'usage-source.json')), 'utf8'));
  assert.equal(sourceMeta.checkout, checkout);

  // Installed copy refreshes stale/missing snapshot via the recorded checkout.
  const first = runInstalled(home, ['--pick', 'builder', '--json'], {
    FAKE_USAGE_LOG: log,
    FAKE_USAGE_SEATS: JSON.stringify([claudeSeat(90), geminiSeat(15)]),
  });
  assert.equal(first.status, 0, first.stderr);
  const out1 = JSON.parse(first.stdout);
  assert.equal(out1.family, 'neon');
  assert.deepEqual(out1.usageRefresh, { attempted: true, fresh: true });
  assert.equal(readLog(log).length, 1);

  // Re-running --install from the installed copy preserves usage-source.json.
  const reinstall = runNode(home, [studio(home, path.join('resolver', 'bin', 'model-id.mjs')), '--install']);
  assert.equal(reinstall.status, 0, reinstall.stderr);
  const sourceAfter = JSON.parse(fs.readFileSync(studio(home, path.join('resolver', 'usage-source.json')), 'utf8'));
  assert.equal(sourceAfter.checkout, checkout);

  // Removing the recorded checkout causes a clear failure reason and completes the pick as today.
  fs.rmSync(checkout, { recursive: true, force: true });
  fs.unlinkSync(studio(home, 'usage-snapshot.json'));
  const missing = runInstalled(home, ['--pick', 'builder', '--json'], {
    FAKE_USAGE_LOG: log,
  });
  assert.equal(missing.status, 0, missing.stderr);
  const out2 = JSON.parse(missing.stdout);
  assert.equal(out2.family, 'opus');
  assert.deepEqual(out2.usage.map((u) => u.status), ['unknown', 'unknown']);
  assert.equal(out2.usageRefresh?.attempted, true);
  assert.equal(out2.usageRefresh?.fresh, false);
  assert.match(out2.usageRefresh?.error || '', /usage reader not found.*acs install-model-id/);
  assert.equal(readLog(log).length, 1);
});

test('stale refresh that finds all builders below reserve still includes usageRefresh in the error JSON', () => {
  const checkout = makeCheckout();
  const home = makeHome({ use: ['opus', 'neon'], pick: { mode: 'ordered', reservePercent: 25 } });
  const result = runNode(home, [path.join(checkout, 'bin', 'model-id.mjs'), '--pick', 'builder', '--json'], {
    FAKE_USAGE_SEATS: JSON.stringify([claudeSeat(90), geminiSeat(80)]),
  });
  assert.equal(result.status, 2);
  const out = JSON.parse(result.stdout);
  assert.equal(out.error, 'no eligible builder');
  assert.deepEqual(out.eligible, []);
  assert.deepEqual(out.usageRefresh, { attempted: true, fresh: true });
});
