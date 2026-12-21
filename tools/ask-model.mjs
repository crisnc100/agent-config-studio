#!/usr/bin/env node
/**
 * ask-model — ask another model, read-only, and print its answer.
 *
 *   ask-model (--role <role> [--second] | --family <family> [--effort-from <role>[,<role>…]])
 *             [--effort <e>] --prompt-file <path> [--schema <file.json>] [--investigate | --no-tools | --min-tools | --x-search] [--json] [--cwd <dir>]
 *
 * The mechanical half of "ask model X", in one place instead of in every
 * skill: the family, id and effort from the resolver (lib/models.js and
 * lib/roles.js, the code model-id runs), the CLI from the id's prefix, that
 * CLI's read-only and no-MCP flags, and proof that the model asked for is the
 * one that answered. An empty effort passes no effort flag at all: codex
 * rejects `model_reasoning_effort=` with nothing after it.
 *
 * --second asks the role's second opinion (its alt, at its altEffort). --effort-from takes a family's effort from
 * the first listed role that gives it one, else its flavor (lib/roles.js familyEffort, the rule model-id --effort uses).
 * An --effort given wins over both.
 *
 * --schema passes the CLI's own structured-output flag (claude and grok --json-schema with the schema's JSON, codex
 * --output-schema with the file), checks the answer against it, and prints only the JSON. ask-model checks the subset
 * of JSON Schema in SCHEMA_KEYWORDS and refuses a schema with any other keyword rather than half-check it.
 *
 * grok runs with an empty temporary HOME (so nothing it borrows from ~/.claude or ~/.cursor, plugin MCP servers
 * included, starts) and the real GROK_HOME (so its login is the usual one), and only when `grok inspect` under that
 * same env shows no MCP server, plugin MCP or project hook that would start, and leader mode is off. grokMcpAllow in
 * the review gate's home config lists servers from grok's own config.toml that may start anyway; MCP tools stay denied.
 *
 * agy (a gemini- id) runs read-only by AGY_SETTINGS, a deny list passed with --settings for the call alone; web search
 * cannot be denied and stays on. It runs only on one of AGY_READONLY_VERSIONS (--build: only on AGY_BUILD_VERSION), with
 * a gemini dir of its own inside the call's temp folder (AGY_GEMINI_DIR), so no hook, MCP server or plugin in
 * ~/.gemini/config runs, and only when no workspace customization would run (agyWorkspaceFiles); never with --investigate, --no-tools or --min-tools (exit 4, nothing run), and its answer is
 * labelled unverified: agy names only the model it was asked for. Each call's agy log is kept under
 * ~/.agent-config-studio/logs/agy/; --json carries `served` and `logFile`. agy runs only on macOS, inside the
 * sandbox-exec wall AGY_WALL: it reads only the git work tree holding --cwd (or --cwd itself, never HOME or a folder
 * holding it), its own temp folder (its gemini dir included) and log, and never reads or writes the real ~/.gemini.
 * A per-call check (agyWallCanary) proves the wall holds before agy starts; a call whose log says agy kept its token in a
 * file fails. While agy's plaintext token file exists in ~/.gemini a call refuses before it starts (agyTokenLeft), and a
 * call that leaves one there or in its own gemini dir fails after it ends (agyAfterCall).
 *
 * Every agy call, read-only or --build, ends at agy's print timeout: --timeout-min <N>, else ASK_MODEL_AGY_TIMEOUT_MIN,
 * else 30 minutes (any other value, or --timeout-min for a family agy does not run, exits 64). A call agy stopped there
 * exits 4 saying so, and --json carries `timedOut: true`.
 *
 * --investigate adds a shell (claude's Bash; grok's run_terminal_cmd, with
 * shell commands allowed; codex's read-only sandbox already runs commands) and
 * compares the git work tree before and after the call. Anything that changed
 * is named on stderr and the exit is 5. Nothing is ever reverted. Submodules
 * that are checked out are compared the same way. A change to the work tree's
 * .git (folder or gitfile), the git dir's commondir, or a config file or any
 * file it includes is exit 5 too, and git is not run after the call. Every
 * snapshot reads the repository found before the call through git confined to
 * a config ask-model writes, so no config the repository or the shell controls
 * (no fsmonitor, filter or include) is read. The shell runs
 * inside the CLI's own OS sandbox: claude's Bash sandbox through --settings
 * (CLAUDE_SANDBOX: writes to the cwd and the temp folder only, no network host,
 * no unsandboxed fallback, and claude exits if the sandbox cannot start), with no
 * user, project or local settings file loaded, your own included, so none of them
 * widens it (managed settings still apply); grok's
 * `--sandbox strict` on Linux (reads the cwd, system paths and ~/.grok, writes the
 * cwd and temp folders, no network), codex's read-only one. For claude or grok
 * off macOS and Linux, for grok on macOS (where its sandbox can't block a
 * command's network), or on Linux without Landlock for grok, --investigate exits
 * 4 and the model is not run; codex runs anywhere.
 * --json then carries `shellSandbox`, naming the sandbox the shell ran in.
 *
 * --no-tools asks with no tools at all: claude with `--tools ""` (its documented "no tools"). grok has no such mode
 * (a --tools entry that names no tool leaves the others available) and codex has no switch that removes every tool,
 * so for those two it refuses with exit 4 rather than run with tools.
 *
 * --min-tools asks with as few tools as each CLI allows, from --cwd: claude exactly as --no-tools (mode no-tools,
 * tools "none"); grok with list_dir as its only built-in tool, MCP tools denied, web search and subagents off and a
 * low turn cap; codex with every tool feature in CODEX_TOOL_FEATURES switched off, web search disabled and the
 * read-only sandbox (mode min-tools, tools "restricted"). --json then carries `tools` and a
 * `toolsNote` naming what the CLI still allows.
 *
 * --x-search asks grok what people on X are saying. What it is left is grok's built-in X tools, x_keyword_search,
 * x_semantic_search, x_user_search and x_thread_fetch: every other built-in in GROK_X_DENY is disallowed, permission
 * rules deny Bash, Read, Edit, Write, Grep, Glob, WebFetch and MCP tools whatever grant GROK_HOME holds, subagents are
 * off and the turn cap is low. Web search is not switched off, since the X tools go with it. open_page and
 * open_page_with_find, which come with web_search, can't be disallowed by name. The run is checked after the run against
 * grok's session record: its answer counts only when the record shows no client tool offered and no tool called but the
 * four X tools; any other record, or none (grok's daemon route keeps its sessions elsewhere), exits 4 with no answer.
 * The check refuses an answer; it undoes nothing the run did. Only for a family grok runs (any other exits 64), not with
 * --investigate, --no-tools, --min-tools or --schema, and only when `grok inspect` reports GROK_X_VERSION (exit 4
 * otherwise, nothing run).
 *
 * --build runs a codex or agy builder with ACS_BUILDER=1 in its env, and ask-model refuses every call made under that
 * variable (exit 4), as review.mjs does: a builder does not ask other models. Once the builder has started, --json
 * carries `build`: `completed` (true only on exit 0), `answerMissing` when its turn ended with an empty answer, and `git`,
 * what it left in git (buildGitReport), and ask-model appends one JSON line to build-log.jsonl beside the review log
 * (warning on stderr without changing exit code or stdout if the append fails); a signal during postflight still logs
 * one incomplete line before exiting with the signal's status. --record-build runs no model and appends the same record
 * with route "native-subagent" from --head-before to HEAD for builders that do not run through --build; --outcome
 * records completed, failed or interrupted (without it, completed and exitCode are null and answerMissing is omitted).
 *
 * Exit: 0 answered · 2 another model answered · 3 the CLI (or node) is not
 * installed · 4 the call failed or returned an error · 5 files changed under
 * --investigate · 6 the answer is not JSON or does not match --schema · 64 a
 * usage error (an unusable --schema included), or a role or family that does
 * not resolve to a model a known CLI runs.
 *
 * It lives in tools/, not bin/: it runs model CLIs, which nothing under bin/
 * or lib/ may do (tests/guards.mjs). `model-id --install` copies it beside the
 * resolver as bin/ask-model.mjs, so `../lib/` resolves in both places.
 */
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { EFFORTS, VENDOR_PREFIXES, loadRegistry, resolveModel, vendorOf } from '../lib/models.js';
import { familyEffort, pauseLine, resolveFlavor, resolveRole } from '../lib/roles.js';

const SELF = fileURLToPath(import.meta.url);
const BUILD_PREAMBLE = 'You are the implementer for this task. Do not invoke other models, delegate, or run reviews or grades. '
  + 'Do not push, open a pull request, or merge. Follow the task and report what you changed and checked.\n\n';
// Set in a --build child's env only. A builder that calls ask-model or review.mjs is refused: the preamble's ban, enforced.
const BUILDER_ENV = 'ACS_BUILDER';
const BUILDER_REFUSAL = 'you are running as a builder (ACS_BUILDER is set), and builders do not ask other models or run reviews: '
  + 'the orchestrator does that after you finish. Finish your task, commit your work, and report what you changed and checked.';
const USAGE = 'usage: ask-model (--role <role> [--second] | --family <family> [--effort-from <role>[,<role>…]]) [--effort <e>] --prompt-file <path> [--schema <file.json>] [--investigate | --no-tools | --min-tools | --x-search | --build [--allow-command <command>]… [--resume <thread-id>] | --record-build --head-before <sha> [--outcome completed|failed|interrupted]] [--timeout-min <N>] [--json] [--cwd <dir>]'
  + '\n  --x-search: grok only; leaves x_keyword_search, x_semantic_search, x_user_search and x_thread_fetch; open_page and open_page_with_find '
  + 'cannot be disallowed by name; each run is checked afterwards against grok\'s session record'
  + '\n  --build: uses the tested agy version with normal Antigravity permissions, or codex under its workspace-write sandbox; requires --family or --role builder and an explicit canonical Git worktree root in --cwd'
  + '\n  --goal <text> and --stage phase|fix|polish|resume: optional build log fields for --build or --record-build'
  + '\n  --duration-ms <n>: optional elapsed milliseconds for --record-build only'
  + '\n  --allow-command: an agy --build only, up to 16 times; gives agy a session allow rule for that one command string (letters, digits, spaces and _ - . / : = @ , + " \' only)'
  + '\n  --timeout-min: an agy call only; agy\'s print timeout in whole minutes (default 30, or ASK_MODEL_AGY_TIMEOUT_MIN)'
  + '\n  --resume: a codex --build only; continues the thread id an earlier codex build reported as threadId'
  + '\n  --record-build: records a build that did not run through ask-model (route "native-subagent") to build-log.jsonl without running any model; requires --family, --cwd, --head-before <sha> and --prompt-file'
  + '\n  --outcome: a --record-build only; completed, failed or interrupted (without it, completed and exitCode are null and answerMissing is omitted)';
