import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { tempDir } from './fixtures/cleanup.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const skillDir = (harness) => path.join(ROOT, `packs/advisor/skills/${harness}/advisor`);
const SHELLS = [['/bin/bash', []], ['/bin/zsh', ['-f']]].filter(([shell]) => fs.existsSync(shell));
const BRIEF = "THE ASK: keep 100% of $HOME and `ticks` as written.\nREAD FIRST: src/a file.js";

/** The skill's bash blocks as printed, with only the values the reader fills in set. */
function snippet(harness, method, dir) {
  const skill = fs.readFileSync(path.join(skillDir(harness), 'SKILL.md'), 'utf8');
  const script = [...skill.matchAll(/^```bash\n([\s\S]*?)\n^```$/gm)].map((m) => m[1]).join('\n');
  assert.match(script, /^METHOD=advisor /m);
  return script.replace(/^METHOD=advisor /m, `METHOD=${method} `).replace(/^DIR=("?)<[^>]*>\1$/m, () => `DIR='${dir}'`);
}

const STUB = `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
let prompt;
try { prompt = fs.readFileSync(args[args.indexOf('--prompt-file') + 1], 'utf8'); } catch (e) {
  console.error('ask-model: cannot read --prompt-file: ' + e.code);
  process.exit(64);
}
const second = args.includes('--second');
fs.writeFileSync(process.env.CALLS + '/' + (second ? 'second' : 'first') + '.json', JSON.stringify({ args, prompt, cwd: process.cwd() }));
console.log(second ? 'second advice' : 'first advice');
console.error('ask-model: stub reason');
process.exit(Number(second ? process.env.SECOND_EXIT : process.env.FIRST_EXIT) || 0);
`;

function run(harness, [shell, options], { method, role, exits = [0, 0], missing }) {
  const root = fs.realpathSync(tempDir('acs-advisor-skill-'));
  const at = (...p) => path.join(root, ...p);
  const work = at('work tree');
  const dir = at('brief folder');
  const tmp = at('tmp');
  for (const d of [work, dir, tmp, at('bin'), at('calls'), at('home/.agent-config-studio')]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(at('home/.agent-config-studio/roles.json'), JSON.stringify({ version: 2, roles: { advisor: role } }));
  fs.cpSync(skillDir(harness), at(`home/.${harness}/skills/advisor`), { recursive: true });
  fs.writeFileSync(path.join(dir, 'advisor-brief.md'), BRIEF);
  if (missing) {
    fs.writeFileSync(path.join(dir, 'advisor-prompt-no-shell.md'), 'a prompt left by an earlier run');
    fs.rmSync(missing === 'brief' ? path.join(dir, 'advisor-brief.md') : at(`home/.${harness}/skills/advisor/advisor-contract.md`));
  }
  fs.symlinkSync(process.execPath, at('bin/node'));
  fs.symlinkSync(path.join(ROOT, 'bin/model-id.mjs'), at('bin/model-id'));
  fs.writeFileSync(at('bin/ask-model'), STUB, { mode: 0o755 });
  const r = spawnSync(shell, [...options, '-c', snippet(harness, method, dir)], {
    cwd: work, encoding: 'utf8', timeout: 30_000,
    env: { HOME: at('home'), PATH: `${at('bin')}:/usr/bin:/bin`, TMPDIR: tmp, CALLS: at('calls'), FIRST_EXIT: exits[0], SECOND_EXIT: exits[1] },
  });
  assert.equal(r.error, undefined, String(r.error));
  const call = (name) => (fs.existsSync(at('calls', `${name}.json`)) ? JSON.parse(fs.readFileSync(at('calls', `${name}.json`), 'utf8')) : null);
  return { r, work, dir, tmp, first: call('first'), second: call('second') };
}

const SHELL_ROLE = { use: ['opus'], alt: 'sol' };
const FIRST = ['--role', 'advisor'];
const SECOND = ['--role', 'advisor', '--second'];
// first / second: the selection flags and mode each ask-model call must get; absent means no such call.
const CASES = [
  { name: 'role on a family with a shell', method: 'advisor', role: SHELL_ROLE, first: [FIRST, 'shell'] },
  { name: 'role on a gemini family', method: 'advisor', role: { use: ['neon'], alt: 'opus' }, first: [FIRST, 'no shell'] },
  { name: 'second with a shell', method: 'second', role: { use: ['neon'], alt: 'opus' }, second: [SECOND, 'shell'] },
  { name: 'second on a gemini family', method: 'second', role: { use: ['opus'], alt: 'neon' }, second: [SECOND, 'no shell'] },
  { name: 'a named gemini family', method: 'neon', role: SHELL_ROLE, first: [['--family', 'neon'], 'no shell'] },
  { name: 'a named family with a shell', method: 'sol', role: { use: ['neon'] }, first: [['--family', 'sol'], 'shell'] },
  { name: 'both, gemini second', method: 'both', role: { use: ['opus'], alt: 'neon' }, first: [FIRST, 'shell'], second: [SECOND, 'no shell'], exits: [0, 4] },
  { name: 'both, gemini first', method: 'both', role: { use: ['neon'], alt: 'opus' }, first: [FIRST, 'no shell'], second: [SECOND, 'shell'], exits: [4, 5] },
  { name: 'a failed no-shell call keeps its exit code', method: 'neon', role: SHELL_ROLE, first: [['--family', 'neon'], 'no shell'], exits: [4, 0] },
  { name: 'no second opinion set still reaches ask-model', method: 'second', role: { use: ['neon'] }, second: [SECOND, 'shell'], exits: [0, 64] },
  { name: 'an unknown family still reaches ask-model', method: 'nosuch', role: { use: ['neon'] }, first: [['--family', 'nosuch'], 'shell'], exits: [64, 0] },
];

function checkCall(call, expected, { work, dir }, contract) {
  if (!expected) return assert.equal(call, null, 'no such call');
  const [who, mode] = expected;
  assert.ok(call, 'ask-model was called');
  assert.equal(call.cwd, work, 'the advisor works in the folder the block runs in, not the brief\'s');
  const file = call.args.at(-1);
  assert.equal(path.dirname(file), dir);
  assert.deepEqual(call.args, [...who, ...(mode === 'shell' ? ['--investigate'] : []), '--prompt-file', file]);
  if (mode === 'shell') {
    assert.equal(call.prompt, `Read ${dir}/advisor-brief.md, then the READ FIRST files it names. ${contract}`);
    return;
  }
  assert.ok(call.prompt.endsWith(`\n\n${BRIEF}\n\n${contract}`), 'the brief, then the contract, both whole');
  const lead = call.prompt.slice(0, call.prompt.indexOf(BRIEF));
  assert.match(lead, /no shell.*cannot run commands.*files you can read in this repository.*could not verify/s);
}

for (const harness of ['claude', 'codex']) {
  const contract = fs.readFileSync(path.join(skillDir(harness), 'advisor-contract.md'), 'utf8');
  for (const shell of SHELLS) {
    for (const c of CASES) {
      test(`${harness}, ${path.basename(shell[0])}: ${c.name}`, () => {
        const got = run(harness, shell, c);
        const { r, tmp, first, second } = got;
        checkCall(first, c.first, got, contract);
        checkCall(second, c.second, got, contract);
        const exits = c.exits ?? [0, 0];
        if (c.method !== 'both') {
          assert.equal(r.status, exits[c.second ? 1 : 0]);
          assert.equal(r.stdout, `${c.second ? 'second' : 'first'} advice\n`);
          assert.equal(r.stderr, 'ask-model: stub reason\n');
          return;
        }
        const [out] = fs.readdirSync(tmp).filter((name) => name.startsWith('advisor.'));
        for (const [i, name] of ['advisor', 'second'].entries()) {
          const read = (ext) => fs.readFileSync(path.join(tmp, out, `${name}.${ext}`), 'utf8');
          assert.deepEqual([read('out'), read('err'), read('exit')], [`${i ? 'second' : 'first'} advice\n`, 'ask-model: stub reason\n', `${exits[i]}\n`]);
          assert.ok(r.stdout.includes(`${path.join(tmp, out, `${name}.exit`)}:${exits[i]}\n`), r.stdout);
        }
      });
    }
    for (const missing of ['brief', 'contract']) {
      test(`${harness}, ${path.basename(shell[0])}: a missing ${missing} never reaches a model without a shell, stale prompt or not`, () => {
        const one = run(harness, shell, { method: 'neon', role: SHELL_ROLE, missing });
        assert.equal(one.first, null, 'no model was asked');
        assert.equal(one.r.status, 64);
        assert.match(one.r.stderr, /cannot read --prompt-file: ENOENT/);
        const both = run(harness, shell, { method: 'both', role: { use: ['opus'], alt: 'neon' }, missing });
        assert.ok(both.first, 'the side with a shell still runs');
        assert.equal(both.second, null, 'no model was asked');
        const [out] = fs.readdirSync(both.tmp).filter((name) => name.startsWith('advisor.'));
        assert.equal(fs.readFileSync(path.join(both.tmp, out, 'second.exit'), 'utf8'), '64\n');
        assert.match(fs.readFileSync(path.join(both.tmp, out, 'second.err'), 'utf8'), /cannot read --prompt-file: ENOENT/);
      });
    }
  }
}
