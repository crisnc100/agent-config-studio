import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { sandbox } from './fixtures/packs-sandbox.mjs';
import { bootPage, routesFor, settle } from './fixtures/shell-page.mjs';
import { machine } from '../lib/packs.js';
import { catalogView } from '../lib/packs-routes.js';
import { reviewSettings, settingsApply, settingsPlan } from '../lib/review-settings.js';

const write = (file, doc) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(doc, null, 2) + '\n');
};
const apply = (m, value) => {
  const changes = { buildJudgment: value };
  const preview = settingsPlan(changes, m);
  return settingsApply(changes, preview.signature, m);
};

test('Build judgment uses the home settings preview, fallback, no-op and backup', (t) => {
  const box = sandbox('build-judgment-config', { modelId: false });
  t.after(box.cleanup);
  const m = machine(box.env);
  const primary = path.join(m.runtime, 'config.json');
  const legacy = path.join(m.claudeHome, 'review-config.json');
  assert.equal(reviewSettings(m).buildJudgment, 'always');
  assert.equal(fs.existsSync(primary), false);
  for (const value of ['sometimes', 'Selective', '', null, true])
    assert.throws(() => settingsPlan({ buildJudgment: value }, m), { status: 400 });

  write(legacy, { buildJudgment: 'off', security: { run: 'required' }, crossFamily: 'prefer' });
  const original = fs.readFileSync(legacy, 'utf8');
  assert.equal(reviewSettings(m).buildJudgment, 'off');
  const noOp = apply(m, 'off');
  assert.equal(noOp.changed, false);
  assert.equal(noOp.backup, null);
  const changes = { buildJudgment: 'selective' };
  const preview = settingsPlan(changes, m);
  assert.equal(preview.file, '~/.claude/review-config.json');
  assert.equal(fs.readFileSync(legacy, 'utf8'), original);
  const applied = settingsApply(changes, preview.signature, m);
  const backup = applied.backup.replace(/^~/, box.home);
  assert.equal(fs.readFileSync(backup, 'utf8'), original);
  assert.deepEqual(JSON.parse(fs.readFileSync(legacy, 'utf8')), {
    buildJudgment: 'selective', security: { run: 'required' }, crossFamily: 'prefer',
  });
  assert.equal(fs.existsSync(primary), false);
  assert.equal(reviewSettings(m).buildJudgment, 'selective');

  write(primary, { watch: 'off' });
  assert.equal(reviewSettings(m).buildJudgment, 'always');
  assert.equal(apply(m, 'always').changed, true);
  assert.deepEqual(JSON.parse(fs.readFileSync(primary, 'utf8')), { watch: 'off', buildJudgment: 'always' });
  const stale = settingsPlan({ buildJudgment: 'off' }, m);
  write(primary, { watch: 'pane', buildJudgment: 'invalid' });
  assert.equal(reviewSettings(m).buildJudgment, null);
  assert.throws(() => settingsApply({ buildJudgment: 'off' }, stale.signature, m), { status: 409 });
});

test('Build installs matching skills and runtime and exposes an isolated preview and save in Packs', async (t) => {
  const box = sandbox('build-judgment-installed', { clis: ['claude', 'grok', 'codex', 'agy'] });
  t.after(box.cleanup);
  const install = box.packs(['install', 'build', '--with-deps', '--yes']);
  assert.equal(install.code, 0, install.out);
  const m = machine(box.env);
  const config = path.join(m.runtime, 'config.json');
  const runtime = path.join(m.runtime, 'review.mjs');
  assert.equal(fs.existsSync(config), false);
  for (const dir of [m.claudeHome, box.env.CODEX_HOME, path.join(box.home, '.gemini', 'config')]) {
    const build = fs.readFileSync(path.join(dir, 'skills/build/SKILL.md'), 'utf8');
    const review = fs.readFileSync(path.join(dir, 'skills/pr-review/SKILL.md'), 'utf8');
    for (const trigger of ['operator-request', 'irreversible-action', 'migration-integrity', 'critical-inference', 'material-disagreement'])
      assert.match(build, new RegExp(trigger));
    assert.match(build, /--build-judgment/);
    assert.match(review, /--slices 'src\/;tests\/' --build-review/);
    assert.match(review, /--close "\$GRADE_ID"[^\n]+--test-cmd "\$FULL_SUITE"\n[^\n]+--build-evidence/);
  }
  for (const flag of ['--build-judgment', '--build-review', '--slices --build-review', '--close --build-evidence']) {
    const probe = box.run(process.execPath, [runtime, '--supports', flag]);
    assert.equal(probe.code, 0, probe.out);
  }
  const decision = path.join(box.root, 'decision.json');
  const check = (kind, triggers = {}) => {
    write(decision, { kind, triggers });
    const r = spawnSync(process.execPath, [runtime, '--build-judgment', decision], {
      cwd: box.root, env: box.env, encoding: 'utf8', timeout: 30_000,
    });
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  };
  assert.equal(check('full').required, true);
  assert.equal(check('lightweight').required, false);
  assert.equal(apply(m, 'off').changed, true);
  assert.equal(check('full').required, false);
  assert.equal(check('lightweight', { 'operator-request': 'Operator asked' }).required, true);
  const rolesPath = path.join(box.home, '.agent-config-studio', 'roles.json');
  const rolesBefore = box.read(rolesPath);

  const page = await bootPage({ hash: '#packs/build', routes: routesFor({
    'GET /api/packs': () => catalogView(m, { installedOf: () => true }),
    'GET /api/packs/status': () => ({ job: { running: false, result: { packs: [], legacy: [] } } }),
    'POST /api/packs/review-settings/plan': ({ changes }) => settingsPlan(changes, m),
    'POST /api/packs/review-settings/apply': ({ changes, signature }) => settingsApply(changes, signature, m),
  }) });
  const content = () => page.$('content');
  const row = () => content().querySelector('.pk-build-judgment');
  const checkBuildCopy = async () => {
    const details = page.text(content().querySelector('.pk-does'));
    assert.match(details, /A separate judge grades when the Build setting calls for one or you request one/);
    assert.match(details, /Otherwise participants verify the evidence\. You make the final decision/);
    assert.doesNotMatch(details, /Another model grades it/);
    page.navigate('#packs');
    await settle(10);
    const grid = content().querySelector('.pk-card[data-pack="build"] .pk-card-line');
    assert.match(page.text(grid), /checks the result with a separate judge when required/);
    page.navigate('#packs/build');
    await settle(10);
  };
  for (let i = 0; i < 40 && !row(); i++) await settle(5);
  assert.ok(row(), page.text(content()));
  assert.equal(page.text(row().querySelector('[aria-pressed="true"]')), 'Off');
  await checkBuildCopy();
  const button = (label) => content().querySelectorAll('button').find((b) => page.text(b) === label);
  row().querySelector('[data-level="selective"]').click();
  await settle(5);
  assert.equal(reviewSettings(m).buildJudgment, 'off');
  button('Preview and save').click();
  for (let i = 0; i < 40 && !button('Save'); i++) await settle(5);
  assert.ok(button('Save'), page.text(content()));
  assert.match(page.text(content()), /"buildJudgment": "selective"/);
  assert.equal(reviewSettings(m).buildJudgment, 'off');
  button('Save').click();
  for (let i = 0; i < 40 && reviewSettings(m).buildJudgment !== 'selective'; i++) await settle(5);
  await settle(5);
  assert.equal(reviewSettings(m).buildJudgment, 'selective');
  assert.equal(page.text(row().querySelector('[aria-pressed="true"]')), 'Selective');
  await checkBuildCopy();
  assert.equal(check('full').required, false);
  assert.equal(check('lightweight', { 'migration-integrity': 'Retry left inconsistent balances in rehearsal' }).required, true);
  assert.equal(box.read(rolesPath), rolesBefore);
});