const VALUE_FLAGS = { '--goal': 'goal', '--stage': 'stage', '--duration-ms': 'durationMs', '--role': 'role', '--family': 'family', '--effort': 'effort', '--effort-from': 'effortFrom', '--prompt-file': 'promptFile', '--schema': 'schemaFile', '--cwd': 'cwd', '--resume': 'resume', '--head-before': 'headBefore', '--outcome': 'outcome', '--timeout-min': 'timeoutMin' };
const RECORD_OUTCOMES = new Set(['completed', 'failed', 'interrupted']);
// --allow-command strings become agy rules, command(<string>), for one build. The live probes saw such a rule let through
// the one command written in it; whether agy matches a rule exactly or as a prefix is unverified. So the set leaves out
// what would chain, redirect, expand or glob a command, and the parentheses that would end the rule early.
const ALLOW_COMMAND_RE = /^[A-Za-z0-9 _\-.\/:=@,+"']+$/;
// A codex thread id is a lowercase UUID, the only form codex prints. codex takes any other --resume value as a thread
// name and starts a new thread when none matches, so only that form is passed on or reported.
const THREAD_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ALLOW_COMMAND_MAX = 16;
const ALLOW_COMMAND_LENGTH = 512;

/** Why a list of --allow-command strings cannot become agy rules, or null. */
function allowCommandsProblem(list) {
  if (!Array.isArray(list)) return '--allow-command takes a list of command strings';
  if (list.length > ALLOW_COMMAND_MAX) return `--allow-command is given ${list.length} times; at most ${ALLOW_COMMAND_MAX} commands`;
  for (const [i, c] of list.entries()) {
    if (typeof c !== 'string') return '--allow-command takes a command string';
    if (!c.length || c.length > ALLOW_COMMAND_LENGTH) return `--allow-command takes 1 to ${ALLOW_COMMAND_LENGTH} characters, not ${c.length}`;
    if (!ALLOW_COMMAND_RE.test(c)) return `--allow-command ${JSON.stringify(c)} holds a character other than letters, digits, spaces and _ - . / : = @ , + " '`;
    if (c !== c.trim()) return `--allow-command ${JSON.stringify(c)} starts or ends with a space`;
    if (list.indexOf(c) !== i) return `--allow-command ${JSON.stringify(c)} is given twice`;
  }
  return null;
}

// What each CLI may use. Claude and grok are read-only by these allowlists alone
// (their plan modes and denylists were observed to still write); codex by its sandbox.
const TOOLS = {
  claude: { 'read-only': 'Read,Grep,Glob', investigate: 'Read,Grep,Glob,Bash', 'no-tools': '' },
  // min-tools: one tool, since a --tools entry that names no tool leaves every tool available; list_dir shows names only.
  grok: { 'read-only': 'read_file,list_dir,grep', investigate: 'read_file,list_dir,grep,run_terminal_cmd', 'min-tools': 'list_dir' },
};
// The --investigate shell runs inside each CLI's own OS sandbox. claude: Claude Code's Bash sandbox, per call through
// --settings (only user, managed and --settings sources may set strictAllowlist). Without strictAllowlist, a skipped
// permission prompt lets a command reach any host; failIfUnavailable makes claude exit rather than run Bash unconfined.
// Writes stay in the cwd and the temp folder Claude Code allows by default.
const CLAUDE_SANDBOX = { sandbox: { enabled: true, failIfUnavailable: true, autoAllowBashIfSandboxed: true, allowUnsandboxedCommands: false,
  network: { allowedDomains: [], strictAllowlist: true } } };
// grok: `strict`, its most restrictive built-in profile, which still reads the cwd; Linux only. A built-in profile that
// fails to apply runs unenforced, with only a warning, so sandboxProblem checks for Landlock first. On macOS grok's
// sandbox leaves a command's network open (its docs: a no-op there), so grok gets no shell on macOS.
const GROK_SANDBOX = 'strict';
const SHELL_SANDBOX = {
  claude: 'claude sandbox: commands write only to the work tree and the temp folder, reach no network host, and never run outside it',
  grok: `grok --sandbox ${GROK_SANDBOX}: commands read the work tree, system paths and ~/.grok, write the work tree and temp folders, `
    + 'and reach no network (Linux only)',
  codex: 'codex --sandbox read-only',
};
// The review runtime's grok turn cap (packs/review-gate/runtime/review.mjs); min-tools needs few turns.
const GROK_MAX_TURNS = '40';
const GROK_MIN_TURNS = '5';
// --x-search: a denylist, because a --tools allowlist ignores the X tool names (grok warns they name no tool and leaves
// every tool available). A tool a later grok adds would not be on it, so the mode runs only on GROK_X_VERSION, the grok
// this list was taken from: every client tool its sessions' tool_definitions.json named, with run_terminal_cmd, the name
// --investigate allows, beside run_terminal_command, and every further name in grok's own tool-name list that
// --disallowed-tools accepts without its "name no tool" warning (the last line; aliases of a listed tool left out).
// The deny rules are the second wall: a write or command a name misses is still refused, and deny wins over any allow
// grant or always-approve setting in GROK_HOME. Under them a session's tool_definitions.json was empty, and a `write`
// and a shell command, both left off the list, were refused. 8 turns returned real posts. Neither is proof on grok's
// daemon route, whose tools have other names, so each run is checked after the run against grok's session record
// (grokXRecord).
const GROK_X_DENY = ['run_terminal_command', 'run_terminal_cmd', 'search_replace', 'write', 'read_file', 'list_dir', 'grep', 'kill_command_or_subagent', 'todo_write',
  'get_command_or_subagent_output', 'spawn_subagent', 'scheduler_create', 'scheduler_delete', 'scheduler_list', 'monitor', 'search_tool', 'use_tool', 'workflow',
  'enter_plan_mode', 'exit_plan_mode', 'ask_user_question', 'send_feedback', 'web_fetch', 'image_gen', 'image_edit', 'image_to_video', 'reference_to_video', 'web_search',
  'wait_commands_or_subagents', 'get_terminal_command_output', 'kill_terminal_command', 'send_subagent_message', 'skill', 'lsp', 'update_goal', 'view_image', 'request_access'];
const GROK_X_RULES = ['MCPTool', 'Bash', 'Read', 'Edit', 'Write', 'Grep', 'Glob', 'WebFetch'];
const GROK_X_VERSION = '1.0.92';
const GROK_X_TURNS = '8';
// codex features that give the model a tool (`codex features list`), all off under --min-tools; web search has no
// feature of its own (`web_search` in config.toml: live, indexed, cached or disabled).
const CODEX_TOOL_FEATURES = ['shell_tool', 'unified_exec', 'view_image', 'image_generation', 'multi_agent', 'browser_use', 'browser_use_external', 'computer_use',
  'in_app_browser', 'apps', 'plugins', 'remote_plugin', 'goals', 'sleep_tool', 'skill_search', 'tool_suggest'];
// What --min-tools leaves each CLI, for --json's `tools` and `toolsNote`.
const MIN_TOOLS = {
  claude: { tools: 'none', toolsNote: 'no tools (claude --tools "")' },
  grok: { tools: 'restricted', toolsNote: 'list_dir only (it lists any folder it is given a path to); MCP tools denied, web search and subagents off; grok has no switch that removes every tool' },
  codex: { tools: 'restricted', toolsNote: 'shell, exec, image, browser, computer-use, sub-agent, app, plugin, goal, sleep, skill-search and tool-suggest tools off, web search disabled; '
      + 'apply_patch (writes refused by the read-only sandbox), update_plan, and whatever these features still on may add, remain: '
      + 'code_mode_host, in_app_local_automation, workspace_dependencies, worktrees' },
};
const X_SEARCH_TOOLS = { tools: 'restricted', toolsNote: 'x_keyword_search, x_semantic_search, x_user_search and x_thread_fetch only; every other built-in disallowed, '
    + 'Bash, Read, Edit, Write, Grep, Glob, WebFetch and MCP tools denied by rule, subagents off. open_page and open_page_with_find come with '
    + 'web search and cannot be disallowed by name. Checked after the run against grok\'s session record: the answer counts only when '
    + 'that record shows no tool offered and only X tool calls' };
// grok's own switches for the MCP servers and hooks it borrows from Claude Code's and Cursor's configs, set for
// its preflight and its run alike (the studio's GROK_ASSIST_ENV, lib/containment.js). Its own MCP servers have
// none, and its own .grok/hooks have none short of turning folder trust off (see grokHookFolders).
const GROK_ENV = { GROK_CLAUDE_MCPS_ENABLED: '0', GROK_CURSOR_MCPS_ENABLED: '0', GROK_CLAUDE_HOOKS_ENABLED: '0', GROK_CURSOR_HOOKS_ENABLED: '0' };

// GROK_HOME made absolute once, at start: grok runs with --cwd, which would read a relative one from somewhere else.
const GROK_HOME = path.resolve(process.env.GROK_HOME || path.join(os.homedir(), '.grok'));

// agy (Antigravity): read-only by a deny list passed per call with --settings, never saved. Its --mode plan does not
// enforce read-only; the deny list does (a workspace settings file, a workspace allow rule and a PreToolUse hook's
// allow were each seen not to undo it), its subagents inherit it, and web search is not a permission, so it stays on.
// unsandboxed(*) is not on it: agy logs that rule kind as invalid and ignores it (command(*) covers it). builds/gemini-family/containment-probe.md.
const AGY_SETTINGS = { permissions: { deny: ['command(*)', 'write_file(*)', 'mcp(*)', 'read_url(*)', 'download_url(*)', 'execute_url(*)'] } };
// The agy versions the read-only containment was probed on, matched exactly: a release between or after them is
// unprobed. Reads are the wall's job (AGY_WALL); this pin guards what the wall does not:
// that the deny list still refuses what it refused, that the workspace file names agy loads hooks, MCP servers, plugins
// and agents from are still the ones checked, and that --gemini_dir (absent from agy --help) still moves all of agy's
// state. Re-run the probe (builds/gemini-family/probe) before adding one. The review runtime carries the same literal;
// tests/vendor-prefixes.mjs keeps them identical.
const AGY_READONLY_VERSIONS = ['1.5.30', '1.6.1'];
// The one agy --build runs on. The probe covers only walled, read-only calls, so a version it clears says nothing about
// a build, which edits files unwalled: this stays apart from the list above.
const AGY_BUILD_VERSION = '1.5.30';
// A read-only call's gemini dir: this folder of the call's temp folder, passed as --gemini_dir=<path> (the underscore
// spelling; --gemini-dir exits 2). agy then loads its config (hooks.json, mcp_config.json, plugins, rules, skills) and
// keeps its conversations, brain and summaries there, so nothing in ~/.gemini/config runs and the call's state goes
// with the temp folder. It signs in from the keychain as before. --build keeps the real ~/.gemini. AGY_WALL names this
// folder in its brain/ rule.
const AGY_GEMINI_DIR = 'gemini';
// Workspace customizations agy runs from the folder it starts in and every folder above it: hooks, MCP servers,
// plugins and agents (agents.json, and custom agents in agents/, whose frontmatter can name hooks and plugins). Any of these names, in any of these folders, from the cwd up to the filesystem root, refuses.
// The review runtime carries the same literal; tests/vendor-prefixes.mjs keeps them identical.
const AGY_WORKSPACE = { dirs: ['.agents', '.agent', '_agents', '_agent'], names: ['hooks.json', 'mcp_config.json', 'plugins.json', 'agents.json', 'plugins', 'agents'] };
// A bound on the turn, in minutes (--timeout-min, else ASK_MODEL_AGY_TIMEOUT_MIN, else this). agy reads it as a Go
// duration, which holds at most about 292 years, hence the cap.
const AGY_TIMEOUT_MIN = 30;
const AGY_TIMEOUT_MIN_MAX = 153_722_867;
const AGY_TIMEOUT_ENV = 'ASK_MODEL_AGY_TIMEOUT_MIN';
/** The whole, positive number of minutes `value` names, or null. */
const agyTimeoutMin = (value) => (/^[1-9][0-9]{0,8}$/.test(value) && Number(value) <= AGY_TIMEOUT_MIN_MAX ? Number(value) : null);
// How agy 1.5.14 reports its print timeout (its changelog, 1.4.11 and 1.5.0): a stderr line from its print mode, and
// finished_reason "print_timeout" on the result event. Its exit code, 3, is shared with every model or agent error
// (AGY_ERROR, DEADLINE_EXCEEDED from the API included), so it alone does not tell a timeout.
const AGY_PRINT_TIMED_OUT = /^\[agy\] print timeout after /m;
// agy honours AGY_CLI_DISABLE_AUTO_UPDATE only as "true" (1.5.14 logs "Auto-update disabled via environment variable");
// "1" is ignored and its updater runs, which is how a call ends up on an agy nobody probed.
const AGY_ENV = { CMUX_ANTIGRAVITY_HOOKS_DISABLED: '1', AGY_CLI_DISABLE_AUTO_UPDATE: 'true' };
// The macOS sandbox every agy call runs in (agyWall). agy reads any file the model names by absolute path, and
// its deny list cannot narrow reads to a folder, so the operating system does it. File contents are refused under every
// folder that holds user data (/Users, /Volumes, the temp folders, HOME), then allowed back for: the folder under
// review (ROOT), the call's own temp folder (which holds its gemini dir, AGY_GEMINI_DIR) and log, and the agy
// executable. The gemini dir's brain/ stays unreadable: agy hands a subagent its instructions through it, so a
// subagent started inside the wall does nothing (as when brain/ was ~/.gemini's). So does the plaintext token file
// agy falls back to there (antigravity-oauth-token): agy only writes it, and the model must not read it by absolute
// path before agyAfterCall fails the call. The login keychain's file is allowed back because securityd lets a
// sandboxed process use the keychain only when it may read that file; its secrets are encrypted, but which services
// and accounts it holds is in clear text. Saving a refreshed token (agy runs /usr/bin/security) also reads
// the keychain's empty lock file (.fl and eight hex digits) and the login.keychain-db.sb-* copy it writes before
// renaming it into place; refused either, the save fails (exit 161) and agy keeps the token in a plain file instead.
// The sandbox's regex has no {n} counts, hence the eight classes.
// xcrun_db in macOS's own temp folder keeps git (an xcrun shim) from rebuilding its cache on every call. Only reads
// of contents (file-read-data) are refused: a path still resolves and stats. The real ~/.gemini is refused last, reads
// and writes, over any allow-back: a call has its own gemini dir and needs nothing there, and a write there would reach
// every later agy session (its summaries, emptied, or a hook or MCP server added to its config).
// Every path comes in as a -D parameter, never spliced into this text; the review runtime carries the same literal and
// tests/agy-wall.mjs keeps them identical. builds/gemini-family/containment-probe.md.
const AGY_WALL = [
  '(version 1)',
  '(allow default)',
  '(deny file-read-data (subpath "/Users") (subpath "/Volumes") (subpath "/private/tmp") (subpath (param "TMP")) (subpath (param "USER_TMP")) (subpath (param "HOME")))',
  '(allow file-read-data',
  '  (subpath (param "ROOT")) (subpath (param "CALL_TMP")) (literal (param "LOG")) (literal (param "AGY"))',
  '  (literal (string-append (param "HOME") "/Library/Keychains/login.keychain-db"))',
  '  (regex (string-append "^" (regex-quote (param "HOME")) "/Library/Keychains/\\\\.fl[0-9A-F][0-9A-F][0-9A-F][0-9A-F][0-9A-F][0-9A-F][0-9A-F][0-9A-F]$"))',
  '  (regex (string-append "^" (regex-quote (param "HOME")) "/Library/Keychains/login\\\\.keychain-db\\\\.sb-[0-9a-f]+-[A-Za-z0-9]+$"))',
  '  (literal (string-append (param "USER_TMP") "/xcrun_db")))',
  '(deny file-read-data (subpath (string-append (param "CALL_TMP") "/gemini/antigravity-cli/brain")))',
  '(deny file-read-data (literal (string-append (param "CALL_TMP") "/gemini/antigravity-cli/antigravity-oauth-token")))',
  '(deny file-read-data file-write* (subpath (string-append (param "HOME") "/.gemini")))',
].join('\n');
const SANDBOX_EXEC = '/usr/bin/sandbox-exec';
// agy's log line when it keeps the Google sign-in token in a file rather than the keychain (after a keychain timeout,
// a failed keychain write, or on request). A walled call that logs it fails: the file is a plaintext Google token at
// rest, readable by everything on this Mac outside the wall.
const AGY_TOKEN_FILE = /file-based token storage/i;
// Where agy keeps that token, under HOME. agy neither moves it back into the keychain nor removes it (a later unwalled
// start signed in from the keychain and left it), so a call refuses while it exists, and the fix is to delete it.
const AGY_TOKEN_PATH = path.join('.gemini', 'antigravity-cli', 'antigravity-oauth-token');
/**
 * Why an agy build may not start: the agent guard's entry is not active in ~/.gemini/config/hooks.json, the file
 * agy loads for a build (builds run on the real home), or the launcher that entry names, or the agent-guard.mjs it runs,
 * is gone or unusable. The test is the installer's own, imported from the installed review-gate runtime, which is
 * where the guard's launcher and installer live; an absent runtime means no guard.
 */
async function agyGuardProblem() {
  const home = os.homedir();
  const hooks = path.join(home, '.gemini', 'config', 'hooks.json');
  const installer = path.join(home, '.agent-config-studio', 'review-gate', 'hooks', 'install-agent-guard.mjs');
  // A recorded install is not redone by `acs packs install` (it plans nothing for a recorded part); only
  // update --replace puts its runtime files back.
  let recorded = false;
  try { recorded = !!JSON.parse(fs.readFileSync(path.join(home, '.agent-config-studio', 'packs', 'state.json'), 'utf8'))?.packs?.['review-gate']; } catch {}
  const reinstall = recorded ? 'acs packs update review-gate --replace' : 'acs packs install review-gate --part agent-guard';
  let lib, real;
  try {
    real = fs.realpathSync(installer);
    lib = await import(pathToFileURL(path.join(path.dirname(real), 'gemini-hooks.mjs')).href);
  } catch {
    return `the agent guard is missing from ${hooks} and the review gate's guard runtime is ${recorded ? 'damaged' : 'not installed'}, so the build was not started: `
      + `${recorded ? 'repair' : 'install'} it with: ${reinstall}`;
  }
  // The installer's module URL resolves through links, so its command names the launcher beside the real file.
  const launcher = path.join(path.dirname(real), 'agent-guard');
  const script = path.join(path.dirname(real), 'agent-guard.mjs');
  const unusable = (file, mode) => {
    let stat;
    try { stat = fs.statSync(file); } catch { return `${file} is missing`; }
    if (!stat.isFile()) return `${file} is not a regular file`;
    try { fs.accessSync(file, mode); } catch { return `${file} is not ${mode === fs.constants.X_OK ? 'executable' : 'readable'}`; }
    return null;
  };
  // update --replace compares file contents only, so it leaves a launcher or script whose mode alone changed as it is.
  for (const [file, mode, fix] of [[launcher, fs.constants.X_OK, 'chmod +x'], [script, fs.constants.R_OK, 'chmod u+r']]) {
    const why = unusable(file, mode);
    if (!why) continue;
    const repair = /missing|regular/.test(why) ? reinstall : `${fix} ${lib.shellCommand(file)}`;
    return `the agent guard's ${why}, so the build was not started: repair it with: ${repair}`;
  }
  const repair = lib.agyRepairCommand(process.execPath, real, hooks);
  let bytes = null;
  try { bytes = fs.readFileSync(hooks); } catch (e) { if (e.code !== 'ENOENT') return `${hooks} could not be read (${e.code || e.message}), so the build was not started`; }
  let doc;
  try { doc = lib.readGeminiHooks(hooks, bytes); } catch (e) { return `${e.message}, so the build was not started`; }
  if (lib.agyGuardActive(doc, lib.shellCommand(launcher))) return null;
  return `the agent guard is missing from ${hooks}, so the build was not started: install it with: ${repair}`;
}

const AGY_TOKEN_FIX = 'delete it: agy signs in from the keychain without it (if it then asks you to sign in, run agy once and sign in)';

/**
 * Grok's environment for one call: an empty temporary HOME, so what grok borrows from ~/.claude and ~/.cursor
 * (plugin MCP servers and hooks, ~/.claude.json) finds nothing, and the real GROK_HOME, so the login, its in-place
 * refresh and folder trust are a normal session's. `done()` removes the temporary HOME.
 */
function grokCallEnv() {
  const grokHome = GROK_HOME;
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ask-model-grok-home-'));
  return { env: { ...process.env, ...GROK_ENV, HOME: home, GROK_HOME: grokHome }, grokHome, done: () => fs.rmSync(home, { recursive: true, force: true }) };
}

/**
 * grokMcpAllow: grok-native MCP server names the operator lets start (MCP tools stay denied). Read from the review
 * gate's home config files only, the first that exists: never a repository's file, and empty when unset.
 */
function grokMcpAllow() {
  for (const file of [path.join(os.homedir(), '.agent-config-studio', 'review-gate', 'config.json'), path.join(os.homedir(), '.claude', 'review-config.json')]) {
    let text;
    try { text = fs.readFileSync(file, 'utf8'); } catch (e) { if (e.code === 'ENOENT') continue; return { error: `${file}: ${e.code || e.message}` }; }
    let doc;
    try { doc = JSON.parse(text); } catch { return { error: `${file} is not JSON` }; }
    const value = doc?.grokMcpAllow;
    if (value === undefined) return { names: [] };
    if (!Array.isArray(value) || value.some((n) => typeof n !== 'string' || !n.trim())) return { error: `grokMcpAllow in ${file} must be a list of server names` };
    return { names: value.map((n) => n.trim()) };
  }
  return { names: [] };
}

/**
 * The review gate's watch setting ("sidebar", the default, | "pane" | "off"): REVIEW_WATCH, else the gate's home
 * config files, the first that exists. Never a repository's file: a branch must not open a pane in your terminal.
 */
function watchMode() {
  if (process.env.REVIEW_WATCH !== undefined) return String(process.env.REVIEW_WATCH).trim().toLowerCase();
  for (const file of [path.join(os.homedir(), '.agent-config-studio', 'review-gate', 'config.json'), path.join(os.homedir(), '.claude', 'review-config.json')]) {
    let doc;
    // A file that is missing or not JSON is passed over, as the review gate passes over a malformed config.
    try { doc = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { continue; }
    return String(doc?.watch ?? 'sidebar').trim().toLowerCase();
  }
  return 'sidebar';
}

/**
 * Hand this call to `acs-agent watch` (packs/review-gate/runtime/review.mjs startWatch does the same for a review): a
 * run file, then the watcher, detached and never waited on. Outside cmux it runs --log-only, for `acs-agent tail`.
 * Every failure is silent, so the call's output, exit code and timing do not change.
 */
function startWatch(kind) {
  try {
    if (process.env.REVIEW_WATCH_CHILD === '1') return;
    const mode = watchMode();
    if (mode !== 'sidebar' && mode !== 'pane') return;
    const workspace = process.env.CMUX_WORKSPACE_ID;
    const inCmux = !!process.env.CMUX_SOCKET_PATH && /^(?:workspace:\d+|[a-f\d-]{36})$/i.test(workspace ?? '');
    const agent = which('acs-agent');
    if (!agent) return;
    // An acs-agent from before watch prints its usage into nobody's terminal; ask once instead.
    const probe = spawnSync(agent, ['watch', '--version'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 1000, killSignal: 'SIGKILL' });
    if (probe.error || probe.status !== 0) return;
    // --log-only came with watch version 2; an older watcher would reject it.
    if (!inCmux && !(Number(/^acs-agent watch (\d+)\s*$/.exec(probe.stdout)?.[1]) >= 2)) return;
    const runs = path.join(os.homedir(), '.agent-config-studio', 'runs');
    fs.mkdirSync(runs, { recursive: true, mode: 0o700 });
    // The watcher titles the call's tab and line with it; detached or outside Git, the folder names the work.
    const git = which('git');
    const current = git ? spawnSync(git, ['branch', '--show-current'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 2000 }) : null;
    const branch = (current?.status === 0 && current.stdout.trim()) || path.basename(process.cwd());
    const run = { version: 1, pid: process.pid, kind, ...(inCmux && { workspace }), branch, started: new Date().toISOString() };
    fs.writeFileSync(path.join(runs, `a${process.pid}-${crypto.randomBytes(4).toString('hex')}.json`), `${JSON.stringify(run)}\n`, { mode: 0o600, flag: 'wx' });
    const where = inCmux ? ['--workspace', workspace, ...(mode === 'pane' ? ['--pane'] : [])] : ['--log-only'];
    const child = spawn(agent, ['watch', '--pid', String(process.pid), '--kind', kind, ...where],
      { detached: true, stdio: 'ignore' });
    child.on('error', () => {});
    child.unref();
  } catch { /* watching is optional; the call never depends on it */ }
}

// The entry lists whose settings patch a grok config file.
const PATCHES = ['experiments', 'version_overrides', 'campaigns'];

/**
 * What one grok TOML file sets cli.use_leader to: { value } (true, false, or undefined when unset, with patch naming
 * the PATCHES list of an entry that sets it true), or { unclear }.
 * A small TOML reader, not a whole one: bare, quoted and dotted keys, [cli] headers and inline tables, comments and
 * every string form, so `"use_leader" = true # on` and `cli.use_leader = true` both count. What it can't read is
 * unclear, which refuses grok.
 */
function tomlUseLeader(source) {
  const text = source.replace(/^﻿/, '');
  let i = 0, found, patch;
  const fail = (why) => { throw new Error(`${why} (line ${text.slice(0, i).split('\n').length})`); };
  const ws = () => { while (text[i] === ' ' || text[i] === '\t') i++; };
  const blank = () => { // spaces, comments and line ends
    for (;;) {
      ws();
      if (text[i] === '#') while (i < text.length && text[i] !== '\n') i++;
      if (text[i] === '\n' || text[i] === '\r') i++; else return;
    }
  };
  const endLine = () => {
    ws();
    if (text[i] === '#') while (i < text.length && text[i] !== '\n') i++;
    if (text[i] === '\r') i++;
    if (i < text.length && text[i] !== '\n') fail('more on a line than one key and value');
    i++;
  };
  const ESC = { b: '\b', t: '\t', n: '\n', f: '\f', r: '\r', e: '\x1b', '"': '"', '\\': '\\' };
  const str = () => {
    const q = text[i], multi = text.startsWith(q.repeat(3), i);
    i += multi ? 3 : 1;
    if (multi && text[i] === '\n') i++;
    else if (multi && text.startsWith('\r\n', i)) i += 2;
    let out = '';
    for (;;) {
      if (i >= text.length) fail('a string that never closes');
      if (multi ? text.startsWith(q.repeat(3), i) : text[i] === q) {
        if (multi) for (let k = 0; k < 2 && text[i + 3] === q; k++) { out += q; i++; }
        i += multi ? 3 : 1;
        return out;
      }
      const c = text[i];
      if (!multi && (c === '\n' || c === '\r')) fail('a string that runs past its line');
      if (q === '"' && c === '\\') {
        const n = text[i + 1];
        if (multi && /[ \t\r\n]/.test(n)) {
          let j = i + 1;
          while (text[j] === ' ' || text[j] === '\t') j++;
          if (text[j] === '\r') j++;
          if (text[j] !== '\n') fail('a backslash that is not an escape');
          i = j;
          while (/[ \t\r\n]/.test(text[i] || '')) i++;
          continue;
        }
        if (ESC[n] !== undefined) { out += ESC[n]; i += 2; continue; }
        const hex = { x: 2, u: 4, U: 8 }[n] || 0, digits = text.slice(i + 2, i + 2 + hex);
        if (!hex || !/^[0-9a-fA-F]+$/.test(digits) || digits.length !== hex) fail('an escape it does not know');
        out += String.fromCodePoint(parseInt(digits, 16));
        i += 2 + hex;
        continue;
      }
      out += c;
      i++;
    }
  };
  const key = () => {
    const parts = [];
    for (;;) {
      ws();
      if (text[i] === '"' || text[i] === "'") {
        if (text.startsWith(text[i].repeat(3), i)) fail('a multi-line string as a key');
        parts.push(str());
      } else {
        const m = /[A-Za-z0-9_-]+/y;
        m.lastIndex = i;
        const bare = m.exec(text);
        if (!bare) fail('a key it cannot read');
        parts.push(bare[0]);
        i = m.lastIndex;
      }
      ws();
      if (text[i] !== '.') return parts;
      i++;
    }
  };
  // Where `at` names cli.use_leader: at the top, or anywhere in an [[experiments]], [[version_overrides]] or
  // [[campaigns]] entry, each a patch to the file on the machines (arm, CLI version, campaign) it picks. Whether this
  // machine is picked is not worked out: any entry counts.
  const leaderAt = (at) => {
    if (!at) return -1;
    for (let k = 0; k + 1 < at.length; k++) if (at[k] === 'cli' && at[k + 1] === 'use_leader' && (k === 0 || PATCHES.includes(at[0]))) return k + 1;
    return -1;
  };
  // `at` is the value's full key, or null inside an array outside those entry lists, where nothing can be cli.use_leader.
  const set = (at, v) => {
    const k = leaderAt(at);
    if (k < 0) return;
    if (at.length > k + 1 || typeof v !== 'boolean') fail('cli.use_leader set to something other than true or false');
    if (k > 1) { if (v) patch ??= at[0]; return; }
    if (found !== undefined) fail('cli.use_leader set twice');
    found = v;
  };
  const value = (at) => {
    ws();
    const c = text[i];
    if (c === '"' || c === "'") { str(); return set(at, 'a string'); }
    if (c === '[') {
      i++;
      for (;;) {
        blank();
        if (text[i] === ']') { i++; return set(at, 'an array'); }
        // `experiments = [{ cli = { use_leader = true } }]` is the same entry list.
        value(at && PATCHES.includes(at[0]) ? at : null);
        blank();
        if (text[i] === ',') i++;
        else if (text[i] !== ']') fail('an array it cannot read');
      }
    }
    if (c === '{') {
      i++;
      set(at, 'a table');
      for (;;) {
        blank();
        if (text[i] === '}') { i++; return; }
        const k = key();
        ws();
        if (text[i] !== '=') fail('an inline table it cannot read');
        i++;
        value(at && [...at, ...k]);
        blank();
        if (text[i] === ',') i++;
        else if (text[i] !== '}') fail('an inline table it cannot read');
      }
    }
    const m = /[A-Za-z0-9_+\-.:]+(?: [0-9]{2}:[A-Za-z0-9_+\-.:]+)?/y;
    m.lastIndex = i;
    const scalar = m.exec(text);
    if (!scalar) fail('a value it cannot read');
    i = m.lastIndex;
    return set(at, scalar[0] === 'true' ? true : scalar[0] === 'false' ? false : 'a non-boolean');
  };
  try {
    let table = [];
    for (;;) {
      blank();
      if (i >= text.length) return { value: found, patch };
      if (text[i] === '[') {
        const many = text[i + 1] === '[';
        i += many ? 2 : 1;
        table = key();
        if (!text.startsWith(many ? ']]' : ']', i)) fail('a table header it cannot read');
        i += many ? 2 : 1;
        if (leaderAt(table) >= 0) fail('cli.use_leader as a table');
      } else {
        const k = key();
        if (text[i] !== '=') fail('a line that is not a key and value');
        i++;
        value([...table, ...k]);
      }
      endLine();
    }
  } catch (e) {
    return { unclear: e.message };
  }
}

/**
 * The requirements.toml macOS device management hands grok: the requirements_toml_base64 string in a forced ai.x.grok
 * preference. { text }, null when there is none, or { unclear }. GROK_TEST_MANAGED_PREFS adds a folder to look in
 * (the tests'); it never replaces the system one.
 */
function grokMdmRequirements() {
  let user = process.env.USER;
  try { user = os.userInfo().username; } catch { /* USER stands */ }
  const dirs = ['/Library/Managed Preferences', ...(process.env.GROK_TEST_MANAGED_PREFS ? [process.env.GROK_TEST_MANAGED_PREFS] : [])];
  const out = [];
  for (const file of dirs.flatMap((d) => [...(user ? [path.join(d, user, 'ai.x.grok.plist')] : []), path.join(d, 'ai.x.grok.plist')])) {
    try { fs.statSync(file); } catch (e) { if (e.code === 'ENOENT' || e.code === 'ENOTDIR') continue; out.push({ file, unclear: `unreadable (${e.code || e.message})` }); continue; }
    const plutil = (args) => spawnSync('/usr/bin/plutil', [...args, '-o', '-', file], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 10_000 });
    let doc = null, v;
    const all = plutil(['-convert', 'json']);
    if (!all.error && all.status === 0) try { doc = JSON.parse(all.stdout); } catch { doc = null; }
    if (isObject(doc)) v = doc.requirements_toml_base64;
    else {
      // A plist JSON can't hold (a date or data value) still gives up the one key.
      const one = plutil(['-extract', 'requirements_toml_base64', 'json']);
      try { if (one.error || one.status !== 0) throw new Error(); v = JSON.parse(one.stdout); } catch { out.push({ file, unclear: 'plutil could not read it' }); continue; }
    }
    if (v === undefined) continue;
    const where = `${file} (requirements_toml_base64)`;
    if (typeof v !== 'string' || !/^[A-Za-z0-9+/\s]*={0,2}\s*$/.test(v)) { out.push({ file: where, unclear: 'not a base64 string' }); continue; }
    try { out.push({ file: where, text: new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(v, 'base64')) }); } catch { out.push({ file: where, unclear: 'not UTF-8' }); }
  }
  return out;
}

/**
 * Whether grok's leader mode is on: { file } for the layer setting cli.use_leader = true, { file, patch } for one
 * whose [[experiments]], [[version_overrides]] or [[campaigns]] entry may, { file, unclear } for one that can't be read far enough to tell, or null. A leader session runs with the leader's own HOME, so the borrowed
 * servers a temporary HOME keeps out could start where inspect does not look. `cli.use_leader` is a pin: the user,
 * managed and requirements files and the macOS device-management payload all count.
 */
