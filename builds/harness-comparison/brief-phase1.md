# Phase 1 brief: Harness overview

You are the builder for phase 1 of `builds/harness-comparison/plan.md`. Read `plan.md` and `context.md` in that folder first; they are part of this brief. Work in this worktree on branch `co/harness-comparison-ui-evals`. Record deliberate choices in `builds/harness-comparison/log.md`.

## DONE MEANS

A new **Harness** section in ACS that shows the current harness, built from one machine-readable overview.

1. **Data module** (suggestion: `lib/harness-overview.js`, export `harnessOverview({ home } = {})`) returns plain JSON with these sections. Each value that cannot be known says so (`null` plus a short `why`, or a `status` of `missing`/`unknown`), never a guess:
   - `roles`: what `rolesView()` already gives, trimmed to what the page shows (role, families in order, effort, note). Reuse, don't recompute.
   - `workflow`: the packs that ship a `workflow` (from `catalogView()` or the pack metadata it reads), each with steps and installed state.
   - `instructions`: for each harness in `lib/harnesses.js`, its global instruction file: label, path shown with `~`, exists, size in bytes, modified time, and whether ACS can open it in its existing editor (link target the page uses). Plus installed skills that shape the loop where knowable (installed build/code-review/pr-review skill files: exists, modified).
   - `sources`: for each pack, installed version (from the packs state) vs the version in this checkout's `packs/<id>/pack.json`, and a plain status: `same`, `checkout is newer`, `installed differs`, `not installed`, `no checkout source` (when ACS runs from the npm package without packs sources this must say so, not error).
   - `evidence`: last 14 days from the existing logs: builds (count, timed count, total ms), reviews and fix checks, merges by action, field reports by cause, re-asks, review evals (eval-log: runs and per-family caught/missed/false alarms if the records carry them; otherwise counts), and instruction changes past their 14-day check-back. Each log listed with `present`/`missing` and its record count. **No transcript text, no file paths of transcripts, no excerpts of log content beyond counts and names already in the logs (branch names, causes).**
   - `scenarios`: an inventory slot for phase 2. In phase 1: review-gate eval cases (count in `~/.agent-config-studio/review-gate/eval/cases`, present/missing) and `comparable: []` with `why: "Scenario folders arrive in the comparison step"` (phase 2 fills it). Keep the shape ready for phase 2: `{ folders: [], comparable: [], other: [{kind, count}], reviewEvalCases: {...} }`.
   - `results`: `{ comparisons: [] }` placeholder for phase 2 plus the latest review-eval summary from eval-log if present.
2. **Loop report reuse.** Refactor `tools/loop-report.mjs` so its log-reading logic is an exported async function (suggestion: `loopReport({ since, paths, scanTranscripts })`) and the CLI calls it. CLI output and flags must stay byte-for-byte the same for the same inputs; `tests/loop-report.mjs` passes unchanged. The overview calls it with transcript scanning off. If importing a `tools/` file from `lib/` breaks packaging or a guard, stop and report (see STOP).
3. **Route.** `GET /api/harness` returns `harnessOverview()`. Read-only, no writes anywhere, bounded time (no unbounded directory walks: the logs are read line by line; cap records read per log and say when capped).
4. **View.** A `VIEWS` row `{ id:'harness', label:'Harness', group:'main', icon:'harness', hash:'#harness', title:'Harness', sub:<one plain line>, open: openHarness }`, added last in `NAV_GROUPS` main list, with an icon in `ICONS`. Suggestion: put the view in a new `public/harness-view.js` loaded before `app.js` like `workflow.js`/`packs-view.js`. The page has four parts, in plain outcome language (D4), using existing components and CSS (`pageHeading`, `introLine`, `.scope*`, `.pk-st.*` badges, `.models-table`, `.empty`, `wfDiagram` for the workflow, existing links into Models → Roles, Packs and the Context editor rather than new editors):
   - **Who does what**: roles and the loop (workflow diagram with who runs each step).
   - **What agents are told**: instruction files per tool and where each comes from (installed copy vs editable source in this checkout), with open links.
   - **What happened recently**: the evidence counts with honest empty states ("No reviews logged in the last 14 days", "Build log not found").
   - **Scenarios and results**: inventory and past results; in phase 1 an empty state that says comparisons come next.
   No new framework, no new dependency, no new CSS system: add only the few classes needed, beside existing ones in `public/styles.css`. It must look finished and calm, consistent with the Models and Packs pages.
