import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { tempDir } from './fixtures/cleanup.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const goal = 'eval fields';

function snippet(harness, prefix) {
  const doc = readFileSync(join(root, 'packs/build/skills', harness, 'build/launch.md'), 'utf8');
  const matches = [...doc.matchAll(/^```bash\n([\s\S]*?)\n^```$/gm)]
    .map(m => m[1]).filter(block => block.startsWith(prefix));
  assert.equal(matches.length, 1, prefix);
  return matches[0];
}

function run(shell, body, vars) {
  const script = `
    ask-model() { printf '%s\\0' "$@"; }
    claude() { sleep 0.05; }
    ${body}`;
  const env = {
    PATH: '/usr/bin:/bin', BUILDER: 'opus', BUILDER_ID: 'fixture', EFFORT: 'medium',
    BRIEF_FILE: join(root, 'tests/build-eval-fields.mjs'),
    HEAD_BEFORE: 'HEAD', OUTCOME: 'completed', ...vars,
  };
  if (body.startsWith('RESUME_FLAG=')) env.PHASE_RESULT = join(tempDir('acs-eval-phase-'), 'result');
  const stdout = execFileSync(shell, ['-euo', 'pipefail', '-c', script], { cwd: root, env, encoding: 'utf8' });
  const output = stdout + (env.PHASE_RESULT ? readFileSync(env.PHASE_RESULT, 'utf8') : '');
  return output.split('\0').slice(0, -1);
}

for (const harness of ['claude', 'codex']) {
  const record = snippet(harness, 'BUILD_CWD=${');
  const agy = snippet(harness, 'WORKTREE=');
  const routes = harness === 'claude'
    ? [record, agy, snippet(harness, 'RESUME_FLAG=')]
    : [record, agy, ['CLAUDE_BASH_RULES=', 'if [ "${#CLAUDE', 'BUILD_CWD=$(git'].map(p => snippet(harness, p)).join('\n')];

  for (const shell of ['/bin/bash', '/bin/zsh'].filter(existsSync)) {
    test(`${harness} in strict ${shell}: each route forwards only supplied fields and measured time`, () => {
      for (const body of routes) {
        const timed = body.startsWith('CLAUDE_BASH_RULES=');
        const resume = body.startsWith('RESUME_FLAG=');
        const stage = resume ? 'resume' : timed ? 'polish' : body === record ? 'fix' : 'phase';
        for (const vars of [
          {}, { BUILD_GOAL: '', BUILD_STAGE: '', DURATION_MS: '' },
          { BUILD_GOAL: goal }, { BUILD_STAGE: stage },
          { BUILD_GOAL: goal, BUILD_STAGE: stage, DURATION_MS: '987654', ...(resume && { THREAD_ID: 'saved' }) },
        ]) {
          const args = run(shell, body, vars);
          const recording = timed || body === record;
          assert.equal(args.filter(a => a === (recording ? '--record-build' : '--build')).length, 1);
          const fields = args.flatMap((a, i) => ['--goal', '--stage', '--duration-ms', '--resume'].includes(a) ? [a, args[i + 1]] : []);
          const expected = [];
          if (vars.BUILD_GOAL) expected.push('--goal', goal);
          if (vars.BUILD_STAGE) expected.push('--stage', stage);
          if (timed) {
            const duration = args[args.indexOf('--duration-ms') + 1];
            assert.match(duration, /^\d+$/);
            assert.ok(Number(duration) >= 50 && duration !== vars.DURATION_MS);
            expected.push('--duration-ms', duration);
          } else if (recording && vars.DURATION_MS) expected.push('--duration-ms', vars.DURATION_MS);
          if (vars.THREAD_ID) expected.push('--resume', 'saved');
          assert.deepEqual(fields, expected);
          if (recording) assert.deepEqual(args.slice(-2), ['--outcome', 'completed']);
        }
      }
    });
  }

  test(`${harness}: recorded snippet arguments reach the build log`, () => {
    const home = tempDir('acs-eval-fields-');
    const env = { HOME: home, PATH: '/usr/bin:/bin' };
    const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
    for (const duration of ['0', '']) {
      const args = run('/bin/bash', record, { BUILD_GOAL: goal, BUILD_STAGE: 'fix', HEAD_BEFORE: head, DURATION_MS: duration });
      assert.equal(args[0], '--record-build');
      execFileSync(process.execPath, [join(root, 'tools/ask-model.mjs'), ...args], { cwd: root, env, stdio: 'pipe' });
    }
    const log = readFileSync(join(home, '.agent-config-studio/review-log/build-log.jsonl'), 'utf8');
    assert.deepEqual(log.trim().split('\n').map(line => {
      const { goal, stage, durationMs } = JSON.parse(line);
      return [goal, stage, durationMs];
    }), [[goal, 'fix', 0], [goal, 'fix', undefined]]);
  });
}