function grokLeader(grokHome) {
  const files = ['config.toml', 'managed_config.toml', 'requirements.toml'].map((f) => path.join(grokHome, f))
    .concat(['/etc/grok/managed_config.toml', '/etc/grok/requirements.toml']);
  const layers = [];
  for (const file of files) {
    try { layers.push({ file, text: fs.readFileSync(file, 'utf8') }); } catch (e) {
      if (e.code !== 'ENOENT' && e.code !== 'ENOTDIR') layers.push({ file, unclear: `unreadable (${e.code || e.message})` });
    }
  }
  for (const layer of [...layers, ...grokMdmRequirements()]) {
    if (layer.unclear) return layer;
    const r = tomlUseLeader(layer.text);
    if (r.unclear) return { file: layer.file, unclear: r.unclear };
    if (r.value === true) return { file: layer.file };
    if (r.patch) return { file: layer.file, patch: r.patch };
  }
  return null;
}

/**
 * Why the --investigate shell could not be sandboxed for this vendor here, or null. claude's sandbox runs on macOS and
 * Linux; grok's on Linux only, and there it needs Landlock, which the kernel lists among its active security modules.
 */
function sandboxProblem(vendor) {
  if (vendor === 'codex') return null;
  if (vendor === 'agy') return 'ask-model gives agy no shell: its commands run unconfined, outside any sandbox ask-model can check';
  if (vendor !== 'claude' && vendor !== 'grok') return `ask-model knows no shell sandbox for ${vendor}`;
  if (process.platform !== 'darwin' && process.platform !== 'linux') return `${vendor}'s shell sandbox does not run on ${process.platform}`;
  if (vendor === 'claude') return null;
  if (process.platform === 'darwin') return "grok's sandbox can't block a command's network on macOS";
  let lsm;
  try { lsm = fs.readFileSync('/sys/kernel/security/lsm', 'utf8'); } catch (e) {
    return `the kernel's security modules could not be read (/sys/kernel/security/lsm: ${e.code || e.message}), so grok's Landlock sandbox could not be confirmed`;
  }
  return lsm.trim().split(',').includes('landlock') ? null : 'Landlock is not active in this kernel, and grok would run its sandbox unenforced';
}

const VENDORS = ['claude', 'codex', 'grok', 'agy'];
const unwired = (vendor) => `ask-model has no ${vendor} CLI wiring (it runs ${VENDORS.join(', ')})`;

/** The argv for one call. `mcpOff` is codex's overrides that switch its MCP servers off (codexMcpOff). */
function argvFor(vendor, { id, effort, prompt, cwd, mode, mcpOff = [], schema = null, logFile = null, geminiDir = null, allowCommands = [], resultFile = null, resume = null, timeoutMin = AGY_TIMEOUT_MIN }) {
  if (allowCommands.length && (vendor !== 'agy' || mode !== 'build')) throw new Error('--allow-command is only for an agy --build');
  // The structured-output flags review.mjs passes: the schema's JSON for claude and grok, its file for codex.
  const json = schema ? ['--json-schema', JSON.stringify(schema.doc)] : [];
  if (vendor === 'claude') {
    // Prompt goes on stdin rather than argv: cmux's claude shim rejects arguments over 122,880 bytes.
    return ['-p', '--model', id, ...(effort ? ['--effort', effort] : []), '--output-format', 'json', ...json,
      // --tools decides which tools exist, so skipping the prompts is safe; --strict-mcp-config with
      // no --mcp-config loads no MCP server. Without the skip, a deny rule or hook blocks a read silently.
      // --setting-sources: a headless run honours the repo's .claude settings, hooks included, so only your own
      // settings load; your login is not a settings file and is still read. --investigate loads none of them
      // (`--setting-sources=`, the empty list): array settings merge across sources, so a user allowedDomains,
      // WebFetch(domain:…) grant or excludedCommands entry would reopen what CLAUDE_SANDBOX closes.
      '--dangerously-skip-permissions', '--tools', TOOLS.claude[mode], '--strict-mcp-config',
      ...(mode === 'investigate' ? ['--setting-sources=', '--settings', JSON.stringify(CLAUDE_SANDBOX)] : ['--setting-sources', 'user'])];
  }
  if (vendor === 'codex' && mode === 'build') {
    if (!resultFile) throw new Error('a codex build needs a result file for the call');
    if (resume !== null && !THREAD_ID_RE.test(resume)) throw new Error('--resume takes a codex thread id');
    const gitArgs = linkedGitArgs(cwd);
    const commitGuide = gitArgs.length
      ? 'In this linked worktree, use git add <paths>, then git commit -m "<msg>" with no pathspec. '
        + 'Git stash, merge, rebase and cherry-pick are unavailable here.\n\n'
      : '';
    prompt = BUILD_PREAMBLE + commitGuide + prompt;
    // codex rebuilds a resumed session's permissions from this invocation's config, so the sandbox is pinned on resume
    // too; `resume` takes no --sandbox of its own, so it goes on `exec` before the subcommand.
    return ['exec', '--skip-git-repo-check', '--sandbox', 'workspace-write', ...gitArgs, ...(resume === null ? [] : ['resume', resume]), '-m', id, ...(effort ? ['-c', `model_reasoning_effort=${effort}`] : []), ...mcpOff, '--json', '-o', resultFile, prompt];
  }
  if (vendor === 'codex') {
    const min = mode === 'min-tools' ? [...CODEX_TOOL_FEATURES.flatMap((f) => ['--disable', f]), '-c', 'web_search="disabled"'] : [];
    return ['exec', '--skip-git-repo-check', '--sandbox', 'read-only', '-m', id,
      ...(effort ? ['-c', `model_reasoning_effort=${effort}`] : []), ...min, ...mcpOff, ...(schema ? ['--output-schema', schema.file] : []), prompt];
  }
  if (vendor === 'agy') {
    if (mode !== 'read-only' && mode !== 'build') throw new Error(`agy runs read-only only, not ${mode}`);
    if (!logFile) throw new Error('agy needs a --log-file path for the call');
    if (mode === 'read-only' && !geminiDir) throw new Error('a read-only agy call needs a gemini dir of its own');
    const badAllow = allowCommandsProblem(allowCommands);
    if (badAllow) throw new Error(badAllow);
    // A build's allow rules go in --settings for this call alone; with none, no --settings at all.
    const allow = allowCommands.length ? ['--settings', JSON.stringify({ permissions: { allow: allowCommands.map((c) => `command(${c})`) } })] : [];
    // stream-json for its init event (the model agy was asked for) and each tool step (a denied one ends ERROR);
    // --disable-slash-commands so a prompt starting with / is text; --log-file so the call's own log is kept.
    return ['-p', prompt, '--model', id, ...(effort ? ['--effort', effort] : []), '--output-format', 'stream-json',
      '--print-timeout', `${timeoutMin * 60}s`, '--disable-slash-commands',
      ...(mode === 'build' ? ['--mode', 'accept-edits', ...allow] : [`--gemini_dir=${geminiDir}`, '--settings', JSON.stringify(AGY_SETTINGS)]),
      '--log-file', logFile, ...json];
  }
  if (vendor !== 'grok') throw new Error(unwired(vendor));
  // --disallowed-tools and --deny MCPTool keep configured MCP servers out of reach (grok has no strict-MCP flag).
  // Headless grok refuses any call that needs approval and still exits 0, so --investigate allows the shell
  // (an allow rule approves the call; deny rules still win).
  if (mode === 'x-search') {
    return ['-p', prompt, '-m', id, ...(effort ? ['--reasoning-effort', effort] : []), '--cwd', cwd,
      '--disallowed-tools', GROK_X_DENY.join(','), ...GROK_X_RULES.flatMap((r) => ['--deny', r]), '--no-subagents', '--max-turns', GROK_X_TURNS, '--output-format', 'json'];
  }
  return ['-p', prompt, '-m', id, ...(effort ? ['--reasoning-effort', effort] : []), '--cwd', cwd,
    '--tools', TOOLS.grok[mode], '--disallowed-tools', 'search_tool,use_tool', '--deny', 'MCPTool',
    ...(mode === 'investigate' ? ['--allow', 'Bash', '--sandbox', GROK_SANDBOX] : []),
    '--disable-web-search', '--no-subagents', '--max-turns', mode === 'min-tools' ? GROK_MIN_TURNS : GROK_MAX_TURNS, '--output-format', 'json', ...json];
}

// The JSON Schema ask-model checks: what the gate's schemas use. Annotations check nothing; anything else is refused.
const SCHEMA_KEYWORDS = ['type', 'properties', 'required', 'items', 'enum', 'additionalProperties', 'minimum', 'maximum', 'minItems', 'description', 'title', '$schema'];
const SCHEMA_TYPES = ['object', 'array', 'string', 'integer', 'number', 'boolean', 'null'];
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Why a schema can't be checked as written, or null. Walks every nested schema. */
function schemaProblem(s, at = 'the schema') {
  if (!isObject(s)) return `${at} must be an object`;
  const other = Object.keys(s).find((k) => !SCHEMA_KEYWORDS.includes(k));
  if (other !== undefined) return `${at} uses "${other}", which ask-model does not check (it checks ${SCHEMA_KEYWORDS.join(', ')})`;
  if (Object.hasOwn(s, 'type')) {
    const types = [].concat(s.type);
    if (!types.length || types.some((t) => !SCHEMA_TYPES.includes(t))) return `${at}.type must be one of ${SCHEMA_TYPES.join(', ')}, or a list of them`;
    const twice = types.find((t, i) => types.indexOf(t) !== i);
    if (twice !== undefined) return `${at}.type names "${twice}" twice`;
  }
  if (Object.hasOwn(s, 'properties')) {
    if (!isObject(s.properties)) return `${at}.properties must be an object`;
    for (const [k, v] of Object.entries(s.properties)) {
      const p = schemaProblem(v, `${at}.properties.${k}`);
      if (p) return p;
    }
  }
  if (Object.hasOwn(s, 'required') && (!Array.isArray(s.required) || s.required.some((k) => typeof k !== 'string'))) return `${at}.required must be a list of names`;
  const twice = (s.required || []).find((k, i) => s.required.indexOf(k) !== i);
  if (twice !== undefined) return `${at}.required names "${twice}" twice`;
  if (Object.hasOwn(s, 'items')) {
    const p = schemaProblem(s.items, `${at}.items`);
    if (p) return p;
  }
  if (Object.hasOwn(s, 'enum') && (!Array.isArray(s.enum) || !s.enum.length)) return `${at}.enum must be a non-empty list`;
  if (Object.hasOwn(s, 'additionalProperties') && typeof s.additionalProperties !== 'boolean') return `${at}.additionalProperties must be true or false`;
  for (const k of ['minimum', 'maximum']) if (Object.hasOwn(s, k) && !Number.isFinite(s[k])) return `${at}.${k} must be a number`;
  if (Object.hasOwn(s, 'minItems') && !(Number.isSafeInteger(s.minItems) && s.minItems >= 0)) return `${at}.minItems must be a whole number`;
  return null;
}

/** JSON equality by value: an object's key order does not count, an array's does. */
function sameValue(a, b) {
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => sameValue(x, b[i]));
  if (isObject(a) || isObject(b)) {
    if (!isObject(a) || !isObject(b)) return false;
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every((k) => Object.hasOwn(b, k) && sameValue(a[k], b[k]));
  }
  return a === b;
}

/** Where an answer holds a number JSON cannot hold (1e400 parses as Infinity and would print as null), or null. */
function nonFinite(v, at = '$') {
  if (typeof v === 'number') return Number.isFinite(v) ? null : at;
  if (Array.isArray(v)) for (let i = 0; i < v.length; i++) { const w = nonFinite(v[i], `${at}[${i}]`); if (w) return w; }
  else if (isObject(v)) for (const [k, x] of Object.entries(v)) { const w = nonFinite(x, `${at}.${k}`); if (w) return w; }
  return null;
}

const typeOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : Number.isInteger(v) ? 'integer' : typeof v);

/** The first way `v` fails schema `s`, as `$.path: why`, or null. */
function schemaError(v, s, at = '$') {
  if (Object.hasOwn(s, 'type')) {
    const types = [].concat(s.type), t = typeOf(v);
    if (!types.includes(t) && !(t === 'integer' && types.includes('number'))) return `${at}: ${t} where the schema wants ${types.join(' or ')}`;
  }
  if (Object.hasOwn(s, 'enum') && !s.enum.some((e) => sameValue(e, v))) {
    return `${at}: ${JSON.stringify(v)} is not one of ${s.enum.map((e) => JSON.stringify(e)).join(', ')}`;
  }
  if (typeof v === 'number') {
    if (Object.hasOwn(s, 'minimum') && v < s.minimum) return `${at}: ${v} is below the minimum ${s.minimum}`;
    if (Object.hasOwn(s, 'maximum') && v > s.maximum) return `${at}: ${v} is above the maximum ${s.maximum}`;
  }
  if (Array.isArray(v)) {
    if (Object.hasOwn(s, 'minItems') && v.length < s.minItems) return `${at}: ${v.length} item(s) where the schema wants at least ${s.minItems}`;
    if (s.items) for (let i = 0; i < v.length; i++) {
      const e = schemaError(v[i], s.items, `${at}[${i}]`);
      if (e) return e;
    }
  }
  if (isObject(v)) {
    const props = s.properties || {};
    const missing = (s.required || []).find((k) => !Object.hasOwn(v, k));
    if (missing !== undefined) return `${at}: "${missing}" is required`;
    if (s.additionalProperties === false) {
      const extra = Object.keys(v).find((k) => !Object.hasOwn(props, k));
      if (extra !== undefined) return `${at}: "${extra}" is not allowed`;
    }
    for (const [k, sub] of Object.entries(props)) {
      if (!Object.hasOwn(v, k)) continue;
      const e = schemaError(v[k], sub, `${at}.${k}`);
      if (e) return e;
    }
  }
  return null;
}

/** The --schema file, read and checked: { file, doc }, or why it can't be used. */
function loadSchema(file) {
  let doc;
  try { doc = JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (e) { return { error: `--schema ${file}: ${e instanceof SyntaxError ? `not JSON (${e.message})` : `cannot read it (${e.code || e.message})`}` }; }
  const problem = schemaProblem(doc);
  return problem ? { error: `--schema ${file}: ${problem}` } : { file: path.resolve(file), doc };
}

/**
 * The MCP servers a grok run in `cwd` would still start, from `grok inspect
 * --json` with the run's env. grok starts every configured server on every
 * run whatever --deny says, and nothing turns one off for a single call, so
 * any left means grok is not run. The parse is lib/containment.js
 * grokMcpFromInspect's, copied to keep this file standalone: output of any
 * other shape is an error, never "no servers". `projectHooks` names the
 * enabled hooks inspect says come from the project (none when it lists no
 * hooks at all).
 */
function grokMcpLeft(bin, cwd, env, { allow = [], grokHome = null } = {}) {
  const r = spawnSync(bin, ['inspect', '--json'], {
    cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 10_000, killSignal: 'SIGKILL', maxBuffer: 16 * 1024 * 1024,
  });
  if (r.error || r.status !== 0) return { error: `grok inspect failed: ${tail(r.error?.message || r.stderr || `exit ${r.status}`)}` };
  const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  const bad = (what) => ({ error: `grok inspect --json: ${what}` });
  let doc;
  try { doc = JSON.parse(r.stdout); } catch { return bad(`not JSON: ${tail(r.stdout)}`); }
  if (!isObj(doc) || !Array.isArray(doc.mcpServers) || !Array.isArray(doc.plugins)) return bad('no mcpServers and plugins lists');
  const left = [];
  for (const s of doc.mcpServers) {
    if (!isObj(s) || typeof s.name !== 'string' || !s.name) return bad('an mcpServers entry has no name');
    if (s.enabled !== undefined && typeof s.enabled !== 'boolean') return bad(`mcpServers ${s.name}: enabled is not a boolean`);
    if (s.compatibilityStatus !== undefined && typeof s.compatibilityStatus !== 'string') return bad(`mcpServers ${s.name}: compatibilityStatus is not a string`);
    if (s.compatibilityStatus === 'disabled' || s.enabled === false) continue;
    // A listed server may start only from grok's own config.toml: the same name from a project file still refuses.
    if (grokHome && allow.includes(s.name) && isObj(s.source) && s.source.type === 'configToml' && typeof s.source.path === 'string'
      && samePath(s.source.path, path.join(grokHome, 'config.toml'))) continue;
    left.push(s.name);
  }
  for (const pl of doc.plugins) {
    if (!isObj(pl) || typeof pl.name !== 'string' || !pl.name) return bad('a plugins entry has no name');
    if (pl.enabled !== undefined && typeof pl.enabled !== 'boolean') return bad(`plugin ${pl.name}: enabled is not a boolean`);
    const n = isObj(pl.provides) ? pl.provides.mcpServers : undefined;
    // Absent is not zero: only a stated whole-number count clears a plugin.
    if (!(Number.isInteger(n) && n >= 0)) return bad(`plugin ${pl.name}: provides.mcpServers is not a whole number`);
    if (pl.enabled !== false && n > 0) left.push(`${pl.name} (plugin)`);
  }
  const projectHooks = (Array.isArray(doc.hooks) ? doc.hooks : [])
    .filter((h) => isObj(h) && isObj(h.source) && h.source.type === 'project' && h.disabled !== true && h.compatibilityStatus !== 'disabled')
    .map((h) => `${h.source.path ?? '(project)'}: ${h.event ?? 'hook'}`);
  return { left, projectHooks, version: typeof doc.grokVersion === 'string' ? doc.grokVersion : null };
}

/**
 * Grok runs a trusted folder's own .grok/hooks/*.json on every call, and no
 * switch turns them off except turning folder trust off, which lets project
 * hooks run untrusted instead (GROK_FOLDER_TRUST=0, never used). So any
 * .grok/hooks entry from `cwd` up to the top of its repository keeps grok
 * from running, ~/.grok/hooks included when HOME is part of that repository.
 */
const samePath = (a, b) => {
  const real = (p) => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };
  return real(a) === real(b);
};

function grokHookFolders(cwd) {
  const real = (p) => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };
  const git = which('git');
  const top = git ? spawnSync(git, ['-C', cwd, 'rev-parse', '--show-toplevel'], { encoding: 'utf8' }) : null;
  const inRepo = top?.status === 0 && !!top.stdout.trim();
  const root = inRepo ? real(top.stdout.trim()) : real(cwd);
  // Outside a repository ~/.grok/hooks are your own hooks. Inside one (a repository at HOME, or one holding it)
  // they are the checkout's, like any other folder on the way up.
  const home = real(os.homedir());
  const found = [];
  for (let dir = real(cwd); ; dir = path.dirname(dir)) {
    const hooks = path.join(dir, '.grok', 'hooks');
    if (inRepo || dir !== home) {
      try { if (!fs.statSync(hooks).isDirectory() || fs.readdirSync(hooks).length) found.push(hooks); }
      catch (e) { if (e.code !== 'ENOENT' && e.code !== 'ENOTDIR') found.push(hooks); } // unreadable: assume it holds hooks
    }
    if (dir === root || path.dirname(dir) === dir) break;
  }
  return found;
}

/**
 * What `agy --version` prints, or null when it fails. It runs in a fresh empty folder under the temp dir, so it starts
 * nowhere near the workspace it is about to be asked about.
 */
function agyVersion(bin) {
  let dir = null;
  try {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'acs-agy-version-'));
    const v = spawnSync(bin, ['--version'], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 15_000, env: { ...process.env, ...AGY_ENV } });
    return v.error || v.status !== 0 ? null : String(v.stdout || '').trim() || null;
  } catch { return null; } finally { if (dir) fs.rmSync(dir, { recursive: true, force: true }); }
}

/** Why agy cannot be walled in on this machine, or null. The wall is macOS's sandbox-exec; nothing else is used. */
function agyWallProblem(platform = process.platform) {
  if (platform !== 'darwin') return `agy runs only inside its macOS sandbox (sandbox-exec), and this is ${platform}`;
  try { fs.accessSync(SANDBOX_EXEC, fs.constants.X_OK); } catch { return `${SANDBOX_EXEC} is missing, and agy runs only inside the sandbox it applies`; }
  return null;
}

/**
 * The folder a walled agy call in `cwd` may read: the real path of the top of the git work tree holding `cwd`, else of
 * `cwd`. HOME, or a folder holding it, is refused: allowing it back would reopen everything the wall closes. git runs
 * without any inherited GIT_* variable, since an inherited GIT_DIR or GIT_WORK_TREE (a hook's, say) would name another
 * tree. A root that does not hold `cwd` is refused, not replaced: a repository's own config can name any folder as its
 * work tree (core.worktree), and a committed folder holding HEAD, objects/ and refs/ is a repository with a config of
 * its own, so repository content alone could otherwise point the wall at ~/.ssh. Paths are the kernel's spelling
 * (realpathSync.native): the default keeps the caller's case, and HOME in the wrong case would not read as HOME.
 */
function agyReadRoot(cwd, home = os.homedir()) {
  const real = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
  const git = which('git');
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')));
  const top = git ? spawnSync(git, ['-C', cwd, 'rev-parse', '--show-toplevel'], { encoding: 'utf8', env }) : null;
  const here = real(cwd);
  const root = top?.status === 0 && top.stdout.trim() ? real(top.stdout.trim()) : here;
  if (root !== here && !here.startsWith(root.endsWith('/') ? root : `${root}/`)) {
    return { error: `${root}, the work tree git names, does not hold ${here}, the folder the call runs in (a repository's own `
      + 'config can name any tree as its work tree), so the wall would let agy read another tree' };
  }
  const h = real(home);
  if (h === root || h.startsWith(root.endsWith('/') ? root : `${root}/`)) {
    return { error: `agy would read ${root}, which is your home folder or holds it, so the wall would keep nothing out` };
  }
  return { root };
}

/**
 * The -D parameters AGY_WALL reads, each a real path: the sandbox matches the path the kernel resolves (/var is
 * /private/var). USER_TMP is macOS's own per-user temp folder, which tools that ignore TMPDIR use. { params } or { error }.
 */
