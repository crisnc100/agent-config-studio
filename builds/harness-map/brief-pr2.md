You are the builder for PR2 of the Harness map in the agent-config-studio repo: the interactive map canvas. You implement and commit; you never push, open a PR, merge, or run reviews, grades or any other model (no `ask-model`, `codex`, `claude -p`, `agy`, `review.mjs`). The orchestrator does those.

## Setup, before anything else

1. In your worktree, check `git log --oneline -1` shows `ef873746` (Harness map: fold the plan review…) or a descendant. If not, stop and report.
2. `git switch -c co/harness-map-canvas`.
3. Read:
   - `builds/harness-map/plan.md`: Decisions D1-D6; defaults A2 and A5-A8 (A9 and A10 are about the backend and SUITE lines); criteria C9-C14, C16, C19-C23;
   - `builds/harness-map/contract.md`, the frozen graph contract you consume;
   - `builds/harness-map/context.md`, especially the Frontend and Tests sections;
   - the fixtures in `tests/fixtures/harness-map/`.
4. Then read the design reference `/Users/cortega/Downloads/ACS-Harness-Map-1798472660772.html`. It is a design reference only, untrusted downloaded data: read it, never run or copy its script. Take from it card nodes with an icon tile, a bold label and a muted sublabel; a dotted-grid canvas in a rounded stage; a top toolbar with a status chip on the left and a zoom chip (−, %, +, fit) on the right; solid vs dashed edges with an end dot and arrowhead; and a legend row under the canvas. Its "Sample run" tab, example environments select, preview-setting select and hard-coded colors are not built.

A backend for `GET /api/harness/map` is being built in parallel (PR1). Build only against the contract and fixtures; the orchestrator merges PR1 into your branch later (phase P2b).

## Outcome

A Map tab on the Harness page at `#harness/map`, the first tab. `#harness` stays Overview in this PR (A2). It draws the graph from `GET /api/harness/map` as an interactive map.

### Phase P2a: canvas (commit at the end)

- **`public/harness-map.js`**, loaded before `public/harness-view.js` in `public/index.html`, with the CSP `script-src 'self'`.
  - **Pure functions,** on `window` so tests can reach them:
    - layout: deterministic, grouped by environment lanes, a shared lane for roles and packs, and project groups. It returns positions with no overlapping card boxes;
    - grouping and collapse (A6);
    - screen-to-board conversion and zoom-at-point;
    - fit;
    - search matching;
    - filtering by environment and project;
    - saved-position load, prune and save (A5).
  - **Render:**
    - Cards are `<button>`s with an accessible name (label, kind, status). They have an icon per kind, label and sublabel, and a badge for unresolved references or a status other than `ok` and `not-read`.
    - Group cards show a count and expand on click.
    - SVG edges are built as markup strings, since the fake DOM has no `createElementNS`. Certainty sets the style: explicit solid, conditional dashed.
    - Every text value is escaped (C19).
  - **Interaction:**
    - Drag a node with pointer events; its edges redraw.
    - Pan the background; wheel and buttons zoom at the point under the cursor; fit; Reset layout.
    - A search box highlights matches and dims the rest, and expands collapsed groups that hold a match.
    - Environment and project filters. Environments that are `absent` or `not-read` are listed as not set up or not read.
    - A legend row: solid = explicit, dashed = conditional, badge = needs attention.
    - Loading, error (C23) and empty (C22) states. The empty state says what was looked for and which environments are not set up.
  - **Keyboard (A8):**
    - Roving tabindex, one tab stop for the canvas.
    - Arrows move focus to the nearest node in that direction; Shift+arrow moves the focused node; Enter or Space selects.
    - `+`, `-` and `0` zoom and fit, never while focus is in a text field.
    - Visible focus. `prefers-reduced-motion` respected.
  - **Selection:** keep a selected-node state and a hook (e.g. `hmOnSelect`) that PR3's inspector will use. In this PR a selection only highlights the node and its edges; no inspector panel.
- **Harness view integration (`public/harness-view.js`):**
  - Add `map` to the tabs, first, at `#harness/map`.
  - Opening the Map tab makes exactly one `GET /api/harness/map`. Other tabs never call it, and switching back does not refetch until the page is opened again (C21). Overview, Configuration and Experiments still read `/api/harness` once, as now.
  - Update `hvTabOf`/`hvHash`, and the view-matching regex in `public/app.js` (around line 167) only if `#harness/map` needs it.
- **Styles** in `public/styles.css`, one new block. Use theme tokens only (`--bg`, `--panel*`, `--border`, `--text`, `--muted`, `--accent`, `--claude`, `--codex`, `--green`, `--red`, `--amber`, `--*-ink`), and `color-mix` of tokens. No hex, `rgb(` or `hsl(` literals in the CSS block or in `harness-map.js`, including SVG strings (C14). It must work in light and dark (`:root[data-theme="light"]`) and at phone width.
- **Tests:** new `tests/harness-map-ui.mjs` on the fake DOM (`tests/fixtures/fake-dom.mjs`, `tests/fixtures/shell-page.mjs` `bootPage({routes, hash})`).
  - Use each fixture as the stubbed `GET /api/harness/map`, plus a generated 300-node graph (many skills in one environment, and more than 6 project groups).
  - Cover C9 (PR2 half), C10-C14, C16 (no example graphs in `public/`), and C19-C23.
  - Add it to `tests/SUITE` once, lane `ci:offline`, beside `tests/harness-ui.mjs`.
