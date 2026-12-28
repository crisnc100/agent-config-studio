# Context: what exists today (explored at dc76b73c)

Conclusions from a read-only sweep; file:line references are at dc76b73c.

## Readers the map can build on
- Containment: `lib/paths.js` `openUserFile`/`readUserText` (173-191) check regular file, nlink 1, not a credential; `resolveSafe` (347) realpaths inside the allowed roots and applies the deny list (`isDenied` 123, Gemini allowlist 84). `HOME` constants are fixed at import, so tests set `process.env.HOME` before a dynamic import.
- Roots and projects: `lib/roots.js` `loadRoots` (254) and `derive()` (273); `skills.listProjects()` (`lib/skills.js` 645) finds projects inside roots (depth 6, max 500).
- `lib/registry.js` `buildRegistry()` (494): instructions (global per harness, CLAUDE.md/AGENTS.md in edit roots), Claude and Codex skills, enabled plugin skills, Claude agents and commands, `~/.claude/hooks` files, settings files (Claude, Codex config.toml and rules, Cursor hooks.json and cli-config.json), project `.mcp.json` as files. Aliases (AGENTS.md linked to CLAUDE.md), `pairedWith` for same-name skills. Ids are reversible base64url paths (not usable for the map).
- `lib/skills.js` `listSkills()` (523): Claude, Codex, `~/.agents` and project skill folders, `broken` + `reason`, aliases by bundle hash. No Gemini, Grok, Cursor or plugin skills.
- `lib/context-map.js` (205): all CLAUDE.md/AGENTS.md/.cursor/rules under roots, `unreadable[]`; ids random per process.
- `lib/walk-budget.js`: 100k entries / 2 s per root caps.
- `lib/harnesses.js` `HARNESSES` (16): claude, codex, grok, cursor, agy; `loadHarnesses()` (142) adds custom CLIs from `harnesses.json`. No T3 anywhere.
- `lib/harness-overview.js` `harnessOverview` (348): roles, pack workflows, instruction files, evidence, scenarios. Its `statOf` folds EACCES into "Not found" (35, 48).
- Roles: `lib/roles.js` `loadRoles({home})` (307) never throws; `lib/roles-panel.js` `rolesView` (361) gives members with family and effort.
- Packs: `lib/packs.js` `loadCatalog` (147), `readState` (`packs-files.js` 121; `parts[id].files` keyed by installed path), workflow steps name roles, `requires.packs`.
- MCP: `GET /api/mcp` (`server.js` 994) parses `~/.claude.json` and returns name, transport, target (target can carry a token in a URL) and scope; Codex server names by regex on `config.toml` (1018). Cursor `~/.cursor/mcp.json` and Gemini `config/mcp_config.json` are denied as credentials (`paths.js` 64-66, 136).

## Things that blur missing vs unreadable
`harness-overview` `statOf`; registry `exists`, `typeOf`, `listDirs`/`listFiles` returning [] on any error, `readFrontmatter` → null; `enabledPluginSkills` → [] on any settings failure. Code that keeps them apart: `openUserFile` (404 vs 403 with code), `loadHarnesses`, skills `brokenRow`, context `unreadable[]`, `roots.readFile`.

## Things that spawn or read broadly (to avoid)
`packs.status({trust:true})` starts `codex app-server` (1364); `detectHarnesses` runs `--version`; `listScenarios` runs git; `/api/skills` hashes bundles and rescans transcripts; audit and `whereUsed` read every skill and instruction file.

## Frontend
- `public/harness-view.js`: `HV` state, tabs Overview/Configuration/Experiments, hashes `#harness`, `#harness/configuration`, `#harness/experiments`, `#harness/compare`; one `GET /api/harness`; helpers `hvSection`, `hvTable`, `hvMore`, `hvBadge`, `hvGo`. View registered in `app.js` `VIEWS` (167); scripts ordered in `index.html` 64-74; CSP `script-src 'self'`.
- Editor navigation: `#file=<path>` via `entryForFile`/`openEntry` (`app.js` 393-420), `#models&role=<name>`, `#packs/<id>`, `#tools/skills|agents|mcp`, `#context`.
- Theme tokens on `:root` (dark) and `:root[data-theme="light"]` in `styles.css` 1-32; `store.get/set` over localStorage, keys `acs.*`.
- No graph or SVG canvas code today; only `marked.min.js` vendored; no dependencies in package.json.

## Tests
- UI tests load real `public/*.js` into `tests/fixtures/fake-dom.mjs` via `shell-page.mjs` `bootPage({routes, hash})`. No `createElementNS`, no layout, no `getBoundingClientRect`; `path`, `rect`, `circle` treated as void tags.
- Backend tests set HOME to a temp dir before import and assert real homes unchanged (`fixtures/real-home.mjs`).
- Guards: `suite-coverage` (every test file in `tests/SUITE` once), `guards.mjs` (no `child_process` in lib outside an allowlist), `setup-guards.mjs` (raw file reads must go through `readUserText` or be listed), `no-personal-paths`, `fresh-home` (every GET route on an empty HOME, no 5xx), `ui-words` (index.html never says "harness" in labels).
- `tests/harness-ui.mjs` asserts `#harness` is the Overview tab (lines 114, 222, 236-239) and that switching tabs reads `/api/harness` once.
- Gate: `./verify.sh` → `node tests/run.mjs --local`; one file: `node tests/<file>.mjs`.
