# Native builds (`ask-model --build`)

`--build` runs a non-Claude family as an ordinary builder that edits a git worktree: Neon (an agy, Antigravity, family) or Sol (a codex family). Both use the same command:

```sh
ask-model --family <family> --build --cwd <worktree-root> --prompt-file brief.md [--effort <e>] [--allow-command '<cmd>']… --json
```

It is opt-in: without `--build`, every family stays read-only (see [Asking another model](guide.md#asking-another-model-ask-model)). Most of this page is about agy; codex builds are described under [Codex builds](#codex-builds).

When a build skill picks Neon, it saves the family and effort in the task
plan or handoff. It uses that family with `--family` and passes the saved
effort on every build call. Both phases and fixes use the same choice.

## Requirements

- `--cwd` is required and must be the canonical Git worktree root. The filesystem root, your home folder and any folder holding it are refused, and so is a path that is not its own `git rev-parse --show-toplevel`. This is checked before agy is run, even to read its version.
- The family (or `--role builder`) must resolve to an agy or codex model; any other vendor exits 64.
- `--build` cannot be combined with `--investigate`, `--no-tools`, `--min-tools`, `--x-search` or `--schema`.
- `agy --version` must print exactly the version builds were tested on (`AGY_BUILD_VERSION`, `1.5.30`), or the build does not start. Read-only calls have their own list (`AGY_READONLY_VERSIONS`), which also holds `1.6.1`; a version there does not make it a build version.
- `~/.gemini/antigravity-cli/antigravity-oauth-token` must not exist. It is checked before the version probe and again after it. Delete the file if it appears; agy signs in from the keychain without it.

## What runs

agy runs with `--mode accept-edits`, your normal HOME, its normal Antigravity permissions and configuration, the resolved model and effort, `stream-json` output and a print timeout of 30 minutes unless `--timeout-min <N>` (or `ASK_MODEL_AGY_TIMEOUT_MIN`) sets another whole number of minutes. The wrapper adds no private source copy, OS sandbox or broker, and no permission rule except the allow rules `--allow-command` asks for (below). It never passes `--dangerously-skip-permissions`, `--sandbox` or another `--mode`. Normal permission prompts still apply.

The worktree is where the build is pointed, not an enforced boundary: agy can reach whatever its own permissions allow. The wrapper prefixes the prompt with instructions not to call other models, run reviews or grades, push, open a PR or merge. Those are instructions, not a security boundary.

## Granting the task's commands

Normal permissions can refuse a test or git command, and a refused action fails the build. `--allow-command <command>`, given up to 16 times, passes agy one session allow rule per string:

```sh
ask-model --family neon --prompt-file brief.md --cwd <worktree-root> --build --json \
  --allow-command 'node --test tests/phase.test.mjs' --allow-command 'git add -A' \
  --allow-command 'git commit -m "Phase 1: parse the config file"'
```

- The strings become `--settings '{"permissions":{"allow":["command(<string>)",…]}}'`, in the order given, for that call only. Nothing is saved, and no deny rule or other key is added. Without the flag there is no `--settings` argument.
- Each string is one line of 1 to 512 characters, using only letters, digits, spaces and `_ - . / : = @ , + " '`, with no leading or trailing space and no repeats. That leaves out globs, chaining, pipes, redirection, expansion, escapes and parentheses. Any other string, more than 16, the flag without `--build`, or a family agy does not run exits 64 before agy is started. Strings come only from the command line; no file is read for them.
- The prompt lists the strings verbatim after the preamble and tells the builder to run each exactly as written. Other commands stay under normal Antigravity permissions: the wrapper neither grants nor refuses them.
- A rule names one string. In live probes a rule let through the command written in it; whether agy matches a rule exactly or as a prefix is unverified. A grant is not isolation: a granted test runs as you, with your access.
- A refused action still fails the build. `--json` does not list the grants or the commands agy ran.

## Results

Success exits 0 and `--json` carries `build: { execution: "native", completed: true, git }` and `served: { verified: false }`. A build in which agy refused any action never succeeds (see below). Agy reports only the model it was asked for, so the model's identity is never verified. There is no `published` claim. `changed` is `null`: `ask-model` does not audit what the build touched beyond `build.git` (below), which says nothing about whether the builder ran its checks, so read the diff and run the checks yourself.

`build.git` is read from git after the child exits, whatever the outcome: `{ headBefore, headAfter, commits: [{ sha, subject }], files, dirty, uncommitted }`, plus `truncated: true` when a list hit its 200-entry cap. `files` are the paths the new commits changed; `uncommitted` lists the work tree's status-style lines (`M path`, `A path`, …). A submodule appears there as a line for its path when its staged pointer differs from the committed one; when it was checked out before the build and its HEAD now differs from the staged pointer, or it holds uncommitted work (nested submodules included); when it was not checked out before and its folder's listing changed, as when the builder checks it out; and when it could not be read before or after. Work committed inside a submodule is not listed in `commits` or `files`. Git runs confined, so no config, hook or filter the builder wrote is read, and submodules are read from the repositories found before the build started. When git, or the list of submodules, cannot be read, `git` is `{ error }`.

Each `--build` whose child started also appends one line to `build-log.jsonl` (next to the review log) with the same `git` report and `completed`; see RUNBOOK.md for the fields and for `--record-build`.

`build.answerMissing` is `true` only when the builder's turn ended with an empty answer; that still exits 4, and `build.git` shows what it did anyway.

`ask-model --build` puts `ACS_BUILDER=1` in the builder's environment. Under it, `ask-model` exits 4 without running anything (`--help` still works), and `review.mjs` refuses every mode but `--gate` and `--supports` (which answers before the guard and runs nothing). The guard stops a builder that forgot its brief; a builder can unset the variable.

After the call a private per-call log must be a readable regular file you own, and must not say agy fell back to a plaintext token file. A failure there, or a token file left behind, fails the build even if the answer was fine. The log is deleted afterwards; read-only calls keep theirs under `~/.agent-config-studio/logs/agy/`.

## Failures and cancellation

A signal sent to `ask-model` (INT, TERM or HUP) is remembered and kills agy's process group. The call then fails with exit 4 even if agy exits 0, and no completion is claimed. Edits made before an error or cancellation stay in the worktree; there is no rollback. Inspect the worktree before retrying.

A build agy stopped at its print timeout exits 4 with `agy builder stopped at its N-minute limit (--timeout-min to raise it)` and `timedOut: true` in `--json`; the same inspect-the-worktree advice applies. Any other failed build says `agy builder failed (exit N)` (or `agy builder did not report a successful result`) and, when agy's last stderr line of the form `AGY_ERROR: {json}` holds a bare uppercase status code, adds `: AGY_ERROR <CODE>` and `(code N)` for an integer `error_code` of 0 to 99999. Build mode shows no other agy stderr, because it can hold sign-in diagnostics, file contents and model text, so a quota error's reset time, which agy prints only as free text, is not shown.

A refused action fails the build with exit 4, `answer: null` and `build: { completed: false, git }`, even when agy's turn ends SUCCESS with an answer. A refusal is a tool step that ends `DENIED`, or `ERROR` on a deny rule, a missing approval or consent, a user who denied permission, or a permission error (EACCES, EPERM, permission denied, operation not permitted); or an entry in agy's `denied_actions` on any result event.

A step's failed state and its error message count together when agy sends them in separate updates, and a later update or result never clears an earlier refusal. An inline subagent may be named by either of its ids (`conversation_id` or `log_uri`). Once any update in the stream names both, every update under either id is read in stream order as that one subagent's, exactly as if each had named a single id, wherever an identity-only linking update falls; the subagent is listed once.

For tool steps, recognition uses the state and error wording: an `ERROR` whose message contains "approval" or "consent" is counted as a refusal. The exception is a message that also says `ENOENT`, "no such file" or "not found": there, an occurrence that is part of a filename (preceded by a letter, digit, `_`, `.`, `/` or `\`, or followed by word or `-` characters and then `.ext`, as in `approvals.md` or `consent-form.txt`) is ignored, and any other occurrence still refuses. 

This is a heuristic on wording, not a parser: an extensionless or spaced filename, or a relative bare directory (`approval/x`), can still fail closed as a refusal, and a message whose only such word is filename-shaped can read as not found even if agy meant a refusal, unless another deny-rule, permission or denied marker applies.

Other tool errors, such as a file not found or a failed command, do not by themselves count as refusals. If agy also reports being asked for a different model, the build still exits 4 and the error names both; a different model with no refusal exits 2.

`--json` also carries bounded `actions`, `denied` and `notes` parsed from agy's stream. Each `denied` entry names the tool and the kind of refusal, never agy's message. `denied` and `notes` each stop at 64 entries; when there are more, the last entry counts the ones left out. They are diagnostics, not proof of isolation.

## Codex builds

A family whose id starts `gpt-` runs as:

```sh
codex exec --skip-git-repo-check --sandbox workspace-write [--add-dir <path>]… -m <id> [-c model_reasoning_effort=<effort>] --json -o <private result file> <brief>
```

from `--cwd`, with stdin from `/dev/null`, the builder preamble, the MCP servers switched off as for every codex call, and the same process-group cancellation as an agy build. The `--cwd` checks above apply; the agy version and token checks do not.

- `--resume <thread-id>` runs `codex exec --skip-git-repo-check --sandbox workspace-write [--add-dir <path>]… resume <thread-id> …` instead, for a callback within a phase. codex rebuilds a resumed session's permissions from the current invocation, so the sandbox is pinned again on every resume. The id must be a lowercase UUID, as codex prints it: codex takes any other value as a thread name and starts a new thread when none matches. A resume whose stream reports another thread, or none, fails with exit 4. It is codex-only and `--build`-only; anything else exits 64.
- `--allow-command` exits 64 with a codex family: codex's `workspace-write` sandbox decides what commands may do.
- Success needs codex to exit 0, its stream to report `turn.completed` with no `turn.failed`, and a non-empty last message. It then exits 0 with `build: { execution: "native", completed: true }`, `served: { verified: false }` (codex does not report the model that answered) and the last message as `answer`. Anything else, including cancellation, exits 4 with `answer: null`, `build: { execution: "native", completed: false, git }` (plus `answerMissing: true` for an empty last message), and an error that says to inspect the worktree. A codex CLI that cannot start exits 3 or 4 with no `build`.
- `threadId` carries the thread id from codex's `thread.started` event, on success and failure, or `null` when the stream gave no lowercase UUID there.
- A command codex reports as `declined` is listed in `denied` by item type only. It does not fail the build by itself.
- In a linked worktree, use `git add <paths>`, then `git commit -m "<msg>"` with no pathspec. For all tracked changes, `git commit -am "<msg>"` also works. Pathspec commits need an extra lock outside the grants. Stash, merge, rebase and cherry-pick are unavailable.
- For linked builds and resumes, the Git admin directory must point back to the checkout’s `.git` file. Each `--add-dir` grants one shared directory (`objects/`, `refs/`, `logs/` when present) or one worktree path (`index`, `index.lock`, `HEAD`, `HEAD.lock`, `COMMIT_EDITMSG`, `logs/`). Worktree paths may be created on demand. Symlinks and paths of the wrong type are skipped. Neither parent directory, shared config, hooks, `commondir`, `gitdir` nor `config.worktree` receives a grant. Check `build.git` (or `git status` and the log) after every call.

## Limits

Refusals are read from agy's stream only. A subagent's own steps are in a transcript a build does not read, so its refusals are unknown unless the stream carries them, and a `notes` entry says the subagent ran. A shell command that fails inside a step agy reports as `DONE` is not a refusal, whatever its output says. Read the diff and the test output yourself.

Builds do not use agy's `--sandbox`. In a probe with it, shell commands still wrote and read temporary files beside the worktree. The example.com fetch failed with `ENOTFOUND`; this observation does not establish a general network boundary.

A native file-tool read of the outside canary was refused in both scoped probes, ending those turns. Native outside writes and native URL fetches were not attempted. All three live sessions used inert fixture files and recorded permission observations.

These limits are agy's. This route runs the family you give to `ask-model --family`. A direct `ask-model --role builder` call uses the first unpaused family in role order. The build skills use `model-id --pick builder --json` to apply the configured task selection strategy.

The benchmark adapter's native Neon builds are described in `builds/neon-builder/benchmark-adapter/README.md`.
