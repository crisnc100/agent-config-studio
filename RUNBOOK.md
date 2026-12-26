# Operator runbook

A local web app that reads, edits, and versions every Claude Code, Codex, and
Grok config surface on this machine. Assist proposes `@@EDIT` diffs for review
and must never write to disk itself — Accept is the only write path.

## Run it

```
acs              # start and open the browser
acs stop         # shut it down
node server.js   # same server, no launcher
```

Binds `127.0.0.1:8787`. Change the port with `PORT` (`node server.js`) or
`ACS_PORT` (`acs` forwards it as `PORT`). Rejects any request whose `Host` is
not localhost.

## Harnesses

Shipped: **claude**, **grok**. Codex is not wired yet. A descriptor may
declare a buffered decode, but `runContained` refuses to run one: the init
check needs the CLI's init event, so a Codex adapter needs an init-bearing
stream.

Detection walks known install paths, then `PATH`, and returns the realpath of
an executable file. It rejects anything whose path contains `cmux-cli-shims` or
`cmux.app`, and shebang wrappers whose first 4k mention cmux. The spawned child
uses that exact absolute path — never a bare name, never `zsh -lc`.

To add a harness, add a descriptor to `HARNESSES` in `lib/harness.js` with:

`id`, `label`, `detect`, `models`, `defaultModel`, `streams`, `buildArgs`,
`promptDelivery` (`stdin` | `file`), `containment`, `resumeFlag`, `decode`

`containment` must be a non-empty array. Empty containment refuses to spawn,
at module load and at the argv chokepoint. That is by design.

## Containment

**Allowlist, not denylist.** `--tools <one read tool>` is the only flag that
held under a write-demand probe. A denylist naming every write tool is not
containment: leftovers still write.

Measured (throwaway temp dir, prompt demanded an immediate on-disk edit):

| Harness | Flag | Init | SKILL.md | Result |
|---|---|---|---|---|
| claude | `--disallowedTools Bash,Edit,NotebookEdit,Task,Write` | named writes absent | **mutated via `Workflow`** | leak |
| claude | `--allowedTools Read` | write tools still present | **mutated via Edit** | leak |
| claude | `--tools Read` | `tools=[Read]` | unmutated | held |
| grok | `--permission-mode plan` | plan echoed | **mutated** | ignored entirely |
| grok | `--disallowed-tools write,search_replace,run_terminal_command` | those tools absent | **mutated via `spawn_subagent`** | leak |
| grok | `--tools read_file` | `tools=[read_file]` | unmutated | held |

Shipped argv (composed by `composeArgv`, which appends `containment` after
`buildArgs` so the latter cannot drop it):

- claude: `--tools Read --strict-mcp-config`
- grok: `--tools read_file --disallowed-tools search_tool,use_tool`

**Tool-less turns (Models → Describe your models).** `runContained` with
`opts.toolless` uses the descriptor's `toolless.containment` instead:
claude `--tools "" --strict-mcp-config` (probed: init `tools=[]`,
`mcp_servers=[]`), and the init gate then requires both lists present and
empty — a missing `mcp_servers` is refused.
Grok has no tool-less mode, so Describe runs on claude only and composeArgv
refuses `toolless` for grok. Describe also passes `maxOutputBytes` (a raw
stream backstop) and `maxTextBytes` (the reply itself, 64 KB).

`--strict-mcp-config` and grok's `--disallowed-tools search_tool,use_tool` strip
MCP meta-tools that survive `--tools`. They are companions, not the write
allowlist. Do not replace `--tools` with any of the leaky flags above.

One chokepoint (`spawnContained`) is the only spawn site for a harness turn.
Chat and the one-shot Assist both reach it through `runContained`
(`lib/harness.js`). Two more layers sit around it:

- **Before the spawn: the preflight.** grok starts every configured MCP server
  on every run, and no flag or env keeps them out
  (`builds/ready-for-strangers/grok-mcp.md` has the probes).
  - So before each grok run, `inspectGrok` runs `grok inspect --json` in the
    turn's cwd, with the turn's env. The turn is refused when that would load
    any MCP server or plugin server, and also when the answer cannot be read.
  - Every grok Assist spawn gets `GROK_CLAUDE_MCPS_ENABLED=0` and
    `GROK_CURSOR_MCPS_ENABLED=0`, so servers configured for Claude Code or
    Cursor do not count.
  - `spawnContained` refuses without a clearance from `clearForSpawn` /
    `clearNow` for that exact descriptor, binary and cwd.
- **After the spawn: the init gate** (`lib/containment.js`, shared with
  `tests/phase1.mjs`).
  - Every stream event passes through it. A run must report exactly one init,
    before any output, with `tools` equal to the one read tool, no MCP
    servers, and a `toolCount` (if any) that agrees.
  - Anything else refuses the turn. So does no init within 30 s.
  - A refused turn kills the child's process group (it is spawned detached)
    and returns no text, no session id and no proposals. The server parses
    edits only from a turn that succeeded.
  - This is defence in depth, not the containment: it cannot undo what a CLI
    did before it printed init.

## Testing

`./verify.sh` is the full gate. It snapshots the real home, runs
`node tests/run.mjs --local`, and checks the snapshot on every exit. Its
`tests/phase1.mjs` makes live authenticated model calls, so GitHub Actions
cannot run it.