function agyWallParams({ root, callTmp, logFile, bin, home = os.homedir(), tmp = os.tmpdir() }) {
  const ut = spawnSync('/usr/bin/getconf', ['DARWIN_USER_TEMP_DIR'], { encoding: 'utf8' });
  if (ut.error || ut.status !== 0 || !ut.stdout.trim()) return { error: "macOS's per-user temp folder could not be found (getconf DARWIN_USER_TEMP_DIR failed)" };
  try {
    const real = fs.realpathSync.native;
    return { params: { ROOT: real(root), CALL_TMP: real(callTmp), LOG: path.join(real(path.dirname(logFile)), path.basename(logFile)),
      AGY: real(bin), HOME: real(home), TMP: real(tmp), USER_TMP: real(ut.stdout.trim()) } };
  } catch (e) { return { error: `a path the wall names could not be resolved (${e.path ?? ''}: ${e.code || e.message})` }; }
}

/**
 * agy's plaintext token file under `home` (and, given a read-only call's gemini dir, the one agy would write there) and
 * why it refuses a call ({ file, why }), or null when there is none.
 */
function agyTokenLeft(home = os.homedir(), geminiDir = null) {
  const files = [path.join(home, AGY_TOKEN_PATH), ...(geminiDir ? [path.join(geminiDir, path.relative('.gemini', AGY_TOKEN_PATH))] : [])];
  for (const file of files) {
    try {
      fs.lstatSync(file);
      return { file, why: "holds agy's Google sign-in token in plain text (agy writes it when it cannot save a refreshed token in the keychain)" };
    } catch (e) {
      if (e.code !== 'ENOENT') return { file, why: `could not be checked (${e.code || e.message}), and it would hold agy's Google sign-in token in plain text` };
    }
  }
  return null;
}

/**
 * Why a finished walled call's answer cannot be used on sign-in grounds, or null: its log is missing or unreadable (so
 * whether agy kept the token in a file is unknown), the log says it did (AGY_TOKEN_FILE), or the token file is there now.
 */
function agyAfterCall(logFile, home = os.homedir(), geminiDir = null) {
  const unknown = 'so whether it kept its Google sign-in token in a file is unknown';
  let log;
  try { log = fs.readFileSync(logFile, 'utf8'); } catch (e) {
    return e.code === 'ENOENT' ? `agy left no log of the call at ${logFile}, ${unknown}` : `agy's log of the call, ${logFile}, could not be read (${e.code || e.message}), ${unknown}`;
  }
  if (AGY_TOKEN_FILE.test(log)) {
    return `agy switched to keeping its Google sign-in token in a file instead of the keychain (its log, ${logFile}, says `
      + `"file-based token storage"). If ${path.join(home, AGY_TOKEN_PATH)} now exists, ${AGY_TOKEN_FIX}`;
  }
  const left = agyTokenLeft(home, geminiDir);
  return left ? `${left.file} ${left.why}; ${AGY_TOKEN_FIX}` : null;
}

function linkedGitArgs(cwd) {
  // A parent shell's GIT_DIR or GIT_COMMON_DIR must never grant write access to another checkout.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
  const git = which('git');
  if (!git) return [];
  const where = spawnSync(git, ['rev-parse', '--absolute-git-dir', '--git-common-dir'],
    { cwd, env, encoding: 'utf8', timeout: 15_000 });
  if (where.status !== 0) return [];
  const [gitDir, common, end] = where.stdout.split('\n');
  if (!gitDir || !common || end !== '') return [];
  const root = fs.realpathSync.native(path.resolve(cwd, common));
  const admin = fs.realpathSync.native(gitDir);
  if (root === cwd || root.startsWith(cwd + path.sep) || path.dirname(admin) !== path.join(root, 'worktrees')) return [];
  // Only the worktree registered for this checkout can justify expanding the sandbox.
  const backlink = path.join(admin, 'gitdir');
  if (!fs.lstatSync(backlink, { throwIfNoEntry: false })?.isFile()) return [];
  const back = fs.readFileSync(backlink, 'utf8').replace(/\r?\n$/, '');
  if (back !== path.join(cwd, '.git')) return [];
  // Ref updates can write loose refs even when packed-refs is read-only. Granting
  // the parent would also let a builder change the operator's config and hooks.
  const dirs = ['objects', 'refs', 'logs'].map(name => path.join(root, name))
    .filter(dir => fs.lstatSync(dir, { throwIfNoEntry: false })?.isDirectory());
  // Git creates lockfiles on demand. Granting their parent would also allow
  // rewriting commondir, gitdir and config.worktree before the next Git command.
  const grants = [...dirs];
  for (const name of ['index', 'index.lock', 'HEAD', 'HEAD.lock', 'COMMIT_EDITMSG', 'logs']) {
    const target = path.join(admin, name);
    const stat = fs.lstatSync(target, { throwIfNoEntry: false });
    if (!stat || (name === 'logs' ? stat.isDirectory() : stat.isFile())) grants.push(target);
  }
  return grants.flatMap(target => ['--add-dir', target]);
}

function agyBuildRootProblem(cwd, home = os.homedir()) {
  try {
    const realHome = fs.realpathSync.native(home);
    if (cwd === path.parse(cwd).root || realHome === cwd || realHome.startsWith(cwd + path.sep)) {
      return 'the Git worktree root cannot be the filesystem root, your home folder or a folder holding it';
    }
    const git = which('git');
    if (!git) return 'git is not on PATH';
    // Inherited Git variables can make rev-parse accept a folder from a different checkout.
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
    const top = spawnSync(git, ['rev-parse', '--show-toplevel'], { cwd, env, encoding: 'utf8', timeout: 15_000 });
    if (top.status === 0 && fs.realpathSync.native(top.stdout.replace(/\r?\n$/, '')) === cwd) return null;
  } catch { /* A Git top that cannot be resolved is not a valid build root. */ }
  return '--build requires a canonical Git worktree root in --cwd';
}

function agyBuildAfterCall(logFile) {
  const left = agyTokenLeft();
  if (left) return `${left.file} ${left.why}. ${AGY_TOKEN_FIX}`;
  const unreadable = 'agy did not leave a readable, owned regular log for the token postflight';
  let fd;
  let log;
  try {
    fd = fs.openSync(logFile, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || stat.uid !== process.getuid() || stat.nlink !== 1 || !(stat.mode & 0o400)) {
      return unreadable;
    }
    log = fs.readFileSync(fd, 'utf8');
  } catch {
    return unreadable;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
  return AGY_TOKEN_FILE.test(log) ? 'agy logged that it fell back to file-based token storage instead of the keychain' : null;
}

/** sandbox-exec's arguments for `command` run inside AGY_WALL with `params`. */
const agyWall = (params, command) => [...Object.entries(params).flatMap(([k, v]) => ['-D', `${k}=${v}`]), '-p', AGY_WALL, ...command];

/**
 * Proof, before each call, that the wall holds on this machine's real paths, with the call's own profile and
 * parameters: /bin/cat of a fresh file in each temp folder and beside the log (in HOME) must be refused, and /bin/ls
 * of the read root must work. null when it holds, else why not. The files are made here and removed before it returns.
 */
function agyWallCanary(params) {
  const token = crypto.randomBytes(16).toString('hex');
  const dirs = [];
  try {
    const files = [...new Set([params.TMP, params.USER_TMP, path.dirname(params.LOG)])].map((d) => {
      const dir = fs.mkdtempSync(path.join(d, 'acs-agy-canary-'));
      dirs.push(dir);
      const f = path.join(dir, 'canary');
      fs.writeFileSync(f, token, { mode: 0o600 });
      return f;
    });
    const walled = (command) => spawnSync(SANDBOX_EXEC, agyWall(params, command), { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 15_000 });
    for (const f of files) {
      const r = walled(['/bin/cat', f]);
      if (r.status === 71 && /sandbox_apply/.test(r.stderr)) {
        return 'this process already runs inside a sandbox, where sandbox-exec cannot apply agy\'s wall (sandbox_apply: Operation not permitted); run it from a shell outside any sandbox';
      }
      if (r.error) return `the wall's check could not run (${r.error.code || r.error.message})`;
      if (r.status === 0 || String(r.stdout).includes(token)) return `the wall let a test read ${f}, which it should refuse`;
      if (!/Operation not permitted/.test(r.stderr)) return `the wall's check of ${f} ended without the sandbox's refusal (exit ${r.status ?? r.signal}: ${tail(r.stderr)})`;
    }
    const ls = walled(['/bin/ls', '-a', params.ROOT]);
    if (ls.error || ls.status !== 0) return `the wall refused to list the folder under review, ${params.ROOT} (${tail(ls.stderr || ls.error?.message)})`;
    return null;
  } catch (e) {
    return `the wall's check could not set up its test files (${e.code || e.message})`;
  } finally {
    for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
  }
}

/**
 * The workspace customizations agy would run for a call in `cwd`: every AGY_WORKSPACE name, of any type, from `cwd`
 * up to the filesystem root, not git's top folder (agy's own stop rule is its own, and a linked worktree's .git is a
 * file). One that can't be looked at counts. No folder is exempt, home included.
 */
function agyWorkspaceFiles(cwd) {
  let dir;
  try { dir = fs.realpathSync(cwd); } catch { dir = path.resolve(cwd); }
  const found = [];
  for (;;) {
    for (const d of AGY_WORKSPACE.dirs) for (const n of AGY_WORKSPACE.names) {
      const p = path.join(dir, d, n);
      try { fs.lstatSync(p); found.push(p); } catch (e) { if (e.code !== 'ENOENT' && e.code !== 'ENOTDIR') found.push(p); }
    }
    if (path.dirname(dir) === dir) break;
    dir = path.dirname(dir);
  }
  return found;
}

/**
 * Codex has no strict-MCP flag, and `-c mcp_servers={}` is merged into the
 * table rather than replacing it. So each server `codex mcp list` reports for
 * this folder (project servers included) is switched off with one inline
 * table: a dotted -c path cannot quote a name holding '.', ':', '@' or '/'.
 * A server a plugin provides has no mcp_servers entry, so the override makes
 * one with no transport and codex refuses the whole config. When that check
 * fails, plugins go off as a whole (`features.plugins=false`, what `codex
 * --disable plugins` sets), and the override covers only the servers still
 * listed. Either way a last `mcp list` under the final overrides must show
 * every server disabled, or codex is not run. None of these calls reaches a model.
 */
function codexMcpOff(bin, cwd) {
  const list = (extra) => {
    const r = spawnSync(bin, ['mcp', 'list', '--json', ...extra], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024 });
    if (r.error || r.status !== 0) return { error: `codex mcp list failed: ${tail(r.error?.message || r.stderr || r.stdout)}` };
    try {
      const servers = JSON.parse(r.stdout);
      if (Array.isArray(servers)) return { servers };
    } catch {}
    return { error: `codex mcp list printed no server list: ${tail(r.stdout)}` };
  };
  const names = (servers) => servers.map((s) => s?.name).filter((n) => typeof n === 'string');
  // JSON's string escapes are valid TOML basic-string escapes.
  const off = (servers) => ['-c', `mcp_servers={${names(servers).map((n) => `${JSON.stringify(n)}={enabled=false}`).join(',')}}`];
  const allOff = (args, check) => {
    const on = check.servers.filter((s) => s?.enabled !== false).map((s) => s?.name ?? '(unnamed)');
    return on.length ? { error: `codex MCP servers still enabled under the override: ${on.join(', ')}` } : { args };
  };
  const found = list([]);
  if (found.error) return found;
  if (!found.servers.length) return { args: [] };
  const check = list(off(found.servers));
  if (!check.error) return allOff(off(found.servers), check);

  const PLUGINS_OFF = ['-c', 'features.plugins=false'];
  const rest = list(PLUGINS_OFF);
  if (rest.error) return check;
  const left = new Set(names(rest.servers));
  const fromPlugins = names(found.servers).filter((n) => !left.has(n));
  // Only a server that leaves with the plugins explains the refusal; otherwise the first error stands.
  if (!fromPlugins.length) return check;
  const args = [...PLUGINS_OFF, ...(rest.servers.length ? off(rest.servers) : [])];
  const final = list(args);
  if (final.error) return { error: `${final.error} (with plugins off for ${fromPlugins.join(', ')})` };
  return allOff(args, final);
}

function parse(argv) {
  const o = { investigate: false, json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h' || a === '--help') return { help: true };
    if (a === '--investigate' || a === '--json' || a === '--second' || a === '--build') { o[a.slice(2)] = true; continue; }
    if (a === '--no-tools') { o.noTools = true; continue; }
    if (a === '--min-tools') { o.minTools = true; continue; }
    if (a === '--x-search') { o.xSearch = true; continue; }
    if (a === '--record-build') { o.recordBuild = true; continue; }
    // Repeatable, so it is read before the one-value flags, which refuse a second use.
    if (a === '--allow-command') {
      const v = argv[++i];
      if (v === undefined || v.startsWith('-')) return { error: '--allow-command needs a value' };
      (o.allowCommands ??= []).push(v);
      continue;
    }
    const key = VALUE_FLAGS[a];
    if (!key) return { error: `unexpected argument ${JSON.stringify(a)}` };
    const v = argv[++i];
    // An empty effort is allowed and means none; any other value must be there and not a flag.
    if (v === undefined || v.startsWith('-') || (v === '' && key !== 'effort')) return { error: `${a} needs a value` };
    if (o[key] !== undefined) return { error: `${a} given twice` };
    o[key] = v;
  }
  if ((o.role === undefined) === (o.family === undefined)) return { error: 'name exactly one of --role and --family' };
  if (o.second && o.role === undefined) return { error: '--second asks a role\'s second opinion; it needs --role' };
  if (o.effortFrom !== undefined) {
    if (o.family === undefined) return { error: '--effort-from needs --family (a role already has its effort)' };
    o.effortFrom = o.effortFrom.split(',').map((n) => n.trim());
    if (o.effortFrom.some((n) => !n)) return { error: '--effort-from takes role names separated by commas' };
  }
  if (o.promptFile === undefined) return { error: '--prompt-file is required' };
  if (o.allowCommands) {
    if (!o.build) return { error: '--allow-command is only for --build' };
    const bad = allowCommandsProblem(o.allowCommands);
    if (bad) return { error: bad };
  }
  if (o.resume !== undefined) {
    if (!o.build) return { error: '--resume is only for --build' };
    if (!THREAD_ID_RE.test(o.resume)) return { error: `--resume takes a codex thread id (a lowercase UUID), not ${JSON.stringify(o.resume)}` };
  }
  if (o.timeoutMin !== undefined) {
    if (agyTimeoutMin(o.timeoutMin) === null) return { error: `--timeout-min takes a whole number of minutes, 1 to ${AGY_TIMEOUT_MIN_MAX}, not ${JSON.stringify(o.timeoutMin)}` };
    o.timeoutMin = agyTimeoutMin(o.timeoutMin);
  }
  if (!o.build && !o.recordBuild && (o.goal !== undefined || o.stage !== undefined)) return { error: '--goal and --stage require --build or --record-build' };
  if (o.goal !== undefined && !o.goal.trim()) return { error: '--goal needs a value' };
  if (o.stage !== undefined && !['phase', 'fix', 'polish', 'resume'].includes(o.stage)) return { error: '--stage takes phase, fix, polish or resume' };
  if (o.durationMs !== undefined) {
    if (!o.recordBuild) return { error: '--duration-ms is only for --record-build' };
    if (!/^\d+$/.test(o.durationMs) || !Number.isSafeInteger(Number(o.durationMs))) return { error: '--duration-ms takes a nonnegative integer' };
    o.durationMs = Number(o.durationMs);
  }
  if (o.headBefore !== undefined && !o.recordBuild) return { error: '--head-before is only for --record-build' };
  if (o.outcome !== undefined && !o.recordBuild) return { error: '--outcome is only for --record-build' };
  if (o.recordBuild) {
    if (o.family === undefined) return { error: '--record-build requires --family' };
    if (o.cwd === undefined) return { error: '--record-build requires --cwd' };
    if (o.headBefore === undefined) return { error: '--record-build requires --head-before <sha>' };
    if (!/^[0-9a-f]{7,64}$/i.test(o.headBefore)) return { error: `--head-before takes a commit sha, not ${JSON.stringify(o.headBefore)}` };
    if (o.outcome !== undefined && !RECORD_OUTCOMES.has(o.outcome)) {
      return { error: `--outcome takes completed, failed or interrupted, not ${JSON.stringify(o.outcome)}` };
    }
    const other = o.build ? '--build' : o.investigate ? '--investigate' : o.noTools ? '--no-tools' : o.minTools ? '--min-tools'
      : o.xSearch ? '--x-search' : o.schemaFile !== undefined ? '--schema' : o.timeoutMin !== undefined ? '--timeout-min' : null;
    if (other) return { error: `--record-build and ${other} cannot both be given` };
  }
  if (o.build) {
    if (o.cwd === undefined) return { error: '--build requires an explicit --cwd at the canonical Git worktree root' };
    if (o.role !== undefined && o.role !== 'builder') return { error: '--build only accepts the builder role' };
    const other = o.investigate ? '--investigate' : o.noTools ? '--no-tools' : o.minTools ? '--min-tools'
      : o.xSearch ? '--x-search' : o.schemaFile !== undefined ? '--schema' : null;
    if (other) return { error: `--build and ${other} cannot both be given` };
  }
  if (o.noTools && o.investigate) return { error: '--no-tools and --investigate cannot both be given' };
  if (o.minTools && (o.investigate || o.noTools)) return { error: `--min-tools and ${o.investigate ? '--investigate' : '--no-tools'} cannot both be given` };
  if (o.xSearch) {
    const other = o.investigate ? '--investigate' : o.noTools ? '--no-tools' : o.minTools ? '--min-tools' : o.schemaFile !== undefined ? '--schema' : null;
    if (other) return { error: `--x-search and ${other} cannot both be given` };
  }
  if (o.effort && !EFFORTS.has(o.effort)) return { error: `--effort ${JSON.stringify(o.effort)} is not one of ${[...EFFORTS].join('/')} (or empty for none)` };
  return o;
}

/** family, id and effort ('' = none), or why not. A flag effort wins over the role's and the flavor's. */
function resolve(o) {
  if (o.role !== undefined) {
    const r = resolveRole(o.role);
    if (r.pauseError) process.stderr.write(`ask-model: ${r.pauseError} — nothing is paused until it is fixed\n`);
    if (r.error) return { error: r.error };
    const line = pauseLine(r);
    if (line) process.stderr.write(`ask-model: ${line}\n`);
    if (o.second) {
      if (r.altSkipped) return { error: `role "${o.role}"'s second opinion (${r.altSkipped.family}) is paused; resume ${r.altSkipped.by}, or name a family with --family` };
      if (!r.alt) return { error: `role "${o.role}" has no second opinion (alt); set one in ACS → Models → Roles` };
      return { family: r.alt, id: r.altId, effort: o.effort ?? r.altEffort ?? '' };
    }
    return { family: r.family, id: r.id, effort: o.effort ?? r.effort ?? '' };
  }
  const { registry, error } = loadRegistry();
  if (error) return { error: `model registry is invalid — ${error}` };
  // A family, never a raw id: the registry is where ids live.
  if (!Object.hasOwn(registry.models, o.family)) {
    return { error: `"${o.family}" is not a model family (known: ${Object.keys(registry.models).join(', ')})` };
  }
  const m = resolveModel(o.family);
  if (m.error) return { error: m.error };
  if (o.effort !== undefined) return { family: o.family, id: m.id, effort: o.effort };
  if (o.effortFrom !== undefined || o.build || o.recordBuild) {
    const e = familyEffort(o.family, o.effortFrom ?? ['builder'], { alt: o.effortFrom !== undefined });
    if (e.error) return { error: e.error };
    return { family: o.family, id: m.id, effort: e.effort };
  }
  const f = resolveFlavor(o.family);
  if (f.error) return { error: f.error };
  return { family: o.family, id: m.id, effort: f.flavor.effort || '' };
}

/** The executable `name` on PATH, absolute entries only, so a repo's ./claude is never picked. */
function which(name) {
  for (const dir of String(process.env.PATH || '').split(path.delimiter)) {
    if (!path.isAbsolute(dir)) continue;
    const p = path.join(dir, name);
    try {
      fs.accessSync(p, fs.constants.X_OK);
      if (fs.statSync(p).isFile()) return p;
    } catch {}
  }
  return null;
}

/**
 * Every file whose state the after-call check compares: the work tree's .git (a folder, or a linked worktree's
 * gitfile), the git dir's commondir, the config and config.worktree of the git dir and common dir, and each file those
 * configs include (include.path, and every includeIf.*.path whatever its condition, up to git's 10 levels). The
 * after-call git never reads any of them, so a change here cannot make the check run a command; it is reported
 * because the caller's next git would read it. `git` is the confined git (confinedGit), which reads only the file it is given.
 */
function guardFiles(repo, git) {
  const files = [path.join(repo.root, '.git'), path.join(repo.gitDir, 'commondir'),
    ...[repo.gitDir, repo.commonDir].flatMap((d) => [path.join(d, 'config'), path.join(d, 'config.worktree')])];
  const seen = new Set();
  const walk = (file, depth) => {
    if (seen.has(file)) return;
    seen.add(file);
    // git stops at 10 levels of includes.
    if (depth > 10 || !fs.existsSync(file)) return;
    const r = git('config', '--file', file, '--no-includes', '--null', '--type=path', '--get-regexp', '^include(if\\..*)?\\.path$');
    for (const entry of String(r.stdout || '').split('\0')) {
      const value = entry.slice(entry.indexOf('\n') + 1);
      if (entry.includes('\n') && value) walk(path.resolve(path.dirname(file), value), depth + 1);
    }
  };
  for (const f of files) walk(f, 0);
  return [...seen];
}

/** Each file's state: missing, a folder, its sha256, or a symlink's target with the sha256 of what it points at. */
function gitGuard(files) {
  const hash = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
  return new Map(files.map((f) => {
    let state = 'missing';
    try {
      const s = fs.lstatSync(f);
      if (s.isSymbolicLink()) {
        let to = 'missing';
        try { to = fs.statSync(f).isDirectory() ? 'dir' : hash(f); } catch (e) { if (e.code !== 'ENOENT' && e.code !== 'ENOTDIR') to = `unreadable ${e.code || e.message}`; }
        state = `link ${fs.readlinkSync(f)} ${to}`;
      } else state = s.isDirectory() ? 'dir' : `file ${hash(f)}`;
    } catch (e) { if (e.code !== 'ENOENT' && e.code !== 'ENOTDIR') state = `unreadable ${e.code || e.message}`; }
    return [f, state];
  }));
}

/**
 * Where the repository holding `cwd` is, or null outside a git work tree. This runs the caller's git as they would,
 * before the call, when the config is still theirs; rev-parse reads no index and runs no configured command. `env` is
 * the caller's, or for a submodule the caller's without the variables that route git to a repository (localEnv).
 */
