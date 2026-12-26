/**
 * tests/run.mjs --jobs N, against fixture trees: files run side by side but
 * the log reads as a serial run (each file's output whole, in list order);
 * a failure starts nothing new, lets running files finish and print, names
 * the files not run, and exits with the first failing file's code in list
 * order; a `serial` file runs alone, before the files that share; a bad N is
 * refused before anything runs; and without --jobs (or with --jobs 1) a
 * file's output still reaches the terminal while it runs.
 *
 * Fixture files log start and end times to SUITE_LOG, so overlap is proven
 * from timestamps, not assumed from wall time. Where a check needs one file
 * to outlast another's start, the long one sleeps 1.5 s or more: a loaded
 * 2-core CI runner can take hundreds of ms to start a node child.
 *
 * Node 20.0.0 runs this in CI: no API newer than that.
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tempDir } from './fixtures/cleanup.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const RUNNER = path.join(HERE, 'run.mjs');

let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ok   ${name}`); }
  else { fail++; console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`); }
};

function tree(files) {
  const root = tempDir('acs-run-jobs-');
  for (const [rel, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), body);
  }
  return root;
}

/** A fixture test: logs its start, prints to stdout and stderr, sleeps, logs its end, exits. */
const FILE = (name, { ms = 0, code = 0, extra = '' } = {}) => `import fs from 'node:fs';
const log = (what) => fs.appendFileSync(process.env.SUITE_LOG, '${name} ' + what + ' ' + Date.now() + '\\n');
log('start');
console.log('${name}: out 1');
console.error('${name}: err');
${extra}
setTimeout(() => { console.log('${name}: out 2'); log('end'); process.exit(${code}); }, ${ms});
`;

function run(suite, files, args, extraEnv = {}) {
  const root = tree({ 'tests/SUITE': suite, ...files });
  const log = path.join(root, 'log.txt');
  const r = spawnSync(process.execPath, [RUNNER, '--root', root, ...args], { encoding: 'utf8', env: { ...process.env, SUITE_LOG: log, ...extraEnv }, maxBuffer: 64 * 1024 * 1024 });
  const t = {};
  for (const l of (fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '').split('\n').filter(Boolean)) {
    const [name, what, ms] = l.split(' ');
    (t[name] ||= {})[what] = Number(ms);
  }
  return { root, status: r.status, out: r.stdout + r.stderr, stdout: r.stdout, t, started: Object.keys(t) };
}
const overlap = (a, b) => a.start < b.end && b.start < a.end;
/** The runner's lines for one file: its header through its ok/FAIL line. */
const block = (out, f) => {
  const m = out.match(new RegExp(`=== tests/${f}\\.mjs \\(\\d+/\\d+\\)\\n([\\s\\S]*?)=== (ok |FAIL) +tests/${f}\\.mjs`));
  return m ? m[1] : null;
};

