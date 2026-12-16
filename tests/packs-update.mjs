/**
 * acs packs update and uninstall (plan.md C7, C8, C9, C11 for the worktree
 * part): a newer pack is simulated by running a COPY of this package whose
 * packs/ the test edits, so the real packs/ is never touched. Temp HOME, stub
 * CLIs; no model CLI is ever run.
 */
import fs from 'node:fs';
import path from 'node:path';
import { snapshotRealHomes, assertRealHomesUnchanged } from './real-home.mjs';
import { ROOT, changed, sandbox, tests, tree } from './fixtures/packs-sandbox.mjs';
import { renderBlock } from '../lib/packs-files.js';

const realBefore = snapshotRealHomes();
const { ok, done } = tests();
const boxes = [];
const box = (...a) => { const b = sandbox(...a); boxes.push(b); return b; };

/** A copy of the package (what npm ships, packs' tests left out) whose packs/ a test may edit. */
function copyPackage(sb) {
  const dest = path.join(sb.root, 'pkg');
  for (const p of ['lib', 'bin', 'tools', 'packs', 'models.default.json', 'package.json']) {
    fs.cpSync(path.join(ROOT, p), path.join(dest, p), { recursive: true, verbatimSymlinks: true, filter: (src) => !/\/packs\/[^/]+\/tests(\/|$)/.test(src) });
  }
  const run = (args, extra = {}) => sb.run(process.execPath, [path.join(dest, 'bin', 'packs.mjs'), ...args], { extra });
  const json = (args, extra) => { const r = run([...args, '--json'], extra); try { return { ...r, data: JSON.parse(r.stdout) }; } catch { return { ...r, data: null }; } };
  const bump = (id, version) => {
    const f = path.join(dest, 'packs', id, 'pack.json');
    fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f, 'utf8')), version }, null, 2));
  };
  return { dest, run, json, bump };
}

const STATUS = (st, pack, part) => st.data.packs.find((p) => p.id === pack).parts.find((p) => p.id === part);

console.log('\npr and pr-review: existing installs pick up the Markdown reference');
{
  const sb = box('pr-guide-update', { clis: ['claude', 'codex', 'agy'] });
  const pkg = copyPackage(sb);
  const codexHome = path.join(sb.home, 'custom-codex');
  const extra = { CODEX_HOME: codexHome };
  const skills = {
    claude: path.join(sb.home, '.claude/skills'),
    codex: path.join(codexHome, 'skills'),
    agy: path.join(sb.home, '.gemini/config/skills'),
  };
  const style = path.join(sb.home, '.agent-config-studio/pr/style.json');
  fs.mkdirSync(path.dirname(style), { recursive: true });
  fs.writeFileSync(style, '{"tone":"technical"}\n');
  const canonical = fs.readFileSync(path.join(ROOT, 'packs/shared/github-communication.md'));

  for (const [id, part, skill] of [['pr', 'pr', 'pr'], ['review-gate', 'code-review', 'pr-review']]) {
    const manifest = `packs/${id}/pack.json`;
    const old = JSON.parse(sb.read(path.join(pkg.dest, manifest)));
    delete old.parts.find((p) => p.id === part).skillReferences;
    fs.writeFileSync(path.join(pkg.dest, manifest), JSON.stringify(old));
    const sources = ['claude', 'codex'].map((h) => `packs/${id}/skills/${h}/${skill}/SKILL.md`);
    for (const source of sources) {
      const file = path.join(pkg.dest, source);
      fs.writeFileSync(file, sb.read(file).replace(/^Read \[the GitHub communication guide\].*\n\n/m, ''));
    }
    const installed = Object.values(skills).map((root) => path.join(root, skill));
    const guide = (dir) => path.join(dir, 'github-communication.md');
    const start = pkg.run(['install', id, '--part', part, '--yes'], extra);
    ok(`${id}: legacy skill installs without the guide`, start.code === 0 && installed.every((dir) =>
      fs.existsSync(path.join(dir, 'SKILL.md')) && !fs.existsSync(guide(dir))), start.out);
    for (const source of [manifest, ...sources]) fs.copyFileSync(path.join(ROOT, source), path.join(pkg.dest, source));
    const st = pkg.json(['status', '--no-trust-check'], extra);
    ok(`${id}: the guide is detected as an available update`, st.code === 0 && STATUS(st, id, part).statuses.includes('update available'), st.out);
    const update = pkg.run(['update', id, '--yes'], extra);
    ok(`${id}: update installs the guide and the link in all recorded harnesses`, update.code === 0
      && installed.every((dir) => sb.read(path.join(dir, 'SKILL.md'))?.includes('](./github-communication.md)')
        && fs.existsSync(guide(dir)) && fs.readFileSync(guide(dir)).equals(canonical)), update.out);
  }
  const edited = path.join(skills.claude, 'pr/github-communication.md');
  fs.writeFileSync(edited, 'My communication guide.\n');
  const shipped = path.join(pkg.dest, 'packs/shared/github-communication.md');
  fs.appendFileSync(shipped, '\nA new line in the guide.\n');
  const update = pkg.json(['update', '--yes'], extra);
  ok('updating the shared source keeps an edited copy and refreshes other copies',
    update.code === 0 && update.data?.kept.some((entry) => entry.path === edited)
    && sb.read(edited) === 'My communication guide.\n'
    && ['pr', 'pr-review'].every((skill) => sb.read(path.join(skills.codex, skill, 'github-communication.md')) === sb.read(shipped)),
    update.out);
  ok('updating both packs preserves the saved PR style', sb.read(style) === '{"tone":"technical"}\n');
}