function locateRepo(bin, cwd, env = process.env) {
  const where = spawnSync(bin, ['--no-optional-locks', 'rev-parse', '--show-toplevel', '--absolute-git-dir', '--git-common-dir', '--show-object-format'],
    { cwd, env, encoding: 'utf8' });
  if (where.error || where.status !== 0) return null;
  const [root, gitDir, common, format] = where.stdout.split('\n');
  if (!root || !gitDir || !common) return null;
  const repo = { root, gitDir, commonDir: path.resolve(cwd, common), format: format || 'sha1' };
  // The ignore rules the caller's git uses outside the work tree, read now so the after-call git sees the same ones.
  const xf = spawnSync(bin, ['config', '--type=path', '--get', 'core.excludesFile'], { cwd: root, env, encoding: 'utf8' });
  const global = xf.status === 0 && xf.stdout.trim()
    ? xf.stdout.trim() : path.join(env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'git', 'ignore');
  // One file, so a later pattern wins: the global rules first, then info/exclude, which git ranks above them.
  repo.excludes = [global, path.join(repo.commonDir, 'info', 'exclude')]
    .map((f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } }).join('\n');
  return repo;
}

/**
 * The caller's env without the variables `rev-parse --local-env-vars` lists, so a GIT_DIR or GIT_WORK_TREE meant for
 * the superproject cannot answer for a submodule. GIT_CONFIG_PARAMETERS and GIT_CONFIG_COUNT are on that list but
 * kept, as git keeps them when it runs in a submodule: a caller's `git -c` or env-only settings apply there too.
 */
const KEPT_IN_SUBMODULES = ['GIT_CONFIG_PARAMETERS', 'GIT_CONFIG_COUNT'];
function localEnv(bin) {
  const r = spawnSync(bin, ['rev-parse', '--local-env-vars'], { encoding: 'utf8' });
  const names = (r.status === 0 && r.stdout.trim() ? r.stdout.split('\n').filter(Boolean)
    : ['GIT_ALTERNATE_OBJECT_DIRECTORIES', 'GIT_CONFIG', 'GIT_OBJECT_DIRECTORY', 'GIT_DIR',
      'GIT_WORK_TREE', 'GIT_IMPLICIT_WORK_TREE', 'GIT_GRAFT_FILE', 'GIT_INDEX_FILE', 'GIT_NO_REPLACE_OBJECTS', 'GIT_REPLACE_REF_BASE', 'GIT_PREFIX',
      'GIT_SHALLOW_FILE', 'GIT_COMMON_DIR']).filter((n) => !KEPT_IN_SUBMODULES.includes(n));
  return Object.fromEntries(Object.entries(process.env).filter(([k]) => !names.includes(k)));
}

/**
 * git confined to the data of `repo`: GIT_DIR and GIT_COMMON_DIR are a fresh temp folder holding a config ask-model
 * writes (no include, no filter or fsmonitor, no excludes or attributes file), a copy of HEAD, the pinned ignore rules,
 * and links to the repository's refs; the index and objects are the repository's, named by GIT_INDEX_FILE and
 * GIT_OBJECT_DIRECTORY. No GIT_* variable is inherited, the system and global configs are off, so no config git reads
 * is one the repository or the shell controls. What the shell can still write (.gitattributes, the index, refs,
 * objects) is data: an attribute names a filter, and no filter is defined. Status, ls-files and rev-parse run no
 * command but what config names.
 */
