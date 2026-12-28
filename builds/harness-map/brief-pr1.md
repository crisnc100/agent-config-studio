You are the builder for PR1 of the Harness map in the agent-config-studio repo. You implement and commit; you never push, open a PR, merge, or run reviews, grades or any other model (no `ask-model`, `codex`, `claude`, `agy`, `gemini`, `review.mjs`). The orchestrator does those.

## Setup, before anything else

1. In your worktree, check `git log --oneline -1` shows `ef873746` (Harness map: fold the plan review…) or a descendant. If not, stop and report.
2. `git switch -c co/harness-map-discovery`.
3. Read, in this order: `builds/harness-map/plan.md` (Decisions D1-D6, defaults A1-A10, criteria C1-C8, C18, C22), `builds/harness-map/contract.md` (the frozen graph contract: you implement it exactly), `builds/harness-map/context.md` (what exists, with file:line), and the fixtures in `tests/fixtures/harness-map/`.

## Outcome

A read-only backend that discovers this machine's agent setup as the v1 graph in `contract.md`, served at `GET /api/harness/map`. Nothing in the UI calls it yet.

### Phase P1a: contract and core discovery (commit at the end)

- **`lib/harness-map-contract.js`**: `validateMap(graph)` returns an array of problem strings, empty when valid. It checks:
  - every required field, enum and length cap;
  - id formats, unique node ids, and edge endpoints that exist;
  - the edge id format, `kind`/`certainty` against the table, and evidence present;
  - the facts key allowlist, and `reason` present for non-`ok` statuses;
  - nodeId consistency with environments, and deterministic sort order.
- **`lib/harness-map.js`**: `harnessMap({ home, env, now })` returns the graph. Build on the existing readers listed in `context.md`.
  - Where an existing helper swallows errors, the map uses its own small status check: `harness-overview` `statOf`, and registry `exists`, `listDirs`, `listFiles` and `readFrontmatter`. Never change those helpers' behavior for their other callers.
  - One reader table drives both discovery and the `coverage` rows (A9).
  - Cover:
    - environments: the built-ins, T3 as `not-read`, and custom CLIs as `custom:<key>`, including a gone home → `absent`;
    - instructions: global and project, `@path` imports by the contract's rules, aliases and symlinks as `imports`, and shared project files with `environment: null` plus one edge from each present environment that reads that filename;
    - skills: Claude, Codex, `~/.agents`, project skill folders, enabled plugin skills where the registry already reads them, and `same-as`;
    - Claude subagents and commands;
    - hooks: `~/.claude/hooks` files, `hooks` blocks in Claude settings files, and Cursor `hooks.json`. Send event, matcher, and the script display path only when the command's first word resolves inside the allowed roots;
    - MCP servers: names and transport only. Sources are `~/.claude.json`, as the contract's named exception, for user scope and for projects inside the roots; Codex `config.toml` `[mcp_servers.*]` names; and project `.mcp.json` names. Cursor and Antigravity MCP configs are `not-read`;
    - rules and settings files.
  - Statuses must keep `missing`, `unreadable`, `not-read` and `invalid` apart, as the contract defines them.
  - Caps: 256 KiB per file, 4000 nodes, about 3 s of walking, with `partial`, `warnings` and the drop order.
- **Tests:** new `tests/harness-map.mjs`. Follow the existing backend test pattern: temp HOME set before a dynamic import, real homes unchanged (`tests/fixtures/real-home.mjs`, `tests/fixtures/cleanup.mjs`, `tests/fixtures/roots-home.mjs`). Split into more than one file if it grows past ~600 lines. Each test file goes in `tests/SUITE` once with lane `ci:offline`, beside the harness backend tests.
- **Pass:**
  - every fixture passes `validateMap`;
  - temp-HOME builds of the `custom.json` and `mixed.json` setups match those fixtures on the contract's projection (C2, C3);
  - C4, C5, C6 and C8 hold;
  - the existing registry, skills and harness tests still pass.

### Phase P1b: shared items, references, route, coverage docs (commit at the end)

- **Roles:** use `loadRoles` and `rolesView`, giving `members` with family, model and effort. Role nodes come only from a real `roles.json`, or from a default role something references (`sublabel: "Default role"`). The pack-free setup has zero role nodes.
- **Packs:** use `loadCatalog` and `readState` only. Never `packs.status`, which spawns processes. Send `version` and `installedVersion`, `installs` edges from state file keys, and `uses-role` from workflow steps.
- **References:** by the contract's matching rules, including every negative case in C4. Unresolved ones go on the node.
- **Route:** `GET /api/harness/map` in `server.js` `ROUTES`, with `requireStrict(req)` like `/api/harness`.
  - Route test: the shape, the same-origin refusal, and that it passes `validateMap`.
  - `tests/fresh-home.mjs` already calls every GET route; it must stay green with no changes.
