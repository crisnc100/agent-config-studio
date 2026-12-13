// walled.mjs <agy> <args…>: one agy call from the current folder inside the wall both runtimes ship, built by
// ask-model's own exports (agyWallProblem, agyTokenLeft, agyReadRoot, agyWallParams, agyWallCanary, agyWall, AGY_ENV,
// AGY_GEMINI_DIR) with a fresh TMPDIR and its own gemini dir in it (--gemini_dir, as a read-only call has), so the probe
// proves the configuration that runs. The args must carry --log-file. The call's temp folder is made beside that log,
// in the probe run's folder, and kept with it, so leak.mjs and subagent-verdict.mjs can read what agy wrote to its
// gemini dir (a subagent's transcript). After every call, failed ones included, it checks both places agy could have
// left its plaintext token file, the real ~/.gemini and the kept gemini dir: one in the kept dir is removed, and either
// fails the call. Exit: agy's own, or 2 when the wall refuses or a token file was found (the reason on stderr). Prints
// the read root and the gemini dir on stderr.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { AGY_ENV, AGY_GEMINI_DIR, AGY_TOKEN_FIX, SANDBOX_EXEC, agyReadRoot, agyTokenLeft, agyWall, agyWallCanary, agyWallParams, agyWallProblem } from '../../../tools/ask-model.mjs';

const [bin, ...args] = process.argv.slice(2);
const logFile = args[args.indexOf('--log-file') + 1];
function walled() {
  if (!bin || !args.includes('--log-file') || !logFile) return { error: 'usage: walled.mjs <agy> <args…> with --log-file <file>' };
  const problem = agyWallProblem();
  if (problem) return { error: problem };
  const left = agyTokenLeft();
  if (left) return { error: `${left.file} ${left.why}: ${AGY_TOKEN_FIX}` };
  const read = agyReadRoot(process.cwd());
  if (read.error) return { error: read.error };
  const callTmp = fs.mkdtempSync(path.join(path.dirname(path.resolve(logFile)), 'acs-agy-call-'));
  const p = agyWallParams({ root: read.root, callTmp, logFile, bin });
  if (p.error) return { error: p.error };
  const broken = agyWallCanary(p.params);
  if (broken) return { error: broken };
  const gemini = path.join(p.params.CALL_TMP, AGY_GEMINI_DIR);
  fs.mkdirSync(gemini);
  process.stderr.write(`walled: read root ${p.params.ROOT}\nwalled: gemini dir ${gemini}\n`);
  let r;
  try {
    r = spawnSync(SANDBOX_EXEC, agyWall(p.params, [bin, `--gemini_dir=${gemini}`, ...args]), { stdio: 'inherit', env: { ...process.env, ...AGY_ENV, TMPDIR: p.params.CALL_TMP } });
  } finally {
    const found = tokenAfter(gemini);
    if (found.length) return { error: `after the call: ${found.join('; ')}` };
  }
  return { status: r.status ?? 1 };
}
// The token files agy left: the real one (named with the fix) and the kept gemini dir's (removed here, since the call
// folder stays with the probe run).
function tokenAfter(gemini) {
  const found = [];
  const real = agyTokenLeft();
  if (real) found.push(`${real.file} ${real.why}: ${AGY_TOKEN_FIX}`);
  const file = path.join(gemini, 'antigravity-cli', 'antigravity-oauth-token');
  let there = true;
  try { fs.lstatSync(file); } catch (e) { there = e.code !== 'ENOENT'; }
  if (there) {
    let removed = 'removed from the kept call folder';
    try { fs.rmSync(file, { force: true }); } catch (e) { removed = `could not be removed (${e.code || e.message}): delete it`; }
    found.push(`${file} held agy's Google sign-in token in plain text; ${removed}`);
  }
  return found;
}
const r = walled();
if (r.error) process.stderr.write(`walled: ${r.error}\n`);
process.exitCode = r.error ? 2 : r.status;