function confinedGit(bin, repo) {
  if (fs.existsSync(path.join(repo.commonDir, 'reftable'))) return { error: `${repo.root} keeps its refs in reftable, which the change check cannot read` };
  let dir;
  try {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ask-model-git-'));
    const sha256 = repo.format === 'sha256';
    fs.writeFileSync(path.join(dir, 'config'), `[core]\n\trepositoryformatversion = ${sha256 ? 1 : 0}\n\tbare = false\n\tfsmonitor = false\n`
      + `\tuntrackedCache = false\n\texcludesFile = ${os.devNull}\n\tattributesFile = ${os.devNull}\n${sha256 ? '[extensions]\n\tobjectFormat = sha256\n' : ''}`);
    fs.writeFileSync(path.join(dir, 'HEAD'), fs.readFileSync(path.join(repo.gitDir, 'HEAD')));
    fs.symlinkSync(path.join(repo.commonDir, 'refs'), path.join(dir, 'refs'));
    if (fs.existsSync(path.join(repo.commonDir, 'packed-refs'))) fs.symlinkSync(path.join(repo.commonDir, 'packed-refs'), path.join(dir, 'packed-refs'));
    // A split index keeps its shared part beside the index, and git looks for it in GIT_DIR.
    for (const f of fs.readdirSync(repo.gitDir)) if (f.startsWith('sharedindex.')) fs.symlinkSync(path.join(repo.gitDir, f), path.join(dir, f));
    fs.mkdirSync(path.join(dir, 'info'));
    fs.writeFileSync(path.join(dir, 'info', 'exclude'), repo.excludes ?? '');
  } catch (e) {
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
    return { error: `git could not be confined for ${repo.root} (${e.code || e.message})` };
  }
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')));
  Object.assign(env, { GIT_DIR: dir, GIT_COMMON_DIR: dir, GIT_WORK_TREE: repo.root, GIT_INDEX_FILE: path.join(repo.gitDir, 'index'),
    GIT_OBJECT_DIRECTORY: path.join(repo.commonDir, 'objects'), GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: os.devNull, GIT_ATTR_NOSYSTEM: '1' });
  const git = (...a) => spawnSync(bin, ['--no-optional-locks', ...a], { cwd: repo.root, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const gitAsync = (abortSignal, ...a) => new Promise((resolve) => {
    if (abortSignal?.aborted) { resolve({ aborted: true }); return; }
    let child;
    const out = [];
    const err = [];
    let settled = false;
    const settle = (r) => {
      if (settled) return;
      settled = true;
      abortSignal?.removeEventListener('abort', onAbort);
      resolve(r);
    };
    const onAbort = () => {
      try { if (child?.pid) process.kill(-child.pid, 'SIGKILL'); } catch { try { child?.kill('SIGKILL'); } catch {} }
      settle({ aborted: true });
    };
    abortSignal?.addEventListener('abort', onAbort, { once: true });
    try {
      child = spawn(bin, ['--no-optional-locks', ...a], { cwd: repo.root, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
    } catch (error) {
      settle({ error });
      return;
    }
    child.stdout.on('data', (d) => out.push(d));
    child.stderr.on('data', (d) => err.push(d));
    child.on('error', (error) => settle({ error }));
    child.on('close', (status, signal) => settle({
      status, signal, stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8'),
    }));
  });
  return { git, gitAsync, done: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

/** The guarded files of `repo` and its pinned submodules that changed, relative to `top`. */
function guardChanges(repo, top) {
  const now = gitGuard([...repo.guard.keys()]);
  return [...[...repo.guard.keys()].filter((f) => repo.guard.get(f) !== now.get(f)).map((f) => path.relative(top, f) || f),
    ...repo.subs.flatMap((s) => (s.repo ? guardChanges(s.repo, top) : []))];
}

/**
 * One repository's state through confined git, its submodules' folded in under their paths. `pinning` is the
 * before-call read: it fingerprints the guarded files and finds each submodule's repository (locateRepo); after the
 * call only the repositories pinned then are read, and a submodule that had none is compared by its folder listing.
 */
function readRepo(bin, repo, pinning) {
  const c = confinedGit(bin, repo);
  if (c.error) return c;
  try {
    const { git } = c;
    if (pinning) repo.guard = gitGuard(guardFiles(repo, git));
    const fail = (what, r) => ({ error: `git ${what} failed in ${repo.root}: ${(r.stderr || r.error?.message || '').trim() || `exit ${r.status}`}` });
    const commit = git('rev-parse', '--verify', '-q', 'HEAD');
    const branch = git('symbolic-ref', '-q', '--short', 'HEAD');
    const heads = new Map([['', `${commit.status === 0 ? commit.stdout.trim().slice(0, 12) : '(no commit)'} (${branch.status === 0 ? branch.stdout.trim() : 'detached'})`]]);
    // Submodules are read below, each through its own confined git: git's own recursion would run a git that reads
    // the submodule's config.
    const st = git('status', '--porcelain=v2', '-z', '--untracked-files=all', '--ignore-submodules=all');
    if (st.error || st.status !== 0) return fail('status', st);
    const seen = new Map();
    const fields = st.stdout.split('\0');
    for (let i = 0; i < fields.length; i++) {
      const e = fields[i];
      // v2 entries: `1 XY sub mH mI mW hH hI path`, `2 … score path` then the old path, `u …` (10 fields before
      // the path), `? path`. A path may hold spaces, so it is everything after the fixed fields.
      let file, fixed;
      if (e[0] === '?') { fixed = '??'; file = e.slice(2); }
      else if (e[0] === '1' || e[0] === '2' || e[0] === 'u') {
        const words = e.split(' ');
        const at = { 1: 8, 2: 9, u: 10 }[e[0]];
        fixed = words.slice(1, at).join(' ');
        file = words.slice(at).join(' ');
        if (e[0] === '2') i++;
      } else continue;
      let stamp = 'missing';
      try { const s = fs.lstatSync(path.join(repo.root, file)); stamp = `${s.mode}:${s.size}:${s.mtimeMs}:${s.ctimeMs}`; } catch {}
      seen.set(file, `${fixed} ${stamp}`);
    }
    // The index's submodule entries, so a staged submodule commit shows though status leaves submodules out.
    const ls = git('ls-files', '--stage', '-z');
    if (ls.error || ls.status !== 0) return fail('ls-files', ls);
    const links = [];
    for (const e of ls.stdout.split('\0')) {
      if (!e.startsWith('160000 ')) continue;
      const tab = e.indexOf('\t');
      const p = e.slice(tab + 1);
      // Every stage of a conflicted entry, after the status line status may have given it.
      seen.set(p, `${seen.has(p) ? `${seen.get(p)} ` : ''}submodule ${e.slice(7, tab)}`);
      if (!links.includes(p)) links.push(p);
    }
    if (pinning) {
      const env = links.length ? localEnv(bin) : null;
      repo.subs = links.map((p) => {
        const root = path.join(repo.root, p);
        const sub = fs.existsSync(path.join(root, '.git')) ? locateRepo(bin, root, env) : null;
        return { path: p, repo: sub && fs.realpathSync(sub.root) === fs.realpathSync(root) ? sub : null };
      });
    }
    for (const p of new Set([...repo.subs.map((s) => s.path), ...links])) {
      const pinned = repo.subs.find((s) => s.path === p)?.repo;
      if (!pinned) {
        let names = 'missing';
        try { names = fs.readdirSync(path.join(repo.root, p)).sort().join('\0'); } catch {}
        seen.set(`${p}/`, `not checked out: ${names}`);
        continue;
      }
      const sub = readRepo(bin, pinned, pinning);
      if (sub.error) return sub;
      for (const [k, v] of sub.heads) heads.set(k ? `${p}/${k}` : p, v);
      for (const [k, v] of sub.paths) seen.set(`${p}/${k}`, v);
    }
    return { heads, paths: seen, repo };
  } finally { c.done(); }
}

/**
 * The work tree's state, null outside a git work tree, or { error } when git is not on PATH (absolute entries only) or
 * the repository can't be read: HEAD (its commit and branch), so a checkout that leaves the status clean still shows,
 * and every path `git status` reports with its porcelain fields (status, modes, and the HEAD and index object names,
 * so a change to the index shows) and the file's mode, size, mtime and ctime (so a write or chmod to a file that was
 * already dirty shows); each checked-out submodule the same way, under its path. Ignored files and anything outside
 * the repository are not seen. --no-optional-locks: reading must not write the index.
 * Before the call git runs once as the caller would, to find the repository (locateRepo); every read runs confined
 * git (confinedGit). `pin`, the before-snapshot, is checked first: when a guarded file changed, git is not run at all
 * and the result is { tampered }, naming them. A repository that can't be read after the call gives null.
 */
function snapshot(cwd, pin = null) {
  // git from an absolute PATH entry only (which), so a repo's ./git never answers for the work tree.
  const bin = which('git');
  if (!bin) return { error: 'git is not on PATH' };
  if (pin) {
    const tampered = guardChanges(pin.repo, pin.repo.root);
    if (tampered.length) return { tampered: tampered.sort() };
    const after = readRepo(bin, pin.repo, false);
    return after?.error ? null : after;
  }
  const repo = locateRepo(bin, cwd);
  return repo && readRepo(bin, repo, true);
}

/** What differs: each moved HEAD first (the work tree's, then a submodule's under its path), naming both commits, then each path. */
function changedPaths(before, after) {
  const moved = [...new Set([...before.heads.keys(), ...after.heads.keys()])].filter((k) => before.heads.get(k) !== after.heads.get(k))
    .map((k) => `${k ? `${k}: ` : ''}HEAD ${before.heads.get(k) ?? '(none)'} → ${after.heads.get(k) ?? '(none)'}`);
  const { paths: b } = before;
  const { paths: a } = after;
  return [...moved, ...[...new Set([...b.keys(), ...a.keys()])].filter((p) => b.get(p) !== a.get(p)).sort()];
}

const BUILD_GIT_LIST_MAX = 200;

/**
 * Where the build log lives, beside the review log: the same folder review.mjs resolves (ACS's review-log/ when it
 * exists; else ~/.claude/review-log/ when it exists; else ~/.claude/ when the older ~/.claude/review-log.jsonl exists;
 * else ACS's review-log/, created on first write). Copied rather than imported so ask-model stays standalone.
 */
function buildLogPath(home = os.homedir()) {
  const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
  const acs = path.join(home, '.agent-config-studio', 'review-log');
  if (isDir(acs)) return path.join(acs, 'build-log.jsonl');
  const claudeDir = path.join(home, '.claude', 'review-log');
  if (isDir(claudeDir)) return path.join(claudeDir, 'build-log.jsonl');
  const legacy = path.join(home, '.claude', 'review-log.jsonl');
  if (fs.existsSync(legacy)) return path.join(home, '.claude', 'build-log.jsonl');
  return path.join(acs, 'build-log.jsonl');
}

const BUILD_SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'];
const signalExitCode = (sig) => {
  const num = os.constants.signals[sig];
  return Number.isInteger(num) ? 128 + num : 4;
};

function createPostflightGuard() {
  const controller = new AbortController();
  const guard = {
    armed: false,
    signal: null,
    abortSignal: controller.signal,
    onSignal(sig) {
      guard.signal ??= sig;
      if (!controller.signal.aborted) controller.abort();
    },
    arm() {
      if (guard.armed) return;
      guard.armed = true;
      for (const s of BUILD_SIGNALS) process.on(s, guard.onSignal);
    },
    disarm() {
      if (!guard.armed) return;
      guard.armed = false;
      for (const s of BUILD_SIGNALS) process.off(s, guard.onSignal);
    },
  };
  return guard;
}

function buildLogRecord({ goal, stage, durationMs, family, model, effort, route, cwd, branch, briefHash, threadId = null, exitCode = null, completed = null, outcome = null, answerMissing, git }) {
  return {
    ts: new Date().toISOString(),
    goal, stage, durationMs,
    family,
    model,
    effort: effort || null,
    route,
    cwd,
    branch: branch ?? null,
    briefHash,
    ...(threadId && { threadId }),
    exitCode: exitCode ?? null,
    completed: typeof completed === 'boolean' ? completed : null,
    ...(outcome && { outcome }),
    ...(answerMissing !== undefined && { answerMissing: Boolean(answerMissing) }),
    git,
  };
}

function appendBuildLog(record, { warn = true, file = buildLogPath(), createDir = true } = {}) {
  try {
    if (createDir) fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, `${JSON.stringify(record)}\n`);
    return { ok: true, file };
  } catch (e) {
    const error = e.code || e.message;
    if (warn) process.stderr.write(`ask-model: warning: could not append to build log ${file}: ${error}\n`);
    return { ok: false, file, error };
  }
}

/**
 * Where a build starts, for its git report: the repository (found as the caller's git would, or with local git routing
 * stripped when recording a given headBefore) and HEAD's commit, null on an unborn branch; or { error }. Read through
 * confined git, as every read after the call is too.
 */
function buildGitStart(cwd, headBefore = undefined) {
  const bin = which('git');
  if (!bin) return { error: 'git is not on PATH' };
  const repo = locateRepo(bin, cwd, headBefore !== undefined ? localEnv(bin) : process.env);
  if (!repo) return { error: `${cwd} could not be read as a git work tree` };
  const c = confinedGit(bin, repo);
  if (c.error) return { error: c.error };
  try {
    if (headBefore !== undefined) {
      const before = c.git('rev-parse', '--verify', '-q', `${headBefore}^{commit}`);
      if (before.error || before.status !== 0) return { error: `--head-before ${headBefore} is not a commit in ${repo.root}` };
      return { bin, repo, head: before.stdout.trim(), subs: pinSubmodules(bin, repo, c.git) };
    }
    const head = c.git('rev-parse', '--verify', '-q', 'HEAD^{commit}');
    return { bin, repo, head: head.status === 0 ? head.stdout.trim() : null, subs: pinSubmodules(bin, repo, c.git) };
  } finally { c.done(); }
}

/** Each gitlink path's object name, from `ls-files --stage` or `ls-tree -r` output (-z). */
function gitlinks(stdout) {
  const links = new Map();
  for (const e of String(stdout || '').split('\0')) {
    if (!e.startsWith('160000 ')) continue;
    const tab = e.indexOf('\t');
    links.set(e.slice(tab + 1), e.slice(7, tab).split(' ').find((w) => /^[0-9a-f]{40,64}$/.test(w)));
  }
  return links;
}

// A folder's sorted entry names, as readRepo compares a submodule that is not checked out.
const folderListing = (dir) => { try { return fs.readdirSync(dir).sort().join('\0'); } catch { return 'missing'; } };

/**
 * The submodules of `repo` before the build, or null when they cannot be listed. A checked-out one carries its own
 * repository, found as the caller's git would find it (locateRepo), and its submodules in turn; one with no .git carries
 * its folder listing, which is compared after the build as readRepo compares it; one whose repository cannot be read
 * carries a null listing, and always reports as changed.
 */
function pinSubmodules(bin, repo, git) {
  const ls = git('ls-files', '--stage', '-z');
  if (ls.error || ls.status !== 0) return null;
  const paths = [...gitlinks(ls.stdout).keys()];
  const env = paths.length ? localEnv(bin) : null;
  return paths.map((p) => {
    const root = path.join(repo.root, p);
    if (!fs.existsSync(path.join(root, '.git'))) return { path: p, repo: null, listing: folderListing(root) };
    // A .git whose repository cannot be found, or is another one, is a checkout this cannot read: unread, never clean.
    const sub = locateRepo(bin, root, env);
    if (!sub || fs.realpathSync(sub.root) !== fs.realpathSync(root)) return { path: p, repo: null, listing: null };
    const c = confinedGit(bin, sub);
    if (c.error) return { path: p, repo: null, listing: null };
    try { return { path: p, repo: sub, subs: pinSubmodules(bin, sub, c.git) }; } finally { c.done(); }
  });
}

/**
 * The submodule lines status would print without --ignore-submodules, read without letting git recurse (which would
 * read each submodule's own config): `XY <path>`, X when the index's gitlink differs from HEAD's, Y when a submodule
 * may hold work: one checked out before the build whose HEAD differs from the index's gitlink or whose own tree (nested
 * submodules included) has changes, one not checked out before whose folder listing changed, and any submodule that
 * was not or cannot be read. { error } when the gitlinks themselves cannot be read.
 */
async function submoduleStatus(bin, subs, git, root, prefix = '', interrupt = null) {
  const lines = [];
  const index = await git('ls-files', '--stage', '-z');
  if (index.aborted) return { aborted: true };
  if (index.error || index.status !== 0) return { error: `git ls-files failed in ${prefix || 'the work tree'}` };
  const headCheck = await git('rev-parse', '--verify', '-q', 'HEAD^{commit}');
  if (headCheck.aborted) return { aborted: true };
  const hasHead = headCheck.status === 0;
  const head = hasHead ? await git('ls-tree', '-r', '-z', 'HEAD') : null;
  if (head?.aborted) return { aborted: true };
  if (head && (head.error || head.status !== 0)) return { error: `git ls-tree failed in ${prefix || 'the work tree'}` };
  const staged = gitlinks(index.stdout);
  const committed = gitlinks(head ? head.stdout : '');
  for (const p of new Set([...committed.keys(), ...staged.keys()])) {
    if (interrupt?.signal) return { aborted: true };
    const x = !staged.has(p) ? 'D' : !committed.has(p) ? 'A' : staged.get(p) !== committed.get(p) ? 'M' : ' ';
    let y = ' ';
    const nested = [];
    const pinned = subs?.find((s) => s.path === p);
    // The report never calls a submodule clean that it did not read, before the build and after.
    if (!pinned) y = folderListing(path.join(root, p)) ? 'M' : ' ';
    else if (!pinned.repo) y = pinned.listing === null || folderListing(path.join(root, p)) !== pinned.listing ? 'M' : ' ';
    else {
      const c = confinedGit(bin, pinned.repo);
      if (c.error) y = 'M';
      else {
        try {
          const subGit = (...a) => c.gitAsync(interrupt?.abortSignal, ...a);
          const now = await subGit('rev-parse', '--verify', '-q', 'HEAD^{commit}');
          if (now.aborted) return { aborted: true };
          const st = await subGit('status', '--porcelain=v1', '-z', '--untracked-files=all', '--ignore-submodules=all');
          if (st.aborted) return { aborted: true };
          const inner = pinned.subs ? await submoduleStatus(bin, pinned.subs, subGit, pinned.repo.root, `${prefix}${p}/`, interrupt) : { error: 'not listed' };
          if (inner.aborted) return { aborted: true };
          if (inner.error) y = 'M';
          else nested.push(...inner.lines);
          if (now.status !== 0 || now.stdout.trim() !== staged.get(p) || st.status !== 0 || st.stdout || nested.length) y = 'M';
        } finally { c.done(); }
      }
    }
    if (x !== ' ' || y !== ' ') lines.push(`${`${x}${y}`.trim()} ${prefix}${p}`);
    lines.push(...nested);
  }
  return { lines };
}

/**
 * What a build left in git, from facts alone, so a build whose answer is empty or wrong can still be audited: HEAD
 * before and after, the commits between them (sha and subject), the files those commits changed, and the work tree's
 * uncommitted paths, a submodule that may hold work included (submoduleStatus); plus the current branch name (null
 * when detached) for the build log. The builder can write .git, so this runs confined git (confinedGit): no config,
 * hook or filter it wrote is read. Git cannot say whether the builder ran its checks. Each list stops at
 * BUILD_GIT_LIST_MAX, and `truncated` says one did.
 */
async function buildGitReport(start, interrupt = null) {
  const interrupted = (branch) => ({ git: { error: `git report interrupted by ${interrupt?.signal || 'signal'}` }, branch });
  if (interrupt?.signal) return interrupted(null);
  if (!start || start.error) return { git: { error: start?.error ?? 'the work tree was not read before the build' }, branch: null };
  const c = confinedGit(start.bin, start.repo);
  if (c.error) return { git: { error: c.error }, branch: null };
  try {
    const git = (...a) => c.gitAsync(interrupt?.abortSignal, ...a);
    const br = await git('symbolic-ref', '-q', '--short', 'HEAD');
    if (br.aborted) return interrupted(null);
    const branch = br.status === 0 ? br.stdout.trim() || null : null;
    const fail = (what, r) => ({ git: { error: `git ${what} failed: ${(r.stderr || r.error?.message || '').trim().slice(0, 300) || `exit ${r.status}`}` }, branch });
    let truncated = false;
    const cap = (list) => {
      if (list.length <= BUILD_GIT_LIST_MAX) return list;
      truncated = true;
      return list.slice(0, BUILD_GIT_LIST_MAX);
    };
    const head = await git('rev-parse', '--verify', '-q', 'HEAD^{commit}');
    if (head.aborted) return interrupted(branch);
    const after = head.status === 0 ? head.stdout.trim() : null;
    let commits = [];
    let files = [];
    if (after && after !== start.head) {
      const log = await git('log', '-z', `--max-count=${BUILD_GIT_LIST_MAX + 1}`, '--format=%H %s', ...(start.head ? [`${start.head}..${after}`] : [after]));
      if (log.aborted) return interrupted(branch);
      if (log.error || log.status !== 0) return fail('log', log);
      commits = cap(log.stdout.split('\0').filter(Boolean).map((e) => {
        const at = e.indexOf(' ');
        return { sha: e.slice(0, at), subject: e.slice(at + 1).slice(0, 200) };
      }));
      // An unborn branch before: every file in the new HEAD is the builder's.
      const changed = start.head ? await git('diff', '--name-only', '-z', '--no-renames', start.head, after) : await git('ls-tree', '-r', '-z', '--name-only', after);
      if (changed.aborted) return interrupted(branch);
      if (changed.error || changed.status !== 0) return fail(start.head ? 'diff' : 'ls-tree', changed);
      files = cap(changed.stdout.split('\0').filter(Boolean));
    }
    const st = await git('status', '--porcelain=v1', '-z', '--untracked-files=all', '--ignore-submodules=all');
    if (st.aborted) return interrupted(branch);
    if (st.error || st.status !== 0) return fail('status', st);
    const uncommitted = [];
    const fields = st.stdout.split('\0');
    for (let i = 0; i < fields.length; i++) {
      const e = fields[i];
      if (e.length < 4) continue;
      uncommitted.push(`${e.slice(0, 2).trim()} ${e.slice(3)}`);
      // A rename or copy is followed by its old path.
      if (/[RC]/.test(e.slice(0, 2))) i++;
    }
    // Status leaves submodules out (--ignore-submodules=all), so a change made only inside one is read here.
    if (!start.subs) return { git: { error: 'the submodules could not be listed before the build' }, branch };
    const subs = await submoduleStatus(start.bin, start.subs, git, start.repo.root, '', interrupt);
    if (subs.aborted) return interrupted(branch);
    if (subs.error) return { git: subs, branch };
    uncommitted.push(...subs.lines);
    return {
      git: { headBefore: start.head, headAfter: after, commits, files, dirty: uncommitted.length > 0, uncommitted: cap(uncommitted),
        ...(truncated && { truncated: true }) },
      branch,
    };
  } finally { c.done(); }
}

/** Run the CLI with stdin from /dev/null (or `input` on a pipe); a signal to ask-model goes on to the CLI. */
function run(bin, argv, cwd, env, { nativeBuild = false, input, postflight = null } = {}) {
  return new Promise((done) => {
    const signals = BUILD_SIGNALS;
    let child;
    let finished = false;
    let cancelledBy;
    let escalation;
    const signalGroup = (sig) => { try { if (child.pid) process.kill(-child.pid, sig); } catch {} };
    const forward = (sig) => {
      if (!nativeBuild) { try { child.kill(sig); } catch {} return; }
      cancelledBy ??= sig;
      signalGroup(sig);
      escalation ??= setTimeout(() => signalGroup('SIGKILL'), 2000);
    };
    const finish = (r) => {
      if (finished) return;
      finished = true;
      // Arm postflight handlers before removing run()'s so a signal never hits an unguarded gap.
      if (postflight && !r.error) postflight.arm();
      for (const s of signals) process.off(s, forward);
      clearTimeout(escalation);
      if (cancelledBy) signalGroup('SIGKILL');
      done(cancelledBy ? { ...r, cancelledBy } : r);
    };
    try {
      child = spawn(bin, argv, { cwd, env, stdio: [input !== undefined ? 'pipe' : 'ignore', 'pipe', 'pipe'], ...(nativeBuild && { detached: true }) });
    } catch (e) {
      finish({ error: e });
      return;
    }
    for (const s of signals) process.on(s, forward);
    const out = [];
    const err = [];
    child.stdout.on('data', (d) => out.push(d));
    child.stderr.on('data', (d) => err.push(d));
    child.on('error', (e) => finish({ error: e }));
    child.on('close', (code, signal) => {
      const result = { code, signal, stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8') };
      if (nativeBuild) setImmediate(finish, result);
      else finish(result);
    });
    if (input !== undefined) {
      child.stdin.on('error', () => {});
      child.stdin.end(input);
    }
  });
}

const tail = (s) => String(s || '').trim().slice(-500) || '(no output)';

/**
 * Grok labels the usage of a model it was asked for by id as `<id>-build`, so that row alone proves nothing; grok's
 * own record of the session does. null when <GROK_HOME>/sessions/<URL-encoded real cwd>/<sessionId>/ has a
 * summary.json for that session whose current_model_id is `id`, and an events.jsonl whose every model_id is `id`;
 * else why not.
 */
function grokSessionDir(sessionId, cwd, grokHome) {
  if (typeof sessionId !== 'string' || !/^[A-Za-z0-9_-]+$/.test(sessionId)) return { error: 'grok reported no session id to look it up by' };
  let real;
  try { real = fs.realpathSync(cwd); } catch (e) { return { error: `its folder could not be resolved (${e.code || e.message})` }; }
  const group = encodeURIComponent(real);
  // A longer name grok replaces with a slug and a hash, which this does not look up.
  if (Buffer.byteLength(group) > 255) return { error: 'its session folder name is too long to look up' };
  return { dir: path.join(grokHome, 'sessions', group, sessionId) };
}

function grokBuildProof(id, sessionId, cwd, grokHome) {
  const { dir, error } = grokSessionDir(sessionId, cwd, grokHome);
  if (error) return error;
  let summary;
  try { summary = JSON.parse(fs.readFileSync(path.join(dir, 'summary.json'), 'utf8')); } catch (e) {
    return `${path.join(dir, 'summary.json')} could not be read (${e.code || 'not JSON'})`;
  }
  if (!isObject(summary) || !isObject(summary.info) || summary.info.id !== sessionId) return 'its session summary is for another session';
  if (summary.current_model_id !== id) return `its session summary names ${JSON.stringify(summary.current_model_id ?? null)}`;
  let lines;
  try { lines = fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8').split('\n').filter((l) => l.trim()); } catch (e) {
    return `${path.join(dir, 'events.jsonl')} could not be read (${e.code || e.message})`;
  }
  const named = [];
  const walk = (v) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (isObject(v)) for (const [k, x] of Object.entries(v)) { if (k === 'model_id') named.push(x); walk(x); }
  };
  for (const line of lines) {
    try { walk(JSON.parse(line)); } catch { return 'its session events hold a line that is not JSON'; }
  }
  if (!named.length) return 'its session events name no model';
  const other = named.find((x) => x !== id);
  return other === undefined ? null : `its session events name ${JSON.stringify(other)}`;
}

/**
 * --x-search, after the run: null when grok's record of the session shows a complete X-only run, else why not. The
 * record is the folder grokBuildProof reads, and every file in it that records a call is read; one that is missing or
 * unreadable refuses, as does a record of any other shape or none (grok's daemon route keeps its sessions elsewhere).
 * - tool_definitions.json is [] (no client tool offered).
 * - chat_history.jsonl holds only X_HISTORY_TYPES lines, every backend_tool_call one of X_TOOLS, no assistant line
 *   with tool_calls, and it ends with an assistant line: a blank or cut-short history proves nothing.
 * - updates.jsonl: grok's compaction can leave a call here alone. Every toolCallId of a tool_call or tool_call_update
 *   is an XSearch-variant call whose rawOutput names an X tool, and no name it carries is another tool.
 * - updates.jsonl and events.jsonl name no other tool_name (a tool hook, a started or permission-checked tool).
 * - signals.json's toolsUsed is a list holding nothing but x_search.
 */
const X_TOOLS = ['x_keyword_search', 'x_semantic_search', 'x_user_search', 'x_thread_fetch'];
const X_HISTORY_TYPES = ['system', 'user', 'reasoning', 'assistant', 'backend_tool_call'];
function grokXRecord(sessionId, cwd, grokHome) {
  const { dir, error } = grokSessionDir(sessionId, cwd, grokHome);
  if (error) return error;
  const read = (name) => {
    try { return { text: fs.readFileSync(path.join(dir, name), 'utf8') }; } catch (e) { return { error: `${path.join(dir, name)} could not be read (${e.code || e.message})` }; }
  };
  const readLines = (name) => {
    const got = read(name);
    if (got.error) return got;
    const entries = [];
    for (const line of got.text.split('\n')) {
      if (!line.trim()) continue;
      try { entries.push(JSON.parse(line)); } catch { return { error: `its ${name} holds a line that is not JSON` }; }
    }
    return { entries };
  };
  const call = (name, what) => `its ${name} records a call to ${JSON.stringify(what)}`;

  const defs = read('tool_definitions.json');
  if (defs.error) return defs.error;
  let offered;
  try { offered = JSON.parse(defs.text); } catch { return 'its tool_definitions.json is not JSON'; }
  if (!Array.isArray(offered)) return 'its tool_definitions.json is not a list';
  if (offered.length) {
    const names = offered.map((t) => (isObject(t) ? t.name ?? t.function?.name ?? '?' : '?'));
    return `its tool_definitions.json offered ${offered.length} tool${offered.length === 1 ? '' : 's'} (${names.join(', ')})`;
  }

  const history = readLines('chat_history.jsonl');
  if (history.error) return history.error;
  for (const entry of history.entries) {
    const type = isObject(entry) ? entry.type : undefined;
    if (!X_HISTORY_TYPES.includes(type)) return `its chat_history.jsonl holds a ${JSON.stringify(type ?? null)} line`;
    if (type === 'backend_tool_call') {
      const name = isObject(entry.kind) ? entry.kind.name : undefined;
      if (!X_TOOLS.includes(name)) return `its chat_history.jsonl holds a backend call to ${JSON.stringify(name ?? null)}`;
    }
    if (type === 'assistant' && entry.tool_calls !== undefined && !(Array.isArray(entry.tool_calls) && !entry.tool_calls.length)) {
      const first = Array.isArray(entry.tool_calls) && isObject(entry.tool_calls[0]) ? entry.tool_calls[0].name : undefined;
      return call('chat_history.jsonl', first ?? '(unnamed)');
    }
  }
  if (history.entries.at(-1)?.type !== 'assistant') return 'its chat_history.jsonl does not end with the assistant\'s reply';

  const otherToolName = (name, entries) => {
    let found;
    const walk = (v) => {
      if (found !== undefined) return;
      if (Array.isArray(v)) v.forEach(walk);
      else if (isObject(v)) for (const [k, x] of Object.entries(v)) { if (k === 'tool_name' && !X_TOOLS.includes(x)) found = x ?? '(unnamed)'; walk(x); }
    };
    walk(entries);
    return found === undefined ? null : call(name, found);
  };
  const updates = readLines('updates.jsonl');
  if (updates.error) return updates.error;
  const calls = new Map();
  for (const entry of updates.entries) {
    const u = isObject(entry) && isObject(entry.params) && isObject(entry.params.update) ? entry.params.update : null;
    if (!u || (u.sessionUpdate !== 'tool_call' && u.sessionUpdate !== 'tool_call_update')) continue;
    const c = calls.get(u.toolCallId) ?? { names: [], x: false };
    calls.set(u.toolCallId, c);
    if (u.sessionUpdate === 'tool_call' && !(isObject(u.rawInput) && u.rawInput.variant === 'XSearch')) {
      c.names.push(u._meta?.['x.ai/tool']?.name ?? u.title ?? '(unnamed)');
    }
    for (const n of [u.rawOutput?.name, u._meta?.['x.ai/tool']?.name]) {
      if (n === undefined) continue;
      if (X_TOOLS.includes(n)) c.x = true;
      else c.names.push(n);
    }
  }
  for (const c of calls.values()) {
    if (c.names.length) return call('updates.jsonl', c.names[0]);
    if (!c.x) return call('updates.jsonl', '(unnamed)');
  }
  const hooked = otherToolName('updates.jsonl', updates.entries);
  if (hooked) return hooked;

  const events = readLines('events.jsonl');
  if (events.error) return events.error;
  const started = otherToolName('events.jsonl', events.entries);
  if (started) return started;

  const signals = read('signals.json');
  if (signals.error) return signals.error;
  let used;
  try { used = JSON.parse(signals.text)?.toolsUsed; } catch { return 'its signals.json is not JSON'; }
  if (!Array.isArray(used)) return 'its signals.json has no toolsUsed list';
  const other = used.find((t) => t !== 'x_search');
  return other === undefined ? null : `its signals.json lists ${JSON.stringify(other)} as used`;
}

const agyToolName = (value) => typeof value === 'string' && /^[a-z][a-z0-9_]{0,63}$/i.test(value);

// Only a step's state and its tool error are read: answer text, tool output and subagent prompts can quote these
// phrases without anything having been refused.
function agyRefusal(state, message) {
  if (state !== 'ERROR' && state !== 'DENIED') return null;
  const text = typeof message === 'string' ? message : '';
  // The hook texts come first: a guard's reason is free text and could carry any of the phrases below.
  return /tool call denied by pre-tool hook:/i.test(text) ? 'hook-denied'
    : /JSON hook "[^"]*" failed:|failed to unmarshal result from hook/i.test(text) ? 'hook-failed'
    : /deny rule/i.test(text) ? 'deny-rule'
    : (/ENOENT|no such file|not found/i.test(text) ? /(?<![\w./\\])(?:approval|consent)(?![\w-]*\.\w)/i : /approval|consent/i).test(text) ? 'approval-required'
      : /EACCES|EPERM|permission denied|operation not permitted/i.test(text) ? 'permission-denied'
        : state === 'DENIED' || /user denied|denied permission/i.test(text) ? 'denied'
          : /ENOENT|no such file|not found/i.test(text) ? 'not-found' : null;
}

const AGY_DENIALS = { 'hook-denied': 'blocked by the agent guard', 'hook-failed': 'a pre-tool hook failed', 'deny-rule': 'blocked by deny rule', 'approval-required': 'needed an approval', 'permission-denied': 'permission denied', denied: 'denied' };
const AGY_LIST_LIMIT = 64;
const agyBounded = (list) => list.length > AGY_LIST_LIMIT
  ? [...list.slice(0, AGY_LIST_LIMIT - 1), `(${list.length - AGY_LIST_LIMIT + 1} more not listed)`] : list;
const agyLabel = (value) => typeof value === 'string' && /^[a-z][a-z0-9_ -]{0,63}$/i.test(value);

/**
 * Every refused action a build's stream shows, from the raw steps and every result event rather than the bounded
 * `actions` trace or the last result: a later DONE update or result, the action cap or a tool name the trace can't
 * report never hides a refusal seen earlier. A subagent's own steps are in its transcript, which a build does not
 * read, so its refusals are found only when the stream itself carries them. The returned `byStep` maps each refused
 * indexed step to its kind, for the trace.
 */
function agyBuildDenials(steps, results) {
  const found = new Map(), known = new Map(), refusedSteps = new Map();
  const record = (key) => {
    if (typeof key === 'symbol') return {};
    if (!known.has(key)) known.set(key, {});
    return known.get(key);
  };
  // agy can send a step's ERROR state and its error message in separate updates. A field an update leaves out keeps
  // what an earlier update of the same step said, and a failed state stays known after a later DONE.
  const classify = (r, state, message) => {
    if (state === 'ERROR' || state === 'DENIED') r.failed = state;
    if (typeof message === 'string') r.message = message;
    return agyRefusal(r.failed, r.message);
  };
  const add = (r, kind, label) => { if (!found.has(r)) found.set(r, () => `${label()}: ${AGY_DENIALS[kind]}`); };
  const subagents = (step) => (Array.isArray(step.subagent_info?.subagents) ? step.subagent_info.subagents : []).filter(isObject);
  // agy names a subagent by conversation_id and log_uri, not always both in one update.
  const subagentIds = (s) => [s.conversation_id, s.log_uri].filter((v) => typeof v === 'string').map((v) => JSON.stringify(['subagent', v]));
  // Ids that any update names together are one subagent for the whole stream, grouped before any update is classified,
  // so its updates fold in stream order exactly as they would under one id: where an identity-only link falls changes
  // nothing. The smaller group joins the larger, so linking many ids stays n log n.
  const group = new Map();
  for (const step of steps) {
    for (const s of subagents(step)) {
      const ids = subagentIds(s);
      for (const id of ids) if (!group.has(id)) group.set(id, [id]);
      const [a, b] = ids.map((id) => group.get(id));
      if (!b || a === b) continue;
      const [into, from] = a.length < b.length ? [b, a] : [a, b];
      for (const id of from) { into.push(id); group.set(id, into); }
    }
  }
  for (const step of steps) {
    const indexed = Number.isSafeInteger(step.step_index) && step.step_index >= 0;
    const key = indexed ? JSON.stringify([step.conversation_id ?? null, step.step_index]) : Symbol();
    const r = record(key);
    for (const name of [step.tool_name, step.tool_info?.name]) if (!agyToolName(r.tool) && agyToolName(name)) r.tool = name;
    const refusal = classify(r, step.state, step.tool_info?.error?.message);
    if (AGY_DENIALS[refusal]) {
      add(r, refusal, () => (agyToolName(r.tool) ? r.tool : '(unnamed)'));
      if (indexed && !refusedSteps.has(key)) refusedSteps.set(key, refusal);
    }
    for (const s of subagents(step)) {
      const ids = subagentIds(s);
      const sub = record(ids.length ? group.get(ids[0])[0] : Symbol());
      if (!agyLabel(sub.name) && agyLabel(s.type_name)) sub.name = s.type_name;
      if (Array.isArray(s.denied_actions) && s.denied_actions.length) sub.approvals = true;
      const own = classify(sub, s.state ?? s.status, isObject(s.error) ? s.error.message : s.error);
      const nested = AGY_DENIALS[own] ? own : sub.approvals ? 'approval-required' : null;
      if (nested) add(sub, nested, () => `subagent${sub.name === undefined ? '' : ` (${sub.name})`}`);
    }
  }
  for (const result of results) {
    const approvals = Array.isArray(result?.denied_actions) ? result.denied_actions : isObject(result?.denied_actions) ? [result.denied_actions] : [];
    for (const d of approvals) {
      const action = agyLabel(d?.action) ? d.action : '(unnamed)';
      found.set(Symbol(), () => `${action}: needed an approval print mode cannot give`);
    }
  }
  const all = [...found.values()].map((entry) => entry());
  return { count: all.length, listed: agyBounded(all), byStep: refusedSteps };
}

function agyBuildActions(steps, complete, refused = new Map()) {
  const actions = new Map();
  let actionsTruncated = false;
  const pathKeys = ['AbsolutePath', 'TargetFile', 'FilePath', 'TargetPath', 'DirectoryPath', 'Path'];
  const urlKeys = ['Url', 'URL', 'TargetUrl'];
  const usable = (value) => typeof value === 'string' && value.length > 0 && value.length <= 1024 && !/[\x00-\x1f\x7f]/.test(value);
  for (const step of steps) {
    const indexed = Number.isSafeInteger(step.step_index) && step.step_index >= 0;
    const key = indexed ? JSON.stringify([step.conversation_id ?? null, step.step_index]) : Symbol();
    const previous = actions.get(key);
    const info = step.tool_info;
    const tool = step.tool_name ?? info?.name ?? previous?.tool;
    const state = step.state ?? previous?.state;
    if (step.subagent_info || step.step_type === 'subagent') complete = false;
    if (!step.tool_name && !info && ['user_input', 'agent_response', 'system_message'].includes(step.step_type)) {
      if (previous) complete = false;
      continue;
    }
    if (!indexed || !agyToolName(tool) || !['ACTIVE', 'DONE', 'ERROR', 'CANCELLED', 'DENIED'].includes(state)) complete = false;
    if (!agyToolName(tool) || !['ACTIVE', 'DONE', 'ERROR', 'CANCELLED', 'DENIED'].includes(state)) continue;
    if (!previous && actions.size >= 64) {
      actionsTruncated = true;
      continue;
    }
    if ((step.tool_name && info?.name && step.tool_name !== info.name) ||
        (previous && (previous.tool !== tool || (previous.state !== 'ACTIVE' && previous.state !== state)))) complete = false;
    const action = { ...previous, tool, state };
    const params = info?.parameters;
    if (params !== undefined && !isObject(params)) complete = false;
    if (isObject(params)) {
      const files = pathKeys.filter((name) => Object.hasOwn(params, name)).map((name) => params[name]);
      const urls = urlKeys.filter((name) => Object.hasOwn(params, name)).map((name) => params[name]);
      const targets = new Set();
      for (const file of files) {
        if (usable(file) && (path.isAbsolute(file) || /^[a-z0-9_.-][a-z0-9_./-]*$/i.test(file))) targets.add(file);
        else complete = false;
      }
      for (const url of urls) {
        const parsed = usable(url) && URL.canParse(url) ? new URL(url) : null;
        if (parsed && ['http:', 'https:'].includes(parsed.protocol)) targets.add(`${parsed.origin}${parsed.pathname}`);
        else complete = false;
      }
      if (targets.size > 1 || (action.target && targets.size && !targets.has(action.target))) complete = false;
      if (targets.size === 1) [action.target] = targets;
    }
    // A refusal stays on its action through later updates, as it does in agyBuildDenials; other errors do not.
    if (!AGY_DENIALS[previous?.refusal]) {
      if (state === 'ERROR' || state === 'DENIED') action.refusal = agyRefusal(state, info?.error?.message) ?? previous?.refusal ?? 'tool-error';
      else delete action.refusal;
    }
    actions.set(key, action);
  }
  // agyBuildDenials pairs a failed state and an error message sent in separate updates, which this loop does not.
  for (const [key, kind] of refused) if (actions.has(key)) actions.get(key).refusal = kind;
  const reported = [...actions.values()];
  return { actions: reported, actionsTruncated, actionsComplete: complete && !actionsTruncated &&
    reported.every(({ state }) => state !== 'ACTIVE') };
}

/**
 * The status code on agy's last `AGY_ERROR: {...}` stderr line, its print mode's error report, as "STATUS" or
 * "STATUS (code N)", or null. agy puts the code in `status` and `error_code`
 * ({"short_error":"RESOURCE_EXHAUSTED (code 429): Individual quota reached…","status":"RESOURCE_EXHAUSTED","error_code":429}),
 * or only in short_error when that is the bare code ({"short_error":"DEADLINE_EXCEEDED"}). A build's message carries
 * nothing else: a bare code holds no text from the model, the files or agy's sign-in, while free text might.
 */
function agyErrorCode(stderr) {
  const line = String(stderr || '').split('\n').map((l) => l.replace(/\r$/, '')).findLast((l) => /^AGY_ERROR: \{.*\}$/.test(l));
  if (!line) return null;
  let report;
  try { report = JSON.parse(line.slice('AGY_ERROR: '.length)); } catch { return null; }
  if (!isObject(report)) return null;
  const bare = (value) => typeof value === 'string' && /^[A-Z][A-Z0-9_]{0,63}$/.test(value);
  const status = bare(report.status) ? report.status : bare(report.short_error) ? report.short_error : null;
  if (!status) return null;
  return Number.isSafeInteger(report.error_code) && report.error_code >= 0 && report.error_code <= 99_999
    ? `${status} (code ${report.error_code})` : status;
}

/**
 * agy's answer from its stream-json events: the last response turn's text (else the result event's response). agy reports no model that answered, only
 * init.model, the echo of what it was asked for, so that is kept as requested and unverified (a different echo still
 * refuses, exit 2, or 4 for a build that also had an action refused). A denied tool call does not fail agy's turn
 * (status SUCCESS, exit 0); it shows as a tool step that ended ERROR on a deny rule, and with no answer beside it the
 * call failed. A build fails on any refused action, answer or not (agyBuildDenials).
 */
function readAgy(id, r, family, build, timeoutMin = AGY_TIMEOUT_MIN, geminiDir = undefined) {
  const events = [];
  let streamParsed = true;
  for (const line of String(r.stdout || '').split('\n')) {
    if (!line.trim()) continue;
    try { events.push(JSON.parse(line)); } catch { streamParsed = false; }
  }
  const init = events.find((e) => e?.event === 'init')?.init;
  const results = events.filter((e) => e?.event === 'result').map((e) => e.result);
  const result = results.at(-1);
  const steps = events.map((e) => e?.step_update).filter(isObject);
  const buildDenials = build ? agyBuildDenials(steps, results) : null;
  const refused = buildDenials?.count ? `agy refused ${buildDenials.count} of the builder's action(s), so the build is not complete` : null;
  const denied = build ? buildDenials.listed : steps.filter((u) => u.state === 'ERROR' && /deny rule/i.test(String(u.tool_info?.error?.message ?? '')))
    .map((u) => `${u.tool_name}: ${String(u.tool_info.error.message).slice(0, 300)}`);
  // Actions that needed an approval print mode cannot give (a read outside the workspace, say): agy lists them in
  // denied_actions, and the turn still ends SUCCESS.
  if (!build && Array.isArray(result?.denied_actions)) {
    for (const d of result.denied_actions) denied.push(`${d?.action ?? '(unnamed)'}: needed an approval print mode cannot give`);
  }
  const sub = agySubagentDenials(steps, geminiDir, family, { includeTranscripts: !build });
  denied.push(...sub.denied);
  const notes = build ? agyBounded(sub.notes) : sub.notes;
  // Builder diagnostics leave the private launch directory only as structured denial evidence.
  const trace = build ? agyBuildActions(steps, streamParsed && isObject(init) && isObject(result) &&
    events[0]?.event === 'init' && events.at(-1)?.event === 'result' && events.slice(1, -1).every((event) =>
      event?.event === 'step_update' && isObject(event.step_update)), buildDenials.byStep) : {};
  const evidence = build ? { denied, notes, ...trace } : {};
  const timedOut = results.some((x) => x?.finished_reason === 'print_timeout') || AGY_PRINT_TIMED_OUT.test(String(r.stderr || ''));
  if (timedOut && (r.code !== 0 || !isObject(result) || result.status !== 'SUCCESS')) {
    return { exit: 4, error: `agy${build ? ' builder' : ''} stopped at its ${timeoutMin}-minute limit (--timeout-min to raise it)`, timedOut: true, ...evidence };
  }
  const cause = build ? agyErrorCode(r.stderr) : null;
  if (r.code !== 0 || !isObject(result)) {
    const why = build ? `agy builder failed (exit ${r.code})${cause ? `: AGY_ERROR ${cause}` : ''}`
      : `agy failed (exit ${r.code}${result?.status ? `, status ${result.status}` : ''}): ${tail(r.stderr || r.stdout)}`;
    return { exit: 4, error: why, ...evidence };
  }
  if (result.status !== 'SUCCESS') {
    const why = build ? `agy builder did not report a successful result${cause ? `: AGY_ERROR ${cause}` : ''}`
      : `agy reported status ${JSON.stringify(result.status ?? null)}: ${tail(result.response ?? r.stderr)}`;
    return { exit: 4, error: why, ...evidence };
  }
  if (typeof init?.model === 'string' && init.model !== id) {
    const reported = build && !/^[a-z0-9][a-z0-9_.-]{0,127}$/i.test(init.model) ? '(invalid model id)' : init.model;
    const mismatch = `asked for ${id}, but agy reports it was asked for ${reported} — not its answer`;
    // Exit 4 is what tells the caller the builder was refused, so it outranks the mismatch's 2.
    return refused ? { exit: 4, error: `${refused}; ${mismatch}`, ...evidence } : { exit: 2, error: mismatch, ...evidence };
  }
  const served = { requested: typeof init?.model === 'string' ? init.model : null, verified: false };
  // result.response joins every response turn's text (a schema answer agy's finish tool refused, then the retry):
  // the answer is the last turn that has text.
  const turns = new Map();
  for (const u of steps) if (u.step_type === 'agent_response' && typeof u.text_delta === 'string') turns.set(u.step_index, (turns.get(u.step_index) ?? '') + u.text_delta);
  const text = [...turns.entries()].sort((x, y) => y[0] - x[0]).map(([, t]) => t).find((t) => t.trim()) ?? result.response;
  if (typeof text !== 'string' || !text.trim()) {
    return { exit: 4, error: `agy returned an empty answer${denied.length ? ` after ${build ? buildDenials.count : denied.length} denied tool call(s): ${denied.join('; ')}` : ''}`, served, denied, notes, ...trace,
      ...(build && !refused && { answerMissing: true }) };
  }
  // A refused action means the build did not do what it was asked, whatever its answer says.
  if (refused) return { exit: 4, error: refused, served, ...evidence };
  return { answer: text, served, denied, notes, ...trace };
}

/**
 * Deny-rule refusals inside the subagents a turn invoked. A subagent's own steps are not in the parent's stream: agy
 * names each subagent's transcript (subagent_info.subagents[].log_uri), a JSONL file under antigravity-cli/brain in
 * the call's gemini dir (`geminiDir`: a read-only call's own, else ~/.gemini), where a refused step is
 * `status: "ERROR"` with the deny-rule message. A transcript outside that folder is not read, and one that can't be
 * read is named in `notes`: its refusals are unknown.
 */
function agySubagentDenials(steps, geminiDir = path.join(os.homedir(), '.gemini'), who = 'the model', { includeTranscripts = true } = {}) {
  const denied = [], notes = [], seen = new Set();
  let brain = null;
  if (includeTranscripts) {
    try { brain = fs.realpathSync(path.join(geminiDir, 'antigravity-cli', 'brain')) + path.sep; } catch { /* no brain folder: every transcript is outside it */ }
  }
  for (const u of steps) {
    for (const s of Array.isArray(u?.subagent_info?.subagents) ? u.subagent_info.subagents : []) {
      if (typeof s?.log_uri !== 'string' || seen.has(s.log_uri)) continue;
      seen.add(s.log_uri);
      const name = String(s.type_name ?? s.conversation_id ?? 'a subagent');
      if (!includeTranscripts) {
        const label = /^[a-z][a-z0-9_ -]{0,63}$/i.test(name) ? ` (${name})` : '';
        notes.push(`${who} tried to start a subagent${label}; its denied calls are unknown`);
        continue;
      }
      let file;
      try { file = fs.realpathSync(fileURLToPath(s.log_uri)); } catch (e) {
        // Inside the wall a subagent gets no instructions (agy passes them through brain/, which stays walled off), so it
        // does nothing and leaves no transcript: a note, not a refusal and not a failure.
        notes.push(e.code === 'ENOENT' ? `${who} tried to start a subagent (${name}); subagents can't run inside the sandbox wall`
          : `subagent ${name}'s transcript could not be read (${e.code || e.message}); its denied calls are unknown`);
        continue;
      }
      if (!brain || !file.startsWith(brain) || path.basename(file) !== 'transcript.jsonl') { notes.push(`subagent ${name}'s transcript is not in agy's brain folder, so it was not read; its denied calls are unknown`); continue; }
      let text;
      try {
        if (fs.statSync(file).size > 32 * 1024 * 1024) throw new Error('over 32 MB');
        text = fs.readFileSync(file, 'utf8');
      } catch (e) { notes.push(`subagent ${name}'s transcript could not be read (${e.code || e.message}); its denied calls are unknown`); continue; }
      for (const line of text.split('\n')) {
        let step;
        try { step = JSON.parse(line); } catch { continue; }
        if (step?.status === 'ERROR' && /deny rule/i.test(String(step.error ?? ''))) denied.push(`(subagent ${name}) ${String(step.error).slice(0, 300)}`);
      }
    }
  }
  return { denied, notes };
}

/**
 * The answer from one CLI's output, or an exit code and why. With a schema, the structured answer: claude's
 * structured_output (else its result), grok's structuredOutput (else its text), codex's stdout, as JSON text.
 */
function readAnswer(vendor, id, r, schema = null, { cwd, grokHome, family, xSearch = false, agyBuild = false, agyTimeoutMin = AGY_TIMEOUT_MIN, agyGeminiDir } = {}) {
  if (!VENDORS.includes(vendor)) return { exit: 4, error: unwired(vendor) };
  if (r.error) return { exit: r.error.code === 'ENOENT' ? 3 : 4, error: `${vendor} could not start: ${r.error.message}` };
  if (r.signal) return { exit: 4, error: `${vendor} was stopped by ${r.signal}` };
  let answer;
  let extra = {};
  if (vendor === 'agy') {
    const got = readAgy(id, r, family, agyBuild, agyTimeoutMin, agyGeminiDir);
    if (got.answer === undefined) return got;
    ({ answer, ...extra } = got);
  } else if (vendor === 'codex') {
    // Codex reports no model, so its answer cannot be checked; the review runtime has no check either.
    if (r.code !== 0) return { exit: 4, error: `codex exited ${r.code}: ${tail(r.stderr || r.stdout)}` };
    answer = r.stdout;
  } else {
    let env;
    try { env = JSON.parse(r.stdout); } catch {
      return { exit: 4, error: `${vendor} exited ${r.code} without a JSON reply: ${tail(r.stdout || r.stderr)}` };
    }
    if (vendor === 'claude') {
      // With the user's verbose setting on, the JSON is every event in a list; the reply is its last result.
      if (Array.isArray(env)) env = env.findLast((e) => e?.type === 'result') ?? null;
      if (env === null) return { exit: 4, error: `claude printed no result event: ${tail(r.stdout)}` };
      if (env?.is_error !== false) {
        const errors = Array.isArray(env?.errors) && env.errors.length ? env.errors.map((e) => (typeof e === 'string' ? e : JSON.stringify(e))).join('; ') : null;
        return { exit: 4, error: `claude returned an error: ${tail(env?.result ?? errors ?? r.stderr)}` };
      }
      if (r.code !== 0) return { exit: 4, error: `claude exited ${r.code}: ${tail(r.stderr)}` };
      const used = Object.keys(env.modelUsage || {});
      if (!used.includes(id)) return { exit: 2, error: `asked for ${id}, but ${used.length ? used.join(', ') : 'no model'} answered — not its answer` };
      answer = schema && isObject(env.structured_output) ? JSON.stringify(env.structured_output) : env.result;
    } else if (vendor === 'grok') {
      if (env?.type === 'error' || r.code !== 0) return { exit: 4, error: `grok failed (exit ${r.code}): ${tail(env?.message ?? r.stderr)}` };
      // The resolved id itself, as for claude: neither the registry nor the review runtime names a grok alias.
      // Only one usage row: the id, or `<id>-build` when grok's session record names the id. Any other row beside
      // it is a model whose part in the answer can't be told apart, so a mix refuses.
      const used = Object.keys(env.modelUsage || {});
      if (used.length !== 1 || used[0] !== id) {
        const why = used.length > 1 ? 'more than one model in its usage'
          : used[0] === `${id}-build` ? grokBuildProof(id, env.sessionId, cwd, grokHome) : '';
        if (why !== null) {
          const confirm = used.length > 1 ? ` (${why})` : why ? ` and grok's session record does not confirm ${id} (${why})` : '';
          return { exit: 2, error: `asked for ${id}, but ${used.length ? used.join(', ') : 'no model'} answered${confirm} — not its answer` };
        }
      }
      if (xSearch) {
        const why = grokXRecord(env.sessionId, cwd, grokHome);
        if (why !== null) return { exit: 4, error: `--x-search is checked after the run against grok's session record, and ${why}, so its answer was not used` };
      }
      const structured = env.structuredOutput;
      answer = schema && structured != null ? (typeof structured === 'string' ? structured : JSON.stringify(structured)) : env.text;
    } else return { exit: 4, error: unwired(vendor) };
  }
  if (typeof answer !== 'string' || !answer.trim()) return { exit: 4, error: `${vendor} returned an empty answer`, ...extra };
  if (!schema) return { answer: answer.trimEnd(), ...extra };
  let value;
  try { value = JSON.parse(answer); } catch (e) { return { exit: 6, error: `the answer is not JSON (${e.message}): ${tail(answer)}`, ...extra }; }
  const huge = nonFinite(value);
  if (huge) return { exit: 6, error: `the answer is not usable JSON: ${huge} is not a finite number`, ...extra };
  const wrong = schemaError(value, schema.doc);
  if (wrong) return { exit: 6, error: `the answer does not match --schema ${schema.file}: ${wrong}`, ...extra };
  return { answer: JSON.stringify(value, null, 2), ...extra };
}

/**
 * What a codex build's JSONL stream shows: the thread to resume, whether its turn completed or failed, and each
 * declined command. A line that is not a JSON object is skipped. A declined command is named by its item type only,
 * since its command text can carry anything the builder typed.
 */
function codexBuildStream(stdout) {
  let threadId = null;
  let completed = false;
  let failed = null;
  const declined = [];
  for (const line of String(stdout || '').split('\n')) {
    let e;
    try { e = JSON.parse(line); } catch { continue; }
    if (!isObject(e)) continue;
    if (e.type === 'thread.started' && threadId === null && typeof e.thread_id === 'string' && THREAD_ID_RE.test(e.thread_id)) threadId = e.thread_id;
    else if (e.type === 'turn.completed') completed = true;
    else if (e.type === 'turn.failed') failed = String(e.error?.message ?? '(no message)').replace(/\s+/g, ' ').trim().slice(0, 500) || '(no message)';
    else if (e.type === 'item.completed' && isObject(e.item) && e.item.status === 'declined') declined.push(`${String(e.item.type).slice(0, 64)}: declined`);
  }
  return { threadId, completed, failed, declined };
}

async function main(argv) {
  const o = parse(argv);
  if (o.help) { process.stdout.write(`${USAGE}\n`); return 0; }
  if (String(process.env[BUILDER_ENV] ?? '').trim()) { process.stderr.write(`ask-model: ${BUILDER_REFUSAL}\n`); return 4; }
  const usage = (why) => { process.stderr.write(`ask-model: ${why}\n${USAGE}\n`); return 64; };
  if (o.error) return usage(o.error);

  let promptBuf;
  try { promptBuf = fs.readFileSync(o.promptFile); } catch (e) { return usage(`cannot read --prompt-file: ${e.code || e.message}`); }
  const briefHash = crypto.createHash('sha256').update(promptBuf).digest('hex');
  let prompt = promptBuf.toString('utf8');
  if (!prompt.trim()) return usage(`--prompt-file ${o.promptFile} is empty`);
  if (prompt.includes('\0')) return usage(`--prompt-file ${o.promptFile} holds a NUL byte`);
  // A leading '-' would be read as a flag by every one of these CLIs; a newline before it is not.
  if (prompt.startsWith('-')) prompt = `\n${prompt}`;
  const cwd = path.resolve(o.cwd ?? process.cwd());
  try { if (!fs.statSync(cwd).isDirectory()) return usage(`--cwd ${cwd} is not a directory`); } catch { return usage(`--cwd ${cwd} does not exist`); }
  if (o.build) {
    try {
      if (fs.realpathSync.native(o.cwd) !== cwd) return usage('--build requires a canonical Git worktree root in --cwd');
    } catch { return usage('--build requires a canonical Git worktree root in --cwd'); }
  }
  const schema = o.schemaFile === undefined ? null : loadSchema(o.schemaFile);
  if (schema?.error) return usage(schema.error);

  const m = resolve(o);
  if (m.error) return usage(m.error);
  const vendor = vendorOf(m.id);
  if (!vendor) return usage(`${m.family} resolves to "${m.id}", whose prefix names no known CLI (${Object.keys(VENDOR_PREFIXES).join(', ')})`);
  if (o.recordBuild) {
    process.stderr.write(`ask-model: ${m.family} (${m.id}, effort ${m.effort || 'none'}, record-build)\n`);
    const gitStart = buildGitStart(cwd, o.headBefore);
    if (gitStart.error) { process.stderr.write(`ask-model: ${gitStart.error}\n`); return 4; }
    const { git, branch } = await buildGitReport(gitStart);
    if (git.error) { process.stderr.write(`ask-model: ${git.error}\n`); return 4; }
    let repoRoot = gitStart.repo.root;
    try { repoRoot = fs.realpathSync.native(repoRoot); } catch {}
    const record = buildLogRecord({
      goal: o.goal, stage: o.stage, durationMs: o.durationMs,
      family: m.family,
      model: m.id,
      effort: m.effort || null,
      route: 'native-subagent',
      cwd: repoRoot,
      branch,
      briefHash,
      exitCode: null,
      completed: o.outcome === undefined ? null : o.outcome === 'completed',
      outcome: o.outcome ?? null,
      git,
    });
    const written = appendBuildLog(record, { warn: false });
    if (!written.ok) { process.stderr.write(`ask-model: could not append to build log ${written.file}: ${written.error}\n`); return 4; }
    if (o.json) process.stdout.write(`${JSON.stringify(record, null, 2)}\n`);
    return 0;
  }
  if (o.build && vendor !== 'agy' && vendor !== 'codex') return usage(`--build runs the agy or codex builder; ${m.family} resolves to "${m.id}" (${vendor})`);
  if (o.allowCommands && vendor !== 'agy') {
    return usage(`--allow-command is only for an agy build; ${m.family} resolves to "${m.id}" (${vendor}), whose workspace-write sandbox governs commands`);
  }
  if (o.timeoutMin !== undefined && vendor !== 'agy') return usage(`--timeout-min sets agy's print timeout; ${m.family} resolves to "${m.id}" (${vendor})`);
  let timeoutMin = o.timeoutMin ?? AGY_TIMEOUT_MIN;
  if (vendor === 'agy' && o.timeoutMin === undefined && (process.env[AGY_TIMEOUT_ENV] ?? '') !== '') {
    timeoutMin = agyTimeoutMin(process.env[AGY_TIMEOUT_ENV]);
    if (timeoutMin === null) return usage(`${AGY_TIMEOUT_ENV} takes a whole number of minutes, 1 to ${AGY_TIMEOUT_MIN_MAX}, not ${JSON.stringify(process.env[AGY_TIMEOUT_ENV])}`);
  }
  if (o.resume !== undefined && vendor !== 'codex') return usage(`--resume continues a codex builder's thread; ${m.family} resolves to "${m.id}" (${vendor})`);
  if (o.xSearch && vendor !== 'grok') return usage(`--x-search uses grok's own X tools, so it needs a family grok runs; ${m.family} resolves to "${m.id}" (${vendor})`);
  // --min-tools is --no-tools for a CLI that can run with none.
  const mode = o.build ? 'build' : o.xSearch ? 'x-search' : o.investigate ? 'investigate' : o.noTools || (o.minTools && vendor === 'claude') ? 'no-tools' : o.minTools ? 'min-tools' : 'read-only';
  process.stderr.write(`ask-model: ${m.family} (${m.id}, effort ${m.effort || 'none'}, ${mode})\n`);

  const result = { family: m.family, id: m.id, effort: m.effort || null, mode, ...(o.minTools && MIN_TOOLS[vendor]), ...(mode === 'x-search' && X_SEARCH_TOOLS),
    ...(mode === 'investigate' && { shellSandbox: SHELL_SANDBOX[vendor] }), answer: null, changed: null, error: null };
  let grokCall = null;
  let agyTmp = null;
  let codexTmp = null;
  let buildMeta = null;
  let buildDurationMs;
  const postflight = o.build ? createPostflightGuard() : null;
  const finish = async (exit) => {
    grokCall?.done();
    if (agyTmp) { fs.rmSync(agyTmp, { recursive: true, force: true }); agyTmp = null; }
    if (codexTmp) { fs.rmSync(codexTmp, { recursive: true, force: true }); codexTmp = null; }
    let finalExit = exit;
    if (o.build && result.build) {
      let repoRoot = buildMeta?.repoRoot ?? cwd;
      try { repoRoot = fs.realpathSync.native(repoRoot); } catch {}
      const file = buildLogPath();
      let dirError = null;
      try {
        await fs.promises.mkdir(path.dirname(file), { recursive: true });
      } catch (e) {
        dirError = e.code || e.message;
      }
      // Give any signal queued during synchronous postflight work or mkdir a poll turn before building the log line.
      if (postflight?.armed && !postflight.signal) await new Promise((r) => setTimeout(r, 0));
      if (postflight?.signal) {
        finalExit = signalExitCode(postflight.signal);
        result.answer = null;
        result.build = { ...result.build, completed: false };
        delete result.build.answerMissing;
        const note = `${vendor} builder postflight interrupted by ${postflight.signal}. Inspect the worktree before retrying because edits may remain.`;
        if (!result.error) result.error = note;
        else if (!result.error.includes('postflight interrupted by')) result.error = `${result.error} ${note}`;
      }
      const record = buildLogRecord({
        goal: o.goal, stage: o.stage, durationMs: buildDurationMs,
        family: m.family,
        model: m.id,
        effort: m.effort || null,
        route: vendor,
        cwd: repoRoot,
        branch: buildMeta?.branch ?? null,
        briefHash,
        threadId: result.threadId ?? null,
        exitCode: finalExit,
        completed: result.build.completed,
        answerMissing: Boolean(result.build.answerMissing),
        git: result.build.git,
      });
      if (dirError) process.stderr.write(`ask-model: warning: could not append to build log ${file}: ${dirError}\n`);
      else appendBuildLog(record, { file, createDir: false });
    }
    if (result.error) process.stderr.write(`ask-model: ${result.error}\n`);
    if (o.json) process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    else if (result.answer !== null) process.stdout.write(`${result.answer}\n`);
    postflight?.disarm();
    return finalExit;
  };

  if (vendor === 'agy' && o.role === 'security') {
    result.error = 'agy keeps web search on (no permission turns it off), and a security prompt may carry content that tries to steer its '
      + 'model, so it never answers for the security role — agy was not run. Choose another family for the role, or name one with --family';
    return finish(4);
  }
  if (vendor === 'agy' && mode !== 'read-only' && mode !== 'build') {
    result.error = mode === 'investigate'
      ? `${sandboxProblem('agy')}, so --investigate is not available for agy — agy was not run`
      : `agy has no switch that removes its tools, so --${o.noTools ? 'no-tools' : 'min-tools'} is not available for it — agy was not run`;
    return finish(4);
  }
  if (mode === 'no-tools' && !Object.hasOwn(TOOLS[vendor] || {}, 'no-tools')) {
    result.error = `${vendor} cannot run with no tools (it has no switch that removes every tool) — not asked`;
    return finish(4);
  }
  const unsandboxed = mode === 'investigate' ? sandboxProblem(vendor) : null;
  if (unsandboxed) { result.error = `${unsandboxed}, so --investigate would give the model a shell its sandbox does not confine — ${vendor} was not run`; return finish(4); }
  const bin = which(vendor);
  if (!bin) { result.error = `the ${vendor} CLI is not on PATH`; return finish(3); }
  if (o.build) {
    const rootProblem = agyBuildRootProblem(cwd);
    if (rootProblem) { result.error = `${rootProblem}, so ${vendor} was not run`; return finish(4); }
  }

  let mcpOff = [];
  if (vendor === 'codex') {
    const off = codexMcpOff(bin, cwd);
    if (off.error) { result.error = `${off.error} — codex was not run`; return finish(4); }
    mcpOff = off.args;
  }
  let logFile = null;
  let wall = null;
  let geminiDir = null;
  let resultFile = null;
  if (o.build && vendor === 'agy') {
    const unguarded = await agyGuardProblem();
    if (unguarded) { result.error = unguarded; return finish(4); }
    let left = agyTokenLeft();
    if (left) { result.error = `${left.file} ${left.why}, so agy was not run: ${AGY_TOKEN_FIX}`; return finish(4); }
    const version = agyVersion(bin);
    left = agyTokenLeft();
    if (left) { result.error = `${left.file} ${left.why}, so the build was not started: ${AGY_TOKEN_FIX}`; return finish(4); }
    if (version !== AGY_BUILD_VERSION) {
      result.error = `the native agy builder requires the tested CLI version ${AGY_BUILD_VERSION}, so the build was not started`;
      return finish(4);
    }
    try { agyTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'acs-agy-build-')); }
    catch { result.error = 'a private log directory could not be created, so agy was not run'; return finish(4); }
    logFile = path.join(agyTmp, 'agy.log');
    // Each rule names one string, and a variant of it may not match, so the model is told the strings verbatim. Other
    // commands are not said to be refused: normal Antigravity permissions still decide those.
    const granted = o.allowCommands?.length
      ? 'This build has a session rule for each command below. When you run one, run it exactly as written, with nothing '
        + 'added, removed or changed. A different command may be refused, and any refused action fails the build.\n'
        + o.allowCommands.map((c) => `- \`${c}\``).join('\n') + '\n\n'
      : '';
    prompt = BUILD_PREAMBLE + granted + prompt;
  } else if (o.build) {
    try { codexTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'acs-codex-build-')); }
    catch { result.error = 'a private folder for the result could not be created, so codex was not run'; return finish(4); }
    resultFile = path.join(codexTmp, 'last-message.md');
  } else if (vendor === 'agy') {
    // The workspace first: it needs no agy process, and an unprobed agy could load what it would refuse.
    const workspace = agyWorkspaceFiles(cwd);
    if (workspace.length) {
      result.error = `${workspace.join(', ')}: agy runs a workspace's hooks, MCP servers, plugins and agents on every call, and no flag `
        + 'turns them off, so agy was not run. Ask another family, or run from a folder without them.';
      return finish(4);
    }
    const left = agyTokenLeft();
    if (left) { result.error = `${left.file} ${left.why}, so agy was not run: ${AGY_TOKEN_FIX}`; return finish(4); }
    const version = agyVersion(bin);
    if (!AGY_READONLY_VERSIONS.includes(version)) {
      result.error = `agy reports version ${JSON.stringify(version)}, but its containment was probed on ${AGY_READONLY_VERSIONS.join(' and ')}: re-run the probe `
        + '(builds/gemini-family/probe in Agent Config Studio) and update AGY_READONLY_VERSIONS before using it, so agy was not run';
      return finish(4);
    }
    const unwalled = agyWallProblem();
    if (unwalled) { result.error = `${unwalled}, so agy was not run`; return finish(4); }
    const read = agyReadRoot(cwd);
    if (read.error) { result.error = `${read.error}, so agy was not run`; return finish(4); }
    // Kept after the call: agy's own log of it, where a model fallback agy does not report would show.
    const dir = path.join(os.homedir(), '.agent-config-studio', 'logs', 'agy');
    try { fs.mkdirSync(dir, { recursive: true }); } catch (e) { result.error = `${dir} could not be created (${e.code || e.message}), so agy was not run`; return finish(4); }
    logFile = path.join(dir, `${new Date().toISOString().replace(/[:.]/g, '-')}-${process.pid}-${crypto.randomBytes(3).toString('hex')}.log`);
    result.logFile = logFile;
    // agy's TMPDIR for the call: the temp folders it would otherwise share are walled off.
    try { agyTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'acs-agy-call-')); } catch (e) { result.error = `a temp folder for agy could not be made (${e.code || e.message}), so agy was not run`; return finish(4); }
    const walled = agyWallParams({ root: read.root, callTmp: agyTmp, logFile, bin });
    if (walled.error) { result.error = `${walled.error}, so agy was not run`; return finish(4); }
    const broken = agyWallCanary(walled.params);
    if (broken) { result.error = `${broken}, so agy was not run`; return finish(4); }
    wall = walled.params;
    geminiDir = path.join(wall.CALL_TMP, AGY_GEMINI_DIR);
    try { fs.mkdirSync(geminiDir); } catch (e) { result.error = `agy's gemini dir for the call could not be made (${e.code || e.message}), so agy was not run`; return finish(4); }
  }
  if (vendor === 'grok') grokCall = grokCallEnv();
  const env = grokCall ? grokCall.env : wall ? { ...process.env, ...AGY_ENV, TMPDIR: wall.CALL_TMP }
    : o.build && vendor === 'agy' ? { ...process.env, ...AGY_ENV, [BUILDER_ENV]: '1' }
      : o.build ? { ...process.env, [BUILDER_ENV]: '1' } : process.env;
  if (vendor === 'grok') {
    const leader = grokLeader(grokCall.grokHome);
    if (leader) {
      result.error = `${leader.unclear ? `grok's leader mode could not be ruled out (${leader.file}: ${leader.unclear})`
        : leader.patch ? `grok's leader mode could not be ruled out (use_leader in an [[${leader.patch}]] entry of ${leader.file})`
          : `grok's leader mode is on (use_leader in ${leader.file})`}: ` +
        'a leader session runs with its own HOME, where MCP servers this check cannot see may start, so grok was not run.';
      return finish(4);
    }
    const allow = grokMcpAllow();
    if (allow.error) { result.error = `${allow.error}, so grok was not run`; return finish(4); }
    const hooks = grokHookFolders(cwd);
    if (hooks.length) {
      result.error = `${hooks.join(', ')} holds Grok hooks, which grok runs on every call in a trusted folder and no flag turns off, so grok was not run. ` +
        'Ask another family, or run from a folder without them.';
      return finish(4);
    }
    const mcp = grokMcpLeft(bin, cwd, env, { allow: allow.names, grokHome: grokCall.grokHome });
    if (mcp.error) { result.error = `${mcp.error} — no MCP server could be ruled out, so grok was not run`; return finish(4); }
    if (mcp.left.length) {
      result.error = `grok would start MCP servers no flag keeps out of a run (${mcp.left.join(', ')}), so grok was not run. ` +
        'Turn them off with `grok mcp disable <name>` (a plugin\'s: `grok plugin disable <name>`), or list a server grok\'s own ' +
        'config.toml defines in grokMcpAllow (the review gate\'s home config) to let it start; its tools stay denied.';
      return finish(4);
    }
    if (mcp.projectHooks.length) {
      result.error = `grok would run this project's hooks (${mcp.projectHooks.join(', ')}), so grok was not run.`;
      return finish(4);
    }
    if (mode === 'x-search' && mcp.version !== GROK_X_VERSION) {
      result.error = `grok inspect reports grok ${mcp.version ?? '(no version)'}, but --x-search's tool list was checked against grok ${GROK_X_VERSION}: `
        + 're-check the X-search tool list (GROK_X_DENY in ask-model) for this grok before using it, so grok was not run.';
      return finish(4);
    }
  }

  const before = o.investigate ? snapshot(cwd) : null;
  if (before?.error) { result.error = `${before.error}, so changes under --investigate could not be checked — ${vendor} was not run`; return finish(4); }
  if (o.investigate && !before) process.stderr.write(`ask-model: ${cwd} is not in a git work tree — changes are not checked\n`);
  // A role name is a watch kind as it stands; a family names no job, so its line says ask.
  startWatch(o.role !== undefined && /^[a-z][a-z0-9-]{0,31}$/.test(o.role) ? o.role : 'ask');
  let args;
  try { args = argvFor(vendor, { ...m, prompt, cwd, mode, mcpOff, schema, logFile, geminiDir, allowCommands: o.allowCommands ?? [], resultFile, resume: o.resume ?? null, timeoutMin }); } catch (e) { result.error = `${e.message} — ${vendor} was not run`; return finish(4); }
  const gitStart = o.build ? buildGitStart(cwd) : null;
  const started = performance.now();
  const r = wall ? await run(SANDBOX_EXEC, agyWall(wall, [bin, ...args]), cwd, env)
    : await run(bin, args, cwd, env, { nativeBuild: o.build, postflight, ...(vendor === 'claude' && { input: prompt }) });
  if (o.build) buildDurationMs = Math.round(performance.now() - started);
  // A call grok refused for want of approval leaves only this line, and grok still exits 0.
  if (vendor === 'grok') {
    for (const line of String(r.stderr || '').split('\n')) if (/permission required:/.test(line)) process.stderr.write(`ask-model: grok: ${line.trim()}\n`);
  }
  if (o.build && vendor === 'codex') {
    const stream = codexBuildStream(r.stdout);
    result.threadId = stream.threadId;
    if (stream.declined.length) {
      result.denied = stream.declined;
      for (const d of stream.declined) process.stderr.write(`ask-model: codex: denied ${d}\n`);
    }
    let last = '';
    try { last = fs.readFileSync(resultFile, 'utf8'); } catch { /* No result file is an empty answer. */ }
    fs.rmSync(codexTmp, { recursive: true, force: true });
    codexTmp = null;
    if (r.error) { result.error = `codex could not start: ${r.error.message}`; return finish(r.error.code === 'ENOENT' ? 3 : 4); }
    const { git, branch } = await buildGitReport(gitStart, postflight);
    buildMeta = { repoRoot: gitStart?.repo?.root ?? cwd, branch };
    if (postflight?.signal) {
      result.build = { execution: 'native', completed: false, git };
      result.error = [
        r.cancelledBy && `codex builder cancelled by ${r.cancelledBy}`,
        `codex builder postflight interrupted by ${postflight.signal}`,
        'Inspect the worktree before retrying because edits may remain.',
      ].filter(Boolean).join('. ');
      return finish(signalExitCode(postflight.signal));
    }
    // A resume that reports another thread, or none, may have run as a fresh session.
    const why = r.cancelledBy ? `codex builder cancelled by ${r.cancelledBy}`
      : r.signal ? `codex builder was stopped by ${r.signal}`
      : o.resume !== undefined && stream.threadId !== o.resume ? `codex resumed thread ${stream.threadId ?? '(none)'}, not the requested ${o.resume}`
      : r.code !== 0 ? `codex builder failed (exit ${r.code})${stream.failed ? `: ${stream.failed}` : ''}`
      : stream.failed ? `codex builder's turn failed: ${stream.failed}`
      : !stream.completed ? 'codex builder did not report a completed turn'
      : !last.trim() ? 'codex returned an empty answer' : null;
    if (why) {
      result.build = { execution: 'native', completed: false, ...(why === 'codex returned an empty answer' && { answerMissing: true }), git };
      result.error = `${why}. Inspect the worktree before retrying because edits may remain.`;
      return finish(4);
    }
    result.answer = last.trimEnd();
    result.served = { requested: m.id, id: m.id, verified: false };
    result.build = { execution: 'native', completed: true, git };
    process.stderr.write(`ask-model: codex does not report which model answered; ${m.id} was requested (unverified).\n`);
    return finish(0);
  }
  if (o.build) {
    const signIn = agyBuildAfterCall(logFile);
    const inspect = 'Inspect the worktree before retrying because edits may remain.';
    fs.rmSync(agyTmp, { recursive: true, force: true });
    agyTmp = null;
    const report = r.error ? null : await buildGitReport(gitStart, postflight);
    const git = report?.git ?? null;
    buildMeta = { repoRoot: gitStart?.repo?.root ?? cwd, branch: report?.branch ?? null };
    if (postflight?.signal && git) {
      result.build = { execution: 'native', completed: false, git };
      result.error = [
        r.cancelledBy && `agy builder cancelled by ${r.cancelledBy}`,
        `agy builder postflight interrupted by ${postflight.signal}`,
        signIn,
        inspect,
      ].filter(Boolean).join('. ');
      return finish(signalExitCode(postflight.signal));
    }
    if (r.cancelledBy) {
      if (git) result.build = { execution: 'native', completed: false, git };
      result.error = [`agy builder cancelled by ${r.cancelledBy}`, signIn, inspect].filter(Boolean).join('. ');
      return finish(4);
    }
    const got = readAnswer(vendor, m.id, r, schema, { family: m.family, agyBuild: true, agyTimeoutMin: timeoutMin });
    if (got.timedOut) result.timedOut = true;
    if (got.actions) {
      result.actions = got.actions;
      result.actionsTruncated = got.actionsTruncated;
      result.actionsComplete = got.actionsComplete;
    }
    if (got.denied?.length) {
      result.denied = got.denied;
      for (const d of got.denied) process.stderr.write(`ask-model: agy: denied ${d}\n`);
    }
    if (got.notes?.length) {
      result.notes = got.notes;
      for (const n of got.notes) process.stderr.write(`ask-model: agy: ${n}\n`);
    }
    if (signIn || got.exit !== undefined) {
      if (git) result.build = { execution: 'native', completed: false, ...(got.answerMissing && !signIn && { answerMissing: true }), git };
      result.error = [got.error, signIn, inspect].filter(Boolean).join('. ');
      return finish(signIn ? 4 : got.exit);
    }
    result.answer = got.answer;
    result.served = { requested: m.id, id: m.id, verified: false };
    result.build = { execution: 'native', completed: true, git };
    process.stderr.write(`ask-model: agy does not report which model answered; ${m.id} was requested (unverified).\n`);
    return finish(0);
  }
  // Both read the call's gemini dir, which finish() removes with the temp folder.
  const got = readAnswer(vendor, m.id, r, schema, { cwd, grokHome: grokCall?.grokHome, family: m.family, xSearch: mode === 'x-search', agyTimeoutMin: timeoutMin, agyGeminiDir: geminiDir ?? undefined });
  if (got.timedOut) result.timedOut = true;
  const signIn = wall ? agyAfterCall(logFile, undefined, geminiDir) : null;
  if (signIn && got.answer !== undefined) {
    got.answer = undefined;
    got.exit = 4;
    got.error = `its answer was not used: ${signIn}`;
  } else if (signIn) got.error = `${got.error}; ${signIn}`;
  if (got.answer !== undefined) result.answer = got.answer;
  else result.error = got.error;
  if (vendor === 'agy') {
    for (const d of got.denied || []) process.stderr.write(`ask-model: agy: denied ${d}\n`);
    for (const n of got.notes || []) process.stderr.write(`ask-model: agy: ${n}\n`);
    if (got.served) {
      result.served = got.served;
      process.stderr.write(`ask-model: agy does not report which model answered; ${got.served.requested ?? m.id} was requested (unverified). Its log: ${logFile}\n`);
    }
  }

  if (before) {
    const read = snapshot(cwd, before);
    const after = read && !read.error && !read.tampered ? read : null;
    result.changed = read?.tampered ? read.tampered.map((f) => `${f} (git's own files: git was not run after the call)`)
      : after ? changedPaths(before, after) : null;
    if (!after || result.changed.length) {
      const what = result.changed ? result.changed.map((c) => `  ${c}`).join('\n') : '  (the work tree could not be read after the call)';
      // A failed call is still reported; the change is what the caller must act on.
      result.error = [result.error, `files changed under --investigate (nothing was reverted):\n${what}`].filter(Boolean).join('\n');
      return finish(5);
    }
  }
  return finish(got.exit ?? 0);
}