test('a Grok-only install gets the updated shared Claude skill and PR handoff', (t) => {
  const box = sandbox('build-judgment-grok', { clis: ['grok'] });
  t.after(box.cleanup);
  const install = box.packs(['install', 'build', '--with-deps', '--yes']);
  assert.equal(install.code, 0, install.out);
  for (const [skill, flag] of [['build', '--build-judgment'], ['pr-review', '--build-evidence']]) {
    assert.ok(box.read(path.join(box.home, '.claude', 'skills', skill, 'SKILL.md'))?.includes(flag));
  }
  assert.equal(fs.existsSync(box.env.CODEX_HOME), false);
});

test('all shipped judgment probes stop without invoking a legacy runtime', (t) => {
  const box = sandbox('build-judgment-legacy', { modelId: false });
  t.after(box.cleanup);
  const m = machine(box.env);
  const script = path.join(m.runtime, 'review.mjs');
  const marker = path.join(box.root, 'legacy-invoked');
  fs.mkdirSync(m.runtime, { recursive: true });
  fs.writeFileSync(script, 'import { writeFileSync } from "node:fs"; writeFileSync(process.env.PROBE_MARKER, "legacy review dispatched");\n');
  const sources = ['packs/README.md'];
  for (const vendor of ['claude', 'codex']) {
    sources.push(`packs/build/skills/${vendor}/build/SKILL.md`, `packs/review-gate/skills/${vendor}/pr-review/SKILL.md`);
  }
  for (const source of sources) {
    const text = fs.readFileSync(new URL(`../${source}`, import.meta.url), 'utf8');
    const blocks = [...text.matchAll(/^[ \t]*```bash\n([\s\S]*?)\n[ \t]*```/gm)].map((m) => m[1]);
    const probe = blocks.find((block) => block.includes('for capability in --build-judgment') || block.includes('--supports --build-judgment'));
    assert.ok(probe, source);
    const r = box.run('/bin/bash', ['-c', probe], { extra: { SCRIPT: script, PROBE_MARKER: marker } });
    assert.equal(r.code, 1, `${source}: ${r.out}`);
    assert.match(r.out, /Update Review gate and Build loop|Update the Review gate and Build loop/, source);
    assert.equal(fs.existsSync(marker), false, `${source} invoked a runtime that does not support capability checks`);
  }
});

test('both Build handoffs reuse the original driver decision and record late Grade metrics', () => {
  for (const vendor of ['claude', 'codex']) {
    const build = fs.readFileSync(new URL(`../packs/build/skills/${vendor}/build/SKILL.md`, import.meta.url), 'utf8');
    const review = fs.readFileSync(new URL(`../packs/review-gate/skills/${vendor}/pr-review/SKILL.md`, import.meta.url), 'utf8');
    for (const text of [build, review]) {
      assert.match(text, /original Judge verdict/, vendor);
      assert.match(text, /reason for invocation, any missed requirements, wait time, tokens if known, unique findings and human questions/, vendor);
    }
    assert.match(review, /Reuse an existing yes.*pending.*existing Build Judge step.*before agent merge/, vendor);
  }
});
