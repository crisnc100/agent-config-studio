# Harness map, Phase 1

## Outcome

The Harness page opens on an interactive map of the setup that is actually on this machine, whatever harnesses it uses. The map shows instructions, skills, subagents, commands, hooks, MCP servers, rules, settings, roles and installed packs, with relationships that are backed by evidence and marked explicit or conditional. Discovery is automatic, local, read-only and uses no AI. Selecting a node explains what it is, where it lives and why it is connected, and opens it in the existing editor.

## Path

Full build, three PRs. Each PR, merged in order, leaves main working:

- **PR1, discovery.** Backend graph and route, plus tests. Stands alone: a new read-only route nothing calls yet.
- **PR2, the map.** Canvas as a new Map tab on the Harness page (`#harness/map`), plus tests. Needs PR1's route, so it is built in parallel against the frozen contract and fixtures, then stacked on PR1 by merging PR1's branch into it before review. Its base is PR1's branch.
- **PR3, inspector.** The node inspector and navigation, then the Map becomes the default Harness tab. Plus tests. Stacks on PR2. Started when PR2's canvas is reviewed. The default flip waits for the inspector so main never opens on a map that cannot explain a selected node.

The PRs are split because discovery, which is privacy-sensitive, is reviewed apart from UI code, and the backend and canvas can be built at once. PR2 and PR3 are split because the canvas is large enough for its own review slice. There is no throwaway scaffolding: PR2 consumes the real contract and fixtures that PR1 validates.

**Dedicated Grade: no.** Nothing writes, deletes or migrates data; every change is reversible by reverting a PR. The critical requirements (read-only, no secret fields, status distinctions, contract shape) are checked by executable tests: fresh-home, the guards, field allowlist tests and contract validation of every fixture and of live output. Recheck after review.

## Decisions

From the operator (Cristian) via the architect:

- **D1** "Someone can have a completely different setup than us and it should display that. No matter what developing harness they're using (Claude Code, Codex, whatever)." Discovery covers every supported harness and custom CLIs from `harnesses.json`, and works with no ACS packs or roles at all.
- **D2** A visual, interactive drag-and-drop map. The prototype `~/Downloads/ACS-Harness-Map-1798472660772.html` is a design reference only: card nodes with icon and sublabel, solid vs dashed edges, dotted canvas, zoom chip, legend, inspector below the canvas. Its "Sample run" tab, example data and preview selects are not built.
- **D3** Phase 1 is automatic local read-only discovery with no AI calls.
- **D4** Scope limits: protect the existing Harness configuration, evidence, experiments and navigation, and the light and dark themes. No live setup edits, no version bump or publish, no merge, no new telemetry, no AI inference or execution replay, no write-back to workflows. No fake nodes, user-specific data or sample runs.
- **D5** Three PRs as above (approved plan). Start PR1 and PR2 in parallel.
- **D6** Cristian is told of anything needing his QA. No e2e, heavy work, hosting or remote jobs without approval.

Orchestrator defaults (not operator decisions; may change with evidence):

- **A1** `GET /api/harness/map` is a new route. `/api/harness` and its tests stay as they are.
- **A2** PR2 adds the Map as the first tab at `#harness/map`, while `#harness` stays Overview. PR3 makes the Map the default at `#harness`, moves Overview to `#harness/overview`, and updates the view regex (`app.js` 167) and `hvTabOf`/`hvHash`. Configuration, Experiments and compare keep their hashes. Each PR's changes to existing harness-ui assertions go in their own test-only commit under the test-change rule: PR2 changes the tab count (118-120), PR3 the cold `#harness` tests (114, 222, 236-239, 255, 275, 303, 360). The map tab fetches `/api/harness/map` itself, only when it is shown, without waiting on `/api/harness`. Overview, Configuration and Experiments still read `/api/harness` once.
- **A3** Unresolved references live on the node (`unresolved[]`), never as nodes.
- **A4** T3 Code: ACS has no reader for T3's own settings. It is listed as an environment (presence only, from the existing built-in homes check if covered, else `absent`/coverage `not-read`). A coverage row says the agents it runs appear under their own harnesses.
- **A5** Layout positions and zoom are saved per browser in localStorage (`acs.harnessMap.*`, through `store`), keyed by node id. Saved ids not in the current graph are dropped on load, and at most 2000 positions are kept. "Reset layout" clears them. Nothing is saved on the server.
- **A6** Many nodes:
  - A kind group with more than 12 nodes of one kind in one environment and project collapses into one group card with a count, which expands on click.
  - Projects that share a `repo` (worktrees of one repository) form one project group. When more than 6 project groups exist, they start collapsed, each as one card with counts.
  - Search still finds collapsed members and expands their group.
