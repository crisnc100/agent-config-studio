# Harness section and paired instruction comparison

**Outcome.** A Harness section in ACS shows the current harness (roles, workflow, effective instructions, sources, evidence, scenarios, past results), and lets the operator change one instruction, run up to five historical scenarios against both versions, and explain from paired evidence whether the change improved anything.

**Shape.** One PR from `origin/main` 6e6a1b3f on `co/harness-comparison-ui-evals`, built in two phases with a checkpoint review after phase 1. One PR because phase 2 reads phase 1's data contract (scenario inventory, instruction sources, storage) and the operator approved one integrated PR.

## Decisions (owner)

- **D1** "yes lets do that, lets start with both phases but dont over engineer it. Use opus again."
- **D2** "the ui it can help visualize of our current harness, plus see the evals and if we mke changes, eventually having to compare from the results and automated checks, etc… to see improvement or not but it has to be a mix of determisirc with intelligence."
- **D3** Milestone: "Can we change one instruction, run five historical scenarios against both versions, and confidently explain whether the change improved anything?"
- **D4** Clean user language about outcomes; avoid jargon.
- **D5** (architect brief) No automation, new framework, generic platform, database, new agent roles or global edits. No changes to installed system or global instructions. Private local scenarios, logs and machine paths stay out of commits and the PR body. No paid evaluation, browser E2E, heavy runs or hosting without asking the architect.
- **D6** (architect brief) The historical contract is outdated; never grade current behavior solely on it. Use the local benchmark as read-only data; no copying its runner, no running its scripts, no hardcoded personal paths, no assumption every machine has it.

## Agent defaults (orchestrator choices, changeable)

- **A1 Nav.** One sidebar item "Harness" (`#harness`), last in the main list after Packs. The two tests that pin the sidebar list change in their own commit.
- **A2 API.** `GET /api/harness` returns the whole overview as JSON (the same data the page renders; agents use it too). Phase 2 adds scenario-folder, preview, start, cancel, list and read routes under `/api/harness/...`. Every non-GET route uses `requireStrict` and `objectBody`.
- **A3 Storage.** ACS's own folder only: `~/.agent-config-studio/harness/config.json` (scenario folders) and `~/.agent-config-studio/harness/comparisons/<id>/` (one folder per comparison: `comparison.json`, each side's output per scenario in its own file, judge result per scenario). No database. Outputs are never reused across comparisons.
- **A4 Evidence.** `tools/loop-report.mjs` gains an importable function used by both its CLI (output unchanged) and the overview. The app never scans session transcripts; the overview says that part stays in the CLI.
- **A5 Model calls.** Through the existing contained runner (`runContained`), in an isolated mode: no tools, no MCP, no user/project/local settings or CLAUDE.md (`--setting-sources=`), no saved session (`--no-session-persistence`). Writer: a family the operator picks among those a detected contained harness can run (Claude families today), with an effort from the fixed list; both sides use the same. Judge: chosen by the server, a different family from the writer, from the `judge` role first, then `reviewer`, then `second-opinion`, among runnable families; shown in the preview. Codex and Gemini families are not offered (named as a limit).
- **A6 Context.** The writer gets the scenario's request and its context files' contents at `baseSha`, read through a small git helper in `lib/worktree.js` (the existing git spawn site). Answer files and the answer key never reach the writer. Caps of 400 KB per file and 800 KB per scenario (real scenarios reach ~680 KB and their keys point deep into a ~360 KB file); truncation is marked in the prompt and shown in the UI. Both sides get the identical context text.
- **A7 Checks.** Deterministic: the answer key's `patterns`, `paths` and `tests` lines, reimplemented in ACS; other rule types show as "not checked here"; all labeled as written for an older instruction version. Judgment: one blind judge call per scenario (sides shown as X/Y in a random order that is recorded) returning, per side, whether it follows its own instructions (compliance, with the rule missed) and whether each `output` judge line of the key is met, plus which brief better serves the request, why, and confidence. Per scenario the UI shows each part side by side and a plain verdict (better, worse, mixed, no clear difference, error) from a documented rule that uses expected points, instruction compliance and the judge's preference; the older answer-key checks are always shown and never decide, with a note when they are the only difference or point the other way (D6; changed after the PR review); the summary counts scenarios per verdict. No single score.
- **A8 Bounds.** At most five scenarios; one comparison running at a time; calls = 2 per scenario + 1 judge per scenario; per-call timeout and output cap; at most two calls in flight; cancel stops all. Start requires the preview's token, which binds scenarios, model, effort, judge and both instruction hashes; a mismatch or an expired token refuses.
- **A9 Instruction under test.** A choice among server-known sources: the Claude global instructions file and, when installed, the build skill. The candidate is the full edited text from the page (size-capped), shown as a diff against current, never written anywhere but the comparison folder. Each side records its text's sha256; start refuses when the current file changed since the preview.
- **A10 Scenario folders.** None by default except `~/.agent-config-studio/harness/scenarios/`. The operator adds a folder from the page (absolute, existing, not a denied or credential path, holding at least one `<id>/situation.json` + `key.json`). Only `situation.json` and `key.json` are read there; `repo` must be a git repository and `baseSha` hex; context paths are literal repo-relative paths.