console.log('\nrun.mjs --jobs: output in list order');
{
  const suite = ['tests/a.mjs ci:g', 'tests/b.mjs ci:g', 'tests/c.mjs ci:g', ''].join('\n');
  const r = run(suite, { 'tests/a.mjs': FILE('a', { ms: 2000 }), 'tests/b.mjs': FILE('b'), 'tests/c.mjs': FILE('c', { ms: 300 }) }, ['g', '--jobs', '3']);
  // A serial run would start b and c only after a ended. b is instant, so it may end before a's slower start.
  ok('the files ran at once (b and c started and ended before a ended)', r.status === 0 && r.t.a && r.t.b && r.t.c
    && r.t.b.start < r.t.a.end && r.t.c.start < r.t.a.end && r.t.b.end < r.t.a.end && r.t.c.end < r.t.a.end, `${r.status} ${JSON.stringify(r.t)}\n${r.out}`);
  const heads = [...r.stdout.matchAll(/=== (tests\/\w\.mjs) \((\d+)\/3\)/g)].map((m) => `${m[1]}:${m[2]}`);
  ok('each file\'s header is printed in list order with its list position', heads.join() === 'tests/a.mjs:1,tests/b.mjs:2,tests/c.mjs:3', heads.join());
  const blocks = ['a', 'b', 'c'].map((f) => block(r.stdout, f));
  ok('each file\'s stdout and stderr is printed whole, inside its own block', blocks.every((b, i) => {
    const n = 'abc'[i];
    return b !== null && b.includes(`${n}: out 1`) && b.includes(`${n}: err`) && b.includes(`${n}: out 2`)
      && !'abc'.replace(n, '').split('').some((o) => b.includes(`${o}: out`));
  }), r.stdout);
  ok('a per-file seconds line for each, and the total', (r.stdout.match(/=== ok {3}tests\/\w\.mjs: \d+\.\d+s/g) || []).length === 3
    && /=== g: 3 file\(s\) passed in \d+\.\d+s/.test(r.stdout), r.stdout);
}
{
  const chatty = `process.stdout.write('x'.repeat(4 * 1024 * 1024) + '\\n');`;
  const suite = ['tests/a.mjs ci:g', 'tests/b.mjs ci:g', ''].join('\n');
  const r = run(suite, { 'tests/a.mjs': FILE('a', { ms: 300 }), 'tests/b.mjs': FILE('b', { extra: chatty }) }, ['g', '--jobs', '2']);
  const b = block(r.stdout, 'b') || '';
  ok('a chatty file\'s output (4 MiB) is printed in full, after the file before it', r.status === 0 && b.includes('x'.repeat(4 * 1024 * 1024))
    && r.stdout.indexOf('a: out 2') < r.stdout.indexOf('b: out 1'), `${r.status} ${r.stdout.length} bytes`);
}

console.log('\nrun.mjs --jobs: the stop rule');
{
  const suite = ['tests/a.mjs ci:g', 'tests/b.mjs ci:g', 'tests/c.mjs ci:g', 'tests/d.mjs ci:g', 'tests/e.mjs ci:g', ''].join('\n');
  const r = run(suite, {
    'tests/a.mjs': FILE('a', { ms: 2500 }), 'tests/b.mjs': FILE('b', { code: 5 }), 'tests/c.mjs': FILE('c', { ms: 2000 }),
    'tests/d.mjs': FILE('d'), 'tests/e.mjs': FILE('e'),
  }, ['g', '--jobs', '3']);
  ok('a failure starts no new file (d and e never ran)', r.started.sort().join() === 'a,b,c', JSON.stringify(r.t));
  ok('the files already running finish and print', r.t.a?.end && r.t.c?.end && /a: out 2/.test(r.stdout) && /c: out 2/.test(r.stdout)
    && /=== ok {3}tests\/a\.mjs/.test(r.stdout) && /=== ok {3}tests\/c\.mjs/.test(r.stdout), r.out);
  ok('it exits with the failing file\'s code, says so, and names the files not run', r.status === 5 && /FAIL tests\/b\.mjs: exit 5/.test(r.out)
    && /not run: tests\/d\.mjs, tests\/e\.mjs/.test(r.out), `${r.status}\n${r.out}`);
}
{
  const suite = ['tests/a.mjs ci:g', 'tests/b.mjs ci:g', ''].join('\n');
  const r = run(suite, { 'tests/a.mjs': FILE('a', { ms: 2000, code: 3 }), 'tests/b.mjs': FILE('b', { code: 4 }) }, ['g', '--jobs', '2']);
  ok('two failures: the exit code is the first failing file in list order, not the first to fail in time', r.status === 3
    && r.t.b?.end < r.t.a?.end && /FAIL tests\/a\.mjs: exit 3/.test(r.out) && /FAIL tests\/b\.mjs: exit 4/.test(r.out), `${r.status} ${JSON.stringify(r.t)}\n${r.out}`);
}

