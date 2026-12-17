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

// Each `orca` command the skill may run, as its `--help` on Orca 1.4.309 gives it: positional arguments (pos: how many
// are required, max: how many are allowed), required flags, and the flags it takes with a value (val) or without (bool).
// A known command named with no arguments at all is a reference in prose (`orca agent show` lists …), not a command
// to run, so it passes; a command with any argument is checked in full.
const SIGS = {
  status: { bool: ['--json'] },
  open: { bool: ['--json'] },
  chat: {},
  'worktree create': { req: ['--name'], val: ['--name'] },
  'skills get': { pos: 1, val: ['--reference'], bool: ['--references', '--full', '--json'] },
  'repo list': { bool: ['--json'] },
  'repo add': { req: ['--path'], val: ['--path', '--kind'], bool: ['--json'] },
  'repo set': { req: ['--repo'], val: ['--repo', '--external-worktree-visibility', '--browser-profile'], bool: ['--json'], values: { '--external-worktree-visibility': ['show', 'hide', 'inherit'] } },
  'repo show': { req: ['--repo'], val: ['--repo'], bool: ['--json'] },
  'agent installed': { val: ['--worktree'], bool: ['--json'] },
  'agent launch': { req: ['--agent'], val: ['--agent', '--worktree', '--prompt', '--model', '--effort', '--surface', '--retry-launch'], bool: ['--focus', '--json'], values: { '--surface': ['chat', 'terminal'] } },
  'agent list': { val: ['--worktree', '--state'], bool: ['--json'] },
  'agent show': { pos: 1, val: ['--id'], bool: ['--json'] },
  'agent read': { pos: 1, val: ['--id', '--limit'], bool: ['--json'] },
  'agent send': { pos: 2, val: ['--id', '--text', '--retry-request'], bool: ['--now', '--json'] },
  'agent wait': { pos: 1, val: ['--timeout'], bool: ['--json'] },
  'orchestration send': { req: ['--subject'], val: ['--to', '--type', '--subject', '--body', '--body-file', '--priority', '--thread-id'], bool: ['--json'], values: { '--type': ['status', 'question', 'handoff', 'dispatch'] } },
  'terminal close': { val: ['--terminal', '--worktree'], bool: ['--tab', '--all', '--json'] },
};
const tokens = (cmd) => cmd.match(/'[^']*'|"[^"]*"|(?:[^\s<'"]|<[^>]*>)+/g) || [];
/** Why one `orca …` command line does not match its 1.4.309 signature, or '' when it does. */
function checkCommand(cmd) {
  const t = tokens(cmd.replace(/\s+/g, ' ').trim());
  if (t.shift() !== 'orca') return `${cmd}: not an orca command`;
  const key = SIGS[`${t[0]} ${t[1]}`] ? `${t[0]} ${t[1]}` : t[0];
  const sig = SIGS[key];
  if (!sig) return `${cmd}: unknown command`;
  const rest = t.slice(key.split(' ').length);
  if (!rest.length) return '';
  const flags = new Set(), pos = [];
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (!a.startsWith('--')) { pos.push(a); continue; }
    if ((sig.bool || []).includes(a)) { flags.add(a); continue; }
    if (!(sig.val || []).includes(a)) return `${cmd}: ${key} has no flag ${a}`;
    const v = rest[++i];
    if (v === undefined || v.startsWith('--')) return `${cmd}: ${a} needs a value`;
    if (sig.values?.[a] && !sig.values[a].includes(v)) return `${cmd}: ${a} takes ${sig.values[a].join('|')}, not ${v}`;
    flags.add(a);
  }
  const missing = (sig.req || []).filter((f) => !flags.has(f));
  if (missing.length) return `${cmd}: missing ${missing.join(', ')}`;
  if (pos.length !== (sig.pos || 0)) return `${cmd}: ${key} takes ${sig.pos || 0} positional argument(s), got ${pos.length}`;
  return '';
}
/** Every orca command in a skill: inline code spans (which may wrap a line) and lines inside fenced blocks. */
function commandsIn(s) {
  const fenced = [...s.matchAll(/```[^\n]*\n([\s\S]*?)```/g)].flatMap((m) => m[1].split('\n').map((l) => l.trim()).filter((l) => l.startsWith('orca ')));
  const inline = [...s.replace(/```[\s\S]*?```/g, '').matchAll(/`(orca [^`]+)`/g)].map((m) => m[1]);
  return [...fenced, ...inline].map((c) => c.replace(/\s+/g, ' ').trim());
}

console.log('\norca: the command check itself');
{
  ok('a launch as the skill writes it passes', checkCommand("orca agent launch --agent claude --worktree path:<root path> --surface chat --prompt 'hi' --json") === '');
  ok('an unknown launch flag fails', /has no flag --bogus/.test(checkCommand("orca agent launch --agent claude --bogus x --json")));
  ok('a launch without its required --agent fails', /missing --agent/.test(checkCommand("orca agent launch --worktree path:<p> --json")));
  ok('repo add without its required --path fails', /missing --path/.test(checkCommand('orca repo add --json')));
  ok('agent read without its session id fails', /positional/.test(checkCommand('orca agent read --limit 5 --json')));
  ok('a flag missing its value fails', /needs a value/.test(checkCommand('orca agent list --worktree --json')));
  ok('a value outside the documented set fails', /takes chat\|terminal/.test(checkCommand('orca agent launch --agent claude --surface window')));
  ok('an unknown command fails', /unknown command/.test(checkCommand('orca agent kill orca_session_id:<id>')));
  ok('a known command named in prose, with no arguments, passes', checkCommand('orca agent show') === '' && /unknown command/.test(checkCommand('orca agent kill')));
  ok('a fenced command is extracted', commandsIn('x\n```\norca agent launch --agent a --bogus\n```\n').length === 1);
}

console.log('\norca: what the skill says');
for (const h of ['claude', 'codex']) {
  const s = source(h);
  const cmds = commandsIn(s);
  const bad = cmds.map(checkCommand).filter(Boolean);
  ok(`${h}: every orca command, inline and fenced, matches its Orca 1.4.309 signature`, cmds.length > 20 && bad.length === 0, bad.join(' | '));
  ok(`${h}: …the two fenced launches among them`, cmds.filter((c) => c.startsWith('orca agent launch')).length >= 2);
  ok(`${h}: it loads Orca's own guide before any command`, s.indexOf('orca skills get orca-cli') > 0
    && s.indexOf('orca skills get orca-cli') < s.indexOf('orca agent launch') && s.includes('ORCA_CLI_COMMAND'));
  const flat = s.replace(/\s+/g, ' ');
  const worktreeRule = ['Get the worktree from the first of these that applies, and keep its path and branch:',
    "- Orca runs the session: use Orca's own worktree, `orca worktree create --name <name>`, named for the goal,",
    '- Another app or harness runs the session and supplies a worktree: use the worktree it supplies.',
    "- Only when neither supplies one: run `git worktree add` beside the project's trunk, on a branch named for the goal from the latest base, never in a temp or scratch folder."];
  const at = worktreeRule.map((line) => flat.indexOf(line));
  ok(`${h}: sessions and builders launch as chats into a path; a builder's worktree comes from Orca, else the app or harness that supplies one, else git worktree add, in that order, never wnew`,
    (s.match(/orca agent launch --agent <id> --worktree path:<[a-z ]+path> --surface chat/g) || []).length === 2
    && at.every((n, k) => n >= 0 && (k === 0 || n > at[k - 1]))
    && !flat.slice(0, at[3]).includes('git worktree add')
    && !/\bwnew\b/.test(s) && !/Never `orca worktree create`/.test(s), JSON.stringify(at));
  const build = h === 'claude' ? '/build' : 'the build skill';
  const Build = h === 'claude' ? '/build' : 'The build skill';
  ok(`${h}: a builder chat is ${build}'s app-delegate route, and ${build}'s dispatch section owns the rest of the launch`,
    flat.includes(`${build}'s "app delegate shown in the thread" route`)
    && flat.includes(`${Build}'s dispatch section owns the rest of a builder launch: the recorded model and effort, the build-log record, and that builders never run reviews, grades or other models.`));
  ok(`${h}: review-gate reviews stay with the review script`, /`\/pr-review` and `\/code-review` keep running headless/.test(s));
  ok(`${h}: the root is the registered path (primary checkout or trunk), and setup adds the primary only after checking both`,
    s.includes('The root is the path Orca has registered') && s.includes('add the primary checkout')
    && s.indexOf('If either path is already there') < s.indexOf('orca repo add'));
  ok(`${h}: free text goes in single quotes; no command template puts it in double quotes`, s.includes('**Quoting.**')
    && !cmds.some((c) => /"<[^>]*>"/.test(c) || /--prompt "/.test(c)) && !/cmux send [^`]*"/.test(s));
  ok(`${h}: mail goes to a chat by session id and to a terminal agent by its handle`, s.includes('the terminal handle (`term_…`')
    && /orca orchestration send --to <terminal handle>/.test(s.replace(/\s+/g, ' ')));
  ok(`${h}: a moved session carries its worktree and branch, and the new chat enters that worktree before reading`,
    s.includes('the folder it was working in') && s.includes('move into that worktree before reading it'));
  ok(`${h}: the old session ends only after the new one is confirmed`, s.indexOf('Confirm the new chat started and took the handoff') > 0
    && s.indexOf('Confirm the new chat started and took the handoff') < s.indexOf('Only then end the old session'));
  ok(`${h}: closing an old terminal agent closes its pane, never the whole tab`, cmds.some((c) => c === 'orca terminal close --terminal <handle> --json')
    && !cmds.some((c) => c.startsWith('orca terminal close') && c.includes('--tab')));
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
