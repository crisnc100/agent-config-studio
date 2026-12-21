import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { ROOT, sandbox } from './fixtures/packs-sandbox.mjs';
import { tempDir } from './fixtures/cleanup.mjs';

const SHELLS = [['/bin/bash', []], ['/bin/zsh', ['-f']]].filter(([shell]) => fs.existsSync(shell));
const BESIDE = { advisor: ['advisor-contract.md', 'consulting.md'], 'second-opinion': ['consulting.md'] };

for (const [id, expected] of Object.entries(BESIDE)) {
  test(`${id}, installed alone, has every file its SKILL.md says to read beside it`, () => {
    const sb = sandbox(`consult-${id}`, { clis: ['claude', 'codex', 'agy'] });
    const install = sb.packs(['install', id, '--yes']);
    assert.equal(install.code, 0, install.out);
    assert.deepEqual(Object.keys(sb.state().packs), [id]);
    const homes = { claude: path.join(sb.home, '.claude'), codex: sb.env.CODEX_HOME, agy: path.join(sb.home, '.gemini/config') };
    for (const [harness, home] of Object.entries(homes)) {
      const dir = path.join(home, 'skills', id);
      const source = path.join(ROOT, 'packs', id, 'skills', harness === 'codex' ? 'codex' : 'claude', id);
      const shipped = (file) => {
        const own = path.join(source, file);
        const body = fs.readFileSync(fs.existsSync(own) ? own : path.join(ROOT, 'packs/shared', file), 'utf8');
        return harness === 'agy' ? body.replaceAll('$HOME/.claude/skills/', '$HOME/.gemini/config/skills/') : body;
      };
      const skill = fs.readFileSync(path.join(dir, 'SKILL.md'), 'utf8');
      const named = [...new Set([...skill.matchAll(/`([\w-]+\.md)`, beside this file/g)].map((m) => m[1]))].sort();
      assert.deepEqual(named, expected, `${harness}: the files SKILL.md names`);
      assert.deepEqual(fs.readdirSync(dir).sort(), ['SKILL.md', ...expected], `${harness}: the installed folder`);
      for (const file of ['SKILL.md', ...named]) assert.equal(fs.readFileSync(path.join(dir, file), 'utf8'), shipped(file), `${harness}: ${file}`);
    }
  });
}

const STUB = `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
const family = args[args.indexOf('--family') + 1];
const prompt = fs.readFileSync(args[args.indexOf('--prompt-file') + 1], 'utf8');
fs.writeFileSync(process.env.CALLS + '/' + family + '.json', JSON.stringify({ args, prompt }));
console.log(family + ' answer');
console.error('stub ' + family);
process.exit(JSON.parse(process.env.EXITS)[family]);
`;
const PROMPT = "The answer: keep 100% of $HOME and `ticks`.\nWhat do you think?\n";
const EXITS = { sol: 0, opus: 4, neon: 3 };

/** One of the skill's two bash blocks, with only what the reader fills in set, run in a home with these roles. */
function run(harness, [shell, options], block, roles) {
  const root = fs.realpathSync(tempDir('acs-second-opinion-'));
  const at = (...p) => path.join(root, ...p);
  for (const d of ['bin', 'calls', 'tmp', 'home/.agent-config-studio']) fs.mkdirSync(at(d), { recursive: true });
  fs.writeFileSync(at('home/.agent-config-studio/roles.json'), JSON.stringify({ version: 2, roles }));
  fs.writeFileSync(at('prompt.md'), PROMPT);
  fs.symlinkSync(process.execPath, at('bin/node'));
  fs.symlinkSync(path.join(ROOT, 'bin/model-id.mjs'), at('bin/model-id'));
  fs.writeFileSync(at('bin/ask-model'), STUB, { mode: 0o755 });
  const skill = fs.readFileSync(path.join(ROOT, `packs/second-opinion/skills/${harness}/second-opinion/SKILL.md`), 'utf8');
  const blocks = [...skill.matchAll(/^```bash\n([\s\S]*?)\n^```$/gm)].map((m) => m[1]);
  assert.equal(blocks.length, 2, 'one block for a single model, one for several');
  const script = block === 'one'
    ? blocks[0].replace('family=<family>', 'family=sol').replace(/^PROMPT_FILE=.*$/m, (line) => `${line}\ncat "$PROMPT" > "$PROMPT_FILE"`)
    : `PROMPT_FILE="$PROMPT"\n${blocks[1].replace('<the offered families>', 'sol opus neon')}`;
  assert.doesNotMatch(script, /<[a-z ]+>/, 'every placeholder is filled in');
  const r = spawnSync(shell, [...options, '-c', script], {
    cwd: root, encoding: 'utf8', timeout: 30_000,
    env: { HOME: at('home'), PATH: `${at('bin')}:/usr/bin:/bin`, TMPDIR: at('tmp'), CALLS: at('calls'), PROMPT: at('prompt.md'), EXITS: JSON.stringify(EXITS) },
  });
  assert.equal(r.error, undefined, String(r.error));
  const calls = Object.fromEntries(fs.readdirSync(at('calls')).map((f) => [path.basename(f, '.json'), JSON.parse(fs.readFileSync(at('calls', f), 'utf8'))]));
  return { r, calls, tmp: at('tmp') };
}

const BASE = { advisor: { use: ['opus'] }, reviewer: { use: ['sol'] } };
const ROLE_SETS = [
  ['with a second-opinion role', { ...BASE, 'second-opinion': { use: ['sol', 'opus', 'neon'] } }, 'second-opinion,advisor,reviewer'],
  ['without one', BASE, 'advisor,reviewer'],
];
const checkCall = ({ args, prompt }, family, effortFrom) => {
  assert.deepEqual(args.slice(0, -1), ['--family', family, '--effort-from', effortFrom, '--prompt-file']);
  assert.equal(prompt, PROMPT);
};

for (const harness of ['claude', 'codex']) for (const shell of SHELLS) for (const [name, roles, effortFrom] of ROLE_SETS) {
  const label = `second-opinion, ${harness}, ${path.basename(shell[0])}, ${name}`;
  test(`${label}: the single call asks only the chosen family`, () => {
    const { r, calls } = run(harness, shell, 'one', roles);
    assert.deepEqual(Object.keys(calls), ['sol']);
    checkCall(calls.sol, 'sol', effortFrom);
    assert.deepEqual([r.status, r.stdout], [0, 'sol answer\n']);
  });
  test(`${label}: the loop asks each family the same prompt and keeps each exit code`, () => {
    const { calls, tmp } = run(harness, shell, 'several', roles);
    assert.deepEqual(Object.keys(calls).sort(), Object.keys(EXITS).sort());
    const [out] = fs.readdirSync(tmp);
    for (const [family, exit] of Object.entries(EXITS)) {
      checkCall(calls[family], family, effortFrom);
      const read = (ext) => fs.readFileSync(path.join(tmp, out, `${family}.${ext}`), 'utf8');
      assert.deepEqual([read('out'), read('err'), read('exit')], [`${family} answer\n`, `stub ${family}\n`, `${exit}\n`]);
    }
  });
}
