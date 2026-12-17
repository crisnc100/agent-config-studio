/**
 * acs packs install (builds/skill-packs plan.md P2): C1, C2, C4 through the
 * installer, C11, C12, C16, the requirement check, the role fix-up, harness
 * selection and the earlier-install report. Every run is a temp HOME with stub
 * CLIs (tests/fixtures/packs-sandbox.mjs); no model CLI is ever run.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { snapshotRealHomes, assertRealHomesUnchanged } from './real-home.mjs';
import { PACKS, ROOT, changed, reviewRepo, sandbox, tests, track, tree } from './fixtures/packs-sandbox.mjs';
import { renderBlock } from '../lib/packs-files.js';

const realBefore = snapshotRealHomes();
const { ok, done } = tests();
const boxes = [];
const box = (...a) => { const b = sandbox(...a); boxes.push(b); return b; };
// REVIEW_AUTHOR: an automatic pick needs it, and grok, on no sandbox's PATH, leaves every reviewer in the pool. A fresh,
// empty usage snapshot keeps the installed resolver from running the real usage reader.
const review = (sb, repo, extra = {}) => {
  fs.mkdirSync(path.join(sb.home, '.agent-config-studio'), { recursive: true });
  fs.writeFileSync(path.join(sb.home, '.agent-config-studio/usage-snapshot.json'), JSON.stringify({ takenAt: Date.now(), seats: [] }));
  return sb.run(process.execPath, [path.join(sb.home, '.agent-config-studio/review-gate/review.mjs'), 'fix the loop'], { cwd: repo, extra: { REVIEW_BASE: 'main', REVIEW_AUTHOR: 'grok', ...extra } });
};
const logLines = (sb) => (sb.read(path.join(sb.home, '.agent-config-studio/review-log/review-log.jsonl')) || '').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));

console.log('\npacks install: nothing is written without a yes');
{
  const sb = box('noyes', { clis: ['claude'] });
  const before = tree(sb.home);
  const r = sb.packs(['install', 'handoff']);
  ok('without --yes (and no terminal) the preview prints and the run exits non-zero', r.code === 1 && /Will change:/.test(r.out) && /re-run with --yes/.test(r.out), r.out);
  ok('…and not one file in HOME changed', changed(before, tree(sb.home)).length === 0, changed(before, tree(sb.home)).join(' '));
  const d = sb.packs(['install', 'handoff', '--dry-run']);
  ok('--dry-run shows the preview, exits 0 and writes nothing', d.code === 0 && /SKILL\.md/.test(d.out) && changed(before, tree(sb.home)).length === 0, d.out);
}

console.log('\nC1 a Claude-only machine');
{
  const sb = box('c1', { clis: ['claude'] });
  sb.roles({ roles: { reviewer: { use: ['opus', 'sol', 'grok'] } } });
  const r = sb.packs(['install', 'review-gate', '--yes']);
  ok('C1 review-gate installs its skill for claude only', r.code === 0 && fs.existsSync(path.join(sb.home, '.claude/skills/code-review/SKILL.md')) && !fs.existsSync(sb.env.CODEX_HOME), r.out);
  ok('C1 …and the shared runtime lands once in ~/.agent-config-studio/review-gate', fs.existsSync(path.join(sb.home, '.agent-config-studio/review-gate/review.mjs')) && fs.lstatSync(path.join(sb.home, '.agent-config-studio/review-gate/hooks/global/pre-push')).isSymbolicLink());
  ok('C1 …with the pinned node path for the hooks', sb.read(path.join(sb.home, '.agent-config-studio/review-gate/hooks/node-path')) === `${process.execPath}\n`);
  const { repo } = reviewRepo(sb);
  const rv = review(sb, repo);
  const skips = rv.stderr.split('\n').filter((l) => /skipped/.test(l));
  ok('C1 a review runs on a claude-family reviewer', rv.code === 0 && /▶ reviewer · opus \(claude · /.test(rv.stdout), rv.out);
  ok('C1 …printing one line that names sol and grok as skipped', skips.length === 1 && /skipped sol \(codex CLI not on PATH\), grok \(grok CLI not on PATH\)/.test(skips[0]), skips.join(' | '));
  ok('C1 …and the codex and grok stubs are never invoked', sb.callsOf('claude').length === 1 && sb.callsOf('codex').length === 0 && sb.callsOf('grok').length === 0);
  ok('C1 …and the review is logged in ~/.agent-config-studio/review-log', logLines(sb)[0]?.family === 'opus');
}

console.log('\nrole fix-up: a fresh Claude-only machine, where no role is chosen yet');
{
  const sb = box('roles', { clis: ['claude'] });
  const p = sb.json(['install', 'review-gate', '--dry-run']);
  const prob = p.data?.roles?.find((x) => x.role === 'reviewer');
  ok('the preview names the reviewer role as unset and lists the installed families only, none put forward', prob && prob.missing === true && prob.use.length === 0 && prob.families.join() === 'fable,opus,sonnet,haiku' && !('suggestion' in prob), JSON.stringify(p.data?.roles));
  ok('…and warns that it is not set, naming --set-role with the families installed here, and neither --fix-roles nor a suggestion', p.data?.warnings?.some((w) => /reviewer role is not set/.test(w) && /acs packs install review-gate --set-role reviewer=/.test(w) && /installed here: fable, opus, sonnet, haiku/.test(w)) && !p.data.warnings.some((w) => /--fix-roles|suggest/.test(w)), JSON.stringify(p.data?.warnings));
  const r = sb.packs(['install', 'review-gate', '--yes', '--set-role', 'reviewer=opus']);
  ok('--set-role reviewer=opus installs and sets the role through ACS\'s roles write path', r.code === 0 && JSON.parse(sb.read(path.join(sb.home, '.agent-config-studio/roles.json'))).roles.reviewer.use.join() === 'opus', r.out);
  ok('…which records it in ACS\'s history', fs.existsSync(path.join(sb.home, '.agent-config-studio/history/.git')));
  const { repo } = reviewRepo(sb);
  const rv = review(sb, repo);
  ok('…and the first review then runs on that claude family (no fallback, no codex)', rv.code === 0 && /▶ reviewer · opus \(claude/.test(rv.stdout) && sb.callsOf('codex').length === 0, rv.out);
  const keep = JSON.parse(sb.read(path.join(sb.home, '.agent-config-studio/roles.json'))).roles.reviewer;
  ok('…and the new role holds the chosen family and the job\'s shipped description only — no shipped effort or second opinion', Object.keys(keep).join() === 'use,note' && keep.note === 'reads a diff and reports findings', JSON.stringify(keep));
  ok('…in a roles.json that the shipped roles never fill (version 2)', JSON.parse(sb.read(path.join(sb.home, '.agent-config-studio/roles.json'))).version === 2);
  const sb2 = box('roles2', { clis: ['claude'] });
  const f = sb2.packs(['install', 'review-gate', '--yes', '--fix-roles']);
  const set = JSON.parse(sb2.read(path.join(sb2.home, '.agent-config-studio/roles.json'))).roles.reviewer.use;
  ok('--fix-roles (kept for compatibility, no longer offered) still sets the reviewer role to installed families', f.code === 0 && set.length > 0 && set.every((x) => ['fable', 'opus', 'sonnet', 'haiku'].includes(x)), f.out);
  const st = sb2.json(['status', '--no-trust-check']);
  ok('…and status no longer reports the role as broken', !JSON.stringify(st.data).includes('role'), JSON.stringify(st.data?.packs?.[0]?.parts?.[0]));
  // The fix-up declined at install, then taken later the way status says: a re-run on the installed pack.
  const sb3 = box('roles3', { clis: ['claude'] });
  const rolesOf = (b) => { try { return JSON.parse(b.read(path.join(b.home, '.agent-config-studio/roles.json'))).roles; } catch { return null; } };
  const first = sb3.packs(['install', 'review-gate', '--yes']);
  const told = sb3.json(['status', '--no-trust-check']);
  ok('--yes with no --set-role: installed with the reviewer role left unset, said in the output', first.code === 0 && rolesOf(sb3) === null && /reviewer role is not set/.test(first.out), first.out);
  ok('…and status says it is not set, with the exact command to set it', JSON.stringify(told.data).includes('the reviewer role is not set — choose its model: acs packs install review-gate --set-role reviewer=<family>[,<family>…]'), JSON.stringify(told.data?.packs?.[0]?.parts?.[0]));
  const again = sb3.packs(['install', 'review-gate', '--fix-roles', '--yes']);
  const fixed = rolesOf(sb3)?.reviewer?.use || [];
  ok('re-running install --fix-roles on the installed pack sets the reviewer role to installed families', again.code === 0 && fixed.length > 0 && fixed.every((x) => ['fable', 'opus', 'sonnet', 'haiku'].includes(x)), again.out);
  ok('…and status no longer reports the role as broken', !JSON.stringify(sb3.json(['status', '--no-trust-check']).data).includes('role'));
  const sb4 = box('roles4', { clis: ['claude'] });
  sb4.packs(['install', 'review-gate', '--yes']);
  const named = sb4.packs(['install', 'review-gate', '--set-role', 'reviewer=sonnet', '--yes']);
  ok('re-running install --set-role on the installed pack sets that role', named.code === 0 && rolesOf(sb4)?.reviewer?.use?.join() === 'sonnet', named.out);
}

console.log('\nthe build pack: every role its skills run is asked for, builder included');
{
  const sb = box('build-roles', { clis: ['claude'] });
  const NEEDS = ['advisor', 'builder', 'judge', 'reviewer'];
  const open = sb.json(['install', 'build', '--with-deps', '--dry-run']);
  ok('a fresh build install names every role it runs as unset, builder included', JSON.stringify((open.data?.roles || []).map((r) => r.role).sort()) === JSON.stringify(NEEDS) && open.data.roles.every((r) => r.missing && !r.set), JSON.stringify(open.data?.roles));
  const answered = sb.json(['install', 'build', '--with-deps', '--dry-run', ...NEEDS.flatMap((r) => ['--set-role', `${r}=opus`])]);
  ok('…and with every offered role answered, none is left unset', answered.data?.roles.every((r) => r.set?.join() === 'opus') && !answered.data.warnings.some((w) => /role/.test(w)), JSON.stringify([answered.data?.roles, answered.data?.warnings]));
  const r = sb.packs(['install', 'build', '--with-deps', '--yes', ...['advisor', 'judge', 'reviewer'].flatMap((x) => ['--set-role', `${x}=opus`])]);
  const st = JSON.stringify(sb.json(['status', 'build', '--no-trust-check']).data);
  ok('installed with builder left unset: status flags it with the command that sets it', r.code === 0 && st.includes('the builder role is not set — choose its model: acs packs install build --set-role builder=<family>[,<family>…]'), `${r.out}\n${st}`);
  const mid = sb.run('model-id', ['--role', 'builder']);
  ok('…and model-id names the build pack in its fix line', mid.code === 2 && /acs packs install build --set-role builder=/.test(mid.stderr), mid.stderr);
}

console.log('\nC2 a Codex-only machine');
{
  const sb = box('c2', { clis: ['codex'], dirs: ['codex'] });
  const r = sb.packs(['install', 'review-gate', '--yes']);
  ok('C2 the skill lands in $CODEX_HOME/skills', r.code === 0 && fs.existsSync(path.join(sb.env.CODEX_HOME, 'skills/code-review/SKILL.md')), r.out);
  ok('C2 …and no ~/.claude is created', !fs.existsSync(path.join(sb.home, '.claude')));
  const { repo } = reviewRepo(sb);
  const unset = review(sb, repo);
  ok('C2 with the reviewer role unset, the first review stops with the line that sets it, and runs no model', unset.code !== 0 && /role "reviewer" is not set — choose its model: acs packs install review-gate --set-role reviewer=/.test(unset.stderr) && sb.callsOf('codex').length === 0, unset.out);
  sb.packs(['install', 'review-gate', '--set-role', 'reviewer=astra', '--yes']);
  const rv = review(sb, repo);
  ok('C2 a review runs from ~/.agent-config-studio (the reviewer set to a codex family)', rv.code === 0 && /▶ reviewer · astra \(codex/.test(rv.stdout) && sb.callsOf('codex').length === 1, rv.out);
  ok('C2 …and logs under ~/.agent-config-studio/review-log', logLines(sb).length === 1 && logLines(sb)[0].vendor === 'codex');
  ok('C2 …and still no ~/.claude', !fs.existsSync(path.join(sb.home, '.claude')));
  const cfg = path.join(sb.home, '.agent-config-studio/review-gate/config.json');
  fs.writeFileSync(cfg, JSON.stringify({ effort: 'low' }));
  const sc = sb.run(process.execPath, [path.join(sb.home, '.agent-config-studio/review-gate/review.mjs'), '--show-config'], { cwd: repo });
  ok('C2 …and the config is read from ~/.agent-config-studio/review-gate/config.json', sc.code === 0 && sc.out.includes(cfg), sc.out);
}

console.log('\nC4 through the installer: the loud stops still stop');
{
  const sb = box('c4', { clis: ['claude'], modelId: false });
  const r = sb.packs(['install', 'review-gate', '--yes']);
  ok('C4 no model-id: install refuses, names the fix, writes nothing', r.code === 1 && /model-id is not on PATH — fix: run: acs install-model-id/.test(r.out) && !fs.existsSync(path.join(sb.home, '.agent-config-studio/packs')), r.out);
  const sb2 = box('c4b', { clis: [], dirs: [] });
  const r2 = sb2.packs(['install', 'advisor', '--yes']);
  ok('C4 no agent CLI: install refuses and names the fix', r2.code === 1 && /no agent CLI on PATH .* fix: install one of: claude, codex, grok/.test(r2.out), r2.out);
  const sb3 = box('c4c', { clis: ['claude'] });
  sb3.packs(['install', 'review-gate', '--yes']);
  const { repo } = reviewRepo(sb3);
  const rv = review(sb3, repo);
  ok('C4 no reviewer to run (role left unset, claude only): the review stops with the fix and runs no model', rv.code !== 0 && /Fix/.test(rv.stderr) && sb3.callsOf('claude').length === 0 && sb3.callsOf('codex').length === 0, rv.out);
  const rn = review(sb3, repo, { REVIEW_REVIEWER: 'grok' });
  ok('C4 a named reviewer with no CLI: stops, names the fix, no other vendor tried', rn.code !== 0 && /Fix|not on PATH/.test(rn.stderr) && sb3.callsOf('claude').length === 0, rn.out);
  sb3.roles({ roles: { reviewer: null } });
  const rr = review(sb3, repo);
  ok('C4 no reviewer role: stops with the fix', rr.code !== 0 && /reviewer role/.test(rr.stderr) && sb3.callsOf('claude').length === 0, rr.out);
}

console.log('\nask-model: a requirement of the packs whose skills call it');
{
  const sb = box('ask-model', { clis: ['claude'] });
  const link = path.join(sb.home, '.local', 'bin', 'ask-model');
  ok('precondition: model-id --install linked ask-model too', fs.lstatSync(link).isSymbolicLink());
  const listed = sb.json(['install', 'advisor', '--dry-run']);
  ok('advisor lists ask-model among its requirements, met', (listed.data?.requirements || []).some((r) => r.id === 'ask-model' && r.ok), listed.out);
  fs.rmSync(link);
  for (const id of ['advisor', 'second-opinion']) {
    const r = sb.packs(['install', id, '--yes']);
    ok(`${id} without ask-model: install refuses, names the fix, writes nothing`,
       r.code === 1 && /ask-model is not on PATH — fix: run: acs install-model-id/.test(r.out) && !fs.existsSync(path.join(sb.home, '.agent-config-studio/packs')), r.out);
  }
  const rg = sb.packs(['install', 'review-gate', '--yes']);
  ok('review-gate does not need ask-model: it installs', rg.code === 0 && !/ask-model/.test(rg.out), rg.out);
  const b = sb.packs(['install', 'build', '--yes']);
  ok('build without ask-model: install refuses with the same fix', b.code === 1 && /ask-model is not on PATH — fix: run: acs install-model-id/.test(b.out), b.out);

  const sb2 = box('ask-model-gone', { clis: ['claude'] });
  const first = sb2.packs(['install', 'advisor', '--yes']);
  fs.rmSync(path.join(sb2.home, '.local', 'bin', 'ask-model'));
  const st = sb2.json(['status', '--no-trust-check']);
  ok('installed, then ask-model gone: status says it is broken and names the fix',
     first.code === 0 && JSON.stringify(st.data).includes('ask-model is not on PATH — run: acs install-model-id'), `${first.out}\n${JSON.stringify(st.data?.packs)}`);
}

console.log('\nharnesses: only those present, unless forced');
{
  const sb = box('harness', { clis: ['claude'] });
  const p = sb.json(['install', 'advisor', '--dry-run', '--harness', 'codex']);
  ok('naming an absent harness refuses and says how to force it', p.code === 1 && p.data.refusals.some((x) => /codex is not installed here .* --force/.test(x)), p.out);
  const f = sb.packs(['install', 'advisor', '--yes', '--harness', 'claude,codex', '--force']);
  ok('--force installs for it anyway', f.code === 0 && fs.existsSync(path.join(sb.env.CODEX_HOME, 'skills/advisor/SKILL.md')) && fs.existsSync(path.join(sb.home, '.claude/skills/advisor/advisor-contract.md')), f.out);
  const g = box('grok-only', { clis: ['grok'], dirs: ['grok'] });
  const gr = g.packs(['install', 'handoff', '--yes']);
  ok('a Grok-only machine gets the claude skill folder, which Grok reads', gr.code === 0 && fs.existsSync(path.join(g.home, '.claude/skills/handoff/SKILL.md')) && !fs.existsSync(g.env.CODEX_HOME), gr.out);
  ok('a second install of the same part says nothing to do', /already installed/.test(sb.packs(['install', 'advisor', '--yes']).out));
  const sb2 = box('newh', { clis: ['claude'] });
  sb2.packs(['install', 'handoff', '--yes']);
  fs.writeFileSync(path.join(sb2.bin, 'codex'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  const st = sb2.json(['status', '--no-trust-check']);
  const row = st.data.packs.find((x) => x.id === 'handoff').parts[0];
  ok('status reports a new harness the part is not installed for', row.statuses.includes('a new CLI is here, not installed for it') && /codex is here now/.test(row.details.join()), JSON.stringify(row));
  const again = sb2.packs(['install', 'handoff', '--yes']);
  ok('…and installing again adds just that harness', again.code === 0 && fs.existsSync(path.join(sb2.env.CODEX_HOME, 'skills/handoff/SKILL.md')) && sb2.state().packs.handoff.parts.handoff.harnesses.join() === 'claude,codex', again.out);
}

console.log('\nAntigravity skill install');
{
  const sb = box('agy-skill-install', { clis: ['agy'], dirs: ['agy'] });
  const skill = path.join(sb.home, '.gemini/config/skills/handoff/SKILL.md');
  const shipped = sb.read(path.join(ROOT, 'packs/handoff/skills/claude/handoff/SKILL.md'));
  const p = sb.json(['install', 'handoff', '--dry-run']);
  ok('an agy-only machine plans the handoff skill under ~/.gemini/config/skills', p.code === 0
    && p.data?.preview.some((r) => r.path === skill && r.action === 'create'), p.out);
  const i = sb.packs(['install', 'handoff', '--yes']);
  const rec = i.code === 0 ? sb.state().packs.handoff?.parts.handoff : null;
  ok('install copies the Claude skill and records only its agy destination', !!shipped && sb.read(skill) === shipped
    && rec?.harnesses.join() === 'agy' && Object.keys(rec.files).join() === skill
    && !fs.existsSync(path.join(sb.home, '.claude')) && !fs.existsSync(sb.env.CODEX_HOME), i.out);
}

console.log('\nC12 build needs review-gate');
{
  const sb = box('c12', { clis: ['claude'] });
  const r = sb.packs(['install', 'build', '--yes']);
  ok('C12 without review-gate, build refuses with the reason', r.code === 1 && /needs the review-gate pack: its Grade and close run the review gate's review\.mjs/.test(r.out), r.out);
  ok('C12 …and installs no build skill', !fs.existsSync(path.join(sb.home, '.claude/skills/build')));
  const w = sb.packs(['install', 'build', '--yes', '--with-deps']);
  ok('C12 --with-deps (consent) adds review-gate\'s skill part in the same install', w.code === 0 && fs.existsSync(path.join(sb.home, '.claude/skills/code-review/SKILL.md')) && fs.existsSync(path.join(sb.home, '.claude/skills/build/SKILL.md')) && fs.existsSync(path.join(sb.home, '.agent-config-studio/review-gate/review.mjs')), w.out);
  const st = sb.state();
  ok('C12 …recorded as two packs, the runtime referenced by the code-review part', st.packs['review-gate']?.parts['code-review'] && st.packs.build?.parts.build && st.runtime.refs.join() === 'review-gate/code-review', JSON.stringify(st.runtime?.refs));
  const u = sb.packs(['uninstall', 'review-gate', '--yes']);
  ok('C12 uninstalling review-gate while build needs it is refused', u.code === 1 && /Build loop is installed and needs Review gate/.test(u.out), u.out);
  const sb2 = box('c12b', { clis: ['claude'] });
  sb2.packs(['install', 'review-gate', '--yes']);
  const b2 = sb2.packs(['install', 'build', '--yes']);
  ok('C12 with review-gate installed first, build installs on its own', b2.code === 0 && fs.existsSync(path.join(sb2.home, '.claude/skills/build/SKILL.md')), b2.out);
  const schemaSrc = fs.readFileSync(path.join(ROOT, 'packs/build/skills/claude/build/grade.schema.json'), 'utf8');
  const schemaAt = path.join(sb2.home, '.claude/skills/build/grade.schema.json');
  ok('C3 build installs grade.schema.json beside the skill, where its Grade calls read it',
     fs.existsSync(schemaAt) && fs.readFileSync(schemaAt, 'utf8') === schemaSrc, b2.out);
}

console.log('\nC11 the preview lists exactly what is written');
{
  // Every kind but the guard's and push gate's (packs-hooks.mjs) and worktree's (packs-update.mjs), on a machine with both harnesses.
  const sb = box('c11', { clis: ['claude', 'codex'] });
  fs.writeFileSync(path.join(sb.home, '.claude/CLAUDE.md'), '# mine\n');
  fs.mkdirSync(path.join(sb.home, '.claude/skills/code-review'), { recursive: true });
  fs.writeFileSync(path.join(sb.home, '.claude/skills/code-review/SKILL.md'), 'my own older skill\n');
  fs.writeFileSync(path.join(sb.env.CODEX_HOME, 'config.toml'), 'model = "x"\n');
  const opts = ['install', 'review-gate', '--part', 'code-review,instructions,codex-log-access', '--set-role', 'reviewer=opus'];
  const p = sb.json([...opts, '--dry-run']);
  const before = tree(sb.home);
  const r = sb.packs([...opts, '--yes']);
  const after = tree(sb.home);
  const written = changed(before, after).filter((f) => after.get(f) !== 'dir' && before.get(f) !== 'dir');
  const listed = p.data.preview.filter((x) => x.path && !x.dir).map((x) => x.path);
  const dirs = p.data.preview.filter((x) => x.dir).map((x) => x.dir + path.sep);
  const covered = (f) => listed.includes(f) || dirs.some((d) => f.startsWith(d));
  ok('C11 the install ran', r.code === 0, r.out);
  ok('C11 every file written is in the preview (or under a folder it names)', written.length > 40 && written.every(covered), written.filter((f) => !covered(f)).join(' '));
  const exact = p.data.preview.filter((x) => x.path && !x.dir && !['record', 'maybe'].includes(x.action)).map((x) => x.path);
  ok('C11 every file the preview says changes, changed', exact.every((f) => written.includes(f) || written.includes(fs.realpathSync(f))), exact.filter((f) => !written.includes(f)).join(' '));
  ok('C11 the replaced skill is shown as a replace, and its old bytes are in the backup', p.data.preview.find((x) => x.path.endsWith('.claude/skills/code-review/SKILL.md'))?.action === 'replace'
    && fs.readdirSync(path.join(sb.home, '.agent-config-studio/backups')).some((d) => d.includes('packs-install')));
  ok('C11 the settings are named: the role and the writable_roots entry', p.data.preview.some((x) => /reviewer role → opus/.test(x.note || '')) && p.data.preview.some((x) => /writable_roots \+=/.test(x.note || '')));
  // A preview that went stale is refused rather than applied.
  const sb2 = box('c11b', { clis: ['claude'] });
  const script = path.join(sb2.root, 'stale.mjs');
  fs.writeFileSync(script, `
    import fs from 'node:fs';
    const P = await import(${JSON.stringify(path.join(ROOT, 'lib/packs.js'))});
    const m = P.machine(); const plan = P.planInstall('handoff', {}, m);
    fs.mkdirSync(${JSON.stringify(path.join(sb2.home, '.claude/skills/handoff'))}, { recursive: true });
    fs.writeFileSync(${JSON.stringify(path.join(sb2.home, '.claude/skills/handoff/SKILL.md'))}, 'appeared\\n');
    try { await P.apply(plan, { m }); console.log('applied'); } catch (e) { console.log('refused:', e.message); }
  `);
  const r2 = sb2.run(process.execPath, [script]);
  ok('C11 a file that changed between preview and apply refuses the run', /refused: what this would change is different from the preview/.test(r2.out) && sb2.read(path.join(sb2.home, '.claude/skills/handoff/SKILL.md')) === 'appeared\n', r2.out);
}

console.log('\nsnapshot() refuses a credential or a hard-linked file the installer would back up or rewrite');
{
  // A credential behind the path a pack rewrites: ~/.claude/CLAUDE.md, which gets the instructions block, is a link to Claude's login.
  const sb = box('cred', { clis: ['claude'] });
  const secret = 'ACS_PLANTED_CREDENTIAL_5e1d';
  const cred = path.join(sb.home, '.claude/.credentials.json');
  fs.writeFileSync(cred, `{"token":"${secret}"}\n`, { mode: 0o600 });
  fs.symlinkSync(cred, path.join(sb.home, '.claude/CLAUDE.md'));
  const before = tree(sb.home);
  const r = sb.packs(['install', 'review-gate', '--part', 'code-review,instructions', '--set-role', 'reviewer=opus', '--yes']);
  ok('a credential at a path the install rewrites is refused: non-zero exit, naming it protected', r.code !== 0 && /CLAUDE\.md: path is protected/.test(r.out), r.out);
  ok('…before anything is written: HOME is unchanged', changed(before, tree(sb.home)).length === 0, changed(before, tree(sb.home)).join(' '));
  ok('…and the credential\'s bytes are never printed', !r.out.includes(secret), r.out);

  // A hard link at a path a pack backs up and replaces: an existing ~/.claude/skills/handoff/SKILL.md that shares its inode with another file.
  const sb2 = box('hardlink', { clis: ['claude'] });
  const other = path.join(sb2.home, 'notes.md');
  fs.writeFileSync(other, 'my notes, also reachable as the skill\n');
  fs.mkdirSync(path.join(sb2.home, '.claude/skills/handoff'), { recursive: true });
  fs.linkSync(other, path.join(sb2.home, '.claude/skills/handoff/SKILL.md'));
  const before2 = tree(sb2.home);
  const r2 = sb2.packs(['install', 'handoff', '--yes']);
  ok('a hard-linked file at a path the install backs up is refused: non-zero exit, naming the hard link', r2.code !== 0 && /handoff\/SKILL\.md: this file has hard links/.test(r2.out), r2.out);
  ok('…before anything is written: HOME is unchanged', changed(before2, tree(sb2.home)).length === 0, changed(before2, tree(sb2.home)).join(' '));
  ok('…and both names still share one inode', fs.statSync(other).ino === fs.statSync(path.join(sb2.home, '.claude/skills/handoff/SKILL.md')).ino && fs.statSync(other).nlink === 2);
}

console.log('\na failed state write puts every file back');
{
  const sb = box('statefail', { clis: ['claude'] });
  const theirs = path.join(sb.home, '.claude/skills/handoff/SKILL.md');
  const statePath = path.join(sb.home, '.agent-config-studio/packs/state.json');
  fs.mkdirSync(path.dirname(theirs), { recursive: true });
  fs.writeFileSync(theirs, 'my own handoff skill\n');
  // The install itself runs; only the final rename onto state.json fails, the way a full disk would.
  const script = path.join(sb.root, 'state-fail.mjs');
  fs.writeFileSync(script, `
    import fs from 'node:fs';
    const rename = fs.renameSync;
    fs.renameSync = (from, to) => {
      if (String(to).endsWith('/packs/state.json')) throw Object.assign(new Error('ENOSPC: no space left on device, rename'), { code: 'ENOSPC' });
      return rename(from, to);
    };
    const P = await import(${JSON.stringify(path.join(ROOT, 'lib/packs.js'))});
    const m = P.machine();
    try { await P.apply(P.planInstall('handoff', {}, m), { m }); console.log('applied'); } catch (e) { console.log('failed:', e.message); }
  `);
  const r = sb.run(process.execPath, [script]);
  ok('a state write that fails fails the install, saying every touched file was put back', /failed: ENOSPC.* — every file this run touched was put back/.test(r.out), r.out);
  ok('…the skill it had replaced has my bytes again, and nothing was recorded', sb.read(theirs) === 'my own handoff skill\n' && !fs.existsSync(statePath) && !fs.existsSync(`${statePath}.lock`), `${sb.read(theirs)}\n${sb.read(statePath)}`);
  const again = sb.packs(['install', 'handoff', '--yes']);
  const un = sb.packs(['uninstall', 'handoff', '--yes']);
  ok('…so a retry, then an uninstall, gives me my original back', again.code === 0 && un.code === 0 && sb.read(theirs) === 'my own handoff skill\n', `${again.out}\n${un.out}\n${sb.read(theirs)}`);
}

console.log('\nrequirements: each missing piece named with its fix');
{
  const sb = box('req', { clis: ['claude'] });
  const r = sb.json(['install', 'review-gate', '--dry-run']);
  const ids = r.data.requirements.map((x) => x.id);
  ok('node, git, model-id, roles and the CLI are all checked for review-gate', ['node', 'git', 'model-id', 'roles', 'cli'].every((i) => ids.includes(i)), ids.join());
  const nogit = sb.json(['install', 'review-gate', '--dry-run'], { PATH: [sb.bin, path.join(sb.home, '.local/bin'), path.join(sb.root, 'node-bin')].join(':') });
  ok('no git: refused, with the fix', nogit.code === 1 && nogit.data.refusals.some((x) => /git is not on PATH — fix: install git/.test(x)), nogit.out);
  fs.writeFileSync(path.join(sb.home, '.agent-config-studio/roles.json'), '{ not json');
  const bad = sb.json(['install', 'advisor', '--dry-run']);
  ok('unreadable roles: refused, naming where to fix them', bad.code === 1 && bad.data.refusals.some((x) => /roles cannot be read: .* — fix: fix roles\.json in ACS → Models → Roles/.test(x)), bad.out);
  const unk = sb.packs(['install', 'nope']);
  ok('an unknown pack names the real ones', unk.code === 1 && /no pack "nope" \(packs: review-gate, build/.test(unk.out), unk.out);
  const up = sb.packs(['install', 'review-gate', '--part', 'nope', '--dry-run']);
  ok('an unknown part names the real ones', up.code === 1 && /has no part "nope"/.test(up.out), up.out);
}

console.log('\nan earlier review-gate install is reported, never migrated');
{
  const sb = box('legacy', { clis: ['claude'] });
  fs.mkdirSync(path.join(sb.home, '.claude/review-log'), { recursive: true });
  fs.writeFileSync(path.join(sb.home, '.claude/review-log/review-log.jsonl'), '{"type":"review"}\n');
  fs.mkdirSync(path.join(sb.home, '.agent-config-studio'), { recursive: true });
  fs.writeFileSync(path.join(sb.home, '.agent-config-studio/review-gate-installed'), 'x\n');
  const p = sb.json(['install', 'review-gate', '--dry-run']);
  ok('the install preview names both markers and says it does not migrate', p.data.warnings.some((w) => /review-gate-installed/.test(w) && /review-log/.test(w) && /does not migrate/.test(w)), JSON.stringify(p.data.warnings));
  const r = sb.packs(['install', 'review-gate', '--yes']);
  const s = sb.packs(['status', '--no-trust-check']);
  ok('status reports it too', /An earlier review-gate install is here/.test(s.out), s.out);
  ok('…and the old log is untouched and still where it was', r.code === 0 && sb.read(path.join(sb.home, '.claude/review-log/review-log.jsonl')) === '{"type":"review"}\n' && !fs.existsSync(path.join(sb.home, '.agent-config-studio/review-log')));
}

console.log('\nthe shared runtime stays while a guard left in place still uses it');
{
  const sb = box('guard-runtime', { clis: ['claude', 'codex'] });
  const rt = path.join(sb.home, '.agent-config-studio/review-gate');
  const hooksJson = path.join(sb.env.CODEX_HOME, 'hooks.json');
  const i = sb.packs(['install', 'review-gate', '--part', 'agent-guard', '--harness', 'claude', '--yes']);
  // The Codex guard added by hand with the runtime's own installer: the pack's uninstall leaves it in place.
  const own = sb.run(process.execPath, [path.join(rt, 'hooks/install-agent-guard.mjs'), 'install', '--no-claude']);
  const p = sb.json(['uninstall', 'review-gate', '--dry-run']);
  const rows = (p.data?.preview || []).filter((r) => r.path?.startsWith(rt + path.sep) && r.action !== 'keep');
  const u = sb.packs(['uninstall', 'review-gate', '--yes']);
  const command = JSON.parse(sb.read(hooksJson) || '{}').hooks?.PreToolUse?.[0]?.hooks?.[0]?.command;
  ok('uninstalling the last runtime user keeps the runtime while the Codex guard left in place calls it, and the preview and notes say so',
    i.code === 0 && own.code === 0 && u.code === 0 && rows.length === 0 && p.data.notes.some((n) => /shared review runtime stays: the Codex agent guard/.test(n))
      && /shared review runtime stays/.test(u.out) && command && fs.existsSync(command) && fs.existsSync(path.join(rt, 'hooks/agent-guard.mjs')) && !sb.state().packs['review-gate'],
    `${i.out}\n${own.out}\n${JSON.stringify(p.data?.preview)}\n${u.out}\n${command}`);
}

console.log('\nC16 two installs at once leave a valid state.json');
{
  const sb = box('c16', { clis: ['claude', 'codex'] });
  const start = (pack) => new Promise((resolve) => {
    const c = track(spawn(process.execPath, [PACKS, 'install', pack, '--yes'], { env: sb.env, cwd: sb.root }));
    let out = '';
    c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; });
    c.on('exit', (code) => resolve({ code, out }));
  });
  const stateOrNull = () => { try { return sb.state(); } catch { return null; } };
  for (let round = 0; round < 3; round++) {
    // Every round is checked; only round one logs its passes (a later round logs only a failure, naming the round).
    const check = round === 0 ? ok : (name, cond, detail) => { if (!cond) ok(`${name} (round ${round + 1})`, cond, detail); };
    const results = await Promise.all(['advisor', 'handoff', 'second-opinion'].map(start));
    check('C16 three simultaneous installs all succeed', results.every((x) => x.code === 0), results.map((x) => x.out).join('\n---\n'));
    const st = stateOrNull();
    check('C16 …and state.json is valid JSON recording all three', st && ['advisor', 'handoff', 'second-opinion'].every((id) => st.packs[id]?.parts), JSON.stringify(Object.keys(st?.packs || {})));
    check('C16 …and no lock is left behind', !fs.existsSync(path.join(sb.home, '.agent-config-studio/packs/state.json.lock')));
    const un = await Promise.all(['advisor', 'handoff', 'second-opinion'].map((p) => new Promise((resolve) => {
      const c = track(spawn(process.execPath, [PACKS, 'uninstall', p, '--yes'], { env: sb.env, cwd: sb.root }));
      c.on('exit', (code) => resolve(code));
    })));
    const after = stateOrNull();
    check('C16 three simultaneous uninstalls succeed and leave an empty, valid state', un.every((c) => c === 0) && after && Object.keys(after.packs).length === 0, JSON.stringify(after));
    check('C16 …and no lock is left behind after them', !fs.existsSync(path.join(sb.home, '.agent-config-studio/packs/state.json.lock')));
  }
  // A lock left by a crashed writer (its pid is gone) is taken over.
  fs.writeFileSync(path.join(sb.home, '.agent-config-studio/packs/state.json.lock'), '999999\n');
  const r = sb.packs(['install', 'handoff', '--yes']);
  ok('C16 a crashed writer\'s lock is taken over', r.code === 0 && sb.state().packs.handoff, r.out);
}

console.log('\nreview-gate instructions for agy (~/.gemini/GEMINI.md)');
{
  const sb = box('agy-inst', { clis: ['agy'], dirs: ['agy'] });
  const geminiMd = path.join(sb.home, '.gemini', 'GEMINI.md');
  const rulesDir = path.join(sb.home, '.gemini', 'config', 'rules');
  const r = sb.packs(['install', 'review-gate', '--part', 'instructions', '--harness', 'agy', '--yes']);
  const text = sb.read(geminiMd) || '';
  ok('agy satisfies review-gate CLI requirement and installs the instructions block into ~/.gemini/GEMINI.md',
    r.code === 0 && text.includes('<!-- acs-pack:review-gate/instructions begin -->') && text.includes('<!-- acs-pack:review-gate/instructions end -->'), r.out);
  ok('…and writes nothing under ~/.gemini/config/rules/', !fs.existsSync(rulesDir));
  const st = sb.json(['status', 'review-gate', '--no-trust-check']);
  const part = st.data?.packs?.[0]?.parts?.find((p) => p.id === 'instructions');
  ok('status reports review-gate/instructions installed for agy', part?.statuses?.join() === 'installed' && part?.harnesses?.join() === 'agy', JSON.stringify(part));
  const un = sb.packs(['uninstall', 'review-gate', '--yes']);
  ok('uninstalling removes the created GEMINI.md cleanly', un.code === 0 && !fs.existsSync(geminiMd), un.out);

  // Other harnesses' installs are unchanged when agy is not present.
  const other = box('no-agy-inst', { clis: ['claude', 'codex'] });
  const ro = other.packs(['install', 'review-gate', '--part', 'instructions', '--yes']);
  ok('without agy, review-gate instructions writes CLAUDE.md and AGENTS.md only (no ~/.gemini)',
    ro.code === 0 && fs.existsSync(path.join(other.home, '.claude', 'CLAUDE.md'))
      && fs.existsSync(path.join(other.env.CODEX_HOME, 'AGENTS.md'))
      && !fs.existsSync(path.join(other.home, '.gemini')), ro.out);
}

console.log('\nreview-gate instructions: harness limitBytes (agy 24,000-byte limit)');
{
  const body = fs.readFileSync(path.join(ROOT, 'packs', 'review-gate', 'instructions', 'review-gate.md'), 'utf8');
  const addedBytes = 1 + Buffer.byteLength(renderBlock('review-gate/instructions', body), 'utf8');
  const exactPrefix = `${'x'.repeat(24_000 - addedBytes - 1)}\n`;
  const overPrefix = `${'x'.repeat(24_000 - addedBytes)}\n`;
  // 'é' is 2 UTF-8 bytes and 1 JS code unit: string length stays 24,000 while UTF-8 byte length is 24,001.
  const utf8OverPrefix = `é${'x'.repeat(24_000 - addedBytes - 2)}\n`;

  const sb = box('agy-limit', { clis: ['claude', 'agy'], dirs: ['claude', 'agy'] });
  const geminiMd = path.join(sb.home, '.gemini', 'GEMINI.md');
  const claudeMd = path.join(sb.home, '.claude', 'CLAUDE.md');
  fs.writeFileSync(claudeMd, '# Claude\n');
  fs.writeFileSync(geminiMd, overPrefix);

  const before = tree(sb.home);
  const dry = sb.json(['install', 'review-gate', '--part', 'instructions', '--dry-run']);
  ok('agy install over 24,000 bytes (24,001) is refused in the plan, naming both numbers',
    dry.code === 1 && dry.data?.refusals?.some((r) => r.includes('~/.gemini/GEMINI.md') && r.includes('24001') && r.includes('24000')), dry.out);
  const res = sb.packs(['install', 'review-gate', '--part', 'instructions', '--yes']);
  ok('…and install --yes refuses before writing anything (CLAUDE.md, GEMINI.md and state unchanged)',
    res.code === 1 && res.out.includes('24001') && res.out.includes('24000') && changed(before, tree(sb.home)).length === 0, `${res.out}\n${changed(before, tree(sb.home)).join(' ')}`);

  // The Packs card's planView sees the same refusal.
  const cardScript = path.join(sb.root, 'card-plan.mjs');
  fs.writeFileSync(cardScript, `
    const R = await import(${JSON.stringify(path.join(ROOT, 'lib/packs-routes.js'))});
    const P = await import(${JSON.stringify(path.join(ROOT, 'lib/packs.js'))});
    const m = P.machine();
    const view = R.planView(R.buildPlan({ action: 'install', pack: 'review-gate', opts: { parts: ['instructions'], harnesses: ['agy'] } }, m), m);
    console.log(JSON.stringify(view.refusals));
  `);
  const card = sb.run(process.execPath, [cardScript]);
  ok('Packs card planView shows the same size-limit refusal',
    card.code === 0 && card.stdout.includes('~/.gemini/GEMINI.md') && card.stdout.includes('24001') && card.stdout.includes('24000'), card.out);

  // Multi-byte UTF-8 counts UTF-8 bytes, not JS string length.
  fs.writeFileSync(geminiMd, utf8OverPrefix);
  const utf8Dry = sb.json(['install', 'review-gate', '--part', 'instructions', '--harness', 'agy', '--dry-run']);
  ok('limitBytes checks UTF-8 byte length (multi-byte character at 24,001 bytes refused)',
    utf8Dry.code === 1 && utf8Dry.data?.refusals?.some((r) => r.includes('24001') && r.includes('24000')), utf8Dry.out);

  // Exact 24,000-byte boundary is accepted.
  fs.writeFileSync(geminiMd, exactPrefix);
  const okAtLimit = sb.packs(['install', 'review-gate', '--part', 'instructions', '--harness', 'agy', '--yes']);
  ok('agy accepts an install of exactly 24,000 bytes',
    okAtLimit.code === 0 && fs.statSync(geminiMd).size === 24_000 && sb.read(geminiMd).startsWith(exactPrefix), okAtLimit.out);

  // Uninstall removing the block is never refused for size, even when the remaining file is over 24,000 bytes.
  const extra = `\n${'z'.repeat(25_000)}\n`;
  fs.appendFileSync(geminiMd, extra);
  const un = sb.packs(['uninstall', 'review-gate', '--yes']);
  const afterUn = sb.read(geminiMd) || '';
  ok('uninstall removes the block even when GEMINI.md is over 24,000 bytes, keeping user content intact',
    un.code === 0 && !afterUn.includes('<!-- acs-pack:review-gate/instructions') && afterUn === `${exactPrefix}${extra}` && fs.statSync(geminiMd).size > 24_000, un.out);

  // Harnesses without limitBytes behave as before (files over 24,000 bytes succeed).
  const big = box('no-limit', { clis: ['claude', 'codex'] });
  const bigClaude = path.join(big.home, '.claude', 'CLAUDE.md');
  const bigCodex = path.join(big.env.CODEX_HOME, 'AGENTS.md');
  const pad = `${'y'.repeat(25_000)}\n`;
  fs.writeFileSync(bigClaude, pad);
  fs.writeFileSync(bigCodex, pad);
  const bigRes = big.packs(['install', 'review-gate', '--part', 'instructions', '--yes']);
  ok('harnesses without limitBytes still accept files over 24,000 bytes',
    bigRes.code === 0 && fs.statSync(bigClaude).size > 25_000 && fs.statSync(bigCodex).size > 25_000
      && big.read(bigClaude).includes('<!-- acs-pack:review-gate/instructions begin -->')
      && big.read(bigCodex).includes('<!-- acs-pack:review-gate/instructions begin -->'), bigRes.out);

  // Linked instruction file: ~/.gemini/GEMINI.md -> ~/.codex/AGENTS.md applies agy's limit when installing for codex.
  const linked = box('agy-link-limit', { clis: ['codex', 'agy'], dirs: ['codex', 'agy'] });
  const linkedCodex = path.join(linked.env.CODEX_HOME, 'AGENTS.md');
  const linkedGemini = path.join(linked.home, '.gemini', 'GEMINI.md');
  fs.writeFileSync(linkedCodex, overPrefix);
  fs.symlinkSync(linkedCodex, linkedGemini);
  const linkedBefore = tree(linked.home);
  const linkedDry = linked.json(['install', 'review-gate', '--part', 'instructions', '--harness', 'codex', '--dry-run']);
  ok('when GEMINI.md links to AGENTS.md, installing for codex over 24,000 bytes is refused in the plan, naming both numbers',
    linkedDry.code === 1 && linkedDry.data?.refusals?.some((r) => r.includes('24001') && r.includes('24000')), linkedDry.out);
  const linkedYes = linked.packs(['install', 'review-gate', '--part', 'instructions', '--harness', 'codex', '--yes']);
  ok('…and install --yes for codex refuses before writing anything',
    linkedYes.code === 1 && linkedYes.out.includes('24001') && linkedYes.out.includes('24000')
      && changed(linkedBefore, tree(linked.home)).length === 0, `${linkedYes.out}\n${changed(linkedBefore, tree(linked.home)).join(' ')}`);

  // Packs card planView sees the same linked refusal when only codex is selected.
  const linkedCardScript = path.join(linked.root, 'card-linked.mjs');
  fs.writeFileSync(linkedCardScript, `
    const R = await import(${JSON.stringify(path.join(ROOT, 'lib/packs-routes.js'))});
    const P = await import(${JSON.stringify(path.join(ROOT, 'lib/packs.js'))});
    const m = P.machine();
    const view = R.planView(R.buildPlan({ action: 'install', pack: 'review-gate', opts: { parts: ['instructions'], harnesses: ['codex'] } }, m), m);
    console.log(JSON.stringify(view.refusals));
  `);
  const linkedCard = linked.run(process.execPath, [linkedCardScript]);
  ok('Packs card planView shows the linked size-limit refusal when selecting codex',
    linkedCard.code === 0 && linkedCard.stdout.includes('24001') && linkedCard.stdout.includes('24000'), linkedCard.out);

  // Reverse direction: AGENTS.md -> GEMINI.md over 24,000 bytes also refuses codex install.
  fs.rmSync(linkedGemini);
  fs.rmSync(linkedCodex);
  fs.writeFileSync(linkedGemini, overPrefix);
  fs.symlinkSync(linkedGemini, linkedCodex);
  const revDry = linked.json(['install', 'review-gate', '--part', 'instructions', '--harness', 'codex', '--dry-run']);
  ok('when AGENTS.md links to GEMINI.md, installing for codex over 24,000 bytes is refused, naming both numbers',
    revDry.code === 1 && revDry.data?.refusals?.some((r) => r.includes('24001') && r.includes('24000')), revDry.out);

  // Exact 24,000 bytes through the linked codex target succeeds.
  fs.writeFileSync(linkedGemini, exactPrefix);
  const linkedOk = linked.packs(['install', 'review-gate', '--part', 'instructions', '--harness', 'codex', '--yes']);
  ok('when linked to GEMINI.md, installing for codex at exactly 24,000 bytes succeeds',
    linkedOk.code === 0 && fs.statSync(linkedGemini).size === 24_000, linkedOk.out);

  // GEMINI.md -> ~/.codex/agents.md while the file on disk is AGENTS.md: the same file in another case.
  const cased = box('agy-link-case', { clis: ['codex', 'agy'], dirs: ['codex', 'agy'] });
  const casedCodex = path.join(cased.env.CODEX_HOME, 'AGENTS.md');
  const casedGemini = path.join(cased.home, '.gemini', 'GEMINI.md');
  fs.writeFileSync(casedCodex, overPrefix);
  if (!fs.existsSync(path.join(cased.env.CODEX_HOME, 'agents.md'))) {
    console.log('  skip a link whose target differs only in case: this disk is case-sensitive');
  } else {
    fs.symlinkSync(path.join(cased.env.CODEX_HOME, 'agents.md'), casedGemini);
    const casedBefore = tree(cased.home);
    const casedYes = cased.packs(['install', 'review-gate', '--part', 'instructions', '--harness', 'codex', '--yes']);
    ok('when GEMINI.md links to ~/.codex/agents.md (file named AGENTS.md), installing for codex over 24,000 bytes is refused',
      casedYes.code === 1 && casedYes.out.includes('24001') && casedYes.out.includes('24000')
        && changed(casedBefore, tree(cased.home)).length === 0, `${casedYes.out}\n${changed(casedBefore, tree(cased.home)).join(' ')}`);
  }
}

for (const b of boxes) b.cleanup();
assertRealHomesUnchanged(realBefore, ok);
done();