console.log('\nC7 update: untouched files are updated, edited ones kept, --replace backs up then replaces');
{
  const sb = box('c7', { clis: ['claude'] });
  const pkg = copyPackage(sb);
  const skill = path.join(sb.home, '.claude/skills/advisor/SKILL.md');
  const contract = path.join(sb.home, '.claude/skills/advisor/advisor-contract.md');
  ok('C7 the copy installs advisor', pkg.run(['install', 'advisor', '--set-role', 'advisor=fable', '--yes']).code === 0 && fs.existsSync(skill));
  const fresh = pkg.json(['status', '--no-trust-check']);
  ok('C7 status right after install: installed', STATUS(fresh, 'advisor', 'advisor').statuses.join() === 'installed', JSON.stringify(STATUS(fresh, 'advisor', 'advisor')));
  fs.appendFileSync(path.join(pkg.dest, 'packs/advisor/skills/claude/advisor/SKILL.md'), '\nA new line in 1.1.0.\n');
  fs.appendFileSync(path.join(pkg.dest, 'packs/advisor/skills/claude/advisor/advisor-contract.md'), '\nContract change in 1.1.0.\n');
  pkg.bump('advisor', '1.1.0');
  fs.appendFileSync(contract, '\nMy own note.\n');
  const mine = sb.read(contract);
  const st = STATUS(pkg.json(['status', '--no-trust-check']), 'advisor', 'advisor');
  ok('C7 status: update available, and edited by you (naming the file)', st.statuses.includes('update available') && st.statuses.includes('edited by you') && st.details.some((d) => d.includes('advisor-contract.md')), JSON.stringify(st));
  const p = pkg.json(['update', 'advisor', '--dry-run']);
  ok('C7 the update preview replaces the untouched file and reports the edited one as kept', p.data.preview.some((r) => r.path === skill && r.action === 'replace') && p.data.kept.some((k) => k.path === contract && /you edited it/.test(k.why)) && !p.data.preview.some((r) => r.path === contract), p.out);
  const u = pkg.run(['update', 'advisor', '--yes']);
  ok('C7 update: the untouched file is updated', u.code === 0 && /A new line in 1\.1\.0/.test(sb.read(skill)), u.out);
  ok('C7 …the edited one is kept, byte for byte, and reported', sb.read(contract) === mine && /kept: .*advisor-contract\.md — you edited it/.test(u.out), u.out);
  ok('C7 …and the pack is recorded at the new version', sb.state().packs.advisor.version === '1.1.0');
  const r = pkg.run(['update', 'advisor', '--replace', '--yes']);
  ok('C7 --replace takes the new file', r.code === 0 && /Contract change in 1\.1\.0/.test(sb.read(contract)) && !/My own note/.test(sb.read(contract)), r.out);
  const backups = path.join(sb.home, '.agent-config-studio/backups');
  const saved = fs.readdirSync(backups).filter((d) => /packs-update/.test(d)).flatMap((d) => {
    const out = []; const walk = (x) => { for (const e of fs.readdirSync(x, { withFileTypes: true })) { const q = path.join(x, e.name); if (e.isDirectory()) walk(q); else out.push(q); } }; walk(path.join(backups, d)); return out;
  });
  ok('C7 …after backing up your edited copy', saved.some((f) => f.endsWith('advisor-contract.md') && fs.readFileSync(f, 'utf8') === mine), saved.join(' '));
  const st2 = STATUS(pkg.json(['status', '--no-trust-check']), 'advisor', 'advisor');
  ok('C7 status after the update: installed', st2.statuses.join() === 'installed', JSON.stringify(st2));
  // C8 skill, after an update: the edited branch keeps your file; the unchanged one goes.
  fs.appendFileSync(skill, 'edited after the update\n');
  const un = pkg.run(['uninstall', 'advisor', '--yes']);
  ok('C8 skill, edited: the file you edited is kept and reported; the rest goes', un.code === 0 && fs.existsSync(skill) && !fs.existsSync(contract) && /kept: .*SKILL\.md/.test(un.out), un.out);
  ok('C8 …and the pack is no longer recorded', !sb.state().packs.advisor);
}

console.log('\nAntigravity skill update');
{
  const sb = box('agy-skill-update', { clis: ['agy'], dirs: ['agy'] });
  const pkg = copyPackage(sb);
  const rel = 'handoff/SKILL.md';
  const skill = path.join(sb.home, '.gemini/config/skills', rel);
  const source = path.join(pkg.dest, 'packs/handoff/skills/claude', rel);
  fs.chmodSync(source, 0o750);
  const i = pkg.run(['install', 'handoff', '--harness', 'agy', '--yes']);
  ok('setup: installs the agy skill from the Claude variant', i.code === 0 && sb.read(skill) === sb.read(source), i.out);
  ok('install preserves the source mode of the agy SKILL.md', (fs.statSync(skill).mode & 0o777) === 0o750);
  fs.appendFileSync(source, '\nNew Antigravity skill content.\n');
  const st = pkg.json(['status', '--no-trust-check']);
  ok('status detects a changed Claude source for an installed agy skill', st.code === 0
    && STATUS(st, 'handoff', 'handoff').statuses.includes('update available'), st.out);
  const p = pkg.json(['update', 'handoff', '--dry-run']);
  ok('update previews a replacement at the recorded agy path', p.code === 0
    && p.data?.preview.some((r) => r.path === skill && r.action === 'replace'), p.out);
  const u = pkg.run(['update', 'handoff', '--yes']);
  ok('update writes the new Claude bytes to the agy destination', u.code === 0 && sb.read(skill) === sb.read(source), u.out);
  ok('update preserves the source mode of the agy SKILL.md', (fs.statSync(skill).mode & 0o777) === 0o750);
  const current = pkg.json(['status', '--no-trust-check']);
  ok('status reports the updated agy copy as installed', current.code === 0
    && STATUS(current, 'handoff', 'handoff').statuses.join() === 'installed', current.out);
}

