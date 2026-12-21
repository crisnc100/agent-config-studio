# Builder brief — Simpler Harness page

You are the builder (Opus, medium) for one UI-only change in agent-config-studio. Work in this checkout: `/Users/cortega/.t3/worktrees/agent-config-studio-trunk/co-bd088d39-5c2882824fa77a75`, branch `co/simplify-harness-experience` (from main 494d9a69). The plan is `builds/harness-simplify/plan.md`; read it first. Record deliberate choices in `builds/harness-simplify/log.md`. Do phase 1, commit, and report back; phase 2 follows in a later message.

The owner's complaint (D1): "too much in 1 page, showing all details, too much text feeling". The approved fix (D2): "yes lets do that, use opus again and dont over engineer it". At 1280×800 the page is ~6300px tall and "Try a change" sits at ~5474px.

## DONE MEANS

### Phase 1 — Harness tabs (`#harness`)
1. The page heading, one short intro line, then a tab bar: **Overview**, **Configuration**, **Experiments**. Use the Tools page's tab bar (`toolsHead` in `public/app.js` ~1910: `mem-tabs`, `role="tablist"`, `role="tab"`, `aria-selected`, buttons so Tab/Enter/Space work). A primary "Try a change" button (going to `#harness/compare`) is visible near the top on every tab, so experiments are reachable without scrolling.
2. Tab links (suggestion, say so if you see a problem): `#harness` = Overview, `#harness/configuration`, `#harness/experiments`, set with `history.replaceState` when a tab is clicked; each opens cold. `#harness/compare` and `#harness/compare/<id>` must still route to the compare view exactly as now (app.js `VIEWS` ~167–171, `viewForHash` ~374). The Harness sidebar item stays marked on every tab. "Back to Harness" on the compare and result pages goes to `#harness/experiments`. One `GET /api/harness` per page open; switching tabs redraws from the data already read, no refetch.
3. **Overview**:
   - Roles: one compact line per job (job name + its models with effort, e.g. "builder — Opus · medium, Astra · low"), each expandable (native `<details>`/`<summary>` is fine) to show how one is chosen and what it is for. Unset roles marked "not set"; a roles file that fails to load still shows its error notice and draws nothing as chosen. "Change on Models" link kept.
   - Workflow: the installed packs with steps as a row of selectable pills (existing `pk-tabs`/`pk-tab` with `aria-pressed`); the selected pack's `wfDiagram` is drawn below, one at a time; the first is selected by default and the choice is kept while the page is open (like `HV.variants`). Variant tabs (Advisor/Second/Both) still work. "Not installed: …" line with "See Packs" kept.
   - Recent activity: a compact row of the key counts (builds, reviews, merges, problems reported) followed by a "Details" disclosure holding the rest (asked twice, reviewer practice runs, rule changes to check with their headings, where the numbers come from, transcripts note). Every warning notice (counts may be low, practice runs may be missing a record, a log that could not be read) stays visible outside the disclosure. Missing-log wording ("Build log not found" etc.) unchanged.
4. **Configuration**: everything from today's "What agents are told": instruction files table with sizes, ages, Open buttons only where the file list has the file, Cursor delivery labels, the added-CLIs warning; loop skills; pack versions in plain words; "Manage on Packs" and "Change on Models" links.
5. **Experiments**, in this order: the "Try a change" start action; scenarios listed by display name (item 6), each with its ready state, and its raw title, folder, case id, commit hash, files given and answer-key counts in a per-scenario disclosure; past comparisons with Open (unchanged link `#harness/compare/<id>`); code review practice cases count and the latest reviewer practice run (with its unavailable/incomplete notes); folder add/remove (`hcFolders`) inside a "Manage scenarios" disclosure, open by default when there are no folders, so the way to add one is visible.
6. **Display names**: one small function, e.g. `hcName(s)`, keyed by `caseId`:
   covering-close "Partial close and a text-only follow-up"; pr-facts-folds "Deferred findings hidden in a fold"; projectvista-roof "ProjectVista porch roof fit"; proportionate-review "Lighter review for low-risk PRs"; revert-tests-stop "Stop when a fix conflicts with tests"; tier-early-return "Merge tier misses text-only follow-ups".
   Fallback for any other case: its `title` (first line of its request) cut to about 70 characters at a word boundary with "…", else the case id with dashes as spaces, first letter capitalized. The raw title always stays reachable on demand. Two scenarios with the same case id in different folders must still be told apart (the existing `hcWhere` folder · case · commit line shows beside or under the name).
7. Prose: shorter intro and section text (one short line each at most). No new jargon. Keep the existing tone ("Nothing on this page changes a file" may stay as a short line).
8. Styling: reuse existing classes and tokens (`hv-*`, `hc-*`, `pk-*`, `mem-tabs`, `models-table`, `scope-*`, `notice`). New CSS only where needed, no fixed widths; it must wrap at 375px with no horizontal page scroll.