5. **Tests**, registered in `tests/SUITE` as `ci:offline` (add your lines in one block near `tests/loop-report.mjs`; another branch also appends to SUITE, so don't reorder existing lines):
   - lib unit test: fixture HOME with some logs, packs state, instruction files; missing ones; asserts the shapes, the honest unknown states, counts, and that no transcript-derived field exists.
   - route test: isolated HOME, `GET /api/harness` 200 with the sections; the real home untouched (follow the HOME-before-import pattern in `context.md`).
   - UI test (fake DOM, `tests/fixtures/shell-page.mjs`): `#harness` renders the four parts from a stubbed `/api/harness`, empty states render, the sidebar button exists.
   - Nav tests: `tests/shell.mjs:45-47` and `tests/reshape-nav.mjs:30` pin the exact sidebar list. Update them to include `Harness` last, **in its own commit touching only those test files**, with a message naming each changed assertion and the behavior it still guards (the exact order, nothing else in the list). Make that commit before the code commit that needs it is fine; never bundle.

## READ FIRST
- `builds/harness-comparison/plan.md` (decisions D1–D6, defaults A1–A4) and `context.md` (file:line map of what exists).
- Spawns in `lib/`, `bin/`, `server.js` are policed by `tests/guards.mjs`; phase 1 needs no spawn at all.
- Tests must set `process.env.HOME` before importing `lib/paths.js` or `server.js` (`STUDIO_HOME` is fixed at load).
- `tests/suite-coverage.mjs` fails when a `tests/*.mjs` file is not in `tests/SUITE` exactly once.
- The gate test command is `./verify.sh` (runs `node tests/run.mjs --local`); CI runs `node tests/run.mjs offline --jobs 4` and `node tests/run.mjs guards`.
- `tests/shell.mjs:219` checks `renderTopbar`/`renderContent` never get per-view branches.

## OWNS
`lib/harness-overview.js` (new), `server.js` (the new route only), `tools/loop-report.mjs` (refactor only), `public/harness-view.js` (new), `public/app.js` (VIEWS row, NAV_GROUPS, ICON, open function), `public/index.html` (script tag), `public/styles.css` (new classes only), new test files under `tests/`, `tests/SUITE` (new lines), `tests/shell.mjs` and `tests/reshape-nav.mjs` (the sidebar-list assertions only, own commit), `builds/harness-comparison/log.md`, `builds/harness-comparison/status.md`.

## MUST NOT TOUCH
- D1 "dont over engineer it": no framework, platform, database, automation, new agent role.
- D4 clean user language about outcomes; avoid jargon.
- D5: no edits to installed or global files (`~/.claude`, `~/.agent-config-studio`, other homes); no private paths, scenario content or log content in any committed file.
- `packs/review-gate/tests/review.test.mjs` (frozen). Files on the parallel branch: `packs/build/skills/**`, `packs/review-gate/runtime/**`, `packs/review-gate/skills/**`, `packs/review-gate/tests/**`.
- `tests/loop-report.mjs` and `tests/guards.mjs`: unchanged. Never weaken or delete a test.
- No new dependencies.

## CHECKS
Run in the foreground with a long enough timeout; report each command, exit status and result lines.
- `node tests/<each new test file>`
- `node tests/loop-report.mjs`
- `node tests/shell.mjs && node tests/reshape-nav.mjs`
- `node tests/guards.mjs && node tests/suite-coverage.mjs`
- `node tests/run.mjs offline --jobs 4`
- `./verify.sh` (gate command; it also checks no test wrote to the real home)

Commit at the phase end, build folder included: nav-test commit first (test files only), then the phase commit(s). Never push, open a PR, merge, or run reviews, grades or other models.

## STOP
Stop and report with a recommended answer if: the brief contradicts a decision in `plan.md` without saying the owner changed it; an outcome conflicts with an existing test other than the two nav assertions named above; an edit is needed outside OWNS; importing the loop report from `lib/` or `server.js` needs a guard or packaging change; or you need new decision logic beyond what is described (a new guard, matcher or rule).

Callbacks only for: a choice the brief and plan don't determine, a deviation, a check failing twice on the same step, a scope or architecture decision, or phase complete. Each carries a recommended answer.

Before your last commit, list each check, guard, rule or output you added or changed. For each, name every other path that reaches the same data or state (other entry points, early returns, feature switches, other callers, the same pattern elsewhere) and the code that consumes it. Mark each: applied; not needed, with the reason; or not handled. Fix what is inside this brief's scope and report the rest. Do this once and put the list in your report.