console.log('\nC7 with the pack unchanged: a removed or edited file is reported, and --replace puts the pack\'s copy back');
{
  const sb = box('c7same', { clis: ['claude'] });
  const skill = path.join(sb.home, '.claude/skills/advisor/SKILL.md');
  const contract = path.join(sb.home, '.claude/skills/advisor/advisor-contract.md');
  sb.packs(['install', 'advisor', '--set-role', 'advisor=fable', '--yes']);
  const shippedContract = sb.read(contract), shippedSkill = sb.read(skill);
  fs.rmSync(contract);
  const st = STATUS(sb.json(['status', '--no-trust-check']), 'advisor', 'advisor');
  ok('C7 status: a removed file is missing, and the fix named is acs packs update --replace', st.statuses.includes('installed but not working') && st.details.some((d) => /missing: .*advisor-contract\.md — put it back with: acs packs update advisor --replace/.test(d)), JSON.stringify(st));
  const p = sb.json(['update', 'advisor', '--dry-run']);
  ok('C7 update reports the removed file as kept ("you removed it"), writing nothing', p.code === 0 && p.data.kept.some((k) => k.path === contract && /you removed it \(--replace puts it back\)/.test(k.why)) && p.data.preview.length === 0, p.out);
  const r = sb.packs(['update', 'advisor', '--replace', '--yes']);
  ok('C7 update --replace puts the removed file back, byte for byte', r.code === 0 && sb.read(contract) === shippedContract, r.out);
  ok('C7 …and status is installed again', STATUS(sb.json(['status', '--no-trust-check']), 'advisor', 'advisor').statuses.join() === 'installed');
  fs.appendFileSync(skill, 'my edit\n');
  const mine = sb.read(skill);
  const k = sb.packs(['update', 'advisor', '--yes']);
  ok('C7 update keeps an edited file, byte for byte, and reports it', k.code === 0 && sb.read(skill) === mine && /kept: .*SKILL\.md — you edited it/.test(k.out), k.out);
  const x = sb.packs(['update', 'advisor', '--replace', '--yes']);
  const backups = path.join(sb.home, '.agent-config-studio/backups');
  const saved = [];
  const walk = (d) => { let es = []; try { es = fs.readdirSync(d, { withFileTypes: true }); } catch {} for (const e of es) { const q = path.join(d, e.name); if (e.isDirectory()) walk(q); else saved.push(q); } };
  walk(backups);
  ok('C7 update --replace takes the pack\'s copy after backing up the edit', x.code === 0 && sb.read(skill) === shippedSkill && saved.some((f) => f.endsWith('SKILL.md') && fs.readFileSync(f, 'utf8') === mine), `${x.out}\n${saved.join(' ')}`);
  const un = sb.packs(['uninstall', 'advisor', '--yes']);
  ok('C7 …and uninstall still treats both as files it installed: both go, with their folder', un.code === 0 && !fs.existsSync(path.join(sb.home, '.claude/skills/advisor')), un.out);
}

console.log('\nC8 skill, unchanged since install: exact pre-install bytes back');
{
  const sb = box('c8skill', { clis: ['claude', 'codex'] });
  const theirs = path.join(sb.home, '.claude/skills/handoff/SKILL.md');
  fs.mkdirSync(path.dirname(theirs), { recursive: true });
  fs.writeFileSync(theirs, 'my own handoff skill\n', { mode: 0o600 });
  const before = tree(sb.home, (p) => p.includes('/.agent-config-studio/'));
  sb.packs(['install', 'handoff', '--yes']);
  ok('C8 the install replaced my skill (backed up first)', /resume-here|handoff/i.test(sb.read(theirs)) && sb.read(theirs) !== 'my own handoff skill\n');
  const r = sb.packs(['uninstall', 'handoff', '--yes']);
  const after = tree(sb.home, (p) => p.includes('/.agent-config-studio/'));
  ok('C8 uninstall puts my exact bytes and mode back, and removes the Codex copy and the folders it made', r.code === 0 && changed(before, after).length === 0 && (fs.statSync(theirs).mode & 0o777) === 0o600, changed(before, after).join(' '));
}

