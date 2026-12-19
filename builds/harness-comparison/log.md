# Build log

## Phase 1: Harness overview

### Choices
- **Loop report as a function.** `tools/loop-report.mjs` exports `loopReport({ since, now, paths, home, scanTranscripts, max, onSkip })`, `loopPaths` and `records`. The CLI's argument parsing and printing moved into `main()`, run only when the file is executed, so importing it never reads the server's argv. The per-run maps (branches, heads, review ids) live inside the function, so repeated calls start clean. `max` (default Infinity) caps records per log; each log's `{ present, records, skipped, capped }` comes back in `logs`. The CLI prints only `since, branches, scan, checkBack`, as before.
- **Byte-for-byte check.** Old (HEAD) and new CLI run on the same fixture home (invalid line, bad field report, transcript, changelog), with and without `--json`: stdout and stderr identical. `--since bogus` and an unknown flag still exit 1 with the same message; only the stack trace's line numbers differ.
- **Overview reads, never walks.** Logs line by line with a 20,000-record cap per log; the review eval cases folder one level deep, capped at 10,000 entries; pack state, catalog and roles through their existing readers (`readState`, `loadCatalog`, `rolesView`, `reviewSettings`, `securitySetting`). `catalogView()` is not called: it also locates CLIs and checks requirements, which the page does not show.
- **Eval log.** Read in the overview with the loop report's `records()` (same cap). Window counts: records, distinct runs, per-family summed totals (bugs, caught, missed, clean, falseAlarms, errored) when records carry `totals`, otherwise record counts. The latest run (by runId) gives the results table. Case results (`cases`) never leave the module.
- **No checkout paths in the answer.** `tests/fresh-home.mjs` forbids any route from returning a path inside the studio's own folder, so loop-skill sources are shown as relative paths (`packs/build/skills/claude/build/SKILL.md`) with no Open link.
- **Open links.** Instruction files and installed skills carry `open: { path, hash }`; the page shows Open only when the studio's file list (`entryForFile`) has that file, since `#file=` for an unlisted file lands on Home.
- **Pack sources.** Status per pack from the installed version (`packs/state.json`) against `<root>/packs/<id>/pack.json` read through `readUserText`: `same`, `checkout is newer` (numeric dotted compare), `installed differs`, `not installed`, `no checkout source`, and `unknown` when the state file cannot be read. `checkout.kind` says git checkout or installed package.
- **No folds.** `tests/ui-words.mjs` forbids `<details>` styling; "Where these numbers come from" is a plain subsection.
- **Instruction files listed:** the five built-in CLIs in `lib/harnesses.js` (`HARNESSES`). Custom CLIs added through the model guide and Antigravity's second file (AGENTS.md) are not listed.

### Deviations and stops
- `tests/shell.mjs:311` (sidebar count 10 → 11, storage-throws boot) changed in the nav-test commit beside the two named assertions; same file and intent.
- STOP, not changed: `tests/home.mjs:260` and `tests/setup-ui.mjs:99` pin the sidebar count at 10 and fail with Harness added.
- STOP, not changed: `tests/setup-guards.mjs:259` copies `lib bin packs server.js …` but not `tools/` into its guard control copy; with server.js importing `tools/loop-report.mjs`, its "guards.mjs passes on the unmodified copy" control fails. Adding `'tools'` to that list makes the guards group pass (checked in a scratch copy).
- `tests/roots-live.mjs` B7 fails here on this branch and on the base commit alike (file-watcher timing); unrelated.
