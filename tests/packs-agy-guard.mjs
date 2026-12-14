/**
 * The agent guard in agy's ~/.gemini/config/hooks.json: the standalone installer and the pack, on temp HOMEs whose
 * hooks.json already holds other tools' keys (cmux, orca-status). Only the "acs-review-gate" key is ever ACS's.
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, sandbox, tests } from './fixtures/packs-sandbox.mjs';
import { shellCommand } from '../packs/review-gate/runtime/hooks/cursor-hooks.mjs';
import { AGY_GUARD_KEY, agyGuardEntry } from '../packs/review-gate/runtime/hooks/gemini-hooks.mjs';
import { assertRealHomesUnchanged, snapshotRealHomes } from './real-home.mjs';

const realBefore = snapshotRealHomes();
const { ok, done } = tests();
const source = path.join(ROOT, 'packs/review-gate/runtime/hooks');
const guard = (home) => path.join(home, '.agent-config-studio/review-gate/hooks/agent-guard');
const hooks = (home) => path.join(home, '.gemini/config/hooks.json');
const install = ['install', 'review-gate', '--part', 'agent-guard'];
const uninstall = ['uninstall', 'review-gate', '--part', 'agent-guard'];
const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const others = {
  cmux: { PreToolUse: [{ type: 'command', command: '/Applications/cmux.app/hook pre' }], Stop: [{ type: 'command', command: '/Applications/cmux.app/hook stop' }] },
  'orca-status': { PostToolUse: [{ matcher: '*', hooks: [{ type: 'command', command: 'orca status', timeout: 5 }] }] },
};
const seed = (file, doc = others) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, `${JSON.stringify(doc)}\n`); };
const keep = (doc) => Object.fromEntries(Object.entries(doc).filter(([key]) => key !== AGY_GUARD_KEY));
const listing = (dir) => { try { return fs.readdirSync(dir); } catch { return []; } };

{
  const sb = sandbox('agy-guard-installer', { clis: [], modelId: false, dirs: ['agy'] });
  const file = hooks(sb.home);
  const studio = path.join(sb.home, '.agent-config-studio');
  const invoke = (action, ...args) => sb.run(process.execPath, [path.join(source, 'install-agent-guard.mjs'), action, '--no-claude', '--no-codex', ...args],
    { extra: { ACS_PACKS_CURSOR_GUARD: '0' } });
  const expected = agyGuardEntry(shellCommand(path.join(source, 'agent-guard')));
  seed(file);
  const missing = invoke('status');
  ok('standalone status reports the missing agy guard and how to repair it', missing.code === 0
    && /^agy .*hooks\.json: missing — repair with: .*install-agent-guard\.mjs.* install --no-claude --no-codex --gemini-hooks /m.test(missing.stdout), missing.out);
  const added = invoke('install');
  const after = read(file);
  ok('install adds the one acs-review-gate key with the probed matcher-group shape', added.code === 0
    && same(after[AGY_GUARD_KEY], expected) && expected.PreToolUse[0].hooks[0].command.endsWith(' --agy'), added.out);
  ok('install leaves the cmux and orca-status keys deep-equal', same(keep(after), others), JSON.stringify(after));
  const active = invoke('status');
  ok('standalone status reports the agy guard active', active.code === 0 && /^agy .*hooks\.json: active$/m.test(active.stdout), active.out);
  const bytes = fs.readFileSync(file, 'utf8');
  const again = invoke('install');
  ok('reinstall leaves the file byte-for-byte unchanged', again.code === 0 && fs.readFileSync(file, 'utf8') === bytes, again.out);
  for (const [label, edit] of [
    ['an edited timeout', (doc) => { doc[AGY_GUARD_KEY].PreToolUse[0].hooks[0].timeout = 1; }],
    ['a stale command without --agy', (doc) => { doc[AGY_GUARD_KEY].PreToolUse[0].hooks[0].command = shellCommand(path.join(source, 'agent-guard')); }],
    ['an empty object', (doc) => { doc[AGY_GUARD_KEY] = {}; }],
  ]) {
    const doc = read(file); edit(doc); fs.writeFileSync(file, JSON.stringify(doc));
    const stale = invoke('status');
    const fixed = invoke('install');
    ok(`install over ${label} restores the entry and keeps the other keys`, /missing — repair with:/.test(stale.stdout) && fixed.code === 0
      && same(read(file)[AGY_GUARD_KEY], expected) && same(keep(read(file)), others), `${stale.out}\n${fixed.out}`);
  }
  const removed = invoke('uninstall');
  ok('uninstall removes only the acs-review-gate key', removed.code === 0 && same(read(file), others), removed.out);

  const onlyOurs = path.join(sb.root, 'only-ours.json');
  seed(onlyOurs, {});
  const lone = invoke('install', '--gemini-hooks', onlyOurs);
  const loneGone = invoke('uninstall', '--gemini-hooks', onlyOurs);
  ok('uninstall leaves a file that existed before in place, even when it is then {}', lone.code === 0 && loneGone.code === 0
    && fs.existsSync(onlyOurs) && same(read(onlyOurs), {}), loneGone.out);
  const created = path.join(sb.root, 'created', 'hooks.json');
  const made = invoke('install', '--gemini-hooks', created);
  const madeGone = invoke('uninstall', '--gemini-hooks', created);
  ok('uninstall removes a file ACS created', made.code === 0 && madeGone.code === 0 && !fs.existsSync(created), madeGone.out);

  fs.rmSync(studio, { recursive: true, force: true });
  for (const invalid of ['{', '[]', 'null', '"text"', '{"acs-review-gate":[]}', '{"acs-review-gate":1}', '{"cmux":{},"acs-review-gate":null}']) {
    fs.writeFileSync(file, invalid);
    const result = invoke('install');
    ok(`install refuses ${invalid} and writes nothing, no backup or state either`, result.code === 1
      && /hooks\.json (?:is not valid JSON|must be a JSON object)/.test(result.stderr) && fs.readFileSync(file, 'utf8') === invalid
      && !fs.existsSync(studio), result.out);
    const off = invoke('uninstall');
    ok(`uninstall refuses ${invalid} too`, off.code === 1 && fs.readFileSync(file, 'utf8') === invalid && !fs.existsSync(studio), off.out);
  }
  seed(file);
  const skipped = invoke('install', '--no-gemini');
  ok('--no-gemini leaves ~/.gemini alone', skipped.code === 0 && same(read(file), others), skipped.out);
  const unselected = sb.run(process.execPath, [path.join(source, 'install-agent-guard.mjs'), 'install', '--no-claude', '--no-codex'],
    { extra: { ACS_PACKS_CURSOR_GUARD: '0', ACS_PACKS_AGY_GUARD: '0' } });
  ok('ACS_PACKS_AGY_GUARD=0 leaves ~/.gemini alone', unselected.code === 0 && same(read(file), others), unselected.out);
}

{
  const sb = sandbox('agy-guard-pack', { dirs: ['claude', 'agy'] });
  const file = hooks(sb.home);
  seed(file);
  const partStatus = () => sb.json(['status', '--no-trust-check']).data?.packs.find((p) => p.id === 'review-gate').parts.find((p) => p.id === 'agent-guard');
  const preview = sb.json([...install, '--harness', 'agy', '--dry-run']);
  ok('the pack previews touching ~/.gemini/config/hooks.json', preview.code === 0
    && preview.data?.units[0]?.harnesses.includes('agy') && preview.data.preview.some((r) => r.path === file)
    && same(read(file), others), preview.out);
  const result = sb.packs([...install, '--harness', 'agy', '--yes']);
  const expected = agyGuardEntry(guard(sb.home));
  ok('the pack adds the key with the installed launcher and keeps cmux and orca-status', result.code === 0
    && same(read(file)[AGY_GUARD_KEY], expected) && same(keep(read(file)), others)
    && sb.state().packs['review-gate'].parts['agent-guard'].harnesses.join() === 'agy', result.out);
  const run = sb.run('/bin/sh', ['-c', read(file)[AGY_GUARD_KEY].PreToolUse[0].hooks[0].command], {
    input: JSON.stringify({ hookEventName: 'PreToolUse', toolCall: { name: 'run_command', args: { CommandLine: 'git push --no-verify origin main' } } }),
  });
  ok('agy can execute the installed launcher and gets a deny', run.code === 0 && JSON.parse(run.stdout || 'null')?.decision === 'deny', run.out);
  ok('pack status reports agy active', partStatus()?.harness?.agy === 'active', JSON.stringify(partStatus()));
  const bytes = fs.readFileSync(file, 'utf8');
  const update = sb.packs(['update', 'review-gate', '--replace', '--yes']);
  ok('update --replace with the guard active changes nothing', update.code === 0 && fs.readFileSync(file, 'utf8') === bytes, update.out);
  const broken = read(file);
  broken[AGY_GUARD_KEY].PreToolUse[0].matcher = '*';
  fs.writeFileSync(file, JSON.stringify(broken));
  const missing = partStatus();
  ok('pack status reports an edited entry missing and prints the repair command', missing?.harness?.agy === 'not installed'
    && missing.details.some((d) => d.includes('agy: shell guard missing') && d.includes('acs packs update review-gate --replace')), JSON.stringify(missing));
  const kept = sb.packs(['update', 'review-gate', '--yes']);
  ok('update without --replace keeps the edited entry and says so', kept.code === 0 && read(file)[AGY_GUARD_KEY].PreToolUse[0].matcher === '*'
    && /agy shell guard is missing/.test(kept.out), kept.out);
  const repaired = sb.packs(['update', 'review-gate', '--replace', '--yes']);
  ok('update --replace restores the entry and keeps the other keys', repaired.code === 0
    && same(read(file)[AGY_GUARD_KEY], expected) && same(keep(read(file)), others), repaired.out);
  const twice = fs.readFileSync(file, 'utf8');
  const idempotent = sb.packs(['update', 'review-gate', '--replace', '--yes']);
  ok('a second update --replace is idempotent', idempotent.code === 0 && fs.readFileSync(file, 'utf8') === twice, idempotent.out);
  const removal = sb.json([...uninstall, '--dry-run']);
  ok('pack uninstall previews touching agy\'s hooks.json', removal.data?.preview.some((r) => r.path === file), removal.out);
  const removed = sb.packs([...uninstall, '--yes']);
  ok('pack uninstall removes only our key', removed.code === 0 && same(read(file), others), removed.out);
  fs.writeFileSync(file, '[]');
  const refused = sb.packs([...install, '--harness', 'agy', '--yes']);
  ok('the pack refuses a wrong-shape hooks.json and writes nothing', refused.code !== 0 && fs.readFileSync(file, 'utf8') === '[]'
    && /must be a JSON object/.test(refused.out), refused.out);
}

{
  const sb = sandbox('agy-guard-beside', { dirs: ['claude', 'agy'] });
  const file = hooks(sb.home);
  seed(file);
  const claude = sb.packs([...install, '--harness', 'claude', '--yes']);
  ok('selecting Claude leaves agy\'s hooks.json alone', claude.code === 0 && same(read(file), others), claude.out);
  const added = sb.packs([...install, '--harness', 'agy', '--yes']);
  ok('adding agy later installs its key beside the Claude guard', added.code === 0 && read(file)[AGY_GUARD_KEY]
    && sb.state().packs['review-gate'].parts['agent-guard'].harnesses.join() === 'claude,agy', added.out);
  const backups = listing(path.join(sb.home, '.agent-config-studio/backups'));
  const removed = sb.packs([...uninstall, '--yes']);
  ok('uninstalling the guard removes both and leaves the other keys', removed.code === 0 && same(read(file), others)
    && !String(sb.read(path.join(sb.home, '.claude/settings.json'))).includes('agent-guard') && backups.length > 0, removed.out);
}

assertRealHomesUnchanged(realBefore, ok);
done();
