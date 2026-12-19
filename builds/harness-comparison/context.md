# Harness comparison: context

What the repo already has that this work builds on. Paths are repo-relative.

## UI
- Sections are rows in `VIEWS` (`public/app.js:146`), ordered by `NAV_GROUPS` (`:186`), icons in `ICONS` (`:214`). A view's `open` follows `openTrash`/`openUsage` (`app.js:1753`, `:3854`).
- The sidebar list is pinned by `tests/shell.mjs:45-47` and `tests/reshape-nav.mjs:30` (exact labels Home…Packs). Adding a nav item changes those assertions.
- Reusable helpers: `el`, `api`, `notice`, `pageHeading`, `introLine`, `glossTip`, `renderMarkdown`, `diffView(old,new,labels)` (`app.js:1122`), `homeCard`. CSS: `.scope*`, `.btn` (`.primary/.ghost/.danger`), `.tabs/.tab`, `.notice.*`, `.empty`, `.diff*`, `.models-table`, `.table-scroll`, `.pk-st.ok|warn|err|off`, `.chip-mini`, `.spinner`. No modal; confirmations use `confirm()`.
- `public/workflow.js`: `wfDiagram(wf, ctx)` draws a pack's workflow steps with who runs each, from `/api/models/roles`.

## Server
- Routes: one table of `'METHOD /path': async (req,url)` in `createApp` (`server.js:717`). Errors through `bad(msg,status)`.
- Guards: Host must be localhost; non-GET requires same origin (`sameOriginRequest`); per-route `requireStrict(req)`; `objectBody(req)` (64 KB) and `field(body,name,{max})`. Listens on 127.0.0.1. No CSRF token.
- Injected collaborators for tests: `createApp({ streamTurn, runAssist, detectHarnesses, skillWizard, usageCollector })` (`server.js:690`).
- Path safety: `lib/paths.js` `resolveSafe`, `readContained`, `isDenied`, `isCredential`.

## Data that feeds an overview
- Roles: `rolesView()` (`lib/roles-panel.js:361`) → `GET /api/models/roles`.
- Instruction files per harness: `lib/harnesses.js` `HARNESSES`, `lib/model-guide.js` status → `GET /api/model-guide`, `GET /api/agreement`; `lib/registry.js` `globalInstructionFiles()`; `lib/context-map.js` → `GET /api/context`.
- Packs: `catalogView()` (`lib/packs-routes.js:92`) gives each pack's `workflow`, parts and installed version (state in `~/.agent-config-studio/packs/state.json`); editable source is `packs/<id>/` in a checkout.
- Evidence logs: review-log, build-log, merge-log, eval-log (`.jsonl`) in `~/.agent-config-studio/review-log/` else `~/.claude/review-log/`; field reports in `~/.agent-config-studio/field-reports`; `instructions-changelog.md`. Only `tools/loop-report.mjs` reads them today (CLI with top-level await; also scans private session transcripts).

## Model calls
- The only allowed model spawn in `lib/`, `bin/`, `server.js` is `runContained`/`spawnContained` in `lib/harness.js` (claude and grok descriptors), enforced by `tests/guards.mjs`. Git may be spawned only from `lib/history.js` and `lib/worktree.js`.
- `lib/describe.js` is the template for a one-shot, tool-less, bounded, cancellable model call.
- `tools/ask-model.mjs` is a standalone CLI; the app never calls it.

## Historical scenarios (local, unversioned, not committed)
- A local benchmark folder holds `orchestrator-cases/<id>/{situation.json,key.json}` (six situations) and a `contract.md`. `situation.json`: `id, repo, baseSha, request, contextFiles[], answerFiles[]` (plus optional notes). `key.json`: `lines[]` of `{id, kind:"script"|"judge", text, source, rule?|check?}`. Script rule types seen: `patterns` (all/any groups of regexes, by section), `paths`, `tests`, `sections`, `last-block`, `cited-claim`, `fence`, `route`. Judge checks: `output`, `read-first-truth`.
- The historical contract hardcodes an older six-part brief format, so its format checks describe an older rule set.
- The same folder has ~94 other cases (review, builder kinds) and a draft set of reviewer cases elsewhere; the review gate's own `--eval` covers code reviews only.