- **A7** No new dependencies. SVG edges are built as markup strings, since the fake DOM has no `createElementNS`, and every text value is escaped. PR2 owns any additions to `tests/fixtures/fake-dom.mjs`, in their own commit, without changing behavior other tests rely on.
- **A8** Keyboard uses a roving tabindex: one tab stop for the canvas.
  - Arrow keys move focus to the nearest node in that direction.
  - Shift+arrow moves the focused node.
  - Enter or Space selects.
  - `+`, `-` and `0` zoom and fit, but never while focus is in a text field.
- **A9** One reader table in `lib/harness-map.js` drives both discovery and the coverage rows, so coverage cannot claim a reader that does not run.
- **A10** Edits to `tests/guards.mjs`, adding the new lib files to its no-spawn import lists (around 1160 and 1198), strengthen a guard. They still go in their own test-only commit with a cross-model check. The same goes for each PR's `tests/SUITE` lines: PR1 adds its lines beside the harness backend tests, PR2 beside harness-ui.

## Plan review (Bounce)

Fable, through `ask-model --role advisor`: `builds/harness-map/bounce.out`. All twelve gaps were accepted and folded into the contract, the fixtures, A2 and A5-A10, and criteria C2-C8, C11-C13, C18 and C19-C23. None changes an operator decision.

## Contract

`builds/harness-map/contract.md`, with fixtures in `tests/fixtures/harness-map/`. Frozen; changes go through the orchestrator.

## Builder records

- **PR1:** `{"role":"builder","mode":"random","family":"neon","id":"gemini-4-neon","effort":"medium","effortSource":"role","selectedBy":"random","reason":"uniform draw from eligible builders","operatorNamed":false}`. NEW_VISUAL_DESIGN=false. Exclusions: none (orchestrator is opus, so the Neon-orchestrator exclusion does not apply).
- **PR2:** `{"role":"builder","mode":"random","family":"opus","id":"claude-opus-5-5","effort":"medium","effortSource":"role","selectedBy":"design","reason":"configured preference for new visual design","operatorNamed":false}`. NEW_VISUAL_DESIGN=true (new visual direction for the map). Exclusions: none.
- **PR3:** picked when it starts.

## Phases and steps

### PR1: discovery (`co/harness-map-discovery`)

- **P1a, contract and core discovery.**
  - `lib/harness-map.js`: `harnessMap({ home, env, now })`, built on the existing readers (registry walks, `skills.js`, `harnesses.js`, `roots.js`, `paths.js` containment, walk budget). Wrapping an existing reader is fine where it reports errors honestly. Where an existing helper swallows errors (`statOf`, `exists`, `listDirs`), the map uses its own small status check rather than changing that helper's behavior for other callers.
  - `lib/harness-map-contract.js`: `validateMap(graph)` returns a list of problems, empty when valid.
  - Environments, instructions (global and project, with `@path` imports and aliases), skills (Claude, Codex, `~/.agents`, project skill folders, enabled plugin skills where the registry reads them), Claude subagents and commands, hooks (files in `~/.claude/hooks`, plus `hooks` blocks in Claude settings and Cursor `hooks.json`: event, matcher and script display only), MCP servers (names and transport only: `~/.claude.json` user and project scopes inside the roots, Codex `config.toml` `[mcp_servers.*]` names, project `.mcp.json` names), and rules and settings files.
  - Status distinctions: missing vs unreadable vs invalid.
  - Tests.
  - Pass: new tests green; contract validation of every fixture and of live output; existing registry, skills and harness tests green.
- **P1b, shared items, references, route, coverage.**
  - Roles from `loadRoles` and `rolesView` (members with family, model and effort).
  - Packs from the catalog and install state (installed version, `installs` edges from state file keys, workflow `uses-role`). The pack status call stays untrusted.
  - References: `/name` invocations matching a discovered skill or command name exactly, `model-id --role <name>` lines, and `@path` imports that do not resolve, which go to `unresolved`.
  - `GET /api/harness/map` with `requireStrict`.
  - SUITE entries. The coverage table, also documented in the README or a docs page, stating only what the code reads.
  - Pass: route tests (same-origin, shape), fresh-home green, guards, setup-guards, no-personal-paths, suite-coverage green.

