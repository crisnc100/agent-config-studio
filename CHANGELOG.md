# Changelog

## 1.5.0 (2026-12-14)

### Added

- **Antigravity (agy) as a harness**: its `GEMINI.md` gets the model guide
  and review-gate blocks, and it receives the pack skills. The review-gate
  agent guard can be installed into its hooks so every shell command is
  checked; with the guard missing, `ask-model` Antigravity builds refuse to
  start. A native Antigravity session is covered by the guard; the separate
  T3 Code settings folder does not load it.
- **Neon as a builder and reviewer**: Neon builds through native Antigravity
  sessions. Read-only Neon calls (such as reviews) use their own agy settings
  folder behind a macOS sandbox wall. If Neon refuses an action during a
  build, the build is reported as incomplete with exit code 4, even when agy
  says it succeeded. The refusal evidence is kept. `ask-model` and the review
  gate require agy 1.5.30; Usage and Models need only agy 1.1.11 and 1.1.12
  or newer.
- **Gemini on Usage and Models**: your Gemini subscription shows on the Usage
  page, read through Antigravity, and its models are listed on the Models
  page. Usage tracks one Gemini login per machine, and `acs pause gemini` and
  `acs resume gemini` work like the other subscriptions.
- **Synced model families**: families from each subscription's model catalog
  are added automatically, and tracked families you have not used move to
  newer models. Pinned, shipped and in-use families stay as they are. The
  Models page can pin and unpin synced families, and effort choices come from
  the catalog. A synced family can be removed once its model list stops
  offering it and no role, effort setting or pause names it.
- **Picking a builder per task**: `model-id --pick builder --json` follows
  the strategy set on the builder role: first available, random, or a
  task-fit choice that reads a summary given with `--task-file <path>`. If you
  set a usage reserve, it skips builders below that reserve, and refreshes a
  stale usage snapshot first. If the refresh fails, it still picks a builder
  but cannot enforce the reserve. Builders you exclude in ACS stay excluded;
  `--exclude <family>` applies to that pick only.
- **One command starts a non-Claude builder**: `ask-model --build` runs Sol
  (Codex) or Neon (agy). Sol runs in Codex's workspace-write sandbox and can
  continue a thread with `--resume`. Neon takes per-task command grants with
  `--allow-command`, and `--timeout-min` sets its call timeout.
- **Second opinion from several models**: `/second-opinion all` asks a list
  of models you configure.
- **Orca pack**: conventions for sessions, builders, moves and setup in Orca.
- **Cursor pack**: Cursor sessions start with your live working agreement,
  and completed agent turns are counted on the Usage page. Cursor shell
  commands go through the guard when you install the review-gate pack's
  optional Agent guard part, which is off by default.
- **Add a CLI**: the Models page has one CLI list that includes Cursor, with
  Create from template and Add a CLI.
- **Share the Claude agreement**: Models offers Add, Update and Remove for a
  managed copy of the Claude agreement in Codex and in Antigravity (in
  `AGENTS.md`). The copy leaves out the model-guide and pack blocks, and each
  change needs your acceptance.
- **Review lanes**: reviews are sized to the change: docs, ordinary code, or
  risky paths. A review has one fix round, one fix check and one close at the
  tip. A close normally runs targeted tests; `--no-tests` needs a written
  reason and raises the merge tier to HIGH. A HIGH close also records whether
  CI runs the full suite, and does not run it itself. Each fixed finding carries
  a clear label. The builder updates affected docs and comments before
  review, and an optional context pass can run first.
- **Pull request checks**: the PR description is checked for the reviewer
  lines, deferred findings with their scores, unmet criteria and changed
  existing tests.
- **Review coverage**: the review records exactly what each reviewer was
  shown. Review credit follows the exact file states shown, so a close can be
  partial and reviewable files nobody saw need another review slice. Files
  that cannot be read, and exemptions you declare, are handled separately;
  an unreadable file raises the merge tier to HIGH. A fix to a blocking or
  protected finding needs a fix check that read the changed files. `--manifest`
  and `--open-findings` show the record. `ask-model --build` tries to
  record each build's builder and warns if it cannot write the log; native
  subagents need an explicit `--record-build`.
- **Protected findings**: reviews assume a single-operator threat model.
  A protected finding is rated by likelihood alone: 1 is LOW, 2 is MEDIUM and
  3 or more is HIGH. A filed protected finding still raises the merge tier.
- **Builder limits**: builders leave a git report, and under `ask-model` they
  cannot run reviews or other models.
- **Plainer docs**: the README is short and has a demo video, the full manual
  is in `docs/guide.md`, and the npm description and keywords (now including
  Antigravity and Cursor) are in plain words.

### Changed

- Antigravity calls can run past 30 minutes, and a timeout says so. A failed
  build shows agy's status code when one is available.
- Closes and test runs have configurable timeouts, capture their output and
  clean up the test processes they started. The review fix check reads the
  files a finding cites first, and Claude reviewer prompts go over stdin so
  large reviews do not hit the argument-size limit.