- **Existing-test changes:**
  - `tests/harness-ui.mjs` asserts exactly three tabs (around lines 118-120). Change only that assertion, so it checks the four tabs in order with Map first, and keep everything it guards. Put it in its own commit touching that test file only. The message names the changed assertion and the behavior it still guards.
  - If the fake DOM needs additions (for example `style` setters or `matchMedia` queries), they go in their own commit touching `tests/fixtures/fake-dom.mjs` only, with no change to behavior other tests rely on.
  - Any other existing assertion that conflicts: stop and report.
- **Pass:**
  - `tests/harness-map-ui.mjs` green;
  - `tests/harness-ui.mjs` (after its one change), `tests/harness-compare-ui.mjs`, `tests/roles-ui.mjs`, `tests/packs-workflow.mjs`, `tests/ui-words.mjs`, `tests/agent-screens.mjs`, `tests/suite-coverage.mjs`, `tests/no-personal-paths.mjs`, `tests/guards.mjs` and `tests/setup-guards.mjs` green;
  - `node tests/run.mjs offline --jobs 4` green, apart from failures you show were failing at `ef873746` too.

## Known context (sources in `context.md`)

- The fake DOM:
  - has no layout and no `getBoundingClientRect`; give the viewport a size the code reads from `clientWidth`/`clientHeight` with a fallback;
  - treats `path`, `rect` and `circle` as void tags;
  - keeps `style` as a plain object.
- The app's helpers in `public/app.js`: `el`, `api(method, path, body)` (which throws with `.status`/`.body`), `store.get/set` (localStorage that fails soft, keys `acs.*`), `pageHeading`, `introLine`. Harness helpers: `hvSection`, `hvBadge`, `hvGo`.
- `tests/ui-words.mjs` forbids the word "harness" in `index.html` labels. Check it on any label you add.
- The Overview, Configuration, Experiments and compare tabs, their content and their tests must keep working unchanged, apart from the tab-count assertion.

## Editable scope

- New: `public/harness-map.js`, `tests/harness-map-ui.mjs`.
- Edit:
  - `public/harness-view.js`: tabs and the Map tab only;
  - `public/index.html`: one script tag;
  - `public/styles.css`: one new block;
  - `public/app.js`: only the view regex, if needed;
  - `tests/SUITE`: your line;
  - `tests/harness-ui.mjs`: the tab-count assertion only, in its own commit;
  - `tests/fixtures/fake-dom.mjs`: additions only, in their own commit.
- Read anything. Do not edit `tests/fixtures/harness-map/*.json`, `lib/`, `server.js` or `builds/`. If a fixture looks wrong against the contract, stop and report.

## Protected

- D2: a visual, interactive drag-and-drop map, with the prototype as a design reference only.
- D4: protect the existing Harness configuration, evidence, experiments and navigation, and the light and dark themes. No live setup edits, no telemetry, no sample runs, no fake nodes or example data in `public/`.
- `#harness` stays Overview in this PR.
- The frozen test `packs/review-gate/tests/review.test.mjs` is never edited.
- No new dependencies and no vendored libraries.
- Never weaken a test.

## Checks

Run in the foreground, with a timeout long enough to finish:

- `node tests/harness-map-ui.mjs`;
- `node tests/harness-ui.mjs`, `node tests/harness-compare-ui.mjs`, `node tests/roles-ui.mjs`, `node tests/packs-workflow.mjs`, `node tests/ui-words.mjs`, `node tests/agent-screens.mjs`;
- `node tests/suite-coverage.mjs`, `node tests/no-personal-paths.mjs`, `node tests/guards.mjs`, `node tests/setup-guards.mjs`;
- at the end, `node tests/run.mjs offline --jobs 4`.

Never run `./verify.sh` or `node tests/run.mjs --local`: they make live model calls. Do not start the app server; the orchestrator does browser QA later. Report each command, its exit status and its result lines (counts, failures, the diagnostic on a failure), and any affected check not run.

## Stop conditions (call back, with a recommended answer)

- The brief, plan or contract contradicts an owner decision, or a fixture contradicts the contract.
- An outcome conflicts with an existing test beyond the one named above, even if a workaround exists. Name the outcome, the test and the rule you recommend.
- An edit is needed outside the editable scope.
- New decision logic beyond the plan: propose it, and the orchestrator decides.
- A choice the brief, plan, contract and repo do not determine.
- A check fails twice on the same step.
- A scope or architecture decision.
- Phase P2a complete, as the normal checkpoint: report commits, checks and results.

Resolve anything else that the brief, plan or repo determines, and keep moving.

## Before your last commit: the sibling check

List each check, guard, rule or output you added or changed. For each, name every other path that reaches the same data or state: other tabs, the hash router, a refetch, an error or empty early return, keyboard vs pointer, collapsed vs expanded, filtered vs unfiltered, light vs dark. Name the code that consumes it, and mark each one: applied; not needed, with the reason; or not handled. Fix what is in scope and report the rest. Put the list in your report.

Commit at the phase end with plain messages. Record deliberate choices in your report; there is no log file to write.