### PR2: map (`co/harness-map-canvas`)

- **P2a, canvas.**
  - `public/harness-map.js` (loaded before `harness-view.js`): pure layout function, render, drag, zoom, pan, fit, search, filters, grouping and collapse, and saved positions.
  - Styles in `styles.css` from theme tokens only, light and dark.
  - Harness view: a Map tab as the default (A2) that fetches `/api/harness/map` once when the tab is shown, plus loading, error and empty states.
  - A legend: explicit solid, conditional dashed, and a node badge for unresolved references and non-ok status.
  - Keyboard: Tab across nodes, Enter or Space selects, arrow keys move the selected node, `+` and `-` zoom, `0` fits. Visible focus. `prefers-reduced-motion` respected.
  - Tests in `tests/harness-map-ui.mjs` on the fake DOM against the fixtures, plus a generated many-skills graph.
  - The test-only commit for A2 in `tests/harness-ui.mjs`.
  - Pass: new UI tests green; harness-ui, harness-compare-ui, roles-ui, packs-workflow, ui-words and agent-screens green.
- **P2b, integrate.** Merge PR1's branch into PR2, run against the real route on a temp HOME, fix contract mismatches, and run QA on the real app.

### PR3: inspector (`co/harness-map-inspector`)

- **P3a.**
  - Inspector panel below the canvas (prototype placement): what it is (kind, label, description), where it lives (environment, scope, project, source display and line), and why it is connected (each edge with its certainty and evidence).
  - For roles: members with family, model and effort; for packs: version and installed version; status with reason; unresolved references with evidence.
  - Open buttons that go to the existing editors through `open`.
  - Selecting a related node from the inspector selects it on the canvas.
  - Tests.

## Acceptance criteria

