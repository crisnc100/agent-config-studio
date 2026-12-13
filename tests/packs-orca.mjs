/**
 * The orca pack through acs packs (builds/orca-skill/plan.md): the orca-workflow skill installs into the Claude,
 * Codex and Antigravity skill folders as shipped, status calls it installed, and uninstall removes it. The skill
 * names only the Orca commands checked against Orca 1.4.309, and sends the agent to Orca's own guide first.
 * Temp HOME, stub CLIs; no orca command and no model CLI is ever run.
 */
import fs from 'node:fs';
import path from 'node:path';
import { snapshotRealHomes, assertRealHomesUnchanged } from './real-home.mjs';
import { ROOT, changed, sandbox, tests, tree } from './fixtures/packs-sandbox.mjs';

const realBefore = snapshotRealHomes();
const { ok, done } = tests();
const boxes = [];
const box = (...a) => { const b = sandbox(...a); boxes.push(b); return b; };
const source = (h) => fs.readFileSync(path.join(ROOT, 'packs/orca/skills', h, 'orca-workflow/SKILL.md'), 'utf8');

// The `orca <group> <command>` forms the skill may name: each was read from `--help` on Orca 1.4.309.
const VERIFIED = new Set(['skills get', 'repo list', 'repo add', 'repo set', 'repo show', 'agent installed', 'agent launch',
  'agent list', 'agent show', 'agent read', 'agent send', 'agent wait', 'orchestration send', 'terminal close', 'worktree create', 'status', 'open', 'chat']);

console.log('\norca: what the skill says');
for (const h of ['claude', 'codex']) {
  const s = source(h);
  const named = [...s.matchAll(/`orca ([a-z-]+)(?: ([a-z][a-z-]*))?/g)].map((m) => (m[2] ? `${m[1]} ${m[2]}` : m[1]));
  ok(`${h}: every orca command it names is one checked against Orca 1.4.309`, named.length > 10 && named.every((c) => VERIFIED.has(c)),
    named.filter((c) => !VERIFIED.has(c)).join(', '));
  ok(`${h}: it loads Orca's own guide before any command`, s.indexOf('orca skills get orca-cli') > 0
    && s.indexOf('orca skills get orca-cli') < s.indexOf('orca agent launch') && s.includes('ORCA_CLI_COMMAND'));
  ok(`${h}: sessions and builders launch as chats into a path, and worktrees come from wnew`,
    (s.match(/orca agent launch --agent <id> --worktree path:<[a-z ]+path> --surface chat/g) || []).length === 2
    && s.includes('wnew <name>') && /Never `orca worktree create`/.test(s));
  ok(`${h}: review-gate reviews stay with the review script`, /`\/pr-review` and `\/code-review` keep running headless/.test(s));
  ok(`${h}: the old session ends only after the new one is confirmed`, s.indexOf('Confirm it started before touching the old one') > 0
    && s.indexOf('Confirm it started before touching the old one') < s.indexOf('Only then end the old session'));
}

console.log('\norca: install, status, uninstall');
{
  const sb = box('orca', { clis: ['claude', 'codex', 'agy'], modelId: false });
  const before = tree(sb.home);
  const dirs = { claude: path.join(sb.home, '.claude/skills/orca-workflow'), codex: path.join(sb.env.CODEX_HOME, 'skills/orca-workflow'),
    agy: path.join(sb.home, '.gemini/config/skills/orca-workflow') };
  const r = sb.packs(['install', 'orca', '--yes']);
  ok('orca installs without model-id on PATH', r.code === 0, r.out);
  ok('…into the Claude Code, Codex and Antigravity skill folders, as the pack ships it (agy gets the Claude variant)',
    sb.read(path.join(dirs.claude, 'SKILL.md')) === source('claude') && sb.read(path.join(dirs.codex, 'SKILL.md')) === source('codex')
    && sb.read(path.join(dirs.agy, 'SKILL.md')) === source('claude'), r.out);
  const outside = changed(before, tree(sb.home)).filter((p) => !Object.values(dirs).some((d) => p.startsWith(d) || path.dirname(d).startsWith(p))
    && !p.startsWith(path.join(sb.home, '.agent-config-studio')));
  ok('…and touches nothing outside those folders and the pack state', outside.length === 0, outside.join(' '));

  const st = sb.json(['status']);
  const row = st.data?.packs?.find((x) => x.id === 'orca');
  ok('status calls it installed', row?.parts?.[0]?.statuses?.join() === 'installed', JSON.stringify(row));

  const u = sb.packs(['uninstall', 'orca', '--yes']);
  ok('uninstall removes all three skill folders', u.code === 0 && Object.values(dirs).every((d) => !fs.existsSync(d)), u.out);
  ok('…and leaves no record of the pack', !sb.state().packs.orca);
}

console.log('\norca: one harness');
{
  const sb = box('orca-claude', { clis: ['claude'], modelId: false });
  const r = sb.packs(['install', 'orca', '--harness', 'claude', '--yes']);
  ok('--harness claude installs only the Claude Code skill', r.code === 0 && fs.existsSync(path.join(sb.home, '.claude/skills/orca-workflow/SKILL.md'))
    && !fs.existsSync(path.join(sb.env.CODEX_HOME, 'skills/orca-workflow')) && !fs.existsSync(path.join(sb.home, '.gemini/config/skills/orca-workflow')), r.out);
}

for (const b of boxes) b.cleanup();
assertRealHomesUnchanged(realBefore, ok);
done();