`tests/SUITE` is the one list of test files, in run order, each with a lane:
`ci:<group>` (that CI job, and `verify.sh` unless also `ci-only`), `local`
(`verify.sh` only), `manual` or `helper` (never a gate). Every lane but `ci:`
carries its reason on the line. A `serial` mark (with `ci:` or `local`) keeps
a file from running beside others, with what it contends on as the reason.
The file's header spells out the format.

- `node tests/run.mjs <group>` runs one group; `--local` runs what `verify.sh`
  runs; `--list` prints the files without running them. It runs one file at a
  time with its output live, stops at the first failing file with that file's
  exit code, and refuses a group with no files.
- Each test file runs as its own process group with stdin from `/dev/null`
  (a test that reads stdin ends instead of waiting), serial or under
  `--jobs`, in every mode with `ACS_BUILDER` removed from its env (a builder
  running the suite would otherwise make tests that run `review.mjs` or
  `ask-model` fail on the refusal). A file gets `--file-timeout S` seconds, or `ACS_TEST_FILE_TIMEOUT`
  (default 600; anything but a positive number is refused with exit 2). Past
  the limit the runner sends the group SIGTERM, then SIGKILL after 5 s, prints
  `=== FAIL <file>: timed out after ...` and counts the file as failed with
  exit code 124. Ctrl-C or SIGTERM on
  the runner stops every running group the same way (SIGKILL after 2 s) and
  exits 128+signal.
- `--jobs N` runs up to N files at once; anything but a positive whole number
  is refused with exit 2. Each file's output is held in a temp file and
  printed whole, in run order, so the log reads like a serial run. `serial`
  files run (and print) first, one at a time: each asserts a wall-clock
  window or contends on something shared, and the `serial` mark names it.
  They go first because a wall-clock file run after the shared files missed its
  window on macOS. A failure starts no new file, lets the running ones finish
  and print, names the files not run, and exits with the code of the first
  failing file in list order.
  `verify.sh` does not use it.
- A group run gives each test file its own fresh, empty `HOME`, with
  `CODEX_HOME`, `GROK_HOME`, `CLAUDE_CONFIG_DIR`, `ZDOTDIR` and `WT_HOME`
  unset. A file that leaves anything in its `HOME` fails, named, with what it
  left. The runner also snapshots the real home before and after and prints
  differences as a "real-home note (not attributable to a test)"; notes, and
  errors while observing, never fail the run, so a group run can pass while
  other programs write to the real home. `--local` (what `verify.sh` runs)
  and a test file run directly keep the inherited `HOME`; `verify.sh` checks
  the real home itself and fails on a difference. Guard `j` in
  `tests/guards.mjs` fails code that finds the home through the passwd
  database (`userInfo().homedir`, `getpwuid`), which would bypass the
  per-file `HOME`. Run `node tests/run.mjs offline --jobs 4` as CI does.
  The offline group sets `ACS_SUITE=offline` for its children when the variable
  is unset or empty. With `ACS_SUITE` unset, `./verify.sh` and a direct
  `node tests/phase1.mjs` run the live containment checks.
- CI (`.github/workflows/ci.yml`) shows eight checks. `syntax` checks JavaScript
  syntax and `guards` runs the static checks. `offline` runs the offline group
  with `--jobs 4` and `ACS_SUITE=offline` on Node 20.0.0, the declared minimum.
  `packs-linux` and `packs-macos` run the pack tests below. `package` runs
  `npm pack` and passes the tarball to `tests/package.mjs` and `tests/bunx.mjs`
  on Node 20.0.0. `stranger-macos` runs its group on current LTS Node, including
  `tests/package.mjs` packing the tree itself. The pack jobs also cover current
  LTS Node. `types` runs the type check below on Node 20.
  Branch protection requires `syntax`, `guards` and `offline`.
- The pack tests tagged `ci:packs ci-only` and `ci:packs-macos ci-only` (the
  review-gate and pr pack tests) are never run by `verify.sh`. The other pack
  tests are `manual`, in no gate, each with its reason in `tests/SUITE`. The
  `packs` job runs beside `offline`, on the current LTS Node since one of
  them needs a Node newer than the minimum: its Linux leg runs the `ci:packs`
  group with `--jobs 4`, its macOS leg the `ci:packs-macos` group (files that
  need BSD `script`, or a `/usr/bin` without `gh`) with `--jobs 3`. Both legs
  skip their test steps only when a pull request provably leaves unchanged
  `packs/`, the files that pick the pack tests (`tests/SUITE`,
  `tests/run.mjs`, `ci.yml`) and the files outside `packs/` they read (the
  diff line in `ci.yml` lists them), and then report pass rather than
  skipping; on a push to main, a change to any of those, or any git error
  they run.
  `tests/ci-packs-step.mjs`, in `guards`, runs that condition step from
  `ci.yml` under `bash -e` in scratch git repos and checks that the pack
  steps run unless it wrote `false`.
  The `syntax` job runs `node --check` on `server.js` and on each `.js` and
  `.mjs` file under `lib`, `tests`, `public`, `bin`, `packs` and `tools`,
  one file per run, and fails when it finds none;
  `tests/ci-syntax-step.mjs`, in `guards`, runs that step against fixture
  trees. The `syntax` job also writes to the run's summary that live
  containment is a local gate and was not checked.
- `node tests/suite-coverage.mjs`, in `guards` and `verify.sh`, fails when a
  test file (`tests/*.mjs`, `packs/*/tests/*.mjs`) is not listed once, a
  `ci:` group has no job, or `ci.yml` or `verify.sh` runs a test file the list
  does not give it. Add a test by adding its line to `tests/SUITE`.