| ID | Criterion | Verification |
|---|---|---|
| C1 | On an empty HOME the route returns a valid v1 graph: no nodes but absent environments, coverage rows, no 5xx | route test + fresh-home |
| C2 | The pack-free custom setup of `custom.json` (Claude Code with custom skills, a subagent, a command, a settings hook and an MCP server; Codex `AGENTS.md`, a skill and an MCP server; a Cursor rules file; a project; no roles.json, no packs) built on a temp HOME matches `custom.json` on the contract's projection. It has zero role and pack nodes | backend test on temp HOME |
| C3 | The mixed setup of `mixed.json` built on a temp HOME matches it on the projection. That setup has: ACS roles, an installed pack with an older installed version, a project plus a worktree of it sharing `repo`, a plugin skill, a skill installed for two harnesses (`same-as`), and a custom CLI from `harnesses.json` with a missing instruction file | backend test |
| C4 | Each case gets the status shown, with a reason: a present harness's missing global instruction file → `missing`; a chmod 000 file → `unreadable`; an unlistable skills folder → `unreadable`; a Cursor or Antigravity MCP config → `not-read`; bad frontmatter or JSON → `invalid`; a custom CLI whose home is gone → environment `absent`; T3 → `not-read`. A broken `@import`, an out-of-root `@~/.ssh/config` (not stat'ed) and `--role nosuch` appear in `unresolved` with evidence and create no node. Negative cases create no reference and no unresolved entry: `/build` inside a path or URL, `--role <role>`, `$ROLE` and `@ts-ignore` | backend test |
| C5 | A unique secret string is planted in every value that must not leave the server: MCP command, URL, args, env and headers in `~/.claude.json`, `.mcp.json` and `config.toml`; hook commands; settings values; skill and instruction bodies outside frontmatter. None of them appears anywhere in the serialized response. No `source.path` lies outside the allowed roots, and no id decodes to a path. Discovery runs no `child_process`: a stub installed with `syncBuiltinESMExports` sees zero calls, and a positive control proves the stub intercepts. The new lib files are in the guards' no-spawn import lists. The temp HOME is byte-identical before and after the call | backend tests + guards |
| C6 | Ids are unique and stable. The same setup gives identical ids and order across two runs and a fresh import. Adding an unrelated skill, hook or project leaves every other id unchanged. Two projects with the same MCP server name, two hooks on one event, and a symlinked skill name all get distinct ids | backend test |
| C7 | 300 skills plus 40 projects return in under 5 s on this Mac. Past the 4000-node cap or the time cap, the response sets `partial`, names the cut in `warnings`, and drops items in the contract's order | backend test |
| C8 | Every fixture and every live test graph passes `validateMap`. Every `open.view: "file"` path in a live test graph is a file the registry lists | contract test |
| C9 | PR2: `#harness/map` opens the Map tab, and Overview, Configuration, Experiments and compare keep their hashes and content. PR3: `#harness` opens the map, Overview moves to `#harness/overview`, and the others are unchanged | harness-ui + new UI tests |
| C10 | The map renders one card per visible node, or one group card per collapsed group. On every fixture and on a generated 300-node graph, the pure layout gives no two cards overlapping boxes. Edge style shows certainty. The legend explains solid, dashed and badges. `not-read` items show no warning badge | UI test on fixtures |
| C11 | Dragging a node moves it and redraws its edges, at zoom 1 and at another zoom, through the pure screen-to-board conversion. Zoom keeps the point under the cursor fixed. Fit frames every visible node. Pan works. Positions and zoom survive a reload. Stale saved ids are pruned. Reset layout restores the auto layout | UI test + pure-function tests + manual QA |
| C12 | Search highlights matching nodes (collapsed members expand their group) and dims the rest; environment and project filters hide non-matching nodes and their edges; the empty state says what was searched and where | UI test |
| C13 | Keyboard and accessibility, per A8: one tab stop for the canvas, with roving focus. Nodes are buttons with accessible names (label, kind, status). Arrow keys move focus, Shift+arrow moves the node, Enter selects. `+`, `-` and `0` do nothing while typing in search. Controls have labels | UI test |
| C14 | Light and dark themes use tokens only: no hex, `rgb(` or `hsl(` color literals in the new CSS block or in `public/harness-map.js`, including its SVG strings | static test + manual QA |
| C15 | The inspector shows what, where and why for the selected node: role members with family, model and effort, pack versions, status reason, edges with certainty and evidence, and unresolved references. Open goes to the existing editor for file, role, pack and tools nodes, and is absent when `open` is null | UI test |
| C16 | No fake data ships: no example graphs in `public/`, no sample-run UI, no new telemetry, and nothing in shipped files names one person's machine | no-personal-paths + grep test |
| C17 | Existing suites stay green: harness-ui (after the A2 test commit), harness-overview, harness-route, harness-registry, packs-workflow, roles-ui, mcp-route, mcp-ui, ui-words, guards, setup-guards, fresh-home, suite-coverage; frozen `packs/review-gate/tests/review.test.mjs` untouched | `node tests/run.mjs --local --jobs 4` (gate), `git diff --stat` |
| C18 | Coverage rows come from the reader table (A9). Every kind a test setup discovers has a `read` or `partial` row for its environment. The docs page lists the same rows for Claude Code, Codex, Cursor, Antigravity, Grok, T3 and custom CLIs | backend test + reviewer |
| C19 | A label, description, path or reason holding markup (`<img src=x onerror=alert(1)>`) renders as text in cards, search results, the legend and the inspector | UI test |
| C20 | Unresolved references and non-`ok`, non-`not-read` statuses show a badge on the card. A collapsed group shows a badge when any member has one | UI test |
| C21 | Opening the Map tab makes exactly one `GET /api/harness/map`. Other tabs never call it. Switching back to Map does not refetch until the page is opened again | UI test |
| C22 | The pack-free setup shows no role or pack nodes, and the Map's empty state for a fresh HOME names what was looked for and the environments not set up | backend + UI tests |
| C23 | On a route error the Map shows the error, and the other tabs still work | UI test |

## QA

After PR2's integration, the orchestrator wants a short interactive pass in the real app. It would start `node server.js` locally against a temp HOME seeded with the C2 and C3 setups, and drive it through the preview browser: light and dark, drag, zoom, a real reload. Starting that local server needs the parent's OK first (D6), and is asked when PR2 reaches integration. The real-world check is Cristian opening the map on his own setup; that is his QA item, named in the PR2 handback.