- **Docs:** a short page `docs/harness-map.md`. It lists exactly the coverage rows the reader table produces, and what is never read or sent. Docs describe how it works now, with no history.
- **Pass:**
  - C1, C7, C18 and C22 (backend half);
  - `node tests/run.mjs guards` green;
  - `node tests/run.mjs offline --jobs 4` green, apart from failures you show were failing at `ef873746` too.

## Known context (sources in `context.md`)

- `lib/paths.js` fixes `HOME` at import; tests set `process.env.HOME` first.
- `tests/setup-guards.mjs` fails on any raw `readFileSync`, `openSync` or similar in lib that does not go through `readUserText` or appear in its list. Use the containment helpers.
- `tests/guards.mjs` fails on `child_process` in lib outside its allowlist.
- `tests/no-personal-paths.mjs` fails on `/Users/` or `Documents/Projects` in shipped files.
- `loadRoles` returns shipped defaults when there is no `roles.json` (`lib/roles.js` 336). That is why default roles need the reference rule above.
- `packs.status` spawns git and shell commands when the push gate is installed (`lib/packs.js` 1500-1511).
- `/api/mcp` (`server.js` 994) returns `target`, which can carry a token. The map never sends target, command, args, env or headers.

## Editable scope

- New: `lib/harness-map.js`, `lib/harness-map-contract.js`, `tests/harness-map*.mjs`, `docs/harness-map.md`.
- Edit:
  - `server.js`: the one route only.
  - `tests/SUITE`: your lines only.
  - `tests/guards.mjs`: only adding the new lib files to its no-spawn import lists (around lines 1160 and 1198). Put that in its own commit touching that test file only, with a message that names the lists and says it strengthens the guard.
  - Fixture JSON in `tests/fixtures/harness-map/`: only if the projection comparison shows a fixture contradicts `contract.md`. In that case stop and report first (see Stop conditions); the contract wins.
- Read anything. Any other edit is reported, not made.

## Protected

- D1: "Someone can have a completely different setup than us and it should display that. No matter what developing harness they're using (Claude Code, Codex, whatever)". It must work with no ACS packs or roles at all.
- D3: automatic local read-only discovery, no AI calls.
- D4: no live setup edits, no writes, no telemetry, no fake nodes, no user-specific data.
- The frozen test `packs/review-gate/tests/review.test.mjs` is never edited.
- Existing helpers keep their behavior for their callers. `/api/harness` and its tests stay unchanged. No new dependencies.
- Never weaken an existing test.

## Checks

Run in the foreground, with a timeout long enough to finish:

- `node tests/harness-map.mjs` (and any split files);
- `node tests/harness-registry.mjs`, `node tests/harness-overview.mjs`, `node tests/harness-route.mjs`, `node tests/mcp-route.mjs`, `node tests/fresh-home.mjs`;
- `node tests/guards.mjs`, `node tests/setup-guards.mjs`, `node tests/suite-coverage.mjs`, `node tests/no-personal-paths.mjs`;
- at the end of P1b, `node tests/run.mjs guards` and `node tests/run.mjs offline --jobs 4`.

Never run `./verify.sh` or `node tests/run.mjs --local`: they make live model and harness calls. Report each command, its exit status and its result lines (counts, failures, the diagnostic on a failure), and any affected check not run.

## Stop conditions (call back, with a recommended answer)

- The brief, plan or contract contradicts an owner decision, or the contract and a fixture disagree.
- An outcome conflicts with an existing test, even if a workaround exists. Name the outcome, the test and the rule you recommend.
- An edit is needed outside the editable scope.
- The work needs new decision logic beyond the contract's rules: a new matcher, guard or rule. Propose it; the orchestrator decides.
- A choice the brief, plan, contract and repo do not determine.
- A check fails twice on the same step.
- A scope or architecture decision.
- Each phase end, as the normal checkpoint. Report the commits, checks and results, then wait for the go-ahead before P1b.

Resolve anything else that the brief, plan or repo determines, and keep moving.

## Before your last commit of each phase: the sibling check

List each check, guard, rule or output you added or changed. For each, name every other path that reaches the same data or state: other entry points, early returns, other callers, and the same pattern elsewhere (each harness's reader, project vs global, read roots vs edit roots). Name the code that consumes it, and mark each one: applied; not needed, with the reason; or not handled. Fix what is in scope and report the rest. Put the list in your report.

Commit at each phase end with plain messages. Record deliberate choices in your report; there is no log file to write.