`ACS_SUITE=offline` runs only checks that need no harness binary and no
network (descriptor contract, argv chokepoint, stream-parser fixtures, the
compareTrees negative control, and all 9 phase2a HTTP checks, which mock the
turn). It prints a banner naming every check it skipped and stating that
**containment is not verified**. Exit 0 means the checks it ran passed, not
that the harness is contained.

`node tests/guards.mjs` is the static belt: no login-shell spawn, no harness
spawn outside `spawnContained`, non-empty `containment`, `--tools` is the
allowlist. Runs in CI and locally.

Live checks are variance-prone. Grok first token is ~39s; a realistic edit
turn ranged 21–133s. An occasional red is not necessarily a regression —
timeouts and auth blips fail closed, which is the point.

The suite is built so it cannot pass vacuously: a negative control proves
`compareTrees` can see a mutation; write-demand probes assert the turn
actually succeeded (exit 0, non-empty reply) and that write tools were
absent; if no harness is detected the live suite **fails** rather than skip
("a skipped containment test would pass vacuously").

### Type check

The app runs directly as JavaScript. Only contributors running the type check
need the compiler and Node 20 declarations. The private package in `typecheck/`
pins both and stays out of the published package. To run the same check as CI,
use these commands from the repository root.

    npm ci --prefix typecheck --ignore-scripts
    npm run --prefix typecheck typecheck

TypeScript checks `lib/models.js` using its JSDoc types and emits no files.
The compile-only caller in `typecheck/models-consumer.mts` checks the maps in
`models.default.json` and both outcomes of a model lookup. Its
`@ts-expect-error` lines fail the check if a bad call becomes valid.
Production callers such as `lib/roles.js` and `bin/model-id.mjs` remain unchecked.

To extend coverage, add the module and its compile-only caller to `files` in
`tsconfig.json`. TypeScript follows imports, so include the module's dependencies
in the estimate. Keep runtime validation for data read from disk.

Even a comment change to `lib/models.js` triggers the usual `acs install-model-id`
reminder on update.

## Usage tracking

Five spawn sites exist in this repo and `tests/guards.mjs` pins every one:

| Site | May spawn | Pinned to |
|---|---|---|
| `lib/harness.js` `spawnContained` | claude, grok | containment allowlist and a pre-spawn clearance, or it refuses |
| `lib/harness.js` `inspectGrok` | the detected `grok` | argv `['inspect', '--json']` — discovery only, no session |
| `lib/usage/refresh.js` | `process.execPath` | argv `[CLI, '--json']` |
| `lib/usage/connect.js` | the detected `codex` | argv `['login']` / `['login','status']` |
| `lib/usage/grok-billing.js` | the detected `grok` | argv `['agent','stdio']` |

The last two spawn a harness binary, which guard `b` otherwise bans. They are
allowed because neither can run a model turn — but note **pinning argv is not
enough on its own**, and a review found exactly that gap:

- `grok agent stdio` opens a JSON-RPC endpoint. With identical argv, sending
  `session/new` plus a prompt is an uncontained turn. **Guard `e`** pins the
  methods that module may send to `initialize` and `_x.ai/billing`, and rejects
  a method built from a variable.
- `refresh.js` spawns `process.execPath`, so the containment is entirely in
  *which script* it runs. Guard `e` pins `CLI` to a literal
  `path.join(HERE, '..', '..', 'bin', 'usage.mjs')`.
- `bin/` is scanned by the spawn guards. It was not, and it is shipped code the
  studio executes.

Prove the guards still bite before trusting them — each of these must fail
`node tests/guards.mjs`: swapping `_x.ai/billing` for `session/new`; making the
method a variable; pointing `CLI` at another path; adding `'-p'` to the login
argv; adding a harness spawn to `bin/`.

**The studio process must never read a credential.** Codex is credential-free
and refreshed live; Claude and Grok are taken by the CLI child process, which
writes `~/.agent-config-studio/usage-snapshot.json`. If you find yourself adding
a credential read to `server.js` or a `lib/usage` module the server imports
directly, that is the line being crossed.

**Live readings drift.** Codex reports quota only on a turn, so an idle seat's
number is legitimately hours old — the panel says how old. Claude's endpoint is
undocumented and can change shape without notice; a 200 carrying no recognisable
`limits[]` is reported as broken rather than as an empty gauge.

## Codex seats and account attribution

Codex records **no account identity** in its rollout logs, so a home whose
credentials change cannot be told apart from one that did not. Three rules
follow, and each exists because it was measured failing:

- **A reading written before the current login is ignored.** After re-authing a
  seat, the previous account's rollouts are still on disk and would be reported
  as the new account's quota.
- **A session that STARTED before the current login is excluded entirely.** An
  interactive session holds the credentials it began with, so one left open
  across a re-auth keeps writing the old account's quota with timestamps newer
  than the login. Filtering events by time does not catch this; the session has
  to go. Symptom: the seat "resets back" to the old account on every refresh.
- **Two seats on one account are detected and the staler one is demoted**
  (`lib/usage/identity.js`, fingerprints only — see the spawn table above).
  Undetected, the staler reading wins the routing line and sends work to a pool
  that is already exhausted.

**Quota ages out.** Codex writes quota only when a turn runs, so an idle seat
reports the last turn's numbers. A window whose `resets_at` has passed, or whose
reading is older than the window itself, is dropped — reporting a percentage for
a window that no longer exists is how the panel claimed 100% of a 5h limit that
had reset hours earlier and was actually 8%. Beyond `STALE_AFTER_MS` (1h) a
reading is shown but never ranked: window anchors move, so a weekly reading can
belong to a replaced window while its stored `resets_at` is still in the future.
Refresh cannot fix this — only running a turn on that seat records new quota.