console.log('\nC8 the shared runtime survives while any part uses it');
{
  const sb = box('c8rt', { clis: ['claude'] });
  sb.packs(['install', 'review-gate', '--part', 'code-review,agent-guard', '--yes']);
  const rt = path.join(sb.home, '.agent-config-studio/review-gate/review.mjs');
  ok('C8 two parts reference the runtime', sb.state().runtime.refs.sort().join() === 'review-gate/agent-guard,review-gate/code-review');
  const p = sb.json(['uninstall', 'review-gate', '--part', 'code-review', '--dry-run']);
  ok('C8 uninstalling one says the runtime stays and why', p.data.notes.some((n) => /runtime stays: review-gate\/agent-guard still uses it/.test(n)) && !p.data.preview.some((r) => r.path === rt), p.out);
  sb.packs(['uninstall', 'review-gate', '--part', 'code-review', '--yes']);
  ok('C8 …and it does', fs.existsSync(rt) && !fs.existsSync(path.join(sb.home, '.claude/skills/code-review')) && sb.state().runtime.refs.join() === 'review-gate/agent-guard');
  fs.appendFileSync(path.join(sb.home, '.agent-config-studio/review-gate/calibration.md'), '\nmy calibration note\n');
  sb.packs(['uninstall', 'review-gate', '--yes']);
  ok('C8 the last part takes the runtime, except a runtime file you edited', !fs.existsSync(rt) && /my calibration note/.test(sb.read(path.join(sb.home, '.agent-config-studio/review-gate/calibration.md'))) && sb.state().runtime === null);
}

console.log('\nC9 the instruction block');
{
  const sb = box('c9', { clis: ['claude', 'codex'] });
  const pkg = copyPackage(sb);
  const claudeMd = path.join(sb.home, '.claude/CLAUDE.md');
  const guide = '<!-- acs:model-guide v1 sep=1 sha256:0000000000000000000000000000000000000000000000000000000000000000 -->\n## Model guide\n\n- a\n<!-- /acs:model-guide -->\n';
  const original = `# My rules\n\nBe kind.\n\n${guide}`;
  fs.writeFileSync(claudeMd, original);
  const r = pkg.run(['install', 'review-gate', '--part', 'instructions', '--yes']);
  const text = sb.read(claudeMd);
  const count = (t) => (t.match(/<!-- acs-pack:review-gate\/instructions begin -->/g) || []).length;
  ok('C9 the marked block is added once to CLAUDE.md and AGENTS.md', r.code === 0 && count(text) === 1 && count(sb.read(path.join(sb.env.CODEX_HOME, 'AGENTS.md'))) === 1, r.out);
  ok('C9 …after the file\'s own text, which is untouched, model guide included', text.startsWith(original) && text.includes(guide));
  pkg.run(['install', 'review-gate', '--part', 'instructions', '--yes']);
  ok('C9 installing again does not add a second block', count(sb.read(claudeMd)) === 1);
  // The user adds text after the block; then the pack's block changes.
  fs.appendFileSync(claudeMd, '\n## Later rules\n\nMine.\n');
  const withMine = sb.read(claudeMd);
  const body = path.join(pkg.dest, 'packs/review-gate/instructions/review-gate.md');
  fs.appendFileSync(body, '- A rule added in 1.1.0.\n');
  pkg.bump('review-gate', '1.1.0');
  const st = STATUS(pkg.json(['status', '--no-trust-check']), 'review-gate', 'instructions');
  ok('C9 status: update available (the block itself was not edited)', st.statuses.join() === 'update available', JSON.stringify(st));
  const u = pkg.run(['update', 'review-gate', '--yes']);
  const updated = sb.read(claudeMd);
  const begin = updated.indexOf('<!-- acs-pack:'), end = updated.indexOf('<!-- acs-pack:review-gate/instructions end -->\n') + '<!-- acs-pack:review-gate/instructions end -->\n'.length;
  const oldBegin = withMine.indexOf('<!-- acs-pack:'), oldEnd = withMine.indexOf('<!-- acs-pack:review-gate/instructions end -->\n') + '<!-- acs-pack:review-gate/instructions end -->\n'.length;
  ok('C9 update replaces the block in place', u.code === 0 && count(updated) === 1 && updated.slice(begin, end).includes('A rule added in 1.1.0.'), u.out);
  ok('C9 …and every byte outside it is unchanged (model guide and later text included)', updated.slice(0, begin) === withMine.slice(0, oldBegin) && updated.slice(end) === withMine.slice(oldEnd));
  // An edited block is kept on update unless --replace.
  fs.writeFileSync(claudeMd, sb.read(claudeMd).replace('A rule added in 1.1.0.', 'A rule I reworded.'));
  fs.appendFileSync(body, '- Another rule in 1.2.0.\n');
  pkg.bump('review-gate', '1.2.0');
  const k = pkg.run(['update', 'review-gate', '--yes']);
  ok('C9 an edited block is kept on update and reported', k.code === 0 && sb.read(claudeMd).includes('A rule I reworded.') && /kept: .*CLAUDE\.md — you edited the block/.test(k.out), k.out);
  ok('C9 …while the unedited copy in AGENTS.md is updated', sb.read(path.join(sb.env.CODEX_HOME, 'AGENTS.md')).includes('Another rule in 1.2.0.'));
  const x = pkg.run(['update', 'review-gate', '--replace', '--yes']);
  ok('C9 --replace takes the new block', x.code === 0 && sb.read(claudeMd).includes('Another rule in 1.2.0.') && !sb.read(claudeMd).includes('A rule I reworded.'), x.out);
  // Uninstall: CLAUDE.md was edited since install (the later rules) → only the block goes; AGENTS.md did not exist → it goes.
  const un = pkg.run(['uninstall', 'review-gate', '--yes']);
  ok('C9 uninstall removes only the block; everything else, model guide included, is unchanged', un.code === 0 && sb.read(claudeMd) === `${original}\n## Later rules\n\nMine.\n`, JSON.stringify(sb.read(claudeMd)));
  ok('C9 …and AGENTS.md, which the install created and nobody edited, is gone', !fs.existsSync(path.join(sb.env.CODEX_HOME, 'AGENTS.md')));
  // The unchanged branch: exact pre-install bytes.
  fs.writeFileSync(claudeMd, original);
  pkg.run(['install', 'review-gate', '--part', 'instructions', '--harness', 'claude', '--yes']);
  pkg.run(['uninstall', 'review-gate', '--yes']);
  ok('C8 instructions, unchanged since install: exact pre-install bytes', sb.read(claudeMd) === original);
}

