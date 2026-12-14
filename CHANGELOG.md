# Changelog

## 1.5.0 (2026-12-14)

### Added

- **Antigravity (agy) support**: agy is now a full harness. Its `GEMINI.md`
  gets the model guide and review-gate blocks, it receives the pack skills,
  and the agent guard checks every shell command it runs. Antigravity builds
  refuse to start if that guard is not installed.
- **Neon as a builder and reviewer**: Neon can build through native
  Antigravity sessions, and read-only Neon calls (such as reviews) run in
  their own settings folder behind a macOS sandbox wall.
- **Gemini on Usage and Models**: your Gemini subscription shows on the
  Usage page, read through Antigravity, and its models are listed on the
  Models page. Families sync automatically from each subscription's models.
- **Builder choice per task**: `model-id --pick builder` picks a builder for
  each task and respects a reserve of remaining usage. Builders you exclude
  are saved in ACS, and builder picks refresh a stale usage snapshot first.
- **One command starts any non-Claude builder**: `ask-model --build` runs Sol
  or Neon with per-task command grants.
- **Second opinion from several models**: `/second-opinion all` asks a list
  of models you configure.
- **Orca pack**: conventions for sessions, builders, moves and setup in Orca.
- **Cursor pack**: Cursor sessions start with your live working agreement,
  its shell commands pass the review gate's agent guard, and completed agent
  turns are counted on the Usage page.
- **Add a CLI**: the Models page has one CLI list that includes Cursor, with
  Create from template and Add a CLI.
- **Shared working agreement**: the Claude agreement is shared with Codex and
  Antigravity.
- **Review gate lanes**: reviews are sized to the change (docs, ordinary code,
  or risky paths). A review has one fix round, one fix check and one close at
  the tip, and every fixed finding carries a clear label. The close decides
  whether the full test suite runs.
- **Review records**: each review records exactly what each reviewer was
  shown, and each build records which builder made it. Builders leave a git
  report and cannot run reviews or other models themselves.
- **Docs guide**: the README is short and plain, with the full manual in
  `docs/guide.md`, and the npm description is in plain words.

### Changed

- Antigravity calls can run past 30 minutes, and a timeout says so. A failed
  Antigravity build says why, with only its error code.
- Closes and test runs time out, keep all their output, and never leave tests
  running. The review fix check reads the files a finding cites first.
- Docs-only and comment-only follow-ups skip re-review. Override a push only
  after you say "skip review".
- The context-pass writer runs from Claude Code, Cursor or Codex, whatever its
  family, and leaves the effort flag out when its role sets no effort.
- The security pass follows the role order when cross-vendor checks are off.
- The agy tool is pinned to a tested version.
- Unknown model vendors fail loudly instead of running as Codex or Grok.
- `~/.gemini` opens only `GEMINI.md` and `skills.json` to agents.
- Test files each run in their own fake home, so local runs survive parallel
  sessions.

### Fixed

- `merge.mjs` no longer treats a skipped CI check as a pass, and reads an
  empty label list as no labels.
- A failed git command in the context pass refuses the check instead of
  approving it, and more ways of sneaking code in as a comment are refused.
  Real comment edits in the large runtime files now pass.
- `ask-model --x-search` works with Grok 1.0.92 and is checked after each run.
- Missing approval filenames are treated as ordinary file errors.
- Neon build refusals keep their evidence when subagent IDs link, and refusal
  reports are clearer.
- Benchmark runs save each review, resume, and stop cleanly when quota runs
  out.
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
