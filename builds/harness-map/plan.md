# Harness map, Phase 1

## Outcome

The Harness page opens on an interactive map of the setup that is actually on this machine, whatever harnesses it uses. The map shows instructions, skills, subagents, commands, hooks, MCP servers, rules, settings, roles and installed packs, with relationships that are backed by evidence and marked explicit or conditional. Discovery is automatic, local, read-only and uses no AI. Selecting a node explains what it is, where it lives and why it is connected, and opens it in the existing editor.

## Path

Full build, three PRs. Each PR, merged in order, leaves main working:

- **PR1, discovery.** Backend graph and route, plus tests. Stands alone: a new read-only route nothing calls yet.
- **PR2, the map.** Canvas as the default Harness tab, plus tests. Needs PR1's route, so it is built in parallel against the frozen contract and fixtures, then stacked on PR1 by merging PR1's branch into it before review. Its base is PR1's branch.
- **PR3, inspector.** The node inspector and navigation, plus tests. Stacks on PR2. Started when PR2's canvas is reviewed.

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
- **A2** The map is the default Harness tab at `#harness`, labelled "Map". Overview moves to `#harness/overview`; Configuration and Experiments keep their hashes. Existing harness-ui assertions that `#harness` means Overview change in their own test-only commit, under the test-change rule.
- **A3** Unresolved references live on the node (`unresolved[]`), never as nodes.
- **A4** T3 Code: ACS has no reader for T3's own settings. It is listed as an environment (presence only, from the existing built-in homes check if covered, else `absent`/coverage `not-read`). A coverage row says the agents it runs appear under their own harnesses.
- **A5** Layout positions and zoom are saved per browser in localStorage (`acs.harnessMap.*`, through `store`), keyed by node id. "Reset layout" clears them. Nothing is saved on the server.
- **A6** Many nodes: a kind group with more than 12 nodes of one kind in one environment and project collapses into one group card with a count, which expands on click. Search still finds collapsed members and expands their group.
- **A7** No new dependencies; SVG edges built as markup strings, since the fake DOM has no `createElementNS`.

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
| C2 | A pack-free custom setup (Claude Code with custom skills, a subagent, a command, a settings hook and an MCP server; Codex `AGENTS.md` and a skill; a Cursor rules file; no roles.json, no packs) produces nodes for each item with the right kind, environment, scope and status, and the `loads`, `offers`, `delegates`, `triggers`, `connects` and `configures` edges with the certainty the contract gives | backend test on temp HOME |
| C3 | Mixed and shared setup: ACS roles, an installed pack and a project with its own `CLAUDE.md`, `AGENTS.md` and skills give role nodes with members, a pack node with versions, `installs` and `uses-role` edges, project-scoped nodes with `projectId`, and `same-as` for a shared skill | backend test |
| C4 | A missing file, an unreadable file (chmod 000), a credential-denied MCP config and bad frontmatter or JSON give `missing`, `unreadable`, `unreadable` and `invalid` respectively, each with a reason. Broken `@import`, `/unknown-skill` and `--role nosuch` references appear in `unresolved` with evidence and create no node | backend test |
| C5 | Never in the response: MCP command, URL, args, env or headers; hook command text; file bodies; paths outside allowed roots in `source.path`; reversible ids. Discovery runs no `child_process` and makes no network or model call | allowlist test on a planted-secret fixture + guards + a test that stubs `child_process` |
| C6 | Ids are stable: the same setup gives identical ids and order across two runs and across a server restart | backend test |
| C7 | 300 skills plus 40 project roots return within the walk budget, with `partial` and a warning when the cap is hit | backend test (timed, generous bound) |
| C8 | Every fixture and every live test graph passes `validateMap` | contract test |
| C9 | `#harness` opens the map. Overview, Configuration, Experiments and compare keep their content and their links (`#harness/overview` for Overview) | harness-ui + new UI tests |
| C10 | The map renders one card per node, or one group card for a collapsed group, with edges whose style shows certainty; the legend explains solid, dashed and badges | UI test on fixtures |
| C11 | Dragging a node moves it and redraws its edges; zoom in, out and fit and pan work; positions and zoom survive a reload; Reset layout restores the auto layout | UI test (pointer events on the fake DOM) + manual QA |
| C12 | Search highlights matching nodes (collapsed members expand their group) and dims the rest; environment and project filters hide non-matching nodes and their edges; the empty state says what was searched and where | UI test |
| C13 | Keyboard and accessibility: nodes are focusable buttons with accessible names (label, kind, status); Enter selects; arrow keys move; `+`, `-` and `0` work; controls have labels | UI test |
| C14 | Light and dark themes use tokens only (no hard-coded colors in the new CSS beyond `color-mix` of tokens) | static test on the CSS block + manual QA |
| C15 | The inspector shows what, where and why for the selected node: role members with family, model and effort, pack versions, status reason, edges with certainty and evidence, and unresolved references. Open goes to the existing editor for file, role, pack and tools nodes, and is absent when `open` is null | UI test |
| C16 | No fake data ships: no example graphs in `public/`, no sample-run UI, no new telemetry, and nothing in shipped files names one person's machine | no-personal-paths + grep test |
| C17 | Existing suites stay green: harness-ui (after the A2 test commit), harness-overview, harness-route, harness-registry, packs-workflow, roles-ui, mcp-route, mcp-ui, ui-words, guards, setup-guards, fresh-home, suite-coverage; frozen `packs/review-gate/tests/review.test.mjs` untouched | `node tests/run.mjs --local --jobs 4` (gate), `git diff --stat` |
| C18 | Coverage rows and docs match the readers in code for Claude Code, Codex, Cursor, Antigravity, Grok, T3 and custom CLIs | test comparing the coverage table to a list the test maintains + reviewer |

## QA

After PR2's integration, the orchestrator wants a short interactive pass in the real app. It would start `node server.js` locally against a temp HOME seeded with the C2 and C3 setups, and drive it through the preview browser: light and dark, drag, zoom, a real reload. Starting that local server needs the parent's OK first (D6), and is asked when PR2 reaches integration. The real-world check is Cristian opening the map on his own setup; that is his QA item, named in the PR2 handback.