console.log('\nthe worktree part: C8 both branches, C11, and "not zsh"');
{
  const sb = box('wt', { clis: [], dirs: [] });
  const zshrc = path.join(sb.home, '.zshrc');
  const rc = 'export EDITOR=vi\n';
  fs.writeFileSync(zshrc, rc);
  const p = sb.json(['install', 'worktree', '--dry-run']);
  const before = tree(sb.home);
  const r = sb.packs(['install', 'worktree', '--yes']);
  const after = tree(sb.home);
  const written = changed(before, after).filter((f) => after.get(f) !== 'dir' && before.get(f) !== 'dir');
  const listed = p.data.preview.filter((x) => !x.dir).map((x) => x.path);
  const dirs = p.data.preview.filter((x) => x.dir).map((x) => x.dir + path.sep);
  ok('worktree installs through install-worktree', r.code === 0 && fs.existsSync(path.join(sb.home, '.config/worktree/wt.zsh')) && /agent-config-studio worktree tools/.test(sb.read(zshrc)), r.out);
  ok('C11 every file it wrote is in the preview', written.length >= 4 && written.every((f) => listed.includes(f) || dirs.some((d) => f.startsWith(d))), written.filter((f) => !listed.includes(f)).join(' '));
  const st = STATUS(sb.json(['status', '--no-trust-check']), 'worktree', 'worktree');
  ok('status with SHELL=zsh: installed', st.statuses.join() === 'installed', JSON.stringify(st));
  const bash = STATUS(sb.json(['status', '--no-trust-check'], { SHELL: '/bin/bash' }), 'worktree', 'worktree');
  ok('status with SHELL=bash says your shell is not zsh, not "installed"', bash.statuses.join() === 'installed but not working' && bash.details.some((d) => /your shell is not zsh/.test(d)), JSON.stringify(bash));
  const un = sb.packs(['uninstall', 'worktree', '--yes']);
  ok('C8 worktree, unchanged: .zshrc gets its exact earlier bytes, and the toolkit files and folders go', un.code === 0 && sb.read(zshrc) === rc && !fs.existsSync(path.join(sb.home, '.config/worktree')) && !fs.existsSync(path.join(sb.home, '.agent-config-studio/worktree-source')), un.out);
  sb.packs(['install', 'worktree', '--yes']);
  fs.appendFileSync(zshrc, 'alias ll="ls -l"\n');
  fs.appendFileSync(path.join(sb.home, '.config/worktree/wt.zsh'), '# my tweak\n');
  const un2 = sb.packs(['uninstall', 'worktree', '--yes']);
  ok('C8 worktree, edited: only the marked stanza leaves .zshrc; my alias stays', un2.code === 0 && sb.read(zshrc) === `${rc}alias ll="ls -l"\n`, JSON.stringify(sb.read(zshrc)));
  ok('C8 …and the wt.zsh I edited is kept and reported', /# my tweak/.test(sb.read(path.join(sb.home, '.config/worktree/wt.zsh'))) && /kept: .*wt\.zsh/.test(un2.out), un2.out);
  const nz = sb.json(['install', 'worktree', '--dry-run'], { SHELL: '/bin/bash' });
  ok('installing with a non-zsh shell warns that it loads only in zsh', nz.data.warnings.some((w) => /not zsh/.test(w)), nz.out);
}

console.log('\nworktree update: an untouched defaults.conf takes the new one; only a customised one is kept');
{
  const sb = box('wtup', { clis: [], dirs: [] });
  const pkg = copyPackage(sb);
  const dflt = path.join(sb.home, '.config/worktree/defaults.conf');
  const wtz = path.join(sb.home, '.config/worktree/wt.zsh');
  const src = path.join(pkg.dest, 'tools/worktree/defaults.conf');
  const release = (version, line) => { fs.appendFileSync(src, `${line}\n`); pkg.bump('worktree', version); return fs.readFileSync(src, 'utf8'); };
  const status = () => STATUS(pkg.json(['status', '--no-trust-check']), 'worktree', 'worktree');
  ok('the copy installs worktree', pkg.run(['install', 'worktree', '--yes']).code === 0 && fs.existsSync(dflt));
  const v11 = release('1.1.0', '# a default added in 1.1.0');
  const u = pkg.run(['update', 'worktree', '--yes']);
  ok('update: the untouched defaults.conf is replaced with the new one', u.code === 0 && sb.read(dflt) === v11, `${u.out}\n${sb.read(dflt)}`);
  ok('…and status is installed, with no update left', status().statuses.join() === 'installed', JSON.stringify(status()));
  fs.appendFileSync(dflt, 'MY_SETTING=1\n');
  const mine = sb.read(dflt);
  const v12 = release('1.2.0', '# a default added in 1.2.0');
  const k = pkg.run(['update', 'worktree', '--yes']);
  ok('update: a customised defaults.conf is kept, byte for byte, and reported', k.code === 0 && sb.read(dflt) === mine && /kept: .*defaults\.conf — you customised it/.test(k.out), k.out);
  ok('…and status still shows the update, since the new defaults.conf was not written', status().statuses.includes('update available'), JSON.stringify(status()));
  const x = pkg.run(['update', 'worktree', '--replace', '--yes']);
  ok('update --replace takes the new defaults.conf', x.code === 0 && sb.read(dflt) === v12, x.out);
  ok('…and then status is installed', status().statuses.join() === 'installed', JSON.stringify(status()));
  // wt.zsh edited, defaults.conf untouched: wt.zsh is kept and defaults.conf still updates.
  fs.appendFileSync(wtz, '# my tweak\n');
  const myWt = sb.read(wtz);
  const v13 = release('1.3.0', '# a default added in 1.3.0');
  const w = pkg.run(['update', 'worktree', '--yes']);
  ok('with wt.zsh edited, update keeps it and still replaces the untouched defaults.conf', w.code === 0 && sb.read(wtz) === myWt && sb.read(dflt) === v13 && /kept: .*wt\.zsh — you edited it/.test(w.out), `${w.out}\n${sb.read(dflt)}`);
  ok('…and status shows only your wt.zsh edit, no update', status().statuses.join() === 'edited by you', JSON.stringify(status()));
  const un = pkg.run(['uninstall', 'worktree', '--yes']);
  ok('…and uninstall removes the defaults.conf it wrote', un.code === 0 && !fs.existsSync(dflt) && /# my tweak/.test(sb.read(wtz) || ''), un.out);
}

console.log('\nupdate checks the requirements of the skills it puts in place (ask-model)');
{
  const sb = box('update-reqs', { clis: ['claude'] });
  const pkg = copyPackage(sb);
  const link = path.join(sb.home, '.local', 'bin', 'ask-model');
  const advisor = path.join(sb.home, '.claude/skills/advisor/SKILL.md');
  const review = path.join(sb.home, '.claude/skills/code-review/SKILL.md');
  ok('the copy installs advisor and review-gate', pkg.run(['install', 'review-gate', '--yes']).code === 0 && pkg.run(['install', 'advisor', '--yes']).code === 0 && fs.existsSync(advisor) && fs.existsSync(review));
  for (const [id, rel] of [['advisor', 'packs/advisor/skills/claude/advisor/SKILL.md'], ['review-gate', 'packs/review-gate/skills/claude/code-review/SKILL.md']]) {
    fs.appendFileSync(path.join(pkg.dest, rel), '\nA new line in 1.1.0.\n');
    pkg.bump(id, '1.1.0');
  }
  const before = sb.read(advisor);
  fs.rmSync(link);
  const u = pkg.run(['update', 'advisor', '--yes']);
  ok('ask-model gone: updating advisor refuses with the fix and writes nothing', u.code === 1 && /ask-model is not on PATH — fix: run: acs install-model-id/.test(u.out)
     && sb.read(advisor) === before && sb.state().packs.advisor.version === '1.0.0', u.out);
  const p = pkg.json(['update', 'advisor', '--dry-run']);
  ok('…the preview lists the unmet requirement', (p.data?.requirements || []).some((r) => r.id === 'ask-model' && !r.ok && r.pack === 'advisor'), p.out);
  const rg = pkg.run(['update', 'review-gate', '--yes']);
  ok('review-gate does not need ask-model: its update goes through', rg.code === 0 && /A new line in 1\.1\.0/.test(sb.read(review)) && sb.state().packs['review-gate'].version === '1.1.0', rg.out);
  fs.symlinkSync(path.join(sb.home, '.agent-config-studio', 'bin', 'ask-model'), link);
  const again = pkg.run(['update', 'advisor', '--yes']);
  ok('ask-model back: the advisor update goes through', again.code === 0 && /A new line in 1\.1\.0/.test(sb.read(advisor)) && sb.state().packs.advisor.version === '1.1.0', again.out);
  const none = pkg.run(['update', 'advisor', '--yes']);
  fs.rmSync(link);
  const idle = pkg.run(['update', 'advisor', '--yes']);
  ok('nothing left to put in place: no requirement check, nothing refused', none.code === 0 && idle.code === 0 && !/ask-model/.test(idle.out), idle.out);
}

console.log('\nmigration: a roles.json from before roles were chosen at install keeps exactly what runs');
{
  const ROLES_FILE = (b) => path.join(b.home, '.agent-config-studio', 'roles.json');
  const modelId = (b, ...args) => b.run('model-id', args);
  // What each role resolves to, without where each field came from (that moves from "default" to "user" on purpose).
  const resolved = (b) => {
    const r = JSON.parse(modelId(b, '--roles', '--json').stdout).roles;
    return JSON.stringify(Object.fromEntries(Object.entries(r).map(([n, x]) => [n, { ...x, provenance: undefined, source: undefined }])));
  };
  // Like a real one: builder, reviewer and investigator set, advisor and judge left to the shipped roles.
  const legacy = { roles: { builder: { use: ['opus', 'sol'] }, reviewer: { use: [{ family: 'opus', effort: 'xhigh' }, 'sol'] }, investigator: { use: 'fable' } } };
  const sb = box('migrate', { clis: ['claude'] });
  sb.roles(legacy);
  const before = resolved(sb);
  const text = sb.read(ROLES_FILE(sb));
  const p = sb.json(['install', 'advisor', '--dry-run']);
  const row = p.data?.preview?.find((r) => r.path === ROLES_FILE(sb));
  ok('install previews writing out the roles the shipped ones fill, by name', row && /advisor, builder, investigator, judge, reviewer written out with the models they run today/.test(row.note), JSON.stringify(row));
  ok('…and the dry run writes nothing', sb.read(ROLES_FILE(sb)) === text);
  const r = sb.packs(['install', 'advisor', '--yes']);
  const after = JSON.parse(sb.read(ROLES_FILE(sb)));
  ok('--yes writes them: roles.json is version 2 with advisor and judge explicit, at the shipped values', r.code === 0 && after.version === 2
     && JSON.stringify(after.roles.advisor) === '{"use":"fable","effort":"high","alt":"astra","note":"scope and direction calls; advises, never builds"}'
     && JSON.stringify(after.roles.judge) === '{"use":"fable","effort":"high","note":"grades finished work against its criteria"}', `${r.out}\n${JSON.stringify(after)}`);
  ok('…the user\'s own fields are kept as written, with the shipped ones they leaned on added', JSON.stringify(after.roles.reviewer.use) === JSON.stringify(legacy.roles.reviewer.use) && after.roles.reviewer.effort === 'high' && after.roles.reviewer.note === 'reads a diff and reports findings', JSON.stringify(after.roles.reviewer));
  ok('…and every role resolves exactly as before (family, id, effort, alt, members)', resolved(sb) === before, `${before}\n${resolved(sb)}`);
  ok('…with the old bytes backed up and the write in ACS history', /backups in/.test(r.out) && sb.run('git', ['-C', path.join(sb.home, '.agent-config-studio', 'history'), 'log', '--format=%s']).stdout.includes('roles: wrote out advisor, builder, investigator, judge, reviewer shipped roles; roles.json is version 2'), r.out);
  const again = sb.json(['update', '--dry-run']);
  ok('a version 2 roles.json is never written out again', !again.data?.preview?.some((x) => x.path === ROLES_FILE(sb)), JSON.stringify(again.data?.preview));

  const up = box('migrate-up', { clis: ['claude'] });
  up.packs(['install', 'handoff', '--yes']);
  up.roles({ roles: { reviewer: { effort: 'max' } } });
  const upBefore = resolved(up);
  const u = up.packs(['update', '--yes']);
  ok('update writes them out too, even with no pack to update', u.code === 0 && JSON.parse(up.read(ROLES_FILE(up))).version === 2 && resolved(up) === upBefore, `${u.out}\n${up.read(ROLES_FILE(up))}`);

  const stale = box('migrate-stale', { clis: ['claude'] });
  stale.roles(legacy);
  const staleText = stale.read(ROLES_FILE(stale));
  fs.appendFileSync(path.join(stale.home, '.agent-config-studio', 'resolver', 'lib', 'roles.js'), '\n// an older copy\n');
  const s1 = stale.packs(['install', 'advisor', '--yes']);
  ok('an installed resolver older than this package: nothing is written out (it could not read version 2), and the note says what to run', s1.code === 0 && stale.read(ROLES_FILE(stale)) === staleText && /run acs install-model-id, then acs packs update/.test(s1.out), s1.out);
}

console.log('\nreview-gate instructions update: harness limitBytes (agy 24,000-byte limit)');
{
  const sb = box('agy-up-limit', { clis: ['claude', 'agy'], dirs: ['claude', 'agy'] });
  const pkg = copyPackage(sb);
  const geminiMd = path.join(sb.home, '.gemini', 'GEMINI.md');
  const claudeMd = path.join(sb.home, '.claude', 'CLAUDE.md');
  const bodyFile = path.join(pkg.dest, 'packs/review-gate/instructions/review-gate.md');
  const body = fs.readFileSync(bodyFile, 'utf8');
  const addedBytes = 1 + Buffer.byteLength(renderBlock('review-gate/instructions', body), 'utf8');
  const exactPrefix = `${'x'.repeat(24_000 - addedBytes - 1)}\n`;
  fs.writeFileSync(geminiMd, exactPrefix);
  fs.writeFileSync(claudeMd, `${'y'.repeat(25_000)}\n`);

  const ins = pkg.run(['install', 'review-gate', '--part', 'instructions', '--yes']);
  ok('setup: installs instructions for claude (>25,000 bytes) and agy (exactly 24,000 bytes)',
    ins.code === 0 && fs.statSync(geminiMd).size === 24_000 && fs.statSync(claudeMd).size > 25_000, ins.out);

  const growth = '- A rule added in 1.1.0.\n';
  fs.appendFileSync(bodyFile, growth);
  pkg.bump('review-gate', '1.1.0');
  const expectedSize = 24_000 + Buffer.byteLength(growth, 'utf8');

  const before = tree(sb.home);
  const dry = pkg.json(['update', 'review-gate', '--dry-run']);
  ok('update that would push GEMINI.md over 24,000 bytes is refused in the plan, naming both numbers',
    dry.code === 1 && dry.data?.refusals?.some((r) => r.includes('~/.gemini/GEMINI.md') && r.includes(String(expectedSize)) && r.includes('24000')), dry.out);
  const u = pkg.run(['update', 'review-gate', '--yes']);
  ok('…and update --yes writes nothing (GEMINI.md, CLAUDE.md and state unchanged)',
    u.code === 1 && u.out.includes(String(expectedSize)) && u.out.includes('24000')
      && changed(before, tree(sb.home)).length === 0 && sb.state().packs['review-gate'].version !== '1.1.0', `${u.out}\n${changed(before, tree(sb.home)).join(' ')}`);

  // If the user edited the block in GEMINI.md, update without --replace keeps GEMINI.md untouched and updates CLAUDE.md (>24,000 bytes).
  fs.writeFileSync(geminiMd, sb.read(geminiMd).replace('## Review gate', '## Review gate (edited)'));
  const editedGemini = sb.read(geminiMd);
  const kept = pkg.run(['update', 'review-gate', '--yes']);
  ok('with GEMINI.md block edited, update without --replace keeps GEMINI.md and updates CLAUDE.md (no limitBytes)',
    kept.code === 0 && sb.read(geminiMd) === editedGemini && sb.read(claudeMd).includes(growth.trim()), kept.out);

  // update --replace tries to rewrite the block in GEMINI.md, which exceeds 24,000 bytes, so it refuses and writes nothing.
  const rep = pkg.run(['update', 'review-gate', '--replace', '--yes']);
  ok('update --replace on GEMINI.md over 24,000 bytes is refused and leaves GEMINI.md unchanged',
    rep.code === 1 && rep.out.includes('24000') && sb.read(geminiMd) === editedGemini, rep.out);

  // Once user trims enough content so the updated block fits within 24,000 bytes, update --replace succeeds.
  fs.writeFileSync(geminiMd, editedGemini.slice(Buffer.byteLength(growth, 'utf8') + 10));
  const okUp = pkg.run(['update', 'review-gate', '--replace', '--yes']);
  ok('after trimming GEMINI.md under the limit, update --replace succeeds',
    okUp.code === 0 && sb.read(geminiMd).includes(growth.trim()) && fs.statSync(geminiMd).size <= 24_000, okUp.out);

  // Uninstall after growing GEMINI.md past 24,000 bytes is never refused.
  fs.appendFileSync(geminiMd, `\n${'z'.repeat(5_000)}\n`);
  const un = pkg.run(['uninstall', 'review-gate', '--yes']);
  ok('uninstall removes the block even when GEMINI.md is over 24,000 bytes',
    un.code === 0 && !sb.read(geminiMd).includes('<!-- acs-pack:review-gate/instructions') && fs.statSync(geminiMd).size > 24_000, un.out);

  // Linked instruction file: review-gate installed for codex only, with ~/.gemini/GEMINI.md -> ~/.codex/AGENTS.md.
  const lsb = box('agy-up-link-limit', { clis: ['codex', 'agy'], dirs: ['codex', 'agy'] });
  const lpkg = copyPackage(lsb);
  const lCodex = path.join(lsb.env.CODEX_HOME, 'AGENTS.md');
  const lGemini = path.join(lsb.home, '.gemini', 'GEMINI.md');
  const lBodyFile = path.join(lpkg.dest, 'packs/review-gate/instructions/review-gate.md');
  fs.writeFileSync(lCodex, exactPrefix);
  fs.symlinkSync(lCodex, lGemini);
  const lIns = lpkg.run(['install', 'review-gate', '--part', 'instructions', '--harness', 'codex', '--yes']);
  ok('linked update setup: installs instructions for codex at exactly 24,000 bytes while GEMINI.md links to AGENTS.md',
    lIns.code === 0 && fs.statSync(lCodex).size === 24_000, lIns.out);

  fs.appendFileSync(lBodyFile, growth);
  lpkg.bump('review-gate', '1.1.0');
  const lBefore = tree(lsb.home);
  const lDry = lpkg.json(['update', 'review-gate', '--dry-run']);
  ok('linked update that would push AGENTS.md/GEMINI.md over 24,000 bytes is refused in the plan, naming both numbers',
    lDry.code === 1 && lDry.data?.refusals?.some((r) => r.includes(String(expectedSize)) && r.includes('24000')), lDry.out);
  const lUp = lpkg.run(['update', 'review-gate', '--yes']);
  ok('…and linked update --yes writes nothing',
    lUp.code === 1 && lUp.out.includes(String(expectedSize)) && lUp.out.includes('24000')
      && changed(lBefore, tree(lsb.home)).length === 0 && lsb.state().packs['review-gate'].version !== '1.1.0', `${lUp.out}\n${changed(lBefore, tree(lsb.home)).join(' ')}`);

  // Trimming the shared file back under 24,000 bytes allows the update to succeed.
  fs.writeFileSync(lCodex, lsb.read(lCodex).slice(Buffer.byteLength(growth, 'utf8') + 10));
  const lOk = lpkg.run(['update', 'review-gate', '--yes']);
  ok('after trimming the linked file under 24,000 bytes, codex update succeeds',
    lOk.code === 0 && lsb.read(lCodex).includes(growth.trim()) && fs.statSync(lCodex).size <= 24_000, lOk.out);
}

for (const b of boxes) b.cleanup();
assertRealHomesUnchanged(realBefore, ok);
done();