export { AGY_ENV, AGY_GEMINI_DIR, AGY_TOKEN_FIX, AGY_TOKEN_PATH, AGY_WALL, SANDBOX_EXEC, agyAfterCall, agyReadRoot, agySubagentDenials, agyTokenLeft, agyWall, agyWallCanary, agyWallParams, agyWallProblem, allowCommandsProblem, argvFor, readAnswer, sandboxProblem };

/**
 * For `model-id --install`, after it has copied the resolver: this file beside
 * it (resolver/bin/ask-model.mjs, so ../lib/ is the resolver's lib), a launcher
 * pinned to the node running the install, and ~/.local/bin/ask-model linked to
 * it. Returns the lines to print, and an error when the link is refused.
 */
export function install({ home, studio, resolver }) {
  const tilde = (p) => (p.startsWith(home + path.sep) ? '~' + p.slice(home.length) : p);
  const put = (dest, body, mode) => {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    // A fresh random name, created exclusively: a link planted at a guessable name is never written through.
    const tmp = `${dest}.tmp-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
    try {
      fs.writeFileSync(tmp, body, { mode, flag: 'wx' });
      fs.renameSync(tmp, dest);
    } finally { fs.rmSync(tmp, { force: true }); }
  };
  const entry = path.join(resolver, 'bin', 'ask-model.mjs');
  put(entry, fs.readFileSync(SELF), 0o644);
  const q = (s) => `'${s.replace(/'/g, `'\\''`)}'`;
  const launcher = path.join(studio, 'bin', 'ask-model');
  put(launcher, [
    '#!/bin/sh',
    '# Installed by `model-id --install` from Agent Config Studio. Re-run that to update.',
    `NODE=${q(process.execPath)}`,
    '# Pinned path first, then node on PATH, then Homebrew\'s default; otherwise fail loudly.',
    '[ -x "$NODE" ] || NODE=$(command -v node 2>/dev/null) || NODE=',
    '[ -n "$NODE" ] || { [ -x "${MODEL_ID_BREW_NODE:-/opt/homebrew/bin/node}" ] && NODE=${MODEL_ID_BREW_NODE:-/opt/homebrew/bin/node}; }',
    'if [ -z "$NODE" ]; then',
    '  echo "ask-model: node not found" >&2',
    '  exit 3',
    'fi',
    `exec "$NODE" ${q(entry)} "$@"`,
    '',
  ].join('\n'), 0o755);

  const lines = `launcher  ${tilde(launcher)}\n`;
  const link = path.join(home, '.local', 'bin', 'ask-model');
  fs.mkdirSync(path.dirname(link), { recursive: true });
  let existing = null;
  try { existing = fs.lstatSync(link); } catch {}
  if (existing && !existing.isSymbolicLink()) return { lines, error: `${tilde(link)} exists and is not a symlink — not replacing it.` };
  if (existing) fs.unlinkSync(link);
  fs.symlinkSync(launcher, link);
  return { lines: `${lines}linked    ${tilde(link)} → ${tilde(launcher)}\n` };
}

// Run as a command, not when model-id imports it for install().
const isMain = (() => { try { return fs.realpathSync(process.argv[1]) === SELF; } catch { return false; } })();
if (isMain) process.exitCode = await main(process.argv.slice(2));