### Phase 2 — Step-by-step comparison (`#harness/compare`), sent later; listed so phase 1 does not paint into a corner
Steps revealed one at a time: 1 choose source → 2 edit proposal → 3 select scenarios → 4 preview and run, with Back/Next; drafts, picks and model kept on Back; model/effort defaults shown as one line with a Change control; plan preview and explicit Start unchanged; display names in picker, plan and results.

## READ FIRST
- `public/harness-view.js` (whole file, 768 lines) — the page and the compare flow; `HV`/`HC` state objects, `hcFolders`, `hcScenarioTable`, `hcHistory`, `hcWhere`.
- `public/app.js` ~150–195 (`VIEWS`, routes), ~374–400 (`viewForHash`, `routeHash`), ~1905–1925 (`toolsHead`, the tab bar to reuse).
- `public/workflow.js` `wfDiagram` (~117) — the step diagram with its variant tabs.
- `tests/harness-ui.mjs` and `tests/harness-compare-ui.mjs` use the fake DOM in `tests/fixtures/shell-page.mjs`; know what it supports (e.g. `<details>`, `querySelector` on hidden nodes, `p.text` including collapsed content) before choosing elements.
- Scenario data shape: `lib/harness-scenarios.js` ~130–150 (`title` is the request's first line, `caseId`, `folder`, `baseSha`).
- CI runs these tests with `ACS_SUITE=offline` from `tests/SUITE`; every new test file must be listed there (checked by `tests/suite-coverage.mjs`). Prefer adding to existing test files.

## OWNS
`public/harness-view.js`, `public/styles.css` (harness rules only), `public/app.js` only the harness route entries (~167–171) if tab links need it, `tests/harness-ui.mjs`, `tests/harness-compare-ui.mjs`, `builds/harness-simplify/`.

## MUST NOT TOUCH
- D1 "too much in 1 page, showing all details, too much text feeling" — the goal; do not just restyle the same long page.
- D2 "dont over engineer it" — no framework, no component system, no new abstraction beyond small helpers.
- D3 tabs Overview/Configuration/Experiments within Harness; no new sidebar item.
- D4 six display names faithful to the cases (above); raw data on demand.
- D6 keep existing deep links, details, history, functionality, keyboard use, responsive styling; existing visual language.
- D7 no new backend, API, data, scenario edits, model runs or extra features. No server code (`lib/`, `server.js`), no data files.
- `packs/review-gate/tests/review.test.mjs` is frozen. Do not touch any test outside OWNS.
- Never weaken a test. Assertions that pin the old layout (section order `["who","told","recent","scenarios"]`, where an element lives) may change to the new layout under A3: put those test edits in their own commit touching test files only, with a message naming each changed assertion and the behavior it still guards. Every behavior those assertions check (role text, Cursor labels, Open only for listed files, not-found states, warnings, empty states, failed read) must still be asserted. Add assertions for the new behavior: three tabs and switching, tab links cold, Back to Experiments, roles expandable, one pack diagram at a time, display names and fallback, raw details on demand, Manage scenarios.

## CHECKS
Run in the foreground; report each command, exit status and result line:
`node tests/harness-ui.mjs`, `node tests/harness-compare-ui.mjs`, `node tests/harness-compare-fixes.mjs`, `node tests/harness-compare-wiring.mjs`, `node tests/harness-compare-route.mjs`, `node tests/harness-route.mjs`, `node tests/harness-overview.mjs`, `node tests/harness-overview-fixes.mjs`, `node tests/harness-compare-unit.mjs`, `node tests/harness-registry.mjs`, `node tests/reshape-nav.mjs`, `node tests/shell.mjs`, `node tests/suite-coverage.mjs`. Also `git diff --stat main -- packs/review-gate/tests/review.test.mjs` must be empty. No browser, server, end-to-end run or model call.

Commit phase 1 as: code commit(s) first, then the test-only commit(s), then `builds/harness-simplify/log.md`. Never push or open a PR; never run reviews, grades or other models.

## STOP
Stop and report (with your recommended answer) if: the brief contradicts a D-decision without saying the owner changed it; an outcome conflicts with an existing test beyond the layout pins A3 allows (name the outcome, the test and the rule you recommend); an edit is needed outside OWNS; you need new decision logic (a new guard or rule) rather than re-layout; a check fails twice on the same step. Otherwise resolve choices from the brief, plan and repo and keep moving. Come back when phase 1 is committed.

Before your last commit, list each check, guard, rule or output you added or changed. For each, name every other path that reaches the same data or state (other entry points, early returns, feature switches, other callers, the same pattern elsewhere) and the code that consumes it. Mark each: applied; not needed, with the reason; or not handled. Fix what is inside this brief's scope and report the rest. Do this once and put the list in your report.
Note: `builds/` is ignored by a global gitignore; add build-folder files with `git add -f builds/harness-simplify`.
