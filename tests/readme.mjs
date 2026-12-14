/**
 * The README tells the truth (builds/ready-for-strangers criterion 1, B3, B10):
 *
 *   - its install and sign-in commands are commands.md's, character for
 *     character;
 *   - every command in a fenced block in README.md or in docs/guide.md outside
 *     Get started exists (each `acs` subcommand is in `acs help`, each
 *     `model-id` flag in its usage line, each worktree command is defined by
 *     wt.zsh) or is run by tests/stranger.mjs; Get started's own blocks are
 *     run by tests/stranger.mjs;
 *   - it makes no absolute privacy claim the code cannot keep, and it names
 *     each outbound call and credential read the code makes;
 *   - its concrete facts — port, containment flags, the CLIs' homes, the files
 *     an edit folder exposes, the session limit, where the Assist picker
 *     lives — are read from the code and compared.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readCommands } from '../lib/setup-commands.js';
import { HARNESSES } from '../lib/harness.js';
import { EDIT_GRANTS } from '../lib/roots.js';
import { readme, guide, blocks, section, getStartedCommands } from './fixtures/readme.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ok   ${name}`); }
  else { fail++; console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`); }
};
const text = guide();
const readmeText = readme();
const src = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

console.log('\nreadme: commands');
const table = readCommands();
const started = section('Get started', text);
const readmeNeed = section('What you need', readmeText);
const CLI_LABELS = new Map([
  ['Claude Code', 'claude'],
  ['Codex', 'codex'],
  ['Grok', 'grok'],
]);
const splitTableRow = (line) => {
  const trimmed = line.trim();
  const inner = trimmed.slice(1, trimmed.endsWith('|') ? -1 : undefined);
  return inner.split(/(?<!\\)\|/).map((c) => c.trim());
};
const uncodeCell = (cell) => {
  const m = cell.match(/^`([^`]+)`$/);
  return m ? m[1].replace(/\\\|/g, '|') : null;
};
function checkCliTable(sec, cmdTable) {
  const lines = sec.split('\n');
  const errors = [];
  const byCli = new Map();
  let tableCount = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    const sep = (lines[i + 1] || '').trim();
    if (!(line.startsWith('|') && line.endsWith('|') && /^\|(?:\s*:?-{3,}:?\s*\|)+$/.test(sep))) continue;
    tableCount++;
    const header = splitTableRow(line);
    if (header.length !== 3 || header[0] !== 'CLI' || header[1] !== 'Install' || header[2] !== 'Sign in') {
      errors.push(`unexpected header: ${JSON.stringify(header)}`);
    }
    i += 2;
    for (; i < lines.length; i++) {
      const rowLine = lines[i].trim();
      if (!rowLine.startsWith('|')) { i--; break; }
      if (!rowLine.endsWith('|')) { errors.push(`malformed row: ${rowLine}`); continue; }
      const cells = splitTableRow(rowLine);
      if (cells.length !== 3) {
        errors.push(`row has ${cells.length} cells: ${cells.join(' | ')}`);
        continue;
      }
      const [label, installCell, signinCell] = cells;
      const cli = CLI_LABELS.get(label);
      if (!cli) { errors.push(`unknown CLI row: ${label}`); continue; }
      if (byCli.has(cli)) { errors.push(`duplicate CLI row: ${label}`); continue; }
      const install = uncodeCell(installCell);
      const signin = uncodeCell(signinCell);
      byCli.set(cli, { label, install, signin, installCell, signinCell });
      const wantInstall = cmdTable[`install.${cli}`]?.command;
      const wantSignin = cmdTable[`signin.${cli}`]?.command;
      if (!wantInstall || install !== wantInstall) {
        errors.push(`${label} install: got ${JSON.stringify(install)}, want ${JSON.stringify(wantInstall)}`);
      }
      if (!wantSignin || signin !== wantSignin) {
        errors.push(`${label} sign-in: got ${JSON.stringify(signin)}, want ${JSON.stringify(wantSignin)}`);
      }
    }
  }

  if (tableCount !== 1) errors.push(`expected 1 CLI table, found ${tableCount}`);
  for (const [label, cli] of CLI_LABELS) {
    if (!byCli.has(cli)) errors.push(`missing CLI row: ${label}`);
  }
  return { byCli, errors };
}

const guideCliTable = checkCliTable(started, table);
const readmeCliTable = checkCliTable(readmeNeed, table);
for (const cli of ['claude', 'codex', 'grok']) {
  for (const kind of ['install', 'signin']) {
    const want = table[`${kind}.${cli}`]?.command;
    // In a table cell a pipe is written \| — the same escape commands.md uses.
    const cell = want ? `\`${want.replace(/\|/g, '\\|')}\`` : '';
    const cellKey = `${kind}Cell`;
    const guideRow = guideCliTable.byCli.get(cli);
    const readmeRow = readmeCliTable.byCli.get(cli);
    ok(`1 Get started (guide) shows commands.md's ${kind}.${cli} in its row`,
      !!want && guideRow?.[kind] === want && guideRow?.[cellKey] === cell, guideRow?.[kind] ?? 'missing row');
    ok(`1 README What you need shows commands.md's ${kind}.${cli} in its row`,
      !!want && readmeRow?.[kind] === want && readmeRow?.[cellKey] === cell, readmeRow?.[kind] ?? 'missing row');
  }
}
ok('1 every row and column in the guide CLI table matches commands.md for its CLI',
  guideCliTable.errors.length === 0, guideCliTable.errors.join(' | '));
ok('1 every row and column in the README CLI table matches commands.md for its CLI',
  readmeCliTable.errors.length === 0, readmeCliTable.errors.join(' | '));
const swapSignin = (s) => s
  .replace('`claude auth login`', '__SWAP__')
  .replace('`codex login`', '`claude auth login`')
  .replace('__SWAP__', '`codex login`');
ok('1 the CLI table audit rejects swapping sign-in commands between rows (guide and README)',
  checkCliTable(swapSignin(started), table).errors.length > 0 &&
  checkCliTable(swapSignin(readmeNeed), table).errors.length > 0);
ok('B10 Get started has command blocks for tests/stranger.mjs to run', getStartedCommands().length >= 6, getStartedCommands().join(' | '));
const readmeStart = blocks(section('Start it', readmeText)).flatMap((b) => b.lines);
ok('1 README Start it starts with `npx agent-config-studio`', readmeStart.length === 1 && readmeStart[0] === 'npx agent-config-studio', readmeStart.join(' | '));

const help = spawnSync('/bin/sh', [path.join(ROOT, 'bin', 'acs'), 'help'], { encoding: 'utf8', env: { ...process.env, ACS_NO_UPDATE: '1' } });
ok('acs help exits 0', help.status === 0, help.stderr);
const subs = new Set([...help.stdout.matchAll(/^\s+(?:usage: )?acs ([a-z-]+)/gm)].map((m) => m[1]));
const modelFlags = new Set([...src('bin/model-id').matchAll(/usage: model-id ([^'\n]+)'/g)]
  .flatMap((match) => match[1].match(/--[a-z-]+/g) ?? []));
const unknownModelFlag = (words) => words.slice(1).some((word) => {
  const flag = word.replace(/^\[|\]$/g, '');
  return flag.startsWith('--') && !modelFlags.has(flag);
});
const wtFns = new Set([...src('tools/worktree/wt.zsh').matchAll(/^([a-z]+)\s*\(\)\s*\{/gm)].map((m) => m[1]));
const agentHelp = spawnSync(process.execPath, [path.join(ROOT, 'bin/agent.mjs'), '--help'], { encoding: 'utf8' });
ok('acs-agent help exits 0', agentHelp.status === 0, agentHelp.stderr);
function agentProblem(words) {
  if (words[1] && !words[1].startsWith('-') && !new RegExp(`\\b${words[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(agentHelp.stdout)) return true;
  return words.some(w => /^--/.test(w) && w !== '--help' && !agentHelp.stdout.includes(w));
}
const executed = new Set(getStartedCommands());
function unknownFenced(fencedBlocks, skip = null) {
  const bad = [];
  for (const { lines } of fencedBlocks) {
    for (const line of lines) {
      const trimmed = line.trim();
      if (skip && skip.has(trimmed)) continue;
      const words = trimmed.split(/\s+/);
      if (words[0] === 'acs' || words[0] === './bin/acs') {
        if (words[1] && !words[1].startsWith('-') && !subs.has(words[1])) bad.push(line);
      } else if (words[0] === 'acs-agent') {
        if (agentProblem(words)) bad.push(line);
      } else if (words[0] === 'model-id') {
        if (unknownModelFlag(words)) bad.push(line);
      } else if (!wtFns.has(words[0])) {
        bad.push(line);
      }
    }
  }
  return bad;
}
const outside = blocks(text.replace(started, ''));
const unknown = unknownFenced(outside);
ok('1 every fenced command in the guide outside Get started exists (acs help, model-id usage, wt.zsh)', unknown.length === 0 && outside.length > 0, unknown.join(' | '));
const readmeBlocks = blocks(readmeText);
const readmeExecuted = new Set(readmeStart.map((line) => line.trim()).filter((line) => executed.has(line)));
const readmeUnknown = unknownFenced(readmeBlocks, readmeExecuted);
ok('1 every fenced command in README.md exists or is run by the stranger test', readmeUnknown.length === 0 && readmeBlocks.length > 0, readmeUnknown.join(' | '));
ok('1 the README fenced-command audit catches a planted bad block anywhere in README.md',
   unknownFenced(blocks(`${readmeText}\n\`\`\`sh\nacs surely-invalid\n\`\`\`\n`), readmeExecuted).includes('acs surely-invalid'));
ok('…and acs help lists what the README relies on', ['stop', 'install', 'uninstall', 'update', 'roots', 'usage', 'install-model-id', 'install-worktree', 'help'].every((s) => subs.has(s)), [...subs].join(','));
// Inline commands in prose (criterion 1, grade C1): every code span that
// starts with a command is run by tests/stranger.mjs (Get started's lines) or
// checked to exist here — each acs subcommand and flag against `acs help` and
// that subcommand's own usage text, model-id flags against its usage, the
// worktree commands against wt.zsh, the vendor CLI commands against
// commands.md or the probe record that ran their --help.
const CMD = /^(?:[A-Z_]+=\S+ )*(\.\/bin\/acs|acs-agent|acs|model-id|git|node|npm|npx|bunx|curl|claude|codex|grok|gh|direnv|hash|wtinit|wnew|wls|wgo|wtrunk|wenv|wclean|wdev|wrm|wtreg)(?: |$)/;
function inlineCommands(md) {
  const mdProse = md.replace(/^```[\s\S]*?^```$/gm, '');
  // A pipe in a table cell is written \| (as in commands.md).
  const mdSpans = [...new Set([...mdProse.matchAll(/`([^`]+)`/g)].map((m) => m[1].replace(/\s+/g, ' ').replace(/\\\|/g, '|').trim()))];
  return mdSpans.filter((sp) => CMD.test(sp) && sp !== 'node:sqlite');
}
const usageOf = {
  roots: src('bin/roots.mjs'), usage: src('bin/usage.mjs'), 'install-worktree': src('bin/install-worktree.mjs'),
  install: src('bin/acs-link.mjs'), uninstall: src('bin/acs-link.mjs'), packs: src('bin/packs.mjs'),
};
const knownVendor = new Map([
  ...Object.values(table).map((e) => [e.command, 'commands.md']),
  ['claude', 'the CLI itself'], ['grok', 'the CLI itself'], ['gh', 'the CLI itself'],
  ['codex app-server', 'lib/usage/codex-limits.js runs it (argv pinned by guards.mjs)'],
  ['grok agent stdio', 'lib/usage/grok-billing.js runs it (argv pinned by guards.mjs)'],
  ['grok inspect', 'lib/harness.js inspectGrok runs it (argv pinned by guards.mjs)'],
  ['grok mcp disable <name>', '`grok mcp disable --help`, recorded in builds/ready-for-strangers/grok-mcp.md'],
  ['git show <sha>:<path>', 'git itself'], ['node --version', 'node itself'], ['node', 'node itself'], ['hash -r', 'a shell builtin'],
  ['direnv allow', 'direnv itself, run by wt.zsh'],
]);
function checkAcsArgs(sp, args) {
  const unchecked = [];
  const sub = args[0] && !args[0].startsWith('-') ? args[0] : null;
  if (sub && !subs.has(sub)) return `${sp} (no such subcommand)`;
  // A sub-subcommand (`acs roots add`) must be one its own usage names.
  const verb = args[1];
  if (sub && usageOf[sub] && verb && !/^[-<\[~/.$]/.test(verb) && !new RegExp(`(^|[\\s|(])${verb.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([\\s|)]|$)`, 'm').test(usageOf[sub])) {
    return `${sp} (${sub} has no ${verb})`;
  }
  const flagsIn = sub ? (usageOf[sub] ?? help.stdout) : help.stdout;
  for (const f of args.filter((w) => /^-{1,2}[a-z]/.test(w.replace(/^\[/, '')))) {
    const flag = f.replace(/^\[|\]$/g, '');
    if (!flagsIn.includes(flag)) unchecked.push(`${sp} (flag ${flag} not in its usage)`);
  }
  const env = sp.match(/^((?:[A-Z_]+=\S+ )+)/)?.[1].trim().split(' ').map((a) => a.split('=')[0]) || [];
  for (const v of env) if (!help.stdout.includes(v)) unchecked.push(`${sp} (${v} not in acs help)`);
  return unchecked.length ? unchecked.join(' | ') : null;
}
// Why a span fails the audit, or null. A function so a planted bad span can
// prove the audit catches it (below).
function spanProblem(sp) {
  const unchecked = [];
  const words = sp.replace(/^(?:[A-Z_]+=\S+ )+/, '').split(' ');
  if (words[0] === 'acs' || words[0] === './bin/acs') {
    return checkAcsArgs(sp, words.slice(1));
  } else if (words[0] === 'npx' || words[0] === 'bunx') {
    if (words[1] !== 'agent-config-studio' && words[1] !== 'agent-config-studio@latest') {
      return `${sp} (unknown ${words[0]} package)`;
    }
    return checkAcsArgs(sp, words.slice(2));
  } else if (words[0] === 'acs-agent') {
    if (agentProblem(words)) unchecked.push(sp);
  } else if (words[0] === 'model-id') {
    if (unknownModelFlag(words)) unchecked.push(sp);
  } else if (wtFns.has(words[0])) {
    for (const f of words.filter((w) => /^\[?--/.test(w))) {
      if (!src('tools/worktree/wt.zsh').includes(f.replace(/^\[|\]$/g, ''))) unchecked.push(`${sp} (flag not in wt.zsh)`);
    }
  } else if (!knownVendor.has(sp)) {
    unchecked.push(sp);
  }
  return unchecked.length ? unchecked.join(' | ') : null;
}
function auditInlineCommands(md) {
  const cmds = inlineCommands(md);
  const bad = [];
  for (const sp of cmds) {
    if (executed.has(sp)) continue;
    const why = spanProblem(sp);
    if (why) bad.push(why);
  }
  return { cmds, bad };
}
ok('the worker command audit rejects unknown verbs and flags', spanProblem('acs-agent surely-invalid') !== null && spanProblem('acs-agent list --surely-invalid') !== null);
ok('the model-id command audit recognizes picker usage and rejects an unknown trailing flag',
   spanProblem('model-id --pick builder --json --design') === null &&
   spanProblem('model-id --pick builder --json --surely-invalid') !== null);
ok('the worker command audit accepts documented verbs and flags', spanProblem('acs-agent list --json') === null);
const { cmds: commands, bad: unchecked } = auditInlineCommands(text);
const { cmds: readmeCommands, bad: readmeUnchecked } = auditInlineCommands(readmeText);
ok('1 the inline audit catches a bad sub-subcommand (planted `acs roots surely-invalid`)', spanProblem('acs roots surely-invalid') !== null);
ok('1 …and passes real ones (`acs roots add`, `acs roots ls`)', spanProblem('acs roots add') === null && spanProblem('acs roots ls') === null);
ok('1 the inline audit checks README `npx agent-config-studio` subcommands (catches `stoop`, passes bare and `stop`)',
  auditInlineCommands(readmeText.replace('npx agent-config-studio stop', 'npx agent-config-studio stoop')).bad.some((e) => e.includes('npx agent-config-studio stoop')) &&
  spanProblem('npx agent-config-studio') === null &&
  spanProblem('npx agent-config-studio stop') === null &&
  spanProblem('npx agent-config-studio stoop') !== null &&
  spanProblem('npx other-pkg') !== null);
ok(`1 every inline command in the guide (${commands.length}) is run by the stranger test or checked to exist`, commands.length > 40 && unchecked.length === 0, unchecked.join(' | '));
ok(`1 every inline command in README.md (${readmeCommands.length}) is run by the stranger test or checked to exist`, readmeCommands.length >= 9 && readmeUnchecked.length === 0, readmeUnchecked.join(' | '));
ok('1 …the multi-line spans are read whole (`acs --no-open`, `acs help`, `wclean --json --no-fetch`)',
   ['acs --no-open', 'acs help', 'wclean --json --no-fetch'].every((c) => commands.includes(c)), commands.filter((c) => /no-open|^acs help|no-fetch/.test(c)).join(' | '));
for (const s of ['install', 'uninstall', 'install-worktree']) {
  const t = text.match(new RegExp(`\\bacs ${s}\\b`));
  ok(`the README names \`acs ${s}\``, !!t);
}

console.log('\nreadme: what it claims');
for (const [re, what] of [
  [/never reads? (?:a |any )?credential/i, 'never reads credentials'],
  [/never phones? home|phones? home/i, 'never phones home'],
  [/no outbound|makes no (?:network|outbound)|never (?:calls|contacts) (?:the )?(?:network|internet)/i, 'no outbound requests'],
  [/everything is editable/i, '"Everything is editable"'],
  [/these are all|all of its outbound/i, 'an exhaustive outbound list'],
  [/nothing else is reachable/i, '"Nothing else is reachable"'],
  [/lives in `?lib\/chat\.js`?/i, 'the model list lives in chat.js'],
]) ok(`B3/B10 no "${what}" claim in guide or README`, !re.test(text) && !re.test(readmeText), (text.match(re) || readmeText.match(re) || [])[0]);
for (const [re, what] of [
  [/no telemetry/i, 'no telemetry'],
  [/fetches git origin/i, 'acs fetches git origin on start'],
  [/Keychain/, 'the usage collector reads the Keychain'],
  [/\.credentials\.json/, '…or the credential file'],
  [/Codex and Grok `auth\.json`/, '…and the Codex and Grok auth files'],
  [/separate child process/i, '…in a separate child process'],
  [/`codex app-server` `model\/list`/, 'Check now runs codex app-server model/list'],
  [/Assist runs your CLI/i, 'Assist runs your CLI'],
  [/editable regardless of your folder choices/i, 'the built-in homes are editable regardless of folders'],
  [/Grok Assist is unavailable while grok has MCP servers configured/, 'Grok Assist refuses when grok has MCP servers'],
  [/runs `codex login`/, 'signing a Codex seat in runs codex login'],
  [/`~\/\.codex-seats\/`/, 'a second Codex seat creates ~/.codex-seats'],
  [/`~\/\.zshenv`/, 'Terminal shortcuts append to ~/.zshenv'],
  [/asks `gh`/, 'the Worktrees view asks gh'],
  [/runs `wtinit` there, which creates the project's\s+trunk checkout/, 'worktree setup creates a trunk checkout'],
  [/`acs install` links `~\/\.local\/bin\/acs`/, 'acs install writes ~/.local/bin/acs'],
  [/writes `~\/\.local\/bin\/model-id`/, 'install-model-id writes ~/.local/bin/model-id'],
  [/adds\s+one line to `~\/\.zshrc`/, 'install-worktree adds a line to ~/.zshrc'],
  [/Grok Assist\s+turn's prompt/, 'Grok prompt files in the temp folder'],
  [/a run file per port/, 'the run file acs stop uses'],
]) ok(`B3 the README says: ${what}`, re.test(text));

console.log('\nreadme: facts from the code');
const port = src('bin/acs').match(/PORT="\$\{ACS_PORT:-(\d+)\}"/)?.[1];
ok('B10 the port is bin/acs\'s default (guide and README)', port && text.includes(`localhost:${port}`) && !/localhost:(?!8787)\d+/.test(text) && readmeText.includes(`localhost:${port}`) && !/localhost:(?!8787)\d+/.test(readmeText), port);
ok('B10 the Claude containment flags are the descriptor\'s', text.includes(`\`${HARNESSES.claude.containment.join(' ')}\``), HARNESSES.claude.containment.join(' '));
ok('B10 the Grok read tool is the descriptor\'s', text.includes(`\`${HARNESSES.grok.containment.slice(0, 2).join(' ')}\``));
const builtins = src('lib/roots.js').match(/BUILTIN_NAMES = (\[.*\]);/)?.[1];
const homes = builtins ? JSON.parse(builtins.replace(/'/g, '"')).map((segs) => `\`~/${segs.join('/')}\``) : [];
ok('B10 the editable CLI homes are lib/roots.js\'s built-in homes', homes.length > 0 && homes.every((h) => text.includes(h)), homes.join(' '));
const granted = [...EDIT_GRANTS.matchAll(/\(([^)]+)\)/g)][0]?.[1].split(/,\s*/) || [];
ok('B10 the files an edit folder exposes are the ones the edit confirm names', granted.length === 4 && granted.every((f) => text.includes(`\`${f}\``)), granted.join(','));
const maxSessions = src('public/app.js').match(/const MAX_SESSIONS = (\d+);/)?.[1];
ok('B10 the session limit is the page\'s', text.includes(`Up to **${maxSessions}**`), maxSessions);
ok('B10 the Assist picker is said to live in the registry', /`assist\.claude` and `assist\.grok` in\s+`models\.default\.json`/.test(text) && /"assist"/.test(src('models.default.json')));
ok('B10 the Node minimum is package.json\'s and the launcher\'s (guide and README)', JSON.parse(src('package.json')).engines.node === '>=20' && /Node\.js 20 or newer/.test(text) && /Node\.js 20 or newer/.test(readmeText) && /"\$major" -lt 20/.test(src('bin/acs')));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