console.log('\nrun.mjs --jobs: serial files');
{
  const suite = ['tests/s.mjs ci:g serial # fixed port', 'tests/a.mjs ci:g', 'tests/t.mjs local serial # wall clock', 'tests/b.mjs ci:g', 'tests/u.mjs ci:g serial # shared name', ''].join('\n');
  const files = { 'tests/s.mjs': FILE('s', { ms: 150 }), 'tests/a.mjs': FILE('a', { ms: 1500 }), 'tests/t.mjs': FILE('t'), 'tests/b.mjs': FILE('b', { ms: 1500 }), 'tests/u.mjs': FILE('u', { ms: 150 }) };
  const r = run(suite, files, ['g', '--jobs', '4']);
  const { s, a, b, u } = r.t;
  ok('the files that share ran at once', r.status === 0 && a && b && overlap(a, b), `${r.status} ${JSON.stringify(r.t)}\n${r.out}`);
  ok('each serial file ran alone, before the files that share, one after the other', s && u && Math.min(a.start, b.start) >= Math.max(s.end, u.end)
    && !overlap(s, u), JSON.stringify(r.t));
  const heads = [...r.stdout.matchAll(/=== (tests\/\w\.mjs) \(/g)].map((m) => m[1]);
  ok('the log follows run order: the serial files, then the shared ones, each in list order', heads.join() === 'tests/s.mjs,tests/u.mjs,tests/a.mjs,tests/b.mjs', heads.join());

  const listed = run(suite, files, ['g', '--list', '--jobs', '4']);
  ok('--list keeps list order and runs nothing', listed.status === 0 && listed.started.length === 0
    && listed.stdout.trim().split('\n').join() === 'tests/s.mjs,tests/a.mjs,tests/b.mjs,tests/u.mjs', listed.out);

  const plain = run(suite, files, ['g']);
  ok('without --jobs, serial changes nothing: list order, one at a time', plain.status === 0
    && ['s', 'a', 'b', 'u'].every((n, i, all) => i === 0 || plain.t[n].start >= plain.t[all[i - 1]].end), JSON.stringify(plain.t));
}
{
  const suite = ['tests/a.mjs ci:g', 'tests/s.mjs ci:g serial # port', 'tests/b.mjs ci:g', ''].join('\n');
  const r = run(suite, { 'tests/a.mjs': FILE('a'), 'tests/s.mjs': FILE('s', { code: 6 }), 'tests/b.mjs': FILE('b') }, ['g', '--jobs', '2']);
  ok('a failing serial file leaves the shared files not run, and names them', r.status === 6 && !r.t.a && !r.t.b
    && /not run: tests\/a\.mjs, tests\/b\.mjs/.test(r.out), `${r.status}\n${r.out}`);
}
{
  const files = { 'tests/a.mjs': FILE('a') };
  for (const [name, line] of [['a manual line', 'tests/a.mjs manual serial # by hand'], ['a helper line', 'tests/a.mjs helper serial # module']]) {
    const r = run(`tests/x.mjs ci:g\n${line}\n`, { ...files, 'tests/x.mjs': FILE('x') }, ['g', '--jobs', '2']);
    ok(`serial on ${name} is a malformed list, refused before anything runs`, r.status === 2 && r.started.length === 0
      && /malformed[\s\S]*serial/.test(r.out), `${r.status}\n${r.out}`);
  }
}

console.log('\nrun.mjs --jobs: a failed run delivers all its output to a slow reader');
/**
 * The runner's stdout is a pipe nobody reads until the runner exits or 3 s
 * pass. The not-run line names thousands of files (about 159 KB). Where
 * that is more than the pipe holds (macOS), a runner that calls
 * process.exit() with output still queued loses its tail. Where the pipe
 * holds it all (Linux's larger socket buffer), exiting early loses nothing.
 * So the check is what arrives, never whether the runner is still alive.
 */
{
  const names = Array.from({ length: 3000 }, (_, i) => `tests/n${String(i).padStart(4, '0')}-a-long-enough-name-to-fill-the-pipe.mjs`);
  const files = { 'tests/a.mjs': FILE('a', { code: 9 }) };
  for (const n of names) files[n] = '';
  const root = tree({ 'tests/SUITE': ['tests/a.mjs ci:g', ...names.map((n) => `${n} ci:g`), ''].join('\n'), ...files });
  const child = spawn(process.execPath, [RUNNER, '--root', root, 'g', '--jobs', '2'], { env: { ...process.env, SUITE_LOG: path.join(root, 'log.txt') }, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.pause();
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { out += d; });
  const exited = new Promise((res) => child.once('exit', (code) => res(code)));
  await Promise.race([exited, new Promise((res) => setTimeout(res, 3000))]);
  child.stdout.resume();
  const guard = setTimeout(() => child.kill('SIGKILL'), 15000);
  const code = await exited;
  await new Promise((res) => (child.stdout.readableEnded ? res() : child.stdout.once('end', res)));
  clearTimeout(guard);
  // With --jobs 2 a few of the empty files run beside the failing one; the not-run line names the rest.
  const notRun = out.match(/=== (\d+) file\(s\) not run: (.*)\n/);
  const count = Number(notRun?.[1]);
  ok('the whole not-run list and the closing line arrive, and it ends on its own with the failing file\'s code', code === 9
    && count > 2900 && notRun[2] === names.slice(names.length - count).join(', ') && /first failing file in list order: tests\/a\.mjs \(exit 9\)\n$/.test(out), `${code} ${out.length} chars, tail ${JSON.stringify(out.slice(-200))}`);
}

console.log('\nrun.mjs --jobs: a bad N');
{
  const suite = 'tests/a.mjs ci:g\n';
  for (const bad of [['0'], ['-1'], ['1.5'], ['two'], ['01'], []]) {
    const r = run(suite, { 'tests/a.mjs': FILE('a') }, ['g', '--jobs', ...bad]);
    ok(`--jobs ${bad[0] ?? '(nothing)'} is refused with exit 2, before anything runs`, r.status === 2 && r.started.length === 0
      && /--jobs needs a positive whole number/.test(r.out), `${r.status}\n${r.out}`);
  }
}

console.log('\nrun.mjs without --jobs: output is live');
/**
 * The fixture prints, then waits for a file the test writes only after it
 * has read that print from the runner's stdout. A runner that held the
 * output until the file ended would deadlock, and the 10 s guard fails it.
 */
async function liveRun(args) {
  const root = tree({
    'tests/SUITE': 'tests/w.mjs ci:g\n',
    'tests/w.mjs': `import fs from 'node:fs';\nconsole.log('w: waiting');\nconst t = setInterval(() => { if (fs.existsSync(process.env.RELEASE)) { clearInterval(t); console.log('w: released'); } }, 20);\n`,
  });
  const release = path.join(root, 'release');
  const child = spawn(process.execPath, [RUNNER, '--root', root, ...args], { env: { ...process.env, RELEASE: release }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', (d) => { out += d; if (out.includes('w: waiting')) fs.writeFileSync(release, ''); });
  child.stderr.on('data', (d) => { out += d; });
  const guard = setTimeout(() => child.kill('SIGKILL'), 10000);
  const code = await new Promise((res) => child.on('close', (c) => res(c)));
  clearTimeout(guard);
  return { code, out };
}
for (const args of [['g'], ['g', '--jobs', '1']]) {
  const r = await liveRun(args);
  ok(`node tests/run.mjs ${args.join(' ')}: a file's output reaches stdout while it runs`, r.code === 0 && /w: released/.test(r.out), `${r.code}\n${r.out}`);
}

console.log('\nrun.mjs: a file past its time limit is stopped with its children; stdin is never waited on');
{
  const gone = (pid) => { try { process.kill(pid, 0); return false; } catch (e) { return e.code === 'ESRCH'; } };
  // The hung file starts a grandchild that would outlive it, as a server or a CLI child does.
  const hung = `import fs from 'node:fs';
import { spawn } from 'node:child_process';
const kid = spawn('sleep', ['60'], { stdio: 'ignore' });
fs.writeFileSync(process.env.KID_PID, String(kid.pid));
console.log('hung: started');
setTimeout(() => {}, 60000);
`;
  for (const [args, env] of [[['g', '--file-timeout', '1'], {}], [['g', '--jobs', '2'], { ACS_TEST_FILE_TIMEOUT: '1' }]]) {
    const kidPid = path.join(tempDir('acs-run-kid-'), 'kid.pid');
    const suite = ['tests/hung.mjs ci:g', 'tests/after.mjs ci:g', ''].join('\n');
    const t0 = Date.now();
    const r = run(suite, { 'tests/hung.mjs': hung, 'tests/after.mjs': FILE('after', { ms: 3000 }) }, args, { KID_PID: kidPid, ...env });
    const secs = (Date.now() - t0) / 1000;
    const pid = fs.existsSync(kidPid) ? Number(fs.readFileSync(kidPid, 'utf8')) : 0;
    ok(`node tests/run.mjs ${args.join(' ')}: a file past its limit fails the run, named with the limit`, r.status !== 0 && secs < 20
      && /=== FAIL tests\/hung\.mjs: timed out after 1 s/.test(r.out) && /hung: started/.test(r.out), `${r.status} ${secs}s\n${r.out}`);
    ok(`node tests/run.mjs ${args.join(' ')}: the child the hung file started is stopped too`, pid > 0 && gone(pid), `pid ${pid}`);
  }
  {
    const r = run('tests/a.mjs ci:g\n', { 'tests/a.mjs': FILE('a') }, ['g', '--file-timeout', 'soon']);
    ok('a --file-timeout that is not a positive number of seconds is refused', r.status === 2 && /--file-timeout needs a positive number of seconds/.test(r.out), `${r.status}\n${r.out}`);
  }
  // A stopped runner must not leave a test behind, even one that ignores SIGTERM in a group of its own.
  const stubborn = `import fs from 'node:fs';
process.on('SIGTERM', () => {});
fs.writeFileSync(process.env.KID_PID, String(process.pid));
setInterval(() => {}, 1000);
`;
  for (const args of [['g'], ['g', '--jobs', '2']]) {
    const root = tree({ 'tests/SUITE': 'tests/stubborn.mjs ci:g\n', 'tests/stubborn.mjs': stubborn });
    const kidPid = path.join(root, 'kid.pid');
    const child = spawn(process.execPath, [RUNNER, '--root', root, ...args], { env: { ...process.env, KID_PID: kidPid }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    const guard = setTimeout(() => child.kill('SIGKILL'), 20000);
    const started = setInterval(() => { if (fs.existsSync(kidPid) && fs.readFileSync(kidPid, 'utf8')) { clearInterval(started); child.kill('SIGTERM'); } }, 50);
    // 'exit', not 'close': in a serial run a surviving test holds the runner's stdout pipe open.
    const code = await new Promise((res) => child.on('exit', (c, sig) => res(c ?? sig)));
    clearTimeout(guard);
    clearInterval(started);
    child.stdout.destroy();
    child.stderr.destroy();
    const pid = fs.existsSync(kidPid) ? Number(fs.readFileSync(kidPid, 'utf8')) : 0;
    const alive = pid > 0 && !gone(pid);
    if (alive) { try { process.kill(pid, 'SIGKILL'); } catch {} }
    ok(`node tests/run.mjs ${args.join(' ')}: SIGTERM on the runner stops a test that ignores SIGTERM before the runner exits`, code === 143 && pid > 0 && !alive, `exit ${code}, pid ${pid}${alive ? ' still running' : ''}\n${out}`);
  }
  // The runner's own stdin stays open and silent, as a terminal's does: a file that reads it must still finish.
  const reader = `process.stdin.resume();\nprocess.stdin.on('end', () => { console.log('reader: saw end'); process.exit(0); });\n`;
  for (const args of [['g'], ['g', '--jobs', '2']]) {
    const root = tree({ 'tests/SUITE': 'tests/reader.mjs ci:g\n', 'tests/reader.mjs': reader });
    const child = spawn(process.execPath, [RUNNER, '--root', root, ...args], { stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    const guard = setTimeout(() => child.kill('SIGKILL'), 15000);
    const code = await new Promise((res) => child.on('close', (c) => res(c)));
    clearTimeout(guard);
    ok(`node tests/run.mjs ${args.join(' ')}: a file that reads stdin finishes instead of waiting on the runner's`, code === 0 && /reader: saw end/.test(out), `${code}\n${out}`);
  }
}

console.log('\nrun.mjs decoy HOME: negative control and isolation');
{
  const homeLog = path.join(tempDir('acs-decoy-check-'), 'homes.txt');
  const recordHome = (tag) => `fs.appendFileSync(process.env.HOME_LOG, '${tag} ' + process.env.HOME + '\\n');`;
  const leakNested = `${recordHome('leaker')} fs.mkdirSync(process.env.HOME + '/.agent-config-studio', { recursive: true }); fs.writeFileSync(process.env.HOME + '/.agent-config-studio/leak.txt', 'oops');`;
  const suite = ['tests/leaker.mjs ci:g', 'tests/after.mjs ci:g', ''].join('\n');
  const r = run(suite, { 'tests/leaker.mjs': FILE('leaker', { extra: leakNested }), 'tests/after.mjs': FILE('after') }, ['g'], { HOME_LOG: homeLog });
  const leakerHome = fs.readFileSync(homeLog, 'utf8').trim().split(' ').slice(1).join(' ');
  ok('a fixture that writes into $HOME turns a serial group run red, naming the file and path', r.status === 1
    && /=== FAIL tests\/leaker\.mjs: wrote to decoy HOME after [\d.]+s: \.agent-config-studio\/leak\.txt/.test(r.out)
    && !r.t.after && /1 file\(s\) not run/.test(r.out), `${r.status}\n${r.out}`);
  ok('the decoy HOME is removed after the leaking file exits', Boolean(leakerHome) && !fs.existsSync(leakerHome), leakerHome);
}
{
  const homeLog = path.join(tempDir('acs-decoy-check-'), 'homes.txt');
  const recordHome = (tag) => `fs.appendFileSync(process.env.HOME_LOG, '${tag} ' + process.env.HOME + '\\n');`;
  const leakFile = `${recordHome('leaker')} fs.writeFileSync(process.env.HOME + '/.leaked', 'x');`;
  const suite = ['tests/clean.mjs ci:g', 'tests/leaker.mjs ci:g', 'tests/after.mjs ci:g', ''].join('\n');
  const r = run(suite, {
    'tests/clean.mjs': FILE('clean', { ms: 300, extra: recordHome('clean') }),
    'tests/leaker.mjs': FILE('leaker', { extra: leakFile }),
    'tests/after.mjs': FILE('after'),
  }, ['g', '--jobs', '2'], { HOME_LOG: homeLog });
  const homes = Object.fromEntries(fs.readFileSync(homeLog, 'utf8').trim().split('\n').map((l) => {
    const i = l.indexOf(' ');
    return [l.slice(0, i), l.slice(i + 1)];
  }));
  ok('under --jobs N, a fixture that writes into $HOME turns the run red, naming the file and path', r.status === 1
    && /=== ok {3}tests\/clean\.mjs:/.test(r.out)
    && /=== FAIL tests\/leaker\.mjs: wrote to decoy HOME after [\d.]+s: \.leaked/.test(r.out)
    && /first failing file in list order: tests\/leaker\.mjs \(exit 1\)/.test(r.out), `${r.status}\n${r.out}`);
  ok('each file gets its own decoy HOME and both are removed after exit', Boolean(homes.clean) && Boolean(homes.leaker)
    && homes.clean !== homes.leaker && !fs.existsSync(homes.clean) && !fs.existsSync(homes.leaker), JSON.stringify(homes));
}
{
  const suite = 'tests/dirleak.mjs ci:g\n';
  const r = run(suite, {
    'tests/dirleak.mjs': FILE('dirleak', { extra: `fs.mkdirSync(process.env.HOME + '/.empty-dir');` }),
  }, ['g']);
  ok('an empty directory left in the decoy HOME also turns the run red', r.status === 1
    && /=== FAIL tests\/dirleak\.mjs: wrote to decoy HOME after [\d.]+s: \.empty-dir\//.test(r.out), `${r.status}\n${r.out}`);
}
{
  const checkIsolation = `
    const vars = ['CODEX_HOME', 'GROK_HOME', 'CLAUDE_CONFIG_DIR', 'ZDOTDIR', 'WT_HOME'];
    const left = vars.filter((k) => process.env[k] !== undefined);
    if (left.length) { console.error('vars kept:', left.join(',')); process.exit(11); }
    if (process.env.HOME === process.env.PARENT_HOME) { console.error('HOME not isolated'); process.exit(12); }
    if (fs.readdirSync(process.env.HOME).length !== 0) { console.error('HOME not empty'); process.exit(13); }
  `;
  const env = {
    PARENT_HOME: process.env.HOME,
    CODEX_HOME: '/tmp/fake-codex',
    GROK_HOME: '/tmp/fake-grok',
    CLAUDE_CONFIG_DIR: '/tmp/fake-claude',
    ZDOTDIR: '/tmp/fake-zsh',
    WT_HOME: '/tmp/fake-wt',
  };
  for (const args of [['g'], ['g', '--jobs', '2']]) {
    const r = run('tests/iso.mjs ci:g\n', { 'tests/iso.mjs': FILE('iso', { extra: checkIsolation }) }, args, env);
    ok(`node tests/run.mjs ${args.join(' ')}: fresh empty decoy HOME with override vars unset`, r.status === 0, `${r.status}\n${r.out}`);
  }
}
{
  const fakeHome = fs.realpathSync(tempDir('acs-local-home-'));
  const checkLocal = `if (process.env.HOME !== process.env.EXPECT_HOME) { console.error('HOME changed:', process.env.HOME); process.exit(14); }`;
  const r = run('tests/loc.mjs local # needs home\n', { 'tests/loc.mjs': FILE('loc', { extra: checkLocal }) }, ['--local'], { HOME: fakeHome, EXPECT_HOME: fakeHome });
  ok('node tests/run.mjs --local leaves HOME unchanged', r.status === 0, `${r.status}\n${r.out}`);
}
{
  const root = tree({
    'tests/SUITE': 'tests/suite-env.mjs ci:offline ci:g\n',
    'tests/suite-env.mjs': "console.log('suite=' + JSON.stringify(process.env.ACS_SUITE));",
  });
  for (const [pick, input, expected] of [
    ['offline', undefined, 'offline'],
    ['offline', '', 'offline'],
    ['offline', 'live', 'live'],
    ['--local', undefined, undefined],
    ['g', undefined, undefined],
  ]) {
    const env = { ...process.env };
    delete env.ACS_SUITE;
    if (input !== undefined) env.ACS_SUITE = input;
    for (const args of [[pick], [pick, '--jobs', '2']]) {
      const r = spawnSync(process.execPath, [RUNNER, '--root', root, ...args], { encoding: 'utf8', env });
      ok(`${args.join(' ')}: ACS_SUITE ${JSON.stringify(input)} → ${JSON.stringify(expected)}`,
        r.status === 0 && r.stdout.split('\n').includes('suite=' + JSON.stringify(expected)), r.stdout + r.stderr);
    }
  }
}
{
  const checkBuilder = `if (process.env.ACS_BUILDER !== undefined) { console.error('ACS_BUILDER reached the test:', process.env.ACS_BUILDER); process.exit(15); }`;
  for (const [suite, args] of [['tests/b.mjs ci:g\n', ['g']], ['tests/b.mjs ci:g\n', ['g', '--jobs', '2']], ['tests/b.mjs local # needs home\n', ['--local']]]) {
    const r = run(suite, { 'tests/b.mjs': FILE('b', { extra: checkBuilder }) }, args, { ACS_BUILDER: '1' });
    ok(`node tests/run.mjs ${args.join(' ')} unsets ACS_BUILDER in each test`, r.status === 0, `${r.status}\n${r.out}`);
  }
}

console.log('\nrun.mjs real-home observation: errors stay notes and never change exit status');
{
  const fakeRealHome = fs.realpathSync(tempDir('acs-obs-home-'));
  const flaky = path.join(fakeRealHome, '.agent-config-studio', 'flaky.tmp');
  fs.mkdirSync(path.dirname(flaky), { recursive: true });
  fs.writeFileSync(flaky, 'transient');
  const faultScript = path.join(tempDir('acs-obs-fault-'), 'fault.cjs');
  fs.writeFileSync(faultScript, `
const fs = require('node:fs');
const target = process.env.FAULT_FILE;
const onCall = Number(process.env.FAULT_CALL || '2');
let seen = 0;
const orig = fs.readFileSync;
fs.readFileSync = function patchedReadFileSync(p, ...rest) {
  if (p === target && ++seen === onCall) {
    const err = new Error('ENOENT: no such file or directory, open ' + p);
    err.code = 'ENOENT';
    throw err;
  }
  return orig.call(this, p, ...rest);
};
`);
  const runWithFault = (files, args, faultCall) => {
    const root = tree({ 'tests/SUITE': 'tests/a.mjs ci:g\n', ...files });
    const log = path.join(root, 'log.txt');
    const r = spawnSync(process.execPath, ['--require', faultScript, RUNNER, '--root', root, ...args], {
      encoding: 'utf8',
      env: { ...process.env, HOME: fakeRealHome, SUITE_LOG: log, FAULT_FILE: flaky, FAULT_CALL: String(faultCall) },
      maxBuffer: 64 * 1024 * 1024,
    });
    return { status: r.status, out: r.stdout + r.stderr };
  };

  for (const args of [['g'], ['g', '--jobs', '2']]) {
    const r = runWithFault({ 'tests/a.mjs': FILE('a') }, args, 2);
    ok(`node tests/run.mjs ${args.join(' ')}: after-snapshot ENOENT stays a note and exits 0`,
       r.status === 0 && /=== real-home note/.test(r.out) && /after-snapshot error: ENOENT/.test(r.out),
       `${r.status}\n${r.out}`);
  }
  {
    const r = runWithFault({ 'tests/a.mjs': FILE('a', { code: 7 }) }, ['g'], 2);
    ok('after-snapshot ENOENT preserves a failing test exit code and still prints the note',
       r.status === 7 && /=== real-home note/.test(r.out) && /after-snapshot error: ENOENT/.test(r.out),
       `${r.status}\n${r.out}`);
  }
  {
    const r = runWithFault({ 'tests/a.mjs': FILE('a') }, ['g'], 1);
    ok('before-snapshot ENOENT stays a note and exits 0',
       r.status === 0 && /=== real-home note/.test(r.out) && /before-snapshot error: ENOENT/.test(r.out),
       `${r.status}\n${r.out}`);
  }
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