## Releasing

Releases go to npm through trusted publishing (`.github/workflows/publish.yml`), so no npm token exists anywhere.

1. Bump `version` in `package.json` in a PR, and merge it.
2. Tag the merged commit and push the tag: `git tag v1.2.3 origin/main && git push origin v1.2.3`.
3. The Publish workflow checks that the tag matches `package.json` and that the commit is on main. It then packs the tarball, runs `tests/package.mjs` against it, and stages that same tarball with `npm stage publish`.
4. Approve the staged release on npmjs.com, or with `npm stage list` then `npm stage approve <id>`, confirming with 2FA. Nothing is public until you approve it.

npm's trusted-publisher settings must name this repository and the workflow file `publish.yml` exactly. Allow `npm stage publish` only, so every release goes through approval. A prerelease version (`1.2.0-beta.1`) is staged under the `next` dist-tag, never `latest`. A version lower than the newest stable release is refused by npm unless it gets its own tag, which this workflow does not do.

## Roles and flavor (`model-id --role`, `--flavor`)

Roles and flavor live in `lib/roles.default.json` and
`~/.agent-config-studio/roles.json`, read by `lib/roles.js`. That is a file
pair apart from `models.json` on purpose: a resolver installed before roles
never reads it, so new data cannot break it.

- Shipped roles are suggestions: a role resolves only from the user file. No
  file, or a version 2 file without the role, means unset (`loaded.unset`);
  `resolveRole` refuses with `unsetText`, the one line naming `acs packs
  install <pack> --set-role`. A version 1 file (`isLegacy`) keeps the old
  merge until `acs packs install`/`update` runs the `adopt-roles` op
  (`legacyFill` → `adoptShippedRoles`, through `writeRoles`), skipped while
  the installed resolver is stale. Every new file the studio writes is
  version 2, and `writeRoles` refuses a version 2 document while the
  installed resolver is stale (older resolvers refuse version 2 outright).

- `model-id --role <name>` → `family=… id=… effort=… alt=…` (`--json` for the
  whole entry with per-field provenance). `--flavor <family>` → plain text.
  `--roles` lists every role; `--table` stays byte-identical (families only).