- Small follow-ups to a complete close can skip re-review: edits to existing
  documentation files and to JavaScript or TypeScript comments. File mode
  changes, agent instructions, risky paths and protected text do not qualify.
  Skipped files are listed as unreviewed and raise the merge tier to HIGH. Override a push
  only after you say "skip review".
- The context-pass writer can run from Claude Code, Cursor or Codex when its
  family is a Claude or GPT model, and leaves the effort flag out when its
  role sets no effort.
- The security pass follows the role order when cross-vendor checks are off.
- Unknown model vendors fail loudly instead of running as Codex or Grok.
- ACS opens only a short list of files in `~/.gemini`: `GEMINI.md`,
  `AGENTS.md`, `config/skills.json`, `config/skills/` and `config/hooks.json`.
  Sign-in files and the rest stay closed.
- Named test groups each run in their own fake home, so parallel local runs
  do not clash. `--local` and `verify.sh` still use your real home.

### Fixed

- `merge.mjs` no longer treats a skipped CI check as a pass, and reads an
  empty label list as no labels.
- A failed git command in the context pass refuses the check instead of
  approving it, and more ways of sneaking code in as a comment are refused.
  Real comment edits in the large runtime files now pass.
- `ask-model --x-search` works with Grok 1.0.92 and is checked after each run.
- Missing approval filenames are treated as ordinary file errors.
- Neon build refusals keep their evidence when subagent IDs link.
- `--eval` benchmark runs save finished cases and resume from them, retry
  cases that errored, and stop only a model family whose quota ran out while
  the others continue. `--fresh` starts over.
- CI runs the review gate's own tests and checks the model registry with
  strict TypeScript.

## 1.4.0 (2026-11-17)

1.3.0 was tagged but never published to npm; this release includes it.

### Added

- **`acs-agent`**: open a builder in any model (Claude, Codex, Grok) as a
  cmux tab you can watch, and drive it with `open`, `wait`, `send`,
  `answer`, `close` and `list`. `wait` never stalls silently: it reports a
  worker that is done, stuck (with why, for example a trust or permission
  prompt) or idle. Named `acs-agent` so it never clashes with Grok's `agent`.
- **Watch reviews** (Packs → Review gate → Settings, or `watch` in your home
  review config): inside cmux, each running reviewer gets a live sidebar line
  with its kind, model, branch, time and current step. With **Sidebar and
  pane**, a narrow pane on the right has one tab per reviewer. **Off** shows
  nothing. Reviews themselves don't change.
- **`acs-agent tail`**: follow the running review's steps in any terminal,
  cmux or not.
- **Pause an account** (Usage): every role skips its models until it resets
  or you resume it; `acs pause` and `acs resume` from the shell.

### Changed

- Builders open as background tabs beside the main agent, titled
  `builder · <model> · <branch>`, so the main agent keeps its screen and
  focus. Grok still opens in its own pane, because it only starts while
  visible.
- A Codex builder in a linked git worktree can commit. It can write the
  repository's shared objects, refs and logs, and its own worktree's index,
  HEAD and commit-message files, plus its own private temp folder. The shared
  git config, the shared hooks folder and the worktree's admin redirects stay
  read-only.

### Fixed

- Usage finds the signed-in Claude login when two keychain items share its
  name.

## 1.3.0 (2026-11-13)

### Changed

- The sidebar is shorter: **Home, Context, Tools, Models, Usage, Memory,
  Packs**, with **Setup**, **Trash** and the theme switch at the bottom.
  - **Context** and **Scope** are one page. It opens on your main
    `CLAUDE.md` and `AGENTS.md`, with their size and an outline, and lists
    projects below with what an agent loads in each.
  - **Tools** gathers skills, subagents, slash commands and MCP servers.
  - **Files** is gone: each file opens from the page it belongs to, and
    **⌘K** finds any file by its name or by what is in it.
  - **Folders** is a step of **Setup**, which also lists settings files and
    hooks. **Worktrees** opens from Packs → Worktree setup.
  - The **Audit** page is gone.
  - Old links (`#files`, `#scope`, `#audit`, `#folders`, `#worktrees`,
    `#skills`, `#mcp`) take you to the new place.
- No text in the studio is smaller than 12px.

### Removed

- The **Shared rules** page (Workflows), its Compare copies view and
  `GET /api/blocks`, added in 1.2.0, along with the Make this copy match and
  Add to files writers built on it after 1.2.0. The studio no longer ships
  reference rule texts in `blocks/`, and nothing in it rewrites a rule in your
  files.
- The skill wizard's **Blocks** step, also from 1.2.0. The wizard goes
  Describe → Interview → Where → Review again, and Review drafts the skill as
  before.

Lines such as `<!-- block:<id> sha256:… -->` and `<!-- /block:<id> -->` that
1.2.0's wizard put in your skills, or the later writers put in your
instruction files, are plain HTML comments: the studio no longer reads or
writes them. Delete them by hand if you like.