## Builder

Record (from the architect's pick, operator mandates Opus):
`{"family":"opus","id":"claude-opus-5-5","effort":"medium","mode":"random","selectedBy":"design","reason":"configured preference for new visual design","operatorNamed":false}`. Frame: `NEW_VISUAL_DESIGN=true`. Exclusions: none. Route: T3 app delegate (claudeAgent, claude-opus-5-5, effort medium), shared worktree.

Dedicated Grade: **no**. No data loss or irreversible action (writes only inside ACS's own new folder; projects are read-only); security properties are checkable with stub tests and get the review gate's security pass.

## Phases

### Phase 1: Harness overview
Steps: overview data module + `GET /api/harness`; loop-report function; Harness view (roles and workflow, instructions and sources, evidence, scenarios and past results) with honest empty and unknown states; nav item; tests.

### Phase 2: Paired comparison
Steps: scenario discovery and folder setting; git context helper; prompt, deterministic checks and judge parsing; runner with preview, start, cancel, history; comparison UI (choose scenarios, instruction source, edit with diff, model and effort, preview, start, progress, results, both responses, past comparisons); tests with stub runners and isolated homes.

## Acceptance criteria

Each criterion: source, expected result, how verified.

| ID | Source | Expected | Verified by |
|---|---|---|---|
| C1 | D2, A1 | One "Harness" sidebar item opens `#harness`; the page shows roles and workflow, instructions and sources, evidence, scenarios | UI test (fake DOM) + nav tests |
| C2 | D2, A2 | `GET /api/harness` returns the same sections as JSON, read-only | route test in isolated HOME |
| C3 | brief | Instruction files per harness show path, exists, size, modified; packs show installed version vs editable source; unknowns say "unknown"/"not found" | lib unit test with fixture home |
| C4 | A4 | Evidence shows counts from the logs for the last 14 days and instruction check-backs; never transcript text; missing logs show an empty state | unit test; `tests/loop-report.mjs` unchanged and passing |
| C5 | D3, A10 | Scenario inventory lists comparable scenarios from configured folders, and counts other cases it cannot compare; none configured → clear empty state | route test with fixture folder; empty-home test |
| C6 | D3, A8 | Comparison accepts 1–5 scenarios, refuses 0 or 6+, unknown IDs, and client-sent paths | route test |
| C7 | A8 | Preview lists every call (writer ×2 per scenario, judge ×1), models, effort, prompt sizes; nothing runs before an explicit start with a matching token | route test with a stub runner that counts calls |
| C8 | A5, A9 | Both sides use the same model, effort, scenario and context; only the instruction text differs; each side's text hash is recorded; current text change after preview refuses start | unit test on prompt building + route test |
| C9 | A7, D2 | Per scenario: deterministic checks side by side, judge compliance and outcome side by side, plain verdict, errors; summary counts; no single score | unit test on verdict rule; UI test |
| C10 | brief | Both actual responses readable; past comparisons listed and reopenable after a server restart | route test across a new app instance; UI test |
| C11 | brief, A6 | Security: no shell, no client-chosen paths or commands, path traversal refused, answer files never in the writer prompt, nothing written to the scenario repo, model calls tool-less | unit + route tests; `tests/guards.mjs` passes unchanged |
| C12 | brief | Tests never launch a real model; a test proves the default runner is not called under the suite | test |
| C13 | D4 | Page copy speaks in outcomes, no internal jargon | owner read of the UI strings |
| C14 | D6 | Older answer-key checks labeled as such; never the only signal | UI string test + owner read |
| C15 | gate | `./verify.sh` (or the gate's lane command) passes; `tests/suite-coverage.mjs` passes with the new files registered | commands |
| C16 | brief | Real local discovery works read-only on this machine without a paid call | orchestrator runs the preview path against the local folder in a temp-config server |

## Verification gaps (tracked)
- No browser check of the page (not authorized); UI verified by the fake-DOM tests and the API.
- No live model run (not authorized); runner verified with stubs.

## Status
See `status.md`.

## Existing-test changes (each in its own commit; listed in the PR body)
- `tests/shell.mjs`, `tests/reshape-nav.mjs`: sidebar list and count include Harness (00872bad).
- `tests/setup-guards.mjs`: the guard control copy includes `tools/` (server imports `tools/loop-report.mjs`).
- `tests/home.mjs`, `tests/setup-ui.mjs`: sidebar count 10 → 11.