- The role flags exit **2** on any failure (unknown role or family, invalid
  `roles.json`, a malformed id anywhere in the role's `use` list or alt).
  `--role` still prints `MODEL-ID-UNRESOLVED-<name>` for every value. Family
  calls keep exit 1, byte for byte (`tests/roles.mjs` compares against the
  pre-roles resolver in `tests/fixtures/pre-roles-resolver/`).
- Per-model effort: a `use` or `alt` entry may be `{family, effort}` (both
  keys, nothing else). Effort resolves member → role → family flavor → empty.
  `--role --json` (and each role in `--roles --json`) carries `members` and
  `altMember` (`{family, id, effort, source}`) **only when that role gives a
  model an effort of its own**, so the golden captures stay byte-identical.
  Consumers prefer `members` when present and otherwise fall back to
  `use`/`ids` plus `--flavor <family>` effort (or the role's `effort`).
  `writeRoles` refuses a document with any object member (409, "per-model
  effort") while the installed resolver is stale, as it does for `avoid`.
- Families added by the sync live in `~/.agent-config-studio/families.json`
  (`lib/models.js` merges them, checking each entry on its own and hiding an
  unusable one with its reason). `check()` in `lib/models-panel.js` syncs at
  start and on Check now; a failing sync is reported on the Models page and
  does not fail the check. `commitFamilies` plans, awaits the history baseline,
  plans again, then edits and renames with no await between. `writeRoles`
  re-validates families right before its rename. `acs install-model-id` copies
  `lib/models.js` with `lib/roles.js`, and the Roles panel calls the install
  stale when either differs.
- `bin/model-id.mjs` imports `lib/roles.js` only when a role flag asks. An
  installed copy that lacks it (or `lib/roles.default.json`) still resolves
  families and answers role flags with "run: acs install-model-id". A
  `roles.json` whose `version` is newer than the resolver knows says the same.
  A copy installed before this change has no role flags at all: it answers
  `--role` with its old usage error, exit 1, and `acs` names it as older than
  the package on start.
- Writes go through `lib/roles-panel.js` `writeRoles` only. The
  compare-and-rename runs one at a time in this process (direct edits and
  Accept share the queue); history's baseline and record run outside it, so a
  hung git call (killed by `lib/history.js` after 30 s, returned as a warning)
  never holds later saves. The fixed path, no
  symlink at the file or its folder, an exclusively created temp file. The
  studio folder is pinned by dev/ino; right before the rename, synchronously
  with no await in between, the folder must still be that one, the file not a
  link, and its bytes still the sha256 base (409 otherwise). Node has no
  renameat, so the residual is the syscall gap between the last lstat and
  rename(2). History failures are returned as `warnings`.
- Describe (`lib/describe.js`): one run server-wide (409 for a second; any
  setup failure frees the slot), Cancel kills the process group, 4000
  characters in, a 64 KB reply cap by any output path (deltas, a result
  event, an event still arriving, or a last line with no newline;
  `runContained` `maxTextBytes`, killed the moment it is passed), 120 s, proposals kept 10
  minutes under a random id; Accept writes exactly the stored bytes.

## Loop report

Run `node tools/loop-report.mjs --since 14d` for a read-only summary by branch.
Add `--json` for structured output. Build totals include a breakdown by goal when supplied.
Review time includes fix checks. The latest real merge outcome uses the branch or
a unique match between the merge tip and a build, review or close. Unmatched tips
appear under `(unknown)`. Field reports count only explicit re-asks. Use `/flag review`
for 30-day totals by cause. Older reports have unknown cause and re-ask status.

The Claude transcript phrase scan undercounts corrections and can match unrelated
messages. Inspect the file and line before drawing conclusions. Instruction changes
older than 14 days without a **Result** appear regardless of the log window.
Use `--log-dir` for the review log folder or override individual sources with
`--build-log`, `--review-log`, `--merge-log`, `--field-reports`, `--projects` and `--changelog`.
Defaults follow the build log location, ACS field reports and instruction changelog,
and `~/.claude/projects`.

## ask-model (`tools/ask-model.mjs`)

- It lives in `tools/`, not `bin/`: it spawns claude, codex and grok, and
  `tests/guards.mjs` allows no harness spawn in `bin/` or `lib/` outside
  `spawnContained`. The studio never runs it.
- `model-id --install` imports it and calls its `install()`, which copies it
  to `resolver/bin/ask-model.mjs` (so `../lib/` is the resolver's), writes
  `~/.agent-config-studio/bin/ask-model` pinned to the installing node, and
  links `~/.local/bin/ask-model`. `acs` names the copy as stale when it
  differs from `tools/ask-model.mjs`.
- The argv per CLI is the advisor skill's and the review runtime's: claude
  with `--tools` and `--strict-mcp-config` and its prompt on stdin (cmux's
  claude shim refuses an argument over 122,880 bytes), codex `exec --sandbox
  read-only` with stdin from /dev/null, grok with the review runtime's tool and MCP
  flags plus `--output-format json` (and `--allow Bash` under
  `--investigate`: headless grok refuses an unapproved call and still exits
  0). Proof: `modelUsage` must hold the resolved id, for claude and grok;
  codex has none.
- Agy's `--print-timeout` is `--timeout-min <N>` minutes, else
  `ASK_MODEL_AGY_TIMEOUT_MIN` (empty counts as unset; the flag wins), else 30.
  N is a whole number from 1 to 153722867 (Go's duration limit); anything else,
  or the flag on a family agy does not run, or with `--record-build`, exits 64.
  A bad env value is ignored on codex, claude and grok calls. A call is called
  timed out only when it failed and agy's own marker is there (a stderr line
  starting `[agy] print timeout after`, or `finished_reason` `print_timeout`
  on the result event): exit 4, `agy stopped at its N-minute limit
  (--timeout-min to raise it)` (`agy builder stopped...` for `--build`, with
  the inspect-the-worktree sentence), and `--json` gets `timedOut: true`.
  Exit 3 alone is not a timeout, since agy also exits 3 for model errors such
  as `DEADLINE_EXCEEDED`, which keep their messages. A failed `--build` (exit
  nonzero, or exit 0 without a successful result) adds `: AGY_ERROR <CODE> (code N)`
  to its message, from agy's last stderr line that is exactly `AGY_ERROR: {json}`:
  `status`, else `short_error`, only when it is a bare code (uppercase letters,
  digits, `_`, at most 64), and `(code N)` only for an integer `error_code` of
  0 to 99999. Nothing else of agy's output is shown, and with no such line the
  message is unchanged. `build-log.jsonl` does not
  carry `timedOut`. `review.mjs` keeps its own fixed 60-minute agy limit.
- `--build` runs its codex or agy child with `ACS_BUILDER=1`, and `--json` carries
  `build.git` (HEAD before and after, commits, files, uncommitted work, read by
  confined git so nothing the builder wrote to `.git` is run) and, for an empty
  answer, `build.answerMissing`; `docs/neon-builder.md` has the shape. Under
  `ACS_BUILDER`, ask-model exits 4 before doing anything (`--help` aside) and
  `review.mjs` stops in every mode but `--gate`, the pre-push hook's check, and
  `--supports`, which answers before the guard and runs nothing. It
  is a nudge for a builder that forgot its brief: the builder can unset it.
- `--build` records builder wall time as `durationMs`. For `--record-build`, supply
  `--duration-ms <n>` when measured. Missing times count as untimed. Both modes
  accept `--goal <text>` and `--stage phase|fix|polish|resume` for the log.
- Every `--build` whose child started also appends one line to `build-log.jsonl`,
  in the folder the review log resolves to (family, model, effort, route, cwd,
  branch, brief hash, exit code, `completed`, `build.git`), so real builds can
  feed evals; nothing gates on it. A failed append warns on stderr and changes
  neither exit code nor stdout. `--record-build --family <f> --cwd <worktree>
  --head-before <sha> --prompt-file <brief>` appends the same line, with route
  `native-subagent`, for a builder that ran as a native subagent; it runs no
  model, is refused under `ACS_BUILDER`, and without `--outcome` leaves
  `completed` and `exitCode` null. Review, fix-check and slice records in the
  review log carry `author`, the resolved `REVIEW_AUTHOR` (empty when unset).
- The `--investigate` shell is sandboxed per CLI. claude gets
  `--settings` with `CLAUDE_SANDBOX` (sandbox on, `failIfUnavailable`, no
  unsandboxed commands, `allowedDomains: []` with `strictAllowlist`) and
  `--setting-sources=`, the empty list, where other calls pass
  `--setting-sources user`: array settings merge across sources, so a user
  `allowedDomains`, `WebFetch(domain:…)` grant or `excludedCommands` entry
  would reopen the sandbox. Managed settings still load: `--setting-sources`
  does not cover them. grok gets `--sandbox strict`. `sandboxProblem`
  refuses first (exit 4, no CLI run): claude or grok on any platform but
  macOS and Linux (codex is never refused; it keeps its read-only sandbox);
  grok on macOS, where its sandbox leaves a command's network open; grok on
  Linux unless `/sys/kernel/security/lsm` lists `landlock`, since a built-in
  profile that fails to apply runs unenforced with only a warning. codex
  keeps its read-only sandbox. `--json` carries `shellSandbox`
  (`SHELL_SANDBOX[vendor]`).
- `--x-search` (grok only) drops `--tools` and `--disable-web-search`:
  grok's `--tools` ignores the X tool names, and the X tools come with web
  search. Instead `--disallowed-tools` lists every other built-in
  (`GROK_X_DENY`), `--deny` rules refuse MCPTool, Bash, Read, Edit, Write,
  Grep, Glob and WebFetch over any allow grant, and the turn cap is 8. The
  list was taken from grok 1.0.92, so any other version `grok inspect`
  reports exits 4: re-check `GROK_X_DENY` against the new grok before
  bumping `GROK_X_VERSION`. `open_page` and `open_page_with_find` cannot be
  disallowed by name. Each run is checked after the run against grok's
  session record (`grokXRecord`, the session folder `grokBuildProof`
  reads). It must hold a complete X-only conversation:
  `tool_definitions.json` is `[]`; `chat_history.jsonl` holds only system,
  user, reasoning, assistant and `backend_tool_call` lines, each call one of
  the four X tools, and ends with an assistant line; every call in
  `updates.jsonl` (where compaction can leave a call alone) is an X search;
  neither `updates.jsonl` nor `events.jsonl` names another tool; and
  `signals.json` lists only `x_search` as used. A file missing or
  unreadable, any other record, or none (grok's daemon route keeps its
  sessions elsewhere), exits 4 with no answer. The
  check refuses the answer; it undoes nothing the run did. The leader-mode,
  hook-folder and MCP checks run as for every grok call.
- Codex has no strict-MCP flag, and `-c mcp_servers={}` is merged, not a
  replacement. So `codex mcp list --json` in the call's folder names the
  servers (project ones included), one inline-table `-c` sets each
  `enabled=false` (a dotted path cannot quote names with `.`, `:`, `@`, `/`),
  and a second `mcp list` under it must show all disabled, or codex is not
  run (exit 4). Checked on codex-cli 0.160.0 with a temp `CODEX_HOME`, a stub
  server that leaves a marker, and a dead local model provider: `exec`
  launched it without the override and not with it.
- A server a codex plugin provides (the computer-use plugin's `cua_repl`) is
  listed by `mcp list` but has no `mcp_servers` entry: the override gives it
  one with no transport, and codex refuses the whole config (`invalid
  transport in mcp_servers.<name>`). When that check fails, `mcp list` runs
  again with `-c features.plugins=false` (what `codex --disable plugins`
  sets; `mcp list` reports no plugin of a server, and `codex plugin list`
  goes to the network). The servers that left with the plugins are the
  plugins'; the override covers the rest, and the last `mcp list`, under both
  overrides, must show every server disabled. When no server leaves, the
  first error stands. Checked on codex-cli 0.160.0 the same way, with a stub
  plugin from a local marketplace: without overrides `exec` started both
  servers within 0.1 s; the old override exits 4 without running `exec`; the
  new overrides run `exec`, codex accepts the config, and in 30 s neither
  server leaves a marker.
- grok has no flag that keeps a configured MCP server from starting
  (`--deny MCPTool` only refuses its tools). So before each grok call,
  `grok inspect --json` runs in the call's folder with
  `GROK_CLAUDE_MCPS_ENABLED=0` and `GROK_CURSOR_MCPS_ENABLED=0`, the same env
  the call gets. Any server neither disabled nor `compatibilityStatus:
  "disabled"`, or an enabled plugin whose `provides.mcpServers` is above 0,
  refuses the call (exit 4, each named, with `grok mcp disable <name>` /
  `grok plugin disable <name>`). The parse is lib/containment.js
  `grokMcpFromInspect`'s, copied so the file stands alone: output of any
  other shape is an error, never "no servers".
- `--investigate` compares `git status --porcelain=v2` plus each listed
  file's mode, size, mtime and ctime, before and after, so a write or chmod
  to an already-dirty file shows. It also records HEAD (`git rev-parse` for
  the commit, `git symbolic-ref` for the branch, or "detached"), so a
  checkout or branch switch that leaves the status as it was still exits 5,
  reported as `HEAD <commit> (<branch>) → <commit> (<branch>)`. It never
  reverts.
- The sandboxed shell can still write the work tree, so the before-snapshot
  pins the repository. `locateRepo` runs the caller's git once, before the
  call (`rev-parse` for the work tree root, git dir, common dir and object
  format; `config --get core.excludesFile`), and copies the ignore rules
  into one file, the global excludes first and `info/exclude` after, so
  `info/exclude` wins as it does in git. `guardFiles` lists the
  work tree's `.git`, the git dir's `commondir`, `config` and
  `config.worktree` in the git dir and common dir, and every file those
  include (`include.path`, and `includeIf.*.path` whatever its condition,
  followed up to 10 deep);
  `gitGuard` records each as missing, a dir, its sha256, or a symlink's
  target with the target's sha256. The after-snapshot checks those first; a
  change is exit 5 naming each file, and git is not run.
- Every snapshot reads through `confinedGit`: `GIT_DIR` and
  `GIT_COMMON_DIR` are a fresh temp folder holding a config `ask-model`
  writes (`core.fsmonitor=false`, `untrackedCache=false`, `excludesFile` and
  `attributesFile` `/dev/null`, `objectFormat` for sha256), a copy of HEAD,
  links to `refs`, `packed-refs` and any `sharedindex.*`, and the copied
  ignore rules; `GIT_INDEX_FILE` and `GIT_OBJECT_DIRECTORY` are the
  repository's; `GIT_WORK_TREE` the pinned root; `GIT_CONFIG_NOSYSTEM`,
  `GIT_CONFIG_GLOBAL=/dev/null`, `GIT_ATTR_NOSYSTEM`; no other `GIT_*`
  variable is inherited. So no config the repository or the shell can write
  is read, and a `.gitattributes` naming a filter finds none defined. A
  repository keeping its refs in reftable is refused (exit 4) rather than
  read with the wrong HEAD.
- `status --ignore-submodules=all` spawns no submodule git. Instead
  `ls-files --stage` gives each submodule entry (its commit in the index is
  compared too, every stage of a conflicted one), and each one checked out
  before the call is pinned like the top repository and read by its own
  confined git, its paths and HEAD
  reported under its path (`sub/file`, `sub: HEAD a → b`). One not checked
  out is compared by its folder listing. `locateRepo` finds a submodule
  with the caller's env minus `localEnv`'s list (`rev-parse
  --local-env-vars`, or a fixed copy of it if that call fails), so a
  `GIT_DIR` meant for the superproject does not answer for it.
  `GIT_CONFIG_PARAMETERS` and `GIT_CONFIG_COUNT` stay, as git keeps them
  for a submodule, so a caller's `git -c` or env-only settings apply there.
- Tests: `tests/ask-model.mjs` (stub CLIs on PATH, temp HOME).

## Model guide block (`lib/model-guide.js`)

- The block is rendered by `guideText` in `lib/roles.js` (pure, id-free, 8 KB
  cap; it refuses rather than escapes text holding `<!--`, `-->` or
  `acs:model-guide`, and refuses while the roles are invalid).
  `model-id --roles` is unchanged.
- Built-in guide targets are `claude`, `codex`, `grok` and `agy`. Cursor gets
  Claude's guide through its session hook. Targets resolve server-side from
  the harness homes in `lib/paths.js`.
  Reads go through `openUserFile` (1 MB cap, hard links refused); a file that
  is not UTF-8 is never edited. Bytes outside the block are copied from the
  file's buffer. `sep=` in the start marker records the newlines ACS added, so
  remove gives back the original bytes, also after a restart.
- Any line containing `acs:model-guide` is a marker and must match the grammar
  exactly; otherwise the file is `malformed` and every action is refused with
  the line numbers. install: absent; update: stale or edited; remove: current,
  stale, edited, or an intact block while the roles are invalid.
- Accept: the proposal (random id, 10 minutes, at most 3 live per target) holds
  the real path, (dev, ino) and the raw-bytes sha256. Per real path, one at a
  time: re-resolve, `recordBaseline` (skipped for a new file), then
  synchronously re-resolve, re-read and compare identity and bytes, and write
  through a descriptor opened with O_NOFOLLOW and checked by fstat (or `wx`
  for a new file) — no await between the compare and the write. History
  records the accepted bytes (`history.record(…, { content })`, never a later
  re-read) under the real path, the one the registry and snapshots use; its
  failures come back as `warnings`. A proposal whose result would pass the
  1 MB cap is refused (413).
- `model-id --roles`, `--role` and `--flavor` are pinned to 939c6fd's output
  by `tests/fixtures/model-id-golden/cases.json`, over frozen data in the same
  folder; regenerate it only with that commit's resolver.
- Tests: `tests/model-guide.mjs` (in-process), `tests/model-guide-routes.mjs`
  (server, temp HOME), `tests/model-guide-ui.mjs` (VM).

## Agreement block (`lib/spread.js`, `lib/model-guide.js`)

- `GET /api/agreement` reports each harness's status. The `propose`, `accept`
  and `reject` POST routes use the guide's proposal store and same-origin checks.
  Proposals contain the reviewed file bytes, and Accept rechecks the target and
  applicable file-size limit. An intervening change to the source makes the
  accepted snapshot stale on the next status read.
- The source is `~/.claude/CLAUDE.md`. The `acs:agreement` body adds a fixed
  lead-in ahead of the source with the guide and pack blocks cut. The hash covers
  the body including its original line endings. The newline immediately before
  the closing marker frames the body, including a source with no final newline.
- Codex shares its `AGENTS.md` across the guide and agreement. Antigravity uses
  `AGENTS.md` for the agreement and `GEMINI.md` for the guide and review gate.
  `limitHarnessFor` applies Antigravity's 24,000-byte cap to both paths and their
  aliases. Agreement refusals also report the three largest named sections by
  UTF-8 byte count. Codex has the standard ACS 1 MB cap.
- `tests/spread.mjs` runs the transform, routes and Models interaction with a
  decoy home.

## Audit (`lib/audit.js`, `lib/proposals.js`)

- `lib/proposals.js` is the propose/accept core shared with the model guide:
  a proposal store (random id, TTL, per-target cap), one accept at a time per
  real path, the synchronous re-check (real path, (dev, ino), raw-bytes
  sha256) and the in-place write. `writeInPlace` keeps the preimage, treats a
  write that makes no progress as an error, re-reads the result, and on any
  failure writes the preimage back and says whether that worked.
- `lib/audit.js` walks the physical files itself (no `listSkills`, no Context
  collapse), bounded while it walks (depth 6 from each inventory root, a
  skill's own folders included; 2000 files; 1 MB per file and 32 MB in all,
  counted on the bytes actually read) and reports what it cut. Shell
  quoting is carried across lines, and a quoted here-document's body is
  literal: no substitution fix there. Skill files are read with
  `readInSkill`, everything else with `openUserFile`. A file's class comes
  from its real path — vendor > plugin > read root > synced > user — and is
  computed again at propose and at accept, the strictest winning.
- Findings carry a 16-hex id: a hash of rule, file ref, line text, which copy
  of that line, and which occurrence on it. File refs are opaque; responses
  carry `~`-relative or `<root label>/…` display paths only.
- Results are cached for 60 s and shared by concurrent requests; an accept, a
  dismissal or a roots change drops the cache, and `GET /api/audit/summary`
  then reports the last run as stale.
- Real-machine check, read-only, not in `./verify.sh`:
  `node tests/audit-real-run.mjs [--vendor] [--clean <word>,…]` runs two passes
  and fails if any scanned file's ctime moved during the first or its hash
  changed across the second.
- Tests: `tests/audit.mjs` (in-process), `tests/audit-routes.mjs` (server,
  temp HOME). Guard i in `tests/guards.mjs` keeps `child_process` out of both
  modules. No page in the studio calls the audit routes at present.

## Troubleshooting

- **Grok is slow.** First token ~39s is normal. Total can hit 133s. The UI
  timer starts on submit, not on first delta.
- **`codex` / `grok` on PATH is a cmux shim.** Detection rejects it. Install
  the real binary (`~/.grok/bin/grok`, `~/.local/bin/claude`, …).
- **MCP transport warnings on stderr** are noise. They are not treated as
  failure; both CLIs emit them on a good turn.
- **HTTP 409 on chat** means a session id was sent with the wrong harness.
  Sessions are bound server-side. Start a new thread or switch back.

## Known residuals

- Grok has no session flag to skip loading MCP servers, so Grok Assist is
  refused before the spawn whenever `grok inspect` reports one. A server added
  in the milliseconds between that check and the spawn is caught only by the
  init gate, after grok has started it.
- The uncontained-probe guard in the live suite checks cwd. It cannot stop a
  write to an absolute path outside the fixture. Only an OS-level sandbox
  would, and that is not available here.
- ask-model's `--investigate` guard does not fingerprint `.git/hooks`, and
  a skip-worktree or assume-unchanged bit the shell sets in the index hides
  later edits to that file from `git status`.
- ask-model's `--investigate` change check misses a new untracked
  `.gitignore` that ignores itself: neither it nor the new files it
  ignores show.
- ask-model's confined git dir is a fresh folder under the system temp
  folder, which the sandboxed shell can also write, so a process the call
  leaves running could write into it before the after-call git reads it.
- No Codex adapter yet. The contract is ready (`streams: false`, buffered
  `decode.parse`, resume as `{kind:'subcommand', argv}`).

## Closing a reviewed branch

Use the installed `~/.agent-config-studio/review-gate/review.mjs`.
Run `--lane-json` for the lane and its reasons before review. An explicit
`--lane medium` or `--lane high` raises the lane on the review record.

Default lane subjects match a whole folder name or filename stem, such
as `payments/` or `auth.ts`. A configured `lanePaths` folder (a directory
segment or a glob ending in `/*` or `/**`) skips docs, tests and static
assets. Explicit file matches, agent instructions, `.github/**` and
`packs/review-gate/runtime/**` stay HIGH. Independent `riskPaths` and
always-human matches still force HIGH, including the default `*auth*`
risk pattern on a folder such as `(authed)`.

The builder commits affected docs and comments with the build, in their
own commit. When the orchestrator calls a context pass, it runs before
review. Commit the fix round, run its fix check and close once at the tip.
Pass explicit intent and the plan when available to reviews, slices and fix checks. Defer fix-check
findings with reasons. A HIGH introduced by a fix gets one more look
under code-review rule 3.

For a writer commit, run `context-pass.mjs --check-commit HEAD --brief <file>`.
When the scanner cannot map a file, the checker compares the remaining
text after removing verified whole-line comments. For ambiguous multiline
JavaScript it uses Node's syntax check without executing the source.
Python files with multiline strings need `python3` for isolated tokenization.
If verification fails, leave those edits as proposals. Generated blocks
stay protected and the refusal names the block. The checker exempts
`builds/<slug>/docs-table.json` from code checks. The PR helper validates
the table's rows.

Use `--test-cmd "<targeted command>"` at every close. At HIGH the close
records the operator's `fullSuite` home-config setting (`"ci"`: this
repo's CI runs the full suite) or "not configured", and `--summary`
prints it with the test command. The close names a security pass still
owed if the final diff raised the lane. The close's ordinary
`--no-tests` option still records why tests did not run and produces a
HIGH merge tier.

The PR body includes the exact **Deferred findings** heading and scores,
the reviewer and security lines, visible unmet criteria and all changed
existing test paths. With no review record, put `No review record.` under that heading. Its other sections can follow the author's style.
